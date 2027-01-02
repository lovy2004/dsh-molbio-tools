# 变更日志（Changelog）

## [1.5.0] — 2027-01-02（路线图 #22/#24：卷曲螺旋/无序区启发式与 Nussinov RNA 二级结构）

**新增 `molbio_coiled_coil_disorder` 与 `molbio_rna_structure` 两个工具（73 → 75 个工具，75 → 77 道 benchmark 题）；适配 DSH 0.4.1-alpha.2；落地更新/修复/适配/提交四套工作流与版本脚本。面板包版本 0.1.24 → 0.1.25（DSH 兼容声明同步）。**

### 新增工具

- **`molbio_coiled_coil_disorder`（路线图 #22）**：蛋白卷曲螺旋 / 无序区 / FoldIndex 启发式——28-aa 窗口 heptad log-odds 扫描（全部 7 个寄存器，简化 a/d 疏水与 e/g 静电偏好矩阵，明确不是原版 Lupas COILS）；IUPred 风格局部成对能量无序剖面（Kyte-Doolittle 接触能，默认窗口 25，明确不是 IUPred/IUPred2A）；电荷-疏水 / FoldIndex 边界（2.785·归一化平均疏水 − |pH 7 平均净电荷| − 1.151）。输出候选区、逐残基无序分值、整体 FoldIndex 与口径说明；上限 20,000 aa。
- **`molbio_rna_structure`（路线图 #24）**：Nussinov 无权重碱基对最大化 DP（O(n³)，上限 500 nt）+ 回溯，输出 dot-bracket、碱基对、发夹与 bulge/internal/multiloop 列表；默认最小发夹环 3 nt、AU/GC + 可选 GU 摆动、不允许假结；写出并自动打开弧线 SVG，支持 `attach_image`/`png_path` 图片交接。

### 修复

- 适配 DSH 0.4.1-alpha.2：全局 DSH 验证与 `fiber.inject` 只读变更确认；同步 `engines.dsh`、`dsh.compatibility.dshReleases`、preset 基线头部、CI pin 与 Store 证据。

### 内部（不计入 GitHub Release 说明）

- 新增维护者工作流规范（`AGENTS.md`、`docs/workflows/` 四套工作流与索引）和版本号脚本 `build/bump-version.mjs`（含 `test/workflow-version.mjs`）。
- 工具数 73 → 75、benchmark 75 → 77（新增 `coiled-coil-disorder` / `rna-structure` 两题并补离线验证器），toolbox 新增对应引导，prefetch 类别与工具 cue 补齐，行为锁与提示面计数同步；`PROMPT_SECTION` 5,959/6,000，on-demand 全文本面 8,434/10,000，声明载荷 142,078。
- 新增 `protein-disorder.mjs`、`rna-structure.mjs` 并在根包 `files` 白名单登记；新增 `test/smoke.mjs` 用例与离线 benchmark 验证。

## [1.4.0] — 2027-01-01（稳定性审计修复）

**完整修复 1.3.0 稳定性审计确认的问题：修掉可令宿主/浏览器挂起、OOM 或崩溃的输入边界与循环，修复图形卡片、按需加载、克隆/引物/CRISPR/测序/比对/格式解析/文献库等模块的结果错误与资源上限，并为主流修复补充回归测试。73 个工具、75 题、DSH 基线 0.4.1-alpha.1 不变；面板 0.1.24。**

### 修复

- 修复 `molbio_mutagenesis_primers` 的引物长度参数、`extra_bases`、Gibson `overhang`/region 未校验导致的死循环、RangeError 与静默错误结果，并收紧对应 schema 边界。
- 修复 `niceTicks`/`niceStep` 在大数小跨度下永不前进导致的 OOM（`molbio_plot` 等图表）以及 `molbio_gc_composition` 渲染时的栈溢出。
- 修复 `molbio_primer_check`/`molbio_multiplex_check` 超长引物触发 O(n³) 评分、`translateFrames` 在 ATG 密集无终止序列上的 O(n²) 扫描、`silent-site` add 模式无界累积解、MSA 对齐矩阵超出内存预算、结构预览键推断无界，以及 PCR 位点列表/ABIF `elementCount`/FASTQ `max_plot_bases` 的分配上限问题。
- 修复图形卡片在运行中、失败或旧日志的 `meta` 缺失时渲染崩溃并使卡片永久退订的问题；同时修复 map 卡的无数据文案。
- 修复通过 preset 选择器切入 `molbio-lab` 时不进入按需加载状态、预取失效与工具中途消失的问题。
- 修复 Tamura-Nei (tn93) 距离公式、密码子 Nc、引物设计 mispriming 自身位点与 `target_distance`、CRISPR 4 错配上限、TaqMan 反向探针最小间距、比对预算/锚点回退与文献库并发写等结果错误。
- 修复 PubMed XML 内联标签文本丢失、FASTQ 记录间空行截断、FASTA 注释识别/数字记录 ID/空记录、GenBank 缺少 FEATURES 时丢序列、SDF 截断或坏坐标产生幽灵原子/错连键，以及文献库并发更新覆盖等静默数据问题。
- 修复客户端面板在 5 MB 以上比对文件、刷新竞态、两个发布包同时安装时 tab id 冲突的崩溃与状态问题，并重建两份浏览器产物。
- 修复剩余 Low 项：phylo 默认 bootstrap 预算（20×1000 不再必报错）、verify_sanger 超长 trace 明确限制、带设计错配的 multiplex 自身位点误报、记录库字段类型与取消信号、FASTA/FASTQ 记录数上限、POSIX 根路径面板、toolbox 掩码失败防御与子代理任务预取，以及 benchmark 守卫/replay/prefetch-report/js-yaml 残余项。
- 修复 benchmark 判分忽略退出码/超时、缺失最终回答仍可通过、并发工作区清理误删活跃目录与评测守卫盲区；修复 CLI/发布预检/审计脚本和测试临时文件清理问题。

### 内部（不计入 GitHub Release 说明）

- 稳定性审计：按 17 High / 30 Medium 的审计清单修复（High 包括 mutagenesis 长度死循环、niceTicks/niceStep OOM、primer_check O(n³)、translate ORF O(n²)、MSA DP 预算、silent-site add、结构键推断、PCR 位点数组、ABIF elementCount、FASTQ max_plot_bases、图形卡片、preset select、TN93、Nc、mispriming 自身位点与 PubMed 内联 XML）；新增 `test/stability-*.mjs` 共 24 个独立回归测试并接入 `node --run test:stability`。
- 资源与边界：`normalizeSequence` 之外的主要入口新增明确上限——引物 ≤200bp、FASTQ `max_plot_bases` ≤100000 且按上限分配、PCR 每链每对位点 ≤1000 并输出 `*_sites_truncated`、ABIF 元素 ≤1,000,000 且校验文件边界、MSA 单步/累计 DP 预算 25M/200M cells、结构键数 ≤40000 且扫描预算 4M 对、文库/记录 JSON ≤10MB；`tools/toolkit.mjs` 现在执行 schema 的 minimum/maximum/minItems/maxItems。
- 性能：`selfEndScore` O(n²) 重写（结果等价）；`methylationSites` 重叠查询改二分；`silent-site` add 改有界 top-K；`translateFrames` 无 stop 时提前结束；引物设计反向扫描按 region 收窄、intron spliced 限 5000bp、错配枚举带预算。
- 数据一致性：文献库/协议/实验记录采用 DSH `FsWriteOptions.expected` 乐观版本校验（并发修改报错并提示重试，不再静默覆盖）；SDF 缺行/坏坐标/坏键明确报错；FASTA 保留空记录、数字 ID 歧义报错、扩展名按 basename 判断；PubMed 递归 textContent。
- 客户端：`figureCardView` 全分支一致形状与安全回退；对齐 FASTA 5MB 面板保护；listing/文件状态拆分消除刷新竞态；两包 tab id 冲突时后加载包整体 no-op；支持 `export { a as b }`；guide entry 补 id；panel-only 显示 NCBI key 区。
- 工具链：benchmark 判分接入退出码/超时与缺失 final answer；工作区带锁/prune 仅清超过 24h 且无存活 pid 的目录；builder 扫描覆盖无引号 key；`_probe-all` 修复导入；Windows npm prefix、CLI 参数校验、profile junction 刷新、release-preflight 超时与 prerelease 策略、rebase-audit 失败不覆盖、测试临时文件隔离。
- 测试基线：73 工具声明 payload 137032 → 138045，starter 22802 → 22937，initial 23470 → 23605，gated 最大预取 29903 < 30000；prompt 全局段 5986/6000；`test:stability` 新增 24 个回归文件，`test:unit`/`test` 脚本已接入。
- 版本：根包 1.3.0 → 1.4.0；面板 0.1.23 → 0.1.24；`lib/client.js` 与 `packages/molbio-panel/lib/client.js` 已重建。

### 验收（2027-01-01）

- `node build/check.mjs` → PASS（仅 DSH 基线环境 warning）；`node --run test:unit`（smoke 73 工具、svg、charts、structure、client/panel/map-card/client-mount）全通过。
- `node --run test:stability`（24 个新增回归套件）全通过；`prompt`、`toolboxes`、`prefetch`、`prefetch-tools`、`prefetch-pipeline`、`prefetch-capabilities`、`prefetch-ranker`、`prefetch-heldout`、`prefetch-validation`、`prefetch-report` 全通过。
- `benchmark-score`、`benchmark-coverage`（73/73 工具、75 题）、`benchmark-changed`、`benchmark-jobs`、`benchmark-profile` 与 `benchmark/run.mjs --offline`（75 题）全通过。
- 本机全局 DSH 仍为 0.3.0-rc.5（与仓库基线 0.4.1-alpha.1 不一致），`contract`/`preset-health`/`drift-probe` 的失败属环境漂移；未在真实桌面 0.4.1-alpha.1 上重跑这些契约门禁；真实模型 benchmark 未在本次执行（无新增工具/参数，offline 75 题已通过）。

## [1.3.0] — 2026-12-31（按需预取预测器升级）

**按需预取预测器升级为“语义层 + BM25 能力检索 + 置信门控融合”：覆盖中文改写、否定作用域、概念同义表达、文件/动作冲突和记录类动作，并加入概念型提问弃权门。三次真实模型全量 A/B 显示 loader 调用 −37%、总步数 −17.5%、总 token −17.0%，通过数无显著差异。73 个工具、75 题、DSH 0.4.1-alpha.1 与面板 0.1.23 不变。**

### 修复

- 修复按需预取在中文改写、否定作用域、概念同义表达、文件/动作冲突和记录类动作上漏选、错选工具的问题，减少 loader 调用、工具步数与 token 消耗。
- 修复概念型/无数据提问在预取时误触发领域工具的问题，补全弃权门。

### 内部（不计入 GitHub Release 说明）

- 预取预测器：新增 `tools/prefetch/{normalize,vocab,semantics,capabilities,pipeline}.mjs` 阶段化管线；从 73 个工具注册表的名称/描述/schema 自动构建 BM25 能力索引；规则证据与检索证据采用置信门控融合；`scoreTools` 保留规则证据，`predictTools` 使用融合；行为锁覆盖 75 题 + 47 留出 + 16 探针。
- 评测：新增 `test/prefetch-{pipeline,capabilities,heldout,validation,report}.mjs` 与 5 份独立盲验证集（85 例）+ 1 份 47 例留出集；`benchmark/run.mjs` 记录 `prefetch` 诊断；新增 `benchmark/prefetch-report.mjs` 回放真实报告。
- 学习式 reranker 实验：新增 `build/prefetch-synthetic.mjs`、`build/train-prefetch-ranker.mjs`、`tools/prefetch/ranker*.mjs`；离线对照未超过当前 hybrid，默认不启用。
- benchmark：DSH 0.4.1-alpha.1 的 headless 默认 PTC 只直接暴露 `run_code`，`benchmark/profile.mjs` 增加 native registry 覆盖，使一次性 benchmark 记录直接的 `molbio_*` 调用（与上游 `native.patch.yml` 等效）。
- 真实模型 A/B（2026-12-31，deepseek-flash high / DSH 0.4.1-alpha.1 / 全量 75 题 × 3 轮，基线 vs 候选）：通过均值 74.00 vs 73.67（223/225 vs 221/225）；tools_ok 74.67→75.00；args_ok 74.33→74.67；loader 调用 12.67→8.00（−36.8%）；loader 任务 10.33→7.67；总步数 205.7→169.7（−17.5%）；总 token 3,001,397→2,489,810（−17.0%）；wall time 223.1s→208.6s。
- 版本：根包 1.2.0 → 1.3.0；面板 0.1.23 不变（浏览器产物无变更）。

### 验收（2026-12-31）

- 三次真实模型全量 A/B（75 题/轮 × 3 轮/臂）完成；逐轮通过 73/74/75（基线）与 72/74/75（候选），候选每轮步数、loader 调用、总 token 均更低。
- 相关 prefetch 套件、`build/check`、`benchmark --offline`（75 题）与 benchmark-profile/score/coverage/changed/jobs 通过；`release-preflight --tag v1.3.0 --offline` 与本地发布检查结果见发布记录。
- 本机默认全局 DSH 为 0.3.0-rc.5，与仓库基线 0.4.1-alpha.1 不一致；真实模型 A/B 使用桌面版 0.4.1-alpha.1（Electron asar 路径）与 native registry profile。

## [1.2.0] — 2026-12-30（适配 DSH 0.4.1-alpha.1）

**DSH 基线升至 0.4.1-alpha.1；molbio-lab 同步上游 `standard` 新增 `tool-cua` 行；工作区写入适配必填 FsWriteOptions；浏览器面板适配 `workspaceFiles.readBytes` 的 Blob 结果；按需工具箱组级 guidance 改为整组可见后一次性渲染，消除预取/加载反复改写提示段的缓存失效；73 个工具、75 题不变；面板 0.1.23。**

### 修复

- 适配 DSH 0.4.1-alpha.1：补齐预设的 `tool-cua` 行，修复 `molbio-lab` 与上游 `standard` 漂移及挂载校验失败。
- 修复 `png_path` 与文本/表格写出在 DSH 0.4.1-alpha.1 下因 `writeText`/`writeBytes` 必填 `FsWriteOptions` 而失败的问题。
- 修复右侧栏 Molbio 面板在 DSH 0.4.1-alpha.1 下无法打开图谱/结构/序列文件的问题：浏览器 `workspaceFiles.readBytes` 的 `Blob` 结果先异步解码为字节。
- 修复按需工具箱在预取/加载过程中反复改写组级 guidance、导致同一 system prompt 段随可见工具变化而失效的问题：部分可见与无可见成员时不渲染，整组可见后一次性给出固定原文（完整可见时提示面不变）。

### 内部（不计入 GitHub Release 说明）

- preset 逐字吸收 0.4.1-alpha.1 的 `standard` 差异：`tool-jobs` 后新增 `tool-cua`（`@deepseek-ai/dsh-tool-cua`，`config.exposedTool: cua_run_code`）；`order: 6` 仍无冲突。上游 `standard.patch.yml` 为 7038 B / sha256 `f5e09240…`（0.4.0-rc.1 为 6878 B / `9319099c…`）；内置预设改为 ptc=1 / chat=2 / standard=3（legacy）/ minimal=4（hidden），内置 cordis 已移除。
- 客户端/fs：`papers.mjs` 的 `writeWorkspaceFile` 与 `tools/workspace.mjs` 的 `writeWorkspaceBytes` 统一传 `{ createMode: 0o644 }`（第 3 参数 FsWriteOptions）；`build/panel-core.mjs` 的 `decodeWorkspaceBytes` 改为异步，支持 `Blob`（`arrayBuffer()`）、`Uint8Array` 与旧 base64 字符串；两份 client bundle 已重建。
- 测试：`contract` 固定 0.4.1-alpha.1 的 `writeBytes(target, data, options, …)` 声明与 `png_path` 的 FsWriteOptions 调用；`smoke` 的内存 fs 强制校验 `createMode`；`client` 覆盖 Blob 解码，`panel-render` 的 Remote stub 改为 0.4.1-alpha.1 的 Blob 形状；`benchmark/profile.mjs` 将 `tool-cua` 记入 `SKIPPED_ROWS`（交互式电脑操作不进入一次性 benchmark）；`toolboxes` 对全部部分可见状态断言组级 guidance 只从空文本一次切换到固定全文，且其他组可见性不改造已完成的 guidance 段。
- 兼容性：`engines.dsh` 抬到 `>=0.4.1-alpha.1 <0.5.0-0`；两份 `package.json` 将 `0.4.0-rc.1` 下调为 `unknown` 并新增 `0.4.1-alpha.1: compatible`；CI/release pin、preset 基线说明与 roadmap/maintainer/change-process/workflow/store-evidence/history 同步。
- 版本：根包 1.1.0 → 1.2.0；面板 0.1.22 → 0.1.23；两份 client bundle 与 `cordis.patch.yml` 已重建。

### 验收（2026-12-30）

- 桌面版 DSH 0.4.1-alpha.1（`resources/app.asar`，Electron 44.11.5 / Node 24.22.3）上：`preset-health`（31 行、零漂移）、`contract`（17）、`drift-probe`（18 个突变）、`build/check.mjs --strict`、`smoke`（73 工具）、`client`、`panel-render`、`map-card`、`client-mount`、`prompt`、`toolboxes`（含 guidance 缓存稳定性断言）、`prefetch` / `prefetch-tools`、`svgpng`、`svgio`（16）、`charts`（26/26）、`structure`、`sequence-input`、`benchmark-profile`（18 行 / 73 工具）、`benchmark-score` / `coverage` / `changed` / `jobs`、`bench:offline`（75 题）通过。
- `npm run test:release`（13 项）与 `release-preflight --tag v1.2.0 --offline` 通过。
- 修复前在桌面 0.4.1-alpha.1 上复现：`preset-health` 缺 `tool-cua` + 清单未声明；`contract` fs writeBytes 签名失配；`drift-probe` 因预设/清单失配失败；浏览器读文件需要 Blob 解码。
- 未重跑一次性 Profile 的安装 / 启动 / 卸载，也没有做浏览器 UI 点击验收（面板交互由 `test/panel-render.mjs` 在 Node 钩子宿主中覆盖，Blob 路径由该测试驱动）。

## [1.1.0] — 2026-12-27（适配 DSH 0.4.0-rc.1）

**DSH 基线升至 0.4.0-rc.1；molbio-lab 同步上游 `standard`（新增 `progress-updates`，移除 workflow/Ralph 组），客户端迁到 `WorkspaceLocation` 与 `remote:workspaceFiles` 服务键；长序列输入改为文件优先并真实模型复测 5/5；序列解析入口统一；面板 0.1.22 增加完整文件读取、目录导航/过滤/刷新和文献分页；73 个工具、75 题不变。**

### 修复

- 适配 DSH 0.4.0-rc.1：更新 preset 行清单、引擎下界、兼容性声明、CI pin 与 Store 证据。
- 修复右侧栏 Molbio / Papers 标签在 DSH 0.4 中无法用旧调用形状列出或读取文件的问题：改用绝对 `WorkspaceLocation`、`options.range` 与新的会话投影 hooks。
- 长序列输入改为文件优先：25 个序列/模板工具新增 `*_path` 与多记录 `record`，长序列 benchmark 题面迁到工作区文件，避免模型手抄遗漏。
- 修复 benchmark 在桌面版 DSH 打包布局（`harnessRoot/node_modules/@deepseek-ai/dsh`）下找不到 launcher、导致无法执行真实模型复测的问题。

### 内部（不计入 GitHub Release 说明）

- preset 逐字吸收 0.4.0-rc.1 的 `standard` 差异：`persona` 后新增 `progress-updates`（`@deepseek-ai/dsh-progress-updates`）；移除 `delegation` 组、`workflow-ptc` 与 `tool-workflow`（workflow/Ralph 已被上游移除），`tool-subagent-control` / `tool-subagent` / `tool-subagent-fork` 改为顶层行；`order: 6` 仍无冲突。
- 客户端：`inject` 从 `remote.workspaceFiles` 改为 `remote:workspaceFiles`，凭据门改为 `remote:credentials`（`ctx.remote.*` 属性访问保持点号）；Molbio/Papers 改用 `useProjection('workingDirectoryHost' | 'workingDirectory')` + `useSession(state => state.cwd)` 解析绝对路径，并把 `hostId` 带入每个 `workspaceFiles` 调用；没有绝对工作区时给出明确空态，不再发送相对 `'.'`。
- 兼容性：两份 `package.json` 的 `engines.dsh` 抬到 `>=0.4.0-rc.1 <0.5.0-0`；0.3.x 的 `compatible` 全部下调为 `unknown`（新 preset 需要 0.4 的 `progress-updates`，客户端也依赖 0.4 契约）；新增 `0.3.0-rc.5: unknown` 与 `0.4.0-rc.1: compatible`。CI/release pin 到 `@deepseek-ai/dsh@0.4.0-rc.1`；preset 基线说明与 roadmap/maintainer/change-process/workflow/store-evidence/history 同步。
- 测试：`contract` 改为钉住 0.4 的 tab hooks（`useTabInfo` / `sessionId` / `useProjection` / `useSession`）、`WorkspaceLocation` 调用与冒号服务键；`drift-probe` 的幽灵行改为 `progress-updates`、隔离域变异改为 `planning`；`client` / `panel-render` 覆盖绝对路径、`hostId`、`options.range` 与无工作区空态。
- 长序列输入：新增 `tools/sequence-input.mjs` 共享解析器/包装器，为 25 个工具补 `sequence_path` / `template_path`（保留内联与原有校验），支持 `.fa/.fasta/.gb/.gbk/.dna/.txt/.seq/.fastq` 与 `record` id / 1-based 序号；无 `record` 的多记录 FASTA 报错而非静默取第一条。
- benchmark：`translate-orf`、`dotplot`、`msa-align`、`phylogeny`、`sanger-assemble` 与 `editing-outcome` 共享 `benchmark/sequence-fixtures.mjs`（runner 与离线判分器写入同一文件），离线验证改走路径；新增 30 nt 以上题面字面序列守卫与 schema 覆盖率审计。
- prompt/schema：全局约定提示工作区序列文件优先传 `*_path`、多记录用 `record`（全局段 5986/6000 字符）；新增 `test/sequence-input.mjs` 并加入 `test:unit`。73 工具 / 75 题不变；声明 payload 基线更新为 137032（starter 22802、初始 23470），prefetch 最大载荷 29904 < 30000。
- 统一解析入口：`tools/sequence-input.mjs` 新增 `loadSequenceRecords`，`loadSequenceFromPath` 基于它实现；`vector.mjs`、`alignment.mjs`、`bench.mjs`、`sequence.mjs`、`primers.mjs` 的通用序列文件读取迁移到共享层，保留 GenBank/SnapGene 元数据与多记录显式 `record`；Sanger/AB1、FASTQ QC/trim 与 plasmid 格式专用读取仍留在原模块。
- 浏览器面板：`readBytes` 改用空 options 读取完整文件（宿主 `maxFileBytes` 默认 32 MiB），Molbio 增加目录进入/返回上级/当前目录过滤/Refresh，Papers 第一页 100 条 + Show more 每次 100 条；两份 client bundle 已重建。
- benchmark 复测工具：`benchmark/harness.mjs` 的 `launcherCommand` 支持桌面打包布局中的嵌套 CLI manifest，`test/benchmark-profile.mjs` 增加 launcher 解析断言。
- 路线图：`docs/roadmap.md` 记录本轮不做声明载荷/缓存预取优化与完整性校验；下一轮再评估预算和缓存策略。
- 版本：根包 1.0.0 → 1.1.0；面板 0.1.21 → 0.1.22；两份 client bundle 已重建。
- 上游 `standard.patch.yml`（0.4.0-rc.1）：6878 B / sha256 `9319099c…`（0.3.0-rc.4 为 7247 B / `c218f397…`）。

### 验收（2026-12-27）

- 桌面版 DSH 0.4.0-rc.1（`resources/app.asar`，Electron 44.11.5 / Node 24.22.3）上：`build/check.mjs --strict` PASS，`preset-health`（30 行、零漂移）、`contract`（17）、`drift-probe`（18 个突变）、`client`、`panel-render`、`map-card`、`client-mount`、`smoke`（73 工具）、`prompt`、`toolboxes`、`prefetch` / `prefetch-tools`、`svgpng`（23）、`svgio`（16）、`charts`（26/26）、`structure`、`benchmark-profile`（18 行 / 73 工具）、`benchmark-score` / `coverage` / `changed` / `jobs` 与 `bench:offline`（75 题）全部通过；`test/sequence-input.mjs` 与 `test/release.mjs`（13 项）也通过。
- 真实模型复测（2026-12-27，桌面 0.4.0-rc.1 / `molbio-bench` / `deepseek-flash`）：`translate-orf`、`dotplot`、`msa-align`、`phylogeny`、`sanger-assemble` 5/5 通过，合计 12 步、185,835 tokens；保留事件的运行确认 `msa-align` 使用 `fasta_path=seqs.fa`、`sanger-assemble` 使用 `paths=["reads.fa"]`。
- 长序列回归：`test/sequence-input.mjs` 通过（文件路径、多记录选择、schema 覆盖率与题面长序列守卫）；`translate-orf` / `dotplot` / `msa-align` / `phylogeny` / `sanger-assemble` 的离线验证改走工作区文件且全部通过；prompt 全局段 5986/6000，`toolboxes` 初始载荷 23470，prefetch 最大载荷 29904 < 30000。
- `release-preflight --tag v1.1.0 --offline` 通过；两份 client bundle 与 `cordis.patch.yml` 的生成检查通过。
- 未重跑一次性 Profile 的安装 / 启动 / 卸载，也没有做浏览器 UI 点击验收（面板交互由 `test/panel-render.mjs` 在 Node 钩子宿主中覆盖）。

## [1.0.0] — 2026-12-22（首个稳定版：0-starter + 精确工具预取）

**molbio-lab 的 `tool-molbio` 默认从 B 臂（eager + grouped）迁到 0-starter + 精确工具预取。73 个工具与 75 题不变；DSH 基线升至 0.3.0-rc.4。本版合并尚未单独发布的 0.31.1 与 0.32.0。**

### 新增工具

- 新增 `molbio_toolbox` 按需工具箱加载器，并让 molbio-lab 默认使用 0-starter + 按直接用户消息预取 top-2 具体工具：初始只显示 loader，加载累积且幂等，恢复或 fork 会重置可见性并提示重载。

### 修复

- 修复 fork 会话在 0-starter 默认下未收到可见性重置提示，以及恢复的中断用户消息未触发预取的问题。
- 修复 prefetch 对 `.dna`、`.gb`、`.gbk` 与 `GC%` 等标点边界写法的漏匹配。
- 修复 `$BROWSER` 带引号或空格参数时无法启动浏览器的问题（改为 argv，不经过 shell）。
- 修复 `phylo.buildTree()` 的 `unaligned: true` 分支忽略 `method: 'nj'`、退回 UPGMA 的问题。
- 修复 sequence logo 的 XML 转义漏掉单引号的问题。
- 适配 DSH 0.3.0-rc.4：更新基线、CI pin、兼容声明与 Store 证据，preset 行保持不变。

### 内部（不计入 GitHub Release 说明）

- 预设默认改为 `toolLoading: on-demand`、`initialToolboxes: []`、`guidanceMode: grouped`、`prefetchMode: 'tools'`：初始只显示 `molbio_toolbox`，用户消息到来时预取 top-2 具体工具；旧 B（eager+grouped）与 C2（rule）保留为回滚。决定见 [docs/default-baseline-2026-12-20.md](docs/default-baseline-2026-12-20.md)。
- `benchmark/harness.mjs` 的 `loaderYaml` 改用宿主当前的 `stringifyEntryYaml`（旧的 `entryListSchema` 分支保留用于旧宿主），让 `benchmark/profile.mjs` 在 DSH 0.3.0-rc.2 上可重新生成 profile；已重新生成 molbio-bench profile。
- `test/benchmark-profile.mjs` 增加默认 baseline 的四字段回归断言。
- DSH 0.3.0-rc.4 的 `standard.patch.yml` 与 rc.1/rc.2 逐字节一致（7247 B / sha256 `c218f397…`）；两份清单补 rc.3 unknown 与 rc.4 compatible，CI pin、preset Baseline 与当前文档同步。
- 根包 0.32.0 → 1.0.0；面板继续独立版本号 0.1.21。
- 修复 tarball 自检：根 tarball 按设计不含 `packages/molbio-panel`，随包检查在缺少 panel 包时显式跳过相关段落而不是 ENOENT。

### 验收（2026-12-22）

- 全局 DSH 0.3.0-rc.2 上 `npm test` 全绿；桌面版 0.3.0-rc.4 上用 Electron-as-Node 跑 `build/check.mjs --strict` PASS，`preset-health`（31 行）、`drift-probe`（18 个突变）、`contract` 17、`client-mount`、`benchmark-profile`、`map-card`、`smoke`（73 工具）通过。
- `node build/release-preflight.mjs --tag v1.0.0 --offline` PASS；`node build/preset-patch.mjs --check`、`node build/client-bundle.mjs --check` 通过。
- 解包根 tarball 后 `npm test` 全绿：缺 `packages/molbio-panel` 的 panel-only 检查显式跳过并报告，不再 ENOENT。
- 未重跑一次性 Profile 的安装 / 启动 / 卸载，也没有做 UI 点击验收。

## [0.32.0] — 2026-12-19（结构重构：index.mjs 拆分 + 按需工具箱）

**73 个工具的注册快照逐字节不变，benchmark 75 题不变；molbio-lab 默认 eager + 分组 guidance（B 臂）；on-demand 可选但真实 A/B 未达门槛；面板 0.1.21 不变。**

### 新增工具

- 新增 `molbio_toolbox` 按需工具箱加载器：只常驻 14 个 starter 工具，按 toolbox id 累积加载其余 10 组（未知 id 整次拒绝、重复加载幂等、从下一步起可调用）；恢复/fork 回到 starter 并注入重载提示。molbio-lab 预设默认 `toolLoading: eager` + `guidanceMode: grouped`（B 臂）；`toolLoading: on-demand`（C 臂）与 `guidanceMode: legacy`（A 臂）都可一键切换；程序化 `apply(ctx)` 不传 config 仍是原来的 eager+legacy。

### 修复

- `index.mjs` 9,177 行 → 约 40 行薄入口：73 个工具迁入 `tools/*.mjs`（10 个领域模块 + 共享层 + 显式有序 registry），`prompt.mjs` 承载两套提示段；注册快照（order/description/parameters/output schema）仍为 sha256 `b2554c1a…ff91`。
- benchmark 模型运行改为 async worker pool：`--jobs N`（默认 5），按输入顺序汇总、task-id 进度、单任务失败隔离、Ctrl+C 清理子进程；`summary.wallMs` / `jobs` 与 `--keep-workspace`，工作区迁到 `benchmark/.workspace/`。
- molbio-lab 的 persona prefix 改为分子生物学研究助手；preset-health 仅放行这一 exact prefix（其余 config 仍须等于标准 preset）。

### 内部（不计入 GitHub Release 说明）

- 守卫：check/contract/preset-health/benchmark-changed 聚合 `tools/*.mjs` 源码；新增“工具定义只在 tools/ 各出现一次”守卫；`--changed` 按领域归因（`lib.mjs` 等依赖照旧放大）；新增 `test/toolboxes.mjs`、`test/benchmark-jobs.mjs`；prompt 审计覆盖 on-demand 的全局段 + 组级 guidance + loader 目录。
- 文档与目录：README/maintainer/workflow/rules/benchmark README 同步；`package.json` files 加 `prompt.mjs` 与 `tools`，`.gitignore` 加 `benchmark/.workspace/`。
- 真实模型 A/B（2026-12-19，DSH 0.3.0-rc.2 / deepseek-flash / high；3 臂 × full 75 × 3 重复 = 675 个 task 结果）：A 222/225、B 223/225、C 213/225；C 平均步数 2.40→3.80、totalTokens −43.8%、0 UNKNOWN_TOOL，但成功率 −4.0pp、步数 +1.39 未过 gate，故不设 on-demand 为默认，预设默认改为 B（eager + grouped guidance @3100）；当时的 A/B 报告未随仓库保留，结论以本文件与 `docs/history.md` 为准。
- 后续（2026-12-19 晚）：修 9 个误伤判分（`protein-charge` 接受任意合法步数、`hydropathy` 接受 window 9/19 与语序、`gc-cpg-islands` 接受 dense-step 的 1-205/55.61%、`fasta-tools` 的 Q40、`codon-optimize` 的「EcoRI: site removed」、`gel-preview` 的「One strong visible band」）；`groupGuidance.text(visibleNames)` 改为按可见工具名过滤 topic 行与名单（隐藏名不出现）。旧报告重评 A 223 / B 223 / C 222；门控改进后 C 重跑 218/225、平均 3.49 步、17.66M tokens、0 load error/0 UNKNOWN_TOOL，仍略低于 gate，默认维持 B。

## [0.31.1] — 2026-12-16（2026-12 审计遗留技术债）

**工具数 73 不变，benchmark 75 题不变；面板 0.1.20 → 0.1.21（共享浏览器模块和 client 产物随修复变化）。**

### 修复

- 修复 `$BROWSER` 带参数（含引号或空格）时无法启动浏览器的问题：现在按命令行拆为 argv，不经过 shell。
- 修复 `phylo.buildTree()` 的 `unaligned: true` 分支忽略 `method: 'nj'`、退回 UPGMA 的模块 API 缺陷。
- 修复 sequence logo 的 XML 转义漏掉单引号的问题（与其它绘图模块共用 `svgio.mjs` 的实现）。

### 内部（不计入 GitHub Release 说明）

- 重复 helper 收敛：`escapeXml`（5 份）归 `svgio.mjs`；`gcPercentOf`、`hamming`、`buildKmerIndex`、`round1`、`round2`、`percentile`、`safeSelfAny`、`safeSelfEnd`、`safeHairpinTm` 归 `lib.mjs` 的一份实现。
- 清理无引用导出：删除 `anchorWindow`、`showAlignedSlice` 与 `SEQUENCE_OPS_FORMATS`/`SEQUENCE_OPS_OPERATIONS` 死导出，并收紧只被内部使用的导出面。
- 回归：先写会红的 smoke 用例再修复 — `$BROWSER` 的引号/空格 argv 测试、`buildTree` 的 unaligned NJ 与 UPGMA 拓扑分离测试；改动后重建 `lib/client.js` 与面板产物（21 个模块）。
- 版本：根包 0.31.0 → 0.31.1，面板 0.1.20 → 0.1.21。工具数/benchmark 题数不变，无新参数、无真实模型评测。

## [0.31.0] — 2026-12-15（路线图 #15：qPCR 曲线进阶）

**工具数 72 → 73，benchmark 74 → 75 题；面板包 0.1.19 → 0.1.20（仅 README 工具数同步，浏览器半字节未变）。**

### 新增工具

- 新增 `molbio_qpcr_curve`：amplification 模式从原始荧光做基线校正，给出阈值 Cq、二阶导数 Cq 与 4 参数 logistic 拟合（bottom/top/EC50/slope/R²）；melt 模式从温度-荧光曲线找 −dF/dT 熔解峰与主峰 Tm；plate_setup 模式生成 96 孔板布局，并按 samples × targets × replicates 与 overage 换算 master mix/primer/probe/template/water 体积。

### 修复

- 文档：DSH 0.3.0-rc.1 起“自动电脑操作”是宿主内置、默认关闭的可选能力；开启后标准类（非 PTC）预设的 Agent 使用 `cua_run_code`。roadmap 已将它从“本包明确不做”改为宿主能力说明——本包不注册 provider，也不把它算作 `molbio_*` 工具。

### 验证

- 新增三种模式的 smoke 手算回归（logistic 参数、跨阈值插值、二阶导数峰、熔解峰、板位与试剂体积）及越界/重复/体积校验；新增 benchmark 题 `qpcr-amplification-curve`（74 → 75 题，覆盖 73/73 工具）。
- `npm test`（DSH 0.3.0-rc.2）与 `npm run check:strict` 全绿。

## [0.30.0] — 2026-12-15（审计修复：安全边界、双向酶切、环状读段与数值正确性）

**工具数 72 不变，benchmark 74 题不变；面板包 0.1.18 → 0.1.19（共享浏览器模块和 client 产物随修复变化）。**

### 修复

- 修复 Windows 自动打开图片时路径中的弯引号可逃出 PowerShell 字符串并执行命令的注入漏洞；路径现在经子进程环境变量传递。
- 修复 bacterial 密码表把 TGA 当作色氨酸、模糊密码子译成字面 undefined，以及 ORF 列表忽略所选遗传密码的问题。
- 修复 multiplex 把引物自身结合位点误报为 unintended annealing，以及 3′ 末端错配仍被算作可退火位点的问题。
- 修复 digest、restriction_sites、enzyme_lookup、unique_cutters 与 batch 只扫正向链而漏掉 IIS 反向切点，以及环状序列跨原点位点被漏掉的问题。
- 修复环状参考上跨原点的 Sanger 读段只对齐一半却被判为 match/wild type 的问题，并正确报告跨原点对齐区间。
- 修复发布 preflight 看不到 npm dist-tags.latest、可能把 latest 指回旧版本的问题，并加固发布工作流的并发、权限、SHA 固定与手动干跑语义。
- 修复 A280(0.1%) 大 10 倍、TaqMan 反向探针距离为负、3′ 错配罚分失效、环状 PCR 重叠引物伪产物、诱变乱序等数值缺陷。
- 修复 FASTQ 质量尾被绘图上限截断、GenBank 折行引号限定符与 location 续行丢失、frequency logo 字高、负值柱形、PNG 缺字警告被静默忽略的问题。
- 收紧预对齐输入、系统发育与批处理的总量上限；修复 600 行对齐输入触发 RangeError 的 n² 计算，并优化甲基化位点扫描与引物设计预算。
- 修复适配器重复计数、CpG 岛跨空隙合并、偶数 hydropathy 窗口、3D 高光通道回绕、FASTQ BOM、preset-health 工具数守卫不执行、面板包缺 LICENSE 等低级别问题。

本仓库有两套版本号，请在提 issue 或对照本文档时区分：

- **包版本（`package.json` / npm / git tag）**：遵循 semver，如 `0.5.1`。
- **preset 版本目录（`dsh-molbio-tools-vN`）**：**已于 0.13.0 废弃并从仓库删除**（见该条）。
  历史上 DSH 的 ESM 模块缓存按**文件 URL** 缓存，而 preset 里的插件行写成相对路径
  `./plugins/dsh-molbio-tools-vN/index.mjs`，因此每次插件代码变更**必须新建目录**。
  0.1.7-alpha.1 上那条相对路径**不再被 import**（preset 能挂载，却一个工具都加载不了）；
  改为按**包名**引用后模块缓存问题随之消失——没有拷贝，也就没有需要保持同步的版本目录。
   下文历史条目里出现的 `vN` 目录保持原样，作为当时的记录。

## [0.29.0] — 2026-12-14（png_path：18 个画图工具经 ctx.fs.writeBytes 写出工作区 PNG）

