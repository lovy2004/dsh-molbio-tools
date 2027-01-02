// Regression checks for a preset switch that enters molbio-lab without a fresh
// agent/created (audit H13). DSH's agentPresets.select binds an already-created
// agent to the preset's standing scope and then emits a global `tools/change`;
// the plugin was applied at profile start, when no agent existed. Without the
// tools/change/inbox reconciliation every molbio tool stayed visible and the
// prefetch state never existed until the model called the loader.
import assert from 'node:assert/strict';
import * as plugin from '../index.mjs';
import { createToolEntries } from '../tools/registry.mjs';
import { STARTER_TOOL_NAMES, TOOLBOXES, TOOLBOX_LOADER_NAME } from '../tools/toolboxes.mjs';
import { predictTools } from '../tools/prefetch.mjs';

const entries = createToolEntries({});
assert.equal(entries.length, 75, 'the 75 domain tools are registered');
const membersByBox = new Map(TOOLBOXES.map((box) => [box.id, entries.filter((entry) => entry.toolbox === box.id).map((entry) => entry.definition.name)]));

// Mirrors test/toolboxes.mjs, plus the two DSH behaviours this fix depends on:
// `agent.ctx.tools.restrict()` itself emits `tools/change` synchronously, and a
// disposed agent leaves the registry before `agent/disposed` is delivered.
function mount(config, options = {}) {
  const registered = [];
  const sections = [];
  const listeners = new Map();
  const cleanups = [];
  const agents = [...(options.existingAgents ?? [])];
  let listError;
  const emit = (name, payload) => { for (const listener of listeners.get(name) ?? []) listener(payload); };
  const restrictEmitsChange = options.restrictEmitsChange !== false;
  function makeAgent(extra = {}) {
    const filters = new Set();
    const injected = [];
    const agent = {
      injected,
      filters,
      ...extra,
      inject(message) { injected.push(message); },
    };
    agent.ctx = { tools: { restrict(filter) {
      if (agent.restrictError) throw new Error('restrict failed');
      assert.ok(Array.isArray(filter.deny), 'the mask uses deny');
      const entry = { filter };
      filters.add(entry);
      if (restrictEmitsChange) emit('tools/change');
      return () => { filters.delete(entry); if (restrictEmitsChange) emit('tools/change'); };
    } } };
    agents.push(agent);
    return agent;
  }
  const ctx = {
    systemPrompt: { section(section) { sections.push(section); } },
    logger: { warn() {} },
    get(name) { return name === 'agents' ? { list() { if (listError !== undefined) throw listError; return agents; } } : undefined; },
    tools: {
      register(definition) { registered.push(definition); },
      getAll(agent) {
        if (typeof agent?.getAllError === 'function') throw agent.getAllError();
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
  const visibleNames = (agent) => ctx.tools.getAll(agent).map((definition) => definition.name);
  const cleanup = () => { for (const dispose of cleanups) dispose(); };
  const retire = (agent) => {
    const index = agents.indexOf(agent);
    if (index >= 0) agents.splice(index, 1);
    emit('agent/disposed', { agent });
  };
  return { ctx, registered, sections, makeAgent, emit, visibleNames, cleanup, retire, agents, setListError(error) { listError = error; } };
}

// The shipped molbio-lab config: 0-starter + concrete-tool prefetch.
const SHIPPED = { toolLoading: 'on-demand', initialToolboxes: [], prefetchMode: 'tools' };
// prefetchMode defaults to off: verification that the mask does not depend on it.
const STARTER = { toolLoading: 'on-demand', initialToolboxes: ['starter'] };
const PREFETCH_TEXT = 'Give me the reverse-complement sequence and its GC content.';
const predicted = predictTools(PREFETCH_TEXT);
assert.deepEqual(predicted, ['molbio_reverse_complement', 'molbio_gc_content'], 'the fixture predicts concrete tools');
const direct = (text) => ({ role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } });

// ── 1. select: registry join + tools/change, with no agent/created ───────────

{
  const world = mount(SHIPPED);
  assert.equal(world.agents.length, 0, 'the plugin applies before any agent exists');
  assert.equal(world.registered.length, 76, 'the standing preset registered the 75 tools and the loader');
  const loader = world.registered.find((definition) => definition.name === TOOLBOX_LOADER_NAME);
  // What select() does: the agent already exists elsewhere and is now bound to
  // this preset's scope; getAll(agent) sees the molbio tools but agent/created
  // is never re-delivered.
  const selected = world.makeAgent();
  assert.equal(world.visibleNames(selected).length, 76, 'before select the mock exposes every molbio tool');
  world.emit('tools/change');
  assert.deepEqual(world.visibleNames(selected), [TOOLBOX_LOADER_NAME], 'select attaches on-demand state: only the loader is visible before the first message (not 75 tools)');
  assert.equal(selected.filters.size, 1, 'select installs exactly one mask');
  assert.equal(selected.injected.length, 0, 'select is not a resume: no notice is injected');

  // First user message: prefetch works from the state select installed.
  world.emit('agent/inbox/inserted', { agent: selected, message: direct(PREFETCH_TEXT) });
  let visible = world.visibleNames(selected);
  assert.equal(visible.length, 1 + predicted.length, 'the first message prefetches instead of exposing all 75 tools');
  for (const name of predicted) assert.ok(visible.includes(name), `${name} is prefetched after select`);
  assert.ok(!visible.includes('molbio_translate'), 'an unpredicted starter tool stays hidden');
  assert.ok(!visible.includes('molbio_restriction_sites'), 'an unpredicted hidden tool stays hidden');
  assert.equal(visible.filter((name) => name === TOOLBOX_LOADER_NAME).length, 1, 'the loader stays visible');
  assert.equal(selected.filters.size, 1, 'prefetch replaces the mask instead of stacking another');
  assert.equal(selected.injected.length, 0, 'prefetch never injects a notice');

  // The loader still loads from that prefetched state.
  const first = await loader.execute({ toolboxes: ['protein'] }, { agent: selected });
  assert.deepEqual(first.loaded, ['protein'], 'the loader works after select');
  assert.deepEqual(first.already_loaded, []);
  visible = world.visibleNames(selected);
  for (const name of membersByBox.get('protein')) assert.ok(visible.includes(name), `${name} becomes visible after the load`);
  assert.equal(first.loaded_tool_count, visible.filter((name) => name !== TOOLBOX_LOADER_NAME).length, 'loaded_tool_count reports the visible domain tools');
  assert.equal(selected.filters.size, 1, 'loading keeps one live mask');
  world.cleanup();
  assert.equal(selected.filters.size, 0, 'plugin disposal lifts the selected agent mask');
}

// ── 2. inbox fallback: insert alone attaches a state-less owned agent ───────

{
  const world = mount(SHIPPED);
  const agent = world.makeAgent();
  // No agent/created and no tools/change at all: only the first message.
  world.emit('agent/inbox/inserted', { agent, message: direct(PREFETCH_TEXT) });
  const visible = world.visibleNames(agent);
  assert.equal(visible.length, 1 + predicted.length, 'an inbox insert attaches a state-less owned agent before prefetching');
  for (const name of predicted) assert.ok(visible.includes(name), `${name} is prefetched without any prior event`);
  assert.ok(!visible.includes('molbio_translate'), 'unrelated starter tools stay hidden');
  assert.equal(agent.filters.size, 1, 'the inbox fallback installs one mask');
  assert.equal(agent.injected.length, 0, 'the inbox fallback injects no notice');

  // The deferred agent/created announcement still queues its resume notice.
  world.emit('agent/created', { agent, source: 'resume' });
  assert.equal(agent.injected.length, 1, 'agent/created after an inbox attach still queues the resume notice');
  assert.match(agent.injected[0].content[0].text, /initial molbio visibility/);
  assert.equal(world.visibleNames(agent).length, 1 + predicted.length, 'the deferred announcement does not reset loaded visibility');
  assert.equal(agent.filters.size, 1, 'the deferred announcement does not stack masks');
  world.cleanup();
}

// ── 3. prefetch off: select/the first message still install the mask ─────────

{
  const world = mount(STARTER);
  const agent = world.makeAgent();
  world.emit('tools/change');
  let visible = world.visibleNames(agent);
  assert.equal(visible.length, 15, 'select masks a prefetch-off agent (14 starter + loader)');
  for (const name of STARTER_TOOL_NAMES) assert.ok(visible.includes(name), `starter ${name} stays visible`);
  world.emit('agent/inbox/inserted', { agent, message: direct(PREFETCH_TEXT) });
  assert.equal(world.visibleNames(agent).length, 15, 'prefetch off reveals nothing extra from the message');
  assert.equal(agent.filters.size, 1, 'one live mask after select + message');
  world.cleanup();

  const world2 = mount(STARTER);
  const agent2 = world2.makeAgent();
  world2.emit('agent/inbox/inserted', { agent: agent2, message: direct(PREFETCH_TEXT) });
  assert.equal(world2.visibleNames(agent2).length, 15, 'the inbox insert alone installs the on-demand state with prefetch off');
  assert.equal(agent2.filters.size, 1, 'one live mask from the inbox fallback');
  world2.cleanup();
}

// ── 4. pending inbox messages are replayed when select attaches ──────────────

{
  const world = mount(SHIPPED);
  const pending = direct(PREFETCH_TEXT);
  const agent = world.makeAgent({ inbox: { nextStep: [], nextTurn: [pending] } });
  world.emit('tools/change');
  const visible = world.visibleNames(agent);
  assert.equal(visible.length, 1 + predicted.length, 'pending inbox work is prefetched when select attaches the agent');
  for (const name of predicted) assert.ok(visible.includes(name), `${name} is prefetched from the pending inbox message`);
  assert.equal(agent.injected.length, 0, 'select replay injects no notice');
  assert.equal(agent.filters.size, 1, 'select replay keeps one live mask');
  world.cleanup();
}

// ── 5. agent/created, resume and fork semantics are unchanged ────────────────

{
  const world = mount(SHIPPED);
  const fresh = world.makeAgent();
  world.emit('agent/created', { agent: fresh, source: 'startup' });
  assert.deepEqual(world.visibleNames(fresh), [TOOLBOX_LOADER_NAME], 'a fresh agent starts at the configured initial visibility');
  assert.equal(fresh.injected.length, 0, 'a fresh agent gets no resume notice');

  const resumed = world.makeAgent();
  world.emit('agent/created', { agent: resumed, source: 'resume' });
  assert.equal(resumed.injected.length, 1, 'a resumed agent is told to reload its toolboxes');
  assert.match(resumed.injected[0].content[0].text, /initial molbio visibility/);
  assert.deepEqual(world.visibleNames(resumed), [TOOLBOX_LOADER_NAME], 'resume starts from the configured initial visibility');

  const forked = world.makeAgent({ session: { header: { isSeeded: true } } });
  world.emit('agent/created', { agent: forked, source: 'startup' });
  assert.equal(forked.injected.length, 1, 'a seeded fork still gets the resume notice');

  // A foreign agent is never masked or noticed.
  const outsider = world.makeAgent({ notMolbio: true });
  world.emit('agent/created', { agent: outsider, source: 'resume' });
  assert.equal(outsider.filters.size, 0, 'a foreign agent gets no mask');
  assert.equal(outsider.injected.length, 0, 'a foreign agent gets no notice');
  world.emit('tools/change');
  assert.equal(outsider.filters.size, 0, 'tools/change never masks a foreign agent');
  world.cleanup();
}

// ── 6. tools/change before the creation announcement defers the notice ───────

{
  const world = mount(SHIPPED);
  // DSH enters an agent in the registry before announce(agent/created); a
  // tools/change emitted in that window must still leave the announcement due.
  const resumed = world.makeAgent();
  world.emit('tools/change');
  assert.deepEqual(world.visibleNames(resumed), [TOOLBOX_LOADER_NAME], 'reconciliation attaches the agent before its creation is announced');
  assert.equal(resumed.injected.length, 0, 'reconciliation itself is not the creation announcement');
  world.emit('agent/created', { agent: resumed, source: 'resume' });
  assert.equal(resumed.injected.length, 1, 'the deferred agent/created still queues the resume notice');
  assert.match(resumed.injected[0].content[0].text, /initial molbio visibility/);
  assert.deepEqual(world.visibleNames(resumed), [TOOLBOX_LOADER_NAME], 'the deferred announcement leaves the initial visibility intact');
  assert.equal(resumed.filters.size, 1, 'the deferred announcement does not stack masks');
  world.cleanup();
}

// ── 7. repeated tools/change, reentrancy, disposal and failures ───────────────

{
  const world = mount(SHIPPED);
  const agent = world.makeAgent();
  // restrict() emits tools/change synchronously in DSH; reconciliation must
  // not recurse or stack a second mask.
  world.emit('tools/change');
  assert.equal(world.visibleNames(agent).length, 1, 'select masks the agent');
  for (let index = 0; index < 4; index += 1) world.emit('tools/change');
  assert.equal(agent.filters.size, 1, 'repeated tools/change never stacks masks');
  assert.equal(world.visibleNames(agent).length, 1, 'repeated tools/change never changes the attached state');
  assert.equal(agent.injected.length, 0, 'repeated tools/change never injects notices');

  // Disposal removes the agent from the registry before the event; a later
  // tools/change must not touch the dead agent.
  world.retire(agent);
  assert.equal(agent.filters.size, 0, 'disposal lifts the mask');
  world.setListError(undefined);
  world.emit('tools/change');
  assert.equal(agent.filters.size, 0, 'tools/change does not re-mask a disposed agent');

  // A failing mask is contained (tools/change must never throw) and leaves no
  // half-attached state, so a later notification can retry.
  const broken = world.makeAgent({ restrictError: true });
  assert.doesNotThrow(() => world.emit('tools/change'), 'tools/change contains a failing mask');
  assert.equal(broken.filters.size, 0, 'the failing mask did not attach');
  broken.restrictError = false;
  world.emit('tools/change');
  assert.equal(broken.filters.size, 1, 'a later tools/change retries the mask after a failure');
  assert.equal(world.visibleNames(broken).length, 1, 'the retried agent is masked');

  // A registry without a usable list does not break the observer either.
  world.setListError(new Error('registry unavailable'));
  assert.doesNotThrow(() => world.emit('tools/change'), 'tools/change contains an unavailable registry');
  world.cleanup();
}

// ── 8. Low: agent/created contains a failing mask; subagent task messages prefetch ──
{
  const world = mount(SHIPPED);
  const broken = world.makeAgent({ restrictError: true });
  assert.doesNotThrow(() => world.emit('agent/created', { agent: broken, source: 'startup' }), 'agent/created must not fail agent creation when restrict throws');
  assert.equal(broken.filters.size, 0, 'the failing mask leaves no half-attached state');
  broken.restrictError = false;
  world.emit('tools/change');
  assert.equal(broken.filters.size, 1, 'a later reconciliation retries the mask');

  const sub = world.makeAgent();
  world.emit('agent/created', { agent: sub, source: 'startup' });
  assert.equal(sub.filters.size, 1, 'the subagent starts masked');
  const task = { role: 'user', content: [{ type: 'text', text: PREFETCH_TEXT }], source: { kind: 'agent-message' } };
  world.emit('agent/inbox/inserted', { agent: sub, message: task });
  const visible = world.visibleNames(sub);
  for (const name of predicted) assert.ok(visible.includes(name), `${name} is prefetched for a subagent task message`);
  world.cleanup();
}

console.log(`stability-toolbox OK: select reconciliation, inbox fallback, prefetch (${predicted.length} tools), lifecycle preserved`);
