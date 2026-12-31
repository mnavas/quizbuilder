"""Questions without a right answer: surveys, course feedback, questionnaires."""
import csv
import io

import pytest

from tests.test_paper import draw, photograph
from tests.test_grading_fixes import API, answer, auth, make, mc, start, submit

pytestmark = pytest.mark.asyncio


def scale(area="", options=("Never", "Sometimes", "Always"), values=None, **k):
    key = {"area": area, **({"values": values} if values else {})}
    return {"type": "scale", "prompt": f"About {area}", "options": list(options), "correct_answer": key, **k}


REVERSED = {"A": 2, "B": 1, "C": 0}


async def results(client, token, t):
    rows = (await client.get(f"{API}/results?test_id={t['id']}", headers=auth(token))).json()
    return [(await client.get(f"{API}/results/{r['id']}", headers=auth(token))).json() for r in rows]


async def test_no_answer_is_wrong_and_areas_add_up(client, admin_token):
    t = await make(client, admin_token, [scale("Calm"), scale("Calm", values=REVERSED), scale("Focus")], show_correct_answers="at_end")
    s = await start(client, t)
    for i, x in enumerate("CCB"):
        await answer(client, s, i, {"selected": x})
    r = await submit(client, s)
    assert r["score_pct"] is None and r["passed"] is None
    # The person who answers never sees how it counts
    assert all(a["correct_answer"] is None and a["auto_score"] is None and a["is_correct"] is None for a in r["answers"])
    assert "values" not in str(s["questions"]) and "Calm" not in str([q["options_json"] for q in s["questions"]])
    d = (await results(client, admin_token, t))[0]
    assert [(a["area"], a["total"], a["max"], a["answered"]) for a in d["areas"]] == [("Calm", 2, 4, 2), ("Focus", 1, 2, 1)]


async def test_mixed_with_graded_questions_only_those_make_the_score(client, admin_token):
    t = await make(client, admin_token, [mc(), scale("Mood", points=5)])
    s = await start(client, t)
    await answer(client, s, 0, {"selected": "A"})
    assert (await submit(client, s))["score_pct"] == 100
    stats = (await client.get(f"{API}/results/questions?test_id={t['id']}", headers=auth(admin_token))).json()
    assert [q["question_type"] for q in stats] == ["multiple_choice"]


async def test_summary_counts_people_and_leaves_out_unfinished_areas(client, admin_token):
    t = await make(client, admin_token, [scale("Trust"), scale("Trust")])
    for picks in ("CC", "AB", "C"):
        s = await start(client, t, who=picks)
        for i, x in enumerate(picks):
            await answer(client, s, i, {"selected": x})
        await submit(client, s)
    r = (await client.get(f"{API}/results/scales?test_id={t['id']}", headers=auth(admin_token))).json()
    assert r["people"] == 3 and r["areas"] == [{"area": "Trust", "mean": 1.5, "min": 0, "max": 2, "people": 3, "by_question": True}]
    assert [o["count"] for o in r["questions"][0]["options"]] == [1, 0, 2] and r["questions"][0]["mean"] == 1.33
    raw = (await client.get(f"{API}/results/export/csv?test_id={t['id']}", headers=auth(admin_token))).content.decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(raw), delimiter=";" if ";" in raw.splitlines()[0] else ","))
    assert [(x["Q1"], x["Q2"], x["Trust"], x["Trust (average)"]) for x in rows] == [("2", "2", "4", "2.0"), ("0", "1", "1", "0.5"), ("2", "", "", "2.0")]


async def test_an_answer_without_a_number_never_counts(client, admin_token):
    """ "I can't tell" is an answer, not a zero, and doesn't drop the person from the area."""
    levels = {"options": ("Poor", "Good", "I can't tell"), "values": {"A": 1, "B": 5}}
    t = await make(client, admin_token, [scale("Help", **levels), scale("Help", **levels)])
    for picks in ("BB", "BC", "CC"):
        s = await start(client, t, who=picks)
        for i, x in enumerate(picks):
            await answer(client, s, i, {"selected": x})
        await submit(client, s)
    r = (await client.get(f"{API}/results/scales?test_id={t['id']}", headers=auth(admin_token))).json()
    assert r["areas"] == [{"area": "Help", "mean": 5, "min": 1, "max": 5, "people": 2, "by_question": True}]
    assert [(o["value"], o["count"]) for o in r["questions"][1]["options"]] == [(1, 0), (5, 1), (None, 2)]


async def test_questions_with_different_ranges_still_add_up(client, admin_token):
    t = await make(client, admin_token, [scale("Mix"), scale("Mix", options=("No", "Yes"))])
    for picks in ("CB", "C"):
        s = await start(client, t, who=picks)
        for i, x in enumerate(picks):
            await answer(client, s, i, {"selected": x})
        await submit(client, s)
    r = (await client.get(f"{API}/results/scales?test_id={t['id']}", headers=auth(admin_token))).json()
    assert r["areas"] == [{"area": "Mix", "mean": 3, "min": 0, "max": 3, "people": 1, "by_question": False}]


