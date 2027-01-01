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
import { WORKSPACE_LOCK, WORKSPACE_MAX_AGE_MS, WORKSPACE_ROOT, makeWorkspace, pruneWorkspaces } from '../benchmark/tools.mjs';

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
  // Value-taking flags must never silently fall back to a default.
  assert.throws(() => parseArgs(['--task']), /--task takes a value/);
  assert.throws(() => parseArgs(['--task', '--offline']), /--task takes a value/);
  assert.throws(() => parseArgs(['--tools']), /--tools takes a value/);
  assert.throws(() => parseArgs(['--tools', '--model']), /--tools takes a value/);
  assert.throws(() => parseArgs(['--timeout']), /--timeout takes a value/);
  assert.throws(() => parseArgs(['--timeout', '--offline']), /--timeout takes a value/);
  assert.throws(() => parseArgs(['--timeout', 'abc']), /positive number/);
  assert.throws(() => parseArgs(['--timeout', '0']), /positive number/);
  assert.throws(() => parseArgs(['--timeout', '-5']), /positive number/);
  assert.throws(() => parseArgs(['--timeout', 'Infinity']), /positive number/);
  assert.throws(() => parseArgs(['--timeout', 'NaN']), /positive number/);
  assert.equal(parseArgs(['--task', 'fasta-tools']).task, 'fasta-tools');
  assert.equal(parseArgs(['--tools', 'fasta_fastq']).tools, 'fasta_fastq');
  assert.equal(parseArgs(['--timeout', '1500']).timeoutMs, 1500);
}

// ── workspace: fixed root, per-run directory, dispose, prune ───────────────
{
  assert.ok(WORKSPACE_ROOT.endsWith(join('benchmark', '.workspace')), `workspace root is benchmark/.workspace: ${WORKSPACE_ROOT}`);
  const root = await mkdtemp(join(tmpdir(), 'molbio-jobs-test-'));
  try {
    const one = await makeWorkspace({ root, name: 'run-1' });
    assert.equal(one.path, join(root, 'run-1'));
    assert.equal(
      JSON.parse(await readFile(join(one.path, WORKSPACE_LOCK), 'utf8')).pid,
      process.pid,
      'a workspace records its owning pid so a concurrent prune can leave it alone',
    );
    await mkdir(join(one.path, 'task-a'), { recursive: true });
    await writeFile(join(one.path, 'task-a', 'out.txt'), 'x', 'utf8');
    assert.equal(await readFile(join(one.path, 'task-a', 'out.txt'), 'utf8'), 'x');
    await one.dispose();
    await assert.rejects(() => stat(one.path), 'dispose removes the run directory');

    const kept = await makeWorkspace({ root, name: 'run-kept', keep: true });
    await kept.dispose();
    assert.ok((await stat(kept.path)).isDirectory(), 'keep:true leaves the directory');
    await rm(kept.path, { recursive: true, force: true });

    // A fresh workspace (or one whose lock names a live pid) must survive even
    // when the caller asks to keep zero old directories. This is the M30
    // regression: the old prune kept only the newest mtime and deleted a
    // concurrent run's live directory.
    const live = await makeWorkspace({ root, name: 'run-live' });
    assert.deepEqual(await pruneWorkspaces(root, { keep: 0 }), [], 'a fresh, live-owned workspace survives prune');
    const old = new Date(Date.now() - WORKSPACE_MAX_AGE_MS - 60000);
    await utimes(live.path, old, old);
    assert.deepEqual(await pruneWorkspaces(root, { keep: 0 }), [], 'age alone does not override a live pid lock');
    await live.dispose();

    const a = await makeWorkspace({ root, name: 'run-a' });
    const b = await makeWorkspace({ root, name: 'run-b' });
    // Emulate finished/crashed runs: remove the locks, then make them stale.
    await rm(join(a.path, WORKSPACE_LOCK));
    await rm(join(b.path, WORKSPACE_LOCK));
    await utimes(a.path, new Date(1000), new Date(1000));
    await utimes(b.path, new Date(2000), new Date(2000));
    const removed = await pruneWorkspaces(root, { keep: 1 });
    assert.deepEqual(removed, ['run-a']);
    await assert.rejects(() => stat(a.path));
    assert.ok((await stat(b.path)).isDirectory(), 'prune keeps the requested newest unlocked directory');
    await a.dispose();
    await b.dispose();

    // An old workspace whose lock names a dead pid is still cleaned up.
    const dead = await makeWorkspace({ root, name: 'run-dead' });
    await writeFile(join(dead.path, WORKSPACE_LOCK), JSON.stringify({ pid: 2147483647, startedAt: 0 }));
    await utimes(dead.path, old, old);
    assert.deepEqual(await pruneWorkspaces(root, { keep: 0 }), ['run-dead'], 'a crashed run becomes prunable once its pid is gone and it is old');

    // A pre-lock workspace is protected while fresh and swept once old.
    const legacy = join(root, 'run-legacy');
    await mkdir(legacy);
    assert.deepEqual(await pruneWorkspaces(root, { keep: 0 }), [], 'a fresh legacy directory with no lock is protected by age');
    await utimes(legacy, old, old);
    assert.deepEqual(await pruneWorkspaces(root, { keep: 0 }), ['run-legacy'], 'an old legacy directory is still cleaned up');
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
