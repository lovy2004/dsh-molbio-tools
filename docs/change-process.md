# 变更流程（Change Process）

这是**一次变更从发现到提交**的端到端规范。它回答"我现在该做什么、按什么顺序、
什么算做完"；不重复 [rules.md](rules.md) 的硬规则，也不重复 [workflow.md](workflow.md)
的机制说明——那两份是字典，这一份是操作手册。

> **一句话原则：一个提交 = 一个意图。** 能独立回滚、能独立解释、能独立测。
> 混在一起的东西，出问题时你会先花时间拆它。

> 日常操作按 [workflows/README.md](workflows/README.md) 划分为**更新 / 修复 / 适配 / 提交**四套工作流（agent 入口见 [AGENTS.md](../AGENTS.md)）；本文保留为通用的变更分类、步骤与门禁字典。

当前规模：**75 个工具**、**77 道 benchmark 题**（`npm run check` 会验证这两个数字与代码一致）。

---

## 0. 先决条件（一次配好）

| 项 | 要求 | 怎么确认 |
| --- | --- | --- |
| Node | `engines.node` 声明 `>=24` | `node --version` |
| DSH 基线 | 与 preset 头部 `# Baseline:` 一致（当前 0.4.1-alpha.2） | `npm run check` 的「DSH 基线」一行 |
| 自动打开图片 | 所有命令带 `MOLBIO_AUTO_VIEW=0` | 否则会真的弹窗（rules.md §8） |
| 终端 | 用普通 shell 跑；沙箱会拒绝子进程（EPERM） | 失败信息里出现 `EPERM` 就是它 |

基线不一致时，`preset-health` / `contract` / `drift-probe` 会红，**那不是你的改动造成的**。
先把它修好（升本机 DSH），否则你会在噪声里 debug。

---

## 1. 先分类：这次改动属于哪一种

分类决定**最小证据**和**要不要动 benchmark**（rules.md §6）：

| 类别 | 典型改动 | 必须先有的东西 | benchmark | 版本影响 |
| --- | --- | --- | --- | --- |
| **修 bug** | 错误数值、崩溃、静默失败 | 一个**能失败的断言**（改前红、改后绿） | 输出变了才加/改题；模型评测按需 | patch |
| **新工具/新参数** | 新 `molbio_*`、新可选参数 | 工具级用例 + 至少一道题覆盖新工具 | **必须**加题（coverage 守卫会拦）+ 跑一次模型评测 | minor |
| **行为收紧** | 参数改名/删除、校验变严、默认值变 | CHANGELOG 标 **Breaking** + 描述同步 | 受影响题目的期望值 + 跑受影响题 | minor（pre-1.0） |
| **只改文档/注释** | 计数、链接、说明 | `npm run check` 绿 | 不用 | 无 |
| **DSH 适配** | preset 行、上游 API 变化 | `node test/preset-health.mjs` + `contract` 在**真实安装**上跑过 | 通常不用 | patch/minor |
| **发布** | 版本号 + CHANGELOG + tag | 下面第 5 节 | `bench:offline` 绿 | — |

判不准时按更严格的一档走。"看起来只是文档"的改动如果改了模型可见文本（工具 `description`、
提示段、schema 描述），就要按"行为收紧"对待：`test/prompt.mjs` 管这些。

---

## 2. 五步走

### 第 0 步：开分支

```bash
git switch -c fix/pcr-circular     # 或 feat/… / docs/…
```

一个分支一个意图。main 始终保持可发布状态（CI 只对 main 与 PR 跑）。

### 第 1 步：复现（先写会红的断言）

**没有失败过的用例不算证据。** 修 bug 时先加一条当前会失败的断言，再动实现：

- 单元级 → `test/smoke.mjs`（工具行为）、`test/charts.mjs`、`test/svgpng.mjs` 等；
- 契约级 → `test/contract.mjs`（上游 API/产物）、`test/preset-health.mjs`（组合）；
- 文档级 → 不用写用例，`npm run check` 的计数/题数守卫会替你红。

手工探针（一次性的 `node -e` 或临时脚本）可以帮你确认现象，但**它不能进仓库**，
也不能代替用例——别人复现不了的东西等于没修。

### 第 2 步：改实现，只改该改的

