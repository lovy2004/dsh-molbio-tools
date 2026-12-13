# 路线图（Roadmap）

本文是**往哪走**。候选池与"为什么不做"的否定清单见
[capability-gap-survey.md](capability-gap-survey.md)（40 条排序候选 + 必做 top-5，
逐条标注是否需要外部二进制/参考库/网络与实现规模）。
已经做完的版本见 [history.md](history.md)。

排期不是承诺；每条候选后面的括号是**规模量级**（S = 一个模块内，M = 新模块 + 测试，
L = 需要新机制或外部资源）。

---

## 1. 当前状态（功能线 0.28，最新补丁 0.28.3）

- 72 个 `molbio_*` 工具，零依赖，随 preset 分发（见 [README](../README.md)）。
- **0.28.0 交付 survey #13 / #21 / #14 / #10 / #27 / #31**：蛋白注释（PTM/低复杂度/不稳定指数、von Heijne 信号肽与跨膜段、Kolaskar-Tongaonkar 抗原性）、注释导出（GFF3/BED/CSV）与序列编辑、Sanger 读段组装与编辑结果归类。工具 65 → 72，benchmark 66 → 73；面板产物未变（三个新模块只在宿主半）。
- **0.27.0 交付 survey #9 双链热力学**：新增 `molbio_duplex_thermo` —— ΔH/ΔS（原始与盐校正）/ΔG°37/Tm，外加 3' 端稳定性、发夹与同源/异源二聚体；`partner` 不是精确反向互补时**拒绝估算**（Allawi 错配参数集未实现）。工具 64 → 65。
- PubMed API key 在 **Papers** tab 顶部有常驻状态徽标（已配置/未配置/不可读），检索结果也标注凭据通道。
- 离线测试金字塔 + 组合漂移守卫全绿；`benchmark/` 提供**模型使用**维度的评估
  （见 [benchmark/README.md](../benchmark/README.md)）。
- 基线：DSH **0.3.0-rc.1**；DSH 桌面版内嵌 Node 24.22.3（Electron 44.11.5），`engines.node` 与 CI 矩阵都按这个下限。
- **CI 已在位**（`.github/workflows/test.yml`，0.18.2 起）：push / PR / 手动都跑全套；harness 装
  **钉死版本**，并用 `npm prefix -g` 显式导出 `DSH_HARNESS_ROOT`。0.18.4 起**同时跑
  `ubuntu-latest` 与 `windows-latest`**——3.6 已修，套件不再依赖宿主分隔符。
- **benchmark 交出的前两条缺陷已在 0.16.0 修完**（引物朝向、甲基化参考表），
  见 [history.md](history.md) 的 v0.16.0 段与 [CHANGELOG](../CHANGELOG.md)。
- **图表能力已完整交付**：0.17.0 落地折线/直方图/箱型图与 CSV/TSV 读取层，
  0.18.0 落地小提琴/火山/热力图与连续色带 —— `molbio_plot` 现共 **8 种图表**（见 2.10）。
- **2.4 与 2.2 已在 0.19.0 交付**：环形/扇形的旋转多行标签（含像素断言），以及
  `molbio_alignment_postprocess`（共识/修剪/同一性矩阵/覆盖度）。
- **2.3 / 2.5 / 2.7 / 2.8 与 survey #8 已在 0.20.0 交付**：批量分析 CSV、Cas12a/Cas13 家族几何
  （含反向链脱靶定位修复）、multiplex 退火温度/浓度建议、TaqMan MGB/订购 CSV、静默位点突变。
- **0.28.3 是 0.3.0-rc.1 纯适配版（工具行为零变化）**：基线 0.2.3-alpha.2 → 0.3.0-rc.1。
  0.28.2 在 rc.1 上被宿主以 `incompatible-version` 直接跳过（`engines.dsh` 的 `<0.3.0-0` 上界，
  两份 `dshReleases` 也没有该版本）：会话里确实看不到 molbio 工具与两个右栏 tab。上游 `standard`
  变两行（`tool-office` → `tool-document`、`tool-fs` 去掉 `applyPatch: false`，于是
  `apply_patch` 默认出现在工具清单），内置预设新增 `chat`（order 2）使 5 与 `cordis` 撞号，
  因此本包 preset 的 order 5 → 6；`contract` 的四处证据改读宿主搬家后的新位置（`SlotCore` /
  `standardHookPropName` 进客户端包、工具投影进 `dsh-tools` 的共享 chunk、`dsh-fs` 新增
  `writeBytes`）。`png_path` 因此重新可行，但那是新能力（要配 benchmark），**本版不做**。
