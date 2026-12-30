/**
 * dsh-molbio-tools/test/toolboxes.mjs
 *
 * The on-demand toolbox surface: structure, visibility masks, isolation,
 * lifecycle, guidance gating and the initial payload budget.
 *
 * Usage: node test/toolboxes.mjs
 */
import assert from 'node:assert/strict';
import * as plugin from '../index.mjs';
import { createToolEntries } from '../tools/registry.mjs';
import {
  STARTER_TOOL_NAMES,
  TOOLBOXES,
  TOOLBOX_LOADER_NAME,
  Config,
  validateConfig,
} from '../tools/toolboxes.mjs';
import { predictTools } from '../tools/prefetch.mjs';

// ── 1. metadata: one toolbox per tool, one owner per name ────────────────────

const entries = createToolEntries({});
assert.equal(entries.length, 73, 'the 73 domain tools are unchanged');
assert.equal(new Set(entries.map((e) => e.definition.name)).size, 73, 'every tool name is unique');
assert.equal(new Set(TOOLBOXES.map((box) => box.id)).size, TOOLBOXES.length, 'toolbox ids are unique');
const validIds = new Set(TOOLBOXES.map((box) => box.id));
for (const entry of entries) assert.ok(validIds.has(entry.toolbox), `${entry.definition.name} has one valid toolbox (${entry.toolbox})`);
const membersByBox = new Map(TOOLBOXES.map((box) => [box.id, entries.filter((entry) => entry.toolbox === box.id).map((entry) => entry.definition.name)]));
for (const box of TOOLBOXES) assert.ok(membersByBox.get(box.id).length > 0, `toolbox ${box.id} is non-empty`);
assert.equal(STARTER_TOOL_NAMES.length, 14, 'the starter set is the 14 core-tier tools');
assert.equal(new Set(STARTER_TOOL_NAMES).size, 14, 'the starter set has no duplicate');
for (const name of STARTER_TOOL_NAMES) assert.ok(entries.some((entry) => entry.definition.name === name), `starter ${name} exists`);

// each group's guidance names exactly its own member tools (no leakage across groups).
for (const box of TOOLBOXES) {
  const mentioned = new Set(box.guidance.match(/molbio_[a-z0-9_]+/g) ?? []);
  assert.deepEqual([...mentioned].sort(), [...membersByBox.get(box.id)].sort(), `${box.id} guidance names exactly its members`);
  for (const line of box.guidance.split('\n')) assert.ok(line.length <= 400, `${box.id} guidance line fits the prompt line limit`);
  assert.ok(box.title.length > 0 && box.summary.length > 0, `${box.id} has a title and a one-line summary`);
}

// ── 2. one on-demand mount with a small mock agent world ────────────────────

function mount(config, options = {}) {
  const registered = [];
  const sections = [];
  const listeners = new Map();
  const cleanups = [];
  const agents = [...(options.existingAgents ?? [])];
  function makeAgent(extra = {}) {
    const filters = new Set();
    const injected = [];
    const agent = {
      injected,
      filters,
      ...extra,
      ctx: { tools: { restrict(filter) {
        assert.ok(Array.isArray(filter.deny), 'the mask uses deny (never allow: it would reject names not in the inherited registry)');
        const entry = { filter };
        filters.add(entry);
        return () => filters.delete(entry);
      } } },
      inject(message) { injected.push(message); },
    };
    agents.push(agent);
    return agent;
  }
  const ctx = {
    systemPrompt: { section(section) { sections.push(section); } },
    logger: { warn() {} },
    get(name) { return name === 'agents' ? { list: () => agents } : undefined; },
    tools: {
      register(definition) { registered.push(definition); },
      getAll(agent) {
        if (agent?.notMolbio === true) return [{ name: 'some_other_tool' }];
        const hidden = new Set();
        if (agent?.filters) for (const { filter } of agent.filters) for (const name of filter.deny) hidden.add(name);
        return registered.filter((definition) => !hidden.has(definition.name));
      },
    },
    on(name, listener) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(listener);
      return () => { const list = listeners.get(name) ?? []; const index = list.indexOf(listener); if (index >= 0) list.splice(index, 1); };
    },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') cleanups.push(dispose); },
  };
  plugin.apply(ctx, config);
  const emit = (name, payload) => { for (const listener of listeners.get(name) ?? []) listener(payload); };
  const visible = (agent) => ctx.tools.getAll(agent);
  const visibleNames = (agent) => visible(agent).map((definition) => definition.name);
  const cleanup = () => { for (const dispose of cleanups) dispose(); };
  return { ctx, registered, sections, makeAgent, emit, visible, visibleNames, cleanup, agents };
}

