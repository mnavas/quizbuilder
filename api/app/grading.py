"""
Everything that turns answers into a grade, in one place: handing in, attempts whose
time ran out, a teacher's points, and correcting an answer key after the fact.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.core import Answer, Question, Session, SessionQuestion, Test
from app.scoring import INFO_TYPES, score_answer

# Late saves can still be on their way when the clock reaches zero.
GRACE = timedelta(seconds=30)


def is_blank(value) -> bool:
    if value is None:
        return True
    if isinstance(value, dict):
        if "selected" in value:
            return value["selected"] in (None, "", [])
        text = value.get("text")
        return text is None or not str(text).strip()
    return False


def _score_one(question: Question, value: dict | None, test: Test, on_paper: bool) -> tuple[int | None, bool]:
    auto, review = score_answer(question, value, test.multiple_select_scoring)
    # A blank open answer can only earn 0, so the teacher isn't asked to grade it.
    # On paper the server can't know: the answer is written on the sheet.
    if review and is_blank(value) and not on_paper:
        return 0, False
    return auto, review


async def _questions(ids, db: AsyncSession) -> dict[str, Question]:
    if not ids:
        return {}
    rows = await db.execute(select(Question).where(Question.id.in_(ids)))
    return {q.id: q for q in rows.scalars()}


def total_up(session: Session, test: Test, questions: dict[str, Question], answers: list[Answer]) -> None:
    """Final score once every answer is graded; until then the attempt keeps waiting."""
    if any(a.needs_review for a in answers):
        session.review_status, session.score_pct, session.passed = "awaiting_review", None, None
        return
    graded = {qid: q for qid, q in questions.items() if q.type not in INFO_TYPES}
    total = sum(q.points for q in graded.values())
    earned = sum(
        (a.manual_score if a.manual_score is not None else a.auto_score or 0)
        for a in answers if a.question_id in graded
    )
    session.score_pct = round(earned / total * 100) if total else None
    session.passed = (
        session.score_pct >= test.passing_score_pct
        if test.passing_score_pct is not None and session.score_pct is not None else None
    )
    session.review_status = "reviewed" if any(a.reviewed_at for a in answers) else "auto_scored"


async def hand_in(session: Session, test: Test, db: AsyncSession, at: datetime | None = None) -> None:
    """Close an attempt and score it. `session` needs its questions and answers loaded."""
    questions = await _questions([sq.question_id for sq in session.session_questions], db)
    by_q = {a.question_id: a for a in session.answers}
    answers = []
    for qid, q in questions.items():
        a = by_q.get(qid)
        if a is None:
            a = Answer(session_id=session.id, question_id=qid, value_json=None)
            db.add(a)
        a.auto_score, a.needs_review = _score_one(q, a.value_json, test, session.source == "paper")
        answers.append(a)
    session.status = "submitted"
    session.submitted_at = at or datetime.now(timezone.utc)
    total_up(session, test, questions, answers)


def _full(stmt):
    return stmt.options(selectinload(Session.session_questions), selectinload(Session.answers))


async def finish_overdue(test_ids: list[str], db: AsyncSession) -> int:
    """Hand in attempts whose time ran out while the student was away (closed the
    page, lost the network). Their saved answers count; before, they stayed
    "taking it now" for ever and never got a grade."""
    if not test_ids:
        return 0
    limit = datetime.now(timezone.utc) - GRACE
    rows = (await db.execute(_full(
        select(Session).where(
            Session.test_id.in_(test_ids), Session.status.in_(("active", "expired")),
            Session.expires_at.is_not(None), Session.expires_at < limit,
        ).limit(500).with_for_update(skip_locked=True)
    ))).scalars().all()
    if not rows:
        return 0
    tests = {t.id: t for t in (await db.execute(select(Test).where(Test.id.in_({s.test_id for s in rows})))).scalars()}
    for s in rows:
        await hand_in(s, tests[s.test_id], db, at=s.expires_at)
    await db.commit()
    return len(rows)


async def regrade_question(question: Question, db: AsyncSession) -> int:
    """The answer key or points changed: score every handed-in answer to it again.
    Points a teacher gave by hand stay. Returns how many attempts changed."""
    ids = (await db.execute(
        select(SessionQuestion.session_id).join(Session, Session.id == SessionQuestion.session_id)
        .where(SessionQuestion.question_id == question.id, Session.status.in_(("submitted", "void")))
    )).scalars().all()
    if not ids:
        return 0
    sessions = (await db.execute(_full(
        select(Session).where(Session.id.in_(ids)).execution_options(populate_existing=True)
    ))).scalars().all()
    tests = {t.id: t for t in (await db.execute(select(Test).where(Test.id.in_({s.test_id for s in sessions})))).scalars()}
    changed = 0
    for s in sessions:
        before = (s.score_pct, s.review_status)
        test = tests[s.test_id]
        for a in s.answers:
            if a.question_id == question.id and a.manual_score is None:
                a.auto_score, a.needs_review = _score_one(question, a.value_json, test, s.source == "paper")
        questions = await _questions([sq.question_id for sq in s.session_questions], db)
        total_up(s, test, questions, list(s.answers))
        changed += before != (s.score_pct, s.review_status)
    return changed
