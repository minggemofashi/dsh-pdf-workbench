# 功能卡 · 标注、疑问、白纸与文档隔离

- **状态**：2026-12-23 H93 后；基于当前源码/调研；相关事故 [CB-11](../cases/CB-11-annotations-blanks-isolation.md) / [CB-17](../cases/CB-17-theme-dom-and-layout-scope.md) / [CB-51](../cases/CB-51-question-attachment-crop-image.md) / [CB-52](../cases/CB-52-question-crop-missing-read-image-tool.md) / [CB-53](../cases/CB-53-continuous-question-marks-unmounted.md) / [CB-54](../cases/CB-54-autohide-expand-first-frame-flash.md) / [CB-55](../cases/CB-55-white-paper-invert-and-text-drag.md) / [CB-61](../cases/CB-61-snip-cross-rail-pointer-capture.md)
- **先看入口**：[功能实现路径](../feature-paths.md)

## 用户可见能力与正确效果

### 标注（PDF 页内 + 白纸共用组件）

- 工具全集：手、选择、选择文字（原章专属，见 [PDF 阅读](pdf-reading.md)）、笔/荧光笔、橡皮、文本、疑问、直线/箭头/矩形/菱形/椭圆、框选译文、框选复制（PDF 区域复制，见下）。主栏 `ReaderView` 与分栏 `SidePdfView` 共用规则/组件。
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
- **反色（H88）**：白纸跟随阅读器 `paper-mode` 的 `auto→on→off` 三态（auto 随 DSH/系统主题；三态规则见 [设置、外壳与环境](settings-environment.md)）；仅屏幕显示翻色：纸面、`InkMarks` 墨迹/草稿/文本/选中框、文本编辑器光标与占位、滚动条都按解析后的反色取色（近黑墨反白、近白墨在白纸显深、彩色墨保持）；不写数据、不改白纸 JSON。主栏白纸与分栏/独立白纸使用同一 `PaperInvertProvider`，主栏反色下不再出现白底白线/白字。
- **导出（H88）**：导出 PNG（以及卡片/导出的 SVG 缩略图）始终白纸；近白单色墨迹（在反色纸上选的白笔/白字）导出前经 `paperInkColor(..., false)` 映射为深色，彩色墨保持原色；导出 JSON 是原始白纸元素数据（不写反色标记、不改存储色），重新导入白纸后仍按白纸规则显示白墨迹（白纸显深，不会消失）。
- **文本框操作（H88）**：手形工具（`tool === ''`）左键拖文本框移动；选中后四角手柄缩放（对角固定，最小 0.01 纸宽/高）、× 删除；双击进入编辑；`Delete`/`Backspace` 删除选中文本框，`Escape` 取消选择；拖动/缩放各记一步撤销（未移动不占历史）；切到任何绘制工具清空选择。主栏/分栏/白纸共用文本框渲染与反色取色。
- **区域粘贴（H88）**：白纸为目标时（只有一张白纸、指针在白纸内或焦点在白纸内）`Ctrl/⌘+V` 读取内存中的 PDF 区域图，插入为普通 `image` 元素：居中当前视口、保持像素宽高比、走既有图片 sanitize 与 400 万字符上限，插入后自动选中并切回手形；输入框/文本框编辑中不抢粘贴；同一区域可反复粘贴，粘贴不清空剪贴板；剪贴板是页面级内存（刷新/重启清空，同页内切章/切白纸不清空）。无新 schema、路由或存储键。
- 平移/缩放：滚轮平移、`Ctrl/⌘+滚轮` 以指针为锚连续缩放（zoom 0.2–4），手形拖动有惯性，到内容上限停；百分比按钮/居中回内容，右缘/底缘可拖滚动条；笔、形状、文本、贴图；导入图片/白纸 JSON、另存 JSON、导出 PNG；导出按内容外接框，纸外笔迹不能裁掉。
- 入口：章节白纸卡/列表、`＋ → 白纸`、阅读器 `＋ 白纸`；v2.1.0 后白纸也能进单栏主栏；分栏 `＋` 只落当前 pane。旧 `format:1` 无 `view` 用默认视口打开，坐标原样兼容（不强行迁移/重写）。空列表时 Host 删除文件；白纸删除不进回收站，自留 JSON/PNG 备份。
- 无独立 PDF 页序/页码/PDF 文档 key；白纸内容走自己的 `<库>/.pdfdesk/blanks/<book>/<code>.json`，不是 annotations。

