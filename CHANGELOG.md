# Changelog

## 0.10.0 — 2026-12-31

### The top of a printed test is yours
- **Header, fields and instructions**, in On paper → Top of the page: up to three lines and a picture; the fields you want, filled in or as a line to write on; and a text like "60 minutes. No calculators.". If you leave it empty, the page prints as before.
- **The name is a field too**: call it *Code* or *Team*, or remove it for an anonymous form. Then the phone doesn't ask whose sheet it is.
- It's remembered for each test, and a new one starts with the last header. It isn't included when you export a test, so a file you share doesn't carry your school's name.

## 0.9.0 — 2026-12-31

### A score for each skill
- **Tag the questions with their skill** and each person gets a score for each one, with everybody's average above the questions in Results. Two people with 81% can need very different help. Without tags, the titles of the sections are used. It's in the spreadsheet too.
- Two more examples: an **observation form** that family, tutor and psychologist fill in about the same child, and a **skills practice**. They are our own sentences, not a published test, and they don't diagnose anything.

### Privacy
- **Delete for good**, in the ⋮ next to each person: the name, the answers and the photo of the sheet.
- **The page at the end only receives what it shows.** Someone with the address of an attempt could read its answers without signing in, even when the test hides them, and after the attempt was set aside or the test deleted. If your test shows the right answers at the end, that page still has them.
- The guide explains how to use a code instead of a name.

### Smaller things
- A question whose answers have no numbers, like "Who are you to the child?", isn't added up. The spreadsheet has the answer in words.
- When someone leaves part of an area unanswered, you also see the average of what they did answer.

## 0.8.0 — 2026-12-31

### Surveys that read well
- **The average of each area is out of what people chose from**, like "3.8 out of 5", instead of "11.3 on a range of 3 to 15". Each person counts by what they answered: leaving one out no longer drops them from the area.
- **"I can't tell"**: one click adds an answer that isn't counted. Before, saving a question with an answer like that turned it into a zero.
- **Comments come out in the spreadsheet.** They were a "0". There is also a column with each person's average by area.

### Removed
- The 360 review example. A fair 360 needs separate groups and real anonymity, and QuizBuilder doesn't have them. Tests you already made keep working.

## 0.7.3 — 2026-12-30

- The Practice app tab links to the Android app: the newest version, straight from GitHub. The button next to it copies the link, to send it to whoever will practise.

## 0.7.2 — 2026-12-30

- **Turning on the practice app asks if the questions work without their choices.** A flashcard shows only the question, and "Which of these…?" makes no sense that way. If you say no, the phone app (1.1.0) doesn't offer Flashcard. You can change it later in the Practice app tab. The mark goes with the test when you export, import or duplicate it.

## 0.7.1 — 2026-12-30

### Fixed
- **Copy buttons work on your network.** Browsers don't let a page opened as `http://192.168…` use their usual way of copying, so nothing was copied although the button said so.
- **Give each person a random selection** works in tests with a single section: it picks that many questions. It used to be ignored, so a test set to 5 of 1000 asked all 1000.
- Questions with "All of the above" keep the order of their answers when the answers are shuffled.

## 0.7.0 — 2026-12-30

### Several versions of a paper test, ready to photocopy
- **Up to 5 versions that look the same**: the same questions in the same order, with the answers in other places. Nothing printed says there are versions. The right letter of a question differs between versions while there are letters left, so a copied letter is wrong.
- **Photocopy them**: print one of each version and copy it as many times as you want, without knowing who will come. Each photo counts as one more person. If a sheet looks photographed twice, the phone asks.
- **Or print one for each person**, with the name or blank to hand out in any order.
- After each photo you see the name as it was written. Type it, or choose it from the group and the grade goes to the grade book.
- Scanning the code on a sheet shows seven random letters: nothing about the version or the answers.
- The answer sheet and the questions come out together, ready to staple. On short tests the questions start under the answer sheet. A blank page can be added after each exam, for printing on both sides.
- The print page lists the questions whose answers can't move (true or false, "all of the above").

### Fixed
- Sheets without names came out of the printer with all the A versions first, so neighbours got the same one. They now alternate.

## 0.6.1 — 2026-12-30

