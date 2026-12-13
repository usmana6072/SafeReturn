"""Durable group renders and retention using the production print worker pool."""

import logging
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Thread
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.print_group_render import render_group
from app.core.print_render import PrintUnavailable
from app.core.profile_crypto import ProfileCryptoUnavailable
from app.db.print_groups import decode_order, group_row, installed, lock_orders, queue
from app.db.runtime import worker_transaction
from app.db.template_registry import gate
from app.integrations.print_group_storage import GroupStore

logger = logging.getLogger(__name__)


class GroupLeaseLost(Exception):
    pass


def claim_group(database, settings):
    owner = settings.print_worker_id[:60] + ":" + uuid4().hex
    with worker_transaction(database, owner) as db:
        if not installed(db):
            return None
        job = (
            db.execute(
                text("""
            SELECT * FROM public.durable_jobs WHERE print_group_id IS NOT NULL
             AND ((status IN ('pending','retry') AND next_attempt_at<=now())
                OR (status='leased' AND lease_until<=now()))
            ORDER BY next_attempt_at,created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
        """)
            )
            .mappings()
            .one_or_none()
        )
        if job is None:
            return None
        db.execute(
            text("""
            UPDATE public.durable_jobs SET status='leased',lease_owner=:owner,
              lease_until=clock_timestamp()+make_interval(secs=>:seconds),attempt_count=attempt_count+1
              WHERE id=:id
        """),
            {"id": job["id"], "owner": owner, "seconds": settings.print_lease_seconds},
        )
        return dict(job, lease_owner=owner, attempt_count=job["attempt_count"] + 1)


def fence(db, job, seconds):
    ok = db.execute(
        text("""
        UPDATE public.durable_jobs SET lease_until=clock_timestamp()+make_interval(secs=>:seconds)
        WHERE id=:id AND status='leased' AND lease_owner=:owner AND lease_until>clock_timestamp()
        RETURNING id
    """),
        {"id": job["id"], "owner": job["lease_owner"], "seconds": seconds},
    ).scalar_one_or_none()
    if ok is None:
        raise GroupLeaseLost()


def verify_bindings(db, gid):
    if not db.execute(
        text("SELECT public.sr_print_group_valid(:gid)"), {"gid": gid}
    ).scalar_one():
        raise PrintUnavailable("group_order_binding_changed")


def audit(db, gid, action):
    db.execute(
        text("""
        INSERT INTO public.audit_events(actor_kind,action,target_type,target_id,reason,safe_details)
        VALUES('system',:action,'print_group',:gid,'durable print group operation','{}'::jsonb)
    """),
        {"gid": gid, "action": action},
    )


def update_jobs(db, gid, status, code=None):
    db.execute(
        text("""
        UPDATE public.print_jobs SET status=:status, failure_code=:code
        WHERE print_group_id=:gid
    """),
        {"gid": gid, "status": status, "code": code},
    )


def complete(db, job):
    db.execute(
        text("""
        UPDATE public.durable_jobs SET status='completed',completed_at=clock_timestamp(),
            lease_owner=NULL,lease_until=NULL,last_error_code=NULL WHERE id=:id
    """),
        {"id": job["id"]},
    )


