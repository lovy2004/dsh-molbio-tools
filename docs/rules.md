# 硬规则（Rules）

本文是**不能违反的约束**——写代码、改 preset、发版本时照着做。
操作步骤（跑什么命令、按什么顺序）见 [workflow.md](workflow.md)。

每条规则后面都注明**它是怎么被换来的**：本仓库的规则几乎都是某次事故的账单，
忘掉出处就会有人重新"优化"掉它。

---

## 1. preset 行必须按**包名**引用（0.13.0 起，0.1.7-alpha.1 硬规则）

`preset/molbio-lab/agent.cordis.yml` 末尾那行必须写包名：

```yaml
- id: tool-molbio
  name: 'dsh-molbio-tools'          # ✅ Node 从 profile 的 node_modules 解析
```

**不要**写相对路径（`./plugins/dsh-molbio-tools-v20/index.mjs`）。0.1.6 及更早可以，
0.1.7-alpha.1 **不行**，而且失败方式极其隐蔽：

| 你看到的 | 实际情况 |
|---|---|
| 预设选择器里显示"加载失败" | preset **挂载成功**；只有 `agentPresets/list` 的 `broken` 字段有内容 |
| `--dump-config` 一切正常 | 组合树完全正确，问题在**运行时**，静态检查看不见 |
| 报错 `tool-molbio (…): never started` | 该 entry 被创建但**从未被 import**，`fiberPhase` 为 `null` |

**怎么验证**（必须真的起一次，静态检查不够）：建一个 scratch profile
（`dsh scratch --from-default-profile web --dump-config`，把依赖与 bundle 指向本包，
`pnpm install`），起 `dsh --profile scratch --no-open --port 3099` 并记下打印的 `?token=…`；
用 token 换 cookie 后查两个接口：

```powershell
curl.exe -s -c jar -o NUL "http://127.0.0.1:3099/?token=<token>"
curl.exe -s -b jar -X POST http://127.0.0.1:3099/api/agentPresets/list `
  -H "Content-Type: application/json" -H "Origin: http://127.0.0.1:3099" `
  -d '{"type":"client-request","rpcId":"p","method":"agentPresets/list","payload":{"args":{}}}'
# 同样方式查 pluginInventory/list，看 molbio-lab 行的 tool-molbio
```

判据是**两个字段**：`agentPresets/list` 的 `broken` 必须为空，且 `pluginInventory/list` 里
`molbio-lab` 的 `tool-molbio` 必须是 `fiberPhase: "active"`（不是 `null`）。
`/api/...` 的请求体必须带外层 envelope（`type`/`rpcId`/`method`/`payload.args`），
只发 `{}` 只会得到 `arguments-invalid`。验证完删掉 scratch profile。

`test/preset-health.mjs` 现在直接盯着这条规则：组合里出现任何 `./plugins/…` 形式的
specifier 就 FAIL，并已用突变实验证明它会失败。同一套守卫还按 **Loader 的方式解析每个行名**
（`createRequire(...).resolve`，受包 `exports` 映射约束）：0.2.2-rc.1 删掉
`dsh-tool-subagent-control/list-agents` 子路径时，只查"包目录存在"的旧检查是绿的，
而那一行在预设挂载时根本 import 不了。

---

## 2. preset 的 `order` 不得与上游撞号

`build/preset-patch.mjs` 里写死的 `order: 6` 是有意的：DSH 0.4.1-alpha.1 的 dsh-web-app 自带 preset 占用
**ptc=1、chat=2、standard=3、minimal=4**（内置 `cordis` 已移除）；5 可能被部署的 CUA preset 占用，因此取 6。
而注册表按 `(a.order ?? Infinity) - (b.order ?? Infinity) || a.id.localeCompare(b.id)` 排序。

撞号的后果不是报错，而是**选择器里的顺序变成字母序的偶然**——0.13.0 曾写成 `order: 2`
（与 `ptc` 相同），实测 `molbio-lab` 被排到了**最后**。

`test/preset-health.mjs` 会把本包 preset 的 order 与
`<harness>/…/dsh-web-app/presets/*.patch.yml` 里每个上游 preset 的 order 对比，
**相同即 FAIL**（并已用突变实验验证会失败）。DSH 若新增 preset 占了 6，改成下一个空号即可。