**工具数 72 不变，benchmark 73 → 74 题；面板包仍为 0.1.18（`lib/client.js` 字节未变，两条版本线各自独立）。**
路线图 3.1 的触发条件（DSH 0.3.0-rc.1 的 `dsh-fs` 新增 `writeBytes`）已经满足；这一版把 v18 时期因
fs 只能写文本而搁置的 `png_path` 补回来。默认行为不变：不传 `png_path` 时不会调用二进制写。

### 修复

- 画图工具现在可以把同一张图通过可选 `png_path` 写成工作区 PNG 文件：18 个画图工具统一接入，经 `ctx.fs.writeBytes` 并携带会话 `sandboxPolicy`，与 `attach_image` 共用一次光栅化；显式写失败报错，`attach_image` 仍按原语义降级。

### 内部（不计入 GitHub Release 说明）

- 新增共享参数 `PICTURE_OUTPUT_PARAMS`（`attach_image` + `png_path`）与 `withPictureOutputs`：`png_path` 经 `writeWorkspaceBytes` 调用 `ctx.fs.writeBytes`，光栅化/写失败抛 `MolbioInputError`；`attach_image` 继续用 `image_note` 降级。18 个画图工具的输出 schema 增加 `png_path`，文本投影统一追加路径行；`clone_simulate` / `golden_gate` / `qpcr_efficiency` / `grna_design` 在只传 `png_path` 时也触发绘图，并更新对应的并发安全谓词。
- 测试：`test/smoke.mjs` 给 mock fs 增加 `writeBytes`，覆盖 18 个工具的 schema/参数、PNG 签名与 IHDR、`png_path` 与 `attach_image` 字节一致、纯文本路由仍写文件、条件绘图工具只给 `png_path`、写失败报错；`benchmark/tools.mjs` 同步增加 `writeBytes`，新增 `benchmark/tasks/11-png.json` 的 `png-output` 题与 `verifications.mjs` / `_probe-all.mjs` 入口。文档数字同步（73 → 74 题）。
- 版本：根包 0.28.4 → 0.29.0；面板包保持 0.1.18（客户端产物未变，遵循独立版本线规则）。`README.md` 更新为 18 个画图工具，并记录 `attach_image` 与 `png_path` 的分工、历史与失败语义。`docs/rules.md`、`docs/roadmap.md`（3.1 标为已做）、`docs/history.md`、`docs/maintainer.md`、`docs/change-process.md`、`docs/workflow.md` 与 `benchmark/README.md` 同步。
- 文档整理：删除过时的施工计划、探索稿、废弃渠道说明、审计原文与重复的商店 issue；重写 `roadmap.md` / `history.md`，`maintainer.md` 改为当前文档地图；修复 README、面板 README 与本文件中的失效引用。

### 验收（本机 0.3.0-rc.2：桌面版 `app.asar`）

- DSH 依赖套件通过 `ELECTRON_RUN_AS_NODE=1` 的桌面运行时执行：`build/check.mjs --strict` PASS；`test/smoke.mjs`（72 工具，新增 `png_path` 断言）通过；`test/contract.mjs` 17/17；`test/preset-health.mjs`（31 行、零漂移、order 6 无撞号）；`test/drift-probe.mjs`（17 个突变全部抓到）；`test/client-mount.mjs --profile desktop` 通过；`test/benchmark-profile.mjs`（14 行、72 工具）通过；`test/prompt.mjs`（5924 字符 / 72 工具 / 5 条不变量 + 5 个突变）通过。
- 其余套件（`svgpng` 23、`svgio` 16、`charts` 26/26、`structure`、`client`、`panel-render`、`map-card`、`benchmark-score` 49 条记录、`benchmark-coverage` 72/72 工具 / 74 题、`benchmark-changed`、`npm run test:release` 13 项）全绿；`benchmark/run.mjs --offline` 74 题通过。
- 未运行真实模型评测（`node benchmark/run.mjs --model --changed`）：这是可选的付费验收，需要在普通终端配置模型与 API 预算；`index.mjs` 的参数/提示改动会被 `--changed` 识别为影响全量任务。`lib/client.js` 与面板产物未变，根包 0.28.4 → 0.29.0，面板包保持 0.1.18。
- 受限沙箱下 `check` 的「工作树隐形改动」项因 git 子进程 `EPERM` 跳过；`git diff --check` 已单独通过。

---
## [0.28.4] — 2026-12-14（DSH 0.3.0-rc.2 适配：兼容声明、基线、CI pin 与 store 证据同步）

**工具数 72 不变，benchmark 73 题不变；面板包仍为 0.1.18（`lib/client.js` 字节未变，两条版本线各自独立）。**
0.28.3 的验收基线是 **0.3.0-rc.1**；这一版把基线与验收证据推进到 **0.3.0-rc.2**（当前桌面端 `resources/app.asar`
的版本）。上游 `standard.patch.yml` 与 rc.1 逐字节一致，因此 preset 行与工具行为零变化；本版只同步兼容声明、CI pin 与文档/证据。

### 修复

- DSH 0.3.0-rc.2 适配：根包与面板清单的 `dsh.compatibility.dshReleases` 增加 `0.3.0-rc.2: compatible`，并在当前桌面端版本上通过引擎判定与全部守卫；`engines.dsh` 不变（`>=0.3.0-rc.1 <0.4.0-0`，同时覆盖 rc.1/rc.2）。

### 内部（不计入 GitHub Release 说明）

- 预设头部 `# Baseline:` 改为 0.3.0-rc.2；上游 `standard` 未变，行清单零改动，生成器只更新 `order: 6` 的基线注释并重生成 `cordis.patch.yml`。
- CI（`test.yml` / `release.yml`）harness pin 从 `0.3.0-rc.1` 提到 `0.3.0-rc.2`；`docs/store-evidence.md` 的声明块、版本表与环境表补 rc.2，`docs/roadmap.md`、`docs/history.md`、`docs/maintainer.md`、`docs/change-process.md` 与 `docs/workflow.md` 的基线/版本说明同步。
- 面板包不做版本 bump（`lib/client.js` 未变，遵循独立版本线规则）；如果要在 npm 上面板包自身的清单也带上 rc.2 声明，需要另行提高面板包版本。本次不发布。

### 验收（本机 0.3.0-rc.2：桌面版 `app.asar`）

- 桌面版 `resources/app.asar`（`@deepseek-ai/dsh-desktop-runtime` 0.3.0-rc.2，Electron 44.11.5 / Node 24.22.3）：
  `build/check.mjs --strict` PASS；`test/contract.mjs` 17/17；`test/preset-health.mjs`（31 行展开、零漂移、order 6 无撞号、两份清单声明 compatible）通过；`test/drift-probe.mjs`（17 个突变全部抓到）通过；`test/client-mount.mjs --profile desktop` 通过；`test/smoke.mjs`（72 工具）、`test/prompt.mjs`、`test/benchmark-profile.mjs` 与 `benchmark/run.mjs --offline`（73 题）通过。
- `npm test` 的其余套件（`client`、`panel-render`、`map-card`、`svgpng`、`svgio`、`charts`、`structure`、`benchmark-score` / `coverage` / `changed`）与 `npm run test:release`（13 项）全绿。DSH 依赖套件通过 `ELECTRON_RUN_AS_NODE=1` 的桌面运行时执行；`test/release.mjs` 经 `npm run test:release` 运行以保留 npm 版本探测所需的派生环境。
- 未重跑一次性 Profile 的 npm 安装 / 启动 / 卸载流程，也未做真实 UI 点击验收；本次没有工具行为变化，不需要新增 benchmark 题或真实模型评测。

---
## [0.28.3] — 2026-12-13（DSH 0.3.0-rc.1 适配：被拒装修复、preset 跟上游两行、order 5→6、守卫跟宿主搬家）

**工具数 72 不变，benchmark 73 题不变；面板包仍为 0.1.18（`lib/client.js` 字节未变，两条版本线各自独立）。**
0.28.2 的验收基线是 **0.2.3-alpha.2**；这一版把基线推到 **0.3.0-rc.1**（当前桌面端 `resources/app.asar`
的版本），并在**桌面版 `app.asar`** 与 npm `@deepseek-ai/dsh@0.3.0-rc.1` 两份安装上重跑了整套守卫。

### 修复

- 在 DSH 0.3.0-rc.1 上不再被宿主跳过：`engines.dsh` 提到 `>=0.3.0-rc.1 <0.4.0-0`，两份清单把该版本登记为 `compatible`（此前 bundle 以 `incompatible-version` 被拒，molbio 工具与两个右栏 tab 都不出现）。
- `molbio-lab` 模式跟上上游 0.3.0-rc.1 的两行变更：`tool-office` → `tool-document`（`@deepseek-ai/dsh-tool-document`），`tool-fs` 去掉 `applyPatch: false`（未设时跟随 `edit`，模型因此重新看到 `apply_patch`）。
- 预设 `order` 由 5 改为 6：上游新增 `chat` 预设占用 2 后，5 与内置 `cordis` 撞号，选择器顺序会退化成字母序。
- 卡片与右侧边栏的两个座位在 0.3.0-rc.1 上仍按契约挂载：宿主把 `SlotCore` 与 `standardHookPropName` 搬进了 `dsh-client-ui-slots` 等客户端包，契约守卫改读新位置；工具投影搬进 `dsh-tools` 的共享 chunk，卡片投影断言改读全部模块。

### 内部（不计入 GitHub Release 说明）

- `test/contract.mjs` 四处证据位置更新：slot 服务改在「Web shell bundle + `ui-slots` / `ui-renderer` / `ui-session` 客户端包」中联合查找；`dsh-tools` 改为读 `lib/**/*.js`；fs 缝断言由「不能写二进制」翻转为「0.3.0-rc.1 新增 `writeBytes`、底座默认仍拒绝」，并补四条突变实验（fs 两条、hook 规则两条），按规则 9 证明放宽后的守卫仍会失败。
- **`png_path` 重新可行但本版不做**：`dsh-fs` 的缝新增 `writeBytes` 且 `dsh-fs-local` 已落地，v18 选附件通路的理由消失。新增参数属于新能力（要补工具级用例与 benchmark 题），按规则 6 不在纯适配版做；已记入 [roadmap](docs/roadmap.md) 与 [rules.md](docs/rules.md) §5。
- CI（`test.yml` / `release.yml`）的 harness pin 由 `0.2.3-alpha.2` 提到 **`0.3.0-rc.1`**；`docs/store-evidence.md` 的声明块、版本表（含 0.3.0-rc.1 一行与全部旧版本下调为 `unknown` 的理由）与环境表同步；preset 头部 `# Baseline:` 与上游 sha / 尺寸更新（7247 B，`c218f397…`）。

### 验收（本机 0.3.0-rc.1：桌面版 `app.asar` + npm 安装）

- 桌面版 `resources/app.asar`（`@deepseek-ai/dsh-desktop-runtime` 0.3.0-rc.1，Electron 44.11.5 / Node 24.22.3）：
  用 `ELECTRON_RUN_AS_NODE=1` + `--dsh app.asar/dsh` 直接对 asar 跑守卫——`contract` 17/17、
  `preset-health`（31 行展开、零漂移、order 6 无撞号、两份清单声明 compatible）、`drift-probe`
  （17 个突变全抓到）、`client-mount`、`smoke`（72 工具）全绿。两份安装的上游 `standard.patch.yml`
  逐字节一致（7247 B，sha256 `C218F397…`）。
- npm 安装 `@deepseek-ai/dsh@0.3.0-rc.1` 上：`client`、`panel-render`、`map-card`、`svgpng`、`svgio`、
  `charts`、`structure`、`prompt`（5917 字符 / 72 工具 / 5 条不变量 + 5 个突变）、`benchmark-profile`、
  `benchmark-coverage`（72/72）、`bench:offline`（73 题）全绿；`build/check.mjs --strict` PASS。
- `test/release.mjs` 在 DSH 沙箱内会因管道捕获子进程得到 `EPERM`（已知坑 2），与本版改动无关；
  发布前应在普通终端跑 `npm run test:release`。

---
## [0.28.2] — 2026-12-04（审计修复 + 参数校验收紧 + 发布流程门禁）

**工具数 72 不变，benchmark 73 题不变；面板包 0.1.17 → 0.1.18**（浏览器半包含同一批修复，
两个 npm 条目在同一个 tag 下发布）。这一版来自一次全面审计：修掉 10 类会给出错误结果或崩溃的缺陷，
把"拼错参数照常成功"从结构上根除，并给仓库装上了提交前门禁。

### 修复

- `molbio_parse_genbank`：折行的 `join()` location 不再被截断，超大 `join()` 不再 `RangeError`。
- `molbio_batch_analyze`：1 Mb 基因组的 ORF 汇总不再崩溃；glob 匹配改为线性，异常 `*` 模式不再挂起。
- `molbio_pcr_simulate`：环状模板不再重复报同一位点/同一条带；全长产物序列不再被截断；候选过多时明确标记 `truncated`。
- `molbio_fasta_fastq`：FASTA 中 `;` 开头的注释行不再被拼进序列，长度与 GC% 不再错。
- `molbio_design_taqman`：不再推荐含 `N` 的探针（此类探针无法订购）。
- 参数校验：未声明的参数直接报错并列出合法参数名；数值 enum 与嵌套对象同样校验。
- 安全：自动打开图片只接受 `.svg`/HTML 白名单扩展名；论文链接只放行 `http(s)://`。
- 网络与服务不可用不再报成参数错误，模型不会为此反复改参数重试。
- `attach_image` 只给开关、没给路径时返回 `image_note`；`molbio_signal_peptide` 的失败原因出现在文本里。

### 内部（不计入 GitHub Release 说明）

- 新增 `docs/change-process.md`（变更 SOP）；审计记录当时保存在 `docs/audit-2026-12.md`（后续整理已并入 roadmap/history）。
- 新增 `build/check.mjs` 预检门禁：文档计数、benchmark 任务名、构建产物、版本/CHANGELOG、
  Release 正文格式、git 隐形改动、DSH 基线；并入 `npm test` 与 CI。
- 真实模型 benchmark 明确为**按需**（仅新增/优化工具时），常规门禁只跑零成本的 `bench:offline`。
- GitHub Release 正文改为只取 `### 新增工具` / `### 修复` 的顶层条目，不再附安装说明与链接。
- 文档计数（64→72、65→73）、版本号、兼容性声明与 `.gitignore` 全部对齐；审计基线 DSH 0.2.3-alpha.2。

---

## [0.28.1] — 2026-12-01（提示面受测化 + 文件输入收敛 + 判分口径修正）

**工具数 72 不变，benchmark 73 题不变。** 这一版全部是 0.28.0 之后的提示词与工具接口修复：`prompt` 面
第一次成为受测产物，四个工具补齐了文件输入/输出边界，三处 benchmark 判分口径被修正。没有新增工具，
`engines`、preset 行清单与面板包均未改。

### 修复

- `molbio_parse_genbank` 支持 `path` 文件输入，不再要求把序列重打一遍。
- `molbio_align` 支持 `path1`/`path2`，并识别 FASTA / GenBank / SnapGene。
- `molbio_editing_outcome` 的 `paths` 支持多记录 FASTA。
- `molbio_pcr_simulate` 对 5' 克隆尾给出明确诊断，不再报假的 `no product`。
- `molbio_verify_sanger` 对长 trace 与局部比对窗给出 PARTIAL 与改用建议。
- `molbio_enzyme_lookup` 新增 `only_cutting`；`molbio_restriction_sites` 的 `common` 默认只列真正切开的酶。
- `molbio_conservation` 的超长错误信息指向 `molbio_align`。
- `molbio_clone_primers` 明确反向引物结合段的订购方向。
- 提示段重写并纳入测试：预算、行宽、无版本标记、覆盖与去重五条不变量。

### 1. 提示面（prompt）受测化

- **`PROMPT_SECTION` 重写**：按问题路由（72 个工具全覆盖）+ 8 条硬规则 + 5 条约定；删掉 `(v19)`/`(v28)`
  之类版本标记与重复段落；11,185 → 5,813 字符（预算 6,000），最长行 1,408 → 364 字符。
- **新增 `test/prompt.mjs`**：段落预算 / 单行宽度 / 无版本标记 / 工具覆盖（双向）/ 与工具描述 ≥60 字符
  逐字去重，五个不变量 + 五个突变实验（规则 9：守卫必须被证明会失败），已并入 `npm test`。
- **描述去重与行为指引**：跨描述 ≥70 字符逐字重合 11 对 → 0 对；同时补进"一次调用拿全"、"报数而不只是
  报路径"、"不要用 translate/脚本复核工具已算过的结果"等指引。

### 2. 工具接口修复（来自 4 轮全量 benchmark 的逐题会话复盘）

- **`molbio_parse_genbank` 新增 `path`**：此前只收内联文本，逼模型读文件再重打，实测产生 3163 bp 的转录错误
  并丢失 `complement()`；现在与 `molbio_parse_snapgene` 一样直接吃文件。
- **`molbio_align` 新增 `path1`/`path2`**，并识别 FASTA / GenBank（`LOCUS`）/ SnapGene `.dna`：两条长序列的
  一致性比对从「extract_region ×4 + pwsh 比字符串」收敛为一次调用。
- **`molbio_editing_outcome` 的 `paths` 支持多记录 FASTA**：此前会把整份 `reads.fa` 当成单条 trace 拒绝
  （`a trace is a single read`）。
- **`molbio_pcr_simulate`** 对 5' 克隆尾给出明确诊断（整条引物匹配、尾不退火），描述同步；克隆引物设计后
  的"验证"不再显示成假的 `no product`。
- **`molbio_verify_sanger`**：trace 长于参考直接拒绝；比对窗小于参考全长时输出 **PARTIAL** 说明；等长时
  提示改用 `molbio_align`（此前 1221/3162 bp 的局部窗口会报 `verdict: match`）。
- **`molbio_conservation`** 超 3000 bp 的错误信息指向 `molbio_align`。
- **`molbio_enzyme_lookup` 新增 `only_cutting`**。
- **`molbio_restriction_sites`**：`enzymes: ["common"]` 默认只列真正切开的酶（`only_cutting: false` 可看全表），
  103 个酶的刷屏消失；`test/smoke.mjs` 的契约断言同步覆盖两种模式。
- **`molbio_clone_primers`** 渲染明确反向引物的"3' 结合段以订购方向给出"，避免把模板互补序列当引物。

### 3. benchmark 与判分口径

- **`editing-outcome` 改用 `reads.fa` fixture**：高重复的 96-mer 不再内联在指令里（序列上移到
  `benchmark/sequences.mjs` 单一来源），从结构上消除转录误差。
- **`taqman-assay` 不再钉死 #1 探针**：该探针只有 +0.44 °C 余量，与题面"probe 至少高出几度"自相矛盾；
  模型改推一个真正达标的 assay 是正确行为。
- **`methylation-block` / `fastq-trim`** 的判分正则接受等价表述（`usable`、表格形式的 "Reads 4 → 3"）。
- **`benchmark/profile.mjs` 修复**：`yaml.dump`/`schema` 未定义导致 profile 生成直接崩溃；`loaderYaml` 现在
  同时提供 `dump`（js-yaml + Include 的 `entryListSchema`，能往返 `!!js`）。

### 4. 实测（单模型单日，样本不是保证）

- 全量 73 题：**工具调用 257 → 217（重复调用 67 → 35）**，12.50M → 11.66M token；
  `genbank-parse` 14 次/93.9s → **3 次/14.4s**，`clone-primers` 6 → 3 次，`intron-qpcr` 71 → 19s，
  `multiplex-panel` 23 → 6 次，`codon-optimize` 16 → 4 次，`editing-outcome` 83 → 34s。
- 保留一处真实模型失败：`restraint-simple-math`（10 µL × 50 mM / 500 µL 被模型算成 0.5 mM，正确是 1 mM）——
  这是模型口算错误，不用提示词修饰。

### 5. 文档

- `docs/rules.md` 新增规则 10：提示面（段落 + 工具描述）是受测产物，有预算、覆盖与去重三条不变量。
- 根包 `0.28.0 → 0.28.1`；面板包保持 `0.1.17`。

---
## [0.28.0] — 2026-11-26（蛋白注释 + 格式互操作 + 测序判读：survey #13/#14/#21/#10/#27/#31）

**工具数 65 → 72，benchmark 66 → 73 题（72/72 覆盖）。** 这一版把三条候选线一次做完：蛋白注释、
注释格式与序列编辑、Sanger 读段判读。上游没有可跟的版本（`0.2.3-alpha.2` 仍是 npm `alpha` 的最新，
`latest`/`next` 仍是 `0.2.2-rc.5`），所以这一版全部是工具行为，`dshReleases` / `engines` / preset 行清单
都没有改。

### 1. 蛋白注释（#13 / #21 / #14）

- **`molbio_protein_features`**（#13）：PTM 基序扫描（N-糖基化 N-{P}-[S/T]、C-甘露糖基化 W-x-x-W、
  N-端肉豆蔻酰化、SUMO 化 ψKxE、PKA R-R-x-[S/T]、CK2 [S/T]-x-x-[D/E]、脯氨酸导向 [S/T]-P）、
  SEG 风格的熵窗口低复杂度区、芳香性与 Guruprasad 不稳定指数（>40 报 `unstable`）。
- **`molbio_signal_peptide`**（#21）：von Heijne 1986 的 −13..+2 位置权重（真核 / 革兰阴性两套，
  与 EMBOSS sigcleave 的 `log(count/expected)` 构造一致），给出最佳切割位点、信号肽、候选切割位点，
  以及**与 `molbio_hydropathy_plot` 同一窗口/阈值**的候选跨膜段；附一张分数曲线 SVG。
  只扫描 N 端前 50 个残基（`max_cleavage` 可调），避免把中段偶然高分读成信号肽。
- **`molbio_antigenicity`**（#14）：Kolaskar–Tongaonkar 1990 的 7-mer A(p) 倾向，按“全蛋白均值 / 1.0”
  选位点、连续 ≥6 个残基成区；同时报 Parker 亲水性、Emini 可及性与 Vihinen 柔性的**区间均值**，
  不合成单一分数。
- **表格来源与验证**：DIWV（20×20）、Parker/Emini/Vihinen（各 20）转录自 Biopython 1.88
  `ProtParamData.py`（BSD-3，Guruprasad 1990 的参考实现）；A(p) 与两套信号肽计数转录自
  EMBOSS 6.6.0 的 `data/Eantigenic.dat`、`data/Esig.euk`、`data/Esig.pro`。所有值都在源码注释里
  注明出处，测试用可手算的已知值钉住（`AAAA` 的不稳定指数 7.5、20×A 的 A(p) 区间 4-17、
  胰岛素原信号肽切割位点 24、绿色荧光蛋白片段不报信号肽）。

### 2. 注释格式与序列编辑（#10）

- **`molbio_feature_export`**：把 `.dna`/`.gb` 或内联序列 + features 导出为 **GFF3（1-based inclusive）**、
  **BED（0-based half-open）**或 CSV，并在输出里写明用的是哪套坐标；`location` 原样保留，
  多段特征按外边界导出并给出提示。**CDS phase 不计算**（没有建模转录本阅读框），列写 `.`，
  而不是猜一个看起来合理的数。写文件仍走 `ctx.fs` + `sandboxPolicy`。
- **`molbio_sequence_edit`**：rotate / insert / delete / replace / split / join（可带精确 overlap 校验）。
  坐标统一 1-based inclusive；`insert.position` / `split.position` 是“保留在前面的碱基数”。
  **不重映射特征坐标**，输出里明确提示：编辑移动了注释就要重新导出。

### 3. Sanger 读段判读（#27 / #31）

- **`molbio_sanger_assemble`**（#27）：1–24 条 `.ab1`/`.seq`/`.fasta` 或内联 reads 的贪心 overlap-layout
  组装；每条读两种朝向都试，按“overlap − 2×mismatch”选最优；Phred 末端修剪；每次放置后用
  **质量加权共识**重建 contig；报每条读的位置/朝向/overlap、覆盖度、冲突与未放置读；
  可选精确 end-overlap 环化。文本写明它不是基因组组装器，也不合并 paired-end。
- **`molbio_editing_outcome`**（#31）：每条读两向比对参考（环状参考按加倍处理），按**精确变异签名**
  聚类成等位基因，报频率与 CDS 内的蛋白效应（wild_type / silent / missense / nonsense / frameshift /
  in_frame_indel / outside_cds）。频率是**已比对 reads 的比例**，不是 TIDE 的峰分解。
  **两条边界**：identity 之外还要求至少比对到读长的一半（最少 20 bp），否则一段偶然的短局部匹配
  会被误收成等位基因；indel 的移码判定用**净长度变化**，所以被比对拆成两段的 3 bp 缺失仍判 in-frame。

### 4. 测试、benchmark 与守卫

- `test/smoke.mjs`：新增 7 个工具的已知值/边界/错误路径断言（基序正负例、低复杂度、截断、
  信号肽阳性/阴性、跨膜段、A(p) 手算值、GFF3/BED/CSV 三套坐标、旋转/插入/删除/替换/拆分/合并、
  三读组装与未放置读、四读等位基因聚类与 A2T/in-frame 判定）；工具数断言 65 → 72。
- 图片工具 17 → 18（`molbio_signal_peptide`）；`test/contract.mjs` 同步；`test/svgpng.mjs` 的
  样本集加入信号肽曲线，仍然证明 `unsupported` / `missing_glyphs` 为空。
- benchmark：新增 `protein-features`、`signal-peptide`、`antigenicity`、`feature-export`、
  `sequence-edit`、`sanger-assemble`、`editing-outcome` 七条 full 档任务（`tasks/10-v28.json`），
  并加到 `benchmark/verifications.mjs`；`bench --offline` 73 题全绿，`benchmark-coverage` 72/72。
  可复现的输入记录在 `benchmark/_probe-v28.mjs`。
- **首次真实模型跑后的可用性修正（editing-outcome）**：第一跑用了 10 次工具调用 / 107 s——模型把 96 bp
  参考抄成了 93 bp 的 read，随后逐条重试、用 shell 核对长度、再用 `translate` 复核。据此把工具描述
  改成“一次调用传全部 reads、`reference` 是完整分子而不是 CDS 或 read、不要在 shell/translate 里重算”，
  并在结果里增加“没有任何 read 与参考完全一致”的诊断（全编辑样本也会触发，所以是提示而非报错）。
  同题重跑：**27 s / 4 次调用 / 180,845 tokens，仍 PASS**。
- `test/benchmark-profile.mjs` 的 headless profile 现为 14 行 / 72 工具。

### 5. 文档与版本

- README 的工具表/计数、`preset.yml` 描述、`agent.cordis.yml` 注释、`cordis.patch.yml`（重新生成）、
  `docs/maintainer.md`、`docs/roadmap.md`、`docs/capability-gap-survey.md` 同步到 72 工具 / 73 题。
- 根包 `0.27.1 → 0.28.0`；面板包保持 `0.1.17`：三个新模块只在宿主半，
  `lib/client.js` 字节未变（与 0.27.0 因 `lib.mjs` 进浏览器半而 bump 的情形不同）。

### 6. 验收（本机 0.2.3-alpha.2 桌面版 `app.asar`）

- `smoke`（72 工具）、`svgpng`（23）、`svgio`、`charts`、`structure`、`client`、`panel-render`、
  `map-card`、`client-mount`、`contract`（17）、`drift-probe`（17 个突变）、`preset-health`（31 行）、
  `benchmark-profile`（72 工具）、`benchmark-score`、`benchmark-coverage`（72/72、73 题）、
  `bench --offline`（73 题）全部通过。
- `test/release.mjs` **13 项全绿**（npm 11.20.0，满足可信发布下限 11.5.1）；
  `build/release-preflight.mjs --tag v0.28.0` 通过（根包 0.28.0 待发布，面板 0.1.17 已发布且字节一致）。
  注意：npm 版本探测在 DSH 沙箱内会因管道捕获子进程而返回 `EPERM`，发布守卫应在沙箱外跑；
  本版验收时已在沙箱外实跑。
## [0.27.1] — 2026-11-24（DSH 0.2.3-alpha.2 适配：面板改读 workingDirectory projection 并修正 workspaceFiles 首参、守卫换用 Include 解析器、preset 跟上游两行）

**工具数不变（65），benchmark 不变（66 题）。** 0.25.3 的验收基线是 **0.2.2-rc.5**；这一版把基线推到
**0.2.3-alpha.2**，并在本机桌面版 `app.asar` 上重跑了整套守卫。上游在 rc.5 之后改了三处本包依赖的东西。

### 1. 上游变化（0.2.3-alpha.2）

- 桌面端 `@deepseek-ai/dsh-desktop-runtime` 为 0.2.3-alpha.2（Electron 44.11.5 / Node 24.22.3；Node
  下限随 0.2.3-alpha.1 提到 24.22.3，本机恰好等于该值）。
- `standard.patch.yml` 变为 7363 B、sha256 `57c14c30…`，与本包基线相比只有两处：新增 `tool-cordis`
  行，`tool-plugin-manager` 改为 `disabled: !!js "!ctx.get('profileContext')"`（profile 里实际启用）。
- `@deepseek-ai/cordis-plugin-include` 改用 `yaml` 包并导出 `parseEntryYaml`/`stringifyEntryYaml`；
  `js-yaml` 与 `entryListSchema` 不再随宿主提供。
- 会话目录移入 Session projection：官方 `ui-sidebar-files` / `ui-workspace` 统一用
  `selectSessionDirectory()`，读 `projectionsBySession…workingDirectory` →
  `byId…projectionValues.workingDirectory` → `byId…cwd`。

### 2. 面板：工作区根目录按官方顺序读取

- `build/panel-core.mjs` 新增 `selectSessionDirectory(state, sessionId)`，Molbio 与 Papers 两个正文都改用它。
  旧版 DSH 上没有 projection 时仍回退到 `cwd`，因此 `engines` 覆盖的旧版本不受影响；空字符串按“无根目录”处理，
  与面板的 `cwd === undefined` 加载态一致。
- `test/client.mjs` 增加四条优先级/回退断言；`test/contract.mjs` 的官方先例断言改为检查
  `selectSessionDirectory` + `projectionsBySession` + `projectionValues`（旧的 `byId…cwd` 断言已删除）。

### 3. 面板：workspaceFiles 首参 + 命名空间注入修正（.fasta/.pdb/.cif 一个都列不出来的根因）

- 宿主的 `workspaceFiles.list/read/readBytes` 首个参数是 **SessionId `lookup`**
  （`workspaceFileScopeId`，strict `{type:'string'}` codec），由网关在服务端解析成会话的 workspace
  scope；官方 `ui-sidebar-files` / `ui-sidebar-documentpreview` 都直接传 `sessionId` 字符串。
- 面板此前传的是 `{ sessionId }` 对象（自首个客户端提交 a478dbf 起），网关在参数解码阶段就拒绝，
  于是**目录列举与文件读取全部失败**：列表只剩 “No .dna / .gb / … files”，与文件扩展名无关
  （`.fasta`→alignment、`.pdb/.cif`→structure 的映射本身是对的）。
- `build/client-entry.mjs`（`listDirectory`、`readBytes`）与 `build/panel-core.mjs`
  （`readWorkspaceText`）改为传裸 `sessionId`；同时删掉早已不可达的 `readAll` 兼容分支
  （0.1.7-alpha.1 起宿主只提供 `readBytes`）。
- 守卫：`test/panel-render.mjs` 的 Remote 桩现在**断言首参是字符串**（传对象即抛）；
  `test/contract.mjs` 按 `list(sessionId, path, signal)` 等实参形态断言，并新增
  “任何 workspaceFiles 调用都不得传 `{ sessionId }`”的反向断言。
- 同一处的第二个问题：`remote.workspaceFiles` 是**命名空间子服务**，官方每个消费者都在 `inject` 里
  显式声明它（`ui-sidebar-files` / `ui-sidebar-documentpreview` / `ui-reference` / `ui-open-in-app`，
  rc.3 起即如此），本包此前只声明了 `remote`。客户端的 `inject` 现为
  `['slots','sidebarRightTabs','remote','remote.workspaceFiles']`。
- 列表不再阻塞在 store 的 `cwd` 上：取不到 `cwd` 时用工作区相对路径 `'.'`（宿主按会话 workspace root
  解析），读取用同一前缀的相对路径；列表头显示实际目录与可打开文件数。这样“等待工作区”与“没有文件”
  不再长得一样，也修掉了快照晚到/缺 `cwd` 时空列表的问题。`test/panel-render.mjs` 新增
  “无 cwd 仍列出根目录”用例。

### 4. preset：跟上游两行

- 补 `tool-cordis`（`@deepseek-ai/dsh-tool-cordis`，位于 `tool-web` 与 `present` 之间）。
- `tool-plugin-manager` 由硬 `disabled: true` 改为上游同款条件禁用。
- 生成物 `cordis.patch.yml` 由 `build/preset-patch.mjs` 重新生成；`preset-health` 的漂移输出回到零。

### 5. 守卫：按宿主自己的方言解析补丁

- `benchmark/harness.mjs` 的 `loaderYaml()` 现在优先用宿主 Include 的 `parseEntryYaml`，仅在旧宿主上
  回退到 `js-yaml` + `entryListSchema`；`readComposition()` 与 `benchmark/profile.mjs` 的两处调用点随之改。
  `test/client-mount.mjs` 里重复的那份旧读取器也删掉，改为调用 `readComposition()`。
- 在此之前，`preset-health` 与 `client-mount` 在 0.2.3-alpha.2 上会直接抛
  `YAMLException: unknown tag !!js`——不是组合有问题，而是读取器还停在旧引擎上。
- `benchmark/profile.mjs` 的 `resolveDisabled()` 认识 `!ctx.get('profileContext')`（benchmark 生成的是真 profile，
  按启用处理），并把 `tool-plugin-manager` 加进 `SKIPPED_ROWS`（管理型工具，一次性任务用不到）。

### 6. 声明与版本

- 两个包的 `dsh.compatibility.dshReleases` 增加 `"0.2.3-alpha.2": "compatible"`；`engines.dsh` 不变
  （`>=0.2.1-rc.2 <0.3.0-0`，宿主按 `includePrerelease` 匹配，实测两份清单均被接受）。
- 根包 `0.27.0 → 0.27.1`；面板包 `0.1.16 → 0.1.17`——`lib/client.js` 的字节变了，发布守卫要求面板
  独立 bump。两份 `lib/client.js` 已重建（499.8 KB）。

### 7. 验收（本机 0.2.3-alpha.2 桌面版 `app.asar`）

- `contract` 17/17、`preset-health`（31 行展开）、`drift-probe`（17 个突变全抓到）、`client-mount`
  （214 行、83 个 client 行）、`smoke`（65 工具）、`client`、`panel-render`、`map-card`、`benchmark-profile`、
  `benchmark-score`、`benchmark-coverage`（65/65）、`bench:offline`（66 题）全部通过。
  面板 Remote 桩的字符串断言与 contract 的实参断言覆盖了两个方向：传错类型即失败。
- 额外静态核对：宿主 `evaluatePluginCompatibility()` 对两份清单都返回接受；65 个工具的
  parameters / output schema 全部通过 `dsh-tools` 的 `assertObjectJsonSchema` /
  `assertSupportedJsonSchema`。

### 8. 面板：单序列 FASTA 直接显示 + 比对结果可缩放

- **单条序列不比对**：`parseAlignmentFile()` 过去对任何 FASTA 都跑 `progressiveAlign`，且不足 2 条直接抛错。
  现在 1 条时返回 `{ rows, single: true }`（不再比对），面板用 `sequenceText()` 按 60 字符换行、
  保留 `>id` 头，以等宽文本显示；空文件仍明确报错。
- **比对按自然宽度绘制并可缩放**：logo SVG 不再被 `max-width:100%` 压进面板，而是放进可横向滚动的
  容器、以渲染器自己的像素宽度显示；新增 − / + / 100% 三个控件（10%–800%，每步 ×1.25），缩放只改
  已追加 SVG 的 `width`/`height`，不重新计算比对。换文件时缩放复位。
- 测试：`test/client.mjs` 覆盖单序列记录、`sequenceText()` 换行与空文件报错；`test/panel-render.mjs`
  覆盖“单序列打印为文本、无缩放控件”与“点 + 后 SVG 宽度变大、显示 125%”，DOM 桩会记录
  `setAttribute`，不再吞掉缩放。

### 9. 面板：非核苷酸 FASTA 不再被当成 DNA 比对

- **根因**：`parseAlignmentFile()` 把 FASTA 行直接交给 DNA 比对器，绕过了 `normalizeMsaSequence()` 的字母校验。
  蛋白序列里不在 IUPAC 表中的字母（E/F/I/L/P/Q…）在比对器的符号表里没有下标、却在 `residues` 里被计数；
  logo 再把它们当“未知字符”跳过并计成 gap —— 于是一张大部分列空白、少量列报 2 bits 的“怪图”就出来了。
- 现在先判定字母表：任一行出现非 IUPAC 核苷酸字母即按**蛋白/非核苷酸**处理，返回 `protein: true`；
  面板显示 `not nucleotide` + 说明 + 换行后的原始序列文本，**不比对、不画 logo、不给缩放控件**。
- 顺带修掉两个会改变结果的相关缺陷：
  - **小写 FASTA** 先 `normalizeMsaSequence()` 再比对（旧路径把 `acgt` 当未知字母，比出一个任意结果）；
  - **预比对 FASTA**（行内含 `-`/`.`）用 `normalizeAlignedRow()` 按原样接受、要求等长，不再二次比对。
- `columnComposition()` 的**全 gap 列**改为 `information = 0`（模块文档一直这么承诺；旧代码返回 2 bits 却不画字母）。
  正常的 DNA 多序列比对输出不受影响。
- 测试：`test/client.mjs` 覆盖蛋白、小写、预比对、全 gap 列；`test/panel-render.mjs` 覆盖蛋白文件显示文本与
  “NOT aligned”提示、无缩放控件。

### 10. Papers 面板：`range` 参数与库路径修正

- **range 参数**：`readWorkspaceText()` 原先把 `workspaceFiles.read(sessionId, path, undefined, signal)` 的第三个参数传成
  `undefined`，而宿主的 `read()` 直接解构 `range.offset` —— 这一调用必然抛
  “Cannot read properties of undefined (reading 'offset')”，Papers tab 从来读不到库。现在传 `{}`（宿主取默认页），
  并在响应的 `eof === false` 时明确报“超过一页”，不再把截断的 JSON 报成“不是合法 JSON”。
- **库路径**：工具写库用 `papers.mjs` 的 `workspaceFilePath()`，基准是 **workspace root**（沙箱根）；面板却拼
  `cwd/papers.json`。在 worktree/附加工作区这类 `cwd ≠ workspaceRoot` 的会话里，两者指向不同文件。现在面板直接用
  工作区相对路径 `papers.json`，与工具同源；`useSessions` 仍留在正文签名里（slot 契约会检查）。
