from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from app.api.v1 import payment_instructions as api
from app.api.v1 import payments


def test_publish_requires_explicit_confirmation(monkeypatch):
    monkeypatch.setattr(api, "require_staff", lambda *_: None)
    ctx = SimpleNamespace(session=MagicMock())
    body = api.PublishInstructions(
        bank_name="Bank",
        account_title="SafeReturn",
        account_number="12345678",
        raast_id="12345678@bank",
        instructions_en="Transfer exactly.",
        instructions_ur="درست رقم بھیجیں۔",
        confirm_publish=False,
    )
    with pytest.raises(HTTPException) as error:
        api.publish_instructions(body, ctx)
    assert error.value.status_code == 422
    ctx.session.execute.assert_not_called()


def test_publish_uses_database_guard_and_never_audits_account_values(monkeypatch):
    monkeypatch.setattr(api, "require_staff", lambda *_: None)
    result = {"version": "v2", "bank_name": "Bank"}
    ctx = SimpleNamespace(session=MagicMock())
    ctx.session.execute.return_value.scalar_one.return_value = result
    body = api.PublishInstructions(
        bank_name="Bank",
        account_title="SafeReturn",
        account_number="12345678",
        raast_id="12345678@bank",
        instructions_en="Transfer exactly.",
        instructions_ur="درست رقم بھیجیں۔",
        confirm_publish=True,
    )
    assert api.publish_instructions(body, ctx) == result
    sql, params = ctx.session.execute.call_args.args
    assert "sr_publish_checkout_payment_instructions" in str(sql)
    assert params["account_number"] == "12345678"
    assert "confirm_publish" not in params


def test_admin_read_uses_mfa_guarded_active_projection(monkeypatch):
    monkeypatch.setattr(api, "require_staff", lambda *_: None)
    current = {"version": "latest", "bank_name": "Current bank"}
    ctx = SimpleNamespace(session=MagicMock())
    ctx.session.execute.return_value.scalar_one_or_none.return_value = current
    assert api.current_instructions(ctx) == current
    assert "sr_admin_checkout_payment_instructions" in str(
        ctx.session.execute.call_args.args[0]
    )


@pytest.mark.parametrize(
    "field,value", [("bank_name", " "), ("account_number", "123"), ("raast_id", "123")]
)
def test_instruction_fields_reject_blank_or_short_values(field, value):
    data = {
        "bank_name": "Bank",
        "account_title": "SafeReturn",
        "account_number": "12345678",
        "raast_id": "12345678@bank",
        "instructions_en": "Transfer exactly.",
        "instructions_ur": "درست رقم بھیجیں۔",
        "confirm_publish": True,
    }
    data[field] = value
    with pytest.raises(ValueError):
        api.PublishInstructions(**data)


def test_customer_order_page_reads_only_current_instructions(monkeypatch):
    from uuid import uuid4

    order_id = uuid4()
    ctx = SimpleNamespace(session=MagicMock())
    monkeypatch.setattr(payments, "require_verified_account", lambda *_: None)
    monkeypatch.setattr(payments, "require_order_owner", lambda _ctx, value: None)
    current = {"version": "latest", "bank_name": "Current bank"}
    ctx.session.execute.return_value.scalar_one_or_none.return_value = current
    assert payments.payment_instructions(order_id, ctx) == current
    sql = str(ctx.session.execute.call_args.args[0])
    assert "sr_checkout_payment_instructions" in sql
    assert "payment_instructions_snapshot" not in sql


def test_migration_keeps_versions_and_records_only_safe_audit_metadata():
    from pathlib import Path

    migration = next(
        (Path(__file__).parents[1] / "alembic/versions").glob(
            "*_payment_instruction_management.sql"
        )
    ).read_text(encoding="utf-8")
    assert (
        "UPDATE public.checkout_payment_instructions SET active=false WHERE active"
        in migration
    )
    assert "INSERT INTO public.checkout_payment_instructions" in migration
    assert "public.sr_mfa()" in migration
    assert "'finance','security_admin','superadmin','owner'" in migration
    assert "jsonb_build_object('version',new_version)" in migration
    audit = migration.split("INSERT INTO public.audit_events", 1)[1].split(";", 1)[0]
    assert "account_number" not in audit and "raast_id" not in audit
