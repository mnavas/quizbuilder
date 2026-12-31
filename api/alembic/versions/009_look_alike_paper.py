"""paper sheets: versions nobody can tell apart, photocopies, blank names, printing order

- look_alike: the versions only differ in where the answers are, and no page says which one it is
- blank_name: the person writes the name; the instructor says whose it is after the photo
- master / master_id / photo_hash: a page to photocopy; every photo of a copy makes its own row
- position: the order the sheets come out of the printer (neighbours get different versions)

Revision ID: 009
Revises: 008
Create Date: 2026-12-30
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "009"
down_revision: Union[str, None] = "008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("paper_sheets", sa.Column("look_alike", sa.Boolean, nullable=False, server_default=sa.false()))
    op.add_column("paper_sheets", sa.Column("blank_name", sa.Boolean, nullable=False, server_default=sa.false()))
    op.add_column("paper_sheets", sa.Column("position", sa.Integer, nullable=False, server_default="0"))
    op.add_column("paper_sheets", sa.Column("master", sa.Boolean, nullable=False, server_default=sa.false()))
    op.add_column("paper_sheets", sa.Column("master_id", UUID(as_uuid=False), sa.ForeignKey("paper_sheets.id"), nullable=True))
    op.add_column("paper_sheets", sa.Column("photo_hash", sa.String(64), nullable=True))
    op.create_index("ix_paper_sheets_master_id", "paper_sheets", ["master_id"])
    op.execute("UPDATE paper_sheets SET blank_name = true WHERE student_id IS NULL")


def downgrade() -> None:
    op.drop_index("ix_paper_sheets_master_id", "paper_sheets")
    op.drop_column("paper_sheets", "photo_hash")
    op.drop_column("paper_sheets", "master_id")
    op.drop_column("paper_sheets", "master")
    op.drop_column("paper_sheets", "position")
    op.drop_column("paper_sheets", "blank_name")
    op.drop_column("paper_sheets", "look_alike")
