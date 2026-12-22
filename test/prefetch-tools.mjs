/**
 * dsh-molbio-tools/test/prefetch-tools.mjs
 *
 * Offline replay for the TOOL-LEVEL prefetch predictor. No DSH state and no
 * model call: this checks the pure scoreTools()/predictTools() contract and
 * quantifies both coverage and the first-request declaration budget.
 *
 * Two views are reported:
 *   - raw 73-tool top-2: every expect_tools set is contained (all-tool recall);
 *   - current stage (starter retained): the existing group-level prediction
 *     gates candidates, and only hidden concrete tools are selected. This is
 *     the one we would wire into the runtime first.
 *
 * CAVEAT: cues were authored against these 75 developer tasks, so this is a
 * regression/feasibility guard, not a held-out accuracy claim.
 */

import assert from 'node:assert/strict';
import { loadTasks } from '../benchmark/score.mjs';
import { createToolEntries } from '../tools/registry.mjs';
import { STARTER_TOOL_NAMES } from '../tools/toolboxes.mjs';
import {
  TOOL_PREFETCH_DEFAULT_LIMIT,
  TOOL_PREFETCH_MIN_SCORE,
  predictToolboxes,
  predictTools,
  scoreTools,
} from '../tools/prefetch.mjs';

const entries = createToolEntries({});
const definitions = new Map(entries.map(({ definition }) => [definition.name, definition]));
const validTools = new Set(definitions.keys());
const starter = new Set(STARTER_TOOL_NAMES);
const payload = (name) => {
  const definition = definitions.get(name);
  assert.ok(definition !== undefined, `unknown tool ${name}`);
  return definition.description.length + JSON.stringify(definition.parameters).length;
};
const sum = (numbers) => numbers.reduce((total, value) => total + value, 0);
const mean = (numbers) => Math.round(sum(numbers) / numbers.length);

// ── unit: concrete tool names, limits, and mixed-language intent ─────────────

assert.deepEqual(predictTools(''), []);
assert.deepEqual(predictTools('   '), []);
assert.throws(() => predictTools(null), /text must be a string/);
assert.throws(() => predictTools('x', { limit: -1 }), /non-negative integer/);
assert.deepEqual(predictTools('x', { limit: 0 }), []);
assert.equal(TOOL_PREFETCH_DEFAULT_LIMIT, 2);
assert.ok(TOOL_PREFETCH_MIN_SCORE > 0);

const mustInclude = (text, expected, label) => {
  const predicted = predictTools(text);
  assert.ok(predicted.length <= TOOL_PREFETCH_DEFAULT_LIMIT, `${label}: default limit`);
  assert.equal(new Set(predicted).size, predicted.length, `${label}: unique names`);
  for (const name of predicted) assert.ok(validTools.has(name), `${label}: invalid name ${name}`);
  assert.ok(predicted.includes(expected), `${label}: expected ${expected}, got ${predicted.join(', ') || '(none)'}`);
};
mustInclude("Design a TaqMan (5' nuclease) assay on this template with a hydrolysis probe.", 'molbio_design_taqman', 'TaqMan');
mustInclude('Plan a trypsin digest of this peptide for mass spectrometry and report the monoisotopic mass.', 'molbio_peptide_digest', 'trypsin digest');
mustInclude('Build a phylogenetic tree from these four sequences with neighbour joining.', 'molbio_phylogenetic_tree', 'phylogeny');
mustInclude('Export this annotation as GFF3.', 'molbio_feature_export', 'GFF3');
mustInclude('请用 Cas12a 设计向导RNA。', 'molbio_grna_design', 'Chinese CRISPR');
mustInclude('请设计一对 qPCR 引物。', 'molbio_design_primers', 'Chinese qPCR primer design');
mustInclude('请帮我做一次双酶切兼容性检查。', 'molbio_double_digest', 'Chinese double digest');
mustInclude('请做多序列比对并画序列标识。', 'molbio_msa_align', 'Chinese MSA');
mustInclude('Give me the reverse-complement sequence and its GC content.', 'molbio_reverse_complement', 'reverse complement');
mustInclude('What is the fold change by the delta-delta Ct method?', 'molbio_qpcr_analysis', 'delta-delta Ct');
mustInclude('Align the read against the reference and report the identity.', 'molbio_align', 'read alignment');

