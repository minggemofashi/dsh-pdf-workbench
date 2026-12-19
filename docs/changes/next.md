# 待发布批次（自 v2.1.1 起）

> 本文件记录 v2.1.1 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v2.1.1.md（2026-12-19）。

## T-20261219-A · 课本习题新增章级 canonical 索引，笔记页打开时后台预热（A 片，暂不可见，B 片接 UI）

- 入口：`GET /pdfdesk/note-html` 成功后按 `extensions.has('math-figure')` 门控后台 `quizService.schedule(...)`（`src/host/routes/notes.js`，`quizService`/`extensionActive` 在 `createNoteRoutes` 闭包）；数据落在 `<library>/.pdfdesk/exercises/<book>/<code>/index.json`（`src/host/exercise-quiz.js`）。
- 原因：新三层习题 bank（B 片）需要一份按 **address** 合并、题干只取 source、旧答案/目录/拆解可复用且不猜的章级 canonical 数据；旧产物只在 `产物/` 按组散落，不能直接当新入口。用户 2026-12-19 要求先落 A 片数据层。
- 契约：新增内部数据文件 `.pdfdesk/exercises/<book>/<code>/index.json`（`format:1, version:1, kind:'chapter-exercise-index'`，不是路由、不是 `/artifacts` 行、不进 `产物/`）；`book-rename.js` 的 `SIDE_DIRS` 与 `book-ids.js` 的 `SIDECAR_DIRS` 加入 `.pdfdesk/exercises`，改书 id 时索引随行；`extensions.js` 新增 `has(id)`（向后兼容）；`note-html` 响应字节/路由/事件/locale 均未变。无新增 `/pdfdesk/*` 路由。
- 入口文件：新增 `src/host/exercise-quiz.js`（`buildChapterQuizIndex`/`chapterQuizHash`/`readChapterQuiz`/`writeChapterQuiz`/`chapterQuizDir`）、`src/host/exercise-legacy.js`（只按 address 合并旧 `.solutions.json` 或已配准 `.addresses.json` 的 md `::: prf`；`catalog`/`scaffold` 补缺；不动未配准旧稿）、`src/host/exercise-quiz-service.js`（`ensure`/`schedule`/`idle`，`book|code` 单飞+dirty 重跑+失败只 warn）；改 `routes/notes.js`、`extensions.js`、`book-rename.js`、`book-ids.js`。
- 验证：`node --check` 9/9 → 0；`node test/exercise-quiz.test.mjs` → 0（97 checks）；`node test/exercise-quiz-route.test.mjs` → 0（24 checks，gate off 不建目录、on 不 await/失败只 warn、notebook/source/产物只读）；回归 `exercise-page`/`exercise-bank`/`exercise-catalog`/`note-html`(125)/`routes-notes`(152)/`book-rename` → 0；`scripts/arch-snapshot.mjs` → 0（routes=146 零 diff）；`scripts/check-routes.mjs` → 0。真实 c02/c18 只读核对（仓库外脚本）：c02 7 组/54 题/answers=3（thm-exr-1/2/4，md）/meta=0/scaffolds=0/旧「习题一」稿未绑定入 unmapped；c18 3 组/34 题/answers=13（solutions 12+1）/meta=25/scaffolds=4；answerAddressNotInSource=0、statementMismatch=0。
- 风险：canonical 答案按 address 绑定，parser 改 id 时旧答案进 `orphanAnswers`（不删不显示，地址复现可恢复）；同地址多条等权旧答案取排序靠前者并 warn；`chapterQuizHash` 含 md 答案 mtime 派生 `updatedAt`（只影响缓存失效）；A 本身无用户可见变化，B 接入后可见「课本习题」章级浏览/解答。
- 用户可见：无（内部数据层；B 片接入后可见章级课本习题浏览与解答）。

## T-20261219-D1 · 新思维导图数据/布局/材料/提示词/存储内核（纯新增，无 UI）

- 入口：`packages/math-figure/src/mindmap/{schema,layout,project,guide,store}.js`（新模块，尚无路由/按钮/页面接线；D2/D-page 按 `.dsh-scratch/mindmap-core-api.md` 接；持久交接见 `packages/math-figure/src/mindmap/` 源码注释）；测试 `test/mindmap-core.test.mjs`。
- 原因：旧 `dsh.illustration/1` 单根树 mindmap 只能是笔记提纲（无跨节逻辑链、无图层、无按需内图、无搜索/修订/失效状态）。按 `packages/math-figure/docs/MINDMAP-REDESIGN.md` §3/§10–§11 落地独立新 schema/storage/bundle 内核，旧图旧预览完全保留。
- 契约：**未改**任何既有文件（旧 `illustration/*`、`index.js`、`ui.html`、`client.js`、主插件、locale、路由、localStorage、快照均零改动）。新增 addon 内部数据契约 `dsh.mindmap/1`：`<library>/.pdfdesk/mindmaps/<book>/<code>/bundle.json`（新存储键，独立于 `.pdfdesk/illustrations/`）；bundle/map/doc/layer 形状见源码与 `docs`；严格未知字段/limits/坏 mapRef/重复边拒绝；AI `mapKey`→服务端 `mapId=m-`+sha1(`key:<slug>`) 前 10 hex；atlas 固定 `m-atlas`；`prev` 只留一版（二次 undo 即 redo）；`stale`/`orphan` 只提示不删除不重建；`markStale` 对比 `sourceHash`/`generator`；`readBundle` 区分 ok/missing/invalid；原子写 temp+fsync+rename；进程内 per-bundle FIFO 锁（`withBundleLock`/`updateBundle`）；`removeMap` 降级指向入口、子图留 orphan；图层 nodeIds 在生成时校验。
- 验证：`node --check` 6 文件 → 0；`node test/mindmap-core.test.mjs` → 0（**383 checks**）；`node test/math-figure-illustration.test.mjs` → 0（172 checks，旧渲染回归）；`scripts/check-routes.mjs` → 0；`scripts/arch-snapshot.mjs` → 0（零 diff）；真实 c02/c18 只读投影（仓库外 `mindmap-project-check.mjs`）→ 0：c02 atlas 11320/24000、chain 5142、inner 3409、layer 15942/16000（86 题 fitsAll）；c18 atlas 11220、chain 7974、inner 4342、layer 15985/16000（66 题 fitsAll）；sourceHash c02 `329635d6…`、c18 `9e119b07…`。
- 风险：尚无路由/服务/HTML/UI，本片不宣称功能可用；layout 为“分区列+顶通道正交边”可用版式，不追求最优交叉数，长 summary 显示最多 7 行；材料检索为确定性词面相关度非语义；真实 A/B 实测待用户授权（本片零模型调用）；未做跨进程文件锁。
- 用户可见：本次只落地新思维导图的内核（数据结构、校验、布局、生成材料、提示词、存储/撤销/失效标记），尚无新按钮或页面；旧“数学插图/旧思维导图”行为不受影响。

