# Update notes — requested changes

These changes are in the files in this folder. Nothing has been pushed to GitHub.

## 1. No email prompt for students
- Removed the floating “Want your work sent to you?” popup and the **Add email** button from the student workspace.
- Students now download their work themselves (see 2). The old `/student/email` endpoint is left in place only so older links do not break; no screen calls it.

## 2. Students download their submitted work as a Word document
- New **My work (Word)** buttons: one in the student header (all parts) and one in each part next to Submit.
- The server builds a real `.docx` (`lib/docx.ts`, no extra package) containing the student’s own entries: headings, tags, dates, text, data tables and attached PNG/JPEG images.
- Route: `GET /api/student/download.docx?part=1|2|3|all`. A hidden part is skipped; a locked part still downloads if it is theirs.
- If the student has submitted individually, the document notes that revision and date.

## 3. Individual entries per part
- In **Setup → Part settings** each part has **Who writes the entries?**:
  - **Group entries** — as before.
  - **Individual entries** — each student sees only their own entries; the group entry list and group submission are turned off, and the student uses **Submit my work**.
- Enforced on the server (`GET /student/entries` filters by student, `POST /student/submit` refuses group submission). The teacher’s monitor labels the part **Individual entries**, and reading/reopening is unchanged.

## 4. Custom part names
- Each part has a **Part name** field in Setup. Blank means the built-in name. The custom name is used in the student workspace, teacher monitor, projector, exports, student preview and copies/templates.

## 5. Guiding questions: more formats, answers and immediate marking
- Formats: **Discussion** (no answer), **Short answer**, **Extended response** (up to 5,000 characters), **Photo only**, **Multiple choice (one)**, **Checkboxes (one or more)** and **True / False**.
- **Photo only** questions collect a single photo and nothing else. No answer key or extra “allow photo” tick is needed for this type.
- Each section can set an **answer key**: one correct choice for MC/TF, any combination for checkboxes. Leaving it blank means answers are saved but not marked.
- Students answer inline in the part or task. MC/TF/checkbox answers save on click and are marked immediately (✓ Correct / Not yet); short answers save for the teacher. A part-level banner shows *Auto-marked answers: x of y correct*.
- Keys are stable (`session_questions.qid` and `qid` on task questions), so answers survive edits, reordering, session copies and template import. Stored older questions are read as discussions.
- The teacher's **Live monitor → Individual** list shows each student's quiz score for the part.

## 6. Hint chatbots: one per part, plus one per question
- In **Setup**, each part has **Hint chatbot**: name the bot (e.g. “Lab Buddy”), upload a text-based PDF (answer key or notes) and it turns on. Turn it off, replace it, or remove it at any time.
- **Any answerable guiding question** (part-wide or inside a task) has its own **Hint bot for this question** section where you can attach a separate PDF. Save the part once so the question has an ID, then attach the file.
- Students see *Ask {bot name} about this question* beside that question, and the part-level bot under the entries. Both use the same nudging behaviour and never reveal the answer.
- In the student workspace, **Stuck? Ask for a hint** opens a small chat. Replies are Socratic nudges built from the PDF’s sections (`lib/hintbot.ts`): they point at the relevant section and ask a question, and never quote or state the answer. The PDF itself is never sent to students, and no AI API key is required.
- Text extraction is in `lib/pdf-text.ts` (supports FlateDecode and ASCII85 PDFs, as produced by Word, Google Docs and ReportLab). Scanned PDFs are rejected with a clear message; re-export the PDF with selectable text.
- Limit: 10 messages per student per minute per part.
- The PDF is copied with **Copy session** / template import and removed with the session.

## 7. Student-started timer fixes and teacher unlock
- Students can still start their own timer; when it runs out with “lock at zero” on, submitting is blocked by design.
- Teachers can now reopen **one** student without changing anyone else’s clock:
  **Live monitor → Group progress → Individual → Allow to submit** (and **Lock again**).
- While reopened, the student sees “Your teacher reopened this part” and can edit and submit. The server honours this in `assertTimeLeft`.
- The teacher’s student-timer card also explains where the per-student unlock is.