- **0.21.0 是纯适配版**：基线 0.2.0-rc.2 → 0.2.1-rc.2。preset 行清单按上游**逐行重抄**
  （+`time-context` / `tool-schedule` / `tool-plugin-market`；−两个可选 subagent provider 与
  `tool-ralph`；去掉 persona `suffix` 与两处 `backgroundMode`），`contract` 两条断言从上游
  minified 字面量改挂到**行为**，两条 suspended 的 benchmark 记录用真实模型重录。
  工具数与插件行为零变化。
- **0.21.1 是上架前置版（工具行为零变化）**：两层 patch 合并成单个 `cordis.patch.yml`
  （DSH STORE 的提交预检只接受字符串）、两个 manifest 声明 `engines.dsh` 与逐版本
  `dshReleases`、根 tarball 去掉 `packages/`（一个包只带一个插件清单）。剩下的两条预检规则
  不是改包能解决的，证据与请求见 [store-preset-exemption.md](store-preset-exemption.md)。
  下一版若要动工具，按本文件第 2 节挑候选；若只等商城结论，则不必发版。
- **0.22.0 是 rc.3 适配 + 文献检索升级**：DSH 基线 0.2.1-rc.2 → 0.2.1-rc.3（上游
  `standard` 行清单**逐字节未变**，`preset-health` / `drift-probe` / `contract` 在 rc.3 上
  全绿，因此这一半只改声明与证据）；`molbio_pubmed_search` / `molbio_pubmed_abstract` 增加
  NCBI API key 通路，走官方 E-utilities（esearch + esummary），无 key 时保持原有 web 检索。
- **0.22.1 是 key 存放方式的安全加固 + 图形入口**：`molbio_pubmed_search` / `molbio_pubmed_abstract`
  的 key 解析顺序变为 **`api_key` 参数 → DSH 凭据库 → 环境变量**（环境变量会被 agent 自己的 shell
  子进程继承，凭据库不会）；同时插件详情页出现 **PubMed API key** 表单，用户不必改 YAML。
  没有凭据库的组合行为与 0.22.0 相同。
- **0.25.0 交付 2.9c 真实 3D 结构预览（工具数不变）**：Molbio 面板新增 PDB/mmCIF/SDF-MOL
  V2000 的 **ball-and-stick / space-filling** 软件光栅化（透视、z-buffer、Phong 光照、
  深度雾化、CPK 配色），支持拖拽旋转、滚轮缩放与表示切换；12,000 重原子封顶，
  明确拒绝 V3000，并标注"preview, not for measurements"。根包 `0.24.1 → 0.25.0`、
  面板包 `0.1.10 → 0.1.11`。同版修掉客户端 bundler 丢掉 re-export imported name 的缺陷。
- **0.25.1 完成 0.2.2-rc.2 适配（工具行为零变化）**：上游 `standard` 改了 3 处——新增
  `tool-office` 行、`skill-filesystem` 的 `customSkillDirs`、`tool-subagent-control` 的
  `interrupt: false`——preset 逐字吸收（29 → 30 行）。`preset-health` 学会校验未求值的
  `!!js` 配置；`contract` 的字符串断言改为匹配调用，桌面版压缩产物不再假红。两份
  `dshReleases` 增加 `0.2.2-rc.2: compatible`，CI 随基线钉到该版本；面板包 `0.1.11 → 0.1.12`
  （只改声明，产物未变）。
- **0.24.1 是输入边界与数据安全加固版（工具数不变）**：修掉 BibTeX 导出覆盖文献库、
  相对路径按 provider cwd 解析、四个默认写 SVG 的工具被误标并发安全、批量 glob /
  `max_files` / 坏路径、文献与协议库坏条目，以及 20 万行表格 / 13 万条 reads 触发的
  `Math.min(...)` RangeError。面板包 `0.1.9 → 0.1.10`（客户端产物重建）。
