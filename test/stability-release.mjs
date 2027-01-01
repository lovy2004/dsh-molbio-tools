/**
 * dsh-molbio-tools/test/stability-release.mjs
 *
 * Offline regressions for the 2027-01-01 stability audit's release/audit tooling
 * items. No network and no real publish: registry calls are driven through an
 * injected fetch, the REBASE page fetch is injected, and file writes go to a
 * unique temp directory that is removed in finally.
 *
 * Covered:
 *  - probeRegistry/fetchPublishedArtifact carry an AbortSignal deadline and
 *    report a timeout with the existing 'unknown'/skip semantics;
 *  - rebase-audit writes ONLY on usable evidence, keeps the old file on any
 *    unreachable page or on no records, and backs it up before a good write;
 *  - the release gate accepts FINAL versions only in BOTH tagVersion and
 *    packageVersionCheck (so v1.4.0-rc.1 cannot pass one and fail the other);
 *  - release-notes reports a missing --out value instead of throwing
 *    writeFileSync(undefined).
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import {
  REGISTRY_TIMEOUT_MS,
  fetchPublishedArtifact,
  packageVersionCheck,
  probeRegistry,
  publishedState,
  tagVersion,
  versionShapeProblem,
} from '../build/release-preflight.mjs';
import { METHYLATION_SENSITIVITY, METHYLATION_SITES } from '../lib.mjs';
import { auditDecision, parseRebaseArgs, runRebaseAudit } from '../build/rebase-audit.mjs';
import { USAGE, cliOptions, releaseNotes } from '../build/release-notes.mjs';

const notes = [];

/** A fetch that never resolves until its AbortSignal fires. */
function hangingFetch() {
  let seen;
  const fetchImpl = (_url, options) => {
    seen = options?.signal;
    return new Promise((_resolve, reject) => {
      // Keep the event loop alive: AbortSignal.timeout's own timer is unref'd,
      // so a bare pending promise would let Node exit with an unsettled TLA
      // before the deadline fires. The abort listener clears this fallback.
      const keepAlive = setTimeout(() => reject(new Error('mock request never aborted')), 5000);
      options.signal.addEventListener('abort', () => {
        clearTimeout(keepAlive);
        reject(options.signal.reason ?? new Error('aborted'));
      }, { once: true });
    });
  };
  return { fetchImpl, signal: () => seen };
}

/** Build a ustar archive with one regular-file entry (as test/release.mjs does). */
function tarEntry(name, text) {
  const payload = new TextEncoder().encode(text);
  const padded = Math.ceil(payload.length / 512) * 512 || 512;
  const archive = new Uint8Array(512 + padded + 1024);
  archive.set(new TextEncoder().encode(name).subarray(0, 100), 0);
  archive.set(new TextEncoder().encode(`${payload.length.toString(8).padStart(11, '0')}\u0000`), 124);
  archive[156] = 0x30;
  archive.set(payload, 512);
  return archive;
}

