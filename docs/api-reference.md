# API Reference

Base URL: `/api/v1`

Interactive docs: `http://localhost:8000/docs`

## Authentication

All admin endpoints require a Bearer token in the `Authorization` header:

```
Authorization: Bearer <access_token>
```

Obtain tokens via `POST /auth/login`. Taker endpoints (`/sessions/take/...`, `/sessions/{id}/...`) are public — no token required.

---

## Auth

### `POST /auth/login`
```json
// Request
{"email": "admin@example.com", "password": "secret"}

// Response
{
  "access_token": "...",
  "refresh_token": "...",
  "force_password_reset": false
}
```

### `POST /auth/refresh`
```json
// Request
{"refresh_token": "..."}

// Response
{"access_token": "...", "refresh_token": "..."}
```

### `GET /auth/me`
Requires authentication. Returns the current user: `{id, email, role, tenant_id, force_password_reset}`.

### `POST /auth/change-password`
Requires authentication.
```json
{"current_password": "...", "new_password": "..."}
```

---

## Questions

All endpoints require `admin` or `manager` role.

### `GET /questions`
List all questions in the tenant's question bank.

Query params: `type`, `tag`, `search`

### `GET /questions/{id}`
Get a single question.

### `POST /questions`
Create a question.
```json
{
  "type": "multiple_choice",
  "prompt": "Plain text prompt (auto-wrapped)",
  "prompt_json": { ... },        // OR: Tiptap JSON (takes priority)
  "options": [{"id": "a", "text": "Option A"}, ...],
  "correct_answer": "a",          // plain option id (MC/TF); ["a","c"] for MS; {"text":"…"} for short_text
  "explanation": "Plain text explanation",
  "explanation_json": { ... },   // OR: Tiptap JSON
  "points": 1,
  "tags": ["grammar"]
}
```

For `audio_prompt` / `video_prompt`, use `media_ref` instead of `options`:
```json
{
  "type": "audio_prompt",
  "prompt": "Listen and answer",
  "media_ref": {"media_file_id": "<uuid>", "mime_type": "audio/mpeg"}
}
```

### `PUT /questions/{id}`
Update a question. Same body as POST.

Saving a new right answer or new points scores the handed-in attempts again; the response's `regraded` says how many changed.

### `DELETE /questions/{id}`
Soft-delete a question.

### `POST /questions/bulk-import`
Import a list of questions from a `questions.json` file.
```json
// Accepts bare list or envelope
{"quizbuilder_version": "1.0", "questions": [...]}
```
Response: `{"created": 12, "question_ids": ["...", ...]}`

---

## Tests

All endpoints require `admin` or `manager` role.

### `GET /tests`
List all tests (excludes deleted). Each test also carries its activity: `submitted_count`, `in_progress_count`, `awaiting_review_count`, `avg_score_pct`, `last_submitted_at`, and `live_game_count` / `last_live_at` (live games that got past the lobby).

### `GET /tests/{id}`
Get test details including all blocks and embedded question data.

### `POST /tests`
Create a test.
```json
{
  "title": "Mid-term Exam",
  "mode": "async",
  "access": "open",
  "time_limit_minutes": 60,
  "show_score": "at_end",
  "show_correct_answers": "never",
  "draw_count": null,
  "flashcards": true,
  "blocks": [
    {
      "title": "Section 1",
      "order": 0,
      "context_json": null,
      "questions": [
        {"question_id": "<uuid>", "order": 0}
      ]
    }
  ]
}
```

### `PUT /tests/{id}`
Update a test. Replaces all blocks atomically.

### `POST /tests/{id}/publish`
Generate a `link_token` (or keep the existing one) and set `published_at`. The test becomes accessible to takers. Requires at least one question. Live games and the practice bundle don't need it.

### `POST /tests/{id}/unpublish`
Clear `published_at`: new takers can't start it (`/sessions/take/{code}` returns 404), but attempts already started can still be submitted. The `link_token` is kept, so publishing again hands out the same code.

