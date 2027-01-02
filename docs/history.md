# 版本历史与教训（History）

> 更新：2027-01-01 · 当前包版本 **1.4.0**

本文记录已经发生的版本里程碑，以及反复验证过的教训。完整的逐版实现细节在
[CHANGELOG.md](../CHANGELOG.md)；未来方向见 [roadmap.md](roadmap.md)；由事故换来的硬规则在
[rules.md](rules.md)。

> **版本目录已删除（0.13.0）。** 早期 preset 用相对路径 `./plugins/dsh-molbio-tools-vN/index.mjs`，
> 为规避 ESM 按文件 URL 缓存的限制，每次发版都要复制一个新目录；改用包名引用后该机制连同
> 195 个文件一起删除。下文出现的 `vN` 是历史版本标签，不再是维护要求。

---

## 版本里程碑

> **2026-12-20 基线迁移**：`molbio-lab` 的默认从 0.32.0 的 B 臂（eager+grouped）迁到 **0-starter + 精确工具预取**——`toolLoading: on-demand`、`initialToolboxes: []`、`prefetchMode: 'tools'`。这是同日真实模型结果后的产品取舍（接受 +9.0% 费用，−0.44pp 视为波动），不是旧 gate 被回写为通过；详见 [default-baseline-2026-12-20.md](default-baseline-2026-12-20.md)。下表的 0.32.0 行描述发布当时的状态。

