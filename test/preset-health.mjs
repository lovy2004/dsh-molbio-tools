/**
 * Preset health check: does the shipped preset composition still load on the
 * DSH actually installed on this machine?
 *
 * Why this file exists
 * --------------------
 * `test/smoke.mjs` proves the PLUGIN works (it registers 44 tools into a mock
 * registry and validates every output schema). It cannot prove the PRESET
 * mounts, because a preset is a composition of DSH's OWN packages: if a row's
 * `config` stops matching the package's `Config` schema after a DSH upgrade,
 * the plugin code is still perfect while the preset dies at mount. That is
 * exactly the failure mode the v15 release hit on DSH 0.1.5-alpha.2 —
 * `@deepseek-ai/dsh-persona` replaced its `text` key with
 * `prefix`/`suffix`, and the composition's
 * `config: { text: ... }` began to fail with `$.prefix missing required value`.
 *
 * So this check is deliberately shallow but WIDE: for every row of a
 * composition it resolves the named package, imports it, and runs the row's
 * config through that package's own `Config` schema — the same validation the
 * Loader performs at mount, without booting a harness. It also asserts the
 * two things a composition silently rots on:
 *
 *   1. every started row names a module that exists (a renamed/uninstalled
 *      package is otherwise first noticed by a failed session start), and
 *   2. the composition still carries the rows the shipped `standard` preset
 *      carries (a preset that drops `present`, or forgets a new row upstream
 *      added, keeps working while quietly diverging from its own charter of
 *      "molecular-biology research assistant + molbio tools").
 *
 * Usage:
 *   node test/preset-health.mjs [composition.yml] [--dsh <harness root>]
 *
 * Defaults: `preset/molbio-lab/agent.cordis.yml` compared against the
 * installed DSH's shipped `standard` preset, with the harness root discovered
 * from the global npm prefix.
 */
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// Re-exported for test/drift-probe.mjs, which drives the same reader against
// deliberately mutated declarations.
import { presetPlugins, asPresetPatch } from './preset-rows.mjs';
// `benchmark/` needs the same two answers this suite does — which harness is
// installed, and how the Loader's YAML dialect parses a patch layer — so those
// helpers live in one place instead of being copied. The duplication that used
// to sit here is why the comment above says "the same reader": two copies of
// `findHarnessRoot` could disagree about which harness is under test.
import { entryOf, findHarnessRoot, importPackage, packageInstalled, packagesDir, readComposition } from '../benchmark/harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

/** Rows that name no importable package. */
const NON_PACKAGE_ROWS = new Set(['cordis:group', 'cordis:builtin', 'cordis:plugin']);

/**
 * This package's own name, so a preset row that names it is validated against
 * the checkout rather than against the harness root (where it is not installed).
 */
const selfName = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8')).name;

/**
 * The `description` of the preset row inside a patch layer, unquoted.
 *
 * Only the row's OWN `config.description` is wanted — a bundle patch is full of
 * comments, and some of them mention the word. The generated layer writes the
 * value as a JSON string (so `—` and `"` survive), hence the unquoting; a plain
 * YAML scalar is returned as written.
 *
 * @param {string} text the patch file's source.
 * @returns {string|undefined} the description, or undefined when absent.
 */
function presetDescription(text) {
  const at = text.indexOf("name: '@deepseek-ai/dsh-agent-preset'");
  if (at === -1) return undefined;
  const line = /^\s*description:\s*(.+?)\s*$/m.exec(text.slice(at))?.[1];
  if (line === undefined) return undefined;
  if (line.startsWith('"')) {
    try {
      return JSON.parse(line);
    } catch {
      return undefined;
    }
  }
  return line;
}


/** Flatten a composition into the rows that actually start. */
function flattenRows(rows, at = '') {
  const found = [];
  for (const [index, row] of rows.entries()) {
    const label = at === '' ? `row ${index + 1}` : `${at} > row ${index + 1}`;
    if (row && row.group === true) {
      found.push(...flattenRows(row.config, `${label} (${row.id ?? 'group'})`));
      continue;
    }
    found.push({ ...row, label });
  }
  return found;
}

