# Changelog

## Edit an item, remove a class, move it back (2026-12-27)

Three gaps in v1, closed. Sid picked the rules marked (Sid) on 2026-12-27.

- **Edit:** an opened date now has "Edit", with its date, type, weight and hours in one form. Each field shows its own error. Saving shows a toast with Undo. An item with no date yet gets "Edit" once it has a date.
- **Hours** are regular time, and the plan adds extended time on top (Sid). They take 0.25 to 60 in quarter hours, and start at the usual number for the type. They stay in this browser (`spartan.itemHours`) and are never sent.
- **Remove a class** on the upload screen, with Undo. The server hides the class at once and erases its names, dates and sentences after the Undo time, within about 15 minutes (Sid). An empty row stays for up to a day, so a removed class still counts toward the 10 uploads a day (Sid).
- **Erased means gone from the file too:** SQLite overwrites deleted text (`secure_delete`) and the database file is rewritten after each erase (`VACUUM`).
- **Started early:** items moved by "Spread it out for me" are listed under the warning, each with a "Move it back" button (Sid).
- **Upload counts** now say "7 dates found, 4 need one from you". Before, items without a date were counted as dates.
- **A failed Undo keeps its button,** so it can be tried again.
- **API:** `PATCH /api/items/{id}` also takes `type` and `weight`. New: `DELETE /api/syllabi/{id}` and `POST /api/syllabi/{id}/restore`. Migration 003 adds `syllabi.removed_at`.
- The privacy page says what removing a class erases, and when.
- Tests: 871 Python tests (up from 779) and 71 JS tests (up from 58). Also checked by hand in a browser at phone, tablet-size and laptop widths, light and dark, and with the server unreachable.

## Calendar export (2026-11-28)

The plan screen now has "Put it in your calendar" with a "Download calendar file" button. Sid picked each choice below on 2026-11-28.

- **What's in the file:** one all-day event for each day with study planned ("Study 4 hrs: BIOL 30 Lab report 4, CS 146 Midterm"), with each item and its time in the notes. Each due date gets its own all-day event ("Due: BIOL 30 Lab report 4"), with its type, weight, class and the sentence from the syllabus in the notes. Everything from today on, not just the five weeks on screen.
- **Reminders:** a study day reminds at 9 am that day. A due date reminds at 9 am the day before. Google Calendar may drop reminders from an imported file; Apple Calendar and Outlook keep them.
- **Button and steps:** the button says "Download calendar file", since the file works in Google, Apple and Outlook. Two lines under it say how to import: into a new "Spartan Planner" calendar on Google, or by opening the file on Apple or Outlook. A third line says to delete that calendar and import a new file after changing the plan.
- **Fixed event IDs:** each event keeps the same ID when the plan changes, so calendars that support it update the event instead of adding a copy.
- **Made in the browser** (`frontend/js/plan/ics.js`): the study hours include the extended time, so the file is never sent to the server. Pressing the button makes no request.
- Tests: 58 JS tests (up from 52), 779 Python tests.

## Day view (2026-11-28)

Asked for by a tester: a way to see the load per day. Sid picked each choice below on 2026-11-28.

- **In the warning:** under "Hey! Nov 30 to Dec 6 is stacked." are that week's seven days. With nothing stacked, the calm note shows this week's days.
- **Under Your weeks:** each week's label is now a button. It opens that week's days under the chart, or closes them.
- **Each day** shows its date, a bar of planned hours by class, the hours ("13h", "Free"), and how many things are due. A dashed line marks a day's share of your free hours (a seventh of the week). A day over that share by half an hour or more gets the warning triangle and counts as "Heavy". The key under the days says so in words.
- **Tap a day** to see what is due that day (class chip and title) and what to study, with times. Days before today are greyed out and can't be opened.
- All the math is in the browser (`weekDays` in `frontend/js/plan/build.js`) and nothing new goes to the server, same as the rest of the plan.
- An opened day or week fades in once; the day bars grow with the week bars. Both are off under reduced motion.
- Tests: 52 JS tests (up from 49).

