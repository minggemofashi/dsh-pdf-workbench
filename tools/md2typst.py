"""把整章译文 markdown 排成 Typst 文档并编译成读版 PDF（v1.5 D 的读版内核）。

    py -3 tools/md2typst.py <src.md> <out.pdf> [title]

环境变量（与 tools/md2tex.py 对齐）：

    MATH_DESK_TYPST      typst 可执行文件（解析顺序见 tools/typst_runtime.py）
    MATH_DESK_FONTSIZE   9 / 10 / 11 / 12pt，默认 11pt
    MATH_DESK_PAPER      "宽,高"（英寸）；缺省 A4，页边距 2.4cm
    MATH_DESK_NO_TITLE   1 = 文首不排标题（即使命令行给了 title）
    MATH_DESK_CJKFONT    中文字体家族，默认 Microsoft YaHei

数学：每个 `$…$` / `$$…$$` 都交给 tools/latex_to_typst.py 转成 Typst 数学。
转换器明确拒绝的构造（\\color、\\phantom、\\vspace 等）不会让整章失败：原始
LaTeX 以等宽字体照排，并向 stderr 打一条
`warning: formula not converted at line N (display math): …`。
一章里有坏公式，读者看到的是那一行 LaTeX，而不是打不开的 PDF。

和 tools/md2tex.py 的关系：CLI、环境变量、markdown 覆盖、正文观感都对齐它，
但排版内核换成 Typst（无需 TeX 发行版，字体走系统字体）。两处有意的差异：

  * `MATH_DESK_NO_TITLE=1` 优先于命令行给的 title（md2tex 里显式 title 优先）；
  * 文首的 `##` 标题不再丢弃（md2tex 会丢，避免和 title 重复；读版 PDF 宁可多
    一行，也不吞掉译文）。

降级都不会静默，一律带一条 `warning:`：
  * 公式转换失败 -> 原始 LaTeX 等宽照排（不中断整章）；
  * 表格超过 12 列 -> 逐行文本；
  * 整篇第一次编译失败 -> 不排强调（`*`/`_`）重排一次；
  * 去强调后仍失败 -> 全部公式退回原始 LaTeX 照排（最后一招，章节照样能打开）；
  * 环境变量写错 -> 退回默认纸张/字号。
"""
import hashlib
import os
import re
import shutil
import sys
from collections import deque

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import typst_runtime
from latex_to_typst import convert_latex

# A4 与 2.4cm 页边距，和 md2tex 的 geometry 一致（1in = 72pt，1cm = 28.35pt）。
A4_WIDTH = 595.28
A4_HEIGHT = 841.89
MARGIN = 68.03
DEFAULT_PT = 11.0
FONT_SIZES = (9.0, 10.0, 11.0, 12.0)

# 行距：xelatex 的 \linespread{1.32} 在 ctexart 11pt 下实测基线间距 17.88pt、
# 字号 10.91pt（≈1.64em）。Typst 的 par.leading 是行高之外的额外空隙（基础行高
# 在 11pt / Microsoft YaHei 下是 8.32pt），0.87em 得到 8.32+9.57≈17.9pt，和
# md2tex 的读版观感一致。直接写 leading: 1.32em 会比 md2tex 松 5pt。
LEADING_EM = 0.87

FENCE_RE = re.compile(r"^\s*```")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")
# 步骤编号（1）（2）比题号/小节号浅一号；结构化列表和正文里的手写标记都认。
STEP_MARKER_RE = re.compile(r"^(（\d+）|\(\d+\))\s*")
# 编号行要自成一段（P11）：`（i）…（ii）…` 挤在同一段里是「看着密」的第一来源。
NUMBERED_LINE_RE = re.compile(
    r"^\s*(?:（[ivxⅰ-ⅹ]{1,4}）|\([ivx]{1,4}\)|（\d{1,2}）|\(\d{1,2}\)|【\d{1,2}】|[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳])"
)
# 笔记 callout：`> [!类型] 标题`。类型见 `规范/04_习题PDF格式.md`。
CALLOUT_TAG_RE = re.compile(r"^>\s*\[!([^\]]+)\]\s*(.*)$")
# 模型也常把「例」写成 `[!例]`；按 `例子` 排，不另立一种块。
CALLOUT_ALIASES = {"命题": "定理", "例": "例子"}
CALLOUT_PREFIX = {
    "定义": "定义：", "定理": "定理：", "公式": "公式：",
    "例子": "例子：", "情景": "情景：", "注意": "注意：", "问题": "问题：",
}
# kind -> (颜色后缀, 框函数, 标题色)
CALLOUT_SLOTS = {
    "章首": ("z", "chapter-box", "ti-z"),
    "定义": ("a", "note-box", "ti-a"),
    "定理": ("b", "note-box", "ti-b"),
    # 引理 / 推论与定理同一种蓝框（2026-12-09 P0）；标题照写「引理 4.1.2 …」，
    # 不再补「引理：」前缀，避免「引理：引理 4.1.2」。
    "引理": ("b", "note-box", "ti-b"),
    "推论": ("b", "note-box", "ti-b"),
    "公式": ("f", "formula-box", "ti-f"),
    "情景": ("g", "note-box", "ti-g"),
    "注意": ("d", "note-box", "ti-d"),
    "问题": ("e", "note-box", "ti-e"),
}
CALLOUT_PROOF = ("证明", "推导")
# 留白层：例子与证明一样不装框（规范 §7）。
CALLOUT_PLAIN = ("例子",)
# 04 的节标题默认自动编号；标题自己写了「0. 约定」「一、…」时不能再加一层。
MANUAL_SECTION_RE = re.compile(
    r"^\s*(?:\d+(?:\.\d+)*[.、]?|[一二三四五六七八九十百]+[、.]|[（(][一二三四五六七八九十\d]+[）)]|第[\d一二三四五六七八九十百]+[题节])\s"
)
LIST_RE = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+(.*)$")
ROW_RE = re.compile(r"^\s*\|.*\|\s*$")
SEPARATOR_CELLS_RE = re.compile(r"^[\s:|-]+$")
LINK_OR_IMAGE_RE = re.compile(r"!\[([^\]]*)\]\([^)]*\)|\[([^\]]+)\]\([^)]*\)")
# 一张图：`![图注](路径 "可选 title")`。整行只有它时排成 figure，混在行里时排成
# 行内 image（宽 70%）。
IMAGE_RE = re.compile(r"!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+[\"'][^\"']*[\"'])?\s*\)")
IMAGE_LINE_RE = re.compile(r"^\s*" + IMAGE_RE.pattern + r"\s*$")
# 整章渲染时由 render() 设置；overlay / 单块渲染留空，图片退回「只排图注」的老行为。
SOURCE_DIR = ""
MEDIA_DIR = ""
# 设成 `<输出>.warn` 后，warn() 同时写进这个文件（Host 读它给模型看）。
WARN_PATH = ""
# 设成 `<输出>.err` 后，编译失败的分支把报错写进这个文件（Host 读它给模型看）。
ERR_PATH = ""

RULE_LINES = ("---", "***", "___")
PAGEBREAK_LINES = ("\\newpage", "<!-- pagebreak -->")
# 中文收尾标点：既不能出现在行首（Typst 在行内公式/代码这种「对象」之后允许
# 断行，会把它们顶到下一行行首），也要跟着行间公式走（`$$…$$。` 的句号）。
CLOSING_PUNCTUATION = "，、。；：？！）》」』】”’"
# Typst markup 里要转义的字符：反斜线、代码/数学/强调/标签/引用起始符，以及
# 会提前闭合 content block 的方括号（本模块把正文放进 [...] 里排版）。
SPECIAL_MARKUP = set("\\#$*_`<>@~[]")
# 表格超过这个列数就没法在读版页面上排了，降级成逐行文本并 warning。
MAX_TABLE_COLUMNS = 12
# 最后一道兜底：两次编译都失败时把所有公式退回原始 LaTeX 照排，保证这一章
# 至少能打开。只有 render() 在最后一次重排期间会把它打开；CLI 单进程，不存在
# 跨调用的残留。除了 formula() 之外没人写它。
RAW_MATH = {"on": False, "count": 0}
# typst 编译失败时写进 `.err` 的定位：doc.typ 行号 -> 源 md 行号（1 起），以及
# 书签块 (doc.typ 行号, 标题, 源 md 行号)。build_document 每次重建，重试只保留
# 最后一份 doc.typ，所以这里也只留最后一次的映射。
TYP_LOCATION = {"lines": {}, "blocks": []}
# callout_typst 按输出顺序记下的块标题；与 doc.typ 里 `bookmarked: true` 的行
# 一一对应（每个带标签的 `> [!类型]` 恰好写一条书签）。
BLOCK_LABELS = []

