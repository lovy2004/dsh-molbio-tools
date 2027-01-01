// dsh-molbio-tools/tools/workspace.mjs — session workspace I/O helpers.

import { MolbioInputError } from '../lib.mjs';
import { workspaceFilePath, writeWorkspaceFile } from '../papers.mjs';
import { openDefaultViewer } from '../view.mjs';

/**
 * Write exact bytes into the session workspace through the sandboxed fs seam.
 *
 * DSH 0.4.1-alpha.1 requires `writeBytes`'s third argument to be an
 * FsWriteOptions object (`{ createMode }`); passing the session's sandboxPolicy
 * as the fifth argument keeps this write under the same fence as every other
 * mutation. A provider that still cannot store bytes fails loudly (the
 * png_path contract), never silently writes text nor bypasses the seam.
 */
async function writeWorkspaceBytes(ctx, exec, path, data) {
  const fs = fsService(ctx);
  const policy = resolveSandboxPolicy(ctx, exec);
  const file = workspaceFilePath(path, exec, policy?.workspaceRoot);
  try {
    if (typeof fs.writeBytes !== 'function') {
      throw new Error('the filesystem provider does not implement writeBytes (DSH 0.4.1-alpha.1 or newer is required)');
    }
    const target = await fs.resolve(file);
    await fs.writeBytes(target, data, { createMode: 0o644 }, undefined, policy);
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
  try {
    const target = await fs.resolve(workspaceFilePath(path, exec, policy?.workspaceRoot), { signal: exec?.signal });
    return await fs.readBytes(target, exec?.signal, MAX_DNA_BYTES);
  } catch (error) {
    throw new MolbioInputError(`could not read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function writeTextOutput(ctx, exec, path, content) {
  const fs = fsService(ctx);
  const policy = resolveSandboxPolicy(ctx, exec);
  const file = workspaceFilePath(path, exec, policy?.workspaceRoot);
  await writeWorkspaceFile(fs, file, content, policy);
  return file;
}

function sanitizeFastaName(value) {
  return String(value).trim().replace(/[\s]+/g, '_') || 'edited';
}

function wrapFasta(sequence) {
  const lines = [];
  for (let i = 0; i < sequence.length; i += 70) lines.push(sequence.slice(i, i + 70));
  return lines.join('\n') + '\n';
}

export { writeWorkspaceBytes, autoViewWritten, MAX_DNA_BYTES, resolveSandboxPolicy, fsService, readFileBytes, writeTextOutput, sanitizeFastaName, wrapFasta };
