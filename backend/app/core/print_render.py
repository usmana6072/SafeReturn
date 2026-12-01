"""Locked, fingerprinted vector label rendering; no activation-credential access."""

import hashlib
import io
import json
import math
import re
import threading
from pathlib import Path, PurePosixPath
from typing import Literal
from urllib.parse import urlsplit

import segno
import uharfbuzz as hb
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont as SourceFont
from lxml import etree
from pydantic import BaseModel, ConfigDict, Field, model_validator
from reportlab.graphics import renderPDF
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from svglib.svglib import svg2rlg

from app.core.public_site import (
    PREVIOUS_WEB_HOSTS,
    PUBLIC_WEB_ORIGIN,
    canonical_web_origin,
)

COMPACT_BANNER_MIN_FONT_PT = 12.0
COMPACT_BANNER_MAX_FONT_PT = 24.0
COMPACT_BANNER_SCALE = 1.4
COMPACT_BANNER_GAP_MM = 0.5
COMPACT_BANNER_TOP_MM = 0.5
COMPACT_BANNER_NARROW_MIN_FONT_PT = 8.0
COMPACT_BANNER_TEXT_REDUCTION_PT = 3.0
COMPACT_BANNER_TEXT_MIN_FONT_PT = 6.0
COMPACT_BANNER_CLEARANCE_MM = (
    COMPACT_BANNER_GAP_MM
    + COMPACT_BANNER_TOP_MM
    + COMPACT_BANNER_SCALE * COMPACT_BANNER_MIN_FONT_PT / 2.8346456693
)
COMPACT_BANNER_TEXT = "SafeReturn"


class OutlinePen(BasePen):
    def __init__(self, glyphset, path):
        super().__init__(glyphset)
        self.path = path

    def _moveTo(self, p):
        self.path.moveTo(*p)

    def _lineTo(self, p):
        self.path.lineTo(*p)

    def _curveToOne(self, a, b, c):
        self.path.curveTo(*a, *b, *c)

    def _closePath(self):
        self.path.close()

    def _endPath(self):
        pass


def urdu_run(c, text, font_data, font_source, x, y, size, max_width):
    # Captions are separate Urdu runs. Mixed Latin/Urdu lines need approved bidi layouts.
    if re.search("[A-Za-z0-9]", text):
        raise PrintUnavailable("mixed_direction_caption")
    face = hb.Face(font_data)
    font = hb.Font(face)
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    buf.direction = "rtl"
    buf.language = "ur"
    hb.shape(font, buf, {"kern": True})
    width = sum(p.x_advance for p in buf.glyph_positions) * size / face.upem
    if width > max_width:
        raise PrintUnavailable("caption_overflow")
    glyphset = font_source.getGlyphSet()
    names = font_source.getGlyphOrder()
    cursor = x - width / 2
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        if info.codepoint == 0:
            raise PrintUnavailable("missing_urdu_glyph")
        c.saveState()
        c.translate(
            cursor + pos.x_offset * size / face.upem,
            y + pos.y_offset * size / face.upem,
        )
        c.scale(size / face.upem, size / face.upem)
        path = c.beginPath()
        glyphset[names[info.codepoint]].draw(OutlinePen(glyphset, path))
        c.drawPath(path, fill=1, stroke=0)
        c.restoreState()
        cursor += pos.x_advance * size / face.upem
    return width


RENDERER = "safereturn-vector-v1"
LOCK = threading.Lock()


class PrintUnavailable(ValueError):
    pass


