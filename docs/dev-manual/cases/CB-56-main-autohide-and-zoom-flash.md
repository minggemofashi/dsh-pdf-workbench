# CB-56 · 主栏自动收起轻微上滑即展开；放大缩小整屏闪/空白带/跳页

- **状态**：已修（H89，2026-12-23）；定向单测 + 真实无头 Edge 探针通过；**待用户重启 DSH 后真机手测**。H92 复测发现 H89 未覆盖的三处缩放残余，见 CB-60；本卡 H89 记录保留为当时范围。
- **关联功能卡**：[PDF 阅读与导航](../features/pdf-reading.md) · [设置、外壳与环境](../features/settings-environment.md)
- **相关事故**：[CB-30](CB-30-autohide-layout-zoom-anchor-and-scroll-restore.md) · [CB-32](CB-32-sidebar-fit-width-jitter.md) · [CB-35](CB-35-split-autohide-near-top-oscillation.md) · [CB-36](CB-36-continuous-wheel-writing-pad-bounds.md) · [CB-54](CB-54-autohide-expand-first-frame-flash.md) · [CB-60](CB-60-continuous-zoom-jump-and-fit-double-compensation.md)

## 现场

- 2026-12-23 用户报两件事：①主栏（单页/连续）自动收起隐藏后，轻微上滑又立刻打开，“功能没有完全对齐”分栏；②使用放大/缩小时屏幕会闪一下。
- 缩放症状：顶栏已自动收起时用 Ctrl+滚轮/键盘/Fit 缩放，整屏闪一下（顶栏滑下 + 内容位移）；主栏连续模式在非首屏缩放时页面先跳一帧/被拉回页顶；分栏 +/−、菜单或捏合缩放出现空白带/跳页。
- H87 刚修过“鼠标移到顶部展开时整屏闪”（[CB-54](CB-54-autohide-expand-first-frame-flash.md)）；本卡是缩放/自动收起不同触发路径。

## 根因

1. **主栏没有和分栏共用 hold，且判据是“任意向上”**：`chrome-autohide.js` 的 `onWheel` 对非分栏 `reveal = true`，任意 `deltaY < 0`（含 Ctrl+滚轮放大、惯性回弹、非舞台目标）立即清 latch；`reduceChromeAutoHide` 的 `scroll` 分支在 `delta < -0.5` 时也清 latch。`splitHold` 只在分栏生效，所以主栏轻微上滑就展开；分栏则要求正在滚的栏真实上滑到逻辑顶。
2. **缩放被自动收起误读成用户上滑（整屏闪）**：Ctrl+滚轮在 root capture 已写 `lastWheelAt`（`reader.js` 的 Ctrl+wheel 处理在更内层），放大立即召回；缩小的 180ms settle 后 `scrollToPage` 程序上滚落在 300ms 窗口内，`onScroll` 当作用户滚动清 latch；`evaluate`/MutationObserver 也会因程序滚到顶而展开。结果顶栏 240ms 展开 + 高度补偿 + 缩放重排同场。
3. **主栏普通缩放 settle 一次性重排**：`applyPageZoom` 手势阶段跳过 anchorTop 以上页，settle 却对所有已挂载页写尺寸；`ContinuousView` ghost 槽在 React 提交时按新 scale 重算；H49 只给 fit 预览传 `allPages+ghost`，普通 zoom 没有。锚点只记“顶页”并在被动 `useEffect` 里 `scrollToPage` 到页顶 → 先画一帧错位，页中阅读被拉回页顶。
4. **直改 scale 的路径没有预览/拉伸**：Fit 按钮（旧 `captureZoomAnchor()+onFit`）、F 键（旧直接 `readerFit()`）、Ctrl+±（旧直接 `readerZoom()`）、分栏 `zoomTo`/Fit/auto-fit/follow 直接 setState；旧 canvas 不拉伸，而 `ReaderPage` 的 minHeight 立即按新 scale 变大，paint-queue 一页一帧重栅格 → 空白带；锚点仅页顶，Fit 的 null→numeric 第二段回退到可能滞后的 `reader.page`，可能跳回上一页；分栏捏合每个 wheel 事件重排一次。
5. **例外仍在**：iframe 已顶向上滚轮需脚本上报；顶部热区/DSH 标题条/菜单/白纸滚轮上滑仍可召回；拖滚动条不改变 chrome 状态（H43 保留）。