const OD = { toolLoading: 'on-demand', initialToolboxes: ['starter'] };
const world = mount(OD);
assert.equal(world.registered.length, 74, 'on-demand registers the 73 tools plus the loader');
assert.equal(world.sections.length, 1, 'on-demand has exactly one global prompt section');
assert.equal(world.sections[0].name, 'tool:molbio');
assert.equal(world.sections[0].order, 110, 'the domain-independent section keeps the stable 110 slot');
assert.ok(world.sections[0].text.length < 6000, 'the global section is inside the prompt budget');
const loader = world.registered.find((definition) => definition.name === TOOLBOX_LOADER_NAME);
assert.ok(loader !== undefined, 'the loader is registered');
assert.ok(loader.description.length <= 500, 'the loader description is at most 500 chars');

const guidanceSections = new Map();
for (const definition of world.registered) {
  if (definition.guidance === undefined) continue;
  const section = definition.guidance.section;
  if (!guidanceSections.has(section)) guidanceSections.set(section, { guidance: definition.guidance, tools: [] });
  guidanceSections.get(section).tools.push(definition.name);
  assert.equal(definition.guidance.order, 'MCP_SERVERS', 'group guidance uses the agreed MCP_SERVERS slot');
}
assert.equal(guidanceSections.size, 11, '10 toolbox sections + the loader catalog');
for (const [section, { guidance, tools }] of guidanceSections) {
  assert.ok(tools.length > 0, `${section} has visible members`);
  assert.equal(guidance.order, 'MCP_SERVERS');
}
// Every member of a toolbox shares the same guidance OBJECT (DSH keeps one
// registration's definition per shared section; a per-tool closure would drift).
for (const box of TOOLBOXES) {
  const group = world.registered.filter((definition) => definition.guidance?.section?.endsWith(`:${box.id}`));
  assert.equal(group.length, membersByBox.get(box.id).length, `${box.id} has every member registered`);
  assert.equal(new Set(group.map((definition) => definition.guidance)).size, 1, `${box.id} tools share one guidance object`);
}

// ── 3. the initial state: starter + loader, masks hide everything else ──────

const agentA = world.makeAgent();
world.emit('agent/created', { agent: agentA, source: 'startup' });
assert.equal(agentA.injected.length, 0, 'a fresh agent is not told about resume');
let visible = world.visibleNames(agentA);
assert.equal(visible.length, 15, 'starter (14) + the loader are visible');
assert.equal(visible.filter((name) => name === TOOLBOX_LOADER_NAME).length, 1);
for (const name of STARTER_TOOL_NAMES) assert.ok(visible.includes(name), `starter ${name} is visible`);
for (const entry of entries) if (!STARTER_TOOL_NAMES.includes(entry.definition.name)) assert.ok(!visible.includes(entry.definition.name), `${entry.definition.name} stays hidden`);

// guidance gating is cache-stable: a partially visible group renders NOTHING,
// so prefetch/load can never rewrite a guidance section that was already sent.
const gcDef = world.registered.find((definition) => definition.name === 'molbio_gc_content');
const sequenceGuidance = gcDef.guidance;
const sequenceBox = TOOLBOXES.find((box) => box.id === 'sequence');
const sequenceMembers = membersByBox.get('sequence').sort();
const starterSequenceNames = visible.filter((name) => sequenceMembers.includes(name)).sort();
assert.equal(sequenceGuidance.text(starterSequenceNames), '', 'a partially visible group renders no guidance');
const visibilityStates = [];
for (let count = 0; count <= sequenceMembers.length; count += 1) {
  visibilityStates.push(sequenceGuidance.text(sequenceMembers.slice(0, count)));
}
assert.deepEqual([...new Set(visibilityStates.slice(0, -1))], [''], 'every partial visibility state renders the same empty text');
assert.equal(new Set(visibilityStates).size, 2, 'a group only transitions once: empty -> fixed full text');
assert.equal(sequenceGuidance.text(sequenceMembers), sequenceBox.guidance, 'the full group renders the fixed guidance text');
assert.equal(sequenceGuidance.text([...sequenceMembers].reverse()), sequenceBox.guidance, 'rendering is order-independent and stable');
for (const box of TOOLBOXES) {
  const vis = STARTER_TOOL_NAMES.filter((name) => membersByBox.get(box.id).includes(name)).sort();
  const group = world.registered.find((definition) => definition.guidance?.section?.endsWith(`:${box.id}`));
  const filtered = group.guidance.text(vis);
  if (vis.length < membersByBox.get(box.id).length) {
    assert.equal(filtered, '', `${box.id} partially visible starter subset renders no guidance`);
  } else {
    assert.equal(filtered, box.guidance, `${box.id} fully visible starter subset renders its fixed guidance`);
  }
}

