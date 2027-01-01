/**
 * dsh-molbio-tools/test/panel-render.mjs
 *
 * Drive the REAL panel components through their state machine in Node.
 *
 * `test/client.mjs` proves the bundle's format and the data path, but it never
 * executes `MolbioPanel`/`PapersPanel` — so a hook-order mistake, a wrong prop,
 * or a branch that throws would only surface in the browser. There is no React
 * installed with the harness (React is seeded into the page by the shell) and
 * no DOM, so this file supplies the minimum a component needs:
 *
 *   - a tiny hook harness (`createElement`, `useState`, `useEffect`, `useMemo`,
 *     `useRef`) with React's actual semantics for the parts these components
 *     use: state persists across renders, effects run after a render and see
 *     that render's values, a setter schedules a re-render, `useMemo` is keyed;
 *   - stub services: the slot framework's `sessionId`/`useProjection`/`useSession`/`remote`;
 *   - a DOM stub for the SVG effect (`document.createElement` returning a node
 *     with `replaceChildren`/`append`, and `DOMParser` parsing the real markup
 *     my renderer produced).
 *
 * It then asserts what a user would see: the file list, the plasmid metadata
 * and feature table, the logo, the PDB 3D canvas, the paper list/detail,
 * the search + tag filter narrowing the list, the empty-library hint, and the
 * error state — plus that each panel's effects are disposed on unmount.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSlotsStub } from './slots-stub.mjs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const panelCore = await import('../build/panel-core.mjs');
const { parseGenBank } = await import('../genbank.mjs');
const { DEFAULT_LIBRARY_FILE } = await import('../papers.mjs');

// ── the hook harness ────────────────────────────────────────────────────────

/** One mounted component instance; hook slots live on it, so state persists. */
function mount(Component) {
  const slots = [];
  let index = 0;
  const pendingEffects = [];
  const cleanups = [];
  let props = {};
  let tree = null;

  const api = {
    createElement: (type, config, ...children) => {
      const flat = [];
      for (const child of children.flat(Infinity)) if (child !== null && child !== undefined && child !== false) flat.push(child);
      return { type, props: { ...(config ?? {}), children: flat.length === 1 ? flat[0] : flat } };
    },
  };
  const readSlot = (initial) => {
    const slot = index++;
    if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
    return slot;
  };
  api.useState = (initial) => {
    const slot = readSlot(initial);
    return [slots[slot], (next) => {
      slots[slot] = typeof next === 'function' ? next(slots[slot]) : next;
      api.schedule();
    }];
  };
  api.useEffect = (callback, deps) => {
    const slot = index++;
    const previous = slots[slot];
    const changed = previous === undefined || deps === undefined
      || deps.length !== previous.deps.length
      || deps.some((value, position) => !Object.is(value, previous.deps[position]));
    if (!changed) return;
    slots[slot] = { deps };
    pendingEffects.push(callback);
  };
  api.useMemo = (factory, deps) => {
    const slot = index++;
    const previous = slots[slot];
    const changed = previous === undefined || deps === undefined
      || deps.length !== previous.deps.length
      || deps.some((value, position) => !Object.is(value, previous.deps[position]));
    if (changed) slots[slot] = { deps, value: factory() };
    return slots[slot].value;
  };
  api.useRef = (initial) => {
    const slot = readSlot({ current: initial });
    return slots[slot];
  };

  let scheduled = false;
  api.schedule = () => {
    scheduled = true;
  };

  /** Run one render pass plus the effects it produced. */
  const render = async () => {
    index = 0;
    pendingEffects.length = 0;
    tree = Component({ ...props });
    // React attaches refs during the commit phase; { current: null } until then.
    attachRefs(tree);
    // Effects are scheduled after the render, like React's commit phase.
    for (const effect of pendingEffects.splice(0)) {
      const cleanup = effect();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    }
    // Let the stubbed async reads settle, then re-render when state changed.
    scheduled = false;
    await flush();
    if (scheduled) await render();
  };
  api.render = render;
  api.setProps = (next) => {
    props = next;
  };
  api.unmount = () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    pendingEffects.length = 0;
  };
  // `tree` is exposed through a getter so a caller always reads the latest pass.
  Object.defineProperty(api, 'tree', { get: () => tree });
  return api;
}

/** Drain microtasks: the panels' remote calls are promises. */
async function flush(rounds = 8) {
  for (let round = 0; round < rounds; round++) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
}

/** Walk a rendered tree and point every element's `ref` at a stub node. */
function attachRefs(node) {
  if (Array.isArray(node)) {
    for (const child of node) attachRefs(child);
    return;
  }
  if (node === null || typeof node !== 'object' || node.props === undefined) return;
  if (node.props.ref !== undefined && node.props.ref !== null) {
    // React keeps the same host node across re-renders; preserving the stub
    // lets a test count paints on one canvas rather than one per pass.
    if (node.props.ref.current === undefined || node.props.ref.current === null
      || (node.type === 'canvas' && typeof node.props.ref.current.getContext !== 'function')) {
      node.props.ref.current = node.type === 'canvas' ? fakeCanvas(node.props) : fakeNode();
    }
  }
  attachRefs(node.props.children);
}

// ── DOM / DOMParser stubs for the SVG effect ────────────────────────────────

function fakeNode() {
  return {
    children: [],
    replaceChildren() {
      this.children = [];
    },
    append(child) {
      this.children.push(child);
    },
  };
}