def render(database, settings, job, storage):
    gid = job["print_group_id"]
    owner = job["lease_owner"]
    seconds = settings.print_lease_seconds
    with worker_transaction(database, owner) as db:
        gate(db)
        lock_orders(db, gid)
        fence(db, job, seconds)
        db.execute(
            text("""
            UPDATE public.print_groups SET status='rendering',attempts=attempts+1,
                revision=revision+1,failure_code=NULL WHERE id=:gid
        """),
            {"gid": gid},
        )
        if job["attempt_count"] > settings.print_max_attempts:
            raise PrintUnavailable("group_render_attempts_exhausted")
        verify_bindings(db, gid)
        update_jobs(db, gid, "rendering")
        members = (
            db.execute(
                text("""
            SELECT * FROM public.print_group_orders WHERE group_id=:gid ORDER BY sequence
        """),
                {"gid": gid},
            )
            .mappings()
            .all()
        )
        group = group_row(db, gid)
        if (
            [row["sequence"] for row in members]
            != list(range(1, group["order_count"] + 1))
            or sum(row["copy_count"] for row in members) != group["copy_count"]
            or sum(row["logical_count"] for row in members) != group["logical_count"]
        ):
            raise PrintUnavailable("group_manifest_integrity_failed")
    orders = [decode_order(settings, row) for row in members]

    with TemporaryDirectory(prefix="safereturn-print-") as directory:
        paths = {
            kind: Path(directory) / f"{kind}.pdf" for kind in ("stickers", "delivery")
        }
        artifact_info = render_group(
            paths["stickers"],
            paths["delivery"],
            orders,
            asset_root=settings.print_template_asset_root,
        )
        with worker_transaction(database, owner) as db:
            fence(db, job, seconds)
            rows = (
                db.execute(
                    text("""
                SELECT * FROM public.print_group_artifacts WHERE group_id=:gid ORDER BY kind DESC
            """),
                    {"gid": gid},
                )
                .mappings()
                .all()
            )
            if {row["kind"] for row in rows} != set(paths):
                raise PrintUnavailable("group_artifact_slots_missing")
            artifacts = []
            for row in rows:
                sha, size = artifact_info[row["kind"]]
                if row["sha256_hex"] and (row["sha256_hex"], row["size_bytes"]) != (
                    sha,
                    size,
                ):
                    raise PrintUnavailable("group_retry_checksum_changed")
                db.execute(
                    text("""
                    UPDATE public.print_group_artifacts SET sha256_hex=:sha,size_bytes=:size WHERE id=:id
                """),
                    {"id": row["id"], "sha": sha, "size": size},
                )
                artifacts.append(dict(row, sha256_hex=sha, size_bytes=size))
            db.execute(
                text(
                    "UPDATE public.print_groups SET status='uploading',revision=revision+1 WHERE id=:gid"
                ),
                {"gid": gid},
            )

        for artifact in artifacts:
            with worker_transaction(database, owner) as db:
                fence(db, job, seconds)
            if artifact["uploaded_at"] is not None:
                # Reverify the stored asset before publication after a partial retry.
                storage.check(artifact)
                continue
            asset_id, version = storage.upload(artifact, paths[artifact["kind"]])
            with worker_transaction(database, owner) as db:
                fence(db, job, seconds)
                db.execute(
                    text("""
                    UPDATE public.print_group_artifacts SET asset_id=:asset,provider_version=:version,
                        uploaded_at=clock_timestamp() WHERE id=:id
                """),
                    {"id": artifact["id"], "asset": asset_id, "version": version},
                )

        with worker_transaction(database, owner) as db:
            gate(db)
            lock_orders(db, gid)
            fence(db, job, seconds)
            verify_bindings(db, gid)
            stored = db.execute(
                text("""
                SELECT count(*) FROM public.print_group_artifacts WHERE group_id=:gid
                    AND uploaded_at IS NOT NULL AND deleted_at IS NULL
            """),
                {"gid": gid},
            ).scalar_one()
            if stored != 2:
                raise PrintUnavailable("group_artifact_slots_missing")
            update_jobs(db, gid, "ready")
            db.execute(
                text("""
                UPDATE public.print_groups SET status='ready',revision=revision+1,
                    ready_at=clock_timestamp(),failure_code=NULL WHERE id=:gid
            """),
                {"gid": gid},
            )
            audit(db, gid, "print.group.ready")
            complete(db, job)


def schedule_cleanup(database, settings):
    with worker_transaction(database, settings.print_worker_id) as db:
        if not installed(db):
            return
        due = (
            db.execute(
                text("""
            SELECT id FROM public.print_groups g WHERE status='ready'
              AND public.sr_print_group_delivered(g.id)=g.order_count
              AND NOT public.sr_print_group_held(g.id) ORDER BY id LIMIT 10
        """)
            )
            .scalars()
            .all()
        )
    for gid in due:
        with worker_transaction(database, settings.print_worker_id) as db:
            lock_orders(db, gid)
            group = group_row(db, gid, lock=True)
            if (
                group["status"] != "ready"
                or group["held"]
                or group["delivered_count"] != group["order_count"]
            ):
                continue
            db.execute(
                text("""
                UPDATE public.print_groups SET status='deletion_pending',revision=revision+1,
                    deletion_source='all_delivered',deletion_requested_at=clock_timestamp() WHERE id=:gid
            """),
                {"gid": gid},
            )
            queue(db, gid, "cleanup", group["revision"] + 1)
            audit(db, gid, "print.group.cleanup_requested")


