# 路线图（Roadmap）

> 更新：2026-12-27 · 当前包版本 **1.1.0** · DSH 基线 **0.4.0-rc.1**

本文只回答“接下来做什么”。已经完成的版本、事故与教训见 [history.md](history.md) 和
[CHANGELOG.md](../CHANGELOG.md)；候选能力的评分依据、外部来源与不可行原因见
[capability-gap-survey.md](capability-gap-survey.md)。动手前先读 [rules.md](rules.md) 与
[change-process.md](change-process.md)。

---

## 1. 当前状态

- **版本与接口**：根包 `dsh-molbio-tools` 1.1.0（73 个 `molbio_*` 工具 + on-demand `molbio_toolbox` loader，零运行时依赖）；
  `dsh-molbio-panel` 独立版本线 0.1.22。`engines.dsh` 覆盖 0.4.0-rc.1 起的 0.4.x，CI pin 到 rc.1。
- **DSH 基线**：0.4.0-rc.1（桌面运行时 Electron 44.11.5 / Node 24.22.3）。
- **默认架构（2026-12-20 起）**：`molbio-lab` 使用 0-starter + 精确工具预取——`toolLoading: on-demand`、
  `initialToolboxes: []`、`guidanceMode: grouped`、`prefetchMode: 'tools'`。见
  [default-baseline-2026-12-20.md](default-baseline-2026-12-20.md)。
- **分发**：根包带工具与面板；面板专用包只带浏览器半，供共享 Web profile 使用。
  73 个工具只在 “Molecular Biology Lab” 专属模式里出现，由 bundle 的惰性宿主锚点发现客户端产物。
- **测试门禁**：`npm test` 覆盖插件（smoke）、渲染/光栅化、客户端、DSH 契约、preset 漂移、
  发布守卫、benchmark 离线期望值；CI 在 Ubuntu 与 Windows 上跑全套。
- **Computer Use 是宿主能力**：DSH 0.3.0-rc.1+ 在“插件 → 内置插件配置”里提供“自动电脑操作”（默认关闭、按 profile 保存）；开启后标准类（非 PTC）预设的 Agent 得到宿主的 `cua_run_code`。本包不注册 provider、不新增 `molbio_*` 工具，也不把 GUI 操作当确定性计算或文件写入路径。
- **benchmark**：75 题覆盖 73/73 个工具、14 道 core 题；真实模型评测按需运行，不进入 `npm test` 或 CI。
- **最近交付**：
  - 1.1.0：适配 DSH 0.4.0-rc.1 — 预设吸收 `progress-updates` 并移除 workflow/Ralph；右侧栏改用 `useProjection`/`useSession` 与 WorkspaceLocation 形状的 `workspaceFiles`，服务键迁到 `remote:workspaceFiles`；面板 0.1.22；25 个序列工具补 `*_path`，长序列 benchmark 题面迁到工作区文件并加 schema/题面守卫；真实模型复测 5/5；统一 vector/alignment/bench/sequence/primers 的序列文件解析；面板改为完整文件读取，并支持目录导航、当前目录过滤、刷新和文献库分页。
  - 1.0.0：首个稳定版 — 0-starter + 精确工具预取成为默认、DSH 0.3.0-rc.4 基线与兼容声明；修 fork/resume 可见性提示与预取、prefetch 词边界和 tarball 自检。
  - 0.32.0：结构重构 — thin index + `tools/` 领域模块、on-demand 按需工具箱（starter 14 + `molbio_toolbox`，`MCP_SERVERS` guidance）、benchmark `--jobs` + `benchmark/.workspace`、persona prefix。当时真实 A/B 后默认是 **B**（eager + grouped guidance）；C（on-demand）未过 gate，见 [ab-on-demand-2026-12-19.md](ab-on-demand-2026-12-19.md)。注册快照逐字节不变。
  - 0.31.1：2026-12-16 审计遗留技术债收尾（73 工具、75 题、面板 0.1.21）：统一重复 helper、`$BROWSER` argv、phylo 的 unaligned NJ、清理无引用导出。
  - 0.31.0：路线图 #15 — `molbio_qpcr_curve`：扩充原始荧光 Cq（阈值/二阶导数）、4PL 拟合、熔解峰识别和 96 孔板配液/布局；工具 72 → 73，benchmark 74 → 75。
  - 0.30.0：2026-12-15 全面审计的修复版（72 工具、74 题不变；面板 0.1.19）：Windows auto-view 命令注入、双向/环状酶切、环状 Sanger 对齐、TaqMan/引物数值、发布 preflight 与工作流、解析/绘图/资源上限等。详见 [CHANGELOG.md](../CHANGELOG.md)。
  - 0.29.0：18 个画图工具新增可选 `png_path`，经 `ctx.fs.writeBytes` + 会话 `sandboxPolicy` 写出工作区 PNG；
    显式写失败报错，`attach_image` 保持原有降级语义。
  - 0.28.3 / 0.28.4：DSH 0.3.0-rc.1 / 0.3.0-rc.2 适配（声明、preset 行、CI pin、store 证据）。
  - 0.28.0：蛋白注释、注释格式互操作、Sanger 组装与编辑结果归类（工具 65 → 72）。
  - 0.27.0：双链热力学 `molbio_duplex_thermo`；0.28.1/0.28.2：提示面守卫、审计修复与发布门禁。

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
| #22 | 卷曲螺旋 / 无序区预测 | S–M | 蛋白注释方向的自然后续 |
| #24 | RNA 二级结构（Nussinov） | M–L | O(n³) 动态规划，需限定输入长度；输出点括号与发夹列表 |
| #25 | siRNA / shRNA / 反义寡核苷酸设计 | S–M | 现有引物/探针设计之外的 RNAi 工作流 |
| #26 | 剪接位点与调控元件扫描 | M | Kozak、Shine-Dalgarno、polyA、TATA 等 |
| #28 / #29 | 覆盖度分析与聚类 / MDS | S–M / M | 距离矩阵聚类；零依赖 Jacobi eigensolver |
| 其余 | #32 / #33 / #35–#39 等 | S–M / M | 仍开放，见 survey 第 1 节；按实际需求决定 |

