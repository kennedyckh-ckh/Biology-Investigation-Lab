import { route, bad, forbidden, notFound, HttpError, str, partNo, int, type Ctx } from "../router";
import { all, get, run, tx, now, num } from "../db";
import {
  requireStudent,
  assertStudentCanRead,
  assertStudentCanEditOwnWork,
  individualSubmissionInfo,
  submissionInfo,
  partVisibility,
  onlineEditors,
} from "../authz";
import { entriesWhere, validateTag, validateTable, saveImage, deleteImageFile, readImage } from "../entries";
import { automarkEnabled, entryTagsFor, entriesEnabledFor, studentPart } from "../sessions";
import { classBoardFor, critiquePromptsOf, reactionsFor } from "../sharing";
import { attachmentRow, downloadExtraFile, downloadInstructionFile, extraRow } from "../instruction-files";
import { LIMITS, ONLINE_WINDOW_MS, partTitle } from "../constants";
import { aiPolicyFor } from "../ai-policy";
import { answerSubmissionInfo, answersFor } from "../questions";
import { answerSharesFor } from "../answer-shares";
import { assertSubmissionAllowed } from "../timers";

route("GET", "/student/state", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true, allowUnassigned: true });
  const sid = num(sc.session.id);
  const gid = num(sc.group.id);
  const entryTags = entryTagsFor(sid);
  const student = { id: num(sc.student.id), name: sc.student.name, class: sc.student.class, classNo: sc.student.class_no, email: String(sc.student.email ?? "") };
  const session = { title: sc.session.title, archived: sc.session.status !== "active", resultsVisible: !!num(sc.session.results_visible ?? 0) };
  if (num(sc.student.unassigned)) return { student, session, unassigned: true, group: { id: 0, name: "No group", members: [] }, parts: [], entryTags, serverTime: now() };
  const parts = [1, 2, 3]
    .map((part) => {
      const base = studentPart(sid, part, "/api/student", num(sc.student.id));
      if (!base || base.locked) return base;
      return {
        ...base,
        submission: submissionInfo(gid, part),
        individualSubmission: individualSubmissionInfo(num(sc.student.id), part),
        entryCount: num(get("SELECT COUNT(*) AS n FROM entries WHERE group_id=? AND part=? AND deleted_at IS NULL", gid, part)!.n),
      };
    })
    .filter((x) => x !== null);
  const policy = aiPolicyFor(sid);
  const members = all("SELECT s.id,s.name,s.class,s.class_no,p.last_beat FROM students s LEFT JOIN presence p ON p.student_id=s.id WHERE s.group_id=? AND s.unassigned=0 AND s.placeholder=0 ORDER BY s.name", gid).map((m) => ({
    id: num(m.id),
    name: m.name,
    class: m.class,
    classNo: m.class_no,
    me: num(m.id) === num(sc.student.id),
    online: !!m.last_beat && now() - num(m.last_beat) < ONLINE_WINDOW_MS,
  }));
  return {
    student,
    session,
    unassigned: false,
    group: { id: gid, name: sc.group.name, members },
    parts,
    entryTags,
    ai: { guideVisible: policy.guideVisible, declarationVisible: policy.declarationVisible },
    serverTime: now(),
  };
});

route("GET", "/student/parts/:n/attachment", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  return downloadInstructionFile(attachmentRow(num(sc.session.id), part), ctx.query.get("preview") === "1");
});
route("GET", "/student/parts/:n/tasks/:taskId/attachment", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  return downloadInstructionFile(attachmentRow(num(sc.session.id), part, ctx.params.taskId), true);
});

route("GET", "/student/parts/:n/diagram", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  return downloadExtraFile(extraRow(num(sc.session.id), part, "part_diagram"), "part_diagram");
});
route("GET", "/student/parts/:n/tasks/:taskId/pdf", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  return downloadExtraFile(extraRow(num(sc.session.id), part, "task_pdf", ctx.params.taskId), "task_pdf");
});

function entryModeOf(sessionId: number, part: number): "group" | "individual" {
  return get("SELECT entry_mode FROM session_parts WHERE session_id=? AND part=?", sessionId, part)?.entry_mode === "individual" ? "individual" : "group";
}

