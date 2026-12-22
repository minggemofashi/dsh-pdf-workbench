# 待发布批次（自 v2.2.1 起）

> 本文件记录 v2.2.1 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v2.2.1.md（2026-12-22）。

## T-20261222-H81 · 旧习题会话即使当前视图为空，也不再被新求解复用

- **结果**：重新打开旧习题会话（例如 c04）后点「生成解答」，不会再因为聊天视图尚未加载而把新请求排进旧会话的 `next-turn`；只有本页面刚自动创建或用户显式「另起/新建会话」得到、尚未被使用过的空白会话才能承接第一问。
- **入口**：`src/client/features/chat/pane.js` —— 模块级 `reusableBlankSessions` Set 与 `markReusableBlankSession`/`forgetReusableBlankSession`/`isReusableBlankSession`；自动创建 effect（约 4502 行）、前缀 CTA 的 session 创建（约 5876 行，仅 `prefixKind === 'session'`）、顶部「另起」（约 6479 行）记入 id；`exerciseActNeedsFreshSession` 新增 `knownBlank` 输入（约 218 行）；求解 act effect 传入 `knownBlank: reusableBlankSessions.has(effectiveId)`（约 5154 行）；`sendDraft` 在 `session.prompt` 被接受后、卸载早退前清除（约 5558 行）。H58 的 `prefix.create('session', exerciseSlot, { fresh: true, wait: true })` 创建路径保持不变、不记入。
- **原因**：H58 的 `exerciseActNeedsFreshSession` 只按调用时的 `effectiveId` + `view.messages.length` 判断当前会话是否空白。旧 c04 会话打开时当前 event window/可见历史尚未加载，`view.messages.length === 0`，与习题页刚自动创建的空白会话完全同形，导致 fresh 分支被跳过，`startTurn()` → `sendDraft` 把请求 `session.prompt(..., 'queue')` 进旧会话 `next-turn`。现场证据：2026-12-22 19:56:42 重启 DSH，19:57:39 打开旧 c04 会话，19:58:10 点一次「习题二」生成解答，DSH 日志进 `session-6b0d31b9-c960-4d2a-8c18-a3578711ce9e` 的 `agent/inbox/spliced target:"next-turn"`（turn 5），c04 `sessions.json` 仍是 12-20 旧映射。正确不变量是“只有本页面明确新建且未被使用的空白会话才能复用”；不能用 `hasMore`/`lastTurnEndSeq` 当普通历史信号（seeded 分支可能带隐藏章节前缀历史）。
- **契约**：无变化；无新路由、事件名、locale、存储 schema、模型调用，仅客户端内存状态（随页面生命周期）。
- **验证**：`node test/exercise-parallel-sessions.test.mjs` → exit 0，**27/27**（更新原 fresh 判定/队列/离屏 controller；新增 knownBlank true+0 复用、旧/未知会话 knownBlank false/缺失仍 fresh、messageCount 非 0 仍 fresh、pending 状态仍 fresh、mark/is/forget、自动创建/前缀 CTA/另起记入、H58 fresh 求解创建不记入、发送接受清除）；`node test/chat-pane.test.mjs` → exit 0，**432**；`node test/chat-act-queue.test.mjs` → exit 0，**66**；`node test/client-build.test.mjs` → exit 0，**16**；`node test/client-modules.test.mjs` → exit 0，**9**；`node test/hook-bindings.test.mjs` → exit 0，**33**；`node test/dev-manual.test.mjs` → exit 0，**10**；`node --check client.js` → exit 0；`npm.cmd run build:client` → exit 0（3209.5 KB）；`npm.cmd run build:host-ui` → exit 0（151713/18804 bytes）；等价的 `node scripts/build-client.mjs --out client.js` / `node scripts/build-host-ui.mjs` 也 exit 0。裸 `npm run build:*` 被本机 PowerShell 执行策略拒绝（未产生真实退出码），故用 `npm.cmd`。
- **风险/未覆盖**：未重启用户真实 DSH、未调用真实模型、未做真实浏览器点击，未改真实书库/c04 会话数据；需用户重启后手测：打开旧 c04 习题会话只点一次「生成解答」应新开独立分支，以及全新自动空白会话第一问复用、「另起」后的空白会话复用、第二问仍新开。若本页面新建的空白会话被插件外通道写入消息且当前视图仍未加载，`messageCount === 0` 仍可能误判，属现有人工未覆盖边界。
- **用户可见**：修复重新打开旧习题会话后点「生成解答」仍继续用旧会话、把新问题排在旧任务后面的问题；现在每次「生成解答」都会在独立的新会话中进行，旧会话即使当前看不到历史也不会被复用。