USAGE = (
    "用法：py -3 tools/md2typst.py <src.md> <out.pdf> [title]\n"
    "\n"
    "把一章 markdown 译文排成 Typst 文档并编译成读版 PDF（v1.5 D）。\n"
    "环境变量：MATH_DESK_TYPST、MATH_DESK_FONTSIZE（9/10/11/12pt，默认 11）、\n"
    "          MATH_DESK_PAPER（\"宽,高\" 英寸）、MATH_DESK_NO_TITLE=1、MATH_DESK_CJKFONT\n"
)


# ---------------------------------------------------------------- 环境与版式
def warn(message):
    """降级路径的唯一出口：stderr + `warning:` 前缀，同时写 `<输出>.warn` 给 Host 读。"""
    text = "warning: " + message
    print(text, file=sys.stderr)
    if WARN_PATH:
        try:
            with open(WARN_PATH, "a", encoding="utf-8") as handle:
                handle.write(text + "\n")
        except OSError:
            pass


def typst_error_location(text):
    """Typst 报错里的 `doc.typ:<N>` -> 一行「定位：…」；定位不到时返回空串。

    Typst 只报 `.typ` 行号，而作者手里只有 markdown。`build_document` 建了
    `TYP_LOCATION`，这里把行号翻成第几块、块标题和 md 行号。前言/模板错误在正文
    首行之前（映射里没有），第一个书签之前的错误 ordinal 也是 0——这两种都退回
    现状，不硬编块号。
    """
    match = re.search(r"doc\.typ:(\d+)", text)
    if match is None:
        return ""
    line = int(match.group(1))
    md_line = TYP_LOCATION["lines"].get(line, 0)
    if md_line <= 0:
        return ""
    ordinal = 0
    title = ""
    for block_line, block_title, _md in TYP_LOCATION["blocks"]:
        if block_line > line:
            break
        ordinal += 1
        title = block_title
    if ordinal <= 0:
        return ""
    return "定位：doc.typ 第%d行；第%d块「%s」；md 第%d行" % (line, ordinal, title, md_line)


def write_error(message):
    """编译失败的报错写进 `<输出>.err` sidecar（Host 读它回报给模型）。

    Host 用 `stdio: 'ignore'` 起 Python，stderr 拿不到；没有这个文件，Typst 的
    原话只会留在被删掉的 `.work` 里（2026-12-09 P0）。

    Typst 的原话只带 `doc.typ` 行号；定位表还活着（`finally` 删 `.work` 之前的
    这里），能翻成块/md 行时在末尾补一行 `定位：…`，Host 解析它复用 LaTeX 那套
    「第几块 / md 第几行」文案。
    """
    text = str(message).strip() or "转换器失败（没有错误信息）"
    location = typst_error_location(text)
    if location:
        text += "\n" + location
    if ERR_PATH:
        try:
            with open(ERR_PATH, "w", encoding="utf-8", newline="\n") as handle:
                handle.write(text + "\n")
        except OSError:
            pass


def font_size():
    raw = os.environ.get("MATH_DESK_FONTSIZE", "").strip()
    if raw == "":
        return DEFAULT_PT
    value = raw[:-2].strip() if raw.lower().endswith("pt") else raw
    try:
        size = float(value)
    except ValueError:
        warn("MATH_DESK_FONTSIZE=%r 不是字号，改用 %.0fpt" % (raw, DEFAULT_PT))
        return DEFAULT_PT
    if size not in FONT_SIZES:
        warn("MATH_DESK_FONTSIZE=%r 不在 9/10/11/12pt 里，改用 %.0fpt" % (raw, DEFAULT_PT))
        return DEFAULT_PT
    return size


def paper_size():
    """(宽, 高)，单位 pt。MATH_DESK_PAPER 用英寸，和 md2tex 的 geometry 一致。"""
    raw = os.environ.get("MATH_DESK_PAPER", "").strip()
    if "," in raw:
        width_text, _, height_text = raw.partition(",")
        try:
            width = float(width_text) * 72.0
            height = float(height_text) * 72.0
        except ValueError:
            warn("MATH_DESK_PAPER=%r 不是 \"宽,高\" 英寸数值，改用 A4" % raw)
            return A4_WIDTH, A4_HEIGHT
        # 2in–40in：再小排不下一个中文字，再大基本是把单位写错了。
        if 144.0 <= width <= 2880.0 and 144.0 <= height <= 2880.0:
            return width, height
        warn("MATH_DESK_PAPER=%r 超出 2–40 英寸，改用 A4" % raw)
    elif raw != "":
        warn("MATH_DESK_PAPER=%r 不是 \"宽,高\" 形式，改用 A4" % raw)
    return A4_WIDTH, A4_HEIGHT


def cjk_font():
    """中文正文字体。SimSun 在显示器上太细，默认用 Windows 自带的雅黑。"""
    raw = os.environ.get("MATH_DESK_CJKFONT", "").strip()
    return raw if raw != "" else "Microsoft YaHei"


def typst_string(text):
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def typst_content(text):
    """一段纯文本放进 `[...]` 内容块的转义（题头用；字符串会带引号）。"""
    out = text.replace("\\", "\\\\")
    for char in ("#", "$", "[", "]", "_", "*", "`", "<", ">", "@", "~", "/"):
        out = out.replace(char, "\\" + char)
    return out


CALLOUT_TYPST = r"""// ---- 笔记 callout（规范/04「笔记 callout」）：十种块 + 荧光 ----
#let note-font = ("SimHei", "Microsoft YaHei")
#let bg-a = rgb("#f3f4f6")
#let bar-a = rgb("#828791")
#let ti-a = rgb("#283040")
#let bg-b = rgb("#e4edfb")
#let bar-b = rgb("#1c345e")
#let ti-b = rgb("#1c345e")
#let bg-c = rgb("#f0f8f0")
#let bar-c = rgb("#567c5c")
#let ti-c = rgb("#34583a")
#let bg-d = rgb("#fcf6e9")
#let bar-d = rgb("#a8843a")
#let ti-d = rgb("#765a20")
#let bg-e = rgb("#f6f1f8")
#let bar-e = rgb("#76608c")
#let ti-e = rgb("#523e66")
#let bg-z = rgb("#e9eff9")
#let bar-z = rgb("#1c345e")
#let ti-z = rgb("#1c345e")
#let bar-f = rgb("#1c345e")
#let ti-f = rgb("#1c345e")
#let bg-g = rgb("#fcf0eb")
#let bar-g = rgb("#aa6e5a")
#let ti-g = rgb("#8c5037")
#let hl = rgb("#fff1ad")
#let note-box(body, fill: bg-a, bar: bar-a) = block(
  width: 100%, breakable: true, fill: fill,
  inset: (left: 7pt, right: 7pt, top: 5pt, bottom: 5pt),
  stroke: (left: 2.2pt + bar),
  radius: 1.2pt, above: 10pt, below: 10pt,
  [#set par(first-line-indent: 0em, spacing: 0.6em)
   #body],
)
#let chapter-box(body) = block(
  width: 100%, breakable: true, fill: bg-z,
  inset: (left: 10pt, right: 10pt, top: 8pt, bottom: 8pt),
  stroke: (top: 1pt + bar-z, bottom: 1pt + bar-z),
  above: 10pt, below: 10pt,
  [#set par(first-line-indent: 0em, spacing: 0.6em)
   #body],
)
#let formula-box(body) = block(
  width: 100%, breakable: true, fill: white,
  inset: (left: 8pt, right: 8pt, top: 5pt, bottom: 5pt),
  stroke: 0.8pt + bar-f,
  radius: 1.2pt, above: 10pt, below: 10pt,
  [#set par(first-line-indent: 0em, spacing: 0.6em)
   #body],
)
// 留白层：例子 / 证明 / 推导不装框，只有标题染色 + 块前块后 8pt（规范 §7）。
#let plain-layer(body) = block(
  width: 100%, above: 8pt, below: 8pt,
  [#set par(first-line-indent: 0em, spacing: 0.6em)
   #body],
)
// 证明 / 推导：行距 1.5（Typst 用 leading 表达），其余同留白层。
#let proof-layer(body) = block(
  width: 100%, above: 8pt, below: 8pt,
  [#set par(first-line-indent: 0em, spacing: 0.6em, leading: 0.85em)
   #body],
)
#let hl-band(body) = block(
  width: 100%, breakable: true, fill: hl,
  inset: (left: 7pt, right: 7pt, top: 5pt, bottom: 5pt),
  radius: 1.2pt, above: 10pt, below: 10pt,
  [#set par(first-line-indent: 0em, spacing: 0.6em)
   #align(center)[#body]],
)
#let callout-title(color, label) = block(below: 2pt)[#text(font: note-font, fill: color)[#label]]
"""