assert.ok(loader.guidance.text().includes('molbio_toolbox'), 'the loader catalog names the loader');
for (const box of TOOLBOXES) assert.ok(loader.guidance.text().includes(`- ${box.id} `), `the loader catalog lists ${box.id}`);

const toolPayload = (definitions) => definitions.reduce((sum, definition) => sum + definition.description.length + JSON.stringify(definition.parameters).length, 0);
const eagerEntries = createToolEntries({});
const eag = { systemPrompt: { section() {} }, get() { return undefined; }, tools: { register() {} } };
plugin.apply(eag);
// (eager's 73 definitions are the baseline number; its own registration is checked in smoke)
assert.ok(toolPayload(entries.map((entry) => entry.definition)) === 137032, 'the 73-tool declaration payload is the known baseline');
const initialPayload = toolPayload(world.visible(agentA));
assert.ok(initialPayload <= 30000, `the initial visible declaration payload is ${initialPayload} chars (budget 30000; eager is 131937)`);
const initialText = world.sections[0].text + '\n' + loader.guidance.text();
assert.ok(initialText.length < 6000, `starter prompt text is ${initialText.length} chars`);

// ── 4. load: new tools from the next step, cumulative, idempotent ───────────

assert.deepEqual(await loader.execute({ toolboxes: [] }, { agent: agentA }).then(() => 'resolved', (error) => error.message), 'molbio_toolbox needs a non-empty toolboxes array of toolbox ids');
await assert.rejects(() => loader.execute({ toolboxes: ['does-not-exist'] }, { agent: agentA }), /unknown toolbox id.*sequence/);
await assert.rejects(() => loader.execute({ toolboxes: ['sequence', 'does-not-exist'] }, { agent: agentA }), /unknown toolbox id/, 'a mixed request fails as a whole');
assert.ok(!world.visibleNames(agentA).includes('molbio_restriction_sites'), 'a rejected load changes nothing (no partial load)');

const first = await loader.execute({ toolboxes: ['protein'] }, { agent: agentA });
assert.deepEqual(first.loaded, ['protein']);
assert.deepEqual(first.already_loaded, []);
assert.equal(first.loaded_tool_count, 23, '14 starter + 9 protein tools visible after the load');
assert.match(first.note, /next model step/);
visible = world.visibleNames(agentA);
assert.equal(visible.length, 24, '23 molbio tools + the loader');
for (const name of membersByBox.get('protein')) assert.ok(visible.includes(name), `${name} becomes visible`);
const proteinGuidance = world.registered.find((definition) => definition.name === 'molbio_protein_props').guidance;
assert.ok(proteinGuidance.text(membersByBox.get('protein').sort()).startsWith('- proteins —'), 'a fully visible group guidance is rendered');

const again = await loader.execute({ toolboxes: ['protein'] }, { agent: agentA });
assert.deepEqual(again.loaded, []);
assert.deepEqual(again.already_loaded, ['protein']);
assert.equal(again.loaded_tool_count, 23, 'idempotent load keeps the same count');
assert.match(again.note, /already loaded/);

const mixed = await loader.execute({ toolboxes: ['protein', 'crispr'] }, { agent: agentA });
assert.deepEqual(mixed.loaded, ['crispr']);
assert.deepEqual(mixed.already_loaded, ['protein']);
assert.equal(mixed.loaded_tool_count, 24);
assert.ok(world.visibleNames(agentA).includes('molbio_grna_design'));

