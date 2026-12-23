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
