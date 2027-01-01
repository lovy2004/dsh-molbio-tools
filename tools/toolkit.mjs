// dsh-molbio-tools/tools/toolkit.mjs — shared tool definition and schema helpers.

import { MolbioInputError } from '../lib.mjs';

/**
 * Generic argument validation against a raw JSON-Schema parameter object.
 * This plugin registers RAW tool definitions (it is zero-dependency and cannot
 * import defineTool), so it mirrors defineTool's execute-time argument
 * validation itself: required presence, per-property types, enums, and nested
 * object/array shapes.
 */
function validateArgsAgainstSchema(schema, args) {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    throw new MolbioInputError('tool arguments must be an object');
  }
  if (schema.type !== 'object') return;
  const properties = schema.properties ?? {};
  const required = schema.required ?? [];
  const violations = [];
  for (const key of required) {
    if (args[key] === undefined || args[key] === null) violations.push(`missing required argument "${key}"`);
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(args)) {
      if (!Object.hasOwn(properties, key)) {
        // Name the valid keys: a model that guesses `vector` for `sequence` should
        // get the answer in the error, not a bare rejection (this is the exact
        // confusion the region-extract benchmark recorded).
        violations.push(`unknown argument "${key}" (valid: ${Object.keys(properties).join(', ')})`);
      }
    }
  }
  if (violations.length > 0) throw new MolbioInputError(`invalid arguments: ${violations.join('; ')}`);
  const check = (node, value, key) => {
    const type = node.type;
    if (type === undefined) return;
    if (type === 'string' && typeof value !== 'string') throw new MolbioInputError(`invalid argument "${key}": expected a string`);
    if (type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) throw new MolbioInputError(`invalid argument "${key}": expected a finite number`);
    if (type === 'integer' && (typeof value !== 'number' || !Number.isInteger(value))) throw new MolbioInputError(`invalid argument "${key}": expected an integer`);
    if ((type === 'number' || type === 'integer') && typeof value === 'number') {
      // JSON Schema numeric bounds are part of the declared contract; enforcing
      // them here keeps a schema reject ahead of the domain-specific validator.
      if (node.minimum !== undefined && value < node.minimum) throw new MolbioInputError(`invalid argument "${key}": must be >= ${node.minimum}`);
      if (node.maximum !== undefined && value > node.maximum) throw new MolbioInputError(`invalid argument "${key}": must be <= ${node.maximum}`);
    }
    if (type === 'boolean' && typeof value !== 'boolean') throw new MolbioInputError(`invalid argument "${key}": expected a boolean`);
    if (type === 'array' && !Array.isArray(value)) throw new MolbioInputError(`invalid argument "${key}": expected an array`);
    if (type === 'array' && Array.isArray(value)) {
      if (node.minItems !== undefined && value.length < node.minItems) throw new MolbioInputError(`invalid argument "${key}": must have at least ${node.minItems} item(s)`);
      if (node.maxItems !== undefined && value.length > node.maxItems) throw new MolbioInputError(`invalid argument "${key}": must have at most ${node.maxItems} item(s)`);
    }
    if (type === 'object' && (typeof value !== 'object' || value === null || Array.isArray(value))) throw new MolbioInputError(`invalid argument "${key}": expected an object`);
    // Enums apply to EVERY type, not just strings: `strand: {type:'integer',
    // enum:[1,-1]}` used to accept 7 and -3, which the consumers then read as
    // "forward" and "reverse" respectively.
    if (node.enum !== undefined && !node.enum.includes(value)) throw new MolbioInputError(`invalid argument "${key}": must be one of ${node.enum.join(', ')}`);
    if (type === 'object' && node.properties !== undefined) {
      for (const childKey of node.required ?? []) {
        if (value[childKey] === undefined || value[childKey] === null) throw new MolbioInputError(`invalid argument "${key}.${childKey}": missing`);
      }
      for (const [childKey, child] of Object.entries(node.properties)) {
        if (value[childKey] !== undefined) check(child, value[childKey], `${key}.${childKey}`);
      }
      if (node.additionalProperties === false) {
        for (const childKey of Object.keys(value)) {
          if (!Object.hasOwn(node.properties, childKey)) throw new MolbioInputError(`invalid argument "${key}.${childKey}": unknown`);
        }
      }
    }
    if (type === 'array' && node.items !== undefined) {
      for (let i = 0; i < value.length; i++) check(node.items, value[i], `${key}[${i}]`);
    }
  };
  for (const [key, value] of Object.entries(args)) {
    const node = properties[key];
    if (node !== undefined && value !== undefined) check(node, value, key);
  }
}

/**
 * Build one registry-ready raw tool definition.
 * `safe` declares concurrency safety: true for pure/read-only tools, false for
 * tools that write files (the registry may run safe tools in parallel), or a
 * function of the arguments for tools that write only conditionally.
 *
 * `presentationMeta(args, value)` is optional and is forwarded verbatim onto
 * `output`: the tool layer calls it for a ROOT call and records the value, which
 * is how a tool hands the Web Client structured data for a custom
 * `tool.call.toolview` card (`block.meta` in the browser).
 *
 * A value carrying an `image` attachment (see `withPictureOutputs`) renders an
 * extra `image` content block beside the text, which is how the picture reaches
 * the model — the same mechanism the harness's own `read_image` tool uses. A
 * `png_path` in the value adds its path to the text projection.
 */
/** Raw executor behind define(), used by input wrappers that validate a patched schema. */
const RAW_EXECUTE = Symbol('molbio.rawExecute');

