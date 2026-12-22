# 工具级预取器与 0-starter 离线回放（2026-12-20）

> 状态：`prefetchMode: 'tools'` 已接入 on-demand 运行时；`initialToolboxes: []` + `prefetchMode: 'tools'`
> 自 **2026-12-20 晚**起是 `molbio-lab` 的**默认**配置。真实模型 full 75×3 见
> [ab-tools-2026-12-20.md](ab-tools-2026-12-20.md)（两臂各 221/225；旧 gate 未过，后来按预算优先的决定迁移）。
> 实现在 [`tools/prefetch.mjs`](../tools/prefetch.mjs) 与 [`tools/toolbox-runtime.mjs`](../tools/toolbox-runtime.mjs)；
> 回放入口是 [`test/prefetch-tools.mjs`](../test/prefetch-tools.mjs)。

## 实现

- 现有组级 `scoreToolboxes` / `predictToolboxes` 和 `prefetchMode: 'rule'` 保持不变。
- 新增 `scoreTools(text)` / `predictTools(text, {limit, minScore})`：纯函数，按中英文线索给 73 个
  `molbio_*` 工具打分，返回具体工具名；默认 `TOOL_PREFETCH_MIN_SCORE = 5`、`TOOL_PREFETCH_DEFAULT_LIMIT = 2`。
- `prefetchMode: 'tools'` 在直接用户消息进入 inbox、下一个 ToolStep 被捕获之前调用 `predictTools` 的 top-2，
  只揭示这两个具体工具。新增的 `revealToolNames` 只加 `visible`，**不**把整组加进 `loaded`；之后呼叫
  `molbio_toolbox` 仍会正常补全该组。
- **0-starter** 配置：`toolLoading: 'on-demand'`, `initialToolboxes: []`, `prefetchMode: 'tools'`。初始只有
  `molbio_toolbox`（loader，668 字符），14 个 starter 同样保持隐藏。恢复 / fork 回到该初始可见集；
  loader guidance 不再声称 starter 可见。
- 该 0-starter 配置自 2026-12-20 晚起成为 `molbio-lab` 默认；旧 `toolLoading: 'eager'`（B）仍是可回滚配置。

## 75 题离线回放

### 保留 starter 的对照

`predictTools` 独立对 73 个工具取 top-2：**73/73** 个非空 `expect_tools` 集合被覆盖，69/73 的 top-1 是
期望工具之一；99 个预测、22 个额外。

若保留 starter，先用现有组级 `predictToolboxes` 的 top-2 门控候选组，再只在该组的隐藏工具中取
`scoreTools` 的 top-2：**58/58** 个有隐藏期望的任务覆盖，70 个隐藏工具预测（61 个期望 + 7 个额外 +
2 个支持工具）。

### 0-starter + 精确工具预取

直接使用 `predictTools(task.instruction)` 的 top-2，初始声明为 loader 668 字符加上最多两个具体工具：

- 有 `expect_tools` 的 73 题中 **73/73** 的完整期望集合都在 top-2 内（top-1 命中 69/73）；
- 75 题共 100 个预测（73 题期望合计 77 个工具），其中 23 个超出期望；
- 首轮声明均值 **3,451** 字符，中位 3,025，P90 6,315，最大 **7,466**，**0/75 超 30,000**。

| 首轮声明（description+parameters+loader） | 当前组级 | 保留 starter，组级门控 + 工具级 | 0-starter + 工具级 |
| --- | ---: | ---: | ---: |
| 均值 | 32,719 | 24,224 | **3,451** |
| 中位 | 34,529 | 23,907 | **3,025** |
| P90 | 39,714 | 27,673 | **6,315** |
| 最大 | 46,260 | 28,460 | **7,466** |
| 超过 30,000 的题 | 53 / 75 | 0 / 75 | **0 / 75** |

### 注意事项

- 这是同一个 75 题开发集上的离线回放：线索表仍是针对这些题审校的，不是 held-out 准确率。
  `expect_tools` 也没有列全实际解题需要的辅助工具。0/75 超预算证明预算空间足够，不证明模型成功率。
- 2 道无 `expect_tools` 的 restraint 题中，`restraint-simple-math` 会预取到 `molbio_lab_math`，另一题为空。
  当前 C2 的 starter 中 `molbio_lab_math` 本来就可见且该题通过；随后真实测试里这题在 ST/ZT 也都
  3/3 通过（但仍应继续观察）。
- 运行时 `prefetchMode: 'tools'` 使用原始 73 工具 top-2，不做组级门控；上表第二列是另行统计的
  保留-starter 对照，不是这次新增的运行时模式。
- 随后的真实模型 full 75×3 见 [ab-tools-2026-12-20.md](ab-tools-2026-12-20.md)：ST 与 ZT 均 221/225，
  低于同日 B 的 222/225，按旧 gate 未过；后来团队接受该取舍并把 0-starter 设为默认。
  UNKNOWN_TOOL 为 0，所有失败都在正确工具调用之后。

运行：`node test/prefetch-tools.mjs` 和 `node test/toolboxes.mjs`（都已纳入 `npm test`）。
