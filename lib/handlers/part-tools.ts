import { route, bad, forbidden, notFound, str, partNo, HttpError, type Ctx } from "../router";
import { all, get, run, tx, now, num, audit, type Row } from "../db";
import { requireStudent, assertStudentCanRead, assertStudentCanEdit, ownSetupSession, ownSession, mustBeActive, requireTeacher } from "../authz";
import { partTitle, LIMITS, isAnswerable, choicesOf, isGraded, QUESTION_TYPES, type GuidingQuestion } from "../constants";
import { receiveInstructionFile, removeInstructionFile } from "../instruction-files";
import { extractPdfText } from "../pdf-text";
import { passagesFromText, nudgeReply } from "../hintbot";
import { automarkEnabled, chatEnabled, chatName, partConfig, setQuestions, touchDesignTemplate } from "../sessions";
import { parseInstructionsDocx } from "../docx-import";
import { answerQuestion, answerSnapshot, answerSubmissionInfo, answersFor, findQuestion, questionsOf, scoreFor } from "../questions";
import { assertSubmissionAllowed } from "../timers";
import { deleteImageFile, entriesWhere, readImage, saveImage } from "../entries";
import { docx, type DocBlock } from "../docx";
import { xlsx, type Sheet } from "../xlsx";
import { plainText } from "../text";
import { UPLOAD_DIR } from "../db";
import path from "node:path";
import fs from "node:fs";

/* ---------------- Teacher: the hint-chatbot PDF for each part ---------------- */

function setupTarget(ctx: Ctx) {
  const s = ownSetupSession(ctx, ctx.params.id);
  mustBeActive(s);
  return { s, studentVisiblePart: partNo(ctx.params.n) };
}

route("PUT", "/teacher/sessions/:id/parts/:n/chat", async (ctx) => {
  const { s } = setupTarget(ctx);
  const sid = num(s.id);
  const part = partNo(ctx.params.n);
  const file = await receiveInstructionFile(ctx.req, false, true);
  try {
    const data = fs.readFileSync(path.join(UPLOAD_DIR, "instructions", file.storageName));
    const excerpt = extractPdfText(data);
    if (excerpt.length < 60) {
      throw bad("This PDF has no readable text (it may be a scan). Upload a text-based PDF, or export it again from Word or Google Docs.", "pdf_no_text");
    }
    const old = get("SELECT storage_name FROM part_chat WHERE session_id=? AND part=?", sid, part);
    run(
      "INSERT INTO part_chat(session_id,part,enabled,storage_name,name,size,excerpt) VALUES(?,?,1,?,?,?,?) ON CONFLICT(session_id,part) DO UPDATE SET enabled=1,storage_name=excluded.storage_name,name=excluded.name,size=excluded.size,excerpt=excluded.excerpt",
      sid, part, file.storageName, file.name, file.size, excerpt
    );
    if (old?.storage_name) removeInstructionFile(String(old.storage_name));
    return { chat: { ...chatNameOf(sid, part), enabled: true, name: file.name, size: file.size } };
  } catch (error) {
    removeInstructionFile(file.storageName);
    throw error;
  }
}, { binary: true });

route("PATCH", "/teacher/sessions/:id/parts/:n/chat", (ctx) => {
  const { s } = setupTarget(ctx);
  const sid = num(s.id);
  const part = partNo(ctx.params.n);
  const row = get("SELECT * FROM part_chat WHERE session_id=? AND part=?", sid, part);
  const botName = ctx.body?.name === undefined ? String(row?.bot_name ?? "").trim() : str(ctx.body.name, LIMITS.botNameMax, "Bot name", { optional: true }).trim();
  if (!row) {
    // A teacher can name the bot before uploading its PDF; it stays off until a PDF arrives.
    if (ctx.body?.name === undefined) throw notFound("Upload a PDF before turning the hint chatbot on.");
    run("INSERT INTO part_chat(session_id,part,enabled,storage_name,name,size,excerpt,bot_name) VALUES(?,?,0,'','',0,'',?)", sid, part, botName);
    return { chat: { enabled: false, name: "", size: 0, botName: botName || "Hint helper" } };
  }
  const enabled = ctx.body?.enabled === undefined ? !!num(row.enabled) : ctx.body.enabled === true;
  if (enabled && !String(row.excerpt ?? "").trim()) throw bad("This PDF has no readable text. Replace it with a text-based PDF.", "pdf_no_text");
  run("UPDATE part_chat SET enabled=?, bot_name=? WHERE session_id=? AND part=?", enabled ? 1 : 0, botName, sid, part);
  return { chat: { ...chatNameOf(sid, part), enabled, name: String(row.name ?? ""), size: num(row.size), botName } };
});

route("DELETE", "/teacher/sessions/:id/parts/:n/chat", (ctx) => {
  const { s } = setupTarget(ctx);
  const sid = num(s.id);
  const part = partNo(ctx.params.n);
  const row = get("SELECT storage_name FROM part_chat WHERE session_id=? AND part=?", sid, part);
  run("DELETE FROM part_chat WHERE session_id=? AND part=?", sid, part);
  if (row?.storage_name) removeInstructionFile(String(row.storage_name));
  return { chat: { enabled: false, name: "", size: 0, botName: "" } };
});

function chatNameOf(sessionId: number, part: number) {
  return { botName: chatName(sessionId, part) };
}

/* ---------------- Teacher: one hint PDF for a specific guiding question ---------------- */

function questionTarget(ctx: Ctx) {
  const { s } = setupTarget(ctx);
  const sid = num(s.id);
  const part = partNo(ctx.params.n);
  const key = decodeURIComponent(ctx.params.key);
  const found = findQuestion(sid, part, key);
  if (!found) throw notFound("That guiding question no longer exists. Save the part first, or reload the page.");
  return { sid, part, key };
}

