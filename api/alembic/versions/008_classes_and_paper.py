"""class lists, paper tests, answer locking; corrects scores that counted passages

- classes / students: an instructor's lists, so a grade belongs to a person
- paper_sheets: one printed answer sheet (its question/option order and what was read)
- sessions.student_id / source, access_codes.student_id
- answers.checked_at: set once the student has been shown the right answer
- Scores: reading passages, section breaks and audio/video prompts used to add
  their points to the total although nobody can earn them, so a perfect attempt
  scored below 100 %. Finished attempts that contain one are recalculated.

Revision ID: 008
Revises: 007
Create Date: 2026-12-29
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision: str = "008"
down_revision: Union[str, None] = "007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_id = UUID(as_uuid=False)
_now = sa.text("now()")


def upgrade() -> None:
    op.create_table(
        "classes",
        sa.Column("id", _id, primary_key=True),
        sa.Column("tenant_id", _id, sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("grade_max", sa.Integer, nullable=False, server_default="10"),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=_now, nullable=False),
    )
    op.create_table(
        "students",
        sa.Column("id", _id, primary_key=True),
        sa.Column("class_id", _id, sa.ForeignKey("classes.id"), nullable=False, index=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("position", sa.Integer, nullable=False, server_default="0"),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=_now, nullable=False),
    )
    op.add_column("sessions", sa.Column("student_id", _id, sa.ForeignKey("students.id"), nullable=True))
    op.add_column("sessions", sa.Column("source", sa.String(10), nullable=False, server_default="online"))
    op.create_index("ix_sessions_student_id", "sessions", ["student_id"])
    op.add_column("access_codes", sa.Column("student_id", _id, sa.ForeignKey("students.id"), nullable=True))
    op.add_column("answers", sa.Column("checked_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "paper_sheets",
        sa.Column("id", _id, primary_key=True),
        sa.Column("code", sa.String(12), nullable=False, unique=True),
        sa.Column("tenant_id", _id, sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("test_id", _id, sa.ForeignKey("tests.id"), nullable=False, index=True),
        sa.Column("batch_id", _id, nullable=False),
        sa.Column("class_id", _id, sa.ForeignKey("classes.id"), nullable=True),
        sa.Column("student_id", _id, sa.ForeignKey("students.id"), nullable=True),
        sa.Column("name", sa.String(255), nullable=True),
        sa.Column("version", sa.String(2), nullable=False),
        sa.Column("items_json", JSONB, nullable=False),
        sa.Column("state", sa.String(12), nullable=False, server_default="printed"),
        sa.Column("reading_json", JSONB, nullable=True),
        sa.Column("image_path", sa.String(500), nullable=True),
        sa.Column("session_id", _id, sa.ForeignKey("sessions.id"), nullable=True),
        sa.Column("scanned_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", _id, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=_now, nullable=False),
    )

    # Imported files that gave a single answer as a list, ["b"], had it saved as the text "['b']",
    # which matches nothing. Give those questions their right answer back.
    op.execute(
        r"""
        UPDATE questions
        SET correct_answer = to_jsonb(substring(correct_answer #>> '{}' from '^\[''([^'']*)''\]$'))
        WHERE type IN ('multiple_choice', 'true_false') AND jsonb_typeof(correct_answer) = 'string'
          AND correct_answer #>> '{}' ~ '^\[''[^'']*''\]$'
        """
    )

    # Recalculate finished attempts whose total included unanswerable items.
    op.execute(
        """
        WITH totals AS (
            SELECT sq.session_id,
                   sum(q.points) FILTER (WHERE q.type NOT IN ('passage','divider','audio_prompt','video_prompt')) AS total,
                   sum(coalesce(a.manual_score, a.auto_score, 0))
                       FILTER (WHERE q.type NOT IN ('passage','divider','audio_prompt','video_prompt')) AS earned
            FROM session_questions sq
            JOIN questions q ON q.id = sq.question_id
            LEFT JOIN answers a ON a.session_id = sq.session_id AND a.question_id = sq.question_id
            GROUP BY sq.session_id
            HAVING bool_or(q.type IN ('passage','divider','audio_prompt','video_prompt'))
        )
        UPDATE sessions s
        SET score_pct = round(100.0 * t.earned / t.total),
            passed = CASE WHEN te.passing_score_pct IS NULL THEN NULL
                          ELSE round(100.0 * t.earned / t.total) >= te.passing_score_pct END
        FROM totals t, tests te
        WHERE t.session_id = s.id AND te.id = s.test_id AND t.total > 0
          AND s.status = 'submitted' AND s.score_pct IS NOT NULL
        """
    )


def downgrade() -> None:
    op.drop_table("paper_sheets")
    op.drop_column("answers", "checked_at")
    op.drop_column("access_codes", "student_id")
    op.drop_index("ix_sessions_student_id", "sessions")
    op.drop_column("sessions", "source")
    op.drop_column("sessions", "student_id")
    op.drop_table("students")
    op.drop_table("classes")
