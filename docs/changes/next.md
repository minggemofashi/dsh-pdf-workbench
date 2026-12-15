# 待发布批次（自 v2.0.1 起）

> 本文件记录 v2.0.1 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v2.0.1.md（2026-12-15）。

## T-20261215-14 · 习题页没包定界符的独立公式行自动按行间公式渲染

- 入口：HTML 文档/片段渲染（`src/host/html-render.js` 的 `wrapBareMathLines`、`prepareDocumentSource`）；缓存重渲染版本（`src/host/routes/artifacts.js` 的 `HTML_RENDERER_VERSION`）；习题生成提示词（`src/client/shared/locale.js` 的 `exerciseContract`）。
- 原因：用户截图里的「习题二 解答」源 Markdown 有 12 行独立的裸 TeX（如 `1 + \frac{\cos x}{1!} + … = …`）没有 `$…$`/`$$…$$`。既有归一化只转换 `\(...\)`/`\[...\]`，不会给完全无定界符的行补符号，于是 KaTeX 规则看不见它们。用同一段输入可稳定复现。新增保守兜底：只包不含 `$`、不含中文/全角文字、不含反引号、带 TeX 命令和数学运算符、且命令外没有三个以上连续英文字母的独立行；代码块、已有公式不动。习题提示词同时明确从 OCR/原题抄来的裸 `\frac`、`\sum` 必须补定界符。缓存版本 15→16，旧 HTML 下次打开自动重渲染，不改用户 Markdown。
- 契约：无。只升级内部 HTML 缓存版本，不改路由、事件、存储结构或 Markdown schema。
- 验证：`node test/html-render.test.mjs` → 退出码 0，503 项；`node test/artifact-html.test.mjs` → 退出码 0，118 项；`node test/note-html.test.mjs` → 退出码 0，121/121；`node test/article-exercise-default.test.mjs` → 退出码 0，57 项；`node test/chat-card.test.mjs` → 退出码 0，319 项；真实「习题二 解答.md」经 `renderMarkdownFragment` 渲染后无 `\frac` 原文残留、36 个行间公式块。`node scripts/arch-snapshot.mjs`、`node scripts/check-routes.mjs`、`node test/client-build.test.mjs`、其余架构测试均退出码 0；`node scripts/build-client.mjs --out client.js` 已重建并通过 `client-build.test.mjs`。
- 风险：兜底只覆盖独立成行的公式；夹在中文句子里的无定界符公式仍靠提示词约束，需后续观察。旧页需 DSH 重新加载插件后首次打开触发版本升级重渲染。
- 用户可见：习题页里的裸 LaTeX 公式行不再原样露出，已有习题也会自动重渲染成正常公式。

## T-20261215-15 · 笔记后台生成显式用模型低推理档，不再把十分钟花在隐藏思考上

- 入口：`/pdfdesk/note-task` 的 generate 路径（`src/host/note-task.js` 的 `withNoteTaskReasoning`、`beginNoteTask`；`index.js` 的 `sessionServices().llm`）。
- 原因：用户实测 665 秒生成 26 张卡。任务日志与慢会话日志显示只有一次模型调用：18:40:27→18:51:32；推理阶段到 18:50:52 才结束（约 621 秒），最后正文只花约 40 秒；输出 31,465 tokens，其中推理文本 84,136 字符、最终 JSONL 仅 7,395 字符。笔记任务创建会话时只带 provider/model，没有显式 `reasoningEffort`，走了高档推理。现仅对隐藏的 generate 分支：向模型服务读取它声明的 effort 列表，支持 `low` 才附加 `reasoningEffort: 'low'`，不支持或查不到元数据就回退原选择；全局默认（用户设为 max）与普通会话不变。
- 契约：无。`sessionServices` 增加只读 `llm` 句柄供后台任务查模型元数据；任务日志仍只记录 provider/model。
- 验证：`node test/note-task.test.mjs` → 退出码 0，313/313（含“支持 low 时传入”“不支持 low 时保持默认”两条新增回归）；`node test/model-choice.test.mjs` → 退出码 0，27 项；`node test/note-absorb.test.mjs` → 56/56；`node test/answer-card.test.mjs` → 97/97；`node --check index.js` 与受影响 host 模块退出码 0；`node scripts/arch-snapshot.mjs`、`node scripts/check-routes.mjs` 及其余架构测试退出码 0。未做真机计时，实际耗时需下一次生成验证。
- 风险：低推理档可能让卡片漏写或格式出错；一旦出现就改回 high 再测。若不支持 low 的 provider 会回退默认，不会报错。当前沙箱下 `node scripts/build-host-ui.mjs` 的 esbuild JS API 报 `spawn EPERM`；已直接执行同一 esbuild 二进制成功，`vendor/host-ui.cjs`、`vendor/host-ui.css` 无 diff；本单元不改 host-ui 源。
- 用户可见：生成笔记不再因后台任务默认最高推理档而白等数分钟；普通阅读、答疑和全局模型档位不受影响。

