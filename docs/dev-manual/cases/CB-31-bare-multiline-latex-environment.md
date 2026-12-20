# CB-31 · 多行裸 `\begin{cases}` 公式整块显示成红色源码

- **状态**：已修（H41）；`html-render` 570 checks 全过，真实 c05 按节页已重建并确认含 `katex-display`/`pdfdesk-math-block`；**待用户重启 DSH 手测**。
- **关联功能卡**：[HTML 产物](../features/html-artifacts.md) · [章节习题](../features/exercises.md)

## 现场

用户 2026-12-21 截图：c05「习题六 第 5 题 含参数方程组的参数导数」题干中，初值问题的 `\begin{cases} … \end{cases}` 整块以红色原始 TeX 文字显示，未排版成公式；`\dfrac` 行之间有空白行。

## 根因

真实 `.pdfdesk/exercises/袁荣常微分方程/c05/index.json` 与 source 的 `thm-exr-5-s5.6.statement` 是：

```
设 $(x, y) = (x(t, \mu), y(t, \mu))$ 是初值问题
\begin{cases}
\dfrac{dx}{dt} = x + y, & x(0) = 1 + \mu, \\
\dfrac{dy}{dt} = 2x + \mu y^2, & y(0) = -2
\end{cases}
的解，求 ...
```

OCR/复制丢了公式外层的 `$$`。`html-render.js` 的 `wrapBareMathLines` 只检查“单个非空行”，第一行 `\begin{cases}` 与中间行分别被判定后原样输出；Markdown-it 不认识裸 LaTeX 环境，KaTeX 不参与 → 原始红字。

## 修复（H41）

- `src/host/html-render.js` `wrapBareMathLines`：循环改为带索引扫描；遇到以 `\begin{<env>}` 开头、缩进≤3、无 `$`/反引号/CJK 的行，向下找到同一块中结束的 `\end{<env>}`（中间行同样禁止 `$`/反引号/CJK/代码栅栏）；把整块按原行包在 `$$ … $$` 两行中（保留缩进），再交给现有 `prepareDocumentSource` → markdown-it → KaTeX。单行裸公式、已有 `$…$`/`$$…$$`、代码栅栏、含中文的正文不受影响。
- `src/host/routes/artifacts.js` `HTML_RENDERER_VERSION 31→32`、`src/host/chapter-exercise-home.js` `CHAPTER_BANK_RENDERER_VERSION 12→13`，旧产物和已缓存按节页自动重建。

## 防回归与验证

- `test/html-render.test.mjs` 新增 `bare multi-line cases environment becomes one KaTeX display block` → **570 checks exit0**（单行裸公式/代码围栏断言仍通过）。
- 真实 c05 重新生成 `sections/section-06.html`（renderer 13）：`katex-display=true, pdfdesk-math-block=true, hasRawCasesParagraph=false`；页面中 `.katex-error` 只出现在 CSS/脚本文本里，没有实际报错节点。复现脚本 `.dsh-scratch/probe-c05-cases.mjs`、重建脚本 `.dsh-scratch/rerender-c05.mjs`。
- 定向运行 `artifact-html` 128、`chapter-exercise-bank` 33、`chrome-autohide` 95（版本常量守卫）及 `node --check html-render.js`；按用户要求不跑全量。

## 风险

- 只修复“公式环境起止均成对且独占无中文纯公式块”的裸写；含中文 `\text{…}` 的裸环境不会自动包 `$$`（避免误吞正文），需要另见真实样本再扩展。
- 真实 DSH 窗口需重启后打开 c05 习题六第 5 题确认（本地已预热章节缓存）。
