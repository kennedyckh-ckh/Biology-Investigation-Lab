/*
 * Features added on top of the original app:
 *  - optional student email, Excel / ZIP exports for the teacher
 *  - optional per-part countdown timers
 *  - writing-activity capture and the teacher's review report
 *  - live Q&A wall
 */
import { route, bad, forbidden, notFound, HttpError, str, int, partNo, type Ctx } from "../router";
import { all, get, run, now, num, audit, type Row } from "../db";
import { requireStudent, assertStudentCanRead, ownSession, mustBeActive, submissionInfo, individualSubmissionInfo } from "../authz";
import { entriesWhere } from "../entries";
import { LIMITS, PART_TITLES } from "../constants";
import { rateLimit } from "../auth";
import { timerFor } from "../timers";
import { qaList, qaOpen, QA_REACTIONS, type QaReaction } from "../qa";
import { integrityReport, THRESHOLDS } from "../integrity";
import { plainText } from "../text";
import { xlsx, zip, type Cell, type Sheet } from "../xlsx";

/* ====================================================================== */
/* Student: optional email                                                */
/* ====================================================================== */

const EMAIL_RE = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]{2,}$/;

route("PUT", "/student/email", (ctx) => {
  const sc = requireStudent(ctx, { allowUnassigned: true });
  const raw = ctx.body?.email;
  if (raw !== undefined && raw !== null && typeof raw !== "string") throw bad("Email must be text");
  const email = String(raw ?? "").trim().toLowerCase();
  if (email.length > LIMITS.emailMax) throw bad(`Email is too long (max ${LIMITS.emailMax} characters)`);
  if (email && !EMAIL_RE.test(email)) throw bad("That doesn't look like an email address. Check it and try again.", "bad_email");
  run("UPDATE students SET email=? WHERE id=?", email, num(sc.student.id));
  return { email };
});

/* ====================================================================== */
/* Student: writing activity (paste / drop / away / keystrokes)           */
/* ====================================================================== */

const ACTIVITY_KINDS = new Set(["paste", "drop", "cut", "away", "typing"]);
const clampInt = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(typeof v === "number" && Number.isFinite(v) ? v : 0)));

route("POST", "/student/activity", (ctx) => {
  const sc = requireStudent(ctx);
  const b = ctx.body || {};
  const part = partNo(b.part);
  const events = Array.isArray(b.events) ? b.events.slice(0, 40) : [];
  if (!events.length) return { ok: true, stored: 0 };
  // Activity is only recorded for a part the student can actually write in.
  try {
    assertStudentCanRead(sc, part);
  } catch {
    return { ok: true, stored: 0 };
  }
  if (!rateLimit(`activity:${num(sc.student.id)}`, 120, 60000)) return { ok: true, stored: 0 };
  const sid = num(sc.session.id);
  const studentId = num(sc.student.id);
  const t = now();
  const ownEntries = new Set(all("SELECT id FROM entries WHERE session_id=? AND student_id=?", sid, studentId).map((r) => num(r.id)));
  let stored = 0;
  for (const raw of events) {
    if (!raw || typeof raw !== "object") continue;
    const ev = raw as Record<string, unknown>;
    const kind = String(ev.kind);
    if (!ACTIVITY_KINDS.has(kind)) continue;
    const entryId = typeof ev.entryId === "number" && ownEntries.has(ev.entryId) ? ev.entryId : null;
    const at = typeof ev.at === "number" && ev.at > t - 86_400_000 && ev.at <= t + 60_000 ? Math.floor(ev.at) : t;
    const text = (kind === "paste" || kind === "drop") && typeof ev.text === "string" ? ev.text.slice(0, 2000) : "";
    const chars = clampInt(ev.chars, 1_000_000);
    const ms = clampInt(ev.ms, 86_400_000);
    if (kind === "away" && ms < 1000) continue;
    run("INSERT INTO entry_activity(session_id,student_id,entry_id,part,kind,chars,ms,detail,at) VALUES(?,?,?,?,?,?,?,?,?)", sid, studentId, entryId, part, kind, chars, ms, text, at);
    stored++;
  }
  return { ok: true, stored };
});

/* ====================================================================== */
/* Teacher: timers                                                        */
/* ====================================================================== */

