"""
Answer sheets on paper: where everything goes, and how a photo of one is read.

`sheet_layout` is the only description of a sheet. The web page draws it and
`read_sheet` looks for the bubbles in the same places, so the two can't disagree.
Sizes are in millimetres, but printing at another scale is fine: the photo is
straightened from the four corner markers, whatever size they came out.

The reader never decides a doubtful mark. It says "check" and a person looks.
"""

import math
from dataclasses import dataclass

import cv2
import numpy as np

W = 180.0            # sheet width
MARK = 10.0          # corner markers
QR = 20.0
TOP = 26.0           # first row of bubbles
ROW = 6.8
COLS = 4
COL_W = 42.0
LEFT = 7.0
BUBBLE_X = 10.5      # from the column's left edge to the first bubble's centre
STEP = 6.7
R = 2.35             # bubble radius
MAX_OPTIONS = 5
MAX_ITEMS = 100
MIN_ROWS = 10
PX = 8               # pixels per mm once straightened

_DICT = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)


def marker_bits() -> list[list[str]]:
    """The four corner markers (top-left, top-right, bottom-right, bottom-left) as
    rows of 0 (black) and 1 (white), border included."""
    out = []
    for i in range(4):
        img = cv2.aruco.generateImageMarker(_DICT, i, 6)
        out.append(["".join("1" if v > 127 else "0" for v in row) for row in img])
    return out


def sheet_layout(count: int) -> dict:
    """Geometry for a sheet with `count` bubble questions."""
    rows = max(MIN_ROWS, math.ceil(count / COLS))
    height = TOP + rows * ROW + MARK + 3
    items = []
    for i in range(count):
        col, row = divmod(i, rows)
        x, y = LEFT + col * COL_W, TOP + (row + 0.5) * ROW
        items.append({"x": round(x, 2), "y": round(y, 2),
                      "bubbles": [round(x + BUBBLE_X + j * STEP, 2) for j in range(MAX_OPTIONS)]})
    return {
        "width": W, "height": round(height, 2), "marker": MARK, "radius": R,
        "qr": {"x": W - MARK - 4 - QR, "y": 1.0, "size": QR},
        "markers": [[0, 0], [W - MARK, 0], [W - MARK, round(height - MARK, 2)], [0, round(height - MARK, 2)]],
        "bits": marker_bits(), "items": items,
    }


class SheetError(Exception):
    """The photo can't be used; `code` tells the page what to say."""
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


@dataclass
class Photo:
    image: np.ndarray                      # the photo, not larger than needed
    corners: dict[int, np.ndarray]         # marker id → its 4 corners in the photo


def _marker_mm(i: int, height: float) -> np.ndarray:
    x, y = [(0, 0), (W - MARK, 0), (W - MARK, height - MARK), (0, height - MARK)][i]
    return np.array([[x, y], [x + MARK, y], [x + MARK, y + MARK], [x, y + MARK]], np.float32)


def open_photo(data: bytes) -> Photo:
    try:
        img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)   # applies the phone's rotation
    except cv2.error:
        img = None
    if img is None:
        raise SheetError("not_image", "This file isn't a photo this server can open. Use JPG or PNG.")
    scale = 3000 / max(img.shape[:2])
    if scale < 1:
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

    params = cv2.aruco.DetectorParameters()
    params.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
    detector = cv2.aruco.ArucoDetector(_DICT, params)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    best: dict[int, np.ndarray] = {}
    for g in (gray, cv2.createCLAHE(3.0, (8, 8)).apply(gray)):     # the second one helps in poor light
        found, raw_ids, _ = detector.detectMarkers(g)
        ids = [] if raw_ids is None else [int(i) for i in raw_ids.flatten()]
        ours = [i for i in ids if i < 4]
        if len(ours) != len(set(ours)):
            raise SheetError("several", "There is more than one answer sheet in this photo. Take one photo per sheet.")
        corners = {i: c.reshape(4, 2) for i, c in zip(ids, found) if i < 4}
        if len(corners) > len(best):
            best = corners
        if len(best) == 4:
            break
    if len(best) < 3:
        raise SheetError("no_corners", "The four black corner marks aren't all visible. "
                                       "Put the sheet flat and get the whole of it in the photo.")
    return Photo(img, best)