route("PUT", "/teacher/sessions/:id/parts/:n/questions/:key/chat", async (ctx) => {
  const { sid, part, key } = questionTarget(ctx);
  const file = await receiveInstructionFile(ctx.req, false, true);
  try {
    const data = fs.readFileSync(path.join(UPLOAD_DIR, "instructions", file.storageName));
    const excerpt = extractPdfText(data);
    if (excerpt.length < 60) throw bad("This PDF has no readable text (it may be a scan). Upload a text-based PDF, or export it again from Word or Google Docs.", "pdf_no_text");
    const old = get("SELECT storage_name FROM question_chat WHERE session_id=? AND part=? AND question_key=?", sid, part, key);
    run(
      "INSERT INTO question_chat(session_id,part,question_key,enabled,name,size,storage_name,excerpt) VALUES(?,?,?,1,?,?,?,?) ON CONFLICT(session_id,part,question_key) DO UPDATE SET enabled=1,name=excluded.name,size=excluded.size,storage_name=excluded.storage_name,excerpt=excluded.excerpt",
      sid, part, key, file.name, file.size, file.storageName, excerpt
    );
    if (old?.storage_name) removeInstructionFile(String(old.storage_name));
    return { chat: { key, enabled: true, name: file.name, size: file.size } };
  } catch (error) {
    removeInstructionFile(file.storageName);
    throw error;
  }
}, { binary: true });

route("PATCH", "/teacher/sessions/:id/parts/:n/questions/:key/chat", (ctx) => {
  const { sid, part, key } = questionTarget(ctx);
  const row = get("SELECT * FROM question_chat WHERE session_id=? AND part=? AND question_key=?", sid, part, key);
  if (!row) throw notFound("Upload a PDF before changing this question's hint bot.");
  const enabled = ctx.body?.enabled === undefined ? !!num(row.enabled) : ctx.body.enabled === true;
  run("UPDATE question_chat SET enabled=? WHERE session_id=? AND part=? AND question_key=?", enabled ? 1 : 0, sid, part, key);
  return { chat: { key, enabled, name: String(row.name ?? ""), size: num(row.size) } };
});

route("DELETE", "/teacher/sessions/:id/parts/:n/questions/:key/chat", (ctx) => {
  const { sid, part, key } = questionTarget(ctx);
  const row = get("SELECT storage_name FROM question_chat WHERE session_id=? AND part=? AND question_key=?", sid, part, key);
  run("DELETE FROM question_chat WHERE session_id=? AND part=? AND question_key=?", sid, part, key);
  if (row?.storage_name) removeInstructionFile(String(row.storage_name));
  return { chat: { key, enabled: false, name: "", size: 0 } };
});

/* ---------------- Student: ask the hint chatbot ---------------- */

const recent = new Map<string, number[]>();

route("POST", "/student/parts/:n/hint", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  const sid = num(sc.session.id);
  if (!chatEnabled(sid, part)) throw notFound("There is no hint helper for this part.");
  const message = str(ctx.body?.message, LIMITS.chatMessageMax, "Your question");
  // Simple in-memory throttle (per process), so one student cannot flood the panel.
  const key = `${num(sc.student.id)}:${part}`;
  const t = Date.now();
  const times = (recent.get(key) ?? []).filter((x) => t - x < 60_000);
  if (times.length >= LIMITS.chatPerMinute) throw bad("Give the helper a moment. Try again in a minute.", "chat_slow_down");
  times.push(t);
  recent.set(key, times);

  const row = get("SELECT excerpt FROM part_chat WHERE session_id=? AND part=?", sid, part);
  const passages = passagesFromText(String(row?.excerpt ?? ""));
  return { reply: nudgeReply(message, passages), at: now() };
});

/* ---------------- Student: answers to guiding questions, with immediate marking ---------------- */

route("GET", "/student/parts/:n/answers", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  const sid = num(sc.session.id);
  const answers = answersFor(num(sc.student.id), part);
  const marked = automarkEnabled(sid);
  const graded = questionsOf(sid, part).filter((q) => isAnswerable(q.question.type));
  return {
    answers: marked ? answers : Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, { ...a, correct: null }])),
    submission: answerSubmissionInfo(num(sc.student.id), part),
    gradedTotal: graded.filter((q) => (q.question.correct?.length ?? 0) > 0).length,
    questions: graded.map((q) => ({ key: q.key, type: q.question.type, taskId: q.taskId })),
  };
});

route("POST", "/student/parts/:n/answers", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanEdit(sc, part);
  const sid = num(sc.session.id);
  if (answerSubmissionInfo(num(sc.student.id), part).status === "submitted") {
    throw forbidden("Your answers are submitted. Ask your teacher to reopen them if you need to change something.", "answers_submitted");
  }
  const key = str(ctx.body?.key, 120, "Question");
  const found = findQuestion(sid, part, key);
  if (!found) throw notFound("That question is not part of this part any more.");
  if (!isAnswerable(found.question.type)) throw bad("This question does not take an answer.", "question_not_answerable");
  const photoOnly = found.question.type === "photo";
  const imageGiven = "image" in (ctx.body ?? {});
  const photoValue = ctx.body?.image;
  // Photo-only questions: removing the photo removes the answer.
  if (photoOnly && imageGiven && (photoValue === null || photoValue === "")) {
    const studentId = num(sc.student.id);
    const old = get("SELECT image_file FROM question_responses WHERE student_id=? AND part=? AND question_key=?", studentId, part, key);
    run("DELETE FROM question_responses WHERE student_id=? AND part=? AND question_key=?", studentId, part, key);
    if (old?.image_file) deleteImageFile(String(old.image_file));
    return { key, value: "", correct: null, hasPhoto: false, updatedAt: now() };
  }
  const { value, correct } = answerQuestion(found.question, ctx.body?.value);
  const wantsPhoto = imageGiven && photoValue !== null && photoValue !== "";
  if (photoOnly && !wantsPhoto) throw bad("Attach a photo to answer this question.", "photo_required");
  if (wantsPhoto && !found.question.allowPhoto && !photoOnly) throw bad("This question does not accept a photo.", "photo_not_allowed");
  const studentId = num(sc.student.id);
  const old = get("SELECT image_file FROM question_responses WHERE student_id=? AND part=? AND question_key=?", studentId, part, key);
  const oldFile = old?.image_file ? String(old.image_file) : null;
  let imageFile: string | null = oldFile;
  if ("image" in (ctx.body ?? {})) {
    if (ctx.body.image === null || ctx.body.image === "") imageFile = null;
    else imageFile = saveImage(ctx.body.image);
  }
  run(
    "INSERT INTO question_responses(session_id,part,student_id,question_key,value_json,correct,image_file,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(student_id,part,question_key) DO UPDATE SET value_json=excluded.value_json, correct=excluded.correct, image_file=excluded.image_file, updated_at=excluded.updated_at",
    sid, part, studentId, key, JSON.stringify(value), correct === null ? null : correct ? 1 : 0, imageFile, now()
  );
  if (oldFile && oldFile !== imageFile) deleteImageFile(oldFile);
  return { key, value, correct: automarkEnabled(sid) ? correct : null, hasPhoto: !!imageFile, updatedAt: now() };
});

