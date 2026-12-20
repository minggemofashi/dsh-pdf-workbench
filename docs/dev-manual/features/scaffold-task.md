# 功能卡 · 习题拆解任务（同逻辑 / 按逻辑 / 自动）

- **状态**：2026-12-20 H15 后；代码/夹具已验，待用户重启 DSH 真机手测。
- **先看入口**：[章节习题](exercises.md) · 事故卡 [CB-02](../cases/CB-02-canonical-scaffold-no-target.md) / [CB-03](../cases/CB-03-regenerate-and-reopen-continuity.md)

## 用户应看到的效果（验收从这 6 条倒推）

1. 打开「同逻辑 / 按逻辑 / 自动」空面板**不请求模型**；只有点“请求…”按钮才开始。
2. 点后出现过程窗（准备/生成阶段、流式 thinking、最终回复；完成后可继续向同一隐藏会话问反馈）。
3. 等待时按钮变「查看生成过程」；点击会重开同一任务窗，不启动第二份、不重复扣费。
4. 关闭对话框 / 切到别的 tab / 离开阅读页，任务继续在 Host 跑；回来能接上（过程窗或底部重开 chip 或新一轮打开页面看到结果）。
5. 完成后同校/按逻辑面板显示步骤；右上角有「重新生成」；点它保留旧步骤在屏幕、启动新一轮，完成后替换该 mode；其他 mode 不丢。
6. 自动选择写入模型实际选的 same/steps，并在原题自动打开那一页，不保存第三份 auto 面板。

## 完整实现链（按调用顺序）

### A. 题库页面/脚本（`exercise-bank.js` + `exercise-bank-assets.js`）

- `renderExerciseBankHtml` 每个题输出 4 个 tab：`answer / same / steps / auto`；空 scaffold 的 panel 有 `.bank-empty` + `[data-bank-request-scaffold="<mode>"]`；已有 scaffold 的 panel 头部有 `[data-bank-regenerate-scaffold="<mode>"]`（「重新生成」），步骤由 `question.scaffold` 渲染；`bank-data.questions[]` 含 `same/steps/auto`。
- `bank-data` 对 canonical 页另带：`canonicalSolve:true`、`canonicalSectionId`、`canonicalExercises`、`groupLabel`；legacy 页有 `pageStem`（文件名 stem）。
- `postAct(action,question,text,regenerate)`：
  - payload = `{type:'pdfdesk:act',action:'scaffold-<mode>',address,text,link:String(data.pageStem||'')}`；
  - canonical（`canonicalSolve===true`）且 `action` 以 `scaffold` 开头：若 `canonicalSectionId` 非空，加 `section`；
  - `regenerate===true`：加 `regenerate:true`；
  - `exercise-solve` 另当别论（加 `exercises`,`group`）。
- `requestScaffold(tab, regenerate)`：
  - 只允许 `state.view==='question'` 且 `tab!=='answer'`；
  - `hasExisting=hasContent(question,tab)`；如果已有内容且 `regenerate!==true` 则直接 return（防误触／双击空请求）；
  - 若 `state.waiting` 正好是当前 index+tab：只 `postAct('scaffold-'+tab, …, 无 regenerate)` 让父层重开当前任务，return；
  - 否则 2.5s 节流后设置 `state.waiting={index,tab,at}`，`pendingAutoBefore`（auto 用），`state.tab=tab`，`paintTabs`/`announceView`，`postAct(..., hasExisting)` —— 已有内容重生成时第 4 参数为 true，发 `regenerate:true`。
- `syncWaitingPanels`：遍历 `panels`，`taskWaiting = state.waiting 匹配当前 index+tab`；空面板的 title/note/button 在 waiting 时显示“正在生成…”/“查看生成过程”；已有面板的 regen 按钮在 waiting 时显示「查看生成过程」并 `data-bank-waiting="true"`，否则恢复 `data-bank-idle-label`（「重新生成」）。
- `switchTab`/`chooseTab`/显示解答：不再因切 tab/收放解答清掉 `state.waiting`，所以回来还是等待态。`goHome`/切换题目仍是原有清理逻辑（Host 任务不受影响；点击已有/请求动作时同目标任务会重开）。
- `viewPayload()` 的 `waiting` 只对 `!hasContent(question,tab)` 为 true（等待新空面板）；已有内容重生成不回写 waiting 到父层，避免完成后恢复视图残留“查看生成过程”。
- 脚本读取 `parentWindow()` 发消息；顶层打开时无 parent 不会动作（必须在 iframe 中）。

### B. 桥（`src/client/features/workspace/address-bridge.js`）

