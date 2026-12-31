"""
Session lifecycle endpoints — the taker-facing API.

Flow
----
1. POST /take/{link_token}          → creates Session + SessionQuestion rows, returns questions
2. PUT  /{session_id}/answers/{qid} → upserts an Answer (auto-save on every change)
3. POST /{session_id}/check/{qid}   → immediate feedback (only when show_correct_answers=per_question)
4. POST /{session_id}/submit        → finalises session, runs scoring, returns ResultOut
5. GET  /{session_id}/result        → re-fetch result after submission

No authentication is required for taker endpoints — sessions are identified by
their UUID. Admins access session results through the /results router.
"""

import random
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_optional_user
from app.db import get_db
from app.grading import finish_overdue, hand_in
from app.models.core import (
    AccessCode, Answer, Question, Session, SessionQuestion, Student, Test, TestBlock, User,
)
from app.options import can_shuffle
from app.scoring import SCALE, is_graded, score_answer

router = APIRouter()


# ── Schemas ───────────────────────────────────────────────────────────────────

class StartSessionRequest(BaseModel):
    taker_email: str | None = None
    access_code: str | None = None   # required when the test's access == "code"


class SaveAnswerRequest(BaseModel):
    value: dict


class QuestionOut(BaseModel):
    """Question payload sent to the taker. correct_answer is intentionally omitted."""
    id: str
    type: str
    prompt_json: dict
    options_json: list | dict | None   # list for choice types; dict for audio/video media_ref
    points: int
    order: int
    block_title: str | None = None
    context_json: dict | None = None   # shared block context rendered above this question


class SessionOut(BaseModel):
    """One attempt with its questions. The test's own id is left out: with it, a
    student could download the practice version, answers included, during the test."""
    id: str
    status: str
    expires_at: str | None
    seconds_left: int | None = None    # by the server's clock: a phone's may be wrong
    show_correct_answers: str
    questions: list[QuestionOut]


class TestInfoOut(BaseModel):
    """Public facts a taker sees before starting (GET /take/{link_token}/info)."""
    title: str
    description: str | None
    question_count: int            # questions each taker will get
    time_limit_minutes: int | None
    access: str                    # open | code | registered
    allow_multiple_attempts: bool
    max_attempts: int | None
    show_score: str
    available: bool                # inside the availability window right now
    available_from: str | None
    available_until: str | None


class ResumeOut(SessionOut):
    """An attempt plus the answers saved so far (starting, or picking it back up)."""
    answers: dict[str, dict]       # question_id → saved value
    checked: list[str] = []        # questions whose right answer was shown: locked
    test_title: str
    resumed: bool = False
    taker: str | None = None


class AnswerOut(BaseModel):
    """
    Per-answer detail in the result screen.
    correct_answer and options_json are only populated when the test's
    show_correct_answers policy allows disclosure.
    is_correct is None when needs_review=True or when correct answers are hidden.
    """
    question_id: str
    type: str
    prompt_json: dict | None
    options_json: list | dict | None
    correct_answer: Any | None
    value: dict | None
    auto_score: int | None
    needs_review: bool
    is_correct: bool | None
    points: int = 1
    explanation_json: dict | None = None   # with the right answer, never before
    comment: str | None = None             # what the instructor wrote when grading


class ResultOut(BaseModel):
    """Full result returned after submission and on GET /{session_id}/result."""
    session_id: str
    status: str
    score_pct: int | None
    passed: bool | None
    show_score: bool
    show_correct_answers: str      # "never" | "per_question" | "at_end" | "after_review"
    answers: list[AnswerOut]


class CheckAnswerOut(BaseModel):
    """
    Immediate feedback for one question (per_question mode).
    is_correct is None when the question requires manual review.
    """
    is_correct: bool | None
    needs_review: bool
    auto_score: int | None
    correct_answer: Any | None
    options_json: list | dict | None
    explanation_json: dict | None = None