## T-20261215-16 · 可选数学插图工作台：卡片逻辑图/交换图、章思维导图、图库确认插入

- 入口：启用 `dsh-math-figure` 后，笔记条目动作行出现 `逻辑图`（`ext-math-figure-logic`），笔记页顶部出现 `本章思维导图`（`ext-math-figure-mindmap`）；点击由附属客户端 `packages/math-figure/client.js` 打开自己的 `/math-figure/ui` 工作台。本体的通用接线在 `src/host/extensions.js`、`index.js` 的 `pdfdesk.registerNoteExtension`/`chapterContext`、`src/host/routes/notes.js` 的扩展动作/`noteAssetDir`、`src/host/html-render.js` 的扩展动作与 `figure` callout、`src/client/features/workspace/address-bridge.js`/`app/panes/reader.js`/`workspace/split.js` 的 `ext-` 转发、`shared/events.js` 的两个新事件、`notes/view.js` 的刷新监听。附属实现：`packages/math-figure/src/illustration/`（纯 JS 校验/布局/SVG 渲染，三种图及生成提示）、`src/illustration-service.js`/`illustration-store.js`（JSON 路由、模型生成/一次修正、JSON+SVG 存储）、`ui.html`、`client.js`、`index.js` 接线。
- 原因：用户要求开始做插图的附属能力，并确定首版只做逻辑图（含交换图）与章级思维导图；几何、3D、动态几何板和像素生图不在本版。为了不把绘图逻辑绑进 PDF 阅读本体，采用“本体通用扩展口 + 可选包自主拥有工作台/模型/存储/编辑”的边界：没有启用附属包时不注册按钮、页面字节不变；生成由用户点按钮发起，用当前 DSH 默认模型同步请求并上限 `high`，关闭时只存草稿供确认。逻辑图/交换图由卡片文字生成 `dsh.illustration/1` 语义 JSON（论证超边 / 对象和态射），章导图只读全章笔记卡片。工作台可编辑标题、用一句话让 AI 修改或直接改 JSON 重绘；确认时通过既有 `POST /pdfdesk/notebook` 插入 `figure` 块（Markdown 图片引用 `<id>.svg`），notebook 之后由既有投影/内联图片渲染，并广播刷新。
- 契约：加法改动。核心 `pdfdesk` 服务加只读 `chapterContext` 与 `registerNoteExtension`；notebook 块类型白名单追加 `figure`（不改变旧类型/旧数据）；`note-html`/`note-preview` 设置本库 `illustrations` 资产目录，图片加载允许本地 `.svg` 作为 `<img>` data URL；新增跨包事件 `pdfdesk:extension-action`、`pdfdesk:notebook-changed`；`dsh-math-figure` 新增 `/math-figure/*` 路由前缀与 `client` 导出/`dsh.client` 清单。未改动既有 `/pdfdesk/*` 路由路径、核心面向用户的模型选择或旧 `figure_render` 工具。图保存在 `<书库>/.pdfdesk/illustrations/<书>/<章>/<id>.json/.svg`，随 `.pdfdesk` 整库备份走。
- 验证：`node test/math-figure-illustration.test.mjs` → 退出码 0，101 项；`node test/math-figure-service.test.mjs` → 退出码 0，49 项；`node test/illustration-extensions.test.mjs` → 退出码 0，14 项；新 SVG 已用本机 Typst 栅格化抽查，三种图均可读。`node scripts/build-client.mjs --out client.js` → 成功；`node scripts/arch-snapshot.mjs`、`node scripts/check-routes.mjs`、`node test/client-build.test.mjs`、`test/client-modules.test.mjs`、`test/hook-bindings.test.mjs` 等均退出码 0。重新跑完全部 `test/*.test.mjs`：160 个文件全部退出码 0；收尾对后端作用域归一化改动后又重跑 `math-figure-service` 49 项通过。`node scripts/build-host-ui.mjs` 在当前受限沙箱仍因 esbuild JS API `spawn EPERM` 退出 1，直接运行同一 esbuild 二进制成功且 `vendor/host-ui.cjs`、`vendor/host-ui.css` 无 diff。
- 风险：真实桌面端重启后会加载新路由和按钮；尚未在本轮做真实模型调用、浏览器截图与用户手测，实际生成质量和耗时要看下一次点击。标签目前是纯文本/Unicode 数学符号，不渲染 KaTeX/LaTeX；章导图只在图库与本章顶部按钮打开，不插入某张卡片；首版没有跨书图谱、删除按钮、版本历史或自动更新已插入块（改图后需重新加载笔记）。便携 SVG 内联仅做 `<img>` 展示，不做交互脚本。
- 用户可见：笔记有了可选的手动数学插图工作台——可给卡片生成逻辑图/交换图或给整章生成思维导图，先在图页签预览、编辑、让 AI 修改，确认后插入到笔记；不启用附属包时阅读本体完全照旧。

