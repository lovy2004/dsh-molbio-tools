/**
 * dsh-molbio-tools/test/stability-prefetch-prompt.mjs
 *
 * Regression cover for the prefetch/prompt stability-audit Low items:
 *
 *  - tools/prefetch/semantics.mjs — the site-edit suppression matched
 *    保持.*蛋白, an unbounded .* that scanned from every 保持 to the end of the
 *    message (~0.7 s for a 32 KB run of 保持; it runs on every direct message
 *    under the default prefetchMode:'tools'). The span is now bounded to
 *    保持.{0,20}蛋白. Real protein-preserving requests still suppress
 *    molbio_restriction_sites, and a pathological 32 KB message no longer
 *    costs quadratic time.
 *
 *  - tools/prefetch/normalize.mjs — normalizeText used to NFKC, collapse,
 *    lowercase and only then slice(32000), i.e. O(message) on a multi-MB
 *    message. It now normalizes a bounded raw window first (small inputs keep
 *    the exact legacy single pass). The output must stay byte-identical to the
 *    legacy formula at the 32 KB cap, around the raw-window boundary and for
 *    ligatures, full-width forms, combining marks, surrogate pairs and long
 *    whitespace runs.
 *
 *  - prompt.mjs — GROUPED/ON_DEMAND were derived with
 *    PROMPT_SECTION.slice(PROMPT_SECTION.indexOf('## Hard rules')). A renamed
 *    heading made indexOf -1 -> slice(-1), keeping one character and dropping
 *    Hard rules + Conventions without failing test/prompt.mjs. The rules are
 *    now one named block shared by all three exports; each must carry both
 *    headings and their first entry, and corrupting a heading must fail.
 *
 * Usage: node test/stability-prefetch-prompt.mjs
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { predictTools } from '../tools/prefetch.mjs';
import { applySuppressions, segmentConcepts } from '../tools/prefetch/semantics.mjs';
import { MAX_TEXT_CHARS, normalizeText } from '../tools/prefetch/normalize.mjs';
import { GROUPED_PROMPT_SECTION, ON_DEMAND_PROMPT_SECTION, PROMPT_SECTION } from '../prompt.mjs';

/** Best of a few runs: keeps a timing bound stable enough for a regression gate. */
function bestMs(run, rounds = 3) {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < rounds; i += 1) {
    const start = performance.now();
    run();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

// ── semantics: 保持…蛋白 is bounded, the intended suppression still fires ────

const pathological = '保持'.repeat(16000); // 32 KB of the old trigger token
const benign = 'x'.repeat(pathological.length);
assert.deepEqual(predictTools(pathological), [], 'a run of 保持 predicts no tool');
assert.equal(segmentConcepts(normalizeText(pathological)).length, 0, 'a run of 保持 triggers no concept');

predictTools(pathological);
predictTools(benign);
const benignMs = bestMs(() => predictTools(benign));
const pathologicalMs = bestMs(() => predictTools(pathological), 5);
assert.ok(
  pathologicalMs < Math.max(250, benignMs * 8),
  `32 KB of 保持 took ${pathologicalMs.toFixed(1)} ms vs ${benignMs.toFixed(1)} ms for an equally long benign message — the site-edit pattern regressed to an unbounded scan`,
);

const siteEditScores = [
  { name: 'molbio_restriction_sites', score: 10, matched: [] },
  { name: 'molbio_silent_site_mutagenesis', score: 5, matched: [] },
];
for (const text of [
  '不改变蛋白质序列的前提下，把这个酶切位点去掉。',
  '保持蛋白质不变，去掉这个酶切位点',
  '同义突变去掉这个酶切位点',
  '沉默突变去除酶切位点',
  'without changing the protein, remove the restriction site',
  'remove the site and keep the same protein',
]) {
  const kept = applySuppressions(normalizeText(text), siteEditScores).map((entry) => entry.name);
  assert.equal(kept.includes('molbio_restriction_sites'), false, `site-edit suppression lost for: ${text}`);
  assert.equal(kept.includes('molbio_silent_site_mutagenesis'), true, `the more specific tool survives for: ${text}`);
}
assert.ok(
  segmentConcepts(normalizeText('保持蛋白质不变')).some((segment) => segment.key === 'molbio_silent_site_mutagenesis'),
  'CONCEPT_DEFS still carries the local 保持…蛋白(质) coverage the suppression used to duplicate',
);

// ── normalize: bounded pre-slice, legacy-identical output ───────────────────

/** The pre-fix single pass, verbatim: output must stay byte-identical. */
const legacyNormalize = (text) => text
  .normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, MAX_TEXT_CHARS);

assert.equal(MAX_TEXT_CHARS, 32000);
assert.equal(normalizeText('  ＡＢＣ\n  Gc%  '), 'abc gc%', 'NFKC + whitespace collapse + lowercase + trim');
assert.equal(normalizeText('a'.repeat(MAX_TEXT_CHARS + 50)).length, MAX_TEXT_CHARS, 'length cap');
assert.equal(normalizeText('🧬'.repeat(100)), '🧬'.repeat(100), 'in-cap surrogate pairs are preserved');

