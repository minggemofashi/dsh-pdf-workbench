# 功能实现路径手册 · 现有能力、入口与复用方式

> 开工前先读本文和 [COMMON-BUGS.md](COMMON-BUGS.md)，再看 `docs/changes/next.md` 顶部的“当前口径”和 `docs/todo.md`。
>
> 目的：先确认“这件事已经有什么、该改哪一条链、应该得到什么效果”，避免重搭、忘接线、漏掉第二种数据来源。
> 本文是地图不是规范全文；契约以代码、`AGENTS.md`、`docs/decisions.md` 和测试为准。

## 1. 全局结构

| 层 | 位置 | 怎么改 |
| --- | --- | --- |
| DSH 插件 Host | `index.js`、`src/host/**` | 改源码后重启 DSH 才加载；`src/host/routes.js` 注册 `createNoteRoutes` / `createArtifactRoutes` 等 |
| 浏览器端主插件 | `src/client/entry.js` 及 `src/client/**` | 改 `src/client/` 后 `npm.cmd run build:client` 生成 `client.js`，不要手改 `client.js`；还需 `npm.cmd run build:host-ui` |
| 数学插图 companion | `packages/math-figure/**` | 单独包：`client.js`（注册 addon tab provider）、`src/mindmap/**`（新导图）、`ui.html`（旧浮层） |
| 插件根样式/token | `src/client/app/theme.js`（`.md-root` 及 `.md-*`）、共享 token 来自 DSH `--dsw-alias-*` | 只加/改当前屏的 `.md-*`；深色由 `body[data-ds-dark-theme]` / `useThemeDark` 切换 |
| 自包含 iframe 页面 | `src/host/html-render.js`、`exercise-bank-assets.js`、`note-reader-theme.js` 等生成的 HTML/CSS/JS | 文档在沙箱 iframe 里，看不到宿主 token；必须自己输出 `data-theme` 并对明暗都计算色验证 |

**验证基线**：单测通过只说明源码算法；`build:client` + 重启 DSH 后看实际页面才算真机闭环。`arch-snapshot` 守住路由/locale/localStorage/端点；`check-routes` 守住域模块引用。

## 2. 阅读器外壳、标签与 iframe

### 2.1 标签和舞台

- `src/client/app/panes/reader.js` 的 `ReaderPaneBody`：读章节 workspace layout，决定当前舞台（PDF / notebook / html / chat / blank / addon）。
- `src/client/features/reader/reader.js` 的 `ReaderView`：渲染 `.md-reader`、顶栏/子栏、PDF 舞台和右侧 PDF 标注工具条 `.md-rail-wrap` / `.md-rail-tab`。
- 文件舞台互斥：`htmlStage ?? ... ?? addonStage`；`hideTopBar = hasHtmlStage || hasBlankStage || props.immersiveNote || hasAddonStage`。
- `ReaderView` 在 `.md-reader` 上写 `data-chat-stage` / `data-html-stage` / `data-blank-stage` / `data-addon-stage`（值为 `'true'`）。
  - **PDF 工具条只属于 PDF 舞台**：`src/client/app/theme.js` 已用上述属性对 `.md-rail-wrap`/`.md-rail-tab` 做 `display:none !important`。新增非 PDF 舞台或换属性名时必须同步这条规则。
  - 聊天舞台另有 FLUX 皮肤在 `features/chat/flux-style.js` 隐藏工具条；不要重复另造一套可见工具条。

### 2.2 自包含 HTML 页面

