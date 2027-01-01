// Regression checks for primer-design mispriming self-hit and per-primer target_distance (audit H16 + M15).
import assert from 'node:assert/strict';
import { designPrimers } from '../design.mjs';

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
function makeTemplate(seed, n) { const r = rng(seed); const b = 'ACGT'; return Array.from({ length: n }, () => b[Math.floor(r() * 4)]).join(''); }

// Seed 2 produces 5 pairs; every primer tail has no extra binding site on this
// unique template. Before the fix the forward primer's own 3' tail was counted
// as one non-specific site, so mispriming_max_sites=0 returned zero pairs.
const template = makeTemplate(2, 600);
const options = { lenMin: 18, lenMax: 22, checkMispriming: true, misprimingMaxSites: 0, targetPosition: 300 };
const { pairs } = designPrimers(template, options);
assert.ok(pairs.length > 0, 'a unique template must still yield pairs when mispriming_max_sites=0');
for (const pair of pairs) {
  assert.equal(pair.forward.mispriming_count, 0, 'forward primer must not report its own 3\' tail');
  assert.equal(pair.reverse.mispriming_count, 0, 'reverse primer must not report its own 3\' tail');
  assert.deepEqual(pair.forward.mispriming_sites, []);
  assert.deepEqual(pair.reverse.mispriming_sites, []);
}

// Per-primer target_distance is the distance from that primer's own 3' end.
assert.ok(pairs[0].forward.target_distance !== undefined);
for (const pair of pairs) {
  assert.equal(pair.forward.target_distance, Math.abs(pair.forward.end - 300), 'forward target_distance uses the forward 3\' end');
  assert.equal(pair.reverse.target_distance, Math.abs(pair.reverse.start - 300), 'reverse target_distance uses the reverse 3\' end');
  assert.equal(pair.target_distance, Math.min(pair.forward.target_distance, pair.reverse.target_distance));
}

console.log('stability-design: mispriming + target_distance regression passed');