"""
Paper tests: printing, reading photos, and the grades that come out.

`draw` paints a sheet from the same layout the web page prints, `photograph` makes it
look like a phone photo (tilt, shadow, blur, noise, curved paper). Real phones were
checked by hand; these keep it from getting worse.
"""
import random

import cv2
import numpy as np
import pytest

from app import omr
from tests.test_grading_fixes import API, auth, make, mc

S = 12   # px per mm in the drawing


def draw(code: str, options: list[int], marks: dict[int, list[int]], pen="black", style="fill") -> np.ndarray:
    lay = omr.sheet_layout(len(options))
    pad = 8 * S
    img = np.full((int(lay["height"] * S) + 2 * pad, int(lay["width"] * S) + 2 * pad, 3), 255, np.uint8)

    def at(x, y):
        return int(round(x * S)) + pad, int(round(y * S)) + pad

    for (x, y), bits in zip(lay["markers"], lay["bits"]):
        cell = lay["marker"] / 6
        for r, row in enumerate(bits):
            for c, b in enumerate(row):
                if b == "0":
                    cv2.rectangle(img, at(x + c * cell, y + r * cell), at(x + (c + 1) * cell, y + (r + 1) * cell), (0, 0, 0), -1)
    qr = cv2.QRCodeEncoder.create().encode(f"QB1:{code}")
    q = lay["qr"]
    px, py = at(q["x"], q["y"])
    n = int(q["size"] * S)
    img[py:py + n, px:px + n] = cv2.cvtColor(cv2.resize(qr, (n, n), interpolation=cv2.INTER_NEAREST), cv2.COLOR_GRAY2BGR)
    ink = {"black": (30, 25, 25), "blue": (150, 60, 30), "pencil": (135, 135, 135)}[pen]
    rnd = random.Random(code)
    for i, (it, count) in enumerate(zip(lay["items"], options)):
        cv2.putText(img, str(i + 1), at(it["x"], it["y"] + 1.2), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (40, 40, 40), 2)
        for j in range(count):
            c = at(it["bubbles"][j], it["y"])
            cv2.circle(img, c, int(lay["radius"] * S), (90, 90, 90), 3, cv2.LINE_AA)
            cv2.putText(img, "ABCDE"[j], (c[0] - 9, c[1] + 9), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (185, 185, 185), 2)
            if j in marks.get(i, []):
                c = (c[0] + rnd.randint(-4, 4), c[1] + rnd.randint(-4, 4))
                if style == "fill":
                    cv2.circle(img, c, int(lay["radius"] * S * rnd.uniform(.72, 1.0)), ink, -1, cv2.LINE_AA)
                elif style == "cross":
                    for d in (1, -1):
                        cv2.line(img, (c[0] - 22, c[1] - 22 * d), (c[0] + 22, c[1] + 22 * d), ink, 9, cv2.LINE_AA)
                elif style == "dot":
                    cv2.circle(img, c, 9, ink, -1, cv2.LINE_AA)
    return img


def photograph(sheet: np.ndarray, seed=0, size=2000, tilt=0.06, turn=0, shadow=0.45, blur=1.0, noise=6, bend=0.0) -> bytes:
    rnd = np.random.default_rng(seed)
    h, w = sheet.shape[:2]
    if bend:   # the page of a notebook, not quite flat
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        sheet = cv2.remap(sheet, xx, yy + bend * S * np.sin(xx / w * np.pi).astype(np.float32), cv2.INTER_LINEAR, borderValue=(255, 255, 255))
    W, H = int(size * 1.0), int(size * h / w * 1.05)
    box = np.array([[.08, .07], [.92, .07], [.92, .93], [.08, .93]]) + rnd.uniform(-tilt, tilt, (4, 2))
    M = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32(box * [W, H]))
    desk = np.full((H, W, 3), (70, 95, 120), np.uint8)
    img = cv2.warpPerspective(sheet, M, (W, H), desk, cv2.INTER_AREA, cv2.BORDER_TRANSPARENT).astype(np.float32)
    yy, xx = np.mgrid[0:H, 0:W]
    light = 1 - shadow * (1 / (1 + np.exp(-(xx * .8 + yy * .6 - W * .6) / 60)))
    img = img * light[..., None] * [.88, .95, 1.0]
    img = cv2.GaussianBlur(img, (0, 0), blur) + rnd.normal(0, noise, img.shape)
    img = np.rot90(np.clip(img, 0, 255).astype(np.uint8), turn)
    return cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 82])[1].tobytes()


def key(n: int, seed: int) -> dict[int, list[int]]:
    r = random.Random(seed)
    return {i: [r.randrange(4)] for i in range(n) if r.random() > .08}


def read(data: bytes, options: list[int], multi=None):
    p = omr.open_photo(data)
    return omr.read_code(p), omr.read_sheet(p, options, multi or [False] * len(options))[0]


