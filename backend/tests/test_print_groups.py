import hashlib
import json
import re
from pathlib import Path
from time import perf_counter
from uuid import uuid4

import httpx
import pymupdf
import pytest
from pydantic import ValidationError
from pypdf import PdfReader

from app.api.v1.print_groups import Deletion, Regeneration
from app.core.config import Settings
from app.core.print_group_render import render_group
from app.core.print_render import PrintUnavailable, build_manifest
from app.integrations.print_group_storage import GroupStore

ART = Path(__file__).parents[1] / "print-assets"


def manifest(order, occurrences):
    def asset(name):
        path = ART / name
        return {
            "path": str(path),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        }

    bundle = {
        "approval_ref": "SYNTHETIC",
        "origin": "https://print.example.test",
        "font": asset("Amiri-Regular.ttf"),
        "logo": asset("logo.svg"),
        "templates": [
            {
                "key": "synthetic",
                "version": 1,
                "tag_type": kind,
                "symbol_mm": size,
                "width_mm": size + 4,
                "height_mm": size + 10,
                "qr_x_mm": 2,
                "qr_y_mm": 3,
                "logo_mm": 3,
                "min_pitch_mm": 0.3,
                "header": "",
                "font_pt": 6,
                "preset": "qr-only-v4",
                "english_lines": [],
                "urdu_lines": [],
            }
            for kind in ("lost", "ice")
            for size in (25, 35, 50)
        ],
    }
    return build_manifest(
        bundle,
        [
            {
                "use_id": f"{order}-{index}",
                "qr_id": f"{order}-{product}",
                "tag_type": kind,
                "product_id": product,
                "product_title": title,
                "size_mm": size,
                "template_key": "synthetic",
                "template_version": 1,
                "copies": copies,
                "public_token": hashlib.sha256(
                    f"{order}-{product}".encode()
                ).hexdigest()[:43],
            }
            for index, (product, title, kind, size, copies) in enumerate(occurrences)
        ],
    )


def synthetic_orders(count):
    rows = [
        ("A", "Lost and Found Sticker", "lost", 25, 3),
        ("A", "Lost and Found Sticker", "lost", 35, 4),
        ("A", "Lost and Found Sticker", "lost", 50, 5),
        ("B", "Emergency ICE Sticker", "ice", 35, 3),
    ]
    return [
        {
            "order_id": str(uuid4()),
            "order_number": f"SR-SYNTH-{n:04}",
            "copy_count": 15,
            "manifest": manifest(n, rows),
            "delivery": {
                "recipient_name": f"Synthetic Recipient {n}",
                "phone": "03000000000",
                "address": "12 Synthetic Street",
                "city": "Synthetic City",
                "province": "Punjab",
            },
        }
        for n in range(count)
    ]