def preamble():
    """Typst 文档设置，对应 md2tex 的 PREAMBLE（观感逐项对齐）。"""
    width, height = paper_size()
    size = font_size()
    # The translated reading PDF is typeset at the book's small body size and
    # gets its heading levels from the cached block rows. Typst's own heading
    # font is 1.4em before the show rule's relative size, so the old em values
    # made level 1/2 16.13pt at 9pt body (reported too large) and gave the
    # first two levels the same size. Use absolute sizes for this path only:
    # a clear hierarchy without the huge chapter titles. Other reading PDFs
    # keep their existing look.
    translated = os.environ.get("MATH_DESK_TRANSLATED_READING", "").strip() == "1"
    if translated:
        heading_show = [
            "#show heading.where(level: 1): it => block(",
            "  above: 1.15em, below: 0.65em,",
            ")[#text(size: %.2fpt, weight: \"bold\", it.body)]" % (size * 1.40),
            "#show heading.where(level: 2): it => block(",
            "  above: 1em, below: 0.55em,",
            ")[#text(size: %.2fpt, weight: \"bold\", it.body)]" % (size * 1.20),
            "#show heading.where(level: 3): it => block(",
            "  above: 0.9em, below: 0.5em,",
            ")[#text(size: %.2fpt, weight: \"bold\", it.body)]" % (size * 1.08),
        ]
    else:
        heading_show = [
            "#show heading.where(level: 1): it => block(",
            "  above: 1.15em, below: 0.65em,",
            ")[#text(size: 1.28em, weight: \"bold\", it.body)]",
            "#show heading.where(level: 2): it => block(",
            "  above: 1em, below: 0.55em,",
            ")[#text(size: 1.14em, weight: \"bold\", it.body)]",
            "#show heading.where(level: 3): it => block(",
            "  above: 0.9em, below: 0.5em,",
            ")[#text(size: 1.04em, weight: \"bold\", it.body)]",
        ]
    lines = [
        "// 由 tools/md2typst.py 生成（v1.5 D：Typst 读版 PDF）。",
        "// 要改版式请改工具里的 preamble()，不要手改这个临时文件。",
        "#set page(",
        "  width: %.2fpt," % width,
        "  height: %.2fpt," % height,
        "  margin: %.2fpt," % MARGIN,
        "  numbering: \"1\",",
        ")",
        "#set text(font: (%s, \"New Computer Modern\"), lang: \"zh\", size: %.2fpt)"
        % (typst_string(cjk_font()), size),
        "#set par(",
        "  justify: true,",
        "  leading: %gem," % LEADING_EM,
        "  spacing: 0.35em,",
        "  first-line-indent: (amount: 2em, all: true),",
        ")",
        "#set heading(numbering: none)",
        *heading_show,
        "#set list(indent: 1.4em, body-indent: 0.6em, spacing: 0.3em)",
        "#set enum(indent: 1.4em, body-indent: 0.6em, spacing: 0.3em)",
        "#set enum(numbering: n => text(fill: luma(115), size: 10pt, numbering(\"（1）\", n)))",
        "#show quote.where(block: true): it => block(",
        "  width: 100%,",
        "  stroke: (left: 2pt + luma(180)),",
        "  inset: (left: 10pt, top: 2pt, bottom: 2pt),",
        "  above: 0.6em, below: 0.6em,",
        ")[#text(style: \"normal\", it.body)]",
        "#show raw.where(block: true): it => block(",
        "  width: 100%,",
        "  inset: 8pt,",
        "  stroke: 0.5pt + luma(200),",
        "  radius: 2pt,",
        "  fill: luma(250),",
        "  above: 0.7em, below: 0.7em,",
        ")[#text(size: 0.9em, it)]",
        "#show math.equation.where(block: true): set block(above: 0.8em, below: 0.8em)",
        "#show table: set text(size: 0.95em)",
    ]
    return "\n".join(lines) + "\n" + CALLOUT_TYPST


def handout_preamble():
    """04 版式（`规范/04_习题PDF格式.md` 第 8 节）：题头、页眉页码、编号节。

    和 `preamble()` 一样是读版 PDF 的另一套外壳；`MATH_DESK_LAYOUT=handout`
    时由 article_pdf 选中，题头文字来自 `MATH_DESK_HANDOUT_*`。
    """
    def env(name):
        return typst_content(os.environ.get(name, "").strip())

    source = os.environ.get("MATH_DESK_HANDOUT_SOURCE", "").strip()
    summary = os.environ.get("MATH_DESK_HANDOUT_SUMMARY", "").strip()
    title_note = []
    if source != "" or summary != "":
        title_note = [
            "  #v(8pt)",
            "  #text(size: 9pt, fill: dk)[%s#h(1.4em)|#h(1.4em)%s] \\" % (env("MATH_DESK_HANDOUT_SOURCE"), env("MATH_DESK_HANDOUT_SUMMARY")),
        ]
    lines = [
        "// 由 tools/md2typst.py 生成（04 版式：导读 / 长文）。",
        "#let acc = rgb(\"#1c345e\")",
        "#let soft = rgb(\"#f4f4f1\")",
        "#let ln = rgb(\"#afafaf\")",
        "#let dk = rgb(\"#5a5a5a\")",
        "#let bodyfont = (\"SimSun\", \"Microsoft YaHei\")",
        "#let headfont = (\"SimHei\", \"Microsoft YaHei\")",
        "#let bookline = [%s]" % env("MATH_DESK_HANDOUT_BOOKLINE"),
        "#let headline = [%s]" % env("MATH_DESK_HANDOUT_HEADLINE"),
        "#let setname = [%s]" % env("MATH_DESK_HANDOUT_TITLE"),
        "#set page(",
        "  paper: \"a4\",",
        "  margin: (left: 2.35cm, right: 2.35cm, top: 2.75cm, bottom: 2.3cm),",
        "  header: context {",
        "    if counter(page).get().first() == 1 { return }",
        "    set text(size: 9pt, fill: dk, font: bodyfont)",
        "    grid(columns: (1fr, auto), align: (left, right), bookline, setname)",
        "    v(-3pt)",
        "    line(length: 100%, stroke: 0.4pt + ln)",
        "  },",
        "  footer: context {",
        "    set text(size: 9pt, fill: dk, font: bodyfont)",
        "    align(center, counter(page).display(\"1\"))",
        "  },",
        ")",
        "#set text(font: bodyfont, size: 11pt, lang: \"zh\", region: \"cn\")",
        "#set par(",
        "  justify: true,",
        "  leading: 0.55em,",
        "  spacing: 0.5em,",
        "  first-line-indent: (amount: 2em, all: true),",
        ")",
        "#set math.equation(numbering: none)",
        "#set heading(numbering: \"1\")",
        "#set enum(numbering: n => text(fill: dk, size: 10pt, numbering(\"（1）\", n)))",
        "#show heading: set par(first-line-indent: 0em)",
        "#show heading.where(level: 1): it => context {",
        "  let num = if it.numbering != none {",
        "    numbering(it.numbering, ..counter(heading).get())",
        "  }",
        "  block(",
        "    above: 1.15em,",
        "    below: 0.55em,",
        "    {",
        "      text(font: headfont, size: 13.2pt, fill: acc)[#num#h(0.75em)#it.body]",
        "      v(-0.15em)",
        "      line(length: 100%, stroke: 0.4pt + ln)",
        "    },",
        "  )",
        "}",
        "#show heading.where(level: 2): it => block(above: 1em, below: 0.5em)[#text(font: headfont, size: 12pt, it.body)]",
        "#let prf(body) = block(above: 0.5em, below: 0.7em)[",
        "  #text(font: headfont)[证明]#h(0.8em)#body#h(1fr)#box[□]",
        "]",
        "#let sol(body) = block(above: 0.5em, below: 0.7em)[",
        "  #text(font: headfont)[解]#h(0.8em)#body",
        "]",
        "#let note(body) = block(above: 0.5em, below: 0.3em)[",
        "  #text(font: headfont, fill: acc)[说明]#h(0.8em)#body",
        "]",
        "#let stmt(body) = block(",
        "  width: 100%,",
        "  fill: soft,",
        "  inset: (left: 9.5pt, right: 7pt, top: 5pt, bottom: 5pt),",
        "  stroke: (left: 2.2pt + acc),",
        "  radius: 1.2pt,",
        "  above: 4pt,",
        "  below: 7pt,",
        "  body,",
        ")",
        "#let aside(body) = block(",
        "  width: 100%,",
        "  fill: soft,",
        "  inset: (left: 9.5pt, right: 7pt, top: 5pt, bottom: 5pt),",
        "  stroke: (left: 2.2pt + ln),",
        "  radius: 1.2pt,",
        "  above: 5pt,",
        "  below: 6pt,",
        "  body,",
        ")",
        "// ===== 题头 =====",
        "#align(center)[",
        "  #text(size: 9pt, fill: dk)[#headline] \\",
        "  #v(7pt)",
        "  #text(size: 17.5pt, weight: \"bold\", font: headfont)[#setname] \\",
    ] + title_note + [
        "]",
        "#v(10pt)",
        "#line(length: 100%, stroke: 1.1pt + acc)",
        "#v(3pt)",
    ]
    return "\n".join(lines) + "\n" + CALLOUT_TYPST


