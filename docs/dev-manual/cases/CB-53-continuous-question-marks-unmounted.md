# CB-53 · 连续模式翻页时，仍可见页的疑问框被卸载（H87）

- **状态**：已修（H87），`client.js` 已重建；**待用户重启 DSH 后在真实连续模式手测**。已用源码/测试和 jsdom 真实组件探针复核，未在真实 DSH 里打开真实 PDF 滚动。
- **关联**：[标注与白纸](../features/annotations-blanks.md) · [PDF 阅读与导航](../features/pdf-reading.md) · [CB-51](CB-51-question-attachment-crop-image.md) / [CB-52](CB-52-question-crop-missing-read-image-tool.md)

## 现场

- 2026-12-23 用户报：连续模式下从第 1 页滚到第 2 页，第 1 页还没离开视图，第 1 页上的疑问框就被取消加载/消失。
- 这不是数据丢失：疑问仍存在 `.pdfdesk/questions/<book>/<code>.json`，重新把第 1 页变成当前页还会出现；但滚动阅读时视觉上会突然少掉一层。
- 用户 2026-12-23 确认按“邻页只读保留、当前页仍可交互”的计划修。

## 根因

- `reader.js` 只把 `QuestionMarks` 放进当前页的 `overlay`（`questionLayer`，按 `inkPage` 过滤）；连续视图里其他页走 `overlayFor(page)`，原来只返回 `StaticInk`。
- 连续视图会同时挂载当前页前后的一带页面；页码指针一移到第 2 页，第 1 页就不再是 `overlayPage`，它的 `overlay` 变成 `overlayFor(1)`，疑问框因此被卸载，即使第 1 页还在视口里。
- `side.js` 的分栏预览走同一套邻页逻辑，同样只有 `StaticInk`，只是主阅读器里先被用户看到。

## 修复

- `src/client/features/questions/questions.js`：`QuestionMarks` 新增可选 `readonly`；只读时不启用 `active`/`create`/`reading`，不响应双击改名和右键菜单，根节点写 `data-readonly="true"`。
- `src/client/features/reader/reader.js`：新增 `neighbourOverlay(page)`，返回 `StaticInk` + 该页的只读 `QuestionMarks`（仅章节文档且有疑问时）；当前页仍用原 `questionLayer`。`side.js` 对应新增 `sideNeighbourOverlay(page)`。
- `src/client/app/theme.js`：只读疑问层 `pointer-events: none`，名称和手柄 `display: none`，避免不可见热区挡住页面。
- 不改：疑问存储、裁剪路由、加聊天、撤销/重做、单页模式、当前页的可交互层。

## 防回归与验证

- `node test/question-document-scope.test.mjs` **16**：邻页 overlay 含只读 `QuestionMarks`、`QuestionMarks` 有 `readonly` 分支、只读 CSS 存在；`node test/ink-document-scope.test.mjs` **26**、`node test/workspace-split.test.mjs` **361** 守住邻页文档 key 与分栏路径。
- 真实组件 jsdom 探针 `.dsh-scratch/question-readonly-probe.mjs` **5/5**：只读层显示疑问框，双击不打开改名框、右键不打开菜单、拖拽不提交。
- `node test/client-build.test.mjs` **16**、`client-modules` **9**、`hook-bindings` **33**、`node --check` 关键文件 0；`npm.cmd run build:client`（3221.8 KB）/`build:host-ui` 0。
- 未覆盖：未在真实 DSH 里打开真实 PDF 连续滚动手测；未跑真实浏览器点击；无头夹具只验证自动收起，不包含真实阅读器的疑问层。

## 风险/边界

- 邻页疑问框是只读的：不显示名称/手柄，不能拖拽、改名、右键；这些操作仍在当前页的可交互层完成。
- 连续挂载带内的每一页都会多渲染一层疑问框；问题数量很多时 DOM 会略增。
- 只读层不改变任何数据；重启 DSH 加载新 `client.js` 后生效。
