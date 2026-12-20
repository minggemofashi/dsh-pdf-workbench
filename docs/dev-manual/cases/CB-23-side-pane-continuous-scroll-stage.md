# CB-23 · 分栏 PDF 连续模式页码不更新：滚动监听挂在尚未挂载的容器上

- **状态**：已修（H25）；真实 c04 分栏 `SidePdfView` 无头 Edge 探针已验；**待用户重启/重载 DSH 后手测**。
- **关联功能卡**：[PDF 阅读](../features/pdf-reading.md) · [CB-10 PDF 页码状态](CB-10-pdf-render-page-state.md) · [CB-08 真实输入](CB-08-input-races-and-scroll.md)

## 现场

- 1024 宽以上分栏布局（一边 PDF、一边笔记/聊天），PDF 切连续模式向下滚到第 4 页，顶部页码仍 `1 / 22`；`state.json` 的 `reader.page` 也仍是 1。100% 主阅读器里 H10 的立即滚轮修复没有这个问题——这次是分栏 pane 的 `SidePdfView`。

## 根因

1. `SidePdfView` 在 paneMode 下自己管理页码。连续模式上报 effect（`side.js`）要拿 `stage.current`（`.md-reader-stage` 滚动容器）；为空就 `return undefined`，依赖只有 `[mode, phase, bookId, code, takeOverSideScroll]`。
2. 但 `SidePdfView` 的 body 条件是 `doc === null || baseWidth === 0 ? loading : PdfViewer`：`phase` 变 `'ready'` 的第一次 render 里 `baseWidth` 还没测出（`doc.getPage(1)` 异步），stage 尚未挂载；effect 于是拿到 null 退出。
3. 随后 `baseWidth > 0` 才挂载 `PdfViewer` 和 stage，但 effect 依赖没有变，不会重新订阅。滚轮原生能滚（ContinuousView 自己的 scroll 在滚），但没有 page 上报监听，页码永远停在旧值。真实探针 `getEventListeners(stage)` 只有 ContinuousView 的 scroll（无 SidePdfView 的 scroll/wheel/touchstart/pointerdown）。

## 修复（H25）

- 仅改 `src/client/features/reader/side.js` 的连续模式上报 effect：依赖加 `doc, baseWidth`，stage 挂载后重跑并实际订阅；附注释说明“stage 只在 doc/baseWidth 存在后才渲染，phase 单独不够”。`client.js` 重建，`build:host-ui` 通过。
- 无新路由/事件/存储/locale/schema 改动；与 H10 主阅读器的 `phase` 依赖修复同属“订阅要跟着 stage 就绪走”一类，但分栏 pane 多了一个 `baseWidth` 就绪门。

## 防回归（已跑证据）

- `test/reader-continuous-scroll.test.mjs` **9 checks**：新增 side effect `[mode, phase, bookId, code, doc, baseWidth, takeOverSideScroll]` 与注释断言；主阅读器 8 条旧断言继续通过。
- 仓库外真实探针 `.dsh-scratch/side-continuous-probe/probe.mjs`（真实 c04 PDF、真实 `SidePdfView` paneMode、真实 CSS、无头 Edge、CDP 真实 wheel）：修前 3 次滚轮 `scrollTop 858→1958→3058→4158` 而 counter 恒 `1 / 22`、`__panePages=[]`；修后同样 3 次滚轮 counter `1→2→3→4 / 22`，`__panePages` 收到 2/3/4，直接滚到第 4 页显示 `4 / 22`。`getEventListeners` 修后包含 `wheel/touchstart/pointerdown`。
- 相关测试 `side-jump`14、`split-shortcuts`22、`split-page-memory`21、`workspace-split`361、`client-build`16、`client-modules`9、`chrome-autohide`94、`dev-manual`10 均 exit 0；全量 `test/*.test.mjs` **245/245 exit 0（93.9s）**。
- 未覆盖：真实 DSH 窗口需用户重启后手测（含切回单栏、拖分栏、两个 PDF pane、触摸板惯性）；探针只读真实 c04 PDF，不改真实库。