- **其余参数审计**：`credentials.describe([ref])` 与宿主 descriptor 的 `refs: string[]` 一致；`remote.$on` 是客户端
  Remote 的正式事件 API（多个官方包在用）；`remote.workspaceFiles` 子服务注入已在第 3 节补上。Papers 不列目录，
  所以没有 Molbio 那种“列目录首参”问题。
- 测试：`test/client.mjs` 断言 `read` 的 range 是对象、截断页报错；`test/panel-render.mjs` 的 Remote 桩对 range 做
  断言，Papers 用例改用工作区相对库路径。

### 11. CI 与发布

- `.github/workflows/test.yml` 与 `release.yml` 的 harness pin 由 `0.2.2-rc.5` 提到 **`0.2.3-alpha.2`**
  （已确认该版本在 npm 上存在；Node 注释同步为桌面版内嵌的 24.22.3）。不换 pin 的话，CI 会拿 rc.5 的
  `standard` 与新版 preset 对比，把 `tool-cordis` 判成多出来的行。
- 发布前本地已跑：`test/release.mjs`（13 项）、`release-preflight.mjs --tag v0.27.1`、以及针对
  0.2.3-alpha.2 桌面版 `app.asar` 的全部守卫；两份 `lib/client.js` 与 `cordis.patch.yml` 均通过 `--check`。
## [0.27.0] — 2026-11-22（molbio_duplex_thermo：双链热力学，survey #9）

**工具数 64 → 65，benchmark 65 → 66 题（65/65 覆盖）。** 候选池里排序第 9 的"双链热力学扩展"：
引物/探针工具一直只报 Tm，用户问"这条探针的 ΔG 是多少、有没有发夹/二聚体"时没有工具可答。

### 1. 新工具 `molbio_duplex_thermo`

- 对一条 DNA 寡核苷酸给出 **ΔH（kcal/mol）、ΔS（cal/mol·K，原始与盐校正）、ΔG°37、Tm**，
  参数与 `molbio_primer_tm` / `molbio_primer_check` **同一套**（SantaLucia 1998 NN、
  von Ahsen 2001 Mg 当量 + 盐校正）——`test/smoke.mjs` 断言同一序列在同一条件下两个工具的
  Tm **逐位相等**。
- 附带 Primer3 同款结构检查：3' 端稳定性 ΔG、发夹（3–8 bp stem / 3–10 nt loop，按 Tm 排序）、
  自二聚体，以及给出 `partner` 时的异源二聚体 Tm（any / 3'-end）。
- **错配双链被拒绝，而不是估算**：`partner` 不是精确反向互补时报出错配位置并抛
  `MolbioInputError`。Allawi/SantaLucia 的错配参数集不在这套实现里，用 Watson–Crick 参数硬算
  会得到一个"看起来合理、实际差几 kcal/mol"的数——这比不给答案更糟。IUPAC 简并码同理拒绝。
- 条件旋钮：`na_mm` / `mg_mm` / `dntp_mm` / `oligo_nm` / `hairpins`（0 关闭结构扫描），全部范围校验。

### 2. 实现

- `lib.mjs`：把原来只服务于 `primerTm` 的 NN 计算提成导出的 `duplexThermodynamics()`；
  `primerTm` 变成它的四舍五入包装，**已发布数值零变化**（既有 Tm 断言未改）。
- 新模块 `thermo.mjs`：输入校验、partner 精确性检查、发夹/二聚体汇总。
- `index.mjs`：注册 `molbio_duplex_thermo`（第 65 个工具），并在 system prompt 的引物段点名。

### 3. 测试、benchmark 与文档

- `test/smoke.mjs`：Tm 一致性、ΔG/ΔH/ΔS 符号、盐校正、partner 通路、错配/简并码/参数越界拒绝、
  渲染文本。
- benchmark 新任务 `duplex-thermo`（full 档，6 条 tool 断言）：66 题、覆盖 65/65。
- preset 与 README 的工具数同步 65；`benchmark-profile` 的 preset 工具数守卫随之为
  13 rows / 65 tools。
- 根包 `0.26.0 → 0.27.0`；面板包 `0.1.15 → 0.1.16`——`lib.mjs` 在浏览器半里，提取
  `duplexThermodynamics()` 改变了打包产物，两份 `lib/client.js` 已重建。

## [0.26.0] — 2026-11-22（PubMed key 常驻标志：Papers 徽标 + 检索结果标注）

**工具数不变（64），行为只在"告知"层面变化。** 配了 NCBI API key 却看不出它是否生效，是这一版要修的
可用性问题：凭据只写在插件详情页的一行状态里，离开插件页就没有任何提示。

### 1. Papers 标签页的常驻徽标

Papers tab 顶部新增常驻状态徽标，直接读宿主凭据库（永不回显值）：

- 已配置 → 绿点 + `PubMed API key configured (source: …)`；
- 未配置 → 灰点 + `PubMed API key not configured in the credential store — environment keys still apply`；
- 读不到 → 红点 + `PubMed API key status unavailable`。

徽标订阅宿主的 `credentials/reference-updated`：在插件页、Settings 或 `.credentials.yaml` 里改动，
不需要重开标签页就刷新。实现上把状态放在模块级快照里（徽标是普通 DOM，因此不额外要求
`remote.credentials` 注入），由 `apply` 里唯一的 `ctx.inject(['remote.credentials'])` 喂养；
详情页的 Save / Remove 也会同步发布。

### 2. 检索结果写明凭据通道

`molbio_pubmed_search` 的渲染行把通道写出来：`via PubMed E-utilities (NCBI API key)` 或
`via web search (no NCBI API key)`。对话记录里也能看出这次调用是否用了 key，而不只是 "E-utilities"。

### 3. 详情页状态改成同款徽标

插件详情页的 `PubMed API key` 一节，状态行由纯文本改为带色点的徽标（文字不变），与 Papers tab 一致。

### 4. 测试与产物

- `test/panel-render.mjs`：新增徽标用例（配置态 → 绿点 + 来源；永不出现 key 值）。
- `test/client.mjs`：新增 `molbio panel: NCBI key status` 效果的断言。
- `lib/client.js` 与 `packages/molbio-panel/lib/client.js` 重新构建（485.1 KB）。
- 根包 `0.25.3 → 0.26.0`；面板包 `0.1.14 → 0.1.15`。

## [0.25.3] — 2026-11-22（DSH 0.2.2-rc.5 适配：上游 preset 未变，声明与版本跟进）

**工具数不变（64），benchmark 不变（65 题）。** 0.25.2 的验收基线是 **0.2.2-rc.3**；这一版把
基线推到 **0.2.2-rc.5**，并在本机桌面版 `app.asar` 上重跑了整套守卫。

### 1. rc.5 的上游 `standard` 与 rc.3 / rc.2 逐字节一致

桌面端 `@deepseek-ai/dsh-desktop-runtime` 为 0.2.2-rc.5（Electron 44.7.0 / Node 24.21.0），
内嵌 338 个 `@deepseek-ai/*` 包全部为 rc.5；`dsh-web-app/presets/standard.patch.yml` 仍是
**7286 B，sha256 `e40bb192…`**，因此 preset 行清单零改动：`preset-health` 30 行全绿，
`drift-probe` 的 17 个突变全部被抓到。`rc.4` 未在任何真实安装上运行过，故仍为 `unknown`。

### 2. 守卫直接跑在 rc.5 的 `resources/app.asar` 上

`contract` 17 / `preset-health` 30 行 / `drift-probe` 18 项 / `client-mount` / `smoke` 64 工具 /
`bench:offline` 65 题全部通过：
`ELECTRON_RUN_AS_NODE=1 "<安装目录>/DeepSeek Harness.exe" test/<guard>.mjs --dsh "<安装目录>/resources/app.asar/dsh"`。
宿主自身的 `evaluatePluginCompatibility()`（`includePrerelease: true`）对两份清单在 rc.5 上均返回接受，
`engines.dsh` 无需改动。

### 3. 声明与版本

- 两个包 `dshReleases` 增加 `0.2.2-rc.4: unknown` 与 `0.2.2-rc.5: compatible`；`engines.dsh` 不变。
- 根包 `0.25.2 → 0.25.3`；面板包 `0.1.13 → 0.1.14`（只改清单声明，`lib/client.js` 未变）。
- CI（`test.yml` / `release.yml`）钉的 `@deepseek-ai/dsh` 由 `0.2.2-rc.3` 提到 `0.2.2-rc.5`
  （registry 的 `latest` 与 `next` 均为 rc.5）。

## [0.25.2] — 2026-11-13（DSH 0.2.2-rc.3 适配：上游未变，声明与守卫跟进）

**工具数不变（64），benchmark 不变（65 题）。** 0.25.1 的验收基线是 **0.2.2-rc.2**；这一版把
基线推到 **0.2.2-rc.3**，并在本机桌面版 `app.asar` 上重跑了整套守卫。

### 1. rc.3 的上游 `standard` 与 rc.2 逐字节一致

桌面端 `@deepseek-ai/dsh-desktop` 与内嵌的 `dsh-desktop-runtime` 均为 0.2.2-rc.3（Electron
44.7.0 / Node 24.21.0）。上游 `dsh-web-app/presets/standard.patch.yml` 仍是 **7286 B，
sha256 `e40bb192…`**，与 rc.2 完全相同，因此 preset 行清单零改动：`preset-health` 30 行全绿，
`drift-probe` 的 17 个突变全部被抓到。

### 2. 守卫直接跑在 `resources/app.asar` 上

桌面运行时把包封在 asar 里，普通 Node 读不到。用
`ELECTRON_RUN_AS_NODE=1 "<安装目录>/DeepSeek Harness.exe" test/<guard> --dsh
"<安装目录>/resources/app.asar/dsh"` 即可让守卫读到真实的运行时：`contract` 17 /
`preset-health` 30 行 / `drift-probe` 18 项 / `client-mount` 全部通过。

### 3. 新增守卫：声明必须跟随实际安装的 harness

0.25.1 之前，`dshReleases` 少一个版本是**静默**的——没有测试读它，于是"装到了新版本却仍标
unknown"只能靠人发现（0.2.2-rc.3 就是这样发现的）。`test/preset-health.mjs` 现在把两份清单
（根包与面板包）的 `dshReleases[<已安装版本>]` 一起校验，必须为 `compatible`；
`drift-probe` 用"删掉条目"与"改成 unknown"两个突变证明它会失败。

### 4. 声明与版本

- 两个包 `dshReleases` 增加 `0.2.2-rc.3: compatible`；`engines.dsh` 不变。
- CI（`test.yml` / `release.yml`）钉 `@deepseek-ai/dsh@0.2.2-rc.3`。
- 根包 `0.25.1 → 0.25.2`；面板包 `0.1.12 → 0.1.13`（只改清单声明，`lib/client.js` 未变）。

## [0.25.1] — 2026-11-12（DSH 0.2.2-rc.2 适配：preset 吸收三处上游变更；契约守卫兼容压缩产物）

**工具数不变（64），benchmark 不变（65 题）。** 0.25.0 的验收基线是 **0.2.2-rc.1**；这一版把
基线推到 **0.2.2-rc.2**，并在实际安装的桌面运行时上重跑了整套守卫。

### 1. 为什么"rc.2 在 `engines.dsh` 范围内"仍然不是适配

`engines.dsh` 的 `>=0.2.1-rc.2 <0.3.0-0` 覆盖 rc.2，但 rc.2 的上游 `standard` 预设变了三处。
本仓库的 preset 是上游行清单的逐字副本，所以三处都必须照抄（否则 `preset-health` 报 drift，
molbio-lab 还会静默缺少这些能力）：

- 新增 `tool-office` 行（`@deepseek-ai/dsh-tool-office`）——预设此前**没有 Office 工具**；
- `skill-filesystem` 增加 `config.customSkillDirs`，指向 `@deepseek-ai/dsh-agent-preset/skills`；
- `tool-subagent-control` 增加 `config.interrupt: false`。

上游 `standard.patch.yml` 从 6858 B（sha256 `3006cc…`）变为 7286 B（sha256 `e40bb192…`）；
桌面 `app.asar` 与 npm tarball 两份**逐字节一致**。preset 行数因此 29 → 30。

### 2. `preset-health` 要学会校验未求值的 `!!js`

`customSkillDirs` 的值是 `!!js` 表达式，按 Loader 的方言解析后是 `{ __jsExpr }`，而不是字符串；
`skill-filesystem` 的 `Config` 会拒绝它。真实 Loader 在挂载前求值，守卫手里只有节点本身
（`baseUrl` / `ctx` / `dshHomePath` 只在挂载时存在）。`test/preset-health.mjs` 现在分别用
字符串 / 数字 / 布尔占位符各校验一次，只有**都**不通过才判 `config-invalid`——形状错误仍然会失败，
而 `preset-health` 在 rc.2 上 30 行全绿。

### 3. `contract`：桌面版压缩产物造成的假红

桌面运行时把客户端 bundle 压成 `x=>y`、模板串、无空格的形式，npm 包不是。0.25.0 的 `contract`
在桌面 0.2.2-rc.2 上有 5 条以字符串不匹配失败，逐条核对后**契约全部在位**——
`useSessions(sessions=>sessions.byId[sessionId]?.cwd)`、`workspaceFiles.list(sessionId,path,signal)`、
`installScope("session",…)`、`slots.inject("tool.call.toolview")`、`key: "present"`、
`inject(key,callback)`、`this._core.specDynamic(key)`。断言改为匹配**调用**而不是某一种拼写；
npm 与桌面两份现在都是 17/17。

### 4. 在真实安装上跑过的证据

桌面 0.2.2-rc.2（内嵌 Node 24.21.0）：临时 profile → HTTP 200（41 393 B，boot 图含
`dsh-molbio-tools/client.js`）→ `agentPresets/list` 列出 molbio-lab、无 `broken` →
`pluginInventory/list` 的 `tool-molbio` 为 `fiberPhase: "active"`。
`contract` 17 / `preset-health` 30 行 / `drift-probe` 16 项（15 个突变）/ `smoke` 64 工具 /
`bench:offline` 65 题全绿。

### 5. 声明与版本

- 两个包 `dshReleases` 增加 `0.2.2-rc.2: compatible`；`engines.dsh` 不变。
- CI（`test.yml` / `release.yml`）钉 `@deepseek-ai/dsh@0.2.2-rc.2`。
- 根包 `0.25.0 → 0.25.1`；面板包 `0.1.11 → 0.1.12`（只改清单声明，`lib/client.js` 未变）。
- **兼容性后果**：`tool-office` 是 rc.2 才有的包，preset 写入该行后 molbio-lab 在 **0.2.2-rc.1 上不再可挂载**
  （实测 `tool-office [unresolvable]: specifier does not resolve: MODULE_NOT_FOUND`）；rc.1 用户应留在 0.25.0。
- 基线文档（store-evidence / maintainer / roadmap / history / workflow）同步到 rc.2。

## [0.25.0] — 2026-11-10（浏览器内 3D 结构预览：真实原子模型）

**工具数不变（64），benchmark 不变（65 题 / 64 覆盖）。** 这一版把结构文件接进已有的
**Molbio** 右栏面板：选中 `.pdb` / `.ent` / `.cif` / `.mmcif` / `.sdf` / `.mol`，
浏览器当场渲染一个可旋转、可缩放的**真实 3D 原子模型**（ball-and-stick / space-filling），
不需要工具调用、不落盘 SVG、不弹系统查看器，也没有引入任何第三方库。

> 0.25.0 在发布前从 2D PCA 投影改成了 3D。2D 预览只有一张固定投影，丢失深度、遮挡和
> 原子空间关系；学术界常见的结构配图是立体原子/表面模型，而不是单张 PCA 线图。

### 1. 解析：`structure-preview.mjs`

- **PDB**：只读第一个 MODEL，跳过非 A/A 的 altLoc；读 `ATOM`/`HETATM` 的坐标、元素、
  残基、链与 `CONECT`。
- **mmCIF**：读 `_atom_site` 循环，quote 与 `;` 文本块都能切词；优先 `auth_*` 列，
  缺列时回退 `label_*`；只取第一个 model。
- **SDF/MOL**：只读第一条记录（`$$$$` 之前），解析 V2000 的原子与键；**V3000 明确拒绝**
  并提示导出 V2000，而不是猜。
- 解析器只负责坐标/元素/链/键；渲染在独立模块里，浏览器与 Node 测试共用同一份源码。

### 2. 软件渲染：`structure-render.mjs`

- **不依赖 WebGL / Three.js**：纯 JS 软件光栅化，返回 RGB 缓冲，Canvas 只负责
  `putImageData`。这样同一套像素可以被 Node 测试和文档截图复用。
- 透视投影 + **z-buffer** + 球面/柱面 Phong 光照 + 深度雾化；CPK 配色
  （C 灰、N 蓝、O 红、S 黄、P 橙）。
- 两种表示：**ball-and-stick**（小球 + 键）与 **space-filling**（范德华球）。
- 键图：SDF 用显式键；PDB/mmCIF 用共价半径空间网格推断，并与 `CONECT` 合并
  （1CRN 的 CONECT 只有 6 条，不能直接当完整键表）。
- 边界：面板最多渲染 **12,000 个重原子**；水与氢默认不画；拖动时 1× 采样、松开后 2×；
  单帧约 50–120 ms（1CRN 327 原子 / 1BNA 486 原子），不做分子表面、静电势或测量。
- 明确写"preview, not for measurements"：这是看的模型，不是分析工具。

### 3. 面板

- Molbio tab 的文件分类新增 `structure`；列表、排序、元信息（标题/格式/原子数/链数/残基数）
  复用现有状态机。
- 结构记录改用 `<canvas>`：**拖拽旋转、滚轮缩放、双击复位**；工具栏切换
  ball-and-stick / space-filling；元素图例与操作提示在画布下方。
- 质粒图谱与 sequence logo 仍用原来的 SVG 宿主；只有结构记录走 canvas。
- 只改浏览器半也改变了 `lib/client.js`，所以根包 `0.24.1 → 0.25.0`、面板包
  `0.1.10 → 0.1.11` 同时升版本。

### 4. 顺带修掉的 bundler 缺陷

客户端 bundler 在生成 re-export 时丢掉了 imported name，产物里所有
`browser-api.mjs` 再导出都变成 `require(target).undefined`。格式检查一直是绿的，但真实
浏览器半会拿到 `undefined`。现在 re-export 保留 `imported`，并在 `test/client.mjs` 里
加了"产物不得含 `require(...).undefined`"的结构断言。

### 5. 测试与边界

- `test/structure.mjs`：PDB/mmCIF/SDF 已知坐标与计数；共价键推断；渲染像素
  （中心原子、非背景像素、确定性、两种表示、PNG 编码）；V3000/空坐标/原子 cap 的错误路径。
- `test/panel-render.mjs`：真实 PDB 点选后 canvas 被绘制，拖拽会触发重绘。
- `test/client.mjs`、`test/client-mount.mjs`、`test/contract.mjs`（17 项）与
  `build/client-bundle.mjs --check` 全绿；工具数仍 64，benchmark 仍 65 题。
- 没有采用 `ctx.documentPreviews.register`：现有 Molbio tab 已有文件列表、canvas 与错误态；
  新增 keyed 容器换不来新的用户能力。
- **不做**：卡通 ribbon、分子表面、静电势、对称、V3000、多 model 动画、测量工具。

## [0.24.1] — 2026-11-08（输入边界与数据安全加固；工具数不变）

**不新增工具：工具数保持 64，benchmark 保持 65 题 / 64 覆盖。** 这一版只修“已经在产品里、
但不会报错的错”。面板包 `0.1.9 → 0.1.10`：两个客户端产物因 `seqio.mjs` /
`protein-structure.mjs` 的加固改动而重建，按仓库规则必须升版本号，否则会用同一版本发不同字节。

### 1. 数据安全与路径语义

- `molbio_paper_export_bibtex`：自定义 `file` 不以 `.json` 结尾时，旧逻辑把库路径本身当
  输出路径，BibTeX 会**覆盖文献库**。现在始终派生独立的 `.bib`（`refs.txt` →
  `refs.txt.bib`），库文件保持不变。
- 相对路径读取改为按**会话工作区**解析（`sandboxPolicy.resolve(...).workspaceRoot`），
  不再落到 provider 的 `process.cwd()`；绝对路径行为不变。
- 文献库/记录库加载时拒绝 `null` 或标量条目，返回带文件名的输入错误，而不是
  `paperKey()` / `record.name.trim()` 抛出的原始 `TypeError`；协议重命名与新增使用
  同一条重名规则；`molbio_paper_update` 在标题/URL/PMID 变化后重算派生 id。
- `molbio_batch_analyze`：显式 `paths` 也受 `max_files` 约束；无法解析的路径变成一条
  错误行而不是整批失败；glob 先转义反斜杠，`.` 不再被当通配符（`a.fa` 不会匹配
  `aXfa`）。

### 2. 并发声明与大输入

- 四个总会写默认 SVG 的工具——`molbio_helical_wheel`、`molbio_hydropathy_plot`、
  `molbio_protein_charge`、`molbio_dotplot`——以及带 `output_path` 的
  `molbio_fasta_fastq extract` 改为 `safe: false`。旧谓词在 `output_path` 省略时
  声称并发安全，而默认文件仍会被并发调用互相覆盖。
- 图表/FASTQ/蛋白剖面不再把用户规模数组展开进 `Math.min(...)`/`Math.max(...)`：
  200,000 行表格、130,000 条 reads 与长蛋白在文档声明的上限内不再抛 `RangeError`；
  FASTQ 汇总改为单次流式计数，不再物化全部 Phred 值。
- `molbio_pubmed_abstract` 的 efetch 传输失败改为具名输入错误，不再让原始异常逃出工具。

### 3. 发布与仓库卫生

- `.github/workflows/test.yml` 增加 `permissions: contents: read`；
  `.gitignore` 忽略 `.codex-tmp/`。
- `preset/install.mjs` 校验 `--profile`（字母/数字开头，仅 `._-`），避免 profile 名
  经 Windows shell 时被当作命令元字符。
- 同步多处注释里过时的工具数（57/60/62 → 64）。

### 4. 验证与边界

- `npm test` 全绿：smoke 64 工具、benchmark 65 题 / 64 覆盖、`preset-health` 29 行、
  `release` 13 项；`build/client-bundle.mjs --check` 与 `build/preset-patch.mjs --check`
  与源一致。
- 不新增工具、不改 preset 行清单、不改 DSH 基线（0.2.2-rc.1）。
- `benchmark-changed` 的 POSIX 路径断言在本地沙箱因 Node 无法 spawn `git` 未执行；
  CI 会执行。这是沙箱限制，不是仓库缺陷。

## [0.24.0] — 2026-11-05（载体/接头污染筛查；FASTQ 修剪；接头表静默错修复）

**工具数 62 → 64，benchmark 63 → 65 题（64/64 覆盖）。** 两块工作都来自候选池 survey：
#11 载体/接头污染筛查、#12 FASTQ 修剪/过滤；同时修掉 FASTQ QC 接头表里一个已有的静默错。
面板包 `0.1.8 → 0.1.9`：客户端产物因 `seqio.mjs` 新增 `toFastq` 而改变，面板行为未变。

### 1. `molbio_contamination_screen`（survey #11）

- 内置**短签名**表：pUC/pBR322 ori、pUC19 lacZ/M13、pUC/pBR322 bla（AmpR）、pET T7
  promoter/terminator、pcDNA CMV/BGH、Gateway attB1/attB2；接头复用
  Illumina Universal/Small RNA、Nextera、polyA/polyG。
- 输入单条序列或 FASTA/FASTQ；**双链**、默认 exact，`max_mismatches` 0–2 走
  seed-and-verify（不扫描每个窗口）；报告每个签名的 reads 数、示例位置/链/错配。
- 明确写"短签名筛查，不是 BLAST/全库比对；未命中不等于干净"。
- **顺带修的静默错**：原 `fastq-qc.mjs` 里的 Illumina Small RNA 5' 是 RNA 序列
  （`GUUCAG…`，含 U），而 `adapterContent` 直接去 DNA reads 里 `indexOf`；正向分子
  永远匹配不上，只有反向互补能命中。现在表在 `contamination.mjs` 里以 DNA 形式定义
  （U→T），`fastq-qc` 从那里导入并再导出；smoke 用"正向 + 反向互补"两条 read 断言两者都命中。

### 2. `molbio_fastq_trim`（survey #12）

按固定顺序执行：5' 引物（精确，只在读首）→ 3' 接头（精确，切到接头前）→ 3' 滑窗质量
（窗口均值低于阈值时向左收）→ poly-G/poly-A 尾 → 最小长度/N 比例过滤；支持
Phred+33/+64，写出 FASTQ 或 FASTA，返回 before/after reads/bases、逐阶段 trim 数、
drop 原因与写入路径。

- 质量字符原样保留；`toFastq` 写四行记录，index 与 `parseFastq` 往返。
- **不做** paired-end overlap merge、cutadapt 式 semiglobal adapter alignment、UMI；
  这些在描述与 README 里写明，不假装完成。
- 测试钉住：每条 read 的修剪后长度、poly-G 边界、adapter 位置、min_length 丢弃、
  Phred+64、FASTQ round-trip 与错误路径。

### 3. 计数、产物与测试

- `package.json` 0.23.0 → **0.24.0**；`files` 加入两个新模块。
- 面板包 0.1.8 → **0.1.9**；两个 `lib/client.js` 重新构建（`seqio.mjs` 新增
  `toFastq` 进入浏览器半的模块图）。
- 工具注册 62 → **64**；benchmark 63 → **65** 题，覆盖 **64/64**；预设描述、
  `agent.cordis.yml`、README、maintainer、rules、workflow、roadmap、survey 状态同步。
- smoke 覆盖两个新工具的已知值与错误路径，以及 Small RNA 接头双向命中的回归。
- `npm test` 全绿：smoke 64 工具、benchmark 65 题、覆盖 64/64、`contract` 17/17、
  `preset-health` 29 行、`release` 13/13、`bench --offline` 65 题全过；
  `build/client-bundle.mjs --check` 与 `build/preset-patch.mjs --check` 与源一致。
- **定向真实模型跑分（2026-11-05）**：`contamination-screen` 与 `fastq-trim` 两题 **2/2 通过**，
  tool selection / arguments / final answer 均 2/2（409,576 tokens，70 s）。只是受影响题目的测量，
  不是全量 65 题跑分；报告在 `benchmark/reports/20261105-194348-suite.md`（reports/ 不进 git）。

### 4. 未做 / 边界

- 短签名表不是数据库：未命中不能证明样本干净；短签名的假阳性/假阴性必须由使用者判断。
- FASTQ 修剪不做 paired-end merge、semiglobal adapter alignment、UMI；也不做
  quality-score recalibration。
- `molbio_fastq_qc` 仍只读；修剪后的报告需对输出文件再跑一次 QC。

## [0.23.0] — 2026-10-31（跨内含子引物朝向修复；调用卡；两个轻量工具；DSH 0.2.2-rc.1 适配）

**工具数 60 → 62，benchmark 61 → 63 题（62/62 覆盖）。** 三块工作：修掉路线图 2.0 的遗留
（这是本版唯一改变既有输出的修复）、落地 2.9a 的调用卡、从候选池加入两个纯计算工具。
面板包 `0.1.7 → 0.1.8`（客户端产物变了）。

### 1. 跨内含子引物：报告真实的分子与真实的方向（2.0 遗留）

`molbio_design_intron_primers` 一直把两条引物都报成剪接转录本的 **sense 子串**。后果有两个：
报告的 `reverse` 不是要订购的那条分子（真正的反向引物是它的反向互补），而且 `forward` 落在
`reverse` 的下游——把这对引物按原样理解会得到一套不扩增的测定。

- **修法**：反向候选改在**剪接转录本的反向互补**上扫描，因此 GC clamp、末端稳定性、末端 GC、
  self-end、发夹这些 **3' 端约束第一次落在真正会订购的那条分子上**；命中再经 `anchor`（其 3' 端，
  即结合位点的左边缘）映回 sense 坐标。正向候选仍是 sense 链上的单外显子窗口。
- **输出**：`forward.sequence` 是 sense 子串，`reverse.sequence` 是可直接下单的 5'→3' 分子；
  F 在 R 上游，剪接扩增子从 F 的 5' 端到 R 的 5' 端；`exon` 只在正向引物上，
  `exons`/`junction_left`/`junction_right` 只在反向引物上。
- **错配报告**：`template_base` 仍是"完美匹配时该引物会携带的碱基"——正向是转录本碱基，
  反向是它的**互补**；3' 距离与基因组坐标仍逐条给出。
- **顺带修掉的静默错**：旧代码把 `mismatchReport` 的 **snake_case** 报告直接喂给
  `mismatchPenalty`（它读 camelCase 的 `distanceFrom3Prime`），所以跨内含子模式的 3' 关键区
  加罚**从未生效**。现在用 `intronMismatchPenalty` 读正确字段。
- **行为变化**：同一 fixture 的物理扩增子没有变（spliced 320-406 / 87 bp，genomic 387 bp，
  junction 12+6 bp），但反向引物序列变成其反向互补，**候选集也因为 3' 约束落到正确的一端而改变**
  （smoke 夹具的 exon1 seed 10 → 49，才能在新的约束下仍得到 ≥900 bp 的基因组跨度）。
- 同时更新了渲染（"the REVERSE primer spans..."）、工具描述、README、benchmark 的
  `intron-qpcr` 措辞，以及 smoke 的 sense-substring 断言（现在断言 reverse = 其剪接位点的
  反向互补，且 F 在 R 上游）。

### 2. 调用卡：sequence logo 与 gRNA（路线图 2.9a）

- 新增 `molbio-figure` 投影（`figureCardMeta`）与浏览器半的 `figureCardView`/
  `figureCardSummary`；`FIGURE_TOOL_KEYS` 声明 `molbio_sequence_logo` 与
  `molbio_grna_design` 两个 key。
- logo 卡画出本次生成的 logo；gRNA 卡画 `map_path`（请求了才有）并列出**前 5 条 guide**
  （rank/序列/PAM/位置/分数/脱靶数），没有 map 时仍显示摘要与表格，而不是空卡。
- 卡片与地图卡共用 `tool.call.toolview` 座位，仍然逐 key `ctx.slots.inject`；元数据全部
  校验并限界（summary 300 字符、路径 500、guide 行 5 条、SVG ≤ 256 KB，超出则只报文件路径）。
- `test/map-card.mjs` 现在同时驱动两种卡（host 投影 → view → 真实组件渲染），并覆盖
  "无图但仍有表格"、超限、坏形状、坏 SVG 与错误调用。`contract` 从产物里的两张 key 表反推
  投影数，不再假设只有地图工具。

### 3. 新增两个工具（候选池 survey #34 / #23）

- **`molbio_protein_charge`**（`protein-charge.mjs`）：Henderson-Hasselbalch 净电荷-pH
  曲线、pI、pH 7.4 电荷与 SVG。`pka_set` 可选 `bjellqvist`（默认，与 `molbio_protein_props`
  的 pI 同一张表）或 `emboss`（Epk.dat）。pK 表与电荷函数从 `protein.mjs` 导出
  （`PK_SETS`/`netCharge`/`countAminoAcids`），**两张表不再各存一份**。
  未建模二硫键、修饰残基、金属结合与离子强度，输出里写明所用 pK 表。
- **`molbio_dotplot`**（`dotplot.mjs`）：精确 k-mer 自比较，黑色直接重复、红色反向重复；
  固定网格分箱，`truncated`（扫描上限 200k 对）与 `plot_truncated`（网格 60k 格）分别上报，
  简并碱基参与的 k-mer 跳过并计数。是"精确 k-mer 视图"，不是滑窗同一性/打分 dotplot。
  SVG 画布用 720×760、绘图区仍是 628 px 正方形：x 轴标题与图例各占一行，图例落在面板内，
  不再压在底边框上；`test/smoke.mjs` 加了对应的几何断言（标题/图例的 y 预算与先后顺序）。
- 两个工具都支持 `attach_image`（画图工具 15 → 17）、`auto_view` 与工作区 SVG。
- benchmark 新增 `protein-charge` 与 `dotplot` 两题；`test/smoke.mjs` 补了已知值：
  两端电荷 ±3、pI 是零交叉、两套 pK 给出不同的 pI、dotplot 的 133/40 与 12 个反向命中、
  扫描截断、重复输入确定性、以及各自的参数错误路径。

### 4. 计数、守卫与文档

- `package.json` 0.22.2 → **0.23.0**；`files` 加入两个新模块；面板包 0.1.7 → **0.1.8**。
- preset 描述 60 → 62；`agent.cordis.yml` 的注释同步；`cordis.patch.yml` 由
  `build/preset-patch.mjs` 重新生成。
- `test/contract.mjs`：picture 工具计数 15 → 17；卡片契约改为从
  `MAP_TOOL_KEYS` + `FIGURE_TOOL_KEYS` 两处读 key，并用**行首锚定**的正则数
  `presentationMeta`（文件头注释里也提到这个签名，子串计数会把它算成第四个实现）。
- `test/client.mjs`：keyed 座位注册数 4 → 8 → 9（两张 tab、四张卡、详情页），
  并断言两个 figure 工具共用同一个卡片组件。
- 文档同步：README（工具表、示例、方法学、目录结构、benchmark 计数）、maintainer、
  roadmap（2.0b/2.9a 标为已修、3.2 的 63/62）、rules 与 workflow 的覆盖率数字、
  benchmark/README 的题数；`docs/store-preset-exemption*.md` 里残留的 60 → 62；
  `benchmark/fixtures.mjs` 的 `INTRON_GENOMIC` 缩进对齐。
- `npm test` 全绿；`bench --offline` 63 题全过；`benchmark-coverage` 62/62；
  `benchmark-profile` 12 行 / 62 工具；`contract` 17/17；`build/preset-patch.mjs --check`
  与 `build/client-bundle.mjs --check` 与源一致。
- **定向真实模型跑分（2026-11-05，DSH 0.2.2-rc.1）**：`intron-qpcr` / `protein-charge` /
  `dotplot` 三题 **3/3 通过**，tool selection、arguments、final answer 均 3/3（541,946 tokens，
  108 s）。这只是受影响题目的测量，不是全量 63 题跑分；报告在
  `benchmark/reports/20261105-190958-suite.md`（reports/ 不进 git）。

### 5. 未做 / 边界

- 跨内含子工具**不**补"正向引物跨连接点"的另一种布局：本版只把已有布局的分子与方向修正，
  物理扩增子不变。要支持两种布局需要把"哪条引物跨连接点"变成一个显式选项与两套搜索。
- `molbio_dotplot` 只做自身比较；两个序列之间的 dotplot 与滑窗打分版没有做。
- `molbio_protein_charge` 不建模二硫键、翻译后修饰、金属结合与离子强度；pI 与厂家计算器
  不可互换（这与 README 的方法学一致）。
- 路线图 2.9b（文献库写回）、2.9c（结构预览）、2.6（基因组级脱靶）仍未做。

### 6. DSH 0.2.2-rc.1 适配

**工具行为零变化（62 个）；变的是 preset 行清单与守卫。** 上游 0.2.2-rc.1 把 `list_agents` 并进
`@deepseek-ai/dsh-tool-subagent-control` 主入口，并删除了 `./list-agents` 子路径导出；本仓库的 preset
还在按 0.2.1-rc.5 的 standard 抄这一行，于是 rc.1 上该行**按 specifier 解析即失败**
（`ERR_PACKAGE_PATH_NOT_EXPORTED`），`molbio-lab` 会被报告为 broken，而组合树静态看完全正常。

- `preset/molbio-lab/agent.cordis.yml`：删掉 `tool-subagent-list-agents` 行（30 → 29 行）；
  `tool-subagent` 的旧键 `modelSelectionSettings: true` 换成 0.2.2 的
  `modelSelection: true` + `modelDiscovery: true`（旧键仍被 schema 接受但**静默忽略**，子代理的
  模型选择实际上被关掉了）；`tool-fs` 显式补上游新写的 `applyPatch: false`（包默认值同为 false，
  补上是为了让两份 composition 逐行可比）。`cordis.patch.yml` 由 `build/preset-patch.mjs` 重新生成。
- `test/preset-health.mjs` 新增**真实 specifier 解析**（`createRequire(...).resolve`）前置检查：
  `packageInstalled` 只证明包目录存在，会放过"包还在、子路径已删"的行——这正是 rc.5 → rc.1
  的漂移能一路绿到手工发现的原因。`test/drift-probe.mjs` 增加一条突变自检（用 `no-such-subpath`
  证明守卫会失败，不依赖某个版本删了什么）。
- `test/contract.mjs` 三处由实现字面量改回契约：官方 tab body 改名 `FileNavigator` 后改为校验
  **入参**（仍收 `useTabInfo`/`sessionId`/`useSessions`）；`presentationMeta` 投影改读
  `dsh-tools` 的 `lib/index.js` + `lib/pipeline.js`（0.2.2 把装配管线拆了出去，语义未变）；
  `dsh-fs` README 的 binary 措辞改为接受新旧两种说法，真正的判断仍由 `FS_NOT_TEXT` 与
  "seam 上没有 `writeBytes`"承担。
- 两个包 `dshReleases` 增加 `0.2.2-rc.1: compatible`；`engines.dsh` 不变——DSH 的
  `unmetRequirements` 用 `includePrerelease`，`>=0.2.1-rc.2 <0.3.0-0` 本来就覆盖 0.2.2-rc.1，
  而 `-0` 上界继续挡住 `0.3.0-*`。
- 一次性 Profile（tarball，117 文件 / 1 049 323 B）在 0.2.2-rc.1 上重跑：安装 → 启动 HTTP 200 →
  `agentPresets/list` 的 `broken` 为空、`molbio-lab` 的 `tool-molbio` 为 `fiberPhase: "active"` →
  卸载无残留；`contract` 17 / `preset-health` 29 行 / `drift-probe` 15 个突变 / `smoke` 62 工具全绿。

## [0.22.2] — 2026-10-30（DSH 0.2.1-rc.5 适配；契约守卫兼容桌面版）

**工具行为零变化（60 个）。** 0.22.1 的验收基线是 **0.2.1-rc.3**；这一版把基线推到
**0.2.1-rc.5**，并按 rc.5 的两种安装形态（npm 包 / 桌面 `app.asar`）各跑了一遍。

### 1. 为什么"补丁号在范围内"不等于适配

`engines.dsh` 的 `>=0.2.1-rc.2 <0.3.0-0` 本来就覆盖 rc.5，DSH 的 `unmetRequirements`
（`@deepseek-ai/dsh-app-boot`）用 `includePrerelease` 判定也通过；但按本仓库的规矩
（[store-evidence.md](docs/store-evidence.md)），范围只是安装粗筛，**逐版本结论要写进
`dsh.compatibility.dshReleases`**。rc.3 之后上游发过 rc.4 / rc.5，这一版补上。

### 2. rc.5 上真正跑过的证据

- 桌面版 0.2.1-rc.5（Electron 44.7.0 / Node 24.21.0）的完整流程：`npm pack`（115 文件）→
  `dsh plugin add` → `--dump-config`（bundle 层与 preset 行都在）→ 启动 HTTP 200 →
  `__DSH_BOOT__` 含 `dsh-molbio-tools/client.js` → `dsh plugin remove`（0 残留）。
