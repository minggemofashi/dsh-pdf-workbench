# 通用会话 · 产品确认稿、分批实现计划与技术交接

> 记录时间：2026-12-17。
> 产品口径来自用户逐批确认；这是随后开工的实现依据，不再重复询问已定项。
> **历史状态（G5 切片 4D 后；最新身份、剩余项与用户授权以 §22–§26 为准）：语音已实现并确认；G1、G2 已实现，G3 切片 A–P 已实现但仍缺联网开关/AI 自主读附件库/模型黄牌/PDF 内嵌/HTML 搜索；G4 仅完成切片 A+B（元数据概览/附带开关，无只读工具/正文/笔记读取）；G5 完成切片 1 数据层、切片 2 Host 路由/中性模板/星图、切片 3 模式选择卡/候选勾选编辑确认/失败分支/文档写回与产物按钮、切片 4A 文档页签/主栏内嵌 iframe/重命名/移除题目与文档、切片 4B 单题重新回答/修改问题/补充要求原地写回、切片 4C HTML 内「发送消息」反馈引用条→对应题原地写回、切片 4D 普通模式手动整理（此条/整段）与多文档主题分流（新建第二份/并入现有/取消）。**仍无普通追问识别修改某题、HTML 搜索、星图随重答/改题自动更新，真实模型与重启手测未做**；全仓 **195/195** 文件通过；headless Chrome mock 夹具 **95/95**；`client.js` 3,047,794 bytes / 2,976.4 KB，SHA-256 `27158DC826CC0E6137FB5A138DAC08166AFC1362E00C6A33571B574346485673`；细节以 §19 与 next.md 为准。待用户重启验收。** §23 已落码 G3-PDF-EMBED；§24 已落码 G3-MODEL-CAPABILITY-WARNING 并记录 G3-WEB-TOGGLE 阻塞；§25 已落码 G6-UI-GENERAL-SHELF-ALIGN（磁贴热力图封面+拖拽、列表对齐/面包屑、浅色超淡蓝软蓝/深色夜校绿、底部遥测、加号右移、说明去句号、深色黄绿气泡）；§26 是下一会话直接开工用的交接快照。当前最终身份见 §25/§26：全仓 199/199、headless Chrome 125/125，哈希 `20032C66…90A67B`。

## 0. 第一条：不要破坏刚验收的语音

- `T-20261217-09` 已实现：所有插件聊天输入框通过 `useVoiceDictation` 使用官方听写；TTS/自动发送均未做。
- 实测踩坑后的定论：DSH 的 Remote namespace 是独立 Cordis 服务，**正确取法是 `clientContext.get('remote.speech')`**；`ctx.remote` 根对象上并不存在 `.speech`。不要改回 `remote.speech` 属性读法。
- 根 `remote` 仅用于 `remote.$stream`；`$stream` 的 open 是 `signal => speech.follow(signal)`。另有 `speech.catalog()` 立即拉取与 2 秒轮询兜底。
- 语音未就绪按用户选择隐藏；原生麦克风可能未就绪仍可见，不要拿它是否可见当就绪证据。
- 最新客户端包含：语音麦克风已由用户截图确认出现；拖拽区改 2px 细线、FLUX 拖动不再二次预留 140px。最新 `client.js` 为 2,756,038 bytes，SHA-256 `75F32705255B5654A0EA3C73176E3304AABED8A65F912D6EF057A15D853A4089`。
- 语音隔离回退：原件在 `.dsh-scratch/voice-rollback/before/`，语音补丁为 `.dsh-scratch/voice-rollback/voice-only.patch`。在 workspace 根目录 `git -C math-desk apply -R ..\.dsh-scratch\voice-rollback\voice-only.patch` 可单独撤语音。之后实现通用会话若改同一批文件，回退补丁可能冲突，优先用 git/备份，不要盲套。
- 工作树包含此前大量未提交改动（笔记、FLUX、自动收起等）；**不要重置/清理用户既有改动，不要发布或升版**。用户未要求提交，默认只改工作树。

## 1. 定位

- 「通用会话」是**原生 DSH「聊天」模式的真实会话**（创建时 `agentPreset: 'chat'`）。
- 与 DSH 原生历史共享：同一会话同时出现在 DSH 原生侧栏与插件「通用会话」；两边可打开、继续、重命名。
- 接受给该会话加插件的**书库只读访问能力**；保持原生聊天人格、自由输出与模型设置，不切到标准/编程/PDF 阅读器模式。
- 原生聊天 preset 默认只有通用人格、`web_search`/`web_fetch`、compaction；没有写文件/执行代码工具。因此问题 HTML 由插件自己产出/写回，普通聊天不被强制成刷题格式。
- 用户明确要求插件 `engines.dsh` 门槛不低于当前安装版本（本轮运行时 0.3.0-rc.3；先核实 package.json 后改）。
- 用户确认已有现成基础：原生 session rename、消息正文关键词搜索、归档/置顶、图片/文件 attachment 等都可以复用；不要另造模型后端或分支省 token。

## 2. 入口与页面

- 入口：**书架顶部磁贴，与「隐藏书籍」同级、同样式**，无须打开某本书；`features/shelf/shelf.js` 的 `topItems` 是目前的热区/隐藏书架磁贴渲染处，`app/use-workbench.js` 组装 `Shelf` 的 props。
- 点击后进入**通用会话储存页**，不是浮窗。页面顶部先选工作区；进入页面先选，之后可随时切换；列表**只显示当前工作区**的会话。每条会话记住自己的 workspaceId / path；记住上次选的工作区到本机，失效/没有则让用户选。
- 点某条会话：像打开普通 PDF 一样在**主栏**打开聊天页面。关闭/切走时，后台生成继续；回来还能看到。目前没有做浮窗。
- 会话页顶部有「新会话」「搜索」「回收站」「置顶/归档等入口」（按批次落地）；主栏聊天页可返回通用会话页。
- 主栏是 PDF 阅读插件自己的页面，不是 `uiWorkspace.openSession` 跳去原生 Conversation；原生侧栏只是另一视图。

## 3. 会话历史与管理

- **按天归类**：按最后活动日期归组，跨天继续后归最新活动日期；本机时区午夜切日。
- 日期标题**全部直接写具体日期**，不用“今天/昨天/本周”。（如 `2026年12月17日`、跨年带年；细节样式可统一。）
- **新会话**：点击立即进入空白聊天页（不是弹窗），发出第一条消息后进入列表；首条消息后自动起名（原生标题能力），可手动重命名且不被自动覆盖。
- 管理动作全部要有：**重命名、搜索、置顶、归档、删除**。
  - 置顶：固定在日期分组上方（置顶区）；可取消。若原生也有 pin 能力，保持同一会话状态，但必须先核实客户端是否有公开方法。
  - 归档：隐藏但可恢复；与原生归档状态同步（当前可用 `workspaces.archiveSession/unarchiveSession`）。归档会话可否从本插件搜索/恢复：界面至少提供恢复入口。
  - 删除：进**插件回收站**，不立即物理删除；同时把原生侧栏也隐藏（归档）。恢复时两边一起回来。回收站一直保留，直到用户手动恢复或彻底清空；清空要确认。彻底删除的宿主能力未证实，先查 API，不要谎称已删日志。
- **搜索**：关键词匹配，不要求语义/向量。范围：会话标题、用户与 AI 聊天正文、生成的 HTML 内容、附件文件名；结果给命中片段并可跳到原消息（HTML 命中能定位到文档相应位置更好）。**不搜附件内部正文**（第一版明确不做）。`sessions.search(query, signal)` 返回 `{items:[{sessionId,snippet}],hasMore}`，只覆盖可见消息正文；标题本地元数据匹配，HTML/附件名由插件自己的数据补。搜索列表只含当前工作区且未归档的通用会话。取消旧请求用 AbortController。
- 主阅读区还有一个**本会话问题 HTML 文档页签/列表**集中管理（见 §6）。

## 4. 普通聊天的表现

- 默认不绑定任何书/章节/页码；只是这个会话熟悉书库。后续提问不必先选参考书。
- 书库只读权限（已同意直接读并在回答标来源，不用逐本询问）：
  1. 书库目录与基本信息：哪些书、书名、作者、格式、阅读状态等；
  2. 目录、章节、页码；
  3. 正文、OCR、图表按需翻到具体页；
  4. 用户自己的笔记、批注、阅读记录、产物。
- 不得修改书库：书架、已有笔记/产物/章节会话等一律只读。问题 HTML 存到通用会话自己的空间。
- 模型选择、推理强度、联网状态可操作，有停止/重试；可复用现有 `aiCatalog/sessionModel` 和 DSH session 控制。普通聊天不能定位成数学教师或套插件答疑卡/习题卡。
- 回复走**插件简洁气泡**，保留原生自由文本/Markdown/公式/代码/链接/来源的能力。
- **分段气泡**：主要作用在 AI 的长回答。由 AI 按完整语义分段，**一个聊天框只放一段，但不截断连贯的话**；标题跟所属意思，列表、代码、公式、表格整块保留。用户自己的消息不拆。需要设计提示/结构化标记与渲染协议，保证标记不泄漏进正文，流式时也稳定。
- 每个 AI 气泡内有「思考过程」小按钮：等待时可用，完成后仍保留，默认折叠（原生 reasoning 事件或等价安全来源；不要伪造或把内部私密分析硬展开）。
- 联网过程：只给最终回答和来源，不展示搜索词/工具调用详细进度（工具图标/状态可保持原生最小状态；最终引用来源要能点）。等待时仍可看思考按钮。

## 5. 附件库（第二批附近的大工程）

- **所有插件聊天输入框**支持：`＋` 添加文件、拖拽进输入框、直接粘贴截图；附件条目显示缩略图/文件名/大小，可预览/打开、可移除草稿。
- 归属：
  - 通用会话：**每个会话一个附件库**（独立）。
  - 现有 PDF 章节聊天/PDF 页：保持原来的**按书＋章共享库**，行为与通用会话分开，不要混库。现有答疑/习题拖入的新文件进当前章节原有附件库（即 `attachments` 路由按 book+code 存的库）。
- 普通发送附件与直接上传到库都支持；**发送后的附件自动入会话库**。用户可先上传到库备用、不立即发给 AI。从草稿删除未发送不污染库。
- AI 必须**知道当前会话附件库位置**，可按需列出/读取库中文件（包括本轮没发但已在库里的）；不用让它猜文件系统路径。库目录/工具可由 Host 提供，或注入只读工具。不要每轮把全部文件塞上下文。
- 类型“随意，看模型能力，不做限制，给用户提醒”：添加时若当前模型可能读不了，标黄牌提醒但允许发送；文件仍保存入库。
- 搜索只搜附件文件名，不搜内部内容。
- PDF 阅读页补「附件」按钮：打开**当前章节附件库**面板；选中 PDF 格式附件可在主栏/分栏由现有阅读器打开阅读；其它可预览/下载（不必都支持阅读器）。
- 通用会话的附件面板中若有 PDF，点击也走同一阅读器。
- 打开/预览会话附件时注意已有 PDF 只读 / 下载路由的安全校验，路径不得穿越；库应按会话 id 稳定落盘，删除/回收站策略按第 3 节。

## 6. 问题 HTML 全流程（第三批）

用词纠偏：叫 **「问题 HTML」**，不叫习题集；但复用现有习题 HTML 的版式/结构（“问题”+“解答”），让它适合任意学科。

### 6.1 首条选择与模式记忆

- 新会话首次发送时，在用户消息下方显示轻量选择卡，**不调用模型、不是助手气泡**。文案：
  > 这次想把问题和回答整理成一份问题 HTML 吗？
- 两个选择：「做成问题 HTML」/「就这样聊」。
- 先选再继续：选普通聊天则**原话原样立即发给 AI**，不加 HTML/按题要求；选 HTML 才走 6.2。
- 记住选择：首条选 HTML → 本会话以后每条用户消息直接进候选确认流（不重复问要不要）；首条选普通 → 以后都普通聊。输入框旁常驻模式切换，可 `普通 ⇄ 问题 HTML` 来回切；也可在普通模式下随时点按钮整理。
- 手动整理按钮可作用于「此条」或「整段」；候选来源规则：上次整理后新内容，已收录的问题不再列，被移除的题以后仍可成候选（见 6.3）。
- HTML 会话中途切回普通聊天应正常，下条按当前模式；持久到再次切换。

### 6.2 候选确认

- 选问题 HTML 后，**AI 先在自己的一个聊天气泡里列出它准备整理的问题**（不是先回答）。用户先确认问题准不准，再生成。
- 一个气泡内列候选：每条有勾选框，**可直接编辑措辞**；底部按钮「生成问题 HTML」「取消」。AI 可判断“你好”等非问题：没有可拆内容时走失败提示，或候选里不列。
- 用户确认后**直接生成/更新 HTML**，完整回答写在文档里，不在聊天重复整篇答案；同时聊天里出现产物按钮。
- 确认后的候选气泡自动**收起成一行摘要**（可展开回看勾选/编辑后的最终问题），不再可重复提交。
- 候选范围从「上次整理后」到现在、排除已收入；被从文档移除的题可以再次成为候选。
- 若从普通聊天框后续追问并修改某题：自动更新该题（见 6.4），聊天保留追问和简短处理；要能和「新问题候选」区分。

### 6.3 拆不出 / 失败

- 提示文案保留温和口吻、规范大小写，并在用户指定的尾巴追加：
  > 不好意思呀，我没明白你的问题是什么，如果写成 HTML 的话效果会很差呢。再补充一下吧
- 给两个选择：**转普通聊天** / **改一下问题**。转普通聊天自动把原话按普通聊天继续发出去，不用重打；改问题留在可编辑输入。

### 6.4 文档模板、命名与累积

- 基于现有习题 HTML 的真实渲染器改中性版：保留页面质感、标题/小节/折叠/打印、独立 `.html`、可下载、可在浏览器打开。
- **保留星图**：AI 从本份文档提炼关键词及联系，链接到按顺序的“问题 1、问题 2…”；纯 HTML 内自洽的导航，不依赖题库/书库（用户明确“星图很帅、只关联 html 自己，可以保留”）。
- 去掉/隐藏数学/习题专属内容：难度星级、“对照 定理…· p.N”、题库/错题/章节外部关联、绑定习题生成流程的按钮/标签。不要把旧习题的生成链、卡片动作串入。
- 每份文档不强制固定栏目（不能假设都是数学题，例如“如何安装 PS”）；问题+完整解答为结构，可含步骤、代码、公式、图、表，按内容需要。
- 文档名按本份内容自动起，可独立手动重命名；会话列表仍旧显示会话名。原标题/题号勿与手改名打架。
- 同一份文档**原地更新，不保留旧版本**；原聊天记录保留。
- 同一会话**可以有多份文档**：AI 判断新问题与当前文档不是同一主题时，询问「新建第二份 / 并入现有 / 取消」。同主题直接并入当前。多文档在主阅读区的独立文档页签/列表集中管理，可逐份打开、重命名、移除；聊天气泡的产物按钮打开对应文档。
- 一份文档的每题操作：**重新回答**（可先填“不满意之处”，也可留空直接重答）、**修改问题**后重答、**补充要求后重答**、**移除本题**。移除只从 HTML 移除，聊天与源问答保留，以后可重新候选。
- 从 HTML 文档里的「发送消息」入口反馈：反馈作为同一会话的用户消息进聊天，带引用小条（文档名＋“问题 N”），正文其后；聊天显示 AI 的简短处理/状态，**完整新答案写回 HTML，不重复全文在聊天**。只改当前打开的那份文档里的那一题。普通聊天框直接追问并识别为修改某题时同样自动更新，聊天留追问与简短处理，不显示全文。
- 实现时需定义问题/答案的稳定 id、文档与 session 绑定、流式更新与持久化；不得因重开/重启丢文档。

## 7. 建议分批（用户明确要求分批，不要一次全端）

1. **批次 G1 · 地基与只读聊天**
   - 新 `features/general` 状态/持久层；Host 注册表与路由（library-free）；`engines.dsh` 门槛。
   - 书架磁贴；工作区选择、按天会话页、新会话/首条起名、主栏聊天打开；原生 `agentPreset:'chat'` 创建/发送/流式/停止；会话列表与共享历史；重命名。
   - 验证通过、写 `next.md`/`todo.md`，让用户重启验收。
2. **G2 · 管理工作区历史**
   - 置顶、归档、删除→插件回收站/恢复/清空；正文+标题+HTML名+附件名搜索，片段与跳转；回收站原生隐藏同步。
