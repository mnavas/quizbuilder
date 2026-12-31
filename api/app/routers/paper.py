"""
A test on paper: print it (several versions, one sheet per student) and grade it
from photos.

    GET/PUT /paper/tests/{id}/top    what goes at the top of the page
    POST /paper/tests/{id}/print     make the sheets of a class (or loose ones)
    GET  /paper/batches/{id}         everything the print page draws
    GET  /paper/tests/{id}/sheets    who has been graded, who is missing
    POST /paper/tests/{id}/pass      a pass for the phone that takes the photos
    POST /paper/scan                 one photo → one graded sheet
    PUT  /paper/sheets/{code}        a person settles the doubtful marks
    DELETE /paper/sheets/{code}      a photocopy that was photographed twice
    GET  /paper/sheets/{code}/photo  the straightened photo

Sheets are printed one per person, or one per version to photocopy. A photocopied
sheet has the same code as its brothers, so each photo counts as one more person.

The phone uses a pass (12 hours, this test only), so the instructor's password is never
typed on it.
"""

import hashlib
import random
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated

import cv2
import numpy as np
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials
import jwt
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app import omr
from app.auth import ALGORITHM, bearer_scheme, create_token, require_role
from app.config import settings
from app.db import get_db
from app.grading import hand_in
from app.models.core import (
    Answer, MediaFile, PaperSheet, Question, SchoolClass, Session, SessionQuestion, Student, Test, TestBlock,
    TestBlockQuestion, User,
)
from app.options import can_shuffle
from app.routers.classes import class_students, get_class

router = APIRouter()
staff = require_role("admin", "manager")

CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
BUBBLE_TYPES = {"multiple_choice", "multiple_select", "true_false", "scale"}
WRITTEN_TYPES = {"short_text", "long_text"}
MAX_PHOTO = 20 * 1024 * 1024


class PrintIn(BaseModel):
    class_id: str | None = None
    copies: int = Field(1, ge=1, le=200)       # sheets with a blank name
    blank_names: bool = False                  # for a class, but people write their own name
    versions: int = Field(1, ge=1, le=5)
    shuffle_options: bool = True
    look_alike: bool = False                   # same questions, only the answers move; no version on the page
    photocopy: bool = False                    # one page of each version, to photocopy; look_alike comes with it


class TopField(BaseModel):
    label: str = Field(max_length=40)
    value: str = Field("", max_length=80)      # empty: a line to write on


class PaperTop(BaseModel):
    """What goes at the top of a printed test. All of it is optional."""
    image: uuid.UUID | None = None             # a picture from /media
    lines: list[Annotated[str, Field(max_length=120)]] = Field([], max_length=3)
    fields: list[TopField] = Field([], max_length=6)
    note: str = Field("", max_length=400)
    name: str | None = Field(None, max_length=30)   # what the name is called; None: "Name"; "": nobody writes one


class SheetRow(BaseModel):
    code: str
    name: str | None
    class_id: str | None
    class_name: str | None
    version: str
    batch_id: str
    master: bool                  # a page to photocopy: nobody's sheet
    number: int | None            # for a photocopy: which photo it was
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


class Person(BaseModel):
    id: str
    name: str


class SheetOut(BaseModel):
    code: str
    name: str | None
    version: str
    state: str
    already: bool = False         # it had been graded before: nothing was changed
    marks: list[Mark]
    score_pct: int | None = None
    to_grade: int = 0             # written answers waiting for the instructor
    session_id: str | None = None
    test_title: str = ""
    blank_name: bool = False      # the name was written by hand: someone has to say whose it is
    student_id: str | None = None
    number: int | None = None     # for a photocopy: which photo it was
    twin: str | None = None       # looks like the same paper as this other photo
    people: list[Person] = []     # who it can be: the group, minus those who have a sheet


class SettleIn(BaseModel):
    marks: dict[int, list[int]]   # printed number → bubbles
    name: str | None = None
    student_id: str | None = None # for a sheet with a blank name, printed for a group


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
            if version and shuffle_options and len(ids) > 1 and can_shuffle(q):
                rng.shuffle(ids)
            if q.type in BUBBLE_TYPES | WRITTEN_TYPES:
                n += 1
            items.append({"q": q.id, "n": n if q.type in BUBBLE_TYPES | WRITTEN_TYPES else 0, "type": q.type, "o": ids})
    return items


def _right(q: Question) -> set[str]:
    ca = q.correct_answer
    return {str(x).lower() for x in (ca if isinstance(ca, list) else [] if ca is None else [ca])}