- **0.24.0 是数据卫生版**：新增 survey #11 载体/接头污染筛查与 #12 FASTQ 修剪/过滤；
  同时修掉 FASTQ QC 接头表里 Small RNA 5' 的 RNA→DNA 归一化静默错（旧表在 DNA reads 上
  只能命中反向互补）。工具 62 → 64，benchmark 63 → 65；客户端产物仅因
  `seqio.mjs` 新增 `toFastq` 重建，面板行为未变（面板包 0.1.8 → 0.1.9）。
- **0.23.0 是工具行为版**：修掉 2.0 的遗留（跨内含子引物现在报告的真实反向分子、F 在 R 上游），
  落地 2.9a（sequence logo / gRNA 的调用卡），并从候选池新增两个轻量工具：
  `molbio_protein_charge`（survey #34，电荷-pH 滴定 + 可切换 pK 表）与
  `molbio_dotplot`（survey #23，k-mer 直接/反向重复）。工具 60 → 62，benchmark 61 → 63 题。
- **0.23.0 同版完成 0.2.2-rc.1 适配（工具行为零变化）**：基线 rc.5 → 0.2.2-rc.1。上游把
  `list_agents` 并入 `dsh-tool-subagent-control` 并删除 `./list-agents` 子路径，preset 删掉该行
  （30 → 29）、`tool-subagent` 改用 `modelSelection`/`modelDiscovery`、`tool-fs` 补
  `applyPatch: false`；`preset-health` 增加真实 specifier 解析、`contract` 三处断言改回契约。
  两份 `dshReleases` 增加 `0.2.2-rc.1: compatible`，CI 随基线钉到该版本。
- **0.22.2 是 rc.5 纯适配版（工具行为零变化）**：基线 rc.3 → rc.5。上游 `standard` 行清单
  **逐字节未变**；真正的变化在**打包形态**——桌面版 `app.asar` 裁掉 `lib/types`，于是
  `contract` 的声明守卫改为"npm 包读 `.d.ts`，桌面版读 `typert.host.js` / runtime 内嵌副本"，
  并加了"突变必须失败"的自检（17 条）。两份 `dshReleases` 增加 rc.5 `compatible`、rc.4
  `unknown`；`engines.node` 与 CI 降到 DSH 桌面实际内嵌的 **24**。面板包 `0.1.6 → 0.1.7`
  （只改声明，产物未变）。

---

## 2. 最近的候选（按"沉默的错"优先）

本仓库的历史偏好很明确：**优先修"已经在产品里、但不报错的错"**，而不是再加一个功能。
理由见 v20 计划的开头——工具集的价值取决于输出能不能被信任。

### 2.0 ✅ 已修（0.16.0）`molbio_design_primers` 的引物朝向

`forward`/`reverse` 曾**标反**（F 在下游、R 在上游），按原样送进 `molbio_pcr_simulate`
得到 **0 个产物**。修法与"为什么只有串联测试看得见"见 [CHANGELOG 0.16.0](../CHANGELOG.md)。

### 2.0b ✅ 已修（0.23.0）跨内含子引物的朝向

`molbio_design_intron_primers` 曾把两条引物都报成剪接后转录本的 sense 子串：报告的 `reverse`
不是要订购的分子（真正的反向引物是它的反向互补），而且 `forward` 在 `reverse` 下游。
0.23.0 起反向候选在**剪接转录本的反向互补**上扫描，因此 3' 端约束（GC clamp、末端稳定性、
末端 GC、self-end、发夹）落在**真正会订购的那条分子**上；命中再经 `anchor` 映回 sense 坐标。
报告的 `reverse.sequence` 是可直接下单的 5'→3' 分子，F 在 R 上游，剪接扩增子从 F 的 5' 端到
R 的 5' 端。`exon` 只出现在正向引物上，`exons`/`junction_*` 只出现在反向引物上；错配的
`template_base` 对反向引物是转录本碱基的**互补**。这次同时改了渲染、错配报告、
`test/smoke.mjs` 的断言与 benchmark `intron-qpcr` 的措辞；物理扩增子
（320-406 spliced / 387 bp genomic）保持不变。

