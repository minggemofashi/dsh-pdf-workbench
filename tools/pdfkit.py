#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
pdfkit.py —— 数学课本工作流的 PDF 处理小工具

依赖：poppler（pdftotext / pdftoppm / pdfinfo，已在 PATH）+ Pillow（校验缩略图与分带）
不联网、不写缓存目录以外的地方。页数/书签用 pypdf 或 PyMuPDF 兜底：没装 poppler 时
info / resolve / lookup 照常可用，只有 text / render / sheet / find / split 仍需 poppler。

子命令
  info    <pdf>                              报告页数、页面尺寸、文字层状况、是否扫描版
  text    <pdf> --out DIR [--pages 12-14]    逐页导出文字层 txt（定位用，非成品）
  render  <pdf> --out DIR --pages 12-14 ...  逐页渲染 PNG，可横向分带；同参数才跳过
  crop    <pdf> --page 55 --band .86-.94     局部放大：归一化条带 / 矩形 → 一张长条图
  sheet   <pdf> --out FILE --pages 1-24      缩略图拼版（扫描版快速找页码用）
  find    <pdf> 关键词 [关键词...]            在文字层里检索，返回命中页码
  verify  <文件> [--tex]                     格式自检：禁用结构 / $ 配对 / LaTeX 可编译
  build   <tex> [--out PDF]                  两遍编译 + 日志解析；失败删残片、不交付 PDF
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


# ---------------------------------------------------------------- 基础工具

# 译文 / 叠加是阅读产物，不是章节。新版本把它们写在书的 `_产出/` 里，旧库还可能
# 把 `_translated.pdf` 并列在章节目录里；任何「按章列 PDF」的地方都必须跳过，
# 否则一章的书会被数成两章、命名检查也会报一堆假问题。
DERIVED_DIR = "_产出"
DERIVED_SUFFIXES = ("_translated.pdf", "_overlay.pdf", "_overlay.pdf.bak")


def is_derived(path: Path) -> bool:
    name = path.name.lower()
    return DERIVED_DIR in path.parts or name.endswith(DERIVED_SUFFIXES) or name.startswith(".")


def die(msg, code=2):
    print(f"[pdfkit] 错误: {msg}", file=sys.stderr)
    sys.exit(code)


def need(tool):
    if shutil.which(tool) is None:
        die(f"找不到 {tool}，请确认 poppler 已加入 PATH")


def run(cmd, **kw):
    return subprocess.run(
        [str(c) for c in cmd],
        capture_output=True, text=True, encoding="utf-8", errors="replace", **kw
    )


def pdf_pages(pdf):
    # 有 poppler 用 pdfinfo；没装（Windows 上很常见）就用 pypdf / PyMuPDF 数页。
    # 以前这里直接 need("pdfinfo")，没装 poppler 的机器上 resolve/lookup/info 全废。
    if shutil.which("pdfinfo") is not None:
        r = run(["pdfinfo", pdf])
        match = re.search(r"^Pages:\s+(\d+)", r.stdout or "", re.M)
        if match:
            return int(match.group(1))
    pages = _pages_without_poppler(pdf)
    if pages is None:
        die(f"读不到页数：{pdf}（没装 poppler，pypdf/PyMuPDF 也打不开）")
    return pages


def _pages_without_poppler(pdf):
    """pypdf 优先（DSH 自带的解释器有）、PyMuPDF 兜底（本机 python3.10 有）。"""
    try:
        from pypdf import PdfReader
        return len(PdfReader(str(pdf)).pages)
    except Exception:
        pass
    try:
        import fitz
        with fitz.open(str(pdf)) as doc:
            return int(doc.page_count)
    except Exception:
        return None


def parse_pages(spec, total):
    """'12-14,20' -> [12,13,14,20]；空 -> 全部"""
    if not spec or not spec.strip():
        return list(range(1, total + 1))
    out = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        m = re.fullmatch(r"(\d+)\s*-\s*(\d*)", part)
        if m:
            a = int(m.group(1))
            b = int(m.group(2)) if m.group(2) else total
            if b < a:
                die(f"页码范围倒序: {part}")
            out.extend(range(a, b + 1))
        elif part.isdigit():
            out.append(int(part))
        else:
            die(f"看不懂的页码片段: {part!r}")
    pages = [p for p in dict.fromkeys(out) if 1 <= p <= total]
    if not pages:
        die(f"页码范围 {spec!r} 在 1-{total} 内没有任何有效页")
    return pages


def have(tool):
    return shutil.which(tool) is not None


def _fitz():
    """PyMuPDF，插件「阅读工具包」里就有；本机没装返回 None。"""
    try:
        import fitz
        return fitz
    except Exception:
        return None


def render_page_image(pdf, page, dpi, out_path):
    """把一页渲成 PNG：有 poppler 用 pdftoppm，没有就用 PyMuPDF。

    插件能替用户装的只有「便携 CPython + PyMuPDF + Pillow」，不含 poppler；
    这层兜底让 crop / render / sheet 在只装了插件的机器上也能跑。
    """
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if have("pdftoppm"):
        prefix = out_path.with_suffix("")
        r = run(["pdftoppm", "-r", str(dpi), "-f", page, "-l", page,
                 "-png", "-singlefile", pdf, prefix])
        produced = prefix.with_suffix(".png")
        if r.returncode == 0 and produced.exists():
            if produced != out_path:
                shutil.move(str(produced), str(out_path))
            return
        # poppler 可能装了但这一页失败：继续走 PyMuPDF 再试一次。
    fitz = _fitz()
    if fitz is None:
        die("既没有 pdftoppm 也没有 PyMuPDF。装 poppler，或在插件 设置 → 环境 →「安装阅读工具包」里装 PyMuPDF。", 3)
    with fitz.open(str(pdf)) as doc:
        if page < 1 or page > doc.page_count:
            die(f"第 {page} 页超出这份 PDF 的 1-{doc.page_count} 页")
        pix = doc[page - 1].get_pixmap(matrix=fitz.Matrix(dpi / 72.0, dpi / 72.0), alpha=False)
        pix.save(str(out_path))


def _text_with_fitz(pdf):
    """整本文字层，页与页之间用 \\f 隔开；PyMuPDF 不可用返回 None。"""
    fitz = _fitz()
    if fitz is None:
        return None
    try:
        parts = []
        with fitz.open(str(pdf)) as doc:
            for page in doc:
                parts.append(page.get_text("text"))
        return "\f".join(parts) + "\f"
    except Exception:
        return None


def whole_text(pdf):
    """整本文字层，按 \\f 切页。无文字层时返回 ['', '', ...]"""
    if have("pdftotext"):
        out = scratch("text") / "all.txt"
        run(["pdftotext", "-layout", "-enc", "UTF-8", pdf, out])
        raw = out.read_text(encoding="utf-8", errors="replace") if out.exists() else ""
    else:
        raw = _text_with_fitz(pdf)
        if raw is None:
            die("既没有 pdftotext 也没有 PyMuPDF。装 poppler，或在插件 设置 → 环境 →「安装阅读工具包」里装 PyMuPDF。", 3)
    chunks = raw.split("\f")
    while chunks and not chunks[-1].strip():
        chunks.pop()
    return chunks


def nospace_len(s):
    return len(re.sub(r"\s+", "", s or ""))


def read_text_any(path):
    """容忍 UTF-8 / UTF-8-BOM / UTF-16(带 BOM) / GB18030 —— Windows 上重定向出来的文件常是 UTF-16"""
    raw = Path(path).read_bytes()
    if raw.startswith(b"\xff\xfe") or raw.startswith(b"\xfe\xff"):
        return raw.decode("utf-16", errors="replace")
    if raw.startswith(b"\xef\xbb\xbf"):
        return raw.decode("utf-8-sig", errors="replace")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("gb18030", errors="replace")


# 临时产物一律落在工作区内的缓存目录（沙箱下系统 %TEMP% 的清理会被拒绝），
# 按进程号隔离，多个窗口并发跑同一个 PDF 也不会互相覆盖。
CACHE_ROOT = Path(__file__).resolve().parent.parent / "缓存"
SCRATCH = CACHE_ROOT / "_scratch"
INDEX_DIR = CACHE_ROOT / "_idx"


def scratch(*parts):
    d = SCRATCH.joinpath(f"run{os.getpid()}", *parts)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _path_fingerprint(pdf):
    try:
        real = str(Path(pdf).resolve())
    except OSError:
        real = str(Path(pdf).absolute())
    return hashlib.sha1(real.encode("utf-8")).hexdigest()[:8]


