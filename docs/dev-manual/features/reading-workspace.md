# 功能卡 · 阅读器外壳、工作台与嵌入舞台

- **状态**：当前实现（2026-12-20，H16 后）。
- **先看入口**：[功能实现路径](../feature-paths.md) · [CB-05 嵌入舞台事故](../cases/CB-05-embedded-controls-and-host-chrome.md)

## 这层管什么

书库、章节、PDF/笔记/聊天/白纸/HTML/add-on 标签，在同一个插件工作区里切换；以及宿主主题、全屏/专注按钮、右侧 PDF 工具条等“外壳”行为。

## 代码入口

| 关注点 | 位置 |
| --- | --- |
| 插件客户端入口/构建 | `src/client/entry.js` → `npm.cmd run build:client` → `client.js`（构建产物，勿手改） |
| 章节工作台/当前舞台 | `src/client/app/panes/reader.js` 的 `ReaderPaneBody`（`htmlStage`/`noteStage`/`chatStage`/`blankStage`/`addonStage` 派生；传给 `ReaderView`） |
| 阅读器外壳 | `src/client/features/reader/reader.js` 的 `ReaderView`（`.md-reader`、`.md-reader-bar`、`.md-reader-subbar`、`.md-reader-stage`、`.md-rail-wrap`、`.md-rail-tab`） |
| PDF 主阅读/标注/翻译/白纸 | `src/client/features/reader/**`、`translation/**`、`blanks/**`、`ink/**`、`questions/**`、`app/panes/reader.js`；宿主/存储见 `docs/features.md` 与 `docs/decisions.md` |
| 工作区标签/布局 | `src/client/features/workspace/{layout,tabs,split,html-view,addon-registry,address-bridge}.js` |
| 主题与外壳 CSS | `src/client/app/theme.js`（`.md-root` 及 `.md-*` 规则，`--pdf-*` 映射自 DSH `--dsw-alias-*`）；`src/client/shared/theme.js`（`useThemeDark` 读 theme service / `body[data-ds-dark-theme]`） |
| 新增/修改舞台样式验证 | `test/theme-scope.test.mjs`、`test/workspace-split.test.mjs`、`test/workspace-addon-tab.test.mjs`、`test/chrome-autohide.test.mjs`、`test/feature-parity-guards.test.mjs` |

## 舞台选择与工具条规则（本轮固定）

- `hideTopBar = hasHtmlStage || hasBlankStage || props.immersiveNote || hasAddonStage`，打开 HTML / add-on / 全栏笔记 / 白纸时 PDF 顶栏折叠；标签条的“展开顶部工具栏”仍可手动展开。
- `ReaderView` 在 `.md-reader` 根写：`data-chat-stage`、`data-html-stage`、`data-blank-stage`、`data-addon-stage` = `'true'`。
- **PDF 标注 rail 属于 PDF 舞台**：`src/client/app/theme.js` 对上述 html/addon/blank 属性隐藏 `.md-rail-wrap` 与 `.md-rail-tab`；chat 舞台另由 `features/chat/flux-style.js` 的 `[data-chat-stage='true']` 隐藏。新增舞台必须同时处理，不要只挪 CSS 文件。
- 判定是否有“用不了的右工具条”，先问它在哪一个 `.md-reader` 子舞台里、哪个 `data-*-stage` 属性生效；不要用 `:has()` 猜。

## 自包含 HTML 舞台（`ArtifactHtmlStage`）

- 路由/URL：`src/client/shared/api.js` `artifactHtmlUrl(bookId, code, name, theme)`：
  - 保留名 `TEXTBOOK_EXERCISES_TAB` → `/pdfdesk/chapter-exercises?book&code&theme`；
  - 其它产物 → `/pdfdesk/artifact-html?book&code&name&theme`；
  - `theme` 只接受 `'dark'|'light'`，其它留空（旧页面无主题）。
- Host 侧：`src/host/routes/artifacts.js` `/pdfdesk/artifact-html`（渲染并缓存产物 HTML，可用 `stampHtmlTheme` 在响应上加 `data-theme`）；`routes/notes.js` `/pdfdesk/chapter-exercises`（章总览/按节 canonical 页）。
- iframe：`ArtifactHtmlStage`（`split.js`）设置 `sandbox="allow-scripts allow-modals"`（无 same-origin）、`allow="focus-without-user-activation *"`；`src` 随 `themeDark ? 'dark' : 'light'` 变；主题切换换 URL（会 reload iframe，阅读状态靠内存 `bank-view`/scroll 记忆恢复）。
- 父层监听（`ArtifactHtmlStage` `onMessage`）：
  - `pdfdesk:artifact-export-pdf` → 调用导出；
  - `pdfdesk:bank-view` / `pdfdesk:restore-bank-view` → `html-view.js`（`bankViewKey`、`rememberBankView`、`restoreBankView`）；
  - `pdfdesk:scroll` / `restore-scroll` → 阅读位置记忆；
  - `pdfdesk:selection` → quote chip；
  - `pdfdesk:act` → `address-bridge.readActMessage` → `reader.dispatchHtmlAction` / `dispatchPaneAct`；问 AI 走 quote-only，scaffold 走 `startScaffoldTask`。
- 在 `bindHtmlFrame` 的 `onLoad` 中 `restoreBankView` / `restoreScrollPosition`，保证写回重载后回到原题/子页；新页面脚本的 `restore-bank-view` 恢复逻辑见 `exercise-bank-assets.js` 的 `applyRemoteView`。
- 完整 action 表：[章节习题](exercises.md) 与 [拆解任务](scaffold-task.md)。

## Add-on 舞台（思维导图）

- `packages/math-figure/client.js` 注册 `MINDMAP_TAB_PROVIDER`（`messageType:'pdfdesk-ext:mindmap'`、`urlOf` → `/math-figure/map?book&code&theme&style`、`styleAware:true`）。
- `addon-registry.js` 存 provider；`AddonTabStage`（`split.js`）渲染 iframe：
  - sandbox：`allow-scripts allow-modals allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox`；
  - `allow="focus-without-user-activation *; fullscreen *"`、`allowFullScreen:true`（H16 为应用内全屏补）；
  - iframe 的 `src` 初次带 theme/style；之后 theme/style 切换只 postMessage（`{type:'pdfdesk-ext:mindmap', action:'theme'|'style',...}`）不重载，保留缩放/选中/搜索。
- `readAddonStageMessage` 只接受本 iframe 来源与匹配 book/code，支持 `ready`、`open-exercise`（带 address/sectionId）回调，忽略其它。
- 细节、顶栏按钮与专注/放大实现见 [思维导图](mindmap.md)。

## PDF 使用说明（不要误伤）

- PDF 的内置阅读：`ReaderView` + PDF canvas/continuous 模式、缩放/适应、单页/连续/双语/叠加、页码/历史、工具条都在 `features/reader/reader.js` 与 `app/panes/reader.js`。改舞台/主题/顶栏时不要顺手改 PDF 核心（除非需求明确）。
- 右栏工具条是给 PDF 的标注/翻译工具；只在 PDF 舞台显示。chat 舞台曾由 FLUX 皮肤接管。
- 修改 `src/client/**` → `build:client` → `test/client-build.test.mjs`；修改 `src/client/` 或 vendor UI 后按 AGENTS #4 跑 `build:host-ui`；重启 DSH 才算真机。