// ── (1) registry timeouts keep the existing semantics ───────────────────────
{
  assert.equal(REGISTRY_TIMEOUT_MS, 30_000, 'the registry deadline is the documented 30s');

  const hanging = hangingFetch();
  const started = performance.now();
  const probe = await probeRegistry('dsh-molbio-tools', '1.4.0', { fetchImpl: hanging.fetchImpl, timeoutMs: 40 });
  const elapsed = performance.now() - started;
  assert.ok(hanging.signal() instanceof AbortSignal, 'probeRegistry must pass an AbortSignal to fetch');
  assert.equal(hanging.signal().aborted, true, 'the request signal is aborted at the deadline');
  assert.match(probe.error, /timed out after 40ms/, 'the timeout is reported as a readable error');
  assert.ok(elapsed < 2000, `a hanging registry must not hold the gate; took ${elapsed}ms`);
  assert.equal(publishedState(probe, '1.4.0').state, 'unknown', 'a timed-out probe keeps the existing unknown -> attempt semantics');

  const artifactHanging = hangingFetch();
  const artifactStarted = performance.now();
  const artifact = await fetchPublishedArtifact('https://example.invalid/package.tgz', { fetchImpl: artifactHanging.fetchImpl, timeoutMs: 40 });
  const artifactElapsed = performance.now() - artifactStarted;
  assert.equal(artifact, undefined, 'a timed-out artifact fetch is skipped, not thrown');
  assert.equal(artifactHanging.signal().aborted, true, 'the artifact request is aborted too');
  assert.ok(artifactElapsed < 2000, `a hanging tarball must not hold the gate; took ${artifactElapsed}ms`);

  let called = false;
  assert.equal(await fetchPublishedArtifact(undefined, { fetchImpl: () => { called = true; } }), undefined);
  assert.equal(called, false, 'an absent tarball URL makes no request');

  // Positive controls with a real Response: the options must not break the path.
  let request;
  const document = {
    name: 'dsh-molbio-tools',
    'dist-tags': { latest: '1.4.0' },
    versions: { '1.4.0': { dist: { tarball: 'https://example.invalid/t.tgz' } } },
  };
  const goodProbe = await probeRegistry('dsh-molbio-tools', '1.4.0', {
    registry: 'https://registry.example.invalid',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify(document), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.ok(request.options.signal instanceof AbortSignal, 'the successful path still carries a deadline');
  assert.equal(request.url, 'https://registry.example.invalid/dsh-molbio-tools');
  assert.equal(goodProbe.version, '1.4.0');
  assert.equal(goodProbe.latest, '1.4.0');
  assert.equal(goodProbe.artifact, 'https://example.invalid/t.tgz');

  const tarball = new Uint8Array(gzipSync(tarEntry('package/lib/client.js', 'console.log(1);\n')));
  const artifactGood = await fetchPublishedArtifact('https://example.invalid/t.tgz', {
    fetchImpl: async (_url, options) => {
      assert.ok(options.signal instanceof AbortSignal, 'the artifact request carries a deadline');
      return new Response(tarball, { status: 200 });
    },
    timeoutMs: 1000,
  });
  assert.equal(artifactGood, 'console.log(1);\n', 'a successful artifact fetch still returns the client source');
  notes.push('registry and tarball fetches time out via AbortSignal and keep the unknown/skip semantics');
}

// ── (2) rebase-audit writes only on usable evidence ─────────────────────────
{
  assert.equal(auditDecision({ recorded: 2, noRecord: 0, unreachable: 0 }).ok, true);
  const allUnreachable = auditDecision({ recorded: 0, noRecord: 0, unreachable: 2 });
  assert.equal(allUnreachable.ok, false);
  assert.match(allUnreachable.problems.join('\n'), /could not be fetched/);
  assert.match(allUnreachable.problems.join('\n'), /no enzyme returned/);
  const allNoRecord = auditDecision({ recorded: 0, noRecord: 3, unreachable: 0 });
  assert.equal(allNoRecord.ok, false, 'a run that read no record is not evidence');
  assert.match(allNoRecord.problems.join('\n'), /no enzyme returned/);
  assert.equal(auditDecision({ recorded: 1, noRecord: 1, unreachable: 1 }).ok, false, 'a partial run must not replace the committed file');

  const parsed = parseRebaseArgs(['EcoRI', '--out', 'evidence.json', '--no-backup']);
  assert.deepEqual(parsed.enzymes, ['EcoRI']);
  assert.equal(parsed.outPath, resolve('evidence.json'));
  assert.equal(parsed.backup, false);
  assert.deepEqual(parsed.errors, []);
  for (const argv of [['--out'], ['--out', '--no-backup'], ['--out', '']]) {
    assert.ok(parseRebaseArgs(argv).errors.some((error) => /--out needs a file path/.test(error)), JSON.stringify(argv));
  }
  assert.ok(parseRebaseArgs(['--wat']).errors.some((error) => /unknown option/.test(error)));

  const [firstEnzyme, secondEnzyme] = Object.keys(METHYLATION_SENSITIVITY).sort();
  assert.ok(firstEnzyme !== undefined && secondEnzyme !== undefined, 'lib.mjs declares at least two enzymes');
  const goodPage = '<font color="#008000"><pre>m6 GATC cut</pre></font>';
  const tempDir = await mkdtemp(join(tmpdir(), 'molbio-stability-release-'));
  try {
    const outPath = join(tempDir, 'rebase-audit.json');
    const original = `${JSON.stringify({ keep: true }, null, 2)}\n`;
    await writeFile(outPath, original, 'utf8');

    const none = await runRebaseAudit([firstEnzyme, secondEnzyme], {
      outPath, fetchPageImpl: async () => null, log: () => {},
    });
    assert.equal(none.ok, false, 'all unreachable is a failure');
    assert.equal(none.written, false);
    assert.equal(none.counts.unreachable, 2);
    assert.equal(await readFile(outPath, 'utf8'), original, 'all-unreachable must leave the existing JSON untouched');
    await assert.rejects(readFile(`${outPath}.bak`, 'utf8'), { code: 'ENOENT' }, 'a failed run creates no backup');

    const empty = await runRebaseAudit([firstEnzyme], { outPath, fetchPageImpl: async () => undefined, log: () => {} });
    assert.equal(empty.ok, false);
    assert.equal(await readFile(outPath, 'utf8'), original, 'all-no-record must leave the existing JSON untouched');

    const partial = await runRebaseAudit([firstEnzyme, secondEnzyme], {
      outPath,
      fetchPageImpl: async (enzyme) => (enzyme === firstEnzyme ? goodPage : null),
      log: () => {},
    });
    assert.equal(partial.ok, false, 'one unreachable page makes the run incomplete');
    assert.equal(partial.counts.recorded, 1);
    assert.equal(await readFile(outPath, 'utf8'), original, 'a partial run must not overwrite the previous evidence');

    const success = await runRebaseAudit([firstEnzyme, secondEnzyme], {
      outPath,
      fetchPageImpl: async (enzyme) => (enzyme === firstEnzyme ? goodPage : undefined),
      log: () => {},
    });
    assert.equal(success.ok, true);
    assert.equal(success.written, true);
    assert.equal(success.counts.recorded, 1);
    assert.equal(success.counts.noRecord, 1);
    const written = JSON.parse(await readFile(outPath, 'utf8'));
    assert.equal(written[firstEnzyme].rebase.dam.rows, 1);
    assert.equal(written[firstEnzyme].rebase.dam.counts.cut, 1);
    assert.equal(written[secondEnzyme].error, 'no REBASE record');
    assert.deepEqual(written._sites, METHYLATION_SITES, 'the written report still carries the site table');
    assert.ok(Array.isArray(written._unsupported));
    assert.equal(await readFile(`${outPath}.bak`, 'utf8'), original, 'the previous evidence is backed up before replacement');
    notes.push('rebase-audit refuses to overwrite evidence on a failed/incomplete run and backs up before a good write');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

// ── (3) final-only policy is the same at the tag and manifest gates ─────────
{
  assert.equal(versionShapeProblem('1.4.0'), undefined);
  assert.ok(versionShapeProblem('1.4.0-rc.1') !== undefined, 'a prerelease manifest is refused');
  const prereleaseTag = tagVersion('v1.4.0-rc.1');
  assert.ok(prereleaseTag.error !== undefined, 'a prerelease tag is refused by tagVersion');
  assert.match(prereleaseTag.error, /prerelease/);
  assert.deepEqual(tagVersion('v1.4.0'), { version: '1.4.0' });

  const prereleaseCheck = packageVersionCheck('1.4.0-rc.1', [
    { name: 'dsh-molbio-tools', tagVersioned: true, manifest: { version: '1.4.0-rc.1' } },
  ]);
  assert.equal(prereleaseCheck.ok, false, 'packageVersionCheck refuses what tagVersion refuses');
  assert.match(prereleaseCheck.mismatches.join('\n'), /not a plain <major>\.<minor>\.<patch>/);
  const stableCheck = packageVersionCheck('1.4.0', [
    { name: 'dsh-molbio-tools', tagVersioned: true, manifest: { version: '1.4.0' } },
  ]);
  assert.deepEqual(stableCheck, { ok: true, mismatches: [], missing: [] });
  assert.throws(() => releaseNotes('v1.4.0-rc.1', { changelog: '## [1.4.0-rc.1]\n\nbody long enough to be release notes\n' }), /prerelease/,
    'release-notes uses the same tag policy, so it cannot accept a prerelease the gate refuses');
  notes.push('the tag gate, manifest gate and release-notes all accept final versions only');
}

// ── (4) release-notes CLI misuse is a clean error ───────────────────────────
{
  assert.match(USAGE, /--out <file>/);
  assert.deepEqual(cliOptions(['--tag', 'v1.3.0', '--out', 'notes.md'], {}), { tag: 'v1.3.0', out: 'notes.md', errors: [] });
  const fromEnv = cliOptions([], { GITHUB_REF_NAME: 'v1.3.0' });
  assert.equal(fromEnv.tag, 'v1.3.0');
  assert.equal(fromEnv.out, undefined);
  assert.deepEqual(fromEnv.errors, []);
  for (const argv of [['--tag', 'v1.3.0', '--out'], ['--tag', 'v1.3.0', '--out', '--no-backup'], ['--tag', 'v1.3.0', '--out', '']]) {
    const options = cliOptions(argv, {});
    assert.ok(options.errors.some((error) => /--out needs a file path/.test(error)), `missing --out value must be reported: ${JSON.stringify(argv)}`);
  }
  for (const argv of [['--tag'], ['--tag', '--out', 'notes.md'], []]) {
    assert.ok(cliOptions(argv, {}).errors.some((error) => /pass --tag/.test(error)), `missing --tag must be reported: ${JSON.stringify(argv)}`);
  }
  notes.push('release-notes CLI validates missing --out/--tag values before touching the filesystem');
}

for (const note of notes) console.log(`  ok   ${note}`);
console.log(`\nstability release checks passed: ${notes.length}`);
