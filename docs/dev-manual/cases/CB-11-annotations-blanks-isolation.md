# CB-11 · 标注、疑问、白纸的文档隔离与坐标

- **状态**：历史已修（多轮），规则仍为受保护边界；关联 [标注与白纸](../features/annotations-blanks.md)

## 现场

- 打开生成的 PDF/笔记产物第 13 页，上面出现原章「疑问 1」，还能改到章数据。
- 新建白纸：POST 已成功，界面却报“新建白纸失败”；多点几次积累空纸。
- 白纸画到 8 张 A4 外不可见，误以为笔/文本/贴图工具失效。
- v2.1.1 前，主栏改笔色、橡皮大小、文本字体会让其他样式/其它视图不同步；旧键值互相覆盖。
- 译文/生成 PDF 与原文相同页码时，标注/疑问/撤销串到原章；旧空白列表被只读回退误恢复。

## 根因

1. 疑问没有像墨迹那样带 document key：`loadChapterQuestions(bookId,code)` 无条件加载并挂层（T-20261209-16 / `91ad5de`）。
2. 新建白纸回调传了未声明的 `page`；POST 成功后的打开路径抛 `ReferenceError`，catch 误当创建失败（T-20261209-17 / `38324cc`）。
3. 白纸数据允许 ±1000 格，但 render 写死 `17×17` 世界/`viewBox`，视口把纸外内容裁掉（T-20261213-47 / `1468466`）。
4. 样式分散在 `note-size`/`note-font`/`highlight-width` 等多键，每个工具各写一份；新字段/旧 build 下互相覆盖（T-20261219-08 之前）。
5. annotations key 只有 book/code/page，没有译文/生成 PDF 的 variant；localStorage 本地优先+回退未区分“用户主动擦空”与“本地从未有”。

## 修复与防回归

- `chapterDocument = reader.name==='' && reader.variant!=='translated'`：疑问加载/挂载/新建/工具按钮/Q 快捷键/undo-redo 全部只对原章开放（`test/question-document-scope.test.mjs`）。译文/生成 PDF 的 documentKey 是 `pdfdesk:annots:<book>:<code>:<page>:doc:<document>`、`...:masks...`；原章 key 为空，不能把生成 PDF 页号当章节页。
- 新白纸：传 `reader.page` 并加入依赖；`test/blank-open.test.mjs`。
- `blankWindow(view,size)` 每帧由 view 推导世界 `inset/宽高/viewBox`，平移到内容上限停、居中按内容，`lostpointercapture` 防窗外松手继续拖（`test/blanks-window.test.mjs`）。旧 `format:1` 无 view 按默认视口打开、坐标原样兼容。
- `pdfdesk:ink-style` 统一存储：普通笔色/粗细、荧光笔形态/色/宽、橡皮、文本框完整样式；逐字段 clamp、嵌套合并、实时订阅；旧键只读迁移兜底，不删旧数据。已画对象不跟默认变；只改选中对象 + 同步下次默认。旧 build 保存可能丢字段是已知回退风险。
- 擦除/隐藏/撤销的合成：本地优先且区分“无本地键”与“本地为空”；Host 镜像 800ms 去抖到 `<库>/.pdfdesk/annotations/<book>/<code>.json` `{format:1,pages:{...}}`；GET 对账只补缺页，不拿旧远端覆盖本地；`/annotations-bulk`、`/import-annots`。
- 疑问整表格式 `format:1`、`next` 只增、rect 归一化 0..1/最小面积/数量/名字上限；破坏性字段进不了 store；裁图只是派生缓存，不存进疑问数据；发送疑问附件时只把裁图路径作为 `payload.image` 交给模型（模型自己 `read_image`），不把图片内容或正文写入存储。

## 未覆盖/继续注意

- 撤销/重做仅内存、每页 40 步，不落盘是设计不是丢数据；跨文档不共用 undo。
- 白纸不进 PDF 页序，也没有自己的 PDF 文档 key；白纸/疑问数据路径与迁移不在 annotation/backup 白名单里自动覆盖（外部 `book-ids` repair 不迁 blanks）。改备份/改名按 [CB-15](CB-15-book-identity-and-migrations.md) 列数据面清单。
- 真实 pointer capture、惯性、触屏、跨栏同步需真实浏览器/用户手测；无头假 DOM 只证明状态算法。
