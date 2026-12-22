/**
 * dsh-molbio-tools/build/check.mjs
 *
 * The fast, offline pre-commit gate. It answers one question:
 *
 *     "if I committed and released right now, would anything be silently wrong?"
 *
 * It is deliberately NOT a replacement for `npm test`. The suites answer "do the
 * tools still compute correctly"; this gate answers the cheaper, drift-shaped
 * questions that used to be answered by a human remembering a checklist:
 *
 *   1. the registered tool count and the number written in every doc agree;
 *   2. every benchmark task still names existing tools, and the task count in
 *      the docs agrees (a renamed tool used to keep 72/72 green by luck);
 *   3. the committed client bundle and bundle patch match their sources;
 *   4. package.json's version has a CHANGELOG section and the panel version is
 *      a plain x.y.z;
 *   5. no tracked file's CONTENT differs from the index while `git status`
 *      calls it clean (the stat-cache trap: a same-size edit whose mtime was
 *      preserved is invisible to git and would be left out of the commit);
 *   6. the locally installed DSH matches the preset's declared baseline
 *      (a warning by default, a failure with --strict);
 *   7. the GitHub Release body is new tools + fixes only (no install block, no
 *      version table, no links) and refuses an entry with neither heading;
 *   8. no `test*` script spends tokens on the real-model benchmark (model runs
 *      are opt-in, for a new or optimised tool only — rules.md §6);
 *   9. every guard above can still FAIL — each one is fed a mutation first.
 *
 * Usage:
 *   node build/check.mjs              # fast checks; baseline mismatch is a warning
 *   node build/check.mjs --strict     # baseline mismatch is a failure (CI/release)
 *   node build/check.mjs --suites     # additionally run prompt + smoke + offline bench
 *   node build/check.mjs --self-test  # only the mutation cases
 *
 * Exit code: 0 when every check passes, 1 otherwise. Everything is read-only;
 * the gate never rewrites an artifact (the repair is always printed instead).
 *
 * Deliberate strictness: a numeric claim is located by an exact PHRASE, so
 * rewording one of those sentences is a failure too — update the pattern in the
 * same commit that rewrites the sentence. The alternative (a loose regex that
 * matches anything) is a guard that quietly stops checking, which is exactly
 * what rules.md §9 forbids.
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGenerator } from './client-bundle-core.mjs';
import { buildPatch, rowBlockOf } from './preset-patch.mjs';
import { changelogSection, versionShapeProblem } from './release-preflight.mjs';
import { releaseNotes, renderNotes } from './release-notes.mjs';
import { findHarnessRoot } from '../benchmark/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const strict = process.argv.includes('--strict');
const withSuites = process.argv.includes('--suites');
const selfTestOnly = process.argv.includes('--self-test');
// The npm tarball deliberately excludes packages/ (a second DSH manifest in
// one tarball is ambiguous). Repository-only panel checks must report that they
// were skipped there instead of crashing on a missing file.
const hasPanelPackage = existsSync(join(ROOT, 'packages', 'molbio-panel', 'package.json'));

const read = (relative) => readFileSync(join(ROOT, relative), 'utf8');
const normalize = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

/** Every file that can declare a molbio_* tool: the entry plus tools/*.mjs. */
export function pluginSourceFiles() {
  return ['index.mjs', ...readdirSync(join(ROOT, 'tools')).filter((file) => file.endsWith('.mjs')).sort().map((file) => `tools/${file}`)];
}

/** The aggregate plugin source the source-scanning guards read. */
export function pluginSourceText() {
  return pluginSourceFiles().map(read).join('\n');
}

// ── pure helpers (exported so the mutation cases can drive them) ────────────

/** Every `name: 'molbio_*'` in the entry, deduplicated. */
export function toolNamesOf(indexText) {
  const names = new Set();
  for (const match of indexText.matchAll(/\bname: '(molbio_[a-z0-9_]+)'/g)) names.add(match[1]);
  return [...names].sort();
}

