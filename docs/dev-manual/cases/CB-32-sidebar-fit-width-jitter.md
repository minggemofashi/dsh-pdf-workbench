# CB-32 · 收起/展开 DSH 原生侧边栏时 PDF 适应宽度抖动

- **状态**：已修（H44，随后 H45/H46/H48/H49/H50 补漏）；**H89 把精确锚点/同步拉伸/`useLayoutEffect` 推广到全部 zoom/Fit/分栏路径，并让普通 zoom 也走 `allPages+ghost`（见下）**；独立真实 `PdfViewer` + CSS 宽度过渡夹具连续/单页各 PASS，**待用户重启 DSH 真机手测**。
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
- **H45（文字闪白）**：正式重排触发 `ReaderPage`/`PdfViewer` 的 paint effect 时，旧 `paintPageCanvas` 先设可见 `node.width/node.height`（清空 canvas）再等异步 `page.render().promise`，空窗至少一帧；连续模式还按 paint queue 排队重画。改为在离屏 `canvas` 上以同样 dpr/CSS 尺寸渲染，`promise` 完成后的同一任务里设置可见 canvas 尺寸、reset transform、`drawImage(离屏)`；返回 `{promise,cancel}` 兼容单页、连续、预热缓存和通用 PDF 查看器。`client.js` 重建 3,166.5KB，无 Host/HTML renderer 版本变化。

## 2026-12-23 H89 更新

- **锚点统一**：`view.js` 抽出并导出 `captureViewportAnchor`/`restoreViewportAnchor`（页 + fraction + reference，H48 页号带/页缝回退）、ghost 槽缩放与 `applyScalePreview`；fit 预览、主栏 +/−/Ctrl+滚轮/键盘/Fit/F 键、分栏按钮/菜单/捏合/Fit/auto-fit/follow 全部共用。锚点恢复从被动 `useEffect` 改为 `useLayoutEffect`，跨 fit/zoom 的 null→numeric 两段提交保持同一点；连续保留 80/240/600/1000 重试，单页也支持。
- **普通 zoom 也对齐 fit 预览**：主栏 zoom 手势每帧 `applyPageZoom(allPages:true)` + ghost 槽缩放 + 精确锚点；Fit/F 键先 `applyScalePreview` 同步拉伸旧位图再 `onFit`，避免空白带；分栏按钮/菜单/Ctrl+滚轮改走 `createZoomGesture`，不再每个 wheel 事件直接改 `renderScale`/`scrollToPage`。H49 记录的“普通 zoom 不传 allPages”不再成立。
- **程序滚动与自动收起**：所有锚点恢复/`applyPageZoom`/`scrollToPage`/padTop/模式重置写入经 `scroll-intent.js` 标记；自动收起侧改 `recallHold` 主栏/分栏同一规则，缩放的程序滚动不再召回顶栏。详见 [CB-56](CB-56-main-autohide-and-zoom-flash.md)。
- **验证（H89）**：`zoom-gesture` **83**、`chrome-autohide` **108**、`split-shortcuts` 22、`reader-continuous-scroll` 9、`paint-buffer` 4、`paint-queue` 14、`workspace-split` 361、`reader-polish` 52 全 exit 0；真实无头 Edge `probe-main-recall-v2` 7/7、`probe-split-recall` 6/6、`probe-autohide-paint` maxTimerDeviation 0.4375px；未重启 DSH 手测，未重跑 H44/H46/H49/H50 的历史夹具。

## 2026-12-23 H92 复测补充

- 用户复测 H89 后连续缩放仍跳/抖，真实证据见 [CB-60](CB-60-continuous-zoom-jump-and-fit-double-compensation.md) 与仓库外 `scratch/task13/EVIDENCE.md`。H89 记录保留为当时范围；H92 续修三处残余：
  1. 分栏 `side.js` fit/zoom 的 `jump` 箭头不返回值 → fallback `scrollToPage` 清锚点重试；修复为返回 `jumpTo(...)` 结果，仅失败才回页顶（分栏 Ctrl+= 665→1.58px）。
  2. `.md-reader-stage` 缺 `overflow-anchor:none`，原生 anchoring 与 raw padTop 双补；只给阅读舞台关原生 anchoring。
  3. 主栏 Fit 的 pad+scale 同提交双补；`view.js` `padAnchor` 用精确锚点替代 raw delta，`reader.js` 传 `padAnchor`/`fitExact` 清 stale（Fit 409→0.01px）。
- 验证：`zoom-gesture` **87**、`chrome-autohide` **108**；真实无头 Edge 场景数据见 CB-60；未重启真实 DSH，单页未单独复测；H44/H46/H49/H50 的历史夹具与 H89 结论不回改。