function define({ name: toolName, description, parameters, outputSchema, render, presentationMeta, execute, safe = true }) {
  // Every tool rejects arguments it never declared. Leaving `additionalProperties`
  // out made the validator's unknown-argument branch unreachable, so a misspelled
  // call (`attach_imag`, `auto_vew`) ran with the default and still SUCCEEDED —
  // the one failure mode that looks like a correct answer.
  const declaredParameters = parameters.additionalProperties === undefined
    ? { ...parameters, additionalProperties: false }
    : parameters;
  const definition = {
    name: toolName,
    description,
    parameters: declaredParameters,
    output: {
      schema: outputSchema,
      render(_args, value) {
        const blocks = [{ type: 'text', text: `${render(value)}${pngPathNote(value)}` }];
        const image = imageBlockFor(value);
        if (image !== undefined) blocks.push(image);
        return blocks;
      },
      ...presentationMeta === undefined ? {} : { presentationMeta },
    },
    async execute(args, exec) {
      validateArgsAgainstSchema(declaredParameters, args);
      return execute(args, exec);
    },
    isConcurrencySafe: typeof safe === 'function' ? safe : () => safe,
  };
  Object.defineProperty(definition, RAW_EXECUTE, { value: execute });
  return definition;
}

/**
 * Turn a tool value's `image` field back into the `image` content block the
 * harness expects. Validated rather than trusted: the value has been through
 * JSON, so a malformed or half-written attachment degrades to text instead of
 * failing the call.
 */
function imageBlockFor(value) {
  const image = value?.image;
  if (image === null || typeof image !== 'object') return undefined;
  const { attachment_id: attachmentId, media_type: mediaType, bytes, width, height, name } = image;
  if (typeof attachmentId !== 'string' || attachmentId === '') return undefined;
  if (typeof mediaType !== 'string' || !Number.isInteger(bytes) || !Number.isInteger(width) || !Number.isInteger(height)) return undefined;
  return {
    type: 'image',
    attachment: {
      attachmentId,
      mediaType,
      bytes,
      width,
      height,
      ...typeof name === 'string' && name !== '' ? { name } : {},
    },
  };
}

/** Note for a call that asked for a picture but passed no path to draw one. */
function attachImageWithoutPicture(args, hint) {
  return args.attach_image === true ? { image_note: hint } : {};
}

/** Human/model-facing note for a picture attached to (or missing from) a result. */
function imageNote(value) {
  if (value?.image !== undefined) return ' The rendered PNG is attached to this result, so you can look at the picture directly.';
  if (typeof value?.image_note === 'string' && value.image_note !== '') return ` (attach_image was requested but no image was attached: ${value.image_note})`;
  return '';
}

/** Text for a PNG file written by png_path, plus any rasterizer warnings. */
function pngPathNote(value) {
  const written = typeof value?.png_path === 'string' && value.png_path !== '' ? `\nPNG written to ${value.png_path}.` : '';
  const warnings = Array.isArray(value?.raster_warnings) && value.raster_warnings.length > 0
    ? `\nPNG rasterizer warnings: ${value.raster_warnings.join('; ')}.`
    : '';
  return written + warnings;
}

// ── opt-in image attachment (v18) ───────────────────────────────────────────

/**
 * Shared picture-output parameters.
 *
 * `attach_image` hands the rendered picture to the model through
 * `ctx.attachments.saveImage()` and an `image` content block; its failure is
 * always a text-only degradation with `image_note`.
 *
 * `png_path` writes the same rasterized picture into the session workspace.
 * DSH 0.3.0-rc.1 added `ctx.fs.writeBytes`, so this goes through the same
 * sandboxed filesystem seam (with the session's sandboxPolicy) as every other
 * write — no direct node:fs. An explicitly requested PNG is an output, so a
 * rasterize/write failure fails the call instead of being silently dropped.
 */
const PICTURE_OUTPUT_PARAMS = {
  attach_image: {
    type: 'boolean',
    description: 'Also hand the picture to yourself as an attached image so you can look at it (default false). Needs an image-capable route; otherwise the result stays text-only and says why in image_note.',
  },
  png_path: {
    type: 'string',
    description: 'Optional PNG output path in the session workspace: the same picture is rasterized and written through the harness binary-write seam (DSH 0.3.0-rc.1+). Default off; a failed PNG write fails the call. On tools that normally draw only when a path is given, png_path also triggers the drawing. Missing glyphs or SVG constructs the rasterizer cannot draw are reported in raster_warnings.',
  },
};

/** Output fragment for the attached picture (see PICTURE_OUTPUT_PARAMS). */
const ATTACHED_IMAGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['attachment_id', 'media_type', 'bytes', 'width', 'height'],
  properties: {
    attachment_id: { type: 'string' },
    media_type: { type: 'string' },
    bytes: { type: 'integer' },
    width: { type: 'integer' },
    height: { type: 'integer' },
    name: { type: 'string' },
  },
};

/** Spread one attachment outcome into a tool result. */
function mergePictureOutputs(result, attached) {
  return attached === undefined ? result : { ...result, ...attached };
}

// NOTE: in raw JSON Schema the `required` keyword is an ARRAY on the object
// level (see each tool's parameters.required), never `required: true` inside a
// property schema.
function requiredString(description) {
  return { type: 'string', description };
}

function optionalNumber(description) {
  return { type: 'number', description };
}

export { validateArgsAgainstSchema, define, RAW_EXECUTE, imageBlockFor, attachImageWithoutPicture, imageNote, pngPathNote, PICTURE_OUTPUT_PARAMS, ATTACHED_IMAGE_SCHEMA, mergePictureOutputs, requiredString, optionalNumber };
