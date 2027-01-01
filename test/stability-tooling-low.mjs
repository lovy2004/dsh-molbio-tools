/**
 * dsh-molbio-tools/test/stability-tooling-low.mjs
 *
 * Regression tests for the remaining Low tooling defects:
 *
 *  - prefetch-report: an explicitly named bad/empty report fails loudly while
 *    an auto-discovered bad report is skipped with a warning;
 *  - --replay: a selector/report combination with no matching recorded results
 *    exits non-zero instead of printing 0/0 and exiting 0;
 *  - harness loaderYaml: parseEntryYaml works without js-yaml installed, and
 *    the legacy js-yaml/entryListSchema fallback still works;
 *  - pipeline cueIndices: an empty/non-string needle cannot spin forever;
 *  - the preset.yml count guard rejects a missing claim (synthetic mutation in
 *    benchmark-coverage.mjs / benchmark-profile.mjs, proved there inline).
 *
 * No model is called and no network is used; child processes are local Node
 * invocations with file-backed stdio (some sandboxes forbid stdio pipes).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { summarizeReportFiles } from '../benchmark/prefetch-report.mjs';
import { loaderYaml } from '../benchmark/harness.mjs';
import { loadTasks } from '../benchmark/score.mjs';
import { cueIndices, segmentMatches } from '../tools/prefetch/pipeline.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

/** Run a Node child with file-backed stdio (spawnSync pipes can be denied). */
async function runCaptured(args, timeout = 120000) {
  const dir = await mkdtemp(join(tmpdir(), 'molbio-tooling-low-'));
  const outPath = join(dir, 'stdout.txt');
  const errPath = join(dir, 'stderr.txt');
  const outFd = openSync(outPath, 'w');
  const errFd = openSync(errPath, 'w');
  try {
    const child = spawnSync(process.execPath, args, {
      cwd: repoRoot,
      stdio: ['ignore', outFd, errFd],
      timeout,
      windowsHide: true,
    });
    return {
      status: child.status,
      signal: child.signal,
      error: child.error,
      stdout: await readFile(outPath, 'utf8'),
      stderr: await readFile(errPath, 'utf8'),
    };
  } finally {
    closeSync(outFd);
    closeSync(errFd);
    await rm(dir, { recursive: true, force: true });
  }
}

const { tasks } = await loadTasks();
const [taskA, taskB] = tasks;
assert.ok(taskA !== undefined && taskB !== undefined, 'the suite needs at least two tasks for the replay selector checks');

