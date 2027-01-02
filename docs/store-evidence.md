# DSH STORE 上架证据（一次性 Profile：安装 / 启动 / 卸载）

本文件记录提交给 DSH STORE 的**兼容声明**及其证据。证据固定在提交本次声明的 commit 上；
下面的命令给出可重跑的流程（示例版本号与路径按当前树调整）；所有状态都写进临时 `DSH_HOME`，
不触碰真实的 `~/.dsh`。

## 1. 声明了什么

根包 [`package.json`](../package.json) 与面板包
[`packages/molbio-panel/package.json`](../packages/molbio-panel/package.json) 各声明一份：

```jsonc
"engines": {
  "node": ">=24",
  "dsh": ">=0.4.1-alpha.2 <0.5.0-0"
},
"dsh": {
  "compatibility": {
    "dshReleases": {
      "0.2.1-rc.1": "unknown",
      "0.2.1-rc.2": "unknown",
      "0.2.1-rc.3": "unknown",
      "0.2.1-rc.4": "unknown",
      "0.2.1-rc.5": "unknown",
      "0.2.2-rc.1": "unknown",
      "0.2.2-rc.2": "unknown",
      "0.2.2-rc.3": "unknown",
      "0.2.2-rc.4": "unknown",
      "0.2.2-rc.5": "unknown",
      "0.2.3-alpha.2": "unknown",
      "0.3.0-rc.1": "unknown",
      "0.3.0-rc.2": "unknown",
      "0.3.0-rc.3": "unknown",
      "0.3.0-rc.4": "unknown",
      "0.3.0-rc.5": "unknown",
      "0.4.0-rc.1": "unknown",
      "0.4.1-alpha.1": "unknown",
      "0.4.1-alpha.2": "compatible"
    }
  }
}
```

`dsh` 引擎范围的上界写成 `<0.5.0-0` 而不是 `<0.5.0`，是因为 DSH 用
`semver.satisfies(..., { includePrerelease: true })` 判断（见
`@deepseek-ai/dsh-app-boot` 的 `unmetRequirements`）：带 prerelease 选项时 `<0.5.0`
会放行 `0.5.0-alpha.1`，而 `-0` 不会。

### 为什么只有 0.4.1-alpha.2 是 compatible，0.4.1-alpha.1 及更早为 unknown

> **适配 0.4.1-alpha.2 复核（2027-01-02）。** 本次使用全局 npm 安装的
> `@deepseek-ai/dsh` **0.4.1-alpha.2**（`dsh --version` 确认；本机 Node v26.12.1，上游 engines
> 为 `^24.22.3 || >=26.13.1`）。上游 `standard.patch.yml` 仍为 **7038 B / sha256
> `f5e0924098716d3734353116584e615d0f2669012c90173c6b3edf025a19cc97`**，与 0.4.1-alpha.1
> **逐字节一致**（32 行），preset 行清单零改动；alpha.2 的上游变更只有 `fiber.inject` 变为只读访问器
> （须用 `fiber.setInject()` 代替原地赋值），本包没有原地修改 `fiber.inject`。
> `engines.dsh` 下界抬到 `0.4.1-alpha.2`，两份清单把 `0.4.1-alpha.1` 下调为 `unknown`、
> 新增 `0.4.1-alpha.2: compatible`。验证：`preset-health`（31 行零漂移且双清单声明通过）、
> `contract` 17、`drift-probe` 18 个突变、`benchmark-profile`、`build/check.mjs --strict`、
> `smoke`（75 工具）、`test/release.mjs` 13/13 与全量 `npm test`（77 题离线 benchmark）在
> 0.4.1-alpha.2 上全部通过；未重跑一次性 Profile 的安装 / 启动 / 卸载流程，也未做浏览器 UI 点击验收。