### 区域复制（PDF → 白纸，H88）

- **入口**：主阅读器顶部子栏与竖排 rail 都有「框选复制」（裁剪框图标，`title` 是操作提示、`aria-label` 是工具名）；分栏 `SidePdfView` 的 rail、⋯ 菜单「工具」子项和悬停设置面板也能进入。PDF 未 ready 时禁用；复用现有 `annotTool`/`tool`，不另造第二套工具条。
- **拖框**：在当前 PDF 页拖矩形，页面显示夹取在页内的虚线选区。主栏连续模式按指针所在页（`plane.pageAtPointer`），单页用当前 stage 页；分栏用当前显示页（分栏连续模式仍是当前显示页，不按指针页）。点击/任一边小于 2% 页宽高的短拖、`pointercancel`、`Escape` 都静默忽略；选「框选复制」会清掉旧形状/文本选区，避免手柄挡住抓取层。
- **裁剪口径**：只裁当前页选区内容：pdf.js 只建选区大小的画布（不先渲整页）、白底、长边约 1400px；优先 WebP 0.9，其次 JPEG 0.82/0.72，拒绝引擎的 PNG 兜底；data URL 超过 400 万字符时按 0.75 逐轮缩小（最多 8 轮，长边最小 240）。只含 PDF 页内容，不含反色、阅读器笔迹/形状/文本、疑问框、译文叠加层/文字层；cover 模式裁当前显示的译文 PDF 页。返回 `{src,width,height,page,rect}`。
- **交接与反馈**：松手后每个选区只裁一次，写内存剪贴板 `setSnipClip({ ...snip, page, book, code })`；成功提示「已复制选区；切到白纸后按 Ctrl+V 粘贴」并切回手形；失败提示 `snipCopyFailed`+原因（不静默）；裁剪途中切页/换文档/换工具/再次拖框会作废旧结果。不落盘、不改 schema/路由、不调模型/OCR。
- **跨右侧工具条不中断（H93 / [CB-61](../cases/CB-61-snip-cross-rail-pointer-capture.md)）**：分栏 `SidePdfView` 的 drag 起点对抓取层 `setPointerCapture(pointerId)`；编辑层 `pointerleave` 只保留草稿、不结束拖框；`pointercancel` 清草稿且不裁剪；`pointerup` 只裁剪一次并校验 `pointerId`。窗口级 `pointermove`/`pointerup`/`pointercancel` 兜底在 capture 失效/丢失时继续完成；主栏 `ReaderView` 同样记录 `snipLayerRef`/`pointerId`，window `pointermove` 跳过已由抓取层处理的事件。rail 的 `pointer-events` 和工具条行为保持不变。真实组件+无头 Edge `snip-rail-probe/real-probe.mjs` **60 checks**（ReaderView 单页/连续 + SidePdfView pane 单页/连续，跨已聚焦 rail 裁剪成功）；未在真实 DSH 壳内手测，其它工具/触屏未覆盖。

## 实现路径（改前先看）

