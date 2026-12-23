# 功能卡 · PDF 阅读与导航

- **状态**：2026-12-23 H87 后；基于 `v2.1.1` 与当前源码/调研；`docs/features.md` 部分内容基线 v2.0.0，以本卡/源码为准。
- **先看入口**：[功能实现路径](../feature-paths.md)；事故卡 [CB-10](../cases/CB-10-pdf-render-page-state.md) / [CB-08](../cases/CB-08-input-races-and-scroll.md) / [CB-17](../cases/CB-17-theme-dom-and-layout-scope.md) / [CB-53](../cases/CB-53-continuous-question-marks-unmounted.md) / [CB-54](../cases/CB-54-autohide-expand-first-frame-flash.md)

## 用户可见能力与正确效果

- **单页 / 连续**：内置 pdf.js；连续纵向滚整章；页面按距离当前页优先绘制，冷页释放；顶部有单页/连续切换。模式是全局偏好 `pdfdesk:mode`（不按章分开）。H56：连续模式首尾写作留白（`.md-reader-plane-pad`）不进滚轮范围：`PdfViewer` 在 stage 上以 `topPad` / `scrollHeight-bottomPad-clientHeight` 夹住纵向滚轮，页首/页尾只到真实第一页顶/最后一页底；手形拖动 `scrollDrag` 直接写 `scrollTop`，仍可进入留白。主栏与分栏共用，见 [CB-36](../cases/CB-36-continuous-wheel-writing-pad-bounds.md)。H87：连续模式邻页的疑问框用只读 `QuestionMarks` 留在各自页上，页码指针移到下一页时仍可见的上一页不再丢掉疑问框（当前页仍可交互），见 [标注与白纸](annotations-blanks.md) / [CB-53](../cases/CB-53-continuous-question-marks-unmounted.md)。
- **适应宽度 / 缩放 / 页码 / 历史**：适应宽度、缩放、页码输入跳转；本次访问的阅读前进/后退；`Ctrl/Cmd+±`、F/方向键等可配快捷键（见 [设置](settings-environment.md)）。分栏时快捷键只作用于**当前聚焦的 PDF/译文 pane**，不能操作已卸载的单栏视图。连续模式缩放开始即记录视口顶边实际所在页，缩放提交/重试期间屏蔽重排误报并滚回该页，页码不因放大缩小而改变；分栏 `SidePdfView` 的 `zoomTo`/Fit/autoFit/follow 也先捕获顶页，`renderScale` 变化后滚回锚点（H39）。H44：DSH 原生侧边栏收起/展开或拖分栏缝时，`PdfViewer` 在宽度连续变化期间复用 `applyPageZoom` 逐帧 CSS 预览，静默 120ms 后一次 settle+`onRefit`；continuous 的待重排 null scale 直接按已知 `baseWidth` 算 `fitScale`，不闪 scale 1；`onFitStart` 先抓顶页并 `jumpingUntil`。H45：`paintPageCanvas` 先画到离屏 canvas，完成后同一任务内整帧替换可见 canvas，避免正式重排先清空导致文字闪白（单页/连续/通用 PDF 查看器共用）。
- **位置真实持久**：
  - 每章即时位置写 `pdfdesk:page:<book>:<code>`；Host `state.json`（`STATE_VERSION=4`）是去抖快照；分栏聚焦本章 PDF/译文翻页/滚动也要写统一 reader.page，卸载/切章/visibilitychange 兜底；生成 PDF/外章/未聚焦 pane 不得写本章键。
  - 原章位置与拆章可共享：`<库>/.pdfdesk/bookmarks/<book>/_position.json` + `书签 _shared.json` 用页指纹（`页面渲染指纹:出现序号`）；拆分子章按 `拆分清单.json` 映射父章页；指纹不符不共享（`:unmapped:`）；墓碑防旧文件复活；服务时间戳新者胜；无指纹或失败降级为分章行为。
