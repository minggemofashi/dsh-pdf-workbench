# 功能卡 · 笔记（准备、生成、阅读、恢复、反思）

- **状态**：2026-12-21 H57 后；相关事故 [CB-14](../cases/CB-14-note-generation-and-recovery.md) / [CB-15](../cases/CB-15-book-identity-and-migrations.md) / [CB-17](../cases/CB-17-theme-dom-and-layout-scope.md) / [CB-25](../cases/CB-25-ocr-empty-page-ink-audit.md) / [CB-27](../cases/CB-27-note-task-tools-hidden-and-stray-cua.md) / [CB-37](../cases/CB-37-note-bare-latex-and-plain-math.md)
- **先看入口**：[功能实现路径](../feature-paths.md) · [HTML 产物](html-artifacts.md) · [聊天与答疑](chat-sessions.md)

## 1. 用户可见能力与正确效果

### 入口与准备

- 章节页笔记区只有「生成笔记」（无笔记）/「打开笔记」（有笔记）；**打开页面不调模型、不自动重建**；整章模型重生成与旧复习入口已移除（`notes/review.js` 及 store 的 `advanceReview` 仍在但不在当前 UI import 链，当前不提供复习功能）。
- 无笔记点「生成笔记」：共享前缀/OCR 已就绪时打开按索引的零令牌骨架；未就绪时进入 `NotePreparation` 准备页（与聊天/空习题共用 `useChatPrefix`、`create('prefix','qa')`，准备流程末步文案「提取原文为卡片」）。
- 按节生成：用户点「发现并填充本节卡片」（H34 前文案「生成本节」）才启动模型任务；只读本节 source/OCR，定义发现只扫本节（旧整章缓存可复用）；扫描章先过 OCR 门（可显式 `accept` 放行，缺页可能不完整）；PPT/讲义按 `18-1`/`第一讲` 等标题成节，无标题每 12 页成节，并按要点组写要点卡。
- **OCR 缺页入口（H27/H28）**：OCR 空文本但页身有墨迹的页会进 `quality.needsReview`；即使该章已有 source/笔记（`prepared.code='no-ocr'`、投影非空），`/note-html` 也取 `ocrGateReport` 并保留 `re-ocr` pageAction「重新识别这 N 页」。既有笔记照常显示，不再只在空白笔记页才出现按钮；`allow-ocr` 仍只在空投影拒绝分支。
- **原生文字层损坏与空态（H57 / [CB-38](../cases/CB-38-damaged-native-text-and-empty-chapter-layout.md)）**：`chapter-text.js::textQualityOf` 在既有 PUA 之外，把 C0/C1 控制符（不含空白）与 U+FFFD 占比 >0.5% 判为 `low`；`textLayerDamagedOf` 先于扫描/长度规则，正常缓存 ≤0.02% 控制符。`note-task.js::chooseNoteText` 对缓存文字非空且损坏返回 `no-ocr` 并说明「原生文字层已损坏」，不再误称普通扫描；`/note-html` 沿同一拒绝显示不可用说明。`/chapter-exercises` 只要 `prepared.code==='no-ocr'` 就渲染缺口页，即使没有 OCR sidecar/report；无 report 时读缓存文字用 `textLayerDamagedOf` 区分原生损坏和空白扫描，前者给 `data-cx-open-note-prep`「准备笔记：建立前缀与 OCR」，不再回退旧索引/误显空习题。≤860px 的 `.cx-empty-state` 回到文档流，缺口/空态页脚不再叫用户点不存在的星系。`CHAPTER_BANK_RENDERER_VERSION 15→16`。
- **OCR 被标待复核不毁旧笔记（H29）**：读者刷新会走 `/chapter-source`；扫描章 `text.md` 只有占位页时，若已有当前 parser 的 OCR source 且 blocked OCR markdown 仍在，回退只返回内存 text source、**不覆盖磁盘 OCR source**。否则 22 张笔记卡地址丢失成「未归类」、封面/阅读壳消失，canonical 索引也会被重算成 0 组（CB-25）。真实 c02 已重建 source 9节/124条/54 exr（含回补的 1 条段落定义）、index 7组54题，22/22 张卡地址匹配。
- **页面操作在阅读壳中前置（H31）**：`renderMarkdownHtml` 的 `pageAction`（如 `re-ocr`）在 `noteReaderOn` 时放入正文前，经 `decorateNoteReader` 进入 `.pdfdesk-reader-preamble`，显示在首个节标题上方；原先接在 body 末会藏到最后一节 §2.8 底部。客户端 `noteHtmlCache` 按 `book|code|view` 缓存；Host 数据/渲染改动后需重启 DSH 清缓存（或换未缓存 view 仅能取到一种视图），`Ctrl+R`/F5 在 Electron 中不一定生效。
- **OCR 缺页按钮文案（H32）**：`re-ocr` 不放裸「重新识别第 N 页」；单页「OCR 不完整，重新识别未识别的第 N 页」，多页「OCR 不完整，重新识别未识别的 N 页（第 2、4、5 页）」（前 6 页+等）。原因/对象写在按钮 label 里，空笔记说明页和已有笔记阅读壳一致。
- **补 OCR 后共享前缀不丢（H33）**：OCR append 包后 `sessions.json` 的 mtime 可比实际早（c02 132ms）；`chapterSessionsStale` 在 verified OCR anchor 匹配原前缀且 manifest size===当前 size 时不再要求 mtime 精确一致，note-task/chapter-prefix/ensureBaseSession 共用。真实 c02 旧 base 复用，不重建；旧 scanText 地图仍保留旧缺页描述（重通读才更新）。
- 保存页：自包含 HTML（浏览器打印）；首屏「卷首」是真实小节/卡片短名组成的字墙、真实计数、首条完整公式关键式、两列节索引；点节进阅读页；默认按节（左目录右正文，窄屏抽屉，节底下一节，末节回卷首），可「连读」整章；阅读位置（当前节/模式/滚动）仅同一次 DSH 运行内记忆（iframe `window.name` + 父页内存 Map），**完整重启回卷首**。
- 卡片：原文带页码可跳 PDF；例子/情景；按例子的证明（默认折叠，连续教材式证明 3–5 步）；检验理解（判断/单选，全部选完才可提交，提交后显示答案理由，作答写 notebook，刷新/重启仍在）；答疑卡、习题组/习题链接卡、figure 插图块；卡片按类型分色/一字标记；操作条在右下，点标题不误跳原文；「全部/节选」是同一 notebook 两种投影，隐藏/恢复单卡或例子组，不复制数据。
- 当前主 UI（H34 后）只保留「发现并填充本节卡片」、「补齐漏卡（全章扫描）」（原「填入全文的空卡片」，fillEmpty）、单卡重载、删除等；`fillEmpty` 全章扫描定义发现 + 只补无导读正文的未剪枝地址（不重写已有卡、不生成习题），空章节或无空卡 Host 先拒绝不烧模型。整理（卡内块排序/去重、不调模型）和重建（按已有地址重写已有卡）已从主导出撤下，Host API 保留兼容；原「生成本节」文字不清，H34 改名。
- **笔记任务工具首步（H34/CB-27）**：隐藏任务的临时 pending 绑定必须 after put 清 `chapterCached` 负缓存再 refresh tool visibility，否则首步无 pdf_text/pdf_page，模型会走 cua_run_code 并触发授权；任务 prompt 明确只用 `note_cards_put` / 已提供的原文与 pdf_*，禁止 cua/终端/文件/联网，缺工具即停。`cua_run_code` 的 DSH CUA 子作用域限制当前无法由本插件白名单移除，需 DSH 侧支持。
- **生成过程**：独立弹窗（阶段耗时、真实思考、工具调用/事件、草稿计数）；底部固定续跑/复盘入口；×/Esc/点背景只关闭，不归零进行中内容。失败/停止把已接受卡留 `stagedCards`，`task.draft={count,total,resumable}`；「继续已有草稿」发新任务带 `resumeFrom`，Host 从同进程任务或日志取草稿、按最新 source/范围重校验并跳过已存在卡，只补剩余；失败/停止本身不自动写 notebook，最后成功才走原写入路径。
- **复盘**：只由用户点击触发一次只读模型调用（`POST /pdfdesk/note-task {action:'review',taskId,question}`），`note-review.js` 把有界阶段/工具/事件/思考记录给该任务原模型并指出耗时/改进点；不写笔记/不改任务状态；结果只在组件内存；运行中/无 process 的旧任务 409，不假装能复盘。
- **我的感悟**（笔记顶层用户反思，不是 AI 复盘/study-clock 日记）：`notebook.reflections[]`（`{id,text,createdAt,updatedAt,anchor:{kind:'before'|'after'|'end',address},position?,deletedAt?}`）；顶栏「我的感悟」开启添加模式后在卡前/卡后/节末出现 `+`（空/纯空白不显示；保存为 Markdown/LaTeX 卡）；**编辑仅改正文/updatedAt，保留原 id/anchor/position/createdAt**；删除是墓碑，全部视图可恢复、节选隐藏、打印保留正文；AI 重写/清空导读不碰它；未知锚点降级同节末/文末，不能乱跑；同一锚点多个反思稳定排序；URL 去重；不复制进打印页 `${...}`（测试钉住）。
- **收入笔记**：见 [聊天与答疑](chat-sessions.md) §1；`absorb`/`locate` 是隐藏 note-task；直接插入不耗模型；写成功后已开笔记页刷新；notebook 写入唯一归 Host，不双写。
- **答疑里的图随卡片收入笔记（H86）**：用户明确要图、或回答里出现 `figure_render` 生成的本地图时，客户端在卡片上加一个 `figure` 块（`title` 是图注，`text` 是 Markdown 图片）；Host 把图片复制到 `<库>/.pdfdesk/illustrations/<book>/<code>/`（优先无损 WebP，失败保留原图）并把块改写成相对文件名；笔记页内联渲染，库备份带上图。普通答疑不带图。图片源只允许 DSH 附件库和 math-figure 缓存；其他绝对路径不复制。

