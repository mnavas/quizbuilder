# Teacher guide

How to make a test, get it to students, and see how they did.

## 0. Make your class (once)

**Classes → New class**, then paste your students' names, one per line, straight from a spreadsheet. Set the scale your school uses in **Grades out of**. From then on, tests printed for the class or taken with personal codes fill its grade book by themselves. Click a name to correct it; **Spreadsheet** downloads the grades.

## 1. Make a test

**Tests → + New test** (or press **N**).

- Type the title at the top. The test saves itself a moment after every change — the bar at the top says *✓ All changes saved*. **Ctrl+S** saves right away.
- Pick the kind of question: multiple choice, checkboxes, true/false, short answer, essay, reading passage or section break.
- Type the question, then the answers. **Click the circle next to the right answer** (for checkboxes, tick every right one). Press **Enter** in an answer to add the next one; **Backspace** in an empty answer removes it.
- **Save & add another** keeps the same kind of question open for the next one. **Ctrl+Enter** saves, **Esc** closes.
- Drag the ⠿ handle to reorder. Hover a question to duplicate (⧉) or remove (✕) it — a removed question can be brought back with **Undo**.

### Paste a test you already have

**Paste questions** turns text copied from Word, a PDF or a message into questions. Put an asterisk before each right answer:

```
1. What is the capital of Ecuador?
a) Guayaquil
*b) Quito
c) Cuenca

2. Chimborazo is a volcano. (T)

3. What sugar do plants make?
Answer: glucose
```

You see what was understood before adding anything.

### Short answers

Write one accepted answer per line. Capitals, extra spaces and a final full stop never matter; accents don't either unless you turn that off. With no accepted answer, you grade each one.

### Corrected the key?

Change the right answer or the points at any time: grades already given are corrected, and you're told how many.

### Sections

**＋ Add section** groups questions. A section can have a title and a shared reading text, audio or video shown above every question in it. Sections are also what **Give each student a random selection** picks from (Share with students → Question order).

**Preview** shows the test as a student sees it, with the right answers highlighted.

## 2. Choose how to use it

A test is a set of questions; you can use the same questions in more than one way. Each way has its own tab on the test's page, with only the buttons and settings it needs. Under the questions, **Ready? Pick how you'll use it** takes you to them.

Clicking a test opens its **◎ Overview**: what the test is being used for, with a button for each use. It never shows the questions or answers, so it's safe to open with the projector on. The questions only appear on the **Questions** tab.

| Tab | What it's for |
|---|---|
| **🔗 Share with students** | Students take it on their own devices with a code or link, and get a score |
| **📖 On paper** | Print it and grade the answer sheets with your phone |
| **📊 Results** | Scores of students who took it, and grading |
| **🎮 Live game** | Play it in class on the big screen |
| **📱 Practice app** | Students study it offline on their phones |

### 🔗 Share with students — they take it on their own

**Open it to students** gives the test a short code (e.g. `TZWPVB`). The tab then shows:

- **Test code** — students open `your-server/join` and type it.
- **Direct link** — paste it in your class chat or email.
- **QR code** — **Show big** fills the screen for a projector.

**Close it** stops new students from starting (anyone already in can still hand it in). Opening it again keeps the same code.

The settings below are only about taking it on your own:

| Card | What it decides |
|---|---|
| Who can take it | Anyone with the link · with an access code · signed-in users only; optional opening and closing times. With access codes, an **Access codes** card appears to make one per student |
| Before they start | Instructions shown on the start page |
| Time and attempts | Time limit (the test hands itself in when time runs out); more than one attempt |
| Question order | Shuffle questions, shuffle answer choices, random selection of sections |
| Scoring and feedback | Pass mark, whether students see their score, when they see the right answers, how checkbox questions score |

If the links say `localhost`, set the address students use in **Settings** (sidebar) first.

For a class, choose **With an access code** and pick the class: each student gets a code that already knows their name.

### 📖 On paper — no student devices needed

1. Choose the class and how many versions, then **Prepare the pages**. Print the answer sheets (each has a student's name: don't photocopy them) and one question paper of each version to photocopy. The page tells you how many of each. Tick **Answer key** for your own copy.
2. Students fill the whole circle with a dark pen or pencil.
3. **Connect my phone** and point your phone's camera at the code. Take one photo per answer sheet, from above, with the four black corners in it. Phone and computer must be on the same Wi-Fi; internet isn't needed.
4. The grade shows at once. If a mark isn't clear, you see it and choose. Click a graded student in the list to compare the photo with what was read.

A sheet holds up to 100 questions with up to 5 options. Essays and short answers are written on the question paper; give those points in **Results**. If the square code can't be read, type the seven letters under it.

### 🎮 Live game — play it in class

No need to open the test to students first. Pick the time per question and **Start a live game**; the lobby opens in a new tab for the projector, and students join with the PIN on their phones. Only multiple-choice and true/false questions are played — the tab tells you how many that is.

### 📱 Practice app — study offline

Turn on **Let students download it to the app**. Students scan the QR code with **Scan QR** in the QuizBuilder app and practise offline; nothing is scored or sent back. The app carries the right answers, so don't leave it on while the same test is open for a grade. No network at school? **Download the file** and send it to them instead.

## 3. While students take it

Students see the title, number of questions and time limit before pressing **Start**. Their answers save as they go — if a tab closes or the connection drops, opening the link again continues the same attempt. Before handing in, they get a review screen showing any question they skipped.

They can answer with the keyboard: **A–D** or **1–4** to choose, **T/F** for true/false, **Enter** for the next question.

## 4. Results and grading

On the **Tests** page each test shows how it's being used: **🔗 Open to students** with how many handed in and the average, **🎮 Played live**, **📱 On the practice app**, and **✎ to grade** when essays (or short answers with no accepted answer) are waiting. Click one of those to jump straight to that tab; the filters above the list show only tests used one way.

A test's **📊 Results** tab (the sidebar's **Results** lists every test with attempts):

- **Students** — everyone's score. Filter to **To grade**, click a student and give points to each open answer (pick 0, 1, 2, …), with an optional comment. **J / K** move to the next / previous student. When every answer is graded, the score and pass/fail are final. **Change points** overrides any automatic score.
- **Questions** — how each question went. One that most students got wrong may be unclear.
- **Download spreadsheet (.csv)** — one row per student, one column per question.

The **⋮** next to a student:

- **Continue on another device** — a link that opens their unfinished attempt, answers included, when a phone dies.
- **Hand it in for them** — closes it with the answers saved so far.
- **Set aside, so they can try again** — it stops counting. **Bring it back** undoes it.

Blank essays are scored 0 automatically, so they never wait for you.

## Keyboard shortcuts

Press **?** on any screen for its list.

| Where | Keys |
|---|---|
| Tests | **N** new test · **/** search |
| Editor | **N** add question · **Ctrl+S** save · **Ctrl+Enter** save question · **Esc** close question |
| Results | **J / K** next / previous student · **Esc** close |
| Student test | **A–D / 1–4** choose · **T / F** true/false · **Enter / →** next · **←** back |
