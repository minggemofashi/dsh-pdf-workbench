# CB-55 · 反色阅读时白纸不反色/白底白线；白纸文本框拖不动；PDF 区域贴不到白纸（H88）

- **状态**：已修（H88，2026-12-23）；定向单测 + 白纸真实无头 Edge 探针 **21/21** + 真实 pdf.js 裁剪探针 **10/10** 通过；**完整阅读器拖框/白纸交接与真实 DSH 手测仍未做**。`client.js` 已由 lead 重建（3279.6 KB），需重启 DSH 后生效。
- **关联功能卡**：[标注与白纸](../features/annotations-blanks.md) · [PDF 阅读与导航](../features/pdf-reading.md)
- **相关事故**：[CB-11 标注/白纸隔离](CB-11-annotations-blanks-isolation.md) · [CB-17 主题作用域](CB-17-theme-dom-and-layout-scope.md) · [CB-51 疑问裁图](CB-51-question-attachment-crop-image.md) · [CB-53 连续疑问框](CB-53-continuous-question-marks-unmounted.md)

## 现场

- 用户 2026-12-23 报三件事：①反色阅读时白纸仍是白纸，主栏里的白纸还出现白底白线/白字；②白纸文本框鼠标拖不动；③PDF 区域无法复制后贴到白纸。
- 修前白纸始终按白纸/深色墨显示，不读 `paper-mode` 解析出的反色；文本框只能双击进入编辑，没有命中/拖动/缩放手柄/删除路径；阅读器没有区域复制入口，白纸只能通过“导入图片”或文件粘贴得到外部图片，没有 PDF → 白纸的内部交接。
- 白纸导出本来固定白纸；反色纸上选的白笔/白字若原样导出，会在白纸上不可见或消失，需要导出前映射。
- H88 前白纸页面在反色主栏中出现的白底白线/白字，与“白纸永远白”的旧口径直接相关；本次按用户确认改为“白纸随阅读器 `paper-mode` 仅屏幕反色，导出保持白纸”，详见 [CB-17](CB-17-theme-dom-and-layout-scope.md) 的反色三态约定。

## 根因

1. **反色上下文分裂**：白纸不订阅 `usePaperMode`，纸面、墨迹、草稿、文本编辑器、选中框/手柄各自使用固定的白纸/深色 token；主栏反色只作用于阅读器壳与 PDF，白纸继承到主栏反色上下文后出现白底白线/白字。修法不是把白纸写死成黑，而是把解析后的反色结果传进共享的 `InkMarks`/`NoteEditor`/选中框，且只影响屏幕。
2. **文本框只有编辑回调，没有手势**：`InkMarks` 的文本只接了 `onNoteDoubleClick`，白纸没有 `onNotePointerDown` 命中、拖动状态、四角手柄或删除按钮；手形工具按下时也没有 `stopPropagation` 保护，导致鼠标拖不动。
3. **没有区域复制/裁剪/交接链路**：阅读器没有「框选复制」入口与只裁选区的 helper；白纸没有读取内部剪贴板的粘贴路径。若为此新增存储键或路由，会把一次性的屏幕区域变成持久数据；因此只做内存交接 + 普通 `image` 元素，复用白纸既有的保存/撤销/限制。
4. **导出反色墨迹不可见**：白单色墨迹在反色纸上显示为亮色，导出仍是白纸；不映射会丢内容；映射必须在导出时做，不能改写已存元素（否则在反色屏上又会翻回去）。

## 修复（H88）

- **白纸反色只翻屏幕**：`blanks.js` 用 `usePaperMode()` 解析 `auto→on→off`，在 `BlankView` 根写 `data-paper="invert"` 并以 `PaperInvertProvider` 包裹共享墨迹/编辑器；调色板、`InkMarks` 的 `paperInvert`、草稿、`NoteEditor` 光标/占位、滚动条、文本框选中框全部按解析后的反色取色；`theme.js` 只新增/调整白纸的反色 token 规则，未恢复已删除的 H13 宿主换肤。白纸数据与 JSON 不写反色标记。
- **白纸导出仍白纸**：`export.js` 在 `shapeSvg`/文本/`polyline` 导出前用 `paperInkColor(color, false)` 把白单色墨迹映射为深色；彩色墨保持原色；PNG 与缩略图仍是白底。`exportSheetJson` 仍是原始元素数据（不写反色标记、不改颜色），重新导入白纸后由白纸显示规则处理白墨迹。
- **文本框手势**：`blanks.js` 新增 `beginNoteMove`（手形 `tool === ''` 左键拖动，窗口级 pointermove/up/cancel）、`beginNoteResize` + `resizeNoteBox`（四角缩放、对角固定、最小 0.01 纸宽/高）、`removeNote`；选中显示四角手柄 + × 删除；双击仍进入编辑；`Delete`/`Backspace` 删除选中文本框、`Escape` 取消；拖动/缩放各记一步撤销，未移动的点击不占历史；切到任何绘制工具清空选择；`theme.js` 加 `.md-blank-select`/`.md-blank-text-*` 样式。
- **内存区域剪贴板**：新增 `features/blanks/snip-clipboard.js`：`setSnipClip`/`getSnipClip`/`clearSnipClip`，浅拷贝、刷新页面即清空；白纸 `Ctrl/⌘+V` 读 `getSnipClip()`，经 `snipImageOf` 转成普通 `image`（居中当前视口、保持像素宽高比、走 `sanitizeImported` 与 400 万字符上限），插入后自动选中图片并切回手形；输入框/文本编辑中不抢粘贴；同一区域可反复粘贴；不新增 schema/路由/存储键。
- **阅读器复制端**：新增 `features/reader/snip.js`（`snipRectOf` 归一化/夹取/最小边 2%；`cropPdfSnip` 只建选区大小画布、白底、长边约 1400px、WebP→JPEG→更小 JPEG、拒绝 PNG 兜底、超 400 万字符逐轮缩小至长边 240、返回 `{src,width,height,page,rect}`）。主阅读器顶部子栏 + rail、分栏 `SidePdfView` rail + ⋯ 菜单 + 悬停面板加「框选复制」；主栏连续模式按指针所在页，单页按 stage 页；分栏按当前显示页；每个选区只裁一次，成功 `setSnipClip({...snip,page,book,code})` 并提示后切回手形，失败用 `snipCopyFailed`+原因；裁剪途中切页/换文档/换工具/再次拖框作废旧结果；`pointercancel`/Escape/过小拖框静默取消；只裁当前页选区内容，不含反色/笔迹/形状/文本/疑问框/译文叠层。
- **契约**：无新 `/pdfdesk/*` 路由、无存储 schema/键、无事件名、无模型/OCR 调用、无 `client.js` 手改；白纸旧 `format:1` 数据原样兼容；矩形复制结果只是普通 `image` 元素，受既有 400 万字符上限保护；新 locale 键仅由 lead 添加（`annotSnip`/`annotSnipHint`/`snipCopied`/`snipCopyFailed`）。

