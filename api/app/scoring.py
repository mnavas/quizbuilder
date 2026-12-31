"""
Scoring engine — one function per question type.
Returns (score: int | None, needs_review: bool).
score=None means the answer requires manual review.
"""

import unicodedata

from app.models.core import Question

# Shown to the student, never answered: worth nothing, and not part of the total.
INFO_TYPES = {"passage", "divider", "audio_prompt", "video_prompt"}

# "How often do you…?", "How well does she…?": no answer is wrong. The value of the chosen
# option is added up by area (see areas_of) and never turns into a percentage.
SCALE = "scale"
NO_GRADE = INFO_TYPES | {SCALE}


def is_graded(question: Question) -> bool:
    """An essay worth 0 points is a comment: "What would you change?" waits for nobody."""
    return question.type not in NO_GRADE and question.points > 0


def scale_values(question: Question) -> dict[str, int]:
    key = question.correct_answer if isinstance(question.correct_answer, dict) else {}
    return key.get("values") or {}


def scale_area(question: Question) -> str:
    key = question.correct_answer if isinstance(question.correct_answer, dict) else {}
    return key.get("area") or ""


def areas_of(questions: list[Question], chosen: dict[str, int | None]) -> list[dict]:
    """Totals of one attempt, by area, in the order the areas first appear.
    `answered` tells a low total from an unfinished one."""
    out: dict[str, dict] = {}
    for q in questions:
        values = list(scale_values(q).values())
        if q.type != SCALE or not values:
            continue
        a = out.setdefault(scale_area(q), {"area": scale_area(q), "total": 0, "min": 0, "max": 0, "answered": 0, "questions": 0, "ranges": set()})
        a["min"] += min(values)
        a["max"] += max(values)
        a["questions"] += 1
        a["ranges"].add((min(values), max(values)))
        if chosen.get(q.id) is not None:
            a["total"] += chosen[q.id]
            a["answered"] += 1
    for a in out.values():
        # When every question goes from 1 to 5, "3.8 out of 5" says more than "11.3 out of 15",
        # and it's fair to who left one out or chose an answer without a number ("I can't tell").
        ranges = a.pop("ranges")
        same = len(ranges) == 1
        a["low"], a["high"] = next(iter(ranges)) if same else (None, None)
        a["average"] = round(a["total"] / a["answered"], 2) if same and a["answered"] else None
    return list(out.values())


def skills_of(sections: list[tuple[str | None, list[Question]]]) -> dict[str, list[str]]:
    """What gets a score of its own in a test with right answers: skill -> its question ids.
    The tags when they group the questions, else the titles of the sections. A group of one
    question says nothing about a skill, and more than 12 groups is a list of topics."""
    tags: dict[str, list[str]] = {}
    titles: dict[str, list[str]] = {}
    for title, questions in sections:
        for q in questions:
            if not is_graded(q):
                continue
            for tag in dict.fromkeys(str(t).strip() for t in q.tags or []):
                if tag:
                    tags.setdefault(tag, []).append(q.id)
            if (title or "").strip():
                titles.setdefault((title or "").strip(), []).append(q.id)
    for groups in (tags, titles):
        groups = {name: ids for name, ids in groups.items() if len(ids) > 1}
        if 2 <= len(groups) <= 12:
            return groups
    return {}


def _plain(text: str, ignore_accents: bool) -> str:
    """How short answers are compared: no capitals, no double spaces, no final full stop."""
    text = unicodedata.normalize("NFC", " ".join(str(text).split())).rstrip(".").strip().casefold()
    if ignore_accents:
        text = "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c))
    return text


