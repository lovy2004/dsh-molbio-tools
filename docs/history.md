# 版本历史与教训（History）

本文是**已经发生的事**：每个版本交付了什么、当时踩了什么坑、留下了哪条规则。
可执行的版本记录在 [CHANGELOG.md](../CHANGELOG.md)；未来的方向见 [roadmap.md](roadmap.md)；
由这些事故换来的硬规则汇总在 [rules.md](rules.md)。

> **版本目录已删除（0.13.0）。** `preset/molbio-lab/plugins/dsh-molbio-tools-vN/` 整体不复存在。
> 那套机制是为规避**相对文件 URL** 的 ESM 模块缓存：preset 行写相对路径，于是每次发版都要把
> 全部 `.mjs` 复制进一个**新目录**（删除前累计 195 个文件 / 5.2 MB）。preset 行改用**包名**后，
> 缓存问题与拷贝都不存在了，`preset-health.mjs` 的**镜像检查**也一并删除。
> 下文提到 `vN` 目录的地方是**当时的记录**，不再是纪律。

---

## 版本一览

| 包版本 | preset 版本 | 内容 | 工具数 |
| --- | --- | --- | --- |
| 0.28.3 | — | **DSH 0.3.0-rc.1 适配**：上一版在 rc.1 上被宿主以 `incompatible-version` 直接跳过（`engines.dsh` 上界 + `dshReleases` 缺该版本）；上游 `standard` 两行变更（`tool-office` → `tool-document`、`tool-fs` 去掉 `applyPatch: false`），内置预设新增 `chat` 使 order 5 撞号 → 本包 order 改 6；`contract` 四处证据跟宿主搬家（`SlotCore`/`standardHookPropName` 进客户端包、工具投影进共享 chunk、`dsh-fs` 新增 `writeBytes` 使 `png_path` 重新可行）；工具数不变 | 72 |
| 0.28.2 | — | **审计修复 + 参数校验收紧 + 发布流程门禁**：GenBank 折行 location、PCR 环状/全长产物、FASTA 注释行、TaqMan 含 `N` 探针等 10 类修复；未声明参数改为报错；auto-view 与论文链接安全收紧；新增 `build/check.mjs` 预检与变更 SOP；面板包 0.1.18 | 72 |
| 0.28.1 | — | **提示面受测化 + 文件输入收敛 + 判分口径修正**：新增 `test/prompt.mjs`（预算/行宽/无版本标记/覆盖/去重五项不变量 + 五个突变实验）；四个工具补齐文件输入输出边界；三处 benchmark 判分改为按内容而非措辞；工具数与 preset 零变化 | 72 |
| 0.28.0 | — | **蛋白注释 + 格式互操作 + 测序判读**：新增 `molbio_protein_features` / `molbio_signal_peptide` / `molbio_antigenicity`（#13/#21/#14）、`molbio_feature_export` / `molbio_sequence_edit`（#10）、`molbio_sanger_assemble` / `molbio_editing_outcome`（#27/#31）；GFF3 与 BED 两套坐标各自显式转换，编辑结果频率明确不是 TIDE | 65 → 72 |
| 0.27.1 | — | **DSH 0.2.3-alpha.2 适配**：上游 `standard` 两处变更（新增 `tool-cordis`、`tool-plugin-manager` 改条件禁用）；面板改读 `workingDirectory` projection（`selectSessionDirectory`，旧版回退 `cwd`）；守卫改用 Include 的 `parseEntryYaml`；工具数不变 | 65 |
| 0.27.0 | — | **双链热力学（survey #9）**：新增 `molbio_duplex_thermo`（ΔH/ΔS/ΔG°37/Tm + 3' 端稳定性、发夹、二聚体；错配双链拒绝估算）；NN 计算提成可复用函数；工具 64 → 65，benchmark 66 题（65/65 覆盖） | 65 |
| 0.26.0 | — | **PubMed key 常驻标志**：Papers tab 顶部 key 状态徽标（绿/灰/红点，跟随凭据事件刷新）、检索结果标注凭据通道、详情页状态改徽标；工具数不变 | 64 |
| 0.25.3 | — | **DSH 0.2.2-rc.5 适配**：上游 `standard` 与 rc.3 / rc.2 逐字节一致，preset 零改动；两份清单补上 rc.5 `compatible`、rc.4 `unknown`；工具数不变 | 64 |
| 0.25.2 | — | **DSH 0.2.2-rc.3 适配**：上游 `standard` 与 rc.2 逐字节一致，preset 零改动；新增"已安装 harness 必须在两份清单里声明为 compatible"的守卫；工具数不变 | 64 |
| 0.25.1 | — | **DSH 0.2.2-rc.2 适配**：preset 逐字吸收上游 3 处变更（`tool-office` 行、`skill-filesystem` 的 `customSkillDirs`、`tool-subagent-control` 的 `interrupt: false`，29 → 30 行）；`preset-health` 支持未求值的 `!!js`；`contract` 兼容桌面版压缩产物；工具数不变 | 64 |
| 0.25.0 | — | **浏览器内真实 3D 结构预览**：Molbio 面板读 PDB/mmCIF/SDF-MOL V2000，软件光栅化 ball-and-stick / space-filling，拖拽旋转、滚轮缩放；工具数不变 | 64 |
| 0.24.1 | — | **输入边界与数据安全加固**：BibTeX 不再覆盖文献库、相对读取按会话工作区、批量/glob/并发声明修复、20 万行输入不再 `RangeError`；工具数不变 | 64 |
| 0.24.0 | — | **数据卫生版**：新增 `molbio_contamination_screen`（内置载体/接头短签名，双链、0–2 错配）与 `molbio_fastq_trim`（质量/接头/引物/poly/N/长度，写 FASTQ/FASTA）；修 FASTQ QC 接头表 Small RNA 5' 的 RNA→DNA 静默错 | 62 → 64 |
| 0.23.0 | — | **2.0 遗留修复 + 2.9a 调用卡 + 两个候选池工具**：跨内含子引物报告真实反向分子（F 在 R 上游）、logo/gRNA 调用卡、`molbio_protein_charge`、`molbio_dotplot`；同版完成 **DSH 0.2.2-rc.1 适配**（删掉上游已移除的 `list-agents` 子路径行、subagent 模型选择改用新键、守卫补上 specifier 解析） | 60 → 62 |
| 0.22.2 | — | **DSH 0.2.1-rc.5 适配**：基线 rc.3 → rc.5（上游 standard 逐字节未变）；contract 声明守卫兼容桌面版裁掉 `lib/types` 的打包形态（+突变自检）；engines.node 与 CI 降到 24 | 60 |
| 0.22.1 | — | **PubMed key 改走 DSH 凭据库**：解析顺序 `api_key` → 凭据库 → 环境变量；无凭据库时行为同 0.22.0 | 60 |
| 0.22.0 | — | **DSH 0.2.1-rc.3 适配 + PubMed 官方 API**：`molbio_pubmed_search`/`_abstract` 支持 NCBI API key（E-utilities），无 key 行为不变 | 60 |
| 0.21.1 | — | **DSH STORE 提交前置**：单文件 bundle patch、逐版本兼容声明；根 tarball 只带一个插件清单（工具行为零变化） | 60 |
| 0.21.0 | — | **DSH 0.2.1-rc.2 适配**：preset 行清单逐行重抄；contract 两条断言重锚到行为；两条 suspended 记录用真实模型重录 | 60 |
| 0.20.1 | — | 插件专属图标（透明底双螺旋 SVG），运行时零改动 | 60 |
| 0.20.0 | — | **Cas 家族几何**（SpCas9/SaCas9/Cas12a/Cas13a/b/d）+ 反向链脱靶定位修复；TaqMan MGB/订购 CSV；multiplex 退火温度/浓度；批量分析 CSV；静默位点突变；并入 0.19.1 硬化 | 60 |
| 0.19.0 | — | 环形/扇形的**旋转多行标签**（画面正确性）；新增 `molbio_alignment_postprocess`（共识/修剪/同一性矩阵/覆盖度） | 58 |
| 0.16.0 | — | **修掉 benchmark 交出的前两条缺陷**：引物朝向、甲基化参考表（各带串联/来源回归） | 57 |
| 0.15.3 | — | 补回客户端宿主锚点（两个侧边栏 tab 曾静默消失） | 57 |
| 0.15.2 | — | 按改动自动选任务（`--changed`）；修 client bundle 的 CRLF 误报 | 57 |
| 0.15.1 | — | benchmark 可按工具选择（`--tools`），`covers` 虚报守卫 | 57 |
| 0.15.0 | — | benchmark 扩到 57/57 个工具（49 题，分 core/full 档）；**查出引物方向缺陷**；插件行为零变化 | 57 |
| 0.14.0 | — | 文档重构（rules/workflow/roadmap/history）+ 首个可用性 benchmark；插件行为零变化 | 57 |
| 0.13.1 | — | 在 DSH 0.1.7-alpha.2 上验证通过；修 preset order 撞号 | 57 |
| 0.13.0 | — | 适配 DSH 0.1.7-alpha.1（面板文件读取失效、preset 进 bundle）；删除版本目录 | 57 |
| 0.12.0 | v20 | 比对残基守恒 + `<tspan>` 多行文本；新增 `font-metrics.mjs` | 57 |
| 0.11.0 | v19 | 实验台分析五件套 + `svgio.mjs` | 52 → 57 |
| 0.10.0 | v18 | `svgpng.mjs`（画出来的图交给模型看）+ 11 个画图工具的 `attach_image` | 52 |
| 0.9.1 | — | 修 DSH 0.1.6-alpha.1 的 preset 组合（preset 挂不上） | 52 |
| 0.9.0 | v17 | TaqMan 探针、多重 PCR 互扰、甲基化/双酶切、蛋白图 | 46 → 52 |
| 0.8.0 | v17 | route-B preset 安装（把包内 preset 注册进 profile） | 46 |
| 0.7.2 | — | 修座位抢注竞态（它让 Web GUI 起不来） | 46 |
| 0.7.1 | — | 图谱工具在会话里画图（`tool.call.toolview`） | 46 |
| 0.7.0 | — | 发布浏览器面板 | 46 |
| 0.6.0 | v16 | Sequence logo + CRISPR gRNA 设计 | 44 → 46 |
| 0.5.0 | v15 | 多序列比对（渐进仿射缺口 NW + UPGMA）与保守性分析 | — |
| — | v12–v14 | Primer3 对齐与错配容差；盐/浓度旋钮、Golden Gate、酶目录、虚拟凝胶；线粒体密码子与 Sanger/酶切几何修正 + auto-view | — |