## 修复

- **自动收起统一规则**（`chrome-autohide.js`）：
  - `splitHold` 改为所有布局共用的 `recallHold`：折叠后 `away` 固定为 true；只有当前滚动区的真实上滑到逻辑顶（主栏/分栏 PDF 走滚轮；iframe 内 wheel/touch 由脚本上报；连续模式用 `stageTopInset` 扣页首 pad；iframe 用 top<=4）或白纸滚轮上滑才清 latch。主栏与分栏同一规则；两栏都离开顶部才收起、`chromeStagesAway` 的 `every` 不变。
  - `onWheel` 忽略 `ctrlKey/metaKey/shiftKey`；只认 `TRACKED_REGION_SELECTOR` 或 `.md-blank-viewport`；mark-tool 的 `.md-canvas-capture` 经 `.md-reader-stage-host` 映射到同 host 的 stage；排除 `.md-note-editor`/`.md-rail-panel`。滚轮 up 仅在 `atLogicalTop` 时才直接召回，否则交给 `onScroll`/`onInnerScroll`。
  - 300ms 窗口增加 `lastWheelDirection` 方向匹配：滚动条拖拽/程序滚动/补偿滚动方向不符时忽略；`evaluate` 在 hold 下不会因 `away=false` 自动展开（resize/mutation/补偿都不行）。
  - 新增 `features/reader/scroll-intent.js`：`markProgrammaticScroll` 160ms；`page/view/reader/side/panel` 在 `scrollToPage`、fit/zoom 锚点、模式重置、padTop、单页 landing 写入前标记；`onScroll` 先更新基线再跳过程序滚动；真实 wheel 在 `onWheel` 清除标记。
  - 保留：顶部热区/DSH 原生标题栏/菜单召回（hold 不拦指针/菜单路径）、600ms linger、拖中缝不召回、iframe 顶部上滑上报、H87 首帧补偿。
- **缩放的统一精确锚点**（`view.js`/`page.js`/`reader.js`/`side.js`）：
  - `view.js` 抽出并导出 `captureViewportAnchor`（页 + fraction + reference，含 H48 页号带/页缝回退）、`restoreViewportAnchor`（按 box 或页号重解析，写 scrollTop 并标程序滚动）、ghost 槽缩放、`applyScalePreview`（同步 `applyPageZoom` gesture+settle+allPages 拉伸旧位图，再恢复锚点）；fit 预览复用同一套。
  - `page.js applyPageZoom` 支持 `allPages` 并标记程序滚动；`paintPageCanvas` 离屏整帧替换保持不变。
  - 主栏 `reader.js`：`zoomStep`（+/−、Ctrl+滚轮、键盘 zoomIn/zoomOut）开始时抓精确锚点、清 landing timers；每帧 `applyPageZoom(allPages:true)` + `scaleGhostSlots` + `restoreViewportAnchor`，settle 同样拉伸+恢复；取消恢复 ghosts/锚点；每次输入刷新 `jumpingUntil`。scale 恢复改用 `useLayoutEffect`，跨 fit/zoom 的 null→numeric 用同一锚点，continuous 保留 80/240/600/1000 重试，单页/连续都支持；无锚点时才回退 `scrollToPage`。
  - 主栏 Fit 按钮/F 键统一 `fitExact`：抓精确锚点、`fitResizePreview`、用 page 1 宽度算 `fitScale` 后 `applyScalePreview` 拉伸旧位图，再 `onFit()`；锚点跨 fit 两段提交保留；`fitExact` 取消进行中的 zoom 手势。
  - 键盘 zoom/Fit 从 `panel.js` 移到已挂载的 `ReaderView`（不再操作未挂载的单栏视图）；分栏则挂到聚焦 `SidePdfView`（`paneMode && paneFocused`）。
  - 分栏 `side.js`：按钮/菜单/Ctrl+滚轮改走 `createZoomGesture`（`allPages+ghost` + 逐帧精确锚点）；Fit/auto-fit/follow/跟随主栏缩放用 `captureSideZoomAnchor` + `applyScalePreview`；`lastSideScale` 改 `useLayoutEffect` 精确恢复（连续 rAF+重试，单页也支持）；`holdSideJumping` 1200ms 兜底防 `jumping` 卡死；`onSideFitStart` 与直接变更互清锚点；`scrollToPage`/模式重置标程序滚动。
  - Ctrl+滚轮处理接受 `.md-reader-stage-host`，mark-tool 指针层也能缩放。