- 路由：`src/host/routes/artifacts.js` 的 `/pdfdesk/artifact-html?book&code&name&theme=`（旧习题产物、普通 HTML 产物、打印页）；`notes.js` 的 `/pdfdesk/chapter-exercises?book&code&[section]&theme=`（章习题总览/按节星图）。
- 前端：`src/client/features/workspace/split.js` 的 `ArtifactHtmlStage`。
  - URL 由 `src/client/shared/api.js` 的 `artifactHtmlUrl(bookId, code, name, theme)` 生成；保留名 `TEXTBOOK_EXERCISES_TAB` 走 `/pdfdesk/chapter-exercises`，普通产物走 `/pdfdesk/artifact-html`。
  - iframe：`className="md-artifact-html"`、`sandbox="allow-scripts allow-modals"`（无 same-origin）、`allow="focus-without-user-activation *"`；`src` 随 `themeDark ? 'dark' : 'light'` 更新（主题变化会换 URL）。宿主→iframe 用 `postMessage` 主题由 Host 的 `theme` 参数和文档 `data-theme` 实现。
  - 父层监听消息：`ArtifactHtmlStage` 的 `onMessage` 读 `pdfdesk:artifact-export-pdf`、`pdfdesk:bank-view`、`pdfdesk:scroll`、`pdfdesk:selection`、`pdfdesk:act`、open-address；再经 `reader.dispatchHtmlAction` / `dispatchPaneAct`。
  - `bindHtmlFrame` 在 `onLoad` 时注册 bridge，并 `restoreBankView` / `restoreScrollPosition`；`html-view.js` 的 `bankViewKey` 按 `html|book|code|tabName` 记录。
- 生成页必须写 `<html data-theme="...">`；`ArtifactHtmlStage` 的 `theme` 参数和缓存版本（`HTML_RENDERER_VERSION`、`CHAPTER_BANK_RENDERER_VERSION`）配合。

### 2.3 Add-on 标签（思维导图）

- `packages/math-figure/client.js` 注册 `MINDMAP_TAB_PROVIDER`（`messageType: 'pdfdesk-ext:mindmap'`，`urlOf` → `/math-figure/map?book&code&theme&style`）。
- `src/client/features/workspace/addon-registry.js` 保存 provider；`split.js` 的 `AddonTabStage` 渲染 iframe。
- 当前 iframe sandbox：`allow-scripts allow-modals allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox`；本轮加 `allowFullScreen` 与 `allow="focus-without-user-activation *; fullscreen *"`（给应用内全屏放大）。
- 消息：iframe → 宿主 `ready` / `open-exercise` / `style-changed`；宿主 → iframe `theme` / `style`。父层 `readAddonStageMessage` 只接受自己 iframe 的 `event.source` 与匹配 book/code 的消息。
- 主题/样式：`useThemeDark()` 读 `theme` service 或 `body[data-ds-dark-theme]`；`useMindmapStyle()` 读 `pdfdesk:mindmap-style`。初次 URL 带 theme/style，后续只 postMessage，不重载 iframe（否则丢缩放/选择/面包屑）。

## 3. 章节习题：先分清两条数据来源

```
A. 旧产物（legacy artifact）
   <库>/产物/<书>/<章>/<…> 解答.md
     + .addresses.json / .solutions.json / .scaffold.json / .catalog.json
   → /pdfdesk/artifact-html?...&theme=  → ArtifactHtmlStage
   这条是成熟老页面的直接渲染；pageStem 非空，scaffold 写 .scaffold.json。

B. 章级 canonical 习题（章总览 + 自动生成的按节页）
   <库>/.pdfdesk/exercises/<书>/<章>/index.json
   → chapter-exercise-home.js：
       chapter.html = 章总览（.cx-home，星系链接）
       sections/section-NN.html = renderExerciseBankHtml(...theme, canonicalSolve:true)
   → /pdfdesk/chapter-exercises?...
   这条是按节生成页；pageStem 为空，但 bank-data 带 canonicalSolve / canonicalSectionId / canonicalExercises。
```

**两者共用 `src/host/exercise-bank.js` + `exercise-bank-assets.js` 的星图/单题 UI 与脚本**，但写目标不同：legacy 写 `产物/` sidecar，canonical 写 `.pdfdesk/exercises/…/index.json` 并重建缓存。当前 `writeScaffoldTaskResult` 两者都写 canonical index（canonical 行用 `origin:'canonical'`，在 `exercise-quiz.js` 的 merge 中按 mode 覆盖 legacy sidecar；legacy 侧仍写自己的 `.scaffold.json`）。

