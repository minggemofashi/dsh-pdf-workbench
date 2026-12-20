# CB-17 · 主题、DOM 选择器、外壳自动隐藏与样式键

- **状态**：历史已修 + 当前规则；关联 [设置/外壳](../features/settings-environment.md) · [阅读器与工作台](../features/reading-workspace.md) · [CB-04](CB-04-dark-theme-missing.md) · [CB-05](CB-05-embedded-controls-and-host-chrome.md)

## 现场

- 深色模式下笔记「我的感悟」独立编辑弹窗仍是亮白纸；或共享 `.md-*` 改色后别的舞台/浮层一起变黑/不可读。
- 反色按钮点着点着丢 `auto`，再点回不到「跟随主题」；或只改了按钮视觉但真实画布未反色。
- 分栏/iframe 内滚动后顶部 chrome 不收、或一次 hover 后再也不收、拖中缝时工具栏乱弹出；白色/灰底标题栏遮住内容。
- 改设置后“删了 UI 但旧偏好/seed 仍在”或留下无效键；改了 DOM/按钮集合后静态测试还过、真实按钮点不到/被覆盖。

## 根因/修复

1. **主题作用域**：`features/notes` 的感悟弹层/独立编辑器曾未跟随深色主题（`8076f6a` 一类）；`theme-scope` 的“白者不漂”类断言是保护，不应拆。任何新面板用 DSH 主题 token/`useThemeDark`，别写 `#fff/#000`；HTML iframe 页面用根 `data-theme`/`theme` 参数（CB-04）。`src/client/app/theme.js`：`.md-root` 的 `--pdf-*` 等映射；共享 `.md-*` 前记得限定舞台，不要全局裸标签。
2. **反色三态**：旧两态在 auto 时显示已开/关，点击直接写 on/off，静默覆盖 auto → 改为 `auto→on→off→auto` 循环（T-20261212-101 / `b957a3c`；`test/paper-mode.test.mjs` 20）。反色只翻 paper 纸面/近灰、保留彩插；导图预览白纸/SVG 字节不随主题变（`packages/math-figure`）。
3. **自动隐藏**（`app/chrome-autohide.js` 不是 `reader/chrome.js`）：`reduceChromeAutoHide` 收真实滚动容器（分栏/iframe 桥、菜单状态），降低滚动时每组/每栏都离顶部才收；拖中缝不应召回/来回切；hover 靠历史状态会过期，必须按指针当前位置判定；鼠标在顶部热区/DSH 原生标题栏可召回，移开 600ms 缓冲；打开菜单强制展开（T-20261217-06/07 / `857a366`；`chrome-autohide.test.mjs` 94）。
4. **不要用 `:has()`/`querySelector('.md-...')` 广域改所有页面**：每个 `.md-reader` 有 `data-*-stage`，PDF rail 只在 PDF stage 显示（CB-05）；笔记/HTML/addon/chat/blank 各有主题与 chrome 规则，改动要逐舞台看。顶层 React 结构/Hook 位置用 `panes-render`/真实 SSR 检查，不只 grep（CB-06）。
5. **设置卫生**：删除旧 AI「思考模式/风格提示词/其它 AI 调用」时还要删对应 prefs/seed/保存，避免“没有设置项但仍生效/残留”；不在旧 UI 中复活已退役开关（T-20261214-129）。新增设置键必须登记 `storage-keys`/`arch-snapshot`；旧偏好有迁移/只读回退；禁用按钮真实有效、无 tooltip/无障碍问题。
6. **主题/第三方包预览**：math-figure 的预览白纸与导出 SVG 不随 DSH 明暗变；只 chrome 换主题（`packages/math-figure/style.css`）。新导图 C/A 主题由 `html[data-theme][data-mm-style]` + studio chrome 层叠（见 [思维导图](../features/mindmap.md)）；不要在主插件硬编码图库样式。

## 防回归 / 验证

`theme-scope`17、`chrome-autohide`94、`paper-mode`20、`settings-tabs`25、`settings-cleanup`21、`workspace-split`361、`workspace-addon-tab`108、`mindmap-reading-style`27、`html-render`/`note-reader`主题断言。真实 DSH 需手测：明/暗、1280/1600/1920、分栏/整栏、顶部工具栏、隐藏按钮可点/无障碍；无头截图/真实指针（见 CB-06）不能由静态 CSS 断言替代。

## 边界

- 自动隐藏只看可见滚动容器/用户操作，程序性滚动不应驱动显示/隐藏；CSS `@media print` 要显式覆回白底/展开，不能因屏幕深色影响打印。
- 不应为“让截图好看”加覆盖层/全屏 fixed；会牺牲可点击性与 iframe 语义（CB-05）。
