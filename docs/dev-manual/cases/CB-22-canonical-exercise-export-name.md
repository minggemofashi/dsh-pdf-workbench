# CB-22 · canonical「章节习题」按节页导出 PDF 被产物名校验拒绝

- **状态**：已修（H24），真实 c04 无头 Edge 已验；**待用户重启/重载 DSH 后在真实章节习题页手测**。
- **关联功能卡**：[章节习题](../features/exercises.md) · [HTML 产物与打印](../features/html-artifacts.md) · [CB-07 缓存版本](CB-07-cache-versions-and-reload.md)

## 现场

- 从「章节习题」进入的 canonical 按节星图/单题页，点工具栏「导出 PDF」后按钮变成「导出失败，重试」，3 秒后恢复；没有 PDF 下载。
- 旧入口「过往产物」里的 `.md` 习题页用的是同一个按钮，但请求带真实产物文件名，不走本条失败路径。

## 根因

1. 章节习题保留 tab 的 `name` 是 `TEXTBOOK_EXERCISES_TAB = '__textbook-exercises__'`（`src/client/shared/textbook.js:14`）。`ArtifactHtmlStage` 的导出回调原样把 `props.name` 交给 `downloadArtifactPdf`，POST 到 `/pdfdesk/artifact-pdf` 的 body 只有 `{book, code, name:'__textbook-exercises__'}`。canonical 的节身份只在 iframe 的 `bank-data.canonicalSectionId`（真实 c04 是 `s-4.1`），请求没有带它。
2. Host 路由 `src/host/routes/artifacts.js` 的 `htmlNameOf(record.name)` 只接受 `.md/.markdown/.html` 结尾的产物文件名，保留 tab 名必然返回 null → HTTP 400 `bad-name`（「只有教材习题的 .md / .markdown 产物可以导出 PDF」），到不了渲染和 Chromium。
3. 题库模板对所有页面都渲染了导出按钮（`src/host/exercise-bank.js`），canonical 按节页的 `pageStem` 是空串（`src/host/chapter-exercise-home.js`）；按钮脚本只把 400 消息显示成「导出失败，重试」（`src/host/exercise-bank-assets.js`）。

## 修复（H24）

- **页面 → 父层**：`BANK_SCRIPT` 的 `exportPdf` 在 canonical 页面把 `data.canonicalSectionId` 作为 `section` 放进现有 `pdfdesk:artifact-export-pdf` 消息；legacy 页面不发该字段。`ArtifactHtmlStage` 只在保留 tab 名下接受合法节 id（含 `__ungrouped__`），传给 `downloadArtifactPdf`。
- **客户端**：`downloadArtifactPdf(bookId, code, name, section)` 只有在 section 非空时才把它写入请求体；旧 `.md` 请求体完全不变。
- **Host**：`/pdfdesk/artifact-pdf` 在 `name === '__textbook-exercises__'` 且 `section` 非空时走 canonical 分支：`readChapterQuiz` 读当前 `.pdfdesk/exercises/<book>/<code>/index.json` → 用 `chapterExerciseSectionsOf` 找节 → `renderChapterSectionHtml(index, sectionId, {theme:'light', print:'all'})` 现场生成该节静态打印页（无脚本/无总览）→ 复用 `htmlToPdf`；文件名由书、章、节标签组成。缺 section → 400 `bad-section`；未知节 → 404 `unknown-exercise-section`；无 index → 404。普通旧 `.md` 分支仍只认 `bank`。
- **缓存版本**：`HTML_RENDERER_VERSION` 27→28、`CHAPTER_BANK_RENDERER_VERSION` 8→9；`client.js` 重建。`/chapter-exercises` 的现有 canonical HTML 缓存由版本升自动重建，不手删真实库文件。
- **契约**：既有 `/pdfdesk/artifact-pdf` 请求体只增加可选字段 `section`，旧请求不变；`BANK_SCRIPT` 的 postMessage 增加可选 `section`；无新路由/事件名/存储键/locale/依赖。测试通过 `options.htmlToPdf` 注入 PDF stub（仅测试接缝；默认仍用真实 Chromium）。

## 防回归（已跑证据）

- `test/artifact-html.test.mjs`：canonical 分支 200 返回 PDF、静态打印页含题干/答案且无脚本、下载名编码、缺 section 400、未知节 404；旧 `.md` 校验继续通过。
- `test/chapter-exercise-bank.test.mjs`：canonical 节页带 section 消息；`print:'all'` 页无脚本/无返回链接。`test/exercise-bank.test.mjs`：legacy/canonical 导出消息形状。`test/workspace-split.test.mjs`：只接受本 iframe 的合法节 id 并透传。`test/chrome-autohide.test.mjs` 与 renderer pin 同步到 28。
- 真实 c04 只读端到端（仓库外 `.dsh-scratch/exercise-export-fail/real-canonical-export.mjs`，有沙箱批准的 Chromium 子进程）：`readChapterQuiz` 得 5 组/38 题/7 答案 → `POST /pdfdesk/artifact-pdf {book:'代数学基础', code:'c04', name:'__textbook-exercises__', section:'s-4.1'}` → **HTTP 200 / 339188 B / 3794 ms**；真实 Edge PDF 文本层 **10 页 / 1771 字符**，含「习题一」和题干预览，页面不出现「返回题库」「导出 PDF」「导出失败」。（仅证明真实数据 + 真实 Host 路由 + 真实 Chromium；不是 DSH 窗口内点击。）
- 仍**待用户重启/重载 DSH** 后手点：章节习题总览 → 任一习题 → 导出 PDF，确认按钮状态与下载文件；旧 `.md` 导出回归也建议手点一次。未修改真实库数据。