| 版本 | 交付主题 | 工具数 |
| --- | --- | --- |
| 1.5.0 | 2027-01-02 路线图 #22/#24：新增 `molbio_coiled_coil_disorder`（heptad log-odds 卷曲螺旋、IUPred 风格局部无序能量、FoldIndex）与 `molbio_rna_structure`（Nussinov DP + 回溯、点括号/发夹/环、弧线 SVG，500 nt 上限）；适配 DSH 0.4.1-alpha.2；落地更新/修复/适配/提交四套工作流与版本脚本；75 工具 / 77 题；面板 0.1.25 | 75 + loader |
| 1.4.0 | 2027-01-01 稳定性审计修复：17 High / 30 Medium 清单落地——修掉 mutagenesis 长度死循环、niceTicks/niceStep OOM、primer_check O(n³)、translate ORF O(n²)、MSA DP 预算、silent-site add、结构键推断、PCR 位点列表、ABIF elementCount、FASTQ max_plot_bases、图形卡片崩溃、preset select 按需状态、TN93/Nc/mispriming/PubMed XML 等；新增 24 个 stability 回归套件，73 工具 / 75 题、DSH 0.4.1-alpha.1 不变；面板 0.1.24 | 73 + loader |
| 1.3.0 | 2026-12-31 按需预取预测器升级：语义层（中文改写/否定作用域/概念同义/文件与动作冲突/记录类动作）+ 从注册表派生的 BM25 能力索引 + 置信门控融合 + 概念题弃权门；新增 5 份独立盲验证集和真实报告回放；真实模型全量 75 题×3 轮 A/B：loader 调用 −36.8%、步数 −17.5%、总 token −17.0%，通过数无显著差异；学习式 reranker 离线实验未启用；73 工具 / 75 题、面板 0.1.23 不变 | 73 + loader |
| 1.2.0 | 2026-12-30 适配 DSH 0.4.1-alpha.1：preset 吸收 `tool-cua` 行；工作区文本/PNG 写入改用必填 FsWriteOptions（`createMode: 0o644`）；浏览器面板解码 `workspaceFiles.readBytes` 的 `Blob` 结果；按需工具箱组级 guidance 改为整组可见后一次渲染，消除预取/加载反复改写提示段的缓存失效；兼容下界抬到 0.4.1-alpha.1、CI pin 与 Store 证据同步；面板 0.1.23 | 73 + loader |
| 1.1.0 | 2026-12-27 适配 DSH 0.4.0-rc.1：preset 吸收 `progress-updates`、移除 workflow/Ralph 组；客户端改用 WorkspaceLocation（绝对路径 + hostId）与 `remote:workspaceFiles` 服务键，跟随 `useProjection`/`useSession` hooks；面板 0.1.22；兼容下界抬到 0.4.0-rc.1；25 个序列工具补文件路径与 `record`，长序列 benchmark 题面迁到工作区文件并加看守；真实模型复测 5/5；统一序列解析入口；面板支持大文件、目录导航/过滤/刷新与文献分页 | 73 + loader |
| 1.0.0 | 2026-12-22 首个稳定版：0-starter + 精确工具预取成为默认；DSH 0.3.0-rc.4 基线与兼容声明；修 fork/resume 提示与恢复消息预取、prefetch 词边界和 tarball 自检 | 73 + loader |
| 0.32.0 | 2026-12-19 结构重构：thin index + tools/ 领域模块、按需 toolbox（starter 14 + molbio_toolbox、MCP_SERVERS guidance）、benchmark --jobs/专用工作区、persona prefix；真实 A/B 后默认 B（eager+grouped），C on-demand 未过 gate；快照逐字节不变 | 73 + loader |
| 0.31.1 | 2026-12-16 审计遗留技术债：统一重复 helper、`$BROWSER` argv 解析、phylo unaligned NJ、收紧无引用导出；面板 0.1.21 | 73 |
| 0.31.0 | 路线图 #15：新增 `molbio_qpcr_curve`（荧光 Cq/4PL、熔解峰、96 孔板配液）；工具 72 → 73、benchmark 74 → 75；Computer Use 改记为宿主能力；面板 0.1.20 | 73 |
| 0.30.0 | 2026-12-15 全面审计修复：Windows auto-view 命令注入、双向/环状酶切、环状 Sanger 对齐、TaqMan/引物数值、发布 preflight/工作流、解析绘图与资源上限；DSH 升到 0.3.0-rc.2 验证；面板 0.1.19 | 72 |
| 0.29.0 | 18 个画图工具新增 `png_path`：经 `ctx.fs.writeBytes` + `sandboxPolicy` 写工作区 PNG；显式写失败报错，`attach_image` 保持降级；benchmark 73 → 74 题（`png-output`） | 72 |
| 0.28.4 | DSH 0.3.0-rc.2 适配：清单补 rc.2 `compatible`，preset 行零改动，CI pin 与 store 证据同步 | 72 |
| 0.28.3 | DSH 0.3.0-rc.1 适配：修 `incompatible-version` 拒绝，跟上游 preset 两行并改 order 6，`contract` 跟随宿主搬家 | 72 |
| 0.28.2 | 审计修复、参数校验收紧、发布流程门禁（`build/check.mjs`）；面板 0.1.18 | 72 |
| 0.28.1 | 提示面受测化（`test/prompt.mjs`）、文件输入边界收敛、benchmark 判分按内容而非措辞 | 72 |
| 0.28.0 | 蛋白注释、注释导出与序列编辑、Sanger 读段组装与编辑结果归类（survey #13/#14/#21/#10/#27/#31） | 65 → 72 |
| 0.27.1 | DSH 0.2.3-alpha.2 适配；面板改读 `workingDirectory` projection；Include 改用 `parseEntryYaml` | 65 |
| 0.27.0 | 双链热力学 `molbio_duplex_thermo`（survey #9）；错配双链拒绝估算 | 64 → 65 |
| 0.26.0 | Papers tab 的 PubMed key 常驻徽标、检索结果标注凭据通道、详情页表单状态徽标 | 64 |
| 0.25.3 | DSH 0.2.2-rc.5 适配；上游 `standard` 未变，只补声明 | 64 |
| 0.25.2 | DSH 0.2.2-rc.3 适配；新增“已安装 harness 必须声明 compatible”的守卫 | 64 |
| 0.25.1 | DSH 0.2.2-rc.2 适配；preset 吸收上游三处变更（29 → 30 行） | 64 |
| 0.25.0 | 面板内真实 3D 结构预览（PDB/mmCIF/SDF）；软件光栅化、拖拽旋转与表示切换 | 64 |
| 0.24.1 | 输入边界与数据安全加固：BibTeX 不覆盖库、相对读取按会话工作区、大输入防 `RangeError` | 64 |
| 0.24.0 | 载体/接头污染筛查与 FASTQ 修剪；修 FASTQ QC 接头表的 RNA→DNA 静默错 | 62 → 64 |
| 0.23.0 | 跨内含子引物朝向修复、logo/gRNA 调用卡、蛋白电荷与 dotplot；DSH 0.2.2-rc.1 适配 | 60 → 62 |
| 0.22.2 | DSH 0.2.1-rc.5 适配；`contract` 兼容桌面版裁掉 `lib/types` 的形态并加突变自检 | 60 |
| 0.22.1 | PubMed key 解析改为 `api_key` → DSH 凭据库 → 环境变量；插件详情页配置表单 | 60 |
| 0.22.0 | DSH 0.2.1-rc.3 适配；PubMed 官方 E-utilities 与 NCBI API key 通路 | 60 |
| 0.21.1 | DSH STORE 提交前置：单 patch 文件、`engines.dsh`/`dshReleases` 声明、根 tarball 单清单 | 60 |
| 0.21.0 | DSH 0.2.1-rc.2 适配：preset 逐行重抄；contract 断言行重锚；两条 suspended 记录重录 | 60 |
| 0.20.1 | 插件专属图标（透明底双螺旋 SVG）；运行时零改动 | 60 |
| 0.20.0 | Cas PAM 家族几何、TaqMan MGB/订购 CSV、multiplex 条件、批量分析 CSV、静默位点突变 | 60 |
| 0.19.0 | 环形/扇形旋转多行标签；新增 `molbio_alignment_postprocess` | 58 |
| 0.16.0 | 修掉 benchmark 交出的前两条缺陷：引物朝向、甲基化参考表（均加源码/手算回归） | 57 |
| 0.15.3 | 补回客户端宿主锚点（两个侧栏 tab 曾静默消失） | 57 |
| 0.15.2 | `--changed` 自动选择 benchmark 题；修 client bundle 的 CRLF 误报 | 57 |
| 0.15.1 | benchmark 支持 `--tools`；`covers` 虚报守卫 | 57 |
| 0.15.0 | benchmark 扩到 57/57 工具（49 题，core/full 分档）；查出引物方向缺陷 | 57 |
| 0.14.0 | 文档按 rules/workflow/roadmap/history 拆开；首个可用性 benchmark | 57 |
| 0.13.1 | 在 DSH 0.1.7-alpha.2 上验证；修 preset order 撞号 | 57 |
| 0.13.0 | 适配 DSH 0.1.7-alpha.1（面板读文件、preset 进 bundle）；删除版本目录 | 57 |
| 0.12.0（v20） | 比对残基守恒、`<tspan>` 多行文本、`font-metrics.mjs` | 57 |
| 0.11.0（v19） | 实验台分析五件套（FASTQ QC、密码子用量、系统发育、in-silico PCR、CpG/GC）与 `svgio.mjs` | 52 → 57 |
| 0.10.0（v18） | `svgpng.mjs` 与 11 个画图工具的 `attach_image`；当时 fs 只允许文本 | 52 |
| 0.9.1 | 修 DSH 0.1.6-alpha.1 的 preset 组合挂载失败 | 52 |
| 0.9.0（v17） | TaqMan、多重 PCR、甲基化/双酶切、蛋白图 | 46 → 52 |
| 0.8.0（v17） | route-B preset 安装渠道（后于 0.1.7-alpha.1 废弃） | 46 |
| 0.7.2 | 修座位抢注竞态（曾让 Web GUI 无法启动） | 46 |
| 0.7.1 | 图谱工具在会话内画图（`tool.call.toolview`） | 46 |
| 0.7.0 | 首个浏览器面板版本 | 46 |
| 0.6.0（v16） | Sequence logo + CRISPR gRNA 设计 | 44 → 46 |
| 0.5.0（v15） | 多序列比对（渐进仿射缺口）与保守性分析 | — |
| v12–v14 | Primer3 对齐与错配容差、Golden Gate/酶目录/虚拟凝胶、线粒体密码子与 Sanger/酶切几何修正 | — |