### 3.1 习题动作矩阵（改之前逐项对表）

| 动作 | 页面/脚本发出 | 父层/宿主处理 | 写盘/刷新 | 必测 |
| --- | --- | --- | --- | --- |
| 显示/收起解答 | `data-bank-reveal`、tab `answer` | 纯页内 `paintTabs` | 无 | 已解/未解切换 |
| 生成解答 / 重新生成解答 | tab `answer` 的 `data-bank-generate-answer` → `exercise-solve`（canonical 还带 `exercises`/`group`） | `reader.dispatchPaneAct` → canonical direct 或 legacy `ExercisePicker` | canonical `/chapter-exercises/answers` 写 `index.answers`；legacy 选择器 → chat/exercise-page | 两个来源都要跑；未解不能伪造已解 |
| 问 AI 这道题 | `data-bank-ask-ai` → `ask-ai`（只带 `address,label,prompt`，可无 book/code） | `ArtifactHtmlStage` 补章身份 → `readActMessage` → `reader` 拦截 `ask-ai` → `askQuoteFromAct` → `addQuoteToChat` | **不入队、不发模型、不写文件**；只在答疑草稿放 quote chip | 验证没有自动发送/模型请求；正文为空 |
| 同逻辑/按逻辑/自动 | tab 空面板 `data-bank-request-scaffold="same|steps|auto"` 或已有面板 `data-bank-regenerate-scaffold` → `scaffold-<mode>` act | `reader.startScaffoldTask` → POST `/pdfdesk/exercise-scaffold-task` `{action:'start',...section}`；Host 用 `exercise-scaffold-task.js` 新隐藏会话 | 完成时 `writeScaffoldTaskResult(target, scaffold)` 写 canonical index（±legacy sidecar）；`markArtifactWritten` 重载当前 iframe | 首次请求→查看过程→关对话框→再开→完成后重开→重新生成；退出/切 tab 不中断；双击不重复扣费；明暗均正常 |
| 自动 | 同 `scaffold-auto` | 模型返回的真实 mode 由 `scaffoldFromAnswer` 解析为 same/steps，不存 auto 第三份 | 写对应 mode；原 tab 自动打开该 mode（bank-view waiting/pendingAutoBefore 逻辑） | 不出现第三份 auto 面板；重生成后打开正确 tab |
| 打印全部/本页 | `data-bank-print-all` / `data-bank-print-current` | `BANK_SCRIPT` → `window.print()`；`@media print` | 白纸黑字；隐藏控制条；旧 `HTML_RENDERER_VERSION` 相关 | 明/暗主题下打印仍白纸；按钮不随正文点击触发 |
| 导出 PDF | `data-bank-export-pdf` → postMessage `pdfdesk:artifact-export-pdf` | `ArtifactHtmlStage.exportArtifactPdf` → `/pdfdesk/artifact-print`（Chromium） | 触发下载，不改源 | 旧产物/生成页一致；独立按钮存在 |
| 返回章节习题 | 页脚 `.bank-atlas-back` | 普通 `<a href="?book&code[&theme][&reset=1]">` 顶层导航 | 回总览；dark 保留 `theme=dark` | 浅色省略 theme、dark 保留；`reset=1` 回第一页 |
| 题内目录/上下题/搜索 | `data-bank-toc-*` / `data-bank-prev/next` / `data-bank-jump` | 页内 `showQuestion` / `paintTabs` | 无；（可发 bank-view 记忆） | 重载后能恢复当前题/tab；不丢 waiting（若同页） |

### 3.2 拆解任务（silent scaffold）完整链

