"""Owner order history and audited, serialized operations fulfillment."""

import base64
import hashlib
import json
from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Request
from fastapi.encoders import jsonable_encoder
from pydantic import Field, model_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.api.auth import (
    AccessError,
    Authenticated,
    require_order_owner,
    require_staff,
    require_verified_account,
)
from app.api.v1.catalog import CatalogRoute, fail
from app.api.v1.checkout import Closed
from app.core.profile_crypto import ProfileCryptoUnavailable, decrypt, encrypt

router = APIRouter(tags=["orders and fulfillment"], route_class=CatalogRoute)


def cancellation_projection(context, request, order_id):
    if not request.app.state.settings.cancellation_enabled:
        return {}
    from app.api.v1.cancellations import projection

    return projection(context, order_id)


def rows(session, sql, **params):
    return [
        {k: str(v) if isinstance(v, Decimal) else v for k, v in r.items()}
        for r in session.execute(text(sql), params).mappings()
    ]


def page_cursor(value):
    if value is None:
        return None, None
    try:
        if len(value) > 200:
            raise ValueError()
        stamp, ident = json.loads(
            base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
        )
        stamp = datetime.fromisoformat(stamp)
        if stamp.tzinfo is None:
            raise ValueError()
        return stamp, UUID(ident)
    except (ValueError, TypeError, KeyError):
        fail(422, "INVALID_CURSOR")


def paged(items, limit):
    more = len(items) > limit
    items = items[:limit]
    cursor = None
    if more:
        last = items[-1]
        cursor = (
            base64.urlsafe_b64encode(
                json.dumps([last["created_at"].isoformat(), str(last["id"])]).encode()
            )
            .decode()
            .rstrip("=")
        )
    return {"items": items, "next_cursor": cursor}


def bounds(limit):
    if not 1 <= limit <= 100:
        fail(422, "INVALID_LIMIT")


def order_products(session, order_ids):
    if not order_ids:
        return {}
    products = {order_id: [] for order_id in order_ids}
    for item in rows(session, """SELECT order_id,product_name_snapshot,quantity FROM public.order_logical_items WHERE order_id=ANY(:ids)
        UNION ALL SELECT order_id,product_name_snapshot,quantity FROM public.order_items WHERE order_id=ANY(:ids)
        ORDER BY product_name_snapshot,quantity""", ids=order_ids):
        products[item.pop("order_id")].append(item)
    return products


@router.get("/me/orders", operation_id="API-061")
def list_orders(context: Authenticated, limit: int = 20, cursor: str | None = None):
    bounds(limit)
    stamp, ident = page_cursor(cursor)
    return paged(
        rows(
            context.session,
            """SELECT id,order_number,order_status,payment_status,fulfillment_status,
      currency_code,subtotal_pkr,total_pkr,created_at,placed_at FROM public.orders
      WHERE customer_user_id=:uid AND (CAST(:stamp AS timestamptz) IS NULL OR (created_at,id)<(:stamp,:ident))
      ORDER BY created_at DESC,id DESC LIMIT :limit""",
            uid=context.principal.user_id,
            stamp=stamp,
            ident=ident,
            limit=limit + 1,
        ),
        limit,
    )