function timerPart(ctx: Ctx) {
  const s = ownSession(ctx, ctx.params.id);
  mustBeActive(s);
  return { s, sid: num(s.id), part: partNo(ctx.params.n) };
}
const minutesOf = (v: unknown) => {
  const m = int(v, "Minutes");
  if (m < 1 || m > LIMITS.timerMaxMinutes) throw bad(`Choose between 1 and ${LIMITS.timerMaxMinutes} minutes.`);
  return m;
};

route("PUT", "/teacher/sessions/:id/parts/:n/timer", (ctx) => {
  const { sid, part } = timerPart(ctx);
  const minutes = minutesOf(ctx.body?.minutes);
  const enforce = ctx.body?.enforce === true ? 1 : 0;
  const allowSubmitAfter = ctx.body?.allowSubmitAfter === true ? 1 : 0;
  // "class": the countdown starts now for everyone. "student": each student starts their own countdown of this length.
  const mode = ctx.body?.mode === "student" ? "student" : "class";
  const t = now();
  const durationMs = minutes * 60_000;
  run(
    "INSERT INTO part_timers(session_id,part,started_at,ends_at,enforce,mode,duration_ms,allow_submit_after) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(session_id,part) DO UPDATE SET started_at=excluded.started_at, ends_at=excluded.ends_at, enforce=excluded.enforce, mode=excluded.mode, duration_ms=excluded.duration_ms, allow_submit_after=excluded.allow_submit_after",
    sid, part, t, mode === "class" ? t + durationMs : t, enforce, mode, durationMs, allowSubmitAfter
  );
  // A new timer always starts fresh: earlier student start times for this part no longer apply.
  run("DELETE FROM student_timers WHERE session_id=? AND part=?", sid, part);
  audit("staff", ctx.auth.staff!.id, "timer.start", `session:${sid}:part:${part}:${minutes}min:${mode}:${enforce ? "enforced" : "visible"}`);
  return { timer: timerFor(sid, part), serverTime: now() };
});

/**
 * Reopen one student's part after their own (student-started) timer ran out.
 * It changes only that student's access: everyone else keeps their own countdown.
 */
route("PUT", "/teacher/sessions/:id/students/:studentId/parts/:part/timer-unlock", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  mustBeActive(s);
  const sid = num(s.id);
  const part = partNo(ctx.params.part);
  const st = get("SELECT id,name FROM students WHERE id=? AND session_id=?", int(ctx.params.studentId, "Student ID"), sid);
  if (!st) throw notFound("Student not found in this session.");
  if (timerFor(sid, part)?.mode !== "student") throw bad("This part does not use a student-started timer.");
  const row = get("SELECT started_at,unlocked_at FROM student_timers WHERE session_id=? AND part=? AND student_id=?", sid, part, num(st.id));
  if (!row) throw new HttpError(409, "timer_not_started", "This student has not started their timer yet.");
  const unlocked = ctx.body?.unlocked !== false;
  run("UPDATE student_timers SET unlocked_at=? WHERE session_id=? AND part=? AND student_id=?", unlocked ? now() : null, sid, part, num(st.id));
  audit("staff", ctx.auth.staff!.id, unlocked ? "timer.student_unlock" : "timer.student_relock", `session:${sid}:part:${part}:student:${num(st.id)}`);
  return { timer: timerFor(sid, part, num(st.id)) };
});

route("POST", "/teacher/sessions/:id/parts/:n/timer/extend", (ctx) => {
  const { sid, part } = timerPart(ctx);
  const minutes = minutesOf(ctx.body?.minutes);
  const cur = timerFor(sid, part);
  if (!cur) throw new HttpError(409, "no_timer", "There is no timer on this part. Start one first.");
  if (cur.mode === "student") {
    // Every student gets the extra minutes, including students whose time has already run out.
    const next = cur.durationMs + minutes * 60_000;
    if (next > LIMITS.timerMaxMinutes * 60_000) throw bad(`A timer can be at most ${LIMITS.timerMaxMinutes} minutes.`);
    run("UPDATE part_timers SET duration_ms=? WHERE session_id=? AND part=?", next, sid, part);
  } else {
    // Extending after time is up restarts from now, so the added minutes are really available.
    const base = Math.max(cur.endsAt, now());
    run("UPDATE part_timers SET ends_at=? WHERE session_id=? AND part=?", base + minutes * 60_000, sid, part);
  }
  audit("staff", ctx.auth.staff!.id, "timer.extend", `session:${sid}:part:${part}:+${minutes}min`);
  return { timer: timerFor(sid, part), serverTime: now() };
});

