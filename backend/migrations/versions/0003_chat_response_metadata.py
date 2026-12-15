"""Persist executed chat mode and source links for conversation history."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003_chat_response_metadata"
down_revision = "0002_chat_history"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("chat_messages", sa.Column("mode", sa.String(length=20), nullable=True))
    op.add_column(
        "chat_messages",
        sa.Column("sources_json", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False),
    )
    op.create_check_constraint(
        "ck_chat_messages_mode", "chat_messages", "mode IS NULL OR mode IN ('local', 'web_search')"
    )


def downgrade():
    op.drop_constraint("ck_chat_messages_mode", "chat_messages", type_="check")
    op.drop_column("chat_messages", "sources_json")
    op.drop_column("chat_messages", "mode")
