# CB-04 · 深色外壳里的习题页整屏发白

- **状态**：已修（H14，commit `e2fba27`；H15 又升 cache version）。
- **关联功能卡**：[章节习题](../features/exercises.md)

## 现场

DSH 是深色主题，打开章节习题 → 点进 c17「习题三」按节星图后，页面变成浅蓝白底（和用户截图一致）；章节总览却是深色。

## 根因

- 用户截图是「按节星图」（旧题库页），不是总览。真实缓存证据：
  - `…/c17/chapter.html`（总览）已有 `<html lang="zh" data-theme="dark">`；
  - `…/c17/sections/section-03.html` 只有 `<html lang="zh">`。
- `chapter-exercise-home.js` 的 `renderChapterSectionHtml` 调 `renderExerciseBankHtml` 时确实传了 `theme`，但题库渲染器没有处理 `options.theme`，也没给 `documentHtml` 的输出加根属性。暗色规则（`html[data-theme="dark"] .pdfdesk-bank-body` 等）都写在 `exercise-bank-assets.js` 里，但选择器永不命中。
- 所以不是缺一套暗色 CSS，而是底层的“主题协议”在按节输出处断了。

## 修复

- `exercise-bank.js` `renderExerciseBankHtml` 接受 `options.theme`（`dark|light`）；`documentHtml` 后把 `<html lang="zh">` 升为 `<html lang="zh" data-theme="...">`。不传 theme 的旧产物路径保持无属性，继续由 `/pdfdesk/artifact-html` 按请求响应时 `stampHtmlTheme` 覆盖。
- `chapter-exercise-home.js`：`CHAPTER_BANK_RENDERER_VERSION` 6→7，旧 `sections/*.html` 自动失效重建；不用手改真实书库缓存。
- H15 又因脚本/按钮变化升到 8。

## 防回归

- `test/chapter-exercise-bank.test.mjs`：轻/暗 `sectionDark` 根属性、返回总览的 theme 链接（`theme=dark&reset=1`）；`chapter-exercise-route.test.mjs`：`?section=…&theme=dark` 返回暗色根。
- `.dsh-scratch/exercise-dark/prove-section-theme.mjs` 28/28 PASS：真实 c17 索引，1280×800 / 1600×900 / 1920×1080 × 明/暗，真实鼠标从总览点进「习题三」，校验根 `data-theme`、body/title/accent computed color、`scrollWidth<=clientWidth`、再进单题页仍是暗色；截图 `.dsh-scratch/exercise-dark/shots/`。
- 注意：该脚本是真实索引驱动的页面级验证，**没有在重启后的 DSH 外壳里截图**；真机需用户重载手测。

## 以后复用这条经验

- 自包含 iframe 页面（笔记、习题、导图、产物 HTML）的主题只能靠文档自己的根属性；不要假设宿主 CSS 会透传。
- 明暗检查别只 grep CSS 选择器：读 computed color 并看截图；别只 grep 某一个字符串。
- 只要改了生成 HTML/CSS/JS，就同时查 `HTML_RENDERER_VERSION`（旧产物页）与 `CHAPTER_BANK_RENDERER_VERSION`（章节习题页）。
