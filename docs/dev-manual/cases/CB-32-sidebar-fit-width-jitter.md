# CB-32 · 收起/展开 DSH 原生侧边栏时 PDF 适应宽度抖动

- **状态**：已修（H44）；独立真实 `PdfViewer` + CSS 宽度过渡夹具连续/单页各 PASS，**待用户重启 DSH 真机手测**。
- **关联功能卡**：[PDF 阅读与导航](../features/pdf-reading.md)

## 现场

用户 2026-12-21 报：收起 DSH 原生侧边栏时 PDF 页有「抖动」。侧边栏宽度收起通常持续约 200ms，阅读区每帧变宽；原 PDF 在这个期间保持旧尺寸，动画结束后才一次变大，看起来像先停住再抖一下。若当前是连续模式，还会先闪一帧缩小的页面。

## 根因

1. `src/client/features/reader/view.js` 的 `PdfViewer` fit-width effect 只在 `ResizeObserver` 后设 `setTimeout(onRefit,120)`：动画期间每次宽度变化都重置计时器、不预览，结束后 `onRefit` → panel `readerFit` 把 `reader.scale` 设 null → 才重新按新宽度 raster。
2. `PdfViewer` 把 ContinuousView 的 scale 写成 `props.scale === null ? 1 : props.scale`。重排时 `scale` 正是 null，连续模式先按 scale 1 渲染一帧（页面明显小），再由 `getPage(1)` effect 算 `fitScale`/`onScale` 回填 → 实际看到的放大跳变更大。
3. 若侧边栏动画期间刚好有 wheel/pinch zoom 进行，页面上已有 transform 预览；fit 预览若硬抢会复用同一 `snapshot`/`zoomAnchors` 导致冲突。

## 修复（H44）

- `view.js`：fit-width `ResizeObserver` 记住动画起点可用宽 `startAvailable` 与最新 `lastAvailable`；第一帧变化时调用 `onFitStart()` 标记，随后每一帧调用既有 `applyPageZoom(stage,{phase:'gesture',preview:true,from:1,to:available/startAvailable})`（只写页面 box 的 CSS transform 与 slot min-height，不 PDF raster）；静默 120ms 后 `finish` 以最后 ratio `applyPageZoom(... phase:'settle')` 并只 `onRefit()` 一次；ratio≈1（宽度回到起点）只 cancel 不重排。`useEffect` cleanup 无预览时也 cancel。若检测到页面已有 transform（已有手势 zoom），该次只走原静默重排，不抢。
- `view.js`：`const baseWidth = useRef({ doc: null, width: 0 })`，page 1 的 `getViewport({scale:1}).width` 缓存（以 doc 为键，切文档不复用旧值）；continuous 的 `scale` 为 null 时立即用 `fittedWidth > 0 ? fitScale(fittedWidth) : 1`，不再用 1；旧的 `getPage(1)` effect 仍回填 `onScale` 和页高。
- `reader.js`：`fitResizePreview = useCallback(() => { captureZoomAnchor(); jumpingUntil.current = Date.now()+1100 })`，作为可选 `onFitStart` 传给 `PdfViewer`；预览期间页码上报被屏蔽，提交后现有 scale effect 用捕获的顶页 `scrollToPage(anchor)`。不改 DOM/按钮/locale/token。
- `client.js` 重建（3,165.6KB）；无 Host/HTML renderer 版本变更。

## 防回归与验证

- `test/zoom-gesture.test.mjs` **66/66**：新增 fit 预览捕获顶页/`onFitStart`、gesture→settle 120ms 一次重排、`baseWidth` 待重排不闪 scale 1 三条断言；旧 zoom 手势断言仍过。
- 独立 Edge 夹具 `.dsh-scratch/fit-smooth/`：用真实 `theme.js` CSS + 真实 `PdfViewer` + fake PDF document，外壳 `760→1040px` 的 200ms CSS transition；连续/单页两种模式都在 `window.__fixtureState.scale` 1.17→1.64、canvas 宽 704→985、`onFitStart` 1 次、预览 9–18 帧/7–9 个中间宽度、结束后 box transform 清空、无错误；旧行为是 120ms 后一次突跳。`verify.mjs` 两种模式均 PASS。
- `zoom-gesture` 66、`client-build`16、`node --check client.js`/`index.js`、`check-keys`/`check-deps`/`release-guard` 全 0；`build:client`/`build:host-ui` 成功；6 张 1280/1600/1920×明暗夹具截图（`fit-*.png`）；未跑全量。

## 风险/未覆盖

- 真实 DSH 侧边栏的动画实现/时长未自动测量；夹具只模拟宽度逐帧变化，fake PDF 只画占位线，不是实际 PDF raster。
- 分栏 `SidePdfView` 自己的 auto-fit ResizeObserver 不在这里（它每次宽度变化仍直接 `setStageWidth` 重排）；这次只改主 `PdfViewer`。若分栏里也抖动，另开单元。
- 预览保持「顶边所在页」的锚点（同既有 zoom），页内精确 y 不保证比例保持；真实窗口需重启 DSH 后手测收起/展开和连续/单页各一次。
