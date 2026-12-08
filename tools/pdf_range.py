"""Extract one 1-based, inclusive page range of a PDF into a new file.

Usage: python pdf_range.py <in.pdf> <out.pdf> <from> <to>

The Host OCR jobs use this to send a thick chapter in batches, so the browser
shows real progress instead of one long request that only reports at the end.
Prints the number of pages written.
"""
import sys

import fitz


def main(argv):
    if len(argv) < 5:
        print("usage: pdf_range.py <in.pdf> <out.pdf> <from> <to>", file=sys.stderr)
        return 2
    source, target, first, last = argv[1], argv[2], int(argv[3]), int(argv[4])
    document = fitz.open(source)
    if first < 1 or last < first or last > document.page_count:
        print(f"bad range {first}-{last} for {document.page_count} pages", file=sys.stderr)
        return 2
    output = fitz.open()
    output.insert_pdf(document, from_page=first - 1, to_page=last - 1)
    output.save(target)
    output.close()
    document.close()
    print(last - first + 1)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
