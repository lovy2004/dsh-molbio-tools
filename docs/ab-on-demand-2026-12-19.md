# 真实模型 A/B：molbio 按需工具箱（2026-12-19）

> 状态：**实验完成；C（on-demand）未过验收门槛，不设为默认。** molbio-lab 的默认从 C 改为 B
> （eager，全 73 工具可见，Route-by-question 拆为 `MCP_SERVERS` 组级 guidance）。
> 聚合结果见 [ab-on-demand-2026-12-19.json](ab-on-demand-2026-12-19.json)。

## 结论

三臂、同模型、full tier 75 题、每格 3 次重复（每臂 225 个结果，共 675 个 task 结果）。

| 臂 | 配置 | 结果 |
| --- | --- | --- |
| **A** 现状 | `toolLoading: eager` + `guidanceMode: legacy`：原 5,987 字 `tool:molbio`（order 110），73 工具 | 222/225 · **98.7%** · 平均 2.40 步 · 32.82M total tokens |
| **B** 只搬 guidance | `eager` + `grouped`：全局段 2,587 字，Route 拆成 10 个 `MCP_SERVERS` guidance（全组可见），73 工具，无 loader | 223/225 · **99.1%** · 平均 2.28 步 · 30.87M total tokens |
| **C** on-demand | `toolLoading: on-demand`：14 starter + `molbio_toolbox`，其余组按 agent deny 掩码隐藏，guidance 全组可见才渲染 | 213/225 · **94.7%** · 平均 3.80 步 · 18.44M total tokens |

C 与 A 相比：**成功率 −4.0pp**（98.7% → 94.7%）、**平均步数 +1.39**（2.40 → 3.80）、总 token **−43.8%**、
平均 wall clock 214 → 252 s。**但它只是 totalTokens 少 43.8%；按 DeepSeek 官方分项价复算，实际费用反而比 A 高 36.1%**（见下）。
按计划的两条 gate 仍都不达标，所以 C **没有** 成为默认。
B 与 A 相比：成功率 +0.4pp、平均步数 −0.13、总 token −5.9%；在噪声范围内，未观察到退化，
而且它对上了已确认的 guidance 槽位决定（`MCP_SERVERS` 3100），因此把 B 作为新默认，A 保留为一键回滚。

## 实验设置

- Harness：DSH **0.3.0-rc.2**（全局 npm 安装）；provider `deepseek-official`，model `deepseek-flash`；
  request/header 显示 `reasoningEffort: high`、`maxTokens: 256000`、`contextWindow: 1048576`。
  三臂相同（同一 profile `molbio-bench`，只改 `tool-molbio` 行的 config）。
- 题集：**full tier 75 题**，不筛 core。每臂 3 次重复；run 顺序轮换以减小时段偏差：
  rep1 = A→B→C、rep2 = B→C→A、rep3 = C→A→B。
- 每臂每次 `node benchmark/run.mjs --model --tier full --jobs 5 --skip-preflight`；结果按题（task id）配对。
- 原始报告是 `benchmark/reports/`（gitignored）里本轮的 9 份 `*-suite.json`；
  聚合数字与逐题 pass/steps 在 [ab-on-demand-2026-12-19.json](ab-on-demand-2026-12-19.json)。
  `totalTokens` = input + output + cacheRead + cacheWrite（cache write 为 0）。

### 三臂配置（molbio-bench profile 的 `tool-molbio.config`）

```yaml
# A
config: { toolLoading: eager, guidanceMode: legacy }
# B
config: { toolLoading: eager, guidanceMode: grouped }
# C
config: { toolLoading: on-demand, guidanceMode: grouped }
```

C 的 starter 是 14 个 core-tier 工具；初始可见声明（含 loader）**22,026 字符**，低于 30,000 预算。
C 首次加载生效于**下一次模型步骤**：`molbio_toolbox` 返回文案明确说明，且 `molbio_toolbox` 已在测试中断言。

## 主要指标