- **旧测试按新口径更新**：`chrome-autohide` 99→108（单栏轻上滑保持收起、到顶才清、程序滚动/方向、Ctrl/Meta/Shift 与非舞台、capture 层、`recallHold` 统一）；`zoom-gesture` 72→83（锚点 helper、allPages+ghost、直接拉伸、分栏手势/键盘、程序滚动标记）。旧 `.dsh-scratch/probe-single-recall.mjs` 的“单栏小上滑立即召回”断言已过时，由 `probe-main-recall-v2.mjs` 取代。

## 防回归与验证

- 定向单测全 exit 0：`chrome-autohide` **108**、`zoom-gesture` **83**、`continuous-wheel-bounds` **7**、`reader-continuous-scroll` **9**、`split-shortcuts` **22**、`split-page-memory` **21**、`paint-buffer` **4**、`paint-queue` **14**、`workspace-split` **361**、`reader-polish` **52**；另跑 35 个 reader/side 相关测试全 PASS；`node --check` 关键源文件/测试、`git diff --check` 0；全量 client bundle 构建到临时文件成功（3253.5 KB）。
- 真实无头 Edge（仓库外 `.dsh-scratch`）：
  - `probe-main-recall-v2.mjs` **7/7**：主栏轻上滑保持收起；`scrollTop` 直接写顶不展开；真实上滑到顶展开；顶部热区召回；滚动条/程序滚动不误展开等。
  - `probe-split-recall.mjs` **6/6**：分栏轻微上滑不展开、到顶才展开、展开过渡无纵向滚动条。
  - `probe-autohide-paint.mjs`：悬停展开首帧 `maxTimerDeviation` **0.4375px**（H87 后复测）。
- 未重启真实 DSH、未做真机手测；未跑全量（已跑 48 项 reader/blank/mindmap/theme 定向测试与 3 个真实浏览器探针）；`client.js` 已重建 3279.6 KB，`client-build` 16/16；`docs/changes/next.md`/common-bugs/README/history 由 lead 汇总。

## 风险/未覆盖

- **H92 复测补充（2026-12-23）**：用户复测 H89 后连续缩放仍跳/抖，真实复现查出三处残余（分栏 `jump` 不返回值、`.md-reader-stage` 原生 scroll anchoring 双补偿、主栏 Fit pad+scale 同提交双补偿）；修复与前后数据（分栏 Ctrl+= 665→1.58px、主栏 Ctrl+= auto 409→0.02px、Fit 409→0.01px）见 [CB-60](CB-60-continuous-zoom-jump-and-fit-double-compensation.md)。`zoom-gesture` 83→**87**；H89 的自动收起、预览、锚点与 `scroll-intent` 保留，H89 记录不回改。H92 仍未重启真实 DSH、单页未单独复测、触屏/触控板手势/滚动条拖拽未全部覆盖；`client.js` 3337.2 KB 已重建。
- 真机需重启 DSH 手测：主栏轻上滑/到顶、顶部热区/标题栏/菜单；Ctrl+滚轮、+/−、F、Fit、分栏按钮/捏合/菜单/键盘；连续中后段页缩放/Fit 是否仍有空白/跳页；fit 动画与真实 pdf.js raster 耗时未测。
- 父页只监听 wheel（`touchmove` 仅 iframe 脚本有）；触屏主栏滚动不改变 chrome，隐藏后触屏召回依赖顶部热区/标题栏/菜单；真机触摸未验证。
- zoom 手势现在对全部已挂载页 + ghost 槽逐帧写 transform/minHeight；大章节（300 页，ghost 很多）的每帧 DOM 开销未实测；真实滚轮/触控板连续捏合仍需手测。
- Fit/Fit 键先 `getPage(1)` 取基准宽度再拉伸；真实 PDF 首次解析延迟与真实侧边栏动画时长未自动测量；fit 预览/侧栏夹具仍是近似。
- 程序滚动抑制依赖 160ms 标记 + 300ms wheel 窗口 + 方向匹配；极端长时间 scroll anchoring / 第三方脚本写 `scrollTop` 仍可能落在窗口外；hold 保证隐藏态不被普通程序滚动展开。
- 分栏键盘缩放为本轮新增（聚焦 pane）；`split-shortcuts` 仍保持 22 条既有断言，新增键盘行为需手测。