/**
 * The split's structural invariant: every molbio_* tool is declared exactly once,
 * in a tools/*.mjs module (never back in the thin entry).
 * @param {string} indexText the entry source.
 * @param {string[]} toolTexts the tools/*.mjs sources.
 * @returns {string[]} problems; empty means the placement is sound.
 */
export function toolDefinitionProblems(indexText, toolTexts) {
  const problems = [];
  if (/\bname:\s*'molbio_[a-z0-9_]+'/.test(indexText)) {
    problems.push('index.mjs declares a molbio_* tool; definitions belong in tools/*.mjs');
  }
  const counts = new Map();
  for (const match of toolTexts.join('\n').matchAll(/\bname:\s*'(molbio_[a-z0-9_]+)'/g)) {
    counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
  }
  for (const [name, count] of counts) {
    if (count !== 1) problems.push(`${name} is defined ${count} times under tools/`);
  }
  if (counts.size === 0) problems.push('no molbio_* tool definition was found under tools/');
  return problems;
}

/**
 * Compare numeric claims in documents with the computed count.
 * @param {{file: string, pattern: RegExp, label: string}[]} claims
 * @param {(file: string) => string} readText
 * @param {number} expected
 * @returns {{file: string, label: string, found: string[], expected: number}[]}
 */
export function countMismatches(claims, readText, expected) {
  const problems = [];
  for (const claim of claims) {
    const text = readText(claim.file);
    const found = [...text.matchAll(claim.pattern)].map((match) => match.slice(1).filter((part) => part !== undefined));
    if (found.length === 0) {
      problems.push({ file: claim.file, label: claim.label, found: ['<claim not found>'], expected });
      continue;
    }
    for (const groups of found) {
      if (!groups.every((value) => Number(value) === expected)) {
        problems.push({ file: claim.file, label: claim.label, found: groups, expected });
      }
    }
  }
  return problems;
}

/** One committed artifact against the text its sources produce. */
export function artifactMismatches(entries) {
  return entries.filter((entry) => entry.actual !== undefined && normalize(entry.actual) !== normalize(entry.expected));
}

/**
 * Files whose CONTENT differs from the index but which `git status` reports as
 * clean. `dirty` is the porcelain path set, so ordinary unstaged edits are not
 * reported here — only the edits git cannot see.
 * @param {{path: string, indexSha: string, workSha: string}[]} entries
 * @param {Set<string>} dirty
 */
export function invisibleEdits(entries, dirty) {
  return entries.filter((entry) => !dirty.has(entry.path) && entry.indexSha !== entry.workSha);
}

/**
 * Routine scripts (`test`, `test:*`, `pretest`, `posttest`) must never invoke the
 * real-model benchmark: it costs tokens and only belongs to "a tool was added or
 * an existing tool was optimised". `bench:offline` is allowed — it runs no model.
 * @param {Record<string, string>} scripts - package.json's "scripts"
 * @returns {string[]} offending `name: command` entries
 */
export function modelRunsInRoutineScripts(scripts) {
  const offenders = [];
  for (const [name, command] of Object.entries(scripts ?? {})) {
    const routine = name === 'test' || name.startsWith('test:') || name === 'pretest' || name === 'posttest';
    if (!routine) continue;
    if (/--model\b/.test(command)) {
      offenders.push(`${name}: ${command}`);
      continue;
    }
    const benchCalls = [...command.matchAll(/\bbench(?::[a-z-]+)?\b/g)].map((match) => match[0]);
    if (benchCalls.some((call) => call !== 'bench:offline')) offenders.push(`${name}: ${command}`);
  }
  return offenders;
}

/** Benchmark tasks that name a tool the plugin does not register. */
export function unknownToolReferences(tasks, toolNames) {
  const known = new Set(toolNames);
  const problems = [];
  for (const task of tasks) {
    for (const name of [...(task.covers ?? []), ...(task.expect_tools ?? [])]) {
      if (!known.has(name)) problems.push({ id: task.id, name });
    }
  }
  return problems;
}

