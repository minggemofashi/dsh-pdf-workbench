# -*- coding: utf-8 -*-
"""一本书的「入库」判定：读目录 + 对片起点 → 章表。不开 OCR、不联网、不调模型。

用法：
    py book_intake.py --pending [--library 库根] [--json]
    py book_intake.py <分片书目录> [--library 库根] [--whole 整本PDF]
                      [--json] [--strict] [--apply] [--rename] [--yes]
                      [--rename-dir] [--force] [--map 章表.json]

为什么要有它：拆分会话以前没有一条命令能回答「这本书怎么命名」，只能列全库、
读工具源码、现写审计脚本，一本新书要跑十分钟、十几万 token。这里的答案只需要
三样东西——整本的**书签目录**、片文件名里的页码范围、必要时每片第 1 页的文字层。

证据分三档，逐级降级，都不依赖 poppler：
  1) outline  整本 PDF 的一级/二级书签，页号与片起点比对（首选，最快）；
  2) c00-text 目录页前几页的文字层里抽「第X章 / 一、 / 附录」；
  3) none     扫描件且无文字层：只报需要人看图，不猜。

输出 `--json` 一个对象，正常 ≤2 KB；退出码 0=可执行、2=有冲突需人定、3=环境问题。
"""
import argparse
import io
import json
import logging
import os
import re
import shutil
import sys
import time
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:  # 没有 Pillow 时只有 --heads 不可用，其余功能照常
    Image = ImageDraw = ImageFont = None

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

# pypdf 对老 PDF 会刷几千行 "Ignoring wrong pointing object"，那是噪音不是错误。
logging.getLogger("pypdf").setLevel(logging.ERROR)

PDF_MINOR = ("_translated.pdf", "_overlay.pdf", "_overlay.pdf.bak")
TABLE_DIR = ("缓存", "章表")
RECORD_DIR = ("缓存", "重命名记录")

RANGE_RE = re.compile(r"_p(\d{1,4})-(\d{1,4})\.pdf$", re.I)
CODE_RE = re.compile(r"_c\d{2,3}_")


# ------------------------------------------------------------------ PDF 读取

def _fitz_module():
    """PyMuPDF：2.x 用 `pymupdf`，1.x 只有 `fitz`（`fitz` 在 2.x 已弃用）。"""
    try:
        import pymupdf as module
        return module
    except ImportError:
        pass
    try:
        import fitz as module
        return module
    except ImportError:
        return None


def _quiet_fitz(fitz):
    """关掉 PyMuPDF 的自动告警：它会把坏 xref 的 `MuPDF error:` 直接写到 stdout。

    `--json` 前面因此多一行，严格 JSON.parse 直接失败（`--pending` / `--plan`
    都受影响）。诊断信息仍可用 `fitz.TOOLS.mupdf_warnings()` 单独取，别走 stdout。
    """
    tools = getattr(fitz, "TOOLS", None)
    for name in ("mupdf_display_errors", "mupdf_display_warnings"):
        setter = getattr(tools, name, None)
        if callable(setter):
            try:
                setter(False)
            except Exception:
                pass


def _load_pdf(path):
    """优先 PyMuPDF（渲染 / 书签 / 切页都靠它），没有才退回 pypdf。

    之前是「先 pypdf 后 fitz」：一旦两个解释器里各装了不同的库，探页/对照图就会
    因为拿到 pypdf 后端而报「需要 PyMuPDF」。
    """
    fitz = _fitz_module()
    if fitz is not None:
        _quiet_fitz(fitz)
        try:
            return "fitz", fitz.open(str(path))
        except Exception:
            pass
    try:
        from pypdf import PdfReader
    except ImportError:
        return "", None
    try:
        return "pypdf", PdfReader(str(path))
    except Exception:
        return "", None


def page_count(path):
    backend, doc = _load_pdf(path)
    if doc is None:
        return None
    try:
        if backend == "fitz":
            return int(doc.page_count)
        return len(doc.pages)
    finally:
        _close(backend, doc)


def _close(backend, doc):
    try:
        if backend == "fitz":
            doc.close()
    except Exception:
        pass


def read_pdf(path):
    """一次打开取（页数, 书签）；打不开返回 (None, [])。"""
    backend, doc = _load_pdf(path)
    if doc is None:
        return None, []
    outline = []
    try:
        if backend == "fitz":
            pages = int(doc.page_count)
            for level, title, page in doc.get_toc(simple=True):
                if title and page > 0:
                    outline.append((int(level), str(title).strip(), int(page)))
        else:
            pages = len(doc.pages)

            def walk(items, level=1):
                for item in items if isinstance(items, list) else []:
                    if isinstance(item, list):
                        walk(item, level + 1)
                        continue
                    try:
                        page = int(doc.get_destination_page_number(item)) + 1
                    except Exception:
                        continue
                    title = str(getattr(item, "title", "") or "").strip()
                    if title and page > 0:
                        outline.append((level, title, page))

            walk(doc.outline)
    except Exception:
        return None, []
    finally:
        _close(backend, doc)
    outline.sort(key=lambda row: (row[2], row[0]))
    return pages, outline


def read_outline(path):
    """只要书签；没有返回 []，打不开返回 None。"""
    pages, outline = read_pdf(path)
    if pages is None:
        return None
    return outline


def page_text(path, page_no, limit_pages=1):
    """第 page_no 页（1 基）起 limit_pages 页的文字；没有文字层返回 ""。"""
    backend, doc = _load_pdf(path)
    if doc is None:
        return ""
    try:
        if backend == "fitz":
            doc_page = doc.load_page(page_no - 1)
            return str(doc_page.get_text() or "")
        out = []
        total = len(doc.pages)
        for index in range(page_no - 1, min(page_no - 1 + limit_pages, total)):
            out.append(str(doc.pages[index].extract_text() or ""))
        return "\n".join(out)
    except Exception:
        return ""
    finally:
        _close(backend, doc)


def page_largest_image(path, page_no=1):
    """取一页里最大的内嵌位图（扫描页就是那张整页图像）；取不到返回 None。

    用 pypdf 的 page.images 直接读内嵌图，不需要光栅化 → 不需要 poppler，也不需要
    PyMuPDF。扫描件整页就是一张 JPEG/PNG，读出来就是原图；矢量页没有整页图，返回 None。
    """
    if Image is None:
        return None
    backend, doc = _load_pdf(path)
    if doc is None:
        return None
    try:
        if backend == "fitz":
            src = doc.load_page(page_no - 1).get_pixmap(dpi=72)
            return Image.frombytes("RGB", (src.width, src.height), src.samples)
        page = doc.pages[page_no - 1]
        best = None
        try:
            candidates = list(page.images)
        except Exception:
            return None
        for image in candidates:
            try:
                data = image.data
            except Exception:
                continue
            if not data:
                continue
            if best is None or len(data) > len(best):
                best = data
        if best is None:
            return None
        return Image.open(io.BytesIO(best))
    except Exception:
        return None
    finally:
        _close(backend, doc)


HEAD_TILE_W = 760
HEAD_TILE_H = 340
# 只裁每页顶部：章名在页首，整页缩到 200px 时中文章名根本读不出来（实测：模型
# 只好自己用 System.Drawing 重裁 12 张图，多花 14 步、200 秒）。看标题不需要整页。
HEAD_BAND = 0.30
HEAD_GAP = 8
HEAD_PER_SHEET = 4
HEAD_WINDOW = 2


def part_thumbs(pdf, pages, tile_w, tile_h, band=None, dpi=72):
    """一次打开 PDF，取出这几页的缩略图：{页码: RGB Image}。

    按页调用会把同一个 PDF 重复解析 4 次（实测每次 50–200 ms），所以整片一次开、
    统一缩放；缺图的页直接不出现在结果里。`band` 给定比例时只裁页面顶部。
    """
    if Image is None:
        return {}
    backend, doc = _load_pdf(pdf)
    if doc is None:
        return {}
    out = {}
    try:
        for page_no in pages:
            try:
                if backend == "fitz":
                    pix = doc.load_page(page_no - 1).get_pixmap(dpi=max(72, int(dpi)))
                    image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                else:
                    total = len(doc.pages)
                    if page_no < 1 or page_no > total:
                        continue
                    page = doc.pages[page_no - 1]
                    best = None
                    for candidate in list(page.images):
                        try:
                            data = candidate.data
                        except Exception:
                            continue
                        if data and (best is None or len(data) > len(best)):
                            best = data
                    if best is None:
                        continue
                    image = Image.open(io.BytesIO(best))
            except Exception:
                continue
            try:
                try:
                    image.draft("RGB", (tile_w * 3, tile_h * 3))
                except Exception:
                    pass
                image = image.convert("RGB")
                if band is not None:
                    image = image.crop((0, 0, image.width,
                                        max(1, int(image.height * band))))
                image.thumbnail((tile_w - 4, tile_h - 4))
                out[page_no] = image
            except Exception:
                try:
                    image.close()
                except Exception:
                    pass
    finally:
        _close(backend, doc)
    return out


def _new_sheet(width, height):
    sheet = Image.new("RGB", (width, height), "white")
    try:
        font = ImageFont.load_default(size=18)
    except Exception:
        font = ImageFont.load_default()
    return sheet, ImageDraw.Draw(sheet), font


