# 常见 bug 与防回归（全项目开发注意手册）

> 开工先读这一页；需要细节/代码/测试证据时点最右的“详情”。
> 覆盖整个项目历史（v0.14→当前未发布批次）；这里不是日志，只保留**你下次可能再犯的坑**。改完 bug 请更新本页一行并增改 `cases/` 事故卡。
> **手册矛盾必问（用户固化）**：后续开发/新需求/现有代码或验证结果与本手册树的任何记载有矛盾 → 先停，按 [README 的维护硬规则](README.md) 报“位置/原意/矛盾/选项”给用户，等裁决后才继续；不擅自改手册或按一边硬做。

## 开工前先看这 10 条

1. **旧功能不是背景。** 加新入口/新皮肤前，把旧页面每个动作、状态、写盘、主题、打印/导出、退出恢复都列出来；能复用旧渲染器/任务服务的不要另搭一套。
2. **按钮画出来不等于能用。** 至少走一遍：点击 → 父层识别 → Host 路由 → 写盘 → 重读页面；Host 返回真实 taskId 才算开始，不能只在前端改“正在生成…”。
3. **真实宿主比单测严格。** iframe 沙箱、DSH 桌面弹窗/工具授权、外层工具条、WebView 焦点都可能让独立页测试失效；补一句 `includes` 不叫测试。
4. **退出不打断；重进能接上；重跑要分清。** 运行中只重开过程窗，不重复启动；完成后「重新生成」要能替换旧结果；关窗≠取消。
5. **页面自己也要主题。** 自包含 HTML 的根 `<html>` 必须带 `data-theme`，明暗都要看计算色；共享 `.md-*` 不写死白/黑；反色是 auto/on/off 三态。
6. **改生成物/界面就查版本、构建、重启。** HTML/题库 renderer version 必须升；改 `src/client` 要 `build:client`；Host/客户端都需重启 DSH 才生效；不手删真实库缓存。
7. **先复现，再定位根因。** 写清数据来源（legacy 产物 / canonical / addon / HTML / PDF / 通用会话），不要凭截图猜；更不要把现象直接当需求（H11 整轮方向错的教训）。
8. **付费/外部副作用必须用户动作触发。** OCR、翻译、模型生成、上传、删除/改名、备份写盘：确认谁付费、是否可重复、旧数据是否保住；问 AI 只引用不等于发送；OCR/译文结果不要只留在可清缓存里。
9. **异步“暂缺”不是“已删除”。** `[]`/null/loading 不等于不存在；UI 与后台读到的数据类型/返回形状要对；书/章/题/页身份不能拿文件名/本地页码凑；旧数据只读兼容、不静默覆盖。
10. **写进手册才算记住。** 新 bug → 本页一行 + 一张事故卡 + 一个回归测试；新功能 → 一张功能卡；改完在手册里留“真实测了什么/没测什么”。

## 常见 bug 速查（CB-01…CB-39）

