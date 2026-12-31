/**
 * dsh-molbio-tools/test/prefetch-eval-lib.mjs
 *
 * Shared offline evaluator for prefetch fixtures (held-out-style and blind
 * validation). Validates fixture shape and expectations against the live tool
 * registry, computes the concrete-tool metrics, enforces recorded baseline
 * floors, and prints the category breakdown + misses.
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createToolEntries } from '../tools/registry.mjs';
import { TOOL_PREFETCH_DEFAULT_LIMIT, predictTools } from '../tools/prefetch.mjs';

const definitions = new Map(createToolEntries({}).map(({ definition }) => [definition.name, definition]));
const validTools = new Set(definitions.keys());

function payload(name) {
  const definition = definitions.get(name);
  assert.ok(definition !== undefined, `unknown predicted tool ${name}`);
  return definition.description.length + JSON.stringify(definition.parameters).length;
}

export async function loadPrefetchFixture(url) {
  const fixture = JSON.parse(await readFile(url, 'utf8'));
  assert.equal(fixture.version, 1, 'prefetch fixture schema version');
  assert.ok(Array.isArray(fixture.cases) && fixture.cases.length > 0, 'prefetch fixture carries cases');
  return fixture;
}

export function evaluatePrefetchFixture(fixture) {
  const seen = new Set();
  const rows = [];
  for (const entry of fixture.cases) {
    assert.equal(typeof entry.id, 'string');
    assert.ok(entry.id !== '' && !seen.has(entry.id), `duplicate or empty case id ${entry.id}`);
    seen.add(entry.id);
    assert.equal(typeof entry.text, 'string');
    assert.ok(entry.text.trim() !== '', `${entry.id}: empty text`);
    assert.ok(Array.isArray(entry.tags) && entry.tags.length > 0, `${entry.id}: tags required`);
    assert.ok(Array.isArray(entry.expect_tools), `${entry.id}: expect_tools required`);
    assert.equal(new Set(entry.expect_tools).size, entry.expect_tools.length, `${entry.id}: duplicate expected tools`);
    assert.ok(entry.expect_tools.length <= TOOL_PREFETCH_DEFAULT_LIMIT, `${entry.id}: expected set exceeds the top-2 budget`);
    for (const name of entry.expect_tools) assert.ok(validTools.has(name), `${entry.id}: unknown expected tool ${name}`);

    const predicted = predictTools(entry.text);
    assert.ok(predicted.length <= TOOL_PREFETCH_DEFAULT_LIMIT, `${entry.id}: at most two picks`);
    assert.equal(new Set(predicted).size, predicted.length, `${entry.id}: unique picks`);
    for (const name of predicted) assert.ok(validTools.has(name), `${entry.id}: unknown predicted tool ${name}`);
    assert.deepEqual(predictTools(entry.text), predicted, `${entry.id}: prediction is deterministic`);

    const expected = new Set(entry.expect_tools);
    const hits = predicted.filter((name) => expected.has(name));
    const positive = expected.size > 0;
    rows.push({
      id: entry.id,
      tags: entry.tags,
      expected: expected.size,
      predicted,
      hits: hits.length,
      full: positive && hits.length === expected.size,
      top1: positive && expected.has(predicted[0]),
      restraint: !positive && predicted.length === 0,
      extras: predicted.length - hits.length,
      chars: predicted.reduce((total, name) => total + payload(name), 0),
    });
  }
  return { rows, metrics: aggregate(rows) };
}

export function aggregate(cases) {
  const positives = cases.filter((row) => row.expected > 0);
  const negatives = cases.filter((row) => row.expected === 0);
  const expectedTotal = positives.reduce((total, row) => total + row.expected, 0);
  const hitsTotal = cases.reduce((total, row) => total + row.hits, 0);
  const predictedTotal = cases.reduce((total, row) => total + row.predicted.length, 0);
  return {
    cases: cases.length,
    positives: positives.length,
    negatives: negatives.length,
    expectedTotal,
    hitsTotal,
    predictedTotal,
    recall: expectedTotal === 0 ? 1 : Number((hitsTotal / expectedTotal).toFixed(4)),
    precision: predictedTotal === 0 ? 1 : Number((hitsTotal / predictedTotal).toFixed(4)),
    fullCoverage: positives.filter((row) => row.full).length,
    top1Hit: positives.filter((row) => row.top1).length,
    restraintOk: negatives.filter((row) => row.restraint).length,
    extraPicks: cases.reduce((total, row) => total + row.extras, 0),
    meanPayloadChars: Math.round(cases.reduce((total, row) => total + row.chars, 0) / cases.length),
    maxPayloadChars: Math.max(...cases.map((row) => row.chars)),
  };
}

export function assertBaseline(fixture, metrics) {
  const baseline = fixture.baseline;
  assert.ok(baseline !== undefined, 'prefetch fixture records a baseline');
  assert.equal(metrics.cases, baseline.cases, 'case count matches the baseline; update baseline when adding cases');
  assert.equal(metrics.positives, baseline.positives, 'positive count matches baseline');
  assert.equal(metrics.negatives, baseline.negatives, 'negative count matches baseline');
  assert.equal(metrics.expectedTotal, baseline.expectedTotal, 'expected-tool count matches baseline');
  assert.ok(metrics.hitsTotal >= baseline.hitsTotal, `hits regressed: ${metrics.hitsTotal} < ${baseline.hitsTotal}`);
  assert.ok(metrics.fullCoverage >= baseline.fullCoverage, `top-2 coverage regressed: ${metrics.fullCoverage} < ${baseline.fullCoverage}`);
  assert.ok(metrics.top1Hit >= baseline.top1Hit, `top-1 hits regressed: ${metrics.top1Hit} < ${baseline.top1Hit}`);
  assert.ok(metrics.restraintOk >= baseline.restraintOk, `restraint regressed: ${metrics.restraintOk} < ${baseline.restraintOk}`);
  assert.ok(metrics.precision + 1e-9 >= baseline.precision, `precision regressed: ${metrics.precision} < ${baseline.precision}`);
}

export function printSummary(label, fixture, metrics, rows) {
  const baseline = fixture.baseline;
  console.log(`${label} checks passed`);
  console.log(`${label} overall: cases=${metrics.cases} positive=${metrics.positives} negative=${metrics.negatives}; hits=${metrics.hitsTotal}/${metrics.expectedTotal} (recall ${metrics.recall}); precision=${metrics.precision}; full top-2=${metrics.fullCoverage}/${metrics.positives}; top-1=${metrics.top1Hit}/${metrics.positives}; restraint=${metrics.restraintOk}/${metrics.negatives}; extras=${metrics.extraPicks}; payload mean=${metrics.meanPayloadChars} max=${metrics.maxPayloadChars} chars`);
  if (baseline !== undefined) {
    console.log(`${label} baseline: hits=${baseline.hitsTotal}/${baseline.expectedTotal} (recall ${baseline.recall}); precision=${baseline.precision}; full top-2=${baseline.fullCoverage}/${baseline.positives}; top-1=${baseline.top1Hit}/${baseline.positives}; restraint=${baseline.restraintOk}/${baseline.negatives}; payload mean=${baseline.meanPayloadChars} max=${baseline.maxPayloadChars} chars`);
  }
  for (const tag of ['paraphrase', 'negation', 'multi', 'negative', 'file', 'en', 'zh']) {
    const group = rows.filter((row) => row.tags.includes(tag));
    if (group.length === 0) continue;
    const m = aggregate(group);
    console.log(`  ${tag}: recall ${m.recall} precision ${m.precision} full ${m.fullCoverage}/${m.positives} top-1 ${m.top1Hit}/${m.positives} restraint ${m.restraintOk}/${m.negatives}`);
  }
  const misses = rows.filter((row) => row.expected > 0 && !row.full);
  if (misses.length > 0) {
    console.log(`${label} misses (${misses.length}):`);
    for (const row of misses) console.log(`  ${row.id}: expected ${row.expected} got ${row.predicted.join(', ') || '(none)'}`);
  }
  const restraintMisses = rows.filter((row) => row.expected === 0 && !row.restraint);
  if (restraintMisses.length > 0) {
    console.log(`${label} restraint misses (${restraintMisses.length}):`);
    for (const row of restraintMisses) console.log(`  ${row.id}: expected no tool, got ${row.predicted.join(', ')}`);
  }
}
