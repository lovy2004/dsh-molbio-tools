# 路线图（Roadmap）

> 更新：2027-01-02 · 当前包版本 **1.5.0** · DSH 基线 **0.4.1-alpha.2**

本文只回答“接下来做什么”。已经完成的版本、事故与教训见 [history.md](history.md) 和
[CHANGELOG.md](../CHANGELOG.md)；候选能力的评分依据、外部来源与不可行原因见
[capability-gap-survey.md](capability-gap-survey.md)。动手前先读 [rules.md](rules.md) 与
[change-process.md](change-process.md)。

---

## 1. 当前状态

- **版本与接口**：根包 `dsh-molbio-tools` 1.5.0（75 个 `molbio_*` 工具 + on-demand `molbio_toolbox` loader，零运行时依赖）；
  `dsh-molbio-panel` 独立版本线 0.1.25。`engines.dsh` 覆盖 0.4.1-alpha.2 起的 0.4.x，CI pin 到 0.4.1-alpha.2。
- **DSH 基线**：0.4.1-alpha.2（全局 npm 安装；本次验证 Node v26.12.1；上游 engines `^24.22.3 || >=26.13.1`）。
- **默认架构（2026-12-20 起）**：`molbio-lab` 使用 0-starter + 精确工具预取——`toolLoading: on-demand`、
  `initialToolboxes: []`、`guidanceMode: grouped`、`prefetchMode: 'tools'`。见
  [default-baseline-2026-12-20.md](default-baseline-2026-12-20.md)。
- **分发**：根包带工具与面板；面板专用包只带浏览器半，供共享 Web profile 使用。
  75 个工具只在 “Molecular Biology Lab” 专属模式里出现，由 bundle 的惰性宿主锚点发现客户端产物。
- **测试门禁**：`npm test` 覆盖插件（smoke）、渲染/光栅化、客户端、DSH 契约、preset 漂移、
  发布守卫、benchmark 离线期望值；CI 在 Ubuntu 与 Windows 上跑全套。
- **Computer Use 是宿主能力**：DSH 0.4.1-alpha.1 起按预设显式加载 `@deepseek-ai/dsh-tool-cua`（`exposedTool: cua_run_code`），宿主再通过“插件 → 内置插件配置”的“自动电脑操作”开关启用。本包的 `molbio-lab` 逐字吸收上游 `tool-cua` 行以保持 `standard` 等价；本包不注册 provider、不新增 `molbio_*` 工具，也不把 GUI 操作当确定性计算或文件写入路径。
- **benchmark**：77 题覆盖 75/75 个工具、14 道 core 题；真实模型评测按需运行，不进入 `npm test` 或 CI。
- **最近交付**：
  - 1.5.0：路线图 #22/#24 — 新增 `molbio_coiled_coil_disorder`（卷曲螺旋/无序区/FoldIndex 启发式）与 `molbio_rna_structure`（Nussinov RNA 二级结构、点括号与发夹弧图）；适配 DSH 0.4.1-alpha.2；落地更新/修复/适配/提交四套工作流与版本脚本；75 工具 / 77 题；面板 0.1.25。
  - 1.4.0：稳定性审计修复 — 修复挂起/OOM/崩溃类与静默结果错误（详见 CHANGELOG 1.4.0）；新增 `test/stability-*.mjs` 24 个回归套件；73 工具 / 75 题、DSH 0.4.1-alpha.1 不变；面板 0.1.24。
  - 1.3.0：按需预取预测器升级为语义层 + BM25 能力索引 + 置信门控融合，加入概念题弃权门；三次真实模型全量 A/B 显示 loader 调用 −36.8%、总步数 −17.5%、总 token −17.0%，通过数无显著差异；73 工具 / 75 题、DSH 基线 0.4.1-alpha.1、面板 0.1.23 不变。
  - 1.2.0：适配 DSH 0.4.1-alpha.1 — 预设吸收 `tool-cua`；工作区文本/PNG 写入改用必填 FsWriteOptions（`createMode: 0o644`）；浏览器面板解码 `workspaceFiles.readBytes` 的 `Blob`；按需工具箱组级 guidance 改为整组可见后一次渲染，避免预取/加载反复改写提示段；面板 0.1.23；兼容下界、CI pin 与 Store 证据同步；73 工具 / 75 题不变。
  - 1.1.0：适配 DSH 0.4.0-rc.1 — 预设吸收 `progress-updates` 并移除 workflow/Ralph；右侧栏改用 `useProjection`/`useSession` 与 WorkspaceLocation 形状的 `workspaceFiles`，服务键迁到 `remote:workspaceFiles`；面板 0.1.22；25 个序列工具补 `*_path`，长序列 benchmark 题面迁到工作区文件并加 schema/题面守卫；真实模型复测 5/5；统一 vector/alignment/bench/sequence/primers 的序列文件解析；面板改为完整文件读取，并支持目录导航、当前目录过滤、刷新和文献库分页。
  - 1.0.0：首个稳定版 — 0-starter + 精确工具预取成为默认、DSH 0.3.0-rc.4 基线与兼容声明；修 fork/resume 可见性提示与预取、prefetch 词边界和 tarball 自检。
  - 0.32.0：结构重构 — thin index + `tools/` 领域模块、on-demand 按需工具箱（starter 14 + `molbio_toolbox`，`MCP_SERVERS` guidance）、benchmark `--jobs` + `benchmark/.workspace`、persona prefix。当时真实 A/B 后默认是 **B**（eager + grouped guidance）；C（on-demand）未过 gate。注册快照逐字节不变。


