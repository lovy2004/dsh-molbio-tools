# dsh-molbio-tools — Agent 工作流入口

本文件是本仓库给 agent 的入口与速查表。完整的四套工作流规范在
[docs/workflows/README.md](docs/workflows/README.md)：

| 用户意图 / 触发词 | 执行的工作流 | 规范 |
| --- | --- | --- |
| "更新工作流" / 添加新功能 / 优化已有功能 | 更新（Update） | [docs/workflows/update.md](docs/workflows/update.md) |
| "修复工作流" + 指定模块（或指定 bug） | 修复（Fix） | [docs/workflows/fix.md](docs/workflows/fix.md) |
| "适配工作流" / DSH 版本更新后的兼容处理 | 适配（Adapt） | [docs/workflows/adapt.md](docs/workflows/adapt.md) |
| "提交工作流" / 把更改提交到远程 | 提交（Submit） | [docs/workflows/submit.md](docs/workflows/submit.md) |

## 开工前必读（优先级从高到低）

1. 本文件与对应的 `docs/workflows/<name>.md`；
2. [docs/rules.md](docs/rules.md)：不能违反的硬规则（preset 行按包名引用、客户端产物纪律、
   不泄露凭据、图片测试命令等）；
3. [docs/workflow.md](docs/workflow.md)：测试/构建/发布/DSH 升级的机制细节；
4. [docs/change-process.md](docs/change-process.md)：一次变更的通用分类、步骤与门禁矩阵。

## 四个工作流速查

- **更新**：新功能或已有功能优化。按验收标准实现、补测试/benchmark/文档，
  `npm run check` + 相关套件通过。
- **修复**：先扫描用户指定的模块并给出发现清单（严重级别/文件行/复现/期望与实际），
  每个确认的 bug 先写会失败的回归断言再修；修完跑相关套件。扫描无 bug 就报告无改动，不提交。
- **适配**：先确认**全局安装的 DSH**（`dsh --version`）是最新版本；
  不是最新则 `npm install -g @deepseek-ai/dsh@latest` 更新后再做适配测试；
  用全局 DSH 跑 `node test/preset-health.mjs`、`node test/contract.mjs`、
  `node test/drift-probe.mjs`、`node build/check.mjs --strict` 与 `npm test`，
  按 [docs/workflow.md](docs/workflow.md) §4 吸收上游 standard preset 并更新基线声明。
- **提交**：只由提交工作流执行版本号、CHANGELOG、门禁、commit、`git push origin main`、
  `git tag -a v<根版本>` 与 tag 推送（推 tag 会触发 CD 发布两个 npm 包）。
  没有用户明确要求时，其它工作流不得 push/打 tag。
  **远程统一用已登录的 `gh` 账号的 SSH 通道**：`gh auth status` 确认账号，`ssh -T git@github.com` 验证，
  remote 用 `git@github.com:lovy2004/dsh-molbio-tools.git`（本机 `~/.ssh/config` 走 `ssh.github.com:443`）；
  本机 HTTPS remote 连接有问题，不要用 HTTPS 或 `gh auth setup-git` 的 HTTPS helper 推送。

## 版本号规则（硬约定）

- 默认**主版本号不动**；只有用户明确声明主版本更新时才升主版本。
- 功能新增/功能优化：**次版本号 +1，修订号归零**。
- 纯修复（含 DSH 适配修复）：**只加修订号**。
- 根包 `dsh-molbio-tools` 与面板包 `dsh-molbio-panel` 独立升版，只提升实际受影响的包。
- 用 `node build/bump-version.mjs --kind <feature|fix|adapt> --target <root|panel|all> [--dry-run]`
  修改版本号（仅当用户明确要求主版本更新时加 `--major`）。

## 通用纪律

- 一个工作流一个意图；不夹带无关重构，不修改无关文件。
- 生成物不手改：`lib/client.js`、`packages/molbio-panel/lib/client.js` 由
  `node build/client-bundle.mjs` 生成；`cordis.patch.yml` 由 `node build/preset-patch.mjs` 生成。
- 跑会打开图片的测试/命令时带 `MOLBIO_AUTO_VIEW=0`。
- 不绕过沙箱、不跳过门禁、不 force push；改动文档计数、工具数或 benchmark 题数时同步
  所有被 `npm run check` 检查的数字。
- 修改完成后若用户未要求提交，停在已验证的工作区状态并报告改动与测试结果。