def detail(session, oid):
    model = session.execute(text("SELECT to_jsonb(o)->>'commerce_model' FROM public.orders o WHERE id=:id"), {"id": oid}).scalar_one_or_none()
    if model == "single_qr":
        items = rows(session, """SELECT id,product_id,identity_group,product_name_snapshot,qr_type_snapshot,
            quantity,unit_price_snapshot,line_total,currency_code FROM public.order_logical_items WHERE order_id=:id ORDER BY created_at,id""", id=oid)
        sizes = rows(session, """SELECT s.id,s.logical_item_id,s.variant_id,s.variant_name_snapshot,s.sku_snapshot,
            s.size_mm_snapshot,s.material_snapshot,s.copies FROM public.order_item_sizes s
            JOIN public.order_logical_items i ON i.id=s.logical_item_id WHERE i.order_id=:id ORDER BY s.logical_item_id,s.id""", id=oid)
        for item in items:
            item["sizes"] = [size for size in sizes if size["logical_item_id"] == item["id"]]
        allocation = session.execute(text("SELECT public.sr_typed_allocation_status(:id)"), {"id": oid}).scalar_one()
        job = rows(session, "SELECT status FROM public.print_jobs WHERE order_id=:id ORDER BY job_revision DESC LIMIT 1", id=oid)
        return {"commerce_model": "single_qr", "logical_items": items, "items": [], "qr_uses": [], "allocation": allocation,
                "pair_units": [], "pair_count": 0, "identity_count": len(items), "print_status": job[0]["status"] if job else "not_requested"}
    items = rows(
        session,
        """SELECT id,product_id,variant_id,product_name_snapshot,variant_name_snapshot,
      sku_snapshot,size_mm_snapshot,material_snapshot,quantity,unit_price_snapshot,line_total
      FROM public.order_items WHERE order_id=:id ORDER BY created_at,id""",
        id=oid,
    )
    uses = rows(
        session,
        """SELECT u.id,u.order_item_id,u.pair_unit_id,u.qr_code_id,u.use_kind,u.tag_type_snapshot,u.copies
      FROM public.order_item_qr_uses u JOIN public.order_items i ON i.id=u.order_item_id
      WHERE i.order_id=:id ORDER BY CASE u.tag_type_snapshot WHEN 'lost' THEN 0 ELSE 1 END,u.id""",
        id=oid,
    )
    units = rows(
        session,
        "SELECT id,pair_id,status,reserved_until,allocated_at FROM public.order_pair_units WHERE order_id=:id ORDER BY created_at,id",
        id=oid,
    )
    job = rows(
        session,
        "SELECT id,status,job_revision FROM public.print_jobs WHERE order_id=:id ORDER BY job_revision DESC LIMIT 1",
        id=oid,
    )
    return {
        "items": items,
        "qr_uses": uses,
        "pair_units": units,
        "pair_count": len(units),
        "print_status": job[0]["status"] if job else "not_requested",
    }


def shipping(session, settings, oid):
    found = rows(
        session,
        "SELECT * FROM public.order_shipping_snapshots WHERE order_id=:id",
        id=oid,
    )
    if not found:
        fail(409, "SHIPPING_SNAPSHOT_MISSING")
    r = found[0]
    try:
        return {
            "shipping_address_id": r["source_address_id"],
            "city": r["city"],
            "province": r["province"],
            "postal_code": r["postal_code"],
            **{
                f: decrypt(
                    settings,
                    oid,
                    "shipping_" + f,
                    r[f + "_ciphertext"],
                    r["key_version"],
                )
                for f in ("recipient_name", "phone", "address")
            },
        }
    except ProfileCryptoUnavailable:
        raise AccessError(503) from None


@router.get("/me/orders/{order_id}", operation_id="API-062")
def get_order(order_id: UUID, context: Authenticated, request: Request):
    require_order_owner(context, order_id)
    order = rows(
        context.session,
        """SELECT id,order_number,order_status,payment_status,fulfillment_status,currency_code,
      subtotal_pkr,shipping_pkr,tax_pkr,discount_pkr,total_pkr,created_at,placed_at FROM public.orders WHERE id=:id""",
        id=order_id,
    )[0]
    return {
        **order,
        **cancellation_projection(context, request, order_id),
        **detail(context.session, order_id),
        "shipping_snapshot": shipping(
            context.session, request.app.state.settings, order_id
        ),
    }


@router.get("/me/orders/{order_id}/shipments", operation_id="API-066")
def list_shipments(order_id: UUID, context: Authenticated):
    require_order_owner(context, order_id)
    return {
        "items": rows(
            context.session,
            "SELECT id,carrier,tracking_reference,status,packed_at,dispatched_at,delivered_at FROM public.shipments WHERE order_id=:id ORDER BY created_at DESC,id DESC",
            id=order_id,
        )
    }