def _look_alike(test: Test, count: int) -> list[list[dict]]:
    """Versions with the same questions in the same places, where only the answers
    move. The right letter of a question is different in every version for as long as
    there are letters left, so a copied letter is a wrong one."""
    rng = random.SystemRandom()
    versions = [_items(test, 0, "", False) for _ in range(count)]
    questions = {bq.question_id: bq.question for b in test.blocks for bq in b.block_questions}
    for row in zip(*versions):
        q, ids = questions[row[0]["q"]], row[0]["o"]
        if len(ids) < 2 or not can_shuffle(q):
            continue
        right = _right(q)
        used: dict[tuple, int] = {}
        for item in row:
            # The least used place for the right answers, among some orders at random
            tries = [rng.sample(ids, len(ids)) for _ in range(60)]
            places = [tuple(i for i, x in enumerate(t) if x.lower() in right) for t in tries]
            best = min(range(len(tries)), key=lambda k: used.get(places[k], 0))
            used[places[best]] = used.get(places[best], 0) + 1
            item["o"] = tries[best]
    return versions


def _deal(people: int, versions: int) -> list[int]:
    """Which version each sheet of the pile is: in rounds, so there are as many of
    each and two together are never the same, but not in a round anybody can count."""
    out: list[int] = []
    while len(out) < people:
        turn = random.SystemRandom().sample(range(versions), versions)
        if out and versions > 1 and turn[0] == out[-1]:
            turn.append(turn.pop(0))
        out += turn
    return out[:people]


async def _new_code(db: AsyncSession, taken: set[str]) -> str:
    while True:
        code = "".join(secrets.choice(CODE_CHARS) for _ in range(7))
        if code not in taken and not (await db.execute(select(PaperSheet.id).where(PaperSheet.code == code))).first():
            taken.add(code)
            return code


