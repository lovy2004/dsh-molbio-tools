/**
 * dsh-molbio-tools/test/map-card.mjs
 *
 * End-to-end check of the `tool.call.toolview` map card, across the boundary
 * that no other test crosses: the HOST half produces the projection, the CLIENT
 * half consumes it.
 *
 *   1. register the real plugin into a mock registry (as `smoke.mjs` does) and
 *      call `molbio_plasmid_map`;
 *   2. call the tool's `output.presentationMeta(args, value)` exactly as the
 *      tool layer does for a root call — this is the documented path that
 *      reaches the browser as the result block's `meta`;
 *   3. feed that projection to the card's reader (`mapCardView`) and assert it
 *      resolves to a drawable map;
 *   4. render the card component with that meta and assert the SVG actually
 *      lands in its host, plus the fallbacks: a non-map tool's block, a missing
 *      meta, an oversized map that dropped its markup, and a failed call.
 *
 * The point is the seam: a rename on either side, a meta that stops being
 * attached, or a card that stops accepting it, fails here rather than silently
 * degrading to the generic tool row in someone's conversation.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSlotsStub } from './slots-stub.mjs';
import { findHarnessRoot, importPackage } from '../benchmark/harness.mjs';

const require = createRequire(import.meta.url);
const panelCore = await import('../build/panel-core.mjs');

// ── host side: a mock registry, as the smoke test uses ──────────────────────

// Resolved through the shared helper: the hardcoded per-machine path this used
// to import (`file:///C:/Users/<name>/AppData/...`) made the suite pass only on
// the author's box.
const harnessRoot = findHarnessRoot(process.env.DSH_HARNESS_ROOT);
if (harnessRoot === undefined) {
  console.error('map-card: could not locate an installed DSH harness (set DSH_HARNESS_ROOT)');
  process.exit(2);
}
const dshTools = await importPackage('@deepseek-ai/dsh-tools', harnessRoot);
const { assertSupportedJsonSchema } = dshTools;
const plugin = await import('../index.mjs');

process.env.MOLBIO_AUTO_VIEW = '0';

const registered = [];
const memFs = {
  files: new Map(),
  async resolve(path) {
    return { path };
  },
  async stat(target) {
    return this.files.has(target.path) ? { size: 1 } : undefined;
  },
  async readText(target) {
    if (!this.files.has(target.path)) throw new Error('ENOENT');
    return this.files.get(target.path).toString('utf8');
  },
  async readBytes(target) {
    if (!this.files.has(target.path)) throw new Error('ENOENT');
    return new TextEncoder().encode(this.files.get(target.path));
  },
  async writeText(target, content) {
    this.files.set(target.path, content);
    return { version: 1 };
  },
};
const registry = {
  register(definition) {
    assertSupportedJsonSchema(definition.output.schema);
    registered.push(definition);
  },
};
await plugin.apply({
  systemPrompt: { section: () => undefined },
  tools: registry,
  get: (service) => (service === 'fs' ? memFs : undefined),
  effect: (factory) => factory(),
});
const tool = registered.find((entry) => entry.name === 'molbio_plasmid_map');
assert.ok(tool !== undefined, 'molbio_plasmid_map registers');
assert.equal(typeof tool.output.presentationMeta, 'function', 'the map tool declares a presentationMeta projection');

// Fixture paths are built through `join` on the HOST, so the tests state them
// through one root instead of a literal Windows path: the same assertions then
// hold on a Linux runner instead of failing on the separator, which is a
// property of the runner and not of this repository.
const CWD = process.platform === 'win32' ? 'C:/tmp' : '/tmp';
const at = (name) => `${CWD}/${name}`;       // handed to a tool as a path
const shown = (name) => join(CWD, name);     // what a tool returns after join()
const exec = { agent: { session: { header: { cwd: CWD } } } };
const args = {
  sequence: 'GAATTC' + 'ACGTACGTAC'.repeat(20),
  name: 'pCARD',
  features: [{ label: 'AmpR', type: 'CDS', start: 10, end: 60, strand: -1 }],
  enzymes: ['EcoRI'],
};
const value = await tool.execute(args, exec);
const meta = tool.output.presentationMeta(args, value);

// ── the projection's shape ──────────────────────────────────────────────────

assert.equal(meta.kind, 'molbio-map');
assert.equal(meta.name, 'pCARD');
assert.equal(meta.length, 206);
assert.equal(meta.circular, true);
assert.equal(meta.feature_count, 1);
assert.ok(meta.enzyme_count >= 1, 'the EcoRI cut is counted');
assert.equal(meta.svg_path, value.svg_path);
assert.ok(typeof meta.svg === 'string' && meta.svg.startsWith('<svg'), 'the card meta carries the markup');
assert.equal(meta.svg_bytes, meta.svg.length);
assert.equal(meta.svg_omitted, undefined);

// ── client side: the projection resolves to a drawable map ──────────────────

const view = panelCore.mapCardView(meta);
assert.equal(view.kind, 'map', 'the card resolves the projection to a map');
assert.equal(view.svg, meta.svg);
assert.equal(view.svgPath, value.svg_path);
assert.equal(panelCore.mapCardSummary(view), 'pCARD · 206 bp · circular · 1 feature(s) · 1 cut mark(s)');

// ── fallbacks: the card must never throw inside a transcript ────────────────

const foreign = panelCore.mapCardView({ kind: 'read', path: 'x' });
assert.equal(foreign.kind, 'notice');
assert.match(foreign.message, /no plasmid map/i);
assert.equal(panelCore.mapCardView(undefined).kind, 'notice', 'a missing meta is a notice, not a crash');
assert.equal(panelCore.mapCardView(null).kind, 'notice');
assert.equal(panelCore.mapCardView('nonsense').kind, 'notice');
assert.equal(panelCore.mapCardView([1, 2]).kind, 'notice');

// A map too large to carry: the file is still written, the markup is not sent.
const oversized = panelCore.mapCardView({ kind: 'molbio-map', name: 'pBIG', svg_omitted: true, svg_bytes: 900_000, svg_path: at('pBIG.svg'), length: 5_000_000, circular: true, feature_count: 3, enzyme_count: 0 });
assert.equal(oversized.kind, 'notice');
assert.match(oversized.message, /too large/i);
assert.equal(oversized.svgPath, at('pBIG.svg'), 'the notice still names the written file');
assert.equal(panelCore.mapCardSummary(oversized), 'pBIG · 5000000 bp · circular · 3 feature(s)', 'the header still summarises the map');
// Markup that is not the renderer's output is refused rather than injected.
assert.equal(panelCore.mapCardView({ kind: 'molbio-map', name: 'x', svg: '<div>hi</div>' }).kind, 'notice');
assert.equal(panelCore.mapCardView({ kind: 'molbio-map', name: 'x', svg: '<svg onload="x"></svg' }).kind, 'notice');

// Low: a settled card whose meta never arrived (failed result) or belongs to
// another kind must not print "undefined · undefined bp" in its header.
for (const [label, view] of [
  ['missing meta', panelCore.mapCardView(undefined)],
  ['foreign meta', panelCore.mapCardView({ kind: 'read' })],
  ['no fields', { kind: 'notice', message: 'x' }],
  ['empty view', {}],
  ['undefined view', undefined],
]) {
  const summary = panelCore.mapCardSummary(view);
  assert.equal(typeof summary, 'string', `${label}: mapCardSummary returns a string`);
  assert.ok(summary.length > 0, `${label}: mapCardSummary is not empty`);
  assert.doesNotMatch(summary, /undefined/, `${label}: mapCardSummary has no undefined fields`);
}
assert.equal(panelCore.mapCardSummary(panelCore.mapCardView(undefined)), 'Plasmid map', 'a notice with no map fields uses the stable title');
assert.equal(panelCore.mapCardSummary({ name: 'pX' }), 'pX · 0 bp · circular · 0 feature(s)', 'partial fields fall back per field');

// ── the component: render it and assert the SVG lands in its host ───────────

// The component source imports React, which is not installed, so a copy of the
// entry is made with that ONE import redirected to a shim of the test hooks.
// Both files live in a unique TEMP directory (never in build/, which is a
// published directory) and are removed in finally, so a failing run cannot
// leave a shim behind and two concurrent runs cannot delete each other's files.

/** The same minimal hook host the panel render tests use. */
function mount(Component) {
  const slots = [];
  const pending = [];
  const cleanups = [];
  let index = 0;
  let props = {};
  let tree = null;
  const api = {
    createElement: (type, config, ...children) => {
      const flat = [];
      for (const child of children.flat(Infinity)) if (child !== null && child !== undefined && child !== false) flat.push(child);
      return { type, props: { ...(config ?? {}), children: flat.length === 1 ? flat[0] : flat } };
    },
    useState: (initial) => {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
      return [slots[slot], (next) => {
        slots[slot] = typeof next === 'function' ? next(slots[slot]) : next;
      }];
    },
    useEffect: (callback, deps) => {
      const slot = index++;
      const previous = slots[slot];
      const changed = previous === undefined || deps === undefined || deps.length !== previous.deps.length || deps.some((value, i) => !Object.is(value, previous.deps[i]));
      if (!changed) return;
      slots[slot] = { deps };
      pending.push(callback);
    },
    useMemo: (factory, deps) => {
      const slot = index++;
      const previous = slots[slot];
      const changed = previous === undefined || deps === undefined || deps.length !== previous.deps.length || deps.some((value, i) => !Object.is(value, previous.deps[i]));
      if (changed) slots[slot] = { deps, value: factory() };
      return slots[slot].value;
    },
    useRef: (initial) => {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = { current: initial };
      return slots[slot];
    },
  };
  const fakeNode = () => ({
    children: [],
    replaceChildren() {
      this.children = [];
    },
    append(child) {
      this.children.push(child);
    },
  });
  globalThis.document = { createElement: fakeNode, importNode: (node) => node };
  globalThis.DOMParser = class {
    parseFromString(markup, type) {
      assert.equal(type, 'image/svg+xml');
      const broken = /<parsererror/.test(markup);
      return {
        querySelector: (selector) => (selector === 'parsererror' && broken ? { tagName: 'parsererror' } : null),
        documentElement: { tagName: 'svg', setAttribute() {}, getAttribute: () => null, attributes: {} },
      };
    }
  };
  api.render = async () => {
    index = 0;
    pending.length = 0;
    tree = Component({ ...props });
    const attach = (node) => {
      if (Array.isArray(node)) {
        for (const child of node) attach(child);
        return;
      }
      if (node === null || typeof node !== 'object' || node.props === undefined) return;
      if (node.props.ref !== undefined && node.props.ref !== null) node.props.ref.current = fakeNode();
      attach(node.props.children);
    };
    attach(tree);
    for (const effect of pending.splice(0)) {
      const cleanup = effect();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    }
    await Promise.resolve();
  };
  api.setProps = (next) => {
    props = next;
  };
  api.unmount = () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
  Object.defineProperty(api, 'tree', { get: () => tree });
  return api;
}