| 领域 | 文件/函数 |
| --- | --- |
| 标注状态/存储 | `features/ink/state.js` `createAnnotationStore`/`useInkEditorState`；`features/ink/{marks,controls,pressure}.js`；`features/settings/ink-style.js` `readInkStyle/writeInkStyle/useInkStyle`；`features/reader/sync.js` `mirrorPageAnnotations` |
| 标注镜像 | 实时真值是 localStorage：原章 `pdfdesk:annots:<book>:<code>:<page>`、`pdfdesk:masks:...`；`POST /pdfdesk/annotations` 800ms debounce 镜像到 `<库>/.pdfdesk/annotations/<book>/<code>.json`（`format:1`, `pages:{"N":{masks,annots,updatedAt}}`）；`GET` 对账：远端有本地无回填，本地有远端无 bulk 种子，本地已有页优先，不互覆盖；`/annotations-bulk`、`/import-annots`。Host 不重写元素形状。 |
| 文档隔离 | 原章 key 空；译文 `translated`；生成 PDF `reader.name` → `pdfdesk:<annots|masks>:<book>:<code>:<page>:doc:<document>`；history 同规则；产物/译文不写原章 annotations 镜像、不发章节 annotRev；旧 `:right`/旧章节键只读回退；旧空列表视为用户已擦除，不能被 fallback 复活。 |
| 疑问 | `features/questions/questions.js` `QuestionMarks`/`ChapterQuestions`；`history.js` `createQuestionCommitting`；`inject.js` `addQuestionToChat`/`questionCropPath`；`chat/questions-inbox.js` `questionAttachmentOf`；`routes/questions.js`、`stores/questions.js`、`routes/annotations.js` `question-crop(s)`；`QUESTION_INJECT_EVENT`。 |
| 白纸 | `features/blanks/blanks.js` `BlankView`/`BlankPane`/`ChapterBlanks`/`blankWindow`/`clampBlankView`/`centerOnContent`/`createInkGestures`/`snipImageOf`/`resizeNoteBox`/`beginNoteMove`/`beginNoteResize`/`removeNote`/`pasteSnip`（`usePaperMode` + `PaperInvertProvider` + `data-paper`）；`snip-clipboard.js` `setSnipClip`/`getSnipClip`/`clearSnipClip`；`export.js` `blankBounds`/`blankSvg`/`exportBlankPng`/`exportSheetJson`（白单色墨迹经 `paperInkColor(..., false)` 映射）；`sheet-file.js` `sanitizeImported`/`sheetFileText`；路由 `/pdfdesk/blanks`（GET 列表/`?id=`，POST 新建，PUT 按 id 更新，DELETE）；空列表删文件；写接口同源校验。 |
| 区域复制 | `features/reader/snip.js` `snipRectOf`/`cropPdfSnip`（选区大小画布、白底、长边 1400、WebP/JPEG、4,000,000 字符上限）；`reader.js` `annotDown`/`annotMoveNow`/`annotUp`/`finishSnip`/`snipSelection`、`snipLayerRef`/`pointerId` + window move 兜底（顶部子栏 + rail）；`side.js` `editDown`（起点 capture）/`editMove`/`editUp`/`finishSideSnip`/`endSideSnip`（leave 保留、cancel 清、up 裁一次）/`sideSnipSelection`（rail + 菜单 + 悬停面板）+ window move/up/cancel 兜底；`blanks/snip-clipboard.js`；`blanks.js` `snipImageOf`/`pasteSnip`；`theme.js` `.md-snip-capture`/`.md-snip-selection`/`.md-snip-notice`。 |

## 历史坑（证据 → 防回归）

- 生成 PDF 第 13 页冒出原章疑问、可改章数据 → `question-document-scope.test.mjs`（疑问加载/挂载/新建/快捷键/undo 都按 document key 门控）。
- 新建白纸已 POST 成功却报错/重复空纸：回调传未声明 `page`，catch 把 ReferenceError 当创建失败 → `test/blank-open.test.mjs`；新建后要传 `reader.page` 并加依赖。
- 白纸画到 8 张 A4 外看不到：`viewBox`/世界写死 17×17 被裁 → `test/blanks-window.test.mjs`；`blankWindow(view,size)` 每帧从 view 推世界、平移上限跟内容、`lostpointercapture` 防窗外松手继续拖。
- 主栏反色时白纸仍是白纸、主栏白纸出现白底白线/白字；手形工具拖不动白纸文本框；PDF 区域无法贴到白纸 → H88 [CB-55](../cases/CB-55-white-paper-invert-and-text-drag.md)：白纸接入 `usePaperMode`/`PaperInvertProvider`/`data-paper`，仅屏幕反色；导出仍白纸且白单色墨迹映射深色；文本拖动/四角缩放/删除/双击编辑；`reader/snip.js` 只裁当前页选区 + `snip-clipboard.js` 内存交接 + 白纸 Ctrl+V。防回归：`blanks-feel` 103、`paper-mode` 24、`theme-scope` 25、`blank-export` 19、`reader-snip` 43、`reader-snip-wiring` 32（H93 后；H88 时 29）。
- 分栏「框选复制」拖到右侧 rail 上就断/不裁剪 → H93 [CB-61](../cases/CB-61-snip-cross-rail-pointer-capture.md)：`SidePdfView` 起点补 `setPointerCapture`；`pointerleave` 不再结束拖框，`pointercancel` 取消、`pointerup` 只裁一次并校验 `pointerId`；window move/up/cancel 兜底；主栏记录 `snipLayerRef`/`pointerId` + window move 跳过已处理事件。真实验证 `reader-snip-wiring` 32、`reader-snip` 43、真实组件+无头 Edge `snip-rail-probe/real-probe.mjs` **60 checks**；共享 CDP 93 同时被其它探针占用时会抢焦点，独立 Edge 复跑通过，不当产品问题。
- 标注/译文/生成 PDF 串页/串文档；镜像覆盖本地真实数据；撤销/清空后旧空值 fallback 复活 → 文档 key 隔离 + 版本/本地优先 + 墓碑。
- 样式默认改一项丢另一项/各工具栏不同步 → 单一 `ink-style` + 字段级合并 + 订阅（v2.1.1 T-20261219-08）。
- 白纸删除/清理/备份漏项：白纸不随 annotations 迁；整机备份/单库导出/缓存清理需列明白纸是否包含；目前 `book-ids` 外部改名修复不迁 `blanks/`，别宣称历史白纸一定跟改。修改相关逻辑按 [CB-15](../cases/CB-15-book-identity-and-migrations.md) 检查。

