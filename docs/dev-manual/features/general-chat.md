# 功能卡 · 通用会话、附件库与问题 HTML

- **状态**：2026-12-20 H36 后（v2.1 新增；独立于章节答疑）；相关事故 [CB-18](../cases/CB-18-chat-streaming-and-general-state.md) / [CB-16](../cases/CB-16-library-import-backup-gaps.md) / [CB-24](../cases/CB-24-general-chat-view-lost-on-sidebar-switch.md)
- **先看入口**：[功能实现路径](../feature-paths.md)

## 1. 用户可见能力 / 正确效果

- **入口**：书架顶部“通用会话”磁贴/整屏列表；会话是**真正的原生 DSH `chat` 会话**：创建、历史、标题、运行状态、模型列表与 DSH 侧栏共享。插件只登记工作区归属、首条消息时间、回收站标记；列表只列**从通用会话入口创建并登记**的会话，不自动搬入 DSH 侧栏已有普通聊天。
- 管理：按当前工作区列、日分组、置顶置前；改名、置顶、归档/恢复、删除/恢复（插件回收站）、清空回收站；**清空回收站只移除插件登记/标签，不删 DSH 原生会话日志**。切换会话/重挂载不能误清工作区选择。
- 搜索：仅当前工作区、未归档未删除；覆盖标题、正文、附件名、问题 HTML 内容；正文命中定位到消息，附件命中展开附件库。
- 输入/渲染：复用章节聊天消息渲染/状态条/上下文轮询/官方语音；长答按完整段落拆多个气泡，仅真实有思考才显示折叠；运行中可停止，离开列表不打断后台任务；模型/推理强度随当前会话；联网工具状态只读，无单会话联网开关；纯内部注入不显示在用户气泡。
- **附件库**：每个通用会话独立附件目录（默认 `~/.dsh/pdfdesk/general/attachments/<sessionId>/`，设置可换根但不搬旧文件）；添加/拖入/粘贴、草稿预览、发送成功才入库、移除、复制真实路径；≤50MB；纯文本随消息内联（过长截断），库内文本/PDF 可显式「引用文本」（扫描件无文字层不冒充可读），PDF 可主栏内嵌阅读。删除文档页签只关视图不删文档；清空回收站不删原生历史——别把这三件事混。
- **只读书库/附件工具**：`general_library_read`、`general_attachment_read` 供模型查当前书库目录元数据/当前会话附件（正文、笔记、日记要显式引用或由只读工具取，标明来源）；书库背景可按聊天关闭；工具只读，不改 PDF/笔记/批注/附件。是否可调用由 DSH Agent include/授权控制（`cordis.patch.yml` 的 `preset-chat` 是官方预设完整副本，升级 DSH 后必须重同步，否则工具可能消失/污染其他 Agent）。
- **问题 HTML**：在普通聊天点「整理此条/整段」或切到「问题 HTML」模式；先列候选题，人确认/改题后生成；同一会话可有多份主题文档；`documents.json` 存模式、题面与已渲染解答，文档自动进本会话附件列表。文档页签可关闭不删文档；星图首页+单题页（目录/打印/导出 PDF）；可单题重答/改题/补充要求/移除，文档内反馈只回写对应题；导出 PDF 靠本机 Edge/Chrome（或 `PDFDESK_CHROMIUM_PATH`），失败提示可读；删除/隐藏/清空动作分清。
- **停留界面记忆（H26）**：每个通用会话在当前页面内存里记住最后一次停留的界面——问题 HTML 文档（含题锚点）、附件 PDF 页签与活动 PDF、附件库是否打开、已关闭的文档页签；点击原生 DSH 左侧会话导致 `WorkbenchRoot`/`GeneralChat` 卸载，再点「PDF阅读」回来仍停在同一界面。`openGeneralChat` 的搜索目标（正文/附件/HTML）优先于记忆；返回列表/关闭页面不清记忆；不落 localStorage；整页刷新/重启回到默认聊天页。
- **安静滚动条（H36）**：通用会话问题页是两栏各自滚动——左侧 `bank-toc` sticky 100vh + overflow-y auto、右正文 body 根滚动。默认都透明且轨透明，10px 宽里 3px 边距 ⇒ 4px 圆角 fillet；只有该栏正在滚动（`html.gd-page-scrolling` / `.bank-toc.gd-toc-scrolling`，520ms 撤）或 mouse over 目录时才显形；根颜色取 `--gd-scroll-thumb` 明暗。只挂在通用页 `GENERAL_DOCUMENT_CSS/SCRIPT` / `html:has(body.gd-body)`，不改共享 `BANK_CSS`（章节习题页不受影响）。

## 2. 主要实现路径