# ------------------------------------------------------------------ 行内排版
def escape_markup(text):
    """把一段纯文本变成 Typst markup 文本（`*`、`$`、`#` 之类都转义）。"""
    out = []
    index = 0
    length = len(text)
    while index < length:
        char = text[index]
        # `//` 在 markup 里是行注释起始（前面有空格时会把整行后半段吃掉），
        # 所以成对的斜线逐个转义；单个 `/` 不是特殊字符，保持原样。
        if char == "/" and text[index + 1:index + 2] == "/":
            out.append("\\/\\/")
            index += 2
            continue
        if char in SPECIAL_MARKUP:
            out.append("\\" + char)
        else:
            out.append(char)
        index += 1
    return "".join(out)


def raw_inline(text, collapse=True):
    """等宽照排一段文字（转换失败的公式、行内代码）。"""
    if collapse:
        text = " ".join(text.split())
    ticks = max((len(run) for run in re.findall(r"`+", text)), default=0)
    fence = "`" * (ticks + 1)
    pad = " " if text.startswith("`") or text.endswith("`") else ""
    return fence + pad + text + pad + fence


def describe_failure(result):
    if result.error:
        category = str(result.error.get("category") or "error")
        message = str(result.error.get("message") or "").strip()
        return "%s: %s" % (category, message) if message else category
    return "转换结果为空"


def formula(latex, line, display, suffix=""):
    """一个公式 -> Typst 数学；转换不出来就等宽照排 + warning，不中断整章。"""
    body = latex.replace("$", "").strip()
    if RAW_MATH["on"]:
        # 兜底重排：不信任转换结果，直接照排 LaTeX 源码（warning 由 render() 汇总）。
        RAW_MATH["count"] += 1
        return raw_inline(body) + escape_markup(suffix)
    result = convert_latex(body, display=display)
    typst = (result.typst or "").strip()
    if typst == "":
        warn(
            "formula not converted at line %d (%s): %s"
            % (line, "display math" if display else "inline math", describe_failure(result))
        )
        return raw_inline(body) + escape_markup(suffix)
    if display:
        if suffix:
            # 句末标点放进公式里，跟着居中的行间公式走，不在页面左边留一行「。」
            return '$ %s "%s" $' % (typst, suffix)
        return "$ %s $" % typst
    return "$%s$" % typst


def glue_closing_punctuation(rendered, text, index):
    """把紧跟行内对象的中文收尾标点并进同一个不可断行盒子。

    `$x$；` 这种位置 Typst 允许断行，实测会把「；」顶到下一行行首（中文排版
    不该出现的行首标点）。#box 让公式和标点成为不可分割的一格。

    `#box[…]` 是代码表达式，后面紧跟 `(`、`[`、`.` 会被 Typst 当成函数调用或
    字段访问（"expected function, found content"），这种位置退回不 box：宁可
    偶尔一个标点顶到行首，也不要整章编译失败。
    """
    start = index
    while index < len(text) and text[index] in CLOSING_PUNCTUATION:
        index += 1
    if index == start:
        return rendered, start
    if index < len(text) and text[index] in "([.":
        return rendered, start
    return "#box[%s%s]" % (rendered, text[start:index]), index


def image_embedding_path(src):
    """把 markdown 里的图片地址解析成本机文件；解析不了返回 None（只排图注）。

    只认本地文件：http(s) / data: 这种在排版阶段拿不到，直接跳过并 warning。
    相对路径按**源 md 所在目录**解析（`article_pdf` 把 md 和目标 PDF 放在同一
    产物目录，模型写 `figure-xxx.svg` 就能对上）。
    """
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


def copy_image(path):
    """把图片拷进排版临时目录，返回写进 .typ 的文件名（内容哈希，天然去重）。"""
    extension = os.path.splitext(path)[1].lower() or ".png"
    name = hashlib.sha1(path.encode("utf-8")).hexdigest()[:12] + extension
    target = os.path.join(MEDIA_DIR, name)
    if not os.path.isfile(target):
        shutil.copyfile(path, target)
    return name


def figure_image(alt, src, width="80%", inline=False):
    """一张图 -> Typst 的 figure（或行内 image）。

    `MEDIA_DIR` 为空（overlay、单块渲染）时保持老行为：只排图注文字。
    """
    alt_text = escape_markup(alt.strip()) if alt.strip() else ""
    if MEDIA_DIR == "":
        return alt_text
    path = image_embedding_path(src)
    if path is None:
        return alt_text
    name = copy_image(path)
    if inline:
        return '#image("%s", width: %s)' % (name, width)
    if alt_text:
        figure = '#figure(image("%s", width: %s), caption: [%s])' % (name, width, alt_text)
    else:
        figure = '#figure(image("%s", width: %s))' % (name, width)
    # 规范 §10.8：图与正文前后各 8pt。
    return "#block(above: 8pt, below: 8pt)[%s]" % figure


def inline_image(markup):
    """行内位置的一张图；地址解析不了就退回图注文字。"""
    match = IMAGE_RE.match(markup)
    if match is None:
        return ""
    return figure_image(match.group(1), match.group(2), width="70%", inline=True)


