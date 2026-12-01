"""Allow multiple active variants to use the same QR symbol size."""

from pathlib import Path

from alembic import op

revision = "0072_allow_repeated_variant_sizes"
down_revision = "0071_deferred_template_guard"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='3s'")
    op.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))


def downgrade():
    raise RuntimeError("Use a reviewed forward migration to preserve catalog history")
