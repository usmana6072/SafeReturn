"""Synthetic end-to-end production rehearsal inside a fresh loopback cluster."""

import base64
import hashlib
import os
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
import test_verified_qr_allocation_postgres as allocation_tests
from alembic.config import Config
from fastapi import HTTPException, Response
from independent_finance_local import local_cluster
from sqlalchemy import create_engine, text
from starlette.requests import Request
from test_verified_qr_allocation_postgres import (
    claims,
    make_order,
    pg_case,
    settle,
    stock,
)

from alembic import command
from app.api.auth import AccessError, AuthContext
from app.api.v1 import print_groups
from app.api.v1.fulfillment import dispatch_shipment
from app.api.v1.printing import JobQARequest, physical_qa, submit_physical_qa
from app.core.auth import Principal
from app.core.config import Settings
from app.core.print_render import PrintUnavailable
from app.db.runtime import api_transaction, worker_transaction
from app.db.session import Database
from app.workers.print_groups import run_group, schedule_cleanup

pytestmark = pytest.mark.skipif(
    os.environ.get("SAFERETURN_PRINT_GROUP_REHEARSAL") != "1",
    reason="Requires a disposable Windows PostgreSQL 17 cluster",
)


@pytest.fixture
def group_case(monkeypatch):
    monkeypatch.setenv("SAFERETURN_INDEPENDENT_FINANCE_REHEARSAL", "1")
    with local_cluster("0040_item_checkout") as (url, _, _):
        engine = create_engine(url, hide_parameters=True)
        root = Path(__file__).parents[2]

        def upgrade(connection, revision):
            config = Config(str(root / "alembic.ini"))
            config.set_main_option("script_location", str(root / "alembic"))
            config.attributes["connection"] = connection
            command.upgrade(config, revision)

        @contextmanager
        def rehearsal(**kwargs):
            yield SimpleNamespace(
                engine=engine, connect=engine.connect, upgrade=upgrade
            )

        monkeypatch.setattr(allocation_tests, "rehearsal", rehearsal)
        fixture = pg_case.__wrapped__()
        try:
            yield next(fixture)
        finally:
            fixture.close()
            engine.dispose()


class MemoryStorage:
    def __init__(self):
        self.files = {}
        self.fail_upload = True
        self.fail_delete = False
        self.during_upload = None

    def upload(self, artifact, path):
        if self.during_upload:
            callback, self.during_upload = self.during_upload, None
            callback()
        kind = artifact["kind"]
        if kind == "delivery" and self.fail_upload:
            raise PrintUnavailable("group_storage_upload_failed")
        data = path.read_bytes()
        assert hashlib.sha256(data).hexdigest() == artifact["sha256_hex"]
        self.files.setdefault(artifact["public_id"], data)
        assert self.files[artifact["public_id"]] == data
        return uuid4().hex, 1

    def check(self, artifact):
        data = self.files[artifact["public_id"]]
        assert hashlib.sha256(data).hexdigest() == artifact["sha256_hex"]

    def download(self, artifact):
        self.check(artifact)
        return self.files[artifact["public_id"]]

    def delete(self, artifact):
        if artifact["kind"] == "delivery" and self.fail_delete:
            raise PrintUnavailable("group_storage_delete_failed")
        self.files.pop(artifact["public_id"], None)