/** A canvas whose 2D context records the ImageData the panel paints. */
function fakeCanvas(props) {
  const node = fakeNode();
  node.width = props?.width ?? 640;
  node.height = props?.height ?? 480;
  node.puts = 0;
  node.image = null;
  node.getContext = (kind) => {
    assert.equal(kind, '2d', 'the structure preview uses a 2D canvas');
    return {
      createImageData(width, height) {
        return { width, height, data: new Uint8ClampedArray(width * height * 4) };
      },
      putImageData(imageData) {
        node.puts += 1;
        node.image = imageData;
      },
    };
  };
  return node;
}
globalThis.document = {
  createElement: () => fakeNode(),
  importNode: (node) => node,
};

/**
 * Node has no DOMParser either. The panel only asks two things of it — did
 * parsing fail, and what is the root element — so the stub answers exactly
 * that, while parsing for real what it can: the markup must never contain a
 * `<parsererror>` (the panel treats that as a failure and shows an error).
 */
globalThis.DOMParser = class {
  parseFromString(markup, type) {
    assert.equal(type, 'image/svg+xml', 'the panel parses SVG');
    const broken = /<parsererror/.test(markup);
    return {
      querySelector: (selector) => (selector === 'parsererror' && broken ? { tagName: 'parsererror' } : null),
      documentElement: {
        tagName: markup.startsWith('<svg') ? 'svg' : 'unknown',
        attributes: {
          viewBox: /viewBox="([^"]+)"/.exec(markup)?.[1] ?? null,
          width: /<svg[^>]*?\bwidth="([^"]+)"/.exec(markup)?.[1] ?? null,
          height: /<svg[^>]*?\bheight="([^"]+)"/.exec(markup)?.[1] ?? null,
        },
        // Recorded, not ignored: the panel scales the appended SVG by setting
        // its width/height, and a stub that swallows setAttribute() would hide
        // a broken zoom the way a no-op logger hides a bug.
        setAttribute(name, value) {
          this.attributes[name] = String(value);
        },
        getAttribute(name) {
          return this.attributes[name] ?? null;
        },
      },
    };
  }
};

// ── tree helpers: find rendered text / elements like a user would ───────────

/** Collect every string in a rendered tree. */
function texts(node, out = []) {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) texts(child, out);
    return out;
  }
  if (node !== null && typeof node === 'object' && node.props !== undefined) {
    // A link carries its destination in an attribute, so a text-only walk
    // would silently miss exactly the thing worth asserting.
    if (node.type === 'a' && typeof node.props.href === 'string') out.push(node.props.href);
    texts(node.props.children, out);
  }
  return out;
}

/** Every element of one tag in the tree. */
function elements(node, tag, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) elements(child, tag, out);
    return out;
  }
  if (node !== null && typeof node === 'object' && node.props !== undefined) {
    if (node.type === tag) out.push(node);
    elements(node.props.children, tag, out);
  }
  return out;
}

const markup = (tree) => texts(tree).join('\n');

// ── fixtures ────────────────────────────────────────────────────────────────

const CWD = 'D:\\work';
const SESSION = 'session-1';
const PAPERS_PATH = `${CWD}/${DEFAULT_LIBRARY_FILE}`;
const sessionHooks = {
  useProjection: (key) => (key === 'workingDirectory' ? CWD : undefined),
  useSession: (selector) => selector({ cwd: CWD }),
};

const pdbText = [
  'HEADER    TEST PROTEIN',
  'TITLE     TINY THREE-CA PEPTIDE',
  'ATOM      2  CA  GLY A   1       0.000   0.000   0.000  1.00 20.00           C',
  'ATOM      5  CA  ALA A   2       3.800   0.000   0.000  1.00 20.00           C',
  'ATOM      6  CA  SER A   3       1.900   3.300   0.000  1.00 20.00           C',
  'END',
].join('\n');

const puc118Bytes = new Uint8Array(await readFile(new URL('./fixtures/pUC118.dna', import.meta.url)));

/**
 * The Remote's first argument is the SessionId `lookup`, a STRING; the second
 * is a WorkspaceLocation with an ABSOLUTE path and an optional hostId (DSH
 * 0.4). The stub enforces the wire shape so the tests cannot drift back to the
 * old `(sessionId, relativePath)` form.
 */
function assertSessionId(value) {
  assert.equal(typeof value, 'string', 'the workspaceFiles first argument is the SessionId lookup (a string), not a scope object');
}
function assertLocation(location) {
  assert.ok(location !== null && typeof location === 'object', 'the workspaceFiles second argument is a WorkspaceLocation object');
  const absolute = typeof location.path === 'string' && (location.path.startsWith('/') || location.path.startsWith('\\\\') || /^[A-Za-z]:[/\\]/.test(location.path));
  assert.ok(absolute, `the workspaceFiles location path is absolute (got ${JSON.stringify(location.path)})`);
  if (location.hostId !== undefined) assert.equal(typeof location.hostId, 'string', 'hostId is a string when present');
}

/**
 * A workspace Remote stub over a virtual file tree, in the shape every
 * supported release (0.2.1-rc.2 and later) exposes: `readBytes` with native
 * bytes, `read` for text, `list` for directories, and no `readAll`.
 */
