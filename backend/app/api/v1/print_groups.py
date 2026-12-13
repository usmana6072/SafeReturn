"""Staff-only intake, generation records and private artifact commands."""

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator
from sqlalchemy import text

from app.api.auth import AccessError, Authenticated, authorize, require_staff
from app.api.v1.catalog import fail
from app.api.v1.fulfillment import shipping
from app.api.v1.printing import occurrences, print_occurrence_products, record
from app.api.v1.shipping_addresses import PrivateRoute
from app.core.print_group_render import MAX_COPIES, MAX_ORDERS
from app.core.print_render import (
    PrintUnavailable,
    canonical,
    digest,
    use_public_qr_origin,
)
from app.core.profile_crypto import encrypt
from app.db.print_groups import group_row, installed, lock_orders, queue
from app.db.template_registry import gate, order_specs, registry_manifest
from app.integrations.print_group_storage import PREFIX, group_store

router = APIRouter(prefix="/admin/print-groups", route_class=PrivateRoute)
PRIVATE = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
}
GROUP_FIELDS = (
    "id",
    "reference",
    "created_at",
    "revision",
    "status",
    "order_count",
    "logical_count",
    "copy_count",
    "attempts",
    "failure_code",
    "ready_at",
    "delivered_count",
    "held",
    "deletion_source",
    "deletion_requested_at",
    "deleted_at",
)


class Confirmation(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    confirmed: StrictBool

    @field_validator("confirmed")
    @classmethod
    def confirmed_required(cls, value):
        if not value:
            raise ValueError("Explicit confirmation is required")
        return value


class Revision(Confirmation):
    revision: int = Field(ge=1, strict=True)


class Deletion(Revision):
    reason: str = Field(min_length=4, max_length=500)


class Regeneration(Revision):
    unprinted_confirmed: StrictBool

    @field_validator("unprinted_confirmed")
    @classmethod
    def unprinted_required(cls, value):
        return cls.confirmed_required(value)


def require_role(context, *, delete=False):
    require_staff(context, "operations")
    roles = set(
        context.session.execute(
            text("""
        SELECT role FROM public.staff_roles WHERE user_id=:uid AND revoked_at IS NULL
    """),
            {"uid": context.principal.user_id},
        ).scalars()
    )
    if (
        "operations" not in roles
        or delete
        and not roles.intersection({"security_admin", "superadmin"})
    ):
        raise AccessError(403)
    if delete:
        stamp = context.principal.authentication_time
        if stamp is None or not 0 <= datetime.now(UTC).timestamp() - stamp <= 300:
            fail(403, "REAUTH_REQUIRED")
    return bool(roles.intersection({"security_admin", "superadmin"}))


def admit(context, request, response, *, delete=False):
    response.headers.update(PRIVATE)
    # Browser requests must use the same-origin BFF. Bearer calls from that relay
    # deliberately have no Origin header when they reach this API.
    if (
        request.headers.get("origin")
        or request.headers.get("sec-fetch-site") == "cross-site"
    ):
        raise AccessError(403)
    can_delete = require_role(context, delete=delete)
    if not installed(context.session):
        fail(503, "PRINT_GROUPS_UNAVAILABLE")
    return can_delete


def project(row):
    return {key: row[key] for key in GROUP_FIELDS}


def load_group(db, gid, *, lock=False):
    row = group_row(db, gid, lock=lock)
    if row is None:
        raise AccessError(404)
    return row


def version(row, expected):
    if row["revision"] != expected:
        fail(412, "VERSION_MISMATCH")


@router.get("/pending-orders")
def pending_orders(
    context: Authenticated,
    request: Request,
    response: Response,
    offset: int = Query(0, ge=0),
    limit: int = Query(30, ge=1, le=60),
):
    admit(context, request, response)
    db = context.session
    gate(db)
    value = db.execute(
        text("""
        WITH candidates AS MATERIALIZED (SELECT * FROM public.sr_print_group_candidates(NULL))
        SELECT jsonb_build_object(
            'enabled',public.sr_print_group_enabled(),
            'eligible_count',count(*) FILTER (WHERE blocker IS NULL),
            'blocked_count',count(*) FILTER (WHERE blocker IS NOT NULL),
            'copy_count',coalesce(sum(copy_count) FILTER (WHERE blocker IS NULL),0),
            'items',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY page.verified_at NULLS LAST,page.order_id)
                FROM (SELECT * FROM candidates ORDER BY verified_at NULLS LAST,order_id OFFSET :offset LIMIT :limit) page),'[]')
        ) FROM candidates
    """),
        {"offset": offset, "limit": limit},
    ).scalar_one()
    return {
        **value,
        "enabled": value["enabled"] and request.app.state.settings.print_enabled,
        "offset": offset,
        "limit": limit,
    }


@router.get("")
def groups(
    context: Authenticated,
    request: Request,
    response: Response,
    history: bool = False,
    order_id: UUID | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=40),
):
    can_delete = admit(context, request, response)
    db = context.session
    filters = """
        FROM public.print_groups g
        WHERE (CAST(:oid AS uuid) IS NULL OR EXISTS(
            SELECT 1 FROM public.print_group_orders m WHERE m.group_id=g.id AND m.order_id=:oid))
    """
    params = {"history": history, "oid": order_id, "offset": offset, "limit": limit}
    counts = (
        db.execute(
            text(
                """
        SELECT count(*) FILTER(WHERE status IN ('queued','rendering','uploading')) AS active,
               count(*) FILTER(WHERE status IN ('failed','cleanup_failed')) AS failed,
               count(*) FILTER(WHERE status='ready') AS ready,
               count(*) FILTER(WHERE status='deleted') AS completed
    """
                + filters
            ),
            params,
        )
        .mappings()
        .one()
    )
    selected = (
        db.execute(
            text(
                """
        SELECT g.*,public.sr_print_group_delivered(g.id) AS delivered_count, public.sr_print_group_held(g.id) AS held
    """
                + filters
                + """
        AND (g.status='deleted')=:history
        ORDER BY g.created_at DESC,g.id DESC OFFSET :offset LIMIT (:limit+1)
    """
            ),
            params,
        )
        .mappings()
        .all()
    )
    return {
        "items": [project(row) for row in selected[:limit]],
        "counts": dict(counts),
        "can_delete": can_delete,
        "has_more": len(selected) > limit,
    }