// ── the checks ──────────────────────────────────────────────────────────────

const results = [];
function record(name, status, detail, hint) {
  results.push({ name, status, detail, hint });
}

const toolClaims = [
  { file: 'README.md', pattern: /为它提供 \*\*(\d+) 个/g, label: 'README · 工具数' },
  { file: 'README.md', pattern: /（按任务分组的 (\d+) 个工具）/g, label: 'README · 目录' },
  { file: 'README.md', pattern: /\*\*(\d+) 个工具只在这个模式里出现\*\*/g, label: 'README · 只在该模式' },
  { file: 'README.md', pattern: /(\d+) 个工具按任务分为/g, label: 'README · 分组' },
  { file: 'docs/maintainer.md', pattern: /\*\*(\d+) 个 `molbio_\*` 工具\*\*/g, label: 'maintainer · 工具数' },
  { file: 'docs/rules.md', pattern: /断言 \*\*(\d+)\/(\d+) 个已注册工具/g, label: 'rules · 覆盖断言' },
  { file: 'docs/workflow.md', pattern: /`(\d+)\/(\d+) tools covered`/g, label: 'workflow · 覆盖断言' },
  { file: 'packages/molbio-panel/README.md', pattern: /注册 \*\*(\d+) 个工具\*\*/g, label: 'panel README · 工具数' },
  { file: 'packages/molbio-panel/README.md', pattern: /\| (\d+) 个 molbio 工具 \|/g, label: 'panel README · 表格' },
  { file: 'docs/change-process.md', pattern: /\*\*(\d+) 个工具\*\*/g, label: 'change-process · 工具数' },
];

const taskClaims = [
  { file: 'README.md', pattern: /全部 (\d+) 题/g, label: 'README · 题数' },
  { file: 'docs/maintainer.md', pattern: /`bench:full` 全部 (\d+) 题/g, label: 'maintainer · 题数' },
  { file: 'docs/workflow.md', pattern: /相关题 \/ (\d+) 题/g, label: 'workflow · 题数' },
  { file: 'docs/change-process.md', pattern: /(\d+) 道 benchmark 题/g, label: 'change-process · 题数' },
];