route("GET", "/student/entries", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.query.get("part"));
  assertStudentCanRead(sc, part);
  const mode = entryModeOf(num(sc.session.id), part);
  const entriesOn = entriesEnabledFor(num(sc.session.id), part);
  // In individual mode each student sees only their own entries; group entries are not collected at all.
  const entries = !entriesOn ? [] : entriesWhere(
    mode === "individual" ? "e.student_id=? AND e.part=?" : "e.group_id=? AND e.part=?",
    mode === "individual" ? num(sc.student.id) : num(sc.group.id),
    part
  ).map((e) => ({ ...e, mine: e.studentId === num(sc.student.id) }));
  const editing = mode === "individual" ? [] : onlineEditors(num(sc.group.id), part, num(sc.student.id)).map((r) => ({ studentId: num(r.student_id), name: r.name, entryId: num(r.editing_entry_id) }));
  const marked = automarkEnabled(num(sc.session.id));
  const answers = answersFor(num(sc.student.id), part);
  return {
    entries, editing, entryMode: mode, entriesEnabled: entriesOn, automarkEnabled: marked,
    answers: marked ? answers : Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, { ...a, correct: null }])),
    answerSubmission: answerSubmissionInfo(num(sc.student.id), part),
    submission: submissionInfo(num(sc.group.id), part),
    individualSubmission: individualSubmissionInfo(num(sc.student.id), part),
  };
});

function bodyText(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw bad("Entry text must be text");
  if (v.length > LIMITS.bodyMax) throw bad(`Entry text is too long (max ${LIMITS.bodyMax} characters)`);
  return v;
}

route("POST", "/student/entries", (ctx) => {
  const sc = requireStudent(ctx);
  const b = ctx.body || {};
  const part = partNo(b.part);
  if (!entriesEnabledFor(num(sc.session.id), part)) throw forbidden("This part only asks you to answer the guiding questions.", "entries_disabled");
  assertStudentCanEditOwnWork(sc, part);
  const tag = validateTag(b.tag, entryTagsFor(num(sc.session.id), part));
  const body = bodyText(b.body);
  const table = validateTable(b.table);
  const image = b.image ? saveImage(b.image) : null;
  const t = now();
  const id = run(
    "INSERT INTO entries(session_id,group_id,part,student_id,tag,body,image_file,table_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    num(sc.session.id),
    num(sc.group.id),
    part,
    num(sc.student.id),
    tag,
    body,
    image,
    table ? JSON.stringify(table) : null,
    t,
    t
  ).id;
  if (body) run("INSERT INTO entry_revisions(entry_id,student_id,body,saved_at) VALUES(?,?,?,?)", id, num(sc.student.id), body, t);
  return { entry: entriesWhere("e.id=?", id).map((e) => ({ ...e, mine: true }))[0] };
});

function ownEntry(ctx: Ctx, sc: ReturnType<typeof requireStudent>) {
  const e = get("SELECT * FROM entries WHERE id=? AND deleted_at IS NULL", Number(ctx.params.id));
  // Another group's entry is reported as not found. A teammate's entry is read-only.
  if (!e || num(e.group_id) !== num(sc.group.id)) throw notFound("Entry not found");
  if (num(e.student_id) !== num(sc.student.id)) throw forbidden("You can only change your own entries. Add your own entry instead.", "not_your_entry");
  return e;
}

