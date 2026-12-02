"""Render one PDF page with a normalized coordinate grid.

Usage:
  py pdf_grid.py <pdf> <page> [--dpi 150] [--step 0.1] [--out page-grid.png]

Scanned textbooks have no image objects to query, so a figure's box can only be
read off the page. Without a grid that means guess -> crop -> look -> guess
again, which is where exercise-to-PDF runs used to spend a third of their steps.
The numbers drawn here are page-normalized (0..1), exactly what crop_figure.py
takes, so one look fixes the box.

Backend: poppler's pdftoppm + Pillow, like pdfkit.py — the workspace tool python
is not required to carry PyMuPDF. The page keeps its own margins: the grid covers
the page box and the labels sit outside it, so nothing of the print is covered.

The intermediate page image is written next to the output (not in %TEMP%): the
sandbox a session runs in may forbid a child process like pdftoppm from writing
to the temp directory, while the book directory is where the run is meant to
write anyway.
"""
import argparse
import os
import shutil
import subprocess
import sys

from PIL import Image, ImageDraw

LABEL_MARGIN = 58
TOP_MARGIN = 32


def render_page(pdf_path, page_number, dpi, out_path):
    """One page as a PIL image; the raw page image is deleted after loading."""
    tool = shutil.which("pdftoppm")
    if tool is None:
        raise SystemExit("找不到 pdftoppm，请确认 poppler 已加入 PATH")
    target = os.path.abspath(out_path)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    prefix = target + ".page"
    raw = prefix + ".png"
    try:
        result = subprocess.run(
            [tool, "-r", str(dpi), "-f", str(page_number), "-l", str(page_number),
             "-png", "-singlefile", pdf_path, prefix],
            capture_output=True,
        )
        if not os.path.isfile(raw):
            detail = (result.stderr or b"").decode("utf-8", "replace").strip()[-300:]
            raise SystemExit("pdftoppm 渲第 %d 页失败：%s" % (page_number, detail or "没有输出"))
        return Image.open(raw).convert("RGB").copy()
    finally:
        for leftover in (raw,):
            try:
                os.remove(leftover)
            except OSError:
                pass


def render_grid(pdf_path, page_number, dpi, step, out_path):
    """The page with a normalized grid and margin labels."""
    sheet = render_page(pdf_path, page_number, dpi, out_path)
    width, height = sheet.size
    canvas = Image.new("RGB", (width + LABEL_MARGIN, height + TOP_MARGIN), "white")
    canvas.paste(sheet, (LABEL_MARGIN, TOP_MARGIN))
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    divisions = int(round(1.0 / step))
    label_every = max(1, int(round(0.1 / step)))
    for index in range(divisions + 1):
        fraction = index * step
        x = LABEL_MARGIN + int(fraction * width)
        y = TOP_MARGIN + int(fraction * height)
        draw.line([(x, TOP_MARGIN), (x, TOP_MARGIN + height)], fill=(220, 40, 40, 90))
        draw.line([(LABEL_MARGIN, y), (LABEL_MARGIN + width, y)], fill=(220, 40, 40, 90))
        if index % label_every != 0:
            continue
        text = "%.1f" % fraction
        draw.text((max(0, LABEL_MARGIN - 34), max(0, y - 6)), text, fill=(150, 0, 0, 255))
        draw.text((min(x + 2, canvas.width - 22), 6), text, fill=(150, 0, 0, 255))
    return Image.alpha_composite(canvas.convert("RGBA"), overlay).convert("RGB")


def main(argv=None):
    parser = argparse.ArgumentParser(description="把 PDF 的一页渲成带归一化网格的 PNG，用来读图框坐标")
    parser.add_argument("pdf")
    parser.add_argument("page", type=int)
    parser.add_argument("--dpi", type=int, default=150)
    parser.add_argument("--step", type=float, default=0.1)
    parser.add_argument("--out", default="")
    args = parser.parse_args(argv)
    if args.step <= 0 or args.step > 0.5:
        raise SystemExit("--step 取 (0, 0.5] 之间")
    out = args.out or "%s-p%d-grid.png" % (os.path.splitext(os.path.abspath(args.pdf))[0], args.page)
    if not out.lower().endswith(".png"):
        out += ".png"
    image = render_grid(args.pdf, args.page, args.dpi, args.step, out)
    image.save(out, format="PNG")
    print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
