"""
A test on paper: print it (several versions, one sheet per student) and grade it
from photos.

    POST /paper/tests/{id}/print     make the sheets of a class (or loose ones)
    GET  /paper/batches/{id}         everything the print page draws
    GET  /paper/tests/{id}/sheets    who has been graded, who is missing
    POST /paper/tests/{id}/pass      a pass for the phone that takes the photos
    POST /paper/scan                 one photo → one graded sheet
    PUT  /paper/sheets/{code}        a person settles the doubtful marks
    GET  /paper/sheets/{code}/photo  the straightened photo

The phone uses a pass (12 hours, this test only), so the teacher's password is never
typed on it.
"""

import random
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import cv2
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials
import jwt
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app import omr
from app.auth import ALGORITHM, bearer_scheme, create_token, require_role
from app.config import settings
from app.db import get_db
from app.grading import hand_in
from app.models.core import (
    Answer, PaperSheet, Question, SchoolClass, Session, SessionQuestion, Student, Test, TestBlock,
    TestBlockQuestion, User,
)
from app.routers.classes import class_students, get_class

router = APIRouter()
staff = require_role("admin", "manager")

CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
BUBBLE_TYPES = {"multiple_choice", "multiple_select", "true_false", "scale"}
WRITTEN_TYPES = {"short_text", "long_text"}
# "All of the above" stops making sense when the answers are shuffled
FIXED_ORDER = re.compile(
    r"\b(all|none|both|neither) (of )?(the )?(above|these|them)|\b(todas|todos|ninguna|ninguno|ambas|ambos)\b"
    r"|\b(las|los) (dos|tres) anteriores\b|\b[a-e] (and|y|e) [a-e]\b", re.I)
MAX_PHOTO = 20 * 1024 * 1024


class PrintIn(BaseModel):
    class_id: str | None = None
    copies: int = Field(1, ge=1, le=200)       # loose sheets, when there is no class
    versions: int = Field(1, ge=1, le=4)
    shuffle_options: bool = True


class SheetRow(BaseModel):
    code: str
    name: str | None
    class_id: str | None
    class_name: str | None
    version: str
    batch_id: str
    state: str                    # printed | to_check | graded
    session_id: str | None
    score_pct: int | None
    review_status: str | None
    scanned_at: str | None
    created_at: str


class Mark(BaseModel):
    n: int                        # printed number
    letters: list[str]            # what can be marked
    marks: list[int]              # what was read or decided
    state: str                    # ok | blank | check
    multi: bool
    x: float                      # where the row is on the straightened photo, in mm
    y: float


class SheetOut(BaseModel):
    code: str
    name: str | None
    version: str
    state: str
    already: bool = False         # it had been graded before: nothing was changed
    marks: list[Mark]
    score_pct: int | None = None
    to_grade: int = 0             # written answers waiting for the teacher
    session_id: str | None = None
    test_title: str = ""


class SettleIn(BaseModel):
    marks: dict[int, list[int]]   # printed number → bubbles
    name: str | None = None


# ── Who may scan ──────────────────────────────────────────────────────────────

class Scanner(BaseModel):
    tenant_id: str
    user_id: str
    test_id: str | None           # a pass opens one test only


