"""Minimal read-only single QR shipment and dispatch queue projections."""

import base64
from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Request, Response
from pydantic import AwareDatetime, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.api.auth import AccessError, Authenticated, authorize, require_staff
from app.api.v1.catalog import CatalogRoute, Closed, fail
from app.api.v1.fulfillment import CURRENT_PHYSICAL_QA
from app.api.v1.fulfillment_queries import ShipmentStatus
from app.api.v1.order_metadata import HEADERS, stamp
from app.core.profile_crypto import ProfileCryptoUnavailable, decrypt, encrypt

PATH = "/admin/fulfillment/single-qr/shipments"
CURSOR_CONTEXT = "admin-single-qr-shipments-v1"
router = APIRouter(route_class=CatalogRoute)


class Filters(Closed):
    view: Literal["shipments", "ready"] = "shipments"
    shipment_id: UUID | None = None
    order_number: str | None = Field(default=None, min_length=1, max_length=40)
    carrier: str | None = Field(default=None, min_length=1, max_length=80)
    tracking_reference: str | None = Field(default=None, min_length=1, max_length=150)
    status: ShipmentStatus | None = None
    created_from: AwareDatetime | None = None
    created_before: AwareDatetime | None = None
    sort: Literal["newest", "oldest"] = "newest"
    limit: int = Field(default=20, ge=1, le=50)

    @field_validator("order_number", "carrier", "tracking_reference")
    @classmethod
    def exact_text(cls, value):
        if value and (
            value.strip() != value or any(ord(c) < 32 or ord(c) == 127 for c in value)
        ):
            raise ValueError()
        return value

    @field_validator("created_from", "created_before", mode="before")
    @classmethod
    def timestamp(cls, value):
        return stamp(value) if value is not None else None


class Position(Closed):
    filters: str
    as_of: AwareDatetime
    at: AwareDatetime
    id: UUID


class Candidate(Closed):
    order_id: UUID
    order_number: str = Field(min_length=1, max_length=40)
    created_at: AwareDatetime


class ShipmentItem(Candidate):
    shipment_id: UUID
    status: ShipmentStatus
    carrier: str | None
    tracking_reference: str | None
    packed_at: AwareDatetime | None
    dispatched_at: AwareDatetime | None
    delivered_at: AwareDatetime | None


class Page(Closed):
    view: Literal["shipments", "ready"]
    items: list[ShipmentItem | Candidate]
    next_cursor: str | None
    counts: dict[Literal["dispatched", "delivered", "exception"], int] | None


def position(token, context, settings, filters, now):
    try:
        if len(token) > 2048:
            raise ValueError()
        version, data = token.split(".", 1)
        payload = decrypt(
            settings,
            context.principal.user_id,
            CURSOR_CONTEXT,
            base64.b64decode(data, altchars=b"-_", validate=True),
            int(version),
        )
        cursor = Position.model_validate_json(payload)
        if (
            cursor.filters != filters
            or cursor.at > cursor.as_of
            or not now - timedelta(minutes=15) < cursor.as_of <= now
        ):
            raise ValueError()
        return cursor
    except (ValueError, OverflowError, ProfileCryptoUnavailable):
        fail(422, "INVALID_CURSOR")