---

## v0.28.0（2026-11-26，包 0.28.0）

三条候选线一次交付：蛋白注释、注释格式/序列编辑、Sanger 读段判读。没有上游可跟（`0.2.3-alpha.2`
仍是 npm `alpha` 的最新），所以这一版全部是工具行为，preset 行清单与 `dshReleases` 都没有改。

### 三条边界是这一版真正的设计工作

- **大表只从可复核的来源转录。** DIWV（400 个数）、Parker/Emini/Vihinen、Kolaskar–Tongaonkar
  A(p)、两套 von Heijne 计数表全部抄自 Biopython 1.88 与 EMBOSS 6.6.0 的**数据文件**，并在源码
  注释里写明出处；测试用手算值钉住（`AAAA` → 7.5、20×A → A(p) 区间 4-17、胰岛素原切割位点 24）。
  抄错一个数不会报错，只会给出“看起来合理”的错答案——所以表的来源必须可追溯，而不是“记得是这样”。
- **信号肽只扫 N 端 50 个残基。** 第一版沿用 EMBOSS sigcleave 的“全序列扫描”，绿色荧光蛋白片段
  在残基 70 处拿到 4.787 分，被判成有信号肽。信号肽是 N 端特征，因此扫描范围本身就是一个参数
  （`max_cleavage`），默认 50；阴性对照随之写进 smoke（同一片段现在不报）。
- **编辑结果的移码用净长度变化判定，不用单个 indel 的长度。** 一个 3 bp 缺失会被局部比对拆成
  “删 2 + 删 1”两段，逐段判 %3 会误报 frameshift；而同一段序列又确实是从第 3 位到第 6 位少 3 个碱基。
  改成比较突变 CDS 与参考 CDS 的**净长度差**后，判定与生物学一致。

### benchmark 抓到的第一条可用性问题

`editing-outcome` 的首次真实模型跑（2026-11-26）花了 **10 次工具调用 / 107 s**：模型先把 96 bp 参考
抄成了 93 bp 的 read（于是 3 条 read 看起来都带 3 bp 缺失），随后逐条单 read 重跑、用 `pwsh` 核对长度、
再用 `translate` 复核蛋白效应，最后才用正确的输入一次成功。三项判分一直是过的——它暴露的是**可用性**，
不是正确性。

据此做了两件事：

1. 工具描述写明**一次调用传全部 reads**、`reference` 是**完整分子**（不是 CDS，也不是其中一条 read）、
   `cds_start/end` 是参考上的坐标，并明确“结果已带蛋白效应，不要再用 shell/translate 重算”。
2. 结果在**没有任何 read 与参考完全一致**时加一条诊断：这可能是全编辑样本（合法），也可能是参考抄错
   （本 case）。措辞是“检查”，不是报错。

同题重跑：**27 s / 4 次调用 / 180,845 tokens，仍 PASS**。`translate` 与 `pwsh` 仍各出现一次（模型想
自己核对蛋白与长度），但不再逐条重试；进一步的空间在“让结果直接给出突变后蛋白”，而不是继续加描述。

### 两个“看起来能用、其实会误收”的输入边界

- `molbio_editing_outcome` 最初只按 identity 过滤，一段 60 nt 的纯 C 读段能在参考里找到一小段
  100% 相同的局部比对，于是被收成 wild type 等位基因。现在还必须**至少比对到读长的一半（最少 20 bp）**。
- `molbio_feature_export` 的 strand 来自解析器的 `1/-1`，而 GFF3/BED 要 `+/-/.`；silver bullet 是
  smoke 里一条 `CDS\t2\t6\t.\t+` 断言——它第一次运行就抓到了 `.`。

### 与 benchmark 的关系

七条新任务全部带 `where: "tool"` 断言，`bench --offline` 是零成本门；`--changed` 在沙箱内读不到
git（管道捕获被拒），会回落全量，这是沙箱边界而不是回归。发布守卫的 npm 版本探测同样如此（0.28.0 验收时在沙箱外实跑：`release` 13/13、`preflight` 通过）。
## v0.25.0（2026-11-10，包 0.25.0）

**三条教训，关于“看得见”“同一份源码”和“产物真的能跑”。**