/**
 * Resolve a row's specifier the way the Loader does, or say why it cannot.
 *
 * The Loader imports a package row BY SPECIFIER (`import.meta.resolve` anchored
 * in the config project's scope, see `cordis-plugin-loader`), and Node enforces
 * the target package's `exports` map on that specifier. `packageInstalled` only
 * proves that a directory exists, so a row naming a SUBPATH the harness dropped
 * used to pass this suite and then fail at preset mount — that is exactly how
 * `@deepseek-ai/dsh-tool-subagent-control/list-agents` (removed in 0.2.2-rc.1,
 * where `list_agents` moved into the control plugin itself) survived until a
 * manual run against the new harness.
 *
 * Exported so `test/drift-probe.mjs` can drive it against a mutated specifier:
 * a guard nobody has seen fail is not a guard (rules.md rule 9).
 *
 * @param {string} name the row's `name`.
 * @param {string} harnessRoot the installed harness.
 * @returns {string|undefined} a diagnostic, or undefined when it resolves.
 */
export function specifierProblem(name, harnessRoot) {
  try {
    createRequire(join(harnessRoot, 'package.json')).resolve(name);
    return undefined;
  } catch (error) {
    return `specifier does not resolve: ${error?.code ?? error?.message ?? error}`;
  }
}

/** Validate one row against its package's own `Config` schema. */
async function checkRow(row, packages, harnessRoot, presetBase) {
  const id = typeof row.id === 'string' ? row.id : row.name;
  const result = { id, name: row.name, label: row.label };
  if (NON_PACKAGE_ROWS.has(row.name)) return { ...result, status: 'skipped', detail: 'no package to import' };
  // A `disabled:` row is never started; `!!js` expressions are objects and
  // therefore truthy, which is exactly how the Loader treats them.
  if (Boolean(row.disabled)) return { ...result, status: 'disabled' };
  // The plugin this preset ships itself: a relative specifier resolves against
  // the composition's own directory, exactly as the Loader rewrites `baseUrl`.
  if (row.name.startsWith('.') || row.name.startsWith('file:')) {
    const target = row.name.startsWith('file:') ? fileURLToPath(row.name) : resolve(presetBase, row.name);
    return existsSync(target)
      ? { ...result, status: 'ok', detail: 'preset-relative module present' }
      : { ...result, status: 'unresolvable', detail: `preset-relative module not found: ${target}` };
  }

  // A bare package row is imported by SPECIFIER, so its `exports` map decides
  // whether it mounts. Check that before looking for the package directory:
  // `packageInstalled` walks up from the harness root and would happily report a
  // package whose named subpath no longer exists. `cordis:*` rows name Loader
  // builtins, not modules, so they are skipped here too.
  if (!row.name.includes(':') && row.name !== selfName) {
    const problem = specifierProblem(row.name, harnessRoot);
    if (problem !== undefined) return { ...result, status: 'unresolvable', detail: problem };
  }

  const pkgDir = row.name === selfName
    // The row names THIS package. `packageInstalled` walks up from the harness
    // root, where this package is not installed — but in the preset it is
    // resolved by Node from the profile that selected the bundle, which is the
    // same source tree. Validate the checkout we are standing in.
    ? repoRoot
    : packageInstalled(row.name, harnessRoot);
  if (pkgDir === undefined) return { ...result, status: 'unresolvable', detail: 'package is not installed' };
  let entry;
  try {
    const manifest = JSON.parse(await readFile(join(pkgDir, 'package.json'), 'utf8'));
    entry = entryOf(pkgDir, manifest.exports?.['.'] ?? manifest.exports);
  } catch (error) {
    return { ...result, status: 'unresolvable', detail: `unreadable package.json: ${String(error.message ?? error)}` };
  }
  if (!existsSync(entry)) return { ...result, status: 'unresolvable', detail: `entry not found: ${entry}` };

  let mod;
  try {
    mod = await import(pathToFileURL(entry).href);
  } catch (error) {
    return { ...result, status: 'import-failed', detail: String(error.message ?? error).split('\n')[0] };
  }
  const Config = mod.Config ?? mod.default?.Config;
  if (row.config === undefined) return { ...result, status: 'ok', detail: 'no config' };
  if (typeof Config !== 'function') {
    return { ...result, status: 'ok', detail: 'package exports no Config schema (config passed through unvalidated)' };
  }
  // A '!!js' scalar parses to { __jsExpr: <source> } (the Loader's own tag).
  // The Loader EVALUATES those before a package's Config sees a value; this
  // guard holds the unevaluated node, and the expression's runtime type is not
  // knowable here (baseUrl, ctx and dshHomePath exist only at mount). So it
  // validates with each scalar placeholder in turn and reports invalid only
  // when NO placeholder satisfies the schema - a shape error, the thing this
  // guard exists for, still fails all three. 0.2.2-rc.2's customSkillDirs is
  // the first upstream row that needs this: its value is a '!!js' path string.
  const configs = hasJsExpr(row.config) ? jsExprPlaceholderVariants(row.config) : [row.config];
  let lastError;
  for (const config of configs) {
    try {
      Config(config);
      return { ...result, status: 'ok', ...(configs.length > 1 ? { detail: 'config validated with !!js placeholders' } : {}) };
    } catch (error) {
      lastError = error;
    }
  }
  return { ...result, status: 'config-invalid', detail: String(lastError?.message ?? lastError).split('\n')[0] };
}

