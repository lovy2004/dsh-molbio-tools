# 维护者文档（Maintainer Notes）

面向插件维护者与贡献者的入口；终端用户请看 [README](../README.md)。
规则、流程、路线与历史各由一份主文档负责，交叉链接而不是互相复制。

## 文档地图

| 文档 | 回答的问题 | 什么时候读 |
| --- | --- | --- |
| [rules.md](rules.md) | 什么**不能**违反？ | 写代码、改 preset、发版本之前 |
| [workflow.md](workflow.md) | 测试、客户端、发布、DSH 升级的机制细节 | 开发、测试、发布时 |
| [change-process.md](change-process.md) | 一次变更该按什么顺序做？ | 每次动手前；不确定该跑什么时 |
| [workflows/README.md](workflows/README.md) | 更新 / 修复 / 适配 / 提交四套工作流怎么做？版本号怎么变？ | 按用户指定的工作流执行时；入口见 [AGENTS.md](../AGENTS.md) |
| [roadmap.md](roadmap.md) | 接下来往哪走、明确不做什么？ | 选题、评估候选时 |
| [history.md](history.md) | 已经发生过什么、教训是什么？ | 想改规则或重新引入旧思路之前 |
| [capability-gap-survey.md](capability-gap-survey.md) | 40 条候选能力的调研与评分 | 评估新功能、查外部来源与不可行原因时 |
| [default-baseline-2026-12-20.md](default-baseline-2026-12-20.md) | 为什么默认是 0-starter + 精确工具预取、如何回滚 | 改默认或做模型对照时 |
| [client-panel.md](client-panel.md) | 浏览器面板的产物格式、服务契约、上限与验证 | 改客户端半或排查面板时 |
| [store-evidence.md](store-evidence.md) | DSH Store 提交的兼容性证据与当前基线 | 上架、更新兼容声明时 |
| [store-preset-exemption.md](store-preset-exemption.md) | 向 DSH Store 说明 preset 容器行与宿主锚点的固定提交材料 | 复核商店预检的两个例外时 |

相关入口：[benchmark/README.md](../benchmark/README.md)（可用性评测）、
[CHANGELOG.md](../CHANGELOG.md)（逐版记录）、[README.md](../README.md)（用户文档）。

---

## 60 秒速览

- **包**：`dsh-molbio-tools`，零依赖 DSH 插件包，**75 个 `molbio_*` 工具**（其中
  `molbio_plot` 一个工具承载 8 种图表）。
- **版本与基线**：根包 1.5.0；DSH 基线 **0.4.1-alpha.2**（全局 npm 安装，验证用 Node v26.12.1；上游 engines 为 `^24.22.3 || >=26.13.1`）；
  面板包 `dsh-molbio-panel` 独立版本线 0.1.25。
- **两条分发渠道**：根包（工具 + 面板）与 `packages/molbio-panel`（只面板），两条独立的 npm 版本线。
- **按需工具箱（当前默认，2026-12-20 起）**：`molbio-lab` 默认使用 0-starter + 精确工具预取（`toolLoading: on-demand`、`initialToolboxes: []`、`guidanceMode: grouped`、`prefetchMode: 'tools'`）；初始只可见 `molbio_toolbox`，用户消息到来时预取最多两个具体工具，loader 仍可补全。旧 B 臂（eager + grouped）与 C2（`prefetchMode: rule`）保留为回滚；程序化 `apply(ctx)` 无参默认仍是 eager+legacy。决策与依据见 [default-baseline-2026-12-20.md](default-baseline-2026-12-20.md)；实现见 `tools/toolboxes.mjs` 与 `tools/toolbox-runtime.mjs`。
- **工具只在专属模式里出现**：bundle 的 `cordis.patch.yml` 只插一行惰性宿主锚点（`molbio-client` →
  `./host.mjs`）；75 个工具由同文件的 preset insert 承载，只在 “Molecular Biology Lab” 模式挂载。
- **图像输出**：19 个画图工具支持 `attach_image`（交给模型看）与 `png_path`（经 `ctx.fs.writeBytes`
  写工作区 PNG，携带会话 `sandboxPolicy`）；详见 [rules.md](rules.md) 第 5 节。
- **测试**：`npm test` 依次跑 `build/check.mjs`、插件与渲染套件、客户端套件、`test:stability`（24 个稳定性回归套件）、`prompt`、`toolboxes`、`prefetch`、`prefetch-tools`、`prefetch-pipeline`、`prefetch-capabilities`、`prefetch-ranker`、`prefetch-heldout`、`prefetch-validation`、`prefetch-report`、`contract`、
  `drift-probe`、`preset-health`、`release`、`benchmark-profile`、benchmark 回归守卫（含 `benchmark-jobs`）与 `bench:offline`。
  完整命令清单见 [workflow.md](workflow.md) 第 1 节。
- **CD**：`.github/workflows/release.yml`——推 `v*` tag 后在被打 tag 的提交上重跑全套、过发布前置检查，
  再用 **OIDC Trusted Publishing** 分开发布两个 npm 条目，并用 `CHANGELOG` 的 `### 新增工具` / `### 修复`
  生成 GitHub Release 正文。**首次发布必须手动做一次**，步骤见 [workflow.md](workflow.md) 第 4 节。
- **benchmark**：`npm run bench` 用真实模型跑 core 档 14 题（`bench:full` 全部 77 题），分
  `tools_ok` / `args_ok` / `answer_ok` 三项判分；`npm run bench:offline` 零成本校验期望值。
  真实模型评测按需（新增/优化工具时），常规门禁与 CI 只跑离线校验。

