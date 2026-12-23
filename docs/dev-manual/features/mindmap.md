# 功能卡 · 思维导图（新版 HTML 与旧浮层）

- **状态**：2026-12-23 H90 后；主题权威/轮询不翻色/局部换肤已实现，Node 测试与真实浏览器探针通过；真实 DSH 重启后手测项见 [CB-57](../cases/CB-57-mindmap-theme-reset-and-host-skin.md)。
- **先看入口**：[功能实现路径](../feature-paths.md) · 事故卡 [CB-05](../cases/CB-05-embedded-controls-and-host-chrome.md) · [CB-57 主题回包与外层换肤](../cases/CB-57-mindmap-theme-reset-and-host-skin.md)

## 用户入口与当前效果

- 笔记页「本章思维导图」/旧“数学插图”浮层「打开本章导图」→ 打开工作区 addon tab `math-figure:mindmap`。**只打开，不触发生成**；没有 bundle 时页面显示入口卡，点「生成本章导图」才调模型（后台任务，离开/切标签不打断）。
- 新页面是确定性 HTML/SVG + JS，默认 C「聚焦图谱」，可切 A「轨道图」；**H35 起 A 轨道图对所有非空章总览/有 doc 的图都自动排版**：c17 的 35 节点定稿仍走 `RAIL_LAYOUT`（手工坐标、标题断行、专用跨区路线），其余按 zone 内顺序打包最多 6 列（`perCol=ceil(count/6)`）、自适应步长/行高/板高，通用同区/同列/回退/跨区连线 + 标签；不再因不匹配 35 节点而静默回退旧画布。主题跟随 DSH 明/暗（DSH 跟系统即随系统，不独立跟 OS，不新增深浅偏好）；**只有 iframe 文档内用暖纸/午夜皮肤，外层工作区/标签条/分栏条/另一栏保持 DSH**；主题权威/轮询不翻色见 §11，H13 的“宿主外壳统一皮肤”已撤销。样式默认 `focus`，设置→阅读→思维导图样式可改并持久化 `pdfdesk:mindmap-style`，顶栏按钮同步。
- 顶栏：样式选择、搜索（Ctrl+F/Esc 清）、例题/习题图层（默认关，抽屉在左）、**专注**、**放大阅读**、问 AI 此节点、编辑、导出整章；导出为离线自包含只读 HTML 新窗口/下载（`data-mm-export` + `/math-figure/map-export`）。
- **专注**（H16）：点 `.mm-topbar [data-mm-action="fullscreen"]` → `toggleFocus()` 给 `.mm-app` 加 `is-focus`、`data-mm-focus="1"` → CSS 隐藏 `.mm-topbar`，在 `.mm-app` 右上显示 `.mm-focus-exit`「退出专注」；stage 变高（studio 由 ResizeObserver fitBoard，legacy `fitView`/minimap 更新）；Esc 或点退出按钮 → `toggleFocus(false)` 恢复。**不走 requestFullscreen**。
- **放大阅读**（H16）：`[data-mm-popout]` 仍指向 `/math-figure/map?...` 且有无 JS 回退；但 JS 正常时 `onCoreClick` 拦截 `preventDefault()`，调 `toggleReadingFullscreen()` → `document.documentElement.requestFullscreen()`（或 webkit 前缀）。`fullscreenchange` → `syncReadingFullscreen()`：切换 `.mm-app.is-reading-fullscreen`、`data-mm-reading-fullscreen="1|0"`、`data-mm-popout .mm-btn-label` 文字“放大阅读 ↔ 退出放大”、aria/title；再点或 Esc 退出。请求被拒/不支持 → `notify` toast，不静默。
- 嵌入要求：`AddonTabStage` iframe 必须 `allowFullScreen:true` 且 `allow="focus-without-user-activation *; fullscreen *"`；sandbox 现有 allow-same-origin 等保留。没有允许时 iframe 内 requestFullscreen 直接 reject（“not granted”/Policy 拒绝）。**H19 纠错**：H16 最初误把这两项加到 `ArtifactHtmlStage`（HTML 习题 iframe），真正的 `AddonTabStage` 没有；H19 已恢复到正确组件，ArtifactHtmlStage 仍只允许 focus。守门 `feature-parity-guards.test.mjs` 现在按 `function AddonTabStage(...)` 区域精确断言，`workspace-addon-tab.test.mjs` 渲染断言 `allowfullscreen`；不要只搜整个文件。
- 舞台右侧不出现 PDF rail：见 [阅读器与工作台](reading-workspace.md) 的 data-*-stage 规则。

## 代码地图

