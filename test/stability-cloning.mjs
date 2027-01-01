/**
 * Stability regressions for cloning.mjs (2027-01-01 audit: H1, M12, M13, M14, L1).
 *
 * Run: node test/stability-cloning.mjs
 *
 * Pure module-level tests: no harness, no filesystem writes, no OOM-sized inputs.
 * The M14 case exercises the large-cut-array path at a moderate size and guards
 * the source against re-introducing spread calls into Math.min/Math.max.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { designClonePrimers, designMutagenesisPrimers, simulateClone } from '../cloning.mjs';
import { MolbioInputError } from '../lib.mjs';
import { clonePrimersTool, cloneSimulateTool, mutagenesisTool } from '../tools/cloning.mjs';

function makeTemplate(n, seed = 42) {
  let s = seed;
  const bases = 'ACGT';
  let out = '';
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) % 2147483648;
    out += bases[(s >> 16) % 4];
  }
  return out;
}

function expectInputError(fn, pattern) {
  let caught;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  assert.ok(caught !== undefined, 'expected the call to throw MolbioInputError');
  assert.ok(caught instanceof MolbioInputError, `expected MolbioInputError, got ${caught.name}: ${caught.message}`);
  if (pattern !== undefined) assert.match(caught.message, pattern);
}

function elapsedMs(fn) {
  const start = Date.now();
  fn();
  return Date.now() - start;
}

let checks = 0;
function ok(label) {
  checks += 1;
  console.log(`ok ${checks} - ${label}`);
}

// ── H1: mutagenesis primer length range ─────────────────────────────────────

const mutTemplate = (() => {
  const base = makeTemplate(300, 11);
  return base.slice(0, 122) + 'A' + base.slice(123);
})();

{
  // The two audit triggers: these used to spin for up to 1e12 loop iterations.
  let took = elapsedMs(() => expectInputError(
    () => designMutagenesisPrimers(mutTemplate, ['A123G'], { lenMin: -1e12 }),
    /primer_len_min/,
  ));
  assert.ok(took < 2000, `primer_len_min=-1e12 must fail immediately, took ${took}ms`);
  took = elapsedMs(() => expectInputError(
    () => designMutagenesisPrimers(mutTemplate, ['A123G'], { lenMax: 1e12 }),
    /primer_len_max/,
  ));
  assert.ok(took < 2000, `primer_len_max=1e12 must fail immediately, took ${took}ms`);

  for (const bad of [
    { lenMin: 0 }, { lenMin: 11 }, { lenMin: 41 }, { lenMin: 25.5 }, { lenMin: NaN }, { lenMin: Infinity }, { lenMin: '25' },
    { lenMax: 0 }, { lenMax: 12 }, { lenMax: 41 }, { lenMax: 25.5 }, { lenMax: NaN }, { lenMax: Infinity },
    { lenMin: 30, lenMax: 25 }, { lenMin: 25, lenMax: 24 },
  ]) {
    expectInputError(() => designMutagenesisPrimers(mutTemplate, ['A123G'], bad), /primer_len_(min|max)/);
  }
  ok('H1: out-of-range/fractional/non-numeric primer lengths throw MolbioInputError quickly');

  // Legal explicit ranges and the (now 40 bp) default range still design pairs.
  const relaxed = { tmMin: 60, tmMax: 95 };
  const explicit = designMutagenesisPrimers(mutTemplate, ['A123G'], { ...relaxed, lenMin: 20, lenMax: 40 });
  assert.ok(explicit.pairs.length > 0, 'explicit 20-40 bp range should design at least one pair');
  for (const pair of explicit.pairs) assert.ok(pair.length >= 20 && pair.length <= 40);
  const defaults = designMutagenesisPrimers(mutTemplate, ['A123G'], relaxed);
  assert.ok(defaults.pairs.length > 0, 'default primer lengths should still design at least one pair');
  for (const pair of defaults.pairs) assert.ok(pair.length >= 25 && pair.length <= 40);
  assert.ok(Number.isFinite(defaults.mutation_span.start) && Number.isFinite(defaults.mutation_span.end));
  ok('H1: legal primer length ranges (explicit and default) still design pairs');
}

// ── M12: extra_bases ────────────────────────────────────────────────────────

const cloneTemplate = 'ATGCGTACGTAGCTAGCTAGCATGCGATCGA';
const cloneBinding = cloneTemplate.slice(0, 20);

{
  const zero = designClonePrimers({ template: cloneTemplate, mode: 'restriction', enzymes: ['EcoRI'] });
  assert.equal(zero.forward, 'GATAGAATTC' + cloneBinding);
  const five = designClonePrimers({ template: cloneTemplate, mode: 'restriction', enzymes: ['EcoRI'], extraBases: 5 });
  assert.equal(five.forward, 'GATA' + 'CCCCC' + 'GAATTC' + cloneBinding);
  const hundred = designClonePrimers({ template: cloneTemplate, mode: 'restriction', enzymes: ['EcoRI'], extraBases: 100 });
  assert.equal(hundred.forward, 'GATA' + 'C'.repeat(100) + 'GAATTC' + cloneBinding);

  for (const bad of [-1, -0.5, 1.5, 101, 1e9, NaN, Infinity, '5']) {
    expectInputError(() => designClonePrimers({
      template: cloneTemplate, mode: 'restriction', enzymes: ['EcoRI'], extraBases: bad,
    }), /extra_bases/);
  }
  ok('M12: extra_bases 0..100 works and negative/oversized/fractional values throw MolbioInputError');
}

// ── M13: Gibson overhang and replaced-region validation ─────────────────────

const gibsonVector = 'A'.repeat(40) + 'T'.repeat(20) + 'G'.repeat(40);
const gibsonRegion = { start: 41, end: 60 };

{
  // designClonePrimers: valid arms.
  const out = designClonePrimers({
    template: cloneTemplate, mode: 'gibson', vectorSeq: gibsonVector, region: gibsonRegion, overhang: 10,
  });
  assert.ok(out.forward.startsWith('A'.repeat(10)), 'forward primer must carry the 5\' homology arm');
  assert.ok(out.reverse.startsWith('C'.repeat(10)), 'reverse primer must carry the 3\' homology arm');
  assert.equal(out.forward, 'A'.repeat(10) + cloneBinding);

  for (const bad of [0, -1, -100, 1.5, 101, 1e9, NaN]) {
    expectInputError(() => designClonePrimers({
      template: cloneTemplate, mode: 'gibson', vectorSeq: gibsonVector, region: gibsonRegion, overhang: bad,
    }), /overhang/);
  }
  for (const badRegion of [
    { start: 0, end: 60 }, { start: 60, end: 50 }, { start: 61, end: 60 },
    { start: 41, end: 101 }, { start: 41, end: 0 }, { start: 41.5, end: 60 }, { start: 41, end: 60.5 },
  ]) {
    expectInputError(() => designClonePrimers({
      template: cloneTemplate, mode: 'gibson', vectorSeq: gibsonVector, region: badRegion, overhang: 10,
    }), /region/);
  }
  expectInputError(() => designClonePrimers({
    template: cloneTemplate, mode: 'gibson', vectorSeq: gibsonVector, overhang: 10,
  }), /gibson mode needs/);
  ok('M13: designClonePrimers rejects bad overhang/region and returns homology-arm primers for a valid region');

  // simulateClone: valid Gibson assembly still includes both arms.
  const insert = 'CCCC';
  const simulated = simulateClone({
    vectorSeq: gibsonVector, vectorFeatures: [], insert, method: 'gibson', region: gibsonRegion, overhang: 10,
  });
  assert.equal(simulated.insert_to_order, 'A'.repeat(10) + insert + 'G'.repeat(10));
  assert.equal(simulated.final_sequence, 'A'.repeat(40) + insert + 'G'.repeat(40));
  assert.equal(simulated.overhang, 10);

  for (const bad of [0, -1, 1.5, 101, 1e9]) {
    expectInputError(() => simulateClone({
      vectorSeq: gibsonVector, vectorFeatures: [], insert, method: 'gibson', region: gibsonRegion, overhang: bad,
    }), /overhang/);
  }
  for (const badRegion of [
    { start: 0, end: 60 }, { start: 60, end: 50 }, { start: 41, end: 101 }, { start: 41.5, end: 60 },
  ]) {
    expectInputError(() => simulateClone({
      vectorSeq: gibsonVector, vectorFeatures: [], insert, method: 'gibson', region: badRegion, overhang: 10,
    }), /region/);
  }
  expectInputError(() => simulateClone({
    vectorSeq: gibsonVector, vectorFeatures: [], insert, method: 'gibson', overhang: 10,
  }), /region/);
  expectInputError(() => simulateClone({
    vectorSeq: gibsonVector, vectorFeatures: [], insert, method: 'gibson', region: gibsonRegion, overhang: 0,
  }), /overhang/);
  ok('M13: simulateClone rejects bad overhang/region and keeps homology arms for valid Gibson input');
}

// ── M14: no spread min/max over user-length cut arrays ──────────────────────

{
  const source = readFileSync(new URL('../cloning.mjs', import.meta.url), 'utf8');
  assert.equal(
    /Math\.(?:min|max)\(\s*\.\.\./.test(source),
    false,
    'cloning.mjs must not spread user-sized arrays into Math.min/Math.max',
  );

  // A many-site insert used to feed >125k offsets into Math.min(...)/Math.max(...).
  // Run a moderate version here: enough to exercise the loop helpers, cheap enough
  // for a normal test run.
  const vector = 'A'.repeat(30) + 'GAATTC' + 'C'.repeat(64);
  const insert = 'GAATTC'.repeat(20000);
  const out = simulateClone({
    vectorSeq: vector, vectorFeatures: [], insert, method: 'restriction', enzymes: ['EcoRI'], circular: true,
  });
  assert.equal(out.method, 'restriction');
  assert.equal(out.final_sequence.length, vector.length + out.insert_fragment_length);
  assert.equal(out.delta, out.insert_fragment_length);
  assert.ok(out.insert_fragment_length > 100000, 'the large insert fragment should be retained');
  ok('M14: large cut-offset arrays are reduced with loops (source guard + 20k-site simulation)');
}

// ── L1: empty mutations must not produce Infinity spans ─────────────────────

{
  expectInputError(() => designMutagenesisPrimers(mutTemplate, []), /mutation/);
  expectInputError(() => designMutagenesisPrimers(mutTemplate, [], { lenMin: 25, lenMax: 40 }), /mutation/);
  expectInputError(() => designMutagenesisPrimers(mutTemplate, null), /mutation/);
  expectInputError(() => designMutagenesisPrimers(mutTemplate, ['not a mutation']), /cannot parse mutation/);
  const single = designMutagenesisPrimers(mutTemplate, ['A123G'], { tmMin: 60, tmMax: 95, maxResults: 1 });
  assert.ok(Number.isFinite(single.mutation_span.start) && Number.isFinite(single.mutation_span.end));
  assert.ok(single.mutation_span.start <= single.mutation_span.end);
  ok('L1: empty/absent mutations throw MolbioInputError and valid spans stay finite');
}

// ── Tool schemas expose the same numeric bounds ─────────────────────────────

{
  const simSchema = cloneSimulateTool({}).parameters.properties;
  assert.equal(simSchema.overhang.minimum, 1);
  assert.equal(simSchema.overhang.maximum, 100);
  assert.equal(simSchema.region_start.minimum, 1);
  const primerSchema = clonePrimersTool({}).parameters.properties;
  assert.equal(primerSchema.extra_bases.minimum, 0);
  assert.equal(primerSchema.extra_bases.maximum, 100);
  assert.equal(primerSchema.overhang.minimum, 1);
  assert.equal(primerSchema.overhang.maximum, 100);
  assert.equal(primerSchema.region_start.minimum, 1);
  const mutSchema = mutagenesisTool.parameters.properties;
  assert.equal(mutSchema.primer_len_min.minimum, 12);
  assert.equal(mutSchema.primer_len_min.maximum, 40);
  assert.equal(mutSchema.primer_len_max.minimum, 12);
  assert.equal(mutSchema.primer_len_max.maximum, 40);
  assert.equal(mutSchema.mutations.minItems, 1);
  ok('schemas: extra_bases/overhang/primer_len bounds and non-empty mutations are declared');
}

console.log(`${checks} checks passed`);