PHOTOS = {
    "flat scan": dict(tilt=0, shadow=0, blur=.6, noise=2),
    "hand-held": dict(),
    "strong tilt": dict(tilt=.085),
    "sideways": dict(turn=1),
    "upside down": dict(turn=2),
    "dark corner": dict(shadow=.7),
    "a bit blurred": dict(blur=2.0),
    "grainy": dict(noise=16),
    "curved page": dict(bend=2.0),
    "small photo": dict(size=1300),
}


@pytest.mark.parametrize("name", PHOTOS)
@pytest.mark.parametrize("pen,style", [("black", "fill"), ("blue", "fill"), ("pencil", "fill"), ("black", "cross")])
def test_reads_photos(name, pen, style):
    for n in (12, 40):
        want = key(n, n)
        code, got = read(photograph(draw("K7M2PQR", [4] * n, want, pen, style), seed=n, **PHOTOS[name]), [4] * n)
        assert code == "K7M2PQR"
        wrong = [(i + 1, want.get(i, []), r) for i, r in enumerate(got) if r["state"] != "check" and r["marks"] != want.get(i, [])]
        assert not wrong, wrong                       # never a silent mistake
        asked = sum(r["state"] == "check" for r in got)
        assert asked <= n * .1, f"{asked} of {n} doubtful"


def test_doubts_go_to_a_person():
    o = [4] * 10
    marks = {i: [1] for i in range(10)} | {3: [0, 2], 5: []}
    _, got = read(photograph(draw("AAAAAAA", o, marks)), o)
    assert got[3]["state"] == "check" and got[5]["state"] == "blank" and got[0]["state"] == "ok"
    _, got = read(photograph(draw("AAAAAAA", o, marks)), o, [True] * 10)
    assert got[3] | {"dark": 0} == {"marks": [0, 2], "state": "ok", "dark": 0}
    # a stray dot next to a real mark
    img = draw("AAAAAAA", o, {i: [1] for i in range(10)})
    dots = draw("AAAAAAA", o, {2: [3]}, style="dot")
    _, got = read(photograph(np.minimum(img, dots)), o)
    assert got[2]["state"] == "check" or got[2]["marks"] == [1]


def test_photos_that_cannot_be_used():
    with pytest.raises(omr.SheetError) as e:
        omr.open_photo(b"not a photo")
    assert e.value.code == "not_image"
    with pytest.raises(omr.SheetError) as e:
        omr.open_photo(cv2.imencode(".jpg", np.full((900, 700, 3), 200, np.uint8))[1].tobytes())
    assert e.value.code == "no_corners"
    one = draw("AAAAAAA", [4] * 10, {})
    with pytest.raises(omr.SheetError) as e:
        omr.open_photo(photograph(np.vstack([one, one]), size=2600, tilt=.01))
    assert e.value.code == "several"


def test_one_corner_covered():
    o = [4] * 20
    want = key(20, 5)
    img = draw("K7M2PQR", o, want)
    img[-22 * S:, -22 * S:] = (120, 150, 190)          # a thumb
    code, got = read(photograph(img, tilt=.03), o)
    assert code == "K7M2PQR"
    assert not [i for i, r in enumerate(got) if r["state"] != "check" and r["marks"] != want.get(i, [])]


# ── The whole way: class → print → photo → grades ────────────────────────────