function remote(tree) {
  return {
    workspaceFiles: {
      async list(sessionId, location) {
        assertSessionId(sessionId);
        assertLocation(location);
        const entries = tree[location.path];
        if (entries === undefined) return { ok: true, value: { path: location.path, entries: [], truncated: false } };
        return { ok: true, value: { path: location.path, entries, truncated: false } };
      },
      // 0.4.1-alpha.1: the browser Remote returns binary data as a Blob (the
      // Host still answers Uint8Array; the transport converts it client-side).
      async readBytes(sessionId, location, options) {
        assertSessionId(sessionId);
        assertLocation(location);
        assert.ok(options !== null && typeof options === 'object', 'readBytes receives an options object');
        assert.equal(options.range, undefined, 'the panel requests the complete file under the host maxFileBytes cap');
        const value = tree[location.path];
        if (value === undefined) return { ok: false, error: { code: 'workspace-file/not-found', message: `${location.path} does not exist` } };
        const raw = typeof value === 'string' ? Buffer.from(value, 'utf8') : value;
        return { ok: true, value: { data: new Blob([new Uint8Array(raw)]) } };
      },
      async read(sessionId, location, range) {
        assertSessionId(sessionId);
        assertLocation(location);
        assert.ok(range !== null && typeof range === 'object', 'read receives a range object; the host destructures it, so undefined throws');
        const value = tree[location.path];
        if (value === undefined) return { ok: false, error: { code: 'workspace-file/not-found', message: `"${location.path}" does not exist` } };
        if (typeof value !== 'string') return { ok: false, error: { code: 'workspace-file/not-text', message: `${location.path} is not text` } };
        return { ok: true, value: { text: value } };
      },
    },
  };
}

// ── the panels, exactly as the bundle registers them ────────────────────────
//
// The seats are declared up front here (test/slots-stub.mjs): this file is
// about what the components DO, while test/client.mjs owns the claim-order
// contract (including "apply() must not need a declared seat").

