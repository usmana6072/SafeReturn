"""Read-only, role-scoped reporting for placed single QR orders."""

from datetime import UTC, datetime, time, timedelta
from time import monotonic
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Request
from pydantic import Field, ValidationError
from sqlalchemy.exc import SQLAlchemyError

from app.api.auth import AccessError, Authenticated, authorize, require_staff
from app.api.v1.catalog import Closed, fail
from app.api.v1.dashboard import BudgetExpired, Count, query, roles
from app.api.v1.shipping_addresses import PrivateRoute

router = APIRouter(tags=["staff dashboard"], route_class=PrivateRoute)
PATH = "/admin/dashboard/single-qr"
Period = Literal["today", "7d", "30d", "90d"]
Amount = Annotated[str, Field(pattern=r"^[0-9]{1,22}\.[0-9]{2}$")]
Value = Annotated[int, Field(strict=True, ge=0, le=9007199254740991)]
Stamp = Annotated[
    str, Field(pattern=r"^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$")
]


class Activity(Closed):
    bucket: Stamp
    count: Value


class Collection(Closed):
    bucket: Stamp
    amount: Amount


class Purpose(Closed):
    purpose: Literal["lost", "ice"]
    identities: Value
    copies: Value


class RecentOrder(Closed):
    order_id: UUID
    order_number: Annotated[
        str, Field(min_length=1, max_length=40, pattern=r"^[^\x00-\x1f\x7f]+$")
    ]
    placed_at: Stamp
    total_amount: Amount
    payment_status: Literal[
        "awaiting_transfer",
        "proof_submitted",
        "under_review",
        "verified",
        "rejected",
        "refunded",
    ]
    order_status: Literal["placed", "processing", "fulfilled", "cancelled"]
    fulfillment_status: Literal[
        "unallocated", "allocated", "packed", "dispatched", "delivered", "exception"
    ]


class Sales(Closed):
    orders: Value
    activity: list[Activity] = Field(max_length=90)
    breakdown: list[Purpose] = Field(max_length=2)


class Recent(Closed):
    items: list[RecentOrder] = Field(max_length=6)


class Finance(Closed):
    verified_amount: Amount
    awaiting_review: Count
    collections: list[Collection] = Field(max_length=90)


class Production(Closed):
    active_prints: Count
    failed_prints: Count
    awaiting_qa: Count
    eligible_for_dispatch: Count | None
    dispatched: Count
    delivered: Count
    awaiting_generation: Count | None = None
    generation_blocked: Count | None = None


class Dashboard(Closed):
    period: Period
    timezone: Literal["Asia/Karachi"] = "Asia/Karachi"
    bucket_unit: Literal["hour", "day"]
    as_of: datetime
    range_start: datetime
    range_end: datetime
    sales: Sales | None = None
    recent: Recent | None = None
    finance: Finance | None = None
    production: Production | None = None
    unavailable: list[Literal["sales", "recent", "finance", "production"]]


# Every historical source uses the same bounded half-open UTC interval. Generate
# buckets in local civil time so the cutover is midnight in Pakistan.
def reporting_window(period: Period, now: datetime):
    try:
        zone = ZoneInfo("Asia/Karachi")
    except ZoneInfoNotFoundError:
        raise AccessError(503) from None
    local = now.astimezone(zone)
    day = datetime.combine(local.date(), time.min, tzinfo=zone)
    if period == "today":
        return day.astimezone(UTC), "hour"
    days = {"7d": 7, "30d": 30, "90d": 90}[period]
    return (day - timedelta(days=days - 1)).astimezone(UTC), "day"


BUCKETS = """
buckets AS (
    SELECT bucket AT TIME ZONE 'Asia/Karachi' AS starts
    FROM generate_series(
        CAST(:start AS timestamptz) AT TIME ZONE 'Asia/Karachi',
        date_trunc(:grain, (CAST(:end AS timestamptz) - interval '1 microsecond') AT TIME ZONE 'Asia/Karachi'),
        CAST(:stride AS interval)
    ) bucket
)
"""

SALES = f"""
WITH placed AS MATERIALIZED (
    SELECT id, placed_at, order_status, payment_status FROM public.orders
    WHERE commerce_model = 'single_qr' AND placed_at >= :start AND placed_at < :end
), {BUCKETS}, daily AS (
    SELECT date_trunc(:grain, placed_at AT TIME ZONE 'Asia/Karachi') AT TIME ZONE 'Asia/Karachi' AS starts,
           count(*) AS count FROM placed GROUP BY 1
), paid_items AS (
    SELECT i.qr_type_snapshot AS purpose, count(*) AS identities, sum(i.quantity) AS copies
    FROM placed p JOIN public.order_logical_items i ON i.order_id = p.id
    WHERE p.payment_status = 'verified' AND p.order_status IN ('placed', 'processing', 'fulfilled')
    GROUP BY i.qr_type_snapshot
)
SELECT jsonb_build_object(
    'orders', (SELECT count(*) FROM placed),
    'activity', (SELECT coalesce(jsonb_agg(jsonb_build_object('bucket', b.starts, 'count', coalesce(d.count, 0)) ORDER BY b.starts), '[]')
                 FROM buckets b LEFT JOIN daily d USING(starts)),
    'breakdown', (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.purpose), '[]') FROM paid_items p)
)
"""