下一批的建议（未锁定）：偏“日常实验台”先看 #16/#17；偏“蛋白/RNA”先看 #22/#24。0.31.0 已交付 #15。
任何新工具或新参数都按 [rules.md](rules.md) 第 6 条加入测试、benchmark 题，并按需跑一次真实模型评测。

### 按需工具箱的缓存优化（暂缓，2026-12-19；下一轮再评估）

> **2026-12-27 状态：** 本轮按用户决定先做真实模型复测、统一解析入口和浏览器面板；**声明载荷与缓存预取优化留到下一轮，本轮不实施**。当前预算为全局 prompt 5986/6000、初始声明载荷 23470/30000、prefetch 最大载荷 29904/30000，任何新增 starter 或 schema 字段都必须先减载/重定预算。`expected_length` / `expected_sha256` 完整性校验已明确**不考虑**。

**旧状态（2026-12-20 前）**：0.32.0 当时默认是 **B**（eager + grouped guidance，73 工具全可见）；
on-demand 当时保留为 `toolLoading: on-demand` 可选，未过 gate。post-gating C 真实 A/B（full 75×3）：218/225（96.9%）、
平均 3.49 步；重评的 A 是 223/225、2.40 步。C cacheRead 占比 92.94% vs A 98.86%。

逐 step 看：step1 93.6% → step2 **82.6%** → step3 95.8% → step5 98.4%。前缀缓存没有坏；
缺的命中集中在 **load 那一步新加入的 schema + guidance**——step2 汇总未缓存 input 694,661 tokens
（225 个结果）。这些 token 第一次出现，不可能命中。另：C 的上下文更小，聚合命中率的分母更小，
所以不要单看 `cacheRead/(cacheRead+input)`。

**候选（下次按此顺序评估，尚未实施）**：

1. **用满 starter 的 30,000 字符预算（优先）**：当前初始可见声明 22,026，还剩约 8k。按本轮 load
   日志选高频工具扩展 starter；固定前缀跨题共享、热身后是 0.02 元/M 的 cacheRead（A 的 step1 命中
   98.4%），能同时减 load 次数与步数。需复核初始可见声明预算与 guidance 门控。
