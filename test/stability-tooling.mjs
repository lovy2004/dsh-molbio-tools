/**
 * dsh-molbio-tools/test/stability-tooling.mjs
 *
 * Stability regression tests for the benchmark/development tooling:
 *
 *  - M28: a timed-out or non-zero-exit benchmark child FAILS the task;
 *  - M29: a trace with no final answer cannot report `passed: true`;
 *  - Low: --task/--tools/--timeout reject missing or invalid values (exit 2);
 *  - Low: Windows can run `npm prefix -g` without EINVAL, and the prefix
 *    fallback understands both Windows and Unix install layouts;
 *  - M30: workspaces carry a pid lock and are pruned only when old and unowned;
 *  - Low: benchmark/_probe-all.mjs imports the current fixtures and runs.
 *
 * No model is called and no network is used. The only child processes are the
 * npm version probe and the probe script, both local.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { npmGlobalPrefix, npmPrefixInvocation, packageDirsUnderPrefix } from '../benchmark/harness.mjs';
import { parseArgs, replayReport } from '../benchmark/run.mjs';
import { applyProcessStatus, foldEvents, scoreTrace } from '../benchmark/score.mjs';
import { makeWorkspace, pruneWorkspaces, WORKSPACE_LOCK } from '../benchmark/tools.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

/**
 * Run a child with FILE-backed stdio rather than pipes. Some sandboxes forbid
 * opening named pipes for a child's captured stdout (spawnSync then returns
 * EPERM with status null), while redirecting to a file works everywhere.
 */
async function runCaptured(args, timeout = 120000) {
  const dir = await mkdtemp(join(tmpdir(), 'molbio-tooling-'));
  const outPath = join(dir, 'stdout.txt');
  const errPath = join(dir, 'stderr.txt');
  const outFd = openSync(outPath, 'w');
  const errFd = openSync(errPath, 'w');
  try {
    const child = spawnSync(process.execPath, args, {
      cwd: repoRoot,
      stdio: ['ignore', outFd, errFd],
      timeout,
      windowsHide: true,
    });
    return {
      status: child.status,
      signal: child.signal,
      error: child.error,
      stdout: await readFile(outPath, 'utf8'),
      stderr: await readFile(errPath, 'utf8'),
    };
  } finally {
    closeSync(outFd);
    closeSync(errFd);
    await rm(dir, { recursive: true, force: true });
  }
}

// ── (1) process status and missing-answer scoring ───────────────────────────
{
  const task = {
    id: 'stability-process',
    assertions: [{ where: 'tool', pattern: 'the result' }],
    expect_tools: ['molbio_x'],
  };
  const trace = foldEvents([
    { type: 'tool_call', callId: 'c', tool: 'molbio_x', input: {} },
    { type: 'tool_result', callId: 'c', status: 'completed', result: 'the result' },
    { type: 'final', text: 'done' },
  ]);
  const clean = scoreTrace(task, trace);
  assert.equal(clean.passed, true, 'the control trace passes');
  assert.equal(applyProcessStatus(clean, { code: 0, timedOut: false }), clean, 'a clean exit does not change the score');

  for (const run of [
    { code: 1, timedOut: false },
    { code: 0, timedOut: true },
    { code: null, timedOut: false },
    { code: 1, timedOut: true },
  ]) {
    const scored = applyProcessStatus(clean, run);
    assert.equal(scored.passed, false, `process code=${run.code}, timedOut=${run.timedOut} must fail the task`);
    assert.ok(
      scored.failures.some((failure) => failure.kind === 'infrastructure'),
      'the process failure appears in failures as infrastructure',
    );
  }

  // M29: tool-only assertions with no final answer must still fail.
  const answerless = foldEvents([
    { type: 'tool_call', callId: 'c', tool: 'molbio_x', input: {} },
    { type: 'tool_result', callId: 'c', status: 'completed', result: 'the result' },
  ]);
  const scored = scoreTrace(task, answerless);
  assert.equal(scored.tools_ok, true);
  assert.equal(scored.answer_ok, false, 'no final answer means answer_ok is false');
  assert.equal(scored.passed, false, 'passed must agree with failures, even for tool-only assertions');
}

// ── (1b) replay carries the recorded process verdict ────────────────────────
{
  const task = {
    id: 'replay-process',
    category: 'stability',
    tier: 'core',
    expect_tools: ['molbio_x'],
    assertions: [{ where: 'tool', pattern: 'ok' }],
  };
  const recorded = {
    id: task.id,
    answer: 'done',
    toolCalls: ['molbio_x'],
    toolResults: [{ tool: 'molbio_x', status: 'completed', result: 'ok' }],
    usage: {},
    truncated: false,
  };
  const report = (result) => ({ summary: { total: 1, passed: 1 }, results: [result] });
  const failed = replayReport({ report: report({ ...recorded, exitCode: 1, timedOut: false }), taskList: { tasks: [task] } });
  assert.equal(failed.results[0].passed, false, 'replaying a non-zero exit must not produce PASS');
  assert.ok(failed.results[0].failures.some((failure) => failure.kind === 'infrastructure'));
  const timedOut = replayReport({ report: report({ ...recorded, exitCode: 0, timedOut: true }), taskList: { tasks: [task] } });
  assert.equal(timedOut.results[0].passed, false, 'replaying a timed-out run must not produce PASS');
  const legacy = replayReport({ report: report(recorded), taskList: { tasks: [task] } });
  assert.equal(legacy.results[0].passed, true, 'reports that predate the process fields remain comparable');
}

