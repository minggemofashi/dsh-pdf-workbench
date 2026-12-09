# 04 习题 PDF 格式（固定版式，照抄）

先读 `00_共同约定.md`（公式写法）。本文件只管 PDF：版式、结构、编译、没装 TeX 时怎么办。**流程**在 `03_习题解答.md`。

**一条铁律：版式只有一份。** 第 6 节模板整段照抄，只改书名、章名、题号、出处、题量。改一个字号、一条线、一个间距，就不再是「习题一 解答」那个样子了。

样板：`产物\代数学基础\c02\代数学基础 第二章 习题一 解答.pdf`（2026-12-02，7 页）。新出的每一份都应当和它长得一样。

---

## 1 什么时候出

- **习题对话默认出 PDF**，不用用户开口要；用户明确说「不要 PDF」才不出。
- **解答直接写进 PDF，对话里不重复**。对话只留一行：路径（+ 一句结构）。只有用户说「不要 PDF」时才把解答写在对话里。
- 用户追问「思路 / 步骤 / 为什么 / 哪里不会」时，在对话里答那一点（不整篇重贴）；答完问一句：**要不要把这几个点补进 PDF？** 要就补成对应题的 `aside`（补注 / 易错），或小结前的「疑问与易错」段，重编一遍覆盖同名 PDF。没讲过就不问。
- 用户只要答案 → 用「答案版」（第 5 节）：同一套题头与题干框，不出证明。
- 单题、整套都走这套版式；不要为「小题」另设计一版。

## 2 放哪、叫什么

```
产物\<书名>\c<NN>\<书名> 第<中文数字>章 习题<中文数字> 解答.pdf
                                        … .tex     （可选：自包含源码，和 pdf 同目录）
                                        … .md      （可选：与 PDF 同内容的 Markdown）
```

- `.tex` 和 `.md` 都是**可选**的：`.tex` 留着的意义是以后能重编，`.md` 只在要一份可检索文本时才出。c02 那份样板只有 `.md` + `.pdf`，不算违规。

- `c<NN>` 与分片文件名一致（`c02` = 第二章）。
- 书名、章名照分片文件名写，不加书名号。
- 中间文件（aux / log / 临时 pdf）只放 `缓存\pdfbuild\<组>\`，`<组>` 写成 `<书名>-c<NN>-习题<X>`（如 `代数学基础-c02-习题一`）；产物目录只留 tex / pdf / md。
- **文件名不许用通用名**。`handout.tex` / `main.tex` / `doc.pdf` 这类名字会让两个会话的构建目录撞在一起（aux、log 互相覆盖），也会让渲染缓存分不清页图是谁的。tex 与产物同名：`代数学基础 第二章 习题一 解答.tex`。
- 同名覆盖，不建 v2、不建「修订版」。

## 3 版式（数值固定）

| 项 | 值 |
| --- | --- |
| 纸张 / 字号 | A4，11pt，`ctexart` |
| 页边距 | 左右 2.35cm，上 2.75cm，下 2.3cm；`headsep=0.45cm`，`footskip=0.9cm` |
| 行距 / 缩进 | `\linespread{1.38}`，首行缩进 2em，段距 `0.22em` |
| 主色 `acc` | `RGB(28,52,94)` |
| 浅底 `soft` | `RGB(244,244,241)` |
| 线灰 `ln` | `RGB(175,175,175)` |
| 副字 `dk` | `RGB(90,90,90)` |
| 页眉 | 左：书名 第X章 章名；右：习题X 解答；小号灰字 + 0.4pt 灰线；**首页无页眉** |
| 页脚 | 居中页码，小号灰字 |
| 题头 | 三行居中（书名 · 章节／习题X 解答／出处 ｜ 题量）+ 1.1pt 主色横线 |
| 节标题 | 主色黑体 large，编号 + 0.75em 间距，下接 0.4pt 灰线 |
| 题干框 | 浅底、左缘 2.2pt 主色竖条、圆角 1.2pt、内边距 7/5pt、段前后 3/7pt；**可跨页**（`breakable`，见 §4） |
| 补注框 | 同题干框，左缘改灰线；同样**可跨页** |
| 说明 | 主色黑体「说明」，不套框 |
| 证明 | 黑体「证明」+ 空隙，结尾右端 □ |
| 小结 | 三列表（题／关键工具／结论），**列宽固定 `c / >{\raggedright\arraybackslash}p{5.0cm} / X`**，小号、5pt 列距 |

## 4 结构（从上到下）

Typst 版的对应写法在 §8 模板里：`= 题名`、`#stmt[…]`、`#prf[…]`，语义与下面一致。

