# 默认基线决定：0-starter + 精确工具预取（2026-12-20）

> 状态：**自 2026-12-20 起，`molbio-lab` 默认基线改为 0-starter + `prefetchMode: 'tools'`。** 旧的 B 臂（eager + grouped）和 C2（on-demand + `prefetchMode:'rule'`）保留为可回滚配置。

## 决定的配置

```yaml
toolLoading: on-demand
initialToolboxes: []
guidanceMode: grouped
prefetchMode: tools
```

初始只有 `molbio_toolbox`（loader，668 字符）。直接用户消息进入 inbox 后、下一步 ToolStep 被捕获前，
`predictTools()` 取 top-2 具体工具，作为单个工具加入可见集（不把整组标成 loaded）；未命中的路径仍可调用
loader。具体实现见 [`tools/toolbox-runtime.mjs`](../tools/toolbox-runtime.mjs) 与 [`tools/prefetch.mjs`](../tools/prefetch.mjs)。

## 依据

真实模型 full 75×3（deepseek-flash / high / jobs 5，2026-12-20；B/C2 为同日早先数据，未重测）：

| 指标 | B（旧默认） | C2 | 0-starter+tools（新默认） |
| --- | ---: | ---: | ---: |
| 通过 | 222/225 | 220/225 | **221/225** |
| 平均步骤 | 2.222 | 2.484 | **2.324** |
| loader 调用 | 0 | 10 | **36** |
| 首轮声明均值 / 最大 | — | 32,719 / 46,260 | **3,451 / 7,466** |
| 费用（CNY，空闲价） | ¥2.4589 | ¥2.8712 | **¥2.6796** |

- 相对旧 B：通过数 221 vs 222（−0.44pp，95% CI −2.22…+1.33），平均步数 +0.102（CI 含 0），费用 +9.0%。
  团队接受 +9% 费用，并将 −0.44pp 视为波动。
- 相对 C2：通过数 +1、平均步数 −0.160、费用 −6.7%；首轮声明低近一个数量级。
- 失败项逐条复盘见 [ab-tools-failure-analysis-2026-12-20.md](ab-tools-failure-analysis-2026-12-20.md)：
  两个新臂 8 个失败中没有预取漏召、工具选错或工具内部报错；2 个是模型抄错 `sequence` 参数，
  其余是 `present` 后短收尾、answer 正则过窄和 `crispr-cas13` 的评测参数口径问题。

这是一次产品取舍决定，**不是旧 gate 的成功率条目通过**：旧 gate 按点估计失败，决定接受非劣效
判读（CI 含 0）和费用上升。以后引用该结果时须保留这个限定。

## 回滚

- 旧默认 B（eager + grouped）：`toolLoading: eager` + `guidanceMode: grouped`。
- C2（on-demand + 组级预取）：`toolLoading: on-demand` + `initialToolboxes: ['starter']` + `prefetchMode: 'rule'`。
- starter+工具：`toolLoading: on-demand` + `initialToolboxes: ['starter']` + `prefetchMode: 'tools'`。
- `validateConfig(undefined)`（程序化 `apply(ctx)` 无 config）仍是原有 eager+legacy 兼容默认；这里改的是
  `molbio-lab` 预设的默认以及由它派生的 benchmark profile。

## 守卫与后续开发

- `preset/molbio-lab/agent.cordis.yml` 是默认配置唯一来源；`cordis.patch.yml` 由 `node build/preset-patch.mjs` 生成。
- `benchmark/profile.mjs` 从预设派生 `molbio-bench` profile；`test/benchmark-profile.mjs` 现在断言该预设置的这四个
  字段是上述 0-starter 值，防止默认被无意改回。
- 后续功能/参数/提示词改动先沿用当前 benchmark 的 full 75×3 口径和已有基线；改动前应重新评估上述
  已知判分误伤（`present` 后的 final 提取、`restraint-clarify` 的词表/长度、`crispr-cas13` 的断言参数）
  以免把评分噪声当成能力回归。