## 防回归与验证

- `test/zoom-gesture.test.mjs` **66/66**：新增 fit 预览捕获顶页/`onFitStart`、gesture→settle 120ms 一次重排、`baseWidth` 待重排不闪 scale 1 三条断言；旧 zoom 手势断言仍过。
- 独立 Edge 夹具 `.dsh-scratch/fit-smooth/`：用真实 `theme.js` CSS + 真实 `PdfViewer` + fake PDF document，外壳 `760→1040px` 的 200ms CSS transition；连续/单页两种模式都在 `window.__fixtureState.scale` 1.17→1.64、canvas 宽 704→985、`onFitStart` 1 次、预览 9–18 帧/7–9 个中间宽度、结束后 box transform 清空、无错误；旧行为是 120ms 后一次突跳。`verify.mjs` 两种模式均 PASS。
- `zoom-gesture` 66、`client-build`16、`node --check client.js`/`index.js`、`check-keys`/`check-deps`/`release-guard` 全 0；`build:client`/`build:host-ui` 成功；6 张 1280/1600/1920×明暗夹具截图（`fit-*.png`）；未跑全量。
- **H46（边界/文字仍抖动）**：H44 的预览只固定“顶页页码”，没有保留页内纵向位置：在页面中部阅读时，transform 让视口顶边对应的内容滑动；settle 触发 `onRefit` 后 `reader.scale` 先是 null 再被 onScale 写成 numeric，`ReaderView` scale effect 跑两次，第二次 anchor 已清空会 `scrollToPage(reader.page)` 拉回页顶。现 `PdfViewer` 预览每帧在 `applyPageZoom` 后按当前 `.md-reader-page-wrap`/`.md-reader-single-page` 的 `getBoundingClientRect()` 重算 `scrollTop`，把 `stageRect.top+24` 固定的页内点保持不动；并传 `onFitStart({anchor:{page,fraction}})`。`reader.js` 保存 `fitResizeAnchor`，在 continuous 的 null 与 numeric 两段 scale 提交都用该 page/fraction 与 slot rect 恢复精确视口点（保留 80/240/600/1000 重试）；numeric 落定才清掉。无页内 anchor（页缝/顶部留白）时保留当前 scrollTop，不跳页顶。`client.js` 3,170.4KB；无 Host/HTML renderer 版本变化。
- H45：把夹具 fake render 改为异步 60ms，每 rAF 读取可见 canvas 的 alpha；连续/单页各 **47 个采样帧、blankFrames=0**，同时 H44 的宽度预览（10 帧、8–9 个中间宽度）、最终 scale 1.17→1.64、transform 清空仍通过。新增 `test/paint-buffer.test.mjs` **4/4**（确认 render 中可见 canvas 尺寸/像素不变、完成后整帧替换、取消后保留旧画面并转发 cancel）；`zoom-gesture`66、`client-build`16、`paint-density`10、`general-pdf`11、`node --check client.js`、`build:client`/`build:host-ui` 全 0；6 张截图重拍；未跑全量。
- H46：夹具增加 `FIT_SCROLL` 中途阅读场景（同样 fake render 60ms；锚点=初始视口顶边下 24px 处的页内 fraction）：continuous `FIT_SCROLL=1400` 各预览帧 anchorY **23.6–24.3px**、最终 **24.57px**，最大漂移 **0.57px**；single `FIT_SCROLL=300` 最终 23.6、最大漂移 **0.47px**；top=0 的两种模式仍 PASS、blankFrames=0、预览/scale/settle 都过。`zoom-gesture` 新增精确 fraction 与两段 scale 断言 → **68/68**；`client-build`16、`node --check client.js`、`build:client`/`build:host-ui` 全0；未跑全量。

## 风险/未覆盖