## 代码结构

根目录的 `.mjs` 模块全部零依赖，按职责分组如下：

| 分组 | 模块 |
| --- | --- |
| 入口、宿主与视图 | `index.mjs`、`host.mjs`、`view.mjs` |
| 基础与格式 | `lib.mjs`、`seqio.mjs`、`genbank.mjs`、`snapgene.mjs`、`sequence-ops.mjs`、`composition.mjs`、`batch.mjs` |
| 引物、克隆与编辑 | `design.mjs`、`taqman.mjs`、`multiplex.mjs`、`cloning.mjs`、`silent-site.mjs`、`crispr.mjs`、`pcr.mjs`、`methylation.mjs`、`thermo.mjs`、`codon.mjs` |
| 比对、系统发育与绘图 | `align.mjs`、`align-post.mjs`、`msa.mjs`、`phylo.mjs`、`logo.mjs`、`dotplot.mjs`、`plasmid.mjs`、`plot.mjs`、`charts.mjs`、`svgio.mjs`、`font-metrics.mjs`、`svgpng.mjs` |
| 蛋白 | `protein.mjs`、`protein-charge.mjs`、`protein-structure.mjs`、`protein-annotate.mjs`、`protein-disorder.mjs` |
| RNA 结构 | `rna-structure.mjs` |
| 测序与质控 | `sanger.mjs`、`sequencing.mjs`、`fastq-qc.mjs`、`fastq-trim.mjs`、`contamination.mjs` |
| 面板与记录 | `structure-preview.mjs`、`structure-render.mjs`、`records.mjs`、`papers.mjs` |


### tools/ 分层（0.32.0 起）

`index.mjs` 只剩 `name` / `inject` / `Config` / `apply`。工具与共享层在 `tools/`：

| 层 | 模块 |
| --- | --- |
| 领域模块（也是 toolbox 边界） | `sequence.mjs`、`primers.mjs`、`plasmids.mjs`、`cloning.mjs`、`sequencing.mjs`、`protein.mjs`、`alignment.mjs`、`crispr.mjs`、`records.mjs`、`bench.mjs` |
| 共享层（只向下依赖） | `toolkit.mjs`（define/校验/图片参数）、`workspace.mjs`（ctx.fs 读写）、`picture.mjs`（writeSvgFile/withPictureOutputs）、`cards.mjs`、`vector.mjs`、`prefetch.mjs`（首轮预取公开门面）与 `prefetch/`（`normalize.mjs` / `vocab.mjs` / `semantics.mjs` / `capabilities.mjs` / `pipeline.mjs`：归一化 → 分句/否定 → 命中与概念 → 消歧 → BM25 能力检索 → 门控融合 → 排序 → 预算；`ranker.mjs` / `ranker-model.mjs` 是离线学习式 reranker 实验，当前未接入默认路径） |
| 有序注册与 toolbox | `registry.mjs`（唯一有序 manifest）、`toolboxes.mjs`（元数据、STARTER_TOOL_NAMES、Config）、`toolbox-runtime.mjs`（on-demand 掩码/loader/恢复提示/首轮预取） |

`prompt.mjs` 同时导出 `PROMPT_SECTION`（eager 旧文本，5,959 字符）与 `ON_DEMAND_PROMPT_SECTION`
（只留 hard rules + conventions）。on-demand 的 Route-by-question 文本在 10 个 toolbox.guidance
（`MCP_SERVERS` 槽；`text(visibleNames)` 仅在整组可见时返回固定原文，部分可见/无可见成员均为空，保证预取/加载不改写已渲染的提示段）；loader 目录在 `molbio_toolbox.guidance`。
on-demand 仍注册全部 75 个工具（+ loader），用 per-agent deny 掩码控制可见性；
`test/toolboxes.mjs` 断言 75 个工具的声明载荷为 142,078 字符，`test/prompt.mjs` 看守提示面预算。

其它目录与生成物：

```text
dsh-molbio-tools/
├── build/            # 浏览器半源码与打包器、发布前置检查、发布说明生成
├── lib/client.js     # 客户端产物（exports["./client"]，由 npm run build:client 生成）
├── packages/molbio-panel/ # 面板专用包（只面板、不带工具）
├── preset/molbio-lab/     # agent.cordis.yml（行清单，手改这里）与 preset.yml
├── cordis.patch.yml       # 唯一 bundle patch（生成物：client 锚点 insert + preset insert）
├── benchmark/        # tasks/*.json、判分器、verifications、headless profile 推导
├── test/             # smoke + 渲染/客户端/契约/漂移/发布/benchmark 守卫
├── docs/             # 本文档目录；当前文档索引见上表
├── .github/workflows/ # test.yml（CI，双平台）与 release.yml（CD）
└── README.md / CHANGELOG.md / package.json
```

## 文档维护约定

- `docs/` 只保留当前有效的文档；过时的施工计划、探索稿和重复的提交材料不留在目录里。
- 新增或删除文档时同步更新上表与 README 的文档入口；被删除文档的有效结论并入 roadmap、history、CHANGELOG 或保留文档。
- 改工具数、benchmark 题数或基线时，按 [workflow.md](workflow.md) 跑 `build/check.mjs --strict`，
  并更新所有由守卫检查的数字。

---

## 与官方插件规范的一致性

本插件受“零依赖、随 preset 分发”约束，注册**裸工具定义**（无法 import `defineTool`），
因此自行实现了官方约定中的等价行为的逐项对照，以及三处**已标注的合理偏差**——
见 [rules.md](rules.md) 第 7 节。