**(1) 2D PCA 不是文献里的结构图。** 第一版把 3D 坐标投到两个主轴，画一张静态 SVG；
它保留了相对位置，却丢掉深度、遮挡和空间关系，蛋白质像线稿、核酸像折线。学术界常见的
配图是立体的 ball-and-stick、space-filling 或 surface，而不是单张投影。0.25.0 在发布前
改为**真实原子模型**：透视、z-buffer、Phong 光照、深度雾化；球和键按元素着色，支持
ball-and-stick 与 space-filling 两种表示。没有采用卡通 ribbon：它需要二级结构、朝向和
带宽的额外几何，且不是这一版要解决的问题。

**(2) 软件光栅化让“浏览器里看到的”和“测试里验证的”是同一套像素。** 不引入 WebGL 或
Three.js；`structure-render.mjs` 返回 RGB 缓冲，面板只把它 `putImageData` 到 canvas。
Node 测试能直接检查中心原子、非背景像素、两种表示和 PNG 编码；否则 canvas 行为只能靠
肉眼或第二个渲染器验证，二者必分叉。代价是 CPU 渲染：拖动时 1× 采样，松开后 2×，
12,000 个重原子封顶。

**(3) 产物能生成，不等于产物能运行。** 加结构预览时发现 bundler 在生成 re-export 时
丢掉了 imported name，所有 `browser-api.mjs` 再导出在产物里都是
`require(target).undefined`；格式/模块存在性检查全绿，但真实浏览器半拿到 undefined。
现在保留 imported name，并在 `test/client.mjs` 加一条“产物不得含
`require(...).undefined`”的结构断言。这也是为什么“同一份源码”必须配合**执行**产物的
守卫，而不只是文本对比。

**顺带记录**：只改浏览器半也会改变根包产物，所以根包 `0.24.1 → 0.25.0`、面板包
`0.1.10 → 0.1.11` 同时升版本。工具数保持 64，benchmark 保持 65 题。结构解析与渲染在
`structure-preview.mjs` / `structure-render.mjs`，面板用 canvas 承载，不再使用
`ctx.documentPreviews`（现有 tab 已有文件列表、错误态与画布）。

## v0.24.1（2026-11-08，包 0.24.1）

**三条教训，都是“合法输入 + 默认路径”才会暴露的错。**

**(1) “自定义文件名”不能等于“库文件本身”。** `molbio_paper_export_bibtex` 的默认输出是
`path.replace(/\.json$/i, '.bib')`；当用户传 `file: refs.txt` 时这个替换是 no-op，
于是导出的 BibTeX **直接覆盖文献库**。修法不是拒绝 `refs.txt`，而是先判断 `.json` 是否存在，
不存在就追加 `.bib`。教训：**默认值必须是“另一个文件”的证明**，不能依赖字符串替换恰好命中。

**(2) 用户规模数组不能 spread 进 `Math.min`/`Math.max`。** 图表接受 200,000 行、
FASTQ QC 接受约 200,000 条 reads，而 `Math.min(...values)` 在这些规模上会以
`RangeError` 失败；错误发生在参数个数上限，不是算法。现在所有可能跟随输入增长的极值
都用循环；固定的 64 项密码子表之类仍可 spread。教训：**先问数组的上界是谁定的**，再决定写法。

**(3) `safe` 声明要照着“默认写入”写，不是照着“参数是否为空”写。** 四个画图工具在
`output_path` 省略时仍会写默认 SVG，旧谓词却返回 `true`；并发调用会互相覆盖文件。
同样的问题在 `molbio_fasta_fastq extract` 带 `output_path` 时也存在。教训：**并发安全
是“这次调用碰不碰共享状态”，默认值也算碰。**

**顺带记录**：两个客户端产物因 `seqio.mjs` / `protein-structure.mjs` 改动而重建，
面板包按仓库规则 `0.1.9 → 0.1.10`；工具数保持 64，preset 行清单与 DSH 基线不变。
`benchmark-changed` 的 POSIX 路径断言在本地沙箱因 Node 无法 spawn `git` 未执行，CI 会执行。

## v0.24.0（2026-11-05，包 0.24.0）

**三条教训，都关于“表/边界看起来对、实际不对”。**

**(1) 接头表是 RNA，reads 是 DNA。** `fastq-qc.mjs` 的 Illumina Small RNA 5' 条目一直是
`GUUCAG…`（RNA，含 U），而 `adapterContent` 直接拿它去 DNA reads 里做 `indexOf`。正向分子
永远匹配不上，只有它的反向互补能命中，所以旧测试/使用中会看到“接头只报一半”。这不是算法错，
是**数据表示**错：现在表放在 `contamination.mjs` 并以 DNA 形式定义（U→T），`fastq-qc` 只是
导入/再导出；smoke 用正向与反向互补两条 read 断言两者都命中。

**(2) 短签名筛查必须把“不是数据库”写进输出。** 内置表能回答“有没有 pUC/pET/attB/Illumina
接头”，但不能回答“有没有未知载体”。描述、README 与 render 都写明：命中是线索，**未命中
不等于干净**；默认 exact，`max_mismatches` 才启用 seed-and-verify（不扫描每个窗口）。

**(3) 修剪工具的价值在“顺序与边界”，不在旋钮数量。** `molbio_fastq_trim` 固定 5' 引物 →
3' 接头 → 3' 质量尾 → poly 尾 → 长度/N 的顺序，并把每个阶段的计数与条件回显在 `criteria` 里。
不做 paired-end merge、semiglobal adapter alignment、UMI；这些另开工具比塞进一个“全能”工具
更诚实。

**顺带记录**：`seqio.mjs` 新增 `toFastq` 进了浏览器半的模块图，所以 0.24.0 虽然不改面板行为，
仍重建了两个 `lib/client.js` 并把面板包 `0.1.8 → 0.1.9`；不 bump 会在发布时用同版本号发不同字节。
定向模型跑分覆盖 `contamination-screen` 与 `fastq-trim`，两题 2/2（409,576 tokens，70 s；详见 CHANGELOG）。

## v0.23.0（2026-10-31，包 0.23.0）

三条教训，都关于"一个约定改了，哪些地方必须跟着改"。

**(1) 方向不是标签问题，是约束落在哪个分子上的问题。** 跨内含子工具把两条引物都报成 sense
子串，看起来只是"名字反了"；真正的代价是 GC clamp、末端稳定性、末端 GC、self-end 与发夹
**全都检查在反向引物的 5' 端**（因为扫描方向反了），而报告的那条分子还不是要订购的。
修法不是交换两个字段：反向候选要改到剪接转录本的**反向互补**上扫描，才让 3' 约束落到
真正下单的分子上，再由 `anchor` 映回 sense 坐标。这也解释了为什么 smoke 夹具必须换 seed：
旧夹具能在错误的约束下通过，改正后同一段序列不再产生合法候选。

**(2) 两份字段命名（snake_case/camelCase）之间"看起来能跑"的调用，是静默失效的温床。**
旧代码把 `mismatchReport` 的 `distance_from_3prime` 报告直接喂给读 `distanceFrom3Prime` 的
`mismatchPenalty`，于是 3' 关键区加罚在跨内含子模式里**从未生效**——没有报错、没有测试红，
只是排序少了一项。现在用专门的 `intronMismatchPenalty`，两种命名不再混用。

