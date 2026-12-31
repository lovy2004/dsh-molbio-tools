/**
 * dsh-molbio-tools/test/prefetch-ranker.mjs
 *
 * Offline checks for the experimental synthetic-data reranker: deterministic
 * corpus generation, feature-vector/model consistency and pure inference.
 * The learned reranker is NOT wired into the default predictTools() path in
 * this revision (its offline comparison did not beat the rule+BM25 hybrid).
 */

import assert from 'node:assert/strict';
import { createToolEntries } from '../tools/registry.mjs';
import { generateSyntheticExamples, splitSynthetic } from '../build/prefetch-synthetic.mjs';
import { RANKER_MODEL } from '../tools/prefetch/ranker-model.mjs';
import { RANKER_FEATURES, buildRankerRows, rankerProbability, selectLearnedTools } from '../tools/prefetch/ranker.mjs';

const entries = createToolEntries({});
const tools = new Set(entries.map(({ definition }) => definition.name));
const examples = generateSyntheticExamples(entries, { seed: 20261231 });
assert.ok(examples.length > 1000, 'synthetic corpus is non-trivial');
for (const kind of ['en', 'zh', 'file', 'multi', 'negative']) {
  assert.ok(examples.some((example) => example.kind === kind), 'corpus covers ' + kind);
}
for (const example of examples) {
  assert.ok(example.text.trim() !== '');
  assert.ok(Array.isArray(example.expected));
  for (const name of example.expected) assert.ok(tools.has(name), 'synthetic label references a real tool: ' + name);
  if (example.kind === 'multi') assert.equal(example.expected.length, 2);
  if (example.kind === 'negative') assert.equal(example.expected.length, 0);
}
const again = generateSyntheticExamples(entries, { seed: 20261231 });
assert.deepEqual(again, examples, 'synthetic corpus is deterministic for a fixed seed');

const split = splitSynthetic(examples, 0.15, 20261232);
assert.equal(split.train.length + split.validation.length, examples.length);
assert.ok(split.train.length > 0 && split.validation.length > 0);
for (const kind of ['en', 'zh', 'multi', 'negative']) {
  assert.ok(split.validation.some((example) => example.kind === kind), 'validation split covers ' + kind);
}

assert.deepEqual([...RANKER_MODEL.featureNames], [...RANKER_FEATURES], 'model feature order matches the extractor');
assert.equal(RANKER_MODEL.weights.length, RANKER_FEATURES.length);
assert.ok(RANKER_MODEL.weights.every(Number.isFinite));
assert.ok(Number.isFinite(RANKER_MODEL.bias));
assert.ok(RANKER_MODEL.threshold > 0 && RANKER_MODEL.threshold < 1);

const retrieval = {
  ranked: [{ name: 'molbio_gc_content', score: 20 }, { name: 'molbio_plot', score: 5 }],
  scores: new Map([['molbio_gc_content', 20], ['molbio_plot', 5]]),
  query: ['compute', 'gc', 'content', 'sequence'],
};
const rows = buildRankerRows(
  [{ name: 'molbio_gc_content', score: 10, matched: [] }],
  retrieval,
  ['molbio_gc_content'],
  'compute gc content for this sequence',
);
assert.ok(rows.length >= 2);
for (const row of rows) {
  assert.equal(row.features.length, RANKER_FEATURES.length);
  assert.ok(row.features.every(Number.isFinite), 'features are finite');
  const p = rankerProbability(row.features);
  assert.ok(p >= 0 && p <= 1);
}
assert.equal(rows.find((row) => row.name === 'molbio_gc_content').features[RANKER_FEATURES.indexOf('hybridSelected')], 1);

const model = { ...RANKER_MODEL, threshold: 0, weights: new Array(RANKER_FEATURES.length).fill(0), bias: 0 };
assert.equal(selectLearnedTools([], { ranked: [], scores: new Map(), query: [] }, { limit: 2, minScore: 5 }, model).length, 0);
const picked = selectLearnedTools(
  [{ name: 'molbio_gc_content', score: 10, matched: [] }],
  retrieval,
  { limit: 2, minScore: 5 },
  model,
  ['molbio_gc_content'],
  'compute gc content for this sequence',
);
assert.deepEqual(picked, ['molbio_gc_content', 'molbio_plot'], 'ties keep candidate order');
assert.deepEqual(selectLearnedTools([], retrieval, { limit: 0, minScore: 5 }, model), []);
assert.deepEqual(selectLearnedTools([], retrieval, { limit: 2, minScore: 5 }, { ...model, threshold: 2 }), []);

console.log('prefetch ranker experiment checks passed');
console.log('synthetic corpus:', examples.length, 'train/validation:', split.train.length + '/' + split.validation.length, 'features:', RANKER_FEATURES.length);