// Loading other groups does not change the sequence group's 6/11 partial guidance.
assert.equal(sequenceGuidance.text(world.visibleNames(agentA).filter((name) => membersByBox.get('sequence').includes(name)).sort()), '', 'loading other groups leaves the partial sequence guidance empty and unchanged');
const seq = await loader.execute({ toolboxes: ['sequence'] }, { agent: agentA });
assert.deepEqual(seq.loaded, ['sequence']);
assert.equal(seq.loaded_tool_count, 29, 'the sequence group overlaps 6 starter tools, so it adds 5');
const sequenceFullText = sequenceGuidance.text(membersByBox.get('sequence').sort());
assert.equal(sequenceFullText, sequenceBox.guidance, 'the whole group now shares (and renders) its guidance');
assert.equal(sequenceGuidance.text([...membersByBox.get('sequence'), ...membersByBox.get('protein')]), sequenceFullText, 'unrelated visible tools never alter a completed guidance section');

// ── 5. only the calling agent changes; disposal cleans the state ────────────

const agentB = world.makeAgent();
world.emit('agent/created', { agent: agentB, source: 'startup' });
assert.equal(world.visibleNames(agentB).length, 15, 'another agent starts from the starter set');
assert.ok(!world.visibleNames(agentB).includes('molbio_protein_props'), 'agent A\'s load did not leak to agent B');
await loader.execute({ toolboxes: ['plasmids'] }, { agent: agentB });
assert.ok(world.visibleNames(agentB).includes('molbio_plasmid_map'));
assert.ok(!world.visibleNames(agentA).includes('molbio_plasmid_map'), 'agent B\'s load did not leak to agent A');
assert.equal(agentA.filters.size, 1, 'one live mask per agent');
const filtersBefore = agentA.filters.size;
await loader.execute({ toolboxes: ['cloning'] }, { agent: agentA });
assert.equal(agentA.filters.size, 1, 'reloading replaces the old mask instead of stacking intersected masks');
assert.equal(filtersBefore, 1);
world.emit('agent/disposed', { agent: agentA });
assert.equal(agentA.filters.size, 0, 'agent disposal lifts its mask');

// an agent that does not see molbio tools (another preset) is never masked/noticed
const outsider = world.makeAgent({ notMolbio: true });
world.emit('agent/created', { agent: outsider, source: 'resume' });
assert.equal(outsider.injected.length, 0, 'a foreign agent gets no molbio notice');
assert.equal(outsider.filters.size, 0, 'a foreign agent gets no molbio mask');

// plugin unload: the effect cleanup lifts every remaining mask
world.cleanup();
assert.equal(agentB.filters.size, 0, 'plugin disposal lifts the remaining agent masks');

// ── 6. resume/fork resets to the starter set and injects a notice ───────────

const world2 = mount(OD);
const resumed = world2.makeAgent();
world2.emit('agent/created', { agent: resumed, source: 'resume' });
assert.equal(resumed.injected.length, 1, 'a resumed agent is told to reload its toolboxes');
assert.match(resumed.injected[0].content[0].text, /initial molbio visibility/);
assert.match(resumed.injected[0].content[0].text, /molbio_toolbox/);
assert.equal(world2.visibleNames(resumed).length, 15, 'resume starts from the starter set again');

// DSH ordinary forks call createFromData(..., {mode:'create'}), whose
// agent/created source is 'startup'; the seeded session header is the signal
// that inherited history needs the same reload notice as a resume.
const forked = world2.makeAgent({ session: { header: { isSeeded: true } } });
world2.emit('agent/created', { agent: forked, source: 'startup' });
assert.equal(forked.injected.length, 1, 'a forked seeded agent is told to reload its toolboxes');
assert.match(forked.injected[0].content[0].text, /initial molbio visibility/);
assert.equal(world2.visibleNames(forked).length, 15, 'a fork starts from the configured initial visibility');

// existing agents at plugin load also get the starter mask
const prior = world2.makeAgent();
const world3 = mount(OD, { existingAgents: [prior] });
assert.equal(world3.visibleNames(prior).length, 15, 'an agent that already existed is masked at plugin load');

// ── 7. config: bare validateConfig is eager compat; shipped preset is zero-starter ─

