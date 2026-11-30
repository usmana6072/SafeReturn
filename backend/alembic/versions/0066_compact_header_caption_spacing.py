"""Allow compact headings and increase bilingual caption separation."""

from pathlib import Path

from alembic import op

revision = "0066_compact_header_caption_spacing"
down_revision = "0065_sticker_minimums"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='3s'")
    op.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))


def downgrade():
    raise RuntimeError("Use a reviewed forward migration to preserve template history")
