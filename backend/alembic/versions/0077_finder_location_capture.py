"""Store the optional browser capture time with the existing private location."""

from pathlib import Path

from alembic import op

revision = "0077_finder_location_capture"
down_revision = "0076_print_groups"
branch_labels = None
depends_on = None

FUNCTION_ARGS = (
    "text,text,bytea,bytea,smallint,text,bytea,smallint,text,timestamptz,"
    "bytea,bytea,numeric,text,timestamptz,text,smallint,text,text,timestamptz"
)


def upgrade():
    op.execute("SET LOCAL lock_timeout='5s'")
    op.execute(Path(__file__).with_suffix(".sql").read_text(encoding="utf-8"))


def downgrade():
    op.execute(f"DROP FUNCTION public.sr_public_submit_finder_message({FUNCTION_ARGS})")
    op.drop_column("finder_message_locations", "captured_at", schema="public")
