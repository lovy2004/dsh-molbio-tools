// Regression checks for optimistic concurrency and size caps on JSON libraries (audit M24 + Low).
import assert from 'node:assert/strict';
import { loadLibrary, saveLibrary, addPapers } from '../papers.mjs';
import { loadRecords, saveRecords, addProtocol } from '../records.mjs';
import { MolbioInputError } from '../lib.mjs';

function makeVersionedFs(seed = {}) {
  const files = new Map();
  let rev = 0;
  for (const [path, text] of Object.entries(seed)) files.set(path, { text, version: 'v' + (++rev) });
  const stale = () => Object.assign(new Error('FS_STALE_VERSION: file changed'), { code: 'FS_STALE_VERSION' });
  return {
    files,
    async resolve(path) { return { path }; },
    async stat(target) {
      const f = files.get(target.path);
      return f === undefined ? undefined : { type: 'file', size: Buffer.byteLength(f.text), version: f.version };
    },
    async readText(target) { return files.get(target.path).text; },
    async writeText(target, content, options) {
      const f = files.get(target.path);
      const expected = options?.expected;
      if (expected?.kind === 'createIfAbsent' && f !== undefined) throw stale();
      if (expected?.kind === 'replaceIfVersion' && (f === undefined || f.version !== expected.version)) throw stale();
      const version = 'v' + (++rev);
      files.set(target.path, { text: content, version });
      return { version };
    },
  };
}

// Two sessions load the same library, both add a paper, save in either order:
// the stale writer must fail loudly instead of silently overwriting the other.
const seed = '/work/papers.json';
const fs1 = makeVersionedFs({ [seed]: JSON.stringify({ papers: [{ id: 'title:Base:2020', title: 'Base', year: '2020', added_at: '2020-01-01' }] }, null, 2) + '\n' });
const a = await loadLibrary(fs1, seed);
const b = await loadLibrary(fs1, seed);
addPapers(a, [{ title: 'First' }]);
addPapers(b, [{ title: 'Second' }]);
await saveLibrary(fs1, seed, a, undefined);
await assert.rejects(() => saveLibrary(fs1, seed, b, undefined), (error) => error instanceof MolbioInputError && /changed while it was being updated/.test(error.message));
const stored = JSON.parse(fs1.files.get(seed).text);
assert.deepEqual(stored.papers.map((p) => p.title), ['Base', 'First'], 'the stale writer must not overwrite First');

// Two sessions both create a brand-new library: only one createIfAbsent wins.
const fs2 = makeVersionedFs();
const c = await loadLibrary(fs2, '/work/new-papers.json');
const d = await loadLibrary(fs2, '/work/new-papers.json');
addPapers(c, [{ title: 'Winner' }]);
addPapers(d, [{ title: 'Loser' }]);
await saveLibrary(fs2, '/work/new-papers.json', c, undefined);
await assert.rejects(() => saveLibrary(fs2, '/work/new-papers.json', d, undefined), MolbioInputError);
assert.deepEqual(JSON.parse(fs2.files.get('/work/new-papers.json').text).papers.map((p) => p.title), ['Winner']);

// Records files get the same optimistic guard.
const fs3 = makeVersionedFs({ '/work/protocols.json': JSON.stringify({ protocols: [] }, null, 2) + '\n' });
const r1 = await loadRecords(fs3, '/work/protocols.json', 'protocols');
const r2 = await loadRecords(fs3, '/work/protocols.json', 'protocols');
addProtocol(r1.protocols, { name: 'P1' });
addProtocol(r2.protocols, { name: 'P2' });
await saveRecords(fs3, '/work/protocols.json', r1, undefined);
await assert.rejects(() => saveRecords(fs3, '/work/protocols.json', r2, undefined), MolbioInputError);
assert.deepEqual(JSON.parse(fs3.files.get('/work/protocols.json').text).protocols.map((p) => p.name), ['P1']);

// A JSON library larger than the read cap is refused before JSON.parse.
const huge = { '/work/huge.json': JSON.stringify({ papers: [] }) + ' '.repeat(10 * 1024 * 1024) };
const fs4 = makeVersionedFs(huge);
await assert.rejects(() => loadLibrary(fs4, '/work/huge.json'), MolbioInputError);

// A host fs without stat().version (older stubs) still writes as before.
const legacy = { async resolve(path) { return { path }; }, async stat() { return { type: 'file', size: 2 }; }, async readText() { return '{"papers":[]}'; }, async writeText() { return {}; } };
const legacyLib = await loadLibrary(legacy, '/x.json');
addPapers(legacyLib, [{ title: 'Legacy' }]);
await saveLibrary(legacy, '/x.json', legacyLib, undefined);

// ── updatePaper must not create duplicate derived ids; BibTeX must not overwrite the library ──
import { updatePaper } from '../papers.mjs';
import { loadTools } from '../benchmark/tools.mjs';
const dupLib = { papers: [{ id: 'title:A:2020', title: 'A', year: '2020' }, { id: 'title:B:2020', title: 'B', year: '2020' }] };
assert.throws(() => updatePaper(dupLib, 'title:B:2020', { title: 'A' }), MolbioInputError);
assert.equal(dupLib.papers[1].title, 'B', 'a rejected update must not mutate the entry');
assert.equal(dupLib.papers[1].id, 'title:B:2020');
const bibHarness = loadTools();
await bibHarness.run('molbio_paper_add', { file: 'lib.json', papers: [{ title: 'Keep me' }] });
await assert.rejects(() => bibHarness.run('molbio_paper_export_bibtex', { file: 'lib.json', output_path: 'lib.json' }), (error) => error instanceof MolbioInputError && /must not be the paper library/.test(error.message));
const stillJson = JSON.parse(bibHarness.memFs.files.get(bibHarness.workspaceRoot + '/lib.json')?.text ?? (await bibHarness.memFs.readText(await bibHarness.memFs.resolve(bibHarness.workspaceRoot + '/lib.json'))));
assert.equal(stillJson.papers[0].title, 'Keep me');

console.log('stability-library: concurrent update + size cap + duplicate id + bibtex guard regressions passed');