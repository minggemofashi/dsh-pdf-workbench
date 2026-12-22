# 功能卡 · 章节习题（总览、按节、单题、写回、打印）

- **状态**：2026-12-22 H71 后；H14 深色适配、H15 拆解对齐、H22 `＋ → 章节习题`、H24 canonical 按节页导出 PDF、H37 OCR 缺页门控/补识别与习题分组解析、H38 自动收起稳定布局/习题滚动重试、H51 无地址作业解答的只读星图样式、H52 无地址作业的题干指纹本地地址 / 三种拆解 / 问 AI、H53 兼容粗体+空格的「习 题」和「练习题」抬头、H60 修复重复/带名习题抬头与「复习题」节（parser 12）、H67 章首无编号练习题独立成组（parser 13）、H68 单题/多题“第 N 题”措辞消歧、H69 自由聊天书内题默认写回章节习题、H70 地址索引题面截断后仍给全地址、H71 自由聊天强制元数据、H81 只复用本页面新建的空白习题会话（CB-50）在此文档统一描述。
- **先看入口**：[功能实现路径](../feature-paths.md)；详细拆解链看 [拆解任务](scaffold-task.md)。

## 两条数据来源（最重要）

```
A. 旧产物 legacy
   <库>/产物/<书>/<章>/<…>解答.md
     + .addresses.json / .solutions.json / .scaffold.json / .catalog.json
   → /pdfdesk/artifact-html?book&code&name&theme（routes/artifacts.js）
   → ArtifactHtmlStage
   → renderExerciseBankHtml(markdown, options 含 pageStem=…) → 同一套题库页面/脚本
   pageStem 非空：旧动作写 .solutions.json/.scaffold.json 等 sidecar；产物 HTML 缓存 meta 由 routes/artifacts.js 管理。

B. 章级 canonical（章总览 + 自动生成的按节页）
   <库>/.pdfdesk/exercises/<书>/<章>/index.json（来源：章 source 的习题记录 + 合并 legacy 答案/元数据/scaffolds）
   → chapter-exercise-home.js：
        renderChapterExerciseHtml → chapter.html（.cx-home 星系总览）
        renderChapterSectionHtml → sections/section-NN.html（每节一个旧题库页面）
   → /pdfdesk/chapter-exercises?book&code[&section][&theme]（routes/notes.js + chapter-exercise-service.js）
   → ArtifactHtmlStage
   pageStem 为空；bank-data 带 canonicalSolve:true / canonicalSectionId / canonicalExercises；回写 index.json。
```

**规则**：题库界面与脚本只有一套（`exercise-bank.js` + `exercise-bank-assets.js`）；动作必须两条来源都跑通，或明确说明该动作只支持哪一条。不要把 canonical 当 legacy 去找 `产物/` Markdown。章节习题源遵守与笔记相同的 OCR 质量门：`prepared.code==='no-ocr'` 时不渲染旧索引，改显示 OCR 缺口说明与缺页数；源解析用习题抬头印刷的节号绑定所属分节（`exr.sectionId` 可选字段），不按页眉猜。`PARSER_VERSION 13`（H67，[CB-45](../cases/CB-45-opening-exercises-folded-into-first-section.md)）：若章首在第一个编号节之前出现无编号「练习题」，`startExerciseBlock` 会先建稳定合成节 `OPENING_EXERCISE_SECTION_ID='s-opening-exercises'`（标题保留印刷抬头；无新存储 schema/字段），`skeletonExerciseLabelOf` 把该组命名为「章首练习」，避免按页 fallback 把它并进 6.1 的 11 题大组；6.1 仍叫习题一，不重排，`exerciseLabelFromStem` 能配对该合成标签。parser 13 自动重建旧 source/index。`PARSER_VERSION 12`（H60，[CB-40](../cases/CB-40-exercise-heading-noise-and-review-sections.md)）在 H53（[CB-34](../cases/CB-34-ocr-exercise-heading-variants.md)）的去装饰/合并「习 题」基础上：习题抬头（`compactExerciseLabel` / `isExerciseBlockHeading`）不再被当页眉噪声删掉，且接受「复习题 / 思考题 / 总习题 / 综合练习题 / 课后练习 / 期末复习题」等带名形式；节标题本身以这些词结尾（如「7.6 第七章复习题」）会在 `startSection` 后直接进入习题模式；页顶带 `§` 的下一节页眉若同页下方出现同一编号标题（忽略 `§`/空格），`sameNumberedSectionHeading` 只把页顶副本判为噪声，上一节溢出的练习题仍归上一节。独立「单元测试题/测试题」卷和「习题课」标题不自动当习题列表（避免把考试大纲编号当题）。真实 37 份缓存 OCR 中 5 份《概率论》章节按 v12 改善，c07 从 4 组 19 题恢复为 6 组 38 题；v13 对真实《概率论习题集》c06 OCR 只读重解析确认 4 组 37 题（章首 6 / 6.1 5 / 6.2 6 / 6.3 20）。

