"""0.5.0: every one of these gave a wrong grade, or gave the answers away, in 0.4.0."""
import asyncio
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import update

from app.models.core import Session

pytestmark = pytest.mark.asyncio
API = "/api/v1"


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def mc(correct="A", points=1, **k):
    return {"type": "multiple_choice", "prompt": "¿Capital?", "options": ["uno", "dos", "tres"],
            "correct_answer": correct, "points": points, **k}


async def make(client: AsyncClient, token: str, questions: list, **settings) -> dict:
    r = await client.post(f"{API}/tests/import", headers=auth(token),
                          json={"test": {"title": "Prueba", "blocks": [{"title": "", "questions": questions}], **settings}})
    assert r.status_code == 201, r.text
    return (await client.post(f"{API}/tests/{r.json()['id']}/publish", headers=auth(token))).json()


async def start(client, test, who="Ana", **body) -> dict:
    r = await client.post(f"{API}/sessions/take/{test['link_token']}", json={"taker_email": who, **body})
    assert r.status_code == 201, r.text
    return r.json()


async def answer(client, s, i, value):
    return await client.put(f"{API}/sessions/{s['id']}/answers/{s['questions'][i]['id']}", json={"value": value})


async def submit(client, s) -> dict:
    r = await client.post(f"{API}/sessions/{s['id']}/submit")
    assert r.status_code == 200, r.text
    return r.json()


async def test_a_reading_passage_is_not_a_failed_question(client, admin_token):
    t = await make(client, admin_token, [{"type": "passage", "prompt": "Lee"}, mc()])
    s = await start(client, t)
    await answer(client, s, 1, {"selected": "A"})
    assert (await submit(client, s))["score_pct"] == 100


async def test_a_checked_answer_is_locked(client, admin_token):
    t = await make(client, admin_token, [mc()], show_correct_answers="per_question")
    s = await start(client, t)
    url = f"{API}/sessions/{s['id']}/check/{s['questions'][0]['id']}"
    first = (await client.post(url, json={"value": {"selected": "C"}})).json()
    assert first["is_correct"] is False and first["correct_answer"] == "A"
    assert (await answer(client, s, 0, {"selected": "A"})).status_code == 409
    assert (await client.post(url, json={"value": {"selected": "A"}})).json()["is_correct"] is False
    assert (await client.get(f"{API}/sessions/{s['id']}/resume")).json()["checked"] == [s["questions"][0]["id"]]
    assert (await submit(client, s))["score_pct"] == 0


async def test_ticking_every_box_earns_nothing_extra(client, admin_token):
    q = {"type": "multiple_select", "prompt": "?", "options": ["1", "2", "3", "4"], "correct_answer": ["1", "2"], "points": 4}
    t = await make(client, admin_token, [q], multiple_select_scoring="partial")
    for ticks, pct in [("ABCD", 0), ("AB", 100), ("A", 50), ("ABC", 50), ("CD", 0)]:
        s = await start(client, t, who=ticks)
        await answer(client, s, 0, {"selected": list(ticks)})
        assert (await submit(client, s))["score_pct"] == pct, ticks


async def test_students_cannot_run_a_live_game(client, admin_token):
    email = f"{uuid.uuid4().hex[:8]}@test.com"
    await client.post(f"{API}/users", headers=auth(admin_token), json={"email": email, "password": "student123", "role": "candidate"})
    student = (await client.post(f"{API}/auth/login", json={"email": email, "password": "student123"})).json()["access_token"]
    t = await make(client, admin_token, [mc()], access="registered")
    assert (await client.post(f"{API}/live/games", headers=auth(student), json={"test_id": t["id"]})).status_code == 403
    g = (await client.post(f"{API}/live/games", headers=auth(admin_token), json={"test_id": t["id"]})).json()
    assert (await client.post(f"{API}/live/games/{g['game_id']}/next", headers=auth(student))).status_code == 403
    # Signing in to take a test: the instructor sees who it was
    r = await client.post(f"{API}/sessions/take/{t['link_token']}", json={}, headers=auth(student))
    await submit(client, r.json())
    rows = (await client.get(f"{API}/results?test_id={t['id']}", headers=auth(admin_token))).json()
    assert rows[0]["taker_email"] == email


