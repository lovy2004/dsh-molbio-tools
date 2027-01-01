// Regression checks for design/CRISPR performance and limit fixes (audit M7-M10).
// Run directly: node test/stability-design-perf.mjs
import assert from 'node:assert/strict';
import { MolbioInputError } from '../lib.mjs';
import { designPrimers, designIntronPrimers, mismatchesCouldRescue, mismatchVariants as designMismatchVariants } from '../design.mjs';
import { CRISPR_LIMITS, mismatchVariants as crisprMismatchVariants, designGrnas } from '../crispr.mjs';

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function makeTemplate(seed, n) { const r = rng(seed); const b = 'ACGT'; return Array.from({ length: n }, () => b[Math.floor(r() * 4)]).join(''); }
// Same deterministic fixture helper as test/smoke.mjs (different PRNG from the one above).
function smokeTemplate(n, seed = 42) { let s = seed; const bases = 'ACGT'; let out = ''; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) % 2147483648; out += bases[(s >> 16) % 4]; } return out; }

// ── M7: a narrow region on a large template must not scan the whole reverse complement ──
{
  // A 1200 bp core that yields pairs, embedded in a 60 kb template. Designing
  // inside the region on the big template must return exactly the same pairs
  // (shifted coordinates) as designing on the 1200 bp core alone. If the
  // reverse strand were still scanned over the whole template, the call would
  // additionally pay for ~60 kb of reverse candidates (the pre-fix audit
  // measured 4.8 s at 40 kb + 1 kb; here the old path would be ~7 s, while the
  // region-bounded scan is well under a second). The 5 s ceiling is a loose
  // sanity bound, not a benchmark.
  const core = makeTemplate(120, 1200);
  const baseOptions = { lenMin: 18, lenMax: 22, maxResults: 5 };
  const coreResult = designPrimers(core, baseOptions);
  assert.ok(coreResult.pairs.length > 0, 'the core fixture must yield pairs');

  // ampliconMax may only filter the pairs; it must never shrink the reverse
  // scan window. The old over-tight bound dropped every reverse candidate whose
  // anchor was more than ampliconMax into the region (reverse sites at 301..373
  // in this fixture), which emptied TaqMan's 600 bp slice.
  const oracleCore = makeTemplate(120, 600);
  const looseOptions = { lenMin: 18, lenMax: 22, maxResults: 1000, ampliconMax: 600 };
  const loose = designPrimers(oracleCore, looseOptions);
  const tight = designPrimers(oracleCore, { ...looseOptions, ampliconMax: 300 });
  assert.ok(tight.pairs.some((pair) => pair.reverse.start > 300), 'fixture has a valid pair with a reverse site past ampliconMax');
  assert.deepEqual(
    tight.pairs,
    loose.pairs.filter((pair) => pair.amplicon.length <= 300),
    'ampliconMax must only filter pairs, not shrink the reverse scan window',
  );

  const offset = 20000;
  const big = makeTemplate(7, offset) + core + makeTemplate(8, 38800);
  assert.equal(big.length, 60000);
  const started = Date.now();
  const bigResult = designPrimers(big, { ...baseOptions, regionStart: offset + 1, regionEnd: offset + core.length });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 5000, `narrow-region design took ${elapsed} ms; reverse scanning is not bounded by the region`);
  assert.equal(bigResult.pairs.length, coreResult.pairs.length, 'the region must hold exactly the same pairs as its isolated sequence');

  const shift = (pair) => ({
    ...pair,
    forward: { ...pair.forward, start: pair.forward.start + offset, end: pair.forward.end + offset },
    reverse: { ...pair.reverse, start: pair.reverse.start + offset, end: pair.reverse.end + offset },
    amplicon: { ...pair.amplicon, start: pair.amplicon.start + offset, end: pair.amplicon.end + offset },
  });
  assert.deepEqual(bigResult.pairs, coreResult.pairs.map(shift), 'region design must match the isolated-region design');
  for (const pair of bigResult.pairs) {
    assert.ok(pair.forward.start >= offset + 1 && pair.forward.end <= offset + core.length, 'forward site stays inside the region');
    assert.ok(pair.reverse.start >= offset + 1 && pair.reverse.end <= offset + core.length, 'reverse site stays inside the region');
  }
}

// ── M8: the intron designer must reject a spliced transcript beyond the scan limit ──
{
  // 100 kb spliced transcript (the audit's 24.6 s case) must be rejected before
  // any scan array or sequence is built. The limit is 5000 bp.
  const genomic = 'ACGT'.repeat(50000); // 200 kb
  const exons = [{ start: 1, end: 50000 }, { start: 150001, end: 200000 }];
  const started = Date.now();
  let error;
  try {
    designIntronPrimers(genomic, exons, {});
  } catch (caught) {
    error = caught;
  }
  const elapsed = Date.now() - started;
  assert.ok(error instanceof MolbioInputError, 'an oversized spliced transcript must throw MolbioInputError');
  assert.match(error.message, /100000 bp/, 'the error report should state the spliced length');
  assert.match(error.message, /5000 bp/, 'the error report should state the scan limit');
  assert.match(error.message, /exon/i, 'the error report should explain how to narrow the input');
  assert.ok(elapsed < 1000, `oversized intron input should be rejected quickly (took ${elapsed} ms)`);

  // The existing small intron fixture (360 bp spliced) still designs pairs.
  const e1 = smokeTemplate(120, 49);
  const e2 = smokeTemplate(120, 14);
  const e3 = smokeTemplate(120, 34);
  const smallGenomic = e1 + smokeTemplate(800, 29) + e2 + smokeTemplate(800, 31) + e3;
  const smallExons = [{ start: 1, end: 120 }, { start: 921, end: 1040 }, { start: 1841, end: 1960 }];
  const small = designIntronPrimers(smallGenomic, smallExons, { tmMin: 50, tmMax: 70, minGenomicSpan: 900, maxResults: 3 });
  assert.ok(small.pairs.length > 0, 'a small spliced transcript must still yield intron-spanning pairs');
}

