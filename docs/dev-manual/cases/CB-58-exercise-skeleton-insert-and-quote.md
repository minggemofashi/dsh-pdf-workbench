# CB-58 · 习题集没有 notebook.cards 时无法插卡，以及习题页「引用」与「问 AI」重复（H91）

- **状态**：已修（H91）；实现与单测完成，`client.js` 已重建 3279.6 KB，重启 DSH 后生效；**习题页真实浏览器点击未验证**（note-reader copy 探针已单独验证 5/5）。未调用真实模型/OCR。**关联**：[章节习题](../features/exercises.md) · [笔记](../features/notes.md) · [CB-33 无地址作业](CB-33-homework-answer-old-handout-style.md) · [CB-59 感悟/复制](CB-59-reflection-line-breaks-and-latex-copy.md)

## 现场

- 用户反馈：「对于习题集，没有地址也不能插入，我认为属于bug……现在只要完成OCR和前缀，就已经有笔记骨架生成，那就应该允许插入卡片」；另指出习题页顶部的通用选区「引用」与题内「问 AI 这道题」功能重复。
- 真实库只读核对：`概率论习题集` 的 `c01`/`c07` notebook `cards=[]`（c01 只有 1 条 reflection），但 source 与 canonical index 已有内容。`c07` 盘上 stored source 为 parserVersion 11、19 个 exr，而 `/note-html`、`/chapter-exercises` 使用的 `readNotePreviewSource` 重建为 parserVersion 13、38 个 exr；`s7.4` 6 题 + `s7.6` 13 题的地址只在“显示/索引”这一侧存在。
- 代码现场：`ChatAnswerCard` 的「加载卡片」只把回答的 `qa`/`guide-derivation` 块 `add-block` 到**已存在**的 `notebook.cards`；地址不在 notebook 时按钮禁用为“本章笔记还没有这个地址”；空地址失败后的 picker 只列已有卡，`answerCardTargets` 不认骨架。客户端全仓没有 `upsert` 调用，而 `add-block` 明确要求 `cardOf(next,address)` 非空。`ChatAnswerExercise`（「加载习题」）写的逐题 `exercise` 块在 v2.1.1 后又被组摘要投影忽略，实际是假入口。
- 引用现场：`问 AI 这道题` 经 `askQuoteFromAct → addQuoteToChat` 只写未发送的 quote chip；通用选区「引用」经 `QuotePickButton → addQuoteToChat` 也写同一种 chip。两个按钮在习题页同时存在，且 `ask-ai` 要求 P4 地址，选区引用允许空地址。

## 根因

1. **骨架只是只读投影**：`/note-html` 读到空 notebook 时仍用 `skeleton:true` 从头投影，但不会把骨架写进 `notebook.cards`；插入目标却只以 `notebook.cards` 为准，于是“页面有骨架、数据库无卡”时既没有可追加的卡，也没有从源地址建卡的客户端路径。
2. **写校验用了旧 source**：`routes/notes.js` 的 notebook POST 在 `storedSource` 存在时不再取 fresh preview source；`c07` 的旧 parser 11 source 缺少 19 个新题地址。显示侧与写校验侧地址空间不一致，即使补上 upsert 也会把这 19 题判成 `unknown-address`。
3. **习题页两个入口收敛到同一条引用路径**：`ask-ai` 与通用选区引用最终都只是地址型 quote chip；在已有整题入口的页面上，选区引用没有独立语义。`加载习题` 的失效则是 v2.1.1 投影改按组出摘要后遗留的旧动作。

## 修复（H91）

- `routes/notes.js`：`GET /pdfdesk/notebook?targets=1` 返回当前 preview source 的 theorem-family 落点（小节标题不是卡；习题带 `习题一 · 第 N 题 · 第 N 页` 标签）；`upsert` 始终用 `readNotePreviewSource` 校验地址，并在已有卡上先按 `cardHasBlock` 过滤重复块，重复请求返回 `{ok,notebook,duplicate:true}`。无新 schema、无新路由。
- `features/chat/card.js` + `pane.js`：`answerCardTargets` 合并已有卡与源骨架条目；`create` 状态显示「建卡并插入」；`insertNotebookBlock` 对已有卡走 `add-block`、对源地址走 `upsert`，`add-block` 返回 `no-card` 时回退 upsert；已知地址缺卡直接 upsert，无地址失败时懒读 `/notebook?targets=1` 并打开 picker。
- `hw-*` 不进入源落点，`upsert` 直接 400 `bad-card`；H52 作业页仍 `openNote:false`、`ask-ai:true`，没有把“问 AI 的回答”扩展成插卡。
- 旧「加载习题」组件/helper/UI/hooks 一并下线，避免留下假入口；旧逐题 `exercise` 块数据不迁移、不删除，继续由旧投影/历史路径读取。
- `html-render.js::BRIDGE_SCRIPT` 在 `[data-bank-root]` 页面的 `mouseup` 不再上报 `pdfdesk:selection`，通用 corner「引用」不再出现；`ask-ai` 的 act 和 `BANK_SCRIPT` 不变。笔记/普通 artifact 仍上报选区。`HTML_RENDERER_VERSION 36→37`、`CHAPTER_BANK_RENDERER_VERSION 16→17`，旧缓存页下次打开时重渲染。

## 防回归与验证

- 单测：`chat-card` **343**（含 `answerCardTargets` 合并/墓碑抑制、create 状态、create-insert upsert、add-block 回落 upsert、`upsertBlockBody`）、`chat-pane` **434**（picker 合并源条目、`insertNotebookBlock` 两种路径、旧行已移除）、`note-absorb` **61**（stale source 下 `targets=1` 含新地址、upsert 建卡/重复幂等/`hw-*` 拒绝）、`routes-notes` **152**、`exercise-bank` **62**（保留问 AI、习题页不上报选区引用、非习题页仍上报）、`textbook-ask` **96**、`act-bridge` **82**、`artifact-html` **130**、`chapter-exercise-bank` **35**、`html-render` **572**、`note-html` **127**、`notebook` **261**、`workspace-split` **361**、`chrome-autohide` **108**、`client-modules` **9**、`client-build` **16** 全过；`arch-snapshot`、`check-routes`、`node --check` exit 0。
- **未覆盖**：真实浏览器点击（c07 空 notebook 的 picker/建卡/重复点击、习题页选区无引用、问 AI 可点、其它页面引用仍可用）未验证；本沙箱无头 Edge/Chrome 未能起页面目标。未调用真实模型/OCR；未写真实库。

## 风险/边界

- notebook 写入仍无跨请求/跨标签串行锁；同一顺序重复点击已有 `cardHasBlock`/客户端 busy 保护，但两个标签同时写同章仍有理论竞态（既有边界）。
- 已知地址对应 tombstoned 卡时沿用原状态（`cardHasAddress` 计入 tombstone），未新增“恢复并插入”规则；源落点会抑制已删除卡的同址条目，避免假入口。
- 旧会话里的「加载习题」按钮随 `client.js` 重建下线；旧历史消息内容不重写，重新打开后由新客户端渲染，不再出现该行。旧逐题 `exercise` 块仍保留在 notebook 文件中，不自动清理。
- 习题页的通用选区引用仅按 `[data-bank-root]` 屏蔽；普通 artifact 页面没有该标记，仍保留引用，符合“其它页面引用不动”。
