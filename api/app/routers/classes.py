"""Class lists and the grade book."""

import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_role
from app.db import get_db
from app.grading import finish_overdue
from app.models.core import SchoolClass, Session, Student, Test, User
from app.routers.results import csv_file, csv_text

router = APIRouter()
staff = require_role("admin", "manager")


class ClassIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    grade_max: int = Field(10, ge=1, le=1000)


class NamesIn(BaseModel):
    names: str                     # one per line, as copied from a list or a spreadsheet


class StudentIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)


class StudentOut(BaseModel):
    id: str
    name: str


class ClassOut(BaseModel):
    id: str
    name: str
    grade_max: int
    student_count: int


class ClassDetail(ClassOut):
    students: list[StudentOut]


class GradeCell(BaseModel):
    session_id: str
    score_pct: int | None          # None: waiting for the teacher to grade
    source: str


class GradeTest(BaseModel):
    id: str
    title: str


class GradeBook(BaseModel):
    tests: list[GradeTest]
    grades: dict[str, dict[str, GradeCell]]   # student id → test id → grade


async def get_class(class_id: str, tenant_id: str, db: AsyncSession) -> SchoolClass:
    c = (await db.execute(select(SchoolClass).where(
        SchoolClass.id == class_id, SchoolClass.tenant_id == tenant_id, SchoolClass.deleted_at.is_(None)
    ))).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Class not found")
    return c


async def class_students(class_id: str, db: AsyncSession) -> list[Student]:
    return list((await db.execute(
        select(Student).where(Student.class_id == class_id, Student.deleted_at.is_(None))
        .order_by(Student.position, Student.created_at)
    )).scalars())


async def _detail(c: SchoolClass, db: AsyncSession) -> ClassDetail:
    students = await class_students(c.id, db)
    return ClassDetail(id=c.id, name=c.name, grade_max=c.grade_max, student_count=len(students),
                       students=[StudentOut(id=s.id, name=s.name) for s in students])


@router.get("", response_model=list[ClassOut])
async def list_classes(user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(
        select(SchoolClass, func.count(Student.id))
        .outerjoin(Student, (Student.class_id == SchoolClass.id) & Student.deleted_at.is_(None))
        .where(SchoolClass.tenant_id == user.tenant_id, SchoolClass.deleted_at.is_(None))
        .group_by(SchoolClass.id).order_by(SchoolClass.name)
    )).all()
    return [ClassOut(id=c.id, name=c.name, grade_max=c.grade_max, student_count=n) for c, n in rows]


