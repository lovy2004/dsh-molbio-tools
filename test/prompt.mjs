/**
 * dsh-molbio-tools/test/prompt.mjs
 *
 * The prompt surface is a shipped artifact: the tool:molbio section plus every
 * tool description travels on every request, and it is what the model reads
 * when it picks a tool. Nothing else in this suite measures it, so this file
 * pins five properties and then PROVES each one can fail (docs/rules.md rule 9).
 *
 * The split of responsibility it enforces:
 *   - a tool description says what the tool does, what its arguments mean and
 *     which model or table it uses;
 *   - the section says when to reach for a tool, the cross-tool rules, and the
 *     conventions all tools share;
 *   - no rule appears in both, which is why a duplicated span is a failure.
 *
 * Usage: node test/prompt.mjs
 */

import assert from 'node:assert/strict';

const SECTION_BUDGET = 6000;
const MAX_LINE_CHARS = 400;
const DUPLICATE_WINDOW = 60;

// Tools allowed to live only in their description. Empty on purpose: every
// registered tool must be reachable from the section, so a new tool cannot
// ship invisible. Add a name here only with a reason, and keep the list short.
const DESCRIPTION_ONLY = new Set([]);

/**
 * Audit one prompt surface.
 *
 * Pure, so every mutation below exercises the SAME code the real surface goes
 * through; a guard that only ever sees valid input proves nothing.
 *
 * @param {{ section: string, tools: { name: string, description: string }[] }} input
 * @param {{ budget?: number, maxLineChars?: number, window?: number, descriptionOnly?: Set<string> }} [limits]
 * @returns {string[]} problems; empty means the surface passes.
 */
function auditPrompt({ section, tools }, limits = {}) {
  const budget = limits.budget ?? SECTION_BUDGET;
  const maxLineChars = limits.maxLineChars ?? MAX_LINE_CHARS;
  const window = limits.window ?? DUPLICATE_WINDOW;
  const descriptionOnly = limits.descriptionOnly ?? DESCRIPTION_ONLY;
  const problems = [];
  if (section.length > budget) {
    problems.push(`budget: section is ${section.length} chars (max ${budget})`);
  }
  section.split('\n').forEach((line, index) => {
    if (line.length > maxLineChars) {
      problems.push(`line: line ${index + 1} is ${line.length} chars (max ${maxLineChars})`);
    }
  });
  for (const marker of new Set(section.match(/\(v[\d.]+\)/g) ?? [])) {
    problems.push(`version marker: ${marker} — release history belongs in CHANGELOG.md`);
  }
  const registered = new Set(tools.map((tool) => tool.name));
  const mentioned = new Set(section.match(/molbio_[a-z0-9_]+/g) ?? []);
  for (const name of registered) {
    if (!mentioned.has(name) && !descriptionOnly.has(name)) {
      problems.push(`coverage: ${name} is registered but never named in the section`);
    }
  }
  for (const name of mentioned) {
    if (!registered.has(name)) {
      problems.push(`coverage: ${name} is named in the section but not registered`);
    }
  }
  const sectionWindows = new Set();
  for (let i = 0; i + window <= section.length; i += 1) sectionWindows.add(section.slice(i, i + window));
  for (const tool of tools) {
    const description = String(tool.description ?? '');
    for (let i = 0; i + window <= description.length; i += 1) {
      const span = description.slice(i, i + window);
      if (!sectionWindows.has(span)) continue;
      problems.push(`duplicate: ${window} chars of ${tool.name} description also sit in the section — "${span.replace(/\s+/g, ' ')}"`);
      break;
    }
  }
  return problems;
}

// ── the real surface ────────────────────────────────────────────────────────

const plugin = await import('../index.mjs');
const registered = [];
const sections = [];
const ctx = {
  systemPrompt: { section(options) { sections.push(options); } },
  get() { return undefined; },
  tools: { register(definition) { registered.push(definition); } },
};
plugin.apply(ctx);

assert.equal(sections.length, 1, 'the plugin must register exactly one prompt section');
const [section] = sections;
assert.equal(section.name, 'tool:molbio');
assert.equal(section.order, 110, 'tool guidance belongs in the 100-199 band, beside tool-bash');
assert.ok(typeof section.text === 'string' && section.text.length > 0, 'the section must carry text');

const tools = registered.map((tool) => ({ name: tool.name, description: tool.description }));
for (const tool of tools) {
  assert.ok(typeof tool.description === 'string' && tool.description.length > 0, `${tool.name} must carry a description`);
}

const problems = auditPrompt({ section: section.text, tools });
assert.deepEqual(problems, [], `prompt audit failed:\n  ${problems.join('\n  ')}`);

// ── the same guard, seen failing (docs/rules.md rule 9) ─────────────────────

const firstTool = tools[0];
const filler = Array.from({ length: 200 }, () => '- padding line to push the section over budget').join('\n');
const mutations = [
  [
    'an unlisted tool',
    () => ({ section: section.text.replace(firstTool.name, 'molbio_unlisted'), tools }),
    /coverage:/,
  ],
  [
    'a release marker',
    () => ({ section: `${section.text}\n- (v19) legacy wording that should not be here.`, tools }),
    /version marker:/,
  ],
  [
    'a span copied from a description',
    () => ({ section: `${section.text}\n- ${firstTool.description.slice(0, 80)}`, tools }),
    /duplicate:/,
  ],
  [
    'an over-long line',
    () => ({ section: `${section.text}\n${'x'.repeat(MAX_LINE_CHARS + 1)}`, tools }),
    /line:/,
  ],
  [
    'an oversized section',
    () => ({ section: `${section.text}\n${filler}`, tools }),
    /budget:/,
  ],
];
for (const [label, mutate, expected] of mutations) {
  const mutated = mutate();
  const found = auditPrompt(mutated);
  assert.ok(found.length > 0, `the audit did not notice ${label}`);
  assert.ok(found.some((problem) => expected.test(problem)), `the audit reported ${JSON.stringify(found)} for ${label}, expected ${expected}`);
}

const descriptionChars = tools.reduce((sum, tool) => sum + tool.description.length, 0);
console.log(`prompt section: ${section.text.length} chars (budget ${SECTION_BUDGET}) · ${tools.length} tools · ${descriptionChars} chars of tool descriptions`);
console.log(`prompt audit: 5 properties hold; ${mutations.length} mutations caught`);