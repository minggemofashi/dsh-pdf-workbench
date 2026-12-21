# 待发布批次（自 v2.2.0 起）

> 本文件记录 v2.2.0 之后每个执行单元的改动（格式见 [README.md](README.md)）。发布时由 ci 整份归档为 docs/changes/vX.Y.Z.md。
>
> 上一批记录：docs/changes/v2.2.0.md（2026-12-20）。
>
## T-20261220-H37 · c06 习题缺失/错号彻底修复：OCR 缺页门控 + 补识别 + 解析器 v10

- 用户可见：c06 章节习题从「02 组 18 题；习题四、*6.3.3」恢复为「03 组 21 题」：**习题一 · 动力系统概念（2 题）**、**习题二 · Lyapunov稳定性（11 题）**、**习题三 · 平面动力系统（8 题，含前导星号的第 5 题）**；旧「习题一 解答」的两题解答与 2 条元数据按地址保留合并。以后 OCR 缺页时，章节习题页不再把旧索引当完整结果展示，而是列出未识别页并提供「重新识别未识别的 N 页」按钮；补识别完成后已打开的页面自动重载。
- 入口：`src/host/chapter-source.js`（`PARSER_VERSION 10`、`parseLine`、`startExerciseBlock`、`buildLines`、习题 `sectionId`）、`src/host/note-projection.js`（`sectionForTheorem`）、`src/host/routes/notes.js`（`GET /chapter-exercises` 的 `no-ocr` 缺口页）、`src/host/chapter-exercise-home.js` / `chapter-exercise-home-assets.js`（`renderChapterExerciseHtml` 的 `ocrBlocked`、补识别/刷新脚本、`CHAPTER_BANK_RENDERER_VERSION 10`）、`src/host/exercise-bank-assets.js` + `routes/artifacts.js`（`refresh-bank`、`HTML_RENDERER_VERSION 29`）、`src/client/app/panes/reader.js`（re-ocr/allow-ocr 后广播 `CHAPTER_EXERCISES_CHANGED_EVENT`；重建 `client.js`）。
- 原因：① OCR 对 c06 第 4 页返回空文本 `finish:'stop'`，质量门已把第 4/13/14/19/20/32/34/35 页标为待复核，但 `/chapter-exercises` 的 `ensureChapterQuizFor` 退回旧 stored source/index，页面照常显示旧索引且无提示，所以习题 6.1 从未进入源/索引；② 解析器把行内星号深标题 `#### $^{*}$6.3.3…` 当作无编号新分节 `s-p36-1`（order 3），于是 `skeletonExerciseLabelOf` 将它命名为「习题四」，同时 `EXERCISE_ITEM` 不识别 `*5.`；③ 补回第 4 页后，同页页首运行页眉 `§6.2` 先开新分节，导致 `习题6.1` 两题被归到 6.2、且第 2 题吸收 §6.2 正文。
- 修法：`buildLines` 把“页顶且在同行后面原样再出现”的行当页眉噪声；`startExerciseBlock(state, number)` 用印刷题号把 `习题6.1` / `习题6.2` / `习题6.3` 绑定到命名分节；`exr` 记录新增可选 `sectionId`（旧 source 缺省时走原 page/id-suffix 回退）；深标题先剥行内 `$^{*}$`/裸星号再走 `isDeeperThanSections`；`EXERCISE_ITEM` 支持前导星号；习题页应用同一 OCR 质量门并复用既有 re-ocr 链。
- 契约：`ChapterSource.theorems` 的 `exr` 行新增可选 `sectionId`（向后兼容）；`GET /pdfdesk/chapter-exercises` 在 `prepared.code==='no-ocr'` 时返回同主题的 200 缺口 HTML（不改变路由/请求形状），缺口页动作复用既有 `pdfdesk:act {action:'re-ocr',pages}`；无新 locale/存储键/端点；`PARSER_VERSION 9→10`、`CHAPTER_BANK_RENDERER_VERSION 9→10`、`HTML_RENDERER_VERSION 28→29`；`client.js` 重建（3,155.7 KB）。用户已确认该修复方案并授权补识别 8 页（按成功页计费）。
- 验证：授权 OCR `onlyPages=[4,13,14,19,20,32,34,35]` → `done 8/8, cny=0.012`，`quality={text:'ocr',coverage:1,needsReview:[]}`，第 4 页 1593 字含 `习题6.1`；重建真实 c06 source（parser 10）/index（3 组 21 题）/chapter.html（renderer 10）/3 个 section，保留旧产物 2 题答案 + 2 条 meta。`chapter-source` **160/160**、`note-projection` **343/343**、新增 `chapter-exercise-ocr-gate` **4/4**、`exercise-page` 125、`chapter-exercise-bank` 33、`chapter-exercise-route` 43、`artifact-html` 128、`exercise-quiz` 101、`ocr` 72、`client-build` 16、`arch-snapshot`/`check-routes`/全部 `node --check` 均 exit 0；无头 Edge `.dsh-scratch/c06-exercise-check.mjs` **14/14 PASS**（1280/1600/1920×明暗，已恢复页 3 星系 21 题，OCR 缺口页不溢出且真实鼠标点击发 8 页 re-ocr act）；全量首跑 **245/246**，唯一失败为新增事故卡缺「防回归」章节标题（已补），`dev-manual` 单跑通过。
- 风险/未覆盖：当前 DSH 进程需重启/重载才能加载新 Host 与 client；没有在真实桌面窗口内自动点验（独立 Edge+同源宿主 iframe 为最近的证据）。c06 补完整后 `quality.warnings` 仍有 `statement-truncated`，来自非习题 `例 6.13`（>4000 字），21 道习题最长 506 字，未越界调该上限；旧书库源无 `sectionId` 时仍用旧回退规则。数据备份在 `.dsh-scratch/c06-reocr-backup-20261220-234448/`。
- CHANGELOG 草稿：修复章节习题把有内容的 OCR 空白页静默漏掉、把星号小节/同页页眉下的习题归错组的问题；袁荣第六章现在能完整显示习题一至三共 21 题，OCR 缺页时也会明确提示并可直接补识别。

## T-20261220-H38 · 自动收起不再改 PDF 布局；缩放/切出保持页码与习题位置

- 用户可见：拖动 PDF 滚动条时顶部工具栏只平滑隐去/召回一次，不再把 PDF 往下推或反复收展；放大/缩小连续模式 PDF 保持缩放前正在看的页；切去别处再回章节习题会回到同一题、同一子页和上次滚动位置，习题页下滑不再被弹回。
- 入口：`src/client/app/theme.js`（自动收起 CSS）、`src/client/features/reader/reader.js`（`captureZoomAnchor`/`zoomStep`/scale effect/Fit 按钮）、`src/host/html-render.js`（`BRIDGE_SCRIPT` 的 `restoreScroll`）、`src/host/routes/artifacts.js`（`HTML_RENDERER_VERSION 29→30`）、`src/host/chapter-exercise-home.js`（`CHAPTER_BANK_RENDERER_VERSION 10→11`，让 canonical 按节页也换新桥）；客户端重建 `client.js`。
- 原因：① 收起把 `.md-reader-*`/`.md-split-*`/`.md-side-bar` 等 `height:0` 并去掉 padding、白板 row-gap，PDF/习题 iframe 高度随之变化；滚动条拖到近底部时 clamp 产生向上 scroll delta，自动收起状态机误读后展开→再下滑再收起，形成抖动/回弹。② 连续模式 zoom 手势预览会改 slot 高度，防抖 scroll 上报可能先把 `reader.page` 改成邻页，提交后 effect 又用该页 `scrollToPage`；zoom 重试不在 `jumpingUntil` 内。③ iframe `restore-scroll` 仅在收到消息时 clamp 一次，KaTeX/恢复题目稍后撑高后不会追回目标。
- 修法：`theme.js` 的 collapsed 规则保留全部高度/padding/border/row-gap，只 `opacity:0; transform:translateY(-4px); pointer-events:none`（仍 inert）；reader 每次新 zoom 手势第一步与 Fit 前捕获视口顶边当前页，手势开始+提交后 `jumpingUntil=now+1100` 屏蔽重排误报，scale effect 滚回捕获页；bridge 的 `restoreScroll` 用 generation 取消旧重试，立即+rAF+80ms+240ms 重试同一目标，`wheel/touchstart/pointerdown/keydown` 与 `focus-address` 取消失效。
- 契约：无新路由/事件/存储键/locale；`HTML_RENDERER_VERSION 29→30` 让旧生成页自动刷新桥脚本，`CHAPTER_BANK_RENDERER_VERSION 10→11` 同步 canonical 按节页缓存；`chrome-autohide` 仍用同一 root 属性/inert/事件，不改状态机。
- 验证（按用户要求小 bug 不跑全量）：`chrome-autohide` **94**、`zoom-gesture` **62**、`html-render` **569**、`client-build` **16**、`node --check client.js` 全 0；`npm run build:client` 成功（3,156.8 KB）；`build:host-ui` 在放行 esbuild 后成功；无头 Edge `.dsh-scratch/h38-interaction-check.mjs` **2/2 PASS**（真实 theme CSS 收展前后 PDF 舞台 top/height/scrollTop 不变、bar opacity→0；真实 bridge 在 iframe 长高后恢复滚动到目标 1300）。未重跑 246 文件全量。
- 风险/未覆盖：实际 DSH 窗口需重启后手测；自动收起保留顶部布局占位（不再释放那几十像素内容高度），换取 PDF/习题位置稳定；缩放保持“视口顶边所在页”，页内精确 y 可能回到该页顶部（沿既有行为）；iframe 恢复只重试 240ms 内，极慢超 240ms 的排版增长不保证追回。
- CHANGELOG 草稿：修复自动收起工具栏导致 PDF 抖动、页码跳动和习题下滑被弹回的问题；现在缩放保持当前页，切出再回习题也回到上次位置。