### 2.1 ✅ 已修（0.16.0）`molbio_methylation_check` 的表与 NEB 不一致

根因是"位点里含 GATC/CCWGG ⇒ 该酶敏感"这条构造规则（15/29 条与来源不符），
修法与逐酶证据见 [CHANGELOG 0.16.0](../CHANGELOG.md)；`build/rebase-audit.mjs` 可重新推导。

### 2.2 ✅ 已做（0.19.0）比对后处理套件

新增 `molbio_alignment_postprocess` + `align-post.mjs`：IUPAC 共识（三种口径）、缺口比例
修剪（报**修剪前**的原始列号）、同一性矩阵、逐列覆盖度。survey 第 6 名。

**为什么是新工具而不是扩 `conservationAnalysis`**（这是本条最该记住的一点）：其中两件事
需要 `msa.mjs` 刻意没有的语义，改它就会悄悄挪动已发布版本报出的数字。

- **同一性分母**：本工具排除双缺口列，`pairwiseIdentities` 除以**全部列**。同一 fixture 上
  均值分别是 **37.17%** 与 **32%**，`test/smoke.mjs` 把两个数并排钉住——两套口径都是自洽的，
  但**不可互换**，所以谁也不能悄悄合并。
- **共识有三种可辩护的定义**，必须由调用方选：`plurality` / `union` / `strict`。
  `conservationAnalysis` 只是选了其中一种并写明。

### 2.3 ✅ 已做（0.20.0）批量分析 + 表格导出（M）

新增 `molbio_batch_analyze` + `batch.mjs`：目录/显式 paths、递归、FASTA/FASTQ/GenBank/SnapGene，
CSV/TSV，坏文件成 error 行而不中断。

survey 第 7 条：对工作区里所有匹配文件跑同一项分析并出 CSV。
牵连点是"写文件"路径已经齐备（`ctx.fs` + sandboxPolicy），主要是参数设计。

### 2.4 ✅ 已修（0.19.0）环形/扇形布局的旋转多行文本

v20 给**矩形**布局折了行，环形/扇形却仍按**整行**旋转绘制，位置靠
`labelLength * size * 0.62` 猜出的余量决定——名字比它长就直接落到画布外，不报错、不提示。

修法：`font-metrics.rotatedDepth` 给出 `W·|cos θ| + H·|sin θ|`，`textSpanLines` 支持
`rotate`（transform 加在父 `<text>` 上，因为 `<tspan>` 的 transform 会被光栅化器如实上报为
unsupported），径向分支用**四角是否都在绘图矩形内**做精确判定并逐级缩字，半径由实测的标签
深度反推。像素断言见 `test/svgpng.mjs`，且已用突变（把 anchor 全强制成 `start`）证明会失败。

**实现中踩到、值得下次直接避开的四个坑**（细节见 [CHANGELOG 0.19.0](../CHANGELOG.md)）：
①"沿射线剩余多少"是**旋转后局部坐标**上的量，不是页面上的像素距离，混算会在接近竖直的
方向得到 1.4 px 而非 149 px；②`axisDistanceToEdge` 的分子按方向选边界时极易写反；
③**折行宽度不能随角度变**——三种角度相关规则实测全部产生窄列或长行柱；
④旋转文字的墨迹比几何宽度宽约 1 px（光栅化器用圆角描边画字形），预算要额外留出。

### 2.5 ✅ 已做（0.20.0）Cas12a/Cas13 等 PAM 家族（M）

`CAS_FAMILIES` 表给出 PAM/PFS 侧、crRNA 长度与种子；Cas12a 用 5' TTTV/23 nt/5' 种子，
Cas13 用 RNA/PFS（不是 PAM）。同时修掉反向链脱靶定位的 19 nt 偏移。

`pam` 参数已能传 `NNRT`，缺**家族特定的评分曲线与几何校验**（PAM 位置、种子区定义、
crRNA 长度差异）。需要参考表，不需要外部二进制。

### 2.6 gRNA 基因组级脱靶（L）

