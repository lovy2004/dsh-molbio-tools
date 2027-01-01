// Regression checks for the remaining audit Low items.
import assert from 'node:assert/strict';
import { buildTree, bootstrapSupport, parseNewick, PHYLO_LIMITS } from '../phylo.mjs';
import { parseFasta, MAX_SEQ_RECORDS } from '../seqio.mjs';
import { checkMultiplex } from '../multiplex.mjs';
import { loadLibrary, saveLibrary, addPapers } from '../papers.mjs';
import { loadRecords } from '../records.mjs';
import { childPath } from '../build/panel-core.mjs';
import { loadTools, seedText } from '../benchmark/tools.mjs';
import { MolbioInputError } from '../lib.mjs';

// ── phylo: default bootstrap=100 must work on 20 x 1000 (the old 10M budget refused it) ──
assert.ok(PHYLO_LIMITS.max_bootstrap_work >= 40_000_000);
const rows = Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, sequence: Array.from({ length: 1000 }, (_, j) => 'ACGT'[(i * 7 + j) % 4]).join('') }));
const tree = buildTree(rows, { method: 'nj', model: 'jukes-cantor' });
const boot = bootstrapSupport(rows, tree, { replicates: 100, seed: 1, method: 'nj', model: 'jukes-cantor' });
assert.ok(boot.support instanceof Map && boot.support.size > 0, 'default bootstrap produces support values');
assert.ok(boot.replicates === 100);
assert.throws(() => parseNewick('('.repeat(1002) + 'a' + ')'.repeat(1002)), (error) => error instanceof MolbioInputError && /nesting/.test(error.message), 'deep Newick nesting is refused before stack overflow');

// ── verify_sanger refuses an oversized trace with a clear message ──
const traceHarness = loadTools();
seedText(traceHarness.memFs, 'long-trace.fa', '>read\n' + 'A'.repeat(40_001) + '\n');
await assert.rejects(
  () => traceHarness.run('molbio_verify_sanger', { trace_path: 'long-trace.fa', reference: 'A'.repeat(200) }),
  (error) => error instanceof MolbioInputError && /40,000 bases/.test(error.message),
);

// ── multiplex: a designed mismatch in a primer must not make its own site a mispriming hit ──
function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
const r = rng(11);
const template = Array.from({ length: 300 }, () => 'ACGT'[Math.floor(r() * 4)]).join('');
const fwdSite = template.slice(49, 69);
const fwd = fwdSite.slice(0, 14) + (fwdSite[14] === 'A' ? 'C' : 'A') + fwdSite.slice(15);
const rev = template.slice(219, 239);
const mux = checkMultiplex([{ name: 't', sequence: template, forward: fwd, reverse: rev }]);
assert.equal(mux.mispriming.length, 0, 'a primer with one designed mismatch has no own_template mispriming hit');

// ── seqio: record-count cap ──
assert.throws(() => parseFasta('>a\n'.repeat(MAX_SEQ_RECORDS + 1)), (error) => error instanceof MolbioInputError && /more than/.test(error.message));

// ── library: field types are validated with the file path; signals are forwarded ──
const badFs = {
  async resolve(p) { return { path: p }; },
  async stat() { return { type: 'file', size: 100, version: 'v1' }; },
  async readText() { return JSON.stringify({ papers: [{ id: 'x', title: 'T', added_at: '2020-01-01', tags: 'not-an-array' }] }); },
};
await assert.rejects(() => loadLibrary(badFs, '/papers.json'), (error) => error instanceof MolbioInputError && /tags/.test(error.message));
const badRecFs = {
  async resolve(p) { return { path: p }; },
  async stat() { return { type: 'file', size: 100, version: 'v1' }; },
  async readText() { return JSON.stringify({ protocols: [{ id: 'rec1', name: 'P', created_at: '2020-01-01', steps: 'not-an-array' }] }); },
};
await assert.rejects(() => loadRecords(badRecFs, '/protocols.json', 'protocols'), (error) => error instanceof MolbioInputError && /steps/.test(error.message));
let seenSignal = null;
const signalFs = {
  async resolve(p, options) { if (options?.signal) seenSignal = options.signal; return { path: p }; },
  async stat(target, signal) { if (signal) seenSignal = signal; return undefined; },
  async readText() { return ''; },
  async writeText(target, content, options, signal) { if (signal) seenSignal = signal; return { version: 'v1' }; },
};
const controller = new AbortController();
const fresh = await loadLibrary(signalFs, '/new.json', controller.signal);
addPapers(fresh, [{ title: 'Signal test' }]);
await saveLibrary(signalFs, '/new.json', fresh, undefined, controller.signal);
assert.equal(seenSignal, controller.signal, 'load/save forward the caller AbortSignal to the fs seam');

// ── POSIX root stays absolute ──
assert.equal(childPath('/', 'a.dna'), '/a.dna');
assert.equal(childPath('/dir/', 'a.dna'), '/dir/a.dna');
assert.equal(childPath('', 'a.dna'), 'a.dna');
assert.equal(childPath('C:/', 'a.dna'), 'C:/a.dna');

console.log('stability-low: bootstrap/Newick, long trace, multiplex own-site, record cap, library fields/signal, POSIX root passed');