## 2. 主要实现路径

| 层 | 位置/函数 |
| --- | --- |
| 客户端页面 | `features/notes/{view,task-store,review,reflection,search,...}.js`（按实际文件）；`NoteViewStage`/`forgetNoteHtml`/`notePageRevision`/`startNoteTaskFor` 在 `features/notes/view.js`、`app/panes/reader.js`；聊天 `ChatIncome` 在 `features/chat/pane.js`；准备页 `NotePreparation`/`useNotePreparation` 在 `features/notes/**`（H7）；旧 `notes/review.js` 仍在仓库但当前无入口 |
| Host 任务 | `src/host/note-task.js`：`startNoteTask`/`readNoteTask`/`cancelNoteTask`/`submitNoteCards`/`pendingAnswers`/`noteTaskFromLog`；`runGenerate`（source/scope/OCR/前缀→定义发现→`note_cards_put` 小批草稿→最终写 notebook）、`runAbsorb`（答疑收入）、`runAnswer`（walk/check 解答）、`runLocate`（找条目）；状态 `waiting/running/done/failed/cancelled`，超时 15 分钟，完成态 TTL≈30 分钟；`stagedCards`+`resumeFrom`；模型流 `watchAssistantStream`（`agent/assistant-stream`）；日志 `~/.dsh/pdfdesk/note-tasks/<taskId>.json` 只调试/回放/草稿源，不是 notebook 数据库 |
| Host 文件/路由 | `routes/notes.js`：`/pdfdesk/notebook`（GET/POST 白名单：`add-block/upsert/hide/restore/review/.../answer-quiz/hide-blocks/restore-blocks/delete-block/save-reflection/delete-reflection`）、`/pdfdesk/note-task`（start/cancel/review）、`/pdfdesk/note-preview`、`/pdfdesk/note-html`（只读投影+渲染，GET 不写 notebook；响应后后台预热习题，不按 addon 门控）；`note-projection.js`、`note-cards.js`（`buildNoteIndex`/`validateNoteCards`/`validateNotePatch`/`toNotebookCards`）、`note-card-reload.js`、`note-review.js`、`note-cover.js`、`note-log.js` |
| 数据 | `<库>/.pdfdesk/notebook/<book>/<code>.json`（`notebook`/blocks/quiz/reflections；以 store 版本为准），旧 localStorage notebook 首次迁移；source 缓存 `.pdfdesk/source/`；不把笔记写入 PDF/原书。`note-html` 每次按 source+notebook 现场投影（无持久 HTML 缓存，仅客户端内存缓存） |
| 笔记页渲染 | `html-render.js`（通用文档/CSS/KaTeX/callout/box/桥）；`note-reader.js` + `note-reader-theme.js`（首屏/按节/连读/目录/搜索/我的感悟/打印/floating actions；2.1 主题 V3 纸本/A 夜校样）；`html-artifacts.md` 有更多细节 |

