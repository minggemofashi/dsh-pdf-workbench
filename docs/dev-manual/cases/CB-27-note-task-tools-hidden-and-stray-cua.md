# CB-27 · 笔记任务第一轮拿不到 PDF 工具，误用 cua 并触发越权授权

- **状态**：已修（H34）；代码/测试/构建已验；待重启 DSH 后验证第一轮工具表与新文案。
- **关联功能卡**：[笔记](../features/notes.md) · [翻译与 OCR](../features/translation-ocr.md) · [CB-25](CB-25-ocr-empty-page-ink-audit.md) · [CB-26](CB-26-shared-prefix-stale-after-ocr-append.md)

## 现场

- 用户点「补齐空卡」后，过程窗显示「定义发现 → 生成卡片」但模型思考全是 node-pty、Python、`cua_run_code`、`danger-full-access`；出现 DSH 授权弹窗；用户取消。过程日志：定义发现新增 16 条，保留 21 张已有卡，本次只填 120 个空卡，收下 1/120 后卡住。
- 真实会话 `session-d2611a75-a400-4d5b-bc8e-2123ce5213d1`：17:53:08 建，17:58:06 用户取消；101 步，96 次 `cua_run_code`、5 次 `note_cards_put`、1 次 approval/asked（`danger-full-access`），累计 usage 约 799 万 tokens（多为 cacheRead）。notebook 仍 22 张，**没有卡片写入**；定义发现已把 16 条定义写进 source（134→150 theorems / 23 defs）。

## 根因

- step 1 的 request/header 工具表：`cua_run_code, edit, note_cards_put, read, write`。**没有 `pdf_text/pdf_page/pdf_find`**，但 system message 与 prompt 写着「用 pdf_text 读 OCR 文本」。模型第一步 thinking 即明确写「Only listed functions note_cards_put plus cua, no explicit pdf_text」，随后用 `cua_run_code` 翻目录/文件、试图用 Python/PyMuPDF 读 PDF；被沙箱拒后升级重试，最后申请 `danger-full-access`。
- `src/host/page-tool.js chapterCached` 的否定缓存 `NEGATIVE_TTL_MS=60000`：note 任务 `agent/created` 触发的第一次工具可见性刷新发生在 `pending.put` 之前，`chapterOf` 返回 null 并缓存 60s；之后 `pending.put` 完再调用 `toolVisibilityChanged`（refreshAll）时 `chapterCached` 仍命中 null，因此 `pdf_text` 等 apply 工具全被隐藏。约 60 秒后（第 38 步）session/event 刷新才把 `article_pdf` 等加进工具表，但模型已经陷入 cua。
- `cua_run_code` 由 DSH CUA 插件注册在更深的 agent 子作用域（`createScope(agent.ctx)`），`branchSetup` 的 `tools.restrict({allow: BRANCH_TOOL_ALLOW})` 过滤不到它；真实第一轮工具表即使有 allow 限制仍带 cua_run_code。该 bug 因此同时造成「成本失控」与「出现不该有的授权弹窗」。
- 与用户讨论确认：原 fillEmpty 全章扫描 + 定义发现语义是对的，问题主要是「生成本节」名不清、整理/重建职责不明。H34 未改变分节/全章任务的生成方式。

## 修复（H34）

- `page-tool.js`: `createChapterLocator` 返回新增 `forgetChapter(sessionId)` 清缓存；`index.js` sessionServices 暴露 `forgetChapter`；`note-task.js` 在 `pending.put` 成功后立刻清该 session 的缓存再刷新工具可见性，pdf 工具应出现在 step 1。新增 branch-brief 92 checks：负缓存保留→forget→立即读到 pending chapter。
- prompt 增加硬约束：只使用 `note_cards_put` 与已提供的 `pdf_text/pdf_page`；不要用 `cua_run_code`、终端、文件/联网/子代理；缺读取工具立即停并报告，不要找替代。
- UI 语义（用户确认）：`sectionActionButton` title/aria + note-reader ::after 改「**发现并填充本节卡片**」；`noteFillEmpty` 改「**补齐漏卡（全章扫描）**」；note-reader 菜单改「补齐漏卡」，tooltip 说明全章扫描发现非显式定义、不重写已生成卡片；过程提示「本次需补齐 N 张漏卡」。
- 整理/重建退出主 UI：`NoteNotebookActions` 只保留补齐漏卡+删除两个圆钮；note-reader 菜单移除 organize/rebuild。底层 `/pdfdesk/notebook` organize / `startNoteTaskIfWritten` 仍留兼容。`noteOrganize` 是卡内块按类型排序+去重，不调模型；`noteRebuild` 是重写已有卡（全章、按已有地址），不新增缺卡——用户认为用途不明，不再主界面提供。
- 构建：`npm.cmd run build:client`（client.js 3,230,845 B）；`build:host-ui` 在沙箱下 esbuild spawn EPERM，用 Full access 成功。无 Host 路由/schema 改动。

## 防回归 / 测试

- affected：`note-task` 382、`note-html` 127、`note-reader` ok、`note-cover` ok、`note-view` 111、`note-live-tab` 137、`note-task-client` 257、`branch-brief` 92、`html-render` 568、`workspace-split` ok、`routes-notes` 152、`client-build` ok；全量见 next.md H34。
- 未覆盖：真实重启后查看 first request/header 工具表（应包含 pdf_text/pdf_page 且不再需要 cua）；`cua_run_code` 彻底不可见需 DSH CUA 层支持；新文案的视觉排版/窄屏待用户截图；未重试 fillEmpty（避免再烧模型）。