@router.get("/{group_id}")
def details(
    group_id: UUID, context: Authenticated, request: Request, response: Response
):
    can_delete = admit(context, request, response)
    db = context.session
    row = load_group(db, group_id)
    items = (
        db.execute(
            text("""
        SELECT m.order_id,m.order_number,m.job_id,m.sequence,m.logical_count,m.copy_count,
            m.manifest_sha256,j.status AS qa_status,o.fulfillment_status,
            (SELECT approved FROM public.print_job_qa q WHERE q.print_job_id=j.id
             ORDER BY q.created_at DESC,q.id DESC LIMIT 1) AS qa_approved,
            (SELECT status FROM public.shipments WHERE order_id=o.id ORDER BY created_at DESC,id DESC LIMIT 1) AS shipment_status
        FROM public.print_group_orders m JOIN public.print_jobs j ON j.id=m.job_id
        JOIN public.orders o ON o.id=m.order_id WHERE m.group_id=:gid ORDER BY m.sequence
    """),
            {"gid": group_id},
        )
        .mappings()
        .all()
    )
    artifacts = (
        db.execute(
            text("""
        SELECT kind,sha256_hex,size_bytes,uploaded_at,deleted_at FROM public.print_group_artifacts
        WHERE group_id=:gid ORDER BY kind DESC
    """),
            {"gid": group_id},
        )
        .mappings()
        .all()
    )
    recoverable = 0
    if row["status"] == "deleted" and row["deletion_source"] == "manual":
        gate(db)
        recoverable = db.execute(
            text(
                "SELECT count(*) FROM public.sr_print_group_candidates(:gid) WHERE blocker IS NULL"
            ),
            {"gid": group_id},
        ).scalar_one()
    return {
        **project(row),
        "orders": [dict(item) for item in items],
        "artifacts": [
            dict(item, filename=f"{row['reference']}-{item['kind']}.pdf")
            for item in artifacts
        ],
        "recoverable_count": recoverable,
        "can_delete": can_delete,
        "deletion_reason": row["deletion_reason"] if can_delete else None,
        "deletion_requested_by": row["deletion_requested_by"] if can_delete else None,
    }