def score_answer(question: Question, value: dict | None, multiple_select_scoring: str = "all_or_nothing") -> tuple[int | None, bool]:
    """
    value is the raw answer stored in Answer.value_json.
    Returns (auto_score, needs_review).
    """
    qtype = question.type

    if qtype in INFO_TYPES:
        # Informational — no answer expected
        return 0, False

    if qtype == "short_text":
        # Auto-score when a correct text answer is set (e.g. spelling bee)
        correct = question.correct_answer
        if isinstance(correct, dict) and "text" in correct:
            # {"text": "Quito", "also": ["San Francisco de Quito"], "ignore_accents": true}
            loose = bool(correct.get("ignore_accents"))
            given = _plain((value or {}).get("text") or "", loose)
            accepted = {_plain(t, loose) for t in [correct["text"], *(correct.get("also") or [])] if t}
            return (question.points if given and given in accepted else 0), False
        return None, True  # no correct answer → manual review

    if qtype in ("long_text", "file_upload"):
        return None, is_graded(question)

    if qtype == SCALE:
        return scale_values(question).get(_one((value or {}).get("selected")) or ""), False

    if value is None:
        return 0, False

    if qtype == "multiple_choice":
        return _score_multiple_choice(question, value)

    if qtype == "multiple_select":
        return _score_multiple_select(question, value, multiple_select_scoring)

    if qtype == "true_false":
        return _score_true_false(question, value)

    # Unknown type — flag for review
    return None, True


def _one(answer: object) -> str | None:
    """A single choice as plain text, however it was sent: "b", ["b"] or {"value": "b"}."""
    if isinstance(answer, dict):
        answer = answer.get("value")
    if isinstance(answer, list):
        answer = answer[0] if len(answer) == 1 else None
    return None if answer is None else str(answer).strip().lower()


def _score_multiple_choice(question: Question, value: dict) -> tuple[int, bool]:
    """Award full points when the selected option id matches the correct id (case-insensitive)."""
    selected, correct = _one(value.get("selected")), _one(question.correct_answer)
    if selected is not None and selected == correct:
        return question.points, False
    return 0, False


def _score_multiple_select(question: Question, value: dict, scoring: str = "all_or_nothing") -> tuple[int, bool]:
    """
    Score a multiple_select question.

    scoring="all_or_nothing": full points only when selection exactly matches correct set.
    scoring="partial": each right box earns points/total_correct and each wrong box takes
                       the same away, never below 0 (floored to an integer). Without the
                       penalty, ticking every box earned full marks.

    correct_answer may be stored as:
      {"values": [...]}  — dict form (created by the editor)
      ["A", "C"]         — bare JSON array (import format)
      "A,C"              — comma-separated string (simplified import format)
    """
    selected_raw = value.get("selected", [])
    correct_raw = question.correct_answer
    if isinstance(correct_raw, dict):  # legacy {"values": [...]} envelope
        correct_list = correct_raw.get("values", [])
    elif isinstance(correct_raw, list):
        correct_list = correct_raw
    elif isinstance(correct_raw, str) and correct_raw.strip():
        correct_list = [v.strip() for v in correct_raw.split(",") if v.strip()]
    else:
        correct_list = []

    # Compare option ids case-insensitively
    selected = {str(s).strip().lower() for s in selected_raw}
    correct = {str(c).strip().lower() for c in correct_list}

    if selected == correct:
        return question.points, False

    if scoring == "partial" and correct:
        net = max(0, len(selected & correct) - len(selected - correct))
        earned = net * question.points // len(correct)
        return earned, False

    return 0, False


def _tf_word(question: Question, raw) -> str:
    """Normalise a true/false value to "true" / "false".

    Takers always send "true"/"false", but older questions stored option ids
    ("A"/"B") as the correct answer. Resolve an option id through its option
    text so both spellings compare equal."""
    v = str(raw or "").strip().lower()
    if v in ("true", "false"):
        return v
    for opt in question.options_json if isinstance(question.options_json, list) else []:
        if str(opt.get("id", "")).lower() == v:
            text = ""
            try:
                text = opt["content_json"]["content"][0]["content"][0]["text"]
            except (KeyError, IndexError, TypeError):
                pass
            t = text.strip().lower()
            if t in ("true", "false"):
                return t
    return {"a": "true", "b": "false", "t": "true", "f": "false"}.get(v, v)


def _score_true_false(question: Question, value: dict) -> tuple[int, bool]:
    """Case-insensitive string comparison of selected vs correct value."""
    selected = _tf_word(question, _one(value.get("selected")) or "")
    correct = _tf_word(question, _one(question.correct_answer) or "")
    if selected and selected == correct:
        return question.points, False
    return 0, False