> **1.2.0 复核（2026-12-30）。** 本次验收到当前桌面版 DSH **0.4.1-alpha.1**
> （`@deepseek-ai/dsh` 0.4.1-alpha.1，Electron 44.11.5 / Node 24.22.3）。
> `standard.patch.yml` 为 **7038 B / sha256 `f5e0924098716d3734353116584e615d0f2669012c90173c6b3edf025a19cc97`**；
> 上游相对 0.4.0-rc.1 新增 `tool-cua` 行（`exposedTool: cua_run_code`），内置预设顺序改为
> `ptc=1` / `chat=2` / `standard=3`（`availability: legacy`）/ `minimal=4`（`availability: hidden`），
> 移除内置 `cordis`。客户端半的浏览器 `workspaceFiles.readBytes` 结果改为 `Blob`；`writeText` /
> `writeBytes` 第三个参数改为必填的 FsWriteOptions（本包统一传 `{ createMode: 0o644 }`）。
> 因此当前清单需要 0.4.1-alpha.1：`engines.dsh` 下界抬到 `0.4.1-alpha.1`，两份清单把
> `0.4.0-rc.1` 下调为 `unknown`、新增 `0.4.1-alpha.1: compatible`。`preset-health`（31 行零漂移）、
> `contract` 17、`drift-probe` 18 个突变、`build/check.mjs --strict` 与 `smoke`（73 工具）均已在桌面 asar 上通过。

> **1.1.0 复核（2026-12-27）。** 本次验收到当前桌面版 DSH **0.4.0-rc.1**
> （`@deepseek-ai/dsh` 0.4.0-rc.1，Electron 44.11.5 / Node 24.22.3）。
> `standard.patch.yml` 为 **6878 B / sha256 `9319099C4137596BEE93CE923F8B87CCB5144D99EBDD8C72748CD8B70C834358`**；
> 上游相对 0.3.0-rc.4 新增 `progress-updates` 行，移除 `delegation` 组、`workflow-ptc` 与
> `tool-workflow`。客户端半改用 0.4 的 `WorkspaceLocation { path, hostId? }`（绝对路径）和
> `remote:workspaceFiles` 服务键，并跟随 `useProjection` / `useSession` hooks。
> 0.3.x 没有 `progress-updates` 包，也没有新的 `workspaceFiles` / hooks 契约，因此当前清单与
> 客户端都不能在该系列成立：`engines.dsh` 下界抬到 `0.4.0-rc.1`，两份清单把 0.3.x 的
> `compatible` 全部下调为 `unknown`。`preset-health`（30 行）、`contract` 17、`drift-probe`
> 18 个突变与 `build/check.mjs --strict` 均已在桌面 asar 上通过。

> **1.0.0 复核（2026-12-22）。** 本次验收到当前桌面版 DSH **0.3.0-rc.4**（`@deepseek-ai/dsh-desktop-runtime` 与
> `@deepseek-ai/dsh` 都是 0.3.0-rc.4，Electron 44.11.5 / Node 24.22.3）。rc.4 的 `standard.patch.yml`
> 与 rc.1/rc.2 **逐字节一致**（7247 B，sha256 `c218F397BD59DC25064388C06E0940D21D6BF303BB8E2575C23EDA283FBB6A2A`），
> 31 行 preset 全部可加载；`contract` 17、`smoke` 73 工具、`client-mount`（web 与 desktop）、
> `benchmark-profile`、`map-card` 通过。两份清单新增 `"0.3.0-rc.4": "compatible"`；rc.3 未装机验证，
> 保持 unknown。`engines.dsh` 不变，范围覆盖 rc.1 至 rc.4。

> **0.28.4 复核（2026-12-14）。** 本次把验收基线从 0.3.0-rc.1 推到 **0.3.0-rc.2**。rc.2 的
> `standard.patch.yml` 与 rc.1 **逐字节一致**（7247 B，sha256 `c218F397…`），当前 preset 行清单在 rc.2 上
> 全部可解析，因此两份清单新增 `"0.3.0-rc.2": "compatible"`；`engines.dsh` 仍为
> `>=0.3.0-rc.1 <0.4.0-0`，同时覆盖 rc.1 与 rc.2。rc.1 保持 compatible（同一份行清单在 rc.1 上同样成立），
> 更早版本仍按 0.28.3 的判据保持 unknown。本次适配无工具行为与 preset 行变化。

