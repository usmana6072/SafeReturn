"""Fenced durable print worker. CPU/provider I/O runs outside critical DB locks."""

import argparse
import json
import logging
import signal
from threading import Event
from time import monotonic
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.api.auth import AccessError
from app.api.v1.printing import binding_matches, enqueue, occurrences
from app.core.config import Settings
from app.core.print_render import PrintUnavailable, digest, has_retired_qr_origin, render_pdf
from app.core.profile_crypto import ProfileCryptoUnavailable, decrypt
from app.db.runtime import worker_transaction
from app.db.session import Database
from app.db.template_registry import gate, order_specs
from app.integrations.print_storage import PrintStore

logger = logging.getLogger(__name__)


class LeaseLost(Exception):
    pass


def claim(database, s, job_id=None):
    owner = s.print_worker_id[:60] + ":" + uuid4().hex
    financial_filter = (
        " AND public.sr_financial_order_clear(order_id) "
        if getattr(s, "financial_review_enabled", False)
        else " "
    )
    with worker_transaction(database, owner) as db:
        gate(db)
        if db.execute(text("SELECT to_regprocedure('public.sr_typed_print_handoff()') IS NOT NULL")).scalar_one() is True:
            db.execute(text("SELECT public.sr_typed_print_handoff()"))
        row = (
            db.execute(
                text(
                    """SELECT * FROM public.durable_jobs WHERE (job_kind='print.render' OR (job_kind='allocation.finalize' AND idempotency_key LIKE 'print.request:%')) AND (CAST(:id AS uuid) IS NULL OR id=:id) AND ((status IN('pending','retry') AND next_attempt_at<=clock_timestamp()) OR (status='leased' AND lease_until<=clock_timestamp()))"""
                    + financial_filter
                    + "ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1"
                ),
                {"id": job_id},
            )
            .mappings()
            .one_or_none()
        )
        if row is None:
            return None
        if row["attempt_count"] >= s.print_max_attempts:
            db.execute(
                text(
                    "UPDATE public.durable_jobs SET status='dead',lease_owner=NULL,lease_until=NULL,last_error_code='attempts_exhausted' WHERE id=:id"
                ),
                {"id": row["id"]},
            )
            return None
        db.execute(
            text(
                "UPDATE public.durable_jobs SET status='leased',lease_owner=:owner,lease_until=clock_timestamp()+make_interval(secs=>:seconds),attempt_count=attempt_count+1 WHERE id=:id"
            ),
            {"id": row["id"], "owner": owner, "seconds": s.print_lease_seconds},
        )
        return dict(row, lease_owner=owner, attempt_count=row["attempt_count"] + 1)


def fence(db, lease, *, admit=True):
    gate(db)
    if db.execute(text("SELECT to_regprocedure('public.sr_print_worker_order_lock(uuid)') IS NOT NULL")).scalar_one() is True:
        db.execute(text("SELECT public.sr_print_worker_order_lock(:id)"), {"id": lease["order_id"]})
    if admit:
        order_specs(db,lease["order_id"])
    ok = db.execute(
        text(
            "SELECT id FROM public.durable_jobs WHERE id=:id AND status='leased' AND lease_owner=:owner AND attempt_count=:attempt AND lease_until>clock_timestamp() FOR UPDATE"
        ),
        {
            "id": lease["id"],
            "owner": lease["lease_owner"],
            "attempt": lease["attempt_count"],
        },
    ).first()
    if ok is None:
        raise LeaseLost()


def complete(db, lease):
    completed = db.execute(
        text(
            "UPDATE public.durable_jobs SET status='completed',completed_at=clock_timestamp(),lease_owner=NULL,lease_until=NULL,last_error_code=NULL WHERE id=:id AND status='leased' AND lease_owner=:owner AND attempt_count=:attempt AND lease_until>clock_timestamp() RETURNING id"
        ),
        {
            "id": lease["id"],
            "owner": lease["lease_owner"],
            "attempt": lease["attempt_count"],
        },
    ).scalar_one_or_none()
    if completed is None:
        raise LeaseLost()