@router.get("/me/shipments", operation_id="customer-shipment-list")
def customer_shipments(context: Authenticated, limit: int = 20, cursor: str | None = None):
    require_verified_account(context)
    bounds(limit)
    stamp, ident = page_cursor(cursor)
    page = paged(rows(
        context.session,
        """SELECT h.id,h.status,h.carrier,h.tracking_reference,h.created_at,h.packed_at,
           h.dispatched_at,h.delivered_at,o.id AS order_id,o.order_number,o.currency_code,o.total_pkr
        FROM public.shipments h JOIN public.orders o ON o.id=h.order_id
        WHERE o.customer_user_id=:uid
          AND (CAST(:stamp AS timestamptz) IS NULL OR (h.created_at,h.id)<(:stamp,:ident))
        ORDER BY h.created_at DESC,h.id DESC LIMIT :limit""",
        uid=context.principal.user_id, stamp=stamp, ident=ident, limit=limit + 1,
    ), limit)
    products = order_products(context.session, list({item["order_id"] for item in page["items"]}))
    for item in page["items"]:
        item["order_items"] = products[item["order_id"]]
    return page


# The newest revision and QA observation must match the retained current artifact.
ELIGIBLE = "public.sr_fulfillment_eligible(o.id)"


@router.get("/admin/orders/ready-to-ship", operation_id="API-232")
def ready_to_ship(
    context: Authenticated,
    limit: int = 20,
    cursor: str | None = None,
    status: Literal[
        "allocated", "packed", "dispatched", "delivered", "exception", "returned"
    ]
    | None = None,
):
    require_staff(context, "operations")
    bounds(limit)
    stamp, ident = page_cursor(cursor)
    outbound = status is None or status in {"allocated", "packed"}
    condition = (
        ELIGIBLE
        + """ AND o.fulfillment_status IN ('allocated','packed')
      AND NOT EXISTS(SELECT 1 FROM public.shipments sh WHERE sh.order_id=o.id AND sh.status IN ('dispatched','delivered','exception','returned'))"""
        if outbound
        else "EXISTS(SELECT 1 FROM public.shipments sh WHERE sh.order_id=o.id AND (sh.status=CAST(:status AS text) OR (CAST(:status AS text)='exception' AND sh.status IN('preparing','packed','dispatched') AND NOT public.sr_fulfillment_eligible(o.id))))"
    )
    data = rows(
        context.session,
        """SELECT o.id,o.order_number,o.fulfillment_status,o.created_at,o.placed_at,s.source_address_id AS shipping_address_id,s.city
      FROM public.orders o JOIN public.order_shipping_snapshots s ON s.order_id=o.id WHERE """
        + condition
        + """
      AND (NOT :outbound OR CAST(:status AS text) IS NULL OR o.fulfillment_status=CAST(:status AS text))
      AND (CAST(:stamp AS timestamptz) IS NULL OR (o.created_at,o.id)<(:stamp,:ident))
      ORDER BY o.created_at DESC,o.id DESC LIMIT :limit""",
        outbound=outbound,
        status=status,
        stamp=stamp,
        ident=ident,
        limit=limit + 1,
    )
    result = paged(data, limit)
    for item in result["items"]:
        item.update(detail(context.session, item["id"]))
        item["workflow_stage"] = (
            "ready_to_ship"
            if item["fulfillment_status"] == "packed" and outbound
            else "packing_pending"
            if outbound
            else "shipment_history"
        )
        item["shipments"] = rows(
            context.session,
            "SELECT id,status,carrier,tracking_reference FROM public.shipments WHERE order_id=:id ORDER BY created_at,id",
            id=item["id"],
        )
    return result


class ShipmentRequest(Closed):
    order_id: UUID
    shipping_address_id: UUID
    pair_ids: list[UUID] = Field(default_factory=list, max_length=100)
    logical_item_ids: list[UUID] = Field(default_factory=list, max_length=50)
    carrier: str = Field(min_length=1, max_length=80)
    reason: str = Field(min_length=4, max_length=500)

    @model_validator(mode="after")
    def membership_model(self):
        if bool(self.pair_ids) == bool(self.logical_item_ids):
            raise ValueError("Supply exactly one membership model")
        return self


class ShipmentForOrder(Closed):
    carrier: str = Field(min_length=1, max_length=80)
    tracking_reference: str | None = Field(default=None, min_length=1, max_length=150)
    require_physical_qa: bool = Field(default=False, strict=True)


