"""Bounded historical reporting on existing single QR records."""

from datetime import UTC, datetime, timedelta
from time import monotonic
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Request
from pydantic import Field, ValidationError
from sqlalchemy.exc import SQLAlchemyError

from app.api.auth import AccessError, Authenticated, authorize, require_staff
from app.api.v1.catalog import Closed, fail
from app.api.v1.dashboard import BudgetExpired, query, roles
from app.api.v1.shipping_addresses import PrivateRoute
from app.api.v1.single_qr_dashboard import (
    BUCKETS,
    VERIFIED_PAYMENT_FILTER,
    Activity,
    Amount,
    Period,
    Purpose,
    Stamp,
    Value,
    reporting_window,
)

router = APIRouter(tags=["staff reporting"], route_class=PrivateRoute)
PATH = "/admin/reports/single-qr"
Rank = Literal["copies", "identities"]
Group = Literal["sales", "finance", "products", "fulfillment"]
Label = Annotated[str, Field(min_length=1, max_length=120)]


class PurposeSales(Purpose):
    orders: Value


class Sales(Closed):
    orders: Value
    previous_orders: Value
    activity: list[Activity] = Field(max_length=90)
    purposes: list[PurposeSales] = Field(max_length=2)


class FinancePoint(Closed):
    bucket: Stamp
    orders: Value
    amount: Amount


class Finance(Closed):
    amount: Amount
    previous_amount: Amount
    paid_orders: Value
    previous_paid_orders: Value
    average: Amount | None
    subtotal: Amount
    shipping: Amount
    tax: Amount
    discount: Amount
    collections: list[FinancePoint] = Field(max_length=90)


class Product(Closed):
    id: UUID
    label: Label
    purpose: Literal["lost", "ice"]
    orders: Value
    identities: Value
    copies: Value
    merchandise: Amount | None = None


class Variant(Closed):
    id: UUID
    label: Label
    purpose: Literal["lost", "ice"]
    mm: Annotated[str, Field(pattern=r"^[0-9]{1,3}\.[0-9]{2}$")]
    copies: Value


class Products(Closed):
    products: list[Product] = Field(max_length=20)
    variants: list[Variant] = Field(max_length=20)


class Fulfillment(Closed):
    dispatched: Value
    delivered: Value


class Report(Closed):
    period: Period
    rank: Rank
    timezone: Literal["Asia/Karachi"]
    bucket_unit: Literal["hour", "day"]
    as_of: datetime
    range_start: datetime
    previous_start: datetime
    previous_end: datetime
    unavailable: list[Group] = Field(max_length=4)
    sales: Sales | None = None
    finance: Finance | None = None
    products: Products | None = None
    fulfillment: Fulfillment | None = None


PLACED = """
placed AS MATERIALIZED (
    SELECT id, placed_at, order_status, payment_status FROM public.orders
    WHERE commerce_model = 'single_qr' AND placed_at >= :start AND placed_at < :end
)
"""

PAID_ITEMS = """
paid_items AS MATERIALIZED (
    SELECT i.id, i.order_id, i.product_id, i.product_name_snapshot,
           i.qr_type_snapshot AS purpose, i.quantity, i.line_total
    FROM placed p JOIN public.order_logical_items i ON i.order_id = p.id
    WHERE p.payment_status = 'verified' AND p.order_status IN ('placed', 'processing', 'fulfilled')
)
"""

SALES = f"""
WITH {PLACED}, {PAID_ITEMS}, {BUCKETS}, daily AS (
    SELECT date_trunc(:grain, placed_at AT TIME ZONE 'Asia/Karachi') AT TIME ZONE 'Asia/Karachi' AS starts,
           count(*) AS count FROM placed GROUP BY 1
), purposes AS (
    SELECT purpose, count(DISTINCT order_id) AS orders, count(*) AS identities, sum(quantity) AS copies
    FROM paid_items GROUP BY purpose
)
SELECT jsonb_build_object(
    'orders', (SELECT count(*) FROM placed),
    'previous_orders', (SELECT count(*) FROM public.orders WHERE commerce_model = 'single_qr'
                       AND placed_at >= :previous_start AND placed_at < :previous_end),
    'activity', (SELECT coalesce(jsonb_agg(jsonb_build_object('bucket', b.starts, 'count', coalesce(d.count,0))
                 ORDER BY b.starts), '[]') FROM buckets b LEFT JOIN daily d USING(starts)),
    'purposes', (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.purpose), '[]') FROM purposes p)
)
"""

