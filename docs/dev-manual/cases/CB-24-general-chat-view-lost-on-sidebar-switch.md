# CB-24 · 点原生 DSH 左侧会话再回来，通用会话被重置回聊天首页

- **状态**：已修（H26）；无头 Edge 挂载夹具 H26 两条通过；**待用户重启/重载 DSH 后手测**。
- **关联功能卡**：[通用会话](../features/general-chat.md) · [CB-18 通用会话状态](CB-18-chat-streaming-and-general-state.md) · [CB-06 静态测试假绿](CB-06-static-tests-vs-real-host.md)

## 现场

- 在通用会话里打开了问题 HTML 文档（或附件库里的 PDF 页签/附件面板）后，点原生 DSH 左侧栏的某个会话，再点「PDF阅读」回来：原来的文档/PDF/面板不见了，被重置回普通聊天首页（「异常切出」）。
- 这不是历史/会话数据丢失（`useGeneralNav` 的 view/sessionId 都在、卡片与内容也还在），只是当前停留的界面回到默认。

## 根因

1. `generalNavigation`（`src/client/features/general/state.js`）只在模块级保存 `view`（list/chat）和 `sessionId`；一个通用会话内部当前停留的界面状态全在 `GeneralChat` 的局部 `useState`：`openDocumentId/openDocumentQuestionId/openPdfTabs/activePdfName/attachmentsOpen/closedDocumentIds`。
2. 点原生 DSH 左侧会话时主槽位从 `pdfdesk` 切到 `conversation`，`WorkbenchRoot → GeneralPane → GeneralChat` 整体卸载；再次点「PDF阅读」时模块级 `generalNavigation` 还在（所以还知道是哪个会话），但 `GeneralChat` 重新挂载、六个 `useState` 回到初始值（重置 effect 更把文档/PDF 页签写为 `''/[]`），于是落回聊天页。
3. `props.general.openDocumentId/openAttachments` 只是从列表搜索时的一次性导航提示，不会随用户点击文档页签/PDF/附件面板回写，不能当“上次停留界面”的存储。

## 修复（H26）

- `state.js` 新增按 sessionId 的页面级 Map：`readGeneralChatView(sessionId)`（归一化副本：打开附件面板、文档 id/题锚点、PDF 页签数组、活动 PDF（必须在页签数组内）、已关闭文档列表）与 `rememberGeneralChatView(sessionId, view)`；不写任何存储键。
- `GeneralChat` 六个界面 state 从 `readGeneralChatView(sessionId)` 初始化；任一变化用 effect 写回 Map；`[sessionId, reloadKey]` 的加载/重置 effect 也读这份记忆（不再写死空值）；文档列表 ready 后发现记忆里的文档已删除则清回聊天。
- `openGeneralChat(sessionId)`（无搜索参数）恢复该会话上次界面；带搜索参数仍按 `{highlightQuery}`→聊天、`{openAttachments:true}`→附件库、`{openDocumentId,openDocumentQuestionId}`→文档/题锚点定向，保留 PDF 页签/已关闭文档列表；返回列表、关闭再开同一会话仍恢复。

## 防回归（已跑证据）

- `test/general-chat.test.mjs` **89 checks**：新增 11 条覆盖默认视图、快照归一化/副本、无效 activePdf、无目标恢复、列表往返恢复、三种搜索定向、未访问会话不串状态、`GeneralChat` 初始化/回写接线；原有用例全过。
- 无头 Edge 夹具 `.dsh-scratch/general-ui/verify.mjs`（mock Host/Session，`window.__setGeneralMounted(false/true)` 模拟 DSH 主槽位卸载再挂载）：**H26 unmount/remount … same question-HTML document tab and frame** PASS；**H26 … chat tab … stays on chat while document tabs remain** PASS。该旧夹具另有 3 条既有失败（旧遥测格式、旧「问题管理（N）」断言/选择器，与本次无关），在失败前 H26 已执行并通过。
- 未覆盖：真实 DSH 桌面重启后的手测（需用户确认点原生侧栏会话→回 PDF阅读后仍停在原文档/PDF/附件面板）；记忆在当前 renderer 页面内存，整页刷新/重启后不保留（设计范围，跨重启需另开存储单元）。
