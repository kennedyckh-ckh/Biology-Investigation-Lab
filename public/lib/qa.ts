import { all, get, num, type Row } from "./db";

export const QA_REACTIONS = ["like", "heart", "idea", "star"] as const;
export type QaReaction = (typeof QA_REACTIONS)[number];

export interface QaDto {
  id: number;
  body: string;
  createdAt: number;
  pinned: boolean;
  answered: boolean;
  answerText: string;
  answeredAt: number | null;
  /** Which teacher reactions are on this question. */
  reactions: Record<QaReaction, boolean>;
  votes: number;
  voted: boolean;
  mine: boolean;
  hidden?: boolean;
  /** Teachers only. The class never sees who asked. */
  author?: { name: string; class: string; classNo: string; group: string };
}

export const qaOpen = (session: Row) => !!num(session.qa_open ?? 1);

/**
 * Questions for one session. Students and the projector get no author information and no hidden questions;
 * a teacher gets both. Pinned questions come first, then newest first.
 */
export function qaList(sessionId: number, opts: { viewerStudentId?: number; teacher?: boolean } = {}): QaDto[] {
  const rows = all(
    `SELECT q.*, s.name AS s_name, s.class AS s_class, s.class_no AS s_class_no, g.name AS g_name,
       (SELECT COUNT(*) FROM qa_votes v WHERE v.question_id=q.id) AS votes
     FROM qa_questions q JOIN students s ON s.id=q.student_id JOIN groups g ON g.id=s.group_id
     WHERE q.session_id=? ${opts.teacher ? "" : "AND q.hidden=0"}
     ORDER BY q.pinned DESC, q.created_at DESC, q.id DESC`,
    sessionId
  );
  const reacted = new Map<number, Set<string>>();
  for (const r of all("SELECT r.question_id, r.reaction FROM qa_reactions r JOIN qa_questions q ON q.id=r.question_id WHERE q.session_id=?", sessionId)) {
    const id = num(r.question_id);
    if (!reacted.has(id)) reacted.set(id, new Set());
    reacted.get(id)!.add(String(r.reaction));
  }
  const voted = new Set(
    opts.viewerStudentId === undefined
      ? []
      : all("SELECT v.question_id FROM qa_votes v JOIN qa_questions q ON q.id=v.question_id WHERE q.session_id=? AND v.student_id=?", sessionId, opts.viewerStudentId).map((r) => num(r.question_id))
  );
  return rows.map((q) => {
    const id = num(q.id);
    const set = reacted.get(id) ?? new Set<string>();
    return {
      id,
      body: String(q.body),
      createdAt: num(q.created_at),
      pinned: !!num(q.pinned),
      answered: !!num(q.answered),
      answerText: String(q.answer_text),
      answeredAt: q.answered_at === null ? null : num(q.answered_at),
      reactions: { like: set.has("like"), heart: set.has("heart"), idea: set.has("idea"), star: set.has("star") },
      votes: num(q.votes),
      voted: voted.has(id),
      mine: opts.viewerStudentId !== undefined && num(q.student_id) === opts.viewerStudentId,
      ...(opts.teacher
        ? { hidden: !!num(q.hidden), author: { name: String(q.s_name), class: String(q.s_class), classNo: String(q.s_class_no), group: String(q.g_name) } }
        : {}),
    };
  });
}

export const qaCount = (sessionId: number) => num(get("SELECT COUNT(*) AS n FROM qa_questions WHERE session_id=? AND hidden=0", sessionId)!.n);
