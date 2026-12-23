# 功能卡 · 章节聊天、答疑、会话与前缀

- **状态**：2026-12-23 H86 后（H82/H83 真实 AI 验证均已完成；代码待用户验收）；v2.1 FLUX 版式 + 官方语音 + 章节问题概括（overview）+ 独立习题会话/离屏回写 + AI 批量解答/准备 Host 工具（普通/章节会话可见，通用会话仍只读）；相关事故 [CB-18](../cases/CB-18-chat-streaming-and-general-state.md) / [CB-13](../cases/CB-13-ocr-prefix-and-billing.md) / [CB-14](../cases/CB-14-note-generation-and-recovery.md) / [CB-39](../cases/CB-39-parallel-exercise-solves-and-missing-first-tools.md) / [CB-50](../cases/CB-50-old-exercise-sessions-reused-when-view-empty.md) / [CB-51](../cases/CB-51-question-attachment-crop-image.md) / [CB-52](../cases/CB-52-question-crop-missing-read-image-tool.md)
- **先看入口**：[功能实现路径](../feature-paths.md)

## 1. 当前能力 / 正确用户效果

- **章节聊天页签**（`ChatPane`）：分栏/主栏（整栏）打开聊天；顶部真实章号/章名；FLUX「锋利答疑台」浅色纸白蓝调/深色墨绿柔黄绿；页签/顶部保留了PDF/笔记/习题等切回。
- **当前槽位只有 `qa` 与 `exercise`**（`shared/session-modes.js` 的 `CHAT_SLOTS`）；旧 `general/extract/guide` 标题解析兼容，但 `chatSlotOf` 归到 `qa`。不要再造旧 3/5 模式 UI。
- 新建章节会话自动带：书名、章名、PDF、当前页、产物目录、本章附件、概念画像/契约。同章答疑与习题共享只读前缀但各自分支，历史和追问不互污染。模型有 `pdf_page`/`pdf_text`/`pdf_find`/`chapter_index` 等只读工具；页图/框选区可经阅读工具包作无损 WebP 交给视觉模型；扫描章无可用 OCR 时回退页图。
- **分支工具首步授权（H47→H58 / CB-27 / CB-39）**：新建 branch 的 `agent/created` 可能早于客户端 POST `/pdfdesk/pending`，会命中 `chapterCached` 60s 否定缓存并把 PDF 工具延后（实测 53 步/5.9M token；c07 另有 65 秒后工具才出现）。公共 `/pdfdesk/pending`（put 成功后）与 `/pending/remove`（remove 后）仍先 `forgetChapter(sessionId)` 再 `await toolVisibilityChanged`；H58 再补根因：题解 action 可在 `/base-session` 响应前发首问，所以 `ensureBranchSession` 必须在 `agents.create` 之前 `pending.put(sessionId,...)`（两种新分支路径都绑；create 失败移除），不能等客户端响应后登记。需重启 Host。
- **每次求解独立会话（H58 / CB-39）**：`exerciseActNeedsFreshSession` 判「有历史消息、running、sending、queued pending request/turn」的 `exercise-product`/`exercise-solution`/`scaffold` 必须新开；只有本页面明确自动/显式新建、仍为空且没有在途求解的习题会话才接第一问（`reusableBlankSessions` 记录，`session.prompt` 被接受即清除；旧会话当前视图为空也新开，见 H81/CB-50）。`useChatPrefix` 的 `create` 走 `createCreateQueue`：普通重复点击 busy 仍丢，显式求解用 `{fresh:true, wait:true}` 排在前一个自动创建之后；`createChatSession` 明确 `fresh` 至少编号 `续 2`，避免首个未标题化分支导致复用。`pane.js` 的离屏回写控制器在可见 pane 离开该 session 时 `retain` 并等新的 durable assistant 消息；`pdfdesk-solutions` 围栏触发一次 `postExerciseSolutions`（legacy+canonical 双写/广播），无围栏保留 `pendingAnswerWrites` 供返回后「收入习题页」。不新增模型调用。
- **AI 批量解答/准备工具可见性（H82/H83）**：`pdfdesk_exercise_batch` 只对普通/标准 Agent 与章节 Agent 授予；基础通用会话（`preset-chat`）的 allow-list 未改，工具 `applies` 对 general 会话也返回 false。工具 `run` 自己创建的题解会话在创建前保留 id，并在该 Agent 上 `tools.restrict({deny})`，同时在工具 `execute` 再做一次拒绝；不会递归开新批次。2026-12-23 DSH 完整重启后的真实标准 AI 会话已验证该工具可调用并完成 5 组 24 题写回/核对；H83 `prepare` 只在用户明确确认整份计划后调用，创建的是隐藏/归档 base 前缀会话（不创建题解分支、不写答案），仍需用户确认后才可触发付费 OCR/模型；2026-12-23 真实 AI 验证中，用户确认后 prepare 成功创建 c01/c02 两个 base 前缀，随后 run 7 个独立题解会话/37 题全部写回并通过最终 check；未确认路径不触发付费。基础通用会话仍只读、不获得该工具。这些排除是 Host 进程内的；再重启 DSH 后打开旧批量题解会话是否会重新看到该工具仍未实测（需另行验收）。工具细节（plan/prepare/run/check、请求契约、canonical 核验）见 [章节习题](exercises.md)。
- **FLUX 消息与状态**：用户右侧切角块、助手编号（F/0n）、真实产物/答案卡才蓝勾硬阴影；公式/Markdown 安全渲染；只显示真实 `N 轮 M 步`/tok/s/token/缓存命中/上下文用量；输入框含模型选择、官方语音麦克风、发送/取消。
- **流式稳定**：发送、流式、最终回答是同一轮 keyed 行（`chatTurnRowPlan`/`turn:<...>`），不能因 pending→live→final 重挂导致闪动/跳高；思考折叠只在实际有思考内容时出现；长答按完整段落拆多个助手气泡。
- **官方语音**（DSH 官方输入）：仅官方语音启用且就绪时显示麦克风；录音条显示实时波形/取消/停止识别；转写文字插入原草稿当前光标，不自动发送；识别期间用户继续编辑草稿不被覆盖（保留待插入并给「插入文字」确认；取消不插入）；插件不存第二套语音设置/默认系统输入设备。章节聊天与通用会话共用实现。
- **疑问与引用**：PDF 疑问框“加入聊天”仅在**同章且已在显示答疑槽的聊天页打开**时加入未发送草稿（`QUESTION_INJECT_EVENT`）；发送时把裁图路径作为 `payload.image` 附给模型并先 `read_image`（见 [标注与白纸](annotations-blanks.md)）；章节分支白名单 `BRANCH_TOOL_ALLOW` 已含 `read_image`（H85；旧分支需「另起」）；无工具时说明里退回 `pdf_page` 并请用户确认。不新建会话/不切槽/不自动发送；文本选区引用同理（`payload.excerpt`，见 [PDF 阅读](pdf-reading.md)）；右键“加入聊天”是另一条输入框气泡路径。答疑回答里的 `pdfdesk-card` 围栏字段公式按 `$…$` 渲染，旧裸变量显示层保守补齐不改存储。
- **全章回答分段（H86）**：`qaContract` 与每轮提醒要求“覆盖全章或笼统概括（如贯穿全章的例子、整章主线）”的回答按语义分 2–4 段、段间空行；只问一个点的仍只写一段；开头固定句、公式、卡片围栏不变。模型按语义自行决定，不靠硬切句。
- **答疑里的图（H86）**：回答中的 Markdown 图片语法（`![alt]` 后跟括号里的本地路径）只有 DSH 附件对象（`attachments/v1/objects/…`）和 math-figure 缓存经 `/pdfdesk/local-image` 内联显示，点击可看大图；其他路径保留 alt 文字，不变成请求。收入笔记时客户端给卡片加 `figure` 块，Host 把图复制进库；详见 [笔记](notes.md)。
- **答疑收入笔记**：回答下有「收入笔记」才可整理（见 [笔记](notes.md)），先重读 notebook：已有目标卡直接 `add-block` 零模型；无卡先确认约 token 后启动隐藏 `absorb` 任务；模型没定位时可本地识别/有界确认后 `locate`，仍不行由用户选已有卡片直插；不把整段回答无差别倒进笔记；写后笔记页事件/缓存失效刷新。
- **段间细线（H55）**：只通过 CSS 给 `.md-flux-msg.is-assistant .md-flux-copy > p + p` 加 1px `--flux-msg-rule` 上边线和 12px 上内边距；同一气泡内分段，不拆成新气泡（首段「你问的是」仍按 `splitQaLead` 独立成首气泡），旧消息重渲染后直接生效。
- **概念画像 / 懂了吗**：`concept_mark` 记概念（会了/看过但虚/没学过），✔/?/× 写账本，下一轮从实际水平开始；标错可撤销。有阅读工具包才可读正文/框选；`pdf_page` 等工具可见性按 Agent 授权（见 [通用会话](general-chat.md) 的授权教训）。
- **章节问题概括（H54）**：答疑里问「这一章大概是讲什么的」「主要问题是什么／为什么研究」时，`/pdfdesk/intent` 返回 `overview`，不进「确认要我讲一大堆吗」也不落普通短答；直接按本轮 `CHAPTER_OVERVIEW_HINT` 作答：第一段只复述读者实际问的这句话，第二段另起写整章主要问题，再比较前置知识走到哪和本章新问题，最后用本章习题说明学完能做什么。Host 的 `overview` 判定优先于本地「梳理」长文 cue；分类失败用窄的 `chatOverviewCue` 兜底；普通短答和「系统复习整章」的备考长文路径不变。旧会话和新建会话都靠本轮隐藏契约生效，未改 `qaContract`。