## T-20261215-17 · 修复笔记页「本章思维导图」点了没反应（bridge 丢弃无地址扩展动作）

- 入口：笔记页顶部页面动作栏的「本章思维导图」（`src/host/html-render.js` 的 `BRIDGE_SCRIPT`；由 `extensionPageActionsHtml` 渲染 `ext-math-figure-mindmap`）；行为回归在 `test/illustration-extensions.test.mjs`。
- 原因：页面动作按钮按设计只有 `data-pdfdesk-action` 与 `data-pdfdesk-text`，没有地址和页码；inline bridge 的地址门 `if (!isAddress(address) && pages === '' && action !== ALLOW_OCR) return;` 在 `postMessage` 之前把这唯一合法的无地址扩展动作丢掉了。Host 的 `readActMessage`、`isBridgeExtensionAct` 与 reader 的 `ext-` 转发早已支持，所以只需让 bridge 认出 `ext-…` 动作。新增/扩充回归直接执行页面实际发运的 bridge 脚本，点击从渲染结果读回的真实按钮，断言 `postMessage` 收到 `{type:'pdfdesk:act', action:'ext-math-figure-mindmap', address:'', text:'本章思维导图'}` 且点击被 `preventDefault/stopPropagation`；同时负向钉住无地址的普通动作与畸形 `ext-` id 仍被丢弃，避免过宽放行。
- 契约：无新增接口/事件/存储键；只收紧为 bridge 与既有 Host/客户端扩展动作契约一致；页面动作按钮 markup 未变。
- 验证：`node --check src/host/html-render.js` → 退出码 0；`node test/illustration-extensions.test.mjs` → 退出码 0，18 项（新增 4 项，其中 1 项执行真实 bridge 脚本）；`node test/html-render.test.mjs` → 503 项通过（退出码 0）；`node test/act-bridge.test.mjs` → 71 项通过（退出码 0）；`node test/note-html.test.mjs` → 121/121 通过（退出码 0）。
- 风险：Node 行为回归用最小 fake DOM 执行真实脚本与真实渲染按钮属性，不替代 DSH 真机；需重启后手测笔记页点「本章思维导图」能打开工作台，且不会再自动生图（与后续后台任务单元一起验）。已有旧缓存页面未变。
- 用户可见：笔记页上的「本章思维导图」按钮现在能正常打开插图工作台。

## T-20261215-18 · 笔记单卡「重载」：只重生成这一张卡的导读内容，保留图块与其他状态