const registrations = [];
const module = await (async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'molbio-map-card-'));
  try {
    const buildDir = fileURLToPath(new URL('../build', import.meta.url));
    const shimPath = join(tempDir, 'react-shim.mjs');
    const entryPath = join(tempDir, 'client-entry.mjs');
    await writeFile(shimPath, [
      'const hooks = () => globalThis.__molbioTestHooks;',
      'export const createElement = (...args) => hooks().createElement(...args);',
      'export const useEffect = (...args) => hooks().useEffect(...args);',
      'export const useMemo = (...args) => hooks().useMemo(...args);',
      'export const useRef = (...args) => hooks().useRef(...args);',
      'export const useState = (...args) => hooks().useState(...args);',
      '',
    ].join('\n'), 'utf8');
    const source = (await readFile(join(buildDir, 'client-entry.mjs'), 'utf8'))
      .replace("from 'react'", `from '${pathToFileURL(shimPath).href}'`)
      .replace("from './panel-core.mjs'", `from '${pathToFileURL(join(buildDir, 'panel-core.mjs')).href}'`);
    await writeFile(entryPath, source, 'utf8');
    return await import(pathToFileURL(entryPath).href);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
})();
const slots = createSlotsStub(['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title', 'tool.call.toolview']);
const cardCtx = {
  remote: {},
  effect: (factory) => factory(),
  inject: (_deps, callback) => ({ dispose() {}, value: callback(cardCtx) }),
  sidebarRightTabs: { register: (definition) => registrations.push(definition) },
  slots,
};
module.apply(cardCtx);
const MapCard = slots.registrations.find(
  (entry) => entry.registration.name === 'tool.call.toolview' && entry.registration.key === 'molbio_plasmid_map',
).component;
assert.equal(typeof MapCard, 'function', 'the map card is registered for molbio_plasmid_map');

