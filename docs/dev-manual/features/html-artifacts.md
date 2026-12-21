# 功能卡 · HTML 产物、笔记页、题框、打印与导出

- **状态**：2026-12-21 H57 后；`HTML_RENDERER_VERSION=36`、`CHAPTER_BANK_RENDERER_VERSION=16`；相关事故 [CB-04](../cases/CB-04-dark-theme-missing.md) / [CB-07](../cases/CB-07-cache-versions-and-reload.md) / [CB-12](../cases/CB-12-translation-cache-and-layout.md) / [CB-19](../cases/CB-19-math-figure-data-and-jobs.md) / [CB-22](../cases/CB-22-canonical-exercise-export-name.md) / [CB-31](../cases/CB-31-bare-multiline-latex-environment.md) / [CB-37](../cases/CB-37-note-bare-latex-and-plain-math.md)
- **先看入口**：[功能实现路径](../feature-paths.md) · [笔记](notes.md) · [章节习题](exercises.md)

## 1. 普通 HTML 产物（`.md` 产物 → 自包含 HTML）

- 章节「过往产物」按同 stem 合成一个产品（md/html/pdf 同一行，主点击优先真实 `.html`；没有真实 html 时懒合成 `<stem>.html` 描述符；排序 HTML > Markdown 源 > PDF > 其它）。用户自己手写的 html 没有 `.html.meta.json`，**永远不覆盖**；md 删除但孤立 HTML 仍在时继续原样提供。
- `/pdfdesk/artifact-html` 返回完整自包含字节文档（不是 `/artifact` 的 512KB JSON 文本预览）：内联 CSS、实际用到的 KaTeX 字体/图片，CSP 禁网；markdown-it `html:false`，外链降为文字，只保留本文档 `#id` 自跳。含 md、既有 html、渲染结果任一 >16MiB 都拒绝，避免内存/写盘爆炸。
- 缓存证明 `<stem>.html.meta.json` 与源/旧 html stat、renderer version 等有关；损坏/过旧 cache 下次打开重写；首次访问懒生成用临时+rename 原子写。源码/缓存改动必须 bump `HTML_RENDERER_VERSION`（`src/host/routes/artifacts.js`，当前 36）；相关测试 pin 版本（`artifact-html` 130、`chrome-autohide` 97 等）。
- 普通文档的打印走浏览器 `window.print()`；旧题框/答案折叠在 `beforeprint` 自动展开、`afterprint` 恢复；普通 Markdown 不能走习题导出 PDF 路由（422 `not-exercises`）。产物菜单「转 PDF」/打印版 PDF 需环境与排版引擎（见 [设置](settings-environment.md)）。

## 2. 笔记 HTML（保存页，非普通产物）

- `/pdfdesk/note-html?book=&code=&view=full|polished` 是保存笔记主入口：**每次按 source + notebook 现场投影并渲染，不写 `产物/<stem>.html`，无磁盘 HTML 缓存**；客户端仅内存缓存。A（全程/all）看全部含隐藏/删除；B（节选/polished）只留保留卡。`NoteViewStage`/`notePageRevision`。
- 首屏/卷首 `note-cover.js`：真实小节标题/卡片短名/真实计数/首个完整公式/两列真实节索引；零卡但有真实章节的骨架有卷首，无可读章节的固定空态没有。章节页首屏不是旧笔记没加载。
- 阅读页：默认按节（桌面左目录右正文，窄屏抽屉；当前节展开；节底下一节；末节回卷首），可切连读；顶栏卷首/节进度/全部节选/按节↔连读/搜索/我的感悟/⋯；搜索全文（关键词/公式、全量计数、高亮、自动展开折叠/跨节、定位）由 `note-reader.js` 及其内嵌脚本承担；阅读位置只在同一次 DSH 运行内（`window.name`+父页内存 Map `note-view`），**完整重启回卷首，不写 localStorage**。
- 主题：浅色 V3「纸本 / 高亮校样」、深色 A「夜校样」（松绿/米白/黄绿）；主题从父页 `?theme=dark|light`，响应层透传；卡片按类型分色带一字标记；操作条位置与「点标题不误跳原文、要跳点跳转原文」；例子/证明折叠过渡在减少动效时直接切。打印 CSS 隐藏首屏/顶栏/目录/页脚/动作条/查找/反思接缝，强制显示全部 `is-off` 小节（仍隐藏 `is-aux` 辅助节），`beforeprint` 展开折叠/检验理解答案。
- 我的感悟/生成过程/管理等见 [笔记](notes.md)；插入的 `figure` 块是通用 callout/图注；旧笔记 `guide-derivation` 等可保留但不是当前生成主线。
- 代码：`src/host/note-reader.js`（按节/连读/目录/首屏/搜索/反思/打印/浮层脚本）、`note-reader-theme.js`、`note-cover.js`、`note-projection.js`、`note-cards.js`、`routes/notes.js` `/note-html`；`test/note-reader.test.mjs`、`note-html.test.mjs`、`html-render.test.mjs`、`note-live-tab`, `reflection-notes` 等。

## 3. 题框、卡片与 Markdown 渲染（`html-render.js`）

