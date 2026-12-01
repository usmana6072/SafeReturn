from datetime import UTC, datetime
from uuid import uuid4

import pytest

from app.api.v1.printing import print_occurrence_products
from app.core.print_render import PrintUnavailable


class Result:
    def __init__(self, rows):
        self.rows = rows

    def mappings(self):
        return self

    def all(self):
        return self.rows


class Session:
    def __init__(self, product_rows):
        self.product_rows = product_rows
        self.sql = None

    def execute(self, statement, params):
        self.sql = str(statement)
        assert params == {"id": "order-id"}
        return Result(self.product_rows)


def test_worker_product_metadata_uses_scoped_function_and_groups_variants():
    early = datetime(2026, 1, 1, tzinfo=UTC)
    later = datetime(2026, 1, 2, tzinfo=UTC)
    product_a, product_b = str(uuid4()), str(uuid4())
    use_a_large, use_b, use_a_small = (str(uuid4()) for _ in range(3))
    session = Session(
        [
            {
                "use_id": use_b,
                "product_id": product_b,
                "product_title": "B",
                "product_created_at": later,
                "size_mm": 40,
            },
            {
                "use_id": use_a_large,
                "product_id": product_a,
                "product_title": "A",
                "product_created_at": early,
                "size_mm": 50,
            },
            {
                "use_id": use_a_small,
                "product_id": product_a,
                "product_title": "A",
                "product_created_at": early,
                "size_mm": 30,
            },
        ]
    )
    rows = [
        {"use_id": use_a_large, "size_mm": 50},
        {"use_id": use_b, "size_mm": 40},
        {"use_id": use_a_small, "size_mm": 30},
    ]

    result = print_occurrence_products(session, "order-id", rows)

    assert "public.sr_print_occurrence_products(:id)" in session.sql
    assert [row["use_id"] for row in result] == [use_a_small, use_a_large, use_b]
    assert [row["product_title"] for row in result] == ["A", "A", "B"]


def test_product_metadata_fails_closed_when_snapshot_is_missing():
    session = Session([])

    with pytest.raises(PrintUnavailable, match="print_product_snapshot_unavailable"):
        print_occurrence_products(session, "order-id", [{"use_id": str(uuid4())}])
