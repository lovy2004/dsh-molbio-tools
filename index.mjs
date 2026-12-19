/**
 * dsh-molbio-tools/index.mjs
 *
 * DeepSeek Harness Cordis plugin: molecular-biology computation tools for the
 * model. The thin entry point — tool definitions live in tools/*.mjs, the
 * global prompt in prompt.mjs, and the ordered registry in tools/registry.mjs.
 * Zero runtime dependencies.
 *
 * Config: { toolLoading?: 'eager' | 'on-demand', guidanceMode?: 'legacy' | 'grouped', initialToolboxes?: string[] }.
 * `eager` (the programmatic default) is the pre-toolbox behaviour: all 73 tools
 * and the original single prompt section. `on-demand` keeps only the 14 starter
 * tools + molbio_toolbox visible and exposes each toolbox's Route guidance only
 * while that group is visible. The molbio-lab preset defaults to arm B (eager +
 * grouped guidance) after the 2026-12-19 A/B; on-demand is opt-in.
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
