// Stability regressions: SDF corruption, volcano p_threshold, gel lane capacity, TaqMan probe gap.
import assert from 'node:assert/strict';
import { parseStructureText } from '../structure-preview.mjs';
import { renderVolcanoPlot } from '../charts.mjs';
import { pcrGel } from '../pcr.mjs';
import { probeCandidates, resolveProbeOptions } from '../taqman.mjs';
import { resolveDesignOptions } from '../design.mjs';
import { MolbioInputError } from '../lib.mjs';

// ── SDF: missing atom/bond lines and bad coordinates must not invent atoms ──
const counts = '  3  2  0  0  0  0  0  0  0  0999 V2000';
const atom = (x, y, z) => `${String(x).padStart(10)}${String(y).padStart(10)}${String(z).padStart(10)} C   0  0  0  0  0  0  0  0  0  0  0  0`;
const validSdf = ['mol', '', '', counts, atom(1, 2, 3), atom(2, 2, 3), atom(3, 2, 3), '  1  2  1  0  0  0  0', '  2  3  1  0  0  0  0', '$$$$'].join('\n');
const parsed = parseStructureText('sdf', validSdf);
assert.equal(parsed.atoms.length, 3);
assert.deepEqual(parsed.bonds.map((b) => [b.a, b.b]), [[0, 1], [1, 2]]);
const truncatedSdf = ['mol', '', '', counts, atom(1, 2, 3), '$$$$'].join('\n');
assert.throws(() => parseStructureText('sdf', truncatedSdf), MolbioInputError, 'a truncated atom block must throw');
const nanSdf = ['mol', '', '', counts, atom(1, 2, 3), atom('NaN', 2, 3), atom(3, 2, 3), '  1  2  1  0  0  0  0', '  2  3  1  0  0  0  0', '$$$$'].join('\n');
assert.throws(() => parseStructureText('sdf', nanSdf), MolbioInputError, 'non-finite atom coordinates must throw');
const missingBondSdf = ['mol', '', '', counts, atom(1, 2, 3), atom(2, 2, 3), atom(3, 2, 3), '  1  2  1  0  0  0  0', '$$$$'].join('\n');
assert.throws(() => parseStructureText('sdf', missingBondSdf), MolbioInputError, 'a truncated bond block must throw');

// ── volcano: p_threshold outside (0, 1] must be rejected before -log10 ──
for (const bad of [0, -0.1, 1.1, NaN]) {
  assert.throws(() => renderVolcanoPlot({ points: [{ log2fc: 1, p: 0.01 }], p_threshold: bad }), MolbioInputError, `p_threshold=${bad}`);
}
assert.doesNotThrow(() => renderVolcanoPlot({ points: [{ log2fc: 1, p: 0.01 }], p_threshold: 0.05 }));

// ── agarose gel: pcr_simulate allows 24 pairs, so all 24 must render ──
for (const n of [12, 13, 24]) {
  const lanes = Array.from({ length: n }, (_, i) => ({ name: 'p' + i, amplicons: [{ size: 200 + i }] }));
  const svg = pcrGel(lanes);
  assert.match(svg, /^<svg/);
}
assert.throws(() => pcrGel(Array.from({ length: 25 }, (_, i) => ({ name: 'p' + i, amplicons: [] }))), MolbioInputError);

// ── TaqMan: reverse-oriented probes must also respect minDistanceFromPrimer ──
function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
const r = rng(7);
const template = Array.from({ length: 400 }, () => 'ACGT'[Math.floor(r() * 4)]).join('');
const forwardInterval = { start: 1, end: 20 };
const reverseInterval = { start: 381, end: 400 };
const probeOpts = resolveProbeOptions({ minDistanceFromPrimer: 12, probeTmMin: 0, probeTmMax: 100, probeGcMin: 0, probeGcMax: 100, maxRun: 8, maxSelfAny: 1000, minTmDelta: 0 });
const designOpts = resolveDesignOptions({});
probeOpts.tmOpts = designOpts.tmOpts;
probeOpts.ctMolar = designOpts.ctMolar;
for (const reverse of [false, true]) {
  const candidates = probeCandidates(template, forwardInterval, reverseInterval, probeOpts, 60, { reverse });
  assert.ok(candidates.length > 0, `expected candidates for reverse=${reverse}`);
  for (const candidate of candidates) {
    assert.ok(candidate.distance_from_primer_3prime >= 12, `reverse=${reverse} probe distance ${candidate.distance_from_primer_3prime} < 12`);
  }
}