3. **G3 · 语音/附件基础与分段**
   - 通用输入复用现有 `useVoiceDictation`；语义分段气泡、思考按钮、模型/推理/联网/停止重试；普通附件输入 UI、每会话库、现有章节库、PDF 附件面板、上传/删除、AI 知道库位置。
4. **G4 · 书库只读能力**
   - 注册/注入给通用聊天会话的只读工具：目录/元数据、TOC、按需正文/OCR/图、笔记/批注/历史/产物；来源标注、权限边界、不更改书库。核实 DSH 动态工具注入/预设方案；如果必须插件自定 preset，需保持原生聊天模式行为与升级 `engines`，不要偷换标准模式。
5. **G5 · 问题 HTML**
   - 模式切换/首条选择卡/候选确认气泡（勾选、编辑、折叠摘要）/失败分支/模式记忆；HTML 中性模板（保星图）；单题重答/改题/移除/重试；多文档与主题分流；文档反馈→聊天引用条→AI更新；文档列表页签；自动标题/重命名。
6. **G6 · 收口**
   - 全流程真机/浏览器夹具验证，更新 README/CHANGELOG草稿、交接、最终回归；非必要不升版/不发布。

> 上面的批次是建议执行顺序。每批都是独立可回退提交面（工作树不能误提交他人旧改动）；完成一批先构建、测试、写 `docs/changes/next.md` 与 `docs/todo.md`，再进下一批。若用户要先验收，就停下汇报。

## 8. 开工时先核对的技术锚点

- 仓库规则：`math-desk/AGENTS.md`；programmer 角色 `docs/roles/programmer.md`；改完必须跑 `node --check client.js/index.js/src/host/...`、构建 `node scripts/build-client.mjs --out client.js`、快照/路由/相关测试；客户端更改必须重启 DSH。
- 客户端是 esbuild 打包：入口 `src/client/entry.js` 构建成 `client.js`，不要手改 `client.js`；新增文件自动从入口依赖树进包。
- `app/workbench.js` 只组装 `useWorkbench()` + ShelfPane/DialogsPane/ReaderPane；通用聊天可另加自洽的 pane/hook，在 `WorkbenchPage` 的 `.md-root` 内切换，避免大改旧聊天/阅读器。入口回调要能从 Shelf 的 `topItems`/`Shelf` props 接上。
- `useWorkbench()` 返回 `paneProps.workspaces`（来自 bootstrap，数组 `{id,title,path}`）；`features/sessions/host.js` 可懒取 `clientContext.get('workspaces')`，其 `list.getSnapshot()` 含 `archivedSessionIds`、`items`，另有 `archiveSession/unarchiveSession`。
- 原生会话 API（运行时 `dsh-api-session-controller`）：
  - `sessionService()` 来自 `features/sessions/state.js`；`create({workspaceId,cwd,sessionId?,agentPreset:'chat'})` 返回 session id（`ctx.sessions.create`；若无则 `remote.session.create` 的 `{ok,value.sessionId}`）。
  - `list = useSessionList()`：`{ids,byId}`；summary 有 `id/title/displayTitle/cwd/updatedAt/running/blank/origin/projectionValues`。
  - 打开：`sessions.retain(id,{source:'controllerOperation',...})` → `await reference.ready` → `binding.session`(SessionFace)、`binding.eventSource`。订阅 `binding.eventSource.getSnapshot()/subscribe`，用现有纯函数 `chatMessages(window)` 取 role/text/streaming（可复用 `src/client/features/chat/pane.js` 导出，或抽共享渲染）；`session.subscribe(getSnapshot)` 看 `running/openError`；发送 `binding.session.prompt([{type:'text',text}],'queue',signal,requestId)`；停止 `binding.session.cancel()`；重命名 `binding.session.rename(title)` 或 `remote.session.rename`。记得引用 `release()` 及订阅清理、防切换会话竞态。
  - `sessions.search(query,signal)` 返回 RemoteResult `{items:[{sessionId,snippet}],hasMore}`。
  - 原生工作区归档/取消归档：`workspacesService().archiveSession(id)` / `unarchiveSession(id)`；pin 的客户端方法命名需再查，不假定存在。
- 原生聊天 preset（`dsh-web-app/presets/chat.patch.yml`）：persona 通用 DeepSeek + `web_search/web_fetch` + compaction；没有文件写入/终端/编辑工具。对话模型选择可复用 `loadAiCatalog`/prefs 的 `sessionModel`（现有 chapter chat 使用 `pdfdesk:ai:session`）。
- 样式：FLUX 聊天样式在 `features/chat/flux-style.js`，仅作用 `.md-chat-pane.md-flux`；通用会话页/气泡建议自有前缀与 token，不污染既有 PDF/笔记。/聊天输入可直接复用 `useVoiceDictation`（`features/chat/voice-input.js`）。既有 FLUX 输入已去掉原生 resize 角标；消息日志 resize 仅悬停 2px 线、可拖回底部。
- Host：`src/host/routes.js` 注册域路由；`createRouteContext(config, options)` 暴露 `config.dataDir`（`~/.dsh/pdfdesk`）与 `mutationBody`；library-free 白名单在 `src/host/contracts.js`。新增通用路由要加入白名单/前缀。插件数据落盘在 config.dataDir 下，原子写参考 `src/host/stores/pending.js`。实现新注册表/附件/文档时同步更新 `test/arch/snapshot.json`（以 `node scripts/arch-snapshot.mjs --write` 生成，逐项审阅）。
- **G1、G2 与 G3 切片 A–J 已落地（2026-12-17 晚，待用户重启验收）**：G1 新增 `src/client/features/general/{model,state,registry,pane,style}.js` 与 `src/host/{stores,routes}/general.js`，接入书架固定磁贴、工作区选择与记忆、按具体日期分组的会话页、原生 `agentPreset:'chat'` 创建/主栏聊天/流式/停止/加载较早历史/重命名、`/pdfdesk/general/sessions` library-free 路由、`GeneralStore`（`~/.dsh/pdfdesk/general/sessions.json`）、`engines.dsh >=0.3.0-rc.3`、通用输入复用官方听写。G2 新增 `features/general/actions.js`、`usePinnedIds`、列表内联重命名/行菜单/置顶/归档/插件回收站（恢复、确认清空）、标题+聊天正文搜索/高亮/正文命中定位；`GeneralStore` schema v1→v2 加 `trashedAt`，新增 `/pdfdesk/general/trash/clear`。G3 切片 A 新增 `src/host/stores/general-attachments.js`、`/pdfdesk/general/attachments*` 路由、客户端 `features/general/attachments.js` 与 `GeneralAttachmentsPanel`（顶部「附件」→每会话独立库：多文件任意类型上传/列表/外链预览/移除，50MB/安全 basename/会话隔离）；切片 B 在通用输入框加 `＋`、拖入、粘贴文件成草稿 chip（可移除、超限拒绝），发送时逐个上传到当前会话库并在 prompt 接受后清草稿/刷新面板，上传/prompt 失败 best-effort 回滚并保留草稿；切片 C 加附件文件名 Host 搜索（`general/attachments/search`，仅名字不读内容）与搜索来源「附件名」/点击命中打开会话并展开附件库；切片 D 草稿附件用 object URL 新标签预览/打开并在移除/发送接受/卸载时 revoke；切片 E 在 `model.js` 新增 `splitAssistantSegments` 并在 `GeneralChat` 对最终 AI 回答按完整 Markdown 顶层块分多气泡（标题跟正文、松列表合并、code/$$/表格不拆，用户和流式不拆，命中只高亮对应段）；切片 F 新增 `generalReasoningByKey`，只从原生 reasoning/thinking 事件取真实思考文本，在助手气泡下加默认折叠的「思考过程」按钮（无 reasoning 不显示、不合成），流式 reasoning-delta 也累积显示；切片 G 把附件面板/输入区关于“模型可读”的过度暗示改为诚实现状，草稿附件上方显示 `.md-gen-draft-warning` 提示当前 AI 还不能读取附件内容（发送只保存入库），并更新中英 hint；切片 H 让 `GET /general/attachments` 返回真实库目录、附件面板显示库位置并可复制，路径只作 UI 可见，不是 AI 已可读；切片 I 给附件面板/草稿的图片类加 28px 缩略图（object-fit cover，无新上传/识别）；切片 J 附件面板打开时按 Esc 收起（不清草稿/不上传/不取消回答）。最终证据见 `docs/changes/next.md` 的 `T-20261217-10A`、`T-20261217-10B` 与 G3 切片 A–J；全仓 192/192，G1/G2 夹具 `.dsh-scratch/general-ui/` 45/45（G3 源改后未重跑需授权的 Chrome）。**G3 其余未开始**（AI 知库位置与读附件工具、模型兼容黄牌、PDF 附件内嵌阅读、模型推理强度/联网控制、HTML 内容搜索）；**G4–G5 未开始**。语音修改的 `pane.js/flux-style.js/locale.js/entry.js/test...` 仍在工作树，不要覆盖/回退它们。

## 9. 2026-12-17 晚 · G1–G3 实际进度与后续交接（round 12）

- **已完成并落码**：G1（书架固定磁贴、工作区选择/记忆、具体日期分组、原生 `agentPreset:'chat'` 创建/主栏聊天/流式/停止/loadOlder/重命名、`/pdfdesk/general/sessions`、`GeneralStore` v1、engines >=0.3.0-rc.3、通用输入复用官方听写）；G2（`GeneralStore` v2 + `trashedAt`、`/pdfdesk/general/trash/clear`、置顶/取消置顶、原生归档/恢复、删除到插件回收站/恢复/确认清空、列表内联重命名、标题+聊天正文搜索/片段高亮/正文命中跳转、旧请求 Abort）；G3 切片 A–O（每会话独立附件库 + 面板上传/列表/预览/移除；输入框 `＋`/拖入/粘贴草稿 chip、50MB 限、发送先上传后 prompt、失败回滚；附件文件名搜索并打开面板；草稿 object URL 预览与 revoke；最终 AI 回答按完整 Markdown 块分多气泡；原生 reasoning 折叠「思考过程」按钮；附件读取能力诚实提醒；面板库路径显示复制；图片缩略图；附件面板 Esc 关闭；切片 K 用公开 `modelDirectories.directoryFor(sessionId)` 的原生 `ModelDirectory.store/load/select` 做 per-Session 模型下拉与 adapter-owned reasoning effort 下拉；切片 L 新增 Host web readiness probe + `GET /pdfdesk/general/web-status` 与只读联网状态胶囊，随 provider 重探测，明示非单会话开关；切片 M 在发送时把本次纯文本草稿内容内联为隐藏附件上下文 ahead of prompt，单文件64K/总128K 上限/转义 marker，用户气泡仍 strip；切片 N 附件库文本文件可显式「引用文本」为输入区 chip，随下条消息隐藏上下文一起提供并受同样字符上限，取消/发送成功清理，不删库文件；切片 O PDF 附件也可「引用文本」，Host 用既有 `pdf_text.py` 只提取文字层、扫描件 422 明确拒绝、不 OCR）。所有细节/验证/风险逐条在 `docs/changes/next.md` 的 T-20261217-10A / T-20261217-10B（G3 切片 A–O）；`docs/todo.md` T-10B 状态为「进行中（G2 待验收；G3 切片 A–O 已实现；其余未开工）」。
- **当前最终构建**：`client.js` 2,907,212 bytes / 2,839.1 KB，SHA-256 `9709339771A21978E5F323A5EC0C60E9DA13339EA800DCB4705BFF5886BF075F`；全仓 `node test/*.test.mjs` → 192/192 文件通过；最新架构快照 `routes=134/source=modules/prefix=3/zh=en=1664/localStorage=53/endpoints=113`。未提交、未升版、未发布；工作树混有 G1 前大量用户未提交改动，**不要 reset/clean**。
- **仍未完成（整体目标未达成）**：① G3 剩余：真正的联网开关（模型与推理强度已在切片 K 用公开 `modelDirectories` 完成；切片 L 已做只读 readiness 探测/显示；DSH 的 `web_search`/`web_fetch` enablement 是 Host 插件配置，工具对 Agent 的可见性还取决于当前 provider 的 `web.searchReady(provider)`，未发现 per-session toggle，故仍没有开关，不能伪称已有），AI 自主按需读取附件库/知道库路径（切片 M 仅随本次消息内联纯文本草稿；切片 N 用户对库文本点「引用文本」显式加入；切片 O PDF 文字层也需用户显式引用，扫描件拒绝不 OCR；没有工具/库路径注入、不能自主读库历史/图片/图表，UI 文案已说明边界）；模型兼容性黄牌，PDF 附件接插件内嵌阅读/分栏阅读（目前只在新标签页打开/下载）。② G4 书库只读能力（目录/元数据/TOC/按需正文 OCR 图/笔记批注记录产物、只读权限与来源标注、不修改书库）尚未开始；需核实 DSH 动态工具注入/预设方案，不能偷换标准模式或破坏原生聊天人格。③ G5 问题 HTML 全流程（普通⇄问题 HTML 首条选择与模式记忆、AI 候选问题气泡勾选编辑/收起摘要、失败文案与转普通/改问题、中性习题模板保星图、单题重答/改题/移除、多文档新建/并入/取消、HTML 内反馈引用条回聊天并只写回当前题、文档页签/自动命名/重命名）尚未开始。④ G6 收口：真实 DSH 重启手测、浏览器夹具重跑、README/CHANGELOG/最终回归未做。
- **验证进展（2026-12-17 晚）**：用户已明确「可以了，需要弹窗的部分现在都弹一下」，本轮获授权用 `danger-full-access` 重跑当前 G3 源码的 headless Chrome 夹具。扩了 scratch mock 附件端点与 `DataTransfer` 文件注入后，`.dsh-scratch/general-ui/verify.mjs` → **56 checks, 0 failures**（原 G1/G2 45 全过 + G3 11：思考折叠展开、附件面板路径/提示/复制按钮、面板上传/移除、Esc、草稿预览+缩略图+警告、发送先入库/清草稿、拒绝保留草稿+回滚、两段两气泡一思考按钮）；新增 6 张 `g3-*.png` 截图，已看过 `g3-draft-attachments-1600.png`。真实 DSH 一直未重启，全部 G1–G3 真机仍待用户重启手测；夹具使用 mock Host/Session，不是真实模型/真实磁盘附件库；未点击剪贴板复制、未做真实深色 G3 附件面板/新标签预览/系统文件选择器。此前各切片“未做浏览器 E2E”是历史记录，以 `docs/changes/next.md` 最新「G3 浏览器夹具补验」为准。
- **建议下一会话开工顺序**：先读 `docs/changes/next.md` 最后一条 G3 切片 J 和本文件 §7/§9，再决定从 G3 剩余模型/联网控制或 G4 只读工具入手（两者都需要先查公开 API/预设，不要猜）；所有新增路由/契约 key 更新 `test/arch/snapshot.json` 并跑 `node test/*.test.mjs`；客户端改 `src/client` 后用 `node scripts/build-client.mjs --out client.js`；文档-only 无需重跑测试。

## 10. 当前最新交接快照（在 G3 切片 P + G4 切片 A–B 之后）

> §9 是更早的 round-12 历史快照（当时 G3 只到 A–J、夹具 56 条）；不要把 §9 的“未做/哈希/夹具数”当现状。以本节、文件顶部状态、`docs/changes/next.md` 最新切片为准。整体目标仍 `active`，未完成、未升版、未提交、未发布。

### 10.1 已完成到哪
- **G1、G2 已完成**（细节见 §1–§8 与 next.md T-20261217-10A/10B）。
- **G3 切片 A–P 已落码**：每会话附件库/面板；输入框＋/拖/粘贴草稿、先上传后 prompt 失败回滚；附件文件名搜索并展开库面板；草稿预览 object URL；最终 AI 回答按 Markdown 块分多气泡；原生 reasoning 折叠按钮；附件读取能力诚实提醒；库路径显示/复制；图片缩略图；附件面板 Esc；公开 `modelDirectories` per-session 模型/推理强度下拉；只读联网 readiness 胶囊（Host `ctx.web.searchReady/fetchReady`）；纯文本草稿隐藏上下文（单文件64K/总128K字符、marker 转义、二进制仅元数据）；附件库文本显式「引用文本」；PDF 附件显式「引用文本」走 `pdf_text.py` 文字层（扫描件422不OCR）；引用读取态 + 模型目录失败重试。
- **G4 只做切片 A–B**：只读 `GET /pdfdesk/general/library-overview` 将当前活动书库的书名/作者/章节等元数据作为隐藏上下文随消息注入（最多80本/每本80章/12000字符；声明没有正文工具/不要声称读过正文）；模型行「书库目录: 附带/不附带」内存 toggle 可跳过该附带节省 token（重开恢复默认）。**没有**真正的只读工具、正文/OCR/图片/笔记/批注/阅读记录/产物读取。