async def test_a_student_never_learns_the_test_id(client, admin_token):
    t = await make(client, admin_token, [mc()], practice_enabled=True)
    assert t["id"] not in (await client.post(f"{API}/sessions/take/{t['link_token']}", json={})).text


async def test_correcting_the_key_corrects_the_grades(client, admin_token):
    t = await make(client, admin_token, [mc("B"), {"type": "long_text", "prompt": "Explica", "points": 1}])
    s = await start(client, t)
    await answer(client, s, 0, {"selected": "A"})
    await submit(client, s)
    qid = s["questions"][0]["id"]
    r = await client.put(f"{API}/questions/{qid}", headers=auth(admin_token), json={
        "type": "multiple_choice", "prompt": "x", "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}], "correct_answer": "A"})
    assert r.json()["regraded"] == 1
    assert (await client.get(f"{API}/sessions/{s['id']}/result")).json()["score_pct"] == 50
    # A grade given by hand is the instructor's: a new key doesn't touch it
    await client.put(f"{API}/results/{s['id']}/answers/{qid}/grade", headers=auth(admin_token), json={"score": 1, "comment": "Bien"})
    r = await client.put(f"{API}/questions/{qid}", headers=auth(admin_token), json={
        "type": "multiple_choice", "prompt": "x", "options": [{"id": "A", "text": "1"}, {"id": "B", "text": "2"}], "correct_answer": "B"})
    assert r.json()["regraded"] == 0


async def test_time_ran_out_while_away(client, admin_token, db):
    t = await make(client, admin_token, [mc()], time_limit_minutes=5)
    s = await start(client, t)
    assert 290 <= s["seconds_left"] <= 300
    await answer(client, s, 0, {"selected": "A"})
    await db.execute(update(Session).where(Session.id == s["id"]).values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=2)))
    await db.commit()
    row = (await client.get(f"{API}/results?test_id={t['id']}", headers=auth(admin_token))).json()[0]
    assert (row["status"], row["score_pct"]) == ("submitted", 100)


async def test_set_aside_and_try_again(client, admin_token):
    t = await make(client, admin_token, [mc()])
    s = await start(client, t)
    again = await client.post(f"{API}/sessions/take/{t['link_token']}", json={"taker_email": " ANA "})
    assert again.status_code == 403
    assert (await client.post(f"{API}/results/{s['id']}/set-aside", headers=auth(admin_token))).status_code == 204
    assert (await client.get(f"{API}/sessions/{s['id']}/resume")).status_code == 404
    await submit(client, await start(client, t))
    assert (await client.post(f"{API}/results/{s['id']}/bring-back", headers=auth(admin_token))).status_code == 204
    done = (await client.post(f"{API}/results/{s['id']}/hand-in", headers=auth(admin_token))).json()
    assert done["status"] == "submitted"


async def test_spreadsheet_opens_safely_in_any_language(client, admin_token):
    r = await client.post(f"{API}/tests/import", headers=auth(admin_token),
                          json={"test": {"title": "漢字テスト", "questions": [{"type": "passage", "prompt": "x"}, mc()]}})
    t = (await client.post(f"{API}/tests/{r.json()['id']}/publish", headers=auth(admin_token))).json()
    await submit(client, await start(client, t, who='=HYPERLINK("http://x";"José")'))
    r = await client.get(f"{API}/results/export/csv?test_id={t['id']}", headers=auth(admin_token))
    assert r.status_code == 200
    text = r.content.decode("utf-8")
    assert text.startswith("\ufefftaker") and "\"'=HYPERLINK" in text and "José" in text
    assert "Q1" in text and "Q2" not in text     # the passage isn't a question