@router.post("", response_model=ClassDetail, status_code=status.HTTP_201_CREATED)
async def create_class(body: ClassIn, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    c = SchoolClass(tenant_id=user.tenant_id, name=body.name.strip(), grade_max=body.grade_max)
    db.add(c)
    await db.commit()
    return await _detail(c, db)


@router.get("/{class_id}", response_model=ClassDetail)
async def read_class(class_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    return await _detail(await get_class(class_id, user.tenant_id, db), db)


@router.put("/{class_id}", response_model=ClassDetail)
async def update_class(class_id: str, body: ClassIn, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    c = await get_class(class_id, user.tenant_id, db)
    c.name, c.grade_max = body.name.strip(), body.grade_max
    await db.commit()
    return await _detail(c, db)


@router.delete("/{class_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_class(class_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    """Hidden, not erased: the tests keep their results, and restore undoes it."""
    (await get_class(class_id, user.tenant_id, db)).deleted_at = datetime.now(timezone.utc)
    await db.commit()


@router.post("/{class_id}/restore", response_model=ClassDetail)
async def restore_class(class_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    c = (await db.execute(select(SchoolClass).where(
        SchoolClass.id == class_id, SchoolClass.tenant_id == user.tenant_id))).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Class not found")
    c.deleted_at = None
    await db.commit()
    return await _detail(c, db)


@router.post("/{class_id}/students", response_model=ClassDetail, status_code=status.HTTP_201_CREATED)
async def add_students(class_id: str, body: NamesIn, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    """Add the pasted names, one per line. Names already on the list are left alone,
    so pasting the whole list again only adds the new ones."""
    c = await get_class(class_id, user.tenant_id, db)
    current = await class_students(class_id, db)
    seen = {s.name.casefold() for s in current}
    at = max((s.position for s in current), default=-1) + 1
    names = []
    for line in body.names.replace("\r", "\n").split("\n"):
        # "1. Ana", "12) Ana" or a spreadsheet's "1<tab>Ana<tab>Pérez"
        parts = [p.strip() for p in line.split("\t") if p.strip()]
        if len(parts) > 1 and parts[0].rstrip(".)").isdigit():
            parts = parts[1:]
        name = " ".join(" ".join(parts).split())
        head, _, rest = name.partition(" ")
        if rest and head.rstrip(".)-").isdigit():
            name = rest
        name = name[:255]
        if name and name.casefold() not in seen:
            seen.add(name.casefold())
            names.append(name)
    if len(current) + len(names) > 500:
        raise HTTPException(status_code=400, detail="A class can have up to 500 students")
    db.add_all([Student(class_id=class_id, name=n, position=at + i) for i, n in enumerate(names)])
    await db.commit()
    return await _detail(c, db)


async def _student(class_id: str, student_id: str, tenant_id: str, db: AsyncSession) -> Student:
    await get_class(class_id, tenant_id, db)
    s = (await db.execute(select(Student).where(Student.id == student_id, Student.class_id == class_id))).scalar_one_or_none()
    if not s:
        raise HTTPException(status_code=404, detail="Student not found")
    return s


@router.put("/{class_id}/students/{student_id}", response_model=StudentOut)
async def rename_student(class_id: str, student_id: str, body: StudentIn,
                         user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    s = await _student(class_id, student_id, user.tenant_id, db)
    s.name = " ".join(body.name.split())
    for x in (await db.execute(select(Session).where(Session.student_id == s.id))).scalars():
        x.taker_email = s.name       # results show the corrected name too
    await db.commit()
    return StudentOut(id=s.id, name=s.name)


@router.delete("/{class_id}/students/{student_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_student(class_id: str, student_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    (await _student(class_id, student_id, user.tenant_id, db)).deleted_at = datetime.now(timezone.utc)
    await db.commit()


@router.post("/{class_id}/students/{student_id}/restore", response_model=StudentOut)
async def restore_student(class_id: str, student_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    s = await _student(class_id, student_id, user.tenant_id, db)
    s.deleted_at = None
    await db.commit()
    return StudentOut(id=s.id, name=s.name)


async def _grade_book(c: SchoolClass, db: AsyncSession) -> tuple[list[Student], GradeBook]:
    students = await class_students(c.id, db)
    ids = [s.id for s in students]
    stmt = (select(Session, Test).join(Test, Test.id == Session.test_id)
            .where(Session.student_id.in_(ids), Test.deleted_at.is_(None)).order_by(Test.created_at, Session.submitted_at))
    test_ids = list({t.id for _, t in (await db.execute(stmt)).all()})
    await finish_overdue(test_ids, db)
    tests: dict[str, GradeTest] = {}
    grades: dict[str, dict[str, GradeCell]] = {}
    for s, t in (await db.execute(stmt.where(Session.status == "submitted"))).all():
        if s.student_id is None:
            continue
        tests.setdefault(t.id, GradeTest(id=t.id, title=t.title))
        row = grades.setdefault(s.student_id, {})
        old = row.get(t.id)
        # Several attempts: the best one counts. One still to grade is shown until it has a score.
        if old is None or (s.score_pct or -1) > (old.score_pct or -1):
            row[t.id] = GradeCell(session_id=s.id, score_pct=s.score_pct, source=s.source)
    return students, GradeBook(tests=list(tests.values()), grades=grades)


@router.get("/{class_id}/grades", response_model=GradeBook)
async def grade_book(class_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    return (await _grade_book(await get_class(class_id, user.tenant_id, db), db))[1]


def grade_of(pct: int, grade_max: int) -> float:
    return round(pct * grade_max / 100, 2)


@router.get("/{class_id}/grades.csv")
async def grade_book_csv(class_id: str, user: User = Depends(staff), db: AsyncSession = Depends(get_db)):
    c = await get_class(class_id, user.tenant_id, db)
    students, book = await _grade_book(c, db)
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["No.", c.name.replace("\n", " ")] + [csv_text(t.title) for t in book.tests])
    for i, s in enumerate(students):
        row = book.grades.get(s.id, {})
        cells: list[str | float] = []
        for t in book.tests:
            g = row.get(t.id)
            cells.append("" if g is None else "?" if g.score_pct is None else grade_of(g.score_pct, c.grade_max))
        w.writerow([i + 1, csv_text(s.name), *cells])
    return csv_file(out.getvalue(), c.name)
