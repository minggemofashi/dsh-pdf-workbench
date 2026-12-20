# CB-01 · 重搭界面丢掉了成熟流程

- **状态**：已修（H3 恢复成熟题库）；后续每次加新入口仍须按本卡检查。
- **关联功能卡**：[章节习题](../features/exercises.md) · [功能对齐清单](../workflows/feature-parity-checklist.md)

## 现场

- 2026-12-19：在做章级习题“星系总览”时，H2 另搭了一套 `tb-section` / `tb-question` 星图页面；用户点进去后发现旧习题页该有的星图/单题/打印/表情交互、写回等对不上，问为什么不用现成的。
- H3 把星系入口改回调用成熟旧题库 `renderExerciseBankHtml`；H12 又撤回了误判的按节范围改造。

## 根因

- 把“加一个章总览入口”扩大成了重写已有的按节/单题页面；新页面有自己的 DOM、CSS、状态和动作，只实现了当时以为重要的部分。
- 测试只围绕新页面写了静态断言，没有列旧页面功能矩阵，也没有把旧动作逐个跑通。
- 另建写回链后，旧题库的 `.solutions.json` / `.scaffold.json` / 既有标题星级等没有完整对齐。

## 正确做法

1. 先问：这件功能是否已有成熟实现可以**只加导航/外壳**？章总览就是如此：总览只负责星系链接，按节点击进入现有旧题库页。
2. 必须新建时，先列 [功能对齐清单](../workflows/feature-parity-checklist.md)：每个旧按钮、状态、打印/导出、写回、主题、退出恢复都有一条“旧→新→测试”。
3. 共用渲染器/动作链而不是复制。canonical 按节页仍是 `renderExerciseBankHtml` + `exercise-bank-assets.js`（详见 [章节习题](../features/exercises.md)）。

## 防回归

- `test/chapter-exercise-bank.test.mjs`：总览只有星系链接；按节页是成熟题库 DOM；无 `tb-section/tb-question` 视图。
- `test/chapter-exercise-route.test.mjs`：`?section=` 返回旧题库、答案 canonical 写回、按节缓存。
- `test/feature-parity-guards.test.mjs`、`docs/dev-manual/` 维护规则；新功能改完先填对齐表。

## 关联证据

- 提交历史：`f80a47d`（新建 tb 页）→ `eb085c5`（H3 改回成熟题库）→ `28b6f16`（H4 命中/旧答案/记忆）→ `d0ec98b`（H5 引用/元数据）→ `2bd685b`（H15 拆解对齐）。
- `docs/changes/next.md` 的 H3/H12/H15 条目；`docs/decisions.md` 相关章节。