@router.get(PATH, response_model=Page)
def directory(request: Request, response: Response, context: Authenticated):
    require_staff(context, "operations")
    response.headers.update(HEADERS)
    params = request.query_params
    if len(request.url.query) > 8192 or any(
        len(params.getlist(field)) != 1
        or field not in {*Filters.model_fields, "cursor"}
        for field in params
    ):
        fail(422, "INVALID_QUERY")
    try:
        filters = Filters.model_validate(
            {field: params[field] for field in params if field != "cursor"}
        )
        if (
            filters.created_from
            and filters.created_before
            and filters.created_from >= filters.created_before
        ):
            raise ValueError()
        if filters.view == "ready" and any(
            (
                filters.shipment_id,
                filters.carrier,
                filters.tracking_reference,
                filters.status,
            )
        ):
            raise ValueError()
    except ValueError:
        fail(422, "INVALID_QUERY")

    now = datetime.now(UTC)
    settings = request.app.state.settings
    serialized = filters.model_dump_json()
    after = (
        position(params["cursor"], context, settings, serialized, now)
        if "cursor" in params
        else None
    )
    as_of = after.as_of if after else now
    direction, comparison = ("ASC", ">") if filters.sort == "oldest" else ("DESC", "<")
    ready = filters.view == "ready"
    alias = "o" if ready else "s"
    take = filters.limit
    table = (
        "public.orders o"
        if ready
        else "public.shipments s JOIN public.orders o ON o.id=s.order_id"
    )
    cols = "o.id AS order_id,o.order_number," + alias + ".created_at"
    if not ready:
        cols += ",s.id AS shipment_id,s.status,s.carrier,s.tracking_reference,s.packed_at,s.dispatched_at,s.delivered_at"
    where = """
        WHERE o.commerce_model='single_qr' AND public.sr_is_staff(ARRAY['operations'])
          AND (CAST(:order_number AS text) IS NULL OR o.order_number=:order_number)
    """
    if ready:
        where += """
          AND o.order_status='placed' AND o.payment_status='verified' AND o.fulfillment_status='allocated'
          AND NOT EXISTS (SELECT 1 FROM public.shipments s WHERE s.order_id=o.id)
          AND EXISTS (SELECT 1 FROM public.order_shipping_snapshots x WHERE x.order_id=o.id)
        """
    else:
        where += """
          AND (CAST(:shipment_id AS uuid) IS NULL OR s.id=:shipment_id)
          AND (CAST(:status AS text) IS NULL OR s.status=:status)
          AND (CAST(:carrier AS text) IS NULL OR s.carrier=:carrier)
          AND (CAST(:tracking_reference AS text) IS NULL OR s.tracking_reference=:tracking_reference)
        """
    query = f"""
        SELECT {cols} FROM {table} {where}
          AND {alias}.created_at<=:as_of
          AND (CAST(:created_from AS timestamptz) IS NULL OR {alias}.created_at>=:created_from)
          AND (CAST(:created_before AS timestamptz) IS NULL OR {alias}.created_at<:created_before)
          AND (CAST(:at AS timestamptz) IS NULL OR ({alias}.created_at,{alias}.id){comparison}(:at,:id))
        ORDER BY {alias}.created_at {direction},{alias}.id {direction} LIMIT :take
    """
    # Page candidate orders before executing the authoritative eligibility function.
    # A sparse ready page can have a next cursor even when it has no ready records.
    if ready:
        query = (
            "WITH candidates AS MATERIALIZED ("
            + query
            + ") SELECT c.*,public.sr_fulfillment_eligible(c.order_id) AND "
            + CURRENT_PHYSICAL_QA
            + " AS eligible FROM candidates c JOIN public.orders o ON o.id=c.order_id"
            + f" ORDER BY c.created_at {direction},c.order_id {direction}"
        )
    try:
        context.session.execute(text("SET LOCAL statement_timeout='3s'"))
        rows = (
            context.session.execute(
                text(query),
                {
                    **filters.model_dump(),
                    "as_of": as_of,
                    "at": after.at if after else None,
                    "id": after.id if after else None,
                    "take": take + 1,
                },
            )
            .mappings()
            .all()
        )
        items = []
        for row in rows[:take]:
            fields = dict(row)
            if ready:
                if fields.pop("eligible"):
                    items.append(Candidate.model_validate(fields))
            else:
                items.append(ShipmentItem.model_validate(fields))
        next_cursor = None
        if len(rows) > take:
            last = rows[take - 1]
            cursor = Position(
                filters=serialized,
                as_of=as_of,
                at=last["created_at"],
                id=last["order_id" if ready else "shipment_id"],
            )
            cipher, version = encrypt(
                settings,
                context.principal.user_id,
                CURSOR_CONTEXT,
                cursor.model_dump_json(),
            )
            next_cursor = f"{version}.{base64.urlsafe_b64encode(cipher).decode()}"
        counts = None
        if not ready and after is None and filters.shipment_id is None:
            counts = dict(
                context.session.execute(
                    text("""
                SELECT
                  (SELECT count(*) FROM (SELECT 1 FROM public.shipments s JOIN public.orders o ON o.id=s.order_id
                    WHERE o.commerce_model='single_qr' AND s.status='dispatched' LIMIT 1000) d) AS dispatched,
                  (SELECT count(*) FROM (SELECT 1 FROM public.shipments s JOIN public.orders o ON o.id=s.order_id
                    WHERE o.commerce_model='single_qr' AND s.status='delivered' LIMIT 1000) d) AS delivered,
                  (SELECT count(*) FROM (SELECT 1 FROM public.shipments s JOIN public.orders o ON o.id=s.order_id
                    WHERE o.commerce_model='single_qr' AND s.status='exception' LIMIT 1000) d) AS exception
            """)
                )
                .mappings()
                .one()
            )
        require_staff(authorize(context.session, context.principal), "operations")
        return Page(
            view=filters.view, items=items, next_cursor=next_cursor, counts=counts
        )
    except (SQLAlchemyError, ValueError, ProfileCryptoUnavailable):
        raise AccessError(503) from None