def run_one(database, s, storage=None, job_id=None):
    if not s.print_enabled:
        raise PrintUnavailable("print_disabled")
    try:
        lease = claim(database, s, job_id)
    except SQLAlchemyError as error:
        if (
            getattr(
                getattr(getattr(error, "orig", None), "diag", None),
                "constraint_name",
                None,
            )
            == "financial_review_fence"
        ):
            return False
        raise
    if lease is None:
        return False
    try:
        if lease["job_kind"] == "allocation.finalize":
            with worker_transaction(database, lease["lease_owner"]) as db:
                fence(db, lease)
                existing = db.execute(
                    text("SELECT id FROM public.print_jobs WHERE order_id=:id"),
                    {"id": lease["order_id"]},
                ).first()
                if existing is None:
                    enqueue(db, s, lease["order_id"], 0, "automatic paid-order render")
                complete(db, lease)
            return True
        with worker_transaction(database, lease["lease_owner"]) as db:
            fence(db, lease)
            rows = occurrences(db, lease["order_id"], s)
            manifest = json.loads(
                decrypt(
                    s,
                    lease["order_id"],
                    "print-render",
                    lease["payload_ciphertext"],
                    lease["payload_key_version"],
                )
            )
            if not binding_matches(rows, manifest):
                raise PrintUnavailable("binding_changed")
            job = db.execute(
                text("SELECT template_fingerprint FROM public.print_jobs WHERE id=:id"),
                {"id": lease["print_job_id"]},
            ).scalar_one()
            if job != digest(manifest):
                raise PrintUnavailable("manifest_integrity_failure")
            if has_retired_qr_origin(manifest):
                raise PrintUnavailable("qr_destination_reprint_required")
            db.execute(
                text(
                    "UPDATE public.print_jobs SET status='rendering',attempt_count=attempt_count+1,failure_code=NULL WHERE id=:id"
                ),
                {"id": lease["print_job_id"]},
            )
        # No transaction held during shaping, PDF generation or HTTP.
        asset_root = getattr(s, "print_template_asset_root", None)
        if asset_root:
            data, info = render_pdf(manifest, asset_root=asset_root)
        else:
            data, info = render_pdf(manifest)
        key = (
            "order-print/"
            + str(lease["order_id"])
            + "/"
            + str(lease["print_job_id"])
            + "/"
            + digest(manifest)
            + ".pdf"
        )
        (storage or PrintStore(s)).upload(key, data)
        with worker_transaction(database, lease["lease_owner"]) as db:
            gate(db)
            rows = occurrences(db, lease["order_id"], s)
            if not rows or not binding_matches(rows, manifest):
                raise PrintUnavailable("binding_changed")
            fence(db, lease)
            aid = uuid4()
            db.execute(
                text(
                    "INSERT INTO public.print_artifacts(id,print_job_id,object_key,format,sha256_hex,size_bytes) VALUES(:id,:jid,:key,'pdf',:sha,:size) ON CONFLICT(object_key) DO NOTHING"
                ),
                {
                    "id": aid,
                    "jid": lease["print_job_id"],
                    "key": key,
                    "sha": info["sha256"],
                    "size": len(data),
                },
            )
            stored = db.execute(
                text(
                    "SELECT sha256_hex FROM public.print_artifacts WHERE object_key=:key"
                ),
                {"key": key},
            ).scalar_one()
            if stored != info["sha256"]:
                raise PrintUnavailable("artifact_integrity_failure")
            db.execute(
                text(
                    "UPDATE public.print_jobs SET status='ready',failure_code=NULL WHERE id=:id"
                ),
                {"id": lease["print_job_id"]},
            )
            db.execute(
                text(
                    "INSERT INTO public.audit_events(actor_kind,action,target_type,target_id,reason,safe_details) VALUES('system','print.ready','print_job',:id,'fenced vector render completed','{}'::jsonb)"
                ),
                {"id": lease["print_job_id"]},
            )
            complete(db, lease)
        return True
    except LeaseLost:
        return False
    except (
        PrintUnavailable,
        ProfileCryptoUnavailable,
        SQLAlchemyError,
        HTTPException,
        AccessError,
    ) as error:
        code = (
            (
                "financial_review_required"
                if isinstance(error.detail, dict)
                and error.detail.get("code") == "FINANCIAL_REVIEW_REQUIRED"
                else "print_policy_denied"
            )
            if isinstance(error, HTTPException)
            else "print_policy_denied"
            if isinstance(error, AccessError)
            else str(error)
            if isinstance(error, PrintUnavailable)
            else "database_recheck_failed"
            if isinstance(error, SQLAlchemyError)
            else "crypto_unavailable"
        )
        if not code or len(code) > 80:
            code = "print_unavailable"
        logger.warning("Private print %s attempt failed: %s", lease["job_kind"], code)
        try:
            with worker_transaction(database, lease["lease_owner"]) as db:
                # Failure bookkeeping cannot release an artifact and must remain
                # possible after a security withdrawal denied admission.
                fence(db, lease, admit=False)
                if lease["print_job_id"]:
                    db.execute(
                        text(
                            "UPDATE public.print_jobs SET status='failed',failure_code=:code WHERE id=:id"
                        ),
                        {"id": lease["print_job_id"], "code": code},
                    )
                db.execute(
                    text(
                        "UPDATE public.durable_jobs SET status=:status,lease_owner=NULL,lease_until=NULL,last_error_code=:code,next_attempt_at=clock_timestamp()+make_interval(secs=>:delay) WHERE id=:id"
                    ),
                    {
                        "id": lease["id"],
                        "status": "dead"
                        if lease["attempt_count"] >= s.print_max_attempts
                        else "retry",
                        "code": code,
                        "delay": min(3600, 30 * 2 ** lease["attempt_count"]),
                    },
                )
        except (LeaseLost, SQLAlchemyError):
            pass
        return False