## T-20261219-C · 笔记页内查找：关键词/公式检索、全量计数、高亮与自动定位（含折叠展开与跨节切换）

- 入口：已保存笔记页顶栏「搜索」按钮（`data-reader-find-toggle`）→ 同一条 sticky bar 内展开查找行；`Ctrl/Cmd+F` 在笔记 iframe 内或笔记标签聚焦时打开。Host 内联：`src/host/note-reader.js`（查找行 + CSS + 脚本 `openFind/runFind/stepFind/locateFindHit/paintFindHighlight`）；父级归属：`src/client/features/notes/view.js`（`NoteViewStage` Ctrl+F effect）、`src/client/features/reader/reader.js`（`IndexDrawer.enabled` 加 `!hideTopBar`）、`src/client/features/workspace/split.js`（传 `focused`）。
- 原因：用户要求补「笔记页搜索」。笔记页是 Host 生成的自包含 HTML，位于不透明源 sandbox iframe（`srcDoc`），父窗口读不到 DOM，所以索引/匹配/定位/高亮只能内联脚本；KaTeX `output:'html'` 不保留 TeX 源，故仅 `noteReader` 页在内层 `.katex-html` 挂 `data-pdfdesk-tex`（外层 `<span class="katex">` 不变）；父窗口只做 Ctrl/Cmd+F 归属与转发（内部消息 `pdfdesk:note-find`）。
- 契约：无路由 / `package.json` / locale / localStorage / 存储键 / sidecar / 共享事件名改动。新增仅笔记 iframe 内部消息；`/pdfdesk/note-html` 仅 noteReader 页多 `data-pdfdesk-tex` 与查找 UI；普通产物/fragment/cover/TOC 字节不变；`IndexDrawer.enabled` 在隐藏 PDF 顶栏（notebook/HTML/blank）时不再抢 Ctrl+F。
- 验证：`node test/note-search.test.mjs` → 0（53/53）；`note-reader`(65)/`note-html`(125)/`note-view`(111)/`note-title-math`(77)/`note-live-tab`(137)/`html-render`(568)/`client-modules`(9)/`workspace-split`(360)/`note-cover`(41) → 0；`arch-snapshot`/`check-routes` → 0；`npm run build:client` → 0（3100.9 KB）；`client-build`(16) → 0；`npm run build:host-ui` → 0（host-ui.cjs 151713 B / css 18804 B）。**真实 headless Edge（root 侧，Edg/159，OOPIF sandbox iframe，真实 c02 笔记 827 KB/154 KaTeX）**：`BROWSER-TEST: 42/42 checks passed` exit 0：可逆元 1/4 高亮、Enter→2/4 自动展开折叠例卡、回绕、Esc 清高亮回焦、映射跨节切第 2/8 节、`\frac` 1/28 公式源、`φ(n)` 仅渲染文本、U(R)、iframe 内 Ctrl+F `defaultPrevented`、父级 note tab/body 转发、输入框/其它 pane/defaultPrevented 不抢、深色、420/360 窄屏、split 归属。
- 风险：子串匹配非语义（`\dfrac`≠`\frac`、`x^{2}`≠`x^2`、`α`≠`\alpha`，不做 NFKC）；跨公式/跨块不命中；仅搜当前加载的笔记 HTML；高亮上限 500（计数全量）；无 Highlight API 时降级为块/公式 class；搜索状态不持久；live preview/打印页无搜索；真实 DSH React 宿主里未点测（父级逻辑=源码 seam 单测 + 忠实镜像 wrapper + 真实 sandbox iframe 验证）。过程中修的真问题：`new Highlight(all)` 应为可变参数逐个 `.add(range)`；`type=search` Esc 会清值 → 关闭时显式清查询；未点过的 sandbox iframe 不接收键盘焦点 → 父级先 `node.focus()` 再 `win.focus()`、`openFind` 同步+rAF+60ms 补焦。
- 用户可见：打开一章已保存笔记，点顶部「搜索」（或 `Ctrl/Cmd+F`），输入关键词或公式（如 `可逆元`、`\frac`、`U(R)`）即可在本章全部小节查找；显示「第几处 / 共几处」，命中自动切节、展开折叠例卡并滚到可见位置；Esc 关闭清高亮。
