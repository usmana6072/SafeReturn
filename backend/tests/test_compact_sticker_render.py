import json
from pathlib import Path

import fitz
import pytest

from app.core.print_render import PrintUnavailable
from app.core.template_preview import render_synthetic

ROOT = Path(__file__).parents[1] / "print-assets"
MANIFEST = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))


def compact(english, urdu):
    return {
        "schema_version": 1,
        "renderer": "safereturn-vector-v1",
        "preset": "qr-only-v3",
        "symbol_mm": "15.00",
        "width_mm": "25.00",
        "height_mm": "20.00",
        "qr_x_mm": "5.00",
        "qr_y_mm": "4.50",
        "logo_mm": "2.00",
        "min_pitch_mm": "0.30",
        "font_pt": "4.50",
        "header": "",
        "english_lines": english,
        "urdu_lines": urdu,
        "asset_set_id": MANIFEST["candidate_asset_set_id"],
        "material_codes": ["vinyl"],
    }


def spec(english, urdu):
    logo_name = MANIFEST["candidate_logo_file"]
    return {
        "content": compact(english, urdu),
        "key": "compact-minimum",
        "version": 1,
        "purpose": "lost",
        "assets": {
            "font": {
                "path": str(ROOT / "Amiri-Regular.ttf"),
                "sha256": MANIFEST["files"]["Amiri-Regular.ttf"],
            },
            "logo": {
                "path": str(ROOT / logo_name),
                "sha256": MANIFEST["files"][logo_name],
            },
        },
    }


@pytest.mark.parametrize(
    "english,urdu",
    [([], []), (["SCAN TO CONTACT OWNER"], []), ([], ["مالک سے رابطے کے لیے اسکین کریں"]),
     (["SCAN TO CONTACT OWNER"], ["مالک سے رابطے کے لیے اسکین کریں"])],
)
def test_minimum_sticker_pdf_keeps_physical_geometry_and_shapes_urdu(english, urdu):
    pdf = render_synthetic(spec(english, urdu), str(ROOT))
    document = fitz.open(stream=pdf, filetype="pdf")
    drawings = document[0].get_drawings()
    dimensions = [
        (round(d["rect"].width / 72 * 25.4, 2), round(d["rect"].height / 72 * 25.4, 2))
        for d in drawings
        if d["type"] in {"s", "f"} and d["rect"].width > 30
    ]
    assert (25.0, 20.0) in dimensions
    assert (15.0, 15.0) in dimensions
    assert document.page_count == 1
    assert pdf.startswith(b"%PDF-")


def test_minimum_sticker_rejects_caption_that_cannot_fit_physical_width():
    with pytest.raises(PrintUnavailable, match="caption_overflow"):
        render_synthetic(spec(["W" * 120], []), str(ROOT))


def test_minimum_sticker_rejects_urdu_caption_that_cannot_fit_physical_width():
    with pytest.raises(PrintUnavailable, match="caption_overflow"):
        render_synthetic(spec([], ["مالک " * 12]), str(ROOT))


def test_compact_sample_fits_optional_heading_and_separated_bilingual_captions():
    from app.core.template_content import Content

    design = compact(["SCAN TO CONTACT OWNER"], ["مالک سے رابطے کے لیے اسکین کریں"])
    design.update(
        symbol_mm="15.00",
        width_mm="25.00",
        height_mm="30.00",
        qr_x_mm="5.00",
        qr_y_mm="6.18",
        logo_mm="2.00",
        header="SafeReturn",
    )
    Content.model_validate(design)
    pdf = render_synthetic(spec(design["english_lines"], design["urdu_lines"]) | {"content": design}, str(ROOT))
    document = fitz.open(stream=pdf, filetype="pdf")
    text = document[0].get_text()
    assert "SafeReturn" in text
    assert "SCAN TO CONTACT" in text
    assert "OWNER" in text


@pytest.mark.parametrize(
    "preset,width,height,symbol,qr_x,qr_y,english,urdu",
    [
        ("qr-only-v3", 20, 27, 15, 2.5, 5, ["SCAN"], []),
        ("qr-only-v4", 25, 30, 15, 5, 6.18, ["EMERGENCY CONTACT"], ["ہنگامی رابطہ"]),
        ("fixed-footer-v1", 40, 60, 20, 10, 28, ["SCAN TO OWNER"], []),
        ("fixed-footer-v2", 35, 55, 20, 7.5, 27, ["SCAN TO OWNER"], []),
    ],
)
def test_safe_return_banner_is_consistent_and_fits_supported_sticker_sizes(
    preset, width, height, symbol, qr_x, qr_y, english, urdu
):
    from app.core.print_render import (
        COMPACT_BANNER_TEXT,
        compact_banner_font_size,
        compact_banner_text_font_size,
    )
    from app.core.template_content import Content

    design = compact(english, urdu)
    design.update(
        preset=preset,
        width_mm=f"{width:.2f}",
        height_mm=f"{height:.2f}",
        symbol_mm=f"{symbol:.2f}",
        qr_x_mm=f"{qr_x:.2f}",
        qr_y_mm=f"{qr_y:.2f}",
        header="SafeReturn",
        logo_mm="2.00",
        font_pt="8.00" if preset.startswith("fixed-footer") else "4.50",
    )
    Content.model_validate(design)
    output = spec(english, urdu) | {"content": design}
    pdf = render_synthetic(output, str(ROOT))
    document = fitz.open(stream=pdf, filetype="pdf")
    page = document[0]
    text = page.get_text()
    assert "SafeReturn" in text
    font_name = "SR" + MANIFEST["files"]["Amiri-Regular.ttf"][:16]
    fitted_font_pt = compact_banner_font_size(
        COMPACT_BANNER_TEXT,
        font_name,
        width,
        height - qr_y - symbol,
    )
    expected_heading_size = compact_banner_text_font_size(fitted_font_pt)
    brand_spans = [
        span
        for block in page.get_text("dict")["blocks"]
        for line in block.get("lines", [])
        for span in line["spans"]
        if COMPACT_BANNER_TEXT in span["text"]
    ]
    assert brand_spans
    assert abs(brand_spans[0]["size"] - expected_heading_size) < 0.1
    for caption in english:
        assert caption in text
    drawings = page.get_drawings()
    teal = [
        drawing
        for drawing in drawings
        if drawing["fill"]
        and drawing["fill"][0] <= 0.01
        and abs(drawing["fill"][1] - 0.23) < 0.02
        and abs(drawing["fill"][2] - 0.24) < 0.02
    ]
    assert len(teal) == 1
    banner = teal[0]["rect"]
    assert abs(banner.width / 72 * 25.4 - (width - 4)) < 0.05
    assert banner.height / 72 * 25.4 >= 4
    assert banner.x0 / 72 * 25.4 >= 10 + 1.9
    assert pdf.startswith(b"%PDF-")
    assert document.page_count == 1