> **0.28.3 复核（2026-12-13）。** 这里声明的是**当前这份 preset 行清单**能不能挂载，不是"某个旧包版本曾经
> 在某个 DSH 上跑过"。一个版本只在**每个 `name` 都能被 Node 解析**时才算 compatible，否则 `molbio-lab`
> 会以 `MODULE_NOT_FOUND` 挂不上。0.28.3 起本包的 preset 带 `tool-document` 行（上游在 0.2.3-alpha.3
> 把 `tool-office` 改名为 `tool-document`，旧包 `@deepseek-ai/dsh-tool-office` 在 0.3.0-rc.1 里已不存在），
> 因此**当前**清单在任何 0.2.3-alpha.2 及更早的安装上都无法成立；`engines.dsh` 的下界随之抬到
> `0.3.0-rc.1`，`dshReleases` 里所有更早的 `compatible` 一并下调为 `unknown`——与 0.28.1 那次同一条判据、
> 同一个理由。0.2.3-alpha.3 之后的版本虽然可能解析得动这些行，但**没有实测过**，因此不写 compatible。

下表的「记录」列已按 0.28.3 的判据刷新：**0.3.0-rc.1 之前的每一行都由 `compatible` 下调为 `unknown`**
（理由同上）；「依据」列保留当时的实测记录，供查阅历史。