## Fixes from the first live test (2026-11-28)

Five things found by running five sample syllabi through the live site. Sid approved each rule below on 2026-11-28.

- **Dates that differ by section.** When Claude splits one deadline by section ("Midterm (Section 01)" on Feb 24, "Midterm (Section 02)" on Feb 25), the app now merges it back into one "Midterm" with no date, so it lands in "need a date from you" with the sentence that shows both. If every section has the same date, that date stays. A section label has to start with a digit, so a title like "Second essay" is never touched. (`backend/services/postprocess.py`)
- **"Spread it out for me" only when it helps.** It is now offered only for an item whose earlier start takes at least half an hour out of the stacked week and pushes no other week over. A week that was already over may not grow. Among those, it picks the item that frees the most hours. This also fixes the problem seen on Nov 20, where a spread pushed the week before over its free hours. (`frontend/js/plan/build.js`)
- **When nothing can be spread,** the warning says so instead: "Every week before it is full too, so I can't spread this out. If you can free up more time that week, update your hours." It has a "Change my hours" link.
- **The tip names the class:** "Starting ENGL 1B's Reflective portfolio early would help most." It used to say only "Final exam", with four finals on the plan.
- **"32 hrs over"** under a stacked week's bar, instead of "Over 32".
- **The Undo toast stays 12 seconds**, up from 7. It still stays while it is hovered or focused.
- Tests: 779 Python tests (up from 772) and 49 JS tests.

### Seen but not changed

- With four or more classes, the class colors repeat (BIOL 30 and HIST 15 were both blue). The brief says the three colors cycle, and the legend and tabs always show the class name.

## Hosting on Railway (2026-11-17)

What the app needs to run at a public link.

- `Dockerfile` and `.dockerignore`: Railway builds the image from these. Python 3.13, only `backend/` and `frontend/` go in, and the start command reads Railway's `PORT`. Railway's own config file is being retired on 2026-12-01, so it isn't used.
- `GET /health` for Railway's deploy check.
- The database path defaults to `/data/spartan.db` in the image, which is where the Railway volume gets mounted, so a redeploy doesn't wipe it.
- Behind Railway's proxy, the upload limit per network now uses the visitor's own address from the `X-Real-IP` header (`TRUST_PROXY=1`, set in the image). Before this, every tester would have shared one limit of 50 uploads a day. The address is still never stored or logged.
- Browser safety headers on every response: a content policy that allows only the app's own files and Google Fonts, no framing, no type sniffing, and HTTPS-only on the live site.
- Frontend files are now sent with `Cache-Control: no-cache`, so a browser picks up a new version after a deploy instead of running an old copy.
- The interactive API pages (`/docs`) are off on the live site (`APP_ENV=production`, set in the image).
- A plain-words privacy note at `privacy.html`, linked from the footer: what is kept, what isn't, that syllabus text goes to Anthropic, that the app can be wrong, and how to ask for deletion with the browser ID.
- Tests: 772 offline tests, up from 746.

### Not checked