const settledBlock = { kind: 'tool-result', callId: 'c1', isError: false, meta, content: [{ type: 'text', text: 'saved' }], call: { name: 'molbio_plasmid_map', argsRaw: '{}' } };
globalThis.__molbioTestHooks = mount(MapCard);
const harness = globalThis.__molbioTestHooks;
harness.setProps({ block: settledBlock, inspect: undefined });
await harness.render();

const texts = (node, out = []) => {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) texts(child, out);
    return out;
  }
  if (node !== null && typeof node === 'object' && node.props !== undefined) texts(node.props.children, out);
  return out;
};
const rendered = texts(harness.tree).join('\n');
assert.ok(rendered.includes('pCARD · 206 bp'), 'the card header summarises the map');
assert.ok(rendered.includes(value.svg_path), 'the card shows where the map was written');
const svgSlots = (function find(node, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) find(child, out);
    return out;
  }
  if (node !== null && typeof node === 'object' && node.props !== undefined) {
    if (node.props.ref !== undefined && node.props.ref !== null) out.push(node);
    find(node.props.children, out);
  }
  return out;
})(harness.tree);
assert.equal(svgSlots.length, 1, 'the card mounts exactly one SVG host');
assert.equal(svgSlots[0].props.ref.current.children.length, 1, 'and appended the parsed SVG into it');
harness.unmount();

