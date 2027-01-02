# 提交工作流（Submit）

**用途**：把已完成的更改提交到远程仓库，并按版本规则更新版本号。

**版本规则**（用户约定，默认不变）：

| 变更类型 | 版本变化（主版本不动） | 示例 |
| --- | --- | --- |
| 更新（新功能/已有功能优化） | 次版本号 +1，修订号归零 | `1.4.0 -> 1.5.0` |
| 修复（纯 bug 修复） | 只加修订号 | `1.4.0 -> 1.4.1` |
| 适配（DSH 适配修复） | 按纯修复只加修订号 | `1.4.0 -> 1.4.1` |
| 用户明确声明主版本更新 | 主版本 +1，次版本与修订号归零 | `1.4.0 -> 2.0.0` |

- 根包 `dsh-molbio-tools` 版本是发布 tag 的版本号；面板包 `dsh-molbio-panel` 是独立版本线，
  只有其自身内容/浏览器产物实际变化时才同步提升（例如只同步 DSH 兼容声明 → 面板包按修复只加修订号）。
- **没有用户明确声明时绝不提升主版本号**。
- 版本号用脚本写，不手工改 `package.json`：
  ```bash
  node build/bump-version.mjs --kind feature --target all --dry-run   # 先预览
  node build/bump-version.mjs --kind feature --target all
  node build/bump-version.mjs --kind fix --target root
  node build/bump-version.mjs --kind adapt --target all
  # 仅当用户明确要求主版本更新时：
  node build/bump-version.mjs --kind feature --target all --major
  ```
  `--target` 取值 `root` | `panel` | `all`；`--kind` 取值 `feature` | `fix` | `adapt`；
  `--dry-run` 只打印不写文件。

## 步骤

### 0. 前置条件

- 更新/修复/适配工作流已经完成，改动范围清楚，工作区没有无关修改；
- 确认本次版本类型：`feature`（更新）、`fix`（修复）或 `adapt`（适配）；
- 若在功能分支上工作，先把分支合入 `main`（或确认用户指定的目标分支），不要 force push；
- 先读 [rules.md](../rules.md) 与 [workflow.md](../workflow.md) §4 的发布前置要求。

### 1. 同步与核对工作区

**远程通道约定：本机 git 的 HTTPS 连接有问题，提交发布固定使用已登录的 `gh` 账号对应的 SSH 通道。**

1. 确认 gh 登录与 GitHub SSH 可用：
   ```bash
   gh auth status
   ssh -T git@github.com    # 期望输出 Hi lovy2004! You've successfully authenticated...
   ```
   （本机 `~/.ssh/config` 已把 `github.com` 指向 `ssh.github.com:443`，使用 `~/.ssh/id_ed25519`，无需额外端口参数。）
2. remote 必须是 SSH URL；若 `git remote -v` 仍是 `https://github.com/...`，切换到 SSH：
   ```bash
   git remote set-url origin git@github.com:lovy2004/dsh-molbio-tools.git
   git remote -v
   ```
3. 再核对工作区与远程：
   ```bash
   git status --short
   git fetch origin
   git branch --show-current
   ```

- 不要依赖 HTTPS 凭据或 `gh auth setup-git` 的 HTTPS helper 来推 main/tag；`fetch`/`push` 都走 SSH remote。
- 若 `ssh -T git@github.com` 失败，先修 SSH/gh 登录，不要退回 HTTPS push 或 force push。
- 确保要提交的内容都在、临时探针/报告/缓存文件不在（`.codex-tmp/`、`benchmark/reports/` 等被忽略，
  但不要把新临时文件带进提交）；
- 若需要从远程更新，使用普通 merge/rebase，处理冲突后再继续，不要覆盖他人改动。

### 2. 更新版本号

- 先看改动是否影响面板包：改了 `packages/molbio-panel/` 或浏览器半共享源码（导致
  `packages/molbio-panel/lib/client.js` 变化）→ 用 `--target all`；
  只改根包工具/宿主侧且面板产物未变 → `--target root`；
- 运行 `node build/bump-version.mjs --kind <类型> --target <root|panel|all>`；
- 在 `CHANGELOG.md` 顶部新增新根版本的段落：
  `## [x.y.z] — YYYY-MM-DD（标题）`，按需含 `### 新增工具`、`### 修复`、`### 内部`；
  注意 GitHub Release 只收 `### 新增工具` 与 `### 修复` 的顶层 bullet（见 `docs/workflow.md` §4）；
- 同步文档中"当前版本/面板版本"等会漂移的描述（`docs/maintainer.md`、`docs/roadmap.md`、
  `docs/history.md` 等；按仓库现有惯例）。

### 3. 重建与门禁

```bash
node build/client-bundle.mjs          # 改了浏览器半/共享客户端源码时
node build/preset-patch.mjs           # 改了 preset 行清单时
npm run check                         # 计数/题名/产物/版本/CHANGELOG 守卫
npm test                              # 全部套件 + offline benchmark + 发布守卫
node build/release-preflight.mjs --tag v<x.y.z>   # 发布特有前置检查
```

- 任何一步变红都先修，不跳过、不手改生成物、不改测试掩盖问题；
- 若 `check` 报 "GitHub Release 只收 ..." 或 "CHANGELOG has no section"，按提示修正
  CHANGELOG 段落；
- 确认 `lib/client.js` 与 `packages/molbio-panel/lib/client.js` 已重建且会被提交。

### 4. 提交并推送到远程

```bash
git add -A
git diff --cached --stat
git diff --cached                 # 至少读一遍自己的 diff
git commit -m "<feat|fix|chore(adapt)>: <摘要>"
git push origin main
git tag -a v<x.y.z> -m "<x.y.z>: <一句话摘要>"
git push origin v<x.y.z>
```

- 上面的 `git push` 走 SSH remote（`git@github.com:lovy2004/dsh-molbio-tools.git`，经 `~/.ssh/config` 的 443 端口）；若提示连接失败，先按第 1 步检查 `gh auth status` 与 `ssh -T git@github.com`，不要把 remote 改回 HTTPS。

- tag 使用根包新版本，带 `v` 前缀，必须与 `package.json` 版本一致；
- **推送 `v*` tag 会触发 `.github/workflows/release.yml`，自动发布
  `dsh-molbio-tools` 与 `dsh-molbio-panel` 两个 npm 包**——这是用户已确认的提交工作流范围；
- 推送后核查远程状态与 Actions 运行结果（如 `gh run list`），记录 run 链接/结果；
- 如果 tag 推送失败或 CI 失败：不要 force push/删 tag 重推来掩盖；按
  [workflow.md](../workflow.md) §4 的幂等/回滚说明处理，并把实际状态如实报告。

## 完成标准

- [ ] 版本号按规则更新（`--kind`/`--target` 正确；主版本未动，除非用户明确声明）；
- [ ] `CHANGELOG.md` 有新版本段落且 Release 可读（`### 新增工具` / `### 修复`）；
- [ ] `npm run check`、`npm test`、`node build/release-preflight.mjs --tag v<x.y.z>` 通过；
- [ ] 生成物与源码同提交，diff 已人工审阅；
- [ ] `git push origin main` 与 `git push origin v<x.y.z>` 成功，并已核查/报告 CD 结果。