route("PUT", "/teacher/sessions/:id/parts/:n/timer/enforce", (ctx) => {
  const { sid, part } = timerPart(ctx);
  if (typeof ctx.body?.enforce !== "boolean") throw bad("Choose whether to close the part when time is up.");
  if (!timerFor(sid, part)) throw new HttpError(409, "no_timer", "There is no timer on this part.");
  run("UPDATE part_timers SET enforce=? WHERE session_id=? AND part=?", ctx.body.enforce ? 1 : 0, sid, part);
  if ("allowSubmitAfter" in (ctx.body ?? {})) {
    if (typeof ctx.body.allowSubmitAfter !== "boolean") throw bad("Choose whether students can submit after time is up.");
    run("UPDATE part_timers SET allow_submit_after=? WHERE session_id=? AND part=?", ctx.body.allowSubmitAfter ? 1 : 0, sid, part);
  }
  return { timer: timerFor(sid, part), serverTime: now() };
});

route("DELETE", "/teacher/sessions/:id/parts/:n/timer", (ctx) => {
  const { sid, part } = timerPart(ctx);
  run("DELETE FROM part_timers WHERE session_id=? AND part=?", sid, part);
  run("DELETE FROM student_timers WHERE session_id=? AND part=?", sid, part);
  audit("staff", ctx.auth.staff!.id, "timer.clear", `session:${sid}:part:${part}`);
  return { ok: true };
});

/* Student: start my own countdown when the teacher chose a student-started timer. Pressing again changes nothing. */
route("POST", "/student/timer/start", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.body?.part);
  assertStudentCanRead(sc, part);
  const sid = num(sc.session.id);
  const studentId = num(sc.student.id);
  const cur = timerFor(sid, part, studentId);
  if (!cur || cur.mode !== "student") throw new HttpError(409, "no_student_timer", "Your teacher has not set a timer for you to start on this part.");
  if (cur.notStarted) {
    run("INSERT OR IGNORE INTO student_timers(session_id,part,student_id,started_at) VALUES(?,?,?,?)", sid, part, studentId, now());
    audit("student", studentId, "timer.student_start", `session:${sid}:part:${part}`);
  }
  return { timer: timerFor(sid, part, studentId), serverTime: now() };
});

/* ====================================================================== */
/* Q&A wall                                                               */
/* ====================================================================== */

function studentQaGuard(sc: ReturnType<typeof requireStudent>) {
  const v = get("SELECT visibility FROM session_parts WHERE session_id=? AND part=3", num(sc.session.id));
  if (!v || v.visibility === "hidden") throw forbidden("The Q&A wall opens after Part 3 is released.", "qa_unavailable");
}

route("GET", "/student/qa", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true });
  studentQaGuard(sc);
  const sid = num(sc.session.id);
  return { open: qaOpen(sc.session) && sc.session.status === "active", questions: qaList(sid, { viewerStudentId: num(sc.student.id) }), serverTime: now() };
});

route("POST", "/student/qa", (ctx) => {
  const sc = requireStudent(ctx);
  studentQaGuard(sc);
  if (!qaOpen(sc.session)) throw forbidden("Your teacher has paused new questions.", "qa_closed");
  const body = str(ctx.body?.body, LIMITS.qaMax, "Question").replace(/\s+/g, " ");
  if (!rateLimit(`qa:${num(sc.student.id)}`, LIMITS.qaPerMinute, 60000)) throw new HttpError(429, "rate_limited", "You're posting quickly. Wait a moment and try again.");
  const id = run("INSERT INTO qa_questions(session_id,student_id,body,created_at) VALUES(?,?,?,?)", num(sc.session.id), num(sc.student.id), body, now()).id;
  return { id };
});

function ownQuestion(sc: ReturnType<typeof requireStudent>, raw: string) {
  const q = get("SELECT * FROM qa_questions WHERE id=? AND session_id=? AND hidden=0", Number(raw), num(sc.session.id));
  if (!q) throw notFound("Question not found");
  return q;
}

route("DELETE", "/student/qa/:id", (ctx) => {
  const sc = requireStudent(ctx);
  studentQaGuard(sc);
  const q = ownQuestion(sc, ctx.params.id);
  if (num(q.student_id) !== num(sc.student.id)) throw forbidden("You can only remove your own question.", "not_yours");
  run("DELETE FROM qa_questions WHERE id=?", num(q.id));
  return { ok: true };
});