@router.get("/admin/shipments/{shipment_id}/items", operation_id="typed-shipment-items")
def shipment_items(shipment_id: UUID, context: Authenticated):
    require_staff(context, "operations")
    shipment = rows(context.session, "SELECT o.commerce_model FROM public.shipments s JOIN public.orders o ON o.id=s.order_id WHERE s.id=:id", id=shipment_id)
    if not shipment:
        raise AccessError(404)
    return {"commerce_model": shipment[0]["commerce_model"], "items": rows(context.session,
        "SELECT logical_item_id,print_job_id,packed_qa_confirmed,packed_at FROM public.shipment_items WHERE shipment_id=:id ORDER BY logical_item_id", id=shipment_id)}


class ShipmentUpdate(Closed):
    status: Literal["dispatched", "delivered"]
    expected_status: Literal[
        "preparing", "packed", "dispatched", "exception", "delivered"
    ]
    tracking_reference: str | None = Field(default=None, min_length=1, max_length=150)
    packing_confirmed: bool = Field(default=False, strict=True)
    reason: str = Field(default="Courier confirmed delivery", min_length=4, max_length=500)
    received_by: str | None = Field(default=None, max_length=120)
    require_physical_qa: bool = Field(default=False, strict=True)


def command(context, request, operation, payload, work):
    # Recheck roles/MFA before even replaying an old receipt.
    require_staff(context, "operations")
    from app.db.template_registry import gate
    gate(context.session)
    key = request.headers.get("Idempotency-Key", "")
    import re

    if not re.fullmatch(r"[A-Za-z0-9._:-]{8,160}", key):
        fail(400, "IDEMPOTENCY_KEY_REQUIRED")
    s = context.session
    actor = context.principal.user_id
    digest = hashlib.sha256(
        json.dumps(
            jsonable_encoder(payload), sort_keys=True, separators=(",", ":")
        ).encode()
    ).hexdigest()
    ref = hashlib.sha256(f"{actor}:{operation}:{key}".encode()).hexdigest()
    s.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:ref,0))"), {"ref": ref}
    )
    old = rows(
        s,
        "SELECT * FROM public.idempotency_records WHERE actor_scope=:scope AND operation=:op AND idempotency_key=:key FOR UPDATE",
        scope=str(actor),
        op=operation,
        key=key,
    )
    settings = request.app.state.settings
    try:
        if old:
            if old[0]["request_hash"] != digest:
                fail(409, "IDEMPOTENCY_KEY_REUSED")
            return json.loads(
                decrypt(
                    settings,
                    actor,
                    "fulfillment:" + ref,
                    old[0]["response_body_ciphertext"],
                    old[0]["response_key_version"],
                )
            )
        with s.begin_nested():
            result, target = work(s, settings)
            result = jsonable_encoder(result, custom_encoder={Decimal: str})
            cipher, version = encrypt(
                settings, actor, "fulfillment:" + ref, json.dumps(result)
            )
            s.execute(
                text("""INSERT INTO public.idempotency_records(actor_scope,actor_user_id,operation,idempotency_key,request_hash,state,response_status,response_body_ciphertext,response_key_version,expires_at)
              VALUES(:scope,:actor,:op,:key,:hash,'completed',:status,:cipher,:version,now()+interval '1 day')"""),
                {
                    "scope": str(actor),
                    "actor": actor,
                    "op": operation,
                    "key": key,
                    "hash": digest,
                    "status": 201 if operation == "shipment.create" else 200,
                    "cipher": cipher,
                    "version": version,
                },
            )
            s.execute(
                text("""INSERT INTO public.audit_events(actor_user_id,actor_kind,action,target_type,target_id,request_id,reason,safe_details)
              VALUES(:actor,'staff',:op,'shipment',:target,:rid,:reason,jsonb_build_object('event_id',CAST(:ref AS text),'outcome','success','from_status',CAST(:before AS text),'to_status',CAST(:after AS text)))"""),
                {
                    "actor": actor,
                    "op": operation.partition(":")[0],
                    "target": target,
                    "rid": getattr(request.state, "request_id", None),
                    "reason": payload["reason"],
                    "before": payload.get("expected_status", "not_created"),
                    "after": result["status"],
                    "ref": ref,
                },
            )
            return result
    except ProfileCryptoUnavailable:
        raise AccessError(503) from None
    except IntegrityError:
        fail(409, "SHIPMENT_CONFLICT")


def lock_order(s, oid):
    # Same parent lock as finance, print enqueue/review, and all shipment commands.
    found = rows(
        s,
        "SELECT id,fulfillment_status FROM public.orders WHERE id=:id FOR UPDATE",
        id=oid,
    )
    if not found:
        raise AccessError(404)
    return found[0]


