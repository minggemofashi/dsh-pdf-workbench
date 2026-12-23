"""Convert one local raster image to lossless WebP for a note card."""

import sys

from PIL import Image


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: image_to_webp.py <source> <target.webp>")
    source, target = sys.argv[1], sys.argv[2]
    with Image.open(source) as image:
        if image.mode not in ("RGB", "RGBA"):
            image = image.convert("RGBA")
        image.save(target, "WEBP", lossless=True, quality=100, method=6)


if __name__ == "__main__":
    main()