- `readActMessage(event,win)`：仅 `event.source===win`（或注册帧）、`type==='pdfdesk:act'`、`action` 在 `BRIDGE_ACT_ACTIONS` 白名单（`scaffold-same`,`scaffold-steps`,`scaffold-auto`,`scaffold`,`simple-exercise`,`exercise-ask`），地址合规、text 非空。
- 对 `action.indexOf('scaffold')===0`：`section = bridgeActSection(data.section)`（只接受 `/^[A-Za-z0-9_.-]{1,100}$/`）；`regenerate = data.regenerate === true`；返回对象只在该两值存在时加 `section`/`regenerate:true`，旧 act 键数不变。
- `ArtifactHtmlStage` 收到 `pdfdesk:act` 后补 `kind:'html',bookId,code` 并交给 reader `dispatchHtmlAction`。

### C. 阅读器（`src/client/app/panes/reader.js`）

- state：`scaffoldTask`（object|null）、`scaffoldTaskRef`（镜像 ref，供事件用最新值）、`scaffoldDone` ref（taskId 去重重载）。
- `startScaffoldTask(payload)`：
  - `kind=htmlActKindOf(action,address)` 必须为 scaffold；`prompt=htmlActRequest(payload)`；`section=payload.section||''`；`name=artifactScaffoldName(payload.link)`；`name==='' && section===''` 只弹 notice 并 return true（避免空等待；以后新来源必须给出合法目标）。
  - `existing=scaffoldTaskRef.current`；`active = existing && (state==='starting'||'running')`；`sameTarget=existing && state!=='failed' && book/code/name/address/section/mode 相同`；`reopen=sameTarget && (payload.regenerate!==true || active)`；true 时只 `setScaffoldTask({...hidden:false})`，return。
  - 否则设新 state `{taskId:'',state:'starting',phase:'prepare',mode,address,name,section,book,code,hidden:false,...}` 并 POST `exercise-scaffold-task {action:'start',book,code,name,address,mode,prompt,...(section?{section}:{})}`；返回 `taskId` 后写回 state；失败显示 notice 并 state:'failed',error。
- `sendScaffoldFeedback(question)`：POST `{action:'feedback',taskId,question}`。
- 轮询 `useEffect`：`task.state` starting/running 或 `feedbackState` running 时每 700ms `GET exercise-scaffold-task?taskId=`；done 时若 `scaffoldDone.current!==taskId` → 置该 ref → `markArtifactWritten()` + `loadArtifacts(bookId,code,true)`；保留 `hidden`。failing 状态保留 error。
- 挂载恢复 `useEffect`：`GET exercise-scaffold-task?book&code` → `payload.task`；若 previous 同章则保留；否则 `{...latest,hidden:true}`（不强行弹窗）。返回时由 stage 重新加载/轮询接上。
- UI：`ScaffoldProcessDialog`（`features/exercise/scaffold-panel.js`）展示阶段、mode 标签、thinking/reply/feedback 输入；遮罩/×只调 `onClose` → `hidden:true`；底部 `md-scaffold-reopen` 按钮 `hidden:false` 重开；不会 cancel 任务。
- `ArtifactHtmlStage` 在 `artifactRevision`/`loadArtifacts` 后重挂 iframe；`bindHtmlFrame` 恢复 `bank-view`/scroll 到原题原 tab。

### D. Host 任务/路由（`src/host/exercise-scaffold-task.js` + `src/host/routes/notes.js`）

- `createExerciseScaffoldService` 内存表：`start()` 建 task（`taskId=exscaffold-…`, mode,address,name,section,book,code,prompt,target 等）→ 异步 `runGenerate(task)`：
  - `sessionServices()` 返回 `{agents,query,workspace,...}`；新隐藏 session id `session-pdfdesk-scaffold-${taskId}`；`services.agents.create` → agent；`followup(prompt)`；`watchAssistantStream` 或轮询 `query.readSession` 收 thinking/reply。
  - `waitForTurnStart`/`whenIdle`/`withTimeout`；完成后 `scaffoldFromAnswer(text,address)` 解析一个 `pdfdesk-card` 围栏里的 `{address,scaffold:{mode:'same'|'steps',steps[]}}`（无 blocks；缺 address 可以，错 address 拒绝）；归一化 steps（1–6）→ `writeScaffold(scaffoldTasks target, scaffold)`；`task.mode=scaffold.mode`；state done；finally archive/dispose 会话。
  - 失败（无卡/模型失败/超时/写盘失败）→ state failed + error；publicTask 不含隐藏内部字段；`status(taskId)`、`latestFor(book,code)`、`feedback({taskId,question})`（完成后可在同一隐藏会话 `runTurn` 再问，feedbackState）；不持久化，DSH 重启即失。
