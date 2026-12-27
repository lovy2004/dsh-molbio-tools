/**
 * dsh-molbio-tools/test/drift-probe.mjs
 *
 * Does the preset drift guard actually catch drift?
 *
 * `test/preset-health.mjs` compares `preset/molbio-lab/agent.cordis.yml` against
 * the `standard` preset installed beside the harness. That check is only worth
 * its runtime if it FAILS on the defects it exists for — and the two defects
 * that actually reached a release both slipped through the previous guard, which
 * compared row IDs only:
 *
 *   - v17 shipped `@deepseek-ai/dsh-workflow-worker-thread`, a provider package
 *     no released DSH installs. The row mounted nothing and the preset died at
 *     load. The id comparison saw a row named `workflow-worker-thread`, noted it
 *     as drift, printed a note, and exited 0.
 *   - The same composition enabled `tool-ralph`, which the then-shipped
 *     `standard` preset carried with `disabled: true`. Same row id, so the guard
 *     was blind to it. (0.2.1-rc.2 no longer ships that row; the probe mutates
 *     `tool-plugin-manager`, which it still ships disabled.)
 *
 * So this file mutates a copy of the composition and asserts the guard reports
 * the mutation, then asserts a clean composition reports NOTHING (a guard that
 * fires on everything is equally useless).
 *
 * Usage: node test/drift-probe.mjs [--dsh <harness root>]
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compositionDrift, toolCountDrift, presetPlugins, asPresetPatch, relativeSpecifiers, presetOrderDeclared, orderCollisions, specifierProblem, compatibilityProblems, ALLOWED_PERSONA_PREFIX } from './preset-health.mjs';
// The three helpers this probe used to carry its own copies of. Duplicating
// `findHarnessRoot` was the worst of them: the probe could resolve a DIFFERENT
// harness than `preset-health` validated against, so a mutation experiment could
// "pass" while guarding nothing.
import { findHarnessRoot, importPackage, readComposition } from '../benchmark/harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

const argv = process.argv.slice(2);
const dshFlag = argv.indexOf('--dsh');
const explicitHarness = dshFlag === -1 ? undefined : argv[dshFlag + 1];
const harnessRoot = explicitHarness ?? findHarnessRoot(undefined);
assert.ok(harnessRoot !== undefined, 'could not locate an installed DSH harness (pass --dsh <root> or set DSH_HARNESS_ROOT)');

/** Rows with nested group children flattened inline, in composition order. */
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

// The shipped `standard` preset is a bundle patch now, not a scanned
// `agent.cordis.yml` (0.1.7-alpha.1 removed `@deepseek-ai/dsh-agent-presets`).
// Both sides are read through `presetPlugins`, so this probe exercises the same
// container walk the real guard uses.
const standardCandidates = [
  join(harnessRoot, 'node_modules', '@deepseek-ai', 'dsh-web-app', 'presets', 'standard.patch.yml'),
  join(harnessRoot, 'node_modules', '@deepseek-ai', 'dsh-agent-presets', 'presets', 'standard', 'agent.cordis.yml'),
];
const standardPath = standardCandidates.find((path) => existsSync(path));
assert.ok(standardPath !== undefined, `the shipped standard preset is installed at one of ${standardCandidates.join(', ')}`);

const standardRows = orderedRows(presetPlugins(await readComposition(standardPath, harnessRoot)));
const mineRows = orderedRows(presetPlugins(await readComposition(join(repoRoot, 'cordis.patch.yml'), harnessRoot)));
console.log(`harness : ${harnessRoot}`);
console.log(`standard: ${standardPath}`);
console.log(`rows    : standard ${standardRows.length}, molbio-lab ${mineRows.length}\n`);

let failed = 0;
let total = 0;
const check = (name, run) => {
  total += 1;
  try {
    run();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`  FAIL ${name}`);
    console.error(`       ${String(error?.message ?? error).split('\n')[0]}`);
  }
};