## 2. 下一步候选

候选项按 [capability-gap-survey.md](capability-gap-survey.md) 的原始排名与可行性保留，编号不重排。
已完成的行已从本表移除；完整 40 条表、外部来源与“不可行”清单仍在那份调研中。规模是粗略估算：
**S** 小、**M** 中、**L** 大。排期不是承诺。

| survey # | 候选 | 规模 | 当前缺口 / 备注 |
| --- | --- | --- | --- |
| #16 | 用户矩阵 PWM/PSSM 扫描 | M | 接受 JASPAR/PFM 文本输入，双链打分与阈值；不内置矩阵数据库 |
| #17 | 串联 / 反向 / 间隔重复检测 | M | 现有 dotplot（#23）只做可视化；缺微卫星、回文与重复结构识别 |
| #18 | 基因型表群体遗传 | M–L | HWE 精确检验、F_IS/F_ST、LD、PCA |
| #19 | 微生物组 / OTU 表分析 | M–L | 多样性、稀疏化、距离矩阵、PCoA、PERMANOVA |
| #20 剩余 | HDR donor / ssODN 设计 | M | Cas PAM 家族几何已交付；HDR 供体、PAM 沉默突变未做 |
| #25 | siRNA / shRNA / 反义寡核苷酸设计 | S–M | 现有引物/探针设计之外的 RNAi 工作流 |
| #26 | 剪接位点与调控元件扫描 | M | Kozak、Shine-Dalgarno、polyA、TATA 等 |
| #28 / #29 | 覆盖度分析与聚类 / MDS | S–M / M | 距离矩阵聚类；零依赖 Jacobi eigensolver |
| 其余 | #32 / #33 / #35–#39 等 | S–M / M | 仍开放，见 survey 第 1 节；按实际需求决定 |

下一批的建议（未锁定）：偏“日常实验台”先看 #16/#17；#22/#24 已在本轮更新中交付。
任何新工具或新参数都按 [rules.md](rules.md) 第 6 条加入测试、benchmark 题，并按需跑一次真实模型评测。

### 按需工具箱的缓存优化（1.2.0 已解决提示段改写）

> **2026-12-30 状态：** 1.2.0 已解决“预取/加载时反复改写组级 guidance”的缓存问题：`tools/toolboxes.mjs` 的 `groupGuidance` 只在整组可见时返回固定原文，部分可见/无可见成员均返回空文本；因此预取单个工具或加载其他 toolbox 不会改写已发送的 system prompt 段。`test/toolboxes.mjs` 对全部部分状态断言“空 → 固定全文”只转换一次。当前默认 0-starter + `prefetchMode: 'tools'` 下初始声明 668 字符、prefetch 最大 7872 字符（预算 30,000），legacy/eager 全局段 5959/6000（默认 on-demand 全局段 2736/6000），完整 on-demand 文本面 8434/10000；新增可见工具首次带来的 schema 仍是不可避免的未缓存 token。`expected_length` / `expected_sha256` 完整性校验仍明确**不考虑**。

**未实施候选（需下一轮真实模型 A/B，不阻塞 1.2.0）**：

