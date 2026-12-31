import csv
import io
import logging
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import require_role
from app.config import settings
from app.db import get_db
from app.grading import finish_overdue, hand_in, total_up
from app.models.core import (
    AccessCode,
    Answer,
    PaperSheet,
    Question,
    Session,
    SessionQuestion,
    Test,
    TestBlock,
    TestBlockQuestion,
    User,
)
from app.scoring import INFO_TYPES, SCALE, areas_of, is_graded, scale_area, scale_values, skills_of

router = APIRouter()


def plain_text(node: object) -> str:
    if not isinstance(node, dict):
        return ""
    return str(node.get("text") or "") + "".join(plain_text(n) for n in node.get("content") or [])


def csv_text(value: str) -> str:
    """A name typed by anybody, made safe for a spreadsheet: a cell starting with
    one of these characters would run as a formula when the instructor opens the file."""
    return "'" + value if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


def csv_file(text: str, name: str) -> StreamingResponse:
    """The mark at the start tells Excel it's UTF-8 (José, not JosÃ©); file names
    can be in any alphabet."""
    return StreamingResponse(
        iter(["\ufeff" + text]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename=\"results.csv\"; filename*=UTF-8''{quote(name.replace(' ', '_') + '.csv')}"},
    )


class SessionSummary(BaseModel):
    id: str
    test_id: str
    taker_email: str | None
    status: str
    review_status: str
    score_pct: int | None
    passed: bool | None
    started_at: str
    submitted_at: str | None
    source: str = "online"         # online | paper
    can_continue: bool = False     # unfinished, and there is still time


class AreaTotal(BaseModel):
    """What the questions without a right answer add up to, for one person."""
    area: str
    total: int
    min: int
    max: int
    answered: int
    questions: int
    low: int | None = None     # the range of one question, when it's the same in all of them
    high: int | None = None
    average: float | None = None   # by question answered; None when the ranges differ


class AreaMean(BaseModel):
    area: str
    mean: float
    min: int
    max: int
    people: int                # who counts here
    by_question: bool = False  # mean, min and max are of one question, not of the total


class ScaleOption(BaseModel):
    text: dict | None
    value: int | None
    count: int


class ScaleQuestion(BaseModel):
    question_id: str
    prompt_json: dict
    area: str
    mean: float | None
    options: list[ScaleOption]


class Comments(BaseModel):
    question_id: str
    prompt_json: dict
    texts: list[str]


class ScaleSummary(BaseModel):
    people: int
    comments: list[Comments] = []
    areas: list[AreaMean]
    questions: list[ScaleQuestion]


class SkillScore(BaseModel):
    """One skill of one person: the points of its questions."""
    skill: str
    earned: int
    points: int
    pct: int | None            # None while something waits to be graded


class SkillMean(BaseModel):
    skill: str
    pct: int                   # average of the people
    people: int
    questions: int


class AnswerDetail(BaseModel):
    question_id: str
    question_type: str
    prompt_json: dict
    options_json: list | dict | None
    correct_answer: dict | str | list | None
    value: dict | None
    auto_score: int | None
    manual_score: int | None
    needs_review: bool
    points: int = 1
    reviewer_comment: str | None = None
    reviewed_at: str | None = None


class SessionDetail(BaseModel):
    id: str
    test_id: str = ""
    test_title: str = ""
    taker_email: str | None
    status: str
    review_status: str
    score_pct: int | None
    passed: bool | None
    started_at: str
    submitted_at: str | None
    source: str = "online"
    answers: list[AnswerDetail]
    areas: list[AreaTotal] = []
    skills: list[SkillScore] = []


class GradeRequest(BaseModel):
    score: int                 # points awarded, 0..question.points
    comment: str | None = None


class QuestionStat(BaseModel):
    question_id: str
    order: int
    question_type: str
    prompt_json: dict
    answered: int              # submitted attempts that answered it
    correct: int               # of those, scored above 0
    needs_review: int          # still waiting for a reviewer
    correct_pct: int | None    # correct / graded answers


class TestOverview(BaseModel):
    test_id: str
    title: str
    published: bool
    submitted: int
    in_progress: int
    awaiting_review: int
    avg_score_pct: int | None
    pass_rate_pct: int | None
    last_submitted_at: str | None