### `DELETE /tests/{id}`
Soft-delete a test. Requires `admin` role.

### `POST /tests/{id}/restore`
Undo a delete: clears `deleted_at` and returns the test. Requires `admin` role. 404 if the test is not deleted.

### `POST /tests/{id}/clone`
Duplicate a test and all its blocks as a new **unpublished** test. Questions are cloned as new independent copies, so editing the clone never affects the original.

### `GET /tests/{id}/access-codes`
List all access codes for a test (newest first). Each item: `{id, code, max_uses, use_count, remaining, revoked, created_at}` (`remaining` is null when `max_uses` is null).

### `POST /tests/{id}/access-codes`
Generate one or more access codes for a `code`-gated test (e.g. one per student).
```json
{
  "count": 30,          // 1–500 (default 1)
  "max_uses": 1,        // uses allowed per code; null = unlimited
  "prefix": "CLASS-"    // optional; sanitised to [A-Z0-9-_], max 16 chars
}
```
Or `{"class_id": "…"}`: one single-use code for each student in the class who has none yet. Each code then carries the `student` name.

Codes use an unambiguous alphabet (no `0/O`, `1/I/L`). Returns the list of created codes (201).

### `DELETE /tests/{id}/access-codes/{code_id}`
Revoke a code. Soft — the row is kept (sets `revoked = true`) so session history referencing it stays intact.

### `GET /tests/{id}/preview`
Return full test content with question details for admin preview — no session created.

### `GET /tests/{id}/export`
Export a test.
- No media → returns `quizbuilder_<slug>.json`
- Has media → returns `quizbuilder_<slug>.zip` containing `test.json` + `assets/`