当前把传入序列当参考。基因组规模需要先建一次索引再复用（索引的生命周期、内存上限、
跨调用缓存都是新机制），且**不能**引入外部二进制（本包的零依赖约束）。

### 2.7 ✅ 已做（0.20.0）多重 PCR 的温度梯度/浓度配平建议（S/M）

`checkMultiplex` 输出 `annealing`（最低引物 Tm − offset，含范围/离散警告）与
`primer_concentrations`（按扩增子大小比例的起始计划）。

`molbio_multiplex_check` 已报告互扰；缺的是"给一组引物建议退火温度与各引物浓度"这类
可执行结论。纯计算。

### 2.8 ✅ 已做（0.20.0）TaqMan 的 MGB / 双标记探针与订购 CSV（S/M）

`probe_chemistry: 'mgb'`（未修饰 NN Tm 明确标注、不施加误导性的 Tm 差值罚分）+ 订购 CSV
（引物/探针、5'/3' 修饰、规模、纯化）。

v16 的 CRISPR 已有订购 CSV 先例，可直接复用格式。

### 2.9 浏览器面板的候选（客户端半，不动 preset 目录）

- ✅ **已做（0.23.0）**：`molbio_sequence_logo` 与 `molbio_grna_design` 有调用卡
  （`molbio-figure` 投影 + `FIGURE_TOOL_KEYS`；logo 画图，gRNA 画图谱并列出前 5 条 guide）。
  `test/map-card.mjs` 现在同时跑两种卡片，`contract` 从产物里的两张 key 表反推投影数。
- 文献库**写回**当前被宿主能力挡住：rc.5 的 `workspaceFiles` Remote 只暴露
  `list / read / readBytes / stat`，没有写入方法（与 3.1 的 `png_path` 同一类阻塞）。
  上游加上写入 seam 之后再定并发契约；在那之前面板保持只读；
- ✅ **已做（0.25.0）**：结构文件的浏览器内预览（`.pdb/.ent/.cif/.mmcif/.sdf/.mol`）
  接在现有 Molbio tab 里，做**真实 3D 原子模型**（ball-and-stick / space-filling，
  透视 + z-buffer + Phong 光照）；拖拽旋转、滚轮缩放。没有走 `ctx.documentPreviews`，
  也没有做卡通 ribbon、分子表面或静电势。边界与测试见 [history.md](history.md) 的 v0.25.0 段。

### 2.10 ✅ 图表八种全部落地（0.17.0 第一批 3 种，0.18.0 第二批 3 种 + 色带）

`molbio_plot` 现有 8 种 `kind`：柱状/散点（内联数组）+ 折线/直方图/箱型/小提琴/火山/热力图
（读工作区 CSV/TSV）。第二批的实现要点与踩过的坑：

- **小提琴图**：高斯核密度（Silverman 带宽，取 `min(σ, IQR/1.34)` 以抗离群点）。**坑**：
  网格必须跨**数据范围**；第一版把网格写成 0..1，样本在 22 附近、带宽 0.28，每一项都在 80 个
  带宽之外，`exp` 下溢成 0，整条曲线全零。
- **火山图**：只做 `-log10(p)` 展示变换与阈值标注，**不做任何统计检验**。测试用"效应大但 p 无用"
  与"p 好但无效应"两个基因钉住这一点——只看其一都会把它们当成命中。
- **热力图**：一格一个 `<rect>` + **连续色带**（`svgio.mjs` 新增 `colorRamp`/`COLOR_RAMPS`）；
  光栅化器不支持 `<g>`/`<linearGradient>`，所以渐变只能这样画。宽表与长表两种版式都支持。
  **两个坑**：色标坐标先算好（第一版用整幅绘图区再外挂色标，标签被推出画布）；
  色带与格子必须同向（第一版格子对、色带反，读图会得出相反结论）。
- 缺口色用中性灰而不是色带中点，"没测"不能读成"中等值"。
- 硬约束（三种共用）：光栅化器**只支持** `rect/line/circle/polygon/polyline/path/text`，
  `<g>` 与 `<linearGradient>` 会进 `unsupported`（`test/svgpng.mjs` 断言真实产物里必须为空）。
  每张图各配一条 benchmark 任务，并进了 `test/charts.mjs` 的 `sampleDocuments()`，
  让"没有 unsupported / 没有缺字"那条断言覆盖到它们。

