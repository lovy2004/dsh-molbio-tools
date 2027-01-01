/**
 * dsh-molbio-tools/benchmark/tools.mjs
 *
 * Load the plugin's registered tools and RUN one offline, in memory.
 *
 * The benchmark needs three things from the plugin, and all three have to agree
 * with `test/smoke.mjs` or the offline score would be measuring a different
 * program than the shipped one:
 *
 *  1. the tool definitions as the plugin registers them (same mock registry
 *     shape, so a definition that only mounts in the real harness still shows
 *     up here the same way);
 *  2. a `ctx` with the service seams the tools reach for — `fs`, `web`,
 *     `sandboxPolicy`, `systemPrompt` — with `get()` answering `undefined` for
 *     everything else, exactly like a bare composition;
 *  3. a workspace rooted at a scratch directory, because the `output_path` /
 *     `save_path` tools resolve relative paths against the session workspace
 *     and the benchmark must not litter the package.
 */

import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

import * as plugin from '../index.mjs';

/**
 * The in-memory key for a workspace path.
 *
 * Keyed by `resolve()` rather than by string concatenation: the plugin resolves
 * a tool argument through `fs.resolve()` and the host's Windows filesystem
 * provider normalizes separators (`C:/x/y` becomes `C:\x\y`), so a seam that
 * keyed on the literal argument would answer ENOENT for a file it is holding.
 * `resolve` is the same normalization, so the two agree by construction.
 */
function key(path) {
  return resolve(String(path));
}

/**
 * A workspace-backed `fs` seam with the surface the plugin uses.
 *
 * Deliberately thin: `readBytes`/`writeText`/`writeBytes`/`writeFile`/`stat`/
 * `resolve` are what the tools call. Text and bytes are both held as
 * `Uint8Array` so a `.dna` fixture and a plain `.txt` travel the same path.
 */
export function createMemFs(workspaceRoot) {
  const files = new Map();
  return {
    workspaceRoot,
    files,
    async resolve(path) {
      return { path: key(path) };
    },
    async stat(target) {
      const value = files.get(key(target.path));
      if (value !== undefined) return { type: 'file', size: value.length };
      const prefix = key(target.path) + sep;
      for (const file of files.keys()) {
        if (file.startsWith(prefix)) return { type: 'directory' };
      }
      return undefined;
    },
    async listDir(target) {
      const dir = key(target.path);
      const prefix = dir.endsWith(sep) ? dir : dir + sep;
      const entries = new Map();
      for (const [file, value] of files) {
        if (!file.startsWith(prefix)) continue;
        const rest = file.slice(prefix.length);
        if (rest === '') continue;
        const parts = rest.split(sep);
        const name = parts[0];
        if (!entries.has(name)) {
          entries.set(name, {
            name,
            type: parts.length > 1 ? 'directory' : 'file',
            target: { path: join(dir, name) },
            ...parts.length > 1 ? {} : { size: value.length },
          });
        }
      }
      return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
    },
    async readText(target) {
      const value = files.get(key(target.path));
      if (value === undefined) throw new Error(`ENOENT: ${target.path}`);
      return new TextDecoder().decode(value);
    },
    async readBytes(target) {
      const value = files.get(key(target.path));
      if (value === undefined) throw new Error(`ENOENT: ${target.path}`);
      return value;
    },
    async writeText(target, content) {
      files.set(key(target.path), new TextEncoder().encode(content));
      return { version: 1 };
    },
    async writeBytes(target, data) {
      files.set(key(target.path), data);
      return { version: 1 };
    },
    async writeFile(target, content) {
      files.set(key(target.path), content instanceof Uint8Array ? content : new TextEncoder().encode(content));
      return { version: 1 };
    },
  };
}

/**
 * Register the plugin against a mock registry and return runnable tools.
 *
 * @param {{workspaceRoot: string, fs?: object, web?: object}} options
 * @returns {{byName: Map<string, object>, names: string[], memFs: object, workspaceRoot: string,
 *            run: (name: string, args?: object) => Promise<unknown>}}
 */
