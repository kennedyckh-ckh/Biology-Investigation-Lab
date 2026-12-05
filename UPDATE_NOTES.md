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

## 5. Guiding questions: open, multiple choice or True/False
- In the part-wide and per-task question editors, each question has a format: **Open question**, **Multiple choice** (2–8 choices) or **True / False**.
- Students see MC choices A/B/C… and True/False chips; teachers can reorder questions and choose formats per stage.
- Stored questions from earlier versions are read as open questions. API still accepts plain strings for older clients.

## 6. Hint chatbot per part (from a teacher PDF, never gives the answer)
- In **Setup**, each part has **Hint chatbot**: upload a text-based PDF (answer key or notes) and it turns on. Turn it off, replace it, or remove it at any time.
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

## 8. Cover page redesign
- Same information and the same sign-in / join forms, restyled in `app/page.tsx` and `app/globals.css`: deeper navy → indigo → teal gradient, soft animated aurora, fine grid, glass feature cards, gradient headline, premium access card and continue cards. Motion respects `prefers-reduced-motion`.

## Database
Additive migrations only (existing `data/app.db` keeps working): `session_parts.title`, `session_parts.entry_mode`, `session_questions.qtype/options_json`, `student_timers.unlocked_at`, and the new `part_chat` table.

## Run and test
```bash
npm install
npm run build
npm start            # http://localhost:3000
```
Existing suites still pass (312 + 96 + 119 + 42 checks). The new behaviour is covered by
`scripts/test-requested-changes.mjs` (run against a fresh database on a running server):
```bash
BASE=http://localhost:3100 DATA_DIR=./data-test npm start -- -p 3100   # in one terminal
BASE=http://localhost:3100 node scripts/test-requested-changes.mjs
```
