"""Add consolidated print intake, durable processing and retention."""

from pathlib import Path

from alembic import op

revision = "0076_print_groups"
down_revision = "0075_payment_instructions"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='5s'")
    op.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))


def downgrade():
    raise RuntimeError(
        "Disable intake and retain the group-aware worker and production history"
    )
