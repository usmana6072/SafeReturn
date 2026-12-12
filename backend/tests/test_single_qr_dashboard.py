"""HTTP and real loopback PostgreSQL coverage for the scoped single QR dashboard."""

import base64
import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from threading import Barrier
from time import perf_counter
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, text
from test_auth import claims, signed
from test_auth import verifier as _verifier
from test_dashboard import Store
from test_health import ASGIClient

from app.api.v1 import single_qr_dashboard as report
from app.api.v1 import single_qr_reports as reports
from app.api.v1.order_metadata import PATH as LEGACY_DIRECTORY
from app.api.v1.order_metadata import SINGLE_PATH
from app.api.v1.payments import move_payment_to_review
from app.core.config import Settings
from app.db.session import Database
from app.main import create_app

verifier = _verifier
PATH = "/api/v1" + report.PATH


@pytest.mark.parametrize(
    ("now", "period", "expected", "grain"),
    [
        ("2026-12-12T18:59:59+00:00", "today", "2026-12-11T19:00:00+00:00", "hour"),
        ("2026-12-12T19:00:01+00:00", "today", "2026-12-12T19:00:00+00:00", "hour"),
        ("2026-01-01T19:30:00+00:00", "7d", "2025-12-26T19:00:00+00:00", "day"),
        ("2026-01-01T19:30:00+00:00", "90d", "2025-10-04T19:00:00+00:00", "day"),
    ],
)
def test_local_boundaries(now, period, expected, grain):
    assert report.reporting_window(period, datetime.fromisoformat(now)) == (
        datetime.fromisoformat(expected),
        grain,
    )


@pytest.fixture
def http_fixture(verifier, monkeypatch):
    provider, private, _, _ = verifier
    actor = uuid4()
    db = Store(actor)
    settings = Settings(single_qr_dashboard_enabled=True)
    app = create_app(settings)
    app.state.database, app.state.jwt_verifier = db, provider
    queries = []

    def query(context, deadline, sql, params):
        assert sql in (report.SALES, report.RECENT, report.FINANCE, report.PRODUCTION)
        queries.append(sql)
        return {
            report.SALES: {"orders": 0, "activity": [], "breakdown": []},
            report.RECENT: {"items": []},
            report.FINANCE: {
                "verified_amount": "0.00",
                "awaiting_review": {"value": 0, "is_exact": True},
                "collections": [],
            },
            report.PRODUCTION: {
                key: {"value": 0, "is_exact": True}
                for key in report.Production.model_fields
            },
        }[sql]

    monkeypatch.setattr(report, "query", query)

    def get(path=PATH, *, aal="aal2", anonymous=False):
        headers = (
            {}
            if anonymous
            else {
                "Authorization": "Bearer "
                + signed(private, claims(sub=str(actor), aal=aal))
            }
        )
        return ASGIClient(app).get(path, headers=headers)

    yield get, db, settings, queries
    db.sql.close()


@pytest.mark.parametrize(
    ("role", "groups"),
    [
        ("operations", {"sales", "recent", "production"}),
        ("finance", {"sales", "recent", "finance"}),
        ("owner", {"sales", "recent", "finance", "production"}),
    ],
)
def test_role_omission_and_private_response(http_fixture, role, groups):
    get, db, _, queries = http_fixture
    db.roles = {role}
    response = get(PATH + "?period=7d")
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    assert set(response.json()).intersection(report.GROUPS) == groups
    assert len(queries) == len(groups)


def test_auth_validation_and_flag_precede_analytics(http_fixture):
    get, db, settings, queries = http_fixture
    assert get(anonymous=True).status_code == 401
    assert get(aal="aal1").status_code == 403
    db.roles = {"support"}
    assert get().status_code == 403
    db.roles = {"operations"}
    for suffix in ("?period=365d", "?period=today&period=7d", "?start=2026-01-01"):
        assert get(PATH + suffix).status_code == 422
    settings.single_qr_dashboard_enabled = False
    assert get().status_code == 503
    assert queries == []


