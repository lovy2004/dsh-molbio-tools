/**
 * dsh-molbio-tools/index.mjs
 *
 * DeepSeek Harness Cordis plugin: molecular-biology computation tools for the
 * model. The thin entry point — tool definitions live in tools/*.mjs, the
 * global prompt in prompt.mjs, and the ordered registry in tools/registry.mjs.
 * Zero runtime dependencies.
 */

import { PROMPT_SECTION } from './prompt.mjs';
import { createTools } from './tools/registry.mjs';

export const name = 'dsh-molbio-tools';
export const inject = ['tools', 'systemPrompt'];

export function apply(ctx) {
  ctx.systemPrompt.section({
    name: 'tool:molbio',
    order: 110,
    text: PROMPT_SECTION,
  });
  for (const tool of createTools(ctx)) ctx.tools.register(tool);
}
