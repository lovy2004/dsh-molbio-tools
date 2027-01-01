// Regression checks for the stability audit entries H10 (PCR site lists) and
// H2 (FASTQ max_plot_bases). Run with: node test/stability-pcr-fastq.mjs
import assert from 'node:assert/strict';
import { MAX_SITES_PER_STRAND, simulatePcr } from '../pcr.mjs';
import { fastqQcReport } from '../fastq-qc.mjs';
import { MolbioInputError } from '../lib.mjs';

// ── H10: PCR binding-site lists are capped and the cut is reported ──────────
// A 50 kb homopolymer with 8-mer primers has ~50,000 sites on each strand.
// Before the fix simulatePcr returned every one of them (and a 1 Mb template
// returned ~1,000,000 per strand, 439 MB of JSON for one pair). Now only the
// first MAX_SITES_PER_STRAND are kept and the scan stops at the cap.
const started = Date.now();
const poly = simulatePcr('A'.repeat(50000), [{ name: 'poly', forward: 'AAAAAAAA', reverse: 'TTTTTTTT' }]);
const elapsedMs = Date.now() - started;
const polyPair = poly.pairs[0];
assert.ok(elapsedMs < 10000, `50 kb poly-A simulatePcr must return promptly, took ${elapsedMs} ms`);
assert.equal(polyPair.forward_sites.length, MAX_SITES_PER_STRAND, 'forward sites are capped at the per-strand limit');
assert.equal(polyPair.reverse_sites.length, MAX_SITES_PER_STRAND, 'reverse sites are capped at the per-strand limit');
assert.ok(MAX_SITES_PER_STRAND <= 2000, 'the site limit stays in the low thousands');
assert.equal(polyPair.forward_sites_truncated, true, 'the forward cut is explicit');
assert.equal(polyPair.reverse_sites_truncated, true, 'the reverse cut is explicit');
assert.equal(polyPair.truncated, true, 'a cut site list makes the pair answer partial');
assert.ok(polyPair.amplicon_count <= 200, 'the returned amplicons stay under max_products');
// The retained sites are the real first hits, in ascending start order.
assert.deepEqual(polyPair.forward_sites.slice(0, 3).map((site) => site.start), [1, 2, 3]);
assert.ok(polyPair.forward_sites.every((site, index) => index === 0 || site.start > polyPair.forward_sites[index - 1].start), 'sites remain ascending');
assert.equal(polyPair.forward_sites.at(-1).start, MAX_SITES_PER_STRAND, 'the first N starts are kept, not a sample');
assert.ok(polyPair.forward_sites.every((site) => site.matches === 8 && site.mismatches === 0), 'retained sites are real exact matches');
// The pair payload is bounded: 2 x 1000 sites plus at most 200 products, not
// millions of site objects (the old output was tens of MB for 50 kb alone).
const pairJsonBytes = JSON.stringify(polyPair).length;
assert.ok(pairJsonBytes < 5_000_000, `one pair's JSON must stay bounded, got ${pairJsonBytes} bytes`);

// `truncated` is exact, not 'array reached the cap': a template with exactly
// MAX_SITES_PER_STRAND forward sites and no more must NOT be flagged.
const exactCap = simulatePcr('A'.repeat(1007), [{ name: 'exact', forward: 'AAAAAAAA', reverse: 'TTTTTTTT' }], { max_pair_evaluations: 5, max_returned_sequence: 0 });
assert.equal(exactCap.pairs[0].forward_sites.length, MAX_SITES_PER_STRAND);
assert.equal(exactCap.pairs[0].forward_sites_truncated, false, 'exactly the cap with no further site is not truncated');
assert.equal(exactCap.pairs[0].reverse_sites_truncated, false);

// Small templates behave exactly as before: one site per strand, no cut flags,
// the same product size and sequence.
const rc = (sequence) => [...sequence].reverse().map((base) => ({ A: 'T', C: 'G', G: 'C', T: 'A' }[base])).join('');
const template = 'ACGTTGCAAGTCCTAGGATCCGATATCGGCTAACGTTAACCGG';
const forward = template.slice(0, 8);
const reverse = rc(template.slice(10, 18));
const small = simulatePcr(template, [{ name: 'small', forward, reverse }]);
const smallPair = small.pairs[0];
assert.equal(smallPair.forward_sites.length, 1);
assert.equal(smallPair.reverse_sites.length, 1);
assert.equal(smallPair.forward_sites_truncated, false);
assert.equal(smallPair.reverse_sites_truncated, false);
assert.equal(smallPair.truncated, false);
assert.equal(smallPair.verdict, 'specific');
assert.equal(smallPair.amplicon_count, 1);
assert.equal(smallPair.amplicons[0].size, 18);
assert.equal(smallPair.amplicons[0].sequence, template.slice(0, 18));
assert.equal(smallPair.forward_sites[0].start, 1);
assert.equal(smallPair.reverse_sites[0].start, 11);

// ── H2: max_plot_bases is bounded before any allocation ─────────────────────
const reads = [
  { id: 'r1', sequence: 'ACGTACGTAC', quality: 'I'.repeat(10) },
  { id: 'r2', sequence: 'TTTTTTTTTT', quality: 'I'.repeat(10) },
];
// Values that used to reach `new Array(maxBases)`: 1e12 threw a native
// RangeError, 1e9 tried an ~8 GB allocation. Both must now be MolbioInputError
// and must be refused fast (nothing has been allocated yet).
for (const value of [1e12, 1e9, 100001]) {
  const before = Date.now();
  assert.throws(
    () => fastqQcReport(reads, { max_plot_bases: value }),
    (error) => error instanceof MolbioInputError && /max_plot_bases/.test(error.message) && /exceeds the supported 100000/.test(error.message),
    `max_plot_bases ${value} must be a MolbioInputError naming the supported limit`,
  );
  assert.ok(Date.now() - before < 1000, `max_plot_bases ${value} must be refused quickly`);
}
// Non-integer / non-positive values keep the existing MolbioInputError path.
for (const value of [0, -1, 1.5]) {
  assert.throws(() => fastqQcReport(reads, { max_plot_bases: value }), (error) => error instanceof MolbioInputError && /max_plot_bases must be a positive integer/.test(error.message));
}

// Valid values (including the default) keep their historical output shape.
const defaultReport = fastqQcReport(reads);
assert.equal(defaultReport.per_base.length, 10, 'the default 150 is still capped by the longest read for per-base rows');
assert.equal(defaultReport.adapter.per_base_percent.length, 150, 'the adapter array keeps its historical length (= max_plot_bases)');
assert.equal(defaultReport.adapter.per_base_percent[149], 0);
const cap5 = fastqQcReport(reads, { max_plot_bases: 5 });
assert.equal(cap5.per_base.length, 5);
assert.equal(cap5.adapter.per_base_percent.length, 5);
const cap150 = fastqQcReport(reads, { max_plot_bases: 150 });
assert.equal(cap150.adapter.per_base_percent.length, 150);
// The boundary value itself is accepted and stays memory-bounded (~0.8 MB).
const atLimit = fastqQcReport(reads, { max_plot_bases: 100000 });
assert.equal(atLimit.per_base.length, 10, 'per-base rows still stop at the longest read');
assert.equal(atLimit.adapter.per_base_percent.length, 100000, 'but the adapter array length is still max_plot_bases, now hard-capped');
assert.ok(atLimit.adapter.per_base_percent.every((value) => value === 0), 'positions with no adapter stay zero');

console.log('stability-pcr-fastq: H10/H2 regression passed');
