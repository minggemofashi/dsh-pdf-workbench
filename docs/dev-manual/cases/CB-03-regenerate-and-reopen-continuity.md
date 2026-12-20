# CB-03 · 拆解重新生成、查看过程与离页连续性的坑

- **状态**：代码/夹具已修；待用户重启 DSH 手测（H15，commit `2bd685b`）。
- **关联功能卡**：[拆解任务](../features/scaffold-task.md)

## 现场

- 已经有同逻辑/按逻辑步骤的题目，面板里没有「重新生成」。
- 运行中关掉过程窗后，想从面板的「查看生成过程」再进去；点重开和点新生成没有稳定区分，可能出现重复请求。
- 切到「解答」或另一个 tab 再回来，等待文字没了，看起来像任务被打断。

## 根因

1. 题库脚本 `requestScaffold(tab)` 开头有 `hasContent(question,tab) → return`；已有步骤的 tab 根本发不出请求，渲染器也没画重新生成按钮。
2. `syncWaitingPanels` 只处理 `.bank-empty`；等待状态只对空面板显示。
3. `switchTab`/`chooseTab`/`data-bank-reveal` 会清掉 `state.waiting`，即便 Host 任务仍在跑。
4. `reader.startScaffoldTask` 的 existing-task 判断只看 `state !== 'failed'`；已完成旧 task 与正在跑的 task 被同等重开，无法表达“重新生成”。
5. 任务 UI 状态（`scaffoldTask`）在阅读器组件里；如果误以为关对话框/换页会取消任务，就会设计错。实际 Host 任务不会因 `hidden:true` 取消。

## 修复后的行为（以后照此测）

- **空面板请求**：点「请求同逻辑/按逻辑/自动」→ 生成等待文案和「查看生成过程」→ 发 `scaffold-<mode>`，不带 `regenerate`。
- **运行中重开**：点「查看生成过程」→ 再发同一 act（仍不带 `regenerate`）→ `reader` 只把已有 task 的 `hidden` 改回 `false`，**不新开任务**。
- **已有内容重新生成**：面板右上角「重新生成」→ 旧步骤仍留在屏幕上，按钮临时变「查看生成过程」→ 发 `regenerate:true` +（canonical）`section`。
- **已完成旧任务 vs 正在跑**：`reader` 用 `active = state==='starting'||'running'`；`regenerate:true` 且已有同目标任务 active 时只重开；完成/失败时才启动新 task。新 `taskId` 才会触发新的 `markArtifactWritten` 重载。
- **切 tab / 显示解答**：保留 `state.waiting`；回原 tab 仍是「查看生成过程」。关过程窗只 `hidden:true`，底部 `md-scaffold-reopen` 是第二入口。
- **离开再进**：Host 任务继续；挂载时 `GET exercise-scaffold-task?book&code` 取 `latestFor`，完成后页面重载/重读；任务表仍只在内存，DSH 重启会丢（原有限制）。

## 防回归

- `test/chapter-exercise-bank.test.mjs` 31：已有 panel 有 `data-bank-regenerate-scaffold`；空 panel 仍有请求按钮；脚本有 `hasExisting && regenerate !== true` 分支与 `hasExisting` 参数。
- `test/act-bridge.test.mjs` 79：scaffold act 的 `regenerate` 只在布尔 true 时出现。
- `.dsh-scratch/exercise-parity/prove-scaffold-ui.mjs` 17/17 PASS：真实点击请求 → 查看生成过程（同 section 无 regenerate）→ 重载已有步骤页 → 点重新生成（`regenerate:true`，旧步骤仍在）→ 再点查看过程（无 regenerate）→ 切到解答再回按逻辑仍是「查看生成过程」。截图：`.dsh-scratch/exercise-parity/shots/{scaffold-existing,regenerate-waiting}-1600-dark.png`。
- `test/feature-parity-guards.test.mjs` 守住 `active`/`reopen` 常量与关键分支。

## 风险/未覆盖

- 浏览器夹具的父层只记录消息，不运行真实 React `ReaderView`；真实 DSH 重载后的过程窗 UI 与真实模型流式仍要手测。
- 同一题同时点不同模式没有强制全局单飞（沿用页面 2.5s 节流）；同目标同模式已保证重开不重复。
- `state.waiting` 在 `goHome`/切换题目时仍会按原逻辑清理；此时 Host 任务不中断，回面板点击重生成/请求会因 active 同目标而重开，完成后重载。
