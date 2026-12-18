"""Read or append this plugin's OCR package inside a PDF.

Usage:
  python pdf_ocr_embed.py read <pdf>
  python pdf_ocr_embed.py write <pdf> <package.json>

The package is a normal PDF embedded file named ``pdfdesk-ocr.json``. ``write``
copies the PDF to a sibling temporary file, appends one incremental revision,
checks that the original byte prefix and the page count are unchanged, reads
the attachment back, and only then replaces the source atomically. Existing
pages, annotations, and earlier revisions are never rewritten.
"""
import hashlib
import json
import os
import shutil
import sys
import tempfile

import fitz

ATTACHMENT_NAME = "pdfdesk-ocr.json"
MAX_PACKAGE_BYTES = 64 * 1024 * 1024


def emit(value):
    print(json.dumps(value, ensure_ascii=False))


def failure(code, message):
    raise RuntimeError(json.dumps({"ok": False, "error": {"code": code, "message": message}}, ensure_ascii=False))


def open_pdf(path):
    try:
        return fitz.open(path)
    except Exception as error:
        failure("unreadable", "PDF 无法读取：%s" % str(error).splitlines()[-1])


def read_package(path):
    document = open_pdf(path)
    try:
        if document.needs_pass:
            failure("encrypted", "这个 PDF 受密码保护，无法读取 OCR 存档")
        if ATTACHMENT_NAME not in document.embfile_names():
            return {"ok": False, "reason": "missing"}
        raw = document.embfile_get(ATTACHMENT_NAME)
        if len(raw) > MAX_PACKAGE_BYTES:
            failure("too-large", "PDF 内的 OCR 存档超过 64 MiB")
        try:
            package = json.loads(raw.decode("utf-8"))
        except Exception:
            failure("invalid", "PDF 内的 OCR 存档不是有效 JSON")
        return {"ok": True, "package": package, "bytes": len(raw)}
    finally:
        document.close()


def read_sigflags(document):
    try:
        return document.get_sigflags()
    except Exception:
        return -1


def write_package(path, package_path):
    source = os.path.abspath(path)
    try:
        original = open(source, "rb").read()
    except Exception as error:
        failure("unreadable", "PDF 无法读取：%s" % str(error))
    try:
        with open(package_path, "rb") as handle:
            raw = handle.read(MAX_PACKAGE_BYTES + 1)
    except Exception as error:
        failure("invalid", "待写入的 OCR 存档无法读取：%s" % str(error))
    if len(raw) == 0 or len(raw) > MAX_PACKAGE_BYTES:
        failure("too-large", "待写入的 OCR 存档为空或超过 64 MiB")
    try:
        package = json.loads(raw.decode("utf-8"))
        anchor = package["anchor"]
        anchor_bytes = int(anchor["bytes"])
        anchor_hash = str(anchor["sha256"])
    except Exception:
        failure("invalid", "待写入的 OCR 存档结构不完整")
    if anchor_bytes <= 0 or anchor_bytes > len(original):
        failure("anchor-mismatch", "PDF 与 OCR 存档的来源凭据不一致")
    if hashlib.sha256(original[:anchor_bytes]).hexdigest() != anchor_hash:
        failure("anchor-mismatch", "PDF 内容已变化，拒绝了为另一份文件准备的 OCR 存档")
    if not os.access(source, os.W_OK):
        failure("read-only", "PDF 是只读文件，无法写入 OCR 存档")

    directory = os.path.dirname(source) or "."
    fd, temporary = tempfile.mkstemp(prefix=".pdfdesk-ocr-", suffix=".pdf", dir=directory)
    os.close(fd)
    try:
        shutil.copyfile(source, temporary)
        document = open_pdf(temporary)
        try:
            if document.needs_pass or document.is_encrypted:
                failure("encrypted", "这个 PDF 已加密，无法写入 OCR 存档")
            if read_sigflags(document) != -1:
                failure("signed", "这个 PDF 带数字签名，写入内嵌存档会使签名失效，已拒绝")
            if document.page_count != fitz.open(source).page_count:
                failure("anchor-mismatch", "PDF 页数发生变化")
            if ATTACHMENT_NAME in document.embfile_names():
                document.embfile_del(ATTACHMENT_NAME)
            document.embfile_add(
                ATTACHMENT_NAME,
                raw,
                filename=ATTACHMENT_NAME,
                ufilename=ATTACHMENT_NAME,
                desc="PDF Desk OCR package (do not edit)",
            )
            document.saveIncr()
        finally:
            document.close()

        with open(temporary, "rb") as handle:
            updated = handle.read()
        if not updated.startswith(original):
            failure("prefix-changed", "PDF 原始内容前缀发生变化，未替换源文件")
        check = open_pdf(temporary)
        try:
            if ATTACHMENT_NAME not in check.embfile_names() or check.embfile_get(ATTACHMENT_NAME) != raw:
                failure("verify-failed", "写入后无法读回同一份 OCR 存档")
        finally:
            check.close()
        os.replace(temporary, source)
        return {"ok": True, "bytesBefore": len(original), "bytesAfter": len(updated)}
    except Exception as error:
        if temporary and os.path.exists(temporary):
            try:
                os.remove(temporary)
            except OSError:
                pass
        if str(error).startswith('{"ok": false'):
            raise
        failure("write-failed", "写入 PDF 失败：%s" % str(error).splitlines()[-1])
    finally:
        if temporary and os.path.exists(temporary):
            try:
                os.remove(temporary)
            except OSError:
                pass


def main():
    try:
        if len(sys.argv) < 3:
            failure("usage", "usage: pdf_ocr_embed.py read <pdf> | write <pdf> <package.json>")
        command = sys.argv[1]
        if command == "read":
            emit(read_package(sys.argv[2]))
            return
        if command == "write" and len(sys.argv) >= 4:
            emit(write_package(sys.argv[2], sys.argv[3]))
            return
        failure("usage", "unknown command")
    except Exception as error:
        text = str(error)
        if text.startswith('{"ok": false'):
            emit(json.loads(text))
            return
        emit({"ok": False, "error": {"code": "internal", "message": "OCR 存档工具失败：%s" % text.splitlines()[-1]}})


if __name__ == "__main__":
    main()