const registrations = [];
const module = await (async () => {
  // The components import React, which the harness does not install (React is
  // seeded into the page by the shell). A copy of the entry is made with that
  // ONE import redirected to a shim, and its relative `panel-core` import made
  // absolute; the components under test are still the real ones. Both files
  // live in a unique TEMP directory and are removed in finally — build/ is a
  // published directory, and fixed filenames there were shared between
  // concurrent test runs (each could delete the other's shim).
  const tempDir = await mkdtemp(join(tmpdir(), 'molbio-panel-render-'));
  try {
    const buildDir = fileURLToPath(new URL('../build', import.meta.url));
    const entryPath = join(buildDir, 'client-entry.mjs');
    const shimPath = join(tempDir, 'react-shim.mjs');
    const entryShimPath = join(tempDir, 'client-entry.mjs');
    await writeFile(shimPath, [
      '// Generated by test/panel-render.mjs — a React surface backed by the test hooks.',
      'const hooks = () => globalThis.__molbioTestHooks;',
      'export const createElement = (...args) => hooks().createElement(...args);',
      'export const useEffect = (...args) => hooks().useEffect(...args);',
      'export const useMemo = (...args) => hooks().useMemo(...args);',
      'export const useRef = (...args) => hooks().useRef(...args);',
      'export const useState = (...args) => hooks().useState(...args);',
      '',
    ].join('\n'), 'utf8');
    const source = await readFile(entryPath, 'utf8');
    await writeFile(entryShimPath, source
      .replace("from 'react'", `from '${pathToFileURL(shimPath).href}'`)
      .replace("from './panel-core.mjs'", `from '${pathToFileURL(join(buildDir, 'panel-core.mjs')).href}'`), 'utf8');
    return await import(pathToFileURL(entryShimPath).href);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
})();

const slots = createSlotsStub(['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title', 'tool.call.toolview', 'plugins.detail.section']);
const ctx = {
  remote: remote({}),
  effect(factory) {
    return factory();
  },
  // `apply` gates the key section on the credentials Remote namespace; this
  // file supplies every dependency it asks for, like the default composition.
  inject(_deps, callback) {
    return { dispose() {}, value: callback(ctx) };
  },
  sidebarRightTabs: { register: (definition) => registrations.push(definition) },
  slots,
};
module.apply(ctx);

const bodyFor = (key) => slots.registrations.find(
  (entry) => entry.registration.name === 'sidebar.right.pane.tab' && entry.registration.key === key,
).component;
const MolbioPanel = bodyFor('dsh-molbio-tools');
const PapersPanel = bodyFor('dsh-molbio-tools/papers');

// ── Molbio panel: file list → plasmid record → logo ─────────────────────────

{
  const files = remote({
    [CWD]: [
      { name: 'notes.md', type: 'file' },
      { name: 'pUC118.dna', type: 'file' },
      { name: 'reads.fasta', type: 'file' },
      { name: 'single.fasta', type: 'file' },
      { name: 'prot.fasta', type: 'file' },
      { name: 'tiny.pdb', type: 'file' },
      { name: 'subdir', type: 'directory' },
    ],
    [`${CWD}/pUC118.dna`]: puc118Bytes,
    [`${CWD}/reads.fasta`]: '>a\nACGTACGT\n>b\nACGTTCGT\n',
    [`${CWD}/single.fasta`]: '>solo\nACGTACGTACGTACGT\n',
    [`${CWD}/prot.fasta`]: '>p1\nMKTAYIAK\n>p2\nMKTGYIAK\n',
    [`${CWD}/tiny.pdb`]: pdbText,
    [`${CWD}/subdir`]: [{ name: 'nested.fasta', type: 'file' }],
    [`${CWD}/subdir/nested.fasta`]: '>deep\nACGTACGT\n',
  });
  globalThis.__molbioTestHooks = mount(MolbioPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: files, ...sessionHooks });
  await harness.render();

  let rendered = markup(harness.tree ?? null);
  // The list shows openable files and directories, not unrelated file types.
  assert.ok(rendered.includes('pUC118.dna'), 'a .dna file is listed');
  assert.ok(rendered.includes('reads.fasta'), 'a .fasta file is listed');
  assert.ok(rendered.includes('tiny.pdb'), 'a .pdb structure is listed');
  assert.ok(rendered.includes('subdir/'), 'directories are listed and marked');
  assert.ok(!rendered.includes('notes.md'), 'unopenable files are not offered');
  assert.ok(rendered.includes('Pick a file to draw it here.'), 'the empty state invites a selection');

  // Click the plasmid entry: the panel must load, parse and render the map.
  const rows = elements(harness.tree, 'div').filter((node) => node.props?.title?.startsWith('pUC118.dna'));
  assert.equal(rows.length, 1, 'the plasmid row is clickable');
  rows[0].props.onClick();
  await harness.render();

  rendered = markup(harness.tree);
  assert.ok(rendered.includes('pUC118'), 'the record name is shown');
  assert.ok(rendered.includes('3162 bp'), 'the length is shown');
  assert.ok(rendered.includes('circular'), 'the topology is shown');
  assert.ok(rendered.includes('AmpR'), 'the feature table lists features');
  assert.ok(rendered.includes('2102'), 'feature coordinates come from the parser');
  assert.ok(rendered.includes('−'), 'a reverse-strand feature shows the minus strand');
  // The SVG host received the renderer's output (real markup, parsed).
  const host = elements(harness.tree, 'div').find((node) => node.props?.ref !== undefined);
  assert.ok(host !== undefined, 'the SVG host is mounted');
  assert.equal(host.props.ref.current.children.length, 1, 'one SVG was appended');
  const svg = host.props.ref.current.children[0];
  assert.equal(svg.tagName, 'svg', 'the appended node is an SVG element');
  assert.ok(svg.getAttribute('viewBox') !== null, 'the SVG carries the renderer viewBox');

  // Click the alignment entry: the panel draws a logo instead.
  const fastaRow = elements(harness.tree, 'div').filter((node) => node.props?.title?.startsWith('reads.fasta'));
  fastaRow[0].props.onClick();
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('2 sequences'), 'the logo header reports the sequence count');
  assert.ok(rendered.includes('8 aligned columns'), 'the logo header reports the columns');

  // The logo is appended at its NATURAL width in a scrolling pane, and the
  // zoom controls scale it. Fitting it to the pane is what made a long
  // alignment unreadable; a stub that swallows setAttribute would hide it.
  const logoHost = elements(harness.tree, 'div')
    .find((node) => node.props?.ref !== undefined && node.props?.style?.lineHeight === 0);
  assert.ok(logoHost !== undefined, 'the alignment SVG has its own host');
  const logoNode = logoHost.props.ref.current.children[0];
  assert.ok(logoNode !== undefined, 'the logo was appended');
  const baseWidth = Number(logoNode.getAttribute('width'));
  assert.ok(baseWidth > 0, 'the logo carries its natural width');
  const zoomIn = elements(harness.tree, 'button').find((node) => node.props?.title === 'Zoom in');
  assert.ok(zoomIn !== undefined, 'the zoom-in control exists');
  zoomIn.props.onClick();
  await harness.render();
  assert.ok(Number(logoNode.getAttribute('width')) > baseWidth, 'zooming in widens the logo');
  assert.ok(markup(harness.tree).includes('125%'), 'the zoom level is reported');

  // A single-sequence FASTA is printed, not aligned and not drawn as a logo.
  const singleRow = elements(harness.tree, 'div').filter((node) => node.props?.title?.startsWith('single.fasta'));
  assert.equal(singleRow.length, 1, 'the single-sequence file is listed');
  singleRow[0].props.onClick();
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('1 sequence'), 'one sequence is reported as such');
  assert.ok(rendered.includes('16 residues'), 'with its residue count');
  assert.ok(rendered.includes('>solo'), 'the FASTA header travels with the sequence');
  assert.ok(rendered.includes('ACGTACGT'), 'the residues are printed');
  assert.ok(!rendered.includes('125%'), 'text gets no zoom controls');

  // A protein FASTA is reported, not silently aligned as DNA. The old path
  // dropped amino acids the logo's alphabet did not know and drew the gaps.
  const protRow = elements(harness.tree, 'div').filter((node) => node.props?.title?.startsWith('prot.fasta'));
  assert.equal(protRow.length, 1, 'the protein FASTA is listed');
  protRow[0].props.onClick();
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('not nucleotide'), 'the panel says the file is not nucleotide');
  assert.ok(rendered.includes('NOT aligned'), 'and that it was not aligned');
  assert.ok(rendered.includes('>p1'), 'the sequences are printed instead');
  assert.ok(rendered.includes('MKTAYIAK'), 'with their residues');
  assert.ok(!rendered.includes('125%'), 'and no zoom controls');

  // Click the PDB entry: the panel paints a realistic 3D frame into a canvas,
  // not a logo or a 2D projection.
  const pdbRow = elements(harness.tree, 'div').filter((node) => node.props?.title?.startsWith('tiny.pdb'));
  assert.equal(pdbRow.length, 1, 'the PDB row is clickable');
  pdbRow[0].props.onClick();
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('TINY THREE-CA PEPTIDE'), 'the PDB title is shown');
  assert.ok(rendered.includes('PDB'), 'the format is shown');
  assert.ok(rendered.includes('3 atoms'), 'the atom count is shown');
  assert.ok(rendered.includes('1 chain(s)'), 'the chain count is shown');
  assert.ok(rendered.includes('Ball & stick'), 'the representation control is shown');
  assert.ok(rendered.includes('Drag to rotate'), 'the interaction hint is shown');
  const canvas = elements(harness.tree, 'canvas')[0];
  assert.ok(canvas !== undefined, 'a canvas hosts the 3D frame');
  assert.ok(canvas.props.ref.current.puts > 0, 'the renderer painted the canvas');
  assert.ok(canvas.props.ref.current.image.data.some((value) => value !== 0), 'the frame has pixels');

  // Dragging rotates: the renderer is asked for a new frame, and the pointer-up
  // pass returns to full quality without leaving the drag latched.
  const before = canvas.props.ref.current.puts;
  canvas.props.onPointerDown({ clientX: 10, clientY: 10, pointerId: 1, currentTarget: { setPointerCapture() {} } });
  canvas.props.onPointerMove({ clientX: 60, clientY: 30, pointerId: 1 });
  await harness.render();
  canvas.props.onPointerUp({ pointerId: 1 });
  await harness.render();
  assert.ok(canvas.props.ref.current.puts > before, 'dragging repaints the canvas');

  // Directory navigation: enter the subfolder, list its file, go back up.
  const folderRow = elements(harness.tree, 'div').filter((node) => node.props?.title?.startsWith('subdir (folder)'));
  assert.equal(folderRow.length, 1, 'the folder row is clickable');
  folderRow[0].props.onClick();
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('nested.fasta'), 'entering a folder lists its openable files');
  assert.ok(!rendered.includes('pUC118.dna'), 'root files are not shown inside a subfolder');
  const up = elements(harness.tree, 'button').find((node) => node.props?.title === 'Up one folder');
  assert.ok(up !== undefined, 'a subfolder offers an Up control');
  up.props.onClick();
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('pUC118.dna'), 'Up returns to the workspace root');

  // The current-folder filter narrows files and folders without changing directory.
  const filterInput = elements(harness.tree, 'input').find((node) => node.props?.['aria-label'] === 'Filter files and folders');
  assert.ok(filterInput !== undefined, 'the Molbio panel offers a current-folder filter');
  filterInput.props.onChange({ target: { value: 'reads' } });
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('reads.fasta'), 'the matching file stays visible');
  assert.ok(!rendered.includes('pUC118.dna'), 'non-matching files are filtered out');
  assert.ok(!rendered.includes('subdir/'), 'non-matching folders are filtered out');
  const refresh = elements(harness.tree, 'button').find((node) => node.props?.title === 'Refresh listing and selected file');
  assert.ok(refresh !== undefined, 'the Molbio panel offers a Refresh control');
  refresh.props.onClick();
  await harness.render();
  assert.ok(markup(harness.tree).includes('reads.fasta'), 'refreshing keeps the current view usable');

  harness.unmount();
}

