# CB-30 · 自动收起改布局导致 PDF 抖动/习题弹回；缩放后页码改变

- **状态**：已修（H38→H39→H40，现行方案 H40）；H87 另修悬停展开首帧闪（见 [CB-54](CB-54-autohide-expand-first-frame-flash.md)）；相关定向单测 + 无头 Edge 夹具通过，**待用户重启 DSH 后真机手测**。
- **关联功能卡**：[PDF 阅读与导航](../features/pdf-reading.md) · [章节习题](../features/exercises.md) · [CB-08 真实输入](CB-08-input-races-and-scroll.md) · [CB-10 阅读位置](CB-10-pdf-render-page-state.md)

## 现场

用户 2026-12-20 报四个同屏问题：拖 PDF 滚动条时顶部工具栏反复收起展开，且 PDF 位置跟着变；放大/缩小改变 PDF 页码；切出再回习题没有回到上次位置；自动收起时习题视图无法下滑、被弹回。

## 根因

1. `theme.js` 自动收起规则对 `.md-reader-bar/.md-reader-subbar/.md-workspace-tabrow/.md-split-*` 写 `height:0 !important; padding:0; overflow:hidden`，并对白板栏收 `row-gap:0`。这些元素在 PDF/习题 iframe 的普通流上方：一收起，舞台/iframe 立即变高；一展开又变矮。滚动条拖到接近底部时，变矮使浏览器 clamp `scrollTop`（负 delta），`chrome-autohide` 将其读成向上滚并展开，展开后继续下滑再次触发，形成反复收展、位置跳动、下滑被弹回。
2. 连续模式缩放开始时 `applyPageZoom` 会改各页 slot 高度；浏览器重排/scroll anchoring 可能在提交 scale 前触发 `scroll` 的 180ms 防抖上报，把 `reader.page` 改成邻页。缩放提交后的 effect 直接 `scrollToPage(reader.page)`，于是把“邻页”滚到顶部；同时 zoom 的重试不在 `jumpingUntil` 静默窗内。
3. 习题 iframe 的 `restore-scroll` 只在收到消息那一刻 `scrollTop=clamped` 一次；KaTeX/字体/恢复题目会稍后才撑开文档，第一次 clamp 后不再追回原偏移。配合根因 1 的 iframe 高度变化，切出/切回就会只回到更浅的位置。

## 修复

- `src/client/app/theme.js`（H38 曾改成只透明不折叠，H40 按用户反馈撤销）：现行仍是原 `height:0; min-height:0; padding:0; overflow:hidden; border-width:0; opacity:0; translateY(-4px)` + `.md-blank-body row-gap:0` 的 240ms 折叠动画，不保留大块空白带。
- `src/client/app/chrome-autohide.js`（H40）：`appliedHidden` 真正切换时 `beginStabilize()` 在过渡每帧按 `getBoundingClientRect().top` 差值补偿每个 `.md-reader-stage` 的 `scrollTop`，并向 `.md-note-view-frame/iframe.md-artifact-html` 发 `{type:'pdfdesk:inner-scroll-by',delta}`；`INNER_SCROLL_SCRIPT` 收到后立即同向调 `scrollTop` 并 quiet 300ms。380ms 稳定窗内 `evaluate` 不把补偿 scroll 当翻页意图；只有 `top > chromeFoldHeight()+4` 才允许折叠，避免近顶部补偿被 clamp 后反复收展。
- `src/client/features/reader/reader.js`：`captureZoomAnchor()` 在每次新手势第一步（及 Fit 按钮）读取 `slotRefs` 中视口顶边（stage.top+24）所在页，存入 `zoomAnchorPage`；手势开始和缩放提交后设 `jumpingUntil=now+1100` 屏蔽重排/重试被当成翻页；提交后的 effect 用捕获页 `scrollToPage(anchorPage)`，不再读可能被改写的 `reader.page`；正常用户 wheel/pointer 仍可 `takeOverContinuousScroll` 立即接管。
- **H39 补漏**：分栏里的 PDF 不走 `ReaderView`，而是 `side.js` 的 `SidePdfView`。它直接 `setManualScale/setAutoFit/setFollow` 改 `renderScale`，没有滚轮手势。H38 后真实分栏缩放依然从 37 退到 31（用户截图）。补法同源：`captureSideZoomAnchor()` 在 `zoomTo`/Fit/进入 autoFit/follow 前读 `slots` 顶边页，`renderScale` 变化 effect 在 continuous+ready 时 `scrollToPage(anchor)`（复用 80/240/600ms 重试 + 900ms `jumping`）。`zoom-gesture` 63 覆盖。
- `src/host/html-render.js`：`restoreScroll` 增加 generation（防旧重试覆盖新目标），立即应用后 rAF、80ms、240ms 重试同一目标；`wheel/touchstart/pointerdown/keydown` 或 `focus-address` 会取消重试；`INNER_SCROLL_SCRIPT` 新增 `pdfdesk:inner-scroll-by`。配套 `HTML_RENDERER_VERSION 29→30→31`、`CHAPTER_BANK_RENDERER_VERSION 10→11→12`，旧产物和 canonical 按节页缓存自动换新。

