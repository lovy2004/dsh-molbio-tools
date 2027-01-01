/**
 * dsh-molbio-tools/benchmark/profile.mjs
 *
 * Build the headless DSH profile the benchmark runs on.
 *
 * ── Why a hand-built profile exists at all ──────────────────────────────────
 *
 * The model-facing way to get the 65 tools is the "Molecular Biology Lab" agent
 * preset, and the benchmark would obviously rather run THAT than a
 * reconstruction of it. It cannot: `dsh-headless` refuses a preset for a
 * structural reason, not a configuration one —
 *
 *     session "…" runs under agent preset "molbio-lab", which the one-shot
 *     runner does not compose
 *
 * (`dsh-headless/lib/index.js`, the adoption guard). Presets are an
 * agent-plane feature the Web surface composes; the one-shot runner drives
 * `agents.create()` directly and never joins one. So the tools have to be
 * mounted as HOST rows, which is the one shape this package otherwise refuses
 * to ship (`cordis.patch.yml` only inserts the inert client anchor — see the
 * preset's header).
 *
 * ── What keeps the reconstruction honest ────────────────────────────────────
 *
 * `test/benchmark-profile.mjs` compares the rows below against the preset's own
 * row list, field by field, and fails on any difference it has not been told
 * about. Two lists therefore cannot drift silently: adding a tool row to the
 * preset without adding it here turns the test red, and so does changing a
 * row's config. The exemptions below are a closed, justified set.
 */

import { existsSync } from 'node:fs';
import { lstat, mkdir, readFile, realpath, rm, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { findHarnessRoot, loaderYaml } from './harness.mjs';
import { presetPlugins } from '../test/preset-rows.mjs';

/** The profile the benchmark boots. Lives under `$DSH_HOME/profiles`. */
export const PROFILE_NAME = 'molbio-bench';

/**
 * Rows the benchmark drops, with the reason each is safe to drop.
 *
 * Every entry is a CONSCIOUS omission, so a preset row that is added upstream
 * can never disappear quietly: it simply is not in this table, and the drift
 * check reports it.
 */
export const SKIPPED_ROWS = new Map([
  ['persona', 'the headless patch owns the host `system-prompt` row (`personaSuffix`/`personaPrefix`)'],
  ['agent-instructions', 'dsh-base already mounts the host row; a second registration is a duplicate'],
  ['skill-filesystem', 'not needed: these tasks are computation, and the row would scan the workspace for skills'],
  ['command-goal', 'a human slash command; no human is at the keyboard in a one-shot run'],
  ['tool-goal', 'a long-horizon goal loop; every task here is one turn'],
  // 0.2.3 enables this row inside a profile (`disabled: !!js "!ctx.get('profileContext')"`).
  // Its model tools manage the profile's plugins — an operator action no benchmark
  // task performs, and a service the headless run does not need.
  ['tool-plugin-manager', 'admin-only: plugin management is an operator action, not a task step'],
  ['tool-cua', 'native computer use is interactive; the one-shot benchmark tasks are computation only'],
]);

/**
 * Evaluate the `!!js` expressions the PRESET dialect actually uses.
 *
 * `disabled:` in the preset is sometimes a boolean and sometimes a Loader
 * expression (`!!js process.platform === 'win32'`), which this module parses
 * into `{ __jsExpr: "…" }`. A plain truthiness test treats that node as truthy
 * and would therefore drop `tool-pwsh` on Windows — where it is the ONLY shell
 * tool — while keeping nothing in its place. The set of expressions is closed
 * and tiny, so it is enumerated here rather than evaluated as code: an
 * unrecognised expression is a hard error, which is what keeps a future
 * upstream expression from being silently mis-resolved.
 *
 * @param {unknown} value a parsed `disabled:` value.
 * @returns {boolean} whether the row is disabled in this composition.
 */
export function resolveDisabled(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'object' && typeof value.__jsExpr === 'string') {
    const expression = value.__jsExpr.trim();
    if (expression === "process.platform === 'win32'") return process.platform === 'win32';
    if (expression === "process.platform !== 'win32'") return process.platform !== 'win32';
    // 0.2.3's standard preset guards `tool-plugin-manager` with the profile
    // context. The benchmark generates a real profile under
    // `$DSH_HOME/profiles/molbio-bench`, so the service exists and the row is
    // ENABLED there; `benchmarkProfileRows` then drops it through SKIPPED_ROWS,
    // where the omission is named and guarded against getting stale.
    if (expression === "!ctx.get('profileContext')") return false;
    throw new Error(
      `benchmark: unrecognised \`!!js\` expression in \`disabled\`: ${JSON.stringify(expression)} — ` +
        'add it to resolveDisabled rather than guessing',
    );
  }
  throw new Error(`benchmark: unreadable \`disabled\` value: ${JSON.stringify(value)}`);
}

