# CB-57 · 导图主题被轮询回包翻浅，且外层工作区被导图皮肤抢占（H90）

- **状态**：H90 已修；Node 测试与真实浏览器探针通过，**真实 DSH 重启后手测**（切主题、生成中/后、自动图层、保存/撤销、分栏外层色、导出/放大链接）。
- **关联功能卡**：[思维导图](../features/mindmap.md) · [阅读器与工作台](../features/reading-workspace.md)
- **相关事故**：[CB-17 主题作用域](CB-17-theme-dom-and-layout-scope.md) · [CB-04 深色 iframe 发白](CB-04-dark-theme-missing.md)
- **口径裁决（用户 2026-12-23 确认）**：导图跟随 DSH 明/暗（DSH 跟系统即随系统，**不独立跟 OS**）；只导图 iframe 内保留暖纸/午夜皮肤，外层工作区、标签条、分栏条、另一栏保持 DSH；撤销 H13 的“导图可见时宿主外壳统一皮肤”。
- **关联旧记录**：`docs/changes/v2.2.0.md` H13 曾交付宿主外壳同皮肤；本卡记录 H90 的撤销与替代口径，不重写历史归档。

## 现场

- 用户反馈三连：① 点“生成本章导图”时，深色视图会变成浅色/米色；② 导图深浅色不稳定，应该随系统；③ 导图会抢占分栏外的颜色，白色突然变成导图的颜色，深浅都出现。
- 截图表现：应用处于深色，右侧导图 iframe 却是白底/米色；分栏外/外层出现导图配色或突然变白。
- 复现要点：dark 打开导图（首次 URL 为 `?theme=dark`）→ 点生成或任何抬 `rev` 的操作 → 轮询 `pullView` 后主题被改成 light；分栏里只要导图 tab 激活，外层 tab 条/分栏条/另一栏的 token 就被 H13 规则换掉。

## 根因

1. **轮询回包覆盖主题（生成/保存/撤销/自动图层都会翻）**：`html-client.js` 的 `pullView()` 请求 `/math-figure/map-view` 时只带 `book/code/mapId`，**没带 `theme`**；`service.js` 的 `themeOf(url)` 缺省返回 `light` 并在响应里回 `theme:'light'`；`mergeView()` 又无条件写 `data.theme = resp.theme` 与 `documentElement.setAttribute('data-theme', resp.theme)`。生成开始（`withGenerating` 抬 rev）、完成、自动图层、保存、撤销等任何 rev 变化都会触发 `pollOnce → pullView → mergeView`，所以 dark 页反复被翻成 light；导出/放大链接也被同步改错。
2. **H13 宿主换肤**：`src/client/app/theme.js` 的 `MINDMAP_HOST_CSS` 用 `.md-root:has(.md-addon-stage[data-reading-style])` 在导图可见时覆盖整个 `.md-root` 的 `--pdf-*` 与背景（light 暖纸 / dark 午夜）；`.md-reader`、tab row、split bar、split pane 都消费这些 token，于是整个工作区与另一栏一起变色。它由 `plugin.js` 注入 document.head，是宿主 CSS 主动换肤，不是 iframe CSS 泄漏。
3. **不是 iframe 重建**：`AddonTabStage` 的 iframe key、外层 tab key、`src` memo 都不含 theme/rev；页面内没有 `location.reload`。变化是 iframe 内 root 属性 + DOM 重绘；`mergeView` 之后的 `applyViewUpdate` 重建的是画布，不是 iframe。
4. **深浅来源混杂（次要）**：H13 的 dark 规则只认 `body[data-ds-dark-theme]`，而 iframe 的 `data-reading-theme` 来自 `useThemeDark`（theme service 优先）；若 body marker 滞后，会短暂出现外壳暖纸 + iframe 午夜。`data-reading-theme` 当时也未参与任何 CSS。新导图页自身没有 `matchMedia` 或深浅 localStorage（无深浅偏好键）；独立页面的 `prefers-color-scheme` 兜底只在旧 `ui.html` 浮层，宿主 `useThemeDark` 仅在旧 shell 缺 theme source/body marker 时回退 OS。
5. **测试盲区**：`mindmap-service.test.mjs` 的 `map-view` 用例显式传 `theme=dark`，掩盖了客户端漏传；`mindmap-f-actions.test.mjs` 原断言“轮询改主题时 mergeView 同步导出链接”，把 bug 行为固化了；`mindmap-reading-style.test.mjs` 原断言宿主 chrome 跟随导图皮肤。