- `agentPresets/list` 的 `broken` 为空，`pluginInventory/list` 里 molbio-lab 的
  `tool-molbio` 是 `fiberPhase: "active"`（rules.md 规则 1 的判据，说明 preset 里 60 个工具
  真的挂上了，而不是"组合树看着对"）。
- 上游 `dsh-web-app/presets/standard.patch.yml` 在 rc.3 与 rc.5 之间**逐字节一致**
  （6799 B，同一 sha256），因此 preset 行清单不需要重抄。
- `preset-health` 30/30 行、`drift-probe` 16/16、`smoke` 60 工具、`bench --offline` 61 题
  全绿；`contract` 17/17（见下）。

### 3. contract：桌面版不再报"假红"

`app.asar` 为省体积裁掉了 `lib/types/*.d.ts`（`dsh-fs` 整个 `lib/types` 目录都没有），
于是 0.22.1 的 contract 在桌面版上有两条以 ENOENT 失败——那是**打包差异**，不是契约变化
（npm tarball 里声明仍在，运行时行为也一致）。这一版把声明守卫改成
`declarationEvidence()`：先读 `lib/types/*.d.ts`，缺失时读同一份声明的内嵌副本
（`dsh-llm/lib/typert.host.js`、`dsh-fs-local` / `dsh-attachment-local` 的 runtime），
两条断言改由同一组谓词驱动；新增第 17 条检查用**突变文本**驱动这些谓词，证明回退
不是"永远通过"（rules.md 规则 9）。npm 安装与桌面安装现在都是 17/17。

### 4. Node 下限对齐 DSH 桌面运行时

`engines.node` 从 `>=26` 降到 **`>=24`**，CI 矩阵从 26 改到 24：DSH 0.2.1-rc.5 桌面版
内嵌 **Node 24.21.0**，而 `engines.node` 是给 npm/pnpm 看的（DSH 自己只读 `engines.dsh`）。
全套测试与 61 题离线 benchmark 都在 24.21.0 上跑过。

### 5. 声明与版本

- 两个包 `dshReleases`：`0.2.1-rc.5: compatible`、`0.2.1-rc.4: unknown`（未装机验证）。
- CI（`test.yml` / `release.yml`）钉 `@deepseek-ai/dsh@0.2.1-rc.5`，Node 24。
- 根包 `0.22.1 → 0.22.2`；面板包 `0.1.6 → 0.1.7`（只改清单声明，`lib/client.js` 未变）。
- 基线文档（maintainer / roadmap / workflow / store-evidence / history）同步到 rc.5。

## [0.22.1] — 2026-10-25（PubMed key 改走 DSH 凭据库；环境变量降为后备）

**工具数不变（60）；没有凭据库的组合，行为与 0.22.0 相同。** 0.22.0 只从 `api_key` 参数与
`process.env` 读 key；这一版把 DSH 的凭据 seam（`ctx.credentials`）插到两者之间，并把环境变量
降为最后一级。

### 1. 环境变量为什么不够好

环境变量会被**每个子进程继承**——包括 agent 自己的 shell 工具：一句 `echo $env:NCBI_API_KEY`
就能把 key 读进对话；它还会出现在进程环境块、崩溃转储与用户的注册表环境里（Windows 的
`HKCU\Environment` 是明文）。对任何云端凭证这都是不必要的暴露面；NCBI 的 key 虽然只用于
归属与限速，泄漏仍意味着别人可以用你的配额、顶着你的身份发请求。

DSH 自带的凭据库（`@deepseek-ai/dsh-credentials-local`）就是为这件事存在的：值存在
`~/.dsh/.credentials.yaml` 里，**不注入环境**、文件仅属主可读、改动热重载，
`describe()` 只报告是否已设置与来源、从不回显值，而且**存储值优先于启动环境**。

### 2. 新的解析顺序

| 优先级 | 来源 | 说明 |
| --- | --- | --- |
| 1 | `api_key` 参数 | 单次调用显式指定；会出现在对话记录与工具卡片里 |
| 2 | 凭据库 `NCBI_API_KEY` | 推荐；不进入环境，agent 的 shell 子进程读不到 |
| 3 | 凭据库 `MOLBIO_NCBI_API_KEY` | 同上，插件专用命名 |
| 4 | 进程环境 `NCBI_API_KEY` / `MOLBIO_NCBI_API_KEY` | 兼容 0.22.0 的用法；暴露面最大 |

实现上调用 `ctx.credentials.resolve(ref)`（存在性检查后才调用），因此凭据库自身的回退层
（启动环境、项目 `.env`、harness home 的 `.env`）也一并继承；provider 不存在或拒绝该引用时
**静默回退到 `process.env`**，没有凭据库的组合行为不变。

### 3. key 放进凭据库的三种方式

1. **插件详情页（推荐）**：插件 → 已安装插件 → `dsh-molbio-tools` → **PubMed API key** 一节，
   粘贴后点 **Save**；见 §4。
2. 编辑 `~/.dsh/.credentials.yaml`（产品创建、仅属主可读、热重载）：在 `refs:` 下加一行
   `NCBI_API_KEY: 你的key`；下一次工具调用即生效，无需重启。
3. 在 DSH 的设置界面保存同名凭据（该界面只显示“是否已设置/来源”，不显示值）。

> **这不是对 agent 的硬隔离。** 凭据库自己的文档写得很清楚：agent 的工具进程以同一个 OS 用户
> 运行，刻意去读那个文件仍然读得到。它解决的是**自动泄漏**：环境变量会被每个 shell 子进程
> 无条件继承，而凭据库不会。真正要把密钥挡在 agent 之外，需要换提供方（OS 钥匙串/KMS），
> 当前产品没有随附这类 provider。

### 4. 图形入口：插件详情页里的 PubMed API key

「改 YAML」对没有计算机基础的用户不是可接受的入口。浏览器半因此注册了一个
`plugins.detail.section` 条目（`id: molbio-ncbi-key`），只在**本包的 bundle 页**与它声明的**行页**
上渲染，其它插件返回 `null`：

- 输入框是 `type=password`，只写不读；状态行来自 `ctx.remote.credentials.describe(['NCBI_API_KEY'])`，
  只显示「已配置 / 未配置 / 来源」，**不回显值**。
- **Save** 走 `ctx.remote.credentials.set('NCBI_API_KEY', value)`，**Remove** 走 `unset`；
  保存后输入框立即清空，成功/拒绝消息原样显示（`credential/rejected` 的 provider 原文）。
- 它和 CLI/工具读的是**同一个**凭据引用，所以两边不需要同步；没有凭据 provider 的部署会显示
  Unavailable，而工具仍按 §2 的顺序回退到环境变量。

> **测试中发现并修掉的一处真实缺陷（同一版内）**：第一版把 `ctx.remote.credentials` 当成普通
> 属性直接访问，而它是 **fiber injection**——官方设置页在 `inject` 列表里显式声明
> `remote.credentials`。没有声明时该命名空间是 `undefined`，点 Save 什么也不会写（状态看起来
> 只是"没保存"）。现在整段的注册被 `ctx.inject(['remote.credentials'], …)` 门控：有命名空间才
> 出现，没有则整段不注册（面板不受影响）；写入之后还会重新 `describe`，若 Host 仍报"未配置"
> 会把这句话显示出来，而不是假装成功。

### 5. 边界与验证

- 默认路径（无 key）仍是 web 检索；有 key 仍是 esearch + esummary + efetch，速率上限不变。
- 客户端产物因此变了：`lib/client.js` 与 `packages/molbio-panel/lib/client.js` 重新构建，
  面板包 `0.1.5 → 0.1.6`。
- smoke 新增三条：**凭据库压过环境变量**、**显式参数压过凭据库**、**provider 抛错时回退到环境**；
  原有的“无 key 不碰 E-utilities”与“坏 key 报错”保留。`test/client.mjs` 新增详情页座位的
  等待/注册、本包 subject 渲染、其它 subject 返回 null，以及凭据视图/失败信息三个纯函数。
- `npm test` 全绿；`client-bundle.mjs --check` 与 `preset-patch.mjs --check` 与源一致。

## [0.22.0] — 2026-10-25（DSH 0.2.1-rc.3 适配；PubMed 官方 API + NCBI API key）

**工具数不变（60）。新增一条通路：`molbio_pubmed_search` / `molbio_pubmed_abstract` 可以带着
NCBI API key 走 PubMed 官方 E-utilities。** 没有 key 时两条工具的行为与 0.21.1 相同——检索仍走
harness 的 web 检索，摘要仍走 `ctx.web.fetch`。

### 1. 为什么要有官方通路

原来的检索完全依赖 harness 的 web 检索服务：它返回的是**搜索引擎索引到的页面**，不是 PubMed 的
题录。三个具体代价：命中的 PMID 要从 URL 里猜、拿不到期刊/年份/作者/DOI 这些结构化字段、也
无法用 NCBI 的 API key 提升速率上限（无 key 3 次/秒，有 key 10 次/秒）。官方 API 是两步：
`esearch`（term → PMID 列表）→ `esummary`（PMID → 题录），摘要另走 `efetch`。

### 2. 通路选择与 key 的来源

| 条件 | 检索通路 | 结果字段 |
| --- | --- | --- |
| 有 key（参数或环境变量） | 官方 E-utilities：esearch + esummary | PMID、标题、期刊、年份、作者、DOI，另含 `total_matches` |
| 无 key | 原来的 harness web 检索（行为不变） | 标题、URL、snippet、从 URL 提取的 PMID |

key 的优先级是 **`api_key` 参数 > `NCBI_API_KEY` > `MOLBIO_NCBI_API_KEY`**；空白值视为未提供
（不会发出 `api_key=` 这种被 NCBI 以 400 拒绝的空参数）。一次带 key 的检索是 **2 个请求**，
`molbio_pubmed_abstract` 是 1 个 efetch 请求。

> **内联传 key 会出现在对话记录和工具调用卡片里**，这是参数通路的固有代价；长期使用应设环境
> 变量。工具的输出、渲染和错误信息都不回显 key。

### 3. 实现

- `papers.mjs` 增加纯函数：`pubmedApiKey`（参数/环境变量优先级）、`pubmedSearchUrl` /
  `pubmedSummaryUrl` / `pubmedFetchUrl`（三个 URL 构造器，统一带 `tool=dsh-molbio-tools`）、
  `parseEsearch`（ids + count）、`parseEsummaryRecords`（按 `uids` 顺序归一化题录，
  DOI 从 `articleids` 里取 `idtype: doi`）、`esummarySource`（转成工具返回的 source 形状）。
- 传输仍走 `ctx.web.fetch`：官方 API 不是一条绕开沙箱/同意机制的新网络通路。没有 `web.fetch`
  而用户又给了 key 时，工具明确报「需要 ctx.web.fetch」，而不是悄悄退回 web 检索。
- 错误处理：NCBI 的 `{"error":"API key invalid"}` 会变成 `PubMed E-utilities error: API key
  invalid`，**不会被当成「没有结果」**——「搜不到」和「key 错了」是两件事。空结果返回
  `sources: []` 与 `total_matches: 0`。
- 输出 schema 扩展：`backend`（`pubmed-eutils` / `web-search`）、`total_matches`，以及 source 上的
  `doi` / `authors` / `journal` / `year`；全部为可选字段，旧调用的输出形状不变。

### 4. rc.3 适配：这次上游什么都没动，但仍要走完流程

- `@deepseek-ai/dsh-web-app@0.2.1-rc.3` 的 `standard.patch.yml` 与 rc.2 **逐字节一致**（`git diff
  --no-index` 验证），所以 preset 行清单、`cordis.patch.yml`、`preset-health` 的期望都没有改。
- 在 rc.3 上全套守卫全绿：`preset-health`（30 行）、`drift-probe`（14 条突变）、`contract`（16 项，
  含客户端入口与 `presentationMeta` 的行为断言）、`benchmark-profile`（12 行 / 60 工具）。
- 声明：`engines.dsh` 仍为 `>=0.2.1-rc.2 <0.3.0-0`（rc.2 仍可用）；`dshReleases` 把 rc.3 改成
  `compatible`；CI 的 test/release 两条工作流钉到 `0.2.1-rc.3`；面板包 `0.1.4 → 0.1.5`（清单的
  兼容声明变了，客户端产物字节未变，因此只 bump 面板版本线）。
- 证据用 rc.3 的 CLI 重跑：`docs/store-evidence.md`（0.22.0 tarball 安装 → 启动 → 卸载）。

### 5. benchmark 的处理（以及为什么没有重跑模型）

- 默认通路（无 key）的输出与 0.21.1 相同，`bench --offline` 的 61 题期望值逐条照跑。
- `literature-search` 仍是 `NETWORK_TASKS` 里唯一的一条：它断言的是模型的最终回答（PMID、标题、
  摘要措辞），工具结果本来就是**当天的 live PubMed 数据**，没有可以钉住的值。
- **带 key 的新通路由 `test/smoke.mjs` 覆盖，而不是 benchmark**：benchmark 不能要求真实 key、
  也不该把 live 记录冻结成期望值。smoke 用 mock 的 esearch/esummary/efetch 断言了四件事——
  key 同时出现在两个请求里、题录字段解析正确、环境变量能回退、无效 key 会报错；另有一条
  「无 key 时不碰 E-utilities 传输」的对照。

### 6. 版本与验证

- 根包 `0.21.1 → 0.22.0`；面板 `0.1.4 → 0.1.5`。
- `npm test`（DSH 0.2.1-rc.3）全绿：smoke、画面四套、客户端四套、contract 16、drift-probe 14 条
  突变、preset-health 30 行、release 13 项、benchmark 四道守卫 + `bench --offline` 61 题。
- `node build/preset-patch.mjs --check` 与 `node build/client-bundle.mjs --check` 均报告与源一致
  （rc.3 适配没有动任何生成物）。
- 一次性 Profile：tarball **115 个文件 / 约 1.0 MB**；安装 571 ms；启动 `HTTP 200`、38180 字节，
  `__DSH_BOOT__` 含 `dsh-molbio-tools/client.js&rev=a25c3919676b`；卸载 421 ms，`molbio` 引用 0、
  lockfile 与 `node_modules` 无残留。
## [0.21.1] — 2026-10-25（DSH STORE 提交前置：一个 patch、逐版本兼容声明、一个 tarball 一个清单）

**工具数不变（60），插件运行时行为零改动。** 这一版不加任何计算能力，只把"这个包以什么形状提交"
改成 DSH STORE 的提交预检与 DSH 自身的清单契约**都能接受、且不再互相矛盾**的那一种。三处改动都
来自同一次上架提交：预检里能靠改包解决的两条已经解决，剩下两条的原理与请求另写在
[docs/store-preset-exemption.md](docs/store-preset-exemption.md)。

### 1. 两层 patch 合并成单个 `cordis.patch.yml`

0.21.0 的 `dsh.bundle.patch` 是**有序数组**：`["./cordis.patch.yml", "./preset/molbio-lab/preset.patch.yml"]`。
DSH 运行时接受这种写法（`@deepseek-ai/dsh-app-boot` 的 `bundlePatchPaths`：one file, or an
ordered list of files），官方 `@deepseek-ai/dsh-web-app` 自己就列了 5 个文件；但 DSH STORE 的提交
预检（`scripts/check-plugin-submission.mjs` 的 `safePatchPath`）只接受字符串，数组直接判
`SUBMISSION_BUNDLE_PATCH_INVALID`。两边都自称官方契约，解法不必等预检放宽：

- `build/preset-patch.mjs` 现在直接产出**根目录的 `cordis.patch.yml`**，内容是**两个 insert**：
  `molbio-client → ./host.mjs`（惰性宿主锚点）在前，`preset-molbio-lab`（由
  `preset/molbio-lab/agent.cordis.yml` 生成的 preset 行）在后；顺序即应用顺序。
- 不再生成 `preset/molbio-lab/preset.patch.yml`（文件已删）；`package.json` 的
  `dsh.bundle.patch` 是**单字符串**。
- 四个读者改为跟单文件走：`test/preset-health.mjs`、`test/drift-probe.mjs`、
  `preset/install.mjs`、`test/preset-rows.mjs`（后者在同一个文件的两个 insert 里找 preset 段，
  不假设"preset.patch.yml 才是 preset"）。

> 这一条同时守住一条更早的教训：**锚点行不能因为"文件变少了"而消失**。0.15.2 的两个侧栏 tab
> 就是锚点丢失后静默消失的；`test/client-mount.mjs` 仍然逐包断言"被选中的包必须有一个宿主行
> 能解析到它"，`test/contract.mjs` 仍然断言"产物里的每一处 `register` 都在 `inject` 里"。

### 2. `engines.dsh` 与逐版本 `dshReleases`

两个 manifest 各声明一份：

```jsonc
"engines": { "node": ">=26", "dsh": ">=0.2.1-rc.2 <0.3.0-0" },
"dsh": { "compatibility": { "dshReleases": {
  "0.2.1-rc.1": "unknown", "0.2.1-rc.2": "compatible", "0.2.1-rc.3": "unknown" } } }
```

上界写 `<0.3.0-0` 而不是 `<0.3.0`：DSH 用 `semver.satisfies(..., { includePrerelease: true })`
判定（`@deepseek-ai/dsh-app-boot` 的 `unmetRequirements`），带 prerelease 选项时 `<0.3.0`
会放行 `0.3.0-alpha.1`，`-0` 不会。`rc.1` 早于本包基线、`rc.3` 未取得也未验证，两者都只能
标 `unknown`——**范围不等于验收**：`engines` 是安装时的粗筛，商城的 `dshReleases` 记录才是
逐版本的验收结论。

面板包随之 `0.1.3 → 0.1.4`：它的版本线独立于根包，但清单变了，不发这个版本号就没有能承载新
声明的发布物。

### 3. 根 tarball 不再内嵌面板包

`files` 白名单去掉 `packages`。此前根 tarball 里同时躺着 `package.json` 与
`packages/molbio-panel/package.json` 两个 DSH 插件清单，还重复携带 427 KB 相同的 `lib/client.js`；
商城把"一个包里出现第二个插件清单"视为提交歧义是对的。现在根 tarball **只有一个插件清单**：
**118 → 115 个文件、约 1.1 MB → 约 999 kB**（多出的 1 个文件是当时的商店豁免短版材料，
后已并入 `docs/store-preset-exemption.md`）。面板没有因此消失——根包的 `lib/client.js` 本来就带着它
（第 4 节的启动回读可以作证）；面板包继续按自己的地址单独发布。

`test/contract.mjs` 的打包断言随之改向：不再要求 `files` 必须包含 `packages/`，而是断言
**一个 tarball 里恰好只有一个 DSH 清单**（把 `packages` 加回白名单会立刻 FAIL）。

### 4. 一次性 profile 证据（tarball 就是发布物）

证据记录在 [docs/store-evidence.md](docs/store-evidence.md)，用临时 `DSH_HOME` 重跑，不碰真实
`~/.dsh`：`npm pack` → `--from-default-profile web` 建 profile → `plugin add` tarball →
`--dump-config`（`molbio-client` 解析到已安装包内，preset 行带 `tool-molbio`）→
`--no-open --port 0` 启动 → 带 token 回读页面（**HTTP 200**，`__DSH_BOOT__` 图里有
`dsh-molbio-tools/client.js`）→ `plugin remove` → 再 `--dump-config`（`molbio` 引用 **0** 处）。
装 tarball 而不是目录，是因为 tarball 同时证明 `files` 白名单带全了运行文件。

### 5. 未做 / 边界

- **`0.2.1-rc.3` 没有验证**，因此标 `unknown`。拿到该版本后按
  [docs/workflow.md](docs/workflow.md) 第 4 节的升级流程重跑 `preset-health` / `drift-probe` /
  一次性 profile，再把它改成 `compatible`。
- **预检的另外两条（保护命名空间、身份一致）不是改包能解决的**：本包已自行消掉
  `SUBMISSION_BUNDLE_PATCH_INVALID`；剩下两条的证据、代码位置与三个可执行请求写在
  [docs/store-preset-exemption.md](docs/store-preset-exemption.md)（可直接贴到 issue 的短版已并入该文件）。
- **工具行为与 benchmark 一律不动**：60 个工具的输出与 0.21.0 相同，按规则 6 的"没变就不必跑
  模型"；`bench --offline` 仍在 `npm test` 里，期望值照样逐条校验。

### 6. 版本与验证

- 根包 `0.21.0 → 0.21.1`；面板 `0.1.4`（见 §2）。
- `npm test` 全绿：smoke、画面四套、客户端四套、contract 16 项、drift-probe 14 条突变、
  preset-health 30 行、release 13 项、benchmark 四道守卫 + `bench --offline` 61 题。
- `node build/preset-patch.mjs --check` 与 `node build/client-bundle.mjs --check` 均报告与源一致。
- `node build/release-preflight.mjs --tag v0.21.1`：本地不变量全过；npm 上 `dsh-molbio-tools`
  已有 0.21.0、本版按 `publish` 处理；面板 0.1.4 尚未发布。
- 文档同步：maintainer 的版本号、roadmap 的当前状态、history 的版本一览与本段、store-evidence
  的 tarball 名与文件数。

## [0.21.0] — 2026-10-23（DSH 0.2.1-rc.2 适配；两条 benchmark 欠账清零）

**工具数不变（60），插件行为零改动。** 这是一次"只跟上游走"的版本：0.20.1 之后本机 harness
升到 0.2.1-rc.2，`npm test` 立刻红了三处——组合漂移、契约断言、以及一条依赖旧 fixture 的
漂移探针。三处都不是插件退化，但每一处都属于**守卫在说谎**，所以按发布阻断处理。

### 1. preset 行清单按 0.2.1-rc.2 逐行重抄（12 处结构差异）

- 上游 `standard` **新增** `time-context`、`tool-schedule`、`tool-plugin-market`；
- **删除** `tool-subagent-codex` / `tool-subagent-claude-code`（两个 `disabled: true` 的可选
  provider）与 `tool-ralph`；
- **去掉** persona 的 `suffix: Your working directory is {{cwd}}.`，以及 `tool-subagent` /
  `tool-subagent-fork` 的 `backgroundMode: continuable`；
- plan-mode 的段落文案改为 "until the user approves your plan through exit_plan_mode…"。

`agent.cordis.yml` 现在是上游 `config.plugins:` 块的**整体去缩进** + 末尾一行 `tool-molbio`；
0.2.1 的上游文件不带行内注释，因此行内注释随之消失，来源与升级规则集中写在文件头部。
`preset.patch.yml` 由 `build/preset-patch.mjs` 重新生成。

### 2. `test/contract.mjs`：两条断言不再锚在 minified 字面量上

- **client 入口**：改为按包自己的 `exports["./client"]`（`browser` 条件）解析。
  0.2.1-rc.2 把 `@deepseek-ai/dsh-client-connection` 移到 `lib/client.browser.js`，旧断言
  硬编码 `lib/client.js`，会把一个加载正常的包判死；同时 Web shell 已是打包产物、不再出现
  `require("包名")`，"seeded into the shell" 兜底只剩代码路径。新增两个对照：没有
  `./client` 导出的包必须解析为 `undefined`，以及移动过的入口必须解析到真实文件。
- **`presentationMeta`**：0.2.1 删除了 `exec.parent === void 0` 闸门（投影移进
  `createSuccessResult`，对每次成功执行都做）。断言改挂到卡片真正消费的东西：投影被
  `snapshotProjection` 记录、并以 `meta` 附到成功结果上。

### 3. `drift-probe`：突变样本换成上游仍存在的行

上游删掉 `tool-ralph` 后，那条"上游 `disabled: true` 被丢掉"的突变在**空转**（`withRow`
找不到目标，什么也没改，守卫却"通过"）。改用上游仍以 `disabled: true` 发布的
`tool-plugin-manager`；14 条突变全部仍能被抓住。

### 4. benchmark：profile 重建、两条欠账清零

- preset 新增的两行宿主可承载行（`time-context`、`tool-schedule`）进入 headless profile，
  `benchmark/profile.mjs` 重建 `molbio-bench`：**12 行宿主行，仍注册 60 个工具**。
- `methylation-block` 与 `qpcr-primers` 的冻结响应停在 0.16.0 之前，`benchmark-score` 每次
  都点名。本版用一次完整真实模型跑重录，并用 `_freeze-trace.mjs --replace` **只替换这两条**，
  其余 47 条保持原样；`run.amendments` 记录每条替换来自哪一次跑分。fixture 现为
  **49 条记录、0 条 suspended**。
- 完整跑分（2026-10-23，DSH 0.2.1-rc.2，61 题）：**58/61** 通过，tool selection **60/61**、
  arguments **60/61**、final answer **59/61**；11.2M tokens / 2161 s。
  - `protein-props` 的失败是**断言不认千分位逗号**（答案写 `1,490`，断言写 `/1490/`）——
    与 0.20.0 修过的 `/3935/` 同一类，当时漏了这一条。已改为 `1[,.]?490`，`--replay` 后
    **59/61**。
  - 剩余两条是**真实的模型遗漏**，不是产品缺陷：`dilution-math` 答案正确（50 µL + 950 µL）
    却从未调用 `molbio_lab_math`；`batch-analysis` 写出了 CSV，但最终回答只说"报告已生成"，
    没有报出指令要求的长度/特征数。
- `_freeze-trace.mjs` 新增 `--replace id[,id…]`：只重录被修复作废的条目，其余记录与顺序原样
  保留，并在 `run.amendments` 里写明每条替换的来源跑分——**替换的是真实录制，不是手改**。

### 5. 未做 / 边界

- **`png_path` 仍然不做**：`contract` 的"工作区仍不能存二进制文件"断言在 0.2.1-rc.2 上**仍然
  通过**，说明上游 fs 缝依旧是 text-only；触发条件未到。
- **面板版本保持 0.1.3**：`lib/client.js` 逐字节未变，`release-preflight` 复核为
  "already published with identical bytes"，因此不 bump。

### 6. 版本与验证

- 根包 `0.20.1 → 0.21.0`；DSH 基线钉 **0.2.1-rc.2**（`.github/workflows/{test,release}.yml`、
  preset 头注、`docs/workflow.md`、`docs/roadmap.md`、`docs/maintainer.md`）。
- `npm test` 全绿：contract 16/16、drift-probe 14 条突变、preset-health 30 行全过、release
  13 项、benchmark profile/score/coverage/changed、`bench --offline` 61 题。
- 文档：roadmap 状态、history 的 v0.21.0 段（三条教训）、workflow 的升级提示同步。

## [0.20.1] — 2026-10-18（插件专属图标）

**工具数不变（60），运行时零改动；包内只多一个 746 B 的 SVG。**

### 1. 插件管理器为什么一直显示默认插画

DSH 的插件管理器从包根的清单 `icon` 或导出的 `./icon` 读取展示图，读到的字节会转成
base64 data URL 交给 `PackageArtwork`；两者都没有时保留面板默认插画。本包此前既没有
`icon` 字段也没有 `./icon` 导出，因此卡片和插件行一直是默认图——不是缓存，也不是
安装坏了，而是**展示元信息根本没声明**。

### 2. 图标：透明底双螺旋，按 30/36 px 的展示尺寸设计

`icon.svg`（64×64 viewBox，746 B）是原创的双螺旋：青绿 `#0D9488` 与蓝 `#2563EB`
两条主链、四条琥珀 `#F59E0B` 碱基对，圆头描边、无渐变/字体/外部引用。透明底是刻意的：
插件管理器把它放进 40×40（行）和 48×48（卡片）的圆角框里，图本身再加一层背景会变成
“框中框”；不留背景也让同一张图在浅色和深色主题下都成立。主链可视范围约 28×58（64 单位
画布），在 36 px 卡片和 30 px 行图标上仍能读出双螺旋，20 px 时退化为可辨的轮廓。

### 3. 接入：导出、白名单，以及一个 gitignore 例外

- `package.json` 的 `exports` 增加 `"./icon": "./icon.svg"`，`files` 白名单加入
  `icon.svg`；本包 `files` 是白名单而不是默认全带，漏了它 `npm pack` 就会静默丢掉图标。
- 根目录的 `/*.svg` 规则原本用来挡住工具生成的图（`logo.svg`、质粒图等），新增
  `!/icon.svg` 例外，图标才能作为源文件提交；git 忽略与 npm `files` 是两套规则，不能只改
  一处。
- 不新增依赖、不改 `dsh.client`、不改 preset 行清单；已安装的 profile 是指向本目录的
  junction，重新读取 manifest 即可看到，不需要重装。

### 4. 验证

- `createRequire(...).resolve('dsh-molbio-tools/icon')` 解析到包内 `icon.svg`；
  `npm pack --dry-run --json` 的 118 个文件中包含它。
- 用本包自己的 `svgpng.mjs` 光栅化：64×64，`unsupported: []`；另按 36/30/20 px
  下采样检查过轮廓。
- `test/contract.mjs` 16/16；`test/release.mjs` 13/13（本机沙箱下按该测试自带的
  `npm_config_user_agent` 兜底跑通）。
- 根包 `0.20.0 → 0.20.1`；面板 `0.1.3` 不动（`lib/client.js` 未变，发布前置检查不会
  要求面板 bump）。标题/描述仍回退到 `package.json` 的包名与长描述；本次没有新增
  `locale/*.json`，如果要本地化展示文案，应作为独立改动。

## [0.20.0] — 2026-10-17（Cas 家族几何、qPCR 订购/配平、批量分析与静默位点突变；并入 0.19.1 硬化）

**工具数 58 → 60，benchmark 56 → 61 题（60/60 覆盖）。** 这一版把 0.19.1 计划的四项硬化直接并入，
并落地 roadmap 2.3 / 2.5 / 2.7 / 2.8 与 survey #8。Cas12a/Cas13 不是"再加一个 PAM 字符串"：
原来的 `findProtospacers` 把 3' PAM、20 nt 和 3' 种子写死在几何里，对 Cas12a/Cas13 会给出**生物学上错误**的
坐标与评分，因此这一版把家族几何做成一张表，并补上了反向链脱靶定位的静默错误。

### 1. 并入的 0.19.1 硬化（原计划单发 patch，现随 0.20.0 一起）

- **Smith-Waterman 的 DP 矩阵上限**：`molbio_align` 在分配前拒绝超过 50,000,000 cells 的输入对，
  而不是让两个几百 kb 的序列把宿主进程的内存吃光；工具描述同步说明"对齐窗口或改用
  `molbio_verify_sanger`"。`test/smoke.mjs` 用 10 kb × 10 kb 的输入证明拒绝发生在分配之前。
- **SnapGene/PubMed XML 数值实体**：`&#999999999;` 曾让 `String.fromCodePoint` 抛出 RangeError
  并逃出整个解析器；现在越界码点与代理项按字面文本保留，合法实体（含星形平面）照常解码。
- **`molbio_sequence_logo` 的并发声明**：它写共享默认路径 `logo.svg`，之前却默认 `safe`；
  现与其他画图工具一致声明 `safe: false`。
- **npm `files` 白名单**：不再整目录带 `benchmark`，改为 `benchmark/*.mjs`、`benchmark/tasks`、
  `benchmark/README.md`，因此 `.gitignore` 里的本机 `benchmark/reports/` 不会再被打进包
  （此前约 1.4 MB）。`test/contract.mjs` 直接禁止裸 `benchmark` 条目。

### 2. roadmap 2.5：Cas12a/Cas13 家族几何（以及反向脱靶定位缺陷）

- `crispr.mjs` 新增 `CAS_FAMILIES` 表：SpCas9（3' NGG / 20 nt / 3' 种子）、SaCas9
  （3' NNGRRT / 21 nt）、Cas12a（**5' TTTV / 23 nt / 5' 种子**）、Cas13a（RNA / 3' H PFS / 28 nt）、
  Cas13b（RNA / 5' D + 3' NAN / 30 nt）、Cas13d（RNA / 无 PFS / 22 nt）。PAM 校验现在按
  **PAM 的哪一侧贴近 protospacer** 检查简并位，而不是一律要求首位为 N——`TTTV` 因此不再被误拒。
- **Cas13 不是 PAM**：它有 PFS **偏好**，工具报告 PFS、按缺失扣分并明确说明"不是硬性 PAM"；
  只有 `require_pfs=true` 才过滤。Cas13 的 `tm_celsius` 返回 `null`，因为对 RNA guide 报 DNA
  NN Tm 是另一个分子；工具描述与渲染都写明这一点。
- **反向链脱靶定位是真 bug**：索引把每个 k-mer 记在 top-strand 起点，旧 `finalizeSites` 却对
  反向命中减去 `guideLength-1`，使它们整体偏移 19 nt 并大多越界丢弃——正向 fixture 永远看不见。
  现在两种链都从 `entry.position` 起算，PAM 按 5'/3' 侧与链向取 top-strand 窗口；新增的
  smoke fixture 在 forward guide 与 reverse perfect copy 之间互指，断言反向脱靶 `start/end/pam`
  与 0 mismatch。
- 新 benchmark：`crispr-cas12a`（5' TTTV、23 nt、坐标 9-31）与 `crispr-cas13`（RNA、PFS A、28 nt）。
  `test/smoke.mjs` 另钉住 Cas12a/Cas13a 的几何、PFS 过滤与错误路径。

### 3. roadmap 2.8：TaqMan MGB 与订购 CSV

- `probe_chemistry: 'mgb'` 使用 13-20 nt、未修饰 NN Tm 48-60 °C 的窗口；**MGB 修饰的 Tm 不被
  NN 模型预测**，因此报告的是未修饰 Tm，并以 `tm_model` 与 notes 明确要求向供应商复核。
  MGB 不施加"探针 Tm 高于引物"的未修饰差值罚分（那会把每个 MGB 候选都罚掉）。
- 新增 `taqmanOrderRows` / `taqmanOrderCsv`：每条 assay 三行（F/R/P），列含 5'/3' 修饰、规模、
  纯化与说明；MGB 默认 `NFQ-MGB`，5' 默认 FAM。`save_path` 写 CSV；不传则只返回结构化 order。
- 标准 chemistry 的默认值、排序与已发布数值保持不变（smoke 的 9 assays 与 pinned probe 仍绿）。

### 4. roadmap 2.7：多重 PCR 的退火温度与浓度配平建议

- `checkMultiplex` 新增 `annealing`：最低引物 Tm − `annealing_offset_c`（默认 3 °C），
  给出 ±`annealing_window_c` 范围、最低 Tm 引物、Tm 离散度与是否超过警告阈值。
- 新增 `primer_concentrations` 与 `concentration_note`：默认 200 nM；当扩增子大小比 ≥ 2 时，
  最短的降到 150 nM、最长的升到 300 nM，并明确这是**起始点**而非实测最优。
- 这些是清晰标注的规则性建议，notes 写明"不是热循环优化，需跑梯度"。

### 5. roadmap 2.3：批量分析 + CSV/TSV

- 新模块 `batch.mjs` 与新工具 `molbio_batch_analyze`：扫描目录（可递归）或显式 paths，复用
  同一批 FASTA/FASTQ/GenBank/SnapGene 解析器，输出一张 CSV/TSV。
- 每行：格式、拓扑、条目数、总长、GC%、N%、特征数、平均长度；`analysis: orf` 加 ORF 数/最长
  ORF，`analysis: enzymes` 加指定酶的位点数，`all` 两者都加。单个坏文件变成一行 `error`，
  其余文件继续；文件/字节上限与 `truncated` 都显式报告。
- 拓扑按 GenBank/SnapGene 声明优先（环状质粒的位点计数不会被当成线性）；无声明时才用
  `circular` 参数。新 benchmark `batch-analysis` 同时读 `pUC118.gb` 与 `pUC118.dna`。

### 6. survey #8：静默酶切位点突变

- 新模块 `silent-site.mjs` 与新工具 `molbio_silent_site_mutagenesis`：只在同义密码子内枚举，
  因此**蛋白序列按构造不变**；输出逐碱基变化、密码子前后与氨基酸、可直接喂给
  `molbio_mutagenesis_primers` 的 mutation texts、以及突变后序列。
- 支持 remove/add、frame 1-3、可选 `host`（按 e_coli/yeast/human 密码子偏好排序）与区域限制；
  只接受识别序列无简并碱基的酶（`GGTNACC` 这类直接拒绝而不是猜）。
- 新 benchmark `silent-site` 钉住 EcoRI 的 `C12T`（TTC→TTT，Phe）与突变后序列。

### 7. 版本、基线与文档

- 根包 `0.19.0 → 0.20.0`，面板 `0.1.2 → 0.1.3`（客户端产物因 crispr/taqman/multiplex 改动而变，
  两个 npm 条目需分别发布）。
- **DSH 基线 `0.1.7-rc.1 → 0.2.0-rc.2`**：`.github/workflows/test.yml` 的 pin、roadmap/maintainer/
  workflow 与 preset 头注释同步；`preset-health` 在 0.2.0-rc.2 上仍为 30 行全过（行清单无需改动）。
- README/preset 描述/工具表/benchmark 计数同步到 **60 tools / 61 tasks**；新增模块进入 npm
  `files` 白名单与目录树。
- **未做**：`benchmark-score` 里 2 条 0.16.0 之前的冻结响应（`methylation-block`、`qpcr-primers`）
  仍是 suspended；本次没有用真实模型重录，测试输出会继续点名这两条，而不是假装它们已通过。

### 8. 发布前完整 benchmark（2026-10-17，真实模型）

- **61 题首跑 55/61**：tool selection **61/61**，arguments **59/61**，final answer **57/61**；
  12.7M tokens / 1747 s。
- **新功能任务全部通过**：`taqman-mgb`、`crispr-cas12a`、`crispr-cas13`、`silent-site`、
  `batch-analysis`。`multiplex-panel` 在把"退火温度/浓度"明确写进指令后复跑通过。
- **4 个失败是断言写死格式，不是产品缺陷**：`plasmid-digest`（模型写 `2,840`）、
  `protein-props`（`3,935`）、`codon-optimize`（`EcoRI-free`）、`chart-volcano`
  （任务要求 `de.svg`，断言却写 `volcano.svg`）。修正后 `--replay` 四题全部转为 PASS。
- **1 个真实可用性缺陷**：`molbio_extract_region` 的 schema 广告 `sequence`，但
  `resolveVector` 只读 `vector`，于是文档里写的参数被静默忽略、调用报
  "provide either vector or vector_path"。现在 `vector`/`sequence`/`reference` 三个已声明别名
  都接受，smoke 增加回归断言。该任务的真实模型复跑因 DSH 沙箱对 headless 子进程的审批限制
  未完成，因此发布时的实测口径是 **60/61**（这一题以 smoke 回归 + 修复代码为准，而不是假装已跑）。
- benchmark 工具本身未改；全量首跑使用了一次性更宽沙箱来启动 headless DSH 子进程。

## [0.19.0] — 2026-10-11（环形树的旋转多行标签；比对后处理套件；持续交付）

**工具数 57 → 58。** 这一版是 [roadmap](docs/roadmap.md) 2.4 与 2.2 两条候选的落地：
前者修一个**画面正确性缺陷**，后者补一个**比对之后该问的问题**；另外把发布本身做成了 CD。

