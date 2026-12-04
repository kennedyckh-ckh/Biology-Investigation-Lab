import { all, get, now, num, type Row } from "./db";
import { PART_TITLES, ONLINE_WINDOW_MS } from "./constants";
import { partConfig } from "./sessions";
import { publishedShares, publishedAi } from "./sharing";
import { submissionInfo } from "./authz";
import { classTimerFor } from "./timers";
import { qaList, qaOpen } from "./qa";

/**
 * Everything the classroom projector can show. It is built for the whole room, so it holds only what students
 * may see anyway (published responses, released instructions) plus counts: no student names, no unpublished
 * AI drafts and no teacher controls.
 */
export function projectorData(s: Row) {
  const sid = num(s.id);
  const parts = partConfig(sid).map((p) => ({
    part: p.part,
    title: PART_TITLES[p.part],
    visibility: p.visibility,
    instructions: p.instructions,
    questions: p.questions.map((q) => q.text),
    diagram: p.diagram?.previewUrl ? { url: p.diagram.previewUrl, name: p.diagram.name } : null,
    tasks: p.instructionBlocks.map((b) => ({
      id: b.id,
      title: b.title,
      text: b.text,
      questions: b.questions,
      diagram: b.attachment?.previewUrl ? { url: b.attachment.previewUrl, name: b.attachment.name } : null,
    })),
    timer: classTimerFor(sid, p.part),
  }));
  // The stage the class is working on now: the latest one that is open to students.
  const open = parts.filter((p) => p.visibility === "open").map((p) => p.part);
  const currentPart = open.length ? Math.max(...open) : null;

  const anon = !!num(s.anonymise_sharing);
  const groups = all("SELECT * FROM groups WHERE session_id=? ORDER BY id", sid).map((g, index) => {
    const gid = num(g.id);
    const members = all("SELECT s.id,p.last_beat FROM students s LEFT JOIN presence p ON p.student_id=s.id WHERE s.group_id=? AND s.unassigned=0 AND s.placeholder=0", gid);
    return {
      id: gid,
      // When class sharing is anonymous, group names stay off the projector, so progress cannot be matched to responses.
      name: anon ? `Group ${index + 1}` : String(g.name),
      members: members.length,
      online: members.filter((m) => !!m.last_beat && now() - num(m.last_beat) < ONLINE_WINDOW_MS).length,
      parts: [1, 2, 3].map((part) => {
        const sub = submissionInfo(gid, part);
        const timer = parts[part - 1].timer;
        return {
          part,
          status: sub.status,
          entryCount: num(get("SELECT COUNT(*) AS n FROM entries WHERE group_id=? AND part=? AND deleted_at IS NULL", gid, part)!.n),
          late: !!(timer && sub.submittedAt && sub.submittedAt > timer.endsAt),
        };
      }),
    };
  });
  const active = groups.filter((g) => g.members > 0);
  const summary = [1, 2, 3].map((part) => ({
    part,
    activeGroups: active.length,
    submitted: active.filter((g) => g.parts[part - 1].status === "submitted").length,
  }));

  return {
    title: s.title,
    joinCode: s.join_code,
    anonymised: anon,
    serverTime: now(),
    parts,
    currentPart,
    progress: { groups, summary },
    qa: { open: qaOpen(s), questions: qaList(sid) },
    shares: publishedShares(s),
    ai: publishedAi(sid),
  };
}