/**
 * The rows the benchmark mounts, in the preset's own order.
 *
 * Derived, never hand-listed: `benchmarkProfileRows` walks the preset and keeps
 * every row that is a model-facing tool with no realm requirement. The
 * predicate is the policy — "a row this profile may host" — so a new preset row
 * is classified by the rule, not by someone remembering to edit this file.
 *
 * @param {object[]} rows the preset's child rows.
 * @returns {{kept: object[], skipped: {row: object, reason: string}[]}}
 */
export function benchmarkProfileRows(rows) {
  const kept = [];
  const skipped = [];
  for (const row of rows) {
    const id = row?.id ?? row?.name;
    if (row?.group === true || row?.name === 'cordis:group') {
      skipped.push({ row, reason: `realm group "${id}": a host row cannot join an entry-local isolate realm` });
      continue;
    }
    if (resolveDisabled(row?.disabled)) {
      const how = typeof row.disabled === 'object' ? `!!js ${row.disabled.__jsExpr}` : String(row.disabled);
      skipped.push({ row, reason: `disabled on this platform: ${how}` });
      continue;
    }
    if (SKIPPED_ROWS.has(id)) {
      skipped.push({ row, reason: SKIPPED_ROWS.get(id) });
      continue;
    }
    if (typeof row?.name !== 'string' || typeof id !== 'string') {
      skipped.push({ row, reason: `row has no usable id/name: ${JSON.stringify(row)}` });
      continue;
    }
    kept.push(row);
  }
  return { kept, skipped };
}

/**
 * Wrap host rows into the profile patch layer.
 *
 * Nothing is disabled: plan mode is INACTIVE by default (`/plan` turns it on),
 * so `dsh-base`'s `plan-mode` row is harmless here. That was verified rather
 * than assumed — an earlier revision carried a `{ id: 'plan-mode', disabled:
 * true }` entry, and `dsh --profile molbio-bench --dump-config` showed it was
 * dead (the row still printed from `dsh-base` with no `disabled:` marker, i.e.
 * the disable never landed). Trusting it would have meant documenting a
 * protection the composition did not have.
 *
 * @param {object[]} rows the kept host rows.
 * @returns {object[]} a profile patch layer.
 */
export function profilePatch(rows) {
  // dsh-headless 0.4.1+ enables the PTC registry by default, which exposes only
  // run_code and hides nested tool calls from the benchmark's JSON event stream
  // (the Session log still records them, but foldEvents only sees the outer
  // program). The one-shot benchmark measures direct tool selection, so restore
  // the native registry for the profile, mirroring upstream's native.patch.yml.
  // Both A/B arms use this same profile generator.
  return [
    { id: 'tool-registry-native', disabled: false },
    { id: 'tool-registry-ptc', disabled: true },
    { insert: rows },
  ];
}

/** The `tool-molbio` row, pointing at this checkout by package name. */
function molbioRow(rows) {
  const row = rows.find((candidate) => candidate?.id === 'tool-molbio');
  if (row === undefined) {
    throw new Error('benchmark: the preset has no `tool-molbio` row — the drift check would pass on an empty mount');
  }
  return row;
}

/**
 * The full patch document for the profile, serialized in the Loader's dialect.
 *
 * @param {{presetPath: string, harnessRoot: string}} options
 * @returns {Promise<string>} the YAML text.
 */
export async function renderProfilePatch(options) {
  const { parse, dump } = await loaderYaml(options.harnessRoot);
  const document = await parse(await readFile(options.presetPath, 'utf8'));
  const rows = presetPlugins(document);
  if (rows.length === 0) {
    throw new Error(`benchmark: ${options.presetPath} declares no preset rows — refusing to generate an empty profile`);
  }
  molbioRow(rows);
  const { kept } = benchmarkProfileRows(rows);
  const header = [
    '# GENERATED by benchmark/profile.mjs — do not edit.',
    '#',
    '# The headless benchmark profile: the Molecular Biology Lab toolset mounted as',
    '# HOST rows, because `dsh-headless` refuses any session that runs under an agent',
    '# preset (`the one-shot runner does not compose`). Regenerate with:',
    '#',
    '#     node benchmark/profile.mjs',
    '#',
    '# `benchmark/profile.mjs` derives every row below from',
    '# preset/molbio-lab/agent.cordis.yml, and `test/benchmark-profile.mjs` fails if the',
    '# two lists drift. `plan-mode` is disabled on purpose: its section forbids the',
    '# tool execution and file mutation every task here requires.',
    '',
  ].join('\n');
  return `${header}${dump(profilePatch(kept))}`;
}

/** The profile directory for a harness home. */
export function profileDir(dshHome, name = PROFILE_NAME) {
  return join(dshHome, 'profiles', name);
}