**每次「生成解答」独立新会话，离屏也回写（H58 / [CB-39](../cases/CB-39-parallel-exercise-solves-and-missing-first-tools.md)）**：同一个习题会话只承接第一份求解；已有历史、正在跑、正在发送或已有排队求解时，新提交用 `prefix.create('session', exerciseSlot, { fresh:true, wait:true })` 排在上一个自动创建之后，等独立分支 id 返回再发送。`exerciseActNeedsFreshSession` 决定是否新开，`useChatPrefix` 的串行队列不丢显式请求；`pane.js` 离开运行中的会话时由 `createAwaySolutionWriteController` retain 并等其新 durable 回答，有 `pdfdesk-solutions` 围栏即 `postExerciseSolutions` 双写并广播 `CHAPTER_EXERCISES_CHANGED_EVENT`，无围栏留给返回后的「收入习题页」。不会再向正在执行的旧会话 `queue` 第二轮。Host `/base-session` 的新分支在 `agents.create` 前绑定 chapter pending，所以首问即使早到也第一步就有 `article_pdf`/`pdf_text`，不会先用 cua 翻 60 秒目录。**H81 / [CB-50](../cases/CB-50-old-exercise-sessions-reused-when-view-empty.md) 补充**：这里说的“空白”只指本页面明确自动创建（前缀就绪后）或用户显式「另起/新建会话」得到、且尚未被任何消息用过的会话——`pane.js` 模块级 `reusableBlankSessions` 在这些创建路径拿到 id 时记入，`session.prompt` 被接受即移除；旧会话/来历不明会话即使当前 `view.messages` 为空（event window 未加载）也必须新开，判定不作 `hasMore`/`lastTurnEndSeq` 的普通历史推断（seeded 分支可能自带隐藏章节前缀历史）。需重启 Host + 客户端。

**解题首句与元数据范围（H68 / [CB-46](../cases/CB-46-single-selected-question-read-as-five-problems.md)）**：`pane.js::exerciseSolveAskLine` 有 scope 时统一写 `<组名>的第 <题号> 题`（单题如「章首练习的第 5 题」，多题如「习题一的第 1、3 题」），不再写可能有“5 道题”歧义的「的 5 题」；`done` 首句从同一句派生。`pdfdesk-exercise-meta` 仍覆盖整组地址，但明确“只用于星图元数据，不是本次解题范围；只解「地址」行列出的题”，避免模型把元数据组当成解题清单。选中的答案/产物仍走原来的自动回写；`client.js` 已重建，重启后生效。

