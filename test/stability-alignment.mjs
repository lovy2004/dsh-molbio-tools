// Regression checks for the alignment stability audit: M3 (pairwise work budget
// for conservation/post-processing) and M4 (bounded anchoring for divergent
// reads, and editing-outcome reporting of a budget refusal).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { loadTools, seedText } from '../benchmark/tools.mjs';
import { alignToReference } from '../align.mjs';
import { MolbioInputError } from '../lib.mjs';

const h = loadTools();

// ── M3: O(rows^2 * columns) must be budgeted, not just rows * columns ───────
{
  // The audit repro: 500 x 40,000 is 20M cells (under the old cell cap) but
  // ~5e9 pairwise column comparisons (30-45 s for either tool).
  const huge = Array.from({ length: 500 }, () => 'A'.repeat(40_000));
  const started = Date.now();
  for (const name of ['molbio_conservation', 'molbio_alignment_postprocess']) {
    await assert.rejects(
      () => h.run(name, { alignment: huge }),
      (error) => {
        assert.ok(error instanceof MolbioInputError, `${name}: an over-budget alignment must be a MolbioInputError`);
        assert.match(error.message, /500 sequences x 40000 columns/);
        assert.match(error.message, /pairwise column comparisons/);
        assert.match(error.message, /Shrink the input/);
        return true;
      },
      `${name} must refuse the 500 x 40000 input instead of running ~5e9 comparisons`,
    );
  }
  assert.ok(Date.now() - started < 10_000, 'the refusal must happen before the quadratic work starts');

  // The guard is the same for both tools and the message says how to shrink.
  const over = Array.from({ length: 500 }, () => 'A'.repeat(2000));
  for (const name of ['molbio_conservation', 'molbio_alignment_postprocess']) {
    await assert.rejects(
      () => h.run(name, { alignment: over }),
      (error) => {
        assert.ok(error instanceof MolbioInputError);
        assert.match(error.message, /249500000 pairwise column comparisons/);
        assert.match(error.message, /at most 1603 columns/);
        assert.match(error.message, /at most 447 sequences/);
        return true;
      },
    );
  }

  // 500 rows with a short alignment is still legal and still computed exactly.
  const legal = Array.from({ length: 500 }, (_, index) => (index === 0 ? 'C' : 'A').repeat(200));
  const post = await h.run('molbio_alignment_postprocess', { alignment: legal });
  assert.equal(post.sequence_count, 500);
  assert.equal(post.aligned_columns, 200);
  assert.equal(post.pairwise_identity_percent.mean, 99.6);
  const cons = await h.run('molbio_conservation', { alignment: legal });
  assert.equal(cons.sequence_count, 500);
  assert.equal(cons.aligned_columns, 200);
  assert.equal(cons.pairwise_identity_percent.mean, 99.6);
  assert.equal(cons.consensus, 'A'.repeat(200));
}

// ── M4: divergent 1000 bp read vs 200 kb reference ───────────────────────────
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDna(length, seed) {
  const rng = makeRng(seed);
  const bases = 'ACGT';
  let out = '';
  for (let i = 0; i < length; i++) out += bases[Math.floor(rng() * 4)];
  return out;
}

function divergentRead(reference, offset, length, rate, seed, forced) {
  const sequence = reference.slice(offset, offset + length).split('');
  const rng = makeRng(seed);
  const positions = new Set(forced);
  for (let i = 0; i < sequence.length; i++) if (rng() < rate) positions.add(i);
  for (const position of positions) {
    const options = 'ACGT'.replace(sequence[position], '');
    sequence[position] = options[Math.floor(rng() * 3)];
  }
  return sequence.join('');
}

const reference = randomDna(200_000, 20_270_101);
const readOffset = 120_000;
// These read positions fall inside the five 21-mer probes the old code tried
// (0.5/0.3/0.7/0.2/0.8 of a 1000 bp read), so the old exact-anchor tier found
// nothing and fell back to a 1000 x 400,000 (circular) matrix, above the 50M
// cell cap. The divergent reads below must now align through bounded windows.
const oldProbePositions = [200, 300, 500, 700, 800];