| 版本 | 记录 | 依据 |
| --- | --- | --- |
| 0.2.1-rc.1 | unknown | 早于本包基线（0.20.1 钉 `0.2.0-rc.2`），未在此版本上运行过；同时也不在 `engines.dsh` 范围内 |
| 0.2.1-rc.2 | unknown | 0.21.0 / 0.21.1 的发布基线；本文件第 3 节的一次性 Profile 流程在 rc.2 上跑过；`contract` / `preset-health` / `smoke` 均通过 |
| 0.2.1-rc.3 | unknown | 0.22.0 的发布基线；同一套一次性 Profile 流程在 rc.3 上重跑通过（安装 → 启动 HTTP 200 → 卸载无残留）；`contract` / `preset-health` / `drift-probe` / `benchmark-profile` / `smoke` 在 rc.3 上全绿。上游 `standard` 行清单与 rc.2 **逐字节一致** |
| 0.2.1-rc.4 | unknown | 没有在真实安装上跑过；不能因为"补丁号在 `engines.dsh` 范围内"就写成 compatible |
| 0.2.1-rc.5 | unknown | 0.22.2 的发布基线（CI 曾钉该版本）。在本机 DSH 桌面版 0.2.1-rc.5 上重跑：安装 → 启动 HTTP 200 → `agentPresets/list` 的 `broken` 为空且 molbio-lab 的 `tool-molbio` 为 `fiberPhase: "active"` → 卸载无残留；`contract` 17 / `preset-health` 30 行 / `drift-probe` 16 / `smoke` 60 工具 / `bench:offline` 61 题全绿。上游 `standard` 与 rc.3 **逐字节一致**（6799 B，同一 sha256） |
| 0.2.2-rc.1 | unknown | 0.23.0 的发布基线（CI 钉该版本）。这一版上游删除了 `@deepseek-ai/dsh-tool-subagent-control/list-agents` 导出（`list_agents` 并入主入口），preset 因此删掉该行（30 → 29），`tool-subagent` 改用 `modelSelection`/`modelDiscovery`、`tool-fs` 补 `applyPatch: false`。在**桌面版 `app.asar` 与 npm 全局安装**两份 0.2.2-rc.1 上核对（两者 `standard.patch.yml` **逐字节一致**，6858 B，sha256 `3006CC3780CDDAA7FB0089E5854E6BBEF4409CF1D425930FD835226B95660AFD`）；一次性 tarball Profile：安装 → 启动 HTTP 200（40 311 B，boot 图含 `dsh-molbio-tools/client.js`）→ `agentPresets/list` 的 `broken` 为空、`tool-molbio` 为 `fiberPhase: "active"` → 卸载无残留；`contract` 17 / `preset-health` 29 行 / `drift-probe` 16 项（15 个突变）/ `smoke` 62 工具 / `bench:offline` 63 题全绿；定向真实模型跑分 `intron-qpcr` / `protein-charge` / `dotplot` 3 题 3/3（2026-11-05，541,946 tokens）。**0.25.1 起**：preset 采用 rc.2 新增的 `tool-office` 行，该包在 rc.1 不存在，molbio-lab 会以 `MODULE_NOT_FOUND` 无法挂载（0.25.1 的 `preset-health --dsh <rc.1>` 实测）；rc.1 上的用户应留在 0.25.0 |
| 0.2.2-rc.2 | unknown | 0.25.1 的验收基线（CI 钉该版本）。上游 `standard` 相对 rc.1 只变 3 处：新增 `tool-office` 行、`skill-filesystem` 的 `customSkillDirs`（一个 `!!js` 路径）、`tool-subagent-control` 的 `interrupt: false`；preset 逐字吸收（29 → 30 行），`preset-health` 同时学会校验**未求值**的 `!!js` 配置。桌面版 `app.asar` 与 npm tarball 的 `standard.patch.yml` **逐字节一致**（7286 B，sha256 `E40BB192ED3B835312C2ACD2CCD64D3BC4B85F80A7BC95B132CB18FBEE190B5D`）。运行时流程在 **桌面版 0.2.2-rc.2** 上跑：临时 profile → 启动 HTTP 200（41 393 B，boot 图含 `dsh-molbio-tools/client.js`）→ `agentPresets/list` 列出 molbio-lab、无 `broken` → `pluginInventory/list` 的 `tool-molbio` 为 `fiberPhase: "active"`；`contract` 17（在桌面 rc.2 的压缩产物上通过，同一套断言在 npm rc.1 未压缩产物上同样通过）/ `preset-health` 30 行 / `drift-probe` 16 项（15 个突变）/ `smoke` 64 工具 / `bench:offline` 65 题全绿 |
| 0.2.2-rc.3 | unknown | 0.25.2 的验收基线。桌面版 `app.asar`（`@deepseek-ai/dsh-desktop` / `dsh-desktop-runtime` 均为 0.2.2-rc.3，Electron 44.7.0 / Node 24.21.0）实测：上游 `standard.patch.yml` **与 rc.2 逐字节一致**（7286 B，sha256 `E40BB192…`），因此 preset 零改动；守卫直接对 `resources/app.asar` 运行（`ELECTRON_RUN_AS_NODE=1` + `--dsh app.asar/dsh`）：`contract` 17 / `preset-health` 30 行 / `drift-probe` 18 项（17 个突变）/ `client-mount` / `smoke` 64 工具 / `bench:offline` 65 题全绿。本版新增守卫：`preset-health` 要求已安装 harness 版本在两份清单里声明为 `compatible`。 |
| 0.2.2-rc.4 | unknown | 没有在真实安装上跑过（registry 上有该版本，本机未安装）；不能因为"补丁号在 `engines.dsh` 范围内"就写成 compatible |
| 0.2.2-rc.5 | unknown | 0.25.3 的验收基线。桌面版 `app.asar`（`@deepseek-ai/dsh-desktop-runtime` 为 0.2.2-rc.5，Electron 44.7.0 / Node 24.21.0，338 个 `@deepseek-ai/*` 包全部 rc.5）实测：上游 `standard.patch.yml` **与 rc.3 / rc.2 逐字节一致**（7286 B，sha256 `E40BB192…`），因此 preset 零改动；守卫直接对 `resources/app.asar` 运行：`contract` 17 / `preset-health` 30 行 / `drift-probe` 18 项（17 个突变）/ `client-mount` / `smoke` 64 工具 / `bench:offline` 65 题全绿。宿主的 `evaluatePluginCompatibility()` 对两份清单返回接受。**未重跑**一次性 Profile 的安装 / 启动流程，证据截止到"守卫跑在真实 rc.5 asar 上" |
| 0.2.3-alpha.2 | unknown | 0.27.1 的验收基线，也是 preset 头部与两份清单声明的基线。上游 `standard` 相对 0.2.2-rc.5 只变两处（新增 `tool-cordis` 行、`tool-plugin-manager` 改条件禁用），preset 逐字吸收；`dsh-tool-cordis` / `dsh-tool-office` 两个包在 0.2.2-rc.3 安装上均已存在，所以行可解析。**本机复核未通过**：2026-12-04 用 npm 全局 0.2.2-rc.3 跑 `preset-health` / `contract` 会报行清单与 `selectSessionDirectory` 差异——这是基线版本不符，不是本包缺陷；用 0.2.3-alpha.2 重跑才是这条声明的完整证据。**0.28.3 起下调为 unknown**：当前清单需要 `tool-document`，本版本只有 `tool-office` |
| 0.3.0-rc.1 | unknown | **1.1.0 起下调为 unknown**（当前清单需要 0.4 新增的 `progress-updates`，客户端也依赖 0.4 的 workspaceFiles/hooks 契约）。原依据：0.28.3 的验收基线（当时 preset 头部与两份清单声明的基线）。桌面版 `resources/app.asar`（`@deepseek-ai/dsh-desktop-runtime` 0.3.0-rc.1，Electron 44.11.5 / Node 24.22.3）与 npm `@deepseek-ai/dsh@0.3.0-rc.1` 两份安装的上游 `standard.patch.yml` **逐字节一致**（7247 B，sha256 `C218F397BD59DC25064388C06E0940D21D6BF303BB8E2575C23EDA283FBB6A2A`）。上游相对 0.2.3-alpha.2 只变两行：`tool-office` → `tool-document`、`tool-fs` 去掉 `applyPatch: false`（未设时跟随 `edit`）；preset 逐字吸收，内置预设新增 `chat` 占用 order 2 使 5 与 `cordis` 撞号，本包 order 改 6。守卫**直接对 `resources/app.asar` 运行**（`ELECTRON_RUN_AS_NODE=1` + `--dsh app.asar/dsh`）：`contract` 17、`preset-health`（31 行展开，零漂移）、`drift-probe`（17 个突变全抓到）、`client-mount`、`smoke`（72 工具）、`bench:offline` 全绿。**未重跑**一次性 Profile 的安装 / 启动流程，证据截止到「守卫跑在真实 0.3.0-rc.1 asar 上」 |
| 0.3.0-rc.2 | unknown | **1.1.0 起下调为 unknown**（当前清单需要 0.4 新增的 `progress-updates`，客户端也依赖 0.4 的 workspaceFiles/hooks 契约）。原依据：0.28.4 的验收基线；0.28.4 当时的 preset 头部与两份清单声明 rc.2 为 compatible。桌面版 `resources/app.asar`（`@deepseek-ai/dsh-desktop-runtime` 0.3.0-rc.2，Electron 44.11.5 / Node 24.22.3）实测：上游 `standard.patch.yml` 与 rc.1 **逐字节一致**（7247 B，sha256 `C218F397BD59DC25064388C06E0940D21D6BF303BB8E2575C23EDA283FBB6A2A`），preset 零改动；守卫直接对 asar 运行（`ELECTRON_RUN_AS_NODE=1` + `--dsh app.asar/dsh`）：`build/check.mjs --strict` PASS、`contract` 17、`preset-health`（31 行展开、零漂移）、`drift-probe`（17 个突变全部抓到）、`client-mount`（真实 desktop profile，`dsh-molbio-tools` 经 `./host.mjs` 可达）、`smoke`（72 工具）、`prompt`、`benchmark-profile`、`bench:offline`（0.28.4 时 73 题）全绿；宿主的 `evaluatePluginCompatibility()` 接受两份清单。**未重跑**一次性 Profile 的 npm 安装 / 启动 / 卸载流程，也没有做 UI 点击验收 |
| 0.3.0-rc.3 | unknown | registry 上有该发布，但本机未安装验证；不因在 `engines.dsh` 范围内就写成 compatible |
| 0.3.0-rc.4 | unknown | **1.1.0 起下调为 unknown**（当前清单需要 0.4 新增的 `progress-updates`，客户端也依赖 0.4 的 workspaceFiles/hooks 契约）。原依据：1.0.0 的验收基线。桌面版 `resources/app.asar`（`@deepseek-ai/dsh-desktop-runtime` 与 `@deepseek-ai/dsh` 0.3.0-rc.4，Electron 44.11.5 / Node 24.22.3）的 `standard.patch.yml` 与 rc.1/rc.2 **逐字节一致**（7247 B，sha256 `C218F397BD59DC25064388C06E0940D21D6BF303BB8E2575C23EDA283FBB6A2A`）；守卫直接对 asar 运行：`contract` 17、`preset-health`（31 行可加载）、`drift-probe`、`client-mount`、`smoke` 73 工具、`benchmark-profile`、`map-card` 全绿；`engines.dsh` 接受 rc.4。未重跑一次性 Profile 的安装/启动流程 |
| 0.3.0-rc.5 | unknown | 0.3.0 系列的末版；1.1.0 起当前清单需要 0.4 才有的 `progress-updates`，且客户端改用 0.4 的 WorkspaceLocation/hooks，未在本版上验证 |
| 0.4.0-rc.1 | unknown | **1.2.0 起下调为 unknown**（当前 preset 需要 0.4.1-alpha.1 才有的 `tool-cua` 包，fs 写入改为必填 FsWriteOptions，浏览器二进制结果改为 Blob）。原依据：1.1.0 的验收基线。桌面版 `resources/app.asar` 的 `@deepseek-ai/dsh` 0.4.0-rc.1（Electron 44.11.5 / Node 24.22.3）；`standard.patch.yml` 6878 B / sha256 `9319099c…`（新增 `progress-updates`、移除 workflow/Ralph 组）；`preset-health` 30 行零漂移、`contract` 17、`drift-probe` 18 个突变、`build/check.mjs --strict` 通过；`engines.dsh` 与两份清单均声明 0.4.0-rc.1 compatible。未重跑一次性 Profile 的安装/启动流程 |
| 0.4.1-alpha.1 | unknown | **适配 0.4.1-alpha.2 起下调为 unknown**（本次只在 0.4.1-alpha.2 上复验；其 standard 行清单与 alpha.1 逐字节一致，alpha.1 未重跑）。原依据：1.2.0 的验收基线。桌面版 `resources/app.asar` 的 `@deepseek-ai/dsh` 0.4.1-alpha.1（Electron 44.11.5 / Node 24.22.3）；`standard.patch.yml` 7038 B / sha256 `f5e09240…`（新增 `tool-cua`），内置预设顺序改为 ptc=1 / chat=2 / standard=3（legacy）/ minimal=4（hidden）、移除内置 cordis；`preset-health` 31 行零漂移、`contract` 17、`drift-probe` 18 个突变、`build/check.mjs --strict`、`smoke` 73 工具、`client-mount`、`map-card`、`benchmark-profile` 通过；`engines.dsh` 与两份清单均声明 0.4.1-alpha.1 compatible。未重跑一次性 Profile 的安装/启动流程 |