## 3. 历史坑与防回归

- **空态/旧 done 状态**（T-20261213-79 等）：任务 done 但无可展示卡时 UI 停在旧“生成中”；修：空/旧完成状态分开、重启后清理 stale；不把历史 done 当当前成功。`note-task`/`note-html` 测试。
- **另起/收入/生成模型漏带 `choice`**（T-20261215-04 `24a3593`）：笔记生成任务曾在 agentOptions 里没带 UI 选中的模型（走了默认模型）；修：`startNoteTask` 始终带会话 model choice 快照，UI 重挂不覆盖；**调研发现当前 pin 只修到 generate 起点，absorb/locate 的静默 note-task 仍未全部带 `choice`（见平台/聊天调研不确定项）**，下次改模型选择要全链检查。
- **H7 `notePrefix is not defined`**（`296a824`）：`useNotePreparation` 被插到兄弟组件 `NoteViewPanel`，实际引用在 `NoteViewStage`；旧静态测试只 grep 字符串；修：hook 移回 `NoteViewStage` 顶层，新增“声明在 Stage 内且只在声明后被引用”结构检查 + `panes-render` + 真实页。`note-preparation.test`（H9 扩样式/窄屏/深色）。
- **有旧笔记反而看不到 OCR 缺页入口**（CB-25 / H28）：`/note-html` 的 `ocrGateReport` 触发条件只覆盖 `unavailable`（投影为空）和 `ocrSource`（OCR 可用），`prepared.ok=false, code=no-ocr` 但已有 source/notebook→投影非空→两个条件皆假，review 空、无 re-ocr 按钮。修：`ocrBlocked` 纳入触发条件，既有笔记仍投影，`pageAction` 追加 re-ocr；测试 `note-html` 126 覆盖“已有 source 的被阻塞 OCR 笔记页仍含 re-ocr/pages=3”。
- **OCR 待复核把笔记样式/索引覆盖没**（CB-25 / H29）：`/chapter-source` 低质量 text fallback 覆盖旧 OCR source → 3 个占位节、卡全「未归类」、封面壳消失、index 0 组。修：低质量 text fallback 在存在 blocked OCR md + 当前 OCR source 时不落盘；测试 `chapter-source-route` 48 覆盖旧 source 保留。
- **补漏卡 runaway / 工具错配**（CB-27 / H34）：fillEmpty 首步工具表无 pdf_text；`chapterCached` 60 秒负缓存卡住 pending 后的 refresh，模型改用 `cua_run_code` 96 次、申请 danger-full-access。修：forgetChapter 清缓存再 refresh + prompt 禁 cua + 文案；测试 branch-brief 92 覆盖负缓存可清。
- **生成重挂/闪动/丢失**：运行中重挂不得把消息显示回退；`note_cards_put` 小批草稿 + `resumeFrom` + 过程日志回放；停/失败不清草稿，超时/晚到 summary 不覆盖已完成/失败状态（`note-task.test.mjs` 多例、`note-task-client` 257）。
- **解析/排版**：整批 JSONL 解析过拟合/污染、坏引号、裸 LaTeX、text 前缀、`$...$` 单/双美元公式、目录题名裸公式、串题（`note-projection`/`note-cards`/`html-render`/`note-html`）；已修的具体现场在 `docs/changes/next.md` H4-H13 与 `v2.0.*`。**不要把文件头旧注释/旧 `docs/features.md` 当现状**（例如 note-task.js 文件头仍说整批 JSONL）。
- **笔记公式渲染（H56 / CB-37）**：`html-render.js::wrapBareMathLines` 必须按去掉 `> ` 后的正文识别围栏/展示式/裸 `\begin{env}…\end{env}`；callout 每行都有 `> `，按原串匹配会把整块拆成多条坏公式。`note-projection.js::wrapBareQaMath` 是投影层只读修复：用于 qa 字段、引用型 guide-card 原文/字段/例子/结论；保护已有 `$…$`、`$$…$$`、`\(…\)`、`\[…\]`、代码、URL/HTML-like，再扫描裸正文；`plainMathToTex` 把已知函数加反斜杠、`^()`/`_()` 转为 TeX 分组、ASCII/全角阶乘保留、顶层逗号列表逐个包裹。它不写 notebook/source，幂等。改 `wrapBareMathLines` 需同步 `HTML_RENDERER_VERSION`/`CHAPTER_BANK_RENDERER_VERSION`。
- **反思编辑漂锚**（T-20261218-37 / `2f1064a`）：`saveReflection` 对已有项也采用新 anchor，换相邻卡再保存就跑位；修：existing 保留原字段，仅新建生成 id；墓碑/恢复保守。`reflection-notes.test.mjs`。
- **思考/完成顺序与旧数据**：独立通用会话的问题 HTML 与笔记无关；旧 `guide-derivation`/`exercise` 块/旧模板卡不保证被新投影展示；旧卡缺新定义要重生成该节；清理旧数据必须先备份试跑，不静默丢用户内容。
- **任务生命周期**：内存任务表 + 日志回放；Host 重启（或 DSH 完全重启）会丢运行中任务；日志只覆盖已写出的终态；`resumeFrom` 只在 failed/cancelled 且可恢复草稿路径承诺，最终仍要模型补完并校验写 notebook；模型费用只在用户动作后发生，「复盘」点击才调用。`review` 运行中 409；旧任务无 process 不可复盘。

## 4. 测试与验证

`note-task`（382）、`note-task-client`（257）、`note-html`（127）、`note-reader`（65）、`note-projection`（343）、`qa-card-math`（36：受保护裸公式/函数/阶乘/定义原文）、`html-render`（571：含 callout 引用内裸 aligned 环境）、`note-cards`、`note-card-reload`、`note-card-jump`、`note-live-tab`、`note-preparation`、`note-preview`、`note-review`、`notebook`、`notebook-block-prune`、`reflection-notes`、`notes-review`（旧）、`definition-guide-completeness`（18）、`note-absorb`、`quiz` 相关、`ocr-*`、`chat-*`。真实模型生成质量、真实 OCR 质量、真实 DSH 重载后的过程窗/滚动体验需手测；单测证明机制不证明生成内容正确。
