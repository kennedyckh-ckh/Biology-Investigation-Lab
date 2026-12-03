import { all, num } from "./db";
import { plainText, normalise } from "./text";

/*
 * Writing-process report for teachers.
 *
 * This reports what the browser saw: text pasted or dropped into an entry, keystrokes, how an entry grew between
 * saves, and time away from the page. It cannot tell whether pasted text came from an AI tool, a website, a book or
 * the student's own notes, so every flag is a prompt for a conversation, never proof.
 */

export const THRESHOLDS = {
  largePaste: 250, // characters of pasted text still in the entry
  somePaste: 80,
  mostlyPastedShare: 0.6,
  minLengthForShare: 80,
  jump: 250, // characters appearing between two saves
  fewKeysMinLength: 200,
  fewKeysRatio: 0.2,
  awayCount: 6,
  awaySeconds: 300,
  minAwayMs: 5000,
};

export interface PasteDto {
  id: number;
  kind: "paste" | "drop";
  at: number;
  chars: number;
  text: string;
  stillInEntry: boolean;
}
export interface EntryIntegrity {
  entryId: number;
  part: number;
  tag: string | null;
  text: string;
  chars: number;
  revisions: number;
  keystrokes: number;
  pastedChars: number;
  pastedShare: number;
  maxJump: number;
  pastes: PasteDto[];
  flags: { level: "review" | "note"; text: string }[];
}
export interface StudentIntegrity {
  studentId: number;
  name: string;
  class: string;
  classNo: string;
  group: string;
  level: "ok" | "note" | "review";
  flags: { level: "review" | "note"; text: string }[];
  totals: { entries: number; chars: number; pasteEvents: number; pastedChars: number; largestPaste: number; keystrokes: number; awayCount: number; awaySeconds: number };
  entries: EntryIntegrity[];
}

const rank = { ok: 0, note: 1, review: 2 } as const;