**自由聊天书内题默认写回（H69 / [CB-47](../cases/CB-47-freeform-exercise-solve-created-standalone-html.md)）**：习题会话的系统合同优先分流“用户点名的书内已有题”到 `pdfdesk-solutions`（每题 `<!-- 地址：thm-exr-… -->`），除非用户明确要 HTML 习题页/讲义或消息以【来自笔记 · 习题】开头，否则不调 `article_pdf`、不另起独立 HTML；该分流优先于默认输出设置。`pdfdesk-exercise-meta` 只能覆盖实际解答的地址。分支创建时如尚未生成 canonical source，`routes/chapter.js` 用与 `/chapter-source` 同一套 `currentChapterSource` 从已准备文本/OCR 建 source，再把带 `【题组】` 标题的 `习题地址索引` 追加到章文本/扫描地图；地址索引抬头同时指向 `pdfdesk-solutions` 与明确 HTML 时的 `article_pdf`。`pane.js` 对无 picker 目标的习题回答新增通用 effect：`solutionsAddressesOf` 取地址 → `GET /chapter-exercises/index` → `canonicalSolutionTargets` 按组选目标地址 → 顺序 `POST /chapter-exercises/answers`；picker 已处理的消息用 `session|message` 记账避免双写，打开旧会话只以原最后回答为基线不重放。现有 c05 的 12 道独立 HTML 解答已按 5.1.1–5.5.1 题号写入 canonical `answers/meta`（备份 `E:\插件开发\.dsh-scratch\h69-c05-index-before-1797868738666.json`），原 HTML 保留。修复后须重启 DSH 并**另起/新开习题会话**；旧 c05 会话仍带旧合同、无地址索引。验证：`seed-exercise-addresses` 23、`chapter-source-route` 48、`chapter-source` 174、`chat-card` 340、`chat-act-queue` 66、`note-task` 382、`client-build` 16。

**地址索引题面明细截断但地址完整（H70 / [CB-48](../cases/CB-48-exercise-address-index-truncation.md)）**：`base-session.js::exerciseAddressIndex` 只把带短题面的 detail 行限制在 200 行/4000 字，避免整章数百题挤掉章节正文；从预算放不下的第一题起，剩余行全部放进 `【仅地址补全】`，按 `exerciseGroupsOf` 的组写成 `- 组名：题号=地址；…`。抬头说明题面明细被截断时以该区的 `题号=地址` 为准；补全区明确“这些题都在书里、也都有地址，不得说它们未见于习题地址索引”；尾句说“上面题面明细 N 题，剩余 M 题只列地址；全部地址都已给出”，N 只计明细行，不再把 `【题组】` 标题当题。这样 c04（57 题）虽只列前 39 条明细，仍完整给出 4.6 第 16–33 题地址，模型不会再把第 17/18/21/23/30/33 题说成没有索引。该索引在分支创建时由 Host 生成，既有会话的系统段不会自动改写：重启 DSH 后需另起/新开习题会话。验证：真实 c04 57 个 exr 地址全部出现；`seed-exercise-addresses` **27**、`chapter-source-route` **48/48**、`prefix-append-renewal` **27/27**、`note-task` **382/382**。

**自由聊天必须返回题目元数据（H71 / [CB-49](../cases/CB-49-free-chat-exercise-missing-metadata.md)）**：H69 的“如要附”改为必出：不走 HTML 流程时，free-chat 的解答围栏之后必须加一个独立的 `pdfdesk-exercise-meta` 围栏（单行 JSON 数组，每个实际解答地址一项，字段 `address/shortTitle/stars/tags`：shortTitle ≤20 汉字、stars 1–5、tags 1–3 个每个 ≤12 字），不写摘要字段（Host `normalizeCatalogItem` 按 tags 生成 summary/summaryTemplate），不得漏地址或编造列表外地址。覆盖范围按用户裁定仍为**本次实际解答的地址**；若消息另有 picker 的「这次元数据要覆盖整组的全部地址：…」清单，以其为准，picker 仍补整组。客户端 `pane.js` 既有的 `extractExerciseMetaFence`/`postCanonicalSolutionsForAnswer` 会把 catalog 随 canonical answers 写回，Host 校验后合并，无需新接口。用户另裁定当前 c04 只补已解 17 题（备份 `E:\插件开发\.dsh-scratch\h71-c04-index-before-1797870871204.json`；写后 answers=17/meta=17，未解 40 题仍待生成）；补入数据经 `renderChapterSectionHtml` 只读验证可显示短标题与摘要。验证：`chat-card` **342**、`chat-pane` **432**、`article-exercise-default` **57**、`client-build` **16**、`client.js` 3208.7 KB；重启 DSH 后需另起/新开习题会话验收。

