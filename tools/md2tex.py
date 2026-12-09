"""Render the CRT markdown with LaTeX (XeLaTeX + ctex) into one PDF per chapter."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys

SRC = ""
# 设成 `<输出>.warn` 后，warn() 同时写进这个文件（Host 读它给模型看）。
WARN_PATH = ""
# 设成 `<输出>.err` 后，编译失败的分支把报错写进这个文件（Host 读它给模型看）。
ERR_PATH = ""
BOOK = "中国剩余定理"
OUT = os.path.join("samples", "分片", BOOK)
WORK = os.path.join("build", "tex")
MANIFEST = os.path.join("samples", "manifest.json")
XELATEX = os.environ.get("XELATEX") or shutil.which("xelatex") or "xelatex"

CHAPTERS = [
    ("c01", "第0章_导读", "0. 导读：先看四张面孔"),
    ("c02", "第1章_古题_孙子算经到秦九韶", "1. 一道古题：从《孙子算经》到秦九韶"),
    ("c03", "第2章_整数版本", "2. 整数版本"),
    ("c04", "第3章_环论版本", "3. 环论版本：《代数学基础》§2.4"),
    ("c05", "第4章_多项式版本", "4. 多项式版本：《高等代数学》§5.3"),
    ("c06", "第5章_群论版本", "5. 群论版本"),
    ("c07", "第6章_统一结构", "6. 统一的结构：CRT 到底在说什么"),
    ("c08", "第7章_回望", "7. 回望：从“物不知数”到“单位分解”"),
    ("c90", "附录_教材页码符号表自测", "附录 A　教材页码与定理编号"),
]

def font_size():
    raw = os.environ.get("MATH_DESK_FONTSIZE", "").strip()
    return raw if raw in ("9pt", "10pt", "11pt", "12pt") else "11pt"


def page_options():
    raw = os.environ.get("MATH_DESK_PAPER", "").strip()
    if "," in raw:
        width, height = raw.split(",", 1)
        return f"paperwidth={float(width):.3f}in,paperheight={float(height):.3f}in,margin=1.2cm"
    return "margin=2.4cm"


def cjk_font():
    """The Chinese face used on screen.

    SimSun (the ctex default here) is hairline-thin on a monitor; Microsoft
    YaHei is present on every Windows 10/11 the plugin supports and stays
    readable at 100–150%. MATH_DESK_CJKFONT overrides it (pass a family name
    XeLaTeX can find, e.g. `Source Han Serif SC`)."""
    raw = os.environ.get("MATH_DESK_CJKFONT", "").strip()
    return raw if raw != "" else "Microsoft YaHei"


# 笔记 callout 的 LaTeX 定义：两个布局共用（读版也要能排 `> [!类型]`）。
# 读版没有 tcolorbox，PREAMBLE 里补了 tcolorbox 宏包。
CALLOUT_PREAMBLE = r"""
% 笔记 callout（`规范/04_习题PDF格式.md`「笔记 callout」）：十种块 + 荧光。
% 视觉参数以 `PDF阅读插件-笔记版式规范-v1-2026-12-08.md` §2 为准。
\definecolor{bgA}{RGB}{243,244,246}
\definecolor{barA}{RGB}{130,135,145}
\definecolor{tiA}{RGB}{40,48,64}
% 未知 callout 的标题用 dk（副字灰）；定理/公式前的分割线用 ln（线灰）。读版模板
% 没有这两个颜色，callout 层补上，否则 article 布局会在 warning 后编译失败
% （2026-12-09 P0 回归取证：`[!未知]` 报 dk，`[!定理]` 前的分割线报 ln）。
\definecolor{dk}{RGB}{90,90,90}
\definecolor{ln}{RGB}{175,175,175}
\definecolor{bgB}{RGB}{228,237,251}
\definecolor{barB}{RGB}{28,52,94}
\definecolor{tiB}{RGB}{28,52,94}
\definecolor{tiC}{RGB}{52,88,58}
\definecolor{bgD}{RGB}{252,246,233}
\definecolor{barD}{RGB}{168,132,58}
\definecolor{tiD}{RGB}{118,90,32}
\definecolor{bgE}{RGB}{246,241,248}
\definecolor{barE}{RGB}{118,96,140}
\definecolor{tiE}{RGB}{82,62,102}
\definecolor{bgZ}{RGB}{233,239,249}
\definecolor{barZ}{RGB}{28,52,94}
\definecolor{tiZ}{RGB}{28,52,94}
\definecolor{barF}{RGB}{28,52,94}
\definecolor{tiF}{RGB}{28,52,94}
\definecolor{bgG}{RGB}{252,240,235}
\definecolor{barG}{RGB}{170,110,90}
\definecolor{tiG}{RGB}{140,80,55}
\definecolor{hl}{RGB}{255,241,173}
\newtcolorbox{boxA}{
  enhanced, breakable, colback=bgA, colframe=bgA, boxrule=0pt, arc=1.2pt,
  borderline west={2.2pt}{0pt}{barA},
  left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=10pt, after skip=10pt
}
\newtcolorbox{boxB}{
  enhanced, breakable, colback=bgB, colframe=bgB, boxrule=0pt, arc=1.2pt,
  borderline west={2.2pt}{0pt}{barB},
  left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=10pt, after skip=10pt
}
\newtcolorbox{boxD}{
  enhanced, breakable, colback=bgD, colframe=bgD, boxrule=0pt, arc=1.2pt,
  borderline west={2.2pt}{0pt}{barD},
  left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=10pt, after skip=10pt
}
\newtcolorbox{boxE}{
  enhanced, breakable, colback=bgE, colframe=bgE, boxrule=0pt, arc=1.2pt,
  borderline west={2.2pt}{0pt}{barE},
  left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=10pt, after skip=10pt
}
\newtcolorbox{boxZ}{
  enhanced, breakable, colback=bgZ, colframe=bgZ, boxrule=0pt, arc=0pt,
  borderline north={1.0pt}{0pt}{barZ},
  borderline south={1.0pt}{0pt}{barZ},
  left=10pt, right=10pt, top=8pt, bottom=8pt,
  before skip=10pt, after skip=10pt
}
\newtcolorbox{boxF}{
  enhanced, breakable, colback=white, colframe=barF, boxrule=0.8pt, arc=1.2pt,
  left=8pt, right=8pt, top=5pt, bottom=5pt,
  before skip=10pt, after skip=10pt
}
\newtcolorbox{boxG}{
  enhanced, breakable, colback=bgG, colframe=bgG, boxrule=0pt, arc=1.2pt,
  borderline west={2.2pt}{0pt}{barG},
  left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=10pt, after skip=10pt
}
\newtcolorbox{hlblock}{
  enhanced, breakable, colback=hl, colframe=hl, boxrule=0pt, arc=1.2pt,
  left=7pt, right=7pt, top=5pt, bottom=5pt, halign=center,
  before skip=10pt, after skip=10pt
}
% \desktitle{页眉行}{题头首行}{第二行（第X章 导读）}{出处}{说明}
"""


PREAMBLE = r"""\documentclass[UTF8,11pt,a4paper]{ctexart}
\usepackage[%s]{geometry}
\usepackage{fontspec}
\setCJKmainfont{%s}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage{booktabs,tabularx,array}
\usepackage{fancyvrb}
\usepackage{enumitem}
\usepackage{xcolor}
\usepackage[most]{tcolorbox}
\usepackage[hidelinks]{hyperref}
\setlength{\parindent}{2em}
\setlength{\parskip}{0.35em}
\setlength{\intextsep}{8pt}
\setlength{\textfloatsep}{8pt}
\linespread{1.32}
\setlist{itemsep=0.3em,topsep=4pt,leftmargin=2em}
%% 步骤编号（1）（2）比题号/小节号浅一号，读的时候不跟题干抢眼。
\setlist[enumerate]{label={\color[gray]{0.45}\small（\arabic*）}}
\pagestyle{plain}
\begin{document}
"""

# 04 版式（`规范/04_习题PDF格式.md` 第 6 节的版式头）：题头三行 + 1.1pt 横线、
# 页眉（首页隐藏）、页码、编号节标题、灰底框。导读 / 长文用 `MATH_DESK_LAYOUT=handout`
# 选它；习题仍由模型整段照抄 04 模板，不经过这里。
# 字体沿用 ctex 默认（正文宋体、标题黑体），与 04 逐项一致。
HANDOUT_PREAMBLE = r"""\documentclass[11pt,a4paper]{ctexart}
\usepackage[left=2.35cm,right=2.35cm,top=2.75cm,bottom=2.3cm,headsep=0.45cm,footskip=0.9cm]{geometry}
\usepackage{amsmath,amssymb,amsthm,mathtools}
\usepackage{booktabs,tabularx,array}
\usepackage{graphicx}
\usepackage{fancyvrb}
\usepackage{xcolor}
\usepackage{fancyhdr}
\usepackage{titlesec}
\usepackage[most]{tcolorbox}
\usepackage{enumitem}
\usepackage{needspace}
\usepackage[hidelinks]{hyperref}