- 路由 `GET /pdfdesk/exercise-scaffold-task?taskId=` → 任务 state；`GET ?book&code` → `latestFor`；POST `start`/`feedback`（`isSameOrigin`、`mutationBody` 限制 64KiB）。
- `start` 验证：
  - `name`：canonical (`section` 非空) 允许空 name；legacy 必须 `/\.(?:md|markdown)$/i` 且无 `/\`；
  - `mode` 属于 `SCAFFOLD_MODES`（`same/steps/auto`），`prompt.trim()!==''` 且 ≤32000；
  - `exerciseTargetOf({book,code,address,section})` 从章 source 重算 group；section 模式核验 `target.group.sectionId===section`；
  - legacy 再 `stat(join(artifactDir,name))` 必须存在。传 `target:{book,code,name,address,section}` 给 service。
- `writeScaffoldTaskResult(target, scaffold)`（闭包在 `createNoteRoutes` 内）：
  - 解析 `section=target.section.trim()`；`exerciseTargetOf`；section 非空时核验 group；`headingIndex=group.addresses.indexOf(address)` 需 ≥0；steps 1–6。
  - `section===''`（legacy）：`chapterArtifactDir` + `join(dir,name)` 查文件；读旧 `.scaffold.json` → `parseScaffold(existing,{book,code,source:identity})` 保留其他题/mode → 替换同 headingIndex+mode → `writeTextAtomic` 写回。source identity = `{size,mtimeMs:round}`。
  - **两种来源都**：`ensureChapterQuizFor(resolved.match)` 得到 canonical index（若 null 抛错）；`now=ISO`；`current=optionalRecord(index.scaffolds[address])??{}`；`nextScaffolds={...index.scaffolds,[address]:{...current,[scaffold.mode]:{steps,origin:'canonical',updatedAt:now}}}`；`writeChapterQuiz({library,book:resolved.match.book.id,code:resolved.match.chapter.code,index:{...index,scaffolds:nextScaffolds,generatedAt:now}})`。
- `exercise-quiz.js`：`CANONICAL_SCAFFOLD_ORIGIN='canonical'`；`scaffoldEntryOf` 读 previous 时只保留 origin canonical 的 `origin/updatedAt`，其它输出 `{steps}`；`buildChapterQuizIndex` 每 mode 先铺 legacy，再对 prior：`priorSlot.origin==='canonical' || entry[mode]===undefined` 才覆盖/填缺。因此：
  - legacy `.scaffold.json` 外部改写但同 mode 已有 canonical previous：canonical 保持；
  - 没有 canonical previous 的旧数据仍照旧显示/迁移；
  - 任务任一路径（legacy 也）写过后，canonical index 会持有 canonical origin。
- 页面刷新：任务完成时 client `markArtifactWritten` 重挂 `ArtifactHtmlStage` → GET `/chapter-exercises?...theme=`（`ensureChapterQuizFor` 重建 index → `chapterExerciseService.ensure` 按 theme/hash 重建 `chapter.html` + sections）或 GET `/artifact-html`（读 `.scaffold.json` 重渲染缓存）；无需手动清缓存。

## 关键测试

- `test/chapter-exercise-route.test.mjs` 43：真实 createNoteRoutes + fake session services：canonical start → done → index origin canonical + updatedAt → 按节 HTML 新步骤/重生成按钮 → 写旧 legacy 冲突 sidecar 后 canonical 仍胜 → 第二次重生成替换旧步骤，旧步骤不在 HTML → legacy start 仍写 `.scaffold.json` 且保留 steps，不变。`mutationBody: realMutationBody` 已接入 harness。
- `test/exercise-scaffold-task.test.mjs` 19：服务状态机/fake 流/解析/feedback/latestFor/关闭隐藏；`test/act-bridge.test.mjs` 79：新可选字段与旧 shape。
- `test/chapter-exercise-bank.test.mjs` 31、`feature-parity-guards.test.mjs` 8。
- 真实浏览器：`.dsh-scratch/exercise-parity/prove-scaffold-ui.mjs` 17/17（详见 CB-03）。
- 真机未验：仍需用户重启 DSH 后点一次（H15）；真实模型返回/反馈 UI 未在本轮自动覆盖。

## 想扩展时先查

- 新 mode：`SCAFFOLD_MODES`、`scaffolds` merge、bank 渲染 `tabsHtml`/`scaffoldPanels`、脚本 `requestScaffold`/`waitTitle`、client `htmlActKindOf` mapping `HTML_ACT_SCAFFOLD_MODES`、`scaffoldFromAnswer` 允许 mode、测试全补。
- 新数据来源：别只改脚本的 `link`；给 Host 一个可验证的写目标（如 section），并更新 `writeScaffoldTaskResult` 与 merge；否则会复现 CB-02。
- 持久化任务：当前明确只在内存（重启丢）；若要做跨重启续跑，需单独设计 task log/恢复与幂等，不要在 UI 假装修复。