export async function runCoreChecks() {
  results.length = 0;
  const tools = toolNamesOf(pluginSourceText());

  // 1. tool count vs every document that states it
  const activeToolClaims = hasPanelPackage ? toolClaims : toolClaims.filter((claim) => !claim.file.startsWith('packages/molbio-panel/'));
  const skippedClaims = toolClaims.length - activeToolClaims.length;
  const toolProblems = countMismatches(activeToolClaims, read, tools.length);
  record('工具数 / 文档计数', toolProblems.length === 0 ? 'ok' : 'fail',
    toolProblems.length === 0 ? `${tools.length} tools; ${activeToolClaims.length} claims match${skippedClaims > 0 ? ` (${skippedClaims} panel-only claim(s) skipped: no packages/molbio-panel)` : ''}`
      : toolProblems.map((p) => `${p.file} ${p.label}: ${p.found.join('/')} (expected ${p.expected})`).join('; '),
    'docs 里的数字必须与 index.mjs 注册的工具数一致；改工具数就同步这 9 处。');

  // 1b. the split's structural invariant: one definition per tool, all under tools/
  const placementProblems = toolDefinitionProblems(read('index.mjs'), pluginSourceFiles().filter((file) => file.startsWith('tools/')).map(read));
  record('工具定义归属', placementProblems.length === 0 ? 'ok' : 'fail',
    placementProblems.length === 0 ? 'every molbio_* tool is declared exactly once in tools/*.mjs; index.mjs declares none'
      : placementProblems.join('; '),
    'index.mjs 只做装配；工具定义只能在 tools/*.mjs 里各出现一次。');

  // 2. benchmark tasks: count claims + coverage of real tool names
  const taskDir = join(ROOT, 'benchmark', 'tasks');
  const tasks = [];
  const taskFiles = existsSync(taskDir)
    ? readdirSync(taskDir).filter((file) => file.endsWith('.json')).sort()
    : [];
  for (const file of taskFiles) {
    const document = JSON.parse(read(`benchmark/tasks/${file}`));
    for (const task of document.tasks ?? []) tasks.push(task);
  }
  const taskProblems = countMismatches(taskClaims, read, tasks.length);
  const unknown = unknownToolReferences(tasks, tools);
  const duplicateIds = tasks.map((task) => task.id).filter((id, index, all) => all.indexOf(id) !== index);
  const taskOk = taskProblems.length === 0 && unknown.length === 0 && duplicateIds.length === 0;
  record('benchmark 任务', taskOk ? 'ok' : 'fail',
    taskOk ? `${tasks.length} tasks; ${taskClaims.length} claims match; every covers/expect_tools name is registered`
      : [...taskProblems.map((p) => `${p.file} ${p.label}: ${p.found.join('/')} (expected ${p.expected})`),
        ...unknown.map((u) => `task ${u.id} names unknown tool ${u.name}`),
        ...(duplicateIds.length > 0 ? [`duplicate task ids: ${duplicateIds.join(', ')}`] : [])].join('; '),
    '任务引用的工具名必须存在；题数变化要同步 README/maintainer/workflow。');

  // 3. committed artifacts vs sources
  const artifacts = [];
  const generator = await createGenerator({ entry: join(ROOT, 'build', 'client-entry.mjs'), baseDir: ROOT });
  for (const targetRoot of [ROOT, ...(hasPanelPackage ? [join(ROOT, 'packages', 'molbio-panel')] : [])]) {
    const manifest = JSON.parse(readFileSync(join(targetRoot, 'package.json'), 'utf8'));
    const clientRel = typeof manifest.exports?.['./client'] === 'string'
      ? manifest.exports['./client']
      : manifest.exports?.['./client']?.default;
    if (typeof clientRel !== 'string') continue;
    const output = join(targetRoot, clientRel);
    artifacts.push({
      label: `${manifest.name} ${clientRel}`,
      expected: generator.renderBundle(manifest.name).text,
      actual: existsSync(output) ? readFileSync(output, 'utf8') : undefined,
      hint: 'node build/client-bundle.mjs',
    });
  }
  const rows = rowBlockOf(read('preset/molbio-lab/agent.cordis.yml'));
  const meta = read('preset/molbio-lab/preset.yml');
  const displayName = /^name:\s*(.+)$/m.exec(meta)?.[1]?.trim();
  const description = /^description:\s*(.+)$/m.exec(meta)?.[1];
  if (rows !== undefined && description !== undefined) {
    artifacts.push({
      label: 'cordis.patch.yml',
      expected: buildPatch({ rows, description, displayName }),
      actual: read('cordis.patch.yml'),
      hint: 'node build/preset-patch.mjs',
    });
  }
  const staleArtifacts = artifactMismatches(artifacts);
  const missingArtifacts = artifacts.filter((entry) => entry.actual === undefined);
  record('构建产物', staleArtifacts.length === 0 && missingArtifacts.length === 0 ? 'ok' : 'fail',
    staleArtifacts.length === 0 && missingArtifacts.length === 0
      ? `${artifacts.length} artifact(s) match their sources`
      : [...staleArtifacts.map((entry) => `${entry.label} STALE → ${entry.hint}`),
        ...missingArtifacts.map((entry) => `${entry.label} MISSING → ${entry.hint}`)].join('; '),
    '产物必须与源一起提交；不要手改，重跑生成器。');

  // 4. version + CHANGELOG
  const manifest = JSON.parse(read('package.json'));
  const panel = hasPanelPackage ? JSON.parse(read('packages/molbio-panel/package.json')) : undefined;
  const section = changelogSection(read('CHANGELOG.md'), manifest.version);
  const panelProblem = panel === undefined ? undefined : versionShapeProblem(panel.version);
  const versionOk = section.found && panelProblem === undefined;
  record('版本与 CHANGELOG', versionOk ? 'ok' : 'fail',
    versionOk ? `${manifest.version} has a CHANGELOG section${panel === undefined ? '; panel-only package not in this tarball' : `; panel ${panel.version}`}`
      : [!section.found ? `CHANGELOG has no section for ${manifest.version}` : '',
        panelProblem ? `panel version: ${panelProblem}` : ''].filter(Boolean).join('; '),
    '改版本号必须同时写 CHANGELOG 该版本段落；面板版本必须是 x.y.z。');

  // 5. GitHub Release body: new tools + fixes, and nothing else
  let releaseProblem;
  let releaseBody = '';
  try {
    releaseBody = releaseNotes(`v${manifest.version}`);
    for (const line of releaseBody.split('\n')) {
      if (line === '' || line === '## 新增工具' || line === '## 修复') continue;
      if (!line.startsWith('- ')) {
        releaseProblem = `unexpected line in the release body: ${line}`;
        break;
      }
    }
    if (releaseProblem === undefined && /npm install|npm entries|CHANGELOG|blob\/v/.test(releaseBody)) {
      releaseProblem = 'the release body carries install/admin text';
    }
  } catch (error) {
    releaseProblem = error instanceof Error ? error.message : String(error);
  }
  record('发布说明', releaseProblem === undefined ? 'ok' : 'fail',
    releaseProblem === undefined
      ? `v${manifest.version}: ${releaseBody.split('\n').filter((line) => line.startsWith('- ')).length} bullet(s), new tools + fixes only`
      : releaseProblem,
    'GitHub Release 只收 `### 新增工具` / `### 修复` 的顶层 bullet；格式见 docs/change-process.md §5。');

  // 6. benchmark policy: routine scripts never spend tokens
  const modelLeaks = modelRunsInRoutineScripts(manifest.scripts);
  record('benchmark 策略', modelLeaks.length === 0 ? 'ok' : 'fail',
    modelLeaks.length === 0 ? 'no routine (test*) script runs the real model; model runs stay opt-in'
      : modelLeaks.join('; '),
    '真实模型评测只在新工具/优化工具时按需跑（rules.md §6）；npm test 与 CI 只跑 --offline。');

  // 7. edits git cannot see (content differs from the index, status says clean)
  try {
    const dirty = new Set(execFileSync('git', ['status', '--porcelain', '-z'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0').filter(Boolean).map((entry) => entry.slice(3)));
    const index = new Map();
    for (const entry of execFileSync('git', ['ls-files', '-s', '-z'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean)) {
      const [metaText, path] = entry.split('\t');
      const [mode, sha] = metaText.split(' ');
      if (path !== undefined && mode !== '120000') index.set(path, sha);
    }
    const textExtensions = new Set(['.mjs', '.js', '.json', '.md', '.yml', '.yaml', '.svg', '.txt', '.csv', '.tsv', '.gitignore', '.gitattributes', '.gff3']);
    const entries = [];
    for (const [path, indexSha] of index) {
      const absolute = join(ROOT, path);
      if (!existsSync(absolute)) continue;
      const stats = statSync(absolute);
      if (!stats.isFile() || stats.size > 4 * 1024 * 1024) continue;
      if (!textExtensions.has(path.slice(path.lastIndexOf('.'))) && path !== 'LICENSE' && !path.endsWith('.d.ts')) continue;
      const bytes = readFileSync(absolute);
      if (bytes.subarray(0, 8192).includes(0)) continue; // binary fixture
      const text = normalize(bytes.toString('utf8'));
      const workSha = createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex');
      entries.push({ path, indexSha, workSha });
    }
    const hidden = invisibleEdits(entries, dirty);
    record('工作树隐形改动', hidden.length === 0 ? 'ok' : 'fail',
      hidden.length === 0 ? `${entries.length} tracked text files match the index`
        : `${hidden.map((entry) => entry.path).join(', ')} differ from the index but git status calls them clean — run \`touch <file>\` then \`git add -A\`, or the commit will silently drop them`,
      'OPS/编辑器若保留 mtime，同尺寸改动会落进 git 的 stat 缓存盲区。');
  } catch (error) {
    record('工作树隐形改动', 'skip', `git unavailable: ${error instanceof Error ? error.code ?? error.message : String(error)}`, '在装有 git 的普通终端运行本门禁。');
  }

  // 8. DSH baseline (declared by the preset header) vs the installed harness
  const baseline = /# Baseline:.*?dsh\s+(\S+)/.exec(read('preset/molbio-lab/agent.cordis.yml'))?.[1];
  let installed;
  try {
    const harnessRoot = findHarnessRoot(process.env.DSH_HARNESS_ROOT);
    installed = harnessRoot === undefined ? undefined : JSON.parse(readFileSync(join(harnessRoot, 'package.json'), 'utf8')).version;
  } catch {
    installed = undefined;
  }
  if (baseline === undefined || installed === undefined) {
    record('DSH 基线', 'skip', `baseline ${baseline ?? 'unreadable'}; installed ${installed ?? 'not found'}`,
      'preset 头部应当有 `# Baseline: ... dsh <version>`；本机需要安装一份 DSH。');
  } else if (installed === baseline) {
    record('DSH 基线', 'ok', `installed ${installed} matches the declared baseline`);
  } else {
    record('DSH 基线', strict ? 'fail' : 'warn',
      `installed ${installed} != declared baseline ${baseline}; preset-health/contract/drift-probe will report drift that is not YOUR change`,
      '升级本机 DSH，或把改动放到基线版本上验证；CI 已 pin 该版本。');
  }
  return { tools, tasks, artifacts };
}

// ── the guards must be able to fail ─────────────────────────────────────────

export function runMutationCases() {
  const cases = [];
  const check = (name, caught, detail) => cases.push({ name, caught, detail });

  const wrongCount = countMismatches(
    [{ file: 'x.md', pattern: /(\d+) tools/g, label: 'x' }],
    () => 'this file says 63 tools', 72);
  check('文档计数守卫', wrongCount.length === 1, 'a doc claiming 63 against 72 is caught');

  const wrongTask = countMismatches(
    [{ file: 'x.md', pattern: /(\d+) tasks/g, label: 'x' }],
    () => 'this file says 70 tasks', 73);
  check('题数守卫', wrongTask.length === 1, 'a doc claiming 70 against 73 is caught');

  const stale = artifactMismatches([{ label: 'a', expected: 'new text\n', actual: 'old text\n' }]);
  check('产物守卫', stale.length === 1, 'a stale artifact is caught');

  const hidden = invisibleEdits([{ path: 'a.mjs', indexSha: 'aaa', workSha: 'bbb' }], new Set());
  const visible = invisibleEdits([{ path: 'a.mjs', indexSha: 'aaa', workSha: 'bbb' }], new Set(['a.mjs']));
  check('隐形改动守卫', hidden.length === 1 && visible.length === 0, 'a clean-but-changed file is caught; a normally modified one is not');

  const unknown = unknownToolReferences([{ id: 't', covers: ['molbio_gone'] }], ['molbio_here']);
  check('任务工具名守卫', unknown.length === 1, 'a task naming a removed tool is caught');

  const missing = changelogSection('# Changelog\n\n## [0.1.0]\n', '0.2.0');
  check('CHANGELOG 守卫', missing.found === false, 'a version with no section is caught');

  const emptyNotes = (() => {
    try {
      renderNotes({ new: [], fix: [] });
      return false;
    } catch {
      return true;
    }
  })();
  check('发布说明守卫', emptyNotes, 'a release entry with no tool/fix bullets is refused');

  const modelLeak = modelRunsInRoutineScripts({
    test: 'node benchmark/run.mjs --model --changed',
    'test:unit': 'node --run bench:full',
    'test:ok': 'node --run bench:offline',
    bench: 'node benchmark/run.mjs --model',
  });
  check('benchmark 策略守卫', modelLeak.length === 2, 'a routine script that calls the model is caught; bench:offline and the opt-in bench script are not');


  const misplaced = toolDefinitionProblems("const t = define({ name: 'molbio_x' });", ["name: 'molbio_a'", "name: 'molbio_a'"]);
  check('工具定义归属守卫', misplaced.length === 2, 'a tool back in index and a duplicate definition are both caught');

  return cases;
}

// ── suite runner (needs a shell that may spawn node) ────────────────────────

function runSuites() {
  const suites = [
    { label: 'prompt', args: ['test/prompt.mjs'] },
    { label: 'offline benchmark', args: ['benchmark/run.mjs', '--offline'] },
    { label: 'smoke', args: ['test/smoke.mjs'] },
  ];
  const output = [];
  for (const suite of suites) {
    try {
      execFileSync(process.execPath, suite.args, { cwd: ROOT, env: { ...process.env, MOLBIO_AUTO_VIEW: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
      output.push({ label: suite.label, status: 'ok' });
    } catch (error) {
      const blocked = error?.code === 'EPERM' || error?.code === 'EACCES';
      output.push({ label: suite.label, status: blocked ? 'skip' : 'fail', detail: blocked ? 'sandbox blocks child processes; run it in a normal shell' : (error?.stderr?.toString().trim().split('\n').pop() ?? String(error?.code)) });
    }
  }
  return output;
}

// ── report ──────────────────────────────────────────────────────────────────

const SYMBOL = { ok: 'ok  ', warn: 'WARN', fail: 'FAIL', skip: 'skip' };

function printReport() {
  console.log('dsh-molbio-tools · pre-commit check' + (strict ? ' (strict)' : ''));
  console.log('');
  for (const result of results) {
    console.log(`  ${SYMBOL[result.status]}  ${result.name} — ${result.detail}`);
    if (result.status !== 'ok' && result.hint !== undefined) console.log(`         ↳ ${result.hint}`);
  }
}

let failed = false;

if (selfTestOnly) {
  const cases = runMutationCases();
  for (const testCase of cases) {
    console.log(`  ${testCase.caught ? 'ok  ' : 'FAIL'}  ${testCase.name} — ${testCase.detail}`);
    if (!testCase.caught) failed = true;
  }
} else {
  const mutation = runMutationCases();
  const mutationFailed = mutation.filter((testCase) => !testCase.caught);
  await runCoreChecks();
  results.push({
    name: '守卫自检',
    status: mutationFailed.length === 0 ? 'ok' : 'fail',
    detail: mutationFailed.length === 0 ? `${mutation.length} mutation case(s) caught` : `${mutationFailed.map((c) => c.name).join(', ')} did not catch its mutation`,
    hint: '一个从没红过的守卫不算守卫（rules.md §9）。',
  });
  if (withSuites) {
    for (const suite of runSuites()) {
      results.push({ name: `套件 · ${suite.label}`, status: suite.status, detail: suite.detail ?? 'passed', hint: 'npm test 的一部分' });
    }
  }
  printReport();
  const failures = results.filter((result) => result.status === 'fail');
  const warnings = results.filter((result) => result.status === 'warn');
  failed = failures.length > 0;
  console.log('');
  console.log(failed
    ? `结论: FAIL (${failures.length} failed${warnings.length > 0 ? `, ${warnings.length} warning` : ''}) — 修好上面的问题再提交`
    : `结论: PASS${warnings.length > 0 ? ` (${warnings.length} warning)` : ''} — 下一步见 docs/change-process.md`);
  if (!withSuites) console.log('提示: `node build/check.mjs --suites` 会额外跑 prompt / offline benchmark / smoke。');
}

process.exitCode = failed ? 1 : 0;
