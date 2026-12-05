import { all, get, num, type Row } from "./db";
import { answersFor, questionsOf } from "./questions";
import { partTitle } from "./constants";

export interface AnswerShareDto {
  shareId: number;
  part: number;
  partTitle: string;
  question: string;
  criterion: string;
  type: string;
  taskTitle: string;
  choices: string[];
  answer: unknown;
  hasPhoto: boolean;
  imageUrl: string | null;
  label: string;
  canReact: boolean;
  reactions: { like: number; heart: number; mine: "like" | "heart" | null };
  publishedAt: number;
}

/** Responses to guiding questions that the teacher has published to the class wall. */
export function answerSharesFor(session: Row, viewerStudentId?: number, prefix = "/api/student"): AnswerShareDto[] {
  const sid = num(session.id);
  const anon = !!num(session.anonymise_sharing);
  const qCache = new Map<number, ReturnType<typeof questionsOf>>();
  const questions = (part: number) => {
    if (!qCache.has(part)) qCache.set(part, questionsOf(sid, part));
    return qCache.get(part)!;
  };
  const rows = all("SELECT * FROM answer_shares WHERE session_id=? ORDER BY seq", sid);
  return rows.map((row) => {
    const studentId = num(row.student_id);
    const part = num(row.part);
    const key = String(row.question_key);
    const q = questions(part).find((x) => x.key === key);
    if (!q) return null;
    const a = answersFor(studentId, part)[key];
    if (!a) return null;
    const group = String(get("SELECT name FROM groups WHERE id=?", num(get("SELECT group_id FROM students WHERE id=?", studentId)?.group_id))?.name ?? "Group");
    const counts = { like: 0, heart: 0 };
    for (const r of all("SELECT reaction,COUNT(*) AS n FROM answer_share_reactions WHERE share_id=? GROUP BY reaction", num(row.id))) {
      counts[r.reaction as "like" | "heart"] = num(r.n);
    }
    const mine = viewerStudentId === undefined ? null : (get("SELECT reaction FROM answer_share_reactions WHERE share_id=? AND student_id=?", num(row.id), viewerStudentId)?.reaction as "like" | "heart" | undefined) ?? null;
    return {
      shareId: num(row.id),
      part,
      partTitle: partTitle(part, get("SELECT title FROM session_parts WHERE session_id=? AND part=?", sid, part)?.title),
      question: q.question.text,
      criterion: q.question.criterion ?? "",
      type: String(q.question.type),
      taskTitle: q.taskTitle,
      choices: q.question.type === "tf" ? ["True", "False"] : q.question.options ?? [],
      answer: a.value,
      hasPhoto: a.hasPhoto,
      imageUrl: a.hasPhoto ? `${prefix}/answer-shares/${num(row.id)}/image` : null,
      label: anon ? `Sample Answer #${num(row.seq)}` : group,
      canReact: viewerStudentId !== undefined && studentId !== viewerStudentId,
      reactions: { ...counts, mine },
      publishedAt: num(row.published_at),
    };
  }).filter((x): x is AnswerShareDto => x !== null);
}
