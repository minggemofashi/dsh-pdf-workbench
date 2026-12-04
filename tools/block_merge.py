"""Merge text blocks that PyMuPDF split but that print on the same paragraph.

A paragraph line that ends with a formula is often emitted as two overlapping
blocks (the formula glyphs get their own block), e.g. Serre c02 p2:

    b-0002-11  y=0.511 h=0.020  "Let us be given p1 and p2 in matrix form: ..."
    b-0002-12  y=0.522 h=0.029  "V1 + V2 is then given by"

Their boxes overlap by 45% of the smaller height. Placed independently, the two
translations are drawn on top of each other and the lower one is clipped — the
reported "overlap / content not inside its own block" bug. Merging them gives
one block with one paragraph, one room and one baseline.
"""

# Two boxes must share at least this share of the smaller height to be one
# print line group. Ordinary consecutive lines do not overlap at all (0%).
MIN_HEIGHT_OVERLAP = 0.30
# ... and at least this share of the smaller width, so two columns never merge.
MIN_WIDTH_OVERLAP = 0.15


def _overlaps(first, second):
    ax, ay, aw, ah = [float(v) for v in first.get("bbox") or [0, 0, 1, 1]]
    bx, by, bw, bh = [float(v) for v in second.get("bbox") or [0, 0, 1, 1]]
    if aw <= 0 or ah <= 0 or bw <= 0 or bh <= 0:
        return False
    height = min(ay + ah, by + bh) - max(ay, by)
    width = min(ax + aw, bx + bw) - max(ax, bx)
    return height > MIN_HEIGHT_OVERLAP * min(ah, bh) and width > MIN_WIDTH_OVERLAP * min(aw, bw)


def _merge(first, second):
    upper, lower = (first, second) if float(first["bbox"][1]) <= float(second["bbox"][1]) else (second, first)
    ax, ay, aw, ah = [float(v) for v in upper["bbox"]]
    bx, by, bw, bh = [float(v) for v in lower["bbox"]]
    merged = dict(upper)
    merged["bbox"] = [min(ax, bx), min(ay, by), max(ax + aw, bx + bw) - min(ax, bx), max(ay + ah, by + bh) - min(ay, by)]
    merged["text"] = (str(upper.get("text") or "") + " " + str(lower.get("text") or "")).strip()
    if "md" in upper or "md" in lower:
        left = str(upper.get("md") or "").strip()
        right = str(lower.get("md") or "").strip()
        merged["md"] = (left + " " + right).strip()
    baselines = [float(v) for v in (upper.get("firstBaseline"), lower.get("firstBaseline")) if v is not None and float(v) > 0]
    if baselines:
        merged["firstBaseline"] = min(baselines)
    leading = float(upper.get("leading") or 0.0)
    if leading <= 0:
        leading = float(lower.get("leading") or 0.0)
    merged["leading"] = leading
    merged["lines"] = int(upper.get("lines") or 0) + int(lower.get("lines") or 0)
    upper_len = len(str(upper.get("text") or ""))
    lower_len = len(str(lower.get("text") or ""))
    total = upper_len + lower_len
    if total > 0:
        merged["size"] = (float(upper.get("size") or 1.0) * upper_len + float(lower.get("size") or 1.0) * lower_len) / total
    merged["kind"] = "paragraph" if "paragraph" in (upper.get("kind"), lower.get("kind")) else upper.get("kind", "paragraph")
    merged["align"] = upper.get("align") or lower.get("align") or "left"
    merged["font"] = upper.get("font") or lower.get("font") or ""
    ids = list(upper.get("mergedIds") or ([upper["id"]] if upper.get("id") else []))
    for item in lower.get("mergedIds") or ([lower["id"]] if lower.get("id") else []):
        if item not in ids:
            ids.append(item)
    if ids:
        merged["mergedIds"] = ids
    return merged


def merge_overlapping_blocks(blocks):
    """Return blocks with overlapping same-column text merged, top to bottom."""
    items = [dict(block) for block in (blocks or []) if isinstance(block, dict)]
    items.sort(key=lambda item: (float(item["bbox"][1]) if item.get("bbox") else 0.0,
                                 float(item["bbox"][0]) if item.get("bbox") else 0.0))
    changed = True
    while changed:
        changed = False
        for index in range(len(items)):
            for other in range(index + 1, len(items)):
                if not _overlaps(items[index], items[other]):
                    continue
                items[index] = _merge(items[index], items[other])
                del items[other]
                changed = True
                break
            if changed:
                break
    items.sort(key=lambda item: (float(item["bbox"][1]) if item.get("bbox") else 0.0,
                                 float(item["bbox"][0]) if item.get("bbox") else 0.0))
    return items
