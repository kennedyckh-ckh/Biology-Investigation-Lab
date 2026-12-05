"use client";

export type QaReaction = "like" | "heart" | "idea" | "star";
export const QA_REACTIONS: { key: QaReaction; emoji: string; label: string }[] = [
  { key: "like", emoji: "👍", label: "Good question" },
  { key: "heart", emoji: "❤️", label: "Love it" },
  { key: "idea", emoji: "💡", label: "Let's explore this" },
  { key: "star", emoji: "⭐", label: "Great thinking" },
];

export interface QaQuestion {
  id: number;
  body: string;
  createdAt: number;
  pinned: boolean;
  answered: boolean;
  answerText: string;
  answeredAt: number | null;
  reactions: Record<QaReaction, boolean>;
  votes: number;
  voted: boolean;
  mine: boolean;
  hidden?: boolean;
  author?: { name: string; class: string; classNo: string; group: string };
}

/** Teacher reactions on a question, shown to everyone. */
export function ReactionChips({ reactions, big }: { reactions: Record<QaReaction, boolean>; big?: boolean }) {
  const on = QA_REACTIONS.filter((r) => reactions[r.key]);
  if (!on.length) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" aria-label="Teacher reactions">
      {on.map((r) => (
        <span key={r.key} title={`Teacher: ${r.label}`} className={`inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 font-semibold text-violet-800 ${big ? "text-[0.8em]" : "text-xs"}`}>
          <span aria-hidden="true">{r.emoji}</span>
          <span>{r.label}</span>
        </span>
      ))}
    </span>
  );
}

export function ago(t: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : new Date(t).toLocaleDateString();
}