- The Docker image has not been built on this PC (Docker isn't installed). The first Railway deploy is its first build.
- Railway's docs do not say whether a visitor can fake the `X-Real-IP` header. The limit it feeds is only a cost guard.

### Not in yet (from the old Build 4 prompt)

- The event log, the data checks and the analysis notebook.
- A way to delete one browser's data without opening the database by hand.

## The plan screen (2026-11-17)

The plan itself: what to do today, which week is stacked, and hours per week by class.

- **Countdown** in the avatar's bubble: "4 weeks until finals." It counts to the first exam with "final" in its title, or the first exam when none is called a final.
- **Up next:** one task for today under its class tab, with the time it should take, Done and Not today (D and N on a keyboard), dots for how much of today is done, and Undo on both.
- **Crunch warning:** "Hey! Nov 30 to Dec 6 is stacked." with the hours of work against the hours free, the item that would help most to start early, and one action, "Spread it out for me", which starts that item a week sooner. With no stacked week it says so.
- **Your weeks:** bars of hours per week, stacked by class color, a dashed line at the free hours, and each week in words (Chill, Busy, Over 7). The bars grow once.
- The dates screen now leads to the plan ("See my plan"), and the header has a link between the two.
- **Privacy:** all of this math runs in the browser (`frontend/js/plan/build.js`). The plan screen only reads classes and dates from the server. Done, Not today and "start early" are kept in the browser's localStorage as item ids. A test fails if the plan screen gains any way to send data.

### Sid's decisions (2026-11-17)

- Hours per item: exam 8, quiz 2, essay or project 6, homework or reading 1.5.
- Work starts 10 days before an exam, 7 before an essay or project, 3 before a quiz, 1 before homework or reading.
- A week is stacked when its planned hours are over the free hours.

### Added during the build, not yet approved by Sid

- "Other" items (a lab report, say) count as 1.5 hours starting 1 day before, like homework.
- A week counts as over only from half an hour past the free hours, and as "Chill" at half the free hours or less.
- Weeks run Monday to Sunday, and the chart shows up to five of them.

### Known gaps

- "Not today" only takes the task off today's list. Its hours are not moved onto later days yet.
- Hours per item can't be edited yet.
- Essays and projects are not broken into steps ("Outline, 45 min"), and the old "3 graded items in 5 days" crunch rule is not in.
- No calendar export yet. (Added on 2026-11-28.)

## Avatar and more motion (2026-11-17)

Sid asked for an avatar that says the app's lines, and for at least 10 animations.

- **Avatar:** a small card-file folder with a face. It says each screen's headline and lead in a speech bubble, on all four screens. Its face changes with what is happening: reading (eyes down) while a file is read or dates load, happy when dates are found, worried when something fails. It is decoration for the eye; screen readers get the heading as before.
- **Motion,** 17 in all, each played once for one reason: the avatar settles in; its bubble rises in; it blinks once; its face changes softly; its eyes run along a line while it reads; a new file row rises in; the check settles in when a file is read; "Found N dates" rises in; buttons press in under a click; the drop box lifts while a file is held over it; the progress dot stretches into place; the highlighter sweeps across the extended-time choice you pick; "Your number" rises in; an opened row's sentence rises in; a date you just added or changed is marked once and the mark fades; a toast rises in; the dates rise in together when they load. The screen fade, the highlighter pass over a file and the row arrow were already there.
- All of it is in `frontend/css/motion.css`, uses transform and opacity only, and is off for anyone whose device asks for reduced motion.

**The brief changed with it.** `CLAUDE.md` used to say "Motion is rare and calm: one soft fade when the screen changes, and chart bars that grow once." Sid approved new wording on 2026-11-17: motion is plentiful but calm, each animation plays once for a reason, and the avatar is part of the look. Kept from the old rule: nothing bounces, bursts, staggers, counts up or repeats on its own.

## Setup questions (2026-11-17)

The two setup questions from the approved demo, one per screen, between upload and the dates.

- "How many hours a week can you study?": one big number and a slider from 1 to 40, with "About 1 hr 45 min a day." under it. Starts at 12.
- "Real talk: do you get extended time?": four big choices (No, 1.5x, 2x, Other). Other takes a number from 1 to 4. It says "You don't need to tell me why." and asks for nothing else.
- Progress dots in the header through setup: upload, hours, extended time.
- The upload panel's button is now "Next" and leads to the hours question. "See my dates" is on the extended-time screen.
- Both answers are saved in the browser's localStorage only (`frontend/js/settings.js`). Nothing reads them yet: the plan screen that uses them is the next stage.
- Tests: `tests/js/settings.test.mjs` checks the values, and checks that the module that talks to the server never touches these answers and that the server code has no word for them.

Different from the old Build 2 prompt, following the demo: a slider instead of a number box with quick picks, no live example under the choices, and no Skip (regular time is already picked).

## Card-file look and automatic dates, stage one (2026-11-17)

The upload screen and the dates screen now look and work like the demo Sid approved. Dates go in on their own. Nothing is confirmed one by one.

### What changed

- New look: a warm off-white page by default, a dark theme that follows the device, Lexend headings, Atkinson Hyperlegible body, one spacing scale, solid hover swaps, and three icons only (check, warning, arrow).
- Upload screen: the drop box under a "New class" tab, one row per file (up next, reading, read, couldn't read), and a "Found N dates in N classes." panel with "See my dates". While a file is read, a little page gets one slow highlighter pass.
- "Got N dates." replaces the plain list: dates grouped by week, tap a row for the source sentence with the date words highlighted, "Change the date", a "Worth a look" flag when the sentence couldn't be found, and "You set this" on a date the student changed.
- An amber box asks only about dates the syllabus doesn't give: "I didn't guess. When is it actually due?", with Add and "Not sure yet".
- Toasts with Undo for adding a date, changing a date, "Not sure yet" and removing a file.
- `PATCH /api/items/{id}` saves a date, clears it, or marks the item "Not sure yet". Migration 002 adds `extracted_due_date`, which keeps what the syllabus said and is never overwritten. Item `status` is now `unchecked` (as extracted), `edited` (the student's date differs) or `skipped` ("Not sure yet").
- Tests: 746 offline tests, up from 697. New ones cover the date endpoint and the migration, plus browser-side unit tests for week grouping, highlighting and formatting, run with Node's built-in test runner.

### Sid's decisions (2026-11-17)

- Dates that have already passed go in one closed "Already passed" group at the bottom.
- "Paste text instead" and Rename stay, as plain text links.
- Date changes are saved on the server, not only in the browser.

### Added during the build, not yet approved by Sid

- The server refuses a date outside the years 2000 to 2100, to catch a mistyped year.
- Items marked "Not sure yet" sit in a closed "Not sure yet" group so a date can still be added later. In the demo they disappeared.
- A class chip shows the course code ("CS 146") when the class name starts with one, and the whole name otherwise.
- After 15 seconds of reading, the row adds "Still reading. Long ones can take a minute."

### Different from the demo, on purpose

- No date chips while a file is being read: the dates aren't known until Claude answers.
- The progress dots, "Build my plan" and the line "They're in your plan already." are left out until the setup questions and the plan screen exist.
- A row opens at once with a short fade. The demo animated its height, and the brief allows only transform and opacity.
- Dark mode follows the device. The demo's theme switch and "Start over" were demo tools.

### Known gaps

- Only the date can be edited so far, not the title, type or weight.
- A class that has been read can't be removed yet.
- After "Not sure yet", the upload screen's "N don't have a date yet. I'll ask you about those." still counts that item.
- A date is saved before the screen updates, rather than updating first and saving after.
- Uploads have no idempotency key yet, so "Try again" after a dropped connection can read the same syllabus twice.
- The server sends no cache header for frontend files, so a browser can keep an old copy after a change (Ctrl+F5).

## Build 1 (2026-11-15)

Upload a syllabus and see every deadline next to the exact sentence it came from.

### What was built

- FastAPI app that serves the frontend and the API from one place, with pinned requirements, `.env` in `.gitignore`, and `.env.example` listing `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` and `DATABASE_PATH`.
- SQLite database with numbered migrations: a `syllabi` table and an `items` table, keyed by the browser's random ID.
- `POST /api/syllabi` for a PDF, a Word .docx or pasted text (up to 10 MB), `GET /api/syllabi`, `PATCH /api/syllabi/{id}` to rename a class, and `GET /api/items`. Every error comes back in one shape with a short, friendly message.
- Text extraction with pypdf and python-docx (Word tables become one line per row). The uploaded file is closed, which deletes it, as soon as its text is read and before Claude is called.
- Extraction with Claude's structured output (`claude-haiku-5-5` by default), using prompt v1 in `backend/prompts.py`.
- Checks on Claude's answer before anything is saved: the quote must be in the syllabus (or the item is flagged), the date must match its date phrase (or the item needs a date), weights must be 0 to 100, and copies of the same deadline are dropped.
- Upload limits: 10 syllabi per browser per day and 50 uploads per network per day.
- Upload screen with a drop zone, a file picker, a paste box, a one-at-a-time queue, class colors and Rename, plus a plain list of dates with "Needs a date" badges, the source sentence, and a warning when a quote couldn't be matched.
- The browser's random ID in localStorage, sent as `X-Client-Id` on every request.
- 697 tests that run offline with a fake Claude, and one live test (`py -m pytest -m live`).

### Sid's decisions

- The class name is read from the syllabus, with a Rename button on each class.
- When a syllabus states no term, the year comes from the upload date.
- 50 uploads per IP address per day, kept in memory only: never saved, never logged, reset by a restart.
- A date is kept only when its date phrase names that day: the month and day must match, and a weekday, if given, must agree.
- Schema additions: `extraction_model` and `prompt_version` on each syllabus, and `date_text` (the exact date phrase) on each item.
- The project moved to `C:\Projects\spartan-planner`.
- Term check: when the syllabus states a term with a year ("Fall 2026"), a due date outside that term goes to "Needs a date" (`backend/services/terms.py`).
- "See my dates" stays hidden until every queued syllabus has been read, so the dates list is never half done.

### Added during the build, approved by Sid on 2026-11-15

- Three more date checks, each of which can only remove a date: a year in the date phrase must match; "Oct 14 or 16" and "Oct 14/16" give no date; "the week of" and "every" give no date.
- Word files that unpack to more than 50 MB are refused.

### Review fixes

- PDFs stop being read once their text passes 1,000,000 characters, so a tiny file whose pages all repeat one huge page gets "too long" at once instead of tying up the server.
- Word tables are read in one pass over the file, so a big table of vertically merged cells, or a cell that claims a huge width, takes a fraction of a second instead of minutes. The text is the same as before.
- A Word file's "Different First Page" header is read too, before the running header.
- The run command in `backend/main.py` now matches the README's and turns uvicorn's access log off, so IP addresses stay out of the logs.
- Repeats: an undated item is dropped only when its sentence is a copy of one already kept, so different deadlines that share a name ("Lab report" in Week 3 and Week 7, a weekly rule next to a dated first one) all stay. The sample's grading-table "Final exam 25%" now shows as its own undated item.
- Date checks also read the date words right next to Claude's date phrase in the quote, so a shortened phrase ("Dec 7" from "Dec 7–11", "October 14" from "Thursday, October 14") can't keep a date, and "Oct 1" no longer counts as inside "Oct 14".
- A list of days gives no date ("Oct 14, 16", "Dec 7, 9, or 11", "Oct 14 + 16", "Oct 14 (or 16 for Section 2)"). A year or a time after the comma is still one day.
- Excel's "19-Oct" and "19-Oct-2026" and dashed "10-14-2026" dates are read now. A bare "10-14" still needs a date.
- The field descriptions Claude sees in the reply schema moved from `backend/schemas.py` to `backend/prompts.py` as part of v1, word for word, so every prompt text lives in one file.
- The Claude call waits up to 600 seconds (the SDK's long-request default) instead of 120, so a long reply isn't cut off and then written again by each retry.

### Live test fixes

- Prompt v1 now asks for the full sentence even when it wraps onto the next line (PDF text wraps a lot). Before, Claude sometimes quoted only the first line of "…on Wednesday, / October 14, in class.", which cut the date out of the quote, so the date check rightly dropped it. Nothing real had been stored with v1, so v1 was edited in place. After the fix the live test passed 5 times out of 5 (3 on claude-sonnet-5-5, 2 on claude-haiku-5-5).
- When the live test misses a date, it now prints what Claude and the checks produced.