export function loadTools(options = {}) {
  const workspaceRoot = options.workspaceRoot ?? resolve(tmpdir(), 'molbio-bench');
  const memFs = options.fs ?? createMemFs(workspaceRoot);

  const registered = [];
  const services = new Map();
  if (options.web !== undefined) services.set('web', options.web);
  // The tools write through `ctx.fs` carrying the session sandbox policy, so
  // the seam has to answer with a policy object rather than undefined —
  // otherwise every writing tool would take its "no policy" branch.
  services.set('sandboxPolicy', {
    resolve() {
      return { workspaceRoot, mode: 'workspace-write' };
    },
  });

  const mockCtx = {
    systemPrompt: { section() {} },
    get(name) {
      if (name === 'fs') return memFs;
      return services.get(name);
    },
    tools: {
      register(definition) {
        registered.push(definition);
      },
    },
  };

  plugin.apply(mockCtx);

  const byName = new Map(registered.map((tool) => [tool.name, tool]));
  const exec = { agent: { session: { header: { cwd: workspaceRoot } } } };

  return {
    byName,
    names: [...byName.keys()].sort(),
    memFs,
    workspaceRoot,
    /**
     * Run one tool and return its output value.
     *
     * @param {string} name the `molbio_*` tool name.
     * @param {object} [args] validated arguments.
     * @returns {Promise<unknown>} the tool's output value.
     */
    async run(name, args = {}) {
      const tool = byName.get(name);
      if (tool === undefined) throw new Error(`benchmark: no such tool "${name}"`);
      return await tool.execute(args, exec);
    },
    /** The text projection a model would read for this result. */
    render(name, args, value) {
      const tool = byName.get(name);
      if (tool === undefined) throw new Error(`benchmark: no such tool "${name}"`);
      return tool.output
        .render(args, value)
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n');
    },
  };
}

/** Fixed, gitignored root for benchmark run workspaces (benchmark/.workspace). */
export const WORKSPACE_ROOT = resolve(import.meta.dirname, '.workspace');

/**
 * Marker a live run keeps inside its workspace.
 *
 * It records the owning pid, so a prune can distinguish "a run someone is still
 * using" from "a directory a crashed or finished run left behind". A run stamp
 * is not enough: two benchmark processes started at once both see each other's
 * directory as old, and the old "keep only the newest one" rule deleted the
 * other process's live workspace.
 */
export const WORKSPACE_LOCK = '.benchmark-run.json';

/** How old an unowned workspace must be before it is swept. */
export const WORKSPACE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Whether a pid is still running (signal 0 probes existence without killing). */
function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to another user. Treat it as
    // alive: refusing to prune is always safer than deleting a live workspace.
    return error?.code === 'EPERM';
  }
}

/** Whether a workspace has a live lock file naming a running process. */
async function workspaceInUse(path) {
  try {
    const lock = JSON.parse(await readFile(join(path, WORKSPACE_LOCK), 'utf8'));
    return processIsAlive(lock?.pid);
  } catch {
    // No lock (older workspace) or an unreadable one proves nothing; the age
    // threshold below is what keeps a fresh directory safe.
    return false;
  }
}

/**
 * One run's workspace: benchmark/.workspace/<run-name> (or a mkdtemp under the
 * root when no name is given). The caller makes one task directory per task.
 * `dispose()` removes the directory unless the caller keeps it.
 *
 * @param {{root?: string, name?: string, keep?: boolean}} [options]
 * @returns {Promise<{path: string, root: string, dispose: () => Promise<void>}>}
 */
export async function makeWorkspace(options = {}) {
  const root = options.root ?? WORKSPACE_ROOT;
  await mkdir(root, { recursive: true });
  const path = options.name === undefined ? await mkdtemp(join(root, 'run-')) : join(root, options.name);
  await mkdir(path, { recursive: true });
  // Claim the directory immediately. The stamp includes a pid already, but the
  // lock is what a concurrent prune reads; it is cleared by dispose() removing
  // the whole directory.
  await writeFile(join(path, WORKSPACE_LOCK), `${JSON.stringify({ pid: process.pid, startedAt: Date.now() })}\n`, 'utf8');
  return {
    path,
    root,
    async dispose() {
      if (options.keep === true) return;
      await rm(path, { recursive: true, force: true });
    },
  };
}