def _straighten(photo: Photo, height: float, ids: list[int], px: int) -> np.ndarray:
    src = np.concatenate([photo.corners[i] for i in ids])
    dst = np.concatenate([_marker_mm(i, height) for i in ids]) * px
    H, _ = cv2.findHomography(src, dst, 0)
    if H is None:
        raise SheetError("no_corners", "The sheet could not be straightened. Take the photo again from above.")
    return cv2.warpPerspective(photo.image, H, (int(W * px), int(height * px)), flags=cv2.INTER_AREA,
                               borderMode=cv2.BORDER_REPLICATE)


def read_code(photo: Photo) -> str | None:
    """The sheet's own code, from its QR."""
    qr = cv2.QRCodeDetector()
    tries = []
    if 0 in photo.corners and 1 in photo.corners:
        top = _straighten(photo, 100, [0, 1], 14)
        x, m = W - MARK - 4 - QR, 3
        crop = top[0:int((QR + 1 + m) * 14), int((x - m) * 14):int((x + QR + m) * 14)]
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
        tries += [gray, cv2.GaussianBlur(gray, (5, 5), 0), cv2.threshold(gray, 0, 255, cv2.THRESH_OTSU)[1],
                  cv2.resize(gray, None, fx=0.6, fy=0.6, interpolation=cv2.INTER_AREA)]
    tries.append(cv2.cvtColor(photo.image, cv2.COLOR_BGR2GRAY))
    for t in tries:
        try:
            text, _, _ = qr.detectAndDecode(t)
        except cv2.error:
            continue
        if text.startswith("QB1:"):
            return text[4:].strip().upper()
    return None