| 0.4.1-alpha.2 | compatible | 本次适配的验收基线。全局 npm 安装 `@deepseek-ai/dsh` 0.4.1-alpha.2（`dsh --version` 确认；本机 Node v26.12.1，上游 engines `^24.22.3 || >=26.13.1`）；`standard.patch.yml` 7038 B / sha256 `f5e0924098716d3734353116584e615d0f2669012c90173c6b3edf025a19cc97`，与 0.4.1-alpha.1 逐字节一致（32 行），preset 行清单零改动；上游变更仅 Cordis `fiber.inject` 只读（须用 `fiber.setInject()`），本包未原地修改 `fiber.inject`；`preset-health` 31 行零漂移且双清单声明通过、`contract` 17、`drift-probe` 18 个突变、`benchmark-profile`、`build/check.mjs --strict`、`node build/preset-patch.mjs`（33 行 + anchor）与全量 `npm test`（含 smoke 75 工具、release 13/13、benchmark 77 题）全部通过。未重跑一次性 Profile 的安装/启动/卸载流程，也未做浏览器 UI 点击验收 |

## 2. 环境

| 项 | 值 |
| --- | --- |
| DSH | `0.4.1-alpha.2`（全局 npm 安装：`@deepseek-ai/dsh` 0.4.1-alpha.2，`dsh --version` 确认；本机 Node v26.12.1，上游 engines `^24.22.3 || >=26.13.1`；上游 `standard.patch.yml` 7038 B / sha256 `f5e09240…`，与 0.4.1-alpha.1 逐字节一致） |
| Node.js | `v26.12.1`（命令行验证；桌面运行时内嵌 `24.22.3`，Electron 44.11.5） |
| pnpm | `12.15.0`（`dsh plugin` 安装用） |
| 平台 | Windows（win32 x64） |