- **索引抽屉 / 搜索**：工具条唯一 SVG 图标打开覆盖式左抽屉（不挤窄纸面）；含「目录 / 我的书签」+ 搜索框；目录单击只选中/折叠，双击或 Enter 才跳，跳后抽屉保持打开；书签可增/改名/删。`Ctrl/Cmd+F` 只对所属阅读根有焦点时打开本抽屉并聚焦搜索框。正文搜索只读当前章已有文字层：通过质量门的 OCR 优先，否则缓存原生文字层；不跨章、不自动 OCR、不调模型；查询 ≤120 字、正文命中 ≤50，只准确跳页，不在页内画命中框。
- **选择文字（v2.1.1）**：独立于移动标注对象的「选择」工具；只用于**原章节 PDF**（不用于译文/产物/生成 PDF）。开启后当前页叠加 pdf.js 透明 TextLayer，支持鼠标拖选、键盘选区、`Ctrl+C`；有文字则浮出「复制原文 / 引用到聊天」，不生成持久高亮。扫描页无有效文字层时，只读调用 `POST /pdfdesk/chapter-ocr action:'page-text'` 取已有 durable OCR 页文本（不调模型/不计费）；尚未 OCR 明确提示。OCR 回退按页展示，不保证原版面坐标，可能含 Markdown/LaTeX 源码。
- **引用到聊天**：PDF 选区只写**未发送**答疑草稿，附件含 `payload.excerpt`、物理页、book/code、`source:'pdf'`；不自动发送。
- **反色与增强**：☾/☀ 三态 `auto → on → off → auto`（`pdfdesk:paper-mode`），只反转纸面/近灰像素、保留彩色插图；日间有轻量增强；按章增强级别持久化（见 [设置](settings-environment.md)）。
- **自动收起顶部 chrome**：向下滚后标题/标签/工具条成组折叠到高度 0（240ms）；单栏回顶/滚轮上滑/顶部热区/DSH 原生标题栏可召回；**左右分栏（H56 用户新裁决）**：两栏都离开顶部才收起，收起后只有正在滚动的那栏真实滚轮上滑到逻辑顶部才展开（轻微上滑不召回），顶部热区/标题栏/菜单仍可召回；移开 600ms 缓冲；拖中缝不召回。H40 起在折叠过渡逐帧按 stage/iframe 顶部位移补偿滚动位置（iframe 走 `pdfdesk:inner-scroll-by`），折叠期间不把补偿 scroll 当滚动意图；近顶部 clamp 不触发新隐藏。H43：只有最近 300ms 真实 wheel/touch 滚动才改变折叠；拖滚动条/程序滚动不改 chrome 状态也不补偿，滑块跟手。H56：`splitHold` 固定分栏已收起状态，布局补偿把短滚动 iframe 夹回 0 不再误展开；`stageTopInset` 扣掉连续页首书写 pad；iframe 已在顶部时向上滚轮主动发召回意图；标签行 `overflow-y:hidden`，展开过渡不冒纵向滚动条。H87：正常态顶栏行补 `min-height: 0` 让 `height: 0↔auto` 真正插值；`data-chrome-collapsed` 切换延到下一 rAF，与 `beginStabilize` 同帧；无头 Edge 夹具首帧纸面偏差从 ~83px 降到 ~1.3px。见 [设置](settings-environment.md)、[CB-30](../cases/CB-30-autohide-layout-zoom-anchor-and-scroll-restore.md)、[CB-35](../cases/CB-35-split-autohide-near-top-oscillation.md) 与 [CB-54](../cases/CB-54-autohide-expand-first-frame-flash.md)。
- **拆分入口**：整本卡/导入向导开拆分面板（缩略图+范围/命名预览）；后台 job `/split`，取消只清本次新增；拆分结果归属原书架；详见 [书库与备份](library-import-backup.md)。

## 关键实现路径

| 领域 | 文件/函数（先看这些，不要另造） |
| --- | --- |
| 页面壳/布局 | `src/client/app/panes/reader.js` `ReaderPane`/`ReaderPaneBody`；`features/workspace/layout.js`、`split.js` `SplitWorkspace`/`SidePdfView`（名字保留，右栏旧预览已退役） |
| 阅读状态/动作 | `features/reader/panel.js` `useReaderPanel`/`useSplitPaneShortcutScope`；`state.js` `setChapterPage`/`reportChapterPage`/`restoredReaderPage`；`view-prefs.js`；`shared/viewer-bus.js`；`workspace/split.js` `writeThroughPageOf`/`paneStartPage` |
| PDF 渲染 | `features/reader/view.js` `PdfViewer`/`ContinuousView`/`PlaneBounds`；`page.js` `ReaderPage`/`createZoomGesture`/`applyPageZoom`（`ZOOM_SETTLE_MS=180`）；`paint-queue.js` `createPaintQueue` |
| 索引/搜索/选字 | `features/reader/index-drawer.js` `IndexDrawer`/`groupIndexRows`/`currentSectionOf`；`chapter-data.js` `searchChapterText`/书签/共享位置；`host/routes/reader-search.js`；`features/reader/text-select.js` `PdfTextSelectLayer`/`copyText`；`chat/attachment-model.js` `quoteAttachmentOf` |
| 分栏/自动收起 | `features/reader/side.js` `SidePdfView`/`paneShortcutIntent`；`app/chrome-autohide.js`；`features/workspace/split.js` |
| 疑问/拆书/原始页 | `features/questions/**`、`routes/questions.js`、`stores/questions.js`；`features/split/**`、`host/split-job.js`/`split-plan.js`、`tools/split_pdf.py`/`book_intake.py` |

