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
import copy
import json
import os
import re
import shutil
import sys
import tempfile

import fitz

ATTACHMENT_NAME = "pdfdesk-ocr.json"
MAX_PACKAGE_BYTES = 64 * 1024 * 1024
TEXT_LAYER_KINDS = {
    "text", "title", "section_header", "equation", "image_caption", "table", "table_caption", "table_footnote",
    "code", "list", "aside_text", "footnote", "page_footnote", "header", "footer", "page_number",
}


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


def page_fingerprint(page):
    """Stable visual identity for one page (72 dpi gray pixels, no text)."""
    pixmap = page.get_pixmap(dpi=72, colorspace=fitz.csGRAY, alpha=False)
    return hashlib.sha256(pixmap.samples).hexdigest()


# A low-resolution look for visible ink when OCR claims a scanned page has no
# text. The body band skips running headers/footers, and 1% dark pixels keeps
# truly blank pages (some carry only a page number) out of the warning.
INK_DPI = 40
INK_DARK_LEVEL = 180
INK_MIN_DARK_RATIO = 0.01
INK_BODY_TOP = 0.12
INK_BODY_BOTTOM = 0.88


def page_ink_ratio(page):
    """Share of dark pixels in the page body at low DPI (sampled every 2 px)."""
    pixmap = page.get_pixmap(dpi=INK_DPI, colorspace=fitz.csGRAY, alpha=False)
    width, height, samples = pixmap.width, pixmap.height, pixmap.samples
    if width <= 0 or height <= 0 or not samples:
        return 0.0
    top = int(height * INK_BODY_TOP)
    bottom = max(top + 1, int(height * INK_BODY_BOTTOM))
    dark = 0
    total = 0
    for y in range(top, bottom, 2):
        offset = y * width
        for x in range(0, width, 2):
            total += 1
            if samples[offset + x] < INK_DARK_LEVEL:
                dark += 1
    return dark / total if total else 0.0


def ink_pages(path, pages):
    """Report which requested pages have enough dark pixels to hold real content."""
    document = open_pdf(path)
    try:
        if document.needs_pass:
            failure("encrypted", "这个 PDF 受密码保护，无法检查 OCR 空白页")
        result = []
        for number in pages:
            if number < 1 or number > document.page_count:
                continue
            ratio = page_ink_ratio(document[number - 1])
            result.append({
                "n": number,
                "dark": round(ratio, 6),
                "ink": ratio >= INK_MIN_DARK_RATIO,
            })
        return {
            "ok": True,
            "dpi": INK_DPI,
            "minDarkRatio": INK_MIN_DARK_RATIO,
            "pages": result,
        }
    finally:
        document.close()


def valid_fingerprint(value):
    return isinstance(value, str) and re.fullmatch(r"[a-f0-9]{64}", value) is not None


def ensure_fingerprints(document, package):
    """Attach page identities once; inherited copies keep the parent's value."""
    for page_info in package.get("data", {}).get("pages", []):
        if not isinstance(page_info, dict) or valid_fingerprint(page_info.get("fingerprint")):
            continue
        try:
            number = int(page_info.get("n", 0))
        except (TypeError, ValueError):
            continue
        if 1 <= number <= document.page_count:
            page_info["fingerprint"] = page_fingerprint(document[number - 1])
    return package


def match_packages(target_path, candidates):
    """Find already-recognised pages with the same rendered content."""
    target = open_pdf(target_path)
    try:
        target_fps = [page_fingerprint(target[index]) for index in range(target.page_count)]
    finally:
        target.close()
    by_fp = {}
    for path in candidates:
        if not path or os.path.abspath(path) == os.path.abspath(target_path):
            continue
        try:
            status = read_package(path)
        except Exception:
            continue
        if not status.get("ok"):
            continue
        package = status.get("package", {})
        pages = package.get("data", {}).get("pages", []) if isinstance(package, dict) else []
        candidate_doc = None
        try:
            for page_info in pages:
                if not isinstance(page_info, dict):
                    continue
                try:
                    number = int(page_info.get("n", 0))
                except (TypeError, ValueError):
                    continue
                fingerprint = page_info.get("fingerprint")
                if not valid_fingerprint(fingerprint):
                    if candidate_doc is None:
                        candidate_doc = open_pdf(path)
                    if not (1 <= number <= candidate_doc.page_count):
                        continue
                    fingerprint = page_fingerprint(candidate_doc[number - 1])
                if fingerprint not in by_fp:
                    by_fp[fingerprint] = {"page": copy.deepcopy(page_info), "from": path}
        except Exception:
            continue
        finally:
            if candidate_doc is not None:
                candidate_doc.close()
    matches = []
    for index, fingerprint in enumerate(target_fps, start=1):
        found = by_fp.get(fingerprint)
        if found is None:
            continue
        page = found["page"]
        page["n"] = index
        page["fingerprint"] = fingerprint
        matches.append({"n": index, "page": page, "from": found["from"]})
    return {"ok": True, "targetPages": len(target_fps), "matches": matches}