# ── Helpers ───────────────────────────────────────────────────────────────────

async def _load_published_test(link_token: str, db: AsyncSession) -> Test:
    result = await db.execute(
        select(Test)
        .where(func.upper(Test.link_token) == link_token.upper(), Test.published_at.is_not(None), Test.deleted_at.is_(None))
        .options(
            selectinload(Test.blocks).selectinload(TestBlock.block_questions)
        )
    )
    test = result.scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found or not published")
    return test


async def _load_session(session_id: str, db: AsyncSession, lock: bool = False) -> Session:
    try:
        uuid.UUID(session_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Session not found")
    if lock:
        await db.execute(select(Session.id).where(Session.id == session_id).with_for_update())
    result = await db.execute(
        select(Session)
        .where(Session.id == session_id)
        .execution_options(populate_existing=True)
        .options(selectinload(Session.session_questions), selectinload(Session.answers))
    )
    s = result.scalar_one_or_none()
    if not s or (await db.execute(select(Test.deleted_at).where(Test.id == s.test_id))).scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Session not found")
    return s


def _shuffled_options(q: Question, test: Test, session_id: str):
    """Options as this session sees them: shuffled per session (seeded, so a resume
    shows the same order) when the test randomizes options."""
    options = q.options_json
    if test.randomize_options and isinstance(options, list) and can_shuffle(q):
        options = list(options)
        random.Random(f"{session_id}:{q.id}").shuffle(options)
    return options


async def _draws_questions(test: Test, db: AsyncSession) -> bool:
    """A random selection takes whole sections, which keeps a text with its questions.
    With a single section of loose questions there is only one sensible meaning:
    that many questions."""
    if not test.draw_count or len(test.blocks) != 1:
        return False
    ids = [bq.question_id for bq in test.blocks[0].block_questions]
    return (await db.execute(select(Question.id).where(
        Question.id.in_(ids), Question.type.in_(("passage", "divider", "audio_prompt", "video_prompt"))).limit(1))).first() is None


def _taker_question_count(test: Test, by_question: bool) -> int:
    blocks = sorted(test.blocks, key=lambda b: b.order)
    if by_question:
        return min(test.draw_count or 0, len(blocks[0].block_questions))
    if test.draw_count and test.draw_count < len(blocks):
        # Blocks are drawn whole; report the typical count (average block size × draws).
        sizes = [len(b.block_questions) for b in blocks]
        return round(sum(sizes) / len(sizes) * test.draw_count) if sizes else 0
    return sum(len(b.block_questions) for b in blocks)


def _resolve_questions(test: Test, randomize: bool, session_id: str, by_question: bool) -> list[str]:
    """Return ordered list of question IDs for this session.

    With by_question (see _draws_questions), draw_count is a number of questions.
    Otherwise, if test.draw_count is set, draw that many BLOCKS randomly (seeded by session_id).
    All questions within each drawn block are included, preserving relative block order.
    This keeps contextually linked content (e.g. audio + spelling question) together.
    """
    blocks = sorted(test.blocks, key=lambda b: b.order)
    if by_question:
        ids = [bq.question_id for bq in sorted(blocks[0].block_questions, key=lambda x: x.order)]
        return random.Random(session_id).sample(ids, min(test.draw_count or 0, len(ids)))

    if test.draw_count and test.draw_count < len(blocks):
        rng = random.Random(session_id)
        drawn = rng.sample(blocks, test.draw_count)
        drawn_ids = {b.id for b in drawn}
        blocks = [b for b in blocks if b.id in drawn_ids]

    question_ids: list[str] = []
    for block in blocks:
        ids = [bq.question_id for bq in sorted(block.block_questions, key=lambda x: x.order)]
        question_ids.extend(ids)

    if not test.draw_count and randomize:
        random.shuffle(question_ids)

    return question_ids


async def _one_at_a_time(key: str, db: AsyncSession) -> None:
    """Hold a lock until this request commits, so two taps can't both pass a check."""
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(key, 0))))