| 编号 | 用户会看到的症状 | 真正原因（一句话） | 以后必须怎么防 | 详情 |
| --- | --- | --- | --- | --- |
| CB-01 | 新做习题页/新星图，老按钮、步骤、写回陆续消失 | 只重画页面，没带成熟动作链，另建数据路径 | 新入口只导航；复用旧渲染器/动作；先填对齐表 | [详情](cases/CB-01-rebuild-loses-flow.md) |
| CB-02 | 点「请求按逻辑拆解」后变成“查看生成过程”，过程窗却不出 | canonical 按节页没写目标，旧脚本发空文件名；前端已乐观等待，Host 没收到任务 | 合法目标=legacy 文件名或 canonical section；验证真实 taskId/写回，不许空等待 | [详情](cases/CB-02-canonical-scaffold-no-target.md) |
| CB-03 | 已有拆解不能重新生成；查看/重跑分不清；切 tab 回来等待状态没了 | 已有内容早退、等待只服务空面板、重开与重生成没区分 | 已有面板给「重新生成」+`regenerate:true`；运行中只重开；任务在 Host、关闭只隐藏；测全生命周期 | [详情](cases/CB-03-regenerate-and-reopen-continuity.md) |
| CB-04 | 深色外壳里按节习题整屏发白 | 生成 HTML 没把 theme 写进 `<html data-theme>`，暗色 CSS 不命中 | 每个自包含页根属性写主题；明暗计算色+截图；升 renderer version | [详情](cases/CB-04-dark-theme-missing.md) |
| CB-05 | 导图放大阅读无反应、专注只换字，HTML/导图右边叠无用 PDF 工具条 | `target=_blank` 被 DSH 拦截；iframe 本已 100vh，fixed 没变化；PDF rail 没按舞台隐藏 | 在真实宿主规则下测；专注要有可见布局变化；放大走应用内 Fullscreen；非 PDF 舞台隐藏 PDF rail | [详情](cases/CB-05-embedded-controls-and-host-chrome.md) |
| CB-06 | 单测/字符串断言全过，实际 ReferenceError、点不中、点了没效果 | 只测源码含某字符串；hook 在错组件、遮挡层、未真浏览器/真 iframe | `panes-render`/client-modules/build + 真实指针+elementFromPoint+状态；独立 fixture 后仍要宿主重载手测 | [详情](cases/CB-06-static-tests-vs-real-host.md) |
| CB-07 | 代码改了用户仍看旧按钮/旧样式；HTML 缓存不变 | 生成物有 renderer 版本；client.js 需重建；Host/客户端在 DSH 进程内存里 | 改生成 HTML/CSS/JS 就升对应版本；改 client 跑 build；交付写“需重启 DSH”；不手删库缓存 | [详情](cases/CB-07-cache-versions-and-reload.md) |
| CB-08 | 连续滚动/真实输入才出问题，自动测试全绿 | 测试直接改 scrollTop/合成事件，绕过真实输入与竞态 | 用真实 wheel/touch/pointer；断言用户可见结果；用户接管后取消待重试；程序滚动不得回写页码 | [详情](cases/CB-08-input-races-and-scroll.md) |
| CB-09 | 改着改着需求跑偏；旧题名/星级丢了；点“问 AI”擅自生成；大回滚 | 没先稳定复现、把现象当方案、旧数据迁移不完整、外部副作用没“不调用”断言 | 先复现给证据；旧数据保留可信值/缺项占位；读题/AI 只引用不发模型；误判记录反证 | [详情](cases/CB-09-requirement-drift-and-data-migration.md) |
| CB-10 | 快速滚白页、缩放闪、分栏方向键无效、去会话回来退页 | 每页同时渲染抢帧；每格缩放都重栅格；快捷键/页码没按聚焦 pane 和统一样式状态 | 渲染单飞队列/缩放 settle；快捷键按聚焦 pane；页码单一写入+最新 ref 兜底；真实输入接管 | [详情](cases/CB-10-pdf-render-page-state.md) |
| CB-11 | 生成 PDF 冒出原章疑问；新建白纸先成功后报错；画到 A4 外看不到；改一样式丢另一样 | 疑问无文档键；回调引用未声明变量；白纸 viewBox 写死；样式多键存 | 文档键隔离原章/译文/生成 PDF；修真实变量/回调；白纸世界随视口；`ink-style` 单键字段级合并 | [详情](cases/CB-11-annotations-blanks-isolation.md) |
| CB-12 | 清缓存后重建报 no-cache；拆章重复付费；首次丢块缓存；裸 LaTeX 让分块崩 | 误删付费译文/块定位文件；缓存按本地页码；JSON 字符串反斜杠非法 | 付费缓存保留；页指纹+语言+模型+prompt+OCR+源块 hash 复用；只修非法转义；排版修订≠prompt 版本 | [详情](cases/CB-12-translation-cache-and-layout.md) |
| CB-13 | OCR 部分页却整章重传/重计费；清缓存/改名后再付费；旧前缀配新 PDF | 结果只存可清缓存；部分匹配路径退整章；缺页状态判 done；PDF 字节变更没校验 | OCR 结果内嵌 PDF+字节锚；只补缺页；失败可重试不二次计费；前缀追加校验；不完整不报完成 | [详情](cases/CB-13-ocr-prefix-and-billing.md) |
| CB-14 | 笔记生成卡旧状态/失败后草稿全丢、复盘自动跑/反思漂锚；H7 整页崩 | 任务状态≠内容成功；草稿不续；复盘在后台；existing reflection 被改 anchor；hook 放错组件 | `stagedCards`+`resumeFrom`；复盘点击才调用且只读；保留原反思锚；hook 放引用组件顶层并渲染测试 | [详情](cases/CB-14-note-generation-and-recovery.md) |
| CB-15 | 删前缀书误删同名书；整本/分片撞 id 崩；改名后批注/笔记/白纸消失或只回来一半 | 前缀模糊匹配、ID 分配不唯一、改名/迁移覆盖面列不全、旧格式无兼容 | 精确/边界+唯一才匹配；统一 ID 分配；改名/迁移逐域列表；旧数据只读兼容、未知≠删除 | [详情](cases/CB-15-book-identity-and-migrations.md) |
| CB-16 | 整机包“成功”却漏书库/通用附件；单库导出不能全恢复；`.lnk` 安全口径不一致 | 把 `{items,activeId}` 当数组；新数据域漏白名单；三套包边界被混；文档和实现冲突 | 真实 store 形状+往返测试；新数据域 checklist；用户明说不是完整备份；导入安全按不可信输入且补测 | [详情](cases/CB-16-library-import-backup-gaps.md) |
| CB-17 | 深色下感悟弹窗白；反色丢 auto；分栏滚/悬停后顶部不收起 | 主题 token 没限定作用域；两态覆盖 auto；自动隐藏没盯真实滚动容器/过期 hover | 只用 token/根 data-theme；反色三态；自动隐藏按真实容器/指针；删设置也清旧 prefs/seed | [详情](cases/CB-17-theme-dom-and-layout-scope.md) |
| CB-18 | 流式回答重挂闪动；去别处回来工作区被清空；通用工具报 lossless JSON/HTML 白屏；阅读工具对模型不可见 | pending/live/final key 不同；异步 `[]` 被当已删除；带 undefined 的 JSON/CSP 过严；DSH 工具授权/预设变了 | 稳定 turn key；暂缺≠删除；宿主 JSON 只放有值字段，同源 iframe 用 `frame-ancestors 'self'`；升级重同步 preset/授权 | [详情](cases/CB-18-chat-streaming-and-general-state.md) |
| CB-19 | 打开图库就自动生成/卡永久 generating；插错卡/删图后笔记还在；JSON 裸公式失败；H16 全屏权限加错 iframe | 打开≠生成；target/usedIn 不一致；payload 无校验修复；分不清两套 addon iframe，测试只搜整文件 | 打开只浏览；同一 target/实时 usedIn；JSON 修复+校验；权限按组件区域断言+渲染测试+正确属性夹具，再真机 | [详情](cases/CB-19-math-figure-data-and-jobs.md) |
| CB-20 | 重启后 HTML 倒回旧版本；新版 DSH 工具消失；发布资产不一致；旧文档/测试数过期 | 多份版本/缓存/构建真相；DSH 外部契约会漂；发布手工步骤多；假绿/抄旧基线 | 分层验证+重启；升级重同步 preset/真实宿主冒烟；版本/资产回读；文档注基线（当前 2.1.1+H19/H20 未发布） | [详情](cases/CB-20-release-build-contract-drift.md) |
| CB-21 | 新版聚焦图谱/轨道图里左侧概念目录没法收起，滚轮上下/Shift 左右/Ctrl 局部放大都没有反应 | studio 接管画布只做了整板 fit，核心滚轮/缩放/键盘都被 `studio.active()` 提前跳过；目录只有固定三栏没有折叠状态；旧测试只验 legacy 路径 | 新渲染层必须接平移缩放状态与真实事件；按指针锚缩放；目录折叠给按钮/aria/重排；真滚轮+真键盘测试覆盖 studio active | [详情](cases/CB-21-mindmap-studio-canvas-controls.md) |
| CB-22 | canonical「章节习题」按节页点「导出 PDF」提示导出失败 | 保留 tab 名 `__textbook-exercises__` 被当产物文件名；Host 只认 `.md/.markdown/.html`，400 `bad-name` | 导出消息/请求带 canonical 节身份；Host 读 `index.json` 生成静态打印页；两套 renderer 同步升版 | [详情](cases/CB-22-canonical-exercise-export-name.md) |
| CB-23 | 分栏 PDF 面板连续滚动到第 4 页，页码仍显示 1 / 22 | `SidePdfView` 的滚动上报 effect 只依赖 `phase`；stage 要等 `doc`+`baseWidth` 才挂载，首次 ready 拿到 null 退出后不再订阅 | 滚动上报监听要在滚动容器真正挂载后重跑（`doc/baseWidth` 就绪依赖）；用真实分栏 pane + 真实滚轮验证，别只测主阅读器 | [详情](cases/CB-23-side-pane-continuous-scroll-stage.md) |
| CB-24 | 通用会话停在问题 HTML 文档/附件 PDF/附件库时，点原生 DSH 左侧会话再回 PDF 阅读被重置回聊天首页 | `GeneralChat` 的文档/PDF 页签/附件面板是组件局部 state；主槽位切到原生 conversation 时整棵卸载，回来 `useState` 归零 | 页面级按 sessionId 内存记住「最后停留界面」（文档+题锚点+PDF 页签+附件面板）；无目标重开恢复、搜索定向覆盖；用卸载/重挂夹具验证 | [详情](cases/CB-24-general-chat-view-lost-on-sidebar-switch.md) |
| CB-25 | 章节习题/笔记里「习题一」没加载：OCR 对真实有内容的页返回空文本 `finish:'stop'`，覆盖率 91% 仍当质量合格 | 质量门 `coverage≥0.8 && needsReview空`；`finish !== 'stop'` 的待复核列表不含空文本页，0 页内容被静默丢掉 | 空文本且未 flagged 的页用低分辨率页墨迹检查（页身暗像素 ≥1%）；有墨迹→并入 needsReview；写入/读取/补丁都审、缓存回写；纯白/页眉页不误报 | [详情](cases/CB-25-ocr-empty-page-ink-audit.md) |
| CB-26 | 补 OCR 成功后点「生成本节」报 `need-prefix`「本章还没有共享前缀」，像前缀消失了 | 共享前缀没被删；OCR 追加包后 `sessions.json` 的 PDF mtime 比实际早 132ms，stale 检查只认精确 mtime 或旧前缀 size===anchor，导致 post-append size 被拒 | stale 检查在 verified OCR anchor 通过时接受 `known.size===pdf.size`（mtime 漂移）；修真实 manifest mtime，旧 base 复用不重建 | [详情](cases/CB-26-shared-prefix-stale-after-ocr-append.md) |
| CB-27 | 补卡任务第一步只有 `cua_run_code` 没有 `pdf_text`，模型 96 次用 cua 找 Python 并弹 danger-full-access；习题/普通分支首步也没 PDF 工具，53 步烧到 5.9M token（97% cache） | `chapterCached` 负缓存 60s；agent/created 在 pending 绑定前缓存 null，之后工具刷新仍命中 null，直到 60s TTL 过期工具才出现；CUA 的 cua_run_code 在子作用域注册，restrict allow 未滤掉 | H34 只修 note-task 自建 pending；H47 在公共 `/pending` put/remove 路由也 `forgetChapter` + await `toolVisibilityChanged` 再响应；prompt 禁 cua；按钮/文案调整 | [详情](cases/CB-27-note-task-tools-hidden-and-stray-cua.md) |
| CB-28 | 点「轨道图」后 c17 是左侧六线定稿、别的章却成旧画布盒子，按钮仍高亮「轨道图」 | `railLayoutMatches` 只认 c17 35 节点；其他 doc 失败后静默走 legacy；通用标签又把不同区同 gap 分组合并，全部叠到第一区顶部 | `railLayoutFor` 对非空 doc 自动打包列/动态高；curated c17 保留；分组键加 row.top；修 `.y` 坐标；见 H35 | [详情](cases/CB-28-rail-style-c17-only-fallback.md) |
| CB-29 | c06 章节习题缺「习题6.1」、把「习题6.3」叫「习题四」还少一题；补页后又把6.1并进6.2；重启后只剩2组没有习题一 | OCR空页已被质量门标 flagged，但习题页回退旧索引且无提示；行内公式星号深标题/前导星号小题/同页重复页眉让习题块归属错；`stores/source.js sanitizeTheorem` 又丢弃 `exr.sectionId`，重启读盘后 6.1 并回 6.2 | 习题页与笔记共用 OCR 质量门并给缺页补识别入口与刷新；parser v10 按印刷题号绑定分节、兼容 `$^{*}$` 深标题、`*5.`、同页重复页眉；source store 保留可选 `sectionId`；重启往返测试 + 真实 c06 3组21题验证；H37/H42 | [详情](cases/CB-29-ocr-exercise-groups-and-stale-index.md) |
| CB-30 | 拖 PDF 滚动条时顶部工具栏反复收展、PDF 位置变；缩放后页码变；切回习题不到原处、下滑被弹回；只透明不折叠留大块空白带；滚动条滑块乱飘不跟手 | 自动收起把工具栏 `height:0/row-gap:0` 使 PDF/习题 iframe 变高变矮、滚动钳制被误读；缩放生效时 `scrollToPage(reader.page)` 用了被重排上报改过的页（分栏 `SidePdfView` 直接改页高更明显 37→31）；恢复滚动只套用一次；H40 逐帧补偿又和滚动条拖拽抢 `scrollTop` | 恢复高度折叠动画；只在最近 300ms 有真实 wheel/touch 时把 scroll 当折叠意图，滚动条拖拽/程序滚动只记位置不改 chrome；若折叠则在过渡逐帧补偿 stage/iframe `scrollTop` 并屏蔽补偿反馈；单栏手势与分栏 `zoomTo/Fit/autoFit/follow` 先抓顶页滚回；iframe restore-scroll 延迟重试；H38–H43 | [详情](cases/CB-30-autohide-layout-zoom-anchor-and-scroll-restore.md) |
| CB-31 | 习题 5.6 第 5 题公式整块显示成红色原始 `\begin{cases}…\end{cases}`，没有排版出公式 | OCR/复制丢失多行公式的 `$$`，`wrapBareMathLines` 只修单行裸公式；多行裸环境原样进 Markdown | 渲染前将成对裸 `\begin{env}…\end{env}` 多行块整块包进 `$$`（仅无 `$`/反引号/CJK 的公式块）；升 `HTML_RENDERER_VERSION 32`/`CHAPTER_BANK_RENDERER_VERSION 13`，真实 c05 页重建验证；见 H41 | [详情](cases/CB-31-bare-multiline-latex-environment.md) |
| CB-32 | 收起/展开 DSH 原生侧边栏时 PDF 页「抖动」：旧尺寸停住后放大；闪回 scale 1；文字闪白；中段上下回弹；页首仍上下闪；中后段页整页上下闪；主栏好后右侧分栏 PDF 仍上下闪 | 主栏 H44–H49（anchorTop 跳过→上方页/ghost 在 settle 重排；`applyPageZoom allPages`、ghost minHeight、两段 scale）已好；用户澄清真正坏的是**分栏 SidePdfView**：auto-fit 仍每帧 ResizeObserver `setStageWidth`→`renderScale`→`scrollToPage` 页顶；接入主栏预览后又发现 settle 的 pageHeight 更新使 ContinuousView `padTop` effect 追加 raw delta（实测 scrollTop 937→1869，anchor drift466px），rAF 不补也仍有画出的跳帧 | H50：SidePdfView autoFit 暂停 stageWidth 帧提交，复用 `PdfViewer` `fitMode` 预览；settle 后 `refitSide` 一次提交 `stageWidth+sideFitCommit`，以 `{page,fraction,reference}` 精确锚点 immediate+rAF+80/240/600/1000ms 恢复并清旧 jumpTimers；`view.js` 新增可选 `fitPadAnchor`：padTop 变化用同一精确锚点替代 raw delta（仅 Side 传，主栏不变）；普通手动 zoom 仍走原 `captureSideZoomAnchor`；见 H44–H50 | [详情](cases/CB-32-sidebar-fit-width-jitter.md) |
| CB-33 | 根据附件 homework13 让 AI 解答出的「第十九章 习题十三 解答」重新打开仍是旧版 handout 长文（大标题/题干证明横条/无星图）；H51 只读星图后又缺三种拆解和问 AI | `product/习题十三 解答.md` 没有 `.addresses.json`，stem 的习题十三不在 c19 canonical 两组中，`headingAnchors=[]`；`renderArtifactHtml` 的 `isBank` 只认全 `thm-exr` 地址 → 落到 `renderMarkdownHtml` 旧 handout。H51 的 `hw-N` 只是展示序号，不能当 canonical 写回地址 | H51→H52：无地址但每节 `stmt`+`prf` 完整的作业解答走习题星图/单题壳；H52 用归一化题干 SHA-256 前 16 位生成稳定 `hw-…` 本地地址（同文重复序号区分），拆解写独立 `<stem>.homework.json`（同 address+mode 覆盖）并带可选 `homework:true` 走 `/exercise-scaffold-task` 作业分支；`readOnly` 默认语义保留，作业页用 `capabilities` 补回三种拆解与问 AI（只引用、不调用模型），生成解答/在笔记中查看仍隐藏；不碰 canonical index/地址表/旧 `.scaffold.json`；`HTML_RENDERER_VERSION 34→35`，canonical 仍 14；H44–H50 PDF 不动 | [详情](cases/CB-33-homework-answer-old-handout-style.md) |
| CB-34 | 整组章节习题读不到：卓里奇 c19 §2 十七题缺失、概率论第六章练习题索引为 0 | OCR 把习题抬头写成粗体+字间空格（`**习 题**`）或写成「练习题」；旧逻辑在去装饰之前规范化「习 题」、且只认「习题」，exerciseMode 从未打开 | 先 `stripDecoration` 再折叠「习 题」并去尾部强调符，接受「练习题」；parser v10→11 自动重建；真实 c19 8→25（8+17）、概率论 c06 0→16（6/5/5）；单测 164 | [详情](cases/CB-34-ocr-exercise-heading-variants.md) |
| CB-35 | 分栏 PDF 下滑时工具栏每约 400ms 反复收展；轻微上滑就展开；标签行收展过渡冒出纵向滚动条 | 分栏一侧只滚了一小段（如右笔记 iframe），折叠补偿把它的 `scrollTop` 夹到 0，稳定窗结束后 `away=false` 误判回顶→展开，展开补偿又把它推到 >4→再收起；父页拿不到已顶 iframe 的向上滚轮；标签行 `overflow-x:auto` 让另一轴也 auto | 分栏 latch 后 `splitHold` 保持收起，只有该栏真实滚轮上滑到逻辑顶部（连续模式扣掉页首 pad）才清 latch；iframe 已顶向上滚轮上报召回意图；标签行 `overflow-y:hidden`；单栏滚轮上滑即时召回保留 | [详情](cases/CB-35-split-autohide-near-top-oscillation.md) |
| CB-36 | 连续模式滚轮一路滚进页首/页尾预留的书写空白，无法停在真实第一页/最后一页边界 | `.md-reader-continuous` 把上下 `.md-reader-plane-pad` 当普通滚动内容，原生滚动范围包含全部 pad；chrome 逻辑顶也用原始 `scrollTop` | `PdfViewer` 仅连续模式拦越界纵向滚轮，夹在 `topPad` 与 `scrollHeight-bottomPad-clientHeight`；手形拖动直接写 `scrollTop` 仍进 pad；chrome 扣 `stageTopInset`；见 H56 | [详情](cases/CB-36-continuous-wheel-writing-pad-bounds.md) |
| CB-37 | 笔记里 `\begin{aligned}` 整块变成带 `>` 的原始红字 TeX；`n ln n`、`x^(-n)e^x`、`0!,1!,2!`、定义里的 `f(x)/X/B` 不按数学排版 | callout 每行前缀 `> `，`wrapBareMathLines` 只认裸行首→环境被拆且 `>`/`&` 进 KaTeX；`wrapBareQaMath` 只用于 qa、遇任意 `$` 跳过、漏函数并写/阶乘且直接塞 `^()` | 行首去引用后整块包 `$$`；投影层受保护扫描已有数学/代码/URL，裸环境留给渲染器；已知函数→`\ln` 等、`^()`→`^{…}`、阶乘/全角感叹号保留、列表逐个包；升 renderer 36 / chapter bank 15；真实 c19 0 错误 | [详情](cases/CB-37-note-bare-latex-and-plain-math.md) |
| CB-38 | c07 原生文字层读出整段乱码却被当正常文本，笔记/章节习题不提示，习题页只显示「本章暂无习题」；分栏窄窗下该空态卡与统计/页脚文字重叠 | 质量门只认 PUA，该 PDF 的坏 ToUnicode 输出 C0/C1 控制符+Latin-1 乱码（实测控制符 5.84%）；`/chapter-exercises` 只有 `ocrGateReport` 非空才拦 `no-ocr`，无 OCR sidecar 的损坏章走旧索引/空索引；≤860px `.cx-intro` 已进文档流但 `.cx-empty-state` 仍 absolute top:57%，短分栏视口压住 intro/stats/footer | 质量门把控制符/U+FFFD >0.5% 判破损（正常缓存 ≤0.02%）；只要 `prepared.code==='no-ocr'` 必渲染缺口页，无 report 按缓存文字区分原生损坏/空白扫描并给准备入口，不自动 OCR；≤860px 空态卡回到文档流且空态页脚不再提示点星系；`CHAPTER_BANK_RENDERER_VERSION 16`；定向 94/35/50/127 与 604×680 实拍 | [详情](cases/CB-38-damaged-native-text-and-empty-chapter-layout.md) |
| CB-39 | 同时点多个题组「生成解答」后只剩两个「奋笔疾书」状态行，等了近 3 分钟没答案；第一问长时间翻旧源码，第二问一直没开始 | Host 在 `/base-session` 建好 agent 并立即可见，但等 workspace attach 完才回 HTTP，浏览器随后才 `/pending`，避不开 `chapterCached` 60s 否定缓存；求解路径只在 `exerciseRows>0` 调 `prefix.create` 且没传 `fresh`/不等待 busy，实际复用了当前/刚建的同一分支，第二问被 `session.prompt(...,'queue')` 排成 `next-turn` | `ensureBranchSession` 在 `agents.create` 前 `pending.put(sessionId,{title,bookId,code,mode})`（create 失败移除）；每次求解用 `exerciseActNeedsFreshSession` 判当前会话是否已有历史/在途请求，`prefix.create(...,{fresh:true,wait:true})` 串行新建独立分支，`createChatSession` fresh 至少编号续2；离开正在跑的题解会话由 background retain 在完成时写回 fence；`branch-pending-binding` 6、`exercise-parallel-sessions` 17 | [详情](cases/CB-39-parallel-exercise-solves-and-missing-first-tools.md) |
| CB-40 | 《概率论习题集》c07 章节习题仍是旧的 4 组 19 题，缺 7.4「独立非同分布序列」6 题和 7.6「第七章复习题」13 题；旧缓存只统计到习题一/二/三/五 | `buildLines` 把出现在页顶的通用 `练习题` 当运行页眉：同页 7.4/7.5 各有一行，前一行在 `repeatsBelow` 被删；跨页重复也命中 `repeated`。7.6 的节标题自带「复习题」且后面直接列题，没有独立抬头，`startSection` 清了 `exerciseMode`，13 行编号正文全丢。带 `§` 的下一节页眉在旧缓存里还会抢走上一节溢出的练习题 | 页眉检测排除 `compactExerciseLabel` 规范化的习题集合抬头，接受常见带名/空格粗体变体；`startSection` 对习题集合标题直接开块；`sameNumberedSectionHeading` 只把同页下方有真实编号标题的页顶副本当噪声；`PARSER_VERSION 12`。独立测试卷/习题课不自动抽题。`chapter-source` 171、真实 37 份 OCR 对照仅 5 份《概率论》章节改善（c07 6组38、c05 21、c01 25、c02/c03 纠正归属），见 [CB-40](cases/CB-40-exercise-heading-noise-and-review-sections.md) |

