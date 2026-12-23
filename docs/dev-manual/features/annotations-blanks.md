# 功能卡 · 标注、疑问、白纸与文档隔离

- **状态**：2026-12-23 H87 后；基于当前源码/调研；相关事故 [CB-11](../cases/CB-11-annotations-blanks-isolation.md) / [CB-17](../cases/CB-17-theme-dom-and-layout-scope.md) / [CB-51](../cases/CB-51-question-attachment-crop-image.md) / [CB-52](../cases/CB-52-question-crop-missing-read-image-tool.md) / [CB-53](../cases/CB-53-continuous-question-marks-unmounted.md) / [CB-54](../cases/CB-54-autohide-expand-first-frame-flash.md)
- **先看入口**：[功能实现路径](../feature-paths.md)

## 用户可见能力与正确效果

### 标注（PDF 页内 + 白纸共用组件）

- 工具全集：手、选择、选择文字（原章专属，见 [PDF 阅读](pdf-reading.md)）、笔/荧光笔、橡皮、文本、疑问、直线/箭头/矩形/菱形/椭圆、框选译文。主栏 `ReaderView` 与分栏 `SidePdfView` 共用规则/组件。
- 手写/形状/文本：笔压与手绘强度、笔宽 1–10；荧光笔四色半透明；橡皮 8–40px 按 pad 命中；形状支持旋转、Shift 吸附/保持比例、填充/线型/不透明度/复制/层级；文本可编辑/拖动/缩放，字号 12–48px，字体/对齐/粗斜体/颜色；白纸和阅读器共用文本字号。
- 选择/撤销：框选多个对象整体移动/复制/置顶置底/删除；选区与每页 undo/redo 仅在内存（每页 40 步，不落盘）；每次落笔/形状/清空算一步；被删的疑问也要能撤回。
- **样式记忆（v2.1.1）**：`pdfdesk:ink-style` 唯一写键，结构 `{penWidth,eraseSize,penColor,highlight,highlightColor,highlightWidth,noteStyle:{fontSize,fontFamily,color,textAlign,fontWeight,fontStyle}}`；主栏/分栏/白纸同窗实时订阅；逐字段 clamp/颜色校验/嵌套合并；修改一个字段不重置其他字段。旧 `pdfdesk:note-size/note-font/highlight-width` 仅只读迁移兜底，不删不重写；旧 build 保存可能丢新增字段是已知降级风险。
- 已画对象不随默认变化；选中对象只 patch 该对象，改选中已有文字的样式会同时同步成下次默认。

### 疑问（页内框，不是聊天消息）

- 原章 PDF 拖框创建「疑问 N」，可移动/改大小/改名/删除；页内归一化矩形 + 名字，不存正文摘录；**只用于原章 PDF**（译文/生成 PDF/产物不显示、不可编辑、不可新建）。
- **连续模式邻页疑问框（H87）**：当前页仍用可交互 `QuestionMarks`；同屏其他页在 `overlayFor(page)` 里带只读 `QuestionMarks`（`readonly`，不接指针、不显示名称/手柄），页码指针移到下一页时，仍留在视口里的上一页疑问框不再被卸载；只读层不写数据，当前页仍可拖拽/改名/右键。见 [CB-53](../cases/CB-53-continuous-question-marks-unmounted.md)。
- 右键或列表「加入聊天」才写答疑草稿的可移除引用 chip；草稿里 chip 的 payload 仍仅页号+P4 地址，裁图路径存在 preview（旧草稿兼容）；**发送时** `attachmentContextText` 把 preview 提升为 `payload.image`，并要求模型先 `read_image` 看框选区域、不要只靠 `pdf_page` 整页图；无 `read_image` 工具时退回 `pdf_page` 并请用户确认（H85 已把 `read_image` 加入章节分支白名单，旧分支需另起）。不自动发送/不建会话/不弹聊天。疑问工具≠答疑，疑问≠聊天。
- 裁图是派生缓存 `<库>/.pdfdesk/questions/<book>/<code>/crops/<id>.webp`（PDF mtime 变才重渲）；整表 JSON `{format:1,next,questions:[{id,name,page,rect:{x,y,w,h},createdAt}]}`（rect 0..1、面积最小限制；next 只增；≤500/章、名≤80）。`rect` 不合法不可入库。

### 白纸（每章多张无限画布）

- 每张白纸有 `id/title/size/view?/placement?/elements`，归属某章；当前上限每章 40 张，每张 ≤4000 元素、单笔 ≤6000 点、文本 ≤2000 字、贴图 data URL ≤400 万字符。默认 A4 794×1123 参考纸影，**无限可画**：既有数据到 ±1000 格仍可见，不写死 17×17 viewBox。
- 平移/缩放：滚轮平移、`Ctrl/⌘+滚轮` 以指针为锚连续缩放（zoom 0.2–4），手形拖动有惯性，到内容上限停；百分比按钮/居中回内容，右缘/底缘可拖滚动条；笔、形状、文本、贴图；导入图片/白纸 JSON、另存 JSON、导出 PNG；导出按内容外接框，纸外笔迹不能裁掉。
- 入口：章节白纸卡/列表、`＋ → 白纸`、阅读器 `＋ 白纸`；v2.1.0 后白纸也能进单栏主栏；分栏 `＋` 只落当前 pane。旧 `format:1` 无 `view` 用默认视口打开，坐标原样兼容（不强行迁移/重写）。空列表时 Host 删除文件；白纸删除不进回收站，自留 JSON/PNG 备份。
- 无独立 PDF 页序/页码/PDF 文档 key；白纸内容走自己的 `<库>/.pdfdesk/blanks/<book>/<code>.json`，不是 annotations。

