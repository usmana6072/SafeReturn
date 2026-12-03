"""Staff managed checkout payment instructions."""

from fastapi import APIRouter
from pydantic import Field, field_validator
from sqlalchemy import text

from app.api.auth import Authenticated, require_staff
from app.api.v1.catalog import CatalogRoute, Closed, fail

router = APIRouter(tags=["payment instructions"], route_class=CatalogRoute)
MANAGER_ROLES = ("finance", "security_admin", "superadmin")


class PublishInstructions(Closed):
    bank_name: str = Field(min_length=1, max_length=160, strict=True)
    account_title: str = Field(min_length=1, max_length=160, strict=True)
    account_number: str = Field(min_length=4, max_length=80, strict=True)
    raast_id: str = Field(min_length=4, max_length=80, strict=True)
    instructions_en: str = Field(min_length=1, max_length=2000, strict=True)
    instructions_ur: str = Field(min_length=1, max_length=2000, strict=True)
    confirm_publish: bool = Field(strict=True)

    @field_validator(
        "bank_name",
        "account_title",
        "account_number",
        "raast_id",
        "instructions_en",
        "instructions_ur",
    )
    @classmethod
    def not_blank(cls, value: str):
        if not value.strip():
            raise ValueError("Field must not be blank")
        return value.strip()


@router.get(
    "/admin/payment-instructions", operation_id="admin-payment-instructions-read"
)
def current_instructions(context: Authenticated):
    require_staff(context, *MANAGER_ROLES)
    return context.session.execute(
        text("SELECT public.sr_admin_checkout_payment_instructions()")
    ).scalar_one_or_none()


@router.post(
    "/admin/payment-instructions", operation_id="admin-payment-instructions-publish"
)
def publish_instructions(body: PublishInstructions, context: Authenticated):
    require_staff(context, *MANAGER_ROLES)
    if body.confirm_publish is not True:
        fail(422, "PUBLISH_CONFIRMATION_REQUIRED")
    value = body.model_dump(exclude={"confirm_publish"})
    result = context.session.execute(
        text("""
        SELECT public.sr_publish_checkout_payment_instructions(
          :bank_name,:account_title,:account_number,:raast_id,:instructions_en,:instructions_ur)
    """),
        value,
    ).scalar_one()
    return result
