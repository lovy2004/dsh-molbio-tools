<!--
  一次变更只做一件事。这个模板对应 docs/change-process.md 第 7 节；
  不适用的条目写 N/A，不要删掉——删掉就看不出你确认过。
-->

## 这个 PR 做了什么

<!-- 一句话。如果一句话说不清，可能是两个 PR。 -->

## 类型

- [ ] `fix` — 错误行为 / 崩溃 / 静默失败
- [ ] `feat` — 新工具、新参数、新能力
- [ ] `docs` / `test` / `build` / `chore`
- [ ] `release` — 版本号 + CHANGELOG

## 证据

- [ ] 修 bug 或加能力时，有**改前会红、改后变绿**的断言（写明文件与用例）
- [ ] 改了工具行为 → `description`、提示段、benchmark 期望已同步
- [ ] benchmark：新增/修改了题目，或确认输出未变（不需要动）

## 门禁

- [ ] `npm run check` 通过（基线的 WARN 已理解并说明）
- [ ] 相关套件通过：<!-- 列出实际跑过的 test:* -->
- [ ] 影响面不确定时跑过 `npm test`
- [ ] 改了客户端半 / preset 源 → 已重建产物（`lib/client.js`、`cordis.patch.yml`）

## 影响面

- 用户可感知的变化：
- 是否 breaking（参数改名/删除、校验变严）：
- 版本处理（不 bump / patch / minor）：
- 若 bump：`CHANGELOG.md` 该版本段落含 `### 新增工具` / `### 修复` 的顶层面（GitHub Release 只取这两节）

## 提交自查

- [ ] `git add -A` + `git diff --cached --stat` 核对过（防 git stat 缓存漏文件）
- [ ] 这个 PR 里没有混入无关改动