### `POST /tests/import`
Import a test from a QuizBuilder JSON export (request body). Accepts both the **Simple** and
**Internal** content formats, with or without the `{test:{…}}` envelope, and a flat top-level
`questions[]` list (wrapped into one block). See
[question-types.md › Two authoring formats](question-types.md#two-authoring-formats-simple-vs-internal).

### `POST /tests/import-bundle`
Import a test from a ZIP bundle (`multipart/form-data`, field `file`). Re-uploads all media assets and remaps IDs.

### `POST /tests/import-csv`
Create a test from a CSV file (`multipart/form-data`, field `file`). The filename (without extension) becomes the test title. Expected header row: `type, prompt, options, correct_answer, points, tags, block`.
- `options` — pipe-separated for choice types, e.g. `Paris|London|Berlin`
- `correct_answer` — single value for MC/TF, comma-separated for MS (`A,C`), plain text for short_text
- `block` — optional block title to group rows (all rows share one block if omitted)

### `GET /tests/{id}/export-questions`
Export just the questions as a portable `questions.json` file.

### `GET /tests/{id}/practice-bundle`
Public endpoint — returns the test as a practice-bundle JSON for the mobile app. Only available when `practice_enabled` is `true` on the test (404 otherwise). `flashcards: false` means the questions need their choices, so the app doesn't offer Flashcard.

---

## Sessions (Taker API — no auth required)

### `GET /sessions/take/{link_token}/info`
What a taker sees before starting: `title`, `description`, `question_count`, `time_limit_minutes`, `access`, `allow_multiple_attempts`, `max_attempts`, `show_score`, `available` (inside the availability window now), `available_from`, `available_until`. 404 for an unknown or unpublished code.

### `GET /sessions/{id}/resume`
Pick an active attempt back up (after a reload or dropped connection). An attempt whose time ran out is handed in and answers 409. Returns the same payload as starting, in the same question and option order, plus `answers` (question id → saved value), `checked` (ids of questions whose answer was already shown: they can't change) and `seconds_left` (null = no limit). Count down from `seconds_left`, not from the device's clock. 409 once the attempt is submitted or out of time.

### `POST /sessions/take/{link_token}`
Start a new session. Returns all questions for the session.

**Access control** (enforced by the test's `access` setting):
- `open` — public; `taker_email` optional.
- `registered` — requires a valid Bearer token; the session is bound to that user. Returns **401** without one.
- `code` — requires `access_code` in the body matching a non-revoked code with uses remaining. Returns **403** otherwise; a successful start consumes one use.

**Attempt limits:** when `allow_multiple_attempts` is false (or `max_attempts` is reached) a repeat start returns **403**. Attempts are counted per logged-in user, per access code, or per `taker_email` — fully anonymous `open` takers (no email) are not limited.

```json
// Request
{
  "taker_email": "student@example.com",   // optional
  "access_code": "ABC123"                  // required only when access == "code"
}

// Response
{
  "id": "<session_uuid>",
  "test_id": "...",
  "status": "active",
  "expires_at": "2026-04-08T15:00:00Z",
  "show_correct_answers": "at_end",
  "questions": [
    {
      "id": "...", "type": "multiple_choice",
      "prompt_json": {...}, "options_json": [...],
      "points": 1, "order": 0,
      "block_title": "Section 1",
      "context_json": null
    }
  ]
}
```

### `PUT /sessions/{id}/answers/{question_id}`
Save or update a taker's answer (auto-save). Returns 204 No Content. 409 for an answer already checked, or once time is up.
```json
{"value": {"selected": "b"}}
```

### `POST /sessions/{id}/check/{question_id}`
Get immediate feedback for one answer. Only available when `show_correct_answers == "per_question"`.
```json
// Request
{"value": {"selected": "b"}}

// Response
{
  "is_correct": true,
  "needs_review": false,
  "auto_score": 1,
  "correct_answer": "b",
  "options_json": [...]
}
```

### `POST /sessions/{id}/submit`
Submit the session. Runs scoring. Returns the full result.

### `GET /sessions/{id}/result`
Re-fetch the result of a submitted session. No sign-in: whoever has the session id can read it, so `prompt_json`, `value` and the right answers are only sent when the test shows them (`show_correct_answers`). `404` for an attempt that was set aside or deleted, or whose test was deleted.

---

## Results

Requires `admin` or `manager` role.

Reviewers can read results and grade.

### `GET /results/overview`
One row per test: `submitted`, `in_progress`, `awaiting_review`, `avg_score_pct`, `pass_rate_pct`, `last_submitted_at`.

### `GET /results`
Attempts for one test, newest first. Query param: `test_id` (required). `source` is `online` or `paper`.

### `GET /results/questions`
Per-question statistics over submitted attempts. Query param: `test_id`. Each row: `answered`, `correct` (scored above 0), `needs_review`, `correct_pct` (of graded answers), in test order.

### `GET /results/scales`
Questions without a right answer. Query param: `test_id`. `people`; `areas` (`mean`, `min`, `max`, and `people` who answered all of that area: unfinished ones are left out); `questions` (how many chose each option, and the average); `comments` (texts of `long_text` questions worth 0 points).

### `GET /results/skills`
For tests with right answers. Query param: `test_id`. One row per skill: `skill`, `pct` (average of the people), `people`, `questions`. The skills are the questions' `tags` when they make 2 to 12 groups of at least two graded questions, otherwise the section titles under the same rule; if neither does, the list is empty.

### `GET /results/export/csv`
Download submitted attempts for one test as CSV. Query param: `test_id` (required). Columns: `taker, score_pct, passed, review_status, started_at, submitted_at, Q1…Qn, session_id` — each `Q` column holds the points earned, or `to grade`; for `scale`, the number of the chosen option. One more column per area, empty when that person left part of it unanswered, and one per skill (`Words (%)`). A `scale` whose options have no numbers gives the text of the chosen one.

### `GET /results/{session_id}`
One attempt with every answer in the order the taker saw them, including `points`, `manual_score`, `reviewer_comment` and `reviewed_at`. `skills` has `earned`, `points` and `pct` for each skill (`pct` is null while something waits to be graded).

### `DELETE /results/{session_id}`
Erase an attempt for good: answers, name and the photo of a paper sheet. `admin` or `manager`. A printed sheet can be scanned again, and an access code gets its use back. `204`.

### `PUT /results/{session_id}/answers/{question_id}/grade`
Award points to one answer: `{"score": 2, "comment": "optional"}` (0 … the question's points). Works for open answers and to override an automatic score. When no answer is left to grade, the attempt gets its final `score_pct` and `passed`, and `review_status` becomes `reviewed`. Returns the updated attempt.

### `POST /results/{session_id}/hand-in` · `/set-aside` · `/bring-back`
Close an unfinished attempt with its saved answers; take an attempt out of the results so the student can start again (`status: void`); undo that.

---

## Classes

Requires `admin` or `manager` role.

- `GET /classes`, `POST /classes` `{"name", "grade_max"}`, `GET|PUT|DELETE /classes/{id}`, `POST /classes/{id}/restore`
- `POST /classes/{id}/students` `{"names": "one per line"}` — numbering in front is dropped, names already there are skipped
- `PUT|DELETE /classes/{id}/students/{student_id}`, `POST …/restore`
- `GET /classes/{id}/grades` — tests and each student's best attempt; `GET /classes/{id}/grades.csv`

---

## Paper

- `POST /paper/tests/{test_id}/print` `{"class_id"}` or `{"copies": 30}`, plus `versions` 1–5, `photocopy` (one page of each version; every photo of a copy makes a new sheet), `look_alike` (only the answers move, no version on the page) and `blank_names` (with `class_id` and `copies`: people write their name) → `{"batch_id", "sheets"}`
- `GET`, `PUT /paper/tests/{test_id}/top` — what goes at the top of the page: `{"image": media id, "lines": [up to 3], "fields": [{"label", "value"}, up to 6], "note", "name"}`. An empty `value` prints a line to write on. `name` is the word for the name: null means "Name", and `""` prints no place for it (those sheets are never tied to a person). Each print keeps a copy. A test without one gets the header and field names of the last print
- `GET /paper/batches/{id}` — everything the print page needs; `DELETE` while no sheet has been read
- `GET /paper/tests/{test_id}/sheets` — state of each sheet: `printed`, `to_check`, `graded`
- `POST /paper/tests/{test_id}/pass` — a 12-hour token that only reads sheets of this test, for the phone
- `POST /paper/scan` (`multipart/form-data`: `file`, optional `code`, optional `again=true`) — reads one sheet. 422 with `{"code": "no_corners" | "several" | "no_code" | "not_image", "message"}` when the photo can't be used
- `GET /paper/sheets/{code}`, `DELETE` (a photocopy photographed twice), `PUT` with the marks an instructor settled and, for a sheet with a blank name, `student_id` or `name`, `GET /paper/sheets/{code}/photo`

---

## Media

### `POST /media`
Upload a file. Requires `admin` or `manager` role. `multipart/form-data`, field `file`.

Allowed types: `image/jpeg`, `image/png`, `image/gif`, `image/webp`, `image/svg+xml`, `audio/mpeg`, `audio/ogg`, `audio/wav`, `audio/webm`, `video/mp4`, `video/webm`, `video/ogg`

Max size: 50 MB

```json
// Response
{
  "id": "<uuid>",
  "filename": "word.mp3",
  "mime_type": "audio/mpeg",
  "size_bytes": 24601,
  "url": "/api/v1/media/<uuid>"
}
```

### `GET /media/{id}`
Serve a media file. Public endpoint (no auth). Supports HTTP range requests for audio/video streaming.

---

## Users

Requires `admin` role.

### `GET /users` — list users
### `POST /users` — create user
### `DELETE /users/{id}` — deactivate user (sets `is_active = false`)
### `POST /users/{id}/reactivate`
### `POST /users/{id}/password` — `{"password"}`; they choose their own at the next sign-in

---

## Live Game

Real-time competitive games are served under `/api/v1/live/`. See [live-game.md](live-game.md) for the full endpoint set, state machine, and scoring formula.

---

## Health

### `GET /health`
Returns `{"status": "ok"}`. Used by Docker Compose health checks.