/** Is this node a Loader '!!js' expression ({ __jsExpr: <source> })? */
function isJsExpr(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && typeof value.__jsExpr === 'string' && Object.keys(value).length === 1;
}

/** Does any value in this config tree carry an unevaluated '!!js' node? */
function hasJsExpr(value) {
  if (isJsExpr(value)) return true;
  if (Array.isArray(value)) return value.some(hasJsExpr);
  if (value !== null && typeof value === 'object') return Object.values(value).some(hasJsExpr);
  return false;
}

/** Replace every '!!js' node with one scalar placeholder, recursively. */
function withJsExprPlaceholder(value, placeholder) {
  if (isJsExpr(value)) return placeholder;
  if (Array.isArray(value)) return value.map((entry) => withJsExprPlaceholder(entry, placeholder));
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(value)) out[key] = withJsExprPlaceholder(entry, placeholder);
    return out;
  }
  return value;
}

/** The three placeholder types a schema could require for an evaluated '!!js'. */
function jsExprPlaceholderVariants(config) {
  return ['', 0, false].map((placeholder) => withJsExprPlaceholder(config, placeholder));
}

/** Rows, in composition order, with nested group children flattened inline. */
function orderedRows(rows) {
  const out = [];
  const walk = (list) => {
    for (const row of list) {
      if (row && row.group === true && Array.isArray(row.config)) {
        out.push(row);
        walk(row.config);
        continue;
      }
      out.push(row);
    }
  };
  walk(rows);
  return out;
}

/**
 * Rows this preset is ALLOWED to differ from the shipped `standard` on: the
 * plugin row it exists to add. Everything else must match upstream, because a
 * preset mounts DSH's own packages and an upstream drift (a renamed provider,
 * a config contract change) kills the whole preset at mount.
 */
const ALLOWED_EXTRA_ROWS = new Set(['tool-molbio']);
/** Rows upstream ships ENABLED that this preset intentionally disables. */
const ALLOWED_DISABLED_ROWS = new Set();

/**
 * A preset description claims how many tools it brings. When the toolset grows
 * and the claim does not, users read a wrong number in the mode picker and
 * nothing fails: v19 shipped 57 tools while `preset.yml` still said 52.
 *
 * Returns one message per number in `description` that does NOT equal
 * `registered` and is not explicitly attributed to something else. Descriptions
 * legitimately mention other counts (`90+ 限制酶`, `2–50 条序列`), so the parse
 * is deliberately narrow: it looks for a number directly followed by the
 * Chinese counter `个` and `molbio_*` (the exact v19 phrasing), and for an
 * English `<n> tools` form.
 *
 * @param {string} description - the preset.yml description text.
 * @param {number} registered - how many molbio_* tools the plugin registers.
 * @returns {string[]} drift messages, empty when every claim matches.
 */
