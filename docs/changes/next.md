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