### Use it without installing
- The website now has a [version that works in the browser](https://mnavas.github.io/quizbuilder-page/play/): practise, play in teams on the TV, pass a tablet around, print, or send a quiz as a link. What you write stays in that browser. "Save as a file" there opens here with **Tests → Import**.
- A page for each kind of use, in English and Spanish.

### Fixed
- Pasting questions: **(T)** at the end of a sentence is now a true or false question, as the example on the screen says. It came in as an essay; only (True), (F), (V) and the like worked.

## 0.6.0 — 2026-12-30

QuizBuilder is for anything made of questions, not only for grading a class. This version adds what was missing for that.

### Questions with no right or wrong answer
- New kind of question, **Opinion or scale**, for surveys, 360 reviews, course feedback and questionnaires. Before, every question needed a right answer and everybody got 0%.
- Each answer has a number, and questions are **added up by area** (Teamwork, Service…): one total per person, and the average of everybody. Numbers can be reversed. People answering never see them.
- They work on screens and **on paper read from a photo**, and can be mixed with graded questions without changing the percentage.
- An essay worth **0 points** is a comment: nobody has to grade it, and all of them appear together in Results.
- The spreadsheet has one column per area.

### Ready-made examples
- **Tests → Examples**, in English and Spanish: trivia night, practice for an exam, course feedback, safety induction, 360 review, team survey, and "How well do you know…?" for parties.

### Words for everyone
- The screens no longer assume a classroom: *students* are **people**, *classes* are **groups**, *Share with students* is **Share**, and nobody taking a test is told about "your teacher".
- The page to start a test says that the name is optional when it is.

### Fixed
- On a shared tablet or computer, opening the link again showed the previous person's result, and nobody else could start. **Next person on this device** clears it.

## 0.5.0 — 2026-12-29

From a list of questions to finished grades, without internet: on screens, as a live game, or **on paper that your own phone grades**. In English and Spanish.

### Before you update
- `./quizbuilder update` now makes a full backup first. Coming from 0.4.0, make one with the new command: `git pull`, then `./quizbuilder backup`, then `./quizbuilder update`.
- **Some old grades will change, because they were wrong.** Reading passages and section breaks counted as questions nobody could answer, so a perfect student could get 50%. Finished attempts are recalculated during the update.
- **Partial credit changed.** A wrong box now takes away what a right one gives (never below 0). Before, ticking every box earned full marks. Attempts already graded keep their score.
- Port 8000 (the API) now answers only on the computer itself. Students and phones use port 3000, as always. If another program on your network calls port 8000, set `API_BIND=0.0.0.0` in `.env`.

### On paper
- **On paper** tab: print the question papers and one answer sheet per student, with their name on it. Up to four versions with the questions and answers in a different order.
- **Connect my phone**, point the camera at the code, and take one photo per sheet. The grade appears in a moment. No app to install, no internet: the reading happens on your own server.
- A mark that isn't clear is never guessed: you see the piece of the photo and decide.
- Written answers are graded in Results as always.

### Classes
- Paste a list of names to make a class. Every test on paper, or taken with a personal code, lands in its **grade book**, on the scale you choose (10, 20, 100…), with a spreadsheet to download.
- Access codes per class: each code knows whose it is.

### Making tests
- **Paste questions** copied from Word, a PDF or a message; the right answer is marked with an asterisk.
- Short answers accept several spellings, and can ignore accents.
- Changing a right answer or its points corrects the grades already given, and says how many changed.
- Fixed: opening and closing times were hours off, depending on the time zone.
- Fixed: a picture inside a question only showed on the instructor's computer. Pictures already in your tests show too.
- Fixed: downloading a test left out its pictures and recordings.
- Fixed: a file that gave a single answer as a list lost its right answer. Those questions get it back; to correct attempts graded meanwhile, change the answer and change it back.
- Fixed: question numbers could start anywhere but 1.

### Taking a test
- The time limit counts on the server: a phone with the wrong clock no longer loses time, and an attempt left open is handed in with what was saved.
- An answer already checked can't be changed afterwards.
- The explanation, the points and the instructor's comment now appear with the result.

### Results
- Hand in for a student, continue on another device, or set an attempt aside so they can try again.
- The spreadsheet opens with accents in Excel, works with titles in any language, and can't run formulas typed as a name.

### Live game
- Several phones no longer get errors when the time ends; a double click no longer skips a question; people can join late.
- Only instructors can run a game. Before, a student account could, and see the answers.

### Running it
- `backup`, `restore` and `password` commands.
- Instructors stay signed in while they work (it used to end after an hour). Guessing passwords gets slower after six tries.
- **Users**: plain names for what each person does, new password, close and reopen an account.
- The instructor's pages work on a phone.
- Up-to-date versions of everything it's built on (Next.js 16, React 19, FastAPI), closing known security holes.

## 0.4.0 — 2026-12-18

A new look: **honey & ink**. QuizBuilder now has its own identity instead of stock grey.

- **Theme.** Warm neutrals with honey-gold accents, a faint honeycomb texture, soft shadows, and a display font (Bricolage Grotesque) for titles and questions. Codes and links use JetBrains Mono. One drawn icon set replaces the emoji.
- **Dark sidebar** with a glowing marker on the current page.
- **Sign-in** is split: a dark stage with floating sample cards (a question, a live PIN, a score) beside the form.
- **Tests list.** Each test gets its own colour tile, the rows lift on hover, and the "answers to grade" notice is a honey banner with **Grade now**.
- **A test's page.** Bigger title, icon tabs with a honey underline, and Overview cards with coloured icon tiles (honey = share, iris = live game, lagoon = practice app).
- **Students.** Questions in large type, each answer letter in its own colour until picked, a honey progress bar, a review grid, and a score ring that fills up. A score of 80% or more gets confetti.
- **Live game.** Dark stage with drifting glows, a big honey PIN, players popping in, a glowing countdown, and QuizBuilder's own answer colours: honey, lagoon, iris and coral (no longer red, blue, yellow and green).
- Motion respects the system's "reduce motion" setting.
- README now shows screenshots.

## 0.3.1 — 2026-12-18

- **Opening a test is safe in front of the class.** A test now opens on a new **◎ Overview** tab: how it's used (open to students and its code, handed in, live games, practice app), a **Grade now** banner when answers wait, and one button per use. It never shows the questions or answers; those stay on the **Questions** tab. A test with no questions yet still opens on Questions.
- **"Assign" is now "Share with students"** — the tab, the list filter and the row chip (**🔗 Open to students**). Old `?tab=assign` links still work.

## 0.3.0 — 2026-12-18

Tests were too packed: every row carried Edit, Results, Share, Publish and a long menu, and the settings for every way of using a test sat on one page. Now a test is made once and each way of using it has its own place.

### A test's page: one tab per use
- **Questions · 📝 Assign · 📊 Results · 🎮 Live game · 📱 Practice app.** Each tab holds only the buttons and settings for that use. The tab is in the address (`?tab=assign`), so links can go straight to it.
- **Assign** — **Open it to students** gives the code, link and QR right on the page (no dialog); **Close it** stops new students (with Undo) and keeps the same code for next time. Only the settings for taking it on your own live here (who, instructions, time and attempts, question order, scoring), plus access codes when the test uses them.
- **Results** — the students, grading and question stats moved here from the Results page. The sidebar's **Results** is now the list of every test with attempts; old `/results?test_id=…` links forward to the tab.
- **Live game** — starts straight from the tab, without publishing first, and says how many questions will be played.
- **Practice app** — the on/off switch, the QR code with three steps for students, and **Download the file** for classes without network.
- Under the questions, **Ready? Pick how you'll use it** points a newcomer to the three uses.
- The header keeps only the title, the save status, **Preview** and a ⋮ menu (Duplicate, Download a backup, Delete with Undo).

### Tests list
- A row is the title, the question count and chips saying how it's used: **✎ to grade**, **📝 Assigned · handed in · average**, **● taking it now**, **🎮 Played live 2×**, **📱 On the practice app** — or *Not used yet*. Click the row to open the test; click a chip to jump to that tab.
- Filters by use instead of Published / Drafts: **All · 📝 Assigned · 🎮 Live games · 📱 Practice app · Not used yet** (empty ones are hidden).
- The row ⋮ menu is down to Preview, Duplicate, Download a backup and Delete.

### API
- `POST /tests/{id}/unpublish` closes a test to new students and keeps its code.
- The test list includes `live_game_count` and `last_live_at`.

### Fixes
- Startup links: `./quizbuilder start`, `restart`, `update` and `hostname` print both **On this computer** (`http://localhost:3000`) and **On your network** (`http://192.168.x.x:3000`). Before, they could print only `127.0.1.1`, an address no other device can open. The web container prints the same two links when it's ready (set `HOST_LAN_IP` in `.env` when not using the launcher).
- Sign-in: a wrong password now says so instead of silently reloading the page.
- The web container's health check passes, and image errors in its log are gone.

## 0.2.0 — 2026-12-17

A pass over the whole app for instructors and students, following the project's UX principles.

### Instructors
- **Tests page**: one main button per test — *Add questions* when empty, *Publish* for a draft, *Share* once published. Each test shows how many handed in, the average, who is taking it right now and a **✎ to grade** link. Filters (All / Published / Drafts), one **Import** menu, and drop files anywhere on the page to import them.
- **Delete has Undo** instead of a "delete permanently?" dialog (tests were already only marked deleted).
- **Share dialog**: the code, the direct link and a QR code in one place, **Show big** for a projector, access codes and the practice-app QR as tabs, and a warning when links point at `localhost`.
- **Test editor** rebuilt: saves by itself a moment after every change (Ctrl+S saves at once) and stays on the page; a new test gets its own address on first save. Questions and Settings are separate tabs.
  - Pick the question kind from friendly names (Multiple choice, Checkboxes, True / false, Short answer, Essay…). Click the circle next to the right answer; answers get letters automatically; Enter adds the next answer.
  - True/false is two buttons, not an options list. *Save & add another*, Ctrl+Enter to save, Esc to cancel, clear messages when something is missing.
  - Each question row shows its kind, its right answer ("✓ B") and points; removing a question has Undo.
  - "Blocks" are now **sections**, with an optional shared reading text, audio or video.
  - Settings in plain words, grouped: who can take it, time and attempts (multiple attempts can now be set), question order, scoring and feedback, practice app. "Random draw" is labelled correctly: it picks sections, not questions.
- **Results** rebuilt: an overview of every test; per test, summary cards, a student list with filters, **grading** of essays and open answers (pick the points, optional comment, J/K to move between students; *Change points* overrides any score), per-question statistics, and a spreadsheet download with one column per question.
- **Play live in class** asks for the time per question. The host screen shows the QR next to the PIN, has full screen (F) and keyboard control (Space), and closes a question by itself when time is up or everyone has answered.
- Press **?** on any screen for its keyboard shortcuts.

### Students
- Before starting: the test's title, description, number of questions and time limit, and only the fields that test needs (name, access code, or sign-in).
- Answers save reliably: one save queue per question, retried when the connection drops. Previously a save could be silently dropped while another was in flight.
- **Reloading resumes** the same attempt with its answers. Reloading after handing in shows the result again.
- When time runs out the answers are handed in automatically (no confirmation box).
- Keyboard: A–D / 1–4 to choose, T / F for true/false, Enter or → for next.
- A **review screen** before handing in shows skipped questions.
- A clearer result: score ring, pass/fail, how many were right, and what is still waiting for the instructor.
- Live game: the phone shows which answer you picked.

### Phone app
- True/false questions can be answered (they had no buttons before) and are checked correctly.
- Items that can't be practised on a phone (essays, reading passages, section breaks) are left out of study sessions instead of blocking them; listen/watch prompts get *Continue*.
- After a session: **Practise the N I missed**, or start over with a fresh shuffle.
- The add buttons are labelled (*Scan QR*, *Open file*) and the scanner says what to point at.

### Fixes
- True/false questions created by the old editor (answer stored as "A"/"B") were always scored wrong; scoring now understands both forms (web, live game and phone app).
- A blank essay is scored 0 at once instead of waiting for an instructor.
- "Show correct answers: after I grade" now works.
- The results CSV download failed (it called an undefined address without signing in).
- Results showed the wrong status names; answers in results now appear in the order the student saw them.
- Shuffled answer choices keep their order when an attempt is resumed.
- The Settings page caused a React hydration error.
- The sidebar no longer scrolls away on long pages.

### API
- `GET /tests` includes activity counts; `POST /tests/{id}/restore`.
- `GET /sessions/take/{code}/info`, `GET /sessions/{id}/resume`.
- `GET /results/overview`, `GET /results/questions`, `PUT /results/{session}/answers/{question}/grade`.
- The web app's API proxy target can be set with `API_INTERNAL_URL` (default `http://api:8000`).
