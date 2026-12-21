# CB-36 · 连续模式滚轮能滚进页首/页尾预留的书写空白

- **状态**：已修（H56）；定向单测 + 无头 Edge 连续 PDF 真实滚轮/拖动探针通过，**待用户重启 DSH 后真机手测**。
- **关联功能卡**：[PDF 阅读与导航](../features/pdf-reading.md)

## 现场

连续阅读时页首第一页上方、页尾最后一页下方各有一块与页高等高的书写留白（`ContinuousView` 的 `.md-reader-plane-pad`），供手形拖动页面后在纸外空白处写字。用户报告滚轮可以一路滚进这两块空白；要求滚轮只能到真实第一页顶和最后一页底，那个位置只有手形工具拖动才能抵达。

## 根因

- `.md-reader-continuous` 把上、下 pad 当作普通滚动内容，没有针对滚轮的边界；原生滚动范围一直到 `scrollHeight - clientHeight`，即把上下 pad 都算进去。
- 分栏与其他 chrome 判定直接用 `scrollTop > 4`，在带 pad 时也把“页首空白中的位置”误当成已经离开文档顶部。

## 修复

- `src/client/features/reader/view.js`：`PdfViewer` 仅在 `mode==='continuous'` 时给 stage 挂非 passive 的 `wheel` 监听；从实际挂载的 `.md-reader-continuous` 读取首/尾 `.md-reader-plane-pad` 的高度，按 `min=topPad`、`max=max(min, scrollHeight-bottomPad-clientHeight)` 计算真实页内容范围。只拦截会越界的纯纵向滚轮（`deltaMode` 换算；Ctrl/⌘ 缩放、Shift 横滚与已 preventDefault 事件不碰），越界时 `preventDefault` 并设到边界，范围内仍走浏览器原生滚轮。
- `clampContinuousWheelScroll()` 是纯函数并导出供 `test/continuous-wheel-bounds.test.mjs` 验证。手形拖动的 `scrollDrag` 直接写 `scrollTop`，完全不走该拦截，仍可进入上下 pad；主栏与分栏共用同一 `PdfViewer` 规则。
- `chrome-autohide.js` 的 `stageTopInset()` 同步使用首 pad 高度，收起/召回顶部口径与滚轮边界一致。

## 防回归与验证

- `node test/continuous-wheel-bounds.test.mjs` **7/7**：范围内不拦截、上下越界夹到边界、line/page 模式换算、源码接线、手形拖动入口保留。
- 无头 Edge `.dsh-scratch/probe-wheel-bounds.mjs` 加载真实 `PdfViewer` 连续夹具（真实 `.md-reader-continuous` 页与上下 pad，42 页假文档）：真实 `mouseWheel(-5000)` 从 `scrollTop=1056` 到 `936 == topPad`（不再进 top pad）；继续上滚不变；`mouseWheel(+100000)` 停到 `max=40370`（距原生底 `41306` 少 936px）；继续下滚不变；激活 `scrollGrab` 后真实鼠标按下拖动 200px，`scrollTop` 到 `40570 > max`，确实进入底部书写 pad；随后滚轮一拨回到 `40370`。`node test/zoom-gesture.test.mjs` 72、`client-modules` 9、`workspace-split` 361、`client.js` 重建通过。
- 未重启真实 DSH、未跑全量、未做触控板/真机手测；没有把滚动条拖到底、键盘 PgDn 作为本次验收面。

## 风险/未覆盖

- 本修复针对**滚轮**；拖动滚动条、键盘翻页或程序滚动仍可到达 pad（滚动条跟手 H43 不受影响）。若以后要求所有非手形输入都不可进 pad，需另立范围处理键盘/滚动条，不能复用滚动事件硬夹（会与滚动条指针打架）。
- 分栏右侧笔记 iframe 没有这两块 PDF 书写 pad；顶部判定仍按 iframe 自身 `scrollTop`。