### 2.11 ✅ 已做（0.27.0）双链热力学（survey #9）

新增 `molbio_duplex_thermo` + `thermo.mjs`：ΔH/ΔS/ΔG°37/Tm 与引物工具同一套 NN/盐模型，
结构侧复用了已有的发夹与二聚体枚举。**两条边界是刻意的**：错配 partner 与 IUPAC 简并码
都抛错而不是估算——错配双链要用 Allawi/SantaLucia 的参数集，拿 Watson–Crick 参数算出的数
会"看起来合理但差几 kcal/mol"。DMSO/甲酰胺同样没有建模，文档里写明。工具 64 → 65，
benchmark 65 → 66 题（65/65 覆盖）。

### 2.12 ✅ 已做（0.28.0）蛋白注释 / 格式互操作 / 测序判读

一次交付 survey 的六条候选：

- **#13 蛋白特征**（`molbio_protein_features`）：PTM 线性基序、SEG 风格熵窗口低复杂度、芳香性、
  Guruprasad 不稳定指数。大表（DIWV 20×20）转录自 Biopython 1.88，用手算值钉住。
- **#21 信号肽与跨膜段**（`molbio_signal_peptide`）：von Heijne 1986 的 −13..+2 权重（EMBOSS
  sigcleave 的真核/革兰阴性两套），只扫 N 端前 50 个残基；跨膜段复用 hydropathy 的窗口/阈值，
  所以两个工具不会给出两套数。**第一版全序列扫描把 GFP 片段误判成信号肽**——N 端范围本身是参数。
- **#14 抗原性**（`molbio_antigenicity`）：Kolaskar–Tongaonkar 7-mer A(p) 倾向；Parker/Emini/
  Vihinen 只作区间均值并列，不合成单一分数。
- **#10 注释导出与序列编辑**（`molbio_feature_export` / `molbio_sequence_edit`）：GFF3 1-based
  闭区间与 BED 0-based 半开逐格式转换并写明；CDS phase 不建模，写 `.`；编辑不重映射特征。
- **#27 Sanger 组装**（`molbio_sanger_assemble`）：贪心 OLC、双朝向、Phred 末端修剪、质量加权共识、
  覆盖度/冲突/未放置读、可选精确环化。
- **#31 编辑结果归类**（`molbio_editing_outcome`）：精确变异签名聚类，频率是已比对 reads 的比例，
  不是 TIDE；移码用净长度变化判定（被比对拆开的 3 bp 缺失仍判 in-frame）；短局部匹配不算比对。

**这一版留下的两条新规则**：①发表表格的转录必须给出处，并用可手算的已知值钉住；
②任何“是否算比对成功”的判据，除 identity 之外还要有**跨度**下界（这里是读长一半、最少 20 bp）。

---

## 3. 技术债（明确的"欠着"）

### 3.1 `png_path`：等上游给 fs 缝加上二进制写入

v18 想做"工具写一个工作区 PNG 文件"而**不能**：`dsh-fs` 明文写着
*Text-only mutations by contract*，`dsh-fs-local` 的 `writeText → writeFileAtomic` 把字符串
按 UTF-8 落盘（用 latin-1 夹带字节会被替换而损坏），读取还会以 `subarray(0, 8192).includes(0)`
拒收 NUL。绕开它有两条路（直接 `node:fs`、起子进程写盘），两者都逃出"所有写入经 `ctx.fs`"
这条纪律（见 [rules.md](rules.md) 第 5 条）。

**触发条件已经埋在测试里**：`test/contract.mjs` 有一条断言盯着"工作区仍不能存二进制文件"。
哪天它失败，就是上游加了二进制写入——那时才该回头补 `png_path`（工作区 PNG 文件）。
在那之前 `attach_image` 是唯一通路。

### 3.2 benchmark 的覆盖面

- 73 条任务覆盖 **72/72 个工具**（0.15.0 起由 `test/benchmark-coverage.mjs` 机器断言；
  core 档 14 题）。**但多数工具只出现在一条任务里，覆盖是浅的**——见
  [benchmark/README.md](../benchmark/README.md) 的"What this benchmark does NOT measure"。
