"""Check variant template bindings after the catalog transaction completes."""

from pathlib import Path

from alembic import op

revision = "0071_deferred_template_guard"
down_revision = "0070_restore_owner_template_qa"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='3s'")
    op.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))


def downgrade():
    raise RuntimeError("Use a reviewed forward migration to preserve template history")