def build_toc_sheet(book_dir, parts, out_path, pages=2):
    """c00 的**最后两页**做成一张对照图：目录几乎总在前置内容的末尾。

    以前按 3 列 × 360px 均匀采样 6 页，结果每页只有 360px 宽，中文章名读不出来，
    模型只好自己裁图重看。现在一张图只放 2 页、每页 780px，读得清才省步数。
    """
    first = parts[0]
    total = max(1, int(first["to"]) - int(first["from"]) + 1)
    count = max(1, min(pages, total))
    if total <= count:
        picked = list(range(1, total + 1))
    else:
        # 目录通常压在 c00 尾部（前面是封面、版权、序），取最后 count 页。
        picked = list(range(total - count + 1, total + 1))
    columns = 2
    tile_w, tile_h = 780, 1115
    rows = (len(picked) + columns - 1) // columns
    width = columns * (tile_w + HEAD_GAP) + HEAD_GAP
    height = rows * (tile_h + HEAD_GAP + 18) + HEAD_GAP
    sheet, draw, font = _new_sheet(width, height)
    thumbs = part_thumbs(Path(book_dir) / first["file"], picked, tile_w, tile_h)
    got = 0
    for index, page in enumerate(picked):
        column = index % columns
        row = index // columns
        left = HEAD_GAP + column * (tile_w + HEAD_GAP)
        top = HEAD_GAP + 18 + row * (tile_h + HEAD_GAP + 18)
        draw.rectangle([left - 1, top - 1, left + tile_w, top + tile_h], outline="#9aa0a6")
        image = thumbs.get(page)
        if image is None:
            draw.text((left + 6, top + tile_h // 2), "no image", fill="#bbbbbb", font=font)
        else:
            sheet.paste(image, (left + 2, top + 2))
            image.close()
            got += 1
        draw.text((left + 4, top - 16), "p%d" % (int(first["from"]) + page - 1),
                  fill="#c0392b", font=font)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, optimize=True)
    sheet.close()
    return out_path, got


def build_strip_sheets(book_dir, parts, out_dir, stem, per_sheet=HEAD_PER_SHEET,
                       window=HEAD_WINDOW):
    """每片取前 window 页的**页首带**拼成一张；片多就分多张。

    只看第 1 页在「章首不在片首」的书上会漏章，所以一片给 window 页；一条带子只裁
    页面顶部 30%，宽度拉满 —— 章名读得出来，才不用模型自己裁图。
    """
    from concurrent.futures import ThreadPoolExecutor

    pages = list(range(1, window + 1))
    sheets = []
    total = len(parts)
    for start in range(0, total, per_sheet):
        batch = parts[start:start + per_sheet]
        width = window * (HEAD_TILE_W + HEAD_GAP) + 150 + HEAD_GAP
        height = len(batch) * (HEAD_TILE_H + HEAD_GAP) + HEAD_GAP
        sheet, draw, font = _new_sheet(width, height)
        missing = []
        # 4 个线程同时解码：每条 4 页，一本 25 片从 15 秒降到 3–4 秒。
        with ThreadPoolExecutor(max_workers=4) as pool:
            futures = [pool.submit(part_thumbs, Path(book_dir) / part["file"], pages,
                                   HEAD_TILE_W, HEAD_TILE_H, HEAD_BAND) for part in batch]
            thumbs_by_part = [future.result() for future in futures]
        for row, (part, thumbs) in enumerate(zip(batch, thumbs_by_part)):
            top = HEAD_GAP + row * (HEAD_TILE_H + HEAD_GAP)
            draw.text((HEAD_GAP, top + HEAD_TILE_H // 2),
                      "p%d\n-%d" % (part["from"], part["to"]), fill="#202124", font=font)
            for column in range(window):
                left = HEAD_GAP + 150 + column * (HEAD_TILE_W + HEAD_GAP)
                page = column + 1
                draw.rectangle([left - 1, top - 1, left + HEAD_TILE_W, top + HEAD_TILE_H],
                               outline="#9aa0a6")
                image = thumbs.get(page)
                if image is None:
                    missing.append("p%d+%d" % (part["from"], column))
                    draw.text((left + 6, top + HEAD_TILE_H // 2), "no image",
                              fill="#bbbbbb", font=font)
                else:
                    sheet.paste(image, (left + 2, top + 2))
                    image.close()
                if row == 0:
                    draw.text((left + 2, 2), "+%d" % column, fill="#5f6368", font=font)
        index = start // per_sheet + 1
        path = out_dir / ("%s-%02d.png" % (stem, index))
        out_dir.mkdir(parents=True, exist_ok=True)
        sheet.save(path, optimize=True)
        sheet.close()
        sheets.append({"path": str(path),
                       "parts": [part["from"] for part in batch],
                       "index": index,
                       "count": (total + per_sheet - 1) // per_sheet,
                       "missing": missing})
    return sheets


# ------------------------------------------------------------------ 命名清洗

AUTHOR_NOTE = re.compile(r"第|修订|版|卷|册|学习|指导|白皮书|蓝皮书|出版社|Z-?Library|1lib|z-?lib", re.I)


def split_title_author(name):
    """目录名 → (书名, 作者)。作者不再被悄悄丢掉：两本《高等代数》靠作者区分。

    `常微分方程 (袁荣) (z-library…)` → ("常微分方程", "袁荣")
    `初等数论(第三版) (潘承洞, 潘承彪) 含目录 (…)` → ("初等数论", "潘承洞,潘承彪")
    `拓扑学(白皮书)` → ("拓扑学(白皮书)", "")：白皮书是版本区分词，不是作者。
    """
    text = str(name or "").strip()
    author = ""
    kept = text

    def take(match):
        nonlocal author
        inner = match.group(1).strip()
        if not inner:
            return ""
        if re.search(r"z-?librar|1lib|z-?lib|libgen|ocr|扫描", inner, re.I):
            return ""
        if re.search(r"^\d{4}$|出版社|高等教育|大学出版", inner):
            return ""
        if AUTHOR_NOTE.search(inner):
            return match.group(0)      # 版本/卷册/白皮书：留在书名里
        if re.search(r"[，,、;；]|主编|编著|著|译", inner) or re.fullmatch(
                r"[\u4e00-\u9fa5A-Za-z.\-·' ]{2,24}", inner):
            if not author:
                author = inner
            return ""
        return match.group(0)

    for _ in range(4):
        updated = re.sub(r"[（(]([^（()）]*)[）)]", take, kept)
        if updated == kept:
            break
        kept = updated
    title = re.sub(r"\s*[-–—]\s*(libgen|z-?library|1lib).*$", "", kept, flags=re.I)
    title = re.sub(r"[\\/:*?\"<>|\r\n\t]+", " ", title)
    title = re.sub(r"\s+", " ", title).strip(" .-_")
    title = re.sub(r"(?:含目录|扫描版|影印版)$", "", title).strip(" .-_")
    return (title or clean_book_id(name) or "book", author)


def short_author(author, limit=8):
    """作者进 id 用短名：`潘承洞,潘承彪` → `潘承洞`；`Serge Lang` → `Lang`。"""
    text = str(author or "").split(",")[0].split("，")[0].strip()
    text = re.sub(r"\s+", "", text)
    return text[:limit]


AUTHOR_MARK = re.compile(r"^(?P<name>.+?)\s*(著|编著|主编|编写|编|译|等译|著译)\s*$")
PUBLISHER = re.compile(r"出版|书局|Press|Publishing|Springer|图书|书店")
COVER_BULLET = re.compile(r"^[\s□■·•▪\-—*]+")


def guess_author_from_cover(lines):
    """封面文字 → 作者。只认「…著 / …编」这种明确标记，没有就返回空。

    真机样本（卓里奇数分一）：
        `数学分析` / `(第一卷)(第7版)` / `□ B.A.卓里奇 著` / `□ 李 植 译`
    → 作者「卓里奇」；译者不算作者；出版社、丛书名跳过。
    """
    for raw in lines[:10]:
        line = COVER_BULLET.sub("", str(raw)).strip()
        if not line or len(line) > 40 or PUBLISHER.search(line):
            continue
        match = AUTHOR_MARK.match(line)
        if match is None:
            continue
        marker = match.group(2)
        if marker in ("译", "等译", "著译"):
            continue                      # 译者不是作者
        name = match.group("name").strip()
        name = re.sub(r"^(?:[A-Za-z]\.\s*)+", "", name).strip()   # B.A. 这类缩写
        chinese = re.findall(r"[\u4e00-\u9fa5·]{2,}", name)
        if chinese:
            return re.sub(r"\s+", "", "".join(chinese))[:24]
        if re.fullmatch(r"[A-Za-z][A-Za-z.\-·' ]{1,30}", name):
            return name.strip()[:24]
    return ""


def cover_author(book_dir, parts, pages=2):
    """从 c00 前两页（封面/扉页）的文字层找作者；扫描件没有文字层就返回空。"""
    if not parts:
        return ""
    text = page_text(Path(book_dir) / parts[0]["file"], 1, pages)
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return guess_author_from_cover(lines) if lines else ""


def suggest_id(title, author, library, book_dir, with_author=False, given=""):
    """书 id：默认书名；同名书或 --with-author 时并上作者，避免两本书撞 id。"""
    if given:
        return clean_book_id(given), "命令行指定"
    title = clean_book_id(title)
    sibling = False
    root = library / "分片"
    own = os.path.normcase(os.path.abspath(str(book_dir)))
    try:
        for name in os.listdir(root):
            other = root / name
            if not other.is_dir():
                continue
            # 路径要规范化再比：命令行给的 `..` 或大小写差异会让「自己」被当成另一本。
            if os.path.normcase(os.path.abspath(str(other))) == own:
                continue
            if clean_book_id(split_title_author(name)[0]) == title:
                sibling = True
                break
    except OSError:
        pass
    if author and (with_author or sibling):
        ident = clean_book_id("%s%s" % (title, short_author(author)))
        note = ("库里已有同名的《%s》，id 带上作者「%s」" % (title, short_author(author))
                if sibling else "按 --with-author 把作者写进 id")
        return ident, note
    note = ""
    if author:
        note = "作者「%s」未进 id（需要时加 --with-author）" % author
    return title, note


def clean_book_id(name):
    """目录名 → 书 id：去掉站点名、版本括号、作者括号，保留 上/下/白皮书 这类区分词。

    与既有库里的 id 对齐：`初等数论(第三版)(潘承洞,潘承彪)(z-library...)` → `初等数论`；
    `拓扑学(白皮书)` 的括号不含「版/作者」，会保留成 `拓扑学(白皮书)`，两本书不会撞 id。
    作者要用时由 `suggest_id()` 决定加不加，不在这里丢。
    """
    text = str(name or "").strip()

    def drop(match):
        inner = match.group(1)
        if re.search(r"z-?librar|1lib|z-?lib|ocr|扫描", inner, re.I):
            return ""
        if re.search(r"版", inner):
            return ""
        if re.search(r"[，,、;；]|主编|编著|著|译", inner):
            return ""
        if re.fullmatch(r"\d{1,3}", inner.strip()):
            return ""
        return match.group(0)

    for _ in range(4):
        updated = re.sub(r"[（(]([^（()）]*)[）)]", drop, text)
        if updated == text:
            break
        text = updated
    text = re.sub(r"[\\/:*?\"<>|\r\n\t]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip(" .-_")
    if len(text) > 40:
        text = text[:39] + "…"
    return text or "book"


CN_NUM = {"零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5,
          "六": 6, "七": 7, "八": 8, "九": 9}


def cn2int(text):
    """'十二' -> 12，'四' -> 4，'3' -> 3；认不出返回 None。"""
    text = str(text or "").strip()
    if text.isdigit():
        return int(text)
    if text in CN_NUM:
        return CN_NUM[text]
    if len(text) == 2 and text[0] == "十" and text[1] in CN_NUM:
        return 10 + CN_NUM[text[1]]
    if len(text) == 2 and text[0] in CN_NUM and text[1] == "十":
        return CN_NUM[text[0]] * 10
    if len(text) == 3 and text[0] in CN_NUM and text[1] == "十" and text[2] in CN_NUM:
        return CN_NUM[text[0]] * 10 + CN_NUM[text[2]]
    return None


def safe(text, fallback="未命名"):
    """文件名字段：去掉分隔符与非法字符，空格收进下划线（书 id 用）。"""
    cleaned = re.sub(r"[\\/:*?\"<>|\r\n\t_]+", " ", str(text or "")).strip()
    cleaned = re.sub(r"\s+", "", cleaned)
    cleaned = cleaned.strip("、，。;；")
    if not cleaned:
        return fallback
    return cleaned[:79] + "…" if len(cleaned) > 80 else cleaned


def label_part(text, fallback="未命名"):
    """label 里的一段：只去非法字符与空白，保留中文与阿拉伯数字。"""
    cleaned = re.sub(r"[\\/:*?\"<>|\r\n\t]+", " ", str(text or ""))
    cleaned = re.sub(r"[()（）\[\]【】]", "", cleaned)
    cleaned = re.sub(r"\s+", "", cleaned).strip("、，。;；-—")
    if not cleaned:
        return fallback
    return cleaned[:60]


def join_label(*parts):
    """'第X章' + '整除理论' -> '第X章_整除理论'；空段不留下划线。"""
    kept = [part for part in (str(item).strip("_") for item in parts) if part]
    return "_".join(kept)[:80] or "未命名"


def chapter_label(title):
    """书签标题 → 与既有章表一致的 label：第一章_整除理论 / 附录1_自然数。"""
    text = re.sub(r"\s+", " ", str(title or "")).strip()
    match = re.match(r"^第\s*([一二三四五六七八九十\d]+)\s*章[\s、．.:：_]*(.*)$", text)
    if match:
        return join_label("第%s章" % match.group(1), label_part(match.group(2), ""))
    match = re.match(r"^([一二三四五六七八九十]{1,3})\s*、\s*(.*)$", text)
    if match:
        return join_label("第%s章" % match.group(1), label_part(match.group(2), ""))
    match = re.match(r"^附录\s*([一二三四五六七八九十\d]+)\s*[\s、．.:：]*(.*)$", text)
    if match:
        number = cn2int(match.group(1))
        return join_label("附录%s" % (number if number is not None else match.group(1)),
                          label_part(match.group(2), ""))
    match = re.match(r"^附表\s*([一二三四五六七八九十\d]+)\s*[\s、．.:：]*(.*)$", text)
    if match:
        number = cn2int(match.group(1))
        return join_label("附表%s" % (number if number is not None else match.group(1)),
                          label_part(match.group(2), ""))
    return label_part(text)


FRONT_RE = re.compile(r"封面|内容简介|版权|说明|序|前言|目录|符号|凡例|致谢|摘要")
TAIL_RE = re.compile(r"附录|附表|索引|参考|答案|解答|习题的提示|名词")

# 章 / 部分 的标题形态。
PART_TITLE = re.compile(r"^第\s*([一二三四五六七八九十\d]+)\s*部分\s*[、．.:：_ ]*(.*)$")
CHAPTER_TITLE = re.compile(r"^第\s*([一二三四五六七八九十\d]+)\s*章")


def part_chapters(chapters):
    """找出「第X部分」形态的片，返回 [(row, 去掉“第X部分”后的标题)]。"""
    found = []
    for row in chapters:
        title = str(row.get("title") or "").strip()
        if CHAPTER_TITLE.match(title) is not None:
            continue
        match = PART_TITLE.match(title)
        if match is not None:
            found.append((row, match.group(2).strip()))
    return found


def renumber_part_chapters(chapters):
    """把「第X部分」当成章：用缺掉的章号按顺序补上，标题里去掉「第X部分」。

    真实例（几何学概论）：已有序号 2,4,5,6,7,9 加三个「第X部分」→ 补成 1、3、8，
    「第一部分几何学发展概述」变成「第1章 几何学发展概述」。补不出唯一解时不动，
    交给 `question` 让用户选。
    """
    pending = part_chapters(chapters)
    if not pending:
        return chapters
    used = []
    for row in chapters:
        match = CHAPTER_TITLE.match(str(row.get("title") or "").strip())
        if match is not None:
            number = cn2int(match.group(1))
            if number is not None:
                used.append(number)
    top = max(used) if used else 0
    gaps = [number for number in range(1, top + len(pending) + 2) if number not in used]
    if len(gaps) < len(pending):
        return chapters
    for (row, rest), number in zip(pending, gaps):
        row["title"] = ("第%d章 %s" % (number, rest)).strip()
        row["evidence"] = "%s（原「第%s部分」，按缺号补为第%d章）" % (
            row.get("evidence", ""), rest[:0] or "", number)
    return chapters


def looks_front(titles):
    return bool(titles) and all(FRONT_RE.search(title) for title in titles)


def looks_tail(title):
    return bool(TAIL_RE.search(str(title or "")))


# ------------------------------------------------------------------ 片与整本

def scan_parts(book_dir):
    """片文件名里的页码范围；返回 (parts, unparsed, others)。"""
    parts, unparsed, others = [], [], []
    for entry in sorted(os.listdir(book_dir)):
        if not entry.lower().endswith(".pdf"):
            continue
        if entry.lower().endswith(PDF_MINOR):
            continue
        match = RANGE_RE.search(entry)
        if match is None:
            if CODE_RE.search(entry):
                unparsed.append(entry)
            else:
                others.append(entry)
            continue
        start, end = int(match.group(1)), int(match.group(2))
        if start < 1 or end < start:
            unparsed.append(entry)
            continue
        parts.append({"from": start, "to": end, "file": entry})
    parts.sort(key=lambda row: row["from"])
    return parts, unparsed, others


def library_of(book_dir, given):
    if given:
        return Path(os.path.abspath(given))
    # 不用 resolve()：`分片` 可能是指向别处的目录链接，跟过去就找不到 缓存\ 与 整本\ 了。
    return Path(os.path.abspath(book_dir)).parent.parent


def whole_from_manifest(book_dir, library=None):
    """拆分时写的 拆分清单.json 里记着整本 PDF 的路径，最可信；文件搬过家就按名字找。"""
    manifest = Path(book_dir) / "拆分清单.json"
    if not manifest.is_file():
        return None
    try:
        spec = json.loads(manifest.read_text(encoding="utf-8", errors="replace"))
    except (OSError, ValueError):
        return None
    source = spec.get("input") if isinstance(spec, dict) else None
    if not isinstance(source, str) or not source.lower().endswith(".pdf"):
        return None
    path = Path(source)
    if path.is_file():
        return path
    name = path.name
    places = []
    if library is not None:
        places.append(Path(library) / "整本" / name)
        shelf = Path(library) / "书库"
        try:
            for category in sorted(os.listdir(shelf)):
                places.append(shelf / category / name)
        except OSError:
            pass
    for place in places:
        if place.is_file():
            return place
    return None


def plausible_whole(path):
    """排除「长得像整本、其实是分片或译文」的候选。"""
    name = path.name
    if CODE_RE.search(name) or RANGE_RE.search(name):
        return False
    if "拆分后常用课本" in str(path):
        return False
    return True


def whole_candidates(book_dir, library, max_page):
    r"""可能属于这本书的整本 PDF：整本\、库根、分片\ 散装、缓存\_sources.txt、书库\<分类>\。"""
    seen, out = set(), []
    book_id = clean_book_id(Path(book_dir).name)
    from_manifest = whole_from_manifest(book_dir, library)

    def add(path):
        # 不做 is_file()：_sources.txt 有几百行，逐个 stat 会把 0.1 秒变成半秒。
        path = Path(path)
        if path.suffix.lower() != ".pdf":
            return
        if path.name.lower().endswith(PDF_MINOR):
            return
        key = os.path.normcase(os.path.abspath(str(path)))
        if key in seen:
            return
        seen.add(key)
        out.append(path)

    for directory in (library / "整本", library):
        try:
            for name in sorted(os.listdir(directory)):
                if name.lower().endswith(".pdf"):
                    add(directory / name)
        except OSError:
            pass
    try:
        for name in sorted(os.listdir(library / "分片")):
            if name.lower().endswith(".pdf"):
                add(library / "分片" / name)
    except OSError:
        pass
    sources = library / "缓存" / "_sources.txt"
    if sources.is_file():
        try:
            for line in sources.read_text(encoding="utf-8", errors="replace").splitlines():
                line = line.strip()
                if not line or not line.lower().endswith(".pdf"):
                    continue
                candidate = Path(line)
                if candidate.is_absolute():
                    add(candidate)
                else:
                    # 这份清单是相对「书库\」写的。
                    add(library / "书库" / line)
        except OSError:
            pass
    # 没有清单时，只列 书库\<分类>\*.pdf 的文件名，不打开任何 PDF。
    shelf = library / "书库"
    try:
        for category in sorted(os.listdir(shelf))[:40]:
            directory = shelf / category
            if not directory.is_dir():
                continue
            for name in sorted(os.listdir(directory)):
                if name.lower().endswith(".pdf"):
                    add(directory / name)
    except OSError:
        pass

    def score(path):
        stem = path.stem
        common = 0
        probe = book_id[:12]
        for size in range(len(probe), 0, -1):
            if probe[:size] in stem:
                common = size
                break
        return common

    ranked = sorted(out, key=lambda path: (-score(path), len(path.name)))
    if from_manifest is not None:
        # 拆清单里登记的整本排第一：名字可能和分片 id 完全不像（华师数分上 vs 数学分析 第五版）。
        key = os.path.normcase(os.path.abspath(str(from_manifest)))
        rest = [path for path in ranked if os.path.normcase(os.path.abspath(str(path))) != key]
        return [from_manifest] + rest[:15], score
    return ranked[:16], score


def outline_alignment(parts, outline):
    """每片起点是否正好是一条书签的页号；返回 (anchored, 详情)。"""
    pages = {}
    for level, title, page in outline:
        pages.setdefault(page, []).append((level, title))
    anchored, rows = 0, []
    for part in parts:
        hits = pages.get(part["from"], [])
        if hits:
            anchored += 1
        rows.append({"from": part["from"], "hits": hits})
    return anchored, rows


# 节级书签：`01.0_pp_i_iv_Frontmatter`、`1.1 基本性质`、`pp 12`。这些是节号/页码，不是章名，
# 拿它们当章名会把「第一部分 傅里叶级数」写成「06.0_pp_1_2_Fourier_Series」。
SECTION_TITLE = re.compile(r"^\s*\d+(?:\.\d+)*\s*[_ .．、]|_pp_|\bpp\.?\s*\d|^\s*[ivxlcdm]+\s*$", re.I)


def looks_like_section(title):
    return bool(SECTION_TITLE.search(str(title or "")))


def usable_outline(outline):
    """丢掉节级书签，只留能当章名的条目。"""
    return [row for row in outline if not looks_like_section(row[1])]


# ------------------------------------------------------------------ 章表构造

def build_from_outline(parts, outline, book_id, parts_mode='renumber'):
    """书签页号与片起点完全对齐时，逐片取标题；多条目片按前置/尾部规则合并。"""
    chapters, warnings = [], []
    for index, part in enumerate(parts):
        inside = [(page, lvl, title) for lvl, title, page in outline
                  if part["from"] <= page <= part["to"]]
        titles = [title for _, _, title in inside]
        if len(titles) == 1:
            chapters.append({"from": part["from"], "to": part["to"],
                             "title": titles[0], "evidence": "outline:p%d" % part["from"]})
        elif len(titles) == 0:
            chapters.append({"from": part["from"], "to": part["to"], "title": "",
                             "evidence": "outline:无"})
            warnings.append("第 %d-%d 页的片没有任何书签，需要人确认章名" % (part["from"], part["to"]))
        elif looks_front(titles) and part["from"] == 1:
            words = []
            for key, word in (("封面", "封面"), ("目录", "目录"), ("序", "序"),
                              ("前言", "前言"), ("符号", "符号说明"), ("凡例", "凡例")):
                if any(key in title for title in titles):
                    words.append(word)
            label = "前置" + ("_" + "".join(words[:3]) if words else "")
            chapters.append({"from": part["from"], "to": part["to"], "title": label,
                             "evidence": "outline:前置%d条" % len(titles), "raw": "前置"})
            warnings.append("首片含 %d 条前置书签，已合并为 c00" % len(titles))
        elif looks_front(titles) and index == 0:
            chapters.append({"from": part["from"], "to": part["to"], "title": "前置",
                             "evidence": "outline:前置%d条" % len(titles), "raw": "前置"})
            warnings.append("首片含 %d 条前置书签，已合并为前置" % len(titles))
        elif all(looks_tail(title) for title in titles):
            merged = "附表与索引" if any(re.search(r"附表|索引|参考", title) for title in titles) else "附录与索引"
            chapters.append({"from": part["from"], "to": part["to"], "title": merged,
                             "evidence": "outline:尾部%d条" % len(titles), "raw": "尾部"})
            warnings.append("末片含 %d 条尾部书签，已合并为 %s；要分开请先重切" % (len(titles), merged))
        elif inside[0][0] == part["from"]:
            # 片从章首开始，后面只是节：正常情况，不报警。
            chapters.append({"from": part["from"], "to": part["to"], "title": titles[0],
                             "evidence": "outline:p%d(+%d节)" % (part["from"], len(titles) - 1)})
        elif part["from"] == 1:
            # 第 1 片本来就含封面/版权/目录，首个书签往后几页是正常的，不算冲突。
            chapters.append({"from": part["from"], "to": part["to"], "title": titles[0],
                             "evidence": "outline:p%d(前 %d 页为封面/目录)"
                                         % (part["from"], inside[0][0] - 1)})
        else:
            chapters.append({"from": part["from"], "to": part["to"],
                             "title": titles[0],
                             "evidence": "outline:多条目%d" % len(titles)})
            warnings.append("第 %d-%d 页的片首条书签在 p%d（不在片首），已取「%s」，请人确认"
                            % (part["from"], part["to"], inside[0][0], titles[0]))
    if part_chapters(chapters):
        if parts_mode == 'keep':
            warnings.append('这本书有 %d 个「第X部分」片，按 --parts keep 保留原样' % len(part_chapters(chapters)))
        else:
            warnings.append('这本书有 %d 个「第X部分」片，已按缺号补成第X章（要保留原样加 --parts keep）'
                            % len(part_chapters(chapters)))
            renumber_part_chapters(chapters)
    return assign_codes(chapters, warnings)


def build_from_text(parts, book_dir, book_id, parts_mode='renumber'):
    """没有书签时读目录页文字层；抽到章数对得上就按顺序对齐。"""
    warnings = []
    first = parts[0]
    text = ""
    for page in range(1, 4):
        text += "\n" + page_text(Path(book_dir) / first["file"], page)
    lines = []
    for raw in text.splitlines():
        line = re.sub(r"\s+", " ", raw).strip()
        if not line or len(line) > 40:
            continue
        if re.match(r"^(第\s*[一二三四五六七八九十\d]+\s*章|[一二三四五六七八九十]{1,3}\s*、|附录\s*[一二三四五六七八九十\d]|Chapter\s+\d+)", line):
            lines.append(line)
    dedup, seen = [], set()
    for line in lines:
        if line in seen:
            continue
        seen.add(line)
        dedup.append(line)
    if not dedup:
        return None, ["目录页没有可读文字（可能是扫描件），需要人看图确认章名"]
    body = [line for line in dedup if not FRONT_RE.search(line)]
    chapters = []
    if len(body) == max(1, len(parts) - 1):
        chapters.append({"from": parts[0]["from"], "to": parts[0]["to"], "title": "前置",
                         "evidence": "text:目录页"})
        for part, title in zip(parts[1:], body):
            chapters.append({"from": part["from"], "to": part["to"], "title": title,
                             "evidence": "text:目录页按序"})
        warnings.append("目录页文字与片数对得上（%d 章），按顺序对齐" % len(body))
    else:
        return None, ["目录页抽出 %d 条、片数 %d，数量对不上，需要人确认"
                      % (len(body), len(parts))]
    if part_chapters(chapters):
        if parts_mode == 'keep':
            warnings.append('这本书有 %d 个「第X部分」片，按 --parts keep 保留原样' % len(part_chapters(chapters)))
        else:
            warnings.append('这本书有 %d 个「第X部分」片，已按缺号补成第X章（要保留原样加 --parts keep）'
                            % len(part_chapters(chapters)))
            renumber_part_chapters(chapters)
    return assign_codes(chapters, warnings)


def assign_codes(chapters, warnings):
    """c00 前置 / c01.. 正文 / c90.. 尾部（附录、答案）/ c99 合并尾部。"""
    body_index, tail_index = 1, 90
    for chapter in chapters:
        raw = chapter.pop("raw", "")
        title = str(chapter.get("title") or "")
        numbered = re.match(r"^第\s*[一二三四五六七八九十\d]+\s*章", title)
        if raw == "前置" or (chapter["from"] == 1 and not numbered and looks_front([title])):
            chapter["code"] = "c00"
            chapter["label"] = label_part(title, "前置")
            continue
        if raw == "尾部":
            chapter["code"] = "c99"
            chapter["label"] = label_part(title, "附表与索引")
            continue
        if looks_tail(title):
            chapter["code"] = "c%02d" % tail_index
            tail_index += 1
        else:
            chapter["code"] = "c%02d" % body_index
            body_index += 1
        chapter["label"] = chapter_label(title) if title else "未命名"
    chapters.sort(key=lambda row: row["from"])
    return chapters, warnings


# ------------------------------------------------------------------ 章表文件

def table_paths(library, book_id):
    cache = library / "缓存"
    return [cache / "章表" / ("章表_%s.json" % book_id),
            cache / "章表" / ("%s.json" % book_id),
            cache / ("章表_%s.json" % book_id)]


def find_table(library, book_id):
    for path in table_paths(library, book_id):
        if path.is_file():
            return path
    return None


def pending_books(library):
    r"""还没整理的书：文件名没有 cNN、或章名还是「未命名」、或章表比片旧。

    已经手命名过的书（`<id>_c01_第一章_xxx_p001-020.pdf`）不算待办：它们早就
    整理好了，只是没有 缓存\章表\<id>.json，再报一次只会把清单撑长。
    按片的最新修改时间倒序，刚加进来的书排第一。
    """
    root = library / "分片"
    rows = []
    try:
        entries = sorted(os.listdir(root))
    except OSError:
        return rows
    for name in entries:
        directory = root / name
        if not directory.is_dir():
            continue
        try:
            pdfs = [entry for entry in os.listdir(directory)
                    if entry.lower().endswith(".pdf") and not entry.lower().endswith(PDF_MINOR)]
        except OSError:
            continue
        if len(pdfs) < 2:
            continue
        book_id = clean_book_id(name)
        try:
            newest = max((directory / entry).stat().st_mtime for entry in pdfs)
        except OSError:
            newest = 0
        coded = all(CODE_RE.search(entry) for entry in pdfs)
        unnamed = any("未命名" in entry for entry in pdfs)
        table = find_table(library, book_id)
        reason = ""
        if not coded:
            reason = "文件名没有 cNN"
        elif unnamed:
            reason = "章名还是未命名"
        elif table is not None and newest > table.stat().st_mtime + 1:
            reason = "章表比片旧"
        if reason:
            rows.append({"book": book_id, "dir": str(directory), "parts": len(pdfs),
                         "reason": reason, "mtime": int(newest)})
    rows.sort(key=lambda row: -row["mtime"])
    return rows


# 「合订本」：一个 PDF 里装了两三卷书。拆卷又慢又费 token，所以只检测、只发选项，
# 绝不自动动手。
OMNIBUS_NAME = re.compile(r"合订|合集|套装|\d+\s*卷\s*合\s*一|[一二三四五六七八九十\d]\s*册|三卷|两卷|全\s*\d+\s*卷|上下册|vol\.?\s*\d", re.I)
# 卷/册标记出现在书签的**任何层级**：真实的两本是「第一册」在 level 1、"第一卷 " 在
# level 2，只认 level 1 会把它们漏掉。
VOLUME_MARK = re.compile(r"第\s*([一二三四五六七八九十百零〇]{1,3}|\d{1,2})\s*([卷册])")


def volume_marks(outline):
    """书签里读到的卷/册：一个 PDF 装了多卷，目录里必然写出「第X卷/册」。

    这是「读标题就判断」的落点：文件名可能只写 `Vol4`（其实是四册合订），书签会
    老实写「第一册…第四册」；反过来，只有文件名像、书签只有一册的，就不能当合订本。
    """
    found = {}
    for level, title, page in (outline or []):
        match = VOLUME_MARK.search(str(title or ""))
        if match is None:
            continue
        number = cn2int(match.group(1))
        if number is None or not 0 < number <= 20:
            continue
        entry = {"n": number, "kind": match.group(2), "title": str(title).strip(),
                 "page": page, "level": level,
                 # 「第一册目录」这种是目录条目，不是卷本身：拆卷后它会被带进第 1 卷，
                 # 不排掉就会把一卷的书判成「四册合订本」，按章拆被误拒。
                 "catalog": "目录" in str(title)}
        current = found.get(number)
        # 「第X册目录」只是目录条目，「第X册」那一条才是分卷的起点：优先后者。
        if current is None or (current["catalog"] and not entry["catalog"]):
            found[number] = entry
    return [found[n] for n in sorted(found) if not found[n]["catalog"]]


def detect_omnibus(pdf):
    """判断整本 PDF 是不是多卷合订本；返回证据或 None。

    先读书签（任何层级）里的「第X卷/册」：两卷以上即成立，并给出每卷的起始页。
    文件名只作补充证据：文件名像、书签却只有一卷时，**不认定为合订本**，而是
    交给人确认（`--pending` 里会标成「待确认」）。
    """
    name = Path(pdf).name
    pages, outline = read_pdf(pdf)
    marks = volume_marks(outline)
    starts = [mark["page"] for mark in marks]
    # 合订扫描件的书签常常只把第一卷标对，后面几卷都指到同一页（真实见过
    # 第二/三/四册全是 p.386）。卷数可信，起始页不可信，得先说清楚。
    trusted = (len(starts) >= 2
               and all(isinstance(page, int) and page > 0 for page in starts)
               and all(starts[index] < starts[index + 1] for index in range(len(starts) - 1)))
    evidence = []
    if len(marks) >= 2:
        evidence.append("书签里读到 %d %s：%s" % (
            len(marks), marks[0]["kind"],
            "、".join("%s（p.%s）" % (mark["title"][:10], mark["page"]) for mark in marks[:5])))
        if not trusted:
            evidence.append("后几卷的起始页书签不准，拆卷前要重新定位")
    name_hit = OMNIBUS_NAME.search(name)
    if name_hit:
        evidence.append("文件名写着「%s」" % name_hit.group(0))
    if not evidence:
        return None
    return {"pdf": str(pdf), "pages": pages or 0,
            "volumes": len(marks), "volumeMarks": marks,
            "structured": len(marks) >= 2, "volumePagesTrusted": trusted,
            "nameHit": bool(name_hit),
            "evidence": "；".join(evidence)}


def whole_books(library):
    r"""整本\ 里还没拆的 PDF（分片里有同名目录就算已经拆过）。"""
    rows = []
    whole = library / "整本"
    fragments = library / "分片"
    try:
        names = sorted(os.listdir(whole))
    except OSError:
        return rows
    for name in names:
        if not name.lower().endswith(".pdf") or name.lower().endswith(PDF_MINOR):
            continue
        if re.search(r"translat|overlay", name, re.I):
            continue
        stem = name[:-4].strip()
        if stem == "":
            continue
        if (fragments / stem).is_dir():
            continue
        rows.append({"book": stem, "pdf": str(whole / name),
                     "pages": page_count(whole / name) or 0})
    return rows


def _strip_parens(text):
    """去掉括号补充（含嵌套）：`古今数学思想 (Vol - Vol4) (莫里斯…（Morris Kline）著)` → 书名。"""
    text = str(text or "")
    while True:
        cleaned = re.sub(r"[（(][^（）()]*[)）]", "", text)
        if cleaned == text:
            break
        text = cleaned
    return re.sub(r"\s+", " ", text).strip()


VOLUME_FILE = re.compile(
    r"^(?P<head>.+?)\s*(?:第\s*\d+\s*[卷册]|第\s*[卷册]\s*\d+|卷\s*\d+|vol\.?\s*\d+|volume\s*\d+)\s*$",
    re.I)


def volumes_already_split(item):
    """整本旁边已经有分卷文件就算拆过了，不限于「第N卷」：`第N册`/`卷N`/`Vol N` 都认。"""
    pdf = Path(item["pdf"])
    base = _strip_parens(pdf.stem)
    if len(base) < 2:
        return False
    count = 0
    try:
        for entry in pdf.parent.glob("*.pdf"):
            if entry == pdf:
                continue
            match = VOLUME_FILE.match(entry.stem)
            if match is None:
                continue
            if _strip_parens(match.group("head")) == base:
                count += 1
    except OSError:
        return False
    return count >= 2


def split_volume_base(item, library):
    r"""`整本\` 里的这个 PDF 是拆卷产物吗？是则返回原合订本的书名。

    拆出来的分卷还留在 `整本\`，名字里带着原书名的「合订」二字，只看文件名会被
    `detect_omnibus` 误判成「合订本 1 册」，`--pending` 就提示「拆分不处理」。
    卷文件本身不该再当合订本：它的书签只有卷头 + 各章，按章拆即可。判据按可信度：
    1. 原合订本的 `缓存\_split\<原名>.json` 标记还在（拆卷 / --mark-split 都会写）；
    2. 旁边至少还有另一卷同名分卷（人手工拆的，没有标记）。
    """
    pdf = Path(item["pdf"])
    match = VOLUME_FILE.match(pdf.stem)
    if match is None:
        return ""
    base = _strip_parens(match.group("head"))
    if len(base) < 2:
        return ""
    if _split_marker(library, base).is_file():
        return base
    count = 0
    try:
        for entry in pdf.parent.glob("*.pdf"):
            other = VOLUME_FILE.match(entry.stem)
            if other is not None and _strip_parens(other.group("head")) == base:
                count += 1
    except OSError:
        return ""
    return base if count >= 2 else ""


def pending_wholes(library):
    """整本里**值得报**的书：只报合订本，普通整本 PDF 不打扰用户。

    合订本 = 一个 PDF 里装了两三卷；拆卷又慢又费 token，所以只检测、只发选项。
    已经拆过的（有 `_split` 标记或旁边已有分卷文件）不再反复问。
    """
    rows = []
    for item in whole_books(library):
        if split_volume_base(item, library):
            continue  # 分卷不是合订本：之后交给 whole_candidates 当普通整本按章拆
        info = detect_omnibus(item["pdf"])
        if info is None:
            continue
        if _split_marker(library, item["book"]).is_file():
            continue  # 已经按卷切开过：不再反复问同一本
        if volumes_already_split(item):
            continue  # 人手工拆过了：别在 --pending 里再挂一次
        item["kind"] = "omnibus"
        item["evidence"] = info["evidence"]
        item["volumes"] = info["volumes"]
        item["structured"] = info["structured"]
        item["volumeMarks"] = info["volumeMarks"]
        item["volumePagesTrusted"] = info["volumePagesTrusted"]
        # 拆卷：每卷一份，之后每卷还要各自读目录命名；卷数已知就按实际卷数估。
        item["cost"] = 2500 + 1500 * max(1, info["volumes"])
        rows.append(item)
    return rows

def whole_questions(library):
    """整本 / 合订本里要问用户的那些，行形状与 batch_report 的整本行一致。

    `--pending` 与 `--plan` 共用它：两条命令必须报同一批书。之前 `--pending`
    只调 `pending_books()`，会话在第一步看到「0 本」就收尾，合订本永远问不到。

    书签里读到两卷以上 = 确定是合订本，直接问「拆不拆」；只有文件名像的 = 待确认，
    问题也写成确认式，默认不拆（避免把单独的第 4 卷拆错）。
    """
    rows = []
    for item in pending_wholes(library):
        structured = item.get("structured") is True
        marks = item.get("volumeMarks") or []
        cost = int(item.get("cost") or 0)
        if structured:
            trusted = item.get("volumePagesTrusted") is True
            text = ("书签里读到 %d %s（%s）。要拆成分卷吗？拆卷会额外消耗 token，速度也慢。"
                    % (len(marks), marks[0]["kind"] if marks else "卷",
                       "、".join("%s p.%s" % (mark["title"][:8], mark["page"]) for mark in marks[:5])))
            if not trusted:
                text += "注意：后几卷的起始页书签不准，动手前要先定位分界页。"
            options = [{"id": "split-volumes", "label": "拆成分卷（慢，约 %d token）" % cost},
                       {"id": "skip", "label": "先不动，跳过"}]
            label = "合订本"
            confidence = 1.0
        else:
            text = ("文件名像多卷，但书签里只读到 %d 卷/册，可能本来就是单独一卷。还要按合订本拆吗？"
                    % len(marks))
            options = [{"id": "split-volumes", "label": "仍要拆成分卷（慢，约 %d token）" % cost},
                       {"id": "skip", "label": "不用，跳过"}]
            label = "待确认"
            confidence = 0.4
        rows.append({
            "book": item["book"], "parts": 0, "source": "whole",
            "confidence": confidence,
            "verdict": "ask-user",
            "cost": cost,
            "needs": label,
            "warnings": [item.get("evidence", "整本还没按章切开")],
            "volumes": len(marks),
            "volumeStarts": [{"n": mark["n"], "title": mark["title"], "page": mark["page"]} for mark in marks],
            "question": {"id": "omnibus", "text": text, "options": options},
        })
    return rows


# ------------------------------------------------------------------ 整本：探页 / 拆卷

PROBE_DPI = 150
PROBE_MAX_W = 1400


def probe_sheet(pdf, pages, out_path, columns=2, tile_w=780, tile_h=1115, dpi=PROBE_DPI):
    """把多页拼成**一张**对照图：找目录/章界时一页一张太贵（一张图就是一轮往返）。"""
    if Image is None:
        raise RuntimeError("没装 Pillow，做不了对照图")
    thumbs = part_thumbs(Path(pdf), pages, tile_w, tile_h, None, dpi)
    if not thumbs:
        raise RuntimeError("这几页都取不到图：%s" % pdf)
    rows = (len(pages) + columns - 1) // columns
    width = columns * (tile_w + HEAD_GAP) + HEAD_GAP
    height = rows * (tile_h + HEAD_GAP + 18) + HEAD_GAP
    sheet, draw, font = _new_sheet(width, height)
    for index, page in enumerate(pages):
        column = index % columns
        row = index // columns
        left = HEAD_GAP + column * (tile_w + HEAD_GAP)
        top = HEAD_GAP + 18 + row * (tile_h + HEAD_GAP + 18)
        draw.rectangle([left - 1, top - 1, left + tile_w, top + tile_h], outline="#9aa0a6")
        image = thumbs.get(page)
        if image is None:
            draw.text((left + 6, top + tile_h // 2), "no image", fill="#bbbbbb", font=font)
        else:
            sheet.paste(image, (left + 2, top + 2))
            image.close()
        draw.text((left + 4, top - 16), "p%d" % page, fill="#c0392b", font=font)
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, optimize=True)
    sheet.close()
    return out_path


def doctor(library=None):
    r"""开工前的环境预检：缺哪个库一句话说清，别再让会话去猜解释器。

    给了 `--library` 时顺带查当前书库**确实会写**的位置：`分片\`、`整本\`、`缓存\`。
    它们常是指向别处的 junction，沙箱按真实路径判定权限，写入会被挡在界外。这里把
    可复制的**真实路径**单独写进 detail，用户照着加进工作区即可 —— 不写死任何本机
    目录，换台机器、换个用户照样适用。

    旧布局的 `书库\` 只是查整本来源的只读参考，拆分动作从不写它；不要把整个来源父
    目录加进工作区，那会把书库以外的书也一并暴露给拆分会话。
    """
    fitz = _fitz_module()
    rows = [{"item": "python", "ok": True,
             "detail": "%s  %s" % (sys.version.split()[0], sys.executable)}]
    rows.append({"item": "PyMuPDF", "ok": fitz is not None,
                 "detail": str(getattr(fitz, "VersionBind", "") or "已装") if fitz is not None
                           else "缺：pip install pymupdf"})
    try:
        import pypdf
        rows.append({"item": "pypdf", "ok": True, "detail": str(getattr(pypdf, "__version__", ""))})
    except ImportError:
        rows.append({"item": "pypdf", "ok": False, "detail": "缺（有 PyMuPDF 也可）"})
    try:
        import PIL
        rows.append({"item": "Pillow", "ok": True, "detail": str(getattr(PIL, "__version__", ""))})
    except ImportError:
        rows.append({"item": "Pillow", "ok": False, "detail": "缺：pip install pillow"})
    poppler = shutil.which("pdftocairo")
    rows.append({"item": "pdftocairo", "ok": poppler is not None,
                 "detail": poppler or "缺（只有 pdfkit sheet/split 需要）"})
    writable = True
    if library is not None:
        root = Path(library)
        for label in ("分片", "整本", "缓存"):
            target = root / label
            if not target.is_dir():
                continue
            real = Path(os.path.realpath(target))
            linked = os.path.normcase(str(real)) != os.path.normcase(os.path.abspath(target))
            # `detail` is meant to be copied verbatim as a workspace path. Keep
            # the link marker as a separate field, never glued onto the path.
            detail = str(real)
            row_ok = True
            row_error = ""
            probe = target / ".dsh-write-probe"
            try:
                probe.write_text("probe", encoding="utf-8")
                probe.unlink()
            except OSError as error:
                row_ok = False
                writable = False
                row_error = str(error)[:70]
            row = {"item": "write %s" % label, "ok": row_ok, "detail": detail,
                   "linked": linked, "via": str(target) if linked else ""}
            if row_error:
                row["error"] = row_error
            rows.append(row)
    ready = fitz is not None and any(row["item"] == "Pillow" and row["ok"] for row in rows)
    if library is not None and not writable:
        ready = False
    return {"ok": ready, "rows": rows, "library": str(library) if library is not None else ""}


def probe_pages(pdf, pages, out_dir, dpi=PROBE_DPI):
    """把指定页渲染成**单页大图**，用来读卷次页眉（如「Ⅲ 228」）。

    定分界不能靠拼版：一张 80 页的版面里页码只有几像素，读不出来（实测白烧 1 万
    token）。单页 150 dpi、宽 1400 才读得清；页眉特别小就用 `--probe-dpi 200`。
    """
    if Image is None:
        raise RuntimeError("没装 Pillow，做不了探页图")
    backend, doc = _load_pdf(pdf)
    if doc is None:
        raise RuntimeError("打不开 PDF：%s" % pdf)
    if backend != "fitz":
        raise RuntimeError("探页需要 PyMuPDF")
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    made = []
    try:
        for page_no in pages:
            if page_no < 1 or page_no > doc.page_count:
                continue
            pix = doc.load_page(page_no - 1).get_pixmap(dpi=max(72, int(dpi)))
            image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
            if image.width > PROBE_MAX_W:
                height = max(1, int(image.height * PROBE_MAX_W / image.width))
                image = image.resize((PROBE_MAX_W, height))
            path = out_dir / ("%s-p%04d.png" % (safe(Path(pdf).stem), page_no))
            image.save(path, optimize=True)
            image.close()
            made.append({"page": page_no, "path": str(path)})
    finally:
        _close(backend, doc)
    return made


def _write_split_marker(library, source, volumes, pages=None):
    marker = _split_marker(library, Path(source).stem)
    marker.parent.mkdir(parents=True, exist_ok=True)
    marker.write_text(json.dumps({"source": str(source), "pages": pages,
                                  "volumes": volumes, "at": int(time.time() * 1000)},
                                 ensure_ascii=False, indent=1), encoding="utf-8")
    return marker


def _split_marker(library, stem):
    return Path(library) / "缓存" / "_split" / (safe(stem) + ".json")


def _split_marker_volumes(library, source):
    r"""读 `缓存\_split` 里上次写下的 volumes：重跑拆卷时沿用，不能清空。"""
    marker = _split_marker(library, Path(source).stem)
    try:
        payload = json.loads(marker.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    rows = payload.get("volumes") if isinstance(payload, dict) else None
    return rows if isinstance(rows, list) else []


def _retarget_toc(entries, start, end):
    """把整本书签裁到某一卷：只留落在卷内的条目，页码换成卷内页码。

    `insert_pdf` 不会带书签（实测 67 条 → 0 条），不补这一步，拆出来的卷就没有
    目录，之后只能靠看图拆章。
    """
    out = []
    for level, title, page in entries:
        page = int(page)
        if page < start or page > end:
            continue
        level = 1 if not out else min(max(1, int(level)), out[-1][0] + 1)
        out.append([level, str(title), page - start + 1])
    return out


def split_volumes(source, library, breaks, apply=False):
    """按卷切开整本 PDF：产物 `<原名> 第N卷.pdf` 落在同一个 整本\\ 目录。

    `breaks` 是第 2..N 卷的起始页（第 1 卷从第 1 页开始）。切完写一条
    `缓存\\_split` 标记，`--pending` 就不再反复报同一本合订本。
    """
    source = Path(source)
    total = page_count(source)
    if not total:
        return {"ok": False, "source": str(source), "warnings": ["打不开 PDF"]}
    cuts = sorted({int(str(value).strip()) for value in breaks
                   if str(value).strip().isdigit() and 1 < int(str(value).strip()) <= total})
    if not cuts:
        return {"ok": False, "source": str(source),
                "warnings": ["没有分界页：先用 --probe-pages 读页眉定分界，再带 --breaks"]}
    edges = [1] + cuts + [total + 1]
    plan = []
    for index in range(len(edges) - 1):
        start, end = edges[index], edges[index + 1] - 1
        plan.append({"n": index + 1, "from": start, "to": end,
                     "file": str(source.parent / ("%s 第%d卷.pdf" % (source.stem, index + 1)))})
    report = {"ok": True, "source": str(source), "pages": total, "volumes": plan,
              "applied": False, "warnings": []}
    if not apply:
        return report
    fitz = _fitz_module()
    if fitz is None:
        report["ok"] = False
        report["warnings"].append("拆卷需要 PyMuPDF：先跑 --doctor 看解释器缺什么（pip install pymupdf）")
        return report

    src = fitz.open(str(source))
    try:
        source_toc = src.get_toc(simple=True)
    except Exception:
        source_toc = []
    try:
        for item in plan:
            dst = Path(item["file"])
            if dst.exists():
                report["warnings"].append("%s 已存在，跳过" % dst.name)
                continue
            if not dst.parent.is_dir():
                report["warnings"].append("目标目录不存在：%s" % dst.parent)
                continue
            piece = fitz.open()
            piece.insert_pdf(src, from_page=item["from"] - 1, to_page=item["to"] - 1)
            # 书签跟着卷走：这样之后每卷都能零图按章拆。
            toc = _retarget_toc(source_toc, item["from"], item["to"])
            if toc:
                try:
                    piece.set_toc(toc)
                except Exception:
                    pass
            piece.save(str(dst))
            piece.close()
            item["pages"] = page_count(dst)
            item["tocEntries"] = len(toc)
    finally:
        src.close()
    made = [item for item in plan if item.get("pages")]
    all_present = all(Path(item["file"]).is_file() for item in plan)
    if not made and not all_present:
        report["ok"] = False
        report["warnings"].append("一个分卷也没写出来（目标目录可能被沙箱/权限挡住）")
        return report
    if not made:
        report["warnings"].append("分卷文件都已存在，只补写「已拆」标记")
    # 重跑时 made 是空的：标记里的 volumes 要沿用上次的，不能清空（否则卷信息丢了）。
    previous = {str(row.get("file")): row for row in _split_marker_volumes(library, source)
                if isinstance(row, dict) and row.get("file")}
    volumes = []
    for item in plan:
        row = previous.get(str(item["file"]))
        if item.get("pages"):
            row = dict(item)
        elif row is None:
            row = {key: item[key] for key in ("n", "from", "to", "file")}
        volumes.append(row)
    marker = _write_split_marker(library, source, volumes, pages=total)
    report.update({"applied": True, "marker": str(marker)})
    return report


def _skip_marker(library, stem):
    return Path(library) / "缓存" / "_skip" / (safe(stem) + ".json")


def _plan_codes(chapters):
    """给章节计划编号：首段是前置就 c00，否则从 c01 开始。"""
    front = bool(chapters) and str(chapters[0].get("label") or "") == "前置"
    out = []
    for index, row in enumerate(chapters):
        code = row.get("code") or ("c%02d" % (index if front else index + 1))
        out.append({"from": int(row["from"]), "to": int(row["to"]), "code": code,
                    "label": str(row.get("label") or "").strip()})
    return out


def outline_chapter_plan(pdf):
    """书签里能直接读到「第X章」时给出章节计划（零图）；读不出返回 None。"""
    pages, outline = read_pdf(pdf)
    if not pages or not outline:
        return None
    usable = usable_outline(outline)
    if not usable or outline_has_no_names(usable, 0):
        return None
    picked, seen = [], set()
    for level, title, page in sorted(usable, key=lambda row: int(row[2])):
        title = str(title).strip()
        page = int(page)
        if page < 1 or page > pages or page in seen:
            continue
        if not (CHAPTER_TITLE.match(title) or re.match(r"^chapter\s+\d+", title, re.I)):
            continue
        seen.add(page)
        picked.append((page, title))
    if len(picked) < 2:
        return None
    chapters = []
    if picked[0][0] > 1:
        chapters.append({"from": 1, "to": picked[0][0] - 1, "label": "前置"})
    for index, (page, title) in enumerate(picked):
        end = picked[index + 1][0] - 1 if index + 1 < len(picked) else pages
        label = re.sub(r"^第\s*[一二三四五六七八九十百\d]+\s*章\s*", "", title).strip()
        chapters.append({"from": page, "to": end, "label": label or title})
    return _plan_codes(chapters)


def pending_whole_books(library):
    """整本里还没处理的书。

    拆分会话**默认只做按章拆分**：合订本（书签/书名里有 2 卷以上）不在本会话拆，
    只列出来提示「先拆卷另办」，也不打「不从这里拆」标记。
    """
    rows = []
    for item in whole_books(library):
        if _skip_marker(library, item["book"]).is_file():
            continue
        if _split_marker(library, item["book"]).is_file():
            continue
        if volumes_already_split(item):
            continue
        volume_of = split_volume_base(item, library)
        info = None if volume_of else detect_omnibus(item["pdf"])
        item["kind"] = "omnibus" if info else "plain"
        item["evidence"] = info["evidence"] if info else ""
        item["volumes"] = info["volumes"] if info else 0
        if volume_of:
            item["volumeOf"] = volume_of
        item["plan"] = outline_chapter_plan(item["pdf"]) if item["kind"] == "plain" else None
        pages = int(item.get("pages") or 0)
        if item["plan"]:
            item["costTokens"] = 0
        else:
            # 粗估：约 25 页一章，一张对照图装 4 片 → 1 张目录 + ceil(章数/4) 张章名带。
            chapters = max(1, int(round(pages / 25.0)))
            item["costTokens"] = int(1500 * (1 + (chapters + 3) // 4))
        rows.append(item)
    return rows


WHOLE_HINT = ("勾选 = 按章拆分；**不勾选的会打「不从这里拆」标记**，以后 --pending 不再问；"
              "想反悔就删掉 缓存\\_skip\\<书>.json")


def print_whole_candidates(candidates):
    if not candidates:
        return
    chapterable = [item for item in candidates if item["kind"] == "plain"]
    omnibus = [item for item in candidates if item["kind"] == "omnibus"]
    if chapterable:
        print("整本里可按章拆的 %d 本（多选）：" % len(chapterable))
        for index, item in enumerate(chapterable, 1):
            tag = ("零图可拆" if item["plan"]
                   else "需看图定章（约 %d token）" % int(item.get("costTokens") or 0))
            print("  %d) %s  %d 页  %s" % (index, item["book"], item["pages"], tag))
        print("  " + WHOLE_HINT)
        print("下一步：把这一组做成多选问题问用户；勾选的用 --split-chapters"
              "（有 plan 时加 --from-outline 零图），没勾的用 --decline-whole --books \"书名1;书名2\" 打标记。")
    if omnibus:
        print("合订本 %d 本：**拆分会话不处理**（先拆卷另办，之后按卷再走按章拆）：" % len(omnibus))
        for item in omnibus:
            print("  - %s  %d 页  %d 册" % (item["book"], item["pages"], max(1, item["volumes"])))


def decline_wholes(library, keys):
    """把用户没勾的整本标成「不从这里拆」：以后 --pending/--plan 都不再问。"""
    library = Path(library)
    rows = []
    available = whole_books(library)
    for key in keys:
        hits = [item for item in available if key in item["book"]]
        if len(hits) != 1:
            rows.append({"key": key, "ok": False,
                         "why": "没找到这本书" if not hits else "匹配到 %d 本，写长一点" % len(hits),
                         "matched": [item["book"] for item in hits]})
            continue
        item = hits[0]
        marker = _skip_marker(library, item["book"])
        marker.parent.mkdir(parents=True, exist_ok=True)
        marker.write_text(json.dumps({"source": item["pdf"], "reason": "user-declined",
                                      "at": int(time.time() * 1000)},
                                     ensure_ascii=False, indent=1), encoding="utf-8")
        rows.append({"key": key, "book": item["book"], "ok": True, "marker": str(marker)})
    return {"ok": all(row["ok"] for row in rows), "library": str(library), "rows": rows}


def validate_plan(plan, total):
    """章计划必须从第 1 页排到最后、不重不漏，否则不写任何文件。"""
    problems = []
    if not plan:
        return ["章计划是空的"]
    ordered = sorted(plan, key=lambda row: int(row["from"]))
    if int(ordered[0]["from"]) != 1:
        problems.append("第一段从 p%s 开始，不是 p1" % ordered[0]["from"])
    for index, row in enumerate(ordered):
        if int(row["from"]) > int(row["to"]):
            problems.append("p%s-%s 起止颠倒" % (row["from"], row["to"]))
        if index:
            expect = int(ordered[index - 1]["to"]) + 1
            if int(row["from"]) != expect:
                problems.append("p%s 与上一段不连续（应为 p%d）" % (row["from"], expect))
        if int(row["to"]) > total:
            problems.append("p%s 超出本书 %d 页" % (row["to"], total))
    if int(ordered[-1]["to"]) != total:
        problems.append("最后一段到 p%s，没覆盖到 p%d" % (ordered[-1]["to"], total))
    return problems


def split_chapters(source, library, spec, apply=False, force=False, allow_omnibus=False):
    """把整本按章计划切成 分片\\<书 id>\\<id>_cNN_<章名>_p起-止.pdf，并写清单与章表。

    拆分会话默认**只按章拆**：合订本（书签里 2 卷以上）会被拒绝，先拆卷另办，
    确要按章拆才加 `--allow-omnibus`。
    """
    source = Path(source)
    total = page_count(source)
    if not total:
        return {"ok": False, "source": str(source), "warnings": ["打不开 PDF"]}
    info = detect_omnibus(source)
    if allow_omnibus is not True and info is not None and info.get("structured") is True:
        return {"ok": False, "source": str(source), "omnibus": True,
                "warnings": ["这是合订本（%d 卷）：拆分会话默认只能按章拆，"
                             "应先拆卷、再逐卷按章拆；确要按章拆加 --allow-omnibus" % max(1, info.get("volumes", 0))]}
    book_id = safe(str(spec.get("book") or _strip_parens(source.stem)))
    chapters = _plan_codes(spec.get("chapters") or [])
    problems = validate_plan(chapters, total)
    if problems:
        return {"ok": False, "source": str(source), "book": book_id,
                "warnings": problems, "chapters": chapters}
    out_dir = Path(library) / "分片" / book_id
    plan = []
    for row in chapters:
        label = safe(row["label"] or "未命名")
        name = "%s_%s_%s_p%03d-%03d.pdf" % (book_id, row["code"], label,
                                            int(row["from"]), int(row["to"]))
        plan.append({**row, "file": str(out_dir / name)})
    report = {"ok": True, "source": str(source), "book": book_id, "pages": total,
              "dir": str(out_dir), "chapters": plan, "applied": False, "warnings": []}
    if not apply:
        return report
    fitz = _fitz_module()
    if fitz is None:
        report["ok"] = False
        report["warnings"].append("拆章需要 PyMuPDF：先跑 --doctor 看解释器缺什么（pip install pymupdf）")
        return report
    out_dir.mkdir(parents=True, exist_ok=True)
    src = fitz.open(str(source))
    # parts = 这次计划里的全部段（含 skipped，清单/章表/标记要完整）；
    # written = 真正写到磁盘的段（回显与 JSON 的 written 只算它）。
    parts, written = [], []
    try:
        for row in plan:
            dst = Path(row["file"])
            if dst.exists() and not force:
                row["skipped"] = "已存在"
                parts.append(row)
                continue
            piece = fitz.open()
            piece.insert_pdf(src, from_page=row["from"] - 1, to_page=row["to"] - 1)
            piece.save(str(dst))
            piece.close()
            row["pages"] = page_count(dst)
            if row["pages"] != row["to"] - row["from"] + 1:
                report["warnings"].append("%s 页数 %s，预期 %d"
                                          % (dst.name, row["pages"], row["to"] - row["from"] + 1))
            parts.append(row)
            written.append(row)
    finally:
        src.close()
    (out_dir / "拆分清单.json").write_text(json.dumps({
        "input": str(source),
        "parts": [{"code": row["code"], "from": row["from"], "to": row["to"],
                   "title": row["label"], "path": row["file"]} for row in parts],
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    table, problem = write_table(library, book_id, parts, True,
                                 title=str(spec.get("title") or book_id),
                                 author=str(spec.get("author") or ""))
    report.update({"applied": True, "written": len(written), "parts": parts,
                   "manifest": str(out_dir / "拆分清单.json")})
    # 切完就打「已处理」标记：否则 --pending 还会把这本整本列出来，逼人再手工 --mark-split。
    marker = _write_split_marker(library, source,
                                 [{"n": index + 1, "from": row["from"], "to": row["to"],
                                   "file": row["file"]} for index, row in enumerate(parts)],
                                 pages=total)
    report["marker"] = str(marker)
    if table is not None:
        report["table"] = str(table)
    if problem:
        report["warnings"].append(problem)
    return report


def trash_whole(source, library):
    """把整本 PDF 移进 `<库>\\回收站\\`，并写与插件相同的 `*.trash.json` 侧车。

    和拆分面板的「是否移除整本形式的书？」一致：章节保持不动，整本可以在
    PDF 阅读 → 回收站 里一键还原（侧车记着它原来在 `整本/`）。
    """
    source = Path(source)
    library = Path(library)
    if not source.is_file():
        return {"ok": False, "source": str(source), "warnings": ["找不到这个文件"]}
    stamp = int(time.time() * 1000)
    target_dir = library / "回收站"
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / ("%d-%s" % (stamp, source.name))
    try:
        os.replace(source, target)
    except OSError:
        shutil.move(str(source), str(target))
    relative = os.path.relpath(str(source), str(library))
    if relative.startswith(".."):
        relative = ""
    record = {"from": relative.replace("\\", "/"), "name": source.name,
              "kind": "book", "bucket": "", "at": stamp}
    try:
        (target_dir / (target.name + ".trash.json")).write_text(
            json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except OSError:
        pass
    return {"ok": True, "source": str(source), "to": str(target), "record": record}


def preflight(library):
    """`--run` 之前先验能不能写：`分片\\`、`整本\\` 常是指向别处的 junction，
    workspace-write 会被挡住，等到改目录名那一步才炸就太晚了。"""
    problems = []
    library = Path(library)
    for target in (library, library / "分片", library / "整本", library / "缓存"):
        if not target.is_dir():
            continue
        probe = target / ".dsh-write-probe"
        try:
            probe.write_text("probe", encoding="utf-8")
            probe.unlink()
        except OSError as error:
            problems.append({"dir": str(target), "error": str(error)})
    return problems


PURE_PAGE_TITLE = re.compile(r"^(?:[ivxlcdm]{1,6}|\d{1,4}|p\.?\s*\d{1,4})$", re.I)


def outline_has_no_names(outline, parts=0):
    """书签标题全是页码（1、11、30…）时不能当章名：auto 会写出「第1章_1」。

    区分「页码书签」和「真用 1/2/3 当章名」靠密度：页码书签密到每页一条（349 条对
    352 页），章名式编号则和片数同量级；两者都不像时才要求「标题 == 页号」。
    """
    rows = [(int(page), str(title).strip()) for _, title, page in outline
            if str(title).strip() != ""]
    if len(rows) < 3:
        return False
    numeric = [row for row in rows if PURE_PAGE_TITLE.match(row[1])]
    if len(numeric) < max(3, int(round(len(rows) * 0.8))):
        return False
    if parts and len(rows) > max(3 * parts, 20):
        return True
    aligned = sum(1 for page, title in numeric if title.isdigit() and int(title) == page)
    return aligned >= max(3, int(round(len(numeric) * 0.8)))


def write_table(library, book_id, chapters, force, title="", author=""):
    target = library / "缓存" / "章表" / ("章表_%s.json" % book_id)
    # 旧库把章表放在 缓存\章表_<书>.json：那是同一份东西，不能悄悄再写一份。
    old = library / "缓存" / ("章表_%s.json" % book_id)
    for existing in (target, old):
        if existing.is_file():
            if not force:
                return None, "章表已存在：%s（要覆盖加 --force）" % existing
            # 覆盖前留一份 .bak：章表是派生数据，但人可能手工改过。
            try:
                backup = existing.with_suffix(".json.bak")
                if not backup.exists():
                    backup.write_text(existing.read_text(encoding="utf-8", errors="replace"), encoding="utf-8")
            except OSError:
                pass
            if existing != target:
                try:
                    existing.unlink()
                except OSError:
                    pass
    payload = {"book": book_id}
    if title:
        payload["title"] = title
    if author:
        payload["author"] = author
    payload["chapters"] = [{"from": row["from"], "to": row["to"], "code": row["code"],
                            "label": row["label"]} for row in chapters]
    temporary = target.with_suffix(".json.tmp")
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(temporary, target)
    except OSError as error:
        return None, "章表写不进去：%s（%s）" % (target, error)
    return target, ""


def run_rename(tools_dir, book_dir, table, apply_now):
    """调 rename_chapters.py；默认 dry-run，--yes 才真改。"""
    import subprocess
    script = Path(tools_dir) / "rename_chapters.py"
    if not script.is_file():
        return 3, "找不到 rename_chapters.py：%s" % script
    cmd = [sys.executable, str(script), str(book_dir), str(table)]
    if not apply_now:
        cmd.append("--dry-run")
    result = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    output = (result.stdout or "") + (result.stderr or "")
    return result.returncode, output.strip()


# ------------------------------------------------------------------ 主流程

def intake(book_dir, library, whole, strict, with_author=False, given_id="", given_author="", parts_mode='renumber'):
    started = time.perf_counter()
    book_dir = Path(os.path.abspath(book_dir))
    title, dir_author = split_title_author(book_dir.name)
    parts, unparsed, others = scan_parts(book_dir)
    # 作者三种来源，按可信度：命令行 > 目录名 > 封面（封面只认「…著/编」，没有就算了）
    author, author_source = "", ""
    if given_author:
        author, author_source = given_author.strip(), "指定"
    elif dir_author:
        author, author_source = dir_author, "目录名"
    elif parts:
        found = cover_author(book_dir, parts)
        if found:
            author, author_source = found, "封面"
    book_id, id_note = suggest_id(title, author, library, book_dir,
                                  with_author=with_author, given=given_id)
    result = {"book": book_id, "title": title, "author": author, "authorSource": author_source,
              "idNote": id_note, "dir": str(book_dir), "parts": len(parts),
              "source": "none", "confidence": 0.0, "chapters": [], "warnings": [],
              "unparsed": unparsed, "others": others, "ok": False}
    if not parts:
        result["warnings"].append("这个目录里没有带页码范围的 PDF（_p起-止），先重命名或重切")
        result["ms"] = round((time.perf_counter() - started) * 1000)
        return result, 2

    max_page = max(part["to"] for part in parts)
    manifest_whole = whole_from_manifest(book_dir, library)
    if whole:
        candidates = [Path(whole)]
    else:
        candidates = whole_candidates(book_dir, library, max_page)[0]
    best = None
    numeric_only = ""
    for candidate in candidates[:10]:
        if not candidate.is_file() or not plausible_whole(candidate):
            continue
        pages, outline = read_pdf(candidate)
        if pages is None or pages < max_page or not outline:
            continue
        outline = usable_outline(outline)
        if not outline:
            continue
        # 书签标题全是页码：页号能对齐，但章名是「1」「11」这种，不能当章名用。
        if outline_has_no_names(outline, len(parts)):
            numeric_only = numeric_only or candidate.name
            continue
        # 页码对得上也可能撞上「另一本书正好也在这些页起章」：整本末页必须等于
        # 最后一片的末页，或文件名与书 id 有交集（拆清单登记的整本直接认）。
        from_manifest = manifest_whole is not None and (
            os.path.normcase(os.path.abspath(str(candidate)))
            == os.path.normcase(os.path.abspath(str(manifest_whole))))
        name_hit = len(set(book_id) & set(candidate.stem)) >= 3
        if pages != max_page and not (from_manifest or name_hit):
            continue
        anchored, _ = outline_alignment(parts, outline)
        score = anchored / len(parts)
        if best is None or score > best[0]:
            best = (score, candidate, outline)
        if score >= 1.0 and (from_manifest or name_hit):
            break
    if best is not None and best[0] >= 0.7:
        score, candidate, outline = best
        chapters, warnings = build_from_outline(parts, outline, book_id, parts_mode)
        result.update({"source": "outline", "confidence": round(score, 2),
                       "whole": str(candidate), "chapters": chapters})
        result["warnings"].extend(warnings)
    else:
        chapters, warnings = build_from_text(parts, book_dir, book_id, parts_mode)
        if chapters is not None:
            result.update({"source": "c00-text", "confidence": 0.5, "chapters": chapters})
            result["warnings"].extend(warnings)
        else:
            result["warnings"].extend(warnings)
            result["scan"] = True
            if numeric_only:
                result["warnings"].append(
                    "书签标题只有页码（%s），不能当章名；已改为看图定名" % numeric_only)

    # 结构自检：覆盖连续、每片都有章号
    gaps = []
    for previous, current in zip(parts, parts[1:]):
        if current["from"] > previous["to"] + 1:
            gaps.append("%d-%d" % (previous["to"] + 1, current["from"] - 1))
    if gaps:
        result["warnings"].append("页码不连续：%s" % "、".join(gaps))
    for row in result["chapters"]:
        if row.get("label") in ("", "未命名"):
            result["warnings"].append("c 行缺章名：p%d-%d" % (row["from"], row["to"]))

    result["ok"] = bool(result["chapters"]) and not gaps and all(
        row.get("label") not in ("", "未命名") for row in result["chapters"])
    if strict and result["source"] != "outline":
        result["ok"] = False
        result["warnings"].append("strict：没有书签可对齐，不敢自动命名")
    # 不符合常理的地方不硬判：把选择权交回去（会话据此向用户发选项）。
    part_warning = next((line for line in result["warnings"] if "第X部分" in line), "")
    if part_warning != "":
        result["question"] = {
            "id": "parts",
            "text": part_warning,
            "options": [
                {"id": "renumber", "label": "按缺号补成第X章（推荐）", "flag": "--parts renumber"},
                {"id": "keep", "label": "保留「第X部分」原样", "flag": "--parts keep"},
            ],
        }
    # 只留会话要用的字段：title 与 label 重复，去掉省一半字符。
    result["chapters"] = [{"from": row["from"], "to": row["to"], "code": row["code"],
                           "label": row["label"], "evidence": row.get("evidence", "")}
                          for row in result["chapters"]]
    result["ms"] = round((time.perf_counter() - started) * 1000)
    return result, 0 if result["ok"] else 2


def decide_next(result):
    """给会话一条明确的下一步：能自动就自动，要花钱就说清花多少，定不了就请人拍板。

    会话拿到结论后不许自己找路：verdict 只有三种，cost 是这一步的 token 上界估计。
    """
    warnings = result.get("warnings") or []
    parts = int(result.get("parts") or 0)
    if result.get("source") in ("outline", "map") and result.get("ok"):
        return {"verdict": "auto", "why": "书签与片起点对齐，章表可直接采纳",
                "costTokens": 0, "do": "--apply --rename --yes"}
    if any(str(line).startswith("页码不连续") for line in warnings):
        return {"verdict": "ask-user", "why": "片的页码范围不连续，这是数据问题，再看图也没用",
                "costTokens": 0, "do": "请用户确认是不是少了一片，或先重切"}
    heads = result.get("heads")
    if heads:
        sheets = heads.get("sheets") or []
        missing = sum(len(sheet.get("missing") or []) for sheet in sheets)
        tiles = int(heads.get("window") or 1) * parts
        if heads.get("tocPages") == 0 and missing > 0:
            return {"verdict": "ask-user",
                    "why": "目录页也取不到图（%d/%d 格是空的），多半是扫描件没有内嵌位图或文件损坏"
                           % (missing, max(tiles, 1)),
                    "costTokens": 0, "do": "请用户确认 PDF 能否正常打开；必要时改用整本上传/OCR"}
        if tiles and missing / float(tiles) > 0.3:
            return {"verdict": "ask-user",
                    "why": "对照图 %d/%d 格取不到图，看图定名的成功率太低" % (missing, tiles),
                    "costTokens": 0, "do": "问用户要不要换整本上传（有 API 费用），或先修 PDF"}
        cost = int(1500 * (len(sheets) + 1))
        return {"verdict": "scan-read",
                "why": "没有书签，只能看对照图（目录 %d 页 + %d 张胶片）" % (heads.get("tocPages", 0), len(sheets)),
                "costTokens": cost,
                "do": "读 %s 与 heads.sheets，写章表后 --map … --apply --rename --yes"
                      % heads.get("toc")}
    if result.get("scan") is True:
        cost = int(1500 * (1 + (parts + HEAD_PER_SHEET - 1) // HEAD_PER_SHEET))
        numeric = any("只有页码" in str(line) for line in warnings)
        return {"verdict": "scan-read",
                "why": ("书签标题只有页码，不能当章名：先出对照图再看，预计 %d token" % cost) if numeric
                       else ("扫描件且没有书签：先出对照图再看，预计 %d token" % cost),
                "costTokens": cost, "do": "加 --heads 再跑一次"}
    return {"verdict": "ask-user",
            "why": "自动判定没有把握（证据=%s），再猜就是编章名" % result.get("source"),
            "costTokens": 0, "do": "请用户确认章界，或同意走整本上传"}


def print_text(result):
    print("%s  %d 片  证据=%s  置信=%.2f  %d ms"
          % (result["book"], result["parts"], result["source"], result["confidence"], result["ms"]))
    if result.get("author"):
        print("  作者：%s%s" % (result["author"],
                             ("（来源：%s）" % result["authorSource"]) if result.get("authorSource") else ""))
    if result.get("idNote"):
        print("  id：%s（%s）" % (result["book"], result["idNote"]))
    for row in result["chapters"]:
        print("  %-4s p%03d-%03d  %s" % (row["code"], row["from"], row["to"], row["label"]))
    for line in result["warnings"]:
        print("  ! " + line)
    if result.get("unparsed"):
        print("  ! 没有页码、需重命名：%s" % "、".join(result["unparsed"][:5]))
    if result.get("others"):
        print("  ! 不是分片、已忽略：%s" % "、".join(result["others"][:5]))


def validate_map(parts, chapters):
    """人工/模型写的章表必须与磁盘上的片一一对应；返回问题清单（空=通过）。"""
    problems = []
    expected = {(part["from"], part["to"]) for part in parts}
    seen = set()
    for chapter in chapters if isinstance(chapters, list) else []:
        try:
            span = (int(chapter.get("from")), int(chapter.get("to")))
        except (TypeError, ValueError):
            problems.append("有行缺 from/to：%s" % json.dumps(chapter, ensure_ascii=False)[:80])
            continue
        if span not in expected:
            problems.append("磁盘上没有 p%d-%d 这一片" % span)
        if span in seen:
            problems.append("p%d-%d 重复" % span)
        seen.add(span)
        code = str(chapter.get("code") or "")
        if not re.fullmatch(r"c\d{2,3}", code):
            problems.append("p%d-%d 的章号不是 cNN：%r" % (span[0], span[1], code))
        label = str(chapter.get("label") or "").strip()
        if not label:
            problems.append("p%d-%d 缺章名" % span)
        elif re.search(r'[\\/:*?"<>|]', label):
            problems.append("p%d-%d 章名含非法字符：%s" % (span[0], span[1], label))
    missing = expected - seen
    for span in sorted(missing):
        problems.append("p%d-%d 没有对应的行" % span)
    codes = [str(row.get("code") or "") for row in chapters if isinstance(row, dict)]
    duplicated = {code for code in codes if codes.count(code) > 1}
    if duplicated:
        problems.append("章号重复：%s" % "、".join(sorted(duplicated)))
    return problems


def batch_report(library, apply_renames=False, yes=False):
    """逐本试算（--plan）或逐本执行（--run）：

    一次把整批书走完，省掉会话里「一本一问一跑」。返回每本的 verdict / 是否要
    看图 / 预计 token，以及执行后的 done / skipped / failed。
    """
    rows = pending_books(library)
    # 整本 / 合订本：不能改名，只能先拆；一律进 ask-user，并给出选项。
    rows = pending_books(library)
    # 整本：拆分会话默认只做「按章拆分」，所以它们不进自动/人工计数，单独当多选问题。
    whole_rows = pending_whole_books(library)
    # 能不能写：`分片\`、`整本\` 是指向别处的 junction 时，workspace-write 会挡住，
    # 等到 --run 改目录名才报错就太晚了。这里先探一次，写进报告。
    write_problems = preflight(library)
    books, done, skipped, failed = [], [], [], []
    counts = {"auto": 0, "scan-read": 0, "ask-user": 0}
    total_cost = 0
    started = time.perf_counter()
    tools = library / "工具"
    tools = tools if tools.is_dir() else Path(__file__).resolve().parent
    for row in rows:
        book_dir = Path(row["dir"])
        try:
            result, _ = intake(book_dir, library, "", False)
        except Exception as error:  # noqa: BLE001 - 一本坏书不能拖垮整批
            failed.append({"book": row["book"], "why": str(error)})
            continue
        step = decide_next(result)
        counts[step["verdict"]] = counts.get(step["verdict"], 0) + 1
        total_cost += step["costTokens"]
        entry = {"book": result["book"], "parts": result["parts"],
                 "source": result["source"], "confidence": result["confidence"],
                 "verdict": step["verdict"], "cost": step["costTokens"],
                 "needs": {"auto": "自动", "scan-read": "看图", "ask-user": "人工"}.get(step["verdict"], "?"),
                 "warnings": result["warnings"][:2]}
        books.append(entry)
        if not apply_renames or step["verdict"] != "auto":
            if apply_renames and step["verdict"] != "auto":
                skipped.append({"book": entry["book"], "why": step["verdict"], "do": step["do"]})
            continue
        # 目录名还是「书名 (作者) (站点)」这种长名时，先改成书 id：rename_chapters.py
        # 要求目录名 == 书 id，否则整批都会卡在「不属于这本书」。
        if book_dir.name != result["book"]:
            target_dir = book_dir.parent / result["book"]
            if target_dir.exists():
                failed.append({"book": entry["book"], "why": "目标目录已存在：%s" % target_dir})
                continue
            try:
                os.rename(book_dir, target_dir)
                book_dir = target_dir
            except OSError as error:
                failed.append({"book": entry["book"], "why": "改目录名失败：%s" % error})
                continue
        table, problem = write_table(library, result["book"], result["chapters"], True,
                                     title=result.get("title", ""), author=result.get("author", ""))
        if table is None:
            failed.append({"book": entry["book"], "why": problem})
            continue
        code, output = run_rename(tools, book_dir, table, yes)
        if code != 0:
            failed.append({"book": entry["book"], "why": "改名校验没通过（exit %d）：%s"
                                                    % (code, output[-200:])})
            continue
        done.append({"book": entry["book"], "table": str(table),
                     "renamed": len(result["chapters"]), "dryRun": not yes})
    return {"library": str(library), "pending": len(rows) + len(whole_rows), "books": books,
            "fragments": len(rows), "wholeCandidates": whole_rows,
            "auto": counts.get("auto", 0), "watch": counts.get("scan-read", 0),
            "manual": counts.get("ask-user", 0), "costTokens": total_cost,
            "wholeCostTokens": sum(int(item.get("costTokens") or 0) for item in whole_rows),
            "done": done, "skipped": skipped, "failed": failed,
            "writeProblems": write_problems,
            "seconds": round(time.perf_counter() - started, 1)}


def print_batch(report, apply_renames):
    print("待整理 %d 本（分片 %d / 整本 %d）：自动 %d / 看图 %d / 人工 %d，预计 %d token（%s s）"
          % (report["pending"], report.get("fragments", 0), len(report.get("wholeCandidates") or []),
             report["auto"], report["watch"], report["manual"],
             report["costTokens"], report["seconds"]))
    print_whole_candidates(report.get("wholeCandidates") or [])
    for problem in report.get("writeProblems") or []:
        print("  ! 写不进 %s：%s" % (problem["dir"], problem["error"][:60]))
    if report.get("writeProblems"):
        print("  ! 先解决写权限（沙箱/junction/ACL），否则 --run 会在改目录名那一步失败")
    for book in report["books"]:
        print("  %-8s %-28s %2d 片  %-7s 置信 %.2f  %s"
              % (book["needs"], book["book"][:28], book["parts"], book["source"],
                 book["confidence"], (book["warnings"][0][:40] if book["warnings"] else "")))
        question = book.get("question")
        if isinstance(question, dict):
            print("      ? %s" % question.get("text", ""))
            for option in question.get("options") or []:
                print("        - %s" % option.get("label", ""))
    if not apply_renames:
        print("这是试算；确认后加 --run --yes 一次做完（自动项直接写章表+改名，人工项跳过）。")
        return
    print("已完成 %d 本，跳过 %d 本，失败 %d 本"
          % (len(report["done"]), len(report["skipped"]), len(report["failed"])))
    for item in report["skipped"]:
        print("  跳过 %s：%s" % (item["book"], item["do"]))
    for item in report["failed"]:
        print("  失败 %s：%s" % (item["book"], item["why"]))


def main(argv=None):
    parser = argparse.ArgumentParser(description="一本书的章表判定（读目录 + 对片起点）")
    parser.add_argument("book", nargs="?", default="", help="分片书目录（省略时配合 --pending）")
    parser.add_argument("--library", default="", help="库根；缺省取书目录的上两级")
    parser.add_argument("--whole", default="", help="整本 PDF；缺省自动找")
    parser.add_argument("--pending", action="store_true", help="只列没有章表/章表过期的书")
    parser.add_argument("--plan", action="store_true", help="整批试算：每本的判定与预计花费，不改任何文件")
    parser.add_argument("--run", action="store_true", help="整批执行：自动项写章表+改名，人工项跳过")
    parser.add_argument("--json", action="store_true", help="输出 JSON（会话用）")
    parser.add_argument("--strict", action="store_true", help="没有书签对齐就算失败")
    parser.add_argument("--heads", action="store_true", help="把目录页与每片前几页拼成对照图（扫描件用）")
    parser.add_argument("--heads-window", type=int, default=HEAD_WINDOW,
                        help="每片看前几页（默认 %d：章首不一定在片首）" % HEAD_WINDOW)
    parser.add_argument("--heads-per-sheet", type=int, default=HEAD_PER_SHEET,
                        help="每张图放几片（默认 %d；片多会分多张）" % HEAD_PER_SHEET)
    parser.add_argument("--apply", action="store_true", help="写入 缓存\\章表\\章表_<id>.json")
    parser.add_argument("--rename", action="store_true", help="调用 rename_chapters.py（默认 dry-run）")
    parser.add_argument("--yes", action="store_true", help="与 --rename 同用：真的改名")
    parser.add_argument("--rename-dir", action="store_true", help="把书目录改成书 id")
    parser.add_argument("--id", default="", help="指定书 id（缺省按目录名推断）")
    parser.add_argument("--parts", choices=['renumber', 'keep'], default='renumber',
                        help='遇到「第X部分」片：renumber=按缺号补成第X章（默认），keep=保留原样')
    parser.add_argument("--with-author", action="store_true",
                        help="把作者并进书 id（同名书会自动这么做）")
    parser.add_argument("--author", default="", help="直接指定作者（缺省看目录名，再看封面）")
    parser.add_argument("--force", action="store_true", help="覆盖已有章表")
    parser.add_argument("--map", dest="map_file", default="",
                        help="人工/模型确认过的章表：校验后与自动结果走同一条写完+改名路径")
    parser.add_argument("--probe-pages", default="",
                        help="把这几页渲染成单页大图（定卷分界用）：386,1000,1400")
    parser.add_argument("--split-volumes", action="store_true",
                        help="按卷切开这本整本 PDF（产物落到 整本\\，并写一条「已拆」标记）")
    parser.add_argument("--breaks", default="",
                        help="各卷起始页（第 2..N 卷）：386,1000,1400")
    parser.add_argument("--mark-split", action="store_true",
                        help="只标记「这本整本已拆过」（手工拆的、卷名不合规时用），不切文件")
    parser.add_argument("--probe-dpi", type=int, default=PROBE_DPI,
                        help="探页图的 dpi（默认 %d；页眉太小就调大）" % PROBE_DPI)
    parser.add_argument("--split-chapters", action="store_true",
                        help="按章切开这本整本 PDF：分片\\<书 id>\\ 里写出 cNN+p起-止，并写清单与章表")
    parser.add_argument("--from-outline", action="store_true",
                        help="与 --split-chapters 同用：直接从书签里的「第X章」取章界（零图）")
    parser.add_argument("--allow-omnibus", action="store_true",
                        help="允许对合订本按章拆（默认拒绝：拆分会话只按章拆，合订本先拆卷）")
    parser.add_argument("--book-id", default="", help="拆章时用的书 id（缺省取文件名）")
    parser.add_argument("--decline-whole", action="store_true",
                        help="把整本标成「不从这里拆」：以后 --pending 不再问")
    parser.add_argument("--books", default="",
                        help="与 --decline-whole 同用：书名关键词，分号分隔")
    parser.add_argument("--doctor", action="store_true",
                        help="环境预检：PyMuPDF / pypdf / Pillow / pdftocairo 齐不齐")
    parser.add_argument("--probe-sheet", action="store_true",
                        help="与 --probe-pages 同用：把这几页拼成一张对照图（找目录/章界，省往返）")
    parser.add_argument("--trash-whole", action="store_true",
                        help="把整本 PDF 移进 回收站\\（拆分面板同款，可在回收站还原）")
    args = parser.parse_args(argv)

    if args.doctor:
        doctor_library = Path(os.path.abspath(args.library)) if args.library else None
        report = doctor(doctor_library)
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=1))
        else:
            for row in report["rows"]:
                line = "%-4s %-18s %s" % ("OK" if row["ok"] else "MISS", row["item"], row["detail"])
                if row.get("error"):
                    line += "  不可写：%s" % row["error"]
                print(line)
            print("环境就绪：可以开始。" if report["ok"]
                  else "环境不齐：先补上面标 MISS 的；写权限那条若指向书库工作区之外，"
                       "请把真实目录放回书库工作区，或由用户调整该会话权限，不要新建工作区。")
        return 0 if report["ok"] else 2

    if args.plan or args.run:
        library = Path(os.path.abspath(args.library)) if args.library else Path.cwd()
        report = batch_report(library, apply_renames=args.run, yes=args.yes)
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=1))
        else:
            print_batch(report, args.run)
        return 0
    if args.pending:
        library = Path(os.path.abspath(args.library)) if args.library else Path.cwd()
        rows = pending_books(library)
        # 整本：拆分会话默认只按章拆，所以合订本不在这里处理，只做提示。
        cands = pending_whole_books(library)
        if args.json:
            print(json.dumps({"library": str(library), "pending": rows,
                              "wholeCandidates": cands}, ensure_ascii=False))
        else:
            print("待整理 %d 本（分片 %d / 整本 %d）（库：%s）"
                  % (len(rows) + len(cands), len(rows), len(cands), library))
            for row in rows:
                print("  %-12s %3d 片  %s  %s" % (row["book"], row["parts"], row["reason"], row["dir"]))
            print_whole_candidates(cands)
            if not rows and not cands:
                print("下一步：库里没有要整理的书，直接收尾。")
            elif not cands:
                print("下一步：按数量问用户要不要全部处理，再 --plan。")
        return 0

    # 整本：没勾的整本打「不从这里拆」标记，以后不再问。
    if args.decline_whole:
        library = Path(os.path.abspath(args.library)) if args.library else Path.cwd()
        keys = [piece.strip() for piece in re.split(r"[;；,，]", args.books or "") if piece.strip()]
        if not keys:
            parser.error("--decline-whole 要 --books \"书名1;书名2\"")
        report = decline_wholes(library, keys)
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=1))
        else:
            for row in report["rows"]:
                if row["ok"]:
                    print("已标「不从这里拆」：%s" % row["book"])
                else:
                    print("! %s：%s%s" % (row["key"], row["why"],
                                         ("（%s）" % "、".join(row["matched"])) if row.get("matched") else ""))
        return 0 if report["ok"] else 2

    # 整本：探页 / 拆卷 / 按章拆。位置参数这时是一个 PDF，不是书目录。
    if args.probe_pages or args.split_volumes or args.mark_split or args.split_chapters or args.trash_whole:
        target = Path(os.path.abspath(args.book))
        if not target.is_file():
            parser.error("--probe-pages / --split-volumes / --mark-split / --split-chapters "
                         "要给一个整本 PDF 的路径")
        # 整本 PDF 在 <库>\整本\ 下：库根是它的上两级（不是 library_of 的三级）。
        library = Path(os.path.abspath(args.library)) if args.library else target.parent.parent
        if args.trash_whole:
            report = trash_whole(target, library)
        elif args.split_chapters:
            spec = None
            if args.map_file:
                try:
                    spec = json.loads(Path(args.map_file).read_text(encoding="utf-8", errors="replace"))
                except (OSError, ValueError) as error:
                    parser.error("读不了章表：%s" % error)
            else:
                plan = outline_chapter_plan(target)
                if not plan:
                    report = {"ok": False, "source": str(target),
                              "warnings": ["书签里读不出「第X章」：写一份 map（chapters 里每段 "
                                           "from/to/code/label）再带 --map"]}
                    print(json.dumps(report, ensure_ascii=False, indent=1) if args.json
                          else "! " + report["warnings"][0])
                    return 2
                spec = {"book": args.book_id or _strip_parens(target.stem),
                        "title": _strip_parens(target.stem), "chapters": plan}
            if args.book_id:
                spec["book"] = args.book_id
            report = split_chapters(target, library, spec, apply=args.apply,
                                    force=args.force, allow_omnibus=args.allow_omnibus)
        elif args.mark_split:
            marker = _write_split_marker(library, target, [], pages=page_count(target))
            report = {"ok": True, "source": str(target), "marked": True, "marker": str(marker)}
        elif args.split_volumes:
            breaks = [piece for piece in re.split(r"[,\s]+", args.breaks or "") if piece.strip()]
            report = split_volumes(target, library, breaks, apply=args.apply)
        else:
            pages = [int(piece) for piece in re.split(r"[,\s]+", args.probe_pages) if piece.strip().isdigit()]
            if not pages:
                parser.error("--probe-pages 要页码，例如 386,1000,1400")
            try:
                if args.probe_sheet:
                    sheet_path = probe_sheet(target, pages,
                                             library / "缓存" / "_probe" / ("%s-sheet.png" % safe(target.stem)),
                                             dpi=args.probe_dpi)
                    report = {"ok": True, "source": str(target), "sheet": str(sheet_path),
                              "pages": pages}
                else:
                    report = {"ok": True, "source": str(target),
                              "pages": probe_pages(target, pages, library / "缓存" / "_probe",
                                                   dpi=args.probe_dpi)}
            except RuntimeError as error:
                report = {"ok": False, "source": str(target), "warnings": [str(error)]}
        if args.json:
            print(json.dumps(report, ensure_ascii=False, indent=1))
        elif args.trash_whole:
            if report.get("ok"):
                print("已移入回收站：%s" % report["to"])
                print("  原位置：%s（PDF 阅读 → 回收站 可还原）" % report["record"]["from"])
        elif args.split_chapters:
            if report.get("ok"):
                print("按章拆：%s → %d 段，落到 %s" % (target.name, len(report.get("chapters") or []),
                                                     report.get("dir", "")))
                for item in report.get("chapters") or []:
                    print("  %s  p%d-%d  %s  %s" % (item.get("code", "?"), item["from"], item["to"],
                                                    item.get("label", ""), item["file"]))
                written = int(report.get("written") or 0)
                print("这是试算；加 --apply 才写文件。" if not args.apply else
                      ("已写 %d 段 + 拆分清单.json + 章表" % written if written else
                       "没有新写（%d 段都已存在）" % len(report.get("parts") or [])))
                if args.apply and report.get("ok"):
                    print("整本还在：%s" % target)
                    print("  要移进回收站吗（拆分面板同款，可在回收站还原）？"
                          "要的话：同一命令加 --trash-whole")
        elif args.mark_split:
            print("已标记：%s（--pending 不再报这本）" % report.get("marker", ""))
        elif args.split_volumes:
            print("拆卷：%s → %d 卷" % (target.name, len(report.get("volumes") or [])))
            for item in report.get("volumes") or []:
                print("  第%d卷  p%d-%d  %s" % (item["n"], item["from"], item["to"], item["file"]))
            print("这是试算；加 --apply 才真写文件。" if not args.apply else
                  "已写：%s" % report.get("marker", ""))
        elif args.probe_sheet:
            print("对照图：%s" % report.get("sheet", ""))
            print("  含 %d 页：%s" % (len(report.get("pages") or []),
                                    ", ".join(str(page) for page in report.get("pages") or [])))
        else:
            for item in report.get("pages") or []:
                print("p%d  %s" % (item["page"], item["path"]))
        if not args.json:
            for line in report.get("warnings") or []:
                print("! %s" % line)
        return 0 if report.get("ok") else 2

    if not args.book:
        parser.error("需要书目录，或 --pending")

    book_dir = Path(os.path.abspath(args.book))
    if not book_dir.is_dir():
        print("不是目录：%s" % book_dir, file=sys.stderr)
        return 3
    library = library_of(book_dir, args.library)
    parts, _, _ = scan_parts(book_dir)

    if args.map_file:
        spec_path = Path(args.map_file)
        try:
            spec = json.loads(spec_path.read_text(encoding="utf-8", errors="replace"))
        except (OSError, ValueError) as error:
            print("读不了章表：%s（%s）" % (spec_path, error), file=sys.stderr)
            return 3
        chapters = spec.get("chapters") if isinstance(spec, dict) else None
        chapters = chapters if isinstance(chapters, list) else []
        # A map written from a scan must keep the original chapter caption,
        # including its ordinal (`第一章 概率空间...`). Normalize that caption
        # through the same helper as bookmark titles so its `_` form matches
        # every existing chapter table and file name.
        chapters = [
            {**row, "label": chapter_label(row.get("label"))}
            if isinstance(row, dict) and isinstance(row.get("label"), str) else row
            for row in chapters
        ]
        book_id = clean_book_id(spec.get("book") or book_dir.name)
        # 扫描件是模型看封面读出来的：map 里带了作者就收下。
        map_author = str(spec.get("author") or args.author or "").strip()
        map_title = str(spec.get("title") or "").strip()
        problems = validate_map(parts, chapters)
        result = {"book": book_id,
                  "title": map_title or split_title_author(book_dir.name)[0],
                  "author": map_author,
                  "authorSource": ("章表" if spec.get("author") else ("指定" if args.author else "")),
                  "dir": str(book_dir), "parts": len(parts), "source": "map",
                  "confidence": 1.0 if not problems else 0.5,
                  "chapters": [{"from": row.get("from"), "to": row.get("to"),
                                "code": row.get("code"), "label": row.get("label")}
                               for row in chapters if isinstance(row, dict)],
                  "warnings": problems, "ok": not problems, "ms": 0}
    else:
        result, code = intake(book_dir, library, args.whole, args.strict,
                          with_author=args.with_author, given_id=args.id,
                          given_author=args.author, parts_mode=args.parts)

    if args.heads:
        if Image is None:
            result["warnings"].append("没装 Pillow，做不了对照图")
            result["ok"] = False
        elif not parts:
            result["warnings"].append("没有带页码范围的片，做不了对照图")
            result["ok"] = False
        else:
            out_dir = library / "缓存" / "_heads"
            try:
                toc_path, toc_pages = build_toc_sheet(
                    book_dir, parts, out_dir / ("%s-toc.png" % result["book"]))
                sheets = build_strip_sheets(book_dir, parts, out_dir, result["book"],
                                            per_sheet=args.heads_per_sheet,
                                            window=args.heads_window)
                # 片 ↔ 页范围单独落一份：模型不用再从文件名里猜编号，也不必读源码。
                index_path = out_dir / ("%s.json" % result["book"])
                index_path.write_text(json.dumps({
                    "book": result["book"],
                    "toc": str(toc_path),
                    "window": args.heads_window,
                    "parts": [{"from": part["from"], "to": part["to"], "file": part["file"]}
                              for part in parts],
                    "sheets": [{"path": sheet["path"], "parts": sheet["parts"]} for sheet in sheets],
                }, ensure_ascii=False, indent=1), encoding="utf-8")
                result["heads"] = {"toc": str(toc_path), "tocPages": toc_pages,
                                   "window": args.heads_window, "sheets": sheets,
                                   "index": str(index_path)}
                missing = [item for sheet in sheets for item in sheet["missing"]]
                if missing:
                    result["warnings"].append("对照图里没取到图的格子：%s"
                                              % "、".join(missing[:6]))
            except Exception as error:  # noqa: BLE001 - Pillow/磁盘问题都只影响对照图
                result["warnings"].append("对照图生成失败：%s" % error)
                result["ok"] = False

    if args.rename_dir and book_dir.name != result["book"]:
        target = book_dir.parent / result["book"]
        if target.exists():
            result["warnings"].append("目标目录已存在：%s" % target)
            result["ok"] = False
        else:
            try:
                os.rename(book_dir, target)
                book_dir = target
                result["dir"] = str(target)
                result["renamedDir"] = True
            except OSError as error:
                result["warnings"].append("改目录名失败：%s" % error)
                result["ok"] = False

    if args.apply and result["ok"]:
        target, problem = write_table(library, result["book"], result["chapters"], True,
                                      title=result.get("title", ""),
                                      author=result.get("author", ""))
        if target is not None:
            result["table"] = str(target)
        if problem:
            result["warnings"].append(problem)
            result["ok"] = False

    if args.rename and result.get("table"):
        tools = book_dir.parent.parent / "工具"
        tools = tools if tools.is_dir() else Path(__file__).resolve().parent
        code, output = run_rename(tools, book_dir, result["table"], args.yes)
        result["rename"] = {"code": code, "dryRun": not args.yes, "output": output[-1500:]}
        if code != 0:
            result["ok"] = False

    if args.json:
        result["next"] = decide_next(result)
        print(json.dumps(result, ensure_ascii=False, indent=1))
    else:
        result["next"] = decide_next(result)
        print_text(result)
        if result.get("table"):
            print("章表：%s" % result["table"])
        if result.get("heads"):
            print("目录对照：%s" % result["heads"]["toc"])
            print("页范围索引：%s" % result["heads"]["index"])
            for sheet in result["heads"]["sheets"]:
                print("第 %d/%d 张（p%s…）%s%s"
                      % (sheet["index"], sheet["count"],
                         "、".join(str(item) for item in sheet["parts"]),
                         sheet["path"],
                         ("  缺图 %d 格" % len(sheet["missing"])) if sheet["missing"] else ""))
        step = result["next"]
        print("建议：%s%s —— %s" % (step["verdict"],
                                    ("（约 %d token）" % step["costTokens"]) if step["costTokens"] else "",
                                    step["why"]))
        print("下一步：%s" % step["do"])
        if not result["ok"]:
            print("未通过：先处理上面带 ! 的项")
    return 0 if result["ok"] else 2


if __name__ == "__main__":
    sys.exit(main())
