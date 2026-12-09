"""检查笔记 PDF 的块顺序（规范 04 §10.7）。

用法：python tools/check_block_order.py <笔记.pdf>

把书签面板里的「类型：标题（p.N）」连同 PDF 页号列成表，并按标题里的**书页页码**
判断顺序：普通块非降序才算过。缺页码的块会被点名。

三类页面按规范不参与降序（页码是回声，不是书页位置的推进）：

  * `证明` / `推导`：标题写**陈述页**（它所服务的定理/推论所在的页），不是证明
    印在哪一页；证明在别页时正文写「证明见 p.N」。因此它可能小于前面一个
    例子的页码，但仍必须有 `（p.N）`。
  * `缺口`：标题写**本节起始页**，天然小于本节末尾的块。
  * `出处`：标题列本节的页码（可写范围 `p.121–124`），不是单点位置。

退出码：0 = 顺序正确；1 = 有倒序或缺页码；2 = 打不开 PDF / 没有书签 / 没装 PyMuPDF。
"""
import re
import sys

PAGE_RE = re.compile(r"[pP]\.\s*(\d+)")

USAGE = "用法：python tools/check_block_order.py <笔记.pdf>"

# 书签层级（规范 04 §10.6）：章首 0、参考/辅助层 1、留白层 2（LaTeX）。
# Typst 侧对应 heading level 1/2/3，语义相同。
BLOCK_TYPES = (
    "章首", "定义", "定理", "引理", "推论", "公式", "情景", "注意", "问题",
    "例子", "例", "证明", "推导",
)
FOLLOW_TYPES = ("证明", "推导")
END_TYPES = ("缺口", "出处")


def book_page(title):
    match = PAGE_RE.search(title)
    return None if match is None else int(match.group(1))


def block_type(title):
    """书签标题 -> 块类型；认不出时返回空串（仍按普通块检查顺序）。

    缺口 / 出处常写成 `[!问题] 缺口（…）` / `[!注意] 出处…`，类型在标题正文里，
    所以先按关键词认这两类，再按「类型：」前缀认普通块。
    """
    text = title.strip()
    # 关键词必须出现在块标题/类型位置：`问题：缺口（…）`、`注意：出处（…）`、`缺口（…）`
    # 都算；普通标题里顺带提到「出处见 p.3」不算，避免把正常块误跳过降序。
    for kind in END_TYPES:
        if re.search(r"(?:^|[：:\s])" + kind + r"(?:[（(\s：:]|$)", text) is not None:
            return kind
    for kind in BLOCK_TYPES:
        if text == kind:
            return kind
        if text.startswith(kind) and text[len(kind):len(kind) + 1] in ("：", ":", " ", "（", "("):
            return kind
    return ""


def main(argv):
    if len(argv) < 2:
        print(USAGE)
        return 2
    try:
        import fitz  # PyMuPDF
    except ImportError:
        print("缺少 PyMuPDF：pip install pymupdf")
        return 2

    path = argv[1]
    try:
        doc = fitz.open(path)
    except Exception as error:  # noqa: BLE001 - 打不开就报清楚
        print("打不开 PDF：%s（%s）" % (path, error))
        return 2

    entries = doc.get_toc(simple=True)
    if not entries:
        print("这份 PDF 没有书签，无法检查顺序。")
        return 2

    print("%-4s %-5s %-3s %-8s %s" % ("PDF", "书页", "级", "类型", "标题"))
    missing = []
    skipped = []
    last = None
    problems = []
    for level, title, page in entries:
        kind = block_type(title)
        book = book_page(title)
        if book is None:
            missing.append(title)
        elif kind in FOLLOW_TYPES or kind in END_TYPES:
            # 回声/节末块：要求有页码，但不参与降序（见文件头）。
            skipped.append((kind, book, title))
        else:
            if last is not None and book < last[0]:
                problems.append((last[0], last[1], book, title))
            last = (book, title)
        print("%-4s %-5s %-3s %-8s %s" % (
            page, "-" if book is None else book, level, kind or "?", title))

    print()
    if missing:
        print("缺页码（标题里没有 (p.N)）：")
        for title in missing:
            print("  - " + title)
        if any("缺口" in title for title in missing):
            print("  缺口：标题写本节起始页，如 `缺口（本节要自己补的两点）（p.111）`。")
        if any("出处" in title for title in missing):
            print("  出处：标题列页码，如 `出处（p.111–115）`。")
    if problems:
        print("顺序倒置：")
        for before_page, before_title, page, title in problems:
            print("  %s（p.%s） 出现在 %s（p.%s） 之后" % (title, page, before_title, before_page))
    if missing or problems:
        print("\nFAIL：%d 个缺页码，%d 处倒序" % (len(missing), len(problems)))
        return 1
    note = ""
    if skipped:
        counts = {}
        for kind, _page, _title in skipped:
            counts[kind] = counts.get(kind, 0) + 1
        note = "；%d 块按规则不参与降序（%s）" % (
            len(skipped), "、".join("%s %d" % (kind, counts[kind]) for kind in counts))
    print("OK：%d 块，书页顺序非降序%s。" % (len(entries), note))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    sys.exit(main(sys.argv))