assert.deepEqual(validateConfig(undefined), { toolLoading: 'eager', initialToolboxes: ['starter'], guidanceMode: 'legacy', prefetchMode: 'off' });
assert.deepEqual(validateConfig({ toolLoading: 'on-demand' }), { toolLoading: 'on-demand', initialToolboxes: ['starter'], guidanceMode: 'grouped', prefetchMode: 'off' });
assert.throws(() => validateConfig({ toolLoading: 'sometimes' }), /toolLoading/);
assert.throws(() => validateConfig({ initialToolboxes: ['no-such-box'] }), /initialToolboxes/);
assert.throws(() => validateConfig({ unknownKey: true }), /unknown key/);
assert.throws(() => validateConfig({ guidanceMode: 'weird' }), /guidanceMode/);
assert.throws(() => validateConfig({ toolLoading: 'on-demand', guidanceMode: 'legacy' }), /always uses grouped/);
assert.equal(validateConfig({ toolLoading: 'eager', guidanceMode: 'grouped' }).guidanceMode, 'grouped');
assert.deepEqual(Config['~standard'].validate({ toolLoading: 'on-demand' }).value, { toolLoading: 'on-demand', initialToolboxes: ['starter'], guidanceMode: 'grouped', prefetchMode: 'off' });
assert.ok(Config['~standard'].validate({ toolLoading: 'no' }).issues.length > 0);
assert.equal(validateConfig({ toolLoading: 'on-demand', prefetchMode: 'rule' }).prefetchMode, 'rule');
assert.equal(validateConfig({ toolLoading: 'on-demand', prefetchMode: 'tools' }).prefetchMode, 'tools');
assert.deepEqual(validateConfig({ toolLoading: 'on-demand', initialToolboxes: [], prefetchMode: 'tools' }).initialToolboxes, [], 'zero-starter may use an empty initialToolboxes array');
assert.throws(() => validateConfig({ toolLoading: 'on-demand', prefetchMode: 'maybe' }), /prefetchMode/);
assert.throws(() => validateConfig({ toolLoading: 'eager', prefetchMode: 'rule' }), /requires toolLoading "on-demand"/);
assert.throws(() => validateConfig({ toolLoading: 'eager', prefetchMode: 'tools' }), /requires toolLoading "on-demand"/);

const custom = mount({ toolLoading: 'on-demand', initialToolboxes: ['protein'] });
const customAgent = custom.makeAgent();
custom.emit('agent/created', { agent: customAgent, source: 'startup' });
assert.equal(custom.visibleNames(customAgent).length, 10, 'initialToolboxes replaces starter with that group + loader');
assert.ok(custom.visibleNames(customAgent).includes('molbio_protein_props'));
assert.ok(!custom.visibleNames(customAgent).includes('molbio_align'));

// ── 7c. opt-in inbox prefetch: before the next ToolStep, no loader message ───

