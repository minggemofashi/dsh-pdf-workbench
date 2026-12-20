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
