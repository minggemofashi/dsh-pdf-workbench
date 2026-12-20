# 常见 bug 与防回归（开发注意手册）

> 开工先读这一页；需要细节/代码/测试证据时点最右的“详情”。
> 这里不是日志：只保留**你下次可能再犯的坑**。改完 bug 请更新本页一行并增改 `cases/` 事故卡。

## 开工前先看这 8 条

1. **旧功能不是背景。** 加新入口/新皮肤前，把旧页面每个动作、状态、写盘、主题、打印/导出都列出来；能复用旧渲染器的不要另搭一套。
2. **按钮画出来不等于能用。** 至少走一遍：点击 → 父层识别 → Host 路由 → 写盘 → 重读页面。只在 JS 里改“正在生成…”不算完成。
3. **真实宿主比单测严格。** iframe 沙箱、DSH 桌面弹窗策略、外层工具条、WebView 焦点都可能让“独立 HTML 测试”失效。
4. **退出不打断；重进能接上；重跑要分清。** 运行中只重开过程窗，不重复启动；完成后「重新生成」要能替换旧结果。
5. **页面自己也要主题。** 自包含 HTML 的 `<html>` 必须带 `data-theme`，明暗都要看计算色和截图；缓存版本随手升。
6. **改生成物/缓存入口，就查版本号和构建。** 旧 HTML 有 renderer version；浏览器端要 `build:client`；Host 要重启 DSH。
7. **先复现，再改。** 用户说“坏了”先确定是哪条数据来源、哪个按钮、哪个任务；不要把现象直接当需求（比如把“点不进去”当成“要按节改范围”）。
8. **写进手册才算记住。** 新 bug → 本页一行 + 一张事故卡 + 一个回归测试；新功能 → 一张功能卡。聊天里的结论不算。

## 常见 bug 速查

| 编号 | 用户看到的症状 | 真正原因（一句话） | 以后必须怎么防 | 详情 |
| --- | --- | --- | --- | --- |
| CB-01 | 新做一个习题页/新星图，老页面的按钮、步骤、写回陆续消失；用户问“有现成的为什么不用？” | 只重画了页面，没有把成熟页面的动作链带过来，还另建一套数据路径 | 新入口只做导航；按节/单题复用成熟题库渲染器；先填功能对齐表 | [详情](cases/CB-01-rebuild-loses-flow.md) |
| CB-02 | 点「请求按逻辑拆解」后变成“正在生成…/查看生成过程”，但过程窗不出来；离开后像被打断 | canonical 生成的按节页没给写目标，旧脚本发空文件名；前端先乐观进入等待，Host 从未启动任务 | 请求动作必须有真实 `taskId` 返回；合法目标 = legacy 文件名或 canonical section；不许空目标空等待 | [详情](cases/CB-02-canonical-scaffold-no-target.md) |
| CB-03 | 已有的同逻辑/按逻辑不能重新生成；点查看/重跑弄不清是重开还是重新扣费；切 tab 回来等待状态没了 | 旧脚本遇到已有内容就早退；等待态只服务空面板；没有区分“运行中重开”与“完成后重跑” | 已有面板加「重新生成」并带 `regenerate:true`；同目标运行中只重开；任务放 Host，关闭对话框只隐藏；测完整生命周期 | [详情](cases/CB-03-regenerate-and-reopen-continuity.md) |
| CB-04 | 深色外壳里章节按节星图/单题页整屏发白，像没适配深色 | 生成 HTML 时传了 theme，但旧题库渲染器没把 `data-theme` 写到 `<html>`，已有暗色 CSS 全不命中 | 每个 iframe 自包含页面根节点写 `data-theme`；明暗都查 computed color + 截图；升 renderer version 让缓存重建 | [详情](cases/CB-04-dark-theme-missing.md) |
| CB-05 | 思维导图「放大阅读」点了没反应；「专注」只换了按钮字；HTML/导图右边总叠着用不了的 PDF 工具条 | `target=_blank` 被 DSH 桌面拦截/转外部浏览器；iframe 本来 100vh，`position:fixed` 无视觉变化；PDF rail 没按舞台隐藏 | 在真实宿主规则下测按钮；专注要有可见布局变化；放大走应用内 Fullscreen（iframe 允许）；HTML/addon/blank 舞台隐藏 PDF rail | [详情](cases/CB-05-embedded-controls-and-host-chrome.md) |
| CB-06 | 全部单测/字符串断言都过了，实际页面却 ReferenceError、点按钮不中、点了没效果 | 只测了源码里有没有某字符串；hook 放错组件、覆盖层挡住点击、没跑真实浏览器/真实 iframe | 跑 panes-render/client-modules/build；用真实指针点击并检查 `elementFromPoint` 和结果；独立 fixture 之后必须在宿主重载后手测 | [详情](cases/CB-06-static-tests-vs-real-host.md) |
| CB-07 | 代码看起来改好了，用户仍看到旧按钮/旧样式/旧逻辑，或改了 HTML 缓存一直不变 | 生成物有渲染器缓存版本；client.js 需要重建；Host 模块在 DSH 进程内存里，没重启不生效 | 改生成 HTML/CSS/JS 就升对应 renderer version，改 client 跑 build；把“需重启 DSH”写进交付；不手删真实库缓存 | [详情](cases/CB-07-cache-versions-and-reload.md) |
| CB-08 | 连续模式/滚动/手势在真实鼠标或触屏下才出问题，旧自动测试全绿 | 测试直接改 `scrollTop` 或绕过真实输入/时序，掩盖了重试定时器和状态竞态 | 交互用真实 wheel/touch/pointer；断言用户可见结果与事件时序；程序性滚动/回填不得误报页码 | [详情](cases/CB-08-input-races-and-scroll.md) |
| CB-09 | 改着改着需求跑偏；旧作业题名/星级丢了；点“问 AI”却擅自开始生成；整轮回滚 | 没先稳定复现；把用户描述的现象当成方案；旧数据迁移不完整；外部副作用没有“不调用”断言 | 先复现给证据；旧数据保留可信值、缺项诚实占位；读题/AI 类动作测试“不入队、不发模型”；不编造 | [详情](cases/CB-09-requirement-drift-and-data-migration.md) |

## 每次改动的固定动作

1. **读两入口**（本页 + [功能实现路径](feature-paths.md)），再翻 `docs/changes/next.md` 顶部当前口径与 `docs/todo.md`。
2. **写清数据来源**（legacy 产物 / canonical / addon / HTML / PDF），去对应功能卡和 [功能对齐清单](workflows/feature-parity-checklist.md) 填表。
3. **最小改根因**，不要顺手改无关界面；受保护契约/超过 2 个文件先计划等确认。
4. **三级验证**：相关单测 → 构建/守门 → 真浏览器（含 iframe 沙箱/真实点击）；最后注明哪些只能在重启 DSH 后手测。
5. **收尾**：更新事故卡与功能卡；更新 `docs/changes/next.md`（详细证据）、`docs/todo.md`；跑全量；只本地提交，发布等用户指令。

## 维护规则

- 新 bug 出现：在本页速查表加一行（缺的 CB 编号递增），新建/更新 `cases/CB-xx-....md`；**先有测试再有“已修”**。
- 已修但未真机重载的，在事故卡标“待用户重启手测”，不要把 fixture 写成真机通过。
- 入口只留症状/根因一句话/防回归/链接；长代码、测试名、commit 和证据都放事故卡。入口不写日期流水账。
- 历史开发记录在 `docs/changes/next.md`、`docs/todo.md`、`docs/decisions.md`；它们不是本手册，只当证据库。