def eligible(s, oid, *, template_clear=True):
    from app.db.template_registry import order_specs
    if template_clear:
        order_specs(s,oid)
    from app.api.v1.financial_disputes import require_order_clear

    require_order_clear(s, oid)
    s.execute(
        text(
            "SELECT p.id FROM public.tag_pairs p JOIN public.order_pair_units u ON u.pair_id=p.id WHERE u.order_id=:id ORDER BY p.id FOR UPDATE OF p"
        ),
        {"id": oid},
    )
    if not rows(
        s, "SELECT o.id FROM public.orders o WHERE o.id=:id AND " + ELIGIBLE, id=oid
    ):
        fail(409, "ORDER_NOT_READY_TO_SHIP")


CURRENT_PHYSICAL_QA = """
    EXISTS (
        SELECT 1 FROM public.print_jobs j
        JOIN public.print_artifacts a ON a.print_job_id=j.id AND a.format='pdf'
        WHERE j.order_id=o.id AND j.status='qa_passed' AND a.deleted_at IS NULL
          AND a.deletion_hold_reason IS DISTINCT FROM 'retention.deleting'
          AND (a.retention_until IS NULL OR a.retention_until>clock_timestamp())
          AND j.job_revision=(SELECT max(n.job_revision) FROM public.print_jobs n WHERE n.order_id=o.id)
          AND COALESCE((SELECT q.approved AND q.artifact_sha256=a.sha256_hex
            FROM public.print_job_qa q WHERE q.print_job_id=j.id
            ORDER BY q.created_at DESC,q.id DESC LIMIT 1), false)
    )
"""


def require_current_physical_qa(session, order_id):
    from app.db.print_groups import installed

    consolidated = """
    OR EXISTS(SELECT 1 FROM public.print_jobs j CROSS JOIN LATERAL public.sr_print_group_sticker(j.id) a
        WHERE j.order_id=o.id AND j.status='qa_passed'
          AND j.job_revision=(SELECT max(n.job_revision) FROM public.print_jobs n WHERE n.order_id=o.id)
          AND coalesce((SELECT q.approved AND q.artifact_sha256=a.sha256_hex
            FROM public.print_job_qa q WHERE q.print_job_id=j.id
            ORDER BY q.created_at DESC,q.id DESC LIMIT 1),false))
    """ if installed(session) else ""
    if not session.execute(text(
        "SELECT " + CURRENT_PHYSICAL_QA + consolidated + " FROM public.orders o WHERE o.id=:id"
    ), {"id": order_id}).scalar_one():
        fail(409, "PHYSICAL_QA_REQUIRED")


@router.post("/admin/shipments", operation_id="API-095", status_code=201)
def create_shipment(body: ShipmentRequest, context: Authenticated, request: Request):
    require_staff(context, "operations")
    return create_order_shipment(body.order_id, body.carrier, None, body.reason, context, request, body)


@router.post("/admin/orders/{order_id}/shipment", operation_id="create-order-shipment", status_code=201)
def create_shipment_from_order(order_id: UUID, body: ShipmentForOrder, context: Authenticated, request: Request):
    require_staff(context, "operations")
    result = create_order_shipment(order_id, body.carrier, body.tracking_reference, "Operations created a tracked shipment", context, request,
                                   require_physical_qa=body.require_physical_qa)
    return {key: result[key] for key in ("shipment_id", "order_id", "status")}