def test_generation_qa_delivery_retention_and_recovery(group_case, monkeypatch):
    pg, staff, customer, sid, _ = group_case
    first = make_order(group_case, copies=3)
    second = make_order(group_case, kinds=("lost", "ice"), copies=2)
    blocked = make_order(group_case, kinds=("lost", "ice"))
    make_order(group_case)
    original_store = MemoryStorage()
    settings = Settings(
        _env_file=None,
        print_enabled=True,
        print_max_attempts=1,
        profile_data_key_version=1,
        profile_data_keys='{"1":"' + base64.b64encode(bytes(range(32))).decode() + '"}',
        print_template_public_origin="https://www.safereturnqr.me",
    )
    root = Path(__file__).parents[2] / "print-assets"
    original_manifest = print_groups.registry_manifest

    def use_fixture_assets(specs, rows):
        manifest = original_manifest(specs, rows)
        for kind, name in (("font", "Amiri-Regular.ttf"), ("logo", "logo.svg")):
            path = root / name
            manifest[kind] = {
                "path": str(path),
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
        return manifest

    monkeypatch.setattr(print_groups, "registry_manifest", use_fixture_assets)
    monkeypatch.setattr(print_groups, "group_store", lambda request: original_store)
    monkeypatch.setattr(
        print_groups,
        "shipping",
        lambda *_: {
            "recipient_name": "Synthetic Recipient",
            "phone": "03000000000",
            "address": "12 Synthetic Street",
            "city": "Synthetic",
        },
    )
    with pg.connect() as c:
        pg.upgrade(c, "0076_print_groups")
        assert not c.execute(
            text("SELECT public.sr_print_group_enabled()")
        ).scalar_one()
        c.execute(text("UPDATE public.print_group_intake SET enabled=true"))
        c.commit()
    stock(group_case, "lost", 2)
    stock(group_case, "ice", 1)
    assert settle(group_case, first)["allocation"]["state"] == "allocated"
    assert settle(group_case, second)["allocation"]["state"] == "allocated"
    assert (
        settle(group_case, blocked)["allocation"]["state"] == "reconciliation_pending"
    )
    original_claims = [claims(group_case, row[0]) for row in (first, second)]
    db = Database(pg.engine)
    with worker_transaction(db, "synthetic.worker") as session:
        assert (
            session.execute(text("SELECT public.sr_typed_print_handoff()")).scalar_one()
            == 0
        )
        assert not session.execute(
            text("SELECT 1 FROM public.durable_jobs WHERE job_kind='print.render'")
        ).first()

    def req(key=None, origin=None):
        headers = []
        if key:
            headers.append((b"idempotency-key", key.encode()))
        if origin:
            headers.append((b"origin", origin.encode()))
        return Request(
            {
                "type": "http",
                "headers": headers,
                "app": SimpleNamespace(state=SimpleNamespace(settings=settings)),
            }
        )

    def call(handler, *args, key=None, uid=staff, recent=True, **kwargs):
        with api_transaction(db, uid, mfa_verified=True) as session:
            context = AuthContext(
                session,
                Principal(uid, sid, True, int(time.time()) if recent else None),
                True,
                True,
            )
            return handler(*args, context=context, request=req(key), **kwargs)

    def api(handler, *args, **kwargs):
        return call(handler, *args, response=Response(), **kwargs)

    pending = api(print_groups.pending_orders, offset=0, limit=30)
    assert (
        pending["eligible_count"],
        pending["blocked_count"],
        pending["copy_count"],
    ) == (2, 1, 7)
    assert [row["blocker"] for row in pending["items"]] == [
        None,
        None,
        "stock_shortage",
    ]
    with ThreadPoolExecutor(max_workers=2) as pool:
        receipts = list(
            pool.map(
                lambda key: api(
                    print_groups.generate,
                    print_groups.Confirmation(confirmed=True),
                    key=key,
                ),
                ("print-1st", "print-2nd"),
            )
        )
    receipt = next(row for row in receipts if row["status"] == "queued")
    assert [row["status"] for row in receipts].count("empty") == 1
    assert (
        api(
            print_groups.generate,
            print_groups.Confirmation(confirmed=True),
            key="print-1st" if receipts[0] == receipt else "print-2nd",
        )
        == receipt
    )
    gid = UUID(receipt["group_id"])
    assert [row["order_id"] for row in api(print_groups.details, gid)["orders"]] == [
        first[0],
        second[0],
    ]
    with pytest.raises(AccessError):
        api(print_groups.details, gid, uid=customer)
    with pytest.raises(AccessError):
        api(
            print_groups.delete,
            gid,
            print_groups.Deletion(
                confirmed=True, revision=1, reason="Synthetic reason"
            ),
            key="delete-no-access",
        )

    def recover_during_upload():
        stock(group_case, "lost", 1)
        stock(group_case, "ice", 1)
        with api_transaction(db, staff, mfa_verified=True) as session:
            recovered = session.execute(
                text("SELECT public.sr_typed_allocation_retry(:sid,:oid)"),
                {"sid": sid, "oid": blocked[0]},
            ).scalar_one()
            assert recovered["allocation"]["state"] == "allocated"
        assert api(print_groups.pending_orders, offset=0, limit=30)["eligible_count"] == 1

    original_store.during_upload = recover_during_upload
    assert run_group(db, settings, original_store)
    failed = api(print_groups.details, gid)
    assert failed["status"] == "failed"
    assert len(original_store.files) == 1
    with pytest.raises(HTTPException) as denied:
        api(print_groups.download, gid, "stickers")
    assert denied.value.status_code == 410
    original_store.fail_upload = False
    api(
        print_groups.retry,
        gid,
        print_groups.Revision(confirmed=True, revision=failed["revision"]),
        key="print-retry",
    )
    assert run_group(db, settings, original_store)
    ready = api(print_groups.details, gid)
    assert ready["status"] == "ready" and len(original_store.files) == 2
    for kind in ("stickers", "delivery"):
        assert api(print_groups.download, gid, kind).body.startswith(b"%PDF-")
    assert (
        len(
            api(print_groups.groups, history=False, order_id=None, offset=0, limit=20)[
                "items"
            ]
        )
        == 1
    )

    def ship(item):
        oid, jid = item["order_id"], item["job_id"]
        with api_transaction(db, staff, mfa_verified=True) as session:
            assert not session.execute(
                text("SELECT public.sr_fulfillment_eligible(:oid)"), {"oid": oid}
            ).scalar_one()
        view = call(physical_qa, jid)
        qa = JobQARequest(
            approved=True,
            artifact_sha256=view["artifact_sha256"],
            observed=view["expected"],
            reason="Synthetic inspection",
            inspected_item_ids=[item["id"] for item in view["inspection_items"]],
            scan_passed=True,
            logo_quiet_zone_passed=True,
            bilingual_passed=True,
            cutting_packaging_passed=True,
            actual_scale_passed=True,
        )
        call(submit_physical_qa, jid, qa, key="qa-" + jid.hex)
        shipment = uuid4()
        with api_transaction(db, staff, mfa_verified=True) as session:
            args = {"oid": oid, "sid": shipment, "jid": jid}
            session.execute(
                text("""INSERT INTO public.shipments(id,order_id,shipping_address_id,carrier)
                SELECT :sid,order_id,source_address_id,'Synthetic' FROM public.order_shipping_snapshots WHERE order_id=:oid"""),
                args,
            )
            session.execute(
                text("""INSERT INTO public.shipment_items(shipment_id,logical_item_id,print_job_id)
                SELECT :sid,id,:jid FROM public.order_logical_items WHERE order_id=:oid"""),
                args,
            )
            dispatch_shipment(session, shipment, oid, staff, "preparing")
            session.execute(
                text(
                    "UPDATE public.shipments SET status='delivered',delivered_at=now() WHERE id=:sid"
                ),
                args,
            )
            session.execute(
                text(
                    "UPDATE public.orders SET fulfillment_status='delivered' WHERE id=:oid"
                ),
                args,
            )

    ship(ready["orders"][0])
    schedule_cleanup(db, settings)
    assert api(print_groups.details, gid)["status"] == "ready"
    assert len(original_store.files) == 2
    ship(ready["orders"][1])
    hold = uuid4()
    with pg.connect() as c:
        c.execute(
            text("""INSERT INTO public.retention_holds(id,resource_type,resource_id,reason_code,placed_by)
            VALUES(:id,'order',:oid,'synthetic',:user)"""),
            {"id": hold, "oid": second[0], "user": staff},
        )
        c.commit()
    schedule_cleanup(db, settings)
    assert api(print_groups.details, gid)["status"] == "ready"
    with pg.connect() as c:
        c.execute(
            text(
                "UPDATE public.retention_holds SET released_by=:user,released_at=now() WHERE id=:id"
            ),
            {"id": hold, "user": staff},
        )
        c.commit()
    schedule_cleanup(db, settings)
    assert api(print_groups.details, gid)["status"] == "deletion_pending"
    original_store.fail_delete = True
    assert run_group(db, settings, original_store)
    assert api(print_groups.details, gid)["status"] == "cleanup_failed"
    assert len(original_store.files) == 1
    original_store.fail_delete = False
    with pg.connect() as c:
        c.execute(
            text(
                "UPDATE public.durable_jobs SET next_attempt_at=now() WHERE job_kind='print.group.cleanup'"
            )
        )
        c.commit()
    assert run_group(db, settings, original_store)
    deleted = api(print_groups.details, gid)
    assert (
        deleted["status"] == "deleted" and deleted["deletion_source"] == "all_delivered"
    )
    assert len(original_store.files) == 0 and all(
        file["deleted_at"] for file in deleted["artifacts"]
    )
    assert (
        api(print_groups.groups, history=False, order_id=None, offset=0, limit=20)[
            "items"
        ]
        == []
    )
    assert [claims(group_case, row[0]) for row in (first, second)] == original_claims

    with worker_transaction(db, "synthetic.worker") as session:
        assert (
            session.execute(text("SELECT public.sr_typed_print_handoff()")).scalar_one()
            == 0
        )
    original_recovered_claims = claims(group_case, blocked[0])
    with pg.connect() as c:
        c.execute(
            text(
                "INSERT INTO public.staff_roles(user_id,role) VALUES(:uid,'security_admin')"
            ),
            {"uid": staff},
        )
        c.commit()
    next_receipt = api(
        print_groups.generate,
        print_groups.Confirmation(confirmed=True),
        key="print-new",
    )
    manual_id = UUID(next_receipt["group_id"])
    assert next_receipt["order_count"] == 1
    with pytest.raises(HTTPException) as active:
        api(
            print_groups.delete,
            manual_id,
            print_groups.Deletion(
                confirmed=True, revision=1, reason="Synthetic active generation"
            ),
            key="delete-active",
        )
    assert active.value.status_code == 409
    assert run_group(db, settings, original_store)
    manual = api(print_groups.details, manual_id)
    command = print_groups.Deletion(
        confirmed=True, revision=manual["revision"], reason="Synthetic manual deletion"
    )
    with pytest.raises(HTTPException) as stale:
        api(print_groups.delete, manual_id, command, key="delete-manual", recent=False)
    assert stale.value.status_code == 403
    accepted = api(print_groups.delete, manual_id, command, key="delete-manual")
    assert api(print_groups.delete, manual_id, command, key="delete-manual") == accepted
    assert run_group(db, settings, original_store)
    archived = api(print_groups.details, manual_id)
    assert archived["deletion_source"] == "manual"
    assert archived["deletion_reason"] == "Synthetic manual deletion"
    assert archived["recoverable_count"] == 1
    assert api(print_groups.pending_orders, offset=0, limit=30)["eligible_count"] == 0
    fresh = api(
        print_groups.regenerate,
        manual_id,
        print_groups.Regeneration(
            confirmed=True,
            revision=archived["revision"],
            unprinted_confirmed=True,
        ),
        key="recover-print",
    )
    assert fresh["status"] == "queued" and fresh["order_count"] == 1
    assert claims(group_case, blocked[0]) == original_recovered_claims