- 一个 bug 修一处；顺手重构会让人无法判断哪一行是修复。
- 改工具行为时同步三样：`description`（模型读的）、提示段（跨工具纪律）、benchmark 期望。
- 改客户端半（`build/`、面板模块）后必须重建产物：`node build/client-bundle.mjs`。
- 改 preset 行清单后必须重生成：`node build/preset-patch.mjs`。

### 第 3 步：跑快检

```bash
npm run check            # 秒级：计数/题名/产物/版本/隐形改动/基线/守卫自检
npm run check:suites     # 再加 prompt + offline benchmark + smoke
```

`check` 报错时**照提示修**，不要绕过：

| 提示 | 修法 |
| --- | --- |
| `xx.md ... (expected N)` | 文档里的数字过时了，同步到实际计数 |
| `artifact STALE → node build/...` | 重跑生成器，把产物一起提交 |
| `CHANGELOG has no section` | 改了版本号就补该版本段落 |
| `differ from the index but git status calls them clean` | `touch` 该文件后 `git add -A`（见第 6 节） |

### 第 4 步：跑相关套件（不是每次都要全量）

| 改了什么 | 至少跑 |
| --- | --- |
| 任何 `.mjs` 计算模块 | `node --run test:smoke` |
| 画图 / SVG / 图表 | `test:svgpng`、`test:svgio`、`test:charts` |
| 客户端半、面板、调用卡 | `test:client`、`test:panel-render`、`test:map-card`、`test:client-mount` |
| preset / 清单 / 组合 | `test:preset`、`test:drift-probe`、`test:contract` |
| 提示段 / 工具描述 | `test:prompt` |
| benchmark 任务或判分 | `bench:offline` + `test:benchmark-score` |

发版前或"说不清影响面"时跑全量：`npm test`（在基线 DSH 上）。

### 第 5 步：提交（见第 4 节）

```bash
git add -A
git diff --cached --stat          # 核对该进去的都在、不该进去的都不在
git diff --cached                 # 至少读一遍自己的 diff
git commit -m "fix(pcr): ..."
```

---

## 3. 门禁矩阵

| 命令 | 耗时 | 回答什么 | 什么时候跑 |
| --- | --- | --- | --- |
| `npm run check` | 秒级 | 计数/题名/产物/版本/隐形改动/基线漂移 | **每次提交前** |
| `npm run check:suites` | 十几秒 | 上面 + prompt/offline bench/smoke | 影响面不确定时 |
| `npm test` | 几分钟 | 全部套件 + 契约 + 组合 + 发布守卫 | 发版前 / CI 同款 |
| `npm run check:strict` | 秒级 | 同 check，但基线不一致也算失败 | CI |
| `npm run bench` / `bench:changed` | 花钱 | 模型找不找得到、用不用对工具 | **只在新增/优化工具时**；不进 `npm test`、不进 CI |

CI（`.github/workflows/test.yml`）先跑 `check --strict` 再跑 `npm test`，并且 pin 了基线 DSH；
所以"本地绿、CI 红"最常见的原因是**本地 DSH 不是基线**，先看 `check` 那行。

### 真实模型评测：唯一允许花 token 的地方

常规门禁与 CI **永不调用模型**（`npm test` 里只有 `bench --offline` 与冻结响应回放）。
真实模型评测只在下面两种情况下跑，而且先跑免费的 `--list --changed` 看它认为要不要跑：

| 这次改了什么 | 跑不跑 | 命令 |
| --- | --- | --- |
| 新增一个工具 / 一道 benchmark 题 | **跑**（新题必须真的测过） | `node benchmark/run.mjs --list --changed` → `--model --changed` |
| 优化或改动已有工具的参数、默认值、输出、描述 | **跑**受影响题 | `--model --changed`，或 `--model --tools <名字>` |
| 只改文档、测试、客户端半、CI | 不跑 | 0 |
| 发版，且本版没改工具行为 | 不跑 | `bench:offline` |
| 发版，且本版改过工具行为 | 跑相关题（不必全量） | `bench:changed`；全量覆盖是例外 |

```bash
node benchmark/run.mjs --list --changed      # 0 成本：先看它认为哪几题受影响
node benchmark/run.mjs --model --changed     # 只跑那几题
node benchmark/run.mjs --replay --changed    # 改了断言时：用冻结响应免费复算，不调模型
```

`--offline` 任何时候都该绿（它在 `npm test` 里），它是模型评测有意义的前提。
`build/check.mjs` 会检查 `package.json` 里**没有任何 `test*` 脚本调用 `--model`**。