export function integrityReport(sessionId: number, part?: number): StudentIntegrity[] {
  const students = all(
    "SELECT s.id,s.name,s.class,s.class_no,g.name AS group_name FROM students s JOIN groups g ON g.id=s.group_id WHERE s.session_id=? AND s.placeholder=0 ORDER BY g.id, s.name",
    sessionId
  );
  const entryRows = all(
    `SELECT id,student_id,part,tag,body FROM entries WHERE session_id=? AND deleted_at IS NULL ${part ? "AND part=?" : ""} ORDER BY id`,
    ...(part ? [sessionId, part] : [sessionId])
  );
  const events = all(
    `SELECT * FROM entry_activity WHERE session_id=? ${part ? "AND part=?" : ""} ORDER BY at, id`,
    ...(part ? [sessionId, part] : [sessionId])
  );
  const revisions = new Map<number, number[]>(); // entry id -> plain length after each save
  for (const r of all("SELECT r.entry_id,r.body FROM entry_revisions r JOIN entries e ON e.id=r.entry_id WHERE e.session_id=? ORDER BY r.id", sessionId)) {
    const id = num(r.entry_id);
    if (!revisions.has(id)) revisions.set(id, []);
    revisions.get(id)!.push(plainText(String(r.body)).length);
  }

  return students.map((s) => {
    const sid = num(s.id);
    const mine = entryRows.filter((e) => num(e.student_id) === sid);
    const evs = events.filter((e) => num(e.student_id) === sid);
    const entries: EntryIntegrity[] = mine.map((e) => {
      const id = num(e.id);
      const body = String(e.body);
      const text = plainText(body);
      const norm = normalise(body);
      const pastes: PasteDto[] = evs
        .filter((x) => num(x.entry_id) === id && (x.kind === "paste" || x.kind === "drop"))
        .map((x) => {
          const t = String(x.detail);
          const n = normalise(t);
          return {
            id: num(x.id),
            kind: x.kind as "paste" | "drop",
            at: num(x.at),
            chars: num(x.chars),
            text: t,
            stillInEntry: n.length >= 8 && (norm.includes(n) || norm.includes(n.slice(0, 60))),
          };
        });
      const keystrokes = evs.filter((x) => num(x.entry_id) === id && x.kind === "typing").reduce((a, x) => a + num(x.chars), 0);
      const pastedChars = pastes.filter((p) => p.stillInEntry).reduce((a, p) => a + p.chars, 0);
      const pastedShare = text.length ? Math.min(1, pastedChars / text.length) : 0;
      const lens = revisions.get(id) ?? [];
      let prev = 0;
      let maxJump = 0;
      for (const l of lens) {
        maxJump = Math.max(maxJump, l - prev);
        prev = l;
      }
      const flags: EntryIntegrity["flags"] = [];
      const biggest = pastes.filter((p) => p.stillInEntry).reduce((a, p) => Math.max(a, p.chars), 0);
      if (pastedShare >= THRESHOLDS.mostlyPastedShare && text.length >= THRESHOLDS.minLengthForShare)
        flags.push({ level: "review", text: `About ${Math.round(pastedShare * 100)}% of this entry was pasted in.` });
      else if (biggest >= THRESHOLDS.largePaste) flags.push({ level: "review", text: `A block of ${biggest} characters was pasted in and is still in the entry.` });
      else if (biggest >= THRESHOLDS.somePaste) flags.push({ level: "note", text: `Some pasted text (${biggest} characters) is still in the entry.` });
      const explainedByPaste = pastes.some((p) => p.chars >= maxJump * 0.6);
      if (maxJump >= THRESHOLDS.jump && !explainedByPaste)
        flags.push({ level: "note", text: `${maxJump} characters appeared between two saves without a paste being recorded (dictation, autofill, text typed on another device, or a tool that bypasses the browser).` });
      if (text.length >= THRESHOLDS.fewKeysMinLength && keystrokes < text.length * THRESHOLDS.fewKeysRatio && pastedShare < 0.3 && !flags.length)
        flags.push({ level: "note", text: `Only ${keystrokes} typed characters were recorded for ${text.length} characters of text.` });
      return { entryId: id, part: num(e.part), tag: (e.tag as string) || null, text, chars: text.length, revisions: lens.length, keystrokes, pastedChars, pastedShare, maxJump, pastes, flags };
    });

    const away = evs.filter((x) => x.kind === "away" && num(x.ms) >= THRESHOLDS.minAwayMs);
    const awaySeconds = Math.round(away.reduce((a, x) => a + num(x.ms), 0) / 1000);
    const pasteEvents = evs.filter((x) => x.kind === "paste" || x.kind === "drop");
    const flags: StudentIntegrity["flags"] = [];
    for (const e of entries) for (const f of e.flags) flags.push({ level: f.level, text: `${f.text}` });
    if (away.length >= THRESHOLDS.awayCount || awaySeconds >= THRESHOLDS.awaySeconds)
      flags.push({ level: "note", text: `Left the page ${away.length} times (${Math.round(awaySeconds / 60)} min in total) while an entry was open.` });
    const level = flags.reduce<"ok" | "note" | "review">((a, f) => (rank[f.level] > rank[a] ? f.level : a), "ok");
    return {
      studentId: sid,
      name: String(s.name),
      class: String(s.class),
      classNo: String(s.class_no),
      group: String(s.group_name),
      level,
      flags,
      totals: {
        entries: entries.length,
        chars: entries.reduce((a, e) => a + e.chars, 0),
        pasteEvents: pasteEvents.length,
        pastedChars: pasteEvents.reduce((a, x) => a + num(x.chars), 0),
        largestPaste: pasteEvents.reduce((a, x) => Math.max(a, num(x.chars)), 0),
        keystrokes: entries.reduce((a, e) => a + e.keystrokes, 0),
        awayCount: away.length,
        awaySeconds,
      },
      entries,
    };
  }).sort((a, b) => rank[b.level] - rank[a.level]);
}