// ── Molbio panel: absent workspace root is reported, not guessed ───────────
//
// DSH 0.4 removed the relative '.' fallback in Workspace Files: every location
// must carry an absolute path. With no workingDirectoryHost, workingDirectory,
// or summary cwd, the panel must say so instead of issuing a relative call.

{
  const files = remote({});
  globalThis.__molbioTestHooks = mount(MolbioPanel);
  const harness = globalThis.__molbioTestHooks;
  const noWorkspace = { useProjection: () => undefined, useSession: (selector) => selector({}) };
  harness.setProps({ sessionId: SESSION, remote: files, ...noWorkspace });
  await harness.render();
  const rendered = markup(harness.tree ?? null);
  assert.ok(rendered.includes('No workspace directory is available for this session'), 'the panel reports that no absolute workspace location is available');
  assert.ok(rendered.includes('session workspace'), 'the header marks the workspace as unresolved');
  harness.unmount();
}

// ── Molbio panel: a non-local host sends its hostId and absolute cwd ───────

{
  const REMOTE_CWD = '/remote/work';
  const calls = [];
  const files = {
    workspaceFiles: {
      async list(sessionId, location) {
        assertSessionId(sessionId);
        assertLocation(location);
        calls.push(location);
        return { ok: true, value: { path: location.path, entries: [{ name: 'remote.fasta', type: 'file' }], truncated: false } };
      },
      async readBytes() { throw new Error('no file opened in this test'); },
    },
  };
  globalThis.__molbioTestHooks = mount(MolbioPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({
    sessionId: SESSION,
    remote: files,
    useProjection: (key) => (key === 'workingDirectoryHost' ? { id: 'exec-7', cwd: REMOTE_CWD } : key === 'workingDirectory' ? '/ignored' : undefined),
    useSession: (selector) => selector({ cwd: '/ignored-session' }),
  });
  await harness.render();
  assert.deepEqual(calls, [{ hostId: 'exec-7', path: REMOTE_CWD }], 'workingDirectoryHost wins and contributes hostId');
  assert.ok(markup(harness.tree ?? null).includes('remote.fasta'), 'the remote directory listing is rendered');
  harness.unmount();
}

// ── Molbio panel: a record the renderer refuses is reported, not blank ──────

{
  // renderPlasmidMap caps a map at 200 features and THROWS above that. Thrown
  // out of the panel's effect it left an empty pane with no explanation, so the
  // effect turns it into the pane's error state — the message the renderer
  // already writes is what the user must be able to read.
  const manyFeatures = Array.from({ length: 201 }, (_, index) => [
    `     misc_feature    ${index + 1}..${index + 1}`,
    `                     /label="f${index + 1}"`,
  ].join('\n')).join('\n');
  const genbankMany = [
    'LOCUS       pMANY                 400 bp    DNA     circular',
    'FEATURES             Location/Qualifiers',
    manyFeatures,
    'ORIGIN',
    `        1 ${'acgt'.repeat(100)}`,
    '//',
  ].join('\n');

  const files = remote({
    [CWD]: [{ name: 'pMANY.gb', type: 'file' }],
    [`${CWD}/pMANY.gb`]: genbankMany,
  });
  globalThis.__molbioTestHooks = mount(MolbioPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: files, ...sessionHooks });
  await harness.render();
  elements(harness.tree, 'div').find((node) => node.props?.title?.startsWith('pMANY.gb')).props.onClick();
  await harness.render();
  // The effect catches the renderer's refusal and sets the error state, which is
  // a second pass.
  await harness.render();
  const rendered = markup(harness.tree);
  assert.ok(rendered.includes('too many features'), 'the renderer\'s refusal reaches the pane');
  assert.ok(rendered.includes('limit 200'), 'with the limit it refused at');
  harness.unmount();
}

