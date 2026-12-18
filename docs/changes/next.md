# 待发布批次（自 v2.1.0 起）

> 本文件记录 v2.1.0 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v2.1.0.md（2026-12-18）。

## T-20261218-12 · 教材习题页补齐「导出 PDF」，与通用会话题库一致

- 用户可感知：教材习题页右上角的打印按钮组里出现「导出 PDF」，位置紧跟「打印本页」，与通用会话题库的导出入口一致；点击后按钮显示「正在生成 PDF…」，由本机无头 Edge/Chrome 生成带文本层的 PDF 并下载。导出的是静态整份打印页：全部题目和完整解答，不包含星图首页、按钮或交互脚本，也不改变「打印全部／打印本页」的原行为。「打印全部」本来只打印完整解答，导出也不额外加入同逻辑／按逻辑拆解。
- 入口：
  - 页面按钮：`src/host/exercise-bank.js` 的 `renderExerciseBankHtml`，沿用 `.bank-printbtns` 与现有两个打印按钮同组、同字号、同交互；不是另起一行，主栏与分栏共用同一份页面和响应式布局。
  - 按钮脚本：`src/host/exercise-bank-assets.js` 的 `BANK_SCRIPT`：按钮发 `pdfdesk:artifact-export-pdf`，只等父级回 `pdfdesk:artifact-export-pdf-result`，并恢复按钮状态／标题；共用题库脚本里的新变量与函数只服务带 `data-bank-export-pdf` 的按钮。
  - Host：`src/host/routes/artifacts.js` 新增 `POST /pdfdesk/artifact-pdf`；`renderArtifactHtml(...,{print:'all'})` 生成无阅读脚本的静态打印页；仅 `kind:'bank'` 允许导出，普通 Markdown 产物 422 `not-exercises`；实际打印复用现有 `htmlToPdf`（90 秒上限，503 no-browser／504 timeout）。
  - 客户端：`src/client/shared/api.js` 的 `downloadArtifactPdf` 负责同源 POST、解析 Content-Disposition 文件名并触发下载；`src/client/features/workspace/split.js` 的 `ArtifactHtmlStage` 只接受本 iframe 的导出请求，按当前 `bookId/code/name` 调用，不信任子页传来的路径；完成后向本 iframe 回结果。无新存储、无新 locale、无新依赖。
- 原因：用户指出教材习题页只有「打印全部／打印本页」，而通用会话题库已有 Chromium 导出；两者应走同一条路径，避免系统打印把字形转成矢量轮廓导致 PDF 体积过大且没有可检索文本层。用户同时要求新增入口融入已有分组，不另起一行，主栏与分栏效果一致。
- 契约：新增路由 `/pdfdesk/artifact-pdf` 并登记到 `test/arch/snapshot.json`（routes 143→144，clientEndpoints 121→122）；新增两条 `postMessage` 类型；`HTML_RENDERER_VERSION` 24→25，使旧习题缓存页下次打开自动重渲（旧 .html 不被原地修改）；均经用户先确认切片后实施。
- 验证：
  - `node test/exercise-bank.test.mjs` → 退出码 0，56 条（新增按钮顺序、同组样式、脚本消息、静态打印页 3 条）。
  - `node test/artifact-html.test.mjs` → 退出码 0，123 条（新增导出路由 POST-only／bad-name／非习题 422／未知章节 404、Host 静态导出页生成五条；版本断言更新为 25）。
  - `node test/workspace-split.test.mjs` → 退出码 0，358 条（新增 iframe 来源校验与下载调用 1 条）；`node test/html-tab.test.mjs` 69 条；`node test/chrome-autohide.test.mjs` 94 条；`node test/client-build.test.mjs` 16 条。
  - `node scripts/build-client.mjs --out client.js` → 退出码 0，3040.6 KB；`node scripts/arch-snapshot.mjs` → 0（144/3/1797/1797/53/122）；`node scripts/check-routes.mjs` → 0（33 files）；全仓 `test/*.test.mjs` → **205/205 文件通过**。
  - 真实无头 Edge 夹具（仓库外 `.dsh-scratch/exercise-bank-dev/export-check.mjs`）→ 退出码 0：静态页输出真实 PDF `print-all-chromium.pdf`，PyMuPDF 读得 **3 页／169011 字节／339 字符**，包含第 1–3 题、完整解答与待生成占位，确认有文本层；这是独立夹具，不是真实 DSH 窗口。
  - 截图（`.dsh-scratch/exercise-bank-dev/export-ui-*.png`）：1280/1600/1920 × 明暗 6 张，加 820 浅色与 760 深色窄宽度，共 8 张已人工查看；三档桌面宽度工具栏保持单行；窄宽度仍只有原有的两行响应式工具区，第三按钮留在原有按钮组内，无溢出重叠；深浅色正常。
- 风险／未覆盖：① 未重启真实 DSH，未点真实 DSH 分栏 iframe 中的下载按钮；结果消息、Blob 下载、no-browser 提示的浏览器交互只做静态断言与独立页面夹具，真机手测待用户。② 仅教材题库（`kind:'bank'`）可走新路由；普通 Markdown 文章不提供该入口。③ 导出页与现有「打印全部」一致只显示完整答案，不导出拆解／同逻辑／按逻辑面板。④ 无浏览器或超时由既有 Chromium 导出返回可读错误；子页只在按钮 title／临时文案显示失败，不设额外横幅。
- 给 CHANGELOG 的草稿：教材习题页多了一个「导出 PDF」按钮。它和查阅其它习题集一样，用本机浏览器生成紧凑、可搜索的 PDF，整份题目和解答一次带走；原有「打印全部」「打印本页」照旧。