function toolCountDrift(description, registered) {
  const drift = [];
  const claims = [];
  for (const match of String(description).matchAll(/(\d+)\s*个\s*molbio_\*/g)) claims.push(match[1]);
  for (const match of String(description).matchAll(/(\d+)\s+tools\b/gi)) claims.push(match[1]);
  for (const claim of claims) {
    if (Number(claim) !== registered) {
      drift.push(`the description claims ${claim} tools but the plugin registers ${registered}`);
    }
  }
  return drift;
}

/** The one allowed config deviation: the persona row's domain-specific prefix. */
export const ALLOWED_PERSONA_PREFIX = 'You are a molecular-biology research assistant powered by the {{model}} model.';
const STANDARD_PERSONA_PREFIX = 'You are a coding agent powered by the {{model}} model.';

/**
 * Narrow permit for the persona prefix: the exact agreed text, the standard
 * baseline prefix unchanged, and every OTHER config key still equal to upstream.
 * A suffix, an extra key, or any other row's config change stays drift.
 */
function allowedPersonaPrefix(id, mineConfig, standardConfig) {
  if (id !== 'persona') return false;
  if (mineConfig?.prefix !== ALLOWED_PERSONA_PREFIX) return false;
  if (standardConfig?.prefix !== STANDARD_PERSONA_PREFIX) return false;
  const mineOther = { ...(mineConfig ?? {}) }; delete mineOther.prefix;
  const standardOther = { ...(standardConfig ?? {}) }; delete standardOther.prefix;
  return JSON.stringify(mineOther) === JSON.stringify(standardOther);
}

/**
 * Structural drift against the shipped `standard` preset, row by row and in
 * order. Comparing ids alone (the v15–v17 behaviour) misses exactly the two
 * defects that reached a release: a provider package the harness does not
 * install (`workflow-worker-thread`) and an upstream `disabled: true` that had
 * been dropped (v17's `tool-ralph`; 0.2.1-rc.2 ships `tool-plugin-manager` disabled).
 */
function compositionDrift(standardRows, mineRows) {
  const drift = [];
  const mineById = new Map();
  for (const row of mineRows) if (row && typeof row.id === 'string') mineById.set(row.id, row);
  const standardById = new Map();
  for (const row of standardRows) if (row && typeof row.id === 'string') standardById.set(row.id, row);

  // 1. missing / extra rows, in upstream order.
  const standardIds = new Set(standardById.keys());
  const mineIds = new Set(mineById.keys());
  for (const id of standardIds) if (!mineIds.has(id)) drift.push(`missing row "${id}" (shipped standard has it)`);
  for (const id of mineIds) {
    if (!standardIds.has(id) && !ALLOWED_EXTRA_ROWS.has(id)) drift.push(`extra row "${id}" (not in shipped standard)`);
  }

  // 2. the rows that exist on both sides must be the same row.
  for (const [id, mine] of mineById) {
    const standard = standardById.get(id);
    if (standard === undefined) continue;
    const differences = [];
    if (mine.name !== standard.name) differences.push(`name "${standard.name}" -> "${mine.name}"`);
    if (Boolean(mine.disabled) !== Boolean(standard.disabled)) {
      if (Boolean(standard.disabled)) differences.push('upstream ships it disabled and this preset enables it');
      else if (ALLOWED_DISABLED_ROWS.has(id)) differences.push('disabled here (documented deviation)');
      else differences.push('this preset disables a row upstream ships enabled');
    }
    if (JSON.stringify(mine.isolate ?? null) !== JSON.stringify(standard.isolate ?? null)) differences.push('isolate realm differs');
    // The exact persona prefix is the one allowed config deviation; every other
    // key and every other row must still equal upstream byte-for-byte.
    if (JSON.stringify(mine.config ?? null) !== JSON.stringify(standard.config ?? null) && !allowedPersonaPrefix(id, mine.config, standard.config)) differences.push('config differs');
    for (const difference of differences) drift.push(`row "${id}": ${difference}`);
  }

  // 3. the rows that exist on both sides must appear in the same order, so the
  // file stays a copy of upstream plus one trailing row.
  const myOrder = mineRows
    .map((row) => row?.id)
    .filter((id) => typeof id === 'string' && standardIds.has(id));
  const standardOrder = standardRows
    .map((row) => row?.id)
    .filter((id) => typeof id === 'string' && mineIds.has(id));
  for (let index = 0; index < Math.min(myOrder.length, standardOrder.length); index += 1) {
    if (myOrder[index] !== standardOrder[index]) {
      drift.push(`row order: position ${index + 1} is "${myOrder[index]}" here and "${standardOrder[index]}" in the shipped standard`);
      break;
    }
  }
  return drift;
}

