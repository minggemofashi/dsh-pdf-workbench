"""Heading detection shared by the overlay and the translated reading PDF.

The box-view overlay bolds a heading when its cached block says so (explicit
``#`` mark, chapter/section number, or a printed type size larger than the
page body). The translated reading PDF (bilingual column and cover view) is
rendered from the cached ``page-NNN.md`` files, which are plain joined block
text and carry none of that structure. This module keeps the one heading
heuristic and derives the same ``#`` marks for a page's markdown from its
cached block rows, so both translated views show the same hierarchy.

CLI (used by the Host when it renders a translated PDF, zero model calls):

    python translation_headings.py <cache-dir> > marked.md
"""
from __future__ import annotations

import json
import os
import re
import sys

from md2tex import sanitize_display_math

# A block is a heading by its printed shape only when it is one line, short,
# free of sentence punctuation and set *larger* than the page's body type: a
# running head (smaller type), a short body line and a formula all stay body.
# An explicit `#` mark from the translation always wins over this guess.
HEADING_MAX_CHARS = 72
HEADING_MIN_SIZE = 1.12
HEADING_TEXT_END = "。．.，,；;、：:"
# The size-based guess is the least certain one, so it also wants a title's
# length and no sentence punctuation anywhere in the line: a short body line
# with a comma in it is prose, not a heading.
HEADING_SHAPE_CHARS = 40
HEADING_PROSE_MARKS = "。．.，,；;、"
# A line that prints *smaller* than the page body in this top band is the
# running head repeated on every page, not a section title.
RUNNING_HEAD_BAND = 0.12
# A short, punctuation-free single line that opens with a chapter/section
# number is a heading even when it prints at body size — that is how this
# book's `1.2 基本例子` and `第 1 章` are set. The number also gives the depth.
CHAPTER_LINE = re.compile(r"^\s*第\s*[0-9一二三四五六七八九十百]+\s*[章节讲课篇]")
SECTION_LINE = re.compile(r"^\s*(\d+(?:\.\d+)+)(?:\s|$)")
HEADING_LINE = re.compile(r"^\s*(#{1,6})\s+(.*)$")


def heading_of(block, md):
    """(level, title markdown, remaining markdown) for a heading block, else None.

    An explicit `#` mark in the translation is authoritative: the translator is
    told to keep the document structure, so a marked first line is a heading
    wherever it sits. Without a mark, a short line that opens with a chapter or
    section number counts, and so does a block whose *printed* type is visibly
    larger than the page body (see HEADING_MIN_SIZE) — bolding a running head or
    a short body line would be a worse read than leaving it alone.
    """
    text = sanitize_display_math(md).strip()
    if text == "":
        return None
    lines = text.split("\n")
    first = lines[0].strip()
    rest = "\n".join(lines[1:]).strip()
    marked = HEADING_LINE.match(first)
    if marked:
        return min(3, len(marked.group(1))), marked.group(2).strip(), rest
    try:
        explicit = int(block.get("level") or 0)
    except (TypeError, ValueError):
        explicit = 0
    if explicit > 0:
        return min(3, explicit), first, rest
    if rest != "" or len(first) > HEADING_MAX_CHARS:
        return None
    if first[-1:] in HEADING_TEXT_END or first.startswith("$"):
        return None
    numbered = numbered_level(first)
    if numbered:
        return None if running_head(block) else (numbered, first, "")
    size = float(block.get("size") or 1.0)
    if size < HEADING_MIN_SIZE or len(first) > HEADING_SHAPE_CHARS:
        return None
    if any(mark in first for mark in HEADING_PROSE_MARKS):
        return None
    if size >= 1.35:
        return 1, first, ""
    if size >= 1.18:
        return 2, first, ""
    return 3, first, ""


def numbered_level(text):
    """Heading depth from a chapter/section number at the start of a line, else 0."""
    if CHAPTER_LINE.match(text):
        return 1
    match = SECTION_LINE.match(text)
    if match is None:
        return 0
    return 2 if match.group(1).count(".") <= 1 else 3


def running_head(block):
    """True for a small top-of-page line: the running head, not a title."""
    box = block.get("bbox") or [0, 0, 1, 1]
    if len(box) < 2:
        return False
    return float(box[1]) < RUNNING_HEAD_BAND and float(block.get("size") or 1.0) < 1.0


def marked_block_md(block):
    """The block's markdown with a heading mark when it is a heading block."""
    md = block.get("md") or ""
    if not isinstance(md, str) or md.strip() == "":
        return md if isinstance(md, str) else ""
    first = sanitize_display_math(md).strip().split("\n")[0].strip()
    if HEADING_LINE.match(first):
        return md  # already marked by the translator; keep it as is
    found = heading_of(block, md)
    if found is None:
        return md
    return "#" * max(1, min(3, found[0])) + " " + md.lstrip()


def mark_translated_blocks(blocks):
    """Page markdown from cached block rows, with heading levels made explicit."""
    if not isinstance(blocks, list):
        return ""
    parts = []
    for block in blocks:
        if not isinstance(block, dict):
            continue
        md = block.get("md")
        if not isinstance(md, str) or md == "":
            continue
        parts.append(marked_block_md(block))
    return "\n\n".join(parts)


def _page_text(cache_dir, name):
    """One page: marked block markdown when the block rows exist, else the md file."""
    text = ""
    blocks_path = os.path.join(cache_dir, name[:-3] + ".blocks.json")
    if os.path.isfile(blocks_path):
        try:
            with open(blocks_path, encoding="utf-8") as handle:
                blocks = json.load(handle)
            text = mark_translated_blocks(blocks)
        except (OSError, ValueError, TypeError):
            text = ""
    if text.strip() == "":
        with open(os.path.join(cache_dir, name), encoding="utf-8-sig") as handle:
            text = handle.read()
    return text


def cache_markdown(cache_dir):
    """All cached pages in order, marked, joined exactly as the Host's draft."""
    try:
        names = sorted(name for name in os.listdir(cache_dir) if re.match(r"^page-\d+\.md$", name))
    except OSError:
        return ""
    chunks = [_page_text(cache_dir, name) for name in names]
    return "\n\n\\newpage\n\n".join(chunks)


def main(argv):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if len(argv) < 2:
        print("usage: translation_headings.py <cache-dir>", file=sys.stderr)
        return 2
    print(cache_markdown(argv[1]), end="")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