## 3. 一次性 Profile 的完整流程（含 0.23.0 历史实测）

`DSH_HOME` 指向一个临时目录，profile 从官方 `web` 模板新建。下面是可复用流程；本节示例中的
文件数、工具数与 `order` 是 **0.23.0 / dsh 0.2.2-rc.1** 当时的实测快照，当前版本会随包内容变化。

```bash
export DSH_HOME=<workspace>/.tmp/dsh-store-check
npm pack --pack-destination "$DSH_HOME"          # 得到 dsh-molbio-tools-0.23.0.tgz
dsh --profile molbio-tgz-check --from-default-profile web --dump-config
dsh plugin --profile molbio-tgz-check add "$DSH_HOME/dsh-molbio-tools-0.23.0.tgz"
dsh --profile molbio-tgz-check --dump-config      # 安装后的组合树
dsh --profile molbio-tgz-check --no-open --port 0 # 启动，打印 URL
curl "http://127.0.0.1:<port>/?token=<token>"     # 读回页面
dsh plugin --profile molbio-tgz-check remove dsh-molbio-tools
dsh --profile molbio-tgz-check --dump-config      # 卸载后的组合树
```

安装用 **tarball** 而不是目录，因为 tarball 就是发布物本身：它能同时证明 `files`
白名单带全了运行文件（`host.mjs`、`lib/client.js`、单个 `cordis.patch.yml` 的两个 insert、preset）。

