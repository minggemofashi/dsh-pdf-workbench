# CB-18 · 聊天流式、通用会话工具与异步状态

- **状态**：历史已修；v2.1.0/v2.1.1 经验；关联 [聊天与会话](../features/chat-sessions.md) · [通用会话](../features/general-chat.md)

## 现场

- 一条回答从等待→流式→最终重挂三次：入场动画重播、高度跳动、输入区状态闪；提问没有真正发到新会话。
- 通用会话切回列表/别的会话再回来，工作区选择被清成“选择工作区…”，且无法找回（localStorage 被 removeItem）。
- 通用书库工具抛 `value is not lossless JSON`；问题 HTML 页签白屏（同源 iframe）。
- 新版 DSH 下阅读工具（`pdf_page` 等）对 Agent 不可见，模型说无法读页；或 `cordis.patch.yml` 升级后 preset 不再带工具。
- 章节语音转写插入时覆盖用户新输入的草稿，或识别完自动发送；输入法选字 Enter 直接发送。

## 根因/修复

1. **稳定 key**（T-20261218-33 / `b19bc2a`）：pending 在消息数组外独立 `<li>`，live 用 `live:<attemptId>`、final 用 `msg:<seq>`，React 视为不同节点；修：`turn:<...>` 稳定 key + `chatTurnRowPlan` 把流式/最终来源别名到同一行，pending 与 durable 放同一 keyed 数组；最终到达只停表不清轮次身份。`test/chat-pane.test.mjs` 的 `chatTurnRowPlan`/key/布局断言。
2. **异步初值是“未知”不是“删除”**（T-20261218-03 / `857a366`）：`workspaces=[]` 初始被旧 effect 当已删除并清记忆；修：`findGeneralWorkspace` 只查不写；暂缺时保留 workspaceId，回填恢复；仅显式清除才 removeItem。`general-chat.test.mjs`。同类：其他异步 store/shelf/cache/note tasks 都要区分 loading/missing/deleted。
3. **宿主 lossless JSON 与 CSP**（T-20261218-08 / `857a366`）：`chapterSummary` 带 `from/to: undefined` 自有属性被 DSH lossless 校验拒绝 → 可选字段只在有值时展开，不能 JSON.stringify 后当没事；问题 HTML 响应头 `frame-ancestors 'none'` 阻止同源 iframe → `'self'`（其余 CSP 保持）。`general-library-tool.test.mjs`、`general-routes.test.mjs`。页签关闭（×）仅藏，不删文档。
4. **工具注册/授权与 DSH 升级**（T-20261218-01）：工具名存在不等于当前 Agent 有 include；DSH 新版默认关工具/工具组结构变化，须在注册/Agent include（及 `cordis.patch.yml` 的官方 `preset-chat` 完整副本）同步授权；升级 DSH 后重同步预设，不要手改成不完整子集（可能污染其它 Agent）。`agent-tool-visibility.test.mjs`。
5. **会话与预设/旧槽**：`CHAT_SLOTS` 仅 `qa/exercise`；旧 `general/extract/guide` 只归 `qa`，不再生成旧多槽界面；通用会话是独立 `GeneralPane`+`general/*` 原生 chat 会话，不是旧章节 general 槽。模式切换/另起要 `fresh:true`、清 composer 前等 brief 注册成功（`branch-brief`/`chat-pane` 等）。
6. **输入/语音/草稿**：另起新会话如 brief 注册失败要回退草稿+记日志，不丢用户输入；语音转写入原光标、不自动发送、识别期间草稿被编辑则保留待插入并提示（取消不插入）；IME composing 时 Enter 不发送；重试/发送/取消是同一轮 UI 行。`chat-voice`/`chat-draft` 等 + 真机手测（语音依赖 DSH 官方就绪，单测无法全验）。

## 防回归 / 验证

`chat-pane`、`chat-voice`、`chat-draft`、`chat-slots`、`chat-question-inject`、`chat-prefix`、`chat-longform`、`general-chat`、`general-store`、`general-routes`、`general-library-tool`、`general-attachment-tool`、`general-document-html`、`general-model-capabilities`、`agent-tool-visibility`、`branch-brief`、`session-*` 等。真实 DSH 升级后的工具/预设、官方语音、原生工作区列表手测；不要以纯 Node 测试说“宿主 UI 已验”。
