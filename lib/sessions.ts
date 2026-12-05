import crypto, { randomUUID } from "node:crypto";
import { constants as fsConstants, copyFileSync } from "node:fs";
import path from "node:path";
import { UPLOAD_DIR, all, get, run, tx, now, num, type Row } from "./db";
import {
  DEFAULT_CRITIQUE_PROMPTS, DEFAULT_TAGS_BY_PART, DEFAULT_PROMPTS_BY_PART, defaultHintRecords,
  TAGS, partTitle, normaliseQuestion, isGraded,
  type DesignTagHint, type GuidingQuestion, type InstructionBlock,
} from "./constants";
import { attachmentInfo, extraInfo, removeInstructionFile, taskAttachmentInfo, taskPdfInfo } from "./instruction-files";
import { stageCritiquePrompts } from "./sharing";
import { timerFor } from "./timers";
import { copyAiPolicy } from "./ai-policy";

/** New sessions start with the part-specific tags, hints and critique prompts. */
function seedPartDefaults(sid: number) {
  for (const part of [1, 2, 3]) {
    const tags = DEFAULT_TAGS_BY_PART[part];
    const prompts = DEFAULT_PROMPTS_BY_PART[part];
    if (!tags && !prompts) continue;
    run(
      "INSERT INTO stage_settings(session_id,part,tags_json,prompts_json) VALUES(?,?,?,?)",
      sid, part,
      tags ? JSON.stringify(tags) : null,
      prompts ? JSON.stringify(prompts) : null
    );
  }
  const p1Hints = defaultHintRecords(1);
  if (p1Hints.length) {
    run("INSERT INTO design_tag_hints(session_id,hints_json) VALUES(?,?)", sid, JSON.stringify(p1Hints));
    // The starter definitions are useful from the moment Part 1 opens; the teacher can hide them in Setup or Live monitor.
    run("INSERT OR IGNORE INTO design_hint_release(session_id) VALUES(?)", sid);
  }
  const p3Hints = defaultHintRecords(3);
  if (p3Hints.length) run("INSERT INTO stage_tag_hints(session_id,part,hints_json) VALUES(?,3,?)", sid, JSON.stringify(p3Hints));
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function newJoinCode(): string {
  for (let i = 0; i < 20; i++) {
    let c = "";
    const b = crypto.randomBytes(6);
    for (let j = 0; j < 6; j++) c += ALPHABET[b[j] % ALPHABET.length];
    if (!get("SELECT 1 FROM sessions WHERE join_code=?", c)) return c;
  }
  throw new Error("Could not allocate join code");
}

/** Creates a blank session, or imports a template by COPYING its design session: later edits never touch the master. */
export function createSession(teacherId: number, title: string, templateId?: number): number {
  if (templateId) {
    const tpl = get("SELECT * FROM templates WHERE id=?", templateId)!;
    const designId = ensureDesignSession(templateId);
    return copySessionDesign(designId, teacherId, title, {
      sourceTemplateId: num(tpl.id), sourceVersion: num(tpl.version),
      pedagogyNotes: String(tpl.pedagogy_notes), aiCriteria: String(tpl.ai_criteria),
    });
  }
  return tx(() => {
    const sid = run(
      "INSERT INTO sessions(teacher_id,title,join_code,status,critique_prompts_json,ai_criteria,created_at) VALUES(?,?,?,?,?,?,?)",
      teacherId, title, newJoinCode(), "active", JSON.stringify(DEFAULT_CRITIQUE_PROMPTS), "", now()
    ).id;
    for (const part of [1, 2, 3]) {
      run("INSERT INTO session_parts(session_id,part,instructions,web_link,visibility) VALUES(?,?,?,?,?)", sid, part, "", "", part === 1 ? "open" : "visible");
    }
    seedPartDefaults(sid);
    run("INSERT INTO groups(session_id,name) VALUES(?,?)", sid, "Group 1");
    run("INSERT INTO groups(session_id,name) VALUES(?,?)", sid, "Group 2");
    return sid;
  });
}

/**
 * Every template has a hidden design session owned by its Teacher Educator. The educator edits it with the same
 * Setup editor teachers use (tasks, formatting, files, stage settings); students can never join it.
 * Templates saved before this existed are converted on first use from their old part text and questions.
 */
export function ensureDesignSession(templateId: number): number {
  const tpl = get("SELECT * FROM templates WHERE id=?", templateId);
  if (!tpl) throw new Error("Template not found");
  if (tpl.design_session_id != null && get("SELECT 1 FROM sessions WHERE id=? AND template_design=1", num(tpl.design_session_id))) return num(tpl.design_session_id);
  const create = () => {
    const sid = run(
      "INSERT INTO sessions(teacher_id,title,join_code,status,critique_prompts_json,ai_criteria,created_at,template_design) VALUES(?,?,?,?,?,?,?,1)",
      num(tpl.educator_id), String(tpl.title), newJoinCode(), "active", JSON.stringify(DEFAULT_CRITIQUE_PROMPTS), String(tpl.ai_criteria), now()
    ).id;
    for (const part of [1, 2, 3]) {
      const tp = get("SELECT * FROM template_parts WHERE template_id=? AND part=?", templateId, part);
      run("INSERT INTO session_parts(session_id,part,instructions,web_link,visibility) VALUES(?,?,?,?,?)", sid, part, tp ? String(tp.instructions) : "", tp ? String(tp.web_link) : "", part === 1 ? "open" : "visible");
      for (const q of all("SELECT text,position FROM template_questions WHERE template_id=? AND part=? ORDER BY position", templateId, part)) {
        run("INSERT INTO session_questions(session_id,part,position,text) VALUES(?,?,?,?)", sid, part, num(q.position), String(q.text));
      }
    }
    seedPartDefaults(sid);
    run("INSERT INTO groups(session_id,name) VALUES(?,?)", sid, "Group 1");
    run("INSERT INTO groups(session_id,name) VALUES(?,?)", sid, "Group 2");
    run("UPDATE templates SET design_session_id=? WHERE id=?", sid, templateId);
    return sid;
  };
  return tx(create);
}

/** The template whose design session this is, if any. */
export function templateForDesignSession(sessionId: number) {
  return get("SELECT t.* FROM templates t JOIN sessions s ON s.id=t.design_session_id WHERE s.id=? AND s.template_design=1", sessionId);
}

/** Edits to a design session are edits to the master template, so teachers can see a newer version exists. */
export function touchDesignTemplate(sessionId: number) {
  run("UPDATE templates SET version=version+1, updated_at=? WHERE design_session_id=? AND EXISTS(SELECT 1 FROM sessions s WHERE s.id=? AND s.template_design=1)", now(), sessionId, sessionId);
}

/** Removes a template's design session and its stored instruction files. */
export function deleteDesignSession(sessionId: number) {
  const files = all("SELECT storage_name FROM instruction_attachments WHERE session_id=? UNION ALL SELECT storage_name FROM task_instruction_attachments WHERE session_id=? UNION ALL SELECT storage_name FROM extra_instruction_files WHERE session_id=? UNION ALL SELECT storage_name FROM part_chat WHERE session_id=? UNION ALL SELECT storage_name FROM question_chat WHERE session_id=?", sessionId, sessionId, sessionId, sessionId, sessionId);
  run("DELETE FROM question_chat WHERE session_id=?", sessionId);
  run("DELETE FROM sessions WHERE id=? AND template_design=1", sessionId);
  files.forEach((f) => removeInstructionFile(String(f.storage_name)));
}

export function questionsFor(sessionId: number, part: number): (GuidingQuestion & { id: number; key: string })[] {
  return all("SELECT id,text,qtype,options_json,correct_json,qid,allow_photo,criterion FROM session_questions WHERE session_id=? AND part=? ORDER BY position,id", sessionId, part).map((q) => {
    const type = q.qtype === "mc" || q.qtype === "checkbox" || q.qtype === "tf" || q.qtype === "short" || q.qtype === "long" || q.qtype === "photo" ? q.qtype : "text";
    let options: string[] = [];
    let correct: number[] = [];
    try { options = JSON.parse(String(q.options_json ?? "[]")) as string[]; } catch { options = []; }
    try { correct = JSON.parse(String(q.correct_json ?? "[]")) as number[]; } catch { correct = []; }
    const qid = String(q.qid ?? "") || "";
    return {
      id: num(q.id),
      key: qid ? `q-${qid}` : `p${num(q.id)}`,
      text: String(q.text),
      type,
      ...(type === "mc" || type === "checkbox" ? { options } : {}),
      ...(isGraded(type) && correct.length ? { correct } : {}),
      ...(qid ? { qid } : {}),
      ...(num(q.allow_photo) ? { allowPhoto: true } : {}),
      ...(String(q.criterion ?? "").trim() ? { criterion: String(q.criterion).trim() } : {}),
    };
  });
}

export function instructionBlocksFor(sessionId: number, part: number, prefix?: string): InstructionBlock[] {
  const saved = get("SELECT blocks_json FROM part_instruction_blocks WHERE session_id=? AND part=?", sessionId, part);
  if (!saved) return [];
  const blocks = JSON.parse(String(saved.blocks_json)) as InstructionBlock[];
  const files = prefix && blocks.length ? taskAttachmentInfo(sessionId, part, prefix) : null;
  const pdfs = prefix && blocks.length ? taskPdfInfo(sessionId, part, prefix) : null;
  return blocks.map(({ id, title, text, webLink, questions }, i) => {
    const taskId = id ?? `legacy-${i + 1}`;
    const list = Array.isArray(questions) ? questions : [];
    return {
      id: taskId, title, text, webLink: webLink ?? "",
      questions: list.map((raw, qi) => withQuestionKey(normaliseQuestion(raw), `${taskId}-${qi + 1}`)).filter((q) => q.text),
      ...(prefix ? { attachment: files?.get(taskId) ?? null, pdf: pdfs?.get(taskId) ?? null } : {}),
    };
  });
}

/** Gives a question a stable ID (and therefore a stable answer key) even when it was written by an older version. */
function withQuestionKey(q: GuidingQuestion, fallbackSeed: string): GuidingQuestion {
  const qid = q.qid || `l${stableId(fallbackSeed + q.text)}`;
  return { ...q, qid, key: `q-${qid}` };
}

function stableId(text: string): string {
  let a = 2166136261;
  for (let i = 0; i < text.length; i++) {
    a ^= text.charCodeAt(i);
    a = Math.imul(a, 16777619);
  }
  return (a >>> 0).toString(36);
}

export function partConfig(sessionId: number) {
  const prefix = `/api/teacher/sessions/${sessionId}`;
  const promptLists = stageCritiquePrompts(sessionRow(sessionId));
  return [1, 2, 3].map((part) => {
    const p = get("SELECT * FROM session_parts WHERE session_id=? AND part=?", sessionId, part)!;
    return {
      part,
      title: partTitle(part, p.title),
      entryMode: p.entry_mode === "individual" ? "individual" : "group",
      entriesEnabled: !!num(p.entries_enabled ?? 1),
      stageSettingsEnabled: !!num(p.stage_settings_enabled ?? 1),
      instructions: String(p.instructions),
      instructionBlocks: instructionBlocksFor(sessionId, part, prefix),
      webLink: String(p.web_link),
      attachment: attachmentInfo(sessionId, part, prefix),
      diagram: extraInfo(sessionId, part, "part_diagram", prefix),
      visibility: String(p.visibility),
      questions: questionsFor(sessionId, part),
      questionChats: questionChatsFor(sessionId, part),
      entryTags: entryTagsFor(sessionId, part),
      critiquePrompts: promptLists[part],
      tagHints: tagHintsFor(sessionId, part),
      tagHintsVisible: tagHintsVisible(sessionId, part),
      chat: chatInfo(sessionId, part),
    };
  });
}

/** Use the same release and visibility rules for students and the read-only teacher preview. */
export function studentPart(sessionId: number, part: number, prefix = "/api/student", studentId?: number) {
  const p = get("SELECT * FROM session_parts WHERE session_id=? AND part=?", sessionId, part)!;
  const vis = String(p.visibility);
  if (vis === "hidden") return null;
  const base = { part, title: partTitle(part, p.title), locked: vis !== "open" };
  if (base.locked) return base;
  const timer = timerFor(sessionId, part, studentId);
  // A student-started timer comes first: no instructions or guiding questions are sent until they press Start.
  if (timer?.mode === "student" && timer.notStarted) {
    return {
      ...base, awaitingStart: true, timer,
      entriesEnabled: !!num(p.entries_enabled ?? 1),
      entryMode: p.entry_mode === "individual" ? "individual" : "group",
    };
  }
  const entryTags = entryTagsFor(sessionId, part);
  return {
    ...base,
    instructions: String(p.instructions),
    instructionBlocks: instructionBlocksFor(sessionId, part, prefix),
    webLink: String(p.web_link),
    attachment: attachmentInfo(sessionId, part, prefix),
    diagram: extraInfo(sessionId, part, "part_diagram", prefix),
    questions: questionsFor(sessionId, part),
    questionHintKeys: questionChatKeys(sessionId, part),
    entryTags,
    entryMode: p.entry_mode === "individual" ? "individual" : "group",
    entriesEnabled: !!num(p.entries_enabled ?? 1),
    stageSettingsEnabled: !!num(p.stage_settings_enabled ?? 1),
    hintChat: chatEnabled(sessionId, part),
    hintChatName: chatName(sessionId, part),
    timer,
    ...(tagHintsVisible(sessionId, part) ? { designTagHints: tagHintsFor(sessionId, part).filter(({ tag }) => entryTags.includes(tag)) } : {}),
  };
}

export function entryTagsFor(sessionId: number, part?: number): readonly string[] {
  if (part !== undefined) {
    const stage = get("SELECT tags_json FROM stage_settings WHERE session_id=? AND part=?", sessionId, part);
    if (stage?.tags_json != null) return JSON.parse(String(stage.tags_json)) as string[];
  }
  const saved = get("SELECT tags_json FROM session_entry_tags WHERE session_id=?", sessionId);
  if (saved) return JSON.parse(String(saved.tags_json)) as string[];
  return (part === undefined ? undefined : DEFAULT_TAGS_BY_PART[part]) ?? TAGS;
}

export function designHintsFor(sessionId: number): DesignTagHint[] {
  const row = get("SELECT hints_json FROM design_tag_hints WHERE session_id=?", sessionId);
  return row ? JSON.parse(String(row.hints_json)) as DesignTagHint[] : [];
}

export function designHintsVisible(sessionId: number): boolean {
  return !!get("SELECT 1 FROM design_hint_release WHERE session_id=?", sessionId);
}

/** Part 1 keeps its original storage; Parts 2 and 3 have their own hint lists and release switches. */
export function tagHintsFor(sessionId: number, part: number): DesignTagHint[] {
  if (part === 1) return designHintsFor(sessionId);
  const row = get("SELECT hints_json FROM stage_tag_hints WHERE session_id=? AND part=?", sessionId, part);
  return row ? JSON.parse(String(row.hints_json)) as DesignTagHint[] : [];
}

export function tagHintsVisible(sessionId: number, part: number): boolean {
  const stage = get("SELECT stage_settings_enabled FROM session_parts WHERE session_id=? AND part=?", sessionId, part);
  if (stage && stage.stage_settings_enabled != null && !num(stage.stage_settings_enabled)) return false;
  if (part === 1) return designHintsVisible(sessionId);
  return !!get("SELECT 1 FROM stage_hint_release WHERE session_id=? AND part=?", sessionId, part);
}

export function saveTagHints(sessionId: number, part: number, hintsJson: string) {
  if (part === 1) run("INSERT INTO design_tag_hints(session_id,hints_json) VALUES(?,?) ON CONFLICT(session_id) DO UPDATE SET hints_json=excluded.hints_json", sessionId, hintsJson);
  else run("INSERT INTO stage_tag_hints(session_id,part,hints_json) VALUES(?,?,?) ON CONFLICT(session_id,part) DO UPDATE SET hints_json=excluded.hints_json", sessionId, part, hintsJson);
}

export function setTagHintsVisible(sessionId: number, part: number, visible: boolean) {
  if (part === 1) {
    if (visible) run("INSERT OR IGNORE INTO design_hint_release(session_id) VALUES(?)", sessionId);
    else run("DELETE FROM design_hint_release WHERE session_id=?", sessionId);
  } else if (visible) run("INSERT OR IGNORE INTO stage_hint_release(session_id,part) VALUES(?,?)", sessionId, part);
  else run("DELETE FROM stage_hint_release WHERE session_id=? AND part=?", sessionId, part);
}

const INSTRUCTION_DIR = path.join(UPLOAD_DIR, "instructions");

/**
 * Copies a session's design (settings, parts, tasks, files and empty groups) into a new session for the same teacher.
 * Students, entries, submissions, shares and AI drafts are never copied. Hints start hidden and Part 1 starts open.
 */
export function cloneSession(teacherId: number, sourceId: number, title: string): number {
  const src = get("SELECT * FROM sessions WHERE id=? AND teacher_id=?", sourceId, teacherId)!;
  return copySessionDesign(sourceId, teacherId, title, {
    sourceTemplateId: src.source_template_id == null ? null : num(src.source_template_id),
    sourceVersion: src.source_version == null ? null : num(src.source_version),
    pedagogyNotes: String(src.pedagogy_notes), aiCriteria: String(src.ai_criteria),
  });
}

interface CopyOrigin { sourceTemplateId: number | null; sourceVersion: number | null; pedagogyNotes: string; aiCriteria: string }

/** Copies a session's design (a teacher's session or a template's design session) into a new session for a teacher. */
function copySessionDesign(sourceId: number, teacherId: number, title: string, origin: CopyOrigin): number {
  const copied: string[] = [];
  const copyFile = (storageName: unknown): string | null => {
    const next = crypto.randomUUID();
    try {
      copyFileSync(path.join(INSTRUCTION_DIR, String(storageName)), path.join(INSTRUCTION_DIR, next), fsConstants.COPYFILE_FICLONE);
    } catch (error) {
      // A file missing from storage is skipped rather than blocking the copy.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    copied.push(next);
    return next;
  };
  try {
    return tx(() => {
      const src = get("SELECT * FROM sessions WHERE id=?", sourceId)!;
      const sid = run(
        "INSERT INTO sessions(teacher_id,title,join_code,status,source_template_id,source_version,pedagogy_notes,anonymise_sharing,critique_prompts_json,ai_criteria,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        teacherId, title, newJoinCode(), "active", origin.sourceTemplateId, origin.sourceVersion,
        origin.pedagogyNotes, num(src.anonymise_sharing), String(src.critique_prompts_json), origin.aiCriteria, now()
      ).id;
      for (const p of all("SELECT * FROM session_parts WHERE session_id=? ORDER BY part", sourceId)) {
        run("INSERT INTO session_parts(session_id,part,instructions,web_link,visibility,title,entry_mode) VALUES(?,?,?,?,?,?,?)", sid, num(p.part), String(p.instructions), String(p.web_link), num(p.part) === 1 ? "open" : "visible", String(p.title ?? ""), p.entry_mode === "individual" ? "individual" : "group");
      }
      run("INSERT INTO session_questions(session_id,part,position,text,qtype,options_json,correct_json,qid) SELECT ?,part,position,text,qtype,options_json,correct_json,qid FROM session_questions WHERE session_id=?", sid, sourceId);
      // The hint chatbot's PDF travels with the copy (a real copy, so deleting one session cannot break the other).
      for (const c of all("SELECT * FROM part_chat WHERE session_id=?", sourceId)) {
        const storage = c.storage_name ? copyFile(c.storage_name) : null;
        run("INSERT INTO part_chat(session_id,part,enabled,storage_name,name,size,excerpt,bot_name) VALUES(?,?,?,?,?,?,?,?)", sid, num(c.part), num(c.enabled), storage ?? "", String(c.name), num(c.size), String(c.excerpt), String(c.bot_name ?? ""));
      }
      // Per-question hint bots travel with the copy too. Student answers never do.
      for (const c of all("SELECT * FROM question_chat WHERE session_id=?", sourceId)) {
        const storage = c.storage_name ? copyFile(c.storage_name) : null;
        run("INSERT INTO question_chat(session_id,part,question_key,enabled,name,size,storage_name,excerpt) VALUES(?,?,?,?,?,?,?,?)", sid, num(c.part), String(c.question_key), num(c.enabled), String(c.name), num(c.size), storage ?? "", String(c.excerpt));
      }
      run("INSERT INTO session_entry_tags(session_id,tags_json) SELECT ?,tags_json FROM session_entry_tags WHERE session_id=?", sid, sourceId);
      run("INSERT INTO stage_settings(session_id,part,tags_json,prompts_json) SELECT ?,part,tags_json,prompts_json FROM stage_settings WHERE session_id=?", sid, sourceId);
      run("INSERT INTO design_tag_hints(session_id,hints_json) SELECT ?,hints_json FROM design_tag_hints WHERE session_id=?", sid, sourceId);
      run("INSERT INTO stage_tag_hints(session_id,part,hints_json) SELECT ?,part,hints_json FROM stage_tag_hints WHERE session_id=?", sid, sourceId);
      run("INSERT INTO part_instruction_blocks(session_id,part,blocks_json) SELECT ?,part,blocks_json FROM part_instruction_blocks WHERE session_id=?", sid, sourceId);
      for (const f of all("SELECT * FROM instruction_attachments WHERE session_id=?", sourceId)) {
        const copy = copyFile(f.storage_name);
        if (copy) run("INSERT INTO instruction_attachments(session_id,part,storage_name,name,size) VALUES(?,?,?,?,?)", sid, num(f.part), copy, String(f.name), num(f.size));
      }
      for (const f of all("SELECT * FROM task_instruction_attachments WHERE session_id=?", sourceId)) {
        const copy = copyFile(f.storage_name);
        if (copy) run("INSERT INTO task_instruction_attachments(session_id,part,task_id,storage_name,name,size) VALUES(?,?,?,?,?,?)", sid, num(f.part), String(f.task_id), copy, String(f.name), num(f.size));
      }
      for (const f of all("SELECT * FROM extra_instruction_files WHERE session_id=?", sourceId)) {
        const copy = copyFile(f.storage_name);
        if (copy) run("INSERT INTO extra_instruction_files(session_id,part,kind,task_id,storage_name,name,size) VALUES(?,?,?,?,?,?,?)", sid, num(f.part), String(f.kind), String(f.task_id), copy, String(f.name), num(f.size));
      }
      run("INSERT INTO groups(session_id,name,pin,seat_cap) SELECT ?,name,pin,seat_cap FROM groups WHERE session_id=? ORDER BY id", sid, sourceId);
      // Responsible-AI guidance and declaration options travel with the copy; student declarations do not.
      copyAiPolicy(sourceId, sid);
      return sid;
    });
  } catch (error) {
    copied.forEach(removeInstructionFile);
    throw error;
  }
}

export function setQuestions(sessionId: number, part: number, questions: GuidingQuestion[]) {
  run("DELETE FROM session_questions WHERE session_id=? AND part=?", sessionId, part);
  questions.forEach((q, i) => {
    const qid = q.qid || randomUUID();
    run(
      "INSERT INTO session_questions(session_id,part,position,text,qtype,options_json,correct_json,qid,allow_photo,criterion) VALUES(?,?,?,?,?,?,?,?,?,?)",
      sessionId, part, i, q.text, q.type, JSON.stringify(q.type === "mc" || q.type === "checkbox" ? q.options ?? [] : []),
      JSON.stringify(isGraded(q.type) ? q.correct ?? [] : []), qid, q.allowPhoto ? 1 : 0, q.criterion ?? ""
    );
  });
}

export function chatInfo(sessionId: number, part: number) {
  const row = get("SELECT enabled,name,size,bot_name FROM part_chat WHERE session_id=? AND part=?", sessionId, part);
  return row
    ? { enabled: !!num(row.enabled), name: String(row.name ?? ""), size: num(row.size), botName: String(row.bot_name ?? "") }
    : { enabled: false, name: "", size: 0, botName: "" };
}

export function chatName(sessionId: number, part: number): string {
  const row = get("SELECT bot_name FROM part_chat WHERE session_id=? AND part=?", sessionId, part);
  const name = row ? String(row.bot_name ?? "").trim() : "";
  return (name || "Hint helper").slice(0, 40);
}

export function questionChatsFor(sessionId: number, part: number) {
  return all("SELECT question_key,enabled,name,size FROM question_chat WHERE session_id=? AND part=?", sessionId, part).map((r) => ({
    key: String(r.question_key),
    enabled: !!num(r.enabled),
    name: String(r.name ?? ""),
    size: num(r.size),
  }));
}

function questionChatKeys(sessionId: number, part: number): string[] {
  return all("SELECT question_key FROM question_chat WHERE session_id=? AND part=? AND enabled=1", sessionId, part).map((r) => String(r.question_key));
}

/** Whether a part has a hint chatbot with a readable PDF behind it. */
export function chatEnabled(sessionId: number, part: number): boolean {
  const row = get("SELECT enabled,excerpt FROM part_chat WHERE session_id=? AND part=?", sessionId, part);
  return !!row && !!num(row.enabled) && !!String(row.excerpt ?? "").trim();
}

export function activeGroupIds(sessionId: number): number[] {
  return all("SELECT g.id FROM groups g WHERE g.session_id=? AND EXISTS(SELECT 1 FROM students s WHERE s.group_id=g.id AND s.unassigned=0 AND s.placeholder=0)", sessionId).map((r) => num(r.id));
}

export function sessionRow(id: number): Row {
  return get("SELECT * FROM sessions WHERE id=?", id)!;
}


/** False when this part only asks students to answer guiding questions. */
export function entriesEnabledFor(sessionId: number, part: number): boolean {
  const r = get("SELECT entries_enabled FROM session_parts WHERE session_id=? AND part=?", sessionId, part);
  return !r || r.entries_enabled == null || !!num(r.entries_enabled);
}


/** Auto-marking is opt-in: until the teacher enables it, marks are stored but never shown. */
export function automarkEnabled(sessionId: number): boolean {
  return !!num(get("SELECT automark_enabled FROM sessions WHERE id=?", sessionId)?.automark_enabled ?? 0);
}