**(3) 把"一个 key 列表"写成常量时，第二个列表不会自己出现。** 加调用卡时最容易漏的是
守卫：`contract` 原本只读 `MAP_TOOL_KEYS`，新卡片的工具即使没有 `presentationMeta` 也照样绿。
现在它从产物里的 `MAP_TOOL_KEYS` 与 `FIGURE_TOOL_KEYS` **两处**读 key，并用行首锚定的正则
数投影——文件头注释里也提到 `presentationMeta(args, value)`，子串计数会把散文当成第四个实现。
这类"守卫自己的样本过期"在 0.21.0 的 drift-probe 上已经付过一次账。

**(4) 包还在，不等于行能挂载。** 0.2.2-rc.1 把 `list_agents` 并入了
`@deepseek-ai/dsh-tool-subagent-control` 主入口，删掉了 `./list-agents` 子路径导出。preset 仍抄着
rc.5 的那一行，而 `preset-health` 的 `packageInstalled` 只证明**包目录存在**，随后 import 的还是
包根的 `exports["."]`——于是"包在、子路径没了"的行一路绿。真正的解析发生在 Loader 里
（`import.meta.resolve`，受 `exports` 映射约束），所以现在的守卫先用 `createRequire(...).resolve`
解析行名，再用 `no-such-subpath` 做突变自检。**组合树正确不代表行能挂载**，这和规则 1 记录的是
同一类失败：静态检查看不见，只有真正解析/启动一次才会暴露。

**顺带记录**：新工具的 pK 表与电荷函数从 `protein.mjs` 导出（`PK_SETS`/`netCharge`），
而不是在 `protein-charge.mjs` 里复制一份；两个工具各自只加一条 benchmark 任务，
`benchmark-coverage` 的 62/62 与 `benchmark-profile` 的 62 工具是同一批断言的两种读法。
`dotplot` 的版式在收尾时从 720×720 改为 720×760（绘图区仍是 628 px 正方形），让 x 轴标题与
图例各占一行；`test/smoke.mjs` 用几何断言盯住「标题不贴底、图例在画布内且在标题下方」。
定向真实模型跑分（2026-11-05）覆盖 `intron-qpcr` / `protein-charge` / `dotplot`，三题 3/3。

## v0.22.1（2026-10-25，包 0.22.1）

**环境变量不是唯一选择。** 0.22.0 只从 `api_key` 参数与 `process.env` 读 key；这一版把 DSH 的
`ctx.credentials` 插到中间，并把环境变量降为后备。

- 新顺序：`api_key` 参数 → 凭据库（`NCBI_API_KEY` / `MOLBIO_NCBI_API_KEY`）→ 进程环境。
- 为什么：环境变量会被**每个子进程**继承——包括 agent 自己的 shell 工具。凭据库不进入环境、
  仅属主可读、热重载，`describe()` 不回显值。但 DSH 凭据库的文档也写明：agent 与你是同一个 OS
  用户，它不是硬隔离，只是消除了「自动继承」这条路径。
- 没有凭据库的组合（以及 provider 抛错的组合）静默回退到环境，行为与 0.22.0 一致；显式参数仍然
  最高优先。
- smoke 新增三条：凭据库压过环境、参数压过凭据库、provider 抛错回退。
- 0.22.1 同时补了**图形入口**：插件 → 已安装插件 → 本包详情页里的 `plugins.detail.section`
  表单（password 输入 + Save/Remove，值只写不读）。改 YAML 不该是唯一入口。
- **测试里抓到的缺陷**：`ctx.remote.credentials` 是 fiber injection，不是 Remote 载体的普通属性。
  第一版没在 `inject` 里声明它，命名空间就是 `undefined`，Save 静默地什么也没写；官方设置页
  一直把 `remote.credentials` 写在 `inject` 列表里，那就是这行声明的用途。现在用
  `ctx.inject(['remote.credentials'], …)` 门控整段注册，并在写后重新 `describe` 核对结果。

## v0.22.0（2026-10-25，包 0.22.0）

一半是适配（rc.3），一半是新能力（PubMed 官方 API + key）。三条教训。

**(1) 「上游没变」不是可以跳过流程的理由，而是一个需要被证明的结论。**
rc.3 的 `standard.patch.yml` 与 rc.2 逐字节相同，所以 preset 行、生成物、`preset-health` 的期望
一行都没动——但这是先 diff 过、再把 `preset-health` / `drift-probe` / `contract` /
`benchmark-profile` 全套在 rc.3 上跑绿之后才敢下的结论。上一次（0.21.0）同一个文件在补丁级版本里
改了 12 处结构；把「这次应该没事」当选版本的理由，就是在赌下一次。

**(2) 官方 API 不是「另一条网络通路」，它仍然是一次 `ctx.web.fetch`。**
PubMed E-utilities 的加入没有引入 `fetch` 依赖，也没有绕开沙箱/同意机制：工具只是把 URL 构造成
esearch/esummary/efetch，再交给同一个 `ctx.web` 缝。两个细节必须做对：**空结果与鉴权失败是两件
事**（`{"error":"API key invalid"}` 不能渲染成「没有搜到」）；**key 的优先级要可预测**
（参数 > `NCBI_API_KEY` > `MOLBIO_NCBI_API_KEY`，空白值视为缺席）。另外，内联传 key 会让它出现在
对话记录与工具卡片里——这是参数通路的固有代价，所以文档把「长期使用请设环境变量」写在工具描述里，
而不是只写在 README。

**(3) 需要真实凭证/实时数据的路径，归 smoke，不归 benchmark。**
benchmark 的 `literature-search` 一直是 `NETWORK_TASKS`：它只断言最终回答的结构，因为工具返回的
是当天的 PubMed 数据，没有可冻结的值。带 key 的新通路同样不能被 benchmark 钉住（既不能要求一个
真 key，也不该把 live 记录写进 fixture），于是用 mock 的 esearch/esummary/efetch 在 `test/smoke.mjs`
里断言「key 真的进了两个请求」「字段解析正确」「环境变量能回退」「坏 key 会报错」，并保留一条
「无 key 时不碰 E-utilities」的对照——benchmark 负责模型会不会用，smoke 负责这条分支本身对不对。
## v0.21.1（2026-10-25，包 0.21.1）

上架前置版：一个工具都没改，只改「提交的形状」。三条教训都关于**契约不止一份**。

**(1) 当两个官方契约互相矛盾时，先让包同时满足两边，而不是等其中一个放宽。**
`dsh.bundle.patch` 在 DSH 运行时是有序数组（官方 `dsh-web-app` 自己就列了 5 个文件），但 DSH STORE
的提交预检只接受字符串。我们选了不依赖对方先改的解法：合并成一个 `cordis.patch.yml`，两个 insert
（锚点 + preset）放在同一个文件里，生成器直接产出它。代价是四个读者要跟着换路径——真正危险的不是
改路径，而是**锚点行可能在合并时被当成重复内容删掉**：0.15.2 的两个侧栏 tab 就是这么消失的。所以
`client-mount` 的「每个被选中的包必须有一个可解析的宿主行」没有随合并松动。

**(2) 兼容性声明是两件事：安装范围与逐版本验收。**
`engines.dsh` 的 `>=0.2.1-rc.2 <0.3.0-0` 是粗筛（`-0` 是必要的：带 prerelease 的比较里
`<0.3.0` 会放行 `0.3.0-alpha.1`）；`dsh.compatibility.dshReleases` 才是逐版本的结论。没有跑过的
版本只能写 `unknown`，不能因为「补丁号在范围内」就写成 `compatible`——这正是把「范围」误读成
「验收」时会发生的事。