def render_inline(text, line, depth=0, plain=False):
    """markdown 行内语法 -> Typst markup（数学单独走 formula()）。

    `plain=True` 是兜底模式：不排粗体/斜体，把 `*`、`_` 全部当普通字符转义。
    只在整个文档第一次编译失败时用（见 render()），保证再怪的强调写法也不会
    让一章打不开——数学、代码、表格、列表照旧。
    """
    slots = []

    def hold(rendered):
        slots.append(rendered)
        return "\x01%d\x01" % (len(slots) - 1)

    # 图片：整章渲染时嵌进 PDF（`MEDIA_DIR` 非空），overlay 等场景仍旧只留图注；
    # 链接只留文字，`![…](…)` 之后不再参与转义。
    if "[" in text:
        text = LINK_OR_IMAGE_RE.sub(
            lambda match: hold(
                inline_image(match.group(0))
                if match.group(0).startswith("!")
                else render_inline(match.group(2), line, plain=plain)
            ),
            text,
        )

    out = []
    buffer = []

    def flush():
        if buffer:
            out.append(escape_markup("".join(buffer)))
            buffer.clear()

    index = 0
    length = len(text)
    while index < length:
        char = text[index]
        if char == "$":
            if text.startswith("$$", index):
                end = text.find("$$", index + 2)
                if end < 0:
                    buffer.append(text[index:index + 2])
                    index += 2
                    continue
                flush()
                warn("display math inside a paragraph at line %d: 已按行内公式排版" % line)
                out.append(formula(text[index + 2:end], line, display=False))
                index = end + 2
                continue
            end = text.find("$", index + 1)
            if end < 0:
                buffer.append(char)
                index += 1
                continue
            body = text[index + 1:end]
            if body.strip() == "":
                buffer.append(text[index:end + 1])
                index = end + 1
                continue
            flush()
            piece, index = glue_closing_punctuation(formula(body, line, display=False), text, end + 1)
            out.append(piece)
            continue
        if char == "`":
            end = text.find("`", index + 1)
            if end < 0:
                buffer.append(char)
                index += 1
                continue
            flush()
            piece, index = glue_closing_punctuation(
                raw_inline(text[index + 1:end], collapse=False), text, end + 1
            )
            out.append(piece)
            continue
        # 荧光：`==内容==` 行内高亮。Typst 的 highlight 本身可断行，比 LaTeX 的
        # \colorbox 宽松；整段荧光由 callout 层排成色带（见 callout_typst）。
        if not plain and depth == 0 and text.startswith("==", index):
            end = text.find("==", index + 2)
            inner_raw = text[index + 2:end] if end > index + 2 else ""
            if end > index + 2 and "==" not in inner_raw and inner_raw.strip() != "":
                flush()
                lead = " " if inner_raw[:1].isspace() else ""
                trail = " " if inner_raw[-1:].isspace() else ""
                inner = render_inline(inner_raw.strip(), line, depth + 1, plain)
                out.append(lead + "#highlight(fill: hl)[" + inner + "]" + trail)
                index = end + 2
                continue
        # 强调只认「内容里没有同类记号、去掉首尾空白后非空」的成对标记（和
        # md2tex 的正则、Typst 的强调边界都一致）：`***粗斜体***`、`2*3*4`
        # 这类含糊写法宁可原样转义，也不要让一个落单的 `*` 去段落末尾找配对。
        # 模型常把空格写进标记里（`** 文字 **`）：空格留在外面、内容加粗，
        # 这样标记会被吃掉，而不是漏成字面 `**`。
        if not plain and depth == 0 and text.startswith("**", index):
            end = text.find("**", index + 2)
            inner_raw = text[index + 2:end] if end > index + 2 else ""
            if end > index + 2 and "*" not in inner_raw and inner_raw.strip() != "":
                flush()
                lead = " " if inner_raw[:1].isspace() else ""
                trail = " " if inner_raw[-1:].isspace() else ""
                inner = render_inline(inner_raw.strip(), line, depth + 1, plain)
                out.append(lead + "*" + inner + "*" + trail)
                index = end + 2
                continue
        if not plain and depth == 0 and text.startswith("__", index):
            end = text.find("__", index + 2)
            inner_raw = text[index + 2:end] if end > index + 2 else ""
            if end > index + 2 and "_" not in inner_raw and inner_raw.strip() != "":
                flush()
                lead = " " if inner_raw[:1].isspace() else ""
                trail = " " if inner_raw[-1:].isspace() else ""
                inner = render_inline(inner_raw.strip(), line, depth + 1, plain)
                out.append(lead + "*" + inner + "*" + trail)
                index = end + 2
                continue
        if not plain and depth == 0 and char == "*":
            end = text.find("*", index + 1)
            if end > index + 1 and not text.startswith("**", index + 1) \
                    and not text.startswith("**", end) \
                    and not text[index + 1].isspace() and not text[end - 1].isspace():
                flush()
                inner = render_inline(text[index + 1:end], line, depth + 1, plain)
                out.append("_" + inner + "_")
                index = end + 1
                continue
        buffer.append(char)
        index += 1
    flush()
    rendered = "".join(out)
    for slot, value in enumerate(slots):
        rendered = rendered.replace("\x01%d\x01" % slot, value)
    return rendered


def text_block(text, line, plain=False):
    """一行块级文字 -> Typst markup，避开行首会被当成结构标记的字符。"""
    rendered = render_inline(text, line, plain=plain)
    if rendered[:1] in ("=", "/"):
        rendered = "\\" + rendered
    return rendered


def prose(text, line, plain=False, layout="article"):
    """Paragraph text, with a literal leading `（1）` in the lighter colour."""
    match = STEP_MARKER_RE.match(text)
    if match is None:
        return text_block(text, line, plain)
    marker = text_block(match.group(1), line, plain)
    fill = "dk" if layout == "handout" else "luma(115)"
    return "#text(fill: %s, size: 10pt)[%s]%s" % (fill, marker, text_block(text[match.end():], line, plain))


# -------------------------------------------------------------- 数学定界归一
def normalize_math_delimiters(line):
    """把模型爱用的 \\(…\\) 和 \\[…\\] 归一成 $…$ 和 $$…$$（同 md2tex）。"""
    line = re.sub(r"(?<!\\)\\\(", "$", line)
    line = re.sub(r"(?<!\\)\\\)", "$", line)
    line = re.sub(r"(?<!\\)\\\[", "$$", line)
    line = re.sub(r"(?<!\\)\\\]", "$$", line)
    return line


def split_tail_punctuation(tail):
    """`$$…$$。` 里紧跟公式的句末标点：它属于公式，不属于下一段。"""
    end = 0
    while end < len(tail) and tail[end] in CLOSING_PUNCTUATION:
        end += 1
    return tail[:end], tail[end:]


def tokenize(lines):
    """把源行切成四元组 ("text", 行, 行号, "") / ("display", 公式, 行号, 句末标点)。

    行间公式连同它跨的若干行被单独提出来，前后文各自成段；代码块里的 `$$`
    和 `\\(` 原样保留，不动（样板里的代码不该被数学归一化改写）。多行行间公式
    遇到空行就收手：宁可留一条 warning，也不要让一个没闭合的 `$$` 吞掉整章。
    """
    tokens = []
    in_code = False
    queue = deque((index, line) for index, line in enumerate(lines))
    while queue:
        index, line = queue.popleft()
        line_number = index + 1
        if FENCE_RE.match(line):
            in_code = not in_code
            tokens.append(("text", line, line_number, ""))
            continue
        if in_code:
            tokens.append(("text", line, line_number, ""))
            continue
        if line.lstrip().startswith(">"):
            # 整块引用（含 `> [!类型]` 笔记块）当一个 token：块里的 `$$` 是块内的
            # 行间公式，先抽走会把一个 callout 劈成两半（md2tex 同样按整块收）。
            block_lines = [line]
            while queue and queue[0][1].lstrip().startswith(">"):
                block_lines.append(queue.popleft()[1])
            tokens.append(("quote", block_lines, line_number, ""))
            continue
        line = normalize_math_delimiters(line)
        if "$$" not in line:
            tokens.append(("text", line, line_number, ""))
            continue
        start = line.find("$$")
        prefix = line[:start]
        if prefix.strip():
            tokens.append(("text", prefix, line_number, ""))
        rest = line[start + 2:]
        end = rest.find("$$")
        if end >= 0:
            suffix, tail = split_tail_punctuation(rest[end + 2:])
            tokens.append(("display", rest[:end].strip(), line_number, suffix))
            if tail.strip():
                queue.appendleft((index, tail))
            continue
        parts = [rest]
        closed = False
        suffix = ""
        while queue:
            next_index, next_line = queue.popleft()
            if FENCE_RE.match(next_line):
                parts.append(next_line)
                continue
            if next_line.strip() == "":
                break
            next_line = normalize_math_delimiters(next_line)
            position = next_line.find("$$")
            if position < 0:
                parts.append(next_line)
                continue
            parts.append(next_line[:position])
            closed = True
            suffix, tail = split_tail_punctuation(next_line[position + 2:])
            if tail.strip():
                queue.appendleft((next_index, tail))
            break
        if not closed:
            warn("unclosed display math at line %d: 已按到空行为止收尾" % line_number)
        body = " ".join(part.strip() for part in parts if part.strip())
        tokens.append(("display", body, line_number, suffix))
    return tokens