/** "Me too": a student can add their voice to someone else's question (toggle). */
route("PUT", "/student/qa/:id/vote", (ctx) => {
  const sc = requireStudent(ctx);
  studentQaGuard(sc);
  const q = ownQuestion(sc, ctx.params.id);
  if (num(q.student_id) === num(sc.student.id)) throw bad("You asked this one already.", "own_question");
  const had = get("SELECT 1 FROM qa_votes WHERE question_id=? AND student_id=?", num(q.id), num(sc.student.id));
  if (had) run("DELETE FROM qa_votes WHERE question_id=? AND student_id=?", num(q.id), num(sc.student.id));
  else run("INSERT INTO qa_votes(question_id,student_id) VALUES(?,?)", num(q.id), num(sc.student.id));
  return { voted: !had };
});

route("GET", "/teacher/sessions/:id/qa", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  return { open: qaOpen(s), questions: qaList(num(s.id), { teacher: true }), serverTime: now() };
});

route("PUT", "/teacher/sessions/:id/qa-open", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  mustBeActive(s);
  if (typeof ctx.body?.open !== "boolean") throw bad("Choose whether students can post questions.");
  run("UPDATE sessions SET qa_open=? WHERE id=?", ctx.body.open ? 1 : 0, num(s.id));
  return { open: ctx.body.open };
});

function teacherQuestion(ctx: Ctx) {
  const s = ownSession(ctx, ctx.params.id);
  mustBeActive(s);
  const q = get("SELECT * FROM qa_questions WHERE id=? AND session_id=?", Number(ctx.params.qid), num(s.id));
  if (!q) throw notFound("Question not found");
  return { s, q };
}

route("POST", "/teacher/sessions/:id/qa/:qid/reaction", (ctx) => {
  const { q } = teacherQuestion(ctx);
  const reaction = ctx.body?.reaction as QaReaction;
  if (!QA_REACTIONS.includes(reaction)) throw bad("Unknown reaction");
  const had = get("SELECT 1 FROM qa_reactions WHERE question_id=? AND reaction=?", num(q.id), reaction);
  if (had) run("DELETE FROM qa_reactions WHERE question_id=? AND reaction=?", num(q.id), reaction);
  else run("INSERT INTO qa_reactions(question_id,reaction) VALUES(?,?)", num(q.id), reaction);
  return { on: !had };
});

route("PATCH", "/teacher/sessions/:id/qa/:qid", (ctx) => {
  const { q } = teacherQuestion(ctx);
  const b = ctx.body || {};
  const sets: string[] = [];
  const vals: unknown[] = [];
  if ("pinned" in b) { sets.push("pinned=?"); vals.push(b.pinned === true ? 1 : 0); }
  if ("hidden" in b) { sets.push("hidden=?"); vals.push(b.hidden === true ? 1 : 0); }
  if ("answerText" in b) {
    const text = str(b.answerText, LIMITS.qaReplyMax, "Reply", { optional: true });
    sets.push("answer_text=?");
    vals.push(text);
    // A reply marks the question answered unless the teacher says otherwise.
    if (!("answered" in b) && text) { sets.push("answered=1", "answered_at=?"); vals.push(now()); }
  }
  if ("answered" in b) {
    sets.push("answered=?", "answered_at=?");
    vals.push(b.answered === true ? 1 : 0, b.answered === true ? now() : null);
  }
  if (!sets.length) return { ok: true };
  run(`UPDATE qa_questions SET ${sets.join(",")} WHERE id=?`, ...vals, num(q.id));
  return { ok: true };
});

route("DELETE", "/teacher/sessions/:id/qa/:qid", (ctx) => {
  const { q } = teacherQuestion(ctx);
  run("DELETE FROM qa_questions WHERE id=?", num(q.id));
  return { ok: true };
});

/* ====================================================================== */
/* Teacher: writing-activity review                                       */
/* ====================================================================== */

route("GET", "/teacher/sessions/:id/integrity", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  const part = ctx.query.get("part") ? partNo(ctx.query.get("part")) : undefined;
  return { students: integrityReport(num(s.id), part), thresholds: THRESHOLDS, serverTime: now() };
});