1. **题头**：`\handouttitle` 五个参数。
2. **记号段**（可选）：`\noindent\textbf{记号}\quad{} 符号含义…`，写符号含义和本章编号口径；没有就整段删掉。`\quad` 后紧跟汉字时一律写 `\quad{}`（见 §7.1 第一条）。
3. **每题一节**：`\sect{中文短题名}` → `stmt` 题干 → `prf` 证明 → `note` 说明 → `aside` 补注（按需）。
   - 题名 ≤ 18 字，点出这题在证什么（「四元域的结构」），不写「第 3 题」。
   - 题干**完整抄书**，一个字不省；多问用（i）（ii），分情况用（a）（b）。
   - **一题一个 `prf`**。题干有 (a)–(f) 六问也只用一个证明环境，内部用（a）（b）分段；**不要每问一个 `prf`**——否则 □ 变成 6 个，§9 的「□ 数 = 题数」立刻对不上，只能回头合并结构重编重渲。
   - 步骤编号用（1）（2）（3）；证完不写「证毕」——□ 已经说明。
   - 计算题用 `sol` 环境（黑体「解」，不带 □）；一题里既有小问又是计算，也只用这一个 `sol`。
   - 题干长到一页：**让它断页**（模板已带 `breakable`，短题干看起来完全一样），不要为了不断页去改字号、行距、边距。
   - 补注要跟着题干走：在 `\begin{aside}` 前加 `\Needspace{6\baselineskip}`，避免只剩一两行翻页。
   - 题里有图：按 03 的渲页／网格／裁图流程取图，`\includegraphics` 写死相对路径，宽度 ≤ `0.8\linewidth`。
   - **引号写全角**：中文里的引号一律「“…”」；ASCII 的双引号 `"` 在 ctex 里会渲染成两个右引号，编完才发现就只能事后正则修三份文档。
4. **要点小结**（≥ 3 题才有）：三列表 + 一段「主线」（2–3 行，把这组题串成一个意思）。列宽照 §3 的 `c / p{5.0cm} / X`，**不要自己试宽度**——那是这份版式里唯一需要试的地方，试一次就是一轮重编。
5. `\end{document}`。

## 5 答案版（用户只要答案）

题头、题干框、页眉页脚全同；题干后直接编号列表，不出证明、不出小结：

```latex
\begin{stmt}
习题 4.2：求下列各题。
\end{stmt}

\begin{enumerate}[leftmargin=2.4em,itemsep=3pt]
\item $x=2$
\item $y'=3x^{2}-3$，驻点 $x=\pm1$
\item 存在，$\xi=\tfrac{1}{2}$
\item 最大值 $4$（$x=2$ 处），最小值 $0$（$x=0$ 处）
\end{enumerate}
```

## 6 模板（整段照抄）

**版式头**（从 `\documentclass` 到 `\handouttitle` 定义，一个字不改）：

```latex
% =====================================================================
%  习题解答 PDF 通用版式（与《代数学基础》第二章 习题一 解答 逐项一致）
%  除书名、章名、题量外，不要改本文件里的任何数值。
%  写作提醒：控制词后紧跟汉字会拼成一个不存在的命令（\quad课本 → \quad课本，
%  报错 Undefined control sequence）。要断开：`\quad{}课本` 或 `\quad\ 课本`。
% =====================================================================
\documentclass[11pt,a4paper]{ctexart}
\usepackage[left=2.35cm,right=2.35cm,top=2.75cm,bottom=2.3cm,headsep=0.45cm,footskip=0.9cm]{geometry}
\usepackage{amsmath,amssymb,amsthm,mathtools}
\usepackage{booktabs,tabularx}
\usepackage{xcolor}
\usepackage{fancyhdr}
\usepackage{titlesec}
\usepackage[most]{tcolorbox}
\usepackage{enumitem}
\usepackage{needspace}

\definecolor{acc}{RGB}{28,52,94}
\definecolor{soft}{RGB}{244,244,241}
\definecolor{ln}{RGB}{175,175,175}
\definecolor{dk}{RGB}{90,90,90}

\linespread{1.38}
\setlength{\parindent}{2em}
\setlength{\parskip}{0.22em}
\allowdisplaybreaks

% ---------- 版面 ----------
\pagestyle{fancy}
\fancyhf{}
\fancyhead[L]{\footnotesize\color{dk}\bookline}
\fancyhead[R]{\footnotesize\color{dk}\setname\ \ 解答}
\renewcommand{\headrulewidth}{0.4pt}
\renewcommand{\headrule}{\hbox to\headwidth{\color{ln}\leaders\hrule height \headrulewidth\hfill}}
\fancyfoot[C]{\footnotesize\color{dk}\thepage}

\titleformat{\section}{\color{acc}\heiti\large}{\thesection}{0.75em}{}%
  [\vspace{-0.35em}{\color{ln}\rule{\linewidth}{0.4pt}}]
\titlespacing*{\section}{0pt}{1.15em plus .2em minus .1em}{0.55em}

% ---------- 环境 ----------
% 题干框：浅底 + 左侧主色竖条
% breakable：长题干可以跨页；短题干看起来与不跨页完全一样。不要为一个题改版式。
\newtcolorbox{stmt}{
  enhanced, breakable, colback=soft, colframe=soft, boxrule=0pt, arc=1.2pt,
  borderline west={2.2pt}{0pt}{acc},
  left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=3pt, after skip=7pt
}

% 证明：黑体「证明」+ 右端 □
\newenvironment{prf}{\noindent{\heiti 证明}\quad\ignorespaces}%
  {\unskip\nobreak\hspace{0.6em}\hfill$\square$\par\medskip}

% 解：计算题用，不带 □
\newenvironment{sol}{\noindent{\heiti 解}\quad\ignorespaces}%
  {\par\medskip}

% 补注框：浅底 + 左侧灰竖条（补注 / 延伸 / 易错）
% breakable 同上；长补注前加 \Needspace{6\baselineskip}，别让它在页底断成孤行。
\newtcolorbox{aside}{
  enhanced, breakable, colback=soft, colframe=soft, boxrule=0pt, arc=1.2pt,
  borderline west={2.2pt}{0pt}{ln},
  left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=4pt, after skip=6pt
}

\newcommand{\note}[1]{\par\smallskip\noindent{\heiti\color{acc}说明}\quad #1\par}
\newcommand{\sect}[1]{\Needspace{7\baselineskip}\section{#1}}
\newcommand{\cl}[2]{\left[\frac{#1}{#2}\right]}
\newcommand{\id}[1]{\langle #1\rangle}

% ---------- 题头 ----------
% \handouttitle{页眉行}{题头首行}{习题X}{出处}{题量与题型}
%   页眉行   = 书名\ \ 第X章\quad 章名
%   题头首行 = 书名\ \ ·\ \ 第X章\quad 章名
\newcommand{\bookline}{}
\newcommand{\setname}{}
\newcommand{\handouttitle}[5]{%
  \renewcommand{\bookline}{#1}%
  \renewcommand{\setname}{#3}%
  \thispagestyle{empty}%
  \begin{center}
  {\small\color{dk}#2}\\[6pt]
  {\heiti\LARGE #3\quad 解答}\\[7pt]
  {\small\color{dk}#4\quad|\quad #5}
  \end{center}
  \vspace{-2pt}
  {\color{acc}\rule{\linewidth}{1.1pt}}
  \vspace{2pt}\par
}
```