### 1. 环形/扇形布局的长叶名曾整行画出画布（roadmap 2.4）

**症状**：`molbio_phylogenetic_tree` 的 `rectangular` 布局早在 v20 就把长叶名折成
`<tspan>` 多行，而 `circular` / `fan` 一直是**整行**旋转着画出去的。位置靠
`labelLength * leafFontSize * 0.62` 这个**猜出来的**余量决定，名字比它长就直接跑到画布
外面——没有任何裁剪、也没有任何提示，只是墨迹落在框外。

**修法（三层）**：

- `font-metrics.mjs` 新增 `rotatedDepth(width, angle, height)`：一段文字绕基点转 θ 后
  在**原竖直方向**上占的深度是 `W·|cos θ| + H·|sin θ|`。这个数是"标签还剩多少地方"
  的度量，也是**折行预算与旋转之间唯一正确的换算**。
- `svgio.mjs`：`textSpanLines` 增加 `rotate`——transform 加在**父 `<text>`** 上，而不是
  `<tspan>` 上。这不是选择：光栅化器把 `<text>` 的 transform 应用到它排出的每一行，而
  对 `<tspan>` 自带的 transform 是**计入 unsupported 并上报**（不猜位置）。`wrapTextLines`
  增加 `depth` / `angle`，把深度预算按 `1/cos θ` 换算回基线宽度。
- `phylo.mjs` 的径向分支：折行 → 以**锚点自身**为旋转中心旋转整块 → 用**四个角是否都
  落在绘图矩形内**做精确判定 → 不满足就逐级缩小字号。半径不再是面板的固定比例，而是
  **由实测的标签深度反推**（`halfExtent - deepestLabelDepth`）。

**实现时才暴露的四个偏差**（计划里没有的，每一个都是量出来的、不是想出来的）：

1. **余量公式的坐标系搞错了**。"标签沿半径还有多少地方"是**旋转后局部 x 轴上的参数**，
   不是页面上的像素距离；把两者混着算，就会在接近竖直的方向算出 1.4 px 而真实答案是
   149 px——于是每个折行预算都被夹到下限，长名字变成 6 px 的窄列。
2. **`axisDistanceToEdge` 的分子写反了**：`dy < 0`（朝上）时用了**下边界**的距离。这条
   与上面那条同源，症状也一样。
3. **折行宽度不能随角度变**。试过三种角度相关规则，全部实测失败并被记录在代码注释里：
   按深度预算折（有的角度窄列、有的角度长行）、按射线余量折（竖直方向射线极长，50 字符
   名字折成九行柱）、以及最小化 `W·|cos θ| + H·|sin θ|`（数学上的极值，也是窄列）。
   眼睛要的是**每个角度都差不多长的几行**，所以宽度是固定的，随角度变的只是**行数**，
   由角点判定与缩字循环处理。
4. **旋转文字的墨迹比几何宽度宽约 1 px**。光栅化器用 `max(0.7, size·0.11)` 宽的圆角描边
   画字形，所以预算必须再留 `strokeMargin + LABEL_INSET`——这是**逐标签量像素**发现的，
   靠推公式发现不了。

**回归守卫**（`test/svgpng.mjs`，22 → 23 项）：12 个叶、50 字符名字的树，断言每个标签都是
**多行** `<tspan>` 块、每行共享同一个基线 x、非水平方向的标签真的带 rotate 与正确的
anchor，并且**没有任何标签墨迹进入面板边框带**——后者与"只有面板装饰"的同结构文档比对，
所以标题和边框不会被误当标签。**这条守卫能证明自己会失败**：把 anchor 全部强制成
`start`（v19 的症状）即红。同一批改动里还试过"关掉缩字循环"与"去掉余量内缩"两种变异，
前者不红——因为 12 个叶的 fixture 在 11 px 本来就放得下——于是把 fixture 从 8 个叶改成
12 个，并改用请求 15 px 的对照来钉住"能放下就不缩"这一侧。

### 2. 新增 `molbio_alignment_postprocess`：比对之后该问的四件事（roadmap 2.2）

新模块 `align-post.mjs`（纯计算、零依赖，IUPAC 一律从 `lib.mjs` 取，**不新增第八份字母表**）：

- **共识**，三种口径由 `consensus_mode` 选：`plurality`（默认，得票达
  `consensus_threshold` 就给该残基，否则给观察到的碱基的并集码）、`union`（一律并集码）、
  `strict`（达阈值给残基，否则给 `N`——混合位点绝不能伪装成一个碱基）。**平票取字母序
  首个**，与 `conservationAnalysis` 一致，是确定性约定而**不是**并集码。
- **按缺口比例修剪**：`max_gap_fraction`（默认 0.5）以上的列被报出，列号是**修剪前的
  原始 1-based 坐标**，所以与输入仍然对得上；只报"哪些列会走、还剩多少列"，
  **不返回修剪后的比对**。
- **两两同一性矩阵**：分母是"两行中至少一行有残基"的列，**双缺口列被排除**。
- **逐列覆盖度**：非缺口比例、均值/最小值、完全覆盖列数、低于 `coverage_threshold`
  （默认 0.8）的列清单。

**为什么另起一个工具而不是扩 `molbio_conservation`**：其中两件事需要 `msa.mjs` 刻意
**没有**的语义，改动它就会悄悄挪动已发布版本报出的数字。文档与渲染文本都点名了这一点：

| 统计量 | 本工具 | `molbio_conservation` |
| --- | --- | --- |
| 同一性分母 | 非双缺口列 | **全部列** |
| 同一 fixture 的均值 | **37.17%** | **32%** |
| 逐列 identity 均值 | —— | 70.34%（第三个不同的统计量） |

`test/smoke.mjs` 把这三个数**并排钉住**，附逐对手算表（1v2 80、1v3 60、1v4 40、2v3 75、
3v4 66.67…），因此"两套口径合并"会红。超 50 条序列时矩阵**省略而非截断**，摘要仍覆盖每一对。

**benchmark**：新增 `alignment-post` 任务（56 题，58/58 覆盖）。它刻意钉住**两个阈值互相
独立**：fixture 里 103 列低于 0.8 覆盖度，但缺口比例只有 0.25，**默认阈值下一列都不修剪**
——把两者混为一谈的模型会报出一个被修剪的比对。期望值全部由 `benchmark/_probe.mjs` 实测，
两条离线门（`--offline` 与 `benchmark-coverage`）全绿。

### 4. 持续交付（CD）：推一个 tag 就发完

> **首发必须手动做一次，这是 npm 可信发布的固有限制，不是配置错误。** 推 tag 跑 CD 会以
> `npm error code ENEEDAUTH` / `need auth` 失败——Trusted Publisher 是**逐包**在 npmjs.com 上
> 配置的，包名还不存在时 npm 没有可认证的对象。**0.19.0 的第一次真实运行就是这样失败的。**
> 更值得记的是**当时的 preflight 已经检测出"包不存在"，却只打印一条 note 就放行**：一个检测到
> 条件却不据此行动的守卫不是守卫，只是一行日志。现在 `publishPlan()` 把每条注册表状态落成
> `publish` / `skip` / `refuse` 三个动作，首发与"npm 已有更新版本"都是 `refuse`，workflow 的发布
> 步骤读 `steps.preflight.outputs.publish_*`，于是**在碰注册表之前**停下并打印准确的首发步骤。
> 完整顺序（含必要时如何安全地强制移动 tag）见 [workflow.md](docs/workflow.md) 第 4 节。

`.github/workflows/release.yml` 把「发布流程」第 4 节那套手工步骤变成流水线。**触发条件是推
`v*` tag**，不是推 main——版本号就是"这是一次发布"的决定，而 tag 是唯一不可能被顺手推出去的东西。

流水线在**被打 tag 的那个提交上**重跑全套 `npm test`（tag 可以指向任何提交，而 `test.yml` 是被
并行触发的，所以"测试过了"不是这个 job 能假设的前提），再过发布前置检查，然后**分两步**发布
两个 npm 条目（在仓库根跑两次 `npm publish` 会把根包发两遍——这是 v20 已经记录过的坑），
最后把 CHANGELOG 里**该版本那一段**抽出来建成 GitHub Release。

**凭据是没有凭据**：用 npm 的 **Trusted Publishing**——job 出示 GitHub OIDC token
（`id-token: write`），npm 换成一张**限于本仓库 + `release.yml`** 的短期凭证。仓库里不存在任何
长期密钥。代价是 npm 必须先知道这个包，所以**两个包的首次发布必须由人手动做一次**，然后在
npmjs.com 上为每个包配置 Trusted Publisher。三条坑都写进了守卫或文档：

- **设了 `NODE_AUTH_TOKEN` 反而会关掉可信发布**（npm 见到 token 就不走 OIDC），所以 workflow
  **故意不设**它，`test/release.mjs` 直接断言文件里没有对它的赋值、也没有任何 `secrets.` 引用；
- **首发时 `npm publish` 的报错是 404**，看不出真正原因——所以 `release-preflight.mjs` 先问注册表
  "这个包存在吗"，包不存在就明确说"这是首发，必须手动做一次"；
- **面板包的版本线是独立的**（v20 计划：`0.1.1 → 0.1.2`），但两者共用**同一份**客户端源码，所以
  浏览器半一改面板产物就变，版本不动就会被 npm 以"同版本不可重复发布"拒绝。preflight 因此把
  **已发布版本的 `lib/client.js`** 通过注册表 tarball 抓下来，在进程内解 tar，与工作区逐字节比对。

新增 `build/release-preflight.mjs`（只检查**只有发布时才会问**的问题；产物新鲜度与 `files`
白名单已经在 `test/contract.mjs` 里，不重复）、`build/release-notes.mjs`（发布说明从 CHANGELOG
派生，不存在第二份描述）与 `test/release.mjs`（把每个决定函数**用变异输入驱动**：tag 写错、
版本漂移、CHANGELOG 缺段、面板版本没 bump、tar 读错文件、根变成 workspace、workflow 里出现
token——见「守卫必须被证明会失败」）。

**刻意不做**：自动版本号（版本是人的决定）、自动回滚（npm 的 `unpublish` 有 72 小时窗口且会
破坏已装用户；正确做法是发更高版本，必要时 `npm deprecate` 标记坏版本）。

### 3. 文档漂移与平台（0.18.4 的同类，本次一并结清）

- **`font-metrics.mjs` 被两处现行规则文档写成"宿主侧专用、不进客户端产物"——它明明在产物里**。
  `build/client-bundle.mjs --check` 列出它在 19 个模块之中，`test/contract.mjs` 断言它
  **必须**在模块图里，而它自己的头注释就写着"This module IS part of the client bundle"。
  已改正 `docs/rules.md` 第 5 节（并写明照错的声明去"修好"它就会删掉一个面板必需的模块）、
  `docs/maintainer.md` 与 `README.md` 的目录树。历史文档（`CHANGELOG`、`v19-plan`、
  `v20-plan`）当时保持原样；其中施工计划在 2026-12-14 文档整理时删除。
- `docs/maintainer.md` 的包版本 `0.18.3` → `0.19.0`。
- **CI 的 node 矩阵、`engines.node` 与该处注释三处一致**，都是 26（本机开发版本），
  不再是"矩阵测下限、注释说下限、engines 写下限"的三方各说各话。
- 工具数变化同步的四处（README 表与计数、`preset.yml` 描述、`index.mjs` 顶部注释、
  `agent.cordis.yml` 的 `tool-molbio` 注释）与 benchmark 任务数（55 → 56）一并更新。

## [0.18.4] — 2026-10-10（清掉余下的债：文档漂移、benchmark 层的死角、套件与平台）

**工具数不变（57）。** 这一版收尾：没有新的工具缺陷，全是"记录与事实不符"和"守卫够不着"。

### 文档漂移（每一处都曾把错的路径或错的数字递给读者）

- README 里那段"改注释的措辞规则"**删掉**：它描述的 `test/svgpng.mjs` 子串搜索早已不存在
  （0.18.0 改成结构性断言），roadmap 3.5 也早就写着"该规则已从 README 移除"——只有 README 自己
  还留着它，而且与它上面三段的说法相反。
- `benchmark/tasks.json` 自 0.15.x 起就是 `benchmark/tasks/*.json`：**七处**引用（benchmark/README、
  workflow、maintainer、README、`.gitignore`、`run.mjs`、两个 `_probe`）已改正。
- 任务数 `52 条` → `55`（roadmap 3.2）；`52 个工具` → `57`（client-panel 两处、`client-bundle.mjs`
  的注释）；maintainer 的"rules.md 第 6 节" → 第 7 节（v0.14.0 拆文档时的错位）。
- `docs/workflow.md` 的测试清单补上 `test/charts.mjs`（它从 0.17.0 起就在 `npm test` 里）。
- 历史文档（CHANGELOG、v20-plan、route-b）当时**保持原样**：它们记录的是当时的事实，改掉就是伪造记录。
  （`v20-plan` / `route-b` 在 2026-12-14 文档整理时删除，有效结论并入 roadmap/history。）

### benchmark / 测试层的死角

- **`bench:profile:check` 曾被并入 `npm test`，CI 两个平台随即都红在 `Run the suite`——已回退。**
  它比较的是**本机生成**的 profile（`$DSH_HOME/profiles/molbio-bench`），而 CI 从未生成过它，仓库也
  载不了它（里面是绝对路径与指向本 checkout 的 `file:` 依赖）。`test/benchmark-profile.mjs` 的头注释
  早就写着"**刻意不检查磁盘上的 profile 目录**：那是一条由另一个命令生成的、用户自己的路径"——
  我没先读它就动手。顺带把这个失败的两种状态拆开：以前"没生成过"和"生成了但过期"都打印
  `profile STALE`，现在前者打印
  `profile ABSENT (this compares the profile THIS machine generated — not part of npm test)`，
  并把原因写进 `benchmark/README.md`，免得下一个人再试一遍。
- **两个孤儿 builder 删掉**（`plasmid-map`、`restriction-map`：任务改名后留下的，永远不会被调用，
  也就永远不再验证任何东西；其中一个还带 `type: 'FIXTURES.CDS'` 这个字面量笔误）。新增**反向检查**：
  从源码读出 builder id，断言每一个都对应真实任务。
- **夹具前提有了守卫**：`genbank-parse` 让模型比较 `pUC118.gb` 与 `pUC118.dna`，而这两个文件是各自
  手写的（旧注释声称由 `benchmark/_make-genbank.mjs` 生成——**该文件根本不存在**）。现在断言两者的
  序列逐碱基相同（实测 3162/3162），前提被破坏时会红。
- **`--offline` 现在真的听 `--tools` / `--changed` / `--tier`**：以前这些标志被完全忽略——看起来
  缩小了检查范围，实际整套照跑。默认仍是**全量**（`--offline` 的语义是"校验全套期望值"），
  显式 `--tier core` 才是 14 题。

### 代码

- `protein.mjs` 的避让酶表是 `lib.mjs` 酶表的**第二份副本**（81 条识别位点，逐条比对全部一致）
  ——现在只留**酶名清单**，位点从 `lib.mjs` 推导。与 IUPAC 那次同理：能收敛是因为先证明了等价。
- `plot.mjs` 四处对用户输入的校验抛的是**裸 `Error`**（rules.md 第 7 节要求 `MolbioInputError`），
  已统一。
- 删掉五处**死导出**（`BUFFER_TABLE_ENZYMES`、`METHYLATION_MARKS`、`DEFAULT_PROTOCOLS_FILE`、
  `DEFAULT_EXPERIMENTS_FILE`、`isUnambiguous`）：定义之后全仓无任何引用，连自身文件都不用。
- `test/smoke.mjs` 的 MSA 不变式（"每一行去掉 gap 等于输入"）此前只断言**一行一个夹具**，
  现在对三组夹具的**每一行**断言，并补了长度差更大的输入。

### 套件与平台

- **套件不再依赖宿主分隔符**：`test/smoke.mjs` 184 处、`test/map-card.mjs` 3 处宿主路径字面量收敛为
  两个助手（`at()` 造工具参数、`shown()` 造工具 `join` 之后的形态），根由 `process.platform` 决定。
  验证方式（本机不是 Linux）：把根临时强制为 `/tmp` 后两个套件**仍然全绿**——断言现在与分隔符无关，
  而不是"在 Windows 上碰巧对"。
- **CI 同时跑 `ubuntu-latest` 与 `windows-latest`**（此前只有 Windows，原因就是上面那条）。
  `DSH_HARNESS_ROOT` 的推导改由 **Node 做路径运算**（Windows 是 `<prefix>/node_modules`，POSIX 是
  `<prefix>/lib/node_modules`），所以同一个步骤在两个平台都成立。
- `lib.mjs` / `crispr.mjs` 的工作区副本本来就是 CRLF（仓库行尾混杂），已统一为 LF，与
  `.gitattributes` 的 `eol=lf` 一致。

## [0.18.3] — 2026-10-10（余下的静默错误；IUPAC 字母表收敛为一处）

**工具数不变（57）。** 三条解析路径不再"数字看着对、含义对不上"，一个坐标约定被写清，
一张手抄了七遍的参考表收敛为一处。

### 1. `molbio_align` 的跨度：文档说 1-based，字段是 0-based

`a_start`/`b_start` 是 **0-based 偏移**，`a_end`/`b_end` 是 **0-based 排他**结尾，而工具描述写
"aligned spans (1-based)"，schema 里四个字段**没有任何说明**。渲染文本用 `+1` 补偿，所以读文本
的人不会踩到，读字段的人会。现在描述与四个字段说明都写明约定，两侧都有断言（字段 `0/4`、
文本 `sequence2 1-4`）。顺带删掉 `pos1` 一个**只会产生 NaN** 的回退：它引用的正是那个"为空"的
值；三种差异类型都必然带 `trace_pos`，所以那段代码既不可达又有害。

### 2. `molbio_golden_gate` 推荐自己会拒绝的酶

参数描述把 **SapI / BspQI / LguI** 列为可用，而模拟器对 3 bp overhang 一律拒绝（它只搭标准
4 bp 接头）；连**报错信息本身**也在推荐 SapI/BspQI。模型照描述选 SapI 就是死路。两处都已修正，
并新增一条**推导式守卫**：从描述里读出它宣称的酶名，逐个断言"在酶表里、且 overhang 为 4"
——把 SapI 加回描述即失败。

### 3. SnapGene：序列包截断曾静默变短

DNA 包自带长度，但代码只检查"文件还没结束"。文件短于声明长度时 `slice` **静默截断**，读出一个
更短的序列——序列读取器最不该悄悄做的事。现在直接报 "the DNA packet runs past the end of the
file"。尾部可选 XML 包的宽松处理保留并注明理由（写入器会留尾部填充），并说明它**只能**丢掉
可选注解、丢不到序列。

### 4. Sanger：质量值可能与碱基错位

`readBases` 会对碱基串 `.trim()`，`readQualities` 却原样返回数组——PBAS2 前部若有填充，其后
**每个质量值都错一位**，而低质量过滤与 `verdict` 正是用这些数字算的。现在两者**一趟读出**：
填充连同它的质量一起跳过；只有"每个碱基都有对应质量"时才返回质量（错位的质量比没有更糟）。
回归测试用带前导填充的合成 ABIF 钉住（旧实现读出 39.9 而不是 40）。另外 `.fasta` trace 里有多条
记录时不再把它们拼成一条，而是明确拒绝。

### 5. GenBank：被丢弃的特征与自相矛盾的长度

位置读不出的特征一直**静默消失**（现计入 `features_skipped`）；`LOCUS` 声明长度与 `ORIGIN`
不符时工具静默采信序列长度（现回 `length_declared`，并在渲染文本里说明用的是哪一个）。

### 6. 客户端：远端地图标记解析失败不再是一片空白

`mapCardView` 的边界检查只看首尾标签，标记真解析不了时卡片**保留着 "N feature(s)" 的标题、
下面空着**，没有任何说明。现在显示原因（`test/map-card.mjs` 用既有的 DOMParser 桩钉住）。

### 7. IUPAC 字母表：七份编码收敛为一处

`lib.mjs`、`pcr.mjs`、`crispr.mjs`、`logo.mjs`、`msa.mjs`（三张表）各自维护同一张字母表——
数组、字符串、Set、位掩码、索引映射五种形态。取值当时完全一致，但这正是 0.16.0 甲基化表
（15/29 条与来源不符）的同型结构。现在只有 `lib.mjs` 定义它，并导出派生形态
（`IUPAC_EXPAND` / `IUPAC_MASKS` / `MASK_SYMBOLS` / `BASE_INDEX` / `BASE_ORDER`），其余模块
一律 import。测试钉住位序（A=1 / C=2 / G=4 / T=8）以及"每个符号都能经掩码往返"，防止一次编辑
同时改变五个模块对同一符号的理解。

**刻意未做**：`plot.mjs` 与 `svgio.mjs` 的 `escapeXml` / `niceStep` / `FIGURE_FONT` 重复**仍然
保留**——它没有 IUPAC 那样的等价性证明（旧输出被像素断言与 benchmark 期望值钉着），
roadmap 3.4 早就写明"等下一次不得不动 `plot.mjs` 时一并做"。同一条理由也写在新的 roadmap 3.6
里，解释为什么套件里 187 处宿主路径字面量**不**在没有 Linux runner 可验证时盲改。

## [0.18.2] — 2026-10-10（面板把渲染器的拒绝显示出来；补齐失效的守卫与缺失的截断标志）

**工具数不变（57），参数不变。** 这一版来自对**守卫层自身**的复核：规则第 9 条说"没人见过
失败的守卫不算守卫"，而其中几条**永远不可能失败**，另有两条**声称**有突变实验却没有任何
探针能驱动它们。

### 1. 面板：渲染器拒绝的东西以前是一片空白，现在是消息

**症状**：选一个标注超过 200 个特征的文件，面板区域**什么都不显示**。`renderPlasmidMap`
对超过 200 个特征抛 `too many features (limit 200)`，而异常从 `useEffect` 里逃了出去——
既不进面板的错误态，也没有任何解释。

**修法**：`build/client-entry.mjs` 的 SVG 副作用把渲染器调用包进 try/catch，异常文本交给
面板错误态显示；`test/panel-render.mjs` 新增用例用一份 201 特征的 GenBank 记录钉住它。
（顺带查明：同一处的特征表 `slice(0, 200)` **永远不会生效**——地图上限 200 会先抛错。
它保留，并注明这是表格自己的边界，不是渲染器的规则。）

### 2. 四条不可能失败的守卫

- `test/client-mount.mjs`：`const before = 0; assert.equal(before, 0)` 是常量与自身比较。
  改为**统计注册次数**并断言为 0。突变实验（让面板宿主半去注册一个工具）现在以
  `the panel host half registers no tool` 失败。
- 同一文件：profile 缺 `package.json` 时**静默降级**成不含本包的 bundle 列表，于是 v0.15.2
  "两个侧边栏 tab 消失"的复现守卫整段不跑，摘要仍打印 "checks passed"。现在摘要明确写出
  `EXCEPT the profile selection … did NOT run`。
- `test/benchmark-changed.mjs`：无 git 时把 POSIX 路径断言整段跳过、仍打印 passed。现在该
  分支明确报告"这条断言没有跑"，摘要也带上这句。
- `test/contract.mjs`："负向对照"断言的是产物里不含 `function thisDeclarationDoesNotExist`
  ——一个不可能出现的字面量。改用**真实存在**的声明做对照：光栅化器（`svgpng.mjs`）不在
  浏览器模块图里，它的最长声明必须**缺席**于产物。

### 3. 两处手工维护的计数改为推导

`test/benchmark-changed.mjs` 的 `57`、`test/contract.mjs` 的 `2` 改为从源推导（声明的工具名、
bundle 自己声明的卡片键列表）。突变实验：让两个工具同名 → `every declared tool must be
attributed to its modules` 失败，并指出是哪个工具。`contract.mjs` 里"15 个图片工具"**保持
硬编码**——它没有可推导的独立真相来源（"是不是图片工具"没有在任何地方申报），那里的注释
已写明这是刻意的。

### 4. 规则第 9 条点名的两项，现在真的有突变实验

`preset-health.mjs` 的 specifier 检查与 order 撞号检查此前**无法被任何探针驱动**
（`drift-probe.mjs` 只导入 `compositionDrift`/`toolCountDrift`），而 rules.md 第 9 条声称它们
"已用突变实验验证"。两个判定被提取为纯函数并导出，`drift-probe` 现在驱动它们：相对
specifier 被报出、`config:` 下的 order 被正确读取（而非声明行的 `preset-<id>`）、与已发布
preset 撞号即失败。探针捕获的变异数从 **11 增至 14**。

### 5. 缺失的截断标志

`molbio_verify_sanger` 的氨基酸后果列表一直**静默截断在 50 条**：上限存在，输出里没有任何
迹象。现在返回 `aa_changes_truncated`，渲染文本也写出"还有更多未列出"。测试刻意造出约 100
处替换来钉住 `true` 这一侧，而不只是断言 `false`。

### 6. CI 的 harness 解析（workflow 第一次运行就红在这里）

**症状**：`.github/workflows/test.yml` 首次运行 —— GitHub 报告 **All jobs have failed**。

**根因**：`test/client-mount.mjs` 把 harness 路径**写死**成
`%APPDATA%\npm\node_modules\@deepseek-ai\dsh`，那只是普通 Windows 用户安装的位置；
`npm install --global` 在 CI runner 上装到 **Node 工具链的 prefix** 下，于是这个文件在
**第一条断言**（"the harness packages must be installed at …"）就死了，还没检查任何东西。
本地复现：把 `APPDATA` 指到别处即得到同一条断言失败。

**修法**：

- `client-mount` 改用与其它套件相同的解析器（`benchmark/harness.mjs` 的 `findHarnessRoot`），
  它先问 `npm prefix -g`、并尊重 `DSH_HARNESS_ROOT`；解析不到就以该项目既有的约定
  `process.exit(2)` 明确报告"无法检查"，而不是抛一条令人费解的断言。
- workflow 在安装后**显式导出** `DSH_HARNESS_ROOT`（来自 `npm prefix -g`），并打印
  `npm prefix -g` / 解析结果 / 是否存在；harness 没装在 npm 自称的 prefix 下时直接抛错。
  diagnostic 那一步现在能单独回答"是环境没装好"还是"守卫发现了问题"——下一次红灯不必翻日志猜。

## [0.18.1] — 2026-10-10（两个解析器不再把多段特征压平；修 `^` 交界点的坐标）

**工具数不变（57），参数不变；`molbio_parse_genbank` / `molbio_parse_snapgene` 的输出各增两个字段。**
这一版来自一次**技术负债勘察**，修的是同一类缺陷：**数字看着都对，来源结构却被丢掉**——
三个都在"记录在案、无人断言"的状态下存活了很久。

### 1. 多段位置被压成单一区间，且原始位置串算完就丢

**症状**：`CDS join(1..10,50..60)` 报成 `start: 1, end: 60`——**60 bp，而真实的剪接特征是 21 bp**，
中间 39 bp 的间隔被无声地算进了长度；同理 `complement(join(70..80,90..95))` 报 `70-95`。

**根因**：`parseLocation` 把任何位置归约为 `min..max`（这是有意的，注释也这么写），
但它**已经把原始串解析出来存在 `raw` 里**，投影那一步没把它带出去；输出 schema 又是
`additionalProperties: false`——于是调用方**无法区分**"连续特征"与"被压平的多段特征"。

**修法（只补信息，不动数值）**：每个特征新增 `location`（源文件里原样写的位置串）与
`multi_part`（布尔）。`start`/`end` 仍是外边界——14 种真实位置写法逐个比对，
`start`/`end`/`strand` 与 0.18.0 **逐字节一致**。渲染文本内联标出
`CDS 1-60 [multi-part join(1..10,50..60)]`，并追加一行汇总提示。

**SnapGene 是同型缺陷**：多 `Segment` 同样被压平（`location` 重建为 `2102-2893,2894-2962`）。
这不是理论问题——**仓库自己的 pUC118 夹具里就有两个多段特征**（`AmpR` 就是两段）。

### 2. `123^124` 返回一个序列上并不存在的坐标

**症状**：`^` 交界点（第 123 与第 124 碱基**之间**）报成 `start: 123124, end: 123124`。
在 200 bp 序列上也不报错；直到喂给 `molbio_plasmid_map` 才以 `invalid span` 失败。

**根因**：清洗步骤 `raw.replace(/[<>\?^]/g, '')` **删掉 `^` 后把两个数字粘在了一起**
（`123^124` → `123124`）。而文件头注释一直声称 `^` 已被处理。

**修法**：`^` 先归一为区间分隔符，于是 `123^124` → `123..124`；`location` 仍保留原写法 `123^124`。

### 3. SnapGene 读不出位置的特征被静默丢弃

**修法**：`parseFeaturesXml` 把丢弃数经可选 stats 传出，`molbio_parse_snapgene` 在有丢弃时返回
`features_skipped`，渲染文本追加一行说明。此前这些注解从输出里**完全消失**。

### 4. 大质粒的 `.dna` 解码会崩，而宿主允许读到 50 MB

**症状**：序列以 ASCII 存储的 `.dna`（现代 SnapGene 的常规写法）在一段**约 20 万碱基**的序列上
抛出 `RangeError: Maximum call stack size exceeded`——一个普通的 BAC 级质粒，
远在 `MAX_DNA_BYTES`（50 MB）之下。侧边栏面板打开同一个文件会显示同样的报错。

**根因**：`decodeSequence` 用 `String.fromCharCode(...seqBytes)` 把**每个字节当作一个实参**展开。
引擎的实参上限在 20 万附近（实测 10 万通过、20 万失败），与文件大小无关——所以"允许读到 50 MB"
这条上限从来没有真正生效。

**修法**：改为按 8192 字节分块拼接（`subarray` 不复制），并把 `[...seqBytes].every(...)`
换成 `seqBytes.every(...)`（少一次 20 万元素的物化）。回归测试在 `test/smoke.mjs` 里用内存
构造一个 20 万碱基的 `.dna` 钉住这条路径。另外给**浏览器半**加了独立上限
（`MAX_PANEL_FILE_BYTES` = 5 MB，`build/panel-core.mjs`）：面板在 UI 线程上解析，
超限时给一句明确的拒绝，而不是把标签页卡住；宿主侧的 50 MB 上限刻意更大，因为它不阻塞界面。

### 5. 一个由本次改动**避免**的静默错值：克隆时 location 会过期

`molbio_clone_simulate` / `molbio_golden_gate` 经 `remapFeatures` 回显特征。若只是给
`CLONE_FEATURE_SCHEMA` 补声明，源文件的 `location` 就会**与重写后的坐标并排出现**——
新加的信息反而制造出一个新的错值。因此重映射后的 `features` **剥离** `location`/`multi_part`
（它们描述的是载体，不是最终构建体），而 `dropped_features` 保留整条原始记录
（那里坐标未变，location 仍然准确）。

### 工程：行尾、契约守卫与 CI

- **`.gitattributes`（`* text=auto eol=lf`）**：仓库此前没有行尾声明，而 Windows 默认
  `core.autocrlf=true` 会把提交的客户端产物物化成 CRLF。`build/client-bundle.mjs --check`
  早就为此做了内容归一，但 **`test/contract.mjs` 的产物新鲜度断言仍是裸字符串相等**——
  于是全新 clone 上必然误报 "stale"，而那正是"真信号被误报淹没"的成因。实测：把产物写成
  CRLF 后，旧比较得到 `false`（失败），新比较得到 `true`（通过）。现在两边都按内容比较，
  仓库本身也不再发放这个不一致。二进制夹具（`*.dna` / `*.ab1`）显式声明为 binary。
- **CI（`.github/workflows/test.yml`）**：此前**不存在**——整套守卫只靠人手敲 `npm test`，
  这正是本次勘察查出"两个版本只活在工作区"的土壤。现在 push / PR / 手动都跑：
  安装**钉死版本**的 DSH（`0.1.7-rc.1`，与 roadmap 的基线一致；用 `@latest` 只会让红灯
  指向环境而不是本仓库），先打印解析到的 harness 路径以便读懂失败，再 `npm test`
  （Node 22 与 24 两档）。包本身零依赖，因此 CI 没有 install 步骤。
  **跑在 `windows-latest` 上**：夹具把会话 cwd 设成 `C:/tmp`，而多处断言直接比较工具
  `join` 之后的返回路径（`'C:\\tmp\\pTEST.svg'`），在 Linux runner 上只会因分隔符而失败——
  那是在报告宿主的路径语义，不是在报告本仓库的缺陷。"让套件与平台无关"值得单独做，
  但不是加 CI 的前提。

### 测试与 benchmark

- `test/smoke.mjs` 新增断言：`join()` 的多段标志与原文、连续位置**不**被标、
  `^` 得到 `123..124`、真夹具 pUC118 的 AmpR 两段、以及丢弃计数。
- `benchmark/tasks/09-formats.json` 的 `genbank-parse` 增一条 `where:"tool"` 断言，把
  `[multi-part 2102-2893,2894-2962]` 钉住——这条信息现在**同时**由单元测试与离线 benchmark 看守。
- 客户端产物已重建（两个解析器都在浏览器半）；`bench --offline` 55/55。

## [0.18.0] — 2026-09-25（`molbio_plot` 补齐第二批：小提琴图 / 火山图 / 热力图）

**工具数不变（57）。** 图表能力到此完整：`molbio_plot` 共 **8 种** `kind`
（柱状/散点内联数组，折线/直方图/箱型/小提琴/火山/热力图读工作区 CSV/TSV）。

### 新增

- **`svgio.mjs` 连续色带**：`COLOR_RAMPS`（divergingRedBlue / viridis / blues / greys）+
  `colorRamp(t, name)` 在色标之间线性插值、越界夹取、非数值不产生 NaN 颜色。
  现有 `greyRamp`/`qualityColor` 是**离散分档**，保持不变——phred 分数本来只有三个有意义区间。
- **小提琴图**：高斯核密度（Silverman 带宽，`min(σ, IQR/1.34)` 抗离群点）+ 内部箱。
  **修掉一个会让整张图空白实现缺陷**：网格原先写成 0..1，而样本在 22 附近、带宽 0.28，
  每一项都落在 80 个带宽之外，`exp` 下溢为 0 —— 返回的密度整条全零。网格必须跨数据范围。
- **火山图**：`-log10(p)` × log2FC，虚线阈值，命中按上下调着色，`label_top` 标注头部命中。
  **它不做任何统计检验**：`-log10` 只是展示变换，阈值是标注，p 值必须由表提供。
  测试用"效应大但 p 无用"与"p 好但无效应"两个基因钉住这条边界。
- **热力图**：一格一个 `<rect>` + 连续色带 + 色标。支持**宽表**（首列行名，其余为样本列）
  与**长表**（`columns.row/column/value`）两种版式，输出里回 `layout`。`scale`
  （`none`/`row_zscore`/`log2`）是**显式申报的展示变换**（`scaled: true`），不是统计。
  缺口格用中性灰，**不**用色带中点——"没测"不能读成"中等值"。

### 过程中查出的三个真实缺陷（都在交付前修掉）

1. **色标被推出画布**：先按整幅绘图区铺格子、再把色标外挂在右侧，色标的刻度文字落在画布之外。
   改为先按色标宽度收窄绘图区再排格子。
2. **色带与格子方向相反**：格子对（最小=蓝）而色带反（顶=蓝），照色带读图会得出相反结论。
   原因是给格子加的 `1 - position` 是双重取反。两处现在都直接映射。
3. **火山图分支标签被覆盖**：一次编辑把 `kind === 'line'` 改成了 `volcano`，于是火山图落进了
   折线图分支（输出 `undefined points ... NaN`）。由端到端探针查获。

### 测试与 benchmark

- `test/charts.mjs` 从 17 项增到 **25 项**：新增色带（插值/夹取/未知名称回退）、核密度
  （网格跨数据、峰归一化、恒定样本不 NaN）、小提琴（峰比谷宽）、火山（上调红/下调蓝/不变灰、
  p 值边界拒绝）、热力图（**逐格像素颜色必须等于该值的色带颜色**、色标顶端与色带高端一致、
  缺口格为中性灰、scale 申报、长宽两种版式尺寸互换）。
  `sampleDocuments()` 增加三张样本图，"没有 unsupported / 没有缺字"那条断言随之覆盖它们。
- benchmark 新增 3 题（`chart-violin` / `chart-volcano` / `chart-heatmap`）与两个夹具
  （`DE_CSV`、`HEATMAP_TSV`）；`where: "tool"` 期望值全部按真实输出校准，离线门校验。
  现共 **55 条任务**，覆盖仍是 57/57。

### 字体：SVG 改为 Times New Roman，并在根元素声明一次（PNG 不受影响）

全部图形（`svgio` 家族 + `plot.mjs` / `plasmid.mjs` / `logo.mjs` / `protein-structure.mjs`
各自的根 `<svg>`）现在声明
`'Times New Roman', 'Liberation Serif', 'Nimbus Roman', Times, serif`
（常量 `FIGURE_FONT`，定义在 `svgio.mjs`；`plot.mjs` 因不 import svgio 而本地重复一份，
注释写明"改一处要改两处"）。选后两个替代字体是因为它们是 **Times 同度量**的，
Linux/macOS 上不会让图形重排。

**声明位置也统一了**：此前 `svgio` 家族把 `font-family` 写在**每个** `<text>` 上（一张图 6–84 个），
传统渲染器写在根上。现在**一律只在根 `<svg>` 上声明一次**，靠 SVG 的继承到达每个标签——
这也覆盖了调用方直接写进 `body` 的文字。`textRun`/`textSpanLines` 保留 `family` 参数作为
逐次覆盖的逃生口，默认不再输出该属性。

安全性依据：`font-family` 是**继承属性**，而浏览器半是把这些文档当**真 DOM 节点**插入
（`build/client-entry.mjs` 用 `DOMParser` + `importNode`），继承在那里同样成立——
所以根上声明一次不会让面板里的图谱/logo 掉字体。

**PNG 完全不受影响**：光栅化器忽略 `font-family`，仍用内置折线字体。这是"零依赖、无字体文件"
的必然代价，README 里已经把这条边界写清楚（SVG 给投稿、PNG 给模型看）。

### 新增第二条产物守卫：产物必须真的含有每个模块

`test/contract.mjs` 原有那条"提交的产物 == 当前源码构建的产物"**看不见一种缺失**：如果产物是
**更早**的模块图构建的、某个模块从来没进去过，那么"当前构建"与"提交的产物"两边都少它，
比较结果照样相等。

新守卫（第 16 条 check）从打包器拿到模块图，对每个模块取**源码里最长的一条顶层声明**、
去掉 `export` 关键字（打包器 lower 后留下的正是这个形式），再断言**产物文本里真的含有它**。
几个让它不至于"悄悄停止检查"的配套断言：检查到的模块数下限、模块总数与"检查数 + 无声明数"
必须相等、`lib.mjs`/`svgio.mjs`/`logo.mjs`/`font-metrics.mjs` 必须在图里，以及一条**反向对照**
（搜一个不存在的声明必须报"没有"）。