| 关注点 | 文件/位置 |
| --- | --- |
| 页面/列表/搜索 | `src/client/features/general/**`（`general`/`documents`/`questions`/`attachments` 等文件，实际以目录为准）；`src/client/app/panes/general.js`；`app/workbench.js` 在通用会话打开时切到 `GeneralPane` |
| 原生会话/回收站/置顶 | DSH 官方 chat/workspace 服务；插件登记 `general/sessions.json`、`general/documents.json`；`routes/general.js`/`general-store.js`（查实际源码） |
| 附件/工具 | `general/attachments` 路由与 store；`general-attachment-tool.js` / `general-library-tool.js`；Agent include 注册在 `index.js` 与 `cordis.patch.yml` 的 preset 副本；只读、按 Agent 授权 |
| 问题 HTML / 导出 | `general-document-html.js`（自包含问题页）、`general-pdf.js`（本机 Chromium 无头打印成带文本层 PDF；仅 Windows 已安装 Edge/Chrome）；文档视图 iframe 的 CSP `frame-ancestors 'self'`（不能 `'none'`，否则同源 iframe 白屏） |
| 备份 | 整机迁移包包含通用会话注册表/问题/答案/当前生效附件根的整目录（恢复落默认根）；`general-backup.test.mjs`；单书库导出不包含；设置可改附件根但不搬旧文件 |

## 3. 历史坑与防回归

- **工具被 DSH 默认关掉**（T-20261218-01）：`pdf_page/pdf_text/pdf_find/chapter_index` 等阅读工具在 DSH 新工具注册/可见性机制下对章节 Agent 隐藏 → 在 Agent include/授权结构里明确授权，不能只注册工具名；升级 DSH 后 `preset-chat` 要重新同步（`agent-tool-visibility.test.mjs`）。
- **工作区选择被误清**（T-20261218-03）：重挂载时 `workspaces` 异步初值 `[]`，旧 effect 把“暂缺”当成“已删除”并 `removeItem` 不可逆 → `findGeneralWorkspace` 只查不写；列表暂缺时保留记忆，回填后恢复；只有显式清除才清（`general-chat.test.mjs`）。
- **通用会话内部界面在原生侧栏切换后归零**（CB-24 / H26）：`generalNavigation` 只记 list/chat 与 sessionId；文档/PDF/附件面板是 `GeneralChat` 局部 state，主槽位切换卸载后丢。`general/state.js` 的 `generalChatViews` Map + `readGeneralChatView`/`rememberGeneralChatView` 按 sessionId 记六字段，`GeneralChat` 初始化/同步/重置 effect 全部读它；搜索定向仍覆盖，所以别把 `props.general.openDocumentId` 再做唯一来源；整页刷新不在记忆范围。
- **通用问题 HTML 白屏 / lossless JSON 错**（T-20261218-08）：`chapterSummary` 固定带值为 `undefined` 的 `from/to`，DSH lossless JSON 校验拒绝 → 可选字段只在有值时展开；文档 HTML 响应头 `frame-ancestors 'none'` 阻止同源 iframe → 改 `'self'`；页签 `×` 只藏不删（`general-library-tool`, `general-routes`）。
- **通用文档/附件漏迁移包**（T-20261218?）：在 v2.1.0 后期才补；改数据面必须同时改 `backup.js` 白名单/恢复路径/测试（[CB-16](../cases/CB-16-library-import-backup-gaps.md)）；只备份 `sessions.json` 不够。
- **两根粗滚动条（H36）**：`general-document-html.js` 的目录 + 根文档都没写 scrollbar 样式 → Windows 原厂粗条带上下箭头。用阅读舞台同款的 thin/透明轨/滚动时才显细滑块；无新 DOM/存储键，不能去改 `exercise-bank-assets.js` 的共享 BANK_CSS，否则习题页一起变。
- **原生会话 vs 旧章节模式**：不要尝试用章节 `chatSlot` 或旧 `general/extract/guide` 迁就通用会话；它有自己的 `GeneralPane`/路由/存储；旧 `general` 标题只解析为章节 `qa`。
- **长文/错误态**：流式悬挂与章节聊天共用 `chatTurnRowPlan`（CB-18）；附件上限/纯文本截断/扫描件提示要诚实，不把无文本层伪装可读。

## 4. 测试与验证

`general-chat`（89）、`general-store`, `general-routes`, `general-attachments`, `general-document-html`, `general-document-attachments`, `general-pdf`, `general-questions`, `general-model-capabilities`, `general-library-tool`, `general-attachment-tool`, `general-backup`, `agent-tool-visibility`, `chat-*` 等。H26 的卸载/重挂场景用 `.dsh-scratch/general-ui/verify.mjs` 的无头 Edge `window.__setGeneralMounted` H26 两条验证；该旧夹具还有 3 条既有失败未随 UI 更新。真实语音、真实 DSH 工作区列表/置顶、真实本机 Chromium 问题 PDF 导出、DSH 升级后的 preset 兼容仍需用户手测/实际环境；当前无头/Node 只能验 handler/渲染形状。
