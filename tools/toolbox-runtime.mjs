// dsh-molbio-tools/tools/toolbox-runtime.mjs — on-demand toolbox loading.
//
// Every molbio tool is still REGISTERED (so definitions, schemas and behaviour
// are unchanged); visibility is enforced with a per-agent `ctx.tools.restrict`
// deny mask. The loader adds a toolbox to that agent's mask. Loads are
// cumulative; nothing is ever removed because deepseek-flash's toolUpdate is
// addition-only. Agent state is in memory: a resumed/forked agent starts from
// the starter set again, exactly like the harness's own MCP on-demand loader.

import { randomUUID } from 'node:crypto';
import { MolbioInputError } from '../lib.mjs';
import { GROUPED_PROMPT_SECTION, ON_DEMAND_PROMPT_SECTION } from '../prompt.mjs';
import { define } from './toolkit.mjs';
import { predictToolboxes, predictTools } from './prefetch.mjs';
import {
  STARTER_TOOL_NAMES,
  TOOLBOXES,
  TOOLBOX_LOADER_NAME,
  groupGuidance,
  toolboxCatalogText,
  toolboxGuidanceSection,
} from './toolboxes.mjs';
import { createToolEntries } from './registry.mjs';

const RESUME_NOTICE = 'This resumed session starts from its initial molbio visibility; previously loaded toolboxes are not active. Call molbio_toolbox to load any toolbox you need.';

const LOADER_DESCRIPTION = 'Load a molecular-biology toolbox by id when the molbio_* tool you need is not in your current tool list. The guidance catalog lists every toolbox id, title and purpose. Loading adds that toolbox for this agent from the next model step — never the same response — and loads are cumulative until the agent ends. Any unknown id rejects the whole call with the valid ids. Example: {"toolboxes":["protein"]}.';

function resumeMessage() {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: RESUME_NOTICE }],
    source: { kind: 'molbio-toolbox', form: 'notice', summary: 'Molbio toolboxes reset to the starter set' },
  };
}

/**
 * Arm B: eager visibility (all 73 tools, no loader, no masks) but the grouped
 * guidance layout. The global section has no Route block; each toolbox's Route
 * text is a shared MCP_SERVERS guidance section (all groups are fully visible).
 */
export function applyEagerGrouped(ctx) {
  ctx.systemPrompt.section({
    name: 'tool:molbio',
    order: 110,
    text: GROUPED_PROMPT_SECTION,
  });
  const entries = createToolEntries(ctx);
  const membersByToolbox = new Map(TOOLBOXES.map((box) => [box.id, []]));
  for (const { toolbox, definition } of entries) {
    const members = membersByToolbox.get(toolbox);
    if (members === undefined) throw new Error(`molbio toolbox: registry names unknown toolbox "${toolbox}" for ${definition.name}`);
    members.push(definition);
  }
  for (const box of TOOLBOXES) {
    if (membersByToolbox.get(box.id).length === 0) throw new Error(`molbio toolbox "${box.id}" has no tools`);
  }
  const allNames = entries.map((entry) => entry.definition.name);
  if (new Set(allNames).size !== allNames.length) throw new Error('molbio toolbox: a tool name is defined more than once');
  TOOLBOXES.forEach((box, index) => {
    const guidance = groupGuidance(box, membersByToolbox.get(box.id).map((definition) => definition.name), index + 1);
    for (const definition of membersByToolbox.get(box.id)) definition.guidance = guidance;
  });
  for (const { definition } of entries) ctx.tools.register(definition);
  return entries.length;
}

/**
 * Install the on-demand mode: the global prompt (no Route block), the shared
 * per-toolbox guidance, the loader tool, and the per-agent visibility masks.
 *
 * @param ctx the plugin context (agent-scoped scope of this preset).
 * @param {{toolLoading: 'eager'|'on-demand', initialToolboxes: string[], prefetchMode: 'off'|'rule'|'tools'}} settings
 */
