# CB-21 · 新版思维导图的画布交互被 studio 路径整段跳过

- **状态**：已修并被真实 Chrome 夹具覆盖（H21）；**待用户重启/重载 DSH 后在宿主 iframe 手测**。
- **关联功能卡**：[思维导图](../features/mindmap.md) · [CB-06 静态测试假绿](CB-06-static-tests-vs-real-host.md) · [CB-05 嵌入 iframe 控件](CB-05-embedded-controls-and-host-chrome.md)

## 现场（用户报告）

- C 聚焦图谱左侧「概念目录」整块固定展开，不能收起；收起应让中间一步邻域获得空间而不是留一块空白。
- 滚轮上下不能移动画布、Shift+滚轮不能左右移动、Ctrl+滚轮不能以鼠标为中心局部放大；没有整体替代的手势。
- 这不是“浏览器抢了快捷键”，而是新版 C/A 阅读层（`html-studio-client.js`）接管了 `mm-canvas-root` 后，旧的平移/缩放控制全都被跳过。

## 根因

1. **render 路径切换后没有同步交互契约**：`renderCurrentCanvas` 在 `studio.canRender()` 时调用 `studio.render()`；studio 用 `.mm-studio-shell/.mm-studio-paper/.mm-studio-board` 替换旧 `.mm-world`，把所有 2560px 板用 `fitBoard()` 缩放进 iframe。`html-client.js` 的 `zoomAt/applyTransform` 仍只操作 `.mm-world`，所以 `+/-/0/F` 与滚轮缩放对 studio 无效。
2. **事件被提前返回**：studio 存在时 `onWheel`、`onPointerDown`、`onKeyDown` 直接 `return`；旧测试只验证这些函数作用于 legacy 画布，因此完全没覆盖 studio active 的真实路径（测试假绿，同类见 CB-06）。
3. **新样式隐藏了旧 zoombar**：`mindmap-studio.css` 的 `html[data-mm-style] .mm-zoombar{display:none!important}`，旧的可见缩放按钮不再提供兜底；用户只剩手势/键盘，而它们又被跳过。
4. **目录没有折叠模型**：`focusShellHtml` 只输出固定 `.workspace{grid-template-columns:608px 1424px 528px}` 与静态 `.directory`；没有状态、按钮、CSS 折叠布局，也没有重算中央三列位置/边线几何。

## 修复（H21）

- **studio 真正拥有视图状态**：`currentScale / fitScale / fitMode / dirCollapsed`；`fitBoard(auto)` 仅在 fit 模式自动重算，手动缩放后 resize 保留；`fitBoard(true)` 是「适合窗口/F」重置回 fit + 左上角；同 map/同 style 的 `render()` 保留手动 zoom+scroll（点选邻接概念后仍保持局部放大），换图/换样式才重置。
- **滚轮映射**（studio 实际画布与 legacy 回退一致）：
  - 普通滚轮：按 `scrollTop` 上下平移（同时吸收触控板 `deltaX`）；
  - Shift+滚轮：按主 delta 改 `scrollLeft` 左右平移；不改变 zoom/垂直位置；
  - Ctrl/Meta+滚轮：`currentScale * exp(-deltaY*0.0022)`，限制 0.1–8；以鼠标下的 board 坐标为中心，先量 `paper` 前后边界与 scroll，再补偿 `scrollLeft/Top`，实现真正的**指针锚定局部放大**；
  - deltaMode line/page 按 16/400 换算；浮层/侧栏/zoombar 不抢滚轮。
