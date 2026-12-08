"""How much of a PDF is page images rather than typeset text.

Usage: python pdf_scan.py <input.pdf>

Prints JSON:
  {"pages": 40, "imagePages": 40, "imageRatio": 1.0}

A page counts as an "image page" when one placed image covers at least 80% of
the page area. The OCR gate treats a chapter as a scan when either this ratio is
high or the text layer is unusable: a scanned book with a decent OCR layer is
still a scan, and a typeset book with a full-page cover is not.
"""
import json
import sys

import fitz

# One image this large is the page, not an illustration on it.
COVER_RATIO = 0.8


def inspect(path):
    document = fitz.open(path)
    pages = 0
    image_pages = 0
    for page in document:
        pages += 1
        area = page.rect.width * page.rect.height
        if area <= 0:
            continue
        covered = 0.0
        for info in page.get_image_info():
            box = info.get("bbox") or (0, 0, 0, 0)
            width = max(0.0, float(box[2]) - float(box[0]))
            height = max(0.0, float(box[3]) - float(box[1]))
            covered = max(covered, (width * height) / area)
        if covered >= COVER_RATIO:
            image_pages += 1
    return {
        "pages": pages,
        "imagePages": image_pages,
        "imageRatio": round(image_pages / pages, 3) if pages else 0.0,
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("usage: pdf_scan.py <input.pdf>", file=sys.stderr)
        sys.exit(2)
    print(json.dumps(inspect(sys.argv[1])))
