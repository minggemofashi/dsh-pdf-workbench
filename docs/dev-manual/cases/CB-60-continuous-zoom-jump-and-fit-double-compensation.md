# CB-60 · 连续缩放仍跳/抖：分栏锚点回退、原生 anchoring 与 Fit 双补偿（H92）

- **状态**：已修（H92，2026-12-23）；定向单测 + 真实 vendored pdf.js/真实组件/CSS 无头 Edge 探针通过；**待重启真实 DSH 手测**；单页未单独复测。H89 的记录与当时证据保留，本卡记录用户复测后新查出的三处残余。
- **关联功能卡**：[PDF 阅读与导航](../features/pdf-reading.md) · [设置、外壳与环境](../features/settings-environment.md)
- **相关事故**：[CB-56](CB-56-main-autohide-and-zoom-flash.md) · [CB-32](CB-32-sidebar-fit-width-jitter.md) · [CB-30](CB-30-autohide-layout-zoom-anchor-and-scroll-restore.md)
- **真实证据**：仓库外 `scratch/task13/EVIDENCE.md`（真实《概率论》c04 PDF、vendored pdf.js、真实 `ReaderView`/`SidePdfView`/`theme.js` CSS；无头 Edge 1500×1000；锚点=页 4 的 45%）。

## 现场

- 2026-12-23 H89 交付后，用户复测连续缩放仍报「跳/抖」：主栏和分栏放大/缩小仍偶发位移；分栏按 Ctrl+= 会把视口从页中拉回页 4 顶端。H89 修过自动收起误召回、统一锚点、`allPages+ghost` 预览与 Fit 预拉伸；本卡是同一区域复测后的剩余问题，不回改 H89 记录。
- 真实探针（修复前；`drift = 锚点视口 y 相对 24px 阅读线的位移`）：

| 场景 | 模式 | 修复前 | 修复后 |
| --- | --- | --- | --- |
| 分栏 Ctrl+=（页 4 45%） | auto / none | `maxDrift 665px`，最终仍 `drift 664px`，页 4 被拉到页顶（`bTop +22`） | `maxDrift 1.58px`，final 0.42，页 4 保持；只在 auto 覆盖且不关原生 anchoring 时仍 `244.58px` |
| 主栏 Ctrl+=（页 4 45%） | auto（原生 anchoring） | settle 后 `scrollTop 10703`；pad 2053→2462 时写 11524（+821≈2×409），drift **-409px**；82ms 后重试才回正 | `maxDrift 0.02px`，final -0.01（auto/none 均 0.02） |
| 主栏 Fit/F（先放大再 Fit） | auto / none | `scrollTop 9295→8886`（-409）→ 重试 9295，**+409px**，约 100–150ms 才回正 | `maxDrift 0.01px`，final 0.01，pad 2462→2053 当帧已锚定 |
| 主栏 Ctrl+wheel auto / none | auto / none | 同源风险 | `maxDrift 0.94 / 0.94px`，final -0.06，无页变化 |
| 分栏 Ctrl+wheel / Fit / 缩小 | auto 覆盖（产品 none） | 同源风险 | `2.06 / 0.1 / 0.14px`（none 下 wheel 1.06、Fit 0.1）；无页变化 |
| 主栏 页 1 20% / 页 8 70% | auto | — | `maxDrift 0.16 / 0.26px`，页保持 1 / 8；Fit（已在 fit）0 |

## 根因

1. **分栏 `jump` 箭头不返回值，锚点恢复后仍走 page-top fallback**：`side.js` 的 fit/zoom 锚点分支写成 `const jump = () => { jumpTo(anchor) }`，`jump()` 恒为 `undefined`，`placed` 永远为假；于是紧接着调 `scrollToPage(page)`。后者先 `clearJumpTimers()` 清掉锚点重试，再把滚动改回页顶。修复前写栈：`6488.9 restoreViewportAnchor`（settle 锚点本来已恢复）→ `5824.0 jumpTo...scrollToPage(page2)`（立即改回页 4 顶）→ `+244` pad 后页顶重试 6068→6066→6065；最终 drift 664.42，auto/none 都 665px。主栏直接 `jumpTo(anchor)`，没有这层 fallback，所以主栏 Ctrl+= 没有 665px 跳页。
2. **浏览器原生 scroll anchoring 与 raw padTop 双补偿**：`.md-reader-stage` 原来没有 `overflow-anchor: none`。分栏 `jump` 返回值修好后，未关原生 anchoring 的 A/B 显示：auto 模式在 settle 恢复 6488.9 后，pad 1235→1479 时浏览器原生 anchoring 与 `view.js` 的 `node.scrollTop += delta` 叠加，写 **6977.0（+488=2×244）**，drift **-244px**；none 同帧写 6733（+244），drift -0.13、maxDrift 1.58px。主栏同理：auto 409px、none 0.02px。
3. **主栏 Fit 的 pad + scale 落在同一提交，二次补偿**：主栏 Fit 走 null→numeric 两段；`PdfViewer` 在 null-scale 的 passive effect 里同时 `onScale(used)` 与 `setPageHeight(...)`，pad 变化和 numeric scale 同提交。`ReaderView` 的 `useLayoutEffect` 先按新 pad 把锚点恢复；随后 `view.js` 的 passive pad effect 又 `scrollTop += delta`，造成 409px 瞬时位移（auto/none 都有）。修复前写栈：9295→8886（-409）→重试 9295，drift +409，约 100–150ms 后才回正。