---

## 3. 客户端座位一律 `ctx.slots.inject`，绝不裸 `register`

```js
ctx.effect(() => ctx.slots.inject(座位, () => ctx.slots.register({name: 座位, …}, 组件)), 标签)
```

座位只有在**拥有它的 entry 在自己的 `children` 表里声明之后**才存在
（`sidebar.right.pane.tab` ← 右栏 `rightbar.session`；`tool.call.toolview` ← ui-tool 的
`conversation.chat.node` 的**子座位**），而本包与那些包的 entry 之间没有顺序保证。

裸 `register` 抛出的
`slot "…" is not declared (a parent entry's children table must declare it)`
从 `apply()` 逃出就是**加载器 entry 失败**——HARNESS "Failed to load plugins"，
整个 Web GUI 不启动。

出处：0.7.2 用一次 GUI 起不来换来。`test/slots-stub.mjs`（SlotCore 语义的桩）与
`test/client.mjs`（从"零座位已声明"启动）在运行时看守这条纪律，
`test/contract.mjs` 第 10 项再看守"产物里每一处 `register` 都在 `inject` 里"。

---

## 4. 产物纪律（三条 + 一条发现规则）

1. **产物必须与源一起提交**——`dsh plugin add` 装的是产物，用户机器上没有构建步骤。
2. **根包白名单必须覆盖根包自己的产物目录**（`lib/`、`build/`、`preset/`、`cordis.patch.yml`）——
   `npm publish` 只带 `files` 列出的东西，漏了就会出现"装完却没有面板"的静默失败。
   **根包必须排除 `packages/`**：面板是独立的 npm 条目，根 tarball 里出现第二个 `dsh` 清单
   会让插件管理器在一个包里看到两个插件。面板包自己的 `files` 负责 `packages/molbio-panel/lib/`。
   `test/contract.mjs` 的打包检查同时盯着这两半（必须有 `lib/client.js`、不得有 `packages`）。
3. **产物不得进 preset 目录**——客户端模块靠 `rev` 哈希失效；0.13.0 起 preset 目录里
   本来也不再放任何东西了。
4. **每个 `dsh.client` 包必须有一个宿主平面的行能解析到它。** DSH 的客户端模块扫描只走
   **宿主 Loader 树**（`dsh-client-modules` 原话："scans the host Loader's entries"：它遍历
   `ctx.loader.entries()`，要求 `entry.fiber !== undefined`，然后读那一行的包 manifest 取
   `dsh.client` 与 `exports["./client"]`）。preset 的行挂在**隔离的子树**里，这个扫描永远看不到。

   > **0.15.2 的教训（两个侧边栏 tab 静默消失）**：把 57 个工具移进 molbio-lab preset
   > （这是对的——它们不该进每个会话）之后，本包**失去了唯一的宿主行**。产物是新的、里面
   > 两个 tab 的注册也都在、`client-mount` 的旧断言也全绿——**因为没有任何一条在问"这个包
   > 还能不能被扫到"**。结果：bundle 进不了 `window.__DSH_BOOT__`，右栏 Molbio/Papers
   > 两个 tab 从此不存在。
   >
   > 修法：`cordis.patch.yml` 插一行**惰性锚点** `- id: molbio-client / name: './host.mjs'`
   > （`host.mjs` 不注册工具、不发布服务，只提供可被扫描的行）。**不能用 `index.mjs` 当锚点**
   > ——那是工具插件，import 它就会把 57 个工具塞回每个会话。
   >
   > `test/client-mount.mjs` 现在按"包是否被该 profile 选中"逐包断言这件事：被选中却没有任何
   > 宿主行能解析到它 → FAIL 并指明修法。已用突变实验（把锚点行改回空列表）验证会失败。

   相关的另一半：客户端 bundle 的**依赖**（`dsh.client.inject`）必须自身也是 graph 行，
   否则产物里的 `require` 没有答案——同一条测试的 `missing` 断言守着。

---

## 5. 所有写入经 `ctx.fs`，并携带会话 `sandboxPolicy`