@router.get("/tests/{test_id}/top", response_model=PaperTop)
async def read_top(test_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    """What this test prints at the top. If nobody has chosen it yet, the header and the
    fields of the last test printed: without their values (an old date would be wrong), its
    instructions, or its lack of a name."""
    test = await _load_test(test_id, user.tenant_id, db)
    if test.paper_json is not None:
        return test.paper_json
    last = (await db.execute(
        select(PaperSheet.print_json).where(PaperSheet.tenant_id == user.tenant_id, PaperSheet.print_json.is_not(None))
        .order_by(PaperSheet.created_at.desc()).limit(1))).scalar_one_or_none() or {}
    return {"image": last.get("image"), "lines": last.get("lines") or [], "name": last.get("name") or None,
            "fields": [{"label": f["label"]} for f in last.get("fields") or []]}


@router.put("/tests/{test_id}/top", response_model=PaperTop)
async def save_top(test_id: str, body: PaperTop, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    test = await _load_test(test_id, user.tenant_id, db)
    if body.image and not (await db.execute(select(MediaFile.id).where(
            MediaFile.id == str(body.image), MediaFile.tenant_id == user.tenant_id, MediaFile.mime_type.startswith("image/")))).first():
        raise HTTPException(status_code=422, detail="This picture isn't here any more")
    top = body.model_dump(mode="json")
    top["fields"] = [f for f in top["fields"] if f["label"].strip()]
    test.paper_json = top
    await db.commit()
    return top


@router.post("/tests/{test_id}/print", status_code=201)
async def print_sheets(test_id: str, body: PrintIn, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    test = await _load_test(test_id, user.tenant_id, db)
    batch = str(uuid.uuid4())
    look_alike = body.photocopy or (body.look_alike and body.versions > 1)
    versions = (_look_alike(test, body.versions) if look_alike and body.versions > 1
                else [_items(test, v, batch, body.shuffle_options) for v in range(body.versions)])
    bubbles = sum(1 for i in versions[0] if i["o"])
    if not any(i["n"] for i in versions[0]):
        raise HTTPException(status_code=400, detail="Add a question first")
    if bubbles > omr.MAX_ITEMS:
        raise HTTPException(status_code=400, detail=f"A sheet holds up to {omr.MAX_ITEMS} questions with bubbles. This test has {bubbles}.")
    people: list[Student | None] = [None] * body.copies
    if body.class_id:
        await get_class(body.class_id, user.tenant_id, db)
        students = await class_students(body.class_id, db)
        if not students:
            raise HTTPException(status_code=400, detail="This group has nobody in it yet")
        if not body.blank_names and not body.photocopy:
            # A sheet without a name isn't tied to anybody, only counted
            people = [None] * len(students) if _nameless(test.paper_json) else list(students)
    if body.photocopy:
        people = [None] * body.versions
    taken: set[str] = set()
    deal = _deal(len(people), body.versions) if look_alike and not body.photocopy else [i % body.versions for i in range(len(people))]
    for i, (s, v) in enumerate(zip(people, deal)):
        db.add(PaperSheet(
            code=await _new_code(db, taken), tenant_id=user.tenant_id, test_id=test.id, batch_id=batch,
            class_id=body.class_id, student_id=s.id if s else None, name=s.name if s else None,
            version="ABCDE"[v], items_json=versions[v], print_json=test.paper_json, created_by=user.id,
            look_alike=look_alike, blank_name=s is None, position=i, master=body.photocopy,
        ))
    await db.commit()
    return {"batch_id": batch, "sheets": len(people)}


@router.get("/batches/{batch_id}")
async def read_batch(batch_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    """What the print page needs: the questions of each version, the sheets, and
    where to draw every bubble."""
    sheets = (await db.execute(
        select(PaperSheet).where(PaperSheet.batch_id == batch_id, PaperSheet.tenant_id == user.tenant_id, PaperSheet.master_id.is_(None))
        .order_by(PaperSheet.created_at, PaperSheet.code)
    )).scalars().all()
    if not sheets:
        raise HTTPException(status_code=404, detail="Not found")
    test = await _load_test(sheets[0].test_id, user.tenant_id, db)
    order = {s.id: i for i, s in enumerate(await class_students(sheets[0].class_id, db))} if sheets[0].class_id else {}
    sheets = sorted(sheets, key=lambda s: (order.get(s.student_id or "", 10_000) if not s.blank_name else 0, s.position, s.version))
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
        "top": sheets[0].print_json,
        "look_alike": sheets[0].look_alike, "photocopy": sheets[0].master,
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
        .order_by(PaperSheet.created_at.desc(), PaperSheet.master_id.is_(None), PaperSheet.name, PaperSheet.position, PaperSheet.code)
    )).all()
    return [SheetRow(
        code=p.code, name=p.name, class_id=p.class_id, class_name=cn, version=p.version, batch_id=p.batch_id,
        master=p.master, number=_number(p),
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


def _nameless(top: dict | None) -> bool:
    """Printed without a place for the name: nobody is asked whose sheet it is."""
    return (top or {}).get("name") == ""


def _number(sheet: PaperSheet) -> int | None:
    return sheet.position if sheet.master_id else None


def _label(sheet: PaperSheet) -> str:
    return sheet.name or f"#{_number(sheet) or sheet.code}"


async def _out(sheet: PaperSheet, db: AsyncSession, already: bool = False, twin: str | None = None) -> SheetOut:
    session = None
    waiting = 0
    if sheet.session_id:
        session = await db.get(Session, sheet.session_id, populate_existing=True)
        waiting = len((await db.execute(select(Answer.id).where(
            Answer.session_id == sheet.session_id, Answer.needs_review.is_(True)))).all())
    test = await db.get(Test, sheet.test_id)
    people: list[Person] = []
    nameless = _nameless(sheet.print_json)
    if sheet.blank_name and sheet.class_id and not nameless:
        taken = set((await db.execute(select(PaperSheet.student_id).where(
            PaperSheet.batch_id == sheet.batch_id, PaperSheet.id != sheet.id, PaperSheet.student_id.is_not(None)))).scalars())
        people = [Person(id=s.id, name=s.name) for s in await class_students(sheet.class_id, db) if s.id not in taken]
    readings = sheet.reading_json or []
    places = omr.sheet_layout(len(readings))["items"]
    return SheetOut(
        code=sheet.code, name=sheet.name, version=sheet.version, state=sheet.state, already=already,
        marks=[Mark(n=i["n"], letters=list("ABCDE"[:len(i["o"])]), marks=r["marks"], state=r["state"],
                    multi=i["type"] == "multiple_select", x=at["x"], y=at["y"])
               for i, r, at in zip(_bubble_items(sheet), readings, places)],
        score_pct=session.score_pct if session else None, to_grade=waiting,
        session_id=sheet.session_id, test_title=test.title if test else "",
        blank_name=sheet.blank_name and not nameless, student_id=sheet.student_id, people=people,
        number=_number(sheet), twin=twin,
    )


async def _copy_of(master: PaperSheet, photo_hash: str, who: Scanner, db: AsyncSession) -> tuple[PaperSheet, bool]:
    """A row for the photocopy in this photo, and whether it is new. All the versions share
    the count (locked meanwhile): "No. 12" is one sheet, whatever its version."""
    await db.execute(select(PaperSheet.id).where(PaperSheet.batch_id == master.batch_id, PaperSheet.master)
                     .order_by(PaperSheet.id).with_for_update())
    # The same file sent again: the Wi-Fi dropped before the answer came back
    old = (await db.execute(select(PaperSheet).where(
        PaperSheet.master_id == master.id, PaperSheet.photo_hash == photo_hash))).scalars().first()
    if old:
        return old, False
    last = (await db.execute(select(func.max(PaperSheet.position)).where(
        PaperSheet.batch_id == master.batch_id, PaperSheet.master_id.is_not(None)))).scalar() or 0
    sheet = PaperSheet(
        id=str(uuid.uuid4()), code=await _new_code(db, set()), tenant_id=master.tenant_id, test_id=master.test_id,
        batch_id=master.batch_id, class_id=master.class_id, version=master.version, items_json=master.items_json,
        print_json=master.print_json,
        look_alike=True, blank_name=True, position=last + 1, master_id=master.id, photo_hash=photo_hash,
        state="printed", created_by=who.user_id, created_at=master.created_at,
    )
    db.add(sheet)
    return sheet, True


def _looks_like(flat: np.ndarray, paths: list[Path], left: float) -> int | None:
    for i, p in enumerate(paths):
        other = cv2.imread(str(p))
        if other is not None and other.shape == flat.shape and omr.same_page(flat, other, left):
            return i
    return None


async def _twin(sheet: PaperSheet, flat: np.ndarray, db: AsyncSession) -> str | None:
    """Another photo with the same marks and the same handwriting: probably the same
    paper, photographed twice. The person holding it decides."""
    if _nameless(sheet.print_json):
        return None               # no handwriting to compare: equal answers can be two people
    marks = [r["marks"] for r in sheet.reading_json or []]
    rows = (await db.execute(select(PaperSheet).where(
        PaperSheet.master_id == sheet.master_id, PaperSheet.id != sheet.id, PaperSheet.image_path.is_not(None)))).scalars()
    same = [o for o in rows if [r["marks"] for r in o.reading_json or []] == marks]
    at = await run_in_threadpool(_looks_like, flat, [Path(settings.media_root) / str(o.image_path) for o in same],
                                 omr.name_left((sheet.print_json or {}).get("name")))
    return None if at is None else _label(same[at])


async def _grade(sheet: PaperSheet, db: AsyncSession) -> None:
    """Turn the settled marks into an attempt, like one handed in on a screen."""
    test = (await db.execute(select(Test).where(Test.id == sheet.test_id))).scalar_one()
    now = datetime.now(timezone.utc)
    if sheet.session_id is None:
        s = Session(test_id=test.id, taker_email=_label(sheet), student_id=sheet.student_id,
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
    session.taker_email = _label(sheet)
    session.student_id = sheet.student_id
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
        sheet = await _sheet(seen, who, db)
        if not sheet.master:
            sheet = await _sheet(seen, who, db, lock=True)
        if sheet.state == "graded" and not again:
            return await _out(sheet, db, already=True)
        items = _bubble_items(sheet)
        readings, flat = await run_in_threadpool(
            omr.read_sheet, photo, [len(i["o"]) for i in items], [i["type"] == "multiple_select" for i in items])
    except omr.SheetError as e:
        raise HTTPException(status_code=422, detail={"code": e.code, "message": str(e)})

    if sheet.master:
        sheet, new = await _copy_of(sheet, hashlib.sha256(data).hexdigest(), who, db)
        if not new:
            return await _out(sheet, db, already=True)
    sheet.reading_json = readings
    sheet.scanned_at = datetime.now(timezone.utc)
    rel = f"{sheet.tenant_id}/sheets/{sheet.id}.jpg"
    path = Path(settings.media_root) / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(cv2.imencode(".jpg", flat, [cv2.IMWRITE_JPEG_QUALITY, 80])[1].tobytes())
    sheet.image_path = rel
    twin = await _twin(sheet, flat, db) if sheet.master_id else None
    if any(r["state"] == "check" for r in readings):
        sheet.state = "to_check"
    else:
        await _grade(sheet, db)
    await db.commit()
    return await _out(sheet, db, twin=twin)


@router.delete("/sheets/{code}", status_code=204)
async def remove_copy(code: str, who: Scanner = Depends(scanner), db: AsyncSession = Depends(get_db)):
    """Forget one photo of a photocopy, with its grade: the paper was photographed twice."""
    sheet = await _sheet(code, who, db, lock=True)
    if not sheet.master_id:
        raise HTTPException(status_code=409, detail="Only a photocopy can be removed")
    session_id, image = sheet.session_id, sheet.image_path
    await db.delete(sheet)
    await db.flush()
    if session_id:
        for table in (Answer, SessionQuestion):
            await db.execute(delete(table).where(table.session_id == session_id))
        await db.execute(delete(Session).where(Session.id == session_id))
    await db.commit()
    if image:
        (Path(settings.media_root) / image).unlink(missing_ok=True)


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
    if _nameless(sheet.print_json):
        pass                      # printed without a name: it stays that way
    elif body.student_id and sheet.blank_name and body.student_id != sheet.student_id:
        person = next((p for p in (await _out(sheet, db)).people if p.id == body.student_id), None)
        if not person:
            raise HTTPException(status_code=409, detail="This person already has another sheet")
        sheet.student_id, sheet.name = person.id, person.name
    elif body.name is not None and not sheet.student_id:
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