async def test_accepted_spellings(client, admin_token):
    key = {"text": "Quito", "also": ["San Francisco de Quito"], "ignore_accents": True}
    t = await make(client, admin_token, [{"type": "short_text", "prompt": "?", "correct_answer": key}])
    for i, (given, pct) in enumerate([("quíto. ", 100), ("san  francisco de quito", 100), ("Lima", 0), ("", 0)]):
        s = await start(client, t, who=str(i))
        await answer(client, s, 0, {"text": given})
        assert (await submit(client, s))["score_pct"] == pct, given


async def test_guessing_passwords_gets_slow(client):
    email = f"{uuid.uuid4().hex}@test.com"
    codes = [(await client.post(f"{API}/auth/login", json={"email": email, "password": "x"})).status_code for _ in range(8)]
    assert codes[:6] == [401] * 6 and codes[-1] == 429


async def test_late_player_and_double_click(client, admin_token):
    t = await make(client, admin_token, [mc(), mc()])
    g = (await client.post(f"{API}/live/games", headers=auth(admin_token), json={"test_id": t["id"]})).json()
    url = f"{API}/live/games/{g['game_id']}"
    here = {"from_state": "waiting", "from_index": -1}
    for _ in range(2):
        r = await client.post(f"{url}/next", headers=auth(admin_token), json=here)
        assert r.json() == {"state": "question_active", "question_index": 0}
    assert (await client.post(f"{API}/live/join", json={"pin": g["pin"], "nickname": "Tarde"})).status_code == 200
    assert (await client.get(f"{API}/live/games/not-an-id/state")).status_code == 404
    await asyncio.sleep(0)


async def test_backup_keeps_pictures_and_recordings(client, admin_token):
    h = auth(admin_token)

    async def upload(name, kind, data):
        return (await client.post(f"{API}/media", headers=h, files={"file": (name, data, kind)})).json()["id"]

    picture, sound = await upload("地図.png", "image/png", b"picture"), await upload("canción.mp3", "audio/mpeg", b"sound")
    assert (await client.get(f"{API}/media/{picture}")).content == b"picture"      # any-language file name
    old_address = f"http://localhost:8000/api/v1/media/{picture}"
    prompt = {"type": "doc", "content": [{"type": "image", "attrs": {"src": old_address}}]}
    questions = [{**mc(), "prompt_json": prompt, "explanation_json": prompt},
                 {"type": "audio_prompt", "prompt": "x", "options_json": {"media_file_id": sound, "mime_type": "audio/mpeg"}}]
    t = await make(client, admin_token, questions)
    backup = await client.get(f"{API}/tests/{t['id']}/export", headers=h)
    assert backup.headers["content-type"] == "application/zip"

    r = await client.post(f"{API}/tests/import-bundle", headers=h, files={"file": ("t.zip", backup.content, "application/zip")})
    copy = (await client.get(f"{API}/tests/{r.json()['id']}/preview", headers=h)).json()["blocks"][0]["questions"]
    for doc in (copy[0]["prompt_json"], copy[0]["explanation_json"]):
        src = doc["content"][0]["attrs"]["src"]
        assert src.startswith("/api/v1/media/") and picture not in src
        assert (await client.get(src)).content == b"picture"
    new_sound = copy[1]["options_json"]["media_file_id"]
    assert new_sound != sound and (await client.get(f"{API}/media/{new_sound}")).content == b"sound"


async def test_single_answer_written_as_a_list(client, admin_token):
    q = {"type": "multiple_choice", "prompt": "?", "options": [{"id": "a", "text": "x"}, {"id": "b", "text": "y"}], "correct_answer": ["b"]}
    tf = {"type": "true_false", "prompt": "?", "correct_answer": True}
    t = await make(client, admin_token, [q, tf])
    s = await start(client, t)
    await answer(client, s, 0, {"selected": ["b"]})
    await answer(client, s, 1, {"selected": ["true"]})
    assert (await submit(client, s))["score_pct"] == 100
