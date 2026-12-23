# CB-54 · 悬停展开顶部工具栏时整屏闪一下（H87）

- **状态**：已修（H87），`client.js` 已重建；**待用户重启 DSH 后真机手测**。已用无头 Edge 夹具 + 真实 React hook 复现并量化首帧位移。
- **关联**：[PDF 阅读与导航](../features/pdf-reading.md) · [设置与环境](../features/settings-environment.md) · [CB-30 自动收起布局与滚动锚点](CB-30-autohide-layout-zoom-anchor-and-scroll-restore.md) · [CB-17](CB-17-theme-dom-and-layout-scope.md)

## 现场

- 2026-12-23 用户报：鼠标移到顶部展开自动收起的工具栏时，能明显感觉到整个画面闪一下。
- 用无头 Edge 夹具（`.dsh-scratch/probe-autohide-paint.mjs`）真实滚轮折叠、指针移到顶部热区、逐帧采样纸面位置：修复前首帧纸面位移约 **83–100px**，下一帧才被 `scrollTop` 补偿追回；修复后首帧最大偏差约 **1.3px**。
- 夹具同时暴露：顶栏的 `.md-reader-bar` / `.md-reader-subbar` 高度过渡在首帧就跳到接近内容高度，只有 padding 在慢慢变；`.md-workspace-tabrow` 则正常插值。

## 根因

1. **高度过渡被 flex 自动最小高度截断**：`theme.js` 的正常态顶栏行没有 `min-height: 0`，折叠态才写了 `min-height: 0 !important`。展开时 `height: 0 → auto` 被内容最小高度立即撑开，padding 仍按 240ms 过渡，首帧就出现大幅布局位移。
2. **属性切换晚于帧的 rAF**：`chrome-autohide.js` 的 `applyVisibility` 在 pointermove 事件里直接切换 `data-chrome-collapsed`。若该事件发生在当前帧 rAF 之后，浏览器会先画一帧未补偿的布局；`stepStabilize` 下一帧才跑，用户看到整屏闪一下。逐帧补偿本身是对的，问题是首帧没有被覆盖。

## 修复

- `src/client/app/theme.js`：正常态顶栏行补 `min-height: 0`，让 `height: 0 ↔ auto` 真正插值；只读疑问层 CSS 同卡 H87 一起加，和本 bug 无耦合。
- `src/client/app/chrome-autohide.js`：新增 `commitVisibility`，把 `data-chrome-collapsed` 的切换延到下一 rAF；`beginStabilize()` 与属性切换在同一帧执行，下一帧 `stepStabilize` 先补偿再画。`visibilityFrame` 在卸载时取消。
- 不改：240ms 时长、缓动曲线、`scrollTop` 补偿算法、折叠状态机、滚动条拖拽规则。

## 防回归与验证

- `node test/chrome-autohide.test.mjs` **99**：新增“属性在帧内切换、`beginStabilize` 与 `setAttribute` 同帧”和“正常态 `min-height: 0`”断言；状态机/补偿/阈值/静默窗原有断言仍通过。
- 无头 Edge 夹具 `.dsh-scratch/probe-autohide-paint.mjs`：展开首帧纸面最大偏差约 1.3px（修复前约 83px）；`.dsh-scratch/probe-single-recall.mjs` **2/2** 折叠/召回仍通过。
- `node test/theme-scope.test.mjs` **17**、`client-build` **16**、`client-modules` **9**、`hook-bindings` **33**、`node --check` 关键文件 0；`npm.cmd run build:client`（3221.8 KB）/`build:host-ui` 0。
- 未覆盖：未在真实 DSH 窗口里手测宿主标题栏/分栏组合；未测后台标签页（rAF 暂停时属性切换会等到可见帧）。

## 风险/边界

- 首帧时序依赖浏览器 rAF/绘制顺序；本修法在无头 Edge 夹具上量化有效，真实 DSH 仍需重启后手测。
- 折叠/展开的布局高度仍按原 240ms 过渡；本次只去掉首帧未补偿和高度截断，不改变时长与缓动。
- 如果页面在后台标签页，`requestAnimationFrame` 不跑，`data-chrome-collapsed` 的切换会延后到标签页可见；这是预期行为。