class Closed(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class Asset(Closed):
    path: str
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class Template(Closed):
    key: str = Field(pattern=r"^[a-zA-Z0-9._-]{3,80}$")
    version: int = Field(ge=1)
    tag_type: Literal["lost", "ice"]
    preset: Literal["fixed-footer-v1", "fixed-footer-v2", "qr-only-v3", "qr-only-v4"] = "fixed-footer-v1"
    symbol_mm: float = Field(ge=15, le=100)
    width_mm: float = Field(ge=20, le=190)
    height_mm: float = Field(ge=20, le=270)
    qr_x_mm: float = Field(ge=0.5)
    qr_y_mm: float = Field(ge=0.3)
    top_clearance_mm: float = 12
    logo_mm: float = Field(gt=0, le=6)
    min_pitch_mm: float = Field(ge=0.3)
    font_pt: float = Field(ge=4.5, le=14)
    header: str = Field(max_length=50)
    english_lines: list[str] = Field(max_length=4)
    urdu_lines: list[str] = Field(max_length=4)

    @model_validator(mode="after")
    def geometry(self):
        if self.preset in {"qr-only-v3", "qr-only-v4"}:
            if self.qr_x_mm + self.symbol_mm > self.width_mm - 0.5:
                raise ValueError("QR side margin")
            if self.qr_y_mm + self.symbol_mm > self.height_mm - 0.5:
                raise ValueError("QR top margin")
            if self.logo_mm > min(6, self.symbol_mm * 0.15):
                raise ValueError("QR center logo size")
            if self.preset == "qr-only-v4" and self.header != COMPACT_BANNER_TEXT:
                raise ValueError("Compact banner heading")
            if self.header:
                header_clearance = (
                    COMPACT_BANNER_CLEARANCE_MM
                    if self.header == COMPACT_BANNER_TEXT
                    else 0.5 + 1.05 * self.font_pt / 2.8346456693
                )
                if self.height_mm - self.qr_y_mm - self.symbol_mm < header_clearance:
                    raise ValueError("Header layout")
            line_count = len(self.english_lines) + len(self.urdu_lines)
            caption_height = line_count * self.font_pt / 2.8346456693
            caption_gap = 0.2 if line_count else 0
            language_gap = 0.6 if self.english_lines and self.urdu_lines else 0
            if self.qr_y_mm < 0.3 + caption_gap + caption_height + language_gap:
                raise ValueError("Caption layout")
        else:
            if not self.header:
                raise ValueError("Legacy fixed-footer heading required")
            if self.symbol_mm < 20 or self.width_mm < 30 or self.height_mm < 50:
                raise ValueError("Legacy fixed-footer minimum dimensions")
            if self.qr_x_mm < 4 or self.qr_y_mm < 13 or self.font_pt < 8:
                raise ValueError("Legacy fixed-footer geometry")
            if self.qr_x_mm + self.symbol_mm > self.width_mm - 4:
                raise ValueError("QR side margin")
            if self.qr_y_mm + self.symbol_mm > self.height_mm - self.top_clearance_mm:
                raise ValueError("QR top clearance")
            line_count = len(self.english_lines) + len(self.urdu_lines)
            if line_count and self.qr_y_mm - 4 - self.font_pt * 1.5 / 2.8346456693 * (line_count - 1) < 4:
                raise ValueError("Caption layout")
        return self


class Bundle(Closed):
    renderer: Literal["safereturn-vector-v1"]
    approval_ref: str = Field(min_length=4, max_length=160)
    origin: str
    font: Asset
    logo: Asset
    templates: list[Template] = Field(min_length=2, max_length=20)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def asset_bytes(asset, *, asset_root=None):
    try:
        path = Path(asset["path"])
        frozen_path = PurePosixPath(asset["path"])
        if asset_root and frozen_path.parent == PurePosixPath("/app/print-assets"):
            root = Path(asset_root).resolve()
            path = (root / frozen_path.name).resolve()
            if not path.is_relative_to(root):
                raise ValueError()
        data = path.read_bytes()
        if len(data) > 5_000_000 or hashlib.sha256(data).hexdigest() != asset["sha256"]:
            raise ValueError()
        return data
    except (OSError, ValueError):
        raise PrintUnavailable("asset_unavailable") from None


def load_bundle(settings):
    if not settings.print_enabled or not settings.print_template_bundle_path:
        raise PrintUnavailable("print_not_configured")
    try:
        p = Path(settings.print_template_bundle_path)
        if p.stat().st_size > 100000:
            raise ValueError()
        data = p.read_bytes()
        if hashlib.sha256(data).hexdigest() != settings.print_template_bundle_sha256:
            raise ValueError()
        b = Bundle.model_validate_json(data).model_dump(exclude_defaults=True)
        u = urlsplit(b["origin"])
        if (
            u.scheme != "https"
            or not u.hostname
            or u.username
            or u.password
            or u.path not in ("", "/")
            or u.query
            or u.fragment
        ):
            raise ValueError()
        b["origin"] = b["origin"].rstrip("/")
        for name in ("font", "logo"):
            q = Path(b[name]["path"])
            b[name]["path"] = str(q if q.is_absolute() else (p.parent / q).resolve())
            asset_bytes(b[name])
        signatures = set()
        for t in b["templates"]:
            signature = (t["key"], t["version"], t["tag_type"], t["symbol_mm"])
            if signature in signatures:
                raise ValueError()
            signatures.add(signature)
            top_clearance = t.get("top_clearance_mm", 12)
            preset = t.get("preset", "fixed-footer-v1")
            compact = preset in {"qr-only-v3", "qr-only-v4"}
            required_top_clearance = (
                COMPACT_BANNER_CLEARANCE_MM
                if preset == "qr-only-v4"
                else 0.5 if compact else top_clearance
            )
            if (
                t["qr_x_mm"] + t["symbol_mm"] > t["width_mm"] - (0.5 if compact else 4)
                or t["qr_y_mm"] + t["symbol_mm"]
                > t["height_mm"] - required_top_clearance
                or t["logo_mm"] > t["symbol_mm"] * 0.15
            ):
                raise ValueError()
        return b
    except (OSError, ValueError):
        raise PrintUnavailable("invalid_template_bundle") from None


def build_manifest(bundle, rows):
    if not rows or sum(int(r["copies"]) for r in rows) > 5000:
        raise PrintUnavailable("invalid_occurrences")
    result = {
        "renderer": RENDERER,
        "approval_ref": bundle["approval_ref"],
        "font": bundle["font"],
        "logo": bundle["logo"],
        "occurrences": [],
    }
    for r in rows:
        matches = [
            t
            for t in bundle["templates"]
            if t["key"] == r["template_key"]
            and t["version"] == r["template_version"]
            and t["tag_type"] == r["tag_type"]
            and t["symbol_mm"] == float(r["size_mm"])
        ]
        if len(matches) != 1 or not re.fullmatch(
            r"[A-Za-z0-9_-]{16,80}", r["public_token"]
        ):
            raise PrintUnavailable("template_binding_unavailable")
        result["occurrences"].append(
            {
                "use_id": str(r["use_id"]),
                "qr_id": str(r["qr_id"]),
                "copies": int(r["copies"]),
                "template": matches[0],
                "url": bundle["origin"] + "/q/" + r["public_token"],
                **(
                    {
                        "product_id": str(r["product_id"]),
                        "product_title": str(r["product_title"]),
                    }
                    if r.get("product_id") is not None
                    and r.get("product_title") is not None
                    else {}
                ),
            }
        )
    return result


LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
RETIRED_QR_HOSTS = LOOPBACK_HOSTS | PREVIOUS_WEB_HOSTS


def has_retired_qr_origin(manifest):
    return any(
        urlsplit(item["url"]).hostname in RETIRED_QR_HOSTS
        for item in manifest["occurrences"]
    )


def use_public_qr_origin(manifest, public_origin):
    """Replace retired QR destinations while preserving the frozen print spec."""
    if not has_retired_qr_origin(manifest):
        return manifest
    origin = canonical_web_origin((public_origin or PUBLIC_WEB_ORIGIN).rstrip("/"))
    try:
        parsed = urlsplit(origin)
        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or "." not in parsed.hostname
            or parsed.hostname in LOOPBACK_HOSTS | {"example.com", "your-safereturn-domain.com"}
            or parsed.username
            or parsed.password
            or parsed.path
            or parsed.query
            or parsed.fragment
            or not re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]+)?", origin)
            or parsed.port == 0
        ):
            raise ValueError()
    except ValueError:
        raise PrintUnavailable("public_qr_origin_required") from None
    occurrences = []
    for item in manifest["occurrences"]:
        url = urlsplit(item["url"])
        if url.hostname in RETIRED_QR_HOSTS:
            if not re.fullmatch(r"/q/[A-Za-z0-9_-]{16,80}", url.path) or url.query or url.fragment:
                raise PrintUnavailable("invalid_qr_destination")
            item = {**item, "url": origin + url.path}
        occurrences.append(item)
    return {**manifest, "occurrences": occurrences}