## T-20261220-H39 · 补修分栏 PDF 的直接缩放：分栏页不再 37→31

- 用户可见：分栏中左侧 PDF（`SidePdfView`）点 `−/＋`、Fit、自动适应或 Ctrl+滚轮缩放后，PDF 顶部保持缩放前正在看的页，页码不再因为页高变化跳到前面的页。
- 原因（H38 漏掉的路径）：截图里的 PDF 在分栏 pane，由 `src/client/features/reader/side.js` 的 `SidePdfView` 渲染，不走 `ReaderView` 的滚轮手势。它直接 `setManualScale/renderScale` 重算页高，`scrollTop` 像素值保持不变，于是屏幕顶部从第 37 页变成第 31 页；H38 只修了单栏 `ReaderView` 的 `captureZoomAnchor`。
- 修法：`side.js` 新增 `zoomAnchorPage`/`captureSideZoomAnchor`，`zoomTo`、`fitToColumn`、`toggleAutoFit`、`toggleFollow`（进入时）先读取 `slots` 中视口顶边所在页；新增 `lastSideScale` effect，`renderScale` 变化后在 continuous+ready 时 `scrollToPage(anchor)`（复用其 80/240/600ms 重试与 900ms `jumping` 静默窗）。
- 验证（定向，不跑全量）：`node test/zoom-gesture.test.mjs` → 63 checks exit0（新增分栏捕获/回滚断言）；`node test/client-build.test.mjs` → 16 exit0；`node --check src/client/features/reader/side.js` exit0；`npm run build:client` → client.js 3,158.3 KB。
- 风险/未覆盖：仍未在重启后的真实 DSH 窗口内自动点验分栏缩放；只做了源码/单测 + 之前 H38 的真实 CSS/bridge 无头夹具；需要用户重启后手测分栏左侧 −/＋/Fit/Ctrl+滚轮。
- CHANGELOG 草稿：修复分栏 PDF 缩放后页码跳页的问题，放大缩小保持当前页。

## T-20261221-H40 · 取代 H38「只透明不折叠」：恢复收展动画，逐帧补偿滚动锚点

- 用户反馈：H38 把工具栏保留占位只做透明，顶部留下大块空白带、很难看，并误以为滚动条也一起没了。**现行方案以 H40 为准**：恢复原来的高度 0/240ms 折叠动画和空白带消失；改由 `chrome-autohide.js` 逐帧补偿滚动位置，避免 PDF 位移和滚动条拖动抖动。
- 修法：`theme.js` 恢复 `.md-root[data-chrome-collapsed=true]` 的 `height:0/min-height:0/padding:0/overflow:hidden/border-width:0` 与 `.md-blank-body row-gap:0`，保留 240ms 过渡；`chrome-autohide.js` 在可见性真正切换时 `beginStabilize()`：每帧按各 `.md-reader-stage` 的 `getBoundingClientRect().top` 差值调整 `scrollTop`，并向可见 note/习题 iframe 发 `{type:'pdfdesk:inner-scroll-by',delta}`；iframe 的 `INNER_SCROLL_SCRIPT` 收到后同步调 `scrollTop` 并 quiet 300ms；稳定 380ms 内 `evaluate` 不把补偿帧当滚动意图；向下滚动只有 `top > 所有 chrome 高度+4` 才允许折叠，避免近顶部补偿被 clamp 后反复收展。`HTML_RENDERER_VERSION 30→31`、`CHAPTER_BANK_RENDERER_VERSION 11→12`。
- 验证（定向）：`chrome-autohide` **95/95**、`html-render` **569**、`zoom-gesture` **63**、`artifact-html` **128**、`chapter-exercise-bank` **33** 全 0；无头 Edge 用真实 fixture bundle（重建 `.dsh-scratch/chrome-autohide/fixture.bundle.js`）**3/3 PASS**：真 wheel 下双栏 chrome 高度→0 且 stage 到顶（无空白带）、已滚动左栏 paper 的视口位置在 240ms 折叠前后误差≤3px、等待后不反弹；未跑全量。
- 风险/未覆盖：真实 DSH 窗口待重启手测；仅浏览器夹具验证分栏 PDF 直接滚动，未自动点验 iframe 内滚动补偿（代码与桥单测已覆盖）；极短文档/近顶部 4px 内不自动收起以避免抖动（属有意行为）。
- CHANGELOG 草稿：顶部工具栏恢复原来的平滑收起，PDF 和习题内容不再跟着跳；分栏缩放和滚动位置问题也已补修。

## T-20261221-H41 · 修复裸多行 `\begin{cases}` 公式显示成红色源码

- 用户可见：c05「习题六 · 第 5 题 含参数方程组的参数导数」初值问题不再显示原始红色 LaTeX，`\begin{cases}…\end{cases}` 整块渲染为一条正常公式；`\dfrac` 分行仍保持。
- 入口：`src/host/html-render.js` `wrapBareMathLines`；缓存版本 `HTML_RENDERER_VERSION 31→32`、`CHAPTER_BANK_RENDERER_VERSION 12→13`。
- 原因：真实 c05 `thm-exr-5-s5.6.statement` 由 OCR/复制保留了 `\begin{cases}…\end{cases}` 块但丢了外层 `$$`；旧 `wrapBareMathLines` 只按单行修复，第一行 `\begin{cases}` 与中间 `\dfrac…` 都被留作普通文本，markdown-it/KaTeX 不解析 → 页面红色 raw TeX。
- 修法：`wrapBareMathLines` 改索引扫描；匹配缩进≤3、无 `$`/反引号/CJK 的裸 `\begin{env}` 开头，向后找到所有中间行也无 `$`/反引号/CJK/代码栅栏的 `\end{env}` 收尾，将整块原样夹在两条 `$$` 之间交给既有 Markdown→KaTeX 链；不碰单行裸公式、现有 `$`/`$$`、代码与含中文正文。
- 验证（定向）：`node test/html-render.test.mjs` **570/570**（新增裸多行 cases 断言，单行/代码围栏旧断言仍过）；真实 c05 按节页重生成 `sections/section-06.html`（renderer 13）核对 `hasKatexDisplay=true, hasMathBlock=true, hasRawCasesParagraph=false`；`artifact-html` 128、`chapter-exercise-bank` 33、`chrome-autohide` 95 通过；`node --check html-render.js` 0；未跑全量。
- 风险/未覆盖：含中文 `\text{…}` 的裸环境不会自动包（避免误吞正文）；真实 DSH 窗口需重启后打开 c05 习题六第 5 题确认；c05 缓存已预热。
- CHANGELOG 草稿：修复部分习题中丢失公式定界符的多行方程组被显示成红色源码的问题。

## T-20261221-H42 · 补修 source store 丢弃 exr.sectionId：重启后 c06 不再把习题一并回习题二

- 用户可见：重启/重新打开 c06 章节习题后仍是 **3 组 21 题**：习题一 · 动力系统概念（2）、习题二 · Lyapunov稳定性（11）、习题三 · 平面动力系统（8）；不再出现「02 组 21 题但没有习题一」。
- 原因（H37 遗漏）：H37 解析器给 `exr` 记录加了 `sectionId` 归属提示，但 `src/host/stores/source.js` 的 `sanitizeTheorem()` 只复制固定 8 个字段，`writeSource`/`readSource` 都经过它 → 落盘的 c06 source 丢了全部 `sectionId`。当次用内存 source 构建 index 看似 3 组，重启后 ensure 从磁盘读 source 重建 index → 6.1 的 2 题被并入习题二（13+8=21，2 组）。
- 修法：`sanitizeTheorem()` 保留可选 `sectionId`（trim、最多 200 字符；缺省不写，旧 source 兼容）；真实 c06 source/index/chapter 已再次重建，磁盘 source 的 21 条 exr 全部带 sectionId，index 回到 3 组（2/11/8）。
- 验证：`node test/chapter-source.test.mjs` **161/161**（新增 `reading back keeps optional exercise section ids for restart grouping`）；真实 c06 落盘 source `exr withSection=21`、index groups `[习题一 2, 习题二 11, 习题三 8]`、`chapter.html` 含三个标签；`node --check stores/source.js` 0。未跑全量。
- 风险：需用户重启 DSH 加载 `source.js` 的新读盘清洗；在此之前当前进程仍会继续剥离 sectionId。没有数据 schema 新字段（只是让已有可选字段真正持久化）。
- CHANGELOG 草稿：修复重启后部分章节的「习题一」被错误并入「习题二」的问题。

## T-20261221-H43 · 滚动条拖拽不再触发自动收起（滚动条跟手）

