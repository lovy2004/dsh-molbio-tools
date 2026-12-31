/**
 * dsh-molbio-tools/test/prefetch-report.mjs
 *
 * Pure checks for benchmark/prefetch-report.mjs: report selection of the
 * first concrete molbio tool, recorded-vs-recomputed predictions, loader
 * counting, and unmatched/negative rows. No report files are needed.
 */

import assert from 'node:assert/strict';
import { firstMolbioTool, formatSummary, summarizeReport } from '../benchmark/prefetch-report.mjs';

assert.equal(firstMolbioTool([]), undefined);
assert.equal(firstMolbioTool(['read', 'molbio_toolbox']), undefined);
assert.equal(firstMolbioTool(['read', 'molbio_toolbox', 'molbio_design_primers', 'molbio_gc_content']), 'molbio_design_primers');

const tasks = [
  { id: 't1', instruction: 'Design qPCR primers for this DNA.' },
  { id: 't2', instruction: 'Give me the reverse-complement sequence.' },
  { id: 't3', instruction: 'Hello, how are you today?' },
];

const report = {
  results: [
    // recorded at run time; hit at top-1, loader also used
    { id: 't1', toolCalls: ['read', 'molbio_toolbox', 'molbio_design_primers'], prefetch: { tools: ['molbio_design_primers'] } },
    // no prefetch block: recomputed from renderInstruction(task); actual is a miss
    { id: 't2', toolCalls: ['read', 'molbio_gc_content'] },
    // no molbio tool reached at all
    { id: 't3', toolCalls: ['read'] },
    // unknown task is skipped
    { id: 'removed-task', toolCalls: ['molbio_plot'] },
  ],
};

const summary = summarizeReport(report, tasks);
assert.equal(summary.tasks, 3);
assert.equal(summary.withFirstTool, 2);
assert.equal(summary.predictedHit, 1);
assert.equal(summary.top1Exact, 1);
assert.equal(summary.noFirstTool, 1);
assert.equal(summary.pickedWithoutFirst, 0);
assert.equal(summary.loaderCalls, 1);
assert.equal(summary.recordedPredictions, 1);
assert.equal(summary.abstainedOnFirst, 0);
assert.equal(summary.extraPicks, 1, 'the missed t2 prediction counts as one extra pick');
const t2 = summary.rows.find((row) => row.id === 't2');
assert.ok(t2 !== undefined);
assert.equal(t2.actualFirst, 'molbio_gc_content');
assert.equal(t2.recorded, false);
assert.deepEqual(t2.predicted, ['molbio_reverse_complement']);
const text = formatSummary('synthetic', summary);
assert.match(text, /predicted includes first: 1\/2/);
assert.match(text, /loader called in: 1\/3/);

// A negative case that the predictor does not leave empty is counted separately.
const restrained = summarizeReport({ results: [{ id: 't3', toolCalls: ['read'], prefetch: { tools: ['molbio_plot'] } }] }, tasks);
assert.equal(restrained.noFirstTool, 1);
assert.equal(restrained.pickedWithoutFirst, 1);
assert.equal(restrained.extraPicks, 1);

console.log('prefetch report checks passed');