LAYER_MATH = re.compile(r"(\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[\s\S]*?\$\$|\$(?:\\.|[^$\\])+\$)")
LAYER_PLAIN = re.compile(r"(\n|[ \t]+|[^\x00-\x7f]|[^\s\x00-\x7f]+|[\x21-\x7e]+)")


def layer_tokens(text):
    """Split OCR Markdown into (font, text) draws without breaking math.

    Built-in `china-s` writes CJK correctly but its Latin glyph metrics make
    PyMuPDF insert spaces inside copied LaTeX (`\\\\ p i`). ASCII/math runs use
    the built-in `helv` instead; CJK runs use `china-s`. Both are standard PDF
    fonts, so this stays append-only and does not embed a 15 MB system font.
    A `$...$` or `$$...$$` span is one token and is never wrapped mid-formula.
    """
    tokens = []
    cursor = 0
    for match in LAYER_MATH.finditer(text):
        plain = text[cursor:match.start()]
        for part in LAYER_PLAIN.findall(plain):
            if part in ("\r", "\n"):
                tokens.append(("newline", ""))
            elif part.strip() == "":
                tokens.append(("helv", " "))
            elif part[0].isascii():
                tokens.append(("helv", part))
            else:
                tokens.extend(("china-s", char) for char in part)
        formula = re.sub(r"\s+", " ", match.group(0)).strip()
        tokens.append(("helv" if formula.isascii() else "china-s", formula))
        cursor = match.end()
    for part in LAYER_PLAIN.findall(text[cursor:]):
        if part in ("\r", "\n"):
            tokens.append(("newline", ""))
        elif part.strip() == "":
            tokens.append(("helv", " "))
        elif part[0].isascii():
            tokens.append(("helv", part))
        else:
            tokens.extend(("china-s", char) for char in part)
    return [(font, value) for font, value in tokens if value != ""]


def layer_placements(rect, tokens, size):
    """Place tokens into a block box. Returns (places, fits)."""
    places = []
    x = 0.0
    line = 0
    for font, text in tokens:
        if font == "newline":
            x = 0.0
            line += 1
            continue
        width = fitz.get_text_length(text, fontname=font, fontsize=size)
        if width > rect.width + 0.5:
            return [], False
        if x > 0.01 and x + width > rect.width + 0.5:
            x = 0.0
            line += 1
        if x <= 0.01 and text == " ":
            continue
        baseline = rect.y0 + size + line * size * 1.2
        if baseline + size * 0.25 > rect.y1 + 1.0:
            return [], False
        places.append((font, text, rect.x0 + x, baseline))
        x += width
    return places, True


def strip_previous_layer(document, prior_layer):
    """Detach only this plugin's earlier invisible content streams.

    Returns False without changing anything if any recorded stream is no
    longer in that page's active /Contents, because then we cannot prove which
    bytes are ours. Original content streams are never rewritten or removed.
    """
    streams = prior_layer.get("streams") if isinstance(prior_layer, dict) else None
    if not isinstance(streams, dict) or len(streams) == 0:
        return False
    plans = []
    for page in document:
        raw = streams.get(str(page.number + 1))
        if not isinstance(raw, list):
            continue
        old = {int(value) for value in raw if isinstance(value, int) or (isinstance(value, float) and value.is_integer())}
        if not old:
            continue
        current = page.get_contents()
        if not old.issubset(set(current)):
            return False
        keep = [xref for xref in current if xref not in old]
        if not keep:
            return False
        plans.append((page, keep))
    for page, keep in plans:
        value = "[%s]" % " ".join("%d 0 R" % xref for xref in keep) if len(keep) > 1 else "%d 0 R" % keep[0]
        document.xref_set_key(page.xref, "Contents", value)
    return True