FINANCE = f"""
WITH {BUCKETS}, qualified AS (
    SELECT a.id, a.order_id, a.verified_at, a.amount, a.verified_at >= :start AS current_period,
           o.subtotal_pkr, o.shipping_pkr, o.tax_pkr, o.discount_pkr
    FROM public.payment_attempts a JOIN public.orders o ON o.id = a.order_id
    WHERE {VERIFIED_PAYMENT_FILTER}
      AND ((a.verified_at >= :start AND a.verified_at < :end)
        OR (a.verified_at >= :previous_start AND a.verified_at < :previous_end))
), settlements AS MATERIALIZED (
    SELECT DISTINCT ON (current_period, order_id) current_period, order_id, verified_at, amount,
           subtotal_pkr, shipping_pkr, tax_pkr, discount_pkr
    FROM qualified ORDER BY current_period, order_id, verified_at, id
), daily AS (
    SELECT date_trunc(:grain, verified_at AT TIME ZONE 'Asia/Karachi') AT TIME ZONE 'Asia/Karachi' AS starts,
           count(*) AS orders, sum(amount) AS amount FROM settlements WHERE current_period GROUP BY 1
)
SELECT jsonb_build_object(
    'amount', coalesce(sum(amount) FILTER (WHERE current_period),0.00)::text,
    'previous_amount', coalesce(sum(amount) FILTER (WHERE NOT current_period),0.00)::text,
    'paid_orders', count(*) FILTER (WHERE current_period),
    'previous_paid_orders', count(*) FILTER (WHERE NOT current_period),
    'average', round(avg(amount) FILTER (WHERE current_period),2)::text,
    'subtotal', coalesce(sum(subtotal_pkr) FILTER (WHERE current_period),0.00)::text,
    'shipping', coalesce(sum(shipping_pkr) FILTER (WHERE current_period),0.00)::text,
    'tax', coalesce(sum(tax_pkr) FILTER (WHERE current_period),0.00)::text,
    'discount', coalesce(sum(discount_pkr) FILTER (WHERE current_period),0.00)::text,
    'collections', (SELECT coalesce(jsonb_agg(jsonb_build_object('bucket', b.starts, 'orders', coalesce(d.orders,0),
                     'amount', coalesce(d.amount,0.00)::text) ORDER BY b.starts), '[]')
                    FROM buckets b LEFT JOIN daily d USING(starts))
) FROM settlements
"""

PRODUCTS = f"""
WITH {PLACED}, {PAID_ITEMS}, products AS (
    SELECT product_id AS id, purpose,
           coalesce(min(nullif(btrim(left(regexp_replace(product_name_snapshot,'[[:cntrl:]]',' ','g'),120)),'')), product_id::text) AS label,
           count(DISTINCT order_id) AS orders, count(*) AS identities, sum(quantity) AS copies,
           CASE WHEN :include_money THEN sum(line_total)::text END AS merchandise
    FROM paid_items GROUP BY product_id, purpose
), ranked AS (
    SELECT *, CASE WHEN :rank = 'identities' THEN identities ELSE copies END AS score
    FROM products ORDER BY score DESC, id, purpose LIMIT 20
), variants AS (
    SELECT z.variant_id AS id, i.purpose, z.size_mm_snapshot::text AS mm,
           coalesce(min(nullif(btrim(left(regexp_replace(z.variant_name_snapshot,'[[:cntrl:]]',' ','g'),120)),'')), z.variant_id::text) AS label,
           sum(z.copies) AS copies
    FROM paid_items i JOIN public.order_item_sizes z ON z.logical_item_id = i.id
    GROUP BY z.variant_id, i.purpose, z.size_mm_snapshot
    ORDER BY copies DESC, id, i.purpose, z.size_mm_snapshot LIMIT 20
)
SELECT jsonb_build_object(
    'products', (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(p) - 'score') ORDER BY score DESC,id,purpose), '[]') FROM ranked p),
    'variants', (SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY copies DESC,id,purpose,mm::numeric), '[]') FROM variants v)
)
"""

