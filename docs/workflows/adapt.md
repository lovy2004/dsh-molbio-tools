# 适配工作流（Adapt）

**用途**：DSH 版本更新后，使用**全局安装的 DSH**（若不是最新版本则先更新至最新）对插件项目做
适配性测试；发现适配性问题后按规则修复。

**版本影响**：适配修复按纯修复处理——主版本号不动，**只增加修订号**（`1.4.0 -> 1.4.1`）。
若适配过程中同时包含明确的新功能，在提交前单独归类并按功能更新处理，不混入本次适配。

## 适用时机

- 用户说"适配工作流"、"DSH 升级了"、"检查新版本兼容性"；
- 上游发布新的 DSH 正式版/预发布版，需要更新本项目的基线、preset 行清单或客户端契约；
- 本地 `npm run check` 报告 "DSH 基线" 警告，或 contract/preset-health 因上游变化失败。

## 步骤

### 1. 确认并更新全局 DSH（必须）

本工作流固定使用**全局安装的 `dsh`**，不使用桌面应用内嵌的 `app.asar` 或 profile 里缓存的旧包冒充：

1. 查看当前全局 DSH 命令与版本（记录 before）：
   ```bash
   which dsh          # Windows: where dsh / Get-Command dsh
   dsh --version
   npm root -g
   ```
2. 查询最新版本：
   ```bash
   npm view @deepseek-ai/dsh version        # latest 标签
   npm view @deepseek-ai/dsh dist-tags --json
   ```
3. 若全局版本不是最新（包括预发布版策略需按用户指定版本），先更新再继续：
   ```bash
   npm install -g @deepseek-ai/dsh@latest
   dsh --version
   ```
   - 更新失败（权限/网络/需要真 TTY）时如实报告阻塞，不要静默回退到旧版本继续"适配"；
   - 若用户指定了目标版本，则安装该版本，并在结果中写明目标版本与 latest 的关系；
   - 记录更新前 → 更新后版本，供 CHANGELOG 与提交信息使用。
4. 确认 Node 版本满足 `engines.node`（`>=24`）。

### 2. 对比上游组合与 API

- 定位全局安装的 harness 根目录：`<npm global prefix>/node_modules/@deepseek-ai/dsh`
  （与 `benchmark/harness.mjs` 的 `findHarnessRoot` 一致）；测试默认会解析到它，
  也可显式设置 `DSH_HARNESS_ROOT=<该目录>` 或给测试传 `--dsh <该目录>`。
- 对比上游 shipped preset：
  `<harness>/node_modules/@deepseek-ai/dsh-web-app/presets/standard.patch.yml`
  与 `preset/molbio-lab/agent.cordis.yml`；
  按 [workflow.md](../workflow.md) §4 "DSH 升级后" **逐行吸收上游改动**，只保留 `tool-molbio`
  这一处有意差异，不手写"看起来等价"的行；
- 检查上游对以下契约的改动并修复插件：工具注册表/`ctx.systemPrompt`、preset 行名与 Config
  schema、客户端模块扫描与 `dsh.client`、右侧栏 slot/hooks/`workspaceFiles` 服务、
  图片交接（`attach_image`/`png_path`）、`tool-cua`、Record/fs 写入选项等；
- 更新所有基线与兼容声明：`preset/molbio-lab/agent.cordis.yml` 头部 `# Baseline:`、
  两份 `package.json` 的 `engines.dsh` 与 `dsh.compatibility.dshReleases`、CI
  `.github/workflows/test.yml` 与 `release.yml` 的 pin、`docs/store-evidence.md` 及
  相关基线说明（maintainer/roadmap 等）。

### 3. 重生成与适配测试（针对全局 DSH）

改完 preset 行清单或客户端源码后：

```bash
node build/preset-patch.mjs          # 重生成 cordis.patch.yml
node build/client-bundle.mjs         # 若改了浏览器半源码，重建两个产物
node build/check.mjs --strict        # 基线必须匹配，不能只看 WARN
node test/preset-health.mjs          # 组合与上游 standard 逐行对比，必须 OK
node test/drift-probe.mjs            # 确认守卫仍能抓漂移
node test/contract.mjs               # 宿主/客户端契约，注意打印的 harness 路径与版本
node test/benchmark-profile.mjs      # headless benchmark profile 派生是否同步
node benchmark/profile.mjs --check   # 必要时运行 node benchmark/profile.mjs 重建
npm test                             # 全量套件（发布前必须）
```

- 先看 `contract.mjs` / `preset-health.mjs` 输出中的 harness 路径和版本，确认用的是**刚更新的
  全局 DSH**；如果解析到了别处，用 `DSH_HARNESS_ROOT` 或 `--dsh` 显式指向它后重跑；
- 其余套件按 [change-process.md](../change-process.md) 第 6 节的 DSH 升级清单执行；
- 失败信息里若出现 `EPERM` 或沙箱限制，按环境问题处理，不要修改测试绕过。

### 4. 修复适配问题

- 每个适配问题同样先有可复现的失败证据（契约/组合/客户端测试或真实 profile 验证）；
- 严格按 [rules.md](../rules.md) 修，不改上游契约断言来"让它变绿"；
- 客户端产物、preset patch 用生成器重建，不手改；
- 在 `CHANGELOG.md` 新版本段落的 `### 修复`（或 `### 内部`）记录适配内容，
  并写明旧 DSH → 新 DSH 版本；
- 若遇到无法在本仓库修复的上游问题：记录具体包/版本/报错与最小复现，报告并暂停，
  不伪造通过，也不把版本号改成"未验证"以外的假声明。

### 5. 收尾

- 输出：全局 DSH before → after（确认 == latest 或用户指定版本）、harness 路径、
  跑了哪些测试及结果、修复了哪些适配问题、仍然存在的限制；
- 若用户要求提交，转入 [提交工作流](submit.md)，按 `--kind adapt` 只加修订号；
  否则不要自行 push 或打 tag。

## 完成标准

- [ ] 全局 `dsh --version` 已是最新（或用户指定版本），并记录 before/after；
- [ ] 上游 preset 行清单已逐行吸收，`cordis.patch.yml` 已重建，`preset-health` 输出 `OK`；
- [ ] `node build/check.mjs --strict` 通过（基线一致）；
- [ ] `npm test` 在全局 DSH 上全绿（或明确记录仅剩无法修复的上游阻塞）；
- [ ] CHANGELOG 与基线/兼容声明已同步；
- [ ] 若执行了提交：按纯修复只加修订号，远程已推送并核查 CD。
