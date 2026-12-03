"""Add guarded publication of versioned checkout payment instructions."""

from pathlib import Path

from alembic import op

revision = "0074_payment_instructions"
down_revision = "0073_checkout_repeat_sizes"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='3s'")
    op.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))


def downgrade():
    raise RuntimeError("Use a reviewed forward migration to preserve payment history")
