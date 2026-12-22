# 真实模型 A/B：on-demand 首轮预取（2026-12-20）

> 状态：**C2（on-demand + `prefetchMode: 'rule'`）大幅缩小了 C 的 step / loader / 成本代价，但按原有 gate 仍不能升为默认；B 仍是默认。**
> 机器可读汇总见 [ab-prefetch-2026-12-20.json](ab-prefetch-2026-12-20.json)，3 臂的原始 suite 文件名也记在其中。

> **后续（2026-12-20 晚）**：默认已改为 0-starter + 精确工具预取；C2（`rule`）保留为可选回滚，不再是默认。
> 见 [default-baseline-2026-12-20.md](default-baseline-2026-12-20.md)。本报告保留当时的旧 gate 判定。

## 结论

同一天重新跑了 3 个配置、每格 full tier 75 题 × 3 次（每格 225 个结果；deepseek-flash / high）：

- **C2（本实验）**：`toolLoading: on-demand` + `guidanceMode: grouped` + `prefetchMode: 'rule'`。
- **C 对照**：同一 on-demand 配置，`prefetchMode: 'off'`。
- **B 对照**：当前默认，`toolLoading: eager` + `guidanceMode: grouped`。

C2 相对于旧 C：loader 调用 **181 → 10**（176 → 9 个 run）、平均 step **3.45 → 2.48**（按题配对差 −0.969，
bootstrap 95% CI −1.178 … −0.764）、整格总费用 **¥3.563 → ¥2.871（−19.4%）**。通过数 219 → 220（+0.44pp，
CI 含 0）。与 B 相比，C2 的平均 step 只高 0.262（CI 0.040 … 0.493），通过数少 2（−0.89pp，CI 含 0），
每个通过结果仍贵约 17.8%，且预取后首轮声明普遍超过旧 30,000 字符预算。**因此 C2 不进默认。**

## 口径

- DSH 0.3.0-rc.2；provider `deepseek-official`；模型 `deepseek-flash`；`reasoningEffort: high`；full 75 题，
  3 repeats，`--jobs 5`；全量 suite 使用 `--skip-preflight`（此前单题 preflight 已通过）。
- 运行顺序：C2 → C → B，连续执行；**本轮没有做拉丁方轮换**，解读小差异时要考虑时段漂移。
- 单题预检：`orientation` 通过；`primer-qc` 通过且工具轨迹是 `primer_tm, primer_check, primer_tm`，
  **没有 `molbio_toolbox` 调用**，确认真实 DSH 的事件预取生效。两个单题探针不计入下表。
- 费用沿用 2026-12-19 报告的空闲时段价：未缓存 input / 1M = ¥1，cacheRead / 1M = ¥0.02，output / 1M = ¥4；
  未计两个单题探针。

## 三臂结果

| 指标（3×75） | C2（prefetch rule） | C（off） | B（eager） |
| --- | ---: | ---: | ---: |
| 通过 | **220/225（97.8%）** | 219/225（97.3%） | **222/225（98.7%）** |
| 平均步骤 / 题 | 2.484 | 3.453 | 2.222 |
| 总步骤 | 559 | 777 | 500 |
| loader 调用 | **10** | 181 | 0 |
| 有 loader 的 run | 9 | 176 | 0 |
| inputTokens | 641,939 | 1,133,677 | 337,030 |
| cacheReadTokens | 13,279,744 | 15,513,472 | 29,443,968 |
| outputTokens | 490,919 | 529,814 | 383,246 |
| totalTokens | 14,412,602 | 17,176,963 | 30,164,244 |
| cacheRead 占比* | 95.39% | 93.19% | 98.87% |
| 空闲价费用（CNY） | ¥2.8712 | ¥3.5632 | ¥2.4589 |
| 每个通过结果（CNY） | ¥0.01305 | ¥0.01627 | ¥0.01108 |
| wall clock 合计 | 620.8 s | 733.9 s | 622.5 s |

\* cacheRead / (cacheRead + inputTokens)，与 12-19 报告一致。

按题的配对 bootstrap（重采样题目，20,000 次；区间为 95% CI）：

| 比较 | 通过差 | 步数差 |
| --- | --- | --- |
| C2 − C | +0.44pp（−3.11 … +4.44） | **−0.969（−1.178 … −0.764）** |
| C2 − B | −0.89pp（−3.56 … +1.33） | **+0.262（+0.040 … +0.493）** |

C2 的 225 个结果中 `tools_ok` 224、`args_ok` 223、`answer_ok` 222；没有 `UNKNOWN_TOOL`。C2 每 3 次全部
通过的题是 70/75（C 72/75、B 72/75）。

## 预取实际做了什么

C2 的 225 个 run 中 181 个调用了隐藏工具；其中 **172 个完全没有调用 loader** 就直接用了这些工具。
预测集合包含实际使用的隐藏组的 run 为 180/225。仍有 9 个 run 调用了 loader（共 10 次）：

- `gel-preview` 3 次都还会加载 `sequence` / `cloning` 之一（另一个辅助组）；
- `multiplex-panel` 2 次仍加载 `bench` / `cloning`；
- `genbank-parse` 加载 `alignment`，`mutagenesis` 和 `sanger-verify` 各加载 `sequence`；
- `crispr-guide` 1 次对已经预取的 `crispr` 再次调 loader，返回 `Already loaded`。

这些是多工具任务仍需辅助组、或模型冗余调用 loader 的残余，不是 58 题预测覆盖的漏项。

## 旧 gate 与预取后的预算

| gate | 本轮 | 判定 |
| --- | --- | --- |
| 成功率不下降 | C2 220/225 vs 同日 B 222/225；差 −0.89pp（CI 含 0） | 点估计 **FAIL** |
| 平均步数增量 ≤1 | +0.262 vs B；+0.084 vs 12-19 重评 A（2.40） | PASS |
| 初始可见声明 ≤30,000 字符 | starter 仍 22,026；但**预取后实际首轮**平均 32,719，53/75 超 30,000，最大 46,260 | 按新口径 **FAIL** |
| 无可见性泄漏 | `UNKNOWN_TOOL` = 0；toolboxes 测试覆盖 | PASS |
| 73 个工具 load 后可达 | 全量测试通过 | PASS |

“初始可见声明”旧 gate 量的是 starter 配置本身（22,026 未变）；但用户消息后的第一轮已经把预取组加进去，
实际首轮上下文中位 34,529、P90 39,714、最大 46,260（description+parameters+loader）。即使只取 top-1，
也有 49/75 超 30,000。要继续 C2，必须先明确这个 gate 是保持、改成预算内预取，还是用新的成本/质量指标替代；
不能拿旧的 22,026 宣称通过。

## 失败与限制

C2 的 5 个失败结果分布在 5 道不同题（`intron-qpcr`、`fasta-tools`、`plasmid-digest`、`contamination-screen`、
`codon-optimize`）；第 1 次全过，后两次各自 2–3 个失败。失败内容主要是模型调用/回答漂移（例如
`plasmid-digest` 没调用 `molbio_restriction_sites`，`contamination-screen` 的结论未写 caveat），
没有 UNKNOWN_TOOL 或预取异常错误。三次重复、单模型、单日且未轮换顺序；不能把 C2−B 的 2 个通过差
当作确定结论。

下一步若继续：先修预取后的预算口径（或做预算内/有选择的预取），再针对残留辅助组和冗余 loader 调用
做小改动，并沿用同一套 full 75×3 与统计 CI；在此之前默认保持 B。
