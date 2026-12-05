# -*- coding: utf-8 -*-
"""按「章映射表」重命名分片文件，保留页码，可 dry-run，可回滚。

用法：
    python rename_chapters.py <书目录> <mapping.json> [--dry-run]

mapping.json：
{
  "book": "概率论",
  "chapters": [
    {"from": 1,   "to": 8,   "code": "c00", "label": "前置"},
    {"from": 9,   "to": 40,  "code": "c01", "label": "第一章_概率空间和随机事件"}
  ]
}

规则：按分片文件名里的 `_A-B` 找到起始页 A，命中 chapters 里 from<=A<=to 的条目，
重命名为 `<book>_<code>_<label>_p<A:03d>-<B>.pdf`。
执行前把 old->new 写进 缓存/重命名记录/<时间>-<book>.json，回滚用它。
"""
import json
import re
import sys
import time
from datetime import datetime
from pathlib import Path

RANGE = re.compile(r"(?:^|[_\-\s（(]|(?<=p))(\d+)\s*[-\u2013\u2014~]\s*(\d+)(?!\d)")
# 回滚记录写在本工具所在库的 缓存\重命名记录\（工具装在 <库>\工具\）。
# 以前写死 D:\数学书库：库搬到别处后旧路径不存在，改名会在最后一步抛错。
ROOT = Path(__file__).resolve().parent.parent
if not ROOT.is_dir():
    ROOT = Path(r"D:\数学书库")


def chunk_range(p: Path):
    m = RANGE.search(p.stem)
    if not m:
        return None
    s, e = int(m.group(1)), int(m.group(2))
    return (1, e) if s == 0 else (s, e)


def same_book(book_dir: Path, book: str) -> bool:
    """Whether this folder belongs to the book the mapping names.

    The splitter writes `<book>` or `<book>-2`, `<book>-3` for "another folder";
    any other folder name means the mapping could rename an unrelated book's
    files, so the run is refused instead of guessing.
    """
    name = book_dir.name
    return name == book or name.startswith(book + "-")


def target_name(book: str, code: str, label: str, start: int, end: int) -> str:
    """`<book>_<code>_<label>_pNNN-NNN.pdf`; only an 81+ char file name is shortened.

    The page range is the catalog's key, so it is appended after the label has
    been trimmed; the ellipsis marks that the label lost its tail.
    """
    fixed = f"{book}_{code}_"
    suffix = f"_p{start:03d}-{end:03d}.pdf"
    keep = 80 - len(fixed) - len(suffix)
    if keep < 1:
        keep = 1
    if len(label) > keep:
        label = label[: max(1, keep - 1)] + "…"
    return f"{fixed}{label}{suffix}"


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    book_dir, map_path = Path(args[0]), Path(args[1])

    spec = json.loads(map_path.read_text(encoding="utf-8"))
    book = spec["book"]
    chapters = spec["chapters"]

    # Scope guard: never rename files in a folder that belongs to another book.
    if not same_book(book_dir, book):
        print(f"书目录 {book_dir.name!r} 不属于书 {book!r}；为避免改到别的书，已停止。")
        return 1

    plan, problems = [], []
    for f in sorted(book_dir.glob("*.pdf")):
        # 译文 / 叠加是产物不是章节（旧库并列在这里，新库在 `_产出/`）。
        if "_产出" in f.parts or f.name.lower().endswith(("_translated.pdf", "_overlay.pdf", "_overlay.pdf.bak")):
            continue
        rng = chunk_range(f)
        if not rng:
            problems.append(f"文件名里没有页码，跳过：{f.name}")
            continue
        s, e = rng
        hit = next((c for c in chapters if c["from"] <= s <= c["to"]), None)
        if not hit:
            problems.append(f"第 {s} 页不在映射表任何区间内：{f.name}")
            continue
        new = target_name(book, hit["code"], hit["label"], s, e)
        plan.append((f, new))

    targets = {}
    for f, new in plan:
        targets.setdefault(new, []).append(f.name)
    dup = {k: v for k, v in targets.items() if len(v) > 1}
    for k, v in dup.items():
        problems.append(f"重名冲突 {k} <- {v}")

    for f, new in plan:
        print(f"{'[dry] ' if dry else ''}{f.name}\n    -> {new}")
    if problems:
        print("\n!! 问题：")
        for p in problems:
            print("  -", p)

    if dry or problems:
        print(f"\n计划 {len(plan)} 个，问题 {len(problems)} 个"
              f"{'（有问题，未执行）' if problems else '（dry-run，未执行）'}")
        return 1 if problems else 0

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    rec = ROOT / "缓存" / "重命名记录" / f"{stamp}-{book}.json"
    rec.parent.mkdir(parents=True, exist_ok=True)
    rec.write_text(json.dumps(
        [{"dir": str(book_dir), "old": f.name, "new": new} for f, new in plan],
        ensure_ascii=False, indent=2), encoding="utf-8")


    def rename_with_retry(old, new, tries=6, delay=0.3):
        """Windows 上刚写完的文件可能被杀毒/阅读器短暂占着，重命名会 WinError 5。

        这种占用通常几百毫秒就释放，所以按 0.3s 退避重试；真占用会重试满后抛出，
        不会把「占用」当成「权限坏了」。
        """
        last = None
        for attempt in range(tries):
            try:
                old.rename(new)
                return
            except OSError as error:
                last = error
                transient = getattr(error, "winerror", None) in (5, 32) or error.errno in (13, 11)
                if not transient or attempt == tries - 1:
                    raise
                time.sleep(delay)
        raise last

    for f, new in plan:
        rename_with_retry(f, f.with_name(new))
    print(f"\n已重命名 {len(plan)} 个；回滚记录：{rec}")
    return 0


sys.exit(main())