- 没有断言 **`attach_image` 交付的图片内容**（只当参数用），也不加载客户端产物。
- 单模型、单次运行：**不是排行榜**，报告里已写明。要拿它做版本间比较，需要固定随机性
  （温度/种子）与多次重复——当前没有做，也不假装做过。
  **图表的可用性尤其受这条限制**：图表类任务各只跑一次，分数只能当样本。

### 3.3 preset 组合的手工维护

`preset/molbio-lab/agent.cordis.yml` 是上游 `standard` 的手工副本，靠
`test/preset-health.mjs` 的逐行结构比对看守（见 [workflow.md](workflow.md) 第 3 节）。
上游若提供"引用 + 覆盖"机制，这项维护可以消失；当前没有。

### 3.4 绘图助手有两份（已知，刻意）

`plot.mjs`（柱状/散点/凝胶）早于 `svgio.mjs`，自带一份 `escapeXml` / `niceStep` /
`validateNumbers`；`svgio.mjs` 里也有同名同义的实现。0.17.0 的新图表**一律基于
`svgio.mjs`**（`charts.mjs`），旧两种**原样未动**——这样新代码不添新债，而既有柱状/散点的
输出保持逐字节不变（`test/svgpng.mjs` 与 benchmark 的期望值都盯着它）。

统一两份助手是**真正的清理**，但要同时改动已通过像素断言的旧输出，属于"改了必须重跑
benchmark"的那一类；等下一次不得不动 `plot.mjs` 时一并做，不要为整洁而单独开一次风险。

0.18.0 的字体改动又加了**一条同类的重复**：`FIGURE_FONT` 在 `svgio.mjs` 里是导出常量，
而 `plot.mjs` 本地复制了一份（它不 import svgio）。两处注释都写明"改一处要改两处"。
这同样等上面那次统一一起消掉——那时 `plot.mjs` 会直接 import `FIGURE_FONT`。

**0.18.3 的对照（为什么 IUPAC 表收敛了、这两个没有）**：IUPAC 字母表原本有**七份**编码
（数组/字符串/Set/位掩码/索引映射），属于同类的重复，但它有一个这里没有的东西——**等价性证明**：
逐符号核对六份副本取值完全一致，于是"收敛"只靠"输出零变化 + 全套测试与 `bench --offline` 全绿"
就能验证，不必改任何像素断言。绘图助手没有这种证明（旧输出被 `test/svgpng.mjs` 与 benchmark
期望值钉着），所以仍等上面那句话说的时机。

### 3.5 ✅ 已修（0.18.0）`svgpng.mjs` 的"浏览器半"守卫曾靠子串嗅探

`test/svgpng.mjs` 原用 `bundle.includes('svgpng')` / `includes('node:zlib')` 断言客户端产物里
没有光栅化器。**断言是对的**（光栅化器 import `node:zlib`，进浏览器会炸），但实现是**对产物
文本做子串搜索**，因此**任何注释里出现这两个字面量都会误报**——0.18.0 就真的踩了一次：
`font-metrics.mjs` / `svgio.mjs` 都在浏览器半，它们的文档注释提到光栅化器，于是守卫失败，
而光栅化器根本不在依赖图里。当时的应急处理是**改注释措辞**。

**0.18.0 已改成结构性断言**（`build/client-bundle-core.mjs` 导出 `moduleIdsFromArtifact`）：
从产物自己的加载表 `__molbio_modules["id"] = () => {` 把**注册的模块 id 读回来**，
于是问题变成"光栅化器**在不在**这个集合里"，而不是"文本里有没有这个字符串"。
实现上还**显式跳过注释**（行注释与块注释都跟踪），因为打包器原样嵌入每个模块的源码，
注释里的假注册是真会出现的输入——不跳过就等于把刚删掉的误报又请回来。

守卫现在四件事一起断言：产物没有注册光栅化器、**但确实注册了**与它共用绘图路径的
`svgio.mjs` 与 `font-metrics.mjs`；产物注册的每个 id 都是打包器声明过的；模块图里也够不到
光栅化器；以及**机制本身仍然会拒**（临时写一个 import `node:zlib` 的模块，断言打包器报
`must stay Node-free`）——最后这条是关键，否则哪天守卫被改钝了，前几条观察的是**当前**图，
照样全绿。

