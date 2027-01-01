// Regression checks for Wright's Nc and ambiguous-codon position numbering (audit H15 + Low).
import assert from 'node:assert/strict';
import { codonUsageAnalysis } from '../codon.mjs';
import { CODON_TABLE } from '../lib.mjs';

const TABLE = CODON_TABLE.standard;
const sense = Object.keys(TABLE).filter((codon) => TABLE[codon] !== '*');
assert.equal(sense.length, 61);

// All 61 sense codons used equally 20 times: Nc must be 61 (the formula is
// capped at 61 after the finite-sample correction).
const uniform = codonUsageAnalysis(sense.map((codon) => codon.repeat(20)).join(''));
assert.equal(uniform.n_codon, 61);
assert.notEqual(uniform.n_codon_interpretation, 'strong codon bias');

// One codon per amino acid, repeated: maximum bias, Nc must be 20.
const byAa = new Map();
for (const codon of sense) {
  const aa = TABLE[codon];
  if (!byAa.has(aa)) byAa.set(aa, []);
  byAa.get(aa).push(codon);
}
const biasedSeq = [...byAa.values()].map((codons) => codons[0].repeat(20)).join('');
const biased = codonUsageAnalysis(biasedSeq);
assert.equal(biased.n_codon, 20);

// A single amino-acid family cannot estimate the 2/4/6-fold classes: report
// not computable (0) instead of the old bogus value.
const leucineOnly = codonUsageAnalysis('ATG' + 'CTG'.repeat(10) + 'TAA');
assert.equal(leucineOnly.n_codon, 0);
assert.equal(leucineOnly.n_codon_interpretation, 'not computable for this sequence');

// Ambiguous codons are excluded from counts but must not shift the reported
// real codon positions. Sequence codons: ATG, NNN, TAA(internal), TTT, TAA.
const shifted = codonUsageAnalysis('ATG' + 'NNN' + 'TAA' + 'TTT' + 'TAA');
assert.equal(shifted.internal_stops[0].position, 3, 'internal stop must be at real codon 3');
assert.ok(shifted.rare_codons.every((entry) => entry.position >= 1 && entry.position <= 5));

console.log('stability-codon: Nc + position regression passed');