- 真实 DSH 侧边栏的动画实现/时长未自动测量；夹具只模拟宽度逐帧变化，fake PDF 只画占位线，不是实际 PDF raster。
- 分栏 `SidePdfView` 的 auto-fit 原不在此卡；H50 已让它复用 `PdfViewer` fit 预览 + 精确锚点，H89 又把分栏按钮/菜单/Ctrl+滚轮/Fit/auto-fit/follow 统一到同一锚点（见上），不再“每次宽度变化直接 `setStageWidth` 重排”。
- 预览保持「顶边所在页」的锚点（同既有 zoom）在 H44/H46 时页内精确 y 不保证；H46/H48 已加入 `fraction/reference`，H89 进一步覆盖全部 zoom/Fit 路径，页内精确点不跳回页顶。真实窗口仍需重启 DSH 后手测收起/展开、连续/单页、主栏与分栏各一次。
- 离屏 buffer 每次绘制临时多占一块 canvas 内存（只在渲染期间；完成后靠 GC 释放），paint queue 同时可能持有多个；独立夹具是 placeholder，不是实际 pdf.js 字体渲染耗时；实际 DSH 需重启手测。
- H46 的锚点参考线沿用页边上报的 `stageRect.top+24`（另加 24px）；若参考线正落在页缝/顶部留白则没有 fraction，只保留当前滚动位置不补偿；真实 DSH 侧边栏的 grid 过渡与浏览器 scroll anchoring 需重启后手测。
- **H48（页首上下闪）**：H46 只在 `stageTop+24` 线落进纸内时建锚；正常页首视图中该线在纸张上方的页号带（夹具 scrollTop936/pageTop996 → 纸顶视口 y60），捕获返回 null，预览不补偿 scrollTop，页首内容被推 14.43px。改法：若线在页上方，取最近下一张可见页 `fraction=0` 并把 `reference=box.top-stageRect.top`（当前纸顶视口 y）记进 payload；若线在页下方，取上一张页底 `fraction=1`、`reference=box.bottom-stageRect.top`；`keepScrollAnchor` 与 ReaderView 恢复公式改用 `-reference`，不再固定 `-24`。另外 `fitResizePreview` 非空时先清空 `scrollJumpTimers.current`：之前刚翻页留下的 80/240/600/1000ms landing timers 会在收起侧栏途中跳回页顶，与预览补偿互拉。夹具页首 drift **0**（原14.43），continuous mid 0.57、single mid 0.48；`zoom-gesture`68。`client.js` 3,171.4KB。
- **H49（真实窗口第15页仍上下闪）**：用户手动按侧栏按钮时，CUA 连续抓 99 张 1708×961 帧（`.dsh-scratch/sidebar-live-capture.json`，0.8s/张）：帧14@8038 收起态页15页首 → 帧15@8841 页15中段 → 帧16@9609 展开态页15页首。H48 代码已在运行（process 1:08:54 启动，commit e272e3f 1:08:13）。根因是 `applyPageZoom` 的 `snapshot.top < anchorTop` 跳过逻辑：真实 current=15 挂载窗口3–27，预览只缩14–27；settle 时3–13页与ghost槽1–2、28–42按新scale一次性重排，在 fit scale useEffect 恢复前推走页15几百px。修法：`page.js applyPageZoom` 识别 `event.allPages===true` 时不避让 anchorTop（fit 预览 gesture 事件传入）；`view.js` fit preview 开始/结束捕获 `.md-reader-slot.md-reader-ghost` 的 inline minHeight，每帧 `scaleGhosts(ratio)`（cancel/ratio≈1 restore），settle 后由 React 新 scale 接替，再 keepScrollAnchor。**H49 当时普通 wheel/pinch 不设 allPages；H89 起普通 zoom 也设 `allPages:true` 并同步 ghost 槽 + 精确锚点（见上）**。夹具 top/mid 连续/单页 PASS，`zoom-gesture`69（H89 后 83）；真实窗口尚待重启再抓。
- **H50（用户澄清：主栏好，坏的是分栏 SidePdfView）**：不再改主栏。真实 SidePdfView + c04 PDF 无头 probe（`.dsh-scratch/side-fit-probe`，700↔1040px/200ms real rAF + task poll）：未修时 settle 把 scrollTop 从937推至1869（anchor drift 465.98px）。根因1：SidePdfView autoFit 的 ResizeObserver 每帧 `setStageWidth`→`renderScale` 直接换；`lastSideScale` 还用 `scrollToPage` 拉页顶。根因2：接入 `fitMode` 预览后，settle 时 `renderScale` 变更触发 ContinuousView 的 pageHeight→`padTop` effect，再 `scrollTop += raw delta` +932，把 Side 的精确 anchor jump 盖掉。修法：`side.js` autoFit 时跳过 ResizeObserver 的 stageWidth state，传给 PdfViewer `fitMode/onRefit:refitSide/onFitStart:onSideFitStart/fitPadAnchor:sideFitActive`；settle 后 refitSide 一次提交 stageWidth+sideFitCommit；lastSideScale 以 `{page,fraction,reference}` 做 immediate、requestAnimationFrame 和 80/240/600/1000ms 重试并清旧 timers。`view.js` fitPadAnchor 为 true 时结算后保存 settledFitAnchor，padTop effect 使用同一锚点而非 raw delta；不传的主栏原样。结果：页1/页4 700→1040 drift0.47/0.48，页4 1040→700 0.48，bad0、errors[]；主栏夹具 top0/mid0.57 仍 PASS；`zoom-gesture`72。