- 入口：笔记卡片动作行新增「重载」文字按钮（`src/host/html-render.js` 的 `reloadCardButton`，仅对恰好带一个 guide-card 的条目行显示；点击由 `BRIDGE_SCRIPT` 发 `pdfdesk:act`，action `reload-card`，并附上该卡 `.katex-error` 生成的可选 `katex` 报告）；`src/client/app/panes/reader.js` 的 `dispatchPaneAct` 调新路由并刷新笔记；`src/client/features/workspace/address-bridge.js` 增加 `reload-card` 白名单与 2000 字 KaTeX 字段；Host 新增 `src/host/note-card-reload.js` 与 `src/host/routes/notes.js` 的 `POST /pdfdesk/note-card-reload`。
- 原因与方案：原笔记只有整章/按节 `startNoteTask`（章节单飞、隐藏 agent 会话、批量写），没有只修一卡的便宜路径；模型在长笔记里偶发 TeX 语法错误时不能为一张卡重跑整章。单卡重载独立于 note-task：用当前默认模型（`agentOptions(null)` → `llm.stream`，`temperature:0.2`，模型声明支持时加 `reasoningEffort:'low'`，不改全局默认、不建 agent 会话、不写 task log/`sessions.json`）发一次短调用；prompt 仅含目标地址/标题/页、该地址自身的来源摘录（扫描章仅该地址所在页文本）、该卡当前 guide-card JSON 与可选 KaTeX 报错，不含其他卡或其他 source；body 32KB、来源 6KB、guide JSON 12KB、KaTeX 2KB、prompt 24KB、`maxTokens:6144`、90 秒上限；仅校验失败可重试一次（传输失败/超时不重试）。回复必须是恰好一个 `guide-card`，用 `validateNoteCards` + 精确地址校验；写前重读 notebook，guide 在调用期间被改则 `409 card-changed`；只替换目标卡的 guide-card 槽位并保留原 block id，`figure`/`qa`/`exercise`/`guide-gap`/`guide-derivation`/`walk`/`check` 等其他块、其他卡、隐藏/prune/tombstone/review 全部原样；写是单次 `writeNotebook`，此前任何失败都不落盘。
- 契约：加法路由 `POST /pdfdesk/note-card-reload`（同源；body `{book,code,address,katex?}`；成功 `{ok:true,address,blockId,attempts}`；错误 400/403/404/409/413/422/502/503/504）。bridge `pdfdesk:act` 新增可选 `katex`（只对 `reload-card`），pane 动作白名单追加 `reload-card`，聊天动作白名单不变。`test/arch/snapshot.json` 按惯例新增 1 条 route、1 条 client endpoint（127 routes / 107 endpoints）。无 schema、存储键、locale key 或 package 配置变化。
- 验证：`node test/note-card-reload.test.mjs` → 97 项通过（只替换目标卡、保留 figure/qa/exercise/guide-gap/derivation/walk/check 与隐藏/prune/tombstone/review、原 id 原位、失败/非法输出/超时/并发改卡不写、原文很长时 prompt 仅目标卡且截断、扫描章只用当页、地址与 body 限制、真实 bridge 脚本点按钮发消息并变「重载中…」、HTTP 路由全路径）；`node test/client-build.test.mjs` → 16 项通过（重建 `client.js` 2521.3KB）；`node test/act-bridge.test.mjs` → 71、`html-render` → 503、`illustration-extensions` → 18、`note-html` → 121/121、`routes-notes` → 151/151、`note-preview` → 44/44、`note-projection` → 334/334、`note-view` → 109/109、`workspace-split` → 328、`address-bridge` → 90、`notebook` → 261/261 均退出码 0；`node scripts/arch-snapshot.mjs` → `snapshot ok (routes=127 ... endpoints=107)`；`node scripts/check-routes.mjs` → 退出码 0；Host 与改动 client 文件 `node --check` 全 0。真实 c17 只读投影渲染出 41 个重载按钮且 `thm-cor-4` 有 1 个 `.katex-error`；其 prompt 4159 bytes（来源 1318 / guide 745），未写真实书库。
- 风险：未真机点击、未真实调用模型与截图；需重启后手测 c17 `thm-cor-4` 两个非法公式修好且图块/其他卡不动，并验证失败时旧卡保留、按钮恢复。重载与正在跑的整章任务不共享单飞，极端并发写同章仍可能后写覆盖先写；本模块只防调用期间 guide 变化。一行有多张 guide-card 不显示重载按钮；guide JSON >12KB 直接 413；旧 guide-derivation 不重生成、原样保留；Host 不做服务端 TeX 解析，KaTeX 报错只来自已渲染的页面；不返回 token 用量。
- 用户可见：长笔记里哪张卡写坏了，可以只点这张卡的「重载」，用最小上下文重写导读并修公式，图和其他卡片不受影响。

