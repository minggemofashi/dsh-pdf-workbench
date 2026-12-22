# CB-39 · 同一会话连点「生成解答」排队卡住，首轮仍缺 PDF 工具（H58）

## 现场

- 2026-12-21 16:00:26 用户从《概率论习题集》c07 连续提交两个题组的生成解答：第一问「习题二的 2、3 题」（地址 `thm-exr-2-s7.2, thm-exr-3-s7.2`），随后第二问「习题三的 2、3、4 题」（地址 `thm-exr-2-s7.3, thm-exr-3-s7.3, thm-exr-4-s7.3`）。界面只剩用户第一句，后面两个状态行都写「正在奋笔疾书」：F/02 是不带点的真实 streaming 空行，F/03 是带点的本地 pending 占位；用户等到 16:03:16 手动停止。
- 真实 exercise 分支 `session-89ba4e18-2117-44ca-8f5a-115fc8e2ec3a`（日志解压只读诊断，存仓库外）：
  - 会话创建 `16:00:26.349`；第一个 prompt 于 `16:00:26.633` 已进入 turn 1。首个 `request/header` 工具表只有 **`cua_run_code, edit, figure_render, read, write`**，没有 `article_pdf/pdf_text/pdf_page/pdf_find`。
  - `16:00:49.186` 第二个 `agent/inbox/spliced` 以 `target:"next-turn"` 插队；整个文件只有 **1 次 `turn/start`**，turn 1 一直占用会话，第二问从未成为 turn 2。
  - 到 `16:01:31`（step 9）第二个 `request/header` 才由 developer `tool-addition` 补入 6 个 PDF/写作工具，距创建约 65 秒。此前模型已经用 `cua_run_code` 找 Python/CLI、翻书库、读旧路径 `...\Documents\deepseek-harness\default-workspace\math-desk` 的插件源码；补工具后仍沿 cua 路线查自己的实现，最终 25 个 step、24 次调用全是 `cua_run_code`。
  - `16:03:16.225` `turn/end` 为 `{kind:"aborted",reason:{kind:"user"}}`。没有 assistant final，没有 `pdfdesk-solutions` 围栏写回，页面仍待生成；第二问也没有开始。按用户当次要求没有重试真实模型。
- 旁证：`links.json` 中该会话的 `createdAt` 为 `16:00:49.139`，比 agent 实际创建晚约 **22.8 秒**；旧静态单测全绿，只有真实日志显示首轮工具表和第二问队列。

## 根因

1. **Host 分支创建与客户端 pending 登记有窗口（H47 漏的根因）**：`routes/chapter.js` 的 `/base-session` 调 `ensureBranchSession`。`agents.create` 触发 DSH `agent/created`，插件 `createChapterLocator.chapterCached` 此时查 `pending` 尚为空，缓存 60 秒否定答案；随后 `attachToWorkspace` 等收尾耗时约 23 秒才回 HTTP，浏览器 `createSession` 返回后才 `registerPending`，即使 H47 的 `/pending` 会 `forgetChapter` + refresh 也已经晚了。题解 act 看到新分支 id 就发首问，故 step1 仍只有通用工具。
2. **求解请求没有真正另起独立会话**：`pane.js` 的 act effect 只有 `exerciseRows.length > 0` 才走 `prefix.create('session', exerciseSlot)`，且调用**没传 `fresh:true`**；`use-workbench.js` 只有 `options.fresh` 才编 continuation，`createChatSession` 的 continuation 由 `nextContinuation` 计，首个未标题化分支还可能算 0；`useChatPrefix.create` 在自动创建 busy 时直接返回 `''`。若新会话行尚未进入 React 列表或自动创建占用中，代码落到 `startTurn()` → `beginExerciseTurn` → `sendDraft`，把第二问用 `session.prompt(...,'queue')` 排入同一 DSH 会话的 `next-turn`，因此第一问不结束第二问永远不开始。
3. **离屏答案缺少自动回写**：原 `autoCard` settle effect 只观察当前 `effectiveId` 的会话；真正切到另一个独立会话后，旧会话在后台完成，`pendingAnswerWrites` 要等用户再次打开旧会话才结算，不能保证并行题解回写页面。

## 修复（H58）

