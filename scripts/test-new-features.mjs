// Tests for: AI group selection and thin entries, student email, Excel/ZIP export, timers, writing activity, Q&A wall, projector.
// Needs a RUNNING server and a fresh database:  BASE=http://localhost:3100 DATA_DIR=./data node scripts/test-new-features.mjs
// DATA_DIR (same folder the server uses) is optional; it lets the timer-expiry check move a deadline into the past.
import zlib from "node:zlib";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:3100";
let pass = 0;
const fails = [];
const section = (s) => console.log(`\n== ${s}`);
const check = (label, cond, extra = "") => {
  if (cond) { pass++; console.log(`  ok   ${label}`); } else { fails.push(label); console.log(`  FAIL ${label} ${extra}`); }
};
const eq = (label, a, b) => check(label, a === b, `(got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`);
const actor = (name) => ({ name, cookies: {} });
async function raw(who, method, path, body) {
  const res = await fetch(BASE + "/api" + path, {
    method,
    headers: { Cookie: Object.entries(who.cookies).map(([k, v]) => `${k}=${v}`).join("; "), ...(method !== "GET" ? { "Content-Type": "application/json" } : {}) },
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [kv] = c.split(";"); const i = kv.indexOf("=");
    const k = kv.slice(0, i), v = decodeURIComponent(kv.slice(i + 1));
    if (/Max-Age=0/i.test(c) || v === "") delete who.cookies[k]; else who.cookies[k] = v;
  }
  return res;
}
async function api(who, method, path, body) {
  const res = await raw(who, method, path, body);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

/* Reads the files out of a ZIP (the central directory is the source of truth) so the exports can be inspected. */
function unzip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(off + 10), csize = buf.readUInt32LE(off + 20), nlen = buf.readUInt16LE(off + 28), xlen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32), lho = buf.readUInt32LE(off + 42);
    const name = buf.subarray(off + 46, off + 46 + nlen).toString("utf8");
    const lnlen = buf.readUInt16LE(lho + 26), lxlen = buf.readUInt16LE(lho + 28);
    const data = buf.subarray(lho + 30 + lnlen + lxlen, lho + 30 + lnlen + lxlen + csize);
    const out = method === 8 ? zlib.inflateRawSync(data) : data;
    if (zlib.crc32(out) !== buf.readUInt32LE(off + 16)) throw new Error("bad CRC for " + name);
    files[name] = out;
    off += 46 + nlen + xlen + clen;
  }
  return files;
}