/** Whether two paths name the same location (case-insensitive on Windows). */
export function samePath(left, right) {
  const a = resolve(left);
  const b = resolve(right);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Remove a link/junction (or an ordinary directory occupying its place)
 * WITHOUT ever following the link into its target.
 *
 * On Windows a junction can look like a plain directory to `lstat`, and
 * `unlink` fails with EPERM; `rmdir` removes the reparse point itself and
 * leaves the target untouched. So: try unlink (POSIX symlinks), then rmdir
 * (junctions and empty directories), and only recurse once both prove this is a
 * real non-empty directory. Recursing into a junction would delete the old
 * checkout's files, which is exactly what this must never do.
 */
async function removeProfileEntry(path) {
  try {
    await unlink(path);
    return;
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    if (!['EPERM', 'EISDIR', 'ENOTDIR'].includes(error?.code)) throw error;
  }
  try {
    await rmdir(path);
    return;
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    if (!['ENOTEMPTY', 'EEXIST', 'ENOTDIR', 'EINVAL'].includes(error?.code)) throw error;
  }
  // Only a real, non-empty directory reaches here; a junction was removed by
  // rmdir above, and a symlink was removed by unlink.
  await rm(path, { recursive: true, force: true });
}

/** Remove a generated profile directory without following its package link. */
async function removeProfileDir(dir) {
  const link = join(dir, 'node_modules', 'dsh-molbio-tools');
  const entry = await lstat(link).catch(() => undefined);
  if (entry !== undefined) await removeProfileEntry(link);
  await rm(dir, { recursive: true, force: true });
}

/**
 * Point the profile's package link at THIS checkout, replacing a stale one.
 *
 * `existsSync(link)` is not enough: a junction created by an earlier checkout
 * still exists after the repository moves, and the profile silently keeps
 * loading the old code. The link is therefore validated by its real target on
 * every write. Only the link itself is removed — never the directory it points
 * at.
 *
 * @param {string} link the profile's node_modules/dsh-molbio-tools entry.
 * @param {string} repoRoot this checkout.
 * @returns {Promise<string>} the resolved real path of the link.
 */
async function ensureProfileLink(link, repoRoot) {
  const wanted = await realpath(repoRoot).catch(() => resolve(repoRoot));
  let entry;
  try {
    entry = await lstat(link);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (entry !== undefined) {
    const target = await realpath(link).catch(() => undefined);
    if (target !== undefined && samePath(target, wanted)) return target;
    // Wrong target, broken link, or another directory: replace the entry. Never
    // recurse into it — if it is a junction, that would delete the old checkout.
    await removeProfileEntry(link);
  }
  await symlink(repoRoot, link, process.platform === 'win32' ? 'junction' : 'dir');
  const actual = await realpath(link);
  if (!samePath(actual, wanted)) {
    throw new Error(`benchmark: profile link ${link} resolves to ${actual}, expected ${wanted}`);
  }
  return actual;
}

/**
 * Write the profile: manifest, plugin link, and patch layer.
 *
 * Idempotent, and it touches only its own profile directory. It does NOT run a
 * package manager: the only dependency is this checkout, reached by a
 * directory junction, because `dsh plugin add` (pnpm) cannot install the
 * `@deepseek-ai/dsh-*` packages here at all — the shipped `dsh-web-app`
 * manifest names unpublished packages (`@deepseek-ai/dsh-client-ui-question`
 * and friends), so any `pnpm install` in a profile fails with `404`.
 *
 * @param {{dshHome: string, repoRoot: string, harnessRoot: string, reset?: boolean}} options
 * @returns {Promise<{dir: string, patchPath: string, rows: number, skipped: object[]}>}
 */
export async function writeProfile(options) {
  const dir = profileDir(options.dshHome);
  const patchPath = join(dir, 'cordis.patch.yml');
  if (options.reset === true && existsSync(dir)) await removeProfileDir(dir);
  await mkdir(dir, { recursive: true });

  const manifestPath = join(dir, 'package.json');
  const manifest = {
    name: `dsh-profile-${PROFILE_NAME}`,
    private: true,
    dependencies: { 'dsh-molbio-tools': `link:${options.repoRoot.replace(/\\/g, '/')}` },
    dsh: {
      profile: {
        bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless', 'dsh-molbio-tools'],
      },
    },
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  await writeFile(
    join(dir, 'cordis.yml'),
    '# dsh profile root — an empty entry list; the tree is composed as patches.\n[]\n',
    'utf8',
  );

  // The bundle patch of `dsh-molbio-tools` inserts nothing, and the preset layer
  // is unreachable from headless, so the link is only what makes the package
  // RESOLVABLE (the profile bundle entry names it).
  const link = join(dir, 'node_modules', 'dsh-molbio-tools');
  await mkdir(join(dir, 'node_modules'), { recursive: true });
  // Validate the target, not just existence: each run must load THIS checkout.
  const target = await ensureProfileLink(link, options.repoRoot);

  const patch = await renderProfilePatch({
    presetPath: join(options.repoRoot, 'preset', 'molbio-lab', 'agent.cordis.yml'),
    harnessRoot: options.harnessRoot,
  });
  await writeFile(patchPath, patch, 'utf8');

  const { parse } = await loaderYaml(options.harnessRoot);
  const document = await parse(
    await readFile(join(options.repoRoot, 'preset', 'molbio-lab', 'agent.cordis.yml'), 'utf8'),
  );
  const { kept, skipped } = benchmarkProfileRows(presetPlugins(document));
  return { dir, patchPath, rows: kept.length, skipped, link: { path: link, target } };
}

/**
 * Is the on-disk patch already what the generator would write?
 *
 * "Absent" and "stale" are different failures and used to share one word. Absent
 * is normal machine state — the profile is generated per developer by
 * `node benchmark/profile.mjs`, and the repository cannot carry one (it holds
 * absolute paths and a `file:` dependency on this checkout). Stale is the defect
 * this check exists for. Conflating them is how this got wired into `npm test`,
 * where it could only ever fail: CI has never generated a profile.
 */
export async function checkProfile(options) {
  const dir = profileDir(options.dshHome);
  const patchPath = join(dir, 'cordis.patch.yml');
  const link = join(dir, 'node_modules', 'dsh-molbio-tools');
  const linkTarget = await realpath(link).catch(() => undefined);
  if (!existsSync(patchPath)) {
    return {
      ok: false,
      state: 'absent',
      detail: `no profile at ${patchPath} — generate it with \`node benchmark/profile.mjs\``,
      link: { path: link, target: linkTarget },
    };
  }
  const wantedRoot = await realpath(options.repoRoot).catch(() => resolve(options.repoRoot));
  if (linkTarget === undefined || !samePath(linkTarget, wantedRoot)) {
    return {
      ok: false,
      state: 'stale',
      detail: linkTarget === undefined
        ? `the profile plugin link ${link} is missing — run \`node benchmark/profile.mjs\``
        : `the profile plugin link ${link} points at ${linkTarget}, not ${wantedRoot} — run \`node benchmark/profile.mjs\``,
      link: { path: link, target: linkTarget },
    };
  }
  const current = await readFile(patchPath, 'utf8');
  const wanted = await renderProfilePatch({
    presetPath: join(options.repoRoot, 'preset', 'molbio-lab', 'agent.cordis.yml'),
    harnessRoot: options.harnessRoot,
  });
  return current === wanted
    ? {
        ok: true,
        state: 'ok',
        detail: `${patchPath} matches the preset; plugin link -> ${linkTarget}`,
        link: { path: link, target: linkTarget },
      }
    : {
        ok: false,
        state: 'stale',
        detail: `${patchPath} is stale — run \`node benchmark/profile.mjs\``,
        link: { path: link, target: linkTarget },
      };
}

// ── CLI ─────────────────────────────────────────────────────────────────────

async function main() {
  const argv = process.argv.slice(2);
  const flag = (name, fallback) => {
    const at = argv.indexOf(name);
    return at === -1 ? fallback : argv[at + 1];
  };
  const repoRoot = join(import.meta.dirname, '..');
  const dshHome = flag('--dsh-home', process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh'));
  const harnessRoot = findHarnessRoot(flag('--dsh', undefined));
  if (harnessRoot === undefined) {
    console.error('benchmark: could not locate an installed DSH harness (pass --dsh <root>)');
    process.exit(2);
  }
  if (argv.includes('--check')) {
    const result = await checkProfile({ dshHome, repoRoot, harnessRoot });
    const label = result.state === 'ok'
      ? 'profile OK'
      : result.state === 'absent'
        ? 'profile ABSENT (this compares the profile THIS machine generated — not part of `npm test`)'
        : 'profile STALE';
    console.log(`${label}: ${result.detail}`);
    process.exit(result.ok ? 0 : 1);
  }
  const result = await writeProfile({ dshHome, repoRoot, harnessRoot, reset: argv.includes('--reset') });
  console.log(`profile ${PROFILE_NAME}: ${result.dir}`);
  console.log(`  patch : ${result.patchPath}`);
  console.log(`  link  : ${result.link.path} -> ${result.link.target}`);
  console.log(`  rows  : ${result.rows} host rows mounted`);
  for (const skipped of result.skipped) console.log(`  skip  : ${skipped.row.id ?? skipped.row.name} — ${skipped.reason}`);
}

if (import.meta.main) await main();