async def scanner(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> Scanner:
    try:
        payload = jwt.decode(credentials.credentials, settings.secret_key, algorithms=[ALGORITHM])
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")
    if payload.get("type") not in ("access", "scan"):
        raise HTTPException(status_code=401, detail="Invalid token")
    user = (await db.execute(select(User).where(User.id == payload.get("sub"), User.is_active))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if user.role not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    return Scanner(tenant_id=user.tenant_id, user_id=user.id, test_id=payload.get("test") if payload["type"] == "scan" else None)


async def _load_test(test_id: str, tenant_id: str, db: AsyncSession) -> Test:
    test = (await db.execute(
        select(Test).where(Test.id == test_id, Test.tenant_id == tenant_id, Test.deleted_at.is_(None))
        .options(selectinload(Test.blocks).selectinload(TestBlock.block_questions).selectinload(TestBlockQuestion.question))
    )).scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")
    return test


# ── Printing ──────────────────────────────────────────────────────────────────

def _text(node) -> str:
    if isinstance(node, dict):
        return node.get("text", "") + " ".join(_text(c) for c in node.get("content") or [])
    return ""


def _option_ids(q: Question) -> list[str]:
    if q.type == "true_false":
        return ["true", "false"]
    if q.type in BUBBLE_TYPES and isinstance(q.options_json, list) and len(q.options_json) <= omr.MAX_OPTIONS:
        return [str(o["id"]) for o in q.options_json]
    return []


def _items(test: Test, version: int, seed: str, shuffle_options: bool) -> list[dict]:
    """The questions in the order one version is printed. Version A is the test as
    written. The others shuffle inside each section, except where a text or a sound
    belongs with the questions after it."""
    rng = random.Random(f"{seed}:{version}")
    items, n = [], 0
    for block in sorted(test.blocks, key=lambda b: b.order):
        qs = [bq.question for bq in sorted(block.block_questions, key=lambda x: x.order)]
        if version and not any(q.type not in BUBBLE_TYPES | WRITTEN_TYPES for q in qs):
            rng.shuffle(qs)
        for q in qs:
            ids = _option_ids(q)
            if (version and shuffle_options and ids and q.type not in ("true_false", "scale")
                    and not any(FIXED_ORDER.search(_text(o.get("content_json"))) for o in q.options_json or [])):
                rng.shuffle(ids)
            if q.type in BUBBLE_TYPES | WRITTEN_TYPES:
                n += 1
            items.append({"q": q.id, "n": n if q.type in BUBBLE_TYPES | WRITTEN_TYPES else 0, "type": q.type, "o": ids})
    return items


async def _new_code(db: AsyncSession, taken: set[str]) -> str:
    while True:
        code = "".join(secrets.choice(CODE_CHARS) for _ in range(7))
        if code not in taken and not (await db.execute(select(PaperSheet.id).where(PaperSheet.code == code))).first():
            taken.add(code)
            return code


@router.post("/tests/{test_id}/print", status_code=201)
async def print_sheets(test_id: str, body: PrintIn, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    test = await _load_test(test_id, user.tenant_id, db)
    batch = str(uuid.uuid4())
    versions = [_items(test, v, batch, body.shuffle_options) for v in range(body.versions)]
    bubbles = sum(1 for i in versions[0] if i["o"])
    if not any(i["n"] for i in versions[0]):
        raise HTTPException(status_code=400, detail="Add a question first")
    if bubbles > omr.MAX_ITEMS:
        raise HTTPException(status_code=400, detail=f"A sheet holds up to {omr.MAX_ITEMS} questions with bubbles. This test has {bubbles}.")
    people: list[Student | None] = [None] * body.copies
    if body.class_id:
        await get_class(body.class_id, user.tenant_id, db)
        people = list(await class_students(body.class_id, db))
        if not people:
            raise HTTPException(status_code=400, detail="This group has nobody in it yet")
    taken: set[str] = set()
    for i, s in enumerate(people):
        v = i % body.versions
        db.add(PaperSheet(
            code=await _new_code(db, taken), tenant_id=user.tenant_id, test_id=test.id, batch_id=batch,
            class_id=body.class_id, student_id=s.id if s else None, name=s.name if s else None,
            version="ABCD"[v], items_json=versions[v], created_by=user.id,
        ))
    await db.commit()
    return {"batch_id": batch, "sheets": len(people)}


@router.get("/batches/{batch_id}")
async def read_batch(batch_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    """What the print page needs: the questions of each version, the sheets, and
    where to draw every bubble."""
    sheets = (await db.execute(
        select(PaperSheet).where(PaperSheet.batch_id == batch_id, PaperSheet.tenant_id == user.tenant_id)
        .order_by(PaperSheet.created_at, PaperSheet.code)
    )).scalars().all()
    if not sheets:
        raise HTTPException(status_code=404, detail="Not found")
    test = await _load_test(sheets[0].test_id, user.tenant_id, db)
    order = {s.id: i for i, s in enumerate(await class_students(sheets[0].class_id, db))} if sheets[0].class_id else {}
    sheets = sorted(sheets, key=lambda s: (order.get(s.student_id or "", 10_000), s.version))
    school_class = await db.get(SchoolClass, sheets[0].class_id) if sheets[0].class_id else None
    versions: dict[str, list] = {}
    for s in sheets:
        versions.setdefault(s.version, s.items_json)
    q_ids = {i["q"] for v in versions.values() for i in v}
    questions = {q.id: q for q in (await db.execute(select(Question).where(Question.id.in_(q_ids)))).scalars()}
    context = {bq.question_id: b for b in test.blocks for bq in b.block_questions}
    return {
        "title": test.title, "description": test.description, "test_id": test.id,
        "class_name": school_class.name if school_class else None,
        "layout": omr.sheet_layout(sum(1 for i in sheets[0].items_json if i["o"])),
        "versions": versions,
        "questions": {q.id: {"type": q.type, "prompt_json": q.prompt_json, "options_json": q.options_json,
                             "correct_answer": q.correct_answer, "points": q.points} for q in questions.values()},
        "blocks": {qid: {"id": b.id, "title": b.title, "context_json": b.context_json} for qid, b in context.items()},
        "sheets": [{"code": s.code, "name": s.name, "version": s.version} for s in sheets],
    }


@router.get("/tests/{test_id}/sheets", response_model=list[SheetRow])
async def list_sheets(test_id: str, who: Scanner = Depends(scanner), db: AsyncSession = Depends(get_db)):
    if who.test_id not in (None, test_id):
        raise HTTPException(status_code=403, detail="This pass is for another test")
    rows = (await db.execute(
        select(PaperSheet, Session, SchoolClass.name)
        .outerjoin(Session, Session.id == PaperSheet.session_id)
        .outerjoin(SchoolClass, SchoolClass.id == PaperSheet.class_id)
        .where(PaperSheet.test_id == test_id, PaperSheet.tenant_id == who.tenant_id)
        .order_by(PaperSheet.created_at.desc(), PaperSheet.name, PaperSheet.code)
    )).all()
    return [SheetRow(
        code=p.code, name=p.name, class_id=p.class_id, class_name=cn, version=p.version, batch_id=p.batch_id,
        state=p.state, session_id=p.session_id, score_pct=s.score_pct if s else None,
        review_status=s.review_status if s else None,
        scanned_at=p.scanned_at.isoformat() if p.scanned_at else None, created_at=p.created_at.isoformat(),
    ) for p, s, cn in rows]


@router.post("/tests/{test_id}/pass")
async def scan_pass(test_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    test = await _load_test(test_id, user.tenant_id, db)
    return {"token": create_token({"sub": user.id, "test": test.id, "type": "scan"}, timedelta(hours=12)), "hours": 12}


@router.delete("/batches/{batch_id}", status_code=204)
async def delete_batch(batch_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    """Throw away sheets that were never used (printed by mistake). Read ones stay."""
    rows = (await db.execute(select(PaperSheet).where(
        PaperSheet.batch_id == batch_id, PaperSheet.tenant_id == user.tenant_id))).scalars().all()
    if any(r.state != "printed" for r in rows):
        raise HTTPException(status_code=409, detail="Some of these sheets have been read already")
    for r in rows:
        await db.delete(r)
    await db.commit()


# ── Reading ───────────────────────────────────────────────────────────────────

def _read(data: bytes) -> tuple[omr.Photo, str | None]:
    photo = omr.open_photo(data)
    return photo, omr.read_code(photo)


async def _sheet(code: str, who: Scanner, db: AsyncSession, lock: bool = False) -> PaperSheet:
    stmt = select(PaperSheet).where(PaperSheet.code == code.strip().upper(), PaperSheet.tenant_id == who.tenant_id)
    sheet = (await db.execute(stmt.with_for_update() if lock else stmt)).scalar_one_or_none()
    if not sheet:
        raise HTTPException(status_code=404, detail={"code": "unknown_sheet", "message": "This sheet isn't from this QuizBuilder."})
    if who.test_id and sheet.test_id != who.test_id:
        raise HTTPException(status_code=409, detail={"code": "other_test", "message": "This sheet belongs to another test."})
    return sheet


def _bubble_items(sheet: PaperSheet) -> list[dict]:
    return [i for i in sheet.items_json if i["o"]]


async def _out(sheet: PaperSheet, db: AsyncSession, already: bool = False) -> SheetOut:
    session = None
    waiting = 0
    if sheet.session_id:
        session = await db.get(Session, sheet.session_id, populate_existing=True)
        waiting = len((await db.execute(select(Answer.id).where(
            Answer.session_id == sheet.session_id, Answer.needs_review.is_(True)))).all())
    test = await db.get(Test, sheet.test_id)
    readings = sheet.reading_json or []
    places = omr.sheet_layout(len(readings))["items"]
    return SheetOut(
        code=sheet.code, name=sheet.name, version=sheet.version, state=sheet.state, already=already,
        marks=[Mark(n=i["n"], letters=list("ABCDE"[:len(i["o"])]), marks=r["marks"], state=r["state"],
                    multi=i["type"] == "multiple_select", x=at["x"], y=at["y"])
               for i, r, at in zip(_bubble_items(sheet), readings, places)],
        score_pct=session.score_pct if session else None, to_grade=waiting,
        session_id=sheet.session_id, test_title=test.title if test else "",
    )


async def _grade(sheet: PaperSheet, db: AsyncSession) -> None:
    """Turn the settled marks into an attempt, like one handed in on a screen."""
    test = (await db.execute(select(Test).where(Test.id == sheet.test_id))).scalar_one()
    now = datetime.now(timezone.utc)
    if sheet.session_id is None:
        s = Session(test_id=test.id, taker_email=sheet.name or f"#{sheet.code}", student_id=sheet.student_id,
                    source="paper", status="active", started_at=now)
        db.add(s)
        await db.flush()
        sheet.session_id = s.id
        db.add_all([SessionQuestion(session_id=s.id, question_id=i["q"], order=k) for k, i in enumerate(sheet.items_json)])
        await db.flush()
    session = (await db.execute(
        select(Session).where(Session.id == sheet.session_id)
        .options(selectinload(Session.session_questions), selectinload(Session.answers))
        .execution_options(populate_existing=True)
    )).scalar_one()
    session.taker_email = sheet.name or f"#{sheet.code}"
    by_q = {a.question_id: a for a in session.answers}
    for item, r in zip(_bubble_items(sheet), sheet.reading_json or []):
        ids = [item["o"][m] for m in r["marks"]]
        value: dict | None = None
        if item["type"] == "multiple_select":
            value = {"selected": ids} if ids else None
        elif len(ids) == 1:
            value = {"selected": ids[0]}
        # Two bubbles where only one is allowed: kept as marked, worth nothing
        elif ids:
            value = {"selected": ids, "double": True}
        a = by_q.get(item["q"])
        if a is None:
            a = Answer(session_id=session.id, question_id=item["q"])
            session.answers.append(a)
        a.value_json = value
    await hand_in(session, test, db, at=session.submitted_at or now)
    sheet.state = "graded"


@router.post("/scan", response_model=SheetOut)
async def scan(
    file: UploadFile = File(...),
    code: str | None = Form(None),        # typed by hand when the QR can't be read
    again: bool = Form(False),            # replace the reading of a sheet already graded
    who: Scanner = Depends(scanner),
    db: AsyncSession = Depends(get_db),
):
    data = await file.read(MAX_PHOTO + 1)
    if len(data) > MAX_PHOTO:
        raise HTTPException(status_code=413, detail={"code": "too_big", "message": "This photo is larger than 20 MB."})
    try:
        photo, seen = await run_in_threadpool(_read, data)
        seen = seen or (code or "").strip().upper()
        if not seen:
            raise omr.SheetError("no_code", "The square code on the sheet can't be read. Type the letters printed under it.")
        sheet = await _sheet(seen, who, db, lock=True)
        if sheet.state == "graded" and not again:
            return await _out(sheet, db, already=True)
        items = _bubble_items(sheet)
        readings, flat = await run_in_threadpool(
            omr.read_sheet, photo, [len(i["o"]) for i in items], [i["type"] == "multiple_select" for i in items])
    except omr.SheetError as e:
        raise HTTPException(status_code=422, detail={"code": e.code, "message": str(e)})

    sheet.reading_json = readings
    sheet.scanned_at = datetime.now(timezone.utc)
    rel = f"{sheet.tenant_id}/sheets/{sheet.id}.jpg"
    path = Path(settings.media_root) / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(cv2.imencode(".jpg", flat, [cv2.IMWRITE_JPEG_QUALITY, 80])[1].tobytes())
    sheet.image_path = rel
    if any(r["state"] == "check" for r in readings):
        sheet.state = "to_check"
    else:
        await _grade(sheet, db)
    await db.commit()
    return await _out(sheet, db)


@router.get("/sheets/{code}", response_model=SheetOut)
async def read_one(code: str, who: Scanner = Depends(scanner), db: AsyncSession = Depends(get_db)):
    return await _out(await _sheet(code, who, db), db)


@router.put("/sheets/{code}", response_model=SheetOut)
async def settle(code: str, body: SettleIn, who: Scanner = Depends(scanner), db: AsyncSession = Depends(get_db)):
    """A person has looked: these are the marks. Grades the sheet."""
    sheet = await _sheet(code, who, db, lock=True)
    if not sheet.reading_json:
        raise HTTPException(status_code=400, detail="Take a photo of this sheet first")
    items, readings = _bubble_items(sheet), [dict(r) for r in sheet.reading_json]
    for item, r in zip(items, readings):
        if item["n"] in body.marks:
            marks = sorted(set(body.marks[item["n"]]))
            if any(not 0 <= m < len(item["o"]) for m in marks):
                raise HTTPException(status_code=422, detail="There is no such bubble")
            r.update(marks=marks, state="ok" if marks else "blank", by="person")
        elif r["state"] == "check":
            raise HTTPException(status_code=422, detail=f"Question {item['n']} still needs checking")
    sheet.reading_json = readings
    if body.name is not None and not sheet.student_id:
        sheet.name = " ".join(body.name.split())[:255] or None
    await _grade(sheet, db)
    await db.commit()
    return await _out(sheet, db)


@router.get("/sheets/{code}/photo")
async def sheet_photo(code: str, who: Scanner = Depends(scanner), db: AsyncSession = Depends(get_db)):
    sheet = await _sheet(code, who, db)
    path = Path(settings.media_root) / sheet.image_path if sheet.image_path else None
    if not path or not path.exists():
        raise HTTPException(status_code=404, detail="No photo yet")
    return FileResponse(str(path), media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})