def freeze_order(db, settings, candidate, gid):
    oid = candidate["order_id"]
    specs = order_specs(db, oid)
    source = print_occurrence_products(db, oid, occurrences(db, oid))
    source.sort(
        key=lambda row: (
            row["product_order"],
            row["product_id"],
            row["product_title"],
            row["size_mm"],
            row["use_id"],
        )
    )
    manifest = use_public_qr_origin(
        registry_manifest(specs, source), settings.print_template_public_origin
    )
    if (
        sum(item["copies"] for item in manifest["occurrences"])
        != candidate["copy_count"]
    ):
        raise PrintUnavailable("group_manifest_mismatch")
    delivery = {
        key: value.strip()
        for key, value in shipping(db, settings, oid).items()
        if key != "shipping_address_id" and isinstance(value, str) and value.strip()
    }
    if not all(
        delivery.get(key) for key in ("recipient_name", "phone", "address", "city")
    ):
        raise PrintUnavailable("delivery_snapshot_unavailable")
    ship_hash = db.execute(
        text("SELECT public.sr_print_group_shipping(:oid)"), {"oid": oid}
    ).scalar_one()
    ciphertext, key_version = encrypt(
        settings,
        oid,
        "print-group-order",
        canonical({"manifest": manifest, "delivery": delivery}),
        gid,
    )
    return {
        "oid": oid,
        "group_id": gid,
        "order_number": candidate["order_number"],
        "logical_count": candidate["logical_count"],
        "copy_count": candidate["copy_count"],
        "fingerprint": digest(manifest),
        "shipping_hash": ship_hash,
        "cipher": ciphertext,
        "kv": key_version,
    }


