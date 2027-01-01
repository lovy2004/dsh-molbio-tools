// Regression checks for the enzyme-list caps (audit M5).
import assert from 'node:assert/strict';
import { loadTools } from '../benchmark/tools.mjs';
import { ENZYME_NAMES } from '../lib.mjs';
import { MolbioInputError } from '../lib.mjs';

const h = loadTools();
const seq = 'GAATTC' + 'A'.repeat(94);
const t0 = Date.now();
const r = await h.run('molbio_restriction_sites', { sequence: seq, enzymes: Array(2000).fill('EcoRI') });
assert.equal(r.enzymes.length, 1, 'duplicate enzyme names must collapse to one row');
assert.equal(r.checked, 1);
assert.ok(Date.now() - t0 < 2000, '2000 repeated names must not re-scan 2000 times');
const lookup = await h.run('molbio_enzyme_lookup', { enzymes: Array(2000).fill('EcoRI') });
assert.equal(lookup.total, 1);
await assert.rejects(() => h.run('molbio_restriction_sites', { sequence: seq, enzymes: Array.from({ length: ENZYME_NAMES.length + 1 }, (_, i) => 'ens' + i) }), MolbioInputError);
const all = await h.run('molbio_enzyme_lookup', { enzymes: [...ENZYME_NAMES] });
assert.equal(all.total, ENZYME_NAMES.length, 'the full built-in table is still allowed');
const common = await h.run('molbio_restriction_sites', { sequence: seq, enzymes: ['common'] });
assert.ok(common.enzymes.length >= 1);
console.log('stability-sequence: enzyme list regression passed');