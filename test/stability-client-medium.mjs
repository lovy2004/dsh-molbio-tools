/**
 * dsh-molbio-tools/test/stability-client-medium.mjs
 *
 * Regression cover for the client-side Medium/Low audit items:
 *  - M25: parseAlignmentFile enforces the same 5 MB browser-only cap as the
 *    plasmid/structure parsers (an oversized protein FASTA must be refused
 *    with a readable message before it reaches a <pre>).
 *  - M27: the tools+panel package and the panel-only package ship the same
 *    browser half. Applied one after the other into ONE registry (either
 *    order), the second apply must be a no-op rather than throwing on the
 *    duplicate tab id/kind (a failed loader entry / "Failed to load plugins").
 *  - the guide entries carry their required `id`.
 *  - the bundle generator lowers `export { a as b }` to a real binding
 *    instead of `exports.b = b` (a ReferenceError at materialization).
 *  - the Plugins-page key section recognises the panel-only package too.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { createSlotsStub } from './slots-stub.mjs';
import { createGenerator } from '../build/client-bundle-core.mjs';
import { MolbioInputError } from '../lib.mjs';

const panelCore = await import('../build/panel-core.mjs');

// ── M25: alignment files share the 5 MB UI-thread guard ─────────────────────

assert.equal(panelCore.MAX_PANEL_FILE_BYTES, 5 * 1024 * 1024);
assert.throws(
  () => panelCore.parseAlignmentFile(new Uint8Array(panelCore.MAX_PANEL_FILE_BYTES + 1), 'huge-protein.fasta'),
  (error) => {
    assert.ok(error instanceof MolbioInputError, 'the oversize refusal is a MolbioInputError');
    assert.match(error.message, /huge-protein\.fasta/, 'the message names the file');
    assert.match(error.message, /5 MB/, 'and the limit it exceeded');
    return true;
  },
  'a 15 MB protein FASTA would be refused at the same 5 MB cap as plasmids/structures',
);
assert.throws(
  () => panelCore.parseAlignmentFile('not bytes'),
  /Uint8Array/,
  'a non-byte payload is refused with MolbioInputError, not a native TypeError',
);

// ── panel-only package: the NCBI key section is ours too ────────────────────

assert.equal(panelCore.isMolbioDetailSubject({ kind: 'bundle', pkg: { name: 'dsh-molbio-tools' } }), true);
assert.equal(panelCore.isMolbioDetailSubject({ kind: 'bundle', pkg: { name: 'dsh-molbio-panel' } }), true, 'the panel-only package has the key section too');
assert.equal(panelCore.isMolbioDetailSubject({ kind: 'row', pkg: { name: 'dsh-molbio-panel' }, row: { rowId: 'molbio-client' } }), true);
assert.equal(panelCore.isMolbioDetailSubject({ kind: 'bundle', pkg: { name: 'another-plugin' } }), false);
assert.equal(panelCore.isMolbioDetailSubject(null), false);

// ── load both published artifacts exactly as the module loader does ─────────

const reactStub = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useEffect: () => undefined,
  useMemo: (factory) => factory(),
  useRef: () => ({ current: null }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => undefined],
};

async function loadArtifact(relativePath) {
  const path = new URL(relativePath, import.meta.url);
  const text = await readFile(path, 'utf8');
  const registrations = [];
  const context = createContext({
    window: { __ModuleLoader__: { load(registration) { registrations.push(registration); } } },
    console,
  });
  runInContext(text, context, { filename: path.pathname });
  assert.equal(registrations.length, 1, `${relativePath} registers exactly one module factory`);
  const registration = registrations[0];
  const module = registration.factory((specifier) => {
    if (specifier === 'react') return reactStub;
    throw new Error(`unexpected external ${JSON.stringify(specifier)}`);
  });
  return { registration, module };
}

const toolsArtifact = await loadArtifact('../lib/client.js');
const panelArtifact = await loadArtifact('../packages/molbio-panel/lib/client.js');
assert.equal(toolsArtifact.registration.id, 'dsh-molbio-tools');
assert.equal(panelArtifact.registration.id, 'dsh-molbio-panel');

/**
 * A faithful-enough SidebarRightTabRegistry: duplicate guide ids, duplicate
 * ids and colliding kinds in the same band all throw, exactly as the shipped
 * registry does. Without that rejection this test could not tell a no-op from
 * a duplicate registration.
 */
function createTabRegistry() {
  const kinds = new Map();
  const ids = new Set();
  const registered = [];
  return {
    registered,
    register(definition) {
      const { id, kind } = definition;
      const guide = definition.guide ?? [];
      if (new Set(guide.map((entry) => entry.id)).size !== guide.length) {
        throw new Error(`sidebarRight: duplicate guide entry id in "${id}"`);
      }
      const band = definition.priority ?? 'extension';
      if (ids.has(id)) throw new Error(`sidebarRight: tab type id "${id}" is already registered`);
      const held = kinds.get(kind);
      if (held !== undefined && !(band !== 'fallback' && held.band !== 'fallback' && held.band !== band)) {
        throw new Error(`sidebarRight: tab kind "${kind}" is already registered (${held.band})`);
      }
      ids.add(id);
      const entry = { definition, band };
      kinds.set(kind, entry);
      registered.push(definition);
      return () => {
        ids.delete(id);
        if (kinds.get(kind) === entry) kinds.delete(kind);
        const index = registered.indexOf(definition);
        if (index !== -1) registered.splice(index, 1);
      };
    },
    get(kind) { return kinds.get(kind)?.definition; },
    entries() { return [...kinds.values()].map((entry) => entry.definition); },
  };
}