1. **题库脚本**（`exercise-bank-assets.js`）：
   - 空面板点击请求：`requestScaffold(tab)` 置 `state.waiting`，`paintTabs/syncWaitingPanels` 把按钮改成“查看生成过程”；发 `scaffold-<mode>`。
   - 已有面板点击“重新生成”：`requestScaffold(tab, true)` 保留旧内容在屏幕上，同时把已有面板按钮改成“查看生成过程”；发 act 带 `regenerate:true`。如果该 tab 已有 `state.waiting`（无论是首次还是重新生成），再点只发不带 regenerate 的 act，让父层重开现有过程窗。
   - `postAct` 对 canonical 页（`data.canonicalSolve===true`）给 scaffold 动作加 `section=canonicalSectionId`；如果 `regenerate===true` 加 `regenerate:true`。
2. **桥**（`address-bridge.js` `readActMessage`）：只在 scaffold 动作上保留合法的 `section`（`[A-Za-z0-9_.-]{1,100}`）与布尔 `regenerate:true`；旧 act 无这些键，形态不变。父层 `ArtifactHtmlStage` 给 act 补 `kind:'html',bookId,code`。
3. **阅读器**（`reader.js` `startScaffoldTask`）：
   - 合法目标 = `name=artifactScaffoldName(payload.link)` 非空（legacy）**或** `section` 非空（canonical）。两者都空才提示“没有可写入的文件名”并返回。
   - 找到同 book/code/name/address/section/mode 且未 failed 的已有任务时：普通请求（包括“查看生成过程”）只 `hidden:false` 重开；`regenerate:true` 只有在该任务正在 `starting/running` 时才重开，否则启动新任务。
   - 新任务 state 带 `section`；POST body 带 `section`（canonical）。页面底部 `md-scaffold-reopen` 是隐藏面板后的第二入口。
   - 每 700ms `GET exercise-scaffold-task?taskId=...`；state done 时 `markArtifactWritten()` + `loadArtifacts(...,true)`；失败显示错误，不刷新假完成。
4. **Host 路由**（`notes.js` `/pdfdesk/exercise-scaffold-task`）：
   - `start` 校验 mode/prompt；canonical（`section` 非空）允许空 `name`，用 `exerciseTargetOf({address,section})` 重算 group 并核验 address 属于该 section；legacy 仍要求 `name` 是本章 `产物/` 中真实 `.md` 文件。
   - `scaffoldTasks()` 懒建 `createExerciseScaffoldService`（内存表；每个 taskId 一个隐藏 Agent session；`watchAssistantStream` 流式收集 thinking/reply；timeout 默认 180s；feedback 90s）。
   - `GET taskId` 查任务；`GET ?book&code` 返回 `latestFor(book,code)` 供重进/挂载恢复。publicTask 带 `section/name/address/mode/state/...`。
5. **写回**（`notes.js` `writeScaffoldTaskResult`）：
   - 先解析 group/headingIndex/校验 steps 1–6。
   - legacy（section 空）：写 `<stem>.scaffold.json`（保留其他 headingIndex/mode，替换当前同一对）。
   - 两种来源都调 `ensureChapterQuizFor` 读/重建 canonical index；`scaffolds[address][mode] = {steps, origin:'canonical', updatedAt}` 原子写 `writeChapterQuiz`。
   - `exercise-quiz.js` 的 `scaffoldEntryOf` 保留 canonical origin；`buildChapterQuizIndex` 对每个 mode：legacy 先铺底，previous 里的 canonical 优先，其余 previous 只补缺，避免 canonical 刚生成的结果被同地址旧 `.scaffold.json` 覆盖。
   - 下一次 GET `/chapter-exercises`（带 theme）由 `chapter-exercise-service.js` 按 `indexHash + renderer + theme` 自动重建 `chapter.html` 与全部 `sections/*.html`。旧 `产物/*.md/.html/.scaffold.json` 不因 canonical 任务新建或改写（legacy 任务只改自己的 scaffold sidecar）。
