# CB-50 · 旧习题会话当前视图为空时被复用，点「生成解答」仍进入旧会话（H81）

- **状态**：已修（H81），`client.js` 已重建；**待用户重启 DSH 后手测**。未调用真实模型/OCR、未做真实浏览器点击，未改真实书库或会话数据。
- **关联**：[章节习题](../features/exercises.md) · [聊天与会话](../features/chat-sessions.md) · [CB-39 并行习题求解](CB-39-parallel-exercise-solves-and-missing-first-tools.md)

## 现场

- 2026-12-22 时间线：19:56:42 用户完整重启 DSH；19:57:39 打开旧 c04 习题会话；19:58:10 只点了一次「习题二」生成解答。
- DSH 日志：这次请求仍进入旧会话 `session-6b0d31b9-c960-4d2a-8c18-a3578711ce9e`，出现 `agent/inbox/spliced`，`target:"next-turn"`（turn 5）；没有新分支创建。
- c04 的 `sessions.json` 仍是 12-20 的旧映射，没有新分支；排除“没有重启/仍是旧客户端”，H58 的新独立会话逻辑已随 v2.2.1 加载。
- 旧会话在 ChatPane 里打开时，当前 event window 尚未加载/可见历史为空，所以 `view.messages.length === 0`；日志里单次请求未开新分支，说明 fresh 判定没有命中。

## 根因

- `exerciseActNeedsFreshSession` 只用调用时的 `effectiveId` + `view.messages.length` 判断当前会话是否空白；“旧会话当前视图为空”和“习题页刚自动创建的空白会话”完全同形，H58 的 fresh 分支被跳过。
- `startTurn()` → `beginExerciseTurn` → `sendDraft`，新请求通过 `session.prompt(..., 'queue')` 被排进旧会话的 `next-turn`，旧会话已经运行/有历史，第二问永远等在第一问后面。
- 不变量写错了：**“当前视图消息数为 0”不等于“空白新会话”**。新建的 seeded 习题分支本身可能带隐藏章节前缀历史，所以也不能用 `view.hasMore` 或 `lastTurnEndSeq` 当普通历史信号。
- 正确不变量：**只有本页面明确自动创建（前缀就绪后）或用户显式「另起/新建会话」得到、且还没有被任何消息用过的空白习题会话，才可以承接第一问；旧会话/来历不明的会话即使当前视图为空，也必须新开。**

## 修复（H81）

- `src/client/features/chat/pane.js` 新增模块级 `reusableBlankSessions`（同文件内存，随页面生命周期；不落盘），并提供 `markReusableBlankSession` / `forgetReusableBlankSession` / `isReusableBlankSession`。
- 只在本页面实际产生空白会话的入口记入 id：
  - 前缀就绪后的自动创建 effect：`prefix.create('session', activeSlot)` 返回 id 后 `markReusableBlankSession(id)`（约 4502 行）；
  - 前缀 CTA 的「新建<模式>会话」：仅在 `prefixKind === 'session'` 时记入，prefix base 不记（约 5876 行）；
  - 顶部「另起」：`prefix.create('session', activeSlot, { fresh: true })` 返回 id 后记入（约 6479 行）。
  - H58 的显式求解创建 `prefix.create('session', exerciseSlot, { fresh: true, wait: true })` 保持原样，不记入；它马上用于第一问，不应被后续求解复用。
- `exerciseActNeedsFreshSession(input)` 新增 `knownBlank`：`pendingRequest`/`pendingTurn`/`sending`/`running` 仍一律 fresh；`effectiveId` 非空时只有 `knownBlank === true` 且 `messageCount === 0` 才允许复用，`knownBlank` 不为 true 或消息数不为 0 都 fresh；空 `effectiveId` 的 `hasRows` 逻辑不变。不依赖 `hasMore` / `lastTurnEndSeq`。
- 求解 act effect 传入 `knownBlank: reusableBlankSessions.has(effectiveId)`（约 5154 行）。
- `sendDraft` 在 `session.prompt` 返回接受后、`if (!mounted.current) return true` 早退前调用 `forgetReusableBlankSession(writeSessionId)`（约 5558 行）；会话一旦被使用，后续求解不会再把它当空白。
- 契约：无新路由、事件名、locale、存储 schema、模型调用；只有客户端内存 Set。

## 防回归与验证

- `test/exercise-parallel-sessions.test.mjs` **27/27**：
  - 已知空白 auto session（`knownBlank:true, messageCount:0`）可接第一问；
  - 旧/未知会话（`knownBlank:false` 或不传）即使 `messageCount:0` 也必须 fresh；
  - 有消息、`running`/`sending`/`pendingRequest`/`pendingTurn` 仍 fresh；
  - mark/is/forget 的实际调用，以及“发送接受后清除”；
  - act effect 把本页面 `reusableBlankSessions.has(effectiveId)` 作为 `knownBlank` 传入；
  - 自动创建 / 前缀 CTA session 创建 / 「另起」都记入；H58 显式 fresh 求解创建不记入；
  - 发送被接受时在卸载早退前清除。
- 同时通过：`chat-pane` **432**、`chat-act-queue` **66**、`client-build` **16**、`client-modules` **9**、`hook-bindings` **33**、`node --check client.js`（exit 0）；`npm.cmd run build:client` → exit 0（3209.5 KB）、`npm.cmd run build:host-ui` → exit 0（151713/18804 bytes）。裸 `npm` 被本机 PowerShell 执行策略拒绝；等价的 `node scripts/build-client.mjs --out client.js` / `node scripts/build-host-ui.mjs` 也 exit 0。
- **未覆盖**：没有重启用户真实 DSH、没有再次点击真实模型（避免制造新的付费/卡住请求）、没有做真实浏览器点击；没有修改真实书库或 c04 会话数据。用户重启后需手测：打开旧 c04 习题会话只点一次「生成解答」，应新开独立会话而不是进旧会话 `next-turn`；同时验证全新自动空白会话第一问仍可复用、点「另起」后的空白会话可接第一问、第二问仍新开。

## 风险/边界

- `reusableBlankSessions` 只在当前页面内存中；刷新/重启后清空，旧会话自动按“来历不明”新开，属于安全退化。
- 若本页面创建的空白会话被插件之外的通道写入消息，而插件当前视图仍未加载，仍可能命中 `messageCount === 0`；这是现有 event window 的未覆盖边界，正常从习题聊天发送会在 `sendDraft` 接受时清除 id。
- 本修复只改变“求解/拆解可否复用当前会话”的判定，不改 H58 的创建串行队列、离屏回写、URL 或数据写回。
