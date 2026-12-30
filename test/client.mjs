/**
 * dsh-molbio-tools/test/client.mjs
 *
 * Verify the browser half WITHOUT a browser, in two layers:
 *
 * 1. Format: the built `lib/client.js` must execute as the loader executes it —
 *    register exactly one factory via `window.__ModuleLoader__.load`, touch no
 *    other global while registering, and materialize to a module carrying
 *    `apply`/`inject`. The factory is then run against a stub `require` that
 *    answers the platform externals, which is enough to prove the bundle's
 *    internal module table, externals and export wiring are all intact.
 * 2. Behaviour: `build/panel-core.mjs` — the whole data path behind the panel —
 *    is driven against the real pUC118 fixture in Node, asserting the same
 *    values the Node tools produce for the same file (the panel and the tools
 *    share these sources, so a drift here is a real bug).
 *
 * Nothing here renders React: the panel's components are exercised through the
 * services they receive, which is the part that can actually be wrong.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import { createSlotsStub } from './slots-stub.mjs';

const bundleText = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8');
// A re-export must name the binding it reads from the target namespace. A
// bundler that drops the imported name emits `require(target).undefined` and
// the browser half receives undefined for every function — which is exactly
// what happened before this guard.
assert.doesNotMatch(
  bundleText,
  /__molbio_require\([^)]*\)\.undefined;/,
  're-exports must resolve a real imported name, not the literal "undefined"',
);
const panelCore = await import('../build/panel-core.mjs');
const { parseGenBank } = await import('../genbank.mjs');

// ── 1. the bundle's registration format ─────────────────────────────────────

const registrations = [];
let globalsTouched = [];
const sandbox = {
  window: {
    __ModuleLoader__: {
      load(registration) {
        registrations.push(registration);
      },
    },
  },
};
// A recording proxy for `window`: registering must not touch anything else.
const windowProxy = new Proxy(sandbox.window, {
  set(target, property, value) {
    globalsTouched.push(String(property));
    target[property] = value;
    return true;
  },
  get(target, property) {
    if (typeof property === 'string' && !(property in target)) globalsTouched.push(`read:${property}`);
    return target[property];
  },
});
const context = createContext({ window: windowProxy, console, Symbol, Object, Error, JSON, Math });
runInContext(bundleText, context, { filename: 'client.js' });

assert.equal(registrations.length, 1, 'the bundle registers exactly one module factory');
const registration = registrations[0];
assert.equal(registration.id, 'dsh-molbio-tools', 'the registered id is the exact package name');
assert.equal(typeof registration.factory, 'function', 'the registration carries a factory');
assert.deepEqual(
  globalsTouched.filter((entry) => !entry.startsWith('read:')),
  [],
  `registering the bundle must assign no global (saw ${globalsTouched.join(', ')})`,
);

// ── materialize the factory with stubbed externals ──────────────────────────

const reactStub = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useEffect: () => undefined,
  useMemo: (factory) => factory(),
  useRef: () => ({ current: null }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => undefined],
};
const reactCalls = [];
const module = registration.factory((specifier) => {
  reactCalls.push(specifier);
  if (specifier === 'react') return reactStub;
  throw new Error(`client bundle required the unexpected external ${JSON.stringify(specifier)}`);
});

assert.deepEqual(reactCalls, ['react'], 'the bundle requires react and nothing else from the host');
assert.equal(typeof module.apply, 'function', 'the materialized module exports apply');
// The bundle ran inside a `vm` realm, so its arrays carry that realm's
// prototype: compare contents, not identities.
assert.deepEqual(
  [...module.inject],
  ['slots', 'sidebarRightTabs', 'remote', 'remote:workspaceFiles'],
  'the declared browser services (the workspaceFiles namespace is a sub-service)',
);

// ── 2. apply() against stub services ────────────────────────────────────────
//
// The slots stub models the shell's SlotCore (test/slots-stub.mjs): a seat must
// be DECLARED by the entry that OWNS it before `register()` is legal for it.
// That rule is what took the GUI down — v0.7.1 claimed `tool.call.toolview`
// with a bare `register()`, the seat's owner (ui-tool's
// `conversation.chat.node` entry) had not applied yet, and the throw escaped
// `apply()` as a failed loader entry: HARNESS "Failed to load plugins".
//
// So the boot below starts with NOTHING declared — the worst case the client
// graph can hand us — and asserts that the panel waits for each seat instead of
// racing it.

const effects = [];
const tabTypes = [];
const injectedDeps = [];
const slots = createSlotsStub();
const ctx = {
  remote: {
    workspaceFiles: {
      async list() { return { ok: true, value: { entries: [], truncated: false } }; },
      // This file only proves the BOOT GRAPH (which seats get claimed); no file
      // is ever opened here, so the read method is never called. It mirrors the
      // 0.1.7-alpha.1 namespace shape — `readBytes`, no `readAll` — so the stub
      // cannot quietly keep an API the harness has dropped. The read path itself
      // is driven for real in test/panel-render.mjs.
      async readBytes() { return { ok: true, value: { data: new Uint8Array() } }; },
    },
  },
  get(service) {
    if (service === 'useSessions') return (selector) => selector({ byId: {}, current: undefined });
    return undefined;
  },
  effect(factory, label) {
    effects.push(label);
    return factory();
  },
  inject(deps, callback) {
    injectedDeps.push([...deps]);
    const child = Object.create(ctx);
    child.remote = { ...ctx.remote, credentials: {} };
    return { dispose() {}, value: callback(child) };
  },
  sidebarRightTabs: { register(definition) { tabTypes.push(definition); return () => undefined; } },
  slots,
};
assert.deepEqual(injectedDeps, [], 'no dependency gate has run yet');
assert.doesNotThrow(() => module.apply(ctx), 'apply() must not require any seat to be declared yet');

assert.deepEqual(effects, [
  'molbio panel: tab type',
  'molbio panel: tab body',
  'molbio panel: tab title',
  'molbio panel: papers tab type',
  'molbio panel: papers tab body',
  'molbio panel: papers tab title',
  'molbio panel: molbio_plasmid_map card',
  'molbio panel: molbio_plasmid_map_file card',
  'molbio panel: molbio_sequence_logo card',
  'molbio panel: molbio_grna_design card',
  'molbio panel: NCBI key section gate',
  'molbio panel: NCBI key status',
  'molbio panel: NCBI key section',
]);
assert.deepEqual(injectedDeps, [['remote:credentials']], 'the key section waits for the credentials Remote namespace');
assert.equal(tabTypes.length, 2, 'the package contributes two page tab types');
assert.deepEqual(
  tabTypes.map((type) => [type.id, type.kind, type.title()]),
  [['dsh-molbio-tools', 'molbio-panel', 'Molbio'], ['dsh-molbio-tools/papers', 'molbio-papers', 'Papers']],
);
for (const type of tabTypes) {
  assert.equal(type.patterns, undefined, 'a page type declares no resource patterns');
  assert.equal(type.priority, undefined, 'the default priority band is extension (third-party)');
  assert.equal(type.guide.length, 1, 'each type offers one guide capsule');
}
assert.equal(tabTypes[0].guide[0].title(), 'Molbio');
assert.equal(tabTypes[1].guide[0].title(), 'Papers');
assert.deepEqual(tabTypes.map((type) => type.guide[0].order), [40, 41], 'the guide entries have a stable order');
assert.equal(slots.registrations.length, 0, 'nothing registers before its seat exists');
assert.deepEqual(
  slots.injectedSeats,
  ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title', 'tool.call.toolview', 'plugins.detail.section'],
  'each seat is claimed by waiting for its declaration, not by registering blindly',
);
// The shell's guard, reproduced on the stub: this is the exact exception a bare
// register raised inside apply() — and therefore the failed loader entry.
assert.throws(
  () => slots.register({ name: 'tool.call.toolview', key: 'molbio_plasmid_map' }, () => null),
  /slot "tool\.call\.toolview" is not declared \(a parent entry's children table must declare it\)/,
);

// The right sidebar declares its seats; the transcript seat belongs to ui-tool
// and stays undeclared until that package's entry lands.
slots.declare('sidebar.right.pane.tab');
slots.declare('sidebar.right.pane.tab.title');
assert.deepEqual(
  slots.pendingSeats,
  ['tool.call.toolview', 'plugins.detail.section'],
  'the transcript card and the plugin-detail section wait for the seats their owners declare',
);
assert.equal(slots.registrations.length, 4, 'both tab bodies and titles land as soon as their seat exists');
slots.declare('tool.call.toolview');

// Body + title register in the keyed seats under each type's id; two map tools
// and two figure tools claim their own `tool.call.toolview` keys (an unclaimed
// key falls back to the generic tool row, so claiming ours is additive).
assert.deepEqual(
  slots.registrations.map((entry) => [entry.registration.name, entry.registration.key]),
  [
    ['sidebar.right.pane.tab', 'dsh-molbio-tools'],
    ['sidebar.right.pane.tab', 'dsh-molbio-tools/papers'],
    ['sidebar.right.pane.tab.title', 'dsh-molbio-tools'],
    ['sidebar.right.pane.tab.title', 'dsh-molbio-tools/papers'],
    ['tool.call.toolview', 'molbio_plasmid_map'],
    ['tool.call.toolview', 'molbio_plasmid_map_file'],
    ['tool.call.toolview', 'molbio_sequence_logo'],
    ['tool.call.toolview', 'molbio_grna_design'],
  ],
);
const claim = (name, key) => slots.registrations.find(
  (entry) => entry.registration.name === name && entry.registration.key === key,
);
assert.equal(typeof claim('sidebar.right.pane.tab', 'dsh-molbio-tools').component, 'function', 'the plasmid body is a component');
assert.equal(typeof claim('sidebar.right.pane.tab', 'dsh-molbio-tools/papers').component, 'function', 'the papers body is a component');
assert.equal(typeof claim('tool.call.toolview', 'molbio_plasmid_map').component, 'function', 'the map card is a component');
assert.equal(typeof claim('tool.call.toolview', 'molbio_sequence_logo').component, 'function', 'the logo card is a component');
assert.equal(claim('tool.call.toolview', 'molbio_sequence_logo').component, claim('tool.call.toolview', 'molbio_grna_design').component, 'the two figure tools share one card component');
assert.equal(claim('tool.call.toolview', 'molbio_grna_design').registration.inject, undefined, 'the figure card declares no injection');
for (const key of ['dsh-molbio-tools', 'dsh-molbio-tools/papers']) {
  const face = claim('sidebar.right.pane.tab', key).registration.inject('session-1', {});
  assert.equal(typeof face.remote.workspaceFiles.list, 'function', 'the inject factory hands the body the workspace Remote');
  // `sessionId`, `useProjection`, and `useSession` come from the slot runtime,
  // not from this factory.
  assert.equal(Object.keys(face).join(','), 'remote', 'the body injects nothing the framework already provides');
}
// The map card needs no inject factory at all: its block carries the meta the
// tool declared, so it stays a pure function of the call.
assert.equal(claim('tool.call.toolview', 'molbio_plasmid_map').registration.inject, undefined, 'the map card declares no injection');

// A re-declaration of the seat (the shell's declaration-epoch rule) re-runs the
// wait: the previous entries are disposed first, so claims never accumulate.
slots.declare('tool.call.toolview');
assert.equal(slots.registrations.length, 8, 're-declaring the seat re-installs all four cards instead of duplicating them');

// The Plugins page's detail seat belongs to the plugin manager. The section
// lands when that seat is declared, and the component itself decides whether
// the open subject is this package.
slots.declare('plugins.detail.section');
assert.equal(slots.registrations.length, 9, 'the key section lands when the plugin manager declares its seat');
const keyClaim = slots.registrations.find((entry) => entry.registration.name === 'plugins.detail.section');
assert.ok(keyClaim, 'the key section is claimed in plugins.detail.section');
assert.equal(keyClaim.registration.id, 'molbio-ncbi-key', 'the list seat is addressed by an id of our own');
assert.equal(typeof keyClaim.component, 'function', 'the section is a component');
// The registered component binds `remote`; invoking its element type is how a
// test renders it without React (the hooks are stubbed by this file's reactStub).
const ours = keyClaim.component({ subject: { kind: 'bundle', pkg: { name: 'dsh-molbio-tools' } } });
assert.equal(typeof ours.type, 'function', 'the wrapper renders this package\'s section');
const sectionTree = ours.type(ours.props);
assert.equal(sectionTree.type, 'section');
assert.equal(sectionTree.props['data-molbio-ncbi-key'], '');
const flat = [];
const walk = (node) => {
  if (node === null || typeof node !== 'object') return;
  flat.push(node);
  for (const child of Array.isArray(node.children) ? node.children : []) walk(child);
};
walk(sectionTree);
assert.ok(flat.some((node) => node.type === 'h4' && node.children.join('') === 'PubMed API key'), 'the section is titled');
assert.ok(flat.some((node) => node.type === 'input' && node.props.type === 'password'), 'the section offers a password input');
assert.ok(flat.some((node) => node.type === 'button' && node.children.join('') === 'Save'), 'the section offers a save control');
const renderFor = (subject) => {
  const wrapper = keyClaim.component({ subject });
  return wrapper.type(wrapper.props);
};
assert.equal(renderFor({ kind: 'bundle', pkg: { name: 'another-plugin' } }), null, 'another package gets no section');
assert.equal(renderFor({ kind: 'item', id: 'web-search' }), null, 'an official-plugin page gets no section');

// ── 3. the panel's data path, against the real fixture ──────────────────────

assert.equal(panelCore.extensionOf('pUC118.dna'), 'dna');
assert.equal(panelCore.extensionOf('no-extension'), '');
assert.equal(panelCore.extensionOf('PLASMID.GB'), 'gb');
assert.deepEqual(
  ['p.dna', 'p.gb', 'p.gbk', 'p.genbank', 'a.fasta', 'a.fa', 'notes.md', 'x.bin'].map((name) => panelCore.classifyEntry({ name, type: 'file' })),
  ['plasmid', 'plasmid', 'plasmid', 'plasmid', 'alignment', 'alignment', 'other', 'other'],
);
assert.equal(panelCore.classifyEntry({ name: 'sub', type: 'directory' }), 'directory');
assert.equal(panelCore.classifyEntry({ name: 'weird.dna', type: 'symlink' }), 'other', 'non-regular entries are not offered');

const sorted = panelCore.sortEntries([
  { name: 'notes.md', type: 'file' },
  { name: 'z.dna', type: 'file' },
  { name: 'a.fasta', type: 'file' },
  { name: 'a.dna', type: 'file' },
]);
assert.deepEqual(sorted.map((entry) => entry.name), ['a.dna', 'z.dna', 'a.fasta', 'notes.md']);

// The plugin-detail key section's pure helpers: which subject it belongs to,
// how a credential view is read, and how a refused Remote call is surfaced.
assert.equal(panelCore.isMolbioDetailSubject({ kind: 'bundle', pkg: { name: 'dsh-molbio-tools' } }), true);
assert.equal(panelCore.isMolbioDetailSubject({ kind: 'row', pkg: { name: 'dsh-molbio-tools' }, row: { rowId: 'molbio-client' } }), true);
assert.equal(panelCore.isMolbioDetailSubject({ kind: 'bundle', pkg: { name: 'another-plugin' } }), false);
assert.equal(panelCore.isMolbioDetailSubject({ kind: 'item', id: 'dsh-molbio-tools' }), false, 'official-plugin pages are not ours');
assert.equal(panelCore.isMolbioDetailSubject(null), false);
assert.deepEqual(
  panelCore.credentialInfo({ ok: true, value: { NCBI_API_KEY: { configured: true, source: 'file', writable: true } } }, 'NCBI_API_KEY'),
  { configured: true, writable: true, source: 'file' },
);
assert.deepEqual(panelCore.credentialInfo({ ok: true, value: {} }, 'NCBI_API_KEY'), { configured: false, writable: true });
assert.equal(panelCore.remoteFailure({ ok: false, error: { message: 'credential/rejected: the store is unreadable' } }), 'credential/rejected: the store is unreadable');
assert.equal(panelCore.remoteFailure({ ok: true, value: {} }), '', 'a successful result carries no failure');

assert.equal(panelCore.childPath('D:\\work', 'a.dna'), 'D:\\work/a.dna');
assert.equal(panelCore.childPath('', 'a.dna'), 'a.dna');

// workspace read payload → bytes, in ALL transport spellings. Pre-0.1.7
// `readAll` sent base64 text; 0.1.7-alpha.1 through 0.4.0 `readBytes` sent
// native bytes; 0.4.1-alpha.1 browser Remote results carry a Blob. Accepting
// only one is what silently broke every file open on a newer harness, so each
// spelling is pinned here.
const bytes = await panelCore.decodeWorkspaceBytes(Buffer.from('hello').toString('base64'));
assert.ok(bytes instanceof Uint8Array);
assert.equal(new TextDecoder().decode(bytes), 'hello');
const native = new Uint8Array([104, 101, 108, 108, 111]);
assert.equal(await panelCore.decodeWorkspaceBytes(native), native, 'native bytes pass through by reference, not copied');
assert.equal(new TextDecoder().decode(await panelCore.decodeWorkspaceBytes(native)), 'hello');
assert.equal(new TextDecoder().decode(await panelCore.decodeWorkspaceBytes(new Blob([native]))), 'hello', '0.4.1-alpha.1 browser Blob results decode before parsing');
assert.equal(new TextDecoder().decode(await panelCore.decodeWorkspaceBytes(new Uint8Array(0))), '', 'an empty file is not an error');
await assert.rejects(() => panelCore.decodeWorkspaceBytes(undefined), /base64|bytes|Blob/);
await assert.rejects(() => panelCore.decodeWorkspaceBytes({ data: 'x' }), /base64|bytes|Blob/);

// parsing a real SnapGene file, entirely in "browser" terms
const dnaBytes = new Uint8Array(await readFile(new URL('./fixtures/pUC118.dna', import.meta.url)));
const record = panelCore.parsePlasmidFile('pUC118.dna', dnaBytes);
assert.equal(record.kind, 'plasmid');
assert.equal(record.name, 'pUC118');
assert.equal(record.length, 3162);
assert.equal(record.circular, true);
assert.ok(record.features.length >= 10, `expected >= 10 features, got ${record.features.length}`);
const ampR = record.features.find((feature) => feature.label === 'AmpR');
assert.deepEqual([ampR.type, ampR.start, ampR.end, ampR.strand], ['CDS', 2102, 2962, -1]);

// the SVG the panel injects is the plugin's own renderer output
const svg = panelCore.plasmidSvg(record);
assert.ok(svg.startsWith('<svg'), 'the panel draws a standalone SVG');
assert.ok(svg.endsWith('</svg>'));
assert.ok(svg.includes('pUC118'));
assert.ok(svg.includes('AmpR'));
assert.ok(!svg.includes('<script'), 'no script tag in generated markup');

// GenBank text path
const genbankText = [
  'LOCUS       pTEST                 100 bp    DNA     circular',
  'ACCESSION   TEST0001',
  'DEFINITION  panel fixture.',
  'FEATURES             Location/Qualifiers',
  '     CDS             1..60',
  '                     /gene="testA"',
  '                     /product="Test protein"',
  'ORIGIN',
  `        1 ${'acgtacgtac'.repeat(10)}`,
  '//',
].join('\n');
const fromText = panelCore.parsePlasmidFile('pTEST.gb', new TextEncoder().encode(genbankText));
assert.equal(fromText.name, 'pTEST');
assert.equal(fromText.length, 100);

// The browser half refuses an oversized file with a message instead of parsing
// it on the UI thread (the host's own read cap is deliberately larger).
assert.equal(panelCore.MAX_PANEL_FILE_BYTES, 5 * 1024 * 1024);
assert.throws(
  () => panelCore.parsePlasmidFile('pTEST.gb', new Uint8Array(panelCore.MAX_PANEL_FILE_BYTES + 1)),
  /panel opens sequence files up to 5 MB/,
  'an oversized file is refused, not parsed',
);
assert.doesNotThrow(
  () => panelCore.parsePlasmidFile('pTEST.gb', new TextEncoder().encode(genbankText)),
  'a file at or under the cap still parses',
);
assert.equal(fromText.features.length, 1);
assert.deepEqual([fromText.features[0].label, fromText.features[0].start, fromText.features[0].end], ['Test protein', 1, 60]);
// the same text through the Node parser gives the same record
const nodeParsed = parseGenBank(genbankText);
assert.equal(fromText.length, nodeParsed.length);
assert.deepEqual(fromText.features, nodeParsed.features);

// an unsupported extension is refused with a usable message
assert.throws(() => panelCore.parsePlasmidFile('notes.md', new Uint8Array()), /use \.dna, \.gb, \.gbk or \.genbank/);

// alignment path: two FASTA records are aligned and drawn as a logo
const fasta = new TextEncoder().encode('>a\nACGTACGT\n>b\nACGTTCGT\n');
const alignment = panelCore.parseAlignmentFile(fasta);
assert.deepEqual(alignment.ids, ['a', 'b']);
assert.equal(alignment.rows.length, 2);
assert.equal(alignment.rows[0], 'ACGTACGT');
assert.equal(alignment.single, false, 'two sequences are an alignment');
const logoSvg = panelCore.logoSvg(alignment);
assert.ok(logoSvg.startsWith('<svg'));
assert.ok(logoSvg.includes('information content (bits)'));

// A single sequence is DATA, not an alignment: no aligner, and the panel
// prints it. Aligning it would be an identity operation whose one-glyph-per-
// column logo shrinks to noise on a long sequence.
const single = panelCore.parseAlignmentFile(new TextEncoder().encode('>solo\nACGTACGTACGT\n'));
assert.equal(single.single, true, 'one sequence is not aligned');
assert.deepEqual(single.ids, ['solo']);
assert.deepEqual(single.rows, ['ACGTACGTACGT'], 'the residues are kept verbatim');
assert.match(
  panelCore.sequenceText(single, 10),
  /^>solo\nACGTACGTAC\nGT$/,
  'the printed sequence is wrapped at the requested width',
);
assert.equal(panelCore.sequenceText(single), '>solo\nACGTACGTACGT', 'the default width keeps a short sequence on one line');
assert.throws(() => panelCore.parseAlignmentFile(new TextEncoder().encode('')), /contains no sequences/);

// Lowercase DNA is normalized before aligning: the aligner's symbol table only
// knows uppercase IUPAC, so passing raw case would treat it as an unknown
// alphabet and produce an arbitrary alignment.
const lower = panelCore.parseAlignmentFile(new TextEncoder().encode('>a\nacgtacgt\n>b\nacgttcgt\n'));
assert.equal(lower.protein, false);
assert.deepEqual(lower.rows, ['ACGTACGT', 'ACGTTCGT'], 'lowercase DNA is uppercased');

// A protein FASTA is NOT aligned: the aligner and the logo are nucleotide-only.
// The old path aligned amino acids as if they were DNA ambiguity codes, and the
// logo dropped every non-IUPAC letter (counting those columns as gaps).
const protein = panelCore.parseAlignmentFile(new TextEncoder().encode('>p1\nMKTAYIAK\n>p2\nMKTGYIAK\n'));
assert.equal(protein.protein, true, 'a non-nucleotide alphabet is reported as protein');
assert.equal(protein.single, false);
assert.deepEqual(protein.rows, ['MKTAYIAK', 'MKTGYIAK'], 'the residues are kept verbatim, unaligned');
assert.equal(panelCore.isNucleotideRow('ACGTURYSWKMBDHVN-.'), true, 'every IUPAC letter and a gap is nucleotide');
assert.equal(panelCore.isNucleotideRow('MKTAYIAK'), false, 'an amino-acid-only string is not nucleotide');

// A pre-aligned FASTA (dashes) is normalized, never re-aligned.
const prealigned = panelCore.parseAlignmentFile(new TextEncoder().encode('>a\nACGT-ACGT\n>b\nACGT-ACGT\n'));
assert.deepEqual(prealigned.rows, ['ACGT-ACGT', 'ACGT-ACGT']);
assert.equal(prealigned.protein, false);

// An all-gap column has no base to draw: it reports R_i = 0 (the old code
// reported 2 bits while drawing nothing).
const logoModule = await import('../logo.mjs');
const gapColumn = logoModule.columnComposition(['A-', '--', 'A-'])[1];
assert.equal(gapColumn.residues, 0);
assert.equal(gapColumn.bits, 0, 'an all-gap column carries no information');
assert.throws(() => panelCore.parseAlignmentFile(new TextEncoder().encode('ACGT\n')), /must start with a ">" header/);

// ── 4. the literature panel's data path ─────────────────────────────────────

// readWorkspaceText: ok / missing / error are three distinct answers — an
// absent papers.json is an EMPTY LIBRARY, a broken one is an ERROR, and the
// panel must not show "0 papers" for either of the latter two.
const library = {
  papers: [
    {
      id: 'pmid:12345',
      title: 'KRAS G12D inhibition in pancreatic models',
      authors: 'Smith J, Doe A, Roe B',
      journal: 'Nature',
      year: '2024',
      pmid: '12345',
      tags: ['kras', 'inhibitor'],
      note: 'Read the in vivo arm.',
      added_at: '2026-09-01',
    },
    {
      id: 'title:CRISPR screening review:2023',
      title: 'CRISPR screening review',
      authors: 'Lee K',
      year: '2023',
      url: 'https://example.org/review',
      tags: ['crispr'],
      added_at: '2026-09-05',
    },
    { id: 'title:No metadata', title: 'No metadata' },
  ],
};
const remoteStub = (answer) => ({
  workspaceFiles: {
    async read() { return answer; },
  },
});
const readCalls = [];
const LIBRARY_LOCATION = { path: '/work/papers.json' };
const rangeAwareStub = {
  workspaceFiles: {
    async read(sessionId, location, range) {
      readCalls.push({ sessionId, location, range });
      return { ok: true, value: { text: JSON.stringify(library) } };
    },
  },
};
const okRead = await panelCore.readWorkspaceText(rangeAwareStub, 's1', LIBRARY_LOCATION);
assert.equal(okRead.kind, 'text');
assert.equal(typeof readCalls[0].sessionId, 'string', 'the SessionId lookup is a string');
assert.deepEqual(readCalls[0].location, LIBRARY_LOCATION, 'read receives the WorkspaceLocation object as its second argument');
assert.ok(readCalls[0].range !== null && typeof readCalls[0].range === 'object', 'the range argument is an object (the host destructures it)');
assert.equal(
  (await panelCore.readWorkspaceText(remoteStub({ ok: true, value: { text: '{"papers":[]}', eof: false, lines: 5000 } }), 's1', LIBRARY_LOCATION)).kind,
  'error',
  'a page that stops before EOF is an error, not a truncated library',
);
const missingRead = await panelCore.readWorkspaceText(
  remoteStub({ ok: false, error: { code: 'workspace-file/not-found', message: '"papers.json" does not exist' } }),
  's1',
  LIBRARY_LOCATION,
);
assert.equal(missingRead.kind, 'missing');
const failedRead = await panelCore.readWorkspaceText(
  remoteStub({ ok: false, error: { code: 'workspace-file/too-large', message: 'too big' } }),
  's1',
  LIBRARY_LOCATION,
);
assert.equal(failedRead.kind, 'error');
assert.match(failedRead.message, /too big/);
const threwRead = await panelCore.readWorkspaceText({
  workspaceFiles: { async read() { throw new Error('socket closed'); } },
}, 's1', LIBRARY_LOCATION);
assert.equal(threwRead.kind, 'error');
assert.match(threwRead.message, /socket closed/);

const parsedLibrary = panelCore.parseLibrary(JSON.stringify(library));
assert.equal(parsedLibrary.papers.length, 3);
// The same document the tool would load (papers.mjs contract: {papers: [...]}).
const nodeLibrary = JSON.parse(JSON.stringify(library));
assert.deepEqual(parsedLibrary.papers.map((paper) => paper.id), nodeLibrary.papers.map((paper) => paper.id));
assert.throws(() => panelCore.parseLibrary('{'), /not valid JSON/);
assert.throws(() => panelCore.parseLibrary('{"items":[]}'), /must be an object with a "papers" array/);
assert.deepEqual(panelCore.parseLibrary('{"papers":[null,1,{"title":"x"}]}').papers, [{ title: 'x' }]);

const tags = panelCore.libraryTags(parsedLibrary.papers);
assert.deepEqual(tags.map((entry) => entry.tag), ['crispr', 'inhibitor', 'kras'], 'tags sort by count then name');
assert.deepEqual(tags.map((entry) => entry.count), [1, 1, 1]);

// Filtering: newest added_at first; query matches every text field.
assert.deepEqual(
  panelCore.filterPapers(parsedLibrary.papers).map((paper) => paper.title),
  ['CRISPR screening review', 'KRAS G12D inhibition in pancreatic models', 'No metadata'],
  'default order is newest-added first',
);
assert.deepEqual(panelCore.filterPapers(parsedLibrary.papers, { tag: 'kras' }).map((paper) => paper.pmid), ['12345']);
assert.deepEqual(panelCore.filterPapers(parsedLibrary.papers, { query: 'doe' }).map((paper) => paper.pmid), ['12345'], 'query matches authors');
assert.deepEqual(panelCore.filterPapers(parsedLibrary.papers, { query: 'example.org' }).map((paper) => paper.title), ['CRISPR screening review']);
assert.deepEqual(panelCore.filterPapers(parsedLibrary.papers, { query: 'KRAS', tag: 'crispr' }), [], 'tag and query compose as AND');
assert.equal(panelCore.filterPapers(parsedLibrary.papers, { query: '   ' }).length, 3, 'a blank query keeps everything');

// Detail fields: fixed order, empty values skipped.
assert.deepEqual(
  panelCore.paperFields(parsedLibrary.papers[0]),
  [
    { key: 'authors', label: 'Authors', value: 'Smith J, Doe A, Roe B' },
    { key: 'journal', label: 'Journal', value: 'Nature' },
    { key: 'year', label: 'Year', value: '2024' },
    { key: 'pmid', label: 'PMID', value: '12345' },
    { key: 'added_at', label: 'Added', value: '2026-09-01' },
  ],
);
assert.deepEqual(panelCore.paperFields(parsedLibrary.papers[2]), [], 'a bare paper has no detail rows');
assert.equal(panelCore.paperSummary(parsedLibrary.papers[0]), 'Smith J et al. · Nature · 2024');
assert.equal(panelCore.paperSummary(parsedLibrary.papers[1]), 'Lee K · 2023');
assert.equal(panelCore.paperSummary(parsedLibrary.papers[2]), '');
// Links: an explicit url wins, else the PubMed page for the PMID, else none.
assert.equal(panelCore.paperLink(parsedLibrary.papers[0]), 'https://pubmed.ncbi.nlm.nih.gov/12345/');
assert.equal(panelCore.paperLink(parsedLibrary.papers[1]), 'https://example.org/review');
assert.equal(panelCore.paperLink(parsedLibrary.papers[2]), undefined);
// The link reaches an <a href>, and paper.url comes from tool arguments and web
// results — neither is a trusted scheme, so only http(s) may survive.
assert.equal(panelCore.paperLink({ url: 'javascript:alert(1)' }), undefined, 'a javascript: URL never becomes a link');
assert.equal(panelCore.paperLink({ url: 'file:///etc/passwd' }), undefined);
assert.equal(panelCore.paperLink({ url: 'https://example.org/x', pmid: '12ab' }), 'https://example.org/x');
assert.equal(panelCore.paperLink({ pmid: '12ab' }), undefined, 'a non-numeric PMID derives no link');
assert.equal(panelCore.LIBRARY_FILE, 'papers.json');
// The panel's file path matches the tool's default (papers.mjs DEFAULT_LIBRARY_FILE).
const { DEFAULT_LIBRARY_FILE } = await import('../papers.mjs');
assert.equal(panelCore.LIBRARY_FILE, DEFAULT_LIBRARY_FILE);

// ── 4. the workspace location (DSH 0.4 session hooks) ───────────────────────
//
// 0.4's tab bodies call `useProjection('workingDirectoryHost')`, then
// `useProjection('workingDirectory')`, then `useSession(s => s.cwd)`. A
// non-local host supplies both the hostId and the absolute cwd; every
// workspaceFiles call now takes that `{ path, hostId? }` WorkspaceLocation.

assert.deepEqual(
  panelCore.resolveSessionWorkspace('/projected', undefined, '/from-cwd'),
  { path: '/projected' },
  'the workingDirectory projection wins over the Session summary cwd',
);
assert.deepEqual(
  panelCore.resolveSessionWorkspace('/projected', { id: 'exec-7', cwd: '/remote' }, '/from-cwd'),
  { hostId: 'exec-7', path: '/remote' },
  'workingDirectoryHost wins and carries both hostId and absolute cwd',
);
assert.deepEqual(
  panelCore.resolveSessionWorkspace(undefined, undefined, '/from-cwd'),
  { path: '/from-cwd' },
  'the Session summary cwd is the final local fallback',
);
assert.deepEqual(
  panelCore.resolveSessionWorkspace('/projected', { id: '', cwd: '/remote' }, '/from-cwd'),
  { path: '/projected' },
  'an incomplete host projection is ignored',
);
assert.equal(panelCore.resolveSessionWorkspace('', undefined, ''), undefined, 'empty values are not a workspace');
assert.equal(panelCore.resolveSessionWorkspace(undefined, undefined, undefined), undefined, 'no source means no workspace');
assert.deepEqual(panelCore.workspaceLocationOf('/work/a', 'exec-7'), { hostId: 'exec-7', path: '/work/a' });
assert.deepEqual(panelCore.workspaceLocationOf('/work/a', undefined), { path: '/work/a' });

console.log('client bundle format checks passed');
console.log('panel data path checks passed');