@pytest.mark.parametrize("count", [1, 3, 50])
def test_consolidated_documents_share_sequence_and_keep_artwork_dimensions(
    tmp_path, count
):
    paths = tmp_path / "stickers.pdf", tmp_path / "delivery.pdf"
    orders = synthetic_orders(count)
    start = perf_counter()
    result = render_group(*paths, orders)
    elapsed = perf_counter() - start
    assert set(result) == {"stickers", "delivery"}
    assert sorted(p.name for p in tmp_path.glob("*.pdf")) == [
        "delivery.pdf",
        "stickers.pdf",
    ]
    readers = [PdfReader(path) for path in paths]
    texts = [
        "\n".join(page.extract_text() for page in reader.pages) for reader in readers
    ]
    for rendered in texts:
        sequence = list(dict.fromkeys(re.findall(r"SR-SYNTH-\d{4}", rendered)))
        assert sequence == [order["order_number"] for order in orders]
    assert texts[0].count("Lost and Found Sticker") == count
    assert texts[0].count("Emergency ICE Sticker") == count
    assert texts[1].count("Synthetic Recipient") == count
    assert "03000000000" in texts[1] and "03000000000" not in texts[0]
    pymupdf.TOOLS.mupdf_warnings(reset=True)
    with pymupdf.open(paths[0]) as doc:
        rects = [
            d["rect"]
            for page in doc
            for d in page.get_drawings()
            if d["width"] == pytest.approx(0.3, abs=0.001)
        ]
        for size, copies in ((25, 3), (35, 7), (50, 5)):
            dims = [
                r
                for r in rects
                if r.width * 25.4 / 72 == pytest.approx(size + 4, abs=0.01)
                and r.height * 25.4 / 72 == pytest.approx(size + 10, abs=0.01)
            ]
            assert len(dims) == copies * count
        for page in doc:
            for phrase in re.findall(r"SR-SYNTH-\d{4}", page.get_text()):
                row = page.search_for(phrase)[0]
                assert (row.x0 + row.x1) / 2 == pytest.approx(
                    page.rect.width / 2, abs=0.5
                )
    assert "cannot find ExtGState" not in pymupdf.TOOLS.mupdf_warnings(reset=True)
    print(
        json.dumps(
            {
                "orders": count,
                "copies": count * 15,
                "seconds": round(elapsed, 3),
                "pages": [len(r.pages) for r in readers],
                "bytes": [p.stat().st_size for p in paths],
            }
        )
    )


def test_confirmation_must_be_explicit():
    for invalid in (False, 1, "true"):
        with pytest.raises(ValidationError):
            Deletion(confirmed=invalid, reason="Synthetic reason", revision=1)
    with pytest.raises(ValidationError):
        Deletion(confirmed=True, reason="   ", revision=1)
    with pytest.raises(ValidationError):
        Regeneration(confirmed=True, unprinted_confirmed=False, revision=1)


def test_cloudinary_upload_timeout_reconciles_private_asset_and_verifies_bytes(
    tmp_path,
):
    identity = "a" * 32
    artifact = {
        "public_id": "safereturn/private/print-groups/synthetic/1/stickers.pdf",
        "asset_id": identity,
        "size_bytes": 12,
        "sha256_hex": hashlib.sha256(b"%PDF-TEST123").hexdigest(),
    }
    file = tmp_path / "stickers.pdf"
    file.write_bytes(b"%PDF-TEST123")
    calls = []
    mutated = False

    def provider(request):
        operation = request.url.path
        calls.append(operation)
        if operation.endswith("/raw/upload"):
            body = request.content
            assert b"authenticated" in body and b'name="overwrite"\r\n\r\nfalse' in body
            assert b'name="backup"\r\n\r\nfalse' in body
            raise httpx.ReadTimeout("Synthetic acknowledgement loss")
        if "/resources/raw/authenticated/" in operation:
            return httpx.Response(
                200,
                json={
                    "public_id": artifact["public_id"],
                    "asset_id": identity,
                    "version": 123,
                    "resource_type": "raw",
                    "type": "authenticated",
                },
            )
        if operation.endswith("/asset/download"):
            assert (
                request.url.params["asset_id"] == identity
                and request.url.params["signature"]
            )
            return httpx.Response(
                200, content=b"%PDF-BAD1234" if mutated else file.read_bytes()
            )
        if operation.endswith("/raw/destroy"):
            assert ("asset_id=" + identity).encode() in request.content
            return httpx.Response(200, json={"result": "not found"})
        pytest.fail(f"Unexpected provider endpoint {operation}")

    settings = Settings(
        _env_file=None,
        cloudinary_cloud_name="synthetic",
        cloudinary_api_key="key",
        cloudinary_api_secret="secret",
    )
    storage = GroupStore(settings, httpx.MockTransport(provider))
    assert storage.upload(artifact, file) == (identity, 123)
    assert storage.download(artifact) == file.read_bytes()
    mutated = True
    with pytest.raises(PrintUnavailable, match="integrity"):
        storage.download(artifact)
    storage.delete(artifact)
    assert sum(call.endswith("/raw/upload") for call in calls) == 1