async def test_comments_are_written_in_the_spreadsheet(client, admin_token):
    t = await make(client, admin_token, [scale("Trust"), {"type": "long_text", "prompt": "Why?", "points": 0}])
    for text in ("More light, please", "=1+1"):
        s = await start(client, t, who=text[:4])
        await answer(client, s, 1, {"text": text})
        await submit(client, s)
    raw = (await client.get(f"{API}/results/export/csv?test_id={t['id']}", headers=auth(admin_token))).content.decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(raw), delimiter=";" if ";" in raw.splitlines()[0] else ","))
    assert [x["Q2"] for x in rows] == ["More light, please", "'=1+1"]


async def test_a_comment_worth_nothing_waits_for_nobody(client, admin_token):
    ask = {"type": "long_text", "prompt": "What would you change?", "points": 0}
    t = await make(client, admin_token, [scale("Trust"), ask, mc()], show_correct_answers="at_end")
    s = await start(client, t)
    await answer(client, s, 1, {"text": " More light. "})
    await answer(client, s, 2, {"selected": "A"})
    r = await submit(client, s)
    assert r["score_pct"] == 100 and not any(a["needs_review"] for a in r["answers"])
    assert next(a for a in r["answers"] if a["type"] == "long_text")["is_correct"] is None
    r = (await client.get(f"{API}/results/scales?test_id={t['id']}", headers=auth(admin_token))).json()
    assert r["comments"][0]["texts"] == ["More light."]


async def test_changing_a_value_corrects_the_totals(client, admin_token):
    t = await make(client, admin_token, [scale("Trust")])
    s = await start(client, t)
    await answer(client, s, 0, {"selected": "C"})
    await submit(client, s)
    q = s["questions"][0]
    r = await client.put(f"{API}/questions/{q['id']}", headers=auth(admin_token), json={
        "type": "scale", "prompt": "x", "options": [{"id": x, "text": x} for x in "ABC"],
        "correct_answer": {"area": "Trust", "values": {"A": 1, "B": 2, "C": 3}}})
    assert r.status_code == 200
    assert (await results(client, admin_token, t))[0]["areas"][0]["total"] == 3
    d = (await results(client, admin_token, t))[0]
    g = await client.put(f"{API}/results/{d['id']}/answers/{q['id']}/grade", headers=auth(admin_token), json={"score": 1})
    assert g.status_code == 400


async def test_on_paper_the_options_keep_their_order(client, admin_token):
    t = await make(client, admin_token, [scale("Trust") for _ in range(6)])
    r = await client.post(f"{API}/paper/tests/{t['id']}/print", headers=auth(admin_token), json={"copies": 4, "versions": 4})
    assert r.status_code == 201, r.text
    b = (await client.get(f"{API}/paper/batches/{r.json()['batch_id']}", headers=auth(admin_token))).json()
    assert all(i["o"] == ["A", "B", "C"] for v in b["versions"].values() for i in v)


async def test_shuffling_answers_leaves_scales_alone_and_the_app_skips_them(client, admin_token):
    t = await make(client, admin_token, [scale("Trust", options=tuple("vwxyz")), mc()], randomize_options=True)
    for i in range(6):
        s = await start(client, t, who=str(i))
        q = next(q for q in s["questions"] if q["type"] == "scale")
        assert [o["id"] for o in q["options_json"]] == list("ABCDE")
    e = (await client.get(f"{API}/tests/{t['id']}/export", headers=auth(admin_token))).json()
    copy = (await client.post(f"{API}/tests/import", headers=auth(admin_token), json=e)).json()
    again = (await client.get(f"{API}/tests/{copy['id']}/export", headers=auth(admin_token))).json()
    assert again["test"]["blocks"][0]["questions"][0]["correct_answer"] == {"area": "Trust", "values": {"a": 0, "b": 1, "c": 2, "d": 3, "e": 4}}


async def test_a_photo_of_an_opinion_sheet_adds_up(client, admin_token, tmp_path, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "media_root", str(tmp_path))
    h = auth(admin_token)
    five = tuple("vwxyz")
    t = await make(client, admin_token, [scale("Calm", five), scale("Calm", five, dict(zip("ABCDE", (4, 3, 2, 1, 0)))), scale("Focus", five)])
    p = (await client.post(f"{API}/paper/tests/{t['id']}/print", headers=h, json={"copies": 1})).json()
    b = (await client.get(f"{API}/paper/batches/{p['batch_id']}", headers=h)).json()
    img = photograph(draw(b["sheets"][0]["code"], [5, 5, 5], {0: [3], 1: [0], 2: [2]}), seed=1)
    r = await client.post(f"{API}/paper/scan", headers=h, files={"file": ("a.jpg", img)})
    assert r.status_code == 200, r.text
    assert (r.json()["state"], r.json()["score_pct"], r.json()["to_grade"]) == ("graded", None, 0)
    d = (await results(client, admin_token, t))[0]
    assert [(a["area"], a["total"]) for a in d["areas"]] == [("Calm", 7), ("Focus", 2)]