def main():
    from app.workers.print_groups import run_group, schedule_cleanup

    p = argparse.ArgumentParser(
        description="Private print worker; one lease per iteration"
    )
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--once", action="store_true")
    mode.add_argument("--poll-seconds", type=int)
    args = p.parse_args()
    if args.poll_seconds is not None and not 5 <= args.poll_seconds <= 300:
        p.error("--poll-seconds must be between 5 and 300")
    s = Settings()
    if not s.print_enabled:
        raise SystemExit("Private printing is disabled")
    database = Database.from_settings(
        s.model_copy(update={"database_url": s.worker_database_url})
    )
    if not database or not s.worker_database_url:
        raise SystemExit("Dedicated worker configuration required")
    try:
        logging.basicConfig(level=logging.INFO)
        try:
            storage = PrintStore(s)
        except PrintUnavailable as error:
            raise SystemExit(f"Private print worker configuration: {error}") from None
        if args.once:
            schedule_cleanup(database, s)
            run_group(database, s)
            run_one(database, s, storage)
        else:
            stopped = Event()
            for stop in (signal.SIGINT, signal.SIGTERM):
                signal.signal(stop, lambda *_: stopped.set())
            logger.info("Private print worker started with a %s second poll interval", args.poll_seconds)
            while not stopped.is_set():
                started = monotonic()
                try:
                    schedule_cleanup(database, s)
                    run_group(database, s)
                    run_one(database, s, storage)
                except SQLAlchemyError:
                    logger.warning("Private print queue temporarily unavailable")
                stopped.wait(max(0, args.poll_seconds - (monotonic() - started)))
    finally:
        database.close()


if __name__ == "__main__":
    main()