### 10.2 最终验证身份（截至本轮）
- `client.js`：**2,935,029 bytes / 2,866.2 KB，SHA-256 `016DCE5E607A23C2B1E9E0C1332F3139D4C1F76C4D992D1C04DB2FE79C72F110`**。
- 全仓 `node test/*.test.mjs`：**192/192 文件通过**；`general-chat.test.mjs` 55 checks；`general-routes.test.mjs` 20；`general-attachments.test.mjs` 31；`theme-scope` 17；`check-routes` ok；check-keys/check-deps ok。
- arch snapshot：`routes=137/source=modules/prefix=3/zh=en=1686/localStorage=53/endpoints=116`。
- scratch headless Chrome `.dsh-scratch/general-ui/verify.mjs`：**65 checks, 0 failures**（用户已允许弹窗，`danger-full-access`；mock Host/Session + mock 模型目录/联网/附件/PDF提取路由；不能当真实 DSH/模型）。截图多数仍为 G3 早先命名，最新多轮小改未逐张重截。
- 真实 PyMuPDF 小样本 smoke：`toolOutput('tools/pdf_text.py',[.../.dsh-scratch/adj/p1.pdf])` 成功，pages=1 chars=523；真实 DSH 重启手测/真实模型长对话都未做。

### 10.3 仍未完成（下一步优先级）
1. **G5 问题 HTML 全流程**：尚未开始任何代码。需要先读 handoff §6 原文，确定问题 HTML 存储/模板/编辑/反馈与聊天闭环的最小垂直切片，再落盘；别把附件 HTML 或提示词冒充已实现。
2. **G4 真正只读书库工具**：需查清 DSH 的 chat preset/tool-restriction/动态工具注入公开方式（不要改预设或越权）。要支持目录/章节/正文/OCR 图/笔记/批注/阅读记录/产物、来源标注、只读。当前只有隐藏目录元数据，AI 不能按需取任何书库正文或笔记。
3. **G3 剩余**：真正 per-session 联网开关（目前仅只读状态，未发现公开 toggle）；AI 自主按需读附件库/注入库路径工具（目前仅草稿纯文本自动内联、用户显式引用文本/PDF 文字层）；模型兼容性黄牌（目前统一警告大部分附件不可按需读）；PDF 附件接插件内嵌/分栏阅读（目前仅新标签打开/下载）；HTML 内容搜索（问题 HTML 未落盘，无数据源）。
4. **G6 收口**：真实 DSH 重启手测、真实 provider 模型/推理/联网/长文本/大 PDF、深色/1280/1600/1920 最新 G3/G4 UI 截图、README/CHANGELOG/最终回归、版本发布由 ci 处理（用户未说发布）。

### 10.4 继续开发注意
- 工作树混有大量 G1 之前未提交旧改动与全部本次切片，**不要 reset/clean/覆盖无关文件**。`client.js` 只能由 `node scripts/build-client.mjs --out client.js` 重建；每次改 client 后 `node --check client.js`、`node test/client-build.test.mjs`；改 locale/host route 后 `node scripts/arch-snapshot.mjs` 看 diff 再 `--write` 并写 next.md。
- Scratch 有构造 `append-*.cjs` 等文档追加脚本，不要提交 `.dsh-scratch/`。新增文档从 `docs/changes/next.md` 末尾现有记录之后追加新切片，不改历史事实（可补“补验”条）。
- 用户曾强调上下文满要防压缩；本文件顶部+§10 与 next.md 是权威进度。若继续实现而上下文不足，先写交接再换会话，不要凭对话残余猜状态。

## 11. G5 问题 HTML 最小落地计划（下一会话可直接开工，尚未写任何 G5 代码）

> 目的：避免下一会话再次从通用小修开始。若要真正完成整体目标，下一执行单元应从下面 G5-1/G5-2 或 G4 工具 API 调研开始；不要继续做没有验收闭环的小按钮。

1. **先读需求**：§6.1–6.4 是完整验收口径（首条选择卡、模式记忆、候选确认气泡、失败分支、中性模板保星图、多文档、单题重答/改题/移除、HTML 内反馈引用条回聊天、自动标题/重命名、持久化）。要复用现有习题 HTML 版式/渲染，但去掉数学习题专属标签/生成链。
2. **G5-1（纯模型 + 存储，不碰 UI）**：新增 `src/host/stores/general-documents.js`（`~/.dsh/pdfdesk/general/documents.json` 或按 session 分目录，schema 自定但要版本化、原子写、登记 `stores/registry.js`）；每条文档字段建议 `{id, sessionId, title, questions:[{id, prompt, answerHtml, order, createdAt, updatedAt}], createdAt, updatedAt}`；每会话 `mode: ordinary|question-html` 可放独立小 store 或在 document store；提供 list/upsert/rename/removeQuestion/addDocument/updateQuestion 等窄接口。先写纯 Node 测试：持久化/重开、多文档、稳定 id、原地更新不保留旧版本、移除题不删聊天。
3. **G5-2（Host 路由 + 中性模板渲染）**：新增 `/pdfdesk/general/documents*` library-free 路由（list/create/save/rename/remove question/delete document 等，按 sessionId 校验归属）；渲染器复用现有习题 HTML 的真实渲染器，输出无数学专用外部关联的中性「问题+解答」文档，保留标题/小节/折叠/打印/独立 html/星图（自洽链接到问题 1..N，不依赖题库/书库）；模板/渲染先做纯函数 snapshot 测试（含代码/公式/表格、星图）。
4. **G5-3（候选流程）**：客户端 `features/general/questions.js` + `pane.js` 接入：新会话首条未选模式时在用户消息下渲染选择卡（不是助手气泡、不调用模型）「做成问题 HTML」/「就这样聊」；普通选择原话立即发、HTML 选择进入候选；原生 session 里通过 prompt/hidden block 让 AI 先返回候选问题列表（建议用明确 JSON/fenced 协议，解析容错、不得泄漏进用户气泡）；候选气泡每项 checkbox+可编辑措辞，底部「生成问题 HTML」「取消」；确认后调用 Host 文档保存（完整解答写 HTML，聊天只留产物按钮/摘要）；候选确认后气泡自动收起为一行摘要可展开、不可重复提交；无候选走温和失败文案「不好意思呀…再补充一下吧」并给「转普通聊天」/「改一下问题」。至少先完成单文档（主题分流/多文档放 G5-4）。
5. **G5-4（文档操作/反馈/多文档）**：主阅读区文档页签/列表、打开/重命名/移除；每题「重新回答」「修改问题后重答」「补充要求后重答」「移除本题」；HTML 内「发送消息」入口把反馈作为同会话用户消息带引用条（文档名+问题 N）进聊天，AI 简短处理/状态，完整答案写回当前文档对应题（只改当前打开的文档/题）；普通聊天框追问能识别为修改某题也走写回；同主题并入当前文档，不同主题询问「新建第二份/并入现有/取消」；自动起名可手动改且不与会话名冲突。
6. **G5-5（收口）**：全流程 browser fixture（先 mock Host/模型，后真实 DSH 手测）；写 next.md/todo；更新 README/CHANGELOG 草稿；真实重启后用户验收。若时间不足，至少交付 G5-1/2 并明确 UI 流程未做，别把半成品当完整。
7. **G4 工具前置调研**：读 dsh-doc 的 tool-design/plugin sources，查 `ctx.tools.register` / `systemPrompt.tools` / `tools.restrict` 和 chat preset 的可见性；若无法安全地只给通用 chat 会话注入只读工具，先与用户确认方案或写明阻塞，不要给所有聊天全局暴露书库读取。可用工具名建议 `general_library_list/search/read/notes` 等，限定只读、路径不外泄/不穿越、来源标注，先只做 list/read chapter 两个最小工具也可。

## 12. 第 11 轮状态补充（无产品代码改动）

- 本轮只补写了 §11 的 G5 最小计划与上述交接；产品代码、`client.js`、测试、快照仍为 §10 的最终身份：`client.js` 2,935,029 bytes / 2,866.2 KB，SHA-256 `016DCE5E607A23C2B1E9E0C1332F3139D4C1F76C4D992D1C04DB2FE79C72F110`；全仓 192/192，浏览器夹具 65/65（mock）。
- 仍未提交、未升版、未发布；整体目标仍 active 未完成。

## 13. G5 切片 1 已落码（数据层）

- 用户随后说「继续」后，已开始 §11 的 G5-1：新增 src/host/stores/general-documents.js 的 GeneralDocumentsStore，dataDir/general/documents.json schema v1（per-session mode、多文档、稳定题目 id、原地更新/移除/重命名、Session 隔离、原子写/损坏读空），config/registry/index 已接线但**尚无 Host 路由/渲染/UI**。	est/general-documents.test.mjs 16 checks；全仓 193/193；client 哈希不变 016DCE5…F110。细节在 next.md「G5 切片 1」。§11 的 G5-2 路由/中性模板、G5-3 候选流是下一步；不要把本轮当 G5 用户功能完成。

## 14. G5 切片 2 已落码（Host 路由 + 中性模板/星图；仍无客户端 G5 用户流程）

- **权威状态**：G5 切片 1/2 已完成，全仓 **194/194**；快照 `routes=139/source=modules/prefix=3/zh=en=1686/localStorage=53/endpoints=116`；`general-document-html` 12 checks、`general-documents` 19、`general-routes` 42、`stores` 139。`client.js` 未改仍为 2,935,029 bytes / 2,866.2 KB / SHA-256 `016DCE5E607A23C2B1E9E0C1332F3139D4C1F76C4D992D1C04DB2FE79C72F110`。未提交/未升版/未发布。
- **Host API**：`GET /pdfdesk/general/documents?session=[&document=]`（摘要列表/单个完整文档+htmlUrl）；`POST /pdfdesk/general/documents` 同源 4MB，body `{action:'set-mode'|'create'|'rename'|'add-question'|'update-question'|'remove-question'|'remove-document'|'set-map', sessionId, ...}`；`GET /pdfdesk/general/documents/html?session=&document=` 独立完整 HTML（CSP/no-store）。`create` 接 `{title,questions:[{prompt,answerMarkdown}]}`（或单 prompt/answerMarkdown）；`update-question` 接 `{documentId,questionId,prompt?,answerMarkdown?}`；`add-question` 接 `{documentId,prompt,answerMarkdown?}`；`set-map` 接 `{documentId,map:{keywords:[{label,questions:[questionId]}],relations:[{from:0,to:1,label?}]}}`。路由只接 `answerMarkdown`，由真实 Host 渲染器转安全 HTML 写入 store.answerHtml；不接受直传 answerHtml。错误码：400 invalid-session/invalid-action/invalid-document，404 document-not-found/question-not-found，503 unavailable。
- **渲染器**：`src/host/general-document-html.js` 的 `renderGeneralAnswerHtml(markdown)` 和 `renderGeneralDocumentHtml(document,{inlineFonts?})`；复用 `renderMarkdownFragment`/`documentHtml`/`katexStylesheet`，中性 `.gd-*` 模板，标题/问题/可折叠解答/代码公式表格/打印展开/关键词-问题链接星图与关系线；无 AI map 时按题号退化；不输出数学习题词/题库/书库关联。Store v1 兼容新增可选 `map`（sanitized 到本文档问题 id 与 kw id），`setDocumentMap` 校验，`removeQuestion` 清该题链接；registry 描述更新。
- **验证补记**：修改的 host 文件 `node --check` 0；`scripts/check-routes.mjs` ok；`arch-snapshot --write` 审查后仅新增两条 routes；全仓 194/194；真实 renderer 样例 `.dsh-scratch/general-ui/g5-html-sample.html` + headless Chrome `.dsh-scratch/general-ui/shots/g5-html-sample-1280.png` 已人工查看，星图/代码/表格/折叠解答版式正常（独立 HTML 视觉检查，不是 DSH UI 实机）。完整 next.md「G5 切片 2」。
- **未做 / 下一步**：G5-3 客户端模式选择卡/候选确认气泡/失败分支/确认写回；G5-4 文档页签与单题重答/改题/移除/反馈引用条与写回/多文档主题分流/HTML 搜索；G5-5 E2E/真机。这些都没有 UI，不要再把 G5 称为可用。G4 仍缺只读工具，G3 其余同 §10.3。

## 15. G5 切片 3 已落码（客户端模式选择 / 候选确认 / 问题 HTML 写回）

- **权威状态**：G5 切片 3 已完成并构建；全仓 **195/195**；快照 `routes=139/source=modules/prefix=3/zh=en=1719/localStorage=53/endpoints=117`；`general-questions` 15、`general-documents` 20、`general-routes` 42、`stores` 139、`theme-scope` 17、`client-build` 16、`client-modules` 9；`client.js` **2,990,834 bytes / 2,920.7 KB，SHA-256 `098B801BFE52D37225A7541D04A1A7A1ED5AEF2BB50480914B12858DD31968DF`**。未提交、未升版、未发布。
- **用户可用（mock 已验证）**：输入区上方常驻「回答模式：普通聊天 / 问题 HTML」，选择写入 Host 并跨重开记住。未选择的新会话首发送先显示原话气泡+轻量选择卡（不调模型）；选普通才原话直接发，选 HTML 才发候选请求。HTML 模式后续消息直接先要候选。AI 候选题气泡逐条 checkbox+可编辑措辞，确认/取消；确认后收起摘要可展开、最终只显示已生成/已更新的问题 HTML 产物按钮并自动写回 Host。空候选显示指定温和失败文案，提供转普通聊天（原话按普通重发）/改一下问题（回填草稿聚焦）。确认后文档重放幂等。Store v1 加 `modeChosen`，旧记录推断；路由响应与 registry 已同步。
- **入口**：新 `src/client/features/general/questions.js`（隐藏指令生成、`questionProtocolOf`、失败文案常量）；新 `features/general/documents.js`（`loadGeneralQuestionState`/`setGeneralQuestionMode`/`saveGeneralQuestionDocument`/`mapForQuestions`）；`features/general/pane.js` 新 `GeneralQuestionCandidates`/`GeneralQuestionFailure`/`GeneralQuestionArtifact` 与 questionState/pendingFirst/candidateStates/documentStates、模式切换/确认/转换/修订逻辑；`features/general/style.js` token-only `.md-gen-question-*`/`md-gen-mode-*`/`md-gen-qc*`/`md-gen-qf*`/`md-gen-qart*`；`shared/locale.js` 中英各+33 `generalQuestion*` 键；`host/stores/general-documents.js` `modeChosen`（默认false、setMode持久true、旧记录推断）；`host/routes/general.js` 响应 `modeChosen`；`host/stores/registry.js` 说明；`test/general-questions.test.mjs` 新增；`general-documents/general-routes` 补断言；`test/arch/snapshot.json`。
- **验证证据**：见 `next.md`「G5 切片 3」。headless Chrome `.dsh-scratch/general-ui/verify.mjs` **77 checks, 0 failures**；mock `/pdfdesk/general/documents` 全链路 + 编程注入候选/文档协议回复。截图 `.dsh-scratch/general-ui/shots/g5-first-choice-1600.png`、`g5-candidates-edited-1600.png`、`g5-document-saved-1600.png`、`g5-no-question-1600.png`、`g5-mode-switched-1600.png`；前 3 张已人工查看。**mock 不是真实模型/真实 DSH**；本轮未重启用户 DSH。
- **仍未做**：普通模式下「整理此条/整段」手动入口；文档页签/列表、手动重命名/移除、单题重答/改题/补充要求/移除；HTML 内「发送消息」反馈引用条→聊天→完整写回；普通追问识别修改某题；同主题并入与多文档主题分流新建第二份/并入现有/取消；HTML 内容搜索；invalid document 自动重试按钮；取消/未确认状态跨组件卸载持久（确认后的折叠可从后续文档消息恢复）；真实模型协议遵循、长文本/真实 DSH 重启手测；G4 只读工具/G3 剩余同 §10.3。下一步 G5-4。

## 16. G5 切片 4A 已落码（文档页签/主栏内嵌/重命名/移除题目与文档）