def qr_symbol(url):
    code = segno.make(url, error="q", micro=False, boost_error=False)
    if code.version <= 6:
        return code
    origin, separator, token = url.partition("/q/")
    if separator and re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]+)?", origin):
        # The scheme and hostname are case-insensitive. QR alphanumeric mode
        # saves space there while byte mode preserves the path and token case.
        return segno.make(
            [origin.upper(), separator + token], error="q", micro=False, boost_error=False
        )
    return code


def compact_banner_font_size(text, font_name, width_mm, top_space_mm):
    """Fit the fixed compact banner heading to its available physical space."""
    vertical_limit = (
        (top_space_mm - COMPACT_BANNER_GAP_MM - COMPACT_BANNER_TOP_MM)
        * 2.8346456693
        / COMPACT_BANNER_SCALE
    )
    low = COMPACT_BANNER_NARROW_MIN_FONT_PT
    high = min(COMPACT_BANNER_MAX_FONT_PT, vertical_limit)
    # Keep a further 1 mm of text inset inside the banner on each side.
    max_width = (width_mm - 6) * mm
    if high < low or pdfmetrics.stringWidth(text, font_name, low) > max_width:
        raise PrintUnavailable("header_layout")
    for _ in range(24):
        mid = (low + high) / 2
        if pdfmetrics.stringWidth(text, font_name, mid) <= max_width:
            low = mid
        else:
            high = mid
    return math.floor(low * 100) / 100