附加一条边界：**`svgpng.mjs` 不进客户端产物**
（它 import `node:zlib`，进 bundle 就会在浏览器里炸）。
`contract.mjs` 与 `test/svgpng.mjs` 各有一条断言盯着这件事。

> **`font-metrics.mjs` 不在这条边界内 —— 它必须进产物。** v19/v20 的注释曾写它"宿主侧专用"，
> 那是当时的事实（只有光栅化器按它的度量画字），但 0.17.0 起 `svgio.mjs` 也用它算折行宽度，
> 而 `svgio.mjs` 从面板开始画质粒图/logo 起就在产物里。0.19.0 更正了文档；
> 代码侧的真相由两处断言看守：`test/contract.mjs` 要求它**在**模块图里，
> `test/svgpng.mjs` 要求产物**确实注册了** `svgio.mjs` 与 `font-metrics.mjs`。
> 写成"不进客户端"会让人为了"修好"它而删掉一个面板必需的模块。

与官方 `tool-fs` 模式一致；读取用 `readBytes` 带大小上限。

**不允许**为了绕开"二进制写不了"而直接 `node:fs` 写盘、或起子进程写盘——两者都逃出
"所有写入经 `ctx.fs` 并携带会话 sandboxPolicy"这条纪律。v18 因此**放弃**了
`png_path` 参数，改走附件通路（历史背景见 [history.md](history.md)）。

> **0.3.0-rc.1：那条"工作区仍不能存二进制文件"的前提已经失效。** `dsh-fs` 的缝新增
> `writeBytes(target, data, options, …)`，`dsh-fs-local` 落实现（底座 `FileSystem` 的默认实现仍然
> 以 `FS_IO_ERROR` 拒绝，纯文本 provider 行为不变）。**0.4.1-alpha.1 起第三个参数是必填的
> `FsWriteOptions`（本包统一传 `{ createMode: 0o644 }`）。** `test/contract.mjs` 的断言因此从
> "二进制写必须不存在"翻转为"新增的二进制写必须仍在这条缝上、且底座默认拒绝"，并带两条
> 突变实验。**`png_path` 已在 0.29.0 落地**：18 个画图工具经 `ctx.fs.writeBytes` 并携带会话
> `sandboxPolicy` 写 PNG，显式写出失败会报错，`attach_image` 仍保留文本降级；见 [roadmap.md](roadmap.md)。

---

## 6. 功能变了就必须动 benchmark（没变就不必跑）

**新增或改动任何工具行为 → 必须新增/更新对应的 benchmark 任务，并按需跑一次真实模型评测；没有改动 → 任务不动、模型不跑。**
判据是**任务观察到的输出会不会变**，完整的对照表与分档命令见
[workflow.md](workflow.md) 第 2 节。

**真实模型评测不是常规门禁。** 它花 tokens，只在新工具或优化/改动已有工具时跑；
`npm test` 与 CI 里只有零成本的 `bench --offline` 与冻结响应回放（`test/benchmark-score.mjs`），
它们校验的是**期望值**，不是模型行为。

这条规则有两道**机器守卫**，它们让"忘了"变成"红"：

- `test/benchmark-coverage.mjs` 断言 **73/73 个已注册工具都被至少一个任务覆盖**。
  新增工具而没加任务 = **直接 FAIL**。它同时守住 fixture 的前提（Golden Gate 的载体必须
  无 BsaI 位点、诱变模板必须仍能设计出引物）与 tier/占位符的健全性。
- `test/benchmark-score.mjs` 用**真实模型响应的冻结副本**（`test/fixtures/benchmark-traces.json`）
  回放判分器，并证明判分器**仍然会失败**。它拦住的是本仓库真的发生过的那类退化：
  六条断言在给**措辞**打分而不是给**内容**打分（字面量 `GAATTC` vs 模型写的切点记法
  `G^AATTC`、要求"2 bands"而模型正确地分开了理论片段数与可见条带数、要求字面 `?` 而
  headless 组合没有问答器……）。