// A running call renders without a map and without throwing.
globalThis.__molbioTestHooks = mount(MapCard);
const running = globalThis.__molbioTestHooks;
running.setProps({ block: { callId: 'c1', name: 'molbio_plasmid_map', argsRaw: '{}', turn: 1, step: 1, time: 0, subCalls: [] } });
await running.render();
const runningText = texts(running.tree).join('\n');
assert.ok(runningText.includes('Drawing the map'), 'a running call shows progress');
assert.ok(!runningText.includes('No map data'), 'and not the settled "no map data" notice');
running.unmount();

// A failed call shows the error text.
globalThis.__molbioTestHooks = mount(MapCard);
const failed = globalThis.__molbioTestHooks;
failed.setProps({
  block: { kind: 'tool-result', callId: 'c2', isError: true, meta: undefined, content: [{ type: 'text', text: 'feature span is invalid' }], call: { name: 'molbio_plasmid_map', argsRaw: '{}' } },
  inspect: () => undefined,
});
await failed.render();
const failedText = texts(failed.tree).join('\n');
assert.ok(failedText.includes('feature span is invalid'), 'a failed call shows the error text');
assert.ok(failedText.includes('Inspect'), 'and offers the inspect action');
assert.ok(failedText.includes('Plasmid map'), 'a failed call without meta uses the stable header');
assert.ok(!failedText.includes('undefined'), 'and never prints undefined fields');
failed.unmount();

// Markup that passes the boundary check and still does not parse. The card used
// to keep its "N feature(s)" header above an empty drawing area with nothing to
// explain it; the reason has to reach the reader.
globalThis.__molbioTestHooks = mount(MapCard);
const unparseable = globalThis.__molbioTestHooks;
unparseable.setProps({
  block: {
    ...settledBlock,
    callId: 'c3',
    meta: { ...meta, svg: '<svg xmlns="http://www.w3.org/2000/svg"><parsererror>boom</parsererror></svg>' },
  },
  inspect: undefined,
});
await unparseable.render();
// The effect sets the draw error, which is a second pass.
await unparseable.render();
const unparseableText = texts(unparseable.tree).join('\n');
assert.ok(unparseableText.includes('could not be parsed as SVG'), 'unparseable markup is explained, not left blank');
assert.ok(unparseableText.includes('pCARD · 206 bp'), 'and the header is still there, above the explanation');
unparseable.unmount();

// ── figure cards: sequence logo and gRNA design ─────────────────────────────

/** Deterministic pseudo-random DNA for the gRNA fixture. */
function dnaFixture(n, seed) {
  let s = seed;
  const bases = 'ACGT';
  let out = '';
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) % 2147483648;
    out += bases[(s >> 16) % 4];
  }
  return out;
}

