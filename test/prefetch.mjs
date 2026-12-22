/**
 * dsh-molbio-tools/test/prefetch.mjs
 *
 * Offline checks for tools/prefetch.mjs -- the pure predictToolboxes() rule
 * engine. There is no DSH state and no model call in this file. It covers:
 *
 *   1. unit behaviour: empty input, bad input, limits, starter-only queries do
 *      not pull a whole hidden group, CJK/ASCII cues, valid toolbox ids;
 *   2. a 75-task developer-set replay: for every task whose expect_tools name
 *      a non-starter tool, the predicted list must include that hidden group.
 *
 * CAVEAT: the cue vocabulary was authored against this development benchmark.
 * The replay is a coverage regression guard, not a held-out accuracy claim.
 * The next evidence is a real-model A/B after the on-demand runtime opts in.
 */

import assert from 'node:assert/strict';
import { loadTasks } from '../benchmark/score.mjs';
import { createToolEntries } from '../tools/registry.mjs';
import { STARTER_TOOL_NAMES, TOOLBOXES } from '../tools/toolboxes.mjs';
import { PREFETCH_MIN_SCORE, predictToolboxes, scoreToolboxes } from '../tools/prefetch.mjs';

// ── unit: pure API and starter-only negatives ───────────────────────────────

assert.deepEqual(predictToolboxes(''), [], 'empty text predicts nothing');
assert.deepEqual(predictToolboxes('   '), [], 'whitespace predicts nothing');
assert.throws(() => predictToolboxes(null), /text must be a string/);
assert.throws(() => predictToolboxes('x', { limit: -1 }), /non-negative integer/);
assert.deepEqual(predictToolboxes('x', { limit: 0 }), [], 'limit 0 disables predictions');

assert.ok(predictToolboxes('Design a TaqMan MGB probe and its primers.').includes('primers'), 'TaqMan cue reaches primers');
assert.ok(predictToolboxes('Search PubMed for abstracts about CRISPR base editing.').includes('records'), 'literature cue reaches records');
assert.ok(predictToolboxes('Draw a circular plasmid map from this sequence.').includes('plasmids'), 'plasmid map cue reaches plasmids');
assert.ok(predictToolboxes('Align these three sequences and draw a sequence logo.').includes('alignment'), 'MSA cue reaches alignment');
assert.ok(predictToolboxes('Cluster these Sanger reads into alleles and report the protein effect.').includes('sequencing'), 'allele/editing cue reaches sequencing');
assert.ok(predictToolboxes('Design the best Cas12a guide RNA on this target.').includes('crispr'), 'Cas12a cue reaches CRISPR');
assert.ok(predictToolboxes('请帮我设计一个 TaqMan 探针和引物。').includes('primers'), 'Chinese cue reaches primers');
assert.ok(predictToolboxes('请做一下多序列比对并画序列标识图。').includes('alignment'), 'Chinese cue reaches alignment');
assert.ok(predictToolboxes('请生成这个质粒图谱。').includes('plasmids'), 'Chinese cue reaches plasmids');
assert.ok(predictToolboxes('设计最好的 Cas12a 向导RNA。').includes('crispr'), 'Chinese CRISPR cue reaches crispr');
assert.ok(predictToolboxes('把 pUC118.dna 的图谱画出来。').includes('plasmids'), 'a SnapGene extension is a plasmids cue');
assert.ok(predictToolboxes('Open this .dna file').includes('plasmids'), '.dna after whitespace reaches plasmids');
assert.ok(predictToolboxes('Open this .gb file').includes('plasmids'), '.gb after whitespace reaches plasmids');
assert.ok(predictToolboxes('Open this .gbk file').includes('plasmids'), '.gbk after whitespace reaches plasmids');

for (const text of [
  'Give me the reverse-complement sequence and its GC content.',
  'Design one qPCR primer pair on this 400 bp template.',
  'Align the read against the reference and report the identity.',
  'What is the fold change by the delta-delta Ct method?',
  'Translate all six frames and list every ORF.',
]) {
  assert.deepEqual(predictToolboxes(text), [], `starter-visible prompt must not overfetch: ${text}`);
}