- 用户可见：拖 PDF 或习题页的滚动条滑块时，滑块严格跟手，不再被自动收起/补偿拽回去或乱飘；滚轮自动收起仍保留。拖动滚动条时顶部 chrome 保持不变（不展开也不收起），松手后下一次滚轮仍按原规则操作。
- 原因：H40 的逐帧 `scrollTop` 补偿会在 wheel 之外也响应当前滚动。滚动条拖动期间每帧由浏览器按指针设置 scrollTop，我们同时减去 chrome 高度，下一次指针移动又被重置 → 滑块与指针位置不一致（用户反馈「滚动条不跟手」「鼠标选中不是一个位置，会乱飘」）。
- 修法：`chrome-autohide.js` 记录 `lastWheelAt`（`onWheel` 更新时间）；直接 `.md-reader-stage` 的 `onScroll` 只在 `now-lastWheelAt<=300` 才参与减少/自动收起，否则只更新 `lastTop` 并返回。`INNER_SCROLL_SCRIPT` 监听 wheel/touchmove 并随报告发 `wheel:boolean`；`onInnerScroll` 对 `data.wheel!==true`（滚动条/程序滚动/恢复）只更新 innerFrames，状态不变。版本 `HTML_RENDERER_VERSION 32→33`、`CHAPTER_BANK_RENDERER_VERSION 13→14`。
- 验证（定向）：`chrome-autohide` **95**、`html-render` **570**、`zoom-gesture` **63**、`client-build` **16**、`artifact-html` **128**、`chapter-exercise-bank` **33**、`chapter-source` **161** 全 0；真实 fixture 无头 Edge `.dsh-scratch/h38c-scrollbar-check.mjs`：在 PDF 滚动条上真 mousePressed + 6 段 mouseMoved，scrollTop **88→262→438→614→788→964** 单调跟手且 `data-chrome-collapsed=null`（不收起、不乱飘）；`h38b-autohide-verify` 滚轮折叠 **3/3** 仍过；未跑全量。
- 风险/未覆盖：拖动到顶不会再通过 scroll 自动展开 chrome（回去请滚轮上滚/顶部热区/点顶栏，或下一次滚轮）；触摸 iframe 以 touchmove 视为滚动意图；旧缓存由版本 33/14 失效重建，需用户重启 DSH 手测。
- CHANGELOG 草稿：拖动滚动条时滑块现在紧跟鼠标，不再因顶部工具栏自动收起而回弹或漂移。

## T-20261221-H44 · DSH 原生侧边栏收起/展开时 PDF 适应宽度平滑过渡

- 用户可见：收起或展开 DSH 原生侧边栏、拖动分栏缝导致 PDF 阅读区宽度连续变化时，页面跟着宽度逐帧平滑缩放，不再动画期间坚持旧尺寸、结束后突然放大一跳；连续模式也不会先闪回 scale 1。缩放/页码锚点/自动收起/滚动条逻辑不变。
- 入口：`src/client/features/reader/view.js`（`PdfViewer` 的 fit-width `ResizeObserver`：复用 `applyPageZoom` 在宽度变化期间逐帧 `gesture` 预览；宽度静默 120ms 后 `settle` 并只调用一次 `onRefit`；新增 `baseWidth` 缓存让 continuous 在待重排时直接算 `fitScale`，不经过 `scale=1` 过渡）、`src/client/features/reader/reader.js`（`fitResizePreview` 在预览第一帧 `captureZoomAnchor()` 并设 `jumpingUntil`，`onFitStart` 传入 `PdfViewer`）；`client.js` 重建（3,165.6 KB）。不改 DOM/按钮/页面状态，无新 token。
- 原因：原来只等 `ResizeObserver` 安静 120ms 后才 `onRefit`；原生侧边栏收起动画两三百毫秒内阅读区每帧变宽，PDF 一直保留旧 raster 尺寸，动画完才一次放大，视觉上就是「抖动」。此外 continuous 的 `props.scale===null` 原来取 1，重排瞬间会先按 scale 1 渲染再跳到适配值，放大跳变更明显。
- 修法：`PdfViewer` 宽度变化时以首次可用宽度为基准，把当前已绘制页面用 `applyPageZoom` 的 `gesture` 预览逐帧 CSS transform 缩放（同时更新 slot 高度，不重栅格 PDF）；输入静默 120ms 后 `settle` 拉伸旧 canvas 到目标尺寸并 `onRefit` 提交一次真正重排。`onFitStart` 先抓当前顶页并屏蔽重排期页码误报；若检测到已有 wheel/pinch zoom 预览（页面有 transform）则让原手势独享，只保留静默重排。continuous 增加以 doc 为键的 `baseWidth` ref，待重排的 null scale 用当前宽度的 `fitScale`，避免 scale 1 闪帧且切换文档不复用旧值。宽度回到起点（ratio≈1）只 cancel 不重排。
- 验证（定向，真实 CSS + 真实 `PdfViewer` + fake PDF document 的独立 Edge 夹具 `.dsh-scratch/fit-smooth/`）：连续模式/单页模式各跑一次外壳 `760→1040px`、`200ms` 宽度过渡；真实 `PdfViewer` 从 scale 1.17 到 1.64，canvas 宽 704→985；`onFitStart` 1 次、预览 9–18 帧/7–9 个中间宽度、最后 transform 清空且无错误（旧行为是 120ms 后一次跳变）；`node test/zoom-gesture.test.mjs` **66/66**；`client-build` **16/16**；`node --check client.js`/`index.js`、`.dsh-scratch/check-keys.mjs`、`check-deps.mjs`、`release-guard-test.mjs` 全 0；`build:client` / `build:host-ui` 成功。另截 1280/1600/1920×明暗 6 张夹具截图（`fit-*.png`）；未跑全量。
- 风险/未覆盖：真实 DSH 侧边栏动画需用户重启后手测（独立夹具只能用 CSS transition 模拟宽度逐帧变化，且 fake PDF 只画占位）；预览复用 `applyPageZoom`，若用户在侧栏动画期间同时滚轮缩放，检测到已有 transform 会跳过本次预览只做静默重排；分栏 `SidePdfView` 自己的 auto-fit 宽度刷新这次未改（仍按原路径）；预览保持的是页码/顶页锚点，不保证页内精确 y 比例。
- CHANGELOG 草稿：收起或展开 DSH 侧边栏时，PDF 现在会跟着阅读区宽度平滑缩放，不再等动画结束后突然跳动。

## T-20261221-H45 · 正式重排不再先清空可见 canvas：文字在侧边栏动画尽头不再闪白

- 用户可见：H44 让 PDF 页面跟着侧边栏平滑缩放，但用户仍看到文字闪烁。现在动画尽头那一次正式重排先在离屏 canvas 完成，再在同一任务里整帧替换旧画面；文字只在清晰度切换时更新，不再闪白/消失一帧。滚轮/按钮缩放 settle 走同一绘制函数，也一并受益。
- 入口：`src/client/features/reader/page.js` 的 `paintPageCanvas`；单页 `PdfViewer`、连续 `ReaderPage`、缓存预热、通用 PDF 查看器都通过它绘制，无需改调用方。`client.js` 重建 3,166.5 KB；无 Host/HTML renderer 版本变化。
- 原因：H44 的 `applyPageZoom` settle 把旧 canvas CSS 拉伸到目标尺寸并清 transform 后调用 `onRefit` → `scale` 变化 → `ReaderPage`/`PdfViewer` 的 paint effect；旧 `paintPageCanvas` 先把可见 `node.width/height` 改成新尺寸（浏览器立刻清空 canvas），再等 pdf.js 异步 `render.promise` 才画回，故重排后至少一帧（夹具里 60ms）是空白；连续模式可见多页还按 paint queue 顺序重绘，闪白更明显。
- 修法：`paintPageCanvas` 新建同像素尺寸/CSS 尺寸的离屏 `<canvas>`，把其中的 2D context 交给 `page.render`；`render.promise` 成功后在一个任务里设置可见 canvas 的 width/height/style、reset transform、clearRect、drawImage(离屏)；返回 `{promise,cancel}` 保持现有调用契约（取消时 pdf.js 仍拒绝 promise，可见旧画面保留）。不再在渲染完成前改可见 canvas 尺寸/内容。不新增/修改 DOM 结构、按钮、状态、token。
- 验证（定向）：扩展 `.dsh-scratch/fit-smooth` 夹具为异步 60ms render，并每 rAF 检查可见 canvas 的 alpha；连续/单页两种模式各 **47 个采样帧，blankFrames=0**，同时保留 H44 的预览（10 帧、8–9 个中间宽度）、scale 1.17→1.64、final transform 清空；新增 `test/paint-buffer.test.mjs` **4/4**（render 中可见 canvas 尺寸/像素不变、完成后整帧替换、取消时保留旧画面并转发 cancel）；`zoom-gesture` **66**、`client-build` **16**、`paint-density` **10**、`general-pdf` **11**、`node --check client.js` 全 0；`build:client`/`build:host-ui` 成功；6 张夹具截图重拍；未跑全量。
- 风险/未覆盖：每次绘制多占一块临时 canvas 内存（仅渲染期间，完成后由 GC 回收；页面队列依旧可能同时持有若干渲染中的 buffer）；独立夹具验证的是 placeholder canvas，不是真实 pdf.js 字体渲染耗时；真实 DSH 侧边栏需用户重启后手测。分栏 `SidePdfView` 同一绘制函数也会获得无闪白好处。
- CHANGELOG 草稿：修复收起/展开侧边栏时 PDF 文字闪一下的问题：新画面在后台画好后再整帧替换。

## T-20261221-H46 · 适应宽度动画逐帧保持页内阅读锚点；重排两段 scale 不再跳回页顶