async function main() {
  const t1 = actor("t1"), t2 = actor("t2");
  await api(t1, "POST", "/auth/login", { email: "teacher1@school.test", password: "Teacher1!demo" });
  await api(t2, "POST", "/auth/login", { email: "teacher2@school.test", password: "Teacher2!demo" });

  section("Setup");
  const sid = (await api(t1, "POST", "/teacher/sessions", { title: "New features session" })).json.id;
  const base = `/teacher/sessions/${sid}`;
  const S = (await api(t1, "GET", base)).json;
  await api(t1, "POST", `${base}/groups`, { name: "Group C" });
  const S2 = (await api(t1, "GET", base)).json;
  const [gA, gB, gC] = S2.groups.map((g) => g.id);
  const join = (who, name, no, g) => api(who, "POST", "/student/join", { code: S.joinCode, name, class: "8Z", classNo: no, groupId: g });
  const a1 = actor("a1"), a2 = actor("a2"), b1 = actor("b1");
  eq("students join", [(await join(a1, "Alice Lee", "1", gA)).status, (await join(a2, "Ben Wong", "2", gA)).status, (await join(b1, "Cara Chan", "3", gB)).status].join(","), "200,200,200");
  const add = (who, part, tag, body) => api(who, "POST", "/student/entries", { part, tag, body });

  /* ------------------------------------------------------------------ */
  section("2. Formatted entries (bold, italic, bullets) are stored and exported as plain text");
  const fmt = "[b]Bold claim[/b] and [i]italic[/i]\n- first point\n- second point\nThicker towels absorb more water because of more fibres";
  const e1 = (await add(a1, 1, "Overall design", fmt)).json.entry;
  eq("formatted entry saved with its tags", e1.body, fmt);
  await add(a2, 1, "Overall design", "Compare brands");
  const e3 = (await add(b1, 1, "Overall design", "ok")).json.entry; // minimal substance
  check("minimal entry saved", e3 && e3.body === "ok");

  /* ------------------------------------------------------------------ */
  section("1. AI analysis: choose groups, thin entries, empty groups");
  const gen = (body) => api(t1, "POST", `${base}/ai/generate`, { part: 1, ...body });
  const crossAll = await gen({ kind: "cross_group" });
  eq("compare all groups (no selection) still works", crossAll.status, 200);
  const crossTwo = await gen({ kind: "cross_group", groupIds: [gA, gB] });
  eq("compare two chosen groups", crossTwo.status, 200);
  const crossOne = await gen({ kind: "cross_group", groupIds: [gB] });
  eq("one chosen group can still be analysed", crossOne.status, 200);
  const crossEmpty = await gen({ kind: "cross_group", groupIds: [gA, gC] });
  eq("a chosen group with no entries does not stop the analysis", crossEmpty.status, 200);
  eq("empty selection is refused clearly", (await gen({ kind: "cross_group", groupIds: [] })).json?.error, "no_groups_selected");
  eq("only groups with no entries gives a clear message", (await gen({ kind: "cross_group", groupIds: [gC] })).json?.error, "no_entries");
  eq("another teacher's group id is not found", (await gen({ kind: "cross_group", groupIds: [999999] })).status, 404);
  eq("discussion questions use the chosen groups", (await gen({ kind: "discussion_points", groupIds: [gB] })).status, 200);
  const outs = (await api(t1, "GET", `${base}/ai`)).json.outputs;
  const find = (pred) => outs.find(pred);
  const twoDraft = find((o) => o.groupNames && o.groupNames.length === 2 && o.groupNames.includes("Group 2"));
  check("draft records which groups it covered", twoDraft && twoDraft.groupNames.includes("Group 1") && twoDraft.groupNames.includes("Group 2"));
  const withEmpty = outs.find((o) => o.content.note && /Not included \(no entries yet\): Group 3/.test(o.content.note));
  check("draft names the selected group that had no entries", !!withEmpty);
  const oneGroup = outs.find((o) => o.groupNames && o.groupNames.length === 1 && o.kind === "cross_group");
  check("single-group comparison explains there is nothing to compare yet", oneGroup && oneGroup.content.sections.some((s) => /Not enough groups/.test(s.heading)));
  check("short entry is analysed and flagged as something to build on", oneGroup && oneGroup.content.sections.some((s) => /Short entries/.test(s.heading)) && oneGroup.citedIds.includes(e3.id));
  check("no formatting tags reach the analysis", !JSON.stringify(outs).includes("[b]") && !JSON.stringify(outs).includes("[/i]"));
  const sum = await gen({ kind: "group_summary", groupId: gB });
  eq("summary of a group with only a minimal entry works", sum.status, 200);
  const sumOut = (await api(t1, "GET", `${base}/ai`)).json.outputs.find((o) => o.id === sum.json.id);
  check("summary cites the minimal entry", sumOut.citedIds.includes(e3.id));

  /* ------------------------------------------------------------------ */
  section("3. Student email (optional)");
  eq("student adds an email", (await api(a1, "PUT", "/student/email", { email: "  Alice@Example.com " })).json?.email, "alice@example.com");
  eq("state returns the student's own email", (await api(a1, "GET", "/student/state")).json.student.email, "alice@example.com");
  eq("invalid email is refused", (await api(a2, "PUT", "/student/email", { email: "not an email" })).json?.error, "bad_email");
  eq("a student without email is fine", (await api(a2, "GET", "/student/state")).json.student.email, "");
  eq("email can be removed", (await api(b1, "PUT", "/student/email", { email: "" })).json?.email, "");
  await api(a2, "PUT", "/student/email", { email: "ben@example.com" });
  const contacts = (await api(t1, "GET", `${base}/students-contact`)).json.students;
  check("teacher sees emails", contacts.find((s) => s.name === "Alice Lee")?.email === "alice@example.com" && contacts.find((s) => s.name === "Cara Chan")?.email === "");
  eq("another teacher cannot read contacts", (await api(t2, "GET", `${base}/students-contact`)).status, 404);
  eq("a student cannot read contacts", (await api(a1, "GET", `${base}/students-contact`)).status, 401);
  const csvRes = await raw(t1, "GET", `${base}/student-emails`);
  const csvText = await csvRes.text();
  check("email list CSV", csvRes.status === 200 && csvText.includes("alice@example.com") && /text\/csv/.test(csvRes.headers.get("content-type")));

  /* ------------------------------------------------------------------ */
  section("3. Excel and ZIP exports");
  const xr = await raw(t1, "GET", `${base}/export-xlsx`);
  const xbuf = Buffer.from(await xr.arrayBuffer());
  check("Excel export content type", xr.status === 200 && /spreadsheetml\.sheet/.test(xr.headers.get("content-type")) && /\.xlsx"/.test(xr.headers.get("content-disposition")));
  const xfiles = unzip(xbuf);
  const wb = xfiles["xl/workbook.xml"].toString();
  for (const name of ["Entries", "Students", "Data tables", "Writing activity", "Pasted text", "Q&amp;A wall", "AI outputs"]) check(`workbook has a "${name.replace("&amp;", "&")}" sheet`, wb.includes(`name="${name}"`));
  const entriesXml = xfiles["xl/worksheets/sheet1.xml"].toString();
  check("entries sheet holds the text without formatting tags", entriesXml.includes("Bold claim and italic") && !entriesXml.includes("[b]"));
  const studentsXml = xfiles["xl/worksheets/sheet2.xml"].toString();
  check("students sheet holds the emails", studentsXml.includes("alice@example.com") && studentsXml.includes("ben@example.com"));
  eq("another teacher cannot export", (await raw(t2, "GET", `${base}/export-xlsx`)).status, 404);
  eq("a student cannot export", (await raw(a1, "GET", `${base}/export-xlsx`)).status, 401);
  const aliceId = (await api(a1, "GET", "/student/state")).json.student.id;
  const sx = await raw(t1, "GET", `${base}/students/${aliceId}/export-xlsx`);
  const sxFiles = unzip(Buffer.from(await sx.arrayBuffer()));
  check("per-student workbook has own and group entries", sx.status === 200 && sxFiles["xl/workbook.xml"].toString().includes('name="My entries"') && sxFiles["xl/workbook.xml"].toString().includes('name="Group entries"'));
  check("per-student workbook excludes other groups' entries", !sxFiles["xl/worksheets/sheet3.xml"].toString().includes("ok</t>"));
  eq("another teacher cannot export a student", (await raw(t2, "GET", `${base}/students/${aliceId}/export-xlsx`)).status, 404);
  const zr = await raw(t1, "GET", `${base}/export-students-zip`);
  const zfiles = unzip(Buffer.from(await zr.arrayBuffer()));
  const names = Object.keys(zfiles);
  eq("ZIP has one workbook per student plus the email list", names.filter((n) => n.endsWith(".xlsx")).length, 3);
  check("ZIP email list pairs students with files", /alice@example.com/.test(zfiles["students-and-emails.csv"].toString()) && /\.xlsx/.test(zfiles["students-and-emails.csv"].toString()));
  eq("ZIP is served as a download", zr.headers.get("content-type"), "application/zip");

  /* ------------------------------------------------------------------ */
  section("4. Optional time limit");
  const timer = `${base}/parts/1/timer`;
  eq("student sees no timer by default", (await api(a1, "GET", "/student/state")).json.parts[0].timer, null);
  eq("minutes must be sensible", (await api(t1, "PUT", timer, { minutes: 0 })).status, 400);
  eq("a student cannot set a timer", (await api(a1, "PUT", timer, { minutes: 5 })).status, 401);
  eq("another teacher cannot set a timer", (await api(t2, "PUT", timer, { minutes: 5 })).status, 404);
  const started = await api(t1, "PUT", timer, { minutes: 10, enforce: false });
  eq("teacher starts a visible countdown", started.status, 200);
  const seen = (await api(a1, "GET", "/student/state")).json;
  const tm = seen.parts[0].timer;
  check("student sees the countdown", tm && !tm.enforce && tm.endsAt - seen.serverTime > 9 * 60_000 && tm.endsAt - seen.serverTime <= 10 * 60_000);
  const status = (await api(t1, "GET", `${base}/status`)).json;
  check("teacher status carries the timer and server time", status.timers[0].timer?.enforce === false && typeof status.serverTime === "number");
  eq("a visible-only timer never blocks writing", (await add(a1, 1, "Overall design", "still writing")).status, 200);
  eq("extend adds minutes", (await api(t1, "POST", `${timer}/extend`, { minutes: 5 })).json.timer.endsAt - started.json.timer.endsAt, 5 * 60_000);
  eq("teacher can switch on closing at zero", (await api(t1, "PUT", `${timer}/enforce`, { enforce: true })).json.timer.enforce, true);
  eq("time left: students can still write", (await add(a1, 1, "Overall design", "before the deadline")).status, 200);
  let expired = false;
  if (process.env.DATA_DIR) {
    const sqlite = process.getBuiltinModule("node:sqlite");
    const db = new sqlite.DatabaseSync(path.join(process.env.DATA_DIR, process.env.DB_FILE || "app.db"));
    db.exec("PRAGMA busy_timeout=5000");
    db.prepare("UPDATE part_timers SET ends_at=? WHERE session_id=? AND part=1").run(Date.now() - 60_000, sid);
    db.close();
    expired = true;
  }
  if (expired) {
    const late = await add(a1, 1, "Overall design", "after the deadline");
    eq("after a closing timer ends, adding an entry is refused", late.json?.error, "time_up");
    eq("editing an entry is refused too", (await api(a1, "PATCH", `/student/entries/${e1.id}`, { body: "changed late" })).json?.error, "time_up");
    eq("individual submit is refused", (await api(a1, "POST", "/student/submit-individual", { part: 1, confirm: true })).json?.error, "time_up");
    eq("group submit is refused", (await api(a1, "POST", "/student/submit", { part: 1, confirm: true })).json?.error, "time_up");
    eq("the saved entry is untouched", (await api(a1, "GET", "/student/entries?part=1")).json.entries.find((e) => e.id === e1.id).body, fmt);
    check("student state reports the timer as expired", (await api(a1, "GET", "/student/state")).json.parts[0].timer.expired === true);
    await api(t1, "POST", `${timer}/extend`, { minutes: 5 });
    eq("extending after time is up reopens writing", (await add(a1, 1, "Overall design", "extended time")).status, 200);
  } else console.log("  skip  timer expiry (set DATA_DIR to the server's data folder to run it)");
  eq("teacher stops the timer", (await api(t1, "DELETE", timer)).status, 200);
  eq("student sees no timer again", (await api(a1, "GET", "/student/state")).json.parts[0].timer, null);

  /* ------------------------------------------------------------------ */
  section("5. Writing activity (paste tracking)");
  const aiLike = "Photosynthesis is the process by which green plants use sunlight, water and carbon dioxide to create oxygen and energy in the form of sugar. ".repeat(3);
  const big = (await add(a2, 1, "Measurement(s)", aiLike)).json.entry;
  const post = (who, events, part = 1) => api(who, "POST", "/student/activity", { part, events });
  const now = Date.now();
  const r = await post(a2, [
    { kind: "paste", entryId: big.id, chars: aiLike.length, text: aiLike, at: now },
    { kind: "typing", entryId: big.id, chars: 12, at: now },
    { kind: "away", entryId: null, ms: 90_000, at: now },
    { kind: "away", entryId: null, ms: 300, at: now },
    { kind: "explode", entryId: big.id, chars: 5 },
    { kind: "paste", entryId: e1.id, chars: 40, text: "not Ben's entry", at: now },
  ]);
  eq("activity stored; unknown kinds and tiny absences dropped", r.json?.stored, 4);
  const rep = (await api(t1, "GET", `${base}/integrity`)).json;
  const ben = rep.students.find((s) => s.name === "Ben Wong");
  eq("a mostly pasted entry is marked for review", ben.level, "review");
  check("report quotes the pasted text and says it is still in the entry", ben.entries.find((e) => e.entryId === big.id).pastes[0].stillInEntry === true && ben.entries.find((e) => e.entryId === big.id).pastes[0].text.startsWith("Photosynthesis"));
  check("report counts paste, typing and time away", ben.totals.pasteEvents >= 1 && ben.totals.keystrokes === 12 && ben.totals.awayCount === 1 && ben.totals.awaySeconds === 90);
  check("another student's entry id is not credited", !rep.students.find((s) => s.name === "Alice Lee").entries.find((e) => e.entryId === e1.id).pastes.length);
  const cara = rep.students.find((s) => s.name === "Cara Chan");
  eq("students with no unusual activity are not flagged", cara.level, "ok");
  eq("flagged students sort first", rep.students[0].level, "review");
  eq("report can be limited to one stage", (await api(t1, "GET", `${base}/integrity?part=2`)).json.students.every((s) => s.entries.length === 0), true);
  await api(a1, "PATCH", `/student/entries/${e1.id}`, { body: fmt + " extra words" });
  const revs = (await api(t1, "GET", `${base}/entries/${e1.id}/revisions`)).json.revisions;
  check("saved versions are kept and shown without tags", revs.length >= 2 && !revs.some((v) => v.text.includes("[b]")));
  eq("a student cannot read the report", (await api(a1, "GET", `${base}/integrity`)).status, 401);
  eq("another teacher cannot read the report", (await api(t2, "GET", `${base}/integrity`)).status, 404);
  eq("a student cannot read saved versions", (await api(a1, "GET", `${base}/entries/${e1.id}/revisions`)).status, 401);
  const xr2 = unzip(Buffer.from(await (await raw(t1, "GET", `${base}/export-xlsx`)).arrayBuffer()));
  check("Excel export includes the pasted text sheet", xr2["xl/worksheets/sheet5.xml"].toString().includes("Photosynthesis is the process"));

  /* ------------------------------------------------------------------ */
  section("6. Q&A wall");
  await api(t1, "POST", `${base}/parts/3/visibility`, { visibility: "hidden" });
  eq("Q&A is unavailable while Part 3 is hidden", (await api(a1, "GET", "/student/qa")).json?.error, "qa_unavailable");
  await api(t1, "POST", `${base}/parts/3/visibility`, { visibility: "visible" });
  const empty = await api(a1, "GET", "/student/qa");
  check("wall opens once Part 3 is visible", empty.status === 200 && empty.json.open === true && empty.json.questions.length === 0);
  eq("question must not be empty", (await api(a1, "POST", "/student/qa", { body: "   " })).status, 400);
  eq("question length limited", (await api(a1, "POST", "/student/qa", { body: "x".repeat(501) })).status, 400);
  const q1 = (await api(a1, "POST", "/student/qa", { body: "Why did the thicker towel hold less water?" })).json.id;
  const q2 = (await api(b1, "POST", "/student/qa", { body: "Could the pour speed matter?" })).json.id;
  const board = (await api(a2, "GET", "/student/qa")).json;
  eq("students see all questions live", board.questions.length, 2);
  check("classmates are anonymous to students", !JSON.stringify(board).includes("Alice") && !JSON.stringify(board).includes("Cara") && board.questions.every((q) => !q.author));
  eq("a student sees which question is theirs", (await api(a1, "GET", "/student/qa")).json.questions.find((q) => q.id === q1).mine, true);
  eq("me too adds a vote", (await api(a2, "PUT", `/student/qa/${q1}/vote`)).json.voted, true);
  eq("me too is counted", (await api(a1, "GET", "/student/qa")).json.questions.find((q) => q.id === q1).votes, 1);
  eq("me too toggles off", (await api(a2, "PUT", `/student/qa/${q1}/vote`)).json.voted, false);
  eq("you cannot vote on your own question", (await api(a1, "PUT", `/student/qa/${q1}/vote`)).json?.error, "own_question");
  eq("a student cannot delete someone else's question", (await api(a2, "DELETE", `/student/qa/${q1}`)).status, 403);
  const tq = (await api(t1, "GET", `${base}/qa`)).json;
  check("teacher sees who asked", tq.questions.find((q) => q.id === q1).author.name === "Alice Lee" && tq.questions.find((q) => q.id === q2).author.group === "Group 2");
  eq("another teacher cannot read the wall", (await api(t2, "GET", `${base}/qa`)).status, 404);
  eq("a student cannot use the teacher wall", (await api(a1, "GET", `${base}/qa`)).status, 401);
  eq("teacher reacts", (await api(t1, "POST", `${base}/qa/${q1}/reaction`, { reaction: "heart" })).json.on, true);
  eq("unknown reaction refused", (await api(t1, "POST", `${base}/qa/${q1}/reaction`, { reaction: "poop" })).status, 400);
  await api(t1, "POST", `${base}/qa/${q1}/reaction`, { reaction: "idea" });
  const reacted = (await api(a2, "GET", "/student/qa")).json.questions.find((q) => q.id === q1);
  check("students see the teacher's reactions", reacted.reactions.heart && reacted.reactions.idea && !reacted.reactions.star);
  eq("teacher reaction toggles off", (await api(t1, "POST", `${base}/qa/${q1}/reaction`, { reaction: "idea" })).json.on, false);
  eq("teacher pins", (await api(t1, "PATCH", `${base}/qa/${q2}`, { pinned: true })).status, 200);
  eq("pinned question comes first", (await api(a1, "GET", "/student/qa")).json.questions[0].id, q2);
  eq("teacher replies", (await api(t1, "PATCH", `${base}/qa/${q1}`, { answerText: "Great question: more fibres, but also more air." })).status, 200);
  const answered = (await api(a2, "GET", "/student/qa")).json.questions.find((q) => q.id === q1);
  check("a reply marks it answered and is visible", answered.answered && /more fibres/.test(answered.answerText));
  eq("teacher hides a question", (await api(t1, "PATCH", `${base}/qa/${q2}`, { hidden: true })).status, 200);
  check("hidden question disappears for students, stays for teacher", !(await api(a1, "GET", "/student/qa")).json.questions.some((q) => q.id === q2) && (await api(t1, "GET", `${base}/qa`)).json.questions.some((q) => q.id === q2 && q.hidden));
  eq("teacher pauses new questions", (await api(t1, "PUT", `${base}/qa-open`, { open: false })).json.open, false);
  eq("students cannot post while paused", (await api(a1, "POST", "/student/qa", { body: "one more?" })).json?.error, "qa_closed");
  check("students can still read while paused", (await api(a1, "GET", "/student/qa")).json.open === false);
  await api(t1, "PUT", `${base}/qa-open`, { open: true });
  let limited = 0;
  for (let i = 0; i < 8; i++) if ((await api(b1, "POST", "/student/qa", { body: `flood ${i}` })).status === 429) limited++;
  check("posting is rate limited", limited >= 1);
  eq("student removes their own question", (await api(a1, "DELETE", `/student/qa/${q1}`)).status, 200);

  /* ------------------------------------------------------------------ */
  section("7. Projector view");
  await api(t1, "POST", `${base}/parts/1/visibility`, { visibility: "open" });
  eq("instructions saved", (await api(t1, "PUT", `${base}/parts/1`, { instructions: "Plan your fair test", webLink: "", questions: [], instructionBlocks: [{ title: "Plan", text: "[b]Choose[/b] one variable", questions: ["What will you change?"] }] })).status, 200);
  await api(t1, "PUT", timer, { minutes: 20, enforce: false });
  const pj = (await api(t1, "GET", `${base}/projector`)).json;
  eq("projector carries the join code", pj.joinCode, S.joinCode);
  eq("projector knows the current part", pj.currentPart, 1);
  check("projector carries the task instructions", pj.parts[0].instructions === "Plan your fair test" && pj.parts[0].tasks[0].title === "Plan" && pj.parts[0].tasks[0].questions[0] === "What will you change?");
  check("projector carries the timer and server time", pj.parts[0].timer?.endsAt > pj.serverTime && typeof pj.serverTime === "number");
  const prog = pj.progress.groups.find((g) => g.members === 2);
  check("projector carries group progress as counts", prog && prog.parts[0].entryCount >= 2 && pj.progress.summary[0].activeGroups === 2);
  check("projector carries Q&A without authors", pj.qa.questions.length >= 1 && pj.qa.questions.every((q) => !q.author) && pj.qa.open === true);
  const pjText = JSON.stringify(pj);
  check("projector shows no student names, emails or drafts", !/Alice|Ben Wong|Cara|example\.com|Photosynthesis is the process/.test(pjText));
  await api(t1, "PATCH", base, { anonymiseSharing: true });
  const pjAnonData = (await api(t1, "GET", `${base}/projector`)).json;
  const pjAnon = JSON.stringify(pjAnonData);
  check("with anonymous sharing, group names stay off the projector", pjAnonData.progress.groups.every((g) => /^Group \d+$/.test(g.name)) && pjAnonData.shares.every((s) => s.label.startsWith("Sample Response")) && !pjAnon.includes("Alice"));
  eq("a student cannot open the projector data", (await api(a1, "GET", `${base}/projector`)).status, 401);
  eq("another teacher cannot open the projector data", (await api(t2, "GET", `${base}/projector`)).status, 404);

  console.log(`\n${pass} passed, ${fails.length} failed`);
  if (fails.length) { console.log("Failures:\n - " + fails.join("\n - ")); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(1); });