## T-20261215-20 · 编号「…的概念 / …的定义」段落成为定义地址，c17 §1 的「含参变量的积分」不再漏卡

- 入口：章节来源解析 `src/host/chapter-source.js`（`CONCEPT_DEFINITION` / `matchConceptDefinition` / `startConceptDefinition` / `parseLine` 第 8 步；`PARSER_VERSION` 6→7）；`buildNoteIndex`、`noteTaskPrompt`、`projectNoteMarkdown` 自动沿用既有地址链。
- 原因：c17 §1 第 1 页把定义写成带编号的叙述标题「`1. 含参变量的积分的概念. 含参变量的积分是形如 …`」，没有「定义 N」字样。旧解析只认 `定义 N`，该行在 `openTheorem=null` 时被静默丢掉，`source` 里 p1 没有任何 def 地址；而笔记投影只枚举 source 已有地址，模型没有可写地址，所以「概念」里缺定义。现识别「单级编号 + 1–30 字术语 + 的概念/的定义（可带如下）+ 句号/冒号/空白/行尾」这种 run-in 定义，产出未编号 `def` 地址（c17 为 `def-s1-n1`，标题「含参变量的积分」，第 1 页），并在解析完前保留跨页的「· 336 ·」页码栏不计入定义正文。规则由 `CONCEPT_PROSE` 与既有习题/证明/标题分支防护，普通编号段落、句中出现「…的概念/定义」、习题/证明编号与无标记章不会改变；`PARSER_VERSION` 升到 7 后旧缓存记录下次请求自动重建（不改 schema、不新增字段；不写真实书库缓存）。
- 契约：无新字段/路由/事件/存储键。沿用既有 `source.theorems` 与未编号定义 `def-s<section>-n<i>` 约定；旧章节输出除 c17 新增 1 条定义外逐条不变（真实 60 章只读扫描仅 c17 命中）。
- 验证：`node --check src/host/chapter-source.js` → 退出码 0；`node test/chapter-source.test.mjs` → 154/154、退出码 0；`node test/chapter-source-concept-defs.test.mjs` → 13/13、退出码 0（新增，覆盖 note index → §1 页窗 → 生成提示地址行 → 投影 → source 存储往返）；`node test/chapter-source-route.test.mjs` → 47/47；`node test/chapter-index.test.mjs` → 18/18；`note-task` 313/313、`note-cards` 271/271、`note-projection` 334/334、`note-html` 121/121、`note-preview` 44/44、`chapter-open` 32、`chapter-prefix` 60/60、`address` 78/78、`address-jump` 40/40、`exercise-page` 118、`reading-units` 19/19 全部退出码 0；`node scripts/check-routes.mjs` → 退出码 0。只读真实 c17 重建得到 157 条（旧 156 条逐字节一致，新增 `def-s1-n1`），`noteTaskPrompt` §1 索引包含 `def-s1-n1 | definition | 定义 含参变量的积分 | p.1`。
- 风险：属于词形启发式（带「的概念/定义」的编号短标题）；当前 60 章缓存文本只命中 c17 一处，但未做全量真书回归。c17 §2 还有一处无编号「`定义. …`」仍不被旧 `CN_LABEL` 识别，属既有、另行处理。旧笔记已有 43 张卡不会自动冒出定义卡，需重新生成或之后用单卡重载；c17 新 source 为下次请求自动重建。`test/client-build.test.mjs` 当时因另一并行单元正在重建 `client.js` 暂时失败，最终状态由集成 unittest 重跑确认。
- 用户可见：c17 §1「含参变量的积分」这个定义现在会进入笔记地址与生成提示，不再从概念区消失。