route("GET", "/teacher/sessions/:id/entries/:eid/revisions", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  const e = get("SELECT id FROM entries WHERE id=? AND session_id=?", Number(ctx.params.eid), num(s.id));
  if (!e) throw notFound("Entry not found");
  const rows = all("SELECT id,body,saved_at FROM entry_revisions WHERE entry_id=? ORDER BY id", num(e.id));
  return { revisions: rows.map((r) => ({ id: num(r.id), savedAt: num(r.saved_at), text: plainText(String(r.body)) })) };
});

/* ====================================================================== */
/* Teacher: student contacts, Excel and ZIP exports                       */
/* ====================================================================== */

function roster(sessionId: number) {
  return all(
    `SELECT s.id,s.name,s.class,s.class_no,s.email,g.name AS group_name,
       (SELECT COUNT(*) FROM entries e WHERE e.student_id=s.id AND e.deleted_at IS NULL) AS entries
     FROM students s JOIN groups g ON g.id=s.group_id WHERE s.session_id=? AND s.placeholder=0 ORDER BY g.id, s.class, s.class_no, s.name`,
    sessionId
  ).map((r) => ({ id: num(r.id), name: String(r.name), class: String(r.class), classNo: String(r.class_no), email: String(r.email ?? ""), group: String(r.group_name), entries: num(r.entries) }));
}

route("GET", "/teacher/sessions/:id/students-contact", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  return { title: s.title, students: roster(num(s.id)) };
});