def strip_copied_layer(document, candidate_paths):
    """Detach hidden-layer streams copied by an external tool from a peer PDF.

    Such a copy has the exact hidden stream bytes in its active contents but no
    embedded package of its own, so there is no target stream map to use. The
    peer packages recorded which streams are ours; match only those exact
    bytes against active target contents. Never modifies original streams that
    are not byte-identical to a known hidden stream. Returns True when at
    least one page was changed.
    """
    known = set()
    for candidate_path in candidate_paths or []:
        try:
            status = read_package(candidate_path)
        except Exception:
            continue
        if not status.get("ok"):
            continue
        package = status.get("package", {})
        data = package.get("data", {}) if isinstance(package, dict) else {}
        layer = data.get("layer") if isinstance(data, dict) else None
        streams = layer.get("streams") if isinstance(layer, dict) else None
        if not isinstance(streams, dict):
            continue
        candidate_doc = None
        try:
            for values in streams.values():
                if not isinstance(values, list) or len(values) == 0:
                    continue
                if candidate_doc is None:
                    candidate_doc = open_pdf(candidate_path)
                for value in values:
                    try:
                        known.add(candidate_doc.xref_stream(int(value)))
                    except Exception:
                        continue
        except Exception:
            continue
        finally:
            if candidate_doc is not None:
                candidate_doc.close()
    if len(known) == 0:
        return False
    plans = []
    for page in document:
        current = page.get_contents()
        old = []
        for xref in current:
            try:
                if document.xref_stream(xref) in known:
                    old.append(xref)
            except Exception:
                continue
        if len(old) == 0:
            continue
        old_set = set(old)
        keep = [xref for xref in current if xref not in old_set]
        if len(keep) == 0:
            return False
        plans.append((page, keep))
    if len(plans) == 0:
        return False
    for page, keep in plans:
        value = "[%s]" % " ".join("%d 0 R" % xref for xref in keep) if len(keep) > 1 else "%d 0 R" % keep[0]
        document.xref_set_key(page.xref, "Contents", value)
    return True


def add_invisible_text_layer(document, package):
    """Add invisible (render mode 3) Unicode text for every rich OCR block.

    Chinese runs use the built-in CJK font and ASCII/LaTeX runs use Helvetica.
    That keeps copied equations contiguous (`\\int_0^x`, not `\\ i n t _ 0 ^ x`)
    while Chinese search/copy still works. Font size shrinks until the block's
    tokens fit its normalized [0,1000] box. Image blocks have no text to add.
    A block that cannot be placed is recorded, never allowed to abort the
    durable OCR write. A package that already carries a layer is left alone:
    page content is append-only, so repeating the write must not duplicate
    searchable text.
    """
    data = package.setdefault("data", {})
    if isinstance(data.get("layer"), dict):
        return package
    applied_pages = []
    applied_blocks = 0
    skipped_blocks = 0
    added_chars = 0
    layer_streams = {}
    for page_info in data.get("pages", []):
        if not isinstance(page_info, dict):
            continue
        number = int(page_info.get("n", 0))
        if number < 1 or number > document.page_count:
            continue
        page = document[number - 1]
        added_on_page = 0
        before_streams = set(page.get_contents())
        for block in page_info.get("blocks", []):
            if not isinstance(block, dict):
                skipped_blocks += 1
                continue
            kind = str(block.get("kind", "text"))
            text = str(block.get("text", "") or "").strip()
            box = block.get("bbox")
            if kind not in TEXT_LAYER_KINDS or text == "" or not isinstance(box, list) or len(box) != 4:
                if kind != "image":
                    skipped_blocks += 1
                continue
            try:
                left, top, right, bottom = [float(value) for value in box]
            except (TypeError, ValueError):
                skipped_blocks += 1
                continue
            if not (0 <= left < right <= 1000 and 0 <= top < bottom <= 1000):
                skipped_blocks += 1
                continue
            rect = fitz.Rect(
                page.rect.x0 + left / 1000.0 * page.rect.width,
                page.rect.y0 + top / 1000.0 * page.rect.height,
                page.rect.x0 + right / 1000.0 * page.rect.width,
                page.rect.y0 + bottom / 1000.0 * page.rect.height,
            )
            if rect.width < 1 or rect.height < 1:
                skipped_blocks += 1
                continue
            tokens = layer_tokens(text)
            if len(tokens) == 0:
                skipped_blocks += 1
                continue
            places = []
            for size in range(11, 3, -1):
                places, fits = layer_placements(rect, tokens, size)
                if fits and len(places) > 0:
                    break
            if len(places) > 0:
                index = 0
                while index < len(places):
                    font, value, x, baseline = places[index]
                    chunk = value
                    end = x + fitz.get_text_length(value, fontname=font, fontsize=size)
                    follow = index + 1
                    while follow < len(places):
                        next_font, next_value, next_x, next_baseline = places[follow]
                        if next_font != font or abs(next_baseline - baseline) > 0.01 or abs(next_x - end) > 0.05:
                            break
                        chunk += next_value
                        end += fitz.get_text_length(next_value, fontname=font, fontsize=size)
                        follow += 1
                    # One stream per contiguous same-font run instead of one
                    # per glyph keeps the appended layer compact.
                    page.insert_text((x, baseline), chunk, fontname=font, fontsize=size, render_mode=3, overlay=True)
                    index = follow
                added_on_page += 1
                added_chars += len(text)
            else:
                skipped_blocks += 1
        if added_on_page > 0:
            applied_pages.append(number)
            applied_blocks += added_on_page
            new_streams = [xref for xref in page.get_contents() if xref not in before_streams]
            if new_streams:
                layer_streams[str(number)] = new_streams
    data["layer"] = {
        "format": 1,
        "font": "china-s+helv",
        "pages": applied_pages,
        "blocks": applied_blocks,
        "chars": added_chars,
        "skipped": skipped_blocks,
        "streams": layer_streams,
    }
    return package