| 指标 | A（eager · legacy） | B（eager · grouped） | C（on-demand） |
| --- | ---: | ---: | ---: |
| 结果数（3×75） | 225 | 225 | 225 |
| 通过 | 222 / 225（98.7%） | 223 / 225（99.1%） | 213 / 225（94.7%） |
| 三次全过的题 | 72 / 75 | 73 / 75 | 67 / 75 |
| tools_ok / args_ok / answer_ok | 225 / 224 / 222 | 225 / 224 / 224 | 223 / 218 / 219 |
| 总步骤（tool calls） | 541 | 512 | 854 |
| 平均步数 / 题 | 2.40 | 2.28 | 3.80 |
| inputTokens（未缓存） | 369,820 | 358,889 | 1,227,860 |
| outputTokens | 450,738 | 387,347 | 567,013 |
| cacheReadTokens | 31,999,232 | 30,123,008 | 16,641,792 |
| totalTokens | 32,819,790 | 30,869,244 | 18,436,665 |
| 平均 tokens / 题 | 145,866 | 137,197 | 81,941 |
| cacheRead 占比 | 98.86% | 98.82% | 93.13% |
| 平均 wall / suite | 214 s | 194 s | 252 s |
| `molbio_toolbox` 调用 | 0 | 0 | 192（181/225 runs 有 load；11 runs 多次 load） |
| load error / already_loaded | 0 / 0 | 0 / 0 | 0 / 0 |
| 假 load（加载后该组无工具调用） | 0 | 0 | 3 / 192（1.6%） |
| UNKNOWN_TOOL | 0 | 0 | **0** |
| tool 结果 error | 11 | 5 | 7 |

每臂的 3 次 suite 通过数：A = 74, 75, 73；B = 75, 75, 73；C = 71, 69, 73。
每臂的 3 次 suite wall（秒）：A = 206, 204, 232；B = 178, 197, 208；C = 236, 258, 263。

### 配对分析（75 题为一对，不把 225 次结果当独立样本）

- **成功率差 C−A**：平均 −0.040（−4.0pp）；bootstrap 95% CI **−8.0pp … −0.9pp**（按题重采样）；
  7 题 C 比 A 差，1 题 C 比 A 好。
- **平均步数差 C−A**：+1.39；bootstrap 95% CI **+1.11 … +1.70**；62 题步数变多，3 题变少，10 题相同。
  逐题差最大 +5.33、最小 −2.33。
- **token**：C 比 A 的 `totalTokens` **−43.8%**；其中 inputTokens +232%（暴露未缓存的首轮）、
  cacheReadTokens −48.0%、outputTokens +25.8%。cacheRead 占比 98.86% → 93.13%（加载/提示变化打破了一部分前缀缓存）。
- **B−A**：成功率 +0.4pp、平均步数 −0.13、totalTokens −5.9%；未见退化，但只是小样本上的中性差异。
- 只看 **core tier**：A/B 都是 42/42；C 是 40/42（−4.8pp），core 步数 69 → 93（+0.57）。
  只看 full tier 的 58 道“需要 starter 之外工具”的题（×3 次）：A 171/174、B 172/174、C 164/174；
  11 道纯 starter 题（×3 次）：A/B 51/51、C 49/51。

### 验收 gate（计划 §6 / 04 §3）

| Gate | 实测 | 结论 |
| --- | --- | --- |
| 初始可见声明 ≤30,000 字符 | C = **22,026** | PASS |
| 成功率不下降 | 98.7% → 94.7%（−4.0pp；CI 不含 0） | **FAIL** |
| 平均步数增量 ≤1 | +1.39（CI 1.11–1.70） | **FAIL** |
| 无可见性泄漏 | 单测覆盖 mask；C 0 个 UNKNOWN_TOOL、0 个 load error | PASS（按单测+日志） |
| 73 工具 load 后可达 | `test/toolboxes.mjs` 全加载后 73/73 可见 | PASS |
| 成本（只上报，不作 gate） | totalTokens −43.8%；**官方价费用 +36.1%** | 记录（见下） |

**因此本轮不把 on-demand 设为默认。** 已把预设的 `tool-molbio.config` 改为 B 臂：
`toolLoading: eager` + `guidanceMode: grouped`；`guidanceMode: legacy` 保留 A 的一键回滚，
`toolLoading: on-demand` 仍完整可用（starter、loader、掩码、guidance 门控、resume 提示、测试均在），
等改好后再用同一套 A/B 复评。

## 按官方价格算的实际费用（补算）

价格为 DeepSeek 官方 deepseek-flash 现价（2026-12-19 查）：输入缓存命中 0.02 元/百万 tokens（高峰 0.04）、
缓存未命中 1 元/百万（高峰 2）、输出 4 元/百万（高峰 8）。本次是周六晚，全部是空闲时段价；
高峰价是同比例 ×2，所以三臂的相对结论不变。来源：https://api-docs.deepseek.com/zh-cn/quick_start/pricing/ 。