route("PATCH", "/student/entries/:id", (ctx) => {
  const sc = requireStudent(ctx);
  const e = ownEntry(ctx, sc);
  if (!entriesEnabledFor(num(sc.session.id), num(e.part))) throw forbidden("This part only asks you to answer the guiding questions.", "entries_disabled");
  assertStudentCanEditOwnWork(sc, num(e.part));
  const b = ctx.body || {};
  const sets: string[] = [];
  const vals: unknown[] = [];
  if ("tag" in b) {
    sets.push("tag=?");
    vals.push(validateTag(b.tag, entryTagsFor(num(sc.session.id), num(e.part)), e.tag));
  }
  let newBody: string | null = null;
  if ("body" in b) {
    newBody = bodyText(b.body);
    sets.push("body=?");
    vals.push(newBody);
  }
  if ("table" in b) {
    const t = validateTable(b.table);
    sets.push("table_json=?");
    vals.push(t ? JSON.stringify(t) : null);
  }
  let oldImage: string | null = null;
  if ("image" in b) {
    oldImage = e.image_file ? String(e.image_file) : null;
    sets.push("image_file=?");
    vals.push(b.image ? saveImage(b.image) : null);
  }
  if (!sets.length) return { entry: entriesWhere("e.id=?", num(e.id)).map((x) => ({ ...x, mine: true }))[0] };
  // Optimistic guard: if the client's copy is older than the server's, tell it instead of silently overwriting.
  if (typeof b.baseUpdatedAt === "number" && b.baseUpdatedAt < num(e.updated_at) && b.force !== true)
    throw new HttpError(409, "stale", "This entry was changed on another device. Reload it before saving.");
  const savedAt = now();
  run(`UPDATE entries SET ${sets.join(",")}, updated_at=? WHERE id=?`, ...vals, savedAt, num(e.id));
  // Keep how the entry grew, so a teacher can review the writing process.
  if (newBody !== null && newBody !== String(e.body)) {
    run("INSERT INTO entry_revisions(entry_id,student_id,body,saved_at) VALUES(?,?,?,?)", num(e.id), num(sc.student.id), newBody, savedAt);
    run("DELETE FROM entry_revisions WHERE entry_id=? AND id NOT IN (SELECT id FROM entry_revisions WHERE entry_id=? ORDER BY id DESC LIMIT 400)", num(e.id), num(e.id));
  }
  if (oldImage) deleteImageFile(oldImage);
  return { entry: entriesWhere("e.id=?", num(e.id)).map((x) => ({ ...x, mine: true }))[0] };
});

route("DELETE", "/student/entries/:id", (ctx) => {
  const sc = requireStudent(ctx);
  const e = ownEntry(ctx, sc);
  if (!entriesEnabledFor(num(sc.session.id), num(e.part))) throw forbidden("This part only asks you to answer the guiding questions.", "entries_disabled");
  assertStudentCanEditOwnWork(sc, num(e.part));
  // Soft delete: submitted snapshots and AI citations stay valid.
  run("UPDATE entries SET deleted_at=?, updated_at=? WHERE id=?", now(), now(), num(e.id));
  run("DELETE FROM shares WHERE entry_id=?", num(e.id));
  return { ok: true };
});

route("POST", "/student/presence", (ctx) => {
  const sc = requireStudent(ctx);
  const b = ctx.body || {};
  const part = partNo(b.part);
  if (partVisibility(num(sc.session.id), part) !== "open") throw forbidden("This part is locked.", "part_locked");
  const individual = individualSubmissionInfo(num(sc.student.id), part);
  const editing = individual.status === "submitted" || b.editingEntryId === null || b.editingEntryId === undefined ? null : int(b.editingEntryId, "editingEntryId");
  run(
    "INSERT INTO presence(student_id,group_id,part,editing_entry_id,last_beat) VALUES(?,?,?,?,?) ON CONFLICT(student_id) DO UPDATE SET part=excluded.part, editing_entry_id=excluded.editing_entry_id, last_beat=excluded.last_beat",
    num(sc.student.id),
    num(sc.group.id),
    part,
    editing,
    now()
  );
  return { ok: true };
});

route("GET", "/student/submit-check", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.query.get("part"));
  assertStudentCanRead(sc, part);
  if (!entriesEnabledFor(num(sc.session.id), part)) throw forbidden("This part only asks you to answer the guiding questions.", "entries_disabled");
  const entries = entriesWhere("e.group_id=? AND e.part=?", num(sc.group.id), part);
  const members = all("SELECT id,name,class,class_no FROM students WHERE group_id=? AND unassigned=0 AND placeholder=0 ORDER BY name", num(sc.group.id)).map((m) => ({
    id: num(m.id),
    name: String(m.name),
    class: String(m.class),
    classNo: String(m.class_no),
    entries: entries.filter((e) => e.studentId === num(m.id)),
  }));
  const editors = onlineEditors(num(sc.group.id), part, num(sc.student.id)).map((r) => ({ studentId: num(r.student_id), name: String(r.name), class: String(r.class), classNo: String(r.class_no) }));
  return { members, editors, entryCount: entries.length, submission: submissionInfo(num(sc.group.id), part) };
});

