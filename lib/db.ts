import path from "node:path";
import fs from "node:fs";

/* node:sqlite is loaded through process.getBuiltinModule so the bundler never tries to resolve it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sqlite = (process as any).getBuiltinModule("node:sqlite") as {
  DatabaseSync: new (p: string) => DB;
};

interface Stmt {
  all(...p: unknown[]): Record<string, unknown>[];
  get(...p: unknown[]): Record<string, unknown> | undefined;
  run(...p: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}
interface DB {
  close(): void;
  exec(sql: string): void;
  prepare(sql: string): Stmt;
}

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK(role IN ('teacher','educator')),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_tokens(
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('staff','student')),
  user_id INTEGER,
  student_id INTEGER,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS educator_teacher(
  educator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(educator_id, teacher_id)
);
CREATE TABLE IF NOT EXISTS templates(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  educator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  pedagogy_notes TEXT NOT NULL DEFAULT '',
  ai_criteria TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS template_parts(
  template_id INTEGER NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK(part IN (1,2,3)),
  instructions TEXT NOT NULL DEFAULT '',
  web_link TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(template_id, part)
);
CREATE TABLE IF NOT EXISTS template_questions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id INTEGER NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  position INTEGER NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS template_assignments(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id INTEGER NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  ref_links_json TEXT NOT NULL DEFAULT '[]',
  assigned_at INTEGER NOT NULL,
  UNIQUE(template_id, teacher_id)
);
CREATE TABLE IF NOT EXISTS sessions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  join_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
  class_wall_open INTEGER NOT NULL DEFAULT 1,
  results_visible INTEGER NOT NULL DEFAULT 0,
  automark_enabled INTEGER NOT NULL DEFAULT 0,
  source_template_id INTEGER,
  source_version INTEGER,
  pedagogy_notes TEXT NOT NULL DEFAULT '',
  anonymise_sharing INTEGER NOT NULL DEFAULT 0,
  critique_prompts_json TEXT NOT NULL,
  ai_criteria TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  archived_at INTEGER
);
CREATE TABLE IF NOT EXISTS session_parts(
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK(part IN (1,2,3)),
  instructions TEXT NOT NULL DEFAULT '',
  web_link TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'visible' CHECK(visibility IN ('hidden','visible','open')),
  title TEXT NOT NULL DEFAULT '',
  entry_mode TEXT NOT NULL DEFAULT 'group' CHECK(entry_mode IN ('group','individual')),
  stage_settings_enabled INTEGER NOT NULL DEFAULT 1,
  entries_enabled INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(session_id, part)
);
CREATE TABLE IF NOT EXISTS session_questions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  allow_photo INTEGER NOT NULL DEFAULT 0,
  criterion TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS question_chat(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL,
  question_key TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  storage_name TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(session_id, part, question_key)
);
CREATE TABLE IF NOT EXISTS answer_shares(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  question_key TEXT NOT NULL,
  seq INTEGER NOT NULL,
  published_at INTEGER NOT NULL,
  UNIQUE(session_id, student_id, part, question_key)
);
CREATE TABLE IF NOT EXISTS answer_share_reactions(
  share_id INTEGER NOT NULL REFERENCES answer_shares(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK(reaction IN ('like','heart')),
  PRIMARY KEY(share_id, student_id)
);
CREATE TABLE IF NOT EXISTS question_activity(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  question_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  chars INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_question_activity ON question_activity(student_id, part, question_key);
CREATE TABLE IF NOT EXISTS question_submissions(
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  submitted_at INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  unlocked_at INTEGER,
  PRIMARY KEY(student_id, part, revision)
);
CREATE TABLE IF NOT EXISTS question_responses(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  question_key TEXT NOT NULL,
  value_json TEXT NOT NULL DEFAULT 'null',
  correct INTEGER,
  image_file TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(student_id, part, question_key)
);
CREATE TABLE IF NOT EXISTS part_chat(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL CHECK(part IN (1,2,3)),
  enabled INTEGER NOT NULL DEFAULT 0,
  storage_name TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  excerpt TEXT NOT NULL DEFAULT '',
  bot_name TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(session_id, part),
  FOREIGN KEY(session_id, part) REFERENCES session_parts(session_id, part) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS session_entry_tags(
  session_id INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  tags_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stage_settings(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL,
  tags_json TEXT,
  prompts_json TEXT,
  PRIMARY KEY(session_id, part),
  FOREIGN KEY(session_id, part) REFERENCES session_parts(session_id, part) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS design_tag_hints(
  session_id INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  hints_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS design_hint_release(
  session_id INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS instruction_attachments(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL,
  storage_name TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  PRIMARY KEY(session_id, part),
  FOREIGN KEY(session_id, part) REFERENCES session_parts(session_id, part) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS part_instruction_blocks(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL,
  blocks_json TEXT NOT NULL,
  PRIMARY KEY(session_id, part),
  FOREIGN KEY(session_id, part) REFERENCES session_parts(session_id, part) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS task_instruction_attachments(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL,
  task_id TEXT NOT NULL,
  storage_name TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  PRIMARY KEY(session_id, part, task_id),
  FOREIGN KEY(session_id, part) REFERENCES part_instruction_blocks(session_id, part) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS stage_tag_hints(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL CHECK(part IN (2,3)),
  hints_json TEXT NOT NULL,
  PRIMARY KEY(session_id, part),
  FOREIGN KEY(session_id, part) REFERENCES session_parts(session_id, part) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS stage_hint_release(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL CHECK(part IN (2,3)),
  PRIMARY KEY(session_id, part),
  FOREIGN KEY(session_id, part) REFERENCES session_parts(session_id, part) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS extra_instruction_files(
  session_id INTEGER NOT NULL,
  part INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('part_diagram','task_pdf')),
  task_id TEXT NOT NULL DEFAULT '',
  storage_name TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  PRIMARY KEY(session_id, part, kind, task_id),
  FOREIGN KEY(session_id, part) REFERENCES session_parts(session_id, part) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS groups(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pin TEXT,
  seat_cap INTEGER
);
CREATE TABLE IF NOT EXISTS students(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  class TEXT NOT NULL,
  class_no TEXT NOT NULL,
  name_key TEXT NOT NULL,
  last_seen INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(session_id, name_key)
);
CREATE TABLE IF NOT EXISTS recovery_requests(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  approved_at INTEGER,
  consumed_at INTEGER
);
CREATE TABLE IF NOT EXISTS entries(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  tag TEXT,
  body TEXT NOT NULL DEFAULT '',
  image_file TEXT,
  table_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_entries_group ON entries(group_id, part);
CREATE TABLE IF NOT EXISTS presence(
  student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL,
  part INTEGER,
  editing_entry_id INTEGER,
  last_beat INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS part_submissions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  submitted_by INTEGER NOT NULL,
  submitted_at INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  unlocked_at INTEGER,
  unlocked_by INTEGER,
  UNIQUE(group_id, part, revision)
);
CREATE TABLE IF NOT EXISTS part_overrides(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  overridden_by INTEGER NOT NULL,
  reason TEXT NOT NULL,
  missing_groups_json TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS individual_submissions(
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK(part IN (1,2,3)),
  revision INTEGER NOT NULL,
  submitted_at INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  unlocked_at INTEGER,
  PRIMARY KEY(student_id, part, revision)
);
CREATE TABLE IF NOT EXISTS shares(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  published_at INTEGER NOT NULL,
  UNIQUE(session_id, entry_id)
);
CREATE TABLE IF NOT EXISTS critiques(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  share_id INTEGER NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  prompt_key TEXT NOT NULL,
  body TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS share_reactions(
  share_id INTEGER NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK(reaction IN ('like','heart')),
  PRIMARY KEY(share_id, student_id)
);
CREATE TABLE IF NOT EXISTS ai_outputs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('group_summary','cross_group','discussion_points')),
  group_id INTEGER,
  part INTEGER NOT NULL,
  criteria TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  content_json TEXT NOT NULL,
  cited_ids_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','edited','published','revealed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER
);
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_type TEXT NOT NULL,
  actor_id INTEGER,
  action TEXT NOT NULL,
  target TEXT,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_api_requests(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  reserved_tokens INTEGER NOT NULL,
  actual_tokens INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','complete','failed'))
);
CREATE INDEX IF NOT EXISTS idx_ai_api_requests_started ON ai_api_requests(started_at);
/* Optional countdown per part. enforce=1 closes editing and submitting when time is up. */
CREATE TABLE IF NOT EXISTS part_timers(
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK(part IN (1,2,3)),
  started_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  enforce INTEGER NOT NULL DEFAULT 0,
  allow_submit_after INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(session_id, part)
);
/* What happened while a student wrote: pastes, drops, time away from the tab. Teacher-only. */
CREATE TABLE IF NOT EXISTS entry_activity(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  entry_id INTEGER,
  part INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('paste','drop','cut','away','typing')),
  chars INTEGER NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entry_activity_session ON entry_activity(session_id, student_id);