/** The photo a student attached to one guiding-question answer. */
route("GET", "/student/parts/:n/answers/:key/image", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true });
  const part = partNo(ctx.params.n);
  const key = decodeURIComponent(ctx.params.key);
  const row = get("SELECT image_file FROM question_responses WHERE student_id=? AND part=? AND question_key=?", num(sc.student.id), part, key);
  const img = row?.image_file ? readImage(String(row.image_file)) : null;
  if (!img) throw notFound("No photo is attached to that answer.");
  return new Response(new Uint8Array(img.data), {
    headers: { "Content-Type": img.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=60", "Content-Disposition": "inline" },
  });
});

/* ---------------- Teacher: review a student's answers and photos ---------------- */

function teacherAnswerTarget(ctx: Ctx) {
  const s = ownSession(ctx, ctx.params.id);
  const part = partNo(ctx.params.part);
  const student = get("SELECT id,name,class,class_no FROM students WHERE id=? AND session_id=?", Number(ctx.params.studentId), num(s.id));
  if (!student) throw notFound("Student not found in this session.");
  return { s, part, student, studentId: num(student.id) };
}

route("GET", "/teacher/sessions/:id/students/:studentId/parts/:part/answers", (ctx) => {
  const { s, part, student, studentId } = teacherAnswerTarget(ctx);
  const sid = num(s.id);
  const answers = answersFor(studentId, part);
  return {
    student: { id: studentId, name: String(student.name), class: String(student.class), classNo: String(student.class_no) },
    part,
    items: questionsOf(sid, part).map((q) => {
      const a = answers[q.key];
      return {
        key: q.key,
        taskTitle: q.taskTitle,
        text: q.question.text,
        type: q.question.type,
        criterion: q.question.criterion ?? "",
        choices: choicesOf(q.question),
        correct: q.question.correct ?? [],
        answer: a?.value ?? null,
        correctAnswer: automarkEnabled(sid) ? a?.correct ?? null : null,
        hasPhoto: !!a?.hasPhoto,
        updatedAt: a?.updatedAt ?? null,
        imageUrl: a?.hasPhoto ? `/api/teacher/sessions/${sid}/students/${studentId}/parts/${part}/answers/${encodeURIComponent(q.key)}/image?v=${a?.updatedAt ?? 0}` : null,
      };
    }).filter((item) => item.answer !== null || item.hasPhoto),
  };
});

route("GET", "/teacher/sessions/:id/students/:studentId/parts/:part/answers/:key/image", (ctx) => {
  const { part, studentId } = teacherAnswerTarget(ctx);
  const key = decodeURIComponent(ctx.params.key);
  const row = get("SELECT image_file FROM question_responses WHERE student_id=? AND part=? AND question_key=?", studentId, part, key);
  const img = row?.image_file ? readImage(String(row.image_file)) : null;
  if (!img) throw notFound("No photo is attached to that answer.");
  return new Response(new Uint8Array(img.data), {
    headers: { "Content-Type": img.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=60", "Content-Disposition": "inline" },
  });
});

/** Students can submit their guiding-question answers at any time while the part is open, including before the timer ends. */
route("POST", "/student/parts/:n/answers/submit", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  assertSubmissionAllowed(num(sc.session.id), part, num(sc.student.id));
  if (ctx.body?.confirm !== true) throw bad("Confirm that you want to submit your answers.", "confirm_required");
  const studentId = num(sc.student.id);
  const latest = answerSubmissionInfo(studentId, part);
  if (latest.status === "submitted") throw new HttpError(409, "answers_submitted", "You already submitted your answers for this part.");
  const snapshot = answerSnapshot(studentId, part);
  if (!snapshot.length) throw bad("Answer at least one guiding question before submitting.", "nothing_to_submit");
  const revision = latest.revision + 1;
  run(
    "INSERT INTO question_submissions(student_id,part,revision,submitted_at,snapshot_json) VALUES(?,?,?,?,?)",
    studentId, part, revision, now(), JSON.stringify(snapshot)
  );
  return { submission: answerSubmissionInfo(studentId, part) };
});

route("POST", "/teacher/sessions/:id/students/:studentId/parts/:part/answers/unlock", (ctx) => {
  const { studentId, part } = teacherAnswerTarget(ctx);
  const latest = answerSubmissionInfo(studentId, part);
  if (latest.status !== "submitted") throw new HttpError(409, "not_submitted", "This student has not submitted answers for this part.");
  run(
    "UPDATE question_submissions SET unlocked_at=? WHERE student_id=? AND part=? AND revision=?",
    now(), studentId, part, latest.revision
  );
  return { ok: true, submission: answerSubmissionInfo(studentId, part) };
});

/* ---------------- Student: ask the hint bot attached to one guiding question ---------------- */

