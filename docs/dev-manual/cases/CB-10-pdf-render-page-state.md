# CB-10 · PDF 渲染、缩放、分栏按键与页码状态

- **状态**：历史已修 + H10 待真机；涉及 `v0.73`–`v2.1.1` 多个修复；关联 [PDF 阅读](../features/pdf-reading.md) · [CB-08](CB-08-input-races-and-scroll.md)

## 现场

- 连续模式快速滚 30 页，当前页很慢才清晰、旧页抢帧；甚至白页。
- 连续缩放每滚一格白闪一次，当前页被推走，停止后还排队多次重绘/滚回。
- 分栏后方向键完全无效，却可能操作已卸载的单栏 reader；分栏翻到第 3 页点左侧原生会话再回来退回第 2 页；切换模式后立即用滚轮又被旧跳转定时器拉回原页。
- 页码在 1–3 页间回弹，或程序回填滚动被当成用户翻页上报。

## 根因

1. 每页 effect 同时 `page.render()`，当前页帧排在离线页之后；停滚全量量所有 boundingClientRect（T-20261204-N8b / `0325f00`）。
2. 缩放每一格都改 state→取 viewport→全量 raster，还每档写库/4 次 `scrollToPage` 重试（T-20261213-60 / `b08f3c1`）。
3. 全局快捷键没有区分聚焦的 PDF 分栏 pane 与已卸载的单栏 reader，且先 preventDefault；分栏 PDF 的页码只在本地 ref 没写穿统一 `reader.page`（T-20261216-04/08 / `41acb9a`）。
4. 多个位置存储并存：即时 `pdfdesk:page`、本地 ref 快照、Host `/state` 去抖快照；只更新 ref/localStorage 时，重挂先读 `/state` 或旧 `reader.page`，旧快照胜（T-20261218-32 / `500266a`）。
5. 程序跳转/回填滚动与用户真实滚轮未分离，定时重试不识别用户接管（H10）。

## 修复与防回归

- `paint-queue.js`：单飞队列、收集一帧、按离当前页距离出队；每帧只画一张，取消/异常不堵队列；停滚按页码排序、遇首个低于视口顶边的槽就 break。`test/paint-queue.test.mjs`（14）。
- `createZoomGesture`/`applyPageZoom`（`ZOOM_SETTLE_MS=180`）：手势期只 CSS transform，settle 后重绘/写存储/滚动一次；`+/−` 连点合并。`test/zoom-gesture.test.mjs`。
- `paneShortcutIntent` + `useSplitPaneShortcutScope`/`splitPaneOwnsShortcut`/`showSplit`：只让聚焦的原章 PDF/译文 pane 接四类翻页/滚动快捷键；连续模式左右键仅本地横滚 ±96px（`split-shortcuts.test.mjs` 22）。
- `writeThroughPageOf`：聚焦原章 PDF/译文翻页即写 `pdfdesk:page`（最新 ref）；卸载/切章 cleanup 与 `visibilitychange` 兜底；未聚焦/外章/生成 PDF 不写；重挂按最新 `reader.page`。`split-page-memory.test.mjs`（21）。
- 单一页码来源：`setChapterPage`/`reportChapterPage`/`setChapterCount`；程序跳转与用户上报分开，历史 800ms 回声抑制；H10 在真实 scrollport 的 wheel/touchstart/pointerdown（passive）上 `takeOverContinuousScroll`，清 pending retry/jump，不把程序滚动/回填发布为用户位置。
- H10 回归：交接记录在 `docs/changes/next.md` T-20261220-H10；真机手测：改成连续→立刻滚轮，不被拉回；真实触控板/滚轮同样。**H10 写代码时未重启 DSH，全量/夹具通过不等于已真机通过。**

## 相关契约/坑

- 译文 pane 的本地页不能冒充原章共享位置；生成 PDF 的页码/书签走独立文档键。
- 不要为“解决白页”加固定延时；应取消/排优先级并给真实状态写入留单一路径。
- `test/` 里这些是 Node 算法/SSR/静态测试；程序 `scrollTop=...` 不能替代真实 wheel（见 [CB-08](CB-08-input-races-and-scroll.md)）。