# ------------------------------------------------------------------ 块级排版
def next_list_item(tokens, start):
    """松散列表：空行之后若还是列表项，就不算断开。"""
    index = start
    while index < len(tokens):
        kind, value, _line, _suffix = tokens[index]
        if kind != "text":
            return None
        if value.strip() == "":
            index += 1
            continue
        return LIST_RE.match(value)
    return None


def longest_backtick_run(lines):
    longest = 0
    for line in lines:
        for run in re.findall(r"`+", line):
            longest = max(longest, len(run))
    return longest


def code_block(tokens, index):
    _kind, value, _line, _suffix = tokens[index]
    info = value.strip()[3:].strip()
    body = []
    index += 1
    while index < len(tokens):
        kind, value, _line, _suffix = tokens[index]
        if kind == "text" and FENCE_RE.match(value):
            index += 1
            break
        body.append(value.rstrip())
        index += 1
    fence = "`" * max(3, longest_backtick_run(body) + 1)
    language = ""
    if info:
        language = re.sub(r"[^A-Za-z0-9_+.-]", "", info.split()[0])
    text = "\n".join(body)
    return "%s%s\n%s\n%s" % (fence, language, text, fence), index


def split_cells(line):
    """按 `|` 切表格单元格，但不切数学模式里的竖线。

    `$\\tilde\\varphi|_R=\\varphi$` 是一格：竖线属于公式。原来只处理了 `\\|`，
    不认 `$…$`，于是这行被切成两半、`_R` 掉出数学模式（2026-12-09 真机）。
    """
    text = line.strip()
    if text.startswith("|"):
        text = text[1:]
    if text.endswith("|") and not text.endswith("\\|"):
        text = text[:-1]
    cells = []
    current = []
    escaped = False
    in_math = False
    index = 0
    while index < len(text):
        char = text[index]
        if escaped:
            # `\|` 原样留在单元格里：数学里的 \| 是范数记号，不能当表格分隔符。
            current.append(char)
            escaped = False
            index += 1
            continue
        if char == "\\":
            current.append(char)
            escaped = True
            index += 1
            continue
        if text.startswith("$$", index):
            in_math = not in_math
            current.append("$$")
            index += 2
            continue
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


def cell_plain(text):
    """单元格的纯文本长度，用来挑最长列（与 md2tex.table_column_spec 同规则）。"""
    text = re.sub(r"\$\$?(.+?)\$\$?",
                  lambda m: re.sub(r"\\[a-zA-Z]+|[{}]", "", m.group(1)), text)
    text = re.sub(r"\*\*?|__|`", "", text)
    return text.strip()


def table_block(tokens, index, plain=False):
    """管道表格 -> Typst table（booktabs 风格横线）；太宽就降级并 warning。"""
    rows = []
    start_line = tokens[index][2]
    while index < len(tokens):
        kind, value, line, _suffix = tokens[index]
        if kind != "text" or not ROW_RE.match(value):
            break
        cells = split_cells(value)
        if not SEPARATOR_CELLS_RE.match("".join(cells)):
            rows.append((cells, line))
        index += 1
    if not rows:
        warn("table at line %d has no rows; 已丢弃" % start_line)
        return "", index
    columns = max(len(cells) for cells, _line in rows)
    if columns > MAX_TABLE_COLUMNS:
        warn(
            "table at line %d has %d columns (max %d); 已降级为逐行文本"
            % (start_line, columns, MAX_TABLE_COLUMNS)
        )
        paragraphs = []
        for cells, line in rows:
            paragraphs.append(text_block(" ｜ ".join(cells), line, plain))
        return "\n\n".join(paragraphs), index
    widths = []
    for column in range(columns):
        widths.append(max(len(cell_plain(cells[column])) if column < len(cells) else 0
                          for cells, _line in rows))
    longest = widths.index(max(widths)) if widths else 0
    spec = ", ".join("1fr" if column == longest else "auto" for column in range(columns))
    lines = [
        "#table(",
        "  columns: (%s)," % spec,
        "  align: left,",
        "  stroke: none,",
        "  inset: (x: 6pt, y: 5pt),",
        "  table.hline(stroke: 0.7pt),",
    ]
    for row_index, (cells, line) in enumerate(rows):
        padded = cells + [""] * (columns - len(cells))
        rendered = ", ".join("[" + text_block(cell, line, plain) + "]" for cell in padded[:columns])
        if row_index == 0:
            lines.append("  table.header(%s)," % rendered)
            lines.append("  table.hline(stroke: 0.4pt),")
        else:
            lines.append("  %s," % rendered)
    lines.append("  table.hline(stroke: 0.7pt),")
    lines.append(")")
    # 规范 §3：表格字号比正文小一号（LaTeX 侧是 \small）。
    return "#[#set text(size: 0.9em)\n%s\n]" % "\n".join(lines), index


def band_paragraphs(body):
    """整段只有一个 `#highlight` 时排成居中色带（规范 §1 荧光两种形态）。"""
    fixed = []
    for chunk in body.split("\n\n"):
        text = chunk.strip()
        prefix = "#highlight(fill: hl)["
        if text.startswith(prefix) and text.endswith("]") \
                and "#highlight" not in text[len(prefix):-1]:
            fixed.append("#hl-band[\n  %s\n]" % text[len(prefix):-1])
            continue
        fixed.append(chunk)
    return "\n\n".join(fixed)


def callout_typst(kind, title, body_lines, line_number, plain=False, layout="article", state=None):
    """一个 callout：书签 + 框（规范 §1/§2/§4）。"""
    kind = CALLOUT_ALIASES.get(kind, kind)
    prefix = CALLOUT_PREFIX.get(kind, "")
    label = (prefix + title) if (prefix and title) else (title or kind)
    # 书签顺序 = 输出顺序：先记下这一块的标题，再排它的正文（正文里嵌套的
    # callout 会接着记，和它们写出的书签先后一致）。
    BLOCK_LABELS.append(label)
    body = render_blocks(tokenize(body_lines), plain, layout, state).strip()
    body = band_paragraphs(body)
    # 书签分级（规范 04 §10.6）：章首 1、参考/辅助层 2、留白层 3。
    # Typst 的 outline 只按标题级别嵌套；LaTeX 侧从 0 起（章首 0、框 1、留白 2），
    # 两边语义一致、只是编号起点差一。
    # `place(hide[…])` 让这颗标题不进版面、却仍参与书签：直接 hide 会留出空行，
    # 用 show 规则隐藏整级又会误伤真实的 `##` 标题。
    level = 1 if kind == "章首" else (3 if kind in CALLOUT_PROOF or kind in CALLOUT_PLAIN else 2)
    bookmark = ('\n#place(hide[#heading(level: %d, outlined: true, bookmarked: true, '
                'numbering: none)[%s]])') % (level, text_block(label, line_number, plain))
    if kind not in CALLOUT_SLOTS and kind not in CALLOUT_PROOF and kind not in CALLOUT_PLAIN:
        # 未知类型不静默（P10）：warning + 普通段落，标题保留。
        warn("unknown callout type '%s'（按普通段落排，标题保留）" % kind)
        head = '#text(font: note-font, fill: ti-b)[%s]\\\n' % text_block(label, line_number, plain)
        return "\n".join([bookmark, "#plain-layer[", head + body, "]"])
    if kind in CALLOUT_PROOF:
        return "\n".join([
            bookmark,
            "#proof-layer[",
            '  #text(font: note-font, fill: ti-b)[%s]#h(0.6em)%s' % (kind, body),
            "  #v(-0.2em)",
            "  #align(right)[□]",
            "]",
        ])
    if kind in CALLOUT_PLAIN:
        return "\n".join([
            bookmark,
            "#plain-layer[",
            '  #text(font: note-font, fill: ti-c)[%s]\\\n%s' % (text_block(label, line_number, plain), body),
            "]",
        ])
    slot, box, color = CALLOUT_SLOTS.get(kind, ("b", "note-box", "ti-b"))
    if box == "note-box":
        open_tag = "#note-box(fill: bg-%s, bar: bar-%s)[" % (slot, slot)
    elif box == "chapter-box":
        open_tag = "#chapter-box["
    else:
        open_tag = "#formula-box["
    # 标题与正文同一段（用换行 `\` 而不是独立 block）：分页时标题不会被单独
    # 留在页底，框里只剩一行标题。
    head = "#text(font: note-font, fill: %s)[%s]\\\n" % (color, text_block(label, line_number, plain))
    return "\n".join([bookmark, open_tag, head + body, "]"])


