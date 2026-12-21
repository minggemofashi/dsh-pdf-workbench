# CB-47 · 自由聊天解书本题另起独立习题 HTML，未写回章节习题（H69）

- **状态**：已修（H69）；新习题会话可走 canonical 答案围栏并自动写回多个分组；现有 c05 的 12 题已从独立 HTML 导入章节习题索引。需重启 DSH 后**新开/另起习题会话**验收。未调用真实模型或 OCR。
- **关联**：[章节习题](../features/exercises.md) · [CB-46 单题措辞](CB-46-single-selected-question-read-as-five-problems.md) · [CB-39 切页回写](CB-39-parallel-exercise-solves-and-missing-first-tools.md)

## 现场

- 用户截图（《概率论习题集》c05 第五章）：聊天中手动输入
  `完成5.1节：1，2；5.3节：2；5.4节：1，2，3；5.5节：1；5.3节：3，4，5；5.4节：4，5`。
  模型回复“已按指定顺序整理并交付 12 道题的题干与完整解答”，并给出独立产物
  `产物/概率论习题集/c05/概率论习题集 第五章 习题五 解答.html`（另有同名 `.md`）。
- 只读核对 canonical `.pdfdesk/exercises/概率论习题集/c05/index.json`：
  - 索引本身完整：**5 组、35 题**（习题一 5 / 习题二 5 / 习题三 6 / 习题四 5 / 习题五 14），这 12 个题号地址全部存在；
  - 修复前 **answers=0、meta=0**，`legacy.unmapped` 记录独立产物 `概率论习题集 第五章 习题五 解答`（`prf:no-anchors`），说明独立 HTML 没有被 canonical 导入；
  - 会话日志 `session-5f0e0680-…` 的用户消息是自由文本，没有 `exercise-solve` 的 `exercises/group`，故没有 `pendingAnswerWrites` / 自动写回目标；模型的 reasoning 也明确按 `exerciseContract`“默认 HTML”调了 `article_pdf`。
- 所以不是书本题目没进索引，而是**自由聊天路径没有进入章节习题的自动写回链路**。

## 根因

1. `exerciseContract` 的默认交付仍是“写 Markdown 后 `article_pdf({format:'html', layout:'handout'})`”；旧选题面板/章节页的 `exercise-solve` 有明确的 `pdfdesk-solutions` 协议，但普通用户输入没有，模型自然另起 HTML。
2. 旧的 `pdfdesk-solutions` 自动写回只在有 `autoCard`（picker 目标）或「收入习题页」重试时触发（`pane.js` 的 exercise-solution 分支），自由聊天回答没有 target，也没有走 canonical 写入。
3. 习题分支创建时只在已有 `.pdfdesk/source` 的情况下追加 `习题地址索引`；如果用户先开聊、后开章节习题页（c05 正是：会话 23:30 建，习题页 23:33 才 ensure），分支里没有地址表，模型无法把“5.1节第2题”对应到 `thm-exr-2-s5.1`。旧索引行也只有题号没有组标题，不同小节的“1、2”会重复。
4. `chapter-exercises/answers` 是**按组**写（必须给一个地址来定位组），自由聊天一次可能跨 4 个组；客户端必须按规范索引把围栏拆成每组一次、顺序写，避免并发写同一个 `index.json`。

## 修复与防回归

### 1) 模型分流（`src/client/shared/locale.js` 的 zh/en `exerciseContract`）
- 开头新增高优先级分流：用户要求解答/完成**书里已有题**（选题面板的“帮我解答一下…”或聊天里按节号/题号点名）时，**不要调用 `article_pdf`、不要写独立 HTML/文件**，完整解答只放在 `pdfdesk-solutions` 围栏，每题前 `<!-- 地址：thm-exr-… -->`；可见回答只写“第…题已做完：”及每题一句在问什么。
- 地址必须按系统「习题地址索引」题号逐字复制；找不到就不猜不编、说明缺索引。允许附 `pdfdesk-exercise-meta`，但只覆盖实际解答的地址，不得为元数据多解题。
- 明确“这一分流优先于默认输出（读者设置）的 HTML 要求”；只有用户明确要 HTML 习题页/讲义或【来自笔记 · 习题】按钮请求才继续 `article_pdf`。

### 2) 新习题会话自带分组地址（`src/host/base-session.js`、`routes/chapter.js`）
- `exerciseAddressIndex` 在每题行前增加 `【题组】习题一 · 5.1 随机变量的特征函数` 这样的组标题（用 `exerciseGroupsOf` 的 canonical 归属；章首合成节仍显示 `【题组】章首练习 · 练习题`），重复题号不再混。每题行仍是原来的 `- 题号 · thm-exr-… · pN · 标题`，group heading 不计入 `- ` 行。
- 索引抬头同时说明：解答已有题用 `pdfdesk-solutions` 地址、明确要 HTML 才用 `article_pdf`。
- `routes/chapter.js` 抽出 `currentChapterSource(library, match, pdfPath, force)`（读/按 provider、parserVersion、mtime 重建、保留 blocked-OCR 的旧 source 语义），`GET /chapter-source` 改走它；`POST /base-session` 的 exercise 分支若 stored source 缺失或 parser 过期，就用同一路径从已准备文本/OCR 建出 canonical source 后再追加索引。这样即使先开聊后开章节习题页，也能拿到 canonical 地址。