## 8. Per-part switches: stage settings and entries
- **Stage settings** (critique prompts, entry tags and hints) can now be switched **off/on per part** with a button in Setup. When off, students see no critique prompts and no entry-tag hints for that part; entry tags stay available for labelling work.
- **Entries** can be switched **off/on per part**. With entries off, the part becomes **questions only**: students just answer the guiding questions; entry cards, group/individual submission and “Submit my work” are hidden. The teacher monitor labels the part **Questions only**.
- The stage-settings panel now also has **Show hints to students / Hide hints from students**, so release no longer requires going to Live monitor. Part 1 starter hints are visible by default in a new session.

## 9. Student-started timers hide the work until Start
- When a part uses a **student-started** timer, the student sees **only the timer and the part name** first.
- The instructions, tasks and guiding questions are **not sent by the server** until the student presses **Start my timer** (`awaitingStart` on the student part). This prevents a page reload or API call from revealing them early.
- After starting, the normal workspace appears with the countdown.

## 10. Photos in guiding-question answers
- The photo option is **per question and off by default**: tick **Allow students to attach a photo to this answer** in Setup. Only ticked questions show **📷 Attach a photo** (PNG/JPEG/WebP, auto-resized in the browser and stored server-side).
- The photo is saved with the answer, can be replaced or removed, and is protected by student/teacher permission checks.
- Teachers see it under **Live monitor → Group progress → Individual → Answers**, alongside the answer and auto-marked result.
- The option only enables after the question has an answer; photos are not auto-marked.

## 11. Submitting answers and work around the timer
- Guiding-question answers now have a **Submit my answers** button. Students can submit **before the timer ends** (or after), and the submission is recorded with a time.
- Submitted answers become read-only; teachers can reopen them under **Live monitor → Individual → Unlock answers**.
- Entries and answers can always be submitted **before** an enforced timer reaches zero. What happens at zero is now a teacher choice per part: by default **submitting closes too** (test conditions), and **Allow submit after zero** keeps submitting open while editing stays locked.
- A student-started timer must still be started before submitting; that gate is unchanged.
- The timer banner, start card and teacher timer panel say this explicitly.

## 12. Student Word download for guiding answers
- Students get **⬇ My answers (Word)** beside their guiding questions and on **My results**.
- The `.docx` contains each part, question, criterion tag, question type, the student’s answer, auto-marked result (correct / not correct, no answer key) and attached photos.
- Route: `GET /api/student/download-answers.docx?part=1|2|3|all`.

## 13. Sharing guiding answers on the class wall
- In **Answers**, every response has **Share to class wall / Unshare from class wall**.
- Shared answers appear on the student Class board under **Answers to guiding questions**, with question, criterion tag, answer, photo and Like/Heart reactions from classmates.
- Sharing follows the same anonymisation setting: anonymous sessions show “Sample Answer #n” instead of group names.

## 14. Auto-marking is opt-in
- Auto-marking now starts **off** for each session. In **Answers**, press **Enable auto-marking** when you are ready.
- Until then, answers are saved but no correct / not-correct marks or scores are shown to students, the monitor or the answers list; answer keys remain teacher-only.
- Enabling it marks existing answers immediately, so no re-entry is needed.

## 15. Criterion tags on guiding questions
- Every question now has an optional **Criterion tag** field, e.g. `Criterion B1`, `Criterion G3`, `Criterion E2`.
- The tag appears to students beside the question, in **My results**, in the teacher **Answers** page and its Excel export, and in both Word exports.
- Word instructions → import also carries the tag back.

## 16. Answers page, tracking and student results
- New teacher tab **Answers** lists every student’s guiding-question answers across all parts, with type, mark, submitted status, photos, and a summary (answers, students, correct, flagged).
- **Tracking:** short and extended answers record pasted text (with the pasted excerpt) and typed characters, a pasted/large-answer flag, and counts. Flags are a prompt for a conversation, not proof of AI use.
- **Download:** **Download (Excel)** exports a workbook with all answers (names, group, part, question, answer, mark, flags, counts) plus a sheet of pasted text.
- **My results page for students:** teacher switch **Show results page to students**. Students then get a **My results** tab with their own answers, photos and auto-marked score per part. Correct answer keys are not revealed.

## 17. Class wall on/off
- The teacher’s **Sharing** tab has a **Close class wall / Open class wall** button.
- When closed, students see a “Class wall is closed” message instead of shared responses, critiques and class discussion. Teacher sharing and the projector keep working.