| 臂 | 缓存命中费 | 未命中输入费 | 输出费 | 合计（CNY） | 每通过一题 | 每百万 total token 有效价 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 0.6400 | 0.3698 | 1.8030 | **2.8128** | 0.01267 | 0.0857 |
| B | 0.6025 | 0.3589 | 1.5494 | **2.5107** | 0.01126 | 0.0813 |
| C | 0.3328 | 1.2279 | 2.2681 | **3.8287** | 0.01798 | 0.2077 |

C 比 A 贵 **+36.1%**（每个通过结果贵 +41.9%），比 B 贵 +52.5%；B 比 A 便宜 10.7%。
C 的 totalTokens 少了 14.38M（−43.8%），但构成变了：cacheRead 少 15.36M（省 0.307 元），
未命中输入多 0.858M（多 0.858 元）、output 多 0.116M（多 0.465 元）→ 净多 1.016 元。
缓存命中价只有未命中价的 1/50，output 是未命中价的 4 倍；所以“总 token 少”不等于“更便宜”。
**按当前官方价格，C 没有成本优势；B 才是三臂中更便宜的。**
## C 的 load 与失败观察

C 的 192 次 `molbio_toolbox` 调用全部成功，**没有**未知工具箱、无坏参数、无 already_loaded 文案，也没有一次
`UNKNOWN_TOOL`（说明“下一步才生效”的提示和 `deny` 掩码正常工作）。按组计数：

| toolbox | 次数 | toolbox | 次数 |
| --- | ---: | --- | ---: |
| sequence | 40 | sequencing | 40 |
| protein | 29 | plasmids | 24 |
| cloning | 22 | primers | 22 |
| bench | 22 | alignment | 19 |
| records | 10 | crispr | 9 |

3 次假 load（加载的组之后没有被调用）分别是 C1 `plasmid-single-cutter` 加载 sequence 后直接作答、
C2 `chart-heatmap` 先加载 bench 又去加载 sequencing、C3 `batch-analysis` 先加载 plasmids 后改加载 alignment。

C 比 A 差的 7 题（A→C 的三次通过数）：`protein-charge` 3→0、`hydropathy` 2→1、
`fasta-tools` 3→1、`codon-optimize` 3→2、`enzyme-catalog` 3→2、`gc-cpg-islands` 3→2、
`region-extract` 3→2；C 比 A 好的只有 `chart-box-plot` 2→3。代表性原因：

- `protein-charge` 的 3 次 C 都主动传了 `steps: 141`（0.1 pH，模型在 reasoning 里明确权衡过 default 29）；
  A/B 用默认 29 → assertion 期望 `29 points` 的 A 通过。这是**过严的默认参数断言**暴露出的行为差异，不是算错。
- `hydropathy` 的 C 2 次用了 window 19（期望 window 9），`fasta-tools` 的 C 2 次最终回答漏了要求的计数数字。
- 纯 starter 的 `enzyme-catalog` C1 直接凭知识作答（未调用 `molbio_enzyme_lookup`），`gc-cpg-islands` C2 读错了岛自身 GC。
  这两题在 C 的初始状态里所在组只是**部分可见**：按当前门控，`text(visibleNames)` 返回空字符串，
  于是 starter 工具也看不到本组的 Route 提示。**这是下一轮最值得先改的设计**（按可见工具名过滤文案，而不是全组不可见就整段隐藏）。

## 下一步（建议）

1. C 的主要问题不在 loader，而在引导被门控掉与模型对默认参数/步骤的选择；
   先做 `text(visibleNames)` 的**按可见工具名过滤**，再重跑 C（可只跑 full tier 3 次；其余配置不变）。
2. 当前默认 B 保留；若 C 后续过 gate，再把预设切回 `toolLoading: on-demand`。
3. 不需要改 14 个 starter 的名单（本轮就是按已定的 core 样本跑的）；
   如果继续调 starter，要先看真实使用数据，并仍满足 30,000 字符的初始声明预算。

## 复现

1. 用 `Config` 的 `toolLoading` / `guidanceMode` 把 `molbio-bench` profile 的 `tool-molbio.config` 设成对应臂（三行 YAML，见上）。
2. `node benchmark/run.mjs --model --tier full --jobs 5`（本次为了省掉每 suite 一次的 preflight token，用了 `--skip-preflight`）。
3. 读 `benchmark/reports/*-suite.json` 的 `results[].passed / toolCalls / toolResults / usage`，按 `id` 三臂配对；
   聚合字段在 [ab-on-demand-2026-12-19.json](ab-on-demand-2026-12-19.json)。
   注意：本轮需要用 `DEEPSEEK_API_KEY`；本机沙箱的 credential 自动装配不生效，实验脚本从 `$DSH_HOME/.credentials.yaml` 读 key 注入子进程。