## 验证入口

- 测试：`question-document-scope.test.mjs`、`ink-document-scope.test.mjs`、`workspace-split.test.mjs`、`blanks-feel.test.mjs`（含反色/文本拖动/剪贴板/粘贴）、`blanks-window.test.mjs`、`blank-export.test.mjs`、`blank-sheet-file.test.mjs`、`blank-open.test.mjs`、`blank-modal-fit.test.mjs`、`paper-mode.test.mjs`、`theme-scope.test.mjs`（25）、`reader-snip.test.mjs`（裁剪 helper，43）、`reader-snip-wiring.test.mjs`（入口/拖框/竞态/提示/capture/window 兜底，**32**）、`reader-polish`/`chrome-autohide`/`zoom-gesture`（87）/`client-modules`（9）/`hook-bindings`（33）、`ink-style`/标注相关、`notebook`/annotation sidecar、`question` 路由等（以 `test/` 当前为准）。
- 真实浏览器：白纸在纸外绘制/缩放/拖动/导出 PNG，改变默认笔样式后主栏/分栏/白纸同步，产物/译文上不出现章节疑问；无头/假 DOM 不能证明 pointer capture/滚轮体验，需要真指针或用户手测。H88 白纸侧已有仓库外 `.dsh-scratch/blank-probe/probe.mjs` **21/21**（反色矩阵、鼠标拖文本框/缩放手柄、Ctrl+V 贴图）；裁剪 helper 另有 `.dsh-scratch/snip-probe/probe.mjs` **10/10**（真实 vendored pdf.js + 样章：两个选区的裁剪与整页同区渲染对齐 shift 0、corr 0.971–0.981，比例/白底/4M 上限）；H93 真实组件+无头 Edge `.dsh-scratch/snip-rail-probe/real-probe.mjs` **60 checks**（ReaderView 单页/连续 + SidePdfView pane 单页/连续，跨已聚焦 rail，裁剪成功）；完整阅读器拖框、主栏/分栏按钮与白纸交接仍需重启 DSH 手测。
- 未覆盖/待手测：主栏与分栏的「框选复制」图标/title/按钮态；单页/连续/cover/译文页拖框与选区框对齐（含滚动/缩放）；真实 DSH 内从裁剪到白纸 Ctrl+V 的整链（白纸侧粘贴已用真实组件验证）；H93 分栏跨 rail 在真实 Electron 宿主里的整链、其它工具在同类跨 rail 路径、触屏/触控笔、窗口失焦后的草稿边界未覆盖；旋转页/cover/译文页裁剪、滚轮/缩放同时拖框、失败提示 `snipCopyFailed` 的实际文案；点击/过小/取消；裁剪途中切页/换工具/再次拖框丢弃旧结果；分栏连续模式只按当前显示页；失败 reason 暂用 `snip.js` 英文 `error.message`/`error.code`（未新增 locale key）；真机需重启 DSH 加载新 `client.js`（H93 构建后 3337.2 KB）。