route("POST", "/student/parts/:n/questions/:key/hint", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  const sid = num(sc.session.id);
  const key = decodeURIComponent(ctx.params.key);
  const found = findQuestion(sid, part, key);
  if (!found) throw notFound("That guiding question is not available.");
  const row = get("SELECT enabled,excerpt FROM question_chat WHERE session_id=? AND part=? AND question_key=?", sid, part, key);
  if (!row || !num(row.enabled) || !String(row.excerpt ?? "").trim()) throw notFound("There is no hint helper for this question.");
  const message = str(ctx.body?.message, LIMITS.chatMessageMax, "Your question");
  const throttle = `${num(sc.student.id)}:${part}:${key}`;
  const t = Date.now();
  const times = (recent.get(throttle) ?? []).filter((x) => t - x < 60_000);
  if (times.length >= LIMITS.chatPerMinute) throw bad("Give the helper a moment. Try again in a minute.", "chat_slow_down");
  times.push(t);
  recent.set(throttle, times);
  return { reply: nudgeReply(message, passagesFromText(String(row.excerpt))), at: now() };
});

/* ---------------- Student: download their submitted work as a Word document ---------------- */

function safeFile(s: string, max = 40) {
  return s.replace(/[^A-Za-z0-9一-鿿]+/g, "_").replace(/^_+|_+$/g, "").slice(0, max) || "file";
}

function when(t: number) {
  return new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

function richParagraphs(text: string): DocBlock[] {
  return plainText(text)
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => (/^[-•*]\s+/.test(line) ? { kind: "bullet" as const, text: line.replace(/^[-•*]\s+/, "") } : { kind: "paragraph" as const, text: line }));
}

route("GET", "/student/download.docx", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true });
  const sid = num(sc.session.id);
  const studentId = num(sc.student.id);
  const rawPart = ctx.query.get("part") ?? "all";
  const parts = rawPart === "all" ? [1, 2, 3] : [partNo(rawPart)];

  const blocks: DocBlock[] = [
    { kind: "title", text: String(sc.session.title) },
    { kind: "subtitle", text: `${sc.student.name} · ${sc.student.class} · Class no. ${sc.student.class_no}` },
  ];

  let included = 0;
  for (const part of parts) {
    // A hidden part is not theirs to download; a locked one they have seen is fine.
    const pr = get("SELECT visibility,title FROM session_parts WHERE session_id=? AND part=?", sid, part);
    if (!pr || pr.visibility === "hidden") continue;
    const title = partTitle(part, pr.title);
    const own = entriesWhere("e.student_id=? AND e.part=? AND e.session_id=?", studentId, part, sid);
    if (!own.length) continue;

    const individual = get(
      "SELECT revision,submitted_at FROM individual_submissions WHERE student_id=? AND part=? ORDER BY revision DESC LIMIT 1",
      studentId, part
    );
    const groupSub = get(
      "SELECT ps.revision,ps.submitted_at FROM part_submissions ps WHERE ps.group_id=? AND ps.part=? ORDER BY ps.revision DESC LIMIT 1",
      num(sc.group.id), part
    );
    const status = individual
      ? `Your submitted work · revision ${num(individual.revision)} · ${when(num(individual.submitted_at))}`
      : groupSub
        ? `Submitted with your group · revision ${num(groupSub.revision)} · ${when(num(groupSub.submitted_at))}`
        : "Working copy (not submitted yet)";

    if (included > 0) blocks.push({ kind: "spacer" });
    blocks.push({ kind: "heading", text: title }, { kind: "meta", text: status });
    included += 1;

    for (const e of [...own].sort((a, b) => a.createdAt - b.createdAt)) {
      blocks.push({ kind: "subheading", text: `${e.tag || "Entry"} · ${when(e.createdAt)}` });
      blocks.push(...richParagraphs(e.body));
      if (e.table) {
        blocks.push({ kind: "spacer" }, { kind: "table", columns: e.table.columns, rows: e.table.rows });
      }
      if (e.hasImage) {
        const row = get("SELECT image_file FROM entries WHERE id=?", e.id);
        const img = row?.image_file ? readImage(String(row.image_file)) : null;
        if (img) {
          const ext = String(row!.image_file).endsWith(".png") ? "png" : String(row!.image_file).endsWith(".webp") ? null : "jpg";
          if (ext) {
            blocks.push({ kind: "image", data: img.data, ext: ext as "png" | "jpg", alt: `Evidence attached to ${e.tag || "entry"}` });
          } else {
            blocks.push({ kind: "meta", text: "A WebP image was attached. Open it in the app; Word documents support PNG and JPEG images." });
          }
        }
      }
    }
  }

  if (!included) throw notFound("There is no work to download for that part yet.");

  blocks.push({ kind: "spacer" }, {
    kind: "meta",
    text: `Downloaded ${when(now())} from Scientific Investigations. This document contains only your own entries.`,
  });

  const buf = docx(blocks);
  const name = `${safeFile(String(sc.session.title))}_${safeFile(String(sc.student.name))}_${rawPart === "all" ? "all_parts" : `part_${rawPart}`}.docx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
});


/* ---------------- Teacher: download all instructions and guiding questions as Word ---------------- */

function questionBlocks(q: GuidingQuestion, number: number): DocBlock[] {
  const format = QUESTION_TYPES.find((t) => t.value === q.type)?.label ?? "Open question";
  const out: DocBlock[] = [{ kind: "paragraph", text: `${number}. ${q.text}` }];
  if (q.criterion) out.push({ kind: "meta", text: `Tag: ${q.criterion}` });
  const choices = choicesOf(q);
  if (choices.length) {
    out.push({
      kind: "paragraph",
      text: choices.map((c, i) => {
        const mark = isGraded(q.type) && (q.correct ?? []).includes(i) ? "  ✓ answer" : "";
        return `   ${String.fromCharCode(65 + i)}. ${c}${mark}`;
      }).join("\n"),
    });
  }
  out.push({ kind: "meta", text: `Format: ${format}${q.allowPhoto ? " · photo allowed" : ""}${isGraded(q.type) && !(q.correct?.length) ? " · no answer key set" : ""}` });
  return out;
}

/* ---------------- Student: download their guiding-question answers as Word ---------------- */

route("GET", "/student/download-answers.docx", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true });
  const sid = num(sc.session.id);
  const studentId = num(sc.student.id);
  const rawPart = ctx.query.get("part") ?? "all";
  const parts = rawPart === "all" ? [1, 2, 3] : [partNo(rawPart)];
  const blocks: DocBlock[] = [
    { kind: "title", text: "My guiding-question answers" },
    { kind: "subtitle", text: `${String(sc.session.title)} · ${String(sc.student.name)} · ${String(sc.student.class)} · No. ${String(sc.student.class_no)}` },
  ];
  let included = 0;
  for (const part of parts) {
    const pr = get("SELECT visibility,title FROM session_parts WHERE session_id=? AND part=?", sid, part);
    if (!pr || pr.visibility === "hidden") continue;
    const answers = answersFor(studentId, part);
    const qs = questionsOf(sid, part).filter((q) => answers[q.key]);
    if (!qs.length) continue;
    if (included > 0) blocks.push({ kind: "spacer" });
    blocks.push({ kind: "heading", text: partTitle(part, pr.title) });
    included += 1;
    qs.forEach((q, i) => {
      const a = answers[q.key];
      blocks.push({ kind: "subheading", text: q.question.criterion ? `${i + 1}. ${q.question.text}  [${q.question.criterion}]` : `${i + 1}. ${q.question.text}` });
      if (q.taskTitle) blocks.push({ kind: "meta", text: q.taskTitle });
      const typeLabel = QUESTION_TYPES.find((t) => t.value === q.question.type)?.label ?? q.question.type;
      blocks.push({ kind: "meta", text: typeLabel });
      const choices = choicesOf(q.question);
      let answerText = "";
      if (q.question.type === "checkbox" && Array.isArray(a.value)) answerText = (a.value as number[]).map((n) => choices[n]).filter(Boolean).join(", ");
      else if (q.question.type === "mc" || q.question.type === "tf") answerText = choices[Number(a.value)] ?? String(a.value ?? "");
      else if (q.question.type !== "photo") answerText = String(a.value ?? "");
      if (answerText) blocks.push({ kind: "paragraph", text: answerText });
      if (a.correct === true) blocks.push({ kind: "meta", text: "Marked: correct" });
      if (a.correct === false) blocks.push({ kind: "meta", text: "Marked: not correct" });
      if (a.hasPhoto) {
        const row = get("SELECT image_file FROM question_responses WHERE student_id=? AND part=? AND question_key=?", studentId, part, q.key);
        const img = row?.image_file ? readImage(String(row.image_file)) : null;
        if (img) {
          const file = String(row!.image_file);
          const ext = file.endsWith(".png") ? "png" : file.endsWith(".webp") ? null : "jpg";
          if (ext) blocks.push({ kind: "image", data: img.data, ext: ext as "png" | "jpg", alt: "Photo attached to this answer" });
          else blocks.push({ kind: "meta", text: "A WebP photo is attached in the app." });
        }
      }
    });
  }
  if (!included) throw notFound("There are no guiding-question answers to download yet.");
  blocks.push({ kind: "spacer" }, { kind: "meta", text: `Downloaded ${when(now())} from Scientific Investigations. Only your own answers are included.` });
  const buf = docx(blocks);
  const name = `${safeFile(String(sc.session.title))}_${safeFile(String(sc.student.name))}_answers.docx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
});