def _seconds_left(session: Session) -> int | None:
    if not session.expires_at:
        return None
    return max(0, round((session.expires_at - datetime.now(timezone.utc)).total_seconds()))


async def _session_out(session: Session, db: AsyncSession, resumed: bool = False) -> "ResumeOut":
    """The attempt as its student sees it: their questions, in their order, no answers key."""
    test = (await db.execute(
        select(Test).where(Test.id == session.test_id)
        .options(selectinload(Test.blocks).selectinload(TestBlock.block_questions))
    )).scalar_one()
    sqs = sorted(session.session_questions, key=lambda x: x.order)
    questions = {q.id: q for q in (await db.execute(
        select(Question).where(Question.id.in_([sq.question_id for sq in sqs]))
    )).scalars()}
    q_block = {bq.question_id: b for b in test.blocks for bq in b.block_questions}
    out = []
    for sq in sqs:
        q = questions.get(sq.question_id)
        if not q:
            continue
        b = q_block.get(q.id)
        out.append(QuestionOut(
            id=q.id, type=q.type, prompt_json=q.prompt_json,
            options_json=_shuffled_options(q, test, session.id),
            points=q.points, order=sq.order,
            block_title=b.title if b else None,
            context_json=b.context_json if b else None,
        ))
    return ResumeOut(
        id=session.id, status=session.status,
        expires_at=session.expires_at.isoformat() if session.expires_at else None,
        seconds_left=_seconds_left(session),
        show_correct_answers=test.show_correct_answers,
        questions=out,
        answers={a.question_id: a.value_json for a in session.answers if a.value_json is not None},
        checked=[a.question_id for a in session.answers if a.checked_at],
        test_title=test.title, resumed=resumed, taker=session.taker_email,
    )


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/take/{link_token}/info", response_model=TestInfoOut)
async def test_info(link_token: str, db: AsyncSession = Depends(get_db)):
    """What a taker sees before pressing Start: title, length, time limit, access rules.
    Public, like starting a session — gated only by the link token."""
    test = await _load_published_test(link_token, db)
    now = datetime.now(timezone.utc)
    available = not (
        (test.available_from and now < test.available_from)
        or (test.available_until and now > test.available_until)
    )
    return TestInfoOut(
        title=test.title,
        description=test.description,
        question_count=_taker_question_count(test, await _draws_questions(test, db)),
        time_limit_minutes=test.time_limit_minutes,
        access=test.access,
        allow_multiple_attempts=test.allow_multiple_attempts,
        max_attempts=test.max_attempts,
        show_score=test.show_score,
        available=available,
        available_from=test.available_from.isoformat() if test.available_from else None,
        available_until=test.available_until.isoformat() if test.available_until else None,
    )


@router.get("/{session_id}/resume", response_model=ResumeOut)
async def resume_session(session_id: str, db: AsyncSession = Depends(get_db)):
    """Pick an attempt back up after a reload or a dropped connection: same questions,
    same order, saved answers. Only active (not submitted, not expired) sessions resume."""
    session = await _load_session(session_id, db)
    if session.status == "void":
        raise HTTPException(status_code=404, detail="This attempt was set aside")
    if session.status != "active":
        raise HTTPException(status_code=409, detail="This attempt has already been submitted")
    if session.expires_at and datetime.now(timezone.utc) > session.expires_at:
        raise HTTPException(status_code=409, detail="Time is up for this attempt")

    return await _session_out(session, db, resumed=True)