const withRow = (id, patch) => mineRows.map((row) => (row?.id === id ? { ...row, ...patch } : row));
const withoutRow = (id) => mineRows.filter((row) => row?.id !== id);
/**
 * The drift a mutated row list produces, read back OUT of the patch container.
 *
 * `rows` is already flattened (`mineRows` below), so this must NOT flatten
 * again: `orderedRows` on an already-flattened list re-enters each group row's
 * `config` and emits its children a second time, which shows up as spurious
 * row-order drift.
 */
const driftText = (rows) => compositionDrift(standardRows, presetPlugins(asPresetPatch(rows))).join(' | ');

// ── the guard stays quiet when the composition is right ─────────────────────

check('the shipped composition produces no drift at all', () => {
  assert.deepEqual(compositionDrift(standardRows, mineRows), []);
});

// ── the two defects that reached a release ─────────────────────────────────

check('a phantom provider package is caught (v17: dsh-workflow-worker-thread)', () => {
  // The real defect replaced the row wholesale: a different id AND a different
  // package name. The guard has no row to pair it with, so it must report the
  // pair (a row upstream no longer finds, and a row upstream does not ship) —
  // which is exactly how an operator reads the two packages in the diff. The
  // mutated row is whichever upstream row exists today; dsh 0.4.0-rc.1 adds
  // `progress-updates`, so the phantom replaces that one.
  const mutated = withRow('progress-updates', {
    id: 'updates-worker-thread',
    name: '@deepseek-ai/dsh-updates-worker-thread',
  });
  const text = driftText(mutated);
  assert.match(text, /missing row "progress-updates" \(shipped standard has it\)/, text);
  assert.match(text, /extra row "updates-worker-thread" \(not in shipped standard\)/, text);
});

check('an upstream `disabled: true` that was dropped is caught (v17: tool-plugin-manager)', () => {
  // v17 mutates whichever row the shipped standard carries disabled: the
  // mechanism is the same, and naming a row upstream has since dropped would
  // make this probe pass by mutating nothing.
  const text = driftText(withRow('tool-plugin-manager', { disabled: undefined }));
  assert.match(
    text,
    /row "tool-plugin-manager": upstream ships it disabled and this preset enables it/,
    text,
  );
});

// ── the other ways a copied composition rots ───────────────────────────────

check('a renamed package under an unchanged id is caught', () => {
  const text = driftText(withRow('tool-web', { name: '@deepseek-ai/dsh-tool-web-fetch' }));
  assert.match(text, /row "tool-web": name "@deepseek-ai\/dsh-tool-web" -> "@deepseek-ai\/dsh-tool-web-fetch"/, text);
});

check('a changed config is caught', () => {
  const text = driftText(withRow('tool-web', { config: { fetch: false, searchTimeoutMs: 60000 } }));
  assert.match(text, /row "tool-web": config differs/, text);
});

check('the persona prefix is the one narrow allowed config deviation', () => {
  const persona = mineRows.find((row) => row?.id === 'persona');
  assert.equal(persona?.config?.prefix, ALLOWED_PERSONA_PREFIX, 'the preset carries the agreed molecular-biology prefix');
  const oldPrefix = 'You are a coding agent powered by the {{model}} model.';
  assert.deepEqual(
    compositionDrift(standardRows, presetPlugins(asPresetPatch(withRow('persona', { config: { prefix: oldPrefix } })))),
    [],
    'the upstream prefix itself is still equal to standard',
  );
  const altered = withRow('persona', { config: { ...persona.config, prefix: `${ALLOWED_PERSONA_PREFIX} Extra.` } });
  assert.match(driftText(altered), /row "persona": config differs/, 'a different persona prefix is still drift');
  const withSuffix = withRow('persona', { config: { ...persona.config, suffix: 'extra' } });
  assert.match(driftText(withSuffix), /row "persona": config differs/, 'a suffix is NOT allowed by the persona permit');
  const withExtra = withRow('persona', { config: { ...persona.config, extra: true } });
  assert.match(driftText(withExtra), /row "persona": config differs/, 'an extra persona config key is still caught');
});