def generate_work(context, request, settings, source=None, expected_revision=None):
    db = context.session
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended('print-group-intake',0))")
    )
    if (
        not db.execute(text("SELECT public.sr_print_group_enabled()")).scalar_one()
        or not settings.print_enabled
    ):
        fail(409, "PRINT_GROUP_INTAKE_DISABLED")
    try:
        group_store(request)
    except PrintUnavailable:
        fail(503, "GROUP_STORAGE_UNAVAILABLE")
    if source:
        row = load_group(db, source, lock=True)
        version(row, expected_revision)
        if row["status"] != "deleted" or row["deletion_source"] != "manual":
            fail(409, "PRINT_GROUP_NOT_RECOVERABLE")
    snapshot = (
        db.execute(
            text("""
        WITH candidates AS MATERIALIZED (SELECT * FROM public.sr_print_group_candidates(:source))
        SELECT count(*) FILTER(WHERE blocker IS NULL) AS eligible,
               count(*) FILTER(WHERE blocker IS NOT NULL) AS blocked,
               coalesce(sum(copy_count) FILTER(WHERE blocker IS NULL),0) AS copies,
               coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.verified_at,p.order_id)
                 FROM (SELECT * FROM candidates WHERE blocker IS NULL
                       ORDER BY verified_at,order_id LIMIT :limit) p),'[]') AS orders
        FROM candidates
    """),
            {"source": source, "limit": MAX_ORDERS + 1},
        )
        .mappings()
        .one()
    )
    if not snapshot["eligible"]:
        return {
            "group_id": None,
            "reference": None,
            "status": "empty",
            "order_count": 0,
            "copy_count": 0,
            "blocked_count": snapshot["blocked"],
        }, source
    if snapshot["eligible"] > MAX_ORDERS or snapshot["copies"] > MAX_COPIES:
        fail(409, "GROUP_CAPACITY_EXCEEDED")
    eligible = [dict(row, order_id=UUID(row["order_id"])) for row in snapshot["orders"]]
    ids = [row["order_id"] for row in eligible]
    db.execute(
        text("SELECT id FROM public.orders WHERE id=ANY(:ids) ORDER BY id FOR UPDATE"),
        {"ids": ids},
    )
    rechecked = {
        row
        for row in db.execute(
            text("""
        SELECT order_id FROM public.sr_print_group_candidates(:source)
        WHERE order_id=ANY(:ids) AND blocker IS NULL
    """),
            {"source": source, "ids": ids},
        ).scalars()
    }
    if set(ids) != rechecked:
        fail(409, "PRINT_ELIGIBILITY_CHANGED")
    gid = uuid4()
    reference = "SR-PG-" + gid.hex.upper()
    manifest = []
    for candidate in eligible:
        try:
            manifest.append(freeze_order(db, settings, candidate, gid))
        except PrintUnavailable:
            fail(409, "PRINT_PRODUCTION_DATA_INVALID")
    if source:
        db.execute(
            text("""
            UPDATE public.print_group_orders SET released_at=clock_timestamp()
            WHERE group_id=:source AND order_id=ANY(:ids) AND released_at IS NULL
        """),
            {"source": source, "ids": ids},
        )
    db.execute(
        text("""
        INSERT INTO public.print_groups(id,reference,requested_by,status,order_count,logical_count,copy_count)
        VALUES(:gid,:ref,:actor,'queued',:orders,:logical,:copies)
    """),
        {
            "gid": gid,
            "ref": reference,
            "actor": context.principal.user_id,
            "orders": len(ids),
            "logical": sum(row["logical_count"] for row in manifest),
            "copies": snapshot["copies"],
        },
    )
    for position, item in enumerate(manifest, 1):
        jid = uuid4()
        db.execute(
            text("""
            INSERT INTO public.print_jobs(id,order_id,job_revision,status,template_fingerprint,render_config,print_group_id)
            SELECT :job,:oid,coalesce(max(job_revision),0)+1,'queued',:fingerprint,
                jsonb_build_object('template_key','safereturn-locked-v1','template_version',1,
                    'locale','en-ur','page_size','A4','margin_mm',10),:group_id
            FROM public.print_jobs WHERE order_id=:oid
        """),
            {**item, "job": jid},
        )
        db.execute(
            text("""
            INSERT INTO public.print_group_orders(group_id,order_id,job_id,sequence,order_number,logical_count,copy_count,
                manifest_sha256,shipping_sha256,payload_ciphertext,payload_key_version)
            VALUES(:group_id,:oid,:job,:position,:order_number,:logical_count,:copy_count,:fingerprint,:shipping_hash,:cipher,:kv)
        """),
            {**item, "job": jid, "position": position},
        )
    for kind in ("stickers", "delivery"):
        db.execute(
            text("""
            INSERT INTO public.print_group_artifacts(id,group_id,kind,public_id)
            VALUES(:id,:gid,:kind,:key)
        """),
            {
                "id": uuid4(),
                "gid": gid,
                "kind": kind,
                "key": f"{PREFIX}{gid}/1/{kind}.pdf",
            },
        )
    queue(db, gid, "render", 1)
    return {
        "group_id": gid,
        "reference": reference,
        "status": "queued",
        "order_count": len(ids),
        "copy_count": snapshot["copies"],
        "blocked_count": snapshot["blocked"],
    }, gid


def run_command(context, request, operation, payload, work):
    from app.workers.print_service import trigger_print_worker

    result = record(context, request, "print.group." + operation, payload, work)
    trigger_print_worker()
    return result


@router.post("/generate", status_code=202)
def generate(
    body: Confirmation, context: Authenticated, request: Request, response: Response
):
    admit(context, request, response)
    return run_command(
        context,
        request,
        "generate",
        body.model_dump(),
        lambda settings: generate_work(context, request, settings),
    )


@router.post("/{group_id}/regenerate", status_code=202)
def regenerate(
    group_id: UUID,
    body: Regeneration,
    context: Authenticated,
    request: Request,
    response: Response,
):
    admit(context, request, response, delete=True)
    return run_command(
        context,
        request,
        "regenerate",
        {"group_id": group_id, **body.model_dump()},
        lambda settings: generate_work(
            context, request, settings, group_id, body.revision
        ),
    )


@router.post("/{group_id}/retry", status_code=202)
def retry(
    group_id: UUID,
    body: Revision,
    context: Authenticated,
    request: Request,
    response: Response,
):
    admit(context, request, response)

    def work(settings):
        db = context.session
        lock_orders(db, group_id)
        row = load_group(db, group_id, lock=True)
        version(row, body.revision)
        if row["status"] != "failed":
            fail(409, "PRINT_GROUP_NOT_RETRYABLE")
        db.execute(
            text("""
            UPDATE public.print_groups SET status='queued',revision=revision+1,failure_code=NULL WHERE id=:gid
        """),
            {"gid": group_id},
        )
        db.execute(
            text("""
            UPDATE public.print_jobs SET status='queued',failure_code=NULL WHERE print_group_id=:gid
        """),
            {"gid": group_id},
        )
        queue(db, group_id, "render", body.revision + 1)
        return {"group_id": group_id, "status": "queued"}, group_id

    return run_command(
        context, request, "retry", {"group_id": group_id, **body.model_dump()}, work
    )