def default_out(pdf, kind):
    """缓存按『书名词干+源文件路径指纹/用途』分目录。

    以前只按词干分：两个会话都写 `handout.pdf` 时，第二个会直接读到第一个的页图
    （渲染和文字层都中过这一枪）。加上路径指纹后，同名不同文件永不共享目录。
    """
    stem = re.sub(r'[<>:"/\\|?*]', "_", Path(pdf).stem).strip() or "book"
    d = CACHE_ROOT / f"{stem}-{_path_fingerprint(pdf)}" / kind
    d.mkdir(parents=True, exist_ok=True)
    return d


# 缓存键：源文件的「路径+大小+修改时间」+ 本次参数。旧实现只看文件在不在，
# 于是 170dpi 的旧图会被 400dpi 的请求当成已有而跳过，同一个 PDF 改了内容也不重做。
CACHE_TAG = ".pdfkit-cache.json"
CACHE_VERSION = 2


def cache_key(pdf, **params):
    p = Path(pdf)
    try:
        st = p.stat()
        sig = f"{st.st_size}|{int(st.st_mtime)}|{p.resolve()}"
    except OSError:
        sig = "missing"
    arg = "|".join(f"{k}={v}" for k, v in sorted(params.items()) if v not in (None, ""))
    return hashlib.sha1(f"{CACHE_VERSION}|{sig}|{arg}".encode("utf-8")).hexdigest()[:16]


def load_cache(d):
    f = Path(d) / CACHE_TAG
    try:
        data = json.loads(f.read_text(encoding="utf-8"))
        if data.get("version") == CACHE_VERSION and isinstance(data.get("files"), dict):
            return data
    except Exception:
        pass
    return {"version": CACHE_VERSION, "files": {}}


def save_cache(d, data):
    f = Path(d) / CACHE_TAG
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, f)


def cache_matches(entry, key, path):
    """产物还在、且当时记下的键和本次一致，才算命中。"""
    return bool(entry) and entry.get("key") == key and Path(path).exists()


def dir_size(p):
    p = Path(p)
    if p.is_file():
        return p.stat().st_size
    return sum(f.stat().st_size for f in p.rglob("*") if f.is_file())


# ---------------------------------------------------------------- info