**它证明了自己会失败**：拿 git HEAD 那个陈旧产物跑，它精确报出缺的两个模块——
`svgio.mjs`（`function textSpanLines`）与 `font-metrics.mjs`（`function characterAdvance`），
正是这次重跑构建才补上的那两个。

## [0.17.0] — 2026-09-25（`molbio_plot` 扩到五种图表，新增工作区 CSV/TSV 数据读取）

**工具数不变（57）。** `molbio_plot` 的 `kind` 从 `bar|scatter` 扩到
`bar|scatter|line|histogram|box`，并新增从工作区表格读数据的能力。这是**第一批**：
折线图、直方图、箱型图。第二批（小提琴图、火山图、热力图）尚未实现。

### 新增：`charts.mjs`（CSV/TSV 读取 + 三种图表）

- **数据来源**：`data_path`（工作区 CSV/TSV，按会话工作区解析后经 `ctx.fs` 读取）或
  `data`（内联表格文本），`columns: {x, y, group, value}` 按**列名**选列。列名大小写与
  空白不敏感，前缀唯一时接受简称；多义或无匹配时**报错并列出所有列名**，不猜。
- **解析器**：自动探测分隔符（逗号/制表/分号/竖线，按"每行出现次数一致"判定）、表头、
  引号字段（含 `""` 转义）、CRLF、空字段、`NA`/`NaN`/`null`。**报错带行号与列名**；
  引号数为奇数时点名"引号未闭合"而不是把锅甩给分隔符。
- **直方图**：分箱默认 **Freedman-Diaconis**（IQR 退化时回退到 Sturges，恒定样本单箱），
  `bins` 可显式指定。**箱型图**：五数概括 + 1.5×IQR 须 + 离群点；四分位用**线性插值**，
  与 `fastq-qc.mjs` 同一口径。**折线图**：`group` 列拆多条序列，x 非数值时按文件顺序等距
  排布并在输出里说明（`categorical_x`）。
- 画法一律基于 `svgio.mjs`（`plot.mjs` 里那套重抄的 `escapeXml`/`niceStep` 原样不动，
  以免改动既有柱状/散点的输出）。**图例画在绘图区之上**——v1 画在区内，既遮住第一个数据点，
  又让像素断言把图例色块当成数据。

### 渲染文本现在带统计量

`tool_result` 的文本是**渲染投影**，所以箱型图/折线图/直方图的 `render` 现在把算好的
数字写进去（每序列中位数、四分位、范围、离群点；轴范围；箱数）。否则模型手里只有一张
读不出数值的图。`stats` 字段仍然原样返回。

### 测试与 benchmark

- `test/charts.mjs`（新增，17 项）：解析器与统计量按手算值断言；三种图**按像素**断言
  （条形落在自己的分箱内、count-0 分箱留出真空隙、箱体各自就位、离群点画在自己的值上、
  同 x 的重复读数不横向散开）。发现并修掉三个真实缺陷：数值正则拒收一切小数、
  条形越过分箱边界 1 px、缺失文件被报成"表里没有数据"。
- benchmark 新增 3 题（`chart-box-plot` / `chart-line-series` / `chart-histogram`），
  表格文本放在 `benchmark/fixtures.mjs`，`run.mjs` 与 `verifications.mjs` 种入**同一份**，
  这样离线的 `where: "tool"` 期望值是被真实工具输出校验过的。
- `package.json` 的 `files` 白名单与 `test:unit` 都已加入新模块（漏了就是"装完却缺东西"
  的静默失败，见 [docs/rules.md](docs/rules.md) 第 4 条）。

## [0.16.0] — 2026-09-24（两个 benchmark 查出的缺陷：引物朝向 + 甲基化参考表）

**工具数不变（57），参数与输出 schema 不变。** 这一版修的是**两个"每个数字都对、但结论是错的"缺陷**，
两个都是 benchmark（不是单元测试）发现的，两个在修完之前都是"记录在案、刻意不断言"的状态。
清单见 [benchmark/README.md](benchmark/README.md) 的 Findings。

### 1. `molbio_design_primers` 把正向/反向引物**标反了**（roadmap 2.0）

**症状**：返回的引物对**按原样送进 `molbio_pcr_simulate` 得到 0 个产物**。600 bp 模板实测：
工具打印 `F 555-572` 与 `R 419-437`——`F` 在**下游**、`R` 在**上游**，两条引物朝外延伸。

**根因不在数值，而在两个数值之间的关系**：引擎在两条链上各扫一遍候选——
`scanCandidates(template, …)` 扫顶链（分子向右延伸，3' 端在坐标**高**的一端），
`scanCandidates(rc, …)` 扫反向互补（分子向左延伸，3' 端在坐标**低**的一端，映射字段叫 `anchor`）。
**符号与坐标被交叉写在了一起**：

```js
// 修复前：把顶链命中（f，右向）当 reverse 却用它的 start，
//         把 RC 命中（r，左向）当 forward 却用它的 anchor
forward: { sequence: f.sequence, start: f.anchor + 1, … }
reverse: { sequence: r.sequence, start: r.start  + 1, … }
const ampliconStart = r.anchor;      // 扩增子两端也一起反了
const ampliconEnd   = fwdEnd;
```

**修法**：让角色与坐标同源——顶链命中（`f`）是 forward、用 `f.start`；RC 命中（`r`）是 reverse、
用 `r.anchor`；扩增子为 `f.start .. r.anchor + r.length - 1`。配套把配对窗口从"3' 端对齐"
改成**物理约束**（`fwdEnd < r.anchor`，两条引物不得重叠）——旧窗口只对"两条引物占同一个窗口"
这种退化几何成立。目标位点偏好（`target_distance`）也随之归属到正确的引物上。

**为什么只有 benchmark 能发现**：工具自己的每个字段都对（两条分子的序列、Tm、GC、结构分数全对），
错的是"哪条叫 F"。`test/smoke.mjs` 甚至把这个错误约定**写进了断言**
（`assert.equal(pair.amplicon.start, pair.reverse.start)`），所以套件全绿。

**新增串联回归**（`test/smoke.mjs`）：对四组模板的**每一对**返回引物断言——
把 `forward`/`reverse` **原样**喂给 `molbio_pcr_simulate` 必须得到**恰好 1 个产物**，
产物大小等于报告的 amplicon、起止坐标等于报告的两条引物。这类"两个工具之间关系"的缺陷，
只有把两个工具**串起来**才看得见。

**顺带重建的四处既有夹具**（同一个退化几何的账单，不是放宽标准）：
- TaqMan 的引物对坐标随之平移（探针几何本身是对的，`probeCandidates` 自己判断谁在上游）；
- v12 的"错配救援"端到端夹具**不再可构造**：它原来靠 24 bp 模板 + `amplicon_max: 24`
  让两条 18 bp 引物占同一窗口（合法最小扩增子其实是 18+18+1 = 37 bp）。对约 5000 个随机模板
  （run/GC/Tm 三类失败、两种侧翼方案）做过搜索，**在引物不重叠的几何下找不到
  "精确引物不存在、但错配引物存在"的模板**，所以该端到端断言改为**直接单元测试
  `mismatchVariants` 的 3' 关键区闸门**（保护区 0 个区内位置、放开后 22 个），
  并把"报告出来的错配"不变式保留在返回的引物对上；
- 引物二聚体夹具同理重建（`F-site + 1 bp + rc(R-site)`）：现在**恰好一个**候选对，
  严格阈值下被拒、放宽后进入；
- 甲基化夹具里 BamHI 的状态（见下）。

### 2. `METHYLATION_SENSITIVITY` 参考表与来源不符（roadmap 2.1）

**症状**（benchmark 发现）：`molbio_methylation_check` 把 **BamHI 判为 dam 敏感（impaired）**，
理由是 `GGATCC` 内含 `GATC`。模型跑完工具后去查 NEB，发现**相反**的结论并如实报告——
于是"模型是对的、表是错的"，任务只能刻意不断言谁对。

**机制**：旧表的构造规则是"**识别位点里含 GATC/CCWGG ⇒ 该酶敏感**"。这条规则只在**位点本身
包含甲基化位点**时有定义，而它恰好在两类酶上出错：

| 类别 | 例子 | 为什么错 |
| --- | --- | --- |
| 位点含 GATC/CCWGG，但酶**耐受**甲基化 | **BamHI**、BglII\*、BstYI\* | 位点包含只说明"甲基化碱基**能**被呈递"，不说明酶被抑制 |
| 位点**不可能**包含该位点，靠侧翼才形成 | **EcoRV**（`GATATC` 无论侧翼如何都凑不出 `GATC`/`CCWGG`）、ClaI、XbaI、NruI、TaqI、BspEI | 需要**序列上的重叠检查**，不是表项 |

最终 **15/29 条**与来源不一致。修法**不是**再手抄一遍，而是：
- 每一项对着 **REBASE 的逐酶甲基化记录**核对（`build/rebase-audit.mjs` 可重新推导，
  `build/rebase-audit.json` 留档）。REBASE 按颜色编码每条记录：绿=切、橙=(N% cleaved)=受损、
  红=不切；修饰码（`m6`=Dam、`m4`=Dcm）是位点行上一行的 token；
- **BamHI 直接删除**：REBASE 对 Dam 甲基化 DNA 的记录是**切割**（MS#909，原文
  "tested on Dam methylated phage and plasmid DNAs"），NEB 目录写 "Not sensitive to dam, dcm or
  mammalian CpG methylation"，且已有**需要 m6A 才能切**的 BamHI 突变体（J Mol Biol 285:1525, 1999）；
- 另删 MluI/PvuII/XhoI（dam）与 BstNI/KpnI/NaeI/SacI/HincII（dcm）；EcoRV 整条删除
  （dam 与 dcm 都不可能重叠）；**BspHI 从 blocked 降为 sensitive**（NEB 原话
  "Impaired by overlapping dam methylation"，REBASE 同时有 cut 与 not cut 记录）；
- **刻意不改的**（避免反向过修）：BglII/BstYI（位点确含 GATC，REBASE 在半甲基化**与**全甲基化
  底物上都记录到受损：MS#2329/#1168、MS#2380/#2381/#835）、SmaI（六条 Dcm 记录在 impaired 与
  not cut 之间交替——真实的上下文依赖）、ScaI（m4 下有 not cut 记录）、
  AvaII/SexAI/StuI/ApaI（各自有 m4 not-cut 或 NEB "blocked by overlapping dcm methylation"；SexAI
  的 `ACCWGGT` 本身就含 `CCWGG`）。判据是**证据 vs 推断**：SmaI/ScaI 的位点同样装不下 `CCWGG`，
  但它们各自**有** Dcm 记录，所以留下；HincII 一条都没有，所以删掉。

**语义澄清**：这张表是"**值得检查的酶**"清单，不是"位点"清单——`methylationSites`/`methylationImpact`
在序列里找**真实的** GATC/CCWGG，只有与**该酶自己的识别位点重叠**时才报告它。所以"位点含 GATC"
的酶（BclI/BstYI/BglII）只有在序列里**确实存在** GATC 时才被报告，这正是想要的。

**表项被删 ≠ 酶从报告里消失**：默认酶集合是"甲基化表 ∩ 酶切表"，KpnI 因此退出了默认选择
（它本来就没有 dam/dcm 标记可报），但 `enzymes: ["common"]` 仍覆盖整张酶切表——
`test/smoke.mjs` 现在同时盯着这两件事，防止"删表项"变成"静默丢能力"。

### 3. 被这次修复作废的两条 benchmark 录音（诚实清单）

`test/fixtures/benchmark-traces.json` 是**真实模型响应**的冻结副本，用来证明判分器仍能判错、
没有退化成"给措辞打分"。其中 **`methylation-block` 与 `qpcr-primers` 两条录的是修复前的答案**
（模型当时**正确地**报告了工具的旧结论），因此**无法**满足修复后的任务断言。判分器的回归材料
只能用**真实模型运行**刷新（`node benchmark/run.mjs --model --task <id>` 后 `_freeze-trace.mjs`），
而**本机当前没有可用凭证**，所以：

- 两条录音就地标为 `answer_excluded_from_scoring: true` + `answer_excluded_reason`（含重录命令），
  **没有删除、也没有手改答案**——手改出来的"模型说过这句话"是伪造的证据；
- `test/benchmark-score.mjs` **每次运行都打印**这两条挂起项（挂起是负债，不是免检），要求 `reason`
  足够具体（> 40 字符），并断言**至少 8 条录音**仍在被验证；
- 两个任务的 `where: "tool"` 断言已按**修复后的真实输出**重写，所以 `--offline`（零成本、不调模型）
  仍然全绿——它证明的是"期望值仍然为真"，与录音能否重放无关。

**重录之后请删掉这两个标记**（`--model --task <id>` → `_freeze-trace.mjs`）。

### 4. 顺带：`benchmark/README.md` 的两条 Findings 结案

`molbio_design_primers` 朝向与 `molbio_methylation_check` 的 BamHI 两条从"记录、未修"改为
"已修（0.16.0）"，各自附上验证方式与"为什么单元测试看不见"。两个 benchmark 任务的答案断言
也随之可以**断言引物角色**（`qpcr-primers`）与**BamHI 未被标记**（`methylation-block`）——
在修复之前，这两条断言都会惩罚一个发现了真 bug 的模型。

工具仍 57；无版本目录；包版本 0.15.3 → **0.16.0**。

## [0.15.3] — 2026-09-23（DSH 0.1.7-rc.1：两个侧边栏 tab 静默消失 —— 补回宿主锚点）

**症状**：右栏的 **Molbio** 与 **Papers** 两个 tab 在新版里没有了。工具本身正常（57 个，
preset 挂载无 `broken`），所以这是一次**只掉客户端半**的回归。

### 根因：客户端扫描只走宿主 Loader 树，而本包在宿主层已经没有任何行

DSH 的 `dsh-client-modules` 负责把 `dsh.client` 包的浏览器半编进 `window.__DSH_BOOT__`，
它的扫描条件是（`lib/index.js` 的 `processOne`）：

```js
for (const entry of this.ctx.loader.entries()) {
  if (entry.options.name !== entryName || entry.fiber === void 0 || entry.disabled) continue;
  const source = this.resolveSource(entry);   // 读这一行的包 manifest → dsh.client / exports["./client"]
```

即：**它只遍历宿主 Loader 的行**。preset 的行挂在隔离的一次性子树里，这个扫描**永远看不到**
（官方文档原话："scans the host Loader's entries"）。

而 0.13.0 那一轮，为了"57 个工具只在 molbio-lab 模式里加载"（这个目标是对的），
`cordis.patch.yml` 变成了**空列表**、工具行搬进了 preset。于是本包**失去了唯一的宿主行**，
客户端 bundle 再没有任何锚点可被发现——产物是好的、里面两个 tab 的注册也都在，
**但没有任何东西会去加载它**。

### 为什么全套件都是绿的

因为**没有任何一条断言在问"这个包还能不能被扫到"**：

- `test/client.mjs` 检查产物格式与数据通路（产物确实没问题）；
- `test/panel-render.mjs` 直接把组件跑起来（组件确实没问题）；
- `test/client-mount.mjs` 复刻的是**每一行**的扫描，而它把 `./host.mjs` 这类相对行
  直接归为"非包"跳过——恰好跳过了唯一能锚定本包的那一行。

### 修法

新增 `host.mjs`：一个**惰性宿主锚点**（`export const name = 'molbio-client'`、
`apply()` 空实现），并在 `cordis.patch.yml` 里插一行：

```yaml
- insert:
    - id: molbio-client
      name: './host.mjs'
```

**不能拿 `index.mjs` 当锚点**——那是工具插件，import 它就会把 57 个工具塞回每个会话，
正是要避免的事。`packages/molbio-panel/index.mjs` 早就是这个模式（空宿主半边），
所以面板专用包的 tab 从没消失过——这次的教训是**根包也需要一个**。

### 验证（都是实跑，不是看代码）

| 证据 | 结果 |
| --- | --- |
| `--dump-config` | 新行解析为 `file://…/dsh-molbio-tools/host.mjs` |
| `window.__DSH_BOOT__`（起 scratch 服务取首页） | 修前**没有** `dsh-molbio-tools`；修后有条目 `{"id":"dsh-molbio-tools","url":"plugins/??dsh-molbio-tools/client.js&rev=…","inject":[sidebar-right, connection]}` |
| 拉取该 URL | HTTP 200、349 KB，内含 `sidebarRightTabs` / `molbio-panel` / `molbio-papers` / `sidebar.right.pane.tab` |
| `agentPresets/list` | 五个 preset 的 `broken` 全空（工具侧无回归） |

### 新增守卫（已用突变实验证明会失败）

`test/client-mount.mjs` 现在按"**该包是否被这个 profile 选中**"逐包断言：
声明了 `dsh.client`、且被选中的包，**必须有某个宿主平面的行能解析到它**。

- 它可以是很薄的一行（`./host.mjs`），也可以是真包名——但必须存在；
- 把锚点行改回空列表，测试立刻 FAIL 并打印修法（含"这就是侧边栏 tab 消失的原因"）；
- 未被该 profile 选中的包（面板专用包）跳过，因为"没装"是用户的选择，不是坏产物；
- 同时让这个测试**会解析相对/file 行**（按 patch 层所在目录解析、向上找最近的 manifest），
  与 harness 的行为一致——它之前不会，所以才会漏掉。

工具仍 57；无版本目录；包版本 0.15.2 → **0.15.3**。

## [0.15.2] — 2026-09-23（`--changed`：按改动自动选任务；修 client bundle 的 CRLF 坑）

**工具数、插件行为、benchmark 题目均未改动。** 这一版让"改哪里测哪里"成为默认，
并修掉一个让"产物是否过期"这道守卫在 Windows 上喊狼来了的构建缺陷。

### 1. `--changed`：从改动反推该跑哪些题

```bash
node benchmark/run.mjs --model --changed      # 只跑受影响的题；或告诉你"无事可跑"
node benchmark/run.mjs --list  --changed      # 先看判断结果，零成本
```

它**不是手写映射表**，而是从代码量出来的：

```
改动的文件 → 它是哪个模块（包根目录的 .mjs 集合）
           → 哪些模块（传递地）import 它
           → 那些模块用到的每个工具
           → 覆盖这些工具的每道题
```

实测：

```
$ touch crispr.mjs && node benchmark/run.mjs --list --changed
1 of 49 task(s) selected — --tools molbio_grna_design --changed
  (from --changed; 2 module(s) affected: crispr.mjs, index.mjs)

$ touch lib.mjs && node benchmark/run.mjs --list --changed
48 of 49 task(s) selected — --changed (27 module(s) affected: align.mjs, cloning.mjs, …)
```

`lib.mjs` 选中几乎全部是**正确答案**而不是"收窄失败"：它是几乎每个工具都依赖的共享库。

### 2. 首要目标是**不漏测**，所以不确定一律放大

漏测的失效模式是"没跑的测试是绿的"，不可见。因此每一种不确定都回落到全量并**打印原因**：

| 情况 | 结果 |
|---|---|
| 没有 git / 没有 HEAD / 读不到插件结构 | 全量 |
| 认不出的文件（新模块、改名） | 全量 |
| `index.mjs`（它绑定全部工具） | 全量 |
| 受影响的工具没有任何任务覆盖 | 全量 |
| **只被别的模块 import** 的模块（如 `svgio.mjs`） | 局部——它 importers 的题 |
| 文档、CHANGELOG、`test/`、`benchmark/`、配置 | **`none`：无事可跑** |

`none` **刻意不等于** `full`：一次文档提交如果触发 49 次模型调用，`--changed` 这个默认值
就会被人关掉，然后全量又变成每次都跑——正是这个开关要终结的行为。它只在显式
`--changed` 时可达，其余一切照旧 fail-safe；两个方向都由 `test/benchmark-changed.mjs` 断言。

### 3. `--tools` 与 `--changed` 的两个算子

| 写法 | 含义 |
|---|---|
| `--tools X` | 按名字选 X（**并集**语义） |
| `--changed --tools X` | **交集**：在受影响集合里只留 X |

交集只会**减少**运行量，永远不会掩盖改动（危险方向是放大），所以允许；
输出里两个算子都打印，因为搞混它们就是"测了改动"和"测得比改动还少"的区别。

### 4. 修：client bundle 的 CRLF 让"产物过期"守卫在 Windows 上误报

`build/client-bundle-core.mjs` 在嵌入源码时按 `\n` 切行再逐行缩进，**没有先归一 CRLF**：
以 `\r` 结尾的行会被缩进追加在回车**之后**，于是产物长出源码里没有的尾随空白行——
**产物内容取决于 checkout 用的是 LF 还是 CRLF**。

后果是一道守卫失去可信度：`build/client-bundle.mjs --check` 用 `previous === text` 比**字节**，
而 Windows 上 `core.autocrlf` 会把产物物化成 CRLF，于是**内容完全相同也报 STALE**。
一个总在喊狼来了的守卫，等于没有守卫——正是它挡住了 `npm test`（`contract.mjs` 的
"产物新鲜度"那一条在本次会话里先报 FAIL，追下去才发现根因）。

两处都修好：生成器归一 CRLF（产物平台无关），检查器比**内容**而非字节。修完后
`node build/client-bundle.mjs` 重新生成的产物与已提交的那份**逐字节相同**——
即 0.15.2 **不需要更新任何产物**，只是让守卫恢复了它本该有的信号。

### 发版清单

| 项 | 内容 |
|---|---|
| 工具数 / 插件 | 不变 / 未改 |
| 客户端产物 | **未变**（修好后重建结果与已提交的一致，`git diff` 为空） |
| 新增 | `benchmark/changed.mjs`、`test/benchmark-changed.mjs` |
| 改 | `benchmark/run.mjs`（选择器 + `--changed`）、`build/client-bundle.mjs`、`build/client-bundle-core.mjs`、`benchmark/README.md`、`docs/workflow.md`、`package.json` |
| 预检 | `npm test`（**14 项**全绿） |

## [0.15.1] — 2026-09-23（benchmark 可按工具选择：`--tools`）

**工具数、插件行为、benchmark 题目本身都未改动。** 这一版只修一件事：
**改一个工具不该逼你跑全量。**

### 1. `--tools`：按工具选任务

```bash
node benchmark/run.mjs --model --tools primer_tm    # 只跑涉及 molbio_primer_tm 的题
node benchmark/run.mjs --list  --tools "primer_*"   # 先看会选到哪些题，不花 tokens
node benchmark/run.mjs --replay --tools primer_tm   # 用记录下来的响应免费复算
```

认三种写法：`molbio_primer_tm` / `primer_tm` / `primer_*`；也接受逗号或空格分隔的多项。
**匹配不到任何任务直接报错（退出码 2）**——那要么是拼错了，要么是该工具没有任务。

**为什么这是必要的而不是锦上添花**：之前的唯一选择器是 `--task <id>`，于是"测一个工具"
要先自己查出哪个任务覆盖它。结果就是**每次改动都跑全量**——而这正是上一版写下的规则
（"改动的工具跑它自己的 benchmark"）在实践中最容易被绕开的地方。选择单位应该是
**你改动的工具**，不是"恰好覆盖它的那个任务 id"。

选了 `--tools` 就**不看 tier**：你点名的工具，它所在的题一定跑，哪怕那题是 full-only。

### 2. 即使只跑一个工具，两道离线门仍跑**全量**

`--model --tools <一个工具>` 内部先执行完整的 `scoreSuiteOffline()`：49 条任务的
`where:"tool"` 断言全部重算。这是几百毫秒、不调模型的一步，而它正是"只跑一部分"能成立的
前提——**它把"跳过是因为没改"从记忆变成受检的断言**。代价是它在离线侧永远不省；
收益是不必为了"保险"而跑全量。

**它的盲区照旧**：离线门只看单次调用的**输出**，看不见"模型还选不选得对"。所以规则是
改了某工具的实现/描述 → `--tools <它>`；改了共享模块（影响面说不清）→ `--tier full`。

### 3. `covers` 不能虚报（守卫加强）

`--tools` 是按每个任务声明的 `covers` 选的，所以**虚报比漏报更危险**：一条
`covers: [X]` 而从不跑 X 的任务，会让 `--tools X` 跑一个根本没测 X 的题并报"通过"。

`test/benchmark-coverage.mjs` 新增断言：**每个 `covers` 里的工具，必须真的被那条任务
要求（`expect_tools`）或被它的离线调用执行到**。加上这条后立刻查出两条虚报并修掉：
`orientation` 声称覆盖 `molbio_gc_content` 却没要求它（已改成要求），
`restraint-simple-math` 把 `molbio_lab_math` 算进覆盖（其实它是一个**克制性**任务，
正确答案是不调工具，已改为 `covers: []`）。

为此 `covers` 允许为空数组（表示"这条题刻意不要求任何工具"），但
`covers: []` 与 `expect_tools` 非空并存仍然报错。

### 4. 报错变干净

用法错误（`--tools` 拼错、`--task` 不存在、两个互斥选项同时给）现在打印一行消息并
`exit 2`，不再是一段 stack trace。`--replay` 后面的报告路径改成可选值，
于是 `--replay --tools X` 不会把 `--tools` 当成文件名吞掉。

### 发版清单

| 项 | 内容 |
|---|---|
| 工具数 / 插件 | 不变 / 未改 |
| benchmark 题目 | 未改（仅 `orientation` 与 `restraint-simple-math` 的 `covers`/`expect_tools` 元数据） |
| 改 | `benchmark/run.mjs`（选择器 + `--tools`）、`benchmark/score.mjs`（`covers` 校验）、`test/benchmark-coverage.mjs`（虚报守卫）、`benchmark/README.md`、`docs/workflow.md` |
| 预检 | `npm test`（13 项全绿） |

## [0.15.0] — 2026-09-23（benchmark 覆盖全部 57 个工具；查出引物方向缺陷）

**工具数与插件行为均未改动**（57 个工具，领域模块一行未改）。这一版把上一版建立的 benchmark
从"12 个工具、15 题"扩到**57/57 个工具、49 题**，并把"改功能必须改 benchmark"写成机器守卫。

### 1. 覆盖：12 → 57 个工具

49 个任务分在 9 个文件里（`benchmark/tasks/*.json`，按文件名顺序拼接），每个任务声明
`covers`。**新增守卫 `test/benchmark-coverage.mjs` 断言 57/57 全覆盖**——加工具不加任务
直接红。它还守住 fixture 的**前提**（Golden Gate 载体必须无 BsaI 位点、诱变模板必须仍能
设计出引物）与 tier/占位符健全性。

**分档**：`core` 14 题（`npm run bench`，一个能力领域一个代表）、`full` 49 题
（`npm run bench:full`）。分档的理由是成本差一个数量级，而该跑哪档取决于改了什么。

### 2. 查出并记录一个真实的插件缺陷

**`molbio_design_primers` 把 forward/reverse 标反了。** 这是 benchmark 第一次查出一个
**功能性**缺陷（前几轮查出的全是 benchmark 自己的问题）：

```
tool F: ATTACTCCTGCTCTTCCCATAC   201-222   ← 等于正链 201-222
tool R: CACTACTCCTCTGTACGCAC     105-124   ← 等于 rc(正链 105-124)
amplicon: 105-222 (118 bp)
```

`F` 在 201-222、`R` 在 105-124，也就是 **F 在 R 的下游**——两条引物朝外延伸，
**按工具打印的样子送进 `molbio_pcr_simulate` 得到 `0 product(s)`**。正确的那一对确实在
这份输出里：把工具叫 `R` 的那条取反向互补，就是真正的正向引物；手工按扩增子跨度构造
（`F = top(105-124)`、`R = rc(top(201-222))`）同一个模拟器报 `specific — 1 product(s) of
118 bp`。**这是返回值的标注/朝向缺陷**，不是评分或 fixture 问题。

发现过程值得记：**是模型发现并说出来的**（"the designer returned these two molecules with
F/R reversed … the pair as printed does not amplify"），随后用 `pcr.mjs` 直接复核确认。

**状态：只记录，未修。** 修它属于引物设计引擎的朝向处理，且需要自己的回归测试
（"设计出的一对引物按原样必须模拟出恰好一个产物"）。在修好之前，`qpcr-primers` 任务
**刻意不断言模型把哪条叫 forward**，只断言两条分子与扩增子大小。详见
[benchmark/README.md](benchmark/README.md) 的 Findings。

### 3. 又一轮"测的是 benchmark 自己"

full tier 首跑 35/49。逐条查完，**没有一条失败是模型的错**：

| 症状 | 真实原因 |
|---|---|
| 三条正确答案被判错（`qpcr-efficiency`/`hydropathy`/`conservation`） | 判分器的 `normalize()` 只折叠空白，不折叠 **Unicode 减号 U+2212**；`/-3\.3/` 匹配不了 `slope −3.30` |
| `fasta-tools` 全线失败 | **runner 从没把任务点名的 `seqs.fa`/`reads.fq` 放进工作目录**，模型正确地拒绝瞎猜 |
| `codon-optimize` 数量/长度全错 | 任务要求"顺便去掉 EcoRI 位点"，模型传了 `avoid_enzymes`（**更对的做法**），而我钉的是不传时的数字 |
| `taqman-assay` 候选数、`conservation` 的 `source:` 标签 | 都取决于模型自己选的窗口/输入形式，**两种都对** |
| `qpcr-primers` | 就是上面那个引物方向缺陷——模型是对的，工具是错的 |

由此写下一条设计规则并写进 README：**钉住"请求所固定的东西"，不要钉"实现在某一组参数下
恰好返回的东西"**。

**修法**：`normalize()` 折叠 Unicode 减号与各种破折号；每个任务在自己的 scratch 工作区里
跑（顺带解决"每次跑完仓库根目录多出一堆 SVG/FASTA/JSON"）；把上表里的断言逐条改成
断言语义而非某次调用的数字。

### 4. 新增的两个守卫与两个 npm script

- `test/benchmark-coverage.mjs`：57/57 覆盖、fixture 前提、tier 健全、占位符全部可展开、
  `NETWORK_TASKS` 里不许有 tool 断言（联网工具的结果无法钉住）。
- `bench:full` / `bench:list:full`：跑/列出全部 49 题。

`benchmark/verifications.mjs` 是新文件：一个任务的**期望文本**在 `tasks/`，产生它的
**输入**在这里。分开放正是 `--offline` 能有意义的原因——两者不一致时会失败，而不是
"断言了工具碰巧输出的任何东西"。

### 5. 在线任务与其边界

`molbio_pubmed_search` / `molbio_pubmed_abstract` 打的是活的 PubMed API，**返回什么取决于
今天的 PubMed**，没有可钉住的值。它们的任务因此**只断言最终回答**（出现 PMID、出现标题），
并在 `verifications.mjs` 的 `NETWORK_TASKS` 里登记；守卫会拒绝"登记为在线却仍有 tool
断言"的任务。实测这两个工具在 headless profile 里**可用**（`dsh-web-search-deepseek` +
`dsh-web-fetch-http` 随 base 挂载，凭据已就位）。

### 发版清单

| 项 | 内容 |
|---|---|
| 工具数 | 57（不变） |
| 插件改动 | **无**（`index.mjs` 与所有领域模块未改） |
| 客户端产物 | **无需重建** |
| preset | 未改 |
| 新增 | `benchmark/tasks/`（9 个文件）、`benchmark/verifications.mjs`、`benchmark/fixtures.mjs`、`benchmark/_probe-all.mjs`、`test/benchmark-coverage.mjs`、`test/fixtures/pUC118.gb` |
| 改 | `benchmark/{README.md,run.mjs,score.mjs,sequences.mjs}`、`docs/{rules,workflow}.md`、`README.md`、`package.json`、`.gitignore` |
| 删 | `benchmark/tasks.json`（拆成 `benchmark/tasks/*.json`） |
| 预检 | `npm test`（13 项，含三道 benchmark 零成本门） |

## [0.14.0] — 2026-09-23（项目规范化 + 首个可用性 benchmark）

**工具数不变（57），插件行为零变化**——这一版不新增也不修改任何工具，改的是**这个项目怎么
维护**，以及**它第一次能被测量**。因此它是 minor 而不是 patch：新增了包内公开面
（`benchmark/` 目录、两个测试套件、若干 npm script）。

### 1. 文档重构：按"你要回答的问题"拆开

`docs/maintainer.md` 原来有 626 行，把"不能违反的规则""怎么操作""未来方向""历史教训"
混在一起，后果是**发布纪律在同一份文件里出现了两遍**（「发布与更新流程」与末尾的
「发版时唯一容易漏的一步」），两处内容已经不一致。现在拆成四份，每份一个职责，
`maintainer.md` 变成导航页 + 60 秒速览 + 目录结构：

| 文档 | 回答的问题 |
|---|---|
| `docs/rules.md` | 什么**不能**违反（每条都注明它是哪次事故换来的） |
| `docs/workflow.md` | **怎么做**：测试金字塔、客户端半、发布预检、DSH 升级 |
| `docs/roadmap.md` | 接下来**往哪走**，以及明确不做的清单 |
| `docs/history.md` | **已经发生了什么**、每个 bug 换来哪条规则 |

README 与 CHANGELOG 里原有的 `maintainer.md` 链接**全部保持有效**（该文件仍在）。

### 2. benchmark：第一次能回答"模型会不会用这套工具"

在这之前，仓库里**每一个检查都是离线的**：工具算得对不对（`smoke`）、图对不对
（`svgpng`）、挂不挂得上（`preset-health`/`contract`）。**没有一个能回答"模型拿到一句
自然语言的生物学请求，会不会找到正确的工具、把参数填对、把结论说出来"**——而这恰恰是
这个工具集的价值所在。新增 `benchmark/`：

- **15 条任务 / 12 个工具 / 11 个类别**（序列、引物、克隆、酶切、qPCR、比对、组成、
  实验台分析、实验算术、可视化、克制性），判分拆成**三个独立维度**：
  `tools_ok`（工具选择）/ `args_ok`（参数：读工具结果）/ `answer_ok`（结论：读最终回答）。
  拆开是因为"它失败了"不可行动，而三者指向完全不同的地方。
- **真实模型实测（dsh 0.1.7-alpha.2 + deepseek-flash，2026-09-23）**：
  **15/15 任务通过；工具选择 15/15、参数 15/15、结论 15/15**；69 次工具调用、
  2.47M tokens、355 s。报告在 `benchmark/reports/`（不进 git），跑法 `npm run bench`。
  **这个数字是单次样本，不是保证**：`benchmark/README.md` 记了一次实测的run-to-run
  差异（同一条任务两种都正确、措辞不同的回答），断言因此按**内容**而不是**措辞**写。
- **但先看下面第 3 节**：要拿到这个 15/15，先得修掉五个"测量本身的错"——第一版跑出来的
  0/15 测的是 benchmark，不是插件。
- **两道零成本离线门**（进 `npm test`）：`bench --offline` 把每条 `where: "tool"` 断言
  拿去和**工具真实渲染出来的文本**比对（不是 JSON——见下）；`test/benchmark-profile.mjs`
  逐字段比对 headless profile 与 preset 行清单，**上游加一行就会红**。
- **benchmark 的 profile 是推导出来的，不是手写的**：`benchmark/profile.mjs` 从
  `preset/molbio-lab/agent.cordis.yml` 生成 `$DSH_HOME/profiles/molbio-bench`。
  之所以要它：**`dsh-headless` 明确拒绝跑在 agent preset 下的会话**
  （*the one-shot runner does not compose*），所以工具必须以**宿主行**挂载——
  这正是本包唯一拒绝发布的形状（bundle 的 `cordis.patch.yml` 是空列表）。
  推导 + 逐字段守卫，是让这份重建不会静默漂移的代价。

### 3. 抓到并修掉的五个"测量本身的错"

这一版最贵的一课是：**benchmark 的第一版测的是它自己**。修掉的是测量工具的缺陷，
不是插件的缺陷——每一条都记进了代码注释与 `benchmark/README.md`：

1. **指令根本没送到模型**。`spawn(..., { shell: true })` 在 Windows 上**拼接** argv 而不
   转义，多行任务被截成**第一个词**（`"Save this text exactly…"` → `Save`）。第一次完整
   运行 15 题全废，而唯一症状是模型说"序列不在对话里"。现在改为**不用 shell**、
   直接以 `process.execPath` 调 `dsh` 的 JS 入口，并把任务走 **stdin**
   （`dsh-headless` 支持），另加一次**送达 preflight**（探针 token 不回显就整体拒绝运行）。
2. **离线门和运行时用的不是同一份文本**。`where: "tool"` 断言在离线侧比对**原始 JSON**，
   而运行时的 trace **只带渲染文本**——于是离线全绿、实跑永远不可能命中。
   `scoreSuiteOffline` 现在渲染，`--offline` 真正覆盖了这条通路。
3. **`tool_result` 按到达顺序归因**。改为按 `callId` 关联；没有对应调用的结果报
   `(unattributed)`，而不是赖给隔壁那次调用。
4. **工具结果 8 KiB 截断把证据切掉了**。模型多跑 20 次网络检索后，早先的工具结果会掉出
   捕获窗口，于是断言失败而模型其实读到了。`foldEvents` 现在上报
   `resultBytes`/`resultsTruncated`，`scoreTrace` 把这种失败标成 `suspectTruncation`——
   **截断造成的失败不算模型的证据**。
5. **六条断言在给措辞打分，而不是给内容打分**。逐条修掉并写进注释：字面量 `GAATTC`
   （模型写切点记法 `G^AATTC`）、要求"2 bands"（模型正确区分了"2 个片段"与"1 kb ladder
   上实际可见的 1 条带"）、要求字面 `?`（headless 组合没有问答器，模型被要求在散文里提问）、
   以及把 `seq1/seq2` 参数顺序钉死的错配断言（`molbio_align` 的同一性是**对称的**，
   模型传 `sequence1 = read` 完全正确）。

**守卫**：新增 `test/benchmark-score.mjs`，用**真实运行的响应**（冻结在
`test/fixtures/benchmark-traces.json`，`benchmark/_freeze-trace.mjs` 可重新生成）回放
判分器，并证明**判分器自己还能失败**（callId 归因、截断上报、无工具调用必须判选择失败、
塞一条不可能满足的断言必须 FAIL）。合成 trace 抓不到上面第 5 类 bug——它们是"模型怎么
措辞"的性质，所以证据必须活过产生它的那次运行。

### 4. 仓库可移植性：清掉写死的用户路径

`test/smoke.mjs` 与 `test/map-card.mjs` 曾以
`file:///C:/Users/18771/AppData/...` 硬导入 harness 的 `dsh-tools`——**这套测试只可能在一台
机器上通过**，而且在别的机器上它会**静默导入另一个 harness**（与 `preset-health`/`contract`
校验的那个不是同一个）。`harness.mjs` 里那条 `C:\Users\18771\...` 探测路径同样只在一台机器
上是对的。现在 `benchmark/harness.mjs` 是**唯一**的 harness 定位实现
（`DSH_HARNESS_ROOT` → `npm prefix -g` → 平台惯例），`preset-health`、`drift-probe`、
`contract`、`smoke`、`map-card` 全部复用它——顺带消掉了 `drift-probe` 里那份重复的
`packageInstalled`/`importPackage`/`readComposition`（重复的 `findHarnessRoot` 能让
"变异实验"针对一个**不同的 harness** 通过，从而什么也没守住）。