def callout_or_quote(raw_lines, line_number, plain=False, layout="article", state=None):
    """One quote token -> quote text and/or callouts, in source order.

    A tag line opens a new block even when the previous block has no blank `>`
    line, so one token may hold several adjacent callouts.
    """
    state = {"callouts": 0} if state is None else state
    segments = []
    for raw in raw_lines:
        stripped = raw.strip()
        match = CALLOUT_TAG_RE.match(stripped)
        if match is not None:
            segments.append((match, []))
            continue
        if not segments:
            segments.append((None, []))
        body = stripped[1:]
        if body.startswith(" "):
            body = body[1:]
        segments[-1][1].append(body)
    rendered = []
    for tag, lines in segments:
        if tag is None:
            text = " ".join(part.strip() for part in lines if part.strip())
            rendered.append("#quote(block: true)[%s]" % text_block(text, line_number, plain))
            continue
        kind = tag.group(1).strip()
        title = tag.group(2).strip()
        if state["callouts"] > 0 and CALLOUT_ALIASES.get(kind, kind) in ("定理", "公式"):
            rendered.append('#v(5pt)\n#line(length: 100%, stroke: 0.4pt + rgb("#afafaf"))\n#v(5pt)')
        state["callouts"] += 1
        rendered.append(callout_typst(kind, title, lines, line_number, plain, layout, state))
    return "\n\n".join(rendered)


def add_list_item(levels, lines, indent_text, marker, item, line, plain=False):
    """列表项入栈：按缩进算层数，Typst 用两个空格表示一层。"""
    width = len(indent_text.expandtabs(4))
    kind = "ol" if marker[0].isdigit() else "ul"
    while levels and width < levels[-1][0]:
        levels.pop()
    if not levels or width > levels[-1][0]:
        levels.append([width, kind])
    elif levels[-1][1] != kind:
        levels[-1][1] = kind
        # 同一层换了种类，Typst 会另起一个列表；空一行让它重新编号。
        lines.append("")
    depth = len(levels) - 1
    lines.append("  " * depth + ("+" if kind == "ol" else "-") + " " + text_block(item, line, plain))


def render_entries(tokens, plain=False, layout="article", state=None):
    """逐块排版，返回 [(Typst 片段, 源 md 行号)]（`render_blocks` 的带行号版本）。

    行号只用于编译失败时的定位（`doc.typ` 行 -> md 行）；片段内容和顺序与
    `render_blocks` 完全一致。
    """
    if state is None:
        state = {"callouts": 0}
    out = []
    paragraph = []
    paragraph_line = 0
    list_levels = []
    list_lines = []
    list_line = 0

    def flush_paragraph():
        nonlocal paragraph, paragraph_line
        if paragraph:
            text = " ".join(part.strip() for part in paragraph if part.strip())
            paragraph = []
            if text:
                out.append((prose(text, paragraph_line, plain, layout), paragraph_line))

    def flush_list():
        nonlocal list_lines, list_levels
        if list_lines:
            out.append(("\n".join(list_lines), list_line))
        list_lines = []
        list_levels = []

    index = 0
    while index < len(tokens):
        kind, value, line, suffix = tokens[index]
        if kind == "display":
            flush_paragraph()
            flush_list()
            out.append((formula(value, line, display=True, suffix=suffix), line))
            index += 1
            continue
        if kind == "quote":
            flush_paragraph()
            flush_list()
            out.append((callout_or_quote(value, line, plain, layout, state), line))
            index += 1
            continue
        image_match = IMAGE_LINE_RE.match(value)
        if image_match is not None:
            flush_paragraph()
            flush_list()
            rendered = figure_image(image_match.group(1), image_match.group(2))
            if rendered.strip():
                out.append((rendered, line))
            index += 1
            continue
        stripped = value.strip()
        if stripped == "":
            if list_levels and next_list_item(tokens, index + 1) is not None:
                index += 1
                continue
            flush_paragraph()
            flush_list()
            index += 1
            continue
        if FENCE_RE.match(value):
            flush_paragraph()
            flush_list()
            block, index = code_block(tokens, index)
            out.append((block, line))
            continue
        if ROW_RE.match(value) and index + 1 < len(tokens) \
                and tokens[index + 1][0] == "text" and ROW_RE.match(tokens[index + 1][1]) \
                and SEPARATOR_CELLS_RE.match("".join(split_cells(tokens[index + 1][1]))):
            flush_paragraph()
            flush_list()
            block, index = table_block(tokens, index, plain)
            if block:
                out.append((block, line))
            continue
        heading = HEADING_RE.match(value)
        if heading:
            flush_paragraph()
            flush_list()
            # md2tex 的层级映射：`#`/`##` 都是 section，`###` 起往下才细分。
            marks = len(heading.group(1))
            heading_text = heading.group(2).strip()
            if layout == "handout":
                # 04 版式：`##` 是编号节，`###` 起降级。标题自带编号时用
                # 不编号的 heading，避免变成「1 0. 约定」。
                level = 1 if marks <= 2 else min(marks - 1, 3)
                manual = MANUAL_SECTION_RE.match(heading_text)
                if level == 1 and manual is not None:
                    # Typst would parse a body starting with `0.` as an enum
                    # item (our enum label then adds `（0）`). Wrap the marker
                    # in a literal string so the heading keeps `0. 约定`.
                    marker = heading_text[:manual.end()].strip()
                    rest = heading_text[manual.end():]
                    body = "#text(%s)" % typst_string(marker)
                    if rest:
                        body += " " + text_block(rest, line, plain)
                    out.append(("#heading(level: 1, numbering: none)[%s]" % body, line))
                else:
                    out.append(("=" * level + " " + text_block(heading_text, line, plain), line))
            else:
                if os.environ.get("MATH_DESK_TRANSLATED_READING", "").strip() == "1":
                    # translation_headings.py emits the real level as `#` depth
                    # (1/2/3) for the reading PDF, so keep it instead of the
                    # legacy collapse of `#` and `##` into one level.
                    level = min(max(marks, 1), 3)
                else:
                    level = min(max(marks - 1, 1), 3)
                out.append(("=" * level + " " + text_block(heading_text, line, plain), line))
            index += 1
            continue
        item = LIST_RE.match(value)
        if item:
            flush_paragraph()
            if not list_lines:
                list_line = line
            add_list_item(list_levels, list_lines, item.group(1), item.group(2),
                          item.group(3), line, plain)
            index += 1
            continue
        if stripped in RULE_LINES:
            flush_paragraph()
            flush_list()
            out.append((
                "#block(above: 0.8em, below: 0.8em)["
                "#line(length: 100%, stroke: 0.5pt + luma(150))]",
                line,
            ))
            index += 1
            continue
        if stripped in PAGEBREAK_LINES:
            flush_paragraph()
            flush_list()
            out.append(("#pagebreak()", line))
            index += 1
            continue
        if paragraph and NUMBERED_LINE_RE.match(value):
            # 编号行另起一段，不并在上一段末尾（P11）。
            flush_paragraph()
        if list_lines:
            flush_list()
        if not paragraph:
            paragraph_line = line
        paragraph.append(value)
        index += 1
    flush_paragraph()
    flush_list()
    return out


