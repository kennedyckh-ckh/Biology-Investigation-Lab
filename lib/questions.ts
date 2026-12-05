/* Guiding-question answers: lookup, validation, auto-marking and per-student scores. */
import { bad } from "./router";
import { all, num } from "./db";
import { LIMITS, choicesOf, isGraded, type GuidingQuestion } from "./constants";
import { instructionBlocksFor, questionsFor } from "./sessions";

export interface QuestionRef {
  key: string;
  part: number;
  taskId: string | null;
  taskTitle: string;
  question: GuidingQuestion;
}

/** Every answerable question in one part, with the same stable key the student UI uses. */
export function questionsOf(sessionId: number, part: number): QuestionRef[] {
  const out: QuestionRef[] = [];
  for (const q of questionsFor(sessionId, part)) {
    out.push({ key: q.key, part, taskId: null, taskTitle: "", question: q });
  }
  for (const block of instructionBlocksFor(sessionId, part)) {
    for (const q of block.questions) {
      const key = q.key ?? (q.qid ? `q-${q.qid}` : "");
      if (!key) continue;
      out.push({ key, part, taskId: block.id, taskTitle: block.title, question: q });
    }
  }
  return out;
}

export function findQuestion(sessionId: number, part: number, key: string): QuestionRef | undefined {
  return questionsOf(sessionId, part).find((q) => q.key === key);
}

/** Validates an incoming answer and, when the teacher gave a key, marks it. */
export function answerQuestion(q: GuidingQuestion, raw: unknown): { value: number | number[] | string; correct: boolean | null } {
  const type = q.type;
  if (type === "text") throw bad("This question does not take an answer.", "question_not_answerable");
  if (type === "photo") return { value: "", correct: null };
  if (type === "short" || type === "long") {
    if (typeof raw !== "string") throw bad("Write your answer as text.");
    const max = type === "long" ? LIMITS.longAnswerMax : LIMITS.shortAnswerMax;
    const value = raw.trim();
    if (value.length > max) throw bad(`Keep your answer to ${max} characters.`);
    return { value, correct: null };
  }
  const choices = choicesOf(q);
  if (type === "checkbox") {
    if (!Array.isArray(raw)) throw bad("Choose one or more options.");
    const value = Array.from(new Set(raw.map((v) => Number(v)))).filter((n) => Number.isInteger(n) && n >= 0 && n < choices.length).sort((a, b) => a - b);
    if (!value.length) throw bad("Choose at least one option.");
    const key = (q.correct ?? []).slice().sort((a, b) => a - b);
    const correct = key.length ? (value.length === key.length && value.every((v, i) => v === key[i])) : null;
    return { value, correct };
  }
  // mc and tf: a single choice.
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value >= choices.length) throw bad("Choose one of the options.");
  const correct = q.correct && q.correct.length ? value === q.correct[0] : null;
  return { value, correct };
}

export interface StoredAnswer { value: unknown; correct: boolean | null; updatedAt: number; hasPhoto: boolean }

export function answersFor(studentId: number, part: number): Record<string, StoredAnswer> {
  const out: Record<string, StoredAnswer> = {};
  for (const row of all("SELECT question_key,value_json,correct,image_file,updated_at FROM question_responses WHERE student_id=? AND part=?", studentId, part)) {
    let value: unknown = null;
    try { value = JSON.parse(String(row.value_json)); } catch { value = null; }
    out[String(row.question_key)] = {
      value,
      correct: row.correct === null || row.correct === undefined ? null : !!num(row.correct),
      updatedAt: num(row.updated_at),
      hasPhoto: !!row.image_file,
    };
  }
  return out;
}

/** Auto-marked score for one student in one part. */
export function scoreFor(studentId: number, sessionId: number, part: number): { answered: number; graded: number; correct: number } {
  const qs = questionsOf(sessionId, part).filter((q) => isGraded(q.question.type) && (q.question.correct?.length ?? 0) > 0);
  const answers = answersFor(studentId, part);
  let correct = 0;
  for (const q of qs) {
    const a = answers[q.key];
    if (!a) continue;
    if (a.correct) correct += 1;
  }
  return { answered: Object.keys(answers).length, graded: qs.length, correct };
}

/** Scores for every part, used by the teacher monitor. */
export function scoresFor(studentId: number, sessionId: number): { part: number; answered: number; graded: number; correct: number }[] {
  return [1, 2, 3].map((part) => ({ part, ...scoreFor(studentId, sessionId, part) }));
}


export type AnswerSubmissionStatus = "draft" | "submitted";

export interface AnswerSubmissionInfo { status: AnswerSubmissionStatus; revision: number; submittedAt: number | null }

export function answerSubmissionInfo(studentId: number, part: number): AnswerSubmissionInfo {
  const row = all(
    "SELECT revision,submitted_at,unlocked_at FROM question_submissions WHERE student_id=? AND part=? ORDER BY revision DESC LIMIT 1",
    studentId, part
  )[0];
  if (!row) return { status: "draft", revision: 0, submittedAt: null };
  return { status: row.unlocked_at ? "draft" : "submitted", revision: num(row.revision), submittedAt: num(row.submitted_at) };
}

/** Stored answer values for one part, ready to snapshot on submission. */
export function answerSnapshot(studentId: number, part: number) {
  return Object.entries(answersFor(studentId, part)).map(([key, a]) => ({
    key, value: a.value, correct: a.correct, hasPhoto: a.hasPhoto,
  }));
}