/* One snapshot per saved change, so a teacher can see how an entry grew. */
CREATE TABLE IF NOT EXISTS entry_revisions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  saved_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entry_revisions_entry ON entry_revisions(entry_id);
/* Live Q&A wall after Part 3. Student names are never shown to the class; teachers see them. */
CREATE TABLE IF NOT EXISTS qa_questions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  answered INTEGER NOT NULL DEFAULT 0,
  answer_text TEXT NOT NULL DEFAULT '',
  answered_at INTEGER,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_qa_session ON qa_questions(session_id, created_at);
CREATE TABLE IF NOT EXISTS qa_reactions(
  question_id INTEGER NOT NULL REFERENCES qa_questions(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK(reaction IN ('like','heart','idea','star')),
  PRIMARY KEY(question_id, reaction)
);
/* Student-started timers: when a part's timer is in "student" mode, each student's countdown begins when they press Start. */
CREATE TABLE IF NOT EXISTS student_timers(
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK(part IN (1,2,3)),
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  PRIMARY KEY(student_id, part)
);
/* Responsible AI use: teacher-edited guidance and the options students choose from when declaring AI use. */
CREATE TABLE IF NOT EXISTS ai_policy(
  session_id INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  guide_visible INTEGER NOT NULL DEFAULT 0,
  guide_text TEXT,
  declaration_visible INTEGER NOT NULL DEFAULT 0,
  declaration_json TEXT
);
/* One AI-use declaration per student per session. The student can update it while the session is active. */
CREATE TABLE IF NOT EXISTS ai_declarations(
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  choices_json TEXT NOT NULL,
  tools TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(session_id, student_id)
);
CREATE TABLE IF NOT EXISTS qa_votes(
  question_id INTEGER NOT NULL REFERENCES qa_questions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  PRIMARY KEY(question_id, student_id)
);
`;

/* Additive column migrations for databases created by earlier versions. */
function migrate(db: DB) {
  const cols = new Set(db.prepare("PRAGMA table_info(students)").all().map((c) => String(c.name)));
  // unassigned: the teacher removed the student from their group. placeholder: added by the teacher, not joined yet.
  if (!cols.has("unassigned")) db.exec("ALTER TABLE students ADD COLUMN unassigned INTEGER NOT NULL DEFAULT 0");
  if (!cols.has("placeholder")) db.exec("ALTER TABLE students ADD COLUMN placeholder INTEGER NOT NULL DEFAULT 0");
  // A template's parts and tasks are edited in a hidden design session, so educators use the same editor as teachers.
  const tplCols = new Set(db.prepare("PRAGMA table_info(templates)").all().map((c) => String(c.name)));
  if (!tplCols.has("design_session_id")) db.exec("ALTER TABLE templates ADD COLUMN design_session_id INTEGER");
  const sessionCols = new Set(db.prepare("PRAGMA table_info(sessions)").all().map((c) => String(c.name)));
  if (!sessionCols.has("template_design")) db.exec("ALTER TABLE sessions ADD COLUMN template_design INTEGER NOT NULL DEFAULT 0");
  // Q&A wall: teachers can close it to new questions. Open by default.
  if (!sessionCols.has("qa_open")) db.exec("ALTER TABLE sessions ADD COLUMN qa_open INTEGER NOT NULL DEFAULT 1");
  if (!sessionCols.has("class_wall_open")) db.exec("ALTER TABLE sessions ADD COLUMN class_wall_open INTEGER NOT NULL DEFAULT 1");
  if (!sessionCols.has("results_visible")) db.exec("ALTER TABLE sessions ADD COLUMN results_visible INTEGER NOT NULL DEFAULT 0");
  if (!sessionCols.has("automark_enabled")) db.exec("ALTER TABLE sessions ADD COLUMN automark_enabled INTEGER NOT NULL DEFAULT 0");
  // Optional email a student chooses to give so the teacher can send them their files later.
  if (!cols.has("email")) db.exec("ALTER TABLE students ADD COLUMN email TEXT NOT NULL DEFAULT ''");
  // Which groups a comparison or discussion draft covered (null = all groups).
  const aiCols = new Set(db.prepare("PRAGMA table_info(ai_outputs)").all().map((c) => String(c.name)));
  // Timer mode: "class" (teacher starts one countdown for everyone) or "student" (each student starts their own).
  const timerCols = new Set(db.prepare("PRAGMA table_info(part_timers)").all().map((c) => String(c.name)));
  if (!timerCols.has("mode")) db.exec("ALTER TABLE part_timers ADD COLUMN mode TEXT NOT NULL DEFAULT 'class'");
  if (!timerCols.has("duration_ms")) db.exec("ALTER TABLE part_timers ADD COLUMN duration_ms INTEGER NOT NULL DEFAULT 0");
  if (!timerCols.has("allow_submit_after")) db.exec("ALTER TABLE part_timers ADD COLUMN allow_submit_after INTEGER NOT NULL DEFAULT 0");
  // A student-started timer can be reopened for one student (for example, they were disconnected when time ran out).
  const studentTimerCols = new Set(db.prepare("PRAGMA table_info(student_timers)").all().map((c) => String(c.name)));
  if (!studentTimerCols.has("unlocked_at")) db.exec("ALTER TABLE student_timers ADD COLUMN unlocked_at INTEGER");
  if (!aiCols.has("group_ids_json")) db.exec("ALTER TABLE ai_outputs ADD COLUMN group_ids_json TEXT");
  // Teachers can rename each part and choose group or individual entries per part.
  const partCols = new Set(db.prepare("PRAGMA table_info(session_parts)").all().map((c) => String(c.name)));
  if (!partCols.has("title")) db.exec("ALTER TABLE session_parts ADD COLUMN title TEXT NOT NULL DEFAULT ''");
  if (!partCols.has("entry_mode")) db.exec("ALTER TABLE session_parts ADD COLUMN entry_mode TEXT NOT NULL DEFAULT 'group'");
  if (!partCols.has("stage_settings_enabled")) db.exec("ALTER TABLE session_parts ADD COLUMN stage_settings_enabled INTEGER NOT NULL DEFAULT 1");
  if (!partCols.has("entries_enabled")) db.exec("ALTER TABLE session_parts ADD COLUMN entries_enabled INTEGER NOT NULL DEFAULT 1");
  // Guiding questions can be open, multiple choice or True/False.
  const qCols = new Set(db.prepare("PRAGMA table_info(session_questions)").all().map((c) => String(c.name)));
  if (!qCols.has("qtype")) db.exec("ALTER TABLE session_questions ADD COLUMN qtype TEXT NOT NULL DEFAULT 'text'");
  if (!qCols.has("options_json")) db.exec("ALTER TABLE session_questions ADD COLUMN options_json TEXT NOT NULL DEFAULT '[]'");
  // Stable question IDs, answer keys and the optional per-question hint bot.
  if (!qCols.has("qid")) db.exec("ALTER TABLE session_questions ADD COLUMN qid TEXT NOT NULL DEFAULT ''");
  if (!qCols.has("correct_json")) db.exec("ALTER TABLE session_questions ADD COLUMN correct_json TEXT NOT NULL DEFAULT '[]'");
  if (!qCols.has("allow_photo")) db.exec("ALTER TABLE session_questions ADD COLUMN allow_photo INTEGER NOT NULL DEFAULT 0");
  if (!qCols.has("criterion")) db.exec("ALTER TABLE session_questions ADD COLUMN criterion TEXT NOT NULL DEFAULT ''");
  const responseCols = new Set(db.prepare("PRAGMA table_info(question_responses)").all().map((c) => String(c.name)));
  if (!responseCols.has("image_file")) db.exec("ALTER TABLE question_responses ADD COLUMN image_file TEXT");
  const chatCols = new Set(db.prepare("PRAGMA table_info(part_chat)").all().map((c) => String(c.name)));
  if (!chatCols.has("bot_name")) db.exec("ALTER TABLE part_chat ADD COLUMN bot_name TEXT NOT NULL DEFAULT ''");
}

type G = typeof globalThis & { __db?: DB };

function open(): DB {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const db = new sqlite.DatabaseSync(path.join(DATA_DIR, process.env.DB_FILE || "app.db"));
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

export function db(): DB {
  const g = globalThis as G;
  if (!g.__db) {
    g.__db = open();
    try {
      // lazy import avoids a circular dependency at module load
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require("./seed").seedIfEmpty();
    } catch (error) {
      const failedDb = g.__db;
      delete g.__db;
      failedDb.close();
      throw error;
    }
  }
  return g.__db;
}

export type Row = Record<string, unknown>;
export const all = (sql: string, ...p: unknown[]): Row[] => db().prepare(sql).all(...p);
export const get = (sql: string, ...p: unknown[]): Row | undefined => db().prepare(sql).get(...p);
export function run(sql: string, ...p: unknown[]): { changes: number; id: number } {
  const r = db().prepare(sql).run(...p);
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
}
export function tx<T>(fn: () => T): T {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    d.exec("COMMIT");
    return r;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}
export const now = () => Date.now();
export const num = (v: unknown) => Number(v);
export function audit(actorType: string, actorId: number | null, action: string, target?: string) {
  run("INSERT INTO audit_log(actor_type,actor_id,action,target,at) VALUES(?,?,?,?,?)", actorType, actorId, action, target ?? null, now());
}