### 3) 自由聊天解法的 automatic canonical 写回（`src/client/features/chat/{solutions,pane}.js`）
- `solutions.js` 新增纯函数 `solutionsAddressesOf(text)`（从围栏注释按顺序抽取、去重、校验地址形状）与 `canonicalSolutionTargets(index, addresses)`（地址→所属 group，每组选一个目标地址）。
- `pane.js` 新增 `postCanonicalSolutionsForAnswer(bookId, code, body, catalog)`：先 `GET chapter-exercises/index`，再按已解析的 groups **顺序** `POST chapter-exercises/answers`（每组用该组一个地址定位；完整围栏交给 Host 过滤，catalog 随行），成功后广播 `CHAPTER_EXERCISES_CHANGED_EVENT`。
- 新增一个组件 effect：习题槽结算的回答若带 `pdfdesk-solutions` 围栏且不是 picker 目标已处理的答案，就自动调用上述写回，并刷新 note/artifact。`handledSolutionAnswers` 用 `session|message` 标记 picker 路径已经写过的消息，避免双写；模块级 `manualSolutionAnswersSeen` 记录每个会话已检查到哪条回答，进入会话时以已有最后一条为基线不重放旧围栏，切换页签（组件卸载）后仍能补写期间新结算的回答。原有 picker 的新会话/旧 sidecar 双写路线不变。

### 4) 当前 c05 的 12 道题补进章节习题页（用户确认“一起补进”）
- 用官方 `writeChapterQuiz` 修改 `.pdfdesk/exercises/概率论习题集/c05/index.json`；导入前备份到 `E:\插件开发\.dsh-scratch\h69-c05-index-before-1797868738666.json`。
- 从既有独立产物 `.md` 的 12 个 `## 5.x.y 短标题` 中解析题号、短标题、题干星标和 `::: prf` 解答；严格映射到既有 canonical 地址（不是按顺序猜）：
  - 习题一：5.1.1 `thm-exr-1`，5.1.2 `thm-exr-2`；
  - 习题三：5.3.2–5.3.5 `thm-exr-2-s5.3`…`thm-exr-5-s5.3`；
  - 习题四：5.4.1–5.4.5 `thm-exr-1-s5.4`…`thm-exr-5-s5.4`；
  - 习题五：5.5.1 `thm-exr-1-s5.5`。
- 写入后 canonical 索引：`answers=12`、`meta=12`，各组命中为 习题一 2/5、习题二 0/5、习题三 4/6、习题四 5/5、习题五 1/14；用官方 `buildChapterQuizIndex({source, previous})` 再跑一遍仍为 answers=12、meta=12（canonical 答案不会被旧 source/legacy 重建吞掉）。
- 独立 HTML 产物保留未删（没有用户授权删除）。5 个分组/35 道题的索引本来就在；真正缺的是答案归属。

## 验证

- `node --check`：`base-session.js`、`routes/chapter.js`、`locale.js`、`solutions.js`、`pane.js`、`client.js` 均 exit0。
- `test/seed-exercise-addresses.test.mjs`：**23**（新增：组标题、URL/围栏协议抬头、无 stored source 的练习分支先建 source 再带索引）。
- `test/chapter-source-route.test.mjs`：**48/48**；`test/chapter-source.test.mjs`：**174/174**。
- `test/chat-card.test.mjs`：**340**（zh/en contract 都要求 canonical 围栏、保留明确 HTML 例外）；`test/chat-act-queue.test.mjs`：**66**（地址提取、跨组目标、pane 接线）；`test/article-exercise-default.test.mjs`：**57**。
- `test/note-task.test.mjs` **382/382**、`prefix-append-renewal` **27/27**、`ocr-prefix` **39/39**、`branch-brief` **94**；`client-build` **16**；`node scripts/build-client.mjs --out client.js` exit0（3207.5 KB）。
- 真实 c05：导入脚本 exit0，canonical 索引读取确认 5 组/35 题/12 answers/12 meta；`renderChapterExerciseHtml` 用该索引生成成功（未替换真实缓存页；下次打开由 Host ensure 重建）。
- 未调用真实模型/OCR，未完成真实 UI 新会话手测；未跑全量测试。

## 风险/未覆盖

- **必须重启 DSH** 载入新 Host 与新 `client.js`。已存在的 c05 习题会话是旧分支：它没有新分流/新地址索引（`session-5f0e0680` 建在习题页之前），继续在里面问仍可能走旧 HTML 行为；请点“另起”或新建习题会话，再输入同样的题号清单。旧请求不会自动重写。
- 自由聊天跨组写回通过 `GET chapter-exercises/index` 后每组顺序 POST 实现；如果章节习题索引因 OCR 门控不可用，客户端只记 console warn、不写，模型回答仍应该可见但不会进章节习题页。退化的错误提示路径未在真实 UI 手测。
- 只对 `pdfdesk-solutions` 围栏的地址标记自动写回；模型若不遵守新分流仍调用 `article_pdf`（如旧会话），不会自动把独立 HTML 导入（本次 c05 是一次性数据导入，不是通用 HTML 解析器）。
- 组标题/地址索引的 `200 题/4000 字` cap 未改；极长章可能只列前一部分，模型不得猜未列地址。**H70 已补**：题面明细截断后仍用 `【仅地址补全】` 给出全部剩余地址（见 [CB-48](CB-48-exercise-address-index-truncation.md)），不再让模型把后半章题当成不存在。