**(3) 一个 tarball 只能有一个插件清单。**
根包曾把 `packages/molbio-panel` 一起打包，于是同一个 tarball 里有两个 `dsh` 清单、两份相同的
427 KB `lib/client.js`。删掉 `packages` 不改变任何用户可见行为（面板照样由根包的 `lib/client.js`
提供），但「不改变行为」必须能被观察到：一次性 profile 的启动回读里，`window.__DSH_BOOT__` 仍然
包含 `dsh-molbio-tools/client.js`，这才是证据；tarball 此时是 115 个文件、约 999 kB。

## v0.21.0（2026-10-23，包 0.21.0）

纯适配版：DSH 0.2.0-rc.2 → 0.2.1-rc.2。工具行为零变化，但上游动了三样本仓库**以为不会动**的东西，
每条教训对应一道守卫。

**(1) 上游可以在 patch 级版本里重写 preset 行清单。**
0.2.1-rc.2 的 `standard` 比 0.2.0-rc.2 少了 `tool-subagent-codex` / `tool-subagent-claude-code` /
`tool-ralph`，少了 persona 的 `suffix` 与两处 `backgroundMode`，多了 `time-context` /
`tool-schedule` / `tool-plugin-market`，还改了 plan-mode 的文案——12 处结构差异。`preset-health`
把这些当**发布阻断**，所以第一分钟就红了；但 `drift-probe` 里那条"上游 `disabled` 被丢掉"的
突变仍拿 `tool-ralph` 当样本，**守卫自己**先失效（上游已经没有这一行）。教训：**fixture 也要
跟着上游走**——突变样本必须取自当前上游仍然存在、且仍为 `disabled` 的行，否则"证明了守卫会失败"
会变成空话。

**(2) 把 contract 断言锚在 minified 字面量上，会把"上游改了写法"报成"产品坏了"。**
`dsh-tools` 的 `exec.parent === void 0` 在 0.2.1 消失：`presentationMeta` 的投影移进
`createSuccessResult`，不再按父调用过滤。面板依赖的东西（`meta` 落到成功结果上）没变，变的
是我们测量它的方式。同源的第二条：`@deepseek-ai/dsh-client-connection` 的 client 入口从
`lib/client.js` 改成条件导出 `lib/client.browser.js`，而 Web shell 变成打包产物、不再有
`require("包名")` 字样——"seeded into the shell"这条兜底判据因此整体失效。教训：断言要问**行为**
（入口文件存在、`meta` 附在结果上），不要问上游当前的拼写；文件名与导出形状应当**读包清单**，
而不是猜。

**(3) 两条欠账不是"记着"，是"花一次 token 消掉"。**
`methylation-block` 与 `qpcr-primers` 的冻结响应停在 0.16.0 之前，`benchmark-score` 每次运行
都点名它们。这一版用一次完整真实模型跑（61 题）重录，并以 `_freeze-trace --replace` 只替换这两条
（其余 47 条不动，`run.amendments` 记下来源），悬挂条目归零；这次跑分同时作为 0.21.0 的发布证据。
**fs 侧仍然不能写二进制**，所以 `png_path` 依旧不做——`contract` 里那条断言仍然是绿的，
这就是"触发条件没到"的证据。

## v0.20.0（2026-10-17，包 0.20.0）

这一版把 0.19.1 的四项硬化并入 0.20.0，并落地 2.3 / 2.5 / 2.7 / 2.8 与 survey #8。**最重要的教训是
反向链脱靶的静默错误**：`findProtospacers` 的反向几何一直有 smoke 覆盖，但 `finalizeSites` 的
top-strand 起点对反向命中减了 `guideLength-1`，所以反向脱靶整体偏移 19 nt 并大多被越界丢弃；
正向 fixture 全绿，缺陷只在"用反向完美位点互指"时暴露。Cas12a/Cas13 的家族几何又是同一类问题的
放大版：一个写死的 3' PAM/20 nt 假设，对 5' PAM 的 Cas12a 和 RNA/PFS 的 Cas13 会给出错误坐标。
几何必须来自一张**按家族声明**的表，而不是散落在扫描函数里的常量。

## v0.19.0（2026-10-11，包 0.19.0）

roadmap 2.4（画面正确性）与 2.2（比对后处理）两条候选一起落地。完整条目见
[CHANGELOG 0.19.0](../CHANGELOG.md)。这里留三条**只有在实现时才暴露**的教训。

**(1) 两种"距离"混用，是这类几何 bug 的共同形状。**
径向标签的位置与折行预算都要问"这个方向还剩多少地方"。第一版把它当成**页面上的像素距离**
算，而折行预算需要的是**旋转后局部 x 轴上的参数**——两者在竖直方向差两个数量级
（1.4 px vs 149 px）。症状不是报错，是**每个预算都被夹到下限**：50 字符的名字折成 6 px 的
窄列。教训：当一个量要跨坐标系使用时，先问"它在哪个坐标系里量的"，再写公式。

**(2) 同一个 bug 修在哪一层，决定了它是「改对」还是「换个样子错」。**
"折行宽度随角度变"这件事我试了三种规则，**三种都产生坏图**，而且是两种不同的坏：窄列
（宽度太小）与长行柱（宽度太大）。最后成立的规则是**宽度不随角度变**——眼睛要的是每个
角度都差不多长的几行，随角度变的只有行数。如果我当时只修第一种、看到第二个变异变好就
收手，就会把一个更隐蔽的坏图当成修复。

**(3) 突变测试也要挑对变异，否则"守卫会失败"是假的。**
新写的像素守卫用 8 个叶的 fixture 时，**关掉缩字循环它照样通过**——因为那个规模在 11 px
本来就放得下，缩字路径根本没跑。把 fixture 改成 12 个叶之后，"关掉缩字循环"仍然不红
（文字改成折更多行就放下了），真正能驱动它失败的是**让 anchor 全部丢失**（v19 的症状）。
于是断言改成两条：一条钉"标签是多行、带 rotate、带正确 anchor"，一条钉"请求 15 px 时不会
被无故缩到 11 px 以下"。**"我试过一个变异它没红"不是失败，是发现断言在测别的东西。**

---

## v0.16.0（2026-09-24，包 0.16.0）

**benchmark 交出的前两条缺陷，在这一版一起修完。** 两条都是"每个数字都对、但结论是错的"，
两条都只能被 **benchmark**（模型的真实使用）发现。完整条目见
[CHANGELOG 0.16.0](../CHANGELOG.md)。这里留四条教训。

**(1) 这一类缺陷的形状：不是某个值错，而是两个值之间的关系错。**
`molbio_design_primers` 把 `forward`/`reverse` 标反——两条分子的序列、Tm、GC、结构分数**全对**，
错的是"哪条叫 F"和"扩增子从哪到哪"。更糟的是 **`test/smoke.mjs` 把这个错误约定直接写进了断言**
（`assert.equal(pair.amplicon.start, pair.reverse.start)`），所以单元测试不但看不见它，
还会在有人修对之后**报错**。教训：**把两个工具串起来断言**（设计出的对 → 按原样送进模拟器 →
必须恰好一个产物）。"每个字段都对"与"两个字段放在一起对"是两件不同的事。

