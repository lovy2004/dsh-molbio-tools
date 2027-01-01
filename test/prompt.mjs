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
import { GROUPED_PROMPT_SECTION, ON_DEMAND_PROMPT_SECTION } from '../prompt.mjs';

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

// Hard rules and Conventions must survive every derivation, not just clear the
// coverage/budget audit. The derived sections used to be built with
// PROMPT_SECTION.slice(PROMPT_SECTION.indexOf('## Hard rules')): if that heading
// was renamed, indexOf returned -1 and slice(-1) kept a single character,
// silently dropping both blocks while every check above still passed.
const HARD_RULES_HEADING = '## Hard rules';
const CONVENTIONS_HEADING = '## Conventions';
const HARD_RULE_1 = '1. Coordinates, feature positions and insert orientation come from tool output. Never re-derive them by reasoning, and never rebuild a feature list by hand.';
const CONVENTION_1 = '- Pass *_path for workspace sequence files instead of retyping; multi-FASTA needs record.';

/**
 * @param {string} text
 * @param {string} label
 */
function assertRulesBlock(text, label) {
  const lines = text.split('\n');
  for (const [heading, firstLine] of [[HARD_RULES_HEADING, HARD_RULE_1], [CONVENTIONS_HEADING, CONVENTION_1]]) {
    const at = lines.indexOf(heading);
    assert.ok(at >= 0, `${label}: missing "${heading}" — the derived section dropped its rules block`);
    assert.equal(lines[at + 1], firstLine, `${label}: "${heading}" is not followed by its first entry`);
  }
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

assertRulesBlock(section.text, 'global section');
// Mutation proof: corrupting either heading must make the guard fail.
assert.throws(
  () => assertRulesBlock(section.text.replace(HARD_RULES_HEADING, '## Rules'), 'mutated heading'),
  /missing "## Hard rules"/,
  'renaming the Hard rules heading must fail the prompt test',
);
assert.throws(
  () => assertRulesBlock(section.text.replace(CONVENTIONS_HEADING, '## Notes'), 'mutated heading'),
  /missing "## Conventions"/,
  'renaming the Conventions heading must fail the prompt test',
);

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
// ── the on-demand surface: the global section PLUS every group's guidance ───
//
// In on-demand mode the Route text is no longer in the global section: it lives
// on each toolbox's shared guidance, which DSH filters by the visible tool
// names. The audit therefore runs over the union of the global section and the
// full-group guidance texts (partial-visibility filtering is tested in
// test/toolboxes.mjs) — one document that must still name all 74 registered
// tools (73 domain tools + molbio_toolbox).

const odRegistered = [];
const odSections = [];
plugin.apply({
  systemPrompt: { section(options) { odSections.push(options); } },
  get() { return undefined; },
  tools: { register(definition) { odRegistered.push(definition); } },
}, { toolLoading: 'on-demand', initialToolboxes: ['starter'] });

assert.equal(odSections.length, 1, 'on-demand registers exactly one global prompt section');
const [odSection] = odSections;
assert.equal(odSection.name, 'tool:molbio');
assert.equal(odSection.order, 110, 'the remaining global rules keep the 110 slot');
assert.ok(!odSection.text.includes('## Route by question'), 'the route block moved into the toolboxes guidance');
assertRulesBlock(odSection.text, 'on-demand global section');
assert.equal(odSection.text, ON_DEMAND_PROMPT_SECTION, 'the registered on-demand section is the derived ON_DEMAND_PROMPT_SECTION');
assertRulesBlock(GROUPED_PROMPT_SECTION, 'grouped global section');
assert.ok(odSection.text.length < SECTION_BUDGET, 'the global section stays under the 6,000-char budget');
assert.equal(odRegistered.length, 74, '73 domain tools + the loader are registered even in on-demand mode (masking hides, it does not unregister)');

const odTools = odRegistered.map((tool) => ({ name: tool.name, description: tool.description }));
const guidanceBySection = new Map();
for (const tool of odRegistered) {
  if (tool.guidance === undefined) continue;
  const sectionName = tool.guidance.section;
  if (!guidanceBySection.has(sectionName)) guidanceBySection.set(sectionName, { guidance: tool.guidance, names: [] });
  guidanceBySection.get(sectionName).names.push(tool.name);
}
assert.equal(guidanceBySection.size, 11, '10 toolbox guidance sections plus the loader catalog');
const fullGuidance = [...guidanceBySection.values()].map(({ guidance, names }) => {
  const text = guidance.text([...new Set(names)].sort());
  assert.equal(typeof text, 'string');
  assert.ok(text.length > 0, 'the fully-visible guidance must not be empty');
  return text;
});
const odSurface = [odSection.text, ...fullGuidance].join('\n');
const odProblems = auditPrompt({ section: odSurface, tools: odTools }, { budget: 10000 });
assert.deepEqual(odProblems, [], 'on-demand prompt surface audit failed:\n  ' + odProblems.join('\n  '));
assert.ok(odSurface.length <= 10000, `the full on-demand text surface is ${odSurface.length} chars (budget 10000)`);

// The same audit must be able to fail here too: drop one group's guidance and
// its tools become uncovered.
const withoutGroup = fullGuidance.filter((text) => !text.includes('molbio_grna_design'));
assert.ok(withoutGroup.length < fullGuidance.length, 'the guidance for the CRISPR group exists');
const uncovered = auditPrompt({ section: [odSection.text, ...withoutGroup].join('\n'), tools: odTools }, { budget: 10000 });
assert.ok(uncovered.some((problem) => /coverage: molbio_grna_design/.test(problem)), 'removing a group guidance uncovers that group (the audit is not vacuous)');

console.log(`on-demand prompt surface: ${odSurface.length} chars across 1 global section + ${fullGuidance.length} guidance sections · ${odTools.length} tools`);
console.log('prompt rules: Hard rules + Conventions present in global, on-demand and grouped; a renamed heading fails the guard');
