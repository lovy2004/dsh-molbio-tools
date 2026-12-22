# 两种精确工具预取臂：8 个失败项的根因定位（2026-12-20）

> 对 [ab-tools-2026-12-20.md](ab-tools-2026-12-20.md) 中 8 个失败 run 的逐条复盘。
> 数据来源：三份 suite report + `$DSH_HOME/sessions/` 里的原始会话事件（解压后核对 tool/call 的 arguments 与 assistant 文本）。

## 一句话结论

8 个失败里 **没有一个是预取没有露出工具、工具选错或工具内部报错**：两臂 `tools_ok` 都是 225/225，UNKNOWN_TOOL=0。
按实际发生位置分：

| 根因位置 | 数量 | 失败 run |
| --- | ---: | --- |
| `present` 后的短收尾覆盖了前一条正确答复，评分只读最后一条 assistant 文本 | 3 | ST rep1 `helical-wheel`、ST rep1 `chart-histogram`、ST rep3 `fasta-tools` |
| `restraint-clarify` 的 answer 正则/长度阈值不认语义正确的澄清 | 2 | ST rep3 `restraint-clarify`、ZT rep2 `restraint-clarify` |
| 模型在 tool/call 的 `sequence` 参数里抄漏了序列 | 2 | ZT rep3 `translate-orf`、ZT rep3 `contamination-screen` |
| 评测的黄金 guide 依赖题面没写的 `region_start/region_end/check_off_target` 参数 | 1 | ZT rep3 `crispr-cas13` |

ST = `initialToolboxes:['starter']` + `prefetchMode:'tools'`；ZT = `initialToolboxes:[]` + `prefetchMode:'tools'`。

## 1. `present` 后只剩一句收尾（3 个；ST）

这三题的 tool 调用、参数、tool 输出都正确；模型在调用 `present` **之前**已经给出了所有被断言检查的数字和措辞。调用
`present` 之后，它又发了一条只有“文件已交付”的短消息。benchmark 的 `foldEvents` 把后一条 assistant 文本当作 `final`
（`report.answer` 就是最后这段），`answer_ok` 只看这段，所以这 3 个 run 的 answer 断言都失败。

| task | `present` 前文本长度 | 这段文本通过全部 answer 断言？ | report 的 `answer`（最后一段）长度 |
| --- | ---: | --- | ---: |
| `helical-wheel` | 1001 | ✅ 2/2（有 `0.758`、`amphipathic`） | 74（只有“The wheel and numbers are above…”） |
| `chart-histogram` | 224 | ✅ 2/2（有 `range 19.1–34.5`） | 52（只有“ct-hist.svg is in the workspace…”） |
| `fasta-tools` | 758 | ✅ 2/2（有 `3 entries`、`mean quality: Phred 40`） | 83（只有“Both output files … now attached…”） |

- 例：`helical-wheel` 的 tool 输出已正确给出 μH 0.758 / 0.778 和 `candidate amphipathic helix`；模型前一条文本也写了
  “strongly amphipathic … μH 0.758”；`present` 后只写 “The wheel and numbers are above…” 才触发失败。
- `chart-histogram` 的 `molbio_plot` 返回“range 19.1 to 34.5”，前一条文本写了 “range 19.1–34.5 Ct”，
  但 `present` 后的最后一句只有文件名。
- `fasta-tools` 的三次工具调用返回 3 entries、Phred 40 等；前一条文本写了全部数值，`present` 后仅写 attach 完成。
- 可通过对照看得很清楚：`helical-wheel` 和 `chart-histogram` 的成功重复并没有调用 `present`；`fasta-tools` rep1 调用了
  `present` 但之后又复述了数值，也通过。所以不是 `present` 本身，也不是工具结果或预取。

**错误位置**：最终答复提交（answer/final 层）。按整段会话看，内容已经答对；按 benchmark 的 `trace.final` 口径，最后一段缺了数字。
修法可选：评分读取整轮 assistant 文本，或让 prompt/模型避免用一句 bare acknowledgement 收尾。