const ranked = scoreToolboxes('Search the literature for CRISPR base-editing papers.');
assert.equal(ranked[0].id, 'records', 'the records signal must outrank the incidental CRISPR mention');
assert.ok(ranked[0].score >= PREFETCH_MIN_SCORE, 'the top score clears the returned threshold');
assert.equal(new Set(predictToolboxes('PubMed abstracts about CRISPR')).size, predictToolboxes('PubMed abstracts about CRISPR').length, 'predicted ids are unique');

// ── 75-task replay: gold = expect_tools minus starter, grouped by toolbox ───

const { tasks } = await loadTasks();
assert.equal(tasks.length, 75, 'the benchmark still carries 75 tasks');

const toolboxOfTool = new Map(createToolEntries({}).map(({ toolbox, definition }) => [definition.name, toolbox]));
const starter = new Set(STARTER_TOOL_NAMES);
const validBoxes = new Set(TOOLBOXES.map((box) => box.id));
const groupTotals = new Map(TOOLBOXES.map((box) => [box.id, 0]));
const groupHits = new Map(TOOLBOXES.map((box) => [box.id, 0]));

let hiddenTasks = 0;
let coveredTasks = 0;
let top1Tasks = 0;
let extraBoxes = 0;
let noHiddenTasks = 0;
let noHiddenPredicted = 0;
const misses = [];
const extras = [];

for (const task of tasks) {
  const predicted = predictToolboxes(task.instruction);
  assert.ok(Array.isArray(predicted));
  assert.ok(predicted.length <= 2, `${task.id}: at most two prefetched boxes`);
  assert.equal(new Set(predicted).size, predicted.length, `${task.id}: predicted ids are unique`);
  for (const id of predicted) assert.ok(validBoxes.has(id), `${task.id}: unknown predicted id ${id}`);

  const expected = [...new Set((task.expect_tools ?? [])
    .filter((name) => !starter.has(name))
    .map((name) => {
      const box = toolboxOfTool.get(name);
      assert.ok(box !== undefined, `${task.id}: expect_tools names an unknown tool ${name}`);
      return box;
    }))];
  if (expected.length === 0) {
    noHiddenTasks += 1;
    if (predicted.length > 0) noHiddenPredicted += 1;
  } else {
    hiddenTasks += 1;
    const hit = expected.every((box) => predicted.includes(box));
    if (hit) coveredTasks += 1; else misses.push(`${task.id}: expected ${expected.join(',')} got ${predicted.join(',') || '(none)'}`);
    if (expected.includes(predicted[0])) top1Tasks += 1;
    for (const box of expected) {
      groupTotals.set(box, (groupTotals.get(box) ?? 0) + 1);
      if (predicted.includes(box)) groupHits.set(box, (groupHits.get(box) ?? 0) + 1);
    }
    const extra = predicted.filter((box) => !expected.includes(box));
    extraBoxes += extra.length;
    if (extra.length > 0) extras.push(`${task.id}: +${extra.join(',')}`);
  }
}

assert.equal(hiddenTasks, 58, '58 tasks need a hidden toolbox');
assert.equal(noHiddenTasks, 17, '15 starter-only tasks plus two no-tool restraint tasks');
assert.equal(coveredTasks, hiddenTasks, 'every hidden expected toolbox is covered: ' + misses.join('; '));
assert.equal(top1Tasks, hiddenTasks, 'the expected hidden group is the first-ranked prediction on every hidden task');
assert.ok(extraBoxes <= 8, `extra predicted boxes stay bounded (got ${extraBoxes})`);
assert.ok(noHiddenPredicted <= 2, `at most two no-hidden tasks get a supporting-group prediction (got ${noHiddenPredicted})`);

console.log('prefetch unit checks passed');
console.log(`prefetch replay: ${tasks.length} tasks · ${hiddenTasks} need a hidden toolbox · ${coveredTasks}/${hiddenTasks} covered (${top1Tasks} first) · extra boxes ${extraBoxes} · no-hidden tasks predicted ${noHiddenPredicted}/${noHiddenTasks}`);
for (const box of TOOLBOXES) {
  if (groupTotals.get(box.id) > 0) console.log(`  ${box.id}: ${groupHits.get(box.id)}/${groupTotals.get(box.id)}`);
}
if (extras.length > 0) console.log('  extra: ' + extras.join('; '));