const logoTool = registered.find((entry) => entry.name === 'molbio_sequence_logo');
const grnaTool = registered.find((entry) => entry.name === 'molbio_grna_design');
assert.ok(logoTool !== undefined && grnaTool !== undefined, 'both figure tools register');

const logoArgs = { sequences: ['ACGTACGTACGTACGT', 'ACGTACGTACGTACGA', 'ACGTACGTTCGTACGT'] };
const logoValue = await logoTool.execute(logoArgs, exec);
const logoMeta = logoTool.output.presentationMeta(logoArgs, logoValue);
assert.equal(logoMeta.kind, 'molbio-figure');
assert.equal(logoMeta.figure, 'logo');
assert.equal(logoMeta.svg_path, logoValue.svg_path);
assert.ok(typeof logoMeta.svg === 'string' && logoMeta.svg.startsWith('<svg'), 'the logo card meta carries the markup');
assert.equal(logoMeta.svg_bytes, logoMeta.svg.length);
assert.match(logoMeta.summary, /3 sequences × 16 columns/, 'the summary states the alignment size');

const logoView = panelCore.figureCardView(logoMeta);
assert.equal(logoView.kind, 'figure', 'the card resolves the logo projection');
assert.equal(logoView.svg, logoMeta.svg);
assert.equal(logoView.svgPath, logoValue.svg_path);
assert.equal(panelCore.figureCardSummary(logoView), logoMeta.summary);

const grnaArgs = {
  sequence: dnaFixture(320, 7),
  map_path: at('grna-map.svg'),
  save_path: at('grna-order.csv'),
  max_guides: 5,
};
const grnaValue = await grnaTool.execute(grnaArgs, exec);
assert.ok(grnaValue.guides.length > 0, 'the gRNA fixture yields at least one guide');
const grnaMeta = grnaTool.output.presentationMeta(grnaArgs, grnaValue);
assert.equal(grnaMeta.kind, 'molbio-figure');
assert.equal(grnaMeta.figure, 'grna');
assert.equal(grnaMeta.svg_path, grnaValue.map_path);
assert.ok(typeof grnaMeta.svg === 'string' && grnaMeta.svg.startsWith('<svg'), 'the gRNA card carries the map markup');
assert.ok(grnaMeta.guides.length >= 1 && grnaMeta.guides.length <= 5, 'the card carries at most five guide rows');
assert.equal(grnaMeta.guides[0].sequence, grnaValue.guides[0].sequence);
assert.equal(grnaMeta.csv_path, grnaValue.saved_to);
assert.match(grnaMeta.summary, /SpCas9/, 'the summary names the Cas family');

const grnaView = panelCore.figureCardView(grnaMeta);
assert.equal(grnaView.kind, 'figure');
assert.equal(grnaView.guides.length, grnaMeta.guides.length);
assert.equal(grnaView.guides[0].offTargets, grnaValue.guides[0].off_target_count ?? 0);

// A gRNA call WITHOUT a map still gets the ranked-guide table, with an
// explanation for the absent picture rather than a blank card.
const plainGrnaValue = await grnaTool.execute({ sequence: dnaFixture(320, 7), max_guides: 5 }, exec);
const plainMeta = grnaTool.output.presentationMeta({ sequence: dnaFixture(320, 7) }, plainGrnaValue);
assert.equal(plainMeta.svg_missing, true);
const plainView = panelCore.figureCardView(plainMeta);
assert.equal(plainView.kind, 'notice');
assert.match(plainView.message, /No picture was requested/i);
assert.ok(plainView.guides.length > 0, 'the table survives the missing picture');

// ── figure-card fallbacks: never throw inside a transcript ──────────────────

assert.equal(panelCore.figureCardView({ kind: 'molbio-map' }).kind, 'notice', 'a map meta is not a figure');
assert.equal(panelCore.figureCardView(undefined).kind, 'notice');
assert.equal(panelCore.figureCardView(null).kind, 'notice');
assert.equal(panelCore.figureCardView('nonsense').kind, 'notice');
assert.equal(panelCore.figureCardView([]).kind, 'notice');
assert.equal(panelCore.figureCardView({ kind: 'molbio-figure', figure: 'unknown' }).kind, 'notice');