## 防回归与验证

- `node test/chrome-autohide.test.mjs` **95**：折叠规则高度归零 + 逐帧补偿/iframe 消息/阈值/静默检查；`node test/zoom-gesture.test.mjs` **63**：单栏与分栏 zoom 都捕获顶页并滚回；`node test/html-render.test.mjs` **569**：恢复滚动在文档长高后重试到 6000；`node test/artifact-html.test.mjs` **128**、`chapter-exercise-bank` **33**；`client-build` 16；`node --check client.js`；`build:client` 成功。
- H40 无头 Edge `.dsh-scratch/h38b-autohide-verify.mjs` **3/3 PASS**（真实 React hook + 重建 fixture bundle + 真 wheel）：双栏 chrome 高度→0 且 stage top≤44（无空白带）、已滚左栏 paper 在 240ms 折叠前后视口位置误差≤3px、700ms 后仍 collapsed 不反弹；截图 `.dsh-scratch/h38b-autohide-folded.png`。H38 的 `h38-interaction-check` 只验证了延迟恢复滚动，其“容器高度不变”断言已被 H40 取代。
- **H43 再补（滚动条跟手）**：H40 的逐帧 `scrollTop` 补偿在滚动条拖动时与浏览器按指针写 `scrollTop` 冲突，滑块乱飘。`chrome-autohide.js` 增加 `lastWheelAt`：直接 stage scroll 仅当 `now-lastWheelAt<=300` 才走折叠状态机；`INNER_SCROLL_SCRIPT` 监听 wheel/touchmove 并发送 `wheel:boolean`，`onInnerScroll` 对非 wheel 只更新 innerFrames。拖滚动条无 wheel → 不改 chrome 状态、不补偿，滑块跟手。Edge `.dsh-scratch/h38c-scrollbar-check.mjs` 真拖条：scrollTop 88→262→438→614→788→964 单调增加、collapsed=null；`h38b` 滚轮折叠 3/3 仍过。`HTML_RENDERER_VERSION 33` / `CHAPTER_BANK_RENDERER_VERSION 14`。
- H39 只跑定向：`zoom-gesture` 63、`client-build` 16、`node --check side.js`、`build:client`（3,158.3 KB）全 0；没有再次启动无头浏览器或全量。
- 按用户要求不再为小 bug 跑全量；未重跑 246 文件全量，也未在真实 DSH 重启窗口里手测（需用户手测）。

## 风险/未覆盖

- H40 恢复内容填满到顶的折叠外观；补偿依赖 `scrollTop` 可回退（顶部前 chrome 总高处不触发自动收起）以及 iframe 新版 `inner-scroll-by`/`wheel` 脚本（缓存版本已升，旧页首次打开重建）。H43 后滚动条拖拽不再折叠/补偿（跟手），滚到顶也需用 wheel/热区/顶栏召回 chrome。真实 DSH 内 iframe 滚动补偿未自动点验。
- 缩放锚点按“视口顶边所在页”保持页号；同一页内缩放前已滚到页中间的精确 y 位置仍会拉回该页顶部（与原 H10 行为一致）。若需保持页内精确位置，另开单元。
- 习题恢复的重试只覆盖 240ms 内长高；超过 240ms 的慢资源完成应已有原内容高度（或用户已滚动接管）。`HTML_RENDERER_VERSION` 已升 33、`CHAPTER_BANK_RENDERER_VERSION` 14，下一次打开旧产物/按节页自动重建。