FULFILLMENT = """
SELECT jsonb_build_object(
    'dispatched', count(DISTINCT o.id) FILTER (WHERE s.dispatched_at >= :start AND s.dispatched_at < :end),
    'delivered', count(DISTINCT o.id) FILTER (WHERE s.delivered_at >= :start AND s.delivered_at < :end)
)
FROM public.shipments s JOIN public.orders o ON o.id = s.order_id AND o.commerce_model = 'single_qr'
WHERE (s.dispatched_at >= :start AND s.dispatched_at < :end)
   OR (s.delivered_at >= :start AND s.delivered_at < :end)
"""

GROUPS = {
    "sales": ({"operations", "finance"}, SALES, Sales),
    "finance": ({"finance"}, FINANCE, Finance),
    "products": ({"operations", "finance"}, PRODUCTS, Products),
    "fulfillment": ({"operations"}, FULFILLMENT, Fulfillment),
}


def report_windows(period: Period, end: datetime):
    start, grain = reporting_window(period, end)
    offset = timedelta(days=1 if period == "today" else int(period[:-1]))
    return start, grain, start - offset, end - offset


@router.get(PATH, response_model=Report, response_model_exclude_unset=True)
def single_qr_reports(request: Request, context: Authenticated):
    require_staff(context, "operations", "finance")
    if not request.app.state.settings.single_qr_dashboard_enabled:
        raise AccessError(503)
    selectors = request.query_params
    if any(
        k not in {"period", "rank", "export"} or len(selectors.getlist(k)) != 1
        for k in selectors
    ):
        fail(422, "INVALID_QUERY")
    period = selectors.get("period", "30d")
    rank = selectors.get("rank", "copies")
    export = selectors.get("export")
    if period not in ("today", "7d", "30d", "90d") or rank not in (
        "copies",
        "identities",
    ):
        fail(422, "INVALID_QUERY")
    if export not in (None, "sales", "finance"):
        fail(422, "INVALID_QUERY")
    permitted = roles(context) & {"operations", "finance"}
    if export is not None and not GROUPS[export][0].intersection(permitted):
        raise AccessError(403)
    end = datetime.now(UTC)
    end = end.replace(microsecond=end.microsecond // 1000 * 1000)
    start, grain, previous_start, previous_end = report_windows(period, end)
    params = {
        "start": start,
        "end": end,
        "grain": grain,
        "stride": f"1 {grain}",
        "previous_start": previous_start,
        "previous_end": previous_end,
        "rank": rank,
        "include_money": "finance" in permitted,
    }
    deadline = monotonic() + 7
    values = {}
    unavailable = []
    for name, (allowed, sql, model) in GROUPS.items():
        if not allowed.intersection(permitted) or (
            export is not None and name != export
        ):
            continue
        try:
            values[name] = model.model_validate(query(context, deadline, sql, params))
        except (BudgetExpired, SQLAlchemyError, ValidationError):
            unavailable.append(name)

    current = authorize(context.session, context.principal)
    require_staff(current, "operations", "finance")
    if not permitted.issubset(roles(current)):
        raise AccessError(403)
    return Report(
        period=period,
        rank=rank,
        timezone="Asia/Karachi",
        bucket_unit=grain,
        as_of=end,
        range_start=start,
        previous_start=previous_start,
        previous_end=previous_end,
        unavailable=unavailable,
        **values,
    )