check('a changed isolate realm is caught', () => {
  // 0.4.0-rc.1 dropped the `delegation` group; `planning` still carries an
  // isolate realm, so mutate the realm mechanism there without depending on a
  // row the upstream release removed.
  const mutated = mineRows.map((row) => (row?.id === 'planning' ? { ...row, isolate: {} } : row));
  assert.match(driftText(mutated), /row "planning": isolate realm differs/, driftText(mutated));
});

check('a dropped upstream row is caught', () => {
  assert.match(driftText(withoutRow('present')), /missing row "present"/, driftText(withoutRow('present')));
});

check('an unexpected extra row is caught, while tool-molbio is allowed', () => {
  const extra = [...mineRows, { id: 'tool-something-else', name: '@deepseek-ai/dsh-tool-web' }];
  const text = driftText(extra);
  assert.match(text, /extra row "tool-something-else"/, text);
  assert.doesNotMatch(text, /extra row "tool-molbio"/, text);
});

check('reordering the rows is caught', () => {
  const reordered = [...mineRows];
  const from = reordered.findIndex((row) => row?.id === 'tool-ask-user');
  const to = reordered.findIndex((row) => row?.id === 'tool-todo');
  assert.ok(from !== -1 && to !== -1, 'both rows exist');
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved);
  assert.match(driftText(reordered), /row order: position \d+ is "tool-todo" here and "tool-ask-user"/, driftText(reordered));
});

// ── the tool-count claim in preset.yml ─────────────────────────────────────
// v19 grew the toolset from 52 to 57 while `preset.yml` kept advertising 52,
// so the mode picker showed a wrong number for a whole release. The guard that
// now checks it is worth exactly as much as its ability to fail.

check('the tool-count guard is quiet when the claim matches', () => {
  assert.deepEqual(toolCountDrift('标准编码能力 + 57 个 molbio_* 工具（…）。', 57), []);
  assert.deepEqual(toolCountDrift('the standard agent plus 57 tools', 57), []);
  // Counts attributed to something else must not be mistaken for the toolset.
  assert.deepEqual(toolCountDrift('90+ 限制酶、2–50 条序列、57 个 molbio_* 工具', 57), []);
  assert.deepEqual(toolCountDrift('no claim here at all', 57), []);
});

check('a stale tool count in the description is caught (v19: 52 while 57 shipped)', () => {
  const stale = toolCountDrift('标准编码能力 + 52 个 molbio_* 工具（…）。', 57);
  assert.equal(stale.length, 1, 'the stale claim is reported');
  assert.match(stale[0], /claims 52 tools but the plugin registers 57/, stale[0]);
  assert.match(toolCountDrift('the standard agent plus 52 tools', 57).join(' | '), /claims 52 tools but the plugin registers 57/);
});

check('a description with no tool count is not forced to carry one', () => {
  assert.deepEqual(toolCountDrift('分子生物学专属模式：标准编码能力 + molbio 工具集。', 57), []);
});

// ── the two composition checks that had no mutation proof ───────────────────
// rules.md rule 9 called the specifier check and the order check mutation-proven
// while this probe imported nothing but compositionDrift/toolCountDrift, so the
// claim was unbacked. They are exported now, and driven here.

check('the specifier guard is quiet on a package name and catches a relative path', () => {
  assert.deepEqual(relativeSpecifiers("      - id: tool-molbio\n        name: 'dsh-molbio-tools'\n"), []);
  assert.deepEqual(
    relativeSpecifiers("      - id: tool-molbio\n        name: './plugins/dsh-molbio-tools-v20/index.mjs'\n"),
    ['./plugins/dsh-molbio-tools-v20/index.mjs'],
    'a relative specifier is reported',
  );
});