// ── phylogeny: equal-length raw sequences can be force-aligned (M6) ──
const { loadTools } = await import('../benchmark/tools.mjs');
const harness = loadTools();
const shiftedDefault = await harness.run('molbio_phylogenetic_tree', {
  sequences: ['ACGTACGTACGT', 'CGTACGTACGTA'],
  bootstrap: 0, auto_view: false, nwk_path: 'd.nwk', svg_path: 'd.svg',
});
assert.equal(shiftedDefault.aligned_by_tool, false, 'default keeps equal-length inputs as aligned');
assert.ok(shiftedDefault.notes.some((note) => note.includes('equal length and were treated as an alignment')), 'default must no longer be silent about the equal-length assumption');
const shiftedForced = await harness.run('molbio_phylogenetic_tree', {
  sequences: ['ACGTACGTACGT', 'CGTACGTACGTA'],
  bootstrap: 0, auto_view: false, aligned: false, nwk_path: 'f.nwk', svg_path: 'f.svg',
});
assert.equal(shiftedForced.aligned_by_tool, true, 'aligned:false must force alignment for equal-length raw sequences');
assert.ok(shiftedForced.alignment_columns > 12, 'the forced alignment adds the overhang column');
assert.equal(shiftedForced.distance_matrix[0][1], 0, 'the shifted sequences are identical after alignment');

// ── missing sequence files surface as MolbioInputError, not raw fs errors ──
const missingHarness = loadTools();
await assert.rejects(
  () => missingHarness.run('molbio_gc_content', { sequence_path: 'definitely-missing.fa' }),
  (error) => error instanceof MolbioInputError && /could not read/.test(error.message),
);

// ── plasmid map: the documented enzymes:['common'] expansion must fit ──
const { renderPlasmidMap } = await import('../plasmid.mjs');
const { ENZYME_NAMES } = await import('../lib.mjs');
const enzymeRows = ENZYME_NAMES.map((name, i) => ({ name, cut_offsets: [i % 1000] }));
const mapSvg = renderPlasmidMap({ name: 'common-test', length: 2000, features: [], enzymes: enzymeRows, marks: [] });
assert.match(mapSvg, /^<svg/);

// ── heatmap tool: reject a huge long-form grid before allocating the matrix ──
const { renderGel } = await import('../plot.mjs');
const rowsCsv = ['r,c,v'];
for (let i = 0; i < 101; i++) for (let j = 0; j < 41; j++) rowsCsv.push(`r${i},c${j},${i + j}`);
await assert.rejects(
  () => harness.run('molbio_plot', { kind: 'heatmap', output_path: 'heat.svg', data: rowsCsv.join('\n'), delimiter: 'comma', columns: { row: 'r', column: 'c', value: 'v' }, auto_view: false }),
  (error) => error instanceof MolbioInputError && /long-form heatmap grid/.test(error.message),
);
assert.throws(() => renderGel({ lanes: [{ label: 'x', fragments: Array(10001).fill(100) }], showLadder: false }), /more than 10000 bands/);

// color_scale must not resolve Object.prototype properties (direct API).
const { renderHeatmap } = await import('../charts.mjs');
assert.throws(() => renderHeatmap({ rows: ['r'], columns: ['c'], matrix: [[1]], color_scale: '__proto__' }), MolbioInputError);

console.log('stability-misc: SDF / volcano / gel / TaqMan / phylogeny / file-error / plasmid-map / heatmap / gel-band / color-scale regressions passed');