---

## 关键教训

### 1. 先证明守卫会失败，再相信它

- 每个守卫都要带**突变实验**：`test/prompt.mjs`、`test/drift-probe.mjs`、`test/contract.mjs`、
  `test/benchmark-score.mjs` 与发布前置都会先把输入改坏，确认断言会红。
- 旧版 preset 漂移检查只打印 note 并退出 0，曾放过不存在的 `workflow-worker-thread` 与
  被悄悄启用的 `tool-ralph`；现在逐行结构比对失败即阻断。
- 文档里的工具数、题数、任务名和产物一致性都有机器守卫（`build/check.mjs`）；
  “测试全绿”必须包含这些计数断言。

### 2. 工具行为以任务观察到的输出为准

- benchmark 曾抓出引物方向标反、甲基化表与 NEB 不一致等真实错误；之后还有 GenBank 折行
  location、PCR 环状/全长产物、FASTA 注释行、TaqMan 含 `N` 探针、跨内含子引物、MSA 尾残基丢失、
  FastQC 接头表 RNA→DNA 等静默错误。**参考表必须有来源，期望值必须有回归测试。**
- 不确定就拒绝估算（例如非精确反向互补的双链不解 Duplex 热力学）；歧义输入、未知参数与
  越界坐标明确报错，不“猜一个合理值”。
- 图片/渲染产物的像素与 SVG 都被断言；PNG 光栅化器不支持的构造必须计数上报，不能静默丢失。

### 3. DSH 集成：在真实安装上验证，别只改声明

