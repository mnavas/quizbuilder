# QuizBuilder

For teachers: from a list of questions to finished grades, without internet.

- **On paper, graded by your phone.** Print the test, photograph the answer sheets, done. No app, no student devices.
- **On screens.** Students open a link or type a code; written answers wait for you.
- **Live.** A quiz game on the projector, with phones as buttons.
- **To practise.** Download it to study offline.

It runs on your own computer, for as many students and tests as you like. Names and grades never leave it. In English and Spanish.

*En español:* pruebas para tu clase en pantallas, en vivo o en papel que calificas con tu teléfono, sin internet y en tu propia computadora.

**[Installation guide →](https://mnavas.github.io/quizbuilder-page/pages/install.html)** · [Examples](https://mnavas.github.io/quizbuilder-page/pages/examples.html) · [Website](https://mnavas.github.io/quizbuilder-page)

![A test on paper: print it, connect your phone, see the grades](docs/screenshots/paper.png)

![Your tests](docs/screenshots/tests.png)

| A student taking a test | A live game on the big screen |
|---|---|
| ![Student view](docs/screenshots/student.png) | ![Live game](docs/screenshots/live.png) |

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

Students open that URL in their browser — no installation needed on their device.

---

## Documentation

Full documentation is in [`docs/`](docs/) — start with the [overview](docs/overview.md).
Teachers: the [teacher guide](docs/teacher-guide.md) walks through classes, making a test, giving it on screen or on paper, and grading.

- [Getting started](docs/getting-started.md) — install, configuration, first run
- [Question types](docs/question-types.md) · [Scoring](docs/scoring.md) · [Data model](docs/data-model.md)
- [Live game mode](docs/live-game.md) · [API reference](docs/api-reference.md) · [Deployment](docs/deployment.md)

---

## License

Released under the [GNU General Public License v3.0](LICENSE).