- 用户可见：在页面中部阅读时收起/展开 DSH 原生侧边栏，PDF 页边界和文字不再先漂移再回弹；视口顶边下的那一点内容在动画每一帧和最终重排后都留在原处（夹具测量漂移 <1px）。顶部整页阅读、页码和缩放语义不变。
- 入口：`src/client/features/reader/view.js`（`PdfViewer` fit 预览 effect 捕获参考线 `stageRect.top+24` 所在页与页内 fraction，传 `onFitStart({anchor})`；每次 `applyPageZoom gesture/settle` 后 `keepScrollAnchor` 写 scrollTop；cancel/ratio≈1 恢复原处并通知 `onFitStart(null)`）、`src/client/features/reader/reader.js`（`fitResizeAnchor` ref + `fitResizePreview(payload)`；continuous scale effect 优先恢复精确 fraction，不用 `scrollToPage`；`reader.scale` 从旧值→null→新值两次提交都保留同一 anchor，并在 numeric 值落定后清掉；仍走 `scrollJumpTimers` 的 80/240/600/1000ms 重试，用户输入接管会清）。
- 原因（H44/H45 漏掉的锚点）：原来 fit 预览只保持“顶页页码”，没有补偿页内纵向位置；页面 transform 放大时视口顶边对应的页内坐标会滑动，动画结束 `onRefit` 又让 `scrollToPage(anchorPage)` 把页顶拉到视口 → 边界和文字整体滑动/回弹。夹具 `FIT_SCROLL=1400` 证实预览时 scrollTop 未补偿、页内视口位置变化，settle 后 `reader.scale` 还有 null→numeric 两段 effect，第二段会把锚点清掉再跳页顶。
- 修法：预览起点在 `stageRect.top+24` 上找到实际页（`.md-reader-page-wrap`/单页 `.md-reader-single-page`）和 `fraction=(line-rect.top)/rect.height`，把 `{anchor:{page,fraction}}` 传给 ReaderView；每帧在 transform/slot 更新后按当前 box rect 重算 `scrollTop += (boxRect.top-stageRect.top)+fraction*boxRect.height-24`；settle/cancel 再调一次。ReaderView 在 scale effect 的 continuous 分支优先用 `fitAnchor.page` 的 slot 与 fraction 恢复相同视口点，并保留 anchor 跨 null→numeric 两次提交，之后清掉；只有普通 wheel/Fit 手势才继续 `scrollToPage(anchorPage)`；无页内锚点（落页缝/顶边留白）时保留预览的 scrollTop。`client.js` 重建 3,170.4 KB，无 Host/HTML renderer 版本变更。
- 验证（定向）：真实 `PdfViewer` 夹具增加滚动场景：continuous `FIT_SCROLL=1400`（视口在页内 404px；旧版 H45 动画中/后明显漂移）现在各预览帧 anchorY 在 **23.6–24.3px**，最终 **24.57px**，最大漂移 **0.57px**；single `FIT_SCROLL=300` 最终 23.6，最大漂移 **0.47px**；top=0 的两模式、60ms async render 仍 47 帧 `blankFrames=0`、预览/scale/settle 断言全 PASS。`node test/zoom-gesture.test.mjs` **68/68**（新增精确 fraction/两段 scale 断言）；`client-build` **16/16**、`node --check client.js`、`build:client` / `build:host-ui` 全 0；未跑全量。
- 风险/未覆盖：真实 DSH 的 `grid-template-columns` 过渡和浏览器 scroll anchoring 最终行为仍需重启后手测；滚动锚点参考线沿用页边上报的 stageTop+24，落在页缝/顶部留白时不做 fraction 补偿；单页模式仍由 PdfViewer 自己补偿（ReaderView 只对 continuous 恢复）；分栏 `SidePdfView` 不在此次 scope。
- CHANGELOG 草稿：收起或展开侧边栏时，阅读到页面中间的位置现在也能稳稳停住，不再让文字和页边滑动回弹。

## T-20261221-H47 · 习题/普通分支会话首步就能拿到 PDF 工具（修 53 步/5.9M token 的因）

- 用户可见：新发起的习题解答（以及答疑等所有新建章节分支）第一步就有 `pdf_text/pdf_page/pdf_find/chapter_index/article_pdf/concept_mark`，不再先花约 60 秒用 `cua_run_code` 翻源码、等工具迟到后才开始解题；题解内容/写回协议不变。已结束的旧会话不会被改写；请重启后再发新题。
- 现场数据：会话 `session-aedbe717-9dce-4e2e-bbe5-65cd8c80ec3a`（袁荣常微分方程 c06 习题）**53 步、54 次工具调用、sum(totalTokens)=5,856,957** = input 163,672 + output 30,949 + cacheRead 5,662,336（**96.7% 是同一长上下文的重复读缓存**，不是新生成 5.9M）。首步 request/header 只有 `cua_run_code, edit, figure_render, read, write`；PDF 工具到 **step 33 / 启动后 60.687 秒** 的 developer tool-addition(seq180) 才加入。前 32 步模型用 cua 探 runtime、找 app.asar、读插件源码，context 从 11k 涨到 141,460 tokens；之后每步都要重复读 157k–190k 上下文，才累加到 5.86M。回答本身是 2 题正常解答。
- 原因：`src/host/page-tool.js` 的 `createChapterLocator.chapterCached` 把 `chapterOf` 的否定结果缓存 `NEGATIVE_TTL_MS=60000`。新建 branch 时 `agents.create` → `agent/created` 立刻刷新工具可见性，但此时客户端还没 POST 章节绑定；chapter 解析为 null → 缓存 60 秒。H34 只在 note-task 自己的 `pending.put` 后调用 `forgetChapter(sessionId)` + `toolVisibilityChanged`；普通分支的 pending 走 `/pdfdesk/pending` 路由，该路由之前只 `pending.put`，没有清缓存/刷新。直到 60 秒 TTL 过期，下一次 `session/event` refresh 才授予 PDF 工具。
- 修法：`src/host/routes/sessions.js` 新增局部 `refreshChapterTools(sessionId)`；`POST /pdfdesk/pending` 在 `pending.put` 成功后、发送响应前调用，`POST /pdfdesk/pending/remove` 在 remove 后同样调用；内部先 `options.forgetChapter(sessionId)`，再 `await options.toolVisibilityChanged(sessionId)`（index.js 的 sessionServices 已在 H34 暴露这两个回调）。这样客户端 `registerPending()` 完成时 grant 已经更新，首个模型步骤就带 PDF 工具。无新路由/schema/locale；纯 Host 改动，`client.js` 未变。
- 验证（定向）：新增 `test/session-pending-tools.test.mjs` **5/5**：复现 agent/created 先缓存 null → POST pending → 事件顺序 `put,forget,refresh` → refresh 回调立刻解析到 `{book,code}`；remove 同样清缓存并刷新；无回调的 host 仍成功。`branch-brief` **92**、`tools` **16**、`scripts/arch-snapshot.mjs`（routes=149 等）、`scripts/check-routes.mjs`、`test/shelf-tree.test.mjs` **68**、`node --check src/host/routes/sessions.js` 全 0；未跑全量。
- 风险/未覆盖：需重启 DSH 让新 Host 路由生效；旧进程及已经产生的 5.9M usage 不会回滚；若 `/pending` 请求本身失败并走 rename 兜底，`chapterCached` 的否定缓存仍可能等 60s，本次未改（正常路径已在响应前修好）；`cua_run_code` 仍在分支工具表里（DSH 子作用域限制，CB-27 记录），但首步 pdf 工具齐全后不应再触发探索。
- CHANGELOG 草稿：修复习题/章节会话开头约一分钟看不到 PDF 工具、模型反复用通用工具翻源码导致几十步和大额缓存 token 消耗的问题。

## T-20261221-H48 · 平了顶部页眉带里的锚点空洞 + 清掉遗留翻页定时器（上下闪动再补）

- 用户可见：页面翻到页首、页号/留白带在视口顶部时收起/展开 DSH 原生侧边栏，PDF 区也不再上下滑一下；普通页中段保持不动。新一次缩放预览开始时，上一批翻页落点重试不再同时发射。
- 根因（H46 的两个漏口）：① H46 `captureScrollAnchor` 只在 `stageRect.top+24` 这条线正好落进某张纸时才建锚；正常页首视图里这条线在纸张上方的页号/页间距带（夹具 before: stage scrollTop 936、page top 996、视口里 page top 在 60px），于是返回 null → 不补偿 scrollTop → 预览把页首内容上推 14.43px，settle 后仍差 14px。② `ReaderView` 页跳的 80/240/600/1000ms scroll timers 不在 fit 预览开始时清除；若刚翻页就收侧栏，某个 landing timer 会中途跳回页顶，与 fit 补偿互拉，形成上下闪动。
- 修法：`view.js` 的 `captureScrollAnchor` 扩展：线在页内照旧取 `fraction=(line-top)/height`；线在页上方时选最近的下一张可见页，`fraction=0`，锚点参考 `reference=box.top-stage.top`（保留它当前的视口 y，而不是强拉到 24px）；线在页缝下方时取上一张页 `fraction=1` + `reference=box.bottom-stage.top`；`onFitStart({anchor:{page,fraction,reference}})` 带 reference。`keepScrollAnchor` 和 `reader.js` 的 fit 恢复都把固定 `-24` 改为 `-reference`，因此页首页面顶部保持原 y。`fitResizePreview` 非空 payload 时先清空 `scrollJumpTimers.current` 再抓顶页，防旧翻页 landing timers 混战；取消/两段 scale 的现有逻辑不变。`client.js` 重建 3,171.4 KB；无 Host/HTML renderer 版本变化。
- 验证（定向，真实 `PdfViewer`+真实 theme CSS+fake doc 夹具）：默认页首视图（scrollTop 936、pageTop 996 → page top 视口 y=60）现 `fitAnchor={page:1,fraction:0,reference:60}`，**anchorDrift=0px（H46 前为 14.43px）**；continuous 中段 `FIT_SCROLL=1400` anchorDrift 0.57px、single `FIT_SCROLL=300` 0.48px；top/mid 各模式 blankFrames=0、预览帧/scale/settle/transform 清空全 PASS。`zoom-gesture` **68/68**、`client-build` **16/16**、`build:client` / `build:host-ui` 成功；`node --check` 通过；未跑全量。
- 风险/未覆盖：真实 DSH 的 grid 过渡仍只能由用户重启后手测；参考线落在页缝/页号带时用最近页顶或页底作锚（不会再无锚）；工具栏自身若因宽度跨断点换行改变 stage.top，PDF 区仍会随阅读区正常下移/上移（不在本补偿范围）；分栏 `SidePdfView` 仍不在此路径。
- CHANGELOG 草稿：修复在页首阅读时收起/展开侧边栏仍会上下跳一下的问题，并清掉会与这次过渡冲突的旧翻页重试。