def read_sheet(photo: Photo, options: list[int], multi: list[bool]) -> tuple[list[dict], np.ndarray]:
    """
    Read the bubbles. `options[i]` is how many bubbles question i has and `multi[i]`
    whether several may be filled.

    Returns one {"marks": [indexes], "state": ok|blank|check, "dark": [..]} per
    question, and the straightened sheet for the instructor to look at.
    """
    lay = sheet_layout(len(options))
    flat = _straighten(photo, lay["height"], sorted(photo.corners), PX)
    gray = cv2.GaussianBlur(cv2.cvtColor(flat, cv2.COLOR_BGR2GRAY), (3, 3), 0)
    # Divide by the paper's own brightness, so a shadow across the page isn't a mark
    small = cv2.resize(gray, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    # (closing keeps the edge of a shadow where it is; plain dilation would move it)
    paper = cv2.GaussianBlur(cv2.morphologyEx(small, cv2.MORPH_CLOSE, np.ones((17, 17), np.uint8)), (9, 9), 0)
    paper = cv2.resize(paper, (gray.shape[1], gray.shape[0])).astype(np.float32)
    dark = np.clip(1 - gray.astype(np.float32) / np.maximum(paper, 1), 0, 1)

    m = 2 * PX                                # px the paper may have bent or slipped
    half = int(3.4 * PX)
    yy, xx = np.mgrid[-half:half + 1, -half:half + 1]
    dist = np.hypot(xx, yy) / PX
    inside, ring = dist <= R - 0.55, (dist > R - 0.35) & (dist <= R + 0.35)
    ring_k = np.where(ring, 1 / ring.sum(), 0) - np.where((dist > R + 0.5) & (dist <= 3.4), 0.5 / ((dist > R + 0.5) & (dist <= 3.4)).sum(), 0)
    padded = cv2.copyMakeBorder(dark, half + m, half + m, half + m, half + m, cv2.BORDER_REPLICATE)

    def around(cx: float, cy: float, extra: int) -> np.ndarray:
        x, y = int(round(cx * PX)) + half + m, int(round(cy * PX)) + half + m
        return padded[y - half - extra:y + half + extra + 1, x - half - extra:x + half + extra + 1]

    scores: list[list[float]] = []
    for it, n in zip(lay["items"], options):
        # Where the printed circles of this row really are
        total = np.zeros((2 * m + 1, 2 * m + 1), np.float32)
        for bx in it["bubbles"][:n]:
            total += cv2.matchTemplate(around(bx, it["y"], m).astype(np.float32), ring_k.astype(np.float32), cv2.TM_CCORR)
        _, _, _, (ox, oy) = cv2.minMaxLoc(total)
        row = []
        for bx in it["bubbles"][:n]:
            spot = around(bx + (ox - m) / PX, it["y"] + (oy - m) / PX, 0)
            row.append(float(spot[inside].mean()))
        scores.append(row)

    # What "empty" and "filled" look like on this sheet, with this pen and this light
    flat_scores = np.array([s for r in scores for s in r])
    empty = float(np.percentile(flat_scores, 25)) if flat_scores.size else 0.0
    tops = sorted((max(r) - empty for r in scores), reverse=True)
    full = float(np.median([t for t in tops if t > 0.18] or [0.5]))
    sure, faint = max(0.16, 0.5 * full), max(0.075, 0.2 * full)

    out = []
    for row, many in zip(scores, multi):
        rel = [s - empty for s in row]
        filled = [i for i, v in enumerate(rel) if v >= sure]
        unsure = [i for i, v in enumerate(rel) if faint <= v < sure]
        if unsure or (len(filled) > 1 and not many):
            state = "check"
        else:
            state = "ok" if filled else "blank"
        out.append({"marks": filled, "state": state, "dark": [round(v, 2) for v in rel]})
    return out, flat


def name_left(label: str | None) -> float:
    """Where the line for the name starts, in mm. A long label ("Who is answering") is
    printed under the line, which then starts further left. Same rule as AnswerSheet.tsx."""
    return 14.0 if len(label or "") > 7 else 27.0


def same_page(a: np.ndarray, b: np.ndarray, left: float = 27.0) -> bool:
    """Whether two straightened photos show the same handwritten name, so probably the
    same piece of paper. Only a hint for a person: two empty name lines also match."""
    def ink(flat: np.ndarray, slack: int) -> np.ndarray:
        g = cv2.cvtColor(flat, cv2.COLOR_BGR2GRAY)[int(9.5 * PX) - slack:int(15 * PX) + slack,
                                                   int((left + 0.5) * PX) - slack:int(137 * PX) + slack]
        paper = cv2.GaussianBlur(cv2.morphologyEx(g, cv2.MORPH_CLOSE, np.ones((41, 41), np.uint8)), (31, 31), 0)
        dark = np.clip(1 - g.astype(np.float32) / np.maximum(paper, 1), 0, 1)
        return np.where(dark > 0.25, dark, 0).astype(np.float32)
    x, y = ink(a, PX), ink(b, 0)
    enough = 0.004
    if (y > 0).mean() < enough:
        return bool((ink(a, 0) > 0).mean() < enough)
    # Only where b has writing: long empty stretches would count as alike
    cols = np.flatnonzero((y > 0).any(0))
    x, y = x[:, cols[0]:cols[-1] + 1 + 2 * PX], y[:, cols[0]:cols[-1] + 1]
    if (x > 0).mean() < enough:
        return False
    x, y = cv2.GaussianBlur(x, (0, 0), 1.5), cv2.GaussianBlur(y, (0, 0), 1.5)
    return float(cv2.matchTemplate(x, y, cv2.TM_CCOEFF_NORMED).max()) > 0.85
