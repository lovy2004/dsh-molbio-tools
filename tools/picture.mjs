// dsh-molbio-tools/tools/picture.mjs — picture/SVG output helpers.

import { MolbioInputError } from '../lib.mjs';
import { workspaceFilePath, writeWorkspaceFile } from '../papers.mjs';
import { renderSvgToPng } from '../svgpng.mjs';
import { openDefaultViewer } from '../view.mjs';
import { fsService, resolveSandboxPolicy, writeWorkspaceBytes } from './workspace.mjs';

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
  // Every other write parameter in this plugin treats an empty string as
  // "not supplied". `??` alone let output_path:'' through, which resolved to
  // the workspace directory instead of the deterministic default file name.
  const outputPath = typeof args.output_path === 'string' && args.output_path !== '' ? args.output_path : svgFileName(defaultName);
  const file = workspaceFilePath(outputPath, exec, policy?.workspaceRoot);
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

export { withPictureOutputs, svgFileName, writeSvgFile };
