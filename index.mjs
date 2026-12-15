/**
 * dsh-molbio-tools/index.mjs
 *
 * DeepSeek Harness Cordis plugin: molecular-biology computation tools for the
 * model. Zero runtime dependencies — every import is a sibling module of this
 * package — so the toolset travels with an agent preset and can be referenced
 * by a package-name row (see README.md and rules.md rule 1).
 *
 * Every tool is deterministic. File-reading/writing tools go through ctx.fs with
 * the session sandboxPolicy; PubMed search is the only network path. The plugin
 * publishes no service, so the preset row needs no isolate realm.
 */

import {
  MolbioInputError,
  DNA_BASES,
  GENETIC_CODES,
  ENZYME_NAMES,
  analyzeQpcr,
  baseCounts,
  complement,
  digest,
  dimerPotential,
  dimerThermo,
  enzymeCatalog,
  endGcCount5,
  endStability5,
  findHairpins,
  findRepeats,
  findRuns,
  hairpinThermo,
  labMath,
  normalizeSequence,
  primerTm,
  reverseComplement,
  selfAnyScore,
  selfComplementarity,
  selfEndScore,
  translateFrames,
} from './lib.mjs';
import { analyzeAmplificationCurve, analyzeMeltCurve, planQpcrPlate } from './qpcr-curve.mjs';
import { designIntronPrimers, designPrimers } from './design.mjs';
import { parseGenBank } from './genbank.mjs';
import { renderPlasmidMap } from './plasmid.mjs';
import { parseSnapGeneBytes } from './snapgene.mjs';
import {
  designClonePrimers,
  designMutagenesisPrimers,
  simulateClone,
  simulateGoldenGate,
  uniqueCutters,
} from './cloning.mjs';
import { readTraceFromBytes, verifySanger } from './sanger.mjs';
import { CODON_HOSTS, codonOptimize, peptideDigest, proteinProperties } from './protein.mjs';
import { chargeCurve, renderChargeCurve } from './protein-charge.mjs';
import { dotplot, renderDotplot } from './dotplot.mjs';
import { linearFit, renderBarChart, renderGel, renderScatterChart } from './plot.mjs';
import {
  SERIES_COLORS,
  findColumn,
  numericColumn,
  numericColumns,
  parseTable,
  renderBoxPlot,
  renderHeatmap,
  renderHistogram,
  renderLineChart,
  renderViolinPlot,
  renderVolcanoPlot,
  resolveTable,
} from './charts.mjs';
import { entryStats, parseFasta, parseFastq, toFasta, toFastq } from './seqio.mjs';
import { addExperiment, addProtocol, loadRecords, recordPath, saveRecords, updateProtocol } from './records.mjs';
import { toBibtex } from './papers.mjs';
import { parseXml } from './snapgene.mjs';
import { analyzeDuplex } from './thermo.mjs';
import { antigenicityProfile, renderSignalPeptideProfile, scanProteinFeatures, signalPeptideAnalysis } from './protein-annotate.mjs';
import { editSequence, exportFeatures } from './sequence-ops.mjs';
import { assembleReads, callEditingOutcomes } from './sequencing.mjs';
import { smithWaterman } from './align.mjs';
import { conservationAnalysis, normalizeAlignedRow, normalizeMsaSequence, pairwiseIdentities, progressiveAlign } from './msa.mjs';
import { ALIGN_POST_LIMITS, CONSENSUS_MODES, alignmentPostprocess } from './align-post.mjs';
import { columnComposition, renderSequenceLogo } from './logo.mjs';
import {
  CAS_FAMILIES,
  CAS_FAMILY_NAMES,
  CRISPR_LIMITS,
  DEFAULT_PAM,
  designGrnas,
  resolveCasFamily,
} from './crispr.mjs';
import {
  PROBE_CHEMISTRY,
  PROBE_DEFAULTS,
  designTaqmanProbes,
  resolveProbeOptions,
  taqmanOrderCsv,
  taqmanOrderRows,
} from './taqman.mjs';
import { MULTIPLEX_DEFAULTS, checkMultiplex } from './multiplex.mjs';
import {
  HYDROPATHY_DEFAULTS,
  hydropathyProfile,
  helicalWheel,
  renderHelicalWheel,
  renderHydropathyPlot,
} from './protein-structure.mjs';
import {
  analyzeMethylation,
  planDoubleDigest,
  resolveEnzymeSelection,
} from './methylation.mjs';
import {
  addPapers,
  esummarySource,
  libraryPath,
  loadLibrary,
  parseEsearch,
  parseEsummaryRecords,
  pmidFromUrl,
  pubmedApiKey,
  pubmedFetchUrl,
  pubmedSearchUrl,
  pubmedSummaryUrl,
  removePaper,
  saveLibrary,
  updatePaper,
  workspaceFilePath,
  writeWorkspaceFile,
} from './papers.mjs';
import { openDefaultViewer } from './view.mjs';
import { renderSvgToPng } from './svgpng.mjs';
import { fastqQcReport, renderFastqQcReport } from './fastq-qc.mjs';
import { screenContamination } from './contamination.mjs';
import { trimFastq } from './fastq-trim.mjs';
import { CODON_FREQUENCIES, codonUsageAnalysis } from './codon.mjs';
import {
  DISTANCE_MODELS,
  LAYOUTS,
  PHYLO_LIMITS,
  TREE_METHODS,
  applySupport,
  bootstrapSupport,
  consensusTree,
  coverageShortfall,
  distanceMatrix,
  neighbourJoiningTree,
  renderTreeSvg,
  toNewick,
  upgmaTree,
} from './phylo.mjs';
import { PCR_DEFAULTS, pcrGel, simulatePcr } from './pcr.mjs';
import { COMPOSITION_DEFAULTS, gcComposition, renderCompositionSvg } from './composition.mjs';
import {
  BATCH_LIMITS,
  analyzeSequenceFile,
  batchColumns,
  batchTable,
  detectBatchFormat,
  globMatches,
} from './batch.mjs';
import { designSilentSite } from './silent-site.mjs';
import { relative, sep } from 'node:path';

export const name = 'dsh-molbio-tools';
export const inject = ['tools', 'systemPrompt'];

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
    if (type === 'boolean' && typeof value !== 'boolean') throw new MolbioInputError(`invalid argument "${key}": expected a boolean`);
    if (type === 'array' && !Array.isArray(value)) throw new MolbioInputError(`invalid argument "${key}": expected an array`);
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
function define({ name: toolName, description, parameters, outputSchema, render, presentationMeta, execute, safe = true }) {
  // Every tool rejects arguments it never declared. Leaving `additionalProperties`
  // out made the validator's unknown-argument branch unreachable, so a misspelled
  // call (`attach_imag`, `auto_vew`) ran with the default and still SUCCEEDED —
  // the one failure mode that looks like a correct answer.
  const declaredParameters = parameters.additionalProperties === undefined
    ? { ...parameters, additionalProperties: false }
    : parameters;
  return {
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

/**
 * Materialize the picture outputs a call asked for: png_path (write the same
 * raster as a PNG file through ctx.fs.writeBytes, carrying the session
 * sandboxPolicy) and/or attach_image (commit it as an image attachment for a
 * model whose route declares image input). Returns the fields to merge into the
 * tool result, or undefined when neither was requested.
 *
 * The two paths share one rasterization when both are requested. png_path is an
 * explicit output and fails the call (MolbioInputError) on rasterize/write
 * failure; attach_image is an extra and degrades to text with image_note for a
 * missing attachment service, text-only route, renderer failure or refusing
 * store, mirroring the harness's own read_image delegation.
 */
async function withPictureOutputs(ctx, exec, args, svg, name) {
  const wantsPng = typeof args.png_path === 'string' && args.png_path !== '';
  const wantsAttach = args.attach_image === true;
  if (!wantsPng && !wantsAttach) return undefined;
  let raster;
  let rasterError;
  const rasterize = () => {
    if (raster !== undefined) return raster;
    if (rasterError !== undefined) throw rasterError;
    try {
      raster = renderSvgToPng(svg);
      return raster;
    } catch (error) {
      rasterError = error;
      throw error;
    }
  };
  const result = {};
  const recordRasterWarnings = (rasterResult) => {
    const warnings = [];
    if (Array.isArray(rasterResult.missing_glyphs) && rasterResult.missing_glyphs.length > 0) {
      warnings.push(`missing glyphs: ${rasterResult.missing_glyphs.join(' ')}`);
    }
    if (Array.isArray(rasterResult.unsupported) && rasterResult.unsupported.length > 0) {
      warnings.push(`unsupported SVG: ${rasterResult.unsupported.join('; ')}`);
    }
    if (warnings.length > 0) result.raster_warnings = warnings;
  };
  if (wantsPng) {
    let png;
    try {
      png = rasterize();
      recordRasterWarnings(png);
    } catch (error) {
      throw new MolbioInputError(`could not rasterize PNG for ${args.png_path}: ${error instanceof Error ? error.message : String(error)}`);
    }
    result.png_path = await writeWorkspaceBytes(ctx, exec, args.png_path, png.data);
  }
  if (wantsAttach) {
    const attachments = ctx.get('attachments');
    if (attachments === undefined) {
      result.image_note = 'this composition mounts no attachment service';
      return result;
    }
    let provider;
    let model;
    try {
      const routed = exec?.agent?.session?.requestHeader?.()?.config;
      provider = routed?.provider ?? exec?.agent?.options?.provider;
      model = routed?.model ?? exec?.agent?.options?.model;
    } catch {
      result.image_note = 'the current model route could not be resolved';
      return result;
    }
    const llm = ctx.get('llm');
    if (llm === undefined || provider === undefined || model === undefined) {
      result.image_note = 'the current model route could not be resolved';
      return result;
    }
    try {
      const info = await llm.resolveModelInfo(provider, model, exec?.signal);
      if (info?.inputModalities === undefined || !info.inputModalities.includes('image')) {
        result.image_note = `model "${model}" does not declare image input`;
        return result;
      }
    } catch {
      result.image_note = `the routing model "${model}" could not be inspected`;
      return result;
    }
    let rasterForAttachment;
    try {
      rasterForAttachment = rasterize();
      recordRasterWarnings(rasterForAttachment);
    } catch (error) {
      result.image_note = `the rasterizer could not render this SVG: ${error instanceof Error ? error.message : String(error)}`;
      return result;
    }
    try {
      const ref = await attachments.saveImage({ data: rasterForAttachment.data, mediaType: 'image/png', name: `${name}.png` });
      result.image = {
        attachment_id: ref.attachmentId,
        media_type: ref.mediaType,
        bytes: ref.bytes,
        width: ref.width,
        height: ref.height,
        ...typeof ref.name === 'string' && ref.name !== '' ? { name: ref.name } : {},
      };
    } catch (error) {
      result.image_note = `the attachment store refused the image: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  return result;
}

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

// ── shared output fragments ─────────────────────────────────────────────────

const RUN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['base', 'count', 'start'],
  properties: {
    base: { type: 'string' },
    count: { type: 'integer' },
    start: { type: 'integer' },
  },
};

const REPEAT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['motif', 'count', 'start'],
  properties: {
    motif: { type: 'string' },
    count: { type: 'integer' },
    start: { type: 'integer' },
  },
};

const HAIRPIN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'stem', 'loop', 'pairs', 'score'],
  properties: {
    start: { type: 'integer' },
    stem: { type: 'integer' },
    loop: { type: 'integer' },
    pairs: { type: 'integer' },
    score: { type: 'integer' },
  },
};

const PRIMER_REPORT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['length', 'gc_percent', 'runs', 'repeats', 'self_complement_score', 'self_consecutive', 'self_3prime_pairs', 'hairpins'],
  properties: {
    length: { type: 'integer' },
    gc_percent: { type: 'number' },
    runs: { type: 'array', items: RUN_SCHEMA },
    repeats: { type: 'array', items: REPEAT_SCHEMA },
    self_complement_score: { type: 'integer' },
    self_consecutive: { type: 'integer' },
    self_3prime_pairs: { type: 'integer' },
    hairpins: { type: 'array', items: HAIRPIN_SCHEMA },
    self_any_score: { type: 'number', description: 'Primer3-style self-complementarity alignment score (match +1/mismatch -1/gap -0.25; threshold 8.0).' },
    self_end_score: { type: 'number', description: 'Primer3-style 3\'-anchored self-complementarity score (threshold 3.0).' },
    hairpin_tm: { type: 'number', description: 'Melting temperature of the most stable hairpin (°C, 0 = none; Primer3 threshold 47).' },
    end_stability_kcal: { type: 'number', description: 'ΔG(37 °C) of the last five 3\' bases in kcal/mol (more negative = more stable; Primer3 limit 9.0).' },
    end_gc_count: { type: 'integer', description: 'G/C bases among the last five 3\' bases.' },
  },
};

// ── tools ───────────────────────────────────────────────────────────────────

const reverseComplementTool = define({
  name: 'molbio_reverse_complement',
  description: 'Compute the complement and reverse complement of a DNA/RNA sequence (IUPAC codes supported; whitespace and digits are ignored). The reverse complement of the bottom strand is the top strand — use it to convert between strand conventions or to orient an insert.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('DNA or RNA sequence (IUPAC: A C G T U R Y S W K M B D H V N).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['original', 'complement', 'reverse_complement', 'length', 'gc_percent'],
    properties: {
      original: { type: 'string' },
      complement: { type: 'string' },
      reverse_complement: { type: 'string' },
      length: { type: 'integer' },
      gc_percent: { type: 'number' },
    },
  },
  render(value) {
    return [
      `original (${value.length} bp): ${value.original}`,
      `complement:            ${value.complement}`,
      `reverse complement:    ${value.reverse_complement}`,
      `GC content: ${value.gc_percent}%`,
    ].join('\n');
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence);
    const rev = reverseComplement(seq);
    const { gc, at } = baseCounts(seq);
    const gcPercent = gc + at === 0 ? 0 : Math.round((gc / (gc + at)) * 10000) / 100;
    return {
      original: seq,
      complement: complement(seq),
      reverse_complement: rev,
      length: seq.length,
      gc_percent: gcPercent,
    };
  },
});

const gcTool = define({
  name: 'molbio_gc_content',
  description: 'Compute overall GC content of a sequence and, optionally, per-window GC percentages for non-overlapping windows. Useful for checking amplicons, probes, and sequencing-library inserts.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('DNA/RNA sequence (IUPAC).'),
      window: { type: 'integer', description: 'Optional window size in bp (10–100000) for per-window GC percentages; omit for overall GC only.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'gc_count', 'at_count', 'ambiguous_count', 'gc_percent', 'gc_percent_excluding_ambiguous', 'windows'],
    properties: {
      length: { type: 'integer' },
      gc_count: { type: 'integer' },
      at_count: { type: 'integer' },
      ambiguous_count: { type: 'integer' },
      gc_percent: { type: 'number' },
      gc_percent_excluding_ambiguous: { type: 'number' },
      windows: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end', 'gc_percent'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
            gc_percent: { type: 'number' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `length: ${value.length} bp`,
      `GC: ${value.gc_count}  AT: ${value.at_count}  ambiguous: ${value.ambiguous_count}`,
      `GC content: ${value.gc_percent}% (${value.gc_percent_excluding_ambiguous}% excluding ambiguous bases)`,
    ];
    if (value.windows.length > 0) {
      lines.push('per-window GC:');
      for (const w of value.windows) lines.push(`  ${w.start}-${w.end}: ${w.gc_percent}%`);
    }
    return lines.join('\n');
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence);
    const { gc, at, n } = baseCounts(seq);
    const windows = [];
    const window = args.window;
    if (window !== undefined) {
      if (!Number.isInteger(window) || window < 10 || window > 100000) {
        throw new MolbioInputError('window must be an integer between 10 and 100000');
      }
      for (let start = 0; start < seq.length; start += window) {
        const end = Math.min(start + window, seq.length);
        const slice = seq.slice(start, end);
        const counts = baseCounts(slice);
        const unambiguous = counts.gc + counts.at;
        windows.push({
          start: start + 1,
          end,
          gc_percent: unambiguous === 0 ? 0 : Math.round((counts.gc / unambiguous) * 10000) / 100,
        });
      }
    }
    const unambiguous = gc + at;
    return {
      length: seq.length,
      gc_count: gc,
      at_count: at,
      ambiguous_count: n,
      gc_percent: seq.length === 0 ? 0 : Math.round((gc / seq.length) * 10000) / 100,
      gc_percent_excluding_ambiguous: unambiguous === 0 ? 0 : Math.round((gc / unambiguous) * 10000) / 100,
      windows,
    };
  },
});

const translateTool = define({
  name: 'molbio_translate',
  description: 'Translate a DNA/RNA sequence in one or more frames and report open reading frames. Choose frames 1/2/3 (forward), -1/-2/-3 (reverse), or all six. Stop codons appear as "*"; an ambiguous codon (N etc.) is one unknown residue, X. With min_orf_aa > 0 the tool also lists ORFs of at least that many amino acids (ATG starts, using the selected genetic code).',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Coding DNA/RNA sequence (IUPAC).'),
      frames: { type: 'string', enum: ['1', '2', '3', '-1', '-2', '-3', 'all'], description: 'Frame(s) to translate; default "all".' },
      code: { type: 'string', enum: GENETIC_CODES, description: 'Genetic code; default "standard".' },
      min_orf_aa: { type: 'integer', description: 'Minimum ORF length in amino acids to report (default 30; 0 disables ORF listing).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['frames', 'orfs'],
    properties: {
      frames: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['frame', 'protein', 'length', 'stops', 'first_stop'],
          properties: {
            frame: { type: 'string' },
            protein: { type: 'string' },
            length: { type: 'integer' },
            stops: { type: 'integer' },
            first_stop: { oneOf: [{ type: 'integer' }, { type: 'null' }] },
          },
        },
      },
      orfs: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['frame', 'start', 'end', 'length_aa', 'sequence'],
          properties: {
            frame: { type: 'string' },
            start: { type: 'integer' },
            end: { type: 'integer' },
            length_aa: { type: 'integer' },
            sequence: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [];
    for (const f of value.frames) {
      const first = f.first_stop === null ? 'no stop' : `first stop at template position ${f.first_stop + 1}`;
      lines.push(`frame ${f.frame} (${f.length} aa, ${f.stops} stop(s), ${first}):`);
      lines.push(`  ${f.protein}`);
    }
    if (value.orfs.length > 0) {
      lines.push(`ORFs (>= min_orf_aa):`);
      for (const orf of value.orfs) {
        lines.push(`  frame ${orf.frame}, bases ${orf.start + 1}-${orf.end + 1}, ${orf.length_aa} aa: ${orf.sequence}`);
      }
    }
    return lines.join('\n');
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence);
    const frames = args.frames ?? 'all';
    const validFrames = ['1', '2', '3', '-1', '-2', '-3', 'all'];
    if (!validFrames.includes(frames)) throw new MolbioInputError(`frames must be one of ${validFrames.join(', ')}`);
    const code = args.code ?? 'standard';
    if (!GENETIC_CODES.includes(code)) throw new MolbioInputError(`code must be one of ${GENETIC_CODES.join(', ')}`);
    let minOrf = args.min_orf_aa ?? 30;
    if (!Number.isInteger(minOrf) || minOrf < 0) throw new MolbioInputError('min_orf_aa must be a non-negative integer');
    if (minOrf > 100000) minOrf = 100000;
    const { results, orfs } = translateFrames(seq, frames, code, minOrf);
    return { frames: results, orfs };
  },
});

const restrictionTool = define({
  name: 'molbio_restriction_sites',
  description: 'Find restriction enzyme recognition sites in a sequence and compute the expected digestion fragments (linear or circular). Both strands are searched: a reverse-complement site is reported with its orientation and top-strand cut, and a circular sequence also finds sites that cross the origin. Pass the enzyme names you care about, or ["common"] to scan every enzyme in the built-in table. Cut positions use the standard cut notation of each site (e.g. EcoRI G^AATTC). With ["common"] only the enzymes that actually cut are listed — pass only_cutting: false for the full table, or name the enzymes you care about.',
  parameters: {
    type: 'object',
    required: ['sequence', 'enzymes'],
    properties: {
      sequence: requiredString('DNA sequence to digest (IUPAC; ambiguous bases in the sequence are treated as no-match).'),
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzyme names, or ["common"] for all built-in enzymes.' },
      circular: { type: 'boolean', description: 'True for circular DNA (plasmids): fragments wrap around the origin. Default false (linear).' },
      only_cutting: { type: 'boolean', description: 'Report only enzymes that cut at least once. Defaults to true when `enzymes` is ["common"] (the whole table), which otherwise prints 100+ lines of "no sites"; pass false to see the full table.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['circular', 'enzymes'],
    properties: {
      circular: { type: 'boolean' },
      only_cutting: { type: 'boolean' },
      checked: { type: 'integer' },
      enzymes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'site', 'matches', 'cut_positions', 'fragments'],
          properties: {
            name: { type: 'string' },
            site: { type: 'string' },
            matches: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['start', 'end', 'sequence', 'orientation', 'cut_position'],
                properties: {
                  start: { type: 'integer' },
                  end: { type: 'integer' },
                  sequence: { type: 'string' },
                  orientation: { type: 'string', enum: ['forward', 'reverse'], description: 'forward = the recognition site itself is on the top strand; reverse = its reverse complement is (the enzyme binds the bottom strand).' },
                  cut_position: { type: 'integer', description: '0-based offset of this event\'s top-strand cut (add 1 for the 1-based cut position).' },
                },
              },
            },
            cut_positions: { type: 'array', items: { type: 'integer' } },
            fragments: { type: 'array', items: { type: 'integer' } },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [`digest of ${value.circular ? 'circular' : 'linear'} DNA:`];
    for (const enzyme of value.enzymes) {
      lines.push(`- ${enzyme.name} (${enzyme.site}):`);
      if (enzyme.matches.length === 0) {
        lines.push('    no sites; uncut: 1 fragment');
      } else {
        for (const m of enzyme.matches) lines.push(`    site at ${m.start + 1}-${m.end + 1} (${m.sequence}), cut at ${m.cut_position + 1}${m.orientation === 'reverse' ? ' (reverse strand)' : ''}`);
        lines.push(`    ${enzyme.fragments.length} fragment(s): ${enzyme.fragments.join(', ')} bp`);
      }
    }
    if (value.only_cutting === true && value.checked !== undefined && value.checked > value.enzymes.length) {
      lines.push(`note: showing only the ${value.enzymes.length} of ${value.checked} enzyme(s) that cut; pass only_cutting: false for the full table`);
    }
    return lines.join('\n');
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence);
    let enzymes = args.enzymes;
    if (!Array.isArray(enzymes) || enzymes.length === 0) throw new MolbioInputError('enzymes must be a non-empty array of enzyme names');
    const expandAll = enzymes.length === 1 && enzymes[0] === 'common';
    if (expandAll) enzymes = ENZYME_NAMES;
    const circular = args.circular === true;
    const results = digest(seq, enzymes, circular);
    const onlyCutting = args.only_cutting ?? expandAll;
    const kept = onlyCutting ? results.filter((entry) => entry.cut_positions.length > 0) : results;
    return { circular, enzymes: kept, only_cutting: onlyCutting, checked: results.length };
  },
});

// ── enzyme catalog lookup (v13) ─────────────────────────────────────────────

const ENZYME_CUT_EVENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'orientation', 'cut_position'],
  properties: {
    start: { type: 'integer', description: '1-based start of the recognition site on the top strand.' },
    orientation: { type: 'string', enum: ['forward', 'reverse'], description: 'forward = the recognition sequence itself; reverse = its reverse complement (the enzyme binds the bottom strand).' },
    cut_position: { type: 'integer', description: '1-based top-strand cut position.' },
  },
};

const ENZYME_LOOKUP_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'site', 'recognition', 'iis', 'cut_offset', 'palindromic'],
  properties: {
    name: { type: 'string' },
    site: { type: 'string', description: 'Recognition site with the cut marked (type IIS uses the standard (N/N) notation).' },
    recognition: { type: 'string', description: 'Recognition sequence (IUPAC; without the cut mark).' },
    iis: { type: 'boolean', description: 'True for type IIS enzymes (cut outside the recognition site).' },
    cut_offset: { type: 'integer', description: 'Top-strand cut offset from the site start (0-based).' },
    palindromic: { type: 'boolean', description: 'Whether the recognition sequence equals its reverse complement.' },
    bottom_cut: { type: 'integer', description: 'Type IIS only: bottom-strand cut offset from the site END.' },
    overhang_length: { type: 'integer', description: 'Type IIS only: 5\' overhang length in bases.' },
    cuts: { type: 'integer', description: 'Cut events found in the given sequence (present only with `sequence`).' },
    cut_events: { type: 'array', items: ENZYME_CUT_EVENT_SCHEMA },
    fragments: { type: 'array', items: { type: 'integer' }, description: 'Fragment sizes in bp from the cut positions (present only with `sequence`).' },
  },
};

const enzymeLookupTool = define({
  name: 'molbio_enzyme_lookup',
  description: 'Look up restriction enzymes in the built-in table (90+ entries including type IIS): recognition site, cut geometry, overhang length, and — when a sequence is given — every cut event with fragment sizes. Both strand orientations are reported: a type IIS enzyme such as BsaI also cuts at REVERSE-COMPLEMENTED recognition sites (e.g. GAGACC on the top strand); molbio_restriction_sites uses the same complete cut set. Use this to check whether an enzyme cuts an insert/vector before cloning.',
  parameters: {
    type: 'object',
    properties: {
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzyme names to look up; omit (or pass ["common"]) for the whole table, sorted.' },
      sequence: { type: 'string', description: 'Optional sequence (IUPAC) to count cuts and compute fragment sizes on.' },
      circular: { type: 'boolean', description: 'Treat the sequence as circular for the fragment math (default false).' },
      only_cutting: { type: 'boolean', description: 'Report only enzymes that cut the given sequence at least once (default false). Use it when looking for alternatives — the full table prints 100+ enzymes.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['enzymes', 'total'],
    properties: {
      total: { type: 'integer' },
      sequence_length: { type: 'integer' },
      circular: { type: 'boolean' },
      enzymes: { type: 'array', items: ENZYME_LOOKUP_SCHEMA },
    },
  },
  render(value) {
    const lines = [`${value.total} enzyme(s)${value.sequence_length !== undefined ? ` checked against a ${value.sequence_length} bp ${value.circular ? 'circular' : 'linear'} sequence` : ''}:`];
    for (const entry of value.enzymes) {
      const geometry = entry.iis
        ? `type IIS ${entry.site}, cut ${entry.cut_offset}/${entry.bottom_cut}, ${entry.overhang_length} bp 5' overhang`
        : `cut ${entry.site}`;
      lines.push(`  ${entry.name}: ${geometry}${entry.cuts !== undefined ? ` — ${entry.cuts} cut(s) in the sequence` : ''}`);
      if (entry.cut_events !== undefined && entry.cut_events.length > 0) {
        lines.push(`    cuts: ${entry.cut_events.map((cut) => `bp ${cut.cut_position} (${cut.orientation})`).join(', ')}; fragments: ${entry.fragments.join('+')} bp`);
      }
    }
    return lines.join('\n');
  },
  execute(args) {
    const names = args.enzymes !== undefined && args.enzymes.length > 0 && !(args.enzymes.length === 1 && args.enzymes[0] === 'common')
      ? args.enzymes
      : ENZYME_NAMES;
    const sequence = args.sequence !== undefined && args.sequence !== '' ? normalizeSequence(args.sequence) : undefined;
    const circular = args.circular === true;
    let entries = names.map((name) => enzymeCatalog(name, sequence, circular));
    if (args.only_cutting === true && sequence !== undefined) entries = entries.filter((entry) => (entry.cuts ?? 0) > 0);
    return {
      total: entries.length,
      ...(sequence !== undefined ? { sequence_length: sequence.length, circular } : {}),
      enzymes: entries,
    };
  },
});

const primerTmTool = define({
  name: 'molbio_primer_tm',
  description: 'Estimate primer melting temperature with the SantaLucia (1998) nearest-neighbour model, salt-corrected for monovalent cations and magnesium (von Ahsen 2001). Defaults: 50 mM Na+, 0 mM Mg2+, 0.8 mM dNTP, 500 nM primer. Treat the result as a design estimate (rounded to 0.01 °C), not a replacement for an instrument calibration.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Unambiguous DNA primer (A/C/G/T; U is read as T), 5\'→3\', at least 4 bases. Ambiguity codes have no nearest-neighbour parameters and are refused.'),
      na_mm: optionalNumber('Monovalent cation concentration in mM (default 50).'),
      mg_mm: optionalNumber('Magnesium concentration in mM (default 0).'),
      dntp_mm: optionalNumber('Total dNTP concentration in mM (default 0.8; only affects the Mg equivalence term when Mg > dNTP).'),
      primer_nm: optionalNumber('Primer concentration in nM (default 500).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['tm_celsius', 'length', 'gc_percent', 'na_equivalent_mm'],
    properties: {
      tm_celsius: { type: 'number' },
      length: { type: 'integer' },
      gc_percent: { type: 'number' },
      na_equivalent_mm: { type: 'number' },
    },
  },
  render(value) {
    return `Tm ≈ ${value.tm_celsius} °C (${value.length} bp, GC ${value.gc_percent}%, Na+ equivalent ${value.na_equivalent_mm} mM) — SantaLucia 1998 NN estimate, salt-corrected.`;
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence, 'primer sequence');
    const { tm_celsius, na_equivalent_mm } = primerTm(seq, {
      naMm: args.na_mm ?? 50,
      mgMm: args.mg_mm ?? 0,
      dntpMm: args.dntp_mm ?? 0.8,
      primerNm: args.primer_nm ?? 500,
    });
    const { gc, at } = baseCounts(seq);
    const unambiguous = gc + at;
    return {
      tm_celsius,
      length: seq.length,
      gc_percent: unambiguous === 0 ? 0 : Math.round((gc / unambiguous) * 10000) / 100,
      na_equivalent_mm,
    };
  },
});

function primerReport(seq) {
  const { gc, at } = baseCounts(seq);
  const unambiguous = gc + at;
  const sc = selfComplementarity(seq);
  const hairpinTm = hairpinThermo(seq, 200e-9)[0]?.tm ?? 0;
  return {
    length: seq.length,
    gc_percent: unambiguous === 0 ? 0 : Math.round((gc / unambiguous) * 10000) / 100,
    runs: findRuns(seq),
    repeats: findRepeats(seq),
    self_complement_score: sc.bestScore,
    self_consecutive: sc.bestConsecutive,
    self_3prime_pairs: sc.threePrimePairs,
    hairpins: findHairpins(seq),
    self_any_score: Math.round(selfAnyScore(seq) * 100) / 100,
    self_end_score: Math.round(selfEndScore(seq) * 100) / 100,
    hairpin_tm: hairpinTm,
    end_stability_kcal: endStability5(seq),
    end_gc_count: endGcCount5(seq),
  };
}

const duplexThermoTool = define({
  name: 'molbio_duplex_thermo',
  description: 'Full nearest-neighbour thermodynamics of ONE DNA duplex: enthalpy (ΔH), entropy (ΔS, raw and salt-corrected), ΔG at 37 °C, and Tm, using the SAME SantaLucia (1998) parameters and von Ahsen (2001) salt/magnesium model as molbio_primer_tm and molbio_primer_check. Also reports the 3\'-end stability and the structure checks the primer tools score: hairpin stems (3-8 bp stems, 3-10 nt loops) and self-dimer / hetero-dimer melting temperatures. A partner may be supplied only when it is the exact reverse complement of sequence; mismatched duplexes have separate published parameter sets this tool does not carry, so they are REFUSED (with the mismatching positions named) rather than estimated. All values are design estimates, not measurements.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('One strand, 5\'→3\', A/C/G/T only, 4-200 bases.'),
      partner: { type: 'string', description: 'Optional opposite strand (5\'→3\'). Must be the exact reverse complement of sequence; a mismatched partner is refused rather than estimated.' },
      na_mm: optionalNumber('Monovalent cation concentration in mM (default 50).'),
      mg_mm: optionalNumber('Magnesium concentration in mM (default 1.5).'),
      dntp_mm: optionalNumber('Total dNTP concentration in mM (default 0.8; only affects the Mg equivalence term when Mg > dNTP).'),
      oligo_nm: optionalNumber('Strand concentration in nM used for Tm and the structure checks (default 250).'),
      hairpins: { type: 'integer', description: 'How many hairpin stems to report, highest Tm first (0-10, default 3; 0 disables the scan).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['sequence', 'length', 'gc_percent', 'conditions', 'duplex', 'end_stability_3p_kcal', 'hairpins', 'dimers', 'model'],
    properties: {
      sequence: { type: 'string' },
      partner: { type: 'string' },
      length: { type: 'integer' },
      gc_percent: { type: 'number' },
      conditions: {
        type: 'object',
        additionalProperties: false,
        required: ['na_mm', 'mg_mm', 'dntp_mm', 'oligo_nm', 'na_equivalent_mm'],
        properties: {
          na_mm: { type: 'number' },
          mg_mm: { type: 'number' },
          dntp_mm: { type: 'number' },
          oligo_nm: { type: 'number' },
          na_equivalent_mm: { type: 'number' },
        },
      },
      duplex: {
        type: 'object',
        additionalProperties: false,
        required: ['delta_h_kcal', 'delta_s_cal', 'delta_s_salt_cal', 'delta_g37_kcal', 'tm_celsius'],
        properties: {
          delta_h_kcal: { type: 'number' },
          delta_s_cal: { type: 'number' },
          delta_s_salt_cal: { type: 'number' },
          delta_g37_kcal: { type: 'number' },
          tm_celsius: { type: 'number' },
        },
      },
      end_stability_3p_kcal: { type: 'number' },
      hairpins: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'stem', 'loop', 'tm_celsius', 'delta_g37_kcal'],
          properties: {
            start: { type: 'integer' },
            stem: { type: 'integer' },
            loop: { type: 'integer' },
            tm_celsius: { type: 'number' },
            delta_g37_kcal: { type: 'number' },
          },
        },
      },
      dimers: {
        type: 'object',
        additionalProperties: false,
        required: ['homodimer_any_tm', 'homodimer_end_tm'],
        properties: {
          homodimer_any_tm: { type: 'number' },
          homodimer_end_tm: { type: 'number' },
          heterodimer_any_tm: { type: 'number' },
          heterodimer_end_tm: { type: 'number' },
        },
      },
      model: { type: 'string' },
    },
  },
  render(value) {
    const { duplex, conditions } = value;
    const lines = [
      `${value.length} bp, GC ${value.gc_percent}% — Tm ${duplex.tm_celsius} °C, ΔG°37 ${duplex.delta_g37_kcal} kcal/mol (ΔH ${duplex.delta_h_kcal} kcal/mol, ΔS ${duplex.delta_s_cal} cal/mol·K; salt-corrected ΔS ${duplex.delta_s_salt_cal})`,
      `conditions: ${conditions.na_mm} mM Na+, ${conditions.mg_mm} mM Mg2+, ${conditions.dntp_mm} mM dNTP, ${conditions.oligo_nm} nM strand (Na+ equivalent ${conditions.na_equivalent_mm} mM); 3'-end stability ΔG ${value.end_stability_3p_kcal} kcal/mol`,
    ];
    if (value.partner !== undefined) lines.push('partner: exact reverse complement (Watson–Crick duplex)');
    if (value.hairpins.length === 0) {
      lines.push('hairpins: none in the 3-8 bp stem / 3-10 nt loop window');
    } else {
      for (const hit of value.hairpins) {
        lines.push(`hairpin: stem ${hit.stem} bp + loop ${hit.loop} nt from position ${hit.start} — Tm ${hit.tm_celsius} °C, ΔG°37 ${hit.delta_g37_kcal} kcal/mol`);
      }
    }
    const d = value.dimers;
    lines.push(`dimers: homodimer Tm any ${d.homodimer_any_tm} °C / 3'-end ${d.homodimer_end_tm} °C${d.heterodimer_any_tm === undefined ? '' : `; heterodimer any ${d.heterodimer_any_tm} °C / 3'-end ${d.heterodimer_end_tm} °C`}`);
    lines.push('SantaLucia 1998 nearest-neighbour estimate, salt-corrected (von Ahsen 2001); Watson–Crick duplexes only, not a measurement.');
    return lines.join('\n');
  },
  execute(args) {
    return analyzeDuplex(args.sequence, {
      partner: args.partner,
      na_mm: args.na_mm,
      mg_mm: args.mg_mm,
      dntp_mm: args.dntp_mm,
      oligo_nm: args.oligo_nm,
      hairpins: args.hairpins,
    });
  },
});

const primerCheckTool = define({
  name: 'molbio_primer_check',
  description: 'Screen one primer (or a primer pair) for PCR design red flags: mononucleotide runs, short tandem repeats, self-complementarity (3\' end weighted), hairpins, and — for a pair — dimer potential via complementary alignment of the two primers. v12 adds Primer3-style thermodynamic metrics: self_any_score/self_end_score (alignment scores, thresholds 8.0/3.0), hairpin_tm (°C, threshold 47), end stability/end GC of the last five 3\' bases, and for pairs dimer_tm/dimer_end_tm (°C, thresholds 47). Interpret scores relatively: higher 3\'-weighted scores are riskier.',
  parameters: {
    type: 'object',
    required: ['primer1'],
    properties: {
      primer1: requiredString('First primer sequence (5\'→3\').'),
      primer2: { type: 'string', description: 'Optional second primer (5\'→3\') for dimer analysis.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['primer1'],
    properties: {
      primer1: PRIMER_REPORT_SCHEMA,
      primer2: PRIMER_REPORT_SCHEMA,
      pair: {
        type: 'object',
        additionalProperties: false,
        required: ['score', 'max_consecutive', 'three_prime_pairs'],
        properties: {
          score: { type: 'integer' },
          max_consecutive: { type: 'integer' },
          three_prime_pairs: { type: 'integer' },
          dimer_tm: { type: 'number', description: 'Melting temperature of the most stable primer dimer (°C; Primer3 threshold 47).' },
          dimer_end_tm: { type: 'number', description: 'Dimer Tm when a 3\' end participates (°C; Primer3 threshold 47).' },
        },
      },
    },
  },
  render(value) {
    const lines = [];
    const fmt = (label, report) => {
      lines.push(`${label}: ${report.length} bp, GC ${report.gc_percent}%`);
      if (report.runs.length > 0) lines.push(`  runs: ${report.runs.map((r) => `${r.base}x${r.count}@${r.start}`).join(', ')}`);
      if (report.repeats.length > 0) lines.push(`  repeats: ${report.repeats.map((r) => `(${r.motif})x${r.count}@${r.start}`).join(', ')}`);
      lines.push(`  self-complementarity: score ${report.self_complement_score}, max consecutive ${report.self_consecutive}, 3\' pairs ${report.self_3prime_pairs}/6`);
      lines.push(`  Primer3-style: self-any ${report.self_any_score} (≤8), self-end ${report.self_end_score} (≤3), hairpin Tm ${report.hairpin_tm} °C (≤47), 3'-end ΔG ${report.end_stability_kcal} kcal/mol (≥ -9), 3'-end GC ${report.end_gc_count}/5`);
      if (report.hairpins.length > 0) lines.push(`  hairpins: ${report.hairpins.map((h) => `stem ${h.stem}/loop ${h.loop}@${h.start} (score ${h.score})`).join(', ')}`);
    };
    fmt('primer1', value.primer1);
    if (value.primer2 !== undefined) fmt('primer2', value.primer2);
    if (value.pair !== undefined) {
      lines.push(`pair (dimer): score ${value.pair.score}, max consecutive ${value.pair.max_consecutive}, 3\' pairs ${value.pair.three_prime_pairs}/6`);
      lines.push(`pair Primer3-style: dimer Tm ${value.pair.dimer_tm} °C (≤47), 3'-end dimer Tm ${value.pair.dimer_end_tm} °C (≤47)`);
    }
    return lines.join('\n');
  },
  execute(args) {
    const p1 = normalizeSequence(args.primer1, 'primer1');
    const out = { primer1: primerReport(p1) };
    if (args.primer2 !== undefined && args.primer2 !== null) {
      const p2 = normalizeSequence(args.primer2, 'primer2');
      out.primer2 = primerReport(p2);
      const d = dimerPotential(p1, p2);
      const dt = dimerThermo(p1, p2, 200e-9);
      out.pair = { score: d.score, max_consecutive: d.maxConsecutive, three_prime_pairs: d.threePrimePairs, dimer_tm: dt.any_tm, dimer_end_tm: dt.end_tm };
    }
    return out;
  },
});

const qpcrTool = define({
  name: 'molbio_qpcr_analysis',
  description: 'Analyse qPCR Ct values with the ΔΔCt method: means and SDs per group, ΔCt, ΔΔCt, and fold change (efficiency^-ΔΔCt). Pass four lists: target Ct in treated and control samples, and reference (housekeeping) Ct in the same samples. Ct values must be positive numbers.',
  parameters: {
    type: 'object',
    required: ['target_treated', 'target_control', 'reference_treated', 'reference_control'],
    properties: {
      target_treated: { type: 'array', items: { type: 'number' }, description: 'Ct values of the target gene in treated samples.' },
      target_control: { type: 'array', items: { type: 'number' }, description: 'Ct values of the target gene in control samples.' },
      reference_treated: { type: 'array', items: { type: 'number' }, description: 'Ct values of the reference gene in treated samples.' },
      reference_control: { type: 'array', items: { type: 'number' }, description: 'Ct values of the reference gene in control samples.' },
      efficiency: optionalNumber('Amplification efficiency as the per-cycle factor (1.5–2.5); default 2.0 (perfect 100% doubling).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'target_treated_mean', 'target_treated_sd', 'target_control_mean', 'target_control_sd',
      'reference_treated_mean', 'reference_treated_sd', 'reference_control_mean', 'reference_control_sd',
      'delta_ct_treated', 'delta_ct_control', 'delta_delta_ct', 'fold_change',
    ],
    properties: {
      target_treated_mean: { type: 'number' },
      target_treated_sd: { type: 'number' },
      target_control_mean: { type: 'number' },
      target_control_sd: { type: 'number' },
      reference_treated_mean: { type: 'number' },
      reference_treated_sd: { type: 'number' },
      reference_control_mean: { type: 'number' },
      reference_control_sd: { type: 'number' },
      delta_ct_treated: { type: 'number' },
      delta_ct_control: { type: 'number' },
      delta_delta_ct: { type: 'number' },
      fold_change: { type: 'number' },
    },
  },
  render(value) {
    return [
      `ΔCt treated  = ${value.delta_ct_treated} (target ${value.target_treated_mean} ± ${value.target_treated_sd} − reference ${value.reference_treated_mean} ± ${value.reference_treated_sd})`,
      `ΔCt control  = ${value.delta_ct_control} (target ${value.target_control_mean} ± ${value.target_control_sd} − reference ${value.reference_control_mean} ± ${value.reference_control_sd})`,
      `ΔΔCt = ${value.delta_delta_ct}`,
      `fold change (efficiency^-ΔΔCt) = ${value.fold_change}`,
    ].join('\n');
  },
  execute(args) {
    const efficiency = args.efficiency ?? 2.0;
    if (typeof efficiency !== 'number' || efficiency < 1.5 || efficiency > 2.5) {
      throw new MolbioInputError('efficiency must be a per-cycle factor between 1.5 and 2.5 (2.0 = perfect doubling)');
    }
    return analyzeQpcr({
      targetTreated: args.target_treated,
      targetControl: args.target_control,
      referenceTreated: args.reference_treated,
      referenceControl: args.reference_control,
      efficiency,
    });
  },
});

const labMathTool = define({
  name: 'molbio_lab_math',
  description: 'Everyday bench calculations. dilution: give exactly 3 of {c1, v1, c2, v2} and the fourth is solved (C1·V1 = C2·V2). molarity: mass_mg, mw_g_per_mol, volume_ml → mM. copy_number: mass_ng and length_bp → template copies.',
  parameters: {
    type: 'object',
    required: ['operation'],
    properties: {
      operation: { type: 'string', enum: ['dilution', 'molarity', 'copy_number'], description: 'Which calculation to run.' },
      c1: optionalNumber('Starting concentration (dilution).'),
      v1: optionalNumber('Starting volume (dilution).'),
      c2: optionalNumber('Final concentration (dilution).'),
      v2: optionalNumber('Final volume (dilution).'),
      mass_mg: optionalNumber('Solute mass in mg (molarity).'),
      mw_g_per_mol: optionalNumber('Molecular weight in g/mol (molarity).'),
      volume_ml: optionalNumber('Final volume in mL (molarity).'),
      mass_ng: optionalNumber('DNA mass in ng (copy_number).'),
      length_bp: optionalNumber('DNA length in bp (copy_number).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['operation', 'result', 'unit', 'detail'],
    properties: {
      operation: { type: 'string' },
      result: { type: 'number' },
      unit: { type: 'string' },
      detail: { type: 'string' },
    },
  },
  render(value) {
    return `${value.operation}: result = ${value.result} ${value.unit} (${value.detail})`;
  },
  execute(args) {
    return { operation: args.operation, ...labMath(args.operation, args) };
  },
});

// ── primer design ───────────────────────────────────────────────────────────

const MISMATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'template_base', 'primer_base', 'template_position', 'distance_from_3prime'],
  properties: {
    position: { type: 'integer', description: '1-based position of the mismatch in the primer (5\'→3\').' },
    template_base: { type: 'string', description: 'The base a perfectly matching primer would carry at this position (forward primers: the template base; reverse primers: its complement).' },
    primer_base: { type: 'string', description: 'The base the reported primer actually carries (' + '"primer_base !== template_base"' + ' marks a real mismatch).' },
    template_position: { type: 'integer', description: '1-based position on the template (forward strand) where the primer binds.' },
    distance_from_3prime: { type: 'integer', description: 'Number of bases between this mismatch and the primer 3\' end (0 = terminal base).' },
  },
};

const MISPRIMING_SITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'strand', 'matches'],
  properties: {
    position: { type: 'integer', description: '1-based position on the template where the 3\' tail can anneal.' },
    strand: { type: 'string', enum: ['top', 'bottom'], description: 'The template strand the primer would bind at this site.' },
    matches: { type: 'integer', description: 'Complementary bases between the 3\' tail and this site.' },
  },
};

const PRIMER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sequence', 'start', 'end', 'length', 'tm', 'gc_percent'],
  properties: {
    sequence: { type: 'string' },
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    tm: { type: 'number' },
    gc_percent: { type: 'number' },
    self_any: { type: 'number', description: 'Primer3-style self-complementarity alignment score.' },
    self_end: { type: 'number', description: 'Primer3-style 3\'-anchored self-complementarity score.' },
    hairpin_tm: { type: 'number', description: 'Melting temperature of the most stable hairpin (°C, 0 = none).' },
    end_stability_kcal: { type: 'number', description: 'ΔG(37 °C) of the last five 3\' bases in kcal/mol.' },
    end_gc_count: { type: 'integer', description: 'G/C bases among the last five 3\' bases.' },
    mismatch_count: { type: 'integer', description: 'Number of primer-template mismatches this primer carries (0 = exact match).' },
    mismatches: { type: 'array', items: MISMATCH_SCHEMA },
    mispriming_count: { type: 'integer', description: 'Extra template sites where the 3\' tail can anneal (mispriming check).' },
    mispriming_sites: { type: 'array', items: MISPRIMING_SITE_SCHEMA },
    target_distance: { type: 'integer', description: 'v13: bp between the primer 3\' end and target_position (present only when target_position is given).' },
  },
};

const designPrimersTool = define({
  name: 'molbio_design_primers',
  description: 'Design PCR primer pairs on a template. Scans forward and reverse primers that satisfy Tm (SantaLucia 1998 NN; defaults 50 mM Na+, 1.5 mM Mg2+, 200 nM primer — adjustable via na_mm/mg_mm/dntp_mm/primer_nm), GC content, length, GC clamp, mononucleotide runs, end stability and Primer3-style structural constraints (self-complementarity local alignment, hairpin and primer-dimer Tm at 47 °C), then ranks the pairs inside the amplicon window; lower penalty is better. One call returns the ranked pairs with their Tm, GC and penalties, so a follow-up primer_tm or primer_check pass is not needed. max_mismatches > 0 also allows a few positional mismatches (never at the 3\'-terminal base); check_mispriming penalises primers whose 3\' tail anneals at extra template sites; target_position prefers pairs whose nearer 3\' end lands close to that position. When nothing is returned, the parameters you set are the filters — relax the tightest one and call again.',
  parameters: {
    type: 'object',
    required: ['template'],
    properties: {
      template: requiredString('Template sequence to design primers on (IUPAC; the scanned window is at most 5000 bp — use region_start/region_end on larger templates).'),
      region_start: { type: 'integer', description: '1-based start of the region the amplicon must lie in (default 1).' },
      region_end: { type: 'integer', description: '1-based end of the region (default template end).' },
      primer_len_min: { type: 'integer', description: 'Minimum primer length (default 18).' },
      primer_len_max: { type: 'integer', description: 'Maximum primer length (default 28, max 40).' },
      tm_min: { type: 'number', description: 'Minimum primer Tm °C (default 55).' },
      tm_max: { type: 'number', description: 'Maximum primer Tm °C (default 65).' },
      gc_min: { type: 'number', description: 'Minimum primer GC% (default 40).' },
      gc_max: { type: 'number', description: 'Maximum primer GC% (default 60).' },
      amplicon_min: { type: 'integer', description: 'Minimum amplicon length bp (default 80).' },
      amplicon_max: { type: 'integer', description: 'Maximum amplicon length bp (default 1000).' },
      gc_clamp: { type: 'integer', description: 'Consecutive G/C bases required at the primer 3\' end (0-3, default 1). Replaces require_gc_clamp.' },
      require_gc_clamp: { type: 'boolean', description: 'Deprecated alias for gc_clamp: true = 1, false = 0. gc_clamp wins when both are given.' },
      max_run: { type: 'integer', description: 'Maximum allowed run of identical bases (default 3).' },
      max_self_any: { type: 'number', description: 'Maximum self-complementarity alignment score (match +1/mismatch -1/gap -0.25; default 8, the Primer3 default).' },
      max_self_end: { type: 'number', description: 'Maximum 3\'-anchored self-complementarity score (default 3, the Primer3 default).' },
      max_hairpin_tm: { type: 'number', description: 'Maximum hairpin folding Tm in °C (default 47, the Primer3 default).' },
      max_dimer_tm: { type: 'number', description: 'Maximum primer-dimer duplex Tm in °C (default 47, the Primer3 default).' },
      max_dimer_end_tm: { type: 'number', description: 'Maximum dimer Tm when a 3\' end participates in °C (default 47, the Primer3 default).' },
      max_end_stability: { type: 'number', description: 'Maximum |ΔG(37 °C)| of the last five 3\' bases in kcal/mol (default 9.0, the Primer3 default).' },
      max_end_gc: { type: 'integer', description: 'Maximum G/C bases allowed in the last five 3\' bases (default 5, the Primer3 default).' },
      max_tm_delta: { type: 'number', description: 'Maximum |Tm(forward) - Tm(reverse)| in °C (default 3).' },
      max_mismatches: { type: 'integer', description: 'Maximum primer-template mismatches the designer may introduce (0-5, default 0 = exact match required). Only used when no exact primer passes the constraints in a window; mismatches are never placed on the 3\'-terminal base.' },
      max_3prime_mismatches: { type: 'integer', description: 'Maximum mismatches tolerated inside the 3\'-terminal critical zone (mismatch_3prime_zone bases before the terminal base); default 0 (none).' },
      mismatch_3prime_zone: { type: 'integer', description: 'Length of the 3\'-terminal critical zone in bases (1-10, default 5); mismatches inside it require max_3prime_mismatches > 0.' },
      check_mispriming: { type: 'boolean', description: 'Check that the 3\' tail of each primer has no extra annealing sites on the template (either strand); default false. Extra sites are reported and penalized, and pairs beyond mispriming_max_sites are rejected.' },
      mispriming_3prime_bases: { type: 'integer', description: 'Length of the 3\' tail checked for non-specific annealing (6-10, default 8).' },
      mispriming_max_mismatches: { type: 'integer', description: 'Mismatches tolerated between the 3\' tail and a site for it to count as annealing (0-2, default 1); the terminal base must always pair.' },
      mispriming_max_sites: { type: 'integer', description: 'Maximum extra annealing sites allowed per primer (0-20, default 1); pairs with more are rejected.' },
      max_results: { type: 'integer', description: 'Maximum pairs to return (default 5).' },
      na_mm: { type: 'number', description: 'v13: monovalent cation concentration in mM for the Tm model (default 50; von Ahsen 2001 magnesium equivalence).' },
      mg_mm: { type: 'number', description: 'v13: Mg2+ concentration in mM (default 1.5).' },
      dntp_mm: { type: 'number', description: 'v13: dNTP concentration in mM (default 0.8).' },
      primer_nm: { type: 'number', description: 'v13: primer concentration in nM (default 200).' },
      target_position: { type: 'integer', description: 'v13: 1-based template position the primer 3\' ends should land near (SNP / site-directed design); pairs are ranked by the distance of the nearer 3\' end.' },
      target_penalty: { type: 'number', description: 'v13: ranking penalty per bp of 3\'-end-to-target distance (default 0.5).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['pairs', 'conditions'],
    properties: {
      conditions: {
        type: 'object',
        additionalProperties: false,
        required: ['na_mm', 'mg_mm', 'dntp_mm', 'primer_nm'],
        properties: {
          na_mm: { type: 'number', description: 'Monovalent cations used by the Tm model, mM.' },
          mg_mm: { type: 'number', description: 'Mg2+ used by the Tm model, mM.' },
          dntp_mm: { type: 'number', description: 'dNTP used by the Tm model, mM.' },
          primer_nm: { type: 'number', description: 'Primer concentration used by the Tm model, nM.' },
        },
      },
      pairs: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['forward', 'reverse', 'amplicon', 'penalty'],
          properties: {
            forward: PRIMER_SCHEMA,
            reverse: PRIMER_SCHEMA,
            amplicon: {
              type: 'object',
              additionalProperties: false,
              required: ['start', 'end', 'length'],
              properties: {
                start: { type: 'integer' },
                end: { type: 'integer' },
                length: { type: 'integer' },
              },
            },
            target_distance: { type: 'integer', description: 'v13: bp between the nearer primer 3\' end and target_position (present only when target_position is given).' },
            penalty: { type: 'number' },
          },
        },
      },
    },
  },
  render(value) {
    if (value.pairs.length === 0) {
      return 'no primer pair satisfied all constraints — relax Tm/GC/amplicon windows or disable the GC clamp and retry.';
    }
    const lines = [
      `Tm model conditions: ${value.conditions.na_mm} mM Na+ / ${value.conditions.mg_mm} mM Mg2+ / ${value.conditions.dntp_mm} mM dNTP / ${value.conditions.primer_nm} nM primer (SantaLucia 1998 NN — an estimate).`,
      `${value.pairs.length} candidate primer pair(s), best first:`,
    ];
    const mismatchLine = (label, primer) => {
      if (primer.mismatch_count > 0) {
        const details = primer.mismatches
          .map((m) => `5'-pos ${m.position} ${m.template_base}→${m.primer_base} (template bp ${m.template_position}, ${m.distance_from_3prime} bp from 3')`)
          .join('; ');
        lines.push(`  ${label} carries ${primer.mismatch_count} mismatch(es) vs template: ${details}`);
      }
    };
    const misprimingLine = (label, primer) => {
      if (primer.mispriming_count > 0) {
        const details = primer.mispriming_sites
          .map((s) => `bp ${s.position} (${s.strand} strand, ${s.matches} matches)`)
          .join('; ');
        lines.push(`  ${label} 3' tail anneals at ${primer.mispriming_count} extra site(s): ${details}`);
      }
    };
    for (const [index, pair] of value.pairs.entries()) {
      lines.push(`#${index + 1} amplicon ${pair.amplicon.start}-${pair.amplicon.end} (${pair.amplicon.length} bp)${pair.target_distance !== undefined ? `, nearer 3' end ${pair.target_distance} bp from target_position` : ''}, penalty ${pair.penalty}`);
      lines.push(`  F ${pair.forward.sequence}  (${pair.forward.start}-${pair.forward.end}, Tm ${pair.forward.tm} °C, GC ${pair.forward.gc_percent}%, self ${pair.forward.self_any}/${pair.forward.self_end}, hairpin ${pair.forward.hairpin_tm} °C)`);
      lines.push(`  R ${pair.reverse.sequence}  (${pair.reverse.start}-${pair.reverse.end}, Tm ${pair.reverse.tm} °C, GC ${pair.reverse.gc_percent}%, self ${pair.reverse.self_any}/${pair.reverse.self_end}, hairpin ${pair.reverse.hairpin_tm} °C)`);
      mismatchLine('F', pair.forward);
      mismatchLine('R', pair.reverse);
      misprimingLine('F', pair.forward);
      misprimingLine('R', pair.reverse);
    }
    return lines.join('\n');
  },
  execute(args) {
    const { pairs, opts } = designPrimers(args.template, {
      regionStart: args.region_start,
      regionEnd: args.region_end,
      lenMin: args.primer_len_min,
      lenMax: args.primer_len_max,
      tmMin: args.tm_min,
      tmMax: args.tm_max,
      gcMin: args.gc_min,
      gcMax: args.gc_max,
      ampliconMin: args.amplicon_min,
      ampliconMax: args.amplicon_max,
      gcClamp: args.gc_clamp ?? (args.require_gc_clamp === true ? 1 : args.require_gc_clamp === false ? 0 : undefined),
      maxRun: args.max_run,
      maxSelfAny: args.max_self_any,
      maxSelfEnd: args.max_self_end,
      maxHairpinTm: args.max_hairpin_tm,
      maxDimerTm: args.max_dimer_tm,
      maxDimerEndTm: args.max_dimer_end_tm,
      maxEndStability: args.max_end_stability,
      maxEndGc: args.max_end_gc,
      maxTmDelta: args.max_tm_delta,
      maxMismatches: args.max_mismatches,
      max3PrimeMismatches: args.max_3prime_mismatches,
      mismatch3PrimeZone: args.mismatch_3prime_zone,
      checkMispriming: args.check_mispriming,
      mispriming3PrimeBases: args.mispriming_3prime_bases,
      misprimingMaxMismatches: args.mispriming_max_mismatches,
      misprimingMaxSites: args.mispriming_max_sites,
      maxResults: args.max_results,
      naMm: args.na_mm,
      mgMm: args.mg_mm,
      dntpMm: args.dntp_mm,
      primerNm: args.primer_nm,
      targetPosition: args.target_position,
      targetPenalty: args.target_penalty,
    });
    return {
      pairs,
      conditions: {
        na_mm: opts.naMm,
        mg_mm: opts.mgMm,
        dntp_mm: opts.dntpMm,
        primer_nm: opts.primerNm,
      },
    };
  },
});

// ── v17: TaqMan probe design and multiplex compatibility ────────────────────

const PROBE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sequence', 'start', 'end', 'length', 'orientation', 'tm', 'gc_percent', 'five_prime_g', 'three_prime_g', 'self_any', 'self_end', 'hairpin_tm', 'repeats', 'runs', 'distance_from_primer_3prime', 'penalty', 'notes'],
  properties: {
    sequence: { type: 'string', description: 'Probe sequence 5\'→3\' as it should be ordered (reverse-oriented probes are reported reverse-complemented).' },
    chemistry: { type: 'string', enum: Object.keys(PROBE_CHEMISTRY), description: 'Probe chemistry this candidate was designed for.' },
    chemistry_label: { type: 'string' },
    tm_model: { type: 'string', description: 'What the reported Tm is (and, for MGB, what it is not).' },
    start: { type: 'integer', description: '1-based top-strand start of the probe binding site on the template.' },
    end: { type: 'integer', description: '1-based top-strand end of the probe binding site.' },
    length: { type: 'integer' },
    orientation: { type: 'string', enum: ['forward', 'reverse'], description: 'forward = read on the top strand (the preferred orientation, same direction as the forward primer); reverse = the probe is read on the bottom strand.' },
    tm: { type: 'number', description: 'NN Tm in °C (SantaLucia 1998 with the primer engine\'s salt and concentration correction) — an estimate.' },
    gc_percent: { type: 'number' },
    tm_delta_vs_primer: { type: 'number', description: 'Probe Tm minus the hotter primer Tm, °C; the design target is a positive margin (default ≥ 5).' },
    five_prime_g: { type: 'boolean', description: 'A 5\' terminal G quenches the reporter before cleavage; such probes are filtered out unless nothing else exists.' },
    three_prime_g: { type: 'boolean', description: 'A 3\' terminal G lets a short probe extend without cleavage; filtered out unless allow_3prime_g is set.' },
    self_any: { type: 'number' },
    self_end: { type: 'number' },
    hairpin_tm: { type: 'number' },
    dimer_tm_vs_forward: { type: 'number', description: 'Most stable duplex Tm between the probe and the forward primer, °C.' },
    dimer_tm_vs_reverse: { type: 'number', description: 'Most stable duplex Tm between the probe and the reverse primer, °C.' },
    repeats: { type: 'integer' },
    runs: { type: 'array', items: RUN_SCHEMA },
    distance_from_primer_3prime: { type: 'integer', description: 'Bases between the probe\'s near end and the 3\' end of the primer it follows in the amplicon (the primer base itself is not counted).' },
    midpoint_offset: { type: 'number', description: 'Signed distance of the probe midpoint from the amplicon centre, bp.' },
    penalty: { type: 'number', description: 'Ranking penalty (lower is better); the components are all visible in the other fields.' },
    notes: { type: 'array', items: { type: 'string' } },
  },
};

const CONDITIONS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['na_mm', 'mg_mm', 'dntp_mm', 'primer_nm'],
  properties: {
    na_mm: { type: 'number', description: 'Monovalent cations used by the Tm model, mM.' },
    mg_mm: { type: 'number', description: 'Mg2+ used by the Tm model, mM.' },
    dntp_mm: { type: 'number', description: 'dNTP used by the Tm model, mM.' },
    primer_nm: { type: 'number', description: 'Primer concentration used by the Tm model, nM.' },
  },
};

const taqmanTool = (ctx) => define({
  safe: (args) => args.save_path === undefined || args.save_path === '',
  name: 'molbio_design_taqman',
  description: 'Design a TaqMan (5\'-nuclease, hydrolysis probe) assay: it runs the standard primer-pair designer first (qPCR-sized amplicons, 70-200 bp by default), then places a probe inside the amplicon between the primers and applies the probe rules — no 5\' terminal G (it quenches the reporter), probe Tm at least min_tm_delta °C above the hotter primer, no mononucleotide run or repeat, bounded self-complementarity, and a check that the probe does not dimerize with either primer. Each assay reports the primer pair, the probe (sequence to order, position, orientation, Tm margin) and a transparent ranking penalty. Probe and primer Tm are the same SantaLucia-1998 nearest-neighbour estimates the other molbio tools use; they are design heuristics, not an efficiency prediction. The probe-Tm margin RANKS candidate amplicons and is reported with each one: when the top assay\'s margin falls short of min_tm_delta the result says so — pass that note on instead of re-ranking or tightening the Tm window, unless the user explicitly asks for a stricter margin.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Template sequence to design the assay on (IUPAC).'),
      probe_len_min: { type: 'integer', description: 'Minimum probe length (default 18).' },
      probe_len_max: { type: 'integer', description: 'Maximum probe length (default 27, max 40).' },
      probe_tm_min: { type: 'number', description: 'Minimum probe Tm °C (default 58).' },
      probe_tm_max: { type: 'number', description: 'Maximum probe Tm °C (default 72).' },
      probe_gc_min: { type: 'number', description: 'Minimum probe GC% (default 40).' },
      probe_gc_max: { type: 'number', description: 'Maximum probe GC% (default 65).' },
      min_tm_delta: { type: 'number', description: 'Required probe Tm margin above the hotter primer, °C (default 5). When nothing clears it, the best available probe is reported with a note.' },
      probe_max_run: { type: 'integer', description: 'Maximum mononucleotide run allowed in the probe (2-8, default 4).' },
      probe_max_self_any: { type: 'number', description: 'Maximum Primer3-style self-complementarity score for the probe (default 8).' },
      probe_min_distance_from_primer: { type: 'integer', description: 'Bases the probe keeps clear of each primer binding site (0-12, default 1).' },
      allow_3prime_g: { type: 'boolean', description: 'Allow a 3\' terminal G in the probe (default false: such a probe can extend without cleavage).' },
      max_probes_per_amplicon: { type: 'integer', description: 'Probe candidates reported per amplicon (1-10, default 3).' },
      max_amplicons: { type: 'integer', description: 'Amplicons reported (1-50, default 5).' },
      probe_chemistry: { type: 'string', enum: Object.keys(PROBE_CHEMISTRY), description: 'taqman (standard dual-labelled, 18-27 nt, Tm 58-72) or mgb (13-20 nt, unmodified NN Tm 48-60; the MGB modification raises the real Tm, which the NN model does not predict). Default taqman.' },
      reporter: { type: 'string', enum: ['FAM', 'HEX', 'VIC', 'JOE', 'TET', 'Cy5', 'ROX', 'Texas Red'], description: '5\' reporter dye for the ordering sheet (default FAM).' },
      quencher: { type: 'string', enum: ['BHQ1', 'BHQ2', 'TAMRA', 'NFQ-MGB'], description: '3\' quencher for the ordering sheet; defaults to NFQ-MGB for mgb and BHQ1 otherwise.' },
      primer_scale: { type: 'string', enum: ['25nm', '50nm', '100nm', '200nm'], description: 'Synthesis scale for primers (default 25nm).' },
      probe_scale: { type: 'string', enum: ['25nm', '50nm', '100nm', '200nm'], description: 'Synthesis scale for probes (default 25nm).' },
      primer_purification: { type: 'string', enum: ['standard', 'hplc', 'page'], description: 'Purification for primers (default standard).' },
      probe_purification: { type: 'string', enum: ['standard', 'hplc', 'page'], description: 'Purification for probes (default hplc).' },
      save_path: { type: 'string', description: 'Optional CSV path for the ordering sheet (primers + probes).' },
      primer_options: {
        type: 'object',
        additionalProperties: true,
        description: 'Optional primer-engine overrides (amplicon_min/amplicon_max/tm_min/tm_max/gc_min/gc_max/region_start/region_end/na_mm/mg_mm/dntp_mm/primer_nm/...): the assay designer defaults to 70-200 bp amplicons, which is what a hydrolysis-probe assay needs.',
        properties: {
          amplicon_min: { type: 'integer' },
          amplicon_max: { type: 'integer' },
          tm_min: { type: 'number' },
          tm_max: { type: 'number' },
          gc_min: { type: 'number' },
          gc_max: { type: 'number' },
          region_start: { type: 'integer' },
          region_end: { type: 'integer' },
          na_mm: { type: 'number' },
          mg_mm: { type: 'number' },
          dntp_mm: { type: 'number' },
          primer_nm: { type: 'number' },
        },
      },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['assays', 'conditions', 'probe_chemistry', 'probe_options', 'order', 'saved_to', 'notes'],
    properties: {
      conditions: CONDITIONS_SCHEMA,
      probe_chemistry: { type: 'string', enum: Object.keys(PROBE_CHEMISTRY) },
      order: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['assay', 'role', 'name', 'sequence', 'length', 'tm_celsius', 'gc_percent', 'modification', 'scale', 'purification', 'notes'],
          properties: {
            assay: { type: 'integer' },
            role: { type: 'string', enum: ['forward', 'reverse', 'probe'] },
            name: { type: 'string' },
            sequence: { type: 'string' },
            length: { type: 'integer' },
            tm_celsius: { type: 'number' },
            gc_percent: { type: 'number' },
            modification: { type: 'string' },
            scale: { type: 'string' },
            purification: { type: 'string' },
            notes: { type: 'string' },
          },
        },
      },
      saved_to: { type: 'string' },
      assays: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['forward', 'reverse', 'amplicon', 'probe', 'pair_penalty', 'assay_penalty'],
          properties: {
            forward: PRIMER_SCHEMA,
            reverse: PRIMER_SCHEMA,
            amplicon: {
              type: 'object',
              additionalProperties: false,
              required: ['start', 'end', 'length'],
              properties: { start: { type: 'integer' }, end: { type: 'integer' }, length: { type: 'integer' } },
            },
            probe: PROBE_SCHEMA,
            pair_penalty: { type: 'number', description: 'Penalty the primer engine gave this pair.' },
            assay_penalty: { type: 'number', description: 'Combined pair + probe penalty used to rank assays (lower is better).' },
          },
        },
      },
      probe_options: {
        type: 'object',
        additionalProperties: false,
        required: ['chemistry', 'chemistry_label', 'tm_model', 'length', 'tm', 'gc', 'min_tm_delta_vs_primer'],
        properties: {
          chemistry: { type: 'string', enum: Object.keys(PROBE_CHEMISTRY) },
          chemistry_label: { type: 'string' },
          tm_model: { type: 'string' },
          length: { type: 'array', items: { type: 'integer' } },
          tm: { type: 'array', items: { type: 'number' } },
          gc: { type: 'array', items: { type: 'number' } },
          min_tm_delta_vs_primer: { type: 'number' },
        },
      },
      primer_options: {
        type: 'object',
        additionalProperties: false,
        required: ['region', 'amplicon', 'tm', 'gc'],
        description: 'The primer-engine windows this assay design actually used.',
        properties: {
          region: { type: 'array', items: { type: 'integer' } },
          amplicon: { type: 'array', items: { type: 'integer' } },
          tm: { type: 'array', items: { type: 'number' } },
          gc: { type: 'array', items: { type: 'number' } },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    if (value.assays.length === 0) {
      return ['no TaqMan assay satisfied the constraints.', ...value.notes, 'Relax the probe Tm/GC/length windows or the primer amplicon window and retry.'].join('\n');
    }
    const lines = [
      `Tm model conditions: ${value.conditions.na_mm} mM Na+ / ${value.conditions.mg_mm} mM Mg2+ / ${value.conditions.dntp_mm} mM dNTP / ${value.conditions.primer_nm} nM primer (SantaLucia 1998 NN — an estimate).`,
      `Probe chemistry: ${value.probe_options.chemistry_label}; ${value.probe_options.tm_model}. Probe window ${value.probe_options.length[0]}-${value.probe_options.length[1]} nt, Tm ${value.probe_options.tm[0]}-${value.probe_options.tm[1]} °C.`,
      `${value.assays.length} TaqMan assay candidate(s), best first:`,
    ];
    for (const [index, assay] of value.assays.entries()) {
      const probe = assay.probe;
      lines.push(`#${index + 1} amplicon ${assay.amplicon.start}-${assay.amplicon.end} (${assay.amplicon.length} bp), penalty ${assay.assay_penalty}`);
      lines.push(`  F ${assay.forward.sequence}  (${assay.forward.start}-${assay.forward.end}, Tm ${assay.forward.tm} °C, GC ${assay.forward.gc_percent}%)`);
      lines.push(`  R ${assay.reverse.sequence}  (${assay.reverse.start}-${assay.reverse.end}, Tm ${assay.reverse.tm} °C, GC ${assay.reverse.gc_percent}%)`);
      const margin = probe.tm_delta_vs_primer === undefined
        ? ''
        : ` = ${probe.tm_delta_vs_primer >= 0 ? '+' : ''}${probe.tm_delta_vs_primer} °C vs the hotter primer`;
      lines.push(`  P ${probe.sequence}  (${probe.start}-${probe.end}, ${probe.orientation}-oriented, ${probe.length} nt, Tm ${probe.tm} °C${margin}, GC ${probe.gc_percent}%, ${probe.distance_from_primer_3prime} bp from the primer 3' end)`);
      if (probe.notes.length > 0) lines.push(`    probe flags: ${probe.notes.join('; ')}`);
    }
    for (const note of value.notes) lines.push(`note: ${note}`);
    if (value.saved_to !== '') lines.push(`ordering CSV (${value.order.length} oligo row(s)) saved to ${value.saved_to}`);
    lines.push('Label the probe 5\' with the reporter and 3\' with the quencher; Tm values are estimates, not an efficiency prediction.');
    if (value.probe_options.chemistry === 'mgb') lines.push('MGB probes: the reported probe Tm is the unmodified DNA NN estimate — the modification raises it, so verify the final Tm with the supplier before ordering.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const probeArgs = {
      probeChemistry: args.probe_chemistry,
      probeLenMin: args.probe_len_min,
      probeLenMax: args.probe_len_max,
      probeTmMin: args.probe_tm_min,
      probeTmMax: args.probe_tm_max,
      probeGcMin: args.probe_gc_min,
      probeGcMax: args.probe_gc_max,
      minTmDelta: args.min_tm_delta,
      maxRun: args.probe_max_run,
      maxSelfAny: args.probe_max_self_any,
      minDistanceFromPrimer: args.probe_min_distance_from_primer,
      allowThreePrimeG: args.allow_3prime_g,
      maxProbesPerAmplicon: args.max_probes_per_amplicon,
      maxAmplicons: args.max_amplicons,
    };
    // Validate the probe windows and the nested primer windows before designing,
    // so a bad option is reported as itself rather than as "no assay found".
    resolveProbeOptions({ ...probeArgs, primer_options: args.primer_options ?? {} });
    const design = designTaqmanProbes(args.sequence, { ...probeArgs, primer_options: args.primer_options ?? {} });
    const order = taqmanOrderRows(design.assays, {
      chemistry: design.probe_chemistry,
      reporter: args.reporter,
      quencher: args.quencher,
      primerScale: args.primer_scale,
      probeScale: args.probe_scale,
      primerPurification: args.primer_purification,
      probePurification: args.probe_purification,
    });
    let savedTo = '';
    if (args.save_path !== undefined && args.save_path !== '') {
      const fs = fsService(ctx);
      const policy = resolveSandboxPolicy(ctx, exec);
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, taqmanOrderCsv(order), policy);
      savedTo = file;
    }
    return { ...design, order, saved_to: savedTo };
  },
});

const MULTIPLEX_PRIMER_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'sequence'],
  properties: {
    name: { type: 'string', description: 'Target/amplicon name used in the report.' },
    sequence: { type: 'string', description: 'Template the pair was designed on (each target may have its own).' },
    forward: { type: 'string', description: 'Forward primer 5\'→3\'.' },
    reverse: { type: 'string', description: 'Reverse primer 5\'→3\'.' },
    forward_tm: { type: 'number', description: 'Known forward-primer Tm °C; recomputed from the sequence when omitted.' },
    reverse_tm: { type: 'number', description: 'Known reverse-primer Tm °C; recomputed from the sequence when omitted.' },
    amplicon_start: { type: 'integer', description: '1-based amplicon start on the template (used for the size-separation check).' },
    amplicon_end: { type: 'integer', description: '1-based amplicon end (used for the size-separation check).' },
  },
};

const multiplexTool = define({
  name: 'molbio_multiplex_check',
  description: 'Check whether several primer pairs can share one multiplex tube — one call answers the whole panel: every primer-primer interaction with the most stable (any) and 3\'-anchored duplex Tm (flagged above dimer_tm_threshold), unintended 3\'-tail annealing in the primer\'s own template and in the other targets\' templates, amplicon sizes too close to resolve on a gel, plus concrete redesign advice. Design the pairs first (molbio_design_primers) and pass them all in `targets`; do not pre-screen the panel pair-by-pair with align, primer_tm, primer_check or pcr_simulate — that recomputes what this call reports. Every Tm comes from the primer designer\'s NN model and is a risk estimate, not a prediction of the multiplex result.',
  parameters: {
    type: 'object',
    required: ['targets'],
    properties: {
      targets: { type: 'array', items: MULTIPLEX_PRIMER_IN_SCHEMA, description: 'One entry per amplicon: template sequence + the primer pair (and optional amplicon coordinates).' },
      dimer_tm_threshold: { type: 'number', description: 'Duplex Tm above which a primer-primer interaction is a conflict, °C (default 47, the Primer3 default).' },
      min_size_separation_bp: { type: 'integer', description: 'Amplicon size difference below which two bands are called indistinguishable (default 20).' },
      warn_size_separation_bp: { type: 'integer', description: 'Amplicon size difference below which two bands are called close (default 40).' },
      mispriming_3prime_bases: { type: 'integer', description: 'Length of the 3\' tail checked for unintended annealing (6-10, default 8).' },
      mispriming_max_mismatches: { type: 'integer', description: 'Mismatches tolerated for an own-template annealing site to count (0-2, default 1). Cross-template hits always require a perfect tail.' },
      annealing_offset_c: { type: 'number', description: 'Recommendation offset below the lowest primer Tm, °C (0-15, default 3).' },
      annealing_window_c: { type: 'number', description: 'Half-width of the recommended annealing range, °C (0-5, default 1).' },
      tm_spread_warn_c: { type: 'number', description: 'Primer-Tm spread above which one annealing temperature is called a compromise (°C, default 5).' },
      primer_concentration_nm: { type: 'number', description: 'Starting primer concentration for the plan, nM (20-1000, default 200).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['compatible', 'target_count', 'template_count', 'primer_count', 'primers', 'interactions', 'conflicting_interactions', 'cross_target_conflicts', 'mispriming', 'cross_template_mispriming', 'amplicons', 'size_conflicts', 'annealing', 'primer_concentrations', 'concentration_note', 'advice', 'notes'],
    properties: {
      compatible: { type: 'boolean', description: 'False when any cross-target dimer, cross-template anneal or indistinguishable amplicon size was found.' },
      target_count: { type: 'integer' },
      template_count: { type: 'integer', description: 'Distinct template sequences (targets sharing a template are counted once).' },
      primer_count: { type: 'integer' },
      primers: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['target', 'role', 'sequence', 'tm', 'gc_percent', 'hairpin_tm', 'self_any', 'self_end', 'runs'],
          properties: {
            target: { type: 'string' },
            role: { type: 'string', enum: ['forward', 'reverse'] },
            sequence: { type: 'string' },
            tm: { type: 'number' },
            gc_percent: { type: 'number' },
            hairpin_tm: { type: 'number' },
            self_any: { type: 'number' },
            self_end: { type: 'number' },
            runs: { type: 'integer' },
          },
        },
      },
      interactions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['a', 'b', 'cross_target', 'any_tm', 'end_tm', 'conflict'],
          properties: {
            a: { type: 'string', description: 'First primer, as "target/role".' },
            b: { type: 'string' },
            cross_target: { type: 'boolean' },
            any_tm: { type: 'number', description: 'Most stable duplex Tm between the two primers, °C.' },
            end_tm: { type: 'number', description: 'Most stable duplex Tm that involves a 3\' end, °C (the extension-relevant number).' },
            conflict: { type: 'boolean' },
          },
        },
      },
      conflicting_interactions: { type: 'integer' },
      cross_target_conflicts: { type: 'integer' },
      mispriming: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['primer', 'scope', 'target', 'count', 'perfect_count', 'sites'],
          properties: {
            primer: { type: 'string' },
            scope: { type: 'string', enum: ['own_template', 'other_templates'] },
            target: { type: 'string' },
            count: { type: 'integer' },
            perfect_count: { type: 'integer' },
            templates: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['template', 'positions', 'count'],
                properties: {
                  template: { type: 'integer', description: 'Index (1-based) into the distinct template list.' },
                  positions: { type: 'array', items: { type: 'integer' } },
                  count: { type: 'integer' },
                },
              },
            },
            sites: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['strand', 'position', 'matches'],
                properties: {
                  strand: { type: 'string', enum: ['top', 'bottom'] },
                  position: { type: 'integer' },
                  matches: { type: 'integer' },
                },
              },
            },
          },
        },
      },
      cross_template_mispriming: { type: 'integer' },
      amplicons: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          properties: {
            name: { type: 'string' },
            start: { type: 'integer', description: '1-based amplicon start, when the caller supplied coordinates.' },
            end: { type: 'integer' },
            length: { type: 'integer', description: 'Amplicon length in bp, present only when coordinates were given.' },
          },
        },
      },
      size_conflicts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['a', 'b', 'difference_bp', 'severity'],
          properties: {
            a: { type: 'string' },
            b: { type: 'string' },
            a_length: { type: 'integer' },
            b_length: { type: 'integer' },
            difference_bp: { type: 'integer' },
            severity: { type: 'string', enum: ['indistinguishable', 'close'] },
          },
        },
      },
      annealing: {
        description: 'Annealing-temperature recommendation, or null when no primer sequence was supplied.',
        oneOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['min_primer_tm', 'max_primer_tm', 'spread_c', 'recommended_c', 'range_c', 'limiting_primer', 'offset_c', 'window_c', 'tm_spread_ok', 'note'],
            properties: {
              min_primer_tm: { type: 'number' },
              max_primer_tm: { type: 'number' },
              spread_c: { type: 'number' },
              recommended_c: { type: 'number' },
              range_c: { type: 'array', items: { type: 'number' } },
              limiting_primer: { type: 'string', description: 'The lowest-Tm primer, as "target/role".' },
              offset_c: { type: 'number' },
              window_c: { type: 'number' },
              tm_spread_ok: { type: 'boolean' },
              note: { type: 'string' },
            },
          },
          { type: 'null' },
        ],
      },
      primer_concentrations: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['target', 'recommended_nm', 'rationale'],
          properties: {
            target: { type: 'string' },
            recommended_nm: { type: 'number' },
            rationale: { type: 'string' },
          },
        },
      },
      concentration_note: { type: 'string' },
      advice: { type: 'array', items: { type: 'string' } },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      `multiplex panel: ${value.target_count} target(s) on ${value.template_count} template(s), ${value.primer_count} primer(s) — ${value.compatible ? 'no blocking conflict found' : 'NOT compatible as designed'}`,
      `primer-primer interactions above the dimer threshold: ${value.conflicting_interactions} (${value.cross_target_conflicts} cross-target)`,
      `unintended annealing: ${value.mispriming.length} primer(s) affected, ${value.cross_template_mispriming} matching another target's template`,
      `amplicon size conflicts: ${value.size_conflicts.length}`,
    ];
    for (const conflict of value.size_conflicts) {
      lines.push(`  ${conflict.a} (${conflict.a_length ?? '?'} bp) vs ${conflict.b} (${conflict.b_length ?? '?'} bp): ${conflict.difference_bp} bp apart — ${conflict.severity}`);
    }
    if (value.annealing !== null) {
      const annealing = value.annealing;
      lines.push(`annealing temperature: ${annealing.recommended_c} °C (range ${annealing.range_c[0]}-${annealing.range_c[1]} °C) — lowest-Tm primer ${annealing.limiting_primer} at ${annealing.min_primer_tm} °C, spread ${annealing.spread_c} °C${annealing.tm_spread_ok ? '' : ' (spread above the warning threshold)'}`);
    }
    if (value.primer_concentrations.length > 0) {
      lines.push(`primer concentration plan (nM): ${value.primer_concentrations.map((entry) => `${entry.target} ${entry.recommended_nm}`).join(', ')}`);
      if (value.concentration_note !== '') lines.push(`  ${value.concentration_note}`);
    }
    for (const entry of value.mispriming.slice(0, 8)) {
      const where = entry.scope === 'other_templates'
        ? `templates ${entry.templates.map((template) => `${template.template} @ ${template.positions.join('/')}`).join('; ')}`
        : `${entry.sites.map((site) => `${site.position} (${site.strand})`).join(', ')}`;
      lines.push(`  ${entry.primer}: ${entry.count} unintended site(s) — ${where}`);
    }
    for (const conflict of value.interactions.filter((entry) => entry.conflict).slice(0, 8)) {
      lines.push(`  dimer ${conflict.a} x ${conflict.b}: any Tm ${conflict.any_tm} °C, 3' Tm ${conflict.end_tm} °C${conflict.cross_target ? ' (cross-target)' : ''}`);
    }
    for (const item of value.advice) lines.push(`advice: ${item}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  execute(args) {
    const options = {
      dimerTmThreshold: args.dimer_tm_threshold,
      minSizeSeparationBp: args.min_size_separation_bp,
      warnSizeSeparationBp: args.warn_size_separation_bp,
      mispriming3PrimeBases: args.mispriming_3prime_bases,
      misprimingMaxMismatches: args.mispriming_max_mismatches,
      annealingOffsetC: args.annealing_offset_c,
      annealingWindowC: args.annealing_window_c,
      tmSpreadWarnC: args.tm_spread_warn_c,
      primerConcentrationNm: args.primer_concentration_nm,
    };
    for (const [key, value] of Object.entries(options)) {
      if (value === undefined) delete options[key];
    }
    return checkMultiplex(args.targets, options);
  },
});

// ── v17: methylation-aware digests and double digests ───────────────────────

const METHYLATION_STATUS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['enzyme', 'site', 'sites', 'cut_positions', 'status', 'blocked_by', 'impaired_by'],
  properties: {
    enzyme: { type: 'string' },
    site: { type: 'string', description: 'Recognition site with the cut marked ((N/N) notation for type IIS).' },
    sites: { type: 'integer', description: 'Number of recognition events in this sequence (both strands).' },
    cut_positions: { type: 'array', items: { type: 'integer' }, description: '1-based top-strand cut positions.' },
    status: { type: 'string', enum: ['cuts', 'impaired', 'blocked', 'no_site'], description: 'cuts = usable; impaired = partial digest risk; blocked = will not cut this methylated template; no_site = no recognition site at all.' },
    blocked_by: { type: 'array', items: { type: 'string' }, description: 'Methylation marks that block this enzyme at one of its sites here.' },
    impaired_by: { type: 'array', items: { type: 'string' } },
    in_methylation_table: { type: 'boolean', description: 'True when the hand-transcribed methylation table carries this enzyme (false means "not known to be methylation-sensitive" rather than "insensitive").' },
  },
};

const methylationTool = define({
  name: 'molbio_methylation_check',
  description: 'Check whether Dam/Dcm methylation blocks a restriction digest, and pick enzymes that survive it. It finds every Dam (GATC) and Dcm (CCWGG, either strand) site in the sequence, reports which enzymes\' recognition sites those marks overlap, and classifies each enzyme as cuts / impaired / blocked / no_site — the classic "the enzyme is fine but the digest did not work" case is DNA prepared from a dam+/dcm+ E. coli host. Returns the usable enzyme list with cut positions and fragment sizes, the blocked and impaired ones, and advice. The methylation sensitivity table is a hand-transcribed quick reference (NEB/REBASE-style): verify against the supplier\'s current table before an experiment depends on it.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Template sequence (IUPAC).'),
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzymes to check; omit for the methylation-sensitive set the table covers, or pass ["common"] for the whole built-in enzyme table.' },
      marks: { type: 'array', items: { type: 'string', enum: ['dam', 'dcm'] }, description: 'Methylation marks to consider (default both).' },
      circular: { type: 'boolean', description: 'Treat the template as circular when computing fragment sizes (default false).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'circular', 'marks_checked', 'methylation_sites', 'sites_by_mark', 'enzymes_checked', 'blocked', 'impaired', 'usable', 'risky', 'recommended', 'per_enzyme', 'advice', 'notes'],
    properties: {
      length: { type: 'integer' },
      circular: { type: 'boolean' },
      marks_checked: { type: 'array', items: { type: 'string' } },
      methylation_sites: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['mark', 'site', 'start', 'sequence', 'strand', 'overlapping_enzymes'],
          properties: {
            mark: { type: 'string', enum: ['dam', 'dcm'] },
            site: { type: 'string', description: 'Recognition pattern of the mark (GATC / CCWGG).' },
            start: { type: 'integer', description: '1-based start of the methylated site on the top strand.' },
            sequence: { type: 'string', description: 'The actual bases at that site.' },
            strand: { type: 'string', enum: ['top', 'bottom'] },
            overlapping_enzymes: { type: 'array', items: { type: 'string' }, description: 'Methylation-sensitive enzymes whose own site overlaps this mark.' },
          },
        },
      },
      sites_by_mark: {
        type: 'object',
        additionalProperties: false,
        description: 'Site count per methylation mark actually checked (only the requested marks appear).',
        properties: {
          dam: { type: 'integer' },
          dcm: { type: 'integer' },
        },
      },
      enzymes_checked: { type: 'integer' },
      blocked: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['enzyme', 'by', 'sites'],
          properties: {
            enzyme: { type: 'string' },
            by: { type: 'array', items: { type: 'string' } },
            sites: { type: 'integer' },
          },
        },
      },
      impaired: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['enzyme', 'by', 'sites'],
          properties: {
            enzyme: { type: 'string' },
            by: { type: 'array', items: { type: 'string' } },
            sites: { type: 'integer' },
          },
        },
      },
      usable: { type: 'array', items: { type: 'string' }, description: 'Enzymes that cut this template and are not affected by its methylation.' },
      risky: { type: 'array', items: { type: 'string' }, description: 'Enzymes that cut the sequence but are blocked or impaired by its methylation.' },
      recommended: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['enzyme', 'cut_positions', 'fragments'],
          properties: {
            enzyme: { type: 'string' },
            cut_positions: { type: 'array', items: { type: 'integer' } },
            fragments: { type: 'array', items: { type: 'integer' }, description: 'Fragment sizes, largest first.' },
          },
        },
      },
      per_enzyme: { type: 'array', items: METHYLATION_STATUS_SCHEMA },
      advice: { type: 'array', items: { type: 'string' } },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      `${value.length} bp (${value.circular ? 'circular' : 'linear'}); methylation marks checked: ${value.marks_checked.join(', ')} — ${value.marks_checked.map((mark) => `${mark} ${value.sites_by_mark[mark] ?? 0}`).join(', ')} site(s)`,
      `${value.enzymes_checked} enzyme(s) checked: ${value.usable.length} usable, ${value.blocked.length} blocked, ${value.impaired.length} impaired`,
    ];
    if (value.blocked.length > 0) lines.push(`BLOCKED: ${value.blocked.map((entry) => `${entry.enzyme} (${entry.by.join('/')}, ${entry.sites} site(s))`).join(', ')}`);
    if (value.impaired.length > 0) lines.push(`impaired: ${value.impaired.map((entry) => `${entry.enzyme} (${entry.by.join('/')})`).join(', ')}`);
    if (value.usable.length > 0) {
      lines.push(`usable: ${value.usable.join(', ')}`);
      for (const entry of value.recommended.slice(0, 10)) {
        lines.push(`  ${entry.enzyme}: cut(s) ${entry.cut_positions.join(', ') || '—'} → fragments ${entry.fragments.join(', ')} bp`);
      }
    }
    for (const item of value.advice) lines.push(`advice: ${item}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  execute(args) {
    return analyzeMethylation(args.sequence, {
      enzymes: args.enzymes,
      marks: args.marks,
      circular: args.circular,
    });
  },
});

const DIGEST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'cut_positions', 'fragments'],
  properties: {
    name: { type: 'string' },
    cut_positions: { type: 'array', items: { type: 'integer' } },
    fragments: { type: 'array', items: { type: 'integer' } },
  },
};

const BUFFER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['key', 'label', 'nacl_mm', 'legacy'],
  properties: {
    key: { type: 'string' },
    label: { type: 'string' },
    nacl_mm: { type: 'number' },
    legacy: { type: 'boolean' },
  },
};

const doubleDigestTool = define({
  name: 'molbio_double_digest',
  description: 'Plan a double digest with two restriction enzymes: each enzyme\'s cut positions and fragments alone, the combined cut set and fragments (linear or circular), and whether the two enzymes share a reaction buffer in the reference table — when they do not, the answer is a sequential digest (cut, purify, cut) or a manufacturer\'s double-digest buffer. Use it instead of reasoning about two enzymes at once; buffer data is a hand-transcribed quick reference for the standard NEB series.',
  parameters: {
    type: 'object',
    required: ['sequence', 'first', 'second'],
    properties: {
      sequence: requiredString('Template sequence (IUPAC).'),
      first: requiredString('First enzyme name (from the built-in table).'),
      second: requiredString('Second enzyme name (must differ from the first).'),
      circular: { type: 'boolean', description: 'Circular template (default false).' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Extra enzyme names to include in the shared-buffer check (e.g. a third enzyme in the same tube).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['first', 'second', 'combined_cut_positions', 'combined_fragments', 'buffers', 'all_shared_buffers', 'sequential_required', 'advice', 'notes'],
    properties: {
      first: DIGEST_SCHEMA,
      second: DIGEST_SCHEMA,
      combined_cut_positions: { type: 'array', items: { type: 'integer' } },
      combined_fragments: { type: 'array', items: { type: 'integer' }, description: 'Fragment sizes of the double digest, largest first.' },
      buffers: { type: 'array', items: BUFFER_SCHEMA, description: 'Shared buffers to use (current colour-coded set preferred).' },
      all_shared_buffers: { type: 'array', items: BUFFER_SCHEMA, description: 'Every buffer the enzymes share, legacy ones included.' },
      sequential_required: { type: 'boolean' },
      advice: { type: 'array', items: { type: 'string' } },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      `${value.first.name}: cut(s) ${value.first.cut_positions.join(', ') || '—'} → ${value.first.fragments.join(', ')} bp`,
      `${value.second.name}: cut(s) ${value.second.cut_positions.join(', ') || '—'} → ${value.second.fragments.join(', ')} bp`,
      `double digest ${value.first.name} + ${value.second.name}: ${value.combined_cut_positions.length} cut(s) → ${value.combined_fragments.join(', ')} bp`,
      value.sequential_required
        ? 'no shared buffer in the reference table — sequential digest required'
        : `shared buffer(s): ${value.buffers.map((buffer) => buffer.label).join(', ')}`,
    ];
    for (const item of value.advice) lines.push(`advice: ${item}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  execute(args) {
    return planDoubleDigest(args.sequence, args.first, args.second, {
      circular: args.circular === true,
      enzymes: args.enzymes,
    });
  },
});

// ── GenBank parsing and plasmid maps ────────────────────────────────────────

const FEATURE_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['label', 'start', 'end'],
  properties: {
    label: { type: 'string' },
    type: { type: 'string', description: 'Feature type used for the color: CDS, gene, rep_origin, promoter, terminator, misc_feature, ...' },
    start: { type: 'integer', description: '1-based start position.' },
    end: { type: 'integer', description: '1-based end position (inclusive). For a multi-part location this is the OUTER bound, so it includes the gaps between the parts.' },
    strand: { type: 'integer', enum: [1, -1], description: '1 = forward, -1 = reverse complement (default 1).' },
    location: { type: 'string', description: 'The location exactly as the source file wrote it (e.g. "join(1..10,50..60)"); start/end are only its outer bounds.' },
    multi_part: { type: 'boolean', description: 'True when the location names several ranges, so that start-end spans a gap.' },
  },
};

/**
 * One feature line's span for a parser's rendered text. A multi-part location
 * says so inline: its start-end is the OUTER bound and covers the gaps, which
 * is the number a reader would otherwise mistake for the feature's length.
 */
function featureSpan(feature) {
  return feature.multi_part === true
    ? `${feature.start}-${feature.end} [multi-part ${feature.location}]`
    : `${feature.start}-${feature.end}`;
}

/** The trailing note a parser render adds when at least one feature was flattened. */
function multiPartNote(features) {
  const count = features.filter((feature) => feature.multi_part === true).length;
  return count === 0
    ? undefined
    : `note: ${count} feature(s) have a multi-part location (join/order, or several segments); start-end is their OUTER bound and includes the gaps — read "location" for the parts.`;
}

const parseGenbankTool = (ctx) => define({
  name: 'molbio_parse_genbank',
  description: 'Parse a GenBank flatfile record into structured data: locus name, accession, definition, topology (circular/linear), features (type, 1-based span, strand, label from /product or /gene), and the origin sequence. A feature whose location has several parts (join/order) comes back with `multi_part: true` and its original location string: `start`/`end` are then only the OUTER bounds and include the gaps, so read `location` before calling it a length. Feed the returned features to molbio_plasmid_map to draw the map.',
  parameters: {
    type: 'object',
    required: [],
    properties: {
      genbank: { type: 'string', description: 'Complete GenBank record text (LOCUS ... //).' },
      path: { type: 'string', description: 'Workspace path to a .gb/.gbk file; alternative to `genbank`. Prefer this for a file: retyping a record can corrupt the sequence (a dropped base changes the ORIGIN length, and a lost complement() flips a strand).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'length', 'features', 'sequence'],
    properties: {
      name: { type: 'string' },
      accession: { type: 'string' },
      definition: { type: 'string' },
      topology: { type: 'string', enum: ['circular', 'linear'] },
      length: { type: 'integer' },
      length_declared: { type: 'integer' },
      features_skipped: { type: 'integer' },
      features: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['type', 'start', 'end', 'strand', 'label'],
          properties: {
            type: { type: 'string' },
            start: { type: 'integer' },
            end: { type: 'integer' },
            strand: { type: 'integer', enum: [1, -1] },
            label: { type: 'string' },
            gene: { type: 'string' },
            product: { type: 'string' },
            note: { type: 'string' },
            location: { type: 'string' },
            multi_part: { type: 'boolean' },
          },
        },
      },
      sequence: { type: 'string' },
    },
  },
  render(value) {
    const lines = [
      `${value.name}${value.accession !== undefined ? ' (' + value.accession + ')' : ''}: ${value.length} bp${value.topology !== undefined ? ', ' + value.topology : ''}`,
      `${value.features.length} feature(s):`,
    ];
    for (const feature of value.features) {
      lines.push(`  ${feature.type} ${featureSpan(feature)} (${feature.strand === -1 ? 'complement' : 'forward'}): ${feature.label}`);
    }
    const note = multiPartNote(value.features);
    if (note !== undefined) lines.push(note);
    if (value.features_skipped !== undefined) lines.push(`note: ${value.features_skipped} feature(s) were dropped because their location could not be read.`);
    if (value.length_declared !== undefined) lines.push(`note: the LOCUS line declares ${value.length_declared} bp but ORIGIN holds ${value.length} bp; the sequence is what the tools use.`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const hasText = args.genbank !== undefined && args.genbank !== '';
    const hasPath = args.path !== undefined && args.path !== '';
    if (hasText === hasPath) throw new MolbioInputError('provide exactly one of genbank (the record text) or path (a .gb/.gbk file in the workspace)');
    const text = hasPath ? new TextDecoder().decode(await readFileBytes(ctx, exec, args.path)) : args.genbank;
    return parseGenBank(text);
  },
});

/** Safe default file name for a map. */
function svgFileName(name) {
  const cleaned = String(name).replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_').slice(0, 60);
  return (cleaned === '' ? 'plasmid' : cleaned) + '.svg';
}

/**
 * Write an SVG image into the session workspace through the sandboxed fs
 * seam, then (unless auto_view is false) hand it to the OS default viewer so
 * the user sees it without opening the file manually. Returns the written
 * path, whether the auto-view hand-off succeeded, and — for a call that passed
 * `attach_image: true` — the rasterized attachment outcome for the result.
 */
async function writeSvgFile(ctx, exec, args, svg, defaultName) {
  const fs = fsService(ctx);
  const policy = resolveSandboxPolicy(ctx, exec);
  const file = workspaceFilePath(args.output_path ?? svgFileName(defaultName), exec, policy?.workspaceRoot);
  await writeWorkspaceFile(fs, file, svg, policy);
  let viewed = false;
  if (args.auto_view !== false) {
    try {
      viewed = await openDefaultViewer(file);
    } catch {
      viewed = false;
    }
  }
  const stem = String(file).split(/[\\/]/).pop().replace(/\.[^.]*$/, '') || 'picture';
  return { file, viewed, attached: await withPictureOutputs(ctx, exec, args, svg, stem) };
}

/**
 * Write exact bytes into the session workspace through the sandboxed fs seam.
 *
 * DSH 0.3.0-rc.1 added `ctx.fs.writeBytes`; passing the session's
 * sandboxPolicy as the fifth argument keeps this write under the same fence as
 * every other mutation. A provider that still cannot store bytes fails loudly
 * (the png_path contract), never silently writes text nor bypasses the seam.
 */
async function writeWorkspaceBytes(ctx, exec, path, data) {
  const fs = fsService(ctx);
  const policy = resolveSandboxPolicy(ctx, exec);
  const file = workspaceFilePath(path, exec, policy?.workspaceRoot);
  try {
    if (typeof fs.writeBytes !== 'function') {
      throw new Error('the filesystem provider does not implement writeBytes (DSH 0.3.0-rc.1 or newer is required)');
    }
    const target = await fs.resolve(file);
    await fs.writeBytes(target, data, undefined, undefined, policy);
    return file;
  } catch (error) {
    throw new MolbioInputError(`could not write ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Auto-view one image written by a direct write path (clone/Golden Gate/qPCR/plot tools). */
async function autoViewWritten(args, file) {
  if (args.auto_view === false) return false;
  try {
    return await openDefaultViewer(file);
  } catch {
    return false;
  }
}

const plasmidMapTool = (ctx) => define({
  safe: false,
  name: 'molbio_plasmid_map',
  description: 'Render a plasmid map (circular by default, or linear) from a sequence plus features (from molbio_parse_genbank / molbio_parse_snapgene or hand-written) and WRITE it as a standalone SVG file in the session workspace. The tool writes the file itself and returns its path. When the user asks about the plasmid itself, relay the topology, feature count and cut-mark count the result states.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Full plasmid sequence (IUPAC).'),
      name: { type: 'string', description: 'Plasmid name shown in the map center (default "plasmid").' },
      circular: { type: 'boolean', description: 'Circular map (default true); false renders a linear track.' },
      features: { type: 'array', items: FEATURE_IN_SCHEMA, description: 'Features to draw with 1-based spans.' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Restriction enzymes to mark (names from the built-in table).' },
      gc_skew: { type: 'boolean', description: 'Draw the GC skew ring (default false).' },
      show_unique_cutters: { type: 'boolean', description: 'Mark enzymes that cut this sequence exactly once (green labels, default false).' },
      output_path: { type: 'string', description: 'Optional SVG file path; default: <name>.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application after writing (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['svg_path', 'name', 'length', 'circular', 'feature_count', 'enzyme_count'],
    properties: {
      svg_path: { type: 'string' },
      name: { type: 'string' },
      length: { type: 'integer' },
      circular: { type: 'boolean' },
      feature_count: { type: 'integer' },
      enzyme_count: { type: 'integer' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const enzymeNote = value.enzyme_count > 0
      ? `${value.enzyme_count} restriction enzyme cut site(s) marked.`
      : 'no restriction enzymes requested; pass `enzymes` to mark cut sites.';
    const viewNote = value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.';
    return `SVG plasmid map saved to ${value.svg_path} (${value.name}, ${value.length} bp, ${value.circular ? 'circular' : 'linear'}, ${value.feature_count} feature(s)). ${enzymeNote} ${viewNote}${imageNote(value)}`;
  },
  // The map card in the transcript/panel reads this meta (see mapCardMeta).
  presentationMeta(_args, value) {
    return mapCardMeta(value, cardSvgFor(value.svg_path));
  },
  async execute(args, exec) {
    const sequence = normalizeSequence(args.sequence, 'plasmid sequence');
    const features = (args.features ?? []).map((feature) => {
      if (!Number.isInteger(feature.start) || !Number.isInteger(feature.end) || feature.start < 1 || feature.end > sequence.length || feature.start > feature.end) {
        throw new MolbioInputError(`feature ${JSON.stringify(feature.label)} has invalid span ${feature.start}-${feature.end} (sequence length ${sequence.length})`);
      }
      return {
        label: feature.label,
        type: feature.type,
        start: feature.start,
        end: feature.end,
        strand: feature.strand ?? 1,
      };
    });
    const enzymes = [];
    if (args.enzymes !== undefined) {
      const enzymeNames = args.enzymes.length === 1 && args.enzymes[0] === 'common' ? ENZYME_NAMES : args.enzymes;
      for (const result of digest(sequence, enzymeNames, args.circular !== false)) {
        enzymes.push({ name: result.name, cut_offsets: result.cut_positions });
      }
    }
    const circular = args.circular !== false;
    const marks = [];
    if (args.show_unique_cutters === true) {
      for (const entry of uniqueCutters(sequence, '', undefined, circular).ideal.slice(0, 20)) {
        marks.push({ label: entry.name, positions: [entry.cut_position - 1], color: '#1f883d' });
      }
    }
    const name = args.name ?? 'plasmid';
    const svg = renderPlasmidMap({
      name,
      length: sequence.length,
      circular,
      features,
      enzymes,
      marks,
      sequence,
      gc_skew: args.gc_skew === true,
    });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, name);
    rememberCardSvg(file, svg);
    return mergePictureOutputs({
      svg_path: file,
      name,
      length: sequence.length,
      circular,
      feature_count: features.length,
      enzyme_count: enzymes.reduce((sum, enzyme) => sum + enzyme.cut_offsets.length, 0),
      auto_viewed: viewed,
    }, attached);
  },
});

// ── SnapGene .dna files ─────────────────────────────────────────────────────

const MAX_DNA_BYTES = 50 * 1024 * 1024;

/**
 * Resolve the session's sandbox policy for one tool call.
 *
 * Every write path needs this exact expression. It used to be copy-pasted at 17
 * call sites, which is 17 places to forget when `resolve()` gains an argument —
 * and a write with no policy is a write outside the session sandbox.
 */
function resolveSandboxPolicy(ctx, exec) {
  const service = ctx.get('sandboxPolicy');
  return service?.resolve({ ...exec?.agent !== undefined ? { session: exec.agent.session } : {} });
}

function fsService(ctx) {
  const fs = ctx.get('fs');
  if (fs === undefined) throw new MolbioInputError('the filesystem service is not available in this composition; reading .dna/.gb files needs ctx.fs');
  return fs;
}

async function readFileBytes(ctx, exec, path) {
  const fs = fsService(ctx);
  // Resolve a model-supplied relative name against the SESSION workspace, not
  // the provider's process cwd. `ctx.fs.resolve(path)` alone uses the backend
  // default (process.cwd()), which is why tool-fs asks `workingDirectory` for
  // the agent's cwd; the sandbox policy carries the same root here. Absolute
  // paths are still accepted unchanged (workspaceFilePath leaves them alone).
  const policy = resolveSandboxPolicy(ctx, exec);
  const target = await fs.resolve(workspaceFilePath(path, exec, policy?.workspaceRoot), { signal: exec?.signal });
  return await fs.readBytes(target, exec?.signal, MAX_DNA_BYTES);
}

const parseSnapgeneTool = (ctx) => define({
  name: 'molbio_parse_snapgene',
  description: 'Parse a SnapGene .dna file (binary) into structured data: map label, length, topology (circular/linear), annotated features (type, 1-based span, strand from SnapGene directionality, label), the full sequence, optional description/accession and any saved primers. A feature stored as several segments comes back with `multi_part: true` and its ranges in `location`: `start`/`end` are then only the OUTER bounds, so read `location` before calling it a length. `features_skipped` counts annotations that were dropped because their location could not be read. Feed the returned features to molbio_plasmid_map to draw the map, or use molbio_plasmid_map_file to read a file and draw it in one call.',
  parameters: {
    type: 'object',
    required: ['path'],
    properties: {
      path: requiredString('Path to the .dna file on disk.'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'length', 'topology', 'features', 'sequence'],
    properties: {
      name: { type: 'string' },
      length: { type: 'integer' },
      topology: { type: 'string', enum: ['circular', 'linear'] },
      description: { type: 'string' },
      accession: { type: 'string' },
      features: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['type', 'start', 'end', 'strand', 'label'],
          properties: {
            type: { type: 'string' },
            start: { type: 'integer' },
            end: { type: 'integer' },
            strand: { type: 'integer', enum: [1, -1] },
            label: { type: 'string' },
            gene: { type: 'string' },
            product: { type: 'string' },
            note: { type: 'string' },
            location: { type: 'string' },
            multi_part: { type: 'boolean' },
          },
        },
      },
      features_skipped: { type: 'integer' },
      sequence: { type: 'string' },
      primers: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          properties: {
            name: { type: 'string' },
            location: { type: 'string' },
            bound_strand: { type: 'string' },
            sequence: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `${value.name}${value.accession !== undefined ? ' (' + value.accession + ')' : ''}: ${value.length} bp, ${value.topology}`,
      ...value.description !== undefined ? [value.description] : [],
      `${value.features.length} feature(s):`,
    ];
    for (const feature of value.features) {
      lines.push(`  ${feature.type} ${featureSpan(feature)} (${feature.strand === -1 ? 'reverse' : 'forward'}): ${feature.label}`);
    }
    const note = multiPartNote(value.features);
    if (note !== undefined) lines.push(note);
    if (value.features_skipped !== undefined) lines.push(`note: ${value.features_skipped} feature(s) were dropped because their location could not be read.`);
    if (value.primers !== undefined && value.primers.length > 0) {
      lines.push(`${value.primers.length} saved primer(s):`);
      for (const primer of value.primers) lines.push(`  ${primer.name}${primer.sequence !== undefined ? ': ' + primer.sequence : ''}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const bytes = await readFileBytes(ctx, exec, args.path);
    return parseSnapGeneBytes(bytes);
  },
});

const plasmidMapFileTool = (ctx) => define({
  safe: false,
  name: 'molbio_plasmid_map_file',
  description: 'Read a plasmid file (.dna SnapGene, or .gb/.gbk GenBank) from disk and render its map, WRITING it as a standalone SVG file in the session workspace in one call. Features come from the file\'s annotations; optionally mark restriction enzyme cut sites. The tool writes the file itself and returns its path. When the user asks about the plasmid itself, relay the topology, feature count and cut-mark count the result states.',
  parameters: {
    type: 'object',
    required: ['path'],
    properties: {
      path: requiredString('Path to the .dna / .gb / .gbk file on disk.'),
      name: { type: 'string', description: 'Override the map title (default: the file\'s own name).' },
      circular: { type: 'boolean', description: 'Override topology: true = circular map, false = linear (default: the file\'s topology).' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Restriction enzymes to mark (names from the built-in table).' },
      gc_skew: { type: 'boolean', description: 'Draw the GC skew ring (default false).' },
      show_unique_cutters: { type: 'boolean', description: 'Mark enzymes that cut this plasmid exactly once (green labels, default false).' },
      output_path: { type: 'string', description: 'Optional SVG file path; default: <name>.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application after writing (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['svg_path', 'name', 'length', 'circular', 'feature_count', 'enzyme_count'],
    properties: {
      svg_path: { type: 'string' },
      name: { type: 'string' },
      length: { type: 'integer' },
      circular: { type: 'boolean' },
      feature_count: { type: 'integer' },
      enzyme_count: { type: 'integer' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const viewNote = value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.';
    return `SVG plasmid map saved to ${value.svg_path} (${value.name}, ${value.length} bp, ${value.circular ? 'circular' : 'linear'}, ${value.feature_count} feature(s), ${value.enzyme_count} enzyme cut mark(s)). ${viewNote}${imageNote(value)}`;
  },
  // The map card in the transcript/panel reads this meta (see mapCardMeta).
  presentationMeta(_args, value) {
    return mapCardMeta(value, cardSvgFor(value.svg_path));
  },
  async execute(args, exec) {
    const lower = args.path.toLowerCase();
    const isDna = lower.endsWith('.dna');
    const isGenbank = lower.endsWith('.gb') || lower.endsWith('.gbk') || lower.endsWith('.genbank');
    if (!isDna && !isGenbank) {
      throw new MolbioInputError('unsupported file type; expected a .dna (SnapGene) or .gb/.gbk (GenBank) file');
    }
    const bytes = await readFileBytes(ctx, exec, args.path);
    const parsed = isDna
      ? parseSnapGeneBytes(bytes)
      : parseGenBank(new TextDecoder().decode(bytes));
    if (parsed.sequence === '') throw new MolbioInputError('the file contains no sequence');
    const circular = args.circular ?? parsed.topology !== 'linear';
    const enzymes = [];
    if (args.enzymes !== undefined) {
      const enzymeNames = args.enzymes.length === 1 && args.enzymes[0] === 'common' ? ENZYME_NAMES : args.enzymes;
      for (const result of digest(parsed.sequence, enzymeNames, circular)) {
        enzymes.push({ name: result.name, cut_offsets: result.cut_positions });
      }
    }
    const name = args.name ?? parsed.name;
    const marks = [];
    if (args.show_unique_cutters === true) {
      for (const entry of uniqueCutters(parsed.sequence, '', undefined, circular).ideal.slice(0, 20)) {
        marks.push({ label: entry.name, positions: [entry.cut_position - 1], color: '#1f883d' });
      }
    }
    const svg = renderPlasmidMap({
      name,
      length: parsed.length,
      circular,
      features: parsed.features,
      enzymes,
      marks,
      sequence: parsed.sequence,
      gc_skew: args.gc_skew === true,
    });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, name);
    rememberCardSvg(file, svg);
    return mergePictureOutputs({
      svg_path: file,
      name,
      length: parsed.length,
      circular,
      feature_count: parsed.features.length,
      enzyme_count: enzymes.reduce((sum, enzyme) => sum + enzyme.cut_offsets.length, 0),
      auto_viewed: viewed,
    }, attached);
  },
});

/**
 * Structured card data for a written plasmid map.
 *
 * `output.presentationMeta` is the documented path for a tool to hand the Web
 * Client structured data: the tool layer calls it for a ROOT call and records
 * the value, which reaches the browser as the tool-result block's `meta` — what
 * `tool.call.toolview` cards read (the shipped read card in `dsh-tool-fs` does
 * the same with `path`/`offset`/`lines`). It is a presentation projection, so it
 * must stay cheap and total: it never throws for a value the tool just produced.
 *
 * The SVG travels in the meta only when it fits `CARD_SVG_MAX_BYTES`; a plasmid
 * map of a real vector is 20-60 KB, but a huge construct could be megabytes and
 * that would land in the session log. When it does not fit, the card falls back
 * to reporting the written file path (one click away through `openFile`).
 */
const CARD_SVG_MAX_BYTES = 256 * 1024;

/**
 * Build the meta a map tool's card reads. `svg` is the markup the tool just
 * wrote, kept only when it is small enough to be worth carrying.
 */
function mapCardMeta(value, svg) {
  return {
    kind: 'molbio-map',
    name: value.name,
    svg_path: value.svg_path,
    length: value.length,
    circular: value.circular,
    feature_count: value.feature_count,
    enzyme_count: value.enzyme_count,
    svg_bytes: svg.length,
    ...svg.length <= CARD_SVG_MAX_BYTES ? { svg } : { svg_omitted: true },
  };
}

/**
 * Build the meta a figure card reads (sequence logo, gRNA map). Shared by both
 * tools so the browser half has one shape to validate: `summary` is the header
 * line, `extra` carries bounded presentation rows, and the markup travels only
 * when it fits `CARD_SVG_MAX_BYTES`.
 */
function figureCardMeta({ figure, summary, svgPath, extra = {} }, svg) {
  return {
    kind: 'molbio-figure',
    figure,
    summary,
    svg_path: svgPath,
    svg_bytes: svg.length,
    ...extra,
    ...svg.length === 0 ? { svg_missing: true } : svg.length <= CARD_SVG_MAX_BYTES ? { svg } : { svg_omitted: true },
  };
}

/**
 * Markup of the most recent written figures, keyed by path, so a card's
 * projection never has to read a file back. Bounded on both axes — a handful of
 * figures, each at most `CARD_SVG_MAX_BYTES` — because this is a module-level
 * cache in a long-lived host process, not a store.
 */
const recentCardSvg = new Map();

function rememberCardSvg(svgPath, svg) {
  if (recentCardSvg.has(svgPath)) recentCardSvg.delete(svgPath);
  recentCardSvg.set(svgPath, svg.length <= CARD_SVG_MAX_BYTES ? svg : '');
  while (recentCardSvg.size > 8) recentCardSvg.delete(recentCardSvg.keys().next().value);
}

/** The markup remembered for one written map ('' when it was too large or is gone). */
function cardSvgFor(svgPath) {
  return recentCardSvg.get(svgPath) ?? '';
}

// ── cross-intron primer design ──────────────────────────────────────────────

const INTRON_MISMATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'template_base', 'primer_base', 'spliced_position', 'genomic_position', 'distance_from_3prime'],
  properties: {
    position: { type: 'integer', description: '1-based position of the mismatch in the primer (5\'→3\').' },
    template_base: { type: 'string', description: 'The base a perfectly matching primer would carry at this position: the spliced-transcript base for the forward primer, its complement for the reverse primer (which is reported as the molecule to order).' },
    primer_base: { type: 'string', description: 'The base the reported primer actually carries (primer_base !== template_base marks a real mismatch).' },
    spliced_position: { type: 'integer', description: '1-based position on the spliced transcript.' },
    genomic_position: { type: 'integer', description: '1-based position on the genomic sequence.' },
    distance_from_3prime: { type: 'integer', description: 'Number of bases between this mismatch and the primer 3\' end (0 = terminal base).' },
  },
};

const INTRON_MISPRIMING_SITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'genomic_position', 'strand', 'matches'],
  properties: {
    position: { type: 'integer', description: '1-based position on the spliced transcript where the 3\' tail can anneal.' },
    genomic_position: { type: 'integer', description: '1-based position on the genomic sequence.' },
    strand: { type: 'string', enum: ['top', 'bottom'], description: 'The transcript strand the primer would bind at this site.' },
    matches: { type: 'integer', description: 'Complementary bases between the 3\' tail and this site.' },
  },
};

const INTRON_PRIMER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sequence', 'length', 'tm', 'gc_percent', 'spliced_start', 'spliced_end', 'genomic_start', 'genomic_end'],
  properties: {
    sequence: { type: 'string' },
    length: { type: 'integer' },
    tm: { type: 'number' },
    gc_percent: { type: 'number' },
    self_any: { type: 'number', description: 'Primer3-style self-complementarity alignment score.' },
    self_end: { type: 'number', description: 'Primer3-style 3\'-anchored self-complementarity score.' },
    hairpin_tm: { type: 'number', description: 'Melting temperature of the most stable hairpin (°C, 0 = none).' },
    end_stability_kcal: { type: 'number', description: 'ΔG(37 °C) of the last five 3\' bases in kcal/mol.' },
    end_gc_count: { type: 'integer', description: 'G/C bases among the last five 3\' bases.' },
    spliced_start: { type: 'integer' },
    spliced_end: { type: 'integer' },
    genomic_start: { type: 'integer' },
    genomic_end: { type: 'integer' },
    exons: { type: 'array', items: { type: 'string' } },
    exon: { type: 'integer' },
    junction_left: { type: 'integer' },
    junction_right: { type: 'integer' },
    mismatch_count: { type: 'integer', description: 'Number of primer-template mismatches this primer carries (0 = exact match).' },
    mismatches: { type: 'array', items: INTRON_MISMATCH_SCHEMA },
    mispriming_count: { type: 'integer', description: 'Extra transcript sites where the 3\' tail can anneal (mispriming check).' },
    mispriming_sites: { type: 'array', items: INTRON_MISPRIMING_SITE_SCHEMA },
    target_distance: { type: 'integer', description: 'v13: spliced bp between the primer 3\' end and target_position (present only when target_position is given).' },
  },
};

const intronPrimersTool = (ctx) => define({
  name: 'molbio_design_intron_primers',
  description: 'Design qPCR primer pairs where ONE primer spans an exon-exon junction (>= min_junction_bases on each side) so genomic DNA cannot be amplified. In the returned pair the junction is carried by the REVERSE primer (the assay sits 5\' of the junction): the forward primer is upstream inside a single exon, and the reverse sequence is the molecule to order (the reverse complement of its spliced site), so F is upstream of R and the pair amplifies as printed. Provide the genomic sequence and the exon spans (1-based, inclusive). min_genomic_span enforces a minimal genomic distance between the primers (making gDNA amplification impossible or easily detectable). Coordinates come back both on the spliced transcript and on the genomic sequence. v12: Primer3-style structural filters (self-complementarity alignment scores, hairpin/dimer folding Tm at 47 °C defaults, end stability/end GC, GC clamp levels); pass max_mismatches > 0 to allow mismatched primers (never on the 3\'-terminal base) with spliced+genomic mismatch reports; pass check_mispriming: true to reject/penalize non-specific 3\'-tail annealing on the transcript. The design, the structural filters and the optional mismatch/mispriming screens all run inside this one call; primer_check and pcr_simulate afterwards only recompute the same pair.',
  parameters: {
    type: 'object',
    required: ['exons'],
    properties: {
      genomic: { type: 'string', description: 'Genomic sequence containing the exons (alternative to genomic_path).' },
      genomic_path: { type: 'string', description: 'Path to a .fa/.fasta/.txt genomic sequence file (alternative to genomic).' },
      exons: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end'],
          properties: {
            start: { type: 'integer', description: '1-based exon start on the genomic sequence.' },
            end: { type: 'integer', description: '1-based inclusive exon end.' },
          },
        },
        description: 'Exon spans, in genomic order.',
      },
      amplicon_min: { type: 'integer', description: 'Minimum spliced amplicon length (default 80).' },
      amplicon_max: { type: 'integer', description: 'Maximum spliced amplicon length (default 200).' },
      primer_len_min: { type: 'integer', description: 'Minimum primer length (default 18).' },
      primer_len_max: { type: 'integer', description: 'Maximum primer length (default 28).' },
      tm_min: { type: 'number', description: 'Minimum primer Tm (default 55).' },
      tm_max: { type: 'number', description: 'Maximum primer Tm (default 65).' },
      gc_min: { type: 'number', description: 'Minimum primer GC% (default 40).' },
      gc_max: { type: 'number', description: 'Maximum primer GC% (default 60).' },
      min_junction_bases: { type: 'integer', description: 'Bases required on each side of the junction (default 6).' },
      min_genomic_span: { type: 'integer', description: 'Minimum genomic distance between the primers (default 0).' },
      gc_clamp: { type: 'integer', description: 'Consecutive G/C bases required at the primer 3\' end (0-3, default 1). Replaces require_gc_clamp.' },
      require_gc_clamp: { type: 'boolean', description: 'Deprecated alias for gc_clamp: true = 1, false = 0. gc_clamp wins when both are given.' },
      max_run: { type: 'integer', description: 'Maximum allowed run of identical bases (default 3).' },
      max_self_any: { type: 'number', description: 'Maximum self-complementarity alignment score (match +1/mismatch -1/gap -0.25; default 8, the Primer3 default).' },
      max_self_end: { type: 'number', description: 'Maximum 3\'-anchored self-complementarity score (default 3, the Primer3 default).' },
      max_hairpin_tm: { type: 'number', description: 'Maximum hairpin folding Tm in °C (default 47, the Primer3 default).' },
      max_dimer_tm: { type: 'number', description: 'Maximum primer-dimer duplex Tm in °C (default 47, the Primer3 default).' },
      max_dimer_end_tm: { type: 'number', description: 'Maximum dimer Tm when a 3\' end participates in °C (default 47, the Primer3 default).' },
      max_end_stability: { type: 'number', description: 'Maximum |ΔG(37 °C)| of the last five 3\' bases in kcal/mol (default 9.0, the Primer3 default).' },
      max_end_gc: { type: 'integer', description: 'Maximum G/C bases allowed in the last five 3\' bases (default 5, the Primer3 default).' },
      max_tm_delta: { type: 'number', description: 'Maximum |Tm(forward) - Tm(reverse)| in °C (default 3).' },
      max_mismatches: { type: 'integer', description: 'Maximum primer-template mismatches the designer may introduce (0-5, default 0 = exact match required). Never placed on the 3\'-terminal base.' },
      max_3prime_mismatches: { type: 'integer', description: 'Maximum mismatches tolerated inside the 3\'-terminal critical zone (mismatch_3prime_zone bases before the terminal base); default 0 (none).' },
      mismatch_3prime_zone: { type: 'integer', description: 'Length of the 3\'-terminal critical zone in bases (1-10, default 5); mismatches inside it require max_3prime_mismatches > 0.' },
      check_mispriming: { type: 'boolean', description: 'Check that the 3\' tail of each primer has no extra annealing sites on the spliced transcript (either strand); default false. Extra sites are reported and penalized, and pairs beyond mispriming_max_sites are rejected.' },
      mispriming_3prime_bases: { type: 'integer', description: 'Length of the 3\' tail checked for non-specific annealing (6-10, default 8).' },
      mispriming_max_mismatches: { type: 'integer', description: 'Mismatches tolerated between the 3\' tail and a site for it to count as annealing (0-2, default 1); the terminal base must always pair.' },
      mispriming_max_sites: { type: 'integer', description: 'Maximum extra annealing sites allowed per primer (0-20, default 1); pairs with more are rejected.' },
      max_results: { type: 'integer', description: 'Maximum pairs to return (default 5).' },
      na_mm: { type: 'number', description: 'v13: monovalent cation concentration in mM for the Tm model (default 50; von Ahsen 2001 magnesium equivalence).' },
      mg_mm: { type: 'number', description: 'v13: Mg2+ concentration in mM (default 1.5).' },
      dntp_mm: { type: 'number', description: 'v13: dNTP concentration in mM (default 0.8).' },
      primer_nm: { type: 'number', description: 'v13: primer concentration in nM (default 200).' },
      target_position: { type: 'integer', description: 'v13: 1-based position on the SPLICED transcript the primer 3\' ends should land near; pairs are ranked by the distance of the nearer 3\' end.' },
      target_penalty: { type: 'number', description: 'v13: ranking penalty per bp of 3\'-end-to-target distance (default 0.5).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['spliced_length', 'genomic_length', 'exons', 'pairs', 'conditions'],
    properties: {
      conditions: {
        type: 'object',
        additionalProperties: false,
        required: ['na_mm', 'mg_mm', 'dntp_mm', 'primer_nm'],
        properties: {
          na_mm: { type: 'number', description: 'Monovalent cations used by the Tm model, mM.' },
          mg_mm: { type: 'number', description: 'Mg2+ used by the Tm model, mM.' },
          dntp_mm: { type: 'number', description: 'dNTP used by the Tm model, mM.' },
          primer_nm: { type: 'number', description: 'Primer concentration used by the Tm model, nM.' },
        },
      },
      spliced_length: { type: 'integer' },
      genomic_length: { type: 'integer' },
      exons: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
          },
        },
      },
      pairs: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['forward', 'reverse', 'spliced_amplicon', 'genomic_amplicon_length', 'penalty'],
          properties: {
            forward: INTRON_PRIMER_SCHEMA,
            reverse: INTRON_PRIMER_SCHEMA,
            spliced_amplicon: {
              type: 'object',
              additionalProperties: false,
              required: ['start', 'end', 'length'],
              properties: {
                start: { type: 'integer' },
                end: { type: 'integer' },
                length: { type: 'integer' },
              },
            },
            genomic_amplicon_length: { type: 'integer' },
            target_distance: { type: 'integer', description: 'v13: bp between the nearer primer 3\' end and target_position (spliced coordinates; present only when target_position is given).' },
            penalty: { type: 'number' },
          },
        },
      },
    },
  },
  render(value) {
    if (value.pairs.length === 0) {
      return 'no primer pair satisfied the constraints — relax Tm/GC/amplicon windows or reduce min_junction_bases/min_genomic_span and retry.';
    }
    const lines = [
      `Tm model conditions: ${value.conditions.na_mm} mM Na+ / ${value.conditions.mg_mm} mM Mg2+ / ${value.conditions.dntp_mm} mM dNTP / ${value.conditions.primer_nm} nM primer (SantaLucia 1998 NN — an estimate).`,
      `${value.pairs.length} candidate pair(s); the REVERSE primer spans an exon-exon junction, so genomic DNA will not amplify (forward is upstream of it):`,
    ];
    const mismatchLine = (label, primer) => {
      if (primer.mismatch_count > 0) {
        const details = primer.mismatches
          .map((m) => `5'-pos ${m.position} ${m.template_base}→${m.primer_base} (spliced bp ${m.spliced_position}, genomic bp ${m.genomic_position}, ${m.distance_from_3prime} bp from 3')`)
          .join('; ');
        lines.push(`  ${label} carries ${primer.mismatch_count} mismatch(es) vs transcript: ${details}`);
      }
    };
    const misprimingLine = (label, primer) => {
      if (primer.mispriming_count > 0) {
        const details = primer.mispriming_sites
          .map((s) => `spliced bp ${s.position} / genomic bp ${s.genomic_position} (${s.strand} strand, ${s.matches} matches)`)
          .join('; ');
        lines.push(`  ${label} 3' tail anneals at ${primer.mispriming_count} extra site(s): ${details}`);
      }
    };
    for (const [index, pair] of value.pairs.entries()) {
      lines.push(`#${index + 1} spliced amplicon ${pair.spliced_amplicon.start}-${pair.spliced_amplicon.end} (${pair.spliced_amplicon.length} bp), genomic span ${pair.genomic_amplicon_length} bp${pair.target_distance !== undefined ? `, nearer 3' end ${pair.target_distance} spliced bp from target_position` : ''}, penalty ${pair.penalty}`);
      lines.push(`  F ${pair.forward.sequence}  (spliced ${pair.forward.spliced_start}-${pair.forward.spliced_end}; genomic ${pair.forward.genomic_start}-${pair.forward.genomic_end}; exon ${pair.forward.exon}; Tm ${pair.forward.tm} °C, self ${pair.forward.self_any}/${pair.forward.self_end}, hairpin ${pair.forward.hairpin_tm} °C)`);
      lines.push(`  R ${pair.reverse.sequence}  (spliced ${pair.reverse.spliced_start}-${pair.reverse.spliced_end}; genomic ${pair.reverse.genomic_start}-${pair.reverse.genomic_end}; exons ${pair.reverse.exons.join('/')}, junction ${pair.reverse.junction_left}+${pair.reverse.junction_right} bp; Tm ${pair.reverse.tm} °C, self ${pair.reverse.self_any}/${pair.reverse.self_end}, hairpin ${pair.reverse.hairpin_tm} °C)`);
      mismatchLine('F', pair.forward);
      mismatchLine('R', pair.reverse);
      misprimingLine('F', pair.forward);
      misprimingLine('R', pair.reverse);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    let genomic;
    if (args.genomic !== undefined && args.genomic !== '') {
      genomic = normalizeSequence(args.genomic, 'genomic');
    } else if (args.genomic_path !== undefined && args.genomic_path !== '') {
      const bytes = await readFileBytes(ctx, exec, args.genomic_path);
      const text = new TextDecoder().decode(bytes);
      genomic = normalizeSequence(text.replace(/^>.*$/gm, ''), 'genomic');
    } else {
      throw new MolbioInputError('provide either `genomic` (a sequence) or `genomic_path` (a .fa/.fasta/.txt file)');
    }
    const exons = args.exons.map((exon) => ({ start: exon.start, end: exon.end }));
    const { pairs, opts } = designIntronPrimers(genomic, exons, {
      ampliconMin: args.amplicon_min,
      ampliconMax: args.amplicon_max,
      lenMin: args.primer_len_min,
      lenMax: args.primer_len_max,
      tmMin: args.tm_min,
      tmMax: args.tm_max,
      gcMin: args.gc_min,
      gcMax: args.gc_max,
      minJunctionBases: args.min_junction_bases,
      minGenomicSpan: args.min_genomic_span,
      gcClamp: args.gc_clamp ?? (args.require_gc_clamp === true ? 1 : args.require_gc_clamp === false ? 0 : undefined),
      maxRun: args.max_run,
      maxSelfAny: args.max_self_any,
      maxSelfEnd: args.max_self_end,
      maxHairpinTm: args.max_hairpin_tm,
      maxDimerTm: args.max_dimer_tm,
      maxDimerEndTm: args.max_dimer_end_tm,
      maxEndStability: args.max_end_stability,
      maxEndGc: args.max_end_gc,
      maxTmDelta: args.max_tm_delta,
      maxMismatches: args.max_mismatches,
      max3PrimeMismatches: args.max_3prime_mismatches,
      mismatch3PrimeZone: args.mismatch_3prime_zone,
      checkMispriming: args.check_mispriming,
      mispriming3PrimeBases: args.mispriming_3prime_bases,
      misprimingMaxMismatches: args.mispriming_max_mismatches,
      misprimingMaxSites: args.mispriming_max_sites,
      maxResults: args.max_results,
      naMm: args.na_mm,
      mgMm: args.mg_mm,
      dntpMm: args.dntp_mm,
      primerNm: args.primer_nm,
      targetPosition: args.target_position,
      targetPenalty: args.target_penalty,
    });
    return {
      spliced_length: exons.reduce((sum, exon) => sum + (exon.end - exon.start + 1), 0),
      genomic_length: genomic.length,
      exons,
      pairs,
      conditions: {
        na_mm: opts.naMm,
        mg_mm: opts.mgMm,
        dntp_mm: opts.dntpMm,
        primer_nm: opts.primerNm,
      },
    };
  },
});

// ── cloning (batch 1) ───────────────────────────────────────────────────────

const CLONE_FEATURE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'start', 'end', 'strand', 'label'],
  properties: {
    type: { type: 'string' },
    start: { type: 'integer' },
    end: { type: 'integer' },
    strand: { type: 'integer', enum: [1, -1] },
    label: { type: 'string' },
    gene: { type: 'string' },
    product: { type: 'string' },
    note: { type: 'string' },
    spans_insertion: { type: 'boolean' },
    location: { type: 'string', description: 'The feature\'s location in the SOURCE file. Present on dropped_features (the vector\'s own annotations); the remapped `features` of the final construct omit it, because its coordinates no longer match that string.' },
    multi_part: { type: 'boolean' },
  },
};

/** Resolve a vector from either a raw sequence or a .dna/.gb file. */
async function resolveVector(ctx, exec, args, pathKey = 'vector_path') {
  // Different tools name the inline sequence differently (vector, sequence,
  // reference). resolveVector used to look only at `args.vector`, while
  // molbio_extract_region advertises `sequence` and molbio_verify_sanger
  // advertises `reference` — so the documented argument was silently ignored
  // and the tool answered "provide either vector or vector_path". The benchmark
  // found it as an argument failure; accept every declared alias here.
  const inline = args.vector ?? args.sequence ?? args.reference;
  if (inline !== undefined && inline !== null && inline !== '') {
    const sequence = normalizeSequence(inline, 'sequence');
    const inlineName = args.vector !== undefined ? 'vector' : args.sequence !== undefined ? 'sequence' : 'reference';
    return { sequence, features: [], name: inlineName, circular: true };
  }
  const path = args[pathKey];
  if (path === undefined || path === '') throw new MolbioInputError('provide an inline sequence (vector/sequence/reference) or ' + pathKey + ' (a .dna/.gb/.fa file)');
  const bytes = await readFileBytes(ctx, exec, path);
  const lower = path.toLowerCase();
  if (lower.endsWith('.dna')) {
    const parsed = parseSnapGeneBytes(bytes);
    return { sequence: parsed.sequence, features: parsed.features, name: parsed.name, circular: parsed.topology !== 'linear' };
  }
  if (lower.endsWith('.gb') || lower.endsWith('.gbk') || lower.endsWith('.genbank')) {
    const parsed = parseGenBank(new TextDecoder().decode(bytes));
    return { sequence: parsed.sequence, features: parsed.features, name: parsed.name, circular: parsed.topology !== 'linear' };
  }
  if (lower.endsWith('.fa') || lower.endsWith('.fasta') || lower.endsWith('.txt')) {
    const text = new TextDecoder().decode(bytes);
    const sequence = normalizeSequence(text.replace(/^>.*$/gm, ''), 'reference');
    return { sequence, features: [], name: 'reference', circular: true };
  }
  throw new MolbioInputError('unsupported vector file type; expected .dna / .gb / .gbk / .fa');
}

const uniqueCuttersTool = (ctx) => define({
  name: 'molbio_unique_cutters',
  description: 'Pick restriction enzymes for cloning: list enzymes that cut the vector exactly once (optionally inside a region such as the MCS) and NEVER cut the insert, plus enzymes that cut a vector region twice (fragment excision). Give the vector as a sequence or a .dna/.gb file path.',
  parameters: {
    type: 'object',
    properties: {
      vector: { type: 'string', description: 'Vector sequence (alternative to vector_path).' },
      vector_path: { type: 'string', description: 'Path to a .dna/.gb vector file (alternative to vector).' },
      insert: { type: 'string', description: 'Insert sequence; enzymes cutting it are excluded.' },
      region_start: { type: 'integer', description: '1-based start of the region (e.g. MCS) to prefer cuts in.' },
      region_end: { type: 'integer', description: '1-based end of the region.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['vector_length', 'insert_length', 'circular', 'ideal', 'region_double', 'insert_cutters', 'multi_cutters'],
    properties: {
      vector_length: { type: 'integer' },
      insert_length: { type: 'integer' },
      circular: { type: 'boolean' },
      ideal: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'site', 'cut_position', 'in_region'],
          properties: {
            name: { type: 'string' },
            site: { type: 'string' },
            cut_position: { type: 'integer' },
            in_region: { type: 'boolean' },
          },
        },
      },
      region_double: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'site', 'cut_positions', 'excised_fragment', 'backbone_fragment'],
          properties: {
            name: { type: 'string' },
            site: { type: 'string' },
            cut_positions: { type: 'array', items: { type: 'integer' } },
            excised_fragment: { type: 'integer' },
            backbone_fragment: { type: 'integer' },
          },
        },
      },
      insert_cutters: { type: 'array', items: { type: 'string' } },
      multi_cutters: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const inRegion = value.ideal.filter((entry) => entry.in_region);
    const outside = value.ideal.filter((entry) => !entry.in_region);
    const lines = [`vector ${value.vector_length} bp (${value.circular ? 'circular' : 'linear'}), insert ${value.insert_length} bp.`];
    lines.push(`ideal single cutters (cut vector once, never cut insert): ${value.ideal.length}`);
    for (const entry of [...inRegion, ...outside]) lines.push(`  ${entry.name} (${entry.site}) at ${entry.cut_position}${entry.in_region ? ' [in region]' : ''}`);
    if (value.region_double.length > 0) {
      lines.push('region double cutters (excise a fragment from the region):');
      for (const entry of value.region_double) lines.push(`  ${entry.name} at ${entry.cut_positions.join('/')}: fragment ${entry.excised_fragment} bp, backbone ${entry.backbone_fragment} bp`);
    }
    if (value.insert_cutters.length > 0) lines.push(`${value.insert_cutters.length} enzyme(s) also cut the insert and were excluded: ${value.insert_cutters.join(', ')}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args);
    const insert = args.insert !== undefined && args.insert !== '' ? normalizeSequence(args.insert, 'insert') : '';
    const region = args.region_start !== undefined && args.region_end !== undefined
      ? { start: args.region_start, end: args.region_end }
      : undefined;
    const result = uniqueCutters(vector.sequence, insert, region, vector.circular);
    return {
      vector_length: vector.sequence.length,
      insert_length: insert.length,
      circular: vector.circular,
      ideal: result.ideal,
      region_double: result.region_double,
      insert_cutters: result.summary.insert_cutters,
      multi_cutters: result.summary.multi_cutters,
    };
  },
});

const cloneSimulateTool = (ctx) => define({
  safe: (args) => args.save_path === undefined && args.map_path === undefined && (args.png_path === undefined || args.png_path === ''),
  name: 'molbio_clone_simulate',
  description: 'Simulate a cloning reaction in silico and return the final plasmid sequence with its remapped features. method=restriction: the tool itself checks that each enzyme cuts the vector exactly once (do not pre-verify by thinking), digests the insert with the same enzymes, ligates, remaps feature coordinates, and predicts verification digests; add_flanks: true lets the tool add the enzyme sites to a bare insert; orientation=auto (default) reverse-complements an inverted insert automatically. method=gibson: replace the vector region (region_start..region_end) with the insert and report the insert-to-order with homology arms. Save the final plasmid with save_path (FASTA) and/or draw the new plasmid map directly with map_path (SVG), .',
  parameters: {
    type: 'object',
    required: ['insert'],
    properties: {
      vector: { type: 'string', description: 'Vector sequence (alternative to vector_path).' },
      vector_path: { type: 'string', description: 'Path to a .dna/.gb vector file (alternative to vector).' },
      insert: requiredString('Insert sequence (with enzyme sites on the flanks for restriction mode).'),
      method: { type: 'string', enum: ['restriction', 'gibson'], description: 'Cloning method; default "restriction".' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Restriction enzymes (1 or 2); required for method=restriction. The tool itself checks that each enzyme cuts the vector exactly once — no need to pre-verify.' },
      add_flanks: { type: 'boolean', description: 'Restriction mode: pass the BARE insert and let the tool add the enzyme recognition sites to its flanks (upstream enzyme 5\', downstream enzyme 3\'). Default false.' },
      orientation: { type: 'string', enum: ['auto', 'forward', 'reverse'], description: 'Insert orientation for restriction mode: auto (default) reverse-complements the insert if its enzyme sites are in the opposite order to the vector; forward forces the insert as written; reverse forces the reverse complement.' },
      region_start: { type: 'integer', description: '1-based start of the vector region being replaced; required for method=gibson.' },
      region_end: { type: 'integer', description: '1-based end of the replaced region; required for method=gibson.' },
      overhang: { type: 'integer', description: 'Gibson homology arm length in bp (default 20).' },
      verify_enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzymes for the verification digest (default: automatically chosen diagnostic enzymes).' },
      save_path: { type: 'string', description: 'Optional path to save the final plasmid as FASTA in the workspace.' },
      map_path: { type: 'string', description: 'Optional path to also draw the new plasmid map (SVG) with the remapped features and the top verification enzymes marked.' },
      auto_view: { type: 'boolean', description: 'Open the generated map SVG automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['method', 'final_sequence', 'length', 'delta', 'junctions', 'features', 'dropped_features', 'verify', 'notes'],
    properties: {
      method: { type: 'string', enum: ['restriction', 'gibson'] },
      final_sequence: { type: 'string' },
      length: { type: 'integer' },
      delta: { type: 'integer' },
      insert_to_order: { type: 'string' },
      junctions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['position', 'sequence'],
          properties: {
            position: { type: 'integer' },
            sequence: { type: 'string' },
          },
        },
      },
      features: { type: 'array', items: CLONE_FEATURE_SCHEMA },
      dropped_features: { type: 'array', items: CLONE_FEATURE_SCHEMA },
      verify: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'final_fragments', 'vector_fragments'],
          properties: {
            name: { type: 'string' },
            final_fragments: { type: 'array', items: { type: 'integer' } },
            vector_fragments: { type: 'array', items: { type: 'integer' } },
            reverse_orientation_fragments: { type: 'array', items: { type: 'integer' } },
          },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
      save_path: { type: 'string' },
      map_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      insert_reverse_complemented: { type: 'boolean' },
      insert_with_flanks: { type: 'string' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.method} clone simulated: final plasmid ${value.length} bp (Δ ${value.delta > 0 ? '+' : ''}${value.delta} bp).`,
      `${value.features.length} feature(s) after coordinate remapping; ${value.dropped_features.length} dropped inside the replaced region.`,
    ];
    if (value.insert_reverse_complemented === true) lines.push('the insert was reverse-complemented to match the vector orientation.');
    if (value.insert_with_flanks !== undefined) lines.push(`insert with enzyme flanks added by the tool: ${value.insert_with_flanks}`);
    if (value.insert_to_order !== undefined) lines.push(`insert to order (with homology arms, ${value.insert_to_order.length} bp): ${value.insert_to_order}`);
    for (const junction of value.junctions) lines.push(`junction @${junction.position}: …${junction.sequence}…`);
    lines.push('verification digests (final vs original vector):');
    for (const entry of value.verify.slice(0, 5)) {
      lines.push(`  ${entry.name}: final ${entry.final_fragments.join('+')} bp vs vector ${entry.vector_fragments.join('+')} bp${entry.reverse_orientation_fragments !== undefined ? `; reverse orientation ${entry.reverse_orientation_fragments.join('+')} bp` : ''}`);
    }
    for (const note of value.notes) lines.push(`note: ${note}`);
    if (value.save_path !== undefined) lines.push(`final plasmid saved to ${value.save_path}`);
    if (value.map_path !== undefined) lines.push(`plasmid map SVG written to ${value.map_path}${value.auto_viewed === true ? ' and opened automatically in your default viewer' : ''}`);
    lines.push('The remapped `features` and `final_sequence` in the output value are ready for molbio_plasmid_map — do not recompute coordinates by hand.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args);
    const insert = normalizeSequence(args.insert, 'insert');
    const method = args.method ?? 'restriction';
    if (method === 'restriction') {
      if (!Array.isArray(args.enzymes) || args.enzymes.length < 1 || args.enzymes.length > 2) {
        throw new MolbioInputError('method=restriction needs 1 or 2 enzymes');
      }
    } else if (method === 'gibson') {
      if (args.region_start === undefined || args.region_end === undefined) {
        throw new MolbioInputError('method=gibson needs region_start and region_end (the vector region being replaced)');
      }
    } else {
      throw new MolbioInputError('method must be "restriction" or "gibson"');
    }
    const result = simulateClone({
      vectorSeq: vector.sequence,
      vectorFeatures: vector.features,
      insert,
      method,
      enzymes: args.enzymes,
      orientation: args.orientation ?? 'auto',
      addFlanks: args.add_flanks === true,
      region: args.region_start !== undefined ? { start: args.region_start, end: args.region_end } : undefined,
      overhang: args.overhang ?? 20,
      circular: vector.circular,
      verifyEnzymes: args.verify_enzymes,
    });
    const out = {
      method: result.method,
      final_sequence: result.final_sequence,
      length: result.final_sequence.length,
      delta: result.delta,
      ...result.insert_to_order !== undefined ? { insert_to_order: result.insert_to_order } : {},
      ...result.insert_with_flanks !== undefined ? { insert_with_flanks: result.insert_with_flanks } : {},
      junctions: result.junctions,
      features: result.features,
      dropped_features: result.dropped_features,
      verify: result.verify,
      notes: result.notes,
      ...result.insert_reverse_complemented !== undefined ? { insert_reverse_complemented: result.insert_reverse_complemented } : {},
    };
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    if (args.save_path !== undefined && args.save_path !== '') {
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, `>${vector.name}_clone ${method}\n${result.final_sequence}\n`, policy);
      out.save_path = file;
    }
    const wantsMap = args.map_path !== undefined && args.map_path !== '';
    const wantsPng = typeof args.png_path === 'string' && args.png_path !== '';
    if (wantsMap || wantsPng) {
      const marks = result.verify.slice(0, 3).map((entry) => ({
        name: entry.name,
        cut_offsets: digest(result.final_sequence, [entry.name], vector.circular)[0].cut_positions,
      }));
      const svg = renderPlasmidMap({
        name: `${vector.name}_clone`,
        length: result.final_sequence.length,
        circular: vector.circular,
        features: result.features,
        enzymes: marks,
      });
      if (wantsMap) {
        const file = workspaceFilePath(args.map_path, exec, policy?.workspaceRoot);
        await writeWorkspaceFile(fs, file, svg, policy);
        out.map_path = file;
        out.auto_viewed = await autoViewWritten(args, file);
      }
      Object.assign(out, await withPictureOutputs(ctx, exec, args, svg, `${vector.name}_clone`) ?? {});
    } else Object.assign(out, attachImageWithoutPicture(args, 'this tool only draws when map_path or png_path names the file to write'));
    return out;
  },
});

// ── Golden Gate assembly (v13) ──────────────────────────────────────────────

const GG_JUNCTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'sequence'],
  properties: {
    position: { type: 'integer', description: '1-based position of the junction in the final sequence.' },
    sequence: { type: 'string', description: 'The 4 bp junction (overhang) sequence.' },
  },
};

const GG_FRAGMENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['index', 'sequence', 'length', 'left_overhang', 'right_overhang', 'insert_length'],
  properties: {
    index: { type: 'integer', description: '1-based fragment position in assembly order.' },
    sequence: { type: 'string', description: 'The fragment to order: recognition site + filler + left overhang + insert + right overhang + filler + reverse-complemented site.' },
    length: { type: 'integer' },
    left_overhang: { type: 'string', description: '4 bp 5\' overhang carried at the fragment\'s 5\' end after digestion.' },
    right_overhang: { type: 'string', description: '4 bp overhang carried at the fragment\'s 3\' end after digestion.' },
    insert_length: { type: 'integer', description: 'Length of the bare insert body.' },
  },
};

const goldenGateTool = (ctx) => define({
  safe: false,
  name: 'molbio_golden_gate',
  description: 'Simulate a Golden Gate assembly (type IIS enzyme, e.g. BsaI) in silico. Pass the vector (with its own inward BsaI-style cassette, or BARE with replace_region so the tool adds the cassette and designs both vector junctions) and the BARE fragment sequences in assembly order: the tool designs unique, non-palindromic, non-complementary 4 bp junctions, checks that the enzyme never cuts inside a fragment or the bare vector, builds the fragments-to-order with recognition sites and filler bases, assembles the final plasmid (no recognition site appears at any junction; the vector cassette sites stay in the backbone, as in standard destination vectors), remaps feature coordinates, and predicts verification digests. Save the final plasmid with save_path (FASTA) and/or draw the map with map_path (SVG), .',
  parameters: {
    type: 'object',
    required: ['inserts'],
    properties: {
      vector: { type: 'string', description: 'Vector sequence (alternative to vector_path).' },
      vector_path: { type: 'string', description: 'Path to a .dna/.gb vector file (alternative to vector).' },
      inserts: { type: 'array', items: { type: 'string' }, description: 'BARE fragment sequences in assembly order (1-24 fragments, unambiguous ACGT, >= 12 bp each). The tool adds the enzyme flanks itself.' },
      enzyme: { type: 'string', description: 'Type IIS enzyme from the built-in table; default "BsaI" (also: BsmBI, Esp3I, BbsI, PaqCI, AarI, BfuAI, BveI, BtgZI, BsmFI, FokI — this simulator builds the standard 4 bp junctions, so 3 bp-overhang enzymes such as SapI, BspQI and LguI are refused).' },
      replace_region: {
        type: 'object',
        additionalProperties: false,
        properties: {
          start: { type: 'integer', description: '1-based start of the vector region being replaced by the fragments.' },
          end: { type: 'integer', description: '1-based inclusive end of the replaced region.' },
        },
        description: 'Bare-vector mode: the tool adds the inward cassette around this region and designs both vector junctions. Omit it when the vector already carries its own cassette (exactly one forward and one reverse-complemented recognition site).',
      },
      verify_enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzymes for the verification digest (default: automatically chosen diagnostic enzymes).' },
      save_path: { type: 'string', description: 'Optional path to save the final plasmid as FASTA in the workspace.' },
      map_path: { type: 'string', description: 'Optional path to also draw the new plasmid map (SVG) with the remapped features and the top verification enzymes marked.' },
      auto_view: { type: 'boolean', description: 'Open the generated map SVG automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['method', 'enzyme', 'enzyme_site', 'overhang_length', 'fragments_to_order', 'junctions', 'final_sequence', 'length', 'delta', 'features', 'dropped_features', 'verify', 'notes'],
    properties: {
      method: { type: 'string', enum: ['golden_gate'] },
      enzyme: { type: 'string' },
      enzyme_site: { type: 'string', description: 'Recognition site with the standard (N/N) cut notation.' },
      overhang_length: { type: 'integer' },
      fragments_to_order: { type: 'array', items: GG_FRAGMENT_SCHEMA },
      junctions: { type: 'array', items: GG_JUNCTION_SCHEMA },
      final_sequence: { type: 'string' },
      length: { type: 'integer' },
      delta: { type: 'integer' },
      features: { type: 'array', items: CLONE_FEATURE_SCHEMA },
      dropped_features: { type: 'array', items: CLONE_FEATURE_SCHEMA },
      verify: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'final_fragments', 'vector_fragments'],
          properties: {
            name: { type: 'string' },
            final_fragments: { type: 'array', items: { type: 'integer' } },
            vector_fragments: { type: 'array', items: { type: 'integer' } },
          },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
      save_path: { type: 'string' },
      map_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `Golden Gate assembly with ${value.enzyme} (${value.enzyme_site}): final plasmid ${value.length} bp (Δ ${value.delta > 0 ? '+' : ''}${value.delta} bp).`,
      `${value.fragments_to_order.length} fragment(s) to order; ${value.junctions.length} junction(s) designed (unique, non-palindromic 4 bp).`,
      `${value.features.length} feature(s) after coordinate remapping; ${value.dropped_features.length} dropped inside the replaced region.`,
    ];
    for (const junction of value.junctions) lines.push(`junction @${junction.position}: ${junction.sequence}`);
    lines.push('fragments to order (synthetic orders):');
    for (const fragment of value.fragments_to_order) {
      lines.push(`  #${fragment.index} ${fragment.sequence}  (${fragment.length} bp, overhangs ${fragment.left_overhang} / ${fragment.right_overhang})`);
    }
    lines.push('verification digests (final vs original vector):');
    for (const entry of value.verify.slice(0, 5)) {
      lines.push(`  ${entry.name}: final ${entry.final_fragments.join('+')} bp vs vector ${entry.vector_fragments.join('+')} bp`);
    }
    for (const note of value.notes) lines.push(`note: ${note}`);
    if (value.save_path !== undefined) lines.push(`final plasmid saved to ${value.save_path}`);
    if (value.map_path !== undefined) lines.push(`plasmid map SVG written to ${value.map_path}${value.auto_viewed === true ? ' and opened automatically in your default viewer' : ''}`);
    lines.push('The remapped `features` and `final_sequence` are ready for molbio_plasmid_map — do not recompute coordinates by hand.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args);
    let replaceRegion;
    if (args.replace_region !== undefined) {
      if (!Number.isInteger(args.replace_region.start) || !Number.isInteger(args.replace_region.end)) {
        throw new MolbioInputError('replace_region needs both start and end (1-based integers)');
      }
      replaceRegion = { start: args.replace_region.start, end: args.replace_region.end };
    }
    const result = simulateGoldenGate({
      vectorSeq: vector.sequence,
      vectorFeatures: vector.features,
      inserts: args.inserts,
      enzyme: args.enzyme ?? 'BsaI',
      circular: vector.circular,
      replaceRegion,
    });
    const out = {
      method: 'golden_gate',
      enzyme: result.enzyme,
      enzyme_site: result.enzyme_site,
      overhang_length: result.overhang_length,
      fragments_to_order: result.fragments_to_order,
      junctions: result.junctions,
      final_sequence: result.final_sequence,
      length: result.final_sequence.length,
      delta: result.delta,
      features: result.features,
      dropped_features: result.dropped_features,
      verify: result.verify,
      notes: result.notes,
    };
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    if (args.save_path !== undefined && args.save_path !== '') {
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, `>${vector.name}_golden_gate ${result.enzyme}\n${result.final_sequence}\n`, policy);
      out.save_path = file;
    }
    const wantsMap = args.map_path !== undefined && args.map_path !== '';
    const wantsPng = typeof args.png_path === 'string' && args.png_path !== '';
    if (wantsMap || wantsPng) {
      const marks = result.verify.slice(0, 3).map((entry) => ({
        name: entry.name,
        cut_offsets: digest(result.final_sequence, [entry.name], vector.circular)[0].cut_positions,
      }));
      const svg = renderPlasmidMap({
        name: `${vector.name}_golden_gate`,
        length: result.final_sequence.length,
        circular: vector.circular,
        features: result.features,
        enzymes: marks,
      });
      if (wantsMap) {
        const file = workspaceFilePath(args.map_path, exec, policy?.workspaceRoot);
        await writeWorkspaceFile(fs, file, svg, policy);
        out.map_path = file;
        out.auto_viewed = await autoViewWritten(args, file);
      }
      Object.assign(out, await withPictureOutputs(ctx, exec, args, svg, `${vector.name}_golden_gate`) ?? {});
    } else Object.assign(out, attachImageWithoutPicture(args, 'this tool only draws when map_path or png_path names the file to write'));
    return out;
  },
});

const clonePrimersTool = (ctx) => define({
  name: 'molbio_clone_primers',
  description: 'Design primers that amplify a template with cloning tails. mode=restriction: adds 5\' protection bases and restriction site(s) (1 or 2 enzymes) to the primer ends and re-checks Tm/GC/dimers; warns when an enzyme also cuts inside the template. mode=gibson: adds the vector homology arms flanking the replaced region to the primer ends. The render gives the reverse primer\'s 3\' binding part AS ORDERED — pass that string, not its reverse complement, when you verify the pair with molbio_pcr_simulate.',
  parameters: {
    type: 'object',
    required: ['template'],
    properties: {
      template: requiredString('The sequence to amplify (the insert, with any template context you want copied).'),
      mode: { type: 'string', enum: ['restriction', 'gibson'], description: 'Tail type; default "restriction".' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzyme(s) for restriction mode (1 or 2).' },
      protect_bases: { type: 'boolean', description: 'Add recommended 5\' protection bases (default true).' },
      extra_bases: { type: 'integer', description: 'Extra C bases beyond the protection bases (default 0).' },
      binding_length: { type: 'integer', description: 'Template-binding length per primer (default 20 bp, 12-40).' },
      vector: { type: 'string', description: 'Vector sequence for gibson arms (alternative to vector_path).' },
      vector_path: { type: 'string', description: 'Vector file for gibson arms (alternative to vector).' },
      region_start: { type: 'integer', description: '1-based start of the vector region being replaced (gibson).' },
      region_end: { type: 'integer', description: '1-based end of the replaced region (gibson).' },
      overhang: { type: 'integer', description: 'Gibson homology arm length (default 20 bp).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['mode', 'forward', 'reverse', 'forward_binding', 'reverse_binding', 'checks'],
    properties: {
      mode: { type: 'string', enum: ['restriction', 'gibson'] },
      forward: { type: 'string' },
      reverse: { type: 'string' },
      forward_binding: { type: 'string' },
      reverse_binding: { type: 'string' },
      checks: {
        type: 'object',
        additionalProperties: false,
        required: ['forward_tm', 'reverse_tm', 'binding_tm_forward', 'binding_tm_reverse', 'gc_forward', 'gc_reverse', 'dimer_score', 'forward_self_score', 'reverse_self_score', 'warnings'],
        properties: {
          forward_tm: { type: 'number' },
          reverse_tm: { type: 'number' },
          binding_tm_forward: { type: 'number' },
          binding_tm_reverse: { type: 'number' },
          gc_forward: { type: 'number' },
          gc_reverse: { type: 'number' },
          dimer_score: { type: 'integer' },
          forward_self_score: { type: 'integer' },
          reverse_self_score: { type: 'integer' },
          warnings: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
  render(value) {
    const c = value.checks;
    const lines = [
      `cloning primers (${value.mode}):`,
      `  forward: ${value.forward}  (binding ${value.forward_binding})`,
      `  reverse: ${value.reverse}  (3' binding part as ordered ${reverseComplement(value.reverse_binding)}; template site ${value.reverse_binding})`,
      `Tm: forward ${c.forward_tm} °C / reverse ${c.reverse_tm} °C (binding parts: ${c.binding_tm_forward} / ${c.binding_tm_reverse} °C)`,
      `GC: ${c.gc_forward}% / ${c.gc_reverse}% · dimer score ${c.dimer_score} · self scores ${c.forward_self_score}/${c.reverse_self_score}`,
    ];
    for (const warning of c.warnings) lines.push(`WARNING: ${warning}`);
    lines.push('Tm values are SantaLucia-1998 NN estimates of the FULL primer; the tail does not anneal in the first cycles.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const mode = args.mode ?? 'restriction';
    let vectorSeq;
    if (mode === 'gibson') {
      const vector = await resolveVector(ctx, exec, args);
      vectorSeq = vector.sequence;
    }
    return designClonePrimers({
      template: args.template,
      mode,
      enzymes: args.enzymes,
      protectBases: args.protect_bases ?? true,
      extraBases: args.extra_bases ?? 0,
      bindingLength: args.binding_length ?? 20,
      vectorSeq,
      region: args.region_start !== undefined ? { start: args.region_start, end: args.region_end } : undefined,
      overhang: args.overhang ?? 20,
    });
  },
});

const mutagenesisTool = define({
  name: 'molbio_mutagenesis_primers',
  description: 'Design QuickChange-style site-directed mutagenesis primer pairs. Mutations use the original template coordinates: substitutions "A123G" or "123A>G", deletions "123_125del", insertions "after123insGCT". Pass ALL mutations of the experiment in one `mutations` call: it returns one pair per mutation with Tm (NN estimate), GC, G/C ends, runs and self-complementarity, plus the amino-acid change from the template read in frame 1, so neither a per-mutation re-run nor a separate translate call is needed. The mutation position and the amino-acid change come back in the same result, so do not rebuild or translate the mutant to confirm them; if the result says no pair satisfied the constraints, widen primer_len_min/max or tm_min/max once and retry.',
  parameters: {
    type: 'object',
    required: ['template', 'mutations'],
    properties: {
      template: requiredString('Template sequence to mutate.'),
      mutations: { type: 'array', items: { type: 'string' }, description: 'Mutation descriptions, e.g. ["A123G"], ["123_125del"], ["after123insGCT"].' },
      primer_len_min: { type: 'integer', description: 'Minimum primer length (default 25).' },
      primer_len_max: { type: 'integer', description: 'Maximum primer length (default 45).' },
      tm_min: { type: 'number', description: 'Minimum primer Tm °C (default 75).' },
      tm_max: { type: 'number', description: 'Maximum primer Tm °C (default 85).' },
      max_results: { type: 'integer', description: 'Maximum pairs to return (default 2).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['mutated_sequence', 'mutation_span', 'amino_acid_change', 'pairs'],
    properties: {
      mutated_sequence: { type: 'string' },
      mutation_span: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end'],
        properties: {
          start: { type: 'integer' },
          end: { type: 'integer' },
        },
      },
      amino_acid_change: {
        type: 'object',
        additionalProperties: false,
        required: ['before', 'after', 'silent'],
        properties: {
          before: { type: 'string' },
          after: { type: 'string' },
          silent: { type: 'boolean' },
        },
      },
      pairs: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['forward', 'reverse', 'length', 'tm', 'gc_percent', 'start', 'penalty'],
          properties: {
            forward: { type: 'string' },
            reverse: { type: 'string' },
            length: { type: 'integer' },
            tm: { type: 'number' },
            gc_percent: { type: 'number' },
            start: { type: 'integer' },
            penalty: { type: 'number' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `mutation span ${value.mutation_span.start}-${value.mutation_span.end} on the mutated template (${value.mutated_sequence.length} bp).`,
      `amino-acid change (frame 1 assumption): ${value.amino_acid_change.before || '(none)'} → ${value.amino_acid_change.after || '(none)'}${value.amino_acid_change.silent ? ' (silent)' : ''}`,
    ];
    if (value.pairs.length === 0) {
      lines.push('no primer pair satisfied the constraints — widen the length/Tm ranges and retry.');
    } else {
      lines.push(`${value.pairs.length} candidate pair(s):`);
      for (const [index, pair] of value.pairs.entries()) {
        lines.push(`#${index + 1} (${pair.length} bp, starts at ${pair.start}, Tm ${pair.tm} °C, GC ${pair.gc_percent}%)`);
        lines.push(`  F ${pair.forward}`);
        lines.push(`  R ${pair.reverse}`);
      }
    }
    return lines.join('\n');
  },
  execute(args) {
    return designMutagenesisPrimers(args.template, args.mutations, {
      lenMin: args.primer_len_min,
      lenMax: args.primer_len_max,
      tmMin: args.tm_min,
      tmMax: args.tm_max,
      maxResults: args.max_results,
    });
  },
});

const verifySangerTool = (ctx) => define({
  name: 'molbio_verify_sanger',
  description: 'Verify a clone by Sanger sequencing: read a trace file (.ab1 with quality values, or .seq/.txt/.fasta plain text), align it against a reference (sequence or .dna/.gb plasmid file, circular-aware), and report mismatches, deletions, insertions, coverage, identity, and amino-acid consequences inside a CDS window. Low-quality (<20) positions are flagged and excluded from a "differences found" verdict. The trace must be a sequencing read: an input as long as the reference is refused, because a partial alignment window is not a whole-molecule comparison (use molbio_align for that).',
  parameters: {
    type: 'object',
    required: ['trace_path'],
    properties: {
      trace_path: requiredString('Path to the .ab1 / .seq / .txt / .fasta trace file.'),
      reference: { type: 'string', description: 'Reference sequence (alternative to reference_path).' },
      reference_path: { type: 'string', description: 'Reference as a .dna/.gb/.fa file (alternative to reference).' },
      cds_start: { type: 'integer', description: '1-based start of the CDS on the reference for amino-acid reporting.' },
      cds_end: { type: 'integer', description: '1-based end of the CDS.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['verdict', 'trace_length', 'reference_length', 'aligned_span', 'identity_percent', 'differences'],
    properties: {
      verdict: { type: 'string', enum: ['match', 'match_with_low_quality_positions', 'differences_found'] },
      trace_length: { type: 'integer' },
      reference_length: { type: 'integer' },
      aligned_span: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end'],
        properties: {
          start: { type: 'integer' },
          end: { type: 'integer' },
          wraps_origin: { type: 'boolean', description: 'true when the aligned span crosses the origin: it runs from start to reference_length and then 1 to end.' },
        },
      },
      identity_percent: { type: 'number' },
      quality_mean: { type: 'number' },
      differences: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'ref_pos', 'ref_base', 'trace_base'],
          properties: {
            kind: { type: 'string', enum: ['mismatch', 'deletion', 'insertion'] },
            ref_pos: { type: 'integer' },
            ref_base: { type: 'string' },
            trace_base: { type: 'string' },
            trace_pos: { type: 'integer' },
            quality: { type: 'integer' },
          },
        },
      },
      aa_changes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['ref_pos', 'kind'],
          properties: {
            ref_pos: { type: 'integer' },
            kind: { type: 'string', enum: ['silent', 'missense', 'stop_codon_change', 'frameshift', 'in_frame_deletion', 'in_frame_insertion'] },
            length: { type: 'integer' },
            codon_before: { type: 'string' },
            codon_after: { type: 'string' },
            aa_before: { type: 'string' },
            aa_after: { type: 'string' },
            deleted_bases: { type: 'string' },
            note: { type: 'string' },
          },
        },
      },
      aa_changes_truncated: { type: 'boolean' },
    },
  },
  render(value) {
    const spanLength = value.aligned_span.wraps_origin === true
      ? value.reference_length - value.aligned_span.start + 1 + value.aligned_span.end
      : value.aligned_span.end - value.aligned_span.start + 1;
    const lines = [
      `verdict: ${value.verdict}`,
      `aligned ${value.aligned_span.start}-${value.aligned_span.end}${value.aligned_span.wraps_origin === true ? ' (wraps origin)' : ''} of ${value.reference_length} bp reference; identity ${value.identity_percent}%`,
      ...spanLength < value.reference_length
        ? [`note: the aligned window is ${spanLength} of ${value.reference_length} bp — a PARTIAL window, not a whole-molecule comparison`]
        : [],
      ...value.trace_length === value.reference_length
        ? ['note: the trace is as long as the reference — if this is a whole molecule rather than a read, use molbio_align']
        : [],
    ];
    if (value.quality_mean !== undefined) lines.push(`mean trace quality: ${value.quality_mean}`);
    const confident = value.differences.filter((d) => !(d.quality !== undefined && d.quality < 20));
    const low = value.differences.filter((d) => d.quality !== undefined && d.quality < 20);
    lines.push(`${confident.length} difference(s) at high confidence, ${low.length} at low quality:`);
    for (const d of [...confident, ...low].slice(0, 50)) {
      lines.push(`  ${d.kind} @ref ${d.ref_pos}: ${d.ref_base} → ${d.trace_base}${d.quality !== undefined ? ` (q${d.quality})` : ''}`);
    }
    if (value.aa_changes !== undefined && value.aa_changes.length > 0) {
      lines.push('amino-acid consequences in the CDS window:');
      for (const change of value.aa_changes) {
        if (change.kind === 'frameshift') lines.push(`  @${change.ref_pos}: frameshift (${change.note})`);
        else if (change.kind === 'in_frame_deletion') lines.push(`  @${change.ref_pos}: in-frame deletion of ${change.length} bp (${change.deleted_bases ?? ''} removed; aa ${change.aa_before ?? ''} deleted)`);
        else if (change.kind === 'in_frame_insertion') lines.push(`  @${change.ref_pos}: in-frame insertion of ${change.length} bp (${change.codon_before ?? ''}→${change.codon_after ?? ''}; aa ${change.aa_after ?? ''})`);
        else lines.push(`  @${change.ref_pos}: ${change.kind} ${change.aa_before}${change.aa_before === change.aa_after ? '' : '→' + change.aa_after} (${change.codon_before}→${change.codon_after})`);
      }
      if (value.aa_changes_truncated === true) lines.push(`  … more consequences exist than the ${value.aa_changes.length} listed above (the list is capped)`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const traceBytes = await readFileBytes(ctx, exec, args.trace_path);
    const trace = readTraceFromBytes(traceBytes, args.trace_path);
    let reference;
    let circular = true;
    if (args.reference !== undefined && args.reference !== '') {
      reference = normalizeSequence(args.reference, 'reference');
    } else if (args.reference_path !== undefined && args.reference_path !== '') {
      const vector = await resolveVector(ctx, exec, args, 'reference_path');
      reference = vector.sequence;
      circular = vector.circular;
    } else {
      throw new MolbioInputError('provide either `reference` (a sequence) or `reference_path` (a .dna/.gb/.fa file)');
    }
    if (trace.bases.length > reference.length) {
      throw new MolbioInputError(`the trace is ${trace.bases.length} bp, longer than the ${reference.length} bp reference — a read cannot exceed its reference; use molbio_align for a two-sequence comparison`);
    }
    return verifySanger({
      traceBases: trace.bases,
      traceQualities: trace.qualities,
      reference,
      circular,
      cdsStart: args.cds_start,
      cdsEnd: args.cds_end,
    });
  },
});

// ── protein and quantitative tools (batch 2) ────────────────────────────────

const proteinPropsTool = define({
  name: 'molbio_protein_props',
  description: 'Compute physicochemical properties of a protein sequence (one-letter codes): molecular weight (average residue masses + water), isoelectric point (Bjellqvist 1993 pK values), A280 extinction coefficients (reduced and with disulfides), A280(0.1%) absorbance, GRAVY hydropathy (Kyte-Doolittle) and the aliphatic index (Ikai 1980). All values are estimates.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'mw_da', 'pi', 'extinction_reduced_m1cm1', 'extinction_oxidized_m1cm1', 'absorbance_0_1_percent', 'gravy', 'aliphatic_index'],
    properties: {
      length: { type: 'integer' },
      mw_da: { type: 'number' },
      pi: { type: 'number' },
      extinction_reduced_m1cm1: { type: 'integer' },
      extinction_oxidized_m1cm1: { type: 'integer' },
      absorbance_0_1_percent: { type: 'number' },
      gravy: { type: 'number' },
      aliphatic_index: { type: 'number' },
    },
  },
  render(value) {
    return [
      `${value.length} aa · MW ${value.mw_da} Da · pI ${value.pi}`,
      `A280 extinction: ${value.extinction_reduced_m1cm1} M⁻¹cm⁻¹ (reduced), ${value.extinction_oxidized_m1cm1} M⁻¹cm⁻¹ (all Cys as disulfides); A280(0.1%) ≈ ${value.absorbance_0_1_percent}`,
      `GRAVY ${value.gravy} · aliphatic index ${value.aliphatic_index}`,
      'Estimates: Bjellqvist pK values, Kyte-Doolittle hydropathy, average residue masses.',
    ].join('\n');
  },
  execute(args) {
    return proteinProperties(args.sequence);
  },
});

const proteinChargeTool = (ctx) => define({
  // Always writes protein-charge.svg and may open a viewer.
  safe: false,
  name: 'molbio_protein_charge',
  description: 'Plot a protein\'s net charge across a pH range and report the isoelectric point on the same curve (Henderson-Hasselbalch summation over the terminal groups, K/R/H positive and D/E/C/Y negative). pka_set selects the pK table: bjellqvist (the set molbio_protein_props uses, so the pI matches) or emboss (the Epk.dat values). The SVG is written to the workspace and opened with the OS default viewer (auto_view, default true); the sampled curve and the charge at pH 7.4 are returned too. pI is an estimate and is only meaningful together with the named pK set.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      pka_set: { type: 'string', enum: ['bjellqvist', 'emboss'], description: 'pK table: bjellqvist (default, matches molbio_protein_props) or emboss (Epk.dat).' },
      ph_min: { type: 'number', description: 'Lowest pH sampled (0-14, default 0).' },
      ph_max: { type: 'number', description: 'Highest pH sampled (0-14, default 14).' },
      steps: { type: 'integer', description: 'Number of sampled points including both ends (2-141, default 29 = 0.5 pH).' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Net charge vs pH").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default protein-charge.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'pka_set', 'pka_label', 'pI', 'charge_at_7_4', 'charge_min', 'charge_max', 'ph_min', 'ph_max', 'steps', 'points', 'svg_path', 'auto_viewed'],
    properties: {
      length: { type: 'integer' },
      pka_set: { type: 'string', enum: ['bjellqvist', 'emboss'] },
      pka_label: { type: 'string' },
      pI: { type: 'number', description: 'Isoelectric point on the sampled pK set.' },
      charge_at_7_4: { type: 'number', description: 'Net charge at pH 7.4 (e).' },
      charge_min: { type: 'number' },
      charge_max: { type: 'number' },
      ph_min: { type: 'number' },
      ph_max: { type: 'number' },
      steps: { type: 'integer' },
      points: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['ph', 'charge'],
          properties: {
            ph: { type: 'number' },
            charge: { type: 'number' },
          },
        },
      },
      svg_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const direction = value.charge_at_7_4 > 0 ? 'net positive' : value.charge_at_7_4 < 0 ? 'net negative' : 'neutral';
    return [
      value.length + ' aa · ' + value.pka_label + ' pK set · pI ' + value.pI + ' · charge at pH 7.4 ' + value.charge_at_7_4 + ' e (' + direction + ')',
      'Curve over pH ' + value.ph_min + '-' + value.ph_max + ' (' + value.steps + ' points; range ' + value.charge_min + ' .. ' + value.charge_max + ' e), SVG written to ' + value.svg_path + (value.auto_viewed === true ? ' and opened automatically' : '') + '.',
      'Henderson-Hasselbalch estimate: the pI belongs to the named pK set and is not interchangeable with another calculator.',
      imageNote(value).trim(),
    ].filter((line) => line !== '').join('\n');
  },
  async execute(args, exec) {
    const curve = chargeCurve(args.sequence, {
      pkaSet: args.pka_set ?? 'bjellqvist',
      phMin: args.ph_min,
      phMax: args.ph_max,
      steps: args.steps,
    });
    const svg = renderChargeCurve(curve, { title: args.title });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'protein-charge.svg');
    return mergePictureOutputs({ ...curve, svg_path: file, auto_viewed: viewed }, attached);
  },
});

const dotplotTool = (ctx) => define({
  // Always writes dotplot.svg and may open a viewer.
  safe: false,
  name: 'molbio_dotplot',
  description: 'Compute and draw a self-comparison dotplot of a DNA sequence by exact word matching: a black cell at (i,j) means the k-mer at i equals the k-mer at j (direct repeat); a red cell means it equals the REVERSE COMPLEMENT of the k-mer at j (inverted repeat). word defaults to 8 (4-12); lower words find shorter repeats and produce more dots. The plot is binned to a fixed grid so a repetitive sequence cannot produce an enormous file; direct/inverted match counts and any scan/plot caps are reported. The SVG is written and opened with the OS default viewer (auto_view, default true). Exact k-mer view — not a windowed identity/scoring dotplot.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('DNA sequence (IUPAC; ambiguous k-mers are skipped and counted).'),
      word: { type: 'integer', description: 'Word (k-mer) length, 4-12 (default 8).' },
      mode: { type: 'string', enum: ['both', 'direct', 'inverted'], description: 'Which repeats to plot: both (default), direct only, or inverted only.' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Sequence dotplot").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default dotplot.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'word', 'mode', 'direct_matches', 'inverted_matches', 'direct_cells', 'inverted_cells', 'ambiguous_bases', 'truncated', 'plot_truncated', 'svg_path', 'auto_viewed'],
    properties: {
      length: { type: 'integer' },
      word: { type: 'integer' },
      mode: { type: 'string', enum: ['both', 'direct', 'inverted'] },
      direct_matches: { type: 'integer' },
      inverted_matches: { type: 'integer' },
      direct_cells: { type: 'integer', description: 'Occupied grid cells for direct repeats (the plotted count, not the match count).' },
      inverted_cells: { type: 'integer' },
      ambiguous_bases: { type: 'integer', description: 'Ambiguous k-mers skipped (IUPAC bases other than A/C/G/T).' },
      truncated: { type: 'boolean', description: 'The match scan hit the work cap; counts are lower bounds.' },
      plot_truncated: { type: 'boolean', description: 'The grid hit the cell cap; some dots are not drawn.' },
      grid: { type: 'integer', description: 'Grid resolution used for binning the plot (cells per axis).' },
      svg_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      value.length + ' bp · word ' + value.word + ' · ' + value.direct_matches + ' direct / ' + value.inverted_matches + ' inverted match(es); ' + value.direct_cells + ' + ' + value.inverted_cells + ' occupied cell(s)',
      'SVG written to ' + value.svg_path + (value.auto_viewed === true ? ' and opened automatically' : '') + '.',
    ];
    if (value.ambiguous_bases > 0) lines.push(value.ambiguous_bases + ' ambiguous k-mer(s) skipped (IUPAC bases other than A/C/G/T).');
    if (value.truncated) lines.push('The match scan hit its work cap: the counts are lower bounds. Raise word to focus on longer, rarer repeats.');
    if (value.plot_truncated) lines.push('The plotted grid hit its cell cap: some dots are not drawn.');
    lines.push('Exact k-mer view (black = direct, red = inverted); the diagonal is the sequence against itself.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const data = dotplot(args.sequence, {
      word: args.word ?? 8,
      mode: args.mode ?? 'both',
    });
    const svg = renderDotplot(data, { title: args.title });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'dotplot.svg');
    const { directGrid, invertedGrid, ...stats } = data;
    return mergePictureOutputs({ ...stats, svg_path: file, auto_viewed: viewed }, attached);
  },
});

const peptideDigestTool = define({
  name: 'molbio_peptide_digest',
  description: 'In silico protease digestion for mass spectrometry: trypsin, chymotrypsin, LysC or GluC cleavage rules (no cleavage before proline where applicable), optional missed cleavages (0-3), monoisotopic or average [M+H]+ peptide masses, and optional mass-range filtering.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence to digest.'),
      enzyme: { type: 'string', enum: ['trypsin', 'chymotrypsin', 'lysc', 'gluc'], description: 'Protease; default "trypsin".' },
      missed: { type: 'integer', description: 'Missed cleavages to include (0-3, default 0).' },
      mass_type: { type: 'string', enum: ['monoisotopic', 'average'], description: 'Mass type; default "monoisotopic".' },
      min_mass: { type: 'number', description: 'Optional minimum [M+H]+ mass filter (Da).' },
      max_mass: { type: 'number', description: 'Optional maximum [M+H]+ mass filter (Da).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['enzyme', 'missed_cleavages', 'mass_type', 'peptides'],
    properties: {
      enzyme: { type: 'string', enum: ['trypsin', 'chymotrypsin', 'lysc', 'gluc'] },
      missed_cleavages: { type: 'integer' },
      mass_type: { type: 'string', enum: ['monoisotopic', 'average'] },
      peptides: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end', 'sequence', 'length', 'mh_mass', 'missed'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
            sequence: { type: 'string' },
            length: { type: 'integer' },
            mh_mass: { type: 'number' },
            missed: { type: 'integer' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [`${value.enzyme} digest, ${value.missed_cleavages} missed cleavage(s), ${value.mass_type} [M+H]+ masses: ${value.peptides.length} peptide(s)`];
    for (const peptide of value.peptides.slice(0, 80)) {
      lines.push(`  ${peptide.start}-${peptide.end} ${peptide.sequence}  [M+H]+ ${peptide.mh_mass}${peptide.missed > 0 ? ` (${peptide.missed} missed)` : ''}`);
    }
    if (value.peptides.length > 80) lines.push(`  … ${value.peptides.length - 80} more`);
    return lines.join('\n');
  },
  execute(args) {
    return peptideDigest(args.sequence, {
      enzyme: args.enzyme ?? 'trypsin',
      missed: args.missed ?? 0,
      massType: args.mass_type ?? 'monoisotopic',
      minMass: args.min_mass,
      maxMass: args.max_mass,
    });
  },
});

const codonOptimizeTool = define({
  name: 'molbio_codon_optimize',
  description: 'Codon-optimize a protein sequence for a host (E. coli, yeast, or human) using published high-frequency codon tables (heuristic). Optionally avoid introducing restriction sites (avoid_enzymes): synonymous swaps remove them where possible, deterministically. The result already carries the optimised CDS with its GC, restriction-site screen and translation check, so re-verifying it with translate, gc_content or restriction_sites adds nothing.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence to back-translate (one-letter codes).'),
      host: { type: 'string', enum: CODON_HOSTS, description: 'Expression host; default "e_coli".' },
      avoid_enzymes: { type: 'array', items: { type: 'string' }, description: 'Restriction sites to avoid introducing (enzyme names from the built-in table).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['host', 'dna_sequence', 'length', 'gc_percent', 'avoided_sites_remaining', 'notes'],
    properties: {
      host: { type: 'string', enum: CODON_HOSTS },
      dna_sequence: { type: 'string' },
      length: { type: 'integer' },
      gc_percent: { type: 'number' },
      avoided_sites_remaining: { type: 'integer' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      `${value.host} codon-optimized DNA: ${value.length} bp, GC ${value.gc_percent}%`,
      value.dna_sequence,
    ];
    for (const note of value.notes) lines.push(`note: ${note}`);
    if (value.avoided_sites_remaining > 0) lines.push(`WARNING: ${value.avoided_sites_remaining} avoided site(s) could not be removed by synonymous codons`);
    lines.push('Optimization uses published high-frequency codon tables — heuristic, not a guarantee of expression level.');
    return lines.join('\n');
  },
  execute(args) {
    return codonOptimize(args.sequence, {
      host: args.host ?? 'e_coli',
      avoidEnzymes: args.avoid_enzymes ?? [],
    });
  },
});

// ── v17: protein sequence plots (helical wheel, hydropathy) ─────────────────

const WHEEL_RESIDUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'amino_acid', 'class', 'angle_degrees', 'x', 'y', 'hydropathy', 'hydrophobicity'],
  properties: {
    position: { type: 'integer', description: '1-based position in the protein.' },
    amino_acid: { type: 'string' },
    class: { type: 'string', enum: ['hydrophobic', 'polar', 'acidic', 'basic'] },
    angle_degrees: { type: 'number', description: 'Wheel angle, 0-360 (residue 1 at the top, clockwise).' },
    x: { type: 'number', description: 'Unit-circle x (-1..1) for replotting.' },
    y: { type: 'number', description: 'Unit-circle y (-1..1).' },
    hydropathy: { type: 'number', description: 'Kyte-Doolittle value of this residue.' },
    hydrophobicity: { type: 'number', description: 'Eisenberg consensus value used for the hydrophobic moment.' },
  },
};

const helicalWheelTool = (ctx) => define({
  // It always writes the SVG (output_path only chooses the name), so it is
  // never concurrency-safe; the old predicate marked the common case safe.
  safe: false,
  name: 'molbio_helical_wheel',
  description: 'Draw the helical wheel (Schiffer-Edmundson projection) of a peptide or protein stretch and analyse it: residues are placed 100° apart on the circle (3.6 residues per turn of an ideal alpha-helix), coloured by residue class (hydrophobic/polar/acidic/basic), with the Eisenberg hydrophobic moment μH of the stretch and the maximum μH over every window of moment_window residues (11 by default). An amphipathic helix shows one hydrophobic face and one polar face. The tool writes the SVG file itself (auto_view, default true); all values are sequence-propensity estimates from published scales, not a structure prediction.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein/peptide sequence (one-letter amino acid codes).'),
      start: { type: 'integer', description: '1-based first residue drawn (default 1).' },
      residues_per_turn: { type: 'number', description: 'Helical periodicity (2-6, default 3.6 for an alpha-helix).' },
      moment_window: { type: 'integer', description: 'Window for the maximum hydrophobic moment (2-40, default 11, Eisenberg\'s standard).' },
      rotations: { type: 'integer', description: 'How many turns to draw (1-6, default 4).' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Helical wheel").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default helical-wheel.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['start', 'end', 'window', 'residues_shown', 'residues_per_turn', 'degrees_per_residue', 'moment_window', 'hydrophobic_moment', 'mean_hydrophobicity', 'maximum_window_moment', 'maximum_window_start', 'hydrophobic_fraction', 'class_counts', 'residues', 'notes', 'svg_path'],
    properties: {
      start: { type: 'integer' },
      end: { type: 'integer' },
      window: { type: 'string', description: 'The residues actually drawn.' },
      residues_shown: { type: 'integer' },
      residues_per_turn: { type: 'number' },
      degrees_per_residue: { type: 'number' },
      moment_window: { type: 'integer' },
      hydrophobic_moment: { type: 'number', description: 'Eisenberg μH of the drawn stretch (per residue).' },
      mean_hydrophobicity: { type: 'number', description: 'Mean Eisenberg hydrophobicity of the stretch.' },
      maximum_window_moment: { type: 'number', description: 'Highest μH over all windows of moment_window residues.' },
      maximum_window_start: { type: 'integer', description: '1-based start of the window with the highest μH.' },
      hydrophobic_fraction: { type: 'number', description: 'Fraction of drawn residues in the hydrophobic class.' },
      class_counts: {
        type: 'object',
        additionalProperties: false,
        required: ['hydrophobic', 'polar', 'acidic', 'basic'],
        properties: {
          hydrophobic: { type: 'integer' },
          polar: { type: 'integer' },
          acidic: { type: 'integer' },
          basic: { type: 'integer' },
        },
      },
      residues: { type: 'array', items: WHEEL_RESIDUE_SCHEMA },
      notes: { type: 'array', items: { type: 'string' } },
      svg_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `helical wheel for residues ${value.start}-${value.end} (${value.residues_shown} residues, ${value.degrees_per_residue}°/residue, ${value.residues_per_turn} per turn) — SVG written to ${value.svg_path}`,
      `hydrophobic moment μH ${value.hydrophobic_moment} (mean hydrophobicity ${value.mean_hydrophobicity}); maximum ${value.maximum_window_moment} over ${value.moment_window}-residue windows starting at ${value.maximum_window_start}`,
      `residue classes: ${Object.entries(value.class_counts).map(([key, count]) => `${key} ${count}`).join(', ')} (hydrophobic fraction ${value.hydrophobic_fraction})`,
    ];
    for (const note of value.notes) lines.push(`note: ${note}`);
    lines.push(value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.');
    lines.push('Residue classes and μH use published scales (Kyte-Doolittle, Eisenberg 1984) — sequence propensity, not a structure prediction.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const wheel = helicalWheel(args.sequence, {
      start: args.start,
      residuesPerTurn: args.residues_per_turn,
      momentWindow: args.moment_window,
      rotations: args.rotations,
    });
    const svg = renderHelicalWheel(wheel, { title: args.title ?? 'Helical wheel' });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'helical-wheel.svg');
    const classCounts = {
      hydrophobic: wheel.class_counts.hydrophobic ?? 0,
      polar: wheel.class_counts.polar ?? 0,
      acidic: wheel.class_counts.acidic ?? 0,
      basic: wheel.class_counts.basic ?? 0,
    };
    // `sequence` is the analysis input, not part of this tool's output schema.
    const { sequence: analyzedSequence, ...wheelFields } = wheel;
    void analyzedSequence;
    return mergePictureOutputs({
      ...wheelFields,
      class_counts: classCounts,
      svg_path: file,
      auto_viewed: viewed,
    }, attached);
  },
});

const HYDROPATHY_POINT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'amino_acid', 'hydropathy', 'window'],
  properties: {
    position: { type: 'integer' },
    amino_acid: { type: 'string' },
    hydropathy: { type: 'number', description: 'Kyte-Doolittle window average centred on this residue.' },
    window: { type: 'array', items: { type: 'integer' }, description: '1-based inclusive residue range averaged.' },
  },
};

const HYDROPATHY_PEAK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'length', 'maximum', 'maximum_position'],
  properties: {
    start: { type: 'integer', description: '1-based first residue of the peak.' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    maximum: { type: 'number', description: 'Highest window average in the peak.' },
    maximum_position: { type: 'integer' },
  },
};

const hydropathyTool = (ctx) => define({
  // Always writes the SVG; see the helical-wheel note.
  safe: false,
  name: 'molbio_hydropathy_plot',
  description: 'Plot the Kyte-Doolittle hydropathy profile of a protein: a sliding-window average (window, default 9; use 19-21 for transmembrane spans), the GRAVY value, and every peak whose window average reaches the threshold (default 1.6, the classic membrane-spanning cutoff). The tool writes the SVG file itself (auto_view, default true); the per-residue profile is also returned so it can feed further analysis. Values are the Kyte-Doolittle propensity scale, not a topology prediction.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      window: { type: 'integer', description: 'Sliding-window length in residues (3-51, default 9; 19-21 for transmembrane spans).' },
      threshold: { type: 'number', description: 'Window average that counts as a hydrophobic peak (-4.5..4.5, default 1.6).' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Kyte-Doolittle hydropathy").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default hydropathy.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'window', 'threshold', 'gravy', 'mean_profile', 'minimum_hydropathy', 'maximum_hydropathy', 'peaks', 'points', 'svg_path'],
    properties: {
      length: { type: 'integer' },
      window: { type: 'integer' },
      threshold: { type: 'number' },
      gravy: { type: 'number', description: 'Grand average of hydropathy over the whole protein.' },
      mean_profile: { type: 'number', description: 'Mean of the windowed profile.' },
      minimum_hydropathy: { type: 'number' },
      maximum_hydropathy: { type: 'number' },
      peaks: { type: 'array', items: HYDROPATHY_PEAK_SCHEMA },
      points: { type: 'array', items: HYDROPATHY_POINT_SCHEMA },
      svg_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `Kyte-Doolittle hydropathy: ${value.length} aa, window ${value.window}, threshold ${value.threshold}; GRAVY ${value.gravy} (SVG written to ${value.svg_path})`,
      `profile range ${value.minimum_hydropathy} .. ${value.maximum_hydropathy} (mean ${value.mean_profile})`,
    ];
    if (value.peaks.length === 0) {
      lines.push(`no window average reaches the ${value.threshold} threshold — no candidate membrane-spanning stretch at this window size`);
    } else {
      lines.push(`${value.peaks.length} peak(s) at or above the threshold:`);
      for (const peak of value.peaks) lines.push(`  ${peak.start}-${peak.end} (${peak.length} aa, max ${peak.maximum} at ${peak.maximum_position})`);
    }
    lines.push(value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.');
    lines.push('Kyte-Doolittle values are a sequence propensity scale — a peak is a candidate span, not a proven topology.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const profile = hydropathyProfile(args.sequence, { window: args.window, threshold: args.threshold });
    const svg = renderHydropathyPlot(profile, { title: args.title ?? 'Kyte-Doolittle hydropathy' });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'hydropathy.svg');
    return mergePictureOutputs({ ...profile, svg_path: file, auto_viewed: viewed }, attached);
  },
});

const qpcrEfficiencyTool = (ctx) => define({
  safe: (args) => (args.plot_path === undefined || args.plot_path === '') && (args.png_path === undefined || args.png_path === ''),
  name: 'molbio_qpcr_efficiency',
  description: 'Fit a qPCR standard curve from a dilution series: dilution_factors (e.g. [1, 10, 100, 1000]) with the matching ct_values. Fits Ct vs log10(relative quantity), reports slope, intercept, R², and amplification efficiency E = 10^(−1/slope) − 1. Pass plot_path to write the scatter + fit line as an SVG file in the workspace.',
  parameters: {
    type: 'object',
    required: ['dilution_factors', 'ct_values'],
    properties: {
      dilution_factors: { type: 'array', items: { type: 'number' }, description: 'Dilution factors, e.g. [1, 10, 100, 1000].' },
      ct_values: { type: 'array', items: { type: 'number' }, description: 'Ct values matching the dilution factors.' },
      plot_path: { type: 'string', description: 'Optional path to write the standard-curve SVG plot.' },
      auto_view: { type: 'boolean', description: 'Open the plot automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['n', 'slope', 'intercept', 'r_squared', 'efficiency', 'efficiency_percent', 'points'],
    properties: {
      n: { type: 'integer' },
      slope: { type: 'number' },
      intercept: { type: 'number' },
      r_squared: { type: 'number' },
      efficiency: { type: 'number' },
      efficiency_percent: { type: 'number' },
      points: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['x', 'y'],
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
          },
        },
      },
      plot_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `standard curve from ${value.n} points: Ct = ${value.intercept} + ${value.slope}·log10(relative quantity)`,
      `R² = ${value.r_squared} · efficiency = ${value.efficiency_percent}%`,
    ];
    if (value.plot_path !== undefined) lines.push(`plot written to ${value.plot_path}${value.auto_viewed === true ? ' and opened automatically in your default viewer' : ''}`);
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const factors = args.dilution_factors;
    const cts = args.ct_values;
    if (!Array.isArray(factors) || !Array.isArray(cts) || factors.length !== cts.length || factors.length < 3) {
      throw new MolbioInputError('dilution_factors and ct_values must be arrays of the same length (>= 3)');
    }
    const xs = factors.map((f) => {
      if (typeof f !== 'number' || !Number.isFinite(f) || f <= 0) throw new MolbioInputError('dilution_factors must be positive numbers');
      return Math.log10(1 / f);
    });
    for (const ct of cts) {
      if (typeof ct !== 'number' || !Number.isFinite(ct)) throw new MolbioInputError('ct_values must be finite numbers');
    }
    const fit = linearFit(xs, cts);
    const efficiency = Math.pow(10, -1 / fit.slope) - 1;
    const out = {
      n: factors.length,
      slope: Math.round(fit.slope * 10000) / 10000,
      intercept: Math.round(fit.intercept * 10000) / 10000,
      r_squared: Math.round(fit.r_squared * 10000) / 10000,
      efficiency: Math.round(efficiency * 10000) / 10000,
      efficiency_percent: Math.round(efficiency * 10000) / 100,
      points: xs.map((x, i) => ({ x: Math.round(x * 10000) / 10000, y: cts[i] })),
    };
    const wantsPlot = args.plot_path !== undefined && args.plot_path !== '';
    const wantsPng = typeof args.png_path === 'string' && args.png_path !== '';
    if (wantsPlot || wantsPng) {
      const svg = renderScatterChart({
        title: 'qPCR standard curve',
        x_label: 'log10(relative quantity)',
        y_label: 'Ct',
        x: xs,
        y: cts,
        fit,
      });
      if (wantsPlot) {
        const fs = fsService(ctx);
        const policy = resolveSandboxPolicy(ctx, exec);
        const file = workspaceFilePath(args.plot_path, exec, policy?.workspaceRoot);
        await writeWorkspaceFile(fs, file, svg, policy);
        out.plot_path = file;
        out.auto_viewed = await autoViewWritten(args, file);
      }
      Object.assign(out, await withPictureOutputs(ctx, exec, args, svg, 'qpcr-standard-curve') ?? {});
    } else Object.assign(out, attachImageWithoutPicture(args, 'this tool only draws when plot_path or png_path names the file to write'));
    return out;
  },
});


// ── advanced qPCR curves (roadmap #15) ──────────────────────────────────────

const qpcrCurveTool = define({
  name: 'molbio_qpcr_curve',
  description: 'Advanced qPCR bench calculator with three modes. amplification: baseline-correct raw fluorescence (cycles + fluorescence, >=8 points), call Cq by a relative threshold and by the second derivative, and fit an increasing 4-parameter logistic (bottom, top, EC50 cycle, slope, R²). melt: call melting-temperature peaks from temperatures + fluorescence (central -dF/dT). plate_setup: lay out a 96-well plate from samples x targets x replicates and scale per-reaction master-mix, primer, probe and template volumes for an overage percentage; water is the remainder of reaction_volume_ul. Pick mode and supply the fields for that mode.',
  parameters: {
    type: 'object',
    required: ['mode'],
    properties: {
      mode: { type: 'string', enum: ['amplification', 'melt', 'plate_setup'], description: 'amplification: cycles + fluorescence; melt: temperatures + fluorescence; plate_setup: samples + targets + reaction volumes.' },
      cycles: { type: 'array', items: { type: 'number' }, description: 'amplification: cycle numbers, strictly increasing, at least 8 points.' },
      fluorescence: { type: 'array', items: { type: 'number' }, description: 'amplification: fluorescence matched 1:1 with cycles. melt: fluorescence matched 1:1 with temperatures (falls as the duplex melts).' },
      baseline_cycles: { type: 'integer', description: 'amplification: how many leading cycles set the baseline (median); default min(5, n-3), at least 3 cycles must remain.' },
      threshold_fraction: { type: 'number', description: 'amplification: call Cq where baseline-subtracted signal first crosses this fraction of its maximum (0 < x < 1, default 0.2).' },
      temperatures: { type: 'array', items: { type: 'number' }, description: 'melt: at least 5 unique temperatures; ascending or descending is accepted and sorted internally.' },
      min_peak_fraction: { type: 'number', description: 'melt: keep local -dF/dT maxima at least this fraction of the largest derivative (0 < x <= 1, default 0.1).' },
      samples: { type: 'array', items: { type: 'string' }, description: 'plate_setup: distinct sample names (1-24).' },
      targets: { type: 'array', items: { type: 'string' }, description: 'plate_setup: distinct target names (1-24).' },
      replicates: { type: 'integer', description: 'plate_setup: replicates per sample x target (default 3, 1-24).' },
      reaction_volume_ul: { type: 'number', description: 'plate_setup: total reaction volume in µL (required, >0 and <=1000).' },
      overage_percent: { type: 'number', description: 'plate_setup: extra percentage of reactions to prepare (default 10; 0-100); prepared_reactions rounds up.' },
      master_mix_per_reaction_ul: { type: 'number', description: 'plate_setup: master mix volume per reaction in µL (required).' },
      primer_per_reaction_ul: { type: 'number', description: 'plate_setup: combined primer volume per reaction in µL (default 0).' },
      probe_per_reaction_ul: { type: 'number', description: 'plate_setup: probe volume per reaction in µL (default 0).' },
      template_per_reaction_ul: { type: 'number', description: 'plate_setup: template volume per reaction in µL (default 0). Water fills the rest.' },
      fill_order: { type: 'string', enum: ['column', 'row'], description: 'plate_setup: well order. column = A1..H1 then A2.. (default); row = A1..A12 then B1...' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['mode', 'notes'],
    properties: {
      mode: { type: 'string', enum: ['amplification', 'melt', 'plate_setup'] },
      notes: { type: 'array', items: { type: 'string' } },
      amp_status: { type: 'string' },
      baseline: { type: 'number' },
      baseline_cycles: { type: 'integer' },
      baseline_sd: { type: 'number' },
      max_signal: { type: 'number' },
      threshold_fraction: { type: 'number' },
      threshold_above_baseline: { type: 'number' },
      cq_threshold: { type: 'number' },
      cq_second_derivative: { type: 'number' },
      fit_4pl: {
        type: 'object',
        additionalProperties: false,
        required: ['bottom', 'top', 'ec50_cycle', 'slope', 'r_squared'],
        properties: {
          bottom: { type: 'number' },
          top: { type: 'number' },
          ec50_cycle: { type: 'number' },
          slope: { type: 'number' },
          r_squared: { type: 'number' },
        },
      },
      peak_count: { type: 'integer' },
      peaks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['tm', 'height', 'relative_height'],
          properties: {
            tm: { type: 'number' },
            height: { type: 'number' },
            relative_height: { type: 'number' },
          },
        },
      },
      main_peak_tm: { type: 'number' },
      plate_format: { type: 'string' },
      fill_order: { type: 'string' },
      total_reactions: { type: 'integer' },
      prepared_reactions: { type: 'integer' },
      overage_percent: { type: 'number' },
      reaction_volume_ul: { type: 'number' },
      water_per_reaction_ul: { type: 'number' },
      components: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'per_reaction_ul', 'total_ul'],
          properties: {
            name: { type: 'string' },
            per_reaction_ul: { type: 'number' },
            total_ul: { type: 'number' },
          },
        },
      },
      wells: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['well', 'sample', 'target', 'replicate'],
          properties: {
            well: { type: 'string' },
            sample: { type: 'string' },
            target: { type: 'string' },
            replicate: { type: 'integer' },
          },
        },
      },
    },
  },
  render(value) {
    if (value.mode === 'amplification') {
      if (value.amp_status === 'no_amplification') {
        return 'amplification: fluorescence never rose above the baseline; no Cq was called. baseline ' + value.baseline + ' (first ' + value.baseline_cycles + ' cycles, SD ' + value.baseline_sd + ').';
      }
      const lines = [
        'Cq by threshold (' + Math.round(value.threshold_fraction * 10000) / 100 + '% of max): ' + value.cq_threshold + '; Cq by second derivative: ' + value.cq_second_derivative,
        'baseline ' + value.baseline + ' (first ' + value.baseline_cycles + ' cycles, SD ' + value.baseline_sd + '); max signal ' + value.max_signal + '; threshold ' + value.threshold_above_baseline + ' above baseline',
      ];
      if (value.fit_4pl !== undefined) {
        lines.push('4PL: bottom ' + value.fit_4pl.bottom + ', top ' + value.fit_4pl.top + ', EC50 cycle ' + value.fit_4pl.ec50_cycle + ', slope ' + value.fit_4pl.slope + ', R² ' + value.fit_4pl.r_squared);
      }
      return lines.join('\n');
    }
    if (value.mode === 'melt') {
      if (value.peak_count === 0) return 'melt: no peak passed min_peak_fraction; peak_count 0.';
      return 'melt: ' + value.peak_count + ' peak(s); main Tm ' + value.main_peak_tm + '°C — ' + value.peaks.map((peak) => peak.tm + '°C (' + peak.relative_height + ' relative height)').join(', ');
    }
    const lines = [
      'plate setup: ' + value.total_reactions + ' reactions -> ' + value.prepared_reactions + ' prepared (' + value.overage_percent + '% overage); ' + value.reaction_volume_ul + ' µL each; water ' + value.water_per_reaction_ul + ' µL per reaction',
      value.components.map((item) => item.name + ' ' + item.per_reaction_ul + ' µL/reaction = ' + item.total_ul + ' µL').join('; '),
      'wells: ' + value.wells.map((well) => well.well + '=' + well.sample + '/' + well.target + '#' + well.replicate).join(', '),
    ];
    return lines.join('\n');
  },
  execute(args) {
    if (args.mode === 'amplification') {
      return analyzeAmplificationCurve({
        cycles: args.cycles,
        fluorescence: args.fluorescence,
        baselineCycles: args.baseline_cycles,
        thresholdFraction: args.threshold_fraction,
      });
    }
    if (args.mode === 'melt') {
      return analyzeMeltCurve({
        temperatures: args.temperatures,
        fluorescence: args.fluorescence,
        minPeakFraction: args.min_peak_fraction,
      });
    }
    if (args.mode === 'plate_setup') {
      return planQpcrPlate({
        samples: args.samples,
        targets: args.targets,
        replicates: args.replicates,
        reactionVolumeUl: args.reaction_volume_ul,
        overagePercent: args.overage_percent,
        masterMixPerReactionUl: args.master_mix_per_reaction_ul,
        primerPerReactionUl: args.primer_per_reaction_ul,
        probePerReactionUl: args.probe_per_reaction_ul,
        templatePerReactionUl: args.template_per_reaction_ul,
        fillOrder: args.fill_order,
      });
    }
    throw new MolbioInputError('mode must be amplification, melt or plate_setup');
  },
});

// ── charts from experiment data (molbio_plot) ───────────────────────────────

/**
 * Build the table a table-backed chart reads, honouring the "file OR inline
 * text" choice and naming which one is missing when neither is given.
 *
 * `data_path` is resolved against the session workspace before it reaches the fs
 * seam, exactly as the write path does: `ctx.fs.resolve` is handed whatever
 * spelling the model used, so a bare `ct.csv` would otherwise be looked up
 * outside the workspace. The read itself goes through `readFileBytes` (the
 * sandboxed fs seam with the session policy) — never `node:fs`.
 */
async function resolveChartTable(ctx, exec, args) {
  const fs = fsService(ctx);
  const policy = resolveSandboxPolicy(ctx, exec);
  const table = await resolveTable(args, async (path) => {
    const target = workspaceFilePath(path, exec, policy?.workspaceRoot);
    // Check existence first: a missing file otherwise reaches the parser as an
    // empty string and is reported as "the data has no rows", which sends the
    // caller looking for a formatting problem instead of a wrong path.
    const info = await fs.stat(await fs.resolve(target));
    if (info === undefined) {
      throw new MolbioInputError(`no file at ${target} — data_path is resolved against the session workspace, so pass a workspace-relative name or an absolute path inside it`);
    }
    const bytes = await readFileBytes(ctx, exec, target);
    return new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
  });
  if (table === null) {
    throw new MolbioInputError(`molbio_plot kind=${args.kind} needs data: pass data_path (a workspace CSV/TSV file) or data (inline CSV/TSV text), plus columns saying which column feeds the chart`);
  }
  return table;
}

/** Pick the single numeric series for a histogram or a one-column box plot. */
function singleValueSeries(table, requested, kindLabel) {
  if (requested !== undefined) return numericColumn(table, findColumn(table, requested, 'value_column'));
  const candidates = numericColumns(table);
  if (candidates.length === 1) return numericColumn(table, candidates[0]);
  if (candidates.length === 0) {
    throw new MolbioInputError(`the table has no numeric column for ${kindLabel}; columns are: ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
  }
  throw new MolbioInputError(`the table has ${candidates.length} numeric columns, so ${kindLabel} must say which one to use: pass value_column as one of ${candidates.map((column) => JSON.stringify(column.name)).join(', ')}`);
}

/** Row labels for a group column, in stable first-appearance order. */
function groupValues(table, column) {
  const order = [];
  for (const value of column.values) {
    const label = value === null ? '(missing)' : String(value);
    if (!order.includes(label)) order.push(label);
  }
  return order;
}

const plotTool = (ctx) => define({
  safe: false,
  name: 'molbio_plot',
  description: [
    'Draw an experiment-data chart as a standalone SVG file in the workspace.',
    'Data comes either from arrays in this call (bar, scatter) or from a workspace CSV/TSV table named by data_path — or inline table text via data — with `columns` saying which column feeds the chart.',
    'kinds: bar = labelled values with optional error bars; scatter = x/y points with an optional least-squares line; line = one or more series against a numeric x (group_column splits them); histogram = distribution of one numeric column (bins default to the Freedman-Diaconis rule); box = box-and-whisker per group (Q1-Q3 box, median, 1.5xIQR whiskers, outliers as dots); violin = the same samples as a kernel-density silhouette with the box summary inside it; volcano = effect size against significance from log2 fold-change and p columns (this computes no statistics — it plots the p-values the table already carries); heatmap = a row-by-column matrix, one cell per value, with a colour bar.',
    'Every computed statistic is returned in the result, so report those numbers instead of re-deriving them from the picture.',
    'output_path is required. The tool writes the SVG itself and then opens it with the OS default application (auto_view default true; set false to skip) — never reproduce the SVG text in the conversation.',
  ].join(' '),
  parameters: {
    type: 'object',
    required: ['kind', 'output_path'],
    properties: {
      kind: { type: 'string', enum: ['bar', 'scatter', 'line', 'histogram', 'box', 'violin', 'volcano', 'heatmap'], description: 'Chart type.' },
      output_path: requiredString('SVG file path in the workspace.'),
      title: { type: 'string', description: 'Chart title.' },
      x_label: { type: 'string', description: 'X axis label.' },
      y_label: { type: 'string', description: 'Y axis label.' },
      // ── data source ──────────────────────────────────────────────────────
      data_path: { type: 'string', description: 'Workspace CSV/TSV file holding the data (every table kind).' },
      data: { type: 'string', description: 'Inline CSV/TSV text, when the table is small enough to pass directly (alternative to data_path).' },
      columns: {
        type: 'object',
        additionalProperties: false,
        description: 'Which column feeds which role. Names must match the table header; when only one numeric column exists it may be omitted.',
        properties: {
          x: { type: 'string', description: 'line/histogram: the x (or sample) column. volcano: the log2 fold-change column.' },
          y: { type: 'string', description: 'line: the y column. volcano: the p-value column.' },
          group: { type: 'string', description: 'line/violin/box: split into one series (or box) per value.' },
          value: { type: 'string', description: 'histogram/box/violin: the column of values to summarise. heatmap long form: the cell value.' },
          label: { type: 'string', description: 'volcano: per-point label (e.g. a gene name); the top hits are annotated.' },
          row: { type: 'string', description: 'heatmap long form: the row label column.' },
          column: { type: 'string', description: 'heatmap long form: the column label column.' },
        },
      },
      delimiter: { type: 'string', enum: ['auto', 'comma', 'tab', 'semicolon', 'pipe'], description: 'Field separator; default auto (detected from the header line).' },
      header: { type: 'boolean', description: 'Whether the first row holds column names (default true).' },
      // ── per-kind knobs ───────────────────────────────────────────────────
      bins: { type: 'integer', description: 'histogram: number of bins; default the Freedman-Diaconis rule.' },
      markers: { type: 'boolean', description: 'line: draw a dot at each point (default true).' },
      bandwidth: { type: 'number', description: 'violin: kernel bandwidth; default Silverman rule of thumb.' },
      fold_change_threshold: { type: 'number', description: 'volcano: |log2FC| at or above which a point counts as changed (default 1).' },
      p_threshold: { type: 'number', description: 'volcano: p at or below which a point counts as significant (default 0.05).' },
      label_top: { type: 'integer', description: 'volcano: annotate this many top hits by significance (default 0).' },
      scale: { type: 'string', enum: ['none', 'row_zscore', 'log2'], description: 'heatmap: a DISPLAY transform applied before colouring (default none). row_zscore compares profiles whose levels differ; it is not a test.' },
      color_scale: { type: 'string', enum: ['auto', 'divergingRedBlue', 'viridis', 'blues', 'greys'], description: 'heatmap: colour ramp; default auto (diverging when the data has negative values, sequential otherwise).' },
      // ── inline forms (bar, scatter) ──────────────────────────────────────
      labels: { type: 'array', items: { type: 'string' }, description: 'bar: category labels.' },
      values: { type: 'array', items: { type: 'number' }, description: 'bar: values.' },
      errors: { type: 'array', items: { type: 'number' }, description: 'bar: optional error-bar half-widths (SD).' },
      x: { type: 'array', items: { type: 'number' }, description: 'scatter: x values.' },
      y: { type: 'array', items: { type: 'number' }, description: 'scatter: y values.' },
      fit: { type: 'boolean', description: 'scatter: draw the least-squares line (default false).' },
      auto_view: { type: 'boolean', description: 'Open the chart automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['plot_path', 'kind', 'stats'],
    properties: {
      plot_path: { type: 'string' },
      kind: { type: 'string', enum: ['bar', 'scatter', 'line', 'histogram', 'box', 'violin', 'volcano', 'heatmap'] },
      // Whatever the chart computed: the five-number summary, the bin edges, the
      // per-series extents. `additionalProperties: true` because the shape is
      // kind-specific, and every value in it is lossless JSON.
      stats: { type: 'object', additionalProperties: true },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const viewNote = value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.';
    // Only the rendered projection reaches a live trace, so the numbers a chart
    // actually computed are summarised HERE as well as returned in `stats`;
    // otherwise the model has a picture it cannot read values off and no text
    // to quote. Histograms are the exception: their bin edges are already in
    // `stats`, and pasting 200 of them into the transcript is noise.
    const round2 = (number) => (Number.isInteger(number) ? String(number) : String(Math.round(number * 100) / 100));
    let detail;
    if (value.kind === 'histogram') {
      detail = `${value.stats.count} values in ${value.stats.bin_count} bins (${value.stats.rule}), range ${round2(value.stats.min)} to ${round2(value.stats.max)}`;
    } else if (value.kind === 'box' || value.kind === 'violin') {
      detail = `${value.stats.series.length} series, ${value.stats.total_values} values`;
      for (const series of value.stats.series) {
        const outliers = series.outliers === undefined
          ? ''
          : `, outliers ${series.outliers.length === 0 ? 'none' : series.outliers.map(round2).join(', ')}`;
        detail += ` | ${series.label}: ${series.count} values, median ${round2(series.median)}, IQR ${round2(series.q1)}-${round2(series.q3)}, range ${round2(series.min)}-${round2(series.max)}${outliers}`;
      }
    } else if (value.kind === 'line') {
      detail = `${value.stats.series.length} series, ${value.stats.point_count} points, x ${round2(value.stats.x_range[0])} to ${round2(value.stats.x_range[1])}, y ${round2(value.stats.y_range[0])} to ${round2(value.stats.y_range[1])}`;
    } else if (value.kind === 'volcano') {
      detail = `${value.stats.count} points, ${value.stats.significant_count} significant (|log2FC| >= ${round2(value.stats.fold_change_threshold)} and p <= ${round2(value.stats.p_threshold)}): ${value.stats.up_count} up, ${value.stats.down_count} down, max -log10 p ${round2(value.stats.max_significance)}`;
    } else if (value.kind === 'heatmap') {
      detail = `${value.stats.rows} rows x ${value.stats.columns} columns, ${value.stats.cells} cells, values ${round2(value.stats.min)} to ${round2(value.stats.max)}, scale ${value.stats.scale}, colour ${value.stats.color_scale}`;
    } else {
      detail = `${value.stats.points} points`;
    }
    return `chart written to ${value.plot_path} (${value.kind}): ${detail}. ${viewNote}${imageNote(value)}`;
  },
  async execute(args, exec) {
    const kind = args.kind;
    let svg;
    let stats;
    let defaultName;
    if (kind === 'bar') {
      if (!Array.isArray(args.labels) || !Array.isArray(args.values) || args.labels.length !== args.values.length) {
        throw new MolbioInputError('kind=bar needs labels and values arrays of the same length');
      }
      svg = renderBarChart({ title: args.title, x_label: args.x_label, y_label: args.y_label, labels: args.labels, values: args.values, errors: args.errors });
      stats = { points: args.values.length };
      defaultName = 'bar-chart';
    } else if (kind === 'scatter') {
      if (!Array.isArray(args.x) || !Array.isArray(args.y) || args.x.length !== args.y.length) {
        throw new MolbioInputError('kind=scatter needs x and y arrays of the same length');
      }
      const fit = args.fit === true ? linearFit(args.x, args.y) : undefined;
      svg = renderScatterChart({ title: args.title, x_label: args.x_label, y_label: args.y_label, x: args.x, y: args.y, fit });
      stats = { points: args.x.length, ...fit === undefined ? {} : { fit } };
      defaultName = 'scatter';
    } else if (kind === 'histogram') {
      const table = await resolveChartTable(ctx, exec, args);
      const values = singleValueSeries(table, args.columns?.value, 'a histogram');
      const chart = renderHistogram({ title: args.title, x_label: args.x_label, y_label: args.y_label, values, bins: args.bins });
      svg = chart.svg;
      stats = { ...chart.stats, dropped_missing: table.row_count - chart.stats.count };
      defaultName = 'histogram';
    } else if (kind === 'box' || kind === 'violin') {
      const table = await resolveChartTable(ctx, exec, args);
      const kindLabel = kind === 'box' ? 'a box plot' : 'a violin plot';
      let series;
      if (args.columns?.group !== undefined) {
        const groupColumn = findColumn(table, args.columns.group, 'columns.group');
        const valueColumn = args.columns?.value !== undefined
          ? findColumn(table, args.columns.value, 'columns.value')
          : (() => {
              const numeric = numericColumns(table).filter((column) => column !== groupColumn);
              if (numeric.length !== 1) {
                throw new MolbioInputError(`kind=${kind} must say which column holds the values: pass columns.value as one of ${numeric.map((column) => JSON.stringify(column.name)).join(', ')}`);
              }
              return numeric[0];
            })();
        series = groupValues(table, groupColumn).map((label) => ({
          label,
          values: valueColumn.values.filter((_, index) => {
            const group = groupColumn.values[index];
            return (group === null ? '(missing)' : String(group)) === label;
          }).filter((value) => typeof value === 'number'),
        })).filter((entry) => entry.values.length > 0);
        if (series.length === 0) throw new MolbioInputError(`column ${JSON.stringify(valueColumn.name)} has no numeric values in any ${JSON.stringify(groupColumn.name)} group`);
      } else if (args.columns?.value !== undefined) {
        series = [{ label: args.columns.value, values: singleValueSeries(table, args.columns.value, kindLabel) }];
      } else {
        const numeric = numericColumns(table);
        if (numeric.length === 0) {
          throw new MolbioInputError(`the table has no numeric column for ${kindLabel}; columns are: ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
        }
        series = numeric.map((column) => ({ label: column.name, values: numericColumn(table, column) }));
      }
      const chart = kind === 'box'
        ? renderBoxPlot({ title: args.title, x_label: args.x_label, y_label: args.y_label, series })
        : renderViolinPlot({ title: args.title, x_label: args.x_label, y_label: args.y_label, series, bandwidth: args.bandwidth });
      svg = chart.svg;
      stats = { series: chart.stats, total_values: chart.marks, series_count: chart.stats.length };
      defaultName = kind === 'box' ? 'box-plot' : 'violin-plot';
    } else if (kind === 'line') {
      const table = await resolveChartTable(ctx, exec, args);
      const numeric = numericColumns(table);
      if (numeric.length === 0) {
        throw new MolbioInputError(`the table has no numeric column for a line chart; columns are: ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
      }
      const xColumn = args.columns?.x !== undefined ? findColumn(table, args.columns.x, 'columns.x') : numeric[0];
      const yColumn = args.columns?.y !== undefined
        ? findColumn(table, args.columns.y, 'columns.y')
        : numeric.find((column) => column !== xColumn) ?? (() => {
            throw new MolbioInputError(`kind=line must say which column holds the y values: pass columns.y as one of ${numeric.filter((column) => column !== xColumn).map((column) => JSON.stringify(column.name)).join(', ') || '(none — the table has only one numeric column)'}`);
          })();
      if (xColumn === yColumn) throw new MolbioInputError('kind=line needs two different columns for x and y');
      // Text x values are read as their row order, and the tool says so rather
      // than silently pretending a category is a number.
      const categoricalX = !xColumn.numeric;
      const axisLabel = categoricalX ? xColumn.values.map((value) => (value === null ? '' : String(value))) : undefined;
      const buildSeries = (label, indices) => {
        const pairs = indices
          .map((index) => ({ x: categoricalX ? index : xColumn.values[index], y: yColumn.values[index] }))
          .filter((pair) => typeof pair.y === 'number' && (categoricalX || typeof pair.x === 'number'))
          .sort((a, b) => a.x - b.x);
        return { label, x: pairs.map((pair) => pair.x), y: pairs.map((pair) => pair.y) };
      };
      let series;
      if (args.columns?.group !== undefined) {
        const groupColumn = findColumn(table, args.columns.group, 'columns.group');
        series = groupValues(table, groupColumn)
          .map((label) => buildSeries(label, groupColumn.values.map((value, index) => ((value === null ? '(missing)' : String(value)) === label ? index : -1)).filter((index) => index >= 0)))
          .filter((entry) => entry.x.length >= 2);
        if (series.length === 0) throw new MolbioInputError('no group in columns.group has at least 2 numeric points to draw');
      } else {
        const one = buildSeries(yColumn.name, xColumn.values.map((_, index) => index));
        if (one.x.length < 2) throw new MolbioInputError(`kind=line needs at least 2 rows where both ${JSON.stringify(xColumn.name)} and ${JSON.stringify(yColumn.name)} are numbers`);
        series = [one];
      }
      const xLabel = args.x_label !== undefined ? args.x_label : (categoricalX ? xColumn.name : undefined);
      const chart = renderLineChart({ title: args.title, x_label: xLabel, y_label: args.y_label, series, markers: args.markers });
      svg = chart.svg;
      stats = { ...chart.stats, x_column: xColumn.name, y_column: yColumn.name, categorical_x: categoricalX };
      if (categoricalX) stats.note = `column ${JSON.stringify(xColumn.name)} is not numeric, so rows are spaced evenly in their file order and labelled with their values`;
      defaultName = 'line-chart';
    } else if (kind === 'volcano') {
      const table = await resolveChartTable(ctx, exec, args);
      const numeric = numericColumns(table);
      if (numeric.length < 2) {
        throw new MolbioInputError(`kind=volcano needs two numeric columns (log2 fold change and p); this table has ${numeric.length}: columns are ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
      }
      const foldColumn = args.columns?.x !== undefined ? findColumn(table, args.columns.x, 'columns.x') : numeric[0];
      const pColumn = args.columns?.y !== undefined
        ? findColumn(table, args.columns.y, 'columns.y')
        : numeric.find((column) => column !== foldColumn) ?? (() => {
            throw new MolbioInputError(`kind=volcano must say which column holds the p-values: pass columns.y as one of ${numeric.filter((column) => column !== foldColumn).map((column) => JSON.stringify(column.name)).join(', ')}`);
          })();
      if (foldColumn === pColumn) throw new MolbioInputError('kind=volcano needs two different columns for the fold change and the p-value');
      const labelColumn = args.columns?.label === undefined ? undefined : findColumn(table, args.columns.label, 'columns.label');
      const points = [];
      for (let index = 0; index < table.row_count; index++) {
        const fold = foldColumn.values[index];
        const p = pColumn.values[index];
        // A row missing either number is skipped, and the count is reported:
        // silently treating a missing p as 1 would invent "not significant".
        if (typeof fold !== 'number' || typeof p !== 'number') continue;
        points.push({
          label: labelColumn === undefined ? '' : String(labelColumn.values[index] ?? ''),
          log2fc: fold,
          p,
        });
      }
      if (points.length === 0) throw new MolbioInputError(`no row has both ${JSON.stringify(foldColumn.name)} and ${JSON.stringify(pColumn.name)} as numbers`);
      const chart = renderVolcanoPlot({
        title: args.title,
        x_label: args.x_label,
        y_label: args.y_label,
        points,
        fold_change_threshold: args.fold_change_threshold,
        p_threshold: args.p_threshold,
        label_top: args.label_top,
      });
      svg = chart.svg;
      stats = { ...chart.stats, fold_column: foldColumn.name, p_column: pColumn.name, skipped_rows: table.row_count - points.length };
      if (labelColumn !== undefined) stats.label_column = labelColumn.name;
      defaultName = 'volcano';
    } else if (kind === 'heatmap') {
      const table = await resolveChartTable(ctx, exec, args);
      const rowName = args.columns?.row;
      const columnName = args.columns?.column;
      const valueName = args.columns?.value;
      let rows;
      let columns;
      let matrix;
      let layout;
      if (rowName !== undefined || columnName !== undefined) {
        // Long form: one row per (row, column) pair.
        if (rowName === undefined || columnName === undefined || valueName === undefined) {
          throw new MolbioInputError('the long heatmap form needs columns.row, columns.column AND columns.value together');
        }
        const rowColumn = findColumn(table, rowName, 'columns.row');
        const columnColumn = findColumn(table, columnName, 'columns.column');
        const cellColumn = findColumn(table, valueName, 'columns.value');
        const rowLabels = groupValues(table, rowColumn);
        const columnLabels = groupValues(table, columnColumn);
        const lookup = new Map();
        for (let index = 0; index < table.row_count; index++) {
          const value = cellColumn.values[index];
          if (typeof value !== 'number') continue;
          const key = `${rowColumn.values[index] === null ? '(missing)' : String(rowColumn.values[index])}\u0000${columnColumn.values[index] === null ? '(missing)' : String(columnColumn.values[index])}`;
          // A duplicated cell keeps the LAST reading and is reported, rather
          // than silently summing or overwriting without a trace.
          lookup.set(key, value);
        }
        rows = rowLabels;
        columns = columnLabels;
        matrix = rowLabels.map((row) => columnLabels.map((column) => {
          const value = lookup.get(`${row}\u0000${column}`);
          return value === undefined ? null : value;
        }));
        layout = 'long';
      } else {
        // Wide form: the first non-numeric column is the row labels (or none)
        // and every numeric column is a matrix column.
        const numeric = numericColumns(table);
        if (numeric.length === 0) {
          throw new MolbioInputError(`kind=heatmap needs numeric columns; this table has none: columns are ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
        }
        const labelColumn = table.columns.find((column) => !column.numeric);
        let selected;
        if (valueName === undefined) {
          selected = numeric;
        } else {
          const chosen = findColumn(table, valueName, 'columns.value');
          if (!chosen.numeric) throw new MolbioInputError(`columns.value ${JSON.stringify(valueName)} is not a numeric column`);
          selected = [chosen];
        }
        rows = labelColumn === undefined
          ? Array.from({ length: table.row_count }, (_, index) => `row ${index + 1}`)
          : labelColumn.values.map((value) => (value === null ? '' : String(value)));
        columns = selected.map((column) => column.name);
        matrix = selected.map((column) => column.values).reduce((acc, values) => {
          values.forEach((value, index) => {
            if (acc[index] === undefined) acc[index] = [];
            acc[index].push(value);
          });
          return acc;
        }, []);
        layout = 'wide';
      }
      const chart = renderHeatmap({
        title: args.title,
        x_label: args.x_label,
        y_label: args.y_label,
        rows,
        columns,
        matrix,
        scale: args.scale,
        color_scale: args.color_scale === 'auto' ? undefined : args.color_scale,
      });
      svg = chart.svg;
      stats = { ...chart.stats, layout };
      defaultName = 'heatmap';
    } else {
      throw new MolbioInputError(`kind must be one of ${['bar', 'scatter', 'line', 'histogram', 'box', 'violin', 'volcano', 'heatmap'].map((value) => JSON.stringify(value)).join(', ')}`);
    }
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, defaultName);
    return mergePictureOutputs({ plot_path: file, kind, stats, auto_viewed: viewed }, attached);
  },
});

// ── sequence analysis and records (batch 3) ────────────────────────────────

// ── virtual agarose gel (v13) ──────────────────────────────────────────────

const virtualGelTool = (ctx) => define({
  safe: false,
  name: 'molbio_virtual_gel',
  description: 'Render a virtual agarose gel as an SVG file in the workspace. Each lane lists the EXPECTED DNA fragment sizes in bp (e.g. a restriction digest, a PCR, or a ligation check) and the tool draws the band pattern with a size ladder so the expected picture can be compared against a real gel. The tool writes the SVG file itself.',
  parameters: {
    type: 'object',
    required: ['lanes'],
    properties: {
      lanes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'fragments'],
          properties: {
            label: { type: 'string', description: 'Lane label (e.g. "EcoRI digest" or a sample name).' },
            fragments: { type: 'array', items: { type: 'integer' }, description: 'Expected fragment sizes in bp (1-50000).' },
          },
        },
        description: '1-12 lanes, each with a label and the expected fragment sizes.',
      },
      ladder: { type: 'string', enum: ['1kb', '100bp'], description: 'Size ladder; default "1kb" (250 bp - 10 kb).' },
      title: { type: 'string', description: 'Gel title (default "Agarose gel").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default: <title>.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the gel automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['svg_path', 'lane_count', 'band_count', 'ladder'],
    properties: {
      svg_path: { type: 'string' },
      lane_count: { type: 'integer' },
      band_count: { type: 'integer' },
      ladder: { type: 'string', enum: ['1kb', '100bp'] },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const viewNote = value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.';
    return `Virtual gel SVG saved to ${value.svg_path}: ${value.lane_count} lane(s), ${value.band_count} band(s), ladder ${value.ladder}. ${viewNote}${imageNote(value)}`;
  },
  async execute(args, exec) {
    if (!Array.isArray(args.lanes) || args.lanes.length < 1 || args.lanes.length > 12) {
      throw new MolbioInputError('lanes must be an array of 1-12 lane objects');
    }
    const lanes = args.lanes.map((lane) => {
      const fragments = (lane.fragments ?? []).map((size) => {
        if (!Number.isInteger(size) || size < 1 || size > 50000) {
          throw new MolbioInputError(`fragment sizes must be integers between 1 and 50000 bp, got ${JSON.stringify(size)}`);
        }
        return size;
      });
      return { label: String(lane.label ?? ''), fragments };
    });
    const ladder = args.ladder ?? '1kb';
    const title = args.title ?? 'Agarose gel';
    const svg = renderGel({ title, lanes, ladder, showLadder: true });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, { output_path: args.output_path, auto_view: args.auto_view, attach_image: args.attach_image, png_path: args.png_path }, svg, title);
    return mergePictureOutputs({
      svg_path: file,
      lane_count: lanes.length,
      band_count: lanes.reduce((sum, lane) => sum + lane.fragments.length, 0),
      ladder,
      auto_viewed: viewed,
    }, attached);
  },
});

const alignTool = (ctx) => define({
  name: 'molbio_align',
  description: 'Locally align two sequences (Smith-Waterman). Returns the aligned strings, the aligned span, identity %, and a list of mismatches/gaps. NOTE the span fields: a_start/b_start are 0-BASED offsets and a_end/b_end are 0-based EXCLUSIVE ends — the 1-based inclusive span is a_start+1..a_end, which is what the rendered text prints. The pairwise matrix is capped at 50,000,000 cells (sequence1 x sequence2, roughly 7,000 x 7,000 bases); a larger pair is refused with an error rather than exhausting host memory, so align a window or use molbio_verify_sanger, which anchors a read to a reference. Use it to compare two sequences, check a primer against a template, or verify an edited region. Either side may instead be a workspace file (path1/path2), which makes this the pairwise comparison for two long sequences where the MSA has a 3000 bp cap.',
  parameters: {
    type: 'object',
    required: [],
    properties: {
      sequence1: { type: 'string', description: 'First sequence (typically the query/read).' },
      path1: { type: 'string', description: 'Workspace file holding sequence1 (FASTA or plain text); alternative to `sequence1`.' },
      sequence2: { type: 'string', description: 'Second sequence (typically the reference).' },
      path2: { type: 'string', description: 'Workspace file holding sequence2; alternative to `sequence2`.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['a_aligned', 'b_aligned', 'a_start', 'b_start', 'a_end', 'b_end', 'score', 'identity_percent', 'aligned_columns', 'differences'],
    properties: {
      a_aligned: { type: 'string' },
      b_aligned: { type: 'string' },
      a_start: { type: 'integer', description: '0-based offset where the aligned region starts in sequence1.' },
      b_start: { type: 'integer', description: '0-based offset where the aligned region starts in sequence2.' },
      a_end: { type: 'integer', description: '0-based EXCLUSIVE end in sequence1, so the 1-based inclusive span is a_start+1..a_end.' },
      b_end: { type: 'integer', description: '0-based EXCLUSIVE end in sequence2, so the 1-based inclusive span is b_start+1..b_end.' },
      score: { type: 'integer' },
      identity_percent: { type: 'number' },
      aligned_columns: { type: 'integer' },
      differences: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'pos1', 'pos2', 'base1', 'base2'],
          properties: {
            kind: { type: 'string', enum: ['mismatch', 'deletion', 'insertion'] },
            pos1: { type: 'integer' },
            pos2: { type: 'integer' },
            base1: { type: 'string' },
            base2: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    const show = (s) => (s.length > 240 ? s.slice(0, 120) + ` …[${s.length - 240} bp]… ` + s.slice(-120) : s);
    let matchLine = '';
    const a = value.a_aligned;
    const b = value.b_aligned;
    for (let i = 0; i < a.length; i++) matchLine += a[i] === b[i] ? '|' : ' ';
    const lines = [
      `identity ${value.identity_percent}% over ${value.aligned_columns} aligned columns; sequence1 ${value.a_start + 1}-${value.a_end}, sequence2 ${value.b_start + 1}-${value.b_end}`,
      `seq1 ${show(a)}`,
      `     ${show(matchLine)}`,
      `seq2 ${show(b)}`,
    ];
    const confident = value.differences.slice(0, 60);
    if (confident.length > 0) {
      lines.push(`${value.differences.length} difference(s):`);
      for (const d of confident) lines.push(`  ${d.kind} @seq1 ${d.pos1} / seq2 ${d.pos2}: ${d.base1} vs ${d.base2}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const readSide = async (sequence, path, label, pathLabel) => {
      const hasSequence = sequence !== undefined && sequence !== '';
      const hasPath = path !== undefined && path !== '';
      if (hasSequence === hasPath) throw new MolbioInputError(`provide exactly one of ${label} (a sequence) or ${pathLabel} (a workspace file)`);
      if (hasSequence) return sequence;
      const bytes = await readFileBytes(ctx, exec, path);
      if (String(path).toLowerCase().endsWith('.dna')) return parseSnapGeneBytes(bytes).sequence;
      const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
      if (/^LOCUS\s/.test(text.trimStart())) return parseGenBank(text).sequence;
      return text.trimStart().startsWith('>') ? parseFasta(text)[0].sequence : text;
    };
    const a = normalizeSequence(await readSide(args.sequence1, args.path1, 'sequence1', 'path1'), 'sequence1');
    const b = normalizeSequence(await readSide(args.sequence2, args.path2, 'sequence2', 'path2'), 'sequence2');
    const result = smithWaterman(a, b);
    const differences = result.differences.map((d) => ({
      kind: d.kind,
      // Every difference kind smithWaterman emits records trace_pos (align.mjs).
      // The old `?? (d.kind === 'deletion' ? d.trace_pos + 1 : d.trace_pos)`
      // fallback could only ever produce NaN, because it re-read the very value
      // that was undefined.
      pos1: d.trace_pos,
      pos2: d.ref_pos,
      base1: d.trace_base,
      base2: d.ref_base,
    }));
    return {
      a_aligned: result.a_aligned,
      b_aligned: result.b_aligned,
      a_start: result.a_start,
      b_start: result.b_start,
      a_end: result.a_end,
      b_end: result.b_end,
      score: result.score,
      identity_percent: result.identity_percent,
      aligned_columns: result.aligned_columns,
      differences,
    };
  },
});

// ── v15: multiple sequence alignment and conservation analysis ──────────────

/**
 * Collect the sequence list for the MSA tools from either the inline
 * `sequences` array or a workspace FASTA file — exactly one must be given.
 */
async function msaEntries(ctx, exec, args, toolName) {
  const hasSequences = args.sequences !== undefined;
  const hasPath = args.fasta_path !== undefined && args.fasta_path !== '';
  if (hasSequences === hasPath) throw new MolbioInputError(`${toolName}: provide exactly one of "sequences" (array) or "fasta_path"`);
  if (hasSequences) {
    if (args.sequences.length < 2) throw new MolbioInputError(`${toolName} needs at least 2 sequences (got ${args.sequences.length})`);
    return args.sequences.map((raw, k) => ({ id: `seq${k + 1}`, sequence: normalizeMsaSequence(raw, `sequences[${k}]`) }));
  }
  const bytes = await readFileBytes(ctx, exec, args.fasta_path);
  const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
  const parsed = parseFasta(text);
  if (parsed.length < 2) throw new MolbioInputError(`${toolName}: the FASTA file must contain at least 2 sequences (got ${parsed.length})`);
  return parsed.map((entry) => ({ id: entry.id, sequence: normalizeMsaSequence(entry.sequence, `FASTA entry ${JSON.stringify(entry.id)}`) }));
}

function showMsaSlice(sequence) {
  return sequence.length > 120 ? sequence.slice(0, 60) + ` …[${sequence.length - 120} bp]… ` + sequence.slice(-60) : sequence;
}

/**
 * Resolve an alignment for the post-processing tool: pre-aligned `alignment` rows
 * or unaligned `sequences` / `fasta_path` that are aligned first (exactly one
 * source). The `alignment` branch shares `normalizeAlignedRow` with
 * `molbio_msa_align` and `molbio_conservation`, so all three agree on what a row
 * may contain and on U→T.
 */
const MAX_PREALIGNED_SEQUENCES = 500;
const MAX_PREALIGNED_CELLS = 20_000_000;

/** Guard pre-aligned inputs: pairwise work is O(n^2 * columns). */
function assertPrealignedLimits(rows, toolName) {
  if (rows.length > MAX_PREALIGNED_SEQUENCES) {
    throw new MolbioInputError(`${toolName}: at most ${MAX_PREALIGNED_SEQUENCES} pre-aligned sequences (got ${rows.length}); shorten the alignment or start from unaligned sequences (max 50).`);
  }
  const cells = rows.length * (rows[0]?.length ?? 0);
  if (cells > MAX_PREALIGNED_CELLS) {
    throw new MolbioInputError(`${toolName}: the pre-aligned input has ${cells} cells (limit ${MAX_PREALIGNED_CELLS}); split it into smaller alignments.`);
  }
}

async function alignmentRowsFor(ctx, exec, args, toolName) {
  const hasAlignment = args.alignment !== undefined;
  const hasSequences = args.sequences !== undefined;
  const hasPath = args.fasta_path !== undefined && args.fasta_path !== '';
  if ((hasAlignment ? 1 : 0) + (hasSequences ? 1 : 0) + (hasPath ? 1 : 0) !== 1) {
    throw new MolbioInputError(`${toolName}: provide exactly one of "alignment", "sequences", or "fasta_path"`);
  }
  if (hasAlignment) {
    const rows = args.alignment.map((raw, k) => normalizeAlignedRow(raw, `alignment[${k}]`));
    assertPrealignedLimits(rows, toolName);
    return { rows, source: 'alignment' };
  }
  const entries = await msaEntries(ctx, exec, args, toolName);
  return { rows: progressiveAlign(entries).alignment.map((row) => row.sequence), source: 'msa' };
}

const msaAlignTool = (ctx) => define({
  safe: (args) => args.save_path === undefined || args.save_path === '',
  name: 'molbio_msa_align',
  description: 'Progressive multiple sequence alignment of 2-50 IUPAC DNA sequences (up to 3000 bases each, 30000 bases total). Pairwise/profile global alignment uses affine gaps with free terminal gaps (match +4 / mismatch -4 / gap open -6 / extend -2); the merge order comes from a UPGMA tree over 5-mer distances and profiles are aligned with sum-of-pairs scoring ("once a gap, always a gap"). FREE END GAPS NEVER DROP A RESIDUE: when the best-scoring path stops before the end of a sequence, the residues past that point are emitted as overhang columns, so every output row ungapped equals its input sequence (shorter sequences simply show trailing gaps). Returns the aligned sequences in input order plus pairwise identity statistics. Provide either `sequences` (array of strings) or `fasta_path` (workspace FASTA); pass `save_path` to also write the aligned FASTA into the workspace. Deterministic heuristic — a working alignment for comparison, not phylogenetic ground truth.',
  parameters: {
    type: 'object',
    properties: {
      sequences: { type: 'array', items: { type: 'string' }, description: 'IUPAC DNA sequences to align (2-50; U treated as T).' },
      fasta_path: { type: 'string', description: 'Path to a workspace FASTA file with the sequences (alternative to sequences).' },
      save_path: { type: 'string', description: 'Optional FASTA output path for the aligned sequences.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['method', 'sequence_count', 'aligned_columns', 'ids', 'alignment', 'pairwise_identity_percent', 'score', 'saved_to'],
    properties: {
      method: { type: 'string' },
      sequence_count: { type: 'integer' },
      aligned_columns: { type: 'integer' },
      ids: { type: 'array', items: { type: 'string' } },
      alignment: { type: 'array', items: { type: 'string' } },
      pairwise_identity_percent: {
        type: 'object',
        additionalProperties: false,
        required: ['mean', 'min', 'max'],
        properties: {
          mean: { type: 'number' },
          min: { type: 'number' },
          max: { type: 'number' },
        },
      },
      score: { type: 'integer' },
      saved_to: { type: 'string' },
    },
  },
  render(value) {
    const lines = [
      `progressive multiple sequence alignment: ${value.sequence_count} sequences, ${value.aligned_columns} columns; pairwise identity mean ${value.pairwise_identity_percent.mean}% (min ${value.pairwise_identity_percent.min}%, max ${value.pairwise_identity_percent.max}%); score ${value.score}`,
    ];
    const count = Math.min(20, value.ids.length);
    const width = Math.max(...value.ids.slice(0, count).map((id) => id.length));
    for (let k = 0; k < count; k++) lines.push(`  ${value.ids[k].padEnd(width)} ${showMsaSlice(value.alignment[k])}`);
    if (value.ids.length > count) lines.push(`  … ${value.ids.length - count} more sequence(s) …`);
    if (value.saved_to !== '') lines.push(`aligned FASTA saved to ${value.saved_to}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const entries = await msaEntries(ctx, exec, args, 'molbio_msa_align');
    const result = progressiveAlign(entries);
    const alignment = result.alignment.map((row) => row.sequence);
    let savedTo = '';
    if (args.save_path !== undefined && args.save_path !== '') {
      const fs = fsService(ctx);
      const policy = resolveSandboxPolicy(ctx, exec);
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, toFasta(result.alignment.map((row) => ({ id: row.id, description: '', sequence: row.sequence }))), policy);
      savedTo = file;
    }
    return {
      method: 'progressive MSA: UPGMA guide tree over 5-mer distances, affine-gap Needleman-Wunsch profile alignment (match +4/mismatch -4/gap open -6/extend -2, free terminal gaps)',
      sequence_count: alignment.length,
      aligned_columns: result.columns,
      ids: result.alignment.map((row) => row.id),
      alignment,
      pairwise_identity_percent: pairwiseIdentities(alignment),
      score: result.score,
      saved_to: savedTo,
    };
  },
});

const conservationTool = (ctx) => define({
  safe: true,
  name: 'molbio_conservation',
  description: 'Conservation analysis of a set of IUPAC DNA sequences: consensus sequence, per-column identity (fraction of residues matching the top residue), entropy-based conservation score, conserved/variable columns, and pairwise identity statistics. Provide exactly one of `alignment` (pre-aligned equal-length rows), `sequences` (unaligned) or `fasta_path`. `threshold` (default 0.8) is the column identity at or above which a column counts as conserved; columns below it are listed in variable_positions (capped at 200, see variable_positions_truncated). All-gap columns count as conserved; per_column details are returned for alignments up to 300 columns. Deterministic; all scores are heuristic estimates. Each sequence is capped at 3000 bases; for a two-sequence comparison above that, use molbio_align instead.',
  parameters: {
    type: 'object',
    properties: {
      alignment: { type: 'array', items: { type: 'string' }, description: 'Pre-aligned sequences of equal length ("-" for gaps).' },
      sequences: { type: 'array', items: { type: 'string' }, description: 'Unaligned IUPAC DNA sequences (2-50; U treated as T).' },
      fasta_path: { type: 'string', description: 'Workspace FASTA file with unaligned sequences.' },
      threshold: { type: 'number', description: 'Conserved-column identity threshold in (0, 1]; default 0.8.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['source', 'sequence_count', 'aligned_columns', 'consensus', 'identity_percent', 'conserved_columns', 'conserved_percent', 'variable_positions', 'variable_positions_truncated', 'pairwise_identity_percent'],
    properties: {
      source: { type: 'string', enum: ['msa', 'alignment'] },
      sequence_count: { type: 'integer' },
      aligned_columns: { type: 'integer' },
      consensus: { type: 'string' },
      identity_percent: { type: 'number' },
      conserved_columns: { type: 'integer' },
      conserved_percent: { type: 'number' },
      variable_positions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['column', 'consensus', 'identity'],
          properties: {
            column: { type: 'integer' },
            consensus: { type: 'string' },
            identity: { type: 'number' },
          },
        },
      },
      variable_positions_truncated: { type: 'boolean' },
      per_column: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['column', 'consensus', 'identity', 'conservation'],
          properties: {
            column: { type: 'integer' },
            consensus: { type: 'string' },
            identity: { type: 'number' },
            conservation: { type: 'number' },
          },
        },
      },
      pairwise_identity_percent: {
        type: 'object',
        additionalProperties: false,
        required: ['mean', 'min', 'max'],
        properties: {
          mean: { type: 'number' },
          min: { type: 'number' },
          max: { type: 'number' },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `conservation over ${value.sequence_count} sequences × ${value.aligned_columns} columns (source: ${value.source}): column identity ${value.identity_percent}%, ${value.conserved_columns} conserved column(s) (${value.conserved_percent}%), pairwise identity mean ${value.pairwise_identity_percent.mean}%`,
      `consensus ${showMsaSlice(value.consensus)}`,
    ];
    if (value.variable_positions.length > 0) {
      lines.push(`${value.variable_positions.length} variable position(s)${value.variable_positions_truncated ? ' (list truncated at 200)' : ''}:`);
      for (const v of value.variable_positions.slice(0, 20)) lines.push(`  column ${v.column}: consensus ${v.consensus}, identity ${v.identity}`);
    } else {
      lines.push('no variable positions at this threshold');
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const hasAlignment = args.alignment !== undefined;
    const hasSequences = args.sequences !== undefined;
    const hasPath = args.fasta_path !== undefined && args.fasta_path !== '';
    if ((hasAlignment ? 1 : 0) + (hasSequences ? 1 : 0) + (hasPath ? 1 : 0) !== 1) {
      throw new MolbioInputError('molbio_conservation: provide exactly one of "alignment", "sequences", or "fasta_path"');
    }
    const threshold = args.threshold ?? 0.8;
    let rows;
    let source;
    if (hasAlignment) {
      rows = args.alignment.map((raw, k) => normalizeAlignedRow(raw, `alignment[${k}]`));
      assertPrealignedLimits(rows, 'molbio_conservation');
      source = 'alignment';
    } else {
      const entries = await msaEntries(ctx, exec, args, 'molbio_conservation');
      try {
        rows = progressiveAlign(entries).alignment.map((row) => row.sequence);
      } catch (error) {
        if (error instanceof MolbioInputError && /3000/.test(error.message)) {
          throw new MolbioInputError(`${error.message} — for a TWO-sequence comparison above that limit use molbio_align (pairwise, up to 50M matrix cells).`);
        }
        throw error;
      }
      source = 'msa';
    }
    return { source, ...conservationAnalysis(rows, threshold) };
  },
});

const alignmentPostprocessTool = (ctx) => define({
  name: 'molbio_alignment_postprocess',
  description: 'Post-process an alignment: IUPAC consensus, gap-ratio column trimming, a pairwise identity matrix, and per-column coverage. One of `alignment` (pre-aligned rows), `sequences` (unaligned) or `fasta_path` (same inputs as molbio_conservation). '
    + '`consensus_mode` picks which consensus is reported, and they are genuinely different answers: "plurality" (default) gives the top residue when it reaches `consensus_threshold` (default 0.5) and otherwise the IUPAC code for everything observed; "union" always gives that IUPAC code; "strict" gives the top residue above the threshold and N otherwise, so a mixed position never masquerades as a base. '
    + '`max_gap_fraction` (default 0.5) marks columns to trim and reports the column numbers BEFORE trimming (original 1-based coordinates, so they stay comparable with the input); the trimmed alignment itself is not returned — only which columns would go and how many remain. '
    + '`coverage_threshold` (default 0.8, a non-gap fraction) lists poorly covered columns; `mean_coverage` and `fully_covered_columns` summarise the same numbers. '
    + 'NOTE ON THE IDENTITY MATRIX: its denominator is the columns where at least one of the two rows has a residue (double-gap columns excluded), which is NOT the convention molbio_conservation uses for its pairwise_identity_percent (that one divides by all columns). Both are documented and internally consistent; do not compare the two numbers directly. '
    + 'Heuristic reporting for working comparisons; deterministic. The four outputs come back together; a second call is only for a different alignment.',
  parameters: {
    type: 'object',
    properties: {
      alignment: { type: 'array', items: { type: 'string' }, description: 'Pre-aligned sequences of equal length ("-" for gaps).' },
      sequences: { type: 'array', items: { type: 'string' }, description: 'Unaligned IUPAC DNA sequences (2-50; U treated as T).' },
      fasta_path: { type: 'string', description: 'Workspace FASTA file with unaligned sequences.' },
      consensus_mode: { type: 'string', enum: [...CONSENSUS_MODES], description: `Consensus definition: ${CONSENSUS_MODES.join(', ')} (default plurality).` },
      consensus_threshold: { type: 'number', description: 'Residue fraction at or above which the top residue is reported as the consensus, in (0, 1]; default 0.5. Used by plurality and strict.' },
      max_gap_fraction: { type: 'number', description: 'Columns whose gap fraction exceeds this are reported as trimmed, in [0, 1]; default 0.5.' },
      coverage_threshold: { type: 'number', description: 'Columns whose non-gap fraction is below this are reported as low coverage, in [0, 1]; default 0.8.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'source', 'sequence_count', 'aligned_columns', 'consensus_mode', 'consensus_threshold',
      'consensus', 'conserved_columns', 'mean_column_identity',
      'gap_fraction_threshold', 'columns_before_trim', 'columns_after_trim', 'trimmed_columns', 'trimmed_columns_truncated',
      'coverage_threshold', 'mean_coverage', 'min_coverage', 'fully_covered_columns',
      'low_coverage_columns', 'low_coverage_columns_truncated',
      'per_column', 'per_column_truncated',
      'identity_matrix_included', 'identity_matrix', 'pairwise_identity_percent',
    ],
    properties: {
      source: { type: 'string', enum: ['msa', 'alignment'] },
      sequence_count: { type: 'integer' },
      aligned_columns: { type: 'integer' },
      consensus_mode: { type: 'string', enum: [...CONSENSUS_MODES] },
      consensus_threshold: { type: 'number' },
      consensus: { type: 'string' },
      conserved_columns: { type: 'integer' },
      mean_column_identity: { type: 'number' },
      gap_fraction_threshold: { type: 'number' },
      columns_before_trim: { type: 'integer' },
      columns_after_trim: { type: 'integer' },
      trimmed_columns: { type: 'array', items: { type: 'integer' } },
      trimmed_columns_truncated: { type: 'boolean' },
      coverage_threshold: { type: 'number' },
      mean_coverage: { type: 'number' },
      min_coverage: { type: 'number' },
      fully_covered_columns: { type: 'integer' },
      low_coverage_columns: { type: 'array', items: { type: 'integer' } },
      low_coverage_columns_truncated: { type: 'boolean' },
      per_column: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['column', 'coverage', 'residues'],
          properties: {
            column: { type: 'integer' },
            coverage: { type: 'number' },
            residues: { type: 'integer' },
          },
        },
      },
      per_column_truncated: { type: 'boolean' },
      identity_matrix_included: { type: 'boolean' },
      identity_matrix: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
      pairwise_identity_percent: {
        type: 'object',
        additionalProperties: false,
        required: ['mean', 'min', 'max'],
        properties: {
          mean: { type: 'number' },
          min: { type: 'number' },
          max: { type: 'number' },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `${value.sequence_count} sequences x ${value.aligned_columns} columns (source: ${value.source}); consensus mode ${value.consensus_mode} at threshold ${value.consensus_threshold}`,
      `consensus ${showMsaSlice(value.consensus)}`,
    ];
    lines.push(`coverage: mean ${value.mean_coverage}, min ${value.min_coverage}, ${value.fully_covered_columns} fully covered column(s); ${value.low_coverage_columns.length} below ${value.coverage_threshold}${value.low_coverage_columns_truncated ? ' (list truncated)' : ''}`);
    if (value.low_coverage_columns.length > 0) {
      lines.push(`  low coverage: ${value.low_coverage_columns.slice(0, 20).join(', ')}${value.low_coverage_columns.length > 20 ? ', …' : ''}`);
    }
    lines.push(`trimming at gap fraction > ${value.gap_fraction_threshold}: ${value.trimmed_columns.length} column(s) would go, ${value.columns_after_trim} of ${value.columns_before_trim} remain${value.trimmed_columns_truncated ? ' (list truncated)' : ''}`);
    if (value.trimmed_columns.length > 0) {
      lines.push(`  trimmed columns (original 1-based): ${value.trimmed_columns.slice(0, 20).join(', ')}${value.trimmed_columns.length > 20 ? ', …' : ''}`);
    }
    lines.push(`identity (double-gap columns excluded from the denominator — NOT the same convention as molbio_conservation): mean ${value.pairwise_identity_percent.mean}%, min ${value.pairwise_identity_percent.min}%, max ${value.pairwise_identity_percent.max}%`);
    if (value.identity_matrix_included) {
      lines.push(`identity matrix (${value.sequence_count}x${value.sequence_count}, percent):`);
      for (const [index, row] of value.identity_matrix.entries()) lines.push(`  ${String(index + 1).padStart(3)} ${row.join(' ')}`);
    } else {
      lines.push(`identity matrix omitted: more than ${ALIGN_POST_LIMITS.maxMatrixSequences} sequences (the summary above still covers every pair)`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { rows, source } = await alignmentRowsFor(ctx, exec, args, 'molbio_alignment_postprocess');
    return {
      source,
      ...alignmentPostprocess(rows, {
        consensusMode: args.consensus_mode ?? 'plurality',
        consensusThreshold: args.consensus_threshold ?? 0.5,
        maxGapFraction: args.max_gap_fraction ?? 0.5,
        coverageThreshold: args.coverage_threshold ?? 0.8,
      }),
    };
  },
});

// ── v16: sequence logo and CRISPR gRNA design ───────────────────────────────

/**
 * Resolve an alignment for the logo tool: either pre-aligned `alignment` rows
 * or unaligned `sequences` / `fasta_path` that are aligned first (exactly one
 * source). Returns per-column composition plus the metadata the SVG header
 * needs.
 */
async function logoComposition(ctx, exec, args) {
  const hasAlignment = args.alignment !== undefined;
  const hasSequences = args.sequences !== undefined;
  const hasPath = args.fasta_path !== undefined && args.fasta_path !== '';
  if ((hasAlignment ? 1 : 0) + (hasSequences ? 1 : 0) + (hasPath ? 1 : 0) !== 1) {
    throw new MolbioInputError('molbio_sequence_logo: provide exactly one of "alignment", "sequences", or "fasta_path"');
  }
  let rows;
  let source;
  if (hasAlignment) {
    rows = args.alignment.map((raw, k) => normalizeAlignedRow(raw, `alignment[${k}]`));
    assertPrealignedLimits(rows, 'molbio_sequence_logo');
    source = 'alignment';
  } else {
    const entries = await msaEntries(ctx, exec, args, 'molbio_sequence_logo');
    rows = progressiveAlign(entries).alignment.map((row) => row.sequence);
    source = 'msa';
  }
  return {
    rows,
    source,
    compositions: columnComposition(rows, { smallSample: args.small_sample !== false }),
  };
}

const sequenceLogoTool = (ctx) => define({
  // Writes an SVG (and may open it) — same rule as every other picture tool.
  // The default logo.svg path is shared by concurrent calls, so declaring this
  // safe let two parallel calls overwrite one file.
  safe: false,
  name: 'molbio_sequence_logo',
  description: 'Render a sequence logo (per-position base composition, letter height = information content in bits) as an SVG file in the session workspace, then open it with the OS default application. Accepts the same `alignment`, `sequences` or `fasta_path` inputs as molbio_conservation. Frequencies are computed over residues only (gaps excluded and reported per column); IUPAC ambiguity codes are expanded into their base sets. `small_sample` (default true) subtracts the conventional (K-1)/(2·ln2·n) entropy correction, which matters most for few sequences; `score_type: "frequency"` switches to a plain frequency plot (letters sum to 1, y axis 0-1) instead of bits (0-2). Heuristic visualisation of an alignment — it shows the data you give it, and says nothing about function on its own.',
  parameters: {
    type: 'object',
    properties: {
      alignment: { type: 'array', items: { type: 'string' }, description: 'Pre-aligned sequences of equal length ("-" for gaps).' },
      sequences: { type: 'array', items: { type: 'string' }, description: 'Unaligned IUPAC DNA sequences (2-50; aligned first).' },
      fasta_path: { type: 'string', description: 'Workspace FASTA file with unaligned sequences.' },
      title: { type: 'string', description: 'Title drawn at the top of the logo (default "Sequence logo").' },
      small_sample: { type: 'boolean', description: 'Apply the small-sample entropy correction (default true).' },
      score_type: { type: 'string', enum: ['bits', 'frequency'], description: 'Letter-height scale: information content in bits (default) or plain frequencies.' },
      output_path: { type: 'string', description: 'Optional SVG file path; default logo.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application after writing (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['svg_path', 'source', 'sequence_count', 'columns', 'small_sample', 'score_type', 'total_bits', 'mean_bits', 'most_conserved', 'gap_columns', 'auto_viewed'],
    properties: {
      svg_path: { type: 'string' },
      source: { type: 'string', enum: ['msa', 'alignment'] },
      sequence_count: { type: 'integer' },
      columns: { type: 'integer' },
      small_sample: { type: 'boolean' },
      score_type: { type: 'string', enum: ['bits', 'frequency'] },
      total_bits: { type: 'number' },
      mean_bits: { type: 'number' },
      most_conserved: { type: 'integer' },
      gap_columns: { type: 'integer' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    return [
      `sequence logo written to ${value.svg_path} (${value.sequence_count} sequences x ${value.columns} columns, ${value.score_type}${value.small_sample && value.score_type === 'bits' ? ', small-sample corrected' : ''}${value.auto_viewed ? ', opened in the default viewer' : ''})${imageNote(value)}`,
      `total information ${value.total_bits} bits (mean ${value.mean_bits} bits/column); most conserved column ${value.most_conserved}${value.gap_columns > 0 ? `; ${value.gap_columns} column(s) contain gaps (excluded from frequencies)` : ''}`,
    ].join('\n');
  },
  async execute(args, exec) {
    const { rows, source, compositions } = await logoComposition(ctx, exec, args);
    const svg = renderSequenceLogo(compositions, {
      title: args.title ?? 'Sequence logo',
      scoreType: args.score_type === 'frequency' ? 'frequency' : 'bits',
      sequenceCount: rows.length,
      smallSample: args.small_sample !== false,
    });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'logo.svg');
    rememberCardSvg(file, svg);
    const total = compositions.reduce((sum, column) => sum + column.bits, 0);
    const best = compositions.reduce((top, column) => (column.bits > top.bits ? column : top), compositions[0]);
    const round2 = (x) => Math.round(x * 100) / 100;
    return mergePictureOutputs({
      svg_path: file,
      source,
      sequence_count: rows.length,
      columns: compositions.length,
      small_sample: args.small_sample !== false,
      score_type: args.score_type === 'frequency' ? 'frequency' : 'bits',
      total_bits: round2(total),
      mean_bits: round2(total / compositions.length),
      most_conserved: best.column,
      gap_columns: compositions.filter((column) => column.gaps > 0).length,
      auto_viewed: viewed,
    }, attached);
  },
  // The transcript card draws the logo instead of asking the reader to open the
  // file. The meta is a projection: cheap, total, and bounded (the markup is
  // dropped when it exceeds CARD_SVG_MAX_BYTES).
  presentationMeta(args, value) {
    return figureCardMeta({
      figure: 'logo',
      summary: `Sequence logo · ${value.sequence_count} sequences × ${value.columns} columns · ${value.total_bits} bits (${value.score_type})`,
      svgPath: value.svg_path,
      extra: { title: args?.title ?? 'Sequence logo' },
    }, cardSvgFor(value.svg_path));
  },
});

/**
 * Resolve the gRNA design target: a raw `sequence` or a `sequence_path` file.
 * Guides are only searchable on unambiguous bases, so a plasmid with N/R/Y
 * runs is rejected with a pointer to the offending position instead of
 * silently skipping PAM sites.
 */
async function crisprTarget(ctx, exec, args) {
  const hasSequence = args.sequence !== undefined && args.sequence !== '';
  const hasPath = args.sequence_path !== undefined && args.sequence_path !== '';
  if (hasSequence === hasPath) {
    throw new MolbioInputError('molbio_grna_design: provide exactly one of "sequence" (raw) or "sequence_path" (a .dna/.gb/FASTA/text file)');
  }
  let sequence;
  let name;
  if (hasSequence) {
    sequence = normalizeSequence(args.sequence, 'sequence');
    name = 'sequence';
  } else {
    const vector = await resolveVector(ctx, exec, { vector_path: args.sequence_path }, 'vector_path');
    sequence = vector.sequence;
    name = vector.name;
  }
  if (sequence.length < 23) {
    throw new MolbioInputError(`the target is only ${sequence.length} bp; a 20 nt protospacer plus a 3 nt PAM needs at least 23 bp`);
  }
  if (sequence.length > CRISPR_LIMITS.maxSequenceLength) {
    throw new MolbioInputError(`the target is ${sequence.length} bp; the limit is ${CRISPR_LIMITS.maxSequenceLength} bp per call (the off-target index and the variant enumeration are both quadratic-ish in this length)`);
  }
  for (let i = 0; i < sequence.length; i++) {
    if (!DNA_BASES.has(sequence[i])) {
      throw new MolbioInputError(`the target contains the ambiguous base ${sequence[i]} at position ${i + 1}; gRNA design needs an unambiguous A/C/G/T target (extract the region or resolve the ambiguity first)`);
    }
  }
  return { sequence, name };
}

const GRNA_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['rank', 'sequence', 'pam', 'strand', 'start', 'end', 'gc_percent', 'tm_celsius', 'self_any', 'self_end', 'seed_self_any', 'hairpin_tm', 'longest_t_run', 'score'],
  properties: {
    rank: { type: 'integer' },
    sequence: { type: 'string' },
    rna_sequence: { type: 'string', description: 'The guide as an RNA oligonucleotide (U for T); reported for Cas13 only.' },
    pam: { type: 'string', description: 'PAM as read on the guide strand; empty for Cas13, which has a PFS preference rather than a PAM.' },
    pfs: { type: 'string', description: 'Observed protospacer-flanking site (RNA alphabet), e.g. "A" or "A/GAT"; Cas13 only.' },
    pfs_ok: { type: 'boolean', description: 'Whether the observed PFS matches the preferred pattern; a preference, not a hard requirement.' },
    strand: { type: 'string', enum: ['forward', 'reverse'] },
    start: { type: 'integer' },
    end: { type: 'integer' },
    gc_percent: { type: 'number' },
    // The harness schema subset has no type unions and forbids `enum`/`const`
    // beside `oneOf`, so "number or null" is a two-branch oneOf with a bare
    // null branch (a `{ type: 'null', const: null }` branch would be rejected).
    tm_celsius: {
      description: 'NN Tm in °C, or null when the model has no physical solution for this sequence.',
      oneOf: [
        { type: 'number' },
        { type: 'null' },
      ],
    },
    self_any: { type: 'number' },
    self_end: { type: 'number' },
    seed_self_any: { type: 'number' },
    hairpin_tm: {
      description: 'Most stable hairpin Tm in °C, or null when the guide has no hairpin.',
      oneOf: [
        { type: 'number' },
        { type: 'null' },
      ],
    },
    longest_t_run: { type: 'integer' },
    score: { type: 'number' },
    off_target_count: { type: 'integer' },
    pam_disrupted_sites: { type: 'integer' },
    notes: { type: 'array', items: { type: 'string' } },
    off_target_sites: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['strand', 'start', 'end', 'pam', 'pam_intact', 'mismatches', 'mismatch_positions'],
        properties: {
          strand: { type: 'string', enum: ['forward', 'reverse'] },
          start: { type: 'integer' },
          end: { type: 'integer' },
          pam: { type: 'string' },
          pam_intact: { type: 'boolean' },
          pfs: { type: 'string' },
          pfs_ok: { type: 'boolean' },
          mismatches: { type: 'integer' },
          mismatch_positions: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
  },
};

const grnaDesignTool = (ctx) => define({
  safe: (args) => (args.save_path === undefined || args.save_path === '') && (args.map_path === undefined || args.map_path === '') && (args.png_path === undefined || args.png_path === ''),
  name: 'molbio_grna_design',
  description: 'Design CRISPR guide RNAs and rank them. cas_family selects the geometry and the biology: spcas9 (3\' NGG PAM, 20 nt, 3\'-proximal seed), sacas9 (3\' NNGRRT, 21 nt), cas12a (5\' TTTV PAM, 23 nt crRNA, PAM-proximal 5\' seed), cas13a/cas13b/cas13d (RNA targets; Cas13a 3\' H PFS / 28 nt, Cas13b 5\' D + 3\' NAN PFS / 30 nt, Cas13d no PFS / 22 nt). It reports per guide: 1-based top-strand coordinates, strand, GC%, NN Tm (DNA families only; null for Cas13 because the guide is RNA), self-complementarity, family-specific seed self-complementarity, hairpin Tm, longest poly-T run, the observed PFS for Cas13, and a documented heuristic score. Hard filters (rejected guides are counted, not returned): GC bounds, poly-T, 3\' self-complementarity, G/C runs — tune with gc_min/gc_max/max_t_run/max_self_end. WITH check_off_target: true (default) it indexes the supplied sequence, searches each candidate within max_mismatches substitutions, checks the family PAM on the correct side (or no PAM for Cas13), and folds the hit count into the score. A Cas13 PFS is a preference, not a PAM: guides without it are penalised and flagged, and only filtered when require_pfs=true. Substitution off-targets only — no bulges/indels, and a whole-genome search means passing the genome as the target. Output is a ranked list, optionally a CSV (save_path) and a plasmid map (map_path). Every score is a heuristic ranking aid, not a validated efficiency or specificity prediction.',
  parameters: {
    type: 'object',
    properties: {
      sequence: { type: 'string', description: 'Target sequence (IUPAC; must resolve to A/C/G/T only). For Cas13, pass the sense (RNA-equivalent) strand unless you set target_strand.' },
      sequence_path: { type: 'string', description: 'Target file (.dna/.gb/FASTA/text), alternative to sequence.' },
      cas_family: { type: 'string', enum: CAS_FAMILY_NAMES, description: 'Cas family: spcas9 (default), sacas9, cas12a, cas13a, cas13b, cas13d. Selects PAM/PFS side, guide length and seed definition.' },
      pam: { type: 'string', description: 'PAM pattern override. Defaults per cas_family: NGG (SpCas9), NNGRRT (SaCas9), TTTV (Cas12a, 5\' of the protospacer). Cas13 has no PAM; leave unset and use require_pfs.' },
      guide_length: { type: 'integer', description: 'Protospacer length in nt. Defaults per family: 20 (SpCas9), 21 (SaCas9), 23 (Cas12a), 28/30/22 (Cas13a/b/d).' },
      target_strand: { type: 'string', enum: ['both', 'forward', 'reverse'], description: 'Which strand to scan. Default both for DNA-targeting families; forward for Cas13 (the sense transcript).' },
      require_pfs: { type: 'boolean', description: 'Cas13 only: reject guides without the preferred PFS (default false — the PFS is a preference and is penalised/reported instead).' },
      max_guides: { type: 'integer', description: 'Maximum number of guides returned (default 20).' },
      region_start: { type: 'integer', description: '1-based start of the region to target (default: whole sequence).' },
      region_end: { type: 'integer', description: '1-based inclusive end of the region to target.' },
      gc_min: { type: 'number', description: 'Minimum GC percent (default 40).' },
      gc_max: { type: 'number', description: 'Maximum GC percent (default 70).' },
      tm_min: { type: 'number', description: 'Preferred minimum Tm in °C (default 50).' },
      tm_max: { type: 'number', description: 'Preferred maximum Tm in °C (default 70).' },
      max_t_run: { type: 'integer', description: 'Maximum consecutive T allowed (default 4; longer runs terminate U6 transcription).' },
      max_self_end: { type: 'number', description: 'Maximum accepted 3\' self-complementarity score (default 3).' },
      max_hairpin_tm: { type: 'number', description: 'Hairpin Tm threshold in °C (default 47).' },
      check_off_target: { type: 'boolean', description: 'Search the target for off-target sites (default true).' },
      max_mismatches: { type: 'integer', description: 'Off-target mismatch tolerance, 0-4 (default 2).' },
      max_off_target_guides: { type: 'integer', description: 'How many top candidates get the off-target search (default 200).' },
      save_path: { type: 'string', description: 'Optional CSV path listing the guides for ordering.' },
      map_path: { type: 'string', description: 'Optional SVG path for a plasmid map with the guides drawn on it.' },
      map_title: { type: 'string', description: 'Map title; defaults to "<target name> gRNAs".' },
      circular: { type: 'boolean', description: 'Draw the map as circular (default true; pass false for a linear construct).' },
      auto_view: { type: 'boolean', description: 'Open the map automatically after writing (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['target_name', 'target_length', 'cas_family', 'cas_label', 'pam', 'pam_side', 'pfs', 'target', 'target_strand', 'require_pfs', 'guide_length', 'candidate_count', 'rejected_count', 'off_target_checked', 'off_target_scanned', 'max_mismatches', 'guides', 'guides_truncated', 'saved_to', 'map_path', 'auto_viewed'],
    properties: {
      target_name: { type: 'string' },
      target_length: { type: 'integer' },
      cas_family: { type: 'string', enum: CAS_FAMILY_NAMES },
      cas_label: { type: 'string' },
      pam: { type: 'string', description: 'PAM as read on the guide strand; empty for Cas13.' },
      pam_side: { type: 'string', enum: ['5prime', '3prime', 'none'] },
      pfs: { type: 'string', description: 'Preferred PFS description for Cas13; empty for DNA-targeting families.' },
      target: { type: 'string', enum: ['DNA', 'RNA'] },
      target_strand: { type: 'string', enum: ['both', 'forward', 'reverse'] },
      require_pfs: { type: 'boolean' },
      guide_length: { type: 'integer' },
      candidate_count: { type: 'integer' },
      rejected_count: { type: 'integer' },
      off_target_checked: { type: 'boolean' },
      off_target_scanned: { type: 'integer' },
      max_mismatches: { type: 'integer' },
      guides: { type: 'array', items: GRNA_SCHEMA },
      guides_truncated: { type: 'boolean' },
      saved_to: { type: 'string' },
      map_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const recognition = value.pam === '' ? 'no PAM (Cas13)' : `${value.pam} PAM (${value.pam_side === '5prime' ? "5'" : "3'"} of the protospacer)`;
    const lines = [
      `${value.candidate_count} candidate(s) for ${value.cas_label} [${recognition}] over ${value.target_name} (${value.target_length} bp; target ${value.target}, scanning ${value.target_strand}), ${value.rejected_count} filtered out; showing ${value.guides.length}${value.guides_truncated ? ' (more available — raise max_guides)' : ''}`,
    ];
    if (value.pfs !== '') lines.push(`PFS preference: ${value.pfs}; require_pfs=${value.require_pfs} (a PFS is a preference, not a PAM).`);
    for (const guide of value.guides) {
      const offTarget = guide.off_target_count === undefined ? '' : `, off-targets ${guide.off_target_count}`;
      const tm = guide.tm_celsius === null ? 'n/a (RNA guide)' : `${guide.tm_celsius} °C`;
      const pfs = guide.pfs === undefined ? '' : `, PFS ${guide.pfs}${guide.pfs_ok ? '' : ' (not preferred)'}`;
      const rna = guide.rna_sequence === undefined ? '' : ` [RNA ${guide.rna_sequence}]`;
      lines.push(`  ${guide.rank}. ${guide.sequence}${rna} ${guide.pam || '—'} (${guide.strand} ${guide.start}-${guide.end}) score ${guide.score} — GC ${guide.gc_percent}%, Tm ${tm}${pfs}${offTarget}`);
      for (const note of guide.notes ?? []) lines.push(`       note: ${note}`);
      for (const site of guide.off_target_sites ?? []) {
        const sitePam = site.pam === '' ? 'no PAM' : `${site.pam}${site.pam_intact ? '' : ' (PAM disrupted)'}`;
        const sitePfs = site.pfs === undefined ? '' : `, PFS ${site.pfs}${site.pfs_ok ? '' : ' (not preferred)'}`;
        lines.push(`       off-target: ${site.strand} ${site.start}-${site.end} ${sitePam}${sitePfs} — ${site.mismatches} mismatch(es) at guide position(s) ${site.mismatch_positions.join(', ') || 'none'}`);
      }
    }
    if (value.saved_to !== '') lines.push(`guide CSV saved to ${value.saved_to}`);
    if (value.map_path !== '') lines.push(`plasmid map with guides written to ${value.map_path}${value.auto_viewed ? ' (opened)' : ''}`);
    lines.push('Ranking is a heuristic: validate top candidates experimentally.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { sequence, name } = await crisprTarget(ctx, exec, args);
    const family = resolveCasFamily(args.cas_family ?? 'spcas9');
    if (family.pam === null && args.pam !== undefined) {
      throw new MolbioInputError(`${family.label} has no PAM; leave pam unset and use require_pfs (the PFS is a preference, not a PAM)`);
    }
    if (family.pfs === null && args.require_pfs === true) {
      throw new MolbioInputError(`${family.label} has no PFS to require; require_pfs only applies to Cas13a/Cas13b`);
    }
    validateGrnaOptions(args, family);
    const result = designGrnas(sequence, {
      casFamily: family.id,
      ...args.pam !== undefined ? { pam: args.pam } : {},
      ...args.guide_length !== undefined ? { guideLength: args.guide_length } : {},
      ...args.target_strand !== undefined ? { targetStrand: args.target_strand } : {},
      requirePfs: args.require_pfs === true,
      maxGuides: args.max_guides ?? 20,
      regionStart: args.region_start ?? 1,
      regionEnd: args.region_end ?? sequence.length,
      gcMin: args.gc_min ?? 40,
      gcMax: args.gc_max ?? 70,
      tmMin: args.tm_min ?? 50,
      tmMax: args.tm_max ?? 70,
      maxTRun: args.max_t_run ?? 4,
      maxSelfEnd: args.max_self_end ?? 3,
      maxHairpinTm: args.max_hairpin_tm ?? 47,
      checkOffTarget: args.check_off_target !== false,
      maxMismatches: args.max_mismatches ?? 2,
      maxOffTargetGuides: args.max_off_target_guides ?? CRISPR_LIMITS.maxOffTargetGuides,
    });
    // `max_guides` truncates the RETURNED list; candidate_count already tells
    // the caller how many existed, so guides_truncated is the explicit signal.
    const guides = result.guides.map((guide, index) => ({
      rank: index + 1,
      sequence: guide.sequence,
      ...guide.rna_sequence !== undefined ? { rna_sequence: guide.rna_sequence } : {},
      pam: guide.pam,
      ...guide.pfs !== undefined ? { pfs: guide.pfs, pfs_ok: guide.pfs_ok } : {},
      strand: guide.strand,
      start: guide.start,
      end: guide.end,
      gc_percent: guide.gc_percent,
      tm_celsius: guide.tm_celsius,
      self_any: guide.self_any,
      self_end: guide.self_end,
      seed_self_any: guide.seed_self_any,
      hairpin_tm: guide.hairpin_tm,
      longest_t_run: guide.longest_t_run,
      score: guide.score,
      ...guide.off_target_count !== undefined ? { off_target_count: guide.off_target_count } : {},
      ...guide.pam_disrupted_sites !== undefined ? { pam_disrupted_sites: guide.pam_disrupted_sites } : {},
      notes: guide.notes,
      ...guide.off_target_sites !== undefined ? { off_target_sites: guide.off_target_sites } : {},
    }));
    let savedTo = '';
    if (args.save_path !== undefined && args.save_path !== '') {
      const fs = fsService(ctx);
      const policy = resolveSandboxPolicy(ctx, exec);
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, guideCsv(guides, result.cas_family), policy);
      savedTo = file;
    }
    let mapPath = '';
    let viewed = false;
    let attached;
    const wantsMap = args.map_path !== undefined && args.map_path !== '';
    const wantsPng = typeof args.png_path === 'string' && args.png_path !== '';
    if (wantsMap || wantsPng) {
      const features = guides.map((guide) => ({
        label: `gRNA ${guide.rank} (${guide.strand === 'forward' ? '+' : '-'})`,
        start: guide.start,
        end: guide.end,
        strand: guide.strand === 'forward' ? 1 : -1,
        type: 'guide',
      }));
      const svg = renderPlasmidMap({
        name: args.map_title ?? `${name} gRNAs`,
        length: sequence.length,
        circular: args.circular !== false,
        features,
        enzymes: [],
      });
      if (wantsMap) {
        const written = await writeSvgFile(ctx, exec, { ...args, output_path: args.map_path }, svg, 'grna-map.svg');
        mapPath = written.file;
        viewed = written.viewed;
        attached = written.attached;
        rememberCardSvg(written.file, svg);
      } else {
        attached = await withPictureOutputs(ctx, exec, args, svg, 'grna-map');
      }
    }
    return mergePictureOutputs({
      target_name: name,
      target_length: sequence.length,
      cas_family: result.cas_family,
      cas_label: result.cas_label,
      pam: result.pam,
      pam_side: result.pam_side,
      pfs: result.pfs,
      target: result.target,
      target_strand: result.target_strand,
      require_pfs: result.require_pfs,
      guide_length: result.guide_length,
      candidate_count: result.candidate_count,
      rejected_count: result.rejected_count,
      off_target_checked: args.check_off_target !== false,
      off_target_scanned: result.off_target_scanned,
      max_mismatches: args.max_mismatches ?? 2,
      guides,
      guides_truncated: result.guides.length < result.accepted_count,
      saved_to: savedTo,
      map_path: mapPath,
      auto_viewed: viewed,
    }, attached);
  },
  // The transcript card shows the ranked guides (top five) and, when the caller
  // asked for map_path, the map itself. The summary is built here so the card
  // stays a pure function of this projection.
  presentationMeta(_args, value) {
    const guides = value.guides.slice(0, 5).map((guide) => ({
      rank: guide.rank,
      sequence: guide.sequence,
      pam: guide.pam,
      strand: guide.strand,
      start: guide.start,
      end: guide.end,
      score: guide.score,
      off_target_count: guide.off_target_count ?? 0,
    }));
    const recognition = value.pam === '' ? 'no PAM (Cas13)' : value.pam + ' PAM';
    return figureCardMeta({
      figure: 'grna',
      summary: `${value.cas_label} · ${value.guides.length} of ${value.candidate_count} guide(s) · ${recognition} · ${value.target_name} (${value.target_length} bp)`,
      svgPath: value.map_path,
      extra: {
        guides,
        guide_count: value.guides.length,
        candidate_count: value.candidate_count,
        csv_path: value.saved_to,
        map_path: value.map_path,
        cas_family: value.cas_family,
        pam: value.pam,
      },
    }, value.map_path === '' ? '' : cardSvgFor(value.map_path));
  },
});

/** CSV of the returned guides, for pasting into an ordering sheet. */
function guideCsv(guides, casFamily) {
  const header = 'rank,cas_family,sequence,rna_sequence,pam,pfs,pfs_ok,strand,start,end,gc_percent,tm_celsius,self_any,self_end,longest_t_run,off_target_count,score';
  const rows = guides.map((guide) => [
    guide.rank,
    casFamily,
    guide.sequence,
    guide.rna_sequence ?? '',
    guide.pam,
    guide.pfs ?? '',
    guide.pfs_ok === undefined ? '' : guide.pfs_ok,
    guide.strand,
    guide.start,
    guide.end,
    guide.gc_percent,
    guide.tm_celsius === null ? '' : guide.tm_celsius,
    guide.self_any,
    guide.self_end,
    guide.longest_t_run,
    guide.off_target_count ?? '',
    guide.score,
  ].join(','));
  return `${[header, ...rows].join('\n')}\n`;
}

/** Range checks for the gRNA options (the schema only checks types/enums). */
function validateGrnaOptions(args) {
  const integer = (value, min, max, label) => {
    if (value === undefined) return;
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new MolbioInputError(`${label} must be an integer between ${min} and ${max} (got ${value})`);
    }
  };
  integer(args.guide_length, 15, 30, 'guide_length');
  integer(args.max_guides, 1, 200, 'max_guides');
  integer(args.max_t_run, 1, 10, 'max_t_run');
  integer(args.max_mismatches, 0, CRISPR_LIMITS.maxMismatches, 'max_mismatches');
  integer(args.max_off_target_guides, 0, CRISPR_LIMITS.maxOffTargetGuides, 'max_off_target_guides');
  integer(args.region_start, 1, 1_000_000_000, 'region_start');
  integer(args.region_end, 1, 1_000_000_000, 'region_end');
  const range = (value, min, max, label) => {
    if (value === undefined) return;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new MolbioInputError(`${label} must be a number between ${min} and ${max} (got ${value})`);
    }
  };
  range(args.gc_min, 0, 100, 'gc_min');
  range(args.gc_max, 0, 100, 'gc_max');
  range(args.tm_min, 0, 120, 'tm_min');
  range(args.tm_max, 0, 120, 'tm_max');
  range(args.max_self_end, 0, 40, 'max_self_end');
  range(args.max_hairpin_tm, 0, 120, 'max_hairpin_tm');
  if (args.gc_min !== undefined && args.gc_max !== undefined && args.gc_min > args.gc_max) {
    throw new MolbioInputError(`gc_min (${args.gc_min}) must not exceed gc_max (${args.gc_max})`);
  }
}

const fastaFastqTool = (ctx) => define({
  // convert always writes; extract writes only when output_path is given, so
  // stats/qc (and extract without a path) are the pure cases.
  safe: (args) => !(args.action === 'convert'
    || (args.action === 'extract' && args.output_path !== undefined && args.output_path !== '')),
  name: 'molbio_fasta_fastq',
  description: 'Work with FASTA/FASTQ files in the workspace. action=stats: per-entry and overall statistics (length/GC). action=extract: pull entries by id (exact or substring) and optionally write them to a FASTA file. action=convert: FASTQ → FASTA (output_path required). action=qc: FASTQ quality statistics (mean/min/max Phred, low-quality fraction, per-position means). The result carries the per-file counts and quality numbers: quote them in the answer instead of only pointing at the files. When the request is a QC question, the read count and mean quality ARE the answer: a reply that only lists the written files is incomplete.',
  parameters: {
    type: 'object',
    required: ['path'],
    properties: {
      path: requiredString('Path to the .fasta/.fa/.fastq/.fq file.'),
      action: { type: 'string', enum: ['stats', 'extract', 'convert', 'qc'], description: 'What to do; default "stats".' },
      id: { type: 'string', description: 'Entry id (exact or substring) for action=extract.' },
      output_path: { type: 'string', description: 'FASTA output file for extract/convert.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['action', 'format', 'entries', 'stats', 'saved_to'],
    properties: {
      action: { type: 'string', enum: ['stats', 'extract', 'convert', 'qc'] },
      format: { type: 'string', enum: ['fasta', 'fastq'] },
      entries: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'length', 'gc_percent'],
          properties: {
            id: { type: 'string' },
            length: { type: 'integer' },
            gc_percent: { type: 'number' },
            sequence: { type: 'string' },
          },
        },
      },
      stats: {
        type: 'object',
        additionalProperties: false,
        required: ['entries', 'total_bases', 'min_length', 'max_length', 'mean_length', 'gc_percent'],
        properties: {
          entries: { type: 'integer' },
          total_bases: { type: 'integer' },
          min_length: { type: 'integer' },
          max_length: { type: 'integer' },
          mean_length: { type: 'number' },
          gc_percent: { type: 'number' },
          quality_mean: { type: 'number' },
          quality_min: { type: 'integer' },
          quality_max: { type: 'integer' },
          low_quality_fraction: { type: 'number' },
          quality_per_position_mean: { type: 'array', items: { type: 'number' } },
        },
      },
      saved_to: { type: 'string' },
    },
  },
  render(value) {
    const s = value.stats;
    const lines = [
      `${value.format} ${value.action}: ${s.entries} entries, ${s.total_bases} bases, lengths ${s.min_length}-${s.max_length} (mean ${s.mean_length}), GC ${s.gc_percent}%`,
    ];
    if (s.quality_mean !== undefined) lines.push(`quality: mean ${s.quality_mean}, min ${s.quality_min}, max ${s.quality_max}, low-quality (<20) fraction ${s.low_quality_fraction}`);
    if (value.action === 'extract') {
      for (const entry of value.entries) lines.push(`  ${entry.id} (${entry.length} bp, GC ${entry.gc_percent}%)${entry.sequence !== undefined ? ': ' + entry.sequence : ''}`);
    } else if (value.entries.length > 0 && value.entries.length <= 20) {
      for (const entry of value.entries) lines.push(`  ${entry.id} (${entry.length} bp, GC ${entry.gc_percent}%)`);
    }
    if (value.saved_to !== undefined && value.saved_to !== '') lines.push(`saved to ${value.saved_to}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const action = args.action ?? 'stats';
    const bytes = await readFileBytes(ctx, exec, args.path);
    const text = new TextDecoder().decode(bytes);
    const first = text.replace(/^\uFEFF/, '').trimStart();
    const isFasta = first.startsWith('>');
    const parsed = isFasta ? parseFasta(text) : parseFastq(text);
    const format = isFasta ? 'fasta' : 'fastq';
    if (action === 'qc' && format !== 'fastq') throw new MolbioInputError('action=qc needs a FASTQ file');
    let savedTo = '';
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    if (action === 'extract') {
      if (args.id === undefined || args.id === '') throw new MolbioInputError('action=extract needs an id');
      const exact = parsed.filter((entry) => entry.id === args.id);
      const matches = exact.length > 0 ? exact : parsed.filter((entry) => entry.id.includes(args.id));
      const outEntries = matches.map((entry) => ({
        id: entry.id,
        length: entry.sequence.length,
        gc_percent: gcPercentOf(entry.sequence),
        sequence: entry.sequence,
      }));
      if (args.output_path !== undefined && args.output_path !== '') {
        const file = workspaceFilePath(args.output_path, exec, policy?.workspaceRoot);
        await writeWorkspaceFile(fs, file, toFasta(matches), policy);
        savedTo = file;
      }
      return {
        action,
        format,
        entries: outEntries.slice(0, 100),
        stats: entryStats(parsed),
        saved_to: savedTo,
      };
    }
    if (action === 'convert') {
      if (args.output_path === undefined || args.output_path === '') throw new MolbioInputError('action=convert needs an output_path');
      const file = workspaceFilePath(args.output_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, toFasta(parsed), policy);
      return {
        action,
        format,
        entries: parsed.slice(0, 100).map((entry) => ({
          id: entry.id,
          length: entry.sequence.length,
          gc_percent: gcPercentOf(entry.sequence),
        })),
        stats: entryStats(parsed),
        saved_to: file,
      };
    }
    return {
      action,
      format,
      entries: parsed.slice(0, 100).map((entry) => ({
        id: entry.id,
        length: entry.sequence.length,
        gc_percent: gcPercentOf(entry.sequence),
      })),
      stats: entryStats(parsed, action === 'qc'),
      saved_to: '',
    };
  },
});

function gcPercentOf(sequence) {
  let gc = 0;
  let at = 0;
  for (const base of sequence) {
    if (base === 'G' || base === 'C') gc++;
    else if (base === 'A' || base === 'T') at++;
  }
  return gc + at === 0 ? 0 : Math.round((gc / (gc + at)) * 1000) / 10;
}

/** One error row; a bad file must not abort the batch. */
function batchErrorRow(path, format, error) {
  return {
    path,
    format: ['fasta', 'fastq', 'genbank', 'snapgene', 'text'].includes(format) ? format : 'unknown',
    topology: 'unknown',
    entries: 0,
    total_bases: 0,
    gc_percent: 0,
    n_percent: 0,
    feature_count: 0,
    enzyme_sites: [],
    error: error instanceof Error ? error.message : String(error),
  };
}

/** Resolve the files a batch call will read, without reading their contents. */
async function batchFileList(ctx, exec, args, policy, root) {
  const fs = fsService(ctx);
  const maxBytes = Math.round((args.max_file_mb ?? 50) * 1024 * 1024);
  const files = [];
  let truncated = false;
  let totalBytes = 0;
  if (Array.isArray(args.paths) && args.paths.length > 0) {
    // The directory walk enforces max_files; the explicit list must too, or the
    // documented 1-500 bound disappears for the easier input form. The total
    // byte budget applies here as well (it used to be enforced only by walk()).
    const maxFiles = Math.min(args.max_files ?? 50, BATCH_LIMITS.maxFiles);
    for (const supplied of args.paths.slice(0, maxFiles)) {
      const absolute = workspaceFilePath(supplied, exec, root);
      const label = relative(root, absolute).split(sep).join('/');
      try {
        const target = await fs.resolve(absolute);
        let size;
        try {
          const info = await fs.stat(target);
          if (info !== undefined && typeof info.size === 'number') size = info.size;
        } catch { /* unknown size; proceed without charging it */ }
        if (typeof size === 'number' && totalBytes + size > BATCH_LIMITS.maxTotalBytes) {
          truncated = true;
          break;
        }
        files.push(size === undefined ? { target, label } : { target, label, size });
        if (typeof size === 'number') totalBytes += size;
      } catch (error) {
        // A bad explicit path is one error ROW, not a failed batch: the same
        // contract the directory walk provides for files it cannot parse.
        files.push({ label, resolveError: error instanceof Error ? error.message : String(error) });
      }
    }
    return { fs, files, truncated: truncated || args.paths.length > files.length, maxBytes };
  }

  if (typeof fs.listDir !== 'function') {
    throw new MolbioInputError('this harness fs service has no listDir; pass an explicit paths array instead of a directory');
  }
  const directory = workspaceFilePath(args.directory ?? '.', exec, root);
  const directoryTarget = await fs.resolve(directory);
  const info = await fs.stat(directoryTarget);
  if (info === undefined || info.type !== 'directory') {
    throw new MolbioInputError('batch directory ' + JSON.stringify(args.directory ?? '.') + ' is not a directory');
  }
  const pattern = args.pattern ?? '*';
  const recursive = args.recursive === true;
  const maxFiles = Math.min(args.max_files ?? 50, BATCH_LIMITS.maxFiles);
  const walk = async (target, prefix, depth) => {
    if (files.length >= maxFiles) {
      truncated = true;
      return;
    }
    const entries = await fs.listDir(target);
    for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.')) continue;
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      const label = prefix === '' ? entry.name : prefix + '/' + entry.name;
      if (entry.type === 'directory') {
        if (recursive && depth < 8) await walk(entry.target, label, depth + 1);
        continue;
      }
      if (entry.type !== 'file') continue;
      const haystack = String(args.pattern ?? '').includes('/') ? label : entry.name;
      if (!globMatches(pattern, haystack)) continue;
      let size = entry.size;
      if (typeof size !== 'number') {
        try {
          const info = await fs.stat(entry.target);
          if (info !== undefined && typeof info.size === 'number') size = info.size;
        } catch { /* unknown size */ }
      }
      if (typeof size === 'number' && totalBytes + size > BATCH_LIMITS.maxTotalBytes) {
        truncated = true;
        return;
      }
      files.push(size === undefined ? { target: entry.target, label } : { target: entry.target, label, size });
      if (typeof size === 'number') totalBytes += size;
    }
  };
  const directoryLabel = relative(root, directory).split(sep).join('/');
  await walk(directoryTarget, directoryLabel === '.' ? '' : directoryLabel, 0);
  if (files.length >= maxFiles) truncated = true;
  return { fs, files, truncated, maxBytes };
}

const batchAnalyzeTool = (ctx) => define({
  safe: false,
  name: 'molbio_batch_analyze',
  description: 'Run the SAME summary analysis over many sequence files in a workspace directory (or an explicit paths array) and write one CSV/TSV table. It parses FASTA, FASTQ, GenBank and SnapGene .dna with the same parsers the single-file tools use, then reports per file: format, topology, entries, total bases, GC%, N%, feature count, mean length, and — when requested — ORF count/longest ORF and restriction-site counts for a named enzyme list. A file that cannot be parsed becomes an error ROW, not a failed batch, so one bad .dna cannot hide the other files. Use it for "check all 60 plasmids/reads" workflows; it does not replace the single-file tools when you need their detailed output. File reads and the table write go through ctx.fs under the session sandbox policy.',
  parameters: {
    type: 'object',
    properties: {
      paths: { type: 'array', items: { type: 'string' }, description: 'Explicit workspace-relative or absolute file paths; when given, directory/pattern are ignored.' },
      directory: { type: 'string', description: 'Directory to scan when paths is omitted (default ".").' },
      pattern: { type: 'string', description: 'Basename glob (*, ?) to select files (default "*"); include "/" to match the relative path.' },
      recursive: { type: 'boolean', description: 'Descend into subdirectories (default false, depth cap 8).' },
      max_files: { type: 'integer', description: 'Maximum files in one batch (1-500, default 50).' },
      max_file_mb: { type: 'number', description: 'Per-file size cap in MB (1-200, default 50).' },
      analysis: { type: 'string', enum: ['summary', 'orf', 'enzymes', 'all'], description: 'summary = length/GC/N/features; orf = summary + ORF counts; enzymes = summary + site counts (needs enzymes); all = both. Default summary.' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzyme names for analysis=enzymes/all (max 20).' },
      orf_min_aa: { type: 'integer', description: 'Minimum ORF length in amino acids for analysis=orf/all (default 30).' },
      codon_table: { type: 'string', enum: GENETIC_CODES, description: 'Genetic code for ORFs (default standard).' },
      circular: { type: 'boolean', description: 'Treat files without declared topology as circular for enzyme site counts (default false; GenBank/SnapGene topology always wins).' },
      format: { type: 'string', enum: ['csv', 'tsv'], description: 'Table delimiter (default csv).' },
      output_path: { type: 'string', description: 'Table path (default batch-report.csv, or batch-report.tsv for format=tsv).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['analysis', 'format', 'file_count', 'analyzed_count', 'error_count', 'truncated', 'columns', 'files', 'output_path', 'notes'],
    properties: {
      analysis: { type: 'string', enum: ['summary', 'orf', 'enzymes', 'all'] },
      format: { type: 'string', enum: ['csv', 'tsv'] },
      file_count: { type: 'integer' },
      analyzed_count: { type: 'integer' },
      error_count: { type: 'integer' },
      truncated: { type: 'boolean', description: 'True when the file or byte limit stopped the scan.' },
      columns: { type: 'array', items: { type: 'string' } },
      files: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['path', 'format', 'topology', 'entries', 'total_bases', 'gc_percent', 'n_percent', 'feature_count', 'enzyme_sites', 'error'],
          properties: {
            path: { type: 'string' },
            format: { type: 'string', enum: ['fasta', 'fastq', 'genbank', 'snapgene', 'text', 'unknown'] },
            topology: { type: 'string', enum: ['circular', 'linear', 'unknown'] },
            entries: { type: 'integer' },
            total_bases: { type: 'integer' },
            gc_percent: { type: 'number' },
            n_percent: { type: 'number' },
            feature_count: { type: 'integer' },
            mean_length: { type: 'number' },
            quality_mean: { type: 'number' },
            orf_count: { type: 'integer' },
            longest_orf_aa: { type: 'integer' },
            orf_skipped: { type: 'boolean' },
            enzyme_sites: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['name', 'sites'],
                properties: { name: { type: 'string' }, sites: { type: 'integer' } },
              },
            },
            error: { type: 'string' },
          },
        },
      },
      output_path: { type: 'string' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      'batch ' + value.analysis + ': ' + value.analyzed_count + '/' + value.file_count + ' file(s) analysed, ' + value.error_count + ' error(s)' + (value.truncated ? ' (file limit reached)' : ''),
      'table: ' + value.output_path + ' (' + value.columns.length + ' columns, ' + value.format + ')',
    ];
    for (const row of value.files.slice(0, 20)) {
      const parts = [row.total_bases + ' bp', 'GC ' + row.gc_percent + '%', 'N ' + row.n_percent + '%', row.feature_count + ' feature(s)'];
      if (row.orf_count !== undefined) parts.push(row.orf_count + ' ORF(s), longest ' + row.longest_orf_aa + ' aa');
      if (row.mean_length !== undefined) parts.push('mean ' + row.mean_length + ' bp');
      if (row.enzyme_sites.length > 0) parts.push(row.enzyme_sites.map((entry) => entry.name + ' ' + entry.sites).join(', '));
      lines.push('  ' + row.path + ' [' + row.format + ', ' + row.topology + ']: ' + parts.join(', ') + (row.error === '' ? '' : ' — ERROR: ' + row.error));
    }
    if (value.files.length > 20) lines.push('  ... ' + (value.files.length - 20) + ' more row(s) in ' + value.output_path);
    for (const note of value.notes) lines.push('note: ' + note);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const policy = resolveSandboxPolicy(ctx, exec);
    const root = policy?.workspaceRoot ?? exec?.agent?.session?.header?.cwd ?? process.cwd();
    const analysis = args.analysis ?? 'summary';
    const wantsOrf = analysis === 'orf' || analysis === 'all';
    const wantsEnzymes = analysis === 'enzymes' || analysis === 'all';
    const enzymes = wantsEnzymes ? (args.enzymes ?? []) : [];
    if (analysis === 'enzymes' && enzymes.length === 0) throw new MolbioInputError('analysis=enzymes needs a non-empty enzymes array');
    if (enzymes.length > BATCH_LIMITS.maxEnzymes) throw new MolbioInputError('enzymes has ' + enzymes.length + ' entries; the limit is ' + BATCH_LIMITS.maxEnzymes);
    for (const name of enzymes) {
      if (!ENZYME_NAMES.includes(name)) throw new MolbioInputError('unknown enzyme ' + JSON.stringify(name) + '; use molbio_enzyme_lookup to list names');
    }
    const maxFiles = args.max_files ?? 50;
    if (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > BATCH_LIMITS.maxFiles) throw new MolbioInputError('max_files must be an integer between 1 and ' + BATCH_LIMITS.maxFiles);
    const maxFileMb = args.max_file_mb ?? 50;
    if (typeof maxFileMb !== 'number' || !Number.isFinite(maxFileMb) || maxFileMb < 1 || maxFileMb > 200) throw new MolbioInputError('max_file_mb must be a number between 1 and 200');
    if (wantsOrf) {
      const orfMin = args.orf_min_aa ?? 30;
      if (!Number.isInteger(orfMin) || orfMin < 1 || orfMin > 100000) throw new MolbioInputError('orf_min_aa must be an integer between 1 and 100000');
    }
    const { fs, files, truncated, maxBytes } = await batchFileList(ctx, exec, args, policy, root);
    const rows = [];
    for (const file of files) {
      let format = detectBatchFormat(file.label, '');
      if (file.resolveError !== undefined) {
        rows.push(batchErrorRow(file.label, format, file.resolveError));
        continue;
      }
      try {
        const info = file.size === undefined ? await fs.stat(file.target) : { size: file.size };
        if (info?.size !== undefined && info.size > maxBytes) {
          rows.push(batchErrorRow(file.label, format, 'file is ' + info.size + ' bytes, above the ' + maxBytes + '-byte batch limit'));
          continue;
        }
        const text = format === 'snapgene' ? undefined : await fs.readText(file.target, exec?.signal);
        const bytes = format === 'snapgene' ? await fs.readBytes(file.target, exec?.signal, maxBytes) : undefined;
        // The content argument used to be '', so the documented extensionless
        // content detection never ran: a FASTA named .txt was an error row.
        if (format !== 'snapgene') format = detectBatchFormat(file.label, text);
        rows.push(analyzeSequenceFile({
          path: file.label,
          format,
          text,
          bytes,
          enzymes,
          orfMinAa: wantsOrf ? args.orf_min_aa ?? 30 : 0,
          circular: args.circular === true,
          codonTable: args.codon_table ?? 'standard',
        }));
      } catch (error) {
        rows.push(batchErrorRow(file.label, format, error));
      }
    }
    const columns = batchColumns({ orfs: wantsOrf, enzymes });
    const delimiter = args.format === 'tsv' ? '\t' : ',';
    const defaultName = args.format === 'tsv' ? 'batch-report.tsv' : 'batch-report.csv';
    const outputPath = workspaceFilePath(args.output_path ?? defaultName, exec, root);
    await writeWorkspaceFile(fs, outputPath, batchTable(rows, columns, delimiter), policy);
    const notes = [
      'A file that could not be parsed is an error row in the table; the other files were still analysed.',
      'Enzyme site counts use the file topology when GenBank/SnapGene declares one, otherwise the circular option.',
      wantsOrf ? 'ORFs use the selected genetic code and the standard ATG-start rule; a long ORF is not evidence of a real gene.' : 'ORF analysis was not requested.',
      'The table is the deliverable; use the single-file tools when their detailed output is needed.',
    ];
    return {
      analysis,
      format: args.format ?? 'csv',
      file_count: files.length,
      analyzed_count: rows.filter((row) => row.error === '').length,
      error_count: rows.filter((row) => row.error !== '').length,
      truncated,
      columns,
      files: rows,
      output_path: outputPath,
      notes,
    };
  },
});

const silentSiteTool = define({
  name: 'molbio_silent_site_mutagenesis',
  description: 'Add or remove a restriction site by changing CODONS ONLY to synonyms, so the protein sequence is unchanged. Give a coding sequence, the enzyme and action=remove|add: the tool enumerates synonymous codons for every codon overlapping the site, keeps the variants that destroy/create the site, and returns the exact base changes, the mutation texts (for molbio_mutagenesis_primers) and the mutated sequence. frame selects the reading frame (1-3); host ranks synonymous choices by that host\'s codon usage. Only enzymes with an unambiguous A/C/G/T recognition site are supported; a degenerate site (e.g. GGTNACC) is refused instead of guessed. A silent change is silent for the protein, not necessarily for mRNA structure, splicing or codon usage — review the note before ordering.',
  parameters: {
    type: 'object',
    required: ['sequence', 'enzyme'],
    properties: {
      sequence: requiredString('Coding sequence (IUPAC; must resolve to A/C/G/T only).'),
      enzyme: requiredString('Enzyme name from the catalogue, e.g. EcoRI, BamHI, HindIII.'),
      action: { type: 'string', enum: ['remove', 'add'], description: 'Remove an existing site or add a new one (default remove).' },
      frame: { type: 'integer', description: 'Reading frame of the coding sequence: 1, 2 or 3 (default 1).' },
      codon_table: { type: 'string', enum: GENETIC_CODES, description: 'Genetic code (default standard).' },
      host: { type: 'string', enum: CODON_HOSTS, description: 'Optional host for ranking synonymous codons by usage (e_coli/yeast/human).' },
      region_start: { type: 'integer', description: '1-based start of the region to search (default whole sequence).' },
      region_end: { type: 'integer', description: '1-based inclusive end of the region.' },
      max_solutions: { type: 'integer', description: 'Solutions returned (1-20, default 5).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['enzyme', 'site', 'display', 'action', 'frame', 'codon_table', 'host', 'sites_before', 'solutions', 'notes'],
    properties: {
      enzyme: { type: 'string' },
      site: { type: 'string', description: 'Recognition sequence without the cut mark.' },
      display: { type: 'string', description: 'Recognition sequence with the cut mark.' },
      action: { type: 'string', enum: ['remove', 'add'] },
      frame: { type: 'integer' },
      codon_table: { type: 'string', enum: GENETIC_CODES },
      host: { type: 'string' },
      sites_before: { type: 'integer', description: 'Physical recognition sites before the change (palindromic sites counted once).' },
      solutions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['site_start', 'site_end', 'strand', 'site', 'change_count', 'codon_usage_penalty', 'changes', 'mutation_texts', 'mutated_sequence', 'remaining_sites'],
          properties: {
            site_start: { type: 'integer' },
            site_end: { type: 'integer' },
            strand: { type: 'string', enum: ['forward', 'reverse'] },
            site: { type: 'string', description: 'Site sequence as it reads on the top strand (forward or reverse-complemented).' },
            change_count: { type: 'integer' },
            codon_usage_penalty: { type: 'number', description: 'Sum of host codon-preference ranks (lower is better; 0 without a host).' },
            changes: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['position', 'from', 'to', 'codon_index', 'codon_before', 'codon_after', 'amino_acid'],
                properties: {
                  position: { type: 'integer', description: '1-based position in the input sequence.' },
                  from: { type: 'string' },
                  to: { type: 'string' },
                  codon_index: { type: 'integer', description: '1-based codon number in the selected frame.' },
                  codon_before: { type: 'string' },
                  codon_after: { type: 'string' },
                  amino_acid: { type: 'string' },
                },
              },
            },
            mutation_texts: { type: 'array', items: { type: 'string' }, description: 'Forms like A123G, directly accepted by molbio_mutagenesis_primers.' },
            mutated_sequence: { type: 'string' },
            remaining_sites: { type: 'integer' },
          },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      value.enzyme + ' (' + value.display + ') ' + value.action + ': ' + value.sites_before + ' site(s) before; ' + value.solutions.length + ' silent solution(s), frame ' + value.frame + ', code ' + value.codon_table + (value.host === '' ? '' : ', host ' + value.host),
    ];
    for (const [index, solution] of value.solutions.entries()) {
      lines.push('#' + (index + 1) + ' site ' + solution.site_start + '-' + solution.site_end + ' (' + solution.strand + ', ' + solution.site + '), ' + solution.change_count + ' base change(s), remaining site(s) ' + solution.remaining_sites);
      for (const change of solution.changes) {
        lines.push('    ' + change.from + change.position + change.to + ': codon ' + change.codon_index + ' ' + change.codon_before + ' -> ' + change.codon_after + ' (' + change.amino_acid + ')');
      }
      lines.push('    mutation texts: ' + solution.mutation_texts.join(' ') + '  (feed to molbio_mutagenesis_primers)');
      lines.push('    mutated sequence: ' + solution.mutated_sequence);
    }
    for (const note of value.notes) lines.push('note: ' + note);
    return lines.join('\n');
  },
  execute(args) {
    return designSilentSite(args.sequence, {
      enzyme: args.enzyme,
      action: args.action ?? 'remove',
      frame: args.frame ?? 1,
      codonTable: args.codon_table ?? 'standard',
      host: args.host,
      regionStart: args.region_start,
      regionEnd: args.region_end,
      maxSolutions: args.max_solutions ?? 5,
    });
  },
});

const extractRegionTool = (ctx) => define({
  safe: (args) => args.output_path === undefined || args.output_path === '',
  name: 'molbio_extract_region',
  description: 'Extract a sub-sequence from a plasmid (a .dna/.gb file or a raw sequence) by coordinates and/or feature name — e.g. pull a CDS, a promoter, or the MCS for downstream cloning or design. Optionally return the reverse complement and save the region as FASTA.',
  parameters: {
    type: 'object',
    properties: {
      source_path: { type: 'string', description: 'Path to a .dna/.gb plasmid file (alternative to sequence).' },
      sequence: { type: 'string', description: 'Raw sequence (alternative to source_path).' },
      feature: { type: 'string', description: 'Feature label to extract (e.g. "AmpR", "MCS"); overrides start/end.' },
      start: { type: 'integer', description: '1-based start (used when feature is not given).' },
      end: { type: 'integer', description: '1-based inclusive end.' },
      complement: { type: 'boolean', description: 'Return the reverse complement (e.g. the coding strand of a reverse-strand feature).' },
      output_path: { type: 'string', description: 'Optional FASTA output file in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['source', 'start', 'end', 'length', 'sequence', 'complement', 'saved_to'],
    properties: {
      source: { type: 'string' },
      feature_label: { type: 'string' },
      start: { type: 'integer' },
      end: { type: 'integer' },
      length: { type: 'integer' },
      sequence: { type: 'string' },
      complement: { type: 'boolean' },
      saved_to: { type: 'string' },
    },
  },
  render(value) {
    const lines = [
      `extracted ${value.source}${value.feature_label !== undefined ? ' feature ' + JSON.stringify(value.feature_label) : ''} ${value.start}-${value.end} (${value.length} bp${value.complement ? ', reverse complement' : ''}):`,
      value.sequence,
    ];
    if (value.saved_to !== '') lines.push(`saved to ${value.saved_to}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args, 'source_path');
    let start;
    let end;
    let featureLabel;
    if (args.feature !== undefined && args.feature !== '') {
      const label = args.feature.toLowerCase();
      const matches = vector.features.filter((f) => f.label.toLowerCase().includes(label));
      if (matches.length === 0) throw new MolbioInputError(`no feature matches ${JSON.stringify(args.feature)}; available: ${vector.features.map((f) => f.label).join(', ') || '(none)'}`);
      const exact = matches.find((f) => f.label.toLowerCase() === label) ?? matches[0];
      start = exact.start;
      end = exact.end;
      featureLabel = exact.label;
    } else {
      if (args.start === undefined || args.end === undefined) throw new MolbioInputError('provide feature, or start and end');
      start = args.start;
      end = args.end;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > vector.sequence.length || start > end) {
      throw new MolbioInputError(`invalid span ${start}-${end} (source length ${vector.sequence.length})`);
    }
    let fragment = vector.sequence.slice(start - 1, end);
    if (args.complement === true) fragment = reverseComplement(fragment);
    let savedTo = '';
    if (args.output_path !== undefined && args.output_path !== '') {
      const fs = fsService(ctx);
      const policy = resolveSandboxPolicy(ctx, exec);
      const file = workspaceFilePath(args.output_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, `>${vector.name}_${start}-${end}\n${fragment}\n`, policy);
      savedTo = file;
    }
    return {
      source: vector.name,
      ...featureLabel !== undefined ? { feature_label: featureLabel } : {},
      start,
      end,
      length: fragment.length,
      sequence: fragment,
      complement: args.complement === true,
      saved_to: savedTo,
    };
  },
});

// ── v19: bench analysis (FASTQ QC, codon usage, phylogeny, PCR, GC/CpG) ─────
// ── v19: bench analysis (FASTQ QC, codon usage, phylogeny, PCR, GC/CpG) ─────

const PCR_SITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'mismatches', 'mismatch_positions'],
  properties: {
    start: { type: 'integer' },
    end: { type: 'integer' },
    mismatches: { type: 'integer' },
    mismatch_positions: { type: 'array', items: { type: 'integer' } },
  },
};

const PCR_AMPLICON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['size', 'forward_site', 'reverse_site', 'total_mismatches', 'wraps_origin', 'in_range', 'sequence'],
  properties: {
    size: { type: 'integer' },
    forward_site: PCR_SITE_SCHEMA,
    reverse_site: PCR_SITE_SCHEMA,
    total_mismatches: { type: 'integer' },
    wraps_origin: { type: 'boolean' },
    in_range: { type: 'boolean' },
    sequence: { type: 'string' },
  },
};

const PCR_PAIR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'forward', 'reverse', 'forward_sites', 'reverse_sites', 'amplicons', 'amplicon_count', 'truncated', 'out_of_range', 'on_target_count', 'off_target_count', 'verdict'],
  properties: {
    name: { type: 'string' },
    forward: { type: 'string' },
    reverse: { type: 'string' },
    forward_sites: { type: 'array', items: { type: 'object', additionalProperties: true } },
    reverse_sites: { type: 'array', items: { type: 'object', additionalProperties: true } },
    amplicons: { type: 'array', items: PCR_AMPLICON_SCHEMA },
    amplicon_count: { type: 'integer' },
    truncated: { type: 'boolean' },
    out_of_range: { type: 'integer' },
    on_target_count: { type: 'integer' },
    off_target_count: { type: 'integer' },
    verdict: { type: 'string', enum: ['specific', 'specific_with_mismatches', 'multiple_bands', 'no_product'] },
    // Optional: a pair with no product has nothing to point at (a JSON value
    // cannot be `undefined` at a required key).
    best_amplicon: PCR_AMPLICON_SCHEMA,
  },
};

const PCR_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['template_length', 'circular', 'pairs', 'screens', 'settings', 'verdicts', 'gel_path', 'auto_viewed'],
  properties: {
    template_length: { type: 'integer' },
    circular: { type: 'boolean' },
    pairs: { type: 'array', items: PCR_PAIR_SCHEMA },
    screens: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'products'],
        properties: {
          name: { type: 'string' },
          products: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['pair', 'amplicon_count', 'sizes', 'verdict'],
              properties: {
                pair: { type: 'string' },
                amplicon_count: { type: 'integer' },
                sizes: { type: 'array', items: { type: 'integer' } },
                verdict: { type: 'string' },
              },
            },
          },
        },
      },
    },
    settings: {
      type: 'object',
      additionalProperties: false,
      required: ['mismatches', 'three_prime_exact', 'min_size', 'max_size', 'circular'],
      properties: {
        mismatches: { type: 'integer' },
        three_prime_exact: { type: 'integer' },
        min_size: { type: 'integer' },
        max_size: { type: 'integer' },
        circular: { type: 'boolean' },
      },
    },
    verdicts: { type: 'array', items: { type: 'string' } },
    gel_path: { type: 'string' },
    auto_viewed: { type: 'boolean' },
  },
};

const PCR_PAIR_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['forward', 'reverse'],
  properties: {
    name: { type: 'string' },
    forward: { type: 'string' },
    reverse: { type: 'string' },
  },
};

const pcrSimulateTool = (ctx) => define({
  safe: false,
  name: 'molbio_pcr_simulate',
  description: 'In-silico PCR: every amplicon a primer pair produces on a template, both strands, with product sizes, coordinates and mismatch detail. Answers where else a pair amplifies and what band to expect. Pass ALL pairs in one `primer_pairs` call, one template per call — re-calling per pair only repeats the same scan. Mismatch tolerance (`max_mismatches`) and the exact-match requirement at the primer 3\' end (`three_prime_exact`, default 3 bases) are separate knobs: a middle mismatch still extends, a 3\' mismatch usually does not. Handles circular templates (products across the origin) and extra templates, and draws the expected gel. For a whole multiplex panel use molbio_multiplex_check instead of running this pair by pair. Matches the WHOLE primer, so a 5\' cloning or restriction tail cannot anneal — for tailed primers verify the binding part, or pass the bare binding sequence.',
  parameters: {
    type: 'object',
    properties: {
      template: { type: 'string', description: 'Template sequence (both strands are searched).' },
      path: { type: 'string', description: 'Workspace path to a FASTA/sequence file, instead of `template`.' },
      primer_pairs: { type: 'array', items: PCR_PAIR_IN_SCHEMA, description: 'Primer pairs, each {name?, forward, reverse} written 5\'->3\' as ordered.' },
      max_mismatches: { type: 'integer', description: 'Mismatches allowed per primer (default 0).' },
      three_prime_exact: { type: 'integer', description: 'Bases at the primer\'s 3\' end that must match exactly (default 3); 0 ignores the 3\' end.' },
      min_size: { type: 'integer', description: 'Smallest product to report (default 0).' },
      max_size: { type: 'integer', description: 'Largest product to report (default 100000).' },
      circular: { type: 'boolean', description: 'Treat the template as circular so a product can cross the origin (default false).' },
      max_products: { type: 'integer', description: 'Cap on reported products per pair (default 200).' },
      include_sequence: { type: 'boolean', description: 'Return each product sequence inline (default true; products longer than 5000 bp are left empty with their size).' },
      screen_templates: {
        type: 'array',
        description: 'Extra templates to screen the same pairs against (e.g. a vector backbone): [{name, sequence, circular?}].',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'sequence'],
          properties: {
            name: { type: 'string' },
            sequence: { type: 'string' },
            circular: { type: 'boolean' },
          },
        },
      },
      gel_path: { type: 'string', description: 'SVG gel path; default pcr-gel.svg in the workspace.' },
      auto_view: { type: 'boolean', description: 'Open the gel automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [...PCR_TOOL_SCHEMA.required],
    properties: {
      ...PCR_TOOL_SCHEMA.properties,
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.template_length} bp ${value.circular ? 'circular' : 'linear'} template; mismatch tolerance ${value.settings.mismatches}, 3' exact match ${value.settings.three_prime_exact} base(s), size window ${value.settings.min_size}-${value.settings.max_size} bp`,
    ];
    for (const pair of value.pairs) {
      const sizes = pair.amplicons.map((amplicon) => amplicon.size);
      lines.push(`${pair.name}: ${pair.verdict.replace(/_/g, ' ')} — ${pair.forward_sites.length} forward site(s), ${pair.reverse_sites.length} reverse site(s), ${pair.amplicon_count} product(s)${sizes.length === 0 ? '' : ` of ${sizes.join(', ')} bp`}`);
      for (const amplicon of pair.amplicons.slice(0, 8)) {
        lines.push(`  ${amplicon.size} bp: ${amplicon.forward_site.start}-${amplicon.forward_site.end} → ${amplicon.reverse_site.start}-${amplicon.reverse_site.end}${amplicon.wraps_origin ? ' (crosses the origin)' : ''}${amplicon.total_mismatches === 0 ? '' : `, ${amplicon.total_mismatches} mismatch(es)`}`);
      }
      if (pair.truncated) lines.push(`  more products exist than the listing cap (${pair.amplicon_count} shown)`);
      if (pair.out_of_range > 0) lines.push(`  ${pair.out_of_range} product(s) fell outside the size window`);
      if (pair.amplicon_count === 0 && pair.forward_sites.length === 0 && pair.reverse_sites.length === 0) {
        lines.push("  no full-length primer site: this tool matches the WHOLE primer, so a 5' cloning tail (protection bases + restriction site) never anneals — verify the binding part alone, or rely on molbio_clone_primers' own warning.");
      }
    }
    for (const screen of value.screens) {
      const hits = screen.products.filter((entry) => entry.amplicon_count > 0);
      lines.push(`screen ${screen.name}: ${hits.length === 0 ? 'no pair amplifies' : hits.map((entry) => `${entry.pair} (${entry.sizes.join(', ')} bp)`).join('; ')}`);
    }
    lines.push(`expected gel written to ${value.gel_path}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    if ((args.template === undefined || args.template === '') === (args.path === undefined || args.path === '')) {
      throw new MolbioInputError('provide exactly one of template (a sequence) or path (a workspace file)');
    }
    let templateText;
    if (args.template !== undefined && args.template !== '') {
      templateText = args.template;
    } else {
      const text = new TextDecoder().decode(await readFileBytes(ctx, exec, args.path));
      templateText = text.replace(/^\uFEFF/, '').trimStart().startsWith('>') ? parseFasta(text)[0].sequence : text;
    }
    const outcome = simulatePcr(templateText, args.primer_pairs ?? [], {
      mismatches: args.max_mismatches ?? PCR_DEFAULTS.mismatches,
      three_prime_exact: args.three_prime_exact ?? PCR_DEFAULTS.three_prime_exact,
      min_size: args.min_size ?? PCR_DEFAULTS.min_size,
      max_size: args.max_size ?? PCR_DEFAULTS.max_size,
      max_products: args.max_products ?? PCR_DEFAULTS.max_products,
      max_returned_sequence: args.include_sequence === false ? 0 : PCR_DEFAULTS.max_returned_sequence,
      circular: args.circular === true,
      screen_templates: args.screen_templates ?? [],
    });
    const gel = pcrGel(outcome.pairs, { title: `In-silico PCR (${outcome.template_length} bp${outcome.circular ? ', circular' : ''})` });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, { ...args, output_path: args.gel_path ?? 'pcr-gel.svg' }, gel, 'pcr-gel');
    return mergePictureOutputs({
      ...outcome,
      verdicts: outcome.pairs.map((pair) => pair.verdict),
      gel_path: file,
      auto_viewed: viewed,
    }, attached);
  },
});

const GC_ISLAND_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'length', 'gc_percent', 'cpg_observed', 'cpg_expected', 'cpg_oe'],
  properties: {
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    gc_percent: { type: 'number' },
    cpg_observed: { type: 'integer' },
    cpg_expected: { type: 'number' },
    cpg_oe: { type: 'number' },
  },
};

const COMPOSITION_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['length', 'gc_percent', 'at_percent', 'n_percent', 'gc_windows', 'gc_skew_windows', 'at_skew_windows', 'cumulative_gc_skew', 'cumulative_at_skew', 'ori_hint', 'ter_hint', 'cpg_islands', 'criteria', 'observed_expected_cpg', 'dinucleotides', 'top_words', 'entropy_bits', 'linguistic_complexity', 'n50', 'l50', 'notes', 'svg_path', 'auto_viewed'],
  properties: {
    length: { type: 'integer' },
    gc_percent: { type: 'number' },
    at_percent: { type: 'number' },
    n_percent: { type: 'number' },
    gc_windows: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end', 'gc_percent'],
        properties: {
          start: { type: 'integer' },
          end: { type: 'integer' },
          gc_percent: { type: 'number' },
        },
      },
    },
    gc_skew_windows: { type: 'array', items: { type: 'object', additionalProperties: true } },
    at_skew_windows: { type: 'array', items: { type: 'object', additionalProperties: true } },
    cumulative_gc_skew: { type: 'array', items: { type: 'number' } },
    cumulative_at_skew: { type: 'array', items: { type: 'number' } },
    ori_hint: { type: 'object', additionalProperties: true },
    ter_hint: { type: 'object', additionalProperties: true },
    cpg_islands: { type: 'array', items: GC_ISLAND_SCHEMA },
    criteria: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'window', 'min_length', 'gc_threshold', 'cpg_oe_threshold', 'reference'],
      properties: {
        name: { type: 'string' },
        window: { type: 'integer' },
        min_length: { type: 'integer' },
        gc_threshold: { type: 'number' },
        cpg_oe_threshold: { type: 'number' },
        reference: { type: 'string' },
      },
    },
    observed_expected_cpg: { type: 'number' },
    dinucleotides: { type: 'array', items: { type: 'object', additionalProperties: true } },
    top_words: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['word', 'length', 'count', 'frequency_per_kb'],
        properties: {
          word: { type: 'string' },
          length: { type: 'integer' },
          count: { type: 'integer' },
          frequency_per_kb: { type: 'number' },
        },
      },
    },
    entropy_bits: { type: 'number' },
    linguistic_complexity: { type: 'number' },
    n50: { type: 'integer' },
    l50: { type: 'integer' },
    notes: { type: 'array', items: { type: 'string' } },
    svg_path: { type: 'string' },
    auto_viewed: { type: 'boolean' },
  },
};

const gcCompositionTool = (ctx) => define({
  safe: false,
  name: 'molbio_gc_composition',
  description: 'GC composition analysis: sliding-window GC, CpG island detection (Gardiner-Garden & Frommer 1987 by default, Takai & Jones 2002 optional), GC and AT skew with cumulative skew as the conventional origin/terminus indicator, dinucleotide observed/expected, word frequencies, Shannon entropy, linguistic complexity and N50/L50, plus a three-panel SVG. Use it for "is this a promoter region", "where is the origin of replication", and general composition questions. Every threshold is stated in the result, and the skew hints are labelled as indicators, not calls.',
  parameters: {
    type: 'object',
    properties: {
      sequence: { type: 'string', description: 'DNA sequence.' },
      path: { type: 'string', description: 'Workspace FASTA/sequence file, instead of `sequence`.' },
      window: { type: 'integer', description: 'Window length in bp for GC and skew (default 100).' },
      step: { type: 'integer', description: 'Step between windows (default = window, i.e. non-overlapping).' },
      criteria: { type: 'string', enum: ['gardiner', 'takai'], description: 'CpG island criteria: gardiner (>=200 bp, GC > 50, obs/exp > 0.6) or takai (>=500 bp, GC > 55, obs/exp > 0.65). Default gardiner.' },
      min_length: { type: 'integer', description: 'Override the minimum island length.' },
      gc_threshold: { type: 'number', description: 'Override the GC percent threshold for an island.' },
      cpg_oe_threshold: { type: 'number', description: 'Override the observed/expected CpG threshold for an island.' },
      top_words: { type: 'integer', description: 'How many of the most frequent words to report (default 20).' },
      svg_path: { type: 'string', description: 'SVG output path; default gc-composition.svg in the workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [...COMPOSITION_TOOL_SCHEMA.required],
    properties: {
      ...COMPOSITION_TOOL_SCHEMA.properties,
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.length} bp: GC ${value.gc_percent}%, AT ${value.at_percent}%, N ${value.n_percent}%`,
      `CpG observed/expected ${value.observed_expected_cpg}; ${value.cpg_islands.length} CpG island(s) by the ${value.criteria.name} criteria (window ${value.criteria.window}, >=${value.criteria.min_length} bp, GC > ${value.criteria.gc_threshold}%, obs/exp > ${value.criteria.cpg_oe_threshold})`,
    ];
    for (const island of value.cpg_islands.slice(0, 10)) {
      lines.push(`  island ${island.start}-${island.end} (${island.length} bp): GC ${island.gc_percent}%, CpG obs/exp ${island.cpg_oe}`);
    }
    if (value.ori_hint !== undefined && value.ori_hint.position !== undefined) {
      lines.push(`cumulative GC skew minimum at ${value.ori_hint.position} (${value.ori_hint.value}) — the conventional ori indicator; maximum at ${value.ter_hint.position} (${value.ter_hint.value})`);
    }
    lines.push(`entropy ${value.entropy_bits} bits/base, linguistic complexity ${value.linguistic_complexity}, N50 ${value.n50}, L50 ${value.l50}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    lines.push(`figure written to ${value.svg_path}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    if ((args.sequence === undefined || args.sequence === '') === (args.path === undefined || args.path === '')) {
      throw new MolbioInputError('provide exactly one of sequence or path');
    }
    let text;
    if (args.sequence !== undefined && args.sequence !== '') {
      text = args.sequence;
    } else {
      const raw = new TextDecoder().decode(await readFileBytes(ctx, exec, args.path));
      text = raw.replace(/^\uFEFF/, '').trimStart().startsWith('>') ? parseFasta(raw)[0].sequence : raw;
    }
    const report = gcComposition(text, {
      ...args.window === undefined ? {} : { window: args.window },
      ...args.step === undefined ? {} : { step: args.step },
      ...args.criteria === undefined ? {} : { criteria: args.criteria },
      ...args.min_length === undefined ? {} : { min_length: args.min_length },
      ...args.gc_threshold === undefined ? {} : { gc_threshold: args.gc_threshold },
      ...args.cpg_oe_threshold === undefined ? {} : { cpg_oe_threshold: args.cpg_oe_threshold },
      ...args.top_words === undefined ? {} : { top_words: args.top_words },
    });
    const svg = renderCompositionSvg(report, { title: 'GC composition' });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, { ...args, output_path: args.svg_path ?? 'gc-composition.svg' }, svg, 'gc-composition');
    return mergePictureOutputs({ ...report, svg_path: file, auto_viewed: viewed }, attached);
  },
});

const FASTQ_QC_PER_BASE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'observations', 'mean', 'median', 'lower_quartile', 'upper_quartile', 'percentile_10', 'percentile_90', 'min', 'max', 'a_percent', 'c_percent', 'g_percent', 't_percent', 'n_percent'],
  properties: {
    position: { type: 'integer' },
    observations: { type: 'integer' },
    mean: { type: 'number' },
    median: { type: 'number' },
    lower_quartile: { type: 'number' },
    upper_quartile: { type: 'number' },
    percentile_10: { type: 'number' },
    percentile_90: { type: 'number' },
    min: { type: 'number' },
    max: { type: 'number' },
    a_percent: { type: 'number' },
    c_percent: { type: 'number' },
    g_percent: { type: 'number' },
    t_percent: { type: 'number' },
    n_percent: { type: 'number' },
  },
};

const FASTQ_QC_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reads', 'reads_total', 'truncated', 'bases', 'length', 'gc_percent', 'n_bases', 'n_percent', 'quality_mean', 'quality_q20_percent', 'quality_q30_percent', 'quality_tail_below_30', 'quality_tail_below_20', 'per_base', 'per_sequence_quality', 'gc_distribution', 'content_entropy_bits', 'duplication', 'adapter', 'overrepresented', 'thresholds'],
  properties: {
    reads: { type: 'integer' },
    reads_total: { type: 'integer' },
    truncated: { type: 'boolean' },
    bases: { type: 'integer' },
    length: {
      type: 'object',
      additionalProperties: false,
      required: ['min', 'max', 'mean', 'median', 'n50', 'distinct_lengths', 'histogram'],
      properties: {
        min: { type: 'integer' },
        max: { type: 'integer' },
        mean: { type: 'number' },
        median: { type: 'number' },
        n50: { type: 'integer' },
        distinct_lengths: { type: 'integer' },
        histogram: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['from', 'to', 'reads'],
            properties: {
              from: { type: 'integer' },
              to: { type: 'integer' },
              reads: { type: 'integer' },
            },
          },
        },
      },
    },
    gc_percent: { type: 'number' },
    n_bases: { type: 'integer' },
    n_percent: { type: 'number' },
    quality_mean: { type: 'number' },
    quality_q20_percent: { type: 'number' },
    quality_q30_percent: { type: 'number' },
    quality_tail_below_30: { type: 'integer' },
    quality_tail_below_20: { type: 'integer' },
    per_base: { type: 'array', items: FASTQ_QC_PER_BASE_SCHEMA },
    per_sequence_quality: {
      type: 'object',
      additionalProperties: false,
      required: ['histogram', 'mean', 'median', 'worst', 'best'],
      properties: {
        histogram: { type: 'array', items: { type: 'integer' } },
        mean: { type: 'number' },
        median: { type: 'number' },
        worst: { type: 'number' },
        best: { type: 'number' },
      },
    },
    gc_distribution: {
      type: 'object',
      additionalProperties: false,
      required: ['measured_percent', 'theoretical_percent', 'theoretical_model'],
      properties: {
        measured_percent: { type: 'array', items: { type: 'number' } },
        theoretical_percent: { type: 'array', items: { type: 'number' } },
        theoretical_model: { type: 'string' },
      },
    },
    content_entropy_bits: { type: 'number' },
    duplication: {
      type: 'object',
      additionalProperties: false,
      required: ['sampled_reads', 'unique_sequences', 'duplicate_reads', 'duplicate_groups', 'duplication_percent', 'remaining_percent', 'top_sequences', 'basis', 'estimate_only'],
      properties: {
        sampled_reads: { type: 'integer' },
        unique_sequences: { type: 'integer' },
        duplicate_reads: { type: 'integer' },
        duplicate_groups: { type: 'integer' },
        duplication_percent: { type: 'number' },
        remaining_percent: { type: 'number' },
        top_sequences: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['sequence', 'count', 'percent'],
            properties: {
              sequence: { type: 'string' },
              count: { type: 'integer' },
              percent: { type: 'number' },
            },
          },
        },
        basis: { type: 'string' },
        estimate_only: { type: 'boolean' },
      },
    },
    adapter: {
      type: 'object',
      additionalProperties: false,
      required: ['sampled_reads', 'hits', 'reads_with_adapter', 'per_base_percent'],
      properties: {
        sampled_reads: { type: 'integer' },
        hits: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['name', 'sequence', 'reads', 'percent'],
            properties: {
              name: { type: 'string' },
              sequence: { type: 'string' },
              reads: { type: 'integer' },
              percent: { type: 'number' },
            },
          },
        },
        reads_with_adapter: { type: 'integer' },
        per_base_percent: { type: 'array', items: { type: 'number' } },
      },
    },
    overrepresented: {
      type: 'object',
      additionalProperties: false,
      required: ['sampled_reads', 'minimum_count', 'rows', 'basis', 'minimum_fraction'],
      properties: {
        sampled_reads: { type: 'integer' },
        minimum_count: { type: 'integer' },
        rows: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['sequence', 'count', 'percent', 'possible_source'],
            properties: {
              sequence: { type: 'string' },
              count: { type: 'integer' },
              percent: { type: 'number' },
              possible_source: { type: 'string' },
            },
          },
        },
        basis: { type: 'string' },
        minimum_fraction: { type: 'number' },
      },
    },
    thresholds: {
      type: 'object',
      additionalProperties: false,
      required: ['q30_good', 'q20_acceptable', 'adapter_list', 'duplication_note'],
      properties: {
        q30_good: { type: 'integer' },
        q20_acceptable: { type: 'integer' },
        adapter_list: { type: 'array', items: { type: 'string' } },
        duplication_note: { type: 'string' },
      },
    },
    report_path: { type: 'string' },
    auto_viewed: { type: 'boolean' },
  },
};

const fastqQcTool = (ctx) => define({
  safe: false,
  name: 'molbio_fastq_qc',
  description: 'Read-level quality control for a FASTQ file (FastQC-style, but every number is returned as data, not only drawn): per-base quality with quartiles, per-sequence quality, per-base A/C/G/T/N content, per-sequence GC against the theoretical normal, read-length distribution, exact-sequence duplication, over-represented sequences, and an adapter-content screen against a built-in public fragment list. Also writes a multi-panel SVG report into the workspace. Use it to answer "is this sequencing run good, and where does quality fall off".',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to a .fastq/.fq file in the session workspace.' },
      fastq: { type: 'string', description: 'Inline FASTQ text, when the reads are already in the conversation and there is no file.' },
      max_reads: { type: 'integer', description: 'Analyse at most this many reads (default 0 = all, capped at 200000).' },
      max_plot_bases: { type: 'integer', description: 'Bases shown on the per-position plots (default 150).' },
      duplication_reads: { type: 'integer', description: 'Reads used for the duplication estimate (default 100000).' },
      overrepresented_reads: { type: 'integer', description: 'Reads sampled for the over-represented-sequence scan (default 50000). Its minimum count is max(20, 0.1% of the sample), so a small sample legitimately reports nothing.' },
      output_path: { type: 'string', description: 'SVG report path; default <input>.qc.svg in the workspace.' },
      auto_view: { type: 'boolean', description: 'Open the report automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [...FASTQ_QC_TOOL_SCHEMA.required],
    properties: {
      ...FASTQ_QC_TOOL_SCHEMA.properties,
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.reads} read(s)${value.truncated ? ` sampled from ${value.reads_total}` : ''}, ${value.bases} bases, lengths ${value.length.min}-${value.length.max} (mean ${value.length.mean}, N50 ${value.length.n50})`,
      `quality: mean Phred ${value.quality_mean}, Q30 ${value.quality_q30_percent}%, Q20 ${value.quality_q20_percent}%`,
      value.quality_tail_below_30 === 0
        ? 'per-base mean quality never drops below Q30'
        : `per-base mean quality drops below Q30 from position ${value.quality_tail_below_30}${value.quality_tail_below_20 === 0 ? '' : ` (below Q20 from ${value.quality_tail_below_20})`}`,
      `GC ${value.gc_percent}%, N ${value.n_percent}%, content entropy ${value.content_entropy_bits} bits`,
      `duplication: ${value.duplication.duplication_percent}% of reads duplicated, ${value.duplication.remaining_percent}% unique (${value.duplication.basis})`,
    ];
    if (value.adapter.hits.length === 0) {
      lines.push(`adapter content: no fragment from the built-in list found in ${value.adapter.sampled_reads} sampled reads`);
    } else {
      lines.push(`adapter content: ${value.adapter.hits.map((hit) => `${hit.name} ${hit.percent}%`).join(', ')}`);
    }
    if (value.overrepresented.rows.length > 0) {
      lines.push(`over-represented sequences: ${value.overrepresented.rows.length} above ${value.overrepresented.minimum_count} reads (top: ${value.overrepresented.rows[0].percent}%${value.overrepresented.rows[0].possible_source === 'unknown' ? '' : ', ' + value.overrepresented.rows[0].possible_source})`);
    }
    if (value.report_path !== undefined && value.report_path !== '') lines.push(`report written to ${value.report_path}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    if ((args.path === undefined || args.path === '') === (args.fastq === undefined || args.fastq === '')) {
      throw new MolbioInputError('provide exactly one of path (a FASTQ file) or fastq (inline FASTQ text)');
    }
    let text;
    if (args.path !== undefined && args.path !== '') {
      const bytes = await readFileBytes(ctx, exec, args.path);
      text = new TextDecoder().decode(bytes);
    } else {
      text = args.fastq;
    }
    const trimmed = text.replace(/^\uFEFF/, '').trimStart();
    if (trimmed.startsWith('>')) throw new MolbioInputError('this looks like FASTA, not FASTQ: molbio_fastq_qc needs per-base quality strings (use molbio_fasta_fastq for FASTA statistics)');
    const entries = parseFastq(trimmed);
    const report = fastqQcReport(entries, {
      ...args.max_reads === undefined ? {} : { max_reads: args.max_reads },
      ...args.max_plot_bases === undefined ? {} : { max_plot_bases: args.max_plot_bases },
      ...args.duplication_reads === undefined ? {} : { duplication_reads: args.duplication_reads },
      ...args.overrepresented_reads === undefined ? {} : { overrepresented_reads: args.overrepresented_reads },
    });
    // `svgFileName` appends ".svg", so pass the stem WITHOUT an extension.
    const stem = (args.path !== undefined && args.path !== ''
      ? String(args.path).split(/[\\/]/).pop().replace(/\.[^.]*$/, '')
      : 'fastq').replace(/\.qc$/i, '');
    const defaultName = `${stem === '' ? 'reads' : stem}.qc`;
    const svg = renderFastqQcReport(report);
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, defaultName);
    return mergePictureOutputs({ ...report, report_path: file, auto_viewed: viewed }, attached);
  },
});


const contaminationScreenTool = (ctx) => define({
  name: 'molbio_contamination_screen',
  description: 'Screen a DNA sequence, or every entry in a FASTA/FASTQ file, for common vector-backbone/promoter/origin and Illumina/Nextera adapter signatures. The signature table is SHORT and embedded (no reference database, no network): a hit is evidence worth following up, and a negative result does NOT prove the sample is clean. Matching is both-strand and substitution-only (no gaps); max_mismatches adds a seed-and-verify search (0-2). Reports per-signature read counts, the best example position/strand, and the criteria that produced them. Use it for "is this assembly contaminated with vector backbone or adapter" — not as a BLAST replacement.',
  parameters: {
    type: 'object',
    properties: {
      sequence: { type: 'string', description: 'Inline DNA sequence to screen. Provide exactly one of sequence or path.' },
      path: { type: 'string', description: 'Path to a FASTA/FASTQ file, or a plain sequence file. Provide exactly one of sequence or path.' },
      max_mismatches: { type: 'integer', description: 'Substitutions allowed per signature (0-2, default 0). A hit still needs one exact seed chunk.' },
      max_reads: { type: 'integer', description: 'Scan at most this many entries (default 0 = all, capped at 200000).' },
      kinds: { type: 'string', enum: ['both', 'adapter', 'vector'], description: 'Restrict the table to adapters, vectors, or both (default both).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['input_type', 'total_entries', 'scanned_entries', 'bases', 'ambiguous_bases', 'hits', 'hit_count', 'reads_with_hit', 'truncated', 'criteria'],
    properties: {
      input_type: { type: 'string', enum: ['sequence', 'fasta', 'fastq'] },
      total_entries: { type: 'integer' },
      scanned_entries: { type: 'integer' },
      bases: { type: 'integer' },
      ambiguous_bases: { type: 'integer' },
      hits: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'kind', 'category', 'signature', 'reads', 'percent', 'best_mismatches', 'example'],
          properties: {
            name: { type: 'string' },
            kind: { type: 'string', enum: ['adapter', 'vector'] },
            category: { type: 'string' },
            signature: { type: 'string' },
            reads: { type: 'integer' },
            percent: { type: 'number' },
            best_mismatches: { type: 'integer' },
            example: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'start', 'end', 'strand', 'mismatches'],
              properties: {
                id: { type: 'string' },
                start: { type: 'integer' },
                end: { type: 'integer' },
                strand: { type: 'string', enum: ['+', '-'] },
                mismatches: { type: 'integer' },
              },
            },
          },
        },
      },
      hit_count: { type: 'integer' },
      reads_with_hit: { type: 'integer' },
      truncated: { type: 'boolean' },
      criteria: {
        type: 'object',
        additionalProperties: false,
        required: ['max_mismatches', 'kinds', 'signature_count', 'max_reads', 'match_basis'],
        properties: {
          max_mismatches: { type: 'integer' },
          kinds: { type: 'string', enum: ['both', 'adapter', 'vector'] },
          signature_count: { type: 'integer' },
          max_reads: { type: 'integer' },
          match_basis: { type: 'string' },
        },
      },
    },
  },
  render(value) {
    const lines = [
      value.input_type + ' input: ' + value.scanned_entries + ' of ' + value.total_entries + ' entr' + (value.total_entries === 1 ? 'y' : 'ies') + ', ' + value.bases + ' bp; ' + value.hit_count + ' signature(s) hit, ' + value.reads_with_hit + ' entr' + (value.total_entries === 1 ? 'y' : 'ies') + ' with a hit.',
    ];
    if (value.hits.length === 0) {
      lines.push('No embedded vector/adapter signature matched.');
    } else {
      for (const hit of value.hits) {
        lines.push('  ' + hit.name + ' [' + hit.kind + '/' + hit.category + '] ' + hit.reads + '/' + value.scanned_entries + ' (' + hit.percent + '%), best ' + hit.best_mismatches + ' mismatch(es); e.g. ' + hit.example.id + ' ' + hit.example.start + '-' + hit.example.end + ' (' + hit.example.strand + ')');
      }
    }
    if (value.ambiguous_bases > 0) lines.push(value.ambiguous_bases + ' ambiguous base(s) were scanned literally (they can only match a signature at an unambiguous position).');
    if (value.truncated) lines.push('Only the first ' + value.scanned_entries + ' entr' + (value.scanned_entries === 1 ? 'y was' : 'ies were') + ' scanned; max_reads capped the input.');
    lines.push('Short embedded signatures, both strands, substitutions only (no gaps). A negative result does not prove the sample is clean.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const hasSequence = typeof args.sequence === 'string' && args.sequence !== '';
    const hasPath = typeof args.path === 'string' && args.path !== '';
    if (hasSequence === hasPath) throw new MolbioInputError('provide exactly one of sequence or path');
    let entries;
    let inputType;
    if (hasSequence) {
      entries = [{ id: 'input', sequence: normalizeSequence(args.sequence, 'sequence') }];
      inputType = 'sequence';
    } else {
      const bytes = await readFileBytes(ctx, exec, args.path);
      const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
      const first = text.trimStart();
      if (first.startsWith('@')) {
        entries = parseFastq(text);
        inputType = 'fastq';
      } else if (first.startsWith('>')) {
        entries = parseFasta(text);
        inputType = 'fasta';
      } else {
        entries = [{ id: 'input', sequence: normalizeSequence(text, 'sequence') }];
        inputType = 'sequence';
      }
    }
    const result = screenContamination(entries, {
      maxMismatches: args.max_mismatches,
      maxReads: args.max_reads,
      kinds: args.kinds,
    });
    return { input_type: inputType, ...result };
  },
});

const FASTQ_TRIM_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reads_in', 'total_reads', 'reads_out', 'bases_in', 'bases_out', 'trimmed_reads', 'dropped_reads', 'trim_counts', 'drop_counts', 'truncated', 'criteria', 'saved_to', 'output_format'],
  properties: {
    reads_in: { type: 'integer' },
    total_reads: { type: 'integer' },
    reads_out: { type: 'integer' },
    bases_in: { type: 'integer' },
    bases_out: { type: 'integer' },
    trimmed_reads: { type: 'integer' },
    dropped_reads: { type: 'integer' },
    trim_counts: {
      type: 'object',
      additionalProperties: false,
      required: ['quality', 'adapter', 'poly_g', 'poly_a', 'primer'],
      properties: {
        quality: { type: 'integer' },
        adapter: { type: 'integer' },
        poly_g: { type: 'integer' },
        poly_a: { type: 'integer' },
        primer: { type: 'integer' },
      },
    },
    drop_counts: {
      type: 'object',
      additionalProperties: false,
      required: ['length', 'n'],
      properties: {
        length: { type: 'integer' },
        n: { type: 'integer' },
      },
    },
    truncated: { type: 'boolean' },
    criteria: {
      type: 'object',
      additionalProperties: false,
      required: ['min_quality', 'quality_window', 'poly_min', 'min_length', 'max_n_percent', 'phred', 'max_reads', 'adapter', 'primer', 'poly_g', 'poly_a'],
      properties: {
        min_quality: { type: 'integer' },
        quality_window: { type: 'integer' },
        poly_min: { type: 'integer' },
        min_length: { type: 'integer' },
        max_n_percent: { type: 'number' },
        phred: { type: 'integer', enum: [33, 64] },
        max_reads: { type: 'integer' },
        adapter: { type: 'string' },
        primer: { type: 'string' },
        poly_g: { type: 'boolean' },
        poly_a: { type: 'boolean' },
      },
    },
    saved_to: { type: 'string' },
    output_format: { type: 'string', enum: ['fastq', 'fasta'] },
  },
};

const fastqTrimTool = (ctx) => define({
  safe: false,
  name: 'molbio_fastq_trim',
  description: 'Trim and filter a FASTQ file, then WRITE the surviving reads as FASTQ or FASTA. Supported operations, applied in this order: remove an exact 5\' primer, remove an exact 3\' adapter and everything after it, trim a low-quality 3\' tail with a sliding mean-quality window, trim a trailing poly-G or poly-A run, then drop reads below min_length or above max_n_percent. Phred+33 and Phred+64 are supported (quality characters are preserved). This is not a paired-end merger, not a semiglobal adapter aligner, and not a UMI pipeline; those are deliberately out of scope. Returns before/after counts, per-stage trim counts, and the written path.',
  parameters: {
    type: 'object',
    required: ['path', 'output_path'],
    properties: {
      path: { type: 'string', description: 'Path to the input .fastq/.fq file.' },
      output_path: { type: 'string', description: 'Path to write the trimmed reads (FASTQ or FASTA, per output_format).' },
      output_format: { type: 'string', enum: ['fastq', 'fasta'], description: 'Output format (default fastq).' },
      min_quality: { type: 'integer', description: 'Minimum mean Phred in the sliding window (0-60, default 20). Set 0 to disable quality trimming.' },
      quality_window: { type: 'integer', description: 'Sliding-window width in bases (1-100, default 4).' },
      poly_g: { type: 'boolean', description: 'Trim a trailing poly-G run (default false; useful for NovaSeq/NextSeq).' },
      poly_a: { type: 'boolean', description: 'Trim a trailing poly-A run (default false).' },
      poly_min: { type: 'integer', description: 'Minimum trailing run length to trim (2-100, default 8).' },
      adapter: { type: 'string', description: 'Exact 3\' adapter sequence; it and everything after it are removed. Empty = no adapter trim.' },
      primer: { type: 'string', description: 'Exact 5\' primer sequence; it is removed when the read starts with it. Empty = no primer trim.' },
      min_length: { type: 'integer', description: 'Drop reads shorter than this after trimming (default 0).' },
      max_n_percent: { type: 'number', description: 'Drop reads whose trimmed sequence has more than this percent of non-ACGT bases (0-100, default 100 = no filter).' },
      phred: { type: 'integer', enum: [33, 64], description: 'Quality encoding of the input (33 = Sanger/Illumina 1.8+, 64 = old Illumina). Output keeps the same encoding.' },
      max_reads: { type: 'integer', description: 'Process at most this many reads (default 0 = all, capped at 200000).' },
    },
  },
  outputSchema: FASTQ_TRIM_TOOL_SCHEMA,
  render(value) {
    const counts = value.trim_counts;
    const lines = [
      'FASTQ trim: ' + value.reads_in + ' of ' + value.total_reads + ' read(s) scanned (' + value.bases_in + ' bases) -> ' + value.reads_out + ' read(s) (' + value.bases_out + ' bases); ' + value.trimmed_reads + ' trimmed, ' + value.dropped_reads + ' dropped.',
      '  quality ' + counts.quality + ' · adapter ' + counts.adapter + ' · poly-G ' + counts.poly_g + ' · poly-A ' + counts.poly_a + ' · primer ' + counts.primer + '; dropped by length ' + value.drop_counts.length + ', by N ' + value.drop_counts.n,
      'Saved ' + value.output_format.toUpperCase() + ' to ' + value.saved_to + '.',
    ];
    if (value.truncated) lines.push('Only the first ' + value.reads_in + ' read(s) were processed; max_reads capped the input.');
    lines.push('Settings: Phred+' + value.criteria.phred + ', min Q' + value.criteria.min_quality + ' over ' + value.criteria.quality_window + ' base(s), poly >= ' + value.criteria.poly_min + ', min length ' + value.criteria.min_length + ', max N ' + value.criteria.max_n_percent + '%.');
    if (value.criteria.adapter !== '') lines.push('Adapter: ' + value.criteria.adapter + '.');
    if (value.criteria.primer !== '') lines.push('Primer: ' + value.criteria.primer + '.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const bytes = await readFileBytes(ctx, exec, args.path);
    const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
    if (text.trimStart().startsWith('>')) throw new MolbioInputError('this looks like FASTA, not FASTQ: molbio_fastq_trim needs per-base quality strings');
    const entries = parseFastq(text);
    const trimmed = trimFastq(entries, {
      minQuality: args.min_quality,
      qualityWindow: args.quality_window,
      polyG: args.poly_g,
      polyA: args.poly_a,
      polyMin: args.poly_min,
      adapter: args.adapter,
      primer: args.primer,
      minLength: args.min_length,
      maxNPercent: args.max_n_percent,
      phred: args.phred,
      maxReads: args.max_reads,
    });
    const outputFormat = args.output_format ?? 'fastq';
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    const file = workspaceFilePath(args.output_path, exec, policy?.workspaceRoot);
    await writeWorkspaceFile(fs, file, outputFormat === 'fasta' ? toFasta(trimmed.entries) : toFastq(trimmed.entries), policy);
    return { ...trimmed.stats, saved_to: file, output_format: outputFormat };
  },
});

const RARE_CODON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'codon', 'amino_acid', 'host_frequency', 'relative_adaptiveness'],
  properties: {
    position: { type: 'integer' },
    codon: { type: 'string' },
    amino_acid: { type: 'string' },
    host_frequency: { type: 'number' },
    relative_adaptiveness: { type: 'number' },
  },
};

const CODON_USAGE_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['host', 'length', 'analysed_codons', 'ignored_trailing_bases', 'cai', 'cai_interpretation', 'cai_codons', 'cai_by_codon', 'cai_counted_codons', 'cai_profile', 'zero_frequency_codons', 'n_codon', 'n_codon_interpretation', 'gc3', 'gc123', 'gc3_distribution', 'rscu', 'codon_counts', 'amino_acid_counts', 'rare_codons', 'rare_codon_count', 'cpg', 'internal_stops', 'internal_stop_count', 'has_start_codon', 'has_stop_codon', 'standard_code', 'warnings'],
  properties: {
    host: { type: 'string' },
    length: { type: 'integer' },
    analysed_codons: { type: 'integer' },
    ignored_trailing_bases: { type: 'integer' },
    cai: { type: 'number' },
    cai_interpretation: { type: 'string' },
    cai_codons: { type: 'integer' },
    cai_by_codon: { type: 'object', additionalProperties: true },
    cai_counted_codons: { type: 'object', additionalProperties: true },
    cai_profile: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['start_codon', 'end_codon', 'cai'],
        properties: {
          start_codon: { type: 'integer' },
          end_codon: { type: 'integer' },
          cai: { type: 'number' },
        },
      },
    },
    zero_frequency_codons: { type: 'array', items: { type: 'string' } },
    n_codon: { type: 'number' },
    n_codon_interpretation: { type: 'string' },
    gc3: { type: 'number' },
    gc123: { type: 'array', items: { type: 'number' } },
    gc3_distribution: {
      type: 'object',
      additionalProperties: false,
      required: ['A', 'C', 'G', 'T'],
      properties: {
        A: { type: 'integer' },
        C: { type: 'integer' },
        G: { type: 'integer' },
        T: { type: 'integer' },
      },
    },
    rscu: { type: 'object', additionalProperties: true },
    codon_counts: { type: 'object', additionalProperties: true },
    amino_acid_counts: { type: 'object', additionalProperties: true },
    rare_codons: { type: 'array', items: RARE_CODON_SCHEMA },
    rare_codon_count: { type: 'integer' },
    cpg: {
      type: 'object',
      additionalProperties: false,
      required: ['observed', 'expected', 'observed_expected', 'interpretation'],
      properties: {
        observed: { type: 'integer' },
        expected: { type: 'number' },
        observed_expected: { type: 'number' },
        interpretation: { type: 'string' },
      },
    },
    internal_stops: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['codon', 'position'],
        properties: {
          codon: { type: 'string' },
          position: { type: 'integer' },
        },
      },
    },
    internal_stop_count: { type: 'integer' },
    has_start_codon: { type: 'boolean' },
    has_stop_codon: { type: 'boolean' },
    standard_code: { type: 'string' },
    warnings: { type: 'array', items: { type: 'string' } },
  },
};

const codonUsageTool = define({
  name: 'molbio_codon_usage',
  description: 'Codon-usage analysis of a coding sequence against a host (E. coli / yeast / human): CAI (Sharp & Li, geometric mean of relative adaptiveness), RSCU per codon, Nc (effective number of codons), GC3/GC123, a rare-codon list with positions, CDS CpG observed/expected, and a hidden-stop scan. Complements molbio_codon_optimize: this one explains what is wrong with the sequence, that one rewrites it. Every model and threshold is named in the result; CAI and Nc are ESTIMATES from published usage tables, not expression measurements.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Coding sequence (ACGT; U is read as T).'),
      host: { type: 'string', enum: CODON_HOSTS, description: 'Host whose codon usage to compare against (default "e_coli").' },
      region_window: { type: 'integer', description: 'Optional sliding window in codons for a local CAI profile (minimum 3).' },
    },
  },
  outputSchema: CODON_USAGE_TOOL_SCHEMA,
  render(value) {
    const lines = [
      `${value.host}: ${value.analysed_codons} codon(s) analysed${value.ignored_trailing_bases === 0 ? '' : `, ${value.ignored_trailing_bases} trailing base(s) ignored`}`,
      `CAI ${value.cai} (${value.cai_interpretation}) over ${value.cai_codons} codon(s)`,
      `Nc ${value.n_codon} (${value.n_codon_interpretation}), GC3 ${value.gc3}%, GC123 ${value.gc123.join('/')}%`,
      `CpG observed/expected ${value.cpg.observed_expected} (${value.cpg.interpretation})`,
      `start codon ATG: ${value.has_start_codon ? 'yes' : 'no'}; terminal stop codon: ${value.has_stop_codon ? 'yes' : 'no'}`,
    ];
    if (value.zero_frequency_codons.length > 0) lines.push(`codons with zero frequency in ${value.host} (w set to 0.5/f_max): ${value.zero_frequency_codons.join(', ')}`);
    if (value.internal_stop_count > 0) {
      lines.push(`internal stop codons: ${value.internal_stops.map((stop) => `${stop.codon}@${stop.position}`).join(', ')}`);
    }
    if (value.rare_codons.length > 0) {
      const worst = value.rare_codons.slice().sort((a, b) => a.relative_adaptiveness - b.relative_adaptiveness).slice(0, 8);
      lines.push(`${value.rare_codon_count} rare codon(s) (w < 0.2); rarest: ${worst.map((codon) => `${codon.codon}@${codon.position} (${codon.amino_acid}, w=${codon.relative_adaptiveness})`).join(', ')}`);
    } else {
      lines.push('no rare codons (no sense codon with relative adaptiveness below 0.2)');
    }
    if (value.cai_profile.length > 0) {
      const lowest = value.cai_profile.slice().sort((a, b) => a.cai - b.cai).slice(0, 3);
      lines.push(`local CAI (window ${value.cai_profile[0].end_codon - value.cai_profile[0].start_codon + 1} codons): weakest at ${lowest.map((row) => `${row.start_codon}-${row.end_codon} (${row.cai})`).join(', ')}`);
    }
    for (const warning of value.warnings) lines.push(`warning: ${warning}`);
    return lines.join('\n');
  },
  execute(args) {
    return codonUsageAnalysis(args.sequence, {
      host: args.host ?? 'e_coli',
      ...args.region_window === undefined ? {} : { region_window: args.region_window },
    });
  },
});

const NODE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'length'],
  properties: {
    name: { type: 'string' },
    length: { type: 'number' },
    support: { type: 'number' },
    children: { type: 'array', items: { type: 'object', additionalProperties: true } },
  },
};

const PHYLO_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['method', 'distance_model', 'taxa', 'alignment_columns', 'aligned_by_tool', 'tree', 'newick', 'distance_labels', 'distance_matrix', 'composition', 'saturated_pairs', 'bootstrap_replicates', 'bootstrap_seed', 'support', 'consensus', 'notes', 'nwk_path', 'svg_path', 'auto_viewed'],
  properties: {
    method: { type: 'string', enum: [...TREE_METHODS] },
    distance_model: { type: 'string' },
    taxa: { type: 'integer' },
    alignment_columns: { type: 'integer' },
    aligned_by_tool: { type: 'boolean' },
    tree: NODE_SCHEMA,
    newick: { type: 'string' },
    distance_labels: { type: 'array', items: { type: 'string' } },
    distance_matrix: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
    composition: { type: 'object', additionalProperties: true },
    saturated_pairs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['pair', 'reason'],
        properties: {
          pair: { type: 'array', items: { type: 'string' } },
          reason: { type: 'string' },
          clipped_to: { type: 'number' },
        },
      },
    },
    bootstrap_replicates: { type: 'integer' },
    bootstrap_seed: { type: 'integer' },
    support: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['clade', 'support'],
        properties: {
          clade: { type: 'array', items: { type: 'string' } },
          support: { type: 'number' },
        },
      },
    },
    consensus: {
      type: 'object',
      additionalProperties: false,
      required: ['mode', 'threshold', 'clades', 'newick'],
      properties: {
        mode: { type: 'string' },
        threshold: { type: 'number' },
        clades: { type: 'integer' },
        newick: { type: 'string' },
      },
    },
    notes: { type: 'array', items: { type: 'string' } },
    nwk_path: { type: 'string' },
    svg_path: { type: 'string' },
    auto_viewed: { type: 'boolean' },
  },
};

/** Flatten a tree into the schema's recursive shape (support only when set). */
function serializeTreeNode(node) {
  return {
    name: node.name ?? '',
    length: Math.round((node.length ?? 0) * 1e6) / 1e6,
    ...Number.isFinite(node.support) ? { support: node.support } : {},
    ...node.children.length > 0 ? { children: node.children.map(serializeTreeNode) } : {},
  };
}

const phylogeneticTreeTool = (ctx) => define({
  safe: false,
  name: 'molbio_phylogenetic_tree',
  description: 'Build a distance-based phylogenetic tree from sequences: corrected distances (p-distance / Jukes-Cantor / Kimura 2P / Tamura-Nei), UPGMA or neighbour-joining, bootstrap support with an explicit seed, a strict or majority-rule consensus, Newick I/O, and an SVG tree (rectangular, circular or fan layout; long leaf names wrap onto multiple lines in the rectangular layout rather than overlapping). Raw sequences are aligned first with the same progressive aligner as molbio_msa_align, which places every supplied residue. This is a DISTANCE method, not maximum likelihood: bootstrap percentages are resampling support, NOT p-values, and the output says so.',
  parameters: {
    type: 'object',
    properties: {
      sequences: { type: 'array', items: { type: 'string' }, description: 'Sequences (2-200). Either this or fasta/path is required.' },
      ids: { type: 'array', items: { type: 'string' }, description: 'Optional names for `sequences`, in the same order (defaults to seq1, seq2, …).' },
      fasta: { type: 'string', description: 'FASTA text (alternative to `sequences`).' },
      path: { type: 'string', description: 'Path to a FASTA file in the workspace (alternative to `sequences`).' },
      aligned: { type: 'boolean', description: 'Set true when the input is already an alignment (same length); raw sequences are aligned with molbio_msa_align first (default false).' },
      method: { type: 'string', enum: [...TREE_METHODS], description: 'upgma (assumes a molecular clock) or nj (neighbour-joining, default).' },
      distance_model: { type: 'string', enum: [...DISTANCE_MODELS], description: 'Distance correction (default kimura-2p). Saturated pairs are reported and clamped.' },
      bootstrap: { type: 'integer', description: 'Bootstrap replicates (default 100, 0 disables). Same seed always gives the same numbers.' },
      seed: { type: 'integer', description: 'Bootstrap RNG seed (default 1).' },
      consensus: { type: 'string', enum: ['none', 'strict', 'majority'], description: 'Also build a consensus tree from the bootstrap replicates (default none).' },
      layout: { type: 'string', enum: [...LAYOUTS], description: 'Tree drawing layout (default rectangular).' },
      support_threshold: { type: 'number', description: 'Support (%) below which branches are drawn as dashed in the SVG (default 50).' },
      nwk_path: { type: 'string', description: 'Path for the Newick file; default tree.nwk in the workspace.' },
      svg_path: { type: 'string', description: 'Path for the SVG tree; default tree.svg in the workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [...PHYLO_TOOL_SCHEMA.required],
    properties: {
      ...PHYLO_TOOL_SCHEMA.properties,
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.taxa} taxa x ${value.alignment_columns} columns (${value.aligned_by_tool ? 'aligned by this tool' : 'input alignment'}), ${value.method} with ${value.distance_model}`,
      `tree: ${value.newick}`,
    ];
    if (value.bootstrap_replicates > 0) {
      const strong = value.support.filter((entry) => entry.support >= 70);
      const weak = value.support.filter((entry) => entry.support < 50);
      lines.push(`bootstrap (${value.bootstrap_replicates} replicates, seed ${value.bootstrap_seed}): ${strong.length} clade(s) at >=70%, ${weak.length} below 50%`);
      for (const entry of value.support.slice().sort((a, b) => b.support - a.support)) {
        lines.push(`  ${entry.support}%  ${entry.clade.join(' + ')}`);
      }
    }
    if (value.consensus.mode !== 'none') {
      lines.push(`${value.consensus.mode} consensus (${value.consensus.clades} clade(s)): ${value.consensus.newick}`);
    }
    if (value.saturated_pairs.length > 0) {
      lines.push(`${value.saturated_pairs.length} pair(s) are saturated for ${value.distance_model} and were clamped: ${value.saturated_pairs.slice(0, 5).map((entry) => entry.pair.join('/')).join(', ')}${value.saturated_pairs.length > 5 ? ', …' : ''}`);
    }
    for (const note of value.notes) lines.push(`note: ${note}`);
    lines.push(`Newick written to ${value.nwk_path}; tree drawn to ${value.svg_path}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    // 1. Collect the input rows.
    let entries;
    if (args.sequences !== undefined && args.sequences.length > 0) {
      if (args.fasta !== undefined || args.path !== undefined) {
        throw new MolbioInputError('provide sequences, fasta or path — not more than one');
      }
      const ids = args.ids ?? [];
      entries = args.sequences.map((sequence, index) => ({
        id: ids[index] ?? `seq${index + 1}`,
        sequence: String(sequence).toUpperCase().replace(/[\s\d]+/g, '').replace(/U/g, 'T'),
      }));
    } else if (args.fasta !== undefined) {
      entries = parseFasta(args.fasta).map((entry) => ({ id: entry.id, sequence: entry.sequence.replace(/U/g, 'T') }));
    } else if (args.path !== undefined) {
      const text = new TextDecoder().decode(await readFileBytes(ctx, exec, args.path));
      entries = parseFasta(text).map((entry) => ({ id: entry.id, sequence: entry.sequence.replace(/U/g, 'T') }));
    } else {
      throw new MolbioInputError('provide sequences, fasta or path');
    }
    if (entries.length < 2) throw new MolbioInputError(`phylogenetics needs at least 2 sequences (got ${entries.length})`);
    if (new Set(entries.map((entry) => entry.id)).size !== entries.length) {
      throw new MolbioInputError('sequence names must be unique — duplicate ids would make the tree ambiguous');
    }
    const notes = [
      'distance-based tree: this is not a maximum-likelihood or Bayesian analysis',
      'bootstrap support is a resampling percentage, not a p-value',
    ];
    // 2. Align if needed.
    let rows = entries;
    let alignedByTool = false;
    const lengths = new Set(entries.map((entry) => entry.sequence.length));
    const alreadyAligned = lengths.size === 1;
    if (args.aligned === true && !alreadyAligned) {
      throw new MolbioInputError('aligned=true but the sequences have different lengths; drop the flag to have them aligned automatically');
    }
    if (!alreadyAligned) {
      if (args.aligned !== false) {
        const alignment = progressiveAlign(entries.map((entry) => ({ id: entry.id, sequence: normalizeMsaSequence(entry.sequence) })));
        rows = alignment.alignment;
        alignedByTool = true;
        notes.push(`raw sequences were aligned with the progressive aligner in molbio_msa_align (${alignment.columns} columns)`);
        // Coverage check: an alignment that drops residues would build a tree
        // from data the user never supplied, so say so instead of letting a
        // shortened row pass unnoticed. v20 fixed the aligner's trailing
        // overhang (`coverageShortfall` lives in phylo.mjs so the test can
        // drive the guard directly).
        const lost = coverageShortfall(rows, entries);
        if (lost.length > 0) {
          notes.push(`WARNING: the alignment did not place every residue — ${lost.join(', ')}. The tree was built from the aligned columns, so those residues are NOT represented. Verify the alignment (molbio_msa_align) before trusting this tree.`);
        }
      } else {
        throw new MolbioInputError('aligned=false but the sequences are not all the same length; align them first or omit `aligned`');
      }
    }
    // 3. Distances and the tree. buildTree() enforces PHYLO_LIMITS, but this
    // execute path calls distanceMatrix directly and skipped those guards: with
    // aligned=true and bootstrap=0, 201 rows slipped through to an O(n^3) NJ.
    if (rows.length > PHYLO_LIMITS.max_sequences) {
      throw new MolbioInputError(`at most ${PHYLO_LIMITS.max_sequences} sequences per tree (got ${rows.length})`);
    }
    let longestRow = 0;
    for (const row of rows) longestRow = Math.max(longestRow, (typeof row === 'string' ? row : row.sequence).length);
    if (longestRow > PHYLO_LIMITS.max_alignment_length) {
      throw new MolbioInputError(`alignment length ${longestRow} exceeds the supported ${PHYLO_LIMITS.max_alignment_length} columns`);
    }
    const method = args.method ?? 'nj';
    const model = args.distance_model ?? 'kimura-2p';
    const { matrix, compared, saturated, composition } = distanceMatrix(rows, { model });
    const names = rows.map((row) => row.id);
    const flat = new Float64Array(names.length * names.length);
    for (let i = 0; i < names.length; i++) {
      for (let j = 0; j < names.length; j++) flat[i * names.length + j] = matrix[i][j];
    }
    const tree = method === 'upgma' ? upgmaTree(flat, names) : neighbourJoiningTree(matrix, names);
    void compared;
    // 4. Bootstrap + consensus.
    const bootstrap = args.bootstrap ?? 100;
    let support = [];
    let consensus = { mode: 'none', threshold: 0, clades: 0, newick: '' };
    let replicateTrees = [];
    if (bootstrap > 0) {
      const outcome = bootstrapSupport(rows, tree, { method, model, replicates: bootstrap, seed: args.seed ?? 1 });
      applySupport(tree, outcome.support);
      // The ROOT's split is an artefact of where the tree was rooted, not a
      // testable clade, so it gets no support label (Newick readers and
      // reviewers alike object to a number there).
      tree.support = undefined;
      replicateTrees = outcome.replicateTrees;
      support = [...outcome.support.entries()]
        .map(([key, value]) => ({ clade: key.split('\u0000'), support: value }))
        .sort((a, b) => b.support - a.support || a.clade.join().localeCompare(b.clade.join()));
      notes.push(`support values come from ${bootstrap} column-resampling replicates (seed ${args.seed ?? 1}); the same seed reproduces them exactly`);
      if (args.consensus !== undefined && args.consensus !== 'none') {
        const consensusResult = consensusTree(rows, replicateTrees, { mode: args.consensus, threshold: 0.5 });
        consensus = {
          mode: args.consensus,
          threshold: 0.5,
          clades: consensusResult.clades,
          newick: toNewick(consensusResult.tree),
        };
      }
    } else if (args.consensus !== undefined && args.consensus !== 'none') {
      throw new MolbioInputError('consensus needs bootstrap replicates (set bootstrap > 0)');
    }
    // 5. Write the Newick and the picture.
    const baseName = (args.path !== undefined && args.path !== ''
      ? String(args.path).split(/[\\/]/).pop().replace(/\.[^.]*$/, '')
      : 'tree') || 'tree';
    const newickText = toNewick(tree);
    const nwkPath = workspaceFilePath(args.nwk_path ?? `${baseName}.nwk`, exec, policy?.workspaceRoot);
    await writeWorkspaceFile(fs, nwkPath, `${newickText}\n`, policy);
    const svg = renderTreeSvg(tree, {
      layout: args.layout ?? 'rectangular',
      title: args.path !== undefined && args.path !== '' ? `${baseName}: phylogenetic tree` : 'Phylogenetic tree',
      subtitle: `${method.toUpperCase()} · ${model} · ${names.length} taxa${bootstrap > 0 ? ` · ${bootstrap} bootstrap replicates` : ''}`,
      supportThreshold: args.support_threshold ?? 50,
    });
    const { file: svgPath, viewed, attached } = await writeSvgFile(ctx, exec, { ...args, output_path: args.svg_path ?? `${baseName}-tree.svg` }, svg, `${baseName}-tree`);
    return mergePictureOutputs({
      method,
      distance_model: model,
      taxa: names.length,
      alignment_columns: rows[0].sequence.length,
      aligned_by_tool: alignedByTool,
      tree: serializeTreeNode(tree),
      newick: newickText,
      distance_labels: names,
      distance_matrix: matrix.map((row) => row.map((value) => Math.round(value * 1e6) / 1e6)),
      composition: Object.fromEntries(Object.entries(composition).map(([base, value]) => [base, Math.round(value * 1e4) / 1e4])),
      saturated_pairs: saturated,
      bootstrap_replicates: bootstrap > 0 ? bootstrap : 0,
      bootstrap_seed: bootstrap > 0 ? (args.seed ?? 1) : 0,
      support,
      consensus,
      notes,
      nwk_path: nwkPath,
      svg_path: svgPath,
      auto_viewed: viewed,
    }, attached);
  },
});

/** Fetch one E-utilities URL through the harness web service and parse JSON. */
async function eutilsRequest(web, url, signal, label) {
  let result;
  try {
    result = await web.fetch({ url }, signal);
  } catch (error) {
    throw new MolbioInputError(`${label} could not be reached (a network/service failure, not an argument problem): ${error instanceof Error ? error.message : String(error)}`);
  }
  const body = result?.body?.content;
  if (typeof body !== 'string' || body === '') {
    throw new MolbioInputError(`${label} returned no content (status ${result?.statusCode ?? 'unknown'})`);
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new MolbioInputError(`${label} returned a non-JSON response (status ${result?.statusCode ?? 'unknown'})`);
  }
}

/** Credential-store references tried, in order, before the process environment. */
const PUBMED_KEY_REFS = ['NCBI_API_KEY', 'MOLBIO_NCBI_API_KEY'];

/**
 * Resolve the NCBI API key from (1) the call argument, (2) the harness
 * credential store, (3) the process environment.
 *
 * The store is the recommended channel: a stored value is not injected into the
 * environment, so the agent's own shell children cannot read it by accident, and
 * `ctx.credentials.resolve` itself falls back through the launch environment and
 * the .env files. A provider that refuses this ref (a composition without a
 * credential store, a name outside its grammar) must degrade to the environment
 * rather than break the tool, hence the per-ref catch.
 */
async function pubmedKey(args, ctx) {
  const explicit = typeof args.api_key === 'string' ? args.api_key.trim() : '';
  if (explicit !== '') return explicit;
  const credentials = ctx.get('credentials');
  if (credentials !== undefined && typeof credentials.resolve === 'function') {
    for (const ref of PUBMED_KEY_REFS) {
      try {
        const hit = await credentials.resolve(ref);
        if (typeof hit?.value === 'string' && hit.value.trim() !== '') return hit.value.trim();
      } catch {
        /* fall through to the environment */
      }
    }
  }
  return pubmedApiKey(args);
}

const pubmedAbstractTool = (ctx) => define({
  name: 'molbio_pubmed_abstract',
  description: 'Fetch PubMed abstracts for PMIDs via NCBI E-utilities (efetch). Requires the deployment to provide the web fetch capability; otherwise it reports that clearly. Provide an NCBI API key through the harness credential store (NCBI_API_KEY), the api_key argument, or the environment to attribute the request to your NCBI key and raise the rate limit. Use it to pull abstracts for papers found by molbio_pubmed_search before adding them to the library.',
  parameters: {
    type: 'object',
    required: ['pmids'],
    properties: {
      pmids: { type: 'array', items: { type: 'string' }, description: 'PubMed IDs, e.g. ["37607951"].' },
      api_key: { type: 'string', description: 'Optional NCBI API key for E-utilities. Resolution order: this argument, the harness credential store (NCBI_API_KEY / MOLBIO_NCBI_API_KEY), then the environment. Prefer the credential store: an inline key appears in the conversation transcript.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['pmids', 'abstracts'],
    properties: {
      pmids: { type: 'array', items: { type: 'string' } },
      abstracts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['pmid', 'title', 'abstract', 'error'],
          properties: {
            pmid: { type: 'string' },
            title: { type: 'string' },
            abstract: { type: 'string' },
            error: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [];
    for (const entry of value.abstracts) {
      if (entry.error !== '') {
        lines.push(`PMID ${entry.pmid}: ${entry.error}`);
        continue;
      }
      lines.push(`PMID ${entry.pmid}: ${entry.title}`);
      lines.push(entry.abstract.length > 1200 ? entry.abstract.slice(0, 1200) + ' …' : entry.abstract);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const pmids = args.pmids.filter((pmid) => /^\d+$/.test(String(pmid).trim()));
    if (pmids.length === 0) throw new MolbioInputError('pmids must contain numeric PubMed IDs');
    const web = ctx.get('web');
    if (web === undefined || typeof web.fetch !== 'function') {
      throw new MolbioInputError('this deployment provides no web fetch capability (a composition limit, not an argument problem), so PubMed abstracts cannot be retrieved; molbio_pubmed_search still works for titles and snippets');
    }
    const apiKey = await pubmedKey(args, ctx);
    const url = pubmedFetchUrl(pmids, apiKey);
    let result;
    try {
      result = await web.fetch({ url }, exec?.signal);
    } catch (error) {
      // Same contract as eutilsRequest: a transport failure is a tool-input
      // error the caller can report, not a raw exception escaping the tool.
      throw new MolbioInputError(`PubMed efetch could not be reached (a network failure, not an argument problem): ${error instanceof Error ? error.message : String(error)}`);
    }
    const body = result?.body?.content;
    if (typeof body !== 'string' || body === '') {
      throw new MolbioInputError(`efetch returned no content (status ${result?.statusCode ?? 'unknown'})`);
    }
    const doc = parseXml(body);
    const set = doc.children.find((node) => node.tag === 'PubmedArticleSet');
    const records = set === undefined ? [] : set.children.filter((node) => node.tag === 'PubmedArticle');
    const byPmid = new Map();
    for (const article of records) {
      const citation = article.children.find((node) => node.tag === 'MedlineCitation');
      const pmidNode = citation === undefined ? undefined : citation.children.find((node) => node.tag === 'PMID');
      const pmid = pmidNode === undefined ? '' : pmidNode.text.trim();
      const articleInfo = citation === undefined ? undefined : citation.children.find((node) => node.tag === 'Article');
      const titleNode = articleInfo === undefined ? undefined : articleInfo.children.find((node) => node.tag === 'ArticleTitle');
      const title = titleNode === undefined ? '' : titleNode.text.trim();
      const abstractNode = articleInfo === undefined ? undefined : articleInfo.children.find((node) => node.tag === 'Abstract');
      let abstractText = '';
      if (abstractNode !== undefined) {
        abstractText = abstractNode.children.filter((node) => node.tag === 'AbstractText').map((node) => node.text.trim()).filter((t) => t !== '').join(' ');
      }
      if (pmid !== '') byPmid.set(pmid, { title, abstract: abstractText });
    }
    const abstracts = pmids.map((pmid) => {
      const found = byPmid.get(pmid);
      if (found === undefined) return { pmid, title: '', abstract: '', error: 'no record returned by efetch' };
      return { pmid, title: found.title, abstract: found.abstract, error: '' };
    });
    return { pmids, abstracts };
  },
});

const bibtexTool = (ctx) => define({
  safe: false,
  name: 'molbio_paper_export_bibtex',
  description: 'Export the literature library (papers.json) to a BibTeX .bib file in the workspace. Optional tag_filter exports only papers carrying one of the given tags.',
  parameters: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
      output_path: { type: 'string', description: 'Output .bib path; default: the library path with a .bib extension.' },
      tag_filter: { type: 'array', items: { type: 'string' }, description: 'Only export papers with at least one of these tags.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['output_path', 'count'],
    properties: {
      output_path: { type: 'string' },
      count: { type: 'integer' },
    },
  },
  render(value) {
    return `exported ${value.count} reference(s) to ${value.output_path}`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path);
    const bibtex = toBibtex(library.papers, args.tag_filter);
    // Never fall back to the LIBRARY path itself: a custom `file` without a
    // .json suffix used to make this replace a no-op, so the export overwrote
    // the library with BibTeX. Always derive a distinct .bib name.
    const defaultOutput = /\.json$/i.test(path) ? path.replace(/\.json$/i, '.bib') : `${path}.bib`;
    const output = args.output_path !== undefined && args.output_path !== ''
      ? workspaceFilePath(args.output_path, exec, policy?.workspaceRoot)
      : defaultOutput;
    await writeWorkspaceFile(fs, output, bibtex, policy);
    return { output_path: output, count: bibtex.trim() === '' ? 0 : library.papers.filter((paper) => args.tag_filter === undefined || args.tag_filter.length === 0 || (paper.tags !== undefined && args.tag_filter.some((tag) => paper.tags.includes(tag)))).length };
  },
});

const PROTOCOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'name', 'created_at'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    created_at: { type: 'string' },
    category: { type: 'string' },
    steps: { type: 'array', items: { type: 'string' } },
    parameters: { type: 'object', additionalProperties: true },
    source_paper_id: { type: 'string' },
  },
};

const EXPERIMENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'title', 'date', 'logged_at'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    date: { type: 'string' },
    logged_at: { type: 'string' },
    protocol_id: { type: 'string' },
    paper_ids: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
    results: { type: 'string' },
  },
};

const protocolAddTool = (ctx) => define({
  safe: false,
  name: 'molbio_protocol_add',
  description: 'Save a protocol to the protocol library (protocols.json in the workspace): name, optional category, ordered steps, a free-form parameters object, and an optional source paper id from the literature library.',
  parameters: {
    type: 'object',
    required: ['name'],
    properties: {
      name: requiredString('Protocol name (unique in the library).'),
      category: { type: 'string' },
      steps: { type: 'array', items: { type: 'string' }, description: 'Ordered protocol steps.' },
      parameters: { type: 'object', additionalProperties: true, description: 'Free-form parameters (reagent volumes, temperatures, timings).' },
      source_paper_id: { type: 'string', description: 'Paper id from molbio_paper_list, when the protocol comes from a paper.' },
      file: { type: 'string', description: 'Protocols file; default protocols.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'protocol', 'total'],
    properties: {
      file: { type: 'string' },
      protocol: PROTOCOL_SCHEMA,
      total: { type: 'integer' },
    },
  },
  render(value) {
    const lines = [`saved protocol ${value.protocol.id} "${value.protocol.name}" to ${value.file} (${value.total} total)`];
    if (value.protocol.steps !== undefined) {
      lines.push('steps:');
      value.protocol.steps.forEach((step, i) => lines.push(`  ${i + 1}. ${step}`));
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path, policy } = recordDeps(ctx, exec, args, 'protocols.json');
    const data = await loadRecords(fs, path, 'protocols');
    const protocol = addProtocol(data.protocols, args);
    await saveRecords(fs, path, data, policy);
    return { file: path, protocol, total: data.protocols.length };
  },
});

const protocolListTool = (ctx) => define({
  name: 'molbio_protocol_list',
  description: 'List the protocol library (protocols.json in the workspace).',
  parameters: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'Protocols file; default protocols.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'protocols'],
    properties: {
      file: { type: 'string' },
      protocols: { type: 'array', items: PROTOCOL_SCHEMA },
    },
  },
  render(value) {
    if (value.protocols.length === 0) return `no protocols in ${value.file}`;
    const lines = [`${value.protocols.length} protocol(s) in ${value.file}:`];
    for (const protocol of value.protocols) {
      lines.push(`- ${protocol.id}: ${protocol.name}${protocol.category !== undefined ? ` [${protocol.category}]` : ''}${protocol.steps !== undefined ? ` (${protocol.steps.length} steps)` : ''}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path } = recordDeps(ctx, exec, args, 'protocols.json');
    const data = await loadRecords(fs, path, 'protocols');
    return { file: path, protocols: data.protocols };
  },
});

const protocolUpdateTool = (ctx) => define({
  safe: false,
  name: 'molbio_protocol_update',
  description: 'Update a protocol by id (from molbio_protocol_list). Only supplied fields change; steps replace the whole step list.',
  parameters: {
    type: 'object',
    required: ['id'],
    properties: {
      id: requiredString('Protocol id to update.'),
      name: { type: 'string' },
      category: { type: 'string' },
      steps: { type: 'array', items: { type: 'string' } },
      parameters: { type: 'object', additionalProperties: true },
      source_paper_id: { type: 'string' },
      file: { type: 'string', description: 'Protocols file; default protocols.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'found', 'total'],
    properties: {
      file: { type: 'string' },
      found: { type: 'boolean' },
      protocol: PROTOCOL_SCHEMA,
      total: { type: 'integer' },
    },
  },
  render(value) {
    return value.found
      ? `updated protocol "${value.protocol.name}" in ${value.file} (${value.total} total)`
      : `no protocol with that id in ${value.file} — list ids with molbio_protocol_list`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = recordDeps(ctx, exec, args, 'protocols.json');
    const data = await loadRecords(fs, path, 'protocols');
    const protocol = updateProtocol(data.protocols, args.id, args);
    if (protocol === undefined) return { file: path, found: false, total: data.protocols.length };
    await saveRecords(fs, path, data, policy);
    return { file: path, found: true, protocol, total: data.protocols.length };
  },
});

const experimentLogTool = (ctx) => define({
  safe: false,
  name: 'molbio_experiment_log',
  description: 'Append an entry to the experiment log (experiments.json in the workspace): title, date (default today), optional protocol id, related paper ids, free-text notes and results.',
  parameters: {
    type: 'object',
    required: ['title'],
    properties: {
      title: requiredString('Experiment title.'),
      date: { type: 'string', description: 'Experiment date (YYYY-MM-DD); default today.' },
      protocol_id: { type: 'string', description: 'Protocol id from molbio_protocol_list.' },
      paper_ids: { type: 'array', items: { type: 'string' }, description: 'Related paper ids from the literature library.' },
      notes: { type: 'string' },
      results: { type: 'string' },
      file: { type: 'string', description: 'Experiments file; default experiments.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'experiment', 'total'],
    properties: {
      file: { type: 'string' },
      experiment: EXPERIMENT_SCHEMA,
      total: { type: 'integer' },
    },
  },
  render(value) {
    const e = value.experiment;
    const lines = [`logged experiment ${e.id} "${e.title}" (${e.date}) to ${value.file} (${value.total} total)`];
    if (e.protocol_id !== undefined) lines.push(`protocol: ${e.protocol_id}`);
    if (e.paper_ids !== undefined && e.paper_ids.length > 0) lines.push(`papers: ${e.paper_ids.join(', ')}`);
    if (e.results !== undefined) lines.push(`results: ${e.results}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path, policy } = recordDeps(ctx, exec, args, 'experiments.json');
    const data = await loadRecords(fs, path, 'experiments');
    const experiment = addExperiment(data.experiments, args);
    await saveRecords(fs, path, data, policy);
    return { file: path, experiment, total: data.experiments.length };
  },
});

const experimentListTool = (ctx) => define({
  name: 'molbio_experiment_list',
  description: 'List the experiment log (experiments.json in the workspace).',
  parameters: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'Experiments file; default experiments.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'experiments'],
    properties: {
      file: { type: 'string' },
      experiments: { type: 'array', items: EXPERIMENT_SCHEMA },
    },
  },
  render(value) {
    if (value.experiments.length === 0) return `no experiments logged in ${value.file}`;
    const lines = [`${value.experiments.length} experiment(s) in ${value.file}:`];
    for (const experiment of value.experiments) {
      lines.push(`- ${experiment.id}: ${experiment.date} ${experiment.title}${experiment.protocol_id !== undefined ? ` [protocol ${experiment.protocol_id}]` : ''}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path } = recordDeps(ctx, exec, args, 'experiments.json');
    const data = await loadRecords(fs, path, 'experiments');
    return { file: path, experiments: data.experiments };
  },
});

function recordDeps(ctx, exec, args, defaultFile) {
  const fs = fsService(ctx);
  const policy = resolveSandboxPolicy(ctx, exec);
  const path = recordPath(args, exec, policy?.workspaceRoot, defaultFile);
  return { fs, path, policy };
}

// ── literature assistant ────────────────────────────────────────────────────

const PAPER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'title', 'added_at'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    added_at: { type: 'string' },
    pmid: { type: 'string' },
    url: { type: 'string' },
    authors: { type: 'string' },
    year: { type: 'string' },
    journal: { type: 'string' },
    note: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
  },
};

const PAPER_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: {
    title: { type: 'string' },
    pmid: { type: 'string' },
    url: { type: 'string' },
    authors: { type: 'string' },
    year: { type: 'string' },
    journal: { type: 'string' },
    note: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
  },
};

function paperServiceDeps(ctx, exec, args) {
  const fs = ctx.get('fs');
  if (fs === undefined) throw new MolbioInputError('the filesystem service is not available in this composition; the paper library needs ctx.fs');
  const policy = resolveSandboxPolicy(ctx, exec);
  const path = libraryPath(args, exec, policy?.workspaceRoot);
  return { fs, path, policy };
}

const pubmedSearchTool = (ctx) => define({
  name: 'molbio_pubmed_search',
  description: 'Search PubMed for literature. With an NCBI API key (the api_key argument, the harness credential store under NCBI_API_KEY / MOLBIO_NCBI_API_KEY, or the environment) it queries the official E-utilities API and returns PubMed records with PMIDs, titles, journal/year, authors and DOI; without a key it falls back to the harness web-search service. Add the papers you keep to the reading library with molbio_paper_add. One query returns the PMIDs: search once with the combined terms, then fetch abstracts only for the PMIDs you will cite.',
  parameters: {
    type: 'object',
    required: ['query'],
    properties: {
      query: requiredString('Search query, e.g. "CRISPR base editing review 2024" or "site:pubmed.ncbi.nlm.nih.gov KRAS G12D".'),
      max_results: { type: 'integer', description: 'Maximum results (1-20, default 8).' },
      api_key: { type: 'string', description: 'Optional NCBI API key for the official PubMed E-utilities API. Resolution order: this argument, the harness credential store (NCBI_API_KEY / MOLBIO_NCBI_API_KEY), then the environment. Prefer the credential store: an inline key appears in the conversation transcript.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['query', 'backend', 'sources'],
    properties: {
      query: { type: 'string' },
      backend: { type: 'string', enum: ['pubmed-eutils', 'web-search'] },
      total_matches: { type: 'integer' },
      answer: { type: 'string' },
      sources: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'url'],
          properties: {
            title: { type: 'string' },
            url: { type: 'string' },
            snippet: { type: 'string' },
            pmid: { type: 'string' },
            doi: { type: 'string' },
            authors: { type: 'string' },
            journal: { type: 'string' },
            year: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    // State the credential channel in the transcript: a user who just stored a
    // key has to be able to tell that this call actually used it, and a caller
    // without one has to see why the fallback ran. Only the CHANNEL is named —
    // never a key, which never appears in a result.
    const via = value.backend === 'pubmed-eutils'
      ? ' via PubMed E-utilities (NCBI API key)'
      : ' via web search (no NCBI API key)';
    if (value.sources.length === 0) return `no results for "${value.query}"${via}`;
    const matches = value.total_matches === undefined
      ? ''
      : ` — ${value.total_matches} matching record${value.total_matches === 1 ? '' : 's'}`;
    const lines = [`results for "${value.query}"${via}${matches}:`];
    if (value.answer !== undefined) lines.push(value.answer);
    for (const source of value.sources) {
      const pmid = source.pmid !== undefined ? ` [PMID ${source.pmid}]` : '';
      lines.push(`- ${source.title}${pmid} — ${source.url}`);
      if (source.snippet !== undefined) lines.push(`  ${source.snippet}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const maxResults = args.max_results ?? 8;
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 20) {
      throw new MolbioInputError('max_results must be an integer between 1 and 20');
    }
    const web = ctx.get('web');
    const apiKey = await pubmedKey(args, ctx);
    if (apiKey !== undefined) {
      if (web === undefined || typeof web.fetch !== 'function') {
        throw new MolbioInputError('an NCBI API key was provided, but this deployment provides no web fetch capability (a composition limit, not an argument problem); the official PubMed API needs ctx.web.fetch');
      }
      const search = await eutilsRequest(web, pubmedSearchUrl(args.query, maxResults, apiKey), exec?.signal, 'PubMed esearch');
      const { ids, count } = parseEsearch(search);
      if (ids.length === 0) {
        return { query: args.query, backend: 'pubmed-eutils', total_matches: count, sources: [] };
      }
      const summary = await eutilsRequest(web, pubmedSummaryUrl(ids, apiKey), exec?.signal, 'PubMed esummary');
      const sources = parseEsummaryRecords(summary).map(esummarySource);
      return { query: args.query, backend: 'pubmed-eutils', total_matches: count, sources };
    }
    if (web === undefined) throw new MolbioInputError('the web search service is not available in this composition; molbio_pubmed_search needs ctx.web (or an NCBI API key plus ctx.web.fetch)');
    const result = await web.search({ query: args.query, maxResults }, exec?.signal);
    const sources = result.sources.map((source) => {
      const pmid = pmidFromUrl(source.url ?? '');
      return {
        title: source.title ?? '',
        url: source.url ?? '',
        ...source.snippet !== undefined && source.snippet !== '' ? { snippet: source.snippet } : {},
        ...pmid !== undefined ? { pmid } : {},
      };
    });
    return {
      query: args.query,
      backend: 'web-search',
      ...result.content !== undefined ? { answer: result.content } : {},
      sources,
    };
  },
});

const paperAddTool = (ctx) => define({
  safe: false,
  name: 'molbio_paper_add',
  description: 'Append papers to the literature library (a JSON file, default papers.json in the session workspace). Entries are deduplicated by PMID, then URL, then title+year. Takes an array of papers with at least a title; pmid/url/authors/year/journal/note/tags are optional.',
  parameters: {
    type: 'object',
    required: ['papers'],
    properties: {
      papers: { type: 'array', items: PAPER_IN_SCHEMA, description: 'Papers to add.' },
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'added', 'total'],
    properties: {
      file: { type: 'string' },
      added: { type: 'array', items: PAPER_SCHEMA },
      total: { type: 'integer' },
    },
  },
  render(value) {
    return `added ${value.added.length} paper(s); library now holds ${value.total} paper(s) in ${value.file}`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path);
    const added = addPapers(library, args.papers);
    await saveLibrary(fs, path, library, policy);
    return { file: path, added, total: library.papers.length };
  },
});

const paperListTool = (ctx) => define({
  name: 'molbio_paper_list',
  description: 'List the literature library (default papers.json in the session workspace).',
  parameters: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'papers'],
    properties: {
      file: { type: 'string' },
      papers: { type: 'array', items: PAPER_SCHEMA },
    },
  },
  render(value) {
    if (value.papers.length === 0) return `the library at ${value.file} is empty`;
    const lines = [`${value.papers.length} paper(s) in ${value.file}:`];
    for (const paper of value.papers) {
      lines.push(`- ${paper.id}: ${paper.title}${paper.year !== undefined ? ' (' + paper.year + ')' : ''}${paper.tags !== undefined && paper.tags.length > 0 ? ' [tags: ' + paper.tags.join(', ') + ']' : ''}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path);
    return { file: path, papers: library.papers };
  },
});

const paperUpdateTool = (ctx) => define({
  safe: false,
  name: 'molbio_paper_update',
  description: 'Update one paper in the literature library by id (the id is the PMID, URL, or title:year key shown by molbio_paper_list). Only the supplied fields change; tags replace the whole tag list.',
  parameters: {
    type: 'object',
    required: ['id'],
    properties: {
      id: requiredString('The paper id to update.'),
      title: { type: 'string' },
      note: { type: 'string' },
      authors: { type: 'string' },
      year: { type: 'string' },
      journal: { type: 'string' },
      url: { type: 'string' },
      tags: { type: 'array', items: { type: 'string' } },
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'found', 'total'],
    properties: {
      file: { type: 'string' },
      found: { type: 'boolean' },
      paper: PAPER_SCHEMA,
      total: { type: 'integer' },
    },
  },
  render(value) {
    if (!value.found) return `no paper with id in ${value.file} — list ids with molbio_paper_list`;
    return `updated "${value.paper.title}" in ${value.file} (${value.total} paper(s) total)`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path);
    const paper = updatePaper(library, args.id, args);
    if (paper === undefined) return { file: path, found: false, total: library.papers.length };
    await saveLibrary(fs, path, library, policy);
    return { file: path, found: true, paper, total: library.papers.length };
  },
});

const paperRemoveTool = (ctx) => define({
  safe: false,
  name: 'molbio_paper_remove',
  description: 'Remove one paper from the literature library by id (use molbio_paper_list to see ids).',
  parameters: {
    type: 'object',
    required: ['id'],
    properties: {
      id: requiredString('The paper id to remove.'),
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'removed', 'total'],
    properties: {
      file: { type: 'string' },
      removed: { type: 'boolean' },
      total: { type: 'integer' },
    },
  },
  render(value) {
    return value.removed
      ? `removed the paper; ${value.total} paper(s) remain in ${value.file}`
      : `no paper with that id in ${value.file} — list ids with molbio_paper_list`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path);
    const removed = removePaper(library, args.id);
    if (removed) await saveLibrary(fs, path, library, policy);
    return { file: path, removed, total: library.papers.length };
  },
});

// ── plugin apply ────────────────────────────────────────────────────────────

// ── v0.28.0: protein annotation (#13/#14/#21) ───────────────────────────────

const PTM_SITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'motif', 'position', 'context'],
  properties: {
    type: { type: 'string' },
    motif: { type: 'string' },
    position: { type: 'integer' },
    context: { type: 'string' },
  },
};

const proteinFeaturesTool = define({
  name: 'molbio_protein_features',
  description: 'Scan a protein for post-translational-modification motifs (N-glycosylation N-{P}-[S/T], C-mannosylation W-x-x-W, N-terminal N-myristoylation, SUMOylation [LIVFM]-K-x-E, PKA R-R-x-[S/T], CK2 [S/T]-x-x-[D/E], proline-directed [S/T]-P), SEG-style low-complexity regions from an entropy window, and composition flags (aromaticity, instability index with its stable/unstable call). Motifs are linear consensus patterns and low complexity is an entropy approximation — a match is a candidate, not evidence that the site is modified.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      window: { type: 'integer', description: 'Low-complexity entropy window in residues (4-50, default 12).' },
      entropy_threshold: { type: 'number', description: 'Entropy threshold in bits (0-4.5, default 2.2); windows below it are low complexity.' },
      max_sites: { type: 'integer', description: 'Maximum reported PTM sites (1-2000, default 200).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'ptm_sites', 'low_complexity_regions', 'composition', 'window', 'entropy_threshold', 'truncated', 'notes'],
    properties: {
      length: { type: 'integer' },
      ptm_sites: { type: 'array', items: PTM_SITE_SCHEMA },
      low_complexity_regions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end', 'length', 'entropy', 'min_window_entropy'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
            length: { type: 'integer' },
            entropy: { type: 'number' },
            min_window_entropy: { type: 'number' },
          },
        },
      },
      composition: {
        type: 'object',
        additionalProperties: false,
        required: ['aromaticity', 'instability_index', 'instability_class'],
        properties: {
          aromaticity: { type: 'number' },
          instability_index: { type: 'number' },
          instability_class: { type: 'string', enum: ['stable', 'unstable'] },
        },
      },
      window: { type: 'integer' },
      entropy_threshold: { type: 'number' },
      truncated: { type: 'boolean' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.length} aa · ${value.ptm_sites.length} PTM site(s) · ${value.low_complexity_regions.length} low-complexity region(s)`];
    if (value.ptm_sites.length === 0) lines.push('PTM sites: none matched the built-in motifs');
    else {
      lines.push('PTM sites:');
      for (const site of value.ptm_sites.slice(0, 20)) lines.push(`  ${site.position}: ${site.type} (${site.motif}) ${site.context}`);
      if (value.ptm_sites.length > 20) lines.push(`  ... ${value.ptm_sites.length - 20} more`);
    }
    if (value.low_complexity_regions.length > 0) {
      lines.push(`low-complexity regions (entropy < ${value.entropy_threshold} bits, window ${value.window}):`);
      for (const region of value.low_complexity_regions.slice(0, 10)) lines.push(`  ${region.start}-${region.end} (${region.length} aa, entropy ${region.entropy} bits)`);
    }
    lines.push(`aromaticity ${value.composition.aromaticity} · instability index ${value.composition.instability_index} (${value.composition.instability_class}; >40 is conventionally unstable)`);
    lines.push('Heuristics: linear motif matches and an entropy-window low-complexity approximation (SEG-style, not SEG); not a modification predictor.');
    return lines.join('\n');
  },
  execute(args) {
    return scanProteinFeatures(args.sequence, {
      window: args.window,
      entropyThreshold: args.entropy_threshold,
      maxSites: args.max_sites,
    });
  },
});

const SIGNAL_CANDIDATE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['cleavage_after', 'score'],
  properties: {
    cleavage_after: { type: 'integer' },
    score: { type: 'number' },
  },
};

const TM_SEGMENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'length', 'mean_hydropathy', 'peak_position'],
  properties: {
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    mean_hydropathy: { type: 'number' },
    peak_position: { type: 'integer' },
  },
};

const signalPeptideTool = (ctx) => define({
  safe: false,
  name: 'molbio_signal_peptide',
  description: 'Score N-terminal signal-peptide cleavage with the von Heijne 1986 position weights (the EMBOSS sigcleave table, eukaryote or gram-negative) and list candidate transmembrane segments with the same Kyte-Doolittle window molbio_hydropathy_plot uses. Returns the best cleavage position (residues in the signal peptide), the signal peptide itself, candidate cleavage sites above the threshold, and a score-profile SVG written to the workspace. A score above the threshold is a candidate, NOT a SignalP prediction; topology/orientation is not predicted.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      organism: { type: 'string', enum: ['eukaryote', 'gram_negative'], description: 'Which von Heijne table to use (default eukaryote).' },
      threshold: { type: 'number', description: 'Minimum score to report a cleavage site (-20 to 20, default 3.5 = EMBOSS sigcleave minweight).' },
      max_cleavage: { type: 'integer', description: 'Only score cleavage positions up to this residue (15-200, default 50; signal peptides are N-terminal).' },
      tm_window: { type: 'integer', description: 'Kyte-Doolittle window for transmembrane segments (3-51, default 19).' },
      tm_threshold: { type: 'number', description: 'Kyte-Doolittle threshold for transmembrane segments (-4.5 to 4.5, default 1.6).' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Signal-peptide score profile").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default signal-peptide.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'organism', 'threshold', 'cleavable', 'best_score', 'cleavage_after', 'scanned_to', 'window_start', 'window_end', 'signal_peptide', 'mature_sequence', 'candidates', 'transmembrane_segments', 'tm_window', 'tm_threshold', 'svg_path', 'auto_viewed', 'notes'],
    properties: {
      length: { type: 'integer' },
      organism: { type: 'string', enum: ['eukaryote', 'gram_negative'] },
      threshold: { type: 'number' },
      cleavable: { type: 'boolean' },
      best_score: { type: 'number' },
      cleavage_after: { type: 'integer' },
      scanned_to: { type: 'integer' },
      window_start: { type: 'integer' },
      window_end: { type: 'integer' },
      signal_peptide: { type: 'string' },
      mature_sequence: { type: 'string' },
      candidates: { type: 'array', items: SIGNAL_CANDIDATE_SCHEMA },
      transmembrane_segments: { type: 'array', items: TM_SEGMENT_SCHEMA },
      tm_window: { type: 'integer' },
      tm_threshold: { type: 'number' },
      svg_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.length} aa · ${value.organism} weights · threshold ${value.threshold}`];
    if (value.cleavable) {
      lines.push(`candidate signal peptide: cleavage after residue ${value.cleavage_after} (score ${value.best_score}, window ${value.window_start}-${value.window_end})`);
      lines.push(`signal peptide (${value.signal_peptide.length} aa): ${value.signal_peptide}`);
      lines.push(`mature protein starts at residue ${value.cleavage_after + 1} (${value.mature_sequence.length} aa)`);
    } else lines.push(`no cleavage site above ${value.threshold} (best score ${value.best_score} over the first ${value.scanned_to} residues)`);
    if (value.candidates.length > 1) lines.push(`other candidates: ${value.candidates.slice(1, 6).map((c) => `${c.cleavage_after} (${c.score})`).join(', ')}`);
    if (value.transmembrane_segments.length === 0) lines.push(`no candidate transmembrane segment above ${value.tm_threshold} (window ${value.tm_window})`);
    else lines.push(`candidate transmembrane segments: ${value.transmembrane_segments.map((s) => `${s.start}-${s.end} (${s.length} aa)`).join(', ')}`);
    lines.push('Heuristics: von Heijne 1986 weights and Kyte-Doolittle runs — candidates, not SignalP/TMHMM predictions; topology is not predicted.');
    lines.push(`score profile: ${value.svg_path}${value.auto_viewed ? ' (opened in the default viewer)' : ''}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    const analysis = signalPeptideAnalysis(args.sequence, {
      organism: args.organism,
      threshold: args.threshold,
      maxCleavage: args.max_cleavage,
      tmWindow: args.tm_window,
      tmThreshold: args.tm_threshold,
    });
    const { profile, ...value } = analysis;
    const svg = renderSignalPeptideProfile(analysis, { title: args.title });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'signal-peptide');
    return mergePictureOutputs({ ...value, svg_path: file, auto_viewed: viewed }, attached);
  },
});

const ANTIGENIC_REGION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'length', 'peak_position', 'peak_propensity', 'parker_mean', 'emini_mean', 'flexibility_mean'],
  properties: {
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    peak_position: { type: 'integer' },
    peak_propensity: { type: 'number' },
    parker_mean: { type: 'number' },
    emini_mean: { type: 'number' },
    flexibility_mean: { type: 'number' },
  },
};

const antigenicityTool = define({
  name: 'molbio_antigenicity',
  description: 'Rank candidate surface-exposed (antigenic) regions with the Kolaskar & Tongaonkar 1990 7-mer antigenic propensity, and report Parker hydrophilicity, Emini accessibility and Vihinen flexibility as region means. A residue is selected when its 7-mer <A(p)> reaches the protein mean (or 1.0 when that mean is at least 1.0); a region needs at least min_region_length consecutive selected residues. This is a documented propensity ranking, NOT an epitope predictor (BepiPred/NetMHC are trained models with different semantics).',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      min_region_length: { type: 'integer', description: 'Minimum consecutive selected residues for a region (1-100, default 6).' },
      max_regions: { type: 'integer', description: 'Maximum reported regions (1-200, default 20).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'window', 'mean_propensity', 'threshold', 'regions', 'parker_mean', 'emini_mean', 'flexibility_mean', 'truncated', 'notes'],
    properties: {
      length: { type: 'integer' },
      window: { type: 'integer' },
      mean_propensity: { type: 'number' },
      threshold: { type: 'number' },
      regions: { type: 'array', items: ANTIGENIC_REGION_SCHEMA },
      parker_mean: { type: 'number' },
      emini_mean: { type: 'number' },
      flexibility_mean: { type: 'number' },
      truncated: { type: 'boolean' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.length} aa · mean A(p) ${value.mean_propensity} · selection threshold ${value.threshold} · ${value.regions.length} candidate region(s)`];
    for (const region of value.regions.slice(0, 10)) {
      lines.push(`  ${region.start}-${region.end} (${region.length} aa, peak ${region.peak_propensity} at ${region.peak_position}; Parker ${region.parker_mean}, Emini ${region.emini_mean}, flexibility ${region.flexibility_mean})`);
    }
    if (value.regions.length > 10) lines.push(`  ... ${value.regions.length - 10} more`);
    lines.push('Heuristic ranking (Kolaskar-Tongaonkar 1990 propensity), not an epitope predictor; the three scales are reported separately, not combined into one score.');
    return lines.join('\n');
  },
  execute(args) {
    return antigenicityProfile(args.sequence, {
      minRegionLength: args.min_region_length,
      maxRegions: args.max_regions,
    });
  },
});
// ── v0.28.0: format interchange and sequence surgery (#10) ──────────────────

const EXPORT_FEATURE_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end'],
  properties: {
    type: { type: 'string', description: 'Feature type written to the type column (default misc_feature).' },
    start: { type: 'integer', description: '1-based inclusive start.' },
    end: { type: 'integer', description: '1-based inclusive end.' },
    strand: { type: 'integer', enum: [1, -1], description: '1 = forward (default), -1 = reverse.' },
    label: { type: 'string', description: 'Feature name; defaults to the type.' },
    gene: { type: 'string' },
    product: { type: 'string' },
    note: { type: 'string' },
    location: { type: 'string', description: 'Raw location string (e.g. join(1..10,50..60)); kept in the export.' },
    multi_part: { type: 'boolean', description: 'True when start-end is only the outer bound of a multi-part location.' },
  },
};

async function writeTextOutput(ctx, exec, path, content) {
  const fs = fsService(ctx);
  const policy = resolveSandboxPolicy(ctx, exec);
  const file = workspaceFilePath(path, exec, policy?.workspaceRoot);
  await writeWorkspaceFile(fs, file, content, policy);
  return file;
}

const featureExportTool = (ctx) => define({
  safe: (args) => args.output_path === undefined || args.output_path === '',
  name: 'molbio_feature_export',
  description: 'Export a plasmid/genome annotation as GFF3, BED or CSV, with each format\'s coordinate convention kept explicit: GFF3 and CSV are 1-based inclusive, BED is 0-based half-open (start-1 .. end). Features come from a .dna/.gb file (source_path) or from an inline sequence plus a features array. Multi-part features are written as their OUTER span with the raw location preserved; CDS phase is NOT computed (the transcript frame is not modelled), so that column is \'.\'. Writes the file when output_path is given and returns the text either way.',
  parameters: {
    type: 'object',
    properties: {
      source_path: { type: 'string', description: 'Path to a .dna/.gb/.gbk file whose features are exported (alternative to sequence + features).' },
      sequence: { type: 'string', description: 'Inline sequence (used with features when no source_path is given).' },
      features: { type: 'array', items: EXPORT_FEATURE_IN_SCHEMA, description: 'Features to export (1-based inclusive); required with an inline sequence.' },
      format: { type: 'string', enum: ['gff3', 'bed', 'csv'], description: 'Output format (required).' },
      output_path: { type: 'string', description: 'Optional file path; when omitted the content is returned inline only.' },
    },
    required: ['format'],
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['format', 'coordinate_system', 'count', 'content', 'saved_to', 'notes'],
    properties: {
      format: { type: 'string', enum: ['gff3', 'bed', 'csv'] },
      coordinate_system: { type: 'string' },
      count: { type: 'integer' },
      content: { type: 'string' },
      saved_to: { type: 'string' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`exported ${value.count} feature(s) as ${value.format} (${value.coordinate_system})`];
    for (const line of value.content.split('\n').filter((line) => line !== '').slice(0, 4)) lines.push(`  ${line.length > 160 ? line.slice(0, 160) + '…' : line}`);
    if (value.saved_to !== '') lines.push(`written to ${value.saved_to}`);
    else lines.push('content returned inline (no output_path given)');
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args, 'source_path');
    const features = args.features ?? vector.features;
    if (features.length === 0) throw new MolbioInputError('no features to export; pass a file with annotations or a features array');
    const result = exportFeatures({ name: vector.name, sequence: vector.sequence, features, format: args.format });
    const savedTo = args.output_path === undefined || args.output_path === '' ? '' : await writeTextOutput(ctx, exec, args.output_path, result.content);
    return { ...result, saved_to: savedTo };
  },
});

const sequenceEditTool = (ctx) => define({
  safe: (args) => args.output_path === undefined || args.output_path === '',
  name: 'molbio_sequence_edit',
  description: 'Edit a DNA sequence: rotate (circular), insert, delete, replace, split or join (with an optional exact overlap). All coordinates are 1-based inclusive; insert.position and split.position count the bases kept before the cut (0 = prepend, length = append). Optionally write the result(s) as FASTA. Features are NOT remapped — re-export annotations against the new coordinates if an edit moves them.',
  parameters: {
    type: 'object',
    properties: {
      source_path: { type: 'string', description: 'Path to a .dna/.gb/.fa file (alternative to sequence).' },
      sequence: { type: 'string', description: 'Inline DNA sequence (alternative to source_path).' },
      operation: { type: 'string', enum: ['rotate', 'insert', 'delete', 'replace', 'split', 'join'], description: 'Which edit to perform (required).' },
      position: { type: 'integer', description: 'rotate: the 1-based base that becomes base 1. insert: bases kept before the insertion (0..length). split: split after this base.' },
      start: { type: 'integer', description: 'delete/replace: 1-based inclusive start.' },
      end: { type: 'integer', description: 'delete/replace: 1-based inclusive end.' },
      inserted: { type: 'string', description: 'insert: the sequence to insert.' },
      replacement: { type: 'string', description: 'replace: the replacement sequence.' },
      join_with: { type: 'string', description: 'join: the second sequence.' },
      overlap: { type: 'integer', description: 'join: exact suffix/prefix overlap to merge (0-…, default 0).' },
      name: { type: 'string', description: 'FASTA record name (default edited).' },
      output_path: { type: 'string', description: 'Optional FASTA output path; split writes one record per part.' },
    },
    required: ['operation'],
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['operation', 'input_length', 'output_length', 'sequences', 'saved_to', 'notes'],
    properties: {
      operation: { type: 'string', enum: ['rotate', 'insert', 'delete', 'replace', 'split', 'join'] },
      input_length: { type: 'integer' },
      output_length: { type: 'integer' },
      sequences: { type: 'array', items: { type: 'string' } },
      saved_to: { type: 'string' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.operation}: ${value.input_length} bp → ${value.sequences.length === 1 ? value.output_length + ' bp' : value.sequences.length + ' parts'}`];
    value.sequences.forEach((sequence, index) => {
      lines.push(value.sequences.length === 1 ? sequence : `part ${index + 1} (${sequence.length} bp): ${sequence}`);
    });
    if (value.saved_to !== '') lines.push(`written to ${value.saved_to}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args, 'source_path');
    const result = editSequence({
      sequence: vector.sequence,
      operation: args.operation,
      position: args.position,
      start: args.start,
      end: args.end,
      inserted: args.inserted,
      replacement: args.replacement,
      joinWith: args.join_with,
      overlap: args.overlap,
    });
    let savedTo = '';
    if (args.output_path !== undefined && args.output_path !== '') {
      const stem = sanitizeFastaName(args.name ?? 'edited');
      const records = result.sequences.map((sequence, index) => `>${stem}${result.sequences.length > 1 ? `_part${index + 1}` : ''} (${args.operation})\n${wrapFasta(sequence)}`).join('');
      savedTo = await writeTextOutput(ctx, exec, args.output_path, records);
    }
    return { ...result, saved_to: savedTo };
  },
});

function sanitizeFastaName(value) {
  return String(value).trim().replace(/[\s]+/g, '_') || 'edited';
}

function wrapFasta(sequence) {
  const lines = [];
  for (let i = 0; i < sequence.length; i += 70) lines.push(sequence.slice(i, i + 70));
  return lines.join('\n') + '\n';
}

// ── v0.28.0: sequencing read sets (#27/#31) ─────────────────────────────────

const READ_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sequence'],
  properties: {
    name: { type: 'string', description: 'Read name (default readN).' },
    sequence: { type: 'string', description: 'Read bases (IUPAC DNA).' },
    qualities: { type: 'array', items: { type: 'number' }, description: 'Optional per-base Phred qualities (0-100).' },
  },
};

async function readSequencingInputs(ctx, exec, args) {
  const reads = [];
  for (const path of args.paths ?? []) {
    const bytes = await readFileBytes(ctx, exec, path);
    const lower = String(path).toLowerCase();
    // A multi-record FASTA is a read SET, not a malformed trace: expand it into
    // one named read per record so a file can be handed over as-is.
    if (lower.endsWith('.fasta') || lower.endsWith('.fa') || lower.endsWith('.fna')) {
      const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
      const entries = text.trimStart().startsWith('>') ? parseFasta(text) : [];
      if (entries.length > 1) {
        for (const entry of entries) reads.push({ name: entry.id, sequence: normalizeSequence(entry.sequence, `read ${entry.id}`) });
        continue;
      }
    }
    const trace = readTraceFromBytes(bytes, path);
    const name = String(path).split(/[\\/]/).pop().replace(/\.[^.]*$/, '') || 'read';
    reads.push({ name, sequence: trace.bases, qualities: trace.qualities });
  }
  for (const read of args.reads ?? []) reads.push(read);
  if (reads.length === 0) throw new MolbioInputError('provide paths (sequencing files) and/or an inline reads array');
  return reads;
}

const ASSEMBLED_READ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'orientation', 'start', 'end', 'length', 'trimmed_bases', 'overlap_left', 'overlap_right', 'mismatches'],
  properties: {
    name: { type: 'string' },
    orientation: { type: 'string', enum: ['forward', 'reverse'] },
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    trimmed_bases: { type: 'integer' },
    overlap_left: { type: 'integer' },
    overlap_right: { type: 'integer' },
    mismatches: { type: 'integer' },
  },
};

const UNPLACED_READ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'reason'],
  properties: {
    name: { type: 'string' },
    reason: { type: 'string' },
  },
};

const sangerAssembleTool = (ctx) => define({
  safe: (args) => args.output_path === undefined || args.output_path === '',
  name: 'molbio_sanger_assemble',
  description: 'Assemble a handful of Sanger reads (1-24 .ab1/.seq/.fasta files, or inline reads) into one quality-weighted consensus contig by greedy overlap-layout. Each read is tried in both orientations; quality trimming (default Phred 20 at the ends), overlap length/mismatch limits and exact-overlap circular closure (opt-in) are configurable. Reports every read\'s placement, coverage, conflicts and any unplaced read, and can write the contig as FASTA. This is not a genome assembler and does not merge paired-end reads.',
  parameters: {
    type: 'object',
    properties: {
      paths: { type: 'array', items: { type: 'string' }, description: 'Sequencing files: .ab1 (with qualities), .seq/.txt/.fasta (plain bases).' },
      reads: { type: 'array', items: READ_IN_SCHEMA, description: 'Inline reads (alternative or in addition to paths).' },
      name: { type: 'string', description: 'Contig name (default contig).' },
      min_overlap: { type: 'integer', description: 'Minimum acceptable overlap in bases (5-500, default 20).' },
      max_overlap: { type: 'integer', description: 'Longest overlap tested (min_overlap-2000, default 250).' },
      max_mismatch_fraction: { type: 'number', description: 'Mismatch fraction allowed inside an overlap (0-0.5, default 0.1).' },
      trim_quality: { type: 'number', description: 'Trim read ends below this Phred value (0-60, default 20; 0 disables).' },
      circular: { type: 'boolean', description: 'Try exact-overlap circular closure of the finished contig (default false).' },
      output_path: { type: 'string', description: 'Optional FASTA output path for the contig.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'sequence', 'length', 'read_count', 'placed_count', 'coverage_mean', 'coverage_min', 'conflicts', 'conflict_positions', 'circular_requested', 'circularized', 'circular_overlap', 'reads', 'unplaced', 'saved_to', 'notes'],
    properties: {
      name: { type: 'string' },
      sequence: { type: 'string' },
      length: { type: 'integer' },
      read_count: { type: 'integer' },
      placed_count: { type: 'integer' },
      coverage_mean: { type: 'number' },
      coverage_min: { type: 'integer' },
      conflicts: { type: 'integer' },
      conflict_positions: { type: 'array', items: { type: 'integer' } },
      circular_requested: { type: 'boolean' },
      circularized: { type: 'boolean' },
      circular_overlap: { type: 'integer' },
      reads: { type: 'array', items: ASSEMBLED_READ_SCHEMA },
      unplaced: { type: 'array', items: UNPLACED_READ_SCHEMA },
      saved_to: { type: 'string' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.name}: ${value.length} bp from ${value.placed_count}/${value.read_count} read(s) · coverage ${value.coverage_mean}× (min ${value.coverage_min}×) · ${value.conflicts} conflict(s)`];
    for (const read of value.reads) lines.push(`  ${read.name} ${read.orientation} ${read.start}-${read.end} (${read.length} bp, overlaps ${read.overlap_left}/${read.overlap_right}, ${read.mismatches} mismatch(es), ${read.trimmed_bases} trimmed)`);
    if (value.unplaced.length > 0) lines.push(`unplaced: ${value.unplaced.map((read) => `${read.name} (${read.reason})`).join('; ')}`);
    if (value.circular_requested) lines.push(value.circularized ? `circularized by removing a ${value.circular_overlap} bp exact end overlap` : 'circular closure requested but no acceptable end overlap was found');
    if (value.saved_to !== '') lines.push(`contig written to ${value.saved_to}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const reads = await readSequencingInputs(ctx, exec, args);
    const result = assembleReads(reads, {
      name: args.name,
      minOverlap: args.min_overlap,
      maxOverlap: args.max_overlap,
      maxMismatchFraction: args.max_mismatch_fraction,
      trimQuality: args.trim_quality,
      circular: args.circular,
    });
    const savedTo = args.output_path === undefined || args.output_path === ''
      ? ''
      : await writeTextOutput(ctx, exec, args.output_path, `>${sanitizeFastaName(result.name)}\n${wrapFasta(result.sequence)}`);
    return { ...result, saved_to: savedTo };
  },
});

const VARIANT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'position', 'ref', 'alt', 'length'],
  properties: {
    kind: { type: 'string', enum: ['mismatch', 'deletion', 'insertion'] },
    position: { type: 'integer' },
    end: { type: 'integer' },
    ref: { type: 'string' },
    alt: { type: 'string' },
    length: { type: 'integer' },
  },
};

const ALLELE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['signature', 'label', 'count', 'frequency', 'variants', 'variant_count', 'edited_from', 'edited_to', 'effect', 'protein_change', 'representative', 'mean_identity'],
  properties: {
    signature: { type: 'string' },
    label: { type: 'string' },
    count: { type: 'integer' },
    frequency: { type: 'number' },
    variants: { type: 'array', items: VARIANT_SCHEMA },
    variant_count: { type: 'integer' },
    edited_from: { type: 'integer' },
    edited_to: { type: 'integer' },
    effect: { type: 'string', enum: ['wild_type', 'silent', 'missense', 'nonsense', 'frameshift', 'in_frame_indel', 'outside_cds', 'not_evaluated'] },
    protein_change: { type: 'string' },
    representative: { type: 'string' },
    mean_identity: { type: 'number' },
  },
};

const editingOutcomeTool = (ctx) => define({
  name: 'molbio_editing_outcome',
  description: 'Cluster ALL reads against the reference in ONE call and report each allele\'s frequency and (inside an optional CDS) its protein effect — do not call this once per read and do not re-derive the effect with molbio_translate, a script, or a shell command; the result already carries frameshift/missense/nonsense/silent/in_frame_indel. Pass every read in `reads` as [{name, sequence}] with sequences copied exactly (or pass `paths` for .ab1/.seq/.fasta files instead of retyping them), and pass the COMPLETE reference molecule in `reference` — not the CDS and not one of the reads; `cds_start`/`cds_end` are 1-based inclusive coordinates ON that reference. Reads align in both orientations; reads below the identity/span thresholds are reported as unaligned rather than forced into an allele. Frequencies are fractions of the ALIGNED reads (read-fraction clustering, NOT TIDE peak decomposition). A `wild_type` allele means a read identical to the reference; if you expected wild-type reads and none appear, check that `reference` is the full molecule. One call answers the whole read set: the CDS effect is already classified, so a translate pass, a shell script or a per-allele re-call adds nothing. Read fidelity decides the answer: prefer `paths`, and if you retype a sequence check its length against the reference first — one missing base turns a 3 bp in-frame deletion into a frameshift.',
  parameters: {
    type: 'object',
    properties: {
      paths: { type: 'array', items: { type: 'string' }, description: 'Sequencing files (.ab1/.seq/.fasta); prefer this over retyping inline sequences when the reads are files.' },
      reads: { type: 'array', items: READ_IN_SCHEMA, description: 'Inline reads; each item needs sequence (IUPAC DNA, copied exactly) and accepts name/qualities. Pass all reads in one call.' },
      reference: { type: 'string', description: 'The COMPLETE reference molecule (alternative to reference_path), not the CDS; cds_start/cds_end index into it.' },
      reference_path: { type: 'string', description: 'Path to the reference .dna/.gb/.fa file.' },
      circular: { type: 'boolean', description: 'Treat the reference as circular (default true); pass false for a linear amplicon, because the wrong topology misplaces reads that span the ends.' },
      min_frequency: { type: 'number', description: 'Omit alleles below this aligned-read fraction (0-1, default 0.01).' },
      identity_threshold: { type: 'number', description: 'Minimum alignment identity for a read to count (0-1, default 0.6).' },
      cds_start: { type: 'integer', description: 'Optional CDS start (1-based inclusive) ON the reference; give both cds_start and cds_end or neither.' },
      cds_end: { type: 'integer', description: 'Optional CDS end (1-based inclusive) ON the reference.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['reference_length', 'circular', 'total_reads', 'aligned_reads', 'unaligned_reads', 'unaligned', 'alleles', 'allele_count', 'cds_start', 'cds_end', 'notes'],
    properties: {
      reference_length: { type: 'integer' },
      circular: { type: 'boolean' },
      total_reads: { type: 'integer' },
      aligned_reads: { type: 'integer' },
      unaligned_reads: { type: 'integer' },
      unaligned: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'identity'], properties: { name: { type: 'string' }, identity: { type: 'number' } } } },
      alleles: { type: 'array', items: ALLELE_SCHEMA },
      allele_count: { type: 'integer' },
      cds_start: { type: 'integer' },
      cds_end: { type: 'integer' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.aligned_reads}/${value.total_reads} read(s) aligned to a ${value.reference_length} bp ${value.circular ? 'circular' : 'linear'} reference · ${value.allele_count} allele(s)`];
    for (const allele of value.alleles) {
      const span = allele.edited_from === 0 ? '' : ` @${allele.edited_from}-${allele.edited_to}`;
      lines.push(`  ${(allele.frequency * 100).toFixed(1)}% (${allele.count}) ${allele.label}${span}${allele.effect === 'not_evaluated' ? '' : ` → ${allele.effect}${allele.protein_change === '' ? '' : ' ' + allele.protein_change}`}`);
    }
    if (value.unaligned_reads > 0) lines.push(`${value.unaligned_reads} read(s) did not align (${value.unaligned.map((read) => `${read.name} ${read.identity}%`).join(', ')})`);
    lines.push('Read-fraction clustering, not TIDE: mixed Sanger peaks are not decomposed; frequencies are fractions of the aligned reads.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args, 'reference_path');
    const reads = await readSequencingInputs(ctx, exec, args);
    return callEditingOutcomes(reads, vector.sequence, {
      circular: args.circular,
      minFrequency: args.min_frequency,
      identityThreshold: args.identity_threshold,
      cdsStart: args.cds_start,
      cdsEnd: args.cds_end,
    });
  },
});

// ── prompt guidance ─────────────────────────────────────────────────────────
//
// Routing and cross-tool rules ONLY. What a tool does, what its arguments mean
// and which model or table it uses live in that tool's own description, so each
// rule belongs in exactly one place. test/prompt.mjs enforces the split: it
// fails on a registered tool this list never names, on a release marker such as
// "(v19)", on a span copied from a tool description, on an over-long line, and
// on a section over its character budget.

const PROMPT_SECTION = [
  'Molecular-biology tools (dsh-molbio-tools) are available with the molbio_* prefix. Route by the question being asked: each tool description carries its arguments, its model and its limits, so read it before filling parameters.',
  '',
  '## Route by question',
  '- sequence basics — reverse complement, GC, translation and ORFs, where enzymes cut: molbio_reverse_complement, molbio_gc_content, molbio_translate, molbio_restriction_sites.',
  '- enzymes — catalog entry and cut geometry, Dam/Dcm blocking, two-enzyme plans: molbio_enzyme_lookup, molbio_methylation_check, molbio_double_digest.',
  '- primers — automatic pair design, a qPCR pair across an exon junction, Tm, red-flag screen: molbio_design_primers, molbio_design_intron_primers, molbio_primer_tm, molbio_primer_check.',
  '- probe assays and multiplexing — hydrolysis probe with an ordering CSV, several pairs in one tube: molbio_design_taqman, molbio_multiplex_check.',
  '- thermodynamics of one exact duplex: molbio_duplex_thermo.',
  '- qPCR numbers and bench math — Ct to fold change, standard curve, fluorescence curves/melt peaks/plate setup, dilutions and molarity: molbio_qpcr_analysis, molbio_qpcr_efficiency, molbio_qpcr_curve, molbio_lab_math.',
  '- plasmids — open a GenBank text or a SnapGene .dna file, draw and annotate the map: molbio_parse_genbank, molbio_parse_snapgene, molbio_plasmid_map_file, molbio_plasmid_map.',
  '- cloning — unique cutters, restriction or Gibson simulation, Golden Gate, tails on primers: molbio_unique_cutters, molbio_clone_simulate, molbio_golden_gate, molbio_clone_primers.',
  '- mutagenesis — QuickChange-style primers, add or drop a site without changing the protein: molbio_mutagenesis_primers, molbio_silent_site_mutagenesis.',
  '- sequencing — verify a trace against the reference, assemble reads into a contig, classify editing outcomes: molbio_verify_sanger, molbio_sanger_assemble, molbio_editing_outcome.',
  '- proteins — properties and charge curve, peptide digest, codon optimisation, wheel, hydropathy: molbio_protein_props, molbio_protein_charge, molbio_peptide_digest, molbio_codon_optimize, molbio_helical_wheel, molbio_hydropathy_plot.',
  '- protein annotation — PTM motifs and low-complexity regions, signal peptide, antigenicity: molbio_protein_features, molbio_signal_peptide, molbio_antigenicity.',
  '- figures — experiment-data charts, expected gel: molbio_plot, molbio_virtual_gel.',
  '- alignments — pairwise, multiple, conservation, consensus and column trimming, logo, dotplot: molbio_align, molbio_msa_align, molbio_conservation, molbio_alignment_postprocess, molbio_sequence_logo, molbio_dotplot.',
  '- CRISPR guide candidates with off-target search: molbio_grna_design.',
  '- files — FASTA/FASTQ stats and conversion, read QC, trimming, vector/adapter screen: molbio_fasta_fastq, molbio_fastq_qc, molbio_fastq_trim, molbio_contamination_screen.',
  '- batch and formats — one table for a whole directory, region extraction, feature export (GFF3/BED/CSV), sequence surgery: molbio_batch_analyze, molbio_extract_region, molbio_feature_export, molbio_sequence_edit.',
  '- predictions over a sequence — in-silico PCR and expected bands, composition and CpG islands, phylogeny, codon usage: molbio_pcr_simulate, molbio_gc_composition, molbio_phylogenetic_tree, molbio_codon_usage.',
  '- literature and records — search, abstracts, BibTeX, reading library, protocols, experiment log: molbio_pubmed_search, molbio_pubmed_abstract, molbio_paper_export_bibtex, molbio_paper_add, molbio_paper_list, molbio_paper_update, molbio_paper_remove, molbio_protocol_add, molbio_protocol_list, molbio_protocol_update, molbio_experiment_log, molbio_experiment_list.',
  '',
  '## Hard rules',
  '1. Coordinates, feature positions and insert orientation come from tool output. Never re-derive them by reasoning, and never rebuild a feature list by hand.',
  '2. Call a tool once with all the input it takes — every read, every allele, every row. Do not re-call it per record, and do not recompute what it already returned with another tool, a script or a shell command.',
  '3. Files a tool writes (SVG, PNG, CSV, FASTA, GenBank) are reported by path — but a path is not the answer: state the numbers the tool computed (sizes, counts, quality, verdict) in the reply too. Do not reproduce file content; when one run writes several, pass auto_view: false and list the paths.',
  '4. Image tools auto-open their SVG (auto_viewed reports it); tell the user it opened. png_path writes a PNG for read_image; attach_image shows it to you. Never claim to have seen a picture unless one of those delivered it.',
  '5. Estimates stay labelled as estimates: Tm (SantaLucia-1998 nearest-neighbour), pI, A280, GRAVY, and every heuristic ranking (guide score, antigenicity, signal peptide, hydropathy peaks). Never present them as SignalP/TMHMM/BepiPred/BLAST/TIDE output.',
  '6. Positions are 1-based inclusive unless the tool or format says otherwise: GFF3 is 1-based inclusive, BED is 0-based half-open, and molbio_feature_export reports which one it wrote.',
  '7. A MolbioInputError that names an argument: fix that argument and retry. One that says a service or network failed is not an argument problem — retry the same call later, never recompute the biology by hand.',
  '8. Skip a tool call for a conceptual or literature-only question: these tools compute on real input, they are not needed to explain a method.',
  '',
  '## Conventions',
  '- Prefer a *_path argument over retyping a sequence; workspace files are the normal input.',
  '- When the numbers are already in a file, pass data_path with columns naming the roles. Do not retype a column into a call.',
  '- The reading library, protocols and experiments persist in papers.json, protocols.json and experiments.json in the workspace; every other tool is a pure computation.',
  '- Literature tools need the network: molbio_pubmed_search uses E-utilities when it has an NCBI key (api_key, credential store or environment) and otherwise falls back to the harness search.',
  '- Report numbers at the precision the tool returns, with units, and say which model produced them when it matters.',
].join('\n');

export function apply(ctx) {
  ctx.systemPrompt.section({
    name: 'tool:molbio',
    order: 110,
    text: PROMPT_SECTION,
  });
  const tools = [
    reverseComplementTool,
    gcTool,
    translateTool,
    restrictionTool,
    enzymeLookupTool,
    primerTmTool,
    primerCheckTool,
    duplexThermoTool,
    qpcrTool,
    qpcrCurveTool,
    labMathTool,
    designPrimersTool,
    intronPrimersTool(ctx),
    taqmanTool(ctx),
    multiplexTool,
    methylationTool,
    doubleDigestTool,
    parseGenbankTool(ctx),
    plasmidMapTool(ctx),
    parseSnapgeneTool(ctx),
    plasmidMapFileTool(ctx),
    uniqueCuttersTool(ctx),
    cloneSimulateTool(ctx),
    goldenGateTool(ctx),
    clonePrimersTool(ctx),
    mutagenesisTool,
    silentSiteTool,
    verifySangerTool(ctx),
    proteinPropsTool,
    proteinChargeTool(ctx),
    peptideDigestTool,
    codonOptimizeTool,
    helicalWheelTool(ctx),
    hydropathyTool(ctx),
    qpcrEfficiencyTool(ctx),
    plotTool(ctx),
    virtualGelTool(ctx),
    alignTool(ctx),
    msaAlignTool(ctx),
    conservationTool(ctx),
    alignmentPostprocessTool(ctx),
    sequenceLogoTool(ctx),
    grnaDesignTool(ctx),
    fastaFastqTool(ctx),
    batchAnalyzeTool(ctx),
    fastqQcTool(ctx),
    contaminationScreenTool(ctx),
    fastqTrimTool(ctx),
    codonUsageTool,
    phylogeneticTreeTool(ctx),
    pcrSimulateTool(ctx),
    gcCompositionTool(ctx),
    dotplotTool(ctx),
    extractRegionTool(ctx),
    pubmedAbstractTool(ctx),
    bibtexTool(ctx),
    protocolAddTool(ctx),
    protocolListTool(ctx),
    protocolUpdateTool(ctx),
    experimentLogTool(ctx),
    experimentListTool(ctx),
    pubmedSearchTool(ctx),
    paperAddTool(ctx),
    paperListTool(ctx),
    paperUpdateTool(ctx),
    paperRemoveTool(ctx),
    proteinFeaturesTool,
    signalPeptideTool(ctx),
    antigenicityTool,
    featureExportTool(ctx),
    sequenceEditTool(ctx),
    sangerAssembleTool(ctx),
    editingOutcomeTool(ctx),
  ];
  for (const tool of tools) ctx.tools.register(tool);
}