**无地址的 AI 作业解答（H51→H52）**：由附件/图片让 AI 写的「作业N 习题十三 解答」没有 `.addresses.json`，也未必在 canonical `index.json` 的分组里。若 stem 含 `习题N`、`headingAnchors` 为空且每个 `##` 同时有非空 `::: stmt` 和 `::: prf`，`routes/artifacts.js` 用 `homeworkAnchorsOf` 为每题生成 **`hw-<16位hex>` 题干指纹地址**（归一化 `::: stmt` 正文 + 同文重复序号取 SHA-256 前 16 位；不含标题/证明/顺序/mtime），照走 `renderExerciseBankHtml`（新星图+单题壳），`kind:'bank'` 沿用打印/导出。作业页的显示能力用 `capabilities` 细粒度控制：`asking:true`（问 AI，只进未发送草稿）、`scaffold:true`（同逻辑/按逻辑/自动）、`solve:false`（无生成解答）、`openNote:false`（无在笔记中查看）；有真实地址的 canonical / 旧题库不传 capabilities，走原 `readOnly` 默认，HTML 与共享脚本字节不变。拆解结果写作业自己的 `<stem>.homework.json`（format 1，按 `hw` 地址 + mode 存 steps/updatedAt），`/exercise-scaffold-task` 的 start 带可选 `homework:true` 走 `homeworkTargetOf` → `writeHomeworkScaffoldResult`，复用同一任务服务/过程窗，不写 canonical index、不碰 `.addresses.json`/`.scaffold.json`/md；`bankScriptFor(true)` 只为作业页派生 `homework:true` act 标记与 `address` 视图恢复。`HTML_RENDERER_VERSION / CHAPTER_BANK_RENDERER_VERSION` 当前 **36 / 16**（H57 章习题空态/缺口页；H52 的 artifact/canonical 方案不变）；详见 [CB-33](../cases/CB-33-homework-answer-old-handout-style.md)。

## 用户入口（含 H22 `＋` 菜单）

- 章节页 `ChapterEntries` 的「章节习题」按钮 → 打开保留 tab `{kind:'html', name:TEXTBOOK_EXERCISES_TAB}`（`TEXTBOOK_EXERCISES_LABEL` = 章节习题）。
- **100% 主栏** `＋` 菜单新增「章节习题」行（顺序：聊天 → 章节习题 → 白纸）；`TabAddMenu` 的 `onOpenTextbook` → `app/panes/reader.js` `openTextbookFromPlus` → `chapterOpenActions(live, key, reservedTab)`，显示为主栏单栏 active tab。
- **分栏 pane** 的 `＋` 菜单（`PaneAddMenu`）在开始聊天后新增「章节习题」行；点哪个 pane 的 `＋` 就在哪个 pane 打开保留 tab，保持分栏不变；当前 pane 已显示章节习题时该行隐藏（`exerciseActive`）。两处入口共用同一保留 tab 与 one-copy 规则，不新增页面/路由/数据。
- 测试：`chapter-exercise-plus.test.mjs` 12 checks、`chapter-exercise-gating` 29 checks；菜单契约详见 [阅读器与工作台](reading-workspace.md) 的 `＋` 菜单一节，本轮完整改动记录在 `docs/changes/next.md` H22。

## 关键文件/函数

