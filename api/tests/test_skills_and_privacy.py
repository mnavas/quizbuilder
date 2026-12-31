"""A score for each skill, erasing somebody's answers, and what a page without a password may show."""
import csv
import io
from pathlib import Path

import pytest

from app.config import settings
from tests.test_grading_fixes import API, answer, auth, make, mc, start, submit
from tests.test_paper import draw, photograph
from tests.test_scales import scale

pytestmark = pytest.mark.asyncio


async def sections(client, token, blocks, **s) -> dict:
    r = await client.post(f"{API}/tests/import", headers=auth(token), json={"test": {
        "title": "Skills", "blocks": [{"title": t, "questions": q} for t, q in blocks], **s}})
    assert r.status_code == 201, r.text
    return (await client.post(f"{API}/tests/{r.json()['id']}/publish", headers=auth(token))).json()


async def take(client, t, picks, who="Ana") -> str:
    s = await start(client, t, who=who)
    for i, x in enumerate(picks):
        if x != "-":
            await answer(client, s, i, {"selected": x})
    await submit(client, s)
    return s["id"]


async def test_two_people_with_the_same_grade_and_different_skills(client, admin_token):
    t = await sections(client, admin_token, [("Words", [mc(), mc()]), ("Numbers", [mc(), mc(points=3)])])
    ana, leo = await take(client, t, "BBAA"), await take(client, t, "AA-A", who="Leo")
    detail = [(await client.get(f"{API}/results/{i}", headers=auth(admin_token))).json()["skills"] for i in (ana, leo)]
    assert [(k["skill"], k["earned"], k["points"], k["pct"]) for k in detail[0]] == [("Words", 0, 2, 0), ("Numbers", 4, 4, 100)]
    assert [k["pct"] for k in detail[1]] == [100, 75]      # the one left blank counts as wrong
    mean = (await client.get(f"{API}/results/skills?test_id={t['id']}", headers=auth(admin_token))).json()
    assert mean == [{"skill": "Words", "pct": 50, "people": 2, "questions": 2}, {"skill": "Numbers", "pct": 88, "people": 2, "questions": 2}]
    raw = (await client.get(f"{API}/results/export/csv?test_id={t['id']}", headers=auth(admin_token))).content.decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(raw), delimiter=";" if ";" in raw.splitlines()[0] else ","))
    assert [(x["Words (%)"], x["Numbers (%)"]) for x in rows] == [("0", "100"), ("100", "75")]


async def test_tags_win_over_sections_and_single_questions_are_not_a_skill(client, admin_token):
    by_tag = [mc(tags=["Logic"]), mc(tags=["Memory"]), mc(tags=["Logic"]), mc(tags=["Memory", "rare"])]
    t = await sections(client, admin_token, [("Part 1", by_tag[:2]), ("Part 2", by_tag[2:])])
    i = await take(client, t, "ABAB")
    d = (await client.get(f"{API}/results/{i}", headers=auth(admin_token))).json()
    assert [(k["skill"], k["pct"]) for k in d["skills"]] == [("Logic", 100), ("Memory", 0)]
    t = await sections(client, admin_token, [(f"Question {n}", [mc()]) for n in range(4)])
    i = await take(client, t, "AAAA")
    assert (await client.get(f"{API}/results/{i}", headers=auth(admin_token))).json()["skills"] == []


async def test_a_skill_waits_until_it_is_graded(client, admin_token):
    t = await sections(client, admin_token, [("Write", [mc(), {"type": "long_text", "prompt": "Why?", "points": 2}]), ("Read", [mc(), mc()])])
    s = await start(client, t)
    await answer(client, s, 1, {"text": "Because."})
    await submit(client, s)
    d = (await client.get(f"{API}/results/{s['id']}", headers=auth(admin_token))).json()
    assert [k["pct"] for k in d["skills"]] == [None, 0]