## 防回归与验证

- 单测全 exit 0：`blanks-feel` **103**（反色/文本移动/缩放/删除/Escape/双击、剪贴板拷贝与失效、`snipImageOf` 居中/比例/上限、Ctrl/Cmd+V 所有权与粘贴后选中+手形）、`blanks-window` **23**、`blank-export` **19**（白纸导出 + 白墨迹映射 + 彩色墨保留）、`blank-sheet-file` **37**、`blank-open` **6**、`blank-modal-fit` **7**、`paper-mode` **24**（白纸三态/反色取色/导出仍白纸）、`theme-scope` **25**（白纸反色 token/文本选中框/光标规则）、`ink-style` **56**、`note-size-memory` **20**、`reader-snip` **43**（归一化/最小值/只裁选区/白底/超限缩小/错误码）、`reader-snip-wiring` **29**（两处入口/连续指针页/单次裁剪/剪贴板/成功失败提示/取消与竞态）、`reader-polish`、`chrome-autohide` **108**、`zoom-gesture` **83**、`workspace-split` **361**、`client-modules` **9**、`hook-bindings` **33**、`pdf-text-select`、`question-document-scope`、`note-view`、`note-live-tab`、`side-retire` 等。
- `node --check` 改动源文件/测试、`git diff --check` 均 exit 0；`dev-manual` **10/10** 通过（补上本卡后原先缺 CB-55 链接与编号的两项已消失）；`client.js` 已重建 3279.6 KB，`client-build` **16/16**。
- 真实无头 Edge（仓库外 `.dsh-scratch/blank-probe/probe.mjs`，lead 执行）**21/21**：白纸反色矩阵、真实鼠标拖动文本框/缩放手柄、Ctrl+V 贴图；该探针是独立组件 bundle，不是完整 DSH 入口。
- 真实无头 Edge + vendored pdf.js（仓库外 `.dsh-scratch/snip-probe/probe.mjs`，lead 执行）**10/10**：样章两个选区分别裁成 1231×1400 / 1154×1400，与整页同区渲染对齐 shift (0,0)、corr 0.981/0.971，比例误差 <2%，白底、1400 长边与 4M 上限均符合；仍未证明主阅读器工具栏真实拖框与白纸 Ctrl+V 的整链。
- **未覆盖/待手测**：主栏/分栏按钮与真实拖框、完整阅读器→白纸交接需重启 DSH 手测；白纸粘贴后移动/缩放/删除/撤销已由白纸侧独立探针验证；分栏连续模式只按当前显示页（不按指针页）；失败原因暂用 `snip.js` 英文 `error.message`/`error.code`（未新增 locale key）；cover/译文 PDF 裁剪、旋转页、滚轮/缩放同时拖框、触屏需手测；白纸 JSON 导出保留原始白墨迹（不映射），重新导入白纸后显示为深色。

## 风险/边界

- 内存剪贴板按页面生命周期存在：刷新页面或重启 DSH 后不会保留；同一页面内切章、切白纸或多个白纸 pane 仍共享同一个 clip（不随文档切换清除）；粘贴不清空，可重复粘贴；不写盘、不进回收站、不参与备份/迁移。
- 白纸反色是屏幕显示层，不改变元素存储颜色；同一份白纸在反色/白纸屏幕看到的墨色不同，导出一律按白纸渲染。
- 文本框拖动/缩放用窗口级 pointermove/pointerup，未捕获 pointerleave 的极端丢 up 场景由 `buttons === 0` 兜底；真实触屏/多指针未验证。
- 区域复制只发生在 PDF 页；白纸自身手绘/文本不进入区域剪贴板；阅读器复制端与白纸粘贴端通过内存模块解耦，不存在跨标签页共享。
