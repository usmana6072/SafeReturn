"""Synthetic vector/geometry/Urdu/QR checks, never physical print approval."""

import io
from uuid import uuid4

import fitz
import pytest
import zxingcpp
from PIL import Image
from print_fixture import ROOT, bundle
from pypdf import PdfReader

from app.core.config import Settings
from app.core.print_render import (
    PrintUnavailable,
    build_manifest,
    load_bundle,
    render_pdf,
    use_public_qr_origin,
)


def manifest(tmp_path):
    b = load_bundle(Settings(**bundle(tmp_path / "bundle.json")))
    return build_manifest(
        b,
        [
            {
                "use_id": uuid4(),
                "qr_id": uuid4(),
                "tag_type": kind,
                "copies": copies,
                "size_mm": 35,
                "template_key": "synthetic",
                "template_version": 1,
                "public_token": token,
            }
            for kind, copies, token in [("lost", 3, "L" * 32), ("ice", 2, "I" * 32)]
        ],
    )


def test_vector_pdf_counts_quiet_zone_sizes_and_decoding(tmp_path):
    m = manifest(tmp_path)
    data, info = render_pdf(m)
    assert data == render_pdf(m)[0]
    assert (
        info["counts"] == {"lost": 3, "ice": 2}
        and [p["tag_type"] for p in info["placements"]] == ["lost"] * 3 + ["ice"] * 2
    )
    assert all(p["symbol_mm"] == 35 for p in info["placements"])
    assert len(data) < 1_000_000
    reader = PdfReader(io.BytesIO(data))
    assert not reader.is_encrypted
    assert len(reader.pages) == 1
    page = reader.pages[0]
    assert abs(float(page.mediabox.width) * 25.4 / 72 - 210) < 0.01
    assert not page.images
    pdf = fitz.open(stream=data, filetype="pdf")
    pix = pdf[0].get_pixmap(matrix=fitz.Matrix(3, 3), alpha=False)
    im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    decoded = zxingcpp.read_barcodes(im)
    urls = [r.text for r in decoded]
    assert urls.count("https://print.example.test/q/" + "L" * 32) == 3, urls
    assert urls.count("https://print.example.test/q/" + "I" * 32) == 2, urls
    assert b"activation_secret" not in data
    out = ROOT / "output/pdf"
    out.mkdir(parents=True, exist_ok=True)
    (out / "task54-synthetic-labels.pdf").write_bytes(data)
    im.save(out / "task54-synthetic-labels.png")


def test_product_headings_render_once_in_product_order(tmp_path):
    m = manifest(tmp_path)
    first_id, second_id = str(uuid4()), str(uuid4())
    for index, occurrence in enumerate(m["occurrences"]):
        occurrence["product_id"] = first_id if index < 1 else second_id
        occurrence["product_title"] = "Product One" if index < 1 else "Product Two"

    data, _ = render_pdf(m)
    text = PdfReader(io.BytesIO(data)).pages[0].extract_text()

    assert text.count("Product One") == 1
    assert text.count("Product Two") == 1
    assert text.index("Product One") < text.index("Product Two")


def test_invalid_or_changed_assets_fail_closed(tmp_path):
    m = manifest(tmp_path)
    m["font"]["sha256"] = "0" * 64
    with pytest.raises(PrintUnavailable):
        render_pdf(m)


@pytest.mark.parametrize("previous_origin", [
    "http://127.0.0.1:3100",
    "https://safe-return-frontend.vercel.app",
    "https://safereturnqr.me",
])
def test_rebase_retired_qr_origin_preserves_print_spec(previous_origin):
    path = "/q/" + "aB_7-" * 8
    previous = {"url": previous_origin + path, "copies": 3}
    custom = {"url": "https://print.example.test" + path, "copies": 2}
    print_spec = {"approval_ref": "test-approval", "occurrences": [previous, custom]}

    updated = use_public_qr_origin(print_spec, "https://safe-return-frontend.vercel.app")

    assert updated == {
        "approval_ref": "test-approval",
        "occurrences": [{**previous, "url": "https://www.safereturnqr.me" + path}, custom],
    }
    assert print_spec["occurrences"][0]["url"] == previous_origin + path


def test_template_overflow_is_blocked(tmp_path):
    m = manifest(tmp_path)
    m["occurrences"][0]["template"]["english_lines"] = ["Oversized caption " * 30]
    with pytest.raises(PrintUnavailable):
        render_pdf(m)