// ── (2) value-taking flags are strict ───────────────────────────────────────
{
  assert.equal(parseArgs(['--task', 'fasta-tools']).task, 'fasta-tools');
  assert.equal(parseArgs(['--tools', 'fasta_fastq']).tools, 'fasta_fastq');
  assert.equal(parseArgs(['--timeout', '2500']).timeoutMs, 2500);
  for (const argv of [
    ['--task'],
    ['--task', '--model'],
    ['--tools'],
    ['--tools', '--offline'],
    ['--timeout'],
    ['--timeout', '--offline'],
    ['--timeout', 'abc'],
    ['--timeout', 'NaN'],
    ['--timeout', '0'],
    ['--timeout', '-1'],
    ['--timeout', 'Infinity'],
  ]) {
    assert.throws(() => parseArgs(argv), /takes a value|positive number/, `must reject ${JSON.stringify(argv)}`);
  }
}

// ── (3) a usage error exits 2 instead of running the suite ─────────────────
{
  const runPath = join(repoRoot, 'benchmark', 'run.mjs');
  for (const argv of [
    ['--offline', '--task'],
    ['--offline', '--tools'],
    ['--offline', '--timeout'],
    ['--offline', '--timeout', 'abc'],
    ['--offline', '--timeout', '0'],
  ]) {
    const child = await runCaptured([runPath, ...argv], 30000);
    assert.equal(
      child.status,
      2,
      `${argv.join(' ')} must exit 2 (stderr: ${child.stderr}; spawn error: ${child.error?.message ?? 'none'})`,
    );
    assert.match(child.stderr, /benchmark:/, 'the usage error is printed');
    assert.doesNotMatch(child.stdout, /offline suite/, 'the usage error must not fall through to running the suite');
  }
}

// ── (4) npm invocation is Windows-safe and both install layouts are probed ──
{
  const invocation = npmPrefixInvocation();
  assert.deepEqual(invocation.args.slice(-2), ['prefix', '-g'], 'the query is fixed literal argv');
  if (process.platform === 'win32') {
    assert.ok(
      invocation.shell === true || invocation.command === process.execPath,
      'on Windows npm must run through a shell with literal args, or through the npm JS entry',
    );
  }
  const layouts = packageDirsUnderPrefix(join('some', 'prefix'));
  assert.equal(layouts.length, 2);
  assert.ok(
    layouts.some((dir) => dir.endsWith(join('node_modules', '@deepseek-ai', 'dsh'))),
    'the Windows layout <prefix>/node_modules is probed',
  );
  assert.ok(
    layouts.some((dir) => dir.endsWith(join('lib', 'node_modules', '@deepseek-ai', 'dsh'))),
    'the Unix layout <prefix>/lib/node_modules is probed',
  );

  // Only assert the live query when npm actually answers. Some sandboxes deny
  // the stdout pipe execFileSync needs (EPERM); that is an environment limit,
  // not a regression. A real Windows EINVAL from spawning npm.cmd without a
  // shell is already caught by the invocation-shape assertion above.
  const direct = spawnSync(invocation.command, invocation.args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    shell: invocation.shell,
    timeout: 30000,
    windowsHide: true,
  });
  if (direct.error !== undefined && ['EPERM', 'EACCES', 'ENOENT'].includes(direct.error.code)) {
    console.log(`stability-tooling: skipped the live npm prefix query (${direct.error.code})`);
  } else {
    assert.equal(direct.status, 0, `npm prefix -g failed: ${direct.error?.message ?? direct.stderr}`);
    const prefix = npmGlobalPrefix();
    assert.equal(prefix, direct.stdout.trim(), 'npmGlobalPrefix returns the prefix npm reports');
    assert.ok(typeof prefix === 'string' && prefix.length > 0);
  }
}

// ── (5) workspace locks protect live runs; old unowned runs are still swept ─
{
  const root = await mkdtemp(join(tmpdir(), 'molbio-stability-ws-'));
  try {
    const live = await makeWorkspace({ root, name: 'live-run' });
    const lock = JSON.parse(await readFile(join(live.path, WORKSPACE_LOCK), 'utf8'));
    assert.equal(lock.pid, process.pid, 'a workspace records its owner pid');
    assert.deepEqual(await pruneWorkspaces(root, { keep: 0 }), [], 'a fresh live workspace survives');
    await utimes(live.path, new Date(1000), new Date(1000));
    assert.deepEqual(await pruneWorkspaces(root, { keep: 0 }), [], 'an old workspace with a live pid lock still survives');
    await live.dispose();

    const legacy = join(root, 'legacy-run');
    await mkdir(legacy);
    await utimes(legacy, new Date(1000), new Date(1000));
    assert.deepEqual(await pruneWorkspaces(root, { keep: 0 }), ['legacy-run'], 'an old workspace with no lock is still cleaned up');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

// ── (6) probe-all imports current fixtures and actually runs ────────────────
{
  const probe = await runCaptured([join(repoRoot, 'benchmark', '_probe-all.mjs')], 120000);
  assert.equal(
    probe.status,
    0,
    `benchmark/_probe-all.mjs must run without a SyntaxError or runtime failure${probe.error ? `: ${probe.error.message}` : ''}\n${(probe.stderr ?? '').slice(0, 1500)}`,
  );
  assert.match(probe.stdout, /GG vector BsaI-free backbone: \[\]/, 'the BsaI-free fixture premise is reported');
  assert.match(probe.stdout, /===== fixture sanity/, 'the probe completed its whole run');
}

console.log('stability-tooling checks passed: process-status and answerless scoring, strict flags/exit 2, Windows npm prefix, locked workspace pruning, probe-all execution');