## 状态/数据契约要点

- **适应宽度动画锚点（H46）**：DSH 原生侧边栏收起/展开或拖分栏缝时，`PdfViewer` 捕获 `stageRect.top+24` 所在的 `.md-reader-page-wrap`/`.md-reader-single-page` 和页内 `fraction`，每次 `applyPageZoom` 后按当前 box rect 补偿 `scrollTop` 固定这点；`onFitStart({anchor:{page,fraction}})` 交给 ReaderView。continuous 的 `reader.scale` 重排从旧值→null→numeric 两段 effect 都保存/使用这个精确锚点（不复用 `scrollToPage` 页顶），numeric 落定后清掉；无页内 anchor（页缝/顶部留白）时保留当前 scrollTop。`zoom-gesture` 68 断言；夹具 mid-page drift <1px；真实 DSH 需重启手测。
- **适应宽度动画锚点（H46/H48）**：DSH 原生侧边栏收起/展开或拖分栏缝时，`PdfViewer` 捕获视口顶边下 24px 线所在页与页内 `fraction`；H48：若这条线在页上方的页号/间距带，改锚最近下一张可见页的页顶（fraction=0，`reference=当前纸顶视口y`），若在页下方则锚上一张页底（fraction=1）。锚点连同 `reference` 传给 ReaderView，每帧和 settle 都按 `fraction*boxHeight + box.top - reference` 补偿 scrollTop。continuous 的 `scale` 旧→null→numeric 两段 effect 都用同一个精确锚点且 numeric 落定才清；`fitResizePreview` 开始时先清空旧翻页 landing timers，防中途 scrollToPage。`zoom-gesture` 68；夹具页首 drift 0、页中 <1px；真实 DSH 需重启手测。
- **单一页码来源**：即时 localStorage 页与 Host `/state` 快照要一致；`setChapterPage`/`reportChapterPage`/`setChapterCount` 是原章页码写入入口；程序跳转（不回写）与用户上报分开；回填/重试定时器前有取消 token，用户输入一旦发生就撤掉跳转重试（H10）。
- **渲染性能**：`paint-queue` 单飞队列按离当前页距离出队，每次只画一张，取消/异常不堵队列；连续缩放期间只 CSS transform，手势 settle 后一次重栅格化；慢渲染/白页不要通过“加一个固定延时”掩盖。
- **文档 key 隔离**：原章墨迹/框共享；译文变体 `translated`；生成 PDF 用 `reader.name` 作 documentKey；译文/产物不写原章数据；详见 [标注与白纸](annotations-blanks.md)。
- **拆分结果**：`拆分清单.json` 记录 input/parts(from/to/path)；后续书签/位置/OCR 页身份继承靠它，不能乱改字段/格式。

## 历史坑与回归（多数已写成测试）

- 连续快速滚动白页、旧页抢帧 → `paint-queue.test.mjs`（14 checks）。
- 连续缩放每档白闪、当前页被推走/重试多次 → `zoom-gesture.test.mjs`；滚轮/触控板真实输入在 `.dsh-scratch`/H10 手测；H10 修复了切模式后立即滚轮被旧跳转定时器拉回。
- H38：自动收起改布局高度→拖滚动条/习题 iframe 底部反复收展与回弹；连续缩放用被重排改写的 `reader.page` 滚回→页码变；恢复滚动一次被后长高 clamp→切出回不到原位。修法见 [CB-30](../cases/CB-30-autohide-layout-zoom-anchor-and-scroll-restore.md)；`chrome-autohide`94、`zoom-gesture`62、`html-render`569、`client-build`16 + `.dsh-scratch/h38-interaction-check.mjs`2/2。
- H44：DSH 原生侧边栏收起/展开时宽度连续变化，fit-width 等 120ms 后一次放大→旧尺寸停住再突然跳；continuous 的 `scale===null` 过渡传 1 会闪一帧过小页。现在用逐帧 CSS transform 预览 + 静默一次 settle，`baseWidth` 直接算出 fitScale；见 [CB-32](../cases/CB-32-sidebar-fit-width-jitter.md)。真机需重启后手测；`.dsh-scratch/fit-smooth` 的 Edge 夹具 2 种模式 PASS。
- H45：平滑完之后文字仍闪一下——正式重排时 `paintPageCanvas` 先改可见 canvas.width/height（立即清屏），等 pdf.js 异步 `render.promise` 才画回；现改为离屏 canvas 渲染完成后再同任务整帧替换（返回 `{promise,cancel}` 兼容各调用方）。异步 60ms fake render 的连续/单页各 47 帧 `blankFrames=0`；`zoom-gesture`66、`paint-density`10、`general-pdf`11。真实 DSH 仍需重启手测。
- H46：文字/边界还抖——H44 只固定顶页页码，预览变换时页内偏移仍滑动，settle 又 `scrollToPage` 且 continuous 的 null→numeric scale 两段 effect 第二段回到页顶；现在每帧固定视口顶边下同一页内点，ReaderView 用 `{page,fraction}` 跨两段 scale 精确恢复。夹具 mid-page anchorDrift 0.57/0.47px（continuous/single），`zoom-gesture`68。
- H25 分栏 `SidePdfView` 连续模式页码不更新：pane body 要等 `doc`+`baseWidth` 才挂载 `.md-reader-stage`，上报 effect 只依赖 `phase` 会在 stage=null 时退出并永不再订阅——依赖补 `doc/baseWidth`；真实分栏 pane 无头探针修前 1/22 不变、修后 1→2→3→4（[CB-23](../cases/CB-23-side-pane-continuous-scroll-stage.md)）。
- 单栏已卸载但仍接方向键；分栏方向键无效 → `split-shortcuts.test.mjs`（22）。
- 点原生会话导致分栏 PDF 退页/旧快照覆盖新页 → `split-page-memory.test.mjs`（21）、统一 reader.page 写穿，`visibilitychange` 兜底。
- 切换页面/回填滚动时页码在 1–3 页间回弹、程序滚动被误报 → 单一页码写入 + 800ms 回声抑制（历史 `v0.73.0`；H10 真实输入接管 `takeOverContinuousScroll`）。
- 译文/生成 PDF 第 13 页冒出原章「疑问 1」→ 疑问必须带文档 key 门控（`question-document-scope.test.mjs`）。
- 搜索/选字/OCR 回退/引用选区详见 [CB-12](../cases/CB-12-translation-cache-and-layout.md) / [CB-13](../cases/CB-13-ocr-prefix-and-billing.md)（OCR 相关）。

