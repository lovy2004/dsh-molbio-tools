/**
 * dsh-molbio-tools/test/benchmark-profile.mjs
 *
 * Guard the benchmark's headless profile against preset drift.
 *
 * ── What this protects ─────────────────────────────────────────────────────
 *
 * The Web surface gets the 57 tools from the "Molecular Biology Lab" agent
 * preset. The benchmark cannot: `dsh-headless` refuses a session that runs
 * under an agent preset ("the one-shot runner does not compose"), so
 * `benchmark/profile.mjs` reconstructs the toolset as HOST rows.
 *
 * A reconstruction is a second source of truth, and this repository has been
 * bitten by exactly that before (`preset.yml` advertised 52 tools through the
 * whole v19 cycle because nothing compared the claim to the registration). So
 * the reconstruction is checked rather than trusted:
 *
 *  1. **Row coverage.** Every preset row is either mounted by the benchmark or
 *     named in `SKIPPED_ROWS` with a reason. A row added upstream cannot
 *     disappear quietly — it fails here until someone classifies it.
 *  2. **Row fidelity.** A mounted row must equal the preset's row field for
 *     field (`id`, `name`, `config`, `disabled`), compared through the Loader's
 *     own YAML dialect so a `!!js` expression is the same node on both sides.
 *  3. **Tool completeness.** The `tool-molbio` row must be mounted, and the
 *     package's registered tool count must match what `preset.yml` advertises.
 *  4. **No self-contradiction.** Every row in `SKIPPED_ROWS` must still exist in
 *     the preset: a stale exemption is how a guard rots into a rubber stamp.
 *
 *  5. **Link target.** A throwaway profile under the system temp directory is
 *     generated, pointed at a decoy checkout, and regenerated: `writeProfile`
 *     must repoint the package link at THIS checkout without deleting the old
 *     checkout. (`benchmark/profile.mjs --check` reports the same target for the
 *     user's real profile.)
 *
 * It deliberately does NOT inspect the user's real profile directory on disk:
 * that is a user-owned path built by a separate command. `benchmark/profile.mjs
 * --check` compares the written file, and `benchmark/run.mjs --offline` proves
 * the values still match the tools.
 *
 * Exit code non-zero = do not ship.
 */

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { benchmarkProfileRows, checkProfile, profileDir, resolveDisabled, samePath, SKIPPED_ROWS, writeProfile } from '../benchmark/profile.mjs';
import { findHarnessRoot, launcherCommand, loaderYaml, readComposition } from '../benchmark/harness.mjs';
import { presetPlugins } from './preset-rows.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const PRESET = join(repoRoot, 'preset', 'molbio-lab', 'agent.cordis.yml');

const failures = [];
const notes = [];

/**
 * Compare two rows for equality, through their serialized form.
 *
 * The Loader's `!!js` tag parses to `{ __jsExpr }`, which is an object and so
 * compares unequal to the identical-looking string a hand-written expectation
 * would use. Comparing `JSON.stringify` output keeps the check in the same
 * dialect the Loader reads, without depending on key order in the source file.
 */