0.23.0 的 tarball 当时是 **117 个文件 / 1 049 323 B**（`npm pack` 实测，解包约 3.4 MB；再改文档会让字节数
小幅浮动，文件数不变），且 `package/packages/**` 为 **0**：根包不再内嵌
`packages/molbio-panel`，一个 tarball 里只有一个插件清单（面板包按自己的地址单独发布）。
面板本身没有因此消失——根包的 `lib/client.js` 就带着它，第 3.2 节的回读可以作证。

下面这次是在 **0.23.0 的 tarball** 上、用 **dsh 0.2.2-rc.1** 的 CLI 重跑的（2026-11-05），
文件数与发布物一致；更早的记录只差版本号与文件数，流程未变。

### 3.1 安装

```
+ dsh-molbio-tools file:D:/.../dsh-molbio-tools-0.23.0.tgz
Packages: +1
Done in 384ms using pnpm v12.15.0
```

安装后的 `--dump-config` 出现 bundle 层，且 `host.mjs` 解析到**已安装包内**：

```
# == dsh-molbio-tools
- id: molbio-client
  name: file:///.../profiles/molbio-tgz-check/node_modules/dsh-molbio-tools/host.mjs
- id: preset-molbio-lab
  config:
    id: molbio-lab
    ...
      - id: tool-molbio
        name: dsh-molbio-tools
```

### 3.2 启动

```
dsh web: http://127.0.0.1:64001/?token=...
```

读回结果：`HTTP 200`、40311 字节；页面里的 `window.__DSH_BOOT__` 图包含
`dsh-molbio-tools/client.js&rev=…`（rev 是内容哈希，随产物变化），即浏览器半被宿主 Loader 发现并进了客户端图——
这是"启动成功"的可观察证据，而不只是进程没退出。（先用 token 换 cookie，再带 cookie 读 `/`，
否则第一跳是 303。）

再用同一 cookie POST `/api/agentPresets/list` 与 `/api/pluginInventory/list`（envelope 见
[rules.md](rules.md) 规则 1）：`broken` 为空（空数组时服务端直接省略该键），`presets` 里
`molbio-lab` 的 `order` 为 5，molbio-lab 的 `tool-molbio` 为 `fiberPhase: "active"`——
preset 里的 62 个工具**真的挂上了**，而不只是组合树正确。