async function main() {
  // Strict argv: an unrecognised flag or a stray value is an error rather than
  // a silently ignored path. PowerShell can rewrite `--dsh <path>` into a
  // named parameter (`$dsh`), so a harness root that arrives as a positionals
  // candidate must NOT be mistaken for the composition — otherwise the check
  // happily validates a DIFFERENT composition and reports OK.
  const argv = process.argv.slice(2);
  let explicitHarness;
  const positionals = [];
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--dsh') {
      explicitHarness = argv[index + 1];
      if (explicitHarness === undefined || explicitHarness.startsWith('--')) {
        console.error('preset-health: --dsh needs a harness root path');
        process.exit(2);
      }
      index += 1;
      continue;
    }
    if (value === '--help' || value === '-h') {
      console.log('usage: node test/preset-health.mjs [composition.yml] [--dsh <harness root>]');
      process.exit(0);
    }
    if (value.startsWith('--')) {
      console.error(`preset-health: unknown option ${value} (usage: node test/preset-health.mjs [composition.yml] [--dsh <harness root>])`);
      process.exit(2);
    }
    positionals.push(value);
  }
  // A composition is a YAML file; anything else positional is a mistake (a
  // harness root, a preset id) and is refused loudly.
  const candidate = positionals.find((value) => /\.(ya?ml)$/i.test(value));
  const stray = positionals.find((value) => !/\.(ya?ml)$/i.test(value));
  if (stray !== undefined) {
    console.error(`preset-health: "${stray}" is not a composition file (.yml/.yaml) — did you mean --dsh "${stray}"?`);
    process.exit(2);
  }
  const composition = resolve(candidate ?? join(repoRoot, 'cordis.patch.yml'));
  if (!existsSync(composition)) {
    console.error(`preset-health: no composition at ${composition}`);
    process.exit(2);
  }

  const harnessRoot = findHarnessRoot(explicitHarness);
  if (harnessRoot === undefined) {
    console.error('preset-health: could not locate an installed DSH harness (pass --dsh <root>)');
    process.exit(2);
  }
  const packages = packagesDir(harnessRoot);
  const version = JSON.parse(await readFile(join(harnessRoot, 'package.json'), 'utf8')).version;
  console.log(`harness : ${harnessRoot} (dsh ${version})`);
  // The DECLARATION must follow the harness this run actually used. Nothing
  // else in the suite reads `dshReleases`, so a harness bump the manifests
  // never record is silent: every guard is green while the store still calls
  // the build `unknown` (0.25.2).
  // The npm root tarball deliberately excludes packages/ (it must carry only
  // one dsh manifest), so the panel-only manifest is an available extra there.
  const declaredManifestFiles = [join(repoRoot, 'package.json')];
  const panelManifestFile = join(repoRoot, 'packages', 'molbio-panel', 'package.json');
  const hasPanelManifest = existsSync(panelManifestFile);
  if (hasPanelManifest) declaredManifestFiles.push(panelManifestFile);
  const declaredProblems = compatibilityProblems(
    await Promise.all(declaredManifestFiles.map(async (file) => JSON.parse(await readFile(file, 'utf8')))),
    version,
  );
  if (!hasPanelManifest) console.log('note    packages/molbio-panel is not in this tarball; its manifest declaration was skipped');
  console.log(`composition: ${composition}`);

  const rows = flattenRows(presetPlugins(await readComposition(composition, harnessRoot)));
  console.log(`rows    : ${rows.length}\n`);

  const failures = [];
  for (const row of rows) {
    const result = await checkRow(row, packages, harnessRoot, dirname(composition));
    const mark = result.status === 'ok' ? 'ok  ' : result.status === 'disabled' || result.status === 'skipped' ? '--  ' : 'FAIL';
    const suffix = result.detail && result.status !== 'ok' ? `  (${result.detail})` : result.status === 'ok' && result.detail ? `  (${result.detail})` : '';
    console.log(`  ${mark} ${result.id}${suffix}`);
    if (result.status !== 'ok' && result.status !== 'disabled' && result.status !== 'skipped') failures.push(result);
  }

  // Drift against the shipped `standard` preset this one is derived from. The
  // preset's own charter is "the molecular-biology research assistant + the molbio tools", so
  // anything but the tool-molbio row (and the allowed deviations above) is a
  // divergence to report — and a FAILURE, not a note: the v17 release shipped
  // an unmountable provider row while this check printed a drift NOTE and the
  // suite reported success.
  // The shipped `standard` preset lives in the Web app's bundle now: it is a
  // patch layer like ours, not a scanned `agent.cordis.yml`. (Before
  // 0.1.7-alpha.1 it was `@deepseek-ai/dsh-agent-presets/presets/standard/…`;
  // that package no longer exists, so the old path is kept only as a fallback
  // for an older harness.)
  const standardCandidates = [
    join(packages, 'dsh-web-app', 'presets', 'standard.patch.yml'),
    join(packages, 'dsh-agent-presets', 'presets', 'standard', 'agent.cordis.yml'),
  ];
  const standardPath = standardCandidates.find((path) => existsSync(path));
  const drift = [];
  if (standardPath !== undefined && resolve(standardPath) !== composition) {
    drift.push(...compositionDrift(
      orderedRows(presetPlugins(await readComposition(standardPath, harnessRoot))),
      orderedRows(presetPlugins(await readComposition(composition, harnessRoot))),
    ));
  } else if (standardPath === undefined) {
    // A silent skip is how a drift guard quietly stops guarding. Say so.
    console.error('warning: no shipped `standard` preset found to compare against');
    console.error(`  looked for: ${standardCandidates.join(', ')}`);
  }

  console.log('');
  if (drift.length > 0) {
    console.error('drift vs shipped standard preset:');
    for (const line of drift) console.error(`  FAIL ${line}`);
    console.error('');
    console.error('  Absorb upstream changes verbatim (comments and key order included) so the');
    console.error('  preset stays `standard` + the molbio rows; see the "How this file is');
    console.error('  maintained" header in preset/molbio-lab/agent.cordis.yml.');
  }

  // `compositionText` is the patch that DECLARES the preset; its `plugins:` block
  // is the row list this whole file validates.
  const compositionText = await readFile(composition, 'utf8');

  // The preset used to name a copied module directory
  // (`./plugins/dsh-molbio-tools-vN/index.mjs`), which this suite kept in
  // module-for-module sync with the package root. That mechanism is gone: the
  // row names the PACKAGE now (see the specifier rule in docs/maintainer.md) and
  // Node resolves it from the profile's node_modules, so there is no copy left
  // to drift. Assert the rule instead of the copy — a relative specifier here is
  // the silent failure this file exists to catch.
  const relativeRows = relativeSpecifiers(compositionText);
  if (relativeRows.length > 0) {
    console.error('specifier check (the preset tool row):');
    console.error(`  FAIL the tool-molbio row names ${relativeRows[0]}, a relative path`);
    console.error('');
    console.error('  A relative specifier does NOT resolve inside a preset on dsh 0.1.7-alpha.1:');
    console.error('  the preset mounts, but the entry is never imported and the mode loads zero');
    console.error("  tools. Name the package instead (name: 'dsh-molbio-tools').");
  }

  // The preset's own user-facing DESCRIPTION quotes a tool count, and v19 bumped
  // the toolset from 52 to 57 without updating it: the number a user reads in the
  // mode picker was wrong for a whole release, and nothing failed. A claim about
  // the toolset is a claim this suite can check, so it does — against the count
  // the plugin actually registers.
  const countDrift = [];
  // The description moved from `preset.yml` into the preset row's `config`
  // (0.1.7-alpha.1), because a bundle patch is now the whole declaration.
  // `preset.yml` is still read as a fallback for a composition that predates the
  // move.
  const description = presetDescription(compositionText)
    ?? (/^\s*description:\s*(.+)$/m.exec(existsSync(join(dirname(composition), 'preset.yml'))
      ? await readFile(join(dirname(composition), 'preset.yml'), 'utf8')
      : '')?.[1] ?? '');
  // Count the tools from the package root entry: the preset row names the
  // package, and Node resolves it from the profile's node_modules to exactly
  // this file.
  // repoRoot, not two directories above the (usually root) composition: the
  // old default resolved to D:\index.mjs (missing) so the guard was skipped.
  const countSources = [join(repoRoot, 'index.mjs'), ...(await readdir(join(repoRoot, 'tools'))).filter((f) => f.endsWith('.mjs')).map((f) => join(repoRoot, 'tools', f))];
  if (existsSync(countSources[0])) {
    let registered = 0;
    for (const countSource of countSources) registered += (await readFile(countSource, 'utf8')).match(/name:\s*'molbio_[a-z0-9_]+'/g)?.length ?? 0;
    countDrift.push(...toolCountDrift(description, registered));
  }
  if (countDrift.length > 0) {
    console.error('tool-count check (preset.yml description vs the registered tools):');
    for (const line of countDrift) console.error(`  FAIL ${line}`);
    console.error('');
  }

  // The picker orders presets by `order ?? Infinity`, breaking ties with
  // `id.localeCompare`. A number shared with a shipped preset therefore makes the
  // displayed order depend on alphabetical accident — which is exactly how
  // `order: 2` (colliding with the shipped `ptc`) sorted us LAST rather than
  // second. Our preset must claim a number no shipped one holds.
  const ownOrder = Number(/^ {0,10}order:\s*(\d+)\s*$/m.exec(compositionText)?.[1]);
  const orderDrift = [];
  if (Number.isFinite(ownOrder)) {
    const presetsDir = join(packages, 'dsh-web-app', 'presets');
    let shippedFiles = [];
    try {
      shippedFiles = (await readdir(presetsDir)).filter((name) => name.endsWith('.patch.yml'));
    } catch {
      /* a harness whose Web app ships presets elsewhere: fall through to a note */
    }
    const shipped = [];
    for (const file of shippedFiles) {
      const declared = presetOrderDeclared(await readFile(join(presetsDir, file), 'utf8'));
      if (declared !== undefined) shipped.push({ ...declared, file });
    }
    orderDrift.push(...orderCollisions(ownOrder, shipped));
    if (shippedFiles.length === 0) {
      console.error(`warning: no shipped preset files under ${presetsDir} — the order-collision check did not run`);
    }
  }

  if (failures.length > 0 || drift.length > 0 || relativeRows.length > 0 || countDrift.length > 0 || orderDrift.length > 0 || declaredProblems.length > 0) {
    if (failures.length > 0) {
      console.error(`preset-health FAILED: ${failures.length} row(s) cannot mount on dsh ${version}`);
      for (const failure of failures) console.error(`  - ${failure.id} [${failure.status}]: ${failure.detail}`);
    }
    if (drift.length > 0) {
      console.error(`preset-health FAILED: ${drift.length} structural drift(s) from the shipped standard preset`);
    }
    if (relativeRows.length > 0) {
      console.error('preset-health FAILED: the preset tool row uses a relative specifier, which never resolves in a preset');
    }
    if (countDrift.length > 0) {
      console.error(`preset-health FAILED: ${countDrift.length} tool-count claim(s) do not match the registered tools`);
    }
    if (orderDrift.length > 0) {
      console.error(`preset-health FAILED: ${orderDrift.length} preset order collision(s) with a shipped preset`);
      for (const line of orderDrift) console.error(`  - ${line}`);
    }
    if (declaredProblems.length > 0) {
      console.error(`preset-health FAILED: ${declaredProblems.length} package manifest(s) do not declare dsh ${version} compatible`);
      for (const problem of declaredProblems) console.error(`  - ${problem}`);
    }
    process.exit(1);
  }
  console.log(`preset-health OK: all ${rows.length} rows load on dsh ${version}, the preset is the shipped standard plus the molbio rows, and ${hasPanelManifest ? 'both manifests declare' : 'the root manifest declares'} that version compatible`);
  console.log(`specifier OK: the preset names the package (${selfName}), so Node resolves it from the profile — no copied directory to keep in sync`);
  console.log(`order OK: ${ownOrder} collides with no shipped preset`);
}

