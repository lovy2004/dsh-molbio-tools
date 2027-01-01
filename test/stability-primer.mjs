/**
 * dsh-molbio-tools/test/stability-primer.mjs
 *
 * Regression guards for the 2027-01 stability audit entries:
 *   H5  primer_check / multiplex_check primer length cap (self-end scoring)
 *   H6  translateFrames ORF scan on stop-free ATG repeats is linear
 *   M11 multiplex option validation and buildKmerIndex k validation
 *
 * Pure Node, no harness needed: node test/stability-primer.mjs
 */
import assert from 'node:assert/strict';

import {
  MAX_PRIMER_LENGTH,
  MolbioInputError,
  buildKmerIndex,
  reverseComplement,
  selfEndScore,
  translateFrames,
} from '../lib.mjs';
import { checkMultiplex } from '../multiplex.mjs';
import { multiplexTool, primerCheckTool } from '../tools/primers.mjs';

let checks = 0;

/** Await an action and require a MolbioInputError whose message matches. */
async function expectInputError(action, pattern, label) {
  checks++;
  let thrown;
  try {
    await action();
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown !== undefined, label + ': expected MolbioInputError, but the call succeeded');
  assert.ok(thrown instanceof MolbioInputError, label + ': expected MolbioInputError, got ' + (thrown?.name ?? typeof thrown) + ': ' + thrown?.message);
  assert.match(thrown.message, pattern, label);
  return thrown;
}

const repeatTo = (unit, length) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
const elapsedMs = (started) => Math.round((performance.now() - started) * 100) / 100;

const template = 'ACGT'.repeat(25);
const baseTargets = [{
  name: 't1',
  sequence: template,
  forward: 'ACGTACGTACGTACGTACGT',
  reverse: 'TGCATGCATGCATGCATGCA',
}];

// ── H5: primer length cap ────────────────────────────────────────────────────
assert.equal(MAX_PRIMER_LENGTH, 200, 'the cap matches thermo.mjs MAX_OLIGO_LENGTH (200)');

{
  // The boundary itself still works: a 200-base primer is scored, not refused.
  const primer = repeatTo('ACGT', MAX_PRIMER_LENGTH);
  const started = performance.now();
  const report = await primerCheckTool.execute({ primer1: primer }, {});
  const elapsed = elapsedMs(started);
  checks++;
  assert.equal(report.primer1.length, 200);
  assert.ok(Number.isFinite(report.primer1.self_end_score), 'self_end_score is computed at the cap');
  assert.ok(Number.isFinite(report.primer1.self_any_score), 'self_any_score is computed at the cap');
  assert.ok(elapsed < 5000, 'a 200-base primer is scored promptly (got ' + elapsed + ' ms)');
}

for (const length of [201, 5000]) {
  const primer = repeatTo('ACGT', length);
  const started = performance.now();
  await expectInputError(
    () => primerCheckTool.execute({ primer1: primer }, {}),
    new RegExp('primer1 is ' + length + ' bases; the limit is 200 bases'),
    'molbio_primer_check primer1 of ' + length + ' bases',
  );
  assert.ok(elapsedMs(started) < 3000, 'a ' + length + '-base primer is refused before any scoring');
}

await expectInputError(
  () => primerCheckTool.execute({ primer1: 'ACGTACGTACGTACGTACGT', primer2: repeatTo('ACGT', 201) }, {}),
  /primer2 is 201 bases; the limit is 200 bases/,
  'molbio_primer_check primer2 over the cap',
);

// ── H5: multiplex primer length cap ─────────────────────────────────────────
{
  // 200 bases is still accepted by the multiplex checker.
  const result = await multiplexTool.execute({
    targets: [{ name: 'long', sequence: template, forward: repeatTo('ACGT', 200), reverse: repeatTo('TGCA', 200) }],
  }, {});
  checks++;
  assert.equal(result.primer_count, 2);
  assert.equal(result.primers[0].sequence.length, 200);
  assert.equal(result.primers[1].sequence.length, 200);
}

for (const length of [201, 5000]) {
  const primer = repeatTo('ACGT', length);
  for (const [role, forward, reverse] of [['forward', primer, baseTargets[0].reverse], ['reverse', baseTargets[0].forward, primer]]) {
    const started = performance.now();
    await expectInputError(
      () => multiplexTool.execute({ targets: [{ ...baseTargets[0], forward, reverse }] }, {}),
      new RegExp(role + ' primer is ' + length + ' bases; the limit is 200 bases'),
      'molbio_multiplex_check ' + role + ' of ' + length + ' bases',
    );
    assert.ok(elapsedMs(started) < 3000, 'a ' + length + '-base multiplex primer is refused before any scoring');
  }
}