// ── M9: only marginal Tm misses may enter mismatch enumeration, and the budget stops generation early ──
{
  const opts = { tmMin: 55, tmMax: 65, gcMin: 40, gcMax: 60, maxMismatches: 2, maxRun: 3, mismatch3PrimeZone: 5, max3PrimeMismatches: 0 };
  const seed = 'ATATATATATATATATATAT';
  // A Tm failure far outside the model's repair tolerance must not be searched.
  assert.equal(mismatchesCouldRescue({ reason: 'tm', tm: 40 }, seed, opts), false, '40 C is far below the 55 C minimum');
  assert.equal(mismatchesCouldRescue({ reason: 'tm', tm: 90 }, seed, opts), false, '90 C is far above the 65 C maximum');
  // A marginal miss (within 3 + 1.5*maxMismatches = 6 C) is still worth trying.
  assert.equal(mismatchesCouldRescue({ reason: 'tm', tm: 53 }, seed, opts), true, '53 C is a marginal miss below 55 C');
  assert.equal(mismatchesCouldRescue({ reason: 'tm', tm: 66 }, seed, opts), true, '66 C is a marginal miss above 65 C');
  assert.equal(mismatchesCouldRescue({ reason: 'tm' }, seed, opts), false, 'a Tm failure without a value is not searchable');

  // The generator accepts a budget and stops at it, returning the same prefix
  // the unbounded search would have produced instead of building everything.
  const failure = { reason: 'tm', tm: 50 };
  const all = designMismatchVariants(seed, 2, opts, failure);
  assert.ok(all.length > 10, `fixture should have more than 10 variants (got ${all.length})`);
  const capped = designMismatchVariants(seed, 2, opts, failure, 10);
  assert.equal(capped.length, 10, 'budget caps the number of generated variants');
  assert.deepEqual(capped, all.slice(0, 10), 'the capped search is the deterministic prefix of the full search');
  assert.deepEqual(designMismatchVariants(seed, 2, opts, failure, 0), [], 'a zero budget generates nothing');
  assert.deepEqual(designMismatchVariants(seed, 2, opts, failure, all.length), all, 'a budget at least the full size keeps all variants');

  // The Tm gate must not over-restrict the other rescuable failure classes.
  assert.equal(mismatchesCouldRescue({ reason: 'run' }, seed, opts), true, 'run failures are still searchable');
  assert.equal(mismatchesCouldRescue({ reason: 'gc', gcPercent: 35 }, seed, opts), true, 'a GC miss within the mismatch budget is searchable');
  assert.equal(mismatchesCouldRescue({ reason: 'gc', gcPercent: 10 }, seed, opts), false, 'a GC miss needing more than maxMismatches substitutions is not');
  assert.equal(mismatchesCouldRescue({ reason: 'clamp' }, seed, opts), false, 'structural failures are never repaired by mismatches');
}

// ── M10: max_mismatches=4 must be usable for SpCas9's 20 nt guide ──
{
  // Theoretical variant counts sum_d C(n,d)*3^d. The limit must cover every
  // documented guide length at the documented maximum of 4 mismatches.
  const theoretical = (n, m) => { let total = 0; let choose = 1; let power = 1; for (let d = 0; d <= m; d++) { if (d > 0) { choose = choose * (n - d + 1) / d; power *= 3; } total += choose * power; } return total; };
  assert.equal(theoretical(20, 4), 424996, 'the audit count for a 20 nt guide at 4 mismatches');
  for (const n of [20, 21, 23, 30]) {
    assert.ok(CRISPR_LIMITS.maxVariantsPerGuide >= theoretical(n, 4), `the cap must cover a ${n} nt guide at 4 mismatches`);
  }
  const guide = 'GAGTCCGAGCAGAAGAAGAA';
  const started = Date.now();
  const variants = crisprMismatchVariants(guide, 4);
  assert.equal(variants.length, theoretical(20, 4), 'a 20 nt guide enumerates all 4-mismatch variants');
  assert.equal(new Set(variants.map(([sequence]) => sequence)).size, variants.length, 'variants are distinct');
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 30000, `4-mismatch enumeration took ${elapsed} ms; expected it to complete on a small guide`);

  // End-to-end on the small 53 bp SpCas9 fixture from test/smoke.mjs, scanning
  // just one guide at the documented maximum.
  const offSite = 'GAGACCTAGCAGAAGAAGAA';
  const target = `TTTTT${guide}TGGCC${offSite}TGG`;
  const design = designGrnas(target, { checkOffTarget: true, maxMismatches: 4, maxOffTargetGuides: 1, maxGuides: 10 });
  assert.equal(design.guides.length, 4, 'all four PAM sites still pass the guide filters');
  assert.equal(design.off_target_scanned, 1, 'the scan is limited to one guide');
  const scanned = design.guides.find((entry) => entry.off_target_count !== undefined);
  assert.ok(scanned !== undefined, 'the scanned guide reports its off-target count');
  assert.ok(Number.isInteger(scanned.off_target_count) && scanned.off_target_count >= 0);
}

console.log('stability-design-perf: M7-M10 regressions passed');