// H12: every branch returns the same shape, even when the meta is absent.
// A real host calls the card with `undefined` while the call is still
// running and on failed results with no meta; the card then reads
// `view.guides` and the summary. The old early returns omitted these fields,
// so the card threw and the host's SlotErrorBoundary unsubscribed the keyed
// toolview for the rest of the session.
const FIGURE_FIELDS = ['figure', 'summary', 'svgPath', 'csvPath', 'mapPath', 'svg'];
for (const [label, badMeta] of [
  ['undefined meta', undefined],
  ['null meta', null],
  ['string meta', 'nonsense'],
  ['array meta', []],
  ['other kind', { kind: 'other' }],
  ['map kind', { kind: 'molbio-map' }],
  ['unknown figure', { kind: 'molbio-figure', figure: 'unknown' }],
]) {
  const branch = panelCore.figureCardView(badMeta);
  assert.equal(branch.kind, 'notice', `${label}: falls back to a notice`);
  assert.ok(Array.isArray(branch.guides), `${label}: guides is an array, not undefined`);
  assert.equal(branch.guides.length, 0, `${label}: no guides`);
  for (const field of FIGURE_FIELDS) assert.equal(branch[field], '', `${label}: ${field} defaults to an empty string`);
  const title = panelCore.figureCardSummary(branch);
  assert.equal(typeof title, 'string', `${label}: the summary is a string`);
  assert.ok(title.length > 0, `${label}: the summary is not empty`);
  assert.doesNotMatch(title, /undefined/, `${label}: the summary has no undefined`);
}
assert.equal(panelCore.figureCardSummary(undefined), 'Figure', 'figureCardSummary tolerates a missing view');
assert.equal(panelCore.figureCardSummary({}), 'Figure', 'and a view with no fields');
assert.equal(panelCore.figureCardSummary({ figure: 'logo' }), 'Sequence logo');
assert.equal(panelCore.figureCardSummary({ figure: 'grna' }), 'gRNA design');
const oversizedFigure = panelCore.figureCardView({
  kind: 'molbio-figure',
  figure: 'logo',
  summary: 'Sequence logo',
  svg_omitted: true,
  svg_bytes: 900_000,
  svg_path: at('big-logo.svg'),
});
assert.equal(oversizedFigure.kind, 'notice');
assert.match(oversizedFigure.message, /too large/i);
assert.equal(oversizedFigure.svgPath, at('big-logo.svg'));
assert.equal(panelCore.figureCardView({ kind: 'molbio-figure', figure: 'logo', svg: '<div>hi</div>' }).kind, 'notice');
const sanitized = panelCore.figureCardView({
  kind: 'molbio-figure',
  figure: 'grna',
  summary: 's',
  svg_missing: true,
  guides: [null, 7, { sequence: 42 }, { sequence: 'ACGT', rank: 'x', start: 1.5 }, { sequence: 'ACGT', rank: 1 }, { sequence: 'ACGT', rank: 2 }, { sequence: 'ACGT', rank: 3 }, { sequence: 'ACGT', rank: 4 }],
});
assert.equal(sanitized.guides.length, 5, 'malformed rows are dropped and the list is capped at five');
assert.equal(sanitized.guides[0].rank, 0, 'a non-integer rank degrades to 0 rather than being trusted');

// ── the figure component: logo and gRNA render through the same card ────────

const FigureCard = slots.registrations.find(
  (entry) => entry.registration.name === 'tool.call.toolview' && entry.registration.key === 'molbio_sequence_logo',
).component;
assert.equal(typeof FigureCard, 'function', 'the figure card is registered for molbio_sequence_logo');

globalThis.__molbioTestHooks = mount(FigureCard);
const logoCard = globalThis.__molbioTestHooks;
logoCard.setProps({ block: { kind: 'tool-result', callId: 'l1', isError: false, meta: logoMeta, content: [{ type: 'text', text: 'logo saved' }] }, inspect: undefined });
await logoCard.render();
const logoText = texts(logoCard.tree).join('\n');
assert.ok(logoText.includes('Sequence logo · 3 sequences × 16 columns'), 'the logo card header summarises the alignment');
assert.ok(logoText.includes(logoValue.svg_path), 'the logo card names the written file');
const logoHosts = (function find(node, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) find(child, out);
    return out;
  }
  if (node !== null && typeof node === 'object' && node.props !== undefined) {
    if (node.props.ref !== undefined && node.props.ref !== null) out.push(node);
    find(node.props.children, out);
  }
  return out;
})(logoCard.tree);
assert.equal(logoHosts.length, 1, 'the logo card mounts one SVG host');
assert.equal(logoHosts[0].props.ref.current.children.length, 1, 'and appended the parsed logo into it');
logoCard.unmount();

