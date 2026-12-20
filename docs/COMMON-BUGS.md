# 开发注意手册 · 常见 Bug 与防回归

> 开工前先读本文和 [FEATURE-PATHS.md](FEATURE-PATHS.md)，再看 `docs/changes/next.md` 顶部的“当前口径”和 `docs/todo.md`。
>
> 这两份手册只记可复用的判断与验证方法；某次改动的细节、证据、未覆盖仍写进 `docs/changes/next.md`。
> 本文由 programmer 维护：**修完一个会重复出现的 bug，必须补一条“现场 → 根因 → 防回归”**，不要只把结论留在聊天里。

## 1. 十条硬规则

1. **已有成熟流程优先复用，不另搭一套。** 新入口、新皮肤、新审计都不能顺手重写旧页面的数据流、渲染器或动作。
2. **先列功能对齐表，再动代码。** 老页面有的每个动作、状态、提示、打印/导出、主题、读写落点，逐项写“现状 → 目标 → 验证方式”。
3. **按钮画出来 ≠ 功能完成。** 必须跑通 `点击 → postMessage → 父层 gate → Host 路由 → 写盘 → 缓存失效 → 重读/重绘`。
4. **只改样式就不碰 DOM/状态。** 改行为就写清回退与影响面；两者不要在同一轮混做。
5. **测试必须走真实链路。** 至少一个真浏览器（含真实 iframe sandbox / 真实宿主约束）的点击、等待、计算样式和落盘断言；纯字符串 `includes` 不能当验收。
6. **静态 HTML 测过不等于 DSH 里能用。** 宿主可能有窗口拦截、覆盖层、全局样式、权限策略；必须在宿主外壳内验证。
7. **生成物变了就升它的缓存版本。** 改 exercise bank / generated HTML / CSS / client JS，就查对应 renderer version；数据变了则靠内容 hash，不要清真实书库。
8. **退出不取消任务；重进能接上。** Host 持有的任务和 UI 面板分离；关闭对话框只隐藏，重进应恢复同一 taskId，双击不重复扣费。
9. **同一功能只有一个事实源。** 一个动作只走一条写链；旧的兼容路径要有明确边界和回归测试，不能悄悄被新入口覆盖或遗忘。
10. **真机未重载就如实说未覆盖。** 客户端改动要 `build:client`，Host 改动要重启 DSH 才加载；不要拿源码测试冒充运行中 DSH 已生效。

## 2. 高频事故清单

| 编号 | 真实现场（可回查） | 根因 | 现在必须做的检查 |
| --- | --- | --- | --- |
| CB-01 | 2026-12-19 章习题重搭 `tb-section` 星图，用户指出为什么不用现成的；H3 用回成熟旧题库渲染器 | 把“加章级总览入口”扩大成重写已有按节页面，旧页面的路径、按钮和交互没有逐项带过来 | 新入口只做导航或包一层；按节页面继续走 `renderExerciseBankHtml` / `exercise-bank-assets.js`。先列功能对齐表再写 |
| CB-02 | 2026-12-20 canonical 按节页的「请求按逻辑拆解」只变成“正在生成…/查看生成过程”，没有任务；查看过程无反应、离开即“断” | canonical 生成的页面 `pageStem:''`，老脚本只发 `link:''`；父层 `artifactScaffoldName('')` 直接报“没有可写入的文件名”，Host 根本没收到 start；页面却在本地乐观改成等待态 | 页面生成的数据里必须有可写目标（legacy: `pageStem`；canonical: `canonicalSectionId`）。每个请求动作必须验证 Host 真收到 start 并返回 taskId；无目标的等待态不允许出现 |
| CB-03 | 同逻辑/按逻辑已生成后没有「重新生成」；重做又变成重新请求或重复计费 | 旧脚手架只有“空面板请求”按钮，没有“已有内容重跑”的动作；把“查看过程”和“重新生成”都做成同一个 act，无法区分 | 已有条目要有「重新生成」；act 带 `regenerate:true` 与新 `section`；同目标同模式且正在跑时只重开对话框，不重复启动。覆盖：首次请求 → 关对话框 → 再点查看 → 完成后重开页面 → 重新生成 → 再次完成并落盘 |
| CB-04 | H14 深色外壳里章节按节星图整屏浅色 | 生成按节 HTML 时传了 `theme`，但旧 bank 渲染器忽略它，`<html>` 没写 `data-theme`；已有暗色 CSS 全部不命中 | 每个自包含 iframe 页面都要在 HTML 根节点写 `data-theme="light|dark"`。在明/暗下检查 computed color（body、标题、accent）并人工看截图；链接保留当前主题参数；升 renderer version 让旧缓存失效 |
| CB-05 | H13 之后“放大阅读”点了无反应、专注只换字、思维导图/HTML 上总叠着用不了的右侧 PDF 工具条 | ① `target=_blank` 在 DSH 桌面被 `setWindowOpenHandler` 拦截/转交外部浏览器，不能当应用内放大；② `.mm-app.is-focus` 只是 `position:fixed`，iframe 里本来就 100vh，没有视觉变化；③ `.md-rail-wrap` 仍叠在非 PDF 舞台上 | 在真实宿主约束下测：`放大阅读` 在应用内进 Fullscreen API（iframe `allowFullscreen` + `allow="…; fullscreen *"`），Esc/按钮能退；`专注` 要隐藏顶栏+给明显退出钮；HTML/addon/blank 舞台根部加 data 属性并隐藏 PDF rail/tab |
| CB-06 | H7 准备页改完出现 `ReferenceError: notePrefix is not defined`，之前全量静态测试通过 | 把 hook 声明塞进错误的组件作用域，测试只读字符串不做模块执行 | 动了组件/hook 作用域就跑 `test/panes-render.test.mjs`、`client-modules`、`build:client`；在真实浏览器里打开该页，不能只看 `includes` |
| CB-07 | H2/H3 `⊛` 点不动，按钮看得见 | `.cx-page` 大层和 `H1` 行盒盖住链接；单测只查 href | 用真实指针 `Input.dispatchMouseEvent` 点击；先 `elementFromPoint` 确认命中目标；涉及绝对定位/透明层/大标题的都要点 |
| CB-08 | H1 旧题库 HTML 已升级，按钮仍不出现；H14 分节 HTML 缺新主题 | 渲染器已变，旧 HTML 缓存还命中；只改了源数据没有让 meta/renderKey 失配 | 改生成 HTML/CSS/JS 就升 `HTML_RENDERER_VERSION`（旧产物）或 `CHAPTER_BANK_RENDERER_VERSION`（章节习题）；改 `client.js` 跑 `build:client` 且重启 DSH。不要手删真实库缓存来“修” |
| CB-09 | H10 连续模式真实滚轮不翻页，旧无头测试却通过 | 测试直接 `scrollTop=p4`，绕开真实滚动/竞态/重试定时器 | 交互测试必须用真实 wheel/touch/pointer 输入；用事件时序与可见结果断言；程序性滚动不得误报页码 |
| CB-10 | H5「问 AI 这道题」擅自发模型、H4 旧稿题名星级丢失 | 需求漂移/旧数据迁移不完整；静态测试只盯 helper | 外部副作用（模型调用、写盘）必须测“不调用/不改文件”；旧数据缺字段时保持诚实占位，别编造；按可信 anchors 迁移并保留旧值优先 |
| CB-11 | H11 把“点不进去”误判为地图按节，整轮回滚 | 没先稳定复现，把用户现象直接当需求 | 先复现并给文件/行号级证据，再改数据范围。用户反馈指路，不替代根因 |
| CB-12 | 2026-12-19/20 多轮把“源码/独立 HTML/假 DOM 正常”当 DSH 正常 | 没在真实外壳里看；Host 还持旧模块、client 没重建或没重启 | 分清三级证据：Node 单测 → 真浏览器 fixture → 重载后的 DSH 手测。最终报告必须列出未覆盖的真机项 |
| CB-13 | 笔记准备页/思维导图“新加设置”后旧按钮消失或跨界面污染 | 新样式/新组件随手改了共享 `.md-*` 类或旧的唯一入口 | 一轮只改一个界面；`grep` 新规则影响面；共享 token 改动跑 `theme-scope`、`workspace-split`、`chrome-autohide` 等受影响测试 |