# Fixed six-column record projection with the same order identifiers/statuses as
# order metadata. The existing listing mixes commerce models, so it cannot
# safely populate this dashboard's single-QR preview.
RECENT = """
SELECT jsonb_build_object('items', coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.placed_at DESC, p.order_id DESC), '[]'))
FROM (
    SELECT id AS order_id, order_number, placed_at, total_pkr::text AS total_amount,
           payment_status, order_status, fulfillment_status
    FROM public.orders
    WHERE commerce_model = 'single_qr' AND placed_at IS NOT NULL AND placed_at <= :end AND currency_code = 'PKR'
    ORDER BY placed_at DESC, id DESC LIMIT 6
) p
"""

VERIFIED_PAYMENT_FILTER = """
    o.commerce_model = 'single_qr' AND a.state = 'verified'
      AND o.currency_code = 'PKR' AND a.currency_code = 'PKR' AND a.amount = o.total_pkr
      AND EXISTS (SELECT 1 FROM public.payment_reviews r WHERE r.attempt_id = a.id AND r.bank_verified AND r.decision = 'verify')
"""

# The typed settlement table is intentionally private. Bank-verified reviews
# and their verified attempts are existing Finance projections. The payment
# workflow records one successful typed settlement per order. DISTINCT ON
# prevents repeated qualifying attempts within the requested window from inflating it.
FINANCE = f"""
WITH {BUCKETS}, settlements AS MATERIALIZED (
    SELECT DISTINCT ON (a.order_id) a.order_id, a.verified_at, a.amount
    FROM public.payment_attempts a JOIN public.orders o ON o.id = a.order_id
    WHERE {VERIFIED_PAYMENT_FILTER} AND a.verified_at >= :start AND a.verified_at < :end
    ORDER BY a.order_id, a.verified_at, a.id
), daily AS (
    SELECT date_trunc(:grain, verified_at AT TIME ZONE 'Asia/Karachi') AT TIME ZONE 'Asia/Karachi' AS starts,
           sum(amount) AS amount FROM settlements GROUP BY 1
)
SELECT jsonb_build_object(
    'verified_amount', (SELECT coalesce(sum(amount), 0.00)::text FROM settlements),
    'awaiting_review', (SELECT jsonb_build_object('value', count(*), 'is_exact', count(*) < 1000)
        FROM (SELECT 1 FROM public.orders o WHERE o.commerce_model = 'single_qr'
              AND o.order_status = 'placed' AND o.payment_status IN ('proof_submitted', 'under_review')
              AND EXISTS (SELECT 1 FROM public.payment_attempts a WHERE a.order_id = o.id AND a.state IN ('submitted', 'under_review'))
              LIMIT 1000) pending),
    'collections', (SELECT coalesce(jsonb_agg(jsonb_build_object('bucket', b.starts, 'amount', coalesce(d.amount, 0.00)::text) ORDER BY b.starts), '[]')
                    FROM buckets b LEFT JOIN daily d USING(starts))
)
"""