// ── M11: multiplex option validation ────────────────────────────────────────
// mispriming_3prime_bases is the tail length the designer allows (6..10).
for (const bases of [6, 7, 8, 9, 10]) {
  const result = await checkMultiplex(baseTargets, { mispriming3PrimeBases: bases });
  checks++;
  assert.equal(result.target_count, 1, 'mispriming_3prime_bases=' + bases + ' is accepted');
}
for (const bases of [-1e12, -1, 0, 5, 11, 8.5, '8']) {
  const started = performance.now();
  await expectInputError(
    () => checkMultiplex(baseTargets, { mispriming3PrimeBases: bases }),
    /mispriming_3prime_bases must be an integer between 6 and 10/,
    'mispriming_3prime_bases=' + String(bases),
  );
  assert.ok(elapsedMs(started) < 2000, 'invalid mispriming_3prime_bases=' + String(bases) + ' is refused without scanning');
}

for (const mismatches of [0, 1, 2]) {
  const result = await checkMultiplex(baseTargets, { misprimingMaxMismatches: mismatches });
  checks++;
  assert.equal(result.target_count, 1, 'mispriming_max_mismatches=' + mismatches + ' is accepted');
}
for (const mismatches of [-1, 3, 1.5]) {
  await expectInputError(
    () => checkMultiplex(baseTargets, { misprimingMaxMismatches: mismatches }),
    /mispriming_max_mismatches must be an integer between 0 and 2/,
    'mispriming_max_mismatches=' + String(mismatches),
  );
}

// Size-separation options must be non-negative integers, and the 'close'
// window may not lie below the 'indistinguishable' cutoff (which silently
// dropped exactly the conflicts it was meant to report).
for (const warn of [-1, 1.5]) {
  await expectInputError(
    () => checkMultiplex(baseTargets, { warnSizeSeparationBp: warn }),
    /warn_size_separation_bp must be an integer at least min_size_separation_bp/,
    'warn_size_separation_bp=' + String(warn),
  );
}
await expectInputError(
  () => checkMultiplex(baseTargets, { minSizeSeparationBp: 20, warnSizeSeparationBp: 10 }),
  /warn_size_separation_bp must be an integer at least min_size_separation_bp/,
  'warn_size_separation_bp below min_size_separation_bp',
);
checks++;
assert.equal((await checkMultiplex(baseTargets, { minSizeSeparationBp: 20, warnSizeSeparationBp: 20 })).target_count, 1, 'warn == min is accepted');
checks++;
assert.equal((await checkMultiplex(baseTargets, { minSizeSeparationBp: 0, warnSizeSeparationBp: 0 })).target_count, 1, '0/0 is accepted');

await expectInputError(
  () => checkMultiplex(baseTargets, { maxSitesReported: -1 }),
  /max_sites_reported must be a non-negative integer/,
  'max_sites_reported negative',
);
// The multiplex checker has no mispriming_max_sites threshold of its own (that
// option belongs to molbio_design_primers), but a caller that passes one still
// gets the same range check instead of silent acceptance.
for (const sites of [-1, 21, 1.5]) {
  await expectInputError(
    () => checkMultiplex(baseTargets, { misprimingMaxSites: sites }),
    /mispriming_max_sites must be an integer between 0 and 20/,
    'mispriming_max_sites=' + String(sites),
  );
}
checks++;
assert.equal((await checkMultiplex(baseTargets, { misprimingMaxSites: 10 })).target_count, 1, 'mispriming_max_sites in range is accepted');

await expectInputError(
  () => checkMultiplex(baseTargets, { dimerTmThreshold: Infinity }),
  /dimer_tm_threshold must be a positive temperature/,
  'dimer_tm_threshold non-finite',
);

// ── M11: buildKmerIndex refuses a non-positive / non-integer k ──────────────
for (const k of [0, -1, -10, 1.5, undefined, '8']) {
  await expectInputError(
    () => buildKmerIndex('ACGTACGT', k),
    /k must be a positive integer/,
    'buildKmerIndex k=' + String(k),
  );
}
{
  const index = buildKmerIndex('ACGTACGT', 4);
  checks++;
  assert.deepEqual(index.get('ACGT'), [0, 4], 'a valid k still indexes every window');
  assert.equal(index.has('CGTA'), true);
}