def compact_banner_text_font_size(fitted_font_pt):
    return max(
        COMPACT_BANNER_TEXT_MIN_FONT_PT,
        fitted_font_pt - COMPACT_BANNER_TEXT_REDUCTION_PT,
    )


def draw_compact_banner(c, font_name, width_mm, height_mm, top_space_mm):
    """Draw the same padded, full-width brand banner for every SafeReturn preset."""
    fitted_font_pt = compact_banner_font_size(
        COMPACT_BANNER_TEXT, font_name, width_mm, top_space_mm
    )
    text_font_pt = compact_banner_text_font_size(fitted_font_pt)
    banner_height = fitted_font_pt / mm * COMPACT_BANNER_SCALE
    banner_bottom = height_mm - top_space_mm + COMPACT_BANNER_GAP_MM
    c.setFillColorRGB(0.0, 0.23, 0.24)
    c.rect(
        2 * mm,
        banner_bottom * mm,
        (width_mm - 4) * mm,
        banner_height * mm,
        stroke=0,
        fill=1,
    )
    c.setFillColorRGB(1, 1, 1)
    c.setFont(font_name, text_font_pt)
    ascent, descent = pdfmetrics.getAscentDescent(font_name, text_font_pt)
    text_height_mm = (ascent - descent) / mm
    baseline_mm = (
        banner_bottom + (banner_height - text_height_mm) / 2 - descent / mm
    )
    c.drawCentredString(width_mm * mm / 2, baseline_mm * mm, COMPACT_BANNER_TEXT)


def checked_logo(data):
    root = etree.fromstring(
        data, etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False)
    )
    # Deliberately small vector subset: no scripts, images, external assets or CSS URLs.
    if b"<!DOCTYPE" in data.upper() or b"<!ENTITY" in data.upper():
        raise PrintUnavailable("unsafe_logo")
    for e in root.iter():
        if etree.QName(e).localname not in {
            "svg",
            "g",
            "path",
            "rect",
            "circle",
            "ellipse",
            "polygon",
            "polyline",
            "line",
        }:
            raise PrintUnavailable("unsafe_logo")
        for k, v in e.attrib.items():
            if "href" in k or k.lower().startswith("on") or "url(" in v.lower():
                raise PrintUnavailable("unsafe_logo")
    return svg2rlg(io.BytesIO(data))


def draw_product_heading(c, title, font_name, font):
    """Draw a compact full-width sheet heading without changing sticker art."""
    if not title or any(ord(char) not in font.face.charToGlyph for char in title):
        raise PrintUnavailable("product_title_unrenderable")
    max_width = 186 * mm
    low, high = 5.0, 10.0
    if pdfmetrics.stringWidth(title, font_name, low) > max_width:
        raise PrintUnavailable("product_title_overflow")
    for _ in range(20):
        middle = (low + high) / 2
        if pdfmetrics.stringWidth(title, font_name, middle) <= max_width:
            low = middle
        else:
            high = middle
    c.setFillColorRGB(0.03, 0.22, 0.23)
    c.rect(10 * mm, 0, 190 * mm, 8 * mm, stroke=0, fill=1)
    c.setFillColorRGB(1, 1, 1)
    c.setFont(font_name, low)
    c.drawString(12 * mm, 2.35 * mm, title)