### 5. 已知的插件数据疑点（记录，不判分）

`molbio_methylation_check` 把 BamHI 判为 `impaired by dam`（`GGATCC` 内含 `GATC`）；
实测中模型跑完工具后去查 NEB，报告 **BamHI 对 dam 不敏感**。任务因此**不断言模型是否同意
工具**（它做了对的事：手抄参考表就该交叉核对），但这条分歧记在
`benchmark/README.md` 的「Findings」里，作为下一版对着 REBASE 复核表的输入。

### 发版清单

| 项 | 内容 |
|---|---|
| 工具数 | 57（不变） |
| 插件改动 | **无**（`index.mjs` 与所有领域模块未改） |
| 客户端产物 | **无需重建**（`lib/`、`packages/molbio-panel/lib/` 未改） |
| preset | `agent.cordis.yml` / `preset.patch.yml` 未改 |
| 新增 | `benchmark/`（README、tasks.json、run/score/profile/harness/tools/sequences/_probe/_freeze-trace）、`test/benchmark-profile.mjs`、`test/benchmark-score.mjs`、`test/fixtures/benchmark-traces.json`、`docs/{rules,workflow,roadmap,history}.md` |
| 改 | `docs/maintainer.md`（变导航页）、`README.md`、`.gitignore`、`package.json`（0.14.0 + scripts）、`test/{smoke,map-card,contract,drift-probe,preset-health}.mjs`（复用 harness 解析、去重） |
| 预检 | `npm test`（12 项，含两道 benchmark 离线门）+ `git status --short` |

## [0.13.1] — 2026-09-22（适配 DSH 0.1.7-alpha.2；修 preset 排序碰撞）

**alpha.2 对插件是兼容的**，逐项实测过（不是"看代码觉得对"）：

| 检查 | 结果 |
|---|---|
| 10 个套件（静态契约） | 全绿；`contract` 15/15、`drift-probe` 11/11、`preset-health` 30 行 |
| 上游 `standard` preset（drift 基线） | **逐行未变**，本包行清单无需改动 |
| `dsh-agent-preset` / `-registry` 的 Config schema | **未变**（仍只要求 `id`+`plugins` / `default`） |
| **运行时**（scratch profile + 换端口起服务） | `agentPresets/list` 的 `broken` **为空**；`pluginInventory/list` 里 `tool-molbio` = **`fiberPhase: active`**，且**只**出现在 `molbio-lab`，其余四个 preset 与全局层都没有它 |

最后一行是关键：上一轮的教训是**静态 `--dump-config` 看不出 preset 是否真的活着**，所以这次按
`docs/maintainer.md` 的判据做了真实运行时验证，而不是只跑测试。

### 修复：preset 的 `order: 2` 与上游 `ptc` 撞号

上一轮给本包 preset 写的 `order: 2` **与 DSH 自带的 `ptc` 相同**（上游占用 standard=1、
ptc=2、minimal=3、cordis=4）。注册表按 `order ?? Infinity` 排序、**平手时以
`id.localeCompare` 兜底**，于是 `molbio-lab` 与 `ptc` 的先后变成字母序的偶然——实测它被排到了
**最后**，而不是列表中该在的位置。

改为 `order: 5`（上游之外的空号），顺序确定：standard → ptc → minimal → cordis → molbio-lab。

`preset-health.mjs` 增加**排序碰撞守卫**：本包 preset 的 order 若与任何上游 preset 相同即 FAIL，
并用突变实验证明它会失败（把 order 改回 2）：

```
preset-health FAILED: 1 preset order collision(s) with a shipped preset
  - order 2 is already taken by the shipped preset "ptc" (ptc.patch.yml)
```

这条守卫防的是"肉眼看不出、只在选择器里顺序怪"的那类回归。

工具仍 57；无版本目录；包版本 0.13.0 → **0.13.1**。

## [0.13.0] — 2026-09-18（适配 DSH 0.1.7-alpha.1：修掉面板读文件全坏 + preset 迁移；工具仍 57）

**这一版是被 DSH 升级"考"出来的**，两个问题都属于本仓库最在意的那一类——**测试全绿，功能却坏了**。
插件本体（57 个工具、宿主组合层）在新版上一直是好的；坏的是**浏览器面板读文件**和
**preset 安装渠道**，而现有断言恰好都盯着**旧行为**，所以没有一个红灯。

### 修复 1（严重）：0.1.7-alpha.1 上面板**打不开任何文件**

**症状**：右侧栏 Molbio 面板能看到文件列表，点任何 `.dna`/`.fasta` 都报错，质粒图谱永远画不出来。

**根因**：`readBytes()` 对**方法**做了特性探测（`readAll` 在就调它，否则调 `readBytes`），
却对**值的形态**没有探测——两条分支最后都交给 `decodeBase64Bytes()`，而那个函数**只接受 base64
字符串**：

```js
if (typeof base64 !== 'string') throw new MolbioInputError('expected a base64 string …');
```

0.1.7-alpha.1 删掉了 `workspaceFiles.readAll`，`readBytes` 成了唯一路径，而它返回的 `data` 是
**`Uint8Array`**（gateway 把原生字节抬成 base64 attachment，客户端再重组）。于是回退分支**必然抛错**。

**修法**：把 `decodeBase64Bytes` 换成 `decodeWorkspaceBytes`——**探测方法，归一化值**：字符串按
base64 解，`Uint8Array` 原样透传（不复制，大质粒零额外开销）。

**为什么没被测出来（这版的重点）**：`test/contract.mjs` 曾**断言宿主必须实现 `readAll`**
（0.1.7 上直接 FAIL），而 `test/panel-render.mjs` 的 Remote 桩件**只提供 `readAll`**——两条断言
合起来把回退分支**整个罩住了**：真机上唯一能走的路，测试里一次都没走过。所以这一版：
`panel-render.mjs` 的默认桩件改成**新版形态**（有 `readBytes`、**没有 `readAll`**），
所有既有断言现在都跑在**真机实际路径**上；另加一块**旧形态回归**（`legacyReadAll`），
两条分支都钉住。`contract.mjs` 改为钉 `read`/`readBytes`/`list` 与 gateway 的字节附件编码。

### 修复 2：preset 渠道在 0.1.7-alpha.1 上**完全失效**

0.1.7-alpha.1 移除了 `@deepseek-ai/dsh-agent-presets` 及其**目录发现**机制——
新注册表**既不扫描目录、也不接受 preset 路径**（官方 README 原文）。preset 现在是 bundle patch
里的一个 `@deepseek-ai/dsh-agent-preset` **行**，`config.plugins` 装原来的行清单。后果：

- `preset/molbio-lab/agent.cordis.yml` 成了**无消费者的孤儿**，选择器里再不会出现该模式；
- `preset/install.mjs` 往 profile 写的 `- id: agent-presets` + `config.roots` 目标行**已不存在**，
  每次组合都打印 `patch: entry "agent-presets" not found`；
- `~/.dsh/.agent-presets/molbio-lab/` 是**死副本**（且停在 v16 / 46 个工具）。

**修法**：新增生成器 `build/preset-patch.mjs`，把 `agent.cordis.yml`（**行清单**，仍是唯一手改处）
包成 `preset/molbio-lab/preset.patch.yml`，并由 `dsh.bundle.patch` 声明为**第二个 patch 层**
（宿主层 + preset 层）。**装完即出现**，不再有第 2 步、不再需要 `roots`。
`preset/install.mjs` 改为**体检工具**：验证 bundle 是否被选中、真实跑一次
`--dump-config` 确认 `preset-molbio-lab` 进了组合，并报出上述两处遗留及其清理方法。

**验证**（不是"看代码觉得对"）：`dsh --profile molbio-web --dump-config` 退出 0，
组合树里出现 `preset-molbio-lab` / `id: molbio-lab` / 33 行 `plugins`。

### 修复 3：preset 里的**相对 specifier 在 0.1.7-alpha.1 上根本不解析**

上面两项修完后，实测仍然**加载失败**——而且是只在真机上才看得见的那一种：

```
Molecular Biology Lab — 加载失败
```

真因不在本仓库的组合，而在**模块说明符的写法**。preset 的 `tool-molbio` 行原本写的是相对路径
`./plugins/dsh-molbio-tools-v20/index.mjs`（沿用 0.1.6 及更早的写法）。在 0.1.7-alpha.1 上，

- preset **能挂载**（`agentPresets/list` 无 `broken`），
- 但那一行**永远不会被 import**：roster 报
  `tool-molbio (./plugins/dsh-molbio-tools-v20/index.mjs): never started`，
  `compositionInventory` 里它的 `fiberPhase` 是 `null`。

改成**包名** `name: 'dsh-molbio-tools'` 即恢复正常（实测 `fiberPhase: active`）。顺带把
`cordis.patch.yml` 里那条宿主层 `tool-molbio` 也去掉了：它在**全局层**注册同样的 57 个工具，
与本包"工具只属于 molbio-lab 这一个模式"的设计相抵触（也是两处重复注册的来源）。
现在 bundle 的两个 patch 层分工明确——`cordis.patch.yml` **什么都不插**（为空列表，留给将来
真正宿主层的东西），`preset.patch.yml` 声明 preset 并携带工具行。

**验证方式（本轮的关键教训）**：不再只跑静态检查。用一个 scratch profile
（`--from-default-profile web` + link 本包）真起一个 `dsh web` 到另一个端口，带 cookie 认证调
`/api/agentPresets/list` 与 `/api/pluginInventory/list`，读 `broken` / `fiberPhase` 字段。
`broken` 与 `fiberPhase` 是仅有的两个能证明"preset 真的活着"的字段，静态
`--dump-config` **看不出**这个问题。

> **顺带删除的负重：`preset/molbio-lab/plugins/dsh-molbio-tools-v11…v20/`。**
> 版本目录机制是为规避**相对文件 URL** 的 ESM 模块缓存而设的：preset 行写相对路径，于是
> 每次发版都要把全部 `.mjs` 复制进一个新目录（本次删除前是 **195 个文件 / 5.2 MB**）。
> 改用包名后这个理由不复存在，十个目录与 `preset-health.mjs` 的**镜像检查**一并删除。
> 腾出的位置由一条更有价值的检查补上：**preset 行不得写相对路径**——正是本轮的真因，
> 已用突变实验证明它会失败（把 specifier 改回 `./plugins/…`，`preset-health` 立即 FAIL）。

### 测试基线的迁移

`preset-health.mjs` / `drift-probe.mjs` 的**上游基线**改成
`@deepseek-ai/dsh-web-app/presets/standard.patch.yml`（旧包的 `presets/standard/agent.cordis.yml`
已消失——`drift-probe` 之前是**直接崩溃**，`preset-health` 则因 `existsSync` 守卫**静默跳过**整段
漂移比对，等于悄悄停止看守）。两侧都通过新的 `presetPlugins()` 从 `config.plugins` 取行；
`--check` 不再允许静默跳过：找不到基线会明确告警。

一处静默陷阱顺手修掉：`drift-probe` 的 `driftText` 对**已展平**的行列表再调一次 `orderedRows`，
会重新进入每个 group 行的 `config`、把子行**发两遍**，表现为"位置 14 顺序不符"的假漂移。

工具仍 57。**不再有版本目录**：`preset/molbio-lab/plugins/` 已整体删除，preset 行按包名引用本包。

## [0.12.0] — 2026-09-18（v20：修掉比对器丢残基 + 长叶名折行；工具仍 57）

**这一版处理的是两个"沉默的错"。** 一个是**数据完整性**：渐进比对会把放不下的末端残基**静默丢掉**
（11 bp 对 10 bp 返回 10 列，第 11 个碱基消失），而系统发生学从被截断的数据出发是最坏的一类错误。
另一个是**画面正确性**：树图的长叶名被画成一行、**直接压到相邻标签上**，图看着"有东西"但读不出来。
两者都不抛错、都不影响其它套件，正是本项目反复强调的那种"全绿但错了"的故障。

### 修复 1：`msa.mjs` 渐进比对丢尾部残基（v19 发现、v20 修复）

**根因不是"忘了补缺口"，而是补错了位置。** 半全局（末端缺口免费）的评分**允许**最优路径在任一
序列末尾之前停下——对 `ACGTACGTACG`（11）与 `ACGTACGTAC`（10），DP 在 `(10,10)` 得 40 分，而在
`(11,10)` 只有 30 分，所以"丢掉最后一个 G"**确实是分数最优的选择**。真正的问题是：路径**起点之前**
的残基有 `while (i > 0)` / `while (j > 0)` 两个循环补成悬垂列，**终点之后**的残基却从来没有人发出来。
于是路径保守地选了"不碰它"，它就消失了。

修法：把端点之后的残基作为**纯悬垂列**追加到结果里（`suffixA`/`suffixB` 单独按左到右顺序收集，
避免被 traceback 末尾那一次 `reverse()` 搅乱——第一版就是踩了这个坑，输出成 `GACGTACGTAC`）。
`score` **不变**，因为悬垂列计 0 分，和被它替换掉的末端缺口同分。

- **不变式**：每条输出行去掉缺口后**逐字符等于它的输入序列**（顺序也算）。测试逐条断言这一点，
  而不是断言某个列数——列数只是这条不变式的推论。
- **`coverageShortfall` 从 `index.mjs` 抽到 `phylo.mjs` 并导出**：v19 加的"覆盖度不足"WARNING
  现在**不该再对真实输出触发**，但守卫本身必须留着（它会抓到未来的回归）。测试因此**用一个故意
  截断的行去驱动它**，证明它仍然会响——"没人见过失败的守卫不算守卫"。
- **行为变化**：从 v15 起的所有比对输出在**存在悬垂**时列数会变（变多）。等长输入**完全不变**
  （没有悬垂可补）。v15–v19 的已知值断言已逐条复核：`smoke.mjs` 里唯一钉住旧行为的那一条
  （`alignment_columns === 10`，注释写着"比对着会 pad 而不是插 gap"）**钉的正是这个 bug**，
  已改成 11 并加了"覆盖度警告必须不再出现"。

### 修复 2：`svgpng.mjs` 支持 `<tspan>` 多行文本（长叶名不再互相压）

光栅化器此前把 `<text>` 里的**任何**嵌套标签当作"这一段文本结束"，`<tspan>` 因此落进
`unsupported` 并被当作独立文本——**同一段文字被画两遍**，看起来就是两行字叠在一起。

- **解析器**：`<text>` 现在是唯一支持嵌套的地方，产出 `runs`（每个 `<tspan>` 一个）。`x`/`y`
  绝对定位与 `dx`/`dy` 相对偏移都支持；空的自闭合 `<tspan dy="14"/>` 也会推进基线（"空行"）
  ——这正是把标签折成多行的机制。
- **诚实边界**：`<tspan>` 带 `transform`、`<tspan>` 里再嵌 `<tspan>`，都**计入 `unsupported`**
  并沿用原有文本，而不是猜一个位置画出来。测试同时钉住"报告"和"不误画"。
- **`font-metrics.mjs`（新模块）**：把字体的**字宽（0.6 em）与每 em 网格数**从光栅化器里抽出来，
  这是唯一能让"排版时预留的宽度"和"真正画出来的宽度"是同一个数、不会各自漂移的办法。
  `svgpng.mjs` 与 `svgio.mjs` 都 import 它；它**不进客户端产物**（`svgpng.mjs` import
  `node:zlib`，所以浏览器半永远不能 import 这两者）。
- **`svgio.textSpanLines` / `svgio.wrapTextLines`（新助手）**：按**真实字宽**折行（而不是 v19 那个
  手写的 `字数 × 字号 × 0.62` 估算）。长标识符在**分隔符之后**断行（`_`、`-`、`.`、`|`、`:`），
  因为把 `Escherichia_coli_K12_MG1655_chromosome_complete` 从词中间劈开读起来像损坏；
  没有分隔符时按字数硬断，**绝不允许溢出预算**。折行**无损**（断点只吃掉空白）。

### 改进：树图的矩形布局给叶名真正的列宽

- 叶名按预留列宽折成多行 `<tspan>`（列宽 = 面板宽度的 40%，下限 90 px）；**字号只在必要时才缩小**
  （下限 5 px），因为把标签缩小到读不了比折行更糟。行距按"每叶一行必须放得下"来收敛。
- 折行**只在超宽时发生**：短标签是单行、几何与 v19 几乎一致。**但并非逐字节相同**——v19 用
  `字数 × 字号 × 0.62`（每字符 6.82 px @11）预留，现在用真实字宽（每字符 6.6 px），所以预留的
  标签列略宽、分支尖端相应左移几像素。这是把估算换成真值的结果，不是回归。
- 环形与扇形布局**不折行**：旋转过的文本没有按真实字宽测量，硬折会算出错误的行数；两者都在面板
  宽度外画标签，`svgpng.mjs` 对旋转运行的处理也保持原样。

### 顺带修掉：`preset.yml` 的工具数停在 52（v19 漏改）

v19 把工具从 52 加到 57，README、组合注释、工具表都改了，**唯独预设选择器里那行描述还写着
"52 个 molbio_* 工具"**——用户在整个 v19 周期看到的是错的数字，而没有任何检查会发现它。
已改为 57 并补上 v19/v20 的新能力说明。**更重要的是补了守卫**：`preset-health` 现在把
`preset.yml` 描述里的工具数与**插件真正注册的数量**对比（`toolCountDrift`，导出给 `drift-probe`
驱动），声称 52 而实际 57 会**失败并阻断发布**；同时确认"没有工具数描述的文案"不会被逼着加一个。

### 测试与验证方式

- **`test/smoke.mjs`**：v20 段改写为**残基守恒不变式**——对多组长度不等的输入，逐条断言
  `行.replace(/-/g,'') === 输入序列`（含顺序），并断言对齐列数一致；直接断言
  `coverageShortfall` 对**故意截断的行**仍然报 `u2 (10 of 11 bases kept)`。
- **`test/svgpng.mjs`（18 → 22 项）**新增四项**像素级**断言（不是文本断言）：
  `<tspan>` 三行各自落在自己的基线上、**行间是空的**（塌到一条基线上会失败）；`dy` 相对堆叠
  逐级下移、**相邻两个基线之间确实空着**（证明是移动而不是重印）；自闭合空 `<tspan>` 推进一个
  空行；`<tspan>` 的 `transform` 被**报告**而不是猜着画；以及**长叶名的树图**——扫描标签列，
  断言至少每叶两行、且 4 个标签块之间**至少留出 3 处空白间隔**（v19 的单行长标签会把这个数字
  压到 0 或 1，也就是"压在一起"）。这一条是这次修复的**图像回归守卫**。
- **`test/drift-probe.mjs`（11 项）**新增三条驱动 `toolCountDrift`：描述正确时**零噪音**
  （含"把 90+ 限制酶、2–50 条序列这类其它数字不当成工具数"）、写明 v19 那种 52 vs 57 的
  **过时描述必须被抓到**、没有工具数描述时**不被逼迫**。
- **`test/preset-health.mjs`**：新增工具数比对；镜像检查报
  `mirror OK: dsh-molbio-tools-v20 matches the package root module-for-module`。

### 发版要点

- **工具仍 57 个**（README 的工具表不变）。改动的是**正确性**，不是工具数量。
- **必须新建 preset 目录**：`preset/molbio-lab/plugins/dsh-molbio-tools-v20/`（30 个模块：
  v19 的 29 个里 `index.mjs`/`msa.mjs`/`phylo.mjs`/`svgio.mjs`/`svgpng.mjs` 有改动，
  **新增 `font-metrics.mjs`**），`tool-molbio` 行已指向 v20。
- **客户端产物已同批重建**：`lib/client.js` 与 `packages/molbio-panel/lib/client.js`
  （334.3 KB → 335.9 KB）——`msa.mjs` 在浏览器半里也用（面板的比对数据通路），改了就必须重建。
  `font-metrics.mjs`/`svgio.mjs`/`svgpng.mjs` 三者**都不进客户端**。
- `package.json`：`files` 白名单新增 `font-metrics.mjs`（漏了就是"装完却没有这个功能"的静默失败），
  版本 0.12.0；`packages/molbio-panel` 版本 0.1.1 → 0.1.2（产物已变）。
- route-B 用户重启 profile 即可；复制渠道用户请重拷 `agent.cordis.yml` 与新的 v20 目录。
- 升级说明一句话：**"比对器不再静默丢掉放不下的末端残基（每条输出行的残基与输入逐字符一致），
  系统发生树的长叶名会折行而不是压在一起；顺带修掉了预设描述里停了一版的工具数"**。

## [0.11.0] — 2026-09-18（v19：实验台分析五件套；工具 52 → 57）

**这一版补的是"实验台第一问"。** 之前 52 个工具覆盖了"设计、构建、验证"，但一个测序/分析型
用户最先问的五件事没有工具回答：**数据质量好不好**、**这个基因能不能表达**、**这对引物还会在
哪儿扩增**、**这段是不是启动子/起点**、**这些样品谁跟谁近**。方向出自
[docs/capability-gap-survey.md](docs/capability-gap-survey.md) 的"必做 top-5"，实现计划与逐项口径见
[history.md](docs/history.md) 与本文件（当时的 v19 施工计划已删除）。

### 新增（5 个工具 + 6 个模块）

- **`molbio_fastq_qc`**（`fastq-qc.mjs`）：读级质控——每碱基质量（均值 + **四分位/10-90 分位**）、
  每读质量直方图、每碱基 A/C/G/T/N 含量、每读 GC 分布（含 FastQC 同款**理论正态近似**叠加）、
  长度分布（含直方图与 N50）、**完整序列精确重复率**、过度代表序列、内置公开接头片段扫描、
  Q20/Q30 与"每碱基均值从第几位跌破 Q30/Q20"；另出六面板 SVG 报告。**每个数字都以数组返回**，
  报告只是同一批数字的画法。
- **`molbio_codon_usage`**（`codon.mjs`）：CAI（Sharp & Li 1987）、逐密码子 RSCU、Nc（Wright 1990
  GC3 分箱期望）、GC3/GC123、罕见密码子清单（位置 + 宿主频率 + 相对适应性）、CDS 内 CpG 观测/期望、
  隐藏终止子与起始/终止密码子检查、可选滑窗局部 CAI；宿主 E. coli / 酵母 / 人。
- **`molbio_phylogenetic_tree`**（`phylo.mjs`）：p-distance / Jukes-Cantor / Kimura 2P / **Tamura-Nei**
  校正距离、UPGMA 与**真正实现的邻接法**、bootstrap 支持度（**显式种子、同种子逐字节复现**）、
  严格/多数共识树、Newick **读写往返**、矩形/环形/扇形三种 SVG 布局与比例尺。
- **`molbio_pcr_simulate`**（`pcr.mjs`）：双链引物位点搜索、产物大小与坐标、逐位错配明细、
  **`three_prime_exact`（3' 必须精确匹配的碱基数）与 `max_mismatches` 分离**、IUPAC 简并匹配、
  环状模板跨 origin 产物、对额外模板（载体等）做错引导筛查、预期凝胶图（复用 `plot.renderGel`）。
- **`molbio_gc_composition`**（`composition.mjs`）：滑窗 GC、**两套 CpG 岛阈值**
  （Gardiner-Garden 1987 / Takai & Jones 2002）、GC/AT skew 与**累积 skew 的 ori/ter 指示**、
  16 个二核苷酸的观测/期望、词频、Shannon 熵、语言复杂度、N50/L50；出三面板图。
- **`svgio.mjs`**：4 张新图共用的绘图助手（标尺/坐标轴/面板/图例/配色）。**宿主侧专用**——
  它和 `svgpng.mjs` 都不进客户端产物，测试盯着这一点。

### 设计决定（逐条都有测试或明确口径支撑）

- **"饱和"要有解**：JC 的 p ≥ 0.75、K2P/TN93 参数非正时校正距离**在数学上没有解**。工具把该对
  记进 `saturated_pairs` 并把距离**夹到模型上限**——返回巨大假值会污染整棵树，直接报错又会拒绝
  用户合法的分析请求。
- **3' 端是独立的旋钮**：`max_mismatches` 与 `three_prime_exact` 分开，是因为生物学上它们不同
  （中段错配仍能延伸，3' 错配通常不能）。默认 3 bp 精确，测试同时钉住"默认拒绝"与"设 0 后接受"。
- **小样本不该有输出**：过度代表序列的门槛是 `max(20 reads, 0.1% × 样本)`，所以 8 条读的样本
  **合法地报告 0 条**。测试同时钉住"小样本 0 条"与"30 条样本里 24 条同一序列被报出"。
- **两张密码子表不许悄悄打架**：`codon.mjs` 新增完整的 61 密码子频率表，而 `protein.mjs` 里的
  `CODON_USAGE` 是**优化偏好**排序，两者本意不同（60 个氨基酸×宿主里有 18 个首选不一致）。
  测试因此断言三件事而不是"全等"：频率表 61 个密码子齐全、家族和为 1、优化表的首选**不是**
  罕见密码子（w 不低于家族最大值的一半）。
- **环形/扇形布局的半径是线性映射**：真实距离常在 0.01 量级，按 `depth/max` 归一化会把整棵树
  塌缩成一个点（第一版就是这样，人眼复核时发现）；现在半径在观测区间上线性铺满面板，比例尺
  负责交代真实单位。**扇形只画拓扑**并写明"长度不成比例"——等角布局本来就不编码距离。
- **诚实的 out-of-scope 清单进 README**：BAM/CRAM、比对、组装、BLAST、ML/贝叶斯树、参考库类分析
  逐条写明 blocker，并指明每类在本工具集里的本地替代品。

### 修复：DSH 0.1.6-alpha.2 漂移（两项，都会让现有安装出问题）

1. **preset 少了一行上游新增的 `tool-plugin-manager`**（`disabled: true`）。DSH 0.1.6-alpha.2 的
   shipped `standard` 预设新增该行，而本组合的"逐行结构比对"守卫**正确地拦下了发布**。
   已按上游逐行补齐（含注释位置），`preset-health` 恢复 `OK`：30 行全部可挂载。
2. **`test/contract.mjs` 绑定了 minifier 的空格**：断言写死 `ctx.slots.provideRoot({ hooks: {`
   这一**单空格拼写**，而 alpha.2 把同一调用排成四行缩进。契约没变（同一个 check 里紧跟的
   空白容忍正则一直是过的），所以这是**断言绑格式**而非产品故障。已改为空白容忍，并新增一条
   **不空转自检**：四种拼写（单行/多行/紧凑/多空格）都必须通过，而把 `hooks` 改名成 `hookz`
   必须失败——否则"放宽成不绑格式"会悄悄退化成"什么都不检查"。

### 顺带发现并上报（不是本版修复范围）

- **渐进比对会丢掉无法安放的末端残基**（`msa.mjs` 既有行为，v15 起就在）：11 bp 的序列与
  10 bp 的序列比对后返回 10 列，那条 11 bp 的序列被静默截断。v19 **不去改比对器**，但新建树的
  工具会**逐个序列核对"非缺口字符数 == 输入长度"**，不一致就在 `notes` 里 WARNING 点名
  （`u2 (10 of 11 bases kept)`）。系统发生学从被截断的数据出发是最坏的一类静默错误。
  比对器本身的修复记在 [docs/maintainer.md](docs/maintainer.md) 路线图里。

### 测试与验证方式

- **`test/svgio.mjs`（新套件，16 项）**：共享助手的几何手算值（`linearScale` 反向区间、
  `niceTicks` 的取整网格与负区间、`indexScale` 往返、panel 内缩、textRun 的可选属性、
  axis 的 x/y 两种布局、图例与配色函数），最后用**每一个助手**拼一份文档光栅化，断言
  `unsupported` 与 `missing_glyphs` 都为空。
- **`test/svgpng.mjs` 新增第 14 项「v19 图把墨迹画在数据所在的位置」**：不只断言"能渲染"，
  还按**坐标矩形采样**断言内容位置——FASTQ 报告三列面板各自有内容、树图主体与叶标签分列左右、
  扇形布局**必须画满**（塌缩成一个点会失败，这条正是半径 bug 的回归守卫）、凝胶的梯子与两条
  样品泳道各有条带、组成图的 CpG 岛阴影确实覆盖左半。八份真实产物（4 张 v19 + 原有）都进
  "真实渲染器产物必须落在支持子集内"的清单。
- **`test/smoke.mjs` 新增五个工具的手算断言块**（工具数 52 → 57，注册数由日志与
  `attach_image` 计数 11 → 15 共同看守）：FASTQ 的 8 条读夹具逐位置均值/四分位/Q20/Q30/重复率/
  接头/过度代表；密码子表的完整性与 CAI/RSCU/Nc/GC3/CpG 已知值（含"家族大小从 4 变 3 会让
  CAI 从 1.0 变成 0.4444"这条真 bug 的回归）；距离矩阵逐格手算 + 饱和夹取 + 四 taxa 的**四点条件**；
  PCR 的产物坐标/序列逐字符、错配与 3' 规则、环状跨 origin 序列、错引导双带；组成分析的岛边界/
  skew 手算值（G 富集/C 富集等长段的 ±0.5）/"高 GC 但无 CpG 不算岛"。
- **`test/preset-health.mjs` 新增镜像检查**：组合指向的 `vN` 目录必须与包根**逐字节一致**
  （多一个少一个模块都报错）。已用突变实验证明它会失败——"升级了却什么都没变"正是模块缓存规则
  要防的那种静默失败，而任何挂载检查都看不见它（旧模块照样挂得上）。
- **`npm test` 从 9 个套件变为 10 个**（新增 `svgio`）。

### 发版要点

- **工具 52 → 57**；`attach_image` 覆盖的画图工具 11 → 15。
- **必须新建 preset 目录**：`preset/molbio-lab/plugins/dsh-molbio-tools-v19/`（29 个模块：v18 的 23 个
  里 `index.mjs`/`lib.mjs`/`protein.mjs` 有改动，**新增 `svgio.mjs`** 与 5 个分析模块），
  `tool-molbio` 行已指向 v19；`node test/preset-health.mjs` 报 `OK` 且镜像检查通过。
- **客户端产物已同批重建**（`lib.mjs`/`protein.mjs` 在浏览器半里也用，改了就必须重建）：
  `lib/client.js` 与 `packages/molbio-panel/lib/client.js`。**`svgio.mjs` 与 5 个新模块都不进客户端**。
- `package.json`：`files` 白名单**必须**含 6 个新模块（漏了就是"装完却没这个功能"的静默失败），
  版本 0.11.0，新增 `test:svgio` 脚本并接入 `test:unit`。
- route-B 用户重启 profile 即可；复制渠道用户请重拷 `agent.cordis.yml` 与新的 v19 目录。
- 升级说明一句话：**"多了五个实验台分析工具（测序质量、密码子优化、系统发生树、in-silico PCR、
  CpG/GC 组成），画图工具都能把图交给模型看；另外修好了在 DSH 0.1.6-alpha.2 上 preset 少一行、
  contract 测试绑格式这两个问题"**。

## [0.10.0] — 2026-09-17（v18：让模型"看见"自己产出的图；工具仍 52）

**这一版解决的是"图给谁看"。** 之前 11 个画图工具只写 SVG：人看得见（还会自动打开），
**模型看不见**——它只能读路径和数值。harness 自带模型可见的 `read_image`（PNG/JPEG/WebP/GIF），
但不收 SVG，所以"让模型自查凝胶条带/图谱"一直差这一步。

### 关键设计决定：为什么不是 `png_path`（**原计划不可实现**）

原方案是加 `png_path` 参数、在工作区写一个 PNG 文件。**在 DSH 0.1.6-alpha.1 上这条路走不通**，
三层证据（都来自本机安装的 harness）：

1. `dsh-fs/README.md`：**"Text-only mutations by contract** — … binary-safe mutations remain
   deferred"；
2. `dsh-fs-local/lib/index.js`：`writeText → writeFileAtomic` 把调用方的**字符串按 UTF-8 落盘**
   （想用 latin-1 夹带字节会被 UTF-8 编码器替换而损坏），文本读取还会
   `subarray(0, 8192).includes(0)` 拒收 NUL——**连读回来都做不到**；
3. 全树检索**没有任何 `writeBytes`**，`FsErrorCode` 里只有 `FS_NOT_TEXT`。

绕开它只能直接 `node:fs` 或用 `ctx.get('subprocess')` 起进程写盘，两者都逃出"所有写入经 `ctx.fs`
并携带会话 `sandboxPolicy`"这条纪律，**明确拒绝**。于是改用 harness 提供的二进制安全通路：
`ctx.attachments.saveImage()` + 工具结果里的 **image content block**——这正是它自己 `read_image`
的实现方式（`dsh-llm` 的 `ImageBlock = { type: 'image', attachment: ImageAttachmentRef }`）。
`test/contract.mjs` 现在把这条链路的每一环都钉住，并**专门断言 fs 缝仍然没有二进制写入**：
哪天上游补上了，这条断言会失败，提醒维护者回头补当年的 `png_path`。

### 新增

- **`svgpng.mjs` — 零依赖 SVG→PNG 光栅化器**（宿主侧专用，`client` 产物不含它）。只覆盖本包
  会生成的 SVG 子集，**不是通用渲染器**：`rect`（含 `rx`、`width="100%"`）、`line`、`circle`、
  `polygon`、`polyline`、`path`（M/L/H/V/C/S/Q/T/A/Z，绝对与相对）、`text`（font-size/anchor/
  dominant-baseline/textLength/lengthAdjust/`rotate`）、hex 颜色、`fill-opacity`、`stroke-width`、
  `stroke-dasharray`、`stroke-linecap`，2× 超采样后盒式降采样。PNG 编码自写
  （IHDR/IDAT/IEND + 自算 CRC32，deflate 用内置 `node:zlib`）。**文字用内置折线字体**
  （6×7 网格、矢量描边、随字号缩放，无字体文件）：覆盖可打印 ASCII 与 `· ° ± — – … ≈ μ α ─`，
  **非 ASCII（例如中文标题）不会被画出来**，且会记进 `missing_glyphs` 而不是画成乱码。
  **不支持的构造一律计数上报**（未知元素、`<g>` 的 transform、`url(#gradient)` 这类画法），
  绝不静默丢弃——`test/svgpng.mjs` 断言四个真实渲染器的八份产物 `unsupported` 与
  `missing_glyphs` **都必须为空**，因此以后新增 SVG 构造会在这里失败，而不是从图里消失。
- **11 个画图工具的可选 `attach_image: true`**：`plasmid_map` / `plasmid_map_file` /
  `clone_simulate` / `golden_gate` / `grna_design` / `qpcr_efficiency` / `plot` /
  `virtual_gel` / `sequence_logo` / `helical_wheel` / `hydropathy_plot`。打开后工具把同一张图
  光栅化并提交为附件，结果里多一个 `image` 对象（`attachment_id`/`media_type`/`bytes`/
  `width`/`height`），`output.render` 在文本旁多返回一个 **image block**，模型**当场看到图**，
  不需要再走一次 `read_image`。**默认关**：不传参的调用**一个字节都不提交、结果形状完全不变**。
  报告工具（序列分析、引物设计等 41 个）**一个都没动**。
- 三条实现纪律与随之而来的测试：
  - **能力门照抄 harness 的规则**：`exec.agent.session.requestHeader().config` → provider/model →
    `ctx.get('llm').resolveModelInfo()` → 检查 `inputModalities.includes('image')`，与
    `read_image` 的 `assertImageCapableRoute` 同源（`contract.mjs` 盯着这条规则本身）；
  - **永不失败**：无附件服务 / 文本路由 / 路由解析不出 / 渲染不了 / 存储拒收，全部降级为纯文本，
    并在 `image_note` 里**点名原因**；SVG 照写、`auto_view` 照旧、调用照成功；
  - **`smoke.mjs` 覆盖 9 条**：不传参数时零提交且仍是单 text block；传了以后提交的确实是 PNG
    （签名 + IHDR 尺寸与凝胶画布手算值一致）；结果字段与第二个 block 的 `attachment` 逐字段一致；
    11 个工具逐个断言参数与输出字段、且总数恰好 11；四条降级路径各自不改成功性；附加图片时
    `render` 仍产出文本。

### 修复

- **线性质粒图谱一直被裁掉 3' 端**（真 bug，被这次的"图"暴露）：`renderPlasmidMap` 无论拓扑都写
  `viewBox="0 0 840 840"`，而 `renderLinear` 画布是 960×260、内容一直画到 x≈900——**浏览器里同样
  裁掉**（最后一个 ruler 标注与骨架末端）。现在按拓扑选画布（线性 960×260 / 环形 840×840），
  并删掉 `renderLinear` 里重复的白底矩形。`test/svgpng.mjs` 新增回归：线性图的栅格必须是 960×260
  且 **x≥880 必须有墨迹**。客户端产物已同批重建（`plasmid.mjs` 在浏览器半里也用）。

### 测试与验证方式（这一版是第一次能"看着自己的产物"验证）

- **`test/svgpng.mjs`（新套件，17 项）**：用**与编码器不同实现**的 CRC（无表位运算）与裸
  `inflate` 把字节解回像素，再做手算几何断言——rect 的四个边界像素、圆心/半径外、描边居中与
  dash 空档、`fill-opacity` 混合到中灰、`fill="none"` 不填充、`text-anchor` 三个锚点的墨迹框、
  cap height ≈0.7 em、`dominant-baseline` 居中、`textLength` 压到指定宽度、`rotate(-90)` 把基线
  转到旋转点左侧；外加确定性（同输入两次字节相同）、错误路径（非 SVG / 无尺寸 / 非零 viewBox
  原点 / 超像素上限 / CJK 缺字上报 / `encodePng` 参数校验）、以及"光栅化器不得进入客户端产物"。
  还带两个开发用出口：`--sheet <png>` 导出整张字形表、`--preview <dir>` 导出每种图各一张
  ——**改字形后必须这样人眼复核一遍**。
- **`test/smoke.mjs` 的 v18 段**（见上）与 **`test/contract.mjs` 的两个新 check**（图片交接链路
  的每一环；以及"fs 缝仍然是纯文本"这条反向守卫）。`npm test` 从 8 个套件变为 9 个。
- **人眼复核**：八份真实产物（环形/线性质粒图谱、凝胶、logo、螺旋轮、疏水性图、柱状、散点）
  与字形表都经 harness 自己的图像解码器（`read_image`）读回**逐张看过**；过程中修掉两处：
  `@` 字形画成了 `a`（螺旋轮副标题里的 `max 0.15 @ 2` 就是证据），以及上面那个线性图谱裁剪。

### 发版要点

- **工具仍 52 个**，README 的工具表不变；新增的是可选参数与一个模块。
- **必须新建 preset 目录**（插件 `.mjs` 有改动）：`preset/molbio-lab/plugins/dsh-molbio-tools-v18/`
  （v17 的 22 个模块里 `index.mjs`/`plasmid.mjs` 更新，**新增 `svgpng.mjs`**，其余逐字节相同），
  `tool-molbio` 行已指向 v18；`node test/preset-health.mjs` 报 `OK`。