6. **相关缓存版本**：`CHAPTER_BANK_RENDERER_VERSION`（`chapter-exercise-home.js`，2026-12-20 为 **8**）；`HTML_RENDERER_VERSION`（`routes/artifacts.js`，当前 **27**）。改旧 bank markup/script/CSS 两者都要检查。
7. **视觉**：旧 bank 暗色 token 在 `exercise-bank-assets.js`（`--bk-*` + `html[data-theme="dark"]`）；章节总览/按节 `cx-*` 用 `--tb-*` + `html[data-theme="dark"]`。渲染器必须把请求的 `theme` 写成 `<html data-theme="…">`（`renderChapterExerciseHtml` 与 `renderExerciseBankHtml` 现在都做）。
8. **不要做的**：不要在客户端伪造等待态或写“本地假结果”；不要只按 `artifactScaffoldName(payload.link)` 判断所有页；不要把 `is-focus`、`target=_blank` 在独立 HTML 中“看起来对”当作 DSH 内有效；不要手改真实库缓存。

## 4. 思维导图（新版 HTML：聚焦图谱 / 轨道图）

### 4.1 数据与页面

- 入口：笔记页 `本章思维导图` 或旧数学插图浮层“打开本章导图” → `packages/math-figure/client.js` `openMindmapTab` → workspace addon tab `math-figure:mindmap` → `/math-figure/map?book&code&theme&style`。
- Host 服务：`packages/math-figure/src/mindmap/service.js`（`/math-figure/map*`、后台任务、保存/撤销/图层/问答/导出），存储 `<库>/.pdfdesk/mindmaps/<book>/<code>/bundle.json`；`index.js` 挂载、dispose。
- 渲染：
  - `html.js` `renderMindmapPage(view,{mode:'app'|'export'})`：完整 HTML、顶栏/侧栏/图层/状态；`data-mm-popout` 是 `放大阅读` 入口（带 href 仅在无 JS 时回退）。
  - `html-style.js`：基础 token/组件 CSS + 引入 `mindmap-studio.css` / chrome。
  - `html-client.js`：核心交互（拖拽、缩放、搜索、图层、面板、全屏/专注、主题/样式 postMessage、app-only 轮询/编辑/ask/生成）。`/* mm:app-only:start */` 里的东西导出时被剥离。
  - `html-studio-client.js`：新 C 聚焦图谱（默认，`style:focus`）/A 轨道图（`rail`）的 DOM/SVG 渲染；由 `window.__MM_STUDIO__.create` 接入；root 变化时 `ResizeObserver` 自动 `fitBoard`。
  - `mindmap-studio.css` / `mindmap-studio-chrome.css`：新两套主题与外壳皮肤；CSS 仍用 `--mm-*` 及 `html[data-theme]`。
- 顶栏动作：样式切换（`data-mm-style-choice`）、搜索、例题/习题层（`data-mm-layer-toggle`）、`专注`（`data-mm-action="fullscreen"`）、`放大阅读`（`data-mm-popout`）、`问 AI 此节点`、`编辑`、`导出整章`（`data-mm-export`）。导出模式无编辑/生成/问 AI；只保留只读交互。
- 专注/放大现状（2026-12-20 修复后）：
  - `专注`：`toggleFocus()` 给 `.mm-app` 加 `is-focus`，CSS 隐藏 `.mm-topbar`，在右上角显示 `.mm-focus-exit` 退出按钮（`Esc` 也退出）；studio 由 `ResizeObserver` 重新适配画布，legacy 由 `fitView/fitMinimap` 重算。**不是** requestFullscreen（iframe 本来就 100vh，仅 `position:fixed` 看不见效果）。
  - `放大阅读`：`[data-mm-popout]` 的点击由 `onCoreClick` 截获并 `preventDefault()`，调 `toggleReadingFullscreen()` → `document.documentElement.requestFullscreen()`；`fullscreenchange` 同步 `is-reading-fullscreen` 与顶栏文字（放大阅读 ↔ 退出放大），Esc 退出。宿主 iframe 必须有 `allowFullscreen`（`split.js` 已加）。**不要依赖 `target=_blank`/window.open**：DSH 桌面主窗的 `setWindowOpenHandler` 会 deny 并把 http(s) 交给外部浏览器（可能丢失 DSH 登录态/看起来无反应）。
  - `放大阅读` anchor 保留 href/target 只作无 JS 兜底；JS 正常时一定 preventDefault 走应用内全屏。