function createClientContext(slots, sidebarRightTabs) {
  const ctx = {
    remote: {
      workspaceFiles: {
        async list() { return { ok: true, value: { entries: [], truncated: false } }; },
        async readBytes() { return { ok: true, value: { data: new Uint8Array() } }; },
      },
      credentials: {
        async describe() { return { ok: true, value: {} }; },
        async set() { return { ok: true, value: {} }; },
        async unset() { return { ok: true, value: {} }; },
      },
    },
    slots,
    sidebarRightTabs,
    effect(factory) { return factory(); },
    inject(_deps, callback) { return { dispose() {}, value: callback(ctx) }; },
  };
  return ctx;
}

const SEATS = ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title', 'tool.call.toolview', 'plugins.detail.section'];

// ── M27: two packages, one registry, both orders ────────────────────────────

for (const [firstIndex, secondIndex] of [[0, 1], [1, 0]]) {
  const artifacts = [toolsArtifact, panelArtifact];
  const first = artifacts[firstIndex];
  const second = artifacts[secondIndex];
  const label = `${first.registration.id} then ${second.registration.id}`;
  const registry = createTabRegistry();
  const slots = createSlotsStub(SEATS);
  const ctx = createClientContext(slots, registry);
  assert.doesNotThrow(() => first.module.apply(ctx), `${label}: the first apply must succeed`);
  assert.equal(registry.registered.length, 2, `${label}: the first package registers both tab types`);
  assert.deepEqual(registry.registered.map((definition) => definition.kind), ['molbio-panel', 'molbio-papers']);
  for (const definition of registry.registered) {
    assert.equal(definition.guide.length, 1, `${label}: each type offers one guide capsule`);
    assert.equal(typeof definition.guide[0].id, 'string', `${label}: the guide entry carries its required id`);
    assert.ok(definition.guide[0].id.length > 0, `${label}: the guide id is not empty`);
  }
  const slotCount = slots.registrations.length;
  assert.ok(slotCount > 0, `${label}: the first apply claims its seats`);
  assert.doesNotThrow(() => second.module.apply(ctx), `${label}: the second apply must be a no-op, not a duplicate-id/kind throw`);
  assert.equal(registry.registered.length, 2, `${label}: the second package adds no duplicate tab type`);
  assert.equal(slots.registrations.length, slotCount, `${label}: nor duplicate seat claims`);
}

// ── bundler: `export { a as b }` must bind the local name to the alias ──────

const fixtureDir = await mkdtemp(join(tmpdir(), 'molbio-alias-export-'));
try {
  await writeFile(join(fixtureDir, 'dep.mjs'), [
    "export function original() { return 'original-value'; }",
    'export const value = 7;',
    '',
  ].join('\n'), 'utf8');
  await writeFile(join(fixtureDir, 'entry.mjs'), [
    "import { original as importedOriginal } from './dep.mjs';",
    "const local = () => 'local-value';",
    'export { importedOriginal as renamedImport };',
    'export { local as renamedLocal };',
    "export { original as renamedReexport, value as aliasedValue } from './dep.mjs';",
    "export const direct = 'direct';",
    '',
  ].join('\n'), 'utf8');
  const generator = await createGenerator({ entry: join(fixtureDir, 'entry.mjs'), baseDir: fixtureDir });
  const { text } = generator.renderBundle('fixture-alias-package');
  const registrations = [];
  const context = createContext({ window: { __ModuleLoader__: { load(registration) { registrations.push(registration); } } }, console });
  runInContext(text, context, { filename: 'fixture-alias.js' });
  assert.equal(registrations.length, 1);
  const loaded = registrations[0].factory(() => { throw new Error('the fixture requires no externals'); });
  assert.equal(typeof loaded.renamedImport, 'function', 'an aliased local export is a real binding');
  assert.equal(loaded.renamedImport(), 'original-value', 'export { a as b } exports a under the alias b');
  assert.equal(typeof loaded.renamedLocal, 'function', 'and the alias does not reference an undeclared name');
  assert.equal(loaded.renamedLocal(), 'local-value');
  assert.equal(loaded.renamedReexport(), 'original-value', 'aliased re-exports keep working');
  assert.equal(loaded.aliasedValue, 7);
  assert.equal(loaded.direct, 'direct');
  assert.doesNotMatch(text, /exports\.renamedImport = renamedImport;/, 'the generator must not emit the old undefined binding');
} finally {
  await rm(fixtureDir, { recursive: true, force: true });
}

console.log('client medium stability checks passed (M25 cap, M27 dual apply, guide ids, alias exports, panel-only NCBI subject)');