globalThis.__molbioTestHooks = mount(FigureCard);
const grnaCard = globalThis.__molbioTestHooks;
grnaCard.setProps({ block: { kind: 'tool-result', callId: 'g1', isError: false, meta: grnaMeta, content: [{ type: 'text', text: 'guides designed' }] }, inspect: undefined });
await grnaCard.render();
const grnaText = texts(grnaCard.tree).join('\n');
assert.ok(grnaText.includes('SpCas9'), 'the gRNA card header names the family');
assert.ok(grnaText.includes(grnaValue.guides[0].sequence), 'the gRNA card lists the top guide');
assert.ok(grnaText.includes('Off-targets'), 'the gRNA card shows the guide table header');
assert.ok(grnaText.includes(grnaValue.map_path), 'and the written map path');
assert.ok(grnaText.includes(grnaValue.saved_to), 'and the ordering CSV path');
grnaCard.unmount();

// H12: start/preparing blocks carry no meta at all. They must render the
// running state, not the settled notice meant for a result with nothing.
globalThis.__molbioTestHooks = mount(FigureCard);
const figureRunning = globalThis.__molbioTestHooks;
for (const block of [
  { callId: 'f-start', name: 'molbio_sequence_logo', argsRaw: '{}', turn: 1, step: 1, time: 0, subCalls: [] },
  { callId: 'f-prep', kind: 'tool-call', name: 'molbio_grna_design', argsRaw: '{}', state: 'preparing' },
]) {
  figureRunning.setProps({ block, inspect: undefined });
  await figureRunning.render();
  const runningFigureText = texts(figureRunning.tree).join('\n');
  assert.ok(runningFigureText.includes('Drawing the figure'), 'a running call shows the drawing state');
  assert.ok(!runningFigureText.includes('No figure data was attached'), 'and not the settled "no figure" notice');
}
figureRunning.unmount();

// A failed result with no meta still explains itself and shows the error.
globalThis.__molbioTestHooks = mount(FigureCard);
const figureFailed = globalThis.__molbioTestHooks;
figureFailed.setProps({
  block: { kind: 'tool-result', callId: 'f-failed', isError: true, meta: undefined, content: [{ type: 'text', text: 'alignment has fewer than two sequences' }], call: { name: 'molbio_sequence_logo', argsRaw: '{}' } },
  inspect: () => undefined,
});
await figureFailed.render();
const figureFailedText = texts(figureFailed.tree).join('\n');
assert.ok(figureFailedText.includes('No figure data was attached'), 'a failed result with no meta explains the missing figure');
assert.ok(figureFailedText.includes('alignment has fewer than two sequences'), 'and shows the failure text');
assert.ok(figureFailedText.includes('Inspect'), 'and offers the inspect action');
assert.ok(!figureFailedText.includes('undefined'), 'and never prints undefined fields');
figureFailed.unmount();

// A settled result of another kind (or an old log entry) is a clear notice.
globalThis.__molbioTestHooks = mount(FigureCard);
const figureForeign = globalThis.__molbioTestHooks;
figureForeign.setProps({
  block: { kind: 'tool-result', callId: 'f-foreign', isError: false, meta: { kind: 'other' }, content: [], call: { name: 'molbio_sequence_logo', argsRaw: '{}' } },
  inspect: undefined,
});
await figureForeign.render();
const figureForeignText = texts(figureForeign.tree).join('\n');
assert.ok(figureForeignText.includes('This call carries no figure.'), 'an other-kind meta settles to a clear notice');
assert.ok(!figureForeignText.includes('undefined'), 'with a stable header');
figureForeign.unmount();

console.log('tool card checks passed (map + logo/gRNA: host projection -> card view -> rendered SVG)');
