# 待发布批次（自 v2.2.2 起）

> 本文件记录 v2.2.2 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v2.2.2.md（2026-12-23）。

## 发布阻断记录 · v2.2.2（2026-12-23，ci）

- **状态：发布未完成**。`v2.2.2` tag 已推送（提交 `314ea4a`），GitHub Actions run `51367558510` 在「Run all repository tests」步骤失败；npm 未发布（`/dsh-pdf-workbench/2.2.2` 返回 404），GitHub Release 未创建，市场未更新。`main` 已包含发版提交，工作树干净。
- **失败测试（本地可稳定复现）**：
  - `test/chat-action.test.mjs`：`both writable block types reach the notebook (the load row uses the same reader)` 要求 `src/client/features/chat/pane.js` 仍有 `const writeBlock = cardWriteBlockOf(card)`；该旧「加载习题」路径已在 H91 移除。
  - `test/exercise-picker.test.mjs`：`no locale key was added for the picker` 假定 `全选` 不在 locale 中；H94 新增的 `bookOcr*` 已包含 `全选`。
  - `test/workspace-split.test.mjs`：`a split bar stacks its top and marking rows, with the notes in the marking row` 精确匹配 `.md-side-bar { ... }` 旧声明；H95 已在该规则中加入 `flex: none`。
- **处置**：三项均为测试未随 H91/H94/H95 更新。按 CI 边界未修改任何测试或业务代码；需 programmer 更新测试/确认契约并重跑后，重新移动 `v2.2.2` tag 并重跑发布 workflow（npm 尚未发布，可直接重试）。
- **programmer 处理（2026-12-23）**：三个测试断言已按 H91/H94/H95 现状更新，本地定向测试全过；见下方 T-20261223-H97。待 ci 重新移动 `v2.2.2` tag 并重跑发布 workflow。

## T-20261223-H97 · 测试断言同步 H91/H94/H95（解除 v2.2.2 发布阻断）

- **结果**：仓库测试重新通过，v2.2.2 发布流程的前置测试阻断已解除；用户可感知功能无变化。
- **入口**：`test/chat-action.test.mjs`（写入路径断言改为 `cardWriteBlockOf(cardForWrite)` 与 `parsed.card` 两条现存路径）、`test/exercise-picker.test.mjs`（从 picker 独有词检查中排除 H94 已有 locale 的 `全选`）、`test/workspace-split.test.mjs`（`.md-side-bar` 精确匹配补 `flex: none`）。
- **原因**：H91 移除了旧「加载习题」行，测试仍要求 `const writeBlock = cardWriteBlockOf(card)`；H94 的 `bookOcrPlanSelectAll: '全选可识别章节'` 使 `全选` 出现在 locale；H95 给 `.md-side-bar` 加了 `flex: none`。三项均为测试未随实现更新，不是产品回归。
- **契约**：无业务代码、路由、事件、locale、存储、package 改动；无测试删除或验收标准放宽。
- **验证**：`node test/chat-action.test.mjs` → 退出码 0（73 checks）；`node test/exercise-picker.test.mjs` → 退出码 0（69 checks）；`node test/workspace-split.test.mjs` → 退出码 0（361 checks）；回归 `node test/theme-scope.test.mjs` → 退出码 0（26 checks）、`node test/chat-pane.test.mjs` → 退出码 0（434 checks）。未跑全量、未调用真实模型/OCR；仅测试改动，无运行时代码变化，未做真实浏览器手测。
- **风险/未覆盖**：无产品行为变化；发布流程仍需 ci 重新移动 `v2.2.2` tag 并重跑发布 workflow。
- **用户可见（CHANGELOG 草稿）**：无用户可感知变化（仅修复仓库测试与发布检查）。