| 层 | 文件/函数 |
| --- | --- |
| 外部入口/旧浮层 | `packages/math-figure/ui.html`（旧 `#btnMindmap` 文案“打开本章导图”，点后只发 `notifyParentOpenMindmapTab`，不调旧 generate；旧小图标只发 open-mindmap-tab）、`packages/math-figure/src/illustration-service.js`（旧注册/旧逻辑图数据）、`packages/math-figure/client.js`（provider + `openMindmapTab`） |
| 新版 provider | `packages/math-figure/client.js`：`MINDMAP_TAB_PROVIDER`（`name:'math-figure:mindmap'`、`messageType:'pdfdesk-ext:mindmap'`、`styleAware:true`、`urlOf` → `/math-figure/map?book&code&theme&[style=rail]`） |
| 宿主 tab | `src/client/features/workspace/addon-registry.js`（provider 注册表）；`split.js` `AddonTabStage`（iframe src/消息/主题/样式同步/fullscreen 权限）；`reader.js`（按布局把 stage 传给 `ReaderView`）；`useThemeDark`/`useMindmapStyle` |
| 服务/路由 | `packages/math-figure/src/mindmap/service.js`：`/math-figure/map`（app 全页，缺 bundle 时入口卡）、`/map-view`、`/map-state`、`/map-export`、`/map-generate`（后台 job new/revise/retry/rebuild，锁/并发≤3/activeAsks 计入）、`/map-save`（标题/摘要/JSON 编辑）、`/map-undo`、`/map-delete`、`/map-layer`（例题+习题层生成/重试）、`/map-ask`（只读节点问答）；`index.js` 注册/卸载 dispose |
| 数据/存储 | `schema.js`（`dsh.mindmap/1` doc/bundle 校验/搜索索引）、`project.js`（从 source 投影素材）、`store.js`/service 使用 `<库>/.pdfdesk/mindmaps/<book>/<code>/bundle.json`；旧章级/新版本状态字段见 `docs/changes/next.md` H13 |
| 渲染 | `html.js` `renderMindmapPage(view,{mode:'app'|'export'})`（完整页面、顶栏/侧栏/面板/浮层退出钮/print CSS）、`html-style.js` 基础 CSS + `mindmap-studio.css`/`mindmap-studio-chrome.css`（C/A 两读法 + 暖纸/午夜 token）、`html-studio-client.js`（C 聚焦/A 轨道 DOM/SVG 和 ResizeObserver fitBoard）、`html-client.js`（核心交互与 app-only 代码，导出时 strip） |
| 核心交互 | `html-client.js`：拖拽平移/滚轮缩放 10–800%/fit/100%/键盘快捷键/F 适合/0 100%/方向键平移；`onDocClick` 搜索/图层/侧栏；`onCoreClick` 顶栏 `data-mm-action`、侧栏/layer/搜索命中、**popout 拦截**；`toggleFocus`、`onKeyDown Esc`、`syncReadingFullscreen`、`fullscreenchange` 监听；`showPanel/closePanel`；`renderCurrentCanvas`（有 studio 时调用 studio.render，否则 legacy fragments/空态/入口卡）；样式 `setMindmapStyle` 更新 data-mm-style + studio；app-only polling/edit/ask/generate/export link。`initCore` 在 `window.__MM_STUDIO__` 可用且风格 focus/rail 时可渲染时启用；否则回退旧画布/空态但仍套新主题 token。 |
| 重要测试 | 9 个 `mindmap-*.test.mjs` 全过（`mindmap-html.test.mjs` **183**、`mindmap-core.test.mjs` 383、`mindmap-service.test.mjs` **247**、`mindmap-ask.test.mjs` 74、`mindmap-f-actions.test.mjs` 60、`mindmap-reading-style.test.mjs` 27、`mindmap-json-repair.test.mjs` 15、`mindmap-layer-repair.test.mjs` 16、`mindmap-pan-zoom.test.mjs` 20）；`workspace-addon-tab.test.mjs` 108、`workspace-split.test.mjs` 361、`feature-parity-guards.test.mjs` 8、`theme-scope.test.mjs` 17；真实浏览器主题探针 `.dsh-scratch/mindmap-theme-probe.mjs`（H90，dark/light **10/10**）；Chrome 夹具 `.dsh-scratch/mindmap-parity/prove-controls.mjs`（17 checks）与 `prove-iframe-fullscreen.mjs`；H13 旧集成 `.dsh-scratch/mm-integration-check.mjs`（只验独立页面和内容，不覆盖专注/放大/宿主 rail） |

## 改导图时的注意点