## T-20261221-H49 · fit 预览缩所有已挂载页 + 幽灵槽；消掉 settle 时大片页重排造成的上下闪

- 用户可见：收起/展开 DSH 原生侧边栏时，处在页面中后段（例如第15页）上下闪动。现预览期间把**所有已挂载页面和窗口外的幽灵槽**一起按同一比例 transform/min-height 缩放，settle 时不再由多张上方页面一次性重排把当前页顶推走。
- 现场：用户手动按侧栏按钮时连续截 99 张（`.dsh-scratch/sidebar-live-capture.json`，1708×961，≈0.8s/张）；帧14@8038 收起态是第15页页首，帧15@8841 页15中段（视口内容从页首跳到中段），帧16@9609 展开态又回页首。H48 已在运行（process 1:08:54 启动，commit e272e3f 1:08:13）仍复现。
- 根因：`applyPageZoom` 为普通滚轮放大设计，会跳过 `anchorTop` 以上的已挂载页面；fit 预览沿用该规则，只缩当前页及下方。真实 reader 当前第15页时挂载窗口约第3–27页，预览只缩14–27；落定 `onRefit`→scale 变更时，第3–13页、窗口外幽灵槽（1–2页）和第14–27页一起按新 fit 重排，在 React commit 到 fit 恢复前就推走第15页顶几百像素 → 一帧上下闪。夹具此前总页数8、当前总在页1/2，页上方最多1张已挂载页，没抓到该路径。
- 修法：`page.js applyPageZoom` 支持 `allPages: true`：fit 预览的每帧 gesture 事件跳过“anchorTop 以上的页不缩”的裁剪，所有已挂载 zoom 页面一起 `transform:scale(ratio)`；普通 wheel/pinch 不传该标记，行为不变。`view.js` fit 预览同时抓 `.md-reader-slot.md-reader-ghost` 的 inline minHeight，每帧按同 ratio 写回（cancel/ratio≈1 恢复原 minHeight，settle 后由 React 新 scale 接替），再 `keepScrollAnchor`；无新状态/DOM/接口。`client.js` 重建 3,172.6 KB；无 Host/HTML renderer 版本变化。
- 验证（定向）：`zoom-gesture` **69/69**（新增 allPages/allPages与fit effect 断言）；`client-build`16；夹具 top0 连续/单页、页中连续(0.57px)/单页(0.48px)、blankFrames=0 仍全 PASS；`build:client`/`build:host-ui` 成功；未跑全量。真实 live capture 是 H48 下的失败证据；H49 需用户重启后再按一次最终确认。
- 风险/未覆盖：幽灵槽高度用其 minHeight 按 ratio 缩放（与真实 measuredBase 四舍五入可能差≤1px/槽）；真实 DSH 的 grid 过渡仍需重启手测；分栏 `SidePdfView` 不在路径。
- CHANGELOG 草稿：修复中后段页面收起/展开侧边栏时，成片页面到结束瞬间才重排导致 PDF 上下闪一下的问题；预览时全部页面统一缩放。

## T-20261221-H50 · 分栏 SidePdfView 改用主栏的 fit 预览（用户澄清：主栏是好的，坏的是分栏 PDF）

- 用户可见：收起/展开 DSH 原生侧边栏或拖分栏时，**右侧/分栏 PDF 预览**不再上下闪；主栏保持 H44–H49 的平滑效果不动。用户澄清此前“整页/主栏是好的”指主栏，问题在另一块 PDF 阅读区。
- 定位修正：H44–H49 改的是主栏 `PdfViewer`+`ReaderView`；分栏 `SidePdfView` 仍走自己的 auto-fit：ResizeObserver 每个宽度帧都 `setStageWidth` → `renderScale` 直接换数值 → `lastSideScale` 用 `scrollToPage` 拉回页顶。本轮不再改主栏行为。
- 真实现场（无头真实 `SidePdfView` + 真实 c04 PDF，700↔1040px 200ms 宽度过渡，连续模式，读页1/4）：接入第一版后宽 690→1030，`anchorY` 在 settle 前保持24，settle 时 `transform` 被清空、canvas 1022→1010，scrollTop **937→1869**，之后跳到 y=-441.94，drift **465.98px**。monkeypatch scrollTop setter 抓到两次写入：48号锚点 `jump` 写937，随后 `view.js` ContinuousView 的 padTop effect 因 pageHeight 更新再加 +932 写成1869；80/240/600/1000ms 重试最终回到1403，但期间已有画出的跳帧。加 rAF 重试后单帧采样仍有 465px 漂移。
- 修法（两个源码文件）：
  - `side.js`：`sideFitActive = autoFit && !(follow && number)`；ResizeObserver 的 `apply` 在 autoFit 动画中跳过 `setStageWidth`（首次挂载 `force` 仍设、manual/follow 照旧），改由 `PdfViewer` 的 `fitMode` 预览驱动；settle 后 `refitSide` 只提交一次 `stageWidth`+`sideFitCommit`。`onSideFitStart` 保存主栏同款精确锚点并清旧 jumpTimers/jumping；`lastSideScale` 用 `{page,fraction,reference}` 恢复（不再 scrollToPage），并安排 immediate + rAF + 80/240/600/1000ms 重试与 1100ms jumping 收尾；单页模式清掉未消费锚点；手动 zoom 仍走原来的 `captureSideZoomAnchor`/`zoomAnchorPage`。
  - `view.js`：新增可选内部 prop `fitPadAnchor`（仅 Side 传 true）；fit settle 后保存 `settledFitAnchor = scrollAnchor`，让随后 `padTop` 变化时用同一精确锚点补偿，而不是叠加 raw `padTop - lastPadTop` delta（主栏不传，完全不变）。preview 开始/cancel/ratio≈1 清掉暂存锚点。
- 验证（定向）：真实 SidePdfView probe，页1 700→1040 anchor drift **0.47px**、页4 700→1040 **0.48px**、页4 1040→700 **0.48px**；rAF 与 post-task poll 的 `bad=0`、`errors=[]`，预览期 transform 逐帧生效、最后 canvas 1010/宽1030 收敛。主栏夹具 top drift0、mid0.57px 仍 PASS。`zoom-gesture` **72/72**、`client-build`16、`client-modules`9、`hook-bindings`33、`workspace-split`361、`side-jump`14、`reader-continuous-scroll`9 全通过；`build:client`/`build:host-ui` 成功；`client.js` **3,176.5KB**；无 Host 路由/schema/存储/公开接口变更。未跑全量。
- 风险/未覆盖：probe 用 CSS transition 模拟侧栏宽度，真实 DSH grid 过渡与原生按钮仍需用户重启确认；分栏单页模式未由 probe 单独测（共用同一 fit 预览路径，不走 continuous 锚点恢复）；主栏保持不变，只新增可选 prop。
- CHANGELOG 草稿：修复右侧分栏 PDF 预览在侧边栏收起/展开时上下跳动的问题；现在与主阅读栏一样逐帧平滑缩放，并在结束后保持读到的那一行不动。

## T-20261221-H51 · AI 解题（无章节地址的作业 13）改用习题星图/单题样式，不再落旧 handout

- 用户可见：在旧「习题」会话里让 AI 根据附件 homework13 写出的「第十九章 习题十三 解答」，重新打开时由旧版 handout 长文改为新版习题星图总览（4 颗行星）→ 单题页（题干 + 显示解答）→ 展开证明；保留打印/导出，不出现「问 AI/拆解/生成解答/在笔记中查看」这些依赖真实章节地址的按钮。PDF 阅读区/分栏的 H44–H50 记录与实现不受影响。
- 定位：真会话 `session-b1aaa31a…`（标题 `[卓里奇数分二 c19] 习题（续 2）`）01:26 用户「看到附件作业13，解答一下」；模型按当时/旧的 `exerciseContract` 写 `产物/卓里奇数分二/c19/卓里奇数分二 第十九章 习题十三 解答.md` 并调用 `article_pdf(format:'html',layout:'handout')` → 生成旧 handout `.html`（renderer 33）。`renderArtifactHtml` 的 `isBank` 只在该页所有 `##` 都有 `thm-exr` 地址时为真；作业13没有 `.addresses.json`，stem 的「习题十三」也不在 c19 canonical 的 2 组（习题一 8 / 习题六 20）中，`headingAnchors=[]`，于是落到 `renderMarkdownHtml` 旧长文。不是 canonical 章节页缓存错，也不是上一轮 H50（那是 SidePdfView）。
- 修法：`src/host/routes/artifacts.js` 在原有 `isBank` 之外识别**无地址但完整**的作业解答：`headingAnchors.length===0`、文件名含 `习题N`、每个 `##` 的 `stmt` 与 `prf` 都非空；用局部展示地址 `hw-1..hw-N` 生成 `headingAnchors`，仍走 `renderExerciseBankHtml`，传 `readOnly:true`，kind 记为 `bank`（因此既有打印/导出路径可用）。`src/host/exercise-bank.js` 新增可选 `readOnly`：只保留解答 tab，不输出 ask-ai/open-note/生成解答/请求或重新生成拆解/同逻辑·按逻辑·自动子页；星图、单题、显示解答、目录、打印/导出照常。`HTML_RENDERER_VERSION 33→34` 让旧 artifact `.html` 下次请求自动重渲染；未改 canonical 默认输出，`CHAPTER_BANK_RENDERER_VERSION` 仍 14。无路由/schema/存储/locale/浏览器接口改变，`client.js` 未变。
- 验证（定向，未跑全量）：`artifact-html` **129 checks**（新增无地址作业答案 → 2 行星/2 bank 问/hw-id/handout 按钮数为 0，renderer 34）、`exercise-bank`60、`chapter-exercise-bank`33、`chrome-autohide`95 全 exit0；真实 c19 `.md` 用新模板输出 4 行星/4 题、0 个后端动作，无头 Edge 走 `restore-bank-view` 进第 1 题并点「显示解答」可展开真实 `prf` 正文、console errs=0；截图 `.dsh-scratch/homework-bank/bank2.png`。当前运行 DSH 的 Host 仍是旧版本，需重启后重新打开才会重渲染。
- 风险/未覆盖：只接管「无地址 + 文件带习题编号 + 每节 stmt/prf 完整」的作业；无 `stmt/prf` 的旧/手写 handout 仍走旧文档样式。合成 `hw-N` 只是页面内锚点，不进入可写回链路；相关写回按钮已不输出。未跑 245 文件全量，真实 DSH 重启后的最终外观仍需用户确认。
- 手册更新：本条同步写入 `docs/todo.md`、`docs/dev-manual/common-bugs.md` CB-33、新事故卡 `cases/CB-33-homework-answer-old-handout-style.md`、`docs/dev-manual/features/exercises.md` 与 `pdf-reading.md` 回归说明；H44–H50 原文保留在 `docs/changes/next.md` 与 `docs/todo.md`。
- CHANGELOG 草稿：根据附件生成的作业解答不再显示成旧版长文；现在直接使用章节习题的星图总览和单题样式，题干与解答照常展开，打印导出保留，不会出现无效的生成/拆解按钮。