2. **把 load 粒度切小**：现在一次加载整组（protein 9 个工具约 3.8k 新 token）。可按子功能拆小
   bundle，或让 loader 接受子组/单工具名；未缓存 token 少，但模型选错组、目录膨胀和回归成本更高。
3. **工具级目录**：把 73 个工具名 + 一句话用途放进 always-visible 的 loader guidance，减少选错组/
   假 load。固定前缀可缓存；先量目录增量与能少掉的 load 哪个大。
4. **鼓励 batch**：catalog/loader 说明“一次把多个 id 一起传”（数组已支持）；省步骤与响应，
   不改变新增 token 总量。
5. **guidance 单调 / append-only**：部分可见时按 visibleNames 裁行裁名单，加载后同一行会变长
   （`in-history` 下未看到明显损失：92.94 vs 93.13，但仍是改写已有文本）。下次要么只追加缺失行，
   要么恢复“组不全可见就为空”；load 后不要重排或改写已有 system prompt。

**度量口径**：除成功率/步数 gate 外，记 **未缓存 input / 题**（post-gating C 5,356 vs A 1,644）、
总费用（0.02 / 1 / 4 元每 M：C ¥3.86 vs A ¥2.81）、每步命中率与 load 次数。
把 load 的新增 miss 全部消掉，C 也仅约 ¥2.86（输出更贵），所以还要同时压 steps/output。

**2026-12-20 进展**：首轮预取已接入 on-demand 的 opt-in `prefetchMode: 'rule'`（默认 off）；同日 full
75×3 实测 C2 **220/225、2.48 步、¥2.87**（loader 调用 181→10），仍低于 B 的 222/225、2.22 步、
¥2.46；且预取后首轮 53/75 题超过旧 30,000 字符预算。**按原 gate 当时尚不升默认（B 保持）**。
离线回放见 [prefetch-replay-2026-12-20.md](prefetch-replay-2026-12-20.md)，真实模型实验见
[ab-prefetch-2026-12-20.md](ab-prefetch-2026-12-20.md)。

**同日工具级 / 0-starter 回放与真实模型**：`scoreTools` / `predictTools`（73 工具，中英文 cues）已接入
opt-in `prefetchMode: 'tools'`；配 `initialToolboxes: []` 即 0-starter。离线 top-2 覆盖 73/73 个
expect_tools 集合，0-starter 首轮声明均值 **3,451**、最大 **7,466**、0/75 超 30,000。随后真实 full 75×3：
**ST（starter + tools）221/225、2.453 步、19 loader、¥2.9538；ZT（0-starter + tools）221/225、
2.324 步、36 loader、¥2.6796**。同日 B 为 222/225、2.222 步、¥2.4589，因此**当时仍未过成功率 gate，
B 保持默认**。见 [prefetch-tools-replay-2026-12-20.md](prefetch-tools-replay-2026-12-20.md) 与
[ab-tools-2026-12-20.md](ab-tools-2026-12-20.md)。

**默认基线迁移（2026-12-20 晚）**：用户接受 +9.0% 费用并把 −0.44pp 视为波动，决定把 `molbio-lab`
默认改为 0-starter + `prefetchMode: 'tools'`（`initialToolboxes: []`）。失败归因确认 8 个失败中无
预取漏召/工具选错；详见 [default-baseline-2026-12-20.md](default-baseline-2026-12-20.md) 与
[ab-tools-failure-analysis-2026-12-20.md](ab-tools-failure-analysis-2026-12-20.md)。这是产品取舍，
旧 gate 的成功率点估计仍为 FAIL，不回写为通过；旧 B、C2 保留为回滚。

**后续**：以 0-starter+tools 为默认基线继续；先按已定位的判分误伤（`present` 后 final、
`restraint-clarify` 正则、`crispr-cas13` 断言）统一口径，再做下一轮 full 75×3 对比。
[ab-on-demand-2026-12-19.md](ab-on-demand-2026-12-19.md) 的旧 gate 文本仅作历史记录。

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

- **不把 73 个工具全局注册**：工具只在专属模式里出现是设计选择（否则每个会话都占提示预算）；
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