1. **先分清新旧**：旧“数学插图”浮层（`ui.html`、illustration-service、旧 `/math-figure/generate`）与新版 `/math-figure/map*` + `bundle.json` 是两套存储/入口；旧浮层主按钮只打开新 tab，不要复活旧生成。旧草稿/旧图库数据不要删。
2. **顶栏点击用委托**：`html-client.js` 在 `onCoreClick` 里处理 `button[data-mm-action]`；新按钮要么加 case 要么独立 handler；`data-mm-popout` 现在是 `<a>` 但被拦截为全屏，测试应断言 `document.fullscreenElement` 而不是新 tab。
3. **不要靠宿主弹窗**：DSH 桌面主窗 `setWindowOpenHandler` 把 http(s) 交给系统浏览器并 `deny` 新窗。同源页面在 iframe 里应走 Fullscreen API 或宿主消息（如需要面板级放大，需另外设计）；`target=_blank` 只能无 JS 兜底。
4. **专注与放大不是同一件事**：专注隐藏顶栏（去界面、仍当前布局/iframe 100%）；放大是真 Fullscreen（整个显示器）。别再把 `is-focus` 只做 `position:fixed`——iframe 里没有视觉效果；别把 requestFullscreen 挂在没有 allowfullscreen 的 iframe 上。
5. **两套读法 + legacy 回退**：改 CSS 选择器用 `html[data-mm-style][data-theme]` 前缀，检查 studio CSS 与 `mindmap-studio-chrome.css` 的层叠；新 DOM/样式同时看 C 聚焦、A 轨道、legacy 回退、export 模式。`mm-topbar` 隐藏规则只在 `.is-focus` 下；打印隐藏 `.mm-focus-exit`。
6. **状态/消息**：**主题权威 = 初始 URL 的 `?theme=` + 宿主 `theme` 消息；`/map-view` 回包里的 `theme` 只是回显，`mergeView` 不写 `data.theme`/root 属性；`pullView` 带当前 `&theme=`**；生成/保存/撤销/自动图层/轮询不翻色、不重建 iframe；样式改变只 postMessage 不 reload；外部 URL（导出/加载）带 `theme`+`style=rail`（如 C 默认省略 style 或 focus）；`window.__MM__.getState()` 供测试读取 `style/theme/selected/fs`。
7. **验证路径**：`node .dsh-scratch/mm-fixture.mjs` 重生成 `.dsh-scratch/integration-*.html` → `prove-controls.mjs`；它用 Chrome `withPage` 并先 `Page.bringToFront`（无焦点的 headless requestFullscreen 返回 “TypeError: not granted”，不是产品 bug）。需要检查内嵌 iframe 时用本地同源 HTTP + allowfullscreen（`prove-iframe-fullscreen.mjs`）。主题回归另跑真实浏览器 `.dsh-scratch/mindmap-theme-probe.mjs`（dark/light 轮询回包反主题不翻色、宿主消息可切主题、导出/放大链接同步；10/10）。真实 DSH 需重启后手点。
8. **导出/只读**：`renderMindmapPage(...,'export')` 不含 app-only 生成/编辑/问 AI；导出 HTML 不依赖 `/math-figure/*` 网络，仍保留缩放/搜索/图层/全屏/专注（H16 后专注隐藏顶栏且也有退出钮；打印隐藏）。`data-mm-export` 下载改名安全（H13 修复码点截断）。

## 9. H21：聚焦目录可收起 + studio 画布平移/缩放