## T-20261221-H52 · 无地址 AI 作业补齐三种拆解 +「问 AI 这道题」（题干指纹本地地址 + 独立作业 sidecar）

- 用户可见：homework13 这类无地址作业答案的单题页，现在有「同逻辑 / 按逻辑 / 自动」三个拆解 tab：空面板点「请求…」才启动（沿用隐藏会话、过程窗、等待时「查看生成过程」、已有面板「重新生成」），完成后刷新仍停在原题原 tab；等待中/完成后的视图恢复也带这道题的本地地址。另补回「问 AI 这道题」：只把题目引用放进未发送的答疑草稿，不调用模型。「在笔记中查看」「生成解答」仍不显示。打印/导出保持 H51 现状；有真实地址的 canonical / 旧题库页面字节不变（共享 `BANK_SCRIPT` 未改，只有作业页派生两行脚本），H44–H50 PDF 未动。
- 定位/原因：H51 的 `readOnly:true` 为无地址作业只保留解答；`hw-1…N` 只是展示锚点，直接发 `scaffold-same` / `exercise-solve` 会被 canonical 的 `exerciseTargetOf` 拒绝或写错目标。`readOnly` 保持旧默认，同时新增 `capabilities:{asking,scaffold,solve,openNote}` 细粒度开关；本页传 `asking:true, scaffold:true, solve:false, openNote:false`。
- 身份与存储：新增 `src/host/homework-scaffold.js`。题目本地地址 = `hw-` + SHA-256（归一化 `::: stmt` 正文 + 同文重复出现序号）前 16 位 hex；只认题干，不含 heading / proof / 位置 / mtime。重排、只改证明、重渲染或重启地址不变；改题干即新题。拆解写 `<stem>.homework.json`（format 1，`book` / `code`，`items:[{address, mode:'same'|'steps', steps, updatedAt}]`），只归无地址作业；不读写 canonical index、`.addresses.json`、`.scaffold.json` 或 Markdown 本体。
- Host/客户端接线：`routes/artifacts.js` 无地址判定改用 `homeworkAnchorsOf`，读作业 sidecar 填入既有 `scaffolds` 槽；匿名分支传 `homework:true` + 上述 `capabilities`，`bank-data.homework` 只在作业页输出。`bankScriptFor(true)` 只在作业页派生：`postAct` 给 `scaffold-*` 加 `homework:true`，`viewPayload` 为作业题带 `address`；共享 `BANK_SCRIPT` 逐字保持原样（`CHAPTER_BANK_RENDERER_VERSION` 仍 14）。`address-bridge.js` 只对 `scaffold*` 接受字面量 `homework:true`；`reader.js` 把它纳入 `startScaffoldTask` 的 `sameTarget` 并随 POST 传 `homework:true`；任务服务 `publicTask` 可选回传 `homework:true`。`routes/notes.js` 的 `/exercise-scaffold-task` 收到 `homework:true` 走 `homeworkTargetOf`（stem 带 `习题N`、每节 stmt/prf 完整、address 命中当前题干指纹；带 section 拒绝）→ 同一个任务服务/过程窗 → `writeHomeworkScaffoldResult` 按 `(address, mode)` 合并写作业 sidecar（同文件写入用进程内队列串行），不读/写 canonical。
- 缓存/契约：`HTML_RENDERER_VERSION 34→35`；`<stem>.html.meta.json` 增可选 `homework:{size,mtimeMs}`（仅存在作业 sidecar 时写），`/artifact-html` 的 current 判定与两处 meta 写入都带上它，作业 sidecar 增/改/删会自动重渲染。新增 `<stem>.homework.json` format 1；`POST /pdfdesk/exercise-scaffold-task` start 新增可选 `homework:true`；`pdfdesk:act` 新增可选 `homework:true`（仅 scaffold action）；作业题 `bank-view` 带 `address`（`html-view` 已有 address 支持）。无新路由/locale/localStorage 键；不写 canonical index。
- 用户裁决（2026-12-21）：范围 = 三种拆解 +「问 AI 这道题」（不接「在笔记中查看」「生成解答」）；选“题干指纹 + 独立作业 sidecar”；交互沿用现有题库；确认这是新需求、同步改手册。交接后补充的约束生效：不主动调用真实模型、不跑全量、不做浏览器矩阵。
- 验证（定向，未跑全量 / 未调真实模型 / 未起无头浏览器）：新增 `homework-scaffold` 18；`artifact-html` 130（无地址页 → hw 地址 / 三 tab / 问 AI / 无 solve/open-note；写 sidecar 后缓存失效并显示拆解；renderer 35）；`chapter-exercise-route` 50（homework task start→done→`<stem>.homework.json`；同 mode 覆盖、另一 mode 保留；拒绝错地址 / 带 section；canonical index、`.scaffold.json`、`.addresses.json`、md 不变；重排+只改证明后新渲染仍命中同一地址）；`act-bridge` 82；`exercise-scaffold-task` 24；`exercise-bank` 60；`chapter-exercise-bank` 33；`chrome-autohide` 95；`client-build` 16；`node --check` 全部改动源文件；`build-client` 成功（`client.js` 3,176.8 KB）；`build-host-ui` 成功；真实 homework13 只读纯渲染（`.dsh-scratch/homework-bank/check-real-h52.mjs`，未写真实库）4 题 → 4×同/按/自动 tab、4 个问 AI、12 个请求按钮、0 生成解答/在笔记中查看。先前还跑过 `workspace-split` 361、`zoom-gesture` 72、`html-view` 14、`client-modules` 9、`arch-snapshot`、`check-routes`、`shelf-tree` 68 全 0，非本轮新增用例。**未跑**：全量、无头 Edge 真实点击、真实模型调用（按交接新约束取消）、重启 DSH 后手测。
- 风险/未覆盖：真实 DSH 尚未重启加载新 Host/client，真实任务生成（隐藏会话、模型返回 `pdfdesk-card`）需用户重启后手测。身份只看题干：只改证明保留旧拆解；题干重写（即使同题）会变成新地址，旧拆解不再挂到新题但保留在 sidecar 中不删除；没有对应题干的 sidecar 旧条目不会自动清理（无害）。同文件写入由进程内队列串行，跨进程并发未覆盖。`hw-…` 不是 canonical 地址，不接「在笔记中查看」「生成解答」；未做真实重启后的持久化验收。
- CHANGELOG 草稿：给附件生成的 AI 作业解答补上「同逻辑 / 按逻辑 / 自动」拆解和「问 AI 这道题」：拆解按题干指纹保存在作业自己的本地记录里，重排或只改证明后仍能找回，不碰章节题库索引；有真实章节地址的旧题库保持原样。

## T-20261221-H53 · 章节习题抬头 OCR 变体：粗体+空格的「习 题」与「练习题」读不到（待用户重启 DSH 手测）