function sameRow(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Check preset.yml's advertised tool count, rejecting a missing claim.
 * A regex miss used to skip this check silently, which is how a reworded
 * description turned the guard into a no-op.
 */
function assertPresetToolCount(presetYmlText, registeredCount) {
  const claimed = /(\d+)\s*个\s*molbio_|\b(\d+)\s+tools\b/.exec(presetYmlText);
  if (claimed === null) {
    throw new Error('preset.yml no longer contains a recognizable tool-count claim ("N 个 molbio_" or "N tools"); update this guard regex instead of skipping the comparison');
  }
  const claimedCount = Number(claimed[1] ?? claimed[2]);
  if (claimedCount !== registeredCount) {
    throw new Error(`preset.yml advertises ${claimedCount} molbio tool(s) but the plugin registers ${registeredCount}`);
  }
  return claimedCount;
}

/** Remove a link/junction in a test temp tree without recursing into its target. */
async function removeLinkEntry(path) {
  try {
    await unlink(path);
    return;
  } catch (error) {
    if (error?.code === 'ENOENT') return;
  }
  try {
    await rmdir(path);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}

/** The `tool-molbio` row's registered tool count, read from the plugin itself. */
async function registeredToolCount() {
  const registered = [];
  const plugin = await import('../index.mjs');
  plugin.apply({
    systemPrompt: { section() {} },
    get() {
      return undefined;
    },
    tools: {
      register(definition) {
        registered.push(definition);
      },
    },
  });
  return registered.length;
}

async function main() {
  const harnessRoot = findHarnessRoot(undefined);
  if (harnessRoot === undefined) {
    console.error('benchmark-profile: could not locate an installed DSH harness (set DSH_HARNESS_ROOT)');
    process.exit(2);
  }

  try {
    const { dump } = await loaderYaml(harnessRoot);
    const probe = dump([{ id: 'probe' }]);
    if (typeof probe !== 'string' || !probe.includes('id: probe')) failures.push('loaderYaml dump did not round-trip a probe entry');
  } catch (error) {
    failures.push(`loaderYaml dump is not available on this harness: ${String(error)}`);
  }

  try {
    const launcher = await launcherCommand(harnessRoot);
    if (!existsSync(launcher.entry)) failures.push(`benchmark launcher entry does not exist: ${launcher.entry}`);
    else notes.push(`launcher resolves to ${launcher.entry}`);
  } catch (error) {
    failures.push(`benchmark launcher cannot be resolved: ${String(error)}`);
  }

  const document = await readComposition(PRESET, harnessRoot);
  const presetRows = presetPlugins(document);
  if (presetRows.length === 0) {
    console.error(`benchmark-profile FAILED: ${PRESET} declares no rows — the guard would pass vacuously`);
    process.exit(1);
  }

  // The shipped baseline: initial visibility is the loader only; concrete tools
  // are prefetched from the user message. Changing this is a project-level
  // decision (see docs/ab-tools-2026-12-20.md and the default-baseline record).
  const defaultConfig = presetRows.find((row) => row?.id === 'tool-molbio')?.config;
  if (defaultConfig?.toolLoading !== 'on-demand'
    || defaultConfig?.guidanceMode !== 'grouped'
    || defaultConfig?.prefetchMode !== 'tools'
    || !Array.isArray(defaultConfig?.initialToolboxes)
    || defaultConfig.initialToolboxes.length !== 0) {
    failures.push(`tool-molbio must default to 0-starter + prefetchMode tools; got ${JSON.stringify(defaultConfig)}`);
  }

  const { kept, skipped } = benchmarkProfileRows(presetRows);
  const keptIds = new Set(kept.map((row) => row.id));
  const presetIds = new Set(presetRows.map((row) => row?.id ?? row?.name));

  // (1) coverage: every preset row is either mounted or explicitly skipped.
  for (const row of presetRows) {
    const id = row?.id ?? row?.name;
    if (keptIds.has(id)) continue;
    if (skipped.some((entry) => (entry.row?.id ?? entry.row?.name) === id)) continue;
    failures.push(`row "${String(id)}" is neither mounted by the benchmark profile nor named in SKIPPED_ROWS`);
  }

  // (4) no stale exemptions.
  for (const id of SKIPPED_ROWS.keys()) {
    if (!presetIds.has(id)) {
      failures.push(`SKIPPED_ROWS names "${id}", which the preset no longer declares — remove the exemption`);
    }
  }

  // (2) fidelity: the mounted rows ARE the preset's rows.
  for (const row of kept) {
    const original = presetRows.find((candidate) => (candidate?.id ?? candidate?.name) === row.id);
    if (original === undefined) {
      failures.push(`mounted row "${String(row.id)}" does not exist in the preset`);
      continue;
    }
    if (!sameRow(row, original)) {
      failures.push(`mounted row "${String(row.id)}" differs from the preset row: benchmark=${JSON.stringify(row)} preset=${JSON.stringify(original)}`);
    }
  }

  // (3) the toolset itself, and the claim made about it.
  const molbio = kept.find((row) => row.id === 'tool-molbio');
  if (molbio === undefined) {
    failures.push('the benchmark profile does not mount `tool-molbio` — the run would measure an empty toolset');
  } else if (molbio.name !== 'dsh-molbio-tools') {
    failures.push(`\`tool-molbio\` must name the package "dsh-molbio-tools" so Node resolves it from the profile (got ${JSON.stringify(molbio.name)})`);
  }

  const registered = await registeredToolCount();
  const presetYml = await readFile(join(dirname(PRESET), 'preset.yml'), 'utf8');
  // Prove the guard fails for a reworded description (the old silent-skip
  // case) and for a wrong count before applying it to the real preset.
  assert.throws(
    () => assertPresetToolCount('The tool list now lives in the registry.', registered),
    /no longer contains a recognizable tool-count claim/,
    'a preset description without the expected count wording must FAIL, not skip',
  );
  assert.throws(
    () => assertPresetToolCount(`${registered + 1} tools`, registered),
    /advertises/,
    'a preset count that disagrees with the registration must FAIL',
  );
  try {
    const claimedCount = assertPresetToolCount(presetYml, registered);
    notes.push(`tool-molbio registers ${registered} tools and preset.yml claims ${claimedCount}`);
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }

  // The disabled reasoning must stay resolvable: `resolveDisabled` enumerates
  // the `!!js` expressions it accepts, and an unrecognised one is an error, so
  // exercise every row's value here to surface it as a failure rather than as a
  // crash in the middle of a benchmark run.
  for (const row of presetRows) {
    try {
      resolveDisabled(row?.disabled);
    } catch (error) {
      failures.push(`row "${String(row?.id ?? row?.name)}": ${String(error)}`);
    }
  }

  notes.push(`mounted ${kept.length} of ${presetRows.length} preset rows; ${skipped.length} skipped with a reason`);
  for (const entry of skipped) notes.push(`  skip ${String(entry.row?.id ?? entry.row?.name)} — ${entry.reason}`);

  // (5) the generated profile's package link is validated by TARGET, not just
  // by existence. A profile written for an older checkout must be repointed,
  // and repointing must never delete the old checkout the link referred to.
  const tempHome = await mkdtemp(join(tmpdir(), 'molbio-profile-test-'));
  const dshHome = join(tempHome, 'dsh');
  const decoy = join(tempHome, 'old-checkout');
  const link = join(profileDir(dshHome), 'node_modules', 'dsh-molbio-tools');
  try {
    await mkdir(decoy, { recursive: true });
    await writeFile(join(decoy, 'sentinel.txt'), 'old checkout stays intact', 'utf8');
    const decoyReal = await realpath(decoy);
    const generated = await writeProfile({ dshHome, repoRoot, harnessRoot });
    const repoReal = await realpath(repoRoot);
    if (!samePath(generated.link.target, repoReal)) {
      failures.push(`writeProfile linked ${generated.link.path} to ${generated.link.target}, not ${repoReal}`);
    }
    if (!samePath(await realpath(link), repoReal)) failures.push('the profile link does not resolve to this checkout');
    const ok = await checkProfile({ dshHome, repoRoot, harnessRoot });
    if (!ok.ok || ok.state !== 'ok' || !samePath(ok.link.target, repoReal)) {
      failures.push(`checkProfile did not accept a correctly linked profile: ${JSON.stringify(ok)}`);
    }

    // Simulate "an older checkout generated this profile": repoint the link.
    await removeLinkEntry(link);
    await symlink(decoy, link, process.platform === 'win32' ? 'junction' : 'dir');
    const stale = await checkProfile({ dshHome, repoRoot, harnessRoot });
    // Compare the link target through realpath/samePath: on Windows the temp
    // path created by mkdtemp can be an 8.3 short spelling (RUNNER~1) while the
    // resolver reports the long one (runneradmin). A substring check on decoy
    // failed CI for that spelling difference alone.
    if (stale.ok || stale.state !== 'stale' || !samePath(stale.link?.target, decoyReal)) {
      failures.push(`checkProfile did not report a link pointing at another checkout: ${JSON.stringify(stale)}`);
    }
    const refreshed = await writeProfile({ dshHome, repoRoot, harnessRoot });
    if (!samePath(refreshed.link.target, repoReal)) {
      failures.push(`writeProfile did not rebuild a stale link: target ${refreshed.link.target}`);
    }
    if (!samePath(await realpath(link), repoReal)) failures.push('the rebuilt profile link still points at the old checkout');
    if (!existsSync(join(decoy, 'sentinel.txt'))) {
      failures.push('rebuilding the profile link deleted files in the old checkout it pointed at');
    }
    const after = await checkProfile({ dshHome, repoRoot, harnessRoot });
    if (!after.ok || after.state !== 'ok') failures.push(`checkProfile rejected the rebuilt profile: ${JSON.stringify(after)}`);
    notes.push(`profile link: stale target detected and rebuilt to ${repoReal}; old checkout left intact`);
  } catch (error) {
    failures.push(`profile link validation test threw: ${String(error)}`);
  } finally {
    try { await removeLinkEntry(link); } catch { /* best-effort cleanup */ }
    await rm(tempHome, { recursive: true, force: true });
  }

  for (const note of notes) console.log(`  note  ${note}`);
  if (failures.length > 0) {
    console.error(`\nbenchmark-profile FAILED: ${failures.length} problem(s)`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(`\nbenchmark-profile OK: the headless profile reconstructs the preset's toolset (${kept.length} rows, ${registered} tools)`);
}

if (import.meta.main) await main();
