# QuizBuilder

**Questions for anything: practise, play, test, ask.** Write the questions once and use them on phones, on the big screen or on paper. Free, on your own computer, in English and Spanish.

**[▶ Try it now in your browser](https://mnavas.github.io/quizbuilder-page/play/)**: play a trivia night on the TV, practise, ask, print, or paste your own questions. Nothing to install and no account. Install the full version when you want every phone to answer.

| | |
|---|---|
| [**Study for an exam**](https://mnavas.github.io/quizbuilder-page/for/exam-practice.html) | University admission, GRE, SAT, a driving licence, a language. Your own question bank, with each answer explained, on screen or offline on your phone. |
| [**Courses and seminars**](https://mnavas.github.io/quizbuilder-page/for/courses-and-seminars.html) | See in a minute whether the room followed you, give the final test, and ask how it went. |
| [**Companies**](https://mnavas.github.io/quizbuilder-page/for/staff-training.html) | Inductions, safety, product knowledge, skills tests for hiring, and live quizzes at team meetings without a subscription. |
| [**Surveys and feedback**](https://mnavas.github.io/quizbuilder-page/for/surveys-and-field-work.html) | Questions with no right or wrong answer, averaged by area. Names are optional. |
| [**Trivia night**](https://mnavas.github.io/quizbuilder-page/for/trivia-night.html) | The TV shows the question, every phone is a buzzer. At home, in a bar or at a wedding. |
| [**Psychologists and interviewers**](https://mnavas.github.io/quizbuilder-page/for/questionnaires.html) | Your questionnaire on their phone, on paper read from a photo, or filled in by you as you talk. |
| [**Instructors**](https://mnavas.github.io/quizbuilder-page/for/teachers.html) | Games, spelling bees with sound, random questions each time, practice at home. And paper tests graded with your phone. |
| [**Clubs, churches, libraries, NGOs, researchers**](https://mnavas.github.io/quizbuilder-page/for/surveys-and-field-work.html) | Olympiads, youth groups, field questionnaires where there is no signal. |

**Start from an example:** trivia night, exam practice, course feedback, safety induction, team survey, observation form, skills practice and a party game are inside, under **Tests → Examples**.

It runs on your own computer, for as many people and tests as you like, and works without internet on your own Wi-Fi. Names and answers never leave it.

*En español:* preguntas para todo: practicar para un examen, jugar trivia en casa, tomar pruebas en un curso o en la empresa, hacer encuestas. En teléfonos, en la pantalla grande o en papel.

**[Website](https://mnavas.github.io/quizbuilder-page/)** · [En español](https://mnavas.github.io/quizbuilder-page/es/) · Coming from [Kahoot](https://mnavas.github.io/quizbuilder-page/for/kahoot-alternative.html)? · [Installation guide](https://mnavas.github.io/quizbuilder-page/pages/install.html) · [How to import questions](https://mnavas.github.io/quizbuilder-page/pages/examples.html)

| A live game on the big screen | Answering on a phone or computer |
|---|---|
| ![Live game](docs/screenshots/live.png) | ![Answering a test](docs/screenshots/student.png) |

| Opinions, added up by area | On paper, read from a photo |
|---|---|
| ![Results of a survey](docs/screenshots/opinions.png) | ![A test on paper](docs/screenshots/paper.png) |

![Your tests](docs/screenshots/tests.png)

---

## Quick start

### 1. Install

**Windows 10 or 11**

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it once.
2. [Download the ZIP](https://github.com/mnavas/quizbuilder/archive/refs/heads/main.zip), right-click it, choose **Extract All**, and put the folder where it can stay.
3. Double-click **install.bat** and answer its questions. If Windows says it protected your PC, click **More info**, then **Run anyway**.

**After that, on Windows:** open the folder, click its address bar, type `cmd` and press Enter. In the window that opens, type `quizbuilder start` (it prints the address to open), `quizbuilder stop` or `quizbuilder update`. After restarting the computer, just open Docker Desktop: the server comes back by itself, unless you had stopped it.

**Mac**

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it once. Then in Terminal:

```bash
curl -fsSL https://github.com/mnavas/quizbuilder/archive/main.tar.gz | tar xz && cd quizbuilder-main && ./quizbuilder install
```

**Linux**

```bash
git clone https://github.com/mnavas/quizbuilder.git
cd quizbuilder
./quizbuilder install
```

Python and Git are optional: without them the installer downloads what it needs.

The installer checks Docker, sets up passwords, generates a secret key, and starts the server.
Just answer two prompts: your admin email and password. Everything else is automatic.

### 2. Open in your browser

```
http://localhost:3000
```

Log in with the admin email and password you entered during setup.

---

## Daily commands

All commands are run from inside the `quizbuilder` folder.
On **Mac / Linux** prefix with `./` — e.g. `./quizbuilder start`.

| Action | Command |
|--------|---------|
| Start server | `quizbuilder start` |
| Stop server | `quizbuilder stop` |
| Restart | `quizbuilder restart` |
| View logs | `quizbuilder logs` |
| Check status | `quizbuilder status` |
| Update to latest | `quizbuilder update` |
| Save everything in one file | `quizbuilder backup` |
| Put a backup back | `quizbuilder restore <file>` |
| Forgot a password | `quizbuilder password` |
| Show network URLs | `quizbuilder hostname` |

---

## Access from other devices on your network

`quizbuilder start` prints two links: one for this computer (`http://localhost:3000`) and one
for every other device on your network (e.g. `http://192.168.1.20:3000`). Run
`quizbuilder hostname` (or `./quizbuilder hostname` on Mac/Linux) to see them again.

Starting with `docker compose up` instead? The web container prints the same two links once
it's ready; add `HOST_LAN_IP=<this computer's address>` to `.env` so it knows the network one.
It prints them when the container starts: if nothing changed, `docker compose up` keeps the
running containers and the links don't show again — `docker compose logs web` shows them.

Other people open that URL in their browser — no installation needed on their device.

---

## Documentation

Full documentation is in [`docs/`](docs/) — start with the [overview](docs/overview.md).
The [guide](docs/instructor-guide.md) walks through writing questions, playing, sharing, paper, surveys and results.

- [Getting started](docs/getting-started.md) — install, configuration, first run
- [Question types](docs/question-types.md) · [Scoring](docs/scoring.md) · [Data model](docs/data-model.md)
- [Live game mode](docs/live-game.md) · [API reference](docs/api-reference.md) · [Deployment](docs/deployment.md)

---

## License

Released under the [GNU General Public License v3.0](LICENSE).