{
  const offWorld = mount(OD);
  const offAgent = offWorld.makeAgent();
  offWorld.emit('agent/created', { agent: offAgent, source: 'startup' });
  offWorld.emit('agent/inbox/inserted', {
    agent: offAgent,
    message: { role: 'user', content: [{ type: 'text', text: 'Design a TaqMan MGB probe and its primers.' }], source: { kind: 'user' } },
  });
  assert.equal(offWorld.visibleNames(offAgent).length, 15, 'prefetch is off by default');

  const pfWorld = mount({ ...OD, prefetchMode: 'rule' });
  const pfAgent = pfWorld.makeAgent();
  pfWorld.emit('agent/created', { agent: pfAgent, source: 'startup' });
  const direct = (text, extra = {}) => ({ role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' }, ...extra });
  pfWorld.emit('agent/inbox/inserted', { agent: pfAgent, message: direct('Design a TaqMan MGB probe and its primers.') });
  let pfVisible = pfWorld.visibleNames(pfAgent);
  assert.equal(pfVisible.length, 21, 'prefetch reveals the six hidden primers tools (14 starter + loader + 6)');
  for (const name of membersByBox.get('primers')) assert.ok(pfVisible.includes(name), `${name} is prefetched`);
  assert.equal(pfAgent.injected.length, 0, 'prefetch injects no context message');
  assert.equal(pfAgent.filters.size, 1, 'prefetch replaces the mask rather than stacking another');
  const pfLoader = pfWorld.registered.find((definition) => definition.name === TOOLBOX_LOADER_NAME);
  const prefetchedAgain = await pfLoader.execute({ toolboxes: ['primers'] }, { agent: pfAgent });
  assert.deepEqual(prefetchedAgain.loaded, []);
  assert.deepEqual(prefetchedAgain.already_loaded, ['primers']);
  assert.equal(prefetchedAgain.loaded_tool_count, 20, 'the prefetched group is in the loaded set');

  pfWorld.emit('agent/inbox/inserted', {
    agent: pfAgent,
    message: { role: 'user', content: [{ type: 'text', text: 'PubMed abstracts about CRISPR.' }], source: { kind: 'molbio-toolbox' } },
  });
  assert.equal(pfWorld.visibleNames(pfAgent).length, 21, 'a non-user source is ignored (resume notices included)');
  pfWorld.emit('agent/inbox/inserted', { agent: pfAgent, message: { role: 'user', source: { kind: 'user' }, content: null } });
  assert.equal(pfWorld.visibleNames(pfAgent).length, 21, 'a malformed user message is a safe no-op');

  const other = pfWorld.makeAgent();
  pfWorld.emit('agent/created', { agent: other, source: 'startup' });
  pfWorld.emit('agent/inbox/inserted', { agent: other, message: direct('Design a TaqMan MGB probe and its primers.') });
  assert.equal(pfWorld.visibleNames(other).length, 21, 'each agent gets its own prediction');
  assert.ok(!pfWorld.visibleNames(other).includes('molbio_protein_props'), 'the second agent only gets its own generated group');
  pfWorld.emit('agent/inbox/inserted', { agent: pfAgent, message: direct('Give me the reverse-complement sequence and its GC content.') });
  assert.equal(pfWorld.visibleNames(pfAgent).length, 21, 'a starter-only user message does not overfetch');
  pfWorld.cleanup();
}

// ── 7d. zero-starter + concrete-tool prefetch: loader first, tools per message ─

{
  const zeroWorld = mount({ toolLoading: 'on-demand', initialToolboxes: [], prefetchMode: 'tools' });
  const zeroAgent = zeroWorld.makeAgent();
  zeroWorld.emit('agent/created', { agent: zeroAgent, source: 'startup' });
  assert.deepEqual(zeroWorld.visibleNames(zeroAgent), [TOOLBOX_LOADER_NAME], 'zero-starter starts with only the loader');
  const zeroLoader = zeroWorld.registered.find((definition) => definition.name === TOOLBOX_LOADER_NAME);
  assert.doesNotMatch(zeroLoader.guidance.text(), /The starter molbio tools are visible/, 'catalog text must not claim starter tools exist');

  const text = 'Give me the reverse-complement sequence and its GC content.';
  const predicted = predictTools(text);
  assert.deepEqual(predicted, ['molbio_reverse_complement', 'molbio_gc_content']);
  zeroWorld.emit('agent/inbox/inserted', {
    agent: zeroAgent,
    message: { role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } },
  });
  const zeroVisible = zeroWorld.visibleNames(zeroAgent);
  assert.equal(zeroVisible.length, 1 + predicted.length, 'zero-starter prefetch reveals only predicted concrete tools + loader');
  for (const name of predicted) assert.ok(zeroVisible.includes(name), `${name} is prefetched`);
  assert.ok(!zeroVisible.includes('molbio_translate'), 'an unpredicted starter stays hidden');
  assert.ok(!zeroVisible.includes('molbio_restriction_sites'), 'an unpredicted hidden tool stays hidden');
  assert.equal(zeroAgent.injected.length, 0, 'tool prefetch injects no context message');
  assert.equal(zeroAgent.filters.size, 1, 'tool prefetch keeps one live mask');

  const partial = await zeroLoader.execute({ toolboxes: ['sequence'] }, { agent: zeroAgent });
  assert.deepEqual(partial.loaded, ['sequence'], 'a partially prefetched group is not treated as fully loaded');
  assert.deepEqual(partial.already_loaded, []);
  assert.equal(partial.loaded_tool_count, membersByBox.get('sequence').length, 'loading completes the sequence group');
  assert.equal(zeroWorld.visibleNames(zeroAgent).length, membersByBox.get('sequence').length + 1, 'whole sequence group + loader visible');
  assert.ok(zeroWorld.visibleNames(zeroAgent).includes('molbio_translate'));
  assert.ok(!zeroWorld.visibleNames(zeroAgent).includes('molbio_protein_props'), 'other groups remain hidden');

  const zeroResume = zeroWorld.makeAgent();
  zeroWorld.emit('agent/created', { agent: zeroResume, source: 'resume' });
  assert.deepEqual(zeroWorld.visibleNames(zeroResume), [TOOLBOX_LOADER_NAME], 'zero-starter resume returns to loader only');
  assert.match(zeroResume.injected[0].content[0].text, /initial molbio visibility/);

  // DSH initializes an agent by restoreInterrupted() (which emits inserted)
  // BEFORE announcing agent/created. The prefetch state therefore does not
  // exist yet when that event fires; attach() must replay pending direct
  // user messages from the inbox so the restored turn still gets its tools.
  const restoredText = 'Design a TaqMan MGB probe and its primers.';
  const restoredMessage = {
    role: 'user',
    content: [{ type: 'text', text: restoredText }],
    source: { kind: 'user' },
  };
  const restoredExpected = predictTools(restoredText);
  assert.ok(restoredExpected.length > 0, 'the restored-message fixture predicts a tool');
  const zeroRestored = zeroWorld.makeAgent({ inbox: { nextStep: [], nextTurn: [restoredMessage] } });
  zeroWorld.emit('agent/inbox/inserted', { agent: zeroRestored, message: restoredMessage });
  zeroWorld.emit('agent/created', { agent: zeroRestored, source: 'resume' });
  const restoredVisible = zeroWorld.visibleNames(zeroRestored);
  assert.equal(restoredVisible.length, 1 + restoredExpected.length, 'the restored pending message is prefetched at attach');
  for (const name of restoredExpected) assert.ok(restoredVisible.includes(name), `${name} is prefetched for the restored turn`);
  assert.equal(zeroRestored.injected.length, 1, 'the resume notice is still queued');
  zeroWorld.cleanup();
}

// eager (no config) keeps the original single section and the 73 definitions only
const eagerDefs = [];
const eagerSections = [];
plugin.apply({ systemPrompt: { section(s) { eagerSections.push(s); } }, get() { return undefined; }, tools: { register(d) { eagerDefs.push(d); } } });
assert.equal(eagerDefs.length, 73, 'the eager default has no loader and the original 73 tools');
assert.equal(eagerSections.length, 1);
assert.ok(eagerSections[0].text.includes('## Route by question'), 'eager keeps the original prompt text');

// ── 7b. arm B: eager visibility with the grouped guidance layout ───────────

{
  const bDefs = [];
  const bSections = [];
  plugin.apply({
    systemPrompt: { section(section) { bSections.push(section); } },
    get() { return undefined; },
    tools: { register(definition) { bDefs.push(definition); } },
  }, { toolLoading: 'eager', guidanceMode: 'grouped' });
  assert.equal(bDefs.length, 73, 'arm B registers the 73 tools and no loader');
  assert.equal(bSections.length, 1);
  assert.ok(!bSections[0].text.includes('## Route by question'), 'arm B moves Route out of the global section');
  assert.ok(bDefs.every((definition) => definition.guidance !== undefined), 'arm B attaches group guidance to every tool');
  assert.equal(new Set(bDefs.map((definition) => definition.guidance)).size, 10, 'arm B shares one guidance object per toolbox');
  for (const box of TOOLBOXES) {
    const group = bDefs.filter((definition) => definition.guidance.section.endsWith(`:${box.id}`));
    assert.equal(group.length, membersByBox.get(box.id).length);
    assert.equal(group[0].guidance.text(membersByBox.get(box.id).sort()), box.guidance, 'arm B renders each fully-visible group guidance');
  }
}

// ── 8. loading all ten toolboxes makes all 73 domain tools visible again ───

{
  const world4 = mount(OD);
  const all = world4.makeAgent();
  world4.emit('agent/created', { agent: all, source: 'startup' });
  const loader4 = world4.registered.find((definition) => definition.name === TOOLBOX_LOADER_NAME);
  const result = await loader4.execute({ toolboxes: TOOLBOXES.map((box) => box.id) }, { agent: all });
  assert.deepEqual(result.loaded, TOOLBOXES.map((box) => box.id), 'all ten toolbox ids can be loaded in one call');
  assert.equal(result.loaded_tool_count, 73);
  assert.equal(world4.visibleNames(all).length, 74, 'all 73 domain tools + the loader are visible');
  for (const entry of entries) assert.ok(world4.visibleNames(all).includes(entry.definition.name), `${entry.definition.name} is reachable after loading all toolboxes`);
  const repeat = await loader4.execute({ toolboxes: TOOLBOXES.map((box) => box.id) }, { agent: all });
  assert.deepEqual(repeat.loaded, []);
  assert.equal(repeat.already_loaded.length, 10);
  assert.equal(repeat.loaded_tool_count, 73);
}

console.log(`toolboxes OK: ${TOOLBOXES.length} boxes, ${entries.length} tools, ${STARTER_TOOL_NAMES.length} starter, initial payload ${initialPayload} chars`);