@router.post("/take/{link_token}", response_model=ResumeOut, status_code=status.HTTP_201_CREATED)
async def start_session(
    link_token: str,
    body: StartSessionRequest,
    db: AsyncSession = Depends(get_db),
    user: User | None = Depends(get_optional_user),
):
    """
    Start a new test session for a taker.

    Resolves the question set (applying draw_count if set), persists SessionQuestion
    rows to lock in the draw, then returns all questions for the session in order.
    No authentication required — public endpoint gated only by the link_token.
    """
    test = await _load_published_test(link_token, db)

    # Check availability window
    now = datetime.now(timezone.utc)
    if test.available_from and now < test.available_from:
        raise HTTPException(status_code=403, detail="This test is not available yet")
    if test.available_until and now > test.available_until:
        raise HTTPException(status_code=403, detail="This test has closed")

    # ── Access control ──────────────────────────────────────────────────────
    taker_id: str | None = None
    access_code_obj: AccessCode | None = None
    access_code = ""

    if test.access == "registered":
        if user is None:
            raise HTTPException(status_code=401, detail="This test requires you to log in")
        if user.tenant_id != test.tenant_id:
            raise HTTPException(status_code=403, detail="This test belongs to a different organization")
        taker_id = user.id
    elif test.access == "code":
        code = access_code = (body.access_code or "").strip().upper()
        if not code:
            raise HTTPException(status_code=403, detail="An access code is required for this test")
        res = await db.execute(
            select(AccessCode).where(
                AccessCode.test_id == test.id,
                func.upper(AccessCode.code) == code,
            )
        )
        access_code_obj = res.scalar_one_or_none()
        if access_code_obj is None or access_code_obj.revoked:
            raise HTTPException(status_code=403, detail="Invalid or revoked access code")
    # test.access == "open": no gate; an optional taker_email identifies the attempt.

    # ── Attempts ────────────────────────────────────────────────────────────
    # `personal`: we know this is the same student, so an unfinished attempt is
    # given back (another phone, a cleared browser) instead of "no attempts left".
    # A typed name proves nothing, so it only counts towards the limit.
    name = " ".join((body.taker_email or "").split())[:255] or None
    student: Student | None = None
    mine: list = []
    personal = False
    if taker_id is not None:
        assert user is not None
        mine, personal, name = [Session.taker_id == taker_id], True, user.email
    elif access_code_obj is not None:
        personal = access_code_obj.student_id is not None or access_code_obj.max_uses == 1
        mine = [Session.access_code_id == access_code_obj.id]
        if access_code_obj.student_id:
            student = await db.get(Student, access_code_obj.student_id)
            name = student.name if student else name
        elif not personal:   # one code for the whole class: tell students apart by name
            mine = [*mine, func.lower(Session.taker_email) == name.lower()] if name else []
    elif name:
        mine = [func.lower(Session.taker_email) == name.lower()]

    if mine:
        await _one_at_a_time(f"{test.id}:{taker_id or access_code}:{(name or '').lower()}", db)
        prior = (await db.execute(
            select(Session).where(Session.test_id == test.id, *mine, Session.status.in_(("active", "submitted")))
            .options(selectinload(Session.session_questions), selectinload(Session.answers))
            .order_by(Session.started_at.desc())
        )).scalars().all()
        if personal:
            for s in prior:
                if s.status == "active" and (not s.expires_at or now < s.expires_at):
                    return await _session_out(s, db, resumed=True)
        limit = 1 if not test.allow_multiple_attempts else test.max_attempts
        if limit is not None and len(prior) >= limit:
            raise HTTPException(
                status_code=403,
                detail="You have reached the maximum number of attempts for this test",
            )

    if access_code_obj is not None:
        # Counted at start (a started attempt burns a use), in one step so that two
        # students can't take the last use together.
        used = await db.execute(
            update(AccessCode).where(
                AccessCode.id == access_code_obj.id,
                (AccessCode.max_uses.is_(None)) | (AccessCode.use_count < AccessCode.max_uses),
            ).values(use_count=AccessCode.use_count + 1).returning(AccessCode.id)
        )
        if used.scalar_one_or_none() is None:
            raise HTTPException(status_code=403, detail="This access code has no remaining uses")

    session = Session(
        test_id=test.id,
        taker_id=taker_id,
        taker_email=name,
        student_id=student.id if student else None,
        access_code_id=access_code_obj.id if access_code_obj else None,
        status="active",
        expires_at=now + timedelta(minutes=test.time_limit_minutes) if test.time_limit_minutes else None,
    )
    db.add(session)
    await db.flush()

    # The session id seeds the draw, so it can be repeated
    q_ids = _resolve_questions(test, test.randomize_questions, session.id, await _draws_questions(test, db))
    if not q_ids:
        raise HTTPException(status_code=400, detail="This test has no questions")
    db.add_all([SessionQuestion(session_id=session.id, question_id=q, order=i) for i, q in enumerate(q_ids)])
    session_id = session.id
    await db.commit()
    db.expire(session)
    return await _session_out(await _load_session(session_id, db), db)