**(2) 同一个几何 bug 会在多个夹具里留下账单。** 那个朝向错让两条引物**占同一个窗口**
（互为镜像），于是若干测试夹具悄悄建立在这个退化几何上：24 bp 模板 + `amplicon_max: 24`
的"错配救援"、`amplicon_min = amplicon_max = 12` 的引物二聚体、TaqMan 的"反向引物当 stem"。
修对几何后它们**不再可构造**（合法最小扩增子是 18+18+1 = 37 bp）。处理方式不是把断言放宽：
v12 的救援搜索（约 5000 个随机模板、run/GC/Tm 三类失败）**找不到**合法几何下的救援案例，
于是把那一条改成**直接单元测试 3' 关键区闸门**（`mismatchVariants` 的保护区 0 个区内位置 /
放开后 22 个），并把"报告出来的错配"不变式留在返回的引物对上——**换了测法，没有降标准**。

**(3) 参考数据的错法是可以命名的。** 甲基化表 15/29 条不符，根因是一条**看似合理的构造规则**：
"识别位点里含 GATC/CCWGG ⇒ 该酶敏感"。它把两件事混为一谈——位点包含只说明甲基化碱基
**能被呈递**，不说明酶**被抑制**。BamHI 正是反例（还有需要 m6A 才能切的突变体）。
教训：与其再手抄一遍，不如**把来源变成可执行的**——`build/rebase-audit.mjs` 从 REBASE 重新推导
（它的页面用颜色编码每条记录），`build/rebase-audit.json` 留档，下一次审计是 diff 而不是重抄。
同样重要的是**知道什么时候不改**：BglII/BstYI/SmaI/ScaI 的证据是**上下文依赖**而非错误，
改它们就是反向过修。

**(4) 冻结的真实响应会随修复作废，而伪造它比留着更糟。**
`test/fixtures/benchmark-traces.json` 是真实模型响应的副本，用来证明判分器仍能判错。
其中两条录的正是**修复前的答案**（模型当时**正确地**报告了工具的旧结论），因此无法满足修复后的断言。
刷新它需要一次真实模型运行，而当时环境**没有可用凭证**。选择是：**就地标记挂起**
（`answer_excluded_from_scoring` + 必填的 `answer_excluded_reason`，含重录命令），
测试**每次运行都打印**这些挂起项、并要求至少 8 条仍在被验证。
**没有删除、也没有手改答案**——手改出来的"模型说过这句话"是伪造的证据，
而一个自欺的回归基线比一个诚实的缺口更危险。

---

## v0.15.0（2026-09-23，包 0.15.0）

benchmark 从 12 个工具、15 题扩到 **57/57 个工具、49 题**，并把"改功能必须改 benchmark"
变成机器守卫（`test/benchmark-coverage.mjs` 断言全覆盖）。完整条目见
[CHANGELOG 0.15.0](../CHANGELOG.md)。这里留两件事。

**(1) benchmark 第一次查出一个真实的功能缺陷。**
`molbio_design_primers` 返回的引物对把 forward/reverse **标反了**：它打印的 `F` 落在
201-222（下游），`R` 落在 105-124（上游），两条引物朝外延伸，**按原样送进
`molbio_pcr_simulate` 得到 0 个产物**。正确的那一对就在同一份输出里——把工具叫 `R` 的
那条取反向互补即真正的正向引物。

值得记的是**发现方式**：是模型自己指出来的（"the designer returned these two molecules
with F/R reversed … the pair as printed does not amplify"），然后用 `pcr.mjs` 直接复核
确认。**这是 benchmark 存在的意义**——一个只跑手算已知值的测试套件永远不会发现它，
因为每个单独的数字都对，错的是两个数字之间的关系。

**只记录，未修**：修它属于引物设计引擎的朝向处理，需要自己的回归测试。在修好之前，
`qpcr-primers` 任务刻意**不断言模型把哪条叫 forward**——否则就是在惩罚一个发现了
真 bug 的模型。
→ **0.16.0 已修**（见上）：两条分子从来没写错，错的是"哪条叫 F"以及扩增子的两端。

**(2) full tier 首跑 35/49，但没有一条失败是模型的错。** 与 v0.14.0 同一课的续集：

- `normalize()` 只折叠空白、不折叠 **Unicode 减号**，于是三条正确答案被判错
  （`slope −3.30` 匹配不了 `/-3\.3/`）；
- **runner 从没把任务点名的文件放进工作目录**，模型正确地拒绝瞎猜，却被记成失败；
- 任务要求"顺便去掉 EcoRI 位点"，模型传了 `avoid_enzymes`（**更对**），而我钉的是
  不传时的长度与 GC。

由此写进 README 的设计规则：**钉住"请求所固定的东西"，不要钉"实现在某一组参数下恰好
返回的东西"**。这三条都是"断言比工具的契约更窄"，而不是模型的行为问题。

---

## v0.14.0（2026-09-23，包 0.14.0）

**不新增也不修改任何工具**——这一版改的是"这个项目怎么维护"与"它第一次能被测量"。
完整条目见 [CHANGELOG 0.14.0](../CHANGELOG.md)；这里只留三条方法论教训。

**(1) 一个 benchmark 的第一版，很可能在测它自己。** 第一次完整运行是 **0/15**，而**没有一条
失败是插件的错**。根因是 `spawn(..., { shell: true })` 在 Windows 上**拼接** argv 而不转义，
多行任务被截成**第一个词**——模型收到的是 `Save` 不是整条指令。唯一症状是模型说"序列不在
对话里"，而"工具选错"这个解释同样说得通。**教训**：花一次调用做**送达 preflight**
（探针 token 不回显就拒绝运行），比花十五次调用去猜便宜得多。

**(2) 离线门和实跑必须消费同一份文本。** `where: "tool"` 断言最初在离线侧比对工具的
**原始 JSON**，而运行时 trace **只带渲染文本**——于是离线永远绿、实跑永远红。
离线校验一个运行时不存在的格式，比没有校验更糟：它给了一个**假的安全感**。

**(3) 断言容易悄悄退化成"给措辞打分"。** 这一轮修掉六条：字面量 `GAATTC`（模型写切点记法
`G^AATTC`）、要求"2 bands"（模型正确区分了理论片段数与板上实际可见条带数）、要求字面 `?`
（headless 没有问答器，模型被要求在散文里提问）、把 `seq1/seq2` 参数顺序钉死
（`molbio_align` 的同一性是**对称的**）等。**判据是**：这条断言失败时，提供的信息是关于
**内容**还是关于**排版**？关于排版的一律放宽，但**必须同时留一条"证明判分器还能失败"的
自检**（`test/benchmark-score.mjs`），否则放宽的下一步就是"什么都不检查"——
与 0.1.6-alpha.2 那次 `contract.mjs` 的空白容忍是同一个陷阱。

顺带清掉了仓库里写死的用户路径：`test/smoke.mjs` 与 `test/map-card.mjs` 曾以
`file:///C:/Users/18771/AppData/...` 硬导入 harness 的 `dsh-tools`，**这套测试只可能在一台
机器上通过**，而且在别的机器上它会**静默导入另一个 harness**（与 `preset-health` 校验的
不是同一个）。现在 harness 定位只有一处实现（`benchmark/harness.mjs`），五个套件共用。

---

## v20（2026-09-18，包 0.12.0）

**两条"沉默的错"**——不报错，但结果是错的：

**(A) `msa.mjs` 渐进比对丢掉尾部悬垂残基。** 11 bp 对 10 bp 只留 10 列，长的那条被静默
截断。根因不是"忘了补"，而是**补错了位置**：半全局（末端缺口免费）的 DP 允许最优路径在
任一序列末尾之前停下，而补缺口的两个循环只覆盖了路径**起点之前**（前导悬垂），端点**之后**
的残基从来没有代码把它发出来。