**正文骨架**（自包含的一份 `<书名> 第<中文数字>章 习题<中文数字> 解答.tex`：上面版式头整段在前，下面从这里接着写）：

```latex
\begin{document}

% ===== 题头：页眉行 / 题头首行 / 习题X / 出处 / 题量 =====
\handouttitle
  {代数学基础（下册）\ \ 第二章\quad 环}
  {代数学基础（下册）\ \ ·\ \ 第二章\quad 环}
  {习题一}{书页 50（物理 p.59）}{共 7 题，全部为证明题}

% ===== 记号段（可选，没有就整段删掉） =====
\noindent\textbf{记号}\quad $\operatorname{ch}R$ 为环的特征，$U(R)$ 为单位群，……均指 \S2.1 中的编号。

% ===== 每题一节 =====
\sect{特征 $p$ 域的 Frobenius 公式}

\begin{stmt}
设 $F$ 是特征为素数 $p$ 的域，$x,y\in F$，$m\in\mathbb{Z}^{+}$。证明
\[
(x\pm y)^{p^{m}}=x^{p^{m}}\pm y^{p^{m}}.
\]
\end{stmt}

\begin{prf}
分三步。

（1）先做 $m=1$。由二项式定理，……
\end{prf}

\note{只用到「交换环 $+$ 特征 $p$」；……}

\begin{aside}
{\heiti\color{acc}补注}\quad{\heiti 为什么 $p\mid\binom{p}{i}$ 就让这一项为零？}

……
\end{aside}

% ===== 要点小结（≥3 题） =====
\Needspace{14\baselineskip}
\noindent{\color{acc}\heiti\large 要点小结}\par\vspace{0.55em}

\begin{center}
\small
\setlength{\tabcolsep}{5pt}
\begin{tabularx}{\linewidth}{@{}c >{\raggedright\arraybackslash}p{5.0cm} X@{}}
\toprule
题 & 关键工具 & 结论\\
\midrule
1 & $p\mid\binom{p}{j}$；$t\mapsto t^{p}$ 为环同态 & $(x\pm y)^{p^{m}}=x^{p^{m}}\pm y^{p^{m}}$\\
\bottomrule
\end{tabularx}
\end{center}

\smallskip
三条主线：……

\end{document}
```

## 7 编译

**先定引擎**：看插件 设置 → 环境 →「PDF 排版引擎」，不要自己按 PATH 猜。

**也不要用别的会话里抄来的绝对路径。** `xelatex` 一律用 PATH 上的那个（`where xelatex` 现查）；`E:\app\latex\…` 这类旧路径早就没了，照抄只会白编一遍。路径变了就重新 `where`，不要猜。

| 设置里是 | 用哪套 |
| --- | --- |
| 自动 | `xelatex` 可用就用 LaTeX（第 6 节）；不可用才用 Typst（第 8 节） |
| LaTeX | 一律第 6 节；本机没有 `xelatex` 就停下来告诉用户「排版引擎不可用」，不要偷偷换 Typst |
| Typst | 一律第 8 节；不要写 `.tex`、不要跑 `xelatex` |