- **Host 在分支可见前完成绑定**：`src/host/base-session.js::ensureBranchSession` 新增可选 `pending/pendingTitle`。section/scan 与 seeded fork 两条新建路径都在 `agents.create` 之前调用 `pending.put(sessionId,{title,bookId,code,mode})`，并在 create 失败时移除该 optimistic 记录；已有健康分支直接复用分支不重建。`routes/chapter.js` `/base-session` 传 `pending` 和 `pendingTitle: \`[${book} ${code}] ${mode}\``；浏览器随后的正式 `/pending` 仍写真实中文标题，临时标题可安全覆盖。公共 `/pending` 的 forget/refresh 原样保留。
- **一次求解一个独立习题会话**：`pane.js` 新增纯判定 `exerciseActNeedsFreshSession`：`exercise-product`/`exercise-solution`/`scaffold` 若 `pendingRequest`、`pendingTurn`、`sending`、`running` 任一为真，或当前会话已有历史消息，就新开；仅空白且无在途求解的自动创建会话可接第一问。走 `prefix.create('session', exerciseSlot, { fresh: true, wait: true })`，等它返回的 id 写入 `pending.session`，由既有发送 effect 只在该 id 发送，不再排进正在运行的旧会话。`spendAct` 丢完当前 act 后 bump `htmlActionRevision`，已排在队列里的下一题会继续处理。
- **创建串行队列**：`prefix.js` 抽出 `createCreateQueue`。普通重复点击 busy 仍返回 `''`（防连点双开）；显式求解 `wait:true` 等前一个自动创建任务结束后再执行，彼此严格排队。`use-workbench.js::createChatSession` 对显式 `fresh` 用 `Math.max(2, nextContinuation(...))`，保证 predecessor 尚未标题化时仍走 fresh 分支并命名为 `（续 2）` 起。
- **离屏回写控制器**：`pane.js` 新增 `createAwaySolutionWriteController` 与模块级 `activeChatSessionCounts`/`awaySolutionWrites`。可见 pane 的 `effectiveId` 变化或卸载时，若 `pendingAnswerWrites` 仍欠 `exercise-solution` 围栏，则 `sessionService.retain` 该 session，订阅 eventSource/session，等 `running/streaming` 结束且出现新 durable assistant 消息。有围栏时先 `take` 移除待写标记（防回到旧会话双写）再调 `postExerciseSolutions`（与可见路径共用：POST 旧 `exercise-page` 和 canonical `chapter-exercises/answers`，任一成功即广播 `CHAPTER_EXERCISES_CHANGED_EVENT`）；无围栏不 post/take，留给返回后的「收入习题页」。返回旧会话时立刻停 watcher、释放 retain，由原可见 effect 接管，不重复发请求。没有新增模型调用。
- **契约/兼容**：无新路由、事件名、locale 或存储 schema；`PendingStore` 仍使用原 `{title,bookId,code,mode,createdAt}`，不手改真实书库/会话日志；不改 DSH 本身。`client.js` 重建 3,193.2 KB；`host-ui` 重建。README、chat-sessions/exercises 功能卡、CB-27 与 CB-39 同步。

## 防回归与验证

- 新增 `test/branch-pending-binding.test.mjs` **6/6**：section 与 seeded 两条路径都在 `agents.create` 前 put；fake locator 在 create 当下读到 correct chapter（不再缓存 null）；失败 create 清理 pending；路由传参检查。
- 新增 `test/exercise-parallel-sessions.test.mjs` **18/18**：fresh 判定（空白首问、已有消息、running/sending/pending request/turn、行列表缺失、非求解 act）；`createCreateQueue` 真异步顺序（首个未完成时普通重复被丢、两个 wait fresh 依次在之后启动并返回不同 id）；离屏 controller（retain/observe、运行中不写、完成后只 take/post 一次并释放、无围栏不写保留、返回后可见 pane 接管不双写、目标已被消费只释放）；`sendDraft` 的 prompt 在等待期间 pane 已卸载但被接受时仍返回 `true`，不会让离屏待写目标被误删。
- 更新并跑通：`chat-pane` **432**、`chat-act-queue` **63**、`chat-prefix` **56**、`branch-brief` **94**、`fork-parent-source` **7/7**、`session-pending-tools` **5**、`workspace-split` **361**、`chat-chapter` **86**、`note-preparation` **12**、`client-build` **16**、`client-modules` **9**、`hook-bindings` **33**、`arch-snapshot`（routes=149/zh=en=1830/localStorage=54/endpoints=125）、`check-routes`（35 files/37 context names）、修改源文件 `node --check`、`build-client`（3,193.2 KB）、`build-host-ui`（151713/18804 bytes）全 exit 0。README lint、`dev-manual` 在本轮收尾执行并记入 next.md。
- **未覆盖**：没有重启用户真实 DSH、没有再次点击真实模型（避免制造新的付费/卡住请求）；未在真实桌面窗口做「五题两批」手测。真实日志验证的是旧版失败根因；新代码由受控 fake session/queue 与构建测试证明，最终需用户重启后手测。