\definecolor{acc}{RGB}{28,52,94}
\definecolor{soft}{RGB}{244,244,241}
\definecolor{ln}{RGB}{175,175,175}
\definecolor{dk}{RGB}{90,90,90}

\linespread{1.38}
\setlength{\parindent}{2em}
\setlength{\parskip}{0.22em}
\setlength{\intextsep}{8pt}
\setlength{\textfloatsep}{8pt}
\allowdisplaybreaks
\setlist{itemsep=0.3em,topsep=4pt,leftmargin=2em}
% 04 的步骤编号用小号灰字，和主色小节号分开。
\setlist[enumerate]{label={\color{dk}\small（\arabic*）}}

\pagestyle{fancy}
\fancyhf{}
\fancyhead[L]{\footnotesize\color{dk}\bookline}
\fancyhead[R]{\footnotesize\color{dk}\setname}
\renewcommand{\headrulewidth}{0.4pt}
\renewcommand{\headrule}{\hbox to\headwidth{\color{ln}\leaders\hrule height \headrulewidth\hfill}}
\fancyfoot[C]{\footnotesize\color{dk}\thepage}

\titleformat{\section}{\color{acc}\heiti\large}{\thesection}{0.75em}{}%
  [\vspace{-0.35em}{\color{ln}\rule{\linewidth}{0.4pt}}]
\titlespacing*{\section}{0pt}{1.15em plus .2em minus .1em}{0.55em}

\newtcolorbox{stmt}{
  enhanced, colback=soft, colframe=soft, boxrule=0pt, arc=1.2pt,
  borderline west={2.2pt}{0pt}{acc},
  left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=3pt, after skip=7pt
}
\newtcolorbox{aside}{
  enhanced, colback=soft, colframe=soft, boxrule=0pt, arc=1.2pt,
  borderline west={2.2pt}{0pt}{ln},
  left=7pt, right=7pt, top=5pt, bottom=5pt,
  before skip=4pt, after skip=6pt
}
\newenvironment{prf}{\noindent{\heiti 证明}\quad\ignorespaces}%
  {\unskip\nobreak\hspace{0.6em}\hfill$\square$\par\medskip}