> 0.2.2-rc.1 的这一步顺带证实了 0.23.0 的修复：同一份 preset 在修复前含
> `@deepseek-ai/dsh-tool-subagent-control/list-agents`，该子路径已随 `list_agents` 并入主入口而删除，
> 解析即 `ERR_PACKAGE_PATH_NOT_EXPORTED`，`broken` 会有内容。现在 `preset-health` 用
> `createRequire(...).resolve` 把这种行挡在仓库内。

### 3.3 卸载

```
- dsh-molbio-tools file:D:/.../dsh-molbio-tools-0.23.0.tgz
Done in 123ms using pnpm v12.15.0
```

卸载后四项同时回到初始状态：

| 检查 | 结果 |
| --- | --- |
| `package.json` 的 `dependencies` | 无 `dsh-molbio-tools` |
| `package.json` 的 `dsh.profile.bundles` | 只剩 `@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app` |
| `--dump-config` 中的 `molbio` 引用 | **0** |
| `node_modules` 与 lockfile | 无残留；lockfile importer 为空 |

## 4. 补充：从本地目录安装

`dsh plugin --profile <p> add <仓库路径>` 同样走通安装 / 启动 / 卸载。唯一差异：卸载后
pnpm 的 hoisted linker 会在 `node_modules/` 留下一个指向仓库目录的孤儿 junction
（已不在 lockfile、dependencies、bundles 中，`--dump-config` 也不引用它）。这是 pnpm 对
目录 link 的清理行为，不是插件状态残留；用 tarball 安装时该残留不出现。

## 5. 仓库内验证（当前：1.5.0 / DSH 0.4.1-alpha.2）

```text
node test/contract.mjs       → 17 checks passed（host 契约、client 产物、tarball 覆盖、声明回退的突变自检）
node test/preset-health.mjs  → all 31 rows load on dsh 0.4.1-alpha.2, both manifests declare it compatible
node test/smoke.mjs          → registered 75 tools, all smoke tests passed
node test/drift-probe.mjs    → 18 个突变全部被抓到（含"清单未声明该版本"与"降级为 unknown"）
node benchmark/run.mjs --offline → 77 tasks checked against the shipped tools
npm run test:release         → 13 checks passed（含 npm 版本探测）
```

`build/check.mjs --strict` 在全局 npm DSH 0.4.1-alpha.2 上 PASS；`lib/client.js` 与面板产物与源码一致。
`client`、`panel-render`、`client-mount`、`map-card`、`prompt`、`toolboxes`、`prefetch` / `prefetch-tools`、
`svgpng`（23）、`svgio`（16）、`charts`（26/26）、`structure`、`benchmark-profile`（18 行 / 75 工具）、
`benchmark-score` / `coverage` / `changed` / `jobs` 与离线 benchmark（77 题）也全部通过。
**适配基线已推进到 DSH 0.4.1-alpha.2（仅改兼容声明、preset 头部与 CI pin；preset 行清单与上游 standard 仍逐字节一致），没有重跑一次性 Profile 的安装 / 启动 / 卸载流程，也没有做浏览器 UI 点击验收**；
最近一次完整实测仍是第 3 节的 0.23.0 记录（各版本具体验证范围见 [CHANGELOG.md](../CHANGELOG.md)）。

`test/release.mjs` 在完整权限的本地会话里用 `npm run test:release` 运行，13 项全部通过（包括末尾的 npm 版本探测）。
在受限沙箱里直接用 Electron-as-Node 跑该文件，探测会拿到 `EPERM`（Node 以管道捕获子进程输出被拒绝），
属环境限制，不是插件问题。

## 6. 上架路径

这是包含两个 DSH 插件的 monorepo，两个包分别提交明确的 tree 地址：

```
https://github.com/lovy2004/dsh-molbio-tools/tree/main
https://github.com/lovy2004/dsh-molbio-tools/tree/main/packages/molbio-panel
```

两者各自带有本文件第 1 节的 `engines` 与 `dsh.compatibility.dshReleases` 声明。