## 风险/未覆盖

- 多个独立习题会话会真正同时调用模型，这是用户建议且确认的目标；各自仍是一次普通生成解答，不新增模型轮次或自动重试。并行会同时占用模型限额/上下文成本，用户点几次就起几个。
- 离屏写回只覆盖 `exercise-solution`（本次有围栏的求解）；`scaffold`/`exercise-product` 切走后仍沿既有 `pendingAnswerWrites` 在返回旧会话时结算，未扩范围。若后台求解没有围栏，watcher 保留待写目标并在返回后显示「收入习题页」；若会话异常中止且无新 durable 回答，watcher 的 retain 可能保留到返回/离开页面，不写盘。
- 串行的是**会话创建**，不是题解模型本身；每个新会话的首问在其 id 返回后立即独立发送。若 Host 自身无法创建分支/前缀缺失，`prefix.create` 仍返回空并清 armed，错误不会悄悄降级排旧会话；需重试/看既有错误提示。
- 首问前的 pending 仍是临时标题（Host 写 `[book code] mode`，浏览器正式登记覆盖成中文 `习题`）；正常流程很快覆盖，未改 pending 文件结构。
- **H82 补充（AI 批量桥）**：`pdfdesk_exercise_batch` 的 `run` 对每个题组固定 `fresh:true`，不经过客户端 `exerciseActNeedsFreshSession` / `reusableBlankSessions`；同一题组在工具内合并、跨调用在途拒绝，同章 `sessions.json` 创建与 canonical 写回按章串行；工具自建会话用创建前保留 id + Agent 级 `tools.restrict({deny})` 排除，避免递归开新批次。它不改浏览器按钮、题解提示或 H58 的串行创建队列；细节见 [章节习题](../features/exercises.md) 与 `docs/changes/next.md` H82。**2026-12-23 DSH 完整重启后的真实标准 AI 会话已验证 plan/run/check**：5 组 24 题/5 个独立会话写回并核验通过，c01/c02 在 H82 时仍按未准备阻塞；残余（c01/c02 的 B 范围由 H83 处理并已真实验证；数学正确性、浏览器并发、超时/取消）见 [章节习题](../features/exercises.md)。
- **H83 补充（AI 批量准备）**：`prepare` 只在用户明确确认整份计划后调用，走现有 OCR/`ensureBaseSession` 流程创建/复用该章的隐藏、归档 base 前缀会话；它不是题解分支，不创建独立解答会话、不写答案。准备成功后 plan 把 c01/c02 从 `preparable` 变为可运行，随后 H82 的 `run` 仍按题组开 `fresh:true` 的独立题解会话。基础通用会话保持只读；`confirm` 只是调用标记，不是安全边界。**2026-12-23 DSH 完整重启后的真实 AI 验证**：plan c01/c02 7 个题组全部 `preparable`/14 页/0.021 元/2 前缀；用户确认后 prepare 成功（2 个前缀 created、canonical 习题页/索引 present、7 个目标 runnable）；run 7 个独立题解会话/37 题 done，最终 check 25 组/101 题 25/25 ok；既有 24+40 题答案无覆盖错误，未选中本组题保持未答（仅题组元数据补齐，既有行为）；无失败/取消/重试。基础前缀 14108 tokens（cacheRead 512）；解题会话 token 未返回，不编造；数学正确性未独立复算。
