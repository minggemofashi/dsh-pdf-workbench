"""打印 PDF 的书签与页数，供 `article_pdf` 回报「哪一块落在第几页」。

用法：python tools/pdf_toc.py <pdf>

输出（stdout，一行 JSON）：
    {"pages": 3, "blocks": [{"level": 1, "title": "章首：…", "page": 1}, …]}

失败也返回合法 JSON（`pages: 0`）并退出 0：分页明细是锦上添花，
缺 PyMuPDF 或文件读不了时，排版本身不该因此报错。
"""
import json
import sys


def main(argv):
    if len(argv) < 2:
        print(json.dumps({"pages": 0, "blocks": [], "error": "usage"}))
        return 0
    try:
        import fitz  # PyMuPDF
    except ImportError:
        print(json.dumps({"pages": 0, "blocks": [], "error": "no-pymupdf"}))
        return 0
    try:
        document = fitz.open(argv[1])
    except Exception:  # noqa: BLE001 - 打不开就报空，不制造失败
        print(json.dumps({"pages": 0, "blocks": [], "error": "open-failed"}))
        return 0
    blocks = []
    for level, title, page in document.get_toc(simple=True):
        blocks.append({"level": level, "title": title, "page": page})
    payload = {"pages": document.page_count, "blocks": blocks}
    document.close()
    print(json.dumps(payload, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    sys.exit(main(sys.argv))