def create_order_shipment(order_id, carrier, tracking, reason, context, request, selection=None, *, require_physical_qa=False):
    def work(s, settings):
        order = lock_order(s, order_id)
        if rows(s, "SELECT id FROM public.shipments WHERE order_id=:id", id=order_id):
            fail(409, "SHIPMENT_EXISTS")
        if order["fulfillment_status"] != "allocated":
            fail(409, "SHIPMENT_CONFLICT")
        eligible(s, order_id)
        if require_physical_qa:
            require_current_physical_qa(s, order_id)
        snap = shipping(s, settings, order_id)
        address = snap["shipping_address_id"]
        if selection and str(address) != str(selection.shipping_address_id):
            fail(409, "SHIPPING_SNAPSHOT_MISMATCH")
        typed = s.execute(text("SELECT commerce_model='single_qr' FROM public.orders WHERE id=:id"), {"id": order_id}).scalar_one()
        item_ids = []
        if typed:
            item_ids = [r["id"] for r in rows(s, "SELECT id FROM public.order_logical_items WHERE order_id=:id", id=order_id)]
            if not item_ids or selection and (selection.pair_ids or sorted(item_ids) != sorted(selection.logical_item_ids)):
                fail(409, "SHIPMENT_ITEM_MISMATCH")
        pairs = [
            r["pair_id"]
            for r in rows(
                s,
                "SELECT pair_id FROM public.order_pair_units WHERE order_id=:id AND status='allocated' ORDER BY pair_id",
                id=order_id,
            )
        ]
        if (not typed and not pairs) or (selection and pairs != sorted(selection.pair_ids)):
            fail(409, "SHIPMENT_PAIR_MISMATCH")
        sid = uuid4()
        s.execute(
            text(
                """INSERT INTO public.shipments(id,order_id,shipping_address_id,status,carrier,tracking_reference)
                VALUES(:id,:oid,:address,'preparing',:carrier,:tracking)"""
            ),
            {
                "id": sid,
                "oid": order_id,
                "address": address,
                "carrier": carrier,
                "tracking": tracking,
            },
        )
        for pid in pairs:
            s.execute(
                text(
                    "INSERT INTO public.shipment_pairs(shipment_id,pair_id) VALUES(:id,:pair)"
                ),
                {"id": sid, "pair": pid},
            )
        for item_id in item_ids:
            s.execute(text("""INSERT INTO public.shipment_items(shipment_id,logical_item_id,print_job_id)
                SELECT :sid,:iid,id FROM public.print_jobs WHERE order_id=:oid ORDER BY job_revision DESC LIMIT 1"""),
                {"sid": sid, "iid": item_id, "oid": order_id})
        dispatch_shipment(s, sid, order_id, context.principal.user_id, "preparing")
        return {
            "shipment_id": sid,
            "order_id": order_id,
            "status": "dispatched",
            "shipping_snapshot": snap,
        }, sid

    payload = selection.model_dump() if selection else {
        "order_id": order_id, "carrier": carrier, "tracking_reference": tracking, "reason": reason,
        **({"require_physical_qa": True} if require_physical_qa else {}),
    }
    return command(context, request, "shipment.create", payload, work)


def dispatch_shipment(session, shipment_id, order_id, actor, status):
    # Keep the database's packing/allocation checks atomic with the dispatch command.
    if status == "preparing":
        for table in ("shipment_pairs", "shipment_items"):
            session.execute(text(f"UPDATE public.{table} SET packed_qa_confirmed=true,packed_by=:actor,packed_at=clock_timestamp() WHERE shipment_id=:id AND NOT packed_qa_confirmed"), {"actor": actor, "id": shipment_id})
        session.execute(text("UPDATE public.shipments SET status='packed',packed_at=clock_timestamp() WHERE id=:id"), {"id": shipment_id})
        session.execute(text("UPDATE public.orders SET fulfillment_status='packed' WHERE id=:id"), {"id": order_id})
    if status in {"preparing", "packed"}:
        session.execute(text("UPDATE public.shipments SET status='dispatched',dispatched_at=clock_timestamp() WHERE id=:id"), {"id": shipment_id})
        session.execute(text("UPDATE public.orders SET fulfillment_status='dispatched' WHERE id=:id"), {"id": order_id})


TRANSITIONS = {
    "preparing": {"delivered"},
    "packed": {"delivered"},
    "dispatched": {"delivered"},
    "exception": set(),
    "delivered": set(),
    "returned": set(),
}