这条对**习题**生效；导读走 `article_pdf`（`layout: "handout"`，同一个引擎设置，见 `05_导读.md`）。别再装第二个 TeX 发行版。

**没有 TeX 也能用**：一键安装包不带 TeX，也不承诺装。默认「自动」会在没有 `xelatex` 时走第 8 节 Typst，整条链路可用；LaTeX 只是输出质量更高的一档，不是前提。只有把设置手动选成「LaTeX」而本机又没有 `xelatex` 时，才按上表停下来说明，不要偷偷更换引擎。

LaTeX：

```powershell
$根 = (Get-Location).Path
$名 = "代数学基础 第二章 习题一 解答"

& "$根\工具\py.cmd" "$根\工具\pdfkit.py" build "$根\产物\代数学基础\c02\$名.tex" --book 代数学基础 --chapter 02
```

- `--book` / `--chapter` 决定落点：`产物\<书>\c<NN>\<tex 词干>.pdf`，**不用再 Copy-Item**；`--chapter` 收 `02` 或 `c02`。不给就用 tex 同目录。
- `build` 一次做完：两遍 `xelatex`、解析日志、跑成品检查，返回 `{ok, deliverable, pages, errors[{line,message,hint}], overfull[], checks, blockers}`。tex 与 pdf 留在产物目录，aux/log 自动收进 `缓存\pdfbuild\<tex 词干>`（`--aux-dir` 可改）。
- **失败时它删掉残片 PDF**，并在 `stale_pdf` 里点名「同名旧 PDF 还在，但那是上一次的」——别把旧文件当本次结果。
- **`ok: false` 就先改 `errors[].line` 那一行，不要打开 PDF。** TeX 停在报错处时，已经排出的页仍会被写成 PDF——那是一份十几页的残片，看起来正像「内容丢了」，会骗人多查几轮。
- **`deliverable: false` 时看 `blockers`**：它列的是「编译过了但还不能交」的成品问题，不用再自己拼版找：
  | `checks` | 查什么 | 常见改法 |
  | --- | --- | --- |
  | `quotes` | 中文里出现 ASCII `"` | 改成「“…”」 |
  | `squares` | □ 数 ≠ `\begin{prf}` 数 | 多问合并成一个 `prf`；计算题用 `sol` |
  | `orphan_headings` | 某页最后两三行是节标题 | 标题前加 `\Needspace{7\baselineskip}`（`\sect` 已带）；或在该题开头断开 |
  | `overfull` | 有 ≥1pt 的 Overfull | 调断行或改用 `aligned` |
  | `pages` | 不在 3–12 页 | 超过 12 页拆成「习题一」「习题二」（只提示，不拦） |
- 页数以 `build` 返回的 `pages` 为准，不要自己点页面数。
- 改 `.tex`，**不改模板**（`breakable` 已经在模板里，不算改模板）。

手动兜底（没有 `py.cmd` / 没有 poppler 时）：

```powershell
$产 = "$根\产物\代数学基础\c02"
Push-Location $产
xelatex -interaction=nonstopmode -halt-on-error -file-line-error "$名.tex"   # 第 1 遍
xelatex -interaction=nonstopmode -halt-on-error -file-line-error "$名.tex"   # 第 2 遍（\eqref 要用）
Pop-Location
# 退出码非 0：先删掉 "$产\$名.pdf" 再改，不要拿残片当成品；aux/log 事后挪进 缓存\pdfbuild\
```

- 有 `latexmk`：`latexmk -xelatex -interaction=nonstopmode "$名.tex"` 一遍即可（自动重跑）。
- 只有 `tectonic`：`tectonic "$名.tex"`（自动重跑；第一次联网拉包）。
- 报错只看 `.log` 里最后一个以 `!` 开头的行；改 `.tex`，不改模板。
- 警告要处理：`Overfull \hbox` 调断行或改用 `aligned`，不许带出页面。
- 编译失败不重裁图、不重排公式结构，只改报错那一行。

### 7.1 报错对照（`build` 的 `hint` 就是按这张表判的）