check('a row naming a removed package subpath is caught (the 0.2.2-rc.1 list-agents trap)', () => {
  // 0.2.2-rc.1 folded `list_agents` into `@deepseek-ai/dsh-tool-subagent-control`
  // and dropped its `./list-agents` export. `packageInstalled` still finds the
  // package ROOT, so only a real specifier resolution notices — and this probe
  // must not depend on one version's removals to prove the guard works. A
  // subpath no release can export is the version-independent mutation.
  const base = '@deepseek-ai/dsh-tool-subagent-control';
  assert.equal(specifierProblem(base, harnessRoot), undefined, 'the package root resolves');
  assert.equal(specifierProblem(`${base}/package.json`, harnessRoot), undefined, 'an exported subpath resolves');
  const problem = specifierProblem(`${base}/no-such-subpath`, harnessRoot);
  assert.ok(problem !== undefined, 'an unexported subpath is rejected');
  assert.match(problem, /does not resolve/, problem);
});

check('the order guard reads the order under config, not the declaration row id', () => {
  const layer = [
    '  - id: preset-mine',
    "    name: '@deepseek-ai/dsh-agent-preset'",
    '    config:',
    '      id: mine',
    '      order: 5',
  ].join('\n');
  assert.deepEqual(presetOrderDeclared(layer), { id: 'mine', order: 5 }, 'the config identity, not `preset-mine`');
  // A layer that only carries plugin rows declares no preset at all.
  assert.equal(presetOrderDeclared("  - id: tool-molbio\n    name: 'dsh-molbio-tools'\n"), undefined);
});

check('an order collision with a shipped preset is caught, a free number is not', () => {
  const shipped = [
    { id: 'standard', order: 1, file: 'standard.patch.yml' },
    { id: 'ptc', order: 2, file: 'ptc.patch.yml' },
  ];
  assert.deepEqual(orderCollisions(5, shipped), [], 'a free number is quiet');
  const collision = orderCollisions(2, shipped);
  assert.equal(collision.length, 1, 'the collision is reported');
  assert.match(collision[0], /order 2 is already taken by the shipped preset "ptc" \(ptc\.patch\.yml\)/, collision[0]);
});

check('a manifest that does not declare the installed harness is caught', () => {
  const version = JSON.parse(readFileSync(join(harnessRoot, 'package.json'), 'utf8')).version;
  const real = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  const panelPath = join(repoRoot, 'packages', 'molbio-panel', 'package.json');
  const shipped = [real];
  if (existsSync(panelPath)) shipped.push(JSON.parse(readFileSync(panelPath, 'utf8')));
  assert.deepEqual(compatibilityProblems(shipped, version), [], 'the shipped manifest(s) declare the harness under test');
  const absent = JSON.parse(JSON.stringify(real));
  delete absent.dsh.compatibility.dshReleases[version];
  assert.match(compatibilityProblems([absent], version).join('\n'), /declares dsh \S+ as absent/);
});

check('a manifest that downgrades the installed harness to unknown is caught', () => {
  const version = JSON.parse(readFileSync(join(harnessRoot, 'package.json'), 'utf8')).version;
  const real = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  const downgraded = JSON.parse(JSON.stringify(real));
  downgraded.dsh.compatibility.dshReleases[version] = 'unknown';
  assert.match(compatibilityProblems([downgraded], version).join('\n'), /as "unknown"/);
  // A manifest from another package (the panel) is checked independently when
  // the repository copy is present; a root npm tarball intentionally omits it.
  const panelPath = join(repoRoot, 'packages', 'molbio-panel', 'package.json');
  if (existsSync(panelPath)) {
    const panel = JSON.parse(readFileSync(panelPath, 'utf8'));
    panel.dsh.compatibility.dshReleases[version] = 'compatible';
    assert.deepEqual(compatibilityProblems([panel], version), []);
  }
});

console.log('');
if (failed > 0) {
  console.error(`drift-probe FAILED: ${failed} check(s) — the preset drift guard is not doing its job`);
  process.exit(1);
}
console.log(`drift-probe passed: the guard is quiet on the shipped composition and catches all ${total - 1} mutations`);
