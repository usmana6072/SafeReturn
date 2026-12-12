from datetime import datetime
from uuid import uuid4

import pytest
from test_auth import claims, signed
from test_auth import verifier as _verifier
from test_dashboard import Store
from test_health import ASGIClient

from app.api.v1 import single_qr_reports as report
from app.core.config import Settings
from app.main import create_app

verifier = _verifier


@pytest.fixture
def fixture(verifier, monkeypatch):
    provider, key, _, _ = verifier
    actor = uuid4()
    db = Store(actor)
    settings = Settings(single_qr_dashboard_enabled=True)
    app = create_app(settings)
    app.state.database, app.state.jwt_verifier = db, provider
    calls = []

    def query(context, deadline, sql, params):
        name = next(
            name
            for name, (_, statement, _) in report.GROUPS.items()
            if sql == statement
        )
        calls.append((name, params["include_money"]))
        return {
            "sales": {
                "orders": 0,
                "previous_orders": 0,
                "activity": [],
                "purposes": [],
            },
            "finance": {
                "amount": "0.00",
                "previous_amount": "0.00",
                "paid_orders": 0,
                "previous_paid_orders": 0,
                "average": None,
                "subtotal": "0.00",
                "shipping": "0.00",
                "tax": "0.00",
                "discount": "0.00",
                "collections": [],
            },
            "products": {"products": [], "variants": []},
            "fulfillment": {"dispatched": 0, "delivered": 0},
        }[name]

    monkeypatch.setattr(report, "query", query)

    def get(search="", *, aal="aal2", guest=False):
        headers = (
            {}
            if guest
            else {
                "Authorization": "Bearer "
                + signed(key, claims(sub=str(actor), aal=aal))
            }
        )
        return ASGIClient(app).get("/api/v1" + report.PATH + search, headers=headers)

    yield get, db, settings, calls
    db.sql.close()


@pytest.mark.parametrize(
    ("role", "groups"),
    [
        ("operations", {"sales", "products", "fulfillment"}),
        ("finance", {"sales", "finance", "products"}),
        ("owner", {"sales", "finance", "products", "fulfillment"}),
    ],
)
def test_role_groups(fixture, role, groups):
    get, db, _, calls = fixture
    db.roles = {role}
    response = get("?period=7d&rank=identities")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "private, no-store"
    assert set(response.json()) & report.GROUPS.keys() == groups
    assert set(calls) == {(group, role != "operations") for group in groups}


def test_export_scope_and_invalid_requests(fixture):
    get, db, settings, calls = fixture
    assert get(guest=True).status_code == 401
    assert get(aal="aal1").status_code == 403
    db.roles = {"support"}
    assert get().status_code == 403
    db.roles = {"operations"}
    for query in (
        "?period=365d",
        "?period=7d&period=90d",
        "?rank=money",
        "?start=2026-01-01",
        "?export=products",
        "?export=sales&export=finance",
    ):
        assert get(query).status_code == 422
    assert get("?export=finance").status_code == 403
    assert not calls
    assert get("?export=sales").status_code == 200
    assert calls == [("sales", False)]
    settings.single_qr_dashboard_enabled = False
    assert get().status_code == 503


def test_partial_and_role_change(fixture, monkeypatch):
    get, db, _, _ = fixture
    db.roles = {"finance", "operations"}
    query = report.query

    def partial(context, deadline, sql, params):
        if sql == report.PRODUCTS:
            raise report.BudgetExpired()
        return query(context, deadline, sql, params)

    monkeypatch.setattr(report, "query", partial)
    response = get()
    assert response.status_code == 200
    assert response.json()["unavailable"] == ["products"]
    assert "finance" in response.json() and "products" not in response.json()

    def changed(context, deadline, sql, params):
        db.roles = {"operations"}
        return query(context, deadline, sql, params)

    monkeypatch.setattr(report, "query", changed)
    assert get().status_code == 403


@pytest.mark.parametrize(
    ("period", "start", "previous_start"),
    [
        ("today", "2026-12-12T19:00:00+00:00", "2026-12-11T19:00:00+00:00"),
        ("7d", "2026-12-06T19:00:00+00:00", "2026-11-29T19:00:00+00:00"),
    ],
)
def test_karachi_and_equal_elapsed_window(period, start, previous_start):
    as_of = datetime.fromisoformat("2026-12-12T19:05:00+00:00")
    selected, _, earlier, previous_end = report.report_windows(period, as_of)
    assert selected.isoformat() == start
    assert earlier.isoformat() == previous_start
    assert as_of - selected == previous_end - earlier