- **目录**：C 聚焦图谱的目录 header 有真实 `<button data-mm-dir-toggle aria-controls="mm-concept-directory" aria-expanded>`。点后 board 加 `.is-dir-collapsed`：`.directory` 变成 64px 竖条（保留按钮 + 竖排「概念目录」），`grid-template-columns:64px 1968px 528px`，中央 `.focus-col.incoming/focus-hub/focus-col.outgoing` 用 `calc(50% - 664px / -284px / +216px)` 重新居中；`.dir-tree/.dir-foot/.pane-title/.pane-hint` 隐藏；`redrawGeometry()` 重画边线。再点展开；状态存在 studio 闭包，主题/选节点/切换 C↔A 不丢。轨道图 A 没有目录按钮。
- **滚轮/触控板**（studio 与 legacy 回退统一）：普通滚轮 → `shell.scrollTop += deltaY`（含触控板 deltaX）；**Shift+滚轮** → `shell.scrollLeft += 主delta`（不缩放、不改垂直）；**Ctrl/Meta+滚轮** → `currentScale * Math.exp(-dy*0.0022)`，clamp **0.1–8**，用指针下的 board 坐标做锚（改 paper 尺寸后补偿 scrollLeft/Top），实现局部放大而非整板居中缩放。deltaMode 1→×16、2→×400；指针在 `.mm-side/.mm-layer-rail/.mm-minimap/.mm-zoombar` 上不抢滚轮。
- **键盘/按钮**：`+/-/0/F` 与方向键在 studio 生效（`+/-` 以画布中心缩放；F 回到 fit 并把 scroll 归零；0=board scale 1.0；方向键按 64px 平移方向与旧语义一致）；legacy `zoom-in/zoom-out/zoom-fit/zoom-reset` handler 仍保留，但新主题 CSS 继续隐藏 `.mm-zoombar`（没有新增可见工具条）。
- **视图状态**：`currentScale/fitScale/fitMode` 存在 studio；`fitBoard()` 自动模式只跟窗口 resize，手动缩放后不重置；`fitBoard(true)` 是 F/适合窗口显式重置；同 map 同 style 的 render（节点选择/数据刷新）保存并恢复手动 scale 与 scroll；换 map/style 重置 fit；`getState()` 返回真实 studio zoom/fitMode/scroll/directoryCollapsed。
- **核心委派与回退**：`html-client.js` 增加 `studioViewOn()`（`studio.active() && studio.canRender()`）；`fitView/zoomAt/zoomBy/panBy/onWheel/onKeyDown` 在 studio 渲染时走 studio API，旧画布（无 doc/空 doc 的 empty 等非 studio fallback）仍走原 tx/ty/k 世界变换；`toggleFocus`/全屏变化走 `reflowAfterChromeChange()`，手动缩放不被重排；选节点后 `afterSelection` 只对新焦点做目录滚入，不重置 zoom。
- **验证**：Node `test/mindmap-pan-zoom.test.mjs` **20/20**（H35 新增通用 rail/标签分组两断言）；真实 Chrome `.dsh-scratch/mindmap-parity/prove-panzoom.mjs` 32/32（H13 时）；H35 用无头 Edge 真实 c02 bundle 验 39 nodes/41 paths/41 labels、0 node×label 重叠，c17 35/37/37 也 0 重叠。9 个 `mindmap-*.test.mjs` 与全量结果见 H35 记录。详见 [CB-21](../cases/CB-21-mindmap-studio-canvas-controls.md) 与 [CB-28](../cases/CB-28-rail-style-c17-only-fallback.md)。仍未重启 DSH 真机手测。

## 10. 补充：与旧插图/旧导图的边界与数据（全项目调研）

- **四代分开**：`figure_render` 工具（会话内几何/交换/函数图）→ 旧插图工作台 `dsh.illustration/1`（逻辑图/交换图/旧 `kind:'mindmap'`，`.pdfdesk/illustrations/`）→ 新思维导图 `dsh.mindmap/1`（本章 bundle，`.pdfdesk/mindmaps/<book>/<code>/bundle.json`）。旧导图数据保留但不迁新包、不静默覆盖；新版按钮只打开 addon 标签并**不调用旧生成器**。详见 [数学配图](math-figures.md)。
- **按需结构**：根 Atlas `m-atlas` + 多条 chain + 可递归 inner；入口节点不是自动生成，单击只选中；独立“生成/重试”按钮才请求；每图状态 `none/generating/done/failed` + `stale`/`orphan`，失败/过期不自动删、不自动重生成；重建只在编辑面板确认。图层 `examples`/`exercises` 默认关闭，各带编号、短标题、摘要、至多 8 个知识节点引用、节 id；Atlas 成功后若 source 变了或图层过期会提示重试，不自动烧模型。
- **样式/布局**：真实路由默认 `style=focus`（C 聚焦图谱：左目录/中间一步邻域/右档案），切 A 轨道图是同一 doc 的布局；H35 起 c17 定稿用 `RAIL_LAYOUT`，其他有 doc 的图由 `railLayoutFor` 生成最多 6 列通用 lane，不再回退旧画布；只有空 doc 仍回落 empty/legacy。`railHeight` 动态，`fittedScale/applyViewScale` 与 board 高度同步。通用标签分组键含 `job.row.top`（防跨区叠到第一区），同列垂直边取 `s.r.y/t.r.y`。旧 H13 的“其他章回退”限制已由 H35 删除（用户 2026-12-20 选 A）。`pdfdesk:mindmap-style` 只是读法偏好，不写 bundle，设置→阅读与导图顶栏同步。主题/样式切换只 postMessage，不 reload iframe，保留选中/搜索/图层；主题权威与轮询不翻色规则见 §11。
- **并发/持久**：全部 bundle 写经 `withBundleLock`；读 `ok|missing|invalid` 不抛，坏 JSON 不覆盖；同目录临时+fsync+rename（Windows EPERM/EACCES/EBUSY 有限重试）。模型输出有 schema/长度限制，JSON 字符串转义/图层地址出错用 `mindmap-json-repair`/`mindmap-layer-repair`（历史 H13/G2 修补）；提示词版本 `mm-p2` 等，改动前看 `packages/math-figure/src/mindmap/` 与测试，不要改旧数据。真实模型实测只说明样章，不保证生成内容正确；未提交的 H 系列仍以 `docs/changes/next.md` 为准。