- `README`/docs：`packages/math-figure/docs/MINDMAP-REDESIGN.md`、`docs/changes/next.md` H13；代码是最终事实源。

### 4.2 改导图时的固定检查

1. 先改/读 `html.js` 的 DOM 与 `html-style.js`/studio CSS 的选择器；顶栏按钮用 `button[data-mm-action]` 或 `[data-mm-popout]`  Delegated click（`doc.addEventListener('click', onCoreClick)`）。
2. 新按钮必须有真实可见的结果（计算样式/DOM 状态/下载/请求）；不能只加 `aria`/handler。
3. 样式改动同时看 C 聚焦图谱、A 轨道图、legacy 回退、export 模式；明暗用 `data-theme` 计算色检查。
4. iframe 沙箱：只加必要能力（本轮 `allowFullScreen`）；任何 popup/new-window 方案先确认 DSH 桌面 `setWindowOpenHandler` 行为。
5. 真实浏览器验证：1280/1600/1920 下顶部不横溢；点击 `专注`（顶栏消失、stage 变高、退出可用）、`放大阅读`（`document.fullscreenElement` 为根且再点/Esc 可退）、`轨道图/聚焦图谱` 保留选中、搜索/图层/编辑仍可用；同时看外层 PDF rail 是否被隐藏。

## 5. 常改入口速查

| 要改什么 | 先看/复用 | 不要做 |
| --- | --- | --- |
| 章习题总览星系图 | `chapter-exercise-home.js` 的 `renderChapterExerciseHtml`、`chapter-exercise-assets.js` 的 `.cx-*`、`chapter-exercise-home-assets.js` | 别把章总览和按节星图混成同一套 DOM；总览不做题 |
| 章习题按节页 | `chapter-exercise-home.js` `renderChapterSectionHtml` → `exercise-bank.js` → `exercise-bank-assets.js` | 别重造单题页/按钮；只走这条共用渲染器 |
| 旧产物习题页 | `/pdfdesk/artifact-html` → `routes/artifacts.js` `renderArtifactHtml` → `exercise-bank.js`；sidecar 名见 `artifact-*.js` | 别改 `产物/` 原始 Markdown/答案来修界面；缓存由文件 stat/hash 管 |
| canonical 写操作 | `notes.js` `/chapter-exercises/answers` / `exercise-scaffold-task`；`exercise-quiz.js` `writeChapterQuiz` + merge | 不要只改内存索引不落盘；不要忽略 hash 和主题缓存重建 |
| 笔记/准备页 | `src/client/features/notes/**`、`src/host/note-task.js`、`note-html` route | 不要把笔记生成改成每开页自动跑模型；先读 `docs/changes/next.md` 当前口径 |
| 设置/主题 | `src/client/app/theme.js`、`src/client/shared/theme.js`、`features/settings/**` | 不要硬编码 `#fff/#000`；不要在新 `.md-*` 里泄漏全局规则 |
| DSH 插件装/重载 | `~/.dsh/profiles/desktop/package.json` 通过 link 指向本仓库；普通客户端/Host 改动需要重启 DSH | 不自行升版本/push/发布；重启前说清未覆盖 |

## 6. 新功能/迁移的“对齐表”模板（复制进任务记录）

```text
界面/数据来源：legacy artifact / canonical / addon / HTML / PDF
原有功能与入口（逐个）：...
已有可复用函数/渲染器/路由：
受影响状态/缓存/主题/打印/退出恢复：
本轮只改：
不做/保持不动：
真实验证路径（含真实宿主条件）：
未覆盖（必须让用户手测的）：
```

**判定“完成”的最低标准**：旧功能对齐表逐项有测试或明确记录；真实链路（不是仅字符串单测）走通；对应 renderer/cache 版本已升；`docs/changes/next.md` 与 `docs/todo.md` 已更新；用户知道要重启/重载 DSH 才看到。