| 层 | 位置与职责 |
| --- | --- |
| 章总览/按节生成 | `src/host/chapter-exercise-home.js`：`renderChapterExerciseHtml`（只渲染星系总览/计数，不含题干答案；`ocrBlocked:{pages,coverage,review}` 时只渲染缺口说明 + `data-cx-reocr` 补识别按钮，不显示部分旧组）、`renderChapterSectionHtml`（生成一节旧题库 HTML，传 `theme`、`canonicalSolve:true`、`canonicalSectionId`、`scaffolds`、`backHref`；`print:'all'` 时同源生成静态打印页），`CHAPTER_BANK_RENDERER_VERSION` 当前 **16**（H57：无 OCR sidecar 的 `no-ocr` 也拦下，损坏原生层给出 `data-cx-open-note-prep` 提示；≤860px 空态卡进文档流，见 [CB-38](../cases/CB-38-damaged-native-text-and-empty-chapter-layout.md)） |
| 总览专属资产 | `src/host/chapter-exercise-assets.js`（`--tb-*`、`.cx-*` 星图，含暗色）、`chapter-exercise-home-assets.js`（分页/恢复视图/`data-cx-reocr` 补识别/`refresh-bank` 重载小脚本；0 个星系时仍绑定空态按钮）；章总览用 `--tb-*`，旧题库用 `--bk-*` |
| 旧题库渲染 | `src/host/exercise-bank.js` `renderExerciseBankHtml(markdown, options)`：Star-map home + 单题页；`options.theme`（H14 起）写 `<html lang="zh" data-theme="…">`；`scaffolds` 从 index/sidecar 传入；`capabilities:{asking,scaffold,solve,openNote}`（H52）与 `homework:true`；canonical HTML 数据在 `bank-data` JSON |
| 旧题库脚本/样式 | `src/host/exercise-bank-assets.js` `BANK_CSS`、`BANK_SCRIPT`：星图/悬赏单/单题 tab/显示解答/打印/导出/问 AI/拆解请求与重生成（H15）；`bankScriptFor(true)` 只为无地址作业页派生 `homework:true` 与 `address` 恢复两行，默认 `BANK_SCRIPT` 逐字不变 |
| 数据结构/合并 | `src/host/exercise-quiz.js`：`buildChapterQuizIndex`、`chapterQuizHash`、`writeChapterQuiz`、`readChapterQuiz`；`scaffoldEntryOf` 保留 canonical origin/updatedAt；merge：answers canonical 优先，scaffolds 按 mode canonical previous 优先于 legacy，非 canonical previous 只补缺；`QUIZ_INDEX_VERSION=1` 未变 |
| canonical 服务 | `src/host/chapter-exercise-service.js`：按 `indexHash + renderer + theme + titles` 缓存 `chapter.html` / `sections/*.html`；meta `bank.meta.json`；原子写+锁+hash校验；`CHAPTER_BANK_RENDERER_VERSION` 升后自动重建 |
| 路由 | `routes/notes.js`：`/chapter-exercises`（OCR `no-ocr` 时不展示旧索引，返回同一主题的缺口页与补识别入口）、`/chapter-exercises/index`、`/chapter-exercises/answers`（canonical 答案写回并重建 light 缓存）、`/exercise-scaffold-task`（拆解任务；H52 start 可带 `homework:true` 走作业 sidecar 分支）；`routes/artifacts.js`：`/artifact-html`（旧产物页，按 theme 响应盖章；meta 可选带 `homework` 身份）、`/artifact-pdf`（导出 PDF）；`HTML_RENDERER_VERSION` 当前 **36** |
| 客户端 | `src/client/app/panes/reader.js`（`startScaffoldTask`、`dispatchHtmlAction`、`isTextbookSolveAct`、`loadArtifacts`、`markArtifactWritten`；re-ocr/allow-ocr 后广播 `CHAPTER_EXERCISES_CHANGED_EVENT`）；`features/workspace/split.js` `ArtifactHtmlStage`/`refresh-bank` 监听；`features/workspace/html-view.js` view/scroll memory；`features/workspace/address-bridge.js` 读 act；`features/exercise/{scaffold-panel.js, exercise-picker.js}` |
| 主题 | `exercise-bank-assets.js` 暗色 `html[data-theme="dark"]` + `--bk-*` / `--tb-*`；`renderExerciseBankHtml`/`renderChapterExerciseHtml` 写入根属性；总览与按节页缓存独立 theme 维度 |