- `package.json`：`files` 白名单**必须**含 `svgpng.mjs`（漏了就是"装完却没有这个功能"的静默失败），
  新增 `test:svgpng` 脚本并接入 `test:unit`。
- route-B 用户重启 profile 即可；复制渠道用户请重拷 `agent.cordis.yml` 与新的 v18 目录。
- 升级说明一句话：**"画图工具现在可以把图直接交给模型看（调用时加 `attach_image: true`）；
  工具数量与用法不变，另修掉了线性质粒图谱右端被裁掉的问题"**。

## [0.9.1] — 2026-09-17（DSH 0.1.6-alpha.1 漂移修复：**preset 曾无法挂载**；工具仍为 52）

**背景**：本仓库在 DSH `0.1.5-alpha.2` 上发布，随后机器上的 DSH 升到 `0.1.6-alpha.1`。
升级后 `npm test` 挂了 **2 项**，其中一项不是测试问题，而是**用户可见的故障**：
`Molecular Biology Lab` 预设**根本挂不上**。包版本与 preset 版本目录**均不变**（无插件 `.mjs` 改动，
工具仍 52 个）——但修复必须发出，因为现有安装会照抄包内这份组合文件。

### 修复（真实故障；`test/preset-health.mjs` 抓到，但当时只打印"drift note"并退出 0）

- **preset 引用了不存在的 provider 包**：组合里的 `workflow-worker-thread` 行指向
  `@deepseek-ai/dsh-workflow-worker-thread`，而**没有任何已发布的 DSH 安装这个包**
  （本机 `0.1.6-alpha.1` 只有 `@deepseek-ai/dsh-workflow-ptc`）。该行 `unresolvable`，
  预设 mount 失败，选择器里点开就是加载错误。已改为上游 `standard` 的
  `workflow-ptc`（`config: { provider: spawn }`，与本组合原意一致）。
- **静默的行为偏差**：`tool-ralph` 在包内组合里是**启用**的，而上游 `standard` 明确
  `disabled: true`（工具描述把 `ralph` 限制在"人明确要求"的运行，且完成判定是 worker
  自报而非独立评估）。已按上游改回 `disabled: true`。想用的话按上游注释复制一份 preset 并去掉
  `disabled`，不要在这里偷偷打开。
- **组合文件与上游逐行对齐**：吸收 `0.1.6-alpha.1` 的上游文本（`persona` 的 `suffix`/`prefix`
  顺序、`delegation` 注释、fork 注释、`present` 说明），并删掉上游已移除的
  `tool-subagent-report` 段落。现在 `git diff --no-index` 对比安装的 `standard` 只剩**一个 hunk**：
  末尾的 `tool-molbio` 行（加上文首新增的"维护契约"注释）。这本身就是漂移审计手段。

### 加固（这一版真正的"清障"成果）

- **`test/preset-health.mjs` 的漂移检查从"只比 id"升级为"比行"**：逐行比对**行序**、
  `name`、`disabled`、`isolate`、`config`，并把**漂移从 note 提升为 FAILURE**
  （v17 的 `worker-thread` 就是被"note + 退出 0"放过去的）。`tool-molbio` 是唯一允许的额外行，
  允许清单在文件顶部显式声明。
- **`test/drift-probe.mjs`（新增）**：没人见过失败的守卫不算守卫。用**变异组合**驱动
  `compositionDrift`——幻影 provider 行、被丢掉的 `disabled`、改名、改 config、改 isolate、
  丢行、多余行、行序错乱——断言每一种都被抓到，且对**当前这份组合零噪音**。
  `preset-health.mjs` 因此改为 `if (import.meta.main) await main()` 并导出该函数（Node ≥ 22，
  `package.json` 已加 `engines`）。
- **`test/contract.mjs` 的 hook-prop 规则断言不再绑定 minify 形态**：`0.1.6-alpha.1` 把
  `standardHookPropName` 从 `function $c(t){…}` 编成了**类方法** `$c(t){…}`，原来的
  "整个函数体"正则因此失败（面板本身没问题）。现在断言的是**契约**：稳定导出名
  `standardHookPropName: <symbol>` + 该符号仍实现 `use${首字母大写}${其余}` 这条规则
  （允许 `slice`/`substring`、可选括号、箭头/方法/函数三种写法）。
- **产物新鲜度检查不再依赖 `spawnSync`**：受限沙箱拒绝管道 stdio（EPERM），原检查只能
  "无法验证"——恰好是自动化发版处最需要它的时候。打包器的生成逻辑已抽到
  **`build/client-bundle-core.mjs`**（`createGenerator({ entry, baseDir }) → { order, ids, renderBundle }`），
  `build/client-bundle.mjs` 变成薄 CLI（新增 `--check`：只报告陈旧、不落盘），
  `test/contract.mjs` **在进程内**重算期望产物并与已提交文件逐字节比较。
  字节级等价已实测：重构后重跑打包器，`git status lib packages` 为空。

### 分发注意

- **route-B（已注册 preset 根，推荐渠道）用户**：组合文件是每次挂载重新读取的，
  升级包后**重启 profile 即可**，不需要重新 `add`。
- **复制渠道用户**（把 `preset/molbio-lab/` 拷到 `~/.dsh/.agent-presets/`）：请重新复制这份
  `agent.cordis.yml`（`plugins/` 目录若还在 v16/v17 可不动；组合文件的模块缓存规则不适用）。
- 本机 `~/.dsh/.agent-presets/molbio-lab/` 还留着一份 **v16 的老副本**，同样带
  `workflow-worker-thread`；route-B 生效时它不参与，但若曾用复制渠道请按上面重拷。

### 发版记录

- **工具与 preset 目录不动**：无插件 `.mjs` 改动，**没有新建 `v18` 目录**，`tool-molbio`
  行仍指向 `dsh-molbio-tools-v17`；`package.json` 的 `version` **0.9.0 → 0.9.1**（修复版），
  tag `v0.9.1`。
- 发版前按 `docs/maintainer.md` 的三步预检：`npm test`（8 套件全绿）→
  `node build/client-bundle.mjs --check`（两个产物均报 up to date）→ `git status --short` 干净。
- 升级说明一句话：**"修复在 DSH 0.1.6-alpha.1 上 Molecular Biology Lab 预设无法挂载的问题
  （工具数量与用法不变）"**。

### 仅文档：v18 路线图补入 DSH 0.1.6 新能力的可用性勘察

**不改代码、不改 preset 目录、不改包版本**，只更新 `docs/maintainer.md` 的路线图，把
0.1.6-alpha.1 的"面板内终端 / computer use"逐包核对结果写成 v18 的输入（含证据、门槛与
"不要再重复勘察"的否定清单）：

- **面板内终端：已经在用，零改动。** 浏览器终端（`ctx.terminalController` + xterm.js 标签页）随
  `dsh-web-app` 出厂即启用，与本包右栏面板**同座位共存**（靠 tab `id`/`kind`/guide order 区分，
  `id` 重复会抛异常）。它与 agent 侧的 `ctx.terminals` 是**两套互不相通的实现**，且面板
  **不把终端输出送给模型**。
- **v18 候选 1（推荐）**：给绘图工具增加**可选 PNG 输出**，让模型能自己调用 `dsh-tool-fs` 的
  `read_image` 看图谱/凝胶/logo。现状是"只写 SVG、`read_image` 不收 SVG"，所以差这一步；
  不需要视觉模型、不需要 computer use。
- **v18 候选 2**：用 `ctx.documentPreviews.register({ id, extensions, loading: 'bytes-complete' })`
  + `sidebar.right.tab.document` 座位把 `.pdb/.cif/.sdf/.mol` 放进本包自己的标签页。**范围要说清**：
  这是容器（座位/注册表/字节加载），不是现成 3D 查看器。
- **v18 候选 3（需先验证）**：持久 shell 进 preset。要加 `dsh-terminal` + `dsh-terminal-bash` +
  `dsh-tool-pwsh-persistent`；`sandbox`/`subprocess` 已在 `dsh-base`。两个硬约束：**工具名冲突**
  （`pwsh`/`bash` 与一次性工具重名，必须禁用一次性行，并同步 `preset-health` 的允许清单与组合头部）
  与**唯一待验证点**——从 preset 发布 `ctx.terminals` 需要 `isolate: { terminals: true }` 分组，
  shipped preset 有同类先例但没有 terminal 的先例。
- **明确不在本版**：computer use 的 agent 侧能力（无截图/鼠标/键盘工具、无 OCR、无辅助功能树；
  全树 `screenshot` 只出现一次且是否定句）；agent 驱动浏览器终端（无 `dsh-tool-terminal`）。
  同批勘察的 MCP（`dsh-mcp-client` 未被任何 shipped bundle 挂载；stdio server **不受文件沙箱约束**）
  与 hooks（兼容适配器，不是插件扩展点）作为备选记录在案，不进路线图主线。

### 仅文档：新增 `docs/capability-gap-survey.md`（v18 的选型依据）

不改代码、不改 preset 目录、不改工具数量的第二份规划文档：把"52 个已发布工具相对主流生信
生态缺什么"逐项过筛——九个来源家族（商业质粒/克隆套件、实验台网页计算器、Biopython/EMBOSS/
SeqKit、标准序列统计、微生物组、群体遗传、蛋白预测、比对后处理、测序 QC），每条候选都要同时
通过「(a) 对实验台真的有用于 (b) 能用几百行无依赖、无外部数据/二进制/网络/参考库的确定性算法
实现」两道筛。产出：**40 条排序候选**（含 ext?/纯 JS?/规模/价值四列）、**必做 top-5**、
**"想做但不可行"清单（每条点名确切阻断原因：二进制格式 / 参考数据库 / 模型权重 / 网络 /
算力规模）**，以及全部依赖的 URL 出处（并标注了哪些论断因 403/无正文而只算部分核实）。
它的价值不只是候选池：§3 的否定清单可以直接搬进 README 的"不做什么"，让用户不再要求本工具
做 BLAST/BAM/ML 树。

## [0.9.0] — 2026-09-13（v17：TaqMan 探针、多重 PCR、甲基化/双酶切、蛋白结构图；工具 46 → 52）

**路线图 v17 方向的第一批：五个新工具 + 一个新的 preset 版本目录**。全部为 v11–v13 引擎
之上的确定性纯计算，零依赖不变。

### 新增

- **`taqman.mjs` + `molbio_design_taqman`**：TaqMan（水解探针）测定设计。先用标准引物
  引擎设计 qPCR 尺寸的扩增子（**默认 70–200 bp**，可用 `primer_options` 覆盖），再在
  扩增子内的缺口里放探针并施加探针规则：**5' 端不得为 G**（淬灭）、探针 Tm 至少高出较热
  引物 `min_tm_delta`（默认 5 °C）、无单碱基重复/串联重复、自互补有界、且与两条引物都
  不形成稳定二聚体。每条候选给出探针序列/坐标/方向/Tm 边距/引物 3' 端距离与**逐项公开的
  排序罚分**。几何采用「扩增子两个缺口」模型：`orientation: "forward"` 从正向引物 3' 端
  向外读（标准设计），`"reverse"` 从反向引物 3' 端向外读并报反向互补——一个缺口放不下探针
  时自动回退到另一个，并在 `notes` 里说明。`primer_options` 的 snake_case 键经显式映射
  转成引擎的 camelCase（**0.9.0 开发中抓到并修掉的真 bug：不映射时用户传的窗口会被静默
  忽略而落到默认值**）。
- **`multiplex.mjs` + `molbio_multiplex_check`**：多重 PCR 互扰检查。报告（1）面板内**所有**
  引物对的 any/3'-anchored 二聚体 Tm，超过阈值（默认 47 °C）的标为 conflict；（2）每条引物
  3' 尾的**非预期退火**——自身模板上的脱靶位点（允许配置错配）与**其他模板上的完全匹配**
  （多重交叉反应；**模板序列相同的 target 视为同一个模板**，否则每条引物都会"交叉"到自己的
  扩增子）；（3）扩增子大小**是否可在胶上分辨**（<20 bp 判为 indistinguishable、<40 bp 判为
  close），以及可执行的重设计建议。
- **`protein-structure.mjs` + `molbio_helical_wheel` / `molbio_hydropathy_plot`**：
  - 螺旋轮（Schiffer-Edmundson 投影）：残基按 3.6 残基/圈（100°/残基）落在圆周上，按
    疏水/极性/酸性/碱性着色并生成 SVG；同时给出整段与**滑动窗口（默认 11 残基，Eisenberg
    标准）**的最大疏水矩 μH（Eisenberg 共识标度）、疏水残基比例与提示。字形用绝对字号 +
    `textLength` 定位，逐字形断言不超残基圆（沿用餐 0.6.0 序列标识图的教训）。
  - Kyte-Doolittle 疏水性图：滑动窗口（默认 9；跨膜段建议 19–21）、GRAVY、**达到阈值
    （默认 1.6，经典跨膜判据）的峰**及逐残基 profile，写成 SVG 并自动打开。
- **`methylation.mjs` + `molbio_methylation_check` / `molbio_double_digest`** 与
  `lib.mjs` 的两张参考表（`METHYLATION_SENSITIVITY`、`ENZYME_BUFFERS`/`BUFFERS`）：
  - **甲基化检查**：找出序列中每个 Dam（GATC）与 Dcm（CCWGG，双链向）位点，报告哪些酶的
    识别位点与之重叠，并把每个酶分类为 `cuts` / `impaired` / `blocked` / `no_site`——这正是
    "酶没问题、但用 dam⁺/dcm⁺ 宿主提的质粒切不动"的经典场景。默认检查对象是甲基化表覆盖且
    **消化酶表里确实存在**的 21 个酶（表里的 AvaII/MboI/EcoRII/PspGI/TaqI/HphI/BstNI 不在
    消化表中，报 0 位点是误导），也可传 `["common"]` 查全表。
  - **双酶切**：两个酶各自的切点/片段、合并切点与合并片段（线性/环状），以及**两者是否共用
    buffer**（标准 NEB 系列；无共用 buffer 时明确给出"顺序酶切/换用厂商双酶切 buffer"的建议），
    并标出某酶在本模板上无位点、或两酶切在同一磷酸二酯键的情形。
  - **两张表都是手工转录的速查数据**，每个结果都随附 `METHYLATION_DATA_NOTE` /
    `BUFFER_DATA_NOTE`，要求对照厂商当前表格复核后才可作为实验依据。
- **客户端半**：`build/browser-api.mjs` 把 v17 的纯计算面（甲基化/buffer 表、探针与多重
  分析、蛋白图渲染器）一并再导出，**面板本身在 v17 未改动**；产物重建（184.9 KB →
  332.9 KB），`npm run build:client` 与所有客户端测试已同步。

### 修复（实现过程中发现并修掉的真实缺陷）

- **探针几何（三次纠正，最终为"缺口模型"）**：初版把引物名字当成了模板坐标顺序，导致
  探针窗口在多数扩增子上为空；第二版把"正向引物 3' 端 + 上游引物 3' 端"混用，产出**与引物
  重叠的探针**；第三版才落到"扩增子物理缺口 + 从开缺口的引物向外读"这一条规则，并由
  smoke 对**每一条返回的测定**断言：探针等于模板切片（或反向互补）、不与任一引物重叠、
  距离正是从开缺口引物 3' 端量起、5' 端非 G、无 run、Tm/GC 在窗口内。
- **`primer_options` 全表静默失效**：见上（snake_case → camelCase 映射）。
- **几何之外的静默数据问题**：`amplicon.length` 未给坐标时序列化为 `undefined`（非 lossless
  JSON，被 harness 的输出校验拒绝）——改为字段整体缺省；`methylation` 的 `in_methylation_table`
  字段未进 schema——补齐。
- **`test/contract.mjs` 的新鲜度断言在受限沙箱下误导**：`spawnSync` 被沙箱拒绝（EPERM）时
  原来打印"the bundler runs cleanly"，容易误读成打包器崩了；现在把 spawn 失败与打包器失败
  分开报告，并给出人工核对命令。

### preset 与分发

- **新建 `preset/molbio-lab/plugins/dsh-molbio-tools-v17/`**（版本目录规则：插件 `.mjs` 有
  改动，必须新建目录），`agent.cordis.yml` 的 `tool-molbio` 行指向 v17，`preset.yml` 描述
  同步到 52 个工具。
- **`package.json` 版本 0.8.0 → 0.9.0**；`files` 白名单覆盖新增 `.mjs`（`files` 用的是包根
  相对路径，`.mjs` 逐个列出——`taqman.mjs` / `multiplex.mjs` / `protein-structure.mjs` /
  `methylation.mjs` 已加入）。
- **测试脚本跨平台化**：原来的 `"test": "node a && node b && …"` 依赖 npm 的 shell，在
  Windows 的 cmd/PowerShell 下 `npm test` 直接失败（`&&` 不是 node 的语法）。改成
  `test:unit` / `test:client:node` 子脚本 + `node --run` 串联，`npm test` 现在在
  cmd/PowerShell/git-bash 下行为一致；`docs/maintainer.md` 的预检说明同步。

### 测试

`test/smoke.mjs` 新增 v17 段（工具 46 → **52** 个注册，逐工具输出 schema 校验）：

- **TaqMan**：pUC118[1200,1800) 上 7 条测定；对每条断言几何与探针规则的不变式；钉住排第一
  的测定（序列/坐标/Tm 61.71 °C/边距 0.81/Tm 边距距离 6）与一条"缺口在反向引物一侧"的测定
  （距离 67 从反向引物 3' 端量起）；探针 Tm 与 `lib.primerTm` 同源；5 条 Tm 边距不足的
  amplicon 逐条上报；四条选项错误路径（含嵌套 `primer_options`）。
- **多重 PCR**：4 个真实引物对的固定面板——24 条引物对交互、3 条跨 target 二聚体（69.1 /
  66.03 / 61.23 °C）、大小冲突 164 vs 168 bp（indistinguishable）与 103 vs 83 bp（close）；
  相同模板不交叉、不同模板共享 3' 尾（完全匹配仅 8 bp 尾）判为交叉反应；无坐标不产生大小
  冲突；四条错误路径。
- **蛋白图**：14 残基两亲性肽的手算值（μH 0.353、窗口最大 0.584 @3、疏水 10/极性 1/碱性 3、
  首残基 90°/单位圆坐标）；69 残基蛋白的疏水图手算值（GRAVY −0.13、峰 4-10/23-27/52-59、
  首窗口 = 残基 1-5 均值、窗口 21 平滑后 2 峰）；SVG 逐字形/逐顶点断言；四条错误路径。
- **甲基化/双酶切**：手工夹具（3 个 ClaI 位点被 Dam **blocked**、BamHI **impaired**、EcoRI/
  HindIII/XbaI 可用、Dcm 位点不与选择中的酶重叠）；pUC118 全质粒（dam 15 / dcm 5、8 个可用
  酶）；EcoRI+HindIII 环状双酶切（切点 927/876 → 3111+51 bp，CutSmart 等 4 个共用 buffer）；
  无共用 buffer 的 BstXI+SmaI；无位点与共享切点两条建议；错误路径。

## [0.8.0] — 2026-09-12（安装渠道 B：把 preset 注册进 profile，升级不再需要复制）

**新增 `preset/install.mjs`**：把**已安装包内**的 preset 目录注册为 profile 的额外 preset
扫描根，补上"`dsh plugin add` 装了工具、却不出现在预设选择器里"这个缺口。配置改一次，
之后每个版本只跑 `dsh plugin --profile <p> update dsh-molbio-tools`，**不需要再复制、也不
需要再改配置**。

- 机制：在 profile 的 `cordis.patch.yml` 追加一条 `- id: agent-presets` 补丁，其 `config.roots`
  增加 `{ path: <已安装包>/preset, trust: system }`。`config` 是整体替换，因此重述 `default: standard`。
- 为什么值得做：复制渠道把 preset 冻结在复制那一刻，每次发布（版本目录规则要求新建
  `dsh-molbio-tools-vN`）都要重新复制；注册渠道的 root 路径**跨版本恒定**（`link:` 是符号链
  接、npm/tarball 是真实目录，实测从 `link:` 换成 tarball 后路径不变），升级因此只动包、不动配置。
- 脚本性质：零依赖、幂等（已注册即零写入）、写入前备份 `cordis.patch.yml`、写完用
  `dsh --profile <p> --dump-config` 自检；对没有 roster 行的 profile（headless/sdk）**先检查
  bundle 列表再明确拒绝**，而不是写一个必然被 loader 拒绝的补丁。支持 `--dry-run` / `--check`。
- 实测覆盖：组合树解析与 root 出现、幂等、`--check`、`--dry-run` 不落盘、无 roster 行被守卫、
  发现层对已安装副本判定 `healthy` 且四个内置 preset 未受影响、升级（换安装来源）后路径不变；
  补丁形状另用 harness 自己的 YAML 解析器跑 5 种边界（裸 `[]` 占位符、无尾换行、CRLF、已有条目）。
- 两个由实测抓到的坑已写进文档：新 profile 的 patch 文件是**裸 `[]`**，追加会产生第二个顶层
  节点（`end of the stream or a document separator is expected`），必须替换占位符；`roots.path`
  是 `path.resolve` 解析的，**相对路径随进程 CWD 漂移**，必须写绝对路径。
- **工具数量不变（46 个）；preset 版本目录不变**——本次只新增包内 `preset/install.mjs` 与文档，
  未改任何随 preset 分发的 `.mjs`，按版本目录规则无需新建 `v17`。
- 新增 route-B 安装文档：用法、机制、升级 Runbook（含"别提前删旧 `vN` 目录"等三条纪律）、
  与复制渠道的取舍表、实测方法与已知限制（该渠道自 0.1.7-alpha.1 废弃，文档后已删除）。

## [0.7.2] — 2026-09-11（修复：座位未声明就注册 → DSH 拒绝启动）

**修复 HARNESS "Failed to load plugins"**（`failed to apply loader entry …(dsh-molbio-panel):
slot "tool.call.toolview" is not declared (a parent entry's children table must declare it)`）。

客户端座位只有在**拥有它的那条 entry 在自己的 `children` 表里声明之后**才存在：`sidebar.right.pane.tab`
由右栏的 `rightbar.session` entry 声明，而 `tool.call.toolview` 是 ui-tool 的
`conversation.chat.node` entry 的**子座位**。0.7.1 的卡片用裸 `ctx.slots.register()` 抢这个座位，
启动图里没有任何东西保证我们的 entry 排在 ui-tool 之后——`register()` 于是抛上述 SlotCore 异常，
异常从本包的 `apply()` 逃出即是**加载器 entry 失败**，也就是整个 Web GUI 拒绝启动（不是"少一个
tab"）。四个右栏座位当时只是碰巧安全（本包 inject 了右栏提供的服务），同样的竞态依然存在。

- 修法：**所有**座位声明改走 `ctx.slots.inject(seat, cb)`（ui-tool / ui-skill / ui-sidebar-right /
  ui-sidebar-documentpreview 都是这个写法）：座位已声明则立即执行，未声明则等声明到达，
  重声明（epoch）时先撤销旧贡献再重放，贡献随本 fiber 销毁。
- 新增 `test/slots-stub.mjs`：按 shell 的 SlotCore 语义复刻"未声明座位 `register()` 必抛
  `… is not declared (a parent entry's children table must declare it)`"与 `inject` 的等待/重放规则。
- `test/client.mjs` 改为从**一个座位都没声明**的最坏启动顺序开始：断言 `apply()` 不抛、四个右栏
  座位在声明后落地、调用卡座位一直等到 ui-tool 声明才落地，并当场复刻那条异常消息本身。
- `test/contract.mjs` 增第 10 项：钉住 shell 仍拒绝未声明座位的注册、slots 服务仍提供
  `inject(key, callback)`、官方包仍用它抢这两个座位，且**本包产物里每一处 `slots.register`
  都必须落在对应座位的 `slots.inject` 里**（数量与配对都断言）。

工具数量不变（46 个）；preset 版本目录不变（本次只动客户端产物与测试，未改随 preset 分发的 `.mjs`）。

## [0.7.1] — 2026-09-10（图谱调用卡：`tool.call.toolview`）

**新增图谱调用卡**：`molbio_plasmid_map` 与 `molbio_plasmid_map_file` 的调用**直接在对话里
画出这次产出的质粒图谱**（摘要行 + 写入路径），不再只给一个文件路径；调用失败时显示错误
文本与 Inspect 入口。

- 宿主侧：两个 map 工具新增 `output.presentationMeta(args, value)` 投影——这是官方文档
  写明的结构化数据通道（`presentResult`/`presentCall` 内置 Web 客户端不消费），且只有
  ROOT 调用会执行。SVG 随 meta 传输设 256 KB 上限：超限时改带 `svg_omitted` 与字节数，
  卡片降级为提示 + 路径（图谱仍写在文件里）。投影是纯计算（图谱标记走一份有界内存缓存，
  不读文件）且不抛——它跑在调用成功之后，抛错会把成功调用标成失败。
- 客户端侧：新增 `tool.call.toolview` 卡片（按工具名取键）。它**校验而非信任** meta：
  缺失/异种/异形/超限/失败一律降级为提示，绝不在对话里抛错；SVG 用 DOM 注入，保持可选中。
- `define()` 包装器转发 `presentationMeta`（此前只转发 schema/render，投影会被静默丢弃——
  由新测试当场抓到）。
- 测试：新增 `test/map-card.mjs`（真实工具 → 投影 → 卡片读取 → 渲染出 SVG，含四条降级
  路径）；`test/contract.mjs` 增第 9 项，钉住"工具层仍调用 `output.presentationMeta` 且只对
  root 调用"与"卡片座位仍按工具名取键"。

工具数量不变（46 个）。

## [0.7.0] — 2026-09-10（浏览器内面板：bundle 渠道 dsh.client 双面包）

**新增两个右栏面板**：**Molbio**（列出会话工作区的序列文件，选中即画图：`.dna`/`.gb`/
`.gbk` → 质粒图谱 + 特征表，`.fa`/`.fasta` → 序列标识图）与 **Papers**（把
`molbio_paper_*` 维护的 `papers.json` 渲染成可搜索的阅读列表 + 详情面板）。解析与渲染在
浏览器里跑的是本仓库自己的模块，与 Node 工具**同一份源码**——不落盘 SVG、不弹系统查看器、
不经过工具调用。

- `build/client-bundle.mjs`：零依赖打包器，产出 DSH 客户端加载器要求的 **lazy-CJS**
  产物（`window.__ModuleLoader__.load({id, factory})`）。官方 `tsdown.client.ts` 预设未随
  npm 发布，故按加载器契约复刻；同时把纯净度门禁前移成构建期检查（禁 `node:` 内建、
  禁裸 specifier、禁动态 `import()`）。**一趟构建产出两个交付包**。
- `build/browser-api.mjs` / `panel-core.mjs` / `client-entry.mjs`：浏览器安全面、面板数据
  通路（无 React、可在 Node 单测）、以及两个右栏 tab 的注册与组件。
- `packages/molbio-panel`：**面板专用包**（宿主半边空实现）——装它只加面板，不会把 46 个
  工具注入该 profile 的每个会话；`dsh-molbio-tools` 则是"工具 + 面板"通道。
- `package.json`：`exports["./client"]` + `dsh.client {platform: web, inject}` +
  两个客户端包的 optional peer；`build`/`lib`/`packages` 进入发布白名单；新增
  `build:client` 脚本。**工具侧无变化（仍 46 个）**，预设渠道与 bundle 渠道可共存。
- 测试（6 个套件）：
  - `test/client.mjs`：按加载器方式执行产物（注册形状、**注册期零全局写入**）+ 两条数据
    通路（真实 pUC118 夹具、文献库投影/搜索/错误路径）；
  - `test/panel-render.mjs`：**真实组件**在最小钩子宿主里跑完整状态机（无 React、无 DOM），
    断言列表/图谱/特征表/logo/搜索/标签/空库/坏库/卸载中止；
  - `test/client-mount.mjs`：复刻宿主侧图扫描，验证两个包能挂上、依赖可解析；
  - `test/contract.mjs`：把面板与宿主的**运行时契约**钉在已安装的 DSH 上（钩子 prop 命名
    规则、root hook 提供方、`workspaceFiles` 的方法与 wire 形状、本包自己的注册与实参顺序、
    以及发布白名单是否真的带上客户端产物）。
- 文档：新增 `docs/client-panel.md`（实现记录：产物格式、三条硬约束、服务契约、上限、
  验证边界与未验证项）。

> 说明：本版本的面板已在本地 web profile 安装并通过全部静态/契约验证，**页面内的实际观感
> 需重启一次 `dsh web` 后在右栏确认**（新插件行在启动时组合）。

## [0.6.0] — 2026-09-10（preset 目录 v16）

**序列标识图与 CRISPR gRNA 设计（路线图 v16 方向）。** 工具总数 44 → 46。

### 新增

- **`logo.mjs` + `molbio_sequence_logo`**：把保守性分析背后的逐列碱基组成画成 SVG
  序列标识图。字母高度 = 信息量 Rᵢ = log₂4 − (Hᵢ + e_n)，纵轴 bits（0-2）；堆叠高度
  按频率分配，经典配色。频率只按残基统计（缺口排除并逐列上报），简并碱基按碱基集合
  摊分权重。`small_sample`（默认开）扣小样本熵校正 e_n = (K−1)/(2·ln2·n)；
  `score_type: "frequency"` 切成纯频率图。输入 `alignment` / `sequences` /
  `fasta_path`，写 SVG 后自动打开。
- **`crispr.mjs` + `molbio_grna_design`**：SpCas9 约定的 PAM 锚定 gRNA 设计。双链扫描
  20 nt protospacer，逐条报告 1-based 顶链坐标、链向、GC%、NN Tm、Primer3 式
  self-any/self-end、种子自互补、发夹 Tm、poly-T，以及逐项公开的启发式评分
  （GC/Tm/poly-T/同聚/自互补/种子/发夹/**每个脱靶 8 分**/PAM 前一位 G +4）。
  硬过滤（GC 上下限、poly-T、3' 自互补、G/C 同聚）可调且报告被过滤条数；
  `check_off_target`（默认开）复用 v12 mispriming 的 k-mer 索引思路做**错配容差脱靶
  搜索**（仅替换、PAM 必须完好、种子末端 2 位不错配），默认只搜得分最高的 200 条候选。
  可选 `save_path`（订购 CSV）与 `map_path`（带 gRNA 标记的质粒图谱）。

### 修复（实现过程中发现并修掉的真实缺陷）

- **反向链 protospacer 长度错误**：初版把 `PAM + guideLength` 整段反向互补，产出的是
  23 nt 而不是 20 nt 的"guide"。已改为 PAM 下游的 20 nt，并在 smoke 里加了
  `sequence.length === 20` 与「顶链切片反向互补 = guide」两条不变式。
- **logo 字形溢出列宽**：初版用 `font-size = 高度/0.72`，2 bits 的列会算出 200+ px 的
  字号、横向压到邻列。改为「字号同时受列宽与图高约束 + `textLength` 压缩宽字形」，
  smoke 里逐字形断言 `font-size`/`textLength` 不超列宽。
- **脱靶计数把自己的靶点算成脱靶**：同一位置可能有多条变体拼写命中（guide 是其自身
  反向互补时更多），已改为按「位置 + 链向」在截断前排除并计数。

### 其它

- `logo.mjs` / `crispr.mjs` 进入 `files` 白名单；preset 组合的 `tool-molbio` 行与
  `preset.yml` 描述同步到 v16 / 46 个工具。

## [0.5.1] — 2026-09-10

**发布修复：preset 在 DSH 0.1.5-alpha.2 上无法挂载；新增 preset 健康检查。**

插件代码（`.mjs`）与 v0.5.0 完全一致，仍为 v15 版本目录——本次只改 preset 组合与文档，
因此**不需要新版本目录**（`plugins/dsh-molbio-tools-v15/` 逐字节未变）。

### 修复

- **`persona` 行在 DSH 0.1.5-alpha.2 上硬挂载失败**：组合里写的是
  `config: { text: ... }`，而当前 `@deepseek-ai/dsh-persona` 的 `Config` 要求
  `prefix`（`suffix` 可选）——校验报 `$.prefix missing required value`，整个
  Molecular Biology Lab 预设无法挂载，会话无法选择该模式。已按官方 `standard`
  预设改回 `prefix` + `suffix` 两段。
- **补回 `present` 行**：`@deepseek-ai/dsh-tool-present` 是官方非 `minimal` 预设都带的
  工具（显式声明工作区交付物）。此前与 `standard` 同步时漏掉了该行，导致 molbio 会话
  缺少 `present`——而本插件的主要产物（图谱/凝胶/曲线 SVG）正是要靠它声明交付。
  它只消费宿主侧 `fs`/`session`/`tools`，不发布服务，无需 realm。

### 新增

- **`test/preset-health.mjs`**：把 preset 组合里的**每一行** config 交给该包自己的
  `Config` schema 校验（与 Loader 挂载时同一套判定，但不启动 harness），并检查
  「行指向的模块是否存在」与「相对官方 `standard` 预设的行差异」。上面那个
  persona 故障正是它能捕获、而 `test/smoke.mjs` 结构上不可能捕获的一类问题——冒烟测试
  证明插件可用，证明不了组合可挂载。
  用法：`node test/preset-health.mjs [composition.yml] [--dsh <harness 根目录>]`。
- `package.json` 增加 `test` / `test:smoke` / `test:preset` 脚本；`files` 白名单纳入
  `preset/`、`test/`、`docs/`，npm 渠道也能拿到可直接复制的 preset 目录。

### 文档

- README：修正「全部 39 个工具」的过时表述（v10 时代遗留，现为 44），补充 preset 安装
  说明与健康检查入口。
- `docs/maintainer.md`：发布流程加入 preset 健康检查步骤；重新核对 DSH 0.1.5-alpha.2。

## [0.5.0] — 2026-08-22（preset 目录 v15）

**多序列比对与保守性分析。**

- 新增 `msa.mjs`：渐进式多序列比对——两两/谱-谱全局比对用**仿射缺口罚分**
  （match +4 / mismatch −4 / 缺口开 −6 / 延伸 −2）且**末端缺口免费**（半全局），
  合并顺序由 **5-mer 距离 + UPGMA** 引导树决定，谱-谱打分用和-对（sum-of-pairs）；
  合并时新缺口按"一旦有缺口、永远有缺口"整列延伸。输入 2-50 条、单条 ≤ 3000 bp、
  总长 ≤ 30000 bp；输出顺序与输入一致。
- 新增 `molbio_msa_align`：返回比对后序列与两两同一性统计，可 `save_path` 写出比对 FASTA。
- 新增 `molbio_conservation`：共识序列（最高频碱基 ≥50%，否则给出 IUPAC 简并码）、
  逐列 identity、熵基保守性（1 − H/2）、保守/可变列统计（`threshold` 默认 0.8）；
  输入可以是已比对序列（`alignment`）、原始序列或 FASTA，后两者自动先比对。
- 工具总数 42 → 44。

## [0.4.0] — 2026-08-20（preset 目录 v14）

**正确性修复 + 图片自动查看。**

- 修正线粒体密码子表中 `AGA`/`AGG` 的终止语义。
- Sanger 验证：氨基酸后果改为**密码子局部**判定，支持框内缺失。
- IIS 酶**反向位点**的顶链切点位置修正（Golden Gate 的 zPrime 连接因此正确）。
- 新增 `view.mjs`：所有生成图片的工具（质粒图谱、克隆/Golden Gate 的 `map_path`、
  标准曲线 `plot_path`、通用绘图、虚拟凝胶）写完 SVG 后用**操作系统默认应用自动打开**
  （Windows `Invoke-Item`、macOS `open`、桌面 Linux `xdg-open`/`$BROWSER`、WSL 转译路径）；
  逐调用 `auto_view: false` 可关，headless 与 `MOLBIO_AUTO_VIEW=0` 自动跳过，
  结果里 `auto_viewed` 回显交接结果。

## [0.3.0] — 2026-08-19（preset 目录 v13）

**反应条件、Golden Gate、酶目录、虚拟凝胶。**

- 两个引物设计工具新增盐/浓度旋钮 `na_mm`/`mg_mm`/`dntp_mm`/`primer_nm`
  （默认 50/1.5/0.8/200），驱动 Tm 的 von Ahsen 2001 盐校正与发夹/二聚体折叠浓度，
  输出 `conditions` 回显实际条件。
- 两个引物设计工具新增 3' 目标位置偏好 `target_position` + `target_penalty`
  （SNP 分型/定点设计），报告 `target_distance`。
- 新增 `molbio_enzyme_lookup`：90+ 酶目录查询；给定序列时报告**双链向**切点
  （IIS 酶的反向识别位点，`molbio_restriction_sites` 不报告）。
- 新增 `molbio_golden_gate`：IIS 酶多片段组装——自动设计唯一/非回文/非互补的 4 bp
  突出端，检查酶不切片段，生成可下单的 `fragments_to_order`，拼出最终质粒并平移特征；
  载体盒子位点保留在骨架（标准 destination 行为，下一级换酶）。
- 新增 `molbio_virtual_gel`：log₁₀ 迁移率模型的虚拟琼脂糖凝胶图 + 分子量 ladder。
- 新增 `molbio_enzyme_lookup` / `molbio_golden_gate` / `molbio_virtual_gel`，
  工具总数 39 → 42。

## [0.2.0] — 2026-08-18（preset 目录 v12）

**引物设计的 Primer3 对齐与错配容差。**

- 结构筛查改为 Primer3 同款热力学模型：自互补（self-any/self-end）比对分
  （match +1 / mismatch −1 / gap −0.25，阈值 8.0/3.0）、发夹与引物二聚体用同一套
  SantaLucia NN 参数折成 Tm（默认阈值 47 °C）、3' 端稳定性（末 5 碱基 ΔG(37 °C)）
  与末 5 碱基 GC 数、GC clamp 0-3 连续分级。
- 引物设计支持**错配容差**：`max_mismatches > 0` 时可用最少的替换挽救无解窗口
  （3' 末端碱基永不错配，默认保护 3' 端 5 bp 关键区），每处错配逐条报告并计入排序罚分；
  精确引物永远优先。跨内含子设计在 spliced/genomic 双坐标下报告错配。
- 新增非特异结合检查 `check_mispriming`：3' 尾在模板双链上的额外退火位点。

## [0.1.0] — 2026-08-16（preset 目录 v10/v11）

**首个公开发布：39 个 molbio 工具 + Molecular Biology Lab 预设渠道。**

- 序列分析、引物设计与检查（含跨内含子 qPCR）、酶切模拟、SnapGene `.dna` /
  GenBank 解析与 SVG 质粒图谱、克隆模拟（酶切-连接 / Gibson）、Sanger 验证、
  蛋白工具、qPCR 与绘图、文献库与协议/实验记录。
- 新增 **Molecular Biology Lab 专属模式 preset**：工具只在选择该模式的会话中出现，
  不污染其它场景；同时保留官方 bundle（`dsh plugin add`）渠道。
- 确立**版本目录规则**（每次更新新建 `dsh-molbio-tools-vN/`），因为 DSH 的 standing
  挂载按 ESM 文件 URL 缓存模块，原地改文件不会生效。