- 版本门禁看 `engines.dsh`（或 DSH peer 依赖），商店声明看 `dsh.compatibility.dshReleases`；
  0.28.2 在 0.3.0-rc.1 上因两者失配被以 `incompatible-version` 整体跳过，0.28.3 才修复。
- 每次 DSH 升级都按 [change-process.md](change-process.md) 第 6 节重跑：指南 → 上游
  `standard` 逐行对比 → 冻结包对比 → 守卫（`contract` / `preset-health` / `drift-probe`）→ 真实安装。
- preset 行按**包名**引用（`dsh-molbio-tools`），不再复制版本目录；preset 的 `order` 不能与上游
  撞号（0.13.0 与 0.28.3 各踩一次）。
- 浏览器半只能走 bundle 渠道的 `dsh.client` 双面包，并需要宿主锚点行；preset 子树不参与客户端扫描
  （0.15.3 静默丢过两个右栏 tab）。客户端座位必须 `ctx.slots.inject`，0.7.1 的裸 `register()`
  曾让 Web GUI 完全无法启动。
- 宿主 API 会搬家：契约断言应读声明与行为（`SlotCore`、`standardHookPropName`、`writeBytes` 等），
  不要把压缩产物里的字面量当成长期契约。

### 4. 写入、路径与安全边界

- 所有文件读写经 `ctx.fs` 并携带会话 `sandboxPolicy`；相对路径按**会话工作区**解析，不是进程 cwd
  （0.24.1 修复）。禁止为了绕过限制直接使用 `node:fs` 或起子进程写盘。
- v18（0.10.0）时 `dsh-fs` 只接受文本，图片只能走 `ctx.attachments.saveImage` 附件通路；
  DSH 0.3.0-rc.1 新增 `writeBytes` 后，0.29.0 才实现 `png_path`。显式 PNG 写失败要报错，
  附件路径则保持 `image_note` 降级——两种语义不要混用。
- 自动打开只接受白名单扩展名；论文链接只允许 `http(s)`；凭据优先级为参数 → 凭据库 → 环境变量。
- 输入先做参数 schema 校验，再做领域校验；工具描述与系统提示段分工固定（见 rules 第 10 条）。

### 5. 测试、benchmark 与发布

- 测试分层各有职责：`smoke` 算得对，`svg*`/`charts` 画得对，`client*` 挂得上，`contract`/`preset*`/`drift*`
  跟得上 DSH，`benchmark` 回答模型是否会用。任何一层全绿都不能推出另一层。
- benchmark 的**离线校验**（`--offline`）验证期望值仍等于工具真实输出，属于 `npm test`；
  真实模型评测（`--model`）按需运行、花 token、不进 CI；冻结的真实响应放在 `test/fixtures/`，
  用来证明判分器仍会判错。改工具参数/描述/输出时更新对应任务并重跑 `--offline`。
- 根包与面板包是**两条独立版本线**：共享同一份浏览器源码，面板产物变化才 bump 面板版本；
  只改根包清单时保持面板版本。首次 npm 发布必须人工做一次，之后用 Trusted Publishing + `v*` tag。
- 发布说明只从 `CHANGELOG` 的 `### 新增工具` / `### 修复` 顶层项目生成；`build/release-preflight.mjs`
  在打 tag 前重跑全套检查。沙箱里用管道捕获子进程会得到 `EPERM`（git/npm 探测），发布前请在普通终端重跑。
- 没有工具行为变化就不重跑真实模型评测；只改文档/适配时 `bench --offline` 仍必须绿。

### 6. 被拒绝的方向与未完成边界

- 不把 agent 侧 computer use / browser use、持久 shell、全局工具等放进预设；不引入外部数据库或
  重二进制。当前完整清单见 [roadmap.md](roadmap.md) 第 4 节。
- 浏览器面板写回仍被 `workspaceFiles` Remote 的只读 API 挡住；在等上游 seam 时不重复勘察。
- 2026-12 审计里发现的遗留性能/一致性问题记录在 [roadmap.md](roadmap.md) 第 3 节，动相关代码前先复核。

### 更早的事故

- 0.1.2 → 0.1.5：漏掉 `persona` 的 `text → prefix/suffix` 契约变更，组合直接挂载失败。
- 0.1.6-alpha.1：组合引用了从未发布的 `workflow-worker-thread`，同时 `tool-ralph` 被悄悄启用。
- 0.7.1 → 0.7.2：裸 `slots.register` 抢座位，Web GUI 启动失败（`Failed to load plugins`）。
- 0.13.0：preset `order: 2` 与上游 `ptc` 撞号，选择器排序退化；客户端包只在 bundle 渠道可被发现。