/**
 * Prune stale run workspaces, keeping the `keep` most recently modified ones.
 *
 * A directory is removed ONLY when it is older than `maxAgeMs` AND has no lock
 * held by a live pid. Both conditions matter: the lock protects a concurrent
 * benchmark run even when its directory is old enough to be swept, and the age
 * threshold protects a just-created directory in the tiny window before its
 * lock file exists (and any directory left by a version that had no locks).
 * A directory left by a crashed run is still cleaned up: its lock names a dead
 * pid, so age alone decides.
 *
 * @param {string} [root] workspace root.
 * @param {{keep?: number, maxAgeMs?: number, now?: number}} [options]
 * @returns {Promise<string[]>} removed directory names.
 */
export async function pruneWorkspaces(root = WORKSPACE_ROOT, { keep = 0, maxAgeMs = WORKSPACE_MAX_AGE_MS, now = Date.now() } = {}) {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return []; }
  const dirs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = join(root, entry.name);
    const info = await stat(full).catch(() => undefined);
    if (info === undefined || !info.isDirectory()) continue;
    dirs.push({ name: entry.name, full, mtime: info.mtimeMs });
  }
  dirs.sort((a, b) => b.mtime - a.mtime);
  const ageLimit = Number.isFinite(Number(maxAgeMs)) ? Math.max(0, Number(maxAgeMs)) : WORKSPACE_MAX_AGE_MS;
  const current = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const keepCount = Math.max(0, Math.trunc(Number(keep)) || 0);
  const removed = [];
  for (let index = 0; index < dirs.length; index += 1) {
    const dir = dirs[index];
    if (index < keepCount) continue;
    if (current - dir.mtime < ageLimit) continue;
    if (await workspaceInUse(dir.full)) continue;
    // Re-check immediately before removal: a directory created or claimed after
    // the scan must not be deleted from under its owner.
    const info = await stat(dir.full).catch(() => undefined);
    if (info === undefined || !info.isDirectory()) continue;
    if (current - info.mtimeMs < ageLimit) continue;
    if (await workspaceInUse(dir.full)) continue;
    await rm(dir.full, { recursive: true, force: true });
    removed.push(dir.name);
  }
  return removed;
}

/**
 * Seed a fixture directory into a workspace seam.
 *
 * Fixtures stay OUTSIDE the repository (the plugin's own `test/fixtures` holds
 * the committed ones): the benchmark copies what a task declares, so a task can
 * name a real `.dna` file without the package's published surface growing.
 *
 * @param {object} memFs the seam from {@link loadTools}.
 * @param {Record<string, string>} manifest map of workspace-relative path → absolute source path.
 * @returns {Promise<string[]>} the workspace paths that were seeded.
 */
export async function seedFixtures(memFs, manifest) {
  const seeded = [];
  for (const [relative, source] of Object.entries(manifest)) {
    if (!existsSync(source)) throw new Error(`benchmark: fixture source is missing: ${source}`);
    memFs.files.set(resolve(join(memFs.workspaceRoot, relative)), new Uint8Array(await readFile(source)));
    seeded.push(relative);
  }
  return seeded;
}

/** Write a text file straight into the seam (task inputs, FASTQ fixtures). */
export function seedText(memFs, relative, text) {
  memFs.files.set(resolve(join(memFs.workspaceRoot, relative)), new TextEncoder().encode(text));
}

/** Read a file the tool wrote, as text. */
export async function readWorkspaceText(memFs, relative) {
  const value = memFs.files.get(resolve(join(memFs.workspaceRoot, relative)));
  if (value === undefined) return undefined;
  return new TextDecoder().decode(value);
}

/** Write a file on the real disk (used by probes to dump JSON). */
export async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}