- **权威状态**：切片 4A 已完成并构建；全仓 **195/195**；快照 `routes=139/source=modules/prefix=3/zh=en=1735/localStorage=53/endpoints=117`；`general-questions` 16、`general-documents` 20、`general-routes` 42、`stores` 139、`theme-scope` 17、`client-build` 16、`client-modules` 9；`client.js` **3,009,793 bytes / 2,939.3 KB / SHA-256 `7C3A61ECA33AA21F0C06DDCA39A7B60195DBFDDAF307C742E82E4BA66E8CA969`**。未提交/未升版/未发布。
- **用户可用（mock 已验证）**：有文档时会话头部下方有「聊天」+每份文档标题页签；聊天气泡产物卡「打开问题 HTML」普通左键在主栏内嵌 iframe 打开对应文档，修饰键仍新标签；文档页签可切回聊天且原消息/摘要不丢。文档视图可内联重命名（保存/取消/Escape），可展开「问题管理（N）」逐题「移除本题→确认移除」，可「移除文档→确认移除」；确认文案明确只删 HTML、聊天和原始问答保留。操作后页签/title/iframe 版本键随 `updatedAt` 更新，busy/错误显示。多文档各有页签可独立打开，但新增仍并入首选/第一份（主题分流未做）。**未做单题重答/改题/补充要求/重试、反馈引用条、手动整理、HTML 搜索**。
- **入口**：`documents.js` `renameGeneralQuestionDocument`/`removeGeneralQuestionFromDocument`/`removeGeneralQuestionDocument`；`pane.js` `GeneralDocumentView`、GeneralChat `openDocumentId/docAction/docActionError`、`renameOpenQuestionDocument`/`removeOpenQuestion`/`removeOpenQuestionDocument`、产物卡 `onOpen`、`md-gen-doctabs` 与视角切换；`style.js` 文档页签/视图/frame token-only 样式；`locale.js` 中英各+16 `generalDocument*` 键；scratch fixture mock 增 remove-question/remove-document 与5条浏览器检查。
- **验证**：`next.md`「G5 切片 4A」；headless Chrome `.dsh-scratch/general-ui/verify.mjs` **82 checks, 0 failures**；截图 `.dsh-scratch/general-ui/shots/g5-document-view-1600.png` 已人工查看（1600浅色，页签/改名/管理题/内嵌 fixture HTML，无裁切）。mock 的 iframe HTML 是简化版，真实独立页面版式见 `g5-html-sample-1280.png`；未在真实 DSH/深色/1280/1920/真实模型测。
- **下一步**：G5-4B：单题重新回答/修改问题后重答/补充要求后重答（确认消息+完整写回当前题，留稳定 question id）；HTML 内「发送消息」反馈引用条→聊天→写回；普通追问能识别修改某题；多文档主题分流（新建第二份/并入现有/取消）、普通模式手动整理此条/整段、HTML 内容搜索；最终 G5-5 夹具/真机/文档收口。G4 只读工具/G3 剩余仍未动。

## 17. G5 切片 4B 已落码（单题重新回答 / 修改问题 / 补充要求 → 原地写回）

- **权威状态**：全仓 **195/195**；快照 `routes=139/source=modules/prefix=3/zh=en=1747/localStorage=53/endpoints=117`；`general-questions` 20、`general-documents` 20、`general-routes` 42、stores 139、theme 17、client-build 16、client-modules 9；`client.js` **3,024,616 bytes / 2,953.7 KB / SHA-256 `21781E00BA54D71FD4A505B92579C8F0323035580FEFE773081D5812E670FCB7`**。未提交/未升版/未发布。
- **用户可用（mock 重新回答 E2E 通过）**：文档「问题管理」每题有「重新回答 / 修改问题 / 补充要求 / 移除本题」；点前三者出现题下输入框（重答可空的不满意之处，修改问题预填原题，补充要求必填），提交后用第三围栏 `pdfdesk-question-update` 隐藏更新指令+可见动作消息请求原生模型并切回聊天；回答完成后只把同一 documentId/questionId 原地更新为新 prompt+完整 answerMarkdown，刷新文档页签/iframe/产物「问题 HTML 已更新」，不保留旧版本。无效/失败仅错误卡、原题不动；不修改其它题、聊天历史。
- **入口**：`questions.js` `generalQuestionUpdateInstruction`/`parseQuestionUpdate`/`questionProtocolOf` 新 target update；`documents.js` `updateGeneralQuestionInDocument`；`pane.js` GeneralDocumentView 三动作表单/answerAction/answerText、GeneralChat `updateOpenQuestion`、`saveQuestionUpdateResponse`、streaming/artifact/error 渲染；locale 中英各+12（`generalQuestionUpdating` + `generalDocumentQuestion*` 11 动作/占位/提交/模板/错误）；`style.js` 表单按钮 token-only CSS；scratch fixture mock update-question + 1 条新浏览器检查。
- **验证**：`next.md`「G5 切片 4B」；全仓195/195；headless Chrome `.dsh-scratch/general-ui/verify.mjs` **83 checks, 0 failures**；截图 `.dsh-scratch/general-ui/shots/g5-reanswered-1600.png`（未人工查看）。**只端到端点通重新回答**；修改问题/补充要求由纯函数+静态接线覆盖，无逐项浏览器点击。真实模型/真实 DSH 未测。
- **仍未做**：HTML 页面内「发送消息」反馈引用条（当前动作在文档管理面板，不是 HTML 内入口）；普通聊天框追问识别修改某题并只写回；普通模式手动整理此条/整段；多文档主题分流（新建第二份/并入现有/取消）；星图关键词随重答/改题更新；HTML 内容搜索；invalid update 重试；G4 真正只读工具；G3 其余。下一步优先 HTML 反馈引用条与普通模式手动整理/多文档，然后 G4/G3 调研和真机。

## 18. G5 切片 4C 已落码（HTML 内反馈引用条 → 只更新对应题）

- 全仓 **195/195**；快照不变 `routes=139/zh=en=1747/endpoints=117`；`general-questions` **22**、`general-document-html` **13**；headless Chrome mock 夹具 **84 checks, 0 failures**；`client.js` **3,029,607 bytes / 2,958.6 KB / SHA-256 `7F40FC63C900CD3599EDC53A63DBB75A87B2885CF6CE2C7E350477B92C55F8F0`**。未提交/未升版/未发布。
- `src/host/general-document-html.js` 每题新增「发送消息」折叠表单（textarea + button），固定脚本校验空文本/独立打开并 `postMessage({type:'pdfdesk:general-question-feedback',documentId,documentTitle,questionId,questionNumber,text}, origin)`；CSS 用 note tokens，打印隐藏。`questions.js` 新增 `generalQuestionFeedbackVisibleText`/`parseGeneralQuestionFeedback`（`〔问题 HTML 反馈〕文档 · 问题 N\n正文`）。`pane.js` 新增全局 `message` listener（同源/type/当前文档/题目归属/busy 校验）→ `sendQuestionFeedbackFromHtml` 发隐藏更新指令（reanswer+note=反馈）和可见引用文本→切回聊天；用户气泡渲染引用小条+正文（`.md-gen-feedback-quote/.md-gen-feedback-text`），更新沿用 4B `saveQuestionUpdateResponse`。未新增路由/store/locale/依赖。
- 测试：`general-document-html` 检查每题表单/同源 postMessage/独立守卫；`general-questions` 检查引用文本往返和监听/气泡接线；fixture 新增直接 postMessage 测引用条→prompt→对应题 mock 写回（fixture iframe HTML 是简化 mock，不用真实渲染器；生成 HTML 的表单/脚本由单测覆盖）。截图 `shots/g5-feedback-sent-1600.png` 未人工逐张查看。
- **未做**：普通聊天框追问识别修改某题（目前只从文档管理按钮/HTML 内反馈）；普通模式手动整理此条/整段；多文档主题分流（新建第二份/并入现有/取消）；星图关键词随更新；HTML 搜索；真实 iframe/CSP/DSH/模型手测；G4 只读工具/G3 其余。下一步 G5-4D 手动整理/多文档 or G4 tooling。

## 19. G5 切片 4D 已落码（普通模式手动整理 / 多文档主题分流）

- **权威状态**：G5 切片 4D 已完成、构建并通过测试；全仓 **195/195 文件通过**；快照 `routes=139/source=modules/prefix=3/zh=en=1758/localStorage=53/endpoints=117`（locale 中英各 +11 后已 `--write` 复核）；`general-questions` **39**、`general-documents` 20、`general-routes` 42、`general-document-html` 13、`client-build` 16、`theme-scope` 17；`client.js` **3,047,794 bytes / 2,976.4 KB / SHA-256 `27158DC826CC0E6137FB5A138DAC08166AFC1362E00C6A33571B574346485673`**。headless Chrome mock 夹具 **95 checks, 0 failures**（旧 84 + 新 11）。未提交/未升版/未发布。
- **用户可用（mock 已验证）**：普通聊天每条普通 AI 回答末段有「整理此条」，输入区模式栏有「整理整段」；点击不切换普通模式、不消费草稿，只发隐藏候选题指令并等待确认。确认后仍走候选题卡片（可勾选/改措辞）→生成/更新问题 HTML，聊天只留动作消息/折叠摘要/产物按钮。整段只收集最近一次文档响应之后新增的普通问答，组织指令、候选题/产物协议与反馈引用行不算候选来源；已收录到任何文档的问题仍由提示去重，被移除题不在已收录清单里、可重新被模型列为候选。多份文档时，AI 给出的 `targetDocumentId` 为 `new` 且有现有文档，候选题卡片出现「新建第二份 / 并入现有 / 取消」；现有文档 ≥2 时有下拉可选并入目标；AI 给已有文档 id 或未改主题时直接「生成问题 HTML」并入该文档，不弹分流问题。确认生成后由文档协议回传的同一目标决定新建或只向该文档追加题目，其它文档不受影响；旧响应无 `targetDocumentId` 仍走原优先/第一份兼容；多文档下缺目标或未知 id 会报错，不静默误并入。
- **入口**：`questions.js` 新增 `QUESTION_ORGANIZE_MARK='〔整理问题 HTML〕'`、`generalQuestionManualTranscript(messages)`（最近 `pdfdesk-question-document` 响应为边界；只保留之后的用户/助手普通文本，过滤组织动作/反馈/协议；纯函数，重开同结果）；`generalQuestionCandidateInstruction` 接受 `scope:'single'|'all'`、`selected:{question,answer}`（单条只带选中问答）或 `transcript`（整段最多 30000 字符）并列出每份文档 `documentId` 与目标判断规则；`generalQuestionDocumentInstruction`、`parseCandidates`、`parseDocument` 支持/校验可选 `targetDocumentId`（`new` 或合法 `documentId`），要求生成回答原样回传；`documents.js saveGeneralQuestionDocument` 按目标处理：`new` 建新文档且重复响应复用、已有 id 仅向该文档补缺失题、无目标且有多个文档/未知目标抛错不误写；`pane.js` 新增 `sendManualOrganize('single'|'all')`、普通回答末段 `.md-gen-manual-single-btn`、普通模式 `.md-gen-manual-all-btn`、`GeneralQuestionCandidates` 的 `.md-gen-qc-topic`/`.md-gen-qc-new`/`.md-gen-qc-merge`/`.md-gen-qc-topic-cancel`/`.md-gen-qc-topic-select`（按目标文档判断是否要问）、`confirmQuestionCandidates(messageKey,prompts,targetDocumentId)`、`saveQuestionDocumentResponse` 带协议目标；手动整理失败仅展示温和失败文案，不给会误发动作文本的转普通/回填按钮。`style.js` 只有 token-only `.md-gen-manual-*`/`.md-gen-qc-topic*`；locale 中英各 +11：`generalQuestionManualSingle*` 3、`generalQuestionManualAll*` 3、`generalQuestionTopic*` 5。
- **验证**：`next.md`「G5 切片 4D」；`node test/general-questions.test.mjs` → 39 checks，覆盖协议目标/非法 id、候选指令现有文档 id 与 `new` 规则、单条/整段隐藏范围及 `stripAttachmentContext`、整理边界过滤、保存目标分流与幂等/拒绝未知与漏回目标、UI 接线与 locale 两语齐全；全仓 195/195；client-build 16；theme-scope 17；general-documents 20；general-routes 42；general-document-html 13；`check-routes`/`check-keys`/`check-deps`/arch snapshot ok。headless Chrome `.dsh-scratch/general-ui/verify.mjs` **95/95**（经 `danger-full-access`；fixture 重建；mock Host/Session/模型均由脚本注入）：普通模式按钮暴露、整理此条隐藏范围与不切模式、首份文档 target new、SQL 新内容再可整理、异主题三按钮且无普通提交、取消零调用零写入、整理整段只含 SQL 新增普通文本且同主题直接并入既有文档、同主题只追加该文档且原 id 保留、单文档新主题提示、新建第二份独立成文且旧文不变、两文档下拉改选并入咖啡文档只追加该文。截图 `shots/g5-4d-manual-single-saved-1600.png`、`g5-4d-topic-choice-1600.png`、`g5-4d-multi-doc-1600.png`、`g5-4d-merge-select-1600.png` 已人工查看（1600 浅色；按钮/候选/下拉/多文档页签无裁切）。
- **未做 / 风险**：仍是 mock + 编程注入协议，**真实 provider 是否稳定回传 `targetDocumentId`、是否准确判断主题、长对话是否遵守范围均未真机手测**；多文档下模型漏回/编造目标会得到保存错误（不误并入），需要用户重试或修协议。整理整段无独立持久化游标：边界只按当前已加载聊天中最后一个文档响应，且 30000 字符会截断较早内容；已收录去重仍靠模型遵循指令，不是数据库强制唯一。未做普通聊天框追问识别修改某题、星图关键词随新增/重答自动更新、HTML 内容搜索、真实 iframe/CSP/DSH 重启、深色/1280/1920 新卡片。G4 工具/G3 其余仍未动。下一步建议先让用户重启手测 4D，再按需做 G4 工具 API 或 G5 剩余（普通追问识别改题、星图随更新、HTML 搜索、G5-5 收口）。

## 20. G4 切片 C–D + G5 切片 4E 已落码（只读书库工具 / 普通追问改题 / 星图刷新 / HTML 搜索）

- **权威状态**：新增代码/测试已构建；全仓 **196/196 文件通过**；快照 `routes=140/source=modules/prefix=3/zh=en=1759/localStorage=53/endpoints=118`（已 `--write` 审计）；`general-library-tool` **15**（新文件）、`general-questions` 44、`general-routes` 45、`general-chat` 56、`tools` 13、`client-build` 16、`theme-scope` 17；`client.js` **3,058,192 bytes / 2,986.5 KB / SHA-256 `A1E750E9608C310EC8CA239AF4403F8D611582BBC32FF2294052CB1D10D76548`**。headless Chrome mock 旧夹具回归 **95 checks, 0 failures**。未提交/未升版/未发布。
- **G4 用户可用（单测/接线覆盖，未真机）**：新增模型工具 `general_library_read`（`src/host/general-library-tool.js`，TOOLS/index 注册，`applies` 仅 general registry 且 `trashedAt===null` 的会话）。`action=list/toc/reading/journal` 不需要章节；`text/pages/notes/annotations/bookmarks/artifacts/artifact` 需要 `bookId+code`。`list` 返回书名/作者/格式/章节数/当前阅读位置；`toc` 可接受 bookId 或精确书名；`text` 按 `pages` 返回文字（优先显式 OCR 侧车否则 native 缓存，缺缓存调 `pdf_text.py` 提取；≤8 页/≈12000 字）；`pages` 委托既有 `pageTool.execute({path,pages,detail})` 返回图片块；`notes` 读笔记本卡片（`deletedAt` 过滤，20 default/50 max，块文字 4000 截断）；`annotations` 返回含 annots/masks 的页；`bookmarks`；`artifacts` 列 name/kind/size；`artifact` 读文本/HTML（18000 字截断）；`reading` 读 state.json 的当前阅读位置；`journal` 列/读日记。无写入/删除动作，不写笔记/批注/产物；`text` 首次提取会写 `.pdfdesk/cache` 派生缓存。隐藏书库目录 prompt 已改为告知可调用该工具并标来源、不得声称读过未读内容或改书库。
- **G5 用户可用（单测/接线覆盖）**：① 普通追问改题：`generalQuestionFollowupInstruction` 为普通模式且有文档的消息附加隐藏路由说明（列出最多 60 道题的稳定 documentId/questionId 与题面）；明确改某题时模型只输出既有 `pdfdesk-question-update` 围栏，否则不输出围栏按正常聊天；`deliverDraft` 接入。② 星图刷新：更新协议/指令新增可选 `keywords`（1–4 短词）；`updatedGeneralQuestionMap(document,questionId,keywords)` 只刷新该题链接（去孤词/断关系，保留相关 keyword id 与关系），`saveQuestionUpdateResponse` 在文档原有 map 时调用 `setGeneralQuestionDocumentMap` -> set-map；无 map 的旧文档仍走题号退化星图，不强行只给一题建关键词。③ HTML 搜索：Host `GET /pdfdesk/general/documents/search?workspaceId=&q=`（library-free，扫当前 Workspace 活跃 general 会话文档的题面+渲染答案纯文本，去标签/实体，最多 60 条），客户端 `searchGeneralQuestionDocuments`；`generalSearchHits` 第 5 参数合 `source:'html'`，列表搜索并行请求并显示「问题 HTML 内容」，点击用 `openDocumentId/openDocumentQuestionId` 打开对应文档题目锚点（`#gd-q-<id>`）；locale 中英各 +1 `generalSearchHtmlSource`，`state.js` 导航新增两字段。
- **验证缺口 / 风险**：**本轮未新增浏览器测试断言新功能**，仅旧 95 条 headless 回归；G4 工具在真实 DSH 的 `tools.register when` 可见性、image block 返回、完整 chapters/pageTool 组合未真机手测；`general_library_read` 单测使用真实临时文件+stub 目录/pageTool；真实模型是否在普通聊天稳定输出改题协议/关键词、HTML 搜索点击定位/锚点滚动未真机手测。G3 剩余四项（真 per-session 联网开关、AI 自主按需读附件库、模型按能力黄牌、PDF 附件内嵌阅读）未做；G6 真机/深色/宽窄屏/README/CHANGELOG 发布级收口未完成。下一步：重启 DSH 验证 G4 工具出现在通用聊天、其它聊天不可见；再真机测普通追问改题/星图/HTML 搜索；之后按能力做 G3 剩余与收口。