## 修复（H92）

- `src/client/features/reader/side.js`：fit/zoom 锚点分支的 `jump` 改为返回 `jumpTo(...)` 的布尔结果；`placed` 为真时保留锚点重试、清 `jumpTimers`，只有恢复失败才走 `scrollToPage(page)` 兜底。主栏不涉及此 fallback。
- `src/client/app/theme.js`：只在阅读舞台 `.md-reader-stage` 加 `overflow-anchor: none`；缩放、Fit 与顶部 pad 自己负责 `scrollTop`，不再让原生 anchoring 叠加第二次补偿。其它滚动区域不关。
- `src/client/features/reader/view.js`：`PdfViewer` 的连续顶部 pad effect 接受可选 `padAnchor`（显式传入或 `settledFitAnchor`）；有锚点时用 `restoreViewportAnchor` 而不是 `scrollTop += delta`，无锚点/首次测量仍走 raw delta；保留 `fitPadAnchor` 的旧语义。
- `src/client/features/reader/reader.js`：`ReaderView` 把当前 `fitResizeAnchor` 或 `zoomAnchor` 作为 `padAnchor` 交给 `PdfViewer`（4362 附近）；`fitExact` 在“已经在 fit/scale 仍为 null、本次不会提交 scale”时清掉 `fitResizeAnchor`，避免 stale 锚点被后续 pad/zoom 复用（3018 附近）。H89 的 `useLayoutEffect`、80/240/600/1000 重试、`allPages+ghost`、`scroll-intent` 保留。
- 测试：`test/zoom-gesture.test.mjs` 83→**87**，新增“分栏 fit/zoom 锚点恢复返回 jump 结果、只有失败才回页顶”“top-pad 与 scale settle 同提交时复用精确锚点而不是 raw delta”“Fit 已在 fit 时丢掉 stale pad anchor”“仅 reading stage 关闭原生 scroll anchoring”；H89 的旧断言保留。

## 防回归与验证

- `node test/zoom-gesture.test.mjs` → exit 0，**87/87**；`node test/chrome-autohide.test.mjs` → exit 0，**108/108**；`node --check` 关键源文件/测试 0；`git diff --check` 0。
- 真实无头 Edge（仓库外 `scratch/task13/probe.mjs`，真实 vendored pdf.js + 真实组件/CSS）：
  - 分栏 Ctrl+=：修复前 maxDrift 665px → 修复后 1.58px（product none），页 4 保持；auto 覆盖仍 244.58px，证明 `overflow-anchor:none` 是必要防线。
  - 主栏 Ctrl+=：auto 修复前 -409px → 修复后 0.02px；none 0.02px。
  - 主栏 Fit/F：修复前 +409px → 修复后 0.01px；Fit（已在 fit）0。
  - 主栏 Ctrl+wheel / 分栏 wheel、Fit、缩小、页 1/页 8 缩放：见上表，均 <2.1px 且无页变化。
- 未重启真实 DSH、未做真机手测；单页模式未单独复测（用户未报，改动只影响连续 pad 与阅读 stage 原生 anchoring，单页状态写入仍走既有测试）；`client.js` 已重建 3337.2 KB（3,417,322 bytes）、`client-build` 16/16。
- 证据文件：仓库外 `scratch/task13/EVIDENCE.md`、`scratch/task13/out/{before,after}/`。

## 风险/边界

- 真实 DSH 窗口的宿主标题栏/分栏组合仍需重启后手测；本证据是真实 pdf.js + 真实组件/CSS 的无头 Edge，不是 Electron 宿主。
- 分栏工作区左右两侧都挂 `SidePdfView`；本次只测一个 `SidePdfView`，另一侧同组件同路径，未单独复测。
- 单页模式未单独复测；Ctrl+wheel 触屏/触控板真实手势、Fit width 侧栏动画、滚动条拖拽未在本轮全部覆盖。
- `overflow-anchor: none` 只加在 `.md-reader-stage`；若后续新增依赖原生 scroll anchoring 的阅读内容，需要重新评估；其它滚动区域（聊天、笔记、导图等）不受影响。
- H89 的自动收起/`allPages+ghost`/`scroll-intent` 行为未回退；H89 记录仍保留为当时范围的证据，本卡是复测续修，不把 H89 的验证写成已覆盖 H92 的三处根因。
- 真实 DSH 重启后仍需用户手测：连续缩放（Ctrl+滚轮、+/−、Fit/F、分栏按钮/菜单/捏合）在主栏与分栏、页中/页首/末页，以及 Fit/zoom 后立刻切换页签/分栏。