@pytest.mark.asyncio
async def test_from_class_list_to_grade_book(client, admin_token, tmp_path, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "media_root", str(tmp_path))
    h = auth(admin_token)
    c = (await client.post(f"{API}/classes", headers=h, json={"name": "8vo B", "grade_max": 10})).json()
    c = (await client.post(f"{API}/classes/{c['id']}/students", headers=h,
                           json={"names": "1. Ana Pérez\n2) Luis  Vera\n\n3\tMaría\tZambrano\nana pérez"})).json()
    assert [s["name"] for s in c["students"]] == ["Ana Pérez", "Luis Vera", "María Zambrano"]

    qs = [mc("B") | {"prompt": f"p{i}"} for i in range(8)] + [
        {"type": "true_false", "prompt": "tf", "correct_answer": "true"},
        {"type": "multiple_select", "prompt": "ms", "options": ["a", "b", "c", "d"], "correct_answer": ["a", "c"]},
        {"type": "multiple_choice", "prompt": "fija", "options": ["x", "y", "Todas las anteriores"], "correct_answer": "x"},
    ]
    t = await make(client, admin_token, qs)
    p = (await client.post(f"{API}/paper/tests/{t['id']}/print", headers=h, json={"class_id": c["id"], "versions": 2})).json()
    b = (await client.get(f"{API}/paper/batches/{p['batch_id']}", headers=h)).json()
    assert [s["name"] for s in b["sheets"]] == ["Ana Pérez", "Luis Vera", "María Zambrano"]
    assert [s["version"] for s in b["sheets"]] == ["A", "B", "A"]
    assert b["versions"]["A"] != b["versions"]["B"]
    fixed = next(i for i in b["versions"]["B"] if len(b["questions"][i["q"]]["options_json"] or []) == 3
                 and "Todas" in str(b["questions"][i["q"]]["options_json"]))
    assert fixed["o"] == ["A", "B", "C"]

    phone = {"Authorization": "Bearer " + (await client.post(f"{API}/paper/tests/{t['id']}/pass", headers=h)).json()["token"]}
    assert (await client.get(f"{API}/tests", headers=phone)).status_code == 401       # a pass opens nothing else

    def right(items):
        out = {}
        for i, it in enumerate([x for x in items if x["o"]]):
            ca = b["questions"][it["q"]]["correct_answer"]
            out[i] = [it["o"].index(x) for x in (ca if isinstance(ca, list) else [ca])]
        return out

    async def scan(sheet, marks, **form):
        n = [len(i["o"]) for i in b["versions"][sheet["version"]] if i["o"]]
        img = photograph(draw(sheet["code"], n, marks), seed=1)
        return await client.post(f"{API}/paper/scan", headers=phone, files={"file": ("a.jpg", img)}, data=form)

    ana, luis, maria = b["sheets"]
    r = (await scan(ana, right(b["versions"]["A"]))).json()
    assert (r["state"], r["score_pct"], r["name"], r["already"]) == ("graded", 100, "Ana Pérez", False)
    # Version B has another order: the same letters would be wrong, its own are right
    luis_marks = right(b["versions"]["B"])
    n0 = next(i for i, m in luis_marks.items() if len(m) == 1)
    luis_marks[n0] = [0, 1]
    r = (await scan(luis, luis_marks)).json()
    assert r["state"] == "to_check" and r["score_pct"] is None      # no grade until someone looks
    book = (await client.get(f"{API}/classes/{c['id']}/grades", headers=h)).json()
    assert list(book["grades"]) == [ana_id := c["students"][0]["id"]]
    num = next(m["n"] for m in r["marks"] if m["state"] == "check")
    assert (await client.put(f"{API}/paper/sheets/{luis['code']}", headers=phone, json={"marks": {}})).status_code == 422
    r = (await client.put(f"{API}/paper/sheets/{luis['code']}", headers=phone, json={"marks": {num: right(b["versions"]["B"])[n0]}})).json()
    assert (r["state"], r["score_pct"]) == ("graded", 100)
    # The same photo twice changes nothing; on purpose, it replaces
    r = (await scan(ana, {})).json()
    assert r["already"] and r["score_pct"] == 100
    r = (await scan(ana, {}, again="true")).json()
    assert r["score_pct"] == 0
    rows = (await client.get(f"{API}/paper/tests/{t['id']}/sheets", headers=phone)).json()
    assert {x["name"]: x["state"] for x in rows}["María Zambrano"] == "printed"
    assert (await client.get(f"{API}/paper/sheets/{ana['code']}/photo", headers=phone)).status_code == 200
    assert (await client.get(f"{API}/paper/sheets/{ana['code']}/photo")).status_code == 401

    csv = (await client.get(f"{API}/classes/{c['id']}/grades.csv", headers=h)).content.decode()
    assert "Ana Pérez,0.0" in csv and "Luis Vera,10.0" in csv and "María Zambrano,\r\n" in csv
    assert ana_id

    other = await make(client, admin_token, [mc()])
    wrong = {"Authorization": "Bearer " + (await client.post(f"{API}/paper/tests/{other['id']}/pass", headers=h)).json()["token"]}
    img = photograph(draw(maria["code"], [3] * 11, {}))
    assert (await client.post(f"{API}/paper/scan", headers=wrong, files={"file": ("a.jpg", img)})).status_code == 409


@pytest.mark.asyncio
async def test_class_codes_know_the_student(client, admin_token):
    h = auth(admin_token)
    c = (await client.post(f"{API}/classes", headers=h, json={"name": "9no A"})).json()
    await client.post(f"{API}/classes/{c['id']}/students", headers=h, json={"names": "Ana\nLuis"})
    t = await make(client, admin_token, [mc()], access="code")
    url = f"{API}/tests/{t['id']}/access-codes"
    codes = (await client.post(url, headers=h, json={"class_id": c["id"]})).json()
    assert {x["student"] for x in codes} == {"Ana", "Luis"}
    assert (await client.post(url, headers=h, json={"class_id": c["id"]})).json() == []      # nobody gets two
    ana = next(x["code"] for x in codes if x["student"] == "Ana")
    take = f"{API}/sessions/take/{t['link_token']}"
    s = (await client.post(take, json={"access_code": ana})).json()
    assert s["taker"] == "Ana"
    await client.put(f"{API}/sessions/{s['id']}/answers/{s['questions'][0]['id']}", json={"value": {"selected": "A"}})
    again = (await client.post(take, json={"access_code": ana})).json()
    assert again["id"] == s["id"] and again["answers"]
    await client.post(f"{API}/sessions/{s['id']}/submit")
    assert (await client.post(take, json={"access_code": ana})).status_code == 403
    book = (await client.get(f"{API}/classes/{c['id']}/grades", headers=h)).json()
    assert [list(v.values())[0]["score_pct"] for v in book["grades"].values()] == [100]