---

## 4. 提交规范

格式（一行标题 + 可选正文）：

```text
type(scope): 一句话说做了什么

为什么：问题/需求是什么（不复述改动）。
证据：哪条用例/命令能证明它（改前红、改后绿）。
影响：行为变化、breaking、需要重建的产物、benchmark 是否受影响。
```

`type` 只用这几个：

| type | 用在 |
| --- | --- |
| `fix` | 错误行为、崩溃、静默失败 |
| `feat` | 新工具、新参数、新能力 |
| `perf` | 只改性能、不改输出 |
| `docs` | 文档、注释、计数对齐 |
| `test` | 只加/改测试 |
| `build` | 打包器、生成器、依赖（零依赖：极少） |
| `chore` | 仓库卫生、忽略规则、脚本 |
| `release` | 版本号 + CHANGELOG（见第 5 节） |

`scope` 用模块名或区域：`pcr`、`genbank`、`index`、`client`、`preset`、`docs`、`bench`。

好例子：

```text
fix(pcr): 环状模板不再把同一结合位点报两次

为什么：findBindingSites 在 circular 时扫到 start=length，与 start=0 是同一个位点，
产物因此重复，verdict 变成 multiple_bands。
证据：test/smoke.mjs 新增 6b 断言（改前 2 个位点，改后 1 个）。
影响：环状 PCR 的产物数可能变少（正确的少）；benchmark pcr-simulation 已复核。
```

**一次提交只做一件事**。以下每种都应该拆开：

- 修 bug + 顺手改文档计数（除非计数就是这次 bug 的后果）；
- 新工具 + 重构旧工具；
- 重建产物 + 与产物无关的源码改动（产物重建必须和触发它的源码同提交，rules.md §4）。

**不要**在提交信息里写"详见对话"——三个月后没人能找到那段对话。

---

## 5. 版本、CHANGELOG 与发布

### 何时 bump

| 改动 | 版本 | 例子 |
| --- | --- | --- |
| 修错误输出/崩溃 | patch | 0.28.1 → 0.28.2 |
| 新工具、新可选参数 | minor | 0.28 → 0.29 |
| 删除/改名参数，校验变严（旧调用会失败） | minor + **Breaking** | 0.29 |
| 只改文档/测试/注释 | 不 bump | — |

`packages/molbio-panel` 是**独立版本线**，面板产物变了才 bump 它；两条线在同一个 tag 下发布，
但各自有自己的一节 CHANGELOG 记录（见 workflow.md §4）。

### CHANGELOG

`package.json` 的版本必须能在 `CHANGELOG.md` 里找到 `## [x.y.z]` 段落，否则 `check` 与
`test/release.mjs` 都会红。段落记**整次变更**；GitHub Release 只取其中两节。

#### GitHub Release 正文：只有新增工具与修复

发布页回答的是"升级后我得到什么"，所以只发布两类内容：

```markdown
### 新增工具
- `molbio_xxx`：一句话说明它做什么。

### 修复
- `molbio_zzz`：一句话说明修好了什么。
```

- 只有 **`### 新增工具`** 与 **`### 修复`** 这两个标题下的**顶层 `- ` 项目符号**会进 Release；
  其他标题（细节、benchmark、文档、实测数据）只留在 CHANGELOG；
- 每条**一行**、面向用户，说"得到什么 / 修好了什么"；续行与子项目符号只留在 CHANGELOG；
- 没有某一类就**省略该标题**；两节都没有 → `build/check.mjs` 与 `release-notes.mjs` 直接拒绝，
  不会发一个空 Release；
- Release 正文**不含** npm 安装块、版本表、CHANGELOG 链接——版本页已显示版本，安装方式在 README。

`build/check.mjs` 每次运行都会校验当前版本的 Release 正文；`test/release.mjs` 用变异段落驱动
同一套解析（rules.md §9）。**历史版本不回溯**：已经在 GitHub 上发布的 Release 保持原样，
新格式从下一个版本开始生效。

### 发布（细节见 workflow.md §4）

```bash
npm test                 # 全绿
npm run check:strict     # 基线必须一致
node --run bench:offline # 期望值与真实输出一致
git tag vX.Y.Z && git push origin main --tags   # tag 触发 CD
```