// ── Molbio panel: read failure is shown, not swallowed ─────────────────────

{
  const failing = {
    workspaceFiles: {
      async list() {
        return { ok: true, value: { path: CWD, entries: [{ name: 'broken.dna', type: 'file' }], truncated: false } };
      },
      async readBytes() {
        return { ok: false, error: { code: 'workspace-file/too-large', message: 'exceeds the 33554432 byte full-file cap' } };
      },
    },
  };
  globalThis.__molbioTestHooks = mount(MolbioPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: failing, ...sessionHooks });
  await harness.render();
  elements(harness.tree, 'div').find((node) => node.props?.title?.startsWith('broken.dna')).props.onClick();
  await harness.render();
  const rendered = markup(harness.tree);
  assert.ok(rendered.includes('too-large') || rendered.includes('exceeds'), 'the Remote failure reaches the pane');
  harness.unmount();
}

// ── Molbio panel: a workspace listing failure is shown ─────────────────────

{
  const failing = {
    workspaceFiles: {
      async list() {
        return { ok: false, error: { code: 'workspace-file/not-directory', message: '"D:\\work" is a file' } };
      },
    },
  };
  globalThis.__molbioTestHooks = mount(MolbioPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: failing, ...sessionHooks });
  await harness.render();
  assert.ok(markup(harness.tree).includes('is a file'), 'a listing failure is displayed');
  harness.unmount();
}

// ── Papers panel: list, search, tag filter, detail, empty and error states ──

const library = {
  papers: [
    {
      id: 'pmid:12345',
      title: 'KRAS G12D inhibition in pancreatic models',
      authors: 'Smith J, Doe A',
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
      tags: ['crispr'],
      added_at: '2026-09-05',
    },
  ],
};

{
  const files = remote({ [PAPERS_PATH]: JSON.stringify(library) });
  globalThis.__molbioTestHooks = mount(PapersPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: files, ...sessionHooks });
  await harness.render();

  let rendered = markup(harness.tree);
  assert.ok(rendered.includes('Papers (2)'), 'the header counts the library');
  assert.ok(rendered.includes('KRAS G12D inhibition in pancreatic models'), 'paper titles are listed');
  assert.ok(rendered.includes('Smith J et al. · Nature · 2024'), 'the summary line is shown');
  assert.ok(rendered.includes('crispr (1)'), 'tag chips carry counts');
  // The newest-added paper (CRISPR, 2026-09-05) is selected by default, so the
  // detail pane shows ITS fields — the KRAS note belongs to the other paper.
  assert.ok(rendered.includes('id: title:CRISPR screening review:2023'), 'the detail pane shows the newest paper id');
  assert.ok(!rendered.includes('Read the in vivo arm.'), 'the other paper\'s note is not shown yet');
  assert.ok(!rendered.includes('https://pubmed.ncbi.nlm.nih.gov/12345/'), 'no link for the unselected paper');

  // Search narrows the list.
  const search = elements(harness.tree, 'input')[0];
  assert.ok(search !== undefined, 'the search box is rendered');
  search.props.onChange({ target: { value: 'smith' } });
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('Papers (1 / 2)'), 'the header reports the filtered count');
  assert.ok(rendered.includes('KRAS G12D'), 'the matching paper stays');
  assert.ok(!rendered.includes('CRISPR screening review\ntitle'), 'the other paper is filtered out of the list');

  // Clearing the query and filtering by tag instead.
  elements(harness.tree, 'input')[0].props.onChange({ target: { value: '' } });
  await harness.render();
  const crisprChip = elements(harness.tree, 'span').find((node) => texts(node).join('') === 'crispr (1)');
  assert.ok(crisprChip !== undefined, 'the tag chip is clickable');
  crisprChip.props.onClick();
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('Papers (1 / 2)'), 'the tag filter narrows the list');
  assert.ok(rendered.includes('CRISPR screening review'), 'the tagged paper is selected');

  // Selecting the other paper switches the detail pane.
  const chip = elements(harness.tree, 'span').find((node) => texts(node).join('') === 'all');
  chip.props.onClick();
  await harness.render();
  const krasRow = elements(harness.tree, 'div').find((node) => node.props?.title === 'KRAS G12D inhibition in pancreatic models');
  krasRow.props.onClick();
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('https://pubmed.ncbi.nlm.nih.gov/12345/'), 'the PubMed link is derived from the PMID');
  assert.ok(rendered.includes('inhibitor'), 'the paper tags render in the detail pane');
  harness.unmount();
}

