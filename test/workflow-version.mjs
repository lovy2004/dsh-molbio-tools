/**
 * test/workflow-version.mjs — 版本号脚本（build/bump-version.mjs）的回归测试。
 * 覆盖四套工作流的版本规则：feature 次版本 +1 且 patch 归零、fix/adapt 只加 patch、
 * 默认不动主版本、只有显式 --major 才升主版本，以及根包/面板包独立目标。
 */
import assert from 'node:assert/strict';

import {
  BUMP_KINDS,
  TARGETS,
  nextVersion,
  parseArgs,
  parseVersion,
  replaceVersion,
  targetPackages,
} from '../build/bump-version.mjs';

// feature：次版本号 +1，修订号归零
assert.equal(nextVersion('1.4.0', 'feature'), '1.5.0');
assert.equal(nextVersion('1.4.7', 'feature'), '1.5.0');
assert.equal(nextVersion('0.1.24', 'feature'), '0.2.0');
assert.equal(nextVersion('2.9.9', 'feature'), '2.10.0');

// fix / adapt：只加修订号
assert.equal(nextVersion('1.4.0', 'fix'), '1.4.1');
assert.equal(nextVersion('1.4.9', 'fix'), '1.4.10');
assert.equal(nextVersion('1.4.0', 'adapt'), '1.4.1');
assert.equal(nextVersion('0.1.24', 'adapt'), '0.1.25');

// 只有显式 major 才动主版本
assert.equal(nextVersion('1.4.0', 'feature', { major: true }), '2.0.0');
assert.equal(nextVersion('1.4.0', 'fix', { major: true }), '2.0.0');
assert.equal(nextVersion('1.4.0', 'feature', { major: false }), '1.5.0');

// 非法输入明确报错，不静默产生错误版本号
assert.throws(() => nextVersion('1.4.0', 'docs'), /unknown kind/);
assert.throws(() => nextVersion('1.4', 'fix'), /plain x\.y\.z/);
assert.throws(() => nextVersion('v1.4.0', 'fix'), /plain x\.y\.z/);
assert.throws(() => parseVersion('1.4.0-beta.1'), /plain x\.y\.z/);

// 目标映射：根包与面板包是两条独立版本线
assert.deepEqual(targetPackages('root'), ['root']);
assert.deepEqual(targetPackages('panel'), ['panel']);
assert.deepEqual(targetPackages('all'), ['root', 'panel']);
assert.throws(() => targetPackages('both'), /unknown target/);
assert.equal(TARGETS.root, 'package.json');
assert.equal(TARGETS.panel, 'packages/molbio-panel/package.json');
assert.deepEqual(BUMP_KINDS, { feature: 'minor', fix: 'patch', adapt: 'patch' });

// 参数解析
assert.deepEqual(parseArgs(['--kind', 'feature', '--target', 'all', '--dry-run']), {
  kind: 'feature', target: 'all', major: false, dryRun: true, help: false,
});
assert.deepEqual(parseArgs(['--kind=fix', '--target=root', '--major']), {
  kind: 'fix', target: 'root', major: true, dryRun: false, help: false,
});
assert.equal(parseArgs(['--help']).help, true);
assert.throws(() => parseArgs(['--kind', 'feature']), /missing --target/);
assert.throws(() => parseArgs(['--target', 'root']), /missing --kind/);
assert.throws(() => parseArgs(['--kind', 'feature', '--target', 'root', '--nope']), /unknown argument/);

// replaceVersion 只改 version 字段并保留其余文本
const manifestText = '{\n  "name": "x",\n  "version": "1.4.0",\n  "other": "1.4.0"\n}\n';
assert.equal(
  replaceVersion(manifestText, '1.5.0'),
  '{\n  "name": "x",\n  "version": "1.5.0",\n  "other": "1.4.0"\n}\n',
);
assert.throws(() => replaceVersion('{"name":"x"}', '1.5.0'), /exactly one "version"/);
assert.throws(() => replaceVersion('{"version":"1.0.0","nested":{"version":"2.0.0"}}', '1.1.0'), /exactly one "version"/);

console.log('workflow version checks passed');
