"""Add Google OAuth identity fields to users."""
from alembic import op
import sqlalchemy as sa

revision = "0005_google_oauth_identity"
down_revision = "0004_attachments"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("users", "password_hash", existing_type=sa.Text(), nullable=True)
    op.add_column("users", sa.Column("google_sub", sa.String(length=255), nullable=True))
    op.add_column("users", sa.Column("auth_provider", sa.String(length=20), server_default="local", nullable=False))
    op.create_unique_constraint("uq_users_google_sub", "users", ["google_sub"])


def downgrade():
    op.drop_constraint("uq_users_google_sub", "users", type_="unique")
    op.drop_column("users", "auth_provider")
    op.drop_column("users", "google_sub")
    op.alter_column("users", "password_hash", existing_type=sa.Text(), nullable=False)