def cmd_info(a):
    pdf = Path(a.pdf)
    if not pdf.exists():
        die(f"文件不存在: {pdf}")
    total = pdf_pages(pdf)
    r = run(["pdfinfo", pdf]) if shutil.which("pdfinfo") is not None else None
    meta = {}
    for line in ((r.stdout if r is not None else "") or "").splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    counts = [nospace_len(c) for c in whole_text(pdf)]
    counts += [0] * (total - len(counts))
    counts = counts[:total]
    med = sorted(counts)[len(counts) // 2] if counts else 0
    withtext = sum(1 for c in counts if c >= 30)
    is_scan = withtext < total * 0.5 or med < 30
    if is_scan:
        rec = "扫描/图片版：文字层不可用于转写。用 sheet 定位页码、render 出图后逐页读图转写。"
    elif med < 400:
        rec = "疑似带 OCR 文字层：文字层可用于关键词定位（find），转写仍以页面图为准。"
    else:
        rec = "文字版：可用 text/find 快速定位并粗读；公式仍以页面图为准做结构化转写。"
    print(json.dumps({
        "pdf": str(pdf),
        "pages": total,
        "page_size": meta.get("Page size", ""),
        "producer": meta.get("Producer", ""),
        "has_text_layer": not is_scan,
        "is_scan": is_scan,
        "median_chars_per_page": med,
        "pages_with_text": withtext,
        "chars_per_page_head": counts[:12],
        "recommendation": rec,
    }, ensure_ascii=False, indent=2))


# ---------------------------------------------------------------- text

def cmd_text(a):
    pdf = Path(a.pdf)
    total = pdf_pages(pdf)
    pages = parse_pages(a.pages, total)
    outdir = Path(a.out) if a.out else default_out(pdf, "txt")
    outdir.mkdir(parents=True, exist_ok=True)
    key = cache_key(pdf)
    cache = load_cache(outdir)
    written, skipped = [], []
    # 没有 pdftotext 时整本取一次 PyMuPDF 文字层，再按页切（插件自带环境就是这种）。
    page_texts = None
    if not have("pdftotext"):
        raw = _text_with_fitz(pdf)
        if raw is None:
            die("既没有 pdftotext 也没有 PyMuPDF。装 poppler，或在插件 设置 → 环境 →「安装阅读工具包」里装 PyMuPDF。", 3)
        page_texts = raw.split("\f")
    for p in pages:
        dst = outdir / f"p{p:04d}.txt"
        if not a.force and cache_matches(cache["files"].get(dst.name), key, dst):
            skipped.append(p)
            written.append(str(dst))
            continue
        if page_texts is not None:
            text = page_texts[p - 1] if p - 1 < len(page_texts) else ""
            dst.write_text(text, encoding="utf-8")
        else:
            r = run(["pdftotext", "-layout", "-enc", "UTF-8",
                     "-f", p, "-l", p, pdf, dst])
            if r.returncode != 0 or not dst.exists():
                dst.write_text("", encoding="utf-8")
        cache["files"][dst.name] = {"key": key, "page": p}
        written.append(str(dst))
    save_cache(outdir, cache)
    print(json.dumps({"ok": True, "pages": pages, "files": written,
                      "skipped_existing": skipped, "cache_dir": str(outdir),
                      "note": "缓存键含源路径/大小/修改时间；源 PDF 换过文件会自动重导，--force 强制重导。"},
                     ensure_ascii=False, indent=2))


# ---------------------------------------------------------------- render

def cmd_render(a):
    pdf = Path(a.pdf)
    total = pdf_pages(pdf)
    pages = parse_pages(a.pages, total)
    bands = max(1, a.bands)
    overlap = min(0.3, max(0.0, a.overlap))
    out = Path(a.out) if a.out else None
    single = None
    if out is not None and out.suffix.lower() == ".png":
        if len(pages) != 1:
            die("--out 给了 .png，就只能渲一页；多页请给目录")
        if bands > 1:
            die("--out 给了单个 .png，不能同时 --bands>1")
        single = out
        outdir = out.parent
    elif out is not None:
        outdir = out
    else:
        outdir = default_out(pdf, "pages")
    outdir.mkdir(parents=True, exist_ok=True)
    key = cache_key(pdf, dpi=a.dpi, bands=bands, overlap=round(overlap, 3),
                    gray=bool(a.gray))
    cache = load_cache(outdir)

    def targets_for(p):
        if single is not None:
            return [single]
        base = outdir / f"p{p:04d}"
        if bands == 1:
            return [outdir / f"p{p:04d}.png"]
        return [outdir / f"p{p:04d}-{i + 1}.png" for i in range(bands)]

    produced, skipped, dropped = [], [], []
    for p in pages:
        tg = targets_for(p)
        if not a.force and all(cache_matches(cache["files"].get(t.name), key, t)
                               for t in tg):
            skipped.append(p)
            continue
        # 参数变了：先清掉这一页上一轮的产物，免得 band 数不同留下孤儿图被误读
        for old in outdir.glob(f"p{p:04d}*.png"):
            if old not in tg:
                old.unlink(missing_ok=True)
                cache["files"].pop(old.name, None)
                dropped.append(old.name)
        with_tmp = scratch("render")
        raw = with_tmp / f"raw_p{p:04d}"
        render_page_image(pdf, p, a.dpi, raw.with_suffix(".png"))
        if bands == 1:
            if a.gray:
                from PIL import Image
                Image.open(raw.with_suffix(".png")).convert("L").save(tg[0])
            else:
                shutil.copyfile(raw.with_suffix(".png"), tg[0])
            produced.append(str(tg[0]))
        else:
            from PIL import Image
            im = Image.open(raw.with_suffix(".png"))
            if a.gray:
                im = im.convert("L")
            w, h = im.size
            bh = -(-h // bands)
            ov = int(bh * overlap)
            for i in range(bands):
                top = max(0, i * bh - (ov if i else 0))
                bot = min(h, (i + 1) * bh + (ov if i < bands - 1 else 0))
                im.crop((0, top, w, bot)).save(tg[i])
                produced.append(str(tg[i]))
        for t in tg:
            cache["files"][t.name] = {"key": key, "page": p, "dpi": a.dpi,
                                      "bands": bands, "overlap": overlap,
                                      "gray": bool(a.gray)}
        save_cache(outdir, cache)
    print(json.dumps({
        "ok": True, "dpi": a.dpi, "bands": bands, "overlap": overlap,
        "cache_dir": str(outdir), "cache_key": key[:12],
        "produced": produced, "skipped_existing": skipped,
        "dropped_stale": dropped,
        "note": "缓存键含源路径/大小/修改时间/dpi/bands：换 dpi 或 bands 会重渲，"
                "不再拿旧图顶；强制重渲加 --force。bands>1 时按 -1/-2 顺序读图，接缝有重叠。",
    }, ensure_ascii=False, indent=2))


# ---------------------------------------------------------------- crop

def _fmt_frac(v):
    return f"{int(round(v * 1000)):04d}"


def _span(spec, what):
    """'0.86-0.94' -> (0.86, 0.94)；'0.5' -> (0.5, 0.5)；空 -> None"""
    if not spec:
        return None
    m = re.fullmatch(r"\s*(\d*\.?\d+)\s*(?:[-\u2013\u2014~]\s*(\d*\.?\d+)\s*)?", spec)
    if not m:
        die(f"看不懂的 {what} 范围: {spec!r}（写成 0.86-0.94 或 0.5，取值 0..1）")
    lo = float(m.group(1))
    hi = float(m.group(2)) if m.group(2) else lo
    lo, hi = sorted((lo, hi))
    return max(0.0, min(1.0, lo)), max(0.0, min(1.0, hi))


def crop_span(box):
    x0, y0, x1, y1 = (max(0.0, min(1.0, v)) for v in box)
    x0, x1 = sorted((x0, x1))
    y0, y1 = sorted((y0, y1))
    return x0, y0, x1, y1


def cmd_crop(a):
    """局部放大：把一页的归一化条带/矩形渲成一张图，省掉手写 PIL 裁图。"""
    pdf = Path(a.pdf)
    total = pdf_pages(pdf)
    spec = a.pages or (str(a.page) if a.page else "")
    if not spec:
        die("要指定页：--page 55（单页）或 --pages 55,57-58（多页）")
    pages = parse_pages(spec, total)
    if a.box:
        parts = [p for p in re.split(r"[, ]+", a.box.strip()) if p]
        if len(parts) != 4 or not all(re.fullmatch(r"\d*\.?\d+", p) for p in parts):
            die("--box 要四个 0..1 的数：x0,y0,x1,y1")
        x0, y0, x1, y1 = crop_span(float(v) for v in parts)
    else:
        ys = _span(a.band, "--band")
        xs = _span(a.x, "--x")
        if ys is None and xs is None:
            die("要给 --band（上下条带，最常用）或 --box（矩形）；整页请用 render")
        x0, x1 = xs or (0.0, 1.0)
        y0, y1 = ys or (0.0, 1.0)
        x0, y0, x1, y1 = crop_span((x0, y0, x1, y1))
    if x1 - x0 < 0.005 or y1 - y0 < 0.003:
        die(f"裁剪框太小或为空：x {x0:.3f}-{x1:.3f}, y {y0:.3f}-{y1:.3f}")

    out = Path(a.out) if a.out else None
    if out is not None and out.suffix.lower() == ".png" and len(pages) > 1:
        die("--out 指定了 .png 却给了多页；多页请给目录")
    if out is None:
        outdir = default_out(pdf, "crops")
    else:
        outdir = out.parent if out.suffix.lower() == ".png" else out
        outdir.mkdir(parents=True, exist_ok=True)

    files = []
    for p in pages:
        with_tmp = scratch("crop")
        raw = with_tmp / f"raw_p{p:04d}"
        render_page_image(pdf, p, a.dpi, raw.with_suffix(".png"))
        from PIL import Image
        im = Image.open(raw.with_suffix(".png"))
        if a.gray:
            im = im.convert("L")
        w, h = im.size
        px0, py0 = int(x0 * w), int(y0 * h)
        px1 = max(px0 + 4, int(x1 * w))
        py1 = max(py0 + 4, int(y1 * h))
        piece = im.crop((px0, py0, px1, py1))
        if out is not None and out.suffix.lower() == ".png":
            dst = out
        else:
            dst = outdir / (f"p{p:04d}_y{_fmt_frac(y0)}-{_fmt_frac(y1)}"
                            f"_x{_fmt_frac(x0)}-{_fmt_frac(x1)}_d{a.dpi}.png")
        dst.parent.mkdir(parents=True, exist_ok=True)
        piece.save(dst)
        files.append({"file": str(dst), "page": p,
                      "box": [round(x0, 4), round(y0, 4), round(x1, 4), round(y1, 4)],
                      "px": [piece.width, piece.height]})
    wide = [f for f in files if f["px"][0] > 1600]
    out_obj = {
        "ok": True, "dpi": a.dpi, "files": files,
        "note": "读图工具会把过宽的图缩回去（实测 4961px → 2000px），横向没收窄就等于白加 "
                "dpi；想看一处小字，用 --x 把这一行左右裁到 1600px 以内。",
    }
    if wide:
        out_obj["too_wide"] = [f["file"] for f in wide]
    print(json.dumps(out_obj, ensure_ascii=False, indent=2))


# ---------------------------------------------------------------- sheet

def cmd_sheet(a):
    from PIL import Image, ImageDraw
    try:
        from PIL import ImageFont
        font = ImageFont.load_default(size=17)
    except Exception:
        font = None
    pdf = Path(a.pdf)
    total = pdf_pages(pdf)
    pages = parse_pages(a.pages, total)
    cols = max(1, a.cols)
    thumbs = []
    td = scratch("sheet")
    for p in pages:
        raw = td / f"p{p}"
        render_page_image(pdf, p, a.dpi, raw.with_suffix(".png"))
        thumbs.append((p, Image.open(raw.with_suffix(".png")).convert("RGB").copy()))
    cw = max(im.width for _, im in thumbs)
    ch = max(im.height for _, im in thumbs)
    pad, lab = 8, 22
    rows = -(-len(thumbs) // cols)
    W = cols * (cw + pad) + pad
    H = rows * (ch + lab + pad) + pad
    sheet = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(sheet)
    for i, (p, im) in enumerate(thumbs):
        cx = pad + (i % cols) * (cw + pad)
        cy = pad + (i // cols) * (ch + lab + pad)
        d.rectangle([cx, cy, cx + cw, cy + lab], fill="#e8e8e8")
        d.text((cx + 4, cy + 3), f"p.{p}", fill="black", font=font)
        sheet.paste(im, (cx, cy + lab))
    out = Path(a.out) if a.out else default_out(pdf, "sheets")
    if out.suffix.lower() not in (".png", ".jpg", ".jpeg"):
        out.mkdir(parents=True, exist_ok=True)
        out = out / f"sheet_p{pages[0]:04d}-{pages[-1]:04d}.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out)
    print(json.dumps({
        "ok": True, "file": str(out), "pages": pages,
        "size": [W, H], "cell": [cw, ch],
        "note": "低分辨率拼版，只用于辨认页码与章节标题；公式细节务必再 render 高清图。",
    }, ensure_ascii=False, indent=2))


# ---------------------------------------------------------------- index

def index_path(pdf):
    """索引按『源文件指纹』落盘：同名不同书不会共用一张表。"""
    stem = re.sub(r'[<>:"/\\|?*]', "_", Path(pdf).stem).strip() or "book"
    return CACHE_ROOT / "_idx" / f"{stem}-{_path_fingerprint(pdf)}.json"

def read_index(pdf):
    try:
        data = json.loads(index_path(pdf).read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def cmd_index(a):
    """扫描版分片的「页 → 节/习题」索引：扫一次、写一次，后续会话 get 直接用。

    没有文字层的章，定位一题要翻整章图；索引把这次扫描的结果变成可复用的一行表。
    `offset` 同时记下「物理页 = 书页 + offset」，省掉每次重新看页眉反推。
    """
    pdf = Path(a.pdf)
    if not pdf.is_file():
        die(f"文件不存在: {pdf}")
    f = index_path(pdf)
    if a.action == "clear":
        f.unlink(missing_ok=True)
        print(json.dumps({"ok": True, "removed": str(f)}, ensure_ascii=False, indent=2))
        return
    total = pdf_pages(pdf)
    if a.action == "get":
        data = read_index(pdf)
        if data is None:
            print(json.dumps({
                "ok": True, "found": False, "pdf": str(pdf), "pages": total,
                "advice": "还没有索引：按 03 的「扫描章导航」先扫一遍，再 index set 写进来。",
            }, ensure_ascii=False, indent=2))
            return
        st = pdf.stat()
        entries = data.get("entries") if isinstance(data.get("entries"), dict) else {}
        data["found"] = True
        data["current_pages"] = total
        data["stale"] = bool(data.get("size") != st.st_size
                             or int(data.get("mtime") or 0) != int(st.st_mtime))
        data["missing_pages"] = [p for p in range(1, total + 1) if str(p) not in entries]
        data["map_text"] = "；".join(
            f"p{p} {entries[str(p)]}" for p in sorted(int(k) for k in entries if str(k).isdigit()))
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return

    data = read_index(pdf) or {"version": 1, "pdf": str(pdf), "entries": {}}
    entries = data.get("entries") if isinstance(data.get("entries"), dict) else {}
    added = 0
    for chunk in a.page_map or []:
        for part in str(chunk).split(","):
            part = part.strip()
            if not part:
                continue
            if "=" not in part:
                die(f"--page-map 要写成 页=标签：{part!r}")
            key, label = part.split("=", 1)
            key, label = key.strip(), label.strip()
            if not key.isdigit():
                die(f"--page-map 的页号必须是数字：{part!r}")
            page = int(key)
            if not 1 <= page <= total:
                die(f"--page-map 第 {page} 页超出这份 PDF 的 1-{total} 页")
            if label == "":
                die(f"--page-map 缺标签：{part!r}")
            if entries.get(str(page)) != label:
                added += 1
            entries[str(page)] = label
    st = pdf.stat()
    data.update({
        "version": 1, "pdf": str(pdf), "pages": total,
        "size": st.st_size, "mtime": int(st.st_mtime),
        "entries": entries, "updatedAt": int(time.time()),
    })
    if a.offset:
        data["offset"] = a.offset
        sign = "+" if a.offset > 0 else "-"
        data["offset_rule"] = f"物理页 = 书页 {sign} {abs(a.offset)}"
    if a.note:
        data["note"] = a.note
    INDEX_DIR.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, f)
    print(json.dumps({
        "ok": True, "file": str(f), "pages": total, "entries": len(entries),
        "changed": added, "offset": data.get("offset"),
        "missing_pages": [p for p in range(1, total + 1) if str(p) not in entries][:40],
        "note": "同一份 PDF 的索引复用一份；文件被重新切过会标 stale。",
    }, ensure_ascii=False, indent=2))


# ---------------------------------------------------------------- find

def cmd_find(a):
    pdf = Path(a.pdf)
    chunks = whole_text(pdf)
    if not any(c.strip() for c in chunks):
        die("这本 PDF 没有可用文字层（扫描版），find 无法检索；改用 sheet 缩略图定位页码。", 3)
    result = {}
    for kw in a.keywords:
        hits = []
        for i, c in enumerate(chunks, start=1):
            n = c.count(kw)
            if n:
                hits.append({"page": i, "count": n})
        result[kw] = hits
    print(json.dumps({"pdf": str(pdf), "hits": result,
                      "note": "命中来自文字层，可能有 OCR 错字导致漏检；未命中不等于没有。"},
                     ensure_ascii=False, indent=2))
    if a.context:
        print("\n--- 上下文 ---")
        for kw in a.keywords:
            for h in result[kw][:a.context]:
                c = chunks[h["page"] - 1]
                for line in c.splitlines():
                    if kw in line:
                        print(f"[p.{h['page']}] {line.strip()[:160]}")


# ---------------------------------------------------------------- verify

FORBIDDEN = [
    (r"(?<!\\)\\\[", "\\[  （行间公式必须用 $$…$$）"),
    (r"(?<!\\)\\\]", "\\]  （行间公式必须用 $$…$$）"),
    (r"(?<!\\)\\\(", "\\("),
    (r"(?<!\\)\\\)", "\\)"),
]
WARN_ENVS = ["equation", "align", "gather", "eqnarray", "displaymath", "multline", "math"]


def math_segments(text):
    """粗切 $...$ / $$...$$，跳过 \\$ 转义"""
    disp, inline = [], []
    i, n = 0, len(text)
    while i < n:
        ch = text[i]
        if ch == "\\" and i + 1 < n:
            i += 2
            continue
        if text.startswith("$$", i):
            j = text.find("$$", i + 2)
            if j == -1:
                break
            disp.append(text[i + 2:j])
            i = j + 2
            continue
        if ch == "$":
            j = i + 1
            while j < n:
                if text[j] == "\\":
                    j += 2
                    continue
                if text[j] == "$":
                    break
                j += 1
            if j >= n:
                break
            inline.append(text[i + 1:j])
            i = j + 1
            continue
        i += 1
    return disp, inline


def cmd_verify(a):
    src = Path(a.file)
    if not src.exists():
        die(f"文件不存在: {src}")
    text = read_text_any(src)
    errors, warns = [], []

    for pat, name in FORBIDDEN:
        for m in re.finditer(pat, text):
            line = text.count("\n", 0, m.start()) + 1
            errors.append(f"第 {line} 行出现禁用结构 {name}")

    for env in WARN_ENVS:
        for m in re.finditer(r"\\begin\{" + env + r"\}", text):
            line = text.count("\n", 0, m.start()) + 1
            warns.append(f"第 {line} 行 \\begin{{{env}}}：建议改写为 $$…$$（课本转写统一用 $/$$）")

    # $ 配对（跳过 \$）
    i, n, single, dbl = 0, len(text), 0, 0
    while i < n:
        if text[i] == "\\":
            i += 2
            continue
        if text.startswith("$$", i):
            dbl += 1
            i += 2
            continue
        if text[i] == "$":
            single += 1
        i += 1
    if single % 2:
        errors.append(f"$ 未配对：单个 $ 出现 {single} 次（应为偶数），行内公式缺了收尾符")
    if dbl % 2:
        errors.append(f"$$ 未配对：$$ 出现 {dbl} 次（应为偶数）")

    disp, inline = math_segments(text)
    result = {
        "file": str(src),
        "ok": not errors,
        "errors": errors,
        "warnings": warns[:20],
        "math": {"display": len(disp), "inline": len(inline)},
        "size_chars": len(text),
    }

    if a.tex and (disp or inline) and not errors:
        need("xelatex")
        body = []
        for s in disp:
            body.append("\\[\n" + s.strip() + "\n\\]")
        for s in inline:
            body.append("$" + s.strip() + "$")
        tex = ("\\documentclass[12pt]{article}\n"
               "\\usepackage{amsmath,amssymb,amsfonts,bm}\n"
               "\\usepackage{ctex}\n\\pagestyle{empty}\n"
               "\\begin{document}\n" + "\n".join(body) + "\n\\end{document}\n")
        td = scratch("texverify")
        (td / "v.tex").write_text(tex, encoding="utf-8")
        env = os.environ.copy()
        env["TEXMFVAR"] = str(td / "tv")
        env["TEXMFCACHE"] = str(td / "tv")
        # 关键：cwd 切到目录、只传相对文件名。TeX 在 Windows 上处理含中文的
        # 命令行路径会按本地代码页解码，中文路径直接编译失败。
        r = run(["xelatex", "-interaction=nonstopmode", "-halt-on-error", "v.tex"],
                cwd=td, env=env, timeout=180)
        log = td / "v.log"
        logtext = read_text_any(log) if log.exists() else ""
        lerrs = [ln for ln in logtext.splitlines() if ln.startswith("! ")]
        ctx = []
        for ln in logtext.splitlines():
            if ln.startswith("l."):
                ctx.append(ln[:160])
        result["tex_compile"] = {
            "ok": r.returncode == 0 and not lerrs,
            "errors": (lerrs[:8] if lerrs else ([f"xelatex 返回码 {r.returncode}"] if r.returncode != 0 else [])),
            "lines": ctx[:8],
            "stderr_tail": (r.stderr or "")[-400:] if r.returncode != 0 else "",
        }
        if not result["tex_compile"]["ok"]:
            result["ok"] = False

    print(json.dumps(result, ensure_ascii=False, indent=2))
    sys.exit(0 if result["ok"] else 1)


# ---------------------------------------------------------------- build

FLERR_RE = re.compile(
    r"^(?:\./)?([^:\r\n]+?\.(?:tex|sty|cls|def|cfg|clo|ldf|fd|aux)):(\d+):\s*(.+)$")
OVERFULL_RE = re.compile(
    r"^Overfull \\hbox \(([\d.]+)pt too wide\)\s*(?:in paragraph |detected )?"
    r"at lines?\s+(\d+)(?:--(\d+))?")
OVERFULL_VBOX_RE = re.compile(r"^Overfull \\vbox \(([\d.]+)pt too high\)(.*)$")
MISSING_CHAR_RE = re.compile(
    r"^Missing character: There is no (.+?) in font (.+?)!$")


def _tex_hint(message, detail):
    """把最常见的几条 TeX 报错翻译成「改哪一行、改成什么」。"""
    blob = f"{message} {detail}"
    if "Undefined control sequence" in message:
        m = re.search(r"\\[A-Za-z@]+[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]", blob)
        if m:
            return (f"控制词后面直接跟了汉字，TeX 把汉字当成命令名的一部分"
                    f"（读成了 {m.group(0)}）。中间断开即可：`\\quad{{}}课本` 或 "
                    f"`\\quad\\ 课本`；任何 `\\命令` 后紧跟汉字同理。")
        return ("常见原因是宏名拼错（如 `\\quadpi` 应为 `\\quad\\pi`），"
                "或用到了没加载的包提供的命令。")
    if ".sty" in blob and "not found" in blob:
        m = re.search(r"File `([^']+)' not found", blob)
        pkg = m.group(1).rsplit(".", 1)[0] if m else "<包名>"
        return f"缺宏包：`tlmgr install {pkg}`，装完重跑。"
    if "Missing $ inserted" in message:
        return "正文里出现了 `_ ^ & \\` 这类数学符号，包进 `$…$`。"
    if "Font" in message and ("not loadable" in message or "not found" in message):
        return "字体缺失：换系统里有的字体名，或补装 TeX Live 的 fontsrecommended。"
    if "Runaway argument" in message:
        return "花括号 / 环境不配对：多半是 `{$` 或 `}` 漏了一个。"
    if "Too many unprocessed floats" in message:
        return "浮动体太多：`\\includegraphics` 不要包 figure 环境，直接排进正文。"
    return ""


def parse_tex_log(logtext):
    """xelatex 日志 → 带行号的 errors / overfull / missing_chars。"""
    lines = logtext.splitlines()
    errors, overfull, missing = [], [], []
    underfull = 0
    i, n = 0, len(lines)
    while i < n:
        ln = lines[i]
        m = FLERR_RE.match(ln)
        if m:
            detail = []
            for k in range(i + 1, min(n, i + 10)):
                nxt = lines[k]
                if nxt.startswith("<recently read>"):
                    detail.append(nxt.strip())
                elif nxt.startswith("l."):
                    detail.append(nxt.strip())
                    if k + 1 < n and not lines[k + 1].startswith(("!", "l.")):
                        detail.append(lines[k + 1].strip()[:140])
                    break
                elif nxt.startswith("! "):
                    break
            msg = m.group(3).strip()
            joined = " ".join(detail)
            errors.append({"file": m.group(1), "line": int(m.group(2)),
                           "message": msg, "detail": joined[:300],
                           "hint": _tex_hint(msg, joined)})
            i += 1
            continue
        mo = OVERFULL_RE.match(ln)
        if mo:
            overfull.append({"type": "hbox", "line": int(mo.group(2)),
                             "lines": [int(mo.group(2)), int(mo.group(3) or mo.group(2))],
                             "amount_pt": float(mo.group(1))})
            i += 1
            continue
        mv = OVERFULL_VBOX_RE.match(ln)
        if mv:
            overfull.append({"type": "vbox", "line": None, "lines": [],
                             "amount_pt": float(mv.group(1))})
            i += 1
            continue
        mc = MISSING_CHAR_RE.match(ln)
        if mc:
            missing.append({"char": mc.group(1)[:20], "font": mc.group(2)[:40]})
            i += 1
            continue
        if ln.startswith("Underfull \\hbox"):
            underfull += 1
        i += 1
    # 没有 file:line 形态的硬错误（Emergency stop / 宏包内部崩溃）
    if not errors:
        for m in re.finditer(r"^! (.+)$", logtext, re.M):
            errors.append({"file": "", "line": None, "message": m.group(1).strip(),
                           "detail": "", "hint": _tex_hint(m.group(1), "")})
    # 不可断的盒子高过一页时，TeX 不报错，只把超出的部分裁掉：页数变少、内容没了。
    # 这条必须是硬错误，否则「编译通过 + 页数少了」会被当成内容丢失去翻别的方向。
    spilled = [o for o in overfull if o["type"] == "vbox" and o["amount_pt"] > 30]
    if spilled:
        worst = max(o["amount_pt"] for o in spilled)
        errors.append({
            "file": "", "line": None,
            "message": f"Overfull \\vbox ({worst:.1f}pt too high)：页面内容超出可排高度",
            "detail": "",
            "hint": ("超出的部分被直接裁掉了，不是「排版难看」——页数会变少，看起来正像"
                     "「内容丢了」。长题干/长补注要 breakable（04 §6 模板已带），"
                     "长表格或超长行间公式拆成两段。"),
        })
    return {"errors": errors, "overfull": overfull, "missing_chars": missing,
            "underfull": underfull}


# ---------------------------------------------------------------- build 体检

CJK_RANGE = "\u3400-\u9fff\uf900-\ufaff"
QUOTE_RE = re.compile(r"[%s]\s*\"|\"\s*[%s]" % (CJK_RANGE, CJK_RANGE))
HEADING_RE = re.compile(r"^\s*(\d{1,2}(?:\.\d{1,2})?)\s{1,4}([%s].{0,24})$" % CJK_RANGE)


def _pdf_pages_text(pdf, total):
    """逐页文字：有 pdftotext 就用 -layout（保留行结构），没有就用 PyMuPDF 整本一次。"""
    if have("pdftotext"):
        out = []
        for p in range(1, total + 1):
            r = run(["pdftotext", "-layout", "-enc", "UTF-8",
                     "-f", str(p), "-l", str(p), str(pdf), "-"])
            out.append(r.stdout or "" if r.returncode == 0 else "")
        return out
    raw = _text_with_fitz(pdf) or ""
    chunks = raw.split("\f")
    while chunks and not chunks[-1].strip():
        chunks.pop()
    return chunks


def check_quotes(text):
    """中文里的 ASCII 双引号会被 ctex 排成两个右引号；这一条只能从源码查。"""
    issues = []
    for i, line in enumerate(text.splitlines(), start=1):
        if line.strip().startswith("%"):
            continue
        if QUOTE_RE.search(line):
            issues.append({"line": i, "text": line.strip()[:80]})
    return issues


def check_squares(text, page_texts):
    """□ 的总数 = 题目数：源码数 \\begin{prf}，PDF 文字层数 □。"""
    expected = len(re.findall(r"\\begin\{prf\}", text))
    actual = 0
    for chunk in page_texts:
        actual += chunk.count("\u25a1")
    return {"expected": expected, "actual": actual, "ok": expected == actual}


def check_orphan_headings(page_texts):
    """页底孤儿标题：节标题落在页最后两三行里，标题下面几乎没有正文。

    「标题是这一页最后的文字」是硬孤儿；标题后面只剩一行正文是孤行，同样要挪。
    """
    pages = []
    for index, chunk in enumerate(page_texts):
        lines = [ln.strip() for ln in (chunk or "").splitlines() if ln.strip()]
        if len(lines) < 2:
            continue
        # 只看页尾三行：标题在最末是孤儿，倒数第二行起算孤行。
        for tail in range(1, 4):
            if len(lines) < tail:
                break
            m = HEADING_RE.match(lines[-tail])
            if m:
                pages.append({"page": index + 1, "heading": lines[-tail][:60],
                              "body_lines_below": tail - 1})
                break
    return {"ok": not pages, "pages": pages}


def cmd_build(a):
    """一次编译体检：两遍 xelatex + 日志解析 + 四项成品检查；失败删残片。"""
    tex = Path(a.tex)
    if not tex.is_file():
        die(f"文件不存在: {tex}")
    if a.out:
        target = Path(a.out)
        if target.is_dir() or target.suffix.lower() != ".pdf":
            target = target / (tex.stem + ".pdf")
    elif a.book:
        # 书库根 = 工具\ 的上一级；产物目录与 04 §2 一致。
        code = a.chapter or ""
        if re.fullmatch(r"\d+", code):
            code = f"c{int(code):02d}"
        target = CACHE_ROOT.parent / "产物" / a.book / code / f"{tex.stem}.pdf"
    else:
        target = tex.with_name(tex.stem + ".pdf")
    workdir = tex.parent.resolve()
    out = {"ok": False, "deliverable": False, "tex": str(tex), "pdf": None,
           "pages": None, "runs": 0, "engine": "xelatex", "errors": [],
           "overfull": [], "missing_chars": [], "underfull": 0, "log": None}
    if shutil.which("xelatex") is None:
        out["reason"] = "本机没有 xelatex：按 04 §8 换 Typst，不要偷偷换引擎。"
        print(json.dumps(out, ensure_ascii=False, indent=2))
        sys.exit(2)

    # 用 ASCII 临时名编译：文件名带中文/空格在本机可以，但老发行版按本地代码页
    # 解码中文命令行路径会直接失败。副本与源文件逐字节相同，行号一一对应。
    tag = f"__pdfkit_build_{os.getpid()}"
    tag_tex = workdir / f"{tag}.tex"
    tag_log = workdir / f"{tag}.log"
    aux_dir = (Path(a.aux_dir) if a.aux_dir else
               CACHE_ROOT / "pdfbuild" / re.sub(r'[<>:"/\\|?*]', "_", tex.stem))
    out["aux_dir"] = str(aux_dir)
    shutil.copyfile(tex, tag_tex)
    src_text = read_text_any(tex)
    started = time.time()
    errors = []
    try:
        for run_no in range(1, max(1, a.runs) + 1):
            try:
                r = run(["xelatex", "-interaction=nonstopmode", "-halt-on-error",
                         "-file-line-error", f"{tag}.tex"], cwd=workdir,
                        timeout=a.timeout)
            except subprocess.TimeoutExpired:
                errors = [{"file": tex.name, "line": None,
                           "message": f"xelatex 超过 {a.timeout}s 没结束", "detail": "",
                           "hint": "多半是宏递归死循环，或字体加载卡住。"}]
                break
            out["runs"] = run_no
            logtext = read_text_any(tag_log) if tag_log.exists() else ""
            parsed = parse_tex_log(logtext)
            errors = parsed["errors"]
            for e in errors:      # 临时 ASCII 名字要换回用户那边的真名
                if str(e.get("file", "")).endswith(f"{tag}.tex"):
                    e["file"] = tex.name
            out["overfull"] = parsed["overfull"][:20]
            out["missing_chars"] = parsed["missing_chars"][:10]
            out["underfull"] = parsed["underfull"]
            if errors:
                break
            if r.returncode != 0:
                errors = [{"file": tex.name, "line": None,
                           "message": f"xelatex 返回码 {r.returncode}，日志里却没有 ! 行",
                           "detail": (r.stderr or "")[-300:],
                           "hint": "看 log 末尾 Transcript 附近。"}]
                break
        build_pdf = workdir / f"{tag}.pdf"
        if not errors and not build_pdf.exists():
            errors = [{"file": tex.name, "line": None,
                       "message": "xelatex 返回 0，却没有生成 PDF",
                       "detail": "", "hint": "看 log 末尾有没有 No pages of output."}]
        if not errors and build_pdf.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(build_pdf), str(target))
            out.update({"ok": True, "pdf": str(target), "pages": pdf_pages(target)})
        elif build_pdf.exists():
            # -halt-on-error 只是让 TeX 停下，已经排出的页照样被写成 PDF——正是
            # 「10 页的残缺样本」。必须删掉，否则会被当成「内容丢了」的成品去查。
            build_pdf.unlink()
            out["partial_pdf_deleted"] = True
        out["errors"] = errors
        if out["ok"]:
            blockers = []
            page_texts = _pdf_pages_text(target, out["pages"] or 0)
            quotes = check_quotes(src_text)
            if quotes:
                lines = "、".join(str(q["line"]) for q in quotes[:5])
                blockers.append(f"{len(quotes)} 处中文里的 ASCII 双引号（第 {lines} 行）→ 改成「“…”」")
            squares = check_squares(src_text, page_texts)
            if not squares["ok"]:
                blockers.append(f"□ 数 {squares['actual']} ≠ \\begin{{prf}} 数 "
                                f"{squares['expected']}（一题一个 prf）")
            orphan = check_orphan_headings(page_texts)
            if not orphan["ok"]:
                worst = orphan["pages"][0]
                pages = "、".join(str(x["page"]) for x in orphan["pages"])
                tail = ("标题是这一页最后的文字" if worst["body_lines_below"] == 0
                        else f"标题下面只剩 {worst['body_lines_below']} 行正文")
                blockers.append(f"页底孤儿标题：第 {pages} 页（{tail}）")
            big_overfull = [o for o in out["overfull"] if o["amount_pt"] >= 1]
            if big_overfull:
                worst = max(o["amount_pt"] for o in big_overfull)
                blockers.append(f"{len(big_overfull)} 处 Overfull（最大 {worst:.1f}pt）：调断行或 aligned")
            out["checks"] = {
                "quotes": {"ok": not quotes, "count": len(quotes), "issues": quotes[:10]},
                "squares": squares,
                "orphan_headings": orphan,
                "pages": {"ok": 3 <= (out["pages"] or 0) <= 12, "count": out["pages"]},
                "overfull": {"ok": not big_overfull, "count": len(big_overfull)},
            }
            out["deliverable"] = not blockers
            out["blockers"] = blockers
        if not out["ok"]:
            if target.exists():
                out["stale_pdf"] = str(target)
                out["note"] = ("编译失败。上面这个旧文件是上一次生成的，不是本次结果，"
                               "别拿它比对页数；先把报错改掉。")
            else:
                out["note"] = "编译失败，没有生成 PDF。先改 errors 里的行，不要去看图。"
    finally:
        # aux / log / xdv 一律收进缓存构建目录：产物目录只留 tex / pdf / md，
        # 而 tex 与它的 \includegraphics 相对路径仍在原地（cwd 不动）。
        try:
            aux_dir.mkdir(parents=True, exist_ok=True)
        except OSError:
            aux_dir = workdir
        for ext in (".aux", ".log", ".out", ".toc", ".fls", ".xdv", ".lof", ".lot"):
            src = workdir / f"{tag}{ext}"
            if not src.exists():
                continue
            try:
                shutil.move(str(src), str(aux_dir / f"{tex.stem}{ext}"))
            except OSError:
                pass
        kept = aux_dir / f"{tex.stem}.log"
        out["log"] = str(kept) if kept.exists() else None
        for f in workdir.glob(f"{tag}.*"):
            try:
                f.unlink()
            except OSError:
                pass
    out["seconds"] = round(time.time() - started, 1)
    if out["ok"] and not out.get("deliverable", False):
        out["note"] = "编译通过，但成品检查没过（见 blockers）：先改这些，别急着看图。"
    elif out["ok"] and out["overfull"]:
        out["note"] = (f"编译通过，但有 {len(out['overfull'])} 处 Overfull"
                       "（hbox 调断行，vbox 看是不是盒子撑破页面）：交付前处理掉。")
    elif out["ok"]:
        out["note"] = "编译通过，成品检查也过了。"
    print(json.dumps(out, ensure_ascii=False, indent=2))
    sys.exit(0 if out["ok"] else 1)


# ---------------------------------------------------------------- prune

def cmd_prune(a):
    import time
    if not CACHE_ROOT.exists():
        print(json.dumps({"ok": True, "removed": [], "freed_bytes": 0,
                          "remaining_bytes": 0, "note": "缓存目录还不存在"},
                         ensure_ascii=False, indent=2))
        return
    now = time.time()
    entries = [p for p in CACHE_ROOT.iterdir() if p.name != "api_files.json"]
    if a.all:
        targets = entries
    elif a.days > 0:
        cutoff = now - a.days * 86400
        targets = [p for p in entries if p.stat().st_mtime < cutoff]
    else:
        targets = []
    freed = sum(dir_size(p) for p in targets)
    removed = []
    for p in targets:
        try:
            if p.is_dir():
                shutil.rmtree(p, ignore_errors=True)
            else:
                p.unlink(missing_ok=True)
            removed.append(p.name)
        except Exception:
            pass
    remaining = sum(dir_size(p) for p in CACHE_ROOT.iterdir() if p.name != "api_files.json")
    print(json.dumps({
        "ok": True,
        "removed": removed,
        "freed_mb": round(freed / 1048576, 2),
        "remaining_mb": round(remaining / 1048576, 2),
        "note": "days=0 只统计不删；--all 全清；缓存内容都是可重建的渲染图。",
    }, ensure_ascii=False, indent=2))


# ---------------------------------------------------------------- split

BOOK_DIR = Path(__file__).resolve().parent.parent / "分片"


def split_ranges(spec, total):
    """'1-36,37-80' -> [(1,36),(37,80)]"""
    out = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        m = re.fullmatch(r"(\d+)\s*-\s*(\d+)", part)
        if m:
            a, b = int(m.group(1)), int(m.group(2))
        elif part.isdigit():
            a = b = int(part)
        else:
            die(f"看不懂的页范围: {part!r}")
        if not (1 <= a <= b <= total):
            die(f"页范围 {part} 超出本书 1-{total} 页")
        out.append((a, b))
    if not out:
        die("没有有效的页范围")
    return out


def cmd_split(a):
    """按页范围切成一章一个文件，命名 <前缀>_cNN_p起-止[_章名].pdf。
    产物落到 分片/<书名>/；已存在则跳过（加 --force 覆盖）。"""
    need("pdftocairo")
    pdf = Path(a.pdf)
    total = pdf_pages(pdf)
    groups = split_ranges(a.ranges, total)
    if a.titles:
        titles = [t.strip() for t in a.titles.split(",")]
        if len(titles) != len(groups):
            die(f"--titles 给了 {len(titles)} 个，页范围却有 {len(groups)} 个")
    else:
        titles = [""] * len(groups)

    outdir = Path(a.out) if a.out else (BOOK_DIR / re.sub(r'[<>:"/\\|?*]', "_", pdf.stem))
    outdir.mkdir(parents=True, exist_ok=True)
    prefix = a.prefix or pdf.stem
    made = []
    for i, ((s, e), title) in enumerate(zip(groups, titles), 1):
        name = f"{prefix}_c{i:02d}_p{s}-{e}" + (f"_{title}" if title else "") + ".pdf"
        dst = outdir / name
        if dst.exists() and not a.force:
            made.append({"file": str(dst), "from": s, "to": e, "skipped": "已存在"})
            continue
        # pdftocairo 在 Windows 上无法接受「含中文的绝对输出路径」：
        # 切到目标目录 + 纯 ASCII 相对文件名就正常，最后再用 Python 改名成中文。
        tmpname = f"__part{i:03d}.pdf"
        tmp = outdir / tmpname
        r = run(["pdftocairo", "-pdf", "-f", s, "-l", e, pdf, tmpname], cwd=outdir)
        if r.returncode != 0 or not tmp.exists():
            die(f"第 {i} 段 ({s}-{e}) 拆分失败: {(r.stderr or '')[:300]}")
        os.replace(tmp, dst)
        made.append({"file": str(dst), "from": s, "to": e,
                     "pages": pdf_pages(dst), "expect": e - s + 1})
    bad = [m for m in made if m.get("pages") and m["pages"] != m["expect"]]
    print(json.dumps({
        "ok": not bad, "source": str(pdf), "total_pages": total,
        "outdir": str(outdir), "chunks": made,
        "note": "命名已带页码，resolve 可直接用；页数与预期不符的会列在上面。",
    }, ensure_ascii=False, indent=2))
    if bad:
        sys.exit(1)


# ---------------------------------------------------------------- resolve

RANGE_RE = re.compile(r"(?:^|[_\-\s（(]|(?<=p))(\d+)\s*[-\u2013\u2014~]\s*(\d+)(?!\d)")


def cmd_resolve(a):
    """把「书第 N 页」解析成「哪个分片文件 + 片内第几页」。
    页码范围从文件名里的 _A-B 推断（A 为 0 视为 0 基，即从第 1 页算起）。"""
    d = Path(a.dir)
    if not d.is_dir():
        die(f"不是目录: {d}")
    pdfs = sorted(p for p in d.rglob("*.pdf") if p.is_file() and not is_derived(p))
    if not pdfs:
        die(f"目录里没有 PDF: {d}")

    items = []
    for f in pdfs:
        m = RANGE_RE.search(f.stem)
        try:
            npages = pdf_pages(f)
        except SystemExit:
            npages = None
        if m:
            s, e = int(m.group(1)), int(m.group(2))
            start, end = (1, e) if s == 0 else (s, e)
            items.append({"name": f.name, "file": str(f), "from": start, "to": end,
                          "declared_pages": end - start + 1, "actual_pages": npages})
        else:
            items.append({"name": f.name, "file": str(f), "from": None, "to": None,
                          "actual_pages": npages})

    ranged = sorted([i for i in items if i["from"]], key=lambda x: x["from"])
    no_range = [i["name"] for i in items if not i["from"]]
    issues = []
    for prev, cur in zip(ranged, ranged[1:]):
        if cur["from"] > prev["to"] + 1:
            issues.append(f"缺页：{prev['to'] + 1}-{cur['from'] - 1} 无分片覆盖")
        elif cur["from"] <= prev["to"]:
            issues.append(f"重叠：{prev['name']} 与 {cur['name']}")
    for i in ranged:
        if i["actual_pages"] and i["actual_pages"] != i["declared_pages"]:
            issues.append(f"页数不符：{i['name']} 声明 {i['declared_pages']} 页 / 实际 {i['actual_pages']} 页")

    out = {"dir": str(d), "chunks": len(pdfs), "ranged": ranged,
           "no_range": no_range, "issues": issues}
    if a.page:
        hit = next((i for i in ranged if i["from"] <= a.page <= i["to"]), None)
        out["page"] = a.page
        if hit:
            local = a.page - hit["from"] + 1
            out["result"] = {"file": hit["file"], "name": hit["name"], "local_page": local,
                             "chunk_range": [hit["from"], hit["to"]]}
            if hit["actual_pages"] and not (1 <= local <= hit["actual_pages"]):
                out["warning"] = f"片内第 {local} 页超出该文件实际页数 {hit['actual_pages']}"
        else:
            out["result"] = None
            out["error"] = f"第 {a.page} 页没有被任何分片覆盖"
    print(json.dumps(out, ensure_ascii=False, indent=2))
    if out.get("error"):
        sys.exit(1)


# ---------------------------------------------------------------- lookup

BOOKS_SPLIT = Path(__file__).resolve().parent.parent / "分片"
BOOKS_FULL = Path(__file__).resolve().parent.parent / "书库"
SPLIT_MARK = "拆分后常用课本"          # 全本库会递归看到它，检索时要排除

_CN = {"零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4,
       "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}


def cn2int(s):
    """'四' -> 4, '十二' -> 12, '4' -> 4, 'XIII' -> 13"""
    s = s.strip()
    if s.isdigit():
        return int(s)
    u = s.upper()
    if re.fullmatch(r"[IVXLC]+", u):
        vals = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}
        total, prev = 0, 0
        for ch in reversed(u):
            v = vals[ch]
            total = total - v if v < prev else total + v
            prev = max(prev, v)
        return total
    if "十" in s:
        a, _, b = s.partition("十")
        tens = _CN.get(a, 1) if a else 1
        ones = _CN.get(b, 0) if b else 0
        return tens * 10 + ones
    return _CN.get(s)


def _norm(s):
    return re.sub(r"[\s_\-（）()【】\[\].,、·]+", "", s.lower())


def _chunk_range(f):
    m = RANGE_RE.search(f.stem)
    if not m:
        return None, None
    s, e = int(m.group(1)), int(m.group(2))
    return (1, e) if s == 0 else (s, e)


def _book_chunks(d):
    out = []
    for f in sorted(Path(d).glob("*.pdf")):
        if is_derived(f):
            continue
        s, e = _chunk_range(f)
        code = chapter = label = None
        m = re.search(r"_(c\d{2})_(.+?)(?:_p\d+-\d+)?$", f.stem)
        if m:
            code = m.group(1)
            label = m.group(2)
            cm = re.search(r"第([零〇一二三四五六七八九十]{1,3})章", label)
            if cm:
                chapter = cn2int(cm.group(1))
            elif code in ("c00", "c99"):
                chapter = 0 if code == "c00" else 99
        out.append({"name": f.name, "file": str(f), "from": s, "to": e,
                    "code": code, "chapter": chapter, "label": label,
                    "pages": pdf_pages(f)})
    return out


def cmd_lookup(a):
    """先查 分片（拆分后的常用课本），查不到再查 书库（全本）。"""
    kws = a.words or []

    def hit(name):
        n = _norm(name)
        return all(_norm(k) in n for k in kws)

    split_books, seen = [], set()
    if BOOKS_SPLIT.is_dir():
        for d in sorted(p for p in BOOKS_SPLIT.iterdir() if p.is_dir()):
            if not kws or hit(d.name):
                split_books.append(d); seen.add(str(d))
        for f in sorted(BOOKS_SPLIT.rglob("*.pdf")):
            if is_derived(f):
                continue
            if kws and hit(f.name) and str(f.parent) not in seen:
                split_books.append(f.parent); seen.add(str(f.parent))

    result = {"query": " ".join(kws), "split_root": str(BOOKS_SPLIT),
              "split_books": [], "full_books": [], "advice": ""}
    for d in split_books[:4]:
        chunks = _book_chunks(d)
        ranged = sorted([c for c in chunks if c["from"]], key=lambda c: c["from"])
        issues = []
        for prev, cur in zip(ranged, ranged[1:]):
            if cur["from"] > prev["to"] + 1:
                issues.append(f"缺页 {prev['to'] + 1}-{cur['from'] - 1}")
            elif cur["from"] <= prev["to"]:
                issues.append(f"重叠 {prev['name']} / {cur['name']}")
        no_range = [c["name"] for c in chunks if not c["from"]]
        result["split_books"].append({
            "book": d.name, "dir": str(d), "chunks": len(chunks),
            "ranged": ranged, "all": chunks, "no_range": no_range, "issues": issues,
        })

    if not split_books and BOOKS_FULL.is_dir():
        for f in sorted(BOOKS_FULL.rglob("*.pdf")):
            if SPLIT_MARK in str(f):
                continue
            if is_derived(f):
                continue
            if hit(f.name):
                result["full_books"].append({"name": f.name, "file": str(f),
                                             "pages": pdf_pages(f)})
                if len(result["full_books"]) >= 10:
                    break

    if a.chapter is not None:
        n = cn2int(str(a.chapter)) if not str(a.chapter).isdigit() else int(a.chapter)
        res = {"chapter": a.chapter, "chapter_num": n}
        if n is None:
            res["error"] = f"看不懂的章号：{a.chapter}（给 4 或 四）"
        else:
            hits = []
            for b in result["split_books"]:
                chunks_all = b.get("all") or b.get("ranged", [])
                for c in chunks_all:
                    if c.get("chapter") == n:
                        hits.append((b, c, "chapter"))
                        break
            if not hits:
                for b in result["split_books"]:
                    for c in (b.get("all") or b.get("ranged", [])):
                        if c.get("code") == f"c{n:02d}":
                            hits.append((b, c, "code"))
                            break
            if len(hits) == 1:
                b, c, _ = hits[0]
                res["result"] = {"book": b["book"], "file": c["file"], "name": c["name"],
                                 "pages": c["pages"],
                                 "chunk_range": [c["from"], c["to"]] if c["from"] else None}
            elif len(hits) > 1:
                res["result"] = None
                res["candidates"] = [{"book": b["book"], "name": c["name"], "file": c["file"]}
                                     for b, c, _ in hits]
                res["error"] = (f"{len(hits)} 本书都命中，无法确定是哪本；"
                                "让用户补一个能区分的词（如「白皮书」「第四版」）。")
            else:
                res["result"] = None
                res["error"] = ("分片里没有这一章。可能这本还没按章重命名"
                                "（看 split_books 里各片的 code/chapter 字段）。")
        result["chapter_lookup"] = res

    if a.page:
        target = next((b for b in result["split_books"] if b["ranged"]), None)
        result["page"] = a.page
        if target:
            c = next((x for x in target["ranged"] if x["from"] <= a.page <= x["to"]), None)
            if c:
                result["result"] = {"book": target["book"], "file": c["file"],
                                    "name": c["name"], "local_page": a.page - c["from"] + 1,
                                    "chunk_range": [c["from"], c["to"]]}
            else:
                result["result"] = None
                result["error"] = f"第 {a.page} 页没被这本的分片覆盖（见 issues）"
        elif result["split_books"]:
            result["result"] = None
            result["error"] = "这本的分片文件名里没有页码（章节式命名），无法按原书页码定位；改用章名，或先看该章首页的印刷页码。"
        else:
            result["result"] = None
            result["error"] = "分片库里没有匹配的书，见 full_books：只有全本，需要先 split。"

    if result["split_books"]:
        result["advice"] = "优先用 split_books：这些是已拆好的常用课本。"
    elif result["full_books"]:
        result["advice"] = "分片库没有，退回 full_books（全本）；要按章工作就先 split 这本。"
    else:
        result["advice"] = "两个库都没有匹配；换个关键词（作者、书名片段）再试。"

    print(json.dumps(result, ensure_ascii=False, indent=2))


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description="数学课本工作流 PDF 工具")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("info")
    p.add_argument("pdf")
    p.set_defaults(fn=cmd_info)

    p = sub.add_parser("text")
    p.add_argument("pdf")
    p.add_argument("--out", default="")
    p.add_argument("--pages", default="")
    p.add_argument("--force", action="store_true")
    p.set_defaults(fn=cmd_text)

    p = sub.add_parser("render")
    p.add_argument("pdf")
    p.add_argument("--out", default="")
    p.add_argument("--pages", default="")
    p.add_argument("--dpi", type=int, default=200)
    p.add_argument("--bands", type=int, default=1)
    p.add_argument("--overlap", type=float, default=0.06)
    p.add_argument("--gray", action="store_true")
    p.add_argument("--force", action="store_true")
    p.set_defaults(fn=cmd_render)

    p = sub.add_parser("crop")
    p.add_argument("pdf")
    p.add_argument("--page", type=int, default=0, help="单页页码（与 --pages 二选一）")
    p.add_argument("--pages", default="", help="多页，如 55,57-58")
    p.add_argument("--band", default="", help="上下条带（归一化 0..1），如 0.86-0.94")
    p.add_argument("--x", default="", help="左右范围，如 0.2-0.8（配合 --band 收窄成一行）")
    p.add_argument("--box", default="", help="矩形 x0,y0,x1,y1（优先于 --band/--x）")
    p.add_argument("--dpi", type=int, default=600, help="默认 600：读扫描件小字一次到位")
    p.add_argument("--out", default="", help="输出目录，或 .png 文件名")
    p.add_argument("--gray", action="store_true")
    p.set_defaults(fn=cmd_crop)

    p = sub.add_parser("sheet")
    p.add_argument("pdf")
    p.add_argument("--out", default="")
    p.add_argument("--pages", default="")
    p.add_argument("--cols", type=int, default=4)
    p.add_argument("--dpi", type=int, default=70)
    p.set_defaults(fn=cmd_sheet)

    p = sub.add_parser("find")
    p.add_argument("pdf")
    p.add_argument("keywords", nargs="+")
    p.add_argument("--context", type=int, default=0)
    p.set_defaults(fn=cmd_find)

    p = sub.add_parser("index")
    p.add_argument("action", choices=["get", "set", "clear"],
                   help="get 读索引 / set 合并写入 / clear 删掉")
    p.add_argument("pdf")
    p.add_argument("--page-map", action="append", default=[],
                   help="页=标签，可重复；一段里用逗号分隔：--page-map 6=习题一,10=习题二")
    p.add_argument("--offset", type=int, default=0,
                   help="物理页 = 书页 + offset；负值写 --offset=-110")
    p.add_argument("--note", default="", help="一句话备注（如章名、扫描批次数）")
    p.set_defaults(fn=cmd_index)

    p = sub.add_parser("verify")
    p.add_argument("file")
    p.add_argument("--tex", action="store_true")
    p.set_defaults(fn=cmd_verify)

    p = sub.add_parser("build")
    p.add_argument("tex")
    p.add_argument("--out", default="", help="成品 PDF 路径（默认与 tex 同名同目录）")
    p.add_argument("--book", default="", help="书名：给了就默认输出到 产物\\<书>\\c<NN>\\")
    p.add_argument("--chapter", default="", help="章号，c05 或 5")
    p.add_argument("--aux-dir", default="",
                   help="aux/log 收进哪里（默认 缓存\\pdfbuild\\<tex 词干>）")
    p.add_argument("--runs", type=int, default=2, help="编译遍数（默认 2，\\eqref 要用）")
    p.add_argument("--timeout", type=int, default=600)
    p.set_defaults(fn=cmd_build)

    p = sub.add_parser("prune")
    p.add_argument("--days", type=int, default=0, help="删掉超过 N 天没动过的缓存；0 表示只统计")
    p.add_argument("--all", action="store_true", help="删掉全部缓存（api_files.json 除外）")
    p.set_defaults(fn=cmd_prune)

    p = sub.add_parser("resolve")
    p.add_argument("dir", help="装分片 PDF 的目录")
    p.add_argument("--page", type=int, default=0, help="书的页码，解析成「哪个分片 + 片内第几页」")
    p.set_defaults(fn=cmd_resolve)

    p = sub.add_parser("split")
    p.add_argument("pdf")
    p.add_argument("--ranges", required=True, help="如 1-36,37-80（一章一段）")
    p.add_argument("--out", default="")
    p.add_argument("--prefix", default="", help="文件名前缀，默认用原书名")
    p.add_argument("--titles", default="", help="章名，逗号分隔，与页范围一一对应")
    p.add_argument("--force", action="store_true")
    p.set_defaults(fn=cmd_split)

    p = sub.add_parser("lookup")
    p.add_argument("words", nargs="*", help="书名 / 作者关键词，可多个（同时满足）")
    p.add_argument("--page", type=int, default=0, help="顺带解析原书页码")
    p.add_argument("--chapter", default=None, help="按章号取，如 4 或 四")
    p.set_defaults(fn=cmd_lookup)

    a = ap.parse_args()
    try:
        a.fn(a)
    finally:
        # 每次运行结束清掉本次的临时目录，避免缓存里堆一堆 run<pid>
        shutil.rmtree(SCRATCH / f"run{os.getpid()}", ignore_errors=True)


if __name__ == "__main__":
    main()