## 当前动作矩阵（改任何一项都逐条过）

| 动作 | 页面/脚本入口 | 父层/Host | 写回/结果 | 回归 |
| --- | --- | --- | --- | --- |
| 显示/收起解答 | `.bank-reveal`/tab `answer` | 页内 `paintTabs` | 无 | 解题/未解两态 |
| 生成解答 / 重新生成解答 | tab `answer` 的 `[data-bank-generate-answer]` → `exercise-solve`；canonical 额外 `exercises`、`group` | `reader.dispatchHtmlAction` → `isTextbookSolveAct` 时交 chat 直写 `/chapter-exercises/answers`；否则 `ExercisePicker` → 旧习题会话 | canonical 写 `index.answers[address]={body,updatedAt,origin:'canonical'}` 并重建；legacy 走旧 `exercise-page` + solutions sidecar | `chapter-answers.test.mjs`、`exercise-quiz-route.test.mjs` 等 |
| 问 AI 这道题 | `[data-bank-ask-ai]` → `ask-ai`（只带 address/label/prompt；可无 bookId/code）；H52 起无地址作业页也输出（address 为 `hw-…`） | `ArtifactHtmlStage` 补 chapter 身份 → `readActMessage` 允许缺省继承 → `reader` 拦截 → `askQuoteFromAct` → `addQuoteToChat` → `revealChatNow` | **不调用模型、不入队、不发消息、不写盘**，只把引用 chip 放入未发送答疑草稿 | `test/textbook-ask.test.mjs`、`act-bridge` |
| 同逻辑/按逻辑/自动拆解 | 空面板 `[data-bank-request-scaffold]` 或已有面板 `[data-bank-regenerate-scaffold]` → `scaffold-<mode>` act（canonical 带 `section`，重生成带 `regenerate:true`） | `address-bridge` → `reader.startScaffoldTask` → `/exercise-scaffold-task` → 隐藏会话任务服务 | 完成后写 canonical index `scaffolds[address][mode]`（legacy 还写 `.scaffold.json`），重载 iframe；详见 [拆解任务](scaffold-task.md) | `exercise-scaffold-task.test.mjs`、`chapter-exercise-route`43、`act-bridge`79、`prove-scaffold-ui`17、`feature-parity-guards`8 |
| 无地址作业的三种拆解（H52） | 同一组 `scaffold-<mode>` act，带 `address=hw-<16hex>`、`homework:true`、`link=pageStem` | `address-bridge` 只对 `scaffold*` 保留字面量 `homework:true` → `reader.startScaffoldTask`（`sameTarget` 含 homework、POST 带 `homework:true`）→ `/exercise-scaffold-task` 的 `homeworkTargetOf` → 同一隐藏会话任务服务；`publicTask` 可选回传 `homework:true` | 完成写 `<stem>.homework.json`（format 1，`(address, mode)` 合并；同文件队列串行），重载 iframe 仍停在原题原 tab；不写 canonical index / `.addresses.json` / `.scaffold.json` / md | `homework-scaffold`18、`artifact-html`130、`chapter-exercise-route`50、`exercise-scaffold-task`24、`act-bridge`82 |
| 自动选择 | `scaffold-auto` | 模型返回实际 same/steps；`scaffoldFromAnswer` 解析；`pendingAutoBefore` 使完成页自动切到对应 tab，不另存第三份 auto | 写对应 mode；不显示第三份 | `exercise-scaffold-task`、`exercise-bank` |
| 星球/快捷符/悬赏单 | `.bank-planet`、`.bank-shortcut`、`data-bank-investigate` | 页内状态：选择→悬赏单→开始调查；`data-bank-tab` 与 `data-bank-request-scaffold` | 无 | H 历史点击修复在 `chapter-exercise-bank.test`（`elementFromPoint`/真实点击另见测试） |
| 题内上一题/下一题/目录/从总览进入 | `[data-bank-jump]`、`[data-bank-prev/next]`、`.bank-toc...`、总览 `.cx-galaxy`/`.cx-shortcut` | 页内 `showQuestion/paintTabs`；总览链接 `?section=…[&theme=dark]` | 无；`html-view` 记忆 view+scroll；H4 修切屏记忆 | `chapter-exercise-bank.test`、`html-view.test`、`workspace-split` |
| 打印全部/本页 | `button[data-bank-print-all]` / `button[data-bank-print-current]` | `BANK_SCRIPT` → `window.print()`；`@media print` 强制白底 | 控制条隐藏，只打印正文；旧页面点击题干不触发（历史 bug） | `exercise-bank.test`、`chapter-exercise-bank.test`、`artifact-html` |
| 导出 PDF | `[data-bank-export-pdf]` → 父层 `pdfdesk:artifact-export-pdf`（canonical 带 `section`） | `ArtifactHtmlStage` → `/pdfdesk/artifact-pdf` 本机 Chromium：旧 `.md` 走 `renderArtifactHtml({print:'all'})`；canonical 节走 `readChapterQuiz` + `renderChapterSectionHtml(..., {print:'all'})` | 下载 PDF（文件名=书+章+节）；不改源/不依赖页面网络 | `artifact-html.test`、`exercise-bank.test`、`chapter-exercise-bank.test`、`workspace-split.test` |
| 返回章总览 / 主题 | `.bank-atlas-back`、`?theme=dark` | 普通 `<a href>`，dark 保留 theme，`reset=1` 回第一页；浅色省略 theme | 回总览 | `chapter-exercise-bank.test`、`prove-section-theme`28 |
| OCR 缺页 → 补识别 | 章总览缺口页 `[data-cx-reocr]`（带 `data-pages`）→ `pdfdesk:act action:'re-ocr'` | `address-bridge` 白名单已有 re-ocr → `reader` 轮询 `/chapter-ocr`；完成后广播 `CHAPTER_EXERCISES_CHANGED_EVENT` → `split.js` 发 `refresh-bank` → 页面 reload | 仅补列出的缺页，重建 source/index/chapter.html；不动旧产物 | `chapter-exercise-ocr-gate`4、`ocr`72、`act-bridge`、无头 Edge c06 点击 |

