# Scoring

## How Scoring Works

Scoring runs when a taker submits a session (`POST /sessions/{id}/submit`). The engine scores every question in the session and computes a final percentage.

```
score_pct = round(earned_points / total_points * 100)     # passages and dividers aren't in the total
passed    = score_pct >= passing_score_pct  (if a threshold is set)
```

---

## Per-type Scoring Logic

| Type | Logic | `needs_review` |
|---|---|---|
| `multiple_choice` | `selected` matches the correct option id → full points | No |
| `multiple_select` | Depends on the test's `multiple_select_scoring` (all-or-nothing or partial) — see below | No |
| `true_false` | `true`/`false` match → full points. Older questions that stored an option id (`A`/`B`) as the answer are resolved through the option text | No |
| `short_text` (with `correct_answer.text`) | Compared with `text` and every spelling in `also`, ignoring capitals, extra spaces and a final full stop (and accents, with `ignore_accents`) → full points | No |
| `short_text` (no `correct_answer`) | Score = null | Yes |
| `long_text` | Score = null | Yes; no when it is worth 0 points (a comment) |
| `scale` | The number of the chosen option; null when blank. Added up by area, not part of the total. A test with only scales has no `score_pct` | No |
| `file_upload` | Score = null | Yes |
| `audio_prompt`, `video_prompt`, `passage`, `divider` | Not scored, and not part of the total | No |
| Unknown type | Score = null | Yes |

**`multiple_select` scoring** is controlled per-test by the `multiple_select_scoring` field:

- `all_or_nothing` (default): the selected set must be identical to the correct set; any missing or extra selection scores zero.
- `partial`: each correct selection earns `points / (number of correct options)` and each wrong one takes the same away; never below 0, floored to an integer.

---

## Review Status

After scoring, the session's `review_status` is set:

| Value | Meaning |
|---|---|
| `auto_scored` | All answers machine-graded; `score_pct` and `passed` are final |
| `awaiting_review` | At least one answer has `needs_review = true`; score is not final |
| `reviewed` | A reviewer has graded all open answers; `score_pct` is now final |

When any answer `needs_review`, `score_pct` and `passed` remain `null` on the session until a reviewer finishes grading.

---

## Per-question Feedback (`show_correct_answers: per_question`)

When a test is configured with `show_correct_answers: per_question`, the taker can request immediate feedback after answering each question **before submitting**:

```
POST /sessions/{session_id}/check/{question_id}
Body: {"value": {...}}
```

Response:
```json
{
  "is_correct": true,
  "needs_review": false,
  "auto_score": 1,
  "correct_answer": "b",
  "options_json": [...]
}
```

> **Note on `correct_answer` shape.** The canonical stored form is a plain string (`"b"`),
> plain array (`["a","c"]`), or `{"text":"…"}` for short_text. All write paths now normalise to this
> form (`app/normalize.py`), and migration `007` rewrites older rows. The scoring engine still
> tolerates the legacy wrapped envelope — `{"value":"b"}` / `{"values":["a","c"]}` — and matches
> option ids case-insensitively, as a safety net. See
> [question-types.md › Two authoring formats](question-types.md#two-authoring-formats-simple-vs-internal).

`is_correct` is `null` when the question requires manual review. This endpoint is only available when `show_correct_answers == "per_question"` — it returns 403 otherwise.

---

## Correct Answer Disclosure Policy

The `show_correct_answers` field on Test controls when `correct_answer` and `options_json` are included in result responses:

| Value | When answers are revealed |
|---|---|
| `never` | Never — not included in any response |
| `at_end` | On the result screen after submission |
| `per_question` | On each `/check` call during the session, and also at end |
| `after_review` | Once nothing is waiting for a reviewer (`review_status` is `auto_scored` or `reviewed`) |

The `show_score` field controls whether `score_pct` and `passed` are included:

| Value | When score is revealed |
|---|---|
| `at_end` | On the result screen |
| `never` | Score is hidden from the taker (admin/reviewer still sees it) |

---

## Changing the answer key

Saving a question with a new right answer or new points scores every handed-in answer to it again (`regrade_question` in `app/grading.py`). Points an instructor gave by hand stay. `PUT /questions/{id}` returns how many attempts changed in `regraded`.

---

## Time limits

`expires_at` is enforced by the server. An attempt whose time ran out is handed in with its saved answers, by the student's page or the next time an instructor looks at the results.

---

## Paper

A sheet is read by `app/omr.py`: four corner markers straighten the photo, a QR code says whose sheet and which version it is, and each bubble is compared with the paper around it. Every mark is `ok`, `blank` or `check`. Nothing is scored while a mark is in `check`; an instructor settles it first. From there a sheet is an ordinary attempt (`source = "paper"`) with the same scoring.

---

## Missing Answers

If a taker did not answer a question (navigated past it without saving), no `Answer` row exists. The scoring engine creates a blank `Answer` with `auto_score = 0` for that question, so it counts as a zero in the total.

---

## Manual Review Flow (Current State)

1. Taker submits → `review_status = "awaiting_review"` if any open answers exist. A blank open answer is scored 0 straight away and never waits for a reviewer.
2. The instructor opens **Results** → the test → **To grade** (or follows the "to grade" link on the Tests page).
3. For each open answer they pick the points (0 … the question's points) and may add a comment — `PUT /results/{session_id}/answers/{question_id}/grade`.
4. When all open answers are graded → `review_status = "reviewed"`, `score_pct` and `passed` are computed.

Any answer, including an automatically scored one, can be re-graded the same way ("Change points"); the total is recomputed.