def test_independent_partial_failure_and_live_recheck(http_fixture, monkeypatch):
    get, db, _, _ = http_fixture
    db.roles = {"operations", "finance"}
    query = report.query

    def finance_failure(context, deadline, sql, params):
        if sql == report.FINANCE:
            raise report.BudgetExpired()
        return query(context, deadline, sql, params)

    monkeypatch.setattr(report, "query", finance_failure)
    response = get()
    assert response.status_code == 200
    assert response.json()["unavailable"] == ["finance"]
    assert response.json()["sales"]["orders"] == 0
    assert "finance" not in response.json()

    def revoked(context, deadline, sql, params):
        db.roles = {"operations"}
        return query(context, deadline, sql, params)

    monkeypatch.setattr(report, "query", revoked)
    response = get()
    assert response.status_code == 200
    assert "finance" not in response.json() and "production" in response.json()


@pytest.mark.skipif(
    os.environ.get("SAFERETURN_SINGLE_QR_DASHBOARD_REHEARSAL") != "1",
    reason="Opt in to a fresh local PostgreSQL rehearsal",
)
def test_single_qr_real_postgresql(verifier, monkeypatch):
    import independent_finance_local as local
    from independent_finance_fixtures import actor, make_order, seed

    repository = Path(__file__).resolve().parents[2]
    binaries = Path(os.environ["SAFERETURN_PG_BIN"])
    monkeypatch.setattr(local, "BIN", binaries)
    monkeypatch.setattr(local, "ROOT", repository)
    monkeypatch.setenv("SAFERETURN_INDEPENDENT_FINANCE_REHEARSAL", "1")
    (repository / "tmp").mkdir(exist_ok=True)

    with local.local_cluster(revision="0075_payment_instructions") as (url, _, _):
        engine = create_engine(url, hide_parameters=True)
        # Existing fixture uses an Engine with transaction-owned real SQL.
        case = seed(SimpleNamespace(connect=engine.connect))
        _, staff, customer, sid, _ = case
        paid, attempt, gross = make_order(case, ("lost", "ice"), 3)
        pending, pending_attempt, _ = make_order(case, ("ice",), 2)
        with engine.begin() as connection:
            actor(connection, staff)
            move_payment_to_review(
                SimpleNamespace(session=connection), pending, pending_attempt
            )
            result = connection.execute(
                text(
                    "SELECT public.sr_typed_settle(:sid,:attempt,true,:amount,'PKR',:fingerprint,'Synthetic bank settlement')"
                ),
                {
                    "sid": sid,
                    "attempt": attempt,
                    "amount": gross,
                    "fingerprint": b"q" * 32,
                },
            ).scalar_one()
            assert result.get("error") is None, result
        # An invalid legacy placement is used only for the model predicate check.
        # Roll it back in the same connection before any constraints can commit it.
        with engine.connect() as connection:
            actor(connection, customer)
            connection.execute(
                text(
                    "INSERT INTO public.orders(order_number,customer_user_id,subtotal_pkr,total_pkr,order_status,placed_at) "
                    "VALUES(:number,:actor,125,125,'placed',now())"
                ),
                {"number": "LEGACY-" + uuid4().hex, "actor": customer},
            )
            recent = connection.execute(
                text(report.RECENT), {"end": datetime.now(UTC)}
            ).scalar_one()
            assert {item["order_id"] for item in recent["items"]} == {
                str(paid),
                str(pending),
            }
            connection.rollback()

        provider, private, _, _ = verifier
        app = create_app(
            Settings(
                single_qr_dashboard_enabled=True,
                profile_data_keys=json.dumps(
                    {"1": base64.b64encode(b"z" * 32).decode()}
                ),
            )
        )
        app.state.database, app.state.jwt_verifier = Database(engine), provider
        headers = {
            "Authorization": "Bearer "
            + signed(private, claims(sub=str(staff), session_id=str(sid), aal="aal2"))
        }
        started = perf_counter()
        client = ASGIClient(app)
        response = client.get(PATH + "?period=7d", headers=headers)
        print(
            f"Single QR dashboard loopback HTTP: {(perf_counter() - started) * 1000:.0f} ms"
        )
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["unavailable"] == []
        assert data["sales"]["orders"] == 2
        assert sum(point["count"] for point in data["sales"]["activity"]) == 2
        assert data["sales"]["breakdown"] == [
            {"purpose": "ice", "identities": 1, "copies": 3},
            {"purpose": "lost", "identities": 1, "copies": 3},
        ]
        assert data["finance"]["verified_amount"] == "6.00"
        assert data["finance"]["awaiting_review"] == {"value": 1, "is_exact": True}
        shipment_directory = "/api/v1/admin/fulfillment/single-qr/shipments"
        for view in ("ready", "shipments"):
            shipment_page = client.get(f"{shipment_directory}?view={view}", headers=headers)
            assert shipment_page.status_code == 200, shipment_page.text
            assert shipment_page.json()["items"] == []
        assert {item["order_id"] for item in data["recent"]["items"]} == {
            str(paid),
            str(pending),
        }
        assert data["production"]["delivered"] == {"value": 0, "is_exact": True}

        started = perf_counter()
        report_response = ASGIClient(app).get(
            "/api/v1" + reports.PATH + "?period=7d", headers=headers
        )
        print(
            f"Phase 7 report ASGI: {(perf_counter() - started) * 1000:.0f} ms, {len(report_response.content)} bytes"
        )
        assert report_response.status_code == 200, report_response.text
        summary = report_response.json()
        assert summary["unavailable"] == []
        assert summary["sales"]["orders"] == data["sales"]["orders"]
        assert summary["finance"]["amount"] == data["finance"]["verified_amount"]
        assert summary["finance"]["paid_orders"] == 1
        assert summary["finance"]["average"] == "6.00"
        assert summary["finance"]["subtotal"] == "6.00"
        assert (
            summary["finance"]["shipping"]
            == summary["finance"]["tax"]
            == summary["finance"]["discount"]
            == "0.00"
        )
        assert summary["sales"]["purposes"] == [
            {"purpose": "ice", "identities": 1, "copies": 3, "orders": 1},
            {"purpose": "lost", "identities": 1, "copies": 3, "orders": 1},
        ]
        assert summary["sales"]["previous_orders"] == 0
        assert sum(
            Decimal(row["merchandise"]) for row in summary["products"]["products"]
        ) == Decimal("6.00")
        assert sorted(row["mm"] for row in summary["products"]["variants"]) == [
            "35.00",
            "35.00",
        ]
        assert summary["fulfillment"] == {"dispatched": 0, "delivered": 0}
        ready = Barrier(4, timeout=10)

        def read_report(_):
            ready.wait()
            started = perf_counter()
            observed = ASGIClient(app).get(
                "/api/v1" + reports.PATH + "?period=7d", headers=headers
            )
            elapsed_ms = round((perf_counter() - started) * 1000)
            assert observed.status_code == 200, observed.text
            snapshot = observed.json()
            assert snapshot["unavailable"] == []
            assert snapshot["finance"]["amount"] == "6.00"
            assert snapshot["sales"]["purposes"] == summary["sales"]["purposes"]
            return elapsed_ms

        with ThreadPoolExecutor(max_workers=4) as executor:
            latencies = sorted(executor.map(read_report, range(4)))
        print(f"Phase 8 four concurrent report reads ASGI: {latencies} ms")
        exported = ASGIClient(app).get(
            "/api/v1" + reports.PATH + "?period=7d&export=finance", headers=headers
        )
        assert exported.status_code == 200
        assert set(exported.json()).intersection(reports.GROUPS) == {"finance"}
        end = datetime.fromisoformat(summary["as_of"])
        start, grain, previous_start, previous_end = reports.report_windows("7d", end)
        with engine.begin() as connection:
            for name, (_, sql, _) in reports.GROUPS.items():
                plan = connection.execute(
                    text("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + sql),
                    {
                        "start": start,
                        "end": end,
                        "grain": grain,
                        "stride": f"1 {grain}",
                        "previous_start": previous_start,
                        "previous_end": previous_end,
                        "rank": "copies",
                        "include_money": True,
                    },
                ).scalar_one()[0]
                print(
                    f"Phase 7 plan {name}: {plan['Plan']['Node Type']}, {plan['Execution Time']} ms"
                )

        awaiting, _, _ = make_order(case, ("lost",), 1, submit_payment=False)
        legacy_number = "LEGACY-" + uuid4().hex
        with engine.begin() as connection:
            actor(connection, customer)
            connection.execute(
                text("""
              INSERT INTO public.orders(order_number,customer_user_id,subtotal_pkr,total_pkr)
              VALUES (:number,:actor,125,125)
            """),
                {"number": legacy_number, "actor": customer},
            )

        client = ASGIClient(app)

        def get(path):
            response = client.get(path, headers=headers)
            assert response.status_code == 200, response.text
            assert response.headers["cache-control"] == "private, no-store"
            return response.json()

        started = perf_counter()
        first = get(SINGLE_PATH + "?limit=2&counts=1")
        print(f"Single QR directory ASGI: {(perf_counter() - started) * 1000:.0f} ms")
        second = get(SINGLE_PATH + "?limit=2&cursor=" + first["next_cursor"])
        items = first["items"] + second["items"]
        assert {item["order_id"] for item in items} == {
            str(paid),
            str(pending),
            str(awaiting),
        }
        assert first["counts"] == {
            "orders": 3,
            "awaiting_transfer": 1,
            "verified": 1,
            "delivered": 0,
        }
        assert second["next_cursor"] is None
        queue = get(SINGLE_PATH + "?review=required")
        assert [row["order_id"] for row in queue["items"]] == [str(pending)]
        assert queue["counts"] is None and queue["next_cursor"] is None
        assert get(SINGLE_PATH + "?payment_status=awaiting_transfer")["items"][0][
            "order_id"
        ] == str(awaiting)
        assert get(SINGLE_PATH + "?sort=oldest")["items"][0]["order_id"] == str(paid)
        assert get(
            SINGLE_PATH + "?payment_status=under_review&fulfillment_status=unallocated"
        )["items"][0]["order_id"] == str(pending)
        assert get(SINGLE_PATH + "?order_number=" + legacy_number)["items"] == []
        assert (
            len(get(LEGACY_DIRECTORY + "?order_number=" + legacy_number)["items"]) == 1
        )
        assert get(SINGLE_PATH + "?created_before=2000-01-01T00:00:00Z")["items"] == []
        number = next(
            item["order_number"] for item in items if item["order_id"] == str(paid)
        )
        assert (
            get(SINGLE_PATH + "?order_number=" + number)["items"][0]["total_amount"]
            == "6.00"
        )
        assert (
            client.get(
                SINGLE_PATH + "?limit=1&cursor=" + first["next_cursor"], headers=headers
            ).status_code
            == 422
        )
        assert client.get(SINGLE_PATH).status_code == 401
        summary = client.get(
            "/api/v1/admin/orders/" + str(paid) + "/summary", headers=headers
        )
        assert summary.status_code == 200, summary.text
        detail = summary.json()
        assert detail["amounts"]["total"] == "6.00"
        assert {item["qr_type_snapshot"] for item in detail["single_qr_items"]} == {
            "ice",
            "lost",
        }
        assert (
            sum(
                size["copies"]
                for item in detail["single_qr_items"]
                for size in item["sizes"]
            )
            == 6
        )

        lost_product, lost_variant = case[-1]["lost"]
        with engine.begin() as connection:
            actor(connection, staff)
            connection.execute(
                text("""
                UPDATE public.products SET name='Renamed after purchase', price_per_copy=9.99,
                                           lifecycle_status='archived', catalog_version=catalog_version+1
                WHERE id=:id
            """),
                {"id": lost_product},
            )
            connection.execute(
                text("""
                UPDATE public.product_variants SET name='Renamed size', is_active=false,
                                                   catalog_version=catalog_version+1
                WHERE id=:id
            """),
                {"id": lost_variant},
            )
            connection.execute(
                text("""
                INSERT INTO public.payment_reviews(attempt_id, reviewed_by, decision, bank_verified,
                    bank_reference_fingerprint, bank_reference_key_version)
                VALUES(:attempt,:staff,'verify',true,:fingerprint,1)
            """),
                {"attempt": attempt, "staff": staff, "fingerprint": b"r" * 32},
            )
        historical = get("/api/v1" + reports.PATH + "?period=7d&rank=identities")
        assert historical["unavailable"] == []
        assert historical["products"] == report_response.json()["products"]
        assert historical["finance"]["paid_orders"] == 1
        assert historical["finance"]["amount"] == "6.00"
        with engine.begin() as connection:
            shifted_end = end + timedelta(days=7)
            shifted_start, grain, previous_start, previous_end = reports.report_windows(
                "7d", shifted_end
            )
            comparison = connection.execute(
                text(reports.FINANCE),
                {
                    "start": shifted_start,
                    "end": shifted_end,
                    "grain": grain,
                    "stride": f"1 {grain}",
                    "previous_start": previous_start,
                    "previous_end": previous_end,
                },
            ).scalar_one()
            assert comparison["amount"] == "0.00" and comparison["average"] is None
            assert (
                comparison["previous_amount"] == "6.00"
                and comparison["previous_paid_orders"] == 1
            )
        engine.dispose()