| 日志里 | 真因 | 改法 |
| --- | --- | --- |
| `Undefined control sequence`，跟着 `<recently read> \quad课本` | 控制词把后面的汉字吃进了命令名 | `\quad{}课本` 或 `\quad\ 课本`；**任何** `\命令` 后紧跟汉字同理 |
| `Undefined control sequence`，跟着 `<recently read> \quadpi` | 少了一个 `\` 或空格 | `\quad\pi` |
| `Missing $ inserted` | 正文里裸着 `_ ^ & \` | 包进 `$…$` |
| `File 'xxx.sty' not found` | 缺宏包 | `tlmgr install xxx` |
| `Missing character: There is no …` | 字体缺这个字形（`□`、`⟨` 最容易缺） | 换命令写法（`\langle`）或换字体 |
| `Overfull \vbox (N pt too high)`，N 很大 | **一个不可断的盒子比页面还高，超出的部分被直接裁掉** | 题干/补注框要 `breakable`（模板已带）；长表格或超长行间公式拆两段 |
| 有 `!`，但产物目录里还有 PDF | TeX 只排到出错处，后续页面根本没生成 | 残片：删掉再看报错，不要比对页数 |

## 8 没有 LaTeX 时：用 Typst（插件现成）

插件已经带 Typst：设置 → 环境 →「安装 Typst」一键下载，装好后在
`%LOCALAPPDATA%\dsh-pdf-workbench\typst\typst.exe`。查找顺序与插件一致：
`工具\typst\typst.exe` → `%LOCALAPPDATA%\dsh-pdf-workbench\typst\typst.exe` → PATH 上的 `typst`。
**不要再 winget / 单独装一套**，插件里那个就是给这条流程用的。

版式还原约九成：题头、题干框、证明 □、说明、补注框、页眉（首页隐藏）、页码、小结表都在。已知差异：

1. 数学字体是 Typst 自带的 New Computer Modern，与 LaTeX 的 Latin Modern 字形略有差别；
2. 行间公式默认不编号；要编号时 `#set math.equation(numbering: "(1)")` 会给**这一节所有**行间公式编号（LaTeX 只编被引用的那几条），这是已知差异，别硬追；
3. 行距 / 缩进接近但不逐像素一致，页数可能差一页；
4. LaTeX 的 `\quad`、`\ ` 这类间距换成 `#h(1em)`；`\text{…}` 换成 `"…"`；`\operatorname{…}` 换成 `op("…")`；`\binom` → `binom`，`\pmod` → `quad mod`。

模板（照抄，只改「本讲信息」五行）：

```typst
// ===== 版式参数（固定，不改）=====
#let acc = rgb("#1c345e")
#let soft = rgb("#f4f4f1")
#let ln = rgb("#afafaf")
#let dk = rgb("#5a5a5a")
#let bodyfont = ("SimSun", "Microsoft YaHei")
#let headfont = ("SimHei", "Microsoft YaHei")

// ===== 本讲信息（只改这五行）=====
#let bookline = [书名（下册）#h(1.2em)·#h(1.2em)第二章#h(0.9em)章名]
#let headline = [书名（下册）#h(1em)第二章#h(0.9em)章名]
#let setname = [习题一]
#let source = [书页 50（物理 p.59）]
#let summary = [共 7 题，全部为证明题]

#set page(
  paper: "a4",
  margin: (left: 2.35cm, right: 2.35cm, top: 2.75cm, bottom: 2.3cm),
  header: context {
    if counter(page).get().first() == 1 { return }
    set text(size: 9pt, fill: dk, font: bodyfont)
    grid(columns: (1fr, auto), align: (left, right), headline, [#setname#h(1em)解答])
    v(-3pt)
    line(length: 100%, stroke: 0.4pt + ln)
  },
  footer: context {
    set text(size: 9pt, fill: dk, font: bodyfont)
    align(center, counter(page).display("1"))
  },
)

#set text(font: bodyfont, size: 11pt, lang: "zh", region: "cn")
#set par(
  justify: true,
  leading: 0.55em,
  spacing: 0.5em,
  first-line-indent: (amount: 2em, all: true),
)
#set math.equation(numbering: none)

#set heading(numbering: "1")
#show heading.where(level: 1): it => context {
  let num = if it.numbering != none {
    numbering(it.numbering, ..counter(heading).get())
  }
  block(
    above: 1.15em,
    below: 0.55em,
    {
      text(font: headfont, size: 13.2pt, fill: acc)[#num#h(0.75em)#it.body]
      v(-0.15em)
      line(length: 100%, stroke: 0.4pt + ln)
    },
  )
}

#let prf(body) = block(above: 0.5em, below: 0.7em)[
  #text(font: headfont)[证明]#h(0.8em)#body#h(1fr)#box[□]
]
#let sol(body) = block(above: 0.5em, below: 0.7em)[
  #text(font: headfont)[解]#h(0.8em)#body
]
#let note(body) = block(above: 0.5em, below: 0.3em)[
  #text(font: headfont, fill: acc)[说明]#h(0.8em)#body
]
#let stmt(body) = block(
  width: 100%,
  fill: soft,
  inset: (left: 9.5pt, right: 7pt, top: 5pt, bottom: 5pt),
  stroke: (left: 2.2pt + acc),
  radius: 1.2pt,
  above: 4pt,
  below: 7pt,
  body,
)
#let aside(body) = block(
  width: 100%,
  fill: soft,
  inset: (left: 9.5pt, right: 7pt, top: 5pt, bottom: 5pt),
  stroke: (left: 2.2pt + ln),
  radius: 1.2pt,
  above: 5pt,
  below: 6pt,
  body,
)

// ===== 题头（不动）=====
#align(center)[
  #text(size: 9pt, fill: dk)[#bookline] \
  #v(7pt)
  #text(size: 17.5pt, weight: "bold", font: headfont)[#setname#h(1em)解答] \
  #v(8pt)
  #text(size: 9pt, fill: dk)[#source#h(1.4em)|#h(1.4em)#summary]
]
#v(-1pt)
#line(length: 100%, stroke: 1.1pt + acc)
#v(3pt)

// ===== 记号（可选，没有就删掉这一行）=====
#par(first-line-indent: 2em)[#strong[记号]#h(0.8em)写符号含义与编号口径。]

// ===== 每题一节 =====
= 中文短题名

#stmt[
  完整抄题干。多问用（i）（ii）。

  $ a + b = c $
]

#prf[
  （1）第一步。

  $ x + y = z $

  （2）第二步。
]

#note[方法要点 / 边界情形，一句话。]

#aside[
  #text(font: headfont, fill: acc)[补注]#h(0.8em)#text(font: headfont)[补什么，写成疑问句。]

  正文。
]

// ===== 要点小结（≥3 题）=====
#block(above: 1em, below: 0.55em)[#text(font: headfont, size: 13.2pt, fill: acc)[要点小结]]

#align(center)[
  #set text(size: 10pt)
  #table(
    columns: (auto, 1fr, 1.5fr),
    align: (center, left, left),
    stroke: none,
    table.hline(stroke: 0.8pt),
    [题], [关键工具], [结论],
    table.hline(stroke: 0.4pt),
    [1], [工具], [结论],
    table.hline(stroke: 0.8pt),
  )
]
```