\newenvironment{sol}{\noindent{\heiti 解}\quad\ignorespaces}{\par\medskip}
\newcommand{\note}[1]{\par\smallskip\noindent{\heiti\color{acc}说明}\quad #1\par}
\newcommand{\sect}[1]{\Needspace{7\baselineskip}\section{#1}}
\newcommand{\sectstar}[1]{\Needspace{7\baselineskip}\section*{#1}}

\newcommand{\bookline}{}
\newcommand{\setname}{}
""" + CALLOUT_PREAMBLE + r"""

\newcommand{\desktitle}[5]{%
  \renewcommand{\bookline}{#1}%
  \renewcommand{\setname}{#3}%
  \thispagestyle{empty}%
  \begin{center}
  {\small\color{dk}#2\strut}\\[6pt]
  {\heiti\LARGE #3\strut}\\[7pt]
  {\small\color{dk}#4\ifx\relax#5\relax\else\quad|\quad #5\fi}
  \end{center}
  \vspace{-2pt}
  {\color{acc}\rule{\linewidth}{1.1pt}}
  \vspace{2pt}\par
}
\begin{document}
"""


CIRCLED_DIGITS = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"


def circled_digit(match):
    """①②③ 在中文 PDF 字体里没有字形（渲成 .notdef）；换成可排的圆圈数字。"""
    return "\\textcircled{\\scriptsize %d}" % (CIRCLED_DIGITS.index(match.group(0)) + 1)


def escape(text):
    text = text.replace("\\", r"\textbackslash{}")
    for old, new in (("&", r"\&"), ("%", r"\%"), ("#", r"\#"), ("_", r"\_"),
                     ("{", r"\{"), ("}", r"\}"), ("~", r"\textasciitilde{}"),
                     ("^", r"\textasciicircum{}")):
        text = text.replace(old, new)
    return text


MATH = re.compile(r"(\$\$.*?\$\$|\$[^$]+?\$)", re.S)


def warn(message):
    """降级都不会静默：打到 stderr，同时写进 `<输出>.warn` 给 article_pdf 读。

    Host 用 `stdio: 'ignore'` 起 Python（沙箱不让管道），stderr 到不了模型；
    sidecar 是唯一能让作者在 `dry_run` 里看到 warning 的通道（P13）。
    """
    text = "warning: " + str(message)
    print(text, file=sys.stderr, flush=True)
    if WARN_PATH:
        try:
            with open(WARN_PATH, "a", encoding="utf-8") as handle:
                handle.write(text + "\n")
        except OSError:
            pass


def write_error(message):
    """编译失败的报错写进 `<输出>.err` sidecar（Host 读它回报给模型）。

    和 warn 同一条通道：Host 用 `stdio: 'ignore'` 起 Python，stderr 拿不到；
    没有这个文件，Typst/XeLaTeX 的原话只会留在被删掉的 `.work` 里。
    """
    text = str(message).strip() or "转换器失败（没有错误信息）"
    if ERR_PATH:
        try:
            with open(ERR_PATH, "w", encoding="utf-8", newline="\n") as handle:
                handle.write(text + "\n")
        except OSError:
            pass


# 一张图：`![图注](路径 "可选 title")`。整行只有它时排成 figure，混在行里时排成
# 行内 \includegraphics（宽 50%）。
IMAGE_RE = re.compile(r"!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+[\"'][^\"']*[\"'])?\s*\)")
IMAGE_LINE_RE = re.compile(r"^\s*" + IMAGE_RE.pattern + r"\s*$")
# 整章渲染时由 CLI 设置；overlay / 单块渲染留空，图片退回「只排图注」的老行为。
SOURCE_DIR = ""
MEDIA_DIR = ""


def image_embedding_path(src):
    """把 markdown 里的图片地址解析成本机文件；解析不了返回 None（只排图注）。"""
    raw = (src or "").strip()
    if raw == "":
        return None
    if raw.lower().startswith(("http://", "https://", "data:")):
        warn("图片只嵌入本地文件，这一张跳过：%s" % raw[:80])
        return None
    if raw.startswith("file://"):
        raw = raw[7:]
    path = raw if os.path.isabs(raw) else os.path.join(SOURCE_DIR, raw)
    path = os.path.normpath(path)
    if os.path.isfile(path):
        return path
    warn("找不到图片，按图注文字排：%s" % raw)
    return None


def rasterize_svg(path):
    """xelatex 不认 SVG：先用本机工具转成 PDF/PNG；都没有就放弃这张图。"""
    base = os.path.splitext(path)[0]
    for tool, command, produced in (
        ("rsvg-convert", ["rsvg-convert", "-f", "pdf", "-o", base + ".pdf", path], base + ".pdf"),
        ("inkscape", ["inkscape", path, "--export-type=pdf", "--export-filename=" + base + ".pdf"], base + ".pdf"),
        ("magick", ["magick", path, base + ".png"], base + ".png"),
    ):
        if shutil.which(tool) is None:
            continue
        result = subprocess.run(command, capture_output=True, text=True)
        if result.returncode == 0 and os.path.isfile(produced):
            return produced
        warn("SVG 转 PDF 失败（%s），这一张按图注文字排" % tool)
        return None
    warn("本机没有 SVG 转换工具（rsvg-convert / inkscape / ImageMagick），这一张按图注文字排")
    return None


def copy_image(path):
    """把图片拷进排版目录，返回写进 .tex 的文件名（内容哈希，天然去重）。"""
    if os.path.splitext(path)[1].lower() == ".svg":
        converted = rasterize_svg(path)
        if converted is None:
            return None
        path = converted
    extension = os.path.splitext(path)[1].lower() or ".png"
    name = hashlib.sha1(path.encode("utf-8")).hexdigest()[:12] + extension
    target = os.path.join(MEDIA_DIR, name)
    if not os.path.isfile(target):
        shutil.copyfile(path, target)
    return name


def figure_image(alt, src, width="0.8\\linewidth", inline=False):
    """一张图 -> LaTeX 的 figure（或行内 \\includegraphics）。

    `MEDIA_DIR` 为空（overlay、单块渲染）时保持老行为：只排图注文字。
    """
    alt_text = escape(alt.strip()) if alt.strip() else ""
    if MEDIA_DIR == "":
        return alt_text
    path = image_embedding_path(src)
    if path is None:
        return alt_text
    name = copy_image(path)
    if name is None:
        return alt_text
    if inline:
        return "\\includegraphics[width=0.5\\linewidth]{%s}" % name
    caption = "\\caption{%s}" % alt_text if alt_text else ""
    return ("\\begin{figure}[htbp]\n  \\centering\n"
            "  \\includegraphics[width=%s]{%s}\n  %s\n\\end{figure}\n") % (width, name, caption)


def inline_image(markup):
    match = IMAGE_RE.match(markup)
    if match is None:
        return ""
    return figure_image(match.group(1), match.group(2), inline=True)


def inline(text, depth=0):
    """Escape prose but keep inline/display math exactly as written.

    Inline math is stashed behind a private placeholder *before* emphasis is
    matched, so a bold span may contain `$…$` (`** 文字 $x$ 文字 **`) and the
    markers are still consumed instead of leaking. Escaping runs last, then the
    LaTeX slots and the stashed math are restored verbatim.

    Placeholders are one control char + one private-use char. Both are keyed by
    `depth`: a bold span calls `inline()` again for its core, and sharing one
    code range made the inner restore eat the outer placeholders (`a*b 与 2*3*4`
    lost text). 0x800 slots per level, so nesting up to depth 3 is safe.
    """
    pieces = []
    base = 0xE000 + (depth % 3) * 0x800

    def stash(match):
        pieces.append(match.group(0))
        return "\x00" + chr(base + len(pieces) - 1)

    masked = MATH.sub(stash, text)
    masked = re.sub(r"!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+[\"'][^\"']*[\"'])?\s*\)",
                    lambda m: inline_image(m.group(0)), masked)
    masked = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", masked)
    slots = []

    def hold(latex):
        slots.append(latex)
        return "\x01" + chr(base + len(slots) - 1)

    def wrap(command, inner):
        # 模型常把空格写进标记里（`** 文字 **`）。空格留在外面、内容加粗，
        # 这样既吃掉了标记，也不会把首尾空格吞掉。
        core = inner.strip()
        if core == "":
            return None
        lead = " " if inner[:1].isspace() else ""
        trail = " " if inner[-1:].isspace() else ""
        return lead + hold("\\%s{%s}" % (command, inline(core, depth + 1))) + trail

    def bold(match):
        wrapped = wrap("textbf", match.group(1))
        return match.group(0) if wrapped is None else wrapped

    def emph(match):
        wrapped = wrap("emph", match.group(1))
        return match.group(0) if wrapped is None else wrapped

    masked = re.sub(r"\*\*([^*]+)\*\*", bold, masked)
    masked = re.sub(r"__([^_]+)__", bold, masked)
    masked = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", emph, masked)
    masked = re.sub(r"`([^`]*)`", lambda m: hold(r"\texttt{%s}" % escape(m.group(1))), masked)
    # ①②③ 在中文 PDF 字体里没有字形，会渲成 .notdef（文本层是 \\uffff）。
    masked = re.sub("[" + CIRCLED_DIGITS + "]", lambda m: hold(circled_digit(m)), masked)
    masked = escape(masked)
    # 还原要反复跑到稳定：一个槽的 LaTeX 里可能嵌着更早创建的占位符（强调里套锁定），
    # 按顺序单遍还原会漏掉它们，把 \\x01 之类漏进 .tex（xelatex 报 invalid character）。
    for _ in range(len(slots) + len(pieces) + 1):
        changed = False
        for index, latex in enumerate(slots):
            token = "\x01" + chr(base + index)
            if token in masked:
                masked = masked.replace(token, latex)
                changed = True
        for index, raw in enumerate(pieces):
            token = "\x00" + chr(base + index)
            if token in masked:
                masked = masked.replace(token, raw)
                changed = True
        if not changed:
            break
    return masked


def heading(text, level):
    command = {1: "section", 2: "subsection", 3: "subsubsection"}.get(level, "subsubsection")
    return "\\%s*{%s}\n" % (command, inline(text))


STEP_MARKER_RE = re.compile(r"^(（\d+）|\(\d+\))\s*")


def prose(text, layout):
    """Paragraph text, with a leading step marker in the lighter colour.

    The model often writes steps as `（1）…` inside a paragraph instead of a
    Markdown list. `enumerate` labels are already grey; this covers the literal
    form without touching numbered section headings or inline references.
    """
    match = STEP_MARKER_RE.match(text)
    if match is None:
        return inline(text)
    marker = inline(match.group(1))
    colored = ("\\textcolor{dk}{\\small %s}" if layout == "handout" else "\\textcolor[gray]{0.45}{\\small %s}") % marker
    return colored + inline(text[match.end():])


def split_groups(lines):
    starts = []
    for index, line in enumerate(lines):
        match = re.match(r"^##\s+(.+)$", line)
        if match:
            starts.append((index, match.group(1).strip()))
    groups = []
    for pos, (index, title) in enumerate(starts):
        end = starts[pos + 1][0] if pos + 1 < len(starts) else len(lines)
        groups.append((title, lines[index:end]))
    return groups


def normalize_math_delimiters(text):
    """Rewrite the model's \\(...\\) and \\[...\\] math into $...$ and $$...$$.

    The vision model regularly answers with LaTeX delimiters instead of the
    requested dollars; left alone they printed literally ("\\(\\rho\\)") and made
    the translated pages look like broken markup."""
    text = re.sub(r"(?<!\\)\\\(", "$", text)
    text = re.sub(r"(?<!\\)\\\)", "$", text)
    text = re.sub(r"(?<!\\)\\\[", "$$", text)
    text = re.sub(r"(?<!\\)\\\]", "$$", text)
    return text


# ------------------------------------------------------------ 笔记 callout
# `> [!类型] 标题` + 若干 `> …` 行。类型见 `规范/04_习题PDF格式.md`。
CALLOUT_TAG_RE = re.compile(r"^>\s*\[!([^\]]+)\]\s*(.*)$")
# 旧样例里写的是「命题」；它是定理的一种写法；「例」是「例子」的简写。
# 两类都映射到既有块，不另立新框。
# 模型也常把「例」写成 `[!例]`；按 `例子` 排，不另立一种块。
CALLOUT_ALIASES = {"命题": "定理", "例": "例子"}
CALLOUT_SLOTS = {
    "章首": ("boxZ", "tiZ", 0),
    "定义": ("boxA", "tiA", 1),
    "定理": ("boxB", "tiB", 1),
    # 引理 / 推论与定理同一种蓝框（2026-12-09 P0）；标题照写「引理 4.1.2 …」，
    # 不再补「引理：」前缀，避免「引理：引理 4.1.2」。
    "引理": ("boxB", "tiB", 1),
    "推论": ("boxB", "tiB", 1),
    "公式": ("boxF", "tiF", 1),
    "情景": ("boxG", "tiG", 1),
    "注意": ("boxD", "tiD", 1),
    "问题": ("boxE", "tiE", 1),
}
CALLOUT_PREFIX = {
    "定义": "定义：", "定理": "定理：", "公式": "公式：",
    "例子": "例子：", "情景": "情景：", "注意": "注意：", "问题": "问题：",
}
CALLOUT_PROOF = ("证明", "推导")
# 留白层：例子与证明一样不装框（规范 §7），标题染色、正文即正文段落。
CALLOUT_PLAIN = ("例子",)
CALLOUT_DIVIDER = ("\\par\\vspace{5pt}\\noindent{\\color{ln}\\rule{\\linewidth}{0.4pt}}"
                   "\\par\\vspace{5pt}\n")
HIGHLIGHT_RE = re.compile(r"==(.+?)==", re.S)
# 行内荧光放不进一行的门槛（约 25 汉字）：LaTeX 的 \colorbox 不能断行，超过就
# 改排成居中色带（Typst 的 highlight 能断行，不受这条限制）。
HIGHLIGHT_INLINE_MAX = 25
_BOOKMARK_SEQ = [0]


def plain_text(text):
    """Strip markup for places that need characters, not LaTeX (bookmarks, widths)."""
    text = re.sub(r"\$\$?(.+?)\$\$?",
                  lambda m: re.sub(r"\\[a-zA-Z]+|[{}]", "", m.group(1)), text)
    text = re.sub(r"\*\*?|__|`", "", text)
    return text.strip()


def split_table_row(line):
    """Split one Markdown table row on `|`, but never inside math.

    A cell like `$\\tilde\\varphi|_R=\\varphi$` is one cell: the `|` belongs to the
    LaTeX. The naive `split("|")` moved `_R` out of math mode and the compile
    died (2026-12-09 真机，一次失败排掉了五六次调用). `\\|` stays one cell too.
    """
    text = line.strip().strip("|")
    cells = []
    current = []
    in_math = False
    index = 0
    while index < len(text):
        if text.startswith("\\|", index):
            current.append("\\|")
            index += 2
            continue
        if text.startswith("$$", index):
            in_math = not in_math
            current.append("$$")
            index += 2
            continue
        char = text[index]
        if char == "$":
            in_math = not in_math
            current.append(char)
            index += 1
            continue
        if char == "|" and not in_math:
            cells.append("".join(current).strip())
            current = []
            index += 1
            continue
        current.append(char)
        index += 1
    cells.append("".join(current).strip())
    return cells


def table_column_spec(rows, columns):
    """The longest column takes the leftover width, the rest stay natural (04 §3)."""
    widths = []
    for index in range(columns):
        widths.append(max(len(plain_text(row[index])) if index < len(row) else 0 for row in rows))
    longest = widths.index(max(widths)) if widths else 0
    return "".join("X" if index == longest else "c" for index in range(columns))


def callout_paragraph(lines, layout):
    """One paragraph inside a callout, with `==…==` handled by length.

    A short highlight stays inline as a colour box; one long enough to wrap is
    re-set as a centred band. `\\colorbox` cannot break a line in xelatex with
    CJK (`soul` fails with `Reconstruction failed`), and a long box would stretch
    the whole line. Typst's highlight does break, so that side keeps it inline.
    """
    text = "\n".join(lines)
    parts = []
    buffer = []
    consumed = 0

    def flush_text():
        chunk = "".join(buffer).strip()
        buffer.clear()
        if not chunk:
            return
        marks = []

        def stash(match):
            marks.append(match.group(1))
            return "\x02%d\x02" % (len(marks) - 1)

        masked = HIGHLIGHT_RE.sub(stash, chunk)
        rendered = convert(masked.splitlines(), "", layout=layout)
        for index, raw in enumerate(marks):
            rendered = rendered.replace("\x02%d\x02" % index, "\\colorbox{hl}{%s}" % inline(raw))
        parts.append(rendered)

    for match in HIGHLIGHT_RE.finditer(text):
        if len(plain_text(match.group(1))) <= HIGHLIGHT_INLINE_MAX:
            continue
        buffer.append(text[consumed:match.start()])
        flush_text()
        inner = match.group(1).strip()
        parts.append("\\begin{hlblock}\n%s\n\\end{hlblock}\n\n"
                     % convert(inner.splitlines(), "", layout=layout))
        consumed = match.end()
    buffer.append(text[consumed:])
    flush_text()
    return "".join(parts)


def callout_body(lines, layout):
    """Blank `>` lines split paragraphs; a paragraph that is only `==…==` is a band."""
    parts = []
    paragraph = []

    def flush():
        if not paragraph:
            return
        text = "\n".join(paragraph).strip()
        paragraph.clear()
        if not text:
            return
        whole = re.fullmatch(r"==(.+?)==", text, re.S)
        if whole is not None:
            parts.append("\\begin{hlblock}\n%s\n\\end{hlblock}\n\n"
                         % convert(whole.group(1).splitlines(), "", layout=layout))
            return
        parts.append(callout_paragraph(text.splitlines(), layout))

    for line in lines:
        if line.strip() == "":
            flush()
        else:
            paragraph.append(line)
    flush()
    return "".join(parts)


def title_text(text):
    """Callout title as LaTeX. ctex drops the space between two CJK characters
    (「第二章结构」), so prose spaces become control spaces — same trick as 题头。

    Math is stashed first: a space inside `$U(-\\sqrt k,\\sqrt k)$` is already
    insignificant, and rewriting it turned `\\sqrt k` into `\\sqrt\\ k`, which
    xelatex rejects with `Missing { inserted`（2026-12-09 真机，第七章导读：
    同一串放在正文里没事，因为正文不走这条空格改写）。
    """
    pieces = []

    def stash(match):
        pieces.append(match.group(0))
        return "\x03%d\x03" % (len(pieces) - 1)

    masked = MATH.sub(stash, text)
    rendered = inline(masked).replace(" ", "\\ ")
    for index, raw in enumerate(pieces):
        rendered = rendered.replace("\x03%d\x03" % index, raw)
    return rendered


def bookmark_level(kind):
    """书签层级（规范 04 §10.6）：章首 0、参考/辅助层 1、留白层 2。

    与 Typst 侧的三级一致（那边用 heading level 1/2/3，LaTeX 少一级从 0 起）。
    证明 / 推导也算留白层：书签是「陈述页」的回声，盖在它所服务的块下面。
    """
    if kind == "章首":
        return 0
    if kind in CALLOUT_PROOF or kind in CALLOUT_PLAIN:
        return 2
    return 1


def callout(kind, title, body_lines, layout):
    """One callout block: a bookmark, then its body (spec §1/§2/§4/§7).

    Three layers: 定义 / 定理 / 公式 keep a box; 情景 / 注意 / 问题 keep a box
    too; 例子 / 证明 / 推导 are the 留白 layer — plain paragraphs with a coloured
    heading, no frame, no tint, no side rule. Without that layer every block
    competes for attention and the page reads as a wall of boxes.
    """
    kind = CALLOUT_ALIASES.get(kind, kind)
    _BOOKMARK_SEQ[0] += 1
    sequence = _BOOKMARK_SEQ[0]
    prefix = CALLOUT_PREFIX.get(kind, "")
    heading = (prefix + title) if (prefix and title) else title
    label = heading if heading else kind
    bookmark = "\\pdfbookmark[%d]{\\texorpdfstring{%s}{%s}}{bkmk%d}\n" % (
        bookmark_level(kind), inline(label), plain_text(label) or kind, sequence)
    body = callout_body(body_lines, layout)
    if kind not in CALLOUT_SLOTS and kind not in CALLOUT_PROOF and kind not in CALLOUT_PLAIN:
        # 未知类型不静默：打 warning，按普通段落排，标题保留（P10）。
        warn("unknown callout type '%s'（按普通段落排，标题保留）" % kind)
        head = "{\\heiti\\color{dk} %s}\\par\\nobreak\\vspace{3pt}\n" % title_text(label)
        return ("%s\\par\\vspace{8pt}{\\setlength{\\parskip}{0.6em}%s%s}\\par\\vspace{8pt}\n\n"
                % (bookmark, head, body))
    if kind in CALLOUT_PROOF:
        # 分段：步与步之间要能换气，块内段距 0.8em、行距 1.5、左内边 0（与正文对齐）。
        head = "{\\heiti\\color{tiB} %s}\\quad " % kind
        return ("%s\\par\\vspace{8pt}{\\linespread{1.5}\\selectfont\\setlength{\\parskip}{0.8em}%s%s\\par\\hfill$\\square$}\\par\\vspace{8pt}\n\n"
                % (bookmark, head, body))
    if kind in CALLOUT_PLAIN:
        # 留白层：例子。标题绿色、正文与正文同宽，块前块后各 8pt。
        head = ""
        if heading:
            head = "{\\heiti\\color{tiC} %s}\\par\\nobreak\\vspace{3pt}\n" % title_text(heading)
        return ("%s\\par\\vspace{8pt}{\\setlength{\\parskip}{0.6em}%s%s}\\par\\vspace{8pt}\n\n"
                % (bookmark, head, body))
    box, title_color, _level = CALLOUT_SLOTS.get(kind, ("boxB", "tiB", 1))
    head = ""
    if heading:
        head = "{\\heiti\\color{%s} %s}\\par\\vspace{3pt}\n" % (title_color, title_text(heading))
    return "%s\\begin{%s}\n%s{\\setlength{\\parskip}{0.6em}%s}\\end{%s}\n\n" % (
        bookmark, box, head, body, box)


# 04 的节标题默认由 LaTeX 编号；模型若已经在标题里写了「0. 约定」「一、…」，
# 再自动编号就会变成「1 0. 约定」。这里只识别“标题自带编号”的常见写法。
MANUAL_SECTION_RE = re.compile(
    r"^\s*(?:\d+(?:\.\d+)*[.、]?|[一二三四五六七八九十百]+[、.]|[（(][一二三四五六七八九十\d]+[）)]|第[\d一二三四五六七八九十百]+[题节])\s"
)

# 编号行要自成一段（P11）：`（i）…（ii）…` 挤在同一段里是「看着密」的第一来源。
NUMBERED_LINE_RE = re.compile(
    r"^\s*(?:（[ivxⅰ-ⅹ]{1,4}）|\([ivx]{1,4}\)|（\d{1,2}）|\(\d{1,2}\)|【\d{1,2}】|[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳])"
)


def convert(lines, chapter_title, drop_leading_heading=True, layout="article"):
    """Markdown lines to LaTeX body.

    `drop_leading_heading` skips a leading `##` line, which is how a whole
    document avoids printing its own title twice. A single block being placed at
    its bbox has no such duplicate, so the overlay renderer turns it off.

    `layout='handout'` switches to the 04 house layout: a leading `# 标题` is
    dropped (the 题头 already carries it) and `##` becomes a numbered `\\sect`.
    """
    lines = [normalize_math_delimiters(line) for line in lines]
    out = []
    if chapter_title:
        out.append("\\section*{%s}\n" % inline(chapter_title))
    if layout == "handout":
        i = 0
        for index, line in enumerate(lines):
            if line.strip() == "":
                continue
            if re.match(r"^#\s", line):
                i = index + 1
            break
    else:
        i = 1 if drop_leading_heading and lines and re.match(r"^##\s", lines[0]) else 0
    buffer = []
    list_kind = None
    list_items = []
    callout_count = 0

    def flush_paragraph():
        if buffer:
            text = " ".join(p.strip() for p in buffer if p.strip())
            if text:
                out.append(prose(text, layout) + "\n\n")
            buffer.clear()

    def flush_list():
        nonlocal list_kind, list_items
        if list_kind is not None and list_items:
            env = "itemize" if list_kind == "ul" else "enumerate"
            out.append("\\begin{%s}\n" % env)
            for item in list_items:
                out.append("  \\item %s\n" % inline(item))
            out.append("\\end{%s}\n\n" % env)
        list_kind = None
        list_items = []

    while i < len(lines):
        raw = lines[i].rstrip("\n")
        if raw.startswith("```"):
            flush_paragraph()
            flush_list()
            i += 1
            block = []
            while i < len(lines) and not lines[i].startswith("```"):
                block.append(lines[i].rstrip("\n"))
                i += 1
            out.append("\\begin{Verbatim}[fontsize=\\small,frame=single]\n")
            out.extend(row + "\n" for row in block)
            out.append("\\end{Verbatim}\n\n")
            i += 1
            continue
        if not raw.strip():
            flush_paragraph()
            flush_list()
            i += 1
            continue
        image_match = IMAGE_LINE_RE.match(raw)
        if image_match is not None:
            flush_paragraph()
            flush_list()
            rendered = figure_image(image_match.group(1), image_match.group(2))
            if rendered.strip():
                out.append(rendered + "\n")
            i += 1
            continue
        if re.match(r"^\s*\|.*\|\s*$", raw) and i + 1 < len(lines) and re.match(r"^\s*\|[\s:|-]+\|\s*$", lines[i + 1]):
            flush_paragraph()
            flush_list()
            rows = []
            while i < len(lines) and re.match(r"^\s*\|.*\|\s*$", lines[i]):
                cells = split_table_row(lines[i])
                if not re.match(r"^[\s:|-]+$", "".join(cells)):
                    rows.append(cells)
                i += 1
            if rows:
                cols = max(len(row) for row in rows)
                spec = table_column_spec(rows, cols)
                out.append("\\begin{center}\n{\\small\\renewcommand{\\arraystretch}{1.25}\n"
                           "\\begin{tabularx}{\\linewidth}{@{}%s@{}}\n\\toprule\n" % spec)
                for r_index, row in enumerate(rows):
                    cells = [inline(row[c]) if c < len(row) else "" for c in range(cols)]
                    out.append(" & ".join(cells) + r" \\" + "\n")
                    if r_index == 0:
                        out.append("\\midrule\n")
                out.append("\\bottomrule\n\\end{tabularx}\n}\n\\end{center}\n\n")
            continue
        heading_match = re.match(r"^(#{1,6})\s+(.*)$", raw)
        if heading_match:
            flush_paragraph()
            flush_list()
            marks = len(heading_match.group(1))
            title_text = heading_match.group(2).strip()
            if layout == "handout":
                # 04 版式：`##` 是编号节（带横线），`###` 起才降级。
                # 标题已自带编号（「0. 约定」「一、…」）时不再让 LaTeX 加号。
                if marks <= 2:
                    if MANUAL_SECTION_RE.match(title_text):
                        out.append("\\sectstar{%s}\n" % inline(title_text))
                    else:
                        out.append("\\sect{%s}\n" % inline(title_text))
                elif marks == 3:
                    out.append("\\subsection*{%s}\n" % inline(title_text))
                else:
                    out.append("\\subsubsection*{%s}\n" % inline(title_text))
            else:
                level = min(max(marks - 1, 1), 3)
                out.append(heading(title_text, level) + "\n")
            i += 1
            continue
        list_match = re.match(r"^\s*([-*+]|\d+\.)\s+(.*)$", raw)
        if list_match:
            flush_paragraph()
            kind = "ol" if re.match(r"^\s*\d+\.", raw) else "ul"
            if list_kind is not None and list_kind != kind:
                flush_list()
            list_kind = kind
            list_items.append(list_match.group(2))
            i += 1
            continue
        if raw.startswith(">"):
            flush_paragraph()
            flush_list()
            tag = CALLOUT_TAG_RE.match(raw)
            quote = []
            while i < len(lines) and lines[i].startswith(">"):
                # A tag line starts a new block even without a blank `>` line
                # between them — models write adjacent callouts that way.
                if quote and CALLOUT_TAG_RE.match(lines[i]):
                    break
                body_line = lines[i][1:]
                if body_line.startswith(" "):
                    body_line = body_line[1:]
                quote.append(body_line.rstrip())
                i += 1
            if tag is None:
                out.append("\\begin{quote}\n%s\n\\end{quote}\n\n"
                           % inline(" ".join(part.strip() for part in quote)))
            else:
                kind = tag.group(1).strip()
                if callout_count > 0 and CALLOUT_ALIASES.get(kind, kind) in ("定理", "公式"):
                    # 一组命题结束时才画线；第一个块前面不画（规范 §1）。
                    out.append(CALLOUT_DIVIDER)
                callout_count += 1
                out.append(callout(kind, tag.group(2).strip(), quote[1:], layout))
            continue
        if raw.strip() in ("---", "***", "___"):
            flush_paragraph()
            flush_list()
            out.append("\\par\\noindent\\rule{\\linewidth}{0.4pt}\\par\\medskip\n")
            i += 1
            continue
        if raw.strip() in ("\\newpage", "<!-- pagebreak -->"):
            flush_paragraph()
            flush_list()
            out.append("\\newpage\n\n")
            i += 1
            continue
        if raw.strip().startswith("$$"):
            flush_paragraph()
            flush_list()
            block = [raw.strip()]
            i += 1
            # A `$$ … $$` that fits one line closes on that line; looking only at
            # the following lines swallowed the rest of the page into display
            # math whenever the caller had not normalized the block first.
            closed = raw.count("$$") >= 2
            while not closed and i < len(lines) and "$$" not in lines[i]:
                block.append(lines[i].strip())
                i += 1
            if not closed and i < len(lines):
                block.append(lines[i].strip())
                i += 1
            body = " ".join(block).replace("$$", "").strip()
            out.append("\\[\n%s\n\\]\n\n" % body)
            continue
        if NUMBERED_LINE_RE.match(raw) and buffer:
            # 编号行另起一段，不并在上一段末尾（P11）。
            flush_paragraph()
        buffer.append(raw)
        i += 1
    flush_paragraph()
    flush_list()
    return "".join(out)


def page_start():
    """起始页码（`MATH_DESK_PAGE_START`）；没设或不是正整数就不动页脚。

    2026-12-09：分节笔记的页脚要接上章节的页码（§2 从 24 起），而拼接出来的
    章笔记要从 1 起——同一份内容，页码取决于它是不是「完整笔记」。
    """
    raw = os.environ.get("MATH_DESK_PAGE_START", "").strip()
    if raw == "":
        return 0
    try:
        value = int(raw)
    except ValueError:
        return 0
    return value if value >= 1 else 0


def write_tex(path, body, layout="article"):
    start = page_start()
    with open(path, "w", encoding="utf-8") as handle:
        if layout == "handout":
            head = HANDOUT_PREAMBLE
        else:
            head = PREAMBLE.replace("11pt", font_size(), 1) % (page_options(), cjk_font())
            # 读版也要能排 `> [!类型]`：callout 的定义两个布局共用，插在正文之前。
            # 放在这里而不是模板里，是因为 PREAMBLE 走 %-格式化，定义里的 `%` 会被吃掉。
            head = head.replace("\\begin{document}", CALLOUT_PREAMBLE + "\\begin{document}", 1)
        if start > 1:
            # handout 的题头页不带页码（`\thispagestyle{empty}`），所以把它算作
            # start-1：第一张正文页才印 start。读版没有题头页，第一页就是 start。
            counter = start - 1 if layout == "handout" else start
            head = head.replace("\\begin{document}", "\\begin{document}\n\\setcounter{page}{%d}" % counter, 1)
        handle.write(head)
        handle.write(body)
        handle.write("\\end{document}\n")


def handout_title(section):
    """04 版式的题头：页眉行 / 题头首行 / 第二行 / 出处 / 说明，取自环境变量。"""
    def env(name):
        # ctex 会吞掉两个汉字之间的空格（「第三章导读」），所以题头里的空格
        # 统一换成 LaTeX 的控制空格，才能排出「第三章 导读」。
        return escape(os.environ.get(name, "").strip()).replace(" ", r"\ ")

    bookline = env("MATH_DESK_HANDOUT_BOOKLINE")
    headline = env("MATH_DESK_HANDOUT_HEADLINE")
    title = env("MATH_DESK_HANDOUT_TITLE") or escape(section)
    source = env("MATH_DESK_HANDOUT_SOURCE")
    summary = env("MATH_DESK_HANDOUT_SUMMARY")
    return "\\desktitle{%s}{%s}{%s}{%s}{%s}\n\n" % (bookline, headline, title, source, summary)


def compile_tex(tex_path, pdf_path):
    for _ in range(2):
        result = subprocess.run(
            [XELATEX, "-interaction=nonstopmode", "-halt-on-error", os.path.basename(tex_path)],
            cwd=os.path.dirname(tex_path),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        if result.returncode != 0:
            log = os.path.splitext(tex_path)[0] + ".log"
            tail = ""
            if os.path.exists(log):
                with open(log, encoding="utf-8", errors="replace") as handle:
                    tail = "".join(handle.readlines()[-25:])
            raise SystemExit("xelatex failed:\n" + result.stdout[-2000:] + "\n" + tail)
    shutil.copyfile(os.path.splitext(tex_path)[0] + ".pdf", pdf_path)


def cover_tex():
    entries = "\n".join("\\item %s" % inline(title) for _key, _file, title in CHAPTERS)
    return (
        "\\begin{center}\n"
        "{\\Huge\\bfseries 中国剩余定理}\\\\[0.6em]\n"
        "{\\Large 从《孙子算经》到环、多项式与群}\\\\[1.2em]\n"
        "\\rule{0.6\\linewidth}{0.4pt}\\\\[0.8em]\n"
        "{\\small 示例书库 · 由 dsh-pdf-math-desk 生成}\n"
        "\\end{center}\n\\vspace{2em}\n"
        "\\section*{目录}\n\\begin{itemize}\n" + entries + "\n\\end{itemize}\n"
    )


def _quote_prefix(line):
    """`> ` / `>> ` 这类块引用前缀；不是引用返回空串。"""
    match = re.match(r"^(\s*(?:>\s*)+)", line)
    return "" if match is None else match.group(1)


def sanitize_display_math(text):
    """Normalize display math before conversion.

    The translation model sometimes mixes inline math into a display block or
    puts prose after the closing `$$` on the same line, which makes XeLaTeX
    abort with "Display math should end with $$". Display blocks are rebuilt on
    their own lines, with inner single `$` removed; trailing prose stays prose.

    A `$$` inside a blockquote keeps its `>` prefix on every rebuilt line: the
    callout collector needs consecutive `>` lines, and dropping the prefix made
    the block end at the formula — the rest of the definition fell out of the
    box as a plain `quote` (S2 真机 4.1/4.3 的定义块).

    `\\\\[2mm]` is valid row spacing inside cases/array: the backslash before the
    bracket belongs to the row break. Only a standalone `\\\\[` starts display
    math, so the replacement must not fire when a backslash precedes it.
    """
    text = re.sub(r"(?<!\\)\\\[", "$$", text)
    text = re.sub(r"(?<!\\)\\\]", "$$", text)
    text = re.sub(r"(?<!\\)\\\(", "$", text)
    text = re.sub(r"(?<!\\)\\\)", "$", text)
    parts = text.split("$$")
    if len(parts) % 2 == 0:
        parts.append("")
    rebuilt = []
    for index, part in enumerate(parts):
        if index % 2 == 0:
            rebuilt.append(part)
            continue
        body = part.replace("$", "").strip()
        before = parts[index - 1]
        head = before[before.rfind("\n") + 1:]
        marker = _quote_prefix(head)
        if marker == "":
            rebuilt.append("\n\n$$\n" + body + "\n$$\n\n")
            continue
        block = "\n".join(marker + line for line in ["$$"] + body.split("\n") + ["$$"])
        if head[len(marker):].strip() == "":
            # 这一行原本只有前缀（`> $$…$$`）：整行换成带前缀的公式行。
            rebuilt[-1] = rebuilt[-1][:len(rebuilt[-1]) - len(head)]
            rebuilt.append(block)
        else:
            # 公式跟在文字后面：先换行，再起公式行，两行都留在引用里。
            rebuilt.append("\n" + block)
    return "".join(rebuilt)


def main():
    os.makedirs(OUT, exist_ok=True)
    if os.path.isdir(WORK):
        shutil.rmtree(WORK)
    os.makedirs(WORK, exist_ok=True)
    with open(SRC, encoding="utf-8-sig") as handle:
        lines = handle.read().split("\n")
    groups = split_groups(lines)
    made = []

    cover_tex_path = os.path.join(WORK, "cover.tex")
    write_tex(cover_tex_path, cover_tex())
    cover_pdf = os.path.join(OUT, f"{BOOK}_c00_前置_封面目录.pdf")
    compile_tex(cover_tex_path, cover_pdf)
    made.append(os.path.basename(cover_pdf))

    for key, file_title, heading_text in CHAPTERS:
        if heading_text.startswith("附录"):
            body = []
            for group_title, group_lines in groups:
                if group_title.startswith("附录"):
                    body.extend(group_lines)
        else:
            body = None
            prefix = heading_text.split("：")[0].strip()
            for group_title, group_lines in groups:
                if group_title.startswith(prefix):
                    body = group_lines
                    break
        if body is None:
            raise SystemExit("missing chapter: " + heading_text)
        tex_path = os.path.join(WORK, key + ".tex")
        write_tex(tex_path, convert(body, heading_text))
        name = f"{BOOK}_{key}_{file_title}.pdf"
        compile_tex(tex_path, os.path.join(OUT, name))
        made.append(name)

    entries = []
    total = 0
    for name in made:
        size = os.path.getsize(os.path.join(OUT, name))
        total += size
        entries.append({"name": name, "bytes": size})
    with open(MANIFEST, "w", encoding="utf-8") as handle:
        json.dump({
            "version": 1,
            "book": {
                "id": BOOK,
                "title": "中国剩余定理",
                "subtitle": "从《孙子算经》到环、多项式与群",
                "chapters": len(made),
                "bytes": total,
            },
            "files": entries,
        }, handle, ensure_ascii=False, indent=2)
    print(json.dumps({"chapters": len(made), "bytes": total}, ensure_ascii=False))


if __name__ == "__main__":
    if len(sys.argv) >= 3:
        src, out = sys.argv[1], sys.argv[2]
        # The heading is the caller's choice: a named artifact wants its own
        # name, while a translated page already carries the book's chapter
        # heading and must not repeat a temporary file name ("page-012",
        # ".render-0.67.2") at the top. MATH_DESK_NO_TITLE=1 asks for none.
        # `MATH_DESK_LAYOUT=handout` (article_pdf's 04 layout) prints its own
        # 题头 from MATH_DESK_HANDOUT_* and drops the Markdown H1 instead.
        layout = os.environ.get("MATH_DESK_LAYOUT", "").strip().lower()
        if layout == "handout":
            title = ""
        elif len(sys.argv) > 3:
            title = sys.argv[3]
        elif os.environ.get("MATH_DESK_NO_TITLE") == "1":
            title = ""
        else:
            title = os.path.splitext(os.path.basename(src))[0]
        # 上一次失败留下的 `.err` 不能当成这一次的报错；先删，再在失败分支重写。
        ERR_PATH = os.path.abspath(out) + ".err"
        try:
            os.remove(ERR_PATH)
        except OSError:
            pass
        try:
            with open(src, encoding="utf-8-sig") as handle:
                lines = sanitize_display_math(handle.read()).split("\n")
            # The work dir sits next to the output, not in the system temp: a
            # confined Host may not be able to write a fresh temp directory, and a
            # media copy failure used to make every image fall back to its caption.
            work = os.path.abspath(out) + ".work"
            os.makedirs(work, exist_ok=True)
            WARN_PATH = os.path.abspath(out) + ".warn"
            try:
                open(WARN_PATH, "w", encoding="utf-8").close()
            except OSError:
                WARN_PATH = ""
            SOURCE_DIR = os.path.dirname(os.path.abspath(src))
            MEDIA_DIR = work
            tex = os.path.join(work, "doc.tex")
            body = convert(lines, title, layout="handout" if layout == "handout" else "article")
            if layout == "handout":
                body = handout_title(os.path.splitext(os.path.basename(out))[0]) + body
            write_tex(tex, body, "handout" if layout == "handout" else "article")
            compile_tex(tex, out)
            print(out)
        except (SystemExit, Exception) as error:
            write_error(error)
            raise
    else:
        main()