// Punctuation-leading/trailing ASCII cues must not use a JS word boundary at
// the punctuation end: these are the common spellings that used to return [].
mustInclude('What is the GC% of this sequence?', 'molbio_gc_content', 'GC% at the end of a question');
mustInclude('Open this .dna file', 'molbio_parse_snapgene', '.dna after whitespace');
mustInclude('Open this .gb file', 'molbio_parse_genbank', '.gb after whitespace');
mustInclude('Open this .gbk file', 'molbio_parse_genbank', '.gbk after whitespace');
mustInclude('parse this pUC118.dna', 'molbio_parse_snapgene', '.dna attached to a filename');

// ── 75-task raw replay: every expect_tools set fits in top-2 ────────────────

const { tasks } = await loadTasks();
assert.equal(tasks.length, 75);
let withExpectations = 0;
let rawCovered = 0;
let rawFirstHit = 0;
let rawPredictedCount = 0;
let rawExtras = 0;
const rawMisses = [];
for (const task of tasks) {
  const expected = task.expect_tools ?? [];
  if (expected.length === 0) continue;
  withExpectations += 1;
  const predicted = predictTools(task.instruction);
  rawPredictedCount += predicted.length;
  for (const name of predicted) assert.ok(validTools.has(name), `${task.id}: invalid tool ${name}`);
  if (expected.every((name) => predicted.includes(name))) rawCovered += 1;
  else rawMisses.push(`${task.id}: expected ${expected.join(',')} got ${predicted.join(',') || '(none)'}`);
  if (predicted[0] !== undefined && expected.includes(predicted[0])) rawFirstHit += 1;
  rawExtras += predicted.filter((name) => !expected.includes(name)).length;
}
assert.equal(withExpectations, 73);
assert.equal(rawCovered, withExpectations, 'raw top-2 covers every expect_tools set: ' + rawMisses.join('; '));
assert.equal(rawFirstHit, 69, 'raw first pick is an expected tool on 69/73 tasks');

// ── current-stage replay: starter retained, group-gated concrete tools ─────

