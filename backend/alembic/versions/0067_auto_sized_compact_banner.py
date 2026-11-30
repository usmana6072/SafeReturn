"""Add an auto-sized SafeReturn banner preset for compact stickers."""

from pathlib import Path

from alembic import op

revision = "0067_auto_sized_compact_banner"
down_revision = "0066_compact_header_caption_spacing"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='3s'")
    op.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))


def downgrade():
    raise RuntimeError("Use a reviewed forward migration to preserve template history")