// An absent papers.json is an EMPTY library with a pointer at the tools.
{
  const files = remote({});
  globalThis.__molbioTestHooks = mount(PapersPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: files, ...sessionHooks });
  await harness.render();
  const rendered = markup(harness.tree);
  assert.ok(rendered.includes('No papers.json in this workspace'), 'the empty state names the file');
  assert.ok(rendered.includes('molbio_paper_add'), 'the empty state points at the tool that fills it');
  harness.unmount();
}

// A corrupt library is an ERROR, never an empty list.
{
  const files = remote({ [PAPERS_PATH]: '{ this is not json' });
  globalThis.__molbioTestHooks = mount(PapersPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: files, ...sessionHooks });
  await harness.render();
  const rendered = markup(harness.tree);
  assert.ok(rendered.includes('not valid JSON'), 'a corrupt library is reported as an error');
  assert.ok(!rendered.includes('No papers in the library yet'), 'a corrupt library is not shown as empty');
  harness.unmount();
}

// A large library renders a bounded first page and can reveal the rest.
{
  const many = {
    papers: Array.from({ length: 150 }, (_, index) => ({
      id: `title:Paper ${String(index + 1).padStart(3, '0')}:2024`,
      title: `Paper ${String(index + 1).padStart(3, '0')}`,
      added_at: '2024-01-01',
    })),
  };
  const files = remote({ [PAPERS_PATH]: JSON.stringify(many) });
  globalThis.__molbioTestHooks = mount(PapersPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: files, ...sessionHooks });
  await harness.render();
  let rendered = markup(harness.tree);
  assert.ok(rendered.includes('Paper 001'), 'the first page starts at the first paper');
  assert.ok(!rendered.includes('Paper 150'), 'papers past the first page are not rendered yet');
  assert.ok(rendered.includes('Show more (50 remaining)'), 'the remaining count is shown');
  const more = elements(harness.tree, 'button').find((node) => texts(node).join('').startsWith('Show more'));
  assert.ok(more !== undefined, 'the Show more button exists');
  more.props.onClick();
  await harness.render();
  rendered = markup(harness.tree);
  assert.ok(rendered.includes('Paper 150'), 'Show more reveals the next page');
  assert.ok(!rendered.includes('Show more'), 'the button disappears once every row is shown');
  harness.unmount();
}

// ── the plugin-detail key section (write-only credential form) ─────────────

{
  const claim = slots.registrations.find((entry) => entry.registration.name === 'plugins.detail.section');
  assert.ok(claim, 'the key section registered once its seat was declared');
  const store = { value: undefined, describe: [], set: [], unset: [], refuse: '' };
  ctx.remote.credentials = {
    async describe(refs) {
      store.describe.push(refs);
      return {
        ok: true,
        value: {
          NCBI_API_KEY: {
            configured: store.value !== undefined,
            writable: true,
            ...store.value === undefined ? {} : { source: 'file' },
          },
        },
      };
    },
    async set(ref, value) {
      store.set.push([ref, value]);
      if (store.refuse !== '') return { ok: false, error: { message: store.refuse } };
      store.value = value;
      return { ok: true, value: null };
    },
    async unset(ref) {
      store.unset.push(ref);
      store.value = undefined;
      return { ok: true, value: null };
    },
  };
  const subject = { kind: 'bundle', pkg: { name: 'dsh-molbio-tools' } };
  const wrapper = claim.component({ subject });
  const harness = mount(wrapper.type);
  globalThis.__molbioTestHooks = harness;
  harness.setProps({ subject, remote: ctx.remote });
  await harness.render();
  assert.deepEqual(store.describe[0], ['NCBI_API_KEY'], 'the section asks only about its own reference');
  assert.match(markup(harness.tree), /Not configured/, 'an empty store reads as not configured');
  const input = elements(harness.tree, 'input')[0];
  assert.equal(input.props.type, 'password', 'the key is typed into a password field');
  input.props.onChange({ target: { value: '  key-123  ' } });
  await harness.render();
  const save = elements(harness.tree, 'button').find((node) => texts(node).join('') === 'Save');
  await save.props.onClick();
  await flush();
  await harness.render();
  assert.deepEqual(store.set, [['NCBI_API_KEY', 'key-123']], 'Save trims and stores under NCBI_API_KEY');
  assert.ok(store.describe.length >= 2, 'the status is re-read after the write');
  assert.match(markup(harness.tree), /Configured \(source: file\)/, 'the status names the source, never the value');
  assert.equal(elements(harness.tree, 'input')[0].props.value, '', 'the draft is cleared after saving');

  const remove = elements(harness.tree, 'button').find((node) => texts(node).join('') === 'Remove');
  await remove.props.onClick();
  await flush();
  await harness.render();
  assert.deepEqual(store.unset, ['NCBI_API_KEY'], 'Remove deletes the reference');
  assert.match(markup(harness.tree), /Not configured/, 'the status follows the removal');

  // A provider refusal is shown verbatim instead of being swallowed.
  store.refuse = 'credential/rejected: the credentials file is unreadable';
  elements(harness.tree, 'input')[0].props.onChange({ target: { value: 'x' } });
  await harness.render();
  await elements(harness.tree, 'button').find((node) => texts(node).join('') === 'Save').props.onClick();
  await flush();
  await harness.render();
  assert.ok(markup(harness.tree).includes('credential/rejected: the credentials file is unreadable'), 'a refused write keeps the host message');
  harness.unmount();
}

