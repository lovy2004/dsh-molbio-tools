/**
 * dsh-molbio-tools/test/prefetch-capabilities.mjs
 *
 * Checks the automatically derived capability catalog (BM25 over the live tool
 * registry) and the confidence-gated fusion policy. No model, no network.
 */

import assert from 'node:assert/strict';
import { createToolEntries } from '../tools/registry.mjs';
import { CAPABILITY_RETRIEVAL, capabilityIndexStats, retrieveTools, scoreCapabilities, tokenizeCapabilities } from '../tools/prefetch/capabilities.mjs';
import { normalizeText } from '../tools/prefetch/normalize.mjs';
import { analyzeClauses, positiveClauseText } from '../tools/prefetch/semantics.mjs';
import { predictTools, scoreTools, selectHybridTools } from '../tools/prefetch/pipeline.mjs';

// ── catalog derived from the registry ───────────────────────────────────────

const entries = createToolEntries({});
const stats = capabilityIndexStats();
assert.equal(stats.tools, entries.length, 'the catalog covers every registered tool');
assert.ok(stats.vocabulary > 500, 'the description/schema vocabulary is indexed');
assert.ok(stats.averageDocLength > 50, 'every tool contributes a non-trivial document');
assert.equal(new Set(entries.map(({ definition }) => definition.name)).size, stats.tools);

const tokens = tokenizeCapabilities('The thermodynamic profile of these SEQUENCES with 5-prime ends.');
assert.ok(tokens.includes('thermodynamic'));
assert.ok(tokens.includes('sequence'));
assert.ok(!tokens.includes('the'), 'stopwords are dropped');
assert.ok(!tokenizeCapabilities('ATGCGTACGTACGTACGT').includes('atgcgtacgtacgtacgt'), 'pasted nucleotide runs are dropped');

const duplex = retrieveTools(normalizeText('Full thermodynamic profile of this DNA duplex: enthalpy, entropy, free energy and melting temperature.'));
assert.equal(duplex.ranked[0].name, 'molbio_duplex_thermo');
assert.ok(duplex.ranked[0].score > 10);

const sanger = retrieveTools(normalizeText('I have eight Sanger reads from the same clone. Combine them into a single quality-weighted consensus contig.'));
assert.equal(sanger.ranked[0].name, 'molbio_sanger_assemble');

const sangerQuery = 'I have eight Sanger reads from the same clone. Combine them into a single quality-weighted consensus contig.';
assert.deepEqual(scoreTools(sangerQuery).some((entry) => entry.name === 'molbio_sanger_assemble' && entry.score >= 5), false, 'rule-only evidence is below threshold here');
assert.deepEqual(predictTools(sangerQuery), ['molbio_sanger_assemble'], 'retrieval supplies the missing candidate');

const bed = retrieveTools(normalizeText('I just need the annotations from plasmids/pet28a.gb written out as a BED file.'));
assert.equal(bed.ranked[0].name, 'molbio_feature_export');

const batch = retrieveTools(normalizeText('Run the same summary over every sequence file in the seqs/ folder and write the results as one CSV table.'));
assert.equal(batch.ranked[0].name, 'molbio_batch_analyze');

assert.equal(retrieveTools('').ranked.length, 0, 'empty query retrieves nothing');
assert.equal([...scoreCapabilities('').values()].every((score) => score === 0), true);
assert.deepEqual(
  retrieveTools(normalizeText('consensus contig from Sanger reads')).ranked,
  retrieveTools(normalizeText('consensus contig from Sanger reads')).ranked,
  'retrieval is deterministic',
);

// Chinese queries without English capability words are left to the rule layer.
const chinese = normalizeText('帮我把这条序列按六个阅读框全部翻译出来，并列出找到的开放阅读框。');
assert.equal(retrieveTools(positiveClauseText(analyzeClauses(chinese))).ranked.length, 0);
assert.deepEqual(predictTools(chinese), ['molbio_translate']);

// ── hybrid policy unit cases (synthetic rule/retrieval evidence) ────────────

const rule = (...pairs) => pairs.map(([name, score]) => ({ name, score, matched: [] }));
const retrieval = (pairs, extraScores = {}) => ({
  ranked: pairs.map(([name, score]) => ({ name, score })),
  scores: new Map([...pairs, ...Object.entries(extraScores)]),
});
const budget = { limit: 2, minScore: 5 };

assert.deepEqual(
  selectHybridTools(rule(), retrieval([['molbio_y', 20]]), budget),
  ['molbio_y'],
  'no rule candidate: strong retrieval falls back to the retrieved tool',
);
assert.deepEqual(
  selectHybridTools(rule(), retrieval([['molbio_y', CAPABILITY_RETRIEVAL.fallbackScore - 0.1]]), budget),
  [],
  'no rule candidate: weak retrieval abstains',
);
assert.deepEqual(
  selectHybridTools(rule(['molbio_x', 5]), retrieval([['molbio_y', 20]], { molbio_x: 1 }), budget),
  ['molbio_y'],
  'weak rule top is overridden by strong unsupported retrieval',
);
assert.deepEqual(
  selectHybridTools(rule(['molbio_x', 8]), retrieval([['molbio_y', 30]], { molbio_x: 1 }), budget),
  ['molbio_x'],
  'a rule score above the minimum is trusted',
);
assert.deepEqual(
  selectHybridTools(rule(['molbio_x', 5]), retrieval([['molbio_y', CAPABILITY_RETRIEVAL.strongScore - 0.1]], { molbio_x: 1 }), budget),
  ['molbio_x'],
  'unsupported retrieval below strongScore cannot override',
);
assert.deepEqual(
  selectHybridTools(rule(['molbio_x', 5], ['molbio_y', 3]), retrieval([['molbio_y', 12]], { molbio_x: 0.5 }), budget),
  ['molbio_y'],
  'rule support lowers the retrieval bar for override',
);
assert.deepEqual(
  selectHybridTools(rule(['molbio_x', 5], ['molbio_z', 5]), retrieval([['molbio_x', 30], ['molbio_z', 5]], { molbio_x: 30, molbio_z: 5 }), budget),
  ['molbio_x', 'molbio_z'],
  'rule second pick is preserved',
);
assert.deepEqual(
  selectHybridTools(rule(['molbio_x', 5], ['molbio_z', 5]), retrieval([['molbio_y', 20]], { molbio_x: 0.5 }), budget),
  ['molbio_y', 'molbio_z'],
  'overridden rule pick is not re-added as the second slot',
);
assert.deepEqual(selectHybridTools(rule(['molbio_x', 5]), retrieval([['molbio_x', 30]], { molbio_x: 30 }), { limit: 0, minScore: 5 }), []);
assert.deepEqual(selectHybridTools(rule(['molbio_x', 5]), retrieval([['molbio_x', 30]], { molbio_x: 30 }), { limit: 1, minScore: 5 }), ['molbio_x']);

// Explicit legacy options still behave as documented.
assert.deepEqual(predictTools('x', { limit: 0 }), []);
assert.deepEqual(predictTools('x', { minScore: 100 }), []);
assert.throws(() => predictTools(null), /text must be a string/);

console.log('prefetch capability checks passed');
console.log('capability index:', stats);