/* ---------------- Teacher: import a Word instructions file ---------------- */

async function readUpload(req: Request, max = 20 * 1024 * 1024): Promise<Buffer> {
  const declared = Number(req.headers.get("content-length"));
  if (declared > max) throw bad("That Word file is too large (max 20 MB).");
  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length) throw bad("Choose a Word file to import.");
  if (buf.length > max) throw bad("That Word file is too large (max 20 MB).");
  if (buf.subarray(0, 2).toString("latin1") !== "PK") throw bad("Choose a .docx file downloaded from this system.");
  return buf;
}

route("POST", "/teacher/sessions/:id/import-instructions", async (ctx) => {
  const s = ownSetupSession(ctx, ctx.params.id);
  mustBeActive(s);
  const sid = num(s.id);
  const buf = await readUpload(ctx.req);
  let parsed;
  try {
    parsed = parseInstructionsDocx(buf);
  } catch (error) {
    throw bad(error instanceof Error ? error.message : "That Word file could not be read.", "docx_unreadable");
  }
  const parts = [...parsed.parts];
  while (parts.length < 3) parts.push({ title: "", instructions: "", webLink: "", tasks: [], questions: [] });

  const removeFiles: string[] = [];
  tx(() => {
    for (let i = 0; i < 3; i++) {
      const part = i + 1;
      const p = parts[i];
      run("UPDATE session_parts SET instructions=?, web_link=?, title=? WHERE session_id=? AND part=?", p.instructions, p.webLink, p.title, sid, part);
      setQuestions(sid, part, p.questions);
      run(
        "INSERT INTO part_instruction_blocks(session_id,part,blocks_json) VALUES(?,?,?) ON CONFLICT(session_id,part) DO UPDATE SET blocks_json=excluded.blocks_json",
        sid, part, JSON.stringify(p.tasks.map((t) => ({ id: t.id, title: t.title, text: t.text, webLink: t.webLink, questions: t.questions })))
      );
      for (const row of all("SELECT task_id,storage_name FROM task_instruction_attachments WHERE session_id=? AND part=?", sid, part)) {
        removeFiles.push(String(row.storage_name));
      }
      for (const row of all("SELECT storage_name FROM extra_instruction_files WHERE session_id=? AND part=? AND kind='task_pdf'", sid, part)) {
        removeFiles.push(String(row.storage_name));
      }
      run("DELETE FROM task_instruction_attachments WHERE session_id=? AND part=?", sid, part);
      run("DELETE FROM extra_instruction_files WHERE session_id=? AND part=? AND kind='task_pdf'", sid, part);
    }
    touchDesignTemplate(sid);
    audit("staff", ctx.auth.staff!.id, "session.import_word", `session:${sid}`);
  });
  removeFiles.forEach(removeInstructionFile);
  const countTasks = parts.slice(0, 3).reduce((n, p) => n + p.tasks.length, 0);
  const countQuestions = parts.slice(0, 3).reduce((n, p) => n + p.questions.length + p.tasks.reduce((m, t) => m + t.questions.length, 0), 0);
  return { ok: true, summary: { title: parsed.title, parts: 3, tasks: countTasks, questions: countQuestions } };
}, { binary: true });