PRODUCTION = """
WITH eligible_candidates AS MATERIALIZED (
    SELECT o.id FROM public.orders o WHERE o.commerce_model = 'single_qr'
      AND o.order_status = 'placed' AND o.payment_status = 'verified'
      AND o.fulfillment_status IN ('allocated','packed')
      AND NOT EXISTS (SELECT 1 FROM public.shipments s WHERE s.order_id = o.id AND s.status IN ('dispatched','delivered','exception','returned'))
    LIMIT 1001
)
SELECT jsonb_build_object(
    'active_prints', (SELECT jsonb_build_object('value', count(*), 'is_exact', count(*) < 1000)
        FROM (SELECT 1 FROM public.print_jobs j JOIN public.orders o ON o.id = j.order_id
              WHERE o.commerce_model = 'single_qr' AND o.order_status = 'placed' AND o.payment_status = 'verified'
                AND o.fulfillment_status IN ('allocated','packed') AND j.status IN ('queued','rendering')
                AND NOT EXISTS (SELECT 1 FROM public.print_jobs newer WHERE newer.order_id = j.order_id AND newer.job_revision > j.job_revision)
              LIMIT 1000) records),
    'failed_prints', (SELECT jsonb_build_object('value', count(*), 'is_exact', count(*) < 1000)
        FROM (SELECT 1 FROM public.print_jobs j JOIN public.orders o ON o.id = j.order_id
              WHERE o.commerce_model = 'single_qr' AND o.order_status = 'placed' AND o.payment_status = 'verified'
                AND o.fulfillment_status IN ('allocated','packed') AND j.status = 'failed'
                AND NOT EXISTS (SELECT 1 FROM public.print_jobs newer WHERE newer.order_id = j.order_id AND newer.job_revision > j.job_revision)
              LIMIT 1000) records),
    'awaiting_qa', (SELECT jsonb_build_object('value', count(*), 'is_exact', count(*) < 1000)
        FROM (SELECT 1 FROM public.print_jobs j JOIN public.orders o ON o.id = j.order_id
              WHERE o.commerce_model = 'single_qr' AND o.order_status = 'placed' AND o.payment_status = 'verified'
                AND o.fulfillment_status IN ('allocated','packed') AND j.status IN ('ready','downloaded')
                AND NOT EXISTS (SELECT 1 FROM public.print_jobs newer WHERE newer.order_id = j.order_id AND newer.job_revision > j.job_revision)
              LIMIT 1000) records),
    'eligible_for_dispatch', CASE WHEN (SELECT count(*) FROM eligible_candidates) > 1000 THEN NULL ELSE
        (SELECT jsonb_build_object('value', count(*), 'is_exact', count(*) < 1000)
          FROM eligible_candidates c WHERE public.sr_fulfillment_eligible(c.id)) END,
    'dispatched', (SELECT jsonb_build_object('value', count(*), 'is_exact', count(*) < 1000)
        FROM (SELECT 1 FROM public.orders WHERE commerce_model = 'single_qr' AND order_status IN ('placed','processing','fulfilled') AND fulfillment_status = 'dispatched' LIMIT 1000) records),
    'delivered', (SELECT jsonb_build_object('value', count(*), 'is_exact', count(*) < 1000)
        FROM (SELECT 1 FROM public.orders WHERE commerce_model = 'single_qr' AND order_status IN ('placed','processing','fulfilled') AND fulfillment_status = 'delivered' LIMIT 1000) records)
)
"""

GROUP_INTAKE = """
WITH candidates AS MATERIALIZED (SELECT blocker FROM public.sr_print_group_candidates(NULL))
SELECT jsonb_build_object(
  'awaiting_generation', jsonb_build_object('value',least(count(*) FILTER (WHERE blocker IS NULL),1000),
    'is_exact',count(*) FILTER (WHERE blocker IS NULL)<1000),
  'generation_blocked', jsonb_build_object('value',least(count(*) FILTER (WHERE blocker IS NOT NULL),1000),
    'is_exact',count(*) FILTER (WHERE blocker IS NOT NULL)<1000)
) FROM candidates
"""

GROUPS = {
    "sales": ({"operations", "finance"}, SALES, Sales),
    "recent": ({"operations", "finance"}, RECENT, Recent),
    "finance": ({"finance"}, FINANCE, Finance),
    "production": ({"operations"}, PRODUCTION, Production),
}


@router.get(
    PATH,
    operation_id="admin_single_qr_dashboard",
    response_model=Dashboard,
    response_model_exclude_unset=True,
)
def single_qr_dashboard(request: Request, context: Authenticated):
    require_staff(context, "operations", "finance")
    if not request.app.state.settings.single_qr_dashboard_enabled:
        raise AccessError(503)
    selectors = request.query_params.multi_items()
    if len(selectors) > 1 or (
        selectors
        and (
            selectors[0][0] != "period"
            or selectors[0][1] not in ("today", "7d", "30d", "90d")
        )
    ):
        fail(422, "INVALID_QUERY")
    period = selectors[0][1] if selectors else "30d"
    permitted = roles(context)
    observed = datetime.now(UTC)
    start, grain = reporting_window(period, observed)
    params = {"start": start, "end": observed, "grain": grain, "stride": f"1 {grain}"}
    deadline = monotonic() + 7
    values = {}
    unavailable = []
    for name, (authorized, sql, model) in GROUPS.items():
        if not permitted.intersection(authorized):
            continue
        try:
            data = query(context, deadline, sql, params)
            if name == "production":
                from app.db.print_groups import installed

                if installed(context.session):
                    try:
                        data.update(query(context, deadline, GROUP_INTAKE, params))
                    except (BudgetExpired, SQLAlchemyError):
                        pass  # Keep the existing production counters when intake is unavailable.
            values[name] = model.model_validate(data)
        except (BudgetExpired, SQLAlchemyError, ValidationError):
            unavailable.append(name)

    current = authorize(context.session, context.principal)
    require_staff(current, "operations", "finance")
    still_permitted = permitted.intersection(roles(current))
    if not still_permitted.intersection({"operations", "finance"}):
        raise AccessError(403)
    return Dashboard(
        period=period,
        timezone="Asia/Karachi",
        bucket_unit=grain,
        as_of=observed,
        range_start=start,
        range_end=observed,
        unavailable=[
            name
            for name in unavailable
            if still_permitted.intersection(GROUPS[name][0])
        ],
        **{
            name: value
            for name, value in values.items()
            if still_permitted.intersection(GROUPS[name][0])
        },
    )
