/**
 * dsh-molbio-tools/test/benchmark-jobs.mjs
 *
 * Guards the benchmark runner's concurrency and workspace changes:
 *   - the async worker pool keeps input order and the concurrency ceiling;
 *   - --jobs is validated, defaults to 5, and --keep-workspace is parsed;
 *   - workspaces live under benchmark/.workspace and dispose()/prune() work;
 *   - the Markdown summary reports task time, wall clock and the job count.
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEFAULT_JOBS, mapPool, parseArgs, renderMarkdown } from '../benchmark/run.mjs';
import { WORKSPACE_ROOT, makeWorkspace, pruneWorkspaces } from '../benchmark/tools.mjs';

assert.equal(DEFAULT_JOBS, 5, 'the default pool width is 5');

// ── mapPool: order, concurrency ceiling, every item once ────────────────────
{
  const items = Array.from({ length: 20 }, (_, index) => index);
  let active = 0;
  let peak = 0;
  const seen = [];
  const results = await mapPool(items, 4, async (item) => {
    active += 1;
    peak = Math.max(peak, active);
    seen.push(item);
    await new Promise((resolve) => setTimeout(resolve, (20 - item) % 5));
    active -= 1;
    return `item-${item}`;
  });
  assert.deepEqual(results, items.map((item) => `item-${item}`), 'results keep the input order, not completion order');
  assert.equal(new Set(seen).size, items.length, 'every item is processed exactly once');
  assert.ok(peak <= 4, `concurrency stays at or below the pool width (peak ${peak})`);
  assert.ok(peak > 1, 'the pool actually runs items concurrently');
  assert.deepEqual(await mapPool([], 5, async () => { throw new Error('must not be called'); }), [], 'an empty input is a no-op');
  assert.deepEqual(await mapPool([3, 1, 2], 1, async (item) => item * 2), [6, 2, 4], '--jobs 1 stays deterministic/serial');
}

// ── CLI flags ──────────────────────────────────────────────────────────────
{
  const defaults = parseArgs([]);
  assert.equal(defaults.jobs, undefined);
  assert.equal(defaults.keepWorkspace, false);
  assert.equal(parseArgs(['--model', '--jobs', '1']).jobs, 1);
  assert.equal(parseArgs(['--model', '--jobs', '8']).jobs, 8);
  assert.equal(parseArgs(['--model', '--keep-workspace']).keepWorkspace, true);
  assert.throws(() => parseArgs(['--jobs', '0']), /positive integer/);
  assert.throws(() => parseArgs(['--jobs', '2.5']), /positive integer/);
  assert.throws(() => parseArgs(['--jobs', 'many']), /positive integer/);
  assert.throws(() => parseArgs(['--jobs']), /positive integer/);
  assert.equal(parseArgs(['--offline', '--jobs', '3']).jobs, 3, 'the flag parses in any mode (the model loop consumes it)');
}

// ── workspace: fixed root, per-run directory, dispose, prune ───────────────
{
  assert.ok(WORKSPACE_ROOT.endsWith(join('benchmark', '.workspace')), `workspace root is benchmark/.workspace: ${WORKSPACE_ROOT}`);
  const root = await mkdtemp(join(tmpdir(), 'molbio-jobs-test-'));
  try {
    const one = await makeWorkspace({ root, name: 'run-1' });
    assert.equal(one.path, join(root, 'run-1'));
    await mkdir(join(one.path, 'task-a'), { recursive: true });
    await writeFile(join(one.path, 'task-a', 'out.txt'), 'x', 'utf8');
    assert.equal(await readFile(join(one.path, 'task-a', 'out.txt'), 'utf8'), 'x');
    await one.dispose();
    await assert.rejects(() => stat(one.path), 'dispose removes the run directory');

    const kept = await makeWorkspace({ root, name: 'run-kept', keep: true });
    await kept.dispose();
    assert.ok((await stat(kept.path)).isDirectory(), 'keep:true leaves the directory');
    await rm(kept.path, { recursive: true, force: true });

    const a = await makeWorkspace({ root, name: 'run-a' });
    const b = await makeWorkspace({ root, name: 'run-b' });
    await utimes(a.path, new Date(1000), new Date(1000));
    await utimes(b.path, new Date(2000), new Date(2000));
    const removed = await pruneWorkspaces(root, { keep: 1 });
    assert.deepEqual(removed, ['run-a']);
    await assert.rejects(() => stat(a.path));
    assert.ok((await stat(b.path)).isDirectory(), 'prune keeps the newest directory');
    await a.dispose();
    await b.dispose();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

// ── Markdown: task-time sum is not labelled wall clock ──────────────────────
{
  const report = {
    startedAt: '2026-12-19T00:00:00.000Z',
    harnessVersion: '0.3.0-rc.2',
    harnessRoot: 'x',
    profile: 'molbio-bench',
    results: [],
    summary: {
      total: 0, passed: 0, failed: 0, toolsOk: 0, argsOk: 0, answerOk: 0,
      ms: 12000, wallMs: 2400, jobs: 5, steps: 0,
      tokens: { totalTokens: 0 },
    },
  };
  const markdown = renderMarkdown(report);
  assert.match(markdown, /task time 12 s \(sum\)/, 'the summed per-task time is labelled as a sum');
  assert.match(markdown, /wall clock 2 s/, 'wall clock is the new summary.wallMs');
  assert.match(markdown, /5 job\(s\)/, 'the report records the pool width');
  assert.ok(markdown.indexOf('wall clock 2 s') > -1);
}

console.log('benchmark-jobs checks passed: mapPool order/limit, --jobs parsing, benchmark/.workspace lifecycle, wall-clock summary');