编译：

```powershell
$typst = "$env:LOCALAPPDATA\dsh-pdf-workbench\typst\typst.exe"
& $typst compile "$组\<书名> 第<中文数字>章 习题<中文数字> 解答.typ" "$根\产物\<书名>\c<NN>\<标题>.pdf"   # 一次即可，Typst 自动重跑
```

Typst 不受 §7.1 第一条影响（没有「控制词吃汉字」这回事），但 `#h(1em)` 前后同样要留空格。

字体想换：改模板顶部的 `bodyfont` / `headfont`（默认 SimSun / SimHei，与 LaTeX 版一致）；想跟读版统一用雅黑，就把它们改成 `"Microsoft YaHei"` / `"Microsoft YaHei"`。

**要 100% 版式再补 TinyTeX**（约 100 MB，真 XeTeX，吃同一份 LaTeX 模板）：

- 官方脚本：`irm https://yihui.org/tinytex/install-bin-windows.ps1 | iex`
- 补包：`tlmgr install ctex tcolorbox titlesec fancyhdr needspace mathtools booktabs tabularx enumitem`
- 装完把 `bin\windows` 加进 PATH，第 7 节命令一字不改。

TeX Live 已装但缺包：`tlmgr install <包名>`。**不要**退回纯 Markdown 或贴图。

## 9 自检（交付前逐条）

- [ ] `pdfkit.py build` 返回 `ok: true` 且 **`deliverable: true`**（`blockers` 为空）。**`ok: false` 时绝对不看 PDF**：残片已被删，同名旧 PDF 会在 `stale_pdf` 里点名，别误当成这一版。
- [ ] 页数在 3–12 页（用 `build` 的 `pages`，不要手点）；超过 12 页考虑拆成「习题一」「习题二」两份。**页数比预期少**先看 log 有没有 `Overfull \vbox`——那是内容被裁，不是渲染缓存串了。
- [ ] 首页：题头三行 + 1.1pt 横线；第 2 页起有页眉（左书名、右习题名）、页码居中。
- [ ] **□ 的总数 = 题目数**（不是小问数）。一题一个 `prf` → 一个 □；多问合并成一个 `prf`；计算题用 `sol`，不计 □（`build` 的 `checks.squares` 已经替你数了）。
- [ ] 没有 `??`（未解析的交叉引用）、没有孤立空行、没有首页半页空白（长题干应当正常跨页，不是被挤到下一页）。
- [ ] `Overfull \hbox` 为 0 或已处理（Typst 版看编译告警里有没有 overflow）。
- [ ] Typst 版：首页无页眉、第 2 页页码是 2；题干框左缘是主色、补注框左缘是灰线。
- [ ] 看图**只看三页**：首页、公式最密的一页、末页。逐页看完整份是纯浪费；页底孤儿标题、□ 数、引号、页数都已在 `build` 的 `checks` 里，这三页只用来看版式。

## 10 笔记 callout（导读 / 章笔记）

导读与章笔记用 **callout 块**排版；习题仍按第 3–6 节的 `stmt`/`prf`/`note`/`aside`，两套不混用。
转换器：`tools/md2tex.py`、`tools/md2typst.py`（LaTeX 与 Typst 两边同一套语义）。

**三层**：参考层（定义 / 定理 / 公式）与辅助层（情景 / 注意 / 问题）装框；**推演层（例子 / 证明 / 推导）不装框**，只有染色的标题行加普通段落——页面上要能看出「框—留白—框」的节奏，**同一类型的框连续不超过 2 个**（例子 / 证明 / 推导不算框）。**例外**：书里同一页连续 ≥3 个定义时按书序连排、视为合规（不为凑节奏拆开或合并定义）。

