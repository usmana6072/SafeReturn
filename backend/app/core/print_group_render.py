"""Two A4 documents driven by the same ordered, frozen production manifest."""

import hashlib
import io
import re
from functools import lru_cache
from unicodedata import bidirectional

from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.pdfdoc import PDFResourceDictionary
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from app.core.print_render import (
    LOCK,
    RENDERER,
    PrintUnavailable,
    SourceFont,
    asset_bytes,
    checked_logo,
    digest,
    draw_sticker_form,
    qr_symbol,
    urdu_run,
)

MAX_BYTES = 10_000_000
MAX_COPIES = 5000
MAX_ORDERS = 500
DELIVERY_FIELDS = (
    ("recipient_name", "Recipient"),
    ("phone", "Contact number"),
    ("address", "Delivery address"),
    ("city", "City"),
    ("province", "Province"),
    ("postal_code", "Postal code"),
)


class StickerCanvas(Canvas):
    def endForm(self, **attributes):
        # ReportLab records SVG transparency on the form object but its form
        # formatter omits ExtGState from the default resource dictionary.
        resources = PDFResourceDictionary()
        resources.basicFonts()
        resources.allProcs()
        resources.ExtGState = self._extgstate.getState()
        super().endForm(Resources=resources, **attributes)


def register_font(asset, asset_root):
    data = asset_bytes(asset, asset_root=asset_root)
    name = "SR" + asset["sha256"][:16]
    if name not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(name, io.BytesIO(data), shapable=True))
    return name, pdfmetrics.getFont(name), data, SourceFont(io.BytesIO(data))


def pdf(path, title, *, canvas_type=Canvas):
    canvas = canvas_type(
        str(path), pagesize=(210 * mm, 297 * mm), invariant=1, pageCompression=1
    )
    canvas.setTitle(title)
    canvas.setAuthor("SafeReturn")
    return canvas


def order_heading(canvas, order_number, y):
    canvas.setFillColorRGB(0.05, 0.15, 0.17)
    canvas.setFont("Helvetica-Bold", 11)
    canvas.drawCentredString(105 * mm, (y - 4) * mm, order_number)


def draw_label(canvas, text, font, x, y, size, max_width):
    name, registered, data, source = font
    if any(
        not ch.isspace() and ord(ch) not in registered.face.charToGlyph for ch in text
    ):
        raise PrintUnavailable("document_text_unrenderable")
    # Shape Urdu spans with the same font and HarfBuzz path as the stickers.
    # Keep Latin names, phone numbers and address numbers in their reading order.
    rtl = next(
        (
            bidirectional(c) in {"R", "AL"}
            for c in text
            if bidirectional(c) in {"L", "R", "AL"}
        ),
        False,
    )
    spans = re.findall(
        r"[\u0600-\u06ff]+(?: +[\u0600-\u06ff]+)*|[^\u0600-\u06ff]+", text
    )
    if rtl:
        spans.reverse()
    for span in spans:
        width = pdfmetrics.stringWidth(span, name, size)
        if any(bidirectional(c) in {"R", "AL"} for c in span):
            width = urdu_run(
                canvas, span, data, source, x, y, size, max_width, left_aligned=True
            )
        else:
            canvas.setFont(name, size)
            canvas.drawString(x, y, span)
        x += width


