# CB-33 · AI 根据附件作业写出的解答仍是旧 handout 长文样式

- **状态**：H51 已修；H52 后续补齐三种拆解 +「问 AI 这道题」（待重启 DSH 手测）。H51 的只读星图保住了样式；它刻意隐藏的写回动作在 H52 按本地目标补回，不再落回 handout。
- **关联功能卡**：[章节习题](../features/exercises.md) · [阅读器工作台](../features/reading-workspace.md) · [CB-32 分栏 PDF 抖动](CB-32-sidebar-fit-width-jitter.md)

## 现场

用户截图里右栏打开的「第十九章 习题十三 解答」是旧版 handout 长文：大标题下按 `##` 顺序铺开题干、证明横条，没有新版章节习题的“习题十三”星图/行星总览。用户补充：这个习题是根据附件 homework13 让 AI 解答的，只要把样式改过来，展开收回正常（不是 H44–H50 的 PDF 宽度抖动）。

## 根因

- 真实会话 `session-b1aaa31a…`（`[卓里奇数分二 c19] 习题（续 2）`）01:26 用户发「看到附件作业13，解答一下」。模型按旧 `exerciseContract` 写了 `产物/卓里奇数分二/c19/卓里奇数分二 第十九章 习题十三 解答.md`（4 个 `##`，每节 `::: stmt` + `::: prf`），并调用 `article_pdf(format:"html", layout:"handout")`，生成 `同stem.html`（renderer 33）。
- 该文件没有 `.addresses.json`，文件名里的「习题十三」不在 c19 canonical 的两组（习题一 8 题、习题六 20 题）中，`headingAnchorsFor` 返回 `[]`。`src/host/routes/artifacts.js` 的 `isBank` 要求所有 `##` 都有 `thm-exr` 地址，因此走 `renderMarkdownHtml` 旧 handout 分支。c19 的 canonical `chapter.html` 是另一个保留 tab，不是截图这个旧 artifact；H50 改的是分栏 PDF，也与此无关。

## H51 修复（当时只读；H52 后续见文末）

- `src/host/routes/artifacts.js`：在原 `isBank` 外增加 `anonymousExercise`——无 anchors、stem 含 `习题N`、每个 `##` 的 `stmt`/`prf` 都非空 → 造局部展示锚点 `hw-1…hw-N`，仍调用 `renderExerciseBankHtml(..., readOnly:true)`，`kind:'bank'`。这样原有的星图首页、单题页、显示解答、目录、打印/导出都沿用成熟习题页；文件无地址时不会生成可写回的假地址按钮。
- `src/host/exercise-bank.js`：`renderExerciseBankHtml` 新增可选 `readOnly`（默认 false，canonical/有地址 bank 完全不变）。readOnly 时只输出 `解答` tab，不输出 `data-bank-ask-ai`、`data-bank-open-note`、`data-bank-generate-answer`、`data-bank-request-scaffold`、拆解三种子页及重新生成；星图上的拾取、单题上的显示解答仍由原有 BANK 脚本处理。
- `HTML_RENDERER_VERSION 33→34`：旧 artifact 缓存（含这篇作业13）下次 GET 自动 re-render。未改 canonical 默认内容，`CHAPTER_BANK_RENDERER_VERSION` 保持 14；没有 route/schema/storage/locale 变化，client 无改动。

## 防回归与验证

- `artifact-html` **129/129**（新增：无地址补全作业答案 → bank skin、2 行星/2 题、`addr-hw-*`、无后端动作按钮，renderer34）；`exercise-bank` **60/60**；`chapter-exercise-bank` **33/33**；`chrome-autohide` **95/95**（版本断言更新）。
- 真实 c19 `习题十三 解答.md` 直接按新分支渲染：4 sections、4 行星、4 题，无 `data-bank-ask-ai`/拆解 tab，仍保留导出按钮；`.dsh-scratch/homework-bank/bank2.png` 视觉与新版习题星图一致。无头 Edge 用 `pdfdesk:restore-bank-view` 进第 1 题（题目 "1. 不完全 Gamma…"），点「显示解答」后 `answerHidden=false`，读取到真实证明正文，console errs=[]。
- PDF 页回归要求：H44–H50 已分别记录在 `docs/changes/next.md` / `docs/todo.md` / CB-32；本轮只改 Host 的 `exercise-bank.js` 和 `routes/artifacts.js`（不碰 `view.js` / `page.js` / `reader.js` / `side.js` / `client.js`）。本次为小 bug 未跑全量。

## 风险 / 未覆盖

