/**
 * dsh-molbio-tools/build/bump-version.mjs
 *
 * 提交工作流使用的版本号脚本。规则（与用户约定一致，详见 docs/workflows/README.md）：
 *   - 没有明确声明时主版本号不动；
 *   - feature（更新：新功能/已有功能优化）→ 次版本号 +1，修订号归零；
 *   - fix / adapt（纯修复、DSH 适配修复）→ 只加修订号；
 *   - 只有显式传入 --major 才升主版本（主版本 +1，次版本与修订号归零）。
 *
 * 根包 dsh-molbio-tools 与面板包 dsh-molbio-panel 是两条独立版本线：
 *   --target root | panel | all
 *
 * 用法：
 *   node build/bump-version.mjs --kind feature --target root --dry-run
 *   node build/bump-version.mjs --kind feature --target all
 *   node build/bump-version.mjs --kind fix --target root
 *   node build/bump-version.mjs --kind adapt --target all
 *   node build/bump-version.mjs --kind feature --target all --major   # 仅用户明确声明时
 *
 * 本脚本只改 package.json 的 version 字段；CHANGELOG、文档与 tag 仍由提交工作流处理。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 工作流类型 → 递增的 semver 部分（显式 --major 会覆盖为 major）。 */
export const BUMP_KINDS = Object.freeze({
  feature: 'minor',
  fix: 'patch',
  adapt: 'patch',
});

/** 目标包 → 相对仓库根的 package.json。 */
export const TARGETS = Object.freeze({
  root: 'package.json',
  panel: 'packages/molbio-panel/package.json',
});

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** 解析纯 x.y.z 版本号；允许 0 开头以外的标准 semver 数字段。 */
export function parseVersion(version) {
  if (typeof version !== 'string') throw new TypeError('version must be a string');
  const match = SEMVER.exec(version);
  if (match === null) throw new Error(`not a plain x.y.z version: ${JSON.stringify(version)}`);
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

/**
 * 计算下一个版本号。
 * @param {string} current 当前 x.y.z 版本
 * @param {'feature'|'fix'|'adapt'} kind 工作流类型
 * @param {{major?: boolean}} [options] major=true 表示用户明确声明主版本更新
 * @returns {string} 新版本号
 */
export function nextVersion(current, kind, options = {}) {
  const version = parseVersion(current);
  if (!Object.hasOwn(BUMP_KINDS, kind)) {
    throw new Error(`unknown kind: ${JSON.stringify(kind)} (expected feature | fix | adapt)`);
  }
  if (options.major === true) return `${version.major + 1}.0.0`;
  const part = BUMP_KINDS[kind];
  if (part === 'minor') return `${version.major}.${version.minor + 1}.0`;
  return `${version.major}.${version.minor}.${version.patch + 1}`;
}

/** 展开 --target。 */
export function targetPackages(target) {
  if (target === 'root') return ['root'];
  if (target === 'panel') return ['panel'];
  if (target === 'all') return ['root', 'panel'];
  throw new Error(`unknown target: ${JSON.stringify(target)} (expected root | panel | all)`);
}

/** 解析命令行参数（与 CLI 同用，测试可直接驱动）。 */
export function parseArgs(argv) {
  const args = { kind: undefined, target: undefined, major: false, dryRun: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '--help' || raw === '-h') {
      args.help = true;
      continue;
    }
    if (raw === '--major') {
      args.major = true;
      continue;
    }
    if (raw === '--dry-run') {
      args.dryRun = true;
      continue;
    }
    const [flag, inline] = raw.split('=', 2);
    const takeValue = () => {
      if (inline !== undefined) return inline;
      index += 1;
      if (index >= argv.length) throw new Error(`missing value for ${flag}`);
      return argv[index];
    };
    if (flag === '--kind') {
      args.kind = takeValue();
      continue;
    }
    if (flag === '--target') {
      args.target = takeValue();
      continue;
    }
    throw new Error(`unknown argument: ${raw}`);
  }
  if (args.help) return args;
  if (!args.kind) throw new Error('missing --kind (feature | fix | adapt)');
  if (!Object.hasOwn(BUMP_KINDS, args.kind)) {
    throw new Error(`unknown --kind: ${JSON.stringify(args.kind)} (expected feature | fix | adapt)`);
  }
  if (!args.target) throw new Error('missing --target (root | panel | all)');
  targetPackages(args.target);
  return args;
}

/** 把 package.json 文本里唯一的 "version" 字段替换为新版本，保留其余格式。 */
export function replaceVersion(text, next) {
  const pattern = /("version"\s*:\s*")([^"]+)(")/g;
  const matches = [...text.matchAll(pattern)];
  if (matches.length !== 1) {
    throw new Error(`expected exactly one "version" field in package.json, found ${matches.length}`);
  }
  return text.replace(pattern, (_whole, head, _old, tail) => `${head}${next}${tail}`);
}

const USAGE = `用法:
  node build/bump-version.mjs --kind <feature|fix|adapt> --target <root|panel|all> [--dry-run] [--major]

  feature  更新：次版本号 +1，修订号归零
  fix      修复：只加修订号
  adapt    适配：按纯修复只加修订号
  --major  仅当用户明确声明主版本更新时使用（主版本 +1，次版本/修订号归零）
  --dry-run 只打印，不写文件
`;

export function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(`bump-version: ${error instanceof Error ? error.message : String(error)}`);
    console.error(USAGE);
    return 1;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const changed = [];
  try {
    for (const key of targetPackages(args.target)) {
      const relative = TARGETS[key];
      const absolute = join(root, relative);
      const text = readFileSync(absolute, 'utf8');
      const manifest = JSON.parse(text);
      const next = nextVersion(manifest.version, args.kind, { major: args.major });
      const reason = args.major
        ? '显式主版本更新：major+1，minor/patch 归零'
        : args.kind === 'feature'
          ? '功能更新：minor+1，patch 归零'
          : args.kind === 'fix'
            ? '修复：patch+1'
            : '适配（按修复处理）：patch+1';
      if (!args.dryRun) writeFileSync(absolute, replaceVersion(text, next), 'utf8');
      changed.push({ key, name: manifest.name, relative, from: manifest.version, to: next });
      console.log(`${args.dryRun ? '[dry-run] ' : ''}${key} ${manifest.name}: ${manifest.version} -> ${next}（${reason}）`);
    }
  } catch (error) {
    console.error(`bump-version: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (changed.some((entry) => entry.key === 'root')) {
    console.log('提示：在 CHANGELOG.md 顶部补上 ## [<新根版本>] — YYYY-MM-DD 段落，并运行 npm run check。');
  }
  if (changed.length > 0 && args.dryRun) console.log('dry-run：未写入任何文件。');
  return 0;
}

const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedDirectly) process.exitCode = main();