def sticker_document(path, orders, font_for, logo_for):
    canvas = pdf(
        path, "SafeReturn consolidated sticker printing", canvas_type=StickerCanvas
    )
    x, y, row_height = 10, 287, 0
    forms = set()
    rendered = []
    for order in orders:
        manifest = order["manifest"]
        if manifest["renderer"] != RENDERER:
            raise PrintUnavailable("unsupported_renderer")
        font = font_for(manifest["font"])
        name, registered, data, source = font
        logo = logo_for(manifest["logo"])
        first = manifest["occurrences"][0]
        if row_height:
            y -= row_height + 6
        if y - 15 - first["template"]["height_mm"] < 10:
            canvas.showPage()
            y = 287
        order_heading(canvas, order["order_number"], y)
        x, y, row_height = 10, y - 8, 0
        product = None
        copies = 0
        first_page = canvas.getPageNumber()
        for occurrence in manifest["occurrences"]:
            template = occurrence["template"]
            width, height = template["width_mm"], template["height_mm"]
            current = occurrence["product_id"], occurrence["product_title"]
            if width > 190 or height > 260:
                raise PrintUnavailable("sticker_page_overflow")
            if current != product:
                if row_height:
                    y -= row_height + 4
                if y - 7 - height < 10:
                    canvas.showPage()
                    order_heading(canvas, order["order_number"], 287)
                    y = 279
                x, row_height = 10, 0
                title = current[1]
                size = min(
                    9, 9 * 190 * mm / max(1, pdfmetrics.stringWidth(title, name, 9))
                )
                if size < 6:
                    raise PrintUnavailable("product_title_overflow")
                canvas.setFillColorRGB(0.05, 0.15, 0.17)
                draw_label(canvas, title, font, 10 * mm, (y - 4) * mm, size, 190 * mm)
                y -= 7
                product = current
            form = digest(
                {
                    "url": occurrence["url"],
                    "template": template,
                    "font": manifest["font"],
                    "logo": manifest["logo"],
                }
            )
            if form not in forms:
                code = qr_symbol(occurrence["url"])
                matrix = list(code.matrix)
                pitch = template["symbol_mm"] / (len(matrix) + 8)
                if pitch < template["min_pitch_mm"] or code.version > 6:
                    raise PrintUnavailable("qr_density_unapproved")
                draw_sticker_form(
                    canvas,
                    form,
                    template,
                    matrix,
                    pitch,
                    name,
                    registered,
                    data,
                    source,
                    logo,
                )
                forms.add(form)
            for _ in range(occurrence["copies"]):
                if x + width > 200:
                    x, y, row_height = 10, y - row_height - 5, 0
                if y - height < 10:
                    canvas.showPage()
                    order_heading(canvas, order["order_number"], 287)
                    x, y, row_height = 10, 279, 0
                canvas.saveState()
                canvas.translate(x * mm, (y - height) * mm)
                canvas.doForm(form)
                canvas.restoreState()
                x += width + 5
                row_height = max(row_height, height)
                copies += 1
        rendered.append((order["order_id"], copies, first_page, canvas.getPageNumber()))
    canvas.save()
    return rendered


def wrapped_lines(value, name):
    lines = []
    for word in value.split():
        if pdfmetrics.stringWidth(word, name, 11) > 143 * mm:
            raise PrintUnavailable("delivery_text_overflow")
        candidate = lines[-1] + " " + word if lines else word
        if lines and pdfmetrics.stringWidth(candidate, name, 11) <= 143 * mm:
            lines[-1] = candidate
        else:
            lines.append(word)
    return lines


def delivery_document(path, orders, font_for):
    canvas = pdf(path, "SafeReturn consolidated delivery information")
    rendered = []
    y = 287
    for order in orders:
        font = font_for(order["manifest"]["font"])
        fields = [
            (label, wrapped_lines(order["delivery"][key], font[0]))
            for key, label in DELIVERY_FIELDS
            if order["delivery"].get(key)
        ]
        fields.append(("Sticker copies", [str(order["copy_count"])]))
        height = 14 + sum(5 * len(lines) + 1 for _, lines in fields)
        if height > 277:
            raise PrintUnavailable("delivery_section_overflow")
        if y - height < 10:
            canvas.showPage()
            y = 287
        order_heading(canvas, order["order_number"], y)
        y -= 10
        for label, lines in fields:
            canvas.setFont("Helvetica-Bold", 9)
            canvas.drawString(12 * mm, y * mm, label)
            for line in lines:
                draw_label(canvas, line, font, 55 * mm, y * mm, 11, 143 * mm)
                y -= 5
            y -= 1
        canvas.setStrokeColorRGB(0.75, 0.82, 0.82)
        canvas.line(10 * mm, y * mm, 200 * mm, y * mm)
        y -= 4
        rendered.append(order["order_id"])
    canvas.save()
    return rendered


def render_group(stickers, delivery, orders, *, asset_root=None):
    expected = [(order["order_id"], order["copy_count"]) for order in orders]
    ids = [oid for oid, _ in expected]
    if (
        not orders
        or len(orders) > MAX_ORDERS
        or len(set(ids)) != len(ids)
        or sum(n for _, n in expected) > MAX_COPIES
    ):
        raise PrintUnavailable("group_capacity_exceeded")

    @lru_cache(maxsize=8)
    def font(key, sha):
        return register_font({"path": key, "sha256": sha}, asset_root)

    @lru_cache(maxsize=8)
    def logo(key, sha):
        return checked_logo(
            asset_bytes({"path": key, "sha256": sha}, asset_root=asset_root)
        )

    with LOCK:
        placed = sticker_document(
            stickers,
            orders,
            lambda a: font(a["path"], a["sha256"]),
            lambda a: logo(a["path"], a["sha256"]),
        )
        delivered = delivery_document(
            delivery, orders, lambda a: font(a["path"], a["sha256"])
        )
    if [entry[:2] for entry in placed] != expected or delivered != ids:
        raise PrintUnavailable("group_manifest_mismatch")

    result = {}
    for kind, path in (("stickers", stickers), ("delivery", delivery)):
        size = path.stat().st_size
        if not 0 < size <= MAX_BYTES:
            raise PrintUnavailable("group_artifact_too_large")
        with path.open("rb") as file:
            result[kind] = (hashlib.file_digest(file, "sha256").hexdigest(), size)
    return result