route("GET", "/teacher/sessions/:id/export-instructions.docx", (ctx) => {
  requireTeacher(ctx);
  const s = ownSession(ctx, ctx.params.id);
  const sid = num(s.id);
  const blocks: DocBlock[] = [
    { kind: "title", text: String(s.title) },
    { kind: "subtitle", text: `Instructions and guiding questions${s.join_code ? ` · Join code ${s.join_code}` : ""}` },
    { kind: "meta", text: `Exported ${when(now())}. Correct answers are marked “✓ answer”.` },
  ];
  for (const p of partConfig(sid)) {
    blocks.push({ kind: "spacer" }, { kind: "heading", text: p.title });
    if (p.instructions) blocks.push(...richParagraphs(p.instructions));
    if (p.webLink) blocks.push({ kind: "meta", text: `Part link: ${p.webLink}` });
    if (p.attachment) blocks.push({ kind: "meta", text: `Shared part file: ${p.attachment.name}` });
    if (p.diagram) blocks.push({ kind: "meta", text: `Shared part diagram: ${p.diagram.name}` });

    if (p.instructionBlocks.length) {
      blocks.push({ kind: "subheading", text: "Tasks" });
      p.instructionBlocks.forEach((t, i) => {
        blocks.push({ kind: "subheading", text: `Task ${i + 1}${t.title ? `: ${t.title}` : ""}` });
        if (t.text) blocks.push(...richParagraphs(t.text));
        if (t.webLink) blocks.push({ kind: "meta", text: `Task link: ${t.webLink}` });
        if (t.attachment) blocks.push({ kind: "meta", text: `Task diagram: ${t.attachment.name}` });
        if (t.pdf) blocks.push({ kind: "meta", text: `Task PDF: ${t.pdf.name}` });
        if (t.questions.length) {
          blocks.push({ kind: "paragraph", text: "Guiding questions for this task" });
          t.questions.forEach((q, qi) => blocks.push(...questionBlocks(q, qi + 1)));
        }
      });
    }

    blocks.push({ kind: "subheading", text: "Part-wide guiding questions" });
    if (!p.questions.length) blocks.push({ kind: "meta", text: "No part-wide guiding questions." });
    p.questions.forEach((q, i) => blocks.push(...questionBlocks(q, i + 1)));
  }
  blocks.push({ kind: "spacer" }, { kind: "meta", text: "Scientific Investigations · Innovations in Biology Investigations" });
  const buf = docx(blocks);
  const name = `${safeFile(String(s.title))}_instructions.docx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
});


/* ---------------- Tracking guiding-question writing ---------------- */

route("POST", "/student/parts/:n/question-activity", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  const key = str(ctx.body?.key, 120, "Question");
  const found = findQuestion(num(sc.session.id), part, key);
  if (!found) throw notFound("That guiding question is not available.");
  const events = Array.isArray(ctx.body?.events) ? ctx.body.events.slice(0, 60) : [];
  let stored = 0;
  for (const raw of events) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as { kind?: unknown; chars?: unknown; text?: unknown; ms?: unknown };
    const kind = e.kind === "paste" || e.kind === "typing" || e.kind === "away" ? e.kind : null;
    if (!kind) continue;
    const chars = Math.max(0, Math.min(20_000, Number(e.chars) || 0));
    const text = typeof e.text === "string" ? e.text.slice(0, 2000) : "";
    const ms = kind === "away" ? Math.max(0, Math.min(3_600_000, Number(e.ms) || 0)) : 0;
    run(
      "INSERT INTO question_activity(session_id,student_id,part,question_key,kind,chars,detail,at) VALUES(?,?,?,?,?,?,?,?)",
      num(sc.session.id), num(sc.student.id), part, key, kind, kind === "away" ? 0 : chars, kind === "away" ? String(ms) : text, now()
    );
    stored++;
  }
  return { stored };
});

/* ---------------- Teacher: all guiding answers, marking, tracking, download ---------------- */

interface AnswerRow {
  studentId: number; student: string; className: string; classNo: string; group: string;
  part: number; partTitle: string; key: string; taskTitle: string; text: string; type: string; criterion?: string;
  choices: string[]; answer: unknown; correct: boolean | null; hasPhoto: boolean;
  imageUrl: string | null; submittedAt: number | null; flags: string[]; pastedChars: number;
  typedChars: number; pasteEvents: number; answerChars: number; pasteText: string;
  shared: boolean; shareId: number | null;
}

function collectAnswers(sessionId: number, session: Row) {
  const people = all(
    "SELECT s.id,s.name,s.class,s.class_no,g.name AS group_name FROM students s JOIN groups g ON g.id=s.group_id WHERE s.session_id=? AND s.placeholder=0 ORDER BY g.id,s.class,s.class_no,s.name",
    sessionId
  );
  const activity = new Map<string, { pasted: number; events: number; typed: number; texts: string[] }>();
  for (const a of all("SELECT student_id,part,question_key,kind,chars,detail FROM question_activity WHERE session_id=?", sessionId)) {
    const key = `${num(a.student_id)}:${num(a.part)}:${String(a.question_key)}`;
    const cur = activity.get(key) ?? { pasted: 0, events: 0, typed: 0, texts: [] };
    if (a.kind === "paste") { cur.pasted += num(a.chars); cur.events += 1; if (a.detail) cur.texts.push(String(a.detail)); }
    if (a.kind === "typing") cur.typed += num(a.chars);
    activity.set(key, cur);
  }
  const sharedMap = new Map(all("SELECT id,student_id,part,question_key FROM answer_shares WHERE session_id=?", sessionId)
    .map((r) => [`${num(r.student_id)}:${num(r.part)}:${String(r.question_key)}`, num(r.id)]));
  const items: AnswerRow[] = [];
  for (const person of people) {
    const studentId = num(person.id);
    for (const part of [1, 2, 3]) {
      const answers = answersFor(studentId, part);
      const submission = answerSubmissionInfo(studentId, part);
      for (const q of questionsOf(sessionId, part)) {
        const a = answers[q.key];
        if (!a) continue;
        const text = typeof a.value === "string" ? a.value : Array.isArray(a.value) ? a.value.join(", ") : String(a.value ?? "");
        const act = activity.get(`${studentId}:${part}:${q.key}`) ?? { pasted: 0, events: 0, typed: 0, texts: [] };
        const flags: string[] = [];
        if (act.pasted >= 120 || (act.pasted > 0 && text.length > 0 && act.pasted / text.length >= 0.4)) flags.push("Pasted text");
        if (text.length >= 300 && act.typed < 40 && act.pasted === 0) flags.push("Long answer with almost no typing");
        items.push({
          studentId, student: String(person.name), className: String(person.class), classNo: String(person.class_no),
          group: String(person.group_name), part, partTitle: partTitle(part, get("SELECT title FROM session_parts WHERE session_id=? AND part=?", sessionId, part)?.title),
          key: q.key, taskTitle: q.taskTitle, text: q.question.text, type: q.question.type, criterion: q.question.criterion,
          choices: choicesOf(q.question), answer: a.value, correct: a.correct, hasPhoto: a.hasPhoto,
          imageUrl: a.hasPhoto ? `/api/teacher/sessions/${sessionId}/students/${studentId}/parts/${part}/answers/${encodeURIComponent(q.key)}/image?v=${a.updatedAt}` : null,
          submittedAt: submission.status === "submitted" ? submission.submittedAt : null,
          flags, pastedChars: act.pasted, typedChars: act.typed, pasteEvents: act.events, answerChars: text.length,
          pasteText: (act.texts[0] ?? "").slice(0, 400),
          shared: sharedMap.has(`${studentId}:${part}:${q.key}`),
          shareId: sharedMap.get(`${studentId}:${part}:${q.key}`) ?? null,
        });
      }
    }
  }
  const marked = !!num(session.automark_enabled ?? 0);
  if (!marked) for (const item of items) item.correct = null;
  return {
    items,
    resultsVisible: session.results_visible == null ? false : !!num(session.results_visible),
    automarkEnabled: marked,
  };
}

route("GET", "/teacher/sessions/:id/answers", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  const data = collectAnswers(num(s.id), s);
  return {
    resultsVisible: data.resultsVisible,
    automarkEnabled: data.automarkEnabled,
    items: data.items,
    summary: {
      answers: data.items.length,
      students: new Set(data.items.map((i) => i.studentId)).size,
      flagged: data.items.filter((i) => i.flags.length > 0).length,
      graded: data.items.filter((i) => i.correct !== null).length,
      correct: data.items.filter((i) => i.correct === true).length,
    },
  };
});

route("POST", "/teacher/sessions/:id/answer-shares", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  const sid = num(s.id);
  const studentId = Number(ctx.body?.studentId);
  const part = partNo(ctx.body?.part);
  const key = str(ctx.body?.key, 120, "Question");
  const student = get("SELECT id FROM students WHERE id=? AND session_id=?", studentId, sid);
  if (!student) throw notFound("Student not found in this session.");
  if (!answersFor(studentId, part)[key]) throw bad("That student has not answered this question yet.");
  const existing = get("SELECT id FROM answer_shares WHERE session_id=? AND student_id=? AND part=? AND question_key=?", sid, studentId, part, key);
  if (existing) return { shareId: num(existing.id), shared: true };
  const seq = num(get("SELECT COALESCE(MAX(seq),0)+1 AS n FROM answer_shares WHERE session_id=?", sid)!.n);
  const id = run("INSERT INTO answer_shares(session_id,student_id,part,question_key,seq,published_at) VALUES(?,?,?,?,?,?)", sid, studentId, part, key, seq, now()).id;
  audit("staff", ctx.auth.staff!.id, "answer_share.publish", `session:${sid}:student:${studentId}:part:${part}`);
  return { shareId: id, shared: true };
});

route("DELETE", "/teacher/sessions/:id/answer-shares/:shareId", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  const r = run("DELETE FROM answer_shares WHERE id=? AND session_id=?", Number(ctx.params.shareId), num(s.id));
  if (!r.changes) throw notFound();
  return { ok: true };
});

route("PUT", "/student/answer-shares/:id/reaction", (ctx) => {
  const sc = requireStudent(ctx);
  const id = Number(ctx.params.id);
  const share = get("SELECT student_id,session_id FROM answer_shares WHERE id=?", id);
  if (!share || num(share.session_id) !== num(sc.session.id)) throw notFound("That answer is not shared with your class.");
  const studentId = num(sc.student.id);
  if (num(share.student_id) === studentId) throw forbidden("You can only react to classmates' answers.");
  const reaction = ctx.body?.reaction;
  if (reaction === null) run("DELETE FROM answer_share_reactions WHERE share_id=? AND student_id=?", id, studentId);
  else if (reaction === "like" || reaction === "heart") run("INSERT INTO answer_share_reactions(share_id,student_id,reaction) VALUES(?,?,?) ON CONFLICT(share_id,student_id) DO UPDATE SET reaction=excluded.reaction", id, studentId, reaction);
  else throw bad("Choose Like or Heart.");
  const counts = { like: 0, heart: 0 };
  for (const r of all("SELECT reaction,COUNT(*) AS n FROM answer_share_reactions WHERE share_id=? GROUP BY reaction", id)) counts[r.reaction as "like" | "heart"] = num(r.n);
  const mine = get("SELECT reaction FROM answer_share_reactions WHERE share_id=? AND student_id=?", id, studentId)?.reaction ?? null;
  return { reactions: { ...counts, mine }, canReact: true };
});

route("GET", "/student/answer-shares/:id/image", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true });
  const share = get("SELECT session_id,student_id,part,question_key FROM answer_shares WHERE id=?", Number(ctx.params.id));
  if (!share || num(share.session_id) !== num(sc.session.id)) throw notFound();
  const row = get("SELECT image_file FROM question_responses WHERE student_id=? AND part=? AND question_key=?", num(share.student_id), num(share.part), String(share.question_key));
  const img = row?.image_file ? readImage(String(row.image_file)) : null;
  if (!img) throw notFound("No photo is attached to that answer.");
  return new Response(new Uint8Array(img.data), { headers: { "Content-Type": img.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=60", "Content-Disposition": "inline" } });
});

route("GET", "/teacher/sessions/:id/student-view/answer-shares/:shareId/image", (ctx) => {
  const s = ownSetupSession(ctx, ctx.params.id);
  const share = get("SELECT student_id,part,question_key FROM answer_shares WHERE id=? AND session_id=?", Number(ctx.params.shareId), num(s.id));
  if (!share) throw notFound();
  const row = get("SELECT image_file FROM question_responses WHERE student_id=? AND part=? AND question_key=?", num(share.student_id), num(share.part), String(share.question_key));
  const img = row?.image_file ? readImage(String(row.image_file)) : null;
  if (!img) throw notFound();
  return new Response(new Uint8Array(img.data), { headers: { "Content-Type": img.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=60", "Content-Disposition": "inline" } });
});

route("GET", "/teacher/sessions/:id/export-answers.xlsx", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  const sid = num(s.id);
  const { items } = collectAnswers(sid, s);
  const label = (i: AnswerRow) => Array.isArray(i.answer) ? i.choices.filter((_, c) => (i.answer as number[]).includes(c)).join(", ") : i.type === "mc" || i.type === "tf" ? i.choices[Number(i.answer)] ?? String(i.answer) : String(i.answer ?? "");
  const answers: Sheet = {
    name: "Guiding answers",
    header: ["Student", "Class", "Class no.", "Group", "Part", "Task", "Criterion", "Question", "Type", "Answer", "Marked", "Flags", "Pasted characters", "Typed characters", "Photo", "Submitted"],
    widths: [22, 8, 8, 14, 12, 18, 14, 52, 20, 60, 10, 30, 12, 12, 8, 19],
    rows: items.map((i) => [i.student, i.className, i.classNo, i.group, i.partTitle, i.taskTitle, i.criterion ?? "", i.text, i.type, label(i), i.correct === null ? "not auto-marked" : i.correct ? "correct" : "not correct", i.flags.join("; "), i.pastedChars, i.typedChars, i.hasPhoto ? "yes" : "no", i.submittedAt ? new Date(i.submittedAt).toISOString().slice(0, 19).replace("T", " ") : "not submitted"]),
  };
  const pastes: Sheet = {
    name: "Pasted text",
    header: ["Student", "Class", "Class no.", "Part", "Pasted text", "Characters", "When"],
    widths: [22, 8, 8, 26, 100, 11, 19],
    rows: all("SELECT s.name,s.class,s.class_no,qa.part,qa.detail,qa.chars,qa.at FROM question_activity qa JOIN students s ON s.id=qa.student_id WHERE qa.session_id=? AND qa.kind='paste' ORDER BY qa.at", sid)
      .map((r) => [String(r.name), String(r.class), String(r.class_no), partTitle(num(r.part)), String(r.detail ?? ""), num(r.chars), new Date(num(r.at)).toISOString().slice(0, 19).replace("T", " ")]),
  };
  const buf = xlsx([answers, pastes]);
  const name = `${safeFile(String(s.title))}_guiding_answers.xlsx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
});