// ── the persistent PubMed-key badge in the papers tab ──────────────────────

{
  // A key present in the store: read it once through the detail section (that
  // read publishes the shared snapshot), then open the papers tab. The badge
  // must be there without reopening Plugins, and must never show the value.
  const claim = slots.registrations.find((entry) => entry.registration.name === 'plugins.detail.section');
  const subject = { kind: 'bundle', pkg: { name: 'dsh-molbio-tools' } };
  const configured = {
    async describe() {
      return { ok: true, value: { NCBI_API_KEY: { configured: true, writable: true, source: 'file' } } };
    },
  };
  // The tab's own mount re-reads through the gate's reload, so the injected
  // Remote has to answer the same way as the snapshot published below.
  ctx.remote.credentials = configured;
  const wrapper = claim.component({ subject, remote: configured });
  const sectionHarness = mount(wrapper.type);
  globalThis.__molbioTestHooks = sectionHarness;
  sectionHarness.setProps({ subject, remote: configured });
  await sectionHarness.render();
  await flush();
  sectionHarness.unmount();

  const files = remote({ [PAPERS_PATH]: JSON.stringify(library) });
  globalThis.__molbioTestHooks = mount(PapersPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: files, ...sessionHooks });
  await harness.render();
  const badge = elements(harness.tree, 'div').find((node) => node.props?.['data-molbio-key-badge'] !== undefined);
  assert.ok(badge !== undefined, 'the papers tab carries a persistent PubMed key badge');
  assert.equal(badge.props['data-molbio-key-badge'], 'on', 'a configured key turns the badge on');
  assert.match(texts(badge).join(''), /PubMed API key configured \(source: file\)/, 'the badge names the state and its source, never the value');
  harness.unmount();
}

// ── effects are disposed on unmount ─────────────────────────────────────────

{
  let aborted = 0;
  const slow = {
    workspaceFiles: {
      async list(sessionId, location, signal) {
        assertSessionId(sessionId);
        assertLocation(location);
        signal?.addEventListener('abort', () => {
          aborted++;
        });
        return { ok: true, value: { path: location.path, entries: [], truncated: false } };
      },
    },
  };
  globalThis.__molbioTestHooks = mount(MolbioPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: slow, ...sessionHooks });
  await harness.render();
  harness.unmount();
  assert.equal(aborted, 1, 'unmounting aborts the in-flight listing');
}

// ── Molbio panel: a late listing cannot erase a file error ──────────────────
//
// Refresh re-runs BOTH the listing and the selected file's read. When the
// listing resolved after the read failed, the old shared status was set back
// to "ready" and the error vanished — the pane looked as if no file had been
// selected. The listing and file statuses are separate now.
{
  let releaseListing;
  let listCalls = 0;
  const deferred = {
    workspaceFiles: {
      async list(sessionId, location, signal) {
        assertSessionId(sessionId);
        assertLocation(location);
        listCalls += 1;
        const entries = [{ name: 'bad.dna', type: 'file' }];
        if (listCalls === 1) return { ok: true, value: { path: location.path, entries, truncated: false } };
        return await new Promise((resolve) => {
          releaseListing = () => resolve({ ok: true, value: { path: location.path, entries, truncated: false } });
        });
      },
      async readBytes() {
        return { ok: false, error: { code: 'workspace-file/too-large', message: 'exceeds the 33554432 byte full-file cap' } };
      },
    },
  };
  globalThis.__molbioTestHooks = mount(MolbioPanel);
  const harness = globalThis.__molbioTestHooks;
  harness.setProps({ sessionId: SESSION, remote: deferred, ...sessionHooks });
  await harness.render();
  const badRow = elements(harness.tree, 'div').find((node) => node.props?.title?.startsWith('bad.dna'));
  assert.ok(badRow !== undefined, 'the failing file is listed');
  badRow.props.onClick();
  await harness.render();
  assert.ok(markup(harness.tree).includes('exceeds'), 'the file read failure is shown before Refresh');

  const refresh = elements(harness.tree, 'button').find((node) => node.props?.title === 'Refresh listing and selected file');
  assert.ok(refresh !== undefined, 'the Molbio panel offers a Refresh control');
  refresh.props.onClick();
  await harness.render();
  assert.equal(typeof releaseListing, 'function', 'Refresh started a second, delayed listing');
  assert.ok(markup(harness.tree).includes('exceeds'), 'the file failure survives the pending Refresh');

  releaseListing();
  await flush();
  await harness.render();
  const after = markup(harness.tree);
  assert.ok(after.includes('exceeds'), 'a listing that resolves late must not replace the file error with the empty state');
  assert.ok(!after.includes('Pick a file to draw it here.'), 'and the pane does not pretend no file was selected');
  harness.unmount();
}

console.log('panel render checks passed (MolbioPanel + PapersPanel driven through their states)');