{
  for (const [label, rate, seed, minIdentity] of [['5%', 0.05, 11, 90], ['10%', 0.10, 17, 85]]) {
    const read = divergentRead(reference, readOffset, 1000, rate, seed, oldProbePositions);
    for (const position of oldProbePositions) {
      assert.notEqual(read[position], reference[readOffset + position], `${label}: the old 21-mer probe at ${position} must be defeated`);
    }
    const alignment = alignToReference(read, reference, true);
    assert.ok(alignment.identity_percent >= minIdentity, `${label} divergent read: identity ${alignment.identity_percent}% is too low`);
    assert.ok(alignment.aligned_columns >= 990, `${label} divergent read: only ${alignment.aligned_columns} aligned columns`);
    assert.equal(alignment.wraps_origin, false, `${label} read is not origin-spanning`);
    const overlap = Math.min(alignment.b_end, readOffset + 1000) - Math.max(alignment.b_start, readOffset);
    assert.ok(overlap >= 990, `${label} divergent read anchored to the wrong locus (${alignment.b_start}-${alignment.b_end})`);
    assert.ok(alignment.differences.length >= 40, `${label} divergent read should report its differences`);
  }

  // A normal (exact) read is still placed exactly, full length, 100% identity.
  const exact = reference.slice(readOffset, readOffset + 1000);
  const exactAlignment = alignToReference(exact, reference, true);
  assert.equal(exactAlignment.identity_percent, 100);
  assert.equal(exactAlignment.aligned_columns, 1000);
  assert.equal(exactAlignment.b_start, readOffset);
  assert.equal(exactAlignment.b_end, readOffset + 1000);
  assert.equal(exactAlignment.differences.length, 0);
  assert.equal(exactAlignment.wraps_origin, false);

  // The same divergent read against a LINEAR 200 kb reference (200M cells,
  // still over the 50M cap) and a divergent read spanning the circular origin
  // both align through bounded windows too.
  const linear = alignToReference(divergentRead(reference, readOffset, 1000, 0.10, 17, oldProbePositions), reference, false);
  assert.ok(linear.identity_percent >= 85);
  assert.ok(linear.aligned_columns >= 990);
  assert.equal(linear.b_start, readOffset);
  assert.equal(linear.b_end, readOffset + 1000);
  const originSpanning = reference.slice(-500) + reference.slice(0, 500);
  const wrapping = alignToReference(divergentRead(originSpanning, 0, 1000, 0.10, 23, oldProbePositions), reference, true);
  assert.equal(wrapping.wraps_origin, true, 'a divergent origin-spanning read still wraps');
  assert.ok(wrapping.identity_percent >= 85);
  assert.ok(wrapping.aligned_columns >= 900);
  assert.ok(wrapping.b_start >= 199_000 && wrapping.b_end <= 600, `origin-spanning read placed at ${wrapping.b_start}-${wrapping.b_end}`);

  // Through the real tool: a 10% divergent 1000 bp trace against a 200 kb
  // reference used to fail. It must now produce a bounded alignment.
  const divergent = divergentRead(reference, readOffset, 1000, 0.10, 17, oldProbePositions);
  seedText(h.memFs, 'divergent-10.seq', `>divergent\n${divergent}\n`);
  const verified = await h.run('molbio_verify_sanger', {
    trace_path: join(h.workspaceRoot, 'divergent-10.seq'),
    reference,
  });
  assert.ok(verified.differences.length >= 40, 'the divergent trace aligns and reports its differences');
  assert.ok(verified.identity_percent >= 85, `verify_sanger identity ${verified.identity_percent}% is too low`);
  assert.ok(Math.abs(verified.aligned_span.start - (readOffset + 1)) <= 5, `verify_sanger placed the read at ${verified.aligned_span.start}`);
}

// ── M4: budget refusals must not be silently counted as "unaligned" ─────────
{
  const wildType = reference.slice(60_000, 61_000);
  // An all-A read shares no 13-mer with this reference (checked below), so it
  // cannot be anchored and the full 1000 x 400,000 matrix is over budget.
  assert.equal(reference.includes('A'.repeat(13)), false);
  assert.equal(reference.includes('T'.repeat(13)), false);
  const unanchorable = 'A'.repeat(1000);

  const good = await h.run('molbio_editing_outcome', { reference, reads: [{ name: 'wild', sequence: wildType }] });
  assert.equal(good.aligned_reads, 1);
  assert.equal(good.unaligned_reads, 0);
  assert.equal(good.alleles[0].effect, 'wild_type');

  // Some reads align, one cannot be anchored within budget: the result stays
  // schema-compatible, and notes says why that read is counted as unaligned.
  const mixed = await h.run('molbio_editing_outcome', {
    reference,
    reads: [{ name: 'wild', sequence: wildType }, { name: 'over-budget', sequence: unanchorable }],
  });
  assert.equal(mixed.aligned_reads, 1);
  assert.equal(mixed.unaligned_reads, 1);
  assert.ok(mixed.unaligned.some((read) => read.name === 'over-budget'));
  assert.ok(
    mixed.notes.some((note) => /alignment budget was exceeded/.test(note) && /over-budget/.test(note)),
    'notes must distinguish a budget refusal from a genuinely unaligned read',
  );
  assert.ok(mixed.alleles.some((allele) => allele.effect === 'wild_type'));

  // When NO read can be placed, the error must name the budget/anchor failure
  // instead of the generic "check that the reference is the right molecule".
  await assert.rejects(
    () => h.run('molbio_editing_outcome', { reference, reads: [{ name: 'over-budget', sequence: unanchorable }] }),
    (error) => {
      assert.ok(error instanceof MolbioInputError);
      assert.match(error.message, /no read could be aligned within the alignment budget/);
      assert.match(error.message, /no exact seed/);
      assert.match(error.message, /matrix cells/);
      return true;
    },
  );
}

console.log('stability-alignment: M3 pairwise budget and M4 bounded anchoring passed');