## 11. H90：主题权威、轮询不翻色与局部换肤（2026-12-23）

- **口径（用户 2026-12-23 确认）**：导图跟随 DSH 明/暗；DSH 自己设“跟随系统”时导图随系统，**不独立监听 OS**，不新增深浅偏好（`pdfdesk:mindmap-style` 仍只存 C/A 读法）。**只有导图 iframe 文档内保留暖纸/午夜皮肤**；外层工作区、标签条、分栏条、另一栏保持 DSH token。H13 曾让 `.md-root:has(.md-addon-stage[data-reading-style])` 在导图可见时把工作区页签行、分栏条、分栏 tab、分隔线和 iframe 背景一起换成导图两套皮肤；H90 已从 `src/client/app/theme.js` 删除 `MINDMAP_HOST_CSS` 及注入，撤销该行为（纯 iframe 内 CSS 不受影响）。
- **主题权威**：首次 URL 的 `?theme=light|dark`（`packages/math-figure/client.js` `mindmapTabUrl` → `/math-figure/map` 服务端写到 `<html data-theme>` 与 payload）；运行中只认宿主 `AddonTabStage` 的 `{type:'pdfdesk-ext:mindmap', action:'theme', theme}` postMessage（`ready`/`onLoad` 补发；主题/样式变化只发消息，不 reload、不重建 iframe；iframe key/src 不含 theme/rev）。`/map-view` 的 `theme` 只是请求参数回显；`html-client.js` 的 `mergeView` **不再写 `data.theme` 或 root `data-theme`**；`pullView` 会带当前 `&theme=`（服务端缺省才回 light）。
- **不翻色**：生成开始、完成、自动图层、保存、撤销、删除等任何 `rev` 变化触发 `pollOnce → pullView → mergeView` 时，只更新画布/数据，不改主题；导出整章/放大阅读链接仍由 `updateExportLink()` 按当前 `data.theme` 同步。测试：`mindmap-html.test.mjs` 183 断言 pullView 带当前 theme、mergeView 不写 `resp.theme`/root，并用 VM 跑真实 `mergeView({theme:'light'})` 确认 dark 页保持 dark；`mindmap-f-actions.test.mjs` 60 断言轮询不改主题/导出链接；`mindmap-reading-style.test.mjs` 27 断言宿主 chrome 保持 DSH token、导图 palette 只在页面 CSS。
- **真实浏览器证据**：`.dsh-scratch/mindmap-theme-probe.mjs` **10/10 PASS**：dark/light 两套初始页在每次轮询回包都返回**相反**主题时仍保持当前主题；宿主 `theme` 消息可切到另一主题并切回，body 背景、studio board、导出/放大链接同步；无页面异常。
- **相关测试（H90 后）**：9 个 `mindmap-*.test.mjs` 全过（ask 74、core 383、f-actions 60、html 183、json-repair 15、layer-repair 16、pan-zoom 20、reading-style 27、service 247）；`workspace-addon-tab.test.mjs` 108；`theme-scope.test.mjs` 17。
- **注意/未覆盖**：`MINDMAP_HOST_CSS` 删除后，iframe 元素加载前的底色走 DSH `--pdf-bg`，页面加载完成即由 iframe 内暖纸/午夜铺满；`.md-addon-stage` 仍输出 `data-reading-style`/`data-reading-theme`，当前无 CSS 消费（留作将来 stage-local 预热）。首帧若宿主 `useThemeDark` 尚未读到 dark，首次 URL 可能先 light，靠 `ready`/`onLoad` 的 theme 消息纠正（瞬闪，不持久）；本次不新增 OS 监听。真实 DSH 需重启后手测（切主题、生成中/后、自动图层、保存/撤销、分栏外层色、导出/放大链接）。
- **构建/生效**：改 `src/client/app/theme.js` 后需 `npm.cmd run build:client` 生成 `client.js`；Host 侧导图页与 iframe 逻辑需重启 DSH 后生效。