export function applyOnDemand(ctx, settings) {
  ctx.systemPrompt.section({
    name: 'tool:molbio',
    order: 110,
    text: ON_DEMAND_PROMPT_SECTION,
  });

  const entries = createToolEntries(ctx);
  const membersByToolbox = new Map(TOOLBOXES.map((box) => [box.id, []]));
  for (const { toolbox, definition } of entries) {
    const members = membersByToolbox.get(toolbox);
    if (members === undefined) throw new Error(`molbio toolbox: registry names unknown toolbox "${toolbox}" for ${definition.name}`);
    members.push(definition);
  }
  for (const box of TOOLBOXES) {
    if (membersByToolbox.get(box.id).length === 0) throw new Error(`molbio toolbox "${box.id}" has no tools`);
  }

  const allNames = entries.map((entry) => entry.definition.name);
  const allNameSet = new Set(allNames);
  if (allNameSet.size !== allNames.length) throw new Error('molbio toolbox: a tool name is defined more than once');
  if (new Set(TOOLBOXES.map((box) => box.id)).size !== TOOLBOXES.length) throw new Error('molbio toolbox: duplicate toolbox id');
  for (const name of STARTER_TOOL_NAMES) {
    if (!allNameSet.has(name)) throw new Error(`molbio starter tool "${name}" is not a registered tool`);
  }

  const counts = new Map(TOOLBOXES.map((box) => [box.id, membersByToolbox.get(box.id).length]));
  const toolboxById = new Map(TOOLBOXES.map((box) => [box.id, box]));

  // One guidance object per toolbox, shared verbatim by every member: DSH keeps
  // the last registration's definition for a shared section, so a per-tool
  // closure would be a subtle divergence.  text(visibleNames) filters each topic
  // line and member list to the tools currently visible — a partially visible
  // starter group must never advertise a tool that its agent cannot call.
  TOOLBOXES.forEach((box, index) => {
    const guidance = groupGuidance(box, membersByToolbox.get(box.id).map((definition) => definition.name), index + 1);
    for (const definition of membersByToolbox.get(box.id)) definition.guidance = guidance;
  });

  const initialVisible = new Set();
  const initialLoaded = new Set();
  for (const id of settings.initialToolboxes) {
    if (id === 'starter') {
      for (const name of STARTER_TOOL_NAMES) initialVisible.add(name);
    } else {
      initialLoaded.add(id);
      for (const definition of membersByToolbox.get(id)) initialVisible.add(definition.name);
    }
  }

  /** agent -> { visible: Set<name>, loaded: Set<toolboxId>, mask: (()=>void)|undefined } */
  const states = new Map();

  function refreshMask(agent, state) {
    const hidden = allNames.filter((name) => !state.visible.has(name));
    const old = state.mask;
    state.mask = undefined;
    if (typeof old === 'function') old();
    if (hidden.length > 0) state.mask = agent.ctx.tools.restrict({ deny: hidden });
  }

  /** Reveal the requested groups for one agent; no loader call or message. */
  function revealToolboxes(agent, state, ids) {
    const fresh = [...new Set(ids)].filter((id) => !state.loaded.has(id));
    if (fresh.length === 0) return [];
    const previousVisible = state.visible;
    const previousLoaded = new Set(state.loaded);
    const nextVisible = new Set(state.visible);
    for (const id of fresh) for (const definition of membersByToolbox.get(id)) nextVisible.add(definition.name);
    state.visible = nextVisible;
    for (const id of fresh) state.loaded.add(id);
    try {
      refreshMask(agent, state);
    } catch (error) {
      state.visible = previousVisible;
      state.loaded = previousLoaded;
      try { refreshMask(agent, state); } catch { /* keep the original error */ }
      throw error;
    }
    return fresh;
  }

  /** Reveal concrete tools for one agent without pretending the whole group is loaded. */
  function revealToolNames(agent, state, names) {
    const fresh = [...new Set(names)].filter((name) => allNameSet.has(name) && !state.visible.has(name));
    if (fresh.length === 0) return [];
    const previousVisible = state.visible;
    const nextVisible = new Set(state.visible);
    for (const name of fresh) nextVisible.add(name);
    state.visible = nextVisible;
    try {
      refreshMask(agent, state);
    } catch (error) {
      state.visible = previousVisible;
      try { refreshMask(agent, state); } catch { /* keep the original error */ }
      throw error;
    }
    return fresh;
  }

  /** Direct user messages still waiting in the agent's durable inbox. */
  function pendingInboxMessages(agent) {
    const inbox = agent?.inbox;
    if (inbox === undefined || inbox === null) return [];
    return [...(inbox.nextStep ?? []), ...(inbox.nextTurn ?? [])];
  }

  function attach(agent, announce) {
    const existing = states.get(agent);
    if (existing !== undefined) return existing;
    const state = { visible: new Set(initialVisible), loaded: new Set(initialLoaded), mask: undefined };
    states.set(agent, state);
    refreshMask(agent, state);
    // DSH restores interrupted inbox work before it announces agent/created.
    // Those inserted notifications arrive while no state exists, so replay the
    // pending direct user messages here instead of losing their prefetch.
    for (const message of pendingInboxMessages(agent)) prefetchFromMessage(agent, message);
    if (announce) {
      try {
        agent.inject(resumeMessage());
      } catch (error) {
        try { ctx.logger?.warn?.(`molbio-toolbox: could not queue the resumed-session notice: ${String(error)}`); } catch { /* logger is optional */ }
      }
    }
    return state;
  }

  function loadToolboxes(agent, requestedIds) {
    if (agent === undefined || agent === null) throw new MolbioInputError('molbio_toolbox requires an agent');
    const state = states.get(agent) ?? attach(agent, false);
    const requested = [...new Set(requestedIds)];
    const unknown = requested.filter((id) => !toolboxById.has(id));
    if (unknown.length > 0) {
      throw new MolbioInputError(`unknown toolbox id${unknown.length > 1 ? 's' : ''} ${unknown.map((id) => JSON.stringify(id)).join(', ')}; valid ids: ${TOOLBOXES.map((box) => box.id).join(', ')}`);
    }
    const loaded = [];
    const alreadyLoaded = [];
    for (const id of requested) (state.loaded.has(id) ? alreadyLoaded : loaded).push(id);
    if (loaded.length > 0) revealToolboxes(agent, state, loaded);
    const note = loaded.length > 0
      ? 'The newly loaded tools become callable from the next model step; they are not available in this same response.'
      : 'No change: these toolboxes were already loaded.';
    return { loaded, already_loaded: alreadyLoaded, loaded_tool_count: state.visible.size, note };
  }

  const loader = define({
    safe: false,
    name: TOOLBOX_LOADER_NAME,
    description: LOADER_DESCRIPTION,
    parameters: {
      type: 'object',
      required: ['toolboxes'],
      properties: {
        toolboxes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Toolbox ids to load, exactly as the molbio_toolbox guidance catalog lists them (for example ["protein"]).',
        },
      },
    },
    outputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['loaded', 'already_loaded', 'loaded_tool_count', 'note'],
      properties: {
        loaded: { type: 'array', items: { type: 'string' } },
        already_loaded: { type: 'array', items: { type: 'string' } },
        loaded_tool_count: { type: 'integer' },
        note: { type: 'string' },
      },
    },
    render(value) {
      const lines = [];
      if (value.loaded.length > 0) lines.push(`Loaded toolbox${value.loaded.length > 1 ? 'es' : ''}: ${value.loaded.join(', ')} (${value.loaded_tool_count} molbio tools are now visible).`);
      if (value.already_loaded.length > 0) lines.push(`Already loaded: ${value.already_loaded.join(', ')}.`);
      lines.push(value.note);
      return lines.join('\n');
    },
    async execute(args, exec) {
      if (!Array.isArray(args.toolboxes) || args.toolboxes.length === 0) {
        throw new MolbioInputError('molbio_toolbox needs a non-empty toolboxes array of toolbox ids');
      }
      return loadToolboxes(exec?.agent, args.toolboxes);
    },
  });
  loader.guidance = {
    section: toolboxGuidanceSection(0, 'loader'),
    order: 'MCP_SERVERS',
    text: () => toolboxCatalogText(counts),
  };

  for (const { definition } of entries) ctx.tools.register(definition);
  ctx.tools.register(loader);

  // Everything below is live-agent wiring. In the real DSH the plugin context
  // is a child of the preset's standing scope, so these listeners see exactly
  // this preset's agents (events flow up the scope chain). The explicit
  // getAll(agent) check also makes the module safe under a global listener.
  const canQuery = typeof ctx.tools.getAll === 'function';
  function ownsAgent(agent) {
    if (!canQuery) return true;
    try {
      const visible = ctx.tools.getAll(agent);
      return Array.isArray(visible) && visible.some((definition) => allNameSet.has(definition.name));
    } catch {
      return false;
    }
  }

  function messageText(message) {
    const content = message?.content;
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content
      .filter((block) => block?.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n');
  }

  // An inbox message is inserted before the next ToolStep is captured. This is
  // the only safe point to reveal predicted boxes: agent/pre-step runs after
  // the step's ToolStep (and therefore its tool declarations) is already fixed.
  // A prefetched box is ordinary visible state for this agent -- no loader call
  // or synthetic message is involved. Only direct, human-authored user
  // messages qualify; notices, tool results and plugin contexts never do.
  function prefetchFromMessage(agent, message) {
    if (settings.prefetchMode !== 'rule' && settings.prefetchMode !== 'tools') return [];
    const state = states.get(agent);
    if (state === undefined) return [];
    if (message?.role !== 'user' || message?.source?.kind !== 'user') return [];
    const text = messageText(message);
    if (text === '') return [];
    try {
      if (settings.prefetchMode === 'tools') return revealToolNames(agent, state, predictTools(text));
      return revealToolboxes(agent, state, predictToolboxes(text));
    } catch (error) {
      try { ctx.logger?.warn?.(`molbio-toolbox: prefetch failed: ${String(error)}`); } catch { /* logger is optional */ }
      return [];
    }
  }

  const disposers = [];
  if (typeof ctx.on === 'function') {
    disposers.push(ctx.on('agent/created', ({ agent, source }) => {
      if (!ownsAgent(agent)) return;
      // Ordinary DSH forks enter through createFromData() with mode:'create',
      // which announces `source: 'startup'`. The inherited prefix is the only
      // reliable signal that this is not a fresh conversation.
      attach(agent, source !== 'startup' || agent?.session?.header?.isSeeded === true);
    }));
    disposers.push(ctx.on('agent/disposed', ({ agent }) => {
      const state = states.get(agent);
      if (state === undefined) return;
      states.delete(agent);
      try { if (typeof state.mask === 'function') state.mask(); } catch { /* agent teardown owns it now */ }
    }));
    if (settings.prefetchMode === 'rule' || settings.prefetchMode === 'tools') {
      disposers.push(ctx.on('agent/inbox/inserted', ({ agent, message }) => {
        prefetchFromMessage(agent, message);
      }));
    }
  }

  // Agents that already exist when this plugin is (re)loaded must get the mask
  // too: their agent/created event has already been delivered.
  let agents = [];
  try {
    const registry = typeof ctx.get === 'function' ? ctx.get('agents') : ctx.agents;
    if (registry !== undefined && typeof registry.list === 'function') agents = registry.list();
  } catch { /* no agent registry in this composition */ }
  for (const agent of agents) {
    try {
      if (ownsAgent(agent)) attach(agent, false);
    } catch (error) {
      try { ctx.logger?.warn?.(`molbio-toolbox: could not mask an existing agent: ${String(error)}`); } catch { /* ignore */ }
    }
  }

  const cleanup = () => {
    for (const state of states.values()) {
      try { if (typeof state.mask === 'function') state.mask(); } catch { /* already disposed */ }
    }
    states.clear();
    for (const dispose of disposers) {
      try { if (typeof dispose === 'function') dispose(); } catch { /* ignore */ }
    }
    disposers.length = 0;
  };
  try {
    if (typeof ctx.effect === 'function') ctx.effect(() => cleanup, 'molbio: toolbox visibility masks');
  } catch { /* a minimal test context has no effect scope; the host owns ctx.on's lifetime */ }

  return { loader, allNames, membersByToolbox };
}