## 2. 主要实现路径

| 关注点 | 文件/函数（可复用，勿另起炉灶） |
| --- | --- |
| 聊天 UI / 消息 | `src/client/features/chat/pane.js`：`ChatPane`、`ChatMessageBody`、`ChatBubble`、`ChatPendingBubble`、`ChatAnswerCard`、`ChatIncome`、`chatTurnRowPlan`；`message.js`（安全 Markdown/KaTeX/文件卡）、`qa-lead.js`、`flux-style.js`（皮肤/chatStage 隐藏规则）、`status-bar.js`、`longform.js` |
| 会话/模型/槽位 | `features/sessions/{record,state,create,host,index}.js`；`shared/session-modes.js`；`features/chat/{act-queue,draft-store,context,voice-input,questions-inbox,request},`；`shared/model-choice`（如需）；`features/chat/pane.js` 内模型选择/发送/重试 |
| 共享前缀 / 分支 | `features/chat/prefix.js` `useChatPrefix`/`createCreateQueue`/`chatPrefixPhase/Action`（聊天页与准备页唯一 hook；`wait:true` 排队、`fresh:true` 另起）；Host `routes/chapter.js` `POST /pdfdesk/base-session`、`GET /pdfdesk/chapter-prefix`；`base-session.js` 的 `ensureBranchSession` 在 `agents.create` 前绑定 pending；`ensureBaseSession` 的扫描页图回退在 `pending.put` 后、`followup` 前调用 `forgetChapter` + `toolVisibilityChanged`（H66/CB-44，否则隐藏 base 创建时缓存“无章节”结论，`pdf_page` 不给，报“基础会话没有读取章节文件”）；`chapter-sessions.js`（隐藏 Agent、brief、分支、清单） |
| 卡片 / 答案 / 收入 | `features/chat/{card,solutions,act-queue}.js`；`src/host/answer-card.js`（解析/校验/生成待写卡，不直写）；`packages/math-figure` 无关；`routes/notes.js` notebook/answer-card；`note-task.js` `absorb` 是唯一模型补卡路径 |
| AI 批量解答工具 | `src/host/exercise-batch-tool.js`（`pdfdesk_exercise_batch`、plan/run/check）；`index.js` 创建/授权，`agent-tool-visibility.js` 按 Agent 授予；`src/host/base-session.js::BRANCH_TOOL_ALLOW` 让章节分支可见；详见 [章节习题](exercises.md) |
| 语音/草稿 | `features/chat/voice-input.js`（包装 DSH 官方语音）；`draft-store.js`（每章草稿） |
| 意图 / 章节问题概括 | Host `src/host/intent.js`（`intentPrompt`/`parseIntentReply` 的 `overview`）；client `features/chat/intent.js`（`classifyChatIntent`/`chatOverviewCue`）；`features/chat/pane.js`（`CHAPTER_OVERVIEW_HINT`、`promptWithFenceReminder(...,{overview:true})`、`sendDraft` 先分类）；`client.js` 是构建产物 |

