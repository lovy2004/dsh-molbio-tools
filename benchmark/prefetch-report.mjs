/**
 * dsh-molbio-tools/benchmark/prefetch-report.mjs
 *
 * Compare the local prefetch predictor with what the model actually reached
 * for first in real benchmark runs.
 *
 * Sources: benchmark report JSON files (benchmark/reports/*.json, gitignored
 * measurements). New reports carry a `prefetch` block recorded on the exact
 * rendered instruction; older reports are re-predicted from today's
 * renderInstruction(task). Reports with no matching task are skipped when they
 * were auto-discovered; a report the user named explicitly is never dropped
 * silently (bad JSON, an unreadable file or an empty/no-match report is an
 * error and makes the CLI exit non-zero).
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

/**
 * Summarise report files, keeping unusable files visible to the caller.
 *
 * Pure file-level helper: no process exit, no printing. `failures` entries are
 * marked `explicit` when the path came from the user's argument list, so the
 * CLI can treat those as errors while auto-discovered files are skipped with a
 * warning. A missing results array or zero matching tasks is a failure too:
 * those used to be silent `continue`s that let `0/0` look like success.
 */
export async function summarizeReportFiles(paths, tasks, options = {}) {
  const explicit = options.explicit instanceof Set ? options.explicit : new Set(options.explicit ?? []);
  const reports = [];
  const failures = [];
  for (const path of paths) {
    const isExplicit = explicit.has(path);
    try {
      let text;
      try { text = await readFile(path, 'utf8'); }
      catch (error) { throw new Error(`cannot read report: ${error?.message ?? String(error)}`); }
      let report;
      try { report = JSON.parse(text); }
      catch (error) { throw new Error(`invalid JSON: ${error?.message ?? String(error)}`); }
      if (!Array.isArray(report?.results)) throw new Error('not a benchmark report (missing a `results` array)');
      const summary = summarizeReport(report, tasks);
      if (summary.tasks === 0) throw new Error('no results match the current benchmark tasks');
      reports.push({ path, summary });
    } catch (error) {
      failures.push({ path, explicit: isExplicit, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return { reports, failures };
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
  const { reports, failures } = await summarizeReportFiles(paths, tasks, { explicit });
  for (const failure of failures) {
    if (failure.explicit) {
      console.error(`prefetch-report: error: ${failure.path}: ${failure.message}`);
    } else {
      console.error(`prefetch-report: warning: skipping auto-discovered report ${failure.path}: ${failure.message}`);
    }
  }
  const explicitFailures = failures.filter((failure) => failure.explicit);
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
  } else {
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
  if (explicitFailures.length > 0) {
    console.error(`prefetch-report: ${explicitFailures.length} explicitly named report file(s) could not be used`);
    process.exit(2);
  }
}

if (import.meta.main) await main();