def _still_open(session: Session) -> None:
    if session.status != "active":
        raise HTTPException(status_code=400, detail="Session is not active")
    if session.expires_at and datetime.now(timezone.utc) > session.expires_at:
        raise HTTPException(status_code=400, detail="Session has expired")


@router.put("/{session_id}/answers/{question_id}", status_code=status.HTTP_204_NO_CONTENT)
async def save_answer(
    session_id: str,
    question_id: str,
    body: SaveAnswerRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Upsert a taker's answer for one question (auto-save on every change).
    Rejects saves to expired or already-submitted sessions.
    """
    session = await _load_session(session_id, db, lock=True)
    _still_open(session)

    # Check question belongs to session
    sq_ids = {sq.question_id for sq in session.session_questions}
    if question_id not in sq_ids:
        raise HTTPException(status_code=400, detail="Question not part of this session")

    # Upsert answer
    existing = next((a for a in session.answers if a.question_id == question_id), None)
    if existing and existing.checked_at:
        raise HTTPException(status_code=409, detail="You have seen the answer to this question, so it can't be changed")
    if existing:
        existing.value_json = body.value
        existing.saved_at = datetime.now(timezone.utc)
    else:
        db.add(Answer(session_id=session_id, question_id=question_id, value_json=body.value))
    await db.commit()


@router.post("/{session_id}/submit", response_model=ResultOut)
async def submit_session(
    session_id: str,
    db: AsyncSession = Depends(get_db),
):
    """
    Finalise a session. Runs the scoring engine over all saved answers,
    computes score_pct and passed, and returns the full result.
    Idempotent guard: raises 400 if already submitted.
    """
    session = await _load_session(session_id, db, lock=True)
    if session.status in ("submitted", "void"):
        raise HTTPException(status_code=400, detail="Session already submitted")

    test_result = await db.execute(select(Test).where(Test.id == session.test_id))
    test = test_result.scalar_one()

    await hand_in(session, test, db)
    await db.commit()

    # Reload with answers
    session = await _load_session(session_id, db)
    return await _build_result(session, test, db)


@router.post("/{session_id}/check/{question_id}", response_model=CheckAnswerOut)
async def check_answer(
    session_id: str,
    question_id: str,
    body: SaveAnswerRequest,
    db: AsyncSession = Depends(get_db),
):
    """Right or wrong, straight after answering (only when show_correct_answers=per_question).

    The answer sent here is saved and locked: once the right one has been shown it
    can't be changed. Asking again returns the feedback for the locked answer."""
    session = await _load_session(session_id, db, lock=True)
    _still_open(session)

    test_result = await db.execute(select(Test).where(Test.id == session.test_id))
    test = test_result.scalar_one()

    if test.show_correct_answers != "per_question":
        raise HTTPException(status_code=403, detail="Per-question feedback not enabled for this test")

    sq_ids = {sq.question_id for sq in session.session_questions}
    if question_id not in sq_ids:
        raise HTTPException(status_code=400, detail="Question not part of this session")

    q_result = await db.execute(select(Question).where(Question.id == question_id))
    q = q_result.scalar_one_or_none()
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")

    answer = next((a for a in session.answers if a.question_id == question_id), None)
    if answer is None:
        answer = Answer(session_id=session_id, question_id=question_id)
        db.add(answer)
    if not answer.checked_at:
        answer.value_json = body.value
        answer.checked_at = datetime.now(timezone.utc)
    auto_score, needs_review = score_answer(q, answer.value_json, test.multiple_select_scoring)
    await db.commit()
    return CheckAnswerOut(
        is_correct=None if needs_review or not is_graded(q) else (auto_score or 0) > 0,
        needs_review=needs_review,
        auto_score=None if q.type == SCALE else auto_score,
        correct_answer=None if q.type == SCALE else q.correct_answer,
        options_json=q.options_json,
        explanation_json=q.explanation_json,
    )


@router.get("/{session_id}/result", response_model=ResultOut)
async def get_result(
    session_id: str,
    db: AsyncSession = Depends(get_db),
):
    session = await _load_session(session_id, db)
    if session.status in ("active", "expired") and await finish_overdue([session.test_id], db):
        session = await _load_session(session_id, db)
    if session.status in ("active", "expired"):
        raise HTTPException(status_code=400, detail="Session not yet submitted")
    if session.status == "void":
        raise HTTPException(status_code=404, detail="This attempt was set aside")

    test_result = await db.execute(select(Test).where(Test.id == session.test_id))
    test = test_result.scalar_one()
    return await _build_result(session, test, db)


async def _build_result(session: Session, test: Test, db: AsyncSession | None = None) -> ResultOut:
    """
    Assemble a ResultOut from a submitted session, applying the test's disclosure
    policy. score_pct, correct_answer, and options_json are redacted when the
    test's show_score / show_correct_answers settings prohibit them.
    """
    show_score = test.show_score == "at_end"
    show_correct = test.show_correct_answers in ("at_end", "per_question") or (
        # "after_review": reveal once nothing is waiting for a reviewer
        test.show_correct_answers == "after_review" and session.review_status in ("auto_scored", "reviewed")
    )

    # Load question data for all answered questions
    q_ids = [a.question_id for a in session.answers]
    questions: dict[str, Question] = {}
    if q_ids and db is not None:
        result = await db.execute(select(Question).where(Question.id.in_(q_ids)))
        questions = {q.id: q for q in result.scalars().all()}

    # Present answers in the order the taker saw the questions.
    order = {sq.question_id: sq.order for sq in getattr(session, "session_questions", [])}
    answers_out = []
    for answer in sorted(session.answers, key=lambda a: order.get(a.question_id, 0)):
        q = questions.get(answer.question_id)
        is_correct = None
        scale = q is not None and q.type == SCALE   # how it counts stays with whoever asked
        if show_correct and not answer.needs_review and q is not None and is_graded(q):
            is_correct = (answer.auto_score or 0) > 0
        answers_out.append(AnswerOut(
            question_id=answer.question_id,
            type=q.type if q else "unknown",
            # What the screen doesn't show isn't sent: this page needs no password
            prompt_json=q.prompt_json if (q and show_correct) else None,
            options_json=q.options_json if (q and show_correct) else None,
            correct_answer=q.correct_answer if (q and show_correct and not scale) else None,
            value=answer.value_json if show_correct else None,
            auto_score=answer.auto_score if show_score and not scale else None,
            needs_review=answer.needs_review,
            is_correct=is_correct,
            points=q.points if q else 1,
            explanation_json=q.explanation_json if (q and show_correct) else None,
            comment=answer.reviewer_comment if show_score else None,
        ))

    return ResultOut(
        session_id=session.id,
        status=session.status,
        score_pct=session.score_pct if show_score else None,
        passed=session.passed if show_score else None,
        show_score=show_score,
        show_correct_answers=test.show_correct_answers,
        answers=answers_out,
    )