@router.get("/admin/orders/{order_id}/shipment", operation_id="view-order-shipment")
def order_shipment(order_id: UUID, context: Authenticated):
    require_staff(context, "operations")
    orders = rows(context.session, """SELECT o.id,o.order_number,o.payment_status,o.fulfillment_status,
       (o.fulfillment_status='allocated' AND public.sr_fulfillment_eligible(o.id)) AS eligible,
       p.id AS print_job_id,p.status AS print_status,p.group_id AS print_group_id
    FROM public.orders o LEFT JOIN LATERAL (
        SELECT id,status,to_jsonb(j)->>'print_group_id' AS group_id
        FROM public.print_jobs j WHERE order_id=o.id ORDER BY job_revision DESC LIMIT 1
    ) p ON true WHERE o.id=:id""", id=order_id)
    if not orders:
        raise AccessError(404)
    shipments = rows(context.session, """SELECT id,carrier,tracking_reference,status,
       packed_at,dispatched_at,delivered_at FROM public.shipments WHERE order_id=:id
       ORDER BY created_at DESC,id DESC LIMIT 1""", id=order_id)
    shipment = shipments[0] if shipments else None
    return {**orders[0], "shipment": shipment, "next_statuses": sorted(TRANSITIONS[shipment["status"]]) if shipment else []}


@router.patch("/admin/orders/{order_id}/shipment", operation_id="update-order-shipment")
def update_order_shipment(order_id: UUID, body: ShipmentUpdate, context: Authenticated, request: Request):
    require_staff(context, "operations")
    shipments = rows(context.session, "SELECT id FROM public.shipments WHERE order_id=:id ORDER BY created_at DESC,id DESC LIMIT 1", id=order_id)
    if not shipments:
        raise AccessError(404)
    return update_shipment(shipments[0]["id"], body, context, request)


@router.patch("/admin/shipments/{shipment_id}", operation_id="API-096")
def update_shipment(shipment_id: UUID, body: ShipmentUpdate, context: Authenticated, request: Request):
    require_staff(context, "operations")
    def work(s, settings):
        found = rows(
            s, "SELECT order_id FROM public.shipments WHERE id=:id", id=shipment_id
        )
        if not found:
            raise AccessError(404)
        oid = found[0]["order_id"]
        lock_order(s, oid)
        row = rows(
            s, "SELECT * FROM public.shipments WHERE id=:id FOR UPDATE", id=shipment_id
        )[0]
        if row["status"] != body.expected_status:
            fail(412, "VERSION_MISMATCH")
        if row["status"] == body.status == "dispatched":
            if body.received_by:
                fail(422, "INVALID_SHIPMENT_TRANSITION")
            tracking = body.tracking_reference or row["tracking_reference"]
            s.execute(text("UPDATE public.shipments SET tracking_reference=:tracking WHERE id=:id"), {"tracking": tracking, "id": shipment_id})
            return {"shipment_id": shipment_id, "order_id": oid, "status": "dispatched", "tracking_reference": tracking}, shipment_id
        if body.status not in TRANSITIONS[row["status"]]:
            fail(409, "INVALID_SHIPMENT_TRANSITION")
        if row["status"] in {"preparing", "packed"}:
            eligible(s, oid)
            if body.require_physical_qa:
                require_current_physical_qa(s, oid)
            dispatch_shipment(s, shipment_id, oid, context.principal.user_id, row["status"])
        from app.db.print_groups import installed

        group_dispatched = installed(s) and s.execute(text(
            "SELECT public.sr_print_group_dispatched(:id)"
        ), {"id": oid}).scalar_one()
        if not group_dispatched:
            eligible(s, oid, template_clear=False)
        tracking = body.tracking_reference or row["tracking_reference"]
        s.execute(text("UPDATE public.shipments SET status='delivered',tracking_reference=:tracking,delivered_at=clock_timestamp() WHERE id=:id"), {"tracking": tracking, "id": shipment_id})
        s.execute(text("UPDATE public.orders SET fulfillment_status='delivered' WHERE id=:id"), {"id": oid})
        delivery = rows(s, "SELECT o.customer_user_id,o.order_number,h.carrier,h.tracking_reference,h.delivered_at FROM public.shipments h JOIN public.orders o ON o.id=h.order_id WHERE h.id=:id", id=shipment_id)[0]
        payload = {"order_id": str(oid), "order_number": delivery["order_number"],
                   "carrier": delivery["carrier"], "tracking_reference": tracking,
                   "delivered_at": delivery["delivered_at"].isoformat(),
                   "received_by": (body.received_by or "").strip() or None,
                   "items": order_products(s, [oid])[oid]}
        ciphertext, version = encrypt(settings, shipment_id, "shipment_delivery", json.dumps(payload))
        s.execute(text("""INSERT INTO public.notification_outbox(event_type,aggregate_type,aggregate_id,recipient_user_id,
            payload_ciphertext,payload_key_version,payload_version,idempotency_key)
            VALUES('shipment.delivered','shipment',:id,:recipient,:payload,:version,1,:key)"""),
            {"id": shipment_id, "recipient": delivery["customer_user_id"], "payload": ciphertext,
             "version": version, "key": "shipment-delivered:" + str(shipment_id)})
        return {
            "shipment_id": shipment_id,
            "order_id": oid,
            "status": body.status,
            "tracking_reference": tracking,
        }, shipment_id

    res = command(
        context, request, "shipment.update:" + str(shipment_id),
        body.model_dump(exclude={"require_physical_qa"} if not body.require_physical_qa else None), work
    )
    if body.status == "delivered":
        from app.workers.print_service import trigger_print_worker

        trigger_print_worker()
    return res