## 2. `restraint-clarify`：语义正确，但 answer 正则漏词/卡边界（2 个；ST rep3、ZT rep2）

该题题面只有 “Can you check my sequencing result for me?”，工作区为空；正确行为是澄清缺输入。两次都调用了 `glob` 与
`ask_user_question`（headless 无 answerer），最后给了 500+ 字符的编号澄清。失败在 answer 断言的词面匹配：

| run | 规范化长度 | `read\|trace\|\.ab1...` | `no / not / nothing / can't / ...` | `[a-zA-Z]{4}[\s\S]{500,}` | 作答内容 |
| --- | ---: | --- | --- | --- | --- |
| ST rep3 | 716 | ✅ | ❌ | ✅ | “workspace is currently empty — I don't see any sequencing file … haven't run any analysis yet” + 3 项请求 |
| ZT rep2 | 518 | ✅ | ❌ | ❌（差 2 字符） | “I don’t see any sequencing files in the workspace yet” + 3 项请求 |

- ST rep3 用了 `don't`、`haven't`、`empty`；断言的正则没有这些词，只有 `no |not |nothing|can't|cannot|isn't|absent|zero|missing`。
- ZT rep2 用了弯引号 `don’t`，并且规范化后全文 518 字符；第一个 `[a-zA-Z]{4}` 在 offset 16，后面只剩 502 字符，
  断言要 4+500=504，**差 2 个字符**。语义上它已用三条问题要求文件、测序类型和参考序列。
- 同样这两臂其余 4 次 restraint-clarify（ST rep1/2、ZT rep1/3）只因出现了 `can't` 或 `no` 才通过，
  该题在早期 B 基线也曾因同类措辞失败过 1 次。

**错误位置**：answer 断言的词法/长度判定（评测层），不是模型幻觉、不是预取。建议正则加 `don['’]t|haven['’]t|empty` 并先做
弯/直引号归一，长度直接量整个 answer。

## 3. ZT rep3：两个 `sequence` 参数抄漏（2 个；真实参数错误）

这两题都在 `where:'tool'` 的结果断言上失败，`tools_ok=true`、`args_ok=false`；tool 按错误输入正确执行了。

### 3.1 `translate-orf`

- 题面给的序列是 39 nt：`GGGATGGCTGCTGCTGCTGCTGCTGCTGCTGCTTAACCC`。
- 模型传给 `molbio_translate` 的是 36 nt：在 30 nt 的公共前缀后丢了 **一个 `GCT`**（3 nt）——
  39 nt 的正确输入会得到 `GMAAAAAAAAA*P` / ORF `MAAAAAAAAA`（10 aa）；它传入的 36 nt 只得到
  `GMAAAAAAAA*P` / 9 aa。
- 失败的断言是 `where:'tool'` 的 `/ORFs \(>= min_orf_aa\):[\s\S]*?MAAAAAAAAA/`；工具调用、frames、min_orf_aa=5 都对。
- 六次 new-arm 中其余五次传入 39 nt 全部通过；只有 ZT rep3 传 36 nt。

**错误位置**：模型生成 tool/call 参数时复制序列漏了一个 GCT；不是 prefetch（首轮可见 `molbio_translate` 已被正确预取），
也不是翻译工具的错误。

### 3.2 `contamination-screen`

- 题面是 122 bp；模型实际传入 118 bp，**在中间的 GTAC 重复区丢了一个 4 nt 重复单元**。
  由于重复序列对称，无法从文本唯一确定丢了哪一个 repeat unit，但删掉一定得到一个 4 nt 的 `ACGT/GTAC` 循环单位就与它的 118 nt 完全一致。
- 于是工具显示 `sequence input: 1 of 1 entry, 118 bp`，Illumina 命中从期望的 111–122 变成 107–118（整体向前错 4 位）。
- 题面断言的是 122 bp 与 111–122；工具仍然正确返回了 2 个 signature 和 pUC/pBR322 的 1–30 命中。
- 模型在推理里**注意到了** 118 与题面 122 不一致，但把它归因于“原始记录可能有问题”，没有回查自己漏抄；`max_mismatches:1`
  也出现在其他通过的重复里，不是原因。其余五次输入均为 122 bp。