## 3. 每次改动的固定顺序

1. **读**：本文件 → FEATURE-PATHS → `docs/changes/next.md` 顶部当前口径 → `docs/todo.md` → 相关代码与最近 20 条提交。
2. **复现**：写清数据来源（legacy 产物 / canonical / addon / HTML / PDF），给出稳定步骤与证据；不要凭截图猜是哪一种页面。
3. **对表**：列出旧功能矩阵与影响面（读/写/缓存/主题/打印/退出恢复）。涉及 ≥3 个文件、受保护契约、数据迁移时先给用户计划等确认。
4. **小改**：只改根因相关文件。优先复用现有函数/渲染器/路由；不新建平行实现。
5. **测试**：
   - 先跑受影响单测、语法、`check-keys` / `check-deps` / `release-guard-test`；
   - 改 `src/client/` → `npm.cmd run build:client` → `node test/client-build.test.mjs` → `npm.cmd run build:host-ui`；
   - 改 Host 生成物 → 升对应 renderer version，补版本断言；
   - 真浏览器 fixture（含 iframe sandbox / 实际外壳条件）跑点击、等待、重读、退出再进、重新生成、错误分叉；
   - 全量测试 + `arch-snapshot` + `check-routes`；
   - 记录哪些只在源码/fixture 验证，哪些需用户重启 DSH 手测。
6. **留痕**：更新 `docs/changes/next.md`（根因、入口、契约、验证命令/退出码、未覆盖、CHANGELOG 草稿）与 `docs/todo.md` 状态；若出现新的事故模式，补进本文件第 2 节；只本地提交，发布等用户明确指令。

## 4. 最低验证命令（仓库根目录）

```powershell
node --check client.js
node --check index.js
Get-ChildItem src\host\*.js, src\host\routes\*.js | ForEach-Object { node --check $_.FullName }
node scripts\arch-snapshot.mjs
node scripts\check-routes.mjs
node test\client-build.test.mjs
node test\client-modules.test.mjs
# 按改动的区域再跑对应测试，最后逐文件跑全量 test\*.test.mjs
# 浏览器 fixture 需要真实 Edge/Chrome；本机受限沙箱需 danger-full-access
```

## 5. 当前已见但尚未覆盖的边界

- DSH Host 任务表在内存，**重启 DSH 会丢正在跑的拆解任务**；手动退出页面/关闭对话框/切标签不会丢，但整进程重启后旧 taskId 会 404。
- 真实 DSH 桌面重载后的最终手测由用户完成；在用户重载前，不把源码或独立 fixture 结果写成“真机通过”。
- 旧产物页（`产物/… 解答.md` + sidecars）和 canonical 生成页（`.pdfdesk/exercises/…`）是两条数据来源，同一动作必须两边都测；不要假设只测其中一条就够。