## 缓存/版本与主题（常踩）

- 改 `exercise-bank.js` 的 markup/脚本、`exercise-bank-assets.js` 的 CSS/JS、`chapter-exercise-home-assets.js` 或 `html-render.js` 的桥/公式预处理器 → 必须升 `HTML_RENDERER_VERSION`（`routes/artifacts.js`）和/或 `CHAPTER_BANK_RENDERER_VERSION`（`chapter-exercise-home.js`）。当前 **36 / 16**（2026-12-21 H57 升章习题渲染器：缺口页与窄屏空态；`.html.meta.json` 可选 `homework:{size,mtimeMs}` 参与 `/artifact-html` 缓存判定）。
- 主题根属性：`renderChapterExerciseHtml` 与 `renderExerciseBankHtml` 都会写 `<html lang="zh" data-theme="dark|light">`；旧产物页 `/artifact-html` 由 `stampHtmlTheme` 按每次响应 `?theme=` 覆盖（所以同一缓存可服务明暗）。
- canonical 按节缓存目录 `<库>/.pdfdesk/exercises/<书>/<章>/{index.json,chapter.html,bank.meta.json,sections/section-NN.html}`；不要手改/手删。真实库旧 `.md/.html` 产物不可因 canonical 任务被删除或重写。
- 服务端会保留旧产物 path；canonical 选择器来自当前章 source 的 `exerciseGroupsOf`；旧 `catalog.json` 的标题/星级的可信迁移规则见 [CB-09](../cases/CB-09-requirement-drift-and-data-migration.md)。

## 测试与浏览器证据（当前基线）