### 10.1 语法

```
> [!类型] 标题
> 正文（可多段：空行写一个 `>`；支持 $…$、$$…$$、列表、加粗、表格）
```

- 一个 `>` 块一个 callout；**相邻两个 callout 之间不必空行**，下一行带 `[!类型]` 就另起一块。
- 标题可省：省了只印类型名（证明/推导本来就没有标题）。
- 没有 `[!类型]` 的普通引用块按原来的引用样貌排，不变成 callout。

### 10.2 类型与前缀

| 类型 | 标题前缀（转换器自动加） | 例 |
| --- | --- | --- |
| `章首` | 无（标题即结构名） | `> [!章首] 第二章 结构` |
| `定义` | `定义：` | `> [!定义] 迹` |
| `定理` | `定理：` | `> [!定理] 命题 1` |
| `引理` | 无（标题照写编号，如「引理 4.1.2 …」） | `> [!引理] 引理 4.1.2（多项式环的泛性）（p.112–113）` |
| `推论` | 无（标题照写编号，如「推论 4.1.5 …」） | `> [!推论] 推论 4.1.5（基）（p.114–115）` |
| `公式` | `公式：` | `> [!公式] 小角近似下的运动方程` |
| `例子` | `例子：` | `> [!例子] $S_3$ 置换表示` |
| `例` | 同 `例子`（`例子：`；`例` 是简写） | `> [!例] 例（p.111）` |
| `情景` | `情景：` | `> [!情景] 单摆` |
| `证明` | 无（固定印「证明」） | `> [!证明]` |
| `推导` | 无（固定印「推导」） | `> [!推导]` |
| `注意` | `注意：` | `> [!注意] 前提不能丢` |
| `问题` | `问题：` | `> [!问题] 还没想明白` |

- `引理` / `推论` 与 `定理` 同一种蓝框（boxB），不是新框；标题本身写书上的编号，转换器不再补「引理：」「推论：」，避免出现「引理：引理 4.1.2」。
- `命题` 是 `定理` 的旧写法，`例` 是 `例子` 的简写，都完全等价；其它未知类型不静默——打 `warning: unknown callout type '…'`，标题保留、正文按普通段落排（见 §10.8）。
- **分割线**：只在 `定理` / `公式` 块之前（整篇第一个块除外），即一组命题结束时。
- 证明 / 推导：**不装框**（留白层），标题「证明」用主色、正文即普通段落、末尾右对齐 `□`；块前块后各 8pt。

### 10.3 视觉参数（不要改）

| 类型 | 底色 / 边框 | 左侧竖条 | 标题色 |
| --- | --- | --- | --- |
| 章首 | `233,239,249`；上下各 1.0pt 主色横线，无左竖条 | — | `28,52,94` |
| 定义 | `243,244,246` | `130,135,145` | `40,48,64` |
| 定理 | `228,237,251` | `28,52,94` | `28,52,94` |
| 公式 | 白底 + 0.8pt 主色边框 | — | `28,52,94` |
| 例子 | **不装框**（留白层）：标题 `例子：` 用绿色 `52,88,58`，正文即普通段落 | — | `52,88,58` |
| 情景 | `252,240,235` | `170,110,90` | `140,80,55` |
| 注意 | `252,246,233` | `168,132,58` | `118,90,32` |
| 问题 | `246,241,248` | `118,96,140` | `82,62,102` |
| 荧光 | `255,241,173` | — | — |

框：圆角 1.2pt、左竖条 2.2pt、左右内边 7pt、上下 5pt、段前段后 4pt。
章首框内边 10pt/8pt、段前 6pt 段后 8pt；公式框内边 8pt。

### 10.4 荧光（`==…==`）两种形态

- **嵌在句子里** → 行内荧光。**按引擎特性走**：Typst 的 highlight 能断行，长句照排；LaTeX 的 `\colorbox` 不能断行（`soul` 在 xelatex+中文下报 `Reconstruction failed`），所以**超过约 25 字的行内荧光会自动改排成居中色带**。写的时候不必数汉字。
- **单独成段**（整段只有一个 `==…==`）→ 居中色带，可跨页。LaTeX 用 `hlblock`，Typst 用 `hl-band`。

### 10.5 表格

- booktabs 三线（`toprule`/`midrule`/`bottomrule`），**不要竖线**；
- **最长的那一列独占剩余宽度**（`X` / `1fr`），其余列用自然宽（`c` / `auto`）——不要所有列都给 `X`；
- 字号小一号（`\small` / 0.95em）、行高 1.25；
- 表格可以放进任意 callout（含章首），宽度按容器内宽算；
- 对齐标记 `:--:` 暂时忽略（列对齐由转换器定）。

### 10.6 书签