const boundaryLengths = [
  0, 1, 31, 1000,
  MAX_TEXT_CHARS - 1, MAX_TEXT_CHARS, MAX_TEXT_CHARS + 1,
  MAX_TEXT_CHARS * 3 - 1, MAX_TEXT_CHARS * 3, MAX_TEXT_CHARS * 3 + 1,
  MAX_TEXT_CHARS * 3 + 5000,
];
for (const length of boundaryLengths) {
  const text = 'a'.repeat(length);
  assert.equal(normalizeText(text), legacyNormalize(text), `32 KB boundary changed at length ${length}`);
}

// Mixed script around every code point kind that normalization touches.
const mixed = '保持  ＡＢＣe\u0301\uFDFAﬃİΣ😀\u00A8\u3000中文\r\n'.repeat(12000);
assert.ok(mixed.length > MAX_TEXT_CHARS * 3, 'the mixed probe crosses the raw-window boundary');
assert.equal(normalizeText(mixed), legacyNormalize(mixed), 'the bounded window changes the normalized prefix');

// A surrogate pair cut by the raw-window boundary (odd prefix + emoji run).
const oddBoundary = 'a' + '😀'.repeat(50000);
assert.ok(oddBoundary.length > MAX_TEXT_CHARS * 3);
assert.equal(normalizeText(oddBoundary), legacyNormalize(oddBoundary), 'odd-unit prefix + emoji matches the legacy pass');

// A huge whitespace prefix is skipped natively rather than normalized whole.
const padded = ' '.repeat(1_000_000) + 'hello world';
assert.equal(normalizeText(padded), 'hello world', 'leading whitespace is trimmed without charging the window');
assert.equal(normalizeText('\u3000'.repeat(200000) + 'héllo'), 'héllo', 'ideographic-space prefix is trimmed');

// The 5 MB case from the audit: cost must track the cap, not the message.
const capped = '保持'.repeat(MAX_TEXT_CHARS / 2);
const huge = '保持'.repeat(2_500_000);
normalizeText(capped);
normalizeText(huge);
const cappedMs = bestMs(() => normalizeText(capped), 5);
const hugeMs = bestMs(() => normalizeText(huge), 5);
assert.equal(normalizeText(huge).length, MAX_TEXT_CHARS);
assert.ok(
  hugeMs < Math.max(25, cappedMs * 60),
  `normalizeText on a 5M-char message took ${hugeMs.toFixed(1)} ms vs ${cappedMs.toFixed(1)} ms for a capped one — whole-message normalization is back`,
);

// ── prompt: Hard rules + Conventions survive every derivation ───────────────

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

for (const [label, text] of [
  ['PROMPT_SECTION', PROMPT_SECTION],
  ['ON_DEMAND_PROMPT_SECTION', ON_DEMAND_PROMPT_SECTION],
  ['GROUPED_PROMPT_SECTION', GROUPED_PROMPT_SECTION],
]) {
  assertRulesBlock(text, label);
}
const rulesBlock = PROMPT_SECTION.slice(PROMPT_SECTION.indexOf(HARD_RULES_HEADING));
assert.ok(ON_DEMAND_PROMPT_SECTION.endsWith(rulesBlock), 'ON_DEMAND carries the identical rules block');
assert.ok(GROUPED_PROMPT_SECTION.endsWith(rulesBlock), 'GROUPED carries the identical rules block');
assert.ok(PROMPT_SECTION.length <= 6000, `PROMPT_SECTION is ${PROMPT_SECTION.length} chars, over the 6000 budget`);

// Mutation proof: corrupting either heading must make the guard fail.
assert.throws(
  () => assertRulesBlock(PROMPT_SECTION.replace(HARD_RULES_HEADING, '## Rules'), 'mutated heading'),
  /missing "## Hard rules"/,
  'renaming the Hard rules heading must fail the guard',
);
assert.throws(
  () => assertRulesBlock(GROUPED_PROMPT_SECTION.replace(CONVENTIONS_HEADING, '## Notes'), 'mutated heading'),
  /missing "## Conventions"/,
  'renaming the Conventions heading must fail the guard',
);

// The fragile derivation must not come back.
const promptSource = await readFile(new URL('../prompt.mjs', import.meta.url), 'utf8');
assert.ok(!promptSource.includes("indexOf('## Hard rules')"), 'prompt.mjs must not slice at an indexOf heading sentinel');
assert.ok(!/PROMPT_SECTION\.slice\(/.test(promptSource), 'prompt.mjs must not slice PROMPT_SECTION to derive another arm');
assert.ok(promptSource.includes('RULES_AND_CONVENTIONS'), 'prompt.mjs keeps one named rules block shared by every arm');

console.log('prefetch/prompt stability checks passed');
console.log(`  semantics: 32 KB 保持 = ${pathologicalMs.toFixed(1)} ms (benign ${benignMs.toFixed(1)} ms); site-edit suppression intact`);
console.log(`  normalize: 5M-char message = ${hugeMs.toFixed(1)} ms (capped ${cappedMs.toFixed(1)} ms); output matches legacy at the 32 KB cap`);
console.log(`  prompt: Hard rules + Conventions in PROMPT/ON_DEMAND/GROUPED; PROMPT_SECTION ${PROMPT_SECTION.length} chars; mutated headings fail`);