> 这条守卫能证明自己会失败：把 `svgpng.mjs` 的名字加回 `font-metrics.mjs` 的注释并重建，
> 产物里确实出现了该字符串，而**新守卫照样通过**（旧守卫在这一步会失败）。
> 同一次改动里，`renderBundle` 也加了**构建期自检**：产物注册的模块必须等于本次模块图走到的
> 集合，不等就直接拒绝出包。

> 顺带说明：既然守卫不再看文本，`svgio.mjs` / `font-metrics.mjs` 注释里**可以**正常写
> `svgpng.mjs` 了，"措辞规则"已从 README 移除。

---

### 3.6 ✅ 已修（0.18.4）套件的宿主路径曾是写死的（CI 因此只能跑 Windows）

`test/smoke.mjs` 有 **184** 处、`test/map-card.mjs` 有 3 处直接写 `C:/tmp/...`（其中 3 处写成
`'C:\\tmp\\...'` 作为期望值）。夹具的会话 cwd 是 `C:/tmp`，而工具用 `node:path` 拼路径，所以在
Linux runner 上这些断言会因**分隔符**而失败——那是在报告宿主的路径语义，不是在报告本仓库的
缺陷。`test/client-mount.mjs` 还有一处同类问题（写死 `%APPDATA%\npm`），**0.18.2 已修**，那也
正是 workflow 第一次运行全红的原因。

**改法（已在 0.18.4 落地，此处保留施工记录）**：在每个受影响的测试文件顶部加三个助手，把"输入路径"和"期望值"都从
同一个根推导出来：

```js
const CWD = process.platform === 'win32' ? 'C:/tmp' : '/tmp';
const at = (name) => `${CWD}/${name}`;      // 作为工具参数
const shown = (name) => join(CWD, name);    // 工具 `join` 之后返回的形态
```

然后把 `'C:/tmp/X'` 换成 `at('X')`、`'C:\\tmp\\X'` 换成 `shown('X')`（模板字面量同理，`at()`
接受插值）。

**当时为什么不盲目改**：本机只能证明"Windows 上无回归"，证明不了"Linux 上正确"，而 187 处改动的
风险恰恰落在后面那一半。所以先让 CI 绿（0.18.2 修好 harness 解析），再改这 187 处，并且用一次
**可执行的验证**代替"应该没问题"：把根临时强制成 `/tmp` 跑一遍，两个套件仍然全绿——断言从此与
分隔符无关。CI 也随之同时跑 `ubuntu-latest` 与 `windows-latest`：`DSH_HARNESS_ROOT` 的推导改由
Node 做路径运算（Windows 是 `<prefix>/node_modules`，POSIX 是 `<prefix>/lib/node_modules`），
同一个步骤在两个平台都成立。

## 4. 明确不做（避免重复勘察）

- **computer use / browser use 的 agent 侧能力**：无截图/鼠标/键盘工具，无 OS 辅助功能树，
  无 OCR；生态里的实验包需要视觉路由 + 附件 + 凭证 + 用户批准，且换不来计算能力，
  只换来操控网页/桌面（如网页版 Primer-BLAST、IDT 下单界面），却让"浏览器控制"与
  "实验记录"同处一个会话。不进 Molecular Biology Lab 预设。
- **agent 驱动浏览器终端**：无 `dsh-tool-terminal`，且面板明确不把输出转给模型。
  `ctx.computerUse`/`ctx.browserUse` 这类 seam 只允许**一个** provider 注册，
  第三方插件即便在未来版本也不能自带一个并行实现去抢。
- **把 72 个工具做成全局可见**：bundle 安装 ≠ 工具全局可见是**设计如此**（工具多了会占
  提示预算）。真要全局可见需要自己加一层宿主行，而那会让专属模式里的同一行变成死行。
- **持久 shell 进 preset**：收益有限、风险明确（工具名冲突要 disable 一次性那行，
  且需要未经验证的 `isolate: { terminals: true }` 分组），详见
  [history.md](history.md) 的"v18 候选 3"。