- `test/chapter-exercise-bank.test.mjs` 33：总览/按节、theme、scaffold 渲染/重生成按钮、脚本小节号、canonical 静态导出页与 section 消息。
- `test/chapter-exercise-ocr-gate.test.mjs` 4：flagged OCR 时不显示旧题组；缺口页列出缺页/按钮/深色/运行中禁用；脚本含 re-ocr 与 refresh-bank 且 0 星系仍绑定空态动作。
- `test/chapter-exercise-route.test.mjs` 50：真实 `createNoteRoutes`+fake 任务：主题、缓存、答案写回、canonical 拆解启动/写回/重生成/legacy 不覆盖/legacy sidecar；H52 无地址作业任务写 `<stem>.homework.json`、拒绝错地址/带 section、canonical index/旧 sidecar/地址/md 不变、重排+改证明后仍命中同址。
- `test/exercise-bank.test.mjs` 60：旧题库渲染、打印、问 AI、导出消息（canonical 带 section）等。
- `test/exercise-quiz.test.mjs` 101、`exercise-scaffold-task.test.mjs` 24、`act-bridge.test.mjs` 82。
- `.dsh-scratch/exercise-dark/prove-section-theme.mjs` 28/28：真实 c17 索引 × 1280/1600/1920 × 明/暗点击进入「习题三」+单题。
- `.dsh-scratch/exercise-parity/prove-scaffold-ui.mjs` 17/17：真实沙箱 iframe + 真鼠标，请求/查看过程/重生成/切 tab。
- H24：canonical 按节页导出走「页面带 `section` 的导出消息 → Host 读 `index.json` 生成静态打印页 → 本机 Edge」；真实 c04 `s-4.1` 经真实路由与无头 Edge 导出成功（339188 B / 10 页 / 有文本层，见 [CB-22](../cases/CB-22-canonical-exercise-export-name.md)）。
- H37：真实 c06 补 OCR 后 `chapter-source` 160、`note-projection`343、`chapter-exercise-ocr-gate`4、`chapter-exercise-bank`33、`chapter-exercise-route`43、`artifact-html`128、`client-build`16 全过；无头 Edge `.dsh-scratch/c06-exercise-check.mjs` **14/14**（1280/1600/1920×明暗、真点击 re-ocr act）。见 [CB-29](../cases/CB-29-ocr-exercise-groups-and-stale-index.md)。
- 以上都是源码/fixture/真实数据+独立浏览器；**真机最终确认需用户重启 DSH 后手测**（H15 未重启）。
- H51：`artifact-html`129（新增无地址作业答案上新版星图壳的断言）、`exercise-bank`60、`chapter-exercise-bank`33、`chrome-autohide`95 全过；真实 c19 4 行星/4 题、无地址动作按钮；无头 Edge 进第 1 题并点「显示解答」可展开真实证明；真实 DSH 需重启 Host 后重开旧 artifact（renderer33→34 自动重渲染）。H44–H50 的 PDF 记录在 `next.md`/`todo.md`/CB-32，本次未触碰 PDF 代码。
- H52：`homework-scaffold` 18（题干指纹/重排/改证明/重复题干/独立 sidecar 解析与合并）、`artifact-html` 130（无地址页 → hw-… 地址、三 tab、问 AI、无 solve/open-note；写 `.homework.json` 后缓存失效并显示拆解）、`chapter-exercise-route` 50、`act-bridge` 82、`exercise-scaffold-task` 24、`exercise-bank` 60、`chapter-exercise-bank` 33、`chrome-autohide` 95、`client-build` 16、`node --check`、`build-client`（`client.js` 3,176.8 KB）/`build-host-ui` 全 0；真实 homework13 只读纯渲染 4 题 → 4×三拆解 tab、4 个问 AI、0 生成解答/在笔记按钮（不写真实库）。**未跑全量、未起无头浏览器、未调用真实模型**；真实 DSH 重启后任务请求/完成刷新/重启重开保留需用户手测。