const STARTER_PLUS_LOADER = 22026; // same declaration baseline as test/toolboxes.mjs
const starterPayload = sum([...starter].map(payload));
assert.equal(starterPayload, 21358);
const basePayload = STARTER_PLUS_LOADER;
const groupPayload = [];
const toolPayload = [];
let hiddenTasks = 0;
let gatedCovered = 0;
let gatedExtras = 0;
let gatedPredictions = 0;
const gatedMisses = [];
for (const task of tasks) {
  const hiddenExpected = (task.expect_tools ?? []).filter((name) => !starter.has(name));
  const groups = predictToolboxes(task.instruction);
  const groupSet = new Set(groups);
  const groupAdded = new Set();
  for (const { toolbox, definition } of entries) {
    if (groupSet.has(toolbox) && !starter.has(definition.name)) groupAdded.add(definition.name);
  }
  groupPayload.push(basePayload + sum([...groupAdded].map(payload)));

  // Existing starter tools stay visible. The group router narrows candidates;
  // the tool scorer picks concrete hidden tools; threshold is the new API's default.
  const allowed = new Set(entries
    .filter(({ toolbox, definition }) => groupSet.has(toolbox) && !starter.has(definition.name))
    .map(({ definition }) => definition.name));
  const predicted = scoreTools(task.instruction)
    .filter(({ name, score }) => allowed.has(name) && score >= TOOL_PREFETCH_MIN_SCORE)
    .slice(0, TOOL_PREFETCH_DEFAULT_LIMIT)
    .map(({ name }) => name);
  gatedPredictions += predicted.length;
  assert.ok(predicted.length <= TOOL_PREFETCH_DEFAULT_LIMIT);
  for (const name of predicted) assert.ok(!starter.has(name), `${task.id}: predicted tool is not hidden`);
  if (hiddenExpected.length > 0) {
    hiddenTasks += 1;
    if (hiddenExpected.every((name) => predicted.includes(name))) gatedCovered += 1;
    else gatedMisses.push(`${task.id}: expected ${hiddenExpected.join(',')} got ${predicted.join(',') || '(none)'}`);
    gatedExtras += predicted.filter((name) => !hiddenExpected.includes(name)).length;
  }
  toolPayload.push(basePayload + sum(predicted.map(payload)));
}
assert.equal(hiddenTasks, 58);
assert.equal(gatedCovered, hiddenTasks, 'group-gated top-2 covers every hidden expected tool: ' + gatedMisses.join('; '));
assert.equal(gatedExtras, 7, 'the current-stage replay adds seven non-required hidden tools');
assert.equal(gatedPredictions, 70, '70 hidden tools are predicted across the 75 tasks');
assert.equal(Math.max(...toolPayload) <= 30000, true, 'gated tool-level prefetch stays within 30,000 chars');
assert.equal(toolPayload.filter((chars) => chars > 30000).length, 0);
assert.ok(mean(groupPayload) - mean(toolPayload) > 8000, 'tool-level prefetch removes at least 8k chars on average');

// ── zero-starter replay: only the loader initially; raw tool predictions ───

const loaderOnlyPayload = STARTER_PLUS_LOADER - starterPayload;
assert.equal(loaderOnlyPayload, 668, 'the zero-starter baseline is the loader description only');
const zeroPayload = [];
let zeroPredictions = 0;
let noExpectPredicted = 0;
const noExpectExamples = [];
for (const task of tasks) {
  const predicted = predictTools(task.instruction);
  zeroPredictions += predicted.length;
  zeroPayload.push(loaderOnlyPayload + sum(predicted.map(payload)));
  if ((task.expect_tools ?? []).length === 0 && predicted.length > 0) {
    noExpectPredicted += 1;
    noExpectExamples.push(`${task.id} -> ${predicted.join(',')}`);
  }
}
assert.equal(zeroPredictions, 100);
assert.equal(mean(zeroPayload), 3451);
assert.equal(Math.max(...zeroPayload), 7466);
assert.equal(zeroPayload.filter((chars) => chars > 30000).length, 0);
assert.equal(noExpectPredicted, 1, 'one of the two no-expectation tasks receives a concrete pick (lab_math)');

console.log('prefetch tools unit checks passed');
console.log(`prefetch tools replay: ${rawCovered}/${withExpectations} expect_tools sets covered at top-2 (${rawFirstHit} first); ${rawPredictedCount} picks, ${rawExtras} extras`);
console.log(`prefetch tools gated: ${gatedCovered}/${hiddenTasks} hidden tasks covered; ${gatedPredictions} hidden picks; ${gatedExtras} extras`);
console.log(`prefetch tools payload: group ${mean(groupPayload)} -> tool ${mean(toolPayload)} mean chars; max ${Math.max(...groupPayload)} -> ${Math.max(...toolPayload)}; >30k ${groupPayload.filter((x) => x > 30000).length}/${tasks.length} -> ${toolPayload.filter((x) => x > 30000).length}/${tasks.length}`);
console.log(`prefetch zero-starter: ${rawCovered}/${withExpectations} expect_tools sets covered; ${zeroPredictions} picks; mean ${mean(zeroPayload)} chars; max ${Math.max(...zeroPayload)}; >30k 0/${tasks.length}; no-expect tasks with a pick ${noExpectPredicted}/2 (${noExpectExamples.join('; ')})`);