// ── (1) prefetch-report: explicit bad files never disappear silently ────────
{
  const dir = await mkdtemp(join(tmpdir(), 'molbio-prefetch-report-'));
  try {
    const good = join(dir, 'good.json');
    const badJson = join(dir, 'bad-json.json');
    const missing = join(dir, 'missing.json');
    const empty = join(dir, 'empty-results.json');
    const unmatched = join(dir, 'unmatched.json');
    const wrongShape = join(dir, 'wrong-shape.json');
    await writeFile(good, JSON.stringify({ results: [{ id: taskA.id, toolCalls: [] }] }), 'utf8');
    await writeFile(badJson, '{not json', 'utf8');
    await writeFile(empty, JSON.stringify({ results: [] }), 'utf8');
    await writeFile(unmatched, JSON.stringify({ results: [{ id: '__no_such_task__', toolCalls: [] }] }), 'utf8');
    await writeFile(wrongShape, JSON.stringify({ results: 'not-an-array' }), 'utf8');

    // Auto-discovered failures stay visible to the caller as non-explicit
    // failures; the CLI turns those into warnings and keeps valid reports.
    const auto = await summarizeReportFiles([good, badJson, missing, empty, unmatched, wrongShape], tasks);
    assert.equal(auto.reports.length, 1, 'only the valid report is summarised');
    assert.equal(auto.failures.length, 5, 'every unusable auto-discovered report is reported as a failure');
    assert.ok(auto.failures.every((failure) => failure.explicit === false), 'auto failures are not marked explicit');
    const reasons = new Map(auto.failures.map((failure) => [failure.path, failure.message]));
    assert.match(reasons.get(badJson), /invalid JSON/);
    assert.match(reasons.get(missing), /cannot read report/);
    assert.match(reasons.get(empty), /no results match/);
    assert.match(reasons.get(unmatched), /no results match/);
    assert.match(reasons.get(wrongShape), /not a benchmark report/);

    const oneExplicit = await summarizeReportFiles([badJson, good], tasks, { explicit: new Set([badJson]) });
    assert.equal(oneExplicit.reports.length, 1);
    assert.equal(oneExplicit.failures.length, 1);
    assert.equal(oneExplicit.failures[0].path, badJson);
    assert.equal(oneExplicit.failures[0].explicit, true, 'a named path must be marked explicit');

    const badCli = await runCaptured([join(repoRoot, 'benchmark', 'prefetch-report.mjs'), badJson, good]);
    assert.notEqual(badCli.status, 0, 'a named bad report must make the CLI exit non-zero even with another valid report');
    assert.ok(badCli.stderr.includes(badJson), 'stderr must name the explicit bad report');
    assert.match(badCli.stderr, /prefetch-report: error:/);
    assert.ok(badCli.stdout.includes(good), 'valid reports are still summarised');

    const goodCli = await runCaptured([join(repoRoot, 'benchmark', 'prefetch-report.mjs'), good]);
    assert.equal(goodCli.status, 0, 'a valid explicit report must still exit 0: ' + goodCli.stderr);
    assert.match(goodCli.stdout, /tasks 1/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ── (2) --replay: no matching recorded results is an error, not 0/0 pass ────
{
  const dir = await mkdtemp(join(tmpdir(), 'molbio-replay-'));
  try {
    const replayPath = join(dir, 'replay.json');
    const emptyPath = join(dir, 'empty.json');
    const malformedPath = join(dir, 'malformed.json');
    const recorded = {
      id: taskA.id,
      category: taskA.category,
      tier: taskA.tier,
      passed: false,
      tools_ok: false,
      args_ok: false,
      answer_ok: false,
      failures: [],
      toolCalls: [],
      toolResults: [],
      answer: '',
      usage: {},
      ms: 0,
      exitCode: 0,
      timedOut: false,
    };
    const report = (results) => ({
      startedAt: 'synthetic',
      harnessVersion: 'test',
      harnessRoot: 'test',
      profile: 'test',
      summary: { total: results.length, passed: 0 },
      results,
    });
    await writeFile(replayPath, JSON.stringify(report([recorded])), 'utf8');
    await writeFile(emptyPath, JSON.stringify(report([])), 'utf8');
    await writeFile(malformedPath, '{broken', 'utf8');

    const runPath = join(repoRoot, 'benchmark', 'run.mjs');
    const noMatch = await runCaptured([runPath, '--replay', replayPath, '--task', taskB.id]);
    assert.notEqual(noMatch.status, 0, 'a replay with zero matching recorded results must exit non-zero');
    assert.match(noMatch.stderr, /no recorded results/);
    assert.equal(noMatch.stdout.includes('0/0'), false, '0/0 must not be printed as if it were a score');

    const legal = await runCaptured([runPath, '--replay', replayPath, '--task', taskA.id]);
    assert.ok(legal.status === 0 || legal.status === 1, 'a non-empty replay must produce a score (got ' + String(legal.status) + ': ' + legal.stderr + ')');
    assert.match(legal.stdout, /\d+\/1 passed/, 'the one recorded result must be re-graded');
    assert.equal(/no recorded results/.test(legal.stderr), false, 'a legal replay must not report an empty selection');

    const emptyReport = await runCaptured([runPath, '--replay', emptyPath, '--task', taskA.id]);
    assert.notEqual(emptyReport.status, 0, 'a report with no recorded results must not exit 0');
    assert.match(emptyReport.stderr, /contains no recorded results/);

    const malformed = await runCaptured([runPath, '--replay', malformedPath, '--task', taskA.id]);
    assert.notEqual(malformed.status, 0, 'an unreadable/malformed replay report must not exit 0');
    assert.match(malformed.stderr, /cannot read replay report/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ── (3) loaderYaml: modern parser works without js-yaml; legacy still works ─
async function writePackage(root, name, files) {
  const dir = join(root, 'node_modules', ...name.split('/'));
  await mkdir(dir, { recursive: true });
  for (const [file, contents] of Object.entries(files)) await writeFile(join(dir, file), contents, 'utf8');
}

async function makeFakeHarness(prefix, { include, jsYaml }) {
  const root = await mkdtemp(join(tmpdir(), prefix));
  await writePackage(root, '@deepseek-ai/cordis-plugin-include', {
    'package.json': JSON.stringify({ name: '@deepseek-ai/cordis-plugin-include', version: '0.0.0-test', type: 'module', main: 'index.mjs' }),
    'index.mjs': include,
  });
  if (jsYaml !== undefined) {
    await writePackage(root, 'js-yaml', {
      'package.json': JSON.stringify({ name: 'js-yaml', version: '0.0.0-test', type: 'module', main: 'index.mjs' }),
      'index.mjs': jsYaml,
    });
  }
  return root;
}

{
  const roots = [];
  try {
    const modernRoot = await makeFakeHarness('molbio-harness-modern-', {
      include: [
        'export function parseEntryYaml(text) { return { modern: text }; }',
        'export function stringifyEntryYaml(document) { return "modern:" + JSON.stringify(document); }',
      ].join('\n'),
    });
    roots.push(modernRoot);
    const modern = await loaderYaml(modernRoot);
    assert.match(modern.describe, /parseEntryYaml/);
    assert.deepEqual(modern.parse('hello'), { modern: 'hello' }, 'parseEntryYaml must be used without importing js-yaml');
    assert.equal(modern.dump([{ id: 'probe' }]), 'modern:[{"id":"probe"}]');

    const legacyRoot = await makeFakeHarness('molbio-harness-legacy-', {
      include: 'export const entryListSchema = { name: "legacy-schema" };',
      jsYaml: [
        'export default {',
        '  load(text, options) { return { text, schema: options?.schema ?? null }; },',
        '  dump(document, options) { return JSON.stringify({ document, schema: options?.schema ?? null, noRefs: options?.noRefs, lineWidth: options?.lineWidth }); },',
        '};',
      ].join('\n'),
    });
    roots.push(legacyRoot);
    const legacy = await loaderYaml(legacyRoot);
    assert.deepEqual(legacy.parse('hello'), { text: 'hello', schema: { name: 'legacy-schema' } });
    assert.deepEqual(JSON.parse(legacy.dump([{ id: 'probe' }])), {
      document: [{ id: 'probe' }],
      schema: { name: 'legacy-schema' },
      noRefs: true,
      lineWidth: -1,
    }, 'the legacy js-yaml/entryListSchema dump fallback must still work');
    assert.match(legacy.describe, /js-yaml/);

    const hybridRoot = await makeFakeHarness('molbio-harness-hybrid-', {
      include: [
        'export function parseEntryYaml(text) { return { hybrid: text }; }',
        'export const entryListSchema = { name: "legacy-schema" };',
      ].join('\n'),
      // No js-yaml: parsing must still work, only dump needs the missing package.
    });
    roots.push(hybridRoot);
    const hybrid = await loaderYaml(hybridRoot);
    assert.deepEqual(hybrid.parse('hello'), { hybrid: 'hello' });
    assert.throws(() => hybrid.dump([{ id: 'probe' }]), /js-yaml is required/, 'a missing dump fallback dependency is reported when dump is called');
  } finally {
    for (const root of roots) await rm(root, { recursive: true, force: true });
  }
}

// ── (4) cueIndices: empty/non-string needles contribute no matches ───────────
{
  assert.deepEqual(cueIndices('abc', { needle: '' }), [], 'the direct helper returns no offsets for an empty needle');
  assert.deepEqual(cueIndices('abc', { needle: 42 }), [], 'the direct helper returns no offsets for a non-string needle');
  for (const needle of [undefined, null, '', 0, false, {}, []]) {
    const segments = segmentMatches('abcabc', [{
      key: 'k',
      order: 0,
      cues: [{ term: 't', weight: 1, needle }],
    }]);
    assert.deepEqual(
      segments,
      [{ key: 'k', order: 0, matches: [] }],
      'needle ' + JSON.stringify(needle) + ' must produce no matches (and must not loop)',
    );
  }
  const valid = segmentMatches('aaaa', [{
    key: 'k',
    order: 0,
    cues: [{ term: 't', weight: 1, needle: 'aa' }],
  }]);
  assert.deepEqual(valid[0].matches[0].indices, [0, 2], 'valid needles keep their existing non-overlapping offsets');
}

console.log('stability-tooling-low checks passed');