## 21. G3 切片 Q + G5-4E 浏览器补验（AI 自主按需读附件库）

- **权威状态**：新增 `general_attachment_read` 并接入 TOOLS/index；全仓 **197/197 文件通过**；快照仍 `routes=140/source=modules/prefix=3/zh=en=1759/localStorage=53/endpoints=118`；`general-attachment-tool` **9**、`general-library-tool` 15、`general-questions` 44、`general-routes` 45、`general-chat` 56、`tools` 13；`client.js` **3,058,330 bytes / 2,986.7 KB / SHA-256 `B91D4DF034FFC2DF0B9ABCFFC08575F3479E47A35F7EDBE2C4854D5D188BEC66`**。headless Chrome `.dsh-scratch/general-ui/verify.mjs` **97 checks, 0 failures**（新增 G5-4E 普通追问改题与 HTML 内容搜索打开锚点 2 条）。未提交/未升版/未发布。
- **附件工具**：`src/host/general-attachment-tool.js` 导出 `GENERAL_ATTACHMENT_TOOL_NAME`，`createGeneralAttachmentTool({root,runText,script,saveImage,applies})`。index 将 `appliesToGeneral`（general.get 且未 trashed）同时用于 library/attachment 两个工具；`saveImage` 调宿主 `attachments.saveImages([file])`；`runText` 调 `pdf_text.py`。`action=list` 返回 `{dir,total,items}`（当前会话自己的附件库路径）；`action=read,name=...` 对 text 读 UTF-8（>32000 字截断标记）、pdf 读文字层（按页，最多 32000 字；无文字层 `ok:false` 明示不 OCR）、常见图片返回 image block（`output.render` 首块文字+图像）；其他二进制仅元数据并 `ok:false`；任意跨会话名字/未知 action 不读取。UI 附件提示与草稿黄条中英文改述为「可调用只读工具按需查看本会话附件库；扫描件不自动 OCR」，不再声称 AI 完全不能读。显式引用/草稿内联路径保留。
- **浏览器补验**：scratch `verify.mjs` 更新 mock `/pdfdesk/general/documents/search` 并修订旧附件文案断言。新增 2 条端到端 mock：① G5-4D 后在普通聊天输入改水温要求，发送 prompt 含 `问题 HTML 追问路由` 和稳定 documentId/questionId；mock 注入 `pdfdesk-question-update`，保存后咖啡文档对应 question id 不变、答案更新，用户气泡不显示围栏、聊天不重复全文；② 回列表搜「更新后的水温答案」，命中来源「问题 HTML 内容」，点击打开手冲咖啡文档且 iframe src 带 `#gd-q-<questionId>`。均为脚本注入模型回复/mock 搜索，不是真实 provider/DSH。
- **仍未完成**：真实 DSH 重启与真实模型全流程手测；工具在真实 Host 的 `when` 可见性/attachments.saveImages/PDF 提取与图像块实机表现；按模型能力自动黄牌（DSH 当前模型目录无统一 capability 字段，仅保留含扫描件/二进制边界说明的黄色提醒，未按模型判断）；真 per-session 联网开关（仅只读 readiness）；PDF 附件在插件内嵌阅读；G6 深色/1280/1600/1920 新卡片截图、README/正式 CHANGELOG、最终发布级回归。

## 22. 换会话交接：用户已授权新增执行单元（2026-12-18，最新）

- **用户最新原话**：「我换个会话，允许你加单元，只要能实现效果且不影响其它部分，写交接」。这是对 programmer 的明确授权：为完成剩余效果可以新增/拆分执行单元（不再受此前“超过 2 个文件/跨现有 reader、workbench、split 需要先等确认”的阻塞），**前提是效果真实、其它既有功能不受影响**。授权不等于允许升版、发布、提交或 reset/clean 工作树；这些仍需用户另行明确。原有未提交改动与本轮前所有未提交改动都保留。
- **新会话第一步读**：本文件顶部指针、§20（G4 只读工具 + G5-4E）、§21（G3 附件工具 + 浏览器补验）、`docs/changes/next.md` 最后两条（G4 C–D/G5-4E 与 G3 Q）、`docs/todo.md` 的 T-20261217-10B 状态行、`AGENTS.md`、`docs/roles/programmer.md`。此前目标在连续 3 个 goal round 后因真机/缺少公开 API/PDF 未做而标记 blocked；那只是收口状态，不代表代码失败，用户现在允许新会话新增单元继续。
- **当前权威基线（文档-only 交接未改代码）**：全仓 **197/197 测试文件通过**；headless Chrome mock `.dsh-scratch/general-ui/verify.mjs` **97 checks, 0 failures**；快照 `routes=140/source=modules/prefix=3/zh=en=1759/localStorage=53/endpoints=118`；`client.js` **3,058,330 bytes / 2,986.7 KB**，SHA-256 `B91D4DF034FFC2DF0B9ABCFFC08575F3479E47A35F7EDBE2C4854D5D188BEC66`；未提交/未升版/未发布。构建命令 `node scripts/build-client.mjs --out client.js`；快照 `node scripts/arch-snapshot.mjs --write` 前先审阅 diff；不要手改 `client.js`。
- **已完成（无需重做）**：G5 4D 手动整理/多文档分流；G5 4E 普通追问隐藏路由→更新协议、星图关键词局部刷新、HTML 内容搜索并定位题锚点；G4 `general_library_read` 真只读工具（`general-library-tool.js`，actions list/toc/text/pages/notes/annotations/bookmarks/artifacts/artifact/reading/journal）；G3 Q `general_attachment_read`（`general-attachment-tool.js`，仅本会话 list/read 文本/PDF 文字层/常见图片）；README 未发布小节、CHANGELOG 未发布草稿；隐藏书库目录说明已告知模型调用工具并标来源。
- **剩余待开单元（建议顺序，均按“先最小垂直切片、隔离入口、不改变旧行为”实施）**：
  1. **G3-PDF-EMBED（优先，用户最新授权核心）**：把通用会话附件库里的 PDF 从“新标签打开/下载”提升为插件阅读器内嵌阅读（普通附件面板点击/通用会话页签内或主栏阅读；尽量保留新标签 fallback；不得改变现有章节阅读、分栏、翻译/标记/题库等）。技术难点线索：`src/client/features/reader/reader.js` 依赖 `chapterPdfUrl(bookId,code)` 与章节 reader 状态；`src/client/app/panes/reader.js`/`split.js` 绑定章节上下文；`pane.js` 的 `GeneralAttachmentsPanel` 目前在 `generalAttachmentUrl` 上 `target=_blank`。可新建隔离的通用附件 PDF 读阅入口/页签或最小合成 reader source，不要直接改坏现有章节 reader；`generalAttachmentRead` Host 工具只读与 UI 预览路径要区分权限。先写最小回归/浏览器 fixture 断言再改。
  2. **G3-ATTACHMENT-WARNING / 模型能力黄牌**：当前只更新文案（提示扫描件不 OCR、二进制只元信息），并非按模型自动判断。先重新查运行中 DSH 模型目录/公开类型是否真有 vision/capability 字段；若没有，不得伪造模型能力，只能做保守的可验证提示（按附件 kind：文本/PDF/图片/不支持二进制；允许发送、仍入库）并把手测项写清。若找到公开字段，再做 per-session 当前模型对应黄牌。
  3. **G3-WEB-TOGGLE（有条件才做）**：之前查运行时只有 `ctx.get('web').searchReady/fetchReady` 只读状态，未找到 per-session 公开开关。先重新查 `dsh-doc`/`cordis_inspect` 或新版本 API；有公开方法再做真开关，没有就保留只读状态并记录阻塞，绝不伪造开关。
  4. **G6 本地收尾**：新 UI（4D 分流/4E 搜索命中/附件警告）的深色与 1280/1600/1920 截图人工看；新增单元均需补 next.md/todo 证据与哈希；真实 DSH 重启/真实 provider 协议与工具可见性、附件图片块行为需用户手测后交接，不在本会话安全重启当前 DSH。
- **硬约束与易踩点**：工作树混有大量既有未提交改动（语音、FLUX、笔记、G1–G5、G4/G3 工具等）——禁止 `git reset/clean`，只做本单元最小 diff；新工具必须经 `index.js` 的 `appliesToGeneral` 仅对未回收站 general registry 会话可见，不能影响其它聊天（`TOOLS` 列表与 `tools.test` 冻结）；`client.js` 只能由构建脚本生成；改 Host 路由/契约/locale 后跑 arch snapshot 审查并记录；改 locale 同步中英并跑 check-keys；改 store 跑 stores；改 client build 后跑 `node test/client-build.test.mjs`；Chrome fixture 需 `danger-full-access`（普通沙箱无法起 Chrome DevTools）；测试脚本 `.dsh-scratch/general-ui/verify.mjs` 是 mock 非真实模型/DSH；不得把 mock 当真实模型手测。文档-only 交接无需重跑测试，但新代码必须跑。
- **交接结论**：新会话可直接从 G3-PDF-EMBED 开新执行单元并实施；若做完再按上面顺序补黄牌/联网核查和 G6 本地收尾。若需要用户提供真实模型/工具报错、重启后的现场截图或允许发布/提交，先停下问清楚。

## 23. G3-PDF-EMBED 已落码（2026-12-18 凌晨）

- **权威状态**：G3-PDF-EMBED 已完成、构建并通过测试；全仓 **198/198 文件通过**；快照 `routes=140/source=modules/prefix=3/zh=en=1776/localStorage=53/endpoints=118`（locale 中英各 +17 后已 `--write` 审阅）；新增 `general-pdf.test.mjs` **11 checks**；`client-build` 16、`theme-scope` 17、`client-modules` 9；`client.js` **3,079,246 bytes / 3,007.1 KB，SHA-256 `EED9B2D462B3C32A5C8F318C1AE90A082F8C1D4333966EE2BBE3F82C97E954E2`**。未提交/未升版/未发布。
- **用户可用（headless Chrome + 真实 PDF 样本已验证；真实 DSH 未手测）**：通用会话附件库里的 PDF 普通左键点击 → 在插件主栏打开「PDF：文件名」页签并在 `canvas` 中用随包 pdf.js 绘制真实 PDF；附件面板自动收起。可连续滚动、上一页/下一页、缩小/放大、看当前页/总页数，支持适配主栏宽度的响应式重算，浅/深色外壳跟随 host tokens。点「聊天」/问题 HTML 页签或再次点 PDF 页签可来回切换，聊天与 HTML 内容不丢；切回聊天后 PDF 页签仍在，可重开。Ctrl/⌘/Shift/Alt 点击、右键链接或「在新标签页打开」保留原始文件链接；移除附件会同时关闭对应 PDF 页签。没有改章节 ReaderView/分栏/翻译/标记/题库。
- **入口**：新增 `src/client/features/general/pdf-viewer.js`（`GeneralAttachmentPdfViewer`、`GeneralPdfPage`、`clampGeneralPdfZoom`、`generalPdfFitScale`），复用 `shared/pdfjs.js` 与 `reader/page.js` 的 `paintPageCanvas`；按页占位 + `IntersectionObserver` 懒绘 + `task.cancel()` + loading task `destroy()`；读取沿用 `generalAttachmentUrl(sessionId,name)` 和既有 `/pdfdesk/general/attachments/file`，无新 Host 路由/store/tool/schema/权限路径。`pane.js` 的 `GeneralAttachmentsPanel` 接受 `onOpenPdf/onRemoved`，PDF 行普通点击 `preventDefault` 走内嵌视图、修饰键不拦截；`GeneralChat` 新增 `openPdfTabs/activePdfName/openPdfAttachment`，页签与主栏按「活动 PDF > 问题 HTML > 聊天」互斥渲染；从产物打开/搜索打开问题 HTML 会退出活动 PDF；移除附件去掉 PDF 页签。`style.js` 只有 token-only `.md-gen-pdf*`；`shared/locale.js` 中英各 +17 个 `generalPdf*`/`generalAttachmentOpenPdf` 文案。
- **验证证据**：`node test/general-pdf.test.mjs` 11/11；全仓 198/198；`scripts/arch-snapshot.mjs`/`check-routes.mjs`/`check-keys.mjs`/`check-deps.mjs` 退出码 0。headless Chrome `.dsh-scratch/general-ui/verify.mjs`（`danger-full-access`；真实随包 pdf.js worker + 真实两页 PDF 样本，其余 Host/Session 仍 mock）→ **108 checks, 0 failures**：旧 97 条全过 + 新 11 条（PDF 行内嵌声明与 raw `_blank` 链接、真实 canvas 非空像素绘制、放大后 canvas 变大且不重复、下一页懒绘第二页、1280/1920 浅色适配、1600 深色及 1280/1920 深色适配、切回聊天保留页签并可重开、移除附件关闭内嵌页签）。截图 `shots/g3-pdf-embed-{1280,1600,1920,dark-1280,dark-1600,dark-1920}.png` 六张均已人工查看：页面白纸 + 深色外壳/工具条正常、无重叠裁切。`host-test.mjs` 两轮仍于既有 `.dsh-scratch/artifact-fixture/.../讲义.pdf` rename 处 EPERM（退出码 1，非本单元路径），如实记录，不当作通过。
- **仍未完成 / 下一步**：① **G3-ATTACHMENT-WARNING**：重新核查运行中 DSH 的公开模型目录/类型是否真有 vision/capability 字段；若有做 per-session 当前模型的黄牌，没有就只能保留按附件类型的保守提示（文本/PDF 文字层/图片/二进制边界）并记录阻塞，不能伪称按模型判断。② **G3-WEB-TOGGLE**：仅当 `dsh-doc`/`cordis_inspect` 或新版 API 查到公开 per-session 开关才做，现有只读 readiness 不伪称开关。③ **G6 本地收尾**：真实 DSH 重启与真实模型/工具可见性/`attachments.saveImages`/真实 PDF 手测仍需用户；README/CHANGELOG 已有未发布草稿但需补本单元验证身份；未提交/未升版/未发布。PDF 内嵌风险：仅在 headless + mock Host 下测；真实插件 CSP/宿主 vendor 路由、50MB/数百页/加密/损坏 PDF 性能和错误态、扫描页大图未真机测；暂不支持页缩略图/文字搜索/批注/连续页码输入/旋转，且有意不接章节阅读器的翻译/标记/题库。附件文件路由仍全量读入、无 Range；所有页几何加载完才显示阅读区，超大 PDF 首次打开可能等待。

## 24. G3-MODEL-CAPABILITY-WARNING 已落码；G3-WEB-TOGGLE 核查仍阻塞（2026-12-18 凌晨，最新）

