"""Persistence helpers shared by the administrator commands and print worker."""

import json

from sqlalchemy import text

from app.core.print_render import PrintUnavailable, digest
from app.core.profile_crypto import decrypt


def installed(db):
    if "print_groups_installed" not in db.info:
        db.info["print_groups_installed"] = db.execute(
            text(
                "SELECT to_regprocedure('public.sr_print_group_enabled()') IS NOT NULL"
            )
        ).scalar_one()
    return db.info["print_groups_installed"] is True


def decode_order(settings, row):
    content = json.loads(
        decrypt(
            settings,
            row["order_id"],
            "print-group-order",
            row["payload_ciphertext"],
            row["payload_key_version"],
            row["group_id"],
        )
    )
    if digest(content["manifest"]) != row["manifest_sha256"]:
        raise PrintUnavailable("group_manifest_integrity_failed")
    return {
        **content,
        "order_id": str(row["order_id"]),
        "order_number": row["order_number"],
        "copy_count": row["copy_count"],
    }


def queue(db, gid, operation, revision):
    db.execute(
        text("""
        INSERT INTO public.durable_jobs(job_kind,aggregate_type,aggregate_id,print_group_id,idempotency_key)
        VALUES(:kind,'print_group',:gid,:gid,:key)
    """),
        {
            "kind": f"print.group.{operation}",
            "gid": gid,
            "key": f"print.group.{operation}:{gid}:{revision}",
        },
    )


def lock_orders(db, gid):
    db.execute(text("SELECT public.sr_print_group_lock_orders(:gid)"), {"gid": gid})


def group_row(db, gid, *, lock=False):
    return (
        db.execute(
            text(
                """
        SELECT g.*,public.sr_print_group_delivered(g.id) AS delivered_count,
               public.sr_print_group_held(g.id) AS held
        FROM public.print_groups g WHERE g.id=:gid
    """
                + (" FOR UPDATE OF g" if lock else "")
            ),
            {"gid": gid},
        )
        .mappings()
        .one_or_none()
    )
