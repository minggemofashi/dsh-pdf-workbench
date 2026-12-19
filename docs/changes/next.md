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
