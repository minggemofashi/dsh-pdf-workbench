# CB-05 · 嵌入 iframe 的「放大阅读/专注/右工具条」在宿主里失效

- **状态**：代码/夹具已修；待用户重启 DSH 手测（H16，commit `2bd685b`）。
- **关联功能卡**：[思维导图](../features/mindmap.md) · [阅读器与工作台](../features/reading-workspace.md)

## 现场（已实机复现）

- 真实 DSH c17 思维导图点「专注」：只有按钮文字变成“退出专注”、顶栏发生换行；画布区域没有变大，没有任何沉浸感。
- 点「放大阅读」：DSH 页面毫无变化，也没有新窗口出现（DSH 使用 Electron，主窗有弹窗策略）。
- 不论思维导图还是 HTML 习题页，右边始终浮着 PDF 的折叠小箭头/工具条，打开后全是 PDF 标注按钮，对当前 HTML 页毫无作用。

## 根因（三处独立）

1. **专注只加了同尺寸的 fixed 层**：`.mm-app` 本来 `height:100vh`，`.mm-app.is-focus{position:fixed;inset:0;width:100vw;height:100vh}` 在 iframe 里尺寸没有变化；顶栏、左目录、右档案都不隐藏，只是重新 fitView 一次，所以肉眼近似没效果。
2. **放大阅读依赖 `target=_blank`**：`html.js` 的 `[data-mm-popout]` 是普通 `<a target="_blank">`，但 DSH 桌面主窗 `lib/main.js` 用 `setWindowOpenHandler`：http(s) 走 `shell.openExternal(url)` 后 `deny` 弹窗。于是它要么由系统浏览器打开（没有 DSH 会话/用户看不到），要么被静默丢弃；在 DSH 内永远没有可见效果。普通无头 Chrome 会新开 tab，所以独立页面测试误以为通过。
3. **PDF 工具条没按舞台隐藏**：`ReaderView` 无论内容是什么都渲染 `.md-rail-wrap` 与 `.md-rail-tab`；`flux-style.js` 只对 `[data-chat-stage='true']` 隐藏。`ReaderView` 写了 `data-addon-stage`、`data-blank-stage`，但 HTML 舞台根本没有 `data-html-stage`，也没有规则隐藏 HTML/addon/blank 舞台的 rail。

## 修复

1. `html-client.js`：`[data-mm-popout]` 的点击由 `onCoreClick` 拦截：`e.preventDefault()` → `toggleReadingFullscreen()` → `document.documentElement.requestFullscreen()`；监听 `fullscreenchange/webkitfullscreenchange`，同步 `.is-reading-fullscreen`、`data-mm-reading-fullscreen` 与按钮文字「放大阅读 ↔ 退出放大」；拒绝/无 API 时 toast 提示而不是静默。保留 href/target 只作无 JS 回退。
2. `html-style.js` + `html.js`：专注模式 `.mm-app.is-focus .mm-topbar{display:none}`；在 `.mm-app` 尾部输出 `.mm-focus-exit` 浮动按钮（`data-mm-action="fullscreen"`，文字退出专注）；`.mm-app.is-focus .mm-focus-exit{display:inline-flex}`；打印隐藏该按钮。`toggleFocus` 保留设置 `is-focus`、fitView/buildMinimap；studio 的 ResizeObserver 会自动 fitBoard；Esc 走 onKeyDown `toggleFocus(false)`。
3. `split.js` `AddonTabStage` iframe：`allowFullScreen:true`、`allow:"focus-without-user-activation *; fullscreen *"`（sandbox 原有 allow-same-origin 等保留）。没有这个 allow，iframe 里的 requestFullscreen 会被 Permissions Policy 拒绝。
4. `features/reader/reader.js` `.md-reader` 增 `data-html-stage`；`src/client/app/theme.js` 加规则：`[data-html-stage=true]`/`[data-addon-stage=true]`/`[data-blank-stage=true]` 下 `.md-rail-wrap`、`.md-rail-tab` 全部 `display:none !important`。chat 舞台的隐藏逻辑保持在 flux-style.js，不动。

## 防回归

- `test/mindmap-html.test.mjs` 181、`mindmap-reading-style` 27、`mindmap-f-actions` 60、`workspace-addon-tab` 108、`workspace-split` 361、`theme-scope` 17 全过。
- 真实 Chrome 指针/键盘（`.dsh-scratch/mindmap-parity/prove-controls.mjs`）17/17 PASS，覆盖 `focus-dark` 与 `rail-light`：
  - 点专注：顶栏 computed `display:none`、stage 高度增加、`.mm-focus-exit` 可见且可点、无横溢；Esc 与按钮都能退出恢复；
  - 点放大阅读：`document.fullscreenElement===document.documentElement`，标签变「退出放大」，再点退出恢复。
- 与宿主同 sandbox + `allowfullscreen` 的本地同源 HTTP iframe 测试（`.dsh-scratch/mindmap-parity/prove-iframe-fullscreen.mjs`）：内层/顶层 fullscreen 都 true，标签「退出放大」。
- `test/feature-parity-guards.test.mjs` 8 条包括：非 PDF rail 隐藏选择器、专注 CSS、popout 拦截/preventDefault/requestFullscreen、iframe allowFullscreen、`data-html-stage`。

## 未覆盖

- 尚未重启当前 DSH：右栏隐藏与 Electron WebView 的真实 Fullscreen 仍需用户重载后手测。
- 如果宿主将来改变 WebView 的 fullscreen 权限，`requestFullscreen` 的拒绝会弹出 toast，不会无声失败；但届时需换宿主层放大方案。
- 专注模式刻意隐藏整个顶栏（所以看不到样式切换/搜索/编辑），退出靠右上角按钮或 Esc；不是故障。