/**
 * The declared compatibility of EVERY package manifest for the harness a run
 * actually used.
 *
 * `engines.dsh` says "this range may work"; `dsh.compatibility.dshReleases`
 * says "this exact build was run". The store reads the second one, and nothing
 * else in this suite reads it — so a harness bump that the manifests never
 * record is silent: the guards are green while the store still calls the
 * build `unknown`, or omits it. 0.25.2 makes the declaration part of
 * `preset-health`, which already knows which harness it validated.
 *
 * Exported so `test/drift-probe.mjs` can drive it with a mutated manifest —
 * rules.md rule 9: a guard nobody has seen fail is not a guard.
 *
 * @param {object[]} manifests parsed `package.json` documents.
 * @param {string} version the installed harness version.
 * @returns {string[]} one line per manifest that does not say `compatible`.
 */
export function compatibilityProblems(manifests, version) {
  const problems = [];
  for (const manifest of manifests) {
    const state = manifest?.dsh?.compatibility?.dshReleases?.[version];
    if (state !== 'compatible') {
      problems.push(`${manifest?.name ?? '(unnamed manifest)'} declares dsh ${version} as ${state === undefined ? 'absent' : JSON.stringify(state)}`);
    }
  }
  return problems;
}

/**
 * Relative plugin specifiers in a composition.
 *
 * A relative specifier does NOT resolve inside a preset on 0.1.7-alpha.1: the
 * preset mounts, the entry is never imported, and the mode loads zero tools.
 * Exported so `test/drift-probe.mjs` can drive it against a mutated composition
 * — rules.md rule 9: a guard nobody has seen fail is not a guard.
 *
 * @param {string} compositionText one patch layer's source.
 * @returns {string[]} every `./plugins/...` specifier it names, in file order.
 */
