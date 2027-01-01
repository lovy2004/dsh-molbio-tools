// Regression checks for methylationSites on repetitive templates (audit M2).
import assert from 'node:assert/strict';
import { methylationSites } from '../lib.mjs';

const repeat = 'GATC'.repeat(32000); // 128 kb of Dam sites
const t0 = Date.now();
const sites = methylationSites(repeat, ['dam']);
const elapsed = Date.now() - t0;
assert.equal(sites.length, 32000);
assert.ok(sites.every((site) => site.mark === 'dam' && site.site === 'GATC'));
assert.ok(sites.some((site) => site.overlapping_enzymes.includes('ClaI')), 'overlap detection must still find sensitive enzymes');
assert.ok(elapsed < 1500, `128kb repeated GATC took ${elapsed}ms (old implementation grew quadratically)`);
console.log(`stability-methylation: 32k GATC sites in ${elapsed}ms passed`);