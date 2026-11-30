"""Lower compact sticker minimum width to 20 mm."""

from pathlib import Path

from alembic import op

revision = "0068_compact_sticker_width_20mm"
down_revision = "0067_auto_sized_compact_banner"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='3s'")
    op.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))


def downgrade():
    raise RuntimeError("Use a reviewed forward migration to preserve template history")