def cleanup(database, settings, job, storage):
    gid = job["print_group_id"]
    owner = job["lease_owner"]
    seconds = settings.print_lease_seconds
    with worker_transaction(database, owner) as db:
        lock_orders(db, gid)
        fence(db, job, seconds)
        group = group_row(db, gid, lock=True)
        if (
            group["status"] not in {"deletion_pending", "cleanup_failed"}
            or group["held"]
            or (
                group["deletion_source"] == "all_delivered"
                and group["delivered_count"] != group["order_count"]
            )
        ):
            raise PrintUnavailable("group_cleanup_blocked")
        artifacts = (
            db.execute(
                text("""
            SELECT * FROM public.print_group_artifacts WHERE group_id=:gid AND deleted_at IS NULL ORDER BY kind DESC
        """),
                {"gid": gid},
            )
            .mappings()
            .all()
        )

    failure = None
    for artifact in artifacts:
        with worker_transaction(database, owner) as db:
            fence(db, job, seconds)
        # An empty checksum means upload never began: the upload intent is committed first.
        try:
            if artifact["sha256_hex"] is not None:
                storage.delete(artifact)
        except PrintUnavailable as error:
            failure = error
            continue
        with worker_transaction(database, owner) as db:
            fence(db, job, seconds)
            db.execute(
                text(
                    "UPDATE public.print_group_artifacts SET deleted_at=clock_timestamp() WHERE id=:id"
                ),
                {"id": artifact["id"]},
            )
    if failure:
        raise failure
    with worker_transaction(database, owner) as db:
        lock_orders(db, gid)
        fence(db, job, seconds)
        removed = db.execute(
            text("""
            SELECT count(*) FROM public.print_group_artifacts WHERE group_id=:gid AND deleted_at IS NOT NULL
        """),
            {"gid": gid},
        ).scalar_one()
        if removed != 2:
            raise PrintUnavailable("group_artifact_slots_missing")
        update_jobs(db, gid, "deleted")
        db.execute(
            text("""
            UPDATE public.print_groups SET status='deleted',revision=revision+1,
                deleted_at=clock_timestamp(),failure_code=NULL WHERE id=:gid
        """),
            {"gid": gid},
        )
        db.execute(
            text("""
            UPDATE public.print_group_orders SET payload_ciphertext=NULL,payload_key_version=NULL WHERE group_id=:gid
        """),
            {"gid": gid},
        )
        audit(db, gid, "print.group.deleted")
        complete(db, job)


def fail_job(database, settings, job, code):
    gid = job["print_group_id"]
    deleting = job["job_kind"] == "print.group.cleanup"
    exhausted = not deleting and job["attempt_count"] >= settings.print_max_attempts
    status = "cleanup_failed" if deleting else "failed" if exhausted else "queued"
    with worker_transaction(database, job["lease_owner"]) as db:
        gate(db)
        lock_orders(db, gid)
        fence(db, job, settings.print_lease_seconds)
        if exhausted:
            update_jobs(db, gid, "failed", code)
        db.execute(
            text("""
            UPDATE public.print_groups SET status=:status,revision=revision+1,failure_code=:code WHERE id=:gid
        """),
            {"gid": gid, "status": status, "code": code},
        )
        db.execute(
            text("""
            UPDATE public.durable_jobs SET status=:status,lease_owner=NULL,lease_until=NULL,last_error_code=:code,
             next_attempt_at=clock_timestamp()+make_interval(secs=>:delay) WHERE id=:id
        """),
            {
                "id": job["id"],
                "status": "dead" if exhausted else "retry",
                "code": code,
                "delay": min(900, 5 * (2 ** min(job["attempt_count"], 8))),
            },
        )


def run_group(database, settings, storage=None):
    job = claim_group(database, settings)
    if job is None:
        return False
    stop = Event()

    def renew():
        while not stop.wait(settings.print_lease_seconds / 4):
            try:
                with worker_transaction(database, job["lease_owner"]) as db:
                    fence(db, job, settings.print_lease_seconds)
            except (GroupLeaseLost, SQLAlchemyError):
                return

    heartbeat = Thread(target=renew, daemon=True, name="print-group-lease")
    heartbeat.start()
    try:
        storage = storage or GroupStore(settings)
        work = render if job["job_kind"] == "print.group.render" else cleanup
        work(database, settings, job, storage)
    except GroupLeaseLost:
        return False
    except (
        PrintUnavailable,
        ProfileCryptoUnavailable,
        SQLAlchemyError,
        OSError,
        ValueError,
        KeyError,
        RuntimeError,
    ) as error:
        if isinstance(error, PrintUnavailable):
            code = str(error)
        elif isinstance(error, ProfileCryptoUnavailable):
            code = "group_crypto_unavailable"
        elif isinstance(error, SQLAlchemyError):
            code = "group_database_unavailable"
        else:
            code = "group_processing_failed"
        logger.warning(
            "Print group %s attempt failed (%s, %s)",
            job["print_group_id"],
            code,
            type(error).__name__,
        )
        try:
            fail_job(database, settings, job, code)
        except GroupLeaseLost:
            return False
    finally:
        stop.set()
        heartbeat.join()
    return True
