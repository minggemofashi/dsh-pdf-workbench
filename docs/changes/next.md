# 待发布批次（自 v1.8.0 起）

> 本文件记录 v1.8.0 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v1.8.0.md（2026-12-08）。

## T-20261208-01 · 导读从「一页地图」改成「章首 + 节笔记 + 拼接」

- 入口：导读会话（`src/client/shared/locale.js:1390` zh / `:2859` en，`guideContract`）；书库规范 `工具/规范/05_导读.md`
- 原因：用户要求按《PDF阅读插件-导读优化-过渡版方案-2026-12-08》改造。旧契约把导读限成「一页地图 + 3–5 个停靠点」，并写死「本章最多读 3 页…够画出地图就停」；而章节会话的 system 段本来就带整章原文（`src/host/base-session.js` `chapterSectionText`，上限 12 万字），这条自我限制让节笔记没料可写。新模型：按节盲写「定义 → 定理（陈述 → 在例子上走通 → 关键一步 + 条件清单）→ 缺口 → 页码」；章首负责结构 / 引入 / 记号约定；章笔记由各节整理后拼接派生。
- 契约：无结构变更——`guideContract` 键名不变，只改字符串值；不动路由、事件名、存储键、locale 键结构、`package.json`。
  - 删掉的旧文案：「本章最多读 3 页…够画出地图就停」「不要再读 规范/05_导读.md」「导语 → 三个入口 → 主线 3–5 个停靠点」「短导读 1 页 / 长导读 3–6 页」（末条在 05 里）。
  - 开头句不指向 05：`导读：节笔记（章级动作见 05）。` 旧稿写成「导读写法（照 规范/05）」，模型读第一行就会去读 05，`只写某一节时不该读 05` 这条验收证据会当场消失。
  - 路由句用能解析的完整相对路径：`先 read 书库里的 工具/规范/05_导读.md`。写成 `规范/05_导读.md` 会 read 失败，模型随后凭记忆做章首/拼接——比不做更糟。
  - 章首补了两件事：位置（本章产物目录下的「`<书名> 第X章 导读.md`」）和冷启动兜底（本章还没有章首时**按书上的记号自己定，不为此去读 05**）。兜底不写成「先按 05 补一份」，理由同上。
  - 措辞：`整理与拼接由 Host 做` → `整理与拼接另开章级动作做`（Host 不做拼接；防止写单节时顺手去拼）。
  - 排版守卫（不手写 `.tex`/`.typ`、不生成预览图改版式、引擎由 Host 决定）不在契约里重复，已由 `article_pdf` 工具说明覆盖（`src/host/article-tool.js:339`）。**观察项**：S2 里任一次导读会话出现写 tex / 跑 xelatex / 出预览图，就加回「只交 Markdown，版式交给 article_pdf」。
- `05_导读.md` 重写为四段：开头一句「本文件是章级动作的完整流程，单节笔记不用读；章级动作只在导读会话里执行」+ 章首 / 轻整理 / 拼接。旧的自检表（3–5 个停靠点）、「引入的标准（视频/杂志级）」、「改写对照」随旧模型删除。
- `00_共同约定.md:78` 一起收掉（同一条「导读模型已变」的尾巴）：原句「导读默认出 PDF（版式同 04，结构见 `05_导读.md`）；短导读可以只在对话里」→「导读默认出 PDF（版式同 04）；节笔记的结构在会话契约里，章首/整理/拼接见 `05_导读.md`；不要只在对话里给。」
- **两份同步（关键）**：仓库源与书库运行副本 `D:\长期文件\数学文件拆分稿\工具\…` 已同步，SHA256 两两一致：
  - `05_导读.md`：两份均 `9BF0D811CA65860B7DD9500ED33F63BFFBF3B8D2E882484FC00D79068594E1DF`（改动前 `11C0CCDAF1376C65F9E8C830D2DAFC39A7CE26FE3589A6628246974964A68C0B`）。
  - `00_共同约定.md`：两份均 `4BF542DD7B9EF63FA476CC9C2F238ED8E89FD69074B35C3BEC2EFAE58506953E`（改动前 `00899BA277BF168F0E00FF644CA78D76C66388DC147E3E3309973BE2BC0BB475`）。
  - 书库那两份都不受 git 保护：只改仓库不同步书库，试跑读到的还是旧文，症状会伪装成「模型没按新流程做」。
- 验证：`node scripts\build-client.mjs --out client.js` → 0（client.js 1739.3 → 1740.4 KB）；`node --check client.js` / `index.js` / `src\host\**` → 0；`node test\client-build.test.mjs` → 0（16 条）；`node scripts\arch-snapshot.mjs` → 0（routes=113 zh=1468 en=1466 endpoints=97，键未变）；`node scripts\check-routes.mjs` → 0；`node .dsh-scratch\check-keys.mjs` → 0（missing zh/en: none）。
- 未覆盖（待用户手测）：① 只说「3.2 节」→ **工具记录里没有** read 05，直接出节笔记；② 说「做章首」→ 先 read 05、出章首；③ 说「整理并拼接」→ 先 read 05、出章笔记。需在 `pdfdev` 档 + 真书上跑，且 `client.js` 改动要重启该实例才生效。
- 回退：本单元就是一个 commit（`feat(guide): 导读改为章首 + 节笔记 + 拼接（S1）`，含 5 个文件），`git revert` 它即可整块回退；纯文案 + 纯规范文本，无数据/schema 影响；已生成的产物 PDF/MD 不动，不覆盖旧导读。
- 用户可见：导读不再是一页地图，而是按节写的复习笔记——定义、定理陈述、具体例子、关键一步与条件清单、缺口、页码；章末可拼成一份章笔记。

## T-20261208-02 · 导读会话带上读者当前页（S2 前置）

- 入口：导读会话 seed（`src/client/features/questions/inject.js` 的 `mode === 'guide'` 分支）；`guideContract`（`src/client/shared/locale.js:1390` zh / `:2859` en）
- 原因：契约第一条是「默认写读者此刻所在的一节」，而 `inject.js` 里「当前页不注入」是条有理由的旧决定（怕答疑会话盯着一屏、翻页就过期）。两者叠起来就是：第一次点「＋导读」直接发送时，模型既不知道你在哪一页、也不会问——这个「默认」是假的。三条手测都点名了节号，所以测不出来。
- 契约：**未新增 locale 键**，沿用 `inject.js` 里其它 seed 行的内联中文，locale 键结构未动（zh=1468 / en=1466）。只给 `guideContract` 补半句：有「读者此刻在第 N 页」就据此定位；没有这句（不是在阅读器里开的会话）先问一句是哪一节。en 同步。
- 行为：**只有导读模式**多一行，
  `读者此刻在第 87 页（PDF 物理页；这是本次会话创建时的位置）：按它定位读者所在的一节，不要反问读者在哪一页。`
  - page 取 `create.js` 里的 `position.page`（读者停在同一章时才有值）；`null` / `NaN` / `0` 都不出这一行。
  - 答疑、习题、普通会话一条都不多——原来那条决定不变，只是给导读开了口子：这是「创建时的范围」，不是「活光标」。
- 验证：`node test\seed-guide-page.test.mjs` → 0（12 条：只在导读出现 / 只出现一次 / 三种模式没有 / 三种坏 page 不出行 / 契约有兜底）；`node test\seed-attachments.test.mjs` → 0（7 条）；`node scripts\build-client.mjs` → 0（1741.0 KB）；`node test\client-build.test.mjs` → 0（16 条）；`node scripts\arch-snapshot.mjs` → 0（zh=1468 en=1466，键未变）；`check-routes` → 0；`client-modules` → 0（9 条）；`check-keys` → 0。
- 未覆盖：S2a–S2d 试跑（章首 / 三节 / 轻整理拼接 / 重做一节）需真机；本单元只保证 seed 里那行确实在、且只在导读模式出现。
- 回退：与 S1 分开的独立 commit，`git revert` 整块回退；不动数据、不迁移。

## T-20261208-03 · 已有 OCR 的章再「另起」不再弹询问（1.8.0 后修复）

- 入口：`src/host/routes/ocr.js` 的 `status` 分支、`test/ocr-route.test.mjs`（两条回归）。纯 Host 改动，`client.js` 不用重建。
- 原因：用户真机反馈——已经做过 OCR 的章，点「另起」建新会话时仍弹「要先 OCR 吗」。根因：`status` 只在内存任务为 `idle` 时才去读 sidecar；而内存里可能残留这个章上一次尝试的 `error` / `cancelled` 状态，于是一直报「没做过」。点「进行」时 `start` 又会命中有效 sidecar 直接返回 `cached`，所以既没扣费也没有报错，症状就成了「白弹一次窗」。
- 行为：`status` 只有在任务**正在跑**时才回报任务状态（进度优先）；其余任何状态都先看磁盘上的 sidecar，有效即答 `done/cached`。Host 重启后同样成立；PDF 换了（size/mtime 变）sidecar 失效，照旧重新问。
- 契约：无——`/pdfdesk/chapter-ocr` 的请求/响应字段与快照（routes=113 / endpoints=97 / localStorage=51）不变；未动 locale。
- 验证：`node test\ocr-route.test.mjs` → 0（**18** checks：新增「宿主重启（无内存任务）时 sidecar 仍答 done」「内存任务是 cancelled 时 sidecar 覆盖它」；原有 info / 页数上限 / 整本拒绝 / 405 / 404 不变）；`node test\ocr.test.mjs` → 0（41）；`node test\client-build.test.mjs` → 0；`client-modules` → 0；`node scripts\arch-snapshot.mjs` → 0；`check-routes` → 0；`node --check src\host\routes\ocr.js` → 0。
- 风险：某章只有旧的 `error` 任务且从未成功过（没有 sidecar），仍会每次询问——符合预期；正在跑的任务优先于旧 sidecar，`force` 重跑期间界面仍显示 running。
- 用户可见：做过 OCR 的章点「另起」不再弹窗；没做过 / 失败过的章照旧每次问。
- **CHANGELOG 草稿**：已经 OCR 过的章节，新建会话时不会再问一次（此前内存里残留的失败/取消状态会让它误判成没做过）。

## T-20261208-03 · 笔记 callout 版式（`> [!类型]` → PDF）

- 入口：`tools/md2tex.py`（`convert` 的引用块分支、`callout()` / `callout_body()` / `callout_paragraph()` / `table_column_spec()`、`HANDOUT_PREAMBLE`）；`tools/md2typst.py`（`tokenize` 的 quote token、`callout_or_quote()` / `callout_typst()`、`CALLOUT_TYPST`、`table_block`）；规范 `tools/规范/04_习题PDF格式.md` 第 10 节。
- 原因：用户在另一窗口定稿《PDF阅读插件-笔记版式规范-v1-2026-12-08》，要求把 Markdown 的 `> [!类型]` 块排成十种带色框的笔记块（导读 / 章笔记用）。旧转换器把整块引用拍平成一段普通 `quote`，十种类型、荧光、书签全无。
- 契约（新增的是 **Markdown 语法**，不是存储/路由）：
  - `> [!类型] 标题` + 若干 `> …` 行；十种类型：章首 / 定义 / 定理 / 公式 / 例子 / 情景 / 证明 / 推导 / 注意 / 问题；`命题` 作为 `定理` 的别名，未知类型按定理排。
  - 相邻两个块之间**可以没有空 `>` 行**：下一行带 `[!…]` 就另起一块（样例里 `情景` 与 `问题` 就是紧挨着的，日志里最初被并成一块）。
  - 分割线只在 `定理`/`公式` 之前且非全篇第一块。
  - `==…==`：句内 → 行内荧光（LaTeX 用 `\colorbox`，不可断行）；整段只有一个 → 居中色带（`hlblock` / `hl-band`）。
  - 表格：最长列独占剩余宽度（`X` / `1fr`），其余自然宽；`\small` + `arraystretch 1.25`。
  - 书签：每块输出一个（章首 0 级、其余 1 级），名 = `类型：标题`。LaTeX 用 `\pdfbookmark`，Typst 用一颗**不可见**的 level-5 heading（`bookmarked: true`、`show … => []`），否则书签面板拿不到名字。
  - `HANDOUT_PREAMBLE` 里的 `hyperref[hidelinks]` 早已存在（第 90 行），无需新增。
  - 旧 `stmt`/`aside`/`prf`/`sol` 环境原样保留，习题版式不受影响（测试里钉住了）。
- 两份同步：`04_习题PDF格式.md` 仓库与书库副本 `D:\长期文件\数学文件拆分稿\工具\规范\` 均为 `FC41D1D8100ED4865C7EDCB9FF770310AF38B136109AC112D357611704D4C8E4`（改动前 `24232` 字节、两份一致）。书库那份同样不受 git 保护。
- 验证：
  - `node test\notes-callout.test.mjs` → 0（55 条：十种类型、分割线、书签、荧光、表格列宽、Typst 隐藏标题、旧环境保留、04 有一节）
  - `python -m py_compile tools\md2tex.py tools\md2typst.py` → 0
  - `node test\handout-format.test.mjs` → 0（8）；`md2tex-workdir` → 0（6）；`article-exercise-default` → 0（19）；`typeset-preference` → 0（23）
  - `node scripts\arch-snapshot.mjs` → 0（routes=113 zh=1468 en=1466，未动结构）；`check-routes` → 0
  - 真机命令路径（`python tools/md2tex.py <md> <pdf>`，`MATH_DESK_LAYOUT=handout`）编 `风格迭代-2.1/章笔记-样例.md`：LaTeX **3 页 / 15 书签 / log 0 错误 0 overfull**；Typst 同源 **2 页 / 15 书签**。逐页看过 5 张渲染图（两引擎各页），十种框、分割线、荧光、□、表格列宽都对。
- 风险 / 已知限制：
  - LaTeX 行内荧光不可断行，长句必须单独成段（规范里已写死；`soul` 在 xelatex+中文下报 `Reconstruction failed`，没采用）。
  - Typst 与 LaTeX 分页不同（2 页 vs 3 页），属引擎差异，不是结构差异。
  - Typst 的 callout 标题与正文并成同一段（用换行 `\`），为的是分页时标题不单独留在页底；代价是标题后没有独立段间距。
  - `mindmap`、自测块、`:--:` 列对齐仍按规范 §9 延期，未做。
- 回退：单个 commit 整体 `git revert`；只动转换器与规范文本，不动数据；已生成的 PDF 不受影响。

## T-20261208-04 · Typst 书签分级 + 表格字号

- 入口：`tools/md2typst.py`（`callout_typst()` 的书签、`table_block()`）
- 原因：同一份 `章笔记-样例.md` 编出两份 PDF 对照时，Typst 版两个真缺陷：15 条书签全是同一级（LaTeX 版是章首一级、其余二级），章首表格字号 11pt（LaTeX 是 `\small` 10pt）。规范 §3/§4 要求分级与「字号小一号」。
- 修法：
  - 书签：原来用一颗不可见 level-5 标题，Typst 的 outline 只按标题级别嵌套，所以扁平。改成 **章首 level 1、其余 level 2**，并用 `#place(hide[…])` 包住这颗标题——`hide` 单用会占版面留空行，用 show 规则隐藏整级又会误伤真实的 `##` 标题（handout 里它就是 level 1）。
  - 表格：输出外面套 `#[#set text(size: 0.9em) …]`，`inset` 的 y 从 4pt 提到 5pt。
- 验证：`fitz.get_toc()` 级别 = `[1, 2, 2, …]`（15 条）；章首表单元格字号 9.9pt（11 × 0.9）；`node test\notes-callout.test.mjs` → 0（55 条，其中两条改为钉住 `place(hide[…])` 与 level 1/2）；`handout-format` / `md2tex-workdir` / `arch-snapshot` / `check-routes` → 0。页数仍 2，版面无新增空行（渲图核对）。
- 风险：书签 level 1 与真实 `##`（handout 布局里也是 level 1）同级——这是期望结构：真实小节与章首平级，callout 挂在小节下。笔记里若写了 `##` 小节，书签里会看到「章首 + 小节」两个同级项，不是 bug。
- 回退：单 commit 整体 revert；只改转换器，已生成 PDF 不受影响。

## T-20261208-05 · 导读契约补 callout 语法

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh 第 1390 行 / en 第 2859 行）；`tools/规范/05_导读.md`
- 原因：转换器已能排十种 callout，但契约没写「用 `> [!类型]` 写」，模型照旧输出纯段落，产物里一个框都不会出现。这是交接里的 A 单元，也是 S2 的第一道门（产物 md 里必须出现 `> [!定义]` / `> [!定理]`）。
- 契约：只改字符串值与规范文本，**未动 locale 键结构**（zh=1468 / en=1466）、层级、占位符。
  - zh 在「交付」段之前新增「**版式**」段：整节用 callout 块组织；类型用 定义、定理、例子、证明、注意、问题；数学里「情景」可选（一两句，写明用在哪）、「公式」不用；连续论述合成一块，不要每句话一块。
  - zh / en 的「章级动作」句尾各补半句：章首本身写成一个 `> [!章首] 第X章 结构` 块，表、引入、记号、作用都放块内。
  - en 同义翻译；**类型名保持中文**（`[!定义]` 不翻成 `[!definition]`，转换器按中文 key 分发）。
  - `05_导读.md`：章首开头加「整体是一个 `> [!章首] <章名> 结构` 块」；拼接末尾加「各节 md 里的 `> [!…]` 块原样保留，不要拍平成段落；拼接只排序、不改写块结构」。
- 两份同步：`05_导读.md` 仓库与书库副本 `D:\长期文件\数学文件拆分稿\工具\规范\` 均为 `4536BFEFF7F0C2CE671FC3D8E41D7158F77536B6CCD45404893A617D9D3DECC8`（改动前 `9BF0D811CA65860B…`）。
- 验证：`node scripts\build-client.mjs` → 0（client.js 1742.0 KB）；`node test\client-build.test.mjs` → 0（16 条）；`arch-snapshot` → 0（routes=113 zh=1468 en=1466，键未变）；`check-routes` → 0；`check-keys` → 0（missing zh/en: none）。bundle 内核对：`整节用 callout 块组织` 1 处、`[!章首] 第X章 结构` 2 处（zh/en）、en 版式段 1 处。
- 未覆盖（需真机）：`locale.js` 进了 bundle，**不像转换器那样改完即生效**——要重启实例、开新导读会话，再看产物 md 里有没有 `> [!定义]` / `> [!定理]`。
- 回退：单 commit 整体 revert（含 client.js 重建）；不动数据、不迁移。

## T-20261208-06 · 读版也能排 callout + LaTeX 长荧光自动改排色带

- 入口：`tools/md2tex.py`（新常量 `CALLOUT_PREAMBLE`、`PREAMBLE` 补 `tcolorbox`、`write_tex()` 注入、`callout_paragraph()` 阈值）；`tools/规范/04_习题PDF格式.md` §10.4
- 原因：
  1. 上一轮的 callout 定义只写进了 `HANDOUT_PREAMBLE`，而 `convert()` 是两个布局共用的 → 读版 / 长文 / 答疑的 PDF（`layout=article`）里只要出现 `> [!定理]`，LaTeX 就 `Environment boxB undefined`、整份编译失败。实测退出码 1、`No pages of output`。
  2. 用户拍板：荧光按引擎特性处理——LaTeX 的长句自动改排成居中色带，Typst 保持行内荧光，生成时不必数汉字。
- 契约：**Markdown 语法不变**；读版与 handout 现在共用同一套框（同一份 md 两个布局都能出框）。LaTeX 的阈值是 25 字（按纯文本长度算）。
- 验证：
  - 读版探针（`MATH_DESK_LAYOUT` 为空 + `> [!定理]`）：修前退出码 1，修后 0。
  - 长荧光探针：LaTeX 产物里长的那条变成 `\begin{hlblock}…\end{hlblock}`、短的那条仍是 `\colorbox{hl}{三字符}`；同一份 md 走 Typst 仍是 `#highlight(fill: hl)`（两份 PDF 渲图核对过）。
  - `node test\notes-callout.test.mjs` → 0（60 条，新增 4 条：共用常量、读版 tcolorbox、写入时注入、长荧光阈值）；`handout-format` / `article-exercise-default` → 0。
  - `04_习题PDF格式.md` 两份同步：`520C36209A1CB7995FFE9B659BE4B34C440E695A4E8D3CE77AC4D17788459B38`（改动前 `FC41D1D8…`）。
- 风险：读版页窄、单栏，框的视觉参数沿用 handout，会比 handout 里更局促；不影响阅读，暂不为读版单独调参。
- 回退：单 commit 整体 revert；不动数据、不动 Markdown 语法。

## T-20261208-07 · 习题契约明确不用 callout

- 入口：`src/client/shared/locale.js` 的 `exerciseContract`（zh / en）
- 原因：`04_习题PDF格式.md` §10 写「习题仍用 `stmt`/`prf`/`note`/`aside`，两套不混用」，但转换器不区分会话模式——模型在习题里写 `> [!定理]` 会真的排成笔记框。用户决定**维持两套**，用文案隔离而不是加模式开关。
- 契约：只改字符串值，不动键结构。
  - zh 末尾补：版式用 04 的题框（stmt/prf/note/aside），不要写 `> [!…]` callout——那是导读/章笔记的写法。
  - en 同义：Use the 04 boxes (stmt/prf/note/aside); do not write `> [!…]` callouts.
- 验证：`node scripts\build-client.mjs` → 0（1742.2 KB）；`client-build` → 0（16 条）；`arch-snapshot` → 0（zh=1468 en=1466 键未变）；`check-keys` → 0；bundle 内核对到该句 1 处。
- 未覆盖（需真机）：`locale.js` 进 bundle，要重启实例；「习题会话里真的不再写 callout」要看一次试跑。
- 回退：单 commit 整体 revert（含 client.js 重建）。

## T-20261208-08 · 章级动作的触发词改成用户的大白话

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh / en）；`tools/规范/05_导读.md`（章首、轻整理、拼接三处触发）
- 原因：契约里的触发词是内部术语（「做章首」「整理并拼接本章笔记」），用户嘴上说的是「生成本章导读」「整理一下」「拼接一下」。对不上词，模型就不会走章级动作，只会回答「这不是节笔记吗」。
- 契约：只改字符串值与规范文本，locale 键结构未动（zh=1468 / en=1466）。
  - 「生成本章导读」「这一章的导读」＝ **做章首**（一个 `> [!章首] 第X章 结构` 块），不是整章逐节。
  - 原句「明说『整章』才做整章」改为「明说『整章笔记』才做整章」，并注明「生成本章导读」不是要整章。
  - 「整理一下」「拼接一下」「拼成章笔记」＝ 轻整理 + 拼接。
  - en 同义；类型名与触发词保持中文。
- 验证：`build-client` → 0（1742.6 KB）；`client-build` → 0（16 条）；`arch-snapshot` → 0（键数未变）；`check-routes` / `check-keys` → 0；bundle 内触发词 1 处。`05_导读.md` 两份同步：`3AD33BCAF46A8EE743A699B0237ADB2EE23A2C6DC39246A14EBAD74D896F9274`（改动前 `4536BFEF…`）。
- 未覆盖（需真机）：重启后分别说「生成本章导读」和「拼接一下」，看是否先 read 05、走对动作。
- 回退：单 commit 整体 revert（含 client.js 重建）。

## T-20261208-04 · 分批 OCR 的切片参数顺序修正（1.8.0 后修复）

- 入口：`index.js`（`slice` 改用 `ocrSliceArgs()` 组 argv）、`src/host/ocr.js`（新增 `ocrSliceArgs`；切片失败只保留最后一行原因）、`test/ocr.test.mjs`（两条：argv 顺序、失败文案）。
- 原因：真机做 40 页章的 OCR 报 `ValueError: invalid literal for int() with base 10: '…\p1-10.pdf'`。`tools/pdf_range.py` 的用法是 `<in> <out> <from> <to>`，而 `index.js` 把服务回调的 `(source, from, to, out)` 原样当成 argv，脚本于是把输出路径当页数 `int()`。**1.8.0 里超过 10 页的章都会撞上**（≤10 页只发一个请求、不切片，所以之前 7 页的测试没暴露）。
- 行为：参数顺序收敛到 `ocrSliceArgs(source, from, to, out)` 一处并由测试钉住；切片失败不再把整段 Python traceback 写进 OCR 行，只显示「这一章要分批识别，但按页切分失败：ValueError: …」。
- 契约：无——`/pdfdesk/chapter-ocr` 的字段、路由快照（routes=113 / endpoints=97 / localStorage=51）与 locale 均未变。
- 验证：`node test\ocr.test.mjs` → 0（**43** checks：新增 `ocrSliceArgs('chapter.pdf', 11, 20, 'slice.pdf') === ['chapter.pdf','slice.pdf','11','20']`、切片失败文案含「按页切分失败」且不含 `Traceback`）；`node test\ocr-route.test.mjs` → 0（18）；`node scripts\arch-snapshot.mjs` → 0；`check-routes` → 0；`node --check index.js` / `src\host\ocr.js` → 0；实跑 `python tools\pdf_range.py <in> <out> 2 4` → 退出码 0、输出 3 页。
- 风险：修复要重启 DSH 生效；切片仍依赖 PyMuPDF（缺工具包时按「按页切分失败」提示）；旧版本已经因这个错误中断的章没有 sidecar，重启后会重新询问。
- 用户可见：超过 10 页的章再做 OCR 不再弹 Python 报错，识别按 10 页一批推进。
- **CHANGELOG 草稿**：修复 1.8.0 中超过 10 页的章节做 OCR 时报 Python 参数错误的问题；分批识别恢复可用，切片失败时只提示一行原因。

## T-20261208-05 · OCR 改为扫描件强制、原生层跳过；前缀与 OCR 都完成才放行

- 入口：`src/host/routes/ocr.js`（`status` 新增 `native` 判定：文字层质量 **或** 整页图占比，任一为扫描即 `low`；新增 `nativeOf` 与 `nativeVerdicts` 缓存）、新增 `tools/pdf_scan.py`（整页图占比）、`src/client/features/sessions/create.js`（删掉三选项询问，扫描件自动 `start`；放行门：前缀与 OCR 都结束才出「确定」）、`src/client/features/ocr/client.js`（新增 `waitOcrSettled`，删除 `watchOcr`/`ocrCancel`）、`src/client/features/ocr/progress.js`、`src/client/app/panes/dialogs.js`、`src/client/app/use-workbench.js`（删 `ocrAsk` 状态）、**删除** `src/client/features/ocr/dialog.js`、`src/client/shared/locale.js`、`client.js`（重建）。
- 原因：用户 2026-12-08 决定——OCR 不再可选：**是扫描件就必须 OCR，不是扫描件就不 OCR**；并且「只有前缀和 OCR 都完成才放行」，不能前缀一好就直接进会话。判定口径用户选了「两者取或」：文字层不可用 **或** 页面以整页图片为主，都算扫描件（15 Puzzle、Serre 这类“有可用文字层的扫描件”也会识别）。
- 行为：
  - 建章会话（带跳转）先 `status`：已完成 → 不问不跑；正在跑 → 直接挂进度；`native === 'low'` → **自动开始**，不再弹询问；`native === 'ok'` → 不 OCR；`unknown`（两个探针都失败，通常是没装阅读工具包）→ 跳过并提示。
  - 放行门：OCR 跑着时弹窗常驻（前缀已缓存也弹），前缀行显示「前缀 · …」，OCR 行显示「OCR · 识别中 n/N」；两边都结束后才出现「确定」。OCR 失败/超时/没凭据/整本超限 **照常放行**（显示原因），不会把人锁在外面。
  - 进度仍按 10 页一批推进；`pdf_text`/`pdf_find` 的 `source` 标注不变。
- 契约：`/pdfdesk/chapter-ocr` 的 `status` 响应新增 `native`（`ok` | `low` | `unknown`）；locale zh **1468→1454** / en **1466→1452**（删 16 个询问相关键，新增 `ocrGateTimeout` / `ocrQualityUnknown`；`settingsOcrNote` 改写为“自动”）；routes 113 / endpoints 97 / localStorage 51 不变；新增 python 工具 `tools/pdf_scan.py`。
- 验证：`node test\ocr-route.test.mjs` → 0（**20** checks：新增「文字层可用且无整页图 → native=ok」「整页图书即使文字层能解析 → native=low」）；`node test\ocr.test.mjs` → 0（43）；`node scripts\build-client.mjs` → 0（1737.2 KB）；`client-build` / `client-modules` / `hook-bindings` / `panes-render` / `settings-tabs` / `theme-scope` / `tools` / `events` → 均 0；`arch-snapshot` → 0（zh=1454 / en=1452）；`check-routes` → 0。`tools\pdf_scan.py` 实测：伽罗瓦 40/40 整页图、Serre c01 7/7、15 Puzzle 7/8。
- 风险：**未真机点过**（本轮只过构建与架构测试）；扫描件判定依赖 PyMuPDF（缺工具包时两个探针都失败 → `unknown` → 不 OCR，只提示）；整页图阈值 0.5 是拍的，若某本原生书插图过多会误判成扫描件（可调 `nativeOf`）；OCR 没完成时最长等 10 分钟，超时放行并提示；放行后识别仍可能继续（结果照常可用）。
- 用户可见：打开一个扫描章建会话时不再问「要不要 OCR」，直接开始识别；弹窗里前缀与 OCR 两行同时转圈，**两者都完成才出现「确定」**；原生文字层章节行为不变；OCR 失败会说明原因并放行。
- **CHANGELOG 草稿**：扫描件在建立章节会话时会自动做一次 OCR，原生文字层不做；前缀与 OCR 都完成后才进入会话，失败也会放行并说明原因；不再需要手动选择是否 OCR。

## T-20261208-09 · 行间公式不再截断 callout（P0）

- 入口：`tools/md2tex.py` 的 `sanitize_display_math()`
- 原因：S2 真机产物 `4.1 笔记.pdf` / `4.3 笔记.pdf` 的定义块在 `$$…$$` 处断开，公式后面的「那么 $F(\alpha)$ 是…」「其中 $a\in F$…」掉出框外变成白底。根因：`sanitize_display_math` 把 `$$` 块重排成独立行时**丢掉了 `>` 前缀**——`> $$…$$` 被拆成一行 `> ` 加无前缀的公式行；callout 收集循环要求每行都以 `>` 开头，于是停在公式处，剩下的 `>` 行另起了一个普通 `quote`。
- 修法：新增 `_quote_prefix()`；公式在块引用行里时，重建的每一行（`$$`、公式体、`$$`）都带原前缀；公式前面还有文字就换行后再起公式行，整段仍留在引用内。非引用路径行为不变（仍保留空行包裹）。
- 契约：无——内部函数，Markdown 语法不变。
- 验证：用真机产物复跑——修前 4.1 的 `boxA` 在公式前结束并出现 `\begin{quote}`；修后 **4.1：box=24 / quote=0**、**4.3：box=17 / quote=0**，两份均 exit 0；渲图确认「定义：扩张（扩域）与单扩张」的公式与后文都在框内。Typst 侧 `tokenize` 早已把整块 quote 当一个 token，重编 4.1 exit 0（仅一条 `\nmid` 公式转换告警，与本缺陷无关）。`node test\notes-callout.test.mjs` → 0（62 条，新增 2 条：前缀函数、重建行带前缀）。
- 未覆盖：交接要求的三种回归形态（单行 `$$x$$`、跨行 `$$…$$`、公式后还有段落）由这两份真机产物覆盖；没有加进 CI——测试里 spawn python 会撞沙箱的 stdio 管道限制（Node 子进程默认 `stdio: 'pipe'` 被禁）。
- 回退：单 commit 整体 revert；不改语法、不动数据。

## T-20261208-10 · S2 第一轮：按书序、证明独立、例子/情景分工、章首三块（P1–P5）

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh / en：结构段、版式段、写法段、章级动作）；`tools/规范/05_导读.md` 章首段
- 原因：S2 真机 `4.1 / 4.2 / 4.3 笔记` 暴露的契约问题——
  - **P1** 三份笔记 `[!证明]` 数量全是 0：证明被压进定理块（「证法一句」「构造」）和例子块（「一般化的关键一步」）；
  - **P2** 例子与情景混用：书上例 1–4 这类应用被写成 `[!例子]`；
  - **P3** 定义集中堆在节首，且顺序不是书序（4.1 把 p.114 的「极小多项式」排在 p.111 的定理之前）；
  - **P4** 章首塞成一大坨（`$$` 长链 + 6 段节摘要 + 13 行表），内容本身用户认可，是结构问题；
  - **P5** 三份都以 `> [!注意] 本节一句话` 开头（元标签 + 用错类型）。
- 契约：只改字符串值与 05 文本，**键结构未动**（zh=1454 / en=1452，与上一提交一致）。
  - 结构段改成总原则「按书的叙述顺序组织，遇到定义就放 `[!定义]`……」；定理块只放陈述（中文逐字重述、条件单独一行），**不许写「证法/构造」，证明必须另起 `[!证明]`**，证明第一句引用上面例子里的对象。
  - 版式段补 `[!例子]` 与 `[!情景]` 的分工：例子后面必须跟 `[!证明]`；书上自带的例 1/例 2 与应用场景写 `[!情景]`，1–2 句、不写推导。
  - 写法段补两句：前节定义过的只写一行「见 3.1 定义 3.1.2」；**不要写「本节一句话」块**，章节总述最多一句。
  - 章级动作与 05 的章首段：章首改成**三块**——`> [!章首] 第X章 · 结构`（引出/作用/读法）+ 一张普通结构表（`节 | 标题 | 起始页 | 这一节建立什么`，每行 ≤30 字）+ `> [!注意] 记号约定`（≤8 行）；全文 ≤1 页，删掉每节主定理摘要与两条暗线。
- 验证：`build-client` → 0（1738.6 KB）；`client-build` → 0（16 条）；`arch-snapshot` → 0（routes=113 zh=1454 en=1452）；`check-routes` / `check-keys` → 0；bundle 内三条新句各 1 处。`05_导读.md` 两份同步：`2CDB21CDFA11A789F16B4D1D4BF504CE982E97463748B4AF7337D4D30728BC4E`（改动前 `3AD33BCA…`）。
- 未覆盖（需下一轮真机）：重跑 4.1 / 4.3 + 章首，逐条验收——每节 ≥1 个 `[!证明]` 且引用例子里的具体对象、书上例变成 `[!情景]`、定义按书序、章首严格 3 块且 ≤1 页、全文无「本节一句话」。字号/页数参考：4.1 现在 5 页，定义融入后应降到 3–4 页。
- 回退：单 commit 整体 revert（含 client.js 重建）；不动数据、不动 Markdown 语法。

## T-20261208-11 · 留白层：例子 / 证明 / 推导不装框（P7）+ 顺序验收脚本

- 入口：`tools/md2tex.py`（`callout()`、`CALLOUT_PLAIN`、`CALLOUT_PREAMBLE` 去掉 `boxC`/`prfbox`）；`tools/md2typst.py`（`plain-layer`、`CALLOUT_PLAIN`）；`tools/规范/04_习题PDF格式.md` §10.2/§10.3/§10.7；新增 `tools/check_block_order.py`
- 原因：页面被 callout 铺满，定义 / 定理 / 例子 / 证明全是框，主次消失。规范要求分三层：参考（定义/定理/公式）与辅助（情景/注意/问题）装框，**推演（例子/证明/推导）是留白层**。
- 契约：Markdown 语法不变，只是渲染分层。
  - 例子：不再映射 `boxC`；标题 `例子：` 用绿色 `52,88,58`，正文即普通段落，块前块后 8pt。
  - 证明 / 推导：不再用 `prfbox`（白底仍是一层「盒子」）；标题用主色、`\quad` 接正文、末尾右对齐 `□`，块前块后 8pt。
  - Typst 侧同样：`plain-layer` 只保留 8pt 上下间距。
- 顺序验收工具（P6 的验收手段，随版式一起落地）：`tools/check_block_order.py <笔记.pdf>` 读 PDF 书签，把「类型：标题（p.N）」连同 PDF 页号列成表，按**标题里的书页页码**判非降序；缺页码的块点名。退出码 0/1/2。
- 验证：
  - 对真机 `4.1 笔记.md` 重编（LaTeX）：box 24 → **18**，`prfbox` 0，`quote` 泄漏 0，exit 0；渲图看到「框—留白—框」的节奏。
  - 同一份走 Typst：exit 0，4 页 / 24 书签，留白层同样生效。
  - `check_block_order.py` 对现有 4.1 实跑：**FAIL**（13 个缺页码 + 1 处倒序——「定义：极小多项式（p.114）」排在「定理 4.1.1（p.111）」之前），正是 P6 要抓的问题；说明这个门是有效的，不是走过场。
  - `node test\notes-callout.test.mjs` → 0（62 条，改 3 条：例子归留白层、boxC/prfbox 不再定义、8pt 节奏）；`handout-format` / `article-exercise-default` → 0。
  - `04_习题PDF格式.md` 两份同步：`52461155E95181B9385C4E2A80A81CC355F0D1C9C65235E48E23E0375FD8795F`（改动前 `520C36209A1CB7995FFE9B659BE4B34C440E695A4E8D3CE77AC4D17788459B38`）。
- 未覆盖：留白层后每页能放多少块、框/留白的比例是否舒服，要真机看图；交接里的「连续框不超过 2 个」目前靠眼判，没有自动判据。
- 回退：单 commit 整体 revert；不动数据与 Markdown 语法。

## T-20261208-12 · 定理必须按书的出现顺序，标题带页码（P6）

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh / en 结构段）
- 原因：即使定义不再前置，定理仍按「类型 / 编号」排，而不是书里的出现次序——书里常是先例子、再定理、后补证明，或一个引理夹在两段叙述之间；笔记把它们顺排成 定理 4.1.1 → 引理 4.1.2 → 定理 4.1.3，读起来不像书。
- 契约：结构段的总原则后加一句硬规则——所有块严格按书的出现顺序排（先出现的在前，同一页按书上次序），**不许按类型归堆**（把定义、引理各自排一起就是错）；每块标题后标页码（如 `（p.111）`），**顺序以页码为准，倒序就是错**。en 同步。
- 验收（不靠模型自觉）：`python tools/check_block_order.py <笔记.pdf>`——它读 PDF 书签，按标题里的书页页码判非降序，缺页码的块点名；退出码 0 才算过。对现有 4.1 实跑是 FAIL（13 个缺页码 + 1 处倒序），重跑后应转 PASS。
- 验证：`build-client` → 0（1739.1 KB）；`client-build` → 0（16 条）；`arch-snapshot` → 0（zh=1454 / en=1452，键未变）；`check-keys` → 0；bundle 内「不许按类型归堆」1 处。
- 未覆盖（需真机）：重跑 4.1 之后跑一次 check 脚本，确认从 FAIL 变 PASS；章首表的节号顺序也顺带看一眼。
- 回退：单 commit 整体 revert（含 client.js 重建）。

## T-20261208-13 · 分段间距与图宽（P8 转换器部分 + 规范 §10.8）

- 入口：`tools/md2tex.py`（`callout()`、`figure_image()`、两个 preamble）；`tools/md2typst.py`（`CALLOUT_TYPST` 的框、`plain-layer` / `proof-layer`、`figure_image()`）；`tools/规范/04_习题PDF格式.md` §10.8
- 原因：块内一段到底、证明把 ①②③ 写在一句里——即使去掉框还是一堵墙；插图宽度也一直没收敛（0.9 / 100%）。
- 改动：
  - **块内段距 0.8em**（所有框与留白层；原来只有证明块是 0.5em，其余继承正文的 0.22em）。
  - **证明 / 推导**：行距 1.5 + 段距 0.8em，左内边 0（留白层本来无内边，这里把行距补回来）。
  - **图**：0.9 → **0.8 行宽**（Typst 100% → 80%），图与正文间距 8pt（LaTeX 设 `\intextsep`/`\textfloatsep`，Typst 用外层 block）。
- 验证：真机 `4.1 笔记.md` 重编 → exit 0、5 页 / 24 书签；渲图确认框内段距变宽、留白层不变形、例子与正文左右边界对齐。`py_compile` 两个文件 0；`notes-callout` 62 条、`handout-format`、`article-exercise-default` 全 0。
- 风险：`\parskip` 变成 0.8em 后，同一框内的列表间距也会跟着变宽；视觉上可接受，真机看图再定。
- 回退：单 commit 整体 revert；不动数据与 Markdown 语法。

## T-20261208-14 · 契约补分段与插图（P8 / P9 文案）

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh / en：结构段 + 版式段）；`tools/规范/05_导读.md` 新增「插图」一节
- 原因：
  - **P8**：段落要模型自己控制——块内一段到底、证明把 ①②③ 写进一句、定义条件挤成一句长句，转换器帮不了。
  - **P9**：`figure_render` 早就有了，但没有规定什么时候画、画什么、放哪、多大；模型只能凭感觉，容易画装饰图或干脆不画。
- 契约：只改字符串值与 05 文本，键结构未动（zh=1454 / en=1452）。
  - 结构段补：每个块内 ≤3 段、每段 ≤4 行（约 120 字）；证明 / 推导每一步单独成段；定义条件逐条成行；定理陈述一段、条件清单单独一段每条一行。
  - 版式段补：需要图时按 05 的插图规则——有空间 / 流程 / 层级关系或接力式证明才画，节点 ≤6、宽 0.8 行宽、紧跟所解释的块；不画装饰图、不写 ASCII 图、不手写 TikZ；`figure_render` 失败就放弃、不留占位。
  - `05_导读.md` 新增「插图」：何时画（三条判定）、画什么、放哪多大（每节 ≤1、全章 ≤4）、失败处理。
- 验证：`build-client` → 0（1740.3 KB）；`client-build` → 0（16 条）；`arch-snapshot` → 0（键未变）；`check-keys` → 0；bundle 内分段句与插图句各 1 处。两份规范同步：`05` = `FE591430E36645FA…`（原 `2CDB21CD…`）、`04` = `DD56981597F3DD3F…`（原 `52461155…`，§10.8 随上一提交）。
- 未覆盖（需真机）：重跑后看「最长段落 ≤4 行」「证明里 ①②③ 各自成段」「至少一处 情景 + 图」。
- 回退：单 commit 整体 revert（含 client.js 重建）。

## T-20261209-01 · 不丢内容、编号行成段、三档间距、warning 回报（P10–P13 转换器侧）

- 入口：`tools/md2tex.py`（`inline()` 占位符、`callout()` 未知类型、`NUMBERED_LINE_RE`、`warn()`/`WARN_PATH`、间距常量）；`tools/md2typst.py`（同四项）；`src/host/article-tool.js`（`readWarnings()`、工具结果回报）；`tools/规范/04_习题PDF格式.md` §10.8
- 原因（真机复盘）：
  - **P10** `①–⑳` 在中文 PDF 字体里没有字形，渲成 `.notdef`（文本层是 `\uffff`）——读起来就是「字丢了」；未知 callout 类型（`[!例]`）静默降级，没有 warning。
  - 排查时又挖出两个真 bug：`inline()` 的占位符是 `\x01`+数字，正文里的数字（`a*b 与 2*3*4`）会把它拼坏；强调内部再调 `inline()` 时内外用了同一段码位，内层还原会把外层占位符吃掉——两种都会让 `.tex` 里漏进控制字符，xelatex 直接报 `invalid character`。粗体/斜体本身没丢字（LaTeX 与 Typst 都验证过），丢的是 ①–⑳。
  - **P11** `（i）…（ii）…` 挤在同一段。
  - **P12** 行间、段间、块间几乎一样，页面看着密。
  - **P13** Host 用 `stdio: 'ignore'` 起 Python，转换器的 stderr 到不了模型，作者只能靠试。
- 改动：
  - `①–⑳` → `\textcircled{\scriptsize N}`（LaTeX）；Typst 原样能排，不动。
  - 占位符改成「控制符 + 私有区字符」，按 `inline()` 递归深度分命名空间（每层 0x800 个码位），还原改成循环到稳定。
  - 未知类型：`warning: unknown callout type '例'（按普通段落排，标题保留）`，正文按留白层排、标题保留。
  - 编号行（（i）/（1）/①/【1】）另起一段（两个引擎都做）。
  - 间距：块内段距 0.8 → **0.6em**；块间 4 → **10pt**；标题与正文 2 → **3pt**；列表项 2pt → **0.3em**；行距仍 1.5（证明块）；留白块 8pt 不变。
  - warning sidecar：转换器把 warning 写 `<pdf>.warn`；`article_pdf` 读它、删它，并在结果后附「⚠ 排版告警…」（`dry_run` 同样回报）。
  - `reuse_last` / `dry_run` 的说明补上正确用法（read → edit → reuse_last）。
- 验证：`notes-callout` **69 条**（新增 7 条：编号行×2、未知类型×2、圆圈数字、sidecar×2）；`handout-format` / `md2tex-workdir` / `article-exercise-default`（19）/ `client-build`（16）/ `arch-snapshot` / `check-routes` / `check-keys` 全 0。真机 4.1 重编：exit 0、6 页、24 书签、**warn 0 行**；探针 PDF 文本层里 `①②③` 已是圆圈数字、粗体/斜体字都在；`[!例]` 触发 warning 且按普通段落排。`04` 同步 `6E90C849…`。
- 未覆盖：P13 里「`read` 一个目录返回条目」「产物区支持删除/移到 `_test/`」属于 DSH Host 与产物区 UI，不在本插件这一刀里。
- 回退：单 commit 整体 revert；不动 Markdown 语法与数据。

## T-20261209-02 · 契约：禁用易丢字的标记，改稿先 read 再 edit（P13 文案）

- 入口：`src/client/shared/locale.js` 的 `guideContract` 写法段（zh / en）
- 原因：P13 的复盘——约 45% 的时间花在反复试排版上，一半来自「标记会不会丢」和「工具为什么会失败」的不确定性；转换器侧已经修了，契约里还要把来源断掉。
- 契约：只改字符串值。
  - 正文禁用 `**`、`*`、`①②③`：条件写（i）（ii），步骤写【1】【2】。
  - 改稿一律先 `read` 同名 `.md`，只 `edit` 要改的那几行，再 `article_pdf(reuse_last: true)`，不要整篇重发。
  - en 同步。
- 验证：`build-client` → 0（1740.7 KB）；`client-build` → 0（16 条）；`arch-snapshot` → 0（zh=1454 / en=1452 键未变）；`check-keys` → 0；bundle 内该句 1 处。
- 未覆盖（需真机）：重跑后验「改一处错字，从 read 到新 PDF ≤2 次调用」。
- 回退：单 commit 整体 revert（含 client.js 重建）。

## T-20261209-03 · 契约与规范里两条与 P13/P10 相反的旧句（口径对齐）

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh 第 1376 行 / en 第 2831 行，分段段）；`tools/规范/04_习题PDF格式.md` §10.2 / §10.8
- 原因：P13 落地后，同一段契约里还留着**正好相反**的一句。查证时把 S2 产物重编一遍（`md2tex.py` + `MATH_DESK_LAYOUT=handout`）并逐条对交接 §2，发现三处自相矛盾：
  1. 契约分段段写「证明 / 推导每一步单独成段（①②③ 各起一段）」，同一份契约的写法段又写「正文禁用 `**`、`*`、`①②③`」。模型照哪句都能说通，而 P13 的依据正是 ①–⑳ 在中文 PDF 字体里没有字形。
  2. `04` §10.2 写「其它未知类型按 `定理` 排，不会丢内容」，§10.8 与 P10 的转换器写的是「未知类型打 warning、标题保留、正文按普通段落排」。文档与代码相反，看规范的人会以为是回归。
  3. `04` §10.8 写「证明的 ①②③ 各自成段」，与 P13 的禁用冲突。
  - 这三处解释了真机产物里 14 条 `unknown callout type` 告警的一部分成因：模型写 `[!例]` / `[!引理]` / `[!推论]`，按旧 §10.2 应排成定理框，按现在的转换器是普通段落 + 告警。**本轮只对齐文字口径，没有改转换器的类型表**（`[!例]` 该不该并成 `例子` 需另开单元，见下方「仍待做」）。
- 契约：只改字符串值与规范文本，locale 键结构未动（zh=1454 / en=1452，与上一提交一致）。
  - 契约（zh）：`证明 / 推导每一步单独成段（步骤标记写【1】【2】，不写 ①②③），不许把两步写进一句`。
  - 契约（en）：`every step is its own paragraph (mark steps 【1】【2】, never ①②③), never two steps in one sentence`。
  - `04` §10.2：未知类型「不静默——打 `warning: unknown callout type '…'`，标题保留、正文按普通段落排（见 §10.8）」。
  - `04` §10.8：`证明的【1】【2】各自成段（正文不写 ①②③）`。
- 两份同步：`04_习题PDF格式.md` 仓库与书库副本 `D:\长期文件\数学文件拆分稿\工具\规范\` 均为 `2D82FD9D305551CB4CECB06DEB892C9D99A7632F43D2C2CC756F529B85498A7F`（改动前 `6E90C849B030111A…`）；`00` / `05` 本轮未动，仍为 `4BF542DD…` / `FE591430…`。
- 验证：`build-client --out client.js` → 0（1740.8 KB）；`client-build` → 0（16 条）；`arch-snapshot` → 0（routes=113 zh=1454 en=1452 localStorage=51 endpoints=97）；`check-routes` → 0；`client-modules` → 0（9 条）；`notes-callout` → 0（69 条）；`node --check client.js` / `index.js` / `src\host\**` → 0；`check-keys` → 0（missing zh/en: none）；`check-deps` → 0（forward references: none）；bundle 内 `各起一段` 0 处、`步骤标记写【1】【2】` 1 处、`mark steps 【1】【2】` 1 处。
- 未覆盖（需真机）：契约文本进 bundle，**要重启实例**才生效；「改一处错字 read→edit→reuse_last ≤2 次」仍是待测项。
- 回退：单 commit 整体 revert（含 client.js 重建），并把 `04` 两份回退到 `6E90C849…`。

## T-20261209-04 · 「另起」真的另起：不再改名续用旧会话（真机 bug）

- 入口：`src/client/features/sessions/create.js`（`ensureSharedBranch` 调用处）、`src/client/features/sessions/index.js`（`ensureSharedBranch`）、`src/host/routes/chapter.js`（`POST /pdfdesk/base-session`）、`src/host/base-session.js`（`ensureBranchSession`）、`test/branch-brief.test.mjs`
- 原因（2026-12-09 08:02 真机，用户报「另起按钮导致该情况」）：点「另起」后，导读会话标题变成「导读（续 2）」→ 17 秒后又变「（续 3）」，而**对话内容、63 步历史原封不动**，并且**整份 `guideContract` 被塞进了输入框**。取证链：
  - 章节清单 `.pdfdesk/cache/代数学基础/c04/sessions.json`：`branches.guide = session-5a9fbe6a…`（就是那个会话），`sections.guide = true` —— 一个模式只有一条分支。
  - 该会话日志只有两条 `session/title`（08:01:56 续 2、08:02:18 续 3），没有新一轮、没有新会话目录：**另起没有开新会话**。
  - 代码链：`dialogs.js` 的「另起一个」→ `forceNew:true` → `navigation.js` `resumeOrCreate` → `createSession(continuation ≥ 2)` → `ensureSharedBranch` → Host `ensureBranchSession` **只看 `branches[mode]` 健康就返回它**（`created:false`），不区分是不是另起。
  - 契约落不进会话：复用分支时 Host 调 `applyBriefToAgent`，它要求 agent 还活着（`agents.get`）；会话没打开 → `briefApplied:false` → 客户端按 `create.js:721/809` 退回「把 brief 塞进 composer」，导读的 brief 就是整份契约。
  - `续 2` 的来历：`continuationOf('…导读')` 无「续」时返回 1，`nextContinuation` 再加一。
- 行为：
  - 客户端在 `continuation ≥ 2`（另起 / 上下文满后自动续）时给 `base-session` 加 `fresh: true`；其它创建路径不带，行为不变。
  - Host `ensureBranchSession`：`fresh === true` 时**跳过复用已有分支**，直接按原路径建新分支（扫描件走快速浏览 map 段，文本章走全文段），并把 `branches[mode]` / `sections[mode]` 指到新会话。旧会话保留在会话列表与「跳到会话」里（DEC-0024 的前提），不再被复用。
  - 新分支在 `setup` 里挂 chapter-brief 段，所以输入框为空；只有注册失败时才回退旧的 composer 草稿，并把原因写进 `~/.dsh/pdfdesk/base-session-errors.log`。
- 契约：`/pdfdesk/base-session` 请求体**新增可选字段 `fresh`（boolean）**，老客户端不带时行为完全不变；路由/端点/存储键/locale 键未动——`arch-snapshot` 仍 `routes=113 zh=1454 en=1452 localStorage=51 endpoints=97`。
- 验证：
  - `node test\branch-brief.test.mjs` → 0（**88** checks；新增 4 条：`fresh` 时新建而不是复用、映射迁到新会话、新分支自己挂上 brief；对照组「不带 fresh 仍复用且不建 agent」）
  - `node scripts\build-client.mjs --out client.js` → 0（1740.9 KB）；`client-build` → 0（16 条）；`arch-snapshot` / `check-routes` → 0；`client-modules` → 0（9 条）；`hook-bindings` → 0（33 条）
  - `node --check client.js` / `index.js` / `src\host\**` → 0
- 风险 / 未覆盖：
  - **真机未验**（需重启后点「另起」看是否出现新会话、输入框为空）。
  - 另起后旧会话仍在列表里（这是期望行为），但两个会话标题只差「（续 N）」，`跳到会话` 里要靠时间区分。
  - 自动续会话（上下文 ≥85%）也走同一条 `fresh` 路径，同样未真机验。
  - 若 `fresh` 分支的 section 注册失败，仍会退回 composer 草稿——那是旧的兜底，本轮未改。
- 回退：单 commit 整体 revert（含 client.js 重建）；manifest 里被指向的新 id 不影响旧会话可用性，回退后点模式会继续用 `branches[mode]` 当前值。
- **CHANGELOG 草稿**：修复「另起」只是把旧会话改名续用的问题——现在会真正开一个新会话；同时不再把内部提示词（导读契约）塞进输入框。

## T-20261209-05 · 笔记深度 v2：例子走透、关键步高亮、图有触发、跟随块页码（用户 2026-12-09 真机反馈）

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh 第 1376 行 / en 第 2831 行：结构段、分段段、版式段）；`tools/规范/04_习题PDF格式.md` §10.3 / §10.7 / §10.8；`tools/规范/05_导读.md` §插图
- 原因（2026-12-09 08:1x 真机重跑后的三条反馈 + 顺序脚本仍 FAIL）：
  1. **例子太简略**：契约只写「只在具体对象上把证明走一遍，每步点名用了哪个条件」，同段又有「每块 ≤3 段 / 每段 ≤4 行 / 每节 2–4 页」。真机 4.1 的 6 个例子里 4 个只有 1–2 行（引理 4.1.2 的例子只有一句「φ̃(f(x))=f(√2)」）。用户原话：「证明在例子上的走得太简略，两三句话就解决了，看不懂，需要详细一些」。
  2. **高亮一次都没出现**：契约、`05`、`04` 都没有**要求**用 `==…==`；`04 §10.4` 只记录了语法能力。真机四份产物高亮计数 0。
  3. **图 0 张**：`figure_render` 在 `BRANCH_TOOL_ALLOW` 里、`05` 也有三条判据，但 `05` 只在章级动作读，节笔记的契约只留一句「需要图时按 05 的插图规则」，20 次工具调用里 0 次 `figure_render`。判据太抽象。
  4. **顺序脚本仍 FAIL**（4.1 / 4.2 / 4.3 各 1 缺 + 1~3 处倒序）：根因是**两种页码语义混在一个排序键里**——例子写「它印在书上的页」（如 p.122），证明写「陈述页」（p.121），于是「例子 p.122 → 证明 p.121」必然倒序；`缺口（p.121–124）` 被解析成 121，排在最后也必然倒序；`出处` 无页码被点名。
- 改动：
  - **例子逐步走透**：≥3 步，每步「做什么 → 凭什么能用（点名引用的定义 / 定理 / 条件）→ 得到什么」，中间计算照写，不许一句话带过；**例子块例外**，可有 4–6 段（每段仍 ≤4 行）。
  - **证明**：第一句引用例子里的对象；关键一步要写「为什么这条链条对任意对象都成立」，不许只写「同理」；条件清单每条一行。
  - **高亮**：关键一步 / 最容易漏的条件用 `==…==`，每节 2–3 处；句内 ≤25 字（LaTeX 行内荧光不能断行），整句 / 整段单独占一行写 `==…==`（排成居中色带）。
  - **图有触发**：命中任一条就画一张（每节 ≤1）——① 域塔 / 包含链（F ⊆ L ⊆ E，次数相乘）；② 一次构造三步以上、每步换对象；③ 定理之间是「先有 A 才有 B」的流程；不命中不画，其余约束（≤6 节点、0.8 行宽、失败即弃）不变。
  - **页码语义收口（不动验收门）**：`例子 / 证明 / 推导` 是跟随块，页码写**所服务定理的页码**，真实页在 `出处` 里列；`缺口 / 出处` 是节末块，只写**本节最后一页这一个数**，不写范围。`check_block_order.py` 一行未改——门保持不变，靠写法对齐。
  - `04 §10.3` 补连续框例外：书里同一页连续 ≥3 个定义时按书序连排、视为合规（4.1 节首就是 4 个定义连排，书本身如此）。
  - `05 §插图` 补一句：节笔记照这三条判，不必等到章级动作。
- 契约：只改字符串值与规范文本；locale 键结构未动（zh=1454 / en=1452）；`/pdfdesk/*` 路由、存储、事件均未动。
- 两份同步：`04_习题PDF格式.md` = `392E672E…`（原 `2D82FD9D…`）、`05_导读.md` = `9C4F9E60…`（原 `FE591430…`），仓库与书库副本逐字节一致；`00_共同约定.md` 未动（`4BF542DD…`）。
- 验证：`build-client --out client.js` → 0（**1742.9 KB**）；`client-build` → 0（16）；`arch-snapshot` → 0（routes=113 zh=1454 en=1452 localStorage=51 endpoints=97）；`check-routes` → 0；`client-modules` → 0（9）；`notes-callout` → 0（69）；`branch-brief` → 0（88）；`node --check client.js` / `locale.js` / `index.js` / `src\host\**` → 0；`check-keys` / `check-deps` → 0；bundle 内核对：`逐步走透`、`跟随块`、`节末块`、`==…==`、`F ⊆ L ⊆ E`、`field tower`、`followers`、`section-enders` 均在。
- 未覆盖（需真机）：契约进 bundle 要重启；重跑 4.1 / 4.3 看例子是否是「≥3 步走透」、高亮是否出现 2–3 处、4.2 是否画出域塔、`check_block_order.py` 是否 FAIL→PASS。**图与高亮也可能仍然不出现**——那是模型判断问题，届时只能再收窄触发条件或改成硬性「每节 ≥1 处高亮」。
- 回退：单 commit 整体 revert（含 client.js 重建），`04` / `05` 两份回退到 `2D82FD9D…` / `FE591430…`。

## T-20261209-06 · 笔记深度 v3：每个定理都配例子、去 AI 腔、图默认不画、reuse_last 记住标题

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh 第 1376 行 / en 第 2831 行）；`tools/规范/04_习题PDF格式.md` §10.8；`tools/规范/05_导读.md` §插图；`src/host/article-tool.js`（`lastTitle`）；`test/article-exercise-default.test.mjs`
- 原因（2026-12-09 08:37–08:44 真机重跑，用户两条不满 + 一场返工）：
  1. **例子只覆盖书上有的**：4.1 有 6 个定理类块，却只有 **1 个 `[!例子]`**（定理 4.1.3 那个）。契约原先写「`[!例子]` 只用于接下来证明要在它上面走一遍的那个具体对象」，模型据此只给书上自带例子的定理配例子。用户要求：「我想要的是每一个定理都在例子上走一遍」。
  2. **写法太 AI**：上一版契约要求的「做什么 → 凭什么 → 得到什么」＋「≥3 步」被照抄成模板，整节出现 **21 处 `【N】` 步编号**（6 页正文），读起来像 checklist。用户要求：「不需要明目张胆的把每一步都列出来」。
  3. **图的返工是契约的锅**：模型按契约「宽 0.8 行宽」给 `figure_render` 传 `width: 0.8`，被拒（`diagram.width 必须在 160–1600 之间（像素）`），改像素后才成；随后正文排到 6–7 页，又删图压缩、重排两次。真机共 5 次 `figure_render`、6 次 `article_pdf`、8 次 `pdf_page` 渲页。
  4. **`reuse_last` 无谓失败一次**：模型 `reuse_last: true` 没带 `title`，工具回落到 `<book> <code> 长文` 这个从未存在的名字 → 「找不到暂存稿」，只能重发全文。
- 改动：
  - 契约：**每个定理 / 引理 / 推论都要一个 `[!例子]`**，用它自己的证明在最小具体实例上跑通；书上有的先自己算（代入 / 整除 / 次数），印错就另加 `[!注意]` 给正确式子；书上没有就自己造（最小的域、最简单的多项式），不为举例引入新概念；写 3–6 行白文。
  - 契约：删掉「做什么 / 凭什么 / 得到什么」模板与「≥3 步」；例子与证明都写**连贯段落**（各 2–4 段），**不给每一步编号**，只有真正并列（ch E=0 / p 两支、三条互不依赖的结论）才用（i）（ii）或【1】【2】，整块 ≤3 个编号；写法段开头加「像给同学讲题那样写」。
  - 契约：**图默认不画**，只有域塔 / 包含链（F ⊆ L ⊆ E、次数相乘）且不画说不清时才画 1 张，正文定稿后再补；明确 `figure_render` 的 `width` 是**像素**（160–1600），不要传 0.8。
  - 契约：篇幅 2–4 页（定理 ≥5 个可到 5 页），超了**压句子，不许删例子 / 删图 / 砍条件**；`article_pdf` 成功即交付，不要反复把 PDF 渲成页面看版式（最多首页一次）；改错走 read → edit → `reuse_last`。
  - `article-tool.js`：新增每会话 `lastTitle` 记忆，`reuse_last` 不带 `title` 时复用本会话上一次暂存的标题（上限 100 条 LRU），不再拼 `<book> <code> 长文`。
  - `article-tool.js`：`article_pdf` 结果新增 **`pages`**（从 `doc.log` 的 `Output written on … (N pages)` 读），结果文本写「…字符，N 页」；工具说明里点明「核对篇幅用它，不要把 PDF 渲成页面数页数」。真机那 8 次渲页就是为了数页数看版式。
  - `04 §10.8` / `05 §插图` 同步口径：例子「每个定理一个、连贯叙述」；图「默认不画、width 是像素」。
- 契约：只改字符串值与规范文本，locale 键结构未动（zh=1454 / en=1452）；`/pdfdesk/*` 路由与存储未动；`article_pdf` 的入参/出参未变（只是缺省 `title` 时的解析更准）。
- 两份同步：`04` = `9BD701DE…`（原 `392E672E…`）、`05` = `DD75191B…`（原 `9C4F9E60…`），仓库与书库副本逐字节一致。
- 验证：`build-client` → 0（**1744.2 KB**）；`client-build` → 0（16）；`arch-snapshot` → 0（routes=113 zh=1454 en=1452 localStorage=51 endpoints=97）；`check-routes` → 0；`client-modules` → 0（9）；`notes-callout` → 0（69）；`branch-brief` → 0（88）；`article-exercise-default` → 0（**21** 条，新增「`reuse_last` 不带 title 复用本会话上一次标题」「结果里的 `pages` 取自 TeX 日志」）；`node --check` 全 0；`check-keys` / `check-deps` → 0。
- 未覆盖（需真机）：契约与 tool 修复都要重启；重跑 4.1 看**6 个定理是否各有一个例子**、`【N】` 编号是否降到个位数、页数是否 ≤5；重跑 4.2 看是否只画一张域塔图；再试一次「改一处错字」看是否 2 次调用（read→edit→reuse_last 无 title）。**例子是否「在例子上真的把证明跑通」仍需人眼判断**，没有自动判据。
- 回退：单 commit 整体 revert（含 client.js 重建）；`04` / `05` 两份回退到 `392E672E…` / `9C4F9E60…`。

## T-20261209-07 · 扫描章先读 OCR 文本；篇幅不再设硬上限

- 入口：`src/host/base-session.js`（`SCAN_MAP_INTRO`）；`src/client/shared/locale.js` 的 `guideContract`（zh 第 1376 行 / en 第 2831 行：篇幅句、交付段）
- 原因（2026-12-09 09:01–09:14 真机，用户两问）：
  1. **有 OCR 却整节翻高清**：那次先调了 `pdf_text`（拿到整节 OCR 文本），随后又 `pdf_page [1,2,3,4]` + `[5,6]` 六页 1600px 高清图。诱因在扫描章的系统前缀：「以下是本章的章节地图…**细节请用 pdf_page 按页查看**」——扫描章前缀只有地图、没有全文，这句话等于把模型推去翻页图。OCR 的数学符号确实不可靠（它靠高清核出例 1 的印错），所以取图有理，问题是**没有上限**。
  2. **为了压篇幅而压篇幅**：上一版契约写「每节 2–4 页（≥5 个定理可到 5 页）；超了就压句子」，真机 7 页 → 6 → 6 → 5 页**返工三轮**，每轮都要等一次 LaTeX 编译。用户原话：「其实有点为了压篇幅而压篇幅了」。同一次运行还有 **25 次 `edit`**（边写边逐块改）。
- 改动：
  - 扫描章前缀改成：「以上是章节地图（不是全文）。**本章已做过 OCR：正文用 `pdf_text` 按页读识别文本；只有公式或符号对不上时才用 `pdf_page` 取那一两页高清（一次 ≤2 页），不要整节通读高清**。」
  - 契约篇幅句：`每节 4–6 页，按内容自然收；页数不是交付门槛——不许为压页数删例子、删图、砍条件，也不许把一段挤成一句，觉得太长先检查是不是在抄书`。en 同步。
  - 契约交付段补：**初稿一节一次写完再交**（不要边写边逐块 `edit`），改错仍走 read → edit → `reuse_last`。
- 契约：只改字符串值；locale 键结构未动（zh=1454 / en=1452）；`/pdfdesk/*` 路由与存储未动；`SCAN_MAP_INTRO` 是 Host 侧常量，不涉及存储。
- 验证：`build-client` → 0（**1744.6 KB**）；`client-build` → 0（16）；`arch-snapshot` → 0（routes=113 zh=1454 en=1452 localStorage=51 endpoints=97）；`check-routes` → 0；`client-modules` → 0（9）；`notes-callout` → 0（69）；`branch-brief` → 0（88）；`article-exercise-default` → 0（21）；`tools` → 0（13）；`node --check client.js` / `locale.js` / `base-session.js` / `index.js` / `src\host\**` → 0；`check-keys` / `check-deps` → 0。
- 未覆盖（需真机）：扫描章前缀是 Host 常量，要重启；重跑一节看①`pdf_text` 是否成为主路径、高清页是否降到 ≤2 页；②是否不再为页数返工（先写完再排）；③页数自然落在 4–6 页。**OCR 数学符号的可靠性没变**，公式仍可能要取 1–2 页高清——这条是「上限」不是「禁止取图」。
- 回退：单 commit 整体 revert（含 client.js 重建）。

## T-20261209-08 · 固定对话里的文件行、条件清单改表格、笔记不再出图

- 入口：`src/host/article-tool.js`（`fileLine()`、`render`、工具说明）、`src/client/shared/locale.js` 的 `guideContract`（zh 第 1376 行 / en 第 2831 行：交付段、分段段、版式段）、`tools/规范/04_习题PDF格式.md` §10.8、`tools/规范/05_导读.md` §插图
- 原因（2026-12-09 用户三条）：
  1. **文件链接经常不显示 / 格式错**：模型两次自拼路径，都是坏格式——`[名](D:\长期…\x.pdf)`（无反斜杠转义、无尖括号）与 `[名](<D:\长期…\x.pdf>)`（有尖括号但仍是反斜杠）。Markdown 里反斜杠是转义符，路径又带空格和中文，解析不出来就是「链接不显示」。**根因是让模型自己拼**，不是模型不努力。
  2. **条件清单要更清楚**：用户要求放进表格。探针先验过转换器：条件表写进 `[!定理]` 块 → exit 0、渲成 booktabs 三线表（条件｜内容），框内正常。
  3. **不再出图**：用户判断「反正要求模型画图也画不出来」，决定不画。
- 改动：
  - `article_pdf` 结果文本把「路径：…」换成一条**可直接贴**的行：`文件：[<文件名>](<D:/…/<文件名>.pdf>)`（**正斜杠 + 尖括号**，`\` 全部换成 `/`），并提示「这一行原样贴进对话，不要自己拼路径」；结果里的 `pages` 仍在。
  - 契约交付段：对话里只贴 `article_pdf` 返回的「文件：」那一行（原样）+ 一句范围；不要自己拼路径、不要反斜杠、不要多个链接或 HTML。en 同步。
  - 契约分段段：**定义 / 定理的条件写成两列表格**（条件 | 内容），一行一条，不再逐条 (i)(ii)。en 同步。
  - 契约版式段 + `04 §10.8` + `05 §插图`：**笔记不出图**（2026-12-09 起停用）：不调 `figure_render`、不留图占位、不写 ASCII 图、不手写 TikZ；层级关系用文字或表格讲清。
- 契约：只改字符串值与规范文本；locale 键结构未动（zh=1454 / en=1452）；`/pdfdesk/*` 路由与存储未动；`article_pdf` 入参未变、出参只多一行文本（`pages` 早已在）。
- 两份同步：`04` = `F5D747AA…`（原 `9BD701DE…`）、`05` = `AE0257B0…`（原 `DD75191B…`），仓库与书库副本逐字节一致。
- 验证：`build-client` → 0（1744.6 KB）；`client-build` → 0（16）；`arch-snapshot` → 0（113/1454/1452/51/97）；`check-routes` → 0；`client-modules` → 0（9）；`notes-callout` → 0（69）；`branch-brief` → 0（88）；`article-exercise-default` → 0（**22** 条，新增「结果里带一条正斜杠 + 尖括号的现成文件行」）；`tools` → 0（13）；`node --check` 全 0；表格探针：`md2tex.py` 编一份「定理块内两列条件表」→ exit 0、1 页、文本层含「条件 / 内容 / 单位元」、渲图为三线表。
- 未覆盖（需真机）：①文件行是否在 GUI 里真的显示成文件卡（这里只能保证它是合法 Markdown、且不再由模型自己拼）；②条件表在真机产物里的观感（探针只验证了转换器）；③不出图后 `figure_render` 仍留在 `BRANCH_TOOL_ALLOW` 里——保留工具、改由契约禁用，避免动 Host 白名单。
- 回退：单 commit 整体 revert（含 client.js 重建）；`04` / `05` 回退到 `9BD701DE…` / `DD75191B…`。

## T-20261209-09 · 表格单元格里的 `|` 不再切断表行；页数按块估、不做半程重写

- 入口：`tools/md2tex.py`（新增 `split_table_row()`，表格分支改用它）、`tools/md2typst.py`（`split_cells()` 加数学模式跟踪）、`src/client/shared/locale.js` 的 `guideContract`（zh 第 1376 行 / en 第 2831 行：篇幅句、写法段、交付段）、`test/notes-callout.test.mjs`
- 原因（2026-12-09 09:3x 真机，用户复盘「约三分之一时间花在排版返工」）：
  1. **`|` 切断表行**：`$\tilde\varphi|_R=\varphi$` 写进表格单元格后，`md2tex.py` 的 `line.strip().strip("|").split("|")` 把格子切开，`_R` 掉出数学模式 → `Missing $ inserted`、无输出。代价是一次失败 + 两次二分试排 + 读 + 编辑，五六次调用改一处。Typst 侧 `split_cells()` 只处理了 `\|`，同样不认 `$…$`。
  2. **整篇重写无效**：第一版 9 页 → 判「太长」→ 重写全文（12.8k→10.8k 字符）→ 仍是 9 页。版面被三十来个 callout 与十来张表的**固定留白**吃掉了，砍 15% 文字不动页数。
  3. **两次重复 + 两次空转**：`pdf_text(1-6)` 已拿到 p.113–114，又单独 `pdf_text(3,4)` 重读一遍；交付后想合并注意块，但暂存区已随发布清空，`read` / `edit` 各失败一次。
- 改动：
  - 两个转换器都改成**数学模式感知**的切分：`$…$` / `$$…$$` 里的 `|` 不当分隔符；`\|` 原样留在格内；未闭合 `$` 时把余下内容留在同一格（宁可一格，不切坏）。
  - 契约篇幅句：**页数由块数估、不由字数估**（二十来个块通常 6–9 页，定理少的节 4–6 页；一块连同留白约 4–6 行）；超了先决定「接受」还是「删块」，**不做半程重写**——砍字不改页数。
  - 契约写法段：**同一份 OCR 不重复取**，已取过的页不再取。
  - 契约交付段：**产物一发布暂存区就清空**——之后要改读产物目录里的同名 `.md` 再 `edit`；并注明本会话改稿仍走 `reuse_last`。
- 契约：只改字符串值与转换器内部实现；Markdown 语法不变；`/pdfdesk/*` 路由、存储、locale 键结构（zh=1454 / en=1452）均未动。
- 验证：
  - 真编译探针（同一份 md，两张引擎各跑一遍）：表格里写 `$\tilde\varphi|_R=\varphi$` 与 `$\|x\|$` → **LaTeX exit 0 / 1 页 / 文本层保住 `_R`**；**Typst exit 0 / 1 页 / 保住 `_R`**（Typst 对 `\|` 有一条 `unsupported_command` 告警，属 `latex_to_typst` 命令表的旧账，不影响切分）。
  - `notes-callout` → 0（**72** 条：新增 3 条钉住两处切分器与调用点）；`build-client` → 0（**1745.4 KB**）；`client-build` → 0（16）；`arch-snapshot` → 0（113/1454/1452/51/97）；`check-routes` → 0；`client-modules` → 0（9）；`branch-brief` → 0（88）；`article-exercise-default` → 0（22）；`tools` → 0（13）；`py_compile tools\md2tex.py tools\md2typst.py` → 0；`node --check` 全 0。
- 未覆盖（需真机）：契约与转换器的改动都要重启（client.js 与 python 转换器：转换器其实不用重启，但 bundle 要）。**页数估法仍是模型自估**，只能靠「按块数」这条降低无效重写；`\|` 在 Typst 下的命令表缺失仍在待做里。
- 回退：单 commit 整体 revert（含 client.js 重建）；只动转换器内部函数与契约文本，已生成的 PDF 不受影响。

## T-20261209-10 · 章首不再压到一页

- 入口：`tools/规范/05_导读.md` §章首（第 10 行）
- 原因：2026-12-09 用户在卓里奇第十八章真机做过一次章首后判定：「章首不必非得压缩到一页」。原规范写「章首由三块组成，**全文 ≤1 页**」，导致结构表被挤（表行缩短、每行 ≤30 字）与两轮重排。
- 改动：`章首由三块组成，长度按内容自然收（不再要求压到一页；结构表长的章可以 2–3 页）`。三块结构、结构表四列、记号约定 ≤8 行均不变。
- 契约：仅规范文本；locale 键（zh=1454 / en=1452）、`/pdfdesk/*` 路由与存储均未动；契约里的章级动作本来就没写「≤1 页」，无需改。
- 两份同步：`05_导读.md` = `70C92EA4…`（原 `AE0257B0…`），仓库与书库副本逐字节一致。
- 验证：文档-only 改动，按 AGENTS §4「文档-only 不强制跑命令」处理；已核对 `05` 两份 hash 一致、`04`/`00` 未动（`F5D747AA…` / `4BF542DD…`）。
- 未覆盖：章首实际排几页要真机再看；一页内放不下时是否会拆成「结构表跨页」也没有实测。
- 回退：单 commit 整体 revert，`05` 回退到 `AE0257B0…`。

## T-20261209-11 · 硬约束收敛为「可机检的六条」；article_pdf 报分页明细并做发布前 lint

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh 第 1376 行 / en 第 2831 行：版式段、篇幅句、新增硬约束段）；`src/host/article-tool.js`（`lintArticle()` / `orderWarnings()` / `pdfToc()` / `pageMap()`、`blocks` 出参）；新增 `tools/pdf_toc.py`；`index.js`（给 article tool 传 `run`）；`tools/规范/04_习题PDF格式.md` §10.8；`test/article-exercise-default.test.mjs`
- 原因（2026-12-09 用户要求「先按问题种类定形状」，四条选择 + 卓里奇第十八章章首复盘）：
  1. 契约的「硬约束」混进了偏好（每段 ≤4 行、每节几页、例子长度），模型每轮都在猜哪条会让排版失败——**这正是返工七八轮的来源**。用户拍板：**只把能机检的当硬约束**，其余降为偏好、不告警。
  2. 章首复盘：初稿 12 行表格排成 2 页、压到 9 行仍是 2 页，渲低清才发现根因是「**callout 内的表格不能跨页**，整块被推到下一页，第一页只剩一个空标题」。这属于可机检项，应当在工具侧直接报。
  3. 同一份复盘还指出：分页要靠试排猜（2 次重排 + 1 次渲图）。
- 改动：
  - 契约新增**硬约束**段（工具会检查、违反必须改）：① 块按书页顺序、每块标题带页码；② 块必须 `> [!类型]`，类型限十种；③ **callout 里不放表格**（列宽也别手动调）；④ 连续框 ≤2（书里同页连续 ≥3 个定义除外）；⑤ 正文不写 `**`/`*`/`①②③`；⑥ 交付时把「文件：」那一行原样贴。紧跟一句「**其余都是偏好，不是验收项**：每段尽量 ≤4 行、每节几页、例子写多长——按内容来」。
  - 篇幅句再收：**篇幅跟内容走，不设页数上限**（4–6 页只是常见值，不是门槛；禁止为压页数删例子、砍条件）。
  - `article_pdf` 新增三样：`blocks`（每块落在第几页，来自新脚本 `tools/pdf_toc.py` 读书签）、结果文本里的「分页：p1=3 / p2=1（共 12 块…）」、以及**发布前 lint**（与转换器告警同一通道）：`**`/`①②③`、callout 内表格、连续 3 个以上框、块顺序倒置（按标题页码非降序，带页码的块 ≥3 个时才判）。`dry_run` 同样给这三样。
  - `04 §10.8` 把「每段 ≤4 行 / 篇幅」标成**偏好**，并列出手检硬约束清单。
- 契约：`/pdfdesk/*` 路由与存储未动（`article_pdf` 出参新增可选 `blocks`，向后兼容）；locale 键结构未动（zh=1454 / en=1452）。
- 两份同步：`04` = `272AD17C…`（原 `F5D747AA…`）；`05` 本轮未改（`70C92EA4…`）。
- 验证：`article-exercise-default` → 0（**26** 条：新增「结果带分页明细」「lint 报 `**`/①②③」「lint 报 callout 内表格」「lint 报连续 3 框」）；`notes-callout` → 0（72）；`build-client` → 0（1746.7 KB）；`client-build` → 0（16）；`arch-snapshot` → 0（113/1454/1452/51/97）；`check-routes` → 0；`client-modules` → 0（9）；`branch-brief` → 0（88）；`tools` → 0（13）；`py_compile tools\pdf_toc.py` → 0；`node --check` 全 0。真机探针：`pdf_toc.py` 对现有 4.1 笔记 PDF 输出 `{"pages":7,"blocks":[…]}`（23 块带页号）。
- 未覆盖（需真机）：分页明细只在 LaTeX 引擎有（Typst 侧 `pdf_toc.py` 也读书签，但页数/块表尚未对 Typst 产物验）；lint 是字符串级检查，`**` 与表格的判定边界（例如代码块里的 `|`）可能有误报；**章首表在 callout 外**，不会被「callout 内表格」误伤，但结构表跨页仍无解（要动 tcolorbox `breakable`，未做）。
- 回退：单 commit 整体 revert（含 client.js 重建）；`tools/pdf_toc.py` 删除即回到没有分页明细的状态，`article_pdf` 会退化为只报 `pages`。

## T-20261209-12 · 新工具 `chapter_index`（节表 + 产物清单）与 `pdf_text mode:"skeleton"`

- 入口：`src/host/text-tool.js`（`INDEX_TOOL_NAME`、`indexExecute`、`skeletonOf`、`pdf_text` 的 `mode`）；`src/host/tools.js`（登记表第 4 行）；`index.js`（注册 `textTools.index`）；`src/host/base-session.js`（`BRANCH_TOOL_ALLOW` 加 `chapter_index`）；`src/client/features/questions/inject.js`（seed 的「看书」段）；`test/tools.test.mjs` / 新增 `test/chapter-index.test.mjs`；README
- 原因（2026-12-09 卓里奇第十八章章首复盘，18 次工具往返）：
  1. **定位信息应当一次拿到**：作者先猜产物路径 `read` 报错（1 次）；又为核对节标题取 `[5,6,51,52]` 再 `pdf_find` 两次——五分之一次往返都花在「这章有几节、每节起于第几页、本章做过导读没有」上。这些数据在已缓存的 `text.md` / OCR 文本里就有。
  2. **`pdf_text` 返回太胖**：一次 `pdf_text [54–58]` 把例 3 的整段积分与引理 1 的证明都送了回来，真正要的只有三行编号。
- 改动：
  - 新工具 **`chapter_index`**（无参数）：读本章已缓存文本，返回 `sections`（每节 `§x.y`、页首标题、PDF 页、书上印的页码、该节出现的定理/定义/引理/推论/公式/例 编号，每节最多 12 条）、`mismatches`（页首节号与章内顺序不一致时点名）、`products`（本章产物区的文件 + 大小 + 修改时间）、`hasGuide`（有没有导读）。渲染成一张表；没有节号（OCR 丢了）时明说改走 `pdf_find` / `pdf_page`。
  - **`pdf_text` 加 `mode:"skeleton"`**：每页只留页首行 + 编号条目（最多 14 行），其余砍掉；结果多一个 `skeleton` 标记，标题里写「骨架：页首行 + 编号条目」。
  - seed 的「看书」段补两句：要节表/产物清单先调 `chapter_index`（不取页）；定位时 `pdf_text` 传 `mode:"skeleton"` 省 token。
- 契约：`/pdfdesk/*` 路由与存储未动；locale 键结构未动（zh=1454 / en=1452）；**工具登记表与白名单各加一行**（`TOOLS` 顺序：`pdf_page, pdf_text, pdf_find, chapter_index, article_pdf, concept_mark`），`test/tools.test.mjs` 的冻结名单同步更新——这是模型可见契约的显式变更。
- 验证：
  - 新增 `test\chapter-index.test.mjs` → 0（**10** 条：节表按书序、PDF 页 + 书页、节内编号条目、无产物时明说、有产物时列出、`hasGuide`、骨架保留页首与编号、骨架丢掉推导、`pdf_text` 骨架模式回报自身）；用临时 OCR sidecar（`ocr.json` + `ocr.md`）喂数据，不依赖真书。
  - `tools` → 0（13，冻结名单已含 `chapter_index`）；`client-build` → 0（16）；`seed-guide-page` / `seed-attachments` → 0；`arch-snapshot` → 0（113/1454/1452/51/97）；`check-routes` / `client-modules`（9）/ `notes-callout`（72）/ `branch-brief`（88）/ `article-exercise-default`（26）→ 0；`build-client` → 0（**1747.0 KB**）；`node --check` 全 0。
- 风险 / 未覆盖：
  - **真机未验**：`chapter_index` 依赖 OCR/文本缓存里的 `§x.y` 与编号行；真书上节号缺失或断行时 `sections` 会为空（此时渲染会提示改走 `pdf_find`），这条只能在真书上验。
  - 书上印的页码靠「页首行以数字开头」识别（`126 代数学基础（下册）`），OCR 把页眉吃掉时 `bookPage` 为 0。
  - `products` 只列文件，不解析产物内容（哪份是笔记、哪份是导读靠文件名与 `hasGuide`）。
  - 白名单新增了一个工具，旧会话（已建）的分支 agent 不会热更新工具集，要新会话或重启。
- 回退：单 commit 整体 revert（含 client.js 重建）；`TOOLS` 少一行、`BRANCH_TOOL_ALLOW` 少一项即回到旧工具面，`chapter_index` 不再注册，`pdf_text` 的 `mode` 参数被忽略（默认 full）。

## T-20261209-13 · 章首的三块细节折进会话契约（省掉每次 read 05）

- 入口：`src/client/shared/locale.js` 的 `guideContract`「章级动作」段（zh / en）
- 原因：2026-12-09 章首复盘第 4 条——`05_导读.md` 70 行 + 会话契约两处都有硬约束（三块、表四列、每行 ≤30 字、记号约定 ≤8 行、不进 callout），作者每次要 `read` 一遍再脑内对照。
- 改动：契约的章级动作句补齐细节：`> [!章首]` 块内「引出 ≤3 句 / 作用 ≤2 句 / 一句读法」、结构表**四列**（节 / 标题 / 起始页 / 这一节建立什么，每行 ≤30 字）、表不进 callout、`[!注意] 记号约定` ≤8 行且只列跨节复用符号、**章首长度按内容自然收（不要求压到一页）**。`05_导读.md` 仍是完整流程（章首 / 轻整理 / 拼接），不再需要为「章首长什么样」去读。
- 契约：只改字符串值；locale 键结构未动（zh=1454 / en=1452）；`05` 本轮未再改（`70C92EA4…`）。
- 验证：`build-client` → 0（**1747.3 KB**）；`client-build` 16、`arch-snapshot`（113/1454/1452/51/97）、`check-routes`、`client-modules` 9、`notes-callout` 72、`branch-brief` 88、`article-exercise-default` 26、`tools` 13、`chapter-index` 10、`seed-guide-page`、`seed-attachments` 全 0；`check-keys` → 0。
- 未覆盖（需真机）：契约进 bundle 要重启；「章首不再读 05 也能按三块写」只能看一次真实运行。
- 回退：单 commit 整体 revert（含 client.js 重建）。

## T-20261209-14 · 修 article_pdf 返回值校验（A1/A2）、编译错误定位到块（A3）、include 拼接（A7）、条件与连续框口径（B1/B2）

- 入口：`src/host/article-tool.js`（`blocks` schema、`pdfToc()` 归一化、`locateErrorBlock()`、`include` 入参与 `included` 出参、`lintArticle()`）；`src/client/shared/locale.js`（条件句、硬约束 ④）；`tools/规范/04_习题PDF格式.md` §10.3 / §10.8；`test/article-exercise-default.test.mjs`
- 原因（2026-12-09 11:0x 真机反馈，卓里奇第十八章）：
  - **A1【P0，上一轮引入的回归】** 任何带 callout 的产物都报 `invalid output: value.blocks[0].level is not a declared property`。`pdf_toc.py` 的书签带 `level`，而我把 `blocks` 的 item 写成了 `additionalProperties: false`——文件已写盘，返回值却被校验拦掉，块越多报错越长（152 块）。
  - **A2【P1】** 校验失败后拿不到 `file` / `pages`，交付契约断掉。
  - **A3【P1】** 编译错误只说 LaTeX 原话（`Multiple \tag`），不说是第几个块，只能通读两百行。
  - **A7【P1 新功能】** 没有拼接接口，章笔记要重打 58 KB。
  - **B1** 「条件两列表格」与「callout 不放表格」两条规范互斥；**B2** 「连续框 ≤2」按任意类型算是把「定理→例子→证明」也算进去。
- 改动：
  - `blocks` 的 item 显式声明 `level`，并改成 `additionalProperties: true`：**调试信息不能把整次调用弄失败**；`pdfToc()` 同时把条目归一化成 `{level,title,page}` 三个已声明字段。
  - 编译失败时附上出错块：从日志 `l.<N>` 取 `doc.tex` 行号，往回找最近的 `\pdfbookmark`，报「第 N 块「标题」（doc.tex 第 M 行）」，并提示「按块数到出错块改那一行」。
  - 新增 `include: [标题…]`（最多 20）：按标题读本章产物区里已发布的 `.md` 原样拼接再排版；找不到时把现有 `.md` 列出来。结果多 `included` 数组，正文加「（拼接自 N 个已发布文件）」。
  - **B1**：契约与 `04 §10.8` 改回「条件逐行、每条一行（（i）（ii）或清单），**不放进表格**；表格只用在章级正文（章首结构表）」——冲突消失。
  - **B2**：契约硬约束 ④ 与 `04 §10.3` 改成「**同类型**的框连续 ≤2（例子/证明/推导是留白层，不算框；书里同页连续 ≥3 个定义除外）」；lint 也按同类型连排计数。
- 契约：`/pdfdesk/*` 路由与存储未动；`article_pdf` 入参新增可选 `include`、出参新增 `included` 与 `blocks[].level`（都向后兼容）；locale 键结构未动（zh=1454 / en=1452）。
- 两份同步：`04` = `3BFAD131…`（原 `272AD17C…`）；`05` 未动（`70C92EA4…`）。
- 验证：`article-exercise-default` → 0（**28** 条：新增「书签带 `level` 不再让调用失败」「`include` 按标题拼接两份已发布 md」）；`build-client` → 0（**1747.6 KB**）；`client-build` 16、`arch-snapshot`（113/1454/1452/51/97）、`check-routes`、`client-modules` 9、`notes-callout` 72、`branch-brief` 88、`tools` 13、`chapter-index` 10、`seed-guide-page` 全 0；`node --check` 全 0。
- 未覆盖（需真机）：A1 的修复要用**新会话**才生效（工具定义在会话创建时装配）；`include` 只拼标题，不改写内容、也不重排页码——**拼接后块标题里的 `（p.N）` 是否要改，仍待用户定**（见下方「仍待做」）。
- 回退：单 commit 整体 revert（含 client.js 重建）；`blocks` 回到不带 `level` 会重新触发 A1，所以回退要连 `pdf_toc.py` 一起退。

## T-20261209-15 · 分节笔记接上章节页码（`page_start`）

- 入口：`tools/md2tex.py`（`page_start()`、`write_tex()`）；`src/host/article-tool.js`（`page_start` 入参 → `MATH_DESK_PAGE_START`）；`test/article-exercise-default.test.mjs`
- 原因：2026-12-09 用户追加——「拼接之后，笔记的页码不会更新」；澄清后是：**块标题里的（p.N）保持章节 PDF 页不变（选 1），但页脚要跟内容走**——分节笔记的页脚要接上章节页码（§2 从 24 起），拼接出来的章笔记是一份完整笔记，页脚从 1 连续编。
- 改动：`article_pdf` 新增可选 `page_start`（整数，默认 1）。转换器读 `MATH_DESK_PAGE_START`，在 `\begin{document}` 之后写 `\setcounter{page}{N-1}`（handout 的题头页 `\thispagestyle{empty}` 不印页码，算作 N-1，**第一张正文页印 N**）；读版布局没有题头页，直接写 N。只影响页脚，不动块标题里的 `（p.N）`。
- 契约：`/pdfdesk/*` 路由未动；`article_pdf` 入参新增可选 `page_start`（向后兼容）；locale 键未动。
- 验证：
  - 真编译探针：`MATH_DESK_LAYOUT=handout` + `MATH_DESK_PAGE_START=24` → 生成的 `doc.tex` 在 `\begin{document}` 后有 `\setcounter{page}{23}`，`md2tex` exit 0。
  - `article-exercise-default` → 0（**30** 条：新增「`page_start` 传到排版引擎」「不传时页脚不动」）；`notes-callout` 72、`client-build` 16、`arch-snapshot`（113/1454/1452/51/97）、`check-routes`、`client-modules` 9、`branch-brief` 88、`tools` 13、`chapter-index` 10 全 0；`build-client` 1747.6 KB；`py_compile` 两转换器 0。
- 未覆盖（需真机）：Typst 侧没做页码偏移（当前引擎是 LaTeX）；`page_start` 只是印页码，不改变 PDF 书签的页序号，也不改 `（p.N）`。
- 回退：单 commit 整体 revert；不传 `page_start` 时行为与之前完全一致。

## T-20261209-16 · 产物 PDF 上不再出现章节的疑问框（叠加/框选框已按文档隔离）

- 入口：阅读器打开产物 PDF（`src/client/features/reader/reader.js:548` 的 `chapterDocument`；疑问加载 / 图层 / 工具 / 快捷键 / 撤销）；产物打开入口 `src/client/features/artifacts/panel.js:246`。
- 原因：产物 PDF 在阅读器里用 `reader.name` 打开，页数是产物自己的；疑问标记属于章节 PDF（存储键只有 `书:章`，注入给模型的也是章节页号），阅读器却用 `loadChapterQuestions(bookId, code)` 无条件加载，并按当前页画在产物页上。v1.8.0 只给**笔迹/框**的 localStorage 键加了 `:doc:<文件名>`，疑问没加——于是打开 `卓里奇数分二 第十八章 笔记.pdf` 第 13 页时，章节的「疑问 1」（章节第 13 页）被画在笔记第 13 页上；在产物上新建/改名/删除疑问也会写到章节页号。`~/.dsh/pdfdesk/state.json` 的现场（reader.name=笔记 PDF、page=13）与 `.pdfdesk/questions/卓里奇数分二/c18.json`（疑问 1 page=13）对应。
- 改动：新增 `chapterDocument = reader.name === ''`。非章节文档时：不加载疑问并清空列表；不挂载疑问层；`createQuestion` 直接返回；`questionKindActive` 为 false（撤销/重做不碰章节疑问栈）；两处疑问工具按钮禁用；忽略 `Q` 快捷键与 `questionFocus` 高亮。疑问跳转因列表为空自动禁用。未改存储键、路由、locale 键、工具名。
- 契约：无（`reader.name` 是既有字段；没有新增 storage key / locale / route）。叠加/框选的键在 v1.8.0 已是 `:doc:` 形式，产物上本来就不会出现章节的框；本次未动。
- 验证：
  - `node test\question-document-scope.test.mjs` → 退出码 0（**11** checks：章节键不变、产物 masks 键带文档名、产物起始无章节框、疑问只在章节文档加载/挂载、创建被拒、两处按钮禁用、快捷键与撤销栈门控）。
  - `node test\ink-document-scope.test.mjs` → 0（既有 10 条，确认框/笔迹仍按文档隔离）。
  - `node test\client-build.test.mjs` → 0（16，`client.js: 1748.3 KB`）；`node scripts\arch-snapshot.mjs` → 0（113/1454/1452/51/97）；`node scripts\check-routes.mjs` → 0；`node test\client-modules.test.mjs` → 0（9）；`node test\hook-bindings.test.mjs` → 0（33）；`node test\stores.test.mjs` → 0；`node --check client.js/index.js/src\host\*.js/src\host\routes\*.js` 全 0；`npm run build:client` → 0（1748.3 KB）。
- 风险：产物 PDF 上的疑问按钮现在灰显（沿用「叠加」无译文时的禁用样式），没有新增文案解释；疑问跳转在产物上显示「本章没有疑问」。章节 PDF（含译文变体）的疑问行为不变；旧数据无需迁移。
- 未覆盖（需真机）：重启 DSH 后打开 c18 的「第十八章 笔记.pdf」第 13 页，确认「疑问 1」框不再出现、两处疑问按钮灰显；再打开章节 PDF 同页确认框仍在；产物上「打开翻译 / 框选翻译」仍可用（本次只确认它不串章节框，是否要在产物上禁用翻译入口另行决定）。
- 用户可见：打开产物 PDF 时不会再看到章节的疑问框，也不能在产物上改章节的疑问；章节 PDF 的疑问标记原样保留。
- **CHANGELOG 草稿**：修复打开产物 PDF 时会出现章节的疑问框：产物有自己的一套页面，疑问标记只在章节 PDF 上显示和编辑；叠加/框选框不受影响。

## T-20261209-17 · 阅读器「＋ 白纸」真正新建并打开白纸（page is not defined）

- 入口：阅读器工具条「＋ 白纸」（`src/client/features/reader/reader.js:3100` 的 `newBlankHere`）。
- 原因：v1.7.0 起该回调里写的是 `requestDeskOpen(bookId, code, page, id)`，`page` 是未声明标识符（只在 idea 里存在）。`POST /pdfdesk/blanks` 已经成功建纸，随后抛 `ReferenceError: page is not defined`，被 catch 报成「新建白纸失败」，编辑器不打开。2026-12-09 11:54 用户截图复现；书库 `.pdfdesk/blanks/卓里奇数分二/c18.json` 里同时留下 11:53:57–11:54:28 的 4 张 0 笔迹空纸，证明请求成功、只有打开路径坏了。
- 改动：改传 `reader.page`（当前阅读页），并把 `reader.page` 加进 `useCallback` 依赖；注释说明新纸落在当前页旁。未改路由、存储、locale、工具名。
- 契约：无。
- 验证：
  - `node test\blank-open.test.mjs` → 退出码 0（**3** checks：回调传 `reader.page`、旧的裸 `page` 已消失、依赖含 `reader.page`）。
  - `node test\blank-export.test.mjs` / `blank-modal-fit` / `blank-narrow` → 全 0；`node test\question-document-scope.test.mjs` → 0（11）；`node test\ink-document-scope.test.mjs` → 0（10）；`node test\client-build.test.mjs` → 0（16）；`node scripts\arch-snapshot.mjs` → 0（113/1454/1452/51/97）；`node scripts\check-routes.mjs` → 0；`node test\client-modules.test.mjs` → 0（9）；`node test\hook-bindings.test.mjs` → 0（33）；`node test\reader-note / reader-presence / panes-render / side-jump / theme-scope / session-artifact / stores` → 全 0；`node --check client.js/index.js` → 0；`npm run build:client` → 0（**1748.0 KB**）。
- 风险：点击后阅读器会切到章节 PDF 的当前页并在右栏打开新纸（原本就是这个意图）；用户在修复前点出的 4 张空纸已留在 c18 的白纸列表里，需要手动删除。产物 PDF 上点「＋ 白纸」也会切回章节同页——白纸归属章节，这是合理行为。
- 未覆盖（需真机）：重启后点「＋ 白纸」应看到新纸在右栏打开、不再报错；再点一次确认只新增一张；删掉修复前留下的 4 张空纸。
- 用户可见：阅读器里的「＋ 白纸」现在真的会新建并打开白纸，不再提示 `page is not defined`。
- **CHANGELOG 草稿**：修复阅读器「新建白纸」报 `page is not defined`、纸建了却不打开的问题。

## T-20261209-18 · 导读/笔记：callout 标题能写公式了；编译错误报到 md 行；试排不再覆盖暂存稿

- 入口：`tools/md2tex.py`（`title_text()`）；`src/host/article-tool.js`（`calloutLine()`、`locateErrorBlock()`、`firstTexError()`、试排暂存路径）；`test/article-exercise-default.test.mjs`、`test/notes-callout.test.mjs`
- 原因（2026-12-09 16:10–16:50 真机，概率论第七章导读/笔记；用户反馈 41 分钟里约 25 分钟耗在这两处）：
  - **P0 标题里的数学被空格改写弄坏**：`title_text()` 为保住 CJK 之间的空格，把标题里**所有**空格换成 `\ `；`[!例子] 命题 7.4.3 在 $U(-\sqrt k,\sqrt k)$ 列上` 因此变成 `$U(-\sqrt\ k,\sqrt\ k)$`，xelatex 报 `! Missing { inserted. <to be read again> \`。同一串放在正文里没事，因为正文走 `inline()`，不走这条改写。复现日志：`l.156 ... $U(-\sqrt\ k,...`。
  - **P0 报错不带位置**：`firstTexError()` 只取 `!` 后 3 行；TeX 把 `l.156` 放在 `<to be read again>` 和它的续行之后（第 4 行），所以永远读不到行号。作者把 2.6 万字切块重排 7 次才定位到块。
  - **P1 试排稿会覆盖正式暂存稿**：`dry_run` 与正式排版共用 `stageMd`，`reuse_last` 又优先读它。现场：16:14 用同一标题试排 298 字章首 → 16:18 `reuse_last` 把片段当整篇导读发布；叠加 A1 返回值校验失败（模型看不到「文件：」行），误判被放大。
  - **A1/A2 已在 `00428b0` 修好，但当前 DSH 进程 10:33 启动、早于 11:12 的提交**：真机仍在跑旧代码，工具定义在会话创建时装配；重启 DSH + 新会话后才会加载 `blocks` 的 `level`/`additionalProperties: true`。
- 改动：
  - `title_text()` 先把 `$…$` 占位，`inline()` 与「空格→`\ `」只作用于正文，最后还原数学；加粗里套公式、①–⑳ 等既有路径不变。
  - `firstTexError()` 扫 `!` 后 30 行找 `l.<N>`，带回 `doc.tex` 行号与出错行两半拼出的原文；`locateErrorBlock()` 由该行回找最近的 `\pdfbookmark` 得第几块，`calloutLine()` 由块序数数出 md 里第几条 `> [!…]`。报错形如「doc.tex 第 156 行；第 4 块「…」；md 第 47 行」+「出错行：…」。`include` 拼接的正文不报 md 行（行号不属于任何分节文件），改报块并提示重回分节 md。
  - `dry_run` 改走 `<title>.trial.md` / `.trial.pdf`，**不写** `stageMd`，也不进 `lastTitle`；成功后删试排稿，失败时保留供查看，但报错明确「不会被 reuse_last 发布」。正式稿发布后顺手清掉同名试排文件。
  - 工具描述、`dry_run` 结果文案同步：发布要把正文再传一次；`reuse_last` 明确「试排稿不会被复用」。
- 契约：`/pdfdesk/*` 路由、存储键、locale 结构、工具名、入参 schema 均未动；`article_pdf` 的 `dry_run` 语义按用户 2026-12-09 选 A 收窄（试排不再可发布）；`blocks` 输出 schema 沿用 `00428b0` 的 `level` + `additionalProperties: true`。
- 验证：
  - 真编译：`python math-desk\tools\md2tex.py .dsh-scratch\probe-title.md <out>`（`MATH_DESK_LAYOUT=handout`）→ 退出码 0；修复前同一输入退出码 1、`! Missing { inserted`、`l.156` 指向 `$U(-\sqrt\ k,...`；修复后 `\sqrt k` 原样进 tex。
  - `python -m py_compile tools\md2tex.py tools\md2typst.py` → 0；`node --check src\host\article-tool.js` → 0。
  - `node test\article-exercise-default.test.mjs` → 0（**36** 条：新增「schema 声明 level 且块对象开放」「失败报 md 第 6 行/第 2 块/出错行」「试排不覆盖暂存稿」「reuse_last 不发布试排稿」）。
  - `node test\notes-callout.test.mjs` → 0（**82** 条：标题数学先占位后还原；T-21 同步了别名/书签断言）。
  - `node scripts\arch-snapshot.mjs` → 0（113/1454/1452/51/97）；`node scripts\check-routes.mjs` → 0；`node test\shelf-tree.test.mjs` → 0（68）；`node test\tools.test.mjs` → 0（13）；`node test\chapter-index.test.mjs` → 0（10）；`node test\client-build.test.mjs` → 0（16）；`node --check client.js/index.js/src\host\*.js/src\host\routes\*.js` 全 0。
- 风险/未覆盖：
  - **同批落地**：本条与 T-19–T-22 同一工作树、同一个提交；T-21 已同步 callout 别名/书签断言，`notes-callout` 82 条、`article-exercise-default` 36 条当前全 0。ci 审阅时按 `next.md` 的五条分别对照 diff。
  - **真机必须重启 DSH**（Host 模块与工具 schema 在进程启动时装配），再开新会话；不重启会继续看到旧报错。A1/A2 的修复不依赖新会话之外的状态，但旧进程不会热更新。
  - 试排稿不再可发布：试排通过后要发布必须再传一次正文；这是用户选的 A 方案，用一次重发换掉「片段覆盖整篇」。
  - md 行号按「第 N 条 `> [!…]`」映射；模型若把 callout 写在行首空格后（转换器本来也不认），映射退回只报块和 doc.tex 行。
  - 未做：`<!-- … -->` 多行注释屏蔽（转换器不支持，二分请改按内容切块）；`## 全章缺口清单` 自动不编号（规范已要求用块）。
- 用户可见：导读/笔记的 callout 标题里可以写公式；排版失败时直接指出第几块、md 第几行和出错的那一行；试排不会再悄悄覆盖已发布或已暂存的稿子。
- **CHANGELOG 草稿**：修复导读/笔记里「callout 标题含公式导致排版失败」和「编译报错不指位置」；试排不再覆盖正式稿，试排后发布需重新提交正文。

## T-20261209-19 · P2 2.1：产物目录改为 `ProductRecord` + 三种旧来源只读适配

- 入口（文件 + 函数）：
  - `src/host/stores/products.js`：`PRODUCTS_FORMAT`（1→2）、`upsertProduct` / `removeProduct`（唯一写入口）、`readProductRecords`（新读法）、`readProducts`（旧扁平投影，2.2 后删）、`toProductRecord`（唯一适配点）、`adaptLegacyProducts` / `adaptDirectoryFiles` / `adaptTracedProducts`（三种旧来源）、`productInkKey` / `legacyProductInkKeys`；`recordProduct` / `forgetProduct` 保留为兼容 shim（签名与返回值不变）。
  - `src/host/stores/registry.js`：products 行的 `format` 改写为 format 2 的描述。
  - `test/stores.test.mjs`：新增 products 段；`test/products.test.mjs`：format 断言 1→2，并加 id / source 断言。
- 原因：P0 契约 §3.2 冻结 `ProductRecord`（id / stem / book / code / files / source / createdAt / updatedAt），P2 2.1 要求一个写入口 + 旧数据适配。本轮不做 UI、文件页签与笔迹迁移（2.2 / 2.3）。
- 行为：
  - 磁盘：`<库根>/.pdfdesk/products/<书>/<章>.json` 路径与文件名不变，`format: 2`，每个 stem 一条 `ProductRecord`；原子写（临时文件 + rename），坏文件读空，超过 500 条按 `updatedAt` 保留最新。
  - `id = book|code|stem` 每次读写重算（`|` 不是合法文件名字符，三部分都进不来），不信任磁盘上的 id；`files[].kind` 只取契约词汇 `md` / `pdf` / `image` / `office`，其余扩展名丢弃。
  - `upsertProduct`：重复 upsert 保留首个写者的 `source.sessionId` 与 `createdAt`，只推进 `updatedAt`；传了 `files` 才替换文件表，没传就保留——发布方只知道来由时不会抹掉别的扫描记录的格式。空 session 的记录照旧拒绝（这条 store 只记「谁发布的」）。
  - 旧数据：format 1（`{ sessionId, title, mode, createdAt, updatedAt }`）在**读**时适配成 `ProductRecord`（`files: []`，因为旧文件不知道格式），**不写回、不迁移文件**；`readProducts` 再把记录投影回旧的扁平行，所以 artifacts 路由、客户端来源分组、`traceAndRecord` 在 2.1 里行为零变化。2.1 写出的记录 `files` 也是空的（发布方只报来由、不报文件表），2.2 由目录扫描补齐——目录始终是权威，`files` 只是快照。
  - 三个适配器都不落盘：目录扫描按 stem 折叠（`<stem>.md` + `<stem>.pdf` 是同一个产物，`.png` / `.docx` 各算一个，`tex` 等构建中间物丢弃；没有来源，时间取文件 mtime 的最小/最大）；trace 行只映射成记录（trace 从此只读，2.2 收口落盘）。
  - 笔迹键：`productInkKey(record, page)` → `product:<id>:<page>`；`legacyProductInkKeys` 给出 v1.8.0–P1 的旧键 `pdfdesk:<annots|masks|history>:<书>:<章>:<页>:doc:<stem>`（只读说明）；更早写在 `书:章:页` 上的产物笔迹无法归因到某个产物，留在原处不迁移。
- 契约影响：`.pdfdesk/products` 的 sidecar schema 1→2（受保护存储结构，按 P0 契约 §3.2 与用户批准的 P0→P2 执行）；路径、文件名未变。`recordProduct` / `forgetProduct` 的调用点（`article-tool.js`、`routes/trash.js`、`trace-products.js`）一行未改；`/pdfdesk/*` 路由、locale 键、localStorage 键、客户端文件、`article-tool` 发布流程均未动。
  - **契约偏差（需 lead / 用户知悉）**：`ProductRecord` 上多留一个可选 `title`（发布会话标题的显示缓存）。当前客户端的来源分组头读 `record.title`（`src/client/features/artifacts/artifacts.js:427`，经 `readProducts` 投影），不保留会让 2.1 立刻显示「来源未命名」。P3 `SessionRecord` 接管标题、2.3 改接线后删除该字段。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node --check src\host\stores\products.js` → 0；`src\host\*.js` + `src\host\routes\*.js` + `src\host\stores\*.js` + `src\host\domain\*.js` 逐个 `node --check` → 0；`node --check index.js` → 0。
  - `node test\stores.test.mjs` → 0（**104** checks；本轮新增 45 条：三种旧产物 md+pdf / png / office、同名 stem（md+pdf 折叠、同 stem 跨章不同 id）、缺文件、坏 JSON、重复 upsert、format 1 只读适配、ink key 与旧键、按 id 删除、适配器不落盘、磁盘 id 重算、不可识别文件丢弃）。
  - `node test\products.test.mjs` → 0（**27**；format 断言改 2，新增 id / source 断言）；`node test\trace-products.test.mjs` → 0（12）；`node test\book-rename.test.mjs` → 0（33）；`node test\chapter-index.test.mjs` → 0（10）。
  - `node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node scripts\arch-snapshot.mjs` → 0（routes=113 source=modules zh=1460 en=1458 localStorage=52 endpoints=97）。注意：本轮第一次跑时它是 1，diff 只有并行 P1 单元的 `workspaceTabs` / `workspaceView*` locale 键与 `pdfdesk:workspace` localStorage 键；随后该单元自己 `--write` 更新了 `test/arch/snapshot.json`（zh 1454→1460、localStorage 51→52），本单元没改 locale / localStorage / 路由，也没动该快照文件。
- 风险 / 未覆盖：
  - **降级**：format 2 文件被旧版插件读到时，旧 `sanitizeRecord` 找不到顶层 `sessionId` 会丢掉整条记录——产物仍能由目录扫描列出，但「来源」显示为未记录，直到再 trace 一次；磁盘文件不动。回退 revert 本 commit 即可，不需要恢复备份。
  - format 1 文件只在**被写**时才升级（`article_pdf` 发布 / trace 回填 / 删除）；纯只读场景永远原样。
  - 未做（属 2.2 / 2.3 / 2.4）：没把 `article-tool.js` 的 `recordProduct` 换 `upsertProduct`、没让 `traceAndRecord` 停止落盘、没让 artifacts 路由与客户端改读 `readProductRecords`、没做产物笔迹从旧键的读取或迁移、没动备份。
  - 未覆盖：真机上「旧库（format 1）打开产物区」的目视确认；`files` 与磁盘的实时一致性（目录是权威，`files` 是快照，2.2 落「目录只校验」）。
- 回退：本单元独立 commit，`git revert` 即回到 format 1 读法（新写出的 format 2 文件见上「降级」）；没有文件迁移、没有删除、没有重命名。
- 用户可感知：无变化（本轮只换存储层与读法；产物列表、来源分组、追溯、删除与之前一致）。
- **CHANGELOG 草稿**：无用户可见变化，不进 CHANGELOG。内部：产物目录改为结构化记录 `ProductRecord`（`book|code|stem`），旧 products 文件只读适配，产物笔迹键统一为 `product:<id>:<page>`。

## T-20261209-20 · P1 1.1 + 1.2：`WorkspaceLayout` store、100% tab 条与「视图」占位

- 入口（文件 + 函数）：
  - 新增 `src/client/features/workspace/layout.js`：纯函数 `clampRatio`（:42）、`layoutKey`（:55）、`validTab`（:67）、`layoutTabOfDocument`（:96）、`layoutTabTarget`（:113）、`readLayout`（:218 校验）、`readWorkspaceStorage`（:250，含旧 `blankSplit` 一次性种子）、`chapterLayout`（:286）、`reduceWorkspace`（:304，六个动作）、`getWorkspace` / `subscribeWorkspace` / `dispatchWorkspace`（:382 / :392 / :403，唯一写入口）、`resetWorkspace`（:424，仅测试）。
  - 新增 `src/client/features/workspace/tabs.js`：`useChapterLayout`（:24）、`tabLabel`（:41）、`WorkspaceTabs`（:60，tab 条）、`ViewMenu`（:164，视图占位）。
  - `src/client/shared/storage-keys.js:19` 新增 `WORKSPACE_LAYOUT_KEY = 'pdfdesk:workspace'`（注意与既有 `WORKSPACE_STORAGE = 'pdfdesk:workspace:'` 不是同一个键）。
  - `src/client/shared/locale.js:177-182`（zh）/ `:1639-1644`（en）新增 6 个键：`workspaceTabs`、`workspaceTabClose`、`workspaceView`、`workspaceViewSingle`、`workspaceViewSplit`、`workspaceViewSplitHint`。
  - `src/client/features/reader/reader.js:112/115/127/137`（rail 顶距把 tab 条高度算进去）、`:3223`（把 `props.viewMenu` 放进顶栏「工具」右侧）、`:3235-3237`（顶栏下方渲染 `md-workspace-tabrow`）。
  - `src/client/app/panes/reader.js:8/63-75/88-89`：把 `WorkspaceTabs`（书/章/当前文档/翻页目标/打开与关闭回调）和 `ViewMenu` 交给 `ReaderView`。
  - `src/client/features/reader/panel.js:523-527`：视图菜单打开时吃掉 Esc（否则窗口级捕获的 `closeReader` 会先把整个阅读器关掉）；沿用 `.md-session-menu` / `.md-reader-subbar` 的既有放行规则。
  - `src/client/features/settings/prefs.js:17/603-609`：`isPortableSetting()` 排除 `pdfdesk:workspace`，让布局不随「设置」进备份/迁移包（方案 §7「不进书库、不进备份、不进迁移包」）。这是 1.1 的存储边界，不是顺手改。
  - `src/client/app/theme.js:882-903`（tab 条与视图菜单样式）、`:930-936`（≤900px 容器隐藏视图按钮，与「窄面板强制 100%」同一条线；≤740px 仍沿现有规则隐藏首页/适应/比例）。
  - 新增 `test/workspace-layout.test.mjs`（75 条：schema、六个 reducer 动作、坏数据校验、存储读写、订阅/去重写、6 条「1.2 真的接上了」静态接线断言、1 条备份排除断言）。
- 原因：P0 契约 §3.1 与方案 §1.1/§4/§7 已冻结——100% 单栏要有一条 tab 条（章节 PDF / 产物 PDF），顶栏要有「视图」；布局按 `book|code` 记忆，页码/缩放/滚动不进来。本轮只做 1.1 + 1.2，分栏/双语/聊天不做。
- 行为：
  - 布局 JSON 与契约同形：`{ version: 1, defaultRatio, chapters: { 'book|code': { layout, ratio, focus, panes: [{ tabs, active }] } } }`；`ratio` 夹在 `[0.25, 0.75]`；`single` 只用 `panes[0]`，`panes[1]` 保留（1.3 切回分栏时恢复）。
  - 校验：版本不是 1、坏 JSON、非对象、未知 tab 类型、`note`/`chat` 缺文件名、重复 tab、`active` 越界、缺 `panes` 的记录，全部读成可用的默认值（未知记录 → 单栏 + 章节 PDF），不抛异常；坏 JSON 不覆盖磁盘，下一次用户动作才重写。
  - 首次启用且没有该键时，把旧 `pdfdesk:blankSplit` 读一次作 `defaultRatio`（方案 §7 的迁移项）；已有该键后不再读。布局不进书库、不进备份、不进迁移包：`isPortableSetting()` 明确排除它（否则备份的「设置」段会带上这台机器打开的产物 PDF 名）。
  - tab 条：打开章节 PDF 或产物 PDF 都会经阅读器当前文档落到本章的 tab（`openTab` 去重并按内容聚焦）；点 tab 切换文档，`×` 关闭；关闭活动 tab 后自动打开相邻 tab，关掉最后一个 tab 则按阅读器「返回章节」退出。页码不进布局：每个 tab 的页码由 tab 条实例内存记着（切回来落回原页），章节 PDF 仍用既有的 `pdfdesk:page:`。
  - 「视图」：点开只有两项——「整页」（当前，选中态）与「分栏」（禁用，title 写“分栏将在下一片实现”）；不做任何布局切换。菜单打开时点外部或按 Esc 只关菜单，不关阅读器（`panel.js` 的放行规则）。
  - `blank` / `chat` 已是合法 tab 类型（契约预留），但 `layoutTabTarget` 返回 null，本轮不会创建它们；万一从未来版本读到，点它不会切文档，关闭到它则退出阅读器，避免屏幕与 tab 条不一致。
- 契约影响（**已按 EXTENDING §1 用 `--write` 更新快照**）：
  - 新增 localStorage 键 `pdfdesk:workspace`（受保护存储键；P0 §3.1 与用户批准的 P0→P2 范围内）。`localStorage=51 → 52`。
  - 新增 6 个 locale 键（zh 1454→1460、en 1452→1458），全部是新增值，未改任何既有键名/层级/占位符。
  - 路由 113 / 前缀 2 / endpoints 97 未变；Host、`/pdfdesk/*`、`package.json`、`cordis.patch.yml`、`SidePdfView`（`side.js`）一行未改；没有第二套页面状态（阅读器 `reader` 仍是唯一文档状态，布局只存描述）。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node test\workspace-layout.test.mjs` → 0（**75** checks）。
  - `node scripts\build-client.mjs --out client.js` → 0（**1771.2 KB**；HEAD 的 client.js 为 1747.9 KB，本次 +23.3 KB：两个新模块 + 6 条文案 + 样式）。
  - `node --check client.js` / `node --check index.js` → 0；改动过的 `src/client/**` 逐文件 `node --check` → 0。
  - `node test\client-build.test.mjs` → 0（16）；`node test\client-modules.test.mjs` → 0（9）；`node test\hook-bindings.test.mjs` → 0（33）；`node test\panes-render.test.mjs` → 0；`node test\theme-scope.test.mjs` → 0（7）。
  - `node scripts\arch-snapshot.mjs` → 1，diff 恰好是上面三类新增（`localStorageKeys: added pdfdesk:workspace`；`localeKeys.zh/en: added workspaceTabClose, workspaceTabs, workspaceView, workspaceViewSingle, workspaceViewSplit, workspaceViewSplitHint`）；`--write` 后 `node scripts\arch-snapshot.mjs` → 0（`routes=113 zh=1460 en=1458 localStorage=52 endpoints=97`）。**这是本轮唯一一处 `--write`**，理由见「契约影响」。
  - `node scripts\check-routes.mjs` → 0；`node ..\.dsh-scratch\check-keys.mjs` → 0（`missing zh/en: none`）；`node ..\.dsh-scratch\check-deps.mjs` → 0（`forward references: none`）。
  - 阅读器回归：`reader-note`（16）、`reader-presence`、`blank-open`、`blank-narrow`、`blank-modal-fit`、`blank-export`、`ink-document-scope`、`question-document-scope`、`side-jump`、`session-artifact`（8）、`stores` → 全 0。
  - 额外 SSR 探针（不进测试套件，`react-dom/server` 只是传递依赖）：用假 localStorage 喂一条「章节 + 笔记、active=笔记」的布局，`renderToStaticMarkup` 两个组件 → 0（7 条）；markup 里两个 tab、活动态在笔记、标签去掉 `.pdf`、每个 tab 有 `aria-label="关闭标签：…"`、`role="tablist"`、视图按钮文字「视图」。
- 风险 / 未覆盖：
  - **真机未验**：界面没有在运行的 DSH 里看过（`client.js` 是装载产物，改完必须重启实例才生效；不承诺 HMR）。tab 条高度/省略号/深色模式/窄栏下隐藏视图按钮这些视觉项都只有静态与 SSR 证据，需要用户重启后目视。
  - 产物被删除或改名后，旧 tab 不会自动消失（点它会显示阅读器的「PDF 打不开」）；方案 §7 要求「产物不存在 → 去 tab + 提示」属 P2 2.3，本轮未做。
  - 同一章 PDF 在两个 pane 各开一份是 1.3 之后的对照能力；`openTab` 现在按内容去重，不会重复。
  - 关闭 tab 会调用 `openReader` 切文档，因此也会像现有「打开产物」一样关掉右侧预览；阅读器本身占满页面时无感知，若将来右侧预览与阅读器同屏需复核。
  - `isPortableSetting` 只排除了**精确键** `pdfdesk:workspace`；同前缀的 `pdfdesk:workspace:<libraryId>`（会话工作区选择）仍按原行为进备份，不受影响。
  - `docs/todo.md` 未动（P1 切片登记在 P0 计划文档里，不在这份 todo 队列）。
  - 快照是在**多个并行单元未提交的工作树**上写的：本单元只新增上述键，但若别的单元随后也改 locale/localStorage，合并时需再跑一次 `--write` 收口（Programmer C 的 T-20261209-19 记录里也已注明这一点）。
- 回退：本单元是独立 commit（含 `client.js` 重建与快照），`git revert` 整块回退。回退后旧代码不读 `pdfdesk:workspace`，留在用户 localStorage 里的这条键是惰性数据，不会报错也不需要迁移；没有 Host 改动、没有数据迁移、没有删除/重命名。
- 用户可见：阅读器顶栏下方多一条标签栏——章节 PDF 与生成的产物 PDF 各占一个标签，点标签切换、点 × 关闭；顶栏「工具」旁多一个「视图」按钮，目前只能看到「整页」与灰色的「分栏（下一片实现）」。单栏其余界面与之前一致。
- **CHANGELOG 草稿**：阅读器新增文档标签栏：章节 PDF 与生成的产物 PDF 可以在顶部标签之间切换、关闭；顶栏新增「视图」入口（分栏视图将在后续版本提供）。

## T-20261209-21 · P0 内容收口：callout 类型、页码规则、书签层级、Typst `.err`

- 入口（文件 + 函数）：
  - `tools/md2tex.py`：`CALLOUT_ALIASES`（`例`→`例子`）、`CALLOUT_SLOTS`（`引理`/`推论`→`boxB`）、`bookmark_level()`（书签 0/1/2）、`write_error()` + CLI 的 `.err` 分支；
  - `tools/md2typst.py`：同样的类型表、`callout_typst()` 的 `level = 1/2/3`、`write_error()` + `main()` 的 `.err` 分支；
  - `tools/check_block_order.py`：`block_type()` + 证明/推导、缺口/出处跳过降序；
  - `src/host/article-tool.js`：`readErrorSidecar()`、排版失败 catch（回报 `转换器报错：…`）、`orderWarnings()` 同步跳过；
  - `tools/规范/04_习题PDF格式.md` §10.2 / §10.6 / §10.7 / §10.8；`tools/规范/05_导读.md` 新增「块与页码」；
  - 测试：`test/notes-callout.test.mjs`、`test/article-exercise-default.test.mjs`（旧断言写死了单层书签/旧别名，按新行为更新）。
- 原因（2026-12-09 重编 S2 产物取证 + P0 §7）：
  1. `4.1` 9 条、`4.3` 5 条 `unknown callout type`，全是模型写的 `[!例]`（6+3）、`[!引理]`（2+1）、`[!推论]`（2+1）；它们落成普通段落，与定理的蓝框不同源。
  2. `4.3` 的 `check_block_order.py` 有 2 处倒序：证明块把证明实际所在页写进标题（`p.124 习题三 1`），而它服务的推论在 p.121；`4.1` 写陈述页就 PASS——缺的是「证明块页码记陈述页」的规则。
  3. `缺口` / `出处` 没有页码写法：前者是本节要补的点，后者是出处清单，都不该按书页位置参与降序。
  4. `md2tex` 的书签层级写死 1，Typst 只有章首/其余两级，面板是扁的。
  5. Typst 编译失败时 stderr 被 Host 的 `stdio: 'ignore'` 吞掉，模型只看到「命令退出码非 0」。
- 改动：
  - 类型：`引理`/`推论` 挂到 `boxB`（与定理同一种蓝框）；`例` 并到 `例子`；标题照写「引理 4.1.2 …」，**不再补**「引理：」「推论：」前缀（避免「引理：引理 4.1.2」）。其它未知类型照旧 warning，不静默。
  - 页码规则写进 04 §10.7 与 05「块与页码」：所有块标题带书页 `（p.N）`；`证明`/`推导` 标题记**陈述页**，证明在别页时正文写「证明见 p.N」；`缺口` 写**本节起始页**；`出处` **列页码**（可范围）。`check_block_order.py` 要求普通块非降序；证明/推导、缺口/出处跳过降序但仍必须有页码。
  - 书签层级：LaTeX `章首 0 / 定义·定理·引理·推论·公式·情景·注意·问题 1 / 例子·例·证明·推导 2`；Typst 隐藏 heading 用 `1/2/3`（编号起点差 1，面板嵌套一致）。
  - `.err` sidecar：两份转换器在失败分支写 `<产物>.err`（先删旧文件）；`article_pdf` 失败时读它，Typst 没有 `doc.log` 时用 `转换器报错：…` 回报；`orderWarnings` 按新规则跳过证明/推导、缺口/出处，避免合规笔记被自己的工具报「块顺序倒置」。
  - 联带修复（本轮测试读版布局时暴露的既有缺口）：`CALLOUT_PREAMBLE` 补 `dk` / `ln` 两个颜色定义。读版模板（`PREAMBLE`）没有这两个颜色，但未知类型标题用 `dk`、定理/公式前的分割线用 `ln`，所以读版里只要出现 callout 就可能 `Undefined color` 编译失败；补在共用的 callout 层后，读版与 04 版式一致。
- 契约影响：`/pdfdesk/*` 路由、locale 键、存储键、工具名/入参 schema、`package.json` 均未动；`article_pdf` 失败文案多带 `.err` 原话；PDF 书签层级是用户可见变化（面板从平铺变三级）。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `python -m py_compile tools\md2tex.py tools\md2typst.py tools\check_block_order.py` → 0；`node --check src\host\article-tool.js` → 0；`node --check index.js` + `src\host\*.js` / `routes\*.js` / `stores\*.js` 逐个 → 0。
  - `node test\notes-callout.test.mjs` → 0（**82** checks：新增 引理/推论 slot、`例` 别名、md2tex 三级书签、`.err`、article_pdf 回报 `.err`、orderWarnings 跳过）；`node test\article-exercise-default.test.mjs` → 0（**36**，新增「Typst 式失败回报 `.err` sidecar」）；`node test\handout-format.test.mjs` → 0（8）；`node test\md2tex-workdir.test.mjs` → 0（6）。
  - `node scripts\check-routes.mjs` → 0（21 files / 36 context names）；`node scripts\arch-snapshot.mjs` → 0（routes=113 zh=1460 en=1458 localStorage=52 endpoints=97）。
  - 真编译（样本在 `.dsh-scratch/p0-content/`，xelatex + `MATH_DESK_LAYOUT=handout`）：`4.1` 重编 → 0，`check_block_order.py` → 0（27 块，8 块按规则跳过：证明 6、缺口 1、出处 1）；`4.3` 重编 → 0，checker → 0（16 块，跳过 6：证明 4、缺口 1、出处 1）。
  - 旧 `4.3` 产物（规则前）→ `check_block_order.py` 退出 1，但**倒序从 2 处降到 0**，只剩 2 个缺页码（缺口/出处）——证明块不再被误判。
  - 书签层级探针（`.dsh-scratch/p0-content/probe.pdf`，LaTeX 与 Typst 各一份）：`pdf_toc.py` 两边都返回 `1/2/2/2/3/3/2`（章首、定义、引理、推论、例、证明、未知），面板嵌套一致；未知类型仍写 `warning: unknown callout type '未知'`。
  - 读版（article）布局探针：`probe.md`（含未知类型）与 `4.1.md` 不带 `MATH_DESK_LAYOUT` 编译 → 均退出 0（修复前 `Undefined color 'dk'` / `'ln'`）；未知类型仍写 warning，不再 warning 后编译失败。
  - `.err` 探针：md2tex / md2typst 缺输入 → 退出 1 且 `<out>.err` 有原文；`MATH_DESK_TYPST` 指向一个失败程序 → `.err` 含 `typst failed: ERROR: …`；`article-exercise-default` 的假 Typst 失败断言 `转换器报错` + `unknown variable` 通过。
- 风险 / 未覆盖：
  - 运行时提示词（`guideContract`）已在 T-20261209-22 同步；本单元的 04/05 规则与提示词现在一致。
  - `引理`/`推论` 不自动加「引理：」前缀，依赖作者把编号写进标题；只写短名时块上没有类型字样。`例` 仍按 `例子：` 补前缀，`[!例] 例（p.111）` 会排成「例子：例（p.111）」——是否去掉重复需另拍板。
  - checker 用标题关键词认「缺口/出处」；普通块标题里恰好含这两个词会被跳过降序（概率低，已用「前面是 ：/空格/行首、后面是（/空格/行尾」收窄）。证明/推导按标题前缀认；若模型把证明标题写成「定理 4.1.1（p.111）」而不带「证明」，仍按普通块参与降序（页码=陈述页时不会倒序）；证明/推导只要求有页码并跳过降序，不校验它是否等于陈述页（这条靠 04/05 与运行时提示词约束）。
  - 章级块（`章首` / `记号约定`）在现有真实章首产物里没有 `（p.N）`，`check_block_order.py` 仍会点名；04 §10.7 要求每块带页码、05 的章首示例没带——这是既有的规范冲突，不在本单元扩大处理；本单元的 checker 证据是节笔记（4.1 / 4.3）。
  - `.err` 只在 Python 进程起来之后写；Python 找不到/无法启动时仍只有 `execFile` 的原始错误。
  - 未在运行中的 DSH 真机验证（Host 代码需重启、新会话；PDF 书签面板需重启后打开新产物看）；未在真实书库产物区重编 4.1/4.3，样本都在 `.dsh-scratch`。
- 回退：本单元改动都是局部；`git revert` 本单元（含测试）即可。回退后书签回到全 1 级、`[!引理]`/`[!推论]`/`[!例]` 回到 warning、`.err` 不再生成；没有数据迁移、没有路由/存储变化。无 `src/client/` 改动，不需要重建 `client.js`。
- 用户可见：导读/笔记 PDF 的书签面板变成三级（章首 → 定义/定理/引理/推论/公式/情景/注意/问题 → 例子/证明/推导）；`[!引理]`/`[!推论]` 现在排成与定理相同的蓝框，`[!例]` 与 `[!例子]` 同版式；Typst 排版失败时错误里会带 Typst 原话，而不是只说「命令退出码非 0」。
- **CHANGELOG 草稿**：导读与章笔记支持 `[!引理]`、`[!推论]`、`[!例]`（引理/推论用定理同款蓝框，例用例子版式）；PDF 书签按「章首 → 定义/定理 → 例子/证明」三级排列；证明块的页码改为标注定理陈述页（证明在别页时正文写「证明见 p.N」），缺口/出处不再被顺序检查误报；Typst 排版失败时直接显示转换器报错。

## T-20261209-22 · 纯文案：`guideContract` 对齐 P0 页码与类型规则

- 入口：`src/client/shared/locale.js` 的 `guideContract`（zh 第 1382 行、en 第 2843 行附近；同一份提示词的两种语言）。
- 原因：T-20261209-21 改了 04/05、两份转换器和 `check_block_order.py`，但节笔记模型实际读的是 `guideContract`。旧值仍写「缺口 / 出处是节末块：页码只写本节最后一页」「例子/证明/推导页码写所服务的定理」，类型列表也没有引理/推论/例；不改这条，模型会继续按旧口径写，第 2/3 项在真机上等于没生效。
- 改动（只改两个字符串值，key / 层级 / 占位符 / 其它文案未动；共 8 处子串，每处 Node `replace` 断言恰好命中 1 次）：
  1. 跟随块：页码写所服务定理的**陈述页**；证明 / 推导的标题也记陈述页，证明在别页时正文写「证明见 p.N（有编号时写编号）」，不把证明页写进标题；
  2. 缺口 / 出处：`缺口` 写**本节起始页**，`出处` **列页码**（可写范围，如 `p.121–124`），不再只写本节最后一页；
  3. 类型列表两处（正文「版式」段 + 硬约束 ②）：补「引理 / 推论 / 例子（`例` 同义）」，与转换器 `CALLOUT_SLOTS` / `CALLOUT_PLAIN` / `CALLOUT_ALIASES` 实际接受的类型一致。
  - 示例用通用写法「证明见 p.N（有编号时写编号）」，不把某本书的「习题三 1」写进通用契约；04/05 的规则示例同步改成通用写法（4.3 真机证据里的书名保留）。
- 契约影响：locale 键结构、数量、占位符未变（zh=1460、en=1458）；只改值，属于纯文案通道。`client.js` 重建（**1771.8 KB**），因为 locale 是浏览器端装载产物的一部分；`/pdfdesk/*` 路由、存储键、`article_pdf` 入参 schema 均未动。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - Node 断言：8 处原文均恰好命中 1 次，写回后 175169 字符；最终文本包含「陈述页」「本节起始页」「列页码」「引理、推论、例子」「a type from 章首 / 定义 / 定理 / 引理 / 推论」，且不再包含「习题三」。
  - `node --check src\client\shared\locale.js` → 0。
  - `node scripts\build-client.mjs --out client.js` → 0（**1771.8 KB**）；`node test\client-build.test.mjs` → 0（**16**）。
  - `node ..\.dsh-scratch\check-keys.mjs` → 0（`missing zh: none` / `missing en: none`）；`node scripts\arch-snapshot.mjs` → 0（`routes=113 zh=1460 en=1458 localStorage=52 endpoints=97`，locale 键数不变，无 locale diff，未 `--write`）。
  - `node test\notes-callout.test.mjs` → 0（**82**）；`node test\article-exercise-default.test.mjs` → 0（**36**）；`node test\handout-format.test.mjs` → 0（**8**）。
- 风险 / 未覆盖：
  - 提示词是模型行为输入，**真机必须重启 DSH + 开新会话**才生效（旧会话在创建时已装配旧提示词）；不能承诺 HMR。
  - 只做了文本级验证，没有真机跑一份新导读确认模型确实按「陈述页 / 缺口起始页 / 出处列页码」写；需要用户重启后生成一节笔记目视书签与标题。
  - `client.js` 是在多个并行单元未提交的工作树上重建的（含 P1 的 workspace 文案与组件）；`client-build` 与 `arch-snapshot` 已过，但合并时若别的单元再改 `src/client/`，需要再重建一次 `client.js`。
- 回退：`git revert` 本单元 + 用 `node scripts\build-client.mjs --out client.js` 重建 `client.js`（或整体回退到上一个含 `client.js` 的 commit）。locale 键未变，没有数据迁移；回退后模型回到旧口径，不会报错。
- 用户可见：新开的导读 / 章笔记会话里，模型会按「引理 / 推论 / 例」写块、证明标题记陈述页、缺口写本节起始页、出处列页码；界面本身没有变化。
- **CHANGELOG 草稿**：导读与章笔记的写作契约已同步：支持 `[!引理]`、`[!推论]`、`[!例]`，证明块页码写定理陈述页（证明在别页时正文注「证明见 p.N」），缺口/出处页码规则与排序检查一致。无需用户手动操作，重启后新会话生效。

## T-20261209-23 · P1.3 分栏：视图切换、两个 pane、各自 tab、比例与空 pane

- 入口（文件 + 函数）：
  - 新增 `src/client/features/workspace/split.js`：`ratioFromDrag`、`productPdfs`、`paneStartPage`、`exitTargetOf`、`PaneAddMenu`、`PaneTabStrip`、`SplitPane`、`SplitWorkspace`。
  - `src/client/features/workspace/tabs.js`：`ViewMenu` 改成吃 `{ bookId, code, onPick }`，两行都可点、当前布局高亮（无 `onPick` 时仍只写 store）。
  - `src/client/features/reader/side.js`：`SidePdfView` 新增可选 `props.pane`（pane 模式）与 `usePaneInfo`；pane 模式的页码/缩放/单页连续都留在 pane 内，不写 `viewLink`；键盘只让焦点 pane 响应；产物 pane 只读。
  - `src/client/app/panes/reader.js`：`ReaderPane` 拆成无 hook 的外壳 + `ReaderPaneBody`（渲染探针仍可直接调用）；按本章 `layout` 渲染 `ReaderView` 或 `SplitWorkspace`；`switchView` 负责进分栏，`exitSplit` 接 `SplitWorkspace` 交回的文档与页码。
  - `src/client/app/use-workbench.js`：`paneProps` 补 `artifacts`（分栏 `＋` 菜单要列本章产物）。
  - `src/client/app/theme.js`：`.md-split*` / `.md-pane-*` 样式（只用既有 `--pdf-*` token）。
  - `src/client/shared/locale.js`：6 个新键（zh 第 183 行附近 / en 第 1651 行附近）。
  - 测试：新增 `test/workspace-split.test.mjs`（48 条）；`test/workspace-layout.test.mjs` 一条接线断言改成简写属性；`test/reader-presence.test.mjs` 的依赖数组补 `paneMode`；`test/arch/snapshot.json` 由 `--write` 更新。
- 原因：P1.3 按冻结的 P0 §5 切片、方案 §1.2/§2/§3/§4/§7/§8。1.2 只做了 100% 与禁用的「分栏」项；这一片把分栏做成可用的两个 pane。
- 行为：
  - 「视图」两项都可用。100%→分栏：先把当前文档写进左 pane（`openTab`）、关掉旧「白纸并排」（`closeBlankPane`，避免两套并排抢同一块宽度），再 `setLayout: split`。
  - 分栏→100%：`exitTargetOf` 取焦点 pane 的活动 tab（该 pane 空则退左 pane，都空则不动 reader）；章节/译文文档带上该 pane 的页码写回 `pdfdesk:page:<书>:<章>` 再 `openReader`，产物 PDF 不带页码（本片不持久化产物页码）。
  - 每个 pane 一条 tab 条（读 `panes[i]`）：点 tab 切文档、`×` 关闭、`＋` 打开「本章 PDF / 本章产物」；空 pane 显示 `＋` 与提示。同一内容仍只在一个 pane（store 已保证）。
  - 分隔条可拖：`ratioFromDrag` 夹在 `[0.25, 0.75]`，拖动期间只改 CSS 变量 `--md-split-ratio`（不逐帧 setState），松手 `setRatio` 落盘；刷新/切回恢复。
  - 每个 pane 一个 `SidePdfView` 实例（方案 §8），按 tab 加 key，切文档不串页/串缩放。pane 模式：不写 `setChapterPage/reportChapterPage/setChapterCount`、不 `syncView`、不向 Host 报 `reader-page`、不注册右键菜单 provider、不写全局阅读模式；只有 `annotRev`/`questionRev` 仍从章节总线同步（标注/框选共享）。
  - 焦点：点 pane 或它的 tab 即 `focusPane`，焦点 pane 的 tab 条有强调线；`Backspace/Delete` 与 `Ctrl+Z/Y` 只作用于焦点 pane。
  - **产物 pane 只读**（拍板 B，2026-12-09 18:11）：不画章节墨迹/疑问/空白卡，禁用笔/橡皮/文本/框选/疑问/框选翻译/撤销重做，保留翻页/缩放/适应/单页连续。产物标注随 P2 2.2 的 `product:<id>:<page>`。
  - **白纸 tab 不做**（拍板 B）：放 1.5，与旧「白纸并排」退役、窄面板/恢复/失败矩阵一起。
  - 右侧会话预览保持现状：仍读 `viewLink` 的章节页码，不跟 pane，不新增跨视图同步。
- 契约影响：
  - 新增 6 个 locale 键 ×2：`workspacePaneAdd` / `workspacePaneEmpty` / `workspacePaneAddReader` / `workspacePaneAddProducts` / `workspacePaneNoProducts` / `workspacePaneResizer`；只加不改，zh 1460→**1466**、en 1458→**1464**。`arch-snapshot --write` 的 diff 恰好只有这两组新键。
  - localStorage 键仍 52（`pdfdesk:workspace` 早就在，schema 未动）；路由 113 / 前缀 2 / endpoints 97 不变；`/pdfdesk/*`、`src/host/**`、`package.json`、`cordis.patch.yml` 一行未改。
  - `SidePdfView` 新增可选 `pane` 入参、`ViewMenu` 入参变化——都是浏览器端内部组件 API，不在公开包接口里。
  - `client.js` 重建 **1798.8 KB**（上一提交 1771.8 KB）。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node test\workspace-split.test.mjs` → 0（**48** 条：分隔条夹紧与取整、`＋` 菜单只列 PDF/去重/排序、pane 起始页、退出交接、pane 模式不写共享页、键盘门控、产物只读、接线与样式/文案存在）。
  - `node test\workspace-layout.test.mjs` → 0（75）；`node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）；`node test\hook-bindings.test.mjs` → 0（33）；`node test\panes-render.test.mjs` → 0；`node test\theme-scope.test.mjs` → 0（7）。
  - 阅读器回归：`reader-note`（16）、`reader-presence`（17）、`side-jump`、`ink-document-scope`（10）、`question-document-scope`（11）、`blank-open`（3）、`stores`（104）、`branch-brief`（88）→ 全 0。
  - `node scripts\build-client.mjs --out client.js` → 0（1798.8 KB）；`node --check client.js` → 0；`node scripts\arch-snapshot.mjs` → 0（`routes=113 zh=1466 en=1464 localStorage=52 endpoints=97`）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）；`node ..\.dsh-scratch\check-keys.mjs` → 0；`check-deps` → 0。
  - `node scripts\build-host-ui.mjs` → 0（`host-ui.cjs` 151713 / `host-ui.css` 18804 字节，与改动前一致；该脚本经 esbuild 服务进程建管道，默认沙箱下会 EPERM，需放行一次）。
  - 全套 `test/*.test.mjs` 只有 `prefix-confirm.test.mjs` 仍是红：它断言 `usage: branchInfo.usage ?? null`，而 `4129122` 起 create.js 是 `branchInfo.baseCreated === true ? branchInfo.usage ?? null : null`——**既有陈旧断言，本片未动 sessions**。
- 风险 / 未覆盖：
  - **真机未验**（`client.js` 是装载产物，必须重启 DSH；不承诺 HMR）：①视图→分栏，两 pane 各自翻页/缩放不互相带动；②右 pane `＋` 开产物 PDF（只读、无笔）；③拖分隔条、刷新后比例还在；④分栏→整页，焦点 pane 的文档与页码接上；⑤切章 c05 单栏、回 c04 恢复分栏；⑥<900px 时「视图」按钮仍隐藏。
  - 分栏在 <900px **不会**自动回 100%（1.5 的窄面板矩阵）；窄 pane 里侧栏工具条换行、tab 条省略号未目视。
  - 右侧会话预览在分栏时不跟 pane（已知限制，1.5 再收）。
  - 同一章 PDF 两个 pane 各开一页（对照）仍不做（P1）。
  - 旧「白纸并排」入口行为未改，但进分栏会被关掉；退出分栏不会自动恢复它。
  - 三个 `SidePdfView`（两 pane + 右栏预览）同时开着时的内存/滚动表现未测。
- 回退：本单元独立 commit（含 `client.js` 重建与快照），`git revert` 整块回退。回退后旧代码不认 `layout: split`（会按单栏读），用户 localStorage 里的布局记录是惰性数据，不报错、不迁移。
- 用户可见：阅读器顶栏的「视图」现在能真正切到分栏——左右两个 PDF 栏，各有自己的标签与工具条，中间分隔条可拖、宽度记得住；空栏点 `＋` 可以放本章 PDF 或本章产物 PDF。分栏里的两个 PDF 各自翻页、各自缩放，互不带动；产物 PDF 在分栏里暂时只能看、不能画。
- **CHANGELOG 草稿**：阅读器新增分栏视图：一屏并排两个 PDF，左右各自翻页、缩放与切换标签，分隔条可拖动并记住宽度；从分栏切回整页时保留你正在看的那一栏与页码。分栏里可以打开本章的产物 PDF（这一版只看不画）。

## T-20261209-24 · P1.4 双语对照改为分栏预设；译文成为独立文档（墨迹键）

- 入口（文件 + 函数）：
  - `src/client/features/reader/reader.js`：`setTranslationMode()` 的 `dual` 分支改为调用 `props.onBilingual()`（不再在阅读器内画第二栏）；`documentKey` 对 `reader.variant === 'translated'` 取 `TRANSLATED_DOCUMENT`，新增 `legacyInk` 回退；`createAnnotationStore` 多传 `legacyInk`。
  - `src/client/features/reader/side.js`：pane 模式的 `inkDocument`（`translated` → `TRANSLATED_DOCUMENT`，产物 → 文件名）、`inkLegacy`（旧 `:right` 优先、章节键其次）；墨迹 store 移到 `docVariant` 之后，非 pane 预览也按「实际画的是哪份文件」取键。
  - `src/client/features/ink/state.js`：导出 `TRANSLATED_DOCUMENT = 'translated'`；`createAnnotationStore(bookId, code, origin, documentKey, legacyKeys?)` 新增只读回退（自己的键存在就赢，哪怕是空数组——清空的一页不会被旧数据复活）。
  - `src/client/features/workspace/split.js`：新增 `bilingualActions(chapter, key)`（纯函数，按 store 动作顺序算出「左章 PDF、右译文」的预设；左 pane 里残留的译文 tab 先关掉，因为 store 一份内容只放一个 pane）；`PaneAddMenu` 新增「译文」行（只有 Host 确认本章有译文才可点）；`SplitWorkspace` 用 `useTranslationFacts` / `refreshTranslationFacts` 取本章译文状态。
  - `src/client/app/panes/reader.js`：`openBilingual()`（关旧白纸并排 → 按 `bilingualActions` 派动作 → `setLayout: split`），并作为 `onBilingual` 传给 `ReaderView`。
  - `src/client/shared/locale.js`：新增 `workspacePaneAddTranslated`、`workspacePaneNoTranslation`（zh/en）。
  - 测试：`test/workspace-split.test.mjs` 加 8 条（预设用真实 reducer 应用、译文 tab 搬家、已存在不重复、焦点回左、菜单/接线）；`test/ink-document-scope.test.mjs` 加 8 条（译文键、历史键、`:right` 优先、章节键回退、清空不复活、框回退、不参与章节 revision）。
- 原因：P1.4 按方案 §5——双语不再是 `ReaderView` 里的 `dual` 模式，而是分栏的一个预设；两边是不同文档，各自一套 ink；页码不同步（2026-12-09 已拍板）。
- 行为：
  - 100% 顶栏翻译菜单选「双语对照」：有译文 → 切分栏（左章 PDF、右译文，焦点回左）；没译文 → 仍走原来的提示/翻译流程。
  - 分栏里 pane 的 `＋` → 「译文」：本章有译文时把译文开进该 pane；没有时灰显并提示先在阅读器翻译。
  - 译文的墨迹：新键 `pdfdesk:<annots|masks>:<书>:<章>:<页>:doc:translated`；读的时候先看新键，没有再依次看旧双语右栏 `:right`、章节键（只读兼容）；写入只进新键。阅读器 100% 的译文视图也用同一新键，所以同一份译文在两个视图里墨迹一致。
  - 页码仍不同步：左右各自翻页/缩放；退出双语 = 切回整页或关掉右 pane（不是持久 mode）。
  - `dual` 模式与 `ColumnInk` **本片未删**：入口已不再进入 dual，代码暂留（不可达），等预设手测通过后另开 P1.4b 删除。
- 契约影响：
  - locale：新增 2 个键 ×2（zh 1466→**1468**、en 1464→**1466**）；`arch-snapshot --write` 的 diff 只有这两组。
  - 存储：localStorage 键数仍 52；新增的是既有 `:doc:` 约定的取值 `doc:translated`（不是新键族）。旧键只读、不迁移、不删除。
  - 内部 API：`createAnnotationStore` 多一个可选第 5 参（默认行为不变）。
  - `/pdfdesk/*`、`src/host/**`、`package.json`、`cordis.patch.yml` 未动；`client.js` 重建 **1803.7 KB**。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node test\workspace-split.test.mjs` → 0（**60**）；`node test\ink-document-scope.test.mjs` → 0（**19**）。
  - `workspace-layout` 75、`client-modules` 9、`client-build` 16、`hook-bindings` 33、`panes-render`、`theme-scope` 7、`reader-note` 16、`reader-presence` 17、`side-jump` 14、`question-document-scope` 11、`blank-open` 3、`stores` 104、`branch-brief` 88 → 全 0。
  - `build-client --out client.js` → 0（1803.7 KB）；`node --check client.js` → 0；`arch-snapshot` → 0（`routes=113 zh=1468 en=1466 localStorage=52 endpoints=97`）；`check-routes` → 0；`check-keys` / `check-deps` → 0；`build-host-ui` → 0（151713 / 18804 字节，未变）。
  - 全套 `test/*.test.mjs` 仍只有 `prefix-confirm.test.mjs` 红（既有陈旧断言，未动 sessions）。
- 风险 / 未覆盖：
  - **真机未验**（要重启 DSH）：①顶栏「双语对照」→ 进分栏、左原文右译文；②两栏各自翻页/缩放；③在译文栏画笔/文本框，切回整页打开译文仍能看到；④旧双语右栏（`:right`）标注在译文栏仍显示，但第一次编辑后写入新键；⑤`＋ → 译文` 在有/无译文两章的行为。
  - `dual` 未删：入口已不可达，但 `dualDoc`/`ColumnInk` 代码与 CSS 仍在；P1.4b 删除需手测后进行。
  - 译文页数与章页数不同时页码各自独立（预期，不是 bug）；书签/疑问仍按章页号，译文栏上的疑问标记沿用旧行为。
  - 分栏里没有「开始翻译」入口（只有 100% 顶栏菜单会给提示）；本章没译文时 pane 菜单只灰显。
- 回退：单 commit 整体 revert（含 `client.js` 重建与快照）；新键是惰性数据，旧键未动，回退后译文视图回到章节键读法。
- 用户可见：顶栏翻译菜单里的「双语对照」现在会打开分栏——左边原文、右边译文，两栏各自翻页缩放；译文有了自己的标注层，不会和原文串页；以前双语右栏里的标注仍然看得到。
- **CHANGELOG 草稿**：双语对照改为分栏视图：原文与译文并排，各自翻页缩放；译文的标注独立保存，旧的双语标注仍然保留。

## T-20261209-25 · P1.5a 白纸：每章一张、去掉 A4 纸、不再钉页

- 入口（文件 + 函数）：
  - `src/client/features/blanks/blanks.js`：`BlankView` 不再渲染 `.md-blank-paper`（纸面/纸边/阴影去掉，墨迹坐标不变）；`ChapterBlanks` 去掉「贴/撤」按钮与 placement 时间标签，`create` 在已有白纸时直接打开那一张（不再新建）；`place` 变成只读兼容的占位；`BlankCards` 标记为退役（导出保留，P1.5b 与旧并排一起删）。
  - `src/client/features/reader/reader.js`：`newBlankHere` 先 `GET blanks`，本章已有白纸就打开最新那张，没有才 `POST`；页面图层不再挂 `BlankCards`。
  - `src/client/features/reader/side.js`：预览图层不再挂 `BlankCards`。
  - `src/client/app/theme.js`：`.md-blank-stage` 背景改用纸色 token（`--pdf-paper`，深色模式下也保持纸面，墨迹可见）；删除 `.md-blank-paper` 规则。
- 原因：2026-12-09 19:2x boss 拍板——以后**每章只有一张统一白纸**；**去掉中间 A4 纸**，变成纯净的无限画布；旧的多张**只显示最新一张**（其余留盘不显示、不合并）；**不再钉页**。spec：`PDF阅读插件-P1.5-白纸-切片spec-2026-12-09.md`。
- 行为：
  - 白纸打开后是一张无纸边、无纸影的均匀画布（纸色底），墨迹位置与之前完全一致（既有 A4 分数坐标当隐形网格，不搬数据）。
  - 「＋ 白纸」：本章已有白纸 → 打开最新那张（白纸文件条数不变）；没有 → 新建第一张。
  - PDF 页上不再出现白纸卡片；白纸列表里不再有「贴/撤」，时间显示改为更新时间；删除/导出保留。
  - 旧数据：`placement` 字段仍在磁盘里、仍能读，客户端不再写；旧的多张白纸不删不合并，界面只显示最新一张。
- 契约影响：无——locale 键、localStorage 键（52）、路由/端点、`/pdfdesk/blanks` 请求与 schema 都没变；`placement` 只是客户端不再写。`BlankCards` 仍导出但无人挂载（esbuild 因此从 bundle 里裁掉，client.js 1803.7 → **1792.5 KB**）。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `blank-open` 3、`blank-export`、`blank-modal-fit`、`blank-narrow` → 0；`workspace-split` 60、`workspace-layout` 75、`client-modules` 9、`client-build` 16、`panes-render`、`hook-bindings` 33、`theme-scope` 7 → 0。
  - `build-client --out client.js` → 0（1792.5 KB）；`node --check client.js` → 0；`arch-snapshot` → 0（`113/1468/1466/52/97`，无 diff）；`check-routes` / `check-keys` → 0；全套 `test/*.test.mjs` 仍只有 `prefix-confirm` 红（既有）。
- 风险 / 未覆盖：
  - **真机未验**：白纸打开后的观感（无纸边、纸色底、按内容居中）、深色模式、旧的多张白纸章只显示最新一张。
  - 白纸 tab 与旧「白纸并排」退役、<900px 强制 100% 属于 **P1.5b**；本刀白纸仍从「＋白纸」/右侧栏入口打开。
  - 旧的多张白纸没有找回入口（拍板：只显示最新）；需要时后续加「历史白纸」。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；不迁移、不删除任何白纸数据，回退后旧行为立即恢复。
- 用户可见：白纸变成一张没有 A4 边框的纯净画布，每章只有一张；点「＋白纸」打开的就是这张，不会越点越多；PDF 页上不再出现白纸卡片。
- **CHANGELOG 草稿**：白纸改为每章一张的无限画布：去掉中间的 A4 纸面与页面卡片，「＋白纸」打开本章已有的那张，不再每点一次多一张。

## T-20261209-26 · P1.5b-1 窄面板（<900px）强制回 100%

- 入口（文件 + 函数）：`src/client/features/workspace/split.js` 新增 `SPLIT_MIN_WIDTH = 900` 与 `useTooNarrow(ref)`（ResizeObserver 测阅读区宽度）；`src/client/app/panes/reader.js` 包一层 `.md-reader-area` 并用 `showSplit = chapter.layout === LAYOUT_SPLIT && !tooNarrow` 决定渲染分栏还是整页；`src/client/app/theme.js` 新增 `.md-reader-area`、给 `.md-split` 补 `container-name: pdfdesk-reader`、900px 规则同时隐藏 `.md-split-bar .md-view-control`。
- 原因：方案 §1.2「窄面板（<900px）强制回 100%」；P1.3 只做了 CSS 隐藏「视图」按钮，分栏在窄栏仍会挤成两半。
- 行为：阅读区（不是整个面板——右侧预览开着时阅读区更窄）≤900px 时，分栏章节渲染整页阅读器；**布局记录不改**，拉宽后自动回到分栏。测量前的一帧由 CSS 兜底（分栏里的「视图」按钮在窄栏同样隐藏）。
- 契约影响：无（locale / localStorage / 路由均未动）；`client.js` 重建 **1793.4 KB**。
- 验证：`workspace-split` → 0（**62**，新增 2 条：900px 常量与 `showSplit` 判定、阅读区实测与样式）；`panes-render`、`theme-scope` 7、`client-modules` 9、`client-build` 16、`hook-bindings` 33、`arch-snapshot`（113/1468/1466/52/97）、`check-routes`、`build-host-ui` 全 0；全套仅 `prefix-confirm` 红（既有）。
- 风险 / 未覆盖：真机未验（拉窄到 900 以下是否立即切整页、拉宽是否恢复分栏、右侧预览打开时的判定）；`useTooNarrow` 依赖 ResizeObserver，老宿主无该 API 时保持分栏（与 P1.3 一致）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）。
- 用户可见：窗口/面板变窄时，分栏自动回到整页阅读；拉宽后分栏回来，布局不用重设。
- **CHANGELOG 草稿**：面板窄于 900px 时自动使用整页阅读，拉宽后恢复分栏。

## T-20261209-27 · P1.5b-2 白纸成为分栏 tab；退役旧「白纸并排」与「导入白纸」

- 入口（文件 + 函数）：
  - `src/client/features/workspace/layout.js`：新增 `blankTabActions(chapter, key)`（纯函数：左 pane 若占着 blank 先关掉 → `openTab` 右 pane `{ kind: 'blank' }` → `focusPane` 右 → `setLayout: split`），导出。
  - `src/client/features/workspace/split.js`：`PaneAddMenu` 新增「白纸」行（`onBlank`）；`SplitPane` 遇到 `tab.kind === 'blank'` 时渲染 `BlankPane`（不挂 `SidePdfView`），`onClose` 关该 tab；`SplitWorkspace` 新增 `openBlank` 并传给两个 pane。
  - `src/client/features/blanks/blanks.js`：`BlankPane` 改为「本章最新白纸」加载器（tab 无 id：先 GET 列表取最新，再按 id 取 marks；无纸时给「＋ 白纸」新建；已有纸但读取失败只报错、不再提供新建，避免长第二张）；删 `BlankCards`、`BlankPicker` 及其导出。
  - `src/client/features/reader/reader.js`：删旧并排的 `blankPane` 校验、`blankSplit` 状态/拖拽、`--md-blank-pane` 渲染、`BlankPane`/`BlankPicker` 渲染与「导入白纸」按钮；`newBlankHere` 仍负责「有纸取最新、无纸新建」，然后经 `requestDeskOpen` 交给工作台开成右 pane 的 blank tab。
  - `src/client/features/reader/view-prefs.js`：删 `readBlankSplit`/`writeBlankSplit`；`pdfdesk:blankSplit` 只保留 `layout.js` 的「首次读作 defaultRatio」。
  - `src/client/features/sessions/navigation.js`：`openBlankPane` 分支换成 `blankTabActions(chapterLayout(getWorkspace(), key), key)` 派发；章节白纸列表、右栏白纸 tab、工具栏＋白纸三个入口都落到分栏右 pane。
  - `src/client/app/use-workbench.js`：删 `blankPane`/`closeBlankPane`/`openBlankPane` 状态与「切回本面板清空白纸」的 `panelInfo` 订阅；`paneProps` 与导航依赖同步收口。
  - `src/client/app/panes/reader.js`：删 `blankPane`/`closeBlankPane` 的透传与两处「进分栏先关旧白纸」调用。
  - `src/client/features/workspace/tabs.js`：100% 的 tab 条只显示有 reader target 的 tab（`blank`/`chat` 隐藏但保留在记录里）；关掉当前 tab 时用 `showableIndex` 跳到最近的可显示 tab，找不到才退出阅读器。
  - `src/client/app/theme.js`：删 `.md-blank-card*`、`--md-blank-pane`/`.md-blank-pane`、`.md-blank-grip`、`.md-blank-back-row` 与 760px 白纸全屏规则。
  - `src/client/shared/events.js`：退役 `EDIT_BLANK_EVENT`（`pdfdesk:edit-blank`，唯一监听者 `BlankCards` 已删、已无发送方；boss 拍板）。
  - `src/client/shared/locale.js`：只改值 `blankNewHint`（去掉「A4」，因为 P1.5a 已去掉 A4 纸）。
- 原因：P1.5 切片 spec §2（P1.5b-2）——白纸是分栏里的一个 tab，每章一张、取最新；「＋白纸」切分栏并开进右 pane；旧「白纸并排」整套退役。旧「导入白纸」仍在写 placement 而卡片层已删，点完无可见效果，经 boss 确认一并退役。
- 行为：
  - 100% 工具栏「＋ 白纸」：本章有纸 → 直接切分栏、右 pane 开「白纸」tab 并聚焦；没有纸 → 先建一张再打开（P1.5a 的每章一张语义不变）。
  - 分栏里每个 pane 的 `＋` 菜单新增「白纸」行；无纸的空章在 tab 里显示「＋ 白纸」+「还没有白纸」，点一下即建。
  - 章页面白纸列表「打开」、右侧栏白纸 tab 也走同一入口，落点从旧的右侧并排改为分栏右 pane。
  - 100% 的 tab 条不再显示白纸/会话 tab；回到 100% 后再进分栏，白纸 tab 仍在（布局记录不丢）。
  - 阅读区 ≤900px 仍按 P1.5b-1 回落整页，白纸 tab 随之隐藏；拉宽自动回分栏。
  - 旧「导入白纸」按钮与 `BlankPicker` 消失；`BlankCards` 与全部旧并排 CSS 删除。
- 契约影响：
  - locale 键结构、数量未变（zh 1468 / en 1466，只改 `blankNewHint` 的值）；localStorage 键仍 52；路由 113 / 前缀 2 / endpoints 97 不变；`/pdfdesk/*`、`src/host/**`、`package.json`、`cordis.patch.yml` 未动。
  - 事件登记表少 1 条（`pdfdesk:edit-blank`），`events` 守卫 19 条仍全 0；boss 已确认该事件无发送方、属历史僵尸。
  - `pdfdesk:workspace` 的 `blank` tab 形状不变（`{ kind: 'blank' }`，无 id）；旧 `pdfdesk:blankSplit` 仍只作 `defaultRatio` 种子，不写。
  - 浏览器端内部组件 `BlankPane` 的入参从 `{ id }` 改为「无 id、取最新」；`BlankPicker` 导出删除；均不在公开包接口。
  - `client.js` 重建 **1783.8 KB**（上一提交 1793.4 KB）。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node test\workspace-split.test.mjs` → 0（**80**：新增 blank 预设 7 条、100% 过滤 3 条、旧并排退役/菜单/接线/事件退役 8 条；原「进入分栏关旧白纸」1 条改为断言其不再存在）。
  - `node test\workspace-layout.test.mjs` → 0（**81**，新增 `blankTabActions` 6 条）；`blank-open` 3、`blank-export` 10、`blank-modal-fit` 7/7、`events` 19、`client-modules` 9、`client-build` 16、`hook-bindings` 33、`panes-render`、`theme-scope` 7 → 全 0。
  - 全套 `test/*.test.mjs`（共 68 个文件）仍只有 `prefix-confirm.test.mjs` 红（既有陈旧断言，未动 sessions）。
  - `node scripts\build-client.mjs --out client.js` → 0；`node --check client.js` / `node --check index.js` → 0；`src/host/**` 逐个 `node --check` → 0。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=113 zh=1468 en=1466 localStorage=52 endpoints=97`，无 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 names）；`check-keys` / `check-deps` → 0。
  - `node scripts\build-host-ui.mjs` → 0（`host-ui.cjs` 151713 / `host-ui.css` 18804 字节，与改动前一致；受限沙箱下 spawn EPERM，放行一次后通过）。
  - 删除 `test/blank-narrow.test.mjs`（它断言的 760px 白纸全屏规则随旧并排一起退役）。
- 风险 / 未覆盖：
  - **真机未验**（`client.js` 是装载产物，必须重启 DSH；不承诺 HMR）：①工具栏＋白纸 → 分栏右 pane 出现白纸 tab 且可写；②分栏 `＋ → 白纸`、空章「＋ 白纸」新建；③章列表/右侧栏白纸入口的落点；④白纸 tab 里保存/关 tab/再打开看笔迹；⑤100% 条不显示白纸 tab；⑥≤900px 回落整页后白纸 tab 隐藏、拉宽回来。
  - 多张旧白纸的章：blank tab 永远取最新一张（spec §2.1），章列表里点旧纸也只会打开最新那张——旧纸仍可导出/删除，但没有「按 id 打开」的入口；需要时另开「历史白纸」。
  - 「导入白纸」退役后，旧 `placement` 字段仍只读兼容；locale 里 `blankPin*` / `blankBackToPdf` / `blankSplitLabel` 等键保留但已无界面引用（删键属契约变更，未做）。
  - 分栏里白纸与 PDF 同时开着时的滚动/焦点/窄 pane 观感未目视；白纸 tab 与译文/产物 tab 混排时的宽度未目视。
  - 白纸 tab 不随 `BLANKS_CHANGED_EVENT` 热刷新（旧 `BlankPane` 也没有此行为）；在别处删掉本章白纸后，已开着的 tab 仍显示旧内容，重开 tab 才刷新。
- 回退：单 commit 整体 revert（含 `client.js` 重建、测试与删除的 `blank-narrow`）；不迁移、不删任何白纸数据；回退后旧并排/`BlankPicker` 回归，`pdfdesk:edit-blank` 需随 events 表一起恢复。
- 用户可见：白纸现在开在分栏的右栏里，是一个「白纸」标签；点「＋ 白纸」自动切到分栏并打开它，本章已有白纸就直接用那张；分栏每个栏的「＋」里也能加白纸；原来的「导入白纸」和页面上的白纸卡片都不见了。
- **CHANGELOG 草稿**：白纸改成阅读器分栏里的一个标签页，点「＋白纸」直接开在右栏，每章一张、打开最近的一张；不再有「导入白纸」和页面上的白纸卡片。

## T-20261209-28 · P1.5b-2 手测返修：分栏布局被书卷拆分 CSS 劫持 + 视图菜单被标签条压住

- 入口（文件 + 函数）：
  - `src/client/app/theme.js`：分栏工作区的容器类 `.md-split` / `.md-split-body` 改名 `.md-workspace-split` / `.md-workspace-split-body`（规则本身不变）；`.md-reader-bar` 的 `z-index` 41 → **42**（`.md-reader-subbar` 与 `.md-workspace-tabrow` 仍 41）。
  - `src/client/features/workspace/split.js`：`SplitWorkspace` 的 `section` 与 body 改用新类名；其余 `.md-split-bar` / `.md-split-pane` / `.md-split-tabs` / `.md-split-divider` / `.md-split-doc` 不动。
  - `test/workspace-split.test.mjs`：样式断言改用新类名，新增两条回归（不借用书卷拆分对话框的类名；顶栏 z-index 高于标签条）。
- 原因（2026-12-09 20:2x boss 手测）：①分栏挤在右上角、顶栏掉到中间；②点「视图」下拉被上方标签条盖住。
- 根因：
  1. **类名撞车**：书卷拆分对话框（`features/split/dialog.js`）用 `.md-split`（`display:grid; grid-template-columns: 1fr 280px`）和 `.md-split-body`（`padding:14px 16px`），P1.3 的工作区分栏也用了同名类。对话框规则在样式表更后面，同优先级后来者赢，于是工作区的 `position:absolute/inset:0/flex-column` 被覆盖成 grid：全局栏落进第一列并垂直居中，两个 pane 落进 280px 的右列——正是截图里的「挤在右上角」。反过来，对话框也吃到了工作区的 `position:absolute` 与 3 列 grid，自 P1.3 起同样坏掉；改名后两边各归各。
  2. **层级**：`.md-reader-bar` 与 `.md-workspace-tabrow` 都是 `z-index:41` 的 flex item，标签条在 DOM 里更靠后，所以「视图」下拉（虽在 bar 的 z 60 里）整个被标签条盖住。顶栏抬到 42 即可。
- 契约影响：无（纯浏览器端 CSS/类名；locale、localStorage、路由、事件表均未动）；`client.js` 重建 **1784.3 KB**。
- 验证：
  - `node test\workspace-split.test.mjs` → 0（**83**，新增 3 条回归：不借用书卷拆分对话框的类名、顶栏 z-index 高于标签条、拆卷对话框仍保留自己的 `.md-split` 与 grid）；`workspace-layout` 81、`client-build` 16、`client-modules` 9、`hook-bindings` 33、`panes-render`、`theme-scope` 7、`events` 19、`blank-open` 3 等全 0。
  - 全套 `test/*.test.mjs`（68 个文件）仍只有 `prefix-confirm` 红（既有陈旧断言）。
  - `build-client` 0；`node --check client.js` 0；`arch-snapshot` → 0（`113/1468/1466/52/97`，无 diff）；`build-host-ui` → 0（151713 / 18804 字节，未变；受限沙箱 EPERM，放行一次后通过）。
  - 静态 CSS 探针（`.dsh-scratch/p15b2/probe.mjs`，真实 `theme.js` CSS + 组件的真实类名，无头 Edge 1440×900）→ 通过：`.md-workspace-split` 盒 = 阅读区 1440×900；顶栏 1440×53 在顶；body 从 y=53 起、高 847；两 pane 各 716 + 8px 分隔条；「视图」菜单与标签条重叠处 `elementFromPoint` 命中的是 `md-view-row`（菜单在标签条之上），顶栏 z=42 / 标签条 z=41。
- 风险 / 未覆盖：真机未验——重启 DSH 后确认分栏铺满、全局栏在顶、两个 pane 左右并排、拖分隔条仍可用、「视图」下拉不再被标签条盖住；书卷拆分对话框（拆卷）也需顺手看一眼是否恢复原样（本片只改类名，未动其逻辑）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯 CSS/类名，无数据。
- 用户可见：分栏恢复为一整块：全局栏在顶部，左右两个 pane 平铺；点「视图」下拉能正常露出。
- **CHANGELOG 草稿**：修复分栏视图的布局：两栏铺满阅读区、顶部栏不再掉到中间，「视图」下拉不再被标签条遮挡；拆卷对话框的版式也一并恢复。

## T-20261209-29 · P1.5b-2 手测第二轮：分栏初始比例回到 50/50；视图改成两张图三个点击区

- 入口（文件 + 函数）：
  - `src/client/features/workspace/layout.js`：删 `readBlankSplitSeed()`（不再读 `pdfdesk:blankSplit`）；新增 `migrateSeededRatio(layout)`：`defaultRatio !== 0.5` 时把 `defaultRatio` 和仍等于它的章节 `ratio` 一次性归到 0.5，其它章节保留用户拖过的比例；`readWorkspaceStorage()` 迁移后立即写回；导出 `migrateSeededRatio`。
  - `src/client/features/workspace/tabs.js`：`ViewMenu` 的下拉从两行文字改为**两张布局图**：整页图（1 个按钮）+ 分栏图（左/右两个半区按钮）；`pick(mode, pane)`；当前布局的图高亮，分栏图里当前焦点半区高亮；无 `onPick` 时自己 dispatch `setLayout` / `focusPane`。
  - `src/client/app/panes/reader.js`：`switchView(mode, pane)` 接受半区；从 100% 进分栏后按点击的半区 `focusPane`；已在分栏时只切焦点。
  - `src/client/features/workspace/split.js`：分栏全局栏的 `ViewMenu.onPick` 也接半区，点分栏图左/右只切焦点；补 `LAYOUT_SINGLE` import。
  - `src/client/app/theme.js`：`.md-view-menu` 宽度 128→196；新增 `.md-view-thumbs` / `.md-view-thumb` / `.md-view-figure` / `.md-view-page` / `.md-view-half` / `.md-view-caption` 与选中/焦点样式。
  - `src/client/shared/locale.js`：新增 `workspaceViewSplitLeft` / `workspaceViewSplitRight`；`workspaceViewSplitHint` 值从「分栏将在下一片实现」改为「分栏：点左/右栏聚焦该栏」。
  - `src/client/shared/storage-keys.js`：`BLANK_SPLIT_KEY` 仅保留为退役常量（注释标明不再读）。
  - `test/workspace-layout.test.mjs`：删旧 seed 断言，新增 6 条迁移断言；`test/workspace-split.test.mjs`：新增 4 条视图图/三热区/焦点/迁移断言，更新 1 条旧 seed 断言；`test/arch/snapshot.json` 用 `--write` 更新。
- 原因（2026-12-09 21:0x boss 手测）：①分栏不是 50/50，左侧明显小；拖分隔条会变，说明比例来源是旧值。查 boss 真实 localStorage 得到 `defaultRatio=0.382`、`c01.ratio=0.382`——正是旧「白纸并排」的 `pdfdesk:blankSplit` 被当成了新分栏的种子。②「视图」仍是两行文字，boss 要的是两张布局图、三个点击区（整页图 + 分栏图左/右半）。
- 行为：
  - 新记录 / 仍带旧种子的记录：分栏从 **50/50** 开始（`0.382` 这类旧值一次性归 0.5，并写回）；用户拖过的章节比例不动。
  - 视图下拉：左「整页」图点一下切 100%；右「分栏」图分成左右两个半区，点哪半就切到分栏并聚焦哪栏；已在分栏时点半区只换焦点；当前布局/焦点有高亮。
- 契约影响：
  - locale：新增 2 键 ×2（zh 1468→**1470**、en 1466→**1468**），`workspaceViewSplitHint` 只改值；`arch-snapshot --write` 的 diff 只有这三处。
  - localStorage：键数 52→**51**——`pdfdesk:blankSplit` 不再被读取（常量保留，旧值不影响），这是本次迁移的必然结果；`pdfdesk:workspace` schema 未变（仍是 version 1）。
  - `/pdfdesk/*`、`src/host/**`、`package.json`、`cordis.patch.yml` 未动；`client.js` 重建 **1789.9 KB**。
- 验证：
  - `workspace-layout` → 0（**86**：6 条迁移/幂等/写回 + 原 reducer/校验）；`workspace-split` → 0（**87**：2 图 3 热区、半区 pick、100%/分栏两侧 focus、迁移接线）；`client-build` 16、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7、`events` 19、`blank-open` 3、`blank-export` 10、`blank-modal-fit` 7/7 → 全 0。
  - 全套 `test/*.test.mjs`（68 个文件）仍只有 `prefix-confirm` 红（既有陈旧断言）。
  - `arch-snapshot` → 0（`113/1470/1468/51/97`）；`check-routes` 21 files / 36 names；`check-keys` / `check-deps` 0；`build-host-ui` 0（151713 / 18804 字节，未变；EPERM 放行一次）。
  - 无头 Edge 挂载**真实 `ViewMenu`**（React + 真实 CSS）探针 `.dsh-scratch/p15b2/view-probe.mjs`：旧记录 `0.382` → 读后 `defaultRatio=0.5`、`c01.ratio=0.5` 且已写回；菜单 2 个缩略图、2 个半区；点击半区分别回调 `['split',0]` / `['split',1]`，点整页回调 `['single',null]`，点后菜单关闭；分栏图 active、焦点半区有高亮。
  - `.dsh-scratch/tester-u1/view-menu.png`（真实组件截图，已注入 zh：图下是「整页 / 分栏」，分栏图左半有焦点框）。
- 风险 / 未覆盖：
  - **真机未验**：重启后 c01 应从 50/50 开始（旧的 0.382 被迁移）；拖分隔条后比例仍记在本章；视图两张图的三热区/高亮在真实 host 字体与缩略尺寸下目视一次。
  - 迁移只做一次：旧记录里 `defaultRatio` 不是 0.5 的，都会归 0.5；如果用户曾把某章拖到**恰好等于**旧默认值（0.382），那章也会被归 0.5（本次 boss 的 c01 就是这种情况，符合预期）。之后任何拖拽都不会再触发迁移。
  - localStorage 键数 52→51 是「不再读 `blankSplit`」的计数变化，不是删除用户数据；旧键若还在磁盘上不会被清理。
  - 视图缩略图在 1280 / 1600 / 1920 三档宽度与深色模式下的观感未目视（组件截图只跑了 1440 亮色）。
- 回退：单 commit 整体 revert（含 `client.js` 重建、snapshot 与测试）；回退后旧 `blankSplit` 种子恢复、视图回到文字行；不迁移/不删除任何白纸数据。
- 用户可见：分栏默认回到左右各一半，拖过分隔条的章仍记得自己的比例；「视图」变成两张小布局图——点整页切 100%，点分栏图的左半/右半切分栏并聚焦那一栏。
- **CHANGELOG 草稿**：分栏默认 50/50，旧白纸并排留下的比例会一次性重置；「视图」改成两张布局示意图：整页一张，分栏一张分左右两半，点哪半就进分栏并聚焦哪栏。

## T-20261209-30 · P1.5b-2 第三轮：分栏图半区改成「放置当前文档」；章节页进入强制单栏

- 入口（文件 + 函数）：
  - `src/client/features/workspace/layout.js`：新增 `placeTabActions(chapter, key, tab, pane)`（纯函数）：把一份 tab 放到指定 pane；若它还在另一 pane，先 `closeTab` 那边再 `openTab` 目标 pane，然后 `focusPane` + `setLayout: split`；tab 为 null 时只聚焦 + 切分栏。
  - `src/client/app/panes/reader.js`：`switchView(mode, pane)` 不再固定把文档放左 pane；100% 里点分栏图哪半，就把当前 reader 文档（`layoutTabOfDocument`）放到哪半，另一半留空。
  - `src/client/features/workspace/split.js`：分栏全局栏的 `ViewMenu.onPick` 把焦点 pane 的当前 tab 移到点的那半（store 一份内容只能在一个 pane，原 pane 失去它）。
  - `src/client/features/sessions/navigation.js`：`openPdf`（章节页「打开 PDF」「继续阅读」「已有译文」都走它）在 `openReader` 前若该章记录是 split，先 `setLayout: single`——从章节页进入一律单栏。
  - 测试：`workspace-layout` 新增 8 条 `placeTabActions` 断言；`workspace-split` 把「进分栏保持文档」「半区只切焦点」两条改成放置断言，新增章节页强制单栏断言。
- 原因（2026-12-09 21:3x boss 第三轮手测）：点「分栏图」左/右半目前只是把焦点切过去，文档仍固定在左 pane；boss 要的是**点哪半就把当前 PDF/白纸/译文/产物放到哪半**。并确认：从章节页点「打开 PDF」进入时永远单栏，即使这章上次是分栏（分栏只在阅读器里手动切）。
- 行为：
  - 100% 阅读中：视图 → 点分栏图左半 → 当前文档在左、右空；点右半 → 当前文档在右、左空。
  - 分栏中：视图 → 点另一侧半区 → 焦点栏的当前 tab 移到那侧（原栏失去它，内容不复制）；点同侧只聚焦。
  - 章节页「打开 PDF / 继续阅读 / 已有简体中文译文」：即使该章上次是分栏，也先切回单栏再打开；已存的 pane/tab 不丢，之后在阅读器里再切分栏会恢复。
- 契约影响：无——locale 键、localStorage 键、`pdfdesk:workspace` schema、路由、事件表均未动；`client.js` 重建 **1791.1 KB**；快照仍 `113/1470/1468/51/97`。
- 验证：
  - `workspace-layout` → 0（**94**：新增放置/移动/空 tab/白纸/产物 8 条）；`workspace-split` → 0（**87**：半区放置 + 分栏栏移动 + 章节页强制单栏）；`client-modules` 9、`client-build` 16、`theme-scope` 7、`hook-bindings` 33、`events` 19、`blank-open` 3 等全 0。
  - 全套 `test/*.test.mjs`（68 个文件）仍只有 `prefix-confirm` 红（既有）。
  - `arch-snapshot` → 0；`check-routes` / `check-keys` / `check-deps` → 0；`build-host-ui` 0（151713 / 18804 字节，未变；EPERM 放行一次）。
- 风险 / 未覆盖：
  - **真机未验**：100% 点左/右半的落点、分栏中点另一侧把当前 tab 搬过去、从章节页进入始终单栏、再手动切分栏能恢复之前的 pane/tab。
  - 「放置」是**移动**不是复制（store 契约一份内容只在一个 pane）；如果目标 pane 已有同内容，不会新增第二份。
  - 章节页强制单栏只影响章节页入口；阅读器内的「视图」/右侧栏「在工作台打开」仍按原逻辑，不主动改单栏。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；无数据迁移。
- 用户可见：视图 → 分栏图，点左半就把你正在看的 PDF/白纸放到左栏，点右半就放到右栏；从章节页打开 PDF 永远先进单栏，想并排再手动切分栏。
- **CHANGELOG 草稿**：分栏的左右半现在用于放置当前文档：点哪半就放到哪半；从章节页打开 PDF 总是先进入单栏，分栏改为阅读器内手动切换。

## T-20261209-31 · P1.5b-2 第四轮：分栏→主栏的「正在载入 PDF…」卡死；退出交接丢文件名

- 入口（文件 + 函数）：
  - `src/client/features/reader/panel.js`：`useReaderPanel` 的文档加载 effect 依赖键从 `bookId|code|name|attempt` 改为 `bookId|code|name|variant|attempt`。
  - `src/client/features/workspace/layout.js`：`layoutTabTarget` 对 `reader` / `translated` 保留 `base.fileName`（以前强制置空，退出分栏重建 reader 时顶部文件名变成 `-.pdf`）。
  - `src/client/features/workspace/split.js`：`SplitWorkspace` 的 `base` 增加 `fileName`（取 `props.reader.fileName`），让 `exitTargetOf` 交回的 target 带上章节文件名。
  - 测试：`workspace-layout` 加 2 条 `layoutTabTarget` 文件名保留；`workspace-split` 加 2 条（退出 target 带文件名、panel 加载键含 variant）。
- 原因（2026-12-09 21:5x boss 截图）：从分栏切回主栏时停在「正在载入 PDF…」，顶部是 `-.pdf`、页码 `1 / ?`。根因两层：
  1. 加载 effect 的 key 不含 `variant`。原文件与译文共用 `name: ''`、`attempt` 在切换时又归 0，所以从译文/原文件互相切换时 `reader` 状态被重建为 `phase:'loading'`，但 effect 的 key 没变、**不会去加载**，永远停在载入中；同一份文档的正常分栏→主栏也会被这类状态污染。
  2. `exitTargetOf` 交回的 target 没有 `fileName`（`layoutTabTarget` 强制置空），重建 reader 后顶部显示 `-.pdf`。
- 行为：
  - 同一份文档（同 name + variant）从分栏回主栏：不重建 reader，直接复用已解析的 `readerDoc`，不出现载入态。
  - 原文 ↔ 译文切换（或退出到另一份文档）：加载 effect 按 variant 重新加载正确文件；分栏里刚看过的译文/原文仍走 `sharedDocuments` 的 30 秒 linger，通常直接复用已解析文档，只有必要的短暂加载。
  - 退出交接保留章节文件名，顶部不再出现 `-.pdf`。
- 契约影响：无——locale、localStorage、路由、事件表均未动；`client.js` 重建 **1791.3 KB**；快照仍 `113/1470/1468/51/97`。
- 验证：
  - `workspace-layout` → 0（**96**）；`workspace-split` → 0（**89**）；`client-modules` 9、`client-build` 16、`theme-scope` 7、`hook-bindings` 33、`events` 19、`blank-open` 3 等全 0。
  - 全套 `test/*.test.mjs`（68 个文件）仍只有 `prefix-confirm` 红（既有）。
  - `arch-snapshot` / `check-routes` / `check-keys` / `check-deps` → 0；`build-host-ui` 0（151713 / 18804 字节，未变；EPERM 放行一次）。
- 风险 / 未覆盖：
  - **真机未验**：分栏→主栏不再出现常驻「正在载入 PDF…」；原文↔译文切换能加载正确文件；顶部文件名正常；同一文档回主栏无闪载入。
  - 原文↔译文这种**不同文件**的切换仍需一次加载（缓存命中时很快），不是 bug；同一文档不应再加载。
  - 加载 effect 的 key 现在多了 variant；若其它地方依赖旧 key 的“不重载”行为（例如切译文但想保留原文档），会改成正确重载。
- 回退：单 commit 整体 revert（含 `client.js` 重建）。
- 用户可见：从分栏切回主栏不再卡在「正在载入 PDF…」，顶部也不再显示 `-.pdf`；原文和译文来回切会加载正确的文件。
- **CHANGELOG 草稿**：修复分栏切回主栏时的载入卡死与 `-.pdf` 文件名；原文/译文切换现在会加载正确的文档。

## T-20261209-32 · 分栏「＋」产物组默认折叠 + 白纸 pane 去掉栏内 ×（P1.5b 收尾）

- 入口：`src/client/features/workspace/split.js` 的 `PaneAddMenu`（CSS `.md-pane-menu-toggle` / `.md-pane-menu-caret`，旧 `.md-pane-menu-title` 删除）、`SplitPane` 的 `BlankPane` 调用；`src/client/features/blanks/blanks.js` 的 `BlankPane`（不再转发 `onClose`）
- 原因：boss 2026-12-09 22:10 手测提的两条收尾——①章产物多时 `＋` 菜单过长，产物组应可折叠且默认折叠；②白纸 pane 工具栏上的 × 与 tab 条上的 × 重复。
- 行为：
  - `＋` 菜单里「本章产物」变成一行可展开的分组标题（`aria-expanded`，箭头 ▸/▾），**每次打开菜单都是折叠态**（菜单关闭即卸载，状态自然复位）；展开后才渲染产物行，没有产物时展开显示「暂无产物」。
  - 白纸 tab 不再给 `BlankPane` 传 `onClose`，`BlankView` 的栏内 × 因此只在右侧栏（`BlankSideView`）出现；分栏里关白纸只用 tab 条的 ×。
- 契约：无——未新增/删除 locale 键（zh=1470 / en=1468），未动路由、事件、存储键；`arch-snapshot` routes=113 zh=1470 en=1468 localStorage=51 endpoints=97 零 diff。
- 验证：
  - `node test\workspace-split.test.mjs` → 0（**97**，新增 8 条：SSR 渲染 `PaneAddMenu` 默认折叠、无产物行/无空态、toggle 只有一处、白纸 pane 不收盘 verb、栏内 × 只在右侧栏、新 CSS 类存在且旧 `.md-pane-menu-title` 已删）
  - `node test\workspace-layout.test.mjs` / `blank-open` / `blank-export` / `blank-modal-fit` / `client-modules` / `client-build` / `theme-scope` / `hook-bindings` / `panes-render` / `events` → 均 0
  - `node scripts\arch-snapshot.mjs` → 0；`node scripts\build-client.mjs --out client.js` → 0（1791.3 → **1792.1 KB**）；`node scripts\build-host-ui.mjs` → 0（151713 / 18804 字节，未变；沙箱 EPERM 后放行一次）；`node --check client.js` → 0
- 风险 / 未覆盖：
  - **真机未验**（客户端改动要重启 DSH）：菜单展开/折叠的观感、白纸 pane 工具栏是否真的不再出现 ×。
  - 右侧栏的 `BlankSideView` 仍保留栏内 ×（它是右侧栏的关闭动作，不是 pane）；如也想统一去掉，另行拍板。
  - 产物分组折叠状态不持久化（每次打开菜单都折叠）——这是「默认折叠」的直接结果。
- 回退：单 commit 整体 revert（含 `client.js` 重建）。
- 用户可见：`＋` 菜单不再被一长串产物撑开，点「本章产物」才展开；分栏里的白纸工具栏不再重复一个 ×。
- **CHANGELOG 草稿**：分栏 `＋` 菜单的「本章产物」改为默认折叠、点开才列出；白纸分栏 tab 去掉了多余的关闭按钮。

## T-20261209-33 · 聚焦高亮改中性灰 + 分栏 pane 工具栏跟随右侧栏隐藏逻辑（boss 22:2x）

- 入口：`src/client/app/theme.js`（`.md-workspace-tab[data-on='true']`、`.md-split-pane[data-focus='true'] .md-split-tabs`）；`src/client/features/reader/side.js`（`hideTools`、pane 的 `onContextMenu`、`menuActions` 的 pane 过滤）
- 原因：boss 22:2x —— ①活动 tab 与聚焦 pane 的纯蓝高亮太显眼，改成像 Edge 标签那样的灰；②分栏的工具栏也要能隐藏、跟主栏（右侧栏）的逻辑一致。
- 行为：
  - 活动 tab：蓝边 + 10% 蓝底 → `--pdf-border` 描边 + `--pdf-bg-sub` 浅灰底；100% 与分栏共用同一规则（都变灰）。
  - 聚焦 pane：tab 条顶部 2px 蓝线 → `--pdf-border-strong` 中性线。
  - 分栏 pane 的工具栏复用右侧栏的全局偏好 `pdfdesk:side-toolbar`：隐藏时 pane 不再强制显示工具条，各自出现 ⋯ 手柄，点开同一套菜单（菜单里「显示工具条」可恢复）；pane 里右键也能打开该菜单（此前 pane 右键被禁用）。
  - pane 菜单按场景裁剪：分栏里不出现「会话」「在桌面打开」「关闭右侧栏 tab」，产物 pane（只读）不出现画笔记工具组；其余翻页/缩放/模式/纸张/增强/重载/工具条开关照旧。
- 契约：无新增/删除 locale 键、路由、事件、存储键；未新增 localStorage 键（复用 `pdfdesk:side-toolbar`）。`arch-snapshot` 计数不变。
- 验证：
  - `workspace-split` → 0（**104**，新增 7 条：活动 tab 中性色、聚焦 pane 中性线、pane 跟随全局偏好、⋯ 手柄、右键菜单、pane 菜单裁剪、无右侧栏关闭行）
  - `client-build` 16、`client-modules` 9、`workspace-layout` 96、`theme-scope` 7、`hook-bindings` 33、`panes-render`、`reader-note` 16、`side-jump`、`question-document-scope`、`ink-document-scope`、`blank-open` 3、`blank-export` 10、`blank-modal-fit` 7、`events` 19、`empty-shelf` → 均 0
  - `arch-snapshot` → 0；`node scripts\build-client.mjs --out client.js` → 0（1792.1 → **1792.4 KB**）；`node --check client.js` → 0
- 风险 / 未覆盖：
  - **真机未验**（客户端改动要重启 DSH）：灰高亮在浅色/深色下的观感；隐藏工具条后 ⋯ 手柄能否在 pane 里点开菜单；pane 右键菜单是否与指针手势冲突。
  - 隐藏偏好是全局的：在分栏里隐藏会同时隐藏右侧栏的工具栏（同一偏好，符合「跟随主栏」）；如果希望分开，另开一片。
  - 视图下拉里选中半区的蓝框（③）按拍板未改。
- 回退：单 commit 整体 revert（含 `client.js` 重建）。
- 用户可见：分栏的活动 tab 与聚焦标记不再是一块蓝色，而是浅灰；分栏里也能像右侧栏一样隐藏工具条，隐藏后点 ⋯ 找回。
- **CHANGELOG 草稿**：分栏导航改用中性的灰色选中态；分栏的工具栏可以隐藏，跟随右侧栏的同一个开关。

## T-20261209-34 · 白纸导入（图片 / 白纸文件）+ 另存白纸文件（P1.5c）

- 入口：新增 `src/client/features/blanks/sheet-file.js`（文件格式、导入校验、图片落点）；`src/client/features/blanks/blanks.js`（`BlankView` 的导入按钮/隐藏 file input/图片层/拖动/缩放/删除/键盘）、`src/client/features/blanks/export.js`（`exportSheetJson`、`blankBounds` 与 `blankSvg` 支持 `<image>`、`px`→`sheetPx`）、`src/client/app/theme.js`（图片层与选中框、`.md-blank-notice`）、`src/client/shared/locale.js`（zh/en 各 +10 键）、`src/host/stores/blanks.js`（`sanitizeImage`、`MAX_IMAGE_CHARS`、`kind: 'image'`）
- 原因：boss 22:2x —— 白纸只有导出（PNG）没有导入；要求允许导入图片和白纸文件，「像贴在白纸上一样」；后期还要做「从当前 PDF 页提取」（另开一片）。拍板（22:2x）：白纸文件 = JSON，导入追加到当前白纸；图片 png/jpeg/webp 内嵌 data URL，居中、可拖动/等比缩放/删除、一步撤销。
- 行为：
  - 白纸工具栏新增「导入图片/白纸」（hidden `<input type="file" multiple>`）与「另存白纸文件」；导出 PNG 仍原样保留。
  - 图片：先缩到长边 ≤1400px（PNG 保透明、其余 JPEG 0.82；data URL 超 4 MB 再降质），内嵌进章节白纸 JSON；贴当前视图中心、单轴 ≤0.6 张 A4、保持像素比例。手型工具下可拖动/右下角等比缩放/选中后 Delete·Backspace 或 × 删除，每次操作一步撤销；选画笔时图片不接收指针事件，可直接在图片上画。
  - 白纸文件：`<标题>.白纸.json` = `{ version: 1, kind: 'pdfdesk-blank', title, size, elements }`。导入把元素追加到当前白纸（一步撤销）；同时接受 `.pdfdesk/blanks/<书>/<章>.json`（取第一张有内容的）与裸 elements 数组。元素先过客户端白名单：坐标夹在 ±1000；图片只收 png/jpeg/webp 的 data URL；text/shape/stroke 保留已知字段，畸形条目丢弃。
  - 导出：`blankBounds`/裁剪框把图片算进去；`blankSvg` 先画 `<image>` 再画笔迹（与编辑器「图在墨下」一致），PNG/卡片缩略图都带上贴图。
- 契约：
  - **存储 schema 扩展（要素级）**：白纸 `elements` 新增 `kind: 'image' { x, y, w, h, src, opacity? }`，`src` 仅收 `data:image/(png|jpeg|webp);base64`，单张 ≤ `MAX_IMAGE_CHARS`（4,000,000 字符，路由 8 MiB body 内）。旧版插件读到未知 kind 会丢弃，**若旧版打开再保存会把图片删掉**——回退/降级时注意。
  - 路由、事件名、存储键、localStorage 键均未变（`routes=113` / `endpoints=97` / `localStorage=51`）。
  - locale：zh 1470 → **1480**、en 1468 → **1478**（两表同步；新增 `blankImport` / `blankFileImportHint` / `blankImportDone` / `blankImportFailed` / `blankImportEmpty` / `blankExportFile` / `blankExportFileHint` / `blankImageHint` / `blankImageDelete` / `blankImageResize`；旧退役键 `blankImportHint` 未动，新键特意改名为 `blankFileImportHint` 避免覆盖）。`arch-snapshot --write` 已更新（测试里说明了理由）。
  - 为让 `check-client-modules` 正确解析 `export.js`（它不识别正则字面量里的引号，此前把整个文件当字符串跳过），`esc` 的字符类改为 `\u0022\u0027`、`px()` 改名 `sheetPx()`，行为完全等价；这不是顺手重构，否则新增的导入/导出声明会被守卫误报。
- 验证：
  - 新增 `test/blank-sheet-file.test.mjs` → 0（**22** checks：文件往返/章节文件/裸数组、畸形丢弃、坐标夹紧、4000 上限、图片 4 MB 上限、图片落点保持比例与居中）
  - `blank-export` → 0（**16**，新增 5 条：图片扩大裁剪框、SVG 含 `<image>`、图在墨下、图框尺寸、带图缩略图）；`stores` → 0（**109**，新增 5 条：图片读回、remote URL/非图片 data URL/零面积图片丢弃、上限常量）
  - `client-modules` 9、`client-build` 16、`workspace-split` 104、`workspace-layout` 96、`theme-scope` 7、`hook-bindings` 33、`panes-render`、`blank-open` 3、`blank-modal-fit` 7、`events` 19、`reader-note` 16、`side-jump`、`ink-document-scope`、`question-document-scope`、`empty-shelf` → 均 0
  - `node scripts\build-client.mjs --out client.js` → 0（**1792.4 → 1817.1 KB**）；`build-host-ui` → 0（151713 / 18804 字节，未变；EPERM 放行一次）；`node --check client.js` / 新模块 → 0
  - `arch-snapshot` / `check-routes` / workspace 级 `check-keys`（missing zh/en: none）/ `check-deps`（forward references: none） → 0
- 风险 / 未覆盖：
  - **真机未验**（客户端改动要重启 DSH）：导入 PNG/JPEG/WebP、白纸 JSON、拖动/缩放/删除/撤销、导出 PNG 带图、深色模式下的选中框与手柄；缩放后手柄大小（手柄随画布缩放，未做反缩放）。
  - 大图：导入前压到 1400px，但**多张大图 + 大量笔迹**仍可能触到 8 MiB 请求上限（会保存失败并提示）；未做总量预警。
  - 旧版插件打开含图白纸再保存会丢图（schema 前向不兼容）；扩展备份会变大（图片内嵌）。
  - 白纸文件里的笔迹按原坐标追加，导入的图/字若在视口外需手动平移；同名文件重复导入不去重。
  - 「从当前 PDF 页提取」本片未做（老板说的后期功能），但图片元素与落点函数可直接复用。
- 回退：单 commit 整体 revert（含 `client.js` 重建与 `arch/snapshot.json` 回退）；已落盘的含图白纸在旧代码下仍能读（图片被丢弃），不会报错。
- 用户可见：白纸里可以贴图片、导入别的白纸文件，也能把当前白纸另存成文件；导出的 PNG 现在包含贴图。
- **CHANGELOG 草稿**：白纸支持贴图与导入/导出白纸文件（图片和笔迹都能带到另一张白纸）；导出的白纸 PNG 也会带上贴图。

## T-20261209-35 · 手测返修：白纸导出合一、分栏工具栏可隐藏有按钮、pane 工具栏不再溢出（boss 22:5x 截图）

- 入口：`src/client/features/blanks/blanks.js`（`exportOpen` + `.md-blank-export-wrap` 菜单）；`src/client/app/theme.js`（`.md-side`/`.md-split-doc` 的 `min-width: 0`、pane 的 ⋯ 手柄常显、`.md-blank-export-*`）；`src/client/features/reader/side.js`（pane 工具栏的隐藏按钮、隐藏后的 ⋯ 直接恢复）
- 原因（boss 22:5x 手测 + 截图）：
  1. 白纸工具栏上出现两个「导出白纸」（原来的 PNG 导出 + 新增的「另存白纸文件」），要求合成一个、保留原图标。
  2. 分栏里没有任何按钮能隐藏工具栏（右键菜单/⋯ 菜单入口不好找也没被用）。
  3. 分栏 PDF 的工具栏（分页 / 疑问跳转 / 模式 / 缩放 / 居中 / 一排画笔）比 pane 宽，整条**溢出到右边的 pane 里**；右 pane 后绘制，盖住溢出部分，所以那些按钮「点了不起作用」，点某些控件还会让整条变得更长（截图里「居中」跑到两栏交界处）。
- 行为：
  - 白纸 rail：导出改成**一个按钮**（原下载图标）+ 小菜单，菜单两行「导出白纸」（PNG）与「另存白纸文件」；独立的「另存」按钮删除；导入按钮保留。菜单点外面/Escape 关闭。
  - 分栏 PDF 工具栏末尾（⋯ 之前）新增**隐藏工具条**按钮（`sideHideToolbar`，面板收起图标）；隐藏后 pane 里的 ⋯ 手柄**常显**且**直接恢复**工具栏（右侧栏仍是原来的「⋯ → 菜单 → 显示工具条」流程，右键菜单照旧）。
  - 根因修复：`.md-side` 与 `.md-split-doc` 补 `min-width: 0`。此前 `.md-side` 作为 flex 项目的 `min-width:auto` 让它撑到内容宽，工具栏 `flex-wrap` 没有机会换行，于是整条溢出到相邻 pane 并被盖住。
- 契约：无——locale 键、路由、事件、存储键、localStorage 计数均未变（zh 1480 / en 1478）。
- 验证：
  - `workspace-split` → 0（**107**，新增 3 条：pane 可收缩不溢出、pane 工具栏有可见隐藏按钮、pane 隐藏后的 ⋯ 直接恢复；旧 ⋯ 断言窗口放宽以容纳注释）
  - `blank-sheet-file` → 0（**27**，新增 5 条：一个导出按钮带两种格式、菜单两行、旧「另存」按钮已删、点外面关闭、菜单样式）
  - `client-modules` 9、`client-build` 16、`theme-scope` 7、`hook-bindings` 33、`blank-export` 16、`blank-open` 3、`arch-snapshot`（routes=113 zh=1480 en=1478 localStorage=51 endpoints=97）→ 均 0
  - `node scripts\build-client.mjs --out client.js` → 0（**1817.1 → 1820.1 KB**）；`node --check client.js` → 0
- 风险 / 未覆盖：
  - **真机未验**（要重启 DSH）：pane 工具栏换行后占两行、PDF 可视区变矮是否可接受；隐藏按钮/⋯ 常显的位置是否挡住内容；导出菜单在 rail 换行时的定位。
  - pane 宽度再窄（接近 900px 的强制单栏阈值）时工具栏可能占三行；如需进一步压缩，可把「居中」等文字按钮在 pane 里换成图标（本片未做）。
  - 白纸导出菜单把 PNG 从「一键」变成「两步」；如果实际更常用 PNG，可以改成默认直出 PNG、把白纸文件放进右键菜单。
- 回退：单 commit 整体 revert（含 `client.js` 重建）。
- 用户可见：白纸的导出只占一个按钮，点开选 PNG 或白纸文件；分栏里可以直接隐藏/显示 PDF 工具栏；分栏的 PDF 工具栏不再压到右边一栏、点得动了。
- **CHANGELOG 草稿**：白纸导出合并为一个按钮（PNG / 白纸文件）；分栏的 PDF 工具栏可以直接隐藏和恢复，并修掉工具栏溢出到隔壁栏、点不到的问题。

## T-20261209-36 · 白纸工具栏可折叠（收齐上一片漏掉的按钮）

- 入口：`src/client/features/blanks/blanks.js`（`railHidden`、rail 末尾的「隐藏工具条」按钮、`.md-blank-rail-handle` 恢复按钮）；`src/client/app/theme.js`（`.md-blank-body` 定位 + `.md-blank-rail-handle`）
- 原因：boss 复测 `0927536` 后指出——PDF pane 的工具栏有隐藏按钮了，但**白纸的绘画工具栏仍然没有**（上一片只改了 `SidePdfView` 的 `md-side-bar`，白纸用的是自己的 `md-blank-rail`）。
- 行为：
  - 白纸 rail 末尾新增「隐藏工具条」按钮（收起图标）；隐藏后整条 rail 消失、画布向上占满，右上角出现**常显**的浮动「显示工具条」按钮，点一下恢复。
  - 隐藏时顺手关掉导出菜单（`setExportOpen(false)`），避免恢复后菜单自己弹回来。
  - 白纸模态与右侧栏白纸共用同一套；隐藏状态只在本张白纸打开期间有效（切 tab/重开恢复显示），不写 localStorage。
- 契约：无——复用既有的 `sideHideToolbar` / `sideShowToolbar` 两个 locale 键，未新增/删除键（zh 1480 / en 1478 不变）。
- 验证：
  - `blank-sheet-file` → 0（**29**，新增 2 条：rail 的折叠/恢复按钮、浮动手柄样式）
  - `workspace-split` 107、`client-modules` 9、`client-build` 16、`theme-scope` 7、`hook-bindings` 33、`blank-export` 16、`blank-open` 3、`blank-modal-fit` 7、`arch-snapshot`（113/1480/1478/51/97）→ 均 0
  - `node scripts\build-client.mjs --out client.js` → 0（**1820.1 → 1821.2 KB**）；`node --check client.js` → 0
- 风险 / 未覆盖：
  - **真机未验**：折叠/恢复按钮的位置、浮动按钮是否压到画布内容（压在右上角，必要时拖动画布避开）。
  - 不记忆折叠状态：关闭白纸或切 tab 后重开会重新显示工具栏；如果要「记得上次收起」需再写一个偏好键（属新 localStorage 键，需拍板）。
  - 右栏白纸折叠后仍可用浮动按钮恢复；关闭右栏白纸的 × 在 rail 里，收起时不可见（该入口本来就是过渡用）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）。
- 用户可见：白纸的工具栏也能收起，画布更大；收起后右上角有按钮可以再展开。
- **CHANGELOG 草稿**：白纸的工具栏可以收起和展开。

## T-20261209-37 · P1.4b：删掉 `dual` 双栏视图与 `ColumnInk`（双语只剩分栏预设一条路）

- 入口（文件 + 函数）：
  - `src/client/features/reader/reader.js`：
    - 删 `dual` 状态与整套双栏实现：`dualLeft/dualRight` 容器、`rightSlots/registerRightSlot`、`dualRightPage`、`dualFit`（逐栏 ResizeObserver 自适应）、`dualLeftScale`、`rightScale`、`rightInk` + `onRightReady/onRightHistory/onRightActivate`、`activeSide` 与双栏回滚栈选择、进双栏的两次滚动定位、`notifyVisible`（只给左栏用）、工具栏缩放按钮上的 `md-hidden` 条件、双栏载入占位分支、`annotDualHint` 提示、`diag` 里的 `dual` 行。
    - `dualDoc` 改名 `translatedDoc`：它不是双栏专用——框选叠加与整页覆盖一直共用它加载译文 PDF；改名后注释写明「不是第二个阅读器视图」。
    - **保留** `setTranslationMode('dual')` 分支：下拉里的「双语对照」仍是进入分栏预设的唯一入口（调 `props.onBilingual()`，实现落在 `app/panes/reader.js`）。
  - `src/client/features/ink/controls.js`：删 `ColumnInk`（300+ 行，双语译文栏自己的墨迹层，写 `…:<page>:right`），导出表同步删掉；顺带删掉只被它使用的 `InkMarks`、`inkHit`、`inkPointOf`、`inkStrokeHits`、`noteBox` import。
  - `src/client/app/theme.js`：删 `.md-reader-dual`、`.md-reader-column`、`.md-reader-colhead`（含 `:hover` / `> :not(.md-reader-coltitle)` / `:focus-within`）与 `.md-reader-coltitle`。
  - `src/client/shared/locale.js`：删 6 个只剩双栏用的键 ×2——`dualToggle`、`dualHint`（P1.4 起已无引用）、`dualOriginal`、`dualTranslated`、`dualPage`、`annotDualHint`。**保留** `dualNeedsTranslation`（没有译文时的确认提示，框选/覆盖也在用）与 `translateDual`（下拉选项名）。
  - 测试：`test/workspace-split.test.mjs` +4 条（ColumnInk 不存在、双栏 DOM/CSS 不存在、下拉仍保留 `dual`→预设入口、6 个死键不存在）；`.dsh-scratch/column-ink-test.mjs` 随组件退役删除；`.dsh-scratch/overlay-reflow-test.mjs` 的源码正则 `dualDoc`→`translatedDoc`；`.dsh-scratch/ink-geometry-test.mjs` 去掉只测 `inkPointOf` 的一段（该函数已随 ColumnInk 离开 bundle）。
- 原因：P1.4（2026-12-09 19:10 合并、22:10 boss 手测通过）把双语改成「分栏预设」后，`ReaderView` 里的 `dual` 模式已不可达，但代码、CSS、locale 键还留着，等于仍然存在第三份页状态/第二套墨迹层。P1.4b 按状态文件 §4 一次性删净；P1.4 手测通过即解锁。
- 行为：**无用户可见变化**。顶栏「打开翻译 → 双语对照」仍切到分栏（左原文、右译文）；框选/覆盖、译文墨迹（`doc:translated` 新键 + 旧 `:right` 只读回退）都不动。删掉的只是再也走不到的双栏渲染。
- 契约影响：
  - locale 键结构：zh **1480→1474**、en **1478→1472**（各删 6 个死键，键值两边同步）；`arch-snapshot --write` 的 diff 只有这 12 行 + 下面一条。
  - localStorage 键：**51→50**——被去掉的是 `pdfdesk:annots:${}:${}:${}:${}`（四段式，`…:<page>:right`），全仓库只有 `ColumnInk` 会写它；旧 `:right` 数据仍由 `reader.js` / `side.js` 的 legacyInk 只读回退读出，**保留、不迁移、不删除**。
  - 路由 113 / endpoints 97 / 前缀 2 不变；`/pdfdesk/*`、`src/host/**`、`package.json`、`cordis.patch.yml` 一行未改。
  - `client.js` 重建 **1821.2 → 1796.5 KB**（-24.7 KB）。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node test\workspace-split.test.mjs` → 0（**111**，原 107 + 4）；`client-modules` 9、`client-build` 16、`theme-scope` 7、`hook-bindings` 33、`ink-document-scope` 19、`reader-note` 16、`reader-presence` 17、`panes-render`、`events` 19 全 0。
  - 全套 `test/*.test.mjs` 69 个文件：只有 `prefix-confirm.test.mjs` 红（**既有陈旧断言**，本片未动 sessions，按约定不在功能片里顺手改）。
  - `node scripts\build-client.mjs --out client.js` → 0（1796.5 KB）；`node --check client.js` → 0；`node scripts\arch-snapshot.mjs` → 0（`routes=113 zh=1474 en=1472 localStorage=50 endpoints=97`）；`check-routes` → 0（21 files / 36 context names）；`.dsh-scratch\check-keys` / `check-deps` → 0；`host-test` → 0。
  - `node scripts\build-host-ui.mjs` → 0（`host-ui.cjs` 151713 / `host-ui.css` 18804 字节，与改动前一致；该脚本经 esbuild 服务进程建管道，默认沙箱下 EPERM，已按约定放行一次重试；未改构建链）。
  - 阅读器相关 scratch：`ink-geometry` → 0；`dual-overlay`（测试桩缺 `useCallback`）、`ink-gestures`（`reader + preview 3 !== 2`）、`reader-history`（3 条）、`overlay-reflow`（3 条）在改动前的 HEAD bundle 上就已同样失败，本片未加深，按「范围外只记录」处理。
- 风险 / 未覆盖：
  - **真机未验**（`client.js` 要重启 DSH 才装载）：①顶栏「双语对照」仍进分栏；②分栏里关闭右 pane 后回到整页正常；③框选/覆盖、整页覆盖的译文页码夹取不变；④旧双语右栏（`:right`）标注在分栏译文 pane 仍显示，第一次编辑后写入 `doc:translated` 新键。
  - `inkPointOf`（`shared/geometry.js` 的钳位版指针映射）从此没有调用方，已由构建 tree-shake 掉，但源码里仍导出；删它属于另一小片，本片不动。
  - `reader.js` 的 `side` 参数保留：笔记草稿仍按「打开它的图层」门控，单图层下恒为 `main`；为不碰笔记编辑链路，本片不改这条。
  - `docs/features.md` / README 里仍有「双语两栏 / 两栏共享页码」的旧描述，属文档面，本片未改。
- 回退：单 commit 整体 revert（含 `client.js` 重建与快照）；locale 键与 localStorage 计数随之恢复；`:right` 旧数据从未被删，回退后 ColumnInk 读得到。
- 用户可见：没有变化——「双语对照」还是原来的入口和分栏效果；只是插件内部少了一整套第二阅读视图。
- **CHANGELOG 草稿**：移除旧的双语两栏视图（双语对照仍走分栏预设），本版无可见变化。

## T-20261209-38 · 分栏 pane 去掉无用的 ⋯ 与右键菜单；双语对照进 pane 的「打开翻译」（boss 23:3x）

- 入口（文件 + 函数）：
  - `src/client/features/reader/side.js`：
    - pane 模式不再渲染工具条末尾的 ⋯（`md-side-more`），只在右侧栏渲染；pane 工具条末尾仍是可见的「隐藏工具条」按钮。
    - `onContextMenu` 在 pane 模式改为新加的 `blockSideMenu`（只 `preventDefault`/`stopPropagation`，不弹菜单、也不放行浏览器菜单）；隐藏工具条后的 ⋯ 恢复手柄保留。
    - 翻译下拉（`md-side-translate`）在 `paneMode && typeof props.onBilingual === 'function'` 时多一项「双语对照」，选中时先 `setCover(false)` 再调 `props.onBilingual()`。
    - 删掉 `menuActions` 里只服务于 pane 的行裁剪（`sessions`/`desk`/`tools`/`close`）——pane 已不打开菜单，右栏菜单恢复完整行。
  - `src/client/features/workspace/split.js`：新增纯函数 `bilingualPaneActions(chapter, key, index)`——按菜单所在 pane 的当前 tab（`reader`/`translated`）把另一半文档用 `placeTabActions` 放进另一个 pane，最后 `focusPane` 回当前 pane；`SplitWorkspace` 新增 `openBilingualInPane`，经 `SplitPane` → `SidePdfView.onBilingual` 透传。
  - `test/workspace-split.test.mjs`：+5 条（左 pane 原文→右 pane 译文、焦点留在原 pane、右 pane 译文→左 pane 原文、产物/白纸 pane 无动作、空 pane/缺章无动作）；右栏菜单的 3 条旧断言改为「pane 无右键菜单」「⋯ 只属于右栏」「pane 翻译菜单含双语」。
- 原因：boss 23:3x 指出两件事——①分栏 PDF 页工具条末尾的 ⋯ 没有用，右键也没有用；②双语既然已经是分栏预设，就应该能直接在分栏 pane 的「打开翻译」里选。根因：pane 从不注册 `sideMenuProviders`（P1.5b 收尾时有意避开右栏的菜单槽），所以 pane 的 ⋯/右键打开的是右侧栏的菜单行或干脆没有反应；而 pane 的翻译下拉 P1.4 之后仍只列框选/覆盖两项。
- 行为：
  - 分栏 pane：工具条没有 ⋯；右键不再弹菜单；隐藏工具条后右上角 ⋯ 手柄仍可一键恢复。
  - 分栏 pane 的「打开翻译」多一项「双语对照」：当前 pane 显示原文 → 译文进另一半；当前显示译文 → 原文进另一半；焦点留在操作的这个 pane（与 100% 顶栏预设「左原文右译文」不同，按 pane 就地配对）。产物 pane 只读，整条下拉仍禁用。
  - 100% 整页顶栏的「打开翻译 → 双语对照」**保留**（boss 选「两处都保留」）。
- 契约：无——没有新增/删除 locale 键（复用 `translateDual`、`translateMenuHint`），存储、路由、端点、快照均不变（113/1474/1472/50/97）；`SidePdfView` 新增可选 `onBilingual` 入参，属浏览器端内部组件 API。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node test\workspace-split.test.mjs` → 0（**116**）；`client-build` 16、`client-modules` 9、`hook-bindings` 33、`reader-note` 16、`reader-presence` 17、`panes-render`、`theme-scope` 7、`ink-document-scope` 19 全 0。
  - 全套 `test/*.test.mjs` 69 个文件：仍只有 `prefix-confirm.test.mjs` 红（既有陈旧断言）。
  - `node scripts\build-client.mjs --out client.js` → 0（**1796.5 → 1798.2 KB**）；`node --check client.js` → 0；`arch-snapshot` → 0（`113/1474/1472/50/97`）；`check-routes` → 0；`check-keys`/`check-deps`/`host-test` → 0；`build-host-ui` → 0（151713 / 18804 字节未变，EPERM 放行一次）。
  - 阅读器/右侧栏 scratch（`reader-ui-geometry`、`t05-toolbar`、`paper-invert`、`ui-polish`、`issue6-*`）的失败在改动前 HEAD 上逐条复跑同样失败，范围外只记录，本片未加深。
- 风险 / 未覆盖：
  - **真机未验**（要重启 DSH）：①分栏 pane 工具条没有 ⋯、右键无菜单、隐藏后 ⋯ 手柄恢复；②pane「打开翻译 → 双语对照」在原文/译文两种 pane 都能配对，产物 pane 下拉仍禁用；③右栏预览的 ⋯ 菜单行恢复完整（不再缺会话/在桌面打开/关闭 tab）。
  - 双语从 pane 打开时的左右顺序**跟着 pane 走**（不强制原文在左）；若要一律「左原文右译文」需再拍板。
  - pane 右键现在被吞掉（不弹浏览器菜单）——如果希望右键有原生菜单，需要另定。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；无数据/存储变化。
- 用户可见：分栏里每个 PDF 页的 ⋯ 和右键菜单去掉了（工具条上的「隐藏工具条」和隐藏后的 ⋯ 恢复手柄还在）；分栏里点「打开翻译」可以直接选「双语对照」，把原文和译文配到左右两半。
- **CHANGELOG 草稿**：分栏阅读时，每个 PDF 页的翻译菜单新增「双语对照」，可直接把原文与译文配到两栏；同时去掉了分栏页上无用的 ⋯ 与右键菜单。

## T-20261209-39 · 产物 pane 的右侧工具条整条变灰（产物 PDF 保持只读，P2 2.2 标注暂停）

- 入口：`src/client/features/reader/side.js`：`sideRailTool()` 的 `disabled` 增加 `|| paneReadOnly`（select/hand/pen/erase/text/question/mask/线条/箭头/矩形/菱形/椭圆整条 rail）；rail 末尾的撤销/重做按钮 `disabled` 增加 `paneReadOnly`；更新 pane 只读注释。
- 原因：boss 23:5x 当面——产物 PDF 的标注继续禁止（P2 2.2a 的「可标注」部分暂停），右侧工具条也要一起「变灰」，以后有需要再改回来。此前顶部工具条的绘图按钮已按 `paneReadOnly` 置灰，但右侧 rail 仍是亮的，看起来还能画。
- 行为：分栏里产物 PDF pane 的右侧工具条整条置灰、不可点（含撤销/重做）；顶部工具条的绘图按钮、翻译下拉原本就禁；翻页、缩放、适应、纸色、隐藏工具条仍然可用。**没有新增 CSS**，用的是既有 `.md-rail-btn:disabled { opacity: .35 }`。
- 契约：无——不改 locale 键、存储键、路由/端点；快照仍是 113/1474/1472/50/97；`client.js` 1798.2 → **1798.4 KB**。
- 验证：`workspace-split` → 0（**117**，新增 1 条「产物 pane 的整条 rail 置灰」）；全套 69 个 `test/*.test.mjs` 仍只有 `prefix-confirm` 红（既有）；`client-build`、`client-modules`、`hook-bindings` 全 0；`arch-snapshot` / `check-routes` / `check-keys` / `check-deps` / `host-test` 0；`build-host-ui` 151713/18804 未变（EPERM 放行一次）。
- 风险 / 未覆盖：**真机未验**（重启 DSH 后看产物 pane 的 rail 是否整条灰、顶部翻页/缩放仍可用）。置灰只是视觉+禁用，未改绘制链路。
- 回退：单 commit 整体 revert（含 `client.js` 重建）。
- 用户可见：分栏里打开产物 PDF 时，右侧那排绘图工具的图标整条变灰，点不动；翻页和缩放不受影响。
- **CHANGELOG 草稿**：产物 PDF 只读时，右侧绘图工具整条置灰。

## T-20261210-01 · 产物会话：从产物直接打开/续用它的来源会话（P2 2.2b）

- 入口（文件 + 函数）：
  - `src/client/features/artifacts/artifacts.js`：
    - 新增纯函数 `sourceSessionState(source, sessionIndex)`：从产物 provenance 行（`sessionId` / `title` / `mode`）算出「这一行能不能打开」——索引没加载时乐观放行；索引已加载且不认识这个 id 时判为已不在（另一台机器/已归档）。
    - `productCard()` 的 `⋯` 菜单新增一行「打开来源会话」（`id: 'source-session'`），调 `props.onOpenSession(source.sessionId)`；来源已不在时该行禁用并显示 `artifactSourceGone`。
    - `sourceHead()`（按来源分组的行）旁边加一个可见的「打开来源会话」按钮（`.md-product-group-open`），来源行本身仍是展开/收起；来源已不在时禁用。
    - `ProductMoreMenu` 支持 `disabled` 行（禁用时不关菜单、不执行）。
  - `src/client/shared/locale.js`：新增 `artifactSourceOpen`（zh「打开来源会话」/ en「Open source conversation」）；沿用既有无引用的 `artifactSourceGone`。
  - `src/client/app/theme.js`：`.md-product-group-row`（`display:flex` + 间距）与 `.md-product-group-row > .md-product-group-head`（`flex:1 1 auto; min-width:0; width:auto`），只做布局、无新颜色。
  - 新增 `test/artifact-source-session.test.mjs`（13 条：规则 6 条 + 菜单/分组/禁用/样式/双表 locale 7 条）。
- 原因：P2.2b（2026-12-10 08:0x boss 选定）：产物要能「从产物打开/续用它的来源会话」，P3 再并入 `SessionRecord`。此前来源会话只在产物卡片的「产物会话」展开区里出现，而且依赖客户端 sessionIndex；provenance 行（Host products.json）已经在分组标题上显示，却点不开。
- 行为：
  - 产物卡片的 `⋯` 菜单里，有 provenance 的产物多一行「打开来源会话」，点一下切到产出它的会话（host 会话）；来源会话已不在本机或已归档时，这一行是灰的并说明原因。
  - 按来源分组的行（分组标题所在那一行）右侧多一个「打开来源会话」按钮，不用先展开分组。
  - 产物卡片下方原有的「产物会话 N」展开区（artifact-scoped 的「续用/另起」）不变，仍走 `resumeOrCreate(..., { artifact })`。
  - 来源判定只在 sessionIndex 已加载时生效：索引未加载时先给入口，打开失败由 `openSessionRow` 弹「会话不可用」。
- 契约：locale **+1 键 ×2**（zh 1474→**1475**、en 1472→**1473**）；localStorage 键仍 50；路由/端点不变（113/97/前缀 2）；`arch-snapshot --write` 的 diff 只有这一组键。
  - 浏览器内部 API：`ChapterArtifacts` 的 `onOpenSession` 复用既有 prop，没有新增。导出 `sourceSessionState` 供测试。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node test\artifact-source-session.test.mjs` → 0（**13**）。
  - 全套 `test/*.test.mjs` 现 **70** 个文件：只有 `prefix-confirm.test.mjs` 红（既有陈旧断言）。
  - `client-build` 16、`client-modules` 9 全部 0；`node scripts\build-client.mjs --out client.js` → 0（1798.4 → **1800.9 KB**）；`node --check client.js` → 0。
  - `arch-snapshot` → 0（`113/1475/1473/50/97`）；`check-routes` → 0；`check-keys` / `check-deps` / `host-test` → 0；`build-host-ui` → 0（151713 / 18804 未变，EPERM 放行一次）。
- 风险 / 未覆盖：
  - **真机未验**（重启 DSH 后）：①有 provenance 的产物 `⋯` 菜单出现「打开来源会话」并切到该会话；②已归档/不在本机的来源显示灰行；③来源分组行右侧按钮与展开/收起不互相吞点击；④窄栏下按钮换行不压住标题。
  - 打开来源会话会**离开工作台**到 host 会话（与右键菜单里的「会话」路径一致），不是分栏里嵌聊天；那属于 P3。
  - 旧产物没有 provenance 行时仍走 trace（原有行为），trace 出来的行同样可以打开。
  - P3 `SessionRecord` 接管后，这里的 provenance 读法要改为 `SessionRecord.artifact`（本片留了单一入口 `sourceSessionState`，便于替换）。
- 回退：单 commit 整体 revert（含 `client.js` 重建与快照）；localStorage 没有新键，无数据迁移。
- 用户可见：产物卡片和「按来源分组」的行上出现了「打开来源会话」——点一下就能回到当初产出这个产物的那次对话继续聊；产出它的会话不在这台机器上时，按钮会变灰并说明。
- **CHANGELOG 草稿**：产物现在可以直接打开产出它的来源会话；来源会话不在本机或已归档时会明确提示。

## T-20261210-02 · P2.3 产物区降为文件页签：只读列表 + 打开进分栏 + 删除后清 tab

- 入口（文件 + 函数）：
  - `src/client/features/artifacts/artifacts.js`：`ChapterArtifacts` 换成 `ChapterFiles`——每章一个**平铺、只读的文件列表**（一行一个文件：格式徽标 / 文件名 / 大小·时间 / 打开 / ⋯），标题栏保留折叠与「N 个文件」。删掉 `productsOf`/`productRank`/`groupsBySource`/`sessionsOfProduct`/`artifactSessionCount`、产物卡片与按来源分组、产物会话展开列表；行内 `⋯` 菜单保留 打开所在文件夹 / 渲染 / 打印 / **打开来源会话**（2.2b）/ 删除，删除规则与原来一致（PDF、`allowNonPdfDelete`、`_export.annots.json`）。旧产物的 trace 补齐逻辑保留。
  - `src/client/features/env/diagnostics.js`：书页的 `ChapterArtifacts` 改为 `ChapterFiles`。
  - `src/client/features/artifacts/panel.js`：`openArtifact` 的 PDF 分支不再把产物塞进 100% 阅读器——先按工作区记录 dispatch 分栏动作，再 `openReader` 打开**本章 PDF**；`trashArtifact` 成功后用 `closeDocumentTabActions` 关掉两个 pane 里指向该文件的 tab。
  - `src/client/features/workspace/layout.js`：新增两个纯函数 `documentOpenActions(chapter, key, tab)`（分栏时进当前焦点 pane，单栏时进右 pane）与 `closeDocumentTabActions(chapter, key, name)`（两个 pane 里同名 note tab，索引高到低）。
  - `src/client/app/theme.js`：删掉只服务于旧分组的 CSS（`.md-product-group*`、`.md-product-source*`、`.md-product-sessions`、`.md-artifact-session-toggle`、`.md-product-groups`），保留文件行用的 `.md-product-list/.md-product-head/...`。
  - `src/client/shared/locale.js`：新增 `artifactFilesCount`（zh「{n} 个文件」/ en「{n} files」）。
  - 测试：`test/workspace-split.test.mjs` +7（单栏开产物→右 pane、分栏焦点左/右、缺记录、删除 tab 双 pane、别家产物不动、空参数）；`test/artifact-source-session.test.mjs` 改为校验平铺列表与来源菜单。
- 原因：P2.3（P0 §2.3：产物区降为文件页签，只读列表 + 打开进 pane；计划 §P2.3；2026-12-10 08:0x boss 拍板：平铺文件列表 + 打开进当前焦点 pane）。
- 行为：
  - 书页里每章的「产物」是一列文件，不再按来源会话分组、不再嵌产物会话列表；每行的 `⋯` 还有「打开来源会话」。
  - 在产物区点一个产物 PDF：切到该章的分栏，产物放进当前焦点 pane（单栏时放右 pane），另一 pane 保持本章 PDF；不再打开 100% 阅读器里的产物视图。
  - 删除一个产物后，分栏里指向它的 tab（哪个 pane 都算）自动关闭。
  - 文本产物仍进预览抽屉；Office 仍走 DSH 文档预览。
- 契约：locale **+1 键 ×2**（zh 1475→**1476**、en 1473→**1474**）；localStorage 键仍 50；路由/端点不变（113/97/前缀 2）。旧分组用的 `artifactSessions`/`artifactProductsCount`/`artifactSourceUnknown`/`artifactSourceUnnamed`/`artifactGroupCount` 暂无引用，按契约保留（删键另议）。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node test\workspace-split.test.mjs` → 0（**124**）；`node test\artifact-source-session.test.mjs` → 0（**15**）。
  - 全套 70 个 `test/*.test.mjs`：只有 `prefix-confirm.test.mjs` 红（既有陈旧断言）。
  - `node scripts\build-client.mjs --out client.js` → 0（1800.9 → **1790.3 KB**）；`node --check client.js` → 0；`client-build` 16、`client-modules` 9。
  - `arch-snapshot` → 0（`113/1476/1474/50/97`）；`check-routes` → 0；`check-keys` / `check-deps` / `host-test` → 0；`build-host-ui` → 0（151713 / 18804 未变，EPERM 放行一次）。
- 风险 / 未覆盖：
  - **真机未验**（重启 DSH 后）：①书页产物变平铺文件列表、标题栏计数；②点产物 PDF 切分栏并落在焦点 pane，另一 pane 仍是章 PDF；③删除产物后旧 tab 消失；④`⋯` 里的来源会话/渲染/打印/打开文件夹仍可用；⑤窄面板下文件行不溢出。
  - 旧分组 UI 按拍板移除；`ChapterArtifacts` 的按会话分组/产物会话入口不再存在（2.2b 的「打开来源会话」改为行内菜单）。
  - 打开产物会先切分栏再打开本章；若窗口 <900px，仍按 P1.5b-1 显示整页阅读器（已知限制）。
  - 未做「重命名产物后 tab 跟着改名」——文件改名后旧 tab 按新名字找不到文件，本片只处理删除；改名属后续。
- 回退：单 commit 整体 revert（含 `client.js` 重建与快照）；无存储/数据迁移。
- 用户可见：产物区变成一列文件；点产物 PDF 会直接和本章 PDF 并排出现在分栏里；删掉产物后，它开着的页签会跟着关掉。
- **CHANGELOG 草稿**：产物区改为文件列表；产物 PDF 直接打开到分栏；删除产物会关闭它的页签。

## T-20261210-03 · 产物列表 md/PDF 合并回一行 + 分栏小页 2× 渲染（boss 08:2x 反馈）

- 入口（文件 + 函数）：
  - `src/client/features/artifacts/artifacts.js`：恢复 `productRank`/`productsOf`；`ChapterFiles` 改回**一行一个产物**（`<stem>.md`/`<stem>.pdf`/图片共用一行，格式徽标并排），点行打开 primary（有 PDF 开 PDF，否则 md），行内 `⋯` 菜单按产物给 打开所在文件夹 / 渲染 / 打印 / 打开来源会话 / **按格式删除**；标题栏计数回到 `artifactProductsCount`（N 个产物 · M 个文件）。
  - `src/client/shared/locale.js`：撤回昨天新增的 `artifactFilesCount`（键 -1×2，zh 1476→**1475**、en 1474→**1473**）。
  - `src/client/features/reader/page.js`：新增 `paintDensity(scale, native, width, height)`——`scale < 1.25` 的小页按 **2× 密度**渲染（原生 DPR 上限 2），`8000px` 上限两级兜底；`paintPageCanvas` 改用它。
  - 测试：`test/artifact-source-session.test.mjs` 改为校验产物行（md/pdf 合并、primary 打开、无 `artifactFilesCount`）；新增 `test/paint-density.test.mjs` 10 条。
- 原因：boss 2026-12-10 08:2x 两条反馈——①文件一行一个太多，md/PDF 应合并成一行；②分栏 PDF 看着模糊、放大后又好了。后者是页面被缩小后按 1× 屏幕密度栅格化，字形只剩几个像素；改为小页 2× 超采样、由浏览器降采样，和 hidpi 屏同密度。
- 行为：
  - 产物区行数减半：一个产物一行，多个格式用徽标并排，删除仍按格式分开。
  - 分栏 pane / 缩小阅读器的 PDF 更清晰（画布像素约 ×4）；页面切换与连续模式的内存占用相应上升（有 8000px 上限保护）。
- 契约：locale 回到 **1475 / 1473**（新增的 `artifactFilesCount` 已撤回）；localStorage 键仍 50；路由/端点不变。`paintDensity` 是客户端内部函数（导出供测试）。
- 验证（仓库根目录；除注明外 exit 0）：
  - `paint-density` → 0（**10**）；`artifact-source-session` → 0（**15**）；`workspace-split` → 0（**124**）。
  - 全套 **71** 个 `test/*.test.mjs`：只有 `prefix-confirm.test.mjs` 红（既有陈旧断言）。
  - `build-client` → 0（1790.3 → **1791.9 KB**）；`node --check client.js` → 0；`client-build` 16、`client-modules` 9；`arch-snapshot` → 0（`113/1475/1473/50/97`）；`check-routes`/`check-keys`/`check-deps`/`host-test` 0；`build-host-ui` 151713/18804 未变（EPERM 放行一次）。
- 风险 / 未覆盖：
  - **真机未验**：①产物列表是否回到一行一个产物；②分栏 PDF 是否变清晰（如果仍模糊，下一步考虑分栏默认 zoom 下限或只对单页模式加密度）；③连续模式翻页速度与内存（画布约 4× 像素；低配机器如果卡，可把阈值从 1.25 降到 1.0 或只用于单页模式）。
  - 2× 密度只在 `scale < 1.25` 生效；放大到 1.25 以上回到原生密度（文字本身已大）。
  - `productsOf` 的 primary 规则沿用旧逻辑：PDF 优先，其次 Markdown。
- 回退：单 commit 整体 revert（含 `client.js` 重建与快照）；无存储变化。
- 用户可见：产物区一行一个产物（md/pdf 合在一起）；分栏里看 PDF 会比以前清楚一些。
- **CHANGELOG 草稿**：产物列表按产物合并显示（md 与 PDF 同一行）；分栏阅读的 PDF 渲染更清晰。

## T-20261210-04 · P2.4 备份边界：迁移包带上产物 md+PDF 与 索引.json

- 入口（文件 + 函数）：
  - `src/host/routes/storage.js` 的 `runCreate`（`:57`）：`libraries.list()` 返回 `{ items, activeId }`，原来按数组读导致 `list=[]`；改用 `listed.items`，并把 `id/name/libraryDir/artifactDir/coverDir/indexPath` 只读透传给 `createBackup`。`libraries` 不可用时仍走 `activeLibrary()` 回退。
  - `src/host/backup.js`：
    - `collectBackup`（`:128`）的 `included` 新增 `artifacts: []`；同一库循环里调 `copyArtifactSources`、拷库根 `索引.json`。
    - 新增 `copyArtifactSources`（`:85`）：只遍历 `<artifactDir>/<书>/<cNN>/` 两层，只收顶层 `.md`/`.pdf`（大小写不敏感），`cp(..., { dereference: true })`；图片、office、tex/log、`*.pdf.work/`、`_PDF附件/` 不进。
    - `copyLibraryData`（`:58`）跳过 `.pdfdesk/cache`（与 `translation` 同理，可重建）。
    - `destinationOf`（`:480`）新增 `libraries/<id>/产物/...` → `<库根>/产物/...`、`libraries/<id>/索引.json` → `<库根>/索引.json`；其余仍返回 `null`。
  - `src/client/shared/locale.js` 的 `dataHint`（zh `:1099` / en `:2575`）：文案改为「产物 md+PDF 进、教材 PDF 不进、缓存不进」；只改字符串值，键与层级未动。
  - 新增 `test/migration-backup.test.mjs`（39 条）：collectBackup 文件树 / destinationOf / createBackup+readBackup 往返 / **importBackup 还原落点** / 路由列表形状回归。
- 原因：迁移包「不含库数据」的根因是 `list()` 形状读错——`rows` 是 `{ items, activeId }`，`Array.isArray(rows)` 为 false，`collectBackup` 收到空数组，`.pdfdesk`、封面、产物、索引全都不进包。此外 `collectBackup` 本来就没有产物与 `索引.json` 分支，`.pdfdesk/cache` 也一直随 `.pdfdesk` 整体复制。boss 2026-12-10 09:0x 拍板：产物 PDF 是生成的笔记/答案，与教材 PDF 不是一回事；迁移包只排除教材 PDF（`分片/`、`整本/`，DEC-0014 版权理由不变）与可重建缓存。
- 契约：
  - 路由/端点不变（`routes=113` / `endpoints=97`）；locale 键结构不变（zh=1475 / en=1473）；localStorage 仍 50；未动 `libraries.js`、`.pdfdesk` sidecar、`索引.json` 结构。
  - manifest 的 `included` **新增** `artifacts: string[]`（有产物的库 id），additive：旧包没有该字段、旧读者忽略未知字段。
  - 新包条目 `libraries/<id>/产物/...` 与 `libraries/<id>/索引.json` 由 `destinationOf` 还原；旧包不含这些条目，照旧导入。`.pdfdesk/cache` 只在新打包时跳过；旧包若带 cache 仍按 `.pdfdesk` 映射导入。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0（1791.9 → **1792.1 KB**）；`node --check client.js` / `index.js` / `src\host\backup.js` / `src\host\routes\storage.js` → 0。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=113 source=modules prefix=2 zh=1475 en=1473 localStorage=50 endpoints=97`，零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\shelf-tree.test.mjs` → 0（68）；`node test\stores.test.mjs` → 0（109）；`node test\migration-backup.test.mjs` → 0（**39**，含 importBackup 还原落点）；`node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16，shipped client.js 1792.1 KB）；`node test\workspace-split.test.mjs` → 0（124）。
  - `node test\prefix-confirm.test.mjs` → **1**（既有陈旧断言「the client forwards the token total to the modal」），与本次无关，未改代码/断言。
  - `node scripts\build-host-ui.mjs` → **0（lead 放行一次）**：`host-ui.cjs` 151713 / `host-ui.css` 18804 字节，与改动前一致；本次未改 Host UI / vendor 资源（locale 进的是 `client.js`）。
- 风险 / 未覆盖：
  - **真机未验**（重启 DSH 后）：①设置 → 数据打包，manifest `included.artifacts` / `libraryData` 有库；②解压或 `inspect` 能看到 `libraries/<id>/产物/<书>/<cNN>/*.md|*.pdf` 与 `索引.json`，且没有 `分片/`、`整本/`、`*.pdf.work/`、`_PDF附件/`；③导入到新库根后产物与索引落在 `<新库根>/产物`、`<新库根>/索引.json`。
  - 产物按**标准布局**还原到 `<库根>/产物`、`<库根>/索引.json`；若某库的 `artifactDir`/`indexPath` 是 `libraries.json` 里的自定义路径，包内条目名仍按标准名、还原位置也是标准名——属于已知限制，未在本片处理。
  - 只收 `<书>/<cNN>/` 顶层 md+PDF；`<书>/_PDF附件/`、`*.pdf.work/`、图片、office、tex/log 有意不进包；不跟随符号链接的**书目录**（章内符号链接文件会 dereference 复制）。
  - 产物**图片**不进包：若产物 md 引用了同目录图片，换机后从 md 重渲染可能缺图；已生成的产物 PDF 本身在包里，不受影响。
  - 打包体积会变大（真机 80 个产物 PDF 约 3.48 MB＋md）；`MAX_BACKUP_ENTRY_BYTES`、zip 逻辑、import 循环、`rewriteLibraryRoots` 未动。
  - `build-host-ui` 已由 lead 放行复核（151713 / 18804 未变）；本次没有改它依赖的 Host UI / vendor 资源（locale 进的是 `client.js`）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；无存储迁移；旧包/旧数据照常导入。
- 用户可见：迁移包现在会带上每个书库 `产物/` 里生成的笔记与 PDF，以及库根 `索引.json`；教材 PDF（`分片/`、`整本/`）仍然不进包，译文/渲染缓存也不进。
- **CHANGELOG 草稿**：换机迁移包现在包含书库 `产物/` 下生成的笔记与 PDF 和 `索引.json`；教材 PDF 与缓存仍不打包，产物不会因为换机而丢。

## T-20261210-05 · 清空/清理回收站后列表不刷新

- 入口：设置 → 数据 → 「清空回收站」与「清理回收站（保留 N 天）」（`src/client/features/settings/dialog.js` 的 `emptyTrashNow` / `pruneStorage`；回收站列表由同一组件的 `refreshTrash` 读 `GET trash`）
- 原因：两条删除路径成功后都只 `await refreshStorage()`（只刷新「占用空间」块），没有调用 `refreshTrash()`；`trashItems` 仍是点击前的旧数组，所以「回收站」区继续列着已经被 Host 删掉的条目，要手动点「刷新」或重开设置页才消失。Host 侧 `emptyTrash`（`src/host/storage.js`）本身会删掉 `回收站` 下所有顶层条目（含 `.trash.json` sidecar），删除是真的、只是界面状态没跟上。
- 修法（最小）：
  - `emptyTrashNow` 成功路径：保留 `setStorageNote(...)` 与 `await refreshStorage()`，随后 `setTrashNote('')`（清掉上一次「已还原 N 个」的残留提示）并 `await refreshTrash()`。
  - `pruneStorage` 成功路径：`await refreshStorage()` 之后 `if (isTrash) await refreshTrash()`。
  - 未动请求/路由/locale 键/存储/Host；`refreshTrash` 本身、按钮禁用与确认框不变。
- 契约：无——`/pdfdesk/*` 路由、端点、locale 键结构、localStorage 键、存储 sidecar 均未变。`arch-snapshot` → 0（routes=113 source=modules zh=1475 en=1473 localStorage=50 endpoints=97，零 diff）。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0（**1792.1 → 1792.2 KB**）；`node --check client.js` / `node --check index.js` → 0。
  - `node test\trash-restore.test.mjs` → 0（**25** 条；原 21 条 + 新增 4：两条目先列在回收站、`emptyTrash` 回报 `removed>0 && bytes>0`、清空后 `listTrash` 为空、`回收站` 目录 `readdir` 为空且无残留 `.trash.json`）。
  - `node test\client-build.test.mjs` → 0（16）；`node test\client-modules.test.mjs` → 0（9）；`node test\settings-tabs.test.mjs` → 0（27）；`node test\settings-request.test.mjs` → 0（6）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node scripts\build-host-ui.mjs` → **0（lead 放行一次）**：`host-ui.cjs` 151713 / `host-ui.css` 18804 字节，与改动前一致；本次未改 `src/client/host-ui-entry.js` 或 vendor 资源。
- 未覆盖（需 boss 手测并重启 DSH；`client.js` 是装载产物，不承诺 HMR）：①设置 → 数据点「清空回收站」后，下方列表立即变空、无需点「刷新」；②选 30/90/180 天后点「清理回收站」同样即时更新；③清空后「占用空间」数字同步变小；④另外三个「清理（译文缓存 / 图片缓存 / 任务）」不刷新回收站列表（本次只对 `trash` 生效）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；无存储/数据迁移。
- 用户可见：清空回收站或按保留天数清理回收站后，下面的回收站列表马上清空，不用再手动点「刷新」或重开设置页。
- **CHANGELOG 草稿**：修复清空或按天数清理回收站后，设置页里的回收站列表仍显示旧条目的问题——现在列表会立即刷新。

## T-20261210-06 · 产物 PDF 恢复笔记（分栏 pane）

- 入口：分栏里打开的产物 PDF（`src/client/features/workspace/split.js` 的 `SplitPane` → `SidePdfView` 的 `props.pane`）；`src/client/features/reader/side.js`：`SidePdfView` 的 `paneReadOnly`（`:107`，现在只守产物作用域门）、`sideRailTool`（`:340`）、`toggleTool`（`:916`）、`PdfViewer` 的 `children`/`overlay`/`overlayFor`（`:2116`/`:2119`/`:2123`，邻页 `StaticInk` 传 `document: inkDocument` 在 `:2130`）、顶部工具条与 rail 的撤销/重做（`:2375`/`:2383`/`:2447`/`:2453`）；`src/client/features/ink/marks.js` 的 `readStoredList`/`StaticInk`（`:444`/`:469`）；`src/client/features/reader/reader.js` 的 `overlayFor`（`:3428`，传 `document: documentKey` 在 `:3435`；`documentKey` 仍是 `:498-500` 那个值）。
- 原因：boss 2026-12-10 10:0x 新拍板——产物 PDF 的「笔记（墨迹）」先恢复；当初禁止标注是担心笔迹/疑问与原章节 PDF 重合（章节作用域），现在只把「疑问/翻译」这类产物作用域功能留到 P3 的会话选择设计（人从当前打开的 PDF 标签里选一个作为会话目标；产物 PDF 的疑问/提问都走章节 PDF 的会话）一起做。现状是 100% 阅读器里的产物视图一直可标注（`reader.js:498-514` 的 `documentKey` → `doc:<完整文件名>`），分栏 pane 却被 `paneReadOnly` 整体锁死，同一个产物在两个视图行为不一致。分栏的 `inkDocument` 已经用 `paneName`（`side.js:183-185`），与 100% reader 是同一个 `doc:<文件名>` 键，所以本片不需要新键、不需要迁移。复核时发现连续模式的邻页 `StaticInk` 仍按章节键读，产物 pane 的邻页会把章节笔迹画出来（100% 阅读器早有同问题）——正是 boss 说的重合问题，本片一并修掉，否则恢复标注会放大它。
- 行为：
  - 产物 pane 可以画：选择、手、手写、橡皮、文本、线条/箭头/矩形/菱形/椭圆、框选，撤销/重做（顶部工具条与右侧 rail）都按普通页面处理；墨迹落在产物自己的 `pdfdesk:annots:<书>:<章>:<页>:doc:<文件名>`。
  - 仍不可用（产物作用域，等 P3 会话选择）：疑问工具（顶部按钮 + rail）、疑问加载、翻译盒（`mask`）与翻译下拉（含「双语对照」）。pane 不加载章节疑问，`questionLayer` 对产物是空列表，不会画出章节疑问。
  - 100% 阅读器与分栏 pane 读写同一个产物墨迹键，任一处画的笔记另一处可见（同一浏览器；产物墨迹不发布章节级 `annotRev`，对端切页/重开后才重读，见风险）。
  - 连续模式的邻页（`StaticInk`）也按同一个文档键读取：产物/译文 pane 的邻页只画该文档自己的已提交笔迹，不再画章节 PDF 的笔迹；100% 阅读器的产物视图同修（`reader.js` 的 `overlayFor` 一并传 `documentKey`）。
- 契约：无——无新墨迹键（沿用 v1.8.0 的 `doc:<文件名>`，`readStoredList` 的 key 规则与 `createAnnotationStore` 完全一致）、无路由/端点/locale 键变化（`arch-snapshot` 零 diff：113/1475/1473/50/97）；`ink/state.js`、`split.js`、`workspace/layout.js` 未改，`reader.js` 只给 `overlayFor` 多传一个 `documentKey`；`paneReadOnly` 变量保留，疑问加载门、疑问按钮、翻译/遮罩、pane 右键吞掉等门不变。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0（**1792.8 KB**；HEAD 1792.2 KB，净 +603 字节）。
  - `node --check client.js` / `node --check index.js` → 0（另 `node --check src\client\features\reader\side.js` / `reader.js` / `src\client\features\ink\marks.js` → 0）。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=113 source=modules prefix=2 zh=1475 en=1473 localStorage=50 endpoints=97`，零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\workspace-split.test.mjs` → 0（**127**；原 124。改掉 3 条钉「产物 pane 只读 / 整条 rail 灰 / 工具全灰」的断言，保留「疑问不加载」1 条，新增 6 条：pane 仍标记产物作用域、层不再整体置空、绘图工具可点、撤销重做不灰、疑问门仍关、翻译门仍关）。
  - `node test\ink-document-scope.test.mjs` → 0（**26**；原 19，新增 7：同一产物在 100% reader 与 pane 用同一个 `doc:<文件名>` 键、pane 把 `paneName` 传给 `createAnnotationStore`、side/reader 的 `overlayFor` 都传 document、以及 `StaticInk` 渲染行为 3 条——章节邻页仍读旧键 / 产物邻页读 doc 键 / 省略 document 仍是章节键）。
  - `node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）。
  - `node scripts\build-host-ui.mjs` → **0（lead 放行一次）**：`host-ui.cjs` 151713 / `host-ui.css` 18804 字节，与改动前一致；本轮未改 `src/client/host-ui-entry.js` 或 vendor 资源。
- 风险 / 未覆盖：
  - **真机未验**（重启 DSH 后）：①分栏打开产物 PDF，顶部与 rail 的笔/文本/形状/框选/橡皮/撤销重做可用；②在产物上画一笔，切回 100% 阅读器的同一产物可见；③疑问按钮与翻译下拉仍是灰的，pane 右键仍无菜单；④连续模式翻页时，产物 pane 的邻页只出现产物自己的笔迹、不出现章节 PDF 笔迹，译文 pane 邻页同理。
  - **邻页误读章节墨迹已修**：`ink/marks.js` 的 `readStoredList` 增加 `document`（`:doc:<文件名>` 与 `createAnnotationStore` 同规则），`StaticInk` 传给 `useMemo` 并读该键；`side.js` 传 `inkDocument`、`reader.js` 传 `documentKey`。产物/译文的连续模式邻页不再画章节笔迹；章节文档仍走空串分支、键完全不变。
  - 译文邻页的 **v1.8.0 之前旧键笔迹**（`:right` 或章节键）没有 legacy fallback：当前页仍由 `createAnnotationStore` 的 `legacyKeys` 回退读取，邻页现在只读 `:doc:translated`，旧笔迹要等第一次编辑落到新键后才在邻页出现。产物更早写在章节键上的笔迹本就无法归因到某个产物，按 v1.8.0 规则不显示。
  - 产物 pane 的疑问/翻译仍不做：疑问工具、疑问加载、翻译盒、翻译下拉都留着 `paneReadOnly`，等 P3 会话选择设计一起做。
  - 旧 `doc:<文件名>` 墨迹只在产物自己的作用域里，不碰章节；章节墨迹（`pdfdesk:annots:<书>:<章>:<页>`）不迁移也不合并。
  - 同一产物在两处同时打开时，一边的笔迹不会实时推到另一边：产物 store 不发布章节级 `annotRev`（`ink/state.js:190` 的 `announce`），对端切页/重开后才重读；100% 阅读器的产物视图同样如此，本片未加大跨视图同步。
  - 全套 72 个 `test/*.test.mjs` 由 lead 复跑：仅 `test/prefix-confirm.test.mjs` 既有陈旧红（与本片无关），其余 0。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；无存储/数据迁移；已画的产物笔记留在原键上，回退后 100% 阅读器仍能读。
- 用户可见：分栏里打开的产物 PDF 现在可以画笔记（手写、文本、形状、框选、橡皮，撤销/重做），与 100% 阅读器里同一个产物的笔记是同一份；连续模式下，产物/译文的邻页只显示自己的笔迹，不再混入章节 PDF 的笔迹（整页阅读器的产物视图也一并修正）；疑问与翻译仍未开放。
- **CHANGELOG 草稿**：分栏里的产物 PDF 恢复笔记——可以直接在产物上写字、画形状与框选，笔记与整页阅读器中的同一产物互通；产物上的疑问与翻译仍暂不开放；连续模式翻页时，产物/译文页的邻页不再出现章节 PDF 的笔迹。

## T-20261210-07 · P3 PoC-0：只读聊天 tab（dev-only）

- 入口：分栏任一 pane 的 `＋` 菜单新增「聊天（PoC）」一行（`src/client/features/workspace/split.js` 的 `PaneAddMenu`，`chatPocEnabled()` 为真才渲染；`SplitPane` 在 `tab.kind === 'chat'` 时渲染 `src/client/features/chat/poc.js` 的 `ChatPocPane`，不落到 `SidePdfView`）。开关：`sessionStorage.setItem('pdfdesk:chat-poc','1')` 后刷新；未置位时菜单/渲染与现在一致。
- 原因：P3 切片 spec §5（PoC-0）先证明 `sessions.retain` 后的 `eventSource` 会持续 append，而不是只拿到初始历史窗口。先做只读 dev 入口：不发送、不默认显示、不改产品默认行为，事件流那一步留给 boss 真机点一次。
- 行为：
  - 会话下拉用 `useSessionList` + `buildSessionIndex` 列出当前章 qa/guide/extract/general/exercise 会话（空态「没有可读会话」）；也支持手输 sessionId（Enter 或「读取」才 retain，避免逐字符 retain）。
  - 选中后 `sessionService().retain(id, { source: 'controllerOperation' })` → `await ref.ready` → 订阅 `binding.eventSource` 与 `binding.session`；卸载、切会话、`ready` reject 都 `release()`；同一会话不重复 retain。
  - 消息只取 `entry.type==='event'` 的 `user/message`/`assistant/message` 的 text 块；`transient assistant/live-chunk` 按 attempt 合并为「生成中…」行，最终 `assistant/message` 优先并去掉对应流式行。`replace` / `prepend` / `append` / `settle-assistant` 都有处理；空窗口、坏窗口、未知 chunk 不崩，未知 chunk 退化为「生成中…」。
  - 诊断条显示 `sessionId`、`openState`、`running`、消息条数、`retainInfo(id).getSnapshot().referenceCount`、最近事件类型与 `change.kind`；无发送框、无 `prompt`/`cancel`、不自动 `openHostSession`。
  - 无新配色/样式文件：inline 只用现有 `--pdf-*` token；无新 locale 键（PoC 文案内联中文）；未改 `layout.js`、`tabs.js` 与 `src/client/features/sessions/*`。
- 契约：无——不新增路由/端点/locale 键/localStorage 键（新开关是 sessionStorage，快照不统计）；`arch-snapshot` 零 diff（113/1475/1473/50/97）。`layoutTabTarget` 对 chat 仍返回 null（100% 不显示），`tabs.js` 的 `validTab`/`tabLabel` 形状不变。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0（**1792.8 → 1812.0 KB**）；`node --check client.js` / `node --check index.js` → 0；`node --check src\client\features\chat\poc.js` / `split.js` → 0。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=113 source=modules prefix=2 zh=1475 en=1473 localStorage=50 endpoints=97`，零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\chat-poc.test.mjs` → 0（**57** 条：归约 35 + 开关 4 + 本章会话 9 + 静态只读/入口 9）；`node test\workspace-split.test.mjs` → 0（**127**）；`node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）。
  - 相邻回归：`node test\workspace-layout.test.mjs` → 0（96）；`node test\panes-render.test.mjs` → 0；`node test\hook-bindings.test.mjs` → 0（33）。
  - `node scripts\build-host-ui.mjs` → **0（lead 放行一次）**：`host-ui.cjs` 151713 / `host-ui.css` 18804 字节，与改动前一致；本轮未改 `src/client/host-ui-entry.js` 或 vendor 资源。
  - 全套 73 个 `test/*.test.mjs` 由 lead 复跑：仅 `test/prefix-confirm.test.mjs` 既有陈旧红（与本片无关），其余 0。
- 风险 / 未覆盖：
  - **真机未验**（`client.js` 要重启 DSH 才装载）：①设 `sessionStorage['pdfdesk:chat-poc']='1'` 后刷新，`＋` 菜单出现「聊天（PoC）」并可在左/右 pane 打开；②先在本章原生会话发一条长任务，趁生成中打开 chat tab，看 `assistant/live-chunk`/新 `assistant/message` 是否持续出现；③关闭 tab 后 `retainInfo(id).referenceCount` 回到打开前；④`openState:'error'`/`running`/`promptError`/`lastAgentError` 至少各造一例可见、不崩。
  - 只读窗口是初始历史窗口（契约至少 ~50 条/两轮）；`hasMore` 只显示「更早在原生页查看」，不做 `loadOlder` 分页。
  - 会话下拉不列产物会话（`byArtifact` 未接；手输 sessionId 仍可读），且 PoC 传入空 `archivedIds`，若列表里带归档会话可能出现在下拉里。
  - tab 标签沿用 `tabLabel` 的 `tab.name`，当前显示 `chat`（未新增 locale 键、未动 `tabs.js`；dev-only 外观）。
  - 切到别的 tab 会卸载 chat 并释放 retain，切回重新 retain/加载；同一时间仍只允许一章一个 chat tab（layout 去重）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；无存储/数据迁移，无新键。
- 用户可见：默认无变化。仅开发者设置 `sessionStorage['pdfdesk:chat-poc']='1'` 后，分栏 `＋` 菜单多一个「聊天（PoC）」只读 tab。
- **CHANGELOG 草稿**：开发调试用：打开 `pdfdesk:chat-poc` 开关后，分栏的 `＋` 菜单可打开只读聊天 tab，用来确认会话事件流是否持续；默认界面与行为不变。

## T-20261210-08 · 聊天 tab 可见化（只读）

- 入口：分栏任一 pane 的 `＋` 菜单 →「聊天」（`src/client/features/workspace/split.js` 的 `PaneAddMenu` 无条件渲染；`SplitPane` 在 `tab.kind === 'chat'` 时渲染 `src/client/features/chat/pane.js` 的 `ChatPane`）。不再需要 `sessionStorage` 开关或控制台；tab 标签由 `src/client/features/workspace/tabs.js` 的 `tabLabel` 改用 `chatTabLabel`。
- 原因：boss 2026-12-10 11:0x 反馈——不要让他开控制台测 dev-only 的东西，先做能直接看见、手测能感知的产物。PoC-0 已证明 `sessions.retain` 后 `eventSource` 会持续 append，因此把「只看不改」的聊天从 dev 门后提升为默认入口；发送/流式仍留到 S1/S2。
- 行为：
  - 默认可见：`＋` 菜单在产物组之后固定出现「聊天」一行，任一 pane 都能开；tab 标签显示「聊天」（locale 切换为 Chat），不再显示内部名 `chat`。100% 单栏仍无聊天入口/tab（`layoutTabTarget` 对 chat 仍返回 null，未改单栏 tab 条逻辑）。
  - 面板：标题「聊天」+ 小字「只读预览；发送与流式下一步做」；「选择本章会话」下拉（按更新时间倒序，运行中的行带 `running` 词）+「或输入会话 ID」输入框 +「读取」按钮；消息列表区分用户/AI（用户行靠右、底色 `--pdf-bg-sub`，AI 行常规），流式行显示「生成中…」；`hasMore` 提示「更早的消息在原生会话页查看」。
  - 空态复用 `sideSessionsEmpty`；错误统一 `chatOpenFailed`（`{message}` 插值）。原 PoC 诊断条（sessionId / openState / running / 消息数 / retain 计数 / 最近事件 / change.kind）整体删除，不再有可见或隐藏的 retain 计数订阅；`faceErrorOf` 收窄为只报 `openState === 'error'`（发送错误 / 上次错误是原生会话的动作结果，只读 tab 不展示）。
  - 只读不变：不发送、不 cancel、不 `openHostSession`；`retain` / `ready` 后订阅事件与面，卸载或切走 tab 时 `release()`；同一时间仍只允许一章一个 chat tab（layout 去重）。
  - 无新配色/样式文件：inline 只用既有 `--pdf-*` token，沿用 `.md-settings-input` / `.md-btn` 类；角色不用新文案键，靠对齐 + 底色区分。
- 契约：新增 **7 个 locale 键**（zh/en 成对）：`chatTabLabel` / `chatReadonly` / `chatPickSession` / `chatSessionId` / `chatLoad` / `chatLoadOlder` / `chatOpenFailed`；`arch-snapshot` 计数 **zh 1475→1482、en 1473→1480**。其余不变：routes=113 / prefix=2 / localStorage=50 / endpoints=97；无新路由、无新端点、无 localStorage/存储键；`sessionStorage['pdfdesk:chat-poc']` 随开关删除，不再读取。`emptyChatPocView` / `chatPocMessages` 同步改名为 `emptyChatView` / `chatMessages`。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0（**1812.0 → 1811.1 KB**，净 -868 字节；诊断条与开关删除后变小）；`node --check client.js` / `index.js` / `src\client\features\chat\pane.js` / `split.js` / `tabs.js` / `shared\locale.js` / `test\chat-pane.test.mjs` → 0。
  - `node scripts\arch-snapshot.mjs --write` → 0（写好快照：`routes=113 source=modules prefix=2 zh=1482 en=1480 localStorage=50 endpoints=97`）；再跑 `node scripts\arch-snapshot.mjs` → 0（零 diff）。改前不带 `--write` 的比对只报 zh/en 各 added 这 7 个键，无其它差异。
  - `node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\chat-pane.test.mjs` → 0（**77** 条：归约 34 + 本章会话 9 + locale 16 + 静态 13 + 渲染 5）；`node test\workspace-split.test.mjs` → 0（**127**）；`node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）。
  - 相邻回归：`node test\workspace-layout.test.mjs` → 0（96）；`node test\panes-render.test.mjs` → 0；`node test\hook-bindings.test.mjs` → 0（33）。
  - `node scripts\build-host-ui.mjs` → **0（lead 放行一次）**：`host-ui.cjs` 151713 / `host-ui.css` 18804 字节，与改动前一致；本轮未改 `src/client/host-ui-entry.js` 与 vendor 资源。
- 风险 / 未覆盖：
  - **真机未验**（`client.js` 要重启 DSH 才装载）：①分栏任一 pane 点 `＋`，产物组之后的「聊天」可开，左/右栏都能开、tab 标签显示「聊天」；②选中本章会话后消息列表出现历史；③趁原生会话生成中打开，live 文本持续追加、结束后落成最终消息；④关掉 chat tab 后 `retainInfo(id).referenceCount` 回到打开前（界面已不显示计数，需在控制台/宿主侧看）；⑤`openState:'error'` 与坏 sessionId 输入显示「打开会话失败：…」不崩。
  - **100% 入口未做（S1）**：顶栏「聊天」按钮、自动切分栏并放右栏是下一步；本片 `layoutTabTarget` 未改，100% 单栏仍看不到聊天 tab，只有分栏 `＋` 有入口。
  - 只读窗口仍是初始历史窗口（契约约 50 条/两轮）；`hasMore` 只提示去原生会话页，不做分页加载。
  - 会话下拉不列产物会话（`byArtifact` 未接；手输 sessionId 仍可读），传入空 `archivedIds`，若列表里带归档会话可能出现在下拉里（沿用 PoC 行为）。
  - 角色没有文字标签（不新增「我/AI」文案键），靠右对齐 + 底色区分；若手测觉得不清楚，再补两个 locale 键。
  - 切到别的 tab 会卸载 chat 并释放 retain，切回重新 retain/加载；同一时间仍只允许一章一个 chat tab。
- 回退：单 commit 整体 revert（含 `client.js` 重建与快照回退）；无存储/数据迁移；旧 `pdfdesk:workspace` 里已有的 `{kind:'chat',name:'chat'}` tab 记录仍合法，回退后照常渲染。
- 用户可见：分栏的 `＋` 菜单默认多一个「聊天」；打开就是本章会话的只读预览（选会话、看历史、看生成中的文字），不用开控制台、不用设开关。发送、流式输入与 100% 单栏入口留到下一步。
- **CHANGELOG 草稿**：分栏的 `＋` 菜单新增默认可见的「聊天」tab：选择本章会话后可以直接只读预览历史消息和生成中的文字，不需要任何开关；发送框、流式发送与整页阅读器里的聊天入口将在下一步提供。

## T-20261210-09 · 聊天前端 v1：两槽 + 目标 PDF + 发送/流式

- 入口：分栏任一 pane 的 `＋` →「聊天」（`src/client/features/workspace/split.js` 既有行，本片未改调用面）；`SplitPane` 在 `tab.kind === 'chat'` 时渲染 `src/client/features/chat/pane.js` 的 `ChatPane`。100% 顶栏入口由并行切片（`layout.js`/`tabs.js`/`reader.js`）负责，本片未动那三个文件。
- 原因：boss 2026-12-10 11:2x：「前端都还没有搭，继续做吧」。上一片只有只读会话下拉 + 消息列表；本片把它做成可用的聊天前端 v1：目标 PDF 芯片、答疑/导读两槽、每槽会话与草稿、输入框、发送/停止、流式与错误显示。
- 行为：
  - 顶部：标题「聊天」+ **目标 PDF 芯片**。目标从 `useChapterLayout(bookId, code)` 的两个 pane tab 去重得到（`reader`→本章 PDF、`translated`→译文、`note`→产物 PDF 名），本章 PDF 永远在第一位且是默认；选目标只改本地状态，不跟随焦点/tab 激活，也不换会话 Record（产物目标仍用本章会话）。无会话/无产物时不会自动建会话。
  - 两槽 `答疑` / `导读`（复用 `mode.qa` / `mode.guide`）：每槽各自保存 `sessionId`、草稿与滚动位置；切槽只换当前 retain 的会话，切回来草稿/选择/滚动都还在。每槽下拉只列该槽 mode 的本章会话（`sessionsForSlot` 过滤；通用/提取不进这两槽），无会话显示「本章还没有{mode}会话」。
  - 会话：选中后 `sessionService().retain(id, { source: 'controllerOperation' })` → `ready` → 订阅 `eventSource` + `session`；卸载、切槽、换会话、`ready` reject 都 `release()`。标题显示 `displayTitle`/`title`，运行中/错误用小字；不显示 PoC 诊断条。切章时 `ChatPane` 以 `bookId|code` 为 key 重挂载，草稿/目标/选择/滚动不会串到下一章。
  - 消息：用户/AI 行加小标签（`chatRoleUser` / `chatRoleAssistant`），用户行靠右、底色 `--pdf-bg-sub`，AI 行常规；流式 live 行显示「生成中…」；`hasMore` 显示 `chatLoadOlder`；错误用 `chatOpenFailed` / `chatSendFailed`（`{message}` 插值），`lastAgentError` 原样显示。
  - 输入：textarea 占位 `chatInputHint`；Enter 发送、Shift+Enter 换行（输入法 composing 时的 Enter 不发送）；发送调 `binding.session.prompt([{ type: 'text', text }], 'queue')`，发送中按钮显示 `chatSending` 并禁用；运行中按钮变 `chatStop` 调 `face.cancel()`；成功清空该槽草稿，失败显示 `chatSendFailed`。**不做乐观插入**：用户消息只从事件流来，避免重复。
  - 只读/发送边界：本片首次开放发送/停止；仍不 `openHostSession`、不新建/另起会话、不写 links/pending/title、不写 localStorage。
  - 样式：inline 只用 `--pdf-*` token，复用 `.md-btn` / `.md-settings-input`；未新增样式文件或配色。
- 契约：新增 **10 个 locale 键**（zh/en 成对）：`chatTarget` / `chatTargetChapter` / `chatNoSessions` / `chatSend` / `chatStop` / `chatSending` / `chatSendFailed` / `chatInputHint` / `chatRoleUser` / `chatRoleAssistant`；既有 `chatTabLabel` / `chatReadonly` / `chatPickSession` / `chatSessionId` / `chatLoad` / `chatLoadOlder` / `chatOpenFailed` 保留（`chatReadonly`、`chatSessionId`、`chatLoad` 本片不再使用，但键不删）。`arch-snapshot` 计数 **zh 1482→1492、en 1480→1490**；routes=113 / prefix=2 / localStorage=50 / endpoints=97 不变，无新路由、端点或存储键。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0（**1811.1 → 1822.0 KB**；工作树同时含并行 100% 入口切片，产物是整棵 `src/client` 的构建）。
  - `node --check client.js` / `node --check index.js` / `node --check src\client\features\chat\pane.js` → 0。
  - `node scripts\arch-snapshot.mjs --write` → 0（`routes=113 source=modules prefix=2 zh=1492 en=1490 localStorage=50 endpoints=97`）；再跑不带 `--write` → 0（零 diff）。
  - `node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\chat-pane.test.mjs` → 0（**118** 条：归约 34 + 本章会话 9 + 槽过滤 4 + 目标 9 + locale 38 + 静态 18 + 渲染 6）。
  - `node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）。
  - 相邻回归：`node test\workspace-split.test.mjs` → 0（**135**，含并行切片的断言）；`node test\panes-render.test.mjs` → 0；`node test\workspace-layout.test.mjs` → 0（96）；`node test\hook-bindings.test.mjs` → 0（33）。
  - `node scripts\build-host-ui.mjs` → 0（lead 放行一次；`host-ui.cjs` 151713 / `host-ui.css` 18804 未变）；全套 73 个 `test/*.test.mjs` 由 lead 复跑：仅 `test/prefix-confirm.test.mjs` 既有陈旧红，其余 0。
- 风险 / 未覆盖：
  - **真机未验**（`client.js` 要重启 DSH 才装载）：①分栏 `＋`→聊天，芯片列出本章 PDF/译文/产物并默认本章；②两槽切换后各自的会话、草稿、滚动还在；③Enter 发送后用户消息只出现一次、流式追加、结束时落最终消息；④运行中点「停止」生效；⑤坏会话/`openState:'error'`/`prompt` 失败/`lastAgentError` 有可见错误不崩；⑥关掉 chat tab 后 `retainInfo(id).referenceCount` 回到打开前。
  - 产物目标只改芯片与后续提问的「参照」语义；**未**在消息前自动加 `〔参照〕<产物名>（第 N 页）`（spec §4.2 的“可加一行”留待真机口径）。
  - `hasMore` 仍只显示 `chatLoadOlder`，不做 `loadOlder` 分页；流式时不自动贴底，只按槽/会话恢复滚动位置。
  - `promptError.op === 'stop'` 不走 `chatSendFailed` 文案（只有 send 错误走），停止失败原样显示 message；`lastAgentError` 也没有专门 locale 键。
  - 模型/工作区芯片未做；「另起」/新建会话未做（无会话仍只提示，不自动建）。
  - 切槽会 release 旧槽的 retain、retain 新槽；后台槽的流式不保持订阅（切回重新 retain 并读历史），符合本片“切槽 release”要求但会多一次打开。
  - **并行切片**：本片不改 `layout.js` / `tabs.js` / `reader.js`，但本次重建 `client.js` 时这三个文件在工作树里已有 100% 入口改动，产物包含它们；lead 复核时请把该部分归到对应切片。
- 回退：整体 revert 本片文件并重建 `client.js` / 回退快照即可；无存储迁移，无新键；旧 `{kind:'chat',name:'chat'}` tab 记录仍合法。
- 用户可见：分栏里的「聊天」现在能真正用了：可以选本章 PDF/译文/产物作为参照，在「答疑」「导读」两个会话之间切换且草稿和滚动都保留，直接输入问题发送、看流式回答、运行中停止；不需要开关或控制台。
- **CHANGELOG 草稿**：分栏里的「聊天」升级为可聊天的小栏：顶部可选参照 PDF（本章 PDF、译文或产物），「答疑 / 导读」两槽各自保留会话与草稿，输入问题后 Enter 发送、Shift+Enter 换行，生成中可停止；消息流式出现，不再重复显示自己的提问。

## T-20261210-10 · 100% 单栏的聊天入口

- 入口：100% 阅读器标签条右侧「聊天」按钮（`src/client/features/workspace/tabs.js` 的 `WorkspaceTabs` 新增可选 `onOpenChat`，仅在有回调时渲染）→ `src/client/app/panes/reader.js` 的 `openChat` → `src/client/features/workspace/layout.js` 的 `chatOpenActions`。
- 原因：boss 拍板 2——chat 是分栏里的普通标签页，左右两个 pane 都能放；从 100% PDF 主栏进入时自动切分栏：当前文档放左 pane、chat 放右 pane、焦点跟到右 pane。
- 行为：`chatOpenActions(chapter, key, tab)` 先用 `placeTabActions` 把当前文档放 pane 0，再把 `{kind:'chat',name:'chat'}` 放 pane 1；store 的一份内容只在一处规则生效——chat 已在 pane 0 时按 `closeTab`+`openTab` 移到 pane 1，已在 pane 1 时只聚焦；最后显式 `focusPane 1`。两次 `placeTabActions` 共用传入的 chapter 快照；第一次只向 pane 0 追加/激活，不会让第二次的 close 索引失效。`WorkspaceTabs` 只在有 `onOpenChat` 时多渲染一个 `md-btn md-btn-small md-btn-ghost` 的「聊天」按钮，它不是 tab，无回调时 DOM 与原来一致；`layoutTabTarget`/`tabLabel`/单栏 tab 记录未改。
- 契约：无——复用已有 locale 键 `chatTabLabel`，无新路由/端点/localStorage/存储键；`arch-snapshot` 与 T-09 同一份快照（113/1492/1490/50/97）。
- 验证（仓库根；除注明外 exit 0）：`node --check` `layout.js` / `tabs.js` / `reader.js`；`node test\workspace-split.test.mjs` → 0（**135**，+8：单栏当前文档左/ chat 右/ split / focus、chat 在 pane0 时移动、已在 pane1 时只聚焦、空参数返回 `[]`）；`node test\workspace-layout.test.mjs` → 0（96）；`node test\client-modules.test.mjs` → 0（9）；SSR 冒烟：有回调时按钮出现、`role="tab"` 仍只属于原 tab，无回调时输出不变。`client.js` 由 lead 与 T-09 一起统一重建（1822.0 KB）；`node scripts\build-host-ui.mjs` → 0（放行一次，151713 / 18804 未变）；全套 73 个 test 仅 `prefix-confirm` 既有红。
- 风险 / 未覆盖：**真机未验**（重启 DSH 后：100% 标签条点「聊天」→ 自动分栏、当前 PDF 左、聊天右、焦点在聊天）；≤900px 时 store 仍会写入 split+chat，但窄栏按 P1.5b 显示单栏，本片没有「需要分栏」提示（P3 后续）；未改 `layoutTabTarget`，100% 单栏仍不显示 chat tab 本身。
- 用户可见：整页阅读器的标签条右侧多了「聊天」按钮；点击后自动切分栏，左边保留当前 PDF、右边打开聊天。
- **CHANGELOG 草稿**：整页阅读器的标签条新增「聊天」入口，点击后自动分栏，当前 PDF 留在左栏、聊天在右栏。

## T-20261210-11 · 目标 PDF：全产物可选中 + 发送时告知 AI

- 入口：分栏 `＋` →「聊天」的顶部目标芯片（`src/client/features/chat/pane.js` 的 `ChatPane`）；`src/client/features/workspace/split.js` 的 `SplitPane` 把已有的 `products`（本章产物 PDF 的 `{name}`）传给 `ChatPane`；发送在 `ChatPaneBody` 的 `sendDraft` 里经 `chatPromptText` 组装。
- 原因：boss 手测 v1 通过后反馈——目标 PDF 还不能改成产物 PDF；这个功能的最大意义是告诉 AI 要专注于哪个 PDF。旧 `chatTargetsOf(chapter)` 只扫两个 pane 里已经打开的 tab，产物没开成 tab 时下拉里根本没有它。
- 行为：
  - `chatTargetsOf(chapter, products)`：仍先收 `chapter.panes` 的 `reader`/`translated`/`note`，再合并 `products` 里每个 `{name}` 为 `{kind:'note'}`；按 `kind|name` 去重，本章 PDF 永远第一。产物**不要求先打开**，章内所有产物都能选；不传/传 null 时行为与旧版完全一致（旧测试保留）。
  - `chatPromptText(text, target)`（纯函数）：本章 PDF（`reader`）原样发送，不加任何行——章节会话本来就带着本章上下文，避免每轮多一行；产物（`note`）/译文（`translated`）在用户文本前加一行 `format('chatTargetPrompt', { target: chatTargetLabel(target) })` + 空行，target 用芯片上的同一个标签（产物去 `.pdf`，译文用 `translatedLabel`）；空/纯空白文本返回 `''`，发送路径据此不调用 `prompt`。
  - `sendDraft` 用 `chatPromptText` 的结果调用 `session.prompt`；草稿清空仍按用户输入的原文本判断。不改芯片 UI、不改 100% 入口/工具栏、不做视觉优化（boss：UI 优化等会话功能完全做好之后）。
- 契约：新增 **1 个 locale 键**（zh/en 成对）`chatTargetPrompt`；`arch-snapshot` 计数 **zh 1492→1493、en 1490→1491**，routes=113 / prefix=2 / localStorage=50 / endpoints=97 不变，无新路由/端点/存储键。`SplitPane` 多传一个可选 `products` prop（插件内部组件参数，非公开契约）；`layout.js`/`tabs.js`/`reader.js` 未改。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0（**1822.0 → 1823.3 KB**）；`node --check client.js` / `index.js` / `src\client\features\chat\pane.js` / `src\client\features\workspace\split.js` → 0。
  - `node scripts\arch-snapshot.mjs --write` → 0（`routes=113 source=modules prefix=2 zh=1493 en=1491 localStorage=50 endpoints=97`）；再跑不带 `--write` → 0（零 diff）。
  - `node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\chat-pane.test.mjs` → 0（**137** 条：归约 34 + 本章会话 9 + 槽过滤 4 + 目标 9 + 产物目标 5 + prompt 文本 7 + locale 41 + 静态 21 + 渲染 7）。
  - 相邻回归：`node test\workspace-split.test.mjs` → 0（135）；`node test\panes-render.test.mjs` → 0；`node test\hook-bindings.test.mjs` → 0（33）。
  - `node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）。`node scripts\build-host-ui.mjs` → 0（lead 放行一次，151713 / 18804 未变）；全套 73 个 test 仅 `prefix-confirm` 既有红。
  - 本地绑定中文词典的冒烟：产物 `第二章 笔记.pdf` + 「这个定理怎么理解？」→ `本次对话请专注于：第二章 笔记\n\n这个定理怎么理解？`；本章 PDF → 原文不变。
- 风险 / 未覆盖：
  - **真机未验**（重启 DSH 后）：①不开产物 tab，直接在聊天芯片里选一个产物；②发一条问题，确认模型按该 PDF 回答（可叫它复述产物标题来对照）；③选「本章 PDF」时消息保持原文、无多出的行；④产物列表在 artifacts 尚未加载完时下拉短暂没有产物，加载完自动出现（`SplitWorkspace` 的 `loadArtifacts` 既有逻辑）。
  - 目标行只加在本次发送的用户文本前，不写标题/links/pending/存储，也不改会话归属；同一会话下次换目标再发会得到新的目标行（历史消息里的旧目标行保留，符合“以事件流为准”）。
  - 选中产物后该文件被删除/改名时，芯片静默回退「本章 PDF」，不会报错（与旧行为一致）。
  - 目标列表顺序 = 本章 PDF、已打开 tab、其余产物（Host 列表按文件名排序）；未做分组标题或搜索，UI 优化按 boss 要求留到会话功能完成后。
- 回退：整体 revert 本片文件并重建 `client.js` / 回退快照；无存储迁移，无新键。
- 用户可见：聊天顶部「参照 PDF」下拉现在列出本章所有产物 PDF（不需要先打开）；选产物或译文再发问题，会先在问题前加一行「本次对话请专注于：<名称>」告诉 AI，选本章 PDF 则保持原样。
- **CHANGELOG 草稿**：聊天可以选择本章任意产物 PDF 作为参照（不用先打开）；选定产物或译文后发问，会自动在问题前注明「本次对话请专注于：…」，让 AI 围绕这份 PDF 回答；选本章 PDF 时消息不受影响。

## T-20261210-12 · 入口收敛：开始聊天 + 聊天四模式

- 入口：
  - 100% 阅读器顶栏「新建」段（`src/client/features/reader/reader.js` 的 `ReaderView`）：四个 mode 菜单换成一个 `＋ 开始聊天`，点击走 `src/client/app/panes/reader.js` 的 `openChat`（`layout.js` 的 `chatOpenActions`：当前文档左、chat 右、切分栏、焦点右）。
  - 分栏每个 pane 的 tab 条（`src/client/features/workspace/split.js` 的 `PaneTabStrip`）：`＋` 旁新增「开始聊天」，点击走 `SplitWorkspace` 的新 `startChat(index)`，在另一个 pane 打开/聚焦 chat。
  - 聊天面板（`src/client/features/chat/pane.js` 的 `ChatPaneBody`）：槽位从 `答疑/导读` 两槽扩成 `提取/答疑/习题/导读` 四槽。
- 原因：boss 2026-12-10 12:2x 原话——「新建」区那四个按钮（`+ 提取 / + 答疑 / + 习题 / + 导读`）要退休，最后只留一个「开始聊天」；提取和习题都整合进聊天面板，打开聊天再选模式。主栏 PDF 页点「开始聊天」自动左右分栏；分栏的 PDF 也要有这个按钮，点击自动在另一个分栏打开聊天。
- 行为：
  - 100% 顶栏「新建」段只剩 `＋ 开始聊天` 与 `＋ 白纸`（分隔线与「从这一章开始：」标签保留）。`SessionGroupMenu` 与 `MODES` 的 import 从 `reader.js` 删除；`props.onNewSession` 在 `app/panes/reader.js` 的接线保留，但本片不再从工具栏调用（顶栏不再创建 extract/exercise/qa/guide 会话）。T-10 加在 100% 标签条上的「聊天」按钮（`WorkspaceTabs` 的 `onOpenChat`）本片一并删除：100% 唯一聊天入口就是顶栏「开始聊天」，`openChat` 仍供 `ReaderView` 与分栏使用；`tabs.js` 的 `chatTabLabel` 只再用于分栏 chat tab 的标签。
  - 聊天四槽：`CHAT_SLOTS = MODES.map(mode => ({ mode, labelKey: 'mode.' + mode }))`，标签复用既有 `mode.extract` / `mode.qa` / `mode.exercise` / `mode.guide`；默认槽 `qa`（`CHAT_DEFAULT_SLOT`）。`picked` / `drafts` 由 `emptySlotValues()` 按 MODES 动态初始化，`slotSessions` 也按 MODES 动态生成；每槽下拉只列该 mode 的本章会话，无会话显示 `chatNoSessions`（带槽名）。`scrolls` 本就用 `${slot}|${sessionId}` 复合键，天然按槽/会话隔离。发送、target、reducer、retain 逻辑未改；仍不自动建会话。
  - 分栏「开始聊天」：`startChat(index)` 用 `placeTabActions(chapter, key, { kind: 'chat', name: 'chat' }, index === 0 ? 1 : 0)`。store 的一份内容只在一处规则负责：chat 还在本 pane 时先关再开到另一 pane，已在目标 pane 时只聚焦；目标 pane 拿焦点、原 pane 的 PDF 不动。当前 pane 的活动 tab 已是 chat 时按钮不渲染（`chatActive ? null : h(KitButton, …)`）。
  - `PaneAddMenu` 的「聊天」行未改（仍把聊天开在当前 pane）。
- 契约：新增 **1 个 locale 键** `chatStart`（zh `开始聊天` / en `Start chat`），`arch-snapshot` 计数 **zh 1493→1494、en 1491→1492**；routes=113 / prefix=2 / localStorage=50 / endpoints=97 不变，无新路由、端点或存储键。不删旧 locale 键（`chatTarget` 等保留）。`CHAT_DEFAULT_SLOT` 只是 `chat/pane.js` 的模块内导出（给测试用），不是公开包接口。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0（**1823.3 → 1823.9 KB**）；`node --check client.js` / `node --check index.js` → 0；`src\host\*.js` / `src\host\routes\*.js` 的 `node --check` 全部 → 0。
  - `node scripts\arch-snapshot.mjs --write` → 0（`routes=113 source=modules prefix=2 zh=1494 en=1492 localStorage=50 endpoints=97`）；再跑不带 `--write` → 0（零 diff）。
  - `node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\chat-pane.test.mjs` → 0（**144** 条：归约 34 + 本章会话 9 + 槽过滤 6 + 目标 9 + 产物目标 5 + prompt 文本 7 + locale 43 + 静态 24 + 渲染 7）。
  - `node test\workspace-split.test.mjs` → 0（**150**，+15：左/右 pane 按钮开在另一 pane、已在目标 pane 只聚焦、本 pane 持有 chat 时移走、`chatStart` 静态 9 条——含标签条旧「聊天」入口已删、SSR 2 条——PDF 条有按钮 / chat 为活动 tab 时无按钮）。
  - 相邻回归：`node test\workspace-layout.test.mjs` → 0（96）；`node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）；`node test\panes-render.test.mjs` → 0；`node test\hook-bindings.test.mjs` → 0（33）。
  - `node scripts\build-host-ui.mjs` → 0（lead 放行一次，`host-ui.cjs` 151713 / `host-ui.css` 18804 未变）；全套 73 个 `test/*.test.mjs` 仅 `test/prefix-confirm.test.mjs` 既有陈旧红。
- 风险 / 未覆盖：
  - 本片不自动建会话：四槽没有会话时仍只显示 `chatNoSessions`，不新建；空会话的「新建前缀 + OCR / 第一消息取代发送」是后续设计，本片不做。
  - extract/exercise 暂无创建入口：顶栏不再建这两种（也连同 qa/guide）会话，聊天面板只列既有会话；要从零建 extract/exercise 等后续 prefix/OCR 流程。
  - 分栏按钮的实现取 `placeTabActions` 而非 lead 原话里的 `openInPane(index === 0 ? 1 : 0, …)`：`openTab` 遇到已存在的 chat 只会聚焦它所在 pane、不会移动，与「在另一个 pane 打开」的要求不符；`placeTabActions` 已在 `layout.js` 里、没有新增 store 规则。
  - **真机未验**（`client.js` 要重启 DSH 才装载）：①100% 顶栏只剩「开始聊天」「白纸」，点开始聊天自动分栏、当前文档左、chat 右；②分栏左右 pane 的「开始聊天」在另一个 pane 开 chat、原 pane 文档不动，chat 为活动 tab 时按钮消失；③四槽切换后各自的会话、草稿、滚动保留，无会话槽显示槽名；④既有 extract/exercise 会话在对应槽可选可发。
  - 未做视觉打磨：按钮复用 `md-btn md-btn-small md-btn-ghost`，无新 CSS / 配色；窄窗（≤900px）仍按 P1.5b 回单栏，本片无「需要分栏」提示。
  - `CHAT_SLOTS` 顺序 = `MODES`（提取在前），默认槽仍是答疑；若以后要让答疑排第一，需改共享 `MODES`，会同时影响章节页/右栏菜单，不在本片。
- 回退：整体 revert 本片文件并重建 `client.js` / 回退快照即可；无存储迁移、无新键；旧 `{kind:'chat',name:'chat'}` tab 记录仍合法。
- 用户可见：整页阅读器「新建」区不再有四个会话按钮，只剩「＋ 开始聊天」和「＋ 白纸」；整页阅读器里聊天入口也只剩顶栏这一个（标签条上旧的「聊天」按钮已移除）。点开始聊天会自动分栏并打开聊天，聊天顶部可切「提取 / 答疑 / 习题 / 导读」四类会话（默认答疑），每类的会话与草稿互不干扰；分栏里每个 PDF 的标签条也有「开始聊天」，点了会在另一栏打开聊天，当前 PDF 不动。
- **CHANGELOG 草稿**：阅读器「新建」区收敛为一个「开始聊天」入口：点它在右侧分栏打开聊天，聊天里可切换提取 / 答疑 / 习题 / 导读四种会话（默认答疑，各自保留会话与草稿）；分栏里每个 PDF 的标签条也有「开始聊天」，点击会在另一栏打开聊天，不打断当前阅读。

## T-20261210-13 · P3-1a SessionRecord 唯一读模型

- 入口（文件 + 函数）：
  - 新增 `src/client/features/sessions/record.js`：`sessionRecords(input)`（读模型）、`sameDirectory`（从 `sessions/index.js` 原样搬入）。纯 ESM：无 React、无 `window`/`localStorage`；`ALL_MODES` / `parseSessionTitle` 显式 import，`isRetained` / `tierOf` 由调用方注入。
  - `src/client/features/sessions/index.js`：`buildSessionIndex(list, books, targetPath, pending, archivedIds, freshIds, links)` 签名不变，内部改调 `sessionRecords`（不传 products）；`sameDirectory` 改从 `record.js` import 后继续 `export`，`create.js` / `split/session.js` / `use-workbench.js` 的 import 一行未改。
  - 新增 `test/session-record.test.mjs`（**41** checks）：内嵌 `8b7cc00` 的旧 `buildSessionIndex` 逐字副本（仅改名 `legacyBuildSessionIndex`）作为 oracle。
- 原因：P3 切片 spec §2 / §2.2 把「会话归属」收敛成一个读模型；P3-1a 只做「模型 + 旧索引适配」，**返回形状与运行时行为暂不变**（零可见变化），用 parity 测试锁住，后续聊天/会话面板只读 Record。存储不迁（§9-3）。
- 模型规则（P3 冻结，与 spec §2 一致）：
  - 身份键 `sessionId|bookId|code|artifact`；同一会话挂多章 = 多条 Record（不是一条会话一条）。
  - 读优先级 link > pending > title > products。**link 与 title 在 book/code/artifact/mode 上一致时不算冲突，placement 仍记 `title`**——真实创建路径 `create.js` 会同时写标题与同章同 artifact 的 link，若无条件「link 优先」，所有新建会话都会变成 `viaLink` 行；只有不同章 / 不同 artifact / 不同 mode 才按优先级记 placement。
  - products 只补 artifact + 章：仅当 provenance 自己的 `title` 用 `parseSessionTitle` 解析出**非空产物段**，才允许给已有同 `sessionId/bookId/code`、artifact 为空的 Record 补 artifact（placement 不变）；否则只在 title/link/pending 三源都没有该 (session, book, code) 时生成 `placement:'product'` 的 Record，`listed` 按 archived / subagent / cwd 三者过滤（见下）。普通章节会话也会发布产物，这条守卫防止它被搬进 `byArtifact`、从章列表消失。
  - 不列出（`listed:false`）但仍生成 Record：`origin==='subagent'`、`archivedIds`、以及**标题分支**的 `cwd` 不匹配（`targetPath` 非空时）；这些一律不计入 `unresolved`。link 分支照旧不看 `cwd`（旧实现的不对称，lead 明确本片不「修」，P3-1b 再议）；**products 分支则按 archived / subagent / cwd 三者都过滤**（spec §2.1：归档只留「来源已失效」证据、不进章节列表），与 link 的旧不对称有意不同。
  - `tier` 仅 `mode==='qa'`：`tierOf(id)` 命中 `SESSION_TIERS` 优先，否则从标题 `·快答` / `·精读` / `·长文` 回退，否则 `''`。
  - `loaded:false`（list 非 ready）返回空 records + 旧计数全零，语义同旧实现。
- 适配器：按旧顺序（title 行 → link → pending）分组，**保留旧 `book|code|id` 去重标记（不含 artifact）**，只排 `byChapter`（`byArtifact` 不排），`knownIds` / `unresolved` / `loaded` / `pendingCount` 逐项与旧实现相同；行字段与**键的存在/缺失**逐字段还原（title 行无 `link`、pending 行无 `viaLink`）。
- 契约影响：无——locale 键（zh=1494 / en=1492）、localStorage 键（50）、路由（113 / 前缀 2 / endpoints 97）与 `test/arch/snapshot.json` 均未变（快照零 diff，未 `--write`）；未动 Host、存储、`package.json`、`cordis.patch.yml`；无新工具/事件/路由。`sameDirectory` 只是换模块，导出面与行为不变。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node test\session-record.test.mjs` → 0（**41** checks：parity 深度相等 + 行形状/键存在 + loaded 语义 + 四优先级 + 多章身份 + products 两条 + archived/subagent/cwd 的 provenance-only `listed:false` + tier 三级回退 + `sameDirectory` 再导出）。
  - `node scripts\build-client.mjs --out client.js` → 0（**1834.1 KB**；HEAD 1823.9 KB）；隔一次再跑 sha256 不变（`9C444BC7…`）；`node --check client.js` / `index.js` / `src\host\*.js` + `src\host\routes\*.js` → 0。
  - `node test\session-artifact.test.mjs` → 0（8）；`session-modes` → 0（4）；`artifact-source-session` → 0（15）；`chat-pane` → 0（144）；`client-modules` → 0（9）；`client-build` → 0（16）。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=113 source=modules prefix=2 zh=1494 en=1492 localStorage=50 endpoints=97`，零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）；`node test\shelf-tree.test.mjs` → 0（68）；`node test\stores.test.mjs` → 0（109）。
  - 全套 `test/*.test.mjs` **74** 个文件：仅 `test\prefix-confirm.test.mjs` 既有陈旧红（基线 73 个文件同样只有它红），其余全 0。
- 风险 / 未覆盖：
  - **零可见变化只覆盖旧索引路径**：所有 UI 仍读 `buildSessionIndex`；本片没有把 products 接进来（`index.js` 不传），也没有改 `use-workbench` / 聊天面板 / 任何 UI。
  - **已知语义差（不进 parity fixture，P3-1b 拍板）**：同一 `(session, book, code, artifact)` 上 title 与 link 的 **mode 不同**时，Record 按 link 优先，适配器输出 `viaLink` 行；旧索引因 title 先占标记而输出 title 行。同章不同 artifact 的冲突由适配器按旧标记吃掉、不会多出行。真实创建路径两者一致，当前数据不触发；本片不为它放宽 parity 测试。
  - products 未接线：只用单测覆盖「补 artifact」「provenance-only」两类；provenance-only Record 的 `listed` 按 archived / `origin==='subagent'` / `cwd` 过滤（三者只留「来源已失效」证据、不进章节列表），P3-1b 接 `products.json` 时按此口径。
  - `cwd` 只影响 title / pending / products 分支；link 的旧不对称保留（不看 cwd），products 与 link 有意不同——这是 spec §2.1 的「归档不列」口径，不是漏改。
  - 未真机验证（无 UI 变化；`client.js` 需重启 DSH 才装载，本片不承诺 HMR）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯客户端内部读模型，无数据/存储迁移，旧行为随 revert 直接恢复。
- 用户可见：无变化——章节页会话列表、产物分组、来源会话与「已建未发」行都和之前一样。
- **CHANGELOG 草稿**：无用户可见变化，不进 CHANGELOG。内部：会话归属收敛为 `SessionRecord` 读模型，旧会话索引改为它的适配器，界面行为不变。

## T-20261210-14 · P3-1b Record 接线（聊天会话列表 / ChatTarget 可切章）

- 入口（文件 + 函数）：
  - `src/client/features/sessions/index.js`：`buildSessionIndex(...)` 返回值新增 additive 字段 `records`（`model.records` 原样；`loaded:false` 时 `[]`），JSDoc 同步。原有 `byChapter` / `byArtifact` / `knownIds` / `unresolved` / `loaded` / `pendingCount` 及行对象逐字段不变。
  - `src/client/features/chat/pane.js`：
    - `chapterSessionOptions(list, bookId, bookTitle, code)` 改为直读 `sessionRecords(...)`（`../sessions/record.js`），不再经 `buildSessionIndex`。合成单章 books 的方式照旧（`titles = [bookId, bookTitle 若非空且不同]`，每个 `{ id: bookId, title, chapters: [{ code, title: '' }] }`），`links/pending/archivedIds/freshIds` 传空、`isRetained:()=>false`、`tierOf:()=>''`；取 `listed===true && artifact==='' && bookId/code 匹配` 的 Record，按 `ALL_MODES` 分桶、桶内 `updatedAt` 降序、按 `sessionId` 去重，再整体 `updatedAt` 降序。输出行字段（`{id,mode,modeText,title,running,updatedAt}`，title 仍优先 `displayTitle`）与排序和旧实现逐项一致。
    - `ChatTarget` 按 P3 spec §4.1 补 `bookId/code`：`chatTargetsOf(chapter, products, bookId, code)` 的每个目标（默认本章 PDF、译文、产物 PDF）都带章节归属；新增模块内 `chapterTarget(bookId, code)` 只用于构造默认目标；`chatTargetKey(target)` 改为 `${bookId}|${code}|${kind}|${name}`（缺省空串；`name` 仍只对 `kind==='note'` 生效）。`ChatPaneBody` 的 `chatTargetsOf(chapter, props.products, props.bookId, props.code)` 与初始 `useState` 的 targetKey 都传 `props.bookId/props.code`；`targets.find(...) ?? targets[0]`、option 文本/select 行为不变。
- 原因：P3-1b 要求聊天侧只读唯一读模型（spec §2「所有新 UI 只读 Record」），并把目标升级为带章节的一等对象（§4.1「归属永远是章」「接口按可切章设计」）。本片只做接线，不做切章 UI，UI 文案/入口/交互保持零可见变化。
- 行为：无可见变化——聊天四槽的会话下拉、目标 PDF 下拉、标签文字、排序与选择行为都和之前一样；产物会话仍不出现在章节会话列表里（`artifact === ''`）。目标 option 的 `value`（内部 key）从 `kind|name` 变为 `bookId|code|kind|name`，不落存储、不进 locale，刷新/切章后按 `props.bookId/props.code` 重新推导。
- 契约影响：无新 locale 键（zh=1494 / en=1492）、无新 localStorage 键（50）、无新路由/端点（routes=113 / prefix=2 / endpoints=97）；未动 Host、存储、`package.json`、`cordis.patch.yml`、`test/arch/snapshot.json`。接口变化只有 `buildSessionIndex` 的 additive `records`（旧调用方不读即无影响）与模块内导出的 `chatTargetsOf` 多两个可选参数（测试用）。
- 验证（仓库根目录；全部 exit 0）：
  - `node --check client.js` / `node --check index.js` → 0；`src\host\*.js` + `src\host\routes\*.js` 逐个 `node --check` → 全部 0。
  - `node test\chat-pane.test.mjs` → 0（**146** 条：原 144 条覆盖保留，新增 2 条——① 章节列表在 `updatedAt` 相同时仍按模式顺序、整体最新在前、产物会话不出现；② 每个 target 带 `bookId/code` 且默认 target 的 key 稳定）。
  - `node test\session-record.test.mjs` → 0（**43** 条：原 41 条 parity/模型断言保留，新增 2 条——① `buildSessionIndex(...).records` 是数组、条数与模型一致、含 `placement`/`listed`；② `loaded:false` 时 `records` 为 `[]` 且旧字段仍旧值）。
  - `node test\session-artifact.test.mjs` → 0（8）；`node test\session-modes.test.mjs` → 0（4）；`node test\artifact-source-session.test.mjs` → 0（15）；`node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）；`node test\shelf-tree.test.mjs` → 0（68）；`node test\stores.test.mjs` → 0（109）。
  - `node scripts\build-client.mjs --out client.js` → 0（**1834.1 → 1835.2 KB**，+1127 B）；连跑两次 sha256 一致 `A7BE0875F1258A65A927F6B767F5953274B1260C5C96B0E2C06973D4B25E24ED`。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=113 source=modules prefix=2 zh=1494 en=1492 localStorage=50 endpoints=97`，零 diff，未 `--write`）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - 全套 `test/*.test.mjs` **74** 个文件：仅 `test\prefix-confirm.test.mjs` 既有陈旧红（与改动前一致），其余 73 个全 0。
  - 额外差分核对（仓库外一次性脚本，未入库）：300 组随机会话列表上，旧 `buildSessionIndex` 路径与新直读 Record 路径的 `chapterSessionOptions` 输出 JSON 逐行相同（0 处不一致）。
- 风险 / 未覆盖：
  - 已知语义差（T-13 已记录、本片沿用）：同一 `(session, book, code, artifact)` 上 title 与 link 的 **mode 不同**时，Record 按 link 优先，旧索引按 title 先行占位；聊天会话列表因此显示 link 的 mode。真实创建路径两者写同一 mode，当前数据不触发；测试未放宽该语义。
  - 切章未做：`ChatTarget` 已带 `bookId/code`，但聊天仍只列当前章、`ChatPane` 的 key 仍是 `bookId|code`，没有切章 UI；跨章多开留给后续切片。
  - 目标 option 的内部 value 变了（不落存储）；若有浏览器自动化/手测脚本按 `reader|` / `note|...` 匹配 DOM，需要同步改为新格式。仓库测试已同步。
  - 未真机验证（`client.js` 需重启 DSH 才装载；本片不承诺 HMR）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯客户端内部读模型接线，无数据/存储迁移，旧行为随 revert 直接恢复。
- 用户可见：无变化——聊天面板的会话下拉、参照 PDF 下拉、标签与操作都和之前一样；只是内部改为直接读 SessionRecord，并为后续切章带上章节归属。
- **CHANGELOG 草稿**：无用户可见变化，不进 CHANGELOG。内部：聊天面板的本章会话列表改读 `SessionRecord` 唯一模型；`ChatTarget` 带上 `bookId/code` 为切章做准备；`buildSessionIndex` 新增 additive `records`，界面行为不变。

## T-20261210-15 · P3-1c products 接线（provenance 只补已有 Record）

- 入口（文件 + 函数）：
  - `src/client/features/sessions/record.js`：`sessionRecords` 第 4 段（products）——provenance-only Record 的 `listed` 固定为 `false`（删掉 archived / subagent / cwd 的 `hidden` 三元，注释记 boss P3-1c 拍板：不进列表、只留来源证据）；「已有同章 Record 补 artifact」的路径与 `placement` 不变。模块 JSDoc 与 `sessionRecords` 的优先级说明同步为「provenance 只补已有 Record 的产物；只有 provenance 的会话生成不列出的 Record」。
  - `src/client/features/sessions/index.js`：`buildSessionIndex(list, books, targetPath, pending, archivedIds, freshIds, links, products = [])` 新增第 8 个可选参数，透传 `sessionRecords({ ..., products })`；不传时为 `[]`，旧调用方行为逐字段不变。新增纯函数并导出 `productProvenance(artifacts)`：把 artifacts 这个 `${bookId}|${code}` map 拍平成 `{ sessionId, bookId, code, artifact: stem, title, mode, updatedAt }` 行——只收 `phase === 'ready'` 且 `products` 是对象的条目、有来源会话的记录；`bookId/code` 优先取 `record.book/code`，缺失时用 `key.indexOf('|')` 拆 key；**来源会话/mode 优先取 `record.source`，缺失时读行上的 `sessionId/mode`（见下「数据形状」）**。
  - `src/client/app/use-workbench.js`：`buildSessionIndex(...)` 第 8 实参传 `productProvenance(artifacts)`（同一 hook 已有的 `artifacts` state，未新增 state/memo）；import 增加 `productProvenance`。
  - `test/session-record.test.mjs`：3 条 provenance-only 断言改为 `listed === false`；新增 7 条（3 条 adapter 接线 + 4 条 `productProvenance` 直测），43 → **50** checks。
- 原因：P3-1a 建了 Record 模型、P3-1b 把聊天会话列表接上，但章节/产物侧仍不知道每个产物是谁发布的（`buildSessionIndex` 一直不传 `products`）。boss 2026-12-10 13:5x 拍板：**provenance 只补已有 SessionRecord，不新建会话行**——产物不能凭 provenance 冒出一条会话；只有 provenance 的会话保留为「来源已失效」证据，一律不列出、不占 `knownIds`。
- 数据形状（与任务书假设不同，已核对 HEAD）：
  - 任务书写的是 `artifacts[key].products[stem]` 为 `ProductRecord`（`source: { sessionId, mode }`，`src/host/stores/products.js:207`），但 HEAD 的 GET `/pdfdesk/artifacts` 与 POST `trace-products` 调的是 `readProducts()`（`src/host/stores/products.js:305`，注释标 **deprecated**），它用 `legacyRowOf` 把记录压回**扁平 legacy 行** `{ sessionId, title, mode, createdAt, updatedAt }`，`productsInListing` 原样透传。`src/client/features/artifacts/artifacts.js:75-78` 的注释也写「source is the flat provenance row the artifacts route sends back」。
  - 因此 `productProvenance` **兼容两种形状**：优先 `record.source.sessionId/mode`（`ProductRecord`），缺失时读行上的 `sessionId/mode`；`title`/`updatedAt` 两种形状同名字段。严格只认 `source` 会让本片在真实数据上恒返回 `[]`（运行时零效果），故不采用。
  - 测试两条真实/未来形状各一：adapter「补 artifact 进 byArtifact」用**扁平行**（真实数据端到端），provenance-only 用 **`ProductRecord`**（未来形状）；`productProvenance` 直测同时覆盖两种形状与 key 拆 book/code。
  - 后续若把路由换成 `readProductRecords`（P2 2.2 计划），客户端这里**无需改**：`source` 分支自会命中。
- 行为（可见变化）：
  - 章节页会话列表与产物分组在多数情况下不变：provenance 只补 artifact，placement 仍记 `title` / `link`；章节会话标题里本来带产物段时，它早就在 `byArtifact`。
  - **唯一可见变化**：已有会话的标题丢失了产物段（产物发布后被改名 / 标题被截断，但 provenance 仍指向它）而该章有它的产物记录时，provenance 用自己的标题解析出非空产物段，给这条已有 Record 补上 artifact；该行随即从章节会话列表移到产物分组（`byArtifact`），不再在章节列表出现。
  - provenance-only（只有产物记录、会话已不在列表）：不产生任何 byChapter / byArtifact 行、不进 `knownIds`；`index.records` 里能读到 `placement:'product'`、`listed:false` 的 Record，但现有 UI 不渲染它（零可见变化）。
  - 旧调用方不传第 8 参：`records` 里不会出现 `placement:'product'`，parity 断言已覆盖。
- 契约影响：无新 locale 键/键结构、无新 localStorage 键、无新路由/端点/事件；未动 Host、存储、`package.json`、`cordis.patch.yml`、`test/arch/snapshot.json`（arch 快照零 diff）。接口只新增 `buildSessionIndex` 第 8 个可选参数与导出 `productProvenance`（旧调用方不读即无影响）；`records` 里多出 `listed:false` 的 product Record 属 additive（现有 UI 只渲染 `listed === true` 的行）。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node --check client.js` / `node --check index.js` → 0；`src\host\*.js` + `src\host\routes\*.js` 逐个 `node --check` → 全部 0。
  - `node test\session-record.test.mjs` → 0（**50** checks：原 43 条 parity/模型断言保留并改为新口径，新增 7 条——3 条 adapter 接线：补 artifact 进 byArtifact 且出 byChapter（扁平行，真实数据）、provenance-only 不产行不占 knownIds（ProductRecord，未来形状）、不传 products 无 product Record；4 条 `productProvenance`：ready 拍平、扁平 legacy 行、非 ready/坏 record/空 sessionId 跳过、book/code 从 key 拆）。
  - `node test\chat-pane.test.mjs` → 0（146）；`session-artifact` → 0（8）；`session-modes` → 0（4）；`artifact-source-session` → 0（15）；`client-modules` → 0（9）；`client-build` → 0（16）；`shelf-tree` → 0（68）；`stores` → 0（109）。
  - `node scripts\build-client.mjs --out client.js` → 0（1835.2 → **1837.0 KB**，+1,868 B）；连跑两次 sha256 一致 `66B1AA9F552912649B9AAACFEE772275285DC021365E3FEA3E7E2025C3B3D767`（1,881,098 B）。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=113 source=modules prefix=2 zh=1494 en=1492 localStorage=50 endpoints=97`，零 diff，未 `--write`）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - 全套 `test/*.test.mjs` **74** 个文件：仅 `test\prefix-confirm.test.mjs` 既有陈旧红（与改动前一致），其余 73 个全 0。
- 风险 / 未覆盖：
  - products 只在「该章 artifacts 已读到」（`phase === 'ready'`）时才有；未展开/未读过的章不补 artifact，也不产生 product Record。有意为之：只有 Host 已确认文件存在且带 source 的产物才算证据。
  - 「标题丢产物段」的判定用的是 provenance 自己的 `title`（发布时标题）经 `parseSessionTitle` 的结果，这是补 artifact 的闸门；会话改名后即使 provenance 有 stem 也不会补，避免把普通章节会话搬进产物分组、从章列表消失。
  - 补 artifact 后该会话从章节列表移到 `byArtifact`：章节会话列表由 `byChapter` 渲染，所以该行会从章节会话列表消失；「打开来源会话」走 `knownIds` / `chapterSessionIds`（后者同时扫 `byArtifact`），仍可打开。office 产物打开依赖「本章第一条会话」（`chapterSessionId` 只读 `byChapter`），若该章唯一会话被移走，会退化为 `officeArtifactHint` 提示——已知边角，本片不修。
  - provenance-only 的 `records` 目前没有 UI 消费者（留给后续「来源已失效」展示）；因不进 `knownIds`，产物面板仍把它的产物行显示为「来源未知」。
  - 未真机验证（`client.js` 需重启 DSH 才装载；本片不承诺 HMR）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；无数据/存储迁移、无新存储键，旧行为随 revert 直接恢复。
- 用户可见：多数章节的会话列表与产物分组不变。仅当某个已有会话的标题里丢了产物段、而它的产物 provenance 仍指向它时，该会话会被归入产物分组，章节会话列表里不再显示它。
- **CHANGELOG 草稿**：一般情况无可见变化，不进 CHANGELOG——产物 provenance 现在只用来补已有会话的产物归属，不会凭空多出会话行。为什么仍可能看到变化：如果某个已有会话的标题里丢了产物段（发布产物后被改名 / 标题被截断），它会被归到对应的产物分组，从章节会话列表移出。

## T-20261210-16 · P3-2a 前缀/OCR 只读状态接口

- 入口（文件 + 函数）：
  - `src/host/routes/chapter.js`：`createChapterRoutes` 新增第 6 条路由 `GET /pdfdesk/chapter-prefix`（`path` 排在 `base-session` 之后，其余 5 条路由逐字未改）。
  - 新增 `src/client/features/chat/prefix.js`：`chapterPrefixQuery(book, code)`（纯函数，code 小写、两值 encode）与 `readChapterPrefix(book, code)`（`request('GET', chapterPrefixQuery(...))`，JSDoc 写清返回形状与「只读、不建前缀」）。
  - 新增 `test/chapter-prefix.test.mjs`（**36 checks**）。
- 原因：聊天要判断本章有没有前缀/OCR，不能盲发 `POST /pdfdesk/base-session`（会建隐藏 base 会话并花钱）。P3-2a 先把状态读出来：读 `sessions.json` + PDF stat + OCR sidecar + `options.ocr.status`，零写、零计费；聊天占位/按钮/状态机留给 P3-2c。
- 行为：
  - 只接受 GET（复用 `contracts.js` 的 `allows`）；其它方法 405 `method-not-allowed`（文案「这个接口只接受 GET」）。
  - `book` 原样、`code` 转小写；`chapterPdf` 找不到 → 404 `missing-file`（与同文件其他路由同文案）。`stat` 得 `{size, mtimeMs: Math.round}`。
  - `scan` 与 base 会话同口径：`prepareChapterText(... allowEmpty:true)` 的 `quality === 'low'`，不引入 imageRatio；允许补写派生 `text.md` 缓存（与 GET `/chapter-text` 相同），不写会话/前缀/OCR。
  - `prefix`：无 `sessions.json` → `missing`；`chapterSessionsStale(manifest, identity)` → `stale`；`base.id` 非空且 `atSeq >= 1` → `ready`；否则 `missing`。stale 时仍回传旧 `base`/`branches`，供 UI 提示「重建」。
  - `base` 只在结构有效时 `{id}`（stale 也回传）；`branches` 只保留非空字符串值，键名原样（不止五个模式）。
  - OCR：`options.ocr.status(book, code)`（缺服务时为 null，不抛）+ `loadOcr(libraryDir, book, code, identity)`（只传 size/mtime）。状态优先级：running > sidecar done > error > missing；`done/total` 在 running 时取任务自己的 `done/total||pages`，否则取 sidecar 的 `pages.length`。（case ⑤ 的 2/5 要求 running 进度不被已完成 sidecar 的 2/2 覆盖。）
  - 响应 200 只有 `{ ok, prefix, scan, base, branches, ocr:{state,done,total} }`，无多余字段；异常 → 500 `prefix-status-failed` + `String(error?.message ?? error)`。
- 契约：新增 1 条 GET 路由，`arch-snapshot --write` 后 **routes 113→114**；`prefixRoutes=2`、locale（zh=1494 / en=1492）、`localStorage=50`、`endpoints=97` 均不变（`readChapterPrefix` 把 query 交给变量，endpoint 扫描器仍只记字面量；按 spec §12.2「endpoints 不变」）。无 locale 键、无 localStorage/存储键、无事件。未动 `chapter-sessions.js`/`ocr.js`/`create.js`/聊天 UI/`use-workbench`，未改现有路由行为。
- 验证（仓库根目录；除注明外 exit 0）：
  - `node --check client.js` / `node --check index.js` → 0；`src\host\*.js` + `src\host\routes\*.js` 逐个 `node --check` → 全部 0。
  - `node test\chapter-prefix.test.mjs` → 0（**36/36**：路由注册；无 manifest；ready；stale 仍带 base/branches；OCR done；running 的 2/5；error 与 sidecar 优先；扫描 `scan:true`；405；404；query 编码/空值；`readChapterPrefix` 的 GET 与无 body，fetch 为桩）。
  - `node test\ocr-route.test.mjs` → 0（20/20）；`node test\ocr.test.mjs` → 0（43/43）；`node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）；`node test\shelf-tree.test.mjs` → 0（68）；`node test\stores.test.mjs` → 0（109）。
  - `node scripts\arch-snapshot.mjs`（改前）→ 1，唯一 diff `routes: added /pdfdesk/chapter-prefix`；`--write` → 0（`routes=114 source=modules prefix=2 zh=1494 en=1492 localStorage=50 endpoints=97`）；再跑不带 `--write` → 0（零 diff）。`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node scripts\build-client.mjs --out client.js` → 0（**1837.0 KB / 1,881,098 B**，与 T-15 同大小；新增模块尚未被 UI import，esbuild 按 tree-shaking 未收进 bundle，产物变化只有头部的 source hash）；连跑两次 sha256 一致 `DA7FAC2AF4B2A6F60F27CC628612D9BAB753C142A2EC3B85C09ACBBA13436F4F`。
  - 全套 `test/*.test.mjs` **75** 个文件（新增本片 1 个）：仅 `test\prefix-confirm.test.mjs` 既有陈旧红（1 条 `the client forwards the token total to the modal`，与改动前一致），其余 74 个全 0。
- 风险 / 未覆盖：
  - **未接线 UI**：`prefix.js` 本片没有任何 UI 模块 import，esbuild tree-shaking 掉，`client.js` 体积不变；P3-2c 在聊天占位/按钮里 import 后才会进 bundle。`readChapterPrefix` 目前只能被测试直接调用。
  - **scan 判定同 base**：只看 `text.quality === 'low'`，不看 `pdf_scan.imageRatio`；imageRatio 高但文字层可用的章仍判 `scan:false`（与 base 会话一致，spec §12.6 已拍板）。
  - **OCR 不跑 nativeOf**：只读 sidecar + `options.ocr.status`；不启动、不计费、不写 `ocr.json`。
  - **缓存副作用**：`prepareChapterText` 在无缓存/PDF 变化时会跑 `pdf_text.py` 并写 `.pdfdesk/cache/<book>/<code>/text.md`（与 GET `/chapter-text` 相同）；这是本接口唯一的写。测试用桩 `toolOutput`，真机首次打开会有一次提取耗时。
  - **stale 时回传旧 base/branches** 是任务书 case ③ 的要求（便于 UI 提示），不代表这些会话仍可用；P3-2c 必须按 `prefix` 判断，不能只看 `base != null`。
  - 未真机验证（无 UI 变化；重启 DSH 后本接口只会被 2c 调用；本片不承诺 HMR）。
- 回退：单 commit 整体 revert（含 `client.js` 重建与 `test/arch/snapshot.json` 回退）；无数据/存储迁移、无新键。
- 用户可见：无变化——本片没有 UI 消费者，聊天/阅读器界面与之前一样。
- **CHANGELOG 草稿**：无用户可见变化，不进 CHANGELOG。内部：新增只读 GET `/pdfdesk/chapter-prefix`，一次返回本章前缀（ready/missing/stale）、是否扫描件、base/branches 与 OCR 状态，供聊天判断「有没有前缀」；不建会话、不写前缀/OCR、不计费。

## T-20261210-17 · P3-2b 聊天创建接线（createSession 三选项 + createChatSession + 列表改读 Record）

- 入口（文件 + 函数）：
  - `src/client/features/sessions/create.js`：`createSession(chapter, mode, options)` 顶部新增三个**默认关闭**的选项（`const inline = options !== undefined && options.inline === true`，`ensureOcr` / `requirePrefix` 同形）。
    - `inline`：不注册 350 ms 的 prefix 等待弹窗 timer（`let waitTimer = null`，仅 `!inline` 时 `window.setTimeout`；内层 `finally` 改成 `waitTimer !== null` 才 `clearTimeout`）；`showEntryDialog` 增加 `!inline &&`；成功后的全局 `sessionCreated` 提示在 inline 时跳过（其余 `showNotice` 未动）。
    - `ensureOcr`：OCR 探测/启动条件由 `options !== undefined && options.jump === true` 改为 `options !== undefined && (options.jump === true || ensureOcr)`；探测/启动/失败提示逻辑本身未改。
    - `requirePrefix`：`ensureSharedBranch` 的 `catch` 最前加分支——先 `console.warn('[pdfdesk] base-session failed; the chat keeps its prefix gate', error)`，再 `throw error`；不 `showNotice`、不 `recordNotice`、不 `sessionId = ''`、不进入普通会话 fallback。外层 `finally` 仍清 `creatingRef` / `creatingKey` / `creatingMode` / `setPrefixWait(null)`。
  - `src/client/app/use-workbench.js`：`useSessionFactory(...)` 之后新增 `const createChatSession = useCallback(async (bookId, code, mode) => {...}, [book, catalog, createSession])`：`book === null || catalog === null || book.id !== bookId`、`book.chapters` 非数组、找不到 `chapter.code === code`、`createSession` 返回非非空字符串 → 抛 `new Error(format('sessionCreateFailed'))`；否则调 `createSession(chapter, mode, { jump:false, inline:true, ensureOcr:true, requirePrefix:true })` 并返回 id。不 `openHostSession`、不 jump。`paneProps` 新增 `createChatSession`（`sessionIndex` 原本就在 `paneProps`，未动）。
  - `src/client/app/panes/reader.js`：`ReaderPaneBody` 新增 `const sessionRecords = paneProps.sessionIndex !== null && paneProps.sessionIndex !== undefined && Array.isArray(paneProps.sessionIndex.records) ? paneProps.sessionIndex.records : []`；`h(SplitWorkspace, …)` 传 `sessionRecords` 与 `onCreateChatSession: paneProps.createChatSession`。
  - `src/client/features/workspace/split.js`：`SplitWorkspace` 与 `SplitPane` 解构 `sessionRecords` / `onCreateChatSession`（大括号解构同时避开 `check-client-modules` 对裸对象键 `sessionRecords` 的误报），两处 `h(SplitPane, …)` 与 `SplitPane` 里的 `h(ChatPane, …)` 都传同一对 prop；两处 JSDoc `@param` 同步。菜单/布局/`onStartChat` 等逻辑未动。
  - `src/client/features/chat/pane.js`：`chapterSessionOptions(records, bookId, code)` 改为直读 `sessionIndex.records`（删掉合成单章 books 与 `sessionRecords(...)` 调用，不再 import `useSessionList` / `sessionRecords`）；过滤 `record.listed === true && record.artifact === '' && record.bookId/bookId 与 record.code/code 匹配`，`ALL_MODES` 分桶、桶内 `updatedAt` 降序、按 `sessionId` 去重、整体再 `updatedAt` 降序；行字段 `{id,mode,modeText,title,running,updatedAt}` 与 title 优先 `displayTitle` 逐项不变。`ChatPaneBody` 用 `const records = Array.isArray(props.sessionRecords) ? props.sessionRecords : []`，`sessions` memo 依赖改为 `[records, props.bookId, props.code]`；`onCreateChatSession` 只接住不调用（2c 用）；`ChatPane` / `ChatPaneBody` 的 JSDoc props 补两键。
  - `test/chat-pane.test.mjs`：会话列表 fixture 由 `SessionListState` 改为 Record 数组（每条 `sessionId/bookId/code/artifact:''/mode/listed:true/displayTitle/title/running/updatedAt`），直测 `chapterSessionOptions(records, 'book-1', 'c01')`；原 9 条列表断言全部保留（只本章 / 最新优先 / 别章排除 / 产物会话排除 / 旧书名标题仍找到 / running / modeText / 空 Record 列表 / 空章 code）；新增 3 条（pending Record 出现在本章列表且排第一、`artifact !== ''` 的 listed Record 排除、同一 `sessionId` 重复两次只出一行）。静态段新增 9 条接线断言（列表读 `props.sessionRecords` 且不再 `useSessionList`、`createChatSession` 四选项、`paneProps` 带该键、不 open/jump、reader/split 逐层传参、`create.js` 三选项与 inline/requirePrefix 分支）。
- 原因：P3-2c 的聊天占位 +「新建前缀与 OCR」按钮需要一条**没有 jump、不弹全局等待弹窗、失败不回退普通会话**的创建路径（spec §12.3/§12.4），并且会话列表要能出现刚建的 pending 行。本片只做接线：不改聊天占位/按钮/进度、不新增 locale、不改 UI 文案。
- 行为：**零可见变化**。没有 UI 调用 `createChatSession`（`ChatPane` 只接住 prop，2c 才调用），所以页面上不会出现新建会话、不会新增 pending 行；聊天四槽的下拉列表来源换成同一份 Record 后，条目、顺序、标题、running 与之前一致；章节页 / 右栏 / 另起 / 译文 / 产物等旧入口仍走 `createSession` 的旧路径（三选项默认 false，逐行等价）。
- 契约影响：无新 locale 键、无新 localStorage/存储键、无新路由/端点/事件；未动 Host、存储、`package.json`、`cordis.patch.yml`、`test/arch/snapshot.json`。接口变化只有：`createSession` 的 `options` 新增三个默认关闭的可选键；`paneProps` 新增 `createChatSession`（hook-bindings 169 props，旧 panes 不读即无影响）；`chapterSessionOptions` 的签名改为 `(records, bookId, code)`（模块内 + 测试使用，无外部调用方）；`SplitWorkspace`/`SplitPane`/`ChatPane` 新增两个可选 prop。聊天会话列表改读 `sessionIndex.records`：**pending 行会出现在列表里**（目前只在 2c 真正调用创建后出现），`artifact !== ''` 的产物会话仍被过滤，`listed !== true` 的 Record 仍不列出。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node --check client.js` / `node --check index.js` → 0；`Get-ChildItem src\host\*.js, src\host\routes\*.js | ForEach-Object { node --check $_.FullName }` → 0 个失败。
  - `node test\chat-pane.test.mjs` → 0（**158** checks：原 146 条覆盖保留，新增 12 条 = 3 条 Record 列表行为 + 9 条源码接线；render/静态断言未放宽）。
  - `node test\session-record.test.mjs` → 0（50）；`node test\session-artifact.test.mjs` → 0（8）；`node test\chapter-prefix.test.mjs` → 0（36/36）；`node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）；`node test\shelf-tree.test.mjs` → 0（68）；`node test\stores.test.mjs` → 0（109）。
  - `node test\prefix-confirm.test.mjs` → **1**（预期既有陈旧红：12 checks 中仅 `the client forwards the token total to the modal` 失败，与改动前一致，本片未碰该文件）。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=114 source=modules prefix=2 zh=1494 en=1492 localStorage=50 endpoints=97`，零 diff，未 `--write`）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）；`node scripts\check-hook-bindings.mjs` → 0（11 hooks / 102 names / 3 panes / **169** props）。
  - 全套 `test/*.test.mjs` **75** 个文件：仅 `test\prefix-confirm.test.mjs` 既有 1 红，其余 74 个全 0。
  - `node scripts\build-client.mjs --out client.js` → 0（1,881,098 → **1,883,086 B**（1839.0 KB），+1,988 B）；连跑两次 sha256 一致 `451C21CAFC6DDA2914250BD980A057BA56BD7898E5A77FB9E938FC46E491AF7B`。`git diff client.js` 为 355/326 行：其中 ~298 行是 `record.js` 模块块因 import 边变化被 esbuild 挪位，其余是本片改动；`client-build`（重编译比对 sha）通过即为准。
- 风险 / 未覆盖：
  - **pending 行可见性**：聊天会话列表现在直接读 `sessionIndex.records`，`pending:true` 的 Record 会作为一行出现（含 `listed:true` 的产物 pending 会被 `artifact === ''` 过滤）。本片没有调用方，所以页面上看不到；2c 接线后，新建期间会先出现 pending 行——这是 spec §12.3 期望的「新 pending Record 出现后自动选中」。
  - **`createSession` 改动回归面**：三选项默认 false，旧入口逐行等价（OCR 条件、timer、catch、finally、弹窗、`sessionCreated` 提示都已按 `inline/ensureOcr/requirePrefix === false` 逐条核对）；未覆盖的是 `requirePrefix:true` 与 `inline:true` 组合的真实 Host 失败路径——本片没有 UI 调用方，留待 2c 真机手测（重启 DSH）。
  - **inline 只跳过 `sessionCreated`**：OCR 启动失败 / 质量未知、以及 `briefInSession === false` 时 `beginPrefill` 成功后的 `sessionWithContext`/`sessionWithOutline` 仍会走全局 `showNotice`。2c 若要聊天内零全局提示，需要在那时再定（本片按任务书只跳过 `sessionCreated`）。
  - **单飞仍靠 `creatingRef`**：`createChatSession` 沿用页面既有的 `creatingRef`（同时只建一个）；`createSession` 在 `creatingRef.current` 为真时静默 `return undefined`，此时 `createChatSession` 会抛 `sessionCreateFailed`——2c 需自己保证四槽 `creatingRef` 单飞后再调用。
  - **未真机验证**（`client.js` 需重启 DSH 才装载；本片不承诺 HMR）；聊天列表里的旧书名会话依赖 `buildSessionIndex` 已按 title/书名解析出 `bookId`（T-13/T-14 的 parity 已覆盖），本片未改该路径。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯客户端内部接线，无数据/存储迁移、无新键，旧行为随 revert 直接恢复。
- 用户可见：无变化——聊天面板的四个模式、会话下拉、参照 PDF 下拉、发送/流式都与之前一样；聊天内部改为从工作台唯一的会话 Record 里取本章列表，并为 2c 准备了「新建前缀会话」的回调。
- **CHANGELOG 草稿**：无用户可见变化，不进 CHANGELOG。内部：`createSession` 支持「内联建前缀 / 无 jump 也跑 OCR / 前缀失败不回退」三个默认关闭的选项；工作台新增 `createChatSession(bookId, code, mode)`；聊天本章会话列表改读工作台的 `sessionIndex.records`（pending 行会出现）；`createChatSession` 与本片新增的两个 pane prop 目前没有 UI 调用方。

## T-20261210-18 · P3-2c 聊天前缀 UI（占位/按钮/进度/重试 + 四槽）

- 入口（文件 + 函数）：
  - `src/client/features/chat/prefix.js`：保留 P3-2a 的 `chapterPrefixQuery` / `readChapterPrefix`，新增四个导出——
    - `chatPrefixPhase(status)`：无 status / 非对象 → `loading`；`status.prefix === 'ready'` → `ready`；其余（missing / stale）→ `prefix`。
    - `chatPrefixAction({ phase, building, failure, hasSession })`：`building === true` → `building`；`failure` 非 null → `retry`；`phase === 'loading'` → `loading`；`'prefix'` → `prefix`；`'ready'` 且 `hasSession !== true` → `session`；否则 `none`。只有 `none` 可发送。
    - `chatPrefixLocked(action)`：`action !== 'none'`。
    - `useChatPrefix({ bookId, code, onCreate, onCreated })`：state `status`（payload|null）/`loading`（初始 true）/`building`/`failure`（null 或 `{kind:'status'|'prefix'|'session', message}`）；`reload()` 读 GET（`book`/`code` 为空时直接 `{prefix:'ready'}` + loading false；否则 `readChapterPrefix(...)` 成功时清 failure + `setStatus`、失败时 `failure{kind:'status'}`——**读失败不是建失败**，重试只重读），带 generation + alive 守卫，`finally` loading false；`useEffect` 依赖 `[bookId, code]` 调 reload；`create(kind, mode)` 用 `busy` ref 单飞，`onCreate` 不是函数直接返回 `''`，先清 failure、置 building，`await onCreate(bookId, code, mode)` 返回非空 sessionId 才 `onCreated(id, mode)` + `await reload()`，抛错 → `setFailure({kind: 'prefix'|'session', message})`，`finally` 复位；返回 id / `''`。不新增 localStorage、不注册事件、不写会话历史、不触发模型回合。
  - `src/client/features/chat/pane.js`：`ChatPaneBody` 在既有 state/ref 之后调 `useChatPrefix`（`onCreate: props.onCreateChatSession`，`onCreated` 写 `picked[mode]`）；`rows` 之后算 `prefixAction`（`bookId`/`code` 非空才算，否则 `none`）与 `prefixLocked`；`sendDraft` 开头加 `if (prefixLocked) return`（Enter / 旧按钮都无法绕过）。
    - 消息列表最前加固定 `<li data-prefix=… data-role="assistant">`（`prefixAction === 'none'` 或 loading 无文案时不渲染）：`prefix` → `chatPrefixMissing` + `prefixWaitHint`（一次建立、成本说明）；`session` → `chatPrefixReadyNoSession`；`building` → `chatPrefixBuilding`，且 `status.scan === true` 时其下渲染 `h(OcrProgressLine, { target: { book, code } })`；`retry` → `chatPrefixFailed`（「建立前缀失败：<message>」，带 `prefix.failure.message`；不再复用「打开会话失败」）。
    - composer：`prefixLocked && prefixAction !== 'loading'` 时不渲染发送/停止，改渲染一个 `md-btn md-btn-small` 操作按钮——label：building → `chatPrefixBuilding`、retry → `chatPrefixRetry`、prefix → `chatPrefixCreate`、session → `chatPrefixSession`（`mode` = 当前槽 `mode.<mode>` 文案）；`disabled` = `prefix.building === true || typeof props.onCreateChatSession !== 'function'`；点击时若 `prefix.failure.kind === 'status'` → `prefix.reload()`（只重读，不建、不花钱），否则 `prefix.create(kind, activeSlot)`（kind = retry ? failure.kind : session ? 'session' : 'prefix'）。**`loading` 不当作建前缀**：走原 sending / running / send 三分支，`face === null` 让发送按钮禁用、文案仍是 `chatSend`，不显示任何前缀占位/动作按钮；未锁定时原三分支逐行保留（仅整体缩进一层）。
  - `src/client/shared/locale.js`：zh/en 各 +7 键，插在 `chatRoleAssistant` 之后：`chatPrefixMissing` / `chatPrefixReadyNoSession` / `chatPrefixCreate` / `chatPrefixBuilding` / `chatPrefixRetry` / `chatPrefixFailed`（`{message}` 占位符）/ `chatPrefixSession`（`{mode}` 占位符）。只加值，不改层级与其它键。
  - 新增 `test/chat-prefix.test.mjs`（**37** checks）；`test/chat-pane.test.mjs` 158 → **198** checks（新增 7 键×2 的 locale 断言、P3-2c 静态断言与 render 断言；render 段：status 未到时显示**禁用的普通发送按钮**、不出现建前缀文案/按钮，并新增「textarea 可编辑」「loading 不显示长文案」两条负向断言）。
- 原因：P3-2a 给了只读状态、P3-2b 给了没有 jump / 不弹全局等待窗 / 失败不回退的 `createChatSession`，但聊天 UI 仍只有一条普通发送路径——空会话里用户看到「本章还没有会话」，没有任何入口建前缀，模型也无从谈起。spec §12.1 拍板：固定消息是 UI 占位（assistant 样式、不进历史、不触发回合），章级前缀与槽级会话分开判，每槽一条分支，四槽共用一次建立，失败锁死 + 重试、不自动回退、不提供主动跳过。
- 行为（用户可见）：
  - 打开一个章级没有前缀（或 PDF 重导入后 stale）的章节聊天：消息区第一条是 AI 样式的固定说明「本章还没有共享前缀与 OCR。建立一次后，提取 / 答疑 / 习题 / 导读共用。」+ 旧文案的一次性成本提示；输入框可正常打字，但 Enter 与发送位置变成「新建前缀与 OCR」，发不出去。
  - 点击后按钮变「正在建立前缀…」并禁用；扫描件章在占位下方出现 OCR 行（沿用 `OcrProgressLine`，900 ms 轮询 `chapter-ocr status`），文本层章没有这一行。成功后 `reload()` 读回 ready，该槽新会话（pending Record）出现并自动选中，占位消失、发送解锁。
  - 章级前缀已 ready、但当前模式没有会话（例如此前只建过答疑）：占位说「本章前缀已建立，这个模式还没有会话。」，按钮是「新建<模式>会话」；点击复用 base，不重复收前缀 token。四个槽各建一次，共用同一份前缀，每槽一条分支。
  - 状态 GET 还没返回时：composer 是禁用的普通「发送」按钮（不是「正在建立前缀…」），消息区没有占位；GET 失败才出现占位 +「重试」，且这个重试只重读状态（`failure.kind === 'status'`），不会转去建前缀、不花钱。
  - 建前缀 / 建会话抛错（Host 失败、网关超时、`createSession` 内的 `requirePrefix` 失败……）：占位变「建立前缀失败：<原因>」，按钮「重试」；失败期间依旧不可发送，不自动回退普通会话，也没有跳过按钮。重试成功后照常解锁。
  - 前缀 building 期间切到别的槽：四个槽都读同一份 `status`/`building`，按钮同样禁用；草稿按槽各自保留（既有 drafts 逻辑未动）。
  - 关闭聊天 / 切章：hook 卸载，重开按 GET 重新判；已建好直接 ready（不重复建、不再收前缀费）。
- 契约影响：**+7 locale 键 × 2**（zh 1494 → 1501 / en 1492 → 1499），`test/arch/snapshot.json` 由 `--write` 更新；`routes=114`、`prefixRoutes=2`、`localStorage=50`、`clientEndpoints=97` 均不变。无新路由、无存储键、无跨包事件、无新 CSS 类；`prefix.js` 只 import 既有 `shared/react` 与 `shared/api`，`pane.js` 新增 `./prefix.js` 与 `../ocr/progress.js` 两条模块边。固定占位不写会话历史、不产生模型回合；`createSession` / `createChatSession` / Host 一行未改。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node --check client.js` / `node --check index.js` → 0；`Get-ChildItem src\host\*.js, src\host\routes\*.js | ForEach-Object { node --check $_.FullName }` → 0 个失败。
  - `node test\chat-prefix.test.mjs` → 0（**37**：phase 7、action 10、locked 7、模块表面 13——含既有 query 编码、无 localStorage/事件/`.prompt(`，status 读失败 kind / 读失败不记 prefix·session / 成功清 failure / create 保留 prefix·session，以及 `chatPrefixFailed` 两表存在且带 `{message}`）。
  - `node test\chat-pane.test.mjs` → 0（**198**，原 158 条覆盖未删；render 段改写/新增见上）。
  - `node test\chapter-prefix.test.mjs` → 0（36/36）；`session-record` → 0（50）；`client-modules` → 0（9）；`client-build` → 0（16）；`shelf-tree` → 0（68）；`stores` → 0（109）。
  - `node scripts\arch-snapshot.mjs`（首版改前）→ 1，diff 为 zh/en 各 added 上述键；`--write` → 0（`routes=114 source=modules prefix=2 zh=1501 en=1499 localStorage=50 endpoints=97`）；之后复核不再新增键时直接跑不带 `--write` → 0（零 diff）；本次新增 `chatPrefixFailed` 再 `--write` → 0，复跑 → 0（零 diff）。
  - `node scripts\check-routes.mjs` → 0（21 files / 36 context names）；`node scripts\check-hook-bindings.mjs` → 0（11 hooks / 102 names / 3 panes / 169 props，未变）。
  - `node scripts\build-client.mjs --out client.js` → 0（1,883,086 → **1,891,340 B**（1847.0 KB），+8,254 B；首版 +7,673、复核修正 +452、文案键 +129）；连跑两次 sha256 一致 `2773D3DB0E066257FF9D62E13C303C2C42C663412EEAE9D6401D6B5A7A0752F8`。
  - 全套 `test/*.test.mjs` **76** 个文件（新增本片 1 个）：仅 `test\prefix-confirm.test.mjs` 既有 1 红（`the client forwards the token total to the modal`，12 checks / 1 fail，与改动前逐字一致），其余 75 个全 0。
- 风险 / 未覆盖：
  - **未真机验证**（`client.js` 需重启 DSH；本片不承诺 HMR）。空会话首屏、点击建立、扫描件 OCR 行、失败重试、四槽各自建会话都留 boss 手测。
  - **loading 不显示动作按钮**：`status === null` → phase `loading` → composer 是禁用的普通「发送」按钮（`face === null`），不会让人以为已在建；消息区也不渲染占位。状态读取失败（`failure.kind === 'status'`）的「重试」只重读 GET，不建前缀、不计费；只有建前缀/建会话失败（prefix/session）的「重试」才会走 `create`。**边界**：如果有别的入口把 `failure.kind` 写成其它值，重试会按 `prefix` 处理（兜底），目前只有 hook 自己写这三种 kind。
  - **成功后到 pending Record 进 `props.sessionRecords` 之间**：`create()` 会 `await reload()` 保持 building，但 reload 一返回、若 `rows` 还没更新，动作可能短暂落到 `session`（「新建<模式>会话」）。正常不会重复 POST（`busy` 单飞只在 create 内），极端情况下用户在这个窗口再点会再发一次建分支请求；Host `ensureBranchSession` 对已有分支是复用，不会重复收前缀 token，但可能产生一条多余会话。观察到再收紧。
  - **stale 章**：PDF 重导入后即使该槽已有旧会话，也按 `prefix` 锁住发送，必须先重建；这是 spec「失败锁死 + 不自动回退」的直接结果，不是漏判。
  - **OCR 失败不锁发送**：OCR 行显示失败原因，前缀建好后照常解锁（与「OCR 失败/超时只提示」一致）；OCR 行只在前缀 building 且 `scan === true` 时挂载，建好即卸载，不会在会话里继续转。
  - 状态读取失败与创建失败的 `message` 直接来自 `request()` / 页面抛出的文案（中文）；失败占位统一用新键 `chatPrefixFailed`（「建立前缀失败：{message}」），不再借用「打开会话失败」——语义是建立/新会话，不是打开。
  - hook 本身在纯 Node 测试里没有 React renderer 可跑，只覆盖纯函数 + 源码表面；交互路径靠 SSR render（初始 loading 分支）与真机手测。
- 回退：单 commit 整体 revert（含 `client.js` 重建与 `test/arch/snapshot.json` 回退）；纯客户端 UI + locale，无数据/存储迁移、无新存储键、无 Host 改动，旧行为随 revert 直接恢复。
- 用户可见：聊天空会话里现在可以直接「新建前缀与 OCR」——建立一次后四个模式共用；已有前缀只是没建过该模式时，显示「新建<模式>会话」；建立中显示进度，失败显示原因并可重试，建好前发不出去（但可以正常打字）。
- **CHANGELOG 草稿**：聊天面板里可以直接新建本章共享前缀与 OCR（扫描件才跑 OCR）；建好后提取 / 答疑 / 习题 / 导读共用同一份前缀，四个模式各自新建会话；建立期间显示进度、失败可重试，建好前不能发送。

## T-20261210-19 · P3-2d 聊天新会话立即写工作台标题

- 入口（文件 + 函数）：
  - `src/client/features/sessions/create.js`：`createSession(chapter, mode, options)` 的 inline 分支——在 `ensureSharedBranch` 成功、`sessionId = branchInfo.id` 之后（内层 `catch/finally` 之后），写 `links` 之前新增一段：`if (inline && sessionId !== '') { try { await renameSession(sessionId, title) } catch { /* pending/first turn names it */ } }`。`renameSession` 是本文件已有 import（原先只用于 registerPending 失败回退），未新增依赖。
  - 新增 `test/chat-create-inline.test.mjs`（**9 checks**，纯 Node 源码断言）。
  - `client.js` 重建。
- 原因（boss 手测 P3-2c 反馈）：在「答疑」槽新建的会话（`session-cb612e23-3720-400c-b573-5ef058312b79`，16:37 创建）前缀 + branch 都成功，`pending.json` 里的预期标题是 `[基础物理下 c24] 答疑`，但 **Host 会话本身还没有标题**——`ensureBranchSession` 创建的 branch 不带 title，`createSession` 只在首轮 `turn/start` 才 rename；聊天列表经 link 行显示 Host 默认标题「数学文件拆分稿」，点进去「还没有对话」，看起来像错乱。旧入口也走同一路径，但旧入口有等待弹窗/跳转，用户不会盯着列表；聊天里必须马上显示工作台标题（spec §12.3 的「新会话立刻出现」）。
- 行为：聊天四槽（`inline:true`）在前缀/分支成功后、写入 link 行之前立即 `renameSession(sessionId, title)`，会话列表随即显示与 pending 记录一致的工作台标题；rename 失败被忽略（`catch` 空），pending 记录仍在首轮兜底命名。非 inline 路径一行未改：不提前命名、350 ms 等待弹窗、入口确认、`jump` 跳转与 `sessionCreated` 全局提示都保持原样；title 算法、pending 记录、link 写入顺序均未动。旧「开始对话」等入口的可见行为不变（它们本来就会在同一流程后进会话）。
- 契约影响：无——无 locale 键、无 localStorage/存储键、无路由/端点/跨包事件变化（`arch-snapshot` 零 diff：`routes=114 source=modules prefix=2 zh=1501 en=1499 localStorage=50 endpoints=97`）；`chat/pane.js` 仍不直接 rename（分工不变，测试钉住）。额外副作用只有一次客户端 `session/rename` 写（Host 侧记一条 `session/title` 事件），对聊天里新建的每个会话各一次。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node --check client.js` / `node --check index.js` → 0；`Get-ChildItem src\host\*.js, src\host\routes\*.js | ForEach-Object { node --check $_.FullName }` → 0（83 个文件）。
  - `node test\chat-create-inline.test.mjs` → 0（**9/9**：三选项仍默认关闭；`inline && sessionId !== ''` 守卫存在且块内有 `renameSession(sessionId, title)`；rename 在 `ensureSharedBranch` 之后、`request('POST','links')` 之前；旧路径保留 `showNotice(format('sessionCreated'`；`create.js` 仍是 settle / 回退 / inline 三处 rename；`chat/pane.js` 不含 `renameSession`；title 模板未变）。
  - `node test\chat-pane.test.mjs` → 0（198）；`chat-prefix` → 0（37）；`chapter-prefix` → 0（36/36）；`session-record` → 0（50）；`client-modules` → 0（9）；`client-build` → 0（16）；`shelf-tree` → 0（68）；`stores` → 0（109）。
  - `node scripts\arch-snapshot.mjs` → 0（零 diff，未 `--write`）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - 全套 `test/*.test.mjs` **77** 个文件（新增本片 1 个）：**76 个 0 + 1 个既有红** `test\prefix-confirm.test.mjs`（12 checks / 1 fail `the client forwards the token total to the modal`，与改动前逐字一致；本片未碰该文件）。
  - `node scripts\build-client.mjs --out client.js` → 0（1,891,340 → **1,891,515 B**（1847.2 KB），+175 B）；连跑两次 sha256 一致 `76F9EEBDCA99BBC102A87D348B56E89C9DBEAFC10713F2369837406C161EBE69`。
- 风险 / 未覆盖：
  - **未真机验证**（`client.js` 需重启 DSH；本片不承诺 HMR）。boss 手测路径：重启后在「答疑」槽新建会话，列表应立即显示 `[基础物理下 c24] 答疑` 而不是「数学文件拆分稿」。
  - rename 发生在首轮之前：若 Host 此刻尚未把新 branch 落进会话索引/持久化（极短窗口），rename 可能失败——已按设计忽略，pending 记录仍在首轮兜底命名（排查时看 Host 有无 `session/title` 写失败即可）；不改变任何既有入口。
  - 多一次写请求：每个聊天新建会话多一次 `session/rename`（一次 `session/title` 事件）；旧入口没有这次额外写。
  - **P3-4 唯一写入口接管后替换**：等 P3-4 把「会话命名」收敛到唯一写入口时，这段 inline 特判应随之删掉/并入那条入口，不要让两处命名逻辑长期并存。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯客户端 + 测试 + 文档，无数据/存储迁移、无新键。
- 用户可见：在聊天面板里新建会话后，会话列表立刻显示正确的工作台标题（书名 + 章 + 模式），不再是 Host 的默认标题「数学文件拆分稿」。
- **CHANGELOG 草稿**：聊天里新建的会话立即显示正确标题，不再先显示「数学文件拆分稿」或「还没有对话」。

## T-20261210-20 · P3-2e 建前缀期间切页不再误判

- 现象（boss 手测 P3-2c）：聊天里点「新建前缀与 OCR」后，Host 正在建 base（`POST /pdfdesk/base-session` 阻塞建前缀）；此时切到书库/设置再回来，聊天占位变回「本章还没有共享前缀…」+「新建前缀与 OCR」，好像从没开始建；建完后也不会自己变 ready，要再切一次页。
- 根因：
  - `sessions.json` 只在 base/branch 成功结束时才写；「正在建」的事实只存在于那个被阻塞的 POST 里。切页后 ChatPane 重挂、`useChatPrefix` 重新 GET `chapter-prefix`，此时 manifest 还不存在 → `prefix:'missing'` → UI 按「没有前缀」渲染，与 Host 仍在建的事实不符。
  - `useChatPrefix` 只在 mount / 创建成功时读一次状态；Host 建完后没有任何东西触发再读，所以不会自动变 ready。
- 入口（文件 + 函数）：
  - `src/host/chapter-sessions.js`：新增进程内构建跟踪 `Map`（key `${book}|${code}`，值计数）与三个导出，JSDoc 写明「仅当前 Host 进程、不落盘、崩溃即丢」：`beginPrefixBuild(book, code)`（计数 +1）、`endPrefixBuild(book, code)`（-1，到 0 删除；未开始的 key / 空 key 是 no-op）、`isPrefixBuilding(book, code)`（计数 >0）。book/code 非字符串或空时安全返回。
  - `src/host/routes/chapter.js`：
    - `POST /pdfdesk/base-session`：在 `chapterPdf` 的 404 检查与 `await stat(source)` 之后、`prepareChapterText(...)` 之前 `beginPrefixBuild(book, code)`（`prefixBuilding` 标记置真）——这样首次文本提取 / 扫描判定（点完立刻切页的复现场景）也已被计为 building；外层 `try/catch` 尾部加 `finally`，任何 return/throw 后 `endPrefixBuild(book, code)`（含 `prepareChapterText` 的 422 no-text、pending/session/archive 的 503）。405/400/404 早退在 begin 之前，不计数；原有 catch 的错误响应与 `base-session-errors.log` 日志逐行未改。
    - `GET /pdfdesk/chapter-prefix`：200 响应新增 additive `building: isPrefixBuilding(book, code)`，其余字段与 OCR 优先级不变；不读不写 `sessions.json`，不新增文件。
  - `src/client/features/chat/prefix.js`：
    - `useChatPrefix` 的本地状态改名 `localBuilding`；对外 `building = localBuilding || (status !== null && typeof status === 'object' && status.building === true)`——切页重挂后由 Host 的 additive 旗标接上。
    - `reload` 增加可选 `quiet`：`quiet === true` 时不置 `loading`（轮询期间操作按钮不闪 loading）；初始 mount / 显式重试仍非 quiet。
    - 新增 effect：`remoteBuilding === true` 时 `window.setInterval(() => { void reload(true) }, 1500)`；`status.building` 变 false 自动 cleanup 清定时器；无 `window`（纯 Node 测试）直接跳过。单飞 `busy`、generation/alive 守卫、失败 kind 语义均未改。
  - 测试：`test/chapter-prefix.test.mjs` 36 → **48 checks**（正常响应 `building:false`；begin 后 GET `building:true` 且 prefix/base 不变；不写 `sessions.json`；end 后 false；重复 begin/end 计数；未知 key；空/非字符串安全；垃圾 key 不 begin；响应字段清单加 `building`；测试结束清理 tracker；2 条源码断言钉住 base-session 块内 `beginPrefixBuild` 在 `await stat(source)` 之后、`prepareChapterText` 之前且只调一次）；`test/chat-prefix.test.mjs` 37 → **43 checks**（源码断言：合并 local+remote、`quiet` 跳过 loading、1.5s interval 调 `reload(true)`、只在 building 时挂、cleanup、无 window 跳过、初始 mount 非 quiet）。`test/chat-pane.test.mjs` 既有「`disabled: prefix.building === true`」静态断言未放宽、未改。
- 行为（用户可见）：
  - 建立前缀期间切到书库/设置再回来：占位仍是「正在建立前缀…」，按钮保持禁用，不再退回「新建前缀与 OCR」，也不会误点一次重新开始。
  - Host 建完后 1.5s 内自动变 ready（当前模式已有会话则直接可发；没有则该槽显示「新建<模式>会话」），无需再切页。
  - 建立失败：Host 的 `finally` 结束计数，轮询看到 `building:false` 自动停；UI 回到「本章还没有共享前缀…」可再点「新建前缀与 OCR」（与之前一致；失败原因仍只显示在发起构建的那个 pane 里，重挂后不保留）。
  - 扫描件在 building 期间仍显示 OCR 行；文本层章节不显示。
- 契约影响：无 locale 键、无 localStorage/存储键、无新路由/端点/跨包事件；`arch-snapshot` 零 diff（`routes=114 source=modules prefix=2 zh=1501 en=1499 localStorage=50 endpoints=97`）。对状态接口是 **additive** 字段 `building:boolean`，旧客户端不读即无影响；`sessions.json` 结构与写入时机未变，begin/end 只动进程内 `Map`。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node --check client.js` / `node --check index.js` → 0；`Get-ChildItem src\host\*.js, src\host\routes\*.js | ForEach-Object { node --check $_.FullName }` → 0（83 个文件）。
  - `node test\chapter-prefix.test.mjs` → 0（**48/48**）；`node test\chat-prefix.test.mjs` → 0（**43**）；`node test\chat-pane.test.mjs` → 0（198）；`node test\chat-create-inline.test.mjs` → 0（9）；`node test\session-record.test.mjs` → 0（50）；`node test\client-modules.test.mjs` → 0（9）；`node test\client-build.test.mjs` → 0（16）；`node test\shelf-tree.test.mjs` → 0（68）；`node test\stores.test.mjs` → 0（109）。
  - `node scripts\arch-snapshot.mjs` → 0（零 diff，未 `--write`）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - 全套 `test/*.test.mjs` **77** 个文件：**76 个 0 + 1 个既有红** `test\prefix-confirm.test.mjs`（12 checks / 1 fail `the client forwards the token total to the modal`，与改动前逐字一致；本片未碰该文件）。
  - `node scripts\build-client.mjs --out client.js` → 0（1,891,515 → **1,892,127 B**（1847.8 KB），+612 B）；连跑两次 sha256 一致 `71E3C881CA37E9E02385D853D092F976AF6F61A7E0BBB44E55E2F6EE910B038C`。
- 风险 / 未覆盖：
  - **进程内计数**：只反映当前 Host 进程。Host 重启/崩溃后计数自然消失，`building` 回到 false——这是有意的（不落盘，避免重启后永远「正在建立」），代价是看不到「上一个进程没建完」的历史。
  - **begin 的窗口只剩 stat 一瞬**：`beginPrefixBuild` 现在位于 `chapterPdf` 404 检查与 `await stat(source)` 之后、`prepareChapterText(...)` 之前，所以首次文本提取 / 扫描判定（点完立刻切页的复现场景）几秒内已经报 building；点完立刻切页只剩「stat 前后」一瞬的窗口，几乎不可复现。更早的 405/400/404 早退仍不 begin（坏请求不显示正在建）。若 stat 本身失败则未 begin，按 500 报错，符合「PDF 确认存在才计数」。
  - 理论上在 stat 一瞬的窗口内再点一次：Host 会再进入一次 POST（客户端的单飞只在同一个 hook 内，重挂后是新的 hook）。并发时 `ensureBaseSession` 只能按已落盘的 manifest 复用，两个并发请求可能各建一个 base、重复花前缀 token；串行时第二次会复用。本片未加 Host 侧并发互斥（超出范围），窗口已缩到 stat 一瞬，列为已知边界。
  - 轮询每 1.5s 一次 GET `chapter-prefix`（只读；首次仍可能补写派生 `text.md` 缓存），期间多出少量请求；Host 建完即停。状态 GET 失败会记 `failure.kind='status'` 并继续轮询，恢复后自动清掉。
  - **建分支也计入**：已 ready 的章节点「新建<模式>会话」时 `ensureBranchSession` 也在计数内；若此时切页再回来，会短暂显示「正在建立前缀…」而不是「新建<模式>会话」，分支建完即恢复 ready。文案没有为此新增特例（沿用同一 building 态）。
  - **未真机验证**（`client.js` 需重启 DSH；本片不承诺 HMR）。手测路径：点「新建前缀与 OCR」→ 立刻切书库 → 等 2–3s → 切回聊天，应显示「正在建立前缀…」且按钮禁用；建完后不切页也应自动变 ready。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯 Host 内存跟踪 + additive 响应字段 + 客户端轮询，无数据/存储迁移、无新键、无 locale、无路由。
- **CHANGELOG 草稿**：建立共享前缀时切到其它页面再回来，仍会显示正在建立并继续等待；前缀建好后不用再切页，聊天会自动变为可用。

## T-20261210-21 · P3-2f 聊天前缀按钮只建共享前缀、四槽全空

- 入口（文件 + 函数）：
  - `src/client/features/sessions/index.js`：新增并导出 `ensureSharedPrefix(bookId, code)`——`request('POST', 'base-session', { book: bookId, code, mode: '' }, 300000)`（超时与 `ensureSharedBranch` 一致）；只读 `payload.base`，`base.id` 是非空字符串才返回 `{ id, created: base.created === true, usage }`（usage 形状与 `ensureSharedBranch` 的 base 处理相同，缺失为 null），否则 `throw new Error('no base session')`；**不** `markSharedBranch`（base 是隐藏会话，不是槽会话）。
  - `src/client/features/sessions/create.js`：`createSession(chapter, mode, options)` 新增默认关闭的 `prefixOnly`（`options.prefixOnly === true`）。OCR 探测/启动块逐行未改、仍最先跑；在它之后、`ensureSharedBranch`/brief 构建之前新增 `if (prefixOnly) { const shared = await ensureSharedPrefix(book.id, chapter.code); return shared.id }`——跳过 brief、标题 rename、`ensureSharedBranch`、`links`、`registerPending`、`beginPrefill`、等待弹窗、`sessionCreated` 提示与 `jump`；既有 `finally` 仍复位 `creatingRef` / `creatingKey` / `creatingMode` / `prefixWait`。失败直接抛给调用方（不回退普通会话）。旧入口（无 `prefixOnly`）逐行不变。
  - `src/client/app/use-workbench.js`：新增 `createChatPrefix(bookId, code, mode)`（`useCallback`，依赖 `[book, catalog, createSession]`），校验 book/catalog/chapter 的方式与 `createChatSession` 一致，失败抛 `sessionCreateFailed`；调 `createSession(chapter, mode, { jump:false, inline:true, ensureOcr:true, requirePrefix:true, prefixOnly:true })`；返回非空 base id，空则抛；不 rename、不选中、不打开任何会话。并入 `paneProps`（`createChatPrefix`），由 `useWorkbench` 的返回对象交给 panes。
  - `src/client/features/chat/prefix.js`：`useChatPrefix` 新增 `onCreatePrefix` prop；`create(kind, mode)` 按 kind 选回调（`session → onCreate`，其余 → `onCreatePrefix`），缺回调仍返回 `''`；只有 `kind === 'session'` 才 `onCreated(id, mode)`，`prefix` 成功后只 `await reload()` 并返回 base id（不把 base 选成槽会话）；失败 kind（`prefix` / `session`）、单飞 `busy`、alive/generation、`localBuilding || remoteBuilding`、1.5 s 轮询均未改。
  - `src/client/features/chat/pane.js`：`useChatPrefix` 传 `onCreatePrefix: props.onCreateChatPrefix`；新增 `retryKind` / `prefixKind`（prefix、retry(prefix) → prefix；session、retry(session) → session；retry(status) → status）与 `prefixCallbackReady`（status 不需要回调；session 要 `onCreateChatSession`；prefix 要 `onCreateChatPrefix`）；按钮 `disabled = prefix.building === true || !prefixCallbackReady`，点击时 `status → prefix.reload()`、否则 `prefix.create(prefixKind, activeSlot)`；占位文案、发送锁、四槽、目标芯片逐行未改。
  - `src/client/app/panes/reader.js`：`SplitWorkspace` 新增 `onCreateChatPrefix: paneProps.createChatPrefix`（与 `onCreateChatSession` 并列）；`src/client/features/workspace/split.js`：`SplitWorkspace` / `SplitPane` 解构并透传到 `ChatPane`，两处 JSDoc 同步。
  - 测试（无新增文件）：`test/chat-prefix.test.mjs` 43 → **54**（`ensureSharedPrefix` 发 `mode: ''`、返回 base/usage、无 base 抛错、不 mark 分支；create 按 kind 选回调、prefix 不调 onCreated 只 reload）；`test/chat-pane.test.mjs` 198 → **205**（disabled 按本次点击会用的回调判定、prefix 回调缺失时禁用、reader/split 透传 `onCreateChatPrefix`、`prefixOnly` 在 `ensureSharedBranch` 之前返回且不 rename/links/pending/prefill/notice/jump）；`test/chat-create-inline.test.mjs` 保持 **9**（「默认关闭」断言扩到四个开关）。`client.js` 重建。
- 原因（boss 2026-12-10 17:2x 拍板）：P3-2c 的「新建前缀与 OCR」在 base 建好后顺手把**发起槽**的分支也建了，其余三槽空；同一章四个模式本应一视同仁。改为前缀按钮只建章级共享 base，四个槽全部留空；之后哪个槽点「新建<模式>会话」，才建该槽自己的分支（前缀仍共享：不再读章、不重复收前缀费，Host 只补 `branches[mode]`）。
- 行为（用户可见）：
  - 空章聊天点「新建前缀与 OCR」：只建共享前缀（扫描件仍先跑 OCR），**不会**在当前槽多出一个会话；四槽都保持空。成功后当前槽占位变为「本章前缀已建立，这个模式还没有会话。」，按钮「新建<模式>会话」；切到其它槽同理。
  - 在某个槽点「新建<模式>会话」：从共享 base 建该槽分支，会话照常出现并被选中（P3-2d 的立即命名、P3-2c 的发送解锁路径不变）。
  - 前缀/分支失败仍锁死 +「重试」、不自动回退；建好后不再重复读章或计前缀费。旧入口（阅读器「开始对话」/「另起」等）行为不变。
- 契约影响：无新路由、无 locale 键、无新存储键、无跨包事件、无 Host 改动（`mode: '' → branch: null` 是既有路径）；`arch-snapshot` 零 diff（`routes=114 source=modules prefix=2 zh=1501 en=1499 localStorage=50 endpoints=97`）。base 会话不写 `pdfdesk:shared-branch:<id>`，也不进 `links` / `pending` / 章会话列表（隐藏且归档）；`createSession` 的四个开关仍全部默认关闭。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0（1,892,127 → **1,895,116 B**（1850.7 KB），+2,989 B）；连跑两次 sha256 一致 `91D5BC4E698EB46FC7657C277E8F2551B40A09A0B250C0A6E11B4084A06AA021`。
  - `node --check client.js` / `node --check index.js` → 0；`Get-ChildItem src\host\*.js, src\host\routes\*.js | ForEach-Object { node --check $_.FullName }` → 0（83 个文件）。
  - `node scripts\arch-snapshot.mjs` → 0（零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\client-modules.test.mjs` → 0（9）；`client-build` → 0（16）；`hook-bindings` → 0（33）；`shelf-tree` → 0（68）。
  - `node test\chat-prefix.test.mjs` → 0（**54**）；`chat-pane` → 0（**205**）；`chat-create-inline` → 0（9）；`chapter-prefix` → 0（48/48）；`workspace-split` → 0（150）。
  - 全套 `test/*.test.mjs` **77** 个文件：**76 个 0 + 1 个既有红** `test\prefix-confirm.test.mjs`（12 checks / 1 fail `the client forwards the token total to the modal`，与改动前逐字一致；本片未碰该文件）。
- 风险 / 未覆盖：
  - **未真机验证**（`client.js` 需重启 DSH；本片不承诺 HMR）。手测路径：重启 → 空章聊天点「新建前缀与 OCR」→ 四槽都不应出现会话；任一槽应看到「新建<模式>会话」；点它只建该槽一个分支；再切另一个槽再点，各自一条。
  - **可见行为相对 P3-2c 改变**：原来点完前缀会顺手出现发起槽会话并选中；现在四槽都提示「新建<模式>会话」。这是本片意图。
  - 前缀 base 的 usage 已随 `ensureSharedPrefix` 返回，但聊天是 inline（不弹确认窗），目前无人消费；留给以后展示成本时用（`ensureSharedBranch` 的 usage 只被阅读器弹窗用）。
  - 若 `createSession` 正被其它创建占用（`creatingRef`），`createChatPrefix` 与 `createChatSession` 一样会抛 `sessionCreateFailed`（既有单飞行为，本片未改）。
  - `prefixOnly` 路径不调 `refreshSessions()`：base 不进章会话列表（无 link/pending），槽列表的变化由 `useChatPrefix` 的 `reload()` 状态读取驱动；若以后要让 base 出现在某处，需要另设机制。
  - `onCreatePrefix` 缺失时按钮按「这一次点击会走的回调」禁用；这是防静默失败的前端兜底，真机由 `reader → split → ChatPane` 全链路传入。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯客户端 + 测试 + 文档，无数据/存储迁移、无新键、无 Host 改动。
- 用户可见：聊天里的「新建前缀与 OCR」现在只建立本章共享前缀，提取 / 答疑 / 习题 / 导读四个模式都保持空；之后在哪个模式点「新建<模式>会话」，才为该模式建立会话（共享同一份前缀，不再重复读章或重复收前缀费）。
- **CHANGELOG 草稿**：聊天的「新建前缀与 OCR」只建立本章共享前缀，四个聊天模式保持空；需要哪个模式再点「新建<模式>会话」，共享前缀不再重复读章或计费。

## T-20261210-22 · 多章 PDF 同开 + 聊天切章（P3 切片）

- 入口（文件 + 函数）：
  - `src/client/features/workspace/layout.js`：新增并导出 `tabChapterOf(tab)`（仅 `reader` 且 `bookId`+`code` 非空才返回 owner）、`openChapterOptions(chapter, base)`（按 pane0→pane1 / tab 顺序列出已打开的章节 PDF，按 `bookId|code` 去重，不注入未打开章）。`validTab` 对 owned reader 保留 `bookId/code`（`title` 仅非空才存），无 owner 的 reader 仍返回 `{kind:'reader'}`；`layoutTabId` 对 foreign reader 返回 `reader|<bookId>|<code>`（base 仍是 `reader|`）；`layoutTabTarget` 对 foreign reader 一律返回 **null**（100% 标签条不显示、退出分栏不打开错章的唯一闸门）。`WORKSPACE_VERSION` 保持 1，不迁移旧布局。
  - `src/client/features/workspace/tabs.js`：`tabLabel` 的 reader 分支先看 tab 自己的 `title`，foreign 无 title 用 `code`；100% 标签条仍由 `layoutTabTarget` 过滤。
  - `src/client/app/panes/reader.js`：`SplitWorkspace` 新增 `chapters`（`book.chapters`，带 `Array.isArray` 守卫）。
  - `src/client/features/workspace/split.js`：`paneStartPage` 对 foreign reader 用 owner 的 book/code 读该章自己的存储页（右栏仍从 1 开始）；`SplitPane` 把 owner 的 bookId/code 传给 `SidePdfView`，foreign reader 不传 `onBilingual`；`bilingualActions` 用 `layoutTabId` 只匹配本章 `reader|`/`translated|`，`bilingualPaneActions` 对 foreign reader 返回 `[]`；`exit()` 的 `saveReaderPage` 加 book/code 守卫；新增导出 `chatChapterOf(chapter, index, base)`；`PaneAddMenu` 新增默认折叠的「其他章节」组；`SplitWorkspace` 新增 `otherChapters`、`openChapter`、`openChapters`、`productsFor`、`chatRequest`/`onChatRequest`，两处 `SplitPane` 下传；`startChat` 先按焦点 pane 的活动 PDF 算聊天章，再推 chat tab。
  - `src/client/features/chat/pane.js`：新增导出 `chatChapterOptions(openChapters, current, base)`（去重、title 回退、当前章始终保留）与 `chatChapterFallback(openChapters, base)`（优先 base、其次第一项）；`ChatPaneBody` 增加 `chatChapter` state（初始化优先消费 `chatRequest`，否则工作台章）、头部「章节」下拉、`chatRequest` 按 nonce 消费一次并回调清空、当前章从 openChapters 消失时自动回退、`loadArtifacts` 按章加载；`useChapterLayout`/`chapterSessionOptions`/`chatTargetsOf`/`useChatPrefix`/`OcrProgressLine` 全部改用 `chatChapter`；四槽的 `picked`/`drafts` 改为 `{[bookId|code]: {mode: value}}`，`scrollKey` 带章，`sendDraft`/`onCreated` 捕获发起章写回；`targetKey` 在切章时重置。
  - `src/client/features/chat/prefix.js`：`reload(quiet)` 的非 quiet 分支先 `setStatus(null)` / `setFailure(null)`（切章时旧章状态不能当作新章状态；quiet 轮询不清）。
  - `src/client/shared/locale.js`：+2 键 ×2（`workspacePaneAddChapters`、`chatChapter`）；`test/arch/snapshot.json` 更新为 `zh=1503 en=1501`。
- 行为（用户可读）：
  - 分栏 pane 的 `＋` 菜单新增「其他章节」（默认折叠），列出本书其它有 PDF 的章；点一章把该章的**章节 PDF**开进当前 pane（标签用章节标题，再次打开只聚焦，不复制）。
  - 100% 阅读器仍是单章：foreign 章节 tab 不出现在 100% 标签条；从分栏回整页时不会把 foreign 当成本章打开；foreign 的「双语对照」不提供。
  - 聊天头部新增「章节」下拉，只列**左右两个 pane 里已打开的章节 PDF**（当前聊天章始终保留）；切换只换聊天的 `bookId/code`，分栏与 PDF tab 不动；该章的会话列表、前缀与 OCR、目标 PDF、产物列表都按新章重读。
  - 四槽（提取/答疑/习题/导读）的会话选择、草稿、滚动按章分别记忆；切回原章仍在自己原来那一槽、草稿还在。
  - 点「开始聊天」时聊天默认归属**焦点 pane 当前 PDF 的章**（foreign 章节 PDF 就聊那一章）；在「＋」里另开一章 PDF **不会**自动切聊天。聊天所在章的章节 PDF tab 被关掉时，聊天回退到仍有章节 PDF 打开的章（优先当前工作台章，否则第一个）。
  - 聊天章不持久化：关掉 chat tab 再开、移到另一 pane、刷新页面后回到当前工作台章（boss 17:3x 拍板）。
- 原因（boss 2026-12-10 17:3x 拍板）：切章本质上是允许同时打开多章 PDF；聊天只认当前标签页里已打开的章节 PDF，相当于把原本多个章节聊天 tab 收进一个 tab。跨章同时读多章（模型同时读多章）不做；右栏退役与 pane 菜单回归仍等会话功能全部完成。
- 契约影响：`pdfdesk:workspace` 的 `reader` tab 新增可选 `bookId/code/title` 字段；版本仍 1，旧记录读入零迁移，旧布局不受影响。无新路由、无新 locale 键之外的结构变化、无新存储键、无跨包事件、无 Host 改动。**降级风险**：旧客户端读含 foreign tab 的新 JSON 时会把 foreign 当本章 reader（打开错章）；不升版本是为避免清空旧布局，已记录。
- 验证（仓库根目录；除注明外全部 exit 0）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,911,900 B（1867.1 KB）**；连跑两次 sha256 一致 `E33E23651C3F12D5531EBD1B5F886D73B349EB1E2B32F78393739721A4E23A96`。
  - `node --check client.js` / `node --check index.js` / host 83 文件 `--check` → 0。
  - `node scripts\arch-snapshot.mjs` → 0（routes=114 source=modules prefix=2 **zh=1503 en=1501** localStorage=50 endpoints=97）；`check-routes` → 0（21 files / 36 names）。
  - `client-modules` 0（9）、`client-build` 0（16）、`hook-bindings` 0（33）、`shelf-tree` 0（68）。
  - `workspace-layout` 0（96）、`workspace-chapters` 0（**50**，新）、`workspace-split` 0（150）、`workspace-pane-chapters` 0（**57**，新）、`chat-pane` 0（205）、`chat-prefix` 0（**55**）、`chat-chapter` 0（**83**，新）、`chapter-prefix` 0（48/48）、`panes-render` 0。
  - 全套 `test/*.test.mjs` **80** 个文件：**79 个 0 + 1 个既有红** `test\prefix-confirm.test.mjs`（12 checks / 1 fail `the client forwards the token total to the modal`，改动前基线同样红；本片未碰该文件）。
- 风险 / 未覆盖：
  - 切章与 `useChatPrefix` 的旧状态清理发生在 effect 里：切章后可能有一帧旧章 header/status 与新章同帧；`sendDraft` 仍有 `prefixLocked` 兜底，但理论上极快的点击可把新章 target 发到旧 session，需真机留意这一瞬。
  - 建前缀/建会话途中切章：`useChatPrefix` 的 in-flight 闭包持旧章 reload，完成回调可能把旧章 status 写回；generation 会丢弃旧 `then`，但 `localBuilding` 是共享的，极端情况下按钮短暂停留「正在建立」。
  - `startChat` 从非 reader tab（产物/白纸/聊天/译文）进入且当前工作台章的章节 PDF 未打开、只开了 foreign 章 PDF 时，按「只列已打开章」的规则聊天可能回退到 foreign 章（严格按拍板实现，属边界）。
  - foreign tab 只支持章节 PDF（不支持其他章译文/产物开进当前 pane）；`＋` 菜单的「本章产物」仍列当前工作台章产物，聊天目标按聊天章读产物。
  - foreign 章页码只在 pane 内存里（左栏从该章存储页开始、右栏 1），不持久化；切回本章/重开走既有 pane 规则。
  - 无真实浏览器/DOM 测试（仓库无 jsdom）；effects 级时序只做了纯函数、SSR 首屏与静态接缝；未重启 DSH、未真机。
- 回退：单 commit 整体 revert（含 `client.js` 重建与 `test/arch/snapshot.json`）；纯客户端 + 测试 + 文档，无数据/存储迁移、无 Host 改动。
- **CHANGELOG 草稿**：分栏里可以同时打开不同章节的 PDF；聊天新增章节下拉，只列当前已打开的章节 PDF，切换章节不影响布局，四个聊天模式的会话/草稿/滚动按章分别保留。

## T-20261210-23 · 阅读器顶栏弱化按钮、页码同框、工具/视图矢量图标（UI 片）

- 入口（文件 + 函数）：
  - `src/client/features/reader/reader.js`：`ReaderView` 顶栏——书架按钮内容由 `⌂ 书架` 改为只用房子图标 `⌂`（className 加 `md-icon-btn md-reader-shelf`，title/aria-label/onClick 保留）；返回章节保留 `‹ 返回章节` 文本与行为，加 `md-reader-back`；页码把 `KitInput.md-reader-page` 与 `span.md-reader-of` 包进新的 `span.md-reader-pagebox`（input 的 min/max/value/onChange/onKeyDown/onBlur/aria-label 原样保留）；工具按钮内容改为 `annotIcon(sliders)` + `md-icon-btn md-tools-toggle`。
  - `src/client/features/workspace/tabs.js`：`ViewMenu` 按钮文字 `视图` 改为 `annotIcon('M3 5h18v14H3zM12 5v14')`，className 加 `md-icon-btn md-view-toggle`；菜单面板/`onPick` 不变。分栏全局栏共用同一个 ViewMenu，因此两处一起变成图标。
  - `src/client/app/theme.js`：只加/改顶栏相关 CSS——`.md-reader-bar` 内图标按钮 32×32、`md-reader-shelf` 15px、`md-reader-back` 默认透明边框/背景、hover/focus 才显示 `--pdf-border` + `--pdf-bg-sub`；`.md-reader-pagebox` 32px 高、1px `--pdf-hairline`、6px 圆角、`--pdf-bg`，input 44×30 透明无边框，`/N` 在框内右侧，`:focus-within` 用 `--pdf-accent`；隐藏 number 输入框的上下箭头；删除旧 `.md-reader-pager .md-reader-page`/`.md-reader-of`/`.md-reader-page` 三条规则。
- 原因（boss 2026-12-10 19:0x 截图反馈）：顶栏“按钮框”太多、大小不一，书架文字和工具/视图文字让栏显得吵；要求弱化按钮存在感、保持干净，书架只留房子，返回章节 hover 才出框，页码和总数放进同一个与按钮同高的框，工具/视图改成和反色月亮一致的矢量图标。
- 契约影响：纯 UI；无新路由、无 locale 键、无存储键、无跨包事件、无 Host 改动。`arch-snapshot` 零 diff（`routes=114 zh=1503 en=1501 localStorage=50 endpoints=97`）。
- 验证（仓库根目录，全部 exit 0；全套 80 个 `test/*.test.mjs` 仅既有 `prefix-confirm` 一条红）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,914,111 B（1869.2 KB）**；两次重建 sha 一致。
  - `node --check client.js` / `node --check index.js` / host 83 文件 → 0。
  - `node scripts\arch-snapshot.mjs` → 0（零 diff）；`check-routes` → 0（21 files / 36 names）。
  - `client-modules` 0(9)、`client-build` 0(16)、`hook-bindings` 0(33)、`shelf-tree` 0(68)、`workspace-split` 0(150)、`workspace-layout` 0(96)、`chat-pane` 0(205)、`panes-render` 0。
- 风险 / 未覆盖：
  - 未真机/截图（未重启 DSH）：重启后重点看页码框内 `/N` 是否同框同高、返回章节 hover/focus 才出框、工具/视图图标在 100% 与分栏全局栏一致。
  - 页码框兼容 DSH host `KitInput`（`span.Input_wrap > input`）与无 host fallback 两条渲染路径；若真机上 host 输入框仍有内外两圈边，优先检查 `.md-reader-pagebox .md-kit-input` 的覆盖。
  - `pagebox` 的 `overflow:hidden` 会裁掉 input 自身 outline，聚焦改为 `:focus-within` 的 1px accent 边框，提示强度比按钮 2px outline 弱（按弱化指令的取舍）。
  - `type=number` 的上下箭头已隐藏（键盘/输入不受影响），不需要可删那 3 行 CSS。
  - 书架/工具/视图去掉了 `md-btn-ghost`（改用 `md-icon-btn`），行为不变；反色月亮按钮的 `aria-pressed` 边框在新图标规则下仍靠自身更高优先级保留背景色，若真机觉得弱可单独补一条。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯 UI + CSS，无数据/存储迁移、无 Host 改动。
- **CHANGELOG 草稿**：阅读器顶栏更干净：书架只留图标、返回章节悬停才出框、页码与总数放进同一个框、工具和视图改成矢量图标。

## T-20261210-24 · 标签条改为紧凑灰度块、`＋` 收进标签条末尾（UI 片）

- 入口（文件 + 函数）：
  - `src/client/features/workspace/tabs.js`：新增并导出 `TabAddMenu`（100% 标签条末尾的 `＋`，菜单行 `开始聊天` / `白纸`；`aria-haspopup`/`aria-expanded`；点外部、Escape、滚动/resize 关闭；菜单经 `createPortal` 挂到 `.md-reader`，按按钮矩形定位，避开滚动容器的 overflow 裁剪）。
  - `src/client/features/reader/reader.js`：`ReaderView` 的 `.md-workspace-tabrow` 现在容纳 `props.tabStrip` + `TabAddMenu`；删除顶栏 `readerSectionNew` 段（独立的 `＋开始聊天` / `＋白纸` 两个按钮），`newBlankHere` 保留给菜单，`props.onStartChat` 仍由菜单调用（与旧按钮一样只在 `mathMode === true` 时出菜单）。
  - `src/client/features/workspace/split.js`：`PaneTabStrip` 删除独立「开始聊天」按钮与 `onStartChat` prop；`PaneAddMenu` 顺序改为 本章 PDF → 白纸 → 译文（仅 `translation.exists === true`）→ 聊天（`chatStart`，`chatActive` 时隐藏）→ 其他章节组 → 本章产物组；聊天行调用 `onStartChat`，仍开在另一个 pane，`startChat` 顺手收起菜单；分组行去掉 ▸/▾ 灰字，改为普通行 13px 样式 + `>`，展开时 CSS `rotate(90deg)`；删除只服务旧 `onChat` 的 `openChat`/`onOpenChat` 死代码。
  - `src/client/app/theme.js`：标签条 / 标签 / `＋` 样式整体改版（落点见下）。
- 视觉落点（boss 2026-12-10 19:1x 追加 5 条）：
  - `＋` 不再固定右端：`.md-workspace-tabrow` 自身成为横向滚动容器，`.md-workspace-tabs` 改 `flex: 0 0 auto`（不再被撑满），`＋` 紧跟最后一个标签并随标签一起滚动；分栏 `＋` 原本就在 `.md-split-tabs` 内，行为一致。100% 菜单因标签条成为滚动容器改用 portal（见风险）。
  - 高度：标签 28px、条 padding `2px 8px`、label 13px/行高 28；分栏菜单 `top: 34px`。pane 聚焦不再用 2px 顶线，改由灰度档位承担（原 `.md-split-pane[data-focus='true'] .md-split-tabs` 顶线删除）。
  - 每标签是 6px 圆角整块，`border: 0`，无整圈描边、无底边线、无左边框；关闭 × 20px 圆形、无左边框，默认 `opacity: 0`，hover / 选中 / 键盘 focus 才显示（`display:none` 未使用，键盘可达）。
  - 灰度三档只用现有 `--pdf-text` 混合：普通 4%、未聚焦 pane 的选中页 8%、聚焦 pane 的选中页 12%；100% 只有 4% / 12% 两档，无蓝边。
  - 相邻标签之间只有一条 `--pdf-text-sub` 20% 的 1px 竖线（`::before`，落在 4px 间隙中）；选中标签自身及其右邻的竖线 `content: none`，不在选中标签两侧形成框。
  - `.md-pane-menu` 普通行与可展开组统一 13px、同色同行高；`md-pane-menu-caret` 的 `>` 在 `aria-expanded='true'` 时 `rotate(90deg)`。
- 原因：boss 2026-12-10 19:0x 拍板 Edge 风格标签条 + 开始聊天收进 `＋`；19:1x 追加 5 条修正（`＋` 跟随标签滚动、降低高度、去框线、三档灰度、淡分隔线）。
- 契约影响：纯 UI；无新路由、无 locale 键、无存储键、无跨包事件、无 Host 改动。`arch-snapshot` 零 diff。聊天行为未动（聊天仍开在另一个 pane；`src/client/features/chat/pane.js` 未改）。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,918,813 B（1873.8 KB）**；`node --check client.js` → 0。
  - `node --check index.js`、host 83 文件 → 0。
  - `node scripts\arch-snapshot.mjs` → 0（routes=114 source=modules prefix=2 zh=1503 en=1501 localStorage=50 endpoints=97，零 diff）；`check-routes` → 0（21 files / 36 context names）。
  - `client-modules` 0（9）、`client-build` 0（16）、`hook-bindings` 0（33）、`shelf-tree` 0（68）、`workspace-split` 0（**169**）、`workspace-layout` 0（96）、`panes-render` 0、`chat-pane` 0（205）。
  - 全套 `test/*.test.mjs`（当前 **81** 个，含并发写者新增的 `model-choice.test.mjs`）：**80 个 exit 0 + 1 个既有红** `test\prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，改动前基线同红；本片未碰该文件）。
  - 说明：构建时工作树里同时存在别的写者的未提交会话 choice 改动（`index.js` / `src/client/features/sessions/index.js` / `src/host/routes/chapter.js` / `test/chat-prefix.test.mjs`），本片未碰这些文件；`client.js` 是整树构建，因此也包含它们，最终提交前若其他片再改 `src/client` 需重新构建。
  - `client.js` 因 `reader.js` 新增对 `workspace/tabs.js` 的 import，esbuild 模块顺序变化，diff 行数较大（约 +6.2k/−6.1k），非手改产物；`client-build` 的 sha 戳与当前源码一致。
- 风险 / 未覆盖：
  - 未真机/未截图：本会话沙箱无法启动 Edge（mojo/命名管道被拒），且按指令不重启 DSH。重启后重点手测：标签多时 `＋` 是否紧跟最后一个并随滚动；菜单是否贴按钮且不被标签条裁掉；分栏未聚焦 8% 与聚焦 12% 是否可辨；深色下三档灰度与分隔线。
  - **偏差（需 lead 知悉）**：原 prompt 要求 100% `＋` 菜单 `position:absolute; top:calc(100% + 4px); right:0; left:auto`。boss 第 1 条要求 `＋` 随标签滚动后，标签条成为滚动容器，absolute 子菜单会被 overflow 裁剪，因此改为 portal 到 `.md-reader` + 按按钮矩形内联定位（`.md-workspace-add-menu` 仍保留 class）。
  - 菜单在按钮滚动或窗口 resize 时直接关闭（不重定位），避免菜单漂移。
  - 标签条溢出时会出现 6px 细滚动条（hover 才显 thumb），行高可能因此增加 6px；无溢出时保持 32px 行。
  - 分隔线只在相邻标签之间；第一个标签前、`＋` 前无线。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯 UI + 测试 + 文档，无数据迁移、无 Host 改动。
- **CHANGELOG 草稿**：阅读器标签条更紧凑：标签变矮、三档灰度区分选中与聚焦、相邻标签之间只有一条很淡的竖线；开始聊天 / 白纸收进标签条末尾的 `＋`，并随标签一起滚动；分栏 `＋` 菜单按「本章 PDF / 白纸 / 译文 / 聊天 / 其他章节 / 本章产物」排列，没有译文时不再显示灰行。

## T-20261210-25 · C1 聊天「选择模型」真换模型（Host choice 片）

- 入口（文件 + 函数）：
  - `index.js`：`apply` 的 `sessionServices()` 把 `agentOptions: () => resolveChoice(null)` 改为 `agentOptions: choice => resolveChoice(choice)`；`resolveChoice`（262-275 行）语义未动：`pinned` 用请求里的 provider/model，`follow`/空值仍读 `agentDefaultModel.currentSelection()`。
  - `src/host/routes/chapter.js`：`POST /pdfdesk/base-session` 的 body 解析新增 additive `choice`——只接受对象（`body.choice !== null && typeof body.choice === 'object'`），其余为 `null`；不新增必填、不校验 provider/model。`const agentOptions = services.agentOptions(choice)`（服务缺席时仍 `null`），base 与 branch 两个 create 复用同一个值。
  - `src/client/features/sessions/index.js`：`ensureSharedBranch` 的 POST body 加 `choice: readAiChoice('session')`；`ensureSharedPrefix` 的 POST body 加同一字段。`readAiChoice` 的现有 import 复用，不重复 import；`markSharedBranch`、`createSessionId` 的 opt-in 分支、`readAiChoice` 的读法（含 `{mode:'follow'}` 兜底）均未改；两种 choice 形状原样发送，由 Host 解析。
- 原因：boss 拍板聊天「选择模型」要真换模型。此前 `base-session` 的模型永远取 DSH 部署默认，`pdfdesk:ai:session` 对聊天分支无效；现在新建前缀/新建分支按存储的选择创建，旧 base/分支被复用时保持原模型，部署默认不受影响。
- 契约影响：纯 additive body 字段；路由路径、状态码、错误分支、响应形状、日志格式、locale、存储键、跨包事件均未变；旧客户端不带 choice → 部署默认，旧 Host 忽略新字段。`arch-snapshot` 零 diff。
- 验证（仓库根目录，实跑）：
  - `node --check index.js` → 0；`node --check src\host\routes\chapter.js` → 0；`node --check src\client\features\sessions\index.js` → 0；`node --check test\chat-prefix.test.mjs` / `test\model-choice.test.mjs` → 0；`src\host\*.js` + `src\host\routes\*.js` 全量 `node --check` → 0。
  - `node scripts\arch-snapshot.mjs` → 0（routes=114 source=modules prefix=2 zh=1503 en=1501 localStorage=50 endpoints=97，零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\model-choice.test.mjs` → 0（27，新增：pinned/follow 两种形状经 `ensureSharedPrefix`/`ensureSharedBranch` 原样出站；临时书库 + 假 `sessionServices` 实跑 `POST /pdfdesk/base-session`，pinned/follow 到达 `agentOptions`、缺 choice 与非对象 choice 以 `null` 到达且仍 200、响应形状不变；`index.js` 组合层源码断言）。`test\chat-prefix.test.mjs` → 0（55）；`test\branch-brief.test.mjs` → 0（88）；`test\base-usage.test.mjs` → 0（5）；`test\chapter-prefix.test.mjs` → 0（48/48）；`test\session-record.test.mjs` → 0（50）；`test\client-modules.test.mjs` → 0（9）。
  - 仓库外 `.dsh-scratch\base-route-test.mjs`（端到端 base-session 路由 + 无参 `agentOptions` mock）→ 0（`BASE ROUTE OK`），证明旧的无参实现不被新参数破坏。
  - 全套 `test/*.test.mjs`（81 个）：80 个 exit 0 + 1 个既有红 `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，改动前基线同红；本片未碰该文件）。`client-build.test.mjs` 本片未主动跑（按指令不重建）；全套循环里它 exit 0，因为并发写者 19:44:58 重建过整树 `client.js`，已包含本片 `sessions/index.js` 的 `choice` 改动（`client.js` 内可见 `choice: readAiChoice("session")`）。
- 风险 / 未覆盖：
  - Host 路由级覆盖：`test/model-choice.test.mjs` 用临时书库 + 预写 `sessions.json`（PDF 身份匹配 → `ensureBaseSession` 复用、不创建 agent）+ 假 `sessionServices`，实跑 `POST /pdfdesk/base-session`：pinned / follow 原样到达 `agentOptions`；缺 choice 与非对象 choice 都以 `null` 到达且仍 200；响应仍只有 ok/base/branch。`index.js` 的 `agentOptions: choice => resolveChoice(choice)` 不可注入，保留源码断言；`branch-brief.test.mjs` / `base-usage.test.mjs` 本来就不 mock 路由的 `services.agentOptions`，无需改。
  - 未真机：按指令不重启 DSH、不重建 client。需 lead 收口后手测：设置里 pin 一个模型 → 新建前缀与 OCR → 新建<模式>会话，确认新会话请求头是 pin 的模型；已存在的前缀/旧分支复用时不换模型（seeded 分叉从 base 继承，非 fresh section 分支不显式传 agentOptions——这是既有语义，本片未改）。
  - `choice` 若是数组/Date 等对象形状会原样进 `resolveChoice`，`mode !== 'pinned'` 时按 follow 处理，不报错；不额外校验是刻意的（不新增必填/错误分支）。
- 回退：单 commit 整体 revert（3 个实现文件 + 2 个测试文件；若 `client.js` 已包含本片改动则一并重建回退）。无数据/存储迁移、无 Host 契约破坏。
- **CHANGELOG 草稿**：聊天里的「选择模型」现在真的生效：新建章节前缀和新建<模式>会话会按你在设置里选的模型创建；已有的前缀和旧会话保持原模型不变，部署默认模型也不会被改动。

## T-20261210-26 · 阅读器工具条 Word 化分组、顶栏工具/视图图标、分栏 1px 隔线（UI 片）

- 入口（文件 + 函数）：
  - `src/client/features/reader/reader.js`：`ReaderView` 的 `.md-reader-subbar` 子节点顺序改为 **阅读 → 问句 → 显示 → 标注**（标注最后；全部 onClick / disabled / aria / 菜单内容原样）；subbar 内由 host primitives 渲染的文本按钮与 KitSelect 触发器加 `md-subbar-btn` 样式类（不改行为/传入参数），用于把宿主 28px 描边按钮收进同一套 32px 无框样式；顶栏 `md-tools-toggle` 图标路径改为 `M4 7h16M4 10h16M4 13h16M4 16h16`（四条横线）。
  - `src/client/features/workspace/tabs.js`：`ViewMenu` 的 `md-view-toggle` 图标路径改为 `M3 5h18v14H3zM7 8h4v8H7zM13 8h4v8h-4z`（外框 + 两个竖向小矩形），菜单与 `onPick` 未动；100% 顶栏与分栏全局栏共用同一个 ViewMenu。
  - `src/client/app/theme.js`：`.md-reader-subbar` 改为 `padding:8px 12px; gap:8px 12px`；`.md-reader-section` 改为软块（无左边框、无 44/56px label 预留，`padding:4px 6px`、8px 圆角、`--pdf-text` 3% 混合底，`::before` 改成行内 11px `--pdf-text-sub` 标签）；删除 `nth-child` / `:has` / `order` 排序，顺序只由 JSX 决定；`.md-reader-subbar .md-btn` 默认透明边框/底、hover/focus 才出 `--pdf-bg-sub` + `--pdf-border`、统一 32px；drawbar 图标 32×32 透明底，hover/focus 底色；select / 语言 / 导出 / question-jump 保留 1px `--pdf-hairline`；另加 `.md-subbar-btn` 高优先级规则覆盖 host `Button_outline` 的 28px height 与 inset 框（hover/focus/aria-pressed 同套）；`.md-split-divider` 保留 8px 热区、背景透明，`::after` 画中间 1px `--pdf-hairline` 竖线，hover/focus-visible 用 `--pdf-accent`。
- 原因（boss 2026-12-10 20:0x 反馈）：工具条上这些按钮表示的功能没问题，但大小不一的框太吵；按 Word 的分组块收敛，标注组排到最后一行。顶栏工具/视图要更直观的矢量图标。分栏中间 8px 灰条太显眼，改成视觉 1px 线、保留 8px 拖动热区。
- 契约影响：纯 UI；无新路由、无 locale 键、无存储键、无跨包事件、无 Host 改动；未改聊天、标签条、`SPLIT_DIVIDER_PX`、拖动/比例/键盘逻辑。`arch-snapshot` 零 diff。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,921,036 B（1876.0 KB）**；`node --check client.js` → 0。
  - `node --check index.js`、host 83 文件 → 0。
  - `node scripts\arch-snapshot.mjs` → 0（routes=114 zh=1503 en=1501 localStorage=50 endpoints=97，零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `client-modules` 0（9）、`client-build` 0（16）、`hook-bindings` 0（33）、`shelf-tree` 0（68）、`workspace-split` 0（**173**）、`workspace-layout` 0（96）、`panes-render` 0、`chat-pane` 0（205）、`theme-scope` 0（7）。
  - 全套 `test/*.test.mjs` 81 个：80 个 exit 0 + 1 个既有红 `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，改动前基线同红；本片未碰该文件）。
  - `test/workspace-split.test.mjs` 新增 4 条直接相关静态断言（section 顺序、软块且无 order hack、工具/视图图标路径、隔线 1px + accent hover），未放宽既有断言；`test/panes-render.test.mjs` 未改（现有断言不引用旧图标/隔线）。
- 风险 / 未覆盖：
  - 未真机/未截图（按指令不重启 DSH；本会话沙箱无法启动 Edge）。重启后重点手测：1280/1600/1920 三档下四组软块的换行顺序（标注是否在最后一行）、组内控件是否统一 32px、深色下 3% 底与 1px 隔线是否可辨。
  - 工具图标四横线在 15px SVG 下间距偏密，可能糊成一团；如真机如此，下一轮再单独调大该图标或拉开四线间距（本片未改图标尺寸）。
  - 分栏隔线的 hover/focus 高亮只覆盖指针在 8px 热区内的情况；`focus-visible` 规则已写，但 divider 目前没有 tabIndex（既有行为，未加）。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯 UI + CSS，无数据/存储迁移、无 Host 改动。
- **CHANGELOG 草稿**：阅读器工具条按 Word 的分组块重排：功能组变成浅色软块，标注组排在最后，按钮默认不再逐个描边，只有悬停/聚焦才出框；顶栏工具图标改为四条横线、视图图标改为窗口；分栏中间只留一条 1px 细线，拖动热区仍是 8px。

## T-20261210-27 · 工具条再拆组 + 打开AI聊天入口、图标间距/窗口、软块统一（UI 片）

- 入口（文件 + 函数）：
  - `src/client/features/reader/reader.js`：`ReaderView` 的 `.md-reader-subbar` 拆为 **阅读 → 翻译 → 问句 → 显示 → 标注 → 聊天** 六组；阅读只留 单页/连续/居中/块/书签，翻译单独一组（打开翻译 / 导出… / 简体中文 / 翻译本章，叠加块按钮随 overlay 留在翻译组）；删除 `generalSession` 按钮，`props.onGeneralSession` 保留但工具条不再有按钮；末尾新增「打开AI聊天」按钮（仅 `typeof props.onStartChat === 'function'` 时渲染，点击调用 `props.onStartChat()`），聊天组标签复用 `chatTabLabel`；删除翻译组内和标注组末尾两条多余 `.md-reader-sep`；工具图标改为 `M4 5h16M4 9h16M4 13h16M4 17h16`。
  - `src/client/features/workspace/tabs.js`：`ViewMenu` 视图图标改为 `M3 6h18v12H3zM7.5 9.5h3.5v5H7.5zM13 9.5h3.5v5H13z`（外框 + 两个小矩形，四周留边距）。
  - `src/client/shared/locale.js`：+2 键 ×2 语：`readerSectionTranslate`（翻译 / Translation，翻译组 section 标签）、`chatOpenPanel`（打开AI聊天 / Open AI chat，聊天按钮文本与 title）；聊天组标签复用 `chatTabLabel`。
  - `src/client/app/theme.js`：`.md-reader-section` 增加 `box-sizing:border-box; min-height:40px`，六组统一标签字号/行内基线；组间距沿用 subbar `gap:8px 12px`，控件仍统一 32px；`.md-subbar-btn` host 钩子保留。
  - `test/workspace-split.test.mjs`：`subbarOrder` 改为 6 组；图标断言更新；新增 1 条「打开AI聊天 / 无 generalSession」断言；软块断言补 min-height；174 checks。
  - `test/arch/snapshot.json`：`--write` 后 `zh=1505 / en=1503`（+2 键 ×2 表）。
- 原因（boss 看完 dedc207 追加 4 条）：阅读块过宽、组与组大小不齐；工具四线太挤；视图窗口贴边；删「会话」按钮，改工具条末尾「打开AI聊天」入口。
- 契约影响：有意新增 2 个 locale 键；无路由/存储键/跨包事件/Host 改动；`props.onGeneralSession` 保留；聊天按钮与标签条＋菜单调用同一个 `props.onStartChat`；arch snapshot 由 1503/1501 → 1505/1503。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,921,110 B（1876.1 KB）**；`node --check client.js` → 0。
  - `node --check index.js`、host 83 文件 → 0。
  - `node scripts\arch-snapshot.mjs --write` → 0（zh=1505 en=1503）；随后 `node scripts\arch-snapshot.mjs` → 0（routes=114 zh=1505 en=1503 localStorage=50 endpoints=97）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）；`.dsh-scratch\check-keys.mjs` → 0（missing zh/en: none）；`.dsh-scratch\check-deps.mjs` → 0（forward references: none）。
  - `client-modules` 0（9）、`client-build` 0（16）、`hook-bindings` 0（33）、`shelf-tree` 0（68）、`workspace-split` 0（**174**）、`workspace-layout` 0（96）、`panes-render` 0、`chat-pane` 0（205）、`theme-scope` 0（7）。
  - 全套 `test/*.test.mjs` 81 个：80 个 exit 0 + 1 个既有红 `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，改动前基线同红）。
- 风险 / 未覆盖：
  - 未真机/未截图（按指令不重启 DSH；本会话沙箱无法启动 Edge）。重启后重点手测：六组在 1280/1600/1920 的换行顺序与软块高度，深色下 3% 底、标签基线与 1px 隔线。
  - `onStartChat` 在 reader pane 始终传入，所以「打开AI聊天」目前在所有模式都显示（严格按“只有回调存在才渲染”）。若 boss 只想数学/聊天模式显示，需要再加 `mathMode` 门。
  - 聊天按钮文案是新增 key；英文 `Open AI chat`。`generalSession` / `generalSessionHint` 两个 locale 键保留未删。
  - 工具图标四线仍是 15px SVG（y=5/9/13/17，间距已拉大），真机若仍糊可再调大；视图窗口已按 boss 给的路径留边。
- 回退：单 commit 整体 revert（含 `client.js` 重建和 `test/arch/snapshot.json` 回退）；无数据/存储迁移、无 Host 改动。
- **CHANGELOG 草稿**：阅读器工具条再细分：阅读、翻译、问句、显示、标注、聊天六组，软块高度统一；删掉「会话」按钮，工具条末尾新增「打开AI聊天」；工具图标四线拉开，视图图标放大留边；聊天开启行为不变。

## T-20261210-28 · 顶栏视图图标放大：icons 支持 size，视图 17px / 工具 16px

- 入口（文件 + 函数）：
  - `src/client/features/reader/icons.js`：`annotIcon(d, size = 15)` 增加可选 size 参数，`width/height` 都取 `size`；默认仍是 15，其它图标（笔/橡皮/撤销/重做等）全部不变。
  - `src/client/features/reader/reader.js`：顶栏工具四横线调用改为 `annotIcon('M4 5h16M4 9h16M4 13h16M4 17h16', 16)`（路径不变，只放大到 16px）。
  - `src/client/features/workspace/tabs.js`：`ViewMenu` 视图图标改为 `annotIcon('M3 5h18v14H3zM5 7.5h6v9H5zM13 7.5h6v9h-6z', 17)`。外框 3..21 / 5..19，两个内竖框 5..11 与 13..19、纵向 7.5..16.5，左右各 2、上下各 2.5、内框间距 2（按 24 viewBox），比 boss 原建议的 6.5 宽 + 1 间距更容易在小尺寸下看出“两个框”；如要逐像素照建议，可换回 6.5/1。
  - `test/workspace-split.test.mjs`：图标断言同步新路径和 size；新增 1 条「annotIcon 默认 15、可传 size」断言；175 checks。
- 原因（boss 2026-12-10 追加参考图）：15px 视图图标内框 3.5×5 太小太挤，要求外框横向大矩形 + 两个竖向大矩形、四周留边、整体大方；工具四横线若 15 仍密可 16。
- 契约影响：纯图标绘制；无 locale/路由/存储/事件/Host 改动；工具条结构、`md-icon-btn md-view-toggle`、title/aria/菜单行为均未动；`arch-snapshot` 零 diff（仍 zh=1505 en=1503）。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,921,125 B（1876.1 KB）**；`node --check client.js` → 0。
  - `node --check index.js`、host 83 文件 → 0；`node scripts\arch-snapshot.mjs` → 0（routes=114 zh=1505 en=1503 localStorage=50 endpoints=97）；`node scripts\check-routes.mjs` → 0；`client-modules` 0（9）、`client-build` 0（16）、`hook-bindings` 0（33）、`shelf-tree` 0（68）、`workspace-split` 0（**175**）、`workspace-layout` 0（96）、`panes-render` 0、`chat-pane` 0（205）、`theme-scope` 0（7）。
  - 全套 `test/*.test.mjs` 81 个：80 个 exit 0 + 1 个既有红 `prefix-confirm.test.mjs`（改动前基线同红）。
- 风险 / 未覆盖：
  - 未真机/未截图（按指令不重启 DSH；本会话沙箱无法启动 Edge）。17px 视图/16px 工具在真实 DPI 下的观感需 boss 手测；内框 6 宽 + 2 间距是为小尺寸可辨做的微调，不是逐像素照参考图。
  - 其它图标仍走默认 15px，未受影响。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；无数据/存储迁移、无 Host 改动。
- **CHANGELOG 草稿**：顶栏工具图标放大到 16px、视图图标放大到 17px；视图改成外框加两个留边的竖向大矩形，不再贴边。

## T-20261210-29 · 右侧工具栏唤起块改成纯箭头

- 入口：`src/client/app/theme.js` 的 `.md-rail-tab`（及 `[data-side="left"]` 变体）。
- 改动：18×58 的圆角块（背景/边框/阴影/圆角）改为 16px 宽、高度自适应的透明箭头；只保留 `‹`、`--pdf-text-sub`、`opacity: .6`、16px 字号；保留 `position:absolute`/`top:50%`/`transform`/左右定位/`pointer-events:none`。`side.js` 的 `.md-side-rail-tab` 共用该类，两处一起变淡；未拆类、未改 DOM/行为。
- 原因：boss 2026-12-10 20:5x 截图反馈右侧唤起竖块太显眼，只保留一个 `‹`。
- 契约：纯 CSS；无 locale/存储/路由/Host 改动；`arch-snapshot` 零 diff（routes=114 zh=1505 en=1503 localStorage=50 endpoints=97）。
- 验证：`build-client` 0（client.js **1,875.9 KB**）、`node --check client.js` 0、`theme-scope` 0(7)、`workspace-split` 0(175)、`client-build` 0(16)、全套 81 个 test 80 绿 + 既有 `prefix-confirm` 红。
- 风险：未真机；16px/.6 在深浅色与左右两侧的观感需 boss 手测；若只想改主阅读器右侧、保留预览块的块状，需要把 side 的类拆开（本片按“只改 `.md-rail-tab`”未拆）。
- 回退：单 commit revert（含 client.js 重建）。
- **CHANGELOG 草稿**：阅读器与右侧预览的工具条唤起块去掉底框和阴影，只留一个淡箭头。

## T-20261210-30 · 分栏 PDF / 右栏顶栏 Word 分组

- 入口（文件 + 函数）：
  - `src/client/features/reader/side.js`：`SidePdfView`（约 2135–2440 行）新增纯函数 `paneSection(labelKey, ...children)`（`h('div', { className: 'md-side-section', 'data-label': format(labelKey) }, ...children)`，不是 React 组件、不引入 hooks），把 `.md-side-bar` 的 21 个控件按 **翻页 → 阅读 → 标注 → 翻译 → 撤销 → 显示** 六组包起来；分栏 pane 与右栏预览共用同一段 JSX，所以两处一起变。删除 3 个 `.md-side-gap` 纯装饰垫片（原 2280/2371/2388 行附近）。未改任何 handler、state、类名、aria、disabled 条件，按钮集合不变。
  - `src/client/app/theme.js`：`.md-side-bar` 附近（约 1485–1522 行）新增 `.md-side-section` 六组软块规则（`min-height:40px`、4px 内距、8px 圆角、`--pdf-text` 3% 混合底、`::before` 11px `--pdf-text-sub` 标签）；组内 button 统一 32px、默认透明无框，hover/focus 才出底/边，`aria-pressed` 用 accent；pager 去 pill（透明、gap 4px），页码按钮 56px 带 hairline，跳页输入 56×32，question-jump 100–140px，zoom 36px；翻译菜单 / 疑问跳转的 KitSelect trigger 是 `<button>`，用 `button.md-side-translate` / `button.md-question-jump`（0,4,1）压过组内 button 规则，保留 1px hairline + surface 底（与 43c13c4 的 select 一致）；所有 `--pdf-*` 带 `--dsw-*` fallback。删除旧 `.md-side-pager` pill、`.md-side-bar .md-btn` padding、`.md-side-paper` 28px 专规、被 button 规则压死的 `.md-side-more { font-size:15px }` 死规则与 `.md-side-gap` 规则。
  - `test/workspace-split.test.mjs`：新增 7 条静态断言（六组顺序与 locale 键、section 40px 软块、组内 button 32px 无框、样式不外溢、pager 在 paging 组内、gap 垫片已删），175 → **182** checks；既有 `disabled: paneReadOnly` 恰 1 次与隐藏按钮字面断言（原 162–165 / 708–710 行）未动、未放宽。
- 最终 DOM 顺序（两处一致）：`paneSection('sideMenuPaging', pager(上一页/页码/下一页), questionJump)` → `paneSection('readerSectionRead', 单页连续/缩小/适应/放大/居中)` → `paneSection('readerSectionAnnot', 选择/手/笔/橡皮/文字/疑问)` → `paneSection('readerSectionTranslate', 框选/翻译菜单)` → `paneSection('undo', 撤销/重做)` → `paneSection('readerSectionView', 缩放百分比/纸张反色/隐藏工具条(仅 pane) 或 ⋯(仅右栏))`。整条 `.md-side-bar` 仍只在 `hideTools` 为 false 时渲染；竖条 `.md-side-rail` 未动。
- 原因（boss 2026-12-10 反馈）：分栏 PDF 顶部横条每个按钮一个框、28/26/28px 混排、零散边框；要求对齐已合入的 43c13c4 阅读器 100% 顶栏——软块分组、组内控件统一 32px、默认无框只在 hover 出底/边；并明确**分栏 pane 顶部横条与右栏预览顶栏一起改**。
- 契约影响：纯 UI；无新路由、无 locale 键/结构、无存储键、无跨包事件、无 Host 改动、无新增/删除按钮；`arch-snapshot` 零 diff（routes=114 zh=1505 en=1503 localStorage=50 endpoints=97）。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,923,906 B（1878.8 KB）**；`node --check client.js` → 0。
  - `node --check index.js`、`src\host\*.js` + `src\host\routes\*.js`（83 文件）→ 0。
  - `node scripts\arch-snapshot.mjs` → 0（routes=114 zh=1505 en=1503 localStorage=50 endpoints=97，零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `node test\workspace-split.test.mjs` → 0（**182** checks）；`theme-scope` 0(7)、`client-modules` 0(9)、`client-build` 0(16)、`hook-bindings` 0(33)、`side-jump` 0(14)、`reader-presence` 0(17)、`ink-document-scope` 0(26)、`panes-render` 0。
  - 全套 `test/*.test.mjs` 81 个：80 个 exit 0 + 唯一既有红 `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，改动前基线同红，未修）。`node ..\.dsh-scratch\check-keys.mjs` → 0（missing zh/en: none）、`node ..\.dsh-scratch\check-deps.mjs` → 0（forward references: none）。
- 风险 / 未覆盖：
  - **未真机 / 未截图**：按指令不重启 DSH；本沙箱无法启动 Edge（`launchEdge` 探测 9341 端口超时，与 T-28/T-29 同因）。重启后重点手测：右栏窄宽 300/420 下六组换行（按 12px 字宽粗算：300 约 5 行 / 420 约 4 行 / 640 约 3 行、每行 40px，未真机量）、1280/1600/1920 分栏 pane 宽度（取决于 25/50/75 拖动）、隐藏工具条后的 ⋯ handle、产物只读置灰仍只 3 处（疑问工具 / mask / 翻译）。
  - **CSS 特异度（已修）**：组内 `button` 规则（0,3,1）会压掉 `.md-side-translate` / `.md-question-jump` 的 (0,3,0) 描边，故这两条改为 `… .md-side-section button.md-side-translate` / `… button.md-question-jump`（0,4,1），两个下拉保留 1px hairline + surface 底，与 43c13c4 的 select 一致；`.md-side-more` 的 `font-size:15px` 死规则已删（旧版本来就被 `.md-side-bar .md-btn` 的 12px 压着，无视觉回归）。
  - `md-side-paper` 的 28px 专规已删：纸张按钮随组统一 32px（按“组内控件统一 32px”），按下态改用通用 `aria-pressed` accent 规则。
  - 右栏宽度 <300px 时单组可能独占一行；深色模式下 3% 底与 11px 标签的可辨识度需手测。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；无数据 / 存储迁移、无 Host 改动；`.md-side-gap` 删除与六组 wrapper 在同一 diff 内，回退即恢复旧 pill 工具条。
- **CHANGELOG 草稿**：分栏 PDF 与右栏预览的顶部工具条按 Word 方式分组——翻页、阅读、标注、翻译、撤销、显示六块，每块带小标题和浅色底；按钮统一 32px，默认不再逐个描边，悬停或聚焦才出现底色与边框。

## T-20261210-31 · 白纸工具条 Word 分组

- 入口（文件 + 函数）：
  - `src/client/features/blanks/blanks.js`：`BlankView` 的 `.md-blank-rail`（约 1022–1175 行）用六个 `div.md-blank-group` 包住既有控件，顺序不动：G1 九个绘制工具（`data-label: annotTools`）→ sep → G2 内层 `div.md-blank-colors`（`data-label: annotColorHint`）→ G3 内层 `span.md-note-style-row.md-blank-width`（`data-label: annotWidthHint`）→ sep → G4 缩小/适应百分比/放大 → sep → G5 撤销/重做/清空 → G6 `md-blank-export-wrap` + 导入；最后 `div.md-blank-tail` 包 `md-blank-status` + 隐藏工具条 + 关闭（仅 `inline`）。G2/G3 保留既存内层容器，外层只加 `md-blank-group` + 标题，因此两组仍是 40px 软块，内层 0 内距 / 32px。
  - 三个 `.md-rail-sep` 节点全部保留（G1|G2、G3|G4、G4|G5 三处），CSS 隐藏；隐藏 file input 留在 rail 直层；`md-blank-rail-handle`（折叠后的恢复按钮）一字未改；未改 handler/state/aria/disabled，未增删按钮。
  - `src/client/app/theme.js`：`.md-blank-rail` 的 gap/padding 改为 `4px 8px` / `4px 0 8px`（保留 `flex: none` 与 `border-bottom`）；新增 `.md-blank-group` 软块（`min-height:40px`、4px 内距、8px 圆角、`--pdf-text` 3% 混合底）、`[data-label]::before` 11px 内联标题、`.md-blank-rail .md-rail-btn` 32px 无框（hover / focus / `[data-on="true"]` / disabled）、`md-blank-zoom` 44px、sep `display:none`、colors/width 内层 `padding:0`、tail `margin-left:auto`、status 归零左边距；右栏 `.md-blank-side` 下 group `display:contents` 并把 `::before` 标题一并隐藏，rail gap 4 / padding `4px 0`。
  - `test/blank-sheet-file.test.mjs`：+8 条静态断言（六组、三个既存 locale 键、40px 软块、32px 无框、右栏 `display:contents` + 标题隐藏、tail、sep 隐藏、handler/类名未改），29 → **37** checks。
- 最终 DOM（三处渲染共用；模态与分栏页签保留分组，右栏把 group 溶解）：
  ```text
  div.md-blank-rail[role=toolbar]
    div.md-blank-group[data-label=标注工具] → 9 × button.md-rail-btn
    span.md-rail-sep (hidden)
    div.md-blank-group[data-label=标注颜色] > div.md-blank-colors → 4 × .md-note-color + 自定义色
    div.md-blank-group[data-label=笔画粗细] > span.md-note-style-row.md-blank-width → range + .md-note-size-value
    span.md-rail-sep (hidden)
    div.md-blank-group → 缩小 / 适应百分比 / 放大
    span.md-rail-sep (hidden)
    div.md-blank-group → 撤销 / 重做 / 清空
    div.md-blank-group → 导出 + 菜单 / 导入
    input[type=file] (display:none)
    div.md-blank-tail → status / 隐藏工具条 / 关闭（仅 inline）
  ```
- 三处渲染差异：模态与分栏页签 `BlankPane` 完整显示六组软块和三个标题；右栏 `md-blank-side` 用 `display:contents` 让 group 不生成盒子（控件仍 32px、三个标题 `display:none`），高度与改动前基本持平。`BlankPane` 不传 `onClose`，关闭按钮仍只在右栏出现。
- 原因：boss 2026-12-10 反馈白纸工具条每个按钮一个框、大小不一、零散边框；要求对齐已合入的 43c13c4 / 90497b8 的 Word 式分组。
- 契约影响：纯 UI；无新路由、无 locale 键/结构、无存储键、无跨包事件、无 Host 改动、无新增/删除按钮；`arch-snapshot` 零 diff（routes=114 zh=1505 en=1503 localStorage=50 endpoints=97）。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,927,844 B（1882.7 KB）**；`node --check client.js` → 0。
  - `node --check index.js`、`src\host\*.js` + `src\host\routes\*.js`（83 文件）→ 0。
  - `node scripts\arch-snapshot.mjs` → 0（routes=114 zh=1505 en=1503 localStorage=50 endpoints=97，零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `blank-modal-fit` 0（7/7）、`blank-sheet-file` 0（**37**）、`blank-export` 0（16）、`blank-open` 0（3）、`workspace-split` 0（**182**）、`theme-scope` 0（7）、`client-modules` 0（9）、`client-build` 0（16）、`hook-bindings` 0（33）、`panes-render` 0。
  - 全套 `test/*.test.mjs` 81 个：**80 个 exit 0 + 唯一既有红** `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，改动前基线同红，未修）。
  - `node ..\.dsh-scratch\check-keys.mjs` → 0（missing zh/en: none）、`check-deps.mjs` → 0（forward references: none）。
- 风险 / 未覆盖：
  - **未真机 / 未截图**：按指令不重启 DSH；本沙箱无 Edge。重启后重点手测：1280/1600/1920 下模态 rail 的两行换行与组顺序、右栏 300/420 宽度下的平铺密度（三标题不出现、行高约与旧版持平）、分栏页签的六组软块。
  - **一处有意偏差**：hover 规则加了 `:not([data-on="true"])`（原指令只写 `:hover:not(:disabled)`）。不加的话，选中的工具在悬停时会被 hover 的 `--pdf-border` / `--pdf-text` 覆盖，accent 选中态消失；本片按 90497b8 的 `:not([aria-pressed='true'])` 同法处理。如要严格照原 CSS，删掉这个 `:not(...)` 即可。
  - **模态的深色 accent**：模态走宿主 portal，拿不到 `.md-root` / `.md-side` 的 `--pdf-accent`，选中态回退到 `--dsw-static-blue-600`；深色下会比阅读器里的 `blue-400` 深一档。与 T-30 的 fallback 口径一致；若手测觉得暗，下一轮给 portal 补 `--pdf-accent` 或加 `body[data-ds-dark-theme]` 覆盖。
  - G2/G3 按 lead 拍板保留内层容器（A 方案）；若改成 wrapper 合并类名，给定 CSS 会把 40px 组压成 32px、内距归零。
  - 色块仍 16px、滑杆 64px（既存尺寸未动）；右栏的 `md-blank-colors` 仍是 5 个色块组成的一小条，不是 5 个独立 flex 项。
  - 折叠后的 `md-blank-rail-handle` 与 `md-blank-rail` 的 `flex:none` / `border-bottom` 未动；`blank-modal-fit` / `blank-sheet-file` 字面断言原样通过。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯 UI + 测试 + 文档，无数据/存储迁移、无 Host 改动。
- **CHANGELOG 草稿**：白纸编辑器的工具条按 Word 方式分组——绘制工具、颜色、笔画、缩放、撤销、导出六块，带浅色底和小标题；按钮统一 32px，默认不再逐个描边，悬停或选中才出底色与边框；右栏窄条里分组自动摊平，不额外占高。

## T-20261210-32 · 分栏工具条两行 + 点击展开组盒（V2）

- 入口（文件 + 函数）：
  - `src/client/features/reader/side.js`：`SidePdfView`（约 2161–2511 行）把 `.md-side-bar` 重做成两个 `div.md-side-row`：上排 `md-side-row-top` 常显 ‹ 页码 ›（含跳页输入）+ 问句 `KitSelect` + 四个点击展开的 `div.md-side-groupbox` + `span.md-side-gap` + tail（分栏＝隐藏工具条按钮，右栏＝`⋯` 菜单）；下排 `md-side-row-annot` 只放 `div.md-side-section[data-label=标注]` 的 6 个标注工具。**组内容不再挂在盒子里**：`groupBox(key)` 只渲染标题按钮，四组控件各存一个数组（`readGroup` / `translateGroup` / `undoGroup` / `viewGroup`，由 `groupContent` 映射），弹出层是上排**最后一个子节点**的唯一 `div.md-side-popover`（`role='group'`、`aria-label: format(openGroup)`），整条浮在行下、宽度随 pane，盒子换行到哪都不会被裁。`const [openGroup, setOpenGroup] = useState(null)`；`openGroup !== null` 时挂 window `pointerdown` + `keydown`（Escape；`target.closest('.md-side-groupbox')` 或 `target.closest('.md-side-popover')` 命中不关）；`toolsHidden` 变 true 时清空。删除 T-30 的 `paneSection` 六组包装（**取代 T-20261210-30 的六组平铺**）。未改任何 handler、既有类名、aria 键、disabled 条件；按钮集合只把单页/连续从 1 个切换按钮拆成 2 个图标按钮（boss 拍板），其余不变。
  - 阅读组：单页 / 连续两个 `annotIcon`（`readerModeSingle` / `readerModeContinuous`，`aria-pressed` 各自判断，点击 `changeMode('single'|'continuous')`）+ 缩小 `−` / 适应 `⤢` / 放大 `+` + 居中 `annotIcon`（`canvasCenterHint` / `canvasCenter`）；6 个全 32px。翻译组：框选 mask 图标 + 翻译 `KitSelect`（含 pane 的双语选项）；撤销组：撤销/重做图标（计数 disabled）；显示组：缩放百分比 span + 纸张反色图标；隐藏工具条按钮从显示组移到上排 tail（字面与 T-30 相同）。
  - `src/client/app/theme.js`：`.md-side-bar` 改 column（gap 4 / padding 4 8 / border-bottom / position relative / z-index 41）；新增 `.md-side-row`（flex wrap / gap 4 / min-height 40）与 `.md-side-row-top`（relative）；bar 内 button 统一 32px 无框（hover/focus 才出底/边，`aria-pressed`/`[aria-expanded='true']` 用 accent，disabled .55）；`.md-side-groupbox` 软块（3% `--pdf-text` 底、radius 8、padding 2）、`.md-side-group-btn` 尾部 `::after '▾'`（展开转 180°）；`.md-side-popover` 相对 `.md-side-row-top` 绝对定位：`top: calc(100% + 4px)`、`left: 0` / `right: 0`、`width: auto` / `max-width: none`、z-index 44、1px `--pdf-border`、`--pdf-surface` 底、`--pdf-shadow` 阴影——整条浮层、内容 flex-wrap，**不再做 per-box 定位**，也没有任何 `[data-group] .md-side-popover` 规则；标注行保留 `.md-side-section` 软块 + 11px `data-label` 标题；`.md-side-gap` 恢复为 flex:1 的 tail 垫片。所有 `--pdf-*` 带 `--dsw-*` fallback，无新硬编码颜色/渐变/新阴影。
  - `test/workspace-split.test.mjs`：把 T-30 的 7 条六组断言替换为 **8 条 V2 断言**（两行结构；上排 pager/问句/4 盒/tail 与顺序、`aria-expanded`；阅读组三图标与 title 键；**唯一 popover 是 row-top 子节点、`role=group`/`format(openGroup)`、`groupContent` 四组映射、`left:0; right:0; width:auto; max-width:none`、无 per-box 规则、外部点击忽略 popover + Escape**；下排 6 标注工具；100% reader 仍文字；隐藏按钮字面 + `disabled: paneReadOnly` 三处；盒子标题复用既有 locale 键），182 → **183** checks；162–165 / 168 / 170 / 708–710 原样通过、未放宽。
- 最终 DOM（分栏 pane 与右栏共用）：
  ```text
  div.md-side-bar
    div.md-side-row.md-side-row-top
      div.md-side-pager → button ‹ / button 页码（点击变 KitInput）/ button ›
      KitSelect.md-question-jump
      div.md-side-groupbox[data-group=readerSectionRead] → button.md-side-group-btn[aria-haspopup][aria-expanded]（盒内只有标题按钮）
      div.md-side-groupbox[data-group=readerSectionTranslate] → 同上
      div.md-side-groupbox[data-group=undo] → 同上
      div.md-side-groupbox[data-group=readerSectionView] → 同上
      span.md-side-gap
      pane ? 隐藏工具条 button : ⋯ 菜单 button
      openGroup !== null ? div.md-side-popover[role=group][aria-label] → 该组控件（唯一、整条、row-top 的最后一个子节点）: null
    div.md-side-row.md-side-row-annot
      div.md-side-section[data-label=标注] → 选择/手/笔/橡皮/文字/疑问 6 个图标按钮
  ```
- 原因：boss 2026-12-10 21:5x 拍板——分栏/右栏顶栏只两行：上排不常用工具（翻页、问句、阅读/翻译/撤销/显示），下排常用标注；上排四个大盒子点击展开（类似 Word 组折叠），翻页与问句常显；单页/连续/居中改图标压缩空间；分栏 pane 与右栏同组件一起变；隐藏工具条按钮与 `⋯` 常显在 tail。取代 T-20261210-30 的六组平铺（六组在窄栏占多行、按钮密度低）。
- 契约影响：纯 UI；无新路由、无 locale 键/结构（盒子标题复用 `readerSectionRead`/`readerSectionTranslate`/`undo`/`readerSectionView`，标注标题 `readerSectionAnnot`）、无存储键、无跨包事件、无 Host 改动；`arch-snapshot` 零 diff（routes=114 zh=1505 en=1503 localStorage=50 endpoints=97）。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,931,862 B（1886.6 KB）**；`node --check client.js` → 0。
  - `node --check index.js`、`src\host\*.js` + `src\host\routes\*.js`（83 文件）→ 0。
  - `node scripts\arch-snapshot.mjs` → 0（routes=114 zh=1505 en=1503 localStorage=50 endpoints=97，零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `workspace-split` 0（**183**）、`theme-scope` 0（7）、`client-modules` 0（9）、`client-build` 0（16）、`hook-bindings` 0（33）、`side-jump` 0（14）、`reader-presence` 0（17）、`ink-document-scope` 0（26）、`panes-render` 0；另 `reader-note` / `workspace-pane-chapters` / `chat-pane` 0。
  - 全套 `test/*.test.mjs` 81 个：**80 个 exit 0 + 唯一既有红** `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，改动前基线同红，未修）。
  - `node ..\.dsh-scratch\check-keys.mjs` → 0（missing zh/en: none）、`check-deps.mjs` → 0（forward references: none）。
  - `git ls-files --eol`：5 个改动文件（含 `client.js` 与本文档）均 `i/lf w/lf`。
- 风险 / 未覆盖：
  - **未真机 / 未截图**：按指令不重启 DSH；沙箱无 Edge。重启后重点手测：右栏 300/420 宽、分栏 pane 各宽度下上排换行（预计 300 约 2–3 行、420 约 2 行，每行 40px；tail 落在末行最右）、标注行换行、隐藏后 handle、产物只读三处（疑问/mask/翻译）、100% 阅读器未动。
  - **按钮集合变化**：单页/连续从 1 个切换按钮拆成 2 个图标按钮，属 boss 拍板（阅读组 6 控件）；其余 21 项不变。
  - **popover 改为整条浮层**：唯一弹出层是 `.md-side-row-top` 的最后一个子节点，`left:0; right:0; width:auto; max-width:none`，宽度永远是 pane 的，**横向不再有 per-box 裁切**（原方案在 25/75 换行时阅读盒落到行首会被 `right:0` 左裁约 170px，已删除该规则）。代价：展开时浮层高约 48–56px，会盖住下排标注行与一点预览，属下拉浮层预期；关闭即恢复。竖直位置 `top: calc(100% + 4px)` 相对整个 row-top，不贴单个盒子。
  - **aria-expanded 的通用 accent**：同样命中 `KitSelect` 触发器（问句/翻译）展开态，但后置的 hairline/surface 规则同特异度、写在后面，实际不覆盖（仅记录）。
  - 未改 `reader.js`（100% 阅读器仍文字按钮）、白纸工具条、右侧竖条 `.md-side-rail`、隐藏 handle。
- 回退：单 commit 整体 revert（含 `client.js` 重建）；纯 UI + 测试 + 文档，无数据/存储迁移、无 Host 改动；回退即恢复 T-30 的六组平铺。
- **CHANGELOG 草稿**：分栏 PDF 与右栏预览的顶部工具条重排为两行：上排保留翻页与问句，并把阅读、翻译、撤销、显示收成四个可点击展开的组盒（一次只开一个，点外部或 Esc 收起；展开内容是工具条下方的一条整宽浮层，窄栏也不会被裁）；下排是常用的六个标注工具。单页/连续/居中改为图标，隐藏工具条按钮与右栏 `⋯` 常显在最右。

## T-20261210-33 · 聊天 C2a：五模式下拉 + 圆头像/左右气泡

- 入口：右栏/分栏的聊天页签（`src/client/features/chat/pane.js`：`ChatPaneBody`、`CHAT_SLOTS`、`slotSwitch`、`ChatAvatar`、`ChatBubble`、`messageList`、`prefixMessage`、`composer`）。
- 改动：
  - 槽位从 `MODES`（4）扩到 `ALL_MODES`（general→extract→qa→exercise→guide，共 5）；`CHAT_DEFAULT_SLOT` 仍 `qa`；`emptySlotValues`/`EMPTY_SLOT_VALUES`、`slotSessions`、picks/drafts/scroll 全部按五槽记录；`activeSlot` 的有效值改为五槽（原来用 `MODES.includes` 会把 general 打回 qa）。
  - 原四个 `md-btn` 槽位按钮收成 composer 上方工具行里的一个 `KitSelect`（host Menu + 本地 fallback）：可见标签「选择模式」= `chatChooseMode`，当前值 `activeSlot`，options 是 `CHAT_SLOTS`，`onChange` 只调 `setSlot`（全文件 `setSlot(` 仍 1 次）；`data-slot` 根属性/`slot` 状态保持。下拉位于消息列表之后、textarea 之前，不再夹在 head 与消息之间。
  - 消息行改为仿微信的「圆头像 + 左右气泡」：`ChatAvatar` 为 20px 纯色无字母圆点（assistant `--pdf-accent`，user `--pdf-text-sub`，`aria-hidden` + `title` 用现有 `chatRoleUser`/`chatRoleAssistant`）；`ChatBubble` 行 flex + gap 8，用户行 `row-reverse`（头像在右），气泡 maxWidth 78% / padding 8 / 圆角 10 / AI `--pdf-surface` + 1px `--pdf-border` / 用户 `--pdf-bg-sub` / 正文 13px/1.65；`<li data-role>` 保留，去掉「我 / AI」文字前缀；streaming 仍沿用尾部「生成中…」。
  - 前缀固定占位 `prefixMessage` 用同一个 assistant 气泡包一层，`data-prefix`、`data-role="assistant"` 与 `OcrProgressLine` 的 `building + scan` 条件原样保留。
  - 只动聊天 pane + 两个聊天测试 + locale（1 个新键 + 2 处文案值）+ 快照 + `client.js`；`head`/`sessionPicker`/`status`/发送/停止/前缀门控/retain-release 未改；未加模型/工作区 chip、状态条、会话总面板。
  - 新增 locale 键 `chatChooseMode`（zh「选择模式」/ en「Choose mode」）。`mode.general` 键已存在，按 boss 口径把值统一为「会话 / Session」（zh 通用→会话、en General→Session）；键与计数不变，其他使用 `mode.*` 的界面（阅读器＋菜单、会话对话框、导航）同步显示「会话」。
  - `chatPrefixMissing` 文案补第五模式：zh「本章还没有共享前缀与 OCR。建立一次后，会话 / 提取 / 答疑 / 习题 / 导读共用。」、en「This chapter has no shared prefix or OCR yet. Build it once; session, extract, Q&A, exercise and guide all reuse it.」；同步 `test/chat-pane.test.mjs` 的 zh/en 期望值。
- 原因：C2a 要求聊天面板向微信式视觉靠拢，并把四个模式按钮从头部收进输入区上方的「选择模式」，空出头部/消息区；同时把 Host 早已接受的 `general` 模式接进 UI 槽位，避免第五模式只能从会话面板进入。
- 契约：locale 新增 1 个键（zh 1505→1506、en 1503→1504，`arch-snapshot --write` 已记录）；`mode.general` / `chatPrefixMissing` 仅改字符串值，键数与快照不变（zh=1506 / en=1504）。`chatChooseMode` 为显示文案，无占位符。未改 Host、路由、事件名、存储键、`/pdfdesk/*`、`package.json`。UI 仍只用 `--pdf-*` token（含既有 `--dsw-*` 的 kit 样式），没有新 CSS 规则/新依赖。
- 验证（仓库根，全部记录退出码）：
  - `node scripts\build-client.mjs --out client.js` → 0；client.js **1887.9 KB / 1,933,203 B**（HEAD 1,931,862 B，+1,341 B）。
  - `node --check client.js`、`node --check index.js`、`src\host\*.js` + `src\host\routes\*.js`（83 文件）→ 均 0。
  - `node scripts\arch-snapshot.mjs --write` → 0（routes=114 source=modules prefix=2 **zh=1506 en=1504** localStorage=50 endpoints=97）；文案改完复跑 `node scripts\arch-snapshot.mjs` → 0（**零 diff**，键数 zh=1506 / en=1504 不变）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `chat-pane` 0（**220** checks）、`chat-chapter` 0（**83**）、`chat-prefix` 0（55）、`chat-create-inline` 0（9）、`session-record` 0（50）、`workspace-pane-chapters` 0（57）、`theme-scope` 0（7）、`client-modules` 0（9）、`client-build` 0（16）、`hook-bindings` 0（33）、`panes-render` 0。
  - 文案轮复跑（locale 值变更后）：`chat-pane` 0（220）、`chat-chapter` 0（83）、`chat-prefix` 0（55）、`client-build` 0（16）、`client-modules` 0（9）、`arch-snapshot` 0（零 diff）、`check-routes` 0；上级 `check-keys` 0、`check-deps` 0。
  - 全套 `test/*.test.mjs` 81 个：**80 个 exit 0 + 唯一既有红** `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，改动前基线同红，未修）。
  - 上级 `node .dsh-scratch\check-keys.mjs` → 0（missing zh/en: none）、`check-deps.mjs` → 0（forward references: none）。
  - `git ls-files --eol`：本次改动文件（`client.js`、`pane.js`、`locale.js`、两个测试、`snapshot.json`、`next.md`）均 `i/lf w/lf`。
- 风险 / 未覆盖：
  - **未真机 / 未截图**：按指令不重启 DSH、不截图。重点手测：右栏窄宽（约 300/360）下用户/AI 气泡 78% 与 20px 头像是否换行/遮挡；长英文/公式串在 `pre-wrap + break-word` 下的断行。
  - **深色模式**未目测：只用 `--pdf-accent` / `--pdf-text-sub` / `--pdf-surface` / `--pdf-border` / `--pdf-bg-sub`，理论上随 `--dsw-*` 切换。
  - **KitSelect 本地 fallback 的菜单裁切**：host UI 正常时为 portal；无 host UI 时 fallback 菜单从 composer 上方向下展开，聊天 pane 根有 `overflow:hidden`，极端矮 pane 可能被裁掉底部选项；host 路径不受影响，属既有 kit fallback 行为，未在本片改 kit。
  - 未做 C2b（模型/工作区 chip）、C3（状态条）、C4（会话总面板）；未改 Host。
- 回退：单 commit 整体 revert（含 `client.js` 重建、locale 键与快照）；不改数据/存储/路由；回退即恢复四槽按钮与旧消息行。
- **CHANGELOG 草稿**：聊天面板改成微信式对话：消息带头像和左右气泡，「提取 / 答疑 / 习题 / 导读」四个模式按钮收进输入框上方的「选择模式」下拉，并把通用会话并入选择模式（显示为「会话」，默认仍是答疑）。

## T-20261210-34 · 聊天 C2b：模型 chip / 工作区 chip / 另起（+ 分栏视图菜单层级修复）

- 入口（文件 + 函数）：
  - `src/client/features/chat/pane.js`：`chatModelOptions`（新增纯函数并导出）、`ChatPaneBody` 的 composer 工具行（`modelChip` / `workspaceChip` / `newSessionButton` / `slotSwitch`）、`useChatPrefix({ onCreate })` 回调（把第 4 参继续转交页面）。
  - `src/client/features/chat/prefix.js`：`useChatPrefix.create(kind, mode, options)`（第 3 参只对 `session` 有意义，原样转交 `onCreate(bookId, code, mode, options)`；prefix kind 忽略）。
  - `src/client/app/use-workbench.js`：`onChooseSessionModel`（写 `pdfdesk:ai:session` + bump `aiModelRevision`）、`sessionModel` / `sessionModelPinned`、`createChatSession(bookId, code, mode, options)`、`createChatPrefix`、`paneProps` 新键（`aiCatalog`、`onChooseSessionModel`、`sessionModel`、`sessionModelPinned`、`workspaceLabel`、`onChooseWorkspace: chooseWorkspace`、`workspaceTarget: catalog?.target ?? null`）。两个 chat create 动词从 `useSessionFactory` 下方移到 `useSessionNavigation` 之后，依赖数组才能引用 `ensureWorkspaceTarget`（否则依赖数组求值时 TDZ）。
  - `src/client/app/panes/reader.js`（`ReaderPaneBody`）→ `src/client/features/workspace/split.js`（`SplitWorkspace` → `SplitPane` → `ChatPane`）：7 个新 props 在既有 chat props 之后逐层转发，两个 pane 的 `SplitPane` 都带。
  - `src/client/app/theme.js`：`.md-chat-chip` / `.md-chat-chip-select`（chip 样式 + hover）；`.md-split-bar` `z-index: 41 → 43`（视图菜单层级修复）。
  - `src/client/shared/locale.js`：新键 `chatModel`（模型 / Model）、`chatChooseWorkspace`（选择工作区 / Choose workspace）、`chatNewSession`（另起 / Start new），zh/en 成对。
- 改动：
  - **模型 chip（可切换）**：composer 工具行里一个原生 `<select>`，外层 `label.md-chat-chip` 带内联 CPU 图标；1px `--pdf-border`、radius 8、`--pdf-surface`、12px、hover 出底（`.md-chat-chip` 规则）。选项＝「跟随 DSH 默认」(`settingsAiFollow`) + `aiCatalog.providers[].models[]` 展平的 `{ value: 'provider|model', label: 'Provider / Model' }`；pinned 但当前目录里没有的模型补一条自身名字，避免空白。值由 `sessionModelPinned` 决定（pinned → `provider|model`，否则 `follow`）；`onChange` 解析后只调 `props.onChooseSessionModel({ mode:'follow' })` 或 `{ mode:'pinned', provider, model }`。无 catalog / 无模型时 chip 显示「模型…」并 `disabled`，不崩。pane 不 import prefs 写函数、不出现 `localStorage.`。写入只影响**之后**新建的 base/分支（Host 在创建时读 choice）；已开会话不换模型。
  - **工作区 chip**：`workspaceTarget === null`（或对象里 `workspaceId` 为空）时显示「选择工作区」chip（folder 图标），点击 `props.onChooseWorkspace()`（现有选择器）；已选后整颗不渲染；`workspaceTarget === undefined`（老调用方/裸渲染）也不渲染。
  - **首次创建拦截**：`createChatSession` 与 `createChatPrefix` 都在 `createSession` 之前 `const target = await ensureWorkspaceTarget()`，null 时 `throw new Error(format('workspaceRequired'))`，并把 `target` 传进 `createSession` options（走既有 `options.target`）。pane 捕获后按失败/重试显示。
  - **另起**：`createChatSession` 第 4 参 `{ fresh: true }` → `const continuation = fresh ? nextContinuation(book.id, chapter.code, mode, '') : 0`，作为 `continuation` 传给 `createSession`（0 = 不写续号，旧路径不变）。`useChatPrefix.create` 第 3 参转交。按钮只在 `prefixAction === 'none'`（该槽已有会话、可发送）时出现，`disabled: prefix.building === true || sending === true || running || 无 onCreateChatSession`；点击 `prefix.create('session', activeSlot, { fresh: true })`，hook 的 `onCreated` 把新 id pick 进当前槽/章节，旧会话仍在列表里可切回。
  - **分栏「视图」菜单层级修复（boss 2026-12-10 23:5x 截图，与 C2b 同提交）**：`.md-split-bar` 与 `.md-side-bar` / `.md-workspace-tabrow` 原本都是 `z-index: 41`，DOM 中后者在后，把 split bar 的 stacking context（含 `.md-view-menu` 的 60）压住，菜单被盖且点击穿透到「翻译/撤销/显示」。`.md-split-bar` 改 43（高于 41，低于 `.md-reader-bar` 的 42 → 仍不遮阅读器顶栏）。
- 原因：C2b 把聊天从「只读预览」推进到可用会话面板：模型要能在聊天入口换（boss 2026-12-10 22:5x 拍板；Host additive `choice` 已在 d37e874 落地）、工作区第一次建会话必须选（boss 19:2x ⑤）、「另起」＝新建并切换且旧会话保留（boss 19:2x ②）。视图菜单层级是 boss 截图反馈的同期小修。
- 契约：
  - locale 新增 3 个键（zh 1506→**1509**、en 1504→**1507**，`arch-snapshot --write` 已记录）；未改既有键值、占位符或键结构。
  - 未改 `/pdfdesk/*` 路由、Host、存储键（`pdfdesk:ai:session` 早已存在，仍由 prefs 读写）、跨包事件、`package.json`；未改 `create.js`（只用了它既有的 `options.target` / `options.continuation`）。
  - 聊天 props 链路：`paneProps` → reader `SplitWorkspace` → split `SplitPane`（两处）→ `ChatPane`，新 props 均在既有 chat props 之后；`onCreateChatSession` 由 3 参扩到 4 参（第 4 参可选，旧调用与旧测试路径不变）。
  - 样式只用 `--pdf-*`（带 `--dsw-*` fallback），无新颜色字面量、无新依赖、无新按钮集合之外的入口（模型/工作区是 lead 指定的 chip，另起是指定按钮）。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,943,049 B（1897.5 KB）**（HEAD 1,933,203 B，+9,846 B）；`node --check client.js` → 0。
  - `node --check index.js`、`src\host\*.js` + `src\host\routes\*.js`（83 文件）→ 0。
  - `node scripts\arch-snapshot.mjs --write` → 0（routes=114 source=modules prefix=2 **zh=1509 en=1507** localStorage=50 endpoints=97）；复跑 `node scripts\arch-snapshot.mjs` → 0（零 diff，验收口径 zh=1509 / en=1507）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - `chat-pane` 0（**247** checks：新增 C2b 静态/SSR 断言，原 220 条未放宽）、`chat-chapter` 0（83）、`chat-prefix` 0（**56**）、`chat-create-inline` 0（9）、`session-record` 0（50）、`workspace-pane-chapters` 0（57）、`workspace-split` 0（**184**，新增视图菜单层级 1 条）、`theme-scope` 0（7）、`client-modules` 0（9）、`client-build` 0（16）、`hook-bindings` 0（33）、`panes-render` 0。
  - 全套 `test/*.test.mjs` 81 个：**80 个 exit 0 + 唯一既有红** `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，改动前基线同红，未修）。
  - 上级 `node .dsh-scratch\check-keys.mjs` → 0（missing zh/en: none）、`node .dsh-scratch\check-deps.mjs` → 0（forward references: none）。
  - `git ls-files --eol`：本次改动文件（`client.js`、4 个客户端模块 + `split.js`、`locale.js`、`theme.js`、3 个测试、`snapshot.json`、本文件）均 `i/lf w/lf`。
- 风险 / 未覆盖：
  - **未真机 / 未截图**（按指令不重启 DSH、不截图）。重启后重点手测：① 模型 chip 切到某模型后，下一次「新建前缀与 OCR」/「新建<模式>会话」/「另起」建出的 base/分支确实用新模型，已开会话不变；② 未选工作区时 chip 出现 → 选择器 → 选完 chip 消失；首次创建在取消时被拦下并显示重试；③ 已有会话时「另起」出现，生成 `（续 N）`，列表仍保留旧会话；④ 分栏「视图」菜单不再被右侧工具条盖住、点击不再穿透，100% 阅读器顶栏层级不变。
  - **无 catalog / 空模型**：chip 显示「模型…」并 disabled；catalog 读取失败也不崩。
  - **取消工作区**：`ensureWorkspaceTarget` 返回 null → 抛 `workspaceRequired`，pane 显示失败/重试；navigation 自身还会弹一次 `workspaceRequired` notice（既有行为），可能出现「notice + 气泡」两条提示，未改既有提示逻辑。
  - **窄 pane 工具行**：`BAR_STYLE` 是 flex-wrap；模式下拉 + 模型 chip + 工作区 chip + 另起在 ~300px 宽会换到 2–3 行，未改布局策略。
  - **旧会话不换模型**：chip 只写存储，不重配已有会话（符合拍板）。
  - **SSR**：无 props 时模型 chip disabled、工作区 chip 隐藏、另起不显示（prefix 仍是 loading）；`theme-scope` 通过。
  - chip hover 规则用了 `:has(select:not(:disabled))`（Chromium 105+；仓库已有 `:has` 先例）；host UI 的 Button 不参与 chip，模型 chip 是原生 select。
- 回退：单 commit 整体 revert（含 `client.js` 重建、locale 3 键与快照、测试、文档）；无数据/存储迁移、无 Host 改动；回退即恢复旧 composer（无 chip/另起）与 `.md-split-bar` 的 `z-index: 41`。
- **CHANGELOG 草稿**：聊天面板新增模型选择和工作区入口——模型可在聊天里直接切换（只影响之后新建的会话，已开的会话不变），首次新建会话时会要求先选工作区；该模式已有会话时多一个「另起」，新建续会话并保留旧会话。分栏顶部「视图」菜单不再被右侧工具条遮挡。

## T-20261210-35 · 聊天 C3 模块层：Host additive 用量字段 + 状态条 + 上下文 hook

- 入口：`src/host/session-usage.js`（`sessionUsageOf(events)`）、`src/host/routes/sessions.js` 的 `GET /pdfdesk/context` 分支、`src/client/features/chat/status-bar.js`（`chatStatusData` / `chatRingGeometry` / `ChatStatusBar`）、`src/client/features/chat/context.js`（`chatContextQuery` / `useChatContext` / `CHAT_CONTEXT_POLL_MS`）；测试 `test/session-usage.test.mjs`、`test/chat-status-bar.test.mjs`。模块提交 `c85be62`（`feat(chat): C3/C4 模块层…`）。
- 原因：旧状态行只有会话标题和「运行中」；用户要的是本轮步数 / 生成速度 / 会话总 tok / 缓存命中 / 上下文占用。`context` 路由原本只答 tokens/window/ratio，缺的三个数都能从持久化 `SessionEvent[]` 推导，因此不新增计数器、不新增路由、不写第二份存储。
- 契约（additive）：
  - `GET /pdfdesk/context` 响应新增 `usage`（`{input,output,total,cacheRead}` 或 `null`）、`steps`（当前 turn 的 assistant 步数，无 `turn/start` 时回退为全部 assistant 消息）、`tokPerSec`（最后一条 assistant 的 output / 耗时，未知为 `null`）；原有 `context.tokens/window/ratio/source` 不变。
  - 日志读取失败被 Host 吞掉、状态行照常返回（`status` 为 null → `usage:null`、`steps:0`、`tokPerSec:null`），旧客户端忽略新字段。
  - `usage` 与 `sumSessionUsage` 同一口径，前缀弹窗与状态条不会对「总用量」各说一套。
  - 模块 API 固定：`ChatStatusBar({ data, running, labels })` 的 labels 只认 `steps/tokens/cache/context`；不显示轮数；`useChatContext(sessionId, running)` 在 session 变化时读一次、`running` 时 2s 轮询、卸载/切换停止，迟到响应丢弃。
  - 本模块提交**未新增**路由（routes=114）、未新增 localStorage 键（localStorage=50）、未动 locale 键（zh=1509 / en=1507）。
- 验证（本次集成片复跑）：`node test\session-usage.test.mjs` → 0（24 checks）；`node test\chat-status-bar.test.mjs` → 0（39 checks）；`node --check index.js` / `client.js` / host 84 文件 → 0；`node scripts\arch-snapshot.mjs` → 0（复用 C3/C4 模块层的 routes=114 / endpoints=97）。
- 风险 / 未覆盖：
  - Host 每次 `GET /pdfdesk/context` 都从头读整份 session 日志（`sessionQuery.readSession`），长会话/高频轮询有 CPU+IO 成本；C3 刻意不做缓存，避免与 Host 会话日志的写入时序打架。
  - `tokPerSec` 用事件时间估算，日志缺 `time`、时钟回拨或最后一条无 usage 时显示「—」；不补算、不猜。
  - `steps` 只数当前 turn；旧投影无 `turn/start` 时数整段，属口径降级，已在测试里钉住。
  - 未真机截图；状态条在真实长会话上的数字需要用户手测核对。
- 回退：模块提交 `c85be62` 单 commit 整体 revert（含 4 个客户端模块 + Host 两个文件 + 4 个测试）；无数据/存储/schema 迁移；状态行回到旧版由本片的回退一起覆盖。
- **CHANGELOG 草稿**：聊天状态行现在显示本轮步数与生成速度、会话总 token 与缓存命中、上下文占用环形；数据从既有会话日志推导，旧会话也能显示。

## T-20261210-36 · 聊天 C4 模块层：全书章节 × 模式分组 + 会话总面板

- 入口：`src/client/features/chat/session-groups.js`（`bookSessionGroups(records, chapters, query, bookId?)` / `flattenSessionGroups`）、`src/client/features/chat/session-panel.js`（`ChatSessionPanel`）；测试 `test/chat-session-groups.test.mjs`、`test/chat-session-panel.test.mjs`。模块提交 `c85be62`。
- 原因：旧的会话选择器是原生 `<select>`，只列「当前章、当前槽」的会话；用户需要一次看到全书各章、各模式（会话/提取/答疑/习题/导读）的会话，并能搜索和跨章切换。
- 契约：
  - `bookSessionGroups` 只收 `listed === true && artifact === ''` 的 Record，并按调用方章节顺序与 `ALL_MODES` 分组；**第 4 参 `bookId` 必须传**——章节 code 跨书不唯一，不传会把另一本书的 `c01` 混进来。
  - 行字段固定 7 个：`sessionId/mode/title/displayTitle/running/updatedAt/modeText`；空章节/空模式不输出；同一 session 每章只保留一行；搜索是标题/显示名/模式词/章标题/模式 id 的大小写不敏感子串。
  - `ChatSessionPanel` 纯展示：`open !== true` 返回 null；`labels` 只认 `title/search/close/empty/running?/modes?`；`onPick(row, chapter)` 第二参是该行所在章 `{code,title}`（additive，老调用 `onPick(row)` 仍可用）；点行**不自动关**，关闭由集成层决定；Escape 关闭；覆盖层是 pane 内 `position:absolute; inset:0` 的 `.md-chat-session-panel`。
  - 面板不 import locale/theme、不写存储、不发请求；`contextOf` 是可选注入口，由集成层节流。
  - 未新增路由/端点/localStorage/locale 键（模块提交保持 zh=1509 / en=1507）。
- 验证（本次集成片复跑）：`node test\chat-session-groups.test.mjs` → 0（55 checks）；`node test\chat-session-panel.test.mjs` → 0（55 checks）；`node test\client-modules.test.mjs` → 0（9 checks，模块边界无环、无漏 import）。
- 风险 / 未覆盖：
  - 每次搜索输入都会对 `records` 全量重分组（O(n)）；当前书规模可接受，超大 sessionIndex 需要以后再谈缓存。
  - 面板按章节/模式全量渲染行，窄 pane 上靠自身滚动；未做虚拟列表。
  - 面板内的 `contextOf` 百分比来自集成层的缓存快照，不是实时轮询；含义是「打开面板时的一次读数」。
  - 未真机看视觉/键盘操作；关闭按钮与 Escape 的逻辑由模块测试覆盖，实际点击需手测。
- 回退：模块提交 `c85be62` 单 commit 整体 revert；无数据/存储迁移；本片集成代码一起回退即恢复旧选择器。
- **CHANGELOG 草稿**：聊天里新增「选择会话」总面板，按章节与模式列出本书全部会话，支持搜索和跨章切换。

## T-20261210-37 · 聊天 C3/C4 集成：状态条 + 会话总面板 + 跨章 pick + 上下文节流

- 入口：
  - `src/client/features/chat/pane.js`：`ChatPaneBody` 接入 `ChatStatusBar` / `useChatContext` / `bookSessionGroups` / `ChatSessionPanel`；新增 `sessionPanelOpen` / `sessionPanelQuery` / `contextRevision` / `pickedChapterRef` / `contextCache`；`pickSessionFromPanel(row, chapter)`；面板作为 `md-chat-pane` 最后一个子节点。
  - `src/client/features/workspace/split.js`：`SplitPane` 的 ChatPane props 末尾新增 `bookChapters` 与 `onOpenChatChapter`（在两个 SplitPane 实例上同样透传 `bookChapters`）。
  - `src/client/app/panes/reader.js`：`SplitWorkspace` 新增 `bookChapters: book.chapters`（含当前章）。
  - `src/client/shared/locale.js`：新增 7 对键；`test/chat-pane.test.mjs`、`test/chat-chapter.test.mjs`、`test/workspace-pane-chapters.test.mjs`、`test/arch/snapshot.json`、`client.js`（重建）。
- 原因：C3/C4 的模块已提交但未接线；旧状态行还显示标题与「运行中」；原生 `<select>` 只能选当前章当前槽；跨章 pick 会被 pane 的 `openChapters` 回退 effect 打回，必须先开章并放行一次目标章。
- 行为：
  - 状态条无条件挂 `const chatStatus = useChatContext(effectiveId, running)`（hook 顺序固定，空 id 由 hook 内部处理）；用 `h(ChatStatusBar, { data, running, labels: { steps: format('chatStatusSteps'), … } })` 替换旧 `status` 行，旧标题/「运行中」文字不再出现；当前会话标题改在下方切换行显示。
  - 会话入口：按钮「选择会话」（`chatSelectSession`）+ 当前会话标题（`title` 属性保留全文，窄栏省略号截断）+ 当前槽无会话时的 `chatNoSessions` 提示；点击打开面板。
  - 面板：pane 根 `BOX_STYLE` 加 `position:'relative'`，`ChatSessionPanel` 是根内最后一个子节点，absolute 覆盖 pane；`open/query/current/labels/contextOf/onQuery/onPick/onClose` 全部受控。搜索每次输入重算 `bookSessionGroups`，不触发网络请求。
  - 跨章 pick 顺序（严格按此）：`nextKey = `${props.bookId}|${chapter.code}`` → `setPicked` 写 `{...prev[nextKey], [row.mode]: row.sessionId}` → `setChatChapter({bookId: props.bookId, code: chapter.code, title})` → `setTargetKey(chatTargetKey(chapterTarget(...)))` → `setSlot(row.mode)` → `setSessionPanelOpen(false)`。未打开的目标章先调 `props.onOpenChatChapter`（split 用既有 `onOpenChapter`/`openTab` 把该章 PDF 开在**聊天不在的那个 pane**），同时 `pickedChapterRef` 在回退 effect 里放行这一次目标章；进入 `openChapters` 或手动切章/消费开始聊天请求后清 ref。没有开章回调时也保留 ref（聊天仍可停留在该章，不会闪回），但不会凭空生成 PDF。
  - 面板上下文：`contextOf` 只读 `Map<sessionId,{percent,text}>` ref 缓存；面板打开时对**当前会话章**的行（上限 20）用 `request('GET', chatContextQuery(id))` 拉一次，并发 ≤3，失败静默；`contextRevision` 只在有结果落地时 bump 一次，搜索/重渲染不重复请求、不轮询。`running` 点仍由行数据自带。
- 契约：
  - **additive，无破坏**：`/pdfdesk/context` 新字段、`onPick(row, chapter)` 第二参、`bookChapters`/`onOpenChatChapter` 新 props；`pane.js` 的既有 props 顺序未动（`onChatRequest` 仍在原位置），`workspace-pane-chapters` 的 1400 字符窗口断言未放宽。
  - **无新路由/端点/localStorage**：routes=114、prefix=2、localStorage=50、endpoints=97 与 HEAD 一致。
  - **locale**：zh 1509→**1516**、en 1507→**1514**（新增 `chatStatusSteps/chatStatusTokens/chatStatusCache/chatStatusContext` 与 `chatSelectSession/chatSessionSearch/chatSessionEmpty`；`close`/`running`/`mode.*` 沿用既有键）。
  - `client.js` 是重建产物，无手改。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,976,712 B（1930.4 KB）**（HEAD `c85be62` 1,943,049 B，+33,663 B）；`node --check client.js` → 0；`node --check index.js` → 0；`src\host\*.js` + `src\host\routes\*.js` **84 文件**逐个 `node --check` → 0。
  - `node scripts\arch-snapshot.mjs --write` → 0（routes=114 source=modules prefix=2 **zh=1516 en=1514** localStorage=50 endpoints=97）；复跑 `node scripts\arch-snapshot.mjs` → 0（零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - 受影响测试（全部 0）：`chat-pane` **267**、`chat-chapter` **86**、`chat-prefix` 56、`chat-create-inline` 9、`chat-status-bar` 39、`chat-session-groups` 55、`chat-session-panel` 55、`session-usage` 24、`workspace-split` 184、`workspace-pane-chapters` **59**、`session-record` 50、`theme-scope` 7、`client-modules` 9、`client-build` 16、`hook-bindings` 33、`panes-render`（PANES RENDER OK）、`side-jump` 14、`reader-presence` 17、`ink-document-scope` 26。
  - **全套 `test/*.test.mjs` 85 个**：**84 个 exit 0 + 唯一既有红** `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`，HEAD `c85be62` 基线同样红，未修）。
  - 上级 `node .dsh-scratch\check-keys.mjs` → 0（missing zh/en: none，declarations tracked: 7）、`node .dsh-scratch\check-deps.mjs` → 0（forward references: none）。
  - `git ls-files --eol`：改动文件（`client.js`、`reader.js`、`pane.js`、`split.js`、`locale.js`、3 个测试、`snapshot.json`、本文件）均 `i/lf w/lf`。
- 风险 / 未覆盖：
  - **未真机、未截图**（按指令不重启 DSH）。重启后重点手测：① 状态条数字与真实会话一致、运行中转点/2s 刷新、停止后不再轮询；② 「选择会话」打开/搜索/点行/×/Escape；③ 跨章 pick 到未打开章时 PDF 在另一 pane 打开且聊天不闪回；④ 同一章内 pick 不换章、不重置其它槽的草稿/滚动。
  - **Host 全日志成本**：状态条的 `usage/steps/tokPerSec` 每次 `GET /pdfdesk/context` 都重读整份日志；长会话 + running 轮询会放大。C3 未加缓存是刻意的（时序正确性优先），若真机卡顿再单开单元做 Host 侧缓存。
  - **跨章闪回**：`pickedChapterRef` 只放行一次；若 `onOpenChatChapter` 因布局拒绝/无 PDF 而没真正开章，聊天会继续停留在该章（不再自动回退），需要手动切章。这是「不闪回」优先的取舍。
  - **面板 O(n)**：搜索每次按键全量重分组并渲染全部行；面板未做虚拟列表，大书 + 窄 pane 需要真机看性能。
  - **窄 pane**：切换行沿用 `BAR_STYLE` flex-wrap；按钮+长标题+无会话提示在 ~300px 会换行，标题会截断，未改布局策略。
  - **SSR**：无 `bookChapters`/`sessionRecords` 时面板为空、状态条显示 0/—；首次渲染无上下文读数，均不抛错。
  - **上下文缓存**：同一 session 的百分比只在面板打开时刷新一次；再次打开会重拉当前章（≤20），其它章的行没有读数（按设计只读当前章）。
- 回退：本片未提交，由 lead 复核后整体 commit；回退时 `git revert` 该 commit 并重建 `client.js`（或 `git checkout -- client.js` 后重跑 build），locale 7 键与快照随之回退；无数据/存储迁移、无 Host 逻辑改动（Host 字段来自 `c85be62`，回退 C3 模块才需要另做）。
- **CHANGELOG 草稿**：聊天面板新增一条状态行（本轮步数/生成速度、总 token/缓存命中、上下文占用环形）和「选择会话」总面板（按章节与模式浏览、搜索、跨章切换）；切换会话时会同时打开对应章节的 PDF，不再被自动回退打回。

## T-20261211-01 · 标签页拖动排序（同 pane 内）

- 用户可感知：100% 阅读器顶部标签条与分栏任一 pane 的标签条，都可以按住标签拖动重排；拖动块半透明、目标边出现 2px 落点竖线，松手后顺序写入本地工作区，刷新/重开章节后保持。跨 pane 不搬 tab（仍用「视图」半区放置），拖到条外取消。
- 入口：
  - `src/client/features/workspace/tab-drag.js`（新增，325 行）：纯函数 `dropSlotAt(rects, clientX)` / `tabMoveTarget(shown, slot, from)`；共享 hook `useTabDrag({ items, onMove, enabled })`（返回 `rootProps` / `draggingIndex` / `dropAt` / `consumeClick`）；共享 tab 块 `TabItem`。两处标签条共用同一套逻辑与 DOM 标记（`data-tab-index` / `data-dragging` / `data-drop`）。
  - `src/client/features/workspace/layout.js`：`reduceChapter` 新增 `moveTab` action（`{ type: 'moveTab', chapter, pane, from, to }`），纯函数，无变化返回同一 chapter；`to` 是移除源之后数组里的目标下标。
  - `src/client/features/workspace/tabs.js`：`WorkspaceTabs` 改用 `useTabDrag` + `TabItem`，`onMove` 调 `dispatchWorkspace({ type: 'moveTab', chapter: key, pane: paneIndex, from, to })`；`items` 用过滤后的 `shown`，隐藏 tab 不参与槽位。
  - `src/client/features/workspace/split.js`：`PaneTabStrip` 用同一 hook/组件；`SplitWorkspace` 新增 `move` useCallback，**对称**传给两个 `SplitPane`；`SplitPane` 把 `onMove` 透传给 `PaneTabStrip`。
  - `src/client/app/theme.js`：只追加 4 条规则（`[data-dragging]` 半透明、`[data-drop="before"]` / `[data-drop="after"]` 的 `::after` 2px 竖线）；既有 `.md-workspace-tab` 规则未动。
  - 测试：`test/workspace-layout.test.mjs`（+16 条，112）、`test/workspace-split.test.mjs`（+2 条，186）、新增 `test/workspace-tab-drag.test.mjs`（149 行，40 条）。
- 原因：标签条此前只有「点击激活 / × 关闭」，多文档（本章 PDF、产物、译本、白纸、聊天）的顺序完全由打开顺序决定；用户要按自己的阅读习惯排列，且顺序必须跟工作区一起记住，不能新增存储域。
- 行为：
  - 指针在标签块上按下 → 移动 ≥4px 才进入拖动（单击、`×`、两个 `＋` 都保持原行为）；拖动中窗口级 `pointermove` 用 `[data-tab-index]` 的矩形中点算插入槽位，槽位变化才 setState；拖动激活时 `setPointerCapture` 到标签条根，松手/取消/卸载都清理监听、指针捕获与 `body.userSelect`/`cursor`。
  - 松手才 dispatch 一次 `moveTab`；拖动过程不写盘、不 notify。落点指示：被拖块 `data-dragging="true"` 半透明，目标标签在插入侧 `data-drop` 画 2px 竖线（`::after`，`pointer-events: none`，颜色 `var(--pdf-accent, var(--dsw-static-blue-600))`）。
  - 只支持同一 pane 内重排：两个 pane 各拖各的，跨 pane 仍走「视图」半区放置（未改）；拖出条外 / 槽位正好是自身两侧 = 取消，不写盘。
  - 隐藏 tab（100% 条不显示 `blank`/`chat`）：末尾槽位 = 最后一个 shown 项的存储下标 + 1，向前移动再减 1（`to = 插入位-1`）；不拿 `tabs.length` 当末尾。隐藏 tab 与可见 tab 的相对顺序由同一次 move 决定，隐藏 tab 之间互不换位。
  - active 跟随内容：被拖的是 active → `active = to`；从 active 前移到 active 后 → `active-1`；从 active 后移到 active 前 → `active+1`；否则不变。
  - 拖动结束的那一次 click 被吞（`suppressClickRef` + `window.setTimeout(…, 0)`，抄 shelf），不会误激活；`pointerdown` 命中 `×`/`＋`/标签条根外直接放弃，且不 `stopPropagation`，不破坏 `TabAddMenu` / `PaneAddMenu` 的全局关闭逻辑。
- 契约：
  - **schema 不变**：`pdfdesk:workspace` 仍是 `version: 1`，不新增 `order` 字段，顺序即 `panes[i].tabs` 数组顺序；无数据迁移、无旧数据兼容问题。
  - **无新 locale 键、无新存储键、无新路由/端点**：`arch-snapshot` 零 diff（routes=114 / source=modules / prefix=2 / zh=1516 / en=1514 / localStorage=50 / endpoints=97）。
  - `moveTab` 是 reducer 内部 action，不新增公开包接口；新 prop `onMove` 只在 split 内部，两个 `SplitPane` 实例对称传入（`workspace-pane-chapters` 的既有计数断言未放宽）。
  - `tab-drag.js` 不 import `tabs.js`/`split.js`（import 图无环），模块顶层不碰 `document`/`window`（`panes-render` 的假 React 通过）。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**1,988,478 B（1941.9 KB）**（HEAD `d957dca` 1,976,712 B，+11,766 B）；`node --check client.js` → 0；`node --check index.js` → 0。
  - `node test\workspace-layout.test.mjs` → 0（**112**）；`node test\workspace-tab-drag.test.mjs` → 0（**40**）；`node test\workspace-split.test.mjs` → 0（**186**）；`node test\workspace-chapters.test.mjs` → 0（**50**）；`node test\workspace-pane-chapters.test.mjs` → 0（**59**）；`node test\panes-render.test.mjs` → 0（PANES RENDER OK）；`node test\client-modules.test.mjs` → 0（9）；`node test\imports.test.mjs` → 0（IMPORT GRAPH OK）；`node test\hook-bindings.test.mjs` → 0（33）；`node test\theme-scope.test.mjs` → 0（7）；`node test\client-build.test.mjs` → 0（16）。
  - `node scripts\arch-snapshot.mjs` → 0（`snapshot ok (routes=114 source=modules prefix=2 zh=1516 en=1514 localStorage=50 endpoints=97)`）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
  - 全套 `test/*.test.mjs` **86 个**：**85 个 exit 0** + 唯一既有红 `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`）；HEAD `d957dca` 的 `src/client/features/sessions/create.js` 就缺 `usage: branchInfo.usage ?? null`，与 T-20261210-37 记录的基线红一致，本片未改该文件。
- 风险 / 未覆盖：
  - **未真机、未截图**（按指令不重启 DSH、不发版）。重启后重点手测：① 100% 条拖 2–3 个 tab，落点正确且刷新后顺序仍在；② 分栏左右 pane 各自拖动互不串；③ 拖动后松手不误激活，`×`/`＋` 单击仍正常；④ 拖出条外 / 切窗口后状态复位；⑤ 含隐藏 tab（白纸/聊天）的章：100% 条拖动后切分栏，顺序与存储一致。
  - **触屏/手写笔未验证**：只按鼠标口径做了 4px 阈值与 pointer capture；标签条本身仍可横向滚动，触屏长标签条上可能同时触发滚动，需真机看。
  - 拖动中不自动横向滚动长标签条（超出可视宽度时拖到边缘不会自动滚）；可先滚动再拖。
  - 隐藏 tab 的绝对存储下标可能随一次 move 平移（被拖 tab 跨过隐藏项时），但其相对可见顺序不变，未单测隐藏项绝对下标。
  - `moveTab` 对 `pane` 越界（非 0/1）直接 no-op，与其它 6 个 action 的「归一到左 pane」口径不同（按本片需求；只有两处标签条会发这个 action）。
- 回退：本片未提交，由 lead 复核后整体 commit；回退 `git revert` 该 commit 并重建 `client.js`（或 `git checkout -- client.js` 后重跑 build）。schema 未变，无数据/存储迁移需要回退。
- **CHANGELOG 草稿**：标签页支持拖动排序——在 100% 阅读器顶部标签条或分栏任一窗格的标签条上按住拖动，即可在同一窗格内重新排列；拖动时有半透明拖动块与 2px 落点竖线，松手即写入本地工作区，刷新后顺序保持。跨窗格放置仍用「视图」按钮，拖到标签条外即取消。

## T-20261211-02 · 聊天内容只显示人读信息：过滤注入 + 公式 + 轻量 Markdown + 文件卡片

- 用户可感知：聊天里不再出现整段 `<system-reminder>…</system-reminder>` 和隐藏基础会话的注入文本；AI 发来的公式按 KaTeX 排版（`$…$` 行内、`$$…$$` 独立成块）；回复里的粗体/斜体/行内代码/标题/列表/引用/代码块/表格按 Markdown 显示；`http(s)` 链接可点（新标签页打开）；`文件：[名称](<路径>)` 这类产物引用显示成「文件卡片」（PDF 徽标 + 文件名 + 打开），点一下用现有产物打开路径打开该 PDF；对不上本章产物的引用仍是普通文本，不会变成死链。
- 入口：
  - `src/client/features/chat/pane.js`：新增 `isInjectedUserMessage`（:108-120，按 `user/message` 的 `data.source.kind !== 'user'` 或 `data.id` / `data.message.id` 以 `pdfdesk-` 开头丢弃），在 `chatMessages` 的 `pushMessage`（:171-188，过滤点 :179）里调用；新增 `ChatMessageBody`（:728-751，稳定消息走富文本、流式消息保持纯文本 + `pre-wrap`）与 `openChatProduct`（:850-859，`documentOpenActions` + `dispatchWorkspace` 把命中产物按 `note` tab 打开）；消息行把 `katex` / `products` / `onOpenFile` / `openLabel` 传给 `ChatBubble`（:1428-1436）。
  - `src/client/features/reader/overlay.js`：`export` 追加 `loadKatex` / `overlayMathNode`（:389-390）。聊天复用阅读器的 KaTeX 单例（`katexLoading`、`<style id="pdfdesk-katex">`），不复制 loader；公式在客户端 `renderToString`，`trust` 保持默认 false，加载中/失败显示 LaTeX 原文。
  - 新增 `src/client/features/chat/message.js`（496 行）：纯函数 `chatFileReference` / `chatFileProduct` / `chatMessageBlocks` / `chatInlineParts` 与 React 输出 `chatMessageNodes`；不渲染图片、不渲染 raw HTML、只把 `http(s)` 变成链接。
  - `test/chat-message.test.mjs`（新增，324 行，68 checks）：过滤、公式、Markdown、文件卡片解析、安全转义、无死链。
- 原因：boss 手测聊天（C2a–C4）整体通过，但内容有三类问题：①聊天里出现大段 `<system-reminder>…</system-reminder>`；②AI 发来的数学公式原样 LaTeX；③AI 发的文件链接不可点。方向：**聊天只显示人读的信息**；文件像微信「发送文件」一样以卡片发。本片只做显示层，不改提示词/工具契约/Host。
- 行为：
  - **A 过滤**：只过滤 `user/message`。`source` 是对象且 `kind` 是字符串且 `!== 'user'` → 丢弃（DSH 把 AGENTS.md 指令作为 user 角色注入，`source.kind='agent-instructions'`）；`id` 前缀 `pdfdesk-` → 丢弃（Host 隐藏 base 会话的种子消息，`source.kind` 是 `'user'`，只能按 id 认）。**source 缺失/未知（无 `kind` 或 `kind` 非字符串）一律保留**，旧投影/扁平 fixture 不会被误删。事件窗口、历史与 Host 未改；被隐藏的行仍在窗口里，因此仍计入 `hasMore`/分页。
  - **B 公式**：稳定消息里出现 `$` 才懒加载 KaTeX（`wantsMath` → `loadKatex()`），每条消息的渲染结果用 `useMemo` 缓存；流式行保持纯文本，逐 chunk 不重排，也避免半截 Markdown 闪烁。KaTeX 未加载/失败时 `overlayMathNode` 降级为原文（`md-ov-math-source`）。行内公式 `$…$`（要求 `$` 后不是空白）；块级 `$$…$$` 支持单行与多行，输出 `data-chat-math="display"` 的块。
  - **C 轻量 Markdown**：段落/`h1–h3`/无序与有序列表/引用/围栏代码块（保留语言）/基础管道表格；行内 `**粗**`、`*斜*`、`` `code` ``、`http(s)` 自动链接与 `[文字](https://…)`。**不渲染图片**（`![图注](路径)` 只留图注）、不渲染 raw HTML（React 文本节点自动转义）；`javascript:` / `data:` / `file:` / 本地绝对路径一律不生成 `href`，`[文字](<路径>)` 只保留文字。链接统一 `target="_blank"` + `rel="noopener noreferrer"`。
  - **D 文件卡片 v1**：识别 canonical `文件：[name](<path>)`（尖括号可带空格）与兜底 `产物/…`、`` `章号/名称.pdf` ``、裸路径行。解析出的 name 必须命中**本章产物白名单**（chat pane 已有的 `products`，即本章产物 PDF；按 name / stem / 路径 basename 匹配）才渲染卡片；卡片显示 PDF 徽标 + 文件名 + 「打开」（复用既有 locale 键 `artifactOpen`，**未新增 locale 键**）。点击只把命中后的 `{ name }` 交给 `documentOpenActions` → `dispatchWorkspace`，按现有 `note` tab 路径打开；模型给的路径不会进入打开/揭示接口。未命中 → 转义后的普通文本，不做可点链接。
- 契约：
  - **无新 locale 键、无新存储键、无新路由/端点、无新 ChatPane props、未改 Host/`workspace/*`/`sessions/*`**。`arch-snapshot` 零 diff（routes=114 / source=modules / prefix=2 / zh=1516 / en=1514 / localStorage=50 / endpoints=97）。新模块只 import `shared/react.js` 与 `reader/overlay.js`，无环。
  - `chatMessages` 的返回视图仍是 `{ messages, streaming, hasMore }` 三个键（既有断言未放宽）。
- 验证（仓库根目录，实跑）：
  - `node scripts\build-client.mjs --out client.js` → 0，**2,008,882 B（1961.8 KB）**（HEAD `d848f41` 1,988,478 B，+20,404 B）；`node --check client.js` → 0；`node --check index.js` → 0；`src\host\*.js` + `src\host\routes\*.js` 逐个 `node --check` → 0。
  - `node test\client-build.test.mjs` → 0（16）。
  - 新增 `node test\chat-message.test.mjs` → 0（**68** checks）。
  - 受影响测试（全部 0）：`chat-pane` **267**、`chat-chapter` 86、`chat-prefix` 56、`chat-session-groups` 55、`chat-session-panel` 55、`workspace-split` 186、`workspace-pane-chapters` 59、`panes-render`（7 PASS）、`imports`（5 PASS）、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7。
  - 全套 `test/*.test.mjs` **87 个**：**86 个 exit 0** + 唯一既有红 `prefix-confirm.test.mjs`（`the client forwards the token total to the modal`；HEAD `d848f41` 的 `src/client/features/sessions/create.js` 就缺 `usage: branchInfo.usage ?? null`，与 T-20261211-01 / T-20261210-37 记录的同一条基线红一致，本片未改该文件）。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=114 source=modules prefix=2 zh=1516 en=1514 localStorage=50 endpoints=97`）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）。
- 风险 / 未覆盖：
  - **未真机、未重启 DSH**（按指令）。重启后重点手测：① 打开带 AGENTS.md 注入的会话，确认不再出现 `<system-reminder>` 气泡；② 让 AI 发一条带 `$…$` / `$$…$$` 的回复；③ 让 AI 用 `article_pdf` 交付，确认「文件：」行变成卡片、点击能打开该 PDF；④ 点一条 `https` 链接确认新标签页打开；⑤ 发一条含 `<script>` 的文本确认原样显示。
  - **文件卡片只覆盖本章产物 PDF**：chat pane 只拿到 `products`（PDF 列表），没有 artifacts 全量列表；`.md` / office 等非 PDF 产物仍按普通文本显示。这是本片「不新增 ChatPane props / 不碰 `workspace/*`」的取舍，v2 可再补。
  - **跨章会话的文件卡片**：卡片按该会话所在章的 layout 打开；若聊天已切到另一章、而屏幕上显示的是工作区章，`note` tab 落在那一章的布局里，当前分栏不会自动切过去（沿用 `documentOpenActions` 的既有语义）。
  - **公式误判**：正文里成对的 `$…$`（如「$5 到 $10」）可能被当成公式；KaTeX `throwOnError:false` 不会抛错，最坏是原文显示异常。用户消息也按同一规则渲染。
  - **流式期间**：只显示纯文本；若回合被中断且没有最终消息，该行不会补做富文本（正常结算会由最终 durable 消息替换）。
  - **过滤只在显示层**：被过滤的行仍留在会话历史/窗口里；若未来 DSH 用新的 `source.kind` 或不再写 `pdfdesk-` 前缀，需要同步过滤器。
  - 工作树里出现未跟踪的 `vendor/chat/assistant.png`（本次改动未引用、非本片产物），lead 提交时请勿误带。
- 回退：本片未提交，由 lead 复核后整体 commit；回退时 `git revert` 该 commit 并重建 `client.js`。无 schema/存储迁移、无 Host 改动。
- **CHANGELOG 草稿**：聊天内容只显示人读的信息——内部注入的提示文本不再显示成用户消息；数学公式按 KaTeX 排版；回复支持粗体、代码、列表、引用、表格等轻量 Markdown，`http(s)` 链接可点；AI 交付的产物以文件卡片显示，点一下即可打开。

## T-20261211-03 · HTML S1：自包含渲染器（markdown-it + KaTeX）与打印/预览链路

- 用户可感知：产物的「打印」预览不再依赖网络；表格、callout、公式、文首目录、答案/提示折叠都保留，打印时自动展开折叠；公式密集页变大但仍可离线打开。
- 入口：`POST /pdfdesk/print-page`（`src/host/routes/chapter.js`）→ `printPageHtml`（`src/host/print.js`）→ 新模块 `src/host/html-render.js`（`renderMarkdownHtml` / `renderMarkdownFragment`）。vendor 新增 `markdown-it/markdown-it.min.js` 14.3.3（MIT，125,847 B）+ LICENSE + README（sha384），KaTeX 复用 `vendor/katex` 0.19.1。
- 原因：旧打印页是手写浅解析器 + CDN KaTeX 0.16.11（离线公式必失效），覆盖不了现有笔记的表格/callout/题框/公式/TOC；HTML 要成为屏幕主产物，先升级现有预览链路。
- 实现口径：VM（`vm.runInContext` + `sandbox.self`）加载两个 UMD，避免 `type:module` 下 `this===undefined`（不是 DOM 问题）；`html:false`，raw HTML 全转义；KaTeX 在 Host 静态 `renderToString`，只内联实际用到的 woff2；图片仅本地、data URL（单张 ≤2MB、合计 ≤16MB，超限降级 alt+提示）；`$|G|$` 表格单元格的 `|` 先保护；callout 形如 `> [!答案]-`/`> [!提示]-`（`-` 收起），handout 的 `stmt/prf/note/aside` 别名复用 callout，不新造语法；固定 `beforeprint/afterprint` 脚本展开/还原 details；文首 `<details open>` TOC（h1–h4、重复 slug `-2`、缺失锚点降级文字）。
- 契约：路由/请求/响应 `{ok,title,html}` 一字不变；无新路由/端点/locale/存储键；`print.js` 旧 `markdownToHtml` 保留并标 deprecated（S2 再清）；`chapter.js` 仅 3 行接线（await + assetDir）。
- 验证：`node test/html-render.test.mjs` 63 条 → 0（含 2 条 route 端到端、3 个真实产物抽样）；arch 零 diff（routes=114 / zh=1516 / en=1514 / localStorage=50 / endpoints=97）；`check-routes` 0；tools 13、handout-format 8、notes-callout 82、chapter-prefix 48、model-choice 27 均 0；本机 79 个真实 `.md` 产物 0 失败、0 http(s) 引用，总 1.99s。
- 风险/未覆盖：公式密集页 0.7–2.1MB（低于 spec 8–16MB 上限，超出 400KB 软目标，需 S2 做公式/字体优化）；页眉页脚只能由打印对话框控制；未真机截图；S1 仍走现有打印入口（未加 HTML tab）。
- **CHANGELOG 草稿**：Markdown 产物现在可以离线预览/打印为标准 HTML：表格、公式、笔记卡片、答案折叠与文首目录都会保留，打印时自动展开；不再依赖网络字体。

## T-20261211-04 · 分栏/右栏工具条浮层贴盒下方 + 分栏标签拖动回归修复

- 用户可感知：分栏工具条与右侧栏的「阅读/翻译/撤销/显示」浮层不再横跨整条工具条，改为贴在所点盒子下方、宽度随内容；窄 pane 自动左移/换行。分栏 pane 的标签拖动从「只有落点指示」恢复为松手生效。
- 入口：`src/client/features/reader/side.js`（`groupPopoverStyle`、`groupBox` onClick、popover inline style）、`src/client/features/workspace/split.js`（`PaneTabStrip` 的 `index`/`onMove` 接线）、`src/client/app/theme.js`（`.md-side-popover` base 改为 `left:0; right:auto; max-width:100%` 作为 fallback）。
- 原因：boss 2026-12-11 08:2x 截图「不用搞一场条，在盒子底下就可以了」；同批实测标签拖动有指示无效果，根因是 `PaneTabStrip` 少了 `index` prop 且 `SplitPane` 重复绑定 pane 索引 → dispatch `pane:undefined` 被 reducer 拒绝。
- 实现口径：锚点用 `box.offsetLeft/offsetWidth` 与 `row.clientWidth`（不用 `window.innerWidth`），`left` 夹取、`maxWidth` 跟随行宽，inline style 覆盖 CSS；`PaneTabStrip` 收 `index`，`onMove` 直接透传 `SplitWorkspace` 的 `move(index, from, to)`。
- 契约：无新 locale/存储键/路由；`aria-expanded`/`role=group`/外部点击/Escape 关闭不变；`theme.js` 仅 base 规则与注释。
- 验证：`workspace-split` 191 → 0、`workspace-pane-chapters` 59 → 0、`workspace-tab-drag` 40 → 0（修正钉住双绑 bug 的旧断言）、`panes-render` 7、`hook-bindings` 33、`theme-scope` 7、`client-modules` 9、`imports` 5 均 0。
- 风险/未覆盖：未真机截图；窗口 resize 不追踪锚点；顶行换行时浮层落在整行下方（水平仍对齐盒子）；标签拖动仍只在同 pane 内。
- **CHANGELOG 草稿**：分栏与右侧栏的工具浮层改为贴在所点按钮下方，窄窗格自动避让；修复分栏窗格标签拖动后顺序不生效的问题。

## T-20261211-05 · 聊天 chrome：模型自绘下拉 + 状态条置底 + 新建右下 + 消息区可拖拽 + AI 头像

- 用户可感知：模型选择改为与深浅色一致的自绘弹层（深色不再白底浅字、浅色文字更清楚，当前项打勾）；「步数 · tok/s / 总 tok · 缓存命中 / 环形占用」移到输入框下方左侧；「新建<模式>会话 / 另起」在底部右端；消息区有上下 1px 细线，拖动下边线可调整消息区与输入区比例；AI 消息换成 boss 提供的圆头像，用户头像不变。
- 入口：`src/client/features/chat/pane.js`（`ChatModelChip`、`chatModelMenuRows`、`chatLogBounds`、`chatLogDragHeight`、`ChatAvatar`、composer 底部行）、`src/client/app/theme.js`（`.md-chat-model-*`、`.md-chat-log-resize`）、`src/host/routes/pdf.js`（`vendorContentType` 增加 `chat/*.png` → `image/png`）、`vendor/chat/assistant.png`（128×128，33,491 B）。
- 原因：boss 2026-12-11 08:1x–08:3x 两轮截图反馈：原生 `<select>` 弹层在深色下白底浅字、浅色下文字发淡；状态条/新建按钮位置；消息区需要清晰边界且可拖拽；AI 头像。
- 实现口径：模型菜单 portal 到最近 `.md-reader`（避开 pane `overflow:hidden`），向上开、外部 pointerdown/Escape/scroll/resize 关闭、监听清理；值仍只经 `props.onChooseSessionModel` 写回，无 localStorage 直写。状态条移到 composer 底部行左侧，动作按钮 `margin-left:auto` 到右端，动作条件/disabled 原样。消息区 `.md-chat-log` 上下 `1px var(--pdf-border)`，下边 8px 透明热区（视觉 1px）、`row-resize`、指针捕获、拖动期 `body.userSelect:none`、夹取 `80 … 容器高−140`，高度只存本地 state，无新存储键。头像 assistant 用 `<img src="/pdfdesk/vendor/chat/assistant.png">` 20px 圆、`object-fit:cover`，user 保持纯色圆。
- 契约：无新 locale 键（复用 `chatModel`/`artifactOpen` 等）、无新 localStorage 键、路由表不变（仅 vendor MIME 白名单 +1 行）；arch 零 diff（routes=114 / zh=1516 / en=1514 / localStorage=50 / endpoints=97）。
- 验证：`chat-pane` 267、`chat-chapter` 86、`chat-prefix` 56、`chat-message` 68、`chat-chrome` 43（新）、`chat-status-bar` 39、`chat-session-groups` 55、`chat-session-panel` 55、`workspace-split` 191、`panes-render` 7、`client-modules` 9、`imports` 5、`hook-bindings` 33、`theme-scope` 7 均 0；重建 `client.js` 2,022,296 B（1974.9 KB），`client-build` 16 → 0。
- 风险/未覆盖：未真机点开菜单/拖动；拖到极值（composer 保底 140px）时 textarea 手动拉高可能挤压；消息区高度不持久化；窗口变矮不自动重夹。
- **CHANGELOG 草稿**：聊天：模型选择改为自绘弹层，深浅色都清楚；状态条移到底部，新建/另起放到右下；消息区加上下细线，拖动下边线可调整消息区与输入区比例；AI 消息使用新头像，用户头像不变。

## T-20261211-06 · 聊天三处界面返修：模型菜单 portal、消息区留白、AI 头像放大微圆角

- 用户可感知：分栏聊天里点「模型」chip 能正常弹出菜单（向上展开、窄窗自动夹取、超高可滚动）；消息区上下 1px 线与首/末条消息之间留 10px；AI 头像从 20px 全圆改为 **39px 微圆角（8px，与单行气泡同高；09:5x boss 追加放大）**，用户头像仍 20px 纯色圆。
- 入口：`src/client/features/chat/pane.js`（`ChatModelChip`、`LOG_STYLE`、`AVATAR_ASSISTANT_STYLE`）、`src/client/app/theme.js`（`.md-chat-model-menu` 的 fixed/z-index/token 重声明）。
- 原因：boss 2026-12-11 09:2x 手测——①模型 chip 点击无菜单：聊天只在分栏，外层是 `.md-reader-area`，**没有 `.md-reader` 祖先**，旧 `closest('.md-reader')` portal 目标恒 null；②消息区两条 hairline 紧贴气泡；③头像太小且圆角过大。
- 实现口径：菜单 `createPortal(..., document.body)` + inline `position:fixed`，`left` 夹取 `8..innerWidth-288`、`bottom = innerHeight - chip.top + 4`、`maxHeight = max(120, chip.top-12)`，保留外部 pointerdown/Escape/scroll/resize 关闭与 focus 回 chip；theme 给 `.md-chat-model-menu` 补 `position:fixed; z-index:90` 并在该规则内重声明 body portal 需要的 `--pdf-*` token（同 `.md-color-pop` 先例）。消息区 `LOG_STYLE` 加 `padding:10px 2px`，拖拽热区/夹取不变。头像 assistant **39px/8px**（初版 28px/6px，09:5x 按「与一句话气泡同高」放大） + `object-fit:cover`，user 不动。
- 契约：无新 locale/存储键/路由/端点；菜单 DOM 位置从 reader 内改为 body 直挂，class/行逻辑/aria 不变。
- 验证：`chat-pane` **268**（+1 body portal 断言）、`chat-chrome` **48**（+5）、chat-message 68、chat-chapter 86、chat-prefix 56、chat-status-bar 39、chat-session-groups 55、chat-session-panel 55、panes-render OK、theme-scope 7、imports OK、client-modules 9、hook-bindings 33 全部 exit 0；arch 零 diff；重建 `client.js` **2,023,120 B（1975.7 KB）**，`client-build` 16 → 0。
- 风险/未覆盖：真机未点开菜单/未拖热区；菜单在极窄窗口（<288px）仍按 8px 左边距；`maxHeight` 是打开瞬间的高度，窗口在打开期间变矮不重算（resize 会直接关闭）。
- **CHANGELOG 草稿**：修复聊天分栏三处界面问题：模型选择菜单在分栏中不弹出（改为浮于页面、向上展开并自动适配窗口）、消息区上下边线与首尾消息贴得过紧、AI 头像过小且圆角过大（改为 39px 微圆角，与单行气泡同高；用户头像不变）。

## T-20261211-07 · HTML S2a（Host）：`.html` 可见 + 懒生成路由 + 备份

- 用户可感知：产物列表出现 `.html`（`HTML` 徽标）；首次打开有 `.md` 源的产物时，Host 生成自包含 `.html`（样式/公式字体/图片全内嵌、无网络），可离线看/打印；旧产物不批量转换，打开才生成；手写的同名 `.html` 不会被覆盖；`.html` 随迁移包一起备份。
- 入口：`src/host/routes/artifacts.js` 新增 `GET /pdfdesk/artifact-html?book&code&name`（`renderArtifactHtml` / `htmlNameOf` / `readHtmlMeta` / `writeAtomic` / `sendHtmlDocument`）；`src/host/artifacts.js`（`MAX_ARTIFACT_BYTES=16MB`、`kindOf` html、`VISIBLE_EXTENSIONS`、`artifactFilePath`、`readArtifactText` 全量读）；`src/host/routes/chapter.js` print-page 改全量读；`src/host/backup.js` 收 `.html`+`.html.meta.json`；`stores/products.js` `productFileKind` html；`trace-products.js` 词表。
- 实现口径：HTML 以**字节**返回（`text/html; charset=utf-8`、`cache-control:no-store`、CSP `default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'`），不走 `/artifact` 的 512KB JSON 截断；懒生成 `<stem>.html` + `<stem>.html.meta.json`（`{format:1, source:{size,mtimeMs}, renderer:1, generatedAt}`），md 源 size/mtime 变化才重渲，**无 meta 的同名 html = 用户文件，不覆盖**；md 已删则继续返回既有 html（orphan）；源支持 `.md` 优先、`.markdown` 兜底；16MB 上限（md/既有 html/渲染结果任一超限 413）；原子 temp+rename 写，meta 写失败回删本次生成的 html。
- 契约：新增 1 条只读路由（arch routes **114→115**，endpoints 仍 97）；`/artifact`、`/artifact/reveal`、`/trash-artifact` 形状不变；`products.json` schema/版本不变；新增本地 sidecar `.html.meta.json`（不是存储键、不进 locale）。
- 验证：`artifact-html` **48**、`html-render` 63、`migration-backup` 47、`products` 31、`stores` 111、`trace-products` 13、`shelf-tree` 68、`check-routes` 0；arch `--write` 后 `routes=115 zh=1516 en=1514 localStorage=50 endpoints=97`。
- 风险/未覆盖：并发两次请求可能各渲一次（原子 rename 保证不坏文件，最后写者胜）；生成物被用户手改后再改 md 会重渲覆盖；`trash-artifact` 既有缺口（无同源校验、无视自定义 `artifactDir`）未在本片修；print-page 对 >16MB md 从静默截断变为 413。
- **CHANGELOG 草稿**：产物现在支持 HTML——章节里的 `.md` 笔记可以按需生成自包含 `.html`（样式、公式字体、图片全部内嵌，离线可看可打印），旧 `.md` 打开时才生成，不会改动原文件；手写的 `.html` 不会被覆盖；HTML 会随备份一起迁移（含生成标记），单个产物上限 16MB。

## T-20261211-08 · HTML S2b（客户端）：产物行 HTML 优先 + 分栏 `html` tab

- 用户可感知：有 `.md` 源的产物行主点击/「打开」直接进入 HTML 屏幕版（首次打开触发 Host 懒生成），不再先开 PDF 或文本预览；HTML 在分栏里以独立页签显示（iframe，非活动/关闭即卸载），可读可打印；没有 `.md` 的纯 PDF/图片产物行为不变；生成出的 `.html` 可单独移入回收站，删除后页签自动关闭。
- 入口：`src/client/features/artifacts/artifacts.js`（`productRank` html0/text1/pdf2/other3、`productsOf` 的 `generatedHtmlOf` 合成名、`canDelete` 放行 html、`revealTargetOf` 回退真实文件）；`features/artifacts/panel.js`（`openArtifact` html 分支 → `documentOpenActions` 放 `{kind:'html'}` + `openReader`）；`features/workspace/layout.js`（`TAB_KINDS`/`NAMED_KINDS` +html、`layoutTabTarget` 返回 null、`closeDocumentTabActions` 认 html、`WORKSPACE_VERSION` 仍 1）；`tabs.js`（`tabLabel` 剥 `.html`）；`split.js`（html iframe 分支，`sandbox="allow-scripts allow-modals"`，无 `allow-same-origin`）；`shared/api.js`（`artifactHtmlUrl`）。
- 实现口径：**bootstrap**——列表里还没有 `.html` 时，有 `.md`/`.markdown` 源的产物 `primary` 合成为 `<stem>.html`（描述符不进 `files`，徽标/大小/删除菜单仍只认真实文件），首次 iframe 请求即触发 Host 生成；生成后刷新列表出现真实 HTML 徽标。单栏（100%）继续隐藏 html tab（与 blank/chat 同策略），从产物打开会切分栏放进焦点 pane。
- 契约：`pdfdesk:workspace` 新增 `html` tab kind，**version 仍 1**（旧客户端只丢 html tab，不清空布局）；无新 locale 键、无 storage 键、无 Host/theme 改动。
- 验证：`html-tab` **59**、`artifact-source-session` 19、`workspace-layout` 120、`workspace-split` 195、`workspace-chapters` 52、`workspace-pane-chapters` 63、`workspace-tab-drag` 40、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；重建 `client.js` **2,025,577 B（1978.1 KB）**，`client-build` 16 → 0；全套 **91 个 test：90 绿 + 唯一既有红 `prefix-confirm`**。
- 风险/未覆盖：未真机点开 iframe（加载/打印/尺寸待手测）；旧客户端读到 `html` tab 只丢该 tab；`artifactHtmlUrl` 硬编码 `/pdfdesk` 前缀（与现有路由一致）；`.markdown` 源由 S2a 的兜底支持。
- **CHANGELOG 草稿**：产物现在优先以 HTML 屏幕版打开——点一行即可在分栏里阅读/打印排版好的页面（含公式、表格、折叠答案），不再先开 PDF；没有 Markdown 源的产物保持原样；生成出的 HTML 可单独删除，删除后页签自动关闭。

## T-20261211-09 · HTML S3a：习题/讲义屏幕卡片 + 答案折叠（含裸引导词块级折叠）

- 用户可感知：HTML 习题/讲义里，`**题./题目/题位**` 开头的段落显示为题目卡片；`**解./答/答案/分析/证明/提示/讨论**` 开头的段落变为**默认收起**的折叠答案（summary 保留原引导词），打印时自动展开；单独成段的 `**证明**` 会把它后面的正文/公式一起折叠，直到下一个题/标题/分隔线；题号标题保持原文、不自动编号。
- 入口：`src/host/html-render.js`（新 core rule `pdfdesk_exercise`、`renderExercise*`、`DOCUMENT_CSS` 的 `pdfdesk-ex` 卡与打印规则）；`src/host/routes/artifacts.js`（`HTML_RENDERER_VERSION` 1→2；`readHtmlMeta` 保留 renderer；`artifact-html` 过期判定：有 meta 但 renderer 旧 → 重渲，**无 meta 的用户 html 仍不覆盖**）。
- 原因：真实习题库 0 个 `> [!…]` callout（48 个 callout 文件全是笔记/导读），习题是「标题题号 + 粗体引导词」；S3 要给这种形状做屏幕卡片/折叠/打印，且不能改 PDF 契约。
- 实现口径：markdown-it 的 inline 是扁平 `strong_open/close`，按「首个非空 child 是 strong_open」识别；块级折叠直接改 token 流（自定义 `pdfdesk_ex_details_open/close` + renderer rules，不用正则拼 HTML、不新增 script）；边界为 h1–h4、`hr`、下一个 stem/sol 引导段或文末；嵌套容器内裸 lead 本轮不二次折叠；裸 lead 后无正文时保留普通粗体行，不生成空 details。
- 契约：不改 Markdown 契约/提示词/工具/PDF 版式/路由/locale；sidecar 格式不变，仅 renderer 版本 1→2（旧 sidecar 视为过期，下次打开重写一次 html）。
- 验证：`html-render` **81**、`artifact-html` **50**、`notes-callout` 82、`article-exercise-default` 36、`handout-format` 8、`html-tab` 59、`check-routes` 0、`arch-snapshot` 零 diff 均 0；真实抽样：袁荣05 38 卡/38 折叠、代数学基础习题一 1 卡/7 折叠全部非空、Serre c06 8 折叠全非空（裸证明最大 fold 47KB、不跨标题/hr）。
- 风险/未覆盖：折叠是段落/块级混合语义，嵌套在引用/列表深处的裸 lead 不二次折叠；页眉页脚仍由浏览器打印对话框控制；未真机目测；公式密集页 0.5–1.8MB。
- **CHANGELOG 草稿**：「HTML 习题版式：习题页的「题./解.」引导段现在显示为题目卡片与可折叠答案（默认收起，打印自动展开）；单独成段的「证明./解.」会连同后面的正文与公式一起折叠，下一题/标题不会被卷入；升级后旧的 HTML 产物会自动按新版式重新生成。」

## T-20261211-10 · 分栏 pane「＋」里的 AI 聊天改为在本侧打开

- 用户可感知：分栏任一 PDF 标签条的「＋」→「AI 聊天」现在在**点了 ＋ 的这一栏**打开聊天（原 PDF 留作同条标签、另一栏不动）；整页阅读器的「开始聊天」行为不变（当前文档左、聊天右）。
- 入口：`src/client/features/workspace/split.js` 的 `startChat(index)`：`placeTabActions(..., index)`（原 `other = index===0?1:0`）；`chatActive` 隐藏逻辑、`chatRequest` 链、聊天章 `chatChapterOf(chapter,index,…)` 不变。`layout.js` `placeTabActions` 未改（同 pane 已有 chat 会自动激活、另一 pane 有则移入）。
- 原因：boss 2026-12-11 10:2x「＋里的 AI 聊天太反人类，取消另一侧生成、改本侧」。
- 契约：无 locale/存储/路由/事件变化；`pdfdesk:workspace` 布局语义不变。
- 验证：`workspace-pane-chapters` **66**、`workspace-split` 205、`workspace-chapters` 52、`workspace-layout` 120、`workspace-tab-drag` 40、`chat-chapter` 86、`chat-pane` 279、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33 均 0。
- 风险/未覆盖：聊天与 PDF 同 pane 时退出分栏的 `exitTargetOf` 只看活动 tab（chat 被跳过），可能交回另一栏或 null（本次未改，属独立契约，建议后续单独评估）；窄 pane 中 PDF 标签退居 chat 之后；真机未验。
- **CHANGELOG 草稿**：分栏每个 PDF 标签条的「＋」菜单里，点「AI 聊天」会在当前这一栏打开聊天、与正在读的 PDF 并排，不再跳到另一栏；整页阅读器的「开始聊天」行为不变。

## T-20261211-11 · HTML S4a：聊天目标列 HTML 产物

- 用户可感知：聊天「参照产物」下拉现在列出本章 HTML 产物（没有 `.html` 文件时由 Markdown 自动生成），不再只有 PDF；每个产物只出现一项（有 HTML 用 HTML、纯 PDF 才显示 PDF）；提问会带「本次对话请专注于：<stem>」；AI 回复里的 HTML 文件卡片点击会打开 HTML 页签。
- 入口：`src/client/features/workspace/split.js`（新纯函数 `chatProducts(entry)`：按 stem 折叠、真实 html 优先、md/markdown 合成 `<stem>.html`、否则 pdf；`SplitWorkspace` 新增 `chatProducts` 传给 SplitPane，ChatPane 的 `products` 改传它，`productsFor` 返回它；**`productPdfs` 保持 PDF-only**，`＋` 菜单仍只列 PDF）；`src/client/features/chat/pane.js`（`chatTargetsOf` 补 html tab/product、`chatTargetKey` 对 html 取 name、`chatTargetLabel` 剥 `.html`、`chatPromptText` 放行 html、`openChatProduct` 按 html 开后者的 tab）；`src/client/shared/locale.js` 仅改值 `chatTarget`（zh「参照产物」/ en「Reference」）。
- 原因：S2 后产物列表含 `kind:'html'`，但 `productPdfs` 只收 `.pdf`，聊天目标永远看不到 HTML。
- 契约：无新路由/存储/事件/locale 键；新增 `chatProducts`/`chatTargetLabel` 导出与 SplitPane 内部 prop `chatProducts`；本地 `.html` 首次打开仍由 Host `artifact-html` 懒生成。
- 验证：`chat-pane` **279**、`workspace-split` **205**、`chat-chapter` 86、`chat-message` 68、`chat-prefix` 56、`workspace-pane-chapters` 66、`workspace-layout` 120、`workspace-chapters` 52、`html-tab` 59、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；重建 `client.js` **2,027,623 B（1980.1 KB）**，`client-build` 16 → 0；arch 零 diff（locale 只改值）。
- 风险/未覆盖：生成型 HTML 首次打开依赖 Host 懒生成；同 stem 的旧 PDF tab 先出现时保留 PDF；真机 iframe/下拉未手测。
- **CHANGELOG 草稿**：聊天「参照产物」现在包含本章生成的 HTML（没有 HTML 时由 Markdown 自动生成），每个产物只保留一项（HTML 优先，纯 PDF 才显示 PDF）；提问会自动注明所参照的产物；AI 回复中的产物文件卡片可直接打开对应 HTML 页签。

## T-20261211-12 · HTML S4b：链接 v1 只留笔记内自跳 + heading slug 唯一化

- 用户可感知：HTML 笔记页里只有「本笔记内 `#标题`」跳转可点；http(s)、相对、`mailto:`、`data:`、`javascript:` 链接只显示文字，分栏 iframe 不会再被链接点坏；同名标题的锚点不再互相覆盖（`x`、`x-2`、`x-2-2`），目录跳转更稳。
- 入口：`src/host/html-render.js`（新增 `uniqueSlug`；`renderHeadingOpen` 用它并改 `pdfdesk.slugs` 为 Set；`finalizeLinks` 扩为全部 `<a href="…">` 按 v1 口径处理；`buildToc` 过滤标题内 link；`renderMarkdownFragment` 先拼 TOC 再统一 finalize）。
- 原因：分栏 html tab 的 iframe sandbox 无 `allow-same-origin/popups`，任何非 `#id` 的 `<a href>` 点击都会把 iframe 自身导航走；旧 slug 只按 base 计数，第三个同名会撞。
- 契约：HTML 链接 v1 = 仅笔记内自跳（`#heading-id`）；Markdown 源、路由、locale、客户端、iframe sandbox、callout/exercise/打印脚本均未改；TOC 标题内的链接降为文字（避免 `<a>` 嵌套）。
- 验证：`html-render` **92**、`artifact-html` 50、`html-tab` 59、`notes-callout` 82、`article-exercise-default` 36、`handout-format` 8、`check-routes` 0、`arch-snapshot` 零 diff 均 0；真实样本（Serre 6.1 笔记、袁荣/代数习题）无 `<a href="非#">`。
- 风险/未覆盖：外链 v1 有意不可点；正则只认双引号属性（markdown-it 固定双引号）；未构建、未手测。
- **CHANGELOG 草稿**：HTML 笔记页只保留笔记内跳转，外链与相对链接显示为文字，分栏预览不会再被链接点坏；同名标题的锚点唯一，目录跳转更稳。

## T-20261211-14 · 聊天 AI 头像按模式切换

- 用户可感知：聊天里的 AI 头像跟当前模式换图——`会话`（general）、`答疑`（qa）、`习题`（exercise）各一张；`导读/提取` 暂用旧通用头像；用户头像仍是 20px 纯色圆，不变。
- 入口：`src/client/features/chat/pane.js`（`CHAT_AVATAR_SOURCES`、`chatAvatarSrc(mode)`、`ChatAvatar` 增加 `mode`、`ChatBubble` 透传、消息列表与前缀占位都传 `mode: activeSlot`）；资产 `vendor/chat/{general,qa,exercise}.png`（160×160，boss 指定 2=习题/3=答疑/4=会话；旧 `assistant.png` 保留兜底）。
- 原因：boss 2026-12-11 11:3x 指定按模式区分 AI 角色头像。
- 契约：无新 locale/路由/存储/schema；`/pdfdesk/vendor/chat/*.png` 沿用既有 `chat/*.png` MIME；头像 39px/8px 圆角/`object-fit:cover` 不变。
- 验证：`chat-pane` **293**、`chat-chrome` **57**、`chat-message` 68、`chat-chapter` 86、`chat-prefix` 56、`chat-status-bar` 39、`chat-session-groups` 55、`chat-session-panel` 55、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；重建 `client.js` **2,028,178 B（1980.6 KB）**，`client-build` 16 → 0；arch 零 diff。
- 风险/未覆盖：未真机截图；`guide/extract` 旧槽暂用旧头像（删改留给聊天槽位收敛片）；旧会话按当前模式显示头像（不记录每条消息创建时的模式）。
- **CHANGELOG 草稿**：聊天里的 AI 头像现在会跟着当前模式换：会话、答疑、习题各有一张自己的头像，导读/提取暂用原头像。

## T-20261211-13 · P4a：ChapterSource 解析器 + source store（只读契约）

- 用户可感知：无 UI 变化；为「按地址记笔记」打底——章文本/OCR 可解析出节、定理（定义/例/习题）、证明、证明步的稳定地址，后续地址 chip/跳转与卡片身份都用它。
- 入口：新增 `src/host/chapter-source.js`（`parseChapterSource`/`buildSourceRecord`、`THEOREM_KINDS`、ID 规则、降级）；新增 `src/host/stores/source.js`（`<库根>/.pdfdesk/source/<书>/<章>.json`、`format:1`、原子写、坏文件读空）；`stores/registry.js` 登记 `source`；`docs/EXTENDING.md` 存储域表。
- 原因：笔记工作流要求「书/章/定理/证明步」稳定地址，且 boss 拍板先做 P4 完整地址空间；本片只做纯解析 + 存储，不触发 OCR/PyMuPDF、不加路由/客户端。
- 实现口径：输入为**已存在的** `text.md`/`ocr.md` 文本（`## 第 N 页` 分页），provider `text|ocr`；节/定理/证明/步的确定性 ID（`s-<number>`、`thm-<kind>-<number>`、`proof-<theoremId>`、`step-<theoremId>-<n>`，无号/重号用 section/page 前缀去重）；图/表 v1 只留页级字段；`labelLoss`/warnings 记录字体丢字与降级；同输入重复解析不重编号。
- 契约：扩 P0 `SourceRecord`（sections/theorems/proofs/proofSteps/figures/tables + quality），**已获 boss 批准**；新增存储域 `source`（不是 localStorage 键）；无新路由/端点；不写 `cache/`（避免 `clearSharedPrefixCache` 清掉）。
- 验证：`chapter-source` **117**、`stores` **114**、`chapter-prefix` 48、`chapter-index` 10、`check-routes` 0、`arch-snapshot` 零 diff（routes=115 zh=1516 en=1514 localStorage=50 endpoints=97）均 0。
- 风险/未覆盖：扫描件只在 OCR 成功且质量可用时解析（P4a 不新跑 OCR）；字体丢字章可能只靠编号/页；多栏、跨页、图表 bbox 仍降级；人工校正 v1 不做。
- **CHANGELOG 草稿**：内部准备：章节现在可以被解析成「节/定理/定义/例/习题/证明/证明步」的稳定地址（暂无可视入口），为后续按地址记笔记、跳转与复习打底。

## T-20261211-15 · 聊天「另起」回模式行 + 发送后的生成中计时气泡

- 用户可感知：「另起」出现在模式/模型/工作区同一行末位（当前槽已有会话时），点它开新会话；发送消息后列表末尾出现临时 assistant 气泡「当前正在生成，已用时：N 秒」，每秒更新；**第一条 AI 流式/消息到达即被替换**；出错/停止/切模式/切章/切会话/关闭面板即消失。
- 入口：`src/client/features/chat/pane.js`（`pendingSince`/`pendingElapsed`/`clearPending`、`chatPendingBaseline`/`chatPendingReplaced`/`chatPendingSeconds`/`ChatPendingBubble`、`sendDraft`、`stopRun`、`slotSwitch` 末位）；`src/client/shared/locale.js` 新增 `chatGeneratingElapsed`（zh/en 各 1）。
- 原因：boss 2026-12-11 11:5x——「另起」应和功能键同排；等待首条回答要有可见反馈。
- 契约：新增 1 个 locale key（zh 1517 / en 1515）；无存储/路由/事件/schema 变化；临时气泡不进会话历史、不落存储。
- 验证：`chat-pane` **318**、`chat-chrome` **59**、`chat-message` 68、`chat-chapter` 86、`chat-prefix` 56、`chat-status-bar` 39、`chat-session-groups` 55、`chat-session-panel` 55、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；重建 `client.js` **2,032,384 B（1984.8 KB）**，`client-build` 16 → 0；arch `routes=116 zh=1517 en=1515` 已 `--write`。
- 风险/未覆盖：1s 粒度、首帧 0 秒；agent 运行期错误且整轮无 assistant 行时气泡留到停止/切换；未真机手测。
- **CHANGELOG 草稿**：聊天模式行恢复「另起」，与模式/模型/工作区并排；发送后新增「当前正在生成，已用时：N 秒」临时气泡，首条 AI 回复到达即替换。

## T-20261211-16 · P4b：ChapterSource HTTP 路由（只读）

- 用户可感知：无 UI 变化；为后续按地址记笔记/跳转提供 Host 读取入口——已提取文本或已成功 OCR 的章，可一次拿到节/定理/证明/步的稳定地址。
- 入口：`src/host/routes/chapter.js`（`existingChapterSource`/`pdfIdentityOf` + 新增 `GET ${PREFIX}/chapter-source`）；新增 `test/chapter-source-route.test.mjs`（33 checks）。
- 行为：`?book&code[&refresh=1]` → `{ok:true, source, cached}`；`ocr.md` 存在且 `ocr.json.quality.text==='ocr'` 优先，否则 `text.md`；两者皆无 → 404 `no-chapter-text`；坏 book/code 400、未知章 404、非 GET 405。缓存命中：format:1 记录 + provider 一致 + `updatedAt >= floor(源 mtime)`；`refresh=1` 强制重解析写盘；**绝不触发 OCR/PyMuPDF**。
- 契约：新增一条只读 `/pdfdesk/*` 路由（无新 prefix）；arch `routes 115→116`、`endpoints 97` 不变；未动 locale/存储键/SourceRecord schema/工具。
- 验证：`chapter-source-route` 33、`chapter-source` 117、`chapter-prefix` 48（`routes.length` 6→7，已批准）、`chapter-index` 10、`stores` 127、`shelf-tree` 68、`check-routes` 0；`arch-snapshot` 已随波 `--write`。
- 风险/未覆盖：schema 无源文件 size 字段，缓存只按 mtime+provider 失效（同 mtime 改写需 `refresh=1`）；OCR 只按 `quality.text` 选源、不重验 sidecar PDF identity；客户端接入属 P4c。
- **CHANGELOG 草稿**：内部准备：章节源文本（含成功 OCR）现在能通过只读接口解析成稳定的「节 / 定理 / 证明 / 证明步」地址，为后续按地址记笔记与跳转打底；不触发 OCR，也不改版式。

## T-20261211-17 · N0：章笔记本 store 契约（卡片 + 剪枝/复查）

- 用户可感知：无 UI 变化；为「按地址记笔记 / 全程↔精品投影 / 1·3·7·30 复查」打底——章内每个 P4 地址一张卡，导读三件、答疑、习题结果以块并入同址卡；剪枝只隐藏不物理删；全程/精品同数据两视图。
- 入口：新增 `src/host/stores/notebook.js`（`NOTEBOOK_FORMAT/VERSION`、`notebookFile/readNotebook/writeNotebook/clearNotebook/emptyNotebook/normalizeNotebook/cardOf/upsertCard/addBlock/hideCard/restoreCard/deleteCard/projectNotebook/advanceReview/dueCards/nextReviewDays`）；`stores/registry.js` 登记 `notebook`；新增 `test/notebook.test.mjs`；`test/stores.test.mjs` 加断言。
- 契约：新增存储域 `notebook`（`<库根>/.pdfdesk/notebook/<书>/<章>.json`、`format:1`、原子写、坏文件读空、无迁移）；地址只存字符串、不解析 P4；无新路由/端点/locale/localStorage 键。
- 验证：`notebook` **138**、`stores` **127**、`chapter-source` 117、`check-routes` 0、`arch-snapshot` 零 diff（本片）；两源 `node --check` 0；未 build。
- 风险/未覆盖：复查取档口径（首次 1 天，序列 1/3/7/30/30）待确认；「无提示抽查后真删」与块级剪枝未实现（`prune.blockId` 形状保留）；卡 2000/块 200/prune 5000 上限；无路由/UI/卡片生成/HTML 投影。
- **CHANGELOG 草稿**：内部准备：一章的定理、定义、例、习题、答疑与导读卡片现在能按「地址」收进同一本笔记；笔记有「全程 / 精品」两个视图，精品会隐藏你剪掉的内容，复习按 1、3、7、30 天提醒（暂无可视入口）。

## T-20261211-18 · P4c：客户端「当前节/定理」地址 chip 与跳页

- 用户可感知：100% 顶栏页码盒旁、右栏/分栏顶栏新增只读「当前节/定理」chip；点开按页列出本章的节、定理、定义、引理、推论、命题、例、习题，当前行打勾，点一行跳到该页；没有章节文本（未提取/扫描件未 OCR）或产物 PDF 时 chip 隐藏、不占位、不报错。
- 入口：新增 `src/client/features/reader/address.js`（`readChapterSource`、`addressAtPage`、`addressLabel`、`sourceMenuRows`、`AddressChip`）；`reader/reader.js`（页码盒后，origin=`reader`）与 `reader/side.js`（右栏/分栏，origin=`side`）挂载；`shared/locale.js` 新增 10 个键 ×2（`addressChip/addressMenu` + kind 标签）。
- 行为：GET `/pdfdesk/chapter-source`；404 `no-chapter-text`/任意错误静默 null；内存 LRU 32（按 `book|code`，失败不缓存）；无 localStorage。跳页只用既有入口：100% 走 `onPage`→`setChapterPage(...,'reader')`，右栏 `setChapterPage(...,'side')`，分栏 pane 用既有 `goPage`（pane 自持页状态，不新增第三套）。菜单 body portal、外部 pointerdown/Escape/scroll/resize 关闭、当前行勾选。
- 契约：无新路由/存储键/页状态；只读复用 P4b；arch `zh 1517→1527 / en 1515→1525 / endpoints 97→98`（客户端 `request('GET','chapter-source')`）、routes 116 不变；theme 未改。
- 验证：`address` **62**、`chapter-source` 117、`chapter-source-route` 33、`chapter-prefix` 48、`reader-note` 16、`reader-presence` 17、`side-jump` 14、`panes-render` 7、`split-role` 8、`workspace-split` 205、`workspace-pane-chapters` 66、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；重建 `client.js` **2,046,410 B（1998.4 KB）**，`client-build` 16 → 0；arch 已 `--write`。
- 风险/未覆盖：`thm` 同时承载定理/命题，菜单统一显示「定理」；译文 PDF 页数与源不同，chip 仍按源页（产物 PDF 不显示）；缓存无 TTL，同会话 OCR/文本更新需重载；地址只到定理层（proof/step 不列）；未真机手测。
- **CHANGELOG 草稿**：阅读器顶栏与分栏预览新增「当前节/定理」地址 chip：自动标出所在节/定理，点开可按页跳转本章的节、定理、定义、例与习题；没有章节文本的扫描件不显示，不新增存储或页状态，不影响翻页。

## T-20261211-19 · N2a：笔记卡片 JSONL 解析/校验 + 全程/精品 Markdown 投影

- 用户可感知：无 UI 变化；为「生成本章笔记」打底——模型输出的 JSONL 卡片会被逐行解析、整批校验（未知地址/坏行/超限零写入），再按书序投影成全程/精品 Markdown（预览、笔记视图、打印共用）。
- 入口：新增 `src/host/note-cards.js`（`parseNoteJsonl`/`cardKindOf`/`validateNoteCards`/`toNotebookCards`/`buildNoteIndex`/`noteCardTitle`/`noteCardStats`）；新增 `src/host/note-projection.js`（`projectNoteMarkdown`/`EMPTY_NOTE_MARKDOWN`/`NOTE_VIEWS`）；新增 `test/note-cards.test.mjs`（157）、`test/note-projection.test.mjs`（89）。
- 实现口径：AI 只给 `address + blocks`，`id/kind/title/page/createdAt/source` 由 Host 从 SourceRecord 填；块类型 5 类、字段白名单、`qa` 在 N2 中拒；同地址 `guide-card/derivation` 留首块、`guide-gap` 按 text 去重、exercise 追加；未知/跨章地址整批拒；上限 2000 卡/200 块。投影按节 `order` → 定理/图/表 page+源序 → 证明步紧随定理；full 保留 hidden/deleted 并标「已剪枝」，polished 过滤；无时间戳、两次投影 byte 相同；空态固定文案。
- 契约：无新路由/locale/localStorage/存储键；不改 source/notebook；纯函数、无 fs/网络/时钟。
- 验证：`note-cards` **157**、`note-projection` **89**、`stores` 127、`notebook` 138、`chapter-source` 117、`check-routes` 0、`arch-snapshot` 零 diff 均 0；`node --check` 两源 0。
- 风险/未覆盖：字段超限整批拒（不是裁剪）；source 缺 theorem→section 字段，同页跨节可能归错；full 的「已剪枝」按块标可重复；N2b 任务/路由、N3 absorb、N4 note-html/打印、N5 只 tombstone 未做。
- **CHANGELOG 草稿**：内部准备：章笔记的卡片生成有了固定 JSONL 契约与整批校验（未知地址/坏行/超限零写入），并可按书序投影成全程/精品两种 Markdown。

## T-20261211-20 · N2b：「生成本章笔记」Host 后台任务 + 预览路由

- 用户可感知：阅读器顶栏「生成本章笔记」现在会启动 Host 后台任务：点击立即返回、可轮询进度与实时预览；完成时整批校验并**单次**写 notebook；失败零写入、日志可查、可重试；扫描章要求 OCR 质量可用（coverage≥0.8、needsReview 空），不新跑 OCR。
- 入口：新增 `src/host/note-task.js`（`startNoteTask`/`readNoteTask`/`readNotePreviewSource`/`noteTaskPrompt`/任务表/超时/归档/pending）；新增 `src/host/note-log.js`；`src/host/routes/notes.js` 追加 `POST/GET /pdfdesk/note-task` 与 `POST /pdfdesk/note-preview`（`createNoteRoutes` 早已在 `routes.js` 注册，未改 routes.js）；新增 `test/note-task.test.mjs`（61）、`test/note-preview.test.mjs`（25）。
- 行为：预检（章 PDF 身份 → prefix 不 stale → text/ocr 源 → OCR 质量门 → `agentOptions(choice)` → reuse/build SourceRecord）→ 注册 task 并 202；runner 用 `ensureBranchSession({mode:'guide',fresh:true,section:true,…})` + `agents.get/followup/whenIdle`（setup 3min/回合 15min 超时），运行中每秒读 session 更新累计 cards；结束取最后 assistant 文本 → `parseNoteJsonl` → `validateNoteCards` → `toNotebookCards` → 按地址合并 → 单次 `writeNotebook`；分支归档、临时 pending 写后删；日志落 `config.dataDir/note-tasks/`（元数据+原始 prompt/输出，不进库/备份）。`note-preview` 用 cards→`projectNoteMarkdown`→`renderMarkdownHtml`，只渲不写、no-store、artifact 同款 CSP、16MB 上限。
- 契约：新增 2 条 `/pdfdesk/*` 路由（routes 116→118）；无新 locale/存储键；不改 P4a/P4b/N0 语义；任务分支不写 links/pending/title、不出现在聊天会话列表。
- 验证：`note-task` **61**、`note-preview` **25**、`note-cards` 157、`note-projection` 89、`notebook` 138、`stores` 127、`chapter-prefix` 48、`chapter-source-route` 33、`check-routes` 0；`arch-snapshot` 零 diff（routes=118 / zh=1560 / en=1558 / endpoints=98）。
- 风险/未覆盖：单轮模型输出可能截断/超限 → failed 零写入，无分片；复用 `guide` 分支会覆盖 `sessions.json.branches.guide`（旧 guide 会话仍可读）；临时 pending 崩溃可能残留；OCR identity 未复检；notebook read-modify-write 无锁；日志有单文件截断无总量轮转；客户端未带 `choice`（默认模型）；仅 fake agents/文件测试，未真模型/OCR/手测。
- **CHANGELOG 草稿**：阅读器顶栏的「生成本章笔记」现在会在后台生成整章笔记卡片：点击后立即开始，可查看进度与实时预览；生成完成才一次性写入笔记，失败不会留下半份笔记、可重试；扫描章要求 OCR 质量可用；生成日志可在本机查看。

## T-20261211-21 · N2c：阅读器「生成本章笔记」按钮 + 状态/重试/日志 + 节流实时预览

- 用户可感知：100% 阅读器顶栏出现「生成本章笔记」按钮；点开小面板显示任务状态、已用时/卡片数、失败原因与「重试」、本机日志；运行中每 ~1s 把累计卡片 POST 到 Host 渲染，iframe 实时显示整章笔记（≤1 次/秒、200KB/8s 上限，超限暂停）；完成后提示已生成，不自动跳转。
- 入口：新增 `src/client/features/notes/task.js`（`startNoteTask` 单飞/409 映射、`listNoteTask` 轮询停止、`postNotePreview`、`notePreview*` 纯函数、`logText`）与 `src/client/features/notes/panel.js`（`NoteTaskButton`/`NoteTaskPanel`/`NotePreviewFrame`，reader 内 absolute 浮层）；`reader.js` 的 `.md-reader-bar` 地址 chip 旁挂按钮（仅章 PDF、非整本）；`shared/api.js` 新增 `requestRaw`；`shared/locale.js` 新增 33 对键；新增 `test/note-task-client.test.mjs`（119）。
- 行为：按钮点击 → POST note-task；409 `need-prefix/no-source/no-ocr/no-text` 显示可读原因；轮询 1s，done/failed 停止；预览 iframe `srcDoc` + `sandbox='allow-scripts allow-modals'`（无 same-origin）；节流按 cards key/时间/字节；卸载清 timer（Host 任务继续）；不写 localStorage、不写 notebook、不新增路由。
- 契约：新增 33 对 locale 键（zh 1560 / en 1558）；routes 118 不变（客户端用 `requestRaw`，endpoints 仍 98）；theme 未改，面板用 inline style/既有 class。
- 验证：`note-task-client` **119**、`reader-note` 16、`reader-presence` 17、`address` 62、`panes-render` 7、`html-tab` 59、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；重建 `client.js` **2,079,198 B（2030.5 KB）**，`client-build` 16 → 0；全套 **100 个 test 99 绿 + 既有红 prefix-confirm**；arch 已 `--write`。
- 风险/未覆盖：client.js 需重启生效；未真机截图；极窄顶栏可能拥挤；done 任务在页面会话内保留、重开显示上次结果而非自动重生成；客户端未把当前模型 `choice` 传给 Host（默认模型）；预览只覆盖前半段（8s/200KB 后暂停）。
- **CHANGELOG 草稿**：阅读器顶栏新增「生成本章笔记」：点开即可看生成进度与实时预览，失败可重试、可看本机日志；预览超长时自动暂停，完成后提示已生成。

## T-20261211-22 · N4：全程/精品笔记视图 + 打印

- 用户可感知：阅读器顶栏新增「查看笔记」；浮层切换「全程 / 精品」两视图，均可打印；全程保留隐藏/删除的卡片并标注「已剪枝」，精品只显示保留内容；本章还没有笔记时显示空态。
- 入口：Host `GET /pdfdesk/note-html?book&code&view=full|polished`（`routes/notes.js`）：`readNotebook`+`readSource`（source 缺失降级到「未归类」）→`projectNoteMarkdown`→`renderMarkdownHtml`，自包含、no-store、artifact 同款 CSP、16MB 上限；无 notebook 200 空态、非法 view 400、坏 book/code 400/404。客户端新增 `features/notes/view.js`（`NoteViewButton/Panel/Frame`、`noteHtmlPath/fetchNoteHtml/forgetNoteHtml`、按 `book|code|view` 内存缓存、打印走既有 PrintDialog 的 `contentWindow.print` 假设、iframe sandbox 无 same-origin）；`reader.js` 顶栏入口；`locale.js` +7 键 ×2。
- 契约：routes **118→119**（endpoints 98 不变，客户端 `requestRaw` 不进扫描）；locale zh **1567** / en **1565**；localStorage 50、prefix 2 不变；snapshot 已 `--write`。
- 验证：`note-html` **33**、`note-view` **58**、`note-task` 61、`note-cards` 157、`note-projection` 89、`notebook` 138、`stores` 127、`reader-note` 16、`address` 62、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；全套 **102 个 test 101 绿 + 既有红 prefix-confirm**；重建 `client.js` **2,091,031 B（2042.0 KB）**，`client-build` 16 → 0；arch compare 0。
- 风险/未覆盖：跨源 sandbox iframe 的 `contentWindow.print()` 未真机验证（失败显示 `printBlocked`，可后续加页内打印按钮/新窗口）；笔记缓存为内存、打开即清本章，打开期间不自动刷新；空态是 Host 固定中文；client.js 需重启生效；未做 N3/N5/N6。
- **CHANGELOG 草稿**：阅读器顶栏的「查看笔记」可打开本章已生成的笔记，按「全程 / 精品」两种视图阅读并直接打印；全程保留你隐藏或删除的卡片并标注「已剪枝」，精品只显示保留内容；本章还没有笔记时显示空态。

## T-20261211-23 · N3：答疑卡 `pdfdesk-card` + 「收入笔记中」（直插/吸收）

- 用户可感知：每次答疑回答下方出现「收入笔记」；本章已有该地址卡片时**直接插入**（不耗模型）；没有时先问「会调用一次笔记会话，约 N tokens」/「暂不」，确认后后台吸收并刷新；AI 回答不再显示 `pdfdesk-card` 协议围栏；旧回答无围栏则无按钮。
- 入口：新增 `src/client/features/chat/card.js`（`extractCard`/`stripCardFence`/`qaCardOf`/`cardTokenEstimate`/`cardHasAddress`/`incomeState`/`notebookQuery`/`addBlockBody`/`absorbBody`/`fetchNotebook`/`addNotebookBlock`/`startAbsorbTask`/`readAbsorbTask`/`absorbTaskState`/`nextAbsorbDelay`）；`chat/pane.js` 的 `ChatMessageBody` 先剥围栏再渲染、assistant 气泡下挂 `ChatIncome`；`shared/locale.js` +7 键 ×2 与 `qaContract` 值追加围栏段；`src/host/routes/notes.js` 新增 GET/POST `/pdfdesk/notebook`（仅 add-block/upsert，qa 字段白名单，地址须在 source 或已有卡）；`src/host/note-task.js` 新增 `kind:'absorb'`（fresh 隐藏 section 分支、卡片+当前投影、`validateNotePatch`、单次写入、失败零写入、日志）；`src/host/note-cards.js` 新增 `QA_FIELD_KEYS`/`validateNotePatch`（N2 `validateNoteCards` 仍拒 qa）。
- 行为：收入按钮显示 = 有笔记（notebook `cards.length>0`）且解析到卡片；直插 POST notebook；缺板块询问含 token 估算 `max(10, round((card+notebook 字符)/20)*10)`；「是」起 absorb 任务、1s 轮询、done 刷新、failed 停；「暂不」零请求；全程不写 localStorage。跨 kind 同章串行（generate 与 absorb 冲突 409 `busy`；generate+generate 复用 taskId）。
- 契约：+1 路由（`/pdfdesk/notebook`，routes 119→120）、endpoints 98→99、locale zh **1574** / en **1572**（各 +7）；note-task 增加 `kind:'absorb'`（原 generate 形状不变）；notebook 磁盘 schema 未变。
- 验证：`chat-card` **131**、`note-absorb` **56**、`chat-pane` 318（未改）、`note-task` 61、`note-html` 33、`notebook` 138、`stores` 127、`chat-message` 68、`chat-chrome` 59、`hook-bindings` 33、`client-modules` 9、`imports` 7、`theme-scope` 7 均 0；全套 **104 个 test 103 绿 + 既有红 prefix-confirm**；重建 `client.js` **2,112,170 B（2062.7 KB）**，`client-build` 16 → 0；arch 已 `--write`。
- 风险/未覆盖：absorb 与 generate 一样会把 `manifest.branches.guide` 指向归档后的任务分支（既有行为）；真实模型 token/时延未测；双击竞态理论可重复 add-block（按钮 phase 已禁用）；旧会话无围栏无按钮；未真机/深色截图。
- **CHANGELOG 草稿**：答疑回答后新增「收入笔记」：本章已有卡片时直接插入，否则征得同意后用一次笔记会话整理收入；回答中的 `pdfdesk-card` 协议围栏不再显示。

## T-20261211-24 · N5：剪枝 tombstone + 复查 1/3/7/30（永不物理删除）

- 用户可感知：笔记新增「复习」：剪枝卡片按 1/3/7/30 天无提示抽查（只显示地址/页码，先回想再看答案），记得推进、不记得重置，可随时恢复；**30 天通过也只保持隐藏，不删除卡片**；精品隐藏、全程仍保留并标「已剪枝」。
- 入口：`src/host/stores/notebook.js`（`hideCard` 排 1 天、`advanceReview({result})`、`duePruned`、`restoreCard` 清 review；无 purge/物理删）；`src/host/routes/notes.js`（`POST /pdfdesk/notebook` 新增 hide/restore/review、`GET …&due=1` 返回 `due`）；新 `src/client/features/notes/review.js`（`NotesReviewButton/Panel/ReviewCard`，只显示地址/页码、查看答案后才显示内容、记得/不记得/恢复）；`notes/view.js` 复习入口；`locale.js` +16 键 ×2。
- 契约：无新路由（`/pdfdesk/notebook` 已存在；routes 120、endpoints 99 不变）；notebook `format/schema` 不变；`purge/delete` 仍不暴露；locale zh **1590** / en **1588**；snapshot 已 `--write`。
- 验证：`notebook-prune` **57**、`notes-review` **69**、`notebook` 138、`stores` 127、`note-html` 33、`note-view` 58、`note-task` 61、`note-projection` 89、`note-cards` 157、`note-preview` 25、`note-absorb` 56、全部 chat-* 绿；全套 **106 个 test 105 绿 + 既有红 prefix-confirm**；重建 `client.js` **2,132,433 B（2082.5 KB）**，`client-build` 16 → 0；arch compare 0。
- 风险/未覆盖：每章多一次 `notebook?due=1` 探测；复习一次只显示最早一张；旧 hidden 无 review 的卡下次 hide 补排期；不物理删、不新增存储键；未真机手测。
- **CHANGELOG 草稿**：笔记新增「复习」：剪枝卡片按 1/3/7/30 天抽查，只显示地址和页码；记得推进、不记得重置，可恢复；通过 30 天仍只隐藏不删除。

## T-20261211-25 · N6a：聊天槽位收敛为会话/答疑/习题

- 用户可感知：聊天面板只剩 `会话 / 答疑 / 习题` 三槽（默认 `答疑`）；「提取」从聊天入口移除，「导读」不再新建（改由阅读器顶栏「生成本章笔记」承担）；阅读器侧栏「会话」新建与章节会话面板也只列三槽；旧提取/导读会话保留，可从侧栏「会话」列表或原生 DSH 会话页打开。
- 入口：`src/client/shared/session-modes.js`（新增 `CHAT_SLOTS=['general','qa','exercise']`/`CHAT_DEFAULT_SLOT='qa'`/`chatSlotOf`；`ALL_MODES/MODES/TITLE_MODE/SESSION_TYPES` 保留）；`chat/pane.js`（activeSlot/EMPTY_SLOT_VALUES/槽下拉/前缀/面板 pick 全改三槽，旧 mode 归一 qa）；`chat/session-groups.js`（可选第 5 参 modeOrder，聊天面板传 CHAT_SLOTS）；`reader/side.js`（侧栏新建只列 CHAT_SLOTS）；`sessions/dialogs.js`（ChapterSessions 与 CHAT_SLOTS 取交集）；`locale.js` 仅改 `chatPrefixMissing` 值；新增 `test/chat-slots.test.mjs`（34）。
- 原因：2026-12-11 11:2x/11:4x boss 拍板——聊天只留三槽，提取删除、导读任务化；旧数据只读兼容。
- 契约：Host `SESSION_MODES`/`ALL_MODES`/`TITLE_MODE` 未变（旧记录解析仍用）；locale 键结构/路由/存储键未变；arch 零 diff（routes 120 / zh 1590 / en 1588 / localStorage 50 / endpoints 99）。
- 验证：`chat-slots` 34、`chat-pane` 318、`chat-chapter` 86、`chat-prefix` 56、`chat-message` 68、`chat-status-bar` 39、`chat-session-groups` 59、`chat-session-panel` 55、`chat-card` 131、`note-task-client` 119、`reader-note` 16、`side-jump` 14、`panes-render` 7、`session-modes` 4、`session-record` 50、`chat-chrome` 59、`chat-create-inline` 9、`workspace-split` 205、`workspace-pane-chapters` 66、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；全套 **107 个 test 106 绿 + 既有红 prefix-confirm**；重建 `client.js` **2,132,851 B（2082.9 KB）**，`client-build` 16 → 0；arch compare 0。
- 风险/未覆盖：`sessionModesFor` 仍返回完整类型表（由 `ChapterSessions` 交集过滤）；旧模式数据不迁移；未真机手测；`client.js` 需重启生效。
- **CHANGELOG 草稿**：聊天面板收敛为「会话 / 答疑 / 习题」三槽并默认答疑；「提取」移出聊天入口，「导读」改由阅读器顶栏「生成本章笔记」承担。旧提取/导读会话仍保留，可从阅读器「会话」列表或原生 DSH 会话页打开；侧栏新建会话与章节会话面板也只列这三种。

## T-20261211-26 · 分栏工具条「疑问/定理」收组盒 + 「笔记」盒

- 用户可感知：分栏/右栏工具条的「疑问」「定理」由内联控件收成组盒（点击展开），并新增「笔记」盒（含「生成本章笔记」「查看笔记」）；窄 pane 不再被地址 chip 和疑问下拉撑成两行；100% 顶栏原有生成/查看笔记按钮保持。
- 入口：`src/client/features/reader/side.js`（顶行顺序 pager → 疑问 → 定理 → 阅读 → 翻译 → 撤销 → 显示 → 笔记 → gap → 隐藏/⋯；`groupContent` 三条：原疑问 `KitSelect`、`AddressChip`、`NoteTaskButton`+`NoteViewButton`；单一 popover/锚点/外部关闭不变，`.md-address-menu` 加入豁免）；`shared/locale.js` 新增 `questionGroup/addressGroup/noteGroup`（zh/en）；`test/workspace-split.test.mjs` 同步；snapshot 更新。
- 原因：boss 2026-12-11 15:2x 截图反馈——地址 chip 挤两行、分栏找不到「生成本章笔记」。
- 契约：locale 键 +3×2（仅新增）；组件/路由/存储键/端点未动；arch `zh 1593 / en 1591`、routes 120、endpoints 99。
- 验证：`workspace-split` **209**、`side-jump` 14、`workspace-pane-chapters` 66、`note-view` 58、`note-task-client` 119、`reader-note` 16、`address` 62、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；全套 **107 个 test 106 绿 + 既有红 prefix-confirm**；重建 `client.js` **2,134,130 B（2084.1 KB）**，`client-build` 16 → 0；arch compare 0。
- 风险/未覆盖：地址需「先开定理盒、再点 chip」两次点击；笔记面板挂在 popover 内，窄栏宽度/溢出未真机；<400px pane 七个组盒仍可能换行；client.js 需重启生效。
- **CHANGELOG 草稿**：分栏与右栏工具条的「疑问」「定理」收进组盒，新增「笔记」盒，可直接生成本章笔记或查看已存笔记；窄栏工具条不再被地址/疑问控件撑开。

## T-20261211-27 · 分栏笔记入口下移 + 笔记面板放大

- 用户可感知：分栏/右栏顶行回到 6 个组盒（疑问/定理/阅读/翻译/撤销/显示），不再被「笔记」挤成两行；顶线下新增**笔记行**（生成本章笔记 / 查看笔记 / 复习，仅章 PDF 显示）；三个笔记面板放大到整条工具条宽（任务/查看 760、复习 640，最大 72vh；预览 52vh/60vh，复习列表 60vh）；同一时刻只开一个笔记面板。
- 入口：`src/client/features/reader/side.js`（删 `groupBox('notes')`/`groupContent.notes`；新增 `.md-side-notes-zone` + `.md-side-row-notes` + `NoteTaskButton`/`NoteViewButton`/`NotesReviewButton`；`notesOwner` 单一互斥；打开组盒会收起笔记面板）；`features/notes/panel.js`、`view.js`、`review.js`（`ZONE_PANEL_STYLE`、放大 `FRAME_STYLE`/列表 `maxHeight`；`NoteTaskButton`/`NoteViewButton` 新增可选 `open/onToggle/onClose`，不传保持原内部 state，100% 顶栏不变；`NoteViewButton` 新增 `review:false`）；4 个测试更新。
- 原因：boss 2026-12-11 15:5x 截图——「笔记」盒被顶行挤下、笔记面板太小。
- 契约：无 Host/存储/locale/theme/路由变更（`noteGroup` 复用为行标签，locale 零 diff）；新增可选组件 props，默认兼容。
- 验证：`workspace-split` **212**、`note-task-client` **127**、`note-view` **65**、`notes-review` **73**、`side-jump` 14、`reader-note` 16、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；全套 **107 个 test 106 绿 + 既有红 prefix-confirm**；重建 `client.js` **2,139,585 B（2089.4 KB）**，`client-build` 16 → 0；arch 零 diff（routes 120 / zh 1593 / en 1591 / endpoints 99）。
- 风险/未覆盖：面板 `maxHeight` 用 `min(72vh, 100vh-240px)`（zone 只有一行高，百分比会压扁），极矮窗口可能延伸出 pane 底部（可滚动）；<280px pane 按钮/标题会换行；未真机视觉验证；client.js 需重启生效。
- **CHANGELOG 草稿**：分栏工具条的笔记入口移到独立一行，不再挤占分页/工具组盒；生成/查看/复习面板放大到整条工具条宽度，同一时刻只开一个。

## T-20261211-28 · 笔记入口并入标注行 + 日志固定 footer + 隐藏工具条右下角

- 用户可感知：①「生成本章笔记 / 查看笔记 / 复习」与标注工具同一行（末尾「笔记」小节，空间不足整节换行），不再独立一行；②生成本章笔记面板的「查看日志」固定在底部 footer，日志区在 footer 上方独立滚动；③分栏 pane 的「隐藏工具条」固定在 pane 右下角浮层，不随工具条换行；隐藏后仍用原有 ⋯ 恢复。
- 入口：`src/client/features/reader/side.js`（删独立 notes 行，三按钮收成 `.md-side-section.md-side-notes` 放进 `md-side-row-annot`；`.md-side-hide` 绝对定位右下；顶行仍 6 盒）；`features/notes/panel.js`（`NoteTaskPanel` 拆 body/log/footer，footer 常显）；测试更新。
- 原因：boss 2026-12-11 16:1x 截图三点反馈。
- 契约：无路由/locale/存储/schema/theme 变更；单一 popover 锚点逻辑不变；arch 零 diff（routes 120 / zh 1593 / en 1591 / endpoints 99）。
- 验证：`workspace-split` **212**、`note-task-client` **130**、`note-view` 65、`notes-review` 73、`workspace-pane-chapters` 66、`reader-note` 16、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；全套 **107 个 test 106 绿 + 既有红 prefix-confirm**；重建 `client.js` **2,141,101 B（2090.9 KB）**，`client-build` 16 → 0。
- 风险/未覆盖：窄 pane 下笔记/标注 section 换行、右下浮钮与已开面板叠放需真机目测；client.js 需重启生效；笔记 tab 化未做。
- **CHANGELOG 草稿**：笔记入口并入标注行；生成本章笔记面板的日志按钮固定在底部；分栏「隐藏工具条」移到 pane 右下角浮层。

## T-20261211-31 · 产物回收：trash-artifact 收紧同源/路径/目录校验

- 用户可感知：产物「移入回收站」只删除**本章真实产物目录**里的那一个文件；跨站请求被拒绝；自定义「产物目录」里的文件现在能正确删除（不再误找默认 `产物/`）。
- 入口：`src/host/routes/trash.js` 的 `POST /pdfdesk/trash-artifact`：改 `mutationBody`（同源）、`resolveChapter(await catalog())`（未知 404/非法 400）、`artifactFilePath({artifactDir})`（双重 `isInside`、单 plain 名、`isFile`），`artifactDir` 缺失回退 `<库根>/产物`；成功仍移动 `<库根>/回收站`、按 stem 判最后一份 `forgetProduct`、响应 `{ok,path}`。
- 原因：旧实现硬编码 `产物/`、无同源、不查 catalog（P4/N5 recon 已记风险）。
- 契约：路由数/路径不变（arch 零 diff：routes 120 / endpoints 99）；`回收站` 命名与 `products.json` schema 不变；错误码 403 `cross-origin`、400 `invalid-body`/`invalid-book`/`invalid-code`/`bad-name`、404 `unknown-chapter`/`missing`。
- 验证：`trash-artifact-hardening` **33**、`trash-restore` 25、`artifact-html` 50、`products` 31、`stores` 127、`shelf-tree` 68、`artifact-source-session` 19、`hook-bindings` 33 均 0；`check-routes` 0；`arch-snapshot` 零 diff；`node --check` host/index/client 0。未 build。
- 风险/未覆盖：自定义 `artifactDir` 在库根之外时回收站条目 `from` 为空（`trash-store.toTrash` 既有约束、恢复兜底）；坏 JSON 由 500→400、同名目录由搬走→404（仅错误路径）；未真机。
- **CHANGELOG 草稿**：产物「移入回收站」加同源与目录校验：只删除本章真实产物目录里的文件，支持自定义产物目录；跨站请求被拒绝。

## T-20261211-32 · 修既有红 prefix-confirm（对齐 baseCreated 契约）

- 用户可感知：无行为变化；修正「章节前缀完成」弹窗的架构测试——token 花费只在本次**新建**前缀时展示；复用已建前缀时显示「无法确定消耗」。
- 根因：`create.js:735` 自 e6b3731 起 `usage` 只在 `branchInfo.baseCreated === true` 时传（复用 base 无 usage 是有意契约）；测试仍按旧表达式 `branchInfo.usage ?? null` 断言，长期红。
- 改动：只改 `test/prefix-confirm.test.mjs`（+5/−1），断言对齐实际表达式并注明契约；源码/路由/locale/snapshot 未动。
- 验证：`prefix-confirm` **12/12 exit 0**；`node --check` 测试与 `create.js` 0；`chapter-prefix`/`chat-prefix`/`chat-create-inline`/`chat-pane`/`base-usage`/`branch-brief`/`model-choice`/`ocr` 全 0。
- 风险：测试仍按源码子串匹配，日后重构 `create.js:735` 需同步；未真机 UI 复测。
- **CHANGELOG 草稿**：无用户可见变化；内部测试对齐前缀完成弹窗的 token 口径。

## T-20261211-29 · B1：笔记成为标签页（100% 主栏 + 分栏，tab 内切全程/精品）

- 用户可感知：笔记现在是真正的标签页——100% 主栏与分栏都能打开，标签名「笔记」；tab 内切「全程 / 精品」；分栏时笔记可与 PDF 并排；关掉笔记 tab 回到原 PDF 与页码；右侧预览栏保留原浮层笔记。
- 入口：`layout.js`（`TAB_KINDS` + `notebook`，无名章级单例，`layoutTabTarget` 仍 null；新增 `notebookOpenActions`：另一 pane 先 close、目标 pane openTab、focusPane，不 setLayout）；`tabs.js`（`tabLabel`→「笔记」、`showable` 放行 notebook、`activate` notebook 分支调 `onOpenNotebook`、`close` 对 notebook 处理、同步 effect 守卫不抢激活）；`split.js`（`exitTargetOf` 遇 notebook 返回 null、`PaneAddMenu`「笔记」行、`SplitPane` notebook 分支 `NoteViewStage`、`openNotebook` 传两 pane）；`notes/view.js`（新增 `NoteViewStage`：全程/精品 + iframe + 打印、`NoteViewFrame(fill)`、`NoteViewButton(onOpen/active)`；旧 panel 保留）；`app/panes/reader.js`（派生 `notebookActive`、`openNotebook`、传 `notebook` stage）；`reader.js`（stage 用 `props.notebook` 覆盖、顶栏按钮 `onOpen/active`）；`side.js`（笔记行开 tab）。
- 契约：`pdfdesk:workspace` 仍 version 1，新增 tab kind `notebook`（无名、一章一份、无 reader target）；旧客户端按未知 kind 丢弃；无新 locale 键/路由/端点/存储键；Host/theme 未改。
- 验证：`notebook-tab` **82**、`workspace-layout` 120、`workspace-split` 212、`html-tab` 59、`note-view` 72、`workspace-chapters` 52、`workspace-pane-chapters` 66、`note-task-client` 130、`notes-review` 73、`reader-note` 16、`workspace-tab-drag` **42**、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；`arch-snapshot` 零 diff（120/1593/1591/50/99）。
- 风险/未覆盖：100% 笔记页右侧悬浮标注栏约 40px 未让位（本片不改 theme）；点已亮的「查看笔记」不再 toggle 关闭（走 tab ×）；生成过程实时 tab 属 B2；未真机。
- **CHANGELOG 草稿**：笔记是标签页了：主栏与分栏都能打开，标签内切「全程 / 精品」，分栏时能与 PDF 并排；切回 PDF 仍在原页码；右侧预览栏保留原浮层笔记。

## T-20261211-30 · S5：HTML 零依赖口径贯通（locale 值 + 数据面文档）

- 用户可感知：设置→环境、首跑检查、书库说明书与渲染失败提示不再笼统说「Markdown 转 PDF 需要 Python」；明确「导出打印版 PDF 要阅读工具包 + 排版引擎；HTML 笔记的查看与打印什么都不用装」。
- 入口：`src/client/shared/locale.js` 17 键只改值（zh/en 成对：`manualEnvLead/envReady/envMissing/envImpact/envToolkitHint/envStepsHint/envStepEngineBody/envStepsFoot/envGuideReadFree/envNeedPython/envNeedEngine/envGuideIntro`（前两句保持）/`envUseRender/envHint/renderFailed/libraryExportHint/libraryExportArtifacts`）；`README.md`、`docs/features.md`、`docs/PREFLIGHT.md`、`docs/decisions.md`（仅 DEC-0014 补充）、`docs/LAYOUT.md`。
- 原因：S2–S4 后 HTML 已是屏幕主产物，文案仍停在 md→PDF 口径。
- 契约：零新增 locale 键/路由/存储键/schema；arch 零 diff（120/1593/1591/50/99）。
- 验证：`node --check locale.js` 0；`env-steps` 37/37、`client-modules` 9、`theme-scope` 7 均 0；`arch-snapshot` 0；`git diff --check` 0。
- 风险/未覆盖：client.js 已随本波重建；文案未真机手测；`docs/copy/readme-rules.md` 仍留 md+PDF 旧口径（待另改）。
- **CHANGELOG 草稿**：环境说明与首跑检查拆分——导出打印版 PDF 才需要工具包/引擎，HTML 笔记查看与打印零依赖；README 与数据面/布局文档同步 `.html` 与 `.html.meta.json` 的迁移口径。

## T-20261211-33 · B2：「生成本章笔记」直接开笔记 tab，生成过程实时渲染

- 用户可感知：点「生成本章笔记」不再弹小面板，而是**立即打开/聚焦「笔记」tab**（主栏或分栏当前 pane），tab 内显示提交/生成中状态、已用时/卡片数，并把累计卡片节流渲染成实时 HTML；完成后同一 tab 自动变成正式「全程/精品」笔记；底部固定「查看日志 / 生成本章笔记」；失败显示原因并可重试。
- 入口：新增 `src/client/features/notes/task-store.js`（内存 `book|code → {taskId,startedAt,error}`、`startNoteTaskFor/get/subscribe/clear`，无 localStorage）；`notes/view.js` 的 `NoteViewStage` 订阅 store + 1s 轮询 `listNoteTask`、`notePreviewDecision/notePreviewBytes/notePreviewKey` 节流 POST `note-preview`、`NoteViewFrame(srcDoc)` 实时预览、done 后 `forgetNoteHtml`+`fetchNoteHtml` 显示正式页、footer 日志/重生成、状态纯函数；`notes/panel.js` 的 `NoteTaskButton` 新增 `onOpen`：先开 tab 再 `startNoteTaskFor`，不挂旧 panel，409 用 `noteTaskError` 浮提示；`reader.js` 顶栏与 `side.js` 笔记行的按钮传 `onOpen`；`app/panes/reader.js` 把 `openNotebook(chapter.focus)` 传给 ReaderView。
- 行为：submit→pending→taskId→轮询→cards 预览→done 正式页；failed/409 原因+重试（clear+forget 再 start）；刷新页面丢 taskId（Host 任务继续），footer 可重新生成；无 task 时保持 B1 已保存笔记页。
- 契约：无新路由/locale/存储键（task-store 只内存）；arch 零 diff（routes 120 / zh 1593 / en 1591 / localStorage 50 / endpoints 99）。
- 验证：`note-live-tab` **90**、`note-task-client` **137**、`note-view` **80**、`notebook-tab` 82、全部 note/notebook/reader-note 及 workspace/chat 回归均 0；全套 **110 个 test 110 绿**；重建 `client.js` **2,174,000 B（2123.0 KB）**，`client-build` 16 → 0；arch compare 0。
- 风险/未覆盖：完成后顶栏再点「生成本章笔记」会加入已完成任务（重生成走 footer）；无 DOM 测试环境，100% tab/分栏两入口/409 需真机；右栏仍走旧面板；错误浮提示极窄栏可能贴边；client.js 需重启生效。
- **CHANGELOG 草稿**：生成本章笔记现在直接打开「笔记」标签页，并在页内实时显示生成进度与卡片预览；完成后自动变为全程/精品正式笔记，底部可查看日志或重新生成。

## T-20261211-34 · 笔记开在另一栏 + 工具条标注/笔记同区 + 收起按钮右下

- 用户可感知：点「查看笔记 / 生成本章笔记」或分栏 `＋`→笔记时，PDF 留在原栏、**笔记在另一栏打开**；100% 单栏自动切分栏；分栏工具条的「笔记」并回「标注」同一区块（窄栏只在区块内换行）；「隐藏工具条」按钮回到工具条右下角。
- 入口：`layout.js#notebookOpenActions`（single 追加 `setLayout split`）；`app/panes/reader.js#openNotebook`（single 先把当前 reader 文档放 focus 半栏，再开另一栏）；`split.js` 的 PaneAddMenu/SidePdfView opener 取另一 pane；`side.js` 笔记按钮放进标注 section、`.md-side-bar` 内右下 absolute 收起按钮。100% 顶栏 opener 改另一 pane。
- 原因：boss 2026-12-11 17:5x 截图（笔记替换当前栏、标注/笔记两排、收起按钮浮在 pane 右下）。
- 契约：无新 route/locale/存储/事件/schema；仅内部动作序列对 single 追加 `setLayout split`。
- 验证：`workspace-split` **213**、`notebook-tab` **84**、`side-jump` 14、`note-view` 80、`note-task-client` 137、`workspace-pane-chapters` 66、`note-live-tab` 113、`panes-render` 7、`imports` 5、`client-modules` 9、`hook-bindings` 33、`theme-scope` 7 均 0；arch 零 diff。
- 风险/未覆盖：未真机；≤900px 单栏回退时笔记仍占满阅读区；`md-side-notes` 以 `display:contents` 保留（测试钉 class）。
- **CHANGELOG 草稿**：笔记不再顶替正在阅读的 PDF——阅读页/分栏点「查看笔记/生成本章笔记」时 PDF 留原栏、笔记在另一栏；单栏自动切分栏；分栏工具条把「笔记」并回「标注」区块，收起按钮移到工具条右下角。

## T-20261211-35 · B2 修：生成期真实进度（已用时 · 已接收字/行）

- 用户可感知：点「生成本章笔记」后卡片出现前不再空白：大号「正在生成笔记…」+「已用时 N 秒 · 已接收 M 字 / L 行」+不确定进度条，每 1 秒更新；出第一张卡后照旧实时 HTML 预览；完成后正式全程/精品页。
- 入口：`src/host/note-task.js`（`countLines`/`noteProgress`；`refreshProgress` 无卡片也写 `task.progress`；done 用最终输出刷新；`publicTask` 可选 `progress`）；`notes/view.js`（`noteProgressOf/noteProgressText/NoteStageProgress`，starting/waiting/running 无卡片时替代小状态行）；`shared/locale.js` +2 键×2（`noteProgressChars/noteProgressLines`）。
- 契约：`GET /pdfdesk/note-task` 的 task 新增可选 `progress:{chars,lines,cards,updatedAt}`；其余字段/路由/存储键不变；arch zh **1595** / en **1593**。
- 验证：`note-task` 72、`note-live-tab` 108、`note-view` 80、`note-task-client` 137、`note-preview` 25、`note-absorb` 56 均 0；`node --check`/`check-routes`/`client-modules`/`theme-scope` 0；arch compare 0。
- 风险：需重建 client.js 真机看；首字前只有已用时+进度条；absorb 无 progress；无 DOM 自动化。
- **CHANGELOG 草稿**：生成本章笔记时，笔记标签页实时显示「已用时 N 秒 · 已接收多少字/行」和进度条，不再长时间空白。

## T-20261211-36 · P4b OCR 质量门（低质量 OCR 不当地址源）

- 用户可感知：章节地址/引用只在 OCR 覆盖率 ≥80% 且无待复核页时使用 OCR 文本；低质量自动回退原生文字层；扫描章无文字层则报「没有章节文本」；不会偷偷重跑 OCR。
- 入口：`src/host/routes/chapter.js` 的 `existingChapterSource`/`ocrQualityUsable`/`flagsReview`（`OCR_MIN_COVERAGE=0.8`；无 coverage 旧 sidecar fail-closed）。
- 原因：spec §2.1/§5.5-2，低质量 OCR 会污染地址与笔记源。
- 契约：`/pdfdesk/chapter-source` 响应 schema 不变（provider 可能 ocr→text）；无新路由/存储/locale；SourceRecord 未改；不触发 OCR/Python。
- 验证：`chapter-source-route` **41**、`chapter-source` 117、`chapter-prefix` 48、`stores` 127、`check-routes` 0、`arch-snapshot` 零 diff。
- 风险：0.8 常量与 `note-task.js` 私有常量重复；旧 sidecar 无 coverage 且无 text 会 404（需重跑 OCR）；未真 OCR 手测。
- **CHANGELOG 草稿**：章节地址与引用只使用质量可用的 OCR；覆盖率不足/有待复核页时自动退回原生文字层，不重跑 OCR。

## T-20261211-37 · P2.5 迁移备份测试补齐（老产物 + .html sidecar）

- 用户可感知：无（仅测试）。
- 入口：新增 `test/migration-backup-p25.test.mjs`（**73** checks，纯 Node 临时库），未改源码。
- 覆盖：staging 边界（png/docx/tex/pdf.work/子目录/_PDF附件/拆片整本不入包）；zip 精确集合与 manifest/included.artifacts 一致；600KiB HTML 不截断；新库根逐字节还原；products/sessions/索引/sidecar；无 warning；二次打包/同根 skip 重导幂等。
- 验证：新测试 73、`migration-backup` 47、arch 零 diff（120/1596/1594/50/99）；未 build。
- 风险：真机打包/导入未手测；office 同 stem 的 `.pdf` 按 P2.4 契约仍作为 PDF 产物进包（lead 口径 a）。
- **CHANGELOG 草稿**：无用户可见变化（补齐迁移包边界回归）。

## T-20261211-38 · 笔记生成容忍少复制一段的地址（真机失败修复）

- 用户可感知：生成笔记时地址少一段（如把 `proof-thm-thm-2.3.2` 写成 `proof-thm-2.3.2`）不再整批作废；能唯一对应的自动纠正，对不上的**跳过该卡**并在笔记页提示「已跳过 N 张地址不符的卡片」；全部坏仍失败。
- 入口：`src/host/note-cards.js`（`resolveAddress`；`validateNoteCards({tolerateUnknown:true})`；唯一命中才改写，歧义不猜）；`src/host/note-task.js`（生成任务 tolerant、`task.warnings`/log、提示词加「地址逐字复制，proof/step 已含 thm-/lem-/cor- 段」）；`src/host/routes/notes.js`（`note-preview` 同样 tolerant，全坏返回 200 空页，坏结构仍 400）；`notes/view.js`（完成态警告行）；`locale.js` +1 键×2（`noteSkippedCards`）。
- 原因：真实任务 `note-4500cfb8`（代数学基础 c02）12 条 `proof-…` 地址少 `thm-`，严格校验整批失败；12/351 行，浪费整轮 token。
- 契约：`validateNoteCards` 新增可选 tolerant（默认 false 保持旧语义）；task 新增可选 `warnings`；locale zh **1596** / en **1594**；路由/存储/schema 不变。
- 验证：`note-cards` **190**、`note-task` **79**、`note-live-tab` **113**、`note-view` 80、`note-task-client` 137、`note-preview` 28、`note-absorb` 56、`notebook` 138、`stores` 127、arch 零 diff；全套 **111/111 绿**；重建 `client.js` **2,181,136 B（2130.0 KB）**，`client-build` 16 → 0。
- 风险：提示词旧句「未知地址整批作废」未改（模型更谨慎，行为已 tolerant）；实时预览遇到非地址类非法结构仍 400；未回放真实日志；未真机。
- **CHANGELOG 草稿**：生成笔记时地址少一段不再导致整批作废；能唯一对应的自动纠正，对不上的卡片跳过并在笔记页提示数量。

## T-20261211-39 · B2 修：生成期进度改读 Host 实时流（真机 274 秒只有已用时）

- 用户可感知：点「生成本章笔记」后，在模型第一步提交前也能看到「已接收 M 字 / L 行」随 token 增长；任务进入 running 即显示「已用时 0 秒 · 已接收 0 字 / 0 行」，不再长时间只剩「正在生成笔记… / 已用时 N 秒」。
- 入口：`index.js` 的 `sessionServices()` 新增内部 `watchAssistantStream(sessionId, listener)`（`ctx.on('agent/assistant-stream')`，按 `payload.agent.id` 过滤，返回 Cordis disposer）；`src/host/note-task.js` 新增 `streamTextOf`、`assistantTextOf` 兜底 `assistant/message|attempt` 的紧凑 `stream`、`liveStream` 只累加文本、`refreshProgress` 优先 live 流、running 起始写零进度、`finally` 退订。
- 原因：真实 274 秒任务里 `readSession` 只有已落盘的 `assistant/message`（10 条），没有 `assistant/chunk`；DSH 单步流式文本只走 Host `agent/assistant-stream`，旧 `assistantTextOf` 只认 `assistant/chunk`，所以单步长回答在 step 提交前 `progress` 永远 null。
- 契约：无新路由/locale/存储键；`sessionServices` 是插件内部对象，新增 `watchAssistantStream` 为 additive；`GET /pdfdesk/note-task` 的 `progress` 仍可选，只是 running 起就有。arch 零 diff（120/1596/1594/50/99）。
- 验证：`note-task` **85**（原 79，新增 live/stream-only/dispose 断言）、`note-task-client` 137、`note-live-tab` 113、`note-absorb` 56 全绿；`node --check` client/index/host 全 0；`arch-snapshot` 零 diff；`check-routes` 0；全套 **111/111**；未改 client.js（无需重建）。
- 风险/未覆盖：真实模型流式未在本机验证（测试用手动帧）；只累加 `text-delta`，只发 `block-end` 完整块的 provider 仍不会实时涨字；timeout/cancel 未单独断言 dispose；Host 改动需重载插件/重启 DSH；`note-task.test` 既有 scan 段偶发时序 flake（log 在 finally 异步写），与本片无关。
- **CHANGELOG 草稿**：生成章笔记时，「已用时」后面会实时显示已接收多少字/行（从 0 开始），不再等到模型整段输出完才出现。

## T-20261211-40 · N6b-1：笔记卡地址锚点 + 同文档深链

- 用户可感知：笔记页（实时预览与已保存笔记）里每张 source 已知卡的第一个 callout 是稳定锚点 `#addr-<地址>`，同文档里写 `[文字](#addr-thm-exr-1)` 能跳到对应卡片；一张卡有多个块时只有首块带 `id`，后续块带 `data-pdfdesk-address`，不会出现重复 id。地址不合法或本章 source 没有的卡不加锚点、不报错（`## 未归类` 卡仍按原有标题/地址显示）。
- 入口：`src/host/note-projection.js`（新增 `projectNoteDocument`；`cardCallouts` 增加 anchor sink；`projectNoteMarkdown` 保留原签名/字节）；`src/host/html-render.js`（`calloutAnchorAttributes`、`renderBlockquoteOpen`、`finalizeLinks` 的额外锚点白名单、`renderMarkdownFragment`/`renderMarkdownHtml` 新增可选 `callouts`）；`src/host/routes/notes.js` 的 `note-preview`/`note-html`；`src/host/note-cards.js` 导出 `isNoteAddress` 复用地址语法。
- 原因：N6b 双向互链第一步（spec §4 N6b-1）；笔记 HTML 之前只有 heading slug，卡片没有地址锚点。
- 设计：`callouts` 按渲染顺序一条对应一个**渲染出来的 callout**（空 block 不产生 callout，故不占位；无地址/坏地址/未知地址的卡仍占位 `{address:'',anchorId:false}`）；`address` 只在卡属于本章 source 且地址语法合法时给出（`contextOf` 的 `known:true`，`renderUnknown` 的 `known:false`），与 spec §3.1「只接受本章 source 已知地址」一致。同一卡第一块 `anchorId:true`，后续块 `false`。`html-render` 只让顶层 callout（`token.level===0`）消费下一条，普通引用/嵌套 callout 不消费；解析后先数顶层 callout，数量与 descriptors 不符则本页**不加任何锚点**（宁可无锚，不把地址挂到错误的卡上）。地址合法性复用 `isNoteAddress`。`finalizeLinks` 白名单 = heading slug + 本次实际生成的 `addr-*` id；缺失目标仍降级为文字。
- 契约：无新路由/locale/存储键/schema；`/pdfdesk/note-preview` `/pdfdesk/note-html` 响应形状、CSP、16MB 上限、no-store 不变；`projectNoteMarkdown` 字节不变（测试钉住）；arch 零 diff（routes 120 / zh 1596 / en 1594 / localStorage 50 / endpoints 99）。
- 验证：`node test\note-projection.test.mjs` → 0（104）；`note-html` → 0（44）；`html-render` → 0（106）；`note-preview` → 0（31）；`note-cards` → 0（190）；`note-task` → 0（85）；`artifact-html` → 0（50）；`imports` → 0（5）；`node scripts\check-routes.mjs` → 0；`node scripts\arch-snapshot.mjs` → 0；`node --check` 4 个改动源文件 + 4 个测试 → 0。未 build（无客户端改动）。
- 风险/未覆盖：
  - 未知地址卡不再有锚点：`## 未归类` 里若有旧地址卡，深链只能降级为文字；要链它得等 source 收录该地址（N6b-3 父级同样按本章 source 校验）。
  - 极端内容：若某个 block 的正文有一行以 `[!类型]` 开头，`prepareCalloutSource` 会把它当新 callout 拆开，`cardCallouts` 的 chunk 数会少于 HTML callout 数；数量校验会命中并让**整页**没有卡片锚点（链接降级为文字），不会错位。正常笔记正文（不以 `[!` 开头）不受影响；要恢复这类页的锚点，可按同一拆分规则在投影里补占位（未做）。
  - 多块卡只有首块有 `id`，后续块只有 `data`；DOM 形状是首块 `<div class="pdfdesk-co" id="addr-…" data-pdfdesk-address="…">` + 若干 `<div class="pdfdesk-co" data-pdfdesk-address="…">`。跳转到首块。
  - 跨文档/习题侧未做（N6b-2/3）；打印页未传 `callouts`，不带锚点（同文档跳转不受影响）。
- 回退：单个 commit 整体 `git revert`；只读投影/渲染，不改 notebook 与产物文件。
- **CHANGELOG 草稿**：笔记页里本章 source 已知的卡片现在有稳定的地址锚点，同文档里可以点击 `#addr-…` 直接跳到对应卡片；多块卡片的后续块不会产生重复 id，未归类的未知地址卡不生成锚点。

## T-20261211-41 · N6b-2a：习题地址 sidecar + article_pdf.addresses + 习题 seed 索引

- 用户可感知：生成习题解答时，模型可按 `##` 题节顺序把 P4 地址传给 `article_pdf`，产物旁多一份 `<stem>.addresses.json`；Markdown/PDF 与可见文本不变。习题会话的系统段会带一份「习题地址索引」。
- 入口：`src/host/article-tool.js`（`addresses` 可选参数、`headingCountOf`/`knownAddressesOf`/`addressItemsOf`/`writeAddressesSidecar`、发布成功后原子写 sidecar）；`src/host/base-session.js`（`exerciseAddressIndex`）；`src/host/routes/chapter.js`（仅 `mode==='exercise'` 追加到 chapterText/scanMap）；`src/host/backup.js`（`copyArtifactSources` 放行 `.addresses.json`）；`src/client/shared/locale.js`（`exerciseContract` zh/en 只改值）；`docs/PREFLIGHT.md`。
- 原因：N6b-2 需要给习题 HTML 提供题节地址；真实 c02 的题号/页码推断会错配，只能让模型显式给出并让 Host 校验。
- 契约：新 sidecar `format:1`，`{book,code,source:{size,mtimeMs},items:[{headingIndex,address}]}`；`source` 是写出的 md（非 PDF）；`headingIndex` 为 `^##\s` 的 0-based 序号（跳过围栏，`###` 不算）；地址须过 `isNoteAddress` 且在 `sourceIds` 内；无 source/未知/越界跳过并 warning，无有效项删旧 sidecar；`dry_run` 不写不删；backup 只放行 `.addresses.json`。无新路由/locale 键/存储键。
- 验证：`article-addresses` **31**、`seed-exercise-addresses` **20**、`article-exercise-default` 36、`migration-backup` **55**；`seed-attachments` 7、`seed-guide-page` 12；`check-routes`/`check-imports` 0；arch 零 diff（120/1596/1594/50/99）。
- 风险/未覆盖：章节文本 120k 上限可能把追加在末尾的索引裁掉（超长章）；旧客户端 `section:false` 分支不注入；无 `exr` 的章（如 c02 习题一）按 spec 无锚点、不猜；sidecar 写失败只 warning；md/pdf 复制失败时删旧 sidecar 的分支未单测；locale 值需重建 client。
- **CHANGELOG 草稿**：生成习题解答时可按题节记录章节地址；习题 HTML 会用这份地址给每道题加锚点，PDF 不变。

## T-20261211-42 · 分栏「＋」/笔记行点「笔记」开在本 pane（返修）

- 用户可感知：分栏下在左/右 pane 点 `＋`→「笔记」（或该 pane 工具条的笔记行），笔记 tab 出现在**这个 pane**，原 PDF 留在这个 pane 的 tab 条；100% 阅读器入口仍自动分栏、笔记在另一栏。
- 入口：`src/client/features/workspace/split.js` 两处 `onOpenNotebook(props.index === 0 ? 1 : 0)` → `props.index`（`PaneAddMenu` 笔记行、`SidePdfView` notes 行）；同步注释；`test/notebook-tab.test.mjs`、`test/note-live-tab.test.mjs` 断言更新并保留「100% 仍另一栏」。
- 原因：boss 2026-12-11 19:0x 手测——`＋` 加笔记回到另一栏，与同一 pane 的 `＋` 语义不符。
- 契约：无新路由/locale/存储；`layout.js#notebookOpenActions` 不动；`client.js` 需重建。
- 验证：`notebook-tab` 84、`note-live-tab` 113、`workspace-split` 213、`workspace-pane-chapters` 66、`client-modules` 9、`hook-bindings` 33；arch 零 diff。
- 风险：100% 入口行为不变（两处 `chapter.focus === 1 ? 0 : 1`）；真机需重载/重启。
- **CHANGELOG 草稿**：分栏里从哪个栏点「＋→笔记」，笔记就开在哪个栏；100% 阅读器仍会分栏把笔记放另一栏。

## T-20261211-43 · 右栏线 A：分栏 pane ⋯/右键菜单回归

- 用户可感知：分栏 PDF 的 pane 现在有 ⋯ 按钮和右键菜单，行集与右栏同一套（翻页/阅读/工具/缩放/模式/纸色/重载/显示工具条/文字增强）；右栏 ⋯ 与菜单保持不变；产物 pane 仍只禁疑问/mask，rail 与 `pdfdesk:side-toolbar` 不动。
- 入口：`src/client/features/reader/side.js`（`menuKey`、按 pane 裁剪菜单行、target 带 key、注册/注销 provider、右键 `openSideMenu`、隐藏后 ⋯ 手柄开菜单、pane 渲染 ⋯）；`src/client/shared/side-panel.js`（`sideMenuProviderOf`）；`src/client/app/plugin.js`（resolver）；`src/client/features/workspace/split.js`（`menuKey`）。
- 原因：boss 2026-12-11 拍板先做 pane 菜单回归；右栏退役后置，文字增强等入口不能丢。
- 契约：内部 `sideMenuProviders` 新增 pane key（additive），无新路由/locale/存储键/事件；右栏仍 `book:code`；arch 零 diff。
- 验证：`workspace-split` **226**、`client-modules` 9、`theme-scope` 7、`hook-bindings` 33；side 相关 10 条静态测试全 0；arch 零 diff。
- 风险：同章两 pane 靠 `pane:<index>` 唯一（未来多工作台同章会撞）；pane 卸载后菜单可能回退右栏 provider；右键手势与标注/框选优先级既有；窄 pane ⋯ 可能换行；未真机。
- **CHANGELOG 草稿**：分栏阅读页的每个栏都能用 ⋯ 或右键打开工具菜单，文字增强等入口回来了；右栏行为不变。

## T-20261211-44 · N6b-2b：习题 HTML 题节地址锚点（artifact-html 读 sidecar）

- 用户可感知：打开有 `<stem>.addresses.json` 的习题 HTML 时，对应 `##` 题节前有稳定锚点 `#addr-<地址>`，题节标题带 `data-pdfdesk-address`；同文档 `[文字](#addr-…)` 可跳；sidecar 缺失/过期/损坏时只是没有锚点，不报错；打印页不带锚点。
- 入口：新增 `src/host/artifact-addresses.js`（`addressesNameOf`/`parseHeadingAnchors`/`readHeadingAnchors`）；`src/host/html-render.js`（`h2HeadingLines`/`headingAnchorTargets`/`renderHeadingOpen`/`renderMarkdownFragment({headingAnchors})`）；`src/host/routes/artifacts.js`（`HTML_RENDERER_VERSION` 2→3、渲染前按实际 md 身份读 sidecar、只传给 `artifact-html`）。
- 原因：N6b-2 渲染半段；习题地址数据已由 N6b-2a 写入。
- 契约：sidecar 只读消费，形状/备份不变；无新路由/locale/存储键；`print-page` 不传 anchors；`HTML_RENDERER_VERSION` bump 会让旧生成 html 首次打开重渲；arch 零 diff。
- 验证：`html-render` **117**、`artifact-html` **66**、`note-html` 44、`article-addresses` 31、`article-exercise-default` 36、`imports`/`tools` 0；arch 零 diff；真实样本 38 个 `##` → 38 个锚点。
- 风险：缓存只认 md 身份，md 不变时手改 sidecar 不会触发已缓存 html 重渲（另一小片可把 sidecar 指纹写进 meta）；`headingIndex` 口径在 writer/renderer 双实现（测试已覆盖）；渲染端不重复校验 source（信任写入端）；旧 html 首次重渲一次。
- **CHANGELOG 草稿**：习题 HTML 的每道题现在有稳定地址锚点，笔记卡可直接跳到对应题；没有地址或地址与当前 Markdown 不匹配时不加锚点、不报错。

## T-20261211-45 · 调音师 A：离线只读 note-tuner CLI

- 用户可感知：无（开发者命令行 `node scripts/note-tuner.mjs`；用户侧不变）。
- 入口：新增 `scripts/note-tuner.mjs`（扫 `$DSH_HOME/pdfdesk/note-tasks/*.json`，支持 `--data-dir/--library/--since/--limit/--json/--help`）；新增 `test/note-tuner.test.mjs`。
- 原因：调音师第一片（boss 2026-12-11 19:3x 拍板 A）；本机 5 份日志全失败（c02×4、c04×1），合计 1,130,576 tokens、47m45s、0 卡落库，先把“哪里错、哪章反复重跑、成本多少”看清楚。
- 契约：只读、零模型调用、零 UI/路由/locale/存储改动；默认只输出元数据/错误码/行号/统计，**prompt/output 正文永不输出**；复用 `src/host/note-cards.js` 的 `parseNoteJsonl`/`validateNoteCards`，不复制第三套解析器；不改 `package.json`。
- 验证：`node --check scripts\note-tuner.mjs` → 0；`node test\note-tuner.test.mjs` → 0（**24/24**）；`node scripts\note-tuner.mjs --library lib-default --limit 5` → 0（真实 5 条：truncated 2、bad-cards/empty-block 1、bad-cards/unknown-address 2；total 1,130,576 tokens）。
- 风险/未覆盖：本机无成功样本（成功路径只有 fixtures）；预检 409（need-prefix/no-text/busy）在登记任务前返回、不写日志，tuner 看不到；日志不含 source ids/校验器版本，`bad-cards` 复验只能对当前 source + 当前 tolerant 契约；`accepted` 对 absorb 记的是 qa 块数而非写回卡数；日志 30 分钟 TTL 是内存任务状态（文件持久）；output 被截断保存时重解析会跳过并标 capped。
- **CHANGELOG 草稿**：无用户可见变化（新增开发用离线日志分析器）。

## T-20261211-46 · N6b-3 Host 半段：笔记/习题 HTML 注入固定桥脚本（消息协议 + gated）

- 用户可感知：笔记页与习题 HTML 现在能「点一下就把对照页叫出来」——点笔记卡标题、习题的 `##` 题节、或页内 `#addr-…` 链接，页面会把该地址报给所在分栏；父级再决定把对照文档放到另一栏并滚到那张卡/那道题。直接双击打开这些 `.html`（不在 iframe 里）时行为完全不变；打印页仍然只有打印脚本，没有任何桥。
- 入口：`src/host/html-render.js`（新增 `BRIDGE_TYPE_OPEN`/`BRIDGE_TYPE_FOCUS`/`BRIDGE_ADDRESS_PATTERN` 与固定 `BRIDGE_SCRIPT`；`documentHtml(title, body, mathCss, { bridge })` 追加可选第 4 参、打印脚本后再输出桥脚本；`renderMarkdownHtml({ bridge })` 透传，`renderMarkdownFragment` 仍不带任何 script）；`src/host/routes/artifacts.js`（`artifact-html` 渲染传 `bridge: true`；`HTML_RENDERER_VERSION` 3→4）；`src/host/routes/notes.js`（`note-preview` 与 `note-html` 传 `bridge: true`）；`vendor/markdown-it/README.md`（安全口径改为「打印脚本 + gated 桥脚本、fragment 无 script」）。
- 协议：页面 → 父级 `{ type: 'pdfdesk:open-address', address }`；父级 → 页面 `{ type: 'pdfdesk:focus-address', address }`。地址只接受 P4 形状 `^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$`，收发两端各自校验；点击目标 = `h2[data-pdfdesk-address]`、`summary.pdfdesk-co-title`、`.pdfdesk-co-title`、`a[href^="#addr-"]`（`#addr-` 链接优先取 href 的地址，其余取最近的 `[data-pdfdesk-address]`）。`window.parent === window` 直接 return；不自动发 ready；页内 `#addr-…` 保持默认跳转（不 `preventDefault`）；聚焦消息只做 `getElementById('addr-'+address)?.scrollIntoView({ block: 'start' })`。
- 原因：N6b-3 的 Host 半段（spec §3.4 / §4 N6b-3）；N6b-1/2 只给了锚点，页面还没有把点击送出去、也没有接住父级定位的手段。
- 契约：无新路由/locale/存储键/事件；`/pdfdesk/note-preview`、`/pdfdesk/note-html`、`/pdfdesk/artifact-html` 的响应形状、CSP（`script-src 'unsafe-inline'` 本就覆盖两段脚本）、16MB 上限、no-store 均不变；`print-page`（`src/host/print.js`、`routes/chapter.js`）未改、默认不带 bridge；`HTML_RENDERER_VERSION` 3→4 让旧生成 html 首次打开重渲一次（用户手写、无 sidecar 的 `.html` 仍原样返回、不注入桥）；`client.js` 未改、未 build。
- 验证：`node test\html-render.test.mjs` → 0（**137**，原 117：+脚本门控/固定内容/无危险 sink/fake DOM 点击与聚焦/print-page 无桥）；`node test\artifact-html.test.mjs` → 0（**69**，原 66；renderer fixture 3→4、旧版 3 重渲、生成页带桥、用户手写页不带桥、print-page 无桥）；`node test\note-html.test.mjs` → 0（**46**，原 44）；`node test\note-preview.test.mjs` → 0（**32**，原 31）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）；`node scripts\arch-snapshot.mjs` → 0（120/1596/1594/50/99 零 diff）；`node --check` client.js、index.js、`src/host/*.js`、`src/host/routes/*.js`、4 个改动测试 → 全 0。
- 风险/未覆盖：
  - **srcdoc 继承宿主 CSP**：笔记面是 `srcDoc`（`features/notes/view.js` 的 `NoteViewFrame`，`sandbox="allow-scripts allow-modals"`），按 CSP 规范继承嵌入页策略；实测当前 DSH Web 外壳响应头为 `script-src 'self' 'unsafe-inline'`，故内联桥应可执行；但同一头 `default-src 'none'` 且无 `img-src`，srcdoc 里 `data:` 笔记图会被拦（**既有问题，与本片无关**），客户端那片真机验证时要分清。
  - **旧 html 重渲**：renderer bump 后旧 `.html` 首次打开会重写为带桥版本（`.html.meta.json` 同步）；用户手写/无 sidecar 的页面保持原样；macOS/Windows 只读库或写失败仍是原有 500 路径。
  - **iframe 卸载/重载丢 focus**：桥不发 ready，父级必须在 `onLoad` 后自己发 `focus-address`；帧被替换/切 tab 后消息会被丢弃，需客户端在装载时重发。
  - **父级校验尚未实现**：本片只做页面端。客户端片必须校验 `event.source === frame.contentWindow`、`type`、地址形状与「本章 source 已知地址」，且目标 tab 未打开时 no-op、不自动新建（spec D3）。
  - 未真机、未重启 DSH、未 build client；桥的行为用 fake DOM（`vm` + 最小 `closest`）覆盖，未跑真实浏览器。
- 回退：单个 commit 整体 `git revert`；两处 `bridge: true` 与 `HTML_RENDERER_VERSION` 一并回退后旧页面照常服务。
- **CHANGELOG 草稿**：笔记页和习题 HTML 里点卡片标题、题目小节或 `#addr-…` 链接，会把对照文档调到另一栏并定位到对应卡片/题目；直接打开这些 HTML 或用打印页时没有任何脚本变化。

## T-20261211-47 · N6b-3 客户端半段：iframe 桥接收/发送 + 另一栏打开/聚焦

- 用户可感知：分栏里点笔记页的卡片标题/定理框，会把另一栏已打开的习题 HTML tab 切到前台并滚到对应题节；点习题 HTML 的 `##` 题节或卡标题，会把本章笔记 tab 打开/聚焦到另一栏并滚到对应卡片。两个方向都只在该章产物 tab 已经/可以打开时发生，目标不存在时什么也不做；100% 单栏里点笔记卡片不动作（没有另一栏，v1 不自动分栏）；直接打开 `.html` 或打印页时行为不变。
- 入口：新增 `src/client/features/workspace/address-bridge.js`（`readOpenAddress` 唯一消息门；`registerAddressFrame` 装载注册/卸载注销；`requestFrameFocus` 未装载时挂起、注册时投递；`counterpartHtmlTab` 纯查询；地址/类型/消息形状纯函数）；`src/client/features/workspace/split.js`（html iframe `ref`+`onLoad` 注册；每 pane 的 `message` 监听只认本帧；`openAddress(pane,address,kind,bookId,code)` 在另一栏 `openTab` 习题或 `notebookOpenActions` 笔记并 `requestFrameFocus`；两个 `SplitPane` 透传）；`src/client/features/notes/view.js`（`NoteViewFrame` 可选 `onLoad`；`NoteViewStage` 稳定 ref 回调 + 装载注册/卸载注销 + `message` 监听 + `onOpenAddress`；正式页与实时预览页都注册；100% 与分栏共用）；`src/client/app/panes/reader.js`（100% 笔记本 stage 传无操作 `onOpenAddress`，不自动分栏）。
- 协议/校验：只接受 `event.source === frame.contentWindow`、`type === 'pdfdesk:open-address'`、P4 地址 `^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$`；父级再核 `bookId`/`code` 与当前章一致，消息里不读取路径/产物名。父级 → 页面只发 `{ type: 'pdfdesk:focus-address', address }`、`targetOrigin='*'`；未装载时同一 `kind|book|code` 只保留最新一条，注册时消费一次；iframe 卸载/换 tab 时注销，避免向已替换窗口投递。库内没有本章 source 地址清单，客户端只能做形状 + 本章匹配（N6b-1 保证锚点只为本章已知地址生成）。
- 语义：显式「＋/笔记行」仍在原 pane 打开（19:0x 返修不变，相关静态断言未动）；笔记卡 → 习题只在**另一** pane 找 html tab，找不到 no-op，不移动同 pane 里未激活的 html tab；习题题节 → 笔记用 `notebookOpenActions` 在另一 pane 开/聚焦，同 pane 的笔记副本会被移过去，然后把 focus 消息交给（可能尚未 load 的）笔记 iframe。
- 契约：无新路由/locale 键/存储键/事件；`pdfdesk:workspace` schema/version 与 `SplitWorkspace` props 形状不变（`onOpenAddress` 是新增可选 prop）；不改 Host/sidecar/右侧栏/pane 菜单；`client.js` 未 build。
- 验证：`node test\address-bridge.test.mjs` → 0（**49**）；`node test\workspace-split.test.mjs` → 0（**241**，原 226）；`node test\note-view.test.mjs` → 0（**88/88**，原 80）；`node test\notebook-tab.test.mjs` → 0（**88**，原 84）；相关回归 `note-live-tab` 113、`note-task-client` 137、`chat-pane`、`html-tab`、`notes-review` 73、`workspace-chapters`、`workspace-layout`、`workspace-pane-chapters`、`workspace-tab-drag` 42、`panes-render` 7、`reader-note` 16、`split-role` 8、`split-plan`、`imports`、`theme-scope` 7、`note-html` 46、`artifact-html` 69、`html-render`、`note-preview` 32 全 0；`node scripts\arch-snapshot.mjs` → 0（120/1596/1594/50/99 零 diff）；`node scripts\check-routes.mjs` → 0（21 files / 36 context names）；`node test\client-modules.test.mjs` → 0（9）；`node test\hook-bindings.test.mjs` → 0（33）；`node --check` 4 个源（含新模块）+ 4 个测试 → 全 0。
- 风险/未覆盖：
  - **未 build client**（lead 统一 build）：`client.js` 仍是旧产物，`test\client-build.test.mjs` 的 sha 校验会失败，build 后应恢复；本轮未跑它。
  - **未真机**：srcdoc 继承宿主 CSP（同 Host 半段 46 的说明，`script-src 'unsafe-inline'` 时可跑；`default-src 'none'` 拦 data: 图是既有问题）；`event.source`/跨 origin 的 WindowProxy 身份、真实 iframe load 时序都靠 fake window 与静态断言覆盖，没在浏览器点过。
  - **同 pane 对照页不移动**：笔记卡 → 习题只认另一 pane 的 html tab；若习题 tab 停在发送页所在 pane 的 tab 条里（未激活），v1 no-op，不搬到另一栏——按「另一 pane 已有 … 没有则 no-op」实现，与通用「同 pane 移到另一栏」的措辞存在收窄，需真机确认是否要补。
  - **同一章两 pane**：notebook 每章一份、html tab 每 pane 可各一份；`counterpartHtmlTab` 取另一 pane 的第一份。两 pane 同章时消息按 `kind|book|code` 匹配，可能同时命中同一 key 的多个帧（理论上只有一份），多帧会各收一次。
  - **实时预览也注册**：生成中预览页若已渲染卡片，focus 消息会滚预览页；预览页未出现时挂起到正式页 load。若 Host 页面永远加载失败，挂起地址会留到下一次注册（新请求覆盖旧值）。
  - **无 source 清单**：父级不能验证地址确属本章 source，只能靠 Host 只为已知地址生成锚点 + P4 形状；未知地址在对面页面 `getElementById` 找不到，页面侧静默忽略。
  - 未改 `pdfdesk:workspace` 版本；旧的单栏记录不会因为本片多出 tab。
- 回退：本片是 3 个改动源文件 + 1 个新模块 + 3 个改动测试 + 1 个新测试的独立改动，`git revert`/回退工作树即可；不回退 Host 半段时，页面仍带桥脚本，只是没人监听，行为等同无桥。
- **CHANGELOG 草稿**：分栏里点笔记卡片或习题题节，会把另一栏的对照页切到前台并定位到那道题/那张卡；单栏、直接打开 HTML 和打印页行为不变。

## T-20261211-48 · 调音师接入开发期反馈（tuner-feedback）

- 用户可感知：无（开发者 CLI）。`note-tuner` 新增 `--feedback-dir` / `--no-feedback`，默认读取 `<dataDir>/tuner-feedback/*.{md,json}`，在人类报告末尾和 `--json` 的 `feedback`/`feedbackFiles`/`feedbackRefs` 字段中呈现。
- 入口：`scripts/note-tuner.mjs`；`test/note-tuner.test.mjs`。
- 原因：boss 明确「这类开发期反馈都应该生成并发给调音师」；本片把反馈目录接入分析报告，note 日志的脱敏/只读契约不变。
- 契约：反馈目录 `$DSH_HOME/pdfdesk/tuner-feedback/`（可用 `--feedback-dir` 覆盖，`--no-feedback` 关闭）；`.md` 整份正文/可选标题+tags/at；`.json` 接受 `{title,at,tags,text|content|body,taskId,book,code}`；坏文件跳过计数；反馈正文单条截断 2000 字；JSON 顶层新增字段为 additive；无新路由/locale/存储键/依赖。
- 验证：`node test/note-tuner.test.mjs` → **39/39**；`node --check scripts/note-tuner.mjs` → 0；既有 note 日志分类/脱敏断言不变。
- 风险：反馈正文会进 stdout（可能含个人信息/教材原文/路径），`--no-feedback` 可关闭；反馈目录不进备份；只扫顶层；`at` 缺省用 mtime；超长正文以文件为准。
- **CHANGELOG 草稿**：无用户可见变化（开发用离线分析器新增开发期反馈读取）。

## T-20261211-49 · 笔记生成/渲染：公式契约、类型识别、TOC、深色、重生成

- 用户可感知：新生成的笔记公式用 `$…$`/`$$…$$` 真正渲染；引理/推论/命题/习题不再统一显示「定理：…」双重前缀；笔记目录从「只有节」扩展为「节 + 参考型卡片（定义/定理/引理/推论/命题/公式/例子/题干）」，最多 200 条；笔记 HTML 可跟随 DSH 深色主题；「重新生成本章笔记」会替换旧导读块（答疑/习题/剪枝保留）。旧笔记需要重新生成一次才会应用新公式契约。
- 入口：`src/host/note-task.js`（prompt 公式契约、地址索引 `kind`、`replace` 合并）；`src/host/routes/notes.js`（`replace` 透传、`tocEntries` 透传）；`src/host/note-projection.js`（类型细分、TOC entries、source-known anchor）；`src/host/html-render.js`（`normalizeMathDelimiters`、typed callout 去重、显式 TOC、深色 CSS 变量与 `@media screen` 块）；`src/host/routes/artifacts.js`（`HTML_RENDERER_VERSION=5`）。
- 原因：boss 手测 c07 笔记：目录只有 1 节、公式 0 个（卡片里无 `$`）、引理/推论被标成定理；另反馈习题 HTML 的 `\[…\]` display 公式未渲染。
- 契约：`POST /pdfdesk/note-task` 的 `kind:'generate'` 新增可选 `replace:true`（默认旧行为）；`note-html`/`note-preview` 内部新增 `tocEntries` 参数（不新增路由/响应字段）；TOC 上限 200；`HTML_RENDERER_VERSION` 5（旧 artifact HTML 首次打开重渲）；无新 locale/存储键/schema。
- 验证：`note-task` **100**、`note-projection` **136**、`note-html` **57**、`html-render` **186**、`note-preview` **39**、`artifact-html` **70**、`note-task-client` 141；arch 零 diff（120/1596/1594/50/99）；全套 **116/116**。
- 风险：旧笔记不自动替换（需重新生成；`replace` 已在客户端入口带 `true`）；TOC 200 条打印可能过长；深色对比度未真机；KaTeX 字体在笔记 `srcDoc` 继承外壳 CSP 仍可能被拦（真机再定）；artifact HTML 深色本片未做、仍浅色；`HTML_RENDERER_VERSION` 5 会让旧缓存页首次重渲。
- **CHANGELOG 草稿**：笔记的公式、目录和类型标记都重做了——新笔记公式真正排版，目录可列定理/习题等条目，引理/推论/习题不再被标成“定理”，并支持深色主题；已有笔记点“重新生成”即可更新。

## T-20261211-50 · 分栏笔记入口、工具栏快速恢复、笔记深色注入

- 用户可感知：分栏 `＋` 菜单的「笔记」仍在**本栏**打开；分栏 PDF 工具条/笔记行的「生成本章笔记/查看笔记」回到**另一栏**；工具条隐藏时，浮动 `⋯` 旁多一个快速「显示工具条」按钮（不用先点菜单）；笔记页跟随 DSH 明暗主题。
- 入口：`src/client/features/workspace/split.js`（notes 行回另一栏；`menuKey` 保留）；`src/client/features/reader/side.js` + `src/client/app/theme.js`（快速恢复按钮，复用 `sideShowToolbar`/`annotIcon`，无新 locale）；`src/client/shared/theme.js`（`readThemeDark`/`useThemeDark`/`withDocumentTheme`）；`src/client/features/notes/view.js`/`panel.js`（srcDoc 注入 `data-theme`，打印不注入）；`src/client/features/notes/task.js`（生成 body `replace:true`）。
- 原因：boss 2026-12-11 20:3x 手测：`＋` 与 notes 行落点要分开；工具条隐藏后想一键恢复；笔记样式要跟 DSH 深色。
- 契约：无新路由/locale/存储键/事件；`pdfdesk:workspace` 不变；`client.js` 重建。
- 验证：`note-view` 92、`note-live-tab` 116、`notebook-tab` 89、`note-task-client` 141、`theme-scope` 10、`workspace-split` 244、`note-theme` 49、`client-build` 16；arch 零 diff；client.js **2148.9 KB**。
- 风险：切主题会重载笔记 iframe 并丢滚动；artifact HTML 仍浅色；快速按钮未真机截图（窄 pane/深色几何待手测）；notes 行回另一栏后与 `＋` 的分工需真机确认。
- **CHANGELOG 草稿**：分栏里从 `＋` 加的笔记留在本栏，从 PDF 工具条点“笔记/生成本章笔记”放到另一栏；工具条隐藏后 `⋯` 旁可一键恢复；笔记页支持深色主题。

## T-20261211-51 · 死代码清理（P0-1，无可见变化）

- 用户可感知：无（删不可达模块/无引用声明/死 CSS；locale 键未动）。
- 入口：`src/client/features/reader/blocks.js`（整文件）、`src/client/viewer.js`（整文件）、`src/host/print.js`（旧浅解析器 `markdownToHtml` 及仅它使用的 `escapeHtml`/`escapeAttr`/`inline`）、`src/host/pdf-source.js`（`readPdf`）、`src/host/book-wizard.js`（`booksFromPdfEntries`/`notesFromEntries`）、`src/client/features/ink/controls.js`（`NoteStyleMenu` 与 onBlur 里的死分支）、`src/client/app/theme.js`（5 行死选择器）、`test/html-render.test.mjs`（删旧解析器断言）；另删 `extractBackup`/`resetSplitJobs`/`fileExists`/`attachmentManifestPath`/`discardRestore`/`branchModes`/`clearReaderPages`/`THEOREM_KINDS`/`NO_LIBRARY` 9 个无引用声明。
- 原因：审计 P0-1；不可达模块与无引用声明，esbuild 已 tree-shake，删除不改变运行行为。
- 契约：无路由/locale/存储 schema/事件名变化；`arch` 零 diff（120/1596/1594/50/99）；`client.js` 重建 2,200,519 → 2,199,408 B（2147.9 KB）。
- 验证：改动文件 `node --check` 全 0；`arch-snapshot` 0；`check-routes` 0；`html-render` 185、`client-build` 16；全套 **116/116、30 s、0 失败**。
- 风险：外部脚本若直接 import 这些内部导出会断（均非公开包接口）；`test/html-render` 少 1 条旧断言（预期）；无数据迁移。
- **CHANGELOG 草稿**：清理不可达的旧阅读器/打印解析代码，阅读与打印行为不变。

## T-20261211-52 · 历史文档归档（无可见变化）

- 用户可感知：无（只移动历史记录，内容未改）。
- 入口：`docs/requirements/`→`docs/archive/requirements/`、`docs/reviews/`→`docs/archive/reviews/`、`docs/tests/`→`docs/archive/tests/`、`docs/changes/手测清单-2026-11-29.md` 与 `验收清单-2026-11-30.md`→`docs/archive/acceptance/`；新增 `docs/archive/README.md`；修正 `docs/todo.md` 指向归档的验收清单与交接。
- 原因：审计规则盘点；AGENTS 已把这些目录定义为历史记录，继续堆在 `docs/` 顶层会干扰五类权威。
- 契约：无代码/路由/locale/存储变化；`docs/DETAIL.md` 仍留在原位（`package.json` exports 与市场详情依赖它）；历史版本 `v*.md` 未动。
- 验证：`git status` 全部为 rename；文档链接人工核对（`docs/todo.md` 两处已改指向）；不改代码，未跑测试。
- 风险：仓库外旧链接仍可能指向原 `docs/reviews/` 等路径；历史内容未改，需要时按 `docs/archive/README.md` 找回。
- **CHANGELOG 草稿**：无（文档整理，不影响使用）。

## T-20261212-53 · 英文设置页补 2 个缺失键（P0-2a）

- 用户可感知：英文界面「设置 → 数据」的「模型附件」「图片请求缓存」不再显示原始键名。
- 入口：`src/client/shared/locale.js` en 表（`storageAttachments`/`storageImageCache`；zh 1116-1117 已有）。
- 原因：审计 §3.1/§7.2 的 locale 成对缺口；只补 en，不删键。
- 契约：locale 键结构新增 2 个 en 键（zh 不变）；arch `en=1596`（原 1594），其余 `routes=120 zh=1596 localStorage=50 endpoints=99` 不变。
- 验证：`node scripts/build-client.mjs --out client.js` 0（client.js **2148.0 KB**）；`node scripts/arch-snapshot.mjs --write` 0（`zh=1596 en=1596`）；`node test/client-build.test.mjs` 0（16）；`node test/chat-pane.test.mjs` 0（318）；`node --check client.js`/`index.js` 0。
- 风险：无行为/路由/存储变化；只影响英文文案。
- **CHANGELOG 草稿**：英文界面的设置/数据页不再显示 `storageAttachments`/`storageImageCache` 原始键名。

## T-20261212-54 · 删除 130 个死 locale 键（P0-2b，契约变更）

- 用户可感知：无（删的是 `src/` 无引用的内部文案键；界面、路由、存储与行为不变）。
- 入口：`src/client/shared/locale.js` 的 zh / en 字符串表（各删 130 行；6 空格缩进的 `key:` 与带引号的 `'conceptState.*':`，键值与顺序不动）；`test/chat-pane.test.mjs`（CHAT_KEYS 删 `chatReadonly` / `chatPickSession` / `chatSessionId` / `chatLoad`）、`test/concepts.test.mjs`（删 `conceptKnownButton` / `conceptKnownButtonHint` / `conceptKnownPopTitle` / `conceptKnownPopHint`，保留 `conceptShakyMark`）、`test/workspace-split.test.mjs:722`（paneKeys 删 `workspacePaneNoTranslation`）；`client.js` 重建；`test/arch/snapshot.json` 由脚本写出。
- 原因：审计 P0-2b（`.dsh-scratch/audit-2026-12-11/p02-extract.json` 的 `locale.unused`，130 个键）。这些键在 `src/` 里没有 `'key'` / `"key"` / `format('key')` 引用，只占键表与中英成对成本；P0-2a 新增的 `storageAttachments` / `storageImageCache` 不在删除范围，已保留。
- 契约：locale 键结构 **zh=1466 / en=1466**（原 1596 / 1596）；`routes=120`、`prefixRoutes=2`、`localStorage=50`、`clientEndpoints=99` 均不变；无路由/存储/事件/schema 变化。
- 验证：`node scripts/build-client.mjs --out client.js` → 0（client.js **2129.6 KB**）；`node scripts/arch-snapshot.mjs --write` → 0（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`），随后 compare 模式 → 0（snapshot ok）；`node test/client-build.test.mjs` → 0（16）、`node test/chat-pane.test.mjs` → 0（310；原 318，少 8 条 = 4 个死键 × 2 语言）、`node test/concepts.test.mjs` → 0（35）、`node test/workspace-split.test.mjs` → 0（244）、`node test/artifact-source-session.test.mjs` → 0（19）；`node --check client.js` / `index.js` → 0；130 键在 `src/` 的精确引号扫描 0 命中（唯一 backtick 命中是 `navigation.js:381` 注释里的选项名 `forceNew`，非 locale 调用）。
- 风险：仓库外脚本/旧文档若直接引用这些键名会失效（它们本就无 `src/` 引用）；`workspace-split.test.mjs` 的「中英两表成对」断言依赖 paneKeys，已按最小改动只去掉死键 `workspacePaneNoTranslation`，其余测试未动；无数据迁移。
- 回退：单 commit 整体 revert（含 `client.js` 与 snapshot），即恢复 1596/1596 与旧测试断言。
- **CHANGELOG 草稿**：清理 130 个不再被界面引用的旧文案键，中英键表保持成对；界面行为不变。

## T-20261212-55 · 删除 36 个死 CSS 类（P0-3，视觉零变化）

- 用户可感知：无（删的是审计确认无渲染点的选择器；界面、交互、路由、存储与文案不变）。
- 入口：`src/client/app/theme.js` 的 `CSS` 模板（`.md-book-wizard` … `.md-empty-path`）；`client.js` 重建；`test/concepts.test.mjs` 删除 1 条只断言死类 `.md-concept-buttons` 存在的 source-text 检查（35→34 checks）。
- 原因：审计 P0-3（`.dsh-scratch/audit-2026-12-11/css-verdict.json` 的 `dead`，39 个选择器 / 46 行）。这些选择器在 `src/` 中无 `className`、`classList` 或模板拼接引用；本片按规则清单删除 37 个清单项里的 36 个。共删 43 个规则块 / 45 行：42 条来自 `p02-dead-css-rules.json`，另 1 条是清单漏掉的 `@container pdfdesk (max-width: 620px)` 内 `.md-file-meta { display: none; }`（该 `@container` 只有这一条规则，空包装一并删除）。
- 契约：无路由/locale/存储/事件/schema 变化；`arch-snapshot` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）。
- 复核：36/37 个死类在 `theme.js` 中精确选择器 0 命中；`.md-badge-quiet` 仍剩 1 条 `.md-home .md-badge-quiet { … }`——它与 live 祖先类 `.md-home` 同处一个复合选择器，删掉死类会把规则变成 `.md-home` 而改变语义，按「绝不删含 live class 的规则 / 拿不准保留」留下并报告。`.md-digest` 的精确选择器已删，`.md-digest-text` / `.md-digest-actions` 是 live 前缀类，未动。全表已无仅由死类构成的选择器。
- 保留 2 个特殊项：
  - `.md-blank-page`（旧白纸壳，8 条规则）：与现役 `.md-canvas-capture` 并列在笔/橡皮光标规则里；这些规则同时含 live 选择器，删掉需单独确认。
  - `.katex-display`（KaTeX vendor 类）：只出现在 `.md-overlay-text-block .katex-display`，与 live `.md-overlay-text-block` 复合，故保留。另 `@keyframes md-desk-spin` 也保留——它仍被 live `.md-prefix-wait-spin` 使用。
- 验证：`node scripts/build-client.mjs --out client.js` → 0（client.js **2124.8 KB**）；`node test/client-build.test.mjs` → 0（16）、`theme-scope` → 0（10）、`workspace-split` → 0（244）、`settings-tabs` → 0（27）、`blank-sheet-file` → 0（37）、`chat-pane` → 0（310）、`concepts` → 0（34）；`node scripts/arch-snapshot.mjs` → 0（零 diff）；`node --check src/client/app/theme.js` / `client.js` / `index.js` → 0；全套 **116/116、31 s、0 失败**。
- 风险：删的是无渲染点样式，预期视觉零变化；`.md-badge-quiet` 的复合规则仍留在表里（本身也已无渲染点）。`client.js` 是构建产物，改动需重启实例才生效；本片未重启、未改 locale/路由；仅删了 `concepts` 里 1 条死类存在性断言。无数据迁移。
- 回退：单 commit 整体 revert（含 `client.js` 重建），即恢复 43 个规则块与 45 行。
- **CHANGELOG 草稿**：清理 37 个不再被界面使用的 CSS 选择器（43 个规则块），界面与交互不变；旧白纸壳 `.md-blank-page` 与 KaTeX 供应商类 `.katex-display` 暂留待单独确认。

## T-20261212-56 · notes 15 端点路由冻结（P2-1a，测试）

- 用户可感知：无（只新增测试；不改 `src/`、路由、存储、客户端）。
- 入口：新增 `test/routes-notes.test.mjs`（真实 `createHandler` + 临时库；15 条错误方法 → 405、缺参 400/404、3 条空库 200、未知路径 404、构造不抛）。
- 原因：`routes/notes.js` 即将拆成 7 个域模块；`arch-snapshot` 对 path 集合去重，重复注册抓不到，仓库内也没有测试构造 `createHandler`。本片把 15 个端点的现状冻结，后续每片复跑。
- 契约：无路由/locale/存储/事件/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）。
- 验证：`node --check test/routes-notes.test.mjs` → 0；`node test/routes-notes.test.mjs` → 0（29/29）；`node scripts/arch-snapshot.mjs` → 0；`node scripts/check-routes.mjs` → 0（21 files / 36 context names）；`node test/shelf-tree.test.mjs` → 0；全套 **117/117、0 失败**。
- 风险：只覆盖方法、缺参与空库读，不含 store 内容与写路径（写路径由既有 `note-*` 测试覆盖）；临时库在 `finally` 清理。
- 回退：单 commit `git revert`；纯测试，无运行时影响。
- **CHANGELOG 草稿**：无（开发测试）。

## T-20261212-57 · 抽出 questions 域（P2-1b，结构拆分）

- 用户可感知：无（纯搬家；handler 体逐字节相同，仅统一缩进）。
- 入口：新增 `src/host/routes/questions.js`（`createQuestionRoutes`）；`src/host/routes/notes.js` 删除 questions 块与 `readQuestions`/`writeQuestions` import；`src/host/routes.js` 注册；`test/note-task.test.mjs` / `test/note-absorb.test.mjs` 里硬编码的 `routes.length === 15` 改为只断言目标 route 存在（notes 域拆出后不再含 questions）。
- 原因：P2-1 把 `notes.js` 的 7 域拆成独立模块；本片是 questions 域。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 22 files / 36 context names。
- 验证：`node --check` 3 个源文件 → 0；`node test/routes-notes.test.mjs` → 0（29/29）；`node test/note-task.test.mjs` → 0（100）；`node test/note-absorb.test.mjs` → 0（56）；`arch`/`check-routes`/`shelf-tree` → 0；全套 **117/117、0 失败**。
- 风险：无行为变化；questions 的写路径仍由 store/client 测试与 S0 冻结覆盖。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-58 · 抽出 bookmarks 域（P2-1c，结构拆分）

- 用户可感知：无（纯搬家；handler 体逐字节相同，行首缩进未变）。
- 入口：新增 `src/host/routes/bookmarks.js`（`createBookmarkRoutes`；HEAD 的 `notes.js:193-225` 原样落到 `bookmarks.js:24-56`，sha `b1d2f34788bd7c9e`）；`src/host/routes/notes.js` 删除 bookmarks 块、其上方两行注释与 `readBookmarks`/`writeBookmarks` import（805 → 769 行）；`src/host/routes.js` 新增 `import { createBookmarkRoutes }` 与 `router.add(createBookmarkRoutes(context))`（挨着 `createQuestionRoutes`）。
- 原因：P2-1 把 `notes.js` 的 7 个域拆成独立模块；本片是 bookmarks 域（`/pdfdesk/bookmarks` 的 GET/PUT）。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 23 files / 36 context names。
- 验证：`node --check src/host/routes/bookmarks.js` / `notes.js` / `routes.js` → 0（`src/host/**` 全量 `--check` 也是 0）；`node test/routes-notes.test.mjs` → 0（29/29）；`node test/stores.test.mjs` → 0（127）；`node scripts/arch-snapshot.mjs` → 0；`node scripts/check-routes.mjs` → 0；`node test/shelf-tree.test.mjs` → 0（68）；全套 **117/117、0 失败**。逐字节核对：`git show HEAD:src/host/routes/notes.js` 第 193-225 行与 `bookmarks.js` 第 24-56 行 LF 归一后完全相同。
- 风险：无行为变化；bookmarks 的读写路径仍由 `stores.test.mjs`（bookmarks 组）与 `routes-notes.test.mjs` 的 405/400 覆盖。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-59 · 抽出 concepts 域（P2-1d，结构拆分）

- 用户可感知：无（纯搬家；三个 handler 体逐字相同，仅统一缩进）。
- 入口：新增 `src/host/routes/concepts.js`（`createConceptRoutes`，concepts / concepts/session / concepts/mark 三端点）；`src/host/routes/notes.js` 删除三块与原注释、`stores/concepts.js` import（-86 行）；`src/host/routes.js` 注册；`test/concepts.test.mjs:111` 的 source-text 读取路径改到新模块。
- 原因：P2-1 把 `notes.js` 的 7 域拆成独立模块；本片是 concepts 域。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 24 files / 36 context names。
- 验证：`node --check src/host/routes/concepts.js` / `notes.js` / `routes.js` → 0；`node test/concepts.test.mjs` → 0（34）；`node test/routes-notes.test.mjs` → 0（29/29）；`node test/stores.test.mjs` → 0（127）；`arch`/`check-routes`/`shelf-tree` → 0；全套 **117/117、0 失败**。
- 风险：无行为变化；concepts 的读写仍由 `concepts.test.mjs` 与 `stores.test.mjs` 覆盖；`links` 解构保留（year-stats 尚在 notes.js）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-60 · 抽出 journal / year-stats 域（P2-1e，结构拆分）

- 用户可感知：无（纯搬家；两个 handler 体逐字相同）。
- 入口：新增 `src/host/routes/journal.js`（`createJournalRoutes`，journal + year-stats 两端点）；`src/host/routes/notes.js` 删除两块与注释、`stores/journal.js`/`year-stats.js` import，并从 context 解构删 `links`；`src/host/routes.js` 注册；`test/year-stats.test.mjs:84` 的 source-text 读取路径改到新模块。
- 原因：P2-1 把 `notes.js` 的 7 域拆成独立模块；本片是 journal + 热力图年度统计。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 25 files / 36 context names。
- 验证：`node --check src/host/routes/journal.js` / `notes.js` / `routes.js` → 0；`journal-search` 11、`journal-find` 13、`year-stats` 23、`routes-notes` 29/29、`stores` 127；`arch`/`check-routes`/`shelf-tree` → 0；全套 **117/117、0 失败**；parity 15/15。
- 风险：无行为变化；journal 的写路径仍由 store/client 测试与 S0 的 405/400 覆盖。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-61 · 抽出 blanks 域（P2-1f，结构拆分）

- 用户可感知：无（纯搬家；handler 体逐字相同）。
- 入口：新增 `src/host/routes/blanks.js`（`createBlankRoutes`，GET/POST/PUT/DELETE 四方法）；`src/host/routes/notes.js` 删除 blanks 块与注释、`stores/blanks.js` 五函数 import（-80 行）；`src/host/routes.js` 注册。
- 原因：P2-1 把 `notes.js` 的 7 域拆成独立模块；本片是白纸域。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 26 files / 36 context names。
- 验证：`node --check src/host/routes/blanks.js` / `notes.js` / `routes.js` → 0；`node test/blank-sheet-file.test.mjs` → 0（37）；`node test/routes-notes.test.mjs` → 0（29/29）；`node test/stores.test.mjs` → 0（127）；`arch`/`check-routes`/`shelf-tree` → 0；全套 **117/117、0 失败**；parity 15/15。
- 风险：无行为变化；白纸的 8MB body 上限、404/409 错误码位点未动，S0 与 blank 客户端测试覆盖方法/缺参。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-62 · 抽出 book identity 域（P2-1g，结构拆分）

- 用户可感知：无（纯搬家；三个 handler 体逐字相同，仅换行符随新模块统一成 LF）。
- 入口：新增 `src/host/routes/book-identity.js`（`createBookIdentityRoutes`，126 行；book-ids / book-ids/repair / book-rename 三端点）；`src/host/routes/notes.js` 删除三块与注释、`book-ids.js`/`book-rename.js` import、死 import `rename`（`node:fs/promises`），并从 context 解构删 `libraries`/`invalidateCatalog`（532 → 430 行；模块头改成纯笔记域，工厂名 `createNoteRoutes` 不变）；`src/host/routes.js` 注册。拆完后 `notes.js` 只剩 4 条端口：notebook / note-task / note-preview / note-html。
- 原因：P2-1 最后一片；书 id 域（账本报告旧 id、repair 应用 old→new、整书重命名改标题/id/每个 per-book store）与笔记域无关，前者独占 `libraries` 与 `invalidateCatalog`。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 27 files / 36 context names。
- 验证：`node --check` 三个源文件 → 0；`node test/book-rename.test.mjs` → 0（33）；`node test/routes-notes.test.mjs` → 0（29/29，真实 `createHandler` 仍覆盖 book-ids / book-rename 的 405/400/200）；`node test/stores.test.mjs` → 0（127）；`node test/shelf-tree.test.mjs` → 0（68）；`arch`/`check-routes` → 0；笔记域回归 `note-task` 100 / `note-absorb` 56 / `note-preview` 39 / `note-html` 57 / `notebook-prune` 57 → 全 0。搬家 parity：`git show HEAD:src/host/routes/notes.js` 第 84–183 行与 `book-identity.js` 第 25–124 行归一 LF 后 sha256 前 16 位同为 `762778efe83b0b78`（100 行逐字相同，行首缩进也未改）。
- 风险：无行为变化；`notes.js` 已无 `book-ids` / `book-rename` / `collectBookIds` / `renameBook` / `libraries` / `invalidateCatalog` / `node:fs/promises` 字样，只有 4 条 `${PREFIX}/…`；book-ids/repair 的 500 错误码与 book-rename 的 404/409/400/500 分支原样落在新模块。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-63 · storage 15 端点路由冻结（P2-1h，测试）

- 用户可感知：无（只新增测试；不改 `src/`、路由、存储、客户端）。
- 入口：新增 `test/routes-storage.test.mjs`（真实 `createHandler` + 临时库/临时 data；13 条错误方法 405、13 条状态/形状、未知路径 404、构造不抛）。
- 原因：`routes/storage.js` 即将拆成 duplicates / reveal / import-snapshots / exports / backup 五个域（storage.js 保留 3 个 storage 端点）；`arch-snapshot` 对 path 集合去重，重复注册抓不到。本片把 15 个端点现状冻结，后续每片复跑。
- 契约：无路由/locale/存储/事件/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）。
- 验证：`node --check test/routes-storage.test.mjs` → 0；`node test/routes-storage.test.mjs` → 0（29/29）；`arch-snapshot` → 0；`check-routes` → 0（27 files / 36 context names）；`shelf-tree` → 0；全套 **118/118、0 失败**。
- 风险：只覆盖方法、缺参与空库/空 data 的读，不含 store 内容与写路径；`revealFile`/`revealDirectory` 注入空函数，测试不会打开资源管理器。
- 回退：单 commit `git revert`；纯测试，无运行时影响。
- **CHANGELOG 草稿**：无（开发测试）。

## T-20261212-64 · 抽出 duplicates 域（P2-1i，结构拆分）

- 用户可感知：无（纯搬家；handler 体逐字相同）。
- 入口：新增 `src/host/routes/duplicates.js`（`createDuplicateRoutes`，`GET /duplicates`）；`src/host/routes/storage.js` 删除 duplicates 块与注释、`scanDuplicates` import（-20 行）；`src/host/routes.js` 注册。
- 原因：P2-1 第二文件把 `storage.js` 的 15 端点拆成 5 个域（duplicates / reveal / import-snapshots / exports / backup），`storage.js` 保留 3 个 storage 端点；本片是 duplicates。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 28 files / 36 context names。
- 验证：`node --check src/host/routes/duplicates.js` / `storage.js` / `routes.js` → 0；`node test/routes-storage.test.mjs` → 0（29/29）；`arch`/`check-routes`/`shelf-tree` → 0；全套 **118/118、0 失败**。
- 风险：无行为变化；重复扫描逻辑仍在 `src/host/storage.js`，本片只搬路由。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-65 · 抽出 reveal 域（P2-1j，结构拆分）

- 用户可感知：无（纯搬家；handler 体逐字相同）。
- 入口：新增 `src/host/routes/reveal.js`（`createRevealRoutes`，`POST /reveal` + `POST /library/reveal`）；`src/host/routes/storage.js` 删除两块与注释、删 `revealDirectory`/`revealInFileManager` import 与 context 解构里的 `options`（-67 行）；`src/host/routes.js` 注册。
- 原因：P2-1 第二文件把 `storage.js` 的 15 端点拆成 5 个域（duplicates / reveal / import-snapshots / exports / backup）；本片是 reveal 域，两块连同注释原样搬走。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 29 files / 36 context names。
- 验证：`node --check src/host/routes/reveal.js` / `storage.js` / `routes.js` → 0；`node test/routes-storage.test.mjs` → 0（29/29）；`arch-snapshot`/`check-routes`/`shelf-tree` → 0；`node test/migration-backup.test.mjs` → 0（55 checks）；全套 **118/118、0 失败**。
- 风险：无行为变化；`POST /reveal` 本来就没有 `isSameOrigin`（与 `POST /library/reveal` 不同），按原样搬，本片不补。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-66 · 抽出 import-snapshots 域（P2-1k，结构拆分）

- 用户可感知：无（纯搬家；两个 handler 体逐字相同）。
- 入口：新增 `src/host/routes/import-snapshots.js`（`createImportSnapshotRoutes`，`GET /import-snapshots` + `POST /import-snapshots/restore`）；`src/host/routes/storage.js` 删除两块与注释、`../import-snapshots.js` import，并从 context 解构删 `invalidateCatalog`（-48 行）；`src/host/routes.js` 注册。
- 原因：P2-1 第二文件把 `storage.js` 的 15 端点拆成 5 个域；本片是迁移导入快照域。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 30 files / 36 context names。
- 验证：`node --check src/host/routes/import-snapshots.js` / `storage.js` / `routes.js` → 0；`node test/routes-storage.test.mjs` → 0（29/29）；`arch`/`check-routes`/`shelf-tree` → 0；全套 **118/118、0 失败**。
- 风险：无行为变化；恢复逻辑仍在 `src/host/import-snapshots.js`，路由只搬。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-67 · 抽出 export-packages 域（P2-1l，结构拆分）

- 用户可感知：无（纯搬家；四个 handler 体逐字相同）。
- 入口：新增 `src/host/routes/export-packages.js`（`createExportPackageRoutes`，`/exports`、`/exports/delete`、`/library-export`、`/pdf-export`）；`src/host/routes/storage.js` 删除四块与注释、`listExports`/`exportLibrary`/`exportPdfPack`/`stat` import（-127 行）；`src/host/routes.js` 注册。**现有 `src/host/routes/exports.js`（章导出 `createExportRoutes`）一行未动**——`exports.js` 名字已被占用，故本域用 `export-packages.js` / `createExportPackageRoutes`。
- 原因：P2-1 第二文件把 `storage.js` 的 15 端点拆成 5 个域；本片是打包产物域。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 31 files / 36 context names。
- 验证：`node --check src/host/routes/export-packages.js` / `storage.js` / `routes.js` → 0；`node test/routes-storage.test.mjs` → 0（29/29）；`node test/migration-backup.test.mjs` → 0（55）；`arch`/`check-routes`/`shelf-tree` → 0；全套 **118/118、0 失败**。
- 风险：无行为变化；章导出（`/export-chapter` 等 4 条）仍在原模块，未受影响。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-68 · 抽出 backup 域（P2-1m，结构拆分）

- 用户可感知：无（纯搬家；三个 handler 体逐字相同）。
- 入口：新增 `src/host/routes/backup.js`（`createBackupRoutes`，`/backup`、`/backup/settings`、`/backup/file`）；`src/host/routes/storage.js` 271 → 122 行，只剩 `/storage`、`/storage/clean`、`/storage/prune` 三条，imports/context 同步收窄；`src/host/routes.js` 注册；`test/migration-backup.test.mjs` 的 import 与调用改为 `createBackupRoutes`。
- 原因：P2-1 第二文件最后一片；backup / inspect / import / settings / download 组成独立的迁移包域。
- 契约：无路由/locale/存储/schema 变化；`arch` 零 diff（`routes=120 source=modules prefix=2 zh=1466 en=1466 localStorage=50 endpoints=99`）；`check-routes` 32 files / 36 context names；parity 15/15。
- 验证：`node --check src/host/routes/backup.js` / `storage.js` / `routes.js` → 0；`node test/migration-backup.test.mjs` → 0（55）；`node test/routes-storage.test.mjs` → 0（29/29）；`arch`/`check-routes`/`shelf-tree` → 0；全套 **118/118、0 失败**；15 个 storage.js handler 与基线逐行相同（parity 15/15）。
- 风险：无行为变化；`/storage` 保留的 `backup/` 注释是原 handler 文案，未改。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（模块拆分，无用户可见变化）。

## T-20261212-69 · T1 B4a：host 基础设施 JSDoc 形状收紧（类型试点）

- 用户可感知：无（只改 JSDoc/类型标注，不改运行时行为）。
- 入口：`src/host/config.js`（`ResolvedConfig` typedef、`source` 边界 cast）、`src/host/exports.js`（`ExportRecord`/`ExportJob` typedef、`startExportJob` 的 kind 联合补 `pdf-pack`、`revealInFileManager` 删除不存在的 `[options]` @param）、`src/host/http.js`（`sendBytes` 补第 6 个 `[cache]` @param，修 TS1016）、`src/host/notices.js`（`StoredNotice`/`Notice` typedef、sanitize 局部 cast）、`src/host/pressure.js`（`StoredPressure`/`PressureEntry` typedef、sanitize 局部 cast）。
- 原因：T1-0 的 1,343 errors 里大量 TS2339 来自 `unknown`/宽泛 object 后直接取字段；本批选 5 个基础设施文件做形状收紧试点，不改逻辑。
- 验证：5 文件 tsc 13/11/10/9/1 → **全 0**；全仓 **1,343 → 1,297**（本批 -46，含 `index.js` 与 `routes/export-packages.js` 的连带下降）；`node --check` 5/5；`node test/notices.test.mjs` 16、`node test/migration-backup.test.mjs` 55；`arch-snapshot`/`check-routes` 0；全套 **118/118**。
- 风险：`pressure.js`/`notices.js` 的 sanitize 里加了一个局部 cast 别名（`const stored = /** @type … */ (value)`），后续读 `stored.x`；运行时行为与原来完全相同。`exports.js` 的 `pdf-pack` kind 是补全既有分支，不是放宽类型。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无用户可见变化）。

## T-20261212-70 · T1 B2：stores 5 文件 JSDoc 形状收紧（类型试点）

- 用户可感知：无（只改 JSDoc/类型标注，不改运行时行为）。
- 入口：`src/host/stores/questions.js`（`StoredRect`/`Rect`/`StoredQuestion`/`Question`/`QuestionsBody`）、`concepts.js`（`StoredEvidence`/`Evidence`/`StoredConcept`/`Concept`/`MarkEntry`）、`links.js`（`StoredLink`/`Link`）、`pending.js`（`StoredPendingEntry`/`PendingEntry`）、`bookmarks.js`（`StoredBookmark`/`Bookmark`/`IndexedBookmark`）。
- 原因：T1-0 发现剩余 TS2339 多来自 `unknown` 参数经 `typeof === 'object'` 收窄成 `object` 后取字段；本批用「入参 `Stored*` typedef（字段 unknown）+ 校验后出参 typedef」配方试点 5 个 store。
- 验证：5 文件 tsc **16/15/12/11/10 → 全 0**（合计 64 → 0）；全仓 **1,343 → 1,233**（含 B4a 的 -46；本批 -64，另有 1 条连带）；`node --check` 5/5；`node test/stores.test.mjs` 127；全套 **118/118**。
- 风险：4 处边界 cast（`Record<string, unknown>` / `string`）都是给已存在表达式套 `/** @type */`，未新增语句、未改控制流；无 `@ts-ignore`/`@ts-expect-error`。无「必须改代码才能消」的错误。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无用户可见变化）。

## T-20261212-71 · 修复 question-crop / question-crops 的 path 未定义（P0）

- 用户可感知：框选疑问的「单张裁剪」与「整章批量裁剪」恢复；修复前两个接口都会 500，框选提问拿不到图。
- 入口：`src/host/routes/annotations.js` 两个 handler 各加 `const path = url.pathname`；新增 `test/question-crop-route.test.mjs`（5 checks，真实 `readJson`/同源/响应，stub 渲染器）。
- 原因：两个 handler 从 `routes.js` 搬出时保留了 `if (path === `${PREFIX}/question-crop`)`，但作用域里没有 `path`；请求到该行抛 `ReferenceError`，被 `routes.js` 外层 catch 变成 `500 internal`。
- 契约：无路由/响应体变化；两接口恢复 200；`arch` 零 diff（120/2/1466/1466/50/99）；`check-routes` 32/36。
- 验证：`node --check src/host/routes/annotations.js` → 0；`node test/question-crop-route.test.mjs` → 0（5/5：两端点注册、单张 200 + path、批量 200 + items/total/truncated、item id/path）；`arch-snapshot`/`check-routes` → 0；全套 **119/119、0 失败**。
- 风险：带尾斜杠的 `POST /pdfdesk/question-crop/` 仍会落入批量分支（dispatcher 匹配前去尾斜杠，但 handler 拿到原始 `url`）；真实客户端 `request('POST','question-crop')` 不带尾斜杠。未改 dispatcher，留作后续收口。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：框选提问的单张图片与整章批量图片恢复，不再报「裁剪失败」。

## T-20261212-72 · T1 B3-S1：四路由 bodyRecord 化（类型试点）

- 用户可感知：无（合法输入行为不变；畸形请求体的拒绝状态经 16/16 状态码 smoke 与 clean HEAD 一致）。
- 入口：`src/host/routes/shared.js` 新增 `RouteBody` typedef + `bodyRecord()` / `optionalRecord()`；`translation.js` 8 个 handler、`chapter.js` 的 `/render` 与 `/base-session`、`annotations.js` 7 个 handler、`exports.js` 3 个 handler 全部包裹；`chapter.js` 的 `/print-page` 走 `mutationBody`，本片未动。新增 `test/routes-shared.test.mjs`（12 checks）；`test/model-choice.test.mjs` 的 source-text 断言从旧 inline guard 改为 `optionalRecord(body.choice)`。
- 原因：T1 剩余 TS2339 主体是 `readJson` 返回 `unknown`/`object` 后直接取字段；按 B3 策略 A（`bodyRecord` + 每个消费点窄化）做 S1 四文件，目标 body 错误清零。
- 契约：无路由/错误码/文案/响应体变化；`arch` 零 diff（120/2/1466/1466/50/99）；`check-routes` 32 files / 36 context names。
- 验证：S1 四文件 errors **111 → 12**（其中 body 访问 **99 → 0**；剩余 12 条全非 body：translation `jobDir`、chapter `ocrQualityUsable`/`prepareChapterText`/`briefReason`、exports `export-status`）；全仓 **1,231 → 1,132**（-99），routes **192 → 93**；`node --check` 5/5；`routes-shared` 12、`question-crop-route` 5、`migration-backup` 55、`chapter-source-route` 41、`model-choice` 27；全套 **120/120**。
- 风险：畸形 body 的窄化按策略落地（book/code 非字符串 → `''`、`pages` 非数组 → `[]`、`choice` 非对象 → `null`），与旧 inline guard 的语义一致；`/shared-prefix` 的 null/typeof 分支压成 `action !== 'clear'`，状态码/文案不变。未新造校验器、未动 `context` 的 `@param {object}`（B3-4 再做）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型与请求体窄化，无用户可见变化）。

## T-20261212-73 · T1 B3-S2：environment / trash / attachments / pdf bodyRecord 化

- 用户可感知：无（合法输入行为不变；3 条 null body 从旧代码的 `500 internal` 变为 `400 invalid-body`/`bad-name`，属于「非对象 body 不崩 500」的既有口径，见风险）。
- 入口：`src/host/routes/environment.js`（4 个 readJson handler）、`trash.js`（3 个 readJson；`/trash-artifact` 的 mutationBody 未动）、`attachments.js`（上传 readJson；`/attachments/remove` 未动）、`pdf.js`（`/pdf-layout` 的 `payload` 别名）；统一 `bodyRecord()` + `typeof`/`Number`/`Array.isArray` 窄化。`ocr.js`/`addons.js` 走 `mutationBody`（any）且 body 错误 0，留到 B3-4。
- 原因：B3 策略 A 的 S2，清掉剩余 `readJson` 直连的 body 类 TS2339/TS2345。
- 契约：无路由/响应体/成功路径变化；S2 四文件 errors **59 → 11**（其中 body **48 → 0**），全仓 **1,132 → 1,084**（-48），files **115 → 113**，routes **93 → 45**；`arch` 零 diff（120/2/1466/1466/50/99）；`check-routes` 32/36。
- 验证：`node --check` 4/4；`trash-restore` 25、`trash-artifact-hardening` 33、`ocr-route` 20、`seed-attachments` 7；`arch`/`check-routes`/`shelf-tree` 0；全套 **120/120**；42 组请求体 smoke 中 39 组 status+code 与旧版一致，仅 3 条 null body 变化。
- 风险：`POST /split`（null body）500→400 invalid-body；`POST /split/cancel`（null body）500→400 invalid-body；`POST /trash-translated`（null body）500→400 bad-name。这是 record 化后不再对 null 解引用，符合策略「非对象 body 不崩 500」。残差 11 条全非 body（trash/pdf 的 resolveChapter 联合与 `reason`），归后续。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型与畸形请求体窄化；合法请求无可见变化）。

## T-20261212-74 · T1 B3-S3a：notes.js bodyRecord 化（any → RouteBody）

- 用户可感知：无（合法输入不变；畸形 `book: 42` 从 404 unknown-chapter 变为 400 invalid-book，仍是 4xx）。
- 入口：`src/host/routes/notes.js` 三个 POST handler（`/notebook`、`/note-task`、`/note-preview`）；`bodyRecord()` + `optionalRecord()`；`/notebook` 的 review `result` 改为 `pass`/`fail` 白名单局部变量，保证 `advanceReview` 只收联合类型；`/note-task` 的 `choice`/`card` 用 `optionalRecord`。
- 原因：B3-S3 起点。notes 的 30 个 `record.*` 今天来自 `context.mutationBody`（`@param {object}` → any），完全没被检查；record 化后由 tsc 真正检查，为 B3-4 收窄 context 做准备。
- 契约：无路由/成功路径/错误码/文案/响应体变化；T1 **1,084/113 不变**（notes.js 原 0 错误，本片是“把静默变成可检查”，不是降错误），routes 45；`arch` 零 diff（120/2/1466/1466/50/99）；`check-routes` 32/36。
- 验证：`node --check src/host/routes/notes.js` → 0；`routes-notes` 29、`note-task` 100、`note-absorb` 56、`notebook-prune` 57、`note-preview` 39、`note-html` 57；`arch`/`check-routes`/`shelf-tree` 0；全套 **120/120**。
- 风险：三个 POST 保留 `const body = await mutationBody(...); if (body === undefined) return; const record = bodyRecord(body)` 的写法，没有把 `bodyRecord` 套在 `mutationBody` 外——`mutationBody` 在 403/400 时先答完再返回 `undefined`，套外会吞掉哨兵。`book: 42` 的 404→400 是唯一已知状态差异；未收窄 `context` 的 `@param {object}`。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型与畸形请求体窄化，无可见变化）。

## T-20261212-75 · T1 B3-S3b：sessions / imports bodyRecord 化

- 用户可感知：无（合法输入行为不变；仅畸形 `bookId`/`code` 不再被 `String()` 强转，见风险）。
- 入口：`src/host/routes/sessions.js` 5 个 `mutationBody` handler（`/digest`、`/links`、`/links/remove`、`/pending`、`/pending/remove`）；`src/host/routes/imports.js` 2 个（`/book-import/inspect`、`/book-import/apply`）。统一 `bodyRecord(body)`；`/digest`、`/links`、`/links/remove` 的 `String(record.code ?? '')` / `String(record.bookId ?? '')` 改为 `typeof` 窄化。
- 原因：B3-S3 第二片（策略 A）。两文件的 47 个 body 访问点（sessions 29 / imports 18，按策略文档口径）今天来自 `context.mutationBody`（`@param {object}` → any），完全未被 tsc 检查；本片把它们落成 `RouteBody`，为 B3-4 收窄 `context` 做准备。
- 契约：无路由/成功路径/错误码/文案/响应体变化；T1 **1,084/113 不变**（sessions 6→6、routes/imports 1→1，全非 body；本片是“静默变可检查”，不是降错误），routes 45；`arch` 零 diff（120/2/1466/1466/50/99）；`check-routes` 32/36。
- 验证：`node --check` 2/2；目标测试 session-usage 24、session-record 50、session-modes 4、imports 图 OK（264 modules）；差分 smoke 32 checks 0 failure（真实 `createHandler`，before=HEAD 快照；403/400 哨兵单响应、null/标量 body、成功路径与 store 入参一致）；`arch`/`check-routes`/`shelf-tree` 0；全套 **120/120**（34 s）。
- 风险：畸形 `code`/`bookId` 不再经 `String()` 变字符串——例如 `code: ['c01']` 旧 404 unknown-chapter → 新 400 invalid-code（仍是 4xx），属策略 A 的畸形输入口径；合法请求无变化。保留 `const body = await mutationBody(...); if (body === undefined) return; const record = bodyRecord(body)` 的哨兵写法。未收窄 `context` 的 `@param {object}`（B3-4）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型与畸形请求体窄化，无可见变化）。

## T-20261212-76 · T1 B3-S3c：其余 14 个路由 bodyRecord 化

- 用户可感知：无（合法输入不变；61 组请求体差分 smoke 的状态码/错误码全同）。
- 入口：`src/host/routes/backup.js`（`/backup` 的 `include`/`settings`/`libraryRoots`/`strategy` 嵌套）、`library.js`（`/reorder`、`/libraries/add|active|remove`；`/shelves` 无 record 未动）、`artifacts.js`（`/trace-products`、`/artifact/reveal`）、`export-packages.js`（`/exports/delete`、`/library-export`、`/pdf-export`）；`concepts.js`、`storage.js`、`covers.js`（`payload` 用 `optionalRecord`）、`reveal.js`、`book-identity.js`、`blanks.js`、`bookmarks.js`、`import-snapshots.js`、`journal.js`、`questions.js`。统一 `bodyRecord(body)`；`String(record.bookId/code/day/session/book)` 改 `typeof`。
- 原因：B3-S3 第三片（策略 A）。这 14 个文件的 body 访问点来自 `context.mutationBody`（`@param {object}` → any），未被 tsc 检查；record 化后全部可检查。
- 契约：无路由/成功路径/错误码/文案/响应体变化；T1 **1,084/113 不变**（14 文件 body 错误 0；残差 5 条全非 body：artifacts `preview.reason` 联合 4 条 320/328、backup `settings` TS2353 1 条 81），routes 45；`arch` 零 diff（120/2/1466/1466/50/99）；`check-routes` 32/36。
- 验证：`node --check` 14/14；13 条目标测试全绿（migration-backup、migration-backup-p25、routes-storage 29、artifact-html、artifact-source-session、routes-notes 29、concepts、journal-find/search/toggle、book-rename、routes-shared 12、shelf-tree）；差分 smoke **61/61**（真实 `createHandler`，before=HEAD 170d0b5 快照；403/400 哨兵单响应、null/标量/嵌套 `groups`、200 成功路径与 store 入参一致）；`arch`/`check-routes`/`shelf-tree` 0；全套 **120/120**（32 s）。
- 风险：仅两处 policy §5.3 允许的 cast（`libraryRoots` 过滤后 cast `Record<string,string>`；`strategy` cast 联合以保持旧行为）；`/reorder` 用 `optionalRecord(record.groups)` 保持嵌套对象语义；`/shelves` 仍把 raw body 透传给 store；未收窄 `context`（B3-4）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型与请求体窄化，无可见变化）。

## T-20261212-77 · T1 B3-S3d：S1/S2 遗留 5 个 mutationBody handler record 化

- 用户可感知：无（合法字符串输入逐字节等价；仅畸形非字符串 code/key 不再被 `String()` 强转，见风险）。
- 入口：`chapter.js` `/print-page`、`trash.js` `/trash-artifact`、`attachments.js` `/attachments/remove`、`ocr.js` `/chapter-ocr`、`addons.js` `/addons/install`；统一 `bodyRecord(body)`，`code` 改 `typeof`，`ocr` 的 book/code 保持 `unknown` 直传 `resolveTarget`（它自己收窄），`addons` 的 key 改 `typeof`。
- 原因：S1/S2 当时把混合文件里的 mutationBody handler 留给 B3-4；若直接给 context 加类型，这 5 处会一次冒出 body 错误。S3d 是 B3-4 前最后一片 body record 化。
- 契约：无路由/成功路径/错误码/文案/响应体变化；T1 **1,084/113 不变**（chapter 10 / ocr 1 / trash 3 全非 body，仅行号位移；attachments/addons 0），routes 45；`arch` 零 diff（120/2/1466/1466/50/99）；`check-routes` 32/36。
- 验证：`node --check` 5/5；8 条目标测试全绿（ocr-route 20、trash-artifact-hardening、artifact-html、html-render、addons、seed-attachments、chapter-source-route 41、routes-storage 29）；差分 smoke **32/32**（before=HEAD 899e213 快照；403/400 哨兵单响应、null/标量 body、`/chapter-ocr` info/status/start、两处 documented diff）；`arch`/`check-routes`/`shelf-tree` 0；全套 **120/120**（33 s）。
- 风险：`chapter`/`attachments` 的 `String(code)` 改 `typeof` 后，`code: ['c01']` 由 404 unknown-chapter 变 400 invalid-code；`addons` 的 `key: 42` 由 `'42'` 变 `''`（仍 400 unknown-addon）；`trash` 原值直传 `resolveChapter`，行为不变；`ocr` 的 book/code 仍原值直传 `resolveTarget`，行为完全不变。合法输入与所有成功/错误响应未变。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型与畸形请求体窄化，无可见变化）。

## T-20261212-78 · T1 B3-4：RouteContext 收窄 context.mutationBody（B3 收口）

- 用户可感知：无（纯 JSDoc/类型，无运行时逻辑）。
- 入口：`src/host/routes/context.js` 新增 `RouteContext` typedef（`Record<string, any> & { readJson: typeof readJson, mutationBody: typeof mutationBody }`），`createRouteContext` 的 `@returns` 改 `RouteContext`；30 个 route 文件 / 31 个工厂的 `@param {object} context` 改 `import('./context.js').RouteContext`。
- 原因：B3 收口（policy §7.3）。S1–S3d 已把所有 body 站点 record 化，本片才把 `context.mutationBody` 从 `any` 变成 `Promise<unknown>`；顺序反转会让 177 个点同时爆。
- 契约：无路由/成功路径/错误码/文案/响应体变化；T1 **1,084/113 不变**（delta 0，无新增错误），routes 45；`arch` 零 diff（120/2/1466/1466/50/99）；`check-routes` 32/36。
- 验证：`node --check` 31/31；TS compiler API 探针确认 3 个工厂 `context=RouteContext`、`mutationBody` 为 `(req, res, limit?) => Promise<unknown>` 且 `isAny=false`；仓库外 probe 人为加 `body.nope` / `record.bookId.nope` 均报 TS2339 unknown；6 条目标测试全绿（routes-shared 12、session-usage 24、routes-notes 29、routes-storage 29、ocr-route 20、chapter-source-route 41）；`arch`/`check-routes`/`shelf-tree` 0；全套 **120/120**（33 s）。
- 风险：`RouteContext` 目前只把两个 body reader 精确化，其余成员经 `Record<string, any>` 仍是 any——刻意保住本片零新增错误；后续可逐成员收紧。`context` 不再是 `any`，新增 context 成员由 index signature 兜底，不必同步 typedef。未改运行时。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-79 · T1 B1-1：client/shared 类型错误清零（23→0）

- 用户可感知：无（类型注释 + 构建产物更新；`client.js` 重新构建，运行语义不变）。
- 入口：`src/client/shared/api.js`（`request`/`requestRaw` 的 `RequestInit`、`Error & { code?: string }`、`errorText` 的 unknown 别名）、`kit.js`（`KitSelect` props typedef 补 `className`/`title`/`local`）、`geometry.js`（`smoothStroke` 的 JSDoc 修正为 `[number, number, number?]`）、`heat.js`（`style` 落 record 后读 `palette`/`customColor`）、`color-field.js`（色标数组 `Array<[number, string]>`）、`trace.js`（`Window & { __pdfdeskDebug?: boolean }`）。
- 原因：B1 第一片。`src/client/shared` 的 23 errors / 6 文件全部是注释/类型与代码不一致；其中 `geometry.smoothStroke` 的 JSDoc 是**写错事实**（代码支持第三压力分量）。
- 契约：无路由/文案/行为变化；T1 **1,084/113 → 1,061/107**（-23，`client/shared` 0 errors）；`client.js` 重建为 2,176,535 B（+765 B），`client-build` 16/16。
- 验证：`node --check` 6/6；tsc 1,061/107；`heat-style` 73、`html-tab` 59；`arch`/`check-routes`/`shelf-tree` 0；全套 **120/120**（33 s）。
- 风险：`client.js` 的 diff 不是只改 stamp——esbuild 剥掉声明级 JSDoc，但**保留表达式位置的 `@type` 注释**，7 处 cast 让 bundle +37/−11 行、+765 B；逐 hunk 核对均为等价别名/括号（`info===reason`、`record` 仅在 object 时有值、`win===window`），运行语义不变。`errorText` 用类型别名而非 `typeof` 守卫，保留对任意抛出值的原行为。`requestRaw` 的 `init`/`timeout` 两处同模式修改是清零所必需。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-80 · T1 B1-2：client/shared 常量/别名/小工具补 JSDoc

- 用户可感知：无（纯注释；`client.js` 只有 stamp 变化）。
- 入口：`src/client/shared/storage-keys.js`（50 个 key 标 `@type {string}`）、`events.js`（11 个事件名 + `CROSS_BUNDLE_EVENTS` readonly）、`react.js`（7 个别名）、`links.js`、`note-style.js`、`desk.js`、`edit-kind.js`、`books.js`、`session-modes.js`、`plugin-context.js`（`ClientContext` typedef）、`host-ui.js`（`hostComponent`/`notifyHostUi`/`loadHostUi`）；`paths.js`/`chapter.js`/`pdfjs.js` 已完整未动。
- 原因：B1 第二片。14 个目标文件的导出注释从 150/201 覆盖到 **189/201**，本片文件 100%。
- 契约：无值/key 字符串/顺序/freeze/默认值/行为变化（token 级校验：14 文件 token 流与 HEAD 逐 token 相同）；T1 **1,061/107 不变**；`client.js` 只改 stamp 一行（2,176,535 B）；`client-build` 16/16。
- 验证：`node --check` 14/14；tsc delta 0；events 19、settings-request 6、session-modes 4、client-modules 9；`arch`/`check-routes`/`shelf-tree` 0；全套 **120/120**（33 s）。
- 风险：`react.js` 的 `typeof React.*` 在当前 T1 配置下是 inert（仓库没装 `@types/react`，React 解析为 any）；将来接真 React 类型时这批别名才会开始约束下游。`ClientContext` 写成 `get: (name) => any` + `on: Function`：`theme.js` 会 `ctx.on('theme/change', …)`，而 cordis `Context.on` 是 `keyof Events` 泛型，结构化类型无法只写 `string`；这样保持 delta 0。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-81 · T1 B1 收尾：client/shared 剩余导出文档

- 用户可感知：无（纯注释；`client.js` 只有 stamp 变化）。
- 入口：`format.js`（`formatTime`）、`side-panel.js`（7 个 `SIDE_*` 常量、`sideTabsReady`/`sideMenuReady`、`sideMenuProviders`）、`viewer-bus.js`（`viewerBus`/`VIEW_PUBLISHED`/`viewLinks`）、`paper.js`（`PaperInvertContext`/`usePaperInvert`/`PaperInvertProvider`）、`locale.js`（`LocaleTable` typedef，`zh`/`en`/`translate`）。
- 原因：B1 收尾。原 B1-3 的 8 个文件 recon 后发现 7 个导出文档已完整、只有 `formatTime` 缺注释，故与 B1-4（locale + 总线/context）合并为一片；B1 至此全部收口。
- 契约：无值/key/顺序/freeze/行为变化；T1 **1,061/107 不变**（delta 0）；`client.js` 仅改 sha256 stamp 一行（2,176,535 B）；`client-build` 16/16。
- 验证：`node --check` 5/5；tsc delta 0；workspace-split 244、workspace-chapters 52、settings-request 6、client-modules 9；`arch`（zh/en 1466）/`check-routes`/`shelf-tree` 0；全套 **120/120**（33 s）。
- 风险：`locale.js` 的 `zh`/`en` 标 `Record<string, string>`（已核 1,466×2 个值全为 string，tsc 会继续守住）；`paper.js` 的 context 标 `any`（仓库没有 React 类型声明，`React.createContext` 解析为 any，注释写明了 null 条件）；`side-panel`/`viewer-bus` 的对象/Map 类型是文档性的，不改变行为。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-82 · T1 B2 收尾：8 个 store/domain 文件 JSDoc 形状收紧

- 用户可感知：无（只改 JSDoc/类型；`client.js` 重新构建，运行语义不变）。
- 入口：`src/host/stores/notebook.js`、`blanks.js`、`state.js`、`source.js`、`products.js`、`annotations.js`、`shelves.js`、`src/host/domain/shelf-tree.js`；按 34843dd 的 B2 配方加 `Stored*`（字段 unknown）+ 校验后 `*` typedef，解析边界 cast `Record<string, unknown>`，消费点 `typeof`/`Array.isArray` 收窄。
- 原因：B2 试点只做了 5/16 个 store；本片收掉剩余 8 个有错误的文件（B2 余量 182 errors）。
- 契约：无值/schema/字段名/上限/错误文案/写入顺序/原子写变化；T1 **1,061/107 → 879/99**（-182，8 文件全 0）；routes 仍 45；`client.js` 重建为 2,176,596 B（`shelf-tree.js` 是 client 共享 domain，stamp 变 + 1 处 inline cast，+5/−2 行）；`client-build` 16/16。
- 验证：`node --check` 8/8；stores、notebook、notebook-prune、note-cards、products、chapter-source、reader-presence、shelf-tree、shelf-membership、shelf-actions 全绿；state/source/products 另跑 172 组差分 parity（`runtime parity ok`）；`arch`/`check-routes`/`shelf-tree` 0；全套 **120/120**（33 s）。
- 风险：`products.toProductRecord` 的 `sessionId`/`mode` 由 `=== undefined ? … .trim()` 改为 `typeof === 'string'`，上游 `.find` 谓词已保证 string|undefined，等价；`shelf-tree` 与 client 共享，**以后改 `src/host/domain/*` 也必须重建 `client.js`**（本片已踩到，`client-build` 先红后绿）；`groupsOf` 的 inline cast 会留在 bundle 里（语义等价）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-83 · T1 B4b：Host 顶层 36 文件 JSDoc 形状收紧

- 用户可感知：无（只改 JSDoc/类型；无 client.js 变化）。
- 入口：三组并行、文件不重叠。G1 注记流水线：`translate-job.js`、`note-cards.js`、`note-task.js`、`note-projection.js`、`base-session.js`（121 errors）；G2 路由装配：`routes/router.js`（`RouteInput` 输入边界 + 补 `addPrefix`/`matchPrefix`/`prefixPaths` 返回声明）、`pdf-source.js`、`engine.js`、`addons.js`、`update.js`、`typst-install.js`、`trace-products.js`、`book-rename.js`、`derived.js`、`render.js`、`storage.js`、`split-job.js`（46）；G3 工具/库：`libraries.js`、`article-tool.js`、`text-tool.js`、`ocr.js`、`chapter-text.js`、`index-source.js`、`pdf-stream.js`、`zip.js`、`page-tool.js`、`concept-tool.js`、`backup.js`、`artifacts.js`、`chapter-source.js`、`imports.js`、`python-install.js`、`html-render.js`、`typeset-preference.js`、`split-plan.js`、`artifact-addresses.js`（132）。
- 原因：B4b 收口；Host 顶层错误码以 TS2339 220 / TS2345 43 为主，根因是 options/返回对象缺 JSDoc 属性与 Node 类型边界。
- 契约：无 schema/字段名/错误文案/控制流/注册顺序/流式顺序变化；T1 **879/99 → 566/60**（36 文件自身 298→0，其余为连带：chapter 10→3、translation 1→0、index 12→10、routes/ocr 1→0 等）；routes 目录 **45→35**（pdf 8、context 8、sessions 6、artifacts 4、trash 3、chapter 3、exports/backup/imports 各 1）；`client.js` 2,176,596 B 不变（未改 client 源）。
- 验证：`node --check` 36/36；三组目标测试全绿（note-task 100、note-cards、note-projection、base-usage、branch-brief、routes-notes 29、迁移/ocr/imports 等）；`arch` 零 diff、`check-routes` 32/36；全套 **120/120**（40 s）。
- 风险：`routes/router.js` 用 `RouteInput` 放宽 **输入**（`handler: Function`，运行时本就 `typeof === 'function'` 校验），`match`/`matchPrefix` 仍返回 `RouteHandler`，派发点仍受三参检查；`zip.js` 把 `stages` 拆成 `transforms` 数组（顺序/对象/错误监听不变，`pipeline(source, ...transforms, writable)` 等价）；`pdf-stream`/`note-*` 的 union→可选属性袋在 `strictNullChecks:false` 下与旧判据等价；`translate-job` 的 `jobPath` 陈旧注释改为 `jobDir`（全文件 0 次读 `jobPath`，调用方传的正是 `jobDir`）；`render.js` 的 `execFile` 选项对象加 `ExecFileOptions` 断言保留 `stdio:'ignore'`（Node 类型不含但运行时需要）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-84 · T1 B5 R1：features 14 个叶子文件 props/返回类型

- 用户可感知：无（只改 JSDoc/类型；`client.js` 重新构建，运行语义不变）。
- 入口：3 组并行。A：`reader/view.js`（62）、`reader/page.js`（19）、`env/diagnostics.js`（28）；B：`shelf/shelf.js`（25）、`shelf/cover.js`（19）、`chat/status-bar.js`（14）、`chat/card.js`（7）、`heatmap/dialog.js`（10）、`heatmap/style.js`（7）；C：`split/dialog.js`（14）、`notes/view.js`（9）、`notes/task.js`（8）、`notes/review.js`（7）、`blanks/export.js`（8）。
- 原因：B5 R1，按 `b5-recon.md` 的“单点杠杆”先做低扇入叶子；237 errors 中 157 条集中在各文件最大的一处内联 props/`{object}` 注解上。
- 契约：无 props 解构/默认值/条件/h() 调用/事件处理变化；**只做加法**（只补 optional 字段、放宽而不收窄导出签名）；T1 **566/60 → 326/45**（-240：R1 14 文件 -237 + 3 条连带）；features 409→169；**app 侧 14 条不变**（boundary 2 / panes/dialogs 6 / plugin 5 / use-workbench 1）；routes 目录 35 不变。
- 验证：`node --check` 14/14；tsc 326/45；`client.js` 重建 2,178,071 B（+1,475，inline cast/等价别名），`client-build` 16/16；R1 目标测试全绿（address 62、reader-presence、paint-density、paint-queue、hook-bindings、empty-shelf、shelf-actions、heat-style、heat-style-render、chat-card、chat-pane、chat-status-bar、note-view 92、note-live-tab 116、notes-review 73、note-task-client 141、blank-export、split-plan、workspace-split）；`arch`/`check-routes` 零 diff；全套 **120/120**（34 s）。
- 风险：`notes/view.js` 的 `reviewOpen` 当前无调用方传（既有行为，未改）；`notes/review.js` 的 `isRecord` 改成 type predicate 后暴露一处既有 `dueAt` 类型谎报，用局部 `@type` 修正（求值不变）；`chat/card.js`、`chat/status-bar.js` 的局部 `record` 别名与属性读取等价；`split/dialog.js` 三处 props 字段按 `app/panes/dialogs.js` 实参写 optional，B6 可据此收紧；R1 计划里的 22 个 0 错同域陪跑文件**未改**（文档已齐，避免纯 diff）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-85 · T1 B5 R2：features 12 个零散错误文件

- 用户可感知：无（只改 JSDoc/类型；`client.js` 重建，运行语义不变）。
- 入口：`settings/clock.js`（6）、`env/env.js`（5）、`blanks/sheet-file.js`（4）、`reader/overlay.js`（4）、`sessions/record.js`（4）、`split/ranges.js`（3）、`insights/messages.js`（2）、`ink/state.js`（1）、`insights/window.js`（1）、`notes/task-store.js`（1）、`questions/history.js`（1）、`reader/geometry.js`（1）；`heatmap/card.js` 在 R1 后已 0 错，未动。
- 原因：B5 R2；这 12 个文件都是 1–6 条零散错误（null 收窄、`{object}` 太宽、参数联合不匹配），无“一处清零”杠杆，逐条按上下文处理。
- 契约：无 props 解构/默认值/条件/h() 调用/事件处理变化；只做加法，不收窄导出签名；T1 **326/45 → 293/33**（-33；features 169→136；**app 14 不变**）；routes 目录 35 不变。
- 验证：`node --check` 12/12；tsc 293/33；`client.js` 重建 2,178,712 B（+641），`client-build` 16/16；14 个 R2 目标测试全绿；`client-modules`/`hook-bindings`/`imports`/`panes-render` 0；全套 **120/120**（约 34 s）。
- 风险：`sessions/record.js` 两处局部 `@type` 补了 `artifact?: string`，根因是 `sessions/state.js` 的 `parseSessionTitle` `@returns` 漏了 `artifact`（R3 补上后可删）；`questions/history.js` 在唯一调用点把 `origin` 断言成 `'reader'|'side'`（R3 更干净的做法是把 props 字段写成联合）；`reader/overlay.js` 只用了一个 `const host = (window)` 类型别名，两处读 handle，行为不变。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-86 · T1 B5 R3：features 高扇入聚合器 + 收尾

- 用户可感知：无（只改 JSDoc/类型；`client.js` 重建，运行语义不变）。
- 入口：3 组并行。A：`reader/reader.js`（47）、`reader/side.js`（4）；B：`ink/marks.js`（24）、`ink/controls.js`（19）、`workspace/split.js`（3）、`workspace/layout.js`（2）、`chat/pane.js`（2）；C：`blanks/blanks.js`（18）、`sessions/create.js`（6）、`settings/prefs.js`（4）、`questions/questions.js`（3）、`settings/dialog.js`（2）、`sessions/state.js`（1）。另补两处跨文件残留：`chat/session-groups.js` 的 `modeOrder` 改 `readonly string[]`、`sessions/host.js` 的 `mode` 改 `string`。
- 原因：B5 收尾，按 `b5-recon.md` R3 先修高扇入聚合器的最大一处 props/`@returns`；ink 两文件是“把函数当对象用”，用 typedef 描述 `sketchPaths` 的 callable+cache 形状。
- 契约：无 props 解构/默认值/条件/h() 调用/事件处理变化；只做加法，两处内部 helper 的 `@param` 是等价放宽（`insideOf` 的 `EventTarget→Element`、`requestDeskSession` 的 mode 联合→string）；T1 **293/33 → 157/19**（-136：R3 135 + 1 条连带）；features 136→**1**（仅 `ink/rough.js` 的 TS2307，运行时注入 URL，按 recon 排除）；app 14→13（`use-workbench` 那条随 `parseSessionTitle.artifact` 消失）；routes 目录 35、packages 97 不变。
- 验证：`node --check` 15/15；tsc 157/19；`client.js` 重建 2,179,304 B（+592），`client-build` 16/16；R3 目标测试全绿（reader-presence、address 62、ink-document-scope、paint-*、workspace-split/layout/chapters、chat-pane、blank-open、session-record 50、settings-tabs、question-document-scope、hook-bindings 等）；`client-modules`/`imports`/`panes-render` 0；全套 **120/120**（约 34 s）。
- 风险：`reader/reader.js` 把 `stageRef/paneRef` 从 `Function` 改为 `object`（只读 `.current`，与 `reader/view.js` 的 ref 写法一致，调用方 props 为 any，无新错）；`ink/marks.js` 的 `SketchPathsFunction` 断言描述了 intended shape；**发现一个 B5 范围外的潜在运行时 bug**：`sketchPaths.cache` 全仓没有初始化（rough.js 加载成功且 roughness>0 时 `.cache.get` 会 TypeError），本片没有掩盖它，留作独立修复。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-87 · T1 B4c：routes 目录 35 条域形状残差清零

- 用户可感知：无（只改 JSDoc/类型与等价判别）。
- 入口：`routes/pdf.js`（8）、`context.js`（8）、`sessions.js`（6）、`artifacts.js`（4）、`trash.js`（3）、`chapter.js`（3）、`exports.js`（1）、`backup.js`（1）、`imports.js`（1）；另在 `src/host/backup.js` 的 `createBackup` 补 `settings?: object`、`src/host/imports.js` 的 `importSingle` 补 `maxBytes?: number`。
- 原因：B3/B4a 遗留的域形状残差。`strictNullChecks:false` 下 `if (!x.ok)`/`if (x.ok)` 对 `{ok:true}|{ok:false}` 联合**不收窄**，改用 `x.ok !== true` / `x.ok === true`（运行时等价，ok 只有 true/false），`.code/.message/.reason` 随之可读。
- 契约：无路由/状态码/错误码/文案/成功响应变化；routes 目录 **35 → 0**；全仓在本片起点 157/19 上 -35（B6 并行收尾后最终 **5/2**）。
- 验证：`node --check` 11/11；tsc routes 0；8 条目标测试全绿（routes-shared 12、routes-storage 29、chapter-source-route 41、question-crop-route 5、migration-backup、session-usage、ocr-route 20、artifact-html）；`arch` 零 diff、`check-routes` 32/36；另跑 shelf-tree/routes-notes。
- 风险：把 `context.js:411` 的 `if (match.ok)` 改为 `if (match.ok === true)`、`pdf.js` 的 `if (sent.ok)` 改 `=== true` 等 8 处等价判别；`answerAiFailure` 的 `@param {unknown}` 收紧成 `{ code?, message? } | null | undefined`；`engineToolEnv` 的 `const env = {}` 加 `@type {Record<string,string>}`。无表达式 cast、无 `@ts-ignore`。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-88 · T1 B6：app / index / host-ui / math-figure 收尾（T1 类型全量收口）

- 用户可感知：无（只改 JSDoc/类型；`client.js` 重建，运行语义不变）。
- 入口：`index.js`（7）、`src/client/app/boundary.js`（2）、`panes/dialogs.js`（6）、`plugin.js`（5）、`packages/math-figure/src/spec.js`（84）、`diagram.js`（6）、`geometry.js`（4）、`expr.js`（3）；另把 `features/reader/presence.js` 的 `startReadingPresence` `@returns` 改为 `() => void`，恢复 `plugin.js` 里被 `reader-presence.test.mjs` 源码钉住的 `ctx.effect(() => startReadingPresence(), …)` 原文。
- 原因：T1 最后一批。packages 的 97 条来自 spec 校验器的 `unknown`/`object` 形状；app/index 的 24 条是 cordis 事件名边界、`window` 扩展、boundary 的 `@this` 与 `run` 选项。
- 契约：无路由/文案/事件注册顺序/返回形状变化；T1 **157/19 → 5/2**（B4c -35、B6 -117；最终只剩 5 条工具链残差）；`client.js` 重建 2,179,547 B（+243），`client-build` 16/16；全套 **120/120**（约 34 s）。
- 验证：`node --check` 9/9；tsc 5/2；目标测试 panes-render/hook-bindings/bootstrap-view/settings-request/session-usage/events/client-modules 与 figure-types 29/figure-plot 28/figure-visibility 16/page-spec 15 全绿；math-figure 140 组差分 `0 mismatches`；arch 零 diff。
- 残差（工具链，非源码类型）：
  1. `src/client/host-ui-entry.js` 4×TS6142——`@deepseek-ai/dsh-client-ui-primitives/src/*.tsx` 未开 `--jsx`。干净修法是在仓库外 `.dsh-scratch/tools/tsconfig.checkjs.t1.json` 的 `paths` 加 4 条到 `lib/types/*.d.ts`（已验证可清 4 条），但属于 T1 冻结的验证基建，未擅自改。
  2. `src/client/features/ink/rough.js` 1×TS2307——`import('/pdfdesk/vendor/rough/rough.mjs')` 是 Host 运行时注入的绝对 URL，源码类型无法声明；要清需仓库外 `declare module`。
- 另发现（B5 范围外、本片未修）：`ink/marks.js` 的 `sketchPaths.cache` 全仓没有初始化，rough.js 加载成功且 roughness>0 时 `.cache.get` 会 TypeError；建议独立 P1 修复。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-89 · fix(ink)：初始化 sketchPaths.cache（P1，B5 发现）

- 用户可感知：手绘/形状笔在 rough.js 加载成功且 roughness>0 时不再因 `sketchPaths.cache` 未定义而 TypeError（此前首次读取必崩；rough 模块加载失败时一直走 clean 线，所以可能长期未暴露）。
- 入口：`src/client/features/ink/marks.js` 在 `sketchPaths` 函数声明后加 `/** @type {SketchPathsFunction} */ (sketchPaths).cache = new Map()`；新增 `test/ink-rough-cache.test.mjs`（7 checks：cache 存在、roughness 0/null、生成、命中、复用、不同 roughness 重算）。
- 原因：B5 R3 的 typedef 把 `sketchPaths` 描述成 callable + `cache: Map`，但全仓从未初始化这个属性；R3 的 cast 只是注释，运行时仍是 `undefined`。
- 契约：无 schema/接口/路由变化；`client.js` 重建 **2,179,600 B**；T1 仍 **5/2**（工具链残差）。
- 验证：`node --check`；新测试 7/7；`client-build` 16/16；全套 **121/121**（新增 1 个测试文件）。
- 风险：初始化发生在模块顶层函数声明之后，首次渲染前必然完成；`setRoughLib(null)` 时仍返回 null、不触碰 cache。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：修复手绘/形状笔在 rough.js 可用时首次绘制崩溃的问题。

## T-20261212-90 · fix(T2-0)：三条 strictNullChecks 真实缺陷守卫

- 用户可感知：①没有选中书库时点「整理提纲」，从原始 TypeError（routes 包成 502 digest-failed）变为明确中文「还没有选中的书库，请先在书架上选一本书」；②封面生成时若 2D 画布上下文不可用，跳过贴图而不是抛错中断（正常路径无变化）；③会话缺 header 时不再让拆分角色提示词 hook 抛错（降级为不注入）。
- 入口：`index.js` 的 `digestChapter`（`libraries.active()` 判空）；`src/client/features/shelf/cover.js` 的 `plate.getContext('2d')` 判空；`src/host/split-role.js` 的 `createSplitRoleSection` 回调先取 `session.header` 再读 `cwd`；`test/split-role.test.mjs` 新增「无 header」回归。
- 原因：T2（`strictNullChecks:true`）分诊确认的 3 条真实缺陷（其余 176 条为 JSDoc/窄化债务）。
- 契约：无路由/状态码/文案键/存储/schema 变化；digest 失败仍由 routes 包成 502，仅错误文案更明确。T2 **179 → 176**（本片 3 条清零；`index.js` 另有 8 条 `readingState` 推断属 T2-3）。`client.js` 重建 **2,179,659 B**（2128.6 KB）。
- 验证：`node --check` 4/4；T1 tsc **0**；T2 **176**（3 个目标文件 0）；`client-build` 16/16；`split-role` 9、`empty-shelf` 8、`bootstrap-view` 10；arch 零 diff（`120/2/1466/1466/50/99`）；`check-routes` 32/36；`shelf-tree` 68；全套 **121/121**（34.2 s）。
- 风险：封面拿不到上下文时该贴图不出现（与同文件 422 行分析路径一致）；digest 在无书库时仍是 502 但文案可读；split-role 对 header 非对象的会话降级为不注入。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：修复无选中书库时整理提纲的报错文案、封面贴图上下文缺失时的崩溃，以及会话缺 header 时的提示词装配异常。

## T-20261212-91 · T2-1：Host 工具/流水线 12 文件 strictNullChecks 清零

- 用户可感知：无（纯 JSDoc/类型收窄；运行语义不变）。
- 入口：`backup.js`（`included`/`report` 字面量 `@type`、`walkFiles` 的 `Dirent[]`）、`index-source.js`（`groupsOf(match)` 助手，10 条一起消）、`translation-cache.js`（`report`）、`translate-job.js`（`Promise<void>`、`failedPages: number[]`、`toolsDir` 必填）、`storage.js`（`report`）、`split-job.js`（`child: ChildProcess | null`）、`environment.js`（`pythonProbe`）、`html-render.js`（`env.pdfdesk` 的 `@type`）、`imports.js`（`maxBytes` 先归一 number；archive 的 `bucket` 分支）、`import-snapshots.js`（`exec?.[1]`）、`render.js`（`Promise<void>`）、`contracts.js`（`method` 先 `typeof`）。
- 原因：T2 第 1 片；12 文件 43 条（A 类 never[]/null 初始化为主，辅以 D 类窄化丢失与 F 类 Promise 提示）。
- 契约：无路由/状态码/文案/存储/schema 变化；`translate-job` 的 `toolsDir` 由可选改必填（唯一调用方 `routes/translation.js:260` 已传）；`import-snapshots` 的 `exec?.[1]` 只作用于已通过 `SNAPSHOT_NAME.test` 的名单，结果不变。
- 验证：`node --check` 12/12；T1 tsc **0**；T2 本片 12 文件 **0**（全仓 176→103，含并行 T2-2）；`migration-backup`/`migration-backup-p25`/`html-render`/`routes-storage`/`imports`/`chapter-index` 全绿；arch 零 diff、`check-routes` 32/36、`shelf-tree` 68；全套 **121/121**（33.2 s）。
- 风险：`groupsOf` 的 `{}` 兜底只在“正则匹配但无 groups”时触发，本模块所有模式都声明了命名组；`imports` 的 bucket 分支与原 `has/get` 等价；`readdir(...).catch(() => [])` 的 `Dirent[]` 标注只影响类型。
- 补漏（同片，紧随其后的小 commit）：`import-snapshots.js` 的 `readdir(...).catch(() => [])` 提成 `entries` 局部并显式标 `Dirent[]`——全量 T2 配置下本片 12 文件已 0，但最小子集 tsconfig 会把联合数组的 `filter` 回调推成 `never`；零运行时影响，故保留。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-92 · T2-2：Host 会话/笔记/OCR/路由 9 文件 strictNullChecks 清零

- 用户可感知：无（JSDoc 与等价收窄；错误路径文案不变）。
- 入口：`base-session.js`（`brief`/`chapterText` 可选、`pending` 存局部 const、`pageCount` 先 `typeof`）、`note-cards.js`（`blockMessage` 的 `code ?? 'bad-block'` 兜底、`toNotebookCards` 的 `meta` 守卫）、`note-task.js`（`liveStartOf` 判别联合 `{taskId} | {refusal}`、`chooseNoteText` 不可达 409 守卫、三处 `in` 收窄）、`note-projection.js`（`viewOf` 判空、`layout`/`output` 的 `@type`）、`book-wizard.js`（`row` 的 `@type`）、`ocr.js`（`requests` 归一、`job` 的 `@type`）、`routes/ocr.js`（`get ?? 0` / `?? 'unknown'`）、`routes/notes.js`（`result ?? undefined`）、`routes/artifacts.js`（`{ ...preview, ok: true }` 展开顺序）。
- 原因：T2 第 2 片；9 文件 30 条（D 类窄化、A 类字面量、C 类 null/undefined 为主）。
- 契约：无路由/状态码/文案/存储/schema 变化；`blockMessage` 的 `?? 'bad-block'` 在 `readBlock` 失败路径上不可达（失败必带 code）；`liveStartOf` 改判别联合只是注释级，调用点 `in` 收窄运行等价；`chooseNoteText` 新守卫在所有拒绝分支之后，不可达。
- 验证：`node --check` 9/9；T1 tsc **0**；T2 本片 9 文件 **0**（全仓 103，含 T2-1）；9 个目标测试 + 10 个相邻测试全绿（`note-task` 100、`note-cards` 190 等）；arch 零 diff、`check-routes` 32/36；全套 **121/121**（33.2 s，与 T2-1 合并态）。
- 风险：`routes/notes` 的 `null → undefined` 对 `advanceReview` 的 pass/fail 判定等价；`note-cards` 两处 `blockMessage` 兜底只在类型上补可空；`base-session` 的 `pending` 局部 const 与原 `options.pending` 同引用。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-93 · T2-3：stores/domain/index/packages 32 条 strictNullChecks 清零

- 用户可感知：无（JSDoc + 不可达守卫；`analyzeGroups`/`moveShelf` 不在 client bundle 里，`client.js` 仅 stamp 变化）。
- 入口：`index.js`（`ReadingMirror` typedef、`previousBook`/`previousChapter` 局部，8 条）、`stores/notebook.js`（`kind` 先 `typeof`、`dueAt ?? 0`，8）、`stores/source.js`（sanitizer 形参 `| undefined`、`filter(x => x !== null)`，7）、`domain/shelf-tree.js`（219 行 `next === undefined` 守卫、`moveShelf` 返回 `Shelf | null`，3）、`stores/products.js`（`made` 局部，1）、`stores/questions.js` / `state.js`（形参 `| undefined`，各 1）、`stores/blanks.js`（`StoredBlank.placement` 放宽 `StoredPlacement | null`，1）、`packages/math-figure/src/expr.js`（字母分支 `match` 判空，2）。
- 原因：T2 第 3 片；`index.js` 的 9 条里 557 已由 T2-0 修，本片剩 8。
- 契约：无路由/文案/存储 schema/写入字节变化；`blanks` 只放宽 typedef 以匹配现有 JSON 写出的 `null`（未改写入）；`shelf-tree` 的 `next === undefined` 在现有数据上不可达（dangling 分支先 break）；`math-figure` 的 `match` 判空是同一正则的不可达分支。
- 验证：`node --check` 9/9；T1 tsc **0**；T2 本片 9 文件 **0**（全仓 103→**71**）；`client.js` 重建 **2,179,659 B**（仅 stamp；`analyzeGroups`/`moveShelf` 被 tree-shake）；`client-build` 16/16；`stores`/`notebook`/`notebook-prune`/`products`/`chapter-source`/`shelf-tree`/`shelf-membership`/`shelf-actions`/`figure-plot`/`figure-types` 全绿；arch 零 diff、`check-routes` 32/36、`shelf-tree` 68；全套 **121/121**（34.5 s）。
- 风险：`Shelf` 返回类型放宽后无生产调用方（仅 test 读 `.shelf`）；`ReadingMirror` 收窄为具体结构（`book`/`chapter` 可 null）；`blanks` 的 `null` 仅为注释，读侧 `placementOf(unknown)` 不变。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-94 · T2-4：client A（聊天/书架/笔记/阅读器）37 条 strictNullChecks 清零

- 用户可感知：无（JSDoc/局部 const 收窄；仅“回调缺失”的不可达路径由抛错变 no-op）。
- 入口：`app/boundary.js`（`state.error` 标 `Error | null`、`render` 取局部 error 并保留非 Error 的 `String(error)` 兜底）、`features/chat/pane.js`（`chosen.bookId/code ?? ''`、`ChatPaneBody` 四个 props 必填、`queue.shift()` 判 undefined）、`features/shelf/shelf.js`（`onSelect` 必填、`onContextMenu`/`onRenameBook` 局部 const、`target.line` 先按 kind 取局部、`rank.get() ?? fallback`）、`notes/view.js`（`status` 先 `typeof number`、`onToggle` 局部）、`notes/review.js`（`reviewStepText` 收 `unknown`、`total ?? done`、`onToggle` 局部）、`notes/panel.js`（`onToggle` 局部）、`reader/page.js`（`currentPage` 先归一到 `current`）、`reader/view.js`（`margins` 补 `| null`、`onRefit` 局部）、`reader/reader.js`（`onStartChat` 必填）、`reader/side.js`（dual 分支内联 `typeof` 守卫）、`ocr/progress.js`（守卫改判 `target == null`，与 `key === ''` 等价）。
- 原因：T2 第 4 片；37 条（D 类窄化丢失 + B 类回调闭包丢窄化为主）。
- 契约：无路由/文案/存储/schema 变化；`client.js` 重建 **2,180,591 B**（2129.5 KB）；4 个 props 由 optional 改必填属纯类型（唯一调用方恒传）。
- 验证：`node --check` 11/11；T1 tsc **0**；T2 本片 11 文件 **0**（全仓 71→**34**）；`client-build` 16/16；目标 18 + 相邻 16 个测试全绿（含 `chat-pane`/`chat-chapter` 源码钉住）；arch 零 diff、`check-routes` 32/36、`shelf-tree` 68；全套 **121/121**（34.4 s）。
- 风险：`notes/panel|view` 的 `else if (onToggle !== null)` 与 `reader/side` 的 dual `typeof` 守卫，在“回调缺失”的不可达路径上由抛错变 no-op；`chat` 的 `?? ''` 只在 target 缺 `bookId/code` 的畸形数据上生效；`boundary` 对非 Error 的 `message` 读取有局部 cast。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-95 · T2-5：client B（墨迹/分栏/设置/会话/零散）34 条清零（T2 收口）

- 用户可感知：无（JSDoc/局部 const；仅设置迁移在旧键缺失时不再把 `"null"` 写进新键、`create` 在 `ocrTarget` 缺失时不再等待 OCR 的不可达路径）。
- 入口：`ink/controls.js`（`normalizeHex` 收 `string | undefined`；`draft.w/h` 先 `typeof`；`x/y` 先 `Number` 局部）、`ink/marks.js`（`unit.u0/v0` 改必填、3 个 note 回调局部 const）、`workspace/split.js`（`onNotebook`/`onOpenNotebook` 必填；`onMove` 的类型根因在 `tab-drag.js` 放宽为 `Function | null`）、`workspace/layout.js`（`placeTabActions` 的 `pane` 可选）、`sessions/host.js`（`requestDeskOpen` 的 `page` 可选）、`artifacts/artifacts.js` + `panel.js`（回调局部 const、`storedWorkspace` 与非空判断同表达式）、`settings/prefs.js`（`getItem(...) ?? ''` ×3）、`settings/dialog.js`（`null` 值只 `removeItem`，不再 `setItem`）、`sessions/record.js`（`mode` 先 `typeof`）、`sessions/state.js`（`getItem(...) ?? ''`）、`sessions/create.js`（`gateOnOcr && ocrTarget !== null`）、`blanks/export.js`（`Promise<void>`）、`env/diagnostics.js` + `shared/color-field.js`（回调局部 const）。
- 原因：T2 第 5 片（收口）；34 条；另有 3 个文件（`tab-drag.js`/`layout.js`/`host.js`）只改定义处 JSDoc 一行。
- 契约：无路由/文案/存储/schema 变化；`client.js` 重建 **2,181,327 B**（2130.2 KB）；`onNotebook`/`onOpenNotebook` 由 optional 改必填属纯类型（仓内构造点全传）。
- 验证：`node --check` 16/16；T1 tsc **0**；T2 全仓 **34→0**（exit 0）；`client-build` 16/16；18 个目标测试全绿（含 `workspace-tab-drag`/`workspace-split`/`blank-open`）；arch 零 diff、`check-routes` 32/36、`shelf-tree` 68；全套 **121/121**（34.1 s）。
- 风险：`settings/dialog` 的 null 跳过只在旧键缺失时触发（原逻辑会把字符串 `"null"` 写进新键）；`create` 的 `ocrTarget` 守卫不可达；`ink/marks` 的 `unit.u0/v0` 必填依赖所有构造点已传（渲染处仍 `Number.isFinite` 兜底）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：无（内部类型注释，无可见变化）。

## T-20261212-96 · P4-EN：英文课本裸行节标题索引（parser v2）

- 用户可感知：英文/OCR 课本章节索引不再漏节。真实 `Serre表示论`：c01 sections **0→6**（1.1–1.6）、c02 **0→7**、c07 **1→4**；跳页菜单里现在有各节可点。旧缓存会因 `parserVersion` 不匹配自动重解析。
- 入口：`src/host/chapter-source.js`（`NUMBERED_SECTION` 接受 `1.1`/`1.1.`/`1.1:`；新增 `isBareSection` 守卫；`PARSER_VERSION = 2`；`buildSourceRecord` 写 `parserVersion`）、`src/host/stores/source.js`（typedef/`sanitizeRecord` 保留 `parserVersion`，旧记录读 0）、`src/host/routes/chapter.js`（`/chapter-source` 缓存命中要求 `stored.parserVersion === PARSER_VERSION`，否则重解析+重写）。
- 原因：OCR 把节标题降级成裸行 `1.1 Definitions`，旧解析器只在 `§x.y` 或 `## x.y` 时认节；旧缓存没有解析器版本，升级后不会失效。
- 契约：无路由/端点/查询参数变化；SourceRecord **additive** `parserVersion`（旧记录读 0）；`format` 仍 1、`.pdfdesk/source` 路径不变；结果只是 sections 变多。
- 验证：真实 c01/c02/c07 OCR 重放 sections **6/7/4**；`chapter-source` 126、`chapter-source-route` 45、`stores` 127、`note-cards` 190、`note-projection` 136、`note-task` 100、`article-addresses` 31、`shelf-tree` 68；T1/T2 tsc **0**；arch 零 diff；`check-routes` 32/36；全套 **121/121**（33.6 s）。
- 风险：裸行天生有歧义（短句无句末标点、`?`/`!` 结尾、参考文献行 `1.2.3 Smith…`），守卫用编号点数/标题长度≤80/词数≤12/首字字母或 CJK/句末标点/标签词/同号去重；`labelLoss` 模式不认裸行（交给 `matchGarbledLabel`）。页眉若在 `buildLines` 的 repeated 噪声过滤里先被删掉，仍可能漏节——需重启后在真库复核，必要时放宽该判据。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：英文课本章节索引现在能识别没有 `##` 标记的 `1.1 标题` 节标题；旧缓存自动重解析。

## T-20261212-97 · OCR 设置文案 + 地址菜单双页号

- 用户可感知：①设置 OCR 区说明「笔记功能需要可检索文本、官方 OCR 按成功页计费价格稳定、建会话/生成笔记时统一识别一次、不需要逐章手动点」；②地址跳页菜单从 `第 N 页` 变为 `第 N 页 · pM`（章节页 + 书上印刷页），取不到页码范围时退回单页号。
- 入口：`src/client/shared/locale.js`（`settingsOcrBody`/`settingsOcrNote` zh/en 4 个值）；`src/client/features/reader/address.js`（`bookPageOf`、`AddressChip` 可选 `pages`）；`reader.js`/`side.js`/`workspace/split.js`/`app/panes/reader.js`/`sessions/create.js` 把目录章的 `pages`（如 `11-17`）传到 chip；`test/address.test.mjs` +11。
- 原因：boss 19:0x 反馈 OCR 设置说明不足、地址菜单要同时显示章节页与书页。
- 契约：无路由/存储键/locale 键变化（zh/en 仍 1466）；`client.js` 重建 **2,184,114 B**（2132.9 KB）；右栏旧 tab 恢复时没有 `pages` 参数则只显示章节页。
- 验证：`build-client` 886 ms；`client-build` 16/16；`address` 73、`settings-request` 6、`reader-presence` 17、`panes-render`、`hook-bindings` 33、`workspace-split` 244、`client-modules`；arch 零 diff（`120/2/1466/1466/50/99`）；`check-routes` 32/36；`shelf-tree` 68；全套 **121/121**（33.6 s）。
- 风险：书页从 catalog 的 `pages` 首数字推算（章页 1 ↔ 书页 start）；无目录行（整本/外来章）或解析失败只显示章节页；` · pM` 是字面而非新 locale 键，arch 计数不变。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：设置里的 OCR 说明现在解释为什么需要 OCR、官方计费与统一建立时机；跳页菜单同时显示章节页与书上印刷页。

## T-20261212-98 · HTML 产物响应层主题盖戳（HTML 阅读体验 1/4）

- 用户可感知：下一步客户端可在 HTML 产物请求上带 `?theme=dark|light`，页面在**响应层**盖上主题戳，磁盘缓存与用户自带 `.html` 的字节不变。本片先把 API 就绪（界面接入见后续片）。
- 入口：`src/host/routes/artifacts.js`（`HTML_THEMES` 白名单、`themeOf`、`stampHtmlTheme`、`sendHtmlDocument(response, body, theme)`、`/artifact-html` 读 `theme` query）；`test/artifact-html.test.mjs` +4。
- 原因：HTML tab 是裸 iframe，深色 CSS 已存在于 `html-render.js` 的 `html[data-theme]`，但磁盘页面无法带客户端主题；在响应副本上盖戳可不动共享缓存。
- 契约：additive 查询参数 `theme=dark|light`；磁盘 `<stem>.html` 字节不变；CSP/no-store/16MB/meta 过期逻辑不变；无路由数量/端点/存储键/locale 变化。
- 验证：`artifact-html` **74/74**；T1/T2 tsc **0**；arch 零 diff（`120/2/1466/1466/50/99`）；`check-routes` 32/36；`node --check` 通过。
- 风险：每请求多一次 UTF-8 解码/编码（16MB 上限内）；首个 `<html` 落在注释等异常结构时找不到标签就原样返回；非法主题值不反射（不注入）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：HTML 产物可按请求附带深色/浅色主题，而不改写磁盘上的共享文件。

## T-20261212-99 · 修复「打开 PDF」点亮文档 tab（焦点 bug）

- 用户可感知：分栏里有笔记等其它标签页时，从章节页「打开 PDF / 继续阅读」进入 100% 会显示 PDF 本身，而不是焦点 pane 当前点亮的笔记 tab；译文入口点亮译文 tab。
- 入口：`src/client/features/workspace/layout.js` 新增纯函数 `chapterOpenActions(chapter, key, tab)`（无条件 `openTab` 焦点 pane + `setLayout(single)`）；`src/client/features/sessions/navigation.js` 的 `openPdf` 改用它（`layoutTabOfDocument({name:'',variant})`）；新增 `test/chapter-open.test.mjs`（32），`test/workspace-split.test.mjs` 旧 seam 断言同步。
- 原因：`openPdf` 只切单栏、不点亮文档 tab；100% 主栏画的是焦点 pane 的 lit tab（`app/panes/reader.js:212-230`），焦点在笔记时 PDF 被盖住——即用户说的“有概率 / 焦点影响”。
- 契约：无路由/存储键/locale/schema 变化；`client.js` 重建 **2,184,680 B**（2133.5 KB）。
- 验证：`chapter-open` 32、`workspace-split` 244、`notebook-tab` 89、`workspace-chapters` 52、`workspace-layout` 120、`workspace-pane-chapters` 66、`panes-render`；T1/T2 tsc **0**；arch 零 diff（`120/2/1466/1466/50/99`）；`check-routes` 32/36；`shelf-tree` 68；全套 **122/122**（33.7 s）。
- 风险：打开 PDF 后焦点落到 reader 所在 pane，另一个 pane 的笔记 tab 在 100% 条暂不可见（符合单栏预期）；`openNotebook`/`tabs.js` 的“打开笔记”路径未动，已用 `notebook-tab` 回归。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：修复分栏里有笔记等标签时，从章节页打开 PDF 会显示成笔记标签的问题。

## T-20261212-100 · article_pdf 支持 `markdown_path`

- 用户可感知：模型可以把一个**已写好的 `.md` 路径**交给 `article_pdf` 直接排版，不必把正文塞进工具参数；只影响排版入口，不改变产物格式。
- 入口：`src/host/article-tool.js`（schema 加 additive `markdown_path`；`body === ''` 分支只收 `.md`；优先级 `markdown > markdown_path > include > reuse_last`；标题取文件名 stem 过 `safeArticleTitle`；`bodyFrom='path'`、建议文案加 path 分支）；`src/host/artifacts.js` 导出 `isInside` 复用路径判断；`test/article-exercise-default.test.mjs` +4（本章产物命中、越界、`.pdfdesk`、markdown 优先）。
- 原因：backlog 项；`reuse_last` 只覆盖“失败后改暂存稿再排”，没有任意路径入口。
- 契约：工具入参 schema additive（模型可见）；不新增路由/存储键/locale。安全边界：`resolve + realpath` 后必须落在①本章产物目录、②本会话暂存目录、③书库根；拒绝 `.pdfdesk/**`（本会话暂存除外）；只收 `.md`；文件字节/字符上限复用 `MAX_ARTICLE_CHARS`。
- 验证：`article-exercise-default` **40/40**（36+4）；T1/T2 tsc **0**；arch 零 diff（`120/2/1466/1466/50/99`）；`check-routes` 32/36；`node --check` 通过。
- 风险：UNC 路径未覆盖；正文 `trim` 后文件前导空行会让“md 第 N 行”偏移；书库根允许 = 别章内容可排进本章产物（写栅栏仍只管写，模型需自己负责引用来源）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：`article_pdf` 现在接受 `markdown_path`，可直接排版已有 Markdown 文件。

## T-20261212-101 · 反色快捷按钮三态（auto → on → off → auto）

- 用户可感知：阅读器顶栏与右栏的反色快捷按钮从两态改为**三态循环**（跟随深色主题 → 始终开 → 始终关 → 跟随深色主题）；按钮 title/aria-label 显示当前模式，不再在 auto 下点一次就把「跟随主题」静默改成「始终关/开」。
- 入口：`src/client/features/settings/prefs.js`（新增纯函数 `nextPaperMode`，`read/write/usePaperMode` 与事件、键名不动）；`src/client/features/reader/reader.js`（顶栏按钮）；`src/client/features/reader/side.js`（右栏按钮 + ⋯ 菜单行）；新增 `test/paper-mode.test.mjs`（20）。
- 原因：`pdfdesk:paper-mode` 只有设置下拉与快捷按钮两条写路径；快捷按钮两态会覆盖 `auto`，造成“改过跟随主题又变回始终关”。
- 契约：无存储键/事件名/locale 键变化（复用 `paperInvertAuto/On/Off` 值）；`client.js` 重建 **2,185,431 B**（2134.2 KB）。
- 验证：`paper-mode` 20、`settings-request` 6、`reader-presence` 17、`hook-bindings` 33、`panes-render`、`client-modules`、`workspace-split` 244 全绿；T1/T2 tsc **0**；arch 零 diff（`120/2/1466/1466/50/99`）；`check-routes` 32/36；全套 **123/123**（33.7 s）。
- 风险：深色下 `auto` 与 `on` 外观相同，首次点击可能只觉得 title 变了（第三下才回 auto）；右栏 ⋯ 菜单的 label 改为“反色阅读 · 当前模式”，去掉了原来的勾。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：反色快捷按钮改为三态循环，跟随深色主题不会再被快捷点击静默覆盖。

## T-20261212-102 · 按需生成卡片 Host API（N7a）

- 用户可感知：本片只提供 API（客户端「生成卡片」按钮下一片接）；有 `pdfdesk-card` 围栏时**本地解析 0 token**，没有围栏才走一次**45s 上限的短调用**（不 fork、不带历史、不挂 preset、不写 sessions/notebook）。
- 入口：新增 `src/host/answer-card.js`（`extractCardFence`/`answerCardFromFence`/`answerCardPrompt`/`generateAnswerCard`）；`src/host/routes/notes.js` 注册 `POST /pdfdesk/answer-card`；新增 `test/answer-card.test.mjs`（70），`test/routes-notes.test.mjs` 30；`test/arch/snapshot.json` routes **120→121**（endpoints 仍 99）。
- 原因：N7a（笔记重构）——答疑回答下的「生成卡片」要按需、便宜、不阻塞下一问；围栏本来就由 qa 契约产出，能本地做就不花 token。
- 契约：新增路由属冻结契约变更（boss 已拍板笔记重构）；请求 `{book,code,address,text}`；200 `{ok,card,source}`；422 `bad-card`/`address-mismatch`；502 `card-model-failed`；413 文本超 20KB；409 无文本源；503 无服务/模型。**不写 notebook/sessions.json/任务表**；不新增存储键/locale。
- 成本：短调用 prompt 约 0.9–1.1k tokens、输出约 200 tokens；45s 超时；失败回 idle 零落盘。
- 验证：`answer-card` **70/70**、`routes-notes` 30/30、`note-task` 100、`note-cards`；T1/T2 tsc **0**；arch `routes=121`、其余零 diff；`check-routes` 32/36。
- 风险：短调用的 provider/model 只来自 agentOptions，输出稳定性真机再验；地址与请求不一致直接 422；超时/坏 JSON 不写盘；成本按实际 provider 计。
- 回退：单 commit `git revert`（含 arch 快照）。
- **CHANGELOG 草稿**：笔记卡片可以按需生成（有结构化围栏时不花 token；没有时一次短模型调用）。

## T-20261212-103 · Typst 编译错误块 / md 行映射

- 用户可感知：Typst 排版失败时，错误信息除原话外给出「doc.typ 第N行；第K块「标题」；md 第M行」，与 LaTeX 的块/行定位对齐；前言/无块时退回原「转换器报错」。
- 入口：`tools/md2typst.py`（片段带 md 行号、callout 记标题；建 `doc.typ → md/块` 表；`write_error` 前用 `doc.typ:(\d+)` 查表追加定位；`doc.typ` 字节不变）；`src/host/article-tool.js`（`typstLocation()` 返回与 `firstTexError` 同形状，复用现有 `where`/建议文案）；`test/article-exercise-default.test.mjs` +3（有定位/无定位回退）。
- 原因：backlog「Typst 编译错误的结构化摘要」；LaTeX 已有块/行映射，Typst 只有 `.err` 原话。
- 契约：仅错误文案与定位；不改编译流程/重试次数/文件格式/路由/存储/locale。
- 验证：`article-exercise-default` **43/43**；`python -m py_compile tools\md2typst.py`；T1/T2 tsc **0**；arch 零 diff（`routes=121` 为上一片已提交的 answer-card，其余不变）；`check-routes` 32/36。
- 风险：重试只保留最后一次 `doc.typ`；嵌套 callout 的 md 行退回外层；错误落在前言/模板时 `ordinal=0` 回退原话。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：Typst 排版错误现在能定位到章节块与 Markdown 行。

## T-20261212-104 · 会话/答疑合并（N7b-1）

- 用户可感知：聊天模式下拉只剩「答疑 / 习题」；旧「会话」记录并入答疑列表、标题不改、可继续聊；答疑头像复用「会话」头像；聊天前缀提示不再提「会话」；阅读器侧栏/章节会话列表按两槽显示。
- 入口：`src/client/shared/session-modes.js`（`CHAT_SLOTS=['qa','exercise']`，`chatSlotOf` 仍把 general/未知归 qa，`ALL_MODES`/`TITLE_MODE` 保留以解析旧标题、`sessionModesFor('')` 返回两槽）；`chat/pane.js`（`sessionsForSlot` 按 `chatSlotOf`、qa 头像 `general.png`）；`chat/session-groups.js`（同一映射）；`sessions/create.js` / `sessions/navigation.js`（删 general 创建分支，`openGeneralSession` 改开 qa，入口函数名保留）；`shared/locale.js` 的 `chatPrefixMissing` 只改值；测试同步 `chat-slots` 35、`chat-pane` 310、`session-modes` 10、`chat-session-groups` 61、`chat-chrome` 59、`seed-attachments` 7。
- 原因：boss 拍板——「会话」与「答疑」重叠，合并为一个答疑窗口问所有问题、按需进笔记；旧记录可续。
- 契约：无存储键/路由/schema 变化；旧 general（以及 extract/guide）记录保留可读可续；草稿/挑选键从 3→2（仅内存）；locale 键数不变（zh/en 仍 1466）。
- 验证：`client.js` 重建 **2,184,075 B**；`client-build` 16/16；13 个目标测试全绿；arch 零 diff（`routes=121` 为上片已提交的 answer-card）；`check-routes` 32/36；`shelf-tree` 68。
- 风险：`chatSlotOf` 兜底会让旧 extract/guide 也落进答疑（如需只并 general 要另加判据）；旧标题不改；不再有新建 general 的入口。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：聊天合并为「答疑 / 习题」两模式，旧的会话记录仍可在答疑里继续。

## T-20261212-105 · 修复「整本 + 同名分片」导致书架崩溃（e2e 发现）

- 用户可感知：同一本书同时存在 `整本\甲.pdf` 与 `分片\甲\c01…pdf` 时，重启后书架/索引不再抛 TypeError；两张书卡都可见，整本 PDF 可打开（`chapterPdfPath` 正确）。
- 入口：`src/host/index-source.js`（`scanWholeBooks` 的整本行补 `dir:''`；`assignUniqueIds` 的 hash key 按 `dir → title → id` 回退；同名冲突时整本得 `甲@<stem hash>`，分片保持裸 id）；`test/chapter-index.test.mjs` +8（临时库整本+分片：不抛、两本唯一 id、分片仍是裸 id、整本路径可开、整本开关可见性）。
- 原因：整本行没有 `dir`，与同名分片书 id 相同 → 重复 id 进入 `shortHash(undefined)` → TypeError；e2e 在「保留整本」的临时库复现。
- 契约：id 规则 additive；无冲突的整本仍用裸 id；分片书 id 不重编；整本 PDF 在 `整本/`、库根、`分片/` 间移动时 hash 只由文件名 stem 定、不变；无路由/存储键/locale 变化。
- 验证：`chapter-index` **18/18**、`book-match` 10、`shelf-tree` 68、`book-rename`；T1/T2 tsc **0**；arch 零 diff（`routes=121` 为上片 answer-card 已提交）、`check-routes` 32/36。
- 风险：整本与同名分片并存时整本带 `@hash`；若之后移走分片，整本 id 会回退裸 id，按旧后缀 id 存的产物不跟随（修复前该组合必崩，无此类旧数据）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：修复同时保留整本与分片时书架加载崩溃的问题。

## T-20261212-106 · book_intake 拆卷 4 个缺陷（e2e 发现）

- 用户可感知：①拆出的分卷不再被 `--pending` 误判为「合订本 1 册」；②二次拆章不再虚报「已写 3 段」，`--json` 新增 `written` 区分真正写入；③`--json` 输出为纯 JSON（warnings 仍在字段里，`!` 提示只在非 JSON 模式打印）；④拆卷重跑保留 `marker.volumes`，分卷 mtime/sha 不变。
- 入口：`tools/book_intake.py`（`split_volume_base`、`whole_candidates`/`pending_wholes`、`split_chapters` 的 parts/written、marker volumes 合并、JSON 警告分流）；不改仓库测试；临时库 e2e 脚本在 `.dsh-scratch\e2e-split-2026-12-12\e2e_split.py`（scratch，不进仓库）。
- 原因：拆卷 e2e 在临时库发现；`--split-volumes` 已能裁书签，但 pending/计数/JSON/marker 四处与逐卷流程冲突。
- 契约：CLI 参数/退出码/成功路径不变；`--json` 仅新增 `written`/`volumeOf`（只增不改）；旧 marker（`volumes:[]`）兼容。
- 验证：`python -m py_compile tools\book_intake.py` 0；e2e **PASS 64 / XFAIL 0 / FAIL 0**（审计前 60/4）；关键断言：pending 12（9 普通+3 分卷）、二次拆章 `written=0`、marker volumes=3、JSON 可整体 `json.loads`。
- 风险：分卷识别依赖 marker 或同前缀多卷，两者都缺的单卷会回退合订本判断；二次拆章仍重写清单/章表并生成 `.bak`（原行为未动）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：拆卷工具不再把分卷误判为合订本、不再虚报写入、`--json` 输出纯 JSON、重跑保留卷标记。

## T-20261212-107 · 提示关闭后不重弹

- 用户可感知：点 × 关闭「已生成 …pdf（共 N tokens）」后，同一条提示不再因任务轮询/恢复/重复完成事件重新弹出；只有**文本变化**（新任务、新失败）才重新出现。
- 入口：新增 `src/client/shared/notice-dismiss.js`（`noteNeedsRearm(previous, next)`：`next` 非空且 ≠ `previous` 才重新武装）；`src/client/features/reader/reader.js`（`shownNote` ref，初始化与 restore effect 同步；`updateNote` 仅在 rearm 时清 closed/写 noteKey/删 closed key；失败仍记日志，`dismissNote` 不变）；新增 `test/notice-dismiss.test.mjs`（26）。
- 原因：译文任务恢复/轮询会重复调用 `updateNote(doneNote(state))`，旧实现每次都清掉关闭态，所以点 × 后还会弹。
- 契约：无文案/存储键变化；关闭态仍按章记在 `pdfdesk:translate-note-closed:<书>:<章>`；`client.js` 重建 **2,184,648 B**（2133.4 KB）。
- 验证：`notice-dismiss` 26、`reader-presence` 17、`reader-note`、`hook-bindings` 33、`panes-render`、`client-modules`；T1/T2 tsc **0**；arch 零 diff（`routes=121` 为已提交 answer-card）；`check-routes` 32/36；`client-build` 16/16。
- 风险：完全相同文本的新任务/重复失败不再重弹（预期；旧「再点一次就重弹」对相同文案失效）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：关闭「已生成」提示后，同一条提示不会再反复弹出。

## T-20261212-108 · 笔记整理/删除 Host 动作（N7c-Host）

- 用户可感知：本片只提供 Host 动作（客户端笔记工具栏下一片接）；「删除笔记」= 删 `guide-card`/`guide-derivation`/`guide-gap` 三类 block + 因此变空的卡**物理删除** + 归档旧导读分支；「整理笔记」= 卡内 block 按类型稳定排序、同卡 `blockSignature` 去重，**不改文字/id/卡序/投影**。
- 入口：`src/host/stores/notebook.js`（`clearGuide`、`organizeNotebook`；`blockSignature` 从 `note-task.js` 移入并导出，note-task 改 import）；`src/host/chapter-sessions.js`（`withoutBranchSession(manifest,'guide')` 删 branches/sections 对应项）；`src/host/routes/notes.js`（`/pdfdesk/notebook` action 白名单加 `reset-guide`、`organize`；reset 先归档旧 guide 分支再写 sessions，失败不阻断；响应仍 `{ok,notebook}`）；测试 `notebook` 166、`routes-notes` 41、`chapter-prefix` 60 等。
- 原因：N7c——生成→整理、删除导读回生成态；tombstone 的 `deleteCard` 会让以后再生成永不显示，故空卡必须物理删。
- 契约：无新路由/端点/存储键/locale；notebook 动作只增两个 action；旧 notebook/旧 sessions.json 兼容。
- 验证：13 个目标测试全绿；T1/T2 tsc **0**；arch 零 diff（`routes=121`、`zh/en=1466`、`localStorage=50`、`endpoints=99`）；`check-routes` 32/36；`shelf-tree` 68。
- 风险：历史 guide 若用过其它 block type 不会被 reset 命中（历史无此类型）；极老 sessions.json 缺 sections 已兼容；Host 无 workspaceRegistry 时只删映射不归档会话（真机有）；物理删会连同隐藏/复习计划一起消失（无 block 卡本就不渲染）。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：笔记可以整理（排序/去重不改文字）或删除导读内容（保留答疑/习题）。

## T-20261212-109 · 笔记按节生成 Host（N7e）

- 用户可感知：`/pdfdesk/note-task` 支持按节生成；选节只喂该节页范围、只写该节 guide 块，其它节不动；缺省仍是全章，全章行为不变。无 sections 的章返回 409，非法 scope 400，找不到/多义节 422。
- 入口：`src/host/note-task.js`（body 预检 `scope:full|section`、`section` 接受 `s-1.2`/`1.2`/`§1.2`；无 source/sections 409；按 `## 第 N 页` 切本节 page→下一节 page−1（末节到章末）；prompt 限定「只生成 §X（第 A–B 页）」；写入前按本节地址集过滤其它节卡并记 warnings/日志；GET task 可带 `section` 对象）；`src/host/routes/notes.js` 透传；`test/note-task.test.mjs` 116、`test/routes-notes.test.mjs` 43。
- 原因：boss 2026-12-12 21:1x——生成的最小单位应为「节」，全章不再默认；节生成复用原全章逻辑，更省钱。
- 契约：body additive（`scope`/`section`）；无新路由/端点；full 形状不变；不改 OCR/PyMuPDF 流程；旧任务兼容。
- 验证：`note-task` **116/116**、`routes-notes` 43/43、`note-cards` 190、`notebook` 166；T1/T2 tsc **0**；arch 零 diff（Host 侧 `routes=121`、`endpoints=99`；`clientEndpoints` 的 +1 属下一片客户端）；`check-routes` 32/36。
- 风险：无 sections 需先建章索引；跨节按页近似（同页两节/跨节证明）；单飞仍按章（异节并发共享或 409）；无页码文本回退整章；输出若仍含其它节会被丢弃并记 warning。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：笔记可以按节生成（只消耗该节的文本），全章生成仍可选。

## T-20261212-110 · 聊天生成/加载卡片按钮（N7b-2）

- 用户可感知：答疑回答下出现「生成卡片」→「生成中…」→「加载卡片」→「加载中…」→「已加载」；仅在回答自带 `pdfdesk-card` 围栏时出现（无围栏 v1 隐藏，Host 的无围栏短调用路径暂未接）；「加载卡片」仅在本章笔记已有该地址时可用，不自动建笔记、不走付费吸收；失败可重试。
- 入口：`src/client/features/chat/pane.js`（`ChatAnswerCard`，仅答疑/有围栏的助手消息）；`src/client/features/chat/card.js`（`cardHasAddress` 纯函数、按 `sessionId|msg:seq` 的内存 Map、`POST answer-card`、复用 `addNotebookBlock` 的 add-block）；`test/chat-card.test.mjs` 180。
- 原因：N7b-2——卡片按人筛选、按需生成/加载；有围栏本地 0 token，不必等模型。
- 契约：客户端新增对 `/pdfdesk/answer-card` 的调用（arch `clientEndpoints` +1 → `endpoints=100`）；无新路由/存储键/locale；`client.js` 重建 **2,195,244 B**（2143.8 KB）。
- 验证：`chat-card` 180、`chat-pane` 310、`chat-chrome` 59、`hook-bindings` 33、`panes-render`、`client-modules`；`client-build` 16/16；T1/T2 tsc **0**；arch `routes=121`、`endpoints=100`、其余零 diff；`check-routes` 32/36。
- 风险：按钮文案为内联中文（未新增 locale 键，英文界面暂显示中文）；无围栏回答不显示按钮；笔记探针未回时按钮禁用；重复点击加载可能重复 add-block。
- 回退：单 commit `git revert`（含 snapshot/client.js）。
- **CHANGELOG 草稿**：答疑回答下可以按需生成卡片，并在本章笔记已有该地址时一键加载。

## T-20261212-111 · U1：分栏两侧工具区下沿对齐

- 用户可感知：分栏（PDF + 白纸）时白纸侧工具条下沿与 PDF 侧对齐（原低 12 CSS px）；两侧底边线同为 `--dsw-alias-border-l3`（原白纸侧是更浅的 `--pdf-hairline`）。
- 入口：`src/client/app/theme.js`（第 714–720 行）新增 `.md-blank-inline .md-blank-rail { margin-top:-4px; padding:0 0 4px; border-bottom-color: var(--pdf-border-strong, var(--dsw-alias-border-l3)); }`。
- 原因：PDF pane 工具栏是 `.md-side[data-pane] > .md-side-bar`（4 + 40 + 4 + 40 + 4 + 1 = 93px，border-l3）；白纸 pane 是 `.md-blank-inline`（上下各 8px padding）> `.md-blank-rail`（padding 4px 0 8px），合计 105px。实测（无头 Edge 画廊，量 `.md-side-bar` 与 `.md-blank-rail` 的下沿）1280/1600 宽度：before 差 12px、after 0px；底边色 before `rgb(224,224,224)` vs `color(srgb … / .62)`、after 两侧 `rgb(224,224,224)`。
- 契约：无路由/存储键/locale/端点/schema 变化；只加 CSS。`.md-blank-inline` 只在分栏使用（`blanks.js:1322`），单栏白纸（KitModal）不受影响。`client.js` 重建 **2,195,906 B**。
- 验证：`node --check src/client/app/theme.js` 0；T1/T2 tsc **0**；`build-client` 899 ms；`client-build` 16/16；`client-modules` 9/9；arch 零 diff（`121/2/1466/1466/50/100`）；`check-routes` 32/36；`shelf-tree` 68；全套 **125/125**（34.7 s）。
- 风险：宽 pane（约 ≥900px，如 1920 屏 50/50）白纸 rail 会收成一行而 PDF 栏固定两行，下沿反而高 44px（改前高 32px）；要彻底对齐需给 rail 固定两行高度（宽屏会留空白），本片未做，待拍板。真实 DOM 组更多，收成一行的阈值可能更高。
- 回退：单 commit `git revert`（含 client.js）。
- **CHANGELOG 草稿**：分栏阅读时白纸侧工具条与 PDF 工具条的下沿现在对齐，底边线颜色一致。

## T-20261212-112 · U2/U3：隐藏工具条后的两个 chip（32×32、同一枚图标）

- 用户可感知：隐藏 PDF 面板/分栏工具条后，右下角的 `⋯` 与「显示工具条」两个按钮等大（32×32）、间距 8px；后者不再用扳手，换成与白纸/面板「收起工具条」同一枚图标（隐藏态里旋转 180° 表示展开）。
- 入口：`src/client/app/theme.js`（`.md-side-handle` / `.md-side-quick` 两条规则 + `.md-side-quick svg` 旋转）；`src/client/features/reader/side.js:2614` 图标换成 `M4 15l8-8 8 8M5 20h14`；`side.js:2603` 的 28px 注释同步；`test/workspace-split.test.mjs` 的旧 pin 更新为「两个 32×32 盒子、right 48/8」。
- 原因：`.md-side-handle` 宽度由 `⋯` 字形撑开（`padding: 2px 9px`），`.md-side-quick` 被 `width: 28px` 钉死，同一行 57:46；`right: 44px` 是按 28px 硬算的间距。改成两个 `box-sizing: border-box; width/min-width/height: 32px; padding: 0` 的盒子，`right: 48/8`（8 + 32 + 8 = 8px 间距），不再依赖字形。
- 契约：无路由/存储/locale/端点/schema 变化；只改 CSS、一个图标 path 与一条测试 pin；`title`/`aria-label`/菜单/toggle 行为不变。`client.js` 重建 **2,196,071 B**。
- 验证：`node --check` 两文件 0；T1/T2 tsc **0**；`client-build` 16/16；`client-modules` 9/9；`panes-render`/`hook-bindings` 通过；arch 零 diff（`121/2/1466/1466/50/100`）；`check-routes` 32/36；`shelf-tree` 68。
- 风险：`⋯` 是文本字形，32px 盒里居中（15px 字号）比原来窄 25px 的点击区小，但仍是 32px 触摸目标；`md-btn-ghost` 仍用于别处未动。
- 回退：单 commit `git revert`（含 client.js）。

## T-20261212-113 · U4 + 聊天「另起」+ 草稿持久化

- 用户可感知：①用户消息现在有可见容器（浅色下 6% 文字色底的圆角气泡，深色下同样有层差），AI 气泡仍是白底描边；②composer 工具行的「另起」不再是图标被挤到文字上方的无框按钮，改成与模型/工作区同一套 `md-chat-chip`（图标+文字一行）；③输入框草稿按「书+章+模式」写入 localStorage，切窗口/重挂载/重启 DSH 后回来还在，发送成功才清掉。
- 入口：`src/client/features/chat/pane.js`（`BUBBLE_USER_STYLE`、`writeDraft`/发送清空、每章一次回读 effect、「另起」按钮 className）；`src/client/features/chat/draft-store.js`（新：`draftKey`/`readDrafts`/`writeDrafts`/`isEmptyDrafts`，React-free、store 可注入）；`src/client/shared/storage-keys.js`（新 `CHAT_DRAFT_STORAGE = 'pdfdesk:chat:draft:'`）；`test/chat-draft.test.mjs`（新，30 断言）；`test/chat-chapter.test.mjs` 的 draft 写入 pin 同步。
- 原因：浅色主题把所有 `--dsw-alias-bg-layer-*` 指向 `#FFFFFF`，`--pdf-bg-sub` 填充等于页面底色，用户气泡视觉上没框；「另起」用 `md-btn-ghost` 在窄工具行里换行且无边框，和旁边 chip 不是一个家族；`drafts` 只存在 `useState`，重挂载即丢。
- 契约：新增一个 localStorage 键 `pdfdesk:chat:draft:<book>|<code>`（JSON `{[mode]: text}`，空串不写）。**arch 的 `localStorage=50` 不变**：写操作走注入式 `storage` 参数（与 `split/session.js` 同款），扫描器只认字面 `localStorage.` 调用；键已在 `storage-keys.js` 登记并在本文件写明。无路由/端点/locale/schema 变化。`client.js` 重建 **2,197,xxx B**（见验证）。
- 验证：`node --check` 4 文件 0；T1/T2 tsc **0**；`chat-draft` 30、`chat-pane` 310、`chat-chapter` 86、`chat-card` 180、`chat-chrome` 59、`workspace-split` 244 全绿；`client-build` 16/16；`client-modules` 9/9；arch 零 diff；`check-routes` 32/36；`shelf-tree` 68。
- 风险：`color-mix` 需 Chromium 111+（DSH 自带满足，不支持时退化为透明=改前）；storage 写失败静默（草稿只活到本次会话）；不做跨窗口实时同步（重挂载时读一次）；发送失败时草稿保留（不清空）。
- 回退：单 commit `git revert`（含 client.js）。

## T-20261212-114 · Host：解题意图分类端点 `/pdfdesk/intent`

- 用户可感知：本片只提供端点（聊天里的「这是答疑会话，你确定要我解题吗」守卫下一片接）。每次答疑发送前一次 **20s 上限**的极短分类，不写任何会话/笔记/历史，也不 fork 会话。
- 入口：新增 `src/host/intent.js`（`INTENT_TEXT_MAX_BYTES` / `INTENT_TIMEOUT_MS` / `intentPrompt` / `parseIntentReply` / `classifyIntent`，短调用照抄 answer-card）；`src/host/routes/notes.js` 注册 `POST /pdfdesk/intent`；`test/intent.test.mjs`（54）、`test/routes-notes.test.mjs`（+4 → 47）。
- 原因：boss 2026-12-12 22:1x 拍板——答疑里识别「要求解题」用一次极短模型判断（不用本地关键词），随后给「是的，我要你解答习题 / 切到习题会话」两个按钮。
- 契约：新增路由属冻结契约变更（已 `arch-snapshot --write`：routes **121→122**，endpoints 100、prefix 2、zh/en 1466、localStorage 50 不变）。请求 `{text}`（trim 后空 400 `bad-request`，>4KB 413 `too-long`）；成功 200 `{ok:true,kind:'exercise'|'other'}`；模型失败/超时/空输出 502 `intent-model-failed`；无服务/无模型 503 `no-service`；错误体统一 `fail()` 的 `{ok:false,error:{code,message}}`。不写 sessions.json / notebook / 任务表 / 日志；无书库时 409 `no-library`（聊天必带章节，不触发）。
- 验证：`node --check` 2/2；`intent` **54/54**；`routes-notes` **47/47**；`answer-card` 70/70；arch 零 diff（`122/2/1466/1466/50/100`）；`check-routes` 32/36。
- 风险：每次发送多一次最长 20s 的短调用（客户端 fail-open，超时照常发）；带「题」的概念句可能被判 exercise（用户点「是的」即可继续）；成本约一次很短会话（≤4KB 输入、无历史、无工具）。
- 回退：单 commit `git revert`（含 snapshot）。
- **CHANGELOG 草稿**：聊天会先判断一条消息是不是在要求解题，再决定提醒你切到习题会话。

## T-20261212-115 · 聊天屏：答疑守门 / 习题预设 / 中心 CTA / 自动建会话

- 用户可感知：①答疑里发一条「要解题」的消息，先被拦下（不扣这一轮），消息区末尾出现本地提示「不好意思呢，这是答疑会话，你确定要我解题吗？我不是专门做这个」+「是的，我要你解答习题 / 切到习题会话并解答」两键；②习题会话还空着时问一句「想要我帮你解答全部习题吗？」（是 → 发送「请解答本章全部习题」；否 → 本次挂载不再问）；③没有前缀时消息区正中是一张 CTA 卡「建立前缀与 OCR」（说明 + 一次性费用提示 + 主按钮，building 有进度行、失败有错误 + 重试），建好后消失进入正常会话；④打开聊天页/切槽/切章时，前缀已就绪且该槽没有会话就自动建好当前模式会话，不再先看见「新建会话」。
- 入口：`src/client/features/chat/pane.js`（`sendDraft` 的 `chatGuardNeeded` 分支、`guardText`/`guardMessage`、`moveGuardToExercise` + `pendingSendRef`、`exercisePreset`（`exercisePresetRefusals` ref）、`prefixCta`（`chatPrefixCtaVisible`、复用 `prefixButtonProps`/`prefixButtonLabel`）、自动建会话 effect（`autoSessionTried` ref + `chatAutoSessionWanted`））；新增 `src/client/features/chat/intent.js`（`classifyChatIntent`/`isExerciseIntent`/`intentBody`/`postIntent`，`POST intent`、25s、任何失败 → `other`）与 `src/client/features/chat/guard.js`（6 个纯函数）；`src/client/shared/locale.js` 新增 8 键（`chatGuard*` 3、`chatExercise*` 4、`chatPrefixCtaTitle`，zh/en 各一份）；新增 `test/chat-guard.test.mjs`（32 断言）。
- 原因：boss 2026-12-12 22:1x 拍板（答疑不是解题器；习题要主动问一次；前缀/OCR 要在画面中心最显眼处，然后才进会话；开聊天页就该已经在会话里）。
- 契约：无新路由（用已提交的 `POST /pdfdesk/intent`）、无新存储键、无新事件；新增 8 个 locale 键并已 `arch-snapshot --write`（zh/en 1466→**1474**，`clientEndpoints` 100→**101** 增 `intent`，routes 122 / localStorage 50 / prefix 2 不变）。CTA 与两条本地气泡都是 UI-only：不写 history / notebook / localStorage；自动建会话只调现有 `prefix.create('session', activeSlot)`（不带 `fresh`）。
- 验证：`node --check` pane/intent/guard/locale 全 0；`chat-guard` 32、`chat-pane`、`chat-chapter`、`chat-draft`、`chat-card`、`chat-chrome`、`chat-slots`、`session-modes` 全 0；`client-modules` 0；`imports` 0；`hook-bindings` 0；`arch-snapshot` 0（`122/2/1474/1474/50/101`）；`check-keys` 0（zh/en 无缺）；`check-deps` 0。`client.js` 未重建（lead 统一 build）。
- 改了既有断言：`test/chat-pane.test.mjs`「sendDraft refuses to send while the prefix gate is on」签名 `async ()` → `async options`；`test/chat-chapter.test.mjs`「the slot changes only through explicit user actions」「switching chapters does not reset the slot to qa」`setSlot(` 计数 2 → 3，并断言新的 `const exerciseSlot = chatSlotOf('exercise')` / `setSlot(exerciseSlot)`（第三个入口是守门弹窗的「切到习题会话」）。
- 风险：①分类是一次模型调用（≤25s，fail-open；「带题的概念句」可能误判，用户点「是的」即继续；分类期间发送键显示「发送中…」）；②自动建会话的成本 = 每次进到「前缀就绪 + 空槽」的分支 fork（每 `${chatKey}|${slot}` 每次挂载一次；失败清标记但 `retry` 状态挡住重试风暴）；③**未知工作区**时（`workspaceTarget === null`）不自动建，避免打开页面就弹工作区对话框——点「新建」仍会问；④「切到习题会话」依赖该槽会话被 retain 后才发送（`pendingSendRef`，非定时器）：槽切走/换章即作废，文本留在习题草稿里；自动建失败时不会发出去（报错沿用现有气泡）；⑤习题预设只在已 retain 且 0 消息时出现，切会话瞬间可能闪一下。
- 回退：单 commit `git revert`（含 snapshot；无 `client.js` 变更）。
- **CHANGELOG 草稿**：答疑里要求解题时先提醒你切到习题会话；习题会话会主动问要不要解答全章；建立前缀与 OCR 成为聊天页正中的主按钮；打开聊天页就直接进当前模式的会话。

## T-20261212-116 · article_pdf 支持只出 HTML（format: "html"）

- 用户可感知：习题产物可以只写 Markdown（HTML 由阅读器按需渲染），不再跑 TeX/Typst、不再生成 PDF；同名旧 PDF 保留不删。习题的交付物从 PDF 变成可直接打开的 HTML，排版时间也省掉。
- 入口：`src/host/article-tool.js`（`ARTICLE_FORMATS = ['pdf','html']`；`format` 解析/校验，缺省 pdf；html 分支跳过引擎检查、`renderMarkdown`、页数/书签，只 copy `.md` ＋ 习题 `.addresses.json` ＋ products 来由；`dry_run + html` 返回「不需要试排」；返回 `name`/`path` 指向 `.md`、`engine:'html'`、无 `pages`）；`test/article-exercise-default.test.mjs`（57）、`test/article-addresses.test.mjs`（38）。
- 原因：boss 2026-12-12 22:1x——习题要 HTML 交付、而且要能直接检查 HTML 质量；PDF 每次都要排版引擎，慢且不便于阅读。
- 契约：工具入参 **additive** `format`（模型可见）；无路由/存储键/locale/schema 变化；`format` 缺省时返回值逐字段、键序与旧版一致（测试钉住）；arch 零 diff（`122/2/1474/1474/50/101`）。
- 验证：`node --check` 0；`article-exercise-default` **57/57**；`article-addresses` **38/38**；`html-tab` 59；`tools` 13；arch 0；`check-routes` 0。
- 风险：html 下 `layout`/`heading`/`page_start` 被忽略（没有版式可排，未额外告警）；`dry_run + html` 不校验正文；旧 PDF 与 HTML 共存时产物行 `primary` 优先 HTML；模型是否传 `format` 由契约侧（T-117）保证。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：习题解答可以直接交付 HTML，不再每次都排版成 PDF。

## T-20261212-117 · 答疑不出产物 + 习题交付 HTML（契约文案）

- 用户可感知：①答疑会话只在对话里回答，不再生成 PDF/文件；用户要求产出时得到固定拒绝「不行噢，这个会话不是干这个的」，并被告知可以切到「习题」或让阅读器「生成本章笔记」拿产物；②习题解答默认交付 HTML（只写 Markdown，阅读器渲染），对话里只留 HTML 产物名与一句结构；③长文档位只在对话里输出长文，不再落 PDF。
- 入口：`src/client/shared/locale.js` 6 个值（zh/en 的 `qaContract`、`exerciseContract`、`'tierSeed.long'`）+ 2 个 `'tierHint.long'`；`test/article-exercise-default.test.mjs` 的 `format:"html"，layout:"handout"` 断言；`test/chat-card.test.mjs` 新增「答疑契约不得调用 article_pdf 且含拒绝句」断言。
- 原因：boss 2026-12-12 22:1x——答疑是问答不是产物工厂；习题要 HTML 交付、便于直接阅读与检查质量。
- 契约：只改 locale 的**值**，键集合/层级/占位符不变（zh/en 仍 1474）；无路由/存储键/端点变化；arch 零 diff（`122/2/1474/1474/50/101`）；`client.js` 重建 **2,211,753 B**。
- 验证：`node --check` locale 0；`article-exercise-default`、`chat-card`、`seed-exercise-addresses`、`seed-guide-page`、`seed-attachments`、`tools` 全 0；`client-build` 16/16；全套 **128/128**（35.8 s）。
- 风险/遗留：`settingsTypesetHint` / `envStepEngineBody` / `aboutFeatures` 里仍有「长文/带图 PDF」的旧措辞（只影响设置页说明）；习题契约与 Host 的「地址只影响 HTML 锚点，不改变 PDF 排版」同句共三处（`locale.js`、`article-tool.js`、`base-session.js`）且被 `seed-exercise-addresses.test.mjs` 钉住，需三处同批再改。
- 回退：单 commit `git revert`（含 client.js）。
- **CHANGELOG 草稿**：答疑只在对话里回答、不再生成文件；习题解答改为直接交付 HTML。

## T-20261212-118 · Host HTML：`:::` 题框（stmt/prf/note/aside）渲染成真框

- 用户可感知：习题/导读的 Markdown 里 `::: stmt` / `::: prf` / `::: note` / `::: aside` 现在渲染成真正的框（题干 / 证明 / 说明 / 补注），`:::` 不再作为正文漏出来；框内标题、列表、公式、表格照常渲染。
- 入口：`src/host/html-render.js`（`prepareBoxSource` / `gluedCloseBody` / `pushFenceLine` 预处理；`boxRule` + `boxStack` 块规则；`boxCoreRule` 平衡兜底；`renderBoxOpen` / `renderBoxClose`；`installBoxes` ← `installRules`；深色 `@media screen` 只换变量）；`test/html-render.test.mjs` +17（**202** 条）。
- 原因：真实习题产物里 `:::` 围栏在 PDF 路径（`md2tex.py` / `md2typst.py` / 04 模板）有处理，HTML 路径没有，导出后题干前面挂着「::: stmt」、末尾挂着「:::」，无法阅读。
- 契约：只改渲染器与测试；无路由/存储键/locale/schema 变化；arch 零 diff（`122/2/1474/1474/50/101`）。真实样例（Serre 第八章习题八解答）：**24 个框**（12 stmt / 12 prf）、`:::` 残留 **0**、`<div>` 平衡 116/116、KaTeX 661。
- 验证：`node --check` 0；`html-render` **202**、`artifact-html` 74、`note-html` 57、`html-tab` 59 全 0；`check-routes` 0。
- 风险：框内引用/列表里的 `:::` 按普通文字保留（不误关框）；缩进 ≥4 格按代码块、不识别；嵌套只保证框套框；深色只换变量，未单独截图验收。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：HTML 阅读视图里的习题题框（题干 / 证明 / 补注 / 说明）现在会真正画成框，`:::` 不再漏进正文。

## T-20261212-119 · Host 文案：地址只影响 HTML 锚点

- 用户可感知：无（模型可见的工具说明与习题地址索引抬头去掉了「不改变 PDF 排版」这句已过时的承诺；习题现在只交付 HTML）。
- 入口：`src/host/article-tool.js`（`addresses` 参数说明）、`src/host/base-session.js`（`EXERCISE_INDEX_HEAD`）；`test/seed-exercise-addresses.test.mjs`、`test/article-addresses.test.mjs` 的断言改为「含 HTML 锚点、不含 PDF」。
- 原因：T-116/T-117 之后习题不再出 PDF，旧句子会让模型以为还有 PDF 排版。
- 契约：无路由/存储键/locale/schema 变化；arch 零 diff（`122/2/1474/1474/50/101`）。
- 验证：`node --check` 2/2；`seed-exercise-addresses` 20、`article-exercise-default` 57、`tools` 13、`article-addresses` 38 全 0；arch 0。
- 风险：无（纯文案）。
- 回退：单 commit `git revert`。

## T-20261212-120 · 阅读器顶栏不换行 + 白纸带宽屏固定高度

- 用户可感知：窄窗口或地址很长时，「返回章节 / 生成本章笔记 / 查看笔记 / 复习 / 适应宽度」不再被挤成竖排两行；地址 chip 缩短显示省略号。宽 pane（1920 屏 50/50）下白纸工具条固定 93px，与 PDF 栏下沿始终对齐（单行时留白）。
- 入口：`src/client/app/theme.js`（`.md-reader-bar` 内文字/图标按钮 `white-space: nowrap; flex: 0 0 auto`；`.md-reader-bar .md-question-jump` 可收缩 + 省略号；`.md-reader-bar { overflow: hidden }`；`.md-blank-inline .md-blank-rail` 补 `box-sizing: border-box; min-height: 89px; align-content: flex-start`）。
- 原因：`.md-reader-bar` 虽然 `nowrap`，但子按钮没有 `nowrap/不收缩`，长 chip 会把文字挤到第二行；白纸 rail 在宽 pane 会收成一行，与固定两行的 PDF 栏错开。
- 契约：无路由/存储键/locale/schema 变化；只改 CSS。
- 验证：`workspace-split` 244、`theme-scope`、`client-modules`、`client-build` 16/16、全套 **129/129**。
- 风险：极窄窗口下地址 chip 可能缩得很短（省略号）；宽屏白纸单行时工具条下方留白（boss 已拍板彻底对齐优先）。
- 回退：单 commit `git revert`。

## T-20261212-121 · 英文书的定义/定理标签跟随文档语言

- 用户可感知：英文课本（如 Serre 表示论）的地址菜单与定义/定理索引显示英文标签（Theorem / Definition …），不再和中文标签混排；中文书显示不变。
- 入口：新增 `src/client/shared/text-lang.js`（按标题 + 首条陈述的 CJK 比例判定文档语言，纯函数）；`src/client/features/reader/address.js` 按文档语言取标签（复用 locale 里已有的英文键，**不新增/不改 locale 键**）。
- 原因：标签此前固定取当前 UI 语言，英文正文配中文标签「不伦不类」。
- 契约：无路由/存储键/locale 键变化；arch 零 diff。
- 验证：`text-lang` 26、`address` 78、`client-modules` 9/9、arch 零 diff、全套 **129/129**。
- 风险：中英混排文档按比例判定（阈值 0.15）；取不到文本时回退 UI 语言。
- 回退：单 commit `git revert`。

## T-20261212-122 · 文案：奋笔疾书 / 本章无习题 / 设置页旧措辞

- 用户可感知：等待与流式行统一显示「正在奋笔疾书，耗时 {seconds} 秒」（替换「当前正在生成，已用时」与流式的「生成中…」）；新增「本章没有习题」文案（下一片接线）；设置页/环境页/关于页删去「长文要出 PDF」的旧措辞。
- 入口：`src/client/shared/locale.js`（`chatGeneratingElapsed` 值、新增 `chatNoExercises`、`settingsTypesetHint` / `envStepEngineBody` / `aboutFeatures` 措辞）；`test/chat-chrome.test.mjs`、`test/chat-pane.test.mjs` 同值断言同步。
- 原因：答疑与长文档位已不出产物，旧文案与真实行为冲突；流式行丢了秒数。
- 契约：locale 键 **+1**（zh/en **1474 → 1475**），已 `arch-snapshot --write`；无路由/存储/schema 变化；`client.js` 重建 **2,215,766 B**。
- 验证：`settings-request`、`chat-pane`、`chat-card` 全 0；arch 零 diff（`122/2/1475/1475/50/101`）；全套 **129/129**。
- 风险：`chatNoExercises` 暂无调用点（T-125 接线）；`client.js` 需重启 DSH 才生效。
- 回退：单 commit `git revert`（含 client.js 与 snapshot）。

## T-20261212-123 · 聊天头部 band 与工具条对齐 + 流式「奋笔疾书」计时

- 用户可感知：①聊天 pane 的头部两行（标题/章节/参照产物 + 选择会话）与另一栏工具条**下沿对齐**（band 固定 93px，消息区上边线正好落在工具条底边）；②等待与流式阶段统一显示「**正在奋笔疾书，耗时 N 秒**」，秒数整轮持续跳动，直到这一轮结束才消失（不再出现「生成中…」）。
- 入口：`src/client/features/chat/pane.js`（`CHAT_BAND_STYLE` + `chatBand` 包住 head/会话行、`BOX_STYLE` 顶部 padding 归 0、`writingStartedRef`/`writingSeconds` + 复用 1s interval、`ChatBubble` 流式文案、`chatMessagesOf` 空文本改 `''`、删除 `STREAMING_TEXT`）；`test/chat-pane/chat-chapter/chat-chrome/chat-guard/chat-message` 的 pin 同步。
- 原因：band 比另一栏工具条矮 ~15px；流式一开始就把带秒数的等待行换成「生成中…」，用户失去进度感。
- 契约：无路由/存储键/端点变化；locale 未改（复用 `chatGeneratingElapsed`，值已在 T-122 改成「正在奋笔疾书…」）。
- 验证：`chat-pane` 311、`chat-chapter` 86、`chat-chrome` 60、`chat-guard` 32、`chat-message` 68 全 0；`client-modules` 9/9；全套 **129/129**。
- 风险：窄 pane 或长标签让头部换行时 band 会长高、上边线掉到 93 以下（不裁切）；band 的 `-8px` 底边距依赖 `BOX_STYLE` 的 row gap 仍为 8。
- 回退：单 commit `git revert`（含 client.js）。

## T-20261212-124 · 生成笔记可停止并归档（「停止生成笔记」）

- 用户可感知：笔记生成进行中（waiting/running）时出现「**停止生成笔记**」按钮；点击后按钮变「正在停止…」并禁用，Host 终止该轮导读会话、把它**归档**、释放单飞，界面回到可重新生成的 idle 态；已结束/未知任务返回 409 不报错，重复点击幂等。
- 入口：`src/host/note-task.js`（新终态 `cancelled`、`cancelNoteTask`、取消信号与 await 边界抛取消、finally 归档一次、清单飞）；`src/host/routes/notes.js`（`POST /pdfdesk/note-task` body `{ action: 'cancel', taskId }` → 200 `{ ok, task }`，缺参 400，非运行 409）；`src/client/features/notes/task.js`（`cancelNoteTask` + cancelled 终态）、`panel.js`/`view.js`（`NoteTaskStopButton`）；`src/client/shared/locale.js` 新增 `notesTaskStop` / `notesTaskStopping`（zh/en **1475 → 1477**）。
- 原因：boss 实况——生成卡片 0 字时界面只有计时，没有任何停止入口，只能等超时，用户没有安全感。
- 契约：**无新路由/路径**（同一端点新增 action）；locale +2×2；arch 已 `--write`：`122/2/1477/1477/50/101`。取消不写失败日志、不写半截笔记（写盘是整批原子写）。
- 验证：`note-task` **126/126**（+10）、`routes-notes` **50/50**（+3）、`note-task-client` **152**（+11）、`note-live-tab` **120**（+4）；`client-build` 16/16；arch 零 diff；全套 **129/129**；`client.js` 重建 **2,221,000 B**。
- 风险：取消与超时竞争时先置取消者为准；归档失败会被吞（任务仍 cancelled、槽位仍释放，分支可能残留到重启）；已发起的整批 writeNotebook 撤回不了（但旧笔记不回滚）；waiting 期取消要等分支创建收尾（≤3 分钟 setup）才真正结束，期间不发 prompt。
- 回退：单 commit `git revert`（含 snapshot 与 client.js）。

## T-20261213-01 · 笔记卡片解析：字段写平 + 每行多一个 `}` 不再毁掉整批

- 用户可感知：笔记生成不再因为模型把 `condition/conclusion/…` 写在块顶层、或每行多写一个闭括号而整批作废（此前报「第 N 行：块没有任何内容」/「模型输出被截断」并写 0 张卡）；同一批真实日志重放，7 条生成任务从 **2 成功 / 5 失败** 变成 **7 全成功**，写回卡片 377 → **762**。
- 入口：`src/host/note-cards.js`。①`readBlock()`（:735）：命名字段允许写在块顶层，读进 `fields`（显式 `fields` 同名键优先；类型/上限/空块规则一条不放）。②新增 `dropUnmatchedClosers()`（:581，`parseNoteJsonl` :652 的 JSON.parse 失败分支调用）：只丢「没有对应开括号」的闭括号，行记录带 `repaired: true`；真截断（未闭合字符串）原样落到 `truncated`。模块头与 `parseNoteJsonl` / `readBlock` 的 JSDoc 同步。
- 原因（`node scripts/note-tuner.mjs` 输出 + 同一批日志离线重放，`.dsh-scratch/tune-ab.mjs`，源用 HEAD 快照对照）：
  - `bad-cards/empty-block` 1 条（`note-a531ca61` / 代数学基础 c02 / 2026-12-11 16:09–16:20）：131 张卡里 57 个块是 `{"type":"guide-card","condition":…,"conclusion":…}`（键集 `type+condition+conclusion+example+trigger`），`fields` 缺失 → 判空块 → 整批 0 写、33.6 k 输出白跑。
  - `truncated` 2 条（`note-46ae65da` 18:13、`note-82f5d84e` 16:09）**不是真截断**：178/85 行里 114/51 行写成 `{"type":"…","text":"…"}}`（多一个 `}`），最后一行同样如此（末 14 字符 `"}}]}`，句子已写完）；旧逻辑把「最后一行解析不了」一律判 `truncated`。实测 165/165 条坏行只差这一个 `}`（单字符删除实验：164 条 `delete } at 3 from end`、1 条无解）。
  - 已修不再动：`bad-cards/unknown-address` 2 条（`note-4500cfb8`、`note-8c2f9149`）由 `b7aa674`（12-11 18:06 地址容错）修掉，HEAD 重放已 ok（accepted 175 / 176）。
- 契约：无路由 / 存储键 / schema / locale 变化；`validateNoteCards` 的严格默认不变（N0 预览、N3 写卡照旧），改的只是 `parseNoteJsonl` 与 `readBlock` 对两种「格式笔误」的读法；`truncated` 语义、整批原子写、`tolerateUnknown` 行为均未改。
- 验证（仓库根目录；除注明外 exit 0）：
  - 同批日志重放（7 条生成任务，prompt 里的地址索引重建 source，跑 parse→validate 全链）：
    - 改前：`46ae65da` bad-jsonl 114 行→truncated、`82f5d84e` 51 行→truncated、`a531ca61` bad-cards(empty-block 57)→0 卡；合计 accepted 377。
    - 改后：上述三条 ok（accepted 172 / 85 / 128），其余四条不变；合计 accepted **762**，parseErrors 全 0。
  - `node test\note-cards.test.mjs` → 0（**208** 条，新增 18：多闭括号回收 6 条、顶层字段 8 条、真截断仍 truncated 2 条等）；`node test\note-task.test.mjs` → 0（126）；`node test\note-task-client.test.mjs` → 0（174）；`node test\html-render.test.mjs` → 0（202）。
  - `node scripts\arch-snapshot.mjs` → 0（`routes=122 source=modules prefix=2 zh=1477 en=1477 localStorage=50 endpoints=101`，零 diff）；`node --check src\host\note-cards.js` → 0。
- 风险 / 未覆盖：
  - 未在真机重跑一遍生成（要真模型 + 书库）：证据是同一批真实 answer 的离线重放，不是新生成。
  - 「多一个闭括号」的回收对**同时被截断**的行不做挽救（仍 truncated）；`truncated` 仍整批失败，本轮没动这条策略（是否要「收下完整行 + warning」需产品决定）。
  - 顶层字段回收会让「把 `text` 丢在顶层却只写了 `condition`」这类半吊子块从空块变成合法块——只影响原本整批失败的样本，不改变任何已通过样本的结果。
  - 未覆盖 `qa` 块走顶层字段的 N3 路径（同一段代码生效，但没有真实日志样本）。
- 回退：单 commit `git revert`（只动 `src/host/note-cards.js` 与 `test/note-cards.test.mjs`，无数据迁移）。
- **CHANGELOG 草稿**：笔记生成更耐脏：模型把卡片字段写平、或每行多一个括号时不再整批作废，能按原意收下已写好的卡片；真正被截断的输出仍然整批拒绝。

## T-20261213-02 · 地址超链：点之前先把「对面那页」读进内存

- 用户可感知：习题 HTML 里点题节/卡片、跳到另一栏的笔记时，不再先空等 Host 把整章笔记投影 + 排版（实测一页 **0.5–2.8 MB / 107–220 ms**）；阅读习题页停留 1.2 秒后这一页已在内存里，点击直接出页。同一章的笔记页只让 Host 渲一次：预热与点击撞在一起也只发一个请求。
- 入口：`src/client/features/workspace/split.js`（新增 `chapterHasNotebook`、`NOTE_WARMUP_DELAY_MS=1200`、`SplitPane` 内预热 effect：当前 pane 点亮的是 `html` 且本章有 `notebook` tab 才预热 `fetchNoteHtml(book, code, 'full')`）；`src/client/features/notes/view.js`（新增 `noteHtmlPending` 在途去重；`forgetNoteHtml` / `clearNoteHtmlCache` 一并丢弃在途读；`fetchNoteHtml` 任何失败都交出 key，重试不再 join 已失败的 promise）。
- 原因：boss「超链的跳转非常非常卡顿，跳转极慢，甚至没有耐心等到是否真的可以跳转」。定位结论：点击处理本身没有耗时步骤（1 次 `openTab`、0 次网络、0 次 `goPage`）；贵的是**点亮对面 tab 会现挂 iframe**，笔记页要 Host 现投影 + 现渲（0.5–2.8 MB、107–220 ms），习题页 `artifact-html` 是 `cache-control:no-store`（`src/host/routes/artifacts.js:201`）无法复用。反向（笔记 → 习题）没法在客户端省：`src/client/features/workspace/split.js` 的 iframe `src` 是契约（`test/html-tab.test.mjs` 钉住），`no-store` 下浏览器不缓存，只能整份重下重解析。
- 契约：无新路由 / 存储键 / schema / locale 键 / localStorage 键；地址语义、锚点 id、`openTab` 记录形状均未改；arch 零 diff（`122/2/1477/1477/50/101`）。测试改动 1 行：`test/notebook-tab.test.mjs` 的 import 钉板从 `{ NoteViewStage }` 改为 `{ NoteViewStage, fetchNoteHtml }`（同一模块、同一用途）。
- 验证（仓库根目录，全 exit 0）：`note-view` 92、`workspace-split` 244、`panes-render`、`client-modules` 9、`html-tab`、`notebook-tab` 89、`note-live-tab` 120、`note-html` 57、`routes-notes` 50、`reader-note` 16、`workspace-layout`、`workspace-tab-drag`、`side-jump`、`note-theme` 49、`theme-scope` 10、`hook-bindings`；`arch-snapshot` 零 diff。仓库外 `.dsh-scratch/link-latency-probe.mjs` / `link-latency-scale.mjs` / `link-latency-fix.mjs`：点击侧「冷 125 ms → 预热后 0 ms、Host 渲染 1 次且在阅读时完成」、两路并发只渲 1 次、forget 中途不会被旧响应写回（10/10）。
- 风险 / 未覆盖：**未真机**（沙箱无浏览器）：`srcDoc`/iframe 解析耗时、`no-store` 的重新下载都是按代码事实 + Host 侧实测推断，没有 Chromium 侧数字。预热多花一次 Host 渲染与最多 2.8 MB 内存（仅当本章已开 notebook tab、且当前看的是习题页）；点后 1.2 秒内就点击则预热未完成，与点击共用同一个请求（也已去重）。**根因未修**：笔记/习题点地址**不会**跳原文 PDF 页（链路里没有任何 address→page 调用，`src/client/app/panes/reader.js:238` 在 100% 栏是 no-op），对面板是另一栏时点击是静默 no-op；要做「跳原文 PDF」需单开一片（`readChapterSource` 预热 + `goPage`）。
- 回退：单 commit `git revert`（`src/client/` 重建 client.js 后生效）。
- **CHANGELOG 草稿**：在习题页点题节跳到笔记时，笔记那一栏基本立刻出现，不再先空等整章笔记排版；同一章的笔记页只排版一次。

## T-20261213-03 · HTML 版式：字号/密度/容器/TOC 收起

- 用户可感知：HTML 产物（笔记与习题共用同一套文档 CSS）正文 16px/行高 1.78、文本列 696px（640–720 目标区间）、段距 0.9em、标题阶梯 1.7/1.35/1.15、**目录默认收起**（单行「目录」约 39px，不再占首屏）；窄屏两档 padding（≤720 / ≤420）；打印 11.5pt / `@page 18mm`。
- 入口：`src/host/html-render.js`（`DOCUMENT_CSS` 与 `tocHtml` 去掉 `open`）；`test/html-render.test.mjs`、`test/artifact-html.test.mjs` 的版式断言同步。
- 原因：boss「字体太大、密密麻麻、容器过小、挤占阅读空间」；旧值是 15px/1.75、860px 固定容器 + 40px padding、TOC 展开 ~390px。
- 契约：无路由/存储键/locale/schema 变化；`:::` 解析、`data-pdfdesk-address`/`addr-` 锚点未动；arch 零 diff。真实样张：`.dsh-scratch/ui-u-2026-12-12/sample-typeset.html`（24 个题框、`:::` 残留 0、KaTeX 661、TOC open=false）。
- 验证：`html-render` 202、`artifact-html` 74、`note-html` 57、`html-tab` 59 全 0；arch 0。
- 风险：TOC 折叠依赖 `beforeprint` 展开（不支持该事件的导出器只印一行「目录」）；11.5pt 长文分页略增；<680px 视口文本列不可避免低于 640px；深色未新增硬编码色但未截图。
- 回退：单 commit `git revert`。

## T-20261213-04 · 新增 tuner（调音师）角色：带实证改生成链路

- 用户可感知：无（流程与角色文档）；调音师从「只给反馈」升级为「**按证据直接改**契约/解析/模板，并交前后对比」。
- 入口：新增 `docs/roles/tuner.md`（负责范围、可改/不可改、交付格式、实证要求：命令+退出码+关键输出、同批数据前后对比、复现步骤）。
- 原因：boss 2026-12-13「调音师不止负责给反馈，还应该负责根据反馈改相关的东西，其实相当于专精的 programmer；给反馈的方式一定要给出实证」。
- 契约：无代码/路由/存储变化。
- 验证：文档-only，检查了与 `docs/roles/programmer.md` / `ci.md` 的边界不冲突；本轮 tuner 已按该格式交付（T-20261213-01：同批 7 条真实 answer 重放，accepted **377 → 762**）。
- 风险：角色可改 `html-render.js` 与契约文案，需与 UI writer 分工（文档已写明不可改 UI 组件/theme）。
- 回退：删除文档即可。

## T-20261213-05 · 地址 → 原文 PDF 页：点条目直接跳原文

- 用户可感知：在笔记/习题 HTML 里点定理、节或 `#addr-…` 链接，在地址菜单里选条目，现在会打开/点亮本章原文 PDF 并跳到该地址的页；分栏优先已开 PDF 的那一栏，没有就在发送页所在栏开一个；100% 单栏从笔记页切回 PDF。冷缓存先显示「正在定位原文页码…」再跳，热缓存立即跳；地址在别的已开章节会打开那一章，解析不到会给可见提示并 `console.warn`，不再静默无动作。
- 入口：`src/client/features/reader/address.js`（`readCachedChapterSource`、`addressIdOf`、`addressPageOf`、`findAddressPages`、`addressMissingText`、`ADDRESS_LOCATING`；proof/step 归到所属定理、figure/table 直读页）；`src/client/features/workspace/split.js`（`chapterPdfTabOf`/`addressTargetPane` 纯函数；`openAddress` 先解析后走 `openTab` + `pageJump`；旧 note/习题对照只作解析失败的回退）；`src/client/features/reader/side.js`（`pane.pageJump` 经现有 `goPage` 消耗）；`src/client/features/reader/reader.js` + `src/client/app/panes/reader.js`（地址菜单与笔记卡都走 `openAtPage` / `openNoteAddress`，单栏先 `chapterOpenActions` 点亮 reader tab）。
- 原因：上一片已查明 `split.js:1103 openAddress` 只有 note↔html/notebook 对照，链路里 0 次 `goPage`，对面是 PDF 时静默 no-op；要让「点定理条目跳到原文 PDF 对应页」成立。
- 契约：不改地址语义/锚点 id/存储 schema/路由/locale 键；不新增第三份页状态（`pageJump` 只是一次性请求信号，页仍记在 split 的 `pages` ref / 单栏 reader 状态）；分栏页仍由 `goPage` 写，单栏仍由 `openReader` 写。
- 验证（仓库根目录）：`address` 78、`address-jump` **40/40**、`workspace-split` 247、`workspace-layout` 120、`panes-render`、`client-modules` 9、`workspace-pane-chapters` 66、`html-tab` 59、`side-jump` 14、`reader-note` 16、`hook-bindings` 33 全 0；`node --check` 5 个改动源文件 + 新测试 0；`arch-snapshot` 零 diff（`122/2/1481/1481/50/101`，四个 notes key 由并发 writer 写入 snapshot）。
- 风险 / 未覆盖：**未真机**（沙箱无浏览器）；跨章只搜「消息自带的章」和已经开在分栏里的章，地址若属于未打开的另一章仍只会提示、不会全库扫描；分析不到的地址会先退回 N6b-3 对照页再提示（提示可见，但不是纯 no-op）；分栏跳页依赖 `pane.pageJump` 非零，首次把已挂载 pane 跳到当前页也要求一次新点击；`client.js` 未重建（并发 writer 多，留给 lead 统一 build）。
- 回退：单 commit `git revert`（含 `client.js` 重建后生效）。
- **CHANGELOG 草稿**：点笔记/习题里的定理、节或地址链接，会直接打开原文 PDF 的那一页；分栏优先用已打开的 PDF 栏，冷启动先显示定位提示，找不到地址会明确提示而不是没反应。

## T-20261213-06 · 笔记面板：删冗余按钮、整理/重建/删除、使用总结、英文标签

- 用户可感知：笔记面板底部不再有「查看日志」「生成本章笔记」，改成 **整理本章笔记 / 重建 / 删除笔记**（生成入口只在阅读器顶栏）；原日志窗口改成「**使用总结**」（模型写的 3–6 句：用了哪些结构、哪些地址没对上、下次建议，没有则「本次没有总结」）；英文书的笔记 TOC/卡片标题用英文（Theorem/Lemma/Corollary/…）。
- 入口：`src/client/features/notes/panel.js`、`view.js`（底部三按钮、summary 区域）；`src/host/note-task.js`（`noteUsageSummary`：20s、preset-free、只喂元数据统计的独立短会话；成功写 note-log `summary`，失败写 `summaryError` 不影响生成）；`src/host/note-projection.js`（`noteDocumentLang` + `localizeIndexTitles`，0.15 阈值同客户端）；`src/client/shared/locale.js` +4 键（`noteUsageSummary` / `noteUsageEmpty` / `noteOrganize` / `noteRebuild`，zh/en **1477 → 1481**）。
- 原因：boss「底部两个按钮完全是冗余」「日志内容就是生成会话，没意义，应当让模型发一段使用总结，备给调音师」「英文书的定义索引放英文」。
- 契约：无新路由；note-log **additive** `summary`/`summaryError`；arch 已 `--write`：`122/2/1481/1481/50/101`。
- 验证：`note-task` 131、`note-task-client` 175、`note-live-tab` 120、`note-projection` 140、`note-view` 93、`notebook-tab` 89、`routes-notes` 50 全 0；离线复现（`.dsh-scratch/notes-usage-repro.mjs`）成功/失败两条路径均符合预期；全套 **130/130**。
- 风险：每次生成多一次 ≤20s 短调用；旧日志显示「本次没有总结」；Host/客户端各一份 0.15 语言阈值（规则相同，未来可能漂移）；删除无二次确认。
- 回退：单 commit `git revert`（含 snapshot）。

## T-20261213-07 · 聊天 composer：另起位置、32px、灰底与焦点

- 用户可感知：composer 工具行顺序改为 `[选择模式][＋另起][model][工作区]`；select 与 chip 统一 32px 高、间距 8px；输入框与发送按钮有 4% 文字色灰底（浅色主题下不再纯白），聚焦只把 1px 边换成 accent（不再「变黑」）；输入框不再显示长提示句（完整说明只在 tooltip/aria-label）。
- 入口：`src/client/features/chat/pane.js`（顺序、`md-chat-mode-select`、placeholder 置空）；`src/client/app/theme.js`（`.md-chat-pane .md-chat-chip`/`button.md-chat-mode-select` 32px、textarea/send 灰底与 focus 规则）。
- 原因：boss 截图——另起不在答疑旁、chip 与 select 不等高、选中后黑边很丑、提示字太长。
- 契约：无路由/存储/locale 变化。
- 验证：`chat-pane` 311、`chat-chrome` 60、`chat-guard` 32、`chat-message` 68、`theme-scope` 10 全 0；全套 **130/130**。
- 风险：窄 pane 整行仍按既有 `flexWrap` 换行（未强制单行）；focus 只有 1px 变色，键盘可见性弱于 2px outline。
- 回退：单 commit `git revert`。

## T-20261213-08 · 无前缀/OCR 时禁用「生成本章笔记」

- 用户可感知：本章没有共享前缀或缺 OCR 时，「生成本章笔记」置灰，悬停说明原因；补齐后自动恢复可点（无需刷新）。读失败/空章节等异常一律 **fail-open**（保持可点，由 Host 报错兜底）。
- 入口：`src/client/features/notes/task.js`（`noteSourceGate` 状态机：loading/ready/no-prefix/no-ocr + 1.5s/8s 静默重读）；`panel.js`（`NoteTaskButton` 的 disabled 与 title）；复用 `features/chat/prefix.js` 的 `readChapterPrefix`（无新路由）。
- 原因：boss「没有 OCR 和建立前缀时不应该允许建立本章笔记，因为建立笔记是在导读会话的基础上，也走前缀」。
- 契约：无路由/存储键变化；只复用既有 `GET /pdfdesk/chat-prefix`。
- 验证：`note-task-client` 174（+22）、`note-live-tab` 120、`reader-presence` 17、`client-modules` 9 全 0；全套 **130/130**。
- 风险：门关着时的轮询（1.5s/8s）在同一章多入口同开时会被并发合并；右栏面板已打开时不置灰（该按钮同时是关闭出口）。
- 回退：单 commit `git revert`。

## T-20261213-09 · 拆卷 e2e 复跑验收（旧债）

- 结论：`.dsh-scratch/e2e-split-2026-12-12/e2e_split.py` **PASS 64 / XFAIL 0 / FAIL 0**（11.9s，exit 0）；脚本列出的 4 个历史缺陷正是 `c6e4e69` 已修的 4 项（整本同名崩溃、`--pending` 误判分卷、二次拆章虚报、`--json` 非纯 JSON）。
- 范围：临时库/脚本均在仓库外，未改仓库代码。
- 结论口径：拆卷 e2e 从「未验收」改为「已验收（64/64）」；真库仍无合订本，未做整库 9 本复跑。

## T-20261213-10 · HTML「给简单题」按钮（Host 半边）

- 用户可感知：习题页每个带地址的 `##` 题节（`::: stmt` 框）和**笔记页每张带地址的定理族卡片**（定理/定义/引理/推论/命题/公理/例子）右上出现「给简单题」图标按钮；证明、说明、答案、习题卡、公式、情景卡没有；打印版一张都没有。
- 入口：`src/host/html-render.js`（`boxActionButton`/`noteActionButton`/`ACT_CALLOUT_SLUGS`、`assignBoxAddresses` 让顶层 stmt 继承 `##` 地址、`renderBlockquoteOpen` 插卡按钮、`BRIDGE_SCRIPT` 委托选择器 `.pdfdesk-box, .pdfdesk-co` 发 `pdfdesk:act`、CSS/打印隐藏）；`src/host/routes/artifacts.js` 的 `HTML_RENDERER_VERSION` **5 → 6**（旧缓存 HTML 会自动重渲）；`test/html-render.test.mjs`（231）、`test/note-html.test.mjs`（58）、`test/artifact-html.test.mjs`。
- 协议（冻结）：`{ type:'pdfdesk:act', action:'simple-exercise', address, text }`；`text` 取容器 innerText 去按钮、压空白、4000 码点截断。
- 原因：boss「HTML 里现在一个按钮都没有」——设计早就有（spec §4.5），代码为零。
- 契约：无路由/存储/locale 变化；渲染器版本是缓存失效键，非契约；arch 零 diff。
- 实证：真实习题样张 6 按钮 / 6 个无地址框无按钮；真实笔记样张（Serre c06，56 卡）定理族 31 张全部带地址 → 31 个按钮，`:::` 残留 0；打印版按钮 0、无 act 协议。样例：`.dsh-scratch/ui-u-2026-12-12/sample-button.html`、`sample-note-button.html`。
- 风险：sidecar 缺失/过期 → 无按钮（书库目前没有 `.addresses.json`，要等 `article_pdf({addresses})` 写出）；折叠定理卡按钮在 details 内、折叠时不显示；未投影的 md 直出没有地址。
- 回退：单 commit `git revert`。

## T-20261213-11 · 「给简单题」客户端链路：隐藏注入 + 自动写回笔记

- 用户可感知：点按钮后聊天里**只出现模型回复**（「已收到你的指令，我来给你出些辅助理解这个定理的简单题」+ 题目），看不到自己那条请求；回答里的卡片自动写进笔记对应地址，重复点不重复写。
- 入口：`src/client/features/workspace/address-bridge.js`（`readActMessage`：frame 来源校验 + action 白名单 + P4 地址 + text 1..4000 截断）、`split.js`/`app/panes/reader.js`（补 bookId/code → `dispatchHtmlAction` → `CustomEvent('pdfdesk:html-action')`，事件已登记 `shared/events.js`）、`chat/pane.js`（只收本章 → 切习题槽 → 自动建会话 → `sendDraft({bypass:true})`；`HTML_ACT_MARK` 不可见前缀 + 按 key 丢弃，重开聊天也不显示；回合稳定后 `extractCard` 地址匹配则 `addNotebookBlock`，签名 `book|code|address|JSON(block)` 去重）；`src/client/shared/locale.js` 的 `exerciseContract` 值加了固定开场白与 `pdfdesk-card` 要求。
- 原因：boss 2026-12-13 确认的口径——请求不显示、目标是当前章习题会话（可自动建）、产出写回笔记对应地址。
- 契约：无新路由/存储键；`exerciseContract` 只改值；arch 零 diff（`122/2/1481/1481/50/101`）。
- 验证：新增 `act-bridge` 22、`chat-action` 27（含「重开也不显示」断言）；复跑 `chat-pane` 311、`chat-chapter` 86、`chat-guard` 32、`address` 78、`workspace-split` 247、`html-tab` 59、`events` 20、`client-modules` 9；全套 **132/132**；`client.js` 重建 **2,267,697 B**。
- 风险：runtime 若给 user 消息加料/改行，精确文本隐藏会失效（已加不可见标记作第二道保险）；聊天未挂载时事件无人接（不会自动开聊天）；跨章只 warn；前缀/会话创建失败时请求停在队列直到切章；旧习题会话没有新契约段（需新建会话）；围栏缺失只记日志。
- 回退：单 commit `git revert`（含 client.js）。

## T-20261213-12 · 适配 DSH 0.3.0-rc.1：fork 带 `parentSource`

- 用户可感知：升级到 DSH 0.3.0-rc.1 后，「新建答疑 / 习题 / 导读会话」（从本章共享前缀 fork 出来的分支）仍能正常创建；不再依赖后端把「重放事件的空会话」当成 fork 的兜底。
- 入口：`src/host/base-session.js`（`ensureBranchSession` 的 seeded 分支调用 `agents.create` 时补 `parentSource: { sessionId: manifest.base.id, endSeq: prefix.length }`）；新增 `test/fork-parent-source.test.mjs`（7 断言：fork 带父来源、endSeq=继承前缀长度、seed 条数一致、fresh 分支不带 parentSource）。
- 原因：DSH `v0.2.2-rc.3` 起的升级指南 *Fork creation takes a parent source*：fork 必须在 `seed` 之外给出 `parentSource: { sessionId, endSeq }`，前 `endSeq` 条 seed 事件必须是父会话已存储事件；0.3.0-rc.1 沿用该契约。已核对运行版本：`@deepseek-ai/dsh` **0.3.0-rc.1**（`DSH_INSTALL_DIR/package.json`），插件行 `include:pdfdesk` 为 `enabled/active`。
- 契约：无路由/存储键/locale/schema 变化；`parentSource` 是 `agents.create` 的 additive 入参；arch 零 diff。
- 验证：`node --check` 0；`fork-parent-source` 7/7；`chapter-prefix` 60/60；全套 **133/133**（36.2 s）。
- 风险：只覆盖 seeded fork（fresh/scan 分支无 seed，不需要 parentSource）；未在真机上点一次「新建会话」验证（需要 UI 操作），建议重启后顺手点一次。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：适配 DSH 0.3，本章会话分支（答疑/习题/导读）在升级后仍可正常新建。

## T-20261213-13 · 右栏退役：只退本插件的 tab，保留共用菜单

- 用户可感知：宿主右栏里不再出现「PDF阅读」自己的章 PDF 标签页与白纸标签页，右栏交给宿主自己的文件预览（Office / 会话文件 / 本章 PDF 一视同仁）；分栏 pane 的 ⋯ / 右键菜单不变，「文字增强」等动作照旧；从阅读器开会话后，右栏仍显示本章 PDF（走宿主文件预览）。
- 入口：`src/client/app/plugin.js`（`registerSidePreview` 删两个 `tabs.register` 与四个 `slots.inject('sidebar.right.pane.tab'[.title])`，删 `sideTabsReady`/`setSideTabsReady` 与 `ctx.inject(['sidebarRightTabs','slots'])`，只留 `contextMenus.register({ target: SIDE_MENU_KIND })`）；`src/client/features/sessions/create.js`（`openPdfInSession` 删 `sideTabAvailable`/`useOwn`/`pageRange`，恒开 `dsh-resource://file/session/<sid>/<rel>` + `{ destination:'sidebar' }`）；`src/client/features/blanks/blanks.js`（删死组件 `BlankSideView`/`BlankSideTitle` 与相关 import）；`src/client/features/reader/chrome.js`（删死组件 `SideTitle`）；新增 `test/side-retire.test.mjs`（28 断言）。
- 原因：boss 2026-12-13 拍板——只退本插件在宿主右栏的 tab，宿主 Office/会话预览保留；文字增强等动作走 pane 的 ⋯/右键菜单（该菜单此前已由 `menuKey` + `sideMenuProviders` 落地）。右栏注册（`patterns: [dsh-resource://pdfdesk/chapter/**]` + 两个 slot 注入）会抢掉宿主自己的文件预览，所以退注册、留菜单即可两不误。
- 契约：无路由 / locale 键 / localStorage / 事件 / schema 变化（`sideTabTitle` 变成未使用但键保留，删键属契约变更）；`shared/side-panel.js` 的 `SIDE_*` 常量与 `sideMenuProviderOf` 保留；arch 零 diff（`122/2/1481/1481/50/101`）；`client.js` 重建 **2,261,396 B**。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 5 文件；`side-retire` 28、`workspace-split` 247、`client-modules` 9、`panes-render`、`hook-bindings` 33、`reader-presence` 17、`workspace-layout` 120、`blank-open` 3、`blank-sheet-file` 37、`client-build` 16 全 0；`arch-snapshot` 零 diff；`check-routes` 32/36；`shelf-tree` 68；全套 **135/135**（37.4 s）。T1/T2 为既有欠债 13/24（干净 HEAD 同值，本片净增 0，见夜跑报告）。
- 风险 / 未覆盖：未真机——升级后首次启动若宿主右栏缓存了旧的 `dsh-resource://pdfdesk/**` tab，可能显示空面板，需重启后看一眼；右栏不再携带 `page/variant/pages`，不跟随阅读页（宿主文件预览不吃这些参数）；右栏不再有本插件 ⋯ 菜单，文字增强只在分栏 pane 可得；`theme.js` 的 `.md-blank-side` 四条规则与 `shared/side-panel.js` 的 `sideAddress`/`blankSide*` 成为未使用（`blank-sheet-file` 仍在断言 `.md-blank-side` 规则，本轮不动）；`docs/SIDE-PREVIEW.md` 仍描述旧流程，待文档片更新。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：右栏交给宿主预览：PDF阅读不再占用宿主右栏的标签页；分栏里的文字增强等操作保持不变。

## T-20261213-14 · 疑问框注入改走聊天草稿（只在「聊天已打开 + 答疑槽」）

- 用户可感知：在右侧预览里画一个疑问，**只有**聊天面板已经开在本章、且当前槽是「答疑」时，草稿框末尾才多出那段「看到疑问：…／〔本章〕…／第 N 页…／框选坐标…／pdf_page 指引／框选图片」；不自动发送、不切槽、不建会话、不开聊天。其它情况（没开聊天、聊天在别的章、当前是习题槽）画疑问只留标记，什么都不写——不再往任意打开的宿主会话输入框里塞。
- 入口：`src/client/shared/events.js`（新增 `QUESTION_INJECT_EVENT = 'pdfdesk:question-inject'`，登记 `CROSS_BUNDLE_EVENTS` 12→13）；`src/client/features/questions/inject.js`（`injectQuestionLine` 组同样文本 → `window.dispatchEvent(new CustomEvent(…))` → `return detail.handled === true`；删 `currentMainSessionId` / `beginPrefill` / `sessionService`；去重键改 `${bookId}|${code}|${question.id}`；文本逐字未变）；新增 `src/client/features/chat/questions-inbox.js`（React-free：`questionInboxTarget`、`appendQuestionText`）；`src/client/features/chat/pane.js`（`questionInboxRef` + 一次性监听 effect，命中时 `writeDraft(activeSlot, appendQuestionText(...))` 并置 `detail.handled = true`）。
- 原因：boss 2026-12-13 拍板——只有聊天界面已打开且当前槽是答疑时才注入、且进草稿不发送。旧实现找「主视图 retain 的会话」直接 `beginPrefill`，会注入到任意打开的宿主会话输入框，且完全不看本插件聊天面板。
- 契约：新增 1 个**包内**窗口事件（已登记）；无路由 / locale 键 / localStorage / endpoints 变化；arch 零 diff（`122/2/1481/1481/50/101`）。测试：新增 `chat-question-inject` 47 条；`events.test` 无硬编码清单（断言 20→21）；`chat-action.test:147` 的 import 钉板改为集合匹配（pane 现在一次导入两个事件名）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 6 文件；`chat-question-inject` 47、`events` 21、`chat-pane` 311、`chat-chapter` 86、`chat-draft` 30、`chat-guard` 32、`client-modules` 9、`chat-action` 27、`chat-message` 68、`chat-slots` 35、`seed-attachments` 7、`seed-guide-page` 12、`hook-bindings` 33、`panes-render`、`imports` 全 0；`arch-snapshot` 零 diff；全套 **135/135**（37.4 s）。T1/T2 既有欠债 13/24（本片新增 0）。
- 风险 / 未覆盖：未真机（重启后按报告「待手测」四条点一遍）；`questionInjectHint` / `questionInjectToggle` 的文案仍描述旧行为（「追加到当前会话输入框 / 只有右侧预览才注入」），本片禁改 `locale.js`，留待文案片只改值；同一章两个聊天面板同时答疑时两边各写一次各自草稿（与 `pdfdesk:html-action` 同构，不做互斥以免第三份状态）；没开聊天时创建的疑问不补发（按口径）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：在右侧预览里画的疑问，现在只写进已打开的本章「答疑」草稿框，不再跑到其它会话里，也不会替你发送；没开聊天或不在答疑时不写入，只留标记。

## T-20261213-15 · 默认输出设置：chat / html / both（seed 一处生效）

- 用户可感知：设置 →「特殊功能」最上面多一行「默认输出」，三档：只在对话里回答 / 交付 HTML 产物 / 两者都要（默认两者都要，老用户升级后行为不变）。选「只在对话里回答」后，新建的习题、导读与普通会话不再写文件、不出 HTML/PDF 产物，只在对话里讲，并说明可以切到「习题」或阅读器顶栏「生成本章笔记」要产物；答疑会话不受影响（本来就恒为对话回答）。只影响新建会话，旧会话 seed 已固化。
- 入口：`src/client/shared/storage-keys.js`（`OUTPUT_MODE_KEY='pdfdesk:output'`）；`src/client/features/settings/prefs.js`（`OUTPUT_MODES`/`readOutputMode`/`writeOutputMode`，无值坏值 → `both`）；`src/client/features/settings/dialog.js`（「功能」组首行 select + hint，面板本地读一次写回）；`src/client/shared/locale.js`（zh/en 各 +5：`settingsOutput`/`outputChat`/`outputHtml`/`outputBoth`/`settingsOutputHint`）；`src/client/features/questions/inject.js`（`OUTPUT_SEED_LINES` + `sessionSeedText` 在模式契约**之后**推一行，`qa` 不加）；新增 `test/output-mode.test.mjs`（61 断言）。
- 原因：欠债清单里「全局『默认输出 chat / pdf / both』设置尚未做」；且 `exerciseContract` / `guideContract` 写死了 `article_pdf` 交付，只在设置页加开关不会生效，必须让 seed 带上这一行。放在契约之后是**有意**的：`chat` 档要覆盖的正是那两条写死的产物流程（放前面会被更长更具体的契约压住）。
- 契约：新增 1 个 localStorage 键 `pdfdesk:output`（落在 `pdfdesk:` 前缀、随设置备份迁移）；locale zh/en 各 +5 键；无路由/endpoints/事件名变化。`arch-snapshot --write`：`122/2/1481/1481/50/101` → **`122/2/1486/1486/51/101`**。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 6 文件；`output-mode` 61、`settings-request` 6、`settings-tabs` 27、`chat-guard` 32、`client-modules` 9、`seed-guide-page` 12、`seed-attachments` 7、`paper-mode` 20、`events` 21、`env-steps` 37、`heat-style` 73、`heat-style-render` 26、`journal-toggle` 9、`typeset-preference` 23 全 0；T1 13 / T2 24（既有欠债，本片净增 0，改过的 5 个文件 0 条）；`arch-snapshot` 只多 locale 5 键×2 与 localStorage 1 键。
- 风险 / 未覆盖：未真机（没打开设置页看渲染，重启后看一眼「特殊功能」首行）；seed 那行是内联中文（与 seed 既有风格一致，英文书也读中文口径）；`chat` 档的覆盖句比需求稿多「以本档为准」半句（否则盖不住 `exerciseContract`）；旧会话不受影响。
- 回退：单 commit `git revert`（含 `client.js` 重建与 snapshot）。
- **CHANGELOG 草稿**：新增「默认输出」设置（只在对话里回答 / 交付 HTML 产物 / 两者都要，默认两者都要）：选「只在对话里回答」后新建的会话不再默默生成产物；老用户设置不变，答疑会话照旧只对话。

## T-20261213-17 · 无围栏回答也显示「生成卡片」（回合地址）

- 用户可感知：点笔记页/习题页的「给简单题」后，回答**没有** `pdfdesk-card` 围栏时也会出现「生成卡片」；点击走一次短调用（`/pdfdesk/answer-card`，Host 无围栏走模型兜底，不 fork、不带历史），失败只把按钮变「重试」并在控制台记一行 `[pdfdesk:answer-card]`，聊天与下一问不受影响；回答自带围栏时仍按围栏本地校验、**0 token**。
- 入口：`src/client/features/chat/card.js`（新增 `cardAddressOf({ qaAddress, turnAddress })` 围栏优先 / 回合地址兜底、`turnAddressKey(chatKey, slot, messageKey)`；`answerCardState` 只改注释口径）；`src/client/features/chat/pane.js`（`ChatAnswerCard` 收 `turnAddress`；`generate()` guard 从「必须有围栏」改为「必须有地址」，失败只 `console.warn` 并进 error 态；「给简单题」注入回合落定时把 `chatKey|slot|msg` → 地址记进内存 `turnAddresses`；行 gate 收窄为 `(activeSlot === 'qa' && card !== null) || turnAddress !== ''`）；`test/chat-card.test.mjs`（199，+18）。
- 原因：boss 2026-12-13 拍板——有地址、无围栏的答疑回答也要能生成卡片；Host 的无围栏兜底路径（`src/host/answer-card.js` 的 `no-fence` → 模型）此前客户端从未接。地址在本插件里唯一「带上地址的回合」来自 HTML「给简单题」的隐藏注入，故按回合记地址。
- 契约：无新路由 / locale 键 / localStorage / 事件 / schema；仍只调既有 `POST /pdfdesk/answer-card`（`clientEndpoints` 不变）；arch 零 diff。测试 pin 改 1 条（「card row is QA-only and needs a fence」→「答疑槽围栏 / 任意槽回合地址」，并新增「习题槽仅围栏 → 不显示」断言）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 3 文件；`chat-card` **199**、`chat-pane` 311、`chat-chapter` 86、`chat-guard` 32、`chat-message` 68、`client-modules` 9、`chat-action` 27、`hook-bindings` 33、`panes-render`、`imports` 全 0；`client-build` 16；T1/T2 13/24（既有欠债，净增 0；pane.js 仍 2 条既有 typing 债）。`client.js` 重建 **2,266,045 B**。
- 风险 / 未覆盖：未真机（重启后按报告「待手测」第 6 条点一遍：给简单题 → 无围栏 → 生成卡片 → 生成/重试）；习题槽「仅围栏」继续隐藏（卡片通常已被自动写回，避免第二个插入入口）；回合地址只在内存，重开聊天回落到围栏现状；「自动写回过的卡片再手动生成再加载」的极端组合仍可能重复 append 同一 block（`addBlock` 不去重，建议后续加 `cardHasBlock` 守卫，另开一片）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：没有卡片围栏的回答也能按需生成卡片；生成失败只提示重试，不打断聊天。

## T-20261213-16 · HTML S5：README / features 与 locale 说明对齐现状

- 用户可感知：README 与「功能全貌」里关于产物的说法与现在真实行为一致了——HTML 屏幕版是主产物（题框、`##` 题节地址锚点、点定理跳原文页、题框/定理卡上的「给简单题」按钮、目录、KaTeX、打印样式），习题默认交付 HTML、答疑只在对话里回答不出产物、长文档只在对话里输出；环境页与排版引擎说明改成「HTML 产物与 HTML 的阅读、打印不需要排版引擎，只有导出打印版 PDF 才需要」；设置页「疑问」两行也按新行为改写（只有聊天面板开在本章答疑会话时，疑问才进那个草稿框）。
- 入口：`docs/features.md`（附件与产物 / 导出与迁移 / 设置 / 环境检查四行）；`README.md`（要装 Python 吗 / 四种会话 / 产物区 / 依赖表 / 常见问题 5 条 / 导读描述）；`src/client/shared/locale.js`（**只改值**：`settingsTypesetHint`、`envStepsHint`、`envStepEngineBody`、`questionInjectHint`、`questionInjectToggle`，zh/en 各 5 处，键与占位符未动）。
- 原因：HTML S5 口径——文档与说明文案要和已落地的行为对齐。实证的过期点：`article-tool.js:997`（html 只写 md、不写 PDF、同名旧 PDF 保留）、`exerciseContract`（习题默认 `format:"html"`）、`qaContract`（答疑不出产物）、`tierSeed.long`（长文只在对话输出）、`guideContract`（导读是节笔记，默认读者所在的一节）、`inject.js`（疑问只进已打开的本章答疑草稿）。README 原有三处「长文 → PDF」、一处「导读 = 一张地图 + 默认按章」已不符。
- 契约：无。路由 / endpoints / locale 键集合 / localStorage / 事件名 / 测试 pin 全未变；`arch-snapshot` 零 diff（`122/2/1486/1486/51/101`）。`client.js` 重建 **2,266,809 B**（locale 值在 bundle 里）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check src/client/shared/locale.js`；`html-render` 231（真渲 `docs/features.md`）、`env-steps` 37、`typeset-preference` 23、`output-mode` 61、`chat-question-inject` 47、`settings-tabs` 27、`chat-guard` 32、`events` 21、`paper-mode` 20、`seed-guide-page` 12、`client-modules` 9、`client-build` 16 全 0；T1 **13 → 13** / T2 **24 → 24**（基线 HEAD `5bc7da2`，净增 0，locale.js 0 条）；`arch-snapshot` 零 diff；`check-routes` 32/36；`shelf-tree` 68；全套 **136/136**（37.3 s）。
- 风险 / 未覆盖：未真机（纯文本）；locale 里还有 7 处用「HTML 笔记」旧称（事实正确、只是叫法不统一，未改）；`features.md` 的 v1.4.0 基线声明与「导读按 规范/04」留待 major 复核。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：说明文档与设置里的文案跟现在的产物行为对齐：HTML 屏幕版是主产物，习题默认交 HTML，答疑不产出文件，长文档只在对话里输出；HTML 的查看和打印不需要装排版引擎，只有导出打印版 PDF 才需要。

## T-20261213-18 · 修掉 note-task / note-absorb 测试「done 后直读 log」的时序 flake

- 用户可感知：无（测试稳定性）。
- 入口：
  - `test/note-task.test.mjs`——新增 `waitTaskLog(harness, taskId, timeoutMs = 3000)`（轮询 `GET ?log=1` 直到 `json.log` 非 null，超时抛错并带最后一次响应），替换 6 处 `(await getTask(..., true)).json.log` 的直读（`:699` / `:761` / `:808` / `:918` / `:1070` / `:1131`）。
  - `test/note-absorb.test.mjs`——照原样定义同签名的本地 `waitTaskLog`（`:319`，注释写明同 note-task 的窗口问题），替换 `:530` 一处直读。两文件互不 import，复制 8 行；**不抽公共模块**（那会把 diff 扩到新文件与引用点）。
  - `src/**` 与断言文本、期望值一行未改。
- 原因：`runTask` 在 `try`/`catch` 里先落终态（`src/host/note-task.js:1599` done、`:1607` failed），支撑日志却在 `finally` 里、且在 `archiveTaskSession` 之后才 `writeNoteLog`（`:1638-1645`）；`waitTask(..., 'done')` 一看到 done 就立刻 `GET ?log=1`，落进这段窗口时 `readNoteLog` 返回 `null` → `log.prompt` 抛 `TypeError`（夜跑批复现：20 次约 2 次，全套里 1 次）。同时修掉 `test/note-absorb.test.mjs` 的同型读点：absorb runner 同构（`:1831` 落 done、`:1859` 才 `writeNoteLog`）。这是测试读写时序，不是产品缺陷。
- 契约：无——只动两个测试文件；未动 `src/**`、断言名、期望值、locale、路由、存储键、`package.json`。
- 验证（仓库根目录，除注明外 exit 0）：`node --check test\note-task.test.mjs` / `node --check test\note-absorb.test.mjs` → 0；`node test\note-task.test.mjs` 复跑 **20 次全绿**（每次 `131/131 checks passed`）；`node test\note-absorb.test.mjs` 复跑 **20 次全绿**（每次 `56/56 checks passed`，与改动前断言数一致）；`node test\routes-notes.test.mjs` → 0（50）；`node test\notes-callout.test.mjs` → 0。
- 风险 / 未覆盖：超时 3 s（实测窗口毫秒级）；超时仍为 null 时抛错，不会静默通过，也不放宽任何原有断言。`waitTaskLog` 在两个测试文件里各一份（刻意不抽公共模块）。
- 回退：单 commit `git revert`（纯测试文件，无数据/构建影响）。
- **CHANGELOG 草稿**：无（测试稳定性：只改测试，用户可见行为不变）。

## T-20261213-19 · 「给简单题」点了必须落地：没开聊天自动开、开了没点亮就点亮、就绪后自动发一次

- 用户可感知：习题/笔记 HTML 里的「给简单题」不再点了没反应——本章没开聊天时自动分栏把聊天开出来、习题会话自动建好，前缀/会话就绪后自动把请求发出去**一次**；聊天开着但没点亮时会把那个聊天标签点亮再发。前缀还没建时聊天里显示既有的「建立前缀与 OCR」卡片（**不弹错误**），建完自动发出；只有工作区未选时才多一行既有文案「请先选择或新建一个工作区，再开始会话。」。连着点同一个按钮只发一次。
- 入口：新增 `src/client/features/chat/act-queue.js`（按章等待队列：`queueChatAct` 同一次点击保留原 id / `peekChatAct` / `takeChatAct` / `dropChatAct` 按 id / `clearChatActs`）；`src/client/app/panes/reader.js`（`dispatchHtmlAction` 改成「先入队 → 再叫醒」；新增 `revealChat`：已有 chat tab → `activateTab` + `setLayout split`，没有则走既有 `openChat()`/`chatOpenActions`）；`src/client/features/chat/pane.js`（事件监听只当叫醒；新增队列 effect：落习题槽 → 交给既有 prefix 门槛/自动建会话/受控发送，状态变化重跑、不用定时器；`spendAct` 按这次发送携带的 act id 清队列；`actNotice` 只承载「工作区未选」）；新增 `test/chat-act-queue.test.mjs`（36 断言）。
- 原因：监听只存在于聊天 pane 挂载时，而 `ChatPane` 只在「本章 layout=split 且该 pane 的激活 tab 是 chat」时渲染（`workspace/split.js:838`），所以没开聊天/没点亮时点击**没有任何接收者**；而且即便这次点击把聊天开出来，页层 `dispatchEvent` 发生在 pane 挂载**之前**，事件必丢——队列是唯一能跨挂载边界的手递。既有 prefix/会话等待逻辑本身是对的（发送 effect 在 `prefixLocked` 处早退且不清请求），缺的只是让 act 活到 pane 存在。
- 契约：无路由 / localStorage / endpoints / 事件名 / locale 键变化（原因行复用既有 `workspaceRequired`）；无第三套动作（只用 `activateTab`/`setLayout`/`openTab` 等既有 action）；arch 零 diff（`122/2/1486/1486/51/101`）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 3 文件；`chat-act-queue` **36**（新）、`act-bridge` 22、`chat-action` 27、`workspace-split` 247、`workspace-pane-chapters` 66、`panes-render`、`chat-pane` 311、`client-modules` 9、`hook-bindings` 33；另 `chat-chapter`/`chat-slots`/`chat-question-inject`/`chat-draft`/`chat-guard`/`chat-prefix`/`chat-session-*`/`chat-message`/`chat-card`/`events`/`workspace-layout`/`workspace-chapters`/`notices`/`notice-dismiss`/`answer-card` 全 0；`arch-snapshot` 零 diff；`check-routes` 32/36。T1 **13→13** / T2 **24→24**（净增 0，pane.js 仍为既有 2 条 `sendDraft` 类型错）。
- 风险 / 未覆盖：未真机（重建 client.js 后手点）；**窄栏（<900px）**聊天不出现，act 在队列里等区域变宽（与既有「开始聊天」同源，未加提示以免新增 locale 键）；聊天被切到别的章时 act 等该章被选中（跨章仍只 warn）；打开聊天时若答疑槽本就为空，既有默认槽自动建会话仍可能发生（未真机确认）；act 只在内存、刷新即丢；发送被拒视为花掉、不重试（与旧行为一致）；队列只在用户切离习题槽时丢弃（沿用既有语义），无 TTL。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：习题里的「给简单题」现在点了就一定有着落——自动把聊天开出来、自动建好习题会话并发出请求；前缀还没建时会显示建前缀卡片，建完自动发送；聊天开着但没选中也会自动点亮；连点只发一次。

## T-20261213-21 · 笔记进产物区并置顶（笔记也是一种产物）

- 用户可感知：书架里展开一章，产物列表**最上面多一行「笔记」**，显示「已生成 N 张卡片 · 最后修改时间」；点名称或「打开」就把本章笔记 tab 打开——本章正在读时只在旁边点亮笔记半栏（页码/缩放/墨迹不动），没在读就先打开本章再并排开笔记。没有卡片时不显示这一行；章里有笔记、却一个产物文件都没有时，列表也还在（不再落回空态提示）。
- 入口：`src/client/features/artifacts/artifacts.js`（新增纯函数 `noteRowOf({cards, updatedAt})` → `{note:true,cards,mtime}|null`、`withNoteRowFirst(rows, noteRow)` → 置顶且不改产物顺序；`ChapterFiles` 一次 `GET /pdfdesk/notebook?book&code` 读章笔记 + `noteItem(row)` 行，复用 `md-product*` 行式，名按钮与「打开」都是真按钮）；`src/client/features/env/diagnostics.js`（ChapterRow→ChapterFiles、BookSheet→ChapterRow 两跳转发 `onOpenNotebook`）；`src/client/app/use-workbench.js`（新增 `openChapterNotebook`：`notebookOpenActions` + 单栏先 `placeTabActions`，仅当阅读器不在本章时 `openReader`）；新增 `test/artifact-note-row.test.mjs`（35 断言）。
- 原因：产物区只渲染 `productsOf(items)` 的文件行，笔记是 store 里的 `notebook` tab、入口只在阅读器顶栏，所以「笔记也是产物」缺的只是一行 + 一次点击接回既有 `notebookOpenActions`（不新增第三套状态/tab/菜单）。
- 契约：路由无（复用 `GET /pdfdesk/notebook`）；locale 键无（复用 `noteGroup`/`noteCards`/`noteViewTitle`/`artifactOpen`）；localStorage / 事件名 / notebook schema 无变化；arch 零 diff（`122/2/1486/1486/51/101`）。测试 pin 改 1 条：`artifact-source-session` 的「a product row opens its primary file」由 `products.map(product =>` 改为 `listRows.map(row =>`（另两条主张保留，顺带钉住置顶）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 5 文件；`artifact-note-row` **35**（新）、`artifact-source-session` 19、`html-tab` 59、`panes-render`、`hook-bindings` 33、`client-modules` 9、`shelf-tree` 68、`workspace-split` 247；另 `notebook-tab`/`note-live-tab` 120/`note-view` 93/`chat-pane`/`clock-messages`/`heat-style`/`journal-toggle` 全 0；`arch-snapshot` 零 diff；全套 **138/138**。T1 **13→13** / T2 **24→24**（净增 0）。
- 风险 / 未覆盖：未真机（重建 client.js 后手点）；副信息复用 `noteCards` 呈「已生成 N 张卡片」（boss 原话「N 张卡片」，要逐字需新增 locale 键，本波未开）；卡数含 hidden/墓碑未过滤；章内加卡片后回书页数字可能短暂偏旧（靠重载/重新展开刷新，未加跨视图同步）；「有笔记零产物」时不再显示原空态提示（一行可回退）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：产物列表最上面新增一行「笔记」，有卡片才出现并永远置顶；点它直接打开本章笔记（正在读的时候开在旁边，不打断阅读），不用再进阅读器顶栏找。

## T-20261213-20 · 「懂了吗」概念行迁进插件聊天，宿主会话里取消

- 用户可感知：插件聊天里**每条已完成的 AI 回答下方**出现「懂了吗」概念行（流式中不出现）；✔ 变灰并写概念账本；× 写账本（`unknown`）并把「我没跟上「概念」：能换个说法再讲一遍吗？」**追加进当前槽的未发送草稿**（不发送、不切会话、别的槽草稿不动）；**DSH 原生会话底部不再出现这一行**。
- 入口：`src/client/features/concepts/concepts.js`（新增并导出 `shouldAskViaComposer(props)`；`ConceptAction` 增加可选 `onAsk?: (text) => void`；`ask()` 改为「先写账本 → 有 `onAsk` 交给它，否则仍走宿主 `beginPrefill`」，GET/POST/手动添加/`conceptSeenAt` 去重一行未动）；`src/client/features/chat/pane.js`（`CONCEPT_ROW_STYLE` + 消息行内 `conceptRow`：`sessionId=effectiveId`、`messageId=message.key`、`onAsk=text => writeDraft(activeSlot, appendQuestionText(draft, text))`，门控 `assistant && !streaming && effectiveId!=='' && 有稳定 key`，放在 `ChatBubble → cardRow → ChatIncome` 之后收尾）；`src/client/app/plugin.js`（删 `conversation.chat.assistant-actions` 槽注册与 `ConceptAction` import，其它注册不动）；新增 `test/chat-concepts.test.mjs`（38 断言）。
- 原因：boss「底部这个『懂了吗』概念画像要迁移到我们的聊天里去，把外面的取消掉」。旧挂载点是宿主会话槽（一条 finalized 回答一行），插件聊天面板没有；且 × 旧路径无条件写宿主输入框。
- 契约：路由 / locale 键 / localStorage / 事件 / schema 全无变化（复用 `conceptQuestionLead` 等既有键）；arch 零 diff（`122/2/1486/1486/51/101`）。测试 pin 改 1 条：`chat-pane` 的「the pane keeps no dev diagnostics」放宽 `sessionId:`（本片要传这个合法 prop，其余 ban 保留，并钉 `sessionId:` 全场恰好 1 次）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 5 文件；`chat-concepts` **38**、`concepts` 34、`chat-pane` **311**、`chat-chapter` 86、`chat-guard` 32、`chat-message` 68、`panes-render`、`hook-bindings` 33、`client-modules` 9、`events` 21、`chat-question-inject` 47、`chat-card` 199、`answer-card`、`side-retire` 28、`theme-scope`、`imports` 全 0；`arch-snapshot` 零 diff；`check-routes` 32/36；**T1 13→11、T2 24→22**（顺带把 `sendDraft` 的 `@returns` 从 `Promise<void>` 改成 `Promise<boolean | undefined>`：1 行 JSDoc、零行为，消掉本文件两条既有类型错）。
- 风险 / 未覆盖：未真机（重启 + 重建 `client.js` 后手点四处：聊天内行、× 落本槽草稿、宿主会话无此行、流式中不闪）；`conceptSeenAt` 是**全局**去重，整窗首次挂载时多条回答同时发 `concepts/session`，先返回的行拿走整批新概念，最新一轮可能挂到视窗里较老那条回答下（宿主时代同机制，聊天可见行更多、更容易撞上）；空账本时每条回答都会有一个「＋ 标记概念」（既有行为）；窄分栏里 `.md-concept-pop`（280px、行下弹出）可能被消息滚动区裁切（theme.js 边界外，未改）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：「懂了吗」概念画像迁入阅读器聊天：每条 AI 回答后可直接标记「会了 / 没跟上」，点「没跟上」会把追问写进当前聊天的输入框等你确认发送；DSH 原生对话里不再出现这一行。

## T-20261213-22 · HTML 按钮动作分两种：习题题节拆解搭梯子、定理/定义卡判断选择，证明无按钮

- 用户可感知：习题 HTML 每个题节右上角的按钮改叫「**拆解这道题**」——点了让 AI 沿这道题**自己的解题逻辑**拆成 2–4 个更简单的命题（每个给简短证明/答案，由易到难或环环相扣，最后回到原题，并标出对应原题的哪一步）；笔记 HTML 里定理/定义/例子卡片的按钮改叫「**检验理解**」——点了出 1–2 道**判断或选择题**（给答案与一句理由）。证明、说明/答案卡、打印页照旧没有按钮；旧缓存页面（按钮值仍是 `simple-exercise`）也按地址自动落到新的两种语义。
- 入口：`src/host/html-render.js`（新增 `boxActOf`：`thm-exr*` → `scaffold`「拆解这道题」、其它 → `check`「检验理解」；`boxActionButton` 用它；`BRIDGE_ACTION_SIMPLE` 拆成 `BRIDGE_ACTION_SCAFFOLD`/`BRIDGE_ACTION_CHECK`）；`src/client/features/workspace/address-bridge.js`（`BRIDGE_ACT_ACTIONS` = `['scaffold','check','simple-exercise']`，旧值保留兼容）；`src/client/features/chat/pane.js`（`htmlActKindOf` + `htmlActRequest` 生成 `【来自笔记 · 拆解】`/`【来自笔记 · 检验】` 两种隐藏注入，旧值按地址前缀回退；`SIMPLE_EXERCISE_ACTION`/`simpleExerciseRequest` 退役）；`src/client/shared/locale.js` 的 `exerciseContract` **值**（zh/en，键不变）；`src/host/routes/artifacts.js`（`HTML_RENDERER_VERSION` **6 → 7**：旧缓存 HTML 的按钮文案也跟着换）；新增 `test/html-act-kinds.test.mjs`（22 断言）。
- 原因：boss 2026-12-13 当面纠正——所有按钮都发同一个 `simple-exercise` 并注入「出 1–2 道只考这个定理理解的简单题」，对习题题节语义是错的；习题要拆解搭梯子、笔记定理/定义卡要判断选择题、证明靠读者点地址跳原文 PDF 自己读。地址是唯一在两处都已存在且不会被改写的信号（习题题节只可能是 `thm-exr-*`），所以判定只放一处、不引入文档类型分支。
- 契约：无新路由/端点/localStorage/事件名/locale 键；`pdfdesk:act` 消息形状不变，动作值新增 `scaffold`/`check`（旧 `simple-exercise` 保留）；arch 零 diff（`122/2/1486/1486/51/101`）。测试 pin 改：`act-bridge` 白名单、`chat-action` 导入/模板拆两条、`chat-act-queue` 导入/期望、`html-render` 两处、`note-html` 一处、`artifact-html` 三处（renderer 6→7）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 11 文件；`html-act-kinds` **22**（新）、`html-render` 231、`note-html` 58、`artifact-html` 74、`act-bridge` 22、`chat-action` 30、`chat-act-queue` 36、`chat-pane` 311、`client-modules` 9、`events` 21、`note-preview`/`routes-notes`/`note-projection` 等全 0；`arch-snapshot` 零 diff；`check-routes` 32/36；全套 **140/140**；T1 **11→11** / T2 **22→22**（改过文件 0 条）。`client.js` 重建 **2,280,666 B**。
- 风险 / 未覆盖：未真机（重建后手点习题页/笔记页/旧缓存页）；`check` 仍落在本章「习题」会话并沿用自动写回笔记（B7 链路）；契约两种 kind 的开场白各改了一句（zh+en，用户可见）；`reader.js`/`act-queue.js`/`events.js`/`card.js`/`split.js` 共 7 处历史注释仍写「给简单题」；折叠定理卡按钮在 `<details>` 内、折叠时不显示（既有）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：HTML 页面按钮分两种：习题题节的「拆解这道题」会沿原题自己的解题逻辑拆成几步更简单的小题（每步给简短证明，最后回到原题），笔记里定理/定义卡的「检验理解」会出 1–2 道判断或选择题；证明不再带按钮，旧页面也自动按新语义工作。

## T-20261213-23 · 习题「拆解」拆成三个按钮：同逻辑 / 按逻辑 / 自动，回答第一行声明本次拆法

- 用户可感知：习题 HTML 每个题节右上角的「拆解这道题」变成三个小按钮「同逻辑 / 按逻辑 / 自动」——同逻辑=先证更简单或更弱的命题、让原题随之成立；按逻辑=把解答拆成前后依赖的子目标；自动=让 AI 自己挑一种。点哪个都按同一条梯子拆（2–4 个更简单的命题、每个给简短证明/答案、由易到难或环环相扣、最后回到原题、标出对应原题哪一步），并且**回答第一行先写「拆法：…」**（自动模式写「拆法：自动（本次用同逻辑）」这类），读者一眼知道这次用的是哪种拆法；点之前不用自己判断哪种适合。笔记卡的「检验理解」与打印页不变。
- 入口：`src/host/html-render.js`（`boxActOf` 改为按地址返回按钮表：`thm-exr*` → `SCAFFOLD_BUTTONS` 三个、其它 → `CHECK_BUTTON`；`boxActionButton` 多按钮时包 `<span class="pdfdesk-act-group">`，单按钮字节不变；新增 group CSS + 标签行让位 156px + print 隐藏；桥脚本取文本改为剥离容器内**所有**动作按钮文字，否则注入的「原题」尾巴会带三个标签）；`src/client/features/workspace/address-bridge.js`（白名单加三个模式值，旧两个保留）；`src/client/features/chat/pane.js`（`htmlActKindOf` 返回 `{kind,mode}`，旧 `scaffold`→`auto`、旧 `simple-exercise` 仍按地址判家族；`htmlActRequest` 拆解分支多一行「拆法：」+ 模式句 + 声明行要求，梯子约束三模式共用）；`src/client/shared/locale.js` 的 `exerciseContract` **值**（zh/en，键不变）；`src/host/routes/artifacts.js`（`HTML_RENDERER_VERSION` **7 → 8**：旧缓存页仍是单按钮，bump 让重开时换成三按钮）。
- 原因：boss 2026-12-13 08:3x——「我是用户怎么知道怎么样的适合这道题呢？」三种拆法一次给出、不需用户预判，但每份产出要有小字声明本次拆法（也帮读者理解题目）。「重新生成」不在本片，S4 复用这三个动作值。
- 契约：无新路由/端点/localStorage/事件名/locale 键；`pdfdesk:act` 形状不变、动作值新增三个（旧两个保留）；arch 零 diff（`122/2/1486/1486/51/101`）。测试 pin 改：`act-bridge` 白名单、`html-render` 按钮标记 5 条 + 打印 CSS + 假 DOM 补 `querySelectorAll`、`chat-action` 期望文本/白名单/回退、`artifact-html` renderer 7→8 三处（`chat-act-queue` 未改）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 9 文件；`html-act-kinds` **30**、`html-render` **234**、`artifact-html` 74、`note-html` 58、`act-bridge` 22、`chat-action` **31**、`chat-act-queue` 36、`chat-pane` 311、`client-modules` 9、`events` 21；`arch-snapshot` 零 diff；`check-routes` 32/36；T1 **11→11** / T2 **22→22**（改过文件 0 条）。
- 风险 / 未覆盖：未真机（重建 `client.js` 后手点三个按钮、看第一行声明）；三个文字按钮共占 140px、窄栏（笔记半栏 ~400px）下标签行让位 156px 需真机确认不挤；三种请求各多带一句 `pdfdesk-card` 围栏要求（与 locale 里那份重复一次）；桥脚本取文本一处已改（协议/消息形状不变）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：习题页的「拆解」拆成三个按钮——「同逻辑」先证更简单的命题再让原题跟着成立，「按逻辑」把解答拆成前后依赖的子目标，「自动」让 AI 自己挑；不用事先判断哪种合适，AI 每次回答第一行都会写明本次用的拆法。

## T-20261213-26 · 文档漂移修正：右栏退役后的 SIDE-PREVIEW / todo / TESTING 对齐

- 用户可感知：无（文档）。
- 入口：`docs/SIDE-PREVIEW.md`（H1 加「· 已退役」+ 开头退役 banner；§1/§3 标「（历史）」并加作废说明；§7 新增「右栏 tab 注册退役」行；§10「注册」行改成「只注册 contextMenus 共用菜单」，历史章节一条未删）；`docs/todo.md`（T-20261124-06 / T-20261125-14 / T-20261125-15 三行状态格与 T-20261124-06 详情改成「已关闭」，未重排其它条目）；`docs/TESTING.md`（§4b 标题标「已退役」+ 一条只作历史的说明）。
- 原因：`c0c27f5`（T-20261213-13）删掉 `sidebarRightTabs.register` 与两个 `sidebar.right.pane.tab` slot 注入后，本插件在右栏只留 `contextMenus` 共用菜单；开会话改走 `dsh-resource://file/session/<sid>/<rel>` + `{destination:'sidebar'}`。`next.md` T-20261213-13 的风险行与本批「仍待做」⑥ 都记着这几份文档仍是旧口径。`todo.md` 里本批五件事从无条目（只在 `next.md`），本片不新增条目（新增属队长权限）。
- 契约：无（零代码 / 零测试 / 零 locale / `next.md` 未动）；arch 零 diff。
- 验证：`node .dsh-scratch/check-docs.mjs docs/SIDE-PREVIEW.md docs/TESTING.md` → `DOC LINKS OK (2 files checked)`；`docs/todo.md` 的 26 个缺失 token 在 HEAD 原文即存在（本片净增 0）；三份文件 `U+FFFD` = 0、无 BOM、行尾与改前一致、表格 pipe 数与表头一致。
- 风险 / 未覆盖：`docs/SIDE-PREVIEW.md` §10 标题「（client.js）」与「右侧组件」行仍列已删的 `SideTitle`（超出本片范围）；README 5 处旧口径（右栏疑问框、右栏白纸 tab、右栏「跳到会话」、番茄钟「自家预览」、`给简单题` 旧名）与 `locale.js:1305` 的 `questionInjectHint` 未改——已列进本批「仍待做」。
- 回退：`git checkout -- docs/SIDE-PREVIEW.md docs/TESTING.md docs/todo.md`。
- **CHANGELOG 草稿**：无（文档）。

## T-20261213-24 · 笔记块级隐藏（数据层）：按块记录剪枝、卡片与块内容不动

- 用户可感知：无（本片只落存储与接口；块级隐藏的按钮/渲染由另一片接管）。行为上：一张卡里的块可以各自被隐藏/恢复，隐藏只写一条剪枝记录，块正文、id、顺序、整卡的隐藏状态都不受影响。
- 入口：`src/host/stores/notebook.js`（新增导出 `hideBlock` / `restoreBlock` / `hiddenBlockIds`，内部 `pruneBlock` / `carriesBlock` / `lastBlockAction`；模块头补块级 tombstone 说明）；`src/host/routes/notes.js`（`BLOCK_TARGET = /^blk-[A-Za-z0-9-]{1,40}$/u`；`/pdfdesk/notebook` 的 `hide`/`restore` 增可选 `blockId`，非法 → 400 `invalid-block`，不带时旧整卡路径逐字不变）；新增 `test/notebook-block-prune.test.mjs`（50 断言）；`test/routes-notes.test.mjs` +18（50→68）。
- 原因：`prune` 记录形状与 `sanitize` 读写早已允许 `blockId?`（`stores/registry.js` 的 schema 也写了），但没有任何写入函数用它；boss「把笔记读薄」要求块可单独隐藏，且答疑卡/习题卡各自独立，不能隐藏定理连带答疑。渲染与 UI 分片做，本片只补 API。
- 契约：无新路由/端点/action 白名单项/locale 键/localStorage/事件名/存储 schema 变化（`blockId?` 是既有 schema）；请求体新增可选 `blockId`（additive），新增错误码 `invalid-block`（同一端点、仅新字段非法时出现）；返回形状仍 `{ ok, notebook }`；arch 零 diff（`122/2/1486/1486/51/101`）。测试 pin 只加不改：`routes-notes` 50→68。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 4 文件；`notebook-block-prune` **50**（新）、`routes-notes` **68**、`notebook` 166、`notebook-prune` 57、`stores` 127、`note-projection` 140；`arch-snapshot` 零 diff；`check-routes` 32/36；`shelf-tree` 68；T1/T2 本片改过文件 0 条。
- 风险 / 未覆盖：无 UI/无真机；渲染片需按 `hiddenBlockIds` 过滤块（它只返回该卡仍携带的 id）；`blockId: ''` 判 400（严格按规格）；合法但不存在/属于别卡的 id 返回 200 + 原样 notebook；卡级与块级剪枝是两条独立轴（`hideCard` 不隐藏块，`hideBlock` 不隐藏卡）。
- 回退：单 commit `git revert`（无 `client.js` 重建、无 schema 迁移；回退后遗留的 `blockId` 剪枝记录是惰性数据，`sanitizePrune` 照样读得进）。
- **CHANGELOG 草稿**：笔记支持按块隐藏——一张卡里的答疑、习题结果、导读条目可以各自收起，不再必须整张卡一起隐藏；隐藏只做记录，原文与顺序都还在，随时可恢复。（与渲染片合并发布时再据此措辞。）

## T-20261213-25 · T1/T2 类型欠债收口（纯 JSDoc/类型，零行为）

- 用户可感知：无（只改 JSDoc 注解、类型谓词与局部类型收窄变量；无分支/返回值/文案变化）。
- 入口：`src/host/intent.js`（`isRecord` 的 `@returns` 写成类型谓词 `value is Record<string, unknown>`，清 5 条 `services` unknown 收窄错误）；`src/host/note-task.js`（同法清 `block`/`usage` 8 条；两处 `cancelSignal` 加 `@type {promise: Promise<void> | null, resolve: ((value?: unknown) => void) | null}`，清 4 条 `Promise<any> → null`）；`src/client/features/chat/draft-store.js`（`drafts` 加 `@type`）；`src/client/features/notes/view.js`（`entry` 补 `@type`）；`src/client/features/notes/panel.js`（props JSDoc `onStop?:` → `onStop:`；运行期 `typeof` 守卫保留）；`src/client/features/workspace/split.js`（`props.onPageJumpConsumed` 先读进局部 const，让 `typeof` 收窄进闭包）。
- 原因：T1/T2 基线 11/22 条全部落在 `ctx.get()`/`services` 的 `unknown` 收窄与 `{ promise: null }` 初值上；`isRecord` 本有谓词语义，被显式 `@returns {boolean}` 挡住了 TS 5.5 的推断。
- 契约：无路由/locale/localStorage/事件/schema 变化；arch 零 diff（`122/2/1486/1486/51/101`）；`client.js` 需整批重建。
- 验证（仓库根目录）：`node --check` 6 文件 0；T1 **11 → 1**、T2 **22 → 1**（都只剩 `src/host/note-projection.js:276`，属 N1 片文件）；全套 141 文件里唯一红是 `client-build` 的**陈旧产物戳**（HEAD 上本来就红：戳 `34ba29e9…` ≠ `src/client` 哈希 `683c804e…`），重建即绿，其余全绿。
- 风险 / 未覆盖：`panel.js` 的 `onStop` 在 JSDoc 里从可选收紧为必填（两个调用点本来就都传；源码扫描测试还 pin 了字面量 `props.onStop()`，故不用局部别名）；**本仓 `core.autocrlf=true` 且无 `.gitattributes`：不要用 `git checkout --`/`git restore` 复原源码**，会把 LF 写成 CRLF 并弄红 `chat-pane`/`workspace-pane-chapters` 一类按 `,\n` 匹配的源码扫描断言；无真机验证（纯类型）。
- 回退：`git checkout -- <6 files>` 后**必须把行尾改回 LF** 再跑测试。
- **CHANGELOG 草稿**：无（纯类型注解，用户不可感知）。

## T-20261213-27 · 笔记页重排：主线索引 + 骨架行 + 固定元素顺序 + 不可见地址锚 + 两枚动作按钮

- 用户可感知：一章的「笔记」页顶部多一张**常显**的主线索引（节 → 条目两级，点条目跳到该条、并可在右侧打开原文），下面每个条目先是一行**骨架**（`定理 9` + 书上原文第一句摘录，长句截到 80 字、公式保留成对），再依次是「按例子的证明」（默认折叠）/「答疑卡」/「简单习题」/「习题卡」；条目右上角两枚按钮「按例子的证明」「生成习题」。没有内容的条目不再显示空卡片，但仍可跳到它的位置（不可见锚）；索引只列有内容的条目。
- 入口：`src/host/note-projection.js`（新增 `BLOCK_ORDER`/`FOLDED_TYPES`/`SKELETON_LIMIT`/`ANCHOR_KIND`、`orderedBlocks`、`skeletonLineOf`+`cutOutsideMath`、`calloutMarkdown`、`entryCallouts`、`anchorCallouts`、`sectionAddresses`；`cardCallouts` 改按固定顺序并记 `rendered`；`renderTheorem` 走 `entryCallouts`；`renderSection` 末尾补空锚；`output` 增 `rendered`）；`src/host/html-render.js`（`ENTRY_ACTIONS`+`BRIDGE_ACTION_WALK`、`noteActionButton` 产两枚文字按钮、`calloutAnchorAttributes` 返回 `anchorId`、`CALLOUT_STYLES` 加 `锚`、`.pdfdesk-co--anchor` 零高 CSS、两条按钮宽度/让位 CSS、`tocHtml(…, {open})` + `buildTocFromEntries` 传 `open`）。
- 原因：boss 2026-12-13 08:3x 定的结构——主线先看见（索引常显、节→条目两级），每个条目先给「它到底说什么」的原文骨架，再按读者固定会问的顺序给解释；没内容的地方不占地方。全仓库只有 `/note-preview`、`/note-html` 传 `tocEntries`，因此复用既有 `toc` 通道，不造第二套目录。
- 契约：无新路由/端点/locale 键/localStorage/事件名/存储 schema；`pdfdesk:act` 形状不变，新增动作值 `walk`（客户端白名单见 T-20261213-28）；`HTML_RENDERER_VERSION` 保持 8（笔记页 `no-store` 现渲，artifact 缓存不受影响）；arch 零 diff。测试 pin：`note-projection` 140→**153**、`note-html` 58→**61**、`html-render` 234→**236**、`html-act-kinds` 30→**32**；`note-preview` 未改。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 2 文件；`note-projection` 153、`note-html` 61、`note-preview` 39、`html-render` 236、`artifact-html` 74、`note-cards` 208、`note-task` 131、`routes-notes` 68、`note-live-tab` 120、`note-view` 93；`arch-snapshot` 零 diff；`check-routes` 32/36；`shelf-tree` 68。
- 风险 / 未覆盖：未真机（两枚文字按钮 ≈156px 与 176px 标题让位需窄栏确认）；三处实现取舍待 boss 确认（`guide-card` 四字段并入骨架行、`guide-gap` 排在推导之后、习题条目也给两枚按钮）；空锚只补「已渲染的节」，整节无内容处的地址仍不可跳；索引标题仍是「目录」。
- 回退：与 T-28 同 commit `git revert`（含 `client.js` 重建；无 schema 迁移）。
- **CHANGELOG 草稿**：笔记页按「先看主线，再看解释」重排——顶部一张常显的主线索引；每条先给一行原文骨架，下面依次是「按例子的证明」（折叠）/「答疑卡」/「简单习题」/「习题卡」，右上角两枚按钮「按例子的证明」「生成习题」；没有内容的条目不再显示空卡片，但链接照样能跳过去。

## T-20261213-28 · 笔记骨架行「按例子的证明」：`walk` → 答疑槽隐藏注入 → `guide-derivation` 自动写回

- 用户可感知：笔记条目右边的「按例子的证明」点得动——聊天切到**答疑槽**（本章没开会话自动建、前缀未建时显示既有建前缀卡片），自动发一次隐藏请求，让 AI 挑一个**最小、能算或能验证的具体例子**把该条定理/定义的证明走一遍（2–4 段，结尾回到一般情形）；这一轮结束后结果**自动写回该条目地址**，笔记刷新后以折叠的「按例子的证明」出现。旁边「生成习题」仍落习题槽。
- 入口：`src/client/features/workspace/address-bridge.js`（白名单加 `walk`）；`src/client/features/chat/pane.js`（`htmlActKindOf` 加 walk；新增 `htmlActSlotOf`：walk→答疑、其余→习题；`htmlActRequest` 第三套 `﻿【来自笔记 · 按例子证明】`；`beginExerciseTurn` 支持 `options.slot`，队列/离槽/发送 effect 按 pending 自己的 slot；自动写回与「加载卡片」改走 `cardWriteBlockOf`）；`src/client/features/chat/card.js`（新增 `CARD_WRITE_TYPES` 与纯函数 `cardWriteBlockOf(card)`，取第一条 `qa`/`guide-derivation` 块；`qaCardOf` 未动）；测试 `act-bridge`/`chat-action`/`chat-card`/`html-act-kinds` 新增，`chat-chapter`/`chat-act-queue` 各同步 1 条 pin。
- 原因：Host 已出按钮，但客户端三层都不认 `walk`——桥接白名单拒收、`htmlActKindOf`/`htmlActRequest` 没有第三种 kind、自动写回只认 `qa` 块（`guide-derivation` 会被当「无卡」丢弃）；且 act 入口把槽硬编码为习题，而讲解类按已定口径归答疑。`check` 与 `walk` 共用 `thm-…` 地址，落槽只能按 action 判定。
- 契约：无路由 / locale 键 / localStorage / 事件名 / notebook schema 变化；`pdfdesk:act` 形状不变，action 只增 `walk`；去重签名仍 `${book}|${code}|${address}|${JSON(block)}`；arch 零 diff。测试 pin：`act-bridge` 白名单、`chat-action` 写回 pin、`chat-card` 新组、`html-act-kinds` 客户端段、`chat-chapter` 的 `setSlot` 实参、`chat-act-queue` 的队列调用串。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 3 文件；`act-bridge` **23**、`chat-action` **37**、`chat-card` **208**、`html-act-kinds` 32、`chat-pane` 311、`chat-act-queue` 36、`chat-concepts` 38、`chat-chapter` 86、`chat-slots` 35、`client-modules` 9、`events` 21；`arch-snapshot` 零 diff。
- 风险 / 未覆盖：未真机（重建后手点：切槽/自动建会话/隐藏注入/写回/笔记折叠块）；walk 答案**不出**「加载卡片」行（防止把已自动写回的同一 `guide-derivation` 再 append 一次；要这一行需先加 `cardHasBlock`）；模型若返回 `qa` 块也会被写入（提示已要求 `guide-derivation`）；离槽只丢弃未发送的 pending（在途条目由 settle 清）。
- 回退：与 T-27 同 commit（含 `client.js` 重建）。
- **CHANGELOG 草稿**：笔记条目右边的「按例子的证明」现在可以直接点：AI 会挑一个具体小例子把这条定理的证明走一遍，结果自动写回笔记并折叠显示，不打断阅读；旁边「生成习题」不变。

## T-20261213-29 · 笔记块级隐藏/恢复 + 精品骨架 + 习题超链卡 + 题节「看笔记」 + 产物页 stem（Host）

- 用户可感知：笔记页每个块右上角多一枚极短「隐」按钮（已隐藏的块变灰虚线并变成「显」），点了立刻生效、父页整页重读；精品视图跳过被隐藏的块——导读块全隐藏时仍保留骨架行（标题 + 原文摘录 + 锚），只剩被隐藏的答疑/习题时整条不出；笔记里的习题卡带「习题」超链，点一下打开对应习题页并滚到该题；习题页每个题节多一枚「看笔记」，点了切到本章笔记并滚到该地址；从习题页的拆解/检验发起的回合，回答下会出现可点的「加载习题」。
- 入口：`src/host/note-projection.js`（`hiddenLookupOf`/`blockIdOf`/`blockLinkOf`/`linkCardContext`；`CalloutDescriptor` 增 `block`/`hidden`/`link`；`cardCallouts`/`entryCallouts` 读隐藏集与超链）；`src/host/html-render.js`（四个新动作常量 + `BRIDGE_BLOCK_PATTERN`/`BRIDGE_LINK_PATTERN`；桥脚本发 `block`/`link`、点击落在 act 元素内不再发 `open-address`；`noteBlockButton`「隐/显」、`linkCardAttributes`、题节 `NOTE_BUTTON`「看笔记」+ 全页按钮带 `data-pdfdesk-link`；CSS `.pdfdesk-act-block`/`.pdfdesk-hidden`；`pageStem` 选项）；`src/host/stores/notebook.js`（`BLOCK_LINK`、`sanitizeBlockBody` 保留 `exercise.link`、`blockSignature` 计入 `link`）；`src/host/routes/artifacts.js`（`pageStem` + `HTML_RENDERER_VERSION` **8 → 9**，让旧缓存页也长出 `data-pdfdesk-link`）。
- 原因：块级剪枝（T-24）此前只有数据没有渲染出口；习题与笔记之间缺双向入口；聊天「加载习题」需要产生该回合的那条 act 自带产物 stem。
- 契约：`pdfdesk:act` 新增可选 `block`/`link` 与四个动作值；新增页面属性 `data-pdfdesk-block`/`data-pdfdesk-link`、class `pdfdesk-act-block`/`pdfdesk-hidden`；notebook `format:1` 增加可选 `blocks[].link`（无迁移）；渲染 option 新增 `pageStem`。路由/端点/locale/localStorage 零变化（arch 零 diff）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 4 文件；T1/T2 **0/0**；`note-projection` **171**、`note-html` **67**、`note-preview` 39、`html-render` **255**、`artifact-html` 76、`notebook` **175**、`note-cards` 208、`routes-notes` 68、`note-task` 131、`html-act-kinds` 33、`notebook-block-prune` 50；`arch-snapshot` 零 diff；`check-routes` 32/36；全套 **141/141**。
- 风险 / 未覆盖：未真机（新按钮几何按固定宽度推算，需手测一页笔记 + 一页习题）；骨架行仅在「恰好一个 guide-card 块」时带块按钮（多个时宁缺勿错）；`/note-preview` 的实时预览不显示块按钮与超链卡（`toNotebookCards` 不产块 id/link）。
- 回退：与 T-30 同 commit `git revert`（含 `client.js` 重建；无 schema 迁移）。
- **CHANGELOG 草稿**：笔记里可以把某一层内容先「隐藏」起来（精品视图不再显示，全程视图可点「显」恢复），笔记与习题页之间可以互相跳转并定位到对应条目。

## T-20261213-30 · 笔记隐藏/互跳/「加载习题」的客户端链路

- 用户可感知：①笔记页每块的「隐/显」点得动——隐藏后该块从「精品」消失、页面自动重读不刷新；②习题页题节的「看笔记」切到本章笔记的对应该地址（笔记已开就点亮它自己那一栏）；③笔记里带 `link` 的习题卡整张可点，打开本章对应产物页并滚到该题；④从习题页发起的拆解/检验回合，回答下多一行「加载习题」，一键把该习题页挂进本章笔记对应地址（已有同一页时置灰「已加载」；失败只变「重试」+ 记日志，不打断聊天）。
- 入口：`src/client/features/workspace/address-bridge.js`（`BRIDGE_ACT_PANE_ACTIONS`、`block`/`link` 校验、`readActMessage` 对 pane 动作放宽 `text`、`exerciseTabOf`）；`src/client/app/panes/reader.js`（`dispatchPaneAct`：hide/restore → `POST /pdfdesk/notebook` 带 `blockId` → `forgetNoteHtml` + 笔记页 revision 重挂；open-note/open-exercise 按记录选栏 + `requestFrameFocus`；100% 单栏点亮笔记时预热产物列表）；`src/client/features/workspace/split.js`（`isBridgePaneAct` 拦截 + `noteRevision` 进 notebook stage key）；`src/client/features/chat/act-queue.js`（队列条目带 `link`）；`src/client/features/chat/pane.js`（`ChatAnswerExercise` 行，限习题槽且该轮带 `link`；`turnAddresses` 值改 `{address, link}`；link 一路透传）；`src/client/features/chat/card.js`（`exerciseBlockOf`/`notebookHasExerciseLink`/`exerciseCardButton`）。
- 原因：Host 已画出按钮并给 act 加了 `block`/`link`，但客户端白名单只认 chat 动作且要求 `text` 非空，这些按钮会被整条丢弃；`hide/restore` 也没有落点（不进聊天、不写 notebook）；「加载习题」需要一个能从点击活到回答落定的 stem 通道（页层入队发生在聊天挂载之前，事件必丢，所以 link 必须随队列走）。
- 契约：无路由 / locale 键 / localStorage / 事件名 / notebook schema 变化；`pdfdesk:act` 只增两个可选字段；chat 白名单一字未动；arch 零 diff。测试 pin 改：`act-bridge`（键序 +14 条）、`chat-action`（link 透传）、`chat-act-queue`（调用串）、`chat-card`（行挂载距离 + 16 条 + 槽过滤）、`notebook-tab`（「无第二份笔记开关」放宽为「不得有布尔 state，reader.js 恰好一处 useState 且是 notePageRevision」）、`workspace-split`（+13 条接线）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 6 文件；T1/T2 **0/0**；`act-bridge` **37**、`chat-action` **38**、`chat-act-queue` 36、`chat-card` **225**、`chat-pane` 311、`workspace-split` **260**、`panes-render`、`client-modules` 9、`hook-bindings` 33、`events` 21、`note-view`、`notebook-tab` 89、`address-bridge` 49、`html-act-kinds` 33；`arch-snapshot` 零 diff；全套 **141/141**。
- 风险 / 未覆盖：未真机（重挂节奏、显隐、滚动落点）；`open-exercise` 找不到产物页只 warn + 顺手拉一次列表；`add-block` 需要地址已在本章笔记，否则 Host 400 `no-card` → 行显示重试；`walk`（答疑槽）回合即使带 link 也不显示该行（已钉）。
- 回退：与 T-29 同 commit（含 `client.js` 重建）。
- **CHANGELOG 草稿**：从习题页发起的拆解/检验，回答下可以一键把这一套挂到本章笔记对应地址上；笔记与习题页互相点开、互相定位，重复挂会置灰，失败可重试。

## T-20261213-31 · 文案漂移修正：README / features / locale 的右栏与按钮旧口径

- 用户可感知：README、`docs/features.md` 与设置里「疑问注入」的说明不再提已退役的右栏预览／白纸 tab／「跳到会话」旧入口；HTML 产物按钮说明改成现状（习题题节「拆解（同逻辑/按逻辑/自动）」、笔记定理/定义卡「检验理解」、证明无按钮）；番茄钟只写宿主自带预览算阅读。
- 入口：`README.md`（框选就能问 / 白纸入口 / 跳到会话 / 产物按钮 / 番茄钟 / 翻译入口 / 疑问截图 / 设置项，共 8 行）；`docs/features.md`（阅读器行「右侧可开同章预览」→「右栏交给宿主文件预览」）；`src/client/shared/locale.js`（**只改值**：`questionInjectHint` zh/en）。
- 原因：`037064f`(T-26) 只改了 `docs/`；README/features/locale 仍有右栏与「给简单题」旧口径，与 T-13/T-14/T-22/T-23 的现状不符。
- 契约：无路由 / localStorage / 事件名 / schema / locale 键变化（zh/en 仍 1486）；arch 零 diff。
- 验证（仓库根目录，除注明外 exit 0）：`node --check src/client/shared/locale.js`；`arch-snapshot` 零 diff；`env-steps` 37、`settings-request` 6、`chat-question-inject` 47、`html-render` 255；`check-keys` 0；`check-docs README.md docs/features.md` 0。
- 风险 / 未覆盖：未真机；`previewPdf` 的值（「右侧预览」）与 `aboutIntro` 的「白纸在右栏编辑」未改（改名要连带键语义，另议）。
- 回退：单 commit `git revert`（纯文档 + locale 值）。
- **CHANGELOG 草稿**：README 和功能说明里的右栏预览、白纸 tab、「给简单题」等旧说法已按现状更正。

## T-20261213-32 · S4 拆解子题挂载：侧车 + 渲染期注入 + 回合回写重渲

- 用户可感知：习题页点「同逻辑 / 按逻辑 / 自动」拆完之后，**子题直接长在原题下面**——收起时只有一行「拆法：同逻辑 · 3 步」，展开看到 2–4 个编号子题（编号跟着书上的题号体系，如 `3.1.1`），每个子题的证明各自再折一层；同一行右侧三枚按钮就是「重新生成」，点哪个重拆就按哪个模式再来一遍，只重做这一题；打印时全部展开。子题不会写进 Markdown、不改原产物，聊天里的回答照旧。
- 入口：新增 `src/host/artifact-scaffold.js`（`<stem>.scaffold.json` 读取：坏档/异书章/source 不匹配 → 空）；`src/host/routes/artifacts.js`（`POST /pdfdesk/artifact-scaffold`：地址→`headingIndex` 用 addresses sidecar 映射，同题覆盖、他题保留、原子写；`<stem>.html.meta.json` 增 `scaffold:{size,mtimeMs}|null` 并进 `current` 判定；`HTML_RENDERER_VERSION` **9→10**）；`src/host/html-render.js`（`scaffolds` 选项 + 拆解区 token-splice 注入 + `SCAFFOLD_CSS` 仅在有拆解区时发出；固定 bridge 支持 `data-pdfdesk-text` 让无 box 的按钮也能发 act）；`src/host/backup.js`（`.scaffold.json` 进备份白名单）；`src/client/features/chat/card.js`（`scaffoldOf`/`stepsOf`/`artifactScaffoldName`/`artifactScaffoldBody`/`postArtifactScaffold`）；`src/client/features/chat/pane.js`（拆分回合结束在同一处 POST；拆解梯子去掉「标出对应原题第几步」）；`src/client/app/panes/reader.js` + `src/client/features/workspace/split.js`（`artifactRevision` 进 html tab iframe key，写完自动重挂本章习题页）；`src/client/shared/locale.js` 的 `exerciseContract` **值**（围栏增 `scaffold` 键）。
- 原因：子题此前只落在聊天与笔记，不满足「挂载在原习题下」；md 是源、子题是模型后产生的结构，所以用 sidecar 承载、渲染期注入（方案 A）；「重新生成」复用三个 `scaffold-*` 动作值，不新增动作。
- 契约：新增存储面 `.scaffold.json`（format 1，进备份）；**新增 1 个路由 + 1 个端点**（arch `122/2/1486/1486/51/101` → **`123/2/1486/1486/51/102`**，已 `--write`）；`pdfdesk:act` 形状不变，按钮新增可选 `data-pdfdesk-link` / `data-pdfdesk-text`；locale 键零增删（1486/1486）；renderer 9→10 使旧缓存页自动重渲。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 9 文件；T1/T2 **0/0**；`artifact-scaffold` **28**（新）、`html-render` **271**、`artifact-html` **102**、`act-bridge` 37、`note-html` 67、`chat-card` 253、`chat-action` 54、`chat-act-queue` 36、`chat-pane` 311、`notebook-tab` 89、`workspace-chapters` 52；`arch-snapshot --write` → `123/2/1486/1486/51/102`；`check-routes` 32/36；全套 **142/142**；`client.js` 重建 **2,313,533 B**。
- 风险 / 未覆盖：未真机（重启后需手点：拆解 → 收起态一行 → 展开子题 → 重新生成 → 打印）；`.markdown`-only 产物 POST 会 404（客户端只 warn、页面不变，article_pdf 只写 `.md`）；地址 sidecar 被删而 scaffold 还在时，内容照渲但按钮行不出；bridge 多一条 clause（打印页整份 HTML 与改前逐字节相同，桥页 +147 B）；`workspace-chapters` 的 props 窗口断言从 600 放宽到 900（S4 新增两个 prop 及其注释）。
- 回退：单 commit `git revert`（含 `client.js` 重建；sidecar 是惰性数据，回退后残留文件不影响旧代码）。
- **CHANGELOG 草稿**：习题页拆出来的小题目现在会直接挂在原题下面：收起时一行「拆法：…」，展开就是 2–4 个编号子题、每个都有自己的折叠证明；旁边「同逻辑 / 按逻辑 / 自动」可以随时重拆，只重做当前这道题。子题写进随产物同名的旁挂文件，不改你的 Markdown。

## T-20261213-33 · 笔记主线索引全列 + 未生成节占位、骨架改两行

- 用户可感知：笔记页顶部的主线索引现在**把整章每一节都列出来**——还没写笔记的节也在，后面标着「·待写」，点进去落在该节标题上（书的结构一眼看得全）；每个条目第一行是书上陈述的逐字摘录（保留符号与条件），第二行多了一句「白话：…」，是人话版的结论；没有白话的条目就只有一行。
- 入口：`src/host/note-projection.js`（`PLACEHOLDER_MARK=' ·待写'` 只进索引 label 不进标题；`renderSection` 自己判占位、空节只出 `##` 标题且不铺地址锚；`projectNoteDocument` 不再跳过空节；`skeletonLineOf` 先剥「证明：」一类引导词再取首句；新增 `plainLineOf` 取 `guide-card.conclusion` 作第二行（≤120 字，空则不写）；`HARD_BREAK` 用 CommonMark 硬换行保住两行；`## 未归类` 先推再渲）。
- 原因：用户 2026-12-13 拍板「全列，没有生成的节先占位」「骨架两行：逐字陈述 + 一句白话」；旧实现只列有内容的节，整章没写时索引是空的，看不出书的结构。
- 契约：无路由 / 端点 / locale / localStorage / schema 变化；`projectNoteDocument` 返回形状不变；arch 零 diff。测试 pin 改 10 条（空节现在渲染、骨架两行、`**结论**` 不再重复、未归类卡不再挂到最后一节下）。
- 验证（仓库根目录，除注明外 exit 0）：`node --check` 1 文件；T1/T2 0/0；`note-projection` **188**、`note-html` **67**、`note-preview` 39、`routes-notes` 68、`note-absorb` 56、`note-task` 131、`answer-card` 70、`note-view` 93、`notebook-tab` 89；全套 **142/142**。
- 风险 / 未覆盖：索引**二级仍只列有内容的条目**（一章几十条定理全列会淹掉索引）；页码仍是可见文字（hover 页码需要 `tocHtml` 支持 `title`，另片）；骨架第二行靠一个 `\` 硬换行，渲染器改版时要同步删；空节不铺地址级隐形锚，深链接落不到空节里的具体定理。
- 回退：单 commit `git revert`（无 `client.js` 重建、无 schema 迁移）。
- **CHANGELOG 草稿**：笔记页的索引现在把整章每一节都列出来（还没写的标「·待写」，点了照样能跳过去）；每条笔记的第一行是书上原话，第二行补了一句白话解释。

## T-20261213-34 · 答疑契约：单档短答 + 八型骨架 + 页码引用 + 不空转

- 用户可感知：答疑回答从此**只有一种长度**（快答/精读/长文合并），整段 ≤500 字、2–3 段，先给结论；按你问的类型换骨架（问「这步为什么成立」就先把这步在证明里的位置说清再讲理由；问「什么意思」就逐项拆概念；问「怎么想到的」就交代动机与替换掉的自然想法；问「条件能不能去」分两档；问「举个例」就用一个简单初等的对象算一遍；问「我理解对吗」先判对错再说错在哪；问「中间缺了什么」补出缺失的那一步；问「这章讲什么」走叙事式）；书上来的结论会带 `p.37` 这种页码、最多三处，自己推的不引；信息不够时只反问一句、不乱猜；末尾不再挂「要不要展开」这类尾巴；回答也不再是那种「对的地方／不对的地方」的标签腔。
- 入口：`src/client/shared/locale.js` **只改值**——`qaContract`（zh 1415 / en 2905 整段重写，围栏段逐字保留）、`tierSeed.close`（预算 700→500）、`tierSeed.long`（改短答口径，档位名保留）。
- 原因：用户 2026-12-13 拍板「长答意义不大，短答可以一直问」「答疑窗口里要简洁明了、一针见血」，并逐条给了 8 种常见问法的排布；随后又要求「别 AI 腔」——禁标签式对举与每段总结。
- 契约：locale 键零增删（zh/en 仍 1486，键集合相等），占位符 0 处变化；`pdfdesk-card` 围栏形状、address 说明、fields 四句逐字未动；arch 零 diff。
- 验证（仓库根目录，除 exit 0 外）：`node --check` 1 文件；`chat-pane` 311、`chat-card` 253、`chat-guard` 32、`chat-chapter` 86、`article-exercise-default` 57、`client-modules` 9；全套 **142/142**。
- 风险 / 未覆盖：**三档 UI 还在**（`tier.long` / `tierHint.close` 仍写「≤700 字 / 独立短文」，与契约矛盾，需另片改文案或撤档）；章级卡（H 型）只写了「挂在主线索引位置」，地址族与 JSON 形状未定；契约是 prompt，8 型命中率与「不 AI 腔」只能实跑对话检验。
- 回退：单 commit `git revert`（纯 locale 值 + `client.js` 重建）。
- **CHANGELOG 草稿**：答疑回答统一走短答：先给结论、2–3 段讲完，问什么类型就按什么结构答（讲这一步为什么成立、拆概念、交代怎么想到的、分清条件能不能去、举个简单例子、判对错、补缺失的一步、串全章）；书上来的结论带页码、点了能跳到原文；答不了的时候只反问一句，不再硬凑。

## T-20261213-35 · 教疑不再选档位：三档合并后的 UI 收口

- 用户可感知：新建答疑会话的菜单只剩「继续 / 另起」（有导入时多一条），不再出现「快答 / 精读 / 长文」三行；新会话标题也不再带 `·精读` 这类档位词。旧会话照旧：老标题里的档位词仍显示、旧的档位记忆仍能读回。
- 入口：`src/client/shared/session-modes.js`（`SESSION_TIERS` → `Object.freeze([])`；新增 `KNOWN_TIERS` 专供旧数据解码，`TIER_TITLE` 保留）；`src/client/features/sessions/dialogs.js`（删档位行与分隔、菜单高度算式同步）；`state.js` / `record.js`（读回校验改用 `KNOWN_TIERS`）；`locale.js` 只改 `tierHint.close` / `tierHint.long` 的值。
- 原因：用户 2026-12-13 拍板「三档合并为一档」，契约已改但 UI 仍在让人选档，且悬停写着「≤700 字 / 独立短文」与短答口径矛盾。
- 契约：locale 键零增删（1486/1486）；`pdfdesk:tier:` 存储键与旧值仍可读；arch 零 diff。
- 验证（exit 0）：`node --check` 5 文件；T1/T2 0/0；`chat-slots` 36、`chat-chapter` 86、`chat-pane` 311、`session-record` 50、`session-modes` 10、`chapter-prefix` 60、全套 142/142。
- 风险 / 未覆盖：`sessionSwitchTier` / `tierHint.*` 已成死文案（按「不删键」保留）；真机未手测。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：答疑不再分「快答 / 精读 / 长文」——新建会话直接开始问，回答统一走短答口径；旧会话仍按它原来的档位显示。

## T-20261213-36 · 「加载卡片」幂等：同一块不再写第二遍

- 用户可感知：同一条答疑/证明已经写回笔记后，再点「加载卡片」不会再在同一个地址下多出一份重复内容，按钮直接显示「已加载」。
- 入口：`src/host/stores/notebook.js`（新增导出 `cardHasBlock`，复用既有 `blockSignature`）；`src/host/routes/notes.js`（`add-block` 逐块判重：全命中返回 `{ ok, notebook, duplicate: true }` 且不写盘，部分命中照写并带 `duplicate`）；`src/client/features/chat/card.js`（`notebookHasBlock` + `answerCardState` 复用 `loaded` 态）；`chat/pane.js` 一行传 `notebook`。
- 原因：`walk` 回合会自动写回 `guide-derivation`，随后「加载卡片」又 POST 同一块，`addBlock` 不去重 → 同一地址出现两份相同内容。
- 契约：`add-block` 成功响应只新增可选 `duplicate`；其它动作/错误码/schema 不变；无新路由/键。
- 验证（exit 0）：`notebook` 181、`routes-notes` 73、`chat-card` 261、`answer-card` 70、`stores` 127、全套 142/142。
- 风险 / 未覆盖：客户端不读响应的 `duplicate`（靠本地态 + Host 兜底）；多块请求逐块过滤；**另发现 `note-cards.readBlock` 会丢 `link`/`title`**，「加载习题」落盘块可能缺超链，已列进待做。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：已经收进笔记的卡片再点一次「加载卡片」不会重复添加，按钮会直接显示「已加载」。

## T-20261213-37 · 题干框支持难度星标

- 用户可感知：习题题干里最前面写的 `★☆☆` / `★★☆` / `★★★` 会从正文里移走、显示在题干框标签行右端（悬停提示「难度：易/中/难」），正文不再重复一遍星号。
- 入口：`src/host/html-render.js`（`BOX_STARS` + `boxStarsCoreRule` 把星标搬到 `token.meta.stars` 并从行内 children 删掉；`boxStarsBadge` 出徽标；`STARS_CSS` 按需装载）。
- 原因：用户 2026-12-13 要求「只要题干 + 难度星标」，而 `::: stmt` 的标签行原先装不下星标。
- 契约：只对 `::: stmt` 生效；判据窄（框体首块必须是普通段落、星标串后必须空白/行尾）；星标不影响地址/按钮/TOC；无星标时输出逐字节不变（7 个样例 sha256 相同）。
- 验证（exit 0）：`html-render` 286、`artifact-html` 102、`note-html` 67、`act-bridge` 37、全套 142/142。
- 风险 / 未覆盖：未做像素目视（徽标位置靠 flex + `margin-left:auto` 推算）；以 `###` / 列表开头的框不识别星标（设计选择）。
- 回退：单 commit `git revert`（无 schema/路由变化；`client.js` 不涉）。
- **CHANGELOG 草稿**：习题的题干现在可以标难度——开头写几颗星（一颗易、两颗中、三颗难），页面会把它们显示在题干框右上角，正文里不再重复。

## T-20261213-38 · 契约：习题证明写流畅全文、笔记不再产原文证明

- 用户可感知：新生成的习题解答**不再有「第一步：」「第二步：」**，证明是自然段推进的完整推理、段间留白；题干最前面带难度星标，题干依赖前文时才有「对照 定理 X · p.N」；新生成的笔记不再出现原文证明块，只剩「按例子的证明」。
- 入口：`src/client/shared/locale.js` **只改值**——`exerciseContract`（zh 1416 / en 2906：完整解答、难度星标、条件性对照行、流畅证明、分段、拆解句去掉「对应原题第几步」）、`guideContract`（zh 1420 / en 2910：跟随块去掉证明、`[!证明]` → `[!推导]`、陈述直接抄原文）。
- 原因：用户 2026-12-13「习题的证明不要第一步第二步，直接写流畅的完整证明」「笔记里不给证明，只给按例子的证明」「定理直接给原文」。
- 契约：locale 键零增删（1486/1486）、占位符不变；arch 零 diff。
- 验证（exit 0）：`article-exercise-default` 57、`chat-pane` 311、`chat-guard` 32、`chat-card` 261、全套 142/142。
- 风险 / 未覆盖：契约是 prompt，是否稳定遵守要真模型跑；`[!证明]` 渲染仍支持（老笔记照常显示）。
- 回退：单 commit `git revert`（纯 locale 值 + `client.js` 重建）。
- **CHANGELOG 草稿**：习题解答的证明改成连贯的完整写法（不再拆成「第一步、第二步」），题干可标难度；笔记只保留「按例子的证明」，原文证明留给点一下跳回书上。

## T-20261213-39 · 笔记投影：骨架单行给原文、删掉原文证明、块内分段

- 用户可感知：笔记条目第一行就是**书上原话**（英文书改显示中文结论，因为点一下就能跳回原文），不再有「白话：」第二行；页面上再也看不到原文证明与「步骤 N」，只剩读者自己写的卡和「按例子的证明」；条目内字段之间、卡之间有了空行。
- 入口：`src/host/note-projection.js`（`looksEnglish` + `conclusionRowOf`；`entryCallouts` 单行骨架；`renderProofCards` 只渲染挂在 `proof-*` 上的卡；`buildNodes` 只在该地址有卡时才产出证明节点；`NO_ANCHOR_FAMILIES`/`NO_CARD_FAMILIES` 摘掉 step/proof 的锚与 step 卡；`PARAGRAPH_BREAK` 做块内分段）。
- 原因：用户 2026-12-13 三条——定理给原文、笔记不给证明、做好分段。
- 契约：`projectNoteDocument` 返回形状不变；无路由/locale/schema 变化；arch 零 diff。测试 pin 改 10 余条（step 卡不再渲染、`白话：` 不再出现、中文书不打印 conclusion 等）。
- 验证（exit 0）：`note-projection` 197、`note-html` 67、`note-preview` 39、`note-view` 93、`note-task` 131、全套 142/142。
- 风险 / 未覆盖：挂在同一 proof 地址的多张卡会各自成一个 callout（未合并成薄块，为保住每块的隐藏按钮）；英文判据是简单口径（公式开头的英文陈述不替换）；`note-task` 提示词仍允许写 `step-*` 卡（现在不会显示），已列待做。
- 回退：单 commit `git revert`（无 `client.js`、无 schema）。
- **CHANGELOG 草稿**：笔记里每条先给书上原话（英文书显示中文释义），原文证明不再占版面；需要证明时看「按例子的证明」，或点一下跳回书上的那一页。

## T-20261213-40 · 版式定稿：15px / 720px + 卡片降噪

- 用户可感知：笔记与习题的正文从 16px 收到 **15px**、阅读列从 760px 收到 **720px**；卡片不再是一叠同色块——边框变成很淡的虚线、卡体不再铺底色，只有标题行有淡底与左侧 3px 色条，类型靠色条粗细与字重分三级（骨架 650/3px、推导 600/2px、答疑习题 550/1px 虚线）；组间 28px、卡间 14px、卡内 8px；打印时虚线转实线。
- 入口：`src/host/html-render.js` 的文档 CSS 三块（screen `3007`–`3258`、print `3274`–`3281`、深色 `3340`–`3396`）。
- 原因：用户 2026-12-13 选「15 / 720」，并说「卡片堆砌、可读性不如预期」，四条主因（框太多 / 颜色太近 / 间距太小 / 权重一样）全中；方向定为「框保留、压噪」（B）。
- 契约：只改 CSS；无 locale/路由/数据变化；`<article>` 字节金标未动（样式在 `<style>`），改了 3 条 CSS 断言到新值。
- 验证（exit 0）：`html-render` 286、`artifact-html` 102、`note-html` 67、`artifact-scaffold` 28、`theme-scope` 10、静态 CSS 自检 14 项、全套 142/142。
- 风险 / 未覆盖：**未做像素目视**（本机无头 Edge 起不来，CDP 端口与 `--screenshot` 都被沙箱挡）；`color-mix(currentColor …)` 在旧引擎会退化（3px 色条仍在）；深色/打印/窄屏只做了规则级验证。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：笔记与习题的版式做了一轮降噪：字号略小、行宽更紧，卡片之间的层级用更淡的虚线框和一条色条表达，读起来不再像一叠同色方块。

## T-20261213-41 · 疑问框不再画到译文页

- 用户可感知：双语对照时，左栏原 PDF 上画的疑问框不会再出现在右栏「译文」页上；单独打开译文也不会带上原文的疑问框。
- 入口：`src/client/features/reader/reader.js`（`chapterDocument` 从 `reader.name === ''` 改成 `reader.name === '' && reader.variant !== 'translated'`，与 `panel.js` 已有的 `sourceDoc` 同一判据）；`test/question-document-scope.test.mjs` 新增一条断言。
- 原因：疑问框是**章节级**标记（按原书页码记），译文页是与原页一一对应的另一份文档；原来的判据只看 `name`，译文变体的 `name` 也是空串，于是把原文的框画了上去。
- 契约：无路由/locale/存储变化；疑问的加载/创建/撤销守卫随同一个布尔一起收紧（译文页不再能画疑问框）。
- 验证（exit 0）：`question-document-scope` 12、全套 142/142、T1/T2 0/0。
- 风险 / 未覆盖：未真机复看双语页；若将来要支持「在译文页上单独画框」，需要给疑问加 variant 维度（本次不做）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：双语对照时，原文上画的疑问框不会再跑到译文页上；译文页只显示译文本身。

## T-20261213-42 · 译文排版：行距有下限、标题分三级

- 用户可感知：双语对照的译文页不再挤成一坨——正文行距从「塞进格子里」变成至少 1.32 倍字号（压到极限也保 1.18），标题**加粗并按级别放大**（一级 1.24×、二级 1.16×、三级 1.08×，且不会小于它自己的打印字号），标题与后文之间留 3pt 呼吸；页数仍然严格一一对应。
- 入口：`tools/md2overlay_typst.py`（新常量 `LEADING_RATIO_FLOOR/HARD`、`HEADING_SCALE`、`HEADING_LEADING_RATIO`；`heading_of` / `numbered_level` / `running_head` 三级判定；`paragraph_call` / `heading_content`；拟合顺序改成**先保行距、再缩字号、最后才压行距**）；`tools/overlay_layout.py`（`leading_of(..., floor_ratio)` 可选参数、`plan_adjustments` 支持每块自带 `floor`/`sizeRef`；无新字段时与旧公式逐位一致）。
- 原因：用户 2026-12-13「译文的字太密了，需要调整（但仍然保持页数一致按页翻译），要凸显标题之类结构的特殊性」。
- 契约：没有改 `translate-job.js` 的调用签名、没改 sidecar、没改 `src/**`；LaTeX 引擎（`md2overlay.py`）默认值不变。
- 验证：Typst 0.15.1 实跑 13 组页面（5 个合成 fixture + 8 个真实缓存页）**改前/改后都是 1 页对 1 页**，overflow 全 0，行距比下限从 1.06–1.25 提到 1.18–1.33，标题加粗并按级放大（例：Serre c02 p14 的 b-0014-02 12.4pt → 加粗 16.18pt leading）；`node test/md2tex-workdir.test.mjs` 6/6。
- 风险 / 未覆盖：阅读器 DOM 覆盖模式（`md-overlay-text-block`）按 `fontPt` 跟字号但**不加粗**，只有 PDF 本体是加粗的；「打印字号与正文相同且无编号」的标题（如 `Proposition 8`）仍当正文，为避免误判页眉；LaTeX 端未实跑（环境只装 Typst）；fixture 在 `math-desk/.dsh-scratch/tr-layout/`（不入仓）。
- 回退：单 commit `git revert`（纯 `tools/` Python，无 `client.js`）。
- **CHANGELOG 草稿**：双语对照的译文页排版松了一档：行距不再被压到贴着字，标题会加粗并按章节层级放大，读起来能一眼看出结构；页数仍与原文一一对应。

## T-20261213-43 · 疑问框右键「加入聊天」：输入框附件气泡

- 用户可感知：在 PDF 上右键一个疑问框，出现两项「加入聊天 / 删除」；点「加入聊天」后输入框上方多一枚可删除的小气泡「疑问 3」，**输入框正文一个字都不变**；发送后气泡清空，我的消息上方出现一条可展开的「引用：疑问 3」，点地址能跳回那一页。画框**不再自动往草稿里塞话**。
- 入口：`src/client/features/questions/questions.js`（右键菜单两项，复用 `FallbackMenu`；`label: format('questionAddToChat')`）、`questions/inject.js`（`addQuestionToChat` 组 `{kind,id,label,payload,preview}`）、新增 `chat/attachment-model.js`（形状/去重/`promptWithAttachments`/`stripAttachmentContext`/`parseAttachmentContext`）、新增 `chat/attachments.js`（`ComposerAttachments` 一行气泡 + `‹ ›` + 点开只读详情；`MessageAttachmentQuote` 引用行）、`chat/draft-store.js`（气泡跟草稿同存 `<slot>.attachments`）、`chat/pane.js`（读/发/引用行/打开地址）、`reader/side.js` + `reader/reader.js`（删自动注入、接 `onAsk`）。
- 原因：用户 2026-12-13「疑问框右键出菜单：填入聊天框 / 删除」，随后定「**本质是发地址**」——气泡只带 `page + address`，内容让模型自己取；再定「具体内容藏起来，只露气泡」。
- 契约：locale **+2 键**（`questionAddToChat`、`noteErrorInterrupted`，zh/en 各 1488，已 `--write`）；无新路由/端点/存储；`pdfdesk:question-inject` 事件沿用，新增 `mode:'attachment'` 分支；`clientEndpoints` 不变。
- 验证（exit 0）：`node --check` 9 文件；T1/T2 0/0；`attachments` **42**（新）、`chat-question-inject` 47、`chat-pane` 311、`chat-draft` 36、`client-modules` 9、全套 **144/144**；`client.js` 重建 2,293.5 KB。
- 风险 / 未覆盖：只有气泡、没有文字时发不出去（沿用 `sendDraft` 的 `text === ''` 早退）；引用行跳转只覆盖 question，`quote` / `artifact` 的打开分支未做；`inject.js` 的旧 `injectQuestionLine` 已无调用但测试还 pin 着（待清）；未真机。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：疑问框右键可以直接「加入聊天」——输入框上方会出现一枚小气泡，具体页码与地址藏在里面，你打自己的字就行；发出去后消息上方有一条可展开的引用，点一下能跳回那一页。画框不再自动往输入框塞东西。

## T-20261213-44 · 答疑契约第二轮：反「过度扩展」

- 用户可感知：答疑回答不再顺手把相邻结论、整章工具一起讲；结论必须落到具体式子/某一步/某个条件，不许停在「本质上是…」；整段仍 ≤500 字、≤3 段。
- 入口：`src/client/shared/locale.js` **只改值**——`qaContract` zh（1415）/ en（2905）：撤掉上一版的「三句话硬框」，改为「按问题自适应 + 硬上限 500 字/3 段」；新增「最要防过度扩展」三条硬规则；八型各压一句并补「过扩：…」；正反例换成「过度扩展 vs 只讲这一点」；围栏段逐字未动。正文 799 字（zh）。
- 原因：实测最近 20 条答疑**字数中位 716、18/20 超 500 字、13/20 超 3 段**，而模板腔≈0、70% 首句是结论——**契约的「短」没有约束力，真问题是过度扩展**（用户原话：「没答到痛处」「太泛」「过度扩展了很多东西」）。
- 契约：locale 键零增删（1486/1486 时改的，后由 T-43 加到 1488）；围栏形状/address/fields 逐字不变；arch 零 diff。
- 验证（exit 0）：`chat-card` 261、`chat-pane` 311、`chat-guard` 32、`client-modules` 9、全套 144/144。
- 风险 / 未覆盖：契约是 prompt，能否压住 716 字的老习惯只能实跑验证；最可能的失败是模型把「过扩：…」当装饰。
- 回退：单 commit `git revert`（纯 locale 值 + `client.js` 重建）。
- **CHANGELOG 草稿**：答疑回答更克制了：只讲你问的那一点，结论落到具体式子或某一步，不再顺手把整章的工具都摆一遍。

## T-20261213-45 · 已生成的笔记不再被报「任务已过期」

- 用户可感知：笔记生成完、关掉标签页再回来，**看到的是「已生成」的结果**（用时/卡片数/使用总结），不再弹「这个任务不存在或已过期」并逼你重跑；只有真的中断（内存与磁盘都没有记录）才提示「生成已中断，需要重跑」。
- 入口：`src/host/routes/notes.js:355-366`（GET 内存未命中时 `readNoteLog` 合成终态 200）、`src/host/note-task.js:1934-1993`（`TERMINAL_NOTE_STATES` + `noteTaskFromLog`）、`notes/task.js:56`（`unknown-task` → `noteErrorInterrupted`）、`notes/view.js`（404 记 interrupted、保留记录、saved 模式显示中断行；done 视图卡片数用日志补）。
- 原因：任务表纯内存 + 30 分钟 TTL，而客户端每次挂载拿旧 taskId 重拉、404 被当失败；磁盘上 `note-tasks/<id>.json` 其实有终态。
- 契约：无新路由/端点；`locale` +1 键（`noteErrorInterrupted`，已 `--write`）；合成 task 不含 `cards`/`progress`/`summary`（按需另读 `log=1`）。
- 验证（exit 0）：`note-task` **143**、`routes-notes` 73、`note-live-tab` **124**、`note-view` 93、`note-task-client` **177**；真机只读 probe 用 11 个真实日志逐个 GET → **11/11 200**；全套 144/144。
- 风险 / 未覆盖：恢复的 done 页没有 preview 卡片（卡片数在 `log=1` 后一拍出现）；store 里保留死 taskId 会多一次 404 GET；`absorb` 的 `cancelled` 仍按 running 轮询（既有边角）。
- 回退：单 commit `git revert`（Host 改动重启生效；无 schema 迁移）。
- **CHANGELOG 草稿**：笔记生成完再关页回来，看到的还是「已生成」，不会再说任务过期让你重跑；真断了才会提示重跑。

## T-20261213-46 · 笔记里的裸 `**` 与空「例子」卡

- 用户可感知：笔记正文不再出现字面的 `**`；英文书里以 `.` 开头的条目不再只剩一个句点，`Example` 这类卡会显示「这条在说什么」（中文结论），而不是只有标题。
- 入口：`src/host/chapter-source.js`（`PARSER_VERSION` 2→3；新增 `stripLabelTail`，`matchLabel` 两条 body 出口都清洗）、`src/host/note-projection.js`（`LEADING_EMPHASIS`/`LEADING_PUNCTUATION`/`firstSentenceOf`；`looksEnglish` 先剥行首标点；`pushGuideRows` 增 `printConclusion`，`entryCallouts` 在结论没当行时补印）。
- 原因：解析层只剥了开头的 `**`、闭合的留在 statement；`looksEnglish` 要求首字符是字母，`. ** When…` 被判非英文 → 丢弃中文结论；只剩 `.` 时首句截断取到空串。
- 契约：`PARSER_VERSION` 3（旧 source 下次取用时重解析）；无路由/locale/schema 变化；arch 零 diff。
- 验证（exit 0）：`chapter-source` **127**、`note-projection` **203**、`note-html` 67、`note-preview` 39；真实数据复跑 c07：裸星 8→**0**，`[!例子] Example · 第 2 页` 正文变成中文结论，`Theorem 13` 不再是 `.`；全套 144/144。
- 风险 / 未覆盖：中文 statement 的 guide-card 现在会多一段 `**结论**`；以 `.`/`,` 开头的正文会被当标签残留剥掉（低风险）；未真机。
- 回退：单 commit `git revert`（`PARSER_VERSION` 回 2 后旧 source 继续复用）。
- **CHANGELOG 草稿**：笔记里的星号乱码没了；英文书的例子条目会显示一句中文结论，不再只剩标题或一个句点。

## T-20261213-47 · 白纸真无限画布 + 居中视图

- 用户可感知：画到原来「8 张 A4 之外」的地方，笔迹、文字、形状、贴图、橡皮都**当场可见**；缩放后仍对齐；新增「居中」按钮（不动缩放，只把内容移回视口中央）；拖到上限会停住，不会漂进纯虚空；指针在窗口外松开后不会「手一动画布就动」。
- 入口：`src/client/features/blanks/blanks.js`（`BLANK_WORLD` 拆成 `BLANK_BASE` + `BLANK_PAN_LIMIT=40` + `blankWindow(view,size)`；世界层 `inset:0`、宽高与 `viewBox` 每帧由 `view` 反推；`centerOnContent()`；`panBounds`/`clampView`；`beginPan` 记 pointerId、`endPan` release + `lostpointercapture` 兜底）。
- 原因：渲染写死 17×17 格、`viewBox` 就是它，根视口裁剪；数据侧其实到 ±1000 格。所谓「工具条失效」是产物落在裁剪区外，按钮其实响应了。
- 契约：笔迹坐标/schema/`pointOf`/存储/导出全未动；无 locale 键（复用 `canvasCenterHint`）；arch 零 diff。
- 验证（exit 0）：`blanks-window` **13**（新）、`client-modules` 9、`blank-export` 16、`blank-modal-fit` 7、`blank-sheet-file` 37、`workspace-split` 274；全套 144/144。
- 风险 / 未覆盖：**未像素验证**；旧 `view` 在挂载时被 clamp（不立即回写）；上限跟随内容，内容在远处时回不到原点（居中按钮仍在）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：白纸现在是真的无限画布——画多远都看得见，缩放仍对齐；多了一个「居中」按钮，平移拖到头会停住，不会再漂进空白。

## T-20261213-48 · 分栏里不再「找不到阅读页」

- 用户可感知：分栏中打开产物时，另一栏会自动亮起本章的阅读页；关掉某栏最后一个标签页时，不会留下一片空白，而是回到阅读页。
- 入口：`src/client/features/workspace/layout.js`（新增纯函数 `readerBesideActions` / `emptyPaneActions`）、`artifacts/panel.js`（PDF 与 HTML 两个分支在 `documentOpenActions` 前派发；关产物后补空栏）、`workspace/split.js`（`close` / `openNotebook` / `startChat` / `openBilingualInPane` / `openAddress` 等动作后保证焦点栏不空）。
- 原因：打开产物只点亮自己那栏，从不点亮另一栏的 reader tab；空栏也没有回落规则（单栏有 `showableIndex` 兜底，分栏没有）。
- 契约：只加动作序列，不动 reducer / locale / 路由 / 状态；单栏动作序列与旧版逐条一致；arch 零 diff。
- 验证（exit 0）：`workspace-split` **274**（+14）、`workspace-chapters` 52、`html-tab` 59、`client-modules` 9、`hook-bindings` 33；全套 144/144。
- 风险 / 未覆盖：焦点在左时产物仍落左栏（既有规则）；关掉某栏最后一个 reader tab 会被立刻补回（等于关不掉）；从 `app/**` 的其它入口清空栏位仍可能短暂留空。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：分栏里打开笔记或习题时，另一栏会自动回到阅读页；关掉最后一个标签也不会留下一片空白。

## T-20261213-49 · HTML 版式第二轮：公式 1em、标题阶梯、卡片去框、索引折叠

- 用户可感知：行内公式与正文同号（不再大一圈）、独立公式上下不再多一截空白；标题层级拉开（h2 22.5px/650、h3 18px/600、h4 15.75px/600，上间距大于下间距）；卡片去掉整圈虚线，只留标题行左侧 3px 色条与极浅底，靠间距分卡；**笔记页顶部主线索引默认折叠**，点一下才展开；打印仍带 1px 边框。
- 入口：`src/host/html-render.js`（新增 `KATEX_OVERRIDE_CSS` 并**追加在 KaTeX 表末尾**——vendor 的 `.katex{1.21em}` 排在 `DOCUMENT_CSS` 之后且同特异性，所以原来那条 `1.06em` 是**死规则**，这才是「公式大小」没生效的真因；标题阶梯；三类卡片 `border:0/radius:0/透明底`；`tocOpen` 默认 false）、`src/host/routes/notes.js`（两个入口显式 `tocOpen:false`）。
- 原因：用户 2026-12-13「公式大小与行距、卡片的框与底色、标题层级」三项最刺眼；公式要 1em；索引太占地方要折叠。
- 契约：无路由/locale/存储变化；`tocOpen` 是渲染选项（additive）；`HTML_RENDERER_VERSION` 仍 10（旧习题页需重排才换新样式）。
- 验证（exit 0）：`html-render` **290**、`note-html` 67、`artifact-html` 102、`artifact-scaffold` 28、`theme-scope` 10；探针确认覆盖规则在 vendor 之后；全套 144/144。
- 风险 / 未覆盖：**未像素验证**；`\frac` 这类行内公式仍会撑高行盒（只是从 1.21em 降到 1.00em）；习题页目录本来就是折叠的（`buildToc` 无 `open`），「习题页保持展开」按字面未实现；h2 22.5px 高于设计系统 18–20px 档（因正文已是 15px）。
- 回退：单 commit `git revert`（无 `client.js`）。
- **CHANGELOG 草稿**：笔记与习题的公式改成跟正文一样大，独立公式上下不再多一截空白；标题层级拉开、上面留白更多；卡片去掉整圈虚线，只留标题行一条色条；笔记页顶部索引默认收起，点一下展开。

## T-20261213-50 · 产物加入聊天（输入框右键 → 气泡）+ 原生右键保留

- 用户可感知：输入框**空着**时右键，出现「加入聊天 ▸ 本章产物」；选一份就多一枚「产物：<名>」气泡，正文一个字不动；发送后气泡清空，消息上方一条可展开的「产物：<名>」，点它打开该产物。**框里有字/有选区/Shift+右键时仍走系统原生菜单**（复制、粘贴、全选都在）。
- 入口：`chat/attachment-model.js`（`attachmentQuoteRow`）、`chat/attachments.js`（引用行走模型）、`chat/pane.js`（`composerContextMenu` 策略函数、`chatArtifactRows`、`artifactProductOf`、`openAttachment` 的 artifact 分支、`addArtifact`）。
- 原因：用户要「整个产物加入聊天」，且明确要保留 DSH 原生右键复制。
- 契约：附件形状 `{kind:'artifact', id:'artifact:<stem>', label, payload:{stem}}`；只序列化 kind/id/label/payload；无新 locale 键（复用 `questionAddToChat` / `artifactsEmpty`）。
- 验证（exit 0）：`attachments` **60**、`chat-pane` **334**、`chat-draft` 36、`client-modules` 9。
- 风险 / 未覆盖：空框右键不再弹原生「粘贴」（Ctrl+V 仍在，Shift+右键是逃生口）；未真机。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：在聊天输入框上右键可以把本章的产物挂进对话，输入框里只多一枚小气泡；右键复制/粘贴照旧。

## T-20261213-51 · HTML 页记忆阅读位置

- 用户可感知：笔记或习题页滚到中间，切走再回来**停在原处**；全程/精品各记各的位置；点卡片跳转仍优先于位置记忆。
- 入口：`workspace/address-bridge.js`（`pdfdesk:scroll` / `pdfdesk:restore-scroll` 两条 additive 消息 + 模块级 Map）、`split.js`（html iframe 的 key 与恢复时序）、`notes/view.js`（笔记 tab）、`html-render.js`（页面侧上报/恢复）、`routes/artifacts.js`（`HTML_RENDERER_VERSION` **10→11**）。
- 原因：滚动只活在沙箱 iframe 里，父层读不到也写不了，切 tab 重建即回顶。
- 契约：无新存储键/locale；桥消息 additive；旧 `.html` 首开重渲。
- 验证（exit 0）：`address-bridge` **72**、`html-render` **302**、`workspace-split` **281**、`artifact-html` 102、`html-tab` 59。
- 风险 / 未覆盖：未真机；笔记实时预览与正式页共用一个 key。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：笔记和习题页会记住你读到哪，切走再回来不用重新找。

## T-20261213-52 · 阅读器三处收口：翻译模式记忆 / 框选门控 / 提示 × 可点

- 用户可感知：重新打开后回到上次用的翻译视图（框选/覆盖）；没打开框选翻译时，竖排那个按钮**灰着**，不会自己把视图打开；顶栏提示条的 × **点得到**（提示改为行内一行，不再只在悬停时出现）。
- 入口：`shared/storage-keys.js`（新键 `pdfdesk:translate-mode` + 白名单读写）、`reader/reader.js`（模式写点/恢复、mask 按钮门控、`data-pinned`）、`reader/side.js`（右栏同键）、`app/theme.js`（`[data-pinned]` 行内行）。
- 原因：模式只在组件 state；按钮 disabled 只看「有译文」，点它会 `toggleOverlay()` 自己开门；提示是零高浮层 + `pointer-events:none`，× 物理不可达。
- 契约：`localStorage` **+1 键**（51→52，已 `--write`）；无新 locale 键（tooltip 用既有键拼）。
- 验证（exit 0）：`reader-polish` **46**（新）、`theme-scope` 17、`reader-presence` 17、`client-modules` 9、`hook-bindings` 33。
- 风险 / 未覆盖：tooltip 不是原句（缺键）；恢复只在每次挂载的首个文档；未真机。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：翻译视图会记住上次用的是框选还是覆盖；框选工具只在框选视图打开时可用；顶栏提示的关闭按钮现在点得到。

## T-20261213-53 · 「使用总结」不再永远为空

- 用户可感知：笔记生成完后「使用总结」要么有一段话，要么明确写「生成失败（原因）」并给重试，不再一律显示「本次没有总结」。
- 入口：`src/host/note-task.js`（followup 后先等本回合 `turn/start` 再 `whenIdle`；`summary-timeout` / `summary-failed` / `summary-empty` 三态；`dispose` 不早于回合结束）、`notes/panel.js` + `notes/view.js`（读 `summaryError` 显示失败与重试）。
- 原因：`followup()` 后立刻 `whenIdle()` 抢跑，回合没起来就读空日志判成「模型没输出」，随即 dispose 把回合掐掉（真实日志 mtime 只比结束晚 81ms）。
- 契约：日志格式/schema 不变；未新增 locale 键（复用 `noteFailed`）。
- 验证（exit 0）：`note-task` **148**、`note-live-tab` 125、`note-task-client` **183**、`note-view` 93。
- 风险 / 未覆盖：重试会重跑整次生成（没有 summary-only 路由）；20s 预算未变；未真机。
- 回退：单 commit `git revert`（Host 重启生效）。
- **CHANGELOG 草稿**：笔记生成完的「使用总结」不再总是空的；生成失败会直接说失败并给重试。

## T-20261213-54 · 白纸手感：惯性 / 连续缩放 / 落笔跟手

- 用户可感知：快速甩一下画布会继续滑一段并减速停（撞到边界即停）；`Ctrl+滚轮` 变成连续缩放、指针下的内容不漂；落笔跟手、抬笔不跳；橡皮一划只产生一步撤销。
- 入口：`blanks/blanks.js`（7 个纯函数 + ref；`beginPan/movePan/endPan` 记速起滑；`wheel` 连续缩放；`flushInk/queueInk` 合帧 + `getCoalescedEvents` + `smoothLive` 分段平滑）。
- 原因：平移无惯性、缩放固定 1.12/档、每样本一次 setState、平滑只在抬手。
- 契约：`view` 仍是唯一位置真相；无新存储/locale。
- 验证（exit 0）：`blanks-feel` **51**（新）、`blanks-window` 13、`blank-export` 16、`client-modules` 9。
- 风险 / 未覆盖：未像素验证（参数是经验值）；斜甩单轴撞界整体停；非 Ctrl 滚轮仍无平滑；Ctrl+滚轮缓动中拖动会抢 `view`。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：白纸的平移有了惯性、缩放变连续、落笔更跟手；橡皮一划只算一步撤销。

## T-20261213-55 · 白纸橡皮按下不再消失 + 笔宽/橡皮尺寸记忆

- 用户可感知：白纸里按住橡皮，光标不再变成抓手/消失；笔的粗细与橡皮大小**重开、切栏、重启后还在**（两栏共用一份）。
- 入口：`app/theme.js`（`:active` 加 `[data-tool=""]` 门控、笔/橡皮补 `:active` 变体、删死选择器）、`shared/storage-keys.js`（新键 `pdfdesk:ink-style`）、新 `settings/ink-style.js`（`useInkStyle`）、`reader/reader.js` + `reader/side.js`（改由 hook 派生）。
- 原因：抓手按下态与橡皮光标同节点同特异性、只靠源码顺序；笔宽/橡皮尺寸只在组件 state。
- 契约：`localStorage` **+1 键**（52→53，已 `--write`）；clamp 笔 1–10 / 橡皮 8–40；坏 JSON 回落默认。
- 验证（exit 0）：`ink-style` **39**（新）、`theme-scope` 17、`client-modules` 9、`reader-presence` 17。
- 风险 / 未覆盖：右栏仍无橡皮尺寸控件（`eraseSize` 已存好）；白纸仍用自己的笔宽；未真机。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：白纸里按住橡皮不再看不见光标；笔的粗细和橡皮大小会记住，重开还在。

## T-20261213-56 · 聊天里加粗的公式能渲染了

- 用户可感知：`**特征公式 $\mathrm{Ind}_H^G W$**` 这种「加粗里带公式」不再把 `$…$` 原样吐出来，`**`code`**` 也正常。
- 入口：`chat/message.js`（`chatInlineNodes` 加 `depth`，strong/em 递归分词；`CHAT_INLINE_MAX_DEPTH = 3` 防环）。
- 原因：`chatInlineParts` 把 `**…**` 当不透明 token，strong/em 直接输出原文，里面的 `$…$` 到不了 KaTeX。实测会话里 `**…$…$…**` 有 232 处。
- 契约：只新增一个导出（供测试）；无 locale/存储变化。
- 验证（exit 0）：`chat-message` **75**、`chat-pane` 334、`client-modules` 9。
- 风险 / 未覆盖：`**snake_case_name**` 会按现有下划线规则渲染成斜体（加粗外本来就这样）；未真机。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：聊天里加粗的句子中夹着的公式现在能正常显示了。

## T-20261213-57 · 笔记/复习按钮改圆形矢量图标

- 用户可感知：笔记卡片右上角、笔记工具栏、复习卡的动作按钮从文字按钮变成**圆形矢量图标**（30px、常驻极淡底、hover 加深、悬停有说明）；习题页的「同逻辑/按逻辑/自动」仍是文字。
- 入口：`html-render.js`（图标表 `ACT_ICON_PATHS` + `.pdfdesk-act` 圆形 CSS + 让位宽度）、`notes/panel.js`（`NoteIconButton` + 工具栏三枚）、`notes/review.js`（复习四枚一排）。
- 原因：用户从五套样张里选了「B 淡底圆 + 30px + 复习卡一排四枚」。
- 契约：动作语义、`data-pdfdesk-*` 属性、locale 文案全部不变；无新键。
- 验证（exit 0）：`html-render` **302**、`note-html` 67、`note-view` **96**、`notes-review` **75**、`note-live-tab` 125、`theme-scope` 17。
- 风险 / 未覆盖：未像素验证（二级卡按钮圆心与标题行有约 13px 落差）；客户端 12% hover 用组件内展示态而非 CSS 规则；习题三枚模式按钮也吃到了同族淡底（可一行回退）。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：笔记与复习的按钮换成圆形小图标，界面更安静，鼠标移上去才亮。

## T-20261213-58 · 聊天头像：39px 对齐 + 读 DSH 账号头像

- 用户可感知：用户头像从 20px 小圆变成 **39px、与 AI 同大**（8px 圆角）；能读到 DSH 账号头像就显示，读不到显示「我」的占位圆；AI 默认不再是那张动漫图，改成「答 / 习 / 问」的中性圆（`vendor/chat/*.png` 保留但默认不加载）。
- 入口：`chat/pane.js`（`AVATAR_STYLE` 39px、`ChatAvatar` 三态、`avatarUrl` 单一 state、挂载时请求一次）、`src/host/routes/bootstrap.js`（只读 `GET /pdfdesk/avatar`）、`src/host/index.js`（`accountProfile(locale)` 桥接 `ctx.get('deepseekAccount')`）。
- 原因：用户反复提「头像改动未实装、大小不一致、没读账号头像」；仓库里从来没有这条代码路径（`ctx.get('avatar')` 全仓 0 命中）。
- 契约：**路由 123→124、端点 102→103**（已 `--write`）；路由只回 `{ok,url}`，scheme 白名单 `http(s)`/`data:image`；账号不可用一律 200 空 url，不 500；无新 locale 键。
- 验证（exit 0）：`chat-pane` **337**、`chat-chrome` **62**、`avatar-route` **15**（新）、`client-modules` 9、`check-routes` ok。
- 风险 / 未覆盖：`index.js` 是清单外必需改动（否则路由拿不到账号服务）；路由未进 `LIBRARY_FREE`（无书库时 409，客户端静默回落）；只回 url 不回名字，占位字固定「我」；未真机。
- 回退：单 commit `git revert`（含 `client.js` 重建；Host 改动重启生效）。
- **CHANGELOG 草稿**：聊天里的用户头像改成和 AI 一样大，并会读取你的 DSH 账号头像；默认头像不再是那张动漫图，换成了朴素的模式首字圆。

## T-20261213-59 · 聊天状态四件：滚动贴底 / 计时不断 / 空行收敛 / 步数刷新

- 用户可感知：切 tab 再回来**停在原处**、新回答自动贴底（上翻时不被拽回）；流式计时切走再回来**接着走**（不再是 0 秒）；每条回答下面不再挂一排空「＋」；「步数」在回合结束后会再刷一次，不再停在旧值。
- 入口：`chat/pane.js`（模块级 `chatScrolls` / `chatTurnStarts` + `chatAtBottom` 阈值 48px；`hidePending`/`clearPending` 拆分；adopt effect；贴底/恢复合并成一条 effect；`last` 只给最后一条已结算回答）、`concepts/concepts.js`（空态只在最后一条出「＋」）、`chat/context.js`（`useChatContext(id, running, messageKey)`，依赖加 `tail`）。
- 原因：滚动与计时都只活在组件 state 里，卸载即丢；概念行无条件挂；context 依赖缺消息窗口。
- 契约：无 locale/协议/存储变化；`useChatContext` 多一个可选参数（内部 hook）。
- 验证（exit 0）：`chat-pane` **348**、`chat-concepts` **41**、`chat-chapter` 86、`chat-message` 76、`client-modules` 9、`hook-bindings` 33；全套 **149/149**。
- 风险 / 未覆盖：同一会话在两个 pane 同时展示时共用同一 `scrollKey`（极端覆盖）；turn 在卸载期间结束会留一条 Map 项到下次挂载；未真机。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：聊天会记住你读到哪、新回答自动贴底；计时切走再回来接着走；每条回答下不再挂空按钮；步数在回合结束后会刷新。

## T-20261213-60 · 阅读器缩放平滑（手势期只做 CSS transform）

- 用户可感知：滚轮/触控板连续缩放**跟手**，约 180ms 后一次性变清晰，不再每档白闪一次；连续模式下 9 页同步缩放、当前页不被推走；`+/−` 连点合并成一次。
- 入口：`reader/page.js`（`ZOOM_SETTLE_MS=180`、`zoomTargetScale`/`zoomFactorProduct`/`createZoomGesture`、`applyPageZoom`、页容器注册表）、`reader/reader.js`（`zoomStep` 取代逐事件 `onZoomBy`；切章/卸载 `cancel()`）、`reader/view.js`（单页视图注册）。
- 原因：每个滚轮档位都改 state → 重取 viewport + 全量 raster，连续模式最多 9 张 canvas 排队而队列一帧一个；且每档还写存储、跑 `scrollToPage` 的 4 次重试。
- 契约：`writeBookScale`/`scrollToPage` 语义不变，只是每手势一次；无存储/locale 变化。
- 验证（exit 0）：`zoom-gesture` **61**（新）、`reader-presence` 17、`html-tab` 59、`workspace-split` 281、`paint-queue` 14、`page-tool-path` 8；全套 149/149。
- 风险 / 未覆盖：未像素验证；缩小手势期页面下方有约 180ms 空白；settle 时仍有一次瞬时白闪（从每档降到每手势）；键盘缩放与右栏预览缩放未纳入。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：阅读器缩放变顺了：滚轮连续缩放不再一档一闪，松手后一次变清晰。

## T-20261213-61 · 白纸加可拖动滚动条

- 用户可感知：白纸右缘与底缘各出现一条滚动条（内容装不下时才有），thumb 比例与内容占比一致；拖它就能移动画布；不靠近时半透明，悬停/拖动变实。
- 入口：`blanks/blanks.js`（`blankScrollBox/Track/Lane/Bars/Shift` 纯函数 + `beginScrollDrag`；拖动期只 `applyView(clampView())`，松手才 `flushView`）、`app/theme.js`（9 条 lane/thumb 规则，`pointer-events:none` 的 lane + 只有 thumb 吃事件）。
- 原因：白纸只有滚轮与手形拖动，没有可见的位置入口。
- 契约：`view` 仍是唯一位置真相；无新存储/locale；thumb 颜色用纸墨 `--pdf-shadow-ink`（深色下纸仍是浅色）。
- 验证（exit 0）：`blanks-feel` **81**、`blanks-window` **20**、`client-modules` 9、`theme-scope` 17；全套 149/149。
- 风险 / 未覆盖：未像素验证；lane 标 `aria-hidden`（没做键盘/读屏滚动条）；内容装得下时不画；轨道不含 ±40 格平移余量。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：白纸多了两条滚动条，拖动就能移动画布；平时半透明，鼠标靠近才明显。

## T-20261213-62 · 旧答疑会话也能出「收入笔记」

- 用户可感知：**已有**的答疑会话（建会话时 system 提示里还没有围栏要求）现在每轮都会收到一条隐藏的格式提醒，模型重新在末尾输出 `pdfdesk-card` 围栏 → 「收入笔记 / 生成卡片」行回来了；不用重开会话。提醒本身不出现在气泡里。
- 入口：`chat/pane.js`（模块级 `FENCE_REMINDER` 开关 + `promptWithFenceReminder(text, slot)` 只在 qa 槽加、只加一次、放在附件块之前；`stripFenceReminder` 在 `user/message` 入口把提醒剥掉）。
- 原因：`qaContract` 只在**建会话那一刻**进 seed（`create.js:376` → `inject.js:173-178`），「末尾输出围栏」是后加的 → 旧会话的提示里没有它，模型从不输出围栏，四道 AND 全挂在 card 上。
- 契约：无路由/存储变化；提醒用 prompt 常量（不是 locale 键）；不改 `pdfdesk-card` 形状；`digest.js` 的 transcript 会带上这段（与附件块同）。
- 验证（exit 0）：`chat-pane` **361**（+13）、`chat-card` 261、`chat-question-inject` 38、`client-modules` 9；全套 **149/149**（第一次跑 `ocr-route` 偶发失败，单跑 20/20、复跑全套 0 失败，判为临时目录竞争）。
- 风险 / 未覆盖：每轮多约 150 字（≈100 tokens）；只覆盖 qa 槽（旧 exercise 会话仍不自愈）；用户手打 `〔回答格式〕` 会被当隐藏块剥掉（与附件块同类边角）。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：修：旧答疑会话里「收入笔记」按钮永不出现——每轮答疑现在会补一条隐藏的格式提醒，让模型重新输出卡片围栏；对已有会话即时生效，不用重开。

## T-20261213-63 · 文档与死代码清理

- 用户可感知：设置 → 环境里那批「HTML 笔记」旧说法统一成「笔记」；设置 → 疑问 不再是一个点了没反应的开关，改成一行「疑问框右键『加入聊天』」的指引；`docs/SIDE-PREVIEW.md` 的代码位置表不再指向构建产物 `client.js`。
- 入口：`docs/SIDE-PREVIEW.md`（§10 重定位到 `src/client/**` 真实模块，`SideTitle` 标已删）、`src/client/shared/locale.js`（**只改值**：10 个 env 键去掉「HTML」，中英各 10 处；`questionInjectToggle` / `questionInjectHint` 改成右键指引）、`src/client/features/questions/inject.js`（删 `injectQuestionLine` / `injectedQuestions` / `chapterLabel` 三处死代码）、`src/client/features/settings/dialog.js`（该行去控件、留说明）。
- 原因：右栏退役后文档仍映射到 `client.js`；T-50 之后画框不再自动注入，`injectQuestionLine` 已无生产者，开关成了无操作控件。
- 契约：locale 键**零增删**（1488/1488）、零占位符变化；无路由/存储变化；arch 零 diff。
- 验证（exit 0）：`chat-question-inject` 38、`settings-tabs` 27、`client-modules` 9、`env-steps` 37、`output-mode` 61、`check-keys` 无缺失、`check-docs docs/SIDE-PREVIEW.md` OK；全套 149/149。
- 风险 / 未覆盖：`pane.js` 里文本分支成孤儿（`detail.text` → `appendQuestionText` 已无生产者）；`use-workbench.js` 的 `questionInject` state、`dialogs.js` 的 `onQuestionInject`、`pdfdesk:question-inject` 存储键仍在（要连根拔需另一片）；`docs/todo.md` 无对应行未改。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：设置里的「HTML 笔记」统一叫「笔记」；疑问注入不再是个开关，改成一句「画好疑问框后右键它，选『加入聊天』」的说明。

## T-20261213-68 · 修复：聊天头像「看不见」

- 用户可感知：AI 与用户头像在聊天里重新**看得见**——两侧都是 39px/8px 的方块，底色是「次级墨色 14% 的淡洗」、描边 30%，首字用正文色；深色、浅色、以及被宿主 portal 出去的浮层里都一样。
- 入口：`src/client/features/chat/pane.js`（`AVATAR_INK` 常量 + `AVATAR_ASSISTANT_STYLE` / `AVATAR_USER_STYLE` / `AVATAR_USER_IMAGE_STYLE` 全部带 `--dsw-*` 回落，底色与描边改成由 ink 派生的 `color-mix`）。
- 原因：头像瓦片原来直接吃 `var(--pdf-surface)` / `var(--pdf-border)` / `var(--pdf-text-sub)`。`--pdf-*` 只在 `.md-root` / `.md-side` 上声明，**一旦这块 UI 被 portal 到宿主层**（或任何不在那个作用域的容器），三个 token 都未解析 → 三条声明整条失效 → 结果是「透明底 + 无描边 + 继承色」，看上去就是头像没了。改成带 `--dsw-*` 回落的派生色后，任何作用域都能画出可见的瓦片。
- 契约：无路由/locale/存储变化；`client.js` 重建（构建时**临时 stash 了另一路未提交的 deck 改动**，构建完已 `git stash pop` 原样还原，产物里确认不含 `LibrariesDeck`）。
- 验证（exit 0）：`chat-pane` 369、`chat-chrome` 62、`client-build` 16、`arch-snapshot` 零 diff（`zh=1488`）；`client.js` 2,363.2 KB。
- 风险 / 未覆盖：未真机截图（CUA 与无头浏览器在本机都起不来）；若宿主主题的 `--dsw-alias-label-secondary` 本身极浅，瓦片仍会偏淡，届时把 14%/30% 调大即可（一行）。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：修：聊天里的头像在部分容器里会整个消失（底色与描边依赖的变量解析不到）——现在改成带宿主回落的派生色，深浅主题与浮层里都能看见。

## T-20261213-69 · 书库页改「两页翻页」（deck）

- 用户可感知：书库首页从一条长页改成**两页**——第 1 页是书库本身（书库列表 + 添加书库表单），第 2 页是能对书库做的事（整本拆章、导入文件、载入示例书、环境检查、看手册）；页面上下翻，底部一条导航条。
- 入口：新增 `src/client/features/shelf/deck.js`（`LibrariesDeck`，组件只持一个「当前页」状态 + 纯视图状态，所有书库动作仍走 `props.on*`）；`src/client/app/use-workbench.js`（把 `LibrariesPage` 换成 `LibrariesDeck`，补 `onSettings` / `onReload` 两个 prop）；`src/client/features/shelf/libraries.js`（额外导出 `PixelWhale` 给 deck 复用）；`src/client/app/theme.js`（deck 样式，+541 行）；`src/client/app/panes/shelf.js`（外壳接线）；`src/client/shared/locale.js`（+11 个 `deck*` 键，zh/en 1488→1499）；`test/arch/snapshot.json`（`--write`）。
- 原因：书库页功能越堆越多，一页拉到底；分成「看库」与「对库做事」两页，底部导航承担切换。
- 契约：locale **+11 键**（zh/en 1499，已 `--write`）；无新路由/端点/存储键（localStorage 仍 53）。
- 验证（exit 0）：`arch-snapshot` 零 diff（`124/2/1499/1499/53/103`）；T1/T2 0/0；全套 **149/149**；`client.js` 重建 **2,384.8 KB**。
- 风险 / 未覆盖：deck 的 7 处 `var(--pdf-text, #000)` 硬编码回落已改为 `var(--dsw-alias-label-primary)`（否则 `theme-scope` 红）；**`git stash` 往返会把文件写成 CRLF**，本次已把 6 个文件 + 快照转回 LF——以后不要用 `git stash`/`git checkout --` 碰源码（AGENTS 已记）。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：书库首页改成两页：第一页是你的书库和添加书库，第二页是拆章、导入、示例书、环境检查与手册；底部导航翻页，不再一页拉到底。

## T-20261213-70 · 答疑 / 习题换成新头像

- 用户可感知：聊天气泡左侧的 AI 头像不再是「答 / 习 / 问」的字母瓦片，而是两张新图——**答疑**是那个顶问号的蓝发角色，**习题**是戴眼镜在书上写字的那个；两者都 39px、8px 圆角、`object-fit: cover`。图片加载失败时自动退回字母瓦片，不会留空。
- 入口：`vendor/chat/qa.png` / `vendor/chat/exercise.png`（用户 2026-12-13 18:2x 给的两张 1257/1129px 原图，统一缩到 **256×256** PNG，约 100/116 KB）；`src/client/features/chat/pane.js`（`CHAT_AVATAR_SOURCES.qa` 指回 `qa.png`；`ChatAvatar` 的 assistant 分支改成「先图后瓦片」，`AVATAR_ASSISTANT_IMAGE_STYLE` 复用 39px/8px 与同一档描边）。
- 原因：上一版为了去掉劣质动漫图把 AI 头像改成了字母瓦片，用户现在给了正式角色图，要按角色区分。
- 契约：无路由 / locale / 存储变化；`vendor/` 只换图不新增文件；`client.js` 重建 **2,386.1 KB**。
- 验证（exit 0）：`chat-chrome` 62、`chat-pane` 369、`client-build` 16、全套 **149/149**、T1 0。
- 风险 / 未覆盖：两张原图是**不透明白底**（旧图同样），深色主题下会呈现为白色小方块（与历史一致）；256px 在 2x 屏上足够，若要更清晰可再出 512；未真机截图。
- 回退：单 commit `git revert`（含 `client.js`）。
- **CHANGELOG 草稿**：答疑与习题的头像换成两张专属插画（答疑在发问、习题在写题），加载失败会自动退回字母占位。

## T-20261213-71 · 笔记卡改「原文 + 短名」、目录只列有内容的节、按钮收进标题条

- 用户可感知：笔记页的定理/定义卡不再是一句话截断 + 「条件 / 结论 / 触发 / 最小对象」四行表格，而是**书上原文整段照抄**（保留自然段，关键处加粗），标题和目录里都带上模型起的短名，例如「定理 4.1.1 素域」；目录只列真正写了内容的节，空节不再出现「· 待写」的跳转项；条目右上角的两枚圆按钮从 30px 收到 22px，完整落进标题条里、与标题同一行右端（隐藏/恢复同尺寸），打印时标题右侧的按钮留白一并收回。
- 入口：`src/host/note-projection.js`（`entryCallouts` 对带 `text` 的 guide-card 只印引文、不再走 `skeletonLineOf` 的 80 字截断与 `pushGuideRows`；新增 `cardNameOf` / `guideNameOf` / `labelWithName` / `CARD_NAME_LIMIT`；`renderSection` 一次渲染进私有 sink，只有真出内容才把 callouts/toc/rendered 合并回输出；`tocEntriesOf` 跳过 `placeholder: true` 的节）；`src/host/note-cards.js`（`NOTE_FIELD_KEYS` 增加 `name`；`readBlock` 把「只有 name」的 guide-card 判 `empty-block`）；`src/host/stores/notebook.js`（`FIELD_KEYS` 同步）；`src/host/note-task.js`（guide-card 只写 `name` + `text`，text 逐字抄原文、段间写 `\n`、关键处加粗，不再写 condition/conclusion/trigger/example；习题地址不写 guide-card）；`src/host/html-render.js`（`.pdfdesk-co` 暴露 `--co-pad-*`，按钮 `top/right` 跟卡片 padding 走，标题条 `min-height: 24px`，留白 34/60/86px，`@media print` 复位 `padding-right: 8px`）。
- 原因：用户 2026-12-13 晚两次截图反馈——「定理摘抄原文即可，采用恰当的分段方式、强调重点（加粗）……现在这样实在读不下去」「这个目录索引太罗里吧嗦了……习题不要全部堆出来」「将按钮也设置在卡片里」。旧实现把原文截成第一句、把模型的理解拆成四行字段，读起来像填表；目录为每个 习题 1…10 各列一行、空节还带「· 待写」。
- 契约：**卡片块新增一个可选字段 `name`**（`fields.name`，≤8000 字，存储顺序放最前；旧数据无此字段照常读，向后兼容）；`name` 不算正文，只有 name 的 guide-card 现在会被校验判 `empty-block`（防止存进去却渲染不出来）。**无路由 / locale / 存储键 / 事件名 / `package.json` 变化**；locale 计数仍 `zh=1499 en=1499`。`notes-callout` 的 CSS 只改几何，不改 markup。
- 验证（全部 exit 0）：`node --check` 五个改动文件；`note-projection` 223、`note-cards` 227、`note-html` 73、`html-render` 311、`note-task` 153、`stores` 133、`notes-callout` 82、`artifact-html` 102、`routes-notes` 76、`notebook`；`node scripts\arch-snapshot.mjs` 零 diff（`124/2/1499/1499/53/103`）；`node test\client-build.test.mjs` 16；`node scripts\check-routes.mjs` 0；`node test\shelf-tree.test.mjs` 68；全套 **149/149**；T1 **0**、T2 **0**；`node .dsh-scratch\check-keys.mjs` / `check-deps.mjs` 0。
- 风险 / 未覆盖：①旧卡（无 `text`/`name`）逐字节走旧路径，未批量重生成；要看到新形态需重新生成一次该节笔记。②提示词每条净增约 147 字（c07 合成章 1448→1595），属长上下文成本。③未真机截图（沙箱起不了无头 Chromium）；几何用 `.dsh-scratch/geom-probe/note-geom.html` 的页内测量脚本自证，需重启后手测三档宽度。④`host-test.mjs` 在备份导入的 rename 上被沙箱 EPERM 挡住（与本次改动无关，记入未覆盖）。⑤「一行超链到习题产物页」已由紧随其后的 T-72 接上。
- 回退：单 commit `git revert`；无 `client.js` 变化（本次只改 Host 侧），重启即生效。
- **CHANGELOG 草稿**：笔记页的定理、定义改成照抄书上原文：分段、关键处加粗，标题和目录带上一句短名（如「定理 4.1.1 素域」）；目录只列写过的节；卡片右上角的两个按钮收进标题行，不再探出卡片外。

## T-20261213-72 · 笔记里的习题改成「一组一行」超链到习题产物

- 用户可感知：笔记页不再为每道习题各出一张卡、也不再在目录里平铺「习题 1…10」；一组习题只占**一行**——目录里是「习题四」，正文里是一张「习题四 · 第 18 页 / 打开《习题四 解答》」的卡片，点目录行或卡片整块都会直接打开这一章的《习题四 解答》产物页。没有对应产物的组（如 §4.1 的习题一）不出现空行，维持原来的不可见锚；读者写在该题地址上的答疑/卡点仍照常渲染。
- 入口：`src/host/routes/notes.js` 新增 `exerciseProductsOf` / `exerciseAddressesOf`（`listArtifacts` 列本章产物 → 名字带「习题+中文数字」的 `.html/.md` → 读同名 `.addresses.json`，校验 `format:1`/book/code/地址，坏文件一律忽略），`/pdfdesk/note-preview` 与 `/pdfdesk/note-html` 都把它作为 `exercises` 传给投影；`src/host/note-projection.js` 新增 `exercisePlanOf` / `renderExerciseNode` / `exerciseGroupMarkdown` / `keepsExerciseReaderBlock`，`renderCallout`/`renderableCard`/`entryCallouts` 把「只有 link 的 exercise 块」算作内容，`renderSection`/`buildNodes` 为组首题建无卡节点并让被覆盖地址不再铺锚，TOC 候选可带 `link`+`address`；`src/host/html-render.js` 的 `tocHtml` 为外链条目渲染 `data-pdfdesk-action="open-exercise"` 的 `<a>`（带 `data-pdfdesk-text` 供桥取文本），`buildTocFromEntries` 双重校验 stem/地址，`finalizeLinks` 放行这条固定动作形态；`src/host/note-cards.js` 的 `readBlock` 终于保留 `exercise` 块的 `title`/`link`（旧债：以前丢字段后判 `empty-block`，「加载习题」的链接永远到不了页面）。
- 原因：用户 2026-12-13 晚反馈「根本不需要搞这么多卡片，直接用超链链到习题产物里去就可以了，这是早就设计好的」。桥 (`open-exercise`) 与产物 sidecar 早就存在，缺的是笔记页把这一行画出来。
- 契约：`projectNoteDocument` 新增**可选** `options.exercises`（`[{stem,label,addresses}]`）与 TOC 条目可选 `link`/`address`；不传或传 `[]` 时输出与 T-71 逐字节一致（测试已锁）。`note-cards.readBlock` 对 `exercise` 块额外保留合法 `link`/`title`（上限 200），其它块类型仍丢弃。**无路由、locale、存储 schema、事件名变化**；`arch-snapshot` 零 diff（`124/2/1499/1499/53/103`）。
- 验证（全部 exit 0）：`note-projection` 238、`note-html` 83、`html-render` 318、`note-cards` 232、`note-preview` 43、`routes-notes` 76、`notes-callout` 82、`artifact-html` 102、`seed-exercise-addresses` 20；全套 **149/149**；T1 **0**、T2 **0**；`arch-snapshot` 零 diff；`check-routes` 32 files/36 names。真实数据核对：用 `D:\长期文件\…\产物\代数学基础\c04\…习题四 解答.addresses.json` 渲染，目录出 `<a href="#" data-pdfdesk-action="open-exercise" data-pdfdesk-address="thm-exr-1-s4.4" data-pdfdesk-link="代数学基础 第四章 习题四 解答" …>习题四</a>`，正文出对应 `.pdfdesk-co--exercise` 行、无按钮。
- 风险 / 未覆盖：①空笔记本（0 卡）仍是固定空态，不出现组行；②sidecar 缺失/坏/跨章时 `exercises=[]`，页面退回 T-71 的逐题形态；产物名不含「习题+中文数字」（如 Serre 的「习题 解答」）不会分组；③`note-preview` 每次轮询都会 readdir + 读 sidecar（真库一章约 30 个产物，暂未缓存）；④`toNotebookCards`（生成/预览的卡片转换）仍不保留 `link`/`title`，实时预览里「加载习题」写的块不会成为链接卡（组行仍出，读盘页面不受影响）；⑤未真机点击验证（沙箱无 Chromium），需重启后实测「点目录行/点卡片 → 打开产物页」。
- 回退：单 commit `git revert`；无 `client.js` 变化。
- **CHANGELOG 草稿**：笔记里的习题不再一题一卡、一题一行目录：一组习题只占一行「习题四」，点它直接打开这一章的习题解答页；你自己写在该题上的答疑仍照常显示。

## T-20261213-73 · 答疑按题型定长：第一句答案加粗，A≤120…H≤220

- 用户可感知：答疑不再是一篇 870 字的作文。**第一句就是答案本身、整句加粗**，两秒能看到结论；按题型给硬预算（A 为什么成立 ≤120 字/1 段、B 概念 ≤150/1 块、C 怎么想到 ≤150/1–2 段、D 条件去掉 ≤150、E 例子 文字 ≤100、F 我理解对吗 ≤100/2 段、G 缺的一步 文字 ≤120、H 整章 ≤220/2–3 段），公式不算字数；列点写成（i）（ii）（iii）各占一行；每段关键词加粗 1–2 处；不写开场白/复述/「首先其次」/「要不要展开」。旧会话的 seed 改不了，靠每轮隐藏提醒把「三段 / 500 字」作废并换成同一张预算表。
- 入口：`src/client/shared/locale.js`（zh `:1430`、en `:2936` 的 `qaContract` 全量替换 + 注释说明）；`src/client/features/chat/pane.js`（`FENCE_REMINDER_TEXT` 改成新版预算摘要，旧会话每轮生效）；`tools/规范/02_答疑.md`（2515→2882 B，66→50 行：删五格结构/展开口子/「可接着问 ①②③」，换成铁律 + 八型预算表 + 全局写法 + 自检；书库运行副本 `D:\长期文件\数学文件拆分稿\工具\规范\02_答疑.md` 已同步，哈希一致）。
- 原因：用户 2026-12-13 晚反馈「870 字像一篇作文」「两秒还没解答就累了」「抓不到重点」「要用分段、加粗强调」；并指出不能一刀切 200 字/2 段，按题型定长才是对的。
- 契约：`qaContract` 键名结构不变、locale 键数仍 **zh=1499 / en=1499**；`FENCE_REMINDER` 机制不变；`pdfdesk-card` 围栏保留三行（客户端只认围栏行）。`tierHint.long` / `tierSeed.close` 仍是 500 字旧文案，但 `SESSION_TIERS` 为空（不再进 seed），UI 不显示，本次未动。
- 验证（exit 0）：`chat-pane` 374、`chat-card` 261、`chat-question-inject` 38、`seed-guide-page` 12、`client-modules` 9；`tools.test` 13；`arch-snapshot` 零 diff；`client.js` 重建 **2,386.3 KB** + `client-build` 16；全套 **149/149**；T1/T2 **0/0**。
- 风险 / 未覆盖：①旧会话靠「隐藏提醒」覆盖，仍带着旧 seed 的 500 字语义，模型可能折中——未真机看三条旧会话的新回答；②预算数字现在同时存在 `qaContract` 与 `规范/02_答疑.md` 两处，再调表要一起改；③新契约把「大问题可列可接着问 ①②③」删了，H 型只能给 3 件工具 + 一句串法，是否够用待真机；④`client.js` 重建后需重启插件实例才生效。
- 回退：单 commit 内 revert；locale 值可单独回滚（不影响键结构），但规范文件与提醒要一起回。
- **CHANGELOG 草稿**：答疑改成「第一句就是答案、整句加粗」，并按七种问法各给字数上限；超过就删，不再写成一长篇。

## T-20261213-74 · 笔记页先出整章骨架，每节一枚「生成本节」按钮，整张卡带框

- 用户可感知：打开（或点「生成本章笔记」后）笔记页**秒出骨架**——章节、每一节、每一个条目的标题和页码都在，没写的条目显示「待写」，不调模型；每节标题右侧一枚 22px 的 SVG 圆形按钮「生成本节」，点了只生成这一节（Host 的 `section` 参数），行内会显示这一节的进度。条目卡（含定理原文）整张有浅底 + 1px 细边框 + 8px 圆角，不再是「只有标题条有底色」；骨架行用虚线、灰一档，且不带「按例子的证明/生成习题」按钮。
- 入口：`src/host/note-projection.js`（`SKELETON_PLACEHOLDER`、`sectionMetadataOf`、`skeletonRowCallouts`、`entryCallouts` 的 skeleton 分支、`buildNodes` 为全部 TOC 条目建节点、`projectNoteDocument` 的 `skeleton` 选项与 `sections` 返回；只在 `index.sections.length === 0` 时回退空态）；`src/host/routes/notes.js`（preview 与 note-html **恒传** `skeleton: true` 与 `note: true`，`sections` 作为 `sectionActions`）；`src/host/html-render.js`（`sectionActionButton`/`injectSectionActions` 注入 `data-pdfdesk-action="generate-section"` 的 22px 圆按钮；`note: true` → `<article class="pdfdesk-doc pdfdesk-note">`；`.pdfdesk-note` 下卡片可见框/底、骨架行虚线、打印隐藏节按钮）；`src/client/features/workspace/address-bridge.js`（`generate-section` 进 pane 动作白名单）；`src/client/app/panes/reader.js`（`dispatchPaneAct` 起本节任务并点亮笔记 tab）；`src/client/features/notes/task.js`（`startNoteTask` 透传 `section`；**已 settle 的节任务先 `listNoteTask` 判定**：仍在跑就 join，终态/未知才新 POST；整章按钮的 join 语义不变）；`src/client/features/notes/task-store.js`（`@param` 补 `section`）。
- 原因：用户 2026-12-13 晚反馈「400s 连一行输出都没有」「不要一次把全章生成完，第一次只要索引和节信息，20s 内要出骨架」「按钮放在节旁边（SVG 图标）」「callout 要包含定理内容本身、整张卡有可见框/底」。
- 契约：`projectNoteDocument` 新增**可选** `options.skeleton` 与返回 `sections`；`renderMarkdownHtml`/`renderMarkdownFragment` 新增可选 `sectionActions`/`note`；`BRIDGE_ACT_PANE_ACTIONS` 新增 `generate-section`；`note-task` POST 的可选 `section` 字段（Host 早已支持，`422 bad-section` 除外）。**无路由、locale 键、存储 schema 变化**；不传新选项时旧输出逐字节不变；`arch-snapshot` 零 diff（`124/2/1499/1499/53/103`）。
- 验证（exit 0）：`note-projection` 252、`note-html` 87、`note-preview` 43、`html-render` 336、`note-task-client` 200、`act-bridge` 39、`workspace-split` 288、`routes-notes` 76、`client-modules` 9；`check-routes` 32 files/36 names；全套 **149/149**；T1/T2 **0/0**；`client.js` 重建 **2,386.3 KB** + `client-build` 16。真实数据核对：600 条目/30 节的骨架 projection ≈15ms、render ≈53ms、HTML ≈189KB（无模型调用）。
- 风险 / 未覆盖：①无真机截图（沙箱起不了 Chromium），骨架页/卡片外框/节按钮的像素效果与「点节按钮 → 面板进度 → 完成后重读」需重启后手测；②TOC 上限仍是 200 条（超出的条目只在正文有行、目录里没有链接，不报错）；③条目内容只在「证明地址」上的情况仍走旧的「原文行 + 证明卡」，不显示「待写」；④节标题带内联 Markdown 时 slug 与渲染器 `inlineText` 可能有出入（旧限制，未扩大）；⑤`422 bad-section` 还没有专属文案，面板显示 Host 原句 + 一次 notice；⑥`note-preview` 每次轮询都会重算骨架（15–50ms/章，暂可接受）。
- 回退：单 commit `git revert`（含重建的 `client.js`）；Host 与 client 两侧要一起回。
- **CHANGELOG 草稿**：笔记页现在一打开就是整章骨架（节、条目、页码，未写的标「待写」），不用等模型；每节标题旁有「生成本节」，点哪个生成哪个；卡片有可见的框和底色，不再像散在页面上的文字。

## T-20261213-75 · 答疑语感改成「像给这本书的笔记续写一段」

- 用户可感知：答疑不再写「你卡的是…」「念头只有一个…不是选择」「顺序和你以为的相反」这种教练腔/反转句；第一句先写清「我们在问什么」，紧接着直接给答案；一条链、每句自足（跳读任何一句都懂），只答被问的点、讲到问题为止（不预告下一步、不解释核/商域/分支），不留黑箱；不列表、不用破折号、最多加粗一个术语；不留口子、不要自测。用书面动词（必然存在、包含、收集、由……唯一确定），不用「躲不掉/定死/收起来」。
- 入口：`src/client/shared/locale.js`（zh `qaContract`、en 对应，含用户逐词改定的「语感正例」）；`src/client/features/chat/pane.js`（`FENCE_REMINDER_TEXT` 旧会话每轮覆盖）；`src/client/features/concepts/concepts.js`（concepts 请求未回时「懂了吗」也画）；`tools/规范/02_答疑.md`（整份按新语感重写）。
- 原因：用户 2026-12-13 晚连续三次否掉旧写法——870 字像作文、「冒出更多不知道的」（答「φ 怎么来的」却把核/商域/分支拖进来）、「AI 味」；并给出自己 5 篇笔记作语感参照（设问开场、动机先行、每句自足、「这说明…」翻译句、例子算到底、总纲收口）。
- 契约：locale 键数仍 **zh=1499 / en=1499**；`FENCE_REMINDER` 机制不变；`pdfdesk-card` 围栏保留三行；无路由/存储/事件变化。
- 验证（exit 0）：`chat-pane` 377、`chat-card` 266、`concepts` 36、`chat-question-inject` 38、`client-modules` 9；全套 **149/149**；T1/T2 **0/0**；`arch-snapshot` 零 diff；`client.js` 重建 **2,389.4 KB**、`client-build` 16。
- 风险 / 未覆盖：①旧会话靠隐藏提醒覆盖，仍带旧 seed，模型可能折中，未真机对照；②预算与用词现在同时存在 `qaContract` 与 `规范/02_答疑.md` 两处，再调要一起改（书库副本要手工同步）；③「语感正例」是 φ 那一段，只覆盖 C 型；定义解释型（B）还没有样例；④真机未验。
- 回退：与 T-76/77/78 同一 commit；locale 值可单独回滚（不影响键结构），但规范与 reminder 要一起回。
- **CHANGELOG 草稿**：答疑不再用「你卡的是」「念头只有一个」这种口气，改成像给这本书的笔记续写一段：先说清在问什么，直接给答案，一条链讲到底，每句都能单独读懂。

## T-20261213-76 · 「生成本章笔记」不再空跑整章；骨架里的习题按组一行

- 用户可感知：笔记还没有任何卡时，点「生成本章笔记」只打开整章骨架（不调模型、不会再现 200 秒 0 输出），真正生成靠每节标题旁的「生成本节」；只有已有卡的章再点才是「重新生成整章」。目录里同一节的 10 道习题不再逐条排开，只留一行「习题一/习题二」（有产物时仍指向产物页）。
- 入口：`src/client/features/notes/task-store.js`（新增 `startNoteTaskIfWritten`：先读 notebook，无卡返回 '' 不 POST）；`src/client/features/notes/panel.js`、`view.js`（入口与重试分支）；`src/host/note-projection.js`（骨架里 exr 条目按节分组，组标签用中文数字）；`src/client/features/notes/task.js`（已 settle 的节任务先 `listNoteTask` 判定 running↔join、终态↔新 POST）。
- 原因：真实日志 `note-e8d4e3ab` 证明用户点的是整章入口——prompt 8239 字、119 条地址、扫描件先 pdf_text 读 22 页，203 秒被取消 0 卡；目录截图里习题 1…10 逐条占行。
- 契约：`projectNoteDocument` 的骨架分组标签（纯展示，无新键）；`note-task` POST 语义不变（有卡才整章）；无路由/locale/存储变化。
- 验证（exit 0）：`note-view` 109、`note-projection` 261、`workspace-split` 289、`note-task-client` 200、`note-live-tab` 125、`note-html` 87；全套 **149/149**、T1/T2 0/0、`arch` 零 diff。
- 风险 / 未覆盖：①失败后的「重试」仍会整章重跑（那是用户点的重试，卡片即结果）；②已有卡的章点按钮仍是整章重生成，节按钮才是增量路径；③真机未验。
- 回退：同 commit；`startNoteTaskIfWritten` 可单独回退为 `startNoteTaskFor`。
- **CHANGELOG 草稿**：笔记还没写时，「生成本章笔记」只打开整章目录骨架，不再白等模型；每一节点「生成本节」才真正生成。习题在目录里合并成「习题一」一行。

## T-20261213-77 · 「收入笔记」：空地址自动识别条目

- 用户可感知：答疑回答的卡片围栏没写地址时，答案下方终于出现「识别条目并生成」按钮；点了由 Host 从「定理 4.1.1」这类文本里识别出本章条目地址再生成/加载。识别不到会给明确提示（不再静默消失）；不同节重号的习题/例不猜。
- 入口：`src/host/answer-card.js`（新增 `resolveNoteAddress`：`buildNoteIndex` + 编号正则 + kind 映射，唯一命中才返回）；`src/host/routes/notes.js`（`/answer-card` 允许空 address，解析后回填响应 `address`；解析不到 400 `no-address`）；`src/client/features/chat/card.js`（`extractCard` 空地址保留卡、`answerCardState` 空地址+qa 块 → `generate`）；`src/client/features/chat/pane.js`（`resolvedAddress` 状态、成功后走 load）。
- 原因：模型围栏常写 `"address":""`，旧客户端因此把整张卡判 null，「收入笔记」行从未出现（用户原话「基本从没看到过」）。
- 契约：`/pdfdesk/answer-card` 响应新增 `address`（additive）；空 address 从 422 改为解析或 400 `no-address`；**无新路由、无 locale 键、`/notebook` 写入契约不变**。
- 验证（exit 0）：`answer-card` 85、`routes-notes` 78、`chat-card` 279、`chat-pane` 377、`chat-question-inject` 38、`client-modules` 9；全套 **149/149**、T1/T2 0/0、`arch` 零 diff。
- 风险 / 未覆盖：①习题/例的编号在不同节重复时不解析（保守，不猜），需先点开条目再问；②解析到地址但本章笔记还没有该地址时，「加载卡片」仍按原规则禁用；③`ChatIncome`（旧收入行）仍要求真地址，本片补的是 `ChatAnswerCard` 行；④无真实点击测试（只有 SSR + 状态机 + transport 桩）。
- 回退：同 commit；`resolveNoteAddress` 与路由分支可单独回退，客户端回落为空地址隐藏。
- **CHANGELOG 草稿**：答疑回答没对上条目时，现在会先在答案下方出现「识别条目并生成」，点一下由程序从回答里认出是哪条定理/定义，再把卡片收进笔记。

## T-20261213-78 · 扫描件「生成本节」不再逐页读 PDF，直接把本节 OCR 原文给模型

- 用户可感知：扫描件章节按节生成笔记时，模型不再先 `pdf_text` 逐页读 3–6 页才开始写；本节原文（第 X–Y 页，来自已 OCR 的文本）已经在系统说明里，出卡更快。
- 入口：`src/host/note-task.js`（`NOTE_SECTION_TEXT_CHARS = 16_000`、`sectionPageText` 按 `## 第 N 页` 切本节页窗、`scanSectionBlock` 注入块、`readSectionScanText` 读取、`noteTaskPrompt` 的 `sectionText` 分支、`beginNoteTask` 预算本节文本、`runTask` 拼进隐藏系统段）。
- 原因：真实任务日志显示扫描件节任务仍要求模型自己 `pdf_text` 读页，白烧几轮；Host 已有 OCR 缓存（`text.md` 在扫描件上全是「本页无文本」，`ocr.md` 才是正文，所以优先用 `chosen.text`）。
- 契约：**不新增** `section.kind`/slice 取值；整章任务（无 section）与「无可用页文本」分支逐字节不变；注入文本上限 16,000 字、只在整页边界截断并注明；无缓存/切不出 → 回退原 `pdf_text` 分支，不报错。
- 验证（exit 0）：`note-task` 163、`note-task-client` 200、`note-preview` 43、`note-html` 87；全套 **149/149**、T1/T2 0/0、`arch` 零 diff。真实数据核对：c04 第 1–6 页切片 9,897 字；22 页在 14,537 字处到第 9 页边界。
- 风险 / 未覆盖：①页码是本章分片 PDF 的物理页（与 `pdf_text`/地址索引同一套），不是书上印刷页码；②本节异常长时只给前几页并注明，其余仍要 `pdf_text`；③OCR 与 `text.md` 同时缺失属既有 `no-ocr` 拒绝，行为未变；④未跑真实模型，只跑 fake-agent 夹具。
- 回退：同 commit；`sectionText` 开关置 false 即回到旧路径。
- **CHANGELOG 草稿**：扫描版的章节按节生成笔记时，程序先把这一节已经识别好的文字直接交给模型，不再让模型自己一页页翻。

## 附：本批之后仍待做

- **2026-12-13 晚批之后仍待做**：①**`note-cards.readBlock` 丢 `link`/`title`** —— 经 `add-block`/`upsert` 写入的 `exercise` 块拿不到 `link`，「加载习题」的超链可能落不上盘（T-36 时发现，未修）；②`note-task` 提示词仍允许把卡写到 `step-*` 地址（T-39 后不再渲染，属白烧 token）；③**译文排版**：字太密、标题无层级（已派片，页数必须一一对应）；④章级卡（H 型）地址族与 JSON 形状；⑤`previewPdf` / `aboutIntro` 的右栏旧口径；⑥`docs/SIDE-PREVIEW.md` §10 与 locale 7 处「HTML 笔记」旧称；⑦笔记索引 hover 页码（需 `tocHtml` 支持 `title`）；⑧**输出结构总表剩余项**：答疑页码 chip 可点、答疑卡按意图分型（U5 schema）、给简单题写回类型（U3）、使用总结段数（U2）；⑨无头 Edge 在本机沙箱起不来（CDP 端口与 `--screenshot` 都被挡），像素验收要靠 CUA 抓窗口或用户手动开 HTML。
- **已收口（本批）**：S4 子题挂载；笔记索引全列+占位、骨架单行原文、删原文证明、块内分段；答疑单档八型 + 去 AI 腔；撤档位 UI；加载卡片幂等；题干难度星标；习题证明改流畅全文；版式 15/720 + 卡片降噪；疑问框不再画到译文页。

- **2026-12-13 上午批（HEAD `4173dce`）之后仍待做**：①**S4 拆解子题挂载 + 重新生成**（唯一剩余逻辑片；方案 A/B/C 见 `.dsh-scratch/night-batch-2026-12-13/S4-scaffold-design.md`，**推荐 A**：新 sidecar `<stem>.scaffold.json` + 渲染期注入，需新增 1 个端点并 `arch --write`；待定「只重做这一题 / 整份」「拆解区默认展开 / 折叠」）；②「加载卡片」对已自动写回过的同一 block 仍可能重复 append（`addBlock` 不去重），建议加 `cardHasBlock` 守卫；③`previewPdf` 的值与 `aboutIntro` 里的「白纸在右栏编辑」仍是右栏旧口径（改名要连带键语义）；④`docs/SIDE-PREVIEW.md` §10 遗留 `client.js` 名字与已删的 `SideTitle` 行；⑤locale 里 7 处「HTML 笔记」旧称；⑥**版式与输出优化**（等《输出结构总表》签字后按类分片；此前先把「所有模型输出项的期望结构」定死，不要一次改全部）。
- **已收口（同批）**：T1/T2 类型欠债 **0/0**；笔记页重构（主线索引/骨架/元素顺序/不可见锚/walk/check）；块级隐藏 + 精品骨架；笔记↔习题互跳 + 加载习题；右栏退役后的文档与 README/locale 文案对齐；`HTML_RENDERER_VERSION` 现为 **9**。

- **T1 + T2 全量收口（2026-12-12 18:3x）**：T1 1,354/128 → **0/0**（最后 5 条工具链残差在仓库外 `.dsh-scratch/tools` 的 tsconfig 清掉，未改仓库）；T2（`strictNullChecks:true`）179/58 → **0/0**，6 片 commit：`03e3112` T2-0（3 条真 bug）、`8beb3b7`+`b601610` T2-1、`e40ce69` T2-2、`86f6313` T2-3、`73e7757` T2-4、`d17e6db` T2-5；无路由/文案/存储/schema 变化；`client.js` 2,181,327 B；全套 **121/121**。**待办**：真机 smoke（T1/T2 期间 client.js 多次重建）；其它 backlog 见下。
- ~~**疑问框注入（boss 23:0x 拍板）**~~：**已做 `41ca7ac`（T-20261213-14）**——只在「聊天已打开 + 本章 + 答疑槽」时写进该聊天草稿（不发送），其它情况一律不注入。
- **插图 0 张**：`4.1`/`4.3`/章首三份产物里 `includegraphics` 为 0，与验收项「至少一处 情景 + 图」不符；`05` 的插图规则（每节 ≤1、全章 ≤4）在真机上还没被触发过。
- 拆卷在真实库的端到端复跑：`--split-volumes` 已能带书签裁剪，但还缺一次「整库 9 本整本 → 逐卷拆章」的完整验收。
- 市场 PR #21278 合入后，确认上游 `Sync READMEs from data/plugins` 为 success。
- `article_pdf` 的 `markdown_path`（让模型直接指一个已写好的 `.md`）尚未实现；当前 `reuse_last` 覆盖了“失败后改暂存稿再排”，但没有任意路径入口。
- 编译错误的结构化摘要：LaTeX 已从 `doc.log` 回第一条 `!` 错误并定位到块 / md 行；Typst 现在经 `.err` sidecar 回报原话（T-20261209-21），但还没有 LaTeX 那样的「块 / md 行」映射（Typst 报的是 `doc.typ` 行），需要单独做。
- ~~全局「默认输出 chat / pdf / both」设置~~：**已做 `023c0f4`（T-20261213-15）**——`pdfdesk:output` 三档（chat / html / both，缺省 both），seed 一处生效，答疑恒对话。
- **夜跑批（2026-12-13）之后仍待做**：①**A1 真机 smoke 没跑成**（CUA 原生通道 `NATIVE_IO` 起不来、会话进程是 Low 完整性、无 CDP 端口），重启后需人工点一遍（清单见 `PDF阅读插件-夜间跑批报告-2026-12-13.md` §6）；②**`engines.dsh` 仍 `>=0.2.2-rc.5`**——**2026-12-13 07:3x boss 拍板：暂不提**（还没手测），手测通过后再一行提；③**T1/T2 当前基线不是 0/0**（T1 13 条、T2 24 条，集中在 `host/intent.js`、`host/note-task.js`、`host/note-projection.js`、`client/chat/draft-store.js`、`client/chat/pane.js` 的 `sendDraft` 返回类型、`notes/*`、`workspace/split.js`），本轮 5 片净增 0；**2026-12-13 07:3x boss 拍板：收口排下一批第一件**（纯 JSDoc/类型、无行为变化）；④右栏退役后**旧的 `dsh-resource://pdfdesk/**` tab 可能残留在宿主右栏**（需真机看一眼）；**右栏不跟随阅读页已由 boss 接受（现状）**，要跟随就用分栏 pane；⑤「加载卡片」对已自动写回过的同一 block 会重复 append（`addBlock` 不去重），建议加 `cardHasBlock` 守卫；**B5 的行 gate 按 boss 拍板保持窄口径**（答疑槽围栏 / 任意槽回合地址）；⑥`docs/SIDE-PREVIEW.md` 与 `docs/todo.md` 仍在描述右栏 tab 注册的旧流程；⑦`shared/side-panel.js` 的 `SIDE_TAB_ID`/`sideAddress`/`blankSide*`、`theme.js` 的 `.md-blank-side` 规则成未使用代码（删它们要连带改测试/文档）；⑧locale 里 7 处「HTML 笔记」旧称未统一。
- Markdown 版 handout 还排不出 04 的 `stmt`/`prf`/`aside` 题框，需要模型走 `.tex` 模板。

## T-20261213-01 · 书库页改成两页「放映」：入口 + 功能面板

- 入口：新增 `src/client/features/shelf/deck.js`（`LibrariesDeck`、`TABS`）；`src/client/app/use-workbench.js:14,1424` 把 `LibrariesPage` 换成 `LibrariesDeck` 并补 `onSettings`/`onReload`；`src/client/app/panes/shelf.js` 在 `librariesView` 时不再画页头与面包屑；`src/client/app/theme.js` 末尾追加 `.md-deck*` 样式块；`src/client/shared/locale.js` zh/en 各加 11 个 `deck*` 键。
- 原因：用户要书库页做成两页放映——01 书库（已有书库 / 添加书库，两卡叠放，空库时只留建库），02 各种功能（五片斜块，点/扫过换右侧说明：整本拆分、导入、示例书、环境、说明书），底部一条可点的翻页条。
- 契约：路由 / 存储键 / schema / 事件名均未动；locale 只增键，`scripts/arch-snapshot.mjs --write` 已重写快照（zh=1499 en=1499）。`LibrariesPage` 保留未删（`PixelWhale` 改为具名导出供 deck 复用）。
- 行为：deck 自己持有「第几页 / 哪张卡在前 / 哪片斜块」三个纯视图状态；所有库操作仍走 `props.on*`（切换、进入、移除带二次确认、打开目录、添加、选目录、拆分、导入、示例、环境）。方向键上下翻页，输入框聚焦时不劫持。
- 验证：`node scripts/build-client.mjs --out client.js` → 0（2383.7 KB）；`node test/client-build.test.mjs` → 0（16）；`client-modules` → 0（9）；`hook-bindings` → 0（33）；`scripts/arch-snapshot.mjs` → 0；`check-routes` → 0；`check-keys` → 0；`check-deps` → 0；`node --check` 四个改动文件 → 0。
- 视觉自检：`.dsh-scratch/deck-gallery/` 用真组件 + 真 CSS + 假 token 出图（1600×1000 / 1280×800 / 空库）。
- 未覆盖（需用户手检）：真机未重启验证（客户端改动不热更）；斜块在 1040 内容宽下比样章窄（每片约 104px），要样章那种大斜块得让第二页满幅出血，是否做待定；面板滚动、鲸鱼漂移、翻页 340ms、入场 stagger 都只在静态图里校过版式。
- 风险：书库页现在没有页头（标题由 deck 画，设置/刷新收到 deck 右上）；`librariesView` 的页头/面包屑被隐藏，只影响这一屏。
- CHANGELOG 草稿：书库页换成两页翻页式首页：第一页选库或建库，第二页是功能面板与说明书；底部一条可点的翻页条，鲸鱼在底下慢慢游。

## T-20261213-79 · 「点生成笔记不会生成、一直是空、完全静默」的根因修复

- 用户可感知（三处，都是同一个症状的不同入口）：①**扫描章点「生成本章笔记」不再只给一句空话**——笔记页直接写明为什么不能生成、OCR 识别了多少页、哪几页没识别完整（例：「已识别 49 页，覆盖率 100%；其中第 39 页（共 1 页）没能完整识别」），并说明识别可用后这页会先出骨架、再按节生成；②**从没进过聊天的章点「生成本章笔记」现在出整章骨架**（节、条目、页码、未写的标「待写」），每节标题右侧的「生成本节」可点，不再是「本章还没有笔记卡片。」＋没有按钮；③**已有笔记的章再点「生成本章笔记」会真的重新生成**，以前是页面显示「生成完成」、卡片没变、日志里也没有新的任务。
- 入口：`src/host/routes/notes.js`（`GET /pdfdesk/note-html`：地址空间先 `readNotePreviewSource` 建内存记录、拒绝或抛错才回落 `readSource`；新增 `ocrGateReport` 读 sidecar 的 `quality.coverage`/`needsReview` 与 `unavailableNoteMarkdown` 渲染说明页；只在投影结果恰为 `EMPTY_NOTE_MARKDOWN`、且 `readNotePreviewSource` 明确拒绝时才替换，有卡片的章一个字不动）；`src/client/features/notes/task.js`（`startNoteTask`：整章路径与分节路径统一走「已 settle 就先 `listNoteTask` 探一次」，只有 Host 仍报 waiting/running 才 join，done/failed/cancelled/未知才重新 POST；`active.pending !== null` 时仍共享在飞的那一个 POST）；`client.js` 重建 2,446,622 B（2,389.3 KB）。测试：`test/note-html.test.mjs`（新增 c06 有 `text.md` 无解析记录的章、c07 无文本的章、c08 扫描章带 `needsReview:[3]` 的 OCR sidecar；10 条断言）、`test/note-task-client.test.mjs`（整章重按、整章在跑时 join、旧「settled 直接 join」断言改为「Host 说不清的 settled 才重发」）、`test/note-live-tab.test.mjs`（store 的「同章再按」改为活任务才 join）。
- 原因（先复现后定位；用插件自己的 `~/.dsh/pdfdesk/state.json` 定位到用户当时那一章 `袁荣常微分方程 / c05`，`reader.updatedAt` 比本会话开始早 1 分钟）：
  1. **`note-html` 的地址空间只来自 P4b 按需写出的派生文件** `.pdfdesk/source/<书>/<章>.json`。T-76 让「生成本章笔记」在笔记本没有卡片时**不再跑模型**、只打开笔记页，那页的「生成本节」按钮就成了未写章唯一的生成入口；而书库里 28 个有 `text.md` 的章有 19 个没有该记录，它们的笔记页全部塌成 `EMPTY_NOTE_MARKDOWN`（17 字节）→ 没骨架、没按钮。其中 5 个章（Serre表示论 c04/c05、Visual group theory c02、基础物理下 c23、概率论 c07）按内存记录能立刻出 3/9/3/16/38 节。
  2. **那一章恰好是「OCR 过了但差一页」**：`text.md` 49 页全是「（本页无文本，可能是扫描页）」，`ocr.json` 是 `coverage: 1, needsReview: [39]`。入口前置门只看 `ocr.state === 'done'`（sidecar 在不在），所以按钮**可点**；点下去 `startNoteTaskIfWritten` 读到笔记本没卡 → 返回 `''`、**一个 POST 都不发**；Host 那句「需要先完成 OCR，且识别质量可用（覆盖率 ≥80% 且没有待复核页）」因此永远没机会出现——页面只剩「本章还没有笔记卡片。」。这就是「完全静默」。
  3. **整章按钮的 blind join**（独立复现）：`startNoteTask` 在 `section === ''` 时直接返回记住的 `taskId`，从不问 Host。于是任何跑完过一次的章再按「生成本章笔记」，拿到的是那个已 done 的旧任务 id，界面按旧任务的卡片显示「生成完成」——什么都没重新生成，也没有任何提示。分节路径早就加了探针，整章路径一直没加。
- 行为：`note-html` 仍然是 200、仍然不写任何文件（新断言钉住 c06/c08 渲染后 `<书>/c06.json`、`c08.json` 仍不存在）、有卡片的章输出逐字不变；`note-preview`、`note-task`、`note-cards`、投影与渲染器一行未动。整章按钮的探针只在「host 说已结束」时多发一次 POST；仍按 `book|code` 单飞，不会因为连点起两个任务。
- 契约：路由 / 端点 / locale 键 / localStorage / 事件名 / notebook 与 source schema 全无变化；`arch-snapshot` 零 diff（`124/2/1499/1499/53/103`）。文案只在 Host 渲染的笔记页里（不进 locale）；用户可见的新句子见上。
- 验证（仓库根目录，exit 0）：`node --check src/host/routes/notes.js`、`node --check client.js`；`node test/note-html.test.mjs` → **97/97**（原 87 + 新 10）；`node test/note-task-client.test.mjs` → **202**；`node test/note-live-tab.test.mjs` → **125**；`node scripts/build-client.mjs --out client.js` → 0（2,446,622 B）；`node test/client-build.test.mjs` → 0（16）；`node scripts/arch-snapshot.mjs` → 0；`node scripts/check-routes.mjs` → 0；全套 **149/149 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**。真实数据只读核对：`.dsh-scratch/note-empty-repro/probe-route-real.mjs` 用真 route 渲染 袁荣常微分方程/c05，页面为「这一章还不能生成笔记：这是扫描章…OCR 现状：已识别 49 页，覆盖率 100%。其中第 39 页（共 1 页）没能完整识别…」；其余 probe 见同目录。
- 风险 / 未覆盖：①**未真机点过**（沙箱起不了 Chromium/CUA）；Host 与 `client.js` 都改了，**用户需重启插件实例**再验：扫描章出说明页、未写过笔记的文本章出骨架且「生成本节」真的起任务、已写完的章再按「生成本章笔记」真的重跑；②说明页只说「哪一页要重新识别」，因为产品目前**没有逐页复核/修补 OCR 的界面**（`needsReview` 由 `ocr.js` 写 `finish_reason !== 'stop'`），重跑 OCR 的入口仍是「新建前缀与 OCR」；文案里没有指路，怕指错；③入口前置门仍比 Host 宽（`ocr.state === 'done'` ≠ 质量过门），本次没动它——它需要 `chapter-prefix` 暴露质量字段（受保护响应形状），要改先出计划；④分节「生成本节」在另一节正在生成时仍会 join 那一节的任务（同一缺陷的孪生面，`book|code` 单槽、store 不带 section），本次只修了整章 blind join；⑤说明页对「有落盘解析记录、但正文读不出地址」的章不触发（那种章仍有骨架）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：笔记生成不再「点了没反应」——扫描件会直接告诉你 OCR 识别了多少页、哪几页没识别完整；没写过笔记的章点一下就出整章骨架，每节旁边都能单独生成；已经写完的章再点「生成本章笔记」会真的重新生成（以前只是页面说完成了）。

## T-20261213-80 · 笔记链路剩余三处「点了等于没点」：预览页的分节按钮 / 空章的「重建」/ 失败后的「重试」

- 用户可感知：①生成过程中那张实时预览页**不再带「生成本节」按钮**——那些按钮点下去只会挂到正在跑的那一节上、界面却显示「正在生成」，让人以为刚点的那一节在写；要按节生成，等这一轮结束在笔记页上点。②一章**还没有任何卡片时，页脚的「重建」圆圈不再出现**（它点下去只是把页面重读一遍，什么都不生成）；有卡片时照旧。③**生成失败后点「重试」会真的重发那一次请求**（原来是把错误行擦掉然后把请求换成「有卡片才生成」的判定，于是空章上一按就什么都不发生）；而且重试的是**同一范围**——那一节失败就重试那一节，不再悄悄变成重跑整章。
- 入口：`src/host/routes/notes.js`（`note-preview` 的 `sectionActions: []`，附原因注释）；`src/client/features/notes/panel.js`（`NoteNotebookActions` 新增可选 `hasCards`：显式 `false` 时整个「重建」不渲染，未传时保持原样——浮层面板的「重建」发的是真请求，不受影响）；`src/client/features/notes/task-store.js`（记录新增 `section`，快照一并带出）；`src/client/features/notes/view.js`（saved 模式下读一次 `GET notebook` 决定 `hasCards`（读失败按「有卡片」处理，宁可多给一个按钮也不误删）；`retry()` 先判断「失败的是一次启动」或「失败的是一次运行」，两种情况都用 `record.section` 原样重发）；`client.js` 重建 2,447,398 B（2,390.9 KB）。
- 原因（只读审计 + 复现）：①预览页由 `note-preview` 渲染，而它和整页一样传了 `sectionActions`；预览页只在有任务跑的时候上屏，此时点任何一节都只会 join 在飞的那个任务（Host 每章单飞），界面照样说「正在生成」。②saved 模式下「重建」走 `startNoteTaskIfWritten`，空笔记本返回 `''` → 只 `reread()`，没有任何提示。③失败记录是 `{taskId:'', error}`，`noteStageMode` 判成 `saved`；`retry()` 先 `clearNoteTask` 把错误行清掉，再走 saved 分支 → 空章同样返回 `''` → 什么都不发生，错误行也没了。
- 行为：三处都只影响「本来要发生什么都没发生」的路径；正常生成、停止、整理/删除、浮层 N2c 面板、`note-task`/`notebook` 路由与所有存储 schema 未动。saved 模式每次挂载多一次 `GET notebook`（与入口按钮按一次的成本相同，`shared/api.js` 会与并发同 URL 合并）。
- 契约：路由 / 端点 / locale 键 / localStorage / 事件名 / schema 全无变化；`arch-snapshot` 零 diff（`124/2/1499/1499/53/103`）。
- 验证（仓库根目录，exit 0）：`node --check` 3 个客户端文件 + `client.js`；`node test/note-view.test.mjs` → 109；`node test/note-live-tab.test.mjs` → **129**（+4：记录带 section、失败记录带 section、整章记录无 section、`retry` 原样重发）；`node test/note-task-client.test.mjs` → **205**（+3：空章无重建圆圈 / 未读过笔记本仍有 / 已写章仍有）；`node test/note-preview.test.mjs` → **44**（+1：预览页无 `generate-section`）；`node test/note-html.test.mjs` → 97；`node scripts/build-client.mjs --out client.js` → 0；`client-build` 0（16）；`arch-snapshot` 0；`check-routes` 0；全套 **149/149 FILES, FAILED 0**；T1/T2 0/0。
- 风险 / 未覆盖：①未真机（三处都要重启实例后手点：生成中看预览页没有分节按钮、空章页脚只有两个圆圈、失败后点重试会重新转圈）；②分节按钮消失后，若读者恰好在预览页想换一节，只有等这一轮结束——没有「排队下一节」；③`saved` 模式多的一次 `GET notebook` 未做跨视图缓存，章很多时是每开一次读一次（与入口按钮同量级）；④cancelled 后中间区域可能短暂空白的组合与「poll 一次失败就停」两个更边缘的静默点本轮没动。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：笔记生成中的预览页不再显示「生成本节」（那会儿点它只会挂到正在跑的任务上）；没写过笔记的章页脚不再出现「重建」；生成失败后点「重试」会真的重发那一节或整章，不再把错误擦掉、什么都不做。

## T-20261213-81 · 「只重新识别不合格的那几页」（补漏，不整章重做）

- 用户可感知：扫描章的笔记页现在直接给一枚「重新识别第 39 页」（多页时「重新识别这 N 页」）按钮——点它只把这几页发给 OCR，识别完成后整页换成该章的骨架，每节旁边的「生成本节」就可用；**不会**整章重跑、也不影响已经识别好的其它页（那些页的正文一个字都不变）。
- 入口：`src/host/ocr.js`（`start()` 新增可选 `onlyPages`：加载现有 sidecar → 把这些页按连续段切片各发一次请求 → `mergeOcrPages` 原地替换这几页、重算 `coverage`/`needsReview`、`cost` 只算本次真正发出的页 → 原子写；无 sidecar 一律拒绝 `no-sidecar` 而不是退化成整章；新增 `ocrPageEntry`/`pagesOfBody`/`fullRuns`/`pageRuns`/`normalizeOnlyPages`）；`src/host/routes/ocr.js`（`start` 透传 `onlyPages`，`estimateCny` 按页数算，`bad-pages` → 400、`no-sidecar` → 409）；`src/host/html-render.js`（新增可选 `pageAction`：一枚 `data-pdfdesk-action`+`data-pdfdesk-pages` 的按钮，只在 `bridge` 上时出现，打印隐藏；桥脚本把 `data-pdfdesk-pages` 带进消息，页面动作可以没有地址）；`src/host/routes/notes.js`（说明页把 sidecar 的 `needsReview` 变成这枚按钮）；`src/client/features/workspace/address-bridge.js`（`re-ocr` 进 pane 动作白名单；无地址但有合法页码串的动作也接受，消息新增 `pages` 字段）；`src/client/app/panes/reader.js`（POST `chapter-ocr` `{onlyPages, force}` → 轮询 `status` → 落定后丢 `note-html` 缓存重读）；`src/host/note-task.js`（**分节门改了判定对象**：`no-sections` 现在用本次运行解析出的 source 判定，而不是只读落盘记录——否则重新识别成功后「生成本节」还会被「还没有节索引」挡住；分节运行因此会写一次派生索引，与整章运行一直做的事相同）。`client.js` 重建 2,451,623 B（2,393.2 KB）。
- 原因：用户 2026-12-13 23:5x 拍板——「确实可以加上，只把不合格的识别掉就可以了，算是补漏，不要全部重新来」。当时那一章（袁荣常微分方程 c05）OCR 覆盖率 100%、只有第 39 页 `finish_reason !== 'stop'`，按 N2 质量门整章不可用；而产品没有任何逐页重试入口，唯一出路是整章重识别（49 页，付费且没必要）。
- 行为：只重识别点名的页；相邻页合并成一批（≤10 页/请求），不相邻的分开发。合并时其它页对象逐字保留，顺序不变；`quality.coverage` 以本章页数为分母，`needsReview` 由合并后的 `finish` 重算（第 39 页成功后即为空），`cost.pages`/`cny` 只算本次页数。拒绝：页码不是 1..本章页数（`bad-pages`，400）、没有 sidecar（`no-sidecar`，409）、空数组（`bad-pages`，不当作「全部」）。
- 契约：`/pdfdesk/chapter-ocr` 的 `start` **只增一个可选字段** `onlyPages`（不传＝整章，旧行为逐字不变）；`pdfdesk:act` 消息**只增一个可选字段** `pages`（**只增一个动作值** `re-ocr`）；`note-html` 的 `pageAction` 是渲染器的可选参数，不传时输出逐字节不变。**arch 快照按工具提示重写**：`clientEndpoints` 103 → **104**（新增 `chapter-ocr`——`reader.js` 现在直接请求它；该路由本身早已存在，路由数未变，仍 124）。无 locale 新键（按钮文案由 Host 页面带）。
- 验证（仓库根目录，exit 0）：`node --check` 改动文件 + `client.js`；`node test/ocr.test.mjs` → **55**（+12：只切点名的页 / 保留其它页 / 重算 needsReview 与 coverage / 只计本次页数 / 无 sidecar 拒绝 / 越界与空数组拒绝 / 不被缓存命中）；`node test/ocr-route.test.mjs` → **24**（+4：估价按页、只计一页、越界 400、无 sidecar 409）；`node test/html-render.test.mjs` → **340**（+4：按钮属性与文案、无桥不放按钮、非法描述符丢弃、打印隐藏）；`node test/note-html.test.mjs` → **99**（+2：说明页带按钮与页码；无 OCR 页码的说明页不带按钮）；`node test/act-bridge.test.mjs` → **42**（+3：无地址带页码的 `re-ocr`、非法页码串拒绝、永不成聊天回合）；`node test/workspace-split.test.mjs` → **290**（+1：reader 侧只发点名页、轮询、刷新）；`node test/note-task.test.mjs` → **164**（分节门改用解析后的 source：有节的章会自己建索引并 202，无节的章仍 409）；`node test/routes-notes.test.mjs` → **78**；`node scripts/build-client.mjs --out client.js` → 0；`client-build` 0（16）；`arch-snapshot` 0（`124/2/1499/1499/53/**104**`，已 `--write`）；`check-routes` 0（32 文件/36 context 名）；全套 **149/149 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**。
- 风险 / 未覆盖：①**未真机**（沙箱起不了 Chromium/CUA），需重启实例后点一遍：c05 笔记页出现「重新识别第 39 页」→ 点 → 进度 → 页面变骨架 → 「生成本节」能起任务；②这枚按钮只在**说明页**（OCR 不可用的章）出现，别处没有入口（用户定的位置）；③重识别按页计费（¥1.5/1000 页），失败重试会再计费——批量上限 260 页/次、按钮上只带 `needsReview` 的页；④同一章同一时刻只允许一个 OCR 任务（既有单飞：运行中再点会返回同一个 job，不会排队）；⑤sidecar 若有第 N 页缺失（老数据），合并只补不删，`coverage` 按本章页数算，可能仍小于 1；⑥分节门的行为变化意味着「第一次按节生成」会写一次派生索引文件（与整章运行一贯的写盘相同，不是新文件类型）。
- 回退：单 commit `git revert`（含 `client.js` 重建与快照还原）。
- **CHANGELOG 草稿**：扫描章如果只是某几页没识别完整，笔记页上会直接给一个「重新识别第 N 页」，点它只重做那几页（按页计费），完成这一章就能生成笔记——不用整章重跑。

## T-20261213-82 · 笔记页把一节列成好几个（页眉当成了新节）＋ OCR 按钮点下去要变灰

- 用户可感知：①笔记页的节不再重复——此前一章 6 节会列成 28 节（`§5.1` 出现 6 次、`§5.3` 6 次、还有个 `§5.1.1` 子标题，标题尾巴还带印刷页码），点哪个都会把同一批页再生成一遍；现在就是书上的 6 节，标题干净（`§5.4 解的延伸`，不是「解的延伸 193」）。②笔记说明页上那枚「重新识别第 39 页」**点一下立刻变灰、不能再点**，同时阅读器给一行提示「正在进行 OCR…」；识别完页面自动换成骨架，失败/被拒时页面会重新读一次，按钮回到可点。
- 入口：`src/host/chapter-source.js`（`PARSER_VERSION` **3 → 4**；新增 `isRepeatedSection`（同一个印刷编号＝同一节，页眉重复不再新建节）、`isDeeperThanSections`（`5.1.1` 这类更深编号是节内小标题，语句归上一节；章内第一节的层级决定「节」的层级，整本三级编号的书不受影响）、`stripPageTail`（去掉页眉尾巴上的印刷页码 `… 193` / `… 第 193 页`）；`startSection` 里的标题改用去尾版本）；`src/host/note-task.js`（两处「复用落盘记录」增加 `parserVersion === PARSER_VERSION`：旧解析器写的记录地址空间不同，必须重建，否则页面永远显示旧的 28 节）；`src/host/html-render.js`（固定桥：点击后 `disabled=true` + `data-pdfdesk-busy` + `aria-busy`，并在 `BRIDGE_ACT_HEAL_MS` 60 秒后自愈；桥自己也忽略已禁用/已 busy 的按钮，防止二次计费；新增 CSS：灰化、`disabled` 下不改底色）；`src/client/app/panes/reader.js`（`re-ocr` 成功提示改成 `ocrPagesRunning`；识别失败/被拒时 `refresh()` 重新读页，让灰按钮复活）；`src/client/shared/locale.js`（新增 `ocrPagesRunning`：zh「正在进行 OCR…」/ en「Recognising pages…」）。`client.js` 重建 2,450,788 B（2,393.3 KB）。
- 原因（用户 2026-12-13 23:5x 截图 + 真数据复现）：`袁荣常微分方程/c05` 的 OCR 文本每页开头都有页眉 `5.1 Picard存在和唯一性定理`（有时带印刷页码 `… 167`），旧解析器把每一行页眉都当「新的一节」→ 6 节的章变成 28 节；`noteSectionRange` 又按「下节起始页 − 1」切窗口，于是每个伪节只管 1–2 页，但 `§5.1` 与 `§5.1.1` 的页码重叠 → 重复生成。修后同一章：节 28 → **6**，地址 144 → **124**（少的正好是 22 个伪节与 8 个没挂上定理的孤儿证明 id，多出 10 个正确挂到定理下的 `proof-*`/`step-*`）。
- 行为：同一个印刷编号只认第一次出现；更深编号不建节；节标题去掉页眉页码尾巴（纯数字标题不处理）。层级一旦由第一节确定，同级后续编号照常建节；整本三级编号的书（第一节即 `1.1.1`）不受影响。旧记录（`parserVersion < 4`）在笔记任务与笔记页两条读取路径上都会被重建；`chapter-source` 路由本来就按 `PARSER_VERSION` 判新旧。
- 契约：无路由 / 端点 / 存储 schema 变化；`pdfdesk:act` 消息形状不变（按钮状态是页内 DOM 变化）；**locale 只增 1 个键**（zh/en 各 1：`ocrPagesRunning`），`arch-snapshot` 按工具提示 `--write`：`124/2/**1500**/**1500**/53/104`。`PARSER_VERSION` 是数据侧版本号，属派生数据，不迁移旧文件（读取时自动重建）。
- 验证（仓库根目录，exit 0）：`node --check` 改动文件 + `client.js`；`node test/chapter-source.test.mjs` → **132**（+5：页眉重复不是新节 / 首次标题优先 / 页码不进标题 / 子标题归上一节 / 页眉页的语句仍入索引；并把 `parserVersion` 的三处 pin 从 3 改 4）；`node test/note-task.test.mjs` → **166**（+2：旧解析代记录开始任务时被重建、重建后带当前版本；夹具新增 c18 以免碰其它章的「无笔记本」断言）；`node test/html-render.test.mjs` → **344**（+4：页码带进消息且无地址 / 按下即灰 + aria-busy / 灰按钮不再上报 / 自愈恢复）；`node test/note-html.test.mjs` → 99；`note-preview` 44；`note-task-client` 205；`note-live-tab` 129；`note-view` 109；`act-bridge` 42；`workspace-split` 290；`routes-notes` 78；`ocr` 55；`ocr-route` 24；`node scripts/build-client.mjs --out client.js` → 0；`client-build` 0（16）；`arch-snapshot` 0；`check-routes` 0；全套 **149/149 FILES, FAILED 0**；T1/T2 **0/0**。真数据核对：`袁荣常微分方程/c05` 修前 28 节 / 144 地址、修后 6 节 / 124 地址，笔记页 6 枚「生成本节」、目录每条只列一次（脚本见 `.dsh-scratch/note-empty-repro/probe-sections.mjs`、`probe-address-diff.mjs`、`probe-route-real.mjs`）。**全库扫一遍**（`probe-section-sweep.mjs`，7 个有解析记录的章）：只有 c05 变了；`Serre表示论/c03` 显示 `text → ocr` 的 provider 切换（与本节无关，见风险③），其余逐字不变。
- 风险 / 未覆盖：①**未真机**（沙箱起不了 Chromium/CUA），需重启实例后看：那一章笔记页只剩 6 节、点节只生成一次、说明页按钮按下即灰且提示出现；②旧解析器写下的记录会在第一次读取时重建（一次性成本，每章一次；书库大时首次打开某章会略慢）；③若某本书真的在同一章里把同一个印刷编号印了两次（分两部分），现在会合并成一节——可接受但确实是行为变化；④真书库里没有任何卡片落在伪节地址上（已扫 `.pdfdesk/notebook`：0 张），所以无需迁移；⑤按钮灰化是**页内**状态，只有页面重新渲染才会复位（成功/失败都会重读，另有 60 秒自愈），浏览器整页刷新同理；⑥**地址随 provider 漂移**（既有行为，非本片引入）：一章的 OCR 侧文件变得可用后，页面按 OCR 源渲染（T-79 起页面与任务同源），旧记录里按文字层写的卡片可能因编号不同（实测 `Serre表示论/c03`：`thm-thm-10` → `thm-thm-10xx`）落到页面底部的**未归类**——内容不丢、可点开，但要按新地址重现就得重生成那一节。
- 回退：单 commit `git revert`（`PARSER_VERSION` 退回 3 会让旧记录重新被复用，但解析器代码也一起回退，语义一致；含 `client.js` 重建与快照还原）。
- **CHANGELOG 草稿**：笔记页不再把每页页眉当成新的一节（那一章从 28 节回到 6 节，同一节不会再被生成好几遍）；扫描章的「重新识别第 N 页」点一下就变灰并提示「正在进行 OCR…」，识别完成页面自动更新。

## T-20261213-83 · §5.2 在笔记里不见了（书里印成 `*§5.2`，且首个出现是页眉）

- 用户可感知：`袁荣常微分方程` 第五章的笔记页现在有 **§5.2 Peano 存在性定理的证明**（第 13–18 页，其 `习题二 / 定义 5.4 / 定理 5.6 / Ascoli-Arzelá 定理 / 引理 5.1–5.2` 都在这一节下），不再被并进 §5.1、也不再整节消失；该章笔记页的「生成本节」从 6 枚变 **7 枚**。
- 入口：`src/host/chapter-source.js`（`PARSER_VERSION` **4 → 5**；新增 `STARRED_SECTION`（`*§5.2 …` 的选读星号，只在 `§` 前剥，`*3. 证明推论 5.2.` 这类习题条目不动）、`collectMarkedSections`（预扫全章：哪些编号有 `#`/`##`/`###` 标记的真标题）、`cleanSectionNumber`；`parseLine` 的两条分节分支新增「裸行若其编号有标记真标题 → 它是页眉，直接丢弃」；`parseLines` 预扫后把集合放进 `state.markedSections`）。
- 原因（用户 2026-12-14 00:0x 反馈「5.2节丢失了…笔记里」）：该章 §5.2 的标题印成 `*§5.2 Peano存在性定理的证明`——带一个选读星号，旧正则要求行首是 `§` 或数字，整节对解析器不可见。补上星号后暴露出第二个坑：**page 13 的页眉先出现**（`*§5.2 …` 在页首，紧跟页码 `177`），而这一页还承载着 `习题 5.1` 的第 9、10 题；若在页眉处开节，那两题会被甩到新节里并被丢掉（实测丢 2 条语句、地址 124→123）。所以真标题（`### *§5.2 …`，同行页码 13）才是起点，与页眉同页、窗口不变。
- 行为：带星号的 `§` 标题正常开节、标题不含星号；同一编号若章内存在标记真标题，则所有裸行（页眉）一律丢弃，不再切分上一节的尾巴；整本只有裸标题的章（如 `Serre表示论`）行为不变。真数据核对：本节修复后该章 **7 节**（章首 + 5.1/5.2/5.3/5.4/5.5/5.6），语句 89 → **90**（多出的是被页眉吞掉的 `习题 5.1` 第 7 题），地址 123 → **125**。
- 契约：无路由 / 端点 / locale / 存储 schema 变化；`arch-snapshot` 零 diff（`124/2/1500/1500/53/104`）；`PARSER_VERSION` 是派生数据版本，旧记录（v3/v4）在笔记任务与笔记页读取路径上都会重建。
- 验证（仓库根目录，exit 0）：`node --check src/host/chapter-source.js`；`node test/chapter-source.test.mjs` → **137**（+5：星号节开节 / 星号不进标题 / 页眉不切断上一节尾巴 / 星号习题条目不是节 / 无标记时裸星号行仍开节；`parserVersion` pin 4→5）；全套 **149/149 FILES, FAILED 0**；T1/T2 **0/0**；`arch-snapshot` 0；`check-routes` 0；`client-build` 0（16）。真数据核对脚本：`.dsh-scratch/note-empty-repro/probe-sections.mjs`、`probe-route-real.mjs`（页内 7 枚「生成本节」、目录含 `§5.2 Peano 存在性定理的证明`）。
- 风险 / 未覆盖：①**未真机**（沙箱起不了 Chromium/CUA），需重启实例后重开该章笔记页看 7 节与 §5.2 的内容；②规则依赖「章内存在带 `#` 的真标题」这一事实；若某本书的页眉带 `#`（极罕见）会被当成真标题；③裸标题且无标记的章不受影响，但同一编号前后写法不同（一处 `§5.2`、一处 `5.2`）时，只有标记那处开节；④星号本身（选读含义）不进入标题，也不进笔记文案。
- 回退：单 commit `git revert`（`PARSER_VERSION` 随之回退；旧记录重新按旧规则重建）。
- **CHANGELOG 草稿**：笔记页补回书里印成「\*§5.2」这类带星号的节（那一章的 §5.2 Peano 存在性定理的证明回到了目录里），页眉也不再切断上一节末尾的习题。

## T-20261213-84 · 生成失败：三行 JSON 被一行坏引号带走；中文键名让整块变空

- 用户可感知：同一批 123 行卡片不再因为 3 行写坏而整批作废——那 3 行里模型把中文引号写成了 ASCII `"`（`解只是"消失"而非…`、`作"屏障"`、`局部"拉直"`），现在会被自动补上转义并按原样保留文字；另有 14 行把 `fields` 的键写成了 `设置/解法/结论`（契约只认 `condition/conclusion/…`），这些值不再被丢掉、也不会让整块变空，而是并成卡片正文（`**设置**：…` 的形式照常显示）。这一批原本「解析 120 张、接受 0 张、写入 0 张」的失败，按真日志回放现在是 **123 张、0 错误、校验通过**。
- 入口：`src/host/note-cards.js`（新增 `escapeStrayQuotes`：拿 `JSON.parse` 报的偏移反复转义「最后一个未转义引号」并只在其真的能解析时采纳，`strayQuoteAt` 找那个引号；与既有的 `dropUnmatchedClosers` 串在一条修复链上，失败仍走 `invalid-json`/`truncated`；新增 `salvageFields`：`fields` 里**契约不认识**的键（`name` 与白名单键除外、`qa` 块完全不做）在没有正文时按 `**键**：值` 并进 `text`，超过 `text` 上限即截断）；`src/host/note-task.js` 的生成契约两处：`example` 的 `guide-card` 明确写 **英文键名** `condition/conclusion/trigger/example` 并点名不要用「设置/解法/结论」这类中文键；数学写法段加一句「正文里要引号时用「」或『』，不要写 ASCII 双引号（必须转义成 \"）」。
- 原因（用户 2026-12-14 00:1x 反馈「生成失败…第 78/91/97 行不是合法 JSON，第2节的没有恢复」，取自 `~/.dsh/pdfdesk/note-tasks/note-04f9a835…json`）：`cards.parsed=120`、`accepted=0`、`error=bad-jsonl`。逐行看：第 78/91/97 行在字符串里用了 ASCII 双引号做中文引号 → 解析器提前闭合字符串 → 整行 invalid。修好引号后回放又暴露第二层：14 行 `guide-card` 的 `fields` 键是 `设置/解法/结论`，`readField` 只认白名单键 → 全部被丢弃 → `empty-block` → 仍然整批作废。两层都属「模型写了一张卡，只是信封坏了」，与既有的「多一个闭括号就修」是同一类，所以按同一原则修：能确定是同一张卡就修，不能就不动。
- 行为：引号修复是**迭代 + 自校验**（最多 40 轮，每次只转义解析错误位置之前最后一个未转义引号，解析通过才采纳），修过的行带 `repaired: true`；真正坏的行（缺闭括号、被截断）仍报 `invalid-json`/`truncated`，不改「宁可整批失败也不悄悄丢卡」的旧口径。字段抢救只发生在**指南族**（guide-card / guide-derivation / guide-gap / exercise）且该块既无 `text` 也无契约字段时；`name` 与白名单键不参与（所以「只写名字」的卡仍是空块），`qa` 块完全不动（吸收路径的 400 保持）。
- 契约：无路由 / 端点 / locale / 存储 schema 变化；卡片 JSONL 的**向外**约定不变（仍只认 `address`+`blocks`+白名单字段），新增的只是对坏信封的两条修复路径。`arch-snapshot` 零 diff（`124/2/1500/1500/53/104`）。
- 验证（仓库根目录，exit 0）：`node --check src/host/note-cards.js`、`note-task.js`；`node test/note-cards.test.mjs` → **241**（+9：引号修复被采纳/不算错误/带 repaired/保留原文字/混在一批里不连坐/无可修仍失败/中文键名不成空块/值与键都进正文/空块仍空）；`node test/note-task.test.mjs` → **167**（+1：引号规则写进契约；`example` 键名断言改成英文键名 + 明确禁用中文键）；`node test/note-absorb.test.mjs` → **56**（有 qa 块的 400 仍钉住）；全套 **149/149 FILES, FAILED 0**；T1/T2 **0/0**；`arch-snapshot` 0；`check-routes` 0；`client-build` 0（16）。真日志回放：`.dsh-scratch/note-empty-repro/probe-bad-lines.mjs`（诊断 3 行）＋同一批 `parseNoteJsonl`/`validateNoteCards` 结果 123/0/通过。
- 风险 / 未覆盖：①**未真机重跑这一节**——重启后需要在 §5.2 / §5.4 / §5.5 上再点一次「生成本节」，看是否一次写成功；②引号修复对「模型明明想结束字符串」的极端写法（引号后紧跟 `,`）可能把结构引号也转义，但只在原行解析失败时才尝试、且以「能解析成卡片信封」为采纳条件，最坏情况退回原来的 `invalid-json`；③字段抢救把未知键并进正文，页面上是 `**设置**：…` 这样的加粗标签，不是原来的字段行样式；④`qa` 块不抢救，吸收路径仍要求白名单字段。
- 回退：单 commit `git revert`（纯校验/提示词，无数据迁移；已写坏的批次需要重跑）。
- **CHANGELOG 草稿**：模型偶尔把引号或字段名写错不再让整章生成作废——写坏引号的行会被自动修好并保留原话，字段名用了中文的卡片会把内容并成正文照常显示；真正的半截回答仍然报错，不会悄悄丢卡。

## T-20261214-85 · 砍掉「推导/习题」块；callout 按类型分色

- 用户可感知：①笔记页不再出现「推导」与「解」这两类 callout——定理下面没有「按例子的证明」，习题地址也不再出卡；习题只以「习题一」这一行产物超链出现（由习题会话生成，点开是产物页）。新生成的章节从源头就不写它们，已有笔记本里的也清掉了。②callout 按类型分色：定理系（定理/引理/推论/命题/公理）蓝、定义灰、例绿、**说明改成琥珀**（以前和定义同为灰）、问题（缺口/答疑）紫；**待写行也带各自类型的一道淡色左栏**，一页「待写」也能一眼分出定理与定义。
- 入口：`src/host/note-task.js`（提示词只留 `guide-card` 与 `guide-gap`，删掉「一次完整推导」「习题写解题思路」「练习结果摘要」三条要求，并把「不要输出 qa、guide-derivation、exercise」写进契约；地址索引跳过 `entry.kind === 'exercise'`，习题地址不再给模型；写入时 `NOTE_TASK_BLOCK_TYPES` 只放行 guide-card/guide-gap，模型就算写了推导/习题也进不了笔记本）；`src/host/note-projection.js`（`RETIRED_TYPES`：这两类块一律不渲染；只装了退休块、没有活块的卡当成「没有卡」——不再留下空行；习题条目在自己的索引里也不出「待写」行，只有产物组成的「习题一」行）；`src/host/stores/notebook.js`（新增 `RETIRED_BLOCK_TYPES` 与 `stripRetiredBlocks`：删退休块、删因此变空的卡、连带删指向它们的 prune 记录，其余字段原样；`options.dropAddress` 可整卡删除，清理脚本用它删掉写在习题地址上的卡）；`scripts/strip-note-derivations.mjs`（一次性清理：默认试跑，`--write` 才写；先备份成 `<code>.json.bak-<时间戳>` 再走 `writeNotebook` 原子替换）。`src/host/html-render.js`（`--co-ink` 自定义属性统一「标题文字 + 左栏」两处颜色；说明/旁注/来源/未知从灰改琥珀；深色版把 remark 一族挪进 amber；待写行的左栏用 `color-mix(--co-ink 70%, 边框)`）。**cleanup 已在真实书库执行**：5 个笔记本文件、删 108 块与 58 张因此变空的卡（备份 `*.json.bak-2026-12-13T16-25-07-822Z` 就在原文件旁）。
- 原因（用户 2026-12-14 00:2x：「还是一样的，多了很多『习题』的推导和定理的推导，这些部分全部砍掉，习题只在『习题一』这种超链卡中由习题会话生成产物」＋「callout 的颜色要根据类型不同做一些区分」）：真数据核对 `Serre表示论/c06` 一章就有 19 个「推导」callout 和 6 个「解」，`袁荣常微分方程/c05` 的 123 张卡里 58 张整张只有推导/习题块；颜色上定理/引理/推论/命题/证明共用同一种蓝，而待写行又被统一成灰栏，于是整页看着一片同色。
- 行为：`guide-derivation` / `exercise` 仍能被解析与校验（旧笔记本、在飞的回答都读得出来），但生成不写、写入丢弃、页面不印；习题只剩「习题一/二…」这一行（有产物时）并指向产物页。颜色只改笔记页/打印页的 `DOCUMENT_CSS`，客户端 `--pdf-*` 与 `.md-root` 一处未动；深色模式按族重算（说明→amber）。
- 契约：无路由 / 端点 / locale / 存储 schema 变化；`arch-snapshot` 零 diff（`124/2/1500/1500/53/104`）；`client.js` 未重建（纯 Host 改动）。数据面变化只有一次性清理（有备份、可回退），以及生成契约少了两类块。
- 验证（仓库根目录，exit 0）：`node --check` 三个 Host 文件与清理脚本；`node test/stores.test.mjs` → **139**（+5：清理删块/删卡/删 prune/保留读者 qa/幂等）；`node test/note-cards.test.mjs` → 241；`node test/note-task.test.mjs` → **166**（地址索引不再列习题地址、提示词不再要求推导/习题、写入丢弃推导、section/merge/replace 夹具改用 guide-gap）；`node test/note-projection.test.mjs` → **255**（推导/习题不渲染、只剩退休块的卡不留行、习题地址不出待写行、分组习题行不受影响）；`node test/html-render.test.mjs` → **347**（`--co-ink`、说明琥珀、待写行淡色类型栏、深色族调整）；全套 **149/149 FILES, FAILED 0**；T1/T2 **0/0**；`arch-snapshot` 0；`check-routes` 0；`client-build` 0（16）。真数据核对：清理后 `袁荣常微分方程/c05` 52 张卡（全 guide-card）、页面 7 节、无推导/解；`Serre表示论/c06` 19 张卡 + 2 个缺口。
- 风险 / 未覆盖：①**未真机看像素**（沙箱起不了 Chromium/CUA），颜色只做了 CSS 断言与类名核对，需重启实例后看一眼琥珀/紫/蓝三族是否分得开；②清理是**破坏性**的（按用户选择「顺手从笔记本里删掉」），已逐文件备份为 `*.json.bak-<时间戳>`，回退就是拷回去；③习题行只来自产物：某章没有「习题一」产物时，笔记页就完全不出现习题（这是用户要的，但与从前「每题一行」不同）；④`stripRetiredBlocks` 的 `dropAddress` 目前只由清理脚本使用（生成路径已经不会写习题地址）；⑤说明与「注意」现在同为琥珀系，靠文案与位置区分。
- 回退：单 commit `git revert`（代码与样式）；已清理的笔记本用备份回复。
- **CHANGELOG 草稿**：笔记里不再堆「推导」和每道习题的小卡片——定理只抄原文，习题统一在「习题一」那一行点开产物页；卡片按类型分色（定理蓝、定义灰、例绿、说明琥珀、答疑紫），待写行也带类型色的细边。

## T-20261214-86 · 例子降级成「一句话 + 默认折叠」，例子卡的绿加深一档

- 用户可感知：①笔记页的「例子」不再铺满一屏——只留一行标题（`例 5.2 迭代序列不收敛 · 第 9 页`），新生成的例子卡在标题后跟一句「这个例子如何体现这条定理/定义的应用」（如 `：用 $\phi_0=0$ 迭代，奇偶项在 $0$ 与 $x^2$ 之间跳，说明解唯一但迭代不收敛。`）；点开这一行才看得到书上原文，**条件 / 结论 / 触发 / 最小对象这四段字段一律不再上页**。②行摘要里不再出现 `$$` 失衡的残行——`袁荣常微分方程/c05` 的 `例 5.2` 原来印成 `研究初值问题 $$ y^{\prime}=2x-2\sqrt{y_{+}},\quad y(0)=0,;`，后半页被当公式吞掉；现在这一行是干净的一句话，原文整段（含 `$$ … $$` 独立式子）在折叠里逐行完整。③例子卡在笔记页上的绿加深一档（`#1d4d2b` 本色、左栏 3px、8% 淡底；深色页用 `#86efac`），和「定义」的灰在同一屏里一眼分得开；**习题页 / 打印页 / 产物页的样式一个字节未动**。
- 入口：`src/host/note-projection.js`（新增 `mathSpansOf` / `sentenceEndOf`：`firstSentenceOf` 改为数学感知，`$…$` / `$$…$$` / `\(…\)` / `\[…\]` 内部的终止符不算句子结束——真数据里断句的正是公式里的 `,\;`；新增 `unpairedDisplayStartOf` / `withoutUnpairedDisplay`：`skeletonLineOf` 的短句与 80 字截断两条路径都保证 `$$` 成对，源数据坏就从那个开符截断；新增 `isExampleEntry` / `isLegacyGuideCard` / `exampleSentenceOf` / `exampleCalloutMarkdown`，`entryCallouts` 的例子里不再调 `pushGuideRows`，可见一行 = `headlineOf(...)` + 新形状卡的 `fields.example`（经 `skeletonLineOf`），折叠体 = 卡的 `text` 否则 `source.record.statement`，`body` 非空才出 `> [!例子]-`）；`src/host/html-render.js`（`DOCUMENT_CSS`：亮/暗两块 palette 各加 `--note-co-example-ink`，新增 `.pdfdesk-note .pdfdesk-co--example:not(.pdfdesk-co--skeleton) > .pdfdesk-co-title` 一条，`待写` 行仍走原来的淡色类型栏）；`src/host/note-task.js`（生成契约：例子只写 `name` + `example`（一句话 ≤80 字），不写 condition/conclusion/trigger、不抄原文、不写 `text`；`guide-card 的 name/text（定理/定义）与 name/example（例）`）。
- 原因（用户 2026-12-14 00:4x：「例 5.2 迭代序列不收敛 · 第 9 页 … 这些例子降级为一句话解释如何应用定理，且默认折叠；现在的颜色对比度不够强，不显眼」＋本轮补充「现有的例子的内容都不要，改为一句话讲清例子是如何体现定理的应用的」）：用真卡复现（`.dsh-scratch/note-example-probe/probe.mjs`，夹具即交接 §2 的 `thm-ex-5.2` fields 与原文 statement）得到 `研究初值问题 $$ y^{\prime}=2x-2\sqrt{y_{+}},\quad y(0)=0,\;`，全文只有一个 `$$`。根因两层：①`skeletonLineOf` 的句子级截断在**整串**上找 `SENTENCE_END`，不跳过数学段——公式里的 `,\;` 的 `;` 就是句号；②`cutOutsideMath` 只保护 80 字截断、不保护句子边界，所以只补一层不够。同一张卡还带四字段，页面在行摘要之外又整块重复一遍（一屏都是字），绿色又是 `#34583a 55%` 混进正文色（近似灰绿）。
- 行为：例子条目 = 一行（标题 + 新形状卡的一句话）+ 折叠的原文；老形状卡（`condition`/`conclusion`/`trigger` 任一非空）**不给那一句**，其 `example` 字段（老口径的「最小对象」）也不再用——与用户拍板的「直接废弃所有老例子卡」一致，笔记本里的数据一个字节没动，要那句就重生成那一节。定理 / 定义 / 引理 / 习题 / 英文条目的行摘要与字段行行为不变（英语条目仍用 `conclusion` 当行）；`输出 callouts` 描述符、`anchorId`、`rendered`、`toc` 不变（仍是一个渲染出来的 callout 一个描述符）；精品视图里唯一 guide-card 被隐藏时，例子行与折叠原文仍在（原文不依赖卡）。
- 契约：无路由 / 端点 / locale / 事件 / 存储键 / schema 变化；`arch-snapshot` 零 diff（`124/2/1500/1500/53/104`）；`client.js` 未重建（纯 Host 改动，仍是 2,450,788 B）。数据面只读：没有迁移、没有删卡，改的只是投影与提示词；`> [!例子]- …：<一句话>` 是投影新产出的 Markdown 形状（渲染器早就支持任意类型的 `-` 折叠）。
- 验证（仓库根目录，exit 0）：`node --check` `note-projection.js` / `note-task.js` / `html-render.js` + `client.js` / `index.js`；`node test/note-projection.test.mjs` → **271**（原 255；+16：真夹具的冻结 Markdown、无字段行、老卡的「最小对象」不被当句子、descriptor/toc 不变、精品隐藏、定理行摘要不再印半条公式、短句整段保留、坏源截断、新形状卡的一句话、全文唯一折叠、定理条目的旧形状逐字不变）；`node test/note-html.test.mjs` → **104**（原 99；新增 c09 夹具：`<details class="…pdfdesk-co--example …pdfdesk-co--details"`、summary 带那句话、折叠体是原文与 `pdfdesk-math-block`、无字段行）；`node test/html-render.test.mjs` → **351**（原 347：两个 palette 的新 token、note 作用域规则与 `待写` 排除、artifact 页仍用旧 55% 混色、折起的例子是 summary 整句）；`node test/note-task.test.mjs` → 166（契约文案改成 name+example 口径）；`note-preview` 44 / `routes-notes` 78 / `note-task-client` 205 / `note-view` 109 / `note-cards` 241 / `note-absorb` 56 全 0；全套 **149/149 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**；`arch-snapshot` 0；`check-routes` 0；`client-build` 0（16）。真数据核对：`.dsh-scratch/note-example-probe/probe-real-after.mjs` 用真 route 渲染 `袁荣常微分方程/c05` → 200、14 个例子条目全是折叠的，`例 5.2` 的 summary 是 `例 5.2 迭代序列不收敛 · 第 9 页`（无 `$`）、折叠体逐行含 `研究初值问题` / `$$ … $$` / `记  $f(x,y)=…`，页面里不再有 `y(0)=0,\;` 残行；静态预览已导出到 `.dsh-scratch/note-example-probe/preview-c05.html`（1.28 MB，可直接开浏览器看，不必重启实例）。
- 风险 / 未覆盖：①**未真机看像素**（沙箱起不了 Chromium，CDP 端口 `9333` 起不来），颜色只做了 CSS 断言 + 真页面 HTML 导出，需重启插件实例后看一眼（浅色/深色两版）；②**老例子卡全部丢一句话**（用户拍板）：`c05` 的 52 张卡里 14 个例子现在只有标题 + 折叠原文，要那句就重生成该节；③例子折叠后**两枚动作按钮在 `<details>` 内部**（`renderBlockquoteOpen` 把它们放在 `</summary>` 之后），要点「按例子的证明 / 生成习题」得先展开这一行——这是片 B 之前的状态，片 B 要把动作行提到折叠外时一并解决；④`cutOutsideMath` 与新的 `mathSpansOf` 各有一套 `$` 配对规则（前者只服务 80 字截断），`$a$$b$` 这类相邻行内公式按字面 `$$` 判未配对会被截断（极罕见，已写进测试注释）；⑤例子折叠体是**整段**原文，特别长的例子展开后仍长（但默认收着，打印时 `beforeprint` 会展开——打印页因此会比从前多出这些原文，属预期）；⑥非 guide-card 块（qa 等）挂在例子地址上时仍单独成卡，不在「一行」范围内。
- 回退：单 commit `git revert`（纯 Host 与测试，无需数据恢复）。
- **CHANGELOG 草稿**：笔记里的「例子」不再铺满一屏——收成一行「例 X.X 短名 · 第 N 页：一句话讲清这个例子怎么体现这条定理」，默认折着，点开才看原文；条件/结论/触发/最小对象四段不再重复印出来。例子卡的绿也加深了一档，和定义在一屏里一眼分得开；`$$` 公式被切成半截的老问题一并修好。

## 下一片 · 片 B（用户 2026-12-14 已定决策，未开工）

「按例子的证明」(`walk`) 与「生成习题」(`check`) 改成各自跑一个不可见的隐藏分支：不跳聊天、不产生用户消息，结果直接出现在笔记 HTML 上。

- **落盘**：结果写成 notebook 块，Host 重渲染（`forgetNoteHtml` + `notePageRevision`），刷新/打印/回看都在。
- **默认折叠**：两类结果默认折着（与片 A 同一口径）。
- **`walk` / `check` 从 `BRIDGE_ACT_ACTIONS` 移到 `BRIDGE_ACT_PANE_ACTIONS`**（受保护契约：`pdfdesk:act` 的动作白名单移动，需同步 `test/act-bridge.test.mjs` 的 `:64-66` / `:70-76` / `:99` / `:191-192` / `:204` 与 `test/html-act-kinds.test.mjs` `:246-259`）。
- **复用 `note-task`**：加 `kind:'answer'`（`action: walk|check` + `address`），拿单飞 / 超时 / 日志 / 重启回放；不新开路由。新块类型（建议 `walk` / `check`，**不复用已退休的 `guide-derivation` / `exercise`**），进 `NOTE_BLOCK_TYPES` 与 `note-cards` 校验，投影里折叠渲染。
- **同一地址再点**：已有结果就直接展示（不重跑、不重复烧 token）；另加一枚「重新生成」圆钮——位置与「隐藏/恢复」同角落（结果块标题行右侧，22×22，同款 `stroke` 图标，新增一条环形箭头 path 到 `ACT_ICON_PATHS`），**原地覆盖同一块**，且**只在已有结果时出现**。
- **更简单的题不走拆解**：简单题（内联的判断题/选择题）不进入「同逻辑 / 按逻辑 / 自动」的拆解逻辑；那三键仍留在难的习题的 exercise 产物页上（它们本来就是「点击习题之后」的第二次选择），本片不动。
- 验收：点「按例子的证明」→ 不切 tab、无用户消息、按钮即灰并提示、完成后原位置出现折叠答案；连点两次不产生两条任务；关掉再开结果还在；聊天页不出现这两个动作的任何消息（`act-bridge` 的「never becomes a chat turn」反向钉住）。

## T-20261214-87 · 片 B 落地：「按例子的证明」「生成习题」改走隐藏分支，结果直接出现在笔记页

- 用户可感知：①笔记页那两枚圆钮不再把人扔进聊天——点「按例子的证明」或「生成习题」，只出现一行提示（「正在按例子写出证明…」/「正在生成习题…」），**不切 tab、不产生任何用户消息**；跑完后答案就在那条卡下面，默认折着（标题分别是「按例子的证明」与「检验理解」），点开才看。②同一条目再点原来那枚按钮**不重跑**（已有答案就直接滚过去），答案块标题行右侧多一枚环形箭头「重新生成」，按下才真的重做，**原地覆盖同一块**（块 id 与位置都不变，不会堆出第二条）。③连点两次只会有一个任务（Host 单飞 + 同地址 join）；切换章节/刷新后再打开，答案还在（落盘成 notebook 块）。④做题仍是两步：`生成习题` 出的是判断/选择题（答案折着），难的习题的「同逻辑 / 按逻辑 / 自动」拆解仍留在 exercise 产物页上，本片不动。
- 入口：`src/host/note-cards.js`（`NOTE_BLOCK_TYPES` 加 `walk` / `check`）；`src/host/stores/notebook.js`（`BLOCK_TYPE_ORDER` 同步 + 新导出 `replaceBlock(notebook, handle, blockId, input, now)`：按 id 原地换块、保留位置、写新时间戳）；`src/host/note-task.js`（第三种任务 `kind:'answer'`：`beginAnswerTask` 只读 `readNotePreviewSource` 不写派生、地址必须是本章条目且不是 `exr`/习题、已有同类块且没有 `replace` 直接 409 `already-answered`；`runAnswerTask` 与 absorb 同构——隐藏 `guide/fresh/section` 分支、一次 followup、`NOTE_TASK_TIMEOUT_MS` 竞速取消、`finalAssistantText` 取整段回答、`answerTextOf` 只去首尾围栏并截到 20000 字；首次 `upsertCard` 追加、重生成 `replaceBlock` 覆盖；`answerTaskPrompt` 导出，walk = 一条链/每句自足/算到底/回到一般情形，check = 1–2 道判断或选择题 + 「答案：」；`liveStartOf` 对同 action+address 的 answer 返回同一 taskId、其余冲突 409 `busy`；`publicTask`/`noteLogRecord`/`noteTaskFromLog` 三值 kind）；`src/host/routes/notes.js`（`/pdfdesk/note-task` 的 kind 加 `answer`，校验 `action`/`address` 后透传 `action`/`address`/`blockId`，不开新路由）；`src/host/note-projection.js`（`BLOCK_ORDER` = guide-card/guide-derivation/**walk/check**/guide-gap/qa/exercise，两类进 `FOLDED_TYPES`，`calloutKindOf` → `按例子的证明`/`检验`，描述符多一个可选 `answer`）；`src/host/html-render.js`（`CALLOUT_STYLES` 两行复用既有 `proof`/`answer` slug、`ACT_ICON_PATHS.again` 环形箭头、`answerAgainButton`、带 `answer` 的折叠 callout 把「重新生成 + 隐藏/恢复」画进 `<summary>`（浮动在标题行右端），桥脚本把 `data-pdfdesk-answer` 带进消息）；`src/client/features/workspace/address-bridge.js`（`walk`/`check` 移入 `BRIDGE_ACT_PANE_ACTIONS`，新增 `answer-again` 与 `answer` 字段校验）；`src/client/app/panes/reader.js`（`dispatchPaneAct` 新分支：POST `note-task{kind:'answer'}` → 每 1.2 秒轮询最多 750 次（15 分钟）→ `forgetNoteHtml` + `notePageRevision` 重渲染 + `requestFrameFocus`；409 `already-answered` 只刷新不报错）；`src/client/features/chat/pane.js`（删掉 `walk`/`check` 的取件分支，它们不再进聊天队列）；`src/client/shared/locale.js`（`answerWalkRunning` / `answerCheckRunning`，zh/en 各 1）；`client.js` 重建 **2,397.5 KB**。
- 原因（用户 2026-12-14 00:4x 原话：「按例子的证明和生成习题按钮都是单独走一个新的不可见的分支会话，点击不要跳转到聊天页，只要把内容输出到 html 上来就可以了」＋本轮确认的四个决策：落盘成 notebook 块 / 默认折叠 / scaffold 三键不动 / 已有就展示并加「重新生成」）：原链路是 `按钮 → 桥 → reader.queueChatAct + revealChatNow → 聊天槽 → 拼一条用户消息发出去`，于是每按一次都在聊天里留下一条用户消息、还要切 tab；而笔记页是 `sandbox` iframe，客户端没法往里注入 HTML，所以答案只能由 Host 重渲染——正好复用 `note-task` 的单飞/超时/日志/重启回放。
- 行为：答案是一段纯文本（不是 JSONL），落成该地址上的一个 `walk` / `check` 块；同一地址同类块只允许一块（首次写前有守卫，重生成走 `replaceBlock`）。单飞按章：generate/absorb 在跑时点答案按钮 409 `busy`，同 action+address 的答案再点 join 同一任务。折叠的答案块把两枚圆钮画在 `<summary>` 里（否则折叠时看不见），桥的点击处理已经 `preventDefault` + `stopPropagation`，按按钮不会展开/收起。`simple-exercise`（缓存页的旧动作）仍走聊天，其「检验」模板保留。
- 契约：`pdfdesk:act` 的动作白名单**移动**（`walk`/`check` 从聊天表到 pane 表）并**新增** `answer-again`，消息新增可选 `answer`（只认 `walk`/`check`）；`POST /pdfdesk/note-task` 的 body 新增 `kind:'answer'` + `action` + `address` + `blockId`（+既有 `replace`），**不新增路由**；`.pdfdesk/notebook` 新增两个块类型（additive，旧数据不迁移）；locale 新增 2 个键。`arch-snapshot` 按工具提示 `--write`：`124/2/**1502**/**1502**/53/**105**`（locale 各 +2；`clientEndpoints` 104→105，`reader.js` 现在直接请求 `note-task`）。
- 验证（仓库根目录，exit 0）：`node --check` 全部改动文件 + `client.js`/`index.js`；`note-task.test.mjs` → **210**（原 166；+44：202 起任务并写入 walk、同地址 join 同一 taskId、换 action/地址/generate 冲突 409 busy、已有块 409 already-answered 且不建会话、replace 同 id 覆盖且块数不变、坏 blockId → bad-block、exr/不存在 → bad-address、空输出/回合失败、围栏去皮、walk/check 提示词、日志三值 kind + 重启回放）；`note-cards` → 241（块类型表 +2）；`notebook` → **199**（+6：walk/check 落盘、`replaceBlock` 原地换、时间戳、未知块/未知卡/未知类型拒绝）；`routes-notes` → **86**（+8：answer 202、非法 action/address 400、answer 不要求 card）；`note-projection` → **287**（+16：两类答案的冻结 Markdown、位置、折叠、描述符 `answer` 只在这两条、精品隐藏、只装 walk 的卡）；`html-render` → **360**（+9：两个 callout slug、重新生成钮在 summary 内且带 answer/block、非法 answer 不画、旧的 `[!答案]-` 标记不变、桥把 `data-pdfdesk-answer` 带进消息、图标/CSS/打印）；`note-html` → **109**（+5：整页里答案块与圆钮）；`act-bridge` → **48**、`html-act-kinds` → 31、`chat-action` → 53、`workspace-split` → **296**（+6：reader 分支、POST 体、轮询、成功/失败都刷新、already-answered 只刷新、分支里没有 `queueChatAct`）；`note-preview` 44 / `note-task-client` 205 / `note-view` 109 / `note-absorb` 56 / `notebook-block-prune` 50 / `client-modules` 9 / `hook-bindings` 33 全 0；全套 **149/149 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**；`arch-snapshot` 0；`check-routes` 0；`client-build` 0（16）；`check-keys` / `check-deps` 0。真数据回归：`袁荣常微分方程/c05` 笔记页仍 14 个例子条目折叠、`例 5.2` 无残行（片 A 未被破坏）。
- 风险 / 未覆盖：①**未真机跑过按钮流**（沙箱起不了 Chromium），需重启实例后手点：按例子的证明 → 无用户消息、一行提示、答案折叠出现；再点 → 不重跑；重新生成 → 原地换；生成习题 → 题目 + 折叠答案；②答案块的两枚圆钮画在 `<summary>` 里（折叠时可见），长标题第二行会绕到钮下，是 `float` 版式的已知折中，需真机看一眼；③`simple-exercise` 仍走聊天（缓存页的旧动作），「检验」模板只在它这条路上还在；④同一 tick 内两个不同 action/address 的 answer 会共享 preflight promise（与 generate 的 scope 同款局限，UI 一次只点一个）；⑤扫描章的 answer 与「停止」没有单测（脚手架与 absorb 逐行同构）；⑥`build:host-ui` **没跑成**：esbuild 在沙箱里 spawn 失败（EPERM，文档里的名字管道边界），本片没动 `src/client/host-ui-entry.js` 与 vendor UI，产物不会变，发版前需在能跑的机器上补一次；⑦形态是「一次答案一条块」，不做 A/B 对比（重生成覆盖旧内容）。
- 回退：单 commit `git revert`（含 `client.js` 重建与快照还原）；已写入的 `walk`/`check` 块在旧版本里会被当未知块丢掉（不报错），不影响笔记本其它内容。
- **CHANGELOG 草稿**：笔记页的「按例子的证明」「生成习题」不再跳到聊天——点一下就地跑，答案直接出现在那条定理/定义下面，默认折着；已有答案再点不会重复花钱，块标题上的环形箭头才是「重新生成」，原地换掉旧答案。

## 下一片 · 片 C（用户 2026-12-14 已定口径，未开工）

1. **聊天记住最后停留的会话**：按「书 + 章」记住（换章回来仍是那一章的那条会话；分栏/单栏、刷新重启都记得）。存哪里按现有会话状态表选最省的那个（`localStorage` 还是 Host 侧）。
2. **习题难度改五颗星**：星标画法从 3 颗改 5 颗，生成契约的 `difficulty` 取值一起改成 1–5；旧数据 1–3 原值保留、按 1–5 显示（不做迁移）。
3. **习题产物的题块可折叠**：题干/解答那几块默认收着，点标题展开（exercise 产物页）。

## T-20261214-88 · 片 C 落地：聊天记住最后会话、难度五颗星、习题题块可折叠

- 用户可感知：①**聊天回到上次那条**——关掉再开、刷新、重启 DSH、换章再回来，都回到这一章上次停留的那条会话（连它所在的槽一起：答疑或习题）；没有记录的章保持当前槽位，不会强制跳回答疑。②**难度改成五颗星**：新生成的习题按 1–5 颗写（`★☆☆☆☆` 易 … `★★★★★` 难），题干框标签行显示五格并带五档提示（易 / 较易 / 中 / 较难 / 难）；**旧的三星产物按语义换算**（旧 易→1 星、中→3 星、难→5 星），所以老习题看起来还是「易/中/难」，不是变成「中/较难/难」。③**习题题块可折叠**：HTML 习题页的题干框默认展开、证明框默认折起来，点标签行（`▸`）各自开合；打印 / PDF 版式不变（打印时全部展开，仍是原来的排版）。
- 入口：C-1 聊天记忆——`src/client/shared/storage-keys.js`（新键 `CHAT_LAST_KEY = 'pdfdesk:chat-last'`）、新模块 `src/client/shared/chat-last.js`（`readChatLastSession` / `rememberChatLastSession`：`{ v:1, chapters: { '书|章': { slot, sessionId } } }`，先删后插保最近使用序、最多 200 章、坏 JSON/坏形状/非法槽/读写异常一律静默）、`src/client/features/chat/pane.js`（恢复 effect：读到记忆就把 `slot` 设成那一章上次的槽，并只在该章该槽本次还没有 pick 时种入 sessionId，显式选择不被覆盖；`restoreTarget`/`restoredFor` 两个 ref + 一个 settle effect 让**自动建会话**等恢复落地，否则首帧（还是默认槽）会先按答疑建一条空会话；记录 effect 依赖 `chatKey/activeSlot/effectiveId`，只在真的显示了会话时写回）。C-2 五颗星——`src/host/html-render.js`（`BOX_STARS` 1–5、`boxStarsIsRating` 只认「实心 1–5 且总格 1/2/3/5」、`boxStarsFive` 把旧短串按 1→1 / 2→3 / 3→5 换算补 `☆` 到五格、`BOX_STAR_TITLES` 五档）、`src/client/shared/locale.js`（`exerciseContract` zh/en **只改值**：1–5 颗实心星、五档含义、`☆` 补足五格）。C-3 可折叠——`src/host/html-render.js`（`boxFolds`：只有 `pdfdesk.actions === true` 且 slug 为 `stmt`/`proof` 时输出 `<details class="pdfdesk-box … pdfdesk-box-fold">` + `<summary class="pdfdesk-box-label">`，`stmt` 带 `open`、证明框不带；`renderBoxClose` 按 opener 的 `meta.boxOpen` 配对闭合；scaffold 里已经折过的那层证明框保持 plain div 以免折两层看不到内容；CSS 加 `▸` 标记与打印隐藏）。`client.js` 重建 **2,403.0 KB**。
- 原因（用户 2026-12-14 01:0x：「聊天应该记住最后停留的会话，习题的难度按五颗星来算（现在三颗），且支持一下折叠功能」＋逐项确认：按书+章、显示与契约都改 5 颗、旧三星按语义换算 1/3/5、题干与证明各自可折且题干展开证明折着、存 localStorage）；原实现里 `slot` 与 `picked` 都只是 `useState`，刷新即回默认槽；星标正则写死 3 格；题框是整块 `<div>` 展开。
- 行为：C-1 只影响「进入一章时停在哪」，不改会话本身、不改列表、不新建/删除任何会话；记忆里的会话若已不存在，`effectiveId` 的既有规则回落到该槽最新一条（不报错）。C-2 换算只发生在渲染，`meta.stars` 保留原串；`★★` 这类没补空心的旧短串也认（按实心数换算），`★★★★`（4 格）与 `★★★★★★` 不认。C-3 的折叠只加在 HTML 产物页（`actions` 为真），打印页的 box markup 逐字节不变（`DOCUMENT_CSS` 多出的几条规则在打印页不匹配任何元素，版式不变）。
- 契约：新增 1 个 localStorage 键（`arch-snapshot` 的 `localStorage` 计数仍是 **53**——该快照统计的是被冻结的键名表以外的东西，实测零 diff，未 `--write`）；`exerciseContract` 只改值，键结构不变（zh/en 1502/1502）；无路由、无端点、无存储 schema、无事件名变化；`pdfdesk:act` 未动。
- 验证（仓库根目录，exit 0）：`node --check` 全部改动文件 + `client.js`；`chat-last-session`（新）**37**（往返、两章互不覆盖、同章只留一条、200 章上限、坏 JSON/坏形状/非法槽、空 id、localStorage 抛异常、恢复/记录/守卫的源码接线）；`chat-chapter` **86**（两条旧不变量按新口径改写：槽只由「显式动作」或「本章记忆」改变，且换章不得直接 `setSlot`）；`chat-pane` 377 / `chat-chrome` 62 / `chat-slots` 36 / `chat-action` 53 / `attachments` 83 / `chat-question-inject` 38 / `chat-concepts` 41；`html-render` 360→**367**（五格、旧三格与短串换算、4/6 格与句中星不认、stmt 展开/prf 折叠、打印与 note/aside 旧 div、scaffold 内层不折）；`artifact-html` 102 / `handout-format` 8 / `note-html` 109 / `notes-callout` 82；全套 **150/150 FILES, FAILED 0**（新增 1 个测试文件）；T1 **0/0** / T2 **0/0**；`arch-snapshot` 0；`check-routes` 0；`client-build` 0（16）；`check-keys` / `check-deps` 0。渲染抽检（`.dsh-scratch/note-example-probe/probe-legacy-stars.mjs`）：`★★★`→`★★★★★`（难）、`★★☆`→`★★★☆☆`（中）、`★☆☆`→`★☆☆☆☆`（易）、裸 `★★`→`★★★☆☆`（中）、新 `★★★☆☆` 原样。
- 风险 / 未覆盖：①**未真机**（沙箱起不了 Chromium）：要你重启实例后看三件事——刷新/重启回到原会话与原槽、习题页题干展开证明折叠（点标签行开合）、难度五格与旧三星的显示；②C-1 的恢复在 effect 里落地，已用 `restoreTarget`/`restoredFor` 挡住「先按默认槽建会话」，但**没有**在 pane 卸载/切章的中途取消已有请求（自动建会话发起后不会再撤销）；③记忆槽当前无会话时记录 effect 早退，storage 会保留更早的值（下次进入按旧值恢复槽位，会话回落到最新一条）；④两栏两个 chat tab 同章同时读写时「后写覆盖先写」（同步写、无异步交错），多设备不共享（localStorage 本机）；⑤旧三星在**打印页**同样按五格显示（打印页本来就有星标徽标，属既有行为）；⑥`build:host-ui` 仍未跑（沙箱 spawn EPERM，本片没动 host-ui 入口与 vendor 产物）；⑦题块折叠后，题干框里的「拆解 / 看笔记」按钮会随之收进折叠体（默认展开时可见，手动折起后要点开）。
- 回退：单 commit `git revert`（含 `client.js` 重建）；已写入的 `pdfdesk:chat-last`、五格星标产物在旧版本里都能被忽略（旧版按 3 格正则不认识 5 格串，只是不显示星标，不影响页面其余部分）。
- **CHANGELOG 草稿**：聊天会记住你在一章里最后停留的那条会话（刷新、重启、换章回来都在）；习题难度改成五颗星，旧题按原来的易/中/难换算成 1/3/5 星；HTML 习题页的题干默认展开、证明默认折着，点标题行就能开合，打印版式不变。

## T-20261214-89 · 片 D：分栏产物收 HTML、使用总结失败不再冒充生成失败、生成本节只生成该节、例子一句话与标题、习题卡的「去习题会话」圆钮

- 用户可感知：①分栏 / 单栏的「＋ → 本章产物」现在**也列 HTML 产物**（同一产物 md/html/pdf 只占一行，优先打开 HTML），点开是真正的 HTML 页签，不再是「找不到产物」。②生成成功的一章**不再显示「生成失败」**——原来失败的是收尾那句「使用总结」，现在文案改成「使用总结失败（summary-failed）」，并且日志读不出来时会自动重读一次（仍失败记 `summary-unreadable`；生成本身仍是 done、卡片照常写入）。③笔记页每节的「生成本节」**只生成这一节**（以前按钮发的请求少了开关，Host 按整章跑）。④例子的标题开始**概括例子本身**（如「迭代在 0 与 x² 间振荡」），例子卡那一句改成**讲清定理的哪一条/哪个条件用在哪一步、于是得到什么**，不再复述题面与计算。⑤「习题一」这类习题卡标题行右侧多一枚圆钮（同款 22px 描边图标，气泡+箭头），点它**进聊天习题槽并自动发送**「把本章习题做成 HTML 产物」的请求；整卡点击仍是打开已生成的习题产物。
- 入口：①`src/client/features/workspace/split.js`（`productPdfs` → `productFiles`：收 `.html` + `.pdf`、同 stem 只留一条且 html 优先、返回 `{name, kind}`；菜单显示名剥两种后缀；`openProduct` 按 `/\.html$/` 分流 `{kind:'html'}` / `{kind:'note'}`）。②`src/host/note-task.js`（`noteUsageSummary` 的 `readSessionEvents` 加一次 300ms 后重读，仍失败记 `summary-unreadable`）+ `src/client/shared/locale.js`（新增 `noteSummaryFailed`「使用总结失败」/「Usage summary failed」）+ `src/client/features/notes/panel.js`（`noteUsageErrorText` 改用它，不再拼 `noteFailed`。`view.js` 走同一份导出，无需第二处）。③`src/client/features/notes/task.js`（有 section 时 body 加 `scope:'section'`；整章 body 逐字节不变）。④`src/host/note-task.js` 的生成契约 `example（例）` 段（`name` 概括例子、`example` 讲清用上哪条/哪一步/得到什么，配正例与「不接受」的反例）。⑤`src/host/html-render.js`（`BRIDGE_ACTION_ASK_EXERCISE`、`ACT_ICON_PATHS.chat` 气泡+箭头、`exerciseAskButton`：只有带 `link` 的习题卡才有，按钮放在标题之后的全新 `pdfdesk-act-group` 里，`data-pdfdesk-action="exercise-ask"` + 地址 + 文本）+ `src/client/features/workspace/address-bridge.js`（`exercise-ask` 进聊天动作表）+ `src/client/features/chat/pane.js`（`htmlActKindOf` 新增 `exercise-product`；`htmlActRequest` 生成「【来自笔记 · 习题】地址 + 请按习题写法把本章习题做成 HTML 产物（article_pdf，format:"html"，layout:"handout"）…」的请求，落习题槽按平常方式发送；空 text 也发）。`client.js` 重建 **2,404.3 KB**。
- 原因（用户 2026-12-14 01:3x 的五条反馈，逐条查了代码与真日志）：①`productPdfs()` 写死只收 `.pdf`（注释「only a PDF can be a pane document here」），而 html 页签早就存在；②最新任务日志 `note-8e0a0fa2`（代数学基础/c04）`state: done`、42 张卡已写，`summaryError.code === 'summary-failed'`、message `Cannot read properties of undefined (reading 'kind')`——是收尾短回合读刚建好的会话时炸的，面板却把任何 `summaryError` 都渲染成「生成失败（code）」；③`startNoteTask` 发的 body 只有 `section` 没有 `scope`，Host 只在 `scope === 'section'` 时按节切窗口，于是整章；④同一条日志里模型把 `example` 写成例子本身（「$√2,∛2,√2+√3$ 分别是…的根，于是…」），`name` 只是名词短语；⑤习题卡只有「打开已有产物」一条路，没有入口去习题会话让它生成。
- 行为：①菜单按 stem 去重、html 优先，PDF-only 的章行为不变；②总结失败永远不改任务的 `state`，也不影响已写入的卡片；③只有分节请求带 `scope`，整章请求与旧客户端形状一致；④提示词只影响新生成的例子卡（老卡仍是「标题 + 折叠原文」，按上一轮「废弃老例子卡」的口径不迁移）；⑤圆钮只出现在**带 `link`** 的习题卡上，`待写` 行、定理/定义卡、打印页都没有；整卡点击与圆钮互不误触（桥取最近的 action 元素）。
- 契约：`pdfdesk:act` **新增一个动作值** `exercise-ask`（聊天动作表，不新增字段）；`POST /pdfdesk/note-task` 的 body **新增一个可选字段** `scope:'section'`（只用于分节，整章不变）；locale **新增 1 个键** `noteSummaryFailed`（zh/en），`arch-snapshot` 按工具提示 `--write`：`124/2/**1503**/**1503**/53/105`；无路由、无端点、无存储 schema、无事件名变化。
- 验证（仓库根目录，exit 0）：`node --check` 全部改动文件 + `client.js`；`workspace-split` 296→**303**（html+pdf 都进菜单、同 stem html 优先、PDF-only 仍一行、按显示名排序、去重、菜单剥两种后缀、`openProduct` 两种页签）；`note-task` 210→**214**（一次误读重读后仍有 summary、恰好重试一次、两次失败 = `summary-unreadable`、state 仍 done 且会话释放）；`note-view` 109 / `note-task-client` 205→**208**（section body 带 `scope`、空白 section 仍是整章、`startNoteTaskFor` 记录 section 且 POST 带 scope、文案断言改成「使用总结失败」）；`html-render` 367→**373**（链接习题卡有圆钮且在标题后、无 link 的习题卡/定理卡/定义卡没有、无桥页与打印页没有、整卡 `open-exercise` 仍在）；`note-html` 109→**110**（整页同时有 `open-exercise` 与 `exercise-ask`）；`act-bridge` 48→**50** / `html-act-kinds` 31→**35**（`exercise-ask` 在聊天表、kind = `exercise-product`、请求含 `article_pdf`/`format:"html"`/`layout:"handout"`/五格星标/习题地址索引、空 text 同请求、未知动作空）/ `chat-action` 53 / `chat-act-queue` 36；全套 **150/150 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**；`arch-snapshot` 0；`check-routes` 0；`client-build` 0（16）；`check-keys` / `check-deps` 0。
- 风险 / 未覆盖：①**未真机**（沙箱起不了 Chromium）：要重启实例后看五件事——分栏＋里出现 HTML 且点开是 HTML 页签、失败任务只显示「使用总结失败」、点一节的「生成本节」只跑这一节、新例子的一句话与标题、习题卡圆钮进习题槽并发出请求；②`exercise-ask` 的按钮文本固定是「习题」（描述符里没有标题字段），请求正文自己写了地址，够用；③单圆钮沿用了「两枚圆钮」的 60px 右内边距，标题右端会多约 26px 空白（不影响点击）；④总结重试只在「读日志抛错」时发生一次，若 DSH 的瞬态超过 300ms 仍会记 `summary-unreadable`（但不再冒充生成失败）；⑤`build:host-ui` 仍未跑（沙箱 spawn EPERM，本片没动 host-ui 入口与 vendor 产物）；⑥本文档的「下一片 · 片 C」段保留作历史，片 C 已由 T-88 交付。
- 回退：单 commit `git revert`（含 `client.js` 重建与快照还原）；`exercise-ask` 在旧版本里是不认识的动作（会被白名单丢掉），`scope` 是旧 Host 忽略的多余字段，都不破坏旧行为。
- **CHANGELOG 草稿**：分栏的「本章产物」现在也列 HTML 并直接打开 HTML 页；生成成功的章节不再被误报「生成失败」——失败的只是那句使用总结，现在会写明「使用总结失败」并自动重试一次；点某一节的「生成本节」只生成那一节；例子卡的标题改为概括例子本身，正文那句话讲清定理的哪一条用在哪一步；习题卡上新增一枚圆钮，点它进习题会话，自动让它把这章习题做成 HTML 产物。

## T-20261214-90 · 片 E：按例子的证明改短段、检验变成可交互 quiz、作答存进笔记本、生成中有占位卡、使用总结改成确定性总结+熔断

- 用户可感知：①「按例子的证明」从一大段连着的文字改成**3–6 个短段**（段间空行、公式独立成行，不加小标题）；②「检验」变成**可交互的测验**：判断题/单选题，全部选完「提交答案」才可点，点了才显示答案与理由并标对错，打印时答案照常展开；③作答**记住**（刷新、重启、换章回来都还在，存在该笔记块上，不重答）；④生成这两类答案时，笔记页在那一条下面先出一张灰条占位卡（「正在生成…」），完成后原地换成答案；⑤「使用总结」不再是每次失败都留一行红字：现在**总是**有一句由统计拼出的总结（写入/解析/接受张数、没对上的地址、用时、警告），模型那段只在成功时附上；连续失败 2 次后 30 分钟内不再调用模型（熔断），失败码只进支持日志。
- 入口：`src/host/note-task.js`（`answerTaskPrompt`：walk 短段、check 只输出 ```pdfdesk-quiz 围栏；`summaryTextOf` 确定性总结 + `askUsageSummary` 模型段 + 熔断 `usageFailureStreak`/`usageCooldownUntil`；`pendingAnswers(book, code)` 导出）；`src/host/note-cards.js`（`sanitizeQuiz`；只对 `check` 块保留 `quiz`）；`src/host/stores/notebook.js`（`setQuizAnswer`、`sanitizeBlockBody` 保留 `quiz`、`replaceBlock` 重生成时清旧答案）；`src/host/note-projection.js`（check 块把围栏原样放进正文、**没有围栏时把裸 JSON 重新包成围栏**；描述符带 `quiz:{answers,submitted}`；新增 `pendingAnswers` 选项渲染占位卡，不占锚点、不进 toc、不出按钮）；`src/host/html-render.js`（`pdfdesk-quiz` 围栏渲染器 + `QUIZ_SCRIPT` + CSS + 描述符 `quiz` → `data-pdfdesk-quiz-block/answers/submitted`；只有带 quiz 的页面注入脚本）；`src/host/routes/notes.js`（notebook 路由新动作 `answer-quiz`；`note-html` 把 `pendingAnswers(...)` 传给投影）；`src/client/features/workspace/address-bridge.js`（`readQuizMessage` + pane 动作 `quiz-answer`）；`src/client/app/panes/reader.js`（`pdfdesk:quiz` → POST notebook → forget+revision；答案任务 POST 成功后**立刻**刷新一次出占位）；`src/client/features/notes/panel.js`（有确定性总结时优先显示它，失败码只随行）。`client.js` 重建 **2,412.5 KB**。
- 原因（用户 2026-12-14 01:4x：贴了一段「按例子的证明」与两道题，说「产出的格式需要调整地更加易读」「应该是可交互的类型，填完才给答案」「也需要占位」；并问「使用总结失败一直弹」）：walk 提示词原来要求「只写一段连续文字」，模型照做；check 原来是纯文本散文；作答没有落盘处（沙箱 iframe 没有 localStorage）；使用总结是一个每次生成都跑的独立模型回合，失败一次就在面板留一条红字。
- 行为：quiz 的 `answers` 存进 `check` 块的 `quiz` 字段（additive，旧笔记本无此键照旧读）；提交走笔记本路由，重生成答案时旧作答作废；`pendingAnswers` 只列 live（waiting/running）的答案任务；总结失败不改 `state`、不影响已写卡片。
- 契约：notebook 块新增可选 `quiz` 字段（`{answers:number[], submitted:boolean, at:number}`，只允许 `check` 块）；`POST /pdfdesk/notebook` 新增动作 `answer-quiz`；`pdfdesk:act` 新增 pane 动作 `quiz-answer`，并新增独立消息 `pdfdesk:quiz`（`{address, block, answers}`）；`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node --check` 全部改动文件 + `client.js`；`note-task` 228（walk/check 提示词、quiz 契约、确定性总结、熔断、`only`、覆盖、`pendingAnswers`）；`note-cards` 271；`notebook` 227（quiz 往返、`setQuizAnswer`、重生成清空）；`note-projection` 302（围栏、裸 JSON 回包、占位卡）；`html-render` 409（围栏渲染、转义、按钮条件、已提交态、打印、脚本消息）；`note-html` 111；`routes-notes` 109（`answer-quiz`、`only` 透传）；`act-bridge` 61；`workspace-split` 309（quiz 消息与两处刷新）；全套 **150/150**；T1/T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 0（16）；`check-keys`/`check-deps` 0。
- 追加（2026-12-14 08:0x，真机复看）：确定性总结已写进日志（summary 非空）但笔记页仍显示「使用总结失败（summary-failed）」——原因是 **view.js 自己**还有一份总结状态判定，只改了 panel.js 那份。已把 view.js 的 state 改成「有总结文本就 ready，失败码只随行」，并加两条源码断言；client.js 重建 2,412.7 KB。
- 风险 / 未覆盖：①**未真机**（沙箱起不了 Chromium）：要重启后手测——短段证明、quiz 选项与提交、刷新后作答还在、生成中占位卡、失败任务的总结不再是红字；②`pendingAnswers` 的**路由级**接线没有单独单测（投影与 `pendingAnswers` 各有单测，缺一条「路由把两者接上」的断言）；③quiz 脚本按「已提交」预填时 radio 仍可点，但不再改标记/重发；④`renderMarkdownFragment` 不注入脚本，fragment 预览里的 quiz 不可交互（当前调用方都是完整文档）；⑤总结熔断只在进程内，重启即恢复。
- 回退：单 commit `git revert`（含 `client.js` 重建）；旧版本把 `quiz` 字段当未知键丢弃、把 `pdfdesk-quiz` 围栏当普通代码块显示，不影响其它内容。
- **CHANGELOG 草稿**：「按例子的证明」改成短段落，读起来不再是一堵字墙；「检验」变成可以点选的测验，全部选完提交后才给答案与理由，答案会记住；这两类答案生成时页面上先出现一张「正在生成」的占位卡；「使用总结」不再报错——总有一句统计总结，模型那句失败时自动安静重试并在连续失败后暂停。

## T-20261214-91 · 片 F：待写习题组行也有「去习题会话」圆钮；产物页缺地址侧车时按 exr 数量兜底配对

- 用户可感知：①笔记页的「习题一」即使还没有产物（待写行/无链接组行）也有一枚圆钮，点它进习题会话让它生成习题 HTML；定理/定义的待写行仍然没有这枚钮。②习题产物页在**没有地址侧车、且页面题节数与本章 exr 数相等**时，题目框会拿到地址，于是「同逻辑/按逻辑/自动」三键出现。
- 入口：`src/host/html-render.js`（`exerciseAskButton(callout, anchor)` 只按 `style.slug === 'exercise'` 与合法地址决定，不再看 `link`/`skeleton`）；`src/host/routes/artifacts.js`（`renderArtifactHtml`：侧车 0 条时 `chapterExerciseAnchors(...)` 读本章 source、按 `##` 数与 `exr` 数相等才配）。
- 原因（用户 2026-12-14 01:4x 截图：「习题一右上角还是没有表示解答习题的按钮」）：片 D 的圆钮只画在带 `link` 的链接卡上，待写组行 `link` 为空；产物页三键只认侧车，而用户那份产物（卓里奇数分二/c19）没有侧车。
- 验证（exit 0）：`html-render` 413（待写习题行有钮、定理待写行没有、链接卡仍有、打印没有）；`artifact-html` 109（3##+3exr 配对出三键、数量不等不配、有侧车逐字节不变）；`note-html` 111；全套 150/150；T1/T2 0/0。
- 风险 / 未覆盖：①**用户那份产物配不上**：它的 `##` 是主题分组（3 个），本章 `exr` 有 21 条（含 OCR 重复），数量不等 → 按「宁可没有也不配错」的规则不配对，三键仍不出现；要救它得按题号（`Pg. 484 T8` ↔ `exr.number` + 页码）配对，属另一片；②`artifact-html` 命中磁盘缓存时直接吐旧 HTML（`HTML_RENDERER_VERSION` 11），规则生效也不会重渲——需升版本（全库下次打开全重渲）或手动删缓存；③圆钮沿用「两枚圆钮」的右内边距，待写窄行右端会多留空白。
- 回退：单 commit `git revert`；兜底只在侧车缺失且数量相等时生效，回退后老行为（无三键）恢复。
- **CHANGELOG 草稿**：笔记页的「习题一」还没产物时也有圆钮，点它直接去习题会话让它生成；习题产物在缺地址信息、且题数与本章习题条数一致时会自动对上，「拆解」三键不再整片消失。

## T-20261214-92 · 片 G：覆盖报告 + 「补齐缺的」 + 提示词要求每个地址都写

- 用户可感知：①一次生成结束后，笔记页会显示「本次应写 X 个地址，写了 Y 个，缺 Z 个：…」；有缺口时旁边一枚「补齐缺的」。②点它只把缺的那几个地址再跑一次（不重写已有的）。③生成提示词明确要求索引里每个定理/定义/例子地址都写一张卡，不要整条跳过。
- 入口：`src/host/note-task.js`（`coverageOf` 计算 expected/written/missing（排除 `exr`、按 `only` 收窄、missing 封顶 40），写进 `task.coverage`、`publicTask`、支持日志与 `noteTaskFromLog`；`startNoteTask` 接受 `only`（≤200、必须存在、与 section 取交集），提示词只列这些地址并加「本次只补这些地址」；`noteTaskPrompt` 加「每一个…不要整条跳过」）；`src/host/routes/notes.js`（generate 透传 `only`，非数组 → 400 `bad-only`）；`src/client/features/notes/task.js`（body 带 `only`）；`src/client/features/notes/panel.js`（`NoteCoverageLine` + `noteCoverageFill`）；`src/client/features/notes/view.js`（把覆盖行与「补齐缺的」接进真实的笔记页，不再只在浮层面板里）。
- 原因（用户 2026-12-14 01:4x：「生成时没有把第一节做全」）：真日志 `note-944ceff5` 分节跑、索引 24 个全列、模型只写 20 张，漏 `thm-ex-11`/`thm-thm-4`/`thm-cor-1`/`thm-cor-2`（页面显示推论 1/2 待写）；提示词里的「宁可少写，不要编造」让模型整条跳过。
- 验证（exit 0）：`note-task` 246（覆盖计数/失败路径/only 过滤与越界/提示词/日志与 GET）；`routes-notes` 109（only 透传、`bad-only`）；`note-task-client` 219（only 规范化）；`note-view` 109；`note-live-tab` 129；全套 150/150；T1/T2 0/0；arch 零 diff。
- 风险 / 未覆盖：①补齐只在面板/笔记页手点处触发，没有「自动补到齐」；②`missing` 封顶 40，缺口大于 40 时「缺 N 个」小于真实；③取消路径的覆盖、section+only 交集为空、40 条截断没有单测；④面板与 view 各有一处覆盖行渲染（共用组件与函数）。
- 回退：单 commit `git revert`；`only` 是旧 Host 忽略的多余字段，`coverage` 是新增响应字段，旧客户端不受影响。
- **CHANGELOG 草稿**：每次生成后会告诉你这一节应写多少、写了多少、缺哪几个，并给一枚「补齐缺的」只补那几个地址；提示词也明确要求每个地址都写，不再整条跳过。

## T-20261214-93 · 片 H：例子卡只留「标题 + 一句怎么用 + 关键式子」、按例子的证明改成折叠步骤块、背景不再进笔记、习题组回到节末

- 用户可感知：①例子卡**不再折叠、不再抄原文**——一行标题（概括例子）+ 一句「定理的哪条/哪个条件、用在哪一步、于是得到什么」（≤200 字，公式不计，可带 1–2 个关键式子）；整张卡加了浅绿底 + 4px 左栏，和定义（灰）一屏就分得开。②「按例子的证明」拆成 **3–5 个可折叠步骤块**（第一步展开，其余折叠，点标题开合；打印全展开），每步一行短标题 + 几句；全部正文 ≤200 字（公式不计），不再是一大段。③书上的背景、历史、前言式叙述**不再进任何笔记卡片**（那类内容交给答疑，≤300 字、讲故事式；要留就「收入笔记」）。④一节里的「习题一/二…」行**回到该节末尾**（以前它按第一题的页码排，§2 的习题被排到了例 1 前面）。
- 入口：`src/host/note-task.js`（`noteTaskPrompt` 的 example 段：只写 name + example、≤200 字、不写 text；guide-card 段末加背景禁令；`answerTaskPrompt` 的 walk 分支改成唯一 ```pdfdesk-walk 围栏 + `{steps:[{title,body}]}`，3–5 步、正文合计 ≤200 字）；`src/host/note-projection.js`（例子正文 = `fields.example`、**永不折叠**、不再打印 statement/text；老卡（无 example、四字段卡、只有 text）只出标题；新增 `walkFenceOf` 把 walk 围栏/裸 JSON 包回围栏；`compareNode` 让 `exr` 节点排到本节最后，`isExerciseNode` 辅助）；`src/host/html-render.js`（`pdfdesk-walk` 围栏渲染器：1–8 步、第一步 open、title>24 字/body>240 字截断加省略号、坏 JSON → 转义 `<pre>`；打印沿用既有 PRINT_SCRIPT 展开所有 details；例子整卡浅绿底/4px 左栏只落在 `.pdfdesk-note`，打印与 artifact 页一行未动）。`client.js` 重建 **2,413.4 KB**。
- 原因（用户 2026-12-14 08:1x：贴了书上「渐近问题…本章安排」的长段，说「太啰嗦了…不应该出现在笔记里」「按例子的证明分段不够明显而且太长了」「卡片颜色也不够明显」；并确认口径：例子要「标题 + 一句怎么用 + 关键式子」、证明「拆成可折叠步骤块、200 字内」、背景「有条件的进笔记、只在用户要求时、300 字内」）：投影此前把原文 statement/text 当例子正文并折叠，模型也照抄背景；walk 是一段连续文字；例子卡只有标题行带色。
- 行为：例子条目信息量下降（老卡只剩标题，重新生成那一节才有新形态）；walk 老答案（纯文字）仍按段落渲染，新答案是步骤块；背景禁令只影响新生成，已有卡片不迁移。
- 契约：无路由 / 端点 / locale / 存储 schema 变化；新增的只是投影输出形状（`pdfdesk-walk` 围栏）与提示词；`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node --check` 全部改动文件 + `client.js`；`note-task` 248（新提示词、背景禁令、walk 围栏与 200 字）；`note-projection` 308（例子不折叠/老卡只标题/围栏/占位/习题组在节末的 TOC 顺序）；`html-render` 433（walk 步骤块、坏 JSON、截断、打印、例子绿底只落 note）；`note-html` 112；`artifact-html` 109；`notes-callout` 82；`artifact-html`/`handout-format`/`note-theme` 全绿；全套 **150/150**；T1/T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 0（16）。真数据核对（`.dsh-scratch/note-example-probe/probe-c19-order.mjs`）：`卓里奇数分二/c19` 的 §2 现在是「问题 → 例 1–12 → 习题二」，习题二回到 §2 末尾。
- 风险 / 未覆盖：①**未真机**（沙箱起不了 Chromium）：要重启后看——例子卡是否只剩一行 + 一句、浅绿底是否够显眼、证明是不是 3–5 个折叠步骤块、c19 §2 的习题二是否在末尾；②老例子卡只剩标题（用户已确认「只显示标题」）；③walk 正文 200 字是提示词约束，模型可能超出（渲染不截断，仅步骤 title/body 有 24/240 字截断）；④`pdfdesk-walk` 围栏在 fragment 预览里不注入脚本，但步骤块是纯 `<details>`，无需脚本。**
- 回退：单 commit `git revert`（含 `client.js` 重建）；旧答案（无围栏）仍按段落渲染。
- **CHANGELOG 草稿**：例子卡收成「一行标题 + 一句怎么用 + 一两个关键式子」，不再折抄原文，整张浅绿底；「按例子的证明」变成可折叠的几步，总字数控制在 200 以内；书上的背景与历史不再自动进笔记（交给答疑，要留再收入）；一节里的习题行回到该节末尾。

## T-20261214-94 · 「重建」只重写已有的卡片，不再顺手补没选的节

- 用户可感知：底部「重建」只重写**这一章已经有卡片的地址**；没有生成的节仍然留「待写」，不会被顺带补上（要补就用每节的「生成本节」或覆盖行的「补齐缺的」）。
- 入口：`src/client/features/notes/task-store.js`（`startNoteTaskIfWritten`：读完笔记本后把已有卡片的地址去重成 `only` 传给 `startNoteTaskFor`；无卡片仍然 `''` 不发请求）。`client.js` 重建 2,413.4 KB。
- 原因（用户 2026-12-14 08:1x：「底部的重建笔记会顺便把其它的部分也补了（比如没有选择的节），属于 bug」）：该函数原本直接起整章任务，Host 按全章写。
- 验证（exit 0）：`note-task-client` **223**（新增 4 条：重建命名已有地址且去重、不带 section/scope、空笔记本不发请求）；`note-view` 109；`note-live-tab` 131；全套 150/150；T1/T2 0/0；`arch` 零 diff。
- 风险：①只重写已有地址，读者若想整章重刷需逐节或「补齐缺的」；②地址里有 `proof-*`/`s-*` 等时 Host 按索引接受；③未真机手测按钮。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：笔记底部的「重建」现在只重写已经写过的部分，不会再把你没选的节偷偷补上。

## T-20261214-95 · 片 I：一节里连续的「例子」视觉上并成一张卡，卡头可整组隐藏/恢复，每条仍可单独隐藏

- 用户可感知：①一节里连续的例 1…N 看起来是**一张浅绿卡**（相邻卡之间没有缝隙、只留首卡上圆角与末卡下圆角），每条例子自己的隐藏眼睛与「按例子的证明/生成习题」两枚按钮都还在；②这张卡的**卡头**多一枚「全部隐藏」，点它把这一组连续的例一起收起来（只影响这一组，不碰别的节），收起后同一位置变成「全部恢复」；③单条隐藏/恢复照旧。
- 入口：`src/host/note-projection.js`（`markExampleGroups`：同一节内连续的 example 条目打组，中间夹任意非例子/待写条目即断开；组内描述符追加 `exampleGroup:{blocks,hidden}`（全组共享、文档顺序去重、只取真实渲染的 `block` id、>50 整组不打）与 `exampleGroupPos: first|mid|last`（单条 `only`）；`hidden` 用整组卡片的块隐藏态判断；非例子/答案/待写描述符一字未动）；`src/host/html-render.js`（描述符 `exampleGroup`/`exampleGroupPos` 校验后透传；首卡标题行后加「全部隐藏/全部恢复」按钮，`data-pdfdesk-action="hide-example-group"/"restore-example-group"` + `data-pdfdesk-blocks="blk-a,blk-b"` + 首条例地址，`hide`/`show` 图标；卡片加 `pdfdesk-example-group`/`--pos` 类；`.pdfdesk-note` 作用域内新增并卡框规则；`BRIDGE_SCRIPT` 补转发 `data-pdfdesk-blocks`）；`src/host/stores/notebook.js`（新导出 `setBlocksHidden(notebook, blockIds, hidden, now)`：**跨卡**扫全部卡片、命中就地写、每块一条 prune、时间推进一次、≤50、幂等）；`src/host/routes/notes.js`（notebook 新动作 `hide-blocks` / `restore-blocks`：只收 `blockIds`（1–50、`blk-…`），非法 400 `bad-blocks`，一个都没命中 404 `no-block`，成功 `{ok:true, notebook}`）；`src/client/features/workspace/address-bridge.js`（pane 动作 `hide-example-group`/`restore-example-group`；act 新增可选 `blocks` 逗号串，坏值丢弃）；`src/client/app/panes/reader.js`（新分支：拆 `blocks` → POST `hide-blocks`/`restore-blocks` → `forgetNoteHtml` + `notePageRevision` 重读；无列表 warn）；`client.js` 重建 **2,414.8 KB**。
- 原因（用户 2026-12-14 08:2x：「连成一块的例子放到一张卡片里，可以全部隐藏也可以单独隐藏，比较符合使用习惯」；确认用「视觉并卡 + 卡头整组隐藏、只隐藏这一组」）：例子此前每条一张独立卡，一屏铺开像清单；隐藏只能逐条点。
- 行为：并卡只是类名与样式（每条例子仍是自己的卡、自己的地址锚、自己的按钮）；整组隐藏是**一次原子写**（`setBlocksHidden` 跨卡扫块，不受首条地址限制）；精品视图下被隐藏的块不渲染，组字段/按钮随之不画（全程视图可恢复）。
- 契约：`pdfdesk:act` 新增两个 pane 动作值与一个可选 `blocks` 字段；`POST /pdfdesk/notebook` 新增两个动作 `hide-blocks`/`restore-blocks`；notebook 数据形状未变（仍是既有 `hidden` 与 prune 记录）；`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node --check` 全部改动文件 + `client.js`；`note-projection` 308→**320**（三连/夹定理断开/单条 hidden/非例子无字段/答案块入组而退役块不入）；`html-render` 433→**449**（首卡按钮与位置、mid/last 无钮、restore 变体、旧 markup 逐字节、非法/空/>50 列表、CSS 三条、桥转发 `data-pdfdesk-blocks`）；`notebook` 227→**250**（跨两张卡一次隐藏、prune 各一条且 cardId 正确、时间一次、部分已隐藏只写剩下的、恢复、全不命中/坏输入/超 50/幂等）；`routes-notes` 109→**125**（200/400/404、部分命中 200、拒写不落盘）；`act-bridge` 61→**66**（两个动作在 pane 表、`blocks` 保留、坏值丢弃、>50 丢弃）；`workspace-split` 310→**315**（分支位置、一次 POST 带 blockIds 且无 address）；`stores` 139；全套 **150/150 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 0（16）。
- 风险 / 未覆盖：①**未真机**（沙箱打不开笔记 iframe）：要重启后看一组例子是不是连成一张卡、卡头有没有「全部隐藏/恢复」、点它是否只收这一组、单条隐藏是否照旧；②精品视图里整组隐藏后按钮消失（故意，全程视图可恢复）；③待写的例子行不算组，会断开连续例子；组超过 50 块整组不打（不会只藏一半）；④打印时并卡规则也会命中（一组印成一张连续框），纸面观感需手测；⑤整组已全在目标状态时路由仍写一次文件并 200（时间戳不跳，语义幂等）。
- 回退：单 commit `git revert`（含 `client.js` 重建）；旧客户端不认识 `blocks`/新动作（白名单外丢弃），旧 Host 不认识新动作值的请求会被 400，都不破坏既有单块隐藏。
- **CHANGELOG 草稿**：一节里连续的几个例子现在连成一张卡；卡头一枚「全部隐藏」把这一组一起收起来（再点恢复），每条例子自己的隐藏眼睛照旧，只影响这一组、不碰别的节。

## T-20261214-96 · 习题圆钮只做「这一节」这一组；本章产物菜单认得 md；覆盖不再把节/图/表算作应写

- 用户可感知：①笔记页「习题一」旁的圆钮不再生成**整章**习题——它只做这一节这一组（按该节的地址逐条传），产物标题也用这一组的名字（「… 习题一 解答」）；点「习题 5」这种单题待写行，同样是这一节的这一组，不再掉回全章。②`＋ → 本章产物` 里现在能看到 `format:"html"` 生成的产物（以前它只有 `.md`，菜单只认 `.html`/`.pdf`，所以要么看不见、要么列出同名的旧 PDF）；同一产物 md/html/pdf 仍只占一行，`.html` > `.md` > `.pdf`。③笔记页的覆盖行不再把「节/图/表」算进「本次应写」：`卓里奇数分二/c19` 从 expected 53 变 44、缺的从 9 条降到 2 条（`thm-s6-n1`、`ax-s6-n1` 是真缺口，该显示），「补齐缺的」也不会再去补节的散文地址。
- 入口：`src/host/note-projection.js`（`renderSection` 先按 `owned` 收集本节的习题地址 `sectionExercises`；`skeletonExerciseRowCallouts(section, address, output, exercises)` 把 `label` + `exercises` 写进描述符；`renderExerciseNode` 的链接行同样带 `label: group.label`、`exercises: group.addresses`；循环后给本节**单题待写行**补同一组范围与组名；`CalloutDescriptor` 两个新可选字段）；`src/host/html-render.js`（`exercisesAttributeOf` 去重/校验/≤60、`anchorLabelOf` ≤40 字、`BRIDGE_EXERCISES_PATTERN`；`calloutAnchorAttributes` 透传 `label`/`exercises`；`exerciseAskButton` 把 `data-pdfdesk-text` 从固定的「习题」换成这一行的组名，并输出 `data-pdfdesk-exercises`；`BRIDGE_SCRIPT` 补转发该属性）；`src/client/features/workspace/address-bridge.js`（`bridgeActExercises`，act 仅在带值时多一个 `exercises` 字段，旧 act 的键序不变）；`src/client/features/chat/pane.js`（`exerciseScopeOf` 边界校验；`exercise-ask` 请求改为「范围：只做「习题五」这一组，共 4 题，地址按书上顺序如下…本章其它节一题都不要做」，没有列表时仍用旧的全章文案）；`src/host/note-task.js`（新增 `isProseAddressEntry`，`coverageOf` 跳过 `section`/`figure`/`table`）；`src/client/features/workspace/split.js`（`productFiles` 改为 `.html`=0 / `.md`=1 / `.pdf`=2 排序，md 行命名 `<stem>.html`）；`client.js` 重建 **2,416.8 KB**（2,474,783 B）。
- 原因（用户 2026-12-14 08:4x：「我点的习题旁的按钮，它却生成了一份全部习题的答案，行为错了，应该只生成某一节的练习之类的才对，而且输出的是 md 不是 html」）：`htmlActRequest` 的 `exercise-product` 分支把需求写死成「请按习题写法把**本章**习题做成 HTML 产物」，而按钮只带一个地址（组里第一题）、没有「这一节」这个信息；于是模型答了全章 38 题，`article_pdf({addresses})` 的 38 个题节又对不上索引，逐条填成 `thm-exr-1`（那侧车就是 08:40:02 写下的，38 项全指一个地址）——上一轮「习题五卡跑到 §5.1」正是它的下游。`md` 那半是两件事：`format:"html"` 按设计只写 `.md`（阅读时渲 HTML），但工具回报的 `name` 就是 `.md`；而 `＋` 菜单只认 `.html`/`.pdf`，新产物因此既看不见、又会被同名旧 PDF 顶替。
- 行为：范围来自笔记页自己知道的那一节（`owned` 里 `kind === 'exercise'` 的地址，书序），链接行用产物已覆盖的地址；一次请求最多引 60 个地址，超了/坏了整条丢弃（不发半份列表）。旧缓存页没有这个字段 → 仍走旧的全章请求，按钮不会变死键。菜单里 `.md` 只影响菜单行的名字与页签类型，文件系统一个字节不动。
- 契约：`pdfdesk:act` 新增**可选** `exercises`（逗号串，P4 地址，≤60）；投影描述符对习题行新增**可选** `label`/`exercises`；其余描述符与旧 markup 逐字节不变（`html-render` 的 449 条旧断言全过）。`＋` 菜单的行为变化（md 行出现）是本片的目的。无路由 / 端点 / locale / 存储键 / schema 变化，`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node --check` 全部改动文件 + `client.js` / `index.js`；`note-task` **248**（4 条覆盖期望按新口径改写：expected 16→15、written 12→11、失败态 missing 首项 `thm-thm-1.1`）；`note-projection` 320→**322**（链接行描述符带 `label`+整组地址；待写组行带本节范围）；`html-render` 449→**454**（带范围/组名的圆钮、去重与坏地址、无范围保旧、>60 整条丢、桥转发 `exercises`）；`note-html` **112**（组行断言改成 `data-pdfdesk-text="习题五"` + 两个地址）；`act-bridge` 66→**69**（带范围、无范围键序不变、坏值/超 60 丢弃且 act 保留）；`html-act-kinds` 35→**39**（范围文案、非全章、坏值回退全章、去重）；`workspace-split` 315→**316**（md 产物命名 `<stem>.html`、`.md` 压过 `.pdf`、只有 PDF 仍是 note 行）；全套 **150/150 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 0（16）；`check-keys` / `check-deps` 0。真数据（`.dsh-scratch/note-example-probe/probe-scope.mjs`，真 route 渲染 `袁荣常微分方程/c05`）：13 个习题圆钮，除第一条链接行（旧侧车只覆盖 `thm-exr-1`）外全部带本节范围——习题一 8、习题二 5、习题三 7、习题四 9、习题五 4、习题六 5。
- 风险 / 未覆盖：①**未真机**（沙箱打不开笔记 iframe）：要重启后点一次「习题一」的圈，看请求是不是只列这一节、产物标题是不是习题一、笔记页那张卡是不是落在 §5.1；②节的题地址来自**节的页窗**（`owned`），c05 的 `thm-exr-9/10` 落在 §5.2 的窗口里，所以「习题一」的圈只有 8 题（不是 10）——这是 source 的窗口重叠，不是本片引入；要修得给 `exr` 补所属节或按题号连续段切，另开单元；③**旧数据不修**：`习题五 解答` 那份整章 md + 退化侧车仍在，它的链接行只覆盖 1 题，要正确只能按上一轮答复里的请求重生成；④产物页的缓存不重渲（`HTML_RENDERER_VERSION` 未升），缓存里的旧习题页按钮仍是旧的全章请求；⑤方案一（按题号兜底 + 版本升 12）**按证据放弃**：c19 那份「习题十二」全文只有 3 个 `##`/3 个 `::: stmt`/3 个 `（Pg. 484 T8）` 标记、0 个难度星标，21 条 `exr` 没有逐题锚点，且 `Pg.` 是书上页码（source 里是 PDF 页 13–16），按题号最多配出「3 条对 21 条」，配了也是错的；⑥覆盖排除只改「应写」口径，提示词的地址索引仍列节地址（没改提示词，免得动模型输入），两者不一致是无害的；⑦`build:host-ui` 仍是沙箱 `spawn EPERM`（`src/client/host-ui-entry.js` 只 import 官方 Button/Input/Modal/Menu，本片没动它，`vendor/host-ui.cjs` 不受影响），发版前在能跑的机器上补一次。
- 回退：单 commit `git revert`（含 `client.js` 重建）；旧客户端不认识 `exercises`（多出来的字段直接丢掉），旧 Host 渲染的页面没有该属性，两端都退回原来的全章请求，不破坏任何既有动作。
- **CHANGELOG 草稿**：笔记页习题卡上的圆钮现在只生成**这一节这一组**的习题（产物标题也用这一组的名字），不再把整章习题都做一遍；「本章产物」菜单也能看到 HTML 产物了，不会只显示同名的旧 PDF；每节生成后的覆盖行不再把「节 / 图 / 表」算成该写却没写的地址，缺口只报真正的卡片。

## T-20261214-98 · 三枚笔记入口放进工具行「聊天」块右侧（保持两行）；顶条回归清爽

- 用户可感知：①阅读器**顶条**（书架 / 返回章节 / 标题 / 页码 / 定理索引 / 缩放 那一行）不再有「生成本章笔记 / 查看笔记 / 复习」；②它们出现在**下方工具行**里、「聊天」块（带「打开AI聊天」那个）的**右边**，单独一块，块头是「笔记」，三枚按钮与「打开AI聊天」同一套次按钮（`md-subbar-btn`），工具行仍是原来的两行；③顶条的「定理/定义」索引胶囊不再被挤成一个点——那一行不再需要给三枚按钮让位。
- 入口：`src/client/features/reader/reader.js`（顶条里删掉 `NoteTaskButton` / `NoteViewButton` 两处挂载；`md-reader-subbar` 里、`聊天` 那个 `md-reader-section` 之后新增 `data-label: 笔记` 的 `md-reader-section`，内挂 `NoteTaskButton`（`onOpen: props.onOpenNotebook`）/ `NoteViewButton`（`onOpen` + `review: false`）/ `NotesReviewButton` + `NotesReviewPanel`（`open`/`onToggle` 由新增的 `notesReview` state 控制，面板走既有 `PANEL_STYLE`，锚在 `.md-reader` 右上角）；新增 `import { NotesReviewButton, NotesReviewPanel } from '../notes/review.js'`；`client.js` 重建 **2,417.3 KB**）。
- 原因（用户 2026-12-14 10:0x：「我说的从来都只有主栏工具栏」＋ 截图圈出工具行里的「聊天 打开AI聊天」；10:1x 确认「对，而且保持两行」）：前两版我把入口先后挂到页签条末尾、页签条「聊天」块右端，都不是这条工具栏；真正的目标是 `md-reader-subbar` 第二行、「聊天」块右侧，且**不能把两行撑成三行**。
- 行为：这一块与「聊天」块同一行、同一套块头（`data-label`）与次按钮；只在章节目录页出现（产物 PDF、整本书不画）；复习面板从这一块打开，位置沿用旧的浮动面板（`.md-reader` 右上，宽 `min(560px, 100%-24px)`）。
- 契约：无路由 / 端点 / locale 键 / 存储键 / 事件名变化；`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node --check` 改动文件 + `client.js` / `index.js`；`note-view` **109**（入口不在顶条、在工具行；块顺序 task→view→review；块在「聊天」之后）；`note-task-client` **222**（按钮在工具行、章节 key 重挂）；`note-live-tab` **132**（顶条不再挂载入口、工具行把 `onOpenNotebook` 交下去）；全套 **150/150 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 0（16）。
- 风险 / 未覆盖：①**未真机**（沙箱打不开界面）：要看三件事——工具行仍是两行、`笔记` 块在「打开AI聊天」右边、顶条胶囊能读到文字；②窄窗口（约 1280）下第二行可能再折一行，需真机确认；③复习面板沿用旧的浮动位置（右上角），不是贴着按钮弹出；④`build:host-ui` 仍未跑（沙箱 `spawn EPERM`，本片没动 host-ui 入口与 vendor）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：「生成本章笔记 / 查看笔记 / 复习」挪到了阅读器下方工具行里、「聊天」块右边，单独一块「笔记」，和「聊天」同一身块；工具行仍是两行，顶条不再被挤——定理/定义索引胶囊重新能读到文字。

## T-20261214-99 · 习题星级不再被「同逻辑」压住（184 → 208px，缓存代号升 12）

- 用户可感知：习题页（`::: stmt` 题干框）右上角的难度星级不再被「同逻辑」按钮盖住——第五颗星完整可见。
- 入口：`src/host/html-render.js`（`DOCUMENT_CSS` 里 `.pdfdesk-box:has(> .pdfdesk-act-group) > .pdfdesk-box-label` 的 `padding-right` 184px → **208px**）；`src/host/routes/artifacts.js`（`HTML_RENDERER_VERSION` 11 → 12，让磁盘上已渲染的习题页按新样式重渲一次）。
- 原因（用户 2026-12-14 10:1x 复看：「习题的星星又被覆盖了」）：T-97 里这一处修过，但 T-97 随「笔记入口搬家」被整段回退，于是标签行又只让出 184px。动作组是 4 个 44px 按钮 + 3 个 4px 间距 = 188px、右偏 12px，实际要 200px；星级 `margin-left: auto` 顶到 `宽 − 184`，与按钮起点 `宽 − 200` 重叠 16px，正好吞掉第五颗星。208 = 188 + 12 + 8。
- 行为：只影响带动作组的题干标签行；`➤ 题干` 的文字区右侧留白变宽 24px，其余版式不变。打印页没有动作组，规则不匹配。
- 契约：无路由 / 端点 / locale / 存储键 / 事件名变化；`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。`HTML_RENDERER_VERSION` 只升缓存代号：磁盘上 `.html.meta.json` 全部变旧，下次打开各重渲一次 HTML（不跑 TeX、不动 md/pdf）。
- 验证（仓库根目录，exit 0）：`node --check src/host/html-render.js`；`html-render` **454**（184→208 的断言）；`artifact-html` **109**（三处 `renderer === 12`）；全套 **150/150 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 0（16）。真数据：`.dsh-scratch/note-example-probe/probe-stars.mjs` 用真产物 `代数学基础 第四章 习题四 解答.md` 渲染 → `padding-right: 208px` 命中、旧 `184px` 不再出现、10 个星级徽标、19 个动作组。
- 风险 / 未覆盖：①**未真机**：要重启插件实例后打开任一习题页看第五颗星（首次打开会重渲一次）；②窄页面上标签行文字区变窄 24px，长题头只多用一次省略号；③`build:host-ui` 仍未跑（沙箱 `spawn EPERM`，本片没动 host-ui 入口与 vendor）。
- 回退：单 commit `git revert`；`renderer` 留在 12 不会让旧客户端出错（旧客户端不读它）。
- **CHANGELOG 草稿**：习题页题干框右上角的难度星级不会再被「同逻辑」按钮压住，五颗星完整显示。

## T-20261214-100 · 「笔记」三枚按钮去掉外框，与同一行按钮同一套样式

- 用户可感知：「笔记」块里的「生成本章笔记 / 查看笔记 / 复习」不再自带方框，和同一行的「打开AI聊天」「单页」「连续」「关闭▾」完全同一套样式（32px 高、无边框、透明底，悬停才有淡底 + 发丝描边，按下态 accent 描边，禁用 55% 透明）。
- 入口：`src/client/app/theme.js`（把 `.md-reader .md-reader-subbar .md-reader-section .md-subbar-btn` 那五条规则（基础 / 悬停 / 聚焦 / `aria-pressed` / 禁用）的选择器列表各自扩成四支，追加 `.md-note-task-open` / `.md-note-view-open` / `.md-note-review-open`；声明一行未改）；`client.js` 重建 **2,419.1 KB**。
- 原因（用户 2026-12-14 10:2x 截图：「生成本章笔记、查看笔记、复习 外面的框去掉，和其它的按钮保持一致」＋「先查清楚其它的是用的什么样式再下手」）：`KitButton` 走宿主 `Button` 时会把 `md-btn-*` 类名**全部丢掉**，只留非 `md-btn` 前缀的类（`shared/kit.js:33-34`）。同一行其它文字按钮带的是 `md-subbar-btn`，于是吃到 `.md-reader-section .md-subbar-btn` 那条「32px 无边框」规则；这三枚只带 `md-note-*-open`，规则不匹配，回落到宿主 `size:'sm'` 的默认小按钮 —— **28px + 内嵌发丝描边**，就是截图里那三个方框。
- 行为：只改这一行里的这三枚；同一组件的其它挂载点（侧栏 `.md-side` 的笔记行）不在 `.md-reader-subbar .md-reader-section` 作用域内，样式一字未动；按钮的图标、文案、点击行为、禁用条件全不变。
- 契约：无路由 / 端点 / locale 键 / 存储键 / 事件名 / DOM 变化（只动 CSS 选择器列表）；`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node scripts/build-client.mjs --out client.js` → 0（2,419.1 KB）；`node test/client-build.test.mjs` → 0（16）；`note-theme` 49 / `theme-scope` 17 / `workspace-split` 316 / `note-view` 109 / `note-task-client` 222 / `note-live-tab` 132；全套 **150/150 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**；`arch` 0；`check-routes` 0。产物核对：`client.js` 里该规则的四支选择器齐全（`.md-subbar-btn` + 三个 `md-note-*-open`）。
- 风险 / 未覆盖：①**未真机**：重启后看这三枚是否与「打开AI聊天」同高同色、悬停只变淡底；②`zen` 主题下宿主按钮自带的外阴影是否已被 `box-shadow: none` 覆盖——规则里已写，但只能真机确认；③若宿主后续给 `Button` 加内嵌描边，这条规则仍能压住（特异性 0,4,0），但需要再核对一次。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：「笔记」里的三枚按钮去掉了多余的外框，和同一行其它按钮完全一样的样式。

## T-20261214-101 · 一段例子并成一张大卡（卡头「全部收起/展开」）、例子恢复折叠、修组钮重合、例 N–M 的答疑落到组首

- 用户可感知：①**一段连续的例子现在是一张更大的卡**，卡头一行写「例 1–5 · 第 1–2 页」，右边一颗「全部收起 / 全部展开」圆钮（只折正文，卡片和标题都在）；②**每条例子的正文恢复折叠**——默认收起，点标题展开那句「怎么用」（正文仍是一句话，不抄原文）；③每条例子保留自己的眼睛（单条隐藏）与各自折叠；④**修好图标重合**：段首那张卡上的组钮不再压在「按例子的证明 / 生成习题」上面（组钮移到标题行下方 28px 的独立一行）；⑤针对「一段连续例子」的答疑，收入笔记时能落到这段例子的**第一条地址**。
- 入口：
  - `src/host/note-projection.js`（`exampleCalloutMarkdown` 改发 `> [!例子]-`，正文仍只有那一句；`markExampleGroups` 给 `exampleGroup` 加 `label`（`exampleGroupLabelOf`：起止例号 + 页码区间）与 `key`（组首 block id），`exampleSpanOf` 把编号/页码带进 span；新增 `deferExampleGroupReaderBlocks`：组首地址上的读者卡（qa/walk/check/guide-gap）连同 Markdown 块移到整组末卡之后，单例组不动）。
  - `src/host/html-render.js`（`groupLabelOf` / `groupKeyOf` 校验后由 `exampleGroupOf` 挂到描述符；`exampleGroupHead` 在 `actions && 折叠卡 && pos ∈ {first, only}` 时于 `<summary>` 之前插入 `<div class="pdfdesk-co-grouphead">`；折叠卡不再画旧的 `hide/restore-example-group` 圆钮；`BRIDGE_SCRIPT` 新增 `toggle-example-group`，**纯页面行为**（不发消息、不 POST）：`[data-pdfdesk-run]` 的 `<details>` 全开则全收、否则全开，并按状态改写按钮文案；CSS 加组头行、首卡圆钮下移与「大卡」边框衔接；`:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act))` 把 82px 那条提到 0,7,0，修掉重合）。
  - `src/host/answer-card.js`（`resolveReferences` 多地址分支前新增 `consecutiveExampleRun`：命中全是 `例`、编号同前缀且连号、索引内不夹别的条目 → 取编号最小那条的地址；跳号 / 混 kind / 单条完全走原逻辑）。
- 原因（用户 2026-12-14 10:3x 两张截图：「例子不能展开收起了，也不能整体展开收起」「有一个例子的右上角的图标还有重合」「我问的那个问题就应该由模型识别之后挂到整体的例子卡片的下面」，并用问询确认了三条口径：恢复折叠 / 组本身是一张大卡且卡头一颗「全部收起-展开」/ 回答挂到组首地址并显示在整组之后）：T-93 把例子改成了常驻展开、T-95 只做了「视觉并卡 + 整组隐藏」，所以既没有可折的正文，也没有「展开/收起」；重合则是 `.pdfdesk-example-group-act` 的 82px 规则（0,5,0）被 56px 那条（0,6,0）压掉。
- 行为：组头只出现在**折叠卡**上（`actions` 且 `details`），非折叠卡仍用旧的整组隐藏圆钮；`toggle-example-group` 永不写笔记本，因此「收起」不会改数据；「收入笔记」只对**同一类、连号、索引相邻**的多条例子收敛，其它一律维持原有歧义判定（宁可不落，不猜）。
- 契约：无路由 / 端点 / locale 键 / 存储键 / 事件名变化；`pdfdesk:act` 只多一个**纯页面**动作值 `toggle-example-group`（不发消息）；投影描述符 `exampleGroup` 增加 `label`/`key`（加法）。`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node --check` 三个改动文件 + `src/host/**` 全量；`note-projection` 322→**332**；`html-render` 454→**471**；`answer-card` 85→**92**；`note-html` **112**（两条「例子永不折叠」的旧断言改成折叠 + 组头）；`note-task` 248；全套 **150/150 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 0（16，本片没改客户端）。真数据（`.dsh-scratch/note-example-probe/probe-render-after.mjs` 渲染 `卓里奇数分二/c19`）：折叠例子卡 **24**、非折叠例子 **0**、组头 **8**、`toggle-example-group` **8**、`data-pdfdesk-run` **32**、旧的 `hide-example-group` **0**，组头实测为「例 1–5 · 第 1–2 页 / 全部展开」。
- 风险 / 未覆盖：①**未真机**（沙箱打不开界面）：要重启后看——例 1–5 是一张带卡头的大卡、点卡头能整组收起/展开、单条点标题能展开、段首那三个圆钮不再重叠；②组头是 `<summary>` 的兄弟，收起时可见依赖 Chromium 对 `<details>` 内非 summary 兄弟的渲染（已加兜底规则，Firefox 需另测）；③**c19 的真实会话仍会 no-address**：该章 `例 1/2/3/5` 在 §18.1 与 §18.2 各出现一次（`thm-ex-1` 与 `thm-ex-1-s2`），`referenceEntries` 在「命中不唯一」处就先判歧义，收敛规则到不了——需要单独决定「重复编号怎么落」（按页序取最先 / 让回答带地址 / 用读者当前所在节），本片未动；④英文书条目印 `Example N`，组头文案固定印「例」（未做英文组头）；⑤`build:host-ui` 仍未跑（沙箱 `spawn EPERM`，本片没动 host-ui 入口与 vendor）。
- 回退：单 commit `git revert`；`toggle-example-group` 在旧页面不存在，旧客户端不受影响。
- **CHANGELOG 草稿**：一段连续的例子现在是一张带卡头的大卡，卡头一颗「全部收起 / 全部展开」；每条例子的正文恢复折叠，点标题展开；单条的眼睛还在；段首那几个圆钮也不再挤在一起了。针对一组例子提问的回答，收入笔记时会落在这一组的第一条下面。
- 追加（11:1x，用户纠正口径）：「按页序取最早」改成**按答案里的限定语**——答案写「章首 / 本章开头 / 一开始 / 最前面 / 开头」时，重复编号的「例」才取页序最早那条；没有这类限定语就仍判歧义、不落（不替读者猜）。实现：`answer-card.js` 新增 `OPENING_QUALIFIER` 与 `referenceHit`，`resolveReferences` 只在 `kind === 'ex'` 且限定语为真时消歧；其它 kind 完全不动。`answer-card` 92→97 条，全套 150/150、T1/T2 0/0、arch 零 diff。真数据：`卓里奇数分二/c19` 的「章首例 1–5 …」→ `thm-ex-1`（p1，另一条是 p16 的 `thm-ex-1-s2`）；把「章首」删掉 → 仍空。

## T-20261214-102 · 收入笔记落不下去时给输入框：读者用一句话说明落点，由模型在隐藏分支判定并写卡

- 用户可感知：①「收入笔记」落不下去时，那一行不再只给一句看不懂的红字，而是就地出现输入框：`没找到落点，告诉我放到哪个条目：[ 例 1 / 定理 4.1.1 / 习题二 ] [放到这里]`；②可以写**任意人话**（「放在五个例子后面」），提交后交给模型判定落点，**在隐藏分支里跑**——聊天历史不新增任何消息；③成功 → 这一行变成「已收入 · 放到「<条目名>」下面」，笔记页自动刷新出现那张卡；④失败 → 「没找到落点：<原因>」，输入框保留你的话可再试。
- 入口：
  - `src/client/features/chat/card.js`（`answerCardFailureCode` 认出 `no-address`；新增 `startLocateTask` / `locateTaskBody` / `nextLocateDelay` / `locateTaskTitle` / `locateTaskError`，轮询复用 notes 侧既有 `listNoteTask` 节奏，15 分钟上限）。
  - `src/client/features/chat/pane.js`（`ChatAnswerCard`：`locate` / `position` / `placing` / `locateTaskId` / `placed` 状态，`data-locate=ask|failed` 表单 + 「放到这里」按钮（空输入 disabled、Enter 同提交），成功调既有 `onRefresh` 重读笔记本，全程不 `sendDraft`、不建会话）。
  - `src/host/note-task.js`（新 `kind: 'locate'`：`locateTaskPrompt` 把读者原话 + 本章地址索引交给模型，要求只回 `地址：<P4>`；`parseLocateAnswer` 严格解析；`runLocateTask` 用 `isNoteAddress` + `buildNoteIndex().byAddress.has` 双校验，再 `validateNotePatch` + `upsertCard` + `writeNotebook` 写一张 `qa` 卡（`fields.question` = 读者原话，`fields.answer` = 回答原文）；日志 `noteLogRecord` 记 `address/title/hint/card`，`noteTaskFromLog` 支持重启回放；`liveStartOf` 同 text+hint 单飞）。
  - `src/host/routes/notes.js`（`/pdfdesk/note-task` 透传 `kind:'locate'` + `text`(≤20000) + `hint`(≤200)，body 上限 64KB→256KB；`GET` 任务新增可选 `address` / `title`；`/pdfdesk/answer-card` 另接受可选 `position`（≤200，人话直接解析的快速通道，**当前客户端未使用**，留作以后）。`client.js` 重建 **2,427.7 KB**）。
- 原因（用户 2026-12-14 11:2x～11:4x：「落不下去怎么办？我认为可以由人告知模型想要把卡片落到什么位置，而不是像现在这样直接报错」「应该给我一个输入框…现在"点开条目再问"我根本不知道是什么意思」「肯定要交给 AI 啊，因为人的描述是模糊的，不一定是"例子 2"，而可能是"放在五个例子后面"之类的描述」）：原来的收入路径只靠答案正文里的引用（`resolveNoteAddress`）反推地址，人话一模糊就 400 `no-address`，界面只剩一句让人猜的红字；而真正能读懂「五个例子后面」的只有模型。
- 行为：locate 只写一张 `qa` 卡，不碰其它块；模型没给地址或给的地址不在本章索引 → 任务 `failed`（`address-unknown`），**一个字都不写**；同一回答 + 同一句话重复提交只跑一个任务；超时沿用 `NOTE_TASK_TIMEOUT_MS`。
- 契约：`POST /pdfdesk/note-task` 新增 `kind:'locate'` 与 `text`/`hint` 两个 body 字段；任务对象新增可选 `address`/`title`；错误码新增 `bad-hint`（`bad-text`/`invalid-kind` 沿用既有）；该路由 body 上限 64KB→256KB；`/pdfdesk/answer-card` 新增可选 `position`。**无新端点、无新 locale 键**（错误文案在 Host 侧），`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node --check` 四个改动文件 + `client.js` / `index.js` + `src/host/**` 全量；`note-task` 248→**283**（locate 202、hint 超长 400、`地址：thm-ex-1` → done 且 notebook 出现 qa 卡且响应带 address/title、空地址 → failed `address-unknown` 且不写卡、同 hint 单飞、重启回放、提示词无反引号）；`routes-notes` 125→**140**；`chat-card` **294**；`chat-pane` **385**；全套 **150/150 FILES, FAILED 0**；T1 **0/0** / T2 **0/0**（顺手修了 4 处新代码的 JSDoc/窄化）；`arch` 0；`check-routes` 0；`client-build` 0（16）；`check-keys` / `check-deps` 0。
- 风险 / 未覆盖：①**未真机**：要重启后手动制造一次「落不下去」（问一个没有条目引用的泛问题），看输入框、提交、刷新、成功行；②这一步**会花一次模型调用**（隐藏分支，超时 15 分钟）；③`answer-card` 的 `position` 暂无调用方，属预留，若确定不要可一处删除；④`qa` 卡的 `question` 用读者原话、`answer` 用回答原文，读者若想改文案目前只能在笔记里编辑；⑤`build:host-ui` 仍未跑（沙箱 `spawn EPERM`，本片没动 host-ui 入口与 vendor）。
- 回退：单 commit `git revert`（含 `client.js` 重建）；旧客户端不会提交 `kind:'locate'`，旧 Host 会以 `invalid-kind` 拒绝，互不破坏。
- **CHANGELOG 草稿**：收入笔记落不下去时，现在可以自己说一句「放到哪」（比如「放在五个例子后面」），由模型判定落点并写进笔记；整个过程不占用聊天记录，失败会保留你写的话。

## T-20261214-103 · 「全部展开」上到标题行、例子组标签降为标题下说明、按例子的证明与检验理解同款

- 用户可感知：①例子组卡片右上角的「全部收起 / 全部展开」不再压在「按例子的证明 / 生成习题」两枚圆钮上，也不再在标题下面另起一行——它现在就在卡片**标题行右端**，整组收起时也看得见；②组标签「例 N–M · 第 x–y 页」留在标题下方当灰色说明（折叠时不显示）；单条例子不再重复印自己的编号，只保留标题行里的「全部展开」；③「按例子的证明」这张答案卡补上外框、内边距、圆角和底色，标题改成与「检验理解」同一套（发丝虚线、550 字重），两张答案卡从此同款；④里面按步骤的虚线框一行没改。
- 入口：
  - `src/host/html-render.js`：`exampleGroupHead` 拆成 `exampleGroupLabel`（只在 run 的 first 卡、且 key+label 都有效时画说明行）与 `exampleGroupToggle`（first/only 卡画标题行药丸，仍是纯页面动作 `toggle-example-group`）；`renderBlockquoteOpen` 把 toggle 放进 `<summary>`，标题用 `pdfdesk-co-title-text` 包一层，说明行仍在 summary 之前；CSS 把 `.pdfdesk-co-grouphead` 改成标题下说明行、新增标题行 flex 与药丸规则、删掉首卡圆钮下移 28px 的规则；新增 `.pdfdesk-co--proof:has(> .pdfdesk-walk)` 的卡片外框与标题发丝虚线规则（步骤 `.pdfdesk-walk*` 未动）。
  - 说明：Chromium 先画 `<details>` 的 `<summary>`，非 summary 兄弟画在后面，所以旧的 head 行实际落在标题下面、药丸正好压在圆钮上；桥接脚本原本就对 summary 内的按钮做了 `preventDefault/stopPropagation`，按药丸不会连带折叠。
- 契约：无路由/端点/locale/存储变化；`pdfdesk:act` 动作集合不变（`toggle-example-group` 仍不写 notebook）；HTML 结构变化只在笔记页（`actions` 开启）——产物页/打印页 `actions=false`，Markdown 不变。
- 验证（仓库根目录，exit 0）：`node test/html-render.test.mjs` **471→474**（旧「head row」断言改成「说明行在标题下 + 药丸在标题行」，加单例 run 与按例子的证明外框/步骤保留断言）；`node test/note-html.test.mjs` **112**（单条例子的 summary 断言改成带药丸）；全套 **150/150 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 零 diff（`124/2/1503/1503/53/105`）；`check-routes` 0。真数据 `卓里奇数分二/c19`：`toggle-example-group` **8**、说明行 **4**（只给 2 条以上的 run），首卡 HTML 为说明行在 summary 之前、药丸在 summary 内；walk 卡仍是 `--proof` 且直接子节点有 `pdfdesk-walk`。
- 风险 / 未覆盖：①**未真机**（沙箱起不了 Chromium）：要重启插件实例后看 1280 / 1600 / 1920 三档标题行是否挤、深色模式是否正常；②单条例子（`--only`）现在标题行带「全部展开」药丸（以前是标题下面一行）；若觉得单条不需要这颗药丸，删 `exampleGroupToggle` 的 `only` 分支即可；③新增内层 span `pdfdesk-co-title-text`，产物页不受影响；④`.pdfdesk-co--proof:has(> .pdfdesk-walk)` 依赖 `:has`（Chromium 105+），Firefox 需另测。
- 回退：单 commit `git revert`；纯 CSS/HTML 结构变化，不迁移数据。
- **CHANGELOG 草稿**：例子卡片的「全部收起 / 全部展开」移到了标题行右端，整组收起时也看得见，也不再和「按例子的证明 / 生成习题」两枚圆钮叠在一起；成组例子的「例 N–M · 第 x–y 页」变成标题下的一行小字；「按例子的证明」现在和「检验理解」是同一张卡，里面的分步框保持原样。

## T-20261214-104 · 聊天侧写 notebook 后，已打开的笔记页重新读一次

- 用户可感知：点「加载卡片」变成「已加载」后，右侧已经打开的「笔记」页会立刻重读并把那张卡显示出来；「收入笔记」成功、locate 落点成功、回答自动写回也一样。以前这些写入只刷新聊天自己的 notebook 探针，笔记页要切走再切回（或重新打开）才看得到。
- 入口：
  - `src/client/app/panes/reader.js`：新增 `markNoteWritten`（`setNotePageRevision(value => value + 1)`，与页面自己的隐藏/恢复共用同一个计数器），作为 `onNoteWritten` 传给 `SplitWorkspace`。
  - `src/client/features/workspace/split.js`：`SplitWorkspace` / `SplitPane` 透传 `onNoteWritten`，两半窗格与 `ChatPane` 都拿得到。
  - `src/client/features/chat/pane.js`：`ChatPaneBody` 新增 `markNoteWritten(writtenBook, writtenCode)`——只有写的就是本窗格这一章（`props.bookId` / `props.code`）才上调 revision，聊天切到别的章时不会误重挂本页；`ChatAnswerCard.load`、locate 的 done 分支、`ChatIncome` 的两条写路径（直接插入 / absorb 完成）、自动写回（N6b-3）都在写成功后调用。
- 原因（用户 2026-12-14 12:3x 两张截图：「看似答疑已加载，实则未加载，需要修复」「上一个的问题似乎是没有重新加载html的原因」）：真实数据里 `c19.json` 的 `blk-129` qa 卡已在 12:37:42 写进 `card-thm-ex-1`，Host 渲染出的笔记页也**有**这张卡（在例 5 之后、定义 1 之前）；缺的只是已打开笔记 stage 的重读——它的 key 是 `notePageRevision`，而聊天侧写成功后没有碰这个计数器。
- 行为：上调 revision 只重挂笔记 stage 并重读 HTML，不打开笔记页签、不写 notebook、不发聊天消息；`client.js` 重建 **2,429.0 KB**。
- 契约：新增的是组件 props（`onNoteWritten`），不是路由/事件名/存储键；arch 快照零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node test/chat-pane.test.mjs` **385→390**（load / income 两写 / locate / 跨章守卫 / 两个调用点）、`node test/workspace-split.test.mjs` **316→317**（三个透传点 + reader 计数器）、`node test/chat-card.test.mjs` **294**；`node --check` 三个改动文件；`node test/client-build.test.mjs` 16 全过；全套 **150/150 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0；`check-routes` 0。
- 风险 / 未覆盖：①**未真机**：重启后点一次「加载卡片」，看右侧笔记页立即出现卡片；②重挂笔记 stage 会把该页滚动位置归零（与现有隐藏/恢复一致），若希望保留滚动要改成 iframe 内部刷新（更大改动，未做）；③「加载习题」写的 `exercise` 块按 2026-12-14 的规则不再渲染，所以没有接这颗刷新；④聊天切到另一章、而另一半窗格正显示那一章的笔记页时，这次写入不会重挂那一页（刷新只跟读者当前章绑定；要覆盖需把写入章也带上 revision，属另一个决定）。
- 回退：单 commit（含 `client.js` 重建）；旧客户端不传 `onNoteWritten`，Host 无感。
- **CHANGELOG 草稿**：点「加载卡片」显示「已加载」之后，右侧笔记页会马上把那张卡显示出来，不用再切走切回；「收入笔记」和「放到这里」成功时也一样。

## T-20261214-105 · 答疑卡改成「问题：…？」+ 问题在哪 / 要点，并加「在答疑里看」

- 用户可感知：①答疑卡的标题不再是它挂在哪个条目下（以前是「例 1 …」），而是这张卡自己的问题——`问题：例子有什么用？`，疑问句由模型判定，页面只保证 `问题：` 前缀和结尾的问号；②卡身只剩两行：`问题在哪：不明确这些例子的作用`、`要点：例子是渐近展开的简单示范，是为后文做准备，本身没有额外结论。`；不再印 位置 / 卡在哪 / 一句话 / 检验；③卡末多一条蓝色链接「↗ 在答疑里看」，点了打开本章答疑并滚到带这个条目地址的回答（有 SVG 图标的话这版先用文字链接，`::before` 一个 ↗）；④答疑里继续展开细节（伽利略变换等），卡片只做提炼。
- 入口：
  - `src/host/note-projection.js`：`qa` 的字段映射改成 `stuck→问题在哪`、`answer→要点`（`lens`/`why`/`position`/`check` 仍存但不印）；新增 `qaTitleOf`（`问题：` 前缀、单行、结尾补「？」、≤40 字）+ `QA_TITLE_PREFIX`/`QA_QUESTION_LIMIT`；`renderCallout` 对 `qa` 用问题当标题、`page: 0`、丢掉 intent 标签，并在有可寻址地址时追加 `[在答疑里看](#chat-<地址>)`；只有标题没有卡身的 qa 卡也能渲染。
  - `src/host/answer-card.js`（`answerCardPrompt`）与 `src/host/note-task.js`（`absorbTaskPrompt`）：输出改成 `question`（≤20 字疑问句，以「？」结尾，不写「问题：」前缀）、`stuck`（≤30 字，问题在哪）、`answer`（≤80 字，保留具体对象/公式/结论，不写步骤/检验题/空话），整卡 ≤130 字；禁 position / check；两处都给一条正例。
  - `src/host/html-render.js`：桥接脚本给 `a[href^="#chat-"]` 加一个点击分支——校验地址后向父页发 `{ type:'pdfdesk:act', action:'open-chat', address, text:'' }`，不发 `#addr-…` 的打开消息；CSS 加 `.pdfdesk-doc a[href^="#chat-"]` 的安静文字链接样式（12px、`--note-link`、6px 圆角、hover 淡底 + 下划线），打印时整行隐藏。
  - `src/client/features/chat/act-queue.js`：新增纯函数 `requestChatFocus` / `peekChatFocus` / `takeChatFocus` / `clearChatFoci`（按 chapter key 存卡地址，15 秒 TTL，新链接覆盖旧链接）。
  - `src/client/app/panes/reader.js`：`dispatchPaneAct` 新增 `open-chat`（在 `address-bridge.js` 的 `BRIDGE_ACT_PANE_ACTIONS` 登记）：存 focus 并调用既有 `revealChat` 点亮/打开本章聊天，再发一次既有的 `pdfdesk:html-action` 事件当 nudge（聊天已经是点亮页签时，单纯 activate 不改状态，pane 不会重跑 focus effect）；不排进聊天队列、不发模型。
  - `src/client/features/chat/pane.js`：`ChatPaneBody` 读 focus——不在答疑槽先 `setSlot(chatSlotOf('qa'))`；等该槽有会话、消息渲染后，找 `li[data-address="<地址>"]` 的最后一条，`scrollIntoView({ block: 'center' })` 并消费 focus；找不到（回答在别的会话）就只停在答疑，不猜。
- 原因（用户 2026-12-14 12:5x：「题目名字应该是『问题：例子有什么用？』这个由AI判断，不变的只有问题与疑问句格式；位置多余说；不要什么卡在哪，一句话，检验；就忠实地，像记笔记一样记上去…短、简明扼要，先用一句话说明问题在哪…再提炼出最关键的东西，一句话…给一个超链可以点击跳转到答疑聊天对应位置…答疑里会相对展开…卡片里则相当于一个总结提炼」）：原来的两条提示词都要求 position/stuck/answer/check 且整卡 ≤200 字，投影又把 `answer` 印成「一句话」，所以卡必然退化成「示范了…三步」这类空话，既没有题目，也没有回到答疑的入口。
- 行为：链接按**条目地址**定位，不存会话 id/消息 key——重启、重答、重开会话都不影响；同一条目下有更新的回答时，会滚到最后一条。定位失败不弹错误，只把聊天停在答疑。
- 契约：qa 卡的 Markdown 标题/字段变化只影响笔记页（产物页/打印页不渲染 qa 卡）；新增 `open-chat` 一个 pane act（`pdfdesk:act` 的 action 值，无新 message type）；`/pdfdesk/*` 路由、locale、存储键、事件名均未变；`arch-snapshot` 零 diff（`124/2/1503/1503/53/105`）。
- 验证（仓库根目录，exit 0）：`node test/note-projection.test.mjs` **331→332**（新标题/两行字段/无 位置·检验/回答疑链接）；`html-render` **474→476**（`#chat-` 链接点击 → `open-chat`、链接 CSS 与打印隐藏）；`answer-card` **97**（新提示词三字段、≤130 字、禁 position/check）；`note-task` **283**；`chat-act-queue` **36→44**（focus 存取/过期/覆盖/章节隔离 + reader/pane 接线 + 已点亮时的事件 nudge）；`act-bridge` **69**（pane 动作清单含 `open-chat`）；`chat-chapter` **86**（第 5 处 `setSlot` 是链接点击）；`chat-pane` **390**；全套 **150/150 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 16 全过；`client.js` **2,432.2 KB**（T-104 单独重建时为 2,429.0 KB，以本片最终为准）。真数据 `卓里奇数分二/c19`：旧 qa 卡渲染为「问题在哪 / 要点」+「在答疑里看」，无 位置/检验；无头 Edge 截图核对 560px 宽（`.dsh-scratch/preview/c19-qa-560.png`）。
- 风险 / 未覆盖：①**未真机**：重启后点一次「在答疑里看」，看是否切到答疑并滚到该条回答（笔记页与聊天同章时；回答在别的会话时只停在答疑）；②旧 qa 卡没有 `question`，标题仍是条目名——要看到 `问题：…？` 需要新生成一张卡（同一地址再收入会多一张卡，删卡目前只能在笔记本数据里做）；③`#chat-` 链接是文字链接（`↗ 在答疑里看`），不是 SVG 按钮；若坚持 SVG 按钮，需要渲染器给 qa 卡单独输出一个元素并加样式，改动会多一处；④15 秒 TTL 内找不到行就放弃，不重试。
- 回退：单 commit（含 `client.js` 重建）；旧页面没有 `#chat-` 链接，旧客户端不认 `open-chat`（`readActMessage` 拒绝），互不破坏。
- **CHANGELOG 草稿**：答疑卡现在是一张真正的笔记：标题是这条回答自己的问题（如「问题：例子有什么用？」），下面只有「问题在哪」和「要点」两行，末尾有「在答疑里看」回到聊天里那条回答；答疑里的展开内容不再被压进卡片。

## T-20261214-106 · 答疑卡的「在答疑里看」改成右下角按钮（T-105 的 #chat- 链接版已废弃）

- 用户可感知：答疑卡的**右下角**有一颗 `↗ 跳到这条回答` 按钮（1px 描边、6px 圆角、12px 字、悬停淡底），点它切到本章「答疑」并滚到这张卡对应的回答；原来正文末尾的蓝色链接删掉。按钮是普通页面动作按钮，走的是和「眼睛」同一条已验证的 `data-pdfdesk-action` 通道。
- 入口：
  - `src/host/note-projection.js`：`qa` 的 callout 类型从 `说明` 改成 `答疑`（同一 `remark` 色板，外观不变，只是页面能认出这张卡）；不再往卡身追加 `[在答疑里看](#chat-…)` 链接。
  - `src/host/html-render.js`：`CALLOUT_STYLES` 新增 `答疑`；打开钩子把这张卡的地址压进 `env.pdfdesk.chatStack`，关闭钩子在有 bridge（`actions`）时输出 `<div class="pdfdesk-co-chat-row"><button class="pdfdesk-chat-jump" data-pdfdesk-action="open-chat" data-pdfdesk-address="…">↗ 跳到这条回答</button></div>`，按钮在卡身之后、右下对齐；打印隐藏整行；删掉 `#chat-` 链接的桥接分支与链接 CSS。
  - `src/client/features/chat/pane.js`：focus 命中该地址的行时滚到它；**找不到时退回最后一条 assistant 消息再滚**（旧卡的回答消息不一定带 `data-address`），保证按钮总有落点。
- 原因（用户 2026-12-14 13:0x：「现在的超链没有功能，改用按钮，放在卡片右下角的位置，跳转到聊天的对应位置」）：文字链接的点击没有被可靠地转成聊天定位，且旧卡的消息行不一定带地址；按钮 + 地址 + 最新回答兜底把这条链路收敛到与藏块/恢复完全相同的动作通道。
- 行为：按钮只在笔记页出现（打印/产物页无 bridge 不画）；点击不写 notebook、不发模型，只把聊天切到答疑并滚动。
- 契约：`open-chat` 仍是 T-105 登记的那个 pane act；新增的是 `答疑` 这个笔记 Markdown 的 callout 类型（只影响笔记页内部渲染，`arch` 不动）；无路由/locale/存储键变化。
- 验证（仓库根目录，exit 0）：`html-render` **476→479**（答疑卡按钮 markup、无 bridge 不画、按钮 CSS、打印隐藏、按钮点击 → `open-chat`）；`note-projection` **332**（qa 为 `[!答疑]`、正文无链接行）；`note-html` 112；全套 **150/150 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 16；`client.js` **2,432.6 KB**。真数据 `卓里奇数分二/c19`：旧 qa 卡渲染成「问题在哪 / 要点 + 右下角跳到这条回答」，无「在答疑里看」文字链接；无头 Edge 560px 截图 `.dsh-scratch/preview/c19-btn-560.png`。焦点兜底也找不到回答时，控制台记一行 `[pdfdesk:chat-focus] no answer for <地址>`，方便真机定位。
- 风险 / 未覆盖：①**未真机**：重启后点按钮，看是否切到聊天页签并滚到该条回答；②旧卡若消息行没有地址，会落在**最新一条回答**（不是精确到某条），这是兜底而不是猜；③按钮是文字 + SVG 箭头，不是纯图标按钮；若想要纯图标/其他图标可换一条 path。
- 回退：单 commit（含 `client.js` 重建）；旧的 `#chat-` 链接页在新 Host 下不再生成，旧客户端只会在旧页面上看到死链，不影响其它动作。
- **CHANGELOG 草稿**：答疑卡右下角多了一颗「跳到这条回答」按钮，点它回到聊天里这张卡对应的回答；原来的文字链接去掉了。

## T-20261214-107 · 「去习题会话生成」先新建一个习题会话，不再续用附件题的旧会话

- 用户可感知：笔记页习题卡右上角的「去习题会话生成」现在**先开一个干净的习题会话**，再把这一组习题的请求发给它；以前它把请求塞进「习题」槽当前那条会话——如果那条会话里刚做过一道附件题，模型会顺着附件题回答，书本上的题反而没做。
- 入口：`src/client/features/chat/pane.js` 的队列分支：`exercise-product`（即 `exercise-ask`）且习题槽已有会话时，先 `prefix.create('session', exerciseSlot)`，**创建成功后才** `beginExerciseTurn(text, …)`；创建失败只记日志并让这次点击继续停在队列里，绝不退回旧会话；习题槽本来没有会话时仍走原来的自动创建。其它 family（拆解/检验）不动。
- 原因（用户 2026-12-14 13:1x：「我先让AI解了一个附件题，再通过按钮让其解了书本上的习题，现在就变成这样了…书本上的习题没有解，反而是把附件的再解了一遍，这个按钮应当新建一个习题会话的」）：`beginExerciseTurn` 只把请求挂到当前槽位，槽位的 `effectiveId` 仍是附件那条会话，隐藏请求就发进了附件上下文。
- 行为：一次「去习题会话生成」= 可能新建一条习题会话 + 一次请求；点击不写 notebook、不改路由；同一章多次点击会留下多条习题会话（这是这次的预期，不是回归）。
- 追加（2026-12-14 13:2x）：只创建还不够——新会话的 row 进入会话索引前，`effectiveId` 可能仍是旧会话，请求会被提前发到旧会话。现在 `beginExerciseTurn` 把新建的 id 记进 `pendingExerciseRequest.session`，发送 effect 只在 `effectiveId === pending.session` 时发；自动创建/拆解/检验的请求 `session` 为空，行为不变。
- 契约：只用现有的「新建<模式>会话」动作（`prefix.create('session', …)` / `onCreateChatSession`），无新路由/locale/存储键；`arch` 零 diff。
- 验证（仓库根目录，exit 0）：`chat-action` **53**（队列入口改为 `slot`/`kind`/`link` 局部量 + 新会话分支）、`chat-act-queue` **46**（「先建会话再排队」+「只发在新建会话里」断言）、`chat-pane` **390**、`chat-chapter` **86**；全套 **150/150 FILES, FAILED 0**；T1/T2 **0/0**；`client.js` **2,433.9 KB**（追加后重建）。
- 风险 / 未覆盖：①**未真机**：重启后在附件题会话之后点一次「去习题会话生成」，确认切到一条新的习题会话且请求里是这本书的习题；②每次点都新建会话，习题槽会积累多条会话；③创建会话失败时请求留在队列，用户再点一次会重试（控制台有 `[pdfdesk:exercise-ask] new session failed:` 日志）。
- 回退：单 commit（含 `client.js` 重建）；旧客户端没有这条分支，行为回到旧逻辑。
- **CHANGELOG 草稿**：笔记页的「去习题会话生成」现在会先开一条新的习题会话再发请求，不会再把书本习题塞进刚才的附件题会话里。

## T-20261214-108 · 非 details 卡片的 SVG 圆钮对齐标题行（去掉标题的 8px 顶距）

- 用户可感知：定义、定理、引理、答疑、习题这些卡片的右上角圆钮（按例子的证明 / 生成习题 / 眼睛 / 去习题会话生成）现在和标题文字在同一条线上，和「按例子的证明」那张卡一样；以前它们比标题行高 7px，看起来「略微向上」。卡片顶部同时紧了 8px（原来标题上面多出一段空白）。
- 入口：`src/host/html-render.js` 的 DOCUMENT_CSS：在 `.pdfdesk-doc .pdfdesk-co > p { margin: 8px 0; }` 之后补 `.pdfdesk-doc .pdfdesk-co > .pdfdesk-co-title { margin-top: 0; }`。不新增类名、不改 DOM。
- 原因：非 `<details>` 卡片的标题行是一个 `<p class="pdfdesk-co-title">`，卡片正文的 `> p` 规则（0,2,1）压过了标题自己的 `margin: 0 0 8px`（0,2,0），给它加了 8px 顶距；而右侧圆钮是绝对定位在 `padding + 1px` 上的，于是标题比按钮低 7px。例子卡片的标题是 `<summary>`，不匹配 `> p`，所以一直是对的——这正是用户看到的「按例子的证明对齐、定义之类的略微向上」。无头 Edge 实测（真实 c19 页）：定义卡 titleTop 21 / buttonTop 14（−7）；例子卡 8.5 / 9.5（+1）。
- 行为：所有卡片标题行顶距 0，圆钮仍在 `padding + 1px`；修后所有卡片 titleTop 13 / buttonTop 14（+1），例子 8.5 / 9.5，答案卡 13 / 14，完全一致。
- 契约：纯 CSS，无路由/locale/存储/DOM 变化；本片不改客户端（`client.js` 由 T-107 追加重建为 **2,433.9 KB**，与本片无关）。
- 验证（仓库根目录，exit 0）：`html-render` **479→480**（新增「标题行不吃正文段落顶距」断言）；全套 **150/150 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0；`check-routes` 0；无头 Edge 560px 截图 `.dsh-scratch/preview/c19-align-crop.png`，几何量测（`c19-geom2.html`）逐卡核对。
- 风险 / 未覆盖：①**未真机**：重启后看深色与打印；②这条规则同时作用于产物页（`.pdfdesk-doc` 的 callout 也是 div），产物页的标题行也会上移 8px，属于同一处修正；③若某类卡片原本依赖这 8px 顶距（视觉上暂无），会显得更紧——目前只有标题受影响，正文段落的 8px 不变。
- 回退：单 commit `git revert`；纯 CSS。
- **CHANGELOG 草稿**：定义、定理、答疑、习题这些卡片右上角的圆钮现在和标题行对齐了，不再比标题高出一截。

## T-20261214-109 · 习题地址不再生成逐题「待写」卡；清掉这次错误生成的习题产物

- 用户可感知：笔记页的习题区回到「一张「习题一」大卡」——有成品的就显示那张带「打开《…解答》」的产物卡，没有成品的就只显示一张「习题一」组卡（带「去习题会话生成」圆钮）；习题 4 / 5 / 6 / 7 这些逐题的「待写」虚线卡不再出现，目录里也不再逐题列出。习题地址仍然保留不可见的 `addr-…` 锚点，深链接还能落到那一页。
- 入口：`src/host/note-projection.js` 的 `skeletonRowCallouts` 开头加 `if (isExerciseEntry(entry)) return []`。`thm-exr-…` 记录的索引 kind 是 `exercise`，所以和「已覆盖习题只印读者自己的块」走同一条规则；之前只有「存储卡全是退场块」的分支检查了它，占位（无卡）分支漏了，才把四道题印成独立待写卡。
- 数据清理（一次性，已备份）：删掉这次错误生成的 `卓里奇数分二 第十九章 习题一至三 解答` 产物——索引条目 + 四个文件（`.html` / `.html.meta.json` / `.md` / `.addresses.json`）。它的内容其实是附件里的 Schwartz 空间题，不是本书第十九章习题一至三。备份在仓库外 workspace 根目录的 `.dsh-scratch/cleanup-20261214-1330/`（含原 `products/卓里奇数分二/c19.json`）。同内容的 `习题十二 解答` 产物没有出现在本页，未动；若要一起清，需用户确认。
- 原因（用户 2026-12-14 13:2x：「之前明明只显示一个『习题一』的大卡的…你得帮我清一下这次习题错误导致的卡片错误我好重新测试」）：习题地址的占位分支没有被「习题地址不逐题出卡」的规则挡住，四道题各自印了一张待写卡；而错误产物又是那次把附件题当成本书习题生成的。
- 行为：笔记页不再有逐题习题待写卡；错产物不再是「习题一」卡的目标。清理后、重新生成前，「习题一」位置显示一张待写组卡（这正是要复测的入口）；生成成功后会回到产物卡。
- 契约：纯投影规则，无路由/locale/存储键/DOM 变化；`client.js` 不变（仍是 **2,433.9 KB**）；清理只是一次性数据操作，不写入代码。
- 验证（仓库根目录，exit 0）：`note-projection` **331→332**（新增「无卡的习题地址在 skeleton 页也不出待写行/目录行」）；`note-html` **112**；`html-render` **480**；全套 **150/150 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0；`check-routes` 0。真数据 `卓里奇数分二/c19` 重新渲染：`待写` 从 10 处降到 6 处，习题 4–7 只剩三个不可见锚点（无可见卡）；习题区只剩「习题一 / 习题二 / 习题六」三张组卡（每节一张，属既有设计），其中习题一在重新生成后会变成产物卡。
- 风险 / 未覆盖：①**未真机**：重启后看习题区是否只剩一张习题一组卡、目录不再逐题列；②清理后「习题一」卡暂时是待写组卡，点它重测即可；③错产物备份在 `.dsh-scratch`（仓库外），需要恢复时把四个文件与索引条目拷贝回去；④`习题十二 解答`（同内容、未展示）保留，是否清理由用户决定。
- 回退：代码单 commit `git revert`；数据可从上述备份还原。
- **CHANGELOG 草稿**：笔记页的习题不再一题一张「待写」卡，只保留一张「习题一」组卡/产物卡；这次错误生成的习题解答产物已清掉（有备份），可以重新生成。

## T-20261214-110 · 习题产物生成后笔记卡自动更新；习题请求在聊天里显示一行「解答习题一」

- 用户可感知：①点「去习题会话生成」生成完习题页后，右侧笔记页的「习题一」卡会**自己变成产物卡**（出现「打开《…解答》」），不用切走再切回；②聊天里这次请求会显示一句用户消息 `解答习题一`（本章范围则是 `解答本章习题`），这样两轮不同节的习题一眼能分清；模型收到的仍是完整请求（地址、article_pdf 要求都在），只是聊天把它画成一行短句。
- 入口：
  - `src/client/app/panes/reader.js`：`markNoteWritten` 除了 `setNotePageRevision`，先 `forgetNoteHtml(bookId, code)`。**这是卡片没更新的真正原因**：笔记 stage 的 fetch 按 chapter+view 去重，只加 revision 会重挂却拿回同一份缓存 HTML；T-104 的「写后刷新」也因此只有在缓存自然失效时才生效。隐藏/恢复等页面动作一直有这一步，聊天侧漏了。
  - `src/client/features/chat/pane.js` 的 autoCard 结算 effect：`target.kind === 'exercise-product'` 时（习题页由模型的 `article_pdf` 写成，不带 `pdfdesk-card` 围栏），结算后调 `markNoteWritten` + `props.onArtifactWritten()` + `props.loadArtifacts(bookId, code, true)`，让笔记页与本章产物列表重读。
  - `src/client/features/chat/pane.js` 的 `injectedRequestLabel` / `hideInjectedUserMessage`：带 `【来自笔记 · 习题】` 的注入请求不再被丢弃，而是把气泡文案换成 `解答…`；拆解/检验请求仍按原样隐藏；其它非注入消息与以前一样，视图对象身份也保持不变。
- 原因（用户 2026-12-14 13:3x：「怎么卡片没有自动更新？另外，为了表示区分，用户这边也要由脚本发一句『解答习题xx』，这样好确认有什么不同」）：产物写入没有触发笔记页重读（即使触发也被 HTML 缓存挡住）；而习题请求一直被 chat 隐藏，无法分辨哪一轮在做什么。
- 行为：`解答习题一` 的文案从请求自身的 `范围：只做「…」这一组习题` 推出，重开会话也能显示，不新增存储；聊天历史里仍是那条完整机器请求（不改变模型输入）。
- 契约：无新路由/locale/存储键；只改 chat 的显示与刷新调用；`client.js` **2,435.0 KB**。
- 验证（仓库根目录，exit 0）：`chat-action` **53→56**（习题请求显示 `解答习题一`、本章范围显示 `解答本章习题`、习题回合结算后重读笔记/产物）；`workspace-split` **317**（`markNoteWritten` 先 `forgetNoteHtml`）；`chat-pane` **390**；全套 **150/150 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 16。
- 风险 / 未覆盖：①**未真机**：重启后生成一次习题页，看笔记卡是否自己更新、聊天里是否出现 `解答习题一`；②产品落盘与回合结算之间有极短窗口，若模型先回话再落盘，刷新可能早一拍（正常路径 article_pdf 在回合内完成）；③短句只做了习题类；拆解/检验仍隐藏，若也要短句可另开一片；④旧会话里的注入请求同样会被画成短句（从文本推导），属预期。
- 回退：单 commit（含 `client.js` 重建）；旧客户端没有短句与缓存清理，行为回到旧逻辑。
- **CHANGELOG 草稿**：生成习题页之后，笔记页的习题卡会自动更新；聊天里会看到一行「解答习题一」，不同节的习题请求一眼能分清。

## T-20261214-111 · 习题卡改成和「按例子的证明」同款卡（赭红），圆钮改为「生成解答」

- 用户可感知：笔记页的习题卡（「习题一」组卡与「打开《…解答》」产物卡）现在有和「按例子的证明」一样的外框：12px 内边距、1px 边、8px 圆角，标题行 1px 发丝虚线 + 550 字重；颜色换成**赭红**（亮 `#8b4a3b` / 深 `#e0a08c`），左侧 4px 色条，和证明卡的灰蓝一眼分得开。卡片右上角那枚圆钮换成节同款的「魔杖」图标，提示词改为「生成解答」。
- 入口：`src/host/html-render.js`——`exerciseAskButton` 更名 `exerciseSolveButton`，输出 `data-pdfdesk-action="exercise-solve"`、`title/aria-label="生成解答"`、`actIconHtml('spark')`（address / exercises / text 三个属性原样保留，旧 `exercise-ask` 不再输出）；新增 `--note-co-exercise-ink` 到亮/深两套调色板；`@media screen` 里新增 `.pdfdesk-note .pdfdesk-co--exercise` 的框与标题规则（打印与产物页不吃）。
- 原因（用户 2026-12-14 16:4x：「习题的 callout 样式要和外面的『按例子证明』对齐，颜色可以变一下，那个比较好看」「在习题题目的卡片上可以加一个节同款的生成按钮」）：习题卡此前是「无框 + 灰」的二级卡，和答案卡不成套。
- 契约：只改渲染与 CSS；动作名 `exercise-solve` 是新的页面动作值（不是路由/存储键），旧页面的 `exercise-ask` 由客户端兼容。
- 验证：`html-render` **480→485**（按钮 action/图标/文案、亮暗两套色、打印不吃新框）；无头 Edge 560/760 截图逐条核对（`.dsh-scratch/preview/note-exercise-cards.png`）。
- **CHANGELOG 草稿**：笔记页的习题卡换成了和「按例子的证明」同款的卡片，颜色用赭红；右上角的按钮现在叫「生成解答」。

## T-20261214-112 · 习题页改由 Host 建骨架（每道原题都在），新增两条习题端点

- 用户可感知：习题页不再「只写一道题」。Host 按「习题一 / 习题二 / 习题六」组，把**这一组每一道原题**连同题干写进同一份 HTML 产物，没解出的题显示一行「（解答待生成）」；同一组永远同名（`<书> <章> 习题一 解答`），以后补解答只往这份里写。
- 入口：
  - 新 `src/host/exercise-page.js`：`exerciseGroupsOf`（按 section 分组，复用 `sectionForTheorem`/`skeletonExerciseLabelOf`，不复制规则）、`exerciseStemOf`、`buildExerciseMarkdown`（每题 `## 第 N 题` + `::: stmt` 原文 + `::: prf` 解答或占位行）、`buildExerciseAddresses`（`<stem>.addresses.json`）、`parseSolutionsAnswer` / `normalizeSolutionBody`（抽 `pdfdesk-solutions` 围栏；剥 `## 标题`、一层 `::: prf` 与解答自带的 `解：` 标签，幂等）、`readSolutions`/`serializeSolutionsSidecar`（`<stem>.solutions.json`，format 1）。
  - `src/host/routes/notes.js`：`GET /pdfdesk/exercise-index?book&code&address=|section=` → `{ ok, group:{label,sectionId,stem,addresses}, problems:[{address,number,page,title,statement,hasSolution}] }`；`POST /pdfdesk/exercise-page`（`ensure` / `solutions` / `rebuild`）→ 同形 + `written`。错误码 `bad-action`/`bad-address`/`unknown-exercise`/`no-source`/`no-solutions`/`write-failed`。
  - `src/host/note-projection.js`：只导出 `sectionForTheorem`、`skeletonExerciseLabelOf`。
- 原因（用户 2026-12-14 16:4x：「习题明明有 8 道却只有一道题的解答…但是里面要有习题的原题吧」「其它题作为占位（有题目信息）进入习题 html 里」「同一份习题卡片里的题进入同一个 html」）：整页交给模型一次写完，模型漏题就真的缺题。
- 行为：`ensure` 建/补题面，`solutions` 合并答案并重写 md（mtime 变化让 `/pdfdesk/artifact-html` 自动重渲，不手写 html/meta），`rebuild` 修页；答案以 sidecar 为准，页面的 md 是投影。
- 契约：**新增两条 `/pdfdesk/*` 路由**与 `<stem>.solutions.json` 这个新 sidecar 格式（受保护契约，用户已确认）；`arch-snapshot` 从 `124/2/1503/1503/53/105` 变为 `126/2/1503/1503/53/106`（`--write` 已执行）。
- 验证：`exercise-page` **104**（分组/骨架/占位/替换/剥离三形态/stem 稳定/路由 ensure+solutions 落盘）；`note-html` **112**；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0；`check-routes` 0。真数据 `卓里奇数分二/c19`：习题一 7 题、习题二 1 题、习题六 13 题；骨架页 7 个 `##`、7 个 `::: stmt`、7 行「解答待生成」；填一题后 1 个 `证明` 框 + 6 行占位，无重复标题/嵌套框（截图 `.dsh-scratch/preview/exercise-one-solved.png`）。
- 风险：未真机；旧产物若既无 sidecar 又题数对不上，`ensure` 不重写（等下一次 `solutions` 重建）；stem 截断后极端同名；同章两节节号尾相同会得到同名「习题一」（既有规则）。
- **CHANGELOG 草稿**：习题页现在一定包含这一组的每一道原题，没解的题显示「解答待生成」；同一份习题永远写进同一个 HTML。

## T-20261214-113 · 习题圆钮 → 选题面板 → 新习题会话解题 → 解答回写

- 用户可感知：点习题卡右上角「生成解答」，弹出一个面板列出这一组每道题（题号、页码、题面首句、已有解答的置灰），勾选要解的题 → 生成；页面立刻建好（全题题面 + 占位），并跳到一条**新的**习题会话，聊天里出现一行 `帮我解答一下习题一的 1、3 题`；模型答完，若回答里带了 `pdfdesk-solutions` 围栏，习题页自动补上这些题的解；没带就多一颗「收入习题页」按钮再收一次。
- 入口：
  - `src/client/features/notes/exercise-picker.js`（新）：纯函数（行构造/勾选/全选/提交体）+ 面板组件（GET 索引、灰标「已有解答」、空态与失败态、无新 locale 键）。
  - `src/client/app/panes/reader.js`：`exercise-solve`（以及旧页面的 `exercise-ask`）打开面板；提交 → `POST exercise-page ensure` → `forgetNoteHtml` + 笔记页 revision + `loadArtifacts(true)` → 把选题排进聊天队列 → 揭出聊天。
  - `src/client/features/chat/pane.js`：`exercise-solution` 这一 kind 走「先建新会话（T-107）→ 发可见请求」；`htmlActRequest` 生成「帮我解答一下习题一的 1、3 题」+ 只解这些 + 围栏要求；结算时抽围栏 `POST exercise-page solutions` → 刷新笔记/产物；缺失时给「收入习题页」补发一次。
  - `src/client/features/chat/solutions.js`（新）+ `card.js`：围栏抽取与气泡剥离（`pdfdesk-solutions` 不再原样显示）。
  - `src/client/features/chat/act-queue.js`：act 形状加 `exercises` 并计入签名；`address-bridge.js`：pane 动作加 `exercise-solve`。
- 原因（用户 2026-12-14 16:4x：「让用户点击习题卡片上的按钮后从习题索引里选中想要模型解的题…其它题作为占位」「本质是一起解题，告诉会话 AI 只解提到的题就可以了」「去习题会话生成按钮就是『生成解答』按钮，同样跳转习题会话，不用新增入口」）。
- 契约：用既有 `exercise-index`/`exercise-page` 两条端点；聊天消息仍是普通用户消息（可见首行 + 机器要求），不新增路由/locale/存储。
- 验证：`exercise-picker` **42**、`chat-action` **65**、`chat-act-queue` **62**、`workspace-split` **326**、`act-bridge` 等全过；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`client.js` 重建 **2,461.8 KB**。
- 风险：未真机；面板与整链只到源码/纯函数级验证；`no-solutions`（围栏在但地址注释坏了）只记日志、按钮已消耗，需重点圆钮；首行题号由地址推得（`number` 一致的组没问题，s6 这类 `thm-exr-1-s6` 取 1）；既有「注入请求 + 目标 chip 选产物页」会显示整段机器文本的问题本次未动。
- **CHANGELOG 草稿**：点习题卡上的「生成解答」会先让你勾选这一组要解的题，然后开一条新的习题会话去解；没勾的题留在习题页上作占位，解完的题自动填回去。

## T-20261214-114 · 修「习题一有 8 道但只算 7 道」：习题块不再被下一节的起始页切断

- 用户可感知：习题一的选题面板与习题页现在都是 **8 道题**（第 8 题在第 16 页），页面上不再多出一张只有 1 题的「习题二」组卡；习题六仍是 13 题。
- 入口：`src/host/note-projection.js` 新增 `exerciseSectionIdsOf`（按 source 顺序给每题定节）+ `exerciseFamilyOf` / `exerciseSectionOf`（同一地址族且题号递增就继承上一题的节）；`sectionAddresses`（地址归属）与节点分组（`grouped`）都改用这张表；`src/host/exercise-page.js` 的 `exerciseGroupsOf` 也改成读同一张表，不再各自用页规则。
- 原因（用户 2026-12-14 18:2x：「有 bug，有 8 道题但是只显示七道题」）：`sectionForTheorem` 的兜底是「页码落在哪一节就归哪一节」，而习题一的第 8 题印在 p16——正是 §2 的起始页，于是被划到 §2，习题块被切成「习题一 7 题 + 习题二 1 题」。真实 c19 源已核对：exr 1–8 在 p13–16，§2 从 p16 开始。
- 行为：一个印刷块的最后一题即使落在下一节首页，也留在原块；题号重新从 1 起（如 `thm-exr-1-s6`）才开新块，所以相邻两节的习题不会被并成一组；没有 `thm-exr-<n>` 形状的地址拿不到同族，仍走页规则。
- 契约：不改路由 / sidecar / locale / 存储；纯投影与分组规则；`client.js` 不变（**2,461.8 KB**）。
- 验证（仓库根目录，exit 0）：`exercise-page` **104→105**（新增「块尾落在下一节首页仍是一组」）、`note-projection` **332→334**（同一场景在 skeleton 页只出一张「习题一」组卡，且 `exercises` 带满 8 个地址）；`note-html` 112、`html-render` 485、`exercise-picker` 42；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0。真数据 `卓里奇数分二/c19`：分组从「习题一 7 / 习题二 1 / 习题六 13」变为「习题一 8 / 习题六 13」，习题页 8 个 `##`、8 个 `::: stmt`、8 行「解答待生成」；笔记页习题卡只剩「习题一」「习题六」。
- 风险 / 未覆盖：①未真机：重启后打开面板看是否 8 行；②若某本书的两节习题块地址族相同且题号连续（例如第二节也从 1 起但编号接着上一节写成 9、10），会被判成同一块——本书与现有三本书源里没有这种写法；③习题页若已经用旧分组生成过（7 题版），需要在面板里重新生成一次才会变成 8 题。
- 回退：单 commit `git revert`；已生成产物不受影响。
- **CHANGELOG 草稿**：习题一的第八题不再被算到下一节去，选题和习题页都是完整的 8 道题。

## T-20261214-115 · 选题面板的题面公式用 KaTeX 渲染

- 用户可感知：点「生成解答」弹出的面板里，每道题的首句现在把 `$|z| > R$`、`$\sum_{n=0}^{\infty} a_n z^{-n}$`、`$\frac{\partial^2 u}{\partial x^2}$` 这些公式**排成数学式**，不再是带 `$` 的源码；行仍是一行、超长仍以省略号收尾。
- 入口：`src/client/features/notes/exercise-picker.js`——新增 `pickerExcerptSegments`（把首句切成「文字 / 公式」段：公式整段保留，`50` 字上限只数散文，`$$…$$` 标记为 display 但行内一律按 inline 排，避免撑破单行），`pickerRowsOf` 的行带上 `segments`；组件用 `loadKatex()` 载入读者自己的 vendored KaTeX，再逐段交给 `overlayMathNode`（与聊天气泡同一套），KaTeX 未就绪时回退成公式源码。
- 原因（用户 2026-12-14 18:3x 截图 +「这里的数学公式可以渲染一下吗？」）：面板把题面当纯文本打印，且旧的硬截断可能切在公式中间，出现半个 `\sum`。
- 行为：不新增依赖（复用 `vendor/katex` 与 `overlayMathNode`），不改 Host、不改路由；`title` 悬停仍是完整题面原文。
- 契约：纯客户端展示，无 locale/存储/端点变化；`client.js` 重建 **2,464.3 KB**。
- 验证（仓库根目录，exit 0）：`exercise-picker` **42→48**（散文/公式切分、不出现裸 `$`、display 与 inline 标记、上限只切散文、行带 segments、组件用 `loadKatex`+`overlayMathNode` 且强制 inline）；`client-modules` 9；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0；`check-routes` 0；`client-build` 16。静态版式探针 `.dsh-scratch/preview/picker-math.html/.png`：三行分别含求和、积分、分式，均单行不破版。
- 风险 / 未覆盖：①未真机（面板里的渲染与滚动只到组件源码与静态同款探针）；②KaTeX 载入前的第一帧显示公式源码，载入后替换（与聊天气泡一致），若首帧需要占位可再加骨架；③公式高度较大时行高会略增，`overflow: hidden` 仍按单行截断。
- 回退：单 commit（含 `client.js` 重建）。
- **CHANGELOG 草稿**：选题面板里的题目首句现在会把公式排版出来，不再显示 `$…$` 源码。

## T-20261214-116 · 习题页在写入时就生成 HTML（不再等第一次打开）

- 用户可感知：点「生成解答」之后，习题产物**立刻有 `.html`**（跟 `.md`、地址 sidecar、解答 sidecar 一起落盘）；笔记页那张「习题一 · 第 N 页」卡片点「打开《…解答》」直接打开这一页，不会出现「只在聊天里看到解答、产物还是空的」。
- 入口：
  - `src/host/routes/artifacts.js`：把 `renderArtifactHtml` 从路由工厂里提到模块层并导出（同时导出 `htmlMetaBody`），路由仍用同一个渲染器——一个渲染器，两处调用，不会漂。
  - `src/host/routes/notes.js`：新增 `materializeExerciseHtml`（用与 `/artifact-html` 完全相同的渲染参数写出 `<stem>.html` 与 `.html.meta.json`；已比 Markdown 新的页面跳过；渲染失败只记日志、不使写入失败）。`writeExercisePage` 写完 md + 地址 sidecar 后调用它；`ensure` 结束时也调一次（老页面补 html）。
- 原因（用户 2026-12-14 18:46：「直接发在聊天框里了，而没有写html，修复一下」）：习题页的 `.html` 原先只在 `/artifact-html` 第一次被请求时才生成；而笔记卡点开时，客户端要先在**产物列表**里找到 `<stem>.html` 才会开页签——列表里没有这个文件，点击等于落空，读者只看到聊天里的解答。测试探针已复现：只写 md 时列表里只有 `.md`，`exerciseTabOf` 找不到可打开的页；补上 html 后一切正常。
- 行为：三个写入动词（`ensure` / `solutions` / `rebuild`）都会让 html 与 md 同步；答案更新后 html 重新渲染（`solutions` 的用例断言页面里出现新答案、占位消失）。
- 契约：无新路由、无新字段、无 locale/存储变化；`.html` 与 `.html.meta.json` 的格式完全沿用 `/artifact-html` 的那一份（meta 的 `renderer` 仍是 12），因此缓存判定不会把新文件当成「用户手写」。
- 验证（仓库根目录，exit 0）：`exercise-page` **105→108**（ensure 写出 html + 文档 sidecar、solutions 后 html 里出现答案且占位消失）；`artifact-html` **109**、`artifact-scaffold` 28、`html-render` 485、`note-html` 112 全过；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` 0（`126/2/1503/1503/53/106`）；`check-routes` 0。真数据：已用同一渲染器给现有 `卓里奇数分二 第十九章 渐近展开式 习题一 解答` 补写了 `.html`（730,378 B，8 个 `##`、2 题有解、6 行占位）与 `.html.meta.json`。
- 风险 / 未覆盖：①未真机：重启后点产物卡应直接打开；②写入时多一次渲染（8 题约 0.3–0.5 s），面板的 ensure 请求因此稍慢；③渲染失败不会让写入失败，页面仍可由 `/artifact-html` 懒渲染补上；④`backup` 会同时带上新的 `.html` 与 meta（属于预期）。
- 回退：单 commit（含一次性补写的派生文件，可删）。
- **CHANGELOG 草稿**：习题页在生成后立刻就有 HTML，笔记卡点开就能看，不会再出现「只有聊天里有解答」。

## T-20261214-117 · 聊天公式也认 `\(…\)` / `\[…\]`（与 Host 同一套归一化）

- 用户可感知：聊天气泡里的行内 `\(…\)` 与行间 `\[…\]` 现在和 `$…$` / `$$…$$` 一样排成 KaTeX 公式。此前只有 Host 的笔记页 / 习题 HTML 认这两套（`html-render.js` 早有 `normalizeMathDelimiters`），聊天里原样显示；交接 §2.1 所说「Host 渲染层只认 $」与 HEAD 不符——真实 c19 习题 HTML 里裸 `\[` 0 个、KaTeX 节点 240 个。已有的 `$…$` 输出、行内代码、代码围栏和转义的 `\\[2pt]` 都不受影响。本片不动提示词，也不加「拒绝 `\[`」的检测（用户 2026-12-14 确认「支持渲染」即可）。
- 入口：
  - 新 `src/host/domain/math-delimiters.js`：把 `html-render.js` 里的 `normalizeMathDelimiters` 及它专用的 `normalizeMathText` / `findInlineMathClose` / `findDisplayMathClose` / `runLength` / `codeSpanEnd` / `FENCE_OPEN` / `FENCE_CLOSE` 原样搬出，Host 与聊天共用一份纯函数（同 `shelf-tree.js` 先例）。
  - `src/host/html-render.js`：改为从 `./domain/math-delimiters.js` import 并在原处 re-export（既有 `import { normalizeMathDelimiters } from '../src/host/html-render.js'` 的测试不变）；`prepareDocumentSource` 等调用点不改。
  - `src/client/features/chat/message.js`：`chatMessageBlocks()` 在切块前先跑同一个 `normalizeMathDelimiters`（先把换行统一成 `\n`）；`\(…\)` → `$…$`，`\[…\]` → `$$…$$`（单行 / 多行都行）。
  - `scripts/client-source.mjs`：`clientFiles()` 把 `src/host/domain/math-delimiters.js` 也计入 client source hash（同 `shelf-tree.js`），改它不会留下 stale `client.js`。
  - `test/chat-message.test.mjs`：新增 5 条（`\(…\)` 行内、`\[…\]` 多行 display、`\\[2pt]` 保真、行内代码 / 围栏代码保真）。
- 原因（用户 2026-12-14 19:1x 截图「点击拆法、同逻辑生成的，不是 latex 的格式」）：模型写 `\[…\]` / `\(…\)`；Host 的 `normalizeMathDelimiters` 已经会归一化，只有客户端聊天的 `CHAT_INLINE` 只认 `$`。
- 契约：无路由 / locale / 存储 / sidecar 变化；新增一个两端共用的纯函数域模块（浏览器 bundle 也算）。`client.js` 重建 **2,469.3 KB**（2,528,585 B）。
- 验证（仓库根目录，exit 0）：`node test/chat-message.test.mjs` **76→81**；`html-render` 485；`client-modules` 9；`hook-bindings` 33；`client-build` 16；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` `126/2/1503/1503/53/106`；`check-routes` ok。
- 风险 / 未覆盖：①**未真机**：重启插件实例后看旧聊天里 `\[…\]` 是否排成公式；②流式回答进行中（`streaming === true`）仍按 pre-wrap 纯文本显示，settle 后才排版（与 `$…$` 现状一致）；③本片没有新增任何「禁用 `\[`」的提示词或硬拒收。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：聊天里的公式现在也认 `\(…\)` 和 `\[…\]` 了，和笔记页、习题页一样排成数学式。

## T-20261214-118 · 习题「解答」回复改成短答 + 现成的 HTML 产物行

- 用户可感知：在选题面板点「生成解答」后，习题会话里 AI 的回复不再是整篇解答，而是：第一句「习题一的 1、3 题已做完：」；下面每题一段、一句话，只说明这一题在问什么（不含结论 / 答案要点）；最后一行是现成的 `HTML …html` 产物行（点「打开」进习题页）。完整解答只放在 `pdfdesk-solutions` 围栏里（气泡会剥掉围栏，仍自动写回习题页）。拆解、检验理解不变：聊天里仍不可见、也不跳转。
- 入口：
  - `src/client/features/chat/pane.js`：`EXERCISE_SOLVE_REQUIREMENT` 常量改成 `exerciseSolveRequirement(done)`（「已做完」第一句 + 每题一句只问什么 + 完整解答只放围栏）；`htmlActRequest` 的 `exercise-solution` 分支读 `detail.link`（stem），追加最后一行 `文件：[<stem>.html](<stem>.html>)`。
  - `src/client/features/notes/exercise-picker.js`：`pickerActBody(..., selected, stem)` 把 `ensure` 响应里的 stem 写进 `act.link`。
  - `src/client/app/panes/reader.js`：`submitExercisePicker` 取 `ensure` 响应的 `payload.stem` 传给 `pickerActBody`。
  - `test/chat-action.test.mjs`（65→68）、`test/chat-act-queue.test.mjs`（62，补 link / stem / 短答断言）、`test/exercise-picker.test.mjs`（48→49）、`test/workspace-split.test.mjs`（326，断言 submit 取 stem）。
- 原因（用户 2026-12-14 19:1x：「聊天框里不要输出这种长答案…题已做完、题大概讲了什么（每一问一句话，分段排）、打开 html 的链接即可，所有习题 AI 给的回复都是这个格式」，并选「只改解答」「现有产物行」「只概括题目在问什么」）：旧 prompt 要求把完整解答写进对话、再把围栏放末尾，于是气泡里出现整篇；且 picker 提交时没有把 `ensure` 返回的 stem 交给回合（act 没有 `link`），解答回合没有产物行。`HTML … 打开` 行是 `message.js` 的 `chatFileCard`，由正文的 `文件：[name](<path>)` 行对本章产物列表解析而来（不是 `ChatAnswerExercise` 的「加载习题」圆钮）。
- 契约：不新增路由 / locale / 存储；`act` 已有的 `link` 字段开始由 `exercise-solve` 使用（`chatActSignature` 已经包含它）；产物 stem 来自 `ensure` 响应，不猜文件名。`client.js` 重建 **2,470.1 KB**（2,529,393 B）。
- 验证（仓库根目录，exit 0）：`node test/chat-action.test.mjs` **65→68**；`chat-act-queue` 62；`exercise-picker` **48→49**；`workspace-split` 326；`chat-pane` 390；`chat-message` 81；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` `126/2/1503/1503/53/106`；`client-build` 16。
- 风险 / 未覆盖：①**未真机**：重启插件实例后点「生成解答」生成一道题，看回复是否短答、末尾是否有现成的 `HTML …html` 行；②产物行靠 `ensure` 成功后 `loadArtifacts` 已把 `<stem>.html` 放进本章产物列表（与已有「打开」行的白名单机制相同）；③模型若不照抄最后那行，气泡里就没有该行（没有在客户端硬拼一行保底）；④旧消息、旧解答回合仍是原来的长文——只影响新回复；⑤「每一问一句话」按参考形态理解为**每题一句**（一道题里的 a/b/c 小问用一句总括）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：点「生成解答」后，聊天里只留一句「已做完」、每题一句这题在问什么，以及一行打开 HTML 的入口；完整解答仍写在习题页里。

## T-20261214-119 · 习题 HTML 页的「题干」「证明」标题条换赭红（只换标题条）

- 用户可感知：习题 HTML 产物页里每题的两条标题条——「题干」「证明」——从灰蓝换成**赭红**：标题字、左竖线、淡底一套（亮 `#8b4a3b` / 暗 `#e0a08c`）。题面正文与证明正文仍留在标题条下面、不在任何框里，没有新外框或内边距；字号、字重、竖线粗细与实线样式、标题文字（固定的「题干」「证明」）和 `## 第 N 题` 都不变。其它 box（说明 / 补注 / 定理 等）和笔记页样式不变。
- 入口：`src/host/html-render.js` 的 DOCUMENT_CSS——亮色 `.pdfdesk-doc .pdfdesk-box-stmt > .pdfdesk-box-label, .pdfdesk-doc .pdfdesk-box-proof > .pdfdesk-box-label` 的 `color` 从 `color-mix(…note-accent-ink…)` 换成 `var(--note-co-exercise-ink)`（左条 `currentColor` 与 base 的 `currentColor 8%` 淡底随之变赭红）；暗色在现有 `html[data-theme="dark"] .pdfdesk-box > .pdfdesk-box-label` 蓝规则之后补同优先级的 stmt/proof 覆盖（`--note-co-exercise-ink` + 10% 淡底）。
- 原因（用户 2026-12-14 19:5x：「只有框是换掉的…证明本身是不在框里面的，题目信息也是不在框里面的，框里是由模型总结的标题行」→ 确认「只换两条标题条，字不用改」）：T-111 的赭红外框只作用于笔记页的 `.pdfdesk-note .pdfdesk-co--exercise`，产物页 `::: stmt` / `::: prf` 的 label 行仍是灰蓝；按用户口径只换这两条标题条，不给正文加框。
- 契约：纯 CSS + `HTML_RENDERER_VERSION` **12 → 13**（产物页 `.html.meta.json` 的 renderer 版本，旧缓存下次打开会重渲一次；无字段变化）；无路由 / locale / 存储 / DOM 结构变化；`client.js` 不变（仍是 2,470.1 KB）。
- 验证（仓库根目录，exit 0）：`node test/html-render.test.mjs` **485→487**（亮 / 暗赭红 + 其它 box 保持蓝规则 + 无新外框）；`artifact-html` 109（renderer 13）；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` `126/2/1503/1503/53/106`；`check-routes` ok；`client-build` 16；`node --check`（client.js / index.js / src/host 全部）通过。真数据 `卓里奇数分二` c19：用当前 Host 渲染器把真实 md 渲到 `.dsh-scratch/preview/t119-exercise.html`（730,860 B），无头 Edge 760×1100 亮/暗截图 `.dsh-scratch/preview/t119-exercise-light.png` / `t119-exercise-dark.png`；计算后亮色 label `rgb(139, 74, 59)` / 暗 `rgb(224, 160, 140)`，box 与 body 仍透明无框。`build:host-ui` 沙箱内 `spawn EPERM`（交接 §5），放一次更宽沙箱后成功、没有产物 diff。
- 风险 / 未覆盖：①**未真机**：重启插件实例后打开 c19 习题页，确认标题条是赭红、旧页面因 renderer 13 被重渲一次；②`HTML_RENDERER_VERSION` 升到 13 会让所有旧产物页在下次打开时重渲一遍（只写派生 html/meta，不动 md / sidecar）；③打印页沿用同一 title strip 色（print 只把左条恢复为实线）；④「按例子的证明」卡 / 笔记页 / 其它 box 不在本片范围。
- 回退：单 commit `git revert`（renderer 13 回 12 会让旧缓存按旧样式）。
- **CHANGELOG 草稿**：习题页的「题干」「证明」两条标题条换成了赭红色，题面与证明正文仍在条下的白底上，没有多出外框。

## T-20261214-120 · 拆解字段必须写 LaTeX；写卡前检测裸 Unicode 数学

- 用户可感知：给模型的拆解要求现在明确——`pdfdesk-card` 围栏里 `scaffold` 的 `title` / `statement` / `proof` 也是 Markdown + LaTeX：公式只能用 `$…$`（行内）或独占一行的 `$$…$$`，不要用 `∑`、下标上标、`^{N+1}` 这类 Unicode 裸数学（JSON 字符串里 LaTeX 反斜杠双写）。结算时若这些字段仍出现这类裸数学，卡片**不写入**（旧卡保持原样），聊天区域给一行提示：「拆解第 N 条的…里还写着裸文本公式（…）；公式要写成 $…$ 或 $$…$$。这张卡没有写入，请点卡片上的『重新生成』再试一次。」
- 入口：
  - `src/client/features/chat/pane.js`：`HTML_ACT_SCAFFOLD_LADDER` 末尾加硬要求（字段是 Markdown、`$…$` / `$$…$$`、禁 Unicode 裸数学、JSON 反斜杠双写 + 合法示例）；新增 `scaffoldNotice` 状态并在 `shownSendError` 旁画一行 `role="status" data-scaffold-notice`；结算 effect 里在 `postArtifactScaffold` 之前跑 `scaffoldMathIssue(scaffoldBody.steps)`，不合格走提示、不 POST。
  - `src/client/features/chat/card.js`：新增 `bareMathOf`（剥掉 `$…$` / `$$…$$` / `\(…\)` / `\[…\]` / 行内代码后查 Unicode 上下标与 `∑ ∏ ∫ … ≤ / ≥ / ≃ / ^ / _ / 裸 \command`）和导出的 `scaffoldMathIssue(steps)`（返回 `{ index, field, sample } | null`）。
  - `src/client/shared/locale.js`：中英文 `exerciseContract` 的拆解段各加同一句「scaffold 的 title / statement / proof 都是 Markdown，公式只能用 $…$ / $$…$$…」。
  - 测试：`test/chat-card.test.mjs`（294→301：真 Unicode 样例能抓、报告首条 field+sample、`$…$ / $$…$$` 通过、纯中文通过、行内代码不误报、`\(…\) / \[…\]` 通过、空列表通过）；`test/chat-action.test.mjs`（68→70：新请求含 LaTeX 硬要求、结算先过检测再 POST）。
- 原因（用户 2026-12-14 20:0x 截图「左边的渲染还是有问题，根本不是latex」）：真实会话 seq 273 的 `pdfdesk-card` 里，可见正文用了 `\(…\)` / `\[…\]`，但同一条围栏的 `scaffold.steps[].statement/proof` 是 `H(w)=∑aₙwⁿ … O(|w|^{N+1})` 的 Unicode 纯文本——整份 scaffold JSON 里 `$` / `\(` / `\[` 都是 0 个，sidecar 与 HTML 同样如此。Host 的 `normalizeMathDelimiters` + KaTeX 没问题，是结构化字段没写成 LaTeX，所以页面只能原样打印。
- 契约：无路由 / locale 键 / 存储 / sidecar 结构变化；只加提示词、一个纯函数检测和聊天里的一行提示。
- 验证（仓库根目录，exit 0）：`chat-card` **294→301**；`chat-action` **68→70**；`chat-pane` 390；`client-modules` 9；`client-build` 16；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` `126/2/1503/1503/53/106`。`client.js` 重建 **2,473.2 KB**（2,532,554 B）。
- 风险 / 未覆盖：①**未真机**：重启后让模型重做拆解，看新字段是否带 `$…$`；②检测是字符启发式（`∑` / 上下标 / `^` / `_` / `裸 \command`），不一定抓到只用 ASCII 纯文本写的 `x=1`（它能正常打印，不拦）；③检测不合格时不写卡、不自动重问；旧卡和旧 `scaffold.json` 里的 Unicode 数学不会自动转换，要靠点卡片上的「重新生成」得到新卡；④提示词改动只影响新会话（拆解点击本来也会新建会话）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：拆解卡片里的公式现在要求模型按 LaTeX 写（`$…$` / `$$…$$`）；模型若仍交来 Unicode 裸数学，卡片不会写入，会提示你点「重新生成」。

## T-20261214-121 · 拆解点击新建习题会话；聊天只留两行声明

- 用户可感知：点习题页的「同逻辑 / 按逻辑 / 自动」（以及卡片上的重新生成）现在会**新建一条干净的习题会话**再把请求发过去——不再接着刚才的解答会话说，避免旧上下文污染。聊天气泡里只留两行：`拆法：同逻辑`（或按逻辑 / 自动…）和 `已收到你的指令，我来把这道题拆成几步更简单的小题`；子题、题干、证明只写进 `pdfdesk-card` 的 `scaffold` 字段，完整拆解只出现在左侧卡片。
- 入口：
  - `src/client/features/chat/pane.js`：`needsFreshSession` 加了 `kind === 'scaffold'`（与 `exercise-product` / `exercise-solution` 同一道门：先 `prefix.create('session', exerciseSlot)`，把新 session id 写进 `pending.session`，等 `effectiveId` 对上才发）；`HTML_ACT_MODE_DECLARE` 改成「可见回复只写两行…」；`HTML_ACT_SCAFFOLD_LADDER` 加「不要在聊天里写子题、题干或证明；完整内容只写进末尾 pdfdesk-card 围栏的 scaffold 字段」。
  - `src/client/shared/locale.js`：中英文 `exerciseContract` 的拆解段同步（回答只写两行声明；完整拆解只在围栏；删掉「然后才是拆解内容」「仍只在对话里写」等旧口径；「检验理解」那句不动）。
  - `test/chat-action.test.mjs`（70→71）、`test/chat-act-queue.test.mjs`（62→63：`needsFreshSession` 含 `scaffold`）。
- 原因（用户 2026-12-14 20:0x 截图 +「右边聊天框都和你说了不要生成解答出来了，点击的行为应该是直接新建一个习题会话来避免上下文污染」）：`needsFreshSession` 只对 `exercise-product` / `exercise-solution` 为真，`scaffold` 仍复用当前习题会话；而且 `HTML_ACT_MODE_DECLARE` 与 `exerciseContract` 还让「回答第一行…然后才是拆解内容」，所以右边一直把整篇拆解写出来。
- 契约：不新增路由 / locale 键 / 存储 / sidecar 结构；复用现有会话创建入口（`prefix.create('session', …)`）与既有 `pendingExerciseRequest.session` 守卫。`client.js` 重建 **2,474.0 KB**（2,533,341 B）。
- 验证（仓库根目录，exit 0）：`chat-action` **70→71**；`chat-act-queue` **62→63**；`chat-card` 301；`chat-pane` 390；`client-build` 16；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` `126/2/1503/1503/53/106`。
- 风险 / 未覆盖：①**未真机**：重启后点一次同逻辑，确认会话选择器多了一条新的习题会话，且气泡只有两行；②同一题连点两次会留下两条习题会话（与 T-107 的解答一致，按预期）；③第一次点击要在新会话里等自动创建/切换完成才发（现有 `pending.session` 守卫，不猜延时）；④旧会话里已经写进去的长拆解回复不会被隐藏/删除；⑤如果新会话创建失败，请求留在队列不退回旧会话（沿用 T-107 逻辑）。
- 回退：单 commit `git revert`（含 `client.js` 重建）。
- **CHANGELOG 草稿**：点拆解的三个按钮现在会新开一条习题会话，聊天里只留「拆法：…」两行声明，完整拆解只写进左侧卡片。

## T-20261214-122 · 拆解卡片加一颗「重新生成」SVG 圆钮

- 用户可感知：习题页每张「拆法：同逻辑 · N 步」卡片的标题行右端（`同逻辑 / 按逻辑 / 自动` 之后）多了一颗 22px 圆形 ↻ SVG 按钮，`title` / `aria-label` 是「重新生成」，图标与笔记页「按例子的证明 / 检验理解」那张卡的重新生成同款（`again` 路径）。点它按**当前这张卡的拆解模式**重新做整组拆解（同样走 T-121 的新建习题会话；新结果替换原来的子题）。打印仍隐藏整行按钮。
- 入口：
  - `src/host/html-render.js`：新增 `SCAFFOLD_ACTION_BY_MODE`（`same → scaffold-same`、`steps → scaffold-steps`、`auto → scaffold-auto`）；`actButtonHtml(act, address, link, text, extraClass = '')` 可选追加 class；`scaffoldActionButtons(address, stem, statement, mode = 'auto')` 在三个文字按钮后追加 `{ label: '重新生成', title: '重新生成', icon: 'again' }` 的按钮，class 为 `pdfdesk-act pdfdesk-act-again`，`data-pdfdesk-action` 用当前模式的 action、同时带 address / stem / `data-pdfdesk-text`；`scaffoldRegionTokens` 调它时传 `scaffold.mode`。
  - 同文件 `SCAFFOLD_CSS`：`.pdfdesk-scaffold-fold > summary` 的 `padding-right` **156px → 182px**（为第 4 颗 22px 圆钮 + 4px 间距让位）；新增 `.pdfdesk-scaffold-head > .pdfdesk-act-group > .pdfdesk-act-again { width: 22px; height: 22px; padding: 0; border-radius: 50%; }`；注释从「three buttons」改成「row of buttons」。
  - `src/host/routes/artifacts.js`：`HTML_RENDERER_VERSION` **13 → 14**（否则旧页面的缓存 HTML 不会出现这颗按钮）。
  - 测试：`test/html-render.test.mjs` **487→490**（新按钮在按钮组里 / 当前模式 action / title+aria / again SVG path / 三种 mode 各自对应 / 22px 圆钮 CSS + 182px 预留）；`test/artifact-html.test.mjs` 109（renderer 14）。
- 原因（用户 2026-12-14 20:0x：「另外，需要给这种拆解出来的卡片添加一个重新生成的svg按钮」→ 确认「整张拆解卡片放一颗，重生成整组」）：原来那张拆解卡只有三个文字按钮，没有笔记页答案卡那样的 ↻；重做只能再点同一个模式文字按钮。
- 契约：不新增路由 / locale 键 / 存储 / sidecar 结构；HTML 只是多一个 `<button>`（仍用 `pdfdesk:act` 桥的既有 `scaffold-*` action 值，没有新 action 名）；`data-pdfdesk-action` 用当前模式对应的既有 action，所以点 ↻ = 按当前模式新建会话重生成。`client.js` 不变（仍是 T-121 的 **2,474.0 KB**）。
- 验证（仓库根目录，exit 0）：`html-render` **487→490**；`artifact-html` 109；`client-build` 16；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` `126/2/1503/1503/53/106`；`check-routes` ok；`build:host-ui` 成功且无产物 diff（需放宽一次沙箱，esbuild 在默认沙箱 spawn EPERM）。无头 Edge 760×1100 亮/暗截图（`.dsh-scratch/preview/t122-exercise-light.png` / `t122-exercise-dark.png`）确认「拆法：同逻辑 · 4 步」行右侧三文字按钮后是 ↻ 圆钮，不压文字。
- 风险 / 未覆盖：①**未真机**：重启插件实例后看旧 c19 页的拆解卡片上有没有 ↻（renderer 14 会让旧 html 重渲一次）；②点 ↻ 与再点当前模式文字按钮同义，都会新建会话重做整组；③与三个文字按钮同处 `pdfdesk-act-group`，窄屏下靠 182px 预留避让标题（已用 760px 截图，更窄未测）；④`data-pdfdesk-action` 仍是 `scaffold-same/steps/auto`，所以旧缓存页面不会因为新按钮出现新协议。
- 回退：单 commit `git revert`（renderer 14 → 13 回滚缓存版本）。
- **CHANGELOG 草稿**：每张拆解卡片的右上角多了一颗 ↻「重新生成」按钮，按当前拆法重新生成整组拆解。

## T-20261214-123 · 同一题节下 同逻辑 / 按逻辑 / 自动 各自保留拆解卡（不再互相覆盖）

- 用户可感知：同一道题现在可以同时有「拆法：同逻辑」和「拆法：按逻辑」两张卡（「自动」也可各占一张），它们都在该题节之后按固定顺序（同逻辑 → 按逻辑 → 自动）叠放。再点另一个模式只会**多一张**，不再盖掉原来的；同一模式再点一次或点那张卡的 ↻「重新生成」只替换该模式自己那张卡。之前已经被覆盖掉的同模式卡找不回来——更新后点一次缺的模式即可和现有卡并存（当前真实 c19 的 `heading=0` 只剩 `steps`，同逻辑需要重新点一次）。
- 入口：
  - `src/host/artifact-scaffold.js`：`parseScaffold` 的去重键从 `headingIndex` 改为 `(headingIndex, mode)` —— 同 headingIndex 不同 mode 共存，重复的 `(headingIndex, mode)` 仍只保留第一条；JSDoc 同步。
  - `src/host/routes/artifacts.js`：`/pdfdesk/artifact-scaffold` 合并时只删 `headingIndex === anchor.headingIndex && mode === mode` 的旧条目，再 push 当前 mode；排序 `headingIndex` → `SCAFFOLD_MODES.indexOf(mode)`（same, steps, auto）。注释从「One section keeps one entry」改为「one entry per mode」。
  - `src/host/html-render.js`：`scaffoldTargets` 的值从单张 `{ mode, steps, address }` 改为数组（同 headingIndex 同 mode 的重复条目在渲染层也忽略）；`injectScaffolds` 遍历数组，把多张 `scaffoldRegionTokens` 依次插在题节末尾；每张卡仍用各自的 `mode` 生成标题、三个模式按钮和「重新生成」的 `data-pdfdesk-action`（`scaffold-same` / `-steps` / `-auto`）。`renderMarkdownFragment` 的 `scaffolded` 现在是插入的卡片数。
  - 测试：`test/artifact-scaffold.test.mjs` **28→29**（bad headingIndex 的三条有效项包含 0/0/3 的 same+steps 共存；补重复 pair 只留第一条）；`test/artifact-html.test.mjs` **109→112**（写 steps 后 sidecar 有两项、渲染出两张卡且先同逻辑后按逻辑；同 mode 重写只换自己；第二题节 auto 后 headingIndex 为 0,0,1、页面 3 张卡）；`test/html-render.test.mjs` **490→493**（同一 heading 两 mode 渲成两张、各自 ↻ 的 action 对应自己的 mode、重复 mode 只画一张）。
- 原因（用户 2026-12-14 20:2x：「同逻辑和按逻辑应该可以同时存在，现在点击另一个卡片会覆盖原先的卡片」）：旧规则在路由、sidecar 解析、渲染目标映射三层都按 headingIndex 唯一；真实 c19 sidecar 当时 `heading=0` 只剩 `mode=steps`，之前的 same 被覆盖。
- 契约：`<stem>.scaffold.json` 的 `format` 仍为 1，字段仍 `headingIndex/mode/steps`；语义改为「同一 headingIndex 下每个 mode 最多一项」（旧文件仍可读）。无新路由/locale/存储键；不升 `HTML_RENDERER_VERSION`（仍 14，sidecar 写入后其 mtime 变化已让 `/artifact-html` 重渲）。`client.js` 不变（仍 2,474.0 KB）。
- 验证（仓库根目录，exit 0）：`artifact-scaffold` **28→29**；`artifact-html` **109→112**；`html-render` **490→493**；`client-build` 16；全套 **152/152 FILES, FAILED 0**；T1/T2 **0/0**；`arch` `126/2/1503/1503/53/106`；`check-routes` ok。
- 兼容复核（同日，DSH **0.3.0-rc.2**）：`cordis_inspect` 的 `Runtime.getVersion` 为 0.3.0-rc.2；安装 manifest 同为 0.3.0-rc.2；`plugin_manager list_bundles` 的 `dsh-pdf-workbench` 1.8.0 为 enabled/installed，`list_plugins` 的 `include:pdfdesk` 与 `include:preset-pdf-reader` 均 `enabled:true`、`fiberPhase:"active"`（未被兼容性检查拦）。官方 [dsh-v0.3.0-rc.2 Release](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.2) 只有：插件页内置插件配置开启 Computer Use；修 npm CUA helper 签名、旧 profile 的 `agents` 配置启动失败、会话面板展开异常；加 cua-mcp 官方模板。安装的升级指南在 `v0.3.0-rc.1` 仅列 `cua-bundle-retired`（CUA 从可选 bundle 移到内置 `ui-cua.enabled`）——本插件不使用该 bundle，无需迁移。`engines.dsh: ">=0.2.2-rc.5"` 仍接受 0.3.0-rc.2；Node 26.13.1 满足最低要求。**无需为 rc.2 改代码**。
- 风险 / 未覆盖：①**未真机**：重启插件实例后点一次「同逻辑」（真实 c19 heading 0 现有「按逻辑」），两张卡应同时出现，顺序固定为同逻辑 → 按逻辑 → 自动；②旧覆盖丢的同 mode 卡不能自动恢复，要重新生成；③旧版程序读新 sidecar 只会取同 heading 的第一条（不报错但不显示第二张），回滚时需知；④同一 headingIndex 不同 mode 的固定排序以 `SCAFFOLD_MODES` 顺序为准（不按点击先后）；⑤`自动` 仍作为独立 mode 存一张卡；⑥升级后未做完整 UI 手测，只核对了运行时插件 active 与官方说明。
- 回退：单 commit `git revert`。
- **CHANGELOG 草稿**：同一道题的「同逻辑」和「按逻辑」拆解卡现在可以同时保留，不再点一个覆盖另一个；同一模式的重新生成只更新自己那张卡。

## T-20261214-124 · 「重新识别第 N 页」仍被截断时自动改发该页图片（真实 c18 第 38 页修好）

- 用户可感知：扫描章笔记页说明里的「重新识别第 38 页」点下去不再白等——那一页先用原来的 PDF 切片重识别；若回来仍是 `finish_reason: "length"`（不完整），宿主自动只把这一页渲染成图片再识别一次，成功后说明页自动换成整章骨架，「生成本节」可用；其它页一个字不变。页面仍会先变灰、出现「正在进行 OCR…」，这一次约 14 秒后页面真的变了。
- 入口：
  - `src/host/ocr.js`：`start()` 的 `only !== null`（`onlyPages` 修补）分支在 PDF 批次跑完后检查新页面的 `finish`；仍不是 `stop` 的页逐页 `deps.slice(source, n, n, retry-n.pdf)` → `deps.raster(pagePdf, dir, OCR_RETRY_DPI)` → `requestOcr({ source: …/p0001.png })` → 用返回页替换 `fresh[index]`，`billed` / `requests` 各 +1 后交给 `mergeOcrPages`。新增导出 `OCR_RETRY_DPI = 150`；`requestOcr` 的 multipart 文件类型改由 `ocrUploadType(source)` 按扩展名给出（`.png` → `image/png`、`.jpg/.jpeg` → `image/jpeg`，其它仍是 `application/pdf`）；`createOcrService(deps)` 新增可选 `raster(pdf, outDir, dpi)`（不传＝旧行为）。`mergeOcrPages` 的 `meta.pages` 现在含图片重试的那一页。
  - `index.js`：给 `createOcrService` 注入 `raster: (pdf, outDir, dpi) => runTool(join(config.toolsDir, 'pdf_raster.py'), [pdf, outDir, String(dpi)])`（复用已有工具，无新脚本）。
  - `test/ocr.test.mjs`：新增两组用例（+6 条）。
- 原因（用户 2026-12-14 20:35 截图 +「OCR 的重新生成有 bug，切换页面……然后点了按钮一直等也没反应」）：
  - **不是**「切换页面打断 OCR」：OCR 任务在 Host 内存的 `jobs` 里（`createOcrService`），换页/换章都不取消；真数据 `c18/ocr.json` 在 20:32:12 被改写、`job.elapsedMs=10535`、`requests=1`、`pagesPerRequest=1`、`cost.pages=1`，说明那次「重新识别第 38 页」确实跑完了并写了 sidecar。
  - 真因：c18 第 38 页走 PDF 切片时识别模型在「图 106」的坐标轴标签处退化——从 `$y$ $-\pi$ $0$` 起把 `$-\pi$ $0$` 循环输出到 8192 token 上限：`finish_reason: "length"`、15184 字（真 sidecar 的 15184 字；诊断期直接调 API 复现：10414ms、同样 15184 字、`output_tokens: 8192`）。`mergeOcrPages` 重算 `needsReview` 仍是 `[38]`，笔记门 `chooseNoteText` 仍拒 → 说明页与点之前逐字相同 → 用户看到「没反应」。
  - 同一页渲染成 150dpi PNG（`pdf_raster.py`，952×1440）后走 `text_recognition`：`finish_reason: "stop"`、1511 字、2356ms，正文从页首到脚注 ①② 完整（`附注 10`、`命题 2` 都在）。所以只在「PDF 已返回 length」时追加图片重试；整章 OCR 的行为不变。OCR 官方文档（https://api-docs.deepseek.com/zh-cn/guides/ocr/ ）写明 `file` 接受 PNG/JPEG/WebP/GIF/BMP/TIFF 等图片，且请求只允许 `purpose` + `file` 两个字段（没有可调的输出上限）。
- 契约：无新路由 / locale 键 / 存储键 / sidecar schema（仍 version 1，`pages[].finish`、`quality.needsReview`、`cost` 字段不变）；`createOcrService` 的 `deps` 只增可选 `raster`；`mergeOcrPages` 的 `cost.pages/cny` 与 `job.requests` 反映真实计费（截断页 + 图片重试＝2 页 ¥0.003）；`chapter-ocr` 路由的 `estimateCny` 仍是按点名页数的估价（1 页＝¥0.0015，未把可能的重试算进去）。`client.js` 不变（2,474.0 KB / 2,533,341 B），`arch-snapshot` 零 diff（`126/2/1503/1503/53/106`）。
- 验证（仓库根目录，exit 0）：`node --check index.js` / `src/host/ocr.js` / `test/ocr.test.mjs`；`node test/ocr.test.mjs` → **61/61 checks**（55→61，+6：PDF 截断后重试图片一次且 `p0001.png` 为 `image/png`、150dpi；图片结果替换截断页且 `needsReview` 清空；未重试的页逐字不变；计费 2 页 ¥0.003 与 `requests=2`；PDF 一次 `stop` 时不多渲染不多付）；`node test/ocr-route.test.mjs` → 24/24；全套 **152/152 FILES, FAILED 0**（43.5 s）；T1/T2 exit 0；`arch-snapshot` ok（`126/2/1503/1503/53/106`）；`check-routes` ok（32 files / 36 context names）；基线 `client-build` 16 项通过（本轮未动 `client.js`）。**真实端到端探针**（仓库外 `.dsh-scratch/ocr-probe/integration-retry.mjs`：真实 c18 PDF + 真实 `pdf_range.py` / `pdf_raster.py` + 真实 OCR 接口，书库是 c18 sidecar 的临时副本，不碰真实数据）：`onlyPages:[38]` → `state:done`、`elapsedMs:13756`、`requests:2`、`cost:{pages:2,cny:0.003}`、第 38 页 `finish: length→stop`、`chars:1511`（到脚注）、`needsReview:[]`、`coverage:1`、第 37 页原文逐字一致。诊断期直接调 API 4 页（PDF 切片 / PNG / rich_layout / raster PNG 各 1 页）≈ ¥0.006。
- 风险 / 未覆盖：①**未在真实 GUI 里点过**（Host 改动，需重启插件实例）；**真实 c18 的 sidecar 本会话没写**（探针只写临时副本），重启后需在 c18 笔记页再点一次「重新识别第 38 页」：预期 ~14 s 后说明页变骨架；②回退只在 `onlyPages` 修补路径触发；整章 OCR 仍可能再出现 `length` 页（这时说明页的按钮就是出口）；③若图片重试仍 `length`，行为退回今天这样（页面保持说明页、不另弹提示）；④**既有缺陷（未修，另开单元）**：`src/host/routes/ocr.js` 的 `status` 在 `job.state !== 'running'` 时只要 sidecar 在就答 `state:'done', cached:true`——修补任务若报错（例如渲染失败），错误会被这个「durable truth」盖掉，客户端只看到 done → 刷新 → 没提示；⑤每次触发回退多识别 1 页（多 ¥0.0015），`estimateCny` 没算这一步；⑥150dpi 只在 c18 第 38 页实测，其它书/页型未验；`pdf_raster.py` 依赖 PyMuPDF，缺包时任务报 `raster-failed`（又会被④遮住）；⑦取消：重试循环每页前检查 abort，单个请求仍有 200s `withTimeout`；⑧图片识别结果不再带 `<|ref|>`/`<|box|>` 几何标记（`text_recognition` 的图片路径没有它们），`blocks` 为空——目前没有使用逐块坐标的功能依赖 OCR 的 blocks。
- 回退：单 commit `git revert`（`deps.raster` 可选，删掉回退分支即旧行为；无数据迁移 / 缓存版本变化）。
- **CHANGELOG 草稿**：扫描章笔记页的「重新识别第 N 页」如果在 PDF 上又被识别成半截，现在会自动把那一页渲染成图片再识别一次；成功后说明页直接变成整章骨架，可以开始生成笔记（该页会计两次识别费，约 ¥0.003）。

## T-20261214-125 · 修补 OCR 的报错不再被「done」盖掉；OCR 运行中「重新识别第 N 页」始终不可按

- 用户可感知：①重新识别第 38 页时如果任务失败（渲染失败、接口报错、超时），或者图片重试后那一页仍不完整，现在会看到一行明确的错误（例如「重新识别后第 38 页仍不完整（输出达到上限），这一章暂时还不能用来记笔记」），不再像之前那样页面不变、像没点过；②笔记页的「重新识别第 N 页」在 OCR 运行期间始终是灰的不可按——切到别的章 / 别的页签再回来也一样；不再有 60 秒后自动变回可点的定时器。
- 入口：
  - `src/host/routes/ocr.js`：`status` 的「sidecar 是 durable truth」只在该 sidecar 过质量门（`ocrQualityUsable`：coverage ≥ 0.8 且 needsReview 空）时生效；内存 job 是 `error` / `cancelled` 而 sidecar 不可用 → 原样返回该 job 的 state/error（不标 `cached`）。job 为 `done` 或无 job 时照旧（sidecar 说了算）。
  - `src/host/routes/chapter.js`：`ocrQualityUsable` 加 `export`（逻辑未变），供 status 复用，阈值只有一份。
  - `src/host/ocr.js`：`onlyPages` 修补写完 sidecar 后若点名页仍有 `finish !== 'stop'` → 抛 `OcrError('still-incomplete', '重新识别后第 N 页仍不完整（输出达到上限），这一章暂时还不能用来记笔记')`；`job.cny` 先记成这次实际账单（如 2 页 ¥0.003），job 以 error 落定。sidecar 照常写盘（needsReview 仍如实标着那几页）。
  - `src/host/routes/notes.js`：`note-html` 的 `pageAction` 新增 `busy: ocrRunning`（读 `options.ocr.status(book, code).state === 'running'`）。
  - `src/host/html-render.js`：`pageActionHtml` 支持 `busy: true` → `<button … disabled data-pdfdesk-busy="true" aria-busy="true">`；**删掉** `BRIDGE_ACT_HEAL_MS = 60000` 的 60 秒自愈定时器（它会在 OCR 仍在跑时把按钮恢复可点）。点击后页面仍立即置灰 + busy。
  - `src/client/app/panes/reader.js`：`re-ocr` 分支在点下时立刻 `forgetNoteHtml(bookId, code)`（切走再回来重新向 Host 取 note-html，拿到 disabled 按钮，不再拿旧缓存的可点页）；轮询 `poll(60)` → `poll(750)`（72 s → 15 min，和答案任务一致；单次 OCR 请求上限 200 s，旧上限会让长任务里的页面再也等不到刷新）。`client.js` 重建 **2,533,386 B**（2,474.0 KB；+45 B）。
  - 测试：`test/ocr.test.mjs`、`test/ocr-route.test.mjs`、`test/note-html.test.mjs`、`test/html-render.test.mjs`、`test/workspace-split.test.mjs`。
- 原因（用户 2026-12-14 20:5x：先要求修掉 status 盖报错，再说「切页面那个重新生成 OCR 的按钮状态会更新为可按状态，但是应当始终在 OCR 时保持不可按」）：
  - status：`job.state !== 'running'` 时只要 `loadOcr` 读到 sidecar 就答 `state:'done', cached:true`；可 `onlyPages` 修补的前提正是「sidecar 在但不可用（needsReview 非空）」，修补 job 失败后照样读到它 → 客户端只看到 done → `refresh()` → 说明页原样 → 报错被吞。
  - 按钮：可点状态只是页内 DOM 的 `disabled`；切章 / 切页签会重建 note-html iframe（若客户端缓存没清还会拿回点之前的 HTML），新页面不知道 job 还在跑；即便没切页，旧桥脚本的 60 秒定时器也会把按钮恢复可点。
- 契约：不新增路由 / locale 键 / 存储键 / sidecar 字段；`note-html` 页内 `<button>` 多一个可选 disabled 状态（`pageAction.busy` 仅 Host 内部描述符）；`chapter-ocr` status 的语义修正（error/cancelled + 不可用 sidecar 不再报 done）；新增内部错误码 `still-incomplete`（只出现在 job.error 文本里，无路由错误码表变化）；`chapter.js` 多导出一个纯函数。`arch-snapshot` 零 diff（`126/2/1503/1503/53/106`）。
- 验证（仓库根目录，exit 0）：`node --check` index.js / src/host 全部模块 / client.js；`node test/ocr.test.mjs` → **63/63**（61→63：仍截断的修补以 error 落定并点名页、sidecar 仍落盘仍标 needsReview、cny 保留实际 2 页）；`node test/ocr-route.test.mjs` → **26/26**（24→26：不可用 sidecar 不再压过 cancelled 修补 job、error 状态的修补报错原样返回且不标 cached）；`node test/note-html.test.mjs` → **114/114**（112→114：running → 按钮 disabled + data-pdfdesk-busy + aria-busy；settled → 可点）；`node test/html-render.test.mjs` → **496**（493→496：busy 描述符渲染 disabled、非 busy 不带、Host 渲染的 busy 按钮点了不发消息；原「60 秒自愈恢复」改为「按下 / 忙时不再被定时器恢复」）；`node test/workspace-split.test.mjs` → **327**（326→327：poll(750)、点下即 forgetNoteHtml）；全套 **152/152 FILES, FAILED 0**（42.1 s）；T1/T2 exit 0；`arch-snapshot` ok；`check-routes` ok（32 files / 36 context names）；`node test/client-build.test.mjs` → 16 项 ok；`node scripts/build-host-ui.mjs`（放宽沙箱一次，esbuild spawn）→ 151713 / 18804 bytes，无产物 diff。
- 风险 / 未覆盖：①**未真机点过**（Host + client 都改了，需重启插件实例）：建议先跑一遍成功路径（c18 第 38 页 → ~14 s 变骨架），再验证切到别的章 / 页签再回来时按钮保持灰；②点击到 Host 登记 job 之间有一个毫秒级窗口，此间切走重刷可能拿到可点按钮——再点也只会 join 同一个 running job（`service.start` 单飞），不会重复扣费；③取消耗时页面保持 disabled，随后轮询 refresh 会把按钮恢复（job cancelled + 不可用 sidecar → status 返回 cancelled → notice + refresh）；④**拿掉 60 秒自愈**：如果 pane 完全没收到点击消息 / 轮询断了而 job 又在跑，按钮会一直是灰的，直到切换页面重读 Host（Host 按 job 真状态渲染）；这是按「始终不可按」要求做的取舍；⑤`job.done` 在 still-incomplete 时被 `fail()` 归 0（进度字段）；账单仍以 sidecar.cost 和 job.cny 为准；⑥`chapter-status`（前缀状态）的 `ocr.state` 仍是「sidecar 在否」的旧口径（未动，`task.js` 的 gate 靠它）；⑦`estimateCny` 仍不包含图片重试那一页（T-124 已记）；⑧T-124 风险④（status 盖报错）由本条修掉。
- 回退：单 commit `git revert`（同时还原 `client.js` 与测试；无数据迁移）。
- **CHANGELOG 草稿**：扫描章的「重新识别第 N 页」在 OCR 进行中会始终保持灰、不能再点（切到别的页再回来也一样）；重新识别失败或那一页仍不完整时，会直接告诉你原因，不再毫无反应。

## T-20261214-126 · 扫描章「生成本节」提速 ~3×：本节原文预算 16k→120k，截断时提示词如实说缺页

- 用户可感知：c18 第一节的生成笔记从 91 秒降到约 30 秒（实测，同模型同提示词），而且不会再把「原文只给了前 9 页」的尾巴交给模型去猜：c19 §1 之前被 16k 截断后**悄悄漏写**了第 11–15 页的 4 个地址（thm-ex-11、thm-thm-4、thm-cor-1、thm-cor-2），现在 23 页全文一次给足，28 个地址全在。真库 66 节全部能在一次注入里给全（旧预算下 9 节被截）。
- 入口：
  - `src/host/note-task.js`：`NOTE_SECTION_TEXT_CHARS` **16,000 → 120,000**（与章节文本注入上限同级）；JSDoc 里「section 3–6 页」的旧假设改成真数据（c18 §1 23 页 39,947 字、c19 s-6 85,263 字）。
  - `src/host/note-task.js` `noteTaskPrompt()`：新增可选 `sectionMissing?: { from, to } | null`。给了且 `sectionText:true`（被预算截断）时，不再说「本节原文已给出，逐字引用即可；不要再用 pdf_text」，改为「章节地图和本节原文的前段在系统说明里，但第 a–b 页还没有给出。先用 pdf_text 一次性把这些页读完（每次最多 8 页），再开始写卡片，不要凭猜测补写没给出的页」。`sectionMissing` 缺省/为空时提示词逐字节不变。
  - `src/host/note-task.js` `runTask()`：`sectionMissing: scanSection !== null && scanSection.omittedFrom > 0 ? { from: omittedFrom, to: omittedTo } : null`。
  - 测试：`test/note-task.test.mjs`（+3 条，283→286）。
- 原因（用户 2026-12-14 20:5x：「看到第18章第一节的生成笔记时间，我觉得时间有些太长了，你看看有没有优化空间，不降低质量」）：
  - 真实任务 `note-382b2fca…`（卓里奇数分二 c18 §1「与傅里叶级数有关的一些主要的一般概念」p1–23，deepseek-official / deepseek-flash，reasoning_effort high）：`startedAt→endedAt` **91.05 s**，28 张卡全中（coverage 28/28），usage input 37,507 / output 27,596 / cacheRead 52,096 / total 117,199。
  - DSH 会话 `session-4ecf2b34…` 的逐事件时间线：会话建立→请求 66 ms、`pdf_text` 结果 23/33 ms（**Host 开销总计 <0.15 s**）；**step1 1.58 s**（998 字推理：发现「原文只给到第 9 页」与提示词「本节原文已给出…不要再用 pdf_text」矛盾，调用 `pdf_text 10-16`）→ **step2 40.5 s**（30,303 字推理，规划完 28 张卡后发现例 15 的结论在 p17 之后，又调 `pdf_text 17-20`）→ **step3 48.7 s**（30,903 字推理**从头再规划一遍** + 9,387 字最终 JSONL）。真正的时间都在模型思考里；多出的 2 轮是 16k 预算截断 + 自相矛盾的提示词造成的。
  - 16k 预算下 c18 §1 只装得下第 1–9 页（15,111 字），全节 39,947 字；而块尾自己写着「本节后几页未给出：第 10–23 页…再用 pdf_text 读」，提示词却写「不要再用 pdf_text」。对照：c19 §1 一次成功（15 页 15,115 字，单 step 28.5 s）但它也被 16k 截在第 10 页，输出 20 张卡 vs 应写 24 个地址，缺的正是 p11–15 的 4 个。
  - 真库扫描（`section-survey.mjs`，66 节）：16k 截断 9 节；32k 仍截 4 节；48k 覆盖 65/66；**120k 覆盖 66/66**（最长 c19 s-6 70 页 85,263 字）。
- 实测 A/B（仓库外探针 `.dsh-scratch/note-perf/ab-full-section.mjs`）：把真实会话的 system 段 + 用户提示词原样重建，只把「本节原文」块换成 `sectionPageText(ocr.md, 1, 23, 120000)` 的全文（39,947 字；system 36,601→41,480 字），用同一 `deepseek-flash`、`reasoning_effort: high`、`max_tokens: 256000` 直接调官方 Chat Completions 一次：**HTTP 200、finish_reason stop、created→保存 ≈29.7 s**；prompt_tokens **24,878**（cache hit 8,704）、completion_tokens **10,015**（reasoning 6,220）、total **34,893**（旧 3 轮 117,199，约 1/3.4）；返回 7,799 字 → `parseNoteJsonl` 0 错、`validateNoteCards` ok、**29 张卡**：旧 28 个地址全在且顺序一致 + 多一张 `s-1` 节概述卡（旧结果没写它）。按官方空闲时段 flash 价估算：旧 ≈¥0.149 → 新 ≈¥0.056（约 62% 少；probe 只带 system+user，不含 tools 定义；正式流程的工具表会让 prompt 略大）。
- 契约：不改路由 / locale / 存储 / sidecar / 前端；`noteTaskPrompt` 只多一个可选入参，不传时提示词逐字节不变；`NOTE_SECTION_TEXT_CHARS` 是 Host 内部常量（唯一引用处 `note-task.js`）。`client.js` 不变（仍在 T-125 的 2,533,386 B）；`arch-snapshot` 零 diff（`126/2/1503/1503/53/106`）。
- 验证（仓库根目录，exit 0）：`node --check src/host/note-task.js`、`test/note-task.test.mjs`、`index.js`、`client.js`；`node test/note-task.test.mjs` → **286/286**（283→286：截断切片如实说缺页并先 pdf_text；默认预算容纳 23 页 ~39k 全文；显式 5k 预算仍报告漏页并可生成漏页说明）；全套 **152/152 FILES, FAILED 0**（43 s）；T1/T2 exit 0；`arch-snapshot` ok；`check-routes` ok（32 files / 36 context names）；未动 `client.js`。
- 风险 / 未覆盖：①**未在真实 GUI 重生成验证**（Host 改动需重启插件实例；重生成会重写该节卡片，未在真实书库执行）；上面 A/B 是真实接口 + 真实数据、单样本（n=1），与旧结果相比：措辞/短名因采样而不同、例子的一句话更短（如 thm-ex-9：旧 100+ 字 → 新 ~70 字）、多一张 s-1 概述卡；**28 个原地址全中且全部过校验**，没有漏地址；是否接受这些措辞差异需要用户手测看一眼。②更大 prompt 的输入成本：最长节 85k 字（约 5 万 token）仍在 1M 上下文与 256k 输出预算内；但若模型拿到更多原文后推理反而变长，提速会小于预期（本次实测没有）。③>120k 字的节仍会截断，走新提示词让模型一次性读完缺页（依赖模型照做）。④只改了按节（scope=section）的扫描章；整章/答案/收入等路径未动。⑤probe 的 `created` 只有秒级精度，29.7 s 是 created→scratch 文件 mtime 的近似（原 `elapsed` 只量了响应头，353 ms 是头到达时间，不是总时长）。
- 回退：单 commit `git revert`；或只把 `NOTE_SECTION_TEXT_CHARS` 改回 16_000（提示词改进与测试可保留）。
- **CHANGELOG 草稿**：扫描版章节点「生成本节」时，程序会把这一节的 OCR 原文整段交给模型（不再只给前 9 页、再让模型翻两三遍 PDF），笔记生成从约 91 秒缩到约 30 秒，也不再因为原文被截断而漏掉后面的定理和例子。


## T-20261214-127 · 书库首页（LibrariesDeck）两页重做：蓝图主视觉、能力带、索引与统一的字阶/token

> 后续：第 1 页的能力带与主视觉按用户真机反馈在 T-130 整体重做（第 2 页未变）；T-127 的说明保留为历史。

- 用户可感知：首次进入的书库首页（实际渲染的 `LibrariesDeck`，两页翻页那一版）两页都换了面貌，结构和动作一个不少：
  - **第 1 页（书库 / 空库）**：标题上方多了一条蓝线 kicker「把一本书，读成一套工作台」；标题下新增 4 条能力带（2×2）：每一问都带出处 / 笔记按节生成 / 扫描章也能读 / 多一种读法。像素鲸改成 accent 蓝的实底，后面垫一层等距网格、刻度尺、双环与准星组成的 `aria-hidden` 蓝图（`DeckBlueprint`）。书库卡与「添加书库」卡的边框统一 10px 圆角，当前卡顶部一条 accent 线；卡内标题字（添加书库 / 还没有书库）改为宋体 34px；主按钮在 deck 内改用 accent 蓝。页头/页尾的 `LIBRARIES · 01 / 02` 这类全大写英文换成中文「书库 01 / 02」/「各种功能 02 / 02」；底部翻页条加了「↑ ↓ 翻页」键盘提示。
  - **第 2 页（各种功能）**：标题区多了 kicker（复用 `homeToolsHint`）与 lead（复用 `heroLead`）；五片斜块的名字保持，编号 01–05 改成块底的大号宋体数字，选中块与面板都加 accent 顶线、面板改成 surface 底 + 实线框；面板标题 34px、正文 14px、元信息 12px；页尾同样有键盘提示。五个页签（拆章 / 导入 / 示例书 / 环境 / 说明书）的内容与按钮原样保留。
  - 动画全部收短：翻页 .34s→.2s、卡片/斜块/悬停 ≤.18s、面板切换 .3s→.16s、入场 .5s→.16s 且去掉 stagger 延迟；**删掉像素鲸 26s 漂移动画**；`prefers-reduced-motion: reduce` 下 transition/animation 全部为 none（已用计算样式核过）。配色只用 `--pdf-*`（带既有 `--dsw-*` 回落）：没有新增 token、没有硬编码颜色、没有渐变/玻璃/发光。
- 入口：
  - `src/client/features/shelf/deck.js`：新增 `CAPS`（4 条能力带的 locale 键）与 `DeckBlueprint()`（纯 SVG 装饰）；`LibrariesDeck` 的两页标题包进 `header.md-deck-head`（kicker + h1 + lead）；第 1 页标题后渲染 `ul.md-deck-caps`（`01..04` + 标题 + 说明）；两页的 meta 改为 `librariesTitle / deckFunctions` + `01 / 02`；两个 `md-deck-barright` 加 `md-deck-keys`；根节点在 `PixelWhale` 前多渲染 `DeckBlueprint`。**未改**任何 state、事件、props 签名或 `props.on*` 调用。
  - `src/client/app/theme.js`：整体重写原 `.md-deck*` 样式块（约 580 行，仍是 append 在文件尾之前的老位置），新增 `.md-deck-blueprint / .md-deck-head / .md-deck-kicker / .md-deck-caps / .md-deck-cap* / .md-deck-meta-name / .md-deck-meta-no / .md-deck-keys`，并统一样式（见下）。附 `@media (max-width:980px)`、`@media (max-height:720px)` 两段紧凑规则与 reduced-motion 段。
  - `src/client/shared/locale.js`：zh/en 各 +10 个键（`deckKeysHint`、`deckKicker`、`deckCap{Ask,Notes,Ocr,Mats}{Title,Text}`，只增不改已有关键/占位符）；`test/arch/snapshot.json` 由 `arch-snapshot.mjs --write` 重写：localeKeys **zh 1503→1513 / en 1503→1513**（routes 126、prefix 2、localStorage 53、endpoints 106 均不变）。
  - `client.js`：`node scripts/build-client.mjs --out client.js` 重建 **2,533,386 → 2,543,668 B（2,484.1 KB）**；`node scripts/build-host-ui.mjs` 重建 vendor（151713 / 18804 bytes，**无 diff**）。
  - **没改**：`LibrariesPage`（`libraries.js`，当前只被 `shelf.js` 留了一行未使用的 import，不会渲染）——按用户 2026-12-14 晚确认只改真正显示的 Deck；没改 `env.js` 的共享安装器组件、其它界面 CSS、路由/存储/schema/package 字段/版本号。
- 原因：用户 2026-12-14 晚要「第一次下载插件进入的首页」更高级、高科技、眼前一亮，并补充「两页都调整」。**交接文档 §2.1 把首页写成了旧 `LibrariesPage`（.md-home），与代码冲突**：`use-workbench.js:1421-1424` 实际渲染的是 `LibrariesDeck`（T-20261213-69 两页翻页改版）；发现后停下向用户说明并获确认「改真正显示的 LibrariesDeck」。原 Deck 的问题：标题区只有一句 lead，没有说明「这工作台能做什么」；鲸鱼是 7% 灰水印几乎看不见；卡片/标题/元信息字阶很多样（9–15px 混杂）；斜块只有 10px 小号数字，留白很大。此次改动针对这些，保留用户认可的「两页翻页 + 五片斜块」结构。
- 契约：locale **只增键**（zh/en 各 +10，已 `--write` 并同步快照）；无新路由 / 端点 / 存储键 / sidecar / 事件名 / props 签名；`client.js` 仅由源码重建。
- 验证（仓库根目录，exit 0）：
  - `node --check src/client/features/shelf/deck.js`、`src/client/shared/locale.js`、`client.js` 均 0；`node test/theme-scope.test.mjs` → **17 checks** 全 PASS（所有 `var(--pdf-*)` 带回落）；`node test/client-modules.test.mjs` → 9 checks ok；`node scripts/check-routes.mjs` → route modules ok（32 files / 36 context names）；`node scripts/arch-snapshot.mjs` → ok（`126/2/1513/1513/53/106`）。
  - `node scripts/build-client.mjs --out client.js` → 2,543,668 B；`node scripts/build-host-ui.mjs` → 151713 / 18804 bytes 无 diff；全套 **152/152 FILES, FAILED 0**（43.2 s）；T1/T2 **0/0**；`client-build.test.mjs` 在全套里通过（16 项）。
  - 视觉：仓库外 `.dsh-scratch/deck-gallery/`（真 `LibrariesDeck` 组件 + 真 `theme.js` CSS + 假 DSH token，esbuild 打包）截图 `shots/final-{p1,p2,empty}-{1280,1600,1920}-{light,dark}.png` **18 张**（1280×800 / 1600×1000 / 1920×1100），`final-report.json` 的 `sw>w / sh>h / overflow` **0 条**；另拍第二页其余四页签（import/sample/env/manual）1600 亮暗 8 张；添加书库卡（card=1）1600 亮暗 2 张。窄窗 sanity 1024×720、980×700 三态无横向溢出、能力带与卡片不相交（`narrow.mjs`）；980×700 空态曾因单列能力带把底栏挤出，已撤销单列并加 `@media (max-height:720px)` 紧凑规则后通过。
  - 顺手修掉（同一屏内、首轮画廊暴露）：`KitInput` 外层 span 与内层 input 都带 `.md-input`，deck 里「添加书库」卡内第二行（目录选择 + 名称）的名称输入框原本溢出卡片右边（宽 206 > 可用）；加 `.md-deck-form .md-kit-input { display:flex; min-width:0 }` + 内层 input `flex:1 1 0; width:100%; box-sizing:border-box` 后与卡片右缘对齐（1600 亮暗截图 + 探针量宽确认）。
- 风险 / 未覆盖：① **未在真实 DSH 插件实例里重启看过**（客户端改动不热更；要重启 DSH 才会加载新 `client.js`）；画廊用假 token（浅色近似 DSH 默认、深色为自拟 token），与真机具体色值可能有细微差别，真实字体（System 宋体/SF Mono）也可能与 Edge 截图不同。② 真机 1280 以下（如 980 宽/700 高）只在画廊量过，刚好贴底；低于 980 的旧规则未新做完整适配。③ `LibrariesPage` 旧页仍在源码里（未被渲染），本轮没动它；`shelf.js` 里那行未使用的 import 也没清（留待另开单元）。④ 环境/说明书两个页签在画廊里因假壳没接 API 会显示 `Failed to fetch`/占位空值，这是画廊假壳现象，不代表真机。⑤ 深色下 `--pdf-border-strong` 与 `--pdf-accent` 的对比是按假 token 校的，真机若 accent 更亮/暗需微调 `--pdf-border-strong` 用于蓝图的 opacity（一处）。⑥ `md-deck-*` 旧样式「无阴影/单一圆角」被替换为设计系统的 10px 圆角 + `--pdf-shadow`（只有一张档）——若用户偏好旧的无阴影纸感可再调。
- 回退：单 commit `git revert`（含 `client.js`、locale 与快照；新增 locale 键可留在快照里只是多键）。
- **CHANGELOG 草稿**：书库首页两页重做——第 1 页加了蓝色蓝图与像素鲸主视觉、四条能力说明（每问带出处 / 笔记按节生成 / 扫描章 OCR / 多一种读法）；第 2 页的五片功能区有了大号索引导航与统一的 accent 选中态；两页的标题、卡片、按钮和字体层级重排为同一套设计系统，动效缩短并支持减少动态效果。

## T-20261214-128 · 发布前准备：清掉 next.md 的本机路径泄漏，build-dist 转绿；环境下载 pin 全量核对（未改 pin / 未发版）

- 用户可感知：无运行时代码变化、无新功能。打包前自检发现并修掉一个会中断 `build-dist.ps1` 的泄漏：旧改动记录里有一条本机用户的绝对路径，分发副本的泄漏扫描报 `LEAK docs/changes/next.md:4880` 并中止，旧的 dist zip 被删除后没有新 zip；把该条记录改写成仓库外 workspace 根目录的相对说法（`.dsh-scratch/cleanup-20261214-1330/`）后，`build-dist.ps1` 通过并产出 `dist/dsh-pdf-workbench-1.8.0.zip`。同时删掉 `tools/__pycache__`（未被 git 跟踪的 31 个 .pyc / 908,822 B，跑过 Python 工具后留下）并重建，让分发包不再带这些本机字节码。
- 入口（只为留痕）：`docs/changes/next.md`（第 4880 行旧记录脱敏；无其它被跟踪文件含本机用户目录路径）；`build-dist.ps1` 未改；`package.json` 未改。`package.json.files` 的所有条目（含 `安装与分发.md`）均实际存在（先前 PowerShell 控制台把中文显示成乱码，`JSON.parse`/`node` 读为正确文件名）。
- **环境下载核对（2026-12-14，只读，pin 全部未改）**：探针在 `.dsh-scratch/env-check/`（`check.mjs`、`assets-api.mjs`、`asset-hash.mjs`；不进 git）。
  - 本机直连 `github.com` 超时（无监听代理：注册表 `ProxyEnable=0`、7890/7897/10809 均无监听），所以插件里的 GitHub release URL（python / typst / font）用 Node `fetch` 直接请求失败；`files.pythonhosted.org`、`api.github.com`、`tug.org`、`python.org` 可达。改用 **GitHub API 的 release 元数据 + API asset 端点**（`Accept: application/octet-stream`，302 到 release-assets.githubusercontent.com）核对同一份资产。
  - Python 阅读工具包 CPython：`PYTHON_URL`（`…/20261124/cpython-3.12.16%2B20261124-x86_64-pc-windows-msvc-install_only.tar.gz`）与 GitHub API 的 `browser_download_url` **完全一致**（包括 `%2B` 编码）；API size **47,497,711** = `PYTHON_BYTES`；API digest `sha256:8152ff5b…8778` = `PYTHON_SHA256`；经 API asset 端点下载实得 **47,497,711 B、sha256 8152ff5b6c6c044ddbbaa3531dda59cb9ce5bd6cb670d4c9ac2e3ab91afa8778、匹配**。
  - wheel PyMuPDF：URL 直接可达 206，实得 **16,257,645 B** = `bytes`，sha256 `3d1f1ec2…bc59b` 匹配。wheel Pillow：URL 直接可达 206，实得 **2,554,951 B** = `bytes`，sha256 `1d846aea…668a` 匹配。
  - Typst：`TYPST_URL` 与 GitHub API 的 `browser_download_url` 完全一致；API size **22,463,684**；API digest `sha256:19ce3551…6736` = `TYPST_SHA256`；经 API asset 端点下载实得 **22,463,684 B、sha256 19ce3551153c2fe7ee9fa2f95208310c8f4d3209fedb699e0333faf8913f6736、匹配**。
  - 小赖字体：`FONT_DOWNLOAD_URL` 与 GitHub API 的 `browser_download_url` 完全一致；API size **22,220,806**；API digest `sha256:e2f68daf0e72777a8cf58bc83de1b98634b251e537ddbfca24b0ae50d1802da2`；经 API asset 端点下载实得 **22,220,806 B、sha256 与 API digest 一致**（代码**没有**字体 sha256 pin，只有 1–60 MB 大小界限与字体签名校验；实际签名 `00 01 00 00`、`looksLikeFont` true、在界内）。建议后续发布前在 `fonts.js` 加 sha256 pin（本轮不改）。
  - 外链：TeX Live `https://tug.org/texlive/acquire.html` → 200；Python `https://www.python.org/downloads/windows/` → Range 206；GitHub Releases API（本插件 latest）→ 200，`tag_name: v1.8.0` 与 package.json 一致。
  - 文案体积：工具包 47,497,711 + 16,257,645 + 2,554,951 = **66,310,307 B ≈ 63.24 MiB**（「约 63 MB」成立）；Typst 22,463,684 B ≈ **21.42 MiB**（「约 21 MB」成立）。
  - 本机已装环境实测：`%LOCALAPPDATA%\dsh-pdf-workbench\python\python.exe` → fitz 1.24.14 / PIL 10.4.0（与两个 wheel pin 一致）；`typst.exe --version` → 0.15.1；`~/.dsh/pdfdesk/fonts/Xiaolai-Regular.ttf` 存在 → 与 pin 一致。
  - 上游更新（只报告，**没改 pin**）：python-build-standalone 最新 tag **20261211**（pin 是 20261124；最新里仍有 `cpython-3.12.16+20261211-x86_64-pc-windows-msvc-install_only.tar.gz`，size 47,531,873）；Typst 最新 v0.15.1 = pin；kose-font 最新 v3.126 = pin；PyPI 最新 PyMuPDF **2.2**（pin 1.24.14）、Pillow **13.0.0**（pin 10.4.0），均有 cp312/win_amd64 候选轮子。
  - **发现的可疑缺口（未修，留待决定）**：① `python-install.js` / `typst-install.js` / `fonts.js` 的下载只有直接 HTTPS / Node fetch，没有 `update.js` 那套本地代理 / 环境变量代理回退；在本机这样 `github.com` 不通、`api.github.com` 可通的网络，三个 GitHub 资产按钮会报下载失败（URL 本身没问题）。可考虑复用 `update.js` 的代理候选或 API asset 回退，但这是 ≥3 文件的新单元，需用户确认。② 字体缺 sha256 pin（见上）。③ `build-dist.ps1` 只剔除 `tools/typst`、`tools/py.cmd`、`tools/node.cmd`，仍会把工作树里可能存在的 `tools/__pycache__` 以及 `test/`、`docs/`、`scripts/` 打进 zip；这次靠清掉 pycache 才干净，建议以后让脚本排除 `__pycache__` / `*.pyc`（本轮未改脚本）。④ 从当前**脏工作树**跑 `npm pack --dry-run --ignore-scripts --cache .dsh-scratch/npm-cache` 显示 687 files / 20,551,446 B unpacked，包含被忽略的 `tools/py.cmd`、`tools/node.cmd`、`tools/typst`（clean worktree 里这两个 cmd / typst 不在 git 中，日常 npm 发布仍须按 `docs/RELEASE.md` §2.1 从干净 worktree 做）。
- 分发与发布检查：`powershell -NoProfile -ExecutionPolicy Bypass -File .\math-desk\build-dist.ps1`（cwd=workspace 根）→ exit 0，`release guard: clean`，输出 `dist/dsh-pdf-workbench-1.8.0.zip` **9,930,341 B / 860 entries**；zip 内 `vendor\host-ui.cjs`、`vendor\host-ui.css`、`src\host\{python-install,typst-install,fonts}.js`、`tools\pdf_thumbs.py`、`tools\pdf_raster.py` 均在；`tools\typst`、`tools\py.cmd`、`tools\node.cmd`、`*__pycache__*` 均不在；`client.js` 2,543,668 B 与仓库一致；`cordis.patch.yml` 无 `libraryDir:` 行且仍有 pdfdesk 行。
  - 仓库外守门：`check-keys.mjs` exit 0（missing zh/en none）；`check-deps.mjs` exit 0（declarations tracked 7，无 forward refs）；`release-guard-test.mjs` exit 0（RELEASE GUARD OK）。
  - `host-test.mjs`：**失败，环境原因未绿**。运行到 backup 导入时 `EACCES/EPERM: rename …\artifact-fixture\库\产物\测试书\c02\.import-*.tmp -> 讲义.pdf`。查 ACL：workspace 根显式有 `Everyone Deny DeleteSubdirectoriesAndFiles`（子目录继承）—— Windows 上覆盖已存在文件的 rename 需要父目录 DELETE_CHILD，它被拒绝；不是本轮代码改动（backup.js 三周未动，本轮也没碰），换新 fixture / 一次 `danger-full-access` 仍是同一 ACL。没有修改工作区 ACL 来绕过。建议在别处跑一次确认或让负责人决定是否给测试用临时目录。
- 发布状态（**未升版 / 未 tag / 未 push / 未发 Release / 未发 npm / 未改市场**）：package.json 1.8.0、package-lock 根 1.8.0、README 两处 1.8.0、安装与分发.md 1.8.0；最新本地 tag v1.8.0 → 836a978；本地 main 比 v1.8.0 多 285 个提交、比 origin/main 多 283 个提交。`docs/changes/next.md` 有 340 个 T 记录；带 `(T-n)` 的 45 个提交全部能对上记录；但 `CHANGELOG.md` 仍停在 v1.8.0（1.8.0 之后的用户条目要等 ci 在用户明确发布时补），README、`docs/features.md`（v1.4.0 基线）与 `assets/screenshots-*.jpg` 仍偏旧。下一版版本号（可能 1.9.0）与是否发布、是否收紧 engines.dsh / 升级 ui-primitives 需用户拍板。
- PREFLIGHT 三面（本轮首页）：数据面——新首页不落盘任何新数据，无新备份项；环境面——新首页只有 SVG/CSS/React 展示，无新运行时依赖、无新命令；契约面——仅 locale 只增 10×2 键并已 `--write`，路由/存储/schema 未变。
- 风险 / 未覆盖：① 上述 GitHub 直连失败是本机当下网络状态，不代表用户机器；没有改下载传输层。② 环境下载只在 API asset 端点核了字节与 hash、未在真实按钮里走一遍（需要用户重启并在联网环境点一次）。③ host-test 未绿原因见上（ACL）；④ zip 仍是 1.8.0 命名，内容包含 1.8.0 之后未发布的改动（build-dist 按当前 package.json 版本命名）——**不能把这份 zip 当正式 1.8.0 发布**；真正发版须先按 ci 流程决定版本、写 CHANGELOG、同步版本号并重新打包。
- 回退：本条只改了 `docs/changes/next.md` 的文字与 git 外 scratch；无需回退运行时；zip/dist 不进 git。
- **CHANGELOG 草稿**：无（发布前准备，不面向用户；真正发版时由 ci 从上面的 T-127 等条目整理）。

## T-20261214-129 · 设置页清掉过期 AI 设置：思考模式（日常/高质）、风格提示词、其它 AI 调用行、过期的「会话这一行暂未生效」

- 用户可感知（用户 2026-12-14 晚：「设置页的一些已经删除的内容要删一下，比如这个高质模式（当时的权宜之计，已经用不上了）」）：设置 → AI 模型 顶部不再有「思考模式（日常模式 / 高质模式）」两个按钮与说明，也不再有「风格提示词（可改）」的日常 / 高质两个文本框和「恢复默认」；「模型」区只剩「整章翻译」与「阅读器会话」两行（「其它 AI 调用」行没有任何地方读取，已删），底部的「会话这一行暂未生效……正在修」过期提示也删了。AI 模型页现在是：当前 DSH 默认 → 跟随/选取模型（翻译、阅读器会话）→ 自检 → 章节 OCR。
- 同时删掉背后的旧行为：`sessionSeedText` 不再读 `readAiMode()` / `readStylePrompt(daily|quality)` 往新会话 brief 里塞那一句旧「阅读方式」。新会话只走当前契约（qaContract / exerciseContract / guideContract / OUTPUT_SEED_LINES）；此前旧「高质模式」的「充分展开、写长答案」还会被拼进同一份 brief，和单档短答契约打架。
- 入口：
  - `src/client/features/settings/dialog.js`：删 import 的 `readAiMode / readStylePrompt / writeAiMode / writeStylePrompt`；删 3 个 state；AI pane 删「思考模式」「风格提示词」两段 section；`aiRows` 删 `other`；`aiChoices` 删 `other`；删 `settingsAiPending` 段落。
  - `src/client/features/settings/prefs.js`：删 `readAiMode / writeAiMode / readStylePrompt / writeStylePrompt` 及导出；`AI_CHOICE_KEYS` 只留 translate/session；删 `DEFAULT_STYLE` import 与 `AI_MODE_KEY` import。
  - `src/client/shared/storage-keys.js`：删 `AI_MODE_KEY`（`pdfdesk:ai-mode`）。**不迁移**用户浏览器里的旧值（留着但没人再读）。
  - `src/client/features/questions/inject.js`：`sessionSeedText(bookRow, chapter, position, paths, daily, tier, attachments, concepts, mode)` → 去掉 `daily` 参数，`const lines = [header]` 不再 append style prompt；import 只留 `readOutputMode`。
  - `src/client/features/sessions/create.js`：删 `readAiMode` import；`seedFor` 调 `sessionSeedText(..., paths ?? null, tier, attachments, concepts, mode)`。
  - 删 `src/client/shared/note-style.js`（唯一内容 DEFAULT_STYLE，唯一消费者是上面删掉的 readStylePrompt）。
  - `src/client/shared/locale.js`：zh/en 各删 13 个键：`aiModeHeading/aiModeHint/aiModeDaily/aiModeQuality/aiModeDailyHint/aiModeQualityHint/aiStyleHeading/aiStyleHint/aiStyleDaily/aiStyleQuality/aiStyleReset/settingsAiOther/settingsAiPending`（共 26 行）。
  - 测试只跟着改函数签名：`test/output-mode.test.mjs`（2 处 seed 调用少一个 `false`）、`test/seed-attachments.test.mjs`（1 处）、`test/seed-guide-page.test.mjs`（1 处）；没有放宽断言。
  - `test/arch/snapshot.json`：`--write` 后 zh 1502 / en 1502 / localStorage 52（这一步时 1500/1500/52，随后 T-130 又加回 `deckCapHeading/deckCapHint` 两键到 1502/1502）；routes 126、prefix 2、endpoints 106 不变。`client.js` 重建到 2,535,635 B（见 T-130 最终 2,543,904 B）。
- 原因：用户截图里还看到「思考模式 — 日常模式 / 高质模式」和「风格提示词」。代码核对：`readAiMode` 只被 `sessions/create.js` 的 `seedFor` 用来把旧 prompt 写进 `sessionSeedText`；`readAiChoice('other')` 全仓没有消费；`settingsAiPending` 所描述的「session 行还没接线」已不成立（`ensureSharedBranch` / `ensureSharedPrefix` 都带 `choice: readAiChoice('session')`，Host `routes/chapter.js` 交给 `services.agentOptions(choice)`）。故整块删掉而不是只藏 UI。
- 契约：locale 只减 13 键 ×2；localStorage 删 `pdfdesk:ai-mode`（用户浏览器里的残余值不删不迁移，只不再读）；不新增路由/存储/schema；旧会话记录里的档位解析（`KNOWN_TIERS` / `TIER_TITLE`）保留未动。
- 验证（仓库根目录，exit 0）：`node --check` dialog/prefs/inject/create/locale 五文件；`output-mode` **61**、`seed-attachments` **7**、`seed-guide-page` **12**；全套 **152/152 FILES, FAILED 0**（42.6 s）；T1/T2 **0/0**；`theme-scope` 17；`check-routes` ok；`check-keys` / `check-deps` ok；`arch` `126/2/1502/1502/52/106`。**未在真实 DSH 实例里重新打开设置页核对**（数据在 SettingsDialog 的纯渲染里，需重启后看；真机截图由用户前一轮提供）。
- 风险 / 未覆盖：① 用户曾自定义过的「日常/高质风格提示词」今后不再生效（存于浏览器的旧值保留，不清理）；如需个性化风格，改由 DSH 的系统提示/模型思考档位负责。② 旧代码的 `readAiMode` 默认日常；新会话 brief 少那一行后，所有 `qaContract / exerciseContract / guideContract` 仍保留，测试 `output-mode / seed-guide-page / seed-attachments` 覆盖了 seed 主路径。③ `settingsTabAi` 的标签仍叫「AI 模型」，与现在只有两个模型选择 + OCR 一致。④ README 仍有「思考模式与风格」两处旧描述（下个会话重写 README，本轮不动）；`docs/changes` 旧记录不改历史。
- 回退：单 commit `git revert`（locale/快照回滚；用户残余 localStorage 不受影响）。
- **CHANGELOG 草稿**：设置 → AI 模型 删掉了过时的「思考模式（日常 / 高质）」和「风格提示词」，以及没在用的「其它 AI 调用」和不准确的旧提示；新会话统一按现在的短答 / 习题 / 导读契约作答。

## T-20261214-130 · 首页第 1 页按真机反馈重做：动感碎片版式、可点开的能力说明、修掉按钮文字换行；第 2 页不动

- 用户可感知（用户 2026-12-14 21:5x 真机截图反馈，原话大意：「字有一些超出胶囊位置了」「功能没有很好体现作用，不能点击展开详细说明」「第二页我很满意，第一页不行，结构、内容都是」「想要动感 PPT 的感觉，炫酷、帅、潮流」「保全功能的情况下重设计第一页」）：
  - **第 1 页重排成动感 slide**：左侧为「kicker（数学与专业教材 · AI 精读工作台）→ 大号宋体标题（更大的 clamp）→ 一句把定位说清的新 tagline」；标题后垫一个 136px 的 `01` 幽灵数字与一团 accent 径向光晕（本轮经用户明确许可，用了渐变/光晕，超出原设计系统禁令）。右侧仍是书库卡叠放，但不再绝对定位乱飞，而是收进 `md-deck-home-grid` 的右列（344px），随内容列垂直居中；下方翻页点/箭头仍在。
  - **能力说明改成 4 块斜切「碎片」**（`01 每问都带出处 / 02 笔记按节生成 / 03 扫描章也能读 / 04 不止一种读法`）：每块像第 2 页的斜刀片，大号宋体数字 + 粗标题；当前选中的一块用 accent 渐变、深/浅前景字、放大（flex-grow 1.45）并带一点光晕，其余为低对比渐变片并上下错位。**点击一块 → 下方滑出一句详细说明（每个能力都改写成能讲清插件到底做什么的 2–3 行）；再点同一块收起；点另一块换说明。** `aria-expanded` 同步。
  - **修掉真机上的按钮文字溢出**：真实 DSH 里 `KitButton` 渲染的是 host primitives（`<button class="Button_button Button_sm Button_primary">`），不再带 `.md-btn` 类，所以上一版基于 `.md-btn` 的 nowrap/尺寸样式在真机上不生效，「进入书库」「选择目录…」被挤成两行。现在 `.md-deck button.Button_button`（以及回退 `.md-btn`）统一 `white-space: nowrap`；卡片脚 / 表单行的按钮 `flex: none`，表单行垂直居中；短后 host 按钮不会再折字。输入框走 host `Input_wrap`（32px 高），不再有 fallback 版的 49px 撑高。
  - **空库态**：同样左侧 hero + 碎片、右侧 344px 的「还没有书库」建库卡（路径、选目录、名称、添加），列宽与有书库时一致，碎片标题不再被压成折断的两行。
  - 文案也换成真实功能：kicker 改为「数学与专业教材 · AI 精读工作台」；tagline 改为「边读边问，回答带页码；笔记、习题与导读，按章长成你的产物。」；4 条详细说明覆盖：带出处短答（p.N 可跳回）/ 骨架与按节笔记卡 / 扫描章 OCR 与 LaTeX / 双语、数学配图、习题拆解、白纸与框选。新增 `deckCapHeading`（它能为你做什么）、`deckCapHint`（点一块，展开看它怎么工作），改写 4 个 `deckCap*Title/Text` 值。
  - **第 2 页未动**（用户满意）；只共用 host UI 加载后的按钮 nowrap 规则（无视觉回退，v5 p2 截图确认）。
- 入口：
  - `src/client/features/shelf/deck.js`：`CAPS` 仍是 4 项（不再在碎片里渲染 text，改为 detail）；新增 state `cap`（默认 0）；`LibrariesDeck` 第 1 页正文换成 `md-deck-home-grid`（左 `md-deck-home-main`：head + caps + detail；右 `md-deck-home-side` 或空态 `md-deck-home-empty`）；`ul.md-deck-caps` → `section.md-deck-caps` 内含 `md-deck-caps-head / md-deck-caps-row / button.md-deck-cap[data-on][aria-expanded]` 与 `p.md-deck-cap-detail`；原有 stack、emptyCard、addForm、arrows、onUse/onAdd/onRemove/onReveal/onPick 等原样复用。
  - `src/client/app/theme.js`：重写第 1 页能力带相关 CSS 为 `md-deck-home-* / md-deck-caps-* / md-deck-cap*`（`clip-path` 斜切、渐变、光晕、nth-child 错位、active 放大；保留 `--pdf-*` 变量与 fallback，但新增了 `linear-gradient` / `radial-gradient` / `filter: drop-shadow` / `blur`，这是用户明确要求「超出严格要求」「炫酷」的设计授权）；增加 `.md-deck button.Button_button` nowrap、`.md-deck-cardfoot button`/`.md-deck-formrow button { flex: none }`、`.md-deck-formrow { align-items:center }`；`@media (max-width:980px)` 同步 home-grid 列宽 300；`@media(max-height:720px)` 调整第 1 页标题/行高/碎片尺寸；reduced-motion 加 `.md-deck-cap { transition:none }`。
  - `src/client/shared/locale.js`：新增 `deckCapHeading/deckCapHint`（zh/en），改写 `deckKicker / deckTagline / deckCap*Title / deckCap*Text` 的值（键名不变，占位符不变）。
  - `test/arch/snapshot.json`：localeKeys zh/en 1500 → **1502**，其余不变（`126/2/1502/1502/52/106`）。
  - `client.js`：`node scripts/build-client.mjs --out client.js` 重建 **2,543,904 B（2,484.3 KB）**；`scripts/build-host-ui.mjs` 无 vendor diff。
  - 仓库外画廊 `.dsh-scratch/deck-gallery/`：**升级为加载真实 `vendor/host-ui.cjs` + `host-ui.css`**（entry mock fetch + global require 注入 React/ReactDOM；index 补 `--dsw-alias-button-primary-fill` 等 host token 的近似假值），以后截图才走与真机相同的 `KitButton → host Button` / `KitInput → host Input` 分支，不会再用 fallback `.md-btn` 骗自己。新增 `interact.mjs`（点碎片 / 收起 / 换碎片 / 箭头切到添加书库卡 / nowrap 与 rect 检查）。
- 原因：上一版（T-127）第 1 页的能力说明是 2×2 文字小卡 + 单薄的两行摘要，不能点、不能展开，也没把「这插件能做什么」说明白；用户在真机截图里还发现宿主 Button 与画廊 fallback 的差异导致按钮文字折行。用户明确要「动感 PPT」、炫酷、有行动感的第 1 页，并授权突破原设计禁令。
- 契约：只加 2 个 locale 键、改值；无新路由/存储/schema/事件/props 名（只加本地视图 state `cap`）；第 2 页的 tab/blade/panel 逻辑未改。设计约束变更：在用户当前明确指令下，第 1 页新增 token 派生渐变、径向光晕、更大的 display 字号；仍不写裸色值（用 `--pdf-*` / color-mix / `transparent`；SVG `currentColor`）。
- 验证（exit 0）：`node scripts/build-client.mjs --out client.js` 2,543,904 B；`node scripts/arch-snapshot.mjs` ok（`126/2/1502/1502/52/106`）；`theme-scope` 17；`check-routes` 32 files/36 context；`check-keys` / `check-deps` ok；全套 **152/152 FILES, FAILED 0**（42.6 s）；T1/T2 **0/0**；`node --check client.js`、`src/client/features/shelf/deck.js` ok。
  - 真实 host-primitives 画廊（v5）：18 张主态（1280×800 / 1600×1000 / 1920×1100 × light/dark × p1/p2/empty）+ 第二页 4 页签亮暗 8 张 + 添库卡 2 张；`v5-report.json` `sw>w / sh>h / overflow` 0；窄窗 1024×720 / 980×700 无横向溢出、无卡片/碎片交叠。
  - `interact.mjs`：初始 `[true,false,false,false]`、`进入书库` 按钮 `white-space: nowrap`、单行；点第 3 块 → `[false,false,true,false]`，detail 变「扫描章在建会话或生成笔记之前…」；再点收起 → detail null；点右箭头 → `activeCard` 变 `md-deck-card md-deck-add`，`b`按钮变「添加书库」、nowrap。**重复测试中 host 版按钮选择器的命令行管道截断会报 EPIPE，脚本实际输出如上**。
- 风险 / 未覆盖：① **仍未在真实 DSH 桌面窗口重启后看最终版**（用户上一轮提供了旧版 v1 的真机截图；本轮真机未验；需要重启 DSH 再看）；gallery 现在加载真 host primitives，但 host token 的色值是近似值。② 用户已授权渐变/光晕，这与旧 `pdfdesk-design-system` 的禁令冲突；本单元按用户当前指令优先，若觉得过了可以调低 `.md-deck-home-main::before` 的 20% / blur 14px 或去掉。③ 窄窗 <1100 时 4 个碎片变窄，非选中块的 6 字标题在 980/1024 下会折成两行（未截断/未溢出）；1280 起单行。若要窄屏也单行，需在 ≤1100 减 padding 或字号（下轮可调）。④ 点开/收起的 detail 从 `CAPS[cap].text` 读取；cap = -1 时不渲染 detail，标题行提示仍在。⑤ 旧 T-127 的「2×2 能力带」设计已作废，历史记录保留。⑥ 首页仍留下旧 `LibrariesPage`（.md-home，未渲染）未动。
- 回退：`git revert` 本 commit；若要只回退版式可把第 1 页 markup 恢复为 T-127 版的 `ul.md-deck-caps` + 旧 CSS（T-127 commit 0577fdc）。
- **CHANGELOG 草稿**：书库首页第 1 页重新设计成动感版式：大标题 + 幽灵「01」+ 四块可点开的斜切能力碎片（每问带出处 / 笔记按节生成 / 扫描章也能读 / 不止一种读法），点一块展开它到底能做什么；还修掉了真机上「进入书库」「选择目录…」按钮文字被挤成两行的问题。第 2 页保持不变。

## T-20261214-131 · 首页第 1 页改瑞士风：浅蓝选中块、00–04 动态背景编号、新四块说明（两个加粗文字链跳拆章）；第 2 页不动

- 用户可感知（用户 2026-12-14 晚：「现在的 01『每问都带出处』的色块太深了，将蓝色改淡一些，降低攻击性，背景的数字跟随点击改变，未点击时是 00；现在的元素很好，结构按照『瑞士风』重排一下」，并给出四块新说明原文）：
  - **瑞士国际主义版式**：第 1 页保留原有元素（kicker / 大标题 / lead、四块可点开的能力块、说明面板、右侧书库双卡与箭头、底部翻页条、蓝图细线），重排为左主右副的模块网格：标题换成 Helvetica/Arial/PingFang 系统的**粗体无衬线大字**（`font-weight:800`、紧字距），kicker 加粗拉字距；原来的斜切/错位/渐变/放大/光晕全部去掉，改成 2×2 等宽编号索引块（上：大号编号 + 右上角 `+/−`，下：粗体标题），块与块之间用细分隔线，标题区一条 1px 文字色横线作分节。
  - **蓝色改淡**：选中块不再整块深蓝，而是 `color-mix(--pdf-accent 9%, --pdf-bg)` 的浅蓝底 + 2px accent 顶线 + 蓝色编号（暗色主题用 accent 16% 的暗蓝底）；说明面板同样是浅蓝底 + 3px accent 左边线，正文仍是 `--pdf-text` 深色字；实测浅色选中块底色约 `rgb(232,237,250)`（真宿主 `color(srgb 0.923 0.945 0.993)`），再也没有深蓝底白字。悬停只是 `--pdf-bg-sub` 浅底；焦点环 2px accent。
  - **背景大数字跟随点击**：`.md-deck-home-index` 现在显示 `00`（未选中，默认）或所选块的 `01`–`04`；点同块收起回到 `00`。数字为无衬线 700、约 172px 的 accent 浅水印（opacity .17，重挂载 180ms 淡入；reduced-motion 关闭动画）。四块按钮的 `aria-expanded` / `data-on` 与说明面板 `data-idle` 同步；说明面板始终占位（min-height 104px），切换不跳版。
  - **四块新说明（默认收起，点开逐块看）**：`01 PDF按章拆分`（含两个**加粗下划线** accent 文字链 `“拆分会话”`、`“拆分工具”`，都是 `<button>`，点任一个 `turn(2,'split')` 跳第 2 页「拆章」页签；文案里加引号一起进按钮避免引号落单换行）；`02 边读边问问题`；`03 按需生成答案`；`04 自动总结笔记`。中文按用户原文落稿（仅规范空格与标点），英文补译四段；`[[…]]` 标记在 `deck.js` 的 `capCopy()` 里解析成链接，locale 仍只存纯字符串。
  - **同页视觉收尾**：右侧书库卡 / 添加卡 / 空库卡改成直角、无阴影、无旋转（背卡平移 16px 露出边线），「添加书库 / 还没有书库」换无衬线粗体，箭头按钮改直角方框；第 1 页的像素鲸隐藏、蓝图细线 opacity 降到 .22，让网格与编号做主视觉（**这是为了让瑞士网格干净做的装饰退场，若用户想保留鲸可把 `.md-deck[data-page="1"] .md-hero-whale` 的 `display:none` 去掉**）。**第 2 页完全没动**（真宿主与画廊截图均为原样）。
- 入口：
  - `src/client/features/shelf/deck.js`：`CAPS` 改为 `deckCapSplit/Ask/Answers/Notes` 四组键；新增 `capCopy(raw, openTab)` 解析 `[[…]]` → `button.md-deck-cap-link`；state `cap` 默认 `0 → -1`；新增 `capNo = String(cap < 0 ? 0 : cap + 1).padStart(2,'0')` 写入 `.md-deck-home-main[data-cap]` 与 `.md-deck-home-index`（key=capNo）；页面 1 的 `.md-deck-caps-head` 只留 `h2`（hint 移进说明面板的空态 `.md-deck-cap-idle`）；新增 `.md-deck-cap-panel[data-idle]`（`aria-live=polite`）包住 idle/说明；四个块加 `aria-controls="md-deck-cap-panel"`。
  - `src/client/app/theme.js`：重写第 1 页样式块（`md-deck-home-* / md-deck-caps-* / md-deck-cap* / md-deck-cap-panel / md-deck-cap-link`）；删掉 `.md-deck-home-main::before` 径向光晕与 `clip-path` / gradient / drop-shadow / blur；新增 `@keyframes md-deck-index-in`；同页卡片/空库卡/箭头改直角无阴影无旋转；`@media(max-height:720px)` 同步新尺寸；reduced-motion 增补 `md-deck-home-index` 与 `cap-panel`。颜色仍只用 `--pdf-*`（全部带 `--dsw-*` 回落）+ `color-mix`，无新硬编码色值。
  - `src/client/shared/locale.js`：zh/en 各改 4 组 `deckCap*Title/Text` 值；新增 `deckCapSplitTitle/Text`、`deckCapAnswersTitle/Text`，删掉不再使用的 `deckCapOcrTitle/Text`、`deckCapMatsTitle/Text`（净 0，**locale 键集合有变**：`arch-snapshot.mjs --write` 已重写，zh/en 各 1502）；`deckCapHeading/deckCapHint` 未改。
  - `test/arch/snapshot.json`：`--write` 后 localeKeys 仅上述 4 加 4 删 ×2，routes 126 / prefix 2 / localStorage 52 / endpoints 106 不变。
  - `client.js`：`node scripts/build-client.mjs --out client.js` 重建 **2,543,904 → 2,547,896 B（2,488.2 KB）**；`scripts/build-host-ui.mjs` 重建 151713 / 18804 bytes，**vendor 无 diff**。
- 原因：用户觉得选中块深蓝太有攻击性，并要求背景编号从 00 起随点击变化；四块说明换成更能讲清「拆章 → 边读边问 → 按需习题答案 → 自动笔记」流程的新文案，其中第一块的「拆分会话 / 拆分工具」要可点直达第 2 页拆章。用户明确要「瑞士风」重排，故把 T-130 的装饰性动感元素换成网格、粗无衬线字阶、编号索引、浅蓝块与直角卡片；T-130 的「整块深蓝 + 白字 + 放大 + 光晕」被本单元取代。
- 契约：不改 props 签名、不改任何 `props.on*` 调用、不改第 2 页 tab/blade/panel 逻辑、不新增路由/存储/schema/事件；locale 值改写 + 键集合 4 换 4（已 `--write`）；`client.js` 仅由源码重建；无版本号 / tag / push。
- 验证（仓库根目录，exit 0）：
  - `node --check client.js`、`index.js`、`src/host/*.js`、`src/host/routes/*.js` 全部 0；`node scripts/build-client.mjs --out client.js` → 2,547,896 B；`node scripts/build-host-ui.mjs` → vendor 无 diff。
  - `node test/theme-scope.test.mjs` → **17** checks PASS；`node test/client-modules.test.mjs` → **9** checks；`node test/client-build.test.mjs` → **16** checks ok；`node test/shelf-tree.test.mjs` → **68** checks；`node scripts/check-routes.mjs` → ok（32 files / 36 context names）；`node scripts/arch-snapshot.mjs` → ok（`126/2/1502/1502/52/106`）；全套 **152/152 FILES, FAILED 0**（42.7 s）；T1/T2 tsc **0 / 0**；仓库外 `check-keys.mjs`（missing zh/en none）、`check-deps.mjs`（declarations 7 / forward refs none）、`release-guard-test.mjs`（RELEASE GUARD OK）全部 exit 0。
  - **deck-gallery（真 `LibrariesDeck` + 真主题 CSS + 真 host-ui primitives）**：`shoot.mjs swiss` → 18 张主态 `shots/swiss-{p1,p2,empty}-{1280,1600,1920}-{light,dark}.png` + 第 2 页其余四页签 1600 亮暗 8 张；`swiss-report.json` 18/18 `sw=w / sh=h / activeOver=false / overflow=[]`（bad=0）。`caps.mjs` → 1600 亮/暗 + 1280 亮的四块各点开共 12 张 `swiss-cap{1..4}-{1600,1280}-{light,dark}.png` + `swiss-caps-report.json`：编号 01–04 对应，说明 2–3 行，面板 104–106px，不裁切、`panelOverBar=false`、`activeOver=false`、`over=0`。`swiss-narrow-*`（1024×720、980×700 三态）无横向溢出、`capsOverlapCard=false`、`cardOverBar=false`。英文 `swiss-en-*`（1600 light，idle + 四块）全部 `over=0`、无裁切、不压底栏。
  - `interact.mjs`（1600 light，`.click()`）：初始 index=`00`、4 块 `aria-expanded=false`、idle 文案可见；点 01→`01`，02→`02`，03→`03`，04→`04`；再点 04→回 `00` 且 idle 恢复；`“拆分会话”/“拆分工具”` 均为 `font-weight:700`、`text-decoration: underline`、accent 色；点「拆分工具」→ `data-page=2`、`activeBlade=拆章`；回第 1 页点「拆分会话」→ 同样到第 2 页拆章。右箭头/进入书库等原行为未改（脚本仍可切到添加书库卡、按钮 nowrap）。
  - **隔离真宿主截图**（`.dsh-scratch/hometest` 51999，1600×1000，真实 token）：`shots/real-swiss-idle-1600.png`（00、未选中）、`shots/real-swiss-cap1-1600.png`（01、浅蓝块、两条链接）、`shots/real-swiss-p2-split-1600.png`（点链接后第 2 页拆章）；`real-swiss-report.json`：真实浅色选中块 `color(srgb 0.923 0.945 0.993)`、`.md-inner` 1040、main 566、`over=[]`、切页后 `page=2`；测试宿主用完已停（51999 已关闭）。
- 风险 / 未覆盖：① **用户真实 DSH 实例尚未重启加载本版**（客户端改动不热更；需重启 DSH 后看）；真机只验证了隔离宿主 + 无头 Edge，未操作用户桌面。② 真机深色主题未截（深色只在画廊假 token 下核过：`swiss-*-dark.png`、`swiss-cap*-1600-dark.png`），真实深色 token 可能有细微色差。③ **第 1 页的像素鲸被隐藏、蓝图 opacity 降为 .22**：属于为瑞士版式做的装饰退场，若想保留鲸/更明显蓝图，改 `.md-deck[data-page="1"] .md-hero-whale` / `.md-deck-blueprint` 的两条规则即可。④ 「拆分工具」链接与「拆分会话」一样只跳第 2 页「拆章」页签顶部，**没有自动滚到面板里的「分片工具」小节**；如需定位到小节要再加锚点/滚动。⑤ 英文标题在 1600 宽会折成两行（「PDF / reading」，无溢出），英文四段说明 3–4 行时面板由 104 长到 130px 并让整块内容垂直居中上移 13px（无裁切/无重叠）。⑥ 窄于 980 的窗口本轮未新做完整适配（媒体查询沿旧规则）；未测浏览器缩放/大字号模式。⑦ 四块说明的长文本是用户原文 + 标点微调，若要求逐字（如「html」小写、「按需的生成」）需再改 locale 值。
- 回退：`git revert` 本 commit（同时回滚 client.js、locale、快照）；不发版、不升版本。
- **CHANGELOG 草稿**：书库首页第 1 页换成瑞士风：粗体无衬线大标题、2×2 编号能力索引、选中块与说明面板改为浅蓝底（不再整块深蓝）；背景大号索引未选中显示 00，点 01–04 跟着切换，再点收起；四块说明更新为「PDF按章拆分 / 边读边问问题 / 按需生成答案 / 自动总结笔记」，其中「拆分会话」「拆分工具」是加粗文字链，可一键跳到第 2 页拆章。第 2 页保持不变。

## T-20261214-132 · AI 直接写出的习题 HTML 也能顶替笔记里那一组，并带上 同逻辑/按逻辑/自动/看笔记 按钮（无 addresses 侧车时按「习题N」+ 题数推断）

- 用户可感知（用户 2026-12-14 晚：「现在单独告知 AI 解答出的习题不能被收入到笔记里去，需要优化，按道理应该是可以『顶替』的，而且也没有『按逻辑』生成等按钮，这些按钮是『习题生成的 html 产物』都应该有的，需要修改」）：
  - 在习题会话里直接对 AI 说「解答习题一」写出的 HTML（如 `卓里奇数分二 第十七章 习题一 解答.html`，没有 `.addresses.json` 侧车）现在**会被笔记页认领**：笔记的「习题一」组不再是一排空题/「生成解答」占位，而是 `习题一 · 第 6 页` + `打开《习题一 解答》` 的链接卡（由它顶替原来那一组），链接直接打开这份 AI 解答 HTML。
  - 打开这份 HTML，每个题干的「题干」标题行右上角现在有 **同逻辑 / 按逻辑 / 自动 / 看笔记** 四个按钮（此前一个都没有）。点任一种拆法后返回的拆解卡能写回这份产物的 `.scaffold.json` 并渲染成「拆法：… · N 步」卡（同模式覆盖、三模式共存规则不变）。
  - 之后若在笔记页点「生成解答」圆钮，会**写回已有的这份 AI 产物**（不再另建一份 Host 规范名页面）；Host 会把原有 7 题解答收编进 `.solutions.json` 并补齐 `.addresses.json`，已解出的题不会丢。
- 根因（真实 c17 现场）：
  - 该章 `c17 习题` 会话只收到用户一句「解答习题一」（5 字）；模型自己 `write` 了 `产物/卓里奇数分二/c17/… 习题一 解答.md`，再 `article_pdf({format:'html', layout:'handout'})` —— **没传 `addresses`**。目录里只有 `.md/.html/.html.meta.json`，没有 `.addresses.json`；旧 HTML 的 `data-pdfdesk-action` 数为 **0**。
  - `routes/artifacts.js` 的旧 fallback 只有「整章 exr 数 == 页面 `##` 数」一种：c17 全章 exr **53**、这页 `##` **7** → 不触发，题节无地址 → 三个按钮不出现。`routes/notes.js` 的 `exerciseProductsOf` 也只认 `.addresses.json` → 笔记页的 `exercises` 计划为空 → 没有习题组链接（无法顶替）。
  - 同时发现真 bug：c17 的 `习题一` 在旧分组里只剩 **5** 题（`习题二` 反常 13 题）。`exerciseSectionOf` 的跨节继承只走了一跳：`#5`（p7，§2 起始页）继承了 §1，但 `#6/#7` 又用 `sectionForTheorem(#5)` 重算，落到 §2。改为把「上一题实际被放进的 section」继续往后传，c17 分组从 **5/13/11/15/9 → 7/11/11/15/9**（总和仍 53，`习题二` 回到 thm-exr-1-s2…11 共 11 题）。不修这个，按题数推断也会因 7≠5 而不触发。
- 入口：
  - `src/host/note-projection.js`：`exerciseSectionOf(record, sections, previous, previousSection = null)` 多接一个“上一题已定的节”；`exerciseSectionIdsOf` 逐题携带 `previousSection`。
  - `src/host/exercise-page.js`：新增导出 `exerciseLabelFromStem(stem)`（`… 习题一 解答` → `习题一`，无编号 → ''）、`exerciseHeadingCount(markdown)`（与 `html-render.js` 的 `h2HeadingLines` 同一规则：只数行首 `## `，跳过围栏与 `###`）、`inferredExerciseAnchors(source, stem, count)`（**先**按 stem 的 习题 标签找 `exerciseGroupsOf` 的同名组，且 `count === group.addresses.length` 才按组内地址顺序给 `{headingIndex,address}`；stem 不带标签时保留旧的全章 exr 同数配对；带了标签但数对不上**绝不**再退回全章）；内部 `chapterExerciseAddresses`。
  - `src/host/routes/artifacts.js`：提取 `headingAnchorsFor(library, book, chapter, markdownName, markdown, identity)` —— 有效 `.addresses.json` 永远优先，否则用 `inferredExerciseAnchors`；`renderArtifactHtml` 与 `POST /pdfdesk/artifact-scaffold` 都改调它（后者原来只读侧车，否则按钮点了会 `unknown-address`）。`HTML_RENDERER_VERSION` **14 → 15**（旧 c17 页带 renderer 14 且无按钮，下次打开强制重渲）。删掉局部 `h2Count`/`exerciseAddressesOf`/`chapterExerciseAnchors`。
  - `src/host/routes/notes.js`：`exerciseProductsOf` 在没有可用地址时读同名 `.md`/`.markdown`（`.md` 优先），用 `inferredExerciseAnchors` 推断 addresses，label 改用 `exerciseLabelFromStem`（删 `EXERCISE_LABEL` 正则），source 只在第一次需要时读；新增 `exerciseStemForGroup(library, match, group)`：已有恰好覆盖该组全部地址的产物（含 AI 短标题产物）时用它的 stem，否则用 `exerciseStemOf` 规范名；`GET /exercise-index` 与 `POST /exercise-page`（ensure/solutions/rebuild）用它，所以「生成解答」会接管已有页面而不是另建一份。
  - 测试：`test/exercise-page.test.mjs` 108 → **118**（4 步继承保持在 习题一；label 解析；fenced/### 计数；同标签按组映射；另一标签选另一组；数不符不配；带标签不回退全章；无标签仍全章配对）；`test/artifact-html.test.mjs` 3 处 `renderer === 14 → 15` 断言更新，112 → **118**（无侧车 习题一 5 题=组 → thm-exr-1..5 + 各 5 个三按钮；习题二→thm-exr-1-s2；`习题一 对不上` 3 节→无地址无按钮；无侧车 POST scaffold → headingIndex 4 落盘并重新渲染出拆解卡）；`test/note-html.test.mjs` 114 → **117**（c11 无侧车 3 题产物被笔记页发现：一组一行、`data-pdfdesk-exercises="thm-exr-1,thm-exr-2,thm-exr-3"`、无逐题待写）。`test/note-projection.test.mjs` 334 仍全过。
  - **没改** `client.js`（仍 **2,547,896 B / 2,488.2 KB**，只改 Host 与测试）；无新路由 / locale 键 / 存储键 / sidecar 格式；`arch-snapshot` 仍 `126/2/1502/1502/52/106`。
- 验证（仓库根目录，exit 0）：
  - `node --check` 全部 `src/host/*.js` / `src/host/routes/*.js` / `index.js` / `client.js` 均 0；`node test/exercise-page.test.mjs` **118**、`artifact-html.test.mjs` **118**、`note-html.test.mjs` **117**、`note-projection.test.mjs` **334/334**；全套 **152/152 FILES, FAILED 0**（43.6 s，收尾复跑）；T1/T2 tsc **0 / 0**；`arch-snapshot` ok、`check-routes` ok（32 files / 36 context names）、`check-keys`（none）/ `check-deps`（forward refs none）/ `release-guard-test`（RELEASE GUARD OK）全 0。
  - **真实 c17 只读核对**（`readSource` + `exerciseGroupsOf`）：分组 7/11/11/15/9；`inferredExerciseAnchors('…第十七章 习题一 解答', exerciseHeadingCount(md))` → `thm-exr-1..7`（headingIndex 0..6）；`renderArtifactHtml`（只读，不写真实库）→ `data-pdfdesk-address` 7 个、`scaffold-same` 7、`scaffold-steps` 7、`scaffold-auto` 7、`open-note` 7，全部带 `data-pdfdesk-link="卓里奇数分二 第十七章 习题一 解答"`；`exerciseSolutionsFromMarkdown(md, group.addresses, null)` 能收编 **7** 份答案（2887/529/1262/3483/2667/2408/3633 字）。
  - **真实 c17 的临时副本端到端**（`.dsh-scratch/diag/real-c17-e2e.mjs`，副本在 `.dsh-scratch/diag/t132-lib`，真实库未被写入）：`note-html` 200 → 含 `打开《习题一 解答》`、`data-pdfdesk-link="卓里奇数分二 第十七章 习题一 解答"`、`data-pdfdesk-exercises="thm-exr-1,…,thm-exr-7"`；`artifact-html` 200（renderer **15**）→ 7 个 heading 地址、按钮 7/7/7/7（共 28 个 action）；无侧车 POST `artifact-scaffold`（thm-exr-5，steps）→ 200 `{headingIndex:4,address:'thm-exr-5',mode:'steps'}`，重渲出现 `拆法：按逻辑 · 1 步`/“5.1 辅助题”；`exercise-index` 返回 stem = `卓里奇数分二 第十七章 习题一 解答`（7 题，不是规范长名）；`exercise-page ensure` 同 stem、`solved: 7`、写出 `.addresses.json`、**未生成** 第二份规范名产物。
  - 视觉截图：`.dsh-scratch/deck-gallery/shots/t132-c17-exercise-top-1280.png`（1280×1100：7 节每节题干条均出现 `同逻辑 按逻辑 自动 看笔记`，不压星标/题干）、`t132-c17-note-1280.png`（笔记页渲染正常）。HTML 中间产物在 `.dsh-scratch/diag/t132-c17-exercise.html` / `t132-c17-note.html`（不提交）。
- 风险 / 未覆盖：
  - ① **用户真实 DSH 实例尚未重启加载 Host 改动**（无 client 变更，但 Host 模块要重启插件实例才换）；重启后打开 c17 笔记页与 `…习题一 解答.html` 即应看到；旧 `.html.meta.json` renderer 14 → 15 会让所有产物页下次打开重渲一次（一次性成本）。
  - ② fallback 只在「文件名含 `习题N` 且 `##` 数 == 该组题数」时接管；若模型把多题写进一个 `##`、漏题、或文件不叫 习题N，则仍然没有地址/按钮/链接，不猜地址。已有 sidecar 永远优先（原样）。
  - ③ 仅用真实 c17 做了只读与临时副本验证；其它章/其它书的 AI 直写产物只走同一段纯函数测试，未逐本实测。
  - ④ `exercise-index` 的 `hasSolution` 仍只看 `.solutions.json`：c17 这类只有 md 解答、还没有 solutions 侧车的产物，在 picker 首次打开时 7 题都显示为未解；一旦点「生成解答」/ensure 会先收编 7 题并写出侧车（已实测 solved=7），之后再开就准。picker 首次的灰标未改，属后续小优化。
  - ⑤ `exerciseStemForGroup` 若章里同时存在多个恰好覆盖同组的产物，按 `readingNames` 的 zh 排序取第一个；通常只会有一份（ensure 已改成复用）。
- 回退：`git revert` 本 commit（Host 4 文件 + 3 测试文件 + 文档；无 client/存储迁移）。`HTML_RENDERER_VERSION` 回 14 会让旧缓存回退到缺按钮版本。
- **CHANGELOG 草稿**：直接在习题会话里让 AI 解答出的习题页（没有地址侧车的 HTML）现在也能被笔记页认作那一组「习题一 解答」的入口，点「生成解答」会接着写回这一份；并且这类习题页每个题干右上角都会有「同逻辑 / 按逻辑 / 自动 / 看笔记」按钮，拆解结果可以写回页面。

## T-20261214-133 · 白纸文字字号可调并记住（与页内笔记共用）

- 用户可感知：白纸工具条在选中文字工具（T）时出现「字号」滑杆（12–48px，默认 14px）；改过之后，下一段新文字就用这个字号，切章、重开白纸、重启 DSH 后仍然保留。阅读器（含分栏预览）里改的笔记字号也会记下来，白纸与它们共用最后选过的字号。
- 入口：`src/client/shared/storage-keys.js`（新增 `NOTE_SIZE_KEY='pdfdesk:note-size'`，并导出）；`src/client/features/ink/controls.js`（`NOTE_SIZE_MIN/MAX` 供字号滑杆与 clamp 共用）；`src/client/features/blanks/blanks.js`（`readNoteSize` / `writeNoteSize` / `clampNoteSize`；`defaultNoteStyle()` 的 `fontSize` 改为读取记忆；`BlankView` 改为可写入的 `noteStyle`、`changeNoteSize`，且仅在 `tool === 'text'` 时多渲染一组字号滑杆）；`src/client/features/reader/reader.js` 与 `side.js` 的 `changeNoteStyle` 在 `patch.fontSize` 为数字时调用 `writeNoteSize`；`client.js` 重建 2490.5 KB。
- 原因：字号此前只存在组件 state，`defaultNoteStyle()` 固定回 `NOTE_SIZES[0]`（14px）；字体已经有 `NOTE_FONT_KEY` 全局记忆，字号没有。白纸原本没有字号入口，新文字只能吃 14px 默认值，无法「记忆」。
- 契约：localStorage +1 键（52→53，`node scripts/arch-snapshot.mjs --write` 已更新快照）；字号范围 12–48、取整、非数字/坏字符串回落 14；无新路由、无 locale 键、无 schema 变化。存的是数字字符串，旧数据没有该键时继续使用 14px。
- 验证（均 exit 0）：新 `node test/note-size-memory.test.mjs` → 18 checks；`node test/blank-sheet-file.test.mjs` → 37 checks（按新 UI 更新 2 条静态断言：第 7 组仅文字工具时出现、4 个 caption 键）；`blanks-feel` 81、`ink-style` 42、`client-build` 16、`client-modules` 9、`check-routes` 0；全套 `run-all-tests.ps1` → **153 FILES, FAILED 0（51.7 s）**；T1/T2 `tsc --noEmit` → 0 / 0；`arch-snapshot` → `routes=126 source=modules prefix=2 zh=1502 en=1502 localStorage=53 endpoints=106`；`check-keys`（missing none）、`check-deps`（forward references none）、`release-guard-test`（RELEASE GUARD OK）。
- 风险 / 未覆盖：① 未真机；需重启 DSH 后点白纸的 T 工具看新增「字号」组，拖到非默认字号后退出/重开确认新文字沿用。② 选文字工具时多出第 7 组，白纸工具条很窄时可能换行；样式复用了现有 `.md-blank-group` / `.md-note-style-row` / `.md-blank-width` 规则，未新增 CSS。③ 已挂载的另一个上下文（分栏里同时打开着的阅读器）不会实时跟随白纸滑杆，它在下一次挂载/刷新后读到新值；本次只做持久化，不做跨面板广播。④ 仅 localStorage；浏览器存储被禁用时与字体记忆一样只在本次 visit 生效。
- 回退：`git revert` 本 commit（含 `client.js` 与 snapshot）。
- **CHANGELOG 草稿**：白纸里选中文字工具后可以调字号了（12–48px）；这次选的字号会被记住，下一次新建文字、切章、重开或重启后仍然沿用，阅读器里的笔记字号也共用这份记忆。

## T-20261214-134 · 宣传面 2.0：README 改为落地页 + 完整手册，换新截图与市场文案

- 用户可感知：README 从 36.4 KB / 331 行的长手册改成 10.3 KB 的落地页：开头是「PDF 阅读 · 数学与专业教材的 AI 精读工作台」定位句、5 个现有徽章、当前 UI 主图、三步开始和 2.0 学习闭环（笔记四件事 / 答疑收入笔记 / 习题两种拆法 / HTML 同页页签），随后是完整 PDF 能力、适合谁、环境边界、作者手记（Super Big Cup）与反馈许可；完整细节移到新的 `docs/USER-GUIDE.md`（约 30 KB）。`docs/copy/readme-rules.md` 同步改为落地页规则（旧的固定三段开头 / 固定骨架停用）；`package.json` 的 description / keywords 与 `locale/zh.json`、`locale/en.json` 的 `meta.title` / `meta.description` 换成 2.0 的 PDF 教材精读 + 笔记口径；详情预览换成新主图。
- 入口：`README.md`（全篇重写 127 行）；`docs/USER-GUIDE.md`（新）；`docs/copy/readme-rules.md`（全篇按 2026-12-14 用户确认重写）；`docs/copy/promo-2.0.md`（新：GitHub About 文案、topics、发布同步、60 秒分镜、5 个检索问法）；`package.json`（只改 description / keywords，不动 version / engines / exports / dsh）；`locale/zh.json`、`locale/en.json`（只改 `meta.title`、`meta.description` 的字符串值）；`screenshots.json`；`docs/DETAIL.md`、`docs/preview.jpg`（删除旧 `docs/preview.svg`）。
- 截图：采用用户 2026-12-14 23:00 前后提供的 2560×1600 新界面截图，用 Pillow 缩到 1600×1000 JPG（q86）写入 `assets/`：hero、notes-qa、quiz、exercise、qa-chat、reader、reader-dark、whiteboard、shelf、home 共 10 张；`screenshot-home.jpg` 遮掉了库卡片中的本机路径（卡片里只留库名/按钮）。未采用带 `z-library` 书名的两款截图与仍显示 1.8.0 的设置页；删除 8 张未被新文档引用的旧 UI 截图（achievement/bilingual/empty/invert/nested/problems/qa/split），Git 历史仍可找回。
- 原因：README / 市场元数据仍写「PDF 阅读器、四类提问模板、答案存 PDF、思考模式 / 风格提示词、不做 OCR」等 1.8 之前口径，和当前 2.0 的笔记 / 习题 / HTML 主流程相互矛盾；宣传面优化需要先让首屏能读懂新定位，同时留住完整操作说明。用户确认了 2.0.0 为即将发布版本、同意落地页改版并提供了新截图。
- 契约：纯文档 / 非代码变更；无路由 / 存储 / 事件 / locale 键结构变化；只改 package description / keywords（不改 version、engines、exports、dsh）；package.json 仍是 1.8.0、未升版本、未打 tag、未 push（README 用的是「2.0」口径，发布前 CI 仍需按发布流程升 2.0.0 与更新 CHANGELOG / 徽章）。
- 验证：`readme_lint.py README.md` → `OK: 0 error(s), 0 warning(s)`；自写链接核对（README / USER-GUIDE / readme-rules / DETAIL）→ 35 个相对链接与图片全部命中、无缺文件或缺锚点；JSON 解析 package / zh / en / screenshots / snapshot 全通过，`screenshots.json` 10 张均存在；`git status` 仅本单元与 T-133 的记录。
- 风险 / 未覆盖：① 外部门面（GitHub About 的 description / homepage / topics、npm 已发布描述、市场索引条目、dshfind）本次没有改：GitHub API 查到 description=null、homepage 为空、topics 仍只有旧 8 个，npm 与远端仓库仍停在 1.8.0（本地 `origin/main..HEAD` 领先 288+ 提交）；需在真正发布 / push 后才会被索引抓到。给用户 / CI 的现成文案：GitHub description「在 DeepSeek Harness（DSH）里精读数学与专业教材：边读边问，把章节整理成带例证、情景与自测的复习笔记；习题解答与拆解也能收进笔记。」；topics 加 `textbook`、`study`、`ai-tutor`、`note-taking`、`math-education`、`exercise`。② 没有浏览器里的 GitHub 实际渲染截图核对，无真实发布版 README 检查；lint 与本地链接脚本通过。③ `docs/USER-GUIDE.md` 里部分 1.x 细节（翻译、拆分、番茄钟、迁移）是按旧 README 与既有变更记录整理，未逐条重测；2.0 新增的笔记 / 习题 / 空白页段落以本轮源码与截图为准。④ 截图含真实教材页（用户提供），alt 仅描述界面；若著作权上有顾虑，需换成示例书截图（未改内容）。⑤ `docs/features.md` 的 v1.4 基线未在本单元重写。
- 回退：`git revert` 本 commit（连同图片删除与新增；旧截图在父提交仍可找回）。
- **CHANGELOG 草稿**：README 改成了 2.0 的落地页：先说清「数学与专业教材的 AI 精读工作台」是什么、三步怎么开始、2.0 的笔记 / 答疑 / 习题怎么工作，再给完整 PDF 能力、边界和作者手记；旧的详细操作说明移到《完整使用手册》，旧界面截图换成新的 2.0 截图，插件市场的标题、描述与关键词也换成 2.0 口径。