def write_package(path, package_path, strip_from=None):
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
            prior_layer = None
            if ATTACHMENT_NAME in document.embfile_names():
                try:
                    prior_package = json.loads(document.embfile_get(ATTACHMENT_NAME).decode("utf-8"))
                    prior_layer = prior_package.get("data", {}).get("layer")
                except Exception:
                    prior_layer = None
                document.embfile_del(ATTACHMENT_NAME)
            # Add the invisible text layer before attaching the final package:
            # both changes then land in one incremental revision. Layer
            # failures are recorded in `layer` and never discard paid OCR data.
            try:
                package = ensure_fingerprints(document, package)
                if prior_layer is None and strip_from:
                    # An external split may have copied the parent's hidden
                    # streams without carrying its package. Detach only exact
                    # hidden-stream bytes recorded by the matched peer.
                    strip_copied_layer(document, strip_from)
                can_refresh = prior_layer is None or strip_previous_layer(document, prior_layer)
                if can_refresh:
                    package = add_invisible_text_layer(document, package)
                else:
                    # An older layer without recorded streams cannot be detached
                    # safely in an append-only revision. Keep its searchable
                    # text and mark it stale instead of duplicating it.
                    package.setdefault("data", {})["layer"] = {**prior_layer, "stale": True}
            except Exception as layer_error:
                package.setdefault("data", {})["layer"] = {
                    "format": 1, "pages": [], "blocks": 0, "chars": 0,
                    "error": "文字层生成失败：%s" % str(layer_error).splitlines()[-1],
                }
            raw = json.dumps(package, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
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
        return {"ok": True, "bytesBefore": len(original), "bytesAfter": len(updated), "package": package}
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


def remap_inherited_layer_streams(source_path, target_path, layer, start, end):
    """Find the copied hidden-layer streams under their new xrefs in the child.

    insert_pdf copies content stream bytes but renumbers objects. The parent
    layer records exactly which streams are ours, so matching those bytes
    against the child page's active contents recovers ownership without
    guessing or touching any original page stream. If any recorded page
    cannot be matched completely, return empty (the caller keeps the old
    conservative inherited metadata instead of leaving half a layer active).
    """
    streams = layer.get("streams") if isinstance(layer, dict) else None
    if not isinstance(streams, dict) or len(streams) == 0:
        return {}
    expected = []
    for parent_number in range(start, end + 1):
        raw = streams.get(str(parent_number))
        if isinstance(raw, list) and len(raw) > 0:
            expected.append(parent_number)
    if len(expected) == 0:
        return {}
    source_doc = fitz.open(source_path)
    target_doc = fitz.open(target_path)
    try:
        mapped = {}
        for parent_number in expected:
            local_number = parent_number - start + 1
            if local_number < 1 or local_number > target_doc.page_count:
                return {}
            wanted = set()
            for value in streams.get(str(parent_number), []):
                try:
                    wanted.add(source_doc.xref_stream(int(value)))
                except Exception:
                    return {}
            if len(wanted) == 0:
                return {}
            target_page = target_doc[local_number - 1]
            found = []
            for xref in target_page.get_contents():
                try:
                    if target_doc.xref_stream(xref) in wanted:
                        found.append(xref)
                except Exception:
                    continue
            if len(found) == 0:
                return {}
            mapped[str(local_number)] = found
        return mapped
    finally:
        source_doc.close()
        target_doc.close()


def inherit_to_part(source_path, target_path, start, end):
    """Copy the OCR package pages in [start,end] from a parent into one split.

    The splitter calls this right after writing the part. Page numbers are
    renumbered to 1..N for the child; the source anchor becomes the freshly
    saved child bytes. A parent's already-rendered hidden text is physically
    copied by insert_pdf; its new content-stream xrefs are recovered by
    matching the recorded parent streams' bytes, so a later re-recognition can
    detach only this plugin's old layer and rebuild it. The writer must not
    add the layer again while the metadata already exists.
    Returns True when a package was written, False when there is nothing to
    inherit. A corrupt parent package never breaks a split.
    """
    try:
        status = read_package(source_path)
    except Exception:
        return False
    if not status.get("ok"):
        return False
    parent = status["package"]
    data = parent.get("data") if isinstance(parent, dict) else None
    if not isinstance(data, dict) or not isinstance(data.get("pages"), list):
        return False
    child_data = copy.deepcopy(data)
    pages = []
    for page in data["pages"]:
        try:
            number = int(page.get("n", 0))
        except (AttributeError, TypeError, ValueError):
            continue
        if start <= number <= end:
            mapped = copy.deepcopy(page)
            mapped["n"] = number - start + 1
            pages.append(mapped)
    if not pages:
        return False
    pages.sort(key=lambda page: page["n"])
    child_data["pages"] = pages
    quality = child_data.get("quality") if isinstance(child_data.get("quality"), dict) else {}
    covered = len(pages)
    filled = sum(1 for page in pages if NumberInt(page.get("chars", 0)) > 0)
    quality = dict(quality)
    quality["coverage"] = round(filled / covered, 6) if covered else 0
    quality["needsReview"] = [page["n"] for page in pages if page.get("finish", "stop") != "stop"]
    child_data["quality"] = quality
    layer = child_data.get("layer")
    if isinstance(layer, dict):
        inherited = {key: value for key, value in layer.items() if key != "streams"}
        inherited["inherited"] = True
        inherited["streams"] = remap_inherited_layer_streams(source_path, target_path, layer, start, end)
        old_pages = layer.get("pages") if isinstance(layer.get("pages"), list) else []
        inherited["pages"] = [number - start + 1 for number in old_pages if start <= number <= end]
        child_data["layer"] = inherited
    with open(target_path, "rb") as handle:
        target_bytes = handle.read()
    child = {
        "format": parent.get("format", 1),
        "kind": parent.get("kind", "pdfdesk-ocr"),
        "anchor": {"bytes": len(target_bytes), "sha256": hashlib.sha256(target_bytes).hexdigest()},
        "data": child_data,
    }
    fd, temp_json = tempfile.mkstemp(prefix="pdfdesk-ocr-inherit-", suffix=".json")
    os.close(fd)
    try:
        with open(temp_json, "w", encoding="utf-8") as handle:
            json.dump(child, handle, ensure_ascii=False)
        result = write_package(target_path, temp_json)
        return bool(result.get("ok"))
    except Exception:
        return False
    finally:
        try:
            os.remove(temp_json)
        except OSError:
            pass


def NumberInt(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def main():
    try:
        if len(sys.argv) < 3:
            failure("usage", "usage: pdf_ocr_embed.py read <pdf> | write <pdf> <package.json>")
        command = sys.argv[1]
        if command == "read":
            emit(read_package(sys.argv[2]))
            return
        if command == "match" and len(sys.argv) >= 3:
            emit(match_packages(sys.argv[2], sys.argv[3:]))
            return
        if command == "fingerprints" and len(sys.argv) >= 3:
            document = open_pdf(sys.argv[2])
            try:
                if document.needs_pass:
                    failure("encrypted", "这个 PDF 受密码保护，无法读取页面指纹")
                emit({"ok": True, "pages": [page_fingerprint(page) for page in document]})
            finally:
                document.close()
            return
        if command == "ink" and len(sys.argv) >= 4:
            numbers = []
            for part in sys.argv[3].split(","):
                try:
                    number = int(part)
                except (TypeError, ValueError):
                    failure("bad-pages", "要检查的页码必须是整数")
                if number > 0 and number not in numbers:
                    numbers.append(number)
            emit(ink_pages(sys.argv[2], numbers))
            return
        if command == "write" and len(sys.argv) >= 4:
            emit(write_package(sys.argv[2], sys.argv[3], sys.argv[4:]))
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