## 修复（H90）

- `packages/math-figure/src/mindmap/html-client.js`：`mergeView` 删除 `resp.theme → data.theme / root data-theme` 写入；`pullView` 请求带当前 `&theme=light|dark`。**主题权威仍是首次 URL + 宿主 `theme` 消息**；导出/放大链接由 `updateExportLink()`（`appOnViewUpdate` 与 theme 消息）按当前 `data.theme` 刷新。
- `src/client/app/theme.js`：删除 `MINDMAP_HOST_CSS` 常量及其注入（H13 外层换肤）；外层 `.md-root`、标签条、分栏条、另一栏回到 DSH token，导图暖纸/午夜只保留在 iframe 文档的 `html[data-theme]` + studio CSS。
- 语义保持：`data-reading-style` / `data-reading-theme` 仍由 `AddonTabStage` 输出（当前无 CSS 消费，留作 stage-local 预热）；主题/样式变化只 postMessage，不 reload、不重建 iframe；`/math-figure/map-view` 契约保留（响应仍回显请求 theme，只是客户端不再用它改主题）。
- 未改：`service.js` 路由/契约、`split.js` 的 iframe 权限与 key、`pdfdesk:mindmap-style` 存储键、locale、`client.js`（由构建流程另行重建）。

## 防回归 / 关键测试

- 9 个 `mindmap-*.test.mjs` 全部通过：ask 74、core 383、f-actions 60、html 183、json-repair 15、layer-repair 16、pan-zoom 20、reading-style 27、service 247；`workspace-addon-tab.test.mjs` 108、`theme-scope.test.mjs` 17。
- 新增/更新的守门：
  - `test/mindmap-html.test.mjs`（183）：`pullView` 必须带当前 `&theme=`；`mergeView` 不得出现 `resp.theme`/root `data-theme` 写入；用 VM 执行真实 `mergeView({theme:'light'})`，确认 dark 页 `data.theme` 与 root 保持 dark、只触发重绘。
  - `test/mindmap-f-actions.test.mjs`（60）：轮询不再改主题或导出链接；`updateExportLink` 仍由初始化、视图更新、宿主 theme 消息调用。
  - `test/mindmap-reading-style.test.mjs`（27）：宿主 chrome 保持 DSH token（无 `.md-root:has(.md-addon-stage[data-reading-style])`、无暖纸/午夜色 `--pdf-bg`），导图 palette 仍在页面 CSS；舞台仍输出 `data-reading-style`/`data-reading-theme`。
  - `test/workspace-addon-tab.test.mjs`（108，未改）：主题变化只 postMessage、iframe key/src 不含 theme、初始深色 URL 正确。
- 真实浏览器 `.dsh-scratch/mindmap-theme-probe.mjs` **10/10 PASS**：dark/light 两套初始页在每次轮询回包都返回**相反**主题时仍保持当前主题；宿主 `theme` 消息可切到另一主题并切回，body 背景、studio board、导出/放大链接同步；无页面异常。

## 边界 / 未覆盖

- **跟随 DSH 而非独立 OS**：DSH 在“跟随系统”模式下随系统切换；若 DSH 固定深/浅，导图保持 DSH 的固定值。不新增 `prefers-color-scheme` 监听，不新增深浅偏好键。
- **首帧瞬闪**：初始 URL 仍取宿主 `useThemeDark` 首次读值；若首帧 theme service/body marker 尚未就绪，页面可能先以 light 加载，随后由 `ready`/`onLoad` 的 host `theme` 消息纠正；H90 保证纠正后轮询不会翻回，但首帧本身未改。
- **舞台加载底色**：`MINDMAP_HOST_CSS` 删除后，iframe 元素加载前的底色走 DSH `--pdf-bg`，页面加载完成即由 iframe 内暖纸/午夜铺满；若要求加载前 letterbox 也预热导图色，需要 `split.js`/`theme.js` 的 stage-local 规则（本轮未做）。
- **未在真实 DSH 重启后手测**；仍需确认分栏/整栏、生成中/完成、自动图层、保存/撤销、切主题和导出/放大链接。
- **文档连带**：`README.md`、`CHANGELOG.md`、`docs/changes/v2.2.0.md` H13 若仍保留“宿主标签外壳统一皮肤”的旧表述，需由 lead 同步；`docs/changes/next.md` 需补 H90 记录（由 lead 汇总处理）。