function relativeSpecifiers(compositionText) {
  return [...compositionText.matchAll(/name:\s*'?(\.\/plugins\/[^']+)'?/g)].map((match) => match[1]);
}

/**
 * The preset one patch layer declares, or undefined when it declares none.
 *
 * Reads the identity and order under `config:` — not the declaration row's own
 * `id`, which is `preset-<id>` by convention. Only a layer naming
 * `dsh-agent-preset` declares a preset at all: this package's own patch layer
 * carries plugin rows too, and those must not be mistaken for one.
 *
 * @param {string} text one patch layer's source.
 * @returns {{id: string|undefined, order: number}|undefined}
 */
function presetOrderDeclared(text) {
  const at = text.indexOf('@deepseek-ai/dsh-agent-preset');
  if (at === -1) return undefined;
  const body = text.slice(at);
  const id = /^\s*id:\s*([a-z0-9][\w-]*)\s*$/m.exec(body)?.[1];
  const order = Number(/^\s*order:\s*(\d+)\s*$/m.exec(body)?.[1]);
  return Number.isFinite(order) ? { id, order } : undefined;
}

/**
 * Order collisions between our preset and the shipped ones.
 *
 * The picker sorts by `order ?? Infinity` and breaks ties with `id.localeCompare`,
 * so a shared number turns the displayed order into alphabetical accident —
 * which is how `order: 2` (colliding with the shipped `ptc`) sorted us LAST.
 *
 * @param {number} ownOrder our declared order.
 * @param {Array<{id: string, order: number, file: string}>} shipped the shipped presets.
 * @returns {string[]} one message per collision.
 */
function orderCollisions(ownOrder, shipped) {
  return shipped
    .filter((entry) => entry.order === ownOrder)
    .map((entry) => `order ${entry.order} is already taken by the shipped preset "${entry.id}" (${entry.file})`);
}

// These are exported for `test/drift-probe.mjs`, which drives them against
// deliberately mutated compositions and patch layers: every defect this file
// exists for (a phantom provider row, a dropped upstream `disabled`, a relative
// specifier, an order collision) must FAIL — a guard nobody has seen fail is not
// a guard. `import.meta.main` (Node >= 22) keeps `node test/preset-health.mjs`
// behaving exactly as before.
if (import.meta.main) await main();

export { compositionDrift, toolCountDrift, presetPlugins, asPresetPatch, relativeSpecifiers, presetOrderDeclared, orderCollisions, allowedPersonaPrefix };