async def test_a_question_that_does_not_count_says_what_they_chose(client, admin_token):
    q = {"type": "scale", "prompt": "Who?", "options": ["Mother", "Tutor"], "correct_answer": {"area": "", "values": {}}}
    t = await make(client, admin_token, [q, scale("Calm")])
    await take(client, t, "BC")
    r = (await client.get(f"{API}/results/scales?test_id={t['id']}", headers=auth(admin_token))).json()
    assert [a["area"] for a in r["areas"]] == ["Calm"] and r["questions"][0]["mean"] is None
    assert [o["count"] for o in r["questions"][0]["options"]] == [0, 1]
    raw = (await client.get(f"{API}/results/export/csv?test_id={t['id']}", headers=auth(admin_token))).content.decode("utf-8-sig")
    assert "Tutor" in raw.splitlines()[1]


async def test_deleting_an_attempt_leaves_nothing(client, admin_token):
    t = await make(client, admin_token, [mc()], access="code")
    code = (await client.post(f"{API}/tests/{t['id']}/access-codes", headers=auth(admin_token), json={"count": 1, "max_uses": 1})).json()[0]
    s = await start(client, t, access_code=code["code"])
    await answer(client, s, 0, {"selected": "A"})
    await submit(client, s)
    assert (await client.delete(f"{API}/results/{s['id']}")).status_code in (401, 403)
    assert (await client.delete(f"{API}/results/{s['id']}", headers=auth(admin_token))).status_code == 204
    assert (await client.get(f"{API}/results/{s['id']}", headers=auth(admin_token))).status_code == 404
    assert (await client.get(f"{API}/sessions/{s['id']}/result")).status_code == 404
    assert (await client.get(f"{API}/results?test_id={t['id']}", headers=auth(admin_token))).json() == []
    assert (await client.delete(f"{API}/results/{s['id']}", headers=auth(admin_token))).status_code == 404
    await start(client, t, access_code=code["code"])      # the code works again


async def test_deleting_a_paper_attempt_deletes_its_photo(client, admin_token):
    t = await make(client, admin_token, [mc() for _ in range(5)])
    h = auth(admin_token)
    p = (await client.post(f"{API}/paper/tests/{t['id']}/print", headers=h, json={"copies": 1})).json()
    b = (await client.get(f"{API}/paper/batches/{p['batch_id']}", headers=h)).json()
    sheet = b["sheets"][0]
    n = [len(i["o"]) for i in b["versions"][sheet["version"]] if i["o"]]
    r = await client.post(f"{API}/paper/scan", headers=h, files={"file": ("a.jpg", photograph(draw(sheet["code"], n, {i: [0] for i in range(5)}), seed=1))})
    assert r.status_code == 200, r.text
    r = await client.put(f"{API}/paper/sheets/{sheet['code']}", headers=h, json={"marks": {}, "name": "LT-07"})
    assert r.status_code == 200 and r.json()["name"] == "LT-07", r.text
    row = (await client.get(f"{API}/results?test_id={t['id']}", headers=auth(admin_token))).json()[0]
    before = {p for p in Path(settings.media_root).rglob("*") if p.is_file()}
    assert (await client.delete(f"{API}/results/{row['id']}", headers=auth(admin_token))).status_code == 204
    assert len(before - {p for p in Path(settings.media_root).rglob("*") if p.is_file()}) == 1
    out = (await client.get(f"{API}/paper/sheets/{sheet['code']}", headers=auth(admin_token))).json()
    assert out["state"] == "printed" and not out["name"]


async def test_the_page_without_a_password_sends_only_what_it_shows(client, admin_token):
    private = await make(client, admin_token, [mc()], show_score="never")
    open_ = await make(client, admin_token, [mc()], show_correct_answers="at_end")
    a, b = await take(client, private, "A"), await take(client, open_, "A")
    r = (await client.get(f"{API}/sessions/{a}/result")).json()
    assert r["status"] == "submitted" and r["answers"][0]["value"] is None and r["answers"][0]["prompt_json"] is None
    assert (await client.get(f"{API}/sessions/{b}/result")).json()["answers"][0]["value"] == {"selected": "A"}
    await client.post(f"{API}/results/{a}/set-aside", headers=auth(admin_token))
    assert (await client.get(f"{API}/sessions/{a}/result")).status_code == 404
    await client.delete(f"{API}/tests/{open_['id']}", headers=auth(admin_token))
    assert (await client.get(f"{API}/sessions/{b}/result")).status_code == 404
    await client.post(f"{API}/tests/{open_['id']}/restore", headers=auth(admin_token))
    assert (await client.get(f"{API}/sessions/{b}/result")).status_code == 200