@router.get("/overview", response_model=list[TestOverview])
async def results_overview(
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    """One row per test with activity: what an instructor scans first on the Results page."""
    tests = (await db.execute(
        select(Test).where(Test.tenant_id == user.tenant_id, Test.deleted_at.is_(None))
        .order_by(Test.created_at.desc())
    )).scalars().all()
    if not tests:
        return []
    await finish_overdue([t.id for t in tests], db)
    rows = (await db.execute(
        select(
            Session.test_id,
            func.count().filter(Session.status == "submitted"),
            func.count().filter(Session.status == "active"),
            func.count().filter(Session.status == "submitted", Session.review_status == "awaiting_review"),
            func.avg(Session.score_pct).filter(Session.status == "submitted"),
            func.count().filter(Session.passed.is_(True), Session.status == "submitted"),
            func.count().filter(Session.passed.is_not(None), Session.status == "submitted"),
            func.max(Session.submitted_at),
        ).where(Session.test_id.in_([t.id for t in tests])).group_by(Session.test_id)
    )).all()
    by_test = {r[0]: r for r in rows}
    out = []
    for t in tests:
        r = by_test.get(t.id)
        sub, act, wait, avg, passed, judged, last = (r[1:] if r else (0, 0, 0, None, 0, 0, None))
        out.append(TestOverview(
            test_id=t.id, title=t.title, published=t.published_at is not None,
            submitted=sub, in_progress=act, awaiting_review=wait,
            avg_score_pct=round(avg) if avg is not None else None,
            pass_rate_pct=round(passed / judged * 100) if judged else None,
            last_submitted_at=last.isoformat() if last else None,
        ))
    return out


@router.get("/questions", response_model=list[QuestionStat])
async def question_stats(
    test_id: str = Query(...),
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    """How each question did across submitted attempts — spots the ones everybody misses."""
    test = (await db.execute(
        select(Test).where(Test.id == test_id, Test.tenant_id == user.tenant_id)
        .options(selectinload(Test.blocks).selectinload(TestBlock.block_questions))
    )).scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    score = func.coalesce(Answer.manual_score, Answer.auto_score, 0)
    rows = (await db.execute(
        select(
            Answer.question_id,
            func.count().filter(Answer.value_json.is_not(None)),
            func.count().filter(Answer.needs_review.is_(False), score > 0),
            func.count().filter(Answer.needs_review.is_(True)),
            func.count().filter(Answer.needs_review.is_(False)),
        )
        .join(Session, Session.id == Answer.session_id)
        .where(Session.test_id == test_id, Session.status == "submitted")
        .group_by(Answer.question_id)
    )).all()
    if not rows:
        return []
    q_ids = [r[0] for r in rows]
    questions = {q.id: q for q in (await db.execute(select(Question).where(Question.id.in_(q_ids)))).scalars().all()}
    # Order as the test lists them (first time each appears in a block)
    position: dict[str, int] = {}
    for b in sorted(test.blocks, key=lambda x: x.order):
        for bq in sorted(b.block_questions, key=lambda x: x.order):
            position.setdefault(bq.question_id, len(position))
    out = []
    for qid, answered, correct, waiting, graded in rows:
        q = questions.get(qid)
        if not q or not is_graded(q):
            continue
        out.append(QuestionStat(
            question_id=qid, order=position.get(qid, 10_000), question_type=q.type,
            prompt_json=q.prompt_json, answered=answered, correct=correct,
            needs_review=waiting, correct_pct=round(correct / graded * 100) if graded else None,
        ))
    out.sort(key=lambda x: x.order)
    return out


def _areas(session: Session, questions: dict[str, Question]) -> list[AreaTotal]:
    asked = [questions[sq.question_id] for sq in sorted(session.session_questions, key=lambda x: x.order)
             if sq.question_id in questions]
    return [AreaTotal(**a) for a in areas_of(asked, {a.question_id: a.auto_score for a in session.answers})]


async def _skill_groups(test_id: str, db: AsyncSession) -> dict[str, list[str]]:
    rows = (await db.execute(
        select(TestBlock.id, TestBlock.title, Question)
        .join(TestBlockQuestion, TestBlockQuestion.block_id == TestBlock.id)
        .join(Question, Question.id == TestBlockQuestion.question_id)
        .where(TestBlock.test_id == test_id).order_by(TestBlock.order, TestBlockQuestion.order)
    )).all()
    sections: dict[str, tuple[str | None, list[Question]]] = {}
    for block_id, title, q in rows:
        sections.setdefault(block_id, (title, []))[1].append(q)
    return skills_of(list(sections.values()))


def _skills(session: Session, groups: dict[str, list[str]], questions: dict[str, Question]) -> list[SkillScore]:
    """Counts the questions this person was asked; one left blank earns nothing."""
    asked = {sq.question_id for sq in session.session_questions}
    given = {a.question_id: a for a in session.answers}
    out = []
    for skill, ids in groups.items():
        ids = [i for i in ids if i in asked and i in questions]
        if not ids:
            continue
        answers = [given[i] for i in ids if i in given]
        points = sum(questions[i].points for i in ids)
        earned = sum(a.manual_score if a.manual_score is not None else (a.auto_score or 0) for a in answers)
        out.append(SkillScore(skill=skill, earned=earned, points=points,
                              pct=None if any(a.needs_review for a in answers) or not points else round(earned / points * 100)))
    return out


async def _handed_in(test_id: str, db: AsyncSession) -> tuple[list[Session], dict[str, Question]]:
    sessions = list((await db.execute(
        select(Session).where(Session.test_id == test_id, Session.status == "submitted")
        .options(selectinload(Session.answers), selectinload(Session.session_questions))
        .order_by(Session.submitted_at)
    )).scalars())
    ids = {sq.question_id for s in sessions for sq in s.session_questions}
    return sessions, {q.id: q for q in (await db.execute(select(Question).where(Question.id.in_(ids)))).scalars()}


@router.get("/scales", response_model=ScaleSummary)
async def scale_summary(
    test_id: str = Query(...),
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    """Questions without a right answer: what people chose, and the average of each area.
    An area is the average of what each person answered. If its questions have different ranges
    there's no fair average, so it's the total of those who answered all of it."""
    test = (await db.execute(
        select(Test).where(Test.id == test_id, Test.tenant_id == user.tenant_id)
        .options(selectinload(Test.blocks).selectinload(TestBlock.block_questions))
    )).scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")
    await finish_overdue([test_id], db)
    sessions, questions = await _handed_in(test_id, db)
    if not any(q.type == SCALE or q.type == "long_text" and not q.points for q in questions.values()):
        return ScaleSummary(people=0, areas=[], questions=[])

    totals: dict[str, list[AreaTotal]] = {}
    chosen: dict[str, list[str]] = {}
    written: dict[str, list[str]] = {q.id: [] for q in questions.values() if q.type == "long_text" and not q.points}
    for s in sessions:
        for t in _areas(s, questions):
            totals.setdefault(t.area, []).append(t)
        for a in s.answers:
            picked = (a.value_json or {}).get("selected")
            text = str((a.value_json or {}).get("text") or "").strip()
            if text and a.question_id in written:
                written[a.question_id].append(text)
            if isinstance(picked, str):
                chosen.setdefault(a.question_id, []).append(picked.lower())
    areas = []
    for area, rows in totals.items():
        fair = [r for r in rows if r.average is not None]
        if fair and len({(r.low, r.high) for r in rows}) == 1:
            areas.append(AreaMean(area=area, mean=round(sum(r.average or 0 for r in fair) / len(fair), 2),
                                  min=fair[0].low or 0, max=fair[0].high or 0, people=len(fair), by_question=True))
            continue
        whole = [r for r in rows if r.answered == r.questions]
        # With random questions people get different maximums: compare only like with like
        whole = [r for r in whole if (r.min, r.max) == (whole[0].min, whole[0].max)]
        if whole:
            areas.append(AreaMean(area=area, mean=round(sum(r.total for r in whole) / len(whole), 2),
                                  min=whole[0].min, max=whole[0].max, people=len(whole)))

    position = {bq.question_id: (b.order, bq.order) for b in test.blocks for bq in b.block_questions}
    out = []
    for q in sorted((q for q in questions.values() if q.type == SCALE), key=lambda q: position.get(q.id, (9999, 0))):
        values, picks = scale_values(q), chosen.get(q.id, [])
        numbers = [values[p] for p in picks if p in values]
        out.append(ScaleQuestion(
            question_id=q.id, prompt_json=q.prompt_json, area=scale_area(q),
            mean=round(sum(numbers) / len(numbers), 2) if numbers else None,
            options=[ScaleOption(text=o.get("content_json"), value=values.get(str(o.get("id")).lower()),
                                 count=picks.count(str(o.get("id")).lower()))
                     for o in q.options_json or [] if isinstance(o, dict)],
        ))
    comments = [Comments(question_id=i, prompt_json=questions[i].prompt_json, texts=written[i])
                for i in sorted(written, key=lambda i: position.get(i, (9999, 0)))]
    return ScaleSummary(people=len(sessions), areas=areas, questions=out, comments=comments)


@router.get("", response_model=list[SessionSummary])
async def list_sessions(
    test_id: str = Query(...),
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    # Verify test belongs to tenant
    test_res = await db.execute(
        select(Test).where(Test.id == test_id, Test.tenant_id == user.tenant_id)
    )
    if not test_res.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Test not found")

    await finish_overdue([test_id], db)
    now = datetime.now(timezone.utc)
    result = await db.execute(
        select(Session)
        .where(Session.test_id == test_id)
        .order_by(Session.started_at.desc())
    )
    sessions = result.scalars().all()
    return [
        SessionSummary(
            id=s.id, test_id=s.test_id, taker_email=s.taker_email,
            status=s.status, review_status=s.review_status,
            score_pct=s.score_pct, passed=s.passed,
            started_at=s.started_at.isoformat(),
            submitted_at=s.submitted_at.isoformat() if s.submitted_at else None,
            source=s.source,
            can_continue=s.status == "active" and (not s.expires_at or now < s.expires_at),
        )
        for s in sessions
    ]


@router.get("/skills", response_model=list[SkillMean])
async def skill_summary(
    test_id: str = Query(...),
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    """In a test with right answers, how people did in each skill (see skills_of)."""
    test = (await db.execute(select(Test.id).where(Test.id == test_id, Test.tenant_id == user.tenant_id))).scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")
    groups = await _skill_groups(test_id, db)
    if not groups:
        return []
    sessions, questions = await _handed_in(test_id, db)
    each: dict[str, list[int]] = {}
    for s in sessions:
        for k in _skills(s, groups, questions):
            if k.pct is not None:
                each.setdefault(k.skill, []).append(k.pct)
    return [SkillMean(skill=k, pct=round(sum(each[k]) / len(each[k])), people=len(each[k]), questions=len(ids))
            for k, ids in groups.items() if each.get(k)]


@router.get("/export/csv")
async def export_csv(
    test_id: str = Query(...),
    user: User = Depends(require_role("admin", "manager")),
    db: AsyncSession = Depends(get_db),
):
    test_res = await db.execute(
        select(Test).where(Test.id == test_id, Test.tenant_id == user.tenant_id)
    )
    test = test_res.scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    await finish_overdue([test_id], db)
    sessions_res = await db.execute(
        select(Session)
        .where(Session.test_id == test_id, Session.status == "submitted")
        .options(selectinload(Session.answers), selectinload(Session.session_questions))
        .order_by(Session.submitted_at)
    )
    sessions = sessions_res.scalars().all()

    # One column per question (in first-seen order), holding the points earned.
    q_order: list[str] = []
    for s in sessions:
        for sq in sorted(s.session_questions, key=lambda x: x.order):
            if sq.question_id not in q_order:
                q_order.append(sq.question_id)

    output = io.StringIO()
    writer = csv.writer(output)
    names = {q.id: q for q in (await db.execute(select(Question).where(Question.id.in_(q_order)))).scalars()}
    q_order = [q for q in q_order if q in names and names[q].type not in INFO_TYPES]
    # What each area adds up to, for the questions without a right answer
    area_rows = {s.id: {a.area: a for a in _areas(s, names)} for s in sessions}
    area_names = list(dict.fromkeys(a for row in area_rows.values() for a in row))
    groups = await _skill_groups(test_id, db)
    averaged = [n for n in area_names if any(n in row and row[n].average is not None and row[n].questions > 1 for row in area_rows.values())]
    writer.writerow(
        ["taker", "score_pct", "passed", "review_status", "started_at", "submitted_at"]
        + [f"Q{i + 1}" for i in range(len(q_order))]
        + [csv_text(a or "Total") for a in area_names]
        + [csv_text(f"{a or 'Total'} (average)") for a in averaged]
        + [csv_text(f"{k} (%)") for k in groups]
        + ["session_id"]
    )
    for s in sessions:
        by_q = {a.question_id: a for a in s.answers}
        cells: list[str | float] = []
        for qid in q_order:
            a = by_q.get(qid)
            if a is None:
                cells.append("")
            elif a.needs_review:
                cells.append("to grade")
            elif names[qid].type == "long_text" and not names[qid].points:
                cells.append(csv_text(str((a.value_json or {}).get("text") or "").strip()))   # a comment, not a grade
            elif names[qid].type == SCALE and not scale_values(names[qid]):
                # No numbers, like "Who are you to the child?": what they chose, in words
                picked = str((a.value_json or {}).get("selected") or "").lower()
                chosen: dict = next((o for o in names[qid].options_json or [] if str(o.get("id")).lower() == picked), {})
                cells.append(csv_text(plain_text(chosen.get("content_json"))))
            elif names[qid].type == SCALE:
                cells.append("" if a.auto_score is None else a.auto_score)
            else:
                cells.append(a.manual_score if a.manual_score is not None else (a.auto_score or 0))
        # An unfinished area stays empty: half of it would look like a low one
        row = area_rows[s.id]
        cells += [row[a].total if a in row and row[a].answered == row[a].questions else "" for a in area_names]
        cells += ["" if a not in row else "" if (mean := row[a].average) is None else mean for a in averaged]
        by_skill = {k.skill: k.pct for k in _skills(s, groups, names)}
        cells += ["" if (pct := by_skill.get(k)) is None else pct for k in groups]
        writer.writerow([
            csv_text(s.taker_email or "Anonymous"), s.score_pct if s.score_pct is not None else "",
            "" if s.passed is None else ("yes" if s.passed else "no"), s.review_status,
            s.started_at.strftime("%Y-%m-%d %H:%M") if s.started_at else "",
            s.submitted_at.strftime("%Y-%m-%d %H:%M") if s.submitted_at else "",
            *cells, s.id,
        ])

    return csv_file(output.getvalue(), f"results-{test.title[:30]}")


@router.get("/{session_id}", response_model=SessionDetail)
async def get_session_detail(
    session_id: str,
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    session, test = await _load_session_for(session_id, user, db)
    return await _session_detail(session, test, db)


async def _load_session_for(session_id: str, user: User, db: AsyncSession):
    result = await db.execute(
        select(Session)
        .where(Session.id == session_id)
        .options(selectinload(Session.answers), selectinload(Session.session_questions))
        .execution_options(populate_existing=True)
    )
    session = result.scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    test = (await db.execute(
        select(Test).where(Test.id == session.test_id, Test.tenant_id == user.tenant_id)
    )).scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=403, detail="Forbidden")
    return session, test


async def _session_detail(session: Session, test: Test, db: AsyncSession) -> SessionDetail:
    q_ids = [a.question_id for a in session.answers]
    q_result = await db.execute(select(Question).where(Question.id.in_(q_ids)))
    questions = {q.id: q for q in q_result.scalars().all()}

    groups = await _skill_groups(test.id, db)
    in_groups = [i for ids in groups.values() for i in ids]
    asked = {q.id: q for q in (await db.execute(select(Question).where(Question.id.in_(in_groups)))).scalars()} if in_groups else {}

    order = {sq.question_id: sq.order for sq in session.session_questions}
    answers_out = []
    for a in sorted(session.answers, key=lambda x: order.get(x.question_id, 0)):
        q = questions.get(a.question_id)
        answers_out.append(AnswerDetail(
            question_id=a.question_id,
            question_type=q.type if q else "unknown",
            prompt_json=q.prompt_json if q else {"type": "doc", "content": []},
            options_json=q.options_json if q else None,
            correct_answer=q.correct_answer if q else None,
            value=a.value_json,
            auto_score=a.auto_score,
            manual_score=a.manual_score,
            needs_review=a.needs_review,
            points=q.points if q else 1,
            reviewer_comment=a.reviewer_comment,
            reviewed_at=a.reviewed_at.isoformat() if a.reviewed_at else None,
        ))

    return SessionDetail(
        id=session.id, test_id=test.id, test_title=test.title, taker_email=session.taker_email,
        status=session.status, review_status=session.review_status,
        score_pct=session.score_pct, passed=session.passed,
        started_at=session.started_at.isoformat(),
        submitted_at=session.submitted_at.isoformat() if session.submitted_at else None,
        source=session.source,
        answers=answers_out,
        areas=_areas(session, questions),
        skills=_skills(session, groups, asked),
    )


@router.put("/{session_id}/answers/{question_id}/grade", response_model=SessionDetail)
async def grade_answer(
    session_id: str,
    question_id: str,
    body: GradeRequest,
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    """A reviewer awards points to one answer (open questions, or overriding an auto score).
    When nothing is left to grade, the attempt gets its final score and pass/fail."""
    session, test = await _load_session_for(session_id, user, db)
    if session.status != "submitted":
        raise HTTPException(status_code=400, detail="Only submitted attempts can be graded")
    answer = next((a for a in session.answers if a.question_id == question_id), None)
    if not answer:
        raise HTTPException(status_code=404, detail="Answer not found")
    q = (await db.execute(select(Question).where(Question.id == question_id))).scalar_one()
    if not is_graded(q):
        raise HTTPException(status_code=400, detail="This question has no right answer, so it isn't graded")
    if not 0 <= body.score <= q.points:
        raise HTTPException(status_code=422, detail=f"Score must be between 0 and {q.points}")

    answer.manual_score = body.score
    answer.reviewer_comment = (body.comment or "").strip() or None
    answer.needs_review = False
    answer.reviewed_at = datetime.now(timezone.utc)

    q_ids = [sq.question_id for sq in session.session_questions]
    questions = {x.id: x for x in (await db.execute(select(Question).where(Question.id.in_(q_ids)))).scalars()}
    total_up(session, test, questions, list(session.answers))
    await db.commit()
    session, test = await _load_session_for(session_id, user, db)
    return await _session_detail(session, test, db)


# ── What an instructor can do with one attempt ───────────────────────────────────

@router.post("/{session_id}/hand-in", response_model=SessionDetail)
async def hand_in_for_student(
    session_id: str,
    user: User = Depends(require_role("admin", "manager")),
    db: AsyncSession = Depends(get_db),
):
    """Finish an attempt the student left open. What they answered is graded."""
    session, test = await _load_session_for(session_id, user, db)
    if session.status not in ("active", "expired"):
        raise HTTPException(status_code=400, detail="This attempt is already finished")
    await hand_in(session, test, db)
    await db.commit()
    session, test = await _load_session_for(session_id, user, db)
    return await _session_detail(session, test, db)


@router.delete("/{session_id}", status_code=204)
async def delete_for_good(
    session_id: str,
    user: User = Depends(require_role("admin", "manager")),
    db: AsyncSession = Depends(get_db),
):
    """Erase one person's attempt: answers, name, and the photo of the sheet. There is no undo."""
    session, _ = await _load_session_for(session_id, user, db)
    if session.access_code_id and session.status != "void":
        code = await db.get(AccessCode, session.access_code_id)
        if code and code.use_count > 0:
            code.use_count -= 1
    photos = []
    for sheet in (await db.execute(select(PaperSheet).where(PaperSheet.session_id == session_id))).scalars().all():
        if sheet.image_path:
            photos.append(sheet.image_path)
        if sheet.master_id:         # a photocopy exists only because of its photo
            await db.delete(sheet)
            continue
        sheet.session_id = sheet.reading_json = sheet.image_path = sheet.photo_hash = sheet.scanned_at = None
        sheet.state = "printed"
        if sheet.blank_name:
            sheet.name = sheet.student_id = None
    await db.flush()
    for table in (Answer, SessionQuestion):
        await db.execute(delete(table).where(table.session_id == session_id))
    await db.execute(delete(Session).where(Session.id == session_id))
    await db.commit()
    for path in photos:
        try:
            (Path(settings.media_root) / path).unlink(missing_ok=True)
        except OSError:
            logging.getLogger(__name__).exception("The answers were deleted, but not the photo %s", path)


@router.post("/{session_id}/set-aside", status_code=204)
async def set_aside(
    session_id: str,
    user: User = Depends(require_role("admin", "manager")),
    db: AsyncSession = Depends(get_db),
):
    """Take an attempt out of the results, so the student can start again. Nothing
    is deleted: bring-back undoes it."""
    session, _ = await _load_session_for(session_id, user, db)
    session.status = "void"
    if session.access_code_id:
        code = await db.get(AccessCode, session.access_code_id)
        if code and code.use_count > 0:
            code.use_count -= 1
    await db.commit()


@router.post("/{session_id}/bring-back", status_code=204)
async def bring_back(
    session_id: str,
    user: User = Depends(require_role("admin", "manager")),
    db: AsyncSession = Depends(get_db),
):
    session, _ = await _load_session_for(session_id, user, db)
    if session.status != "void":
        raise HTTPException(status_code=400, detail="This attempt isn't set aside")
    session.status = "submitted" if session.submitted_at else "active"
    if session.access_code_id:
        code = await db.get(AccessCode, session.access_code_id)
        if code:
            code.use_count += 1
    await db.commit()
