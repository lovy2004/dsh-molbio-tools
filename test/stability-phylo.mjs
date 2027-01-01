// Regression checks for the Tamura-Nei distance (audit H14).
import assert from 'node:assert/strict';
import { distanceMatrix } from '../phylo.mjs';

const pair = (a, b, model) => distanceMatrix([{ id: 'a', sequence: a }, { id: 'b', sequence: b }], { model }).matrix[0][1];

// Identical sequences are distance 0 under every model, including compositions
// with no pyrimidines at all (the old formula divided by gY and returned 1).
for (const model of ['p-distance', 'jukes-cantor', 'kimura-2p', 'tn93']) {
  assert.equal(pair('AAAA', 'AAAA', model), 0, model + ' distance for identical sequences must be 0');
}
const saturated = distanceMatrix([{ id: 'a', sequence: 'AAAA' }, { id: 'b', sequence: 'AAAA' }], { model: 'tn93' });
assert.equal(saturated.saturated.length, 0, 'identical sequences must not be reported as saturated');

// Equal equilibrium composition with P1 = P2 makes TN93 collapse to K2P.
// Combined over both rows each base occurs 28/112 = 25% of the time.
const seq1 = 'AAAA' + 'CCCC' + 'AAAA' + 'AAAA' + 'GGGG' + 'GGGG' + 'AAAAAAAA' + 'CCCCCCCC' + 'GGGGGGGG' + 'TTTTTTTT';
const seq2 = 'GGGG' + 'TTTT' + 'CCCC' + 'TTTT' + 'CCCC' + 'TTTT' + 'AAAAAAAA' + 'CCCCCCCC' + 'GGGGGGGG' + 'TTTTTTTT';
assert.equal(seq1.length, 56);
assert.equal(seq2.length, 56);
const k2p = distanceMatrix([{ id: 'a', sequence: seq1 }, { id: 'b', sequence: seq2 }], { model: 'kimura-2p' });
const tn = distanceMatrix([{ id: 'a', sequence: seq1 }, { id: 'b', sequence: seq2 }], { model: 'tn93' });
for (const base of ['A', 'C', 'G', 'T']) {
  assert.ok(Math.abs(tn.composition[base] - 0.25) < 1e-12, 'composition should be equal for the collapse test');
}
assert.ok(Number.isFinite(k2p.matrix[0][1]));
assert.ok(Math.abs(tn.matrix[0][1] - k2p.matrix[0][1]) < 1e-9, 'TN93 must equal K2P at equal composition with equal transition classes');
assert.equal(tn.saturated.length, 0);

// Degenerate compositions with actual differences must saturate cleanly, not NaN.
const deg = distanceMatrix([{ id: 'a', sequence: 'AAAA' }, { id: 'b', sequence: 'GGGG' }], { model: 'tn93' });
assert.ok(Number.isFinite(deg.matrix[0][1]));
assert.equal(deg.matrix[0][1], 1);
assert.ok(deg.saturated.length > 0);

console.log('stability-phylo: TN93 regression passed');