CD 会用 OIDC 发布两个 npm 条目并建 GitHub Release；**首次发布必须手动做一次**（包必须先在 npm 上存在）。

---

## 6. 更新 DSH 基线（适配新版 harness）

这是本仓库唯一的"依赖更新"：上游是 DSH，本包零依赖。基线版本只有一个权威来源——
`preset/molbio-lab/agent.cordis.yml` 头部的 `# Baseline: ... dsh <version>` 一行，
`npm run check` 从那里读它并与本机安装比对。适配一版的完整顺序：

1. **先在真实安装上测，再改代码。** 装好目标版本，跑
   `node test/preset-health.mjs`、`node test/contract.mjs`、`node test/drift-probe.mjs`。
   红的地方就是上游动了什么（这是 workflow.md「升级后过一遍」的入口）。
2. **吸收上游 `standard` 行清单的差异，逐字。** 只改 `preset/molbio-lab/agent.cordis.yml`
   的 rows，并把头部说明改成新基线；然后 `node build/preset-patch.mjs` 重生成 `cordis.patch.yml`。
3. **更新兼容性声明。** 两份 `package.json` 的 `dsh.compatibility.dshReleases` 与
   `engines.dsh`、以及 [store-evidence.md](store-evidence.md) 的声明块——只在**真的在这版上跑过**时
   写 `compatible`，否则 `unknown`。
4. **同步 pin 与文档。** `.github/workflows/test.yml` 与 `release.yml` 的
   `@deepseek-ai/dsh@<version>`、roadmap 的基线句、preset 头部。
5. **重跑门禁。** `npm run check:strict`（此时基线必须一致）、`npm test`、`bench:offline`。
6. **记账。** CHANGELOG 一节 + `docs/history.md` 一行；工具数不变也要写"适配"。

> 旧版本是否还算 compatible，判据是**当前 preset 的每一行在该版本能否解析**，不是"当时跑过"。
> 这条规则来自 0.28.1 审计：`tool-office` 在 0.2.2-rc.1 不存在，声明却写 compatible。

---

## 7. 已知坑（都踩过）

1. **git 看不见同尺寸改动。** 有些编辑器/工具保留 mtime；若内容长度不变，git 的 stat 缓存会认为
   "没变"，`git status` 干净，提交就漏了。`npm run check` 会逐文件比对内容哈希并点名。
   修法：`touch <文件>` 后再 `git add -A`，并始终用 `git diff --cached --stat` 复核。
2. **直接 `node test/release.mjs` 可能失败。** 它要 spawn `npm --version`；在受限环境里拿不到时
   会退回读 `npm_config_user_agent`，而那个变量只有 npm 派生进程才有。用 `npm run test:release`。
3. **沙箱会拒绝子进程（EPERM）。** 需要 spawn 的检查（`--suites`、`test/release`）请在普通终端跑；
   `check` 的默认模式不需要子进程。
4. **基线不一致的红不是你的红。** 先看 `npm run check` 的「DSH 基线」行；不一致就先升级本机 DSH。
5. **文档数字会漂。** 工具数 9 处、题数 3 处由 `check` 守着；改数就一次改完，别等 CI 提醒。
6. **产物不是手写的。** `lib/client.js`、`packages/molbio-panel/lib/client.js`、`cordis.patch.yml`
   都由生成器写；手改会在下一次重建时被覆盖，`contract` 与 `check` 会先报 STALE。

---

## 8. 提交前清单（与 PR 模板同源）

- [ ] 一个提交只做一件事；标题符合 `type(scope): ...`
- [ ] 修 bug / 新能力有**改前会红**的断言
- [ ] `npm run check` 通过（基线的 WARN 已理解）
- [ ] 相关套件通过；影响面不确定时 `npm test`
- [ ] 改了工具行为 → 同步 `description`、提示段、benchmark 期望，并跑 `bench:offline`；
      新增/优化工具时按需跑真实模型评测（`--changed`），并在 PR 里写明结果
- [ ] 改了客户端/preset 源 → 重建产物并与源码同提交
- [ ] 版本号与 `CHANGELOG` 一致（或本次不需要 bump）；bump 时段落含 `### 新增工具` / `### 修复`
      的顶层 bullet（GitHub Release 只取这两节）
- [ ] `git add -A` + `git diff --cached --stat` 核对过（防 stat 缓存漏文件）