## 验证入口

- 测试：`paint-queue`、`zoom-gesture`、`split-shortcuts`、`split-page-memory`、`reader-history-test`（仓库外历史）、`pdf-text-select`（18）、`chapter-text`/`reader-search` 相关、`question-document-scope`、`chrome-autohide`（94）、`paper-mode`（20）、`page-bookmarks`/`translation-pages`（共享书签/位置）等；实际数量/文件名以 `test/` 当前为准。
- 真实交互用真实 wheel/touch/pointer/keyboard 与真实页面；无头测试程序设 `scrollTop` 不能替代真实滚动（CB-08）。真机重载后需用户手测：连续滚动后页码（100% 主阅读器与分栏 pane 都要）、分栏切回位置、选字/引用、自动收起、双栏页码。
- H49：中后段页仍上下闪——`applyPageZoom` 对普通 zoom 跳过 anchorTop 以上页，fit 预览沿用导致只缩当前页及以下；settle 时第3–13页等已挂载页+ghost槽一次性按新 fit 重排，在本页 fit 恢复前推走位置。现在 `applyPageZoom` 支持 `allPages:true` 供 fit 预览统一缩放所有已挂载页，`view.js` 同时按同 ratio 缩 ghost 槽的 inline minHeight（cancel 恢复、settle 交 React）；普通 zoom 不传该标记。`zoom-gesture`69；真实抓屏证实旧行为，H49 需重启手测。
- H50：用户澄清主栏 H44–H49 是好的，真正坏的是**分栏/右侧 PDF 预览**（`SidePdfView`）。它原来自带 auto-fit：宽度帧更新 `stageWidth`/`renderScale`，落定又 `scrollToPage` 页顶。现复用 `PdfViewer` 的 fit 预览：autoFit 时暂停 ResizeObserver 的 stageWidth 提交，传 `fitMode/onRefit/onFitStart/fitPadAnchor`；settle 后一次提交 stageWidth，用 `{page,fraction,reference}` 精确锚点 immediate+rAF+80/240/600/1000ms 恢复并取消旧 jumpTimers。共享 `view.js` 的 `fitPadAnchor`（仅 Side 传）让 pageHeight 更新后的 padTop 变化也用同一锚点，而不是 raw delta 再次推走页面（实测原为 465.98px 跳动）。真实 SidePdfView probe 页1/页4 放大、页4 缩小 drift 0.47–0.48px、bad0；主栏夹具仍 top0/mid0.57px；`zoom-gesture`72。
- H51：本条不是 PDF 布局改动；用户截图里的旧样式实际是 **artifact handout**（附件作业解答，详见 [CB-33](../cases/CB-33-homework-answer-old-handout-style.md)）。本轮 `view.js`/`page.js`/`reader.js`/`side.js`/`client.js` 均未改，H44–H50 的 PDF 主栏/分栏记录与实现保留；CB-32 pass 继续作为回归依据，未跑全量。