配套的**零成本**门（在 `npm test` 里，任何改动都会跑；这也是常规门禁里唯一的 benchmark 步骤）：`bench --offline` 把每条
`where: "tool"` 断言拿去和**工具真实渲染出来的文本**比对。**离线绿是离线跑模型的前提**——
期望值本身错了的话，跑出来的分数是在给 benchmark 自己打分。

---

## 7. 与官方插件规范的对照（以及三处已标注的偏差）

本插件受"零依赖、随 preset 分发"约束，注册**裸工具定义**（无法 import `defineTool`），
因此自行实现了官方约定中的等价行为，并逐项对照过
[官方插件开发指南](https://deepseek-harness.github.io/deepseek-harness/develop/basic/)：

- **参数校验**（对应 `defineTool` 的 `ToolArgsError`）：`execute` 前按 `parameters`
  schema 做通用校验（必填/类型/enum/嵌套结构），领域校验（IUPAC 合法性、坐标范围等）
  由各工具补充；
- **输出 schema**：全部通过 harness 自身的 enforced subset 校验；冒烟测试用
  `assertSupportedJsonSchema` / `validateJsonSchemaValue` 逐工具验证输出值与 schema，
  保证 lossless JSON；
- **并发安全**：纯计算/只读工具才声明 `isConcurrencySafe`；写文件/网络副作用工具声明
  false 或按参数条件声明——避免并发读改写 `papers.json` 等文件的竞态；
- **服务访问**：`inject` 仅用于硬依赖（`tools`/`systemPrompt`）；`web`/`fs`/
  `sandboxPolicy` 用 `ctx.get` + 存在性检查，缺失时明确报错而非崩溃；
- **文件与沙箱**：所有写入经 `ctx.fs` 并携带会话 `sandboxPolicy`（见规则 5）；
- **组合规则**：插件不发布任何服务（无需 isolate realm）；随 preset 挂载且
  `standingKeyFor` 校验通过；
- **prompt 段**：`ctx.systemPrompt.section` 注册在 100–199 工具指导区段（order 110），
  与官方 `tool-bash` 同模式。

**已知的合理偏差（均已标注）**：未提供 schemastery `Config`（无配置项）；错误类型为
`MolbioInputError extends Error`（零依赖无法 import `HarnessError`，语义上等价于参数/
输入错误）；未实现可选的 `presentCall`/`presentResult`（内置 Web 客户端不消费它们，
卡片走 `presentationMeta`）。

---

## 8. 自动查看（auto-view）的平台边界

图片工具写完 SVG 后通过 `view.mjs` 直接调用操作系统默认应用打开（Windows
`Invoke-Item`、macOS `open`、桌面 Linux `xdg-open`/`$BROWSER`、WSL 经 `wslpath`
转译），镜像网关 `host.openPath` 的语义与 `canOpenNativePath` 的桌面可达性判定
（headless Linux 不 spawn）。

两条硬约束：`MOLBIO_AUTO_VIEW=0` 全局关闭（**所有测试与 benchmark 都必须设它**，
否则会真实弹窗）；opener 用可注入 `internals` seam 保持可测。工具层暴露
`auto_view`（默认 true，逐调用可关）并回显 `auto_viewed`。

---

## 9. 守卫必须被证明会失败

**"没人见过失败的守卫不算守卫。"** 新增或修改任何 drift / health / contract 检查时，
必须同时给出**能驱动它失败**的输入：`test/drift-probe.mjs` 就是为此存在的，
`preset-health` 的 order 检查、specifier 检查、`contract.mjs` 的"空白容忍"自检、
`test/benchmark-score.mjs` 的"判分器仍能失败"都各自带一个突变实验。

出处：0.1.6-alpha.1 的旧 drift 检查只比 id、对真故障只打印 note 并退出 0；
`contract.mjs` 曾把断言绑在 minifier 的空格上，放宽成"不绑格式"时如果没有自检，
下一次修改就会退化成"什么都不检查"。
---

## 10. 提示面是受测产物（预算 / 覆盖 / 去重）

`ctx.systemPrompt.section` 那一段，加上 73 条工具 `description`，随**每个请求**发送；
模型决定“调哪个工具”时读到的就是它们。它们和产物一样有预算、也会腐坏，所以由
`test/prompt.mjs` 看守五条不变量（0.32.0 起**同时审计 on-demand 面**——全局段 + 10 个 toolbox guidance + loader 目录的并集）：

1. **预算**：段落 ≤ 6000 字符（0.28.0 实测 11,185，0.28.1 重排后 5,813；0.29.0 为 5,924；1.2.0 为 5,986，on-demand 全局段 2,736）；
2. **行宽**：单行 ≤ 400 字符（旧段落最长 1,408，禁令埋在千字符单行里没人读得到）；
3. **无版本标记**：模型可见文本不写 `(v19)` / `(v0.28)`——版本史属于 CHANGELOG；
4. **覆盖**：每个已注册工具都必须在这段里被点名，反向也查：不许点名不存在的工具；
5. **去重**：段落与任一工具描述不得有 ≥60 字符逐字重合——一条规则只能有一个归属地。

分工是硬约定：**描述**说“这是什么 / 参数什么意思 / 用哪个模型”，**段落**说“什么时候用 /
跨工具纪律 / 共同约定”。想让模型照做，写进规则段并编号，别塞进描述句末。

按规则 9，`test/prompt.mjs` 自带五个突变实验：删一个工具名、塞一个 `(v19)`、抄一段描述、
拉长一行、撑爆预算——五种改动都必须被它抓红。它另有一项 on-demand 突变：删掉一个组的 guidance，
该组工具必须变成未覆盖。

**toolbox 不变量（0.32.0 起，1.2.0 起缓存稳定）**：每个 `molbio_*` 工具必须且只能属于一个 toolbox；同组所有工具
必须共享同一份 `guidance` 对象（`order: 'MCP_SERVERS'`）。`text(visibleNames)` 只有整组可见才返回固定原文，
部分可见与没有可见成员都返回空文本——隐藏工具名不会出现，预取/加载过程中也不会改写已渲染的提示段
（此前按可见名裁行裁名单会让同一段随加载变长，破坏前缀缓存）；`test/toolboxes.mjs` 对全部部分状态
断言“空 → 固定全文”只发生一次。新工具必须先归组，再由 `test/toolboxes.mjs` 的初始预算（声明
≤30,000 字符）与 loader/掩码测试看守。没有整组可见的组 guidance 为空，不进入常驻预算——这正是按需
工具箱的收益来源。

出处：0.28.0 的 editing-outcome 基准题跑出 10 次调用（5×`editing_outcome` + 2×`translate` +
1×`pwsh`），而该工具描述早已写着“不要用 translate / shell 重算”——1,067 字符单行末尾的禁令
没有生效；同一时期 `molbio_protein_charge`、`molbio_dotplot`、`molbio_alignment_postprocess`
三个工具从未在段落里出现。

## 11. 默认基线固定为 0-starter + 精确工具预取（2026-12-20 起）

`preset/molbio-lab/agent.cordis.yml` 的 `tool-molbio.config` 必须保持：`toolLoading: on-demand`、
`initialToolboxes: []`、`guidanceMode: grouped`、`prefetchMode: 'tools'`。初始只可见 `molbio_toolbox`，
直接用户消息进入 inbox 后、下一步 ToolStep 被捕获前按消息预取 top-2 具体工具；loader 始终可兜底。
`test/benchmark-profile.mjs` 断言这四个字段，`benchmark/profile.mjs` 从同一 preset 生成 `molbio-bench` profile。

这是 2026-12-20 的**产品取舍决定**（按 0-starter+工具真实 full75×3 的 221/225、2.32 步、36 loader、¥2.68），
不是旧 gate 已通过：旧 B 为 222/225、2.22 步、¥2.46；团队接受 +9% 费用并把 −0.44pp 视作波动。依据见
[default-baseline-2026-12-20.md](default-baseline-2026-12-20.md)。后续改动先以这个基线比较；
要改默认必须同时更新决策记录和回归断言。旧 B（eager+grouped）与 C2（on-demand + rule）保留为回滚，不是当前基线。
程序化 `validateConfig(undefined)`/`apply(ctx)` 无 config 的 eager 兼容默认不受此规则影响（那是库层兼容路径，
不是 `molbio-lab` 预设和 benchmark 的默认）。
