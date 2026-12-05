// Tests for: student-started timers, the responsible-AI guidance page and the AI-use declaration.
// Needs a RUNNING server and a fresh database:  BASE=http://localhost:3100 DATA_DIR=./data node scripts/test-ai-use-timer.mjs
// DATA_DIR (same folder the server uses) is optional; it lets the time-up check move a student's start time into the past.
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


async function main() {
  const t1 = actor("t1"), t2 = actor("t2");
  await api(t1, "POST", "/auth/login", { email: "teacher1@school.test", password: "Teacher1!demo" });
  await api(t2, "POST", "/auth/login", { email: "teacher2@school.test", password: "Teacher2!demo" });
  const sid = (await api(t1, "POST", "/teacher/sessions", { title: "Timer and AI-use session" })).json.id;
  const base = `/teacher/sessions/${sid}`;
  const S = (await api(t1, "GET", base)).json;
  const g = S.groups[0].id;
  const join = (who, name, no) => api(who, "POST", "/student/join", { code: S.joinCode, name, class: "8Y", classNo: no, groupId: g });
  const a = actor("a"), b = actor("b");
  eq("students join", [(await join(a, "Ada Lam", "1")).status, (await join(b, "Bo Ho", "2")).status].join(","), "200,200");
  const add = (who, body) => api(who, "POST", "/student/entries", { part: 1, tag: "Overall design", body });

  section("Student-started timer");
  const timer = `${base}/parts/1/timer`;
  const set = await api(t1, "PUT", timer, { minutes: 15, enforce: true, mode: "student" });
  eq("teacher sets a student-started limit", set.json?.timer?.mode, "student");
  eq("duration is stored", set.json.timer.durationMs, 15 * 60_000);
  const st = (await api(a, "GET", "/student/state")).json.parts[0].timer;
  check("student sees a not-started timer", st.mode === "student" && st.notStarted === true);
  const blocked = await add(a, "before start");
  eq("writing is refused before the student starts", blocked.json?.error, "timer_not_started");
  eq("submitting is refused before the student starts", (await api(a, "POST", "/student/submit-individual", { part: 1, confirm: true })).json?.error, "timer_not_started");
  const go = await api(a, "POST", "/student/timer/start", { part: 1 });
  check("student starts their own timer", go.status === 200 && go.json.timer.endsAt - go.json.timer.startedAt === 15 * 60_000);
  const again = await api(a, "POST", "/student/timer/start", { part: 1 });
  eq("pressing Start again does not restart", again.json.timer.startedAt, go.json.timer.startedAt);
  eq("after starting, writing works", (await add(a, "after start")).status, 200);
  eq("another student is still waiting", (await api(b, "GET", "/student/state")).json.parts[0].timer.notStarted, true);
  const teacherView = (await api(t1, "GET", `${base}/status`)).json;
  const tt = teacherView?.timers?.[0]?.timer;
  check("teacher sees how many students started", tt && tt.startedCount === 1 && tt.expiredCount === 0, JSON.stringify(tt));
  const ext = await api(t1, "POST", `${timer}/extend`, { minutes: 5 });
  eq("extend adds minutes to every student", ext.json.timer.durationMs, 20 * 60_000);
  if (process.env.DATA_DIR) {
    const sqlite = process.getBuiltinModule("node:sqlite");
    const db = new sqlite.DatabaseSync(path.join(process.env.DATA_DIR, process.env.DB_FILE || "app.db"));
    db.exec("PRAGMA busy_timeout=5000");
    db.prepare("UPDATE student_timers SET started_at=? WHERE session_id=? AND part=1").run(Date.now() - 60 * 60_000, sid);
    db.close();
    eq("when a student's time is up, writing is refused", (await add(a, "too late")).json?.error, "time_up");
    eq("when a student's time is up, submitting is refused by default", (await api(a, "POST", "/student/submit-individual", { part: 1, confirm: true })).json?.error, "time_up");
    eq("teacher sees students out of time", (await api(t1, "GET", `${base}/status`)).json.timers[0].timer.expiredCount, 1);
  }
  const unlocked = await api(t1, "PUT", timer, { minutes: 15, enforce: false, mode: "student" });
  eq("a non-locking student timer is allowed", unlocked.json.timer.enforce, false);
  eq("with no lock, writing works before starting", (await add(b, "no lock")).status, 200);
  const cls = await api(t1, "PUT", timer, { minutes: 10, enforce: true });
  check("teacher can still start a whole-class timer", cls.json.timer.mode === "class" && cls.json.timer.endsAt - cls.json.timer.startedAt === 10 * 60_000);
  eq("students can't start a whole-class timer themselves", (await api(a, "POST", "/student/timer/start", { part: 1 })).status, 409);
  eq("projector shows class timers", (await api(t1, "GET", `${base}/projector`)).json?.parts?.[0]?.timer?.mode, "class");
  await api(t1, "PUT", timer, { minutes: 10, enforce: true, mode: "student" });
  eq("projector leaves out per-student timers", (await api(t1, "GET", `${base}/projector`)).json?.parts?.[0]?.timer, null);
  eq("teacher stops the timer", (await api(t1, "DELETE", timer)).status, 200);

  section("AI guidance and declaration pages");
  const pol = (await api(t1, "GET", `${base}/ai-policy`)).json;
  check("draft guidance is provided", pol.guideIsDraft && pol.guideText.includes("Using AI responsibly"));
  check("both pages start hidden", pol.guideVisible === false && pol.declarationVisible === false);
  const st0 = (await api(a, "GET", "/student/state")).json;
  check("student state reports both pages hidden", st0.ai && !st0.ai.guideVisible && !st0.ai.declarationVisible);
  eq("student cannot open hidden guidance", (await api(a, "GET", "/student/ai-guide")).status, 403);
  eq("student cannot open hidden declaration", (await api(a, "GET", "/student/ai-declaration")).status, 403);
  eq("another teacher cannot edit", (await api(t2, "PUT", `${base}/ai-policy`, { guideVisible: true })).status, 404);
  eq("a student cannot edit", (await api(a, "PUT", `${base}/ai-policy`, { guideVisible: true })).status, 401);
  await api(t1, "PUT", `${base}/ai-policy`, { guideText: "[b]Our class rules[/b]\n- Think first", guideVisible: true });
  eq("student reads the teacher's guidance", (await api(a, "GET", "/student/ai-guide")).json?.text, "[b]Our class rules[/b]\n- Think first");
  eq("bad option lists are refused", (await api(t1, "PUT", `${base}/ai-policy`, { declaration: { intro: "x", options: [] } })).status, 400);
  const opts = ["I did not use AI.", "I used AI to explain ideas.", "I used AI for grammar."];
  await api(t1, "PUT", `${base}/ai-policy`, { declaration: { intro: "Be honest.", options: opts, askTools: true, askDetails: false }, declarationVisible: true });
  const d = (await api(a, "GET", "/student/ai-declaration")).json;
  check("student sees the teacher's options", JSON.stringify(d.config.options) === JSON.stringify(opts) && d.declaration === null);
  eq("an empty declaration is refused", (await api(a, "PUT", "/student/ai-declaration", { choices: [] })).status, 400);
  eq("made-up options are refused", (await api(a, "PUT", "/student/ai-declaration", { choices: ["Something else"] })).status, 400);
  const saved = await api(a, "PUT", "/student/ai-declaration", { choices: [opts[1], opts[2], "fake"], tools: "ChatGPT", details: "ignored" });
  check("student saves a declaration", saved.status === 200 && saved.json.declaration.choices.length === 2 && saved.json.declaration.tools === "ChatGPT");
  eq("details are not kept when the teacher doesn't ask for them", saved.json.declaration.details, "");
  const list = (await api(t1, "GET", `${base}/ai-declarations`)).json.students;
  check("teacher sees who declared", list.length === 2 && list.find((s) => s.name === "Ada Lam").declaration.choices[0] === opts[1] && list.find((s) => s.name === "Bo Ho").declaration === null);
  eq("another teacher cannot read declarations", (await api(t2, "GET", `${base}/ai-declarations`)).status, 404);
  await api(t1, "PUT", `${base}/ai-policy`, { guideText: null, declarationVisible: false });
  check("restore draft guidance", (await api(t1, "GET", `${base}/ai-policy`)).json.guideIsDraft === true);
  eq("hiding the declaration closes it to students", (await api(a, "PUT", "/student/ai-declaration", { choices: [opts[0]] })).status, 403);

  section("Copy session keeps AI settings, not declarations");
  await api(t1, "PUT", `${base}/ai-policy`, { guideVisible: true, guideText: "Custom" });
  const copyId = (await api(t1, "POST", `${base}/clone`, { title: "Copy" })).json.id;
  const cp = (await api(t1, "GET", `/teacher/sessions/${copyId}/ai-policy`)).json;
  check("copy keeps guidance and options", cp.guideText === "Custom" && cp.guideVisible && JSON.stringify(cp.declaration.options) === JSON.stringify(opts));
  eq("copy has no declarations", (await api(t1, "GET", `/teacher/sessions/${copyId}/ai-declarations`)).json.students.length, 0);

  console.log(`\n${pass} passed, ${fails.length} failed`);
  if (fails.length) { console.log(fails.join("\n")); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(1); });