- 每个 callout 在框**之前**输出一个书签，层级按块类型：
  - `章首`：**0 级**；
  - `定义` / `定理` / `引理` / `推论` / `公式` / `情景` / `注意` / `问题`：**1 级**；
  - `例子` / `例` / `证明` / `推导`：**2 级**（留白层）。
- 书签名 = `类型：标题`（章首就是标题本身；证明/推导没有前缀，标题照写）；
- LaTeX 走 `\pdfbookmark`（0/1/2 级），Typst 走一颗不可见的 `heading(level: 1/2/3)`（编号从 1 起，语义相同：章首 → 框 → 例子/证明）；两边的面板嵌套关系一致，不是平铺；
- 效果：PDF 书签面板能按「章首 → 定理类/框 → 例子/证明」三级列出，点击跳转；章首表里的节号因此可当目录用。

### 10.7 顺序与留白（验收用）

- **顺序**：所有块严格按书页顺序排列——先出现的在前，同一页按书上出现次序；**不许按类型归堆**（把定义排一起、引理排一起就是错）。
- **页码**：每块标题后带 `（p.N）`，N 是**书页**（不是 PDF 页序）；没有页码的块视为不合格。顺序以这个页码为准，不以 PDF 页序为准。
- **跟随块**（例子 / 证明 / 推导）：页码写**它所服务那个定理的陈述页**，不是例子 / 证明印在哪一页。
  - `证明` / `推导` 的标题记陈述页；证明在别的页时，正文写「证明见 p.N（有编号时写编号）」，**不要把证明页写进标题**。理由：书签要挂在它所证明的定理下面，写成证明页会让面板倒序（4.3 真机：推论 4.3.3 在 p.121，证明却写成 p.124 习题三 1）。
  - `例子` 同理，页码跟着它服务的定理走。
- **节末块**：`缺口` 用**本节起始页**；`出处` 列本节引用的页码（可写范围，如 `p.121–124`）。这两类不是书页位置标记，自动验收不拿它们判降序。
- **留白**：例子 / 证明 / 推导不装框；块前块后 8pt，左右边界与正文对齐（不再有内缩）。
- **自动验收**：`python tools/check_block_order.py <PDF>` 把书签里的「类型：标题（p.N）」连同 PDF 页号列成表，普通块的书页页码非降序才算过；`证明` / `推导`、`缺口` / `出处` 按上面的规则跳过降序（仍要求有页码），缺页码的块会被点名。

### 10.8 分段与插图

- **三档间距**（要能一眼分出）：行距 1.5；块内段距 **0.6em**；块间 **10pt**；块标题与正文 **3pt**；列表项间距 **0.3em**；留白块（例子/证明）前后 **8pt**。
- **偏好（工具不机检、违反不报错）**：每个块内 ≤3 段，每段 ≤4 行（约 120 字）；例子块可以有 4–6 段；篇幅跟内容走，不设页数上限。**硬约束**（转换器/`article_pdf` 会检查）：块顺序与页码、callout 语法、**callout 里不放表格**、连续框 ≤2（书里同页连续 ≥3 个定义除外）、正文不写 `**`/`*`/`①②③`、文件行原样贴。
- **定义 / 定理的条件逐行写**（（i）（ii）或清单，每条一行），**不放进表格**；表格只用在章级正文（章首结构表）。理由：callout 里的表格不能跨页，整块会被推到下一页。
- **每个定理 / 引理 / 推论都要一个例子**：在最小具体实例上把该定理的证明跑通（书上没有就自己造，取最小的域、最简单的多项式；书上有的先自己算一遍，印错就另加一条 `[!注意]` 给出正确式子）；写 3–6 行白文、连贯叙述，**不要**「做什么 / 凭什么 / 得到什么」这类模板，也不要逐句编号；证明的第一句接上这个例子。
- **高亮**：证明的关键一步、最容易漏的条件用 `==…==` 标出，每节 2–3 处；标在句子中间就控制在 25 字内（超过会被自动改排成居中色带），整句 / 整段就单独占一行写 `==…==`（语法见 §10.4）。
- **编号行自成一段**：行首是（i）/（1）/①/【1】 时另起一段（`NUMBERED_LINE_RE`），不并在上一段末尾。
- **不许静默丢内容**：`**粗体**` → `\textbf{}`、`*斜体*` → `\emph{}`；`①–⑳` 换圆圈数字（字体缺字形会渲成乱码）；未知 callout 类型打 `warning: unknown callout type '…'` 并按普通段落排、标题保留。
- warning 由 `article_pdf` 在结果里回报（转换器写 `<pdf>.warn` sidecar，`dry_run` 同样回报）；**编译失败**时转换器写 `<pdf>.err` sidecar，`article_pdf` 把里面的 Typst / XeLaTeX 原话带进报错（Host 用 `stdio: 'ignore'` 起 Python，stderr 到不了模型）。
- **不出图**（2026-12-09 起停用）：不调 `figure_render`、不留图占位、不写 ASCII 图、不手写 TikZ；域塔 / 包含链用文字或表格讲清。（原来那几条插图规则保留在 `05_导读.md`，当前同样停用。）