- **权威状态**：上节 G3-PDF-EMBED 保持有效；本单元已落码并构建。全仓 **199/199 文件通过**；快照 `routes=141/source=modules/prefix=3/zh=en=1778/localStorage=53/endpoints=119`（已 `--write` 审阅：新增一条 GET 路由、一个客户端端点、中英各 +2 locale；上一节 PDF +17 也计入）；新增 `general-model-capabilities.test.mjs` **15 checks**、`general-routes` **51**、`general-pdf` 11、`client-build` 16、`theme-scope` 17、`client-modules` 9；`client.js` **3,084,193 bytes / 3,011.9 KB，SHA-256 `381E586C94AF3CA1524E24FD51B41384437E0DF9551450D4850EF52A3C39767F`**。未提交/未升版/未发布。
- **G3 能力黄牌（用户可用，headless mock 已验证）**：输入框有草稿附件时，除原基础说明外，图片草稿遇到当前所选模型**未明确声明** `image` 输入就显示黄色提示「当前模型未声明支持图片输入；所附图片可能无法识别。仍可发送并保存到附件库。」；不支持的二进制附件显示「只能看到名称/大小等元数据、无法读取内容」提示。文本/PDF 不额外报图片黄牌；提示不阻止发送/入库，移除附件或切换模型会重算；只有明确包含 `image` 才清除图片黄牌，缺失能力/接口失败一律保守黄牌，不按模型名猜。
- **公开 API 依据与入口**：运行时 DSH `0.3.0-rc.3` 经 `cordis_inspect` 确认 Host `llm.resolveModelInfo(provider,model)` 返回 `LlmResolvedModelInfo`，可选字段 `inputModalities?: ('text'|'image')[]`；前端 `modelController.catalog()`/`modelDirectories` 模型分组不含该字段，因此走 Host。新增 `src/host/general-model-capabilities.js` 的 `generalModelCapabilities(llm, provider, model)`（只读、过滤去重、缺服务/空参数/无字段/异常 fail-closed），`index.js` 用 `ctx.get('llm')` 接成 options callback（无强制 inject、不改 profile/全局模型）；`routes/general.js` 新增 library-free `GET /pdfdesk/general/model-capabilities?provider=&model=`（空→known false；超长 400 invalid-model；POST 405）。客户端 `attachments.js` 新增 `loadGeneralModelCapabilities`、`generalDraftAttachmentKind`、`generalDraftAttachmentWarnings`；`pane.js` 在 `currentProvider/currentModelId` 变化时重新请求，按 `data-general-warning="image"|"binary"` 渲染额外 `.md-gen-draft-warning.md-gen-draft-capability-warning`；`style.js` 无改动，复用既有 token-only `.md-gen-draft-warning`；`shared/locale.js` 中英各 +2（`generalAttachmentModelImageWarning`、`generalAttachmentBinaryWarning`）。无新存储/schema/工具/依赖。
- **验证**：`general-model-capabilities.test.mjs` 15/15（kind、未知/仅文本/支持图片时黄牌组合、传输 URL/规范化/空/失败、Host helper 精确路由/去重/缺字段/异常/缺服务、当前模型依赖与 DOM、`ctx.get('llm')` 接线、双语文案）；`general-routes.test.mjs` 51/51；全仓 199/199 退出码 0；`check-routes`/`check-keys`/`check-deps` 退出码 0。headless Chrome `.dsh-scratch/general-ui/verify.mjs`（`danger-full-access`；mock Host/Session + mock modality 映射，**非真实 provider**）→ **111 checks, 0 failures**：旧 108 + 新 3（默认声明 `text,image` 的 `alpha/math-1` 下图片草稿无黄牌；切 `beta/fast-1` text-only 后出现图片黄牌且输入/发送仍可用，加入 zip 后同时出现二进制提示；切回 `alpha/math-1` 后只清图片黄牌、二进制提示与草稿保留；并核对请求精确 provider/model）。截图 `shots/g3-model-warning-1600.png` 已人工查看（两条黄牌 + 基础提示可读，不遮挡草稿/按钮）。
- **G3-WEB-TOGGLE 核查（仅调查，无代码）**：详见 next.md 同名条目。Host `web` 只有 provider 注册、`listProviders/search/fetch/searchReady/fetchReady`，无 per-session enable/disable；Host `sessionController` 的公开方法/请求（prompt/selectModel/queue/cancel 等）无工具/联网开关；Client Service 目录亦无 per-session 切换。`tools.guard` 是通用拒绝守卫，不隐藏工具、不改提示、不控制 provider 原生联网，不等价于联网开关，因此按交接不伪造开关，保留只读 readiness 胶囊并记录阻塞。若以后 DSH 公开 per-session web enablement/override API 再开单元；若用户愿意接受「仅 deny 工具调用」的不同产品语义，需另行确认再评估，不在本轮擅做。
- **仍未完成 / 真实边界**：① **真实 DSH 重启/真机手测**：本轮/前会话均未重启用户当前 DSH。真实 Host 中 `ctx.get('llm').resolveModelInfo` 对各家 provider 是否实际返回 `inputModalities`、插件 `/pdfdesk/general/model-capabilities` 的 CSP/同源可达性、PDF 内嵌时真实宿主 vendor worker/CSP、`general_library_read`/`general_attachment_read` 工具可见性/图片 block、真实模型协议遵循，都需要重启后手测。真实 provider 若不返回 modality，图片黄牌会保守常显（不会误称支持），这不等同于模型不支持。② **G6 本地收尾**：README/CHANGELOG 未发布草稿已更新到本轮身份（199/199、111/111、最终哈希）；PDF 六张浅深色三档截图与黄牌 1600 截图已看；深色 1280/1920 下黄牌布局未单独截图；`host-test.mjs` 在本会话两轮均于既有 scratch artifact fixture rename EPERM 退出 1（非本单元；如实记录）。③ 未提交/未升版/未发布。下一步建议：用户重启验收 G3-PDF-EMBED 与 G3-MODEL-CAPABILITY-WARNING；真实模型/联网开关/G6 发布级收口等真机证据。

## 25. G6-UI-GENERAL-SHELF-ALIGN 已落码（2026-12-18 凌晨，最新；用户连续截图反馈后的 UI 收口）

- **权威状态**：§23/§24 的 PDF 内嵌、模型能力黄牌、WEB-TOGGLE 核查仍有效；本轮纯 UI/交互/文案调整已构建。全仓 **199/199 文件通过**；快照未变 `routes=141/source=modules/prefix=3/zh=en=1778/localStorage=53/endpoints=119`（无 key/路由/存储/schema/工具/依赖变化）；`general-chat.test.mjs` **63 checks**、`general-pdf.test.mjs` 11、`theme-scope` 17、`empty-shelf` 12、`client-build` 16；最终 `client.js` **3,094,647 bytes / 3,022.1 KB，SHA-256 `20032C6603CFD353ABAAADEDDDFD65F422522FAE64398DC46059E4437090A67B`**。未提交/未升版/未发布。
- **书架磁贴（按用户最终确认：“完全仿照热力图的设计，把下面的图画换一下就行”“白底”“不要圆角…阴影和右边的微小圆角”“深色…黄绿”）**：`GeneralShelfTile` 使用 `.md-card` + `.md-cover` + `.md-cover-rule`，与 `StudyHeatmapCard` 同源样式：白纸表面、左书脊、右侧 2px/6px 小圆角、双层纸阴影、hover 仅深化阴影并上移 1px；标题“通用会话”在封面顶部 14% 处用宋体 15px，下面 14% 处只替换为对话气泡图：浅色淡蓝气泡（14% accent 混白底/38% 蓝边/主题蓝线），深色覆盖为 FLUX 夜校 lime #dce9a0 填充、墨绿字与深绿 incoming 气泡（#17241d/#3e5644/#9caea0）。`data-top-id="__general"` 可拖拽且不参与 book-drop/删除；`displayTopOrder(order)` 将旧已存顺序中缺失的 `__general` 首次插到 `heatmap` 之后，用户拖拽后写回完整顺序，点击、拖拽抑制、刷新持久化均验证。
- **列表页对齐/颜色/文案（按用户反馈：“和章节页做风格对齐”“注意面包屑等适配”“顶部的返回书架不需要”“这一页的蓝色…冲击力太强”“超淡蓝底纹”“深色模式…绿色”“说明的句号都去一下”）**：GeneralList 改用共享 `.md-inner`（max 1040/居中）+ `.md-head`/`.md-title` 20px 宋体/`.md-body`，日期标题 18px 宋体、hairline 分组与列表行、选中 tab 由蓝底块改为下划线。面包屑 `PDF阅读 / 通用会话：数学工作区 · 路径`（`通用会话：` 不可点，根 `PDF阅读` 可点返回书架），列表顶部返回按钮移除（聊天页返回列表保留）。浅色整页加 5% accent 的**超淡蓝**底纹（≈#f8faff）；列表内主按钮与选中下划线采用柔和蓝洗（14% accent 混白底、38% 混边、72% accent + 28% ink 作字色），不再高饱和实心蓝；深色整页用局部 FLUX 夜校 token：`--pdf-bg #101a15`、`--pdf-bg-sub/--pdf-surface #17241d`、边框 `rgba(220,233,160,.19/.34)`、字 `#f1f4e7`、次字 `#9caea0`、accent `#dce9a0`、danger `#ff929a`，按钮与下划线保持实心/高亮 lime。`shared/locale.js` 仅去掉 11 组中英说明的末尾句号（key/占位符不变；`generalEmpty`→“这个工作区还没有通用会话”、`generalEmptyHint`、`generalSubtitle` 等）。
- **聊天纯 UI（按用户反馈：“底部的这些信息还是有用的”“这个 + 移到聊天框右边，语音与发送之间”“深色模式下聊天框应该是黄绿的”）**：GeneralChat 增加 `useChatContext(sessionId, running, lastMessageKey)` 与 `ChatStatusBar`（复用同一 `/pdfdesk/context` 与既有组件；渲染真实 steps/tok/s、总 tok、cache hit、context 百分比），放在 composer 最底部，`statusLine` 仍保留在上方；没有新后端/伪造数值。composer `.md-flux-box` 子节点顺序调整为 `textarea → voice → attach(+) → send`（hidden input 不变），加号视觉上位于输入框右侧、语音与发送之间。通用聊天深色沿用 FLUX: 用户气泡黄绿 #dce9a0 已在 fixture 验证；底部遥测读取为 `{context:{tokens:32000,window:128000,ratio:.25},usage:{input:10000,output:2800,total:12800,cacheRead:8000},steps:2,tokPerSec:65.6}` mock 渲染为 25%/12.8k/44%。
- **验证与截图**：headless Chrome `.dsh-scratch/general-ui/verify.mjs`（`danger-full-access`；新增 `shelf.html`、`shelf-fixture-entry.js`）+ 全部 199 单测通过；browser **125 checks, 0 failures**（旧 111 回归 + 14 条新断言：列表共享列对齐/面包屑冒号/无返回按钮/浅色软蓝按钮与超淡蓝底/深色绿页与黄绿用户气泡/磁贴白纸右圆角双层阴影与 hover 阴影/深色 lime 气泡/拖拽到另一 collection 后回位/点击仍打开/刷新保留顺序）。人工查看 `shots/list-light-1600.png`（淡蓝底纹与软蓝按钮）、`list-dark-1600.png`（夜校绿）、`shelf-general-next-heatmap-1600.png`（白纸热力图同款封面+淡蓝气泡）、`shelf-general-next-heatmap-dark-1600.png`（lime 气泡）、`chat-light-1600.png`（加号在输入右侧、底部遥测与真实值）。`theme-scope` 检查曾发现 `--pdf-hairline: var(--pdf-border)` 缺 fallback 已修为带 `--dsw-alias-border-l2` fallback；`general-pdf` 检查已限定 PDF CSS 段避免新磁贴块影响。
- **仍未覆盖 / 注意**：headless fixture 使用 mock Host/Session/context 与简化 token 表；**未由 AI 操控真实 DSH 窗口**。用户真实截图证实新界面已在其 DSH 中出现，但 1280/1920 × 明/暗全组合、真实滚动条/宿主暗色 token 精确色、真实 `/pdfdesk/context` 对通用会话返回的 usage 数据需真机再验收；FLUX 夜校色是沿用 `flux-style.js` 的既有硬编码值并在 `.md-general-list` 局部映射，若以后 FLUX dark tokens 改动要同步。`host-test.mjs` 本轮未重跑，历史 EPERM 记录保留。真实模型协议/只读工具可见性/G3 真 per-session 联网开关仍按 §24 状态。

## 26. 下一会话交接快照（2026-12-18 凌晨，最新；从这里开工）

- **一句话状态**：通用会话主功能、PDF 附件内嵌、模型能力黄牌、本轮视觉收口均已落码、构建并本地验证；**没有待写的已知主功能，剩余以用户真机验收、真实模型/工具验证和发布级收口为主；唯一明确未实现的产品能力是真 per-session 联网开关，受 DSH 公开 API 阻塞**。未提交/未升版/未发布，当前工作树仍混有大量前序未提交改动，**禁止 reset/clean/覆盖无关修改**。
- **本轮最新改了什么（细节/截图/风险在 §25 与 next.md G6-UI-GENERAL-SHELF-ALIGN）**：① 通用会话书架磁贴 `GeneralShelfTile` 完整复用热力图 `.md-card/.md-cover` 设计（白纸、书脊、右小圆角、分层阴影/hover、封面标题+分隔线），内部图画换成聊天气泡：浅色柔蓝洗，深色夜校 lime；可拖拽排序，旧保存顺序自动放到热力图右侧，用户拖动后的完整顺序持久化。② GeneralList 使用章节页 `.md-inner/.md-head/.md-title/.md-body` 壳层，面包屑 `PDF阅读 / 通用会话：工作区`（冒号后不点），无顶部返回书架按钮；浅色 5% 超淡蓝底纹、主按钮/选中线柔蓝洗；深色夜校墨绿底 `#101a15`/象牙字/柔黄绿 `#dce9a0`；11 组中英文说明去句尾句号。③ GeneralChat 恢复/加入底部真实遥测 `ChatStatusBar`+`useChatContext`（`/pdfdesk/context`，步数/tok/s/总tok/缓存/上下文）；附件 `＋` 移到输入框右侧、语音与发送之间。④ 更早已完成：PDF 内嵌阅读、模型声明能力黄牌、附件/书库只读工具、问题 HTML 全链路等见 §23/§24/§20/§21/§19。
- **最终验证身份**：全仓 `node test/*.test.mjs` **199/199 文件通过**；`general-chat.test.mjs` **63**、`general-pdf.test.mjs` 11、`theme-scope` 17、`empty-shelf` 12、`client-build` 16；`scripts/check-routes.mjs`/`arch-snapshot.mjs`/`.dsh-scratch/check-keys.mjs`/`check-deps.mjs` 退出码 0；快照 `routes=141/source=modules/prefix=3/zh=1778/en=1778/localStorage=53/endpoints=119`。`client.js` **3,094,647 bytes / 3,022.1 KB，SHA-256 `20032C6603CFD353ABAAADEDDDFD65F422522FAE64398DC46059E4437090A67B`**（构建命令 `node scripts/build-client.mjs --out client.js`，不得手改）。headless Chrome `.dsh-scratch/general-ui/verify.mjs` → **125 checks, 0 failures**（mock Host/Session/context/模型能力；真实随包 pdf.js+真实两页 PDF 样本；独立 `shelf.html` 真实 React Shelf 拖拽夹具）。截图已人工看：`list-light-1600.png`、`list-dark-1600.png`、`g3-pdf-embed-*`、`shelf-general-next-heatmap-1600.png`、`shelf-general-next-heatmap-dark-1600.png`、`chat-light-1600.png`、`g3-model-warning-1600.png`。
- **下一会话建议顺序**：1) 先等/请用户确认本轮真实 DSH 窗口验收（用户已实机反馈并看到新 UI，但 AI 未亲自重启/操作真实 DSH 做完整回归）；若发现视觉/交互问题，按“只改该屏 + 不改旧行为”最小修。2) 真机重点验：通用聊天 `/pdfdesk/context` 遥测是否有真实数值并随运行刷新；真实 provider 的 `llm.resolveModelInfo().inputModalities` 是否返回（缺失则图片黄牌保守常显）；PDF 内嵌在真实 Host vendor/CSP 下正常；`general_library_read`/`general_attachment_read` 工具可见性与图片块；真实模型的候选/文档/更新/主题分流协议。3) `G3-WEB-TOGGLE` 仍阻塞：Host `web` 无 per-session enable，`tools.guard` 不等价；除非 DSH 新版提供公开 API 或用户明确改变语义，不要做假开关。4) G6 仅剩：真实模型/DSH 完整回归、1280/1920 × 浅深色的最终真机验收、发布级收口；用户未说发布前不升版/tag/push/Release/npm，交 ci 只在用户明确要求后。`host-test.mjs` 本次未重跑，前轮两次都在既有 scratch artifact fixture rename EPERM（非本单元），如实保留。
- **读档入口**：`AGENTS.md`、`docs/roles/programmer.md`、本文件顶部+§25/§26、`docs/changes/next.md` 最后四条（G3-PDF-EMBED → G3-MODEL-CAPABILITY-WARNING → G3-WEB-TOGGLE → G6-UI-GENERAL-SHELF-ALIGN）、`docs/todo.md` T-20261217-10B 最新证据、`CHANGELOG.md` 未发布草稿。样式/界面相关先读 `pdfdesk-design-system` 与 `ui-task-runner`；DSH 运行时/API 问题先读 `dsh-doc` 并用 `cordis_inspect`，不猜 API。
- **关键代码入口**：`src/client/features/general/{pane,style,attachments,pdf-viewer,model,questions,documents,actions,state}.js`；`src/client/features/shelf/{shelf,view}.js`；`src/client/features/chat/{context,status-bar,pane}.js`；`src/client/shared/locale.js`；`src/host/{general-model-capabilities,general-library-tool,general-attachment-tool,general-document-html}.js`、`src/host/routes/general.js`、`index.js`、`test/general-*.test.mjs`、`test/empty-shelf.test.mjs`。Scratch 验证 `.dsh-scratch/general-ui/{verify.mjs,build.mjs,fixture-entry.js,shelf-fixture-entry.js}`（不进 git、不改产品真相）。

