# QuizBuilder — Overview

QuizBuilder is a self-hosted tool for anything made of questions: exam practice, class and course tests, staff training, trivia nights, surveys, 360 reviews and questionnaires. Questions are written once (text, formulas, images, audio, video) and used through a link, as a live game, on paper read from photos, or offline in the practice app. No data leaves the host.

---

## Architecture

```
┌────────────────────────────────────────────────────────┐
│                    Docker Compose                      │
│                                                        │
│   ┌──────────────┐   ┌──────────────┐   ┌──────────┐  │
│   │  web :3000   │   │  api :8000   │   │  db      │  │
│   │  Next.js 16  │──▶│  FastAPI     │──▶│ Postgres │  │
│   │  App Router  │   │  SQLAlchemy  │   │ 15       │  │
│   └──────────────┘   └──────┬───────┘   └──────────┘  │
│                             │                          │
│                      ┌──────▼───────┐                  │
│                      │ media volume │                  │
│                      │ /data/media  │                  │
│                      └──────────────┘                  │
└────────────────────────────────────────────────────────┘
```

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, Tailwind CSS, Tiptap |
| API | FastAPI, SQLAlchemy (async), Alembic, Pydantic |
| Database | PostgreSQL 15 |
| Reading answer sheets | OpenCV, on the server (`app/omr.py`) |
| Languages | English and Spanish: `web/src/lib/i18n.ts`, `es.ts`; `npm run lint` fails when a sentence has no Spanish |
| Auth | JWT (HS256) — access token (60 min) + refresh token (30 days) |
| Storage | Local filesystem via Docker volume; served with HTTP range support |
| Deployment | Docker Compose |

---

## Key Concepts

| Concept | Description |
|---|---|
| **Tenant** | Top-level isolation unit. All data is scoped to a tenant. |
| **Test** | A collection of ordered Blocks, each holding Questions. |
| **Block** | A group of questions with optional shared context (passage, audio, image). |
| **Question** | A reusable item — prompt, options, correct answer, explanation, points. |
| **Class / Student** | A list of names with a grade book, called a *group* on screen. They are not user accounts. |
| **Area** | What `scale` questions add up to: one total per person, no percentage. |
| **Session** | One attempt by one taker on one test, on screen or on paper. |
| **PaperSheet** | One printed answer sheet: whose it is, its version, its photo and what was read. |
| **Answer** | A taker's response to one question within a session. |
| **MediaFile** | An uploaded image, audio, or video file stored on the local volume. |

---

## User Roles

| Role | Capabilities |
|---|---|
| `admin` | Full access — manage users, tests, questions, results |
| `manager` | Create/edit tests and questions; view results |
| `reviewer` | View and grade open answers |
| `candidate` | Registered taker — can log in and take `registered`-access tests; no admin capabilities |

Takers on `open` and `code` tests are **not** user accounts — they are identified only by an optional email (and an access code) on the Session. Only `registered`-access tests require a logged-in `candidate` account.

---

## Documentation Index

| File | Contents |
|---|---|
| [getting-started.md](getting-started.md) | Installation, environment variables, first run |
| [requirements.md](requirements.md) | Original product requirements (v0.1 — see status notes within) |
| [data-model.md](data-model.md) | Database models and relationships |
| [question-types.md](question-types.md) | All question types, encoding, and the Simple vs Internal formats |
| [scoring.md](scoring.md) | Scoring engine, review flow, result disclosure |
| [live-game.md](live-game.md) | Real-time competitive game mode |
| [api-reference.md](api-reference.md) | All HTTP API endpoints |
| [deployment.md](deployment.md) | Production setup, nginx, volumes |

Mobile practice app docs live under [`../mobile/docs/`](../mobile/docs/): `architecture.md`, `build.md`, `bundle-format.md`.