- 用户可见：卓里奇《数学分析》第二卷第十九章《渐近展开式》的章节习题从 §1 的 8 题恢复为两组 25 题（习题一 8 题，习题二即 §2 拉普拉斯方法 17 题）；《概率论》第六章的三组「练习题」也读出 16 题（6/5/5）。旧 source/index 在重启后按 `PARSER_VERSION 11` 自动重建，不需要重新 OCR，也不用手工补题。
- 原因：OCR 把 c19 §2 的习题抬头写成 `**习 题**`（粗体包住且字间有空格）。`parseLine` 原先先在原串上做「习 题→习题」规范化，再去 Markdown 装饰，`matchLabel` 看到的仍是带星号的标签，整块没有进入 exerciseMode。另一个变体是《概率论》用「练习题」作抬头，旧规则只认「习题」，整组也不会进索引。真实 OCR 离线重解析：旧 8 题／0 题，修后 25 题／16 题。
- 修法：`src/host/chapter-source.js` 的 `parseLine` 先 `stripDecoration(text)`，再折叠「习 题」并去掉标签尾部的 `*`/`_`；习题块入口接受「练习题」；`PARSER_VERSION 10→11`。无 schema、路由、locale、renderer 或 OCR 流程变化。
- 验证：`node test/chapter-source.test.mjs` **164/164** exit 0（新增粗体+空格习题标题的组归属/题号/sectionId 断言，及「练习题」两组断言）；`node --check src/host/chapter-source.js` exit 0；真实 c19 OCR 只读重解析：`exr=25`，`习题一:s-1:8 | 习题二:s-2:17`；真实概率论 c06 OCR 只读重解析：`exr=16`，`习题一:s-6.1:6 | 习题二:s-6.2:5 | 习题三:s-6.3:5`。未跑全量，未重启 DSH。
- 风险/未覆盖：没有手动改写真实书库 source/index，等重启后按 parser 11 自动重建；§2 中夹在题间的小标题（如「高维情形的拉普拉斯方法.」）仍会粘在上一题题干末尾，属于另行记录的小噪声，本轮未改。
- CHANGELOG 草稿：修复部分章节的整组习题读不到的问题：当 OCR 把「习题」写成粗体、字间加空格，或教材写作「练习题」时，解析器现在仍能识别并纳入章节习题。卓里奇第十九章恢复 §2 的 17 题，概率论第六章也读出三组 16 题。

## T-20261221-H54 · 答疑新增「章节问题概括」回答类型（overview，待用户重启 DSH 手测）

- 用户可见：在答疑里问「这一章大概是讲什么的」「本章主要问题是什么／为什么值得研究」时，不再落到普通单点短答或备考长文，而得到专属的「章节问题概括」：第一段复述读者实际问的这句话；第二段另起写明整章主要问题；再说明前置知识能走到哪、为什么不够、本章新问题与方法、以及习题所要求的学完能力。不弹「确认要我讲一大堆吗」，也不会自动续细节；普通短答和「系统复习整章」的备考路径不变。
- 入口/实现：`src/host/intent.js` 的 `intentPrompt` 新增 `{"kind":"overview"}`，`parseIntentReply` 接受它；`src/client/features/chat/intent.js` 新增 `OVERVIEW_INTENT`、`isOverviewIntent`、`chatOverviewCue`，`classifyChatIntent` 可返回 `overview`（Host 的 overview 判定优先于本地「梳理」长文 cue；断网或分类失败时用窄的本地 overview 措辞兜底）；`src/client/features/chat/pane.js` 新增 `CHAPTER_OVERVIEW_HINT`，`promptWithFenceReminder(...,{overview:true})` 用 overview 契约替换本轮短答提醒并关闭随机风格提示；`sendDraft` 先分类，overview 直接发，exercise/longform 仍进原 guard；`client.js` 重建。
- 契约：`/pdfdesk/intent` 的 `kind` 新增合法值 `overview`，原 `exercise`/`longform`/`other` 不变（老客户端收到未知值是 `other`，fail-open）；无新路由/端点/locale 键/localStorage/schema。没有改 session seed 的 `qaContract`，旧会话也由每轮隐藏的 overview 契约生效。
- 验证（定向，未跑全量、未调用真实模型、未起浏览器）：`node test/intent.test.mjs` **64/64**；`node test/chat-guard.test.mjs` **63 checks**；`node test/chat-pane.test.mjs` **432 checks**；`node test/client-build.test.mjs` **16**；`node scripts/arch-snapshot.mjs` snapshot ok（routes=149 source=modules prefix=3 zh=en=1830 localStorage=54 endpoints=125）；`node --check` 改动源文件与 `client.js`/`index.js` exit 0；`node scripts/build-client.mjs --out client.js` 成功（3,180.0 KB，SHA-256 `A51DBCA3C2068B94B4F50F57D3408700CFB60B82705341C126FF5C44C574F1E5`）；`node scripts/build-host-ui.mjs` 成功（沙箱内 esbuild EPERM，按原规则一次 wider 重跑成功）。
- 风险/未覆盖：`overview` 仍靠 Host 的极短模型判断；它是否稳定把「这一章讲什么」判 overview、把「系统复习整章」判 longform，要重启后手测。若模型对「梳理一下这一章」返回 overview 会走概览，返回 longform/离线时仍走原备考路径（原长文 cue 未改）。overview 的隐藏契约要求优先于 qaContract 的单链/极短字数，概念标注与 `pdfdesk-card` 围栏沿用旧 seed；真实回答形态需手测。需重启 DSH 加载 Host 与 client。
- CHANGELOG 草稿：答疑里问「这一章大概讲什么、为什么研究」时，现在会直接得到一段清楚的章节问题概括：先说这一章要回答的主要问题，再说明前置知识能到哪、本章新在哪里，以及习题希望学完能做什么；不会再被当成一个知识点的短答或备考长文。

## T-20261221-H55 · 答疑长答气泡内加段间细灰线（同一气泡内分缝，不拆气泡）

- 用户可见：答疑助手长答的相邻正文段落之间出现一条细灰线；整段回答仍在同一个气泡内，`你问的是……` 仍按现有方式独立成首气泡。此前已经在聊天记录里的最新第十九章回答也一起按新样式渲染，不用重发或重新生成。
- 入口：`src/client/features/chat/flux-style.js` 加 `.md-chat-pane.md-flux .md-flux-msg.is-assistant .md-flux-copy > p + p { padding-top: 12px; border-top: 1px solid var(--flux-msg-rule); }`；只用既有 FLUX 主题 token（明暗主题各自取值）。无 DOM、React 状态、props、路由或存储变化；`client.js` 重建 3,180.2 KB，SHA-256 `0BC51B2FE96B5F5E2955D8985C7131184F54C9A975EF07AD127EF3FBBE982C70`。
- 验证：`node test/flux-chat.test.mjs` **26 checks**（新断言：同气泡相邻段灰线规则存在且使用 `--flux-msg-rule`）；`node test/client-build.test.mjs` **16**；`node --check client.js` exit 0；`node scripts/build-client.mjs --out client.js` 成功。未重启 DSH 真机、未做浏览器截图；旧消息随重新加载/重渲染生效。
- 风险：只在段落与段落相邻时加线；段间夹着独立公式块、列表或标题时不构成 `p + p`，不加线，本轮不扩样式。需重启/重新加载 DSH 后看真机；已存在消息若界面未重新渲染，刷新或重开该会话即可。
- CHANGELOG 草稿：答疑长答的段与段之间现在用一条细灰线隔开，仍在一个气泡里；已有的第 19 章回答也直接按新样式显示。

## T-20261221-H56 · 分栏 PDF 顶端召回/滚轮边界 + 笔记裸 LaTeX 与裸公式统一修复（待用户重启 DSH 手测）

