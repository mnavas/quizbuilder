"""what a printed test has at the top: header, fields to fill in, instructions, and the name (or none)

- tests.paper_json: what the instructor chose for this test
- paper_sheets.print_json: a copy of it as it was printed, so printing again gives the same page

Revision ID: 011
Revises: 010
Create Date: 2026-12-31
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "011"
down_revision: Union[str, None] = "010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("tests", sa.Column("paper_json", JSONB, nullable=True))
    op.add_column("paper_sheets", sa.Column("print_json", JSONB, nullable=True))


def downgrade() -> None:
    op.drop_column("paper_sheets", "print_json")
    op.drop_column("tests", "paper_json")
