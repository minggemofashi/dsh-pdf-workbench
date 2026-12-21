# CB-46 · 只选第 5 题，却说成“章首练习的 5 题”，模型解成前五题（H68）

- **状态**：已修客户端措辞并重建 `client.js`；定向测试通过；**待重启 DSH 后重新选题手测**。未调用真实模型。
- **关联**：[章节习题](../features/exercises.md) · [章节聊天与共享前缀](../features/chat-sessions.md)

## 现场

- 用户从「章首练习」只勾选第 5 题（地址 `thm-exr-5`），自动生成的请求却是：
  ```
  帮我解答一下章首练习的 5 题
  地址：thm-exr-5
  ```
- 用户报告模型“解前五题而不是第五题”。
- 真实会话 `session-46dc6ef4-…` 核对：模型 reasoning 明确写 “User says 5题, address thm-exr-5 maybe refers set. ... solve 1-5, not 6.” 然后确实解了 `thm-exr-1..5`，交付独立 HTML。地址行只有 `thm-exr-5`，选择的 group 是整个章首组（6 题）。
- 所以选择本身是 `thm-exr-5`，不是选错五题；**首句的中文歧义**把“第 5 题”读成了“5 道题”。提示词末尾“这次要覆盖整组的全部地址：thm-exr-1..6”又强化了“要覆盖多个地址”的感受。

## 根因

1. `pane.js::exerciseSolveAskLine` 对任何 scope 都写 `${label}的 ${numbers.join('、')} 题`。对 `习题一` 这种标签大多能理解成“第 5 题”；对 `章首练习` + 单项写法“章首练习的 5 题”可直接读成“章首练习的五道题”。`done` 首行也沿用同一串，形成“章首练习的 5 题已做完”。
2. 元数据要求写 “这次要覆盖整组的全部地址：…”；这本来只约束 `pdfdesk-exercise-meta` 要覆盖整组，但文本没有说“不是解题范围”，与首句叠加后容易让模型按整组选前几题解。

## 修复与防回归

- `src/client/features/chat/pane.js::exerciseSolveAskLine`：所有有 scope 的解题请求统一写成 `帮我解答一下<组名>的第 <题号列表> 题`。单题为 `章首练习的第 5 题`，多题为 `习题一的第 1、3 题`；`done` 首行从同一 askLine 派生，变成 `章首练习的第 5 题已做完：`，不会两处漂移。
- 元数据行改为 `这次元数据要覆盖整组的全部地址：…。这些地址只用于星图元数据，不是本次解题范围；只解「地址」行列出的题。` 保留整组地址要求，但显式区分“元数据覆盖”与“解题范围”。不提任何额外 HTML；这轮的最终文件行仍来自已 ensure 的产物 stem。
- 注释同步为 `第 1、3 题`。无新路由、存储键、事件、schema；没有改 model/上下文工具。
- 测试：
  - `test/chat-action.test.mjs` 新增单题 `thm-exr-5` + 组地址 1..6 夹具：首句必须 `帮我解答一下章首练习的第 5 题`、地址行仍只有 `thm-exr-5`、done 是 `章首练习的第 5 题已做完：`、不含 `章首练习的 5 题`，并断言元数据范围澄清句。**73 checks**。
  - `test/chat-act-queue.test.mjs` 更新多题措辞 **63**；`test/exercise-bank.test.mjs` 更新元数据断言 **60**。
  - `node scripts/build-client.mjs --out client.js` exit0（3199.7 KB）；`client-build.test.mjs` **16**；`chat-action`/`chat-act-queue`/`exercise-bank` 均 exit0。`npm run build:client` 在本机 PowerShell 因执行策略禁止 npm.ps1（不是构建失败），改用 Node 入口。
  - 未调真实模型/OCR；未真机点击。

## 风险/未覆盖

- 需要重启 DSH 载入新 `client.js`，重新打开章首练习选第 5 题，确认新请求为“章首练习的第 5 题”、模型只写 `thm-exr-5`。旧聊天里已提交的请求不会重写。
- 本修复不改变“独立习题 HTML vs 写回章节习题”的产品行为：用户这次报告的是另一个问题（聊天自由请求另起了习题 HTML），需另行确认路由方案。当前 12 题解答仍只在独立 HTML 产物中。