route("POST", "/student/submit", (ctx) => {
  const sc = requireStudent(ctx);
  const b = ctx.body || {};
  const part = partNo(b.part);
  if (b.confirm !== true) throw bad("Please confirm the submission", "confirm_required");
  assertStudentCanRead(sc, part);
  assertSubmissionAllowed(num(sc.session.id), part, num(sc.student.id));
  if (submissionInfo(num(sc.group.id), part).status === "submitted") throw forbidden("Your group has already submitted this part. Ask your teacher to unlock it for revisions.", "part_submitted");
  if (!entriesEnabledFor(num(sc.session.id), part))
    throw forbidden("This part only asks you to answer the guiding questions; there are no entries to submit.", "entries_disabled");
  if (entryModeOf(num(sc.session.id), part) === "individual")
    throw bad("This part collects individual entries. Use “Submit my work” instead; group submission is turned off for this part.", "individual_mode");
  const gid = num(sc.group.id);
  return tx(() => {
    const entries = entriesWhere("e.group_id=? AND e.part=?", gid, part);
    if (!entries.length) throw bad("Add at least one entry before submitting.", "nothing_to_submit");
    const editors = onlineEditors(gid, part, num(sc.student.id));
    if (editors.length && b.acknowledgeEditors !== true)
      throw new HttpError(409, "editors_active", `${editors.map((e) => String(e.name)).join(", ")} may have unsaved work.`);
    const rev = submissionInfo(gid, part).revision + 1;
    run(
      "INSERT INTO part_submissions(group_id,part,revision,submitted_by,submitted_at,snapshot_json) VALUES(?,?,?,?,?,?)",
      gid,
      part,
      rev,
      num(sc.student.id),
      now(),
      JSON.stringify(entries)
    );
    return { submission: submissionInfo(gid, part) };
  });
});

route("POST", "/student/submit-individual", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.body?.part);
  if (ctx.body?.confirm !== true) throw bad("Please confirm your individual submission.", "confirm_required");
  assertStudentCanRead(sc, part);
  assertSubmissionAllowed(num(sc.session.id), part, num(sc.student.id));
  if (!entriesEnabledFor(num(sc.session.id), part)) throw forbidden("This part only asks you to answer the guiding questions; there is nothing to submit.", "entries_disabled");
  const studentId = num(sc.student.id);
  return tx(() => {
    const latest = individualSubmissionInfo(studentId, part);
    if (latest.status === "submitted") throw new HttpError(409, "individual_submitted", "You already submitted your own work for this part.");
    const entries = entriesWhere("e.student_id=? AND e.part=?", studentId, part);
    if (!entries.length) throw bad("Add at least one of your own entries before submitting.", "nothing_to_submit");
    run("INSERT INTO individual_submissions(student_id,part,revision,submitted_at,snapshot_json) VALUES(?,?,?,?,?)",
      studentId, part, latest.revision + 1, now(), JSON.stringify(entries));
    run("UPDATE presence SET editing_entry_id=NULL WHERE student_id=? AND part=?", studentId, part);
    return { individualSubmission: individualSubmissionInfo(studentId, part) };
  });
});

route("GET", "/student/reference", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.query.get("part"));
  assertStudentCanRead(sc, part);
  if (part === 1) return { parts: [] };
  const gid = num(sc.group.id);
  const earlier = part === 2 ? [1] : [1, 2];
  return {
    parts: earlier.map((p) => {
      const sub = get("SELECT revision,submitted_at,snapshot_json FROM part_submissions WHERE group_id=? AND part=? ORDER BY revision DESC LIMIT 1", gid, p);
      const title = partTitle(p, get("SELECT title FROM session_parts WHERE session_id=? AND part=?", num(sc.session.id), p)?.title);
      return sub
        ? { part: p, title, submitted: true, revision: num(sub.revision), submittedAt: num(sub.submitted_at), entries: JSON.parse(String(sub.snapshot_json)) }
        : { part: p, title, submitted: false, entries: [] };
    }),
  };
});