// ── H6: ORF scan on stop-free ATG repeats is linear ─────────────────────────
{
  const codons = 20000;
  const sequence = 'ATG'.repeat(codons); // 60 kb, no stop codon anywhere
  const started = performance.now();
  const result = translateFrames(sequence, 'all', 'standard', 30);
  const elapsed = elapsedMs(started);
  checks++;
  assert.ok(elapsed < 5000, 'a 60 kb stop-free ATG repeat must translate well under 5 s (got ' + elapsed + ' ms)');
  assert.deepEqual(result.orfs, [], 'without a stop codon no complete ORF is reported, as before');
  assert.equal(result.results.length, 6);
  const byFrame = new Map(result.results.map((entry) => [entry.frame, entry]));
  assert.equal(byFrame.get('1').length, codons);
  assert.equal(byFrame.get('1').protein, 'M'.repeat(codons));
  assert.equal(byFrame.get('1').stops, 0);
  assert.equal(byFrame.get('1').first_stop, null);
  assert.equal(byFrame.get('2').length, codons - 1);
  assert.equal(byFrame.get('2').protein, '*'.repeat(codons - 1));
  assert.equal(byFrame.get('2').stops, codons - 1);
  assert.equal(byFrame.get('2').first_stop, 1);
  assert.equal(byFrame.get('3').length, codons - 1);
  assert.equal(byFrame.get('3').protein, 'D'.repeat(codons - 1));
  assert.equal(byFrame.get('-1').protein, 'H'.repeat(codons));
  assert.equal(byFrame.get('-2').protein, 'I'.repeat(codons - 1));
  assert.equal(byFrame.get('-3').protein, 'S'.repeat(codons - 1));
}

// ORF semantics that the linear scan must not change: min_orf_aa filtering,
// a start after a stop, and a trailing start that runs off the end.
{
  const sequence = 'CCCATGAAAGGGTAAATGCCCTAGATGTTT';
  assert.deepEqual(translateFrames(sequence, '1', 'standard', 2).orfs, [
    { frame: '1', start: 3, end: 14, length_aa: 3, sequence: 'MKG' },
    { frame: '1', start: 15, end: 23, length_aa: 2, sequence: 'MP' },
  ]);
  assert.equal(translateFrames(sequence, '1', 'standard', 3).orfs.length, 1, 'min_orf_aa filters short ORFs');
  assert.equal(translateFrames(sequence, '1', 'standard', 4).orfs.length, 0);
  assert.deepEqual(translateFrames('ATGAAA', '1', 'standard', 1).orfs, [], 'a start with no downstream stop is not an ORF');
  checks += 2;
}

// selfEndScore was rewritten from one global alignment per terminal partner
// (O(n^3)) to a single DP (O(n^2)); it must still return the same score.
{
  const complementBase = (base) => reverseComplement(base);
  function globalAlign(a, b) {
    const GAP = -0.25;
    const n = a.length;
    const m = b.length;
    let prev = new Array(m + 1);
    prev[0] = 0;
    for (let j = 1; j <= m; j++) prev[j] = prev[j - 1] + GAP;
    for (let i = 1; i <= n; i++) {
      const cur = new Array(m + 1);
      cur[0] = prev[0] + GAP;
      for (let j = 1; j <= m; j++) {
        cur[j] = Math.max(
          prev[j - 1] + (a[i - 1] === b[j - 1] ? 1 : -1),
          prev[j] + GAP,
          cur[j - 1] + GAP,
        );
      }
      prev = cur;
    }
    return prev[m];
  }
  function slowSelfEnd(seq) {
    const n = seq.length;
    if (n < 2) return 0;
    let best = -Infinity;
    for (let j = 0; j < n; j++) {
      if (complementBase(seq[n - 1]) !== seq[j]) continue;
      let right = '';
      for (let m = n - 1; m >= 0; m--) {
        if (m === j) continue;
        right += complementBase(seq[m]);
      }
      best = Math.max(best, globalAlign(seq.slice(0, n - 1), right) + 1);
    }
    return best === -Infinity ? 0 : best;
  }
  let seed = 0x12345678;
  const nextBase = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const alphabet = 'ACGTRYSWKMBDHVNU';
    return alphabet[seed % alphabet.length];
  };
  for (let length = 2; length <= 26; length++) {
    for (let trial = 0; trial < 5; trial++) {
      let sequence = '';
      for (let i = 0; i < length; i++) sequence += nextBase();
      checks++;
      assert.ok(Math.abs(selfEndScore(sequence) - slowSelfEnd(sequence)) < 1e-9, 'selfEndScore agrees with the per-j reference for ' + sequence);
    }
  }
}

console.log('stability-primer: ' + checks + ' assertions passed');
