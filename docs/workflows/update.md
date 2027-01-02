# 更新工作流（Update）

**用途**：为项目添加新功能，或对已有功能进行优化/修改。

**版本影响**：本次改动属于功能更新——没有特别声明时主版本号不动，**次版本号 +1、修订号归零**
（例：`1.4.0 -> 1.5.0`）。面板包 `dsh-molbio-panel` 若实际受影响，按其独立版本线同步
（同样规则，例：`0.1.24 -> 0.2.0`；未受影响则不动）。

## 输入与边界

- **输入**：功能需求或优化目标（可以是一句话，也可以带验收标准）。
- 如果实际只是修 bug，不要走更新——改用 [修复工作流](fix.md)。
- 如果只是同步 DSH 新版本的 API/组合变化，不要走更新——改用 [适配工作流](adapt.md)。
- 行为收紧、参数改名/删除、默认值变化也属于本工作流（在 CHANGELOG 中标 Breaking，见
  [change-process.md](../change-process.md) 的分类表）。

## 步骤

1. **定位与读规则**
   - 阅读 [rules.md](../rules.md)、[workflow.md](../workflow.md) 与相关模块源码/测试/benchmark；
   - 确认当前分支与工作区状态；在分支上工作（例：`feat/<主题>`），不改无关文件。
2. **定清验收标准**
   - 写出功能行为、输入/输出、边界与错误处理、涉及的 `molbio_*` 工具或面板行为；
   - 明确需要新增/修改的测试、benchmark 题、文档与提示段。
3. **实现**
   - 工具实现放 `tools/<domain>.mjs`（并在 `tools/registry.mjs` 注册顺序中登记），
     计算逻辑放对应的根模块；`index.mjs` 保持薄；
   - 新工具必须同时给出工具级测试和至少一道 benchmark 题（coverage 守卫会拦）；
   - 改工具行为时同步 `description`、提示段、schema 与 benchmark 期望；
     改客户端/浏览器半后重建产物 `node build/client-bundle.mjs`；
     改 preset 行清单后重建 `node build/preset-patch.mjs`；
   - 新功能导致的工具数、题数、文档计数变化，按 `npm run check` 的提示同步到所有被守卫检查的位置。

4. **验证**
   - 先跑 `npm run check`；
   - 按 [change-process.md](../change-process.md) 第 2 节的"改了什么 → 至少跑什么"跑相关套件；
   - 新增/改动工具行为时按 [workflow.md](../workflow.md) §2 处理 benchmark：
     `node benchmark/run.mjs --model --changed`（先用 `--list` 零成本看题）；
     常规门禁仍跑 `bench --offline` 与 `test/benchmark-coverage.mjs`；
   - 影响面不确定或准备发布时跑全量 `npm test`（在目标 DSH 基线上）。

5. **记录与收尾**
   - 在 `CHANGELOG.md` 准备新版本段落：功能项写在 `### 新增工具`（新工具）或
     `### 修复`/`### 内部` 的对应位置；只有 `### 新增工具` 与 `### 修复` 的顶层
     bullet 会进入 GitHub Release 正文；
   - 更新相关文档（README 的工具索引、maintainer/路线图/history 等）；
   - 若用户要求提交，转入 [提交工作流](submit.md)，本次变更按 `--kind feature` 处理；
     否则停在已通过验证的工作区改动，**不要自行 push 或打 tag**。

## 完成标准

- [ ] 验收标准逐条满足，边界/错误路径有处理；
- [ ] 测试已加入并通过；新工具/工具行为变化已补 benchmark 题与离线校验；
- [ ] `npm run check` 通过；相关套件通过（发布前 `npm test` 全绿）；
- [ ] 文档与提示段已同步；生成物已重建；
- [ ] 若执行了提交：版本号按功能更新规则提升，CHANGELOG 章节齐全，远程已推送并核查 CD。