- **核心 delegate**：`studioViewOn()` 同时检查 `studio.active() && studio.canRender()`，防止 rail 不匹配走 legacy 回退时误调 studio；`fitView/zoomAt/zoomBy/panBy/onWheel` 在 studio 模式下委派；`onKeyDown` 不再整体跳过 studio，`+/-/0/F/方向键` 生效；`toggleFocus`/全屏变更用 `reflowAfterChromeChange()`（手动缩放不重置）；`getState()` 增加 studio 的真实 zoom/fitMode/scroll/directoryCollapsed。
- **目录折叠**：`focusShellHtml` 概念目录头部新增真实按钮 `[data-mm-dir-toggle]`（`aria-controls="mm-concept-directory"`、`aria-expanded`、aria-label/title），点按钮切 `is-dir-collapsed`；折叠时目录缩为 64px 竖向 rail（保留 toggle + 竖排「概念目录」），释放宽度给中央：
  `.workspace{grid-template-columns:64px 1968px 528px}`，中央三列用 `calc(50% - 664px / -284px / +216px)` 重新居中，调用 `redrawGeometry()` 重画边线；再次点击展开。暗/明两套沿用既有 studio 色板（新增 toggle 使用既有 `--surface/--line/--muted/--amber`，浅色补对应既有纸色值）；不删任何既有按钮或数据。
- **可访问性/状态**：toggle 是真实 `<button type=button>`，键盘 Enter/Space 可操作；aria-expanded/aria-label 与折叠状态同步；焦点可见；同一次页面会话内切换 C/A、选节点、主题变化不丢折叠状态。
- 无新增路由、事件名、存储键、schema 或依赖；`package.json`/`client.js` 未改（`packages/math-figure` 的 `/map` 页面直接读这些源文件）。没有生成任何模型调用。

## 防回归（已跑证据）

- Node 守门 `test/mindmap-pan-zoom.test.mjs`：**18/18 PASS**。覆盖 delegate、studio 拥有状态、Shift/Ctrl 映射、指针锚补偿、same-view re-render 保视角、fit 重置、目录按钮/aria/手风琴状态、64px+1968px 布局、light/dark token、回退 guard。
- 真实 Chrome CDP（`.dsh-scratch/mindmap-parity/prove-panzoom.mjs`）：**32/32 PASS**。真实 `Input.dispatchMouseEvent mouseWheel` + `Input.dispatchKeyEvent`：
  - focus dark：目录真实点击收起/展开（无横向溢出，中心宽度 890→1230，按钮始终可命中）；普通滚轮只改 scrollTop；Ctrl+滚轮前后同一 board 点在指针下误差 ≤2px；Shift+滚轮只改 scrollLeft；点选可见邻接概念后 zoom/scroll 保留；`+/-/0/F` 生效；无 console/exception。
  - rail light：普通/Shift/Ctrl 滚轮均生效；无 directory toggle（轨道图没有概念目录）。
  - 1280/1600/1920 × 明/暗：收起后按钮可见/可命中/浅色按钮为亮纸色、无横向溢出。
  - 截图在 `.dsh-scratch/mindmap-parity/shots/panzoom-*.png`。
- 已有 9 个 `mindmap-*.test.mjs`（含 core 383、html 181、reading-style 27、f-actions 60、layer/json repair 等）全 exit 0；全量 `test/*.test.mjs` **244/244 exit 0**。另用 34 节点非六线 rail fallback 夹具（`.dsh-scratch/integration-rail-fallback-light.html`）跑 `prove-panzoom-fallback.mjs` **5/5 PASS**：legacy 画布普通滚轮上下、Shift 左右、Ctrl 缩放均生效。
- **未覆盖/风险**：本轮未重启承载会话的 DSH；真实 DSH 内嵌 iframe 的 wheel/keyboard、明暗与折叠需要用户重载后手点。Chrome 夹具是无头真实浏览器，不等于 DSH Electron 的最终手势/触控板表现。旧 legacy fallback 的滚轮语义也已改为新映射，已用合成回退夹具验过，真实「A 轨道图」回退样章仍需再看一次。`+/-/0/F` 在导出只读页同样可用；没有新增可见 zoombar（新样式仍按原设计隐藏它）。折叠状态只在当前页面会话内保留，刷新页面默认展开。
