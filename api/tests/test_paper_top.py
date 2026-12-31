"""What a printed test has at the top, and sheets nobody puts a name on."""
import cv2
import pytest

from app import omr
from tests.test_grading_fixes import API, auth, make, mc
from tests.test_paper import S, draw, photograph

pytestmark = pytest.mark.asyncio
TOP = {"lines": ["San José", "Maths"], "fields": [{"label": "Date", "value": "12/01/2027"}, {"label": "Room", "value": ""}], "note": "60 minutes."}


async def pages(client, h, t, **body) -> dict:
    p = await client.post(f"{API}/paper/tests/{t['id']}/print", headers=h, json=body)
    assert p.status_code == 201, p.text
    return (await client.get(f"{API}/paper/batches/{p.json()['batch_id']}", headers=h)).json()


async def shoot(client, h, sheet, marks, count=6, seed=1, write="") -> dict:
    img = draw(sheet["code"], [3] * count, marks)
    if write:
        cv2.putText(img, write, ((16 + 8) * S, (15 + 8) * S), cv2.FONT_HERSHEY_SCRIPT_SIMPLEX, 2, (90, 40, 20), 4, cv2.LINE_AA)
    r = await client.post(f"{API}/paper/scan", headers=h, files={"file": ("a.jpg", photograph(img, seed=seed))})
    assert r.status_code == 200, r.text
    return r.json()


async def group(client, h, *names) -> str:
    c = (await client.post(f"{API}/classes", headers=h, json={"name": "9th B"})).json()
    await client.post(f"{API}/classes/{c['id']}/students", headers=h, json={"names": "\n".join(names)})
    return c["id"]


async def test_the_top_is_saved_with_the_test_and_kept_with_what_was_printed(client, admin_token):
    h = auth(admin_token)
    t = await make(client, admin_token, [mc() for _ in range(6)])
    url = f"{API}/paper/tests/{t['id']}/top"
    r = await client.put(url, headers=h, json={**TOP, "fields": [*TOP["fields"], {"label": "  "}]})
    assert r.status_code == 200 and [f["label"] for f in r.json()["fields"]] == ["Date", "Room"]
    b = await pages(client, h, t, copies=1)
    assert b["top"]["lines"] == ["San José", "Maths"] and b["top"]["name"] is None
    await client.put(url, headers=h, json={"lines": ["Another"]})
    again = (await client.get(f"{API}/paper/batches/{(await client.get(f'{API}/paper/tests/{t['id']}/sheets', headers=h)).json()[0]['batch_id']}", headers=h)).json()
    assert again["top"]["lines"] == ["San José", "Maths"]                       # printed again, the same page
    copy = (await client.post(f"{API}/tests/{t['id']}/clone", headers=h)).json()
    assert (await client.get(f"{API}/paper/tests/{copy['id']}/top", headers=h)).json()["lines"] == ["Another"]


async def test_a_new_test_starts_with_the_last_header_but_not_its_date_nor_without_a_name(client, admin_token):
    h = auth(admin_token)
    t = await make(client, admin_token, [mc()])
    await client.put(f"{API}/paper/tests/{t['id']}/top", headers=h, json={**TOP, "name": ""})
    await pages(client, h, t, copies=1)
    new = await make(client, admin_token, [mc()])
    top = (await client.get(f"{API}/paper/tests/{new['id']}/top", headers=h)).json()
    assert top["lines"] == TOP["lines"] and top["fields"] == [{"label": "Date", "value": ""}, {"label": "Room", "value": ""}]
    assert top["note"] == "" and top["name"] is None


async def test_refuses_what_does_not_fit(client, admin_token):
    h = auth(admin_token)
    t = await make(client, admin_token, [mc()])
    url = f"{API}/paper/tests/{t['id']}/top"
    for bad in ({"lines": ["a"] * 4}, {"lines": ["x" * 121]}, {"fields": [{"label": "a"}] * 7}, {"image": "../etc"},
                {"image": "7b0f0a52-1f0e-4a3b-9a55-0d8a3e3f2b11"}):
        assert (await client.put(url, headers=h, json=bad)).status_code == 422, bad
    assert (await client.put(url, json={})).status_code in (401, 403)


@pytest.mark.parametrize("how", ["photocopy", "each"])
async def test_without_a_name_nobody_is_asked_and_nobody_is_known(client, admin_token, how):
    h = auth(admin_token)
    t = await make(client, admin_token, [mc() for _ in range(6)])
    cid = await group(client, h, "Ana Mora", "Luis Vera")
    await client.put(f"{API}/paper/tests/{t['id']}/top", headers=h, json={"name": ""})
    b = await pages(client, h, t, class_id=cid, photocopy=how == "photocopy")
    assert [s["name"] for s in b["sheets"]] == ([None] if how == "photocopy" else [None, None])
    marks = {i: [0] for i in range(6)}
    one = await shoot(client, h, b["sheets"][0], marks)
    two = await shoot(client, h, b["sheets"][-1], marks, seed=2)                # the same answers: another person
    assert one["code"] != two["code"] and one["state"] == two["state"] == "graded"
    for s in (one, two):
        assert (s["blank_name"], s["people"], s["name"], s["twin"]) == (False, [], None, None)
    if how == "photocopy":
        assert (one["number"], two["number"]) == (1, 2)
    r = await client.put(f"{API}/paper/sheets/{one['code']}", headers=h, json={"marks": {}, "name": "Ana Mora"})
    assert r.status_code == 200 and r.json()["name"] is None
    got = (await client.get(f"{API}/results?test_id={t['id']}", headers=h)).json()
    assert len(got) == 2 and "Mora" not in str(got)
    assert (await client.get(f"{API}/classes/{cid}/grades", headers=h)).json()["grades"] in ({}, [])


async def test_another_word_for_the_name_still_recognises_the_same_paper(client, admin_token):
    h = auth(admin_token)
    t = await make(client, admin_token, [mc() for _ in range(6)])
    await client.put(f"{API}/paper/tests/{t['id']}/top", headers=h, json={"name": "Who is answering"})
    b = await pages(client, h, t, photocopy=True)
    marks = {i: [0] for i in range(6)}
    a = await shoot(client, h, b["sheets"][0], marks, write="LT-07")            # short codes, written at the left
    other = await shoot(client, h, b["sheets"][0], marks, seed=2, write="MR-12")
    same = await shoot(client, h, b["sheets"][0], marks, seed=3, write="LT-07")
    assert a["blank_name"] and other["twin"] is None and same["twin"] == "#1"


async def test_where_the_name_starts():
    assert omr.name_left(None) == omr.name_left("Código") == 27 and omr.name_left("Who is answering") == 14


async def test_a_shared_file_does_not_carry_the_header(client, admin_token):
    h = auth(admin_token)
    t = await make(client, admin_token, [mc()])
    await client.put(f"{API}/paper/tests/{t['id']}/top", headers=h, json=TOP)
    r = await client.get(f"{API}/tests/{t['id']}/export", headers=h)
    assert r.status_code == 200 and "San Jos" not in r.text