## 18. Set up from a Word file
- **Setup → Set up from a Word file** (teachers and Teacher Educators in a template) accepts the `.docx` from **Export → Instructions & questions (Word)** and rebuilds Parts 1–3: part names, overview text, links, task blocks, task text, guiding questions, formats, choices, answer keys and the “photo allowed” setting.
- It replaces instructions/tasks/questions only. Student work, groups, stage settings, hint bots and shared part files are kept. Diagrams/PDFs cannot travel in a Word file and must be re-attached.
- New parser: `lib/docx-import.ts` (ZIP + WordprocessingML, no extra package). Endpoint: `POST /api/teacher/sessions/:id/import-instructions`.
- A confirmation explains the overwrite before importing, and the result reports how many tasks and questions were created.

## 19. New defaults for a new session
- Default groups are **Group 1** and **Group 2** (not Group A / B).
- **Part 1 entry tags:** Overall design, Independent variable(s), Dependent variable(s), Control variables(s), Control, Measurement(s), Accuracy, Reliability.
- **Part 1 design hints:** the eight definitions supplied (including “Paste a photo of your design” for Overall design).
- **Part 1 critique prompts:** Ask a clarifying question; Identify a confounding (uncontrolled) variable; Improve the accuracy of the data; Improve the reliability of the data.
- **Part 3 entry tags:** Limitation, Error, Improvement.
- **Part 3 hints:** the supplied Limitation, Error and Improvement definitions.
- **Part 3 critique prompts:** Ask a clarifying question; Improve the accuracy of the data; Improve the reliability of the data. (The last list in the request was labelled Part 1 but followed the Part 3 tags; it is applied to Part 3. Part 2 keeps the original prompts.)
- Setup has **Restore Part N default tags**, **Load Part N default hints** and **Restore Part N default prompts** for existing sessions.

## 20. Cover page redesign and clipping fix
- Same information and the same sign-in / join forms, restyled in `app/page.tsx` and `app/globals.css`: deeper navy → indigo → teal gradient, soft animated aurora, fine grid, glass feature cards, gradient headline, premium access card and continue cards. Motion respects `prefers-reduced-motion`.
- The headline now uses a fluid size (`clamp`) and looser line height, and the gradient word has padding, so “Scientific Investigations” is not clipped on narrow screens or at the gradient edge.
- Only the **Faculty of Education, The University of Hong Kong** logo appears on the cover, in the **bottom-right corner of the white footer** (40px tall, 48px on wider screens), with no chip. The Innovations in Biology logo was removed from the cover footer; the masthead's top-left stays blank and only the “Biology inquiry workspace” label remains at the top-right. Asset: `public/hku-faculty-of-education.png`.
- The masthead tagline is now **Biology inquiry workspace** (replacing “Collaborative science inquiry platform”), shown with the stage icon; the duplicate badge was removed from the hero.

## 21. One AI-use wall, after the Class board
- “Using AI responsibly” and the AI-use declaration now share one **AI use** tab, placed after **Class board**. It appears when the teacher has shown either section; both stay on the same page.

## 22. Teacher download: instructions and guiding questions (Word)
- **Export → Instructions & questions (Word)** produces a `.docx` with every part (custom names), overview text, links, shared file names, every task, and every guiding question — with formats, choices and correct answers marked “✓ answer”.
- Route: `GET /api/teacher/sessions/:id/export-instructions.docx`.

## Database
Additive migrations only (existing `data/app.db` keeps working): `session_parts.title`, `session_parts.entry_mode`, `session_parts.entries_enabled`, `session_parts.stage_settings_enabled`, `session_questions.qtype/options_json/qid/correct_json/allow_photo/criterion`, `sessions.class_wall_open`, `sessions.results_visible`, `sessions.automark_enabled`, `student_timers.unlocked_at`, `part_chat.bot_name`, and the new `part_chat`, `question_chat`, `question_responses`, `question_submissions`, `question_activity`, `answer_shares` and `answer_share_reactions` tables.

## Run and test
```bash
npm install
npm run build
npm start            # http://localhost:3000
```
Existing suites still pass (312 + 96 + 119 + 42 checks). The new behaviour is covered by
`scripts/test-requested-changes.mjs` (96 checks; run against a fresh database and a running server):
```bash
BASE=http://localhost:3100 DATA_DIR=./data-test npm start -- -p 3100   # in one terminal
BASE=http://localhost:3100 node scripts/test-requested-changes.mjs
```
