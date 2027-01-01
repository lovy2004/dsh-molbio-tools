/**
 * dsh-molbio-tools/test/stability-msa-silent.mjs
 *
 * H7: MSA profile alignment must refuse a DP matrix above the hard budget
 * instead of allocating three Int32Array score rows + a direction byte for
 * every cell (two ~15k-column profiles used to ask for ~2.7 GiB). H8: the
 * silent-site add search must stay bounded on a large repeat instead of
 * accumulating every solution with a full mutated-sequence copy.
 *
 * Usage: node test/stability-msa-silent.mjs
 */
import assert from 'node:assert/strict';

import { MSA_LIMITS, progressiveAlign } from '../msa.mjs';
import { SILENT_LIMITS, designSilentSite } from '../silent-site.mjs';
import { CODON_TABLE, MolbioInputError } from '../lib.mjs';

let passed = 0;
function ok(name, run) {
  const started = Date.now();
  run();
  passed++;
  console.log(`  ok   ${name} (${Date.now() - started} ms)`);
}

function translateStandard(sequence) {
  let protein = '';
  for (let i = 0; i + 3 <= sequence.length; i += 3) {
    protein += CODON_TABLE.standard[sequence.slice(i, i + 3)] ?? '?';
  }
  return protein;
}

console.log('stability: MSA DP budget and silent-site add bounds');

ok('H7: exported limits expose a per-merge and a cumulative DP cell budget', () => {
  assert.equal(MSA_LIMITS.maxDpCells, 25_000_000);
  assert.ok(MSA_LIMITS.maxTotalDpCells >= MSA_LIMITS.maxDpCells, 'the cumulative cap is at least one merge');
});

ok('H7: four 3000 bp dissimilar sequences are refused before the 27M-cell matrix is allocated', () => {
  const entries = ['A', 'C', 'G', 'T'].map((base, k) => ({ id: 's' + k, sequence: base.repeat(3000) }));
  assert.throws(
    () => progressiveAlign(entries),
    (error) => {
      assert.ok(error instanceof MolbioInputError, 'a user-input error, not a native RangeError/OOM');
      assert.match(error.message, /dynamic-programming matrix/);
      assert.match(error.message, /per-merge limit/);
      assert.ok(error.message.includes(String(MSA_LIMITS.maxDpCells)), 'the cap is named in the message');
      assert.match(error.message, /shorten the sequences/, 'the message says how to shrink the input');
      return true;
    },
  );
});

ok('H7: a legal 4 x 3000 bp alignment still succeeds', () => {
  const sequence = 'ACGT'.repeat(750);
  const entries = [0, 1, 2, 3].map((k) => ({ id: 's' + k, sequence }));
  const result = progressiveAlign(entries);
  assert.equal(result.columns, 3000);
  assert.deepEqual(result.alignment.map((row) => row.sequence), [sequence, sequence, sequence, sequence]);
  assert.equal(result.score, (1 + 2 + 3) * 3000 * 4, 'each merge scores 4 per aligned residue pair');
});

ok('H7: 50 sequences of 600 bases (the 30000-base total limit) still align', () => {
  const sequence = 'ACGT'.repeat(150);
  const entries = Array.from({ length: 50 }, (_, k) => ({ id: 's' + k, sequence }));
  const result = progressiveAlign(entries);
  assert.equal(result.columns, 600);
  assert.equal(result.alignment.length, 50);
  for (const row of result.alignment) assert.equal(row.sequence, sequence);
});

ok('H8: adding EcoRI to a 30 kb repeat is fast and returns at most maxSolutions', () => {
  const sequence = 'GAATTT'.repeat(5000);
  assert.equal(sequence.length, 30_000);
  const started = Date.now();
  const result = designSilentSite(sequence, { enzyme: 'EcoRI', action: 'add', frame: 1 });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 5000, `30 kb add took ${elapsed} ms (the unbounded search took ~40 s)`);
  assert.equal(result.action, 'add');
  assert.equal(result.sites_before, 0);
  assert.ok(result.solutions.length > 0);
  assert.ok(result.solutions.length <= 5, 'default max_solutions is 5');
  const seenStarts = new Set();
  for (const solution of result.solutions) {
    assert.equal(solution.site, 'GAATTC');
    assert.equal(solution.mutated_sequence.length, sequence.length);
    assert.equal(solution.mutated_sequence.slice(solution.site_start - 1, solution.site_start - 1 + 6), 'GAATTC', 'the added site is at the reported position');
    assert.equal(solution.remaining_sites, 1);
    assert.equal(solution.change_count, solution.changes.length);
    assert.ok(solution.change_count >= 1);
    assert.ok(!seenStarts.has(solution.site_start), 'no duplicate site start');
    seenStarts.add(solution.site_start);
  }
  for (let i = 1; i < result.solutions.length; i++) {
    const a = result.solutions[i - 1];
    const b = result.solutions[i];
    const ordered = a.change_count - b.change_count || a.codon_usage_penalty - b.codon_usage_penalty || a.site_start - b.site_start;
    assert.ok(ordered <= 0, 'solutions keep the documented ordering');
  }
});

ok('H8: maxSolutions caps a 30 kb add search at 20 and at 1', () => {
  const sequence = 'GAATTT'.repeat(5000);
  const twenty = designSilentSite(sequence, { enzyme: 'EcoRI', action: 'add', frame: 1, maxSolutions: 20 });
  assert.equal(twenty.solutions.length, 20);
  assert.equal(SILENT_LIMITS.maxSolutions, 20);
  const starts = twenty.solutions.map((solution) => solution.site_start);
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b), 'one-change designs are ordered by site_start');
  const one = designSilentSite(sequence, { enzyme: 'EcoRI', action: 'add', frame: 1, maxSolutions: 1 });
  assert.equal(one.solutions.length, 1);
  assert.equal(one.solutions[0].site_start, 1);
});

ok('H8: a small add still returns the minimal silent change', () => {
  const sequence = 'ATGGGATCTGGTTAA';
  const result = designSilentSite(sequence, { enzyme: 'BamHI', action: 'add', maxSolutions: 3 });
  assert.equal(result.sites_before, 0);
  assert.ok(result.solutions.length > 0);
  const best = result.solutions[0];
  assert.equal(best.mutation_texts[0], 'T9C');
  assert.ok(best.mutated_sequence.includes('GGATCC'));
  assert.equal(best.remaining_sites, 1);
  for (const solution of result.solutions) {
    assert.equal(translateStandard(solution.mutated_sequence), translateStandard(sequence), 'the protein sequence is unchanged');
  }
});

ok('H8: remove mode still works and returns a minimal silent change', () => {
  const sequence = 'ATGGCTGAATTCGGTTAAGCTTAA';
  const result = designSilentSite(sequence, { enzyme: 'EcoRI', action: 'remove', maxSolutions: 5 });
  assert.equal(result.sites_before, 1);
  assert.ok(result.solutions.length > 0);
  assert.equal(result.solutions[0].change_count, 1);
  assert.ok(['C12T', 'A9G'].includes(result.solutions[0].mutation_texts[0]));
  assert.equal(result.solutions[0].remaining_sites, 0);
  for (const solution of result.solutions) {
    assert.ok(!solution.mutated_sequence.includes('GAATTC'), 'every solution destroys the site');
    assert.equal(translateStandard(solution.mutated_sequence), translateStandard(sequence), 'the protein sequence is unchanged');
  }
});

console.log(`\nstability (msa + silent-site) checks passed: ${passed}`);
