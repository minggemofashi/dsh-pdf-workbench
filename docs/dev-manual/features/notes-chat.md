# 功能卡 · 笔记、准备流程与聊天答疑

- **状态**：当前基线 2026-12-20；概览以代码与 `docs/changes/next.md` 最新口径为准（完整旧清单 `docs/features.md` baseline v2.0.0 仅作历史全貌）。
- **先看入口**：[功能实现路径](../feature-paths.md)

## 用户应看到的效果（别破坏）

- 章节页：**笔记**入口只有「生成笔记」（只打开按索引的空骨架，不调用模型、不写卡）或「打开笔记」（只读页面，绝不自动重建）；整章自动重建/复习入口已移除。习题入口与过往产物保留。
- 空笔记/空习题可用「准备笔记：建立前缀与 OCR」等**统一准备入口**；它复用聊天页的同一套前缀/OCR 准备流程，不另造一套状态。准备页共享前缀与 OCR 结果，供笔记/习题/答疑复用。
- 笔记按节生成：节内「生成本节」只读该节；扫描章只读本节 OCR；定义发现只扫本节；已有扫描缓存可复用。生成过程窗独立（过程/思考/草稿计数、失败或停止后可继续已收草稿、结束后可问复盘），不把正文滚动区替换成日志。
- 问答/习题生成等需要模型的按钮在用户点击后才触发；`问 AI 这道题`在习题页只是引用到未发送草稿，不自动入队/发模型（见 [CB-09](../cases/CB-09-requirement-drift-and-data-migration.md)）。
- 答疑收入笔记：已有地址直接插入不调用模型；无地址先确认再吸收，识别不到时让用户选目标卡；写入后已打开的笔记页刷新。
- 聊天与 PDF/笔记/白纸同处工作区页签；`chatStage` 舞台由 FLUX 皮肤隐藏 PDF 工具条/子栏，不与 HTML/addon 舞台混用。

## 主实现路径

| 层 | 位置/职责 |
| --- | --- |
| 章节页三个入口 | `src/client/features/artifacts/artifacts.js`（`ChapterEntries` 根据 notebook 状态给「生成笔记/打开笔记」，列出产物/习题），由 `app/panes/reader.js` / reader 装配；旧“生成习题”进入既有习题会话 |
| 笔记准备/生成页 | `src/client/features/notes/**`（`view.js` 的 `NoteViewStage`、准备/生成/过程、任务 store、卡片 UI 等）；`app/panes/reader.js` 的 `notePageRevision`、`NoteViewStage`、`forgetNoteHtml`、`startNoteTaskFor`；`src/host/note-task.js`（后台任务、阶段、流、草稿、恢复继续、复盘、取消）；`routes/notes.js` `/note-task`、`/note-preview`、`/note-html` 等 |
| 笔记数据/存储 | `src/host/stores/notebook.js`（notebook JSON schema/写动作）；`src/host/note-projection.js`、`note-cards.js`（卡片/地址/校验）、`note-reader.js` / `note-reader-theme.js`（生成自包含笔记页的脚本/主题）、`note-cover.js`、`note-log.js`；笔记页缓存与 `note-html` 返回；数据默认在 `<库>/.pdfdesk/notebook/`，旧 localStorage 数据首次迁移 |
| 笔记准备/前缀/OCR | `src/host/routes/notes.js` 的 note 相关路由；`src/host/note-task.js` / `prefix` 准备；`src/host/ocr.js`（按章 OCR、质量门、归档、失败重试）；`src/client/features/notes/**` 的准备 sheet；`pdfdesk:prefix` 等 storage/host 状态见 `docs/changes/next.md` H7/H8 等 |
| 聊天/答疑 | `src/client/features/chat/pane.js`（ChatPane、消息、skills/工具、会话/模型/队列）、`flux-style.js`（FLUX 皮肤与舞台隐藏规则）、`act-queue.js`、`card.js`（拆解/笔记卡片 parse）、`solutions.js`；`src/client/app/panes/reader.js` 的 `dispatchHtmlAction`、`addQuoteToChat` / `askQuoteFromAct` / `revealChatNow`；Host 路由 `routes/notes.js`（note-*、session、chat 等）、`src/host/chat-*`/`sessions`/`exercise-page.js` |
| 笔记/习题 HTML 渲染 | `src/host/html-render.js`（`renderMarkdownHtml` 普通产物/笔记通用渲染、`DOCUMENT_CSS`、bridges、KaTeX 内联）、`note-reader.js`（笔记专属脚本/交互）、`src/host/routes/artifacts.js` `/artifact-html`；笔记 iframe 的主题由 `withDocumentTheme`/`data-theme` 脚本透传（不要与旧题库页面混淆） |
| 设置/主题 | `src/client/features/settings/**`（含阅读设置、思维导图样式）、`src/client/shared/theme.js`、`src/client/app/theme.js`；token 来自 DSH `--dsw-*` |

## 容易踩的坑（从历史事故抽出）

- **自动重建**：不要因打开笔记/章节页自动重建笔记或调用模型；新功能不得复活已删除的“整章生成/复习”。先看 `docs/changes/next.md` 顶部当前口径。
- **hook 作用域**：准备页/笔记阶段的 hook 必须在真正被挂载的组件体内声明；静态测试不能抓 `ReferenceError`，改完跑 `test/panes-render.test.mjs`、`client-modules`、`build:client`，并在浏览器中打开该页。
- **样式泄漏**：共享 `.md-*` 规则会影响其它舞台。一次只改一个界面，`theme-scope.test.mjs`、`workspace-split.test.mjs`、`chrome-autohide.test.mjs` 是外壳回归哨兵。
- **iframe 内 HTML/笔记主题**：`ArtifactHtmlStage`/`NoteViewStage` 会按 `useThemeDark()` 生成/传递 `data-theme`；不要把 `--dsw-*` 直接写进沙箱文档；打印必须保持白纸。
- **准备入口复用**：空笔记/空习题的“准备”按钮共用同一套前缀/OCR 状态与 sheet；不要复制另一个状态机或仅改文案。
- **答疑引用与生成分开**：`ask-ai` 只 quote；真正生成解答/拆解走各自任务；不混淆，不能因为共享 ChatPane 就把模型请求发出去。
- **旧数据**：notebook 旧 localStorage、旧 `.pdfdesk` 缓存要向后兼容；删除/迁移前看 `stores/notebook.js` 与 `docs/decisions.md`。

## 验证入口

- 相关测试文件（以 `test/` 实际为准）：`note-task.test.mjs`（382 checks）、`notebook`/`note-*`、`chat-*`、`workspace-split`、`theme-scope`、`panes-render`、`client-modules` 等；改 Host 路由/契约跑 `arch-snapshot`、`check-routes`、受影响 smoke。
- 真实 DSH 手测：章节页入口、准备页、空笔记骨架/已有笔记打开、按节生成过程窗与恢复、答疑收入笔记、切换章节/分栏后的状态保留。没有真机证据就写“待手测”。
- 更细历史口径：`docs/changes/next.md` H5–H10、H12–H13；完整功能面 `docs/features.md` 第 20–36 行（部分为 v2.0.0 基线，需要时以当前代码为准确认）。