## 27. 2026-12-18 中午 · 用户报修六项（步数 / 工作区记忆 / 左侧栏 / 问题 HTML 星图 / 附件 / 面包屑）

- **权威状态**：全仓 `node test/*.test.mjs` **202/202 文件通过**；final `client.js` **3,102,115 bytes，SHA-256 `ba7136643c346cbb72b7773edb8fd6b5faf0aabe80689c5168400d5f0863b5ef`**；快照 `routes=142/source=modules/prefix=3/zh=en=1794/localStorage=53/endpoints=120`。未提交/未升版/未发布；完整记录见 `docs/changes/next.md` T-20261218-02～07 与 `docs/todo.md` 同名段。
- **已落码（待用户重启验收）**：① 底部遥测改读原生 `sessionStats`/`tokenUsage` 投影，显示「N 轮 M 步 · tok/s」（`index.js` `sessionUsage()` + `sessionQuery.observeSession`，旧宿主回退），`/pdfdesk/context` 增量 `turns`/`usage.cacheWrite`，`chat/status-bar.js` 同步总 tok/缓存/速度口径；② 工作区记忆竞态修复（`general/state.js` `findGeneralWorkspace`；GeneralPane 不再暂缺即清 localStorage）；③ 新建通用会话 `uiWorkspace.pinSession`→`unpinSession` 提到原生手动顺序最前（`general/actions.js` `promoteNewGeneralSession`，只在新建成功分支调用）；④ 问题 HTML 文档页整个换成题库式「首屏星图 + 单题页」：`general-document-html.js` 重写并复用 `BANK_CSS/BANK_SCRIPT`，关键词进题目预览，无星级/同逻辑等数学特化；单题页有 重新回答/修改问题/补充要求/移除本题，经 `pdfdesk:general-question-action` postMessage 回父级复用现有 update/remove；旧「问题管理（20）」列表删除、iframe 满高；⑤ 通用会话附件全局根目录可在 设置→数据 选择/恢复默认（`general-attachment-settings.js` + `GET/POST /pdfdesk/general/attachment-settings`，所有通用附件读写取动态 root）；问题 HTML 自动写成 `<title>.html` 进入该会话附件列表并在新标签页 inline 打开（`general-document-attachments.js` + `.pdfdesk-question-html.json` manifest，rename/remove 清旧、懒补建旧文档）；⑥ `backToLibraries`/`goShelf`/`openGroup` 改走 `commit` 持久化 view，修「切回 PDF阅读→点书库仍回上次章节页」。
- **未覆盖/风险**：未重启真实 DSH，未做真机手测；headless Chrome/Edge 被沙箱 crashpad/mojo EPERM 拦，星图页无截图/点击 E2E（仅 inline script 语法编译+静态测试）；`build-host-ui` 既有 esbuild `spawn EPERM` 未跑（未改 host-ui 入口/vendor，vendor 哈希未变）；`host-test.mjs` 既有 `.dsh-scratch/artifact-fixture/.../讲义.pdf` rename EPERM 仍在；旧已删的 `general-workspace` localStorage 值需用户重选一次；面包屑「当下立刻翻回」路径未经真机确认（源码只找到「未落盘→下次 bootstrap 恢复旧 view」）；星图页 `BANK_SCRIPT` 原样复用，未渲染分支含旧习题文案，父级不处理 `pdfdesk:bank-view`。需重启 DSH 后验：遥测轮/步、重挂载工作区、新建会话在原生侧栏组首、星图/单题页四动作、附件根目录设置、HTML 在新标签打开。
- **下一步**：用户重启验收；若星图页真机有视觉/交互问题（iframe CSP/暗色/窄栏目录/打印/长标题），按单屏最小修；不要把本轮未跑的真实浏览器 E2E 当已验。


## 28. 2026-12-19 上午 · T-37 收尾 + 选择文字修补 + Serre c09 翻译 Typst 待修（最新交接）

- **仓库/提交**：`math-desk`，HEAD `7759fb2`（main 领先 origin 38 个本地提交）；本轮最新提交：`8324022`（扫描页选择文字回退 OCR 文本）、`7759fb2`（选择文字按钮可点 + 选区边界）。此前 T-37：`2f1064a`、`138858b`、`86eb4c0`、`8076f6a`。全部仅本地提交，**未 push、未升版、未发布**；工作树干净。
- **T-37 收尾（已记入 next.md / todo.md）**：顶层 `reflections[]` 全套已完成；最终交互为默认隐藏虚线接缝、顶栏「我的感悟」切换添加模式、细虚线 + 居中极简 `+`；编辑器弹层继承 V3 纸本/夜校样主题（米白卡面、宋体「悟」字戳、深绿主按钮）；真实 DSH 窗口已实测保存链路（写 notebook JSON 后已恢复 c17 原备份）；编辑→删除→恢复全链未在真实窗口点完，由路由/门禁/无头 Edge 测试覆盖。定义卡 `pushDefinitionText` 自然段分组（目标约 170 字；c17 例显示 3 段）。全仓最新 **218/218** 通过；`arch-snapshot` 当前 `routes=146 source=modules prefix=3 zh=en=1823 localStorage=53 endpoints=124`；`client.js` 最新 **3094.8 KB**。
- **T-20261219-01 扫描页回退 OCR（已提交 8324022）**：原因确认——用户 c17 是纯扫描 PDF（PyMuPDF 首 0 字符），`page.getTextContent()` items 为空导致 TextLayer 无 span。新增 `src/host/routes/ocr.js` 的 `/pdfdesk/chapter-ocr` 只读动作 `page-text`（读 durable OCR sidecar 的 `pages[].text`，不调模型/不扣费）；`text-select.js` 在无 PDF 文本时回退显示 `.md-pdf-text-fallback` 可选中 OCR 面板（可复制原文/引用到聊天），无 OCR 页显示 `textSelectNoText` 提示；locale 中英各 +2（`textSelectNoText` / `textSelectOcrFallback`）；快照已写 zh=en=1823。**用户尚未回测**。
- **T-20261219-02 选择文字按钮/选区（已提交 7759fb2）**：
  - 复制/引用按钮点不下去的根因：动作条是 `.md-pdf-text-select { pointer-events:none }` 的后代，原先没恢复 `pointer-events:auto`；已给动作条 inline style 加 `pointerEvents: 'auto'`。
  - 过度选中处理：`theme.js` 把 `.md-pdf-text-layer .markedContent` 从 `top:0;height:0` 改为官方 `display:contents`；`text-select.js` 增加 PDF.js 的 `.endOfContent` 守卫并在 mousedown 加 `.selecting`、pointerup/pointercancel/blur 移除，配套 CSS `.endOfContent` / `.selecting .endOfContent{top:0}`；`test/pdf-text-select.test.mjs` 已扩为 **18/18**（含 pointerEvents、markedContent、endOfContent 断言）。
  - 已用真实 Serre c09 文字层 PDF 在无头 Edge 隔离测量：同行拖选只得到 `CHAPTER9`，双击也只选中 `CHAPTER9`。**用户尚未回测**；需要刷新/重开 DSH 页面让最新 `client.js` 生效（host 插件已 reload 过，但 7759fb2 改的是 client）。若真实窗口仍有异常，优先检查是否旧 client.js/旧页面缓存。
- **待修（下一次会话从这里开工）· Serre c09 翻译质量**：
  - 用户反馈：译文数学公式未渲染（截图是原始 `\chi_1`、`\dots`、`\mathbb{Z}` 等）；翻译 PDF 页数变多导致受「原/译页数必须相等」限制，第 7 页无法进入（用户认可相等约束，应修翻译本身）；6 页里 2 页未按块对齐，良品率低、翻译慢。
  - 实测文件：原 PDF `D:\长期文件\数学文件拆分稿\分片\Serre表示论\Serre表示论_c09_第九章_ArtinsTheorem_p075-080.pdf` **6 页**；产出 `...\_产出\Serre表示论_c09_第九章_ArtinsTheorem_p075-080_translated.pdf` **9 页**（这就是第 7 页进不了的来源）；缓存译文在 `D:\长期文件\数学文件拆分稿\.pdfdesk\translation\Serre表示论\c09\`，`page-001..006.md` 与 `page-001..006.blocks.json` 均在且 `$...$`/`$$...$$` 正常，blocks 的 missing 均为 0（page-004 18 块、page-005 20 块）；layout 仅 1/2/3/6 有，**page-004.layout.json、page-005.layout.json 缺失**。UI 说的「第 4、5 页没按块翻译」实际是 block overlay 渲染失败（不是模型没译）。
  - 关键证据：`...\_产出\..._translated.pdf.warn` 写着 typst 首次编译失败 → 去强调仍失败 → 最终「本章 279 处公式按原始 LaTeX 照排」。报错：`typst failed: error: unexpected hat ... doc.typ:253:100 ... (b) 设 $H ∈ X$ 且 #box[$s ∈ G ...`。源在 `page-004.md` 第 27 行（`(b) 设 $H\in X$ ... 令 ${}^sH=sHs^{-1}$ ...`）及 `page-005.md` 第 9 行（`({}^{s}H,{}^{s}x)`）——正是缺 layout 的两页。
  - **已定位的根因候选（高置信）**：`tools/latex_to_typst.py` 对空底数上标转换错误。直接验证：`convert_latex(r'{}^{s}H=sHs^{-1}')` 返回 `""^(s) H = s H s^(- 1)`；`convert_latex(r'{}^{s}\chi')` 返回 `""^(s)χ`——Typst 对空字符串底数 + `^` 报 unexpected hat。修这里可同时解决：① 译文 PDF 全部公式被「原始 LaTeX 照排」；② 第 4、5 页 overlay layout 失败；③ 译文因公式/回退排版溢出从 6 页变 9 页。修好后应只需重建译文/overlay（rebuild-translated），不需要重新调用翻译模型；不要放宽页码相等校验。
  - 下一步：在 `tools/latex_to_typst.py` 让空底数上下标（`{}^s`、`{}^{s}`、`{}_x` 等）转成合法 Typst（可直接测试编译 page-004，确认 253 行不再报错）；新增转换器回归测试（目前 `test/` 下没有 `latex_to_typst`/`md2typst` 专测，可新加或补到现有翻译测试）；用 `md2typst.py` 将 `page-004.md`、`page-005.md` 编译成功；重新生成 Serre c09 的 `_translated.pdf` 与 `_overlay.pdf`（走 `rebuild-translated` 或 overlay route），核对 translated 回到 6 页、6 页 layout 全生成、页面公式渲染正常、overlay 无 reflow；再跑全仓 `test/*.test.mjs`、`arch-snapshot`、`build:client`（若仅 Host/tools 修复则 client 不必重建；本项大概率只改 `tools/latex_to_typst.py` + 测试）、更新 `docs/changes/next.md` + `todo.md` 后本地提交。
  - 注意用户提醒：翻译本来就慢，别再增加模型调用/重复翻译；把同一页 block 翻译后的 layout 修好即可提高良品率。
- **其它未覆盖**：真实 DSH 里 7759fb2 的「复制按钮点击 + 多次拖选」未由用户回测；OCR 回退面板是页级 OCR 文本（含 Markdown/LaTeX），不在原版面坐标；既有 `note-task.test.mjs` 偶发 temp rename EPERM 与 `host-test.mjs` 既有失败仍在；未升版/未发布。

## 29. 2026-12-19 中午 · Serre c09 翻译 Typst 修复完成（T-20261219-03，最新交接）

- **仓库/提交**：`math-desk`，在 §28 的 `a4bb29a` 之后本地提交本单元（见 `git log -1`，未 push、未升版、未发布）。工作树应干净（仅本单元 4 个源码/测试 + 3 个 docs 的改动）。
- **权威状态**：全仓 `test/*.test.mjs` **219/219 文件通过**（旧 218 + 新 `test/latex-to-typst.test.mjs`）；`client.js` **未改动/未重建**（3,169,053 bytes，SHA-256 `69B7EA298E6B97179D7DDC0E7ACDB920C1EC7975DB73F31F10F869DB0C68F9B7`）；arch snapshot 不变 `routes=146/source=modules/prefix=3/zh=en=1823/localStorage=53/endpoints=124`；`check-routes`/`node --check`/`py_compile` 均 exit 0。完整记录见 `docs/changes/next.md` T-20261219-03 与 `docs/todo.md` 同名段。
- **用户可感知（已在本机真实书库产物上验证，非 mock）**：Serre c09 的 `_产出/..._translated.pdf` 从 9 页/279 处公式退回 LaTeX → **6 页、warn 0 字节、公式正常渲染**；`..._overlay.pdf` 也为 **6 页**，`page-004.layout.json`/`page-005.layout.json` 补生成，6 页 layout 全有且块数 10/21/20/18/20/12 与 blocks.json 一致、overflow 0。已转图人工查看 translated p3/p4/p5 与 overlay p4/p5。全部从逐页缓存重排，**零模型调用**。重排前备份在 `.dsh-scratch/typst-fix-serre/backup-before/`（不进 git）。
- **根因（两个）**：
  1. `tools/latex_to_typst.py` `Converter.parse_sequence` 空底数保护原先 `if not any(piece.strip() for piece in out)` 看的是「前面有没有非空片段」，不是「紧邻上一段」。`{}^sH` 在公式开头侥幸输出 `""^(s) H`（此写法在 Typst 0.15.1 **合法**，§28 的猜测是误判），而 `R({}^sH)` 里 out 已有 `R(`，空组变成空串后 `^` 直接接在 `(` 后输出 `R(^(s) H)` → Typst `unexpected hat`（doc.typ:253:100）→ 两次编译失败 → 全章 279 公式原始 LaTeX 照排、overlay p4/p5 失败整页重排。已改为 `if not out or not out[-1].strip(): out.append('""')`，并加负对照测试。`\chi-{}^s\chi` 的输出由 `-^(s)`（挂在减号上）变为 `- ""^(s)χ`。
  2. `src/host/routes/translation.js` 的 `rebuild-translated` 重排时漏传 `MATH_DESK_FONTSIZE`（翻译任务 `translate-job.js` 会按原书正文 9.7857pt 取 `9pt` 类）。客户端打开双语时自动调用 rebuild-translated 用默认 11pt 覆盖了任务产物，所以只修转换器仍是 7 页（p4 两行溢出到 p5）。已从 `translate-job.js` 导出 `fontClassOf` 并在路由中读 `pdf_fontsize.py` 后传 `MATH_DESK_FONTSIZE`，重排 6 页。
  - `translation.js` 新增 `TRANSLATED_RENDER_REVISION = 'r2'`，`renderTag = ${PLUGIN_VERSION}-${engine}-${revision}`（`2.1.0-typst-r2` / `2.1.0-latex-r2`）让旧标记失效。**真实书库缓存 `.render-version` 故意保留旧值 `2.1.0-typst`**：若运行中的旧 Host 尚未重载，旧路由会跳过、不会把 6 页覆盖回 7 页；重载后新路由首次打开会自动重排一次并写 `2.1.0-typst-r2`。
