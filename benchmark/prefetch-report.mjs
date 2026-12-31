/**
 * dsh-molbio-tools/benchmark/prefetch-report.mjs
 *
 * Compare the local prefetch predictor with what the model actually reached
 * for first in real benchmark runs.
 *
 * Sources: benchmark report JSON files (benchmark/reports/*.json, gitignored
 * measurements). New reports carry a `prefetch` block recorded on the exact
 * rendered instruction; older reports are re-predicted from today's
 * renderInstruction(task). Reports with no matching task are skipped.
 *
 * The focus is the FIRST molbio_* tool call other than molbio_toolbox:
 * prefetch reveals up to two concrete tools in the next model step, so a
 * prediction that contains the tool the model eventually reaches first is
 * the useful recall event. Loader calls are counted separately because they
 * are the fallback path this local predictor is allowed to miss into.
 *
 * Usage: node benchmark/prefetch-report.mjs [--json] [report.json ...]
 */

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadTasks, renderInstruction } from './score.mjs';
import { predictTools } from '../tools/prefetch.mjs';

const REPORT_DIR = join(import.meta.dirname, 'reports');

/** First concrete molbio tool call in a run; the loader is not a tool answer. */
export function firstMolbioTool(toolCalls = []) {
  for (const name of toolCalls) {
    if (typeof name !== 'string' || !name.startsWith('molbio_')) continue;
    if (name === 'molbio_toolbox') continue;
    return name;
  }
  return undefined;
}

/**
 * Summarise one report against the task definitions.
 * Pure: no file I/O, so the test can feed synthetic reports.
 */
export function summarizeReport(report, tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const rows = [];
  for (const result of report.results ?? []) {
    const task = byId.get(result.id);
    if (task === undefined) continue;
    const calls = Array.isArray(result.toolCalls) ? result.toolCalls : [];
    const recorded = Array.isArray(result.prefetch?.tools);
    const predicted = recorded ? result.prefetch.tools : predictTools(renderInstruction(task));
    const actualFirst = firstMolbioTool(calls);
    const hits = actualFirst === undefined ? 0 : predicted.filter((name) => name === actualFirst).length;
    rows.push({
      id: result.id,
      predicted,
      actualFirst,
      hit: hits > 0,
      top1: actualFirst !== undefined && predicted[0] === actualFirst,
      extras: predicted.length - hits,
      loaderCalled: calls.includes('molbio_toolbox'),
      recorded,
    });
  }
  const withFirst = rows.filter((row) => row.actualFirst !== undefined);
  return {
    tasks: rows.length,
    withFirstTool: withFirst.length,
    predictedHit: withFirst.filter((row) => row.hit).length,
    top1Exact: withFirst.filter((row) => row.top1).length,
    extraPicks: rows.reduce((total, row) => total + row.extras, 0),
    abstainedOnFirst: withFirst.filter((row) => row.predicted.length === 0).length,
    noFirstTool: rows.filter((row) => row.actualFirst === undefined).length,
    pickedWithoutFirst: rows.filter((row) => row.actualFirst === undefined && row.predicted.length > 0).length,
    loaderCalls: rows.filter((row) => row.loaderCalled).length,
    recordedPredictions: rows.filter((row) => row.recorded).length,
    rows,
  };
}

export function formatSummary(name, summary) {
  const pct = (value, total) => total === 0 ? 'n/a' : `${((value / total) * 100).toFixed(1)}%`;
  const lines = [];
  lines.push(`${name}: tasks ${summary.tasks}, first molbio tool ${summary.withFirstTool}`);
  lines.push(`  predicted includes first: ${summary.predictedHit}/${summary.withFirstTool} (${pct(summary.predictedHit, summary.withFirstTool)}); top-1 exact: ${summary.top1Exact}/${summary.withFirstTool} (${pct(summary.top1Exact, summary.withFirstTool)}); extra picks: ${summary.extraPicks}; abstained: ${summary.abstainedOnFirst}`);
  lines.push(`  loader called in: ${summary.loaderCalls}/${summary.tasks} tasks; predictions recorded at run time: ${summary.recordedPredictions}/${summary.tasks}; no first molbio tool: ${summary.noFirstTool} (picked anyway: ${summary.pickedWithoutFirst})`);
  const misses = summary.rows.filter((row) => row.actualFirst !== undefined && !row.hit);
  if (misses.length > 0) {
    lines.push(`  misses (${misses.length}): ${misses.slice(0, 12).map((row) => `${row.id} -> ${row.actualFirst} (pred: ${row.predicted.join(',') || 'none'})`).join('; ')}${misses.length > 12 ? '; ...' : ''}`);
  }
  return lines.join('\n');
}

async function reportPaths(explicit) {
  if (explicit.length > 0) return explicit;
  let names = [];
  try { names = await readdir(REPORT_DIR); } catch { return []; }
  return names.filter((name) => name.endsWith('.json')).sort().map((name) => join(REPORT_DIR, name));
}

async function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const explicit = argv.filter((arg) => !arg.startsWith('--'));
  const paths = await reportPaths(explicit);
  if (paths.length === 0) {
    console.error('prefetch-report: no benchmark report JSON files found; run node benchmark/run.mjs --model first or pass paths');
    process.exit(2);
  }
  const { tasks } = await loadTasks();
  const reports = [];
  for (const path of paths) {
    let report;
    try { report = JSON.parse(await readFile(path, 'utf8')); } catch { continue; }
    if (!Array.isArray(report?.results)) continue;
    const summary = summarizeReport(report, tasks);
    if (summary.tasks === 0) continue;
    reports.push({ path, summary });
  }
  if (reports.length === 0) {
    console.error('prefetch-report: no readable benchmark reports with matching tasks');
    process.exit(2);
  }
  if (json) {
    console.log(JSON.stringify(reports.map(({ path, summary }) => ({
      report: path,
      tasks: summary.tasks,
      withFirstTool: summary.withFirstTool,
      predictedHit: summary.predictedHit,
      top1Exact: summary.top1Exact,
      extraPicks: summary.extraPicks,
      loaderCalls: summary.loaderCalls,
      recordedPredictions: summary.recordedPredictions,
      rows: summary.rows,
    })), null, 2));
    return;
  }
  let totalTasks = 0;
  let totalFirst = 0;
  let totalHit = 0;
  let totalTop1 = 0;
  let totalLoader = 0;
  let totalRecorded = 0;
  for (const { path, summary } of reports) {
    console.log(formatSummary(path.replace(/^.*benchmark[\\/]reports[\\/]/, ''), summary));
    totalTasks += summary.tasks;
    totalFirst += summary.withFirstTool;
    totalHit += summary.predictedHit;
    totalTop1 += summary.top1Exact;
    totalLoader += summary.loaderCalls;
    totalRecorded += summary.recordedPredictions;
  }
  if (reports.length > 1) {
    console.log(`all reports (rows count repeated task runs): tasks ${totalTasks}, first molbio tool ${totalFirst}; predicted includes first ${totalHit}/${totalFirst}; top-1 exact ${totalTop1}/${totalFirst}; loader called ${totalLoader}/${totalTasks}; predictions recorded ${totalRecorded}/${totalTasks}`);
  }
}

if (import.meta.main) await main();