- `> [!类型]-` 是笔记 callout；`::: stmt/prf/note/aside` 是 handout/习题题框（别名题干/证明/说明/补注）；`stmt` 开头五格 `★/☆` 是难度星标（旧短星数 1→1、2→3、3→5 规范到五格），不算正文；H5 只换具体显示内容不改 Markdown 源。
- 旧习题 `**题.**/**解.**`、`**题目**/**分析**/**解**` 也在普通渲染拆成题干卡+默认收起解答；有 `::: stmt/prf` 走 box 路径。题框标签/动作组让位、正文不套外框等由 `DOCUMENT_CSS`/box 规则定义；`html:false` 安全约束不可放开（不信任用户/模型生成的原始 HTML 脚本）。
- 笔记里的「检验理解」是独立于章节习题索引的交互 quiz：全部选完才能提交，提交才显示答案/理由，作答写回 notebook 的 `check.quiz`，刷新/重启仍在（`question-quiz`/notebook 路由）；不是 `exercise-quiz.js` 的 canonical 题库。
- 笔记投影出的习题组行是每组一行链接到统一章节习题/旧产物；有地址习题卡可带 `open-exercise/open-note/solve/scaffold-*` 动作；无 bridge 的打印页不渲染动作按钮；`exercise-note-cards.js` 在旧 `.html` 真正存在时幂等补链接卡，不调模型、不动已有顺序/内容/隐藏状态。
- 公式：KaTeX 字体按需内联，`$…$` 行内/`$$…$$` 块；裸数学标题/目录/答疑卡旧字段的保守补齐只发生在显示层（不改 store）；裸 LaTeX 反斜杠 JSON 转义修复见 [CB-12](../cases/CB-12-translation-cache-and-layout.md)（翻译/OCR 源）。`wrapBareMathLines` 同时把成对的多行裸 `\begin{env}…\end{env}` 纯公式块整块包进 `$$`（H41，[CB-31](../cases/CB-31-bare-multiline-latex-environment.md)）。

## 4. 打印、导出与缓存：别混通道

| 通道 | 走哪 | 结果 / 限制 |
| --- | --- | --- |
| 普通 HTML/笔记浏览器打印 | 页面 `window.print` + `beforeprint` | 屏幕自包含 HTML 零依赖，可离线 Ctrl+P；打印 CSS 管展开/隐藏；不走排版引擎 |
| 习题「打印全部/本页」 | 题库脚本 `window.print` + `@media print` | 白底黑字，控制条隐藏；星图首页不打印；题干/题面文字点击不触发打印（历史坑） |
| 习题/通用问题「导出 PDF」 | 习题旧 `.md` 与 canonical 按节页走 Host `/pdfdesk/artifact-pdf`（canonical 请求带 `section`，读 `index.json` 静态打印页）；通用问题走 general 导出；最终都由本机 Chromium/Edge（可选 `PDFDESK_CHROMIUM_PATH`） | 带文本层、可搜可复制；通用问题导出整份（不含星图首页）；无浏览器给可读提示 |
| 产物菜单「转 PDF」/打印版 PDF | 排版引擎（Typst/TeX） | 覆盖翻译/打印仍是原书，不是译文；需环境，和 HTML 屏幕版分离 |
| `_translated.pdf` / `_overlay.pdf` | 翻译 Job 从逐页缓存重渲 | 不重复付费；渲染版本 revision 变更才重排，见 [翻译与 OCR](translation-ocr.md) |

## 5. 历史坑与防回归

- 主题：生成 HTML 的根 `<html>` 漏 `data-theme`，外层深色但文档白（[CB-04](../cases/CB-04-dark-theme-missing.md)）；`renderExerciseBankHtml`/`renderChapterExerciseHtml` 根属性；普通 HTML 用 `stampHtmlTheme`/withDocumentTheme。暗色规则只写 `html[data-theme]` 不命中就是根属性断。
- 缓存：改渲染器/脚本不 bump renderer version，用户仍见旧按钮/旧主题（[CB-07](../cases/CB-07-cache-versions-and-reload.md)）；旧 Host 进程把新 HTML/meta 写回 v20 是历史事故（[CB-20](../cases/CB-20-release-build-contract-drift.md)）。旧产物/生成 HTML 的 `HTML_RENDERER_VERSION=36`、章节 `CHAPTER_BANK_RENDERER_VERSION=16`（H57 窄屏空态/缺口页，CB-38）、`note-html` 无磁盘缓存（但每次现场渲染，改投影改 Host 后重开即可）——三套要分清。`wrapBareMathLines` 要按去掉 `> ` 引用前缀后的正文识别裸公式环境（CB-31/H41 初版只认裸行首，H56/CB-37 补 callout 引用）。
- 公式：OCR 丢失多行公式 `$$` 时，旧 `wrapBareMathLines` 只补单行，导致 `\begin{cases}…\end{cases}` 红色源码（[CB-31](../cases/CB-31-bare-multiline-latex-environment.md)）；H41 成对多行裸环境整块包裹，版本已升 32/13。
- 打印：题干/文字点击被误绑 print；星图首页被打印；打印未展开折叠/答案/隐藏节；控制按钮出现在打印件；测试应查 `@media print` 规则+真实打印样式（`artifact-html.test`、`exercise-bank.test`、`chapter-exercise-bank.test`）。
- `html:false`/CSP/用户手写 HTML 不可覆盖：安全边界；不为了“更丰富渲染”开 raw HTML/网络资源。
- 旧题框/习题卡/迁移：可信字段缺失诚实占位（不编造星级/摘要）；旧题目信息只在可信迁移（[CB-09](../cases/CB-09-requirement-drift-and-data-migration.md)）；`docs/features.md` 的 HTML 行停在 v2.0.0，缓存版本 20 是旧值，不要读成当前。

## 6. 验证入口

`artifact-html.test.mjs` 128、`html-render.test.mjs`、`note-html.test.mjs`、`note-reader.test.mjs`、`note-projection.test.mjs`、`note-cards.test.mjs`、`exercise-page.test.mjs` 等（按实际文件名 grep）；真实 Chrome 打印/无头导出只在仓库外或手测。任何模板/CSS/内联脚本改动都要 `build:client`（若有 client）与 renderer 版本检查；只跑字符串测试不能证明页面可点/打印好看（[CB-06](../cases/CB-06-static-tests-vs-real-host.md)）。