- **验证**：`node test/latex-to-typst.test.mjs` 22/22（静态 + Python 真实转换 10 例 + Typst 编译正/负对照；无 Python/Typst 时明确 SKIP）；全仓 219/219；临时真实路由集成 `.dsh-scratch/typst-fix-serre/rebuild-route-test.mjs` 9/9（旧标记不跳过→200，输出正文 ~10pt 非 11pt，warn 空，写 r2 标记，二次 skipped=true）；既有 scratch `translate-job-typst-test.mjs`、`translate-ai-route-test.mjs`、`typeset-route-test.mjs` exit 0；`translation-cache-test.mjs` exit 1 仅既有陈旧断言（期望 `chapterCacheDir(` 5 次，HEAD 原本就是 6 次，与本改动无关）。
- **仍未做/下一步**：① **真实 DSH 窗口手测**：需重载 Host 后打开 Serre c09 双语/叠加，确认 6 页、可进入第 6 页、公式与叠加层显示正常；Host 重载前看到的是磁盘上已修好的产物（标记旧值会跳过），重载后首次打开会自动按 r2 重排一次。② 其它旧标记的已翻译章节首次打开双语/叠加会各自动重排一次（typst 与 latex 引擎都会；只用逐页缓存不调模型；latex 多一次 XeLaTeX 编译），从未打开过双语的旧缓存不主动处理。③ 若以后还要调 `latex_to_typst.py` 输出：注意同步 `TRANSLATED_RENDER_REVISION`（改成 r3）让旧译文缓存失效。④ 真实 DSH 里 7759fb2 的文字选择按钮/拖选仍待用户回测；`host-test.mjs` 既有失败仍在；未升版/未发布。

## 30. 2026-12-19 中午 · 双语/覆盖翻译标题加粗 + 框选翻译拖框加固（T-20261219-04，最新交接）

- **仓库/提交**：`math-desk`，在 `83f94c4` 之后本地提交本单元（见 `git log -1`）；未 push、未升版、未发布。
- **本轮用户原话**：「现在框选翻译，第一次打开翻译的那一页可以正常使用，但是换页之后就不能使用了，拖拽会有禁止标识，一页里也只能拖一个框，另外，框选翻译做了标题的加粗，体现文章结构，而双语对照和覆盖翻译则没有，需要加上，否则文章不是那么好读」。
- **权威状态**：全仓 `test/*.test.mjs` **221/221 通过**（新增 `translation-headings.test.mjs` 14、`mask-draft.test.mjs` 8；`latex-to-typst.test.mjs` 仍 22）；`check-routes`/`arch-snapshot`（不变 `routes=146 zh=en=1823 localStorage=53 endpoints=124`）/`check-keys`/`check-deps`/`node --check`/`py_compile` 均 exit 0；`build:client` 重建 **3,169,633 bytes / 3,095.3 KB，SHA-256 `F8203EFB9BD91DA5C3D6C285AB67AC9DEF5D60A23E874E186E207DA95C07E5A8`**；`build:host-ui` 成功无 diff。完整记录见 `docs/changes/next.md` T-20261219-04 与 `docs/todo.md` 同名段。
- **已落码（待用户验收）**：
  1. **标题加粗（双语/覆盖）**：新增 `tools/translation_headings.py`，把 `md2overlay_typst.py` 的 `heading_of`/`numbered_level`/`running_head` 及阈值常量原样迁出作为唯一判定；新增 `mark_translated_blocks`/`marked_block_md`/`cache_markdown` + CLI。`translation_headings.py <cache>` 从 `page-NNN.blocks.json` 给标题块加 `#`/`##`/`###`（整页回退/无块缓存页回落 plain md）。`rebuild-translated` 与 `translate-job.js` 都用它生成 reading PDF 的 draft；`TRANSLATED_RENDER_REVISION` r2→**r3**。真实 c09 标题稿重排：6 页、warn 0、260,974 bytes、SHA-256 `97227BC2121A43F6A0FC198E7E3E6FE8C639278E9983AD7D4957FAE4DC8B7751`；转图人工看 p1/p6：`第9章`、`阿廷定理` 一级，`9.1 环 R(G)` / `9.2` / `9.3` / `9.4 (i)⇒(ii) 的第二种证明` 二级，`对 (i)⇒(ii) 证明的应用` 三级；正文不变。overlay 重构后重排产物 hash 与实际 `_overlay.pdf` 相同（`19DF…A99F`，6 页）。
  2. **框选翻译拖框加固（主阅读器）**：`src/client/features/reader/reader.js` 新增 `maskDraftRef`（草稿 ref+state 同步）；`maskUp` 不再在 `setMaskDraft(draft => …)` 的渲染阶段 updater 里调 `savePageMasks`（旧代码在 state updater 里写 masks/标注，副作用且与 `masksRef` 竞态），改为先在 ref 读草稿、`setMaskDraft(null)`、再 `savePageMasks([...masksRef.current, draft])`；`maskDown` 只接受主键并 `preventDefault()`（防浏览器原生文字/图片拖拽→禁止光标）；`masksLayer` 增 `onPointerCancel: maskUp`；新增 `useEffect` 在 `[reader.page, reader.bookId, reader.code]` 变化时清空在途草稿。`mask-draft.test.mjs` 8 checks 静态守卫。
- **未复现/需用户复核**：**「换页后不能拖/一页只能拖一个框」没能在本地真实 `ReaderView` 无头夹具复现**。`.dsh-scratch/mask-bug/`：真实 `ReaderView` + 真实 c09 原 PDF/叠加 PDF/实际 layout；Host JSON mock；真实 DOM 点击翻译下拉→框选→轨道 mask，再用 CDP 真实鼠标拖拽。位图路径（按真实 `/blocks` 无 `md`，`overlayTextReady=false`）与人为带 md 的文本层路径，单页都能连续拖 2 个框，点真实「下一页」后第 2 页也能连续拖 2 个框（相关 11 checks 全过）。该夹具的简化 `onVisible` 不能在连续模式由「首页」正确滚回 page1、第二处起点压到已有 mask handle，所以夹具末尾 2 条 continuous 检查是夹具状态问题，不作产品结论。**若用户重载/刷新后仍复现，请索要：章节与页码、主栏还是右侧预览、输入设备（鼠标/触控笔）、控制台报错或录屏。**
- **关键线索（可能根因方向）**：真实 Host `/pdfdesk/blocks` 路由调 `pdf_blocks.py` 返回**源**块（只有 `text`，没有译文 `md`），因此主阅读器 `overlayTextReady` 实际为 false，框选视图走的是**叠加 PDF 位图** clip 路径；`OverlayTextLayer` 的 DOM 文本层路径目前只在 mock/未来给 blocks 补 md 时才会用（夹具同时测了两条路径；两条都能拖框）。真实右栏 `SidePdfView` 的 mask 流程未做真实 DOM 夹具（其代码用 maskDraftRef/maskStartRef 且 editDown preventDefault，本单元未改）。
- **缓存标记**：真实 c09 的 `.render-version` 现在是 `2.1.0-typst-r2`（用户实际打开过 c09，r2 Host 已重排过一次）。r3 重载后首次打开会自动按带标题稿重排一次并写 `r3`（只读缓存零模型调用）；运行 r2 Host 会因 marker==r2 跳过，保留我已手动写好的带标题 `_translated.pdf`。其它章节 r3 后首次打开同样各重排一次。
- **下一步**：用户真实窗口验收双语/覆盖标题加粗；框选翻译重载后用「主栏→打开翻译→框选翻译→轨道框选工具」连续拖框+换页复测。若仍有禁止光标，优先看是否在**右栏预览**（侧栏代码路径不同）或是否 `annotTool` 不是 mask（如 readtext 文本层仍开着），并要控制台错误。

## 31. 2026-12-19 中午 · 索引 SVG 按钮移入「标注」工具条（T-20261219-05，最新交接）

- **用户原话**：「索引的svg按钮放到标注里面去，主栏分栏都是」。已完成并本地提交（在 `f4afb80` 之后，见 `git log -1`）；未 push、未升版、未发布。
- **改法**：`src/client/features/reader/reader.js`：`h(IndexDrawer, { … origin:'reader' … })` 整块从 `.md-reader-bar`（顶端页码/缩放排）移到展开工具条的 `readerSectionAnnot`（`data-label: format('readerSectionAnnot')`，即「标注」组）的 `.md-reader-drawbar` 末尾、redo 图标之后。`src/client/features/reader/side.js`：把 `indexEntry,` 从 `md-side-row-top` 顶行删除，插到 `md-side-row-annot` 的 `md-side-section[data-label=标注]` 里、疑问工具之后、`notesRow` 之前；`SidePdfView` 同时服务右栏预览与分栏两个 PDF 面板，所以主栏/分栏/右栏都覆盖。`src/client/app/theme.js`：`.md-reader .md-reader-bar .md-index-trigger` 选择器改为 `.md-reader .md-reader-drawbar .md-index-trigger`（32px 方框/文字色规则沿用；`.md-side .md-index-trigger` 不变）。IndexDrawer 本身、抽屉门户查找 `triggerRef.current.closest('.md-reader, .md-side')`、Ctrl/Cmd+F、aria-label/展开态/搜索/书签/跳转全部未改。
- **测试更新**：`test/index-drawer.test.mjs` 新增 2 条位置断言（主栏触发器的 `closest` 是 drawbar 不是 reader-bar、主题选择器已改；side 的 `indexEntry,` 在 annot row 之后），总 **16/16**；`test/workspace-split.test.mjs` 把「顶行包含 indexEntry」改为「顶行不含、标注行含」，**360 checks** 仍全过。
- **权威状态**：全仓 `test/*.test.mjs` **221/221**；`check-routes`、`arch-snapshot`（不变 `routes=146/source=modules/prefix=3/zh=en=1823/localStorage=53/endpoints=124`）、`node --check` exit 0；`client.js` 重建 **3,170,006 bytes / 3,095.7 KB，SHA-256 `DB3A08D580D783F785FDF409D557044F4C209F44B138AB3BF44F4D5427608019`**；`build:host-ui` 无 diff。
- **验证证据**：无头真实 `ReaderView` 夹具（`.dsh-scratch/mask-bug/verify-mask.mjs`）点击 `.md-tools-toggle` 展开工具条后：`.md-index-trigger` 存在、`inDrawbar:true, inTopBar:false, inTopBarTrigger:false`，`label=索引`、含 `<svg>`，触发器 32×32 位于 drawbar（rect x1104,y72,w327,h32）内、x1399,y72；截图 `.dsh-scratch/mask-bug/shots/01b-tools-open.png` 已人工查看（标注组末尾可见索引图标、顶栏不再有、无重叠裁切）。右栏/分栏没有单独浏览器截图，由静态断言 + 共用 `SidePdfView` 覆盖。
- **未完成/下一步**：需用户刷新/重开 DSH 加载新 client 后验收主栏与分栏/右栏的索引图标位置，尤其窄分栏下是否换行正常；若右栏位置仍需微调按截图再改。此前的框选翻译拖拽症状仍待用户真机复核（见 §30 的未复现说明）。未升版/未发布。

## 32. 2026-12-19 中午 · 译文标题缩小并分级 + 「选中文字」拖选复制修复（T-20261219-06，最新交接）

- **用户原话**：「标题的字号太大了，大标题和小标题之间应该有字号上的差距；新的问题是“选中文字”复制的功能又失效了」。已完成并本地提交（在 `0feea58` 之后，见 `git log -1`）；未 push、未升版、未发布。
- **权威状态**：全仓 `test/*.test.mjs` **221/221 通过**（首轮一次 `ocr.test.mjs` 中间态偶发失败，单独重跑 65/65；第二次整套 221/221 全过）；`check-routes`/`arch-snapshot`（不变 `routes=146/source=modules/prefix=3/zh=en=1823/localStorage=53/endpoints=124`）exit 0；`build:host-ui` 无 diff；`client.js` 重建 **3,169,176 bytes / 3,094.9 KB，SHA-256 `72E7557EBA45ECD69A818E986C1760C9F24CE24A0B84D88F0AA1073F435EC676`**。完整记录见 `docs/changes/next.md` T-20261219-06 与 `docs/todo.md` 同名段。
- **① 标题字号/层级（双语对照、覆盖翻译）**：
  - 根因：`tools/md2typst.py` 原先把 markdown `#` 和 `##` 都折叠成 Typst heading level 1（`level=min(max(marks-1,1),3)`），且 show 规则 `text(size:1.28em/1.14em/1.04em)` 是相对 Typst 自带 heading 字号（约 1.4em/1.2em）再乘；9pt 正文下实测 H1/H2 都 **16.13pt**、H3 **12.31pt** → 太大且一/二级无区别。
  - 修复：`md2typst.py` 新增内部 env `MATH_DESK_TRANSLATED_READING=1` 分支（仅译文读版流程传；其它 reading PDF 版式不变）：`preamble()` 用绝对字号 `size*1.40 / size*1.20 / size*1.08`（9pt 正文 → **12.60 / 10.80 / 9.72pt**）；heading 分支在该 env 下把 `#/##/###` 直接映射 Typst level 1/2/3。`src/host/routes/translation.js` 与 `src/host/translate-job.js` 渲染时传该 env；`TRANSLATED_RENDER_REVISION` r3→**r4**。
  - 真实 c09：`_translated.pdf` 已手动重排 6 页、warn 0、260,994 bytes、SHA-256 `A993AC67091C274BA84C5E5250A1802A3C0745AF5E3D5AFBEAF13DE5DE6FC827`；PyMuPDF 实测 9.0 正文、12.60 一级粗、10.80 二级粗、9.72 三级粗；转图人工看 p1/p6 正常（`.dsh-scratch/mask-bug/final-headed-r4-p1.png` 等）。缓存 `.render-version` 目前仍 `2.1.0-typst-r3`：r3 Host 会跳过保留新译文，重载 r4 首次打开自动再重排一次并写 r4。
  - 测试：`test/translation-headings.test.mjs` 扩到 **17 checks**（env 接线静态断言 + Python 真跑 `md2typst.preamble()` 得 12.60/10.80/9.72pt 不再有 1.28em；`#/##/###` → `= / == / ===`）。
- **② 「选中文字」拖选/复制失效**：
  - 根因（已在真实 ReaderView 无头夹具复现并对照确认）：`7759fb2` 加的 `text-select.js` mousedown 监听 + CSS `.md-pdf-text-layer.selecting .endOfContent { top: 0; }` 在按下时把 endOfContent 扩成全层覆盖；在当前 Chromium（headless Chrome 143）里拖选不再延伸，`getSelection()` 恒为空、选区不出现、操作条不弹、复制不可用。用临时样式恢复 `.selecting .endOfContent { top:100% !important }` 后同一鼠标拖拽立刻能选中多行。
  - 修复：`src/client/features/reader/text-select.js` 删 `beginSelection/endSelection` 及 `.selecting` class 的 mousedown/pointerup/pointercancel/blur 监听/清理；`src/client/app/theme.js` 删 `.md-pdf-text-layer.selecting .endOfContent { top:0 }` 规则。保留 `endOfContent` 在页面下方作边界（`inset:100% 0 0`）、`markedContent { display:contents }`、操作条 `pointerEvents:'auto'`。`test/pdf-text-select.test.mjs` 更新为断言不再加 `.selecting`/无 top:0 规则（18/18）。
  - 验证：`.dsh-scratch/mask-bug/verify-text-select.mjs`（真实 c09 文本层 126 spans + 真实 ReaderView + mock Host JSON）：真实 CDP 鼠标拖选得到 `CHAPTER9 … 9.1 The ring R(G) …` 多行选区（截图 `shots/ts-02-selected.png` 已看：高亮 + 操作条），点「复制原文」→ 状态含 `已复制`，`navigator.clipboard.readText()` 返回与选区一致的 `CHAPTER9\r\nArtin's theorem\r\n...`，check PASS。「引用到聊天」按钮本轮未单独点击。
- **下一步**：用户刷新/重开 DSH 加载新 client 后验收：双语/覆盖标题字号是否合适（要再调改 `md2typst.py` 里 1.40/1.20/1.08 并再 bump revision）；「选择文字」拖选→复制原文/引用到聊天。此前 §30 的框选翻译拖拽问题仍待用户复核。未升版/未发布。