@router.post("/{group_id}/delete", status_code=202)
def delete(
    group_id: UUID,
    body: Deletion,
    context: Authenticated,
    request: Request,
    response: Response,
):
    admit(context, request, response, delete=True)

    def work(settings):
        db = context.session
        lock_orders(db, group_id)
        row = load_group(db, group_id, lock=True)
        if row["status"] in {"deletion_pending", "cleanup_failed", "deleted"}:
            return {"group_id": group_id, "status": row["status"]}, group_id
        version(row, body.revision)
        if row["status"] not in {"ready", "failed"}:
            fail(409, "PRINT_GROUP_GENERATION_ACTIVE")
        if row["held"]:
            fail(409, "PRINT_GROUP_RETENTION_HOLD")
        if db.execute(
            text("""
            SELECT EXISTS(SELECT 1 FROM public.print_group_orders m JOIN public.shipments s ON s.order_id=m.order_id
                WHERE m.group_id=:gid AND s.status IN ('preparing','packed'))
        """),
            {"gid": group_id},
        ).scalar_one():
            fail(409, "PRINT_GROUP_PACKING_ACTIVE")
        db.execute(
            text("""
            UPDATE public.print_groups SET status='deletion_pending',revision=revision+1,
                deletion_source='manual',deletion_reason=:reason,deletion_requested_by=:actor,
                deletion_requested_at=clock_timestamp(),failure_code=NULL WHERE id=:gid
        """),
            {
                "gid": group_id,
                "reason": body.reason,
                "actor": context.principal.user_id,
            },
        )
        queue(db, group_id, "cleanup", body.revision + 1)
        return {"group_id": group_id, "status": "deletion_pending"}, group_id

    return run_command(
        context, request, "delete", {"group_id": group_id, **body.model_dump()}, work
    )


@router.post("/{group_id}/download/{kind}")
def download(
    group_id: UUID,
    kind: Literal["stickers", "delivery"],
    context: Authenticated,
    request: Request,
    response: Response,
):
    admit(context, request, response)
    if kind == "delivery":
        require_staff(context, "operations")  # fulfillment.manage role
    db = context.session
    row = load_group(db, group_id)
    if row["status"] != "ready":
        fail(410, "PRINT_GROUP_ARTIFACT_UNAVAILABLE")
    item = (
        db.execute(
            text("""
        SELECT * FROM public.print_group_artifacts WHERE group_id=:gid AND kind=:kind
          AND uploaded_at IS NOT NULL AND deleted_at IS NULL
    """),
            {"gid": group_id, "kind": kind},
        )
        .mappings()
        .one_or_none()
    )
    if item is None:
        fail(410, "PRINT_GROUP_ARTIFACT_UNAVAILABLE")
    try:
        data = group_store(request).download(item)
    except PrintUnavailable:
        fail(503, "GROUP_STORAGE_UNAVAILABLE")
    gate(db)
    lock_orders(db, group_id)
    current = load_group(db, group_id, lock=True)
    if (
        current["status"] != "ready"
        or not db.execute(
            text("SELECT public.sr_print_group_valid(:gid)"), {"gid": group_id}
        ).scalar_one()
    ):
        fail(409, "PRINT_GROUP_BINDING_CHANGED")
    require_role(authorize(db, context.principal))
    db.execute(
        text("""
        INSERT INTO public.audit_events(actor_user_id,actor_kind,action,target_type,target_id,reason,safe_details)
        VALUES(:actor,'staff','print.group.download','print_group',:gid,'authorized print group download',
               jsonb_build_object('outcome',CAST(:kind AS text)))
    """),
        {"actor": context.principal.user_id, "gid": group_id, "kind": kind},
    )
    return Response(
        data,
        media_type="application/pdf",
        headers={
            **PRIVATE,
            "Content-Disposition": f'attachment; filename="{row["reference"]}-{kind}.pdf"',
            "Content-Security-Policy": "sandbox",
        },
    )
