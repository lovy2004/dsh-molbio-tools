/**
 * dsh-molbio-tools/index.mjs
 *
 * DeepSeek Harness Cordis plugin: molecular-biology computation tools for the
 * model. The thin entry point — tool definitions live in tools/*.mjs, the
 * global prompt in prompt.mjs, and the ordered registry in tools/registry.mjs.
 * Zero runtime dependencies.
 *
 * Config: { toolLoading?: 'eager' | 'on-demand', guidanceMode?: 'legacy' | 'grouped', initialToolboxes?: string[], prefetchMode?: 'off' | 'rule' | 'tools' }.
 * `eager` (the programmatic no-config default) is the pre-toolbox behaviour: all
 * 73 tools and the original single prompt section. `on-demand` uses
 * molbio_toolbox and filters each toolbox's Route guidance to the visible tools.
 * Since 2026-12-20 the molbio-lab preset defaults to on-demand with
 * `initialToolboxes: []` and `prefetchMode: 'tools'`: only the loader is initially
 * visible, then up to two concrete tools are prefetched from each direct user
 * message. `prefetchMode:'rule'` (on-demand only, default off) predicts up to two
 * toolbox ids instead; both modes fall back to the normal loader. `eager` +
 * grouped guidance is the old B arm and remains available as rollback.
 */

import { PROMPT_SECTION } from './prompt.mjs';
import { createTools } from './tools/registry.mjs';
import { Config, validateConfig } from './tools/toolboxes.mjs';
import { applyEagerGrouped, applyOnDemand } from './tools/toolbox-runtime.mjs';

export { Config };
export const name = 'dsh-molbio-tools';
export const inject = ['tools', 'systemPrompt'];

export function apply(ctx, rawConfig) {
  const config = validateConfig(rawConfig);
  if (config.toolLoading === 'on-demand') {
    applyOnDemand(ctx, config);
    return;
  }
  if (config.guidanceMode === 'grouped') {
    applyEagerGrouped(ctx);
    return;
  }
  ctx.systemPrompt.section({
    name: 'tool:molbio',
    order: 110,
    text: PROMPT_SECTION,
  });
  for (const tool of createTools(ctx)) ctx.tools.register(tool);
}