- 只接管「无地址 + 文件名带习题编号 + 每节 `stmt` 与 `prf` 完整」的 AI 作业答案；没有 `stmt/prf` 的手写/旧 handout 保持旧长文，不强行转换。真实 DSH 需重启加载 Host 后重新打开该 artifact；在此之前 route 仍会读 renderer 33 的旧 `.html` 缓存。
- 局部 `hw-N` 只作为 DOM 锚点（目录跳转/恢复题目），不会进入可写回链路；所有依赖真实章节地址的按钮在 readOnly 下已省略。没有在真实 DSH 窗口自动点击重启后的页面。

## H52 后续：从只读星图补回三种拆解 + 问 AI（2026-12-21）

- 用户确认这是新需求并同步改手册：补齐同逻辑 / 按逻辑 / 自动三种拆解（请求、过程窗、重新生成、等待/完成刷新保留原题原 tab）和「问 AI 这道题」（只把引用放进未发送草稿，不调用模型）；「在笔记中查看」「生成解答」仍隐藏，打印/导出保持。用户选定 **题干指纹 + 独立作业 sidecar**，交互沿用现有题库。
- **不能把 `readOnly` 直接改 false**：H51 的 `hw-1…N` 只是展示序号，canonical 的 `exerciseTargetOf` 不认，直接发 act 会 404 或写错位置。H52 在 `src/host/homework-scaffold.js` 用归一化 `::: stmt` 正文（+ 同文重复序号）的 SHA-256 前 16 位生成 `hw-…` 地址：只认题干，不含标题/证明/位置/mtime；重排、只改证明、重渲染或重启不变，改题干视为新题（旧条目留在 sidecar 不删除）。拆解独立存 `<stem>.homework.json`（format 1，`book`/`code` + `items:[{address, mode:'same'|'steps', steps, updatedAt}]`）；同 `(address, mode)` 覆盖、另一个 mode/其它题保留；不碰 canonical index、`.addresses.json`、`.scaffold.json` 或 md。
- 接线：`routes/artifacts.js` 无地址分支用 `homeworkAnchorsOf` → 读作业 sidecar 映射成现有 `scaffolds`；`renderExerciseBankHtml` 保留 `readOnly` 默认语义并新增 `capabilities:{asking,scaffold,solve,openNote}`（作业页 `asking/scaffold:true`、`solve/openNote:false`），`bank-data.homework:true` 只作业页写。`bankScriptFor(true)` 只为作业页派生脚本：`postAct` 给 `scaffold-*` 加 `homework:true`，`viewPayload` 带该题 `address`；共享 `BANK_SCRIPT` 原样（canonical/legacy 输出字节不变，`CHAPTER_BANK_RENDERER_VERSION` 仍 14）。`address-bridge.js` 仅对 `scaffold*` 保留字面量 `homework:true`；`reader.js` 的 `startScaffoldTask` 将其纳入 `sameTarget` 并随 start POST；任务服务 `publicTask` 可选回传 `homework:true`。`routes/notes.js` `/exercise-scaffold-task` 的 start 收到 `homework:true` 走 `homeworkTargetOf`（stem 含 `习题N` + 每节 stmt/prf + 地址命中当前题干指纹；带 section 拒绝）→ 同一隐藏会话任务服务 → `writeHomeworkScaffoldResult` 按 `(address, mode)` 合并写作业 sidecar（同文件写入进程内串行）。`HTML_RENDERER_VERSION 34→35`；`.html.meta.json` 可选 `homework:{size,mtimeMs}` 参与 `/artifact-html` 缓存判定（增/改/删 sidecar 会重渲染）；`client.js` 重建 3,176.8 KB。
- 验证（定向；未跑全量、未起无头浏览器、未调用真实模型）：`homework-scaffold`18、`artifact-html`130（hw 地址、三 tab、问 AI、无 solve/open-note；写 `.homework.json` 后缓存失效并渲染拆解）、`chapter-exercise-route`50（任务 start→done→sidecar、mode 覆盖/保留、拒绝错地址/带 section、canonical index/旧 sidecar/地址/md 不变、重排+改证明后仍命中同址）、`act-bridge`82、`exercise-scaffold-task`24、`exercise-bank`60、`chapter-exercise-bank`33、`chrome-autohide`95、`client-build`16、`node --check`、`build-client`/`build-host-ui` 全 0；真实 homework13 只读纯渲染 4 题 → 4×三拆解 tab、4 个问 AI、0 生成解答/在笔记按钮（不写真实库）。
- 风险/未覆盖：真实 DSH 未重启，真实作业页请求→过程窗→完成刷新保留原题原 tab→重启重开仍在，需用户手测；真实模型是否返回带 `hw-…` 地址的 `pdfdesk-card` 还未实跑（走同一 `scaffoldFromAnswer`/任务服务）；题干重写会换地址，旧拆解不再挂到新题；跨进程并发写未覆盖。H44–H50 PDF 记录与 CB-32 保留未动。