const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};
const csv = (head: string[], rows: unknown[][]) => [head.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n");

const safeName = (s: string, max = 40) => s.replace(/[^A-Za-z0-9一-鿿]+/g, "_").replace(/^_+|_+$/g, "").slice(0, max) || "file";
const stamp = () => new Date().toISOString().slice(0, 10);
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const bin = (buf: Buffer, type: string, filename: string) =>
  new Response(new Uint8Array(buf), { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${filename}"` } });

type EntryDtoRow = ReturnType<typeof entriesWhere>[number];
const tableText = (t: EntryDtoRow["table"]) => (t ? [t.columns.join(" | "), ...t.rows.map((r) => r.join(" | "))].join("\n") : "");
const when = (t: number) => new Date(t).toISOString().replace("T", " ").slice(0, 19);

function tableSheet(entries: EntryDtoRow[], studentLabel: (e: EntryDtoRow) => string): Sheet {
  const rows: Cell[][] = [];
  for (const e of entries) {
    if (!e.table) continue;
    const pad = (r: string[]) => [...r, ...Array(Math.max(0, 8 - r.length)).fill("")];
    rows.push([e.id, studentLabel(e), PART_TITLES[e.part], "Column names", ...pad(e.table.columns)]);
    e.table.rows.forEach((r, i) => rows.push([e.id, studentLabel(e), PART_TITLES[e.part], i + 1, ...pad(r)]));
  }
  return { name: "Data tables", header: ["Entry ID", "Student", "Stage", "Row", "C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"], rows, widths: [10, 24, 34, 14, 16, 16, 16, 16, 16, 16, 16, 16] };
}

function sessionWorkbook(s: Row): Buffer {
  const sid = num(s.id);
  const groups = new Map(all("SELECT id,name FROM groups WHERE session_id=?", sid).map((g) => [num(g.id), String(g.name)]));
  const shared = new Set(all("SELECT entry_id FROM shares WHERE session_id=?", sid).map((r) => num(r.entry_id)));
  const report = integrityReport(sid);
  const byEntry = new Map(report.flatMap((st) => st.entries.map((e) => [e.entryId, e] as const)));
  const entries = entriesWhere("e.session_id=?", sid);
  const who = (e: EntryDtoRow) => `${e.author.name} (${e.author.class}/${e.author.classNo})`;
  const entrySheet: Sheet = {
    name: "Entries",
    header: ["Entry ID", "Stage", "Group", "Student", "Class", "Class no.", "Tag", "Text", "Data table", "Has picture", "Group submission", "Shared with class", "Saves", "Pasted characters kept", "Created", "Updated"],
    widths: [9, 32, 14, 20, 9, 9, 18, 70, 36, 9, 14, 10, 8, 12, 19, 19],
    rows: entries.map((e) => [
      e.id, PART_TITLES[e.part], groups.get(e.groupId) ?? "", e.author.name, e.author.class, e.author.classNo, e.tag ?? "", plainText(e.body), tableText(e.table),
      e.hasImage ? "yes" : "no", submissionInfo(e.groupId, e.part).status, shared.has(e.id) ? "yes" : "no",
      byEntry.get(e.id)?.revisions ?? 0, byEntry.get(e.id)?.pastedChars ?? 0, when(e.createdAt), when(e.updatedAt),
    ]),
  };
  const people = roster(sid);
  const studentSheet: Sheet = {
    name: "Students",
    header: ["Name", "Class", "Class no.", "Group", "Email (given by the student)", "Entries", "Part 1 own work", "Part 2 own work", "Part 3 own work"],
    widths: [24, 9, 9, 14, 34, 9, 16, 16, 16],
    rows: people.map((p) => [p.name, p.class, p.classNo, p.group, p.email, p.entries, ...[1, 2, 3].map((part) => individualSubmissionInfo(p.id, part).status)]),
  };
  const levelText = { ok: "No flags", note: "Worth a look", review: "Review suggested" } as const;
  const activitySheet: Sheet = {
    name: "Writing activity",
    header: ["Student", "Class", "Class no.", "Group", "Result", "Why", "Paste events", "Pasted characters", "Largest paste", "Typed characters", "Times left the page", "Seconds away"],
    widths: [22, 9, 9, 14, 16, 70, 10, 12, 12, 12, 12, 12],
    rows: report.map((r) => [r.name, r.class, r.classNo, r.group, levelText[r.level], r.flags.map((f) => f.text).join("\n"), r.totals.pasteEvents, r.totals.pastedChars, r.totals.largestPaste, r.totals.keystrokes, r.totals.awayCount, r.totals.awaySeconds]),
  };
  const pasteSheet: Sheet = {
    name: "Pasted text",
    header: ["Student", "Group", "Entry ID", "Stage", "When", "Characters", "Still in the entry", "Text that was pasted"],
    widths: [22, 14, 9, 32, 19, 11, 12, 80],
    rows: report.flatMap((r) => r.entries.flatMap((e) => e.pastes.map((p) => [r.name, r.group, e.entryId, PART_TITLES[e.part], when(p.at), p.chars, p.stillInEntry ? "yes" : "no", p.text]))),
  };
  const qa = qaList(sid, { teacher: true });
  const qaSheet: Sheet = {
    name: "Q&A wall",
    header: ["Asked", "Student", "Group", "Question", "Me too", "Reactions", "Answered", "Teacher reply", "Pinned", "Hidden"],
    widths: [19, 22, 14, 70, 8, 16, 10, 60, 8, 8],
    rows: qa.map((q) => [when(q.createdAt), q.author ? `${q.author.name} (${q.author.class}/${q.author.classNo})` : "", q.author?.group ?? "", q.body, q.votes, QA_REACTIONS.filter((k) => q.reactions[k]).join(", "), q.answered ? "yes" : "no", q.answerText, q.pinned ? "yes" : "", q.hidden ? "yes" : ""]),
  };
  const aiSheet: Sheet = {
    name: "AI outputs",
    header: ["Kind", "Stage", "Group", "Status", "Section", "Point", "Cited entry IDs"],
    widths: [18, 32, 14, 12, 28, 90, 16],
    rows: all("SELECT * FROM ai_outputs WHERE session_id=? ORDER BY id", sid).flatMap((o) => {
      const content = JSON.parse(String(o.content_json)) as { sections: { heading: string; items: { text: string; cites: number[] }[] }[] };
      return content.sections.flatMap((sec) => sec.items.map((it) => [String(o.kind), PART_TITLES[num(o.part)], o.group_id ? groups.get(num(o.group_id)) ?? "" : "All groups", String(o.status), sec.heading, it.text, it.cites.map((c) => `E${c}`).join(" ")]));
    }),
  };
  return xlsx([entrySheet, studentSheet, tableSheet(entries, who), activitySheet, pasteSheet, qaSheet, aiSheet]);
}

function studentWorkbook(s: Row, student: { id: number; name: string; class: string; classNo: string; group: string; groupId: number }): Buffer {
  const sid = num(s.id);
  const all_ = entriesWhere("e.session_id=? AND e.group_id=?", sid, student.groupId);
  const mine = all_.filter((e) => e.studentId === student.id);
  const label = (e: EntryDtoRow) => (e.studentId === student.id ? "Me" : e.author.name);
  const summary: Sheet = {
    name: "About",
    header: ["Item", "Value"],
    widths: [24, 60],
    rows: [
      ["Investigation", String(s.title)],
      ["Student", student.name],
      ["Class / number", `${student.class} / ${student.classNo}`],
      ["Group", student.group],
      ["My entries", mine.length],
      ["Group entries", all_.length],
      ["Exported", when(now())],
    ],
  };
  const header = ["Entry ID", "Stage", "Written by", "Tag", "Text", "Data table", "Has picture", "Last updated"];
  const widths = [9, 32, 20, 18, 80, 36, 9, 19];
  const rowsOf = (list: EntryDtoRow[]): Cell[][] => list.map((e) => [e.id, PART_TITLES[e.part], label(e), e.tag ?? "", plainText(e.body), tableText(e.table), e.hasImage ? "yes (not included)" : "no", when(e.updatedAt)]);
  return xlsx([summary, { name: "My entries", header, widths, rows: rowsOf(mine) }, { name: "Group entries", header, widths, rows: rowsOf(all_) }, tableSheet(all_, label)]);
}

route("GET", "/teacher/sessions/:id/export-xlsx", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  audit("staff", ctx.auth.staff!.id, "export", `session:${num(s.id)}:xlsx`);
  return bin(sessionWorkbook(s), XLSX_TYPE, `${safeName(String(s.title))}_all_${stamp()}.xlsx`);
});

function studentTarget(ctx: Ctx) {
  const s = ownSession(ctx, ctx.params.id);
  const r = get(
    "SELECT s.id,s.name,s.class,s.class_no,s.group_id,g.name AS group_name FROM students s JOIN groups g ON g.id=s.group_id WHERE s.id=? AND s.session_id=? AND s.placeholder=0",
    Number(ctx.params.studentId), num(s.id)
  );
  if (!r) throw notFound("Student not found in this session.");
  return { s, student: { id: num(r.id), name: String(r.name), class: String(r.class), classNo: String(r.class_no), group: String(r.group_name), groupId: num(r.group_id) } };
}

route("GET", "/teacher/sessions/:id/students/:studentId/export-xlsx", (ctx) => {
  const { s, student } = studentTarget(ctx);
  audit("staff", ctx.auth.staff!.id, "export", `session:${num(s.id)}:student:${student.id}:xlsx`);
  return bin(studentWorkbook(s, student), XLSX_TYPE, `${safeName(student.group, 20)}_${safeName(student.name)}_${stamp()}.xlsx`);
});

/** One Excel file per student, plus a list pairing each file with the email the student gave. */
route("GET", "/teacher/sessions/:id/export-students-zip", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  const sid = num(s.id);
  const people = roster(sid);
  if (!people.length) throw bad("No students have joined yet.", "no_students");
  const rows = all("SELECT id,group_id FROM students WHERE session_id=? AND placeholder=0", sid);
  const groupOf = new Map(rows.map((r) => [num(r.id), num(r.group_id)]));
  const used = new Set<string>();
  const index: unknown[][] = [];
  const files = people.map((p) => {
    let name = `${safeName(p.group, 20)}_${safeName(p.name)}_${p.class}-${p.classNo}`.replace(/[^A-Za-z0-9_\-一-鿿]/g, "_");
    while (used.has(name)) name += "_2";
    used.add(name);
    const file = `${name}.xlsx`;
    index.push([p.name, p.class, p.classNo, p.group, p.email, file]);
    return { name: file, data: studentWorkbook(s, { ...p, classNo: p.classNo, groupId: groupOf.get(p.id)! }) };
  });
  const list = Buffer.from("﻿" + csv(["name", "class", "class_no", "group", "email", "file"], index));
  audit("staff", ctx.auth.staff!.id, "export", `session:${sid}:students-zip:n=${files.length}`);
  return bin(zip([...files, { name: "students-and-emails.csv", data: list }]), "application/zip", `${safeName(String(s.title))}_student_files_${stamp()}.zip`);
});

route("GET", "/teacher/sessions/:id/student-emails", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  const people = roster(num(s.id));
  const payload = "﻿" + csv(["name", "class", "class_no", "group", "email"], people.map((p) => [p.name, p.class, p.classNo, p.group, p.email]));
  audit("staff", ctx.auth.staff!.id, "export", `session:${num(s.id)}:emails`);
  return new Response(payload, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${safeName(String(s.title))}_student_emails_${stamp()}.csv"` } });
});