/* ---------------- Student: results page, only when the teacher shows it ---------------- */

route("GET", "/student/results", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true });
  const sid = num(sc.session.id);
  if (!num(get("SELECT results_visible FROM sessions WHERE id=?", sid)?.results_visible ?? 0)) {
    throw forbidden("Your teacher has not shared the answer results yet.", "results_hidden");
  }
  const marked = automarkEnabled(sid);
  const parts = [1, 2, 3].map((part) => {
    const answers = answersFor(num(sc.student.id), part);
    const questions = questionsOf(sid, part).filter((q) => isAnswerable(q.question.type)).map((q) => {
      const a = answers[q.key];
      return {
        key: q.key,
        text: q.question.text,
        type: q.question.type,
        criterion: q.question.criterion ?? "",
        taskTitle: q.taskTitle,
        choices: choicesOf(q.question),
        answered: !!a,
        answer: a?.value ?? null,
        correct: marked ? a?.correct ?? null : null,
        hasPhoto: !!a?.hasPhoto,
        imageUrl: a?.hasPhoto ? `/api/student/parts/${part}/answers/${encodeURIComponent(q.key)}/image?v=${a?.updatedAt ?? 0}` : null,
      };
    }).filter((q) => q.answered || q.hasPhoto);
    const score = scoreFor(num(sc.student.id), sid, part);
    return { part, title: partTitle(part, get("SELECT title FROM session_parts WHERE session_id=? AND part=?", sid, part)?.title), questions, score: marked ? score : { answered: score.answered, graded: 0, correct: 0 }, automarkEnabled: marked };
  });
  return { parts: parts.filter((p) => p.questions.length > 0), resultsVisible: true, automarkEnabled: marked };
});