def render_pdf(manifest, *, asset_root=None):
    if manifest.get("renderer") != RENDERER:
        raise PrintUnavailable("unsupported_renderer")
    with LOCK:
        font_data = asset_bytes(manifest["font"], asset_root=asset_root)
        logo = checked_logo(asset_bytes(manifest["logo"], asset_root=asset_root))
        font_name = "SR" + manifest["font"]["sha256"][:16]
        if font_name not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(
                TTFont(font_name, io.BytesIO(font_data), shapable=True)
            )
        font = pdfmetrics.getFont(font_name)
        source = SourceFont(io.BytesIO(font_data))
        buffer = io.BytesIO()
        c = Canvas(
            buffer, pagesize=(210 * mm, 297 * mm), pageCompression=1, invariant=1
        )
        c.setTitle("SafeReturn private print")
        c.setAuthor("SafeReturn")
        c.setCreator(RENDERER)
        x = 10
        y = 287
        row_height = 0
        forms = {}
        counts = {"lost": 0, "ice": 0}
        placements = []
        last_product_id = None
        for occurrence in manifest["occurrences"]:
            product_id = occurrence.get("product_id")
            if product_id is not None and product_id != last_product_id:
                if x != 10 or row_height:
                    x = 10
                    y -= row_height + 5
                    row_height = 0
                if y - 12 - occurrence["template"]["height_mm"] < 10:
                    c.showPage()
                    x = 10
                    y = 287
                    row_height = 0
                c.saveState()
                c.translate(0, (y - 8) * mm)
                draw_product_heading(
                    c, occurrence["product_title"], font_name, font
                )
                c.restoreState()
                y -= 12
                last_product_id = product_id
            t = occurrence["template"]
            width = t["width_mm"]
            height = t["height_mm"]
            url = occurrence["url"]
            code = qr_symbol(url)
            matrix = list(code.matrix)
            n = len(matrix)
            pitch = t["symbol_mm"] / (n + 8)
            if pitch < t["min_pitch_mm"] or code.version > 6:
                raise PrintUnavailable("qr_density_unapproved")
            if t["tag_type"] not in counts:
                raise PrintUnavailable("invalid_tag_type")
            form = digest({"url": url, "template": t})
            if form not in forms:
                c.beginForm(form, 0, 0, width * mm, height * mm)
                c.setStrokeColorRGB(0.1, 0.15, 0.17)
                c.setLineWidth(0.3)
                c.rect(0, 0, width * mm, height * mm)
                preset = t.get("preset", "fixed-footer-v1")
                qr_only = preset in {"qr-only-v3", "qr-only-v4"}
                branded_header = t["header"] == COMPACT_BANNER_TEXT
                if branded_header:
                    draw_compact_banner(
                        c,
                        font_name,
                        width,
                        height,
                        height - t["qr_y_mm"] - t["symbol_mm"],
                    )
                elif not qr_only:
                    compact_header = t.get("top_clearance_mm", 12) == 8
                    c.setFillColorRGB(0.03, 0.22, 0.23) if t[
                        "tag_type"
                    ] == "lost" else c.setFillColorRGB(0.5, 0.1, 0.12)
                    c.rect(
                        2 * mm,
                        (height - (7 if compact_header else 9)) * mm,
                        (width - 4) * mm,
                        (5 if compact_header else 7) * mm,
                        stroke=0,
                        fill=1,
                    )
                    c.setFillColorRGB(1, 1, 1)
                    c.setFont(font_name, t["font_pt"])
                    if (
                        pdfmetrics.stringWidth(t["header"], font_name, t["font_pt"])
                        > (width - 8) * mm
                    ):
                        raise PrintUnavailable("header_overflow")
                    c.drawCentredString(
                        width * mm / 2,
                        (height - (4.5 if compact_header else 6.5)) * mm,
                        t["header"],
                    )
                elif t["header"]:
                    c.setFillColorRGB(0.05, 0.08, 0.1)
                    c.setFont(font_name, t["font_pt"])
                    if (
                        pdfmetrics.stringWidth(t["header"], font_name, t["font_pt"])
                        > (width - 1) * mm
                    ):
                        raise PrintUnavailable("header_overflow")
                    header_y = height - 0.3 - t["font_pt"] / mm * 0.85
                    c.drawCentredString(width * mm / 2, header_y * mm, t["header"])
                qx = t["qr_x_mm"]
                qy = t["qr_y_mm"]
                size = t["symbol_mm"]
                c.setFillColorRGB(1, 1, 1)
                c.rect(qx * mm, qy * mm, size * mm, size * mm, stroke=0, fill=1)
                c.setFillColorRGB(0, 0, 0)
                path = c.beginPath()
                for j, row in enumerate(matrix):
                    for i, dark in enumerate(row):
                        if dark:
                            path.rect(
                                (qx + (i + 4) * pitch) * mm,
                                (qy + (n - j + 3) * pitch) * mm,
                                pitch * mm,
                                pitch * mm,
                            )
                c.drawPath(path, stroke=0, fill=1)
                ls = t["logo_mm"]
                cx = (qx + size / 2 - ls / 2) * mm
                cy = (qy + size / 2 - ls / 2) * mm
                c.setFillColorRGB(1, 1, 1)
                c.rect(cx, cy, ls * mm, ls * mm, stroke=0, fill=1)
                c.saveState()
                c.translate(cx, cy)
                c.scale(ls * mm / logo.width, ls * mm / logo.height)
                renderPDF.draw(logo, c, 0, 0)
                c.restoreState()
                leading = t["font_pt"] / mm * (1 if qr_only else 1.5)
                yy = qy - (0.2 + t["font_pt"] / mm * 0.85 if qr_only else 4)
                c.setFillColorRGB(0.05, 0.08, 0.1)
                # QR-only layouts skip the header block above, so set the
                # configured caption font here for every preset.
                c.setFont(font_name, t["font_pt"])
                captions = [(s, False) for s in t["english_lines"]] + [
                    (s, True) for s in t["urdu_lines"]
                ]
                for index, (text, rtl) in enumerate(captions):
                    if (
                        qr_only
                        and t["english_lines"]
                        and t["urdu_lines"]
                        and index == len(t["english_lines"])
                    ):
                        yy -= 0.6
                    if yy < (0.3 if qr_only else 4) or any(
                        ord(ch) not in font.face.charToGlyph
                        for ch in text
                        if not ch.isspace()
                    ):
                        raise PrintUnavailable("caption_unrenderable")
                    if rtl:
                        urdu_run(
                            c,
                            text,
                            font_data,
                            source,
                            width * mm / 2,
                            yy * mm,
                            t["font_pt"],
                            (width - 1 if qr_only else width - 8) * mm,
                        )
                    else:
                        if (
                            pdfmetrics.stringWidth(text, font_name, t["font_pt"])
                            > (width - 1 if qr_only else width - 8) * mm
                        ):
                            raise PrintUnavailable("caption_overflow")
                        c.drawCentredString(width * mm / 2, yy * mm, text)
                    yy -= leading
                c.endForm()
                forms[form] = True
            for _ in range(occurrence["copies"]):
                if x + width > 200:
                    x = 10
                    y -= row_height + 5
                    row_height = 0
                if y - height < 10:
                    c.showPage()
                    x = 10
                    y = 287
                    row_height = 0
                c.saveState()
                c.translate(x * mm, (y - height) * mm)
                c.doForm(form)
                c.restoreState()
                placements.append(
                    {
                        "tag_type": t["tag_type"],
                        "qr_id": occurrence["qr_id"],
                        "symbol_mm": t["symbol_mm"],
                    }
                )
                counts[t["tag_type"]] += 1
                x += width + 5
                row_height = max(row_height, height)
        if manifest["approval_ref"].startswith("SYNTHETIC"):
            c.setFont("Helvetica", 8)
            c.setFillColorRGB(0.6, 0.1, 0.1)
            c.drawString(
                10 * mm,
                5 * mm,
                "SYNTHETIC TEST - NOT APPROVED FOR PRODUCTION. Print actual size; physical QA required.",
            )
        c.save()
        data = buffer.getvalue()
        if len(data) > 20_000_000:
            raise PrintUnavailable("artifact_too_large")
        return data, {
            "counts": counts,
            "placements": placements,
            "sha256": hashlib.sha256(data).hexdigest(),
            "bytes": len(data),
        }
