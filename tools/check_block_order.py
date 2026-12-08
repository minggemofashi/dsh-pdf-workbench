"""检查笔记 PDF 的块顺序（规范 04 §10.7）。

用法：python tools/check_block_order.py <笔记.pdf>

把书签面板里的「类型：标题（p.N）」连同 PDF 页号列成表，并按标题里的**书页页码**
判断顺序：非降序才算过。缺页码的块会被点名。

退出码：0 = 顺序正确；1 = 有倒序或缺页码；2 = 打不开 PDF / 没有书签 / 没装 PyMuPDF。
"""
import re
import sys

PAGE_RE = re.compile(r"[pP]\.\s*(\d+)")

USAGE = "用法：python tools/check_block_order.py <笔记.pdf>"


def book_page(title):
    match = PAGE_RE.search(title)
    return None if match is None else int(match.group(1))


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

    print("%-4s %-5s %-3s %s" % ("PDF", "书页", "级", "标题"))
    missing = []
    last = None
    problems = []
    for level, title, page in entries:
        book = book_page(title)
        if book is None:
            missing.append(title)
        else:
            if last is not None and book < last[0]:
                problems.append((last[0], last[1], book, title))
            last = (book, title)
        print("%-4s %-5s %-3s %s" % (page, "-" if book is None else book, level, title))

    print()
    if missing:
        print("缺页码（标题里没有 (p.N)）：")
        for title in missing:
            print("  - " + title)
    if problems:
        print("顺序倒置：")
        for before_page, before_title, page, title in problems:
            print("  %s（p.%s） 出现在 %s（p.%s） 之后" % (title, page, before_title, before_page))
    if missing or problems:
        print("\nFAIL：%d 个缺页码，%d 处倒序" % (len(missing), len(problems)))
        return 1
    print("OK：%d 块，书页顺序非降序。" % len(entries))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    sys.exit(main(sys.argv))