def render_blocks(tokens, plain=False, layout="article", state=None):
    """render_entries 的纯文本版本（callout 内嵌套渲染与 convert 用）。"""
    return "\n\n".join(text for text, _line in render_entries(tokens, plain, layout, state))


# ---------------------------------------------------------------- 文档与编译
def title_block(title, plain=False):
    """文首标题，对应 md2tex 的 \\section*{title}（比正文大一号、加粗）。"""
    return (
        '#block(above: 0em, below: 0.9em)[#text(size: 1.42em, weight: "bold")[%s]]'
        % text_block(title, 0, plain)
    )


def convert(markdown, plain=False, layout="article"):
    """markdown 全文 -> Typst 正文（不含文档设置）。"""
    return render_blocks(tokenize(markdown.split("\n")), plain, layout)


def convert_entries(markdown, plain=False, layout="article"):
    """markdown 全文 -> [(Typst 片段, 源 md 行号)]，供 build_document 记行号映射。"""
    return render_entries(tokenize(markdown.split("\n")), plain, layout)


def build_document(markdown, title, plain=False, layout="article"):
    del BLOCK_LABELS[:]
    if layout == "handout":
        heads = [handout_preamble()]
        stripped = _strip_leading_h1(markdown)
        body_entries = convert_entries(stripped, plain, "handout")
        if stripped != markdown:
            # 04 版式丢掉的文首 `# 标题` 占一行：报错行号要对回模型手里的 md。
            body_entries = [(text, line + 1) for text, line in body_entries]
    else:
        heads = [preamble()]
        if title.strip():
            heads.append(title_block(title, plain))
        body_entries = convert_entries(markdown, plain)
    body_joined = "\n\n".join(text for text, _line in body_entries)
    body = body_joined.strip()
    pieces = list(heads)
    if body:
        pieces.append(body)
    document = "\n\n".join(pieces) + "\n"
    _record_locations("\n\n".join(heads), body_joined, body, body_entries)
    return document


def _record_locations(head_text, body_joined, body, body_entries):
    """把刚生成的 doc.typ 行号映射到源 md 行号，供 write_error 补一行定位。

    行号口径是 `doc.typ` 的 1 起行；`body` 是 `body_joined.strip()` 之后真正写进
    `doc.typ` 的正文。块 = 带 `bookmarked: true` 的书签行，照输出顺序与
    `BLOCK_LABELS` 对齐。前言、题头和第一个书签之前的正文不记块（写错误时退回
    现状），所以 `ordinal == 0` 不会被硬编成「第 1 块」。
    """
    global TYP_LOCATION
    if body == "":
        TYP_LOCATION = {"lines": {}, "blocks": []}
        return
    body_start = 1 + head_text.count("\n") + 2
    lead_lines = body_joined[:len(body_joined) - len(body_joined.lstrip())].count("\n")
    lines = {}
    cursor = 1
    for text, md_line in body_entries:
        for offset, part in enumerate(text.split("\n")):
            if part.strip() == "":
                continue
            doc_line = body_start + (cursor - lead_lines) + offset - 1
            if doc_line >= body_start:
                lines[doc_line] = md_line
        cursor += text.count("\n") + 2
    blocks = []
    label_index = 0
    for index, line_text in enumerate(body.split("\n")):
        if not line_text.startswith("#place(hide[#heading(") or "bookmarked: true" not in line_text:
            continue
        doc_line = body_start + index
        title = BLOCK_LABELS[label_index] if label_index < len(BLOCK_LABELS) else ""
        label_index += 1
        blocks.append((doc_line, title, lines.get(doc_line, 0)))
    TYP_LOCATION = {"lines": lines, "blocks": blocks}


def _strip_leading_h1(markdown):
    """04 版式自带题头：文首的 `# 标题` 是题目，不重复排。"""
    lines = markdown.split("\n")
    for index, line in enumerate(lines):
        if line.strip() == "":
            continue
        if re.match(r"^#\s", line):
            del lines[index]
        break
    return "\n".join(lines)


def write_typ(path, document):
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(document)


def compile_document(typ_path, work, target, document):
    """写 .typ、编译、把 PDF 拷到目标位置。编译失败抛 SystemExit（带 stderr 尾部）。"""
    write_typ(typ_path, document)
    produced = os.path.join(work, "doc.pdf")
    typst_runtime.run_typst(["compile", typ_path, produced], cwd=work)
    if not os.path.isfile(produced):
        raise SystemExit("typst 没有生成 PDF：%s" % produced)
    shutil.copyfile(produced, target)


def render(src, out_path, title):
    """读 md、生成 .typ、交给 typst 编译，临时目录收尾删除。

    第一次编译失败时会用 plain 模式（不排强调）重排一次并 warning：模型偶尔
    写出 `***粗斜体***`、`2*3*4` 这种让人误解的强调，宁可少一点粗体，也不要
    整章打不开。第二次仍失败才把 typst 的报错抛出去。
    """
    with open(src, encoding="utf-8-sig") as handle:
        markdown = handle.read()
    target = os.path.abspath(out_path)
    parent = os.path.dirname(target)
    if parent:
        os.makedirs(parent, exist_ok=True)
    # 临时文件放在输出旁边（`out.pdf.work`），不用 mkdtemp：和 md2overlay 一样，
    # 某些受限环境只允许往目标目录写。
    work = target + ".work"
    os.makedirs(work, exist_ok=True)
    global SOURCE_DIR, MEDIA_DIR, WARN_PATH
    WARN_PATH = target + ".warn"
    try:
        open(WARN_PATH, "w", encoding="utf-8").close()
    except OSError:
        WARN_PATH = ""
    SOURCE_DIR = os.path.dirname(os.path.abspath(src))
    MEDIA_DIR = work
    typ_path = os.path.join(work, "doc.typ")
    layout = "handout" if os.environ.get("MATH_DESK_LAYOUT", "").strip().lower() == "handout" else "article"
    try:
        try:
            compile_document(typ_path, work, target, build_document(markdown, title, layout=layout))
        except SystemExit as first:
            if not typst_runtime.typst_available():
                # 没装 typst 不是排版问题：把安装提示原样抛出去，不重试。
                raise
            warn(
                "typst 首次编译失败，改用不排强调的纯文本模式重排：%s"
                % str(first).replace("\n", " ")[:200]
            )
            try:
                compile_document(typ_path, work, target, build_document(markdown, title, plain=True, layout=layout))
            except SystemExit as second:
                # 去强调救不回来，说明坏在数学：某个公式转换“成功”了却不是合法
                # Typst（例如无底数的 ^、转错的定界符）。最后一招是把所有公式退回
                # 原始 LaTeX 照排——公式难看总比整章打不开强；真正的修法在转换器。
                warn(
                    "typst 两次编译失败，改用原始 LaTeX 照排全部公式：%s"
                    % str(second).replace("\n", " ")[:200]
                )
                RAW_MATH["on"] = True
                RAW_MATH["count"] = 0
                try:
                    compile_document(typ_path, work, target, build_document(markdown, title, plain=True, layout=layout))
                finally:
                    RAW_MATH["on"] = False
                if RAW_MATH["count"]:
                    warn(
                        "本章 %d 处公式按原始 LaTeX 照排；请把上面的 typst 报错反馈给转换器"
                        % RAW_MATH["count"]
                    )
    finally:
        shutil.rmtree(work, ignore_errors=True)


def main(argv):
    global ERR_PATH
    if len(argv) < 3:
        print(USAGE, file=sys.stderr)
        return 2
    src, out = argv[1], argv[2]
    no_title = os.environ.get("MATH_DESK_NO_TITLE") == "1"
    if len(argv) > 3 and not no_title:
        title = argv[3]
    elif no_title:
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
        if not os.path.isfile(src):
            raise SystemExit("找不到输入文件：%s" % src)
        render(src, out, title)
    except (SystemExit, Exception) as error:
        write_error(error)
        raise
    print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