## 3. 数据/契约要点

- 会话归属：`features/sessions/record.js` 不可变 `SessionRecord`，身份 `sessionId|bookId|code|artifact`；来源优先级：显式 `links.json` → 待发送 `pending.json` → 标题 `[book cNN] mode` → 产物来源只补已有 Record 的产物，不抢归属。超长章节标题可能被宿主截断，历史会话不自动回填。
- 前缀/分支不是聊天历史：隐藏 base/分支由 Host chapter-sessions 管理；答疑/习题共享只读前缀；OCR 追加内嵌 PDF 后经字节锚/大小校验可续用旧前缀（`prefix-append-renewal.test.mjs`）；找不回就明确要求重建，不能拿旧前缀冒充。
- 当前数据键/路由很多，改形状先过 `arch-snapshot`/`check-routes`/用户确认；模型调用由用户动作或用户明确确认整份 AI 批量计划后触发，不在渲染/轮询中擅自发。
- 旧模式 `general` 不再作为章节槽；通用会话是独立的原生 DSH chat + `general/*` 路由/数据（见 [通用会话](general-chat.md)）。

## 4. 历史坑与防回归

- `T-20261209-04/05/12` 等：“另起”却续用旧会话 / 焦点没到输入框 / 输入法选字时 Enter 直接发送 → 另起必须 `fresh:true` 并等 brief 成功，Esc 取消不丢草稿，输入法 composing 不发送（`branch-brief`, `chat-pane`, `chat-draft` 等）。
- `T-20261218-33` 流式整行重挂闪动：稳定 turn key + `chatTurnRowPlan`；`test/chat-pane.test.mjs`。
- 模型工具被 DSH 新版默认关闭/包路径漂移 → `T-20261218-01` `pdf_page/pdf_text/pdf_find/chapter_index` 阅读工具及 `general_*` 只读工具按 Agent include 注册；工具缺失先检查授权结构，不要直接假设模型不听话（`agent-tool-visibility.test.mjs`）。
- 旧前缀与 OCR 追加不匹配 → v2.1.1 anchor 续用（`prefix-append-renewal.test.mjs` 251 checks）。
- 章节 `general/extract/guide` 旧槽与通用会话混淆 → 只用 `CHAT_SLOTS` 的 `qa/exercise`；`features` 文档旧的“多模式”不要照搬。
- 语音/草稿/输入框：不能自动发送/覆盖草稿/重复插入；用 `chat-voice` 等测试 + 用户手测（官方语音就绪依赖 DSH 设置，headless 难覆盖）。
- 章节问题概括（H54）：`overview` 必须和「普通短答」「longform 备考串讲」三分；Host overview 不能输给本地 `chatLongformCue` 的「梳理一下这一章」，而真正 longform 仍要进确认气泡。它用单轮隐藏契约替换短答提醒（不新增 marker，仍由 `stripFenceReminder` 剥掉）；不要把「你问的是……」写成你替读者编的技术问题，概要要求见 `test/chat-pane.test.mjs` 的 H54 段。

## 5. 测试与验证

`chat-act-queue`, `chat-card`, `chat-draft`, `chat-guard`, `chat-last-session`, `chat-longform`, `chat-message`, `chat-pane`, `chat-prefix`, `chat-question-inject`, `chat-session-groups`, `chat-slots`, `chat-status-bar`, `chat-voice`, `intent`, `branch-brief`, `branch-pending-binding`, `exercise-parallel-sessions`, `session-record`, `session-modes`, `prefix-append-renewal`(251), `textbook-ask`, `agent-tool-visibility` 等。真实模型/真实语音/真实 DSH 重载不是单测能证明的，最终需手测。
