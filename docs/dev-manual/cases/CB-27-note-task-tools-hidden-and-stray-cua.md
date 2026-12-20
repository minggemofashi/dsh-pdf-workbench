# CB-27 · 笔记任务第一轮拿不到 PDF 工具，误用 cua 并触发越权授权

- **状态**：已修（H34 note-task；H47 补上所有普通分支经过的 `/pending` 路由）；代码/测试已验；待重启 DSH 后验证第一轮工具表。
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

## H47 复发：习题/普通分支的 pending 路由没有清负缓存

- 2026-12-21 用户报「两道习题用了快 6M token，还慢」。真实会话 `session-aedbe717-9dce-4e2e-bbe5-65cd8c80ec3a`（袁荣常微分方程 c06 习题）：53 步、54 次工具调用，累计 **5,856,957 totalTokens**（input 163,672 + output 30,949 + **cacheRead 5,662,336，96.7%**）。首步 request/header 只有 `cua_run_code, edit, figure_render, read, write`；PDF 工具直到 **step 33 / +60.687s** 的 developer seq180 tool-addition 才出现。前 32 步模型用 cua 找 runtime、解 app.asar、读插件源码，上下文涨到 141,460；此后每步重复读 157k–190k，所以累计近 6M。答出的两题内容本身正常。
- 原因与 H34 相同但入口不同：`agent/created` 时 `chapterCached(sessionId)` 在客户端 `/pdfdesk/pending` 之前查询、缓存 null 60s。H34 只在 note-task 自己 `pending.put` 后 `forgetChapter+refresh`；普通 branch 的 pending 是 `src/host/routes/sessions.js` 的通用路由，它只 `pending.put`。直到 TTL 到期、后续 session/event refresh 才授予 PDF 工具。注释里提到 note-task 的同样坑，却没有把清除逻辑放到共享路由。
- H47 修复：在 `createSessionRoutes` 内加 `refreshChapterTools(sessionId)`，`POST /pdfdesk/pending` 成功后和 `POST /pdfdesk/pending/remove` 后调用：先 `options.forgetChapter(sessionId)`，再 `await options.toolVisibilityChanged(sessionId)`，最后才 `sendJson`。客户端 `registerPending()` 是发送首轮请求之前 await 的，所以新分支第一步就能看到 PDF 工具。无新路由/schema；client.js 未改。
- 防回归：新增 `test/session-pending-tools.test.mjs` **5/5**（agent/created 先缓存 null，POST pending → `put,forget,refresh` 顺序 → refresh 里 chapterCached 立即看到待绑定章；remove；无回调 host 不崩）。`branch-brief` 92、`tools` 16、`arch-snapshot`/`check-routes`/`shelf-tree` 68 全 0。未跑全量。
- 风险：需重启新 Host；已结束的 5.9M 会话数据不回滚；`/pending` 请求失败并走 rename 兜底时负缓存仍可能等 60s；`cua_run_code` 仍可能出现在分支工具表（DSH 子作用域限制），但首步 PDF 工具齐全后不应再靠它探索。