- 用户可见：① 左右分栏（PDF + 笔记/PDF）下滑时，工具栏只收起一次并稳定保持，不再每约 400ms 反复展开/收起；标签行高度过渡不再短暂冒出纵向滚动条。② 分栏收起后，轻微滚轮上滑不再立刻展开，只有把正在滚动的那栏滚到顶端才召回（单栏仍保留滚轮上滑即时召回；顶部热区/DSH 标题栏/菜单仍随时召回）。③ 连续模式（含分栏）PDF 的滚轮到页首第一页顶/页尾最后一页底即停，不再滚进预留书写留白；用手形工具拖动页面仍可进入留白写字。④ 笔记中的整块 `\begin{aligned}` 裸公式、`n ln n`、`x^(-n)e^x`、`0!,1!`/`n！`、`ln(n!)`、定义原文里裸的 `f(x)`/`X`/`B` 等统一按 LaTeX/KaTeX 排版，已有公式、代码、URL 和保护文本不被改写。
- 入口：`src/client/app/chrome-autohide.js`（`splitHold`/`isSplitView`/`stageTopInset`/`stagesAwayNow`，`onWheel`/`onScroll`/`onInnerScroll`/`evaluate`）；`src/client/app/theme.js`（`.md-workspace-tabrow`、`.md-split-tabs` 的 `overflow-y:hidden`）；`src/client/features/reader/view.js`（连续 stage `wheel` 边界与导出 `clampContinuousWheelScroll`）；`src/host/html-render.js`（`wrapBareMathLines` 引用感知、`INNER_SCROLL_SCRIPT` 顶部向上轮意图）；`src/host/note-projection.js`（`wrapBareQaMath` 受保护扫描、`plainMathToTex`、`splitMathCommas`，接入 qa/guide-card 原文与字段/例子/结论）；`src/host/routes/artifacts.js` `HTML_RENDERER_VERSION 35→36`、`src/host/chapter-exercise-home.js` `CHAPTER_BANK_RENDERER_VERSION 14→15`；`client.js` 重建 3,185.4 KB，host-ui 重建。
- 原因：① 分栏 chrome 的 `away` 从补偿后的 `scrollTop` 重算；只轻微滚动的笔记 iframe 在折叠补偿时被夹回 0，380ms 后误判回顶展开，展开补偿又把它推回 >4 再收起；展开高度从 0 恢复时标签行 `overflow-x:auto` 隐含 `overflow-y:auto` 冒出纵向滚动条；父页拿不到已顶沙箱 iframe 的向上滚轮。② 连续 `ContinuousView` 把首尾 `md-reader-plane-pad` 当普通滚动内容，原生范围包含留白。③ callout 给每行加 `> `，`wrapBareMathLines` 只认裸行首→裸环境被逐行拆成带 `>`/`&` 的坏 KaTeX；`wrapBareQaMath` 只服务 qa、遇任意 `$` 整段跳过且未覆盖引用原文，判定遗漏 `n ln n`/阶乘，`^()` 直接塞进 TeX 被按单 token 上标解析。
- 契约与手册裁决：无新增/修改路由、locale、存储键、notebook/source schema 或公共包字段；新增的只是内部导出 `clampContinuousWheelScroll` 与测试。`HTML_RENDERER_VERSION`/`CHAPTER_BANK_RENDERER_VERSION` 仅缓存版本递增，旧产物/按节页自动失效重建；note-html 仍现场投影，不重写真实 notebook/source。**手册冲突裁决（用户 2026-12-21 回复“继续吧”）**：`docs/dev-manual/features/pdf-reading.md`、`settings-environment.md` 与 README 原写“向上滚即召回”，与用户要求左右分栏“上滑到顶才展开”冲突；按用户确认改为单栏保留即时上滑召回、分栏只有滚到逻辑顶才由滚轮召回，并同步实现、功能卡、README、common-bugs 与 CB-35/36/37。
- 验证：定向测试全 exit0：`node test/chrome-autohide.test.mjs`（97）、`continuous-wheel-bounds`（7，新增）、`qa-card-math`（36）、`html-render`（571）、`note-projection`（343）、`definition-guide-completeness`（18）、`note-html`（127）、`note-reader`（65）、`artifact-html`（130）、`chapter-exercise-bank`（33）、`chapter-exercise-route`（50）、`client-build`（16）、`client-modules`（9）、`zoom-gesture`（72）、`side-jump`（14）、`reader-continuous-scroll`（9）、`workspace-split`（361）、`hook-bindings`（33）、`arch-snapshot`（ok）、`check-routes`（ok）、`node --check` client.js/index.js/src/host/*.js/src/host/routes/*.js（exit0）；`node scripts/build-client.mjs --out client.js` 成功（3,185.4 KB）、`node scripts/build-host-ui.mjs` 成功。真实无头 Edge 夹具：`.dsh-scratch/probe-split-note-recall.mjs` 3/3（真实滚轮，右笔记轻微滚动后分栏折叠一次并稳定；小上滑不展开；滚到顶展开）、`probe-split-recall.mjs` 6/6（左 PDF 同样；展开 164 采样帧标签行纵向滚动条计数 0）、`probe-single-recall.mjs` 2/2（单栏下滑收起后小上滑仍即时召回）、`probe-wheel-bounds.mjs` 6/6（真实 42 页假文档：上滚停 936==topPad、下滚停 40370<原生 41306、手形真实拖动到 40570 进入底 pad、滚轮返回 40370）、既有 `h38b-autohide-verify` 3/3、`h38c-scrollbar-check` PASS。真实 c19 只读：最终投影 21.5KB → 607 个 `.katex`、47 个 `katex-display`、0 个 `katex-error`，实拍 `h56-note-qa.png`/`h56-note-aligned.png` 可见表格对齐公式、函数、阶乘与定义字母正常。**未跑全量、未调用真实模型/OCR、未重启真实 DSH 窗口、未做真机触控板手测。**
- 风险/未覆盖：需用户重启/重载 DSH 后手测真实分栏 PDF+笔记、连续上下滚、手形拖动及旧笔记页刷新；`HTML_RENDERER_VERSION=36`/`CHAPTER_BANK_RENDERER_VERSION=15` 让旧产物/按节页自动重建，不手删真实库缓存。滚轮边界只拦纵向滚轮，滚动条拖拽/键盘/程序滚动仍可到达 pad（H43 滚动条跟手不改）；真实 iframe 顶部向上滚轮依赖新版内嵌脚本，旧 iframe 缓存需版本重建；既有 c17/c18 旧数据中行内 `\tag` 的 1/7 条 KaTeX 错误非本轮引入，未扩范围修复；裸数学识别保守，英文散文孤立 `A/I` 可能被当变量。
- CHANGELOG 草稿：修复左右分栏 PDF 下滑时顶部工具栏反复收展、标签行过渡冒滚动条的问题，分栏收起后改为滚到顶端才召回；连续阅读的滚轮现在停在第一页/最后一页边界，不再滚进书写留白，手形工具拖动仍可到留白处。笔记里的成块对齐公式、函数、指数分组、阶乘和定义中的裸变量现在统一以 LaTeX 排版，已有公式、代码和链接保持原样。

## T-20261221-H57 · 损坏原生文字层提示 + 章节习题空态窄屏重叠修复（待用户重启 DSH 手测）

- 用户可见：① 像《概率论习题集》c07 这种 PDF 自带文字层读出成段乱码的章，不再被当作正常文本：笔记页明确说明「原生文字层已损坏」；章节习题不再误显示「本章暂无习题」或旧索引，而显示「原生文字层已损坏，本章习题暂时无法提取」和「准备笔记：建立前缀与 OCR」按钮，点击沿用既有准备页入口（不自动 OCR/不扣费）。空白扫描/低质量 OCR 仍显示对应 OCR 缺口提示。② 分栏窄窗下章节习题的空态/缺口卡回到正常排版流，不再压住统计或页脚；空态页脚不再让用户点击不存在的星系。原有公式/卡片/题库动作不变。
- 入口：`src/host/chapter-text.js` 新增 `BROKEN_CONTROLS`、导出 `textLayerDamagedOf`，`textQualityOf` 复用；`src/host/note-task.js::chooseNoteText` 对损坏层返回带具体原因的 `no-ocr`；`src/host/routes/notes.js` `/chapter-exercises` 在任意 `prepared.code==='no-ocr'` 时渲染缺口页，无 `ocrGateReport` 时用缓存文字区分原生损坏与空白扫描；`src/host/chapter-exercise-home.js::renderChapterExerciseHtml` 原生损坏提示/按钮与真实页脚；`src/host/chapter-exercise-home-assets.js` ≤860px `.cx-empty-state` 相对定位入流；`README.md` 与 notes/exercises/html-artifacts/scaffold-task/translation-ocr 功能卡、CB-07 当前版本同步。
- 原因：① 旧质量门只认 PUA，该真实章 `text.md` 的坏 ToUnicode 输出 C0/C1 控制符 5.84%+Latin-1 乱码却 PUA=0%，`quality` 仍 `ok`；且 c07 没有 OCR sidecar，`ocrGateReport` 返回 null，`/chapter-exercises` 只有 report 非空才拦 `no-ocr`，于是回退旧 source/index 并显示空态，不提示损坏。② ≤860px 时 `.cx-intro`/页脚已相对入流，但空态卡仍 absolute top:57%，604×680 短分栏下与 intro/stats/footer 重叠。
- 契约：无新增/修改路由、动作、事件、locale、存储键或数据 schema；正文文件不改写，识别/OCR 仍由显式按钮触发。`CHAPTER_BANK_RENDERER_VERSION 15→16` 让旧章节习题 HTML 缓存自动重建；`HTML_RENDERER_VERSION` 保持 36；本轮不改 `src/client/**`/不重建 `client.js`。质量门为内部导出增加 `textLayerDamagedOf`，`textQualityOf` 返回形状不变。手册卡与实现无冲突：`translation-ocr.md` 早已规定 `/chapter-exercises` 在 `no-ocr` 时不回退旧索引，本轮补齐无 sidecar 的漏口并记录新启发式。
- 验证：`node --check` 五个修改的 Host 源文件 exit 0；新增 `node test/native-text-quality-gate.test.mjs` **7/7**、`branch-brief` **94**、`chapter-exercise-ocr-gate` **4/4**、`chapter-exercise-bank` **35**、`chapter-exercise-route` **50**、`note-html` **127/127** 全 exit 0；`node scripts/build-host-ui.mjs` exit 0（151713/18804 bytes）；`readme_lint.py README.md` 0 error/0 warning、`node test/dev-manual.test.mjs` **10/10**、`node scripts/arch-snapshot.mjs`（routes=149/source modules/zh=en=1830/localStorage=54/endpoints=125）、`node scripts/check-routes.mjs`（35 files/37 context names）全 exit 0。真实 c07 只读：`textQualityOf=low`、`textLayerDamagedOf=true`、`readNotePreviewSource` 返回 409 `no-ocr` 并说明损坏，未写真实书库。同源旧 CSS 在无头 Edge 604×680 复现重叠（旧 `chapter.html` + before 实拍）；当前渲染器生成自然空态与损坏提示两页，604×680 各 12 项几何检查 PASS，截图 `.dsh-scratch/h57-chapter-empty-after-empty-604x680.png`、`.dsh-scratch/h57-chapter-empty-after-broken-604x680.png`。**未跑全量、未调用真实模型/OCR/翻译、未重启真实 DSH 窗口。**
- 风险/未覆盖：需用户重启/重载 DSH 加载新 Host 后手测 c07 的笔记与章节习题提示及按钮，并在真实分栏窗口确认布局；OCR 准备页跳转复用既有动作，本轮未实际发起 OCR。真实 c07 的损坏 `text.md`/旧 source/旧 HTML 仍在派生缓存，不手删、不改写原数据，由门控/版本自动失效。检测阈值仅认 PUA/控制符/替换符 >0.5%，没有明显标记的纯拉丁乱码可能漏检（不扩语言检测以免误伤英文书）；正常缓存控制符 ≤0.02% 留足余量。旧客户端内存里的笔记渲染缓存仍需重启/重开后更新。
- CHANGELOG 草稿：修复 PDF 自带文字层损坏时仍把乱码当正文、章节习题不提示还显示成「本章暂无习题」的问题；现在笔记与章节习题会明确说明原生文字层损坏，并给出准备与 OCR 的入口。分栏窄窗下的章节习题空态卡也不再与统计或页脚重叠。