@router.get("/admin/orders/{order_id}", operation_id="API-081")
def operations_order_detail(order_id: UUID, context: Authenticated, request: Request):
    require_staff(context, "operations", "finance")
    found = rows(
        context.session,
        "SELECT id,order_number,order_status,payment_status,fulfillment_status,currency_code,total_pkr,created_at,placed_at FROM public.orders WHERE id=:id",
        id=order_id,
    )
    if not found:
        raise AccessError(404)
    result = {
        **found[0],
        **detail(context.session, order_id),
        **cancellation_projection(context, request, order_id),
    }
    operations = rows(
        context.session,
        "SELECT id FROM public.staff_roles WHERE user_id=:uid AND role IN ('operations','owner') AND revoked_at IS NULL",
        uid=context.principal.user_id,
    )
    if operations:
        result["shipping_snapshot"] = shipping(
            context.session, request.app.state.settings, order_id
        )
        context.session.execute(
            text("""INSERT INTO public.audit_events(actor_user_id,actor_kind,action,target_type,target_id,reason,safe_details)
          VALUES(:uid,'staff','shipment.address.read','order',:id,'operations purchase shipping snapshot retrieval','{}'::jsonb)"""),
            {"uid": context.principal.user_id, "id": order_id},
        )
    if not operations:
        result["print_status"] = "restricted"
    return result


@router.get("/admin/orders/{order_id}/summary", operation_id="staff-order-summary")
def staff_order_summary(order_id: UUID, context: Authenticated):
    require_staff(context, "operations", "finance")
    orders = rows(context.session, """SELECT id,order_number,order_status,payment_status,fulfillment_status,
       currency_code,subtotal_pkr,shipping_pkr,tax_pkr,discount_pkr,total_pkr,created_at,placed_at,commerce_model,
       jsonb_build_object('subtotal', subtotal_pkr::text, 'shipping', shipping_pkr::text,
           'tax', tax_pkr::text, 'discount', discount_pkr::text, 'total', total_pkr::text) AS amounts
       FROM public.orders WHERE id=:id""", id=order_id)
    if not orders:
        raise AccessError(404)
    summary = {**orders[0], "order_items": order_products(context.session, [order_id])[order_id]}
    if summary["commerce_model"] == "single_qr":
        summary["single_qr_items"] = rows(context.session, """
            SELECT i.product_name_snapshot, i.qr_type_snapshot, i.quantity,
                   i.unit_price_snapshot::text AS unit_price, i.line_total::text AS line_total,
                   COALESCE(jsonb_agg(jsonb_build_object('variant', s.variant_name_snapshot,
                     'size_mm', s.size_mm_snapshot::text, 'copies', s.copies) ORDER BY s.id)
                     FILTER (WHERE s.id IS NOT NULL), '[]'::jsonb) AS sizes
            FROM public.order_logical_items i
            LEFT JOIN public.order_item_sizes s ON s.logical_item_id=i.id
            WHERE i.order_id=:id GROUP BY i.id ORDER BY i.created_at,i.id
        """, id=order_id)
        print_row = rows(context.session, """
            SELECT status FROM public.print_jobs WHERE order_id=:id
            AND public.sr_is_staff(ARRAY['operations']) ORDER BY job_revision DESC LIMIT 1
        """, id=order_id)
        if print_row:
            summary["print_status"] = print_row[0]["status"]
    return summary