1. **扩展 starter**：只影响可选 starter 配置；当前默认 0-starter 下无收益。
2. **更细的 load 粒度（子组/单工具名）**：减少一次加载的新增 schema，但可能增加选错组、目录膨胀与回归成本；需真实模型对照。
3. **工具级常驻目录**：把 75 个工具名 + 一句话用途放进 loader guidance，减少选错组/假 load；当前完整 on-demand 文本面已 8434/10000，需先量目录增量与减少 load 的收益。
4. **鼓励一次加载多个 toolbox id**：数组已支持，只是提示文案优化，不改变新增 token 总量。

**历史依据**：0.32.0 时默认 B（eager + grouped），on-demand 可选未过 gate；post-gating C full 75×3 为 218/225、平均 3.49 步，cacheRead 占比 92.94% vs A 98.86%，缺口集中在 load 新增的 schema + guidance。随后 `prefetchMode: 'rule'` / `'tools'` 与 0-starter 的离线回放和真实模型实验促成了 2026-12-20 的默认迁移；决策记录见 [default-baseline-2026-12-20.md](default-baseline-2026-12-20.md)，原始实验报告未随仓库保留。度量口径仍记未缓存 input/题、总费用、每步命中率与 load 次数。

## 3. 已知限制与技术债

- **preset 行清单需手工同步**：`preset/molbio-lab/agent.cordis.yml` 是 DSH `standard` 预设的副本。
  每次 DSH 升级按 [change-process.md](change-process.md) 第 6 节更新并跑 `preset-health` / `drift-probe`。
- **浏览器面板仍只读**：`workspaceFiles` Remote 仍只有 `list` / `read` / `readBytes` / `stat`，
  文献库写回要等上游写入 seam；`png_path` 走的是另一条 `ctx.fs.writeBytes`，已可用。
- **benchmark 的覆盖是浅的**：多数工具只有一道题，单模型、单次运行，且不解码图片内容。
  细节见 [benchmark/README.md](../benchmark/README.md) 的 “Does NOT measure”。
- **DSH 契约需要持续验证**：`contract` / `preset-health` / `drift-probe` 必须随每个 DSH 基线重跑。
- **2026-12 审计遗留（0.31.1 已清）**：0.30.0 修了 High / Medium 和多数 Low（详见 CHANGELOG）。
  0.31.1 收尾：`gcPercentOf`/`escapeXml`/`hamming`/`buildKmerIndex` 等重复实现归 `lib.mjs`/`svgio.mjs`，
  `$BROWSER` 按命令行拆 argv，`phylo.mjs` 的 `unaligned: true` 按 method 走 NJ，并删除/收紧无引用导出。
  `crispr.designGrnas` 的歧义碱基只在模块直调可接受，工具入口已拒绝，不属缺陷。
- **刻意的旧代码重复**：`plot.mjs` 仍保留自己的绘图助手（为了不改旧像素断言）；下次必须改它时再统一到 `svgio.mjs`。
- **文档与验证现状**：`docs/` 只保留当前文档；删除的历史施工计划与审计原文的结论已并入本文件、
  [history.md](history.md) 或 `CHANGELOG.md`。

## 4. 明确不做（避免重复勘察）

- **不把 75 个工具全局注册**：工具只在专属模式里出现是设计选择（否则每个会话都占提示预算）；
  浏览器面板也不因此变成全局工具。
- **不把持久 shell 放进 preset**：工具名冲突需要禁用一次性行，且依赖未经验证的 isolate 机制。
- **不引入外部二进制、参考数据库或重网络依赖**：BLAST、BAM/索引、结构预测等需要外部资源的路径明确不做；
  PubMed 检索是唯一网络通路（可无 key 降级到 web 检索）。
- **暂不做浏览器面板写回**，等上游提供稳定的远程写入契约。

## 5. 维护约定

- 完成一项后：在 [history.md](history.md) 的版本里程碑补一行，更新 [CHANGELOG.md](../CHANGELOG.md)、
  README 的能力说明与相关测试/benchmark；路线图只保留未完成项。
- 升级 DSH 基线时：先走 [change-process.md](change-process.md) 第 6 节，再按 [workflow.md](workflow.md) 验证；
  不要只改版本号或只改 `dshReleases`。
- [capability-gap-survey.md](capability-gap-survey.md) 的编号 #1–#40 保持不变，便于历史和 issue 引用。