## 实现路径（改前先看）

| 领域 | 文件/函数 |
| --- | --- |
| 标注状态/存储 | `features/ink/state.js` `createAnnotationStore`/`useInkEditorState`；`features/ink/{marks,controls,pressure}.js`；`features/settings/ink-style.js` `readInkStyle/writeInkStyle/useInkStyle`；`features/reader/sync.js` `mirrorPageAnnotations` |
| 标注镜像 | 实时真值是 localStorage：原章 `pdfdesk:annots:<book>:<code>:<page>`、`pdfdesk:masks:...`；`POST /pdfdesk/annotations` 800ms debounce 镜像到 `<库>/.pdfdesk/annotations/<book>/<code>.json`（`format:1`, `pages:{"N":{masks,annots,updatedAt}}`）；`GET` 对账：远端有本地无回填，本地有远端无 bulk 种子，本地已有页优先，不互覆盖；`/annotations-bulk`、`/import-annots`。Host 不重写元素形状。 |
| 文档隔离 | 原章 key 空；译文 `translated`；生成 PDF `reader.name` → `pdfdesk:<annots|masks>:<book>:<code>:<page>:doc:<document>`；history 同规则；产物/译文不写原章 annotations 镜像、不发章节 annotRev；旧 `:right`/旧章节键只读回退；旧空列表视为用户已擦除，不能被 fallback 复活。 |
| 疑问 | `features/questions/questions.js` `QuestionMarks`/`ChapterQuestions`；`history.js` `createQuestionCommitting`；`inject.js` `addQuestionToChat`/`questionCropPath`；`chat/questions-inbox.js` `questionAttachmentOf`；`routes/questions.js`、`stores/questions.js`、`routes/annotations.js` `question-crop(s)`；`QUESTION_INJECT_EVENT`。 |
| 白纸 | `features/blanks/blanks.js` `BlankView`/`BlankPane`/`ChapterBlanks`/`blankWindow`/`clampBlankView`/`centerOnContent`/`createInkGestures`；`export.js` `blankBounds`/`blankSvg`/`exportBlankPng`/`exportSheetJson`；`sheet-file.js` `sanitizeImported`；路由 `/pdfdesk/blanks`（GET 列表/`?id=`，POST 新建，PUT 按 id 更新，DELETE）；空列表删文件；写接口同源校验。 |

## 历史坑（证据 → 防回归）

- 生成 PDF 第 13 页冒出原章疑问、可改章数据 → `question-document-scope.test.mjs`（疑问加载/挂载/新建/快捷键/undo 都按 document key 门控）。
- 新建白纸已 POST 成功却报错/重复空纸：回调传未声明 `page`，catch 把 ReferenceError 当创建失败 → `test/blank-open.test.mjs`；新建后要传 `reader.page` 并加依赖。
- 白纸画到 8 张 A4 外看不到：`viewBox`/世界写死 17×17 被裁 → `test/blanks-window.test.mjs`；`blankWindow(view,size)` 每帧从 view 推世界、平移上限跟内容、`lostpointercapture` 防窗外松手继续拖。
- 标注/译文/生成 PDF 串页/串文档；镜像覆盖本地真实数据；撤销/清空后旧空值 fallback 复活 → 文档 key 隔离 + 版本/本地优先 + 墓碑。
- 样式默认改一项丢另一项/各工具栏不同步 → 单一 `ink-style` + 字段级合并 + 订阅（v2.1.1 T-20261219-08）。
- 白纸删除/清理/备份漏项：白纸不随 annotations 迁；整机备份/单库导出/缓存清理需列明白纸是否包含；目前 `book-ids` 外部改名修复不迁 `blanks/`，别宣称历史白纸一定跟改。修改相关逻辑按 [CB-15](../cases/CB-15-book-identity-and-migrations.md) 检查。

## 验证入口

- 测试：`question-document-scope.test.mjs`、`ink-document-scope.test.mjs`、`workspace-split.test.mjs`、`blank-open.test.mjs`、`blanks-window.test.mjs`、`ink-style`/标注相关、`notebook`/annotation sidecar、`question` 路由、`chrome-autohide`（白纸自动收起在平台卡）等（以 `test/` 当前为准）。
- 真实浏览器：白纸在纸外绘制/缩放/拖动/导出 PNG，改变默认笔样式后主栏/分栏/白纸同步，产物/译文上不出现章节疑问；无头/假 DOM 不能证明 pointer capture/滚轮体验，需要真指针或用户手测。
