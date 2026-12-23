# CB-37 · 笔记里成块公式显示成原始 TeX；变量、函数、阶乘仍以普通文字出现

- **状态**：已修（H56）；定向单测、真实 c19 只读渲染与无头 Edge 实拍通过，**待用户重启 DSH 后真机手测**。
- **关联功能卡**：[笔记](../features/notes.md) · [HTML 产物](../features/html-artifacts.md)

## 现场

- 用户截图一：c19 笔记的引用卡里，`\begin{aligned}` 起的五行公式被显示成带 `>` 的原始 TeX，KaTeX 报 `Expected 'EOF', got '&'`；`附注 1` 正文被粘在未闭合的数学块后面。
- 用户截图二：答疑要点中的 `主项 n ln n`、`0!,1!,2!,...` 仍是普通文本；`x^(-n)e^x` 即使被包进数学也排成 `x` 的上标只有 `(`、`)` 落到基线外。
- 用户截图三：OCR 定义原文中的 `f(x)`、`X`、`B` 没有进入 KaTeX。

## 根因

- `note-projection.js` 的 callout 给每行正文统一加 `> `。`html-render.js` 的 `wrapBareMathLines()` 只检查裸行首，带 `> ` 的 `\begin{aligned}` 不再被认作环境；随后逐行裸公式规则又把 `> \cos x &= …` 单独包进 `$$…$$`，把 `>`、`&` 交给 KaTeX，生成 5 个解析错误。
- `wrapBareQaMath()` 只用于 `qa` 字段，未覆盖引用型 `guide-card` 原文或字段；旧逻辑只要字段出现任意 `$`/反引号就整段跳过。判定也漏掉 `n ln n`、阶乘 `!`、全角 `！`；普通 `x^(-n)` 原样塞进 `$…$` 会被 TeX 按单 token 上标解析。

## 修复

- `html-render.js::wrapBareMathLines`：逐行分离前导 `>` 引用前缀，用去掉前缀后的正文识别缩进、围栏、展示公式与裸 `\begin{env}…\end{env}`；整块保留原行，只在首尾加带同引用的 `$$`，使 Markdown 在 callout 引用内得到一个 KaTeX display 块。无引用的旧行为保持。
- `note-projection.js`：`wrapBareQaMath()` 升级为受保护 span 的扫描器：原样保留已有 `$…$`/`$$…$$`、`\(…\)`/`\[…\]`、反引号/围栏代码、HTML-like 文本与 URL；只扫其余正文。裸 LaTeX 环境整块留给渲染器处理，不拆行。
- 同一扫描器用于 `qa` 字段、引用型 `guide-card` 原文、`guide-card` 字段、例子与结论；不改磁盘 notebook/source，重复调用幂等。
- 保守识别后加 `plainMathToTex()`：`ln` 等已知函数输出 `\ln` 等命令；`x^(-n)` / `a_(n+1)` 改为 `x^{-n}` / `a_{n+1}`；`n!`、`(n-1)!`、`n！` 保留为阶乘；顶层逗号分隔的 `0!,1!,2!` 逐个包裹，`(x, y)` 不被拆；`n ln n`、`O(n)`、`f(x)`、单字母 `X/B` 等可判定公式进入数学。
- 渲染器缓存版本同步：`HTML_RENDERER_VERSION 35→36`、`CHAPTER_BANK_RENDERER_VERSION 14→15`；`client.js` 重建（客户端本轮只含分栏收起修复）。

## 防回归与验证

- `node test/html-render.test.mjs` **571/571**：新增带 `> ` 引用的裸 `aligned` 环境断言：一个 `katex-display`、无 `katex-error`、无 `&gt; \cos`/裸 `\begin{aligned}`、附注正文正常。
- `node test/qa-card-math.test.mjs` **36/36**：覆盖已有公式与裸公式混排、代码/LaTeX 定界符/URL 保护、`n ln n`、`x^(-n)e^x`、`0!,1!,2!,...`、全角 `n！`、`f(x)/X/B` 引用定义原文；幂等与渲染零错误。
- `node test/note-projection.test.mjs` **343/343**、`definition-guide-completeness` 18/18、`note-html` 127/127、`note-reader` 65/65、`artifact-html` 130/130、`chapter-exercise-bank` 33/33、`chapter-exercise-route` 50、`arch-snapshot`、`check-routes`、`node scripts/build-client.mjs --out client.js`、`node scripts/build-host-ui.mjs` 与 `client-build` 16 全 exit 0。
- 真实只读 c19：最终投影 Markdown 21.5KB → `renderMarkdownHtml` 含 607 个 `.katex`、47 个 `katex-display`、**0 个 `katex-error`**；无头 Edge 截图 `h56-note-qa.png` / `h56-note-aligned.png` 可见阶乘/函数、定义字母与大括号对齐公式均为排版结果。真实 c17/c18 只读渲染仍有旧的 `\tag` 在行内导致的 1/7 个错误，与本次改动无关，未扩范围处理。
- 未重启真实 DSH、未跑全量；真实运行中的 note-html 来自 Host 内存代码，需重启后重新加载才生效。

## 风险/未覆盖

- 裸数学判定保持保守：普通英文单词、日期、地址、URL、PDF/OCR 等缩写不会被包；真正的英文散文里孤立的 `A`/`I` 仍可能被当作变量，这与既有答疑卡修复口径一致。
- 旧笔记投影每次即时生成，但运行中 DSH 仍需重启加载新 Host；客户端 iframe 里已打开的旧笔记 HTML 可能要重开/刷新。复杂 OCR 错的 TeX 命令（如 `\begin` 不配对）不由本轮猜测修复。
- 分栏规则与旧手册“向上滚即召回”的冲突已按用户 2026-12-21 裁决落到功能卡/README：单栏即时召回，分栏滚到顶召回。**2026-12-23 H89 再次裁决**：单栏也改为与分栏一致（真实上滑到逻辑顶才展开），本条旧口径已被 CB-56 取代。