- 修法：把端点之后的残基作为纯悬垂列追加。三个必须写对的细节：①**单独收集**——`opA`/`opB`
  在 `reverse()` 之前是反序的，把正序 suffix 直接 push 进去再整体 reverse 会把残基挪到开头
  （第一版实测输出 `GACGTACGTAC`，末位碱基跑到首位）；②`bi`/`bj` 是"路径已消耗的长度"，
  所以区间是 `[bi, la)`；③`score` 不动（悬垂列计 0 分）。
- **不变式**：每条输出行去掉 `-` 后**逐字符等于它的输入序列**，且所有行等长。
  测试直接断言这个不变式，而不是断言某个列数。
- `coverageShortfall` 抽到 `phylo.mjs` 并导出：v19 的 WARNING 现在不该再对真实输出触发，
  但守卫留着，并**用一个故意截断的行驱动它**断言仍会报警——否则"没有警告"什么也证明不了。

**(D) `svgpng.mjs` 的 `<tspan>` 多行文本。** 矩形树图里长叶名被画成一行、直接压到相邻标签上；
v19 的光栅化器把 `<text>` 里的任何嵌套标签当作"这一段文本结束"，`<tspan>` 因此落进
`unsupported`，**同一段文字被画两遍**。

- 分三层修：光栅化器支持 `<tspan>`（`x`/`y` 绝对定位与 `dx`/`dy` 相对偏移都支持，空的自闭合
  `<tspan dy/>` 推进一个空行；带 `transform` 或嵌套 `<tspan>` 一律**计入 unsupported 并上报**，
  绝不猜一个位置画出来）；字宽度量抽成 `font-metrics.mjs`（**排版预留与光栅化绘制必须是同一个
  数**，复制一份常量会静默漂移，症状只是"标签压到邻居上"）；折行助手进 `svgio.mjs`
  （`wrapTextLines`/`textSpanLines`，长标识符在分隔符之后断行，无分隔符时按字数硬断，
  **绝不溢出预算**，折行无损）。
- **图像回归守卫**：在标签列里统计"密集行"，断言每个长名字至少两行、4 个标签块之间**至少 3 处
  空白间隔**。v19 的单行长标签会把这个数字压到 0 或 1——所以这条断言**真的会因为那个 bug 而
  失败**。扫描区间从文档里**读出**（第一个 `<tspan>` 的 `x`），因为靠猜会把分支尖端、支持度
  和标题都算成"标签行"（第一版数出 9~10 条带）。
- **环形与扇形布局不折行**：旋转文本没有按真实字宽测量，硬折会算错行数（见
  [roadmap.md](roadmap.md) 2.3）。

**顺带修掉 `preset.yml` 的工具数停在 52**（v19 从 52 加到 57 时漏改，用户在整个 v19 周期看到的
是错的数字，且没有任何检查会发现）→ 补守卫 `toolCountDrift`。

**实现时才暴露的偏差**（计划里没有的）：A 的第一版按"补前导悬垂"写，实测**完全没生效**
（traceback 的 while 已经耗尽前导悬垂，两个分支是死代码，真正丢的是**尾部**）；D 的折行第一版
有两处 bug（长标识符里的 `_` 让每个 `_` 之间被当成一个"词"；整段就是一个长 token 时会丢掉第一
段）；D 的解析器漏了推进 `contentStart`，`</tspan>` 之后从标签**内部**切片，把字面量
`"</tspan>"` 当文本画出来——**这个 bug 是看图发现的**，正是 v18 建立的那条人眼复核链路。

---

## v19（2026-09-18，包 0.11.0）

实验台分析五件套（`molbio_fastq_qc`、`molbio_codon_usage`、`molbio_phylogenetic_tree`、
`molbio_pcr_simulate`、`molbio_gc_composition`）+ 共享绘图助手 `svgio.mjs` + 套件
`test/svgio.mjs`。工具 52 → 57，`attach_image` 11 → 15。

同时在 DSH 0.1.6-alpha.2 上报出两处漂移，**性质完全不同**：

1. **preset 少了上游新增的 `tool-plugin-manager` 行** → 组合与 `standard` 不再逐行一致。
   这是**组合层**的漂移，被逐行结构比对正确拦下。
2. **`test/contract.mjs` 绑定了 minifier 的空格**（`ctx.slots.provideRoot({ hooks: {` 这一
   **单空格**拼写），alpha.2 把同一调用排成四行缩进。**契约没变**，所以这是断言绑格式、
   不是产品故障。改成空白容忍，并**加了一条不空转自检**：四种拼写都必须通过，把 `hooks`
   改名成 `hookz` 必须失败。**这条自检是关键**——否则"放宽成不绑格式"的下一次修改就会退化成
   "什么都不检查"。

还把"比对器可能丢残基"从静默风险改为显式 WARNING（真正的修复留到 v20）。

---

## v18（2026-09-17，包 0.10.0）

**把画出来的图交给模型看。** `svgpng.mjs`（零依赖 SVG 子集光栅化 + 自写 PNG 编码
IHDR/IDAT/IEND + 自算 CRC32，deflate 用内置 `node:zlib`；内置**折线字体**覆盖 ASCII 与
`· ° ± — – … ≈ μ α ─`）+ 11 个画图工具的可选 `attach_image`。

**为什么是附件而不是文件**（三层证据）：`dsh-fs/README.md` 写明 *Text-only mutations by
contract — binary-safe mutations remain deferred*；`dsh-fs-local` 的 `writeText → writeFileAtomic`
把字符串按 UTF-8 落盘，读取以 `subarray(0, 8192).includes(0)` 拒收 NUL，**连读回都做不到**；
全树检索**没有任何 `writeBytes`**。绕开它有两条路（直接 `node:fs`、起子进程写盘），两者都
逃出"所有写入经 `ctx.fs`"的纪律。而 `ctx.attachments.saveImage({ data, mediaType })` 是
harness 提供的**二进制安全**通路，工具结果的 `output.render` 可以返回 image content block
——这正是 `read_image` 自己用的那条路。

三条实现纪律：**能力门照抄 harness 的规则**（`requestHeader().config` → provider/model →
`resolveModelInfo()` → `inputModalities.includes('image')`，与 `read_image` 同源，`contract.mjs`
盯着它）；**永不失败**（图片是额外好处：无附件服务/文本路由/渲染不了/存储拒收都降级为纯文本
+ `image_note` 说明原因，SVG 照写、调用照成功）；**渲染不了的要上报**
（`unsupported`/`missing_glyphs` 计数，测试断言真实渲染器的产物必须落在支持子集内）。

顺带修掉一个真 bug：**线性质粒图谱的根 viewBox 固定 `0 0 840 840`**，而 `renderLinear`
画到 x≈900——3' 端一直被裁掉（浏览器里同样裁）。现在按拓扑选画布（960×260 / 840×840）。
**是"给模型看图"这件事把这个 bug 暴露出来的。**

验证方式：像素用**独立实现**的 CRC + 裸 inflate 解回后手算断言；八份真实产物再经 harness
自己的图像解码器（`read_image`）**逐张人眼复核**——本项目第一次能"看着自己的产物"验证。