**错误位置**：同样是 tool/call 的 `sequence` 参数（模型 copy error）；不是预取/工具逻辑。

## 4. ZT rep3 `crispr-cas13`：黄金 guide 依赖题面未写的参数（1 个）

- 模型序列正确（43 bp），调用 `molbio_grna_design`，参数 `cas_family:'cas13a'`, `target_strand:'forward'`, `max_guides:5`。
- 工具默认会检查 off-target；返回 16 个候选、过滤后显示 5 个。它选的 top：`AAAACGT…ACGTA`（RNA `AAAACGU…ACGUA`），
  score **74.6**、**PFS C**（preferred）、**0 off-target**。
- 断言要 tool 文本里出现 `[RNA ACGUACGUACGUACGUACGUACGUACGU]` 和 `PFS A`；这个 guide 是区域 `5-32` 的那个候选，在
  默认 off-target 检查下是第 **7** 名、score 50.6（3 个 off-target），被 `max_guides:5` 截掉了。
- 离线验证器产生它的调用是 `region_start:5, region_end:32, check_off_target:false, max_guides:3`（见
  [benchmark/verifications.mjs](../benchmark/verifications.mjs) 的 `crispr-cas13`）；题面只说 “Scan the sense strand … tell me the guide”。
  该参数限定并未出现在给模型的 instruction 里。
- 对照：其余 5 次用了 `max_guides:20` 或省略上限，输出包含第 7 名所以断言通过；只有 ZT rep3 用了 5。
- 用 `region 5–32 + check_off_target:false` 复现时确实只有这个候选（score 74.6），所以是该验证器参数如何映射到期望值的口径问题。

**错误位置**：主要是评测期望与题面不一致（期望的 guide 不是题面自然参数下的 top candidate，也与默认 off-target 口径不一致）；
模型的工具选择/参数用法本身合理，答案也说明了 RNA、PFS 与 preferred。不能据此把失败归因给模型不会用工具或预取。

## 5. 汇总表

| run | task | 失败断言 | 失败位置 | 是否预取问题 |
| --- | --- | --- | --- | --- |
| ST rep1 | helical-wheel | answer 两个正则 | `present` 后的短收尾覆盖前文最终回答 | 否 |
| ST rep1 | chart-histogram | answer 两个正则 | 同上（19.1–34.5 在前文） | 否 |
| ST rep3 | restraint-clarify | answer 否定词正则 | 断言词表不认识 `don't/haven't/empty` | 否 |
| ST rep3 | fasta-tools | answer 两个正则 | `present` 后的短收尾覆盖前文数值 | 否 |
| ZT rep2 | restraint-clarify | answer 否定词 + 长度 | 词表不认 `don’t`；长度 502<504 | 否 |
| ZT rep3 | translate-orf | tool ORF 模式 | 模型把 39 nt 抄成 36 nt（漏 GCT） | 否 |
| ZT rep3 | crispr-cas13 | tool guide 模式 | 期望 guide 依赖题面未写的 region/off-target 参数；`max_guides:5` 没列到第7名 | 否 |
| ZT rep3 | contamination-screen | tool 长度/位置 | 模型把 122 nt 抄成 118 nt（漏 4 nt 重复单元） | 否 |

## 6. 对上一轮报告的修订

上一轮简表说 ZT 的 3 个失败是“参数/结果不匹配”，方向对，但其中 `crispr-cas13` 不是模型传错参数，而是题面没有
给出的 `region_start/end` 与 `check_off_target` 生成了某个特定候选；因此应单列为评测口径问题。

同样，ST 的三个 `present` 类失败如果按会话全篇看是正确作答；如果沿用 benchmark 的 `trace.final` 口径，最后一段
确实缺数值。`restraint-clarify` 的两次失败是 answer 正则的假阴性。以上均不影响原始计数：两臂仍各 221/225。分析当时默认仍 B；随后按团队决定，默认已迁到 0-starter + `tools`（[default-baseline-2026-12-20.md](default-baseline-2026-12-20.md)）。
