# CB-30 · 自动收起改布局导致 PDF 抖动/习题弹回；缩放后页码改变

- **状态**：已修（H38）；相关定向单测 + 无头 Edge 夹具通过，**待用户重启 DSH 后真机手测**。
- **关联功能卡**：[PDF 阅读与导航](../features/pdf-reading.md) · [章节习题](../features/exercises.md) · [CB-08 真实输入](CB-08-input-races-and-scroll.md) · [CB-10 阅读位置](CB-10-pdf-render-page-state.md)

## 现场

用户 2026-12-20 报四个同屏问题：拖 PDF 滚动条时顶部工具栏反复收起展开，且 PDF 位置跟着变；放大/缩小改变 PDF 页码；切出再回习题没有回到上次位置；自动收起时习题视图无法下滑、被弹回。

## 根因

1. `theme.js` 自动收起规则对 `.md-reader-bar/.md-reader-subbar/.md-workspace-tabrow/.md-split-*` 写 `height:0 !important; padding:0; overflow:hidden`，并对白板栏收 `row-gap:0`。这些元素在 PDF/习题 iframe 的普通流上方：一收起，舞台/iframe 立即变高；一展开又变矮。滚动条拖到接近底部时，变矮使浏览器 clamp `scrollTop`（负 delta），`chrome-autohide` 将其读成向上滚并展开，展开后继续下滑再次触发，形成反复收展、位置跳动、下滑被弹回。
2. 连续模式缩放开始时 `applyPageZoom` 会改各页 slot 高度；浏览器重排/scroll anchoring 可能在提交 scale 前触发 `scroll` 的 180ms 防抖上报，把 `reader.page` 改成邻页。缩放提交后的 effect 直接 `scrollToPage(reader.page)`，于是把“邻页”滚到顶部；同时 zoom 的重试不在 `jumpingUntil` 静默窗内。
3. 习题 iframe 的 `restore-scroll` 只在收到消息那一刻 `scrollTop=clamped` 一次；KaTeX/字体/恢复题目会稍后才撑开文档，第一次 clamp 后不再追回原偏移。配合根因 1 的 iframe 高度变化，切出/切回就会只回到更浅的位置。

## 修复

- `src/client/app/theme.js`：`[data-chrome-collapsed="true"]` 只保留 `opacity:0; transform:translateY(-4px); pointer-events:none`（仍配合 inert），**不再改 height/min-height/padding/overflow/border/row-gap**。收起是视觉覆盖，布局盒始终保留；顶部小横条仍提示可用。
- `src/client/features/reader/reader.js`：`captureZoomAnchor()` 在每次新手势第一步（及 Fit 按钮）读取 `slotRefs` 中视口顶边（stage.top+24）所在页，存入 `zoomAnchorPage`；手势开始和缩放提交后设 `jumpingUntil=now+1100` 屏蔽重排/重试被当成翻页；提交后的 effect 用捕获页 `scrollToPage(anchorPage)`，不再读可能被改写的 `reader.page`；正常用户 wheel/pointer 仍可 `takeOverContinuousScroll` 立即接管。
- `src/host/html-render.js`：`restoreScroll` 增加 generation（防旧重试覆盖新目标），立即应用后 rAF、80ms、240ms 重试同一目标；`wheel/touchstart/pointerdown/keydown` 或 `focus-address` 会取消重试。配套 `HTML_RENDERER_VERSION 29→30`、`CHAPTER_BANK_RENDERER_VERSION 10→11`，旧产物和 canonical 按节页缓存自动换新。

## 防回归与验证

- `node test/chrome-autohide.test.mjs` **94**：自动收起 CSS 不再有 height/padding/border/row-gap 归零；`node test/zoom-gesture.test.mjs` **62**：新 zoom 捕获顶页、fit 同样捕获、提交后滚回 anchor；`node test/html-render.test.mjs` **569**：恢复滚动在文档长高后重试到 6000；`node test/client-build.test.mjs` **16**；`node --check client.js`；`build:client` / `build:host-ui` 成功。
- 无头 Edge 定向夹具 `.dsh-scratch/h38-interaction-check.mjs` **2/2 PASS**：真实 theme CSS 下切换 `data-chrome-collapsed` 前后 stage top/height/scrollTop 完全不变且 bar opacity→0；真实 bridge 在高度稍后增长的 iframe 中把延迟恢复滚到目标 1300。
- 按用户要求不再为小 bug 跑全量；未重跑 246 文件全量，也未在真实 DSH 重启窗口里手测（需用户手测）。

## 风险/未覆盖

- 自动收起现在保留顶部占位（不再释放那几十像素内容高度），换取 PDF/习题位置稳定；如用户要求“收起后内容上移但不能改变阅读锚点”，需另做 overlay 布局（本轮不做）。
- 缩放锚点按“视口顶边所在页”保持页号；同一页内缩放前已滚到页中间的精确 y 位置仍会拉回该页顶部（与原 H10 行为一致）。若需保持页内精确位置，另开单元。
- 习题恢复的重试只覆盖 240ms 内长高；超过 240ms 的慢资源完成应已有原内容高度（或用户已滚动接管）。`HTML_RENDERER_VERSION` 已升 30，下一次打开旧产物自动重建。
