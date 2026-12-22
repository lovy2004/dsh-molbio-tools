# 首轮预取：离线规则预测器回放（2026-12-20）

> 状态：**离线预测器与 75 题回放已完成；现已接入 on-demand 的 `prefetchMode: 'rule'`。**
> 2026-12-20 晚起默认是 0-starter + `tools`（[default-baseline-2026-12-20.md](default-baseline-2026-12-20.md)）；`rule` 层保留可选。
> 实现在 [`tools/prefetch.mjs`](../tools/prefetch.mjs)，测试与回放入口是 [`test/prefetch.mjs`](../test/prefetch.mjs)。

## 问题与方案

on-demand C 的额外 step 主要来自“先调 `molbio_toolbox`，下一步才能调目标工具”。本轮验证一个
**零模型调用、零额外 step 的规则预取**：根据用户消息文本，在第一步的 ToolStep 被捕获之前预测
可能需要的 toolbox。本文只记录接入运行时的离线阶段；后来已接入 on-demand 的 opt-in
`prefetchMode: 'rule'`（用户消息进入 `agent/inbox/inserted` 时、下一步 ToolStep 捕获前调用预测器；
默认 off）。真实模型结果见 [ab-prefetch-2026-12-20.md](ab-prefetch-2026-12-20.md)。

- 输入：任务 `instruction` 文本（规范化后最多 32,000 字符）。
- 输出：按分数排序的最多 2 个 toolbox id；单个组达到 `PREFETCH_MIN_SCORE = 4` 才会返回。
- 规则：每组的英文词按 ASCII 词边界匹配，中文按子串匹配；以能力词为主，且避开 starter 已有的
  `reverse complement`、普通 `qPCR Ct`、单次 read alignment、`qPCR primer pair` 等。
- 关键例子：`TaqMan`→primers，`SnapGene` / `.dna`→plasmids，`batch summary`→alignment，
  `multiple sequence alignment`→alignment，`Cas12a`→crispr，`PubMed / literature`→records。

## 75 题回放（开发集）

数据：`benchmark/tasks/*.json` 的全部 75 题。期望的非 starter 组由该题的 `expect_tools` 减去
`STARTER_TOOL_NAMES`，再映射到 toolbox。58 题的期望落在一个隐藏组；其余 17 题没有期望的非
starter 工具（15 题只用 starter，2 题无 `expect_tools`）。

| 指标 | 结果 |
| --- | ---: |
| 需要隐藏组的题 | 58 |
| 期望隐藏组出现在预测中 | 58 / 58 |
| 期望隐藏组排第一 | 58 / 58 |
| 预测里的额外组（按 `expect_tools` 严格口径） | 7 个，发生在 7 题 |
| 无隐藏期望的同 17 题中发生预取 | 2 / 17 |
| 每个隐藏组的覆盖 | 10 组均为满覆盖 |

额外组是：`plasmid-digest`、`gel-preview`、`crispr-guide`、`batch-analysis` 各加 `plasmids`，
`lab-notebook` 加 `cloning`，`literature-library` 与 `literature-search` 各加 `crispr`。其中 4 个
`plasmids` 额外组也出现在 C 的实际加载记录里（读取 `.dna` / `.gb` 文件是合理辅助动作），所以
“strict extra”不等于全是浪费。无隐藏期望却发生预取的 2 题是 `plasmid-single-cutter` 和
`methylation-block`，两者都由 `.dna` 触发 `plasmids`，C 实际也加载过该组。

### 与 post-gating C 的实际加载记录对照（事后分析）

把同一预测应用到 [A/B 报告中](ab-on-demand-2026-12-19.md) 的 3 次 post-gating C full 运行（225 个 run，
其中 178 个调用过 loader，共 222 次组加载）：

| 指标 | 结果 |
| --- | ---: |
| 有加载的 run 中，预测至少命中一个实际加载组 | 178 / 178 |
| 有加载的 run 中，预测覆盖全部实际加载组 | 152 / 178 |
| 实际加载的组被预测覆盖 | 187 / 222 |

这是**离线代理指标**，不是预取后的模型成绩——预取会改变模型看到的首步工具列表；运行时接入后的
真实 75×3 结果见 [ab-prefetch-2026-12-20.md](ab-prefetch-2026-12-20.md)。

## 口径限制（必须记住）

这 75 条 benchmark 提示同时是规则词表的开发依据，**不是 held-out 测试集**。58/58 只证明词表
能覆盖项目自己的 benchmark，不能当作真实用户的准确率或成功率。真实模型 C2 已跑完（见上）；
该报告写于 2026-12-20 白天；当晚默认已迁到 0-starter + `tools`。