route("GET", "/student/class", (ctx) => {
  const sc = requireStudent(ctx);
  return { ...classBoardFor(sc.session, num(sc.student.id)), answerShares: answerSharesFor(sc.session, num(sc.student.id)) };
});

route("POST", "/student/critiques", (ctx) => {
  const sc = requireStudent(ctx);
  const b = ctx.body || {};
  const shareId = int(b.shareId, "shareId");
  const share = get("SELECT e.part FROM shares sh JOIN entries e ON e.id=sh.entry_id WHERE sh.id=? AND sh.session_id=? AND e.deleted_at IS NULL", shareId, num(sc.session.id));
  if (!share) throw notFound("That response is not shared with your class.");
  const prompt = critiquePromptsOf(sc.session, num(share.part)).find((p) => p.enabled && p.key === b.promptKey);
  if (!prompt) throw bad("That critique type is not enabled.");
  const body = str(b.body, LIMITS.critiqueMax, "Your critique");
  const n = num(get("SELECT COUNT(*) AS n FROM critiques WHERE share_id=? AND student_id=?", shareId, num(sc.student.id))!.n);
  if (n >= 5) throw bad("You have added the maximum number of critiques to this response.");
  const id = run("INSERT INTO critiques(share_id,student_id,prompt_key,body,created_at) VALUES(?,?,?,?,?)", shareId, num(sc.student.id), prompt.key, body, now()).id;
  return { id };
});

route("PUT", "/student/shares/:id/reaction", (ctx) => {
  const sc = requireStudent(ctx);
  const id = int(ctx.params.id, "Share ID");
  const share = get(
    "SELECT e.student_id FROM shares sh JOIN entries e ON e.id=sh.entry_id WHERE sh.id=? AND sh.session_id=? AND e.deleted_at IS NULL",
    id, num(sc.session.id)
  );
  if (!share) throw notFound("That response is not shared with your class.");
  const studentId = num(sc.student.id);
  if (num(share.student_id) === studentId) throw forbidden("You can only react to classmates' responses.");
  const reaction = ctx.body?.reaction;
  if (reaction === null) run("DELETE FROM share_reactions WHERE share_id=? AND student_id=?", id, studentId);
  else if (reaction === "like" || reaction === "heart") {
    run("INSERT INTO share_reactions(share_id,student_id,reaction) VALUES(?,?,?) ON CONFLICT(share_id,student_id) DO UPDATE SET reaction=excluded.reaction", id, studentId, reaction);
  } else throw bad("Choose Like or Heart.");
  return { reactions: reactionsFor(id, studentId) };
});

route("DELETE", "/student/critiques/:id", (ctx) => {
  const sc = requireStudent(ctx);
  const c = get("SELECT c.id FROM critiques c JOIN shares s ON s.id=c.share_id WHERE c.id=? AND c.student_id=? AND s.session_id=?", Number(ctx.params.id), num(sc.student.id), num(sc.session.id));
  if (!c) throw notFound();
  run("DELETE FROM critiques WHERE id=?", num(c.id));
  return { ok: true };
});

/* Images are served only through this permission-checked route. */
route("GET", "/images/:id", (ctx) => {
  const e = get("SELECT e.*, s.teacher_id FROM entries e JOIN sessions s ON s.id=e.session_id WHERE e.id=? AND e.deleted_at IS NULL", Number(ctx.params.id));
  if (!e || !e.image_file) throw notFound();
  let allowed = false;
  if (ctx.auth.staff?.role === "teacher" && num(e.teacher_id) === ctx.auth.staff.id) allowed = true;
  if (!allowed && ctx.auth.studentId) {
    const st = get("SELECT session_id,group_id,unassigned FROM students WHERE id=?", ctx.auth.studentId);
    if (st && !num(st.unassigned) && num(st.group_id) === num(e.group_id)) allowed = true;
    else if (st && num(st.session_id) === num(e.session_id) && get("SELECT 1 FROM shares WHERE entry_id=?", num(e.id))) allowed = true;
  }
  if (!allowed) throw notFound();
  const img = readImage(String(e.image_file));
  if (!img) throw notFound();
  return new Response(new Uint8Array(img.data), { headers: { "Content-Type": img.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=60", "Content-Disposition": "inline" } });
});