| CB-41 | 拆章预检反复说 PyMuPDF 没装，过一阵/更新 DSH 又出现；还让把整个来源父目录加入工作区，明明只拆当前书库 | 拆书 `py.cmd` 写死 DSH 升级会替换的内置 Python，PyMuPDF 被清掉；发布包又不带 wrapper。doctor 把只读来源 `书库\` 当可写点，并把「（链接）」/错误文字粘到真实路径后，复制即无效 | 拆书工具包每次安装按用户生成 wrapper，优先 `%LOCALAPPDATA%\dsh-pdf-workbench\python` 持久工具包；doctor 只探当前库 `分片/整本/缓存`，不探 `书库` 写，真实路径与 `linked/via/error` 分字段；只加 `分片` 链接的真实目标，别加整个来源父目录。`split-toolkit` 10、真实 doctor exit0。见 [CB-41](cases/CB-41-split-doctor-runtime-and-workspace-scope.md) |

## 每次改动的固定动作

1. **读两入口**（本页 + [功能实现路径](feature-paths.md)），再翻 `docs/changes/next.md` 顶部当前口径与 `docs/todo.md`；要理解旧方案是否退役看 [项目演变](history/evolution.md)。
2. **写清数据来源/身份**（legacy 产物 / canonical / 通用会话 / addon / HTML / PDF；书 id/章 code/页指纹/题地址），去对应功能卡和 [功能对齐清单](workflows/feature-parity-checklist.md) 填表。
3. **最小改根因**，不要顺手改无关界面；受保护契约/超过 2 个文件先计划等确认；发现范围外问题先记录，不偷偷顺手修。
4. **三级验证**：相关单测 → 构建/守门 → 真浏览器（含 iframe 沙箱/真实点击）；最后注明哪些只能在重启 DSH 后手测。
5. **收尾**：更新事故卡与功能卡；更新 `docs/changes/next.md`（详细证据）、`docs/todo.md`；跑全量；只本地提交，发布等用户指令。

## 维护规则

- 新 bug 出现：在本页速查表加一行（缺的 CB 编号递增），新建/更新 `cases/CB-xx-....md`；**先有测试再有“已修”**；入口只留症状/根因一句话/防回归/链接。
- 已修但未真机重载的，在事故卡标“待用户重启手测”，不要把 fixture 写成真机通过。
- 长代码、测试名、commit 和证据都放事故卡；入口不写日期流水账。功能变化同步 `features/` 功能卡，历史退役/撤回同步 `history/evolution.md`。
- 历史开发记录在 `docs/changes/next.md`、`docs/changes/v*.md`、`docs/todo.md`、`docs/decisions.md`；它们不是本手册，只当证据库。其它历史文档与源码冲突先核实；但**手册记载与后续开发/源码/测试/新需求有矛盾时**，按顶部硬规则先问用户，不自行改手册或选边实现。