**"没验证到"的那一环（诚实清单）**：已证明的是附件服务能收下我们自己编码的 PNG
（`contract.mjs` 直接调 harness 的 `validateImageFile`/`prepareImageFile`，同一套生产解码/
归一化代码，并且**故意损坏的 PNG 会被拒**）。**尚未在真实会话里验证的**只有一步：本插件的
工具结果数组被 harness 的工具层接收并落进会话事件。验证方法：在 "Molecular Biology Lab"
模式里对 `molbio_virtual_gel(lanes=[...], attach_image=true)` 提一次，然后看会话事件里是否
出现 `{ type: 'image' }` 块、`image.attachment_id` 与附件目录里的对象是否对得上。

### v18 候选 3：持久 shell 进 preset（勘察结论：不进）

要加的行：`@deepseek-ai/dsh-terminal` + `dsh-terminal-bash` + `dsh-tool-pwsh-persistent`
（Linux 用 `dsh-tool-bash-persistent`）。`sandbox`/`sandbox-policy`/`subprocess` **已在
`dsh-base`**。两个硬约束：①**工具名冲突**——`dsh-tool-pwsh` 与 `dsh-tool-pwsh-persistent`
都注册 `pwsh`，必须把一次性那行 `disabled`，这会让我们偏离上游 `standard` 的逐行对齐；
②**唯一待验证点**——从 preset（不是 profile）发布服务需要一个 `isolate: { terminals: true }`
分组，机制在 shipped preset 里有先例（`planning`/`compaction`/`delegation`），但**没有任何
shipped preset 这样挂过 terminal**。收益（cwd/环境变量/conda/`samtools faidx` 索引跨调用存活）
抵不上这两条风险，故不做。

另外记录一条对实验台的实测边界：**Windows 上交互式 REPL 不可靠**（stdin 等待判定是启发式，
会跑到 300 s 工具超时并**重置 shell**），可靠写法是 `python -c` / `Rscript -e` 单行；
`ctx.terminals` 只能被**创建它的那个 agent** 操作（`FOREIGN_SESSION`），所以本包的插件工具
没有"替用户开终端标签页"的通路。

---

## v17（2026-09-13，包 0.9.0）

TaqMan 水解探针设计（`taqman.mjs` + `molbio_design_taqman`）、多重 PCR 互扰检查
（`multiplex.mjs` + `molbio_multiplex_check`）、甲基化敏感位点检查与双酶切 buffer 兼容
（`methylation.mjs` + `molbio_methylation_check` / `molbio_double_digest`，参考表进 `lib.mjs`）、
螺旋轮与疏水性图（`protein-structure.mjs` + `molbio_helical_wheel` / `molbio_hydropathy_plot`）。
工具 46 → 52。实现过程中三次纠正探针几何、抓到 `primer_options` 全表静默失效与两处
非 lossless-JSON 字段。

---

## v16（2026-09-10，包 0.6.0）

Sequence logo SVG（`logo.mjs` + `molbio_sequence_logo`，信息量 scaling 含小样本校正）+
CRISPR gRNA 设计（`crispr.mjs` + `molbio_grna_design`，双链 PAM 扫描、逐项公开的排序启发式、
复用 v12 mispriming 的 k-mer 索引做错配容差脱靶搜索）。工具 44 → 46。

---

## DSH 0.1.6 新能力的可用性勘察（2026-09-16，只读；基线 0.1.6-alpha.1）

用户侧报告 0.1.6 带来"面板内终端"与"computer use"。逐包核对（README + `lib/types/*.d.ts` +
shipped bundle 的 `cordis.patch.yml` + 活动 profile 的 patch）后的结论：

| 能力 | 本版实际状态 | 对 molbio 的可复用性 |
| --- | --- | --- |
| 面板内终端（`dsh-api-terminal-controller` + `dsh-client-ui-sidebar-terminal`） | **随 `dsh-web-app` 出厂即启用** | ✅ **已经在用，零改动** |
| 持久 shell（`ctx.terminals` + `dsh-terminal-bash` + `dsh-tool-*-persistent`） | 包已安装，**未被任何 web/standard 组合挂载** | ⚠️ 需要组合改动（结论：不做，见 v18 候选 3） |
| Computer Use / Browser Use | **本版没有实现**：只有 `dsh-tool-cordis` 生成目录里的 `ctx.computerUse`/`ctx.browserUse` 接口描述、`dsh-system-prompt` 里无人消费的 `TOOL_COMPUTER_USE: 3000`、以及 `dsh-mcp-client` README 提到的未安装 "Cua Driver provider" | ❌ 不进预设 |

**面板内终端与 molbio 面板已经共存，无需任何改动。** 两套东西同名不同源：浏览器终端是
**会话级、用户专用**的 Typert remote（`remote.terminal`，上限 8 个终端、scrollback 1000 行，
**终端输出永不进入 agent 上下文**）；`ctx.terminals` 是**按 agent 做 owner 隔离**的持久 PTY。
共存靠公开的 tab 注册 API：终端 `id = '@deepseek-ai/dsh-client-ui-sidebar-terminal'`、
`kind: 'terminal'`、guide order 20；本包 `id = 'dsh-molbio-tools'` / `'dsh-molbio-tools/papers'`、
guide order 40/41。**tab `id` 重复会抛异常**（本包那两个 id 的唯一性由 `test/client.mjs` 看守），
因此不要改自己的 id。

**MCP 与 hooks**（同批勘察）：`dsh-mcp-client` **未被任何 shipped bundle 挂载**（只有
`dsh-mcp-resources` 在 `dsh-base`），用户要加需在 profile 的 `cordis.patch.yml` 写一行。
**安全要点**：stdio MCP server 由 MCP SDK 自己 spawn，**不受 DSH 文件沙箱约束**，只做环境变量
清理（`/KEY|PASSWORD|SECRET|TOKEN/i` 与 `DSH_*` 被丢弃）。`dsh-hooks-*` 是给已有 Claude Code /
Codex `hooks.json` 的**兼容适配器**，不是插件扩展点——插件应直接监听
`tools/pre-execute` / `tools/post-execute` / `agent/pre-step` / `agent/turning-stopping`
这些同名拦截点。

---

## 更早的事故与教训

- **0.1.2 → 0.1.5**：遗漏 `persona` 的 `text → prefix/suffix` 契约变更，组合在 0.1.5-alpha.2 上
  直接挂载失败；`present` 行也在同一时期丢失。
- **0.1.6-alpha.1**：组合里的 `workflow-worker-thread` 指向**没有 DSH 发布过的包**，preset
  完全挂不上；同时 `tool-ralph` 被**悄悄启用**。两者都被旧版"只比 id"的 drift 检查放过
  （只打印 note、退出 0）。现已由**逐行结构比对（失败即阻断）** + `drift-probe.mjs` 看守。
- **0.7.1 → 0.7.2**：裸 `slots.register` 让 Web GUI 完全起不来（HARNESS "Failed to load
  plugins"）。教训写成规则：客户端座位一律 `ctx.slots.inject`。
- **0.13.0**：preset `order` 写成 `2`（与 `ptc` 相同），注册表按 `(order, id)` 排序，
  实测 `molbio-lab` 被排到**最后**。教训写成规则：order 不得与上游撞号。
- **0.9.1**：DSH 0.1.6-alpha.1 的 preset 组合变更（preset 挂不上）。
- **v20 实测的 npm 发布两个坑**（交互式 2FA 与 `pnpm` 缓存写权限）见
  [workflow.md](workflow.md) 第 3 节。
