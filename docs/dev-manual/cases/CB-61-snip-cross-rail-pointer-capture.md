# CB-61 · 框选复制拖过右侧工具条中断（H93）

- **状态**：已修（H93，2026-12-23）；定向单测通过；真实组件 + 无头 Edge 探针 **60 checks** 通过（独立 Edge 复跑）；**未在真实 DSH 壳内手测**；其它工具/触屏未覆盖。
- **关联功能卡**：[标注与白纸](../features/annotations-blanks.md) · [PDF 阅读与导航](../features/pdf-reading.md)
- **相关事故**：[CB-55](CB-55-white-paper-invert-and-text-drag.md)（H88 白纸反色/文本拖动/区域复制）
- **证据**：仓库外 `.dsh-scratch/snip-rail-probe/real-probe.mjs`（真实 `ReaderView` 单页/连续 + 真实 `SidePdfView` pane 单页/连续、真实 `theme.js` CSS、无头 Edge；共享 CDP 93 同时被其它探针占用时会抢焦点，独立 Edge 复跑通过，勿把共享端口失败当产品问题）。

## 现场

- 2026-12-23 H88 新增「框选复制」后，主阅读器里拖框正常；**在分栏 `SidePdfView` 里把选区拖到右侧工具条（rail）上再松手，拖框会中断/不裁剪**，看起来像框选被工具条吃掉。分栏左右两侧都挂 `SidePdfView`，两边都可能出现。
- H88 的实现里主栏 `ReaderView` 在拖框起点已对 capture 层调用 `setPointerCapture`；`SidePdfView` 没有。分栏的编辑层还把 `pointerleave` 接成 `editUp`，指针一离开预览进入 rail 就结束拖框并清掉草稿。
- 不能靠“给 rail 设 `pointer-events: none`”绕过：rail 必须继续响应悬停/点击，而且指针离开预览层时 `pointerleave` 已经发生；关掉 rail 命中只会让工具条失效，不解决 capture 缺失。

## 根因

1. **分栏拖框起点没有 pointer capture**：`side.js` 的 snip 分支只记 `snipLayerRef.current = event.currentTarget` 和 draft，没有 `setPointerCapture(event.pointerId)`；指针越过预览/rail 边界后，后续 `pointerup` 落到 rail 或窗口，不会稳定回到抓取层。
2. **`pointerleave` 被当成拖框结束**：分栏 `editUp` 直接接在编辑层的 `onPointerLeave` 上；H88 的 snip 草稿在离开预览层时被取消/清理，而不是继续跟随指针。主栏没有这个问题，所以只有分栏复现。
3. **缺少丢失 capture 的 window 兜底**：一旦 capture 未生效或中途丢失，分栏的 move/up 没有 window 级监听；左右分栏共用同一个组件/路径，另一边也会复现。

## 修复（H93）

- `src/client/features/reader/side.js`：
  - `editDown` 的 snip 分支在起点对抓取层 `setPointerCapture(event.pointerId)`（`try/catch`，capture 不可用时降级到 window 兜底）；draft 记录 `pointerId`。
  - 抽出 `endSideSnip(event)`：`pointerleave` 返回 true 但**保留**草稿（继续拖），`pointercancel` 清草稿且不裁剪，`pointerup` 只裁剪一次；事件 `pointerId` 与 draft 不同则忽略。
  - `editUp` 在 snip 草稿存在时忽略 `pointerleave`；新增 window 级 `pointermove`/`pointerup`/`pointercancel` 兜底，按冻结的页面矩形继续更新/收尾，rail 不再能吞掉移动或松手。
- `src/client/features/reader/reader.js`：主栏 draft 记录 `snipLayerRef`/`pointerId`，并补 window `pointermove` 兜底；已被抓取层处理的事件在 window 监听里跳过，避免重复更新。H88 的裁剪、剪贴板、token 作废与提示逻辑不变。
- 不改 rail 的 `pointer-events`/布局、不改 H88 的 `snip.js` 裁剪口径、不新增工具/存储键；`test/reader-snip-wiring.test.mjs` 29→**32**（capture 起点、离开保留/取消语义、window 兜底）。

## 防回归与验证

- 单测：`reader-snip-wiring` **32/32**（含“分栏在起点对活动层 setPointerCapture”“离开保留且只在 pointercancel 取消”“分栏有 window move/up/cancel 兜底”“主栏 window move 跳过已由 layer 处理的移动”）；`reader-snip` **43/43**；`node --check` 关键源文件/测试、`git diff --check` 0。
- 真实组件 + 无头 Edge（仓库外 `snip-rail-probe/real-probe.mjs`）：**60 checks passed**，覆盖真实 `ReaderView` 单页/连续 + 真实 `SidePdfView` pane 单页/连续，跨已聚焦 rail 的拖框与裁剪成功；另有最小探针。共享 CDP 93 同时被其它探针占用时会抢焦点，独立 Edge 复跑通过。
- 未在真实 DSH 壳内手测；未测其它工具（笔/文本/选择/形状）在同类跨 rail 路径下的行为；触屏/触控笔未覆盖；`client.js` 已重建 3337.2 KB（3,417,322 bytes）、`client-build` 16/16。

## 风险/边界

- 真正在 Electron/DSH 分栏里用鼠标拖框跨 rail、跨 iframe 边界的整链仍需重启后手测；真实组件探针用真实 `SidePdfView` 与 CSS，但不是宿主窗口。
- 只有框选复制补了 capture/window 兜底；其它工具仍按 H88 的既有 pointer 流程，未顺带修改。
- 触屏、触控笔、无 pointer capture 的老浏览器/webview 依赖 window 兜底；本轮未真机覆盖。
- `pointerleave` 保留草稿依赖 window 的 `pointerup`/`pointercancel` 一定到达；若窗口失焦后没有结束事件，草稿会保留到下一次拖框/Escape（Escape 仍静默取消）。这是兜底路径的边界，本轮未单独测失焦。
