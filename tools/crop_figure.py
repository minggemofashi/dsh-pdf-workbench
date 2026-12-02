"""Crop a page-normalized rectangle of a PDF into a PNG for a LaTeX figure.

Usage:
  py crop_figure.py <pdf> <page> <x0> <y0> <x1> <y1> <out.png> [--dpi 220]

Coordinates are the numbers pdf_grid.py prints (0..1 over the page box), so the
box read off the grid picture can be passed straight here. 220 dpi is enough for
print.

Backend: poppler's pdftoppm + Pillow, like pdfkit.py — the workspace tool python
is not required to carry PyMuPDF. One call crops one figure; several figures in
one run should be several commands in a single py.cmd invocation, not a
hand-written PIL script. The raw page image is written next to the output and
deleted afterwards (the session sandbox may not let pdftoppm write to %TEMP%).
"""
import argparse
import os
import shutil
import subprocess
import sys

from PIL import Image


def clamp(value):
    return max(0.0, min(1.0, float(value)))


def render_page(pdf_path, page_number, dpi, out_path):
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
        try:
            os.remove(raw)
        except OSError:
            pass


def crop_figure(pdf_path, page_number, x0, y0, x1, y1, out, dpi):
    left, right = sorted((clamp(x0), clamp(x1)))
    top, bottom = sorted((clamp(y0), clamp(y1)))
    if right - left < 0.002 or bottom - top < 0.002:
        raise SystemExit("框太小或为空")
    sheet = render_page(pdf_path, page_number, dpi, out)
    width, height = sheet.size
    box = (
        int(left * width),
        int(top * height),
        max(int(left * width) + 8, int(right * width)),
        max(int(top * height) + 8, int(bottom * height)),
    )
    target = out if out.lower().endswith(".png") else out + ".png"
    sheet.crop(box).save(target, format="PNG")
    print("%s  %dx%d px  (p%d %.3f,%.3f - %.3f,%.3f)" % (
        target, box[2] - box[0], box[3] - box[1], page_number, left, top, right, bottom))
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description="把 PDF 的一页按归一化框裁成 PNG（LaTeX 插图）")
    parser.add_argument("pdf")
    parser.add_argument("page", type=int)
    parser.add_argument("x0", type=float)
    parser.add_argument("y0", type=float)
    parser.add_argument("x1", type=float)
    parser.add_argument("y1", type=float)
    parser.add_argument("out")
    parser.add_argument("--dpi", type=int, default=220)
    args = parser.parse_args(argv)
    return crop_figure(args.pdf, args.page, args.x0, args.y0, args.x1, args.y1, args.out, args.dpi)


if __name__ == "__main__":
    sys.exit(main())
