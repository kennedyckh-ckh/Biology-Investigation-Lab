"use client";
import { useState } from "react";
import { api, usePoll, ApiError } from "@/lib/client/api";
import { Spinner, ErrorBox, Empty, useToast } from "@/components/ui";
import { QA_REACTIONS, ReactionChips, ago, type QaQuestion, type QaReaction } from "@/components/qa-parts";
import type { SessionDetail } from "./types";

interface QaResp {
  open: boolean;
  questions: QaQuestion[];
}
type Filter = "all" | "waiting" | "answered" | "hidden";

/** The teacher's side of the Q&A wall: react, reply, pin, mark answered, hide. Updates live. */
export function QaTab({ session }: { session: SessionDetail }) {
  const toast = useToast();
  const { data, error, loading, refresh } = usePoll<QaResp>(`/teacher/sessions/${session.id}/qa`, 3000);
  const [filter, setFilter] = useState<Filter>("all");
  const archived = session.status === "archived";
  const base = `/teacher/sessions/${session.id}/qa`;

  async function call(method: string, path: string, body?: unknown) {
    try {
      await api(method, path, body);
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }

  if (loading && !data) return <Spinner />;
  if (error && !data) return <ErrorBox message={error.message} onRetry={refresh} />;
  if (!data) return null;
  const visible = data.questions.filter((q) => (filter === "all" ? !q.hidden : filter === "waiting" ? !q.hidden && !q.answered : filter === "answered" ? !q.hidden && q.answered : q.hidden));
  const waiting = data.questions.filter((q) => !q.hidden && !q.answered).length;
  const hiddenCount = data.questions.filter((q) => q.hidden).length;
  const part3 = session.parts.find((p) => p.part === 3);

  return (
    <div className="space-y-5">
      <section className="card flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-xl">
          <h3 className="text-lg font-bold">Q&amp;A wall</h3>
          <p className="mt-1 text-sm text-slate-600">
            Students ask questions after Part 3 and see the wall update live. You see who asked; the class sees “A classmate”. React with an emoji, write a reply, pin or hide a question. The projector view can show this wall too.
          </p>
          {part3?.visibility === "hidden" && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Part 3 is hidden, so students cannot see the Q&amp;A wall yet. Set Part 3 to Locked or Open in Live monitor.</p>}
        </div>
        <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold">
          <span className={data.open ? "text-slate-400" : "text-slate-800"}>Paused</span>
          <button role="switch" aria-checked={data.open} disabled={archived} aria-label="Students can post questions" onClick={() => call("PUT", `${base}-open`, { open: !data.open })}
            className={`relative h-7 w-12 rounded-full transition ${data.open ? "bg-emerald-600" : "bg-slate-300"}`}>
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition ${data.open ? "left-[22px]" : "left-0.5"}`} />
          </button>
          <span className={data.open ? "text-emerald-700" : "text-slate-400"}>Open for questions</span>
        </label>
      </section>

      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter questions">
        {([
          ["all", `All (${data.questions.length - hiddenCount})`],
          ["waiting", `Waiting for a reply (${waiting})`],
          ["answered", "Answered"],
          ["hidden", `Hidden (${hiddenCount})`],
        ] as [Filter, string][]).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`rounded-full px-3 py-1 text-sm font-semibold ${filter === k ? "bg-violet-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-violet-50"}`}>{label}</button>
        ))}
      </div>

      {visible.length === 0 && <Empty>{data.questions.length === 0 ? "No questions yet. They appear here as soon as students post them." : "Nothing in this view."}</Empty>}
      <ul className="space-y-3">
        {visible.map((q) => (
          <Question key={q.id} q={q} base={base} disabled={archived} call={call} />
        ))}
      </ul>
    </div>
  );
}

function Question({ q, base, disabled, call }: { q: QaQuestion; base: string; disabled: boolean; call: (m: string, p: string, b?: unknown) => Promise<void> }) {
  const [reply, setReply] = useState(q.answerText);
  const [editing, setEditing] = useState(false);
  const url = `${base}/${q.id}`;
  return (
    <li className={`rounded-2xl border bg-white p-4 shadow-xs ${q.pinned ? "border-violet-400 ring-2 ring-violet-100" : "border-slate-200"} ${q.hidden ? "opacity-70" : ""}`}>
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        {q.pinned && <span className="badge bg-violet-100 text-violet-800">📌 Pinned</span>}
        {q.answered && <span className="badge bg-emerald-100 text-emerald-800">✓ Answered</span>}
        {q.hidden && <span className="badge bg-slate-200 text-slate-700">Hidden from class</span>}
        <span><b className="text-slate-700">{q.author?.name}</b> ({q.author?.class}/{q.author?.classNo}) · {q.author?.group} · {ago(q.createdAt)}</span>
        <span className="ml-auto font-semibold text-blue-800">🙋 {q.votes} me too</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-900">{q.body}</p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="React to this question">
        {QA_REACTIONS.map((r) => (
          <button key={r.key} type="button" disabled={disabled} aria-pressed={q.reactions[r.key]} title={r.label}
            onClick={() => call("POST", `${url}/reaction`, { reaction: r.key as QaReaction })}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm ring-1 transition ${q.reactions[r.key] ? "bg-violet-600 text-white ring-violet-600" : "bg-white text-slate-700 ring-slate-300 hover:bg-violet-50"}`}>
            <span aria-hidden="true">{r.emoji}</span><span className="text-xs font-semibold">{r.label}</span>
          </button>
        ))}
      </div>
      <div className="mt-2"><ReactionChips reactions={q.reactions} /></div>

      {q.answerText && !editing && (
        <div className="mt-3 rounded-xl border-l-4 border-emerald-400 bg-emerald-50 p-3 text-sm text-emerald-950"><b>Your reply:</b> <span className="whitespace-pre-wrap break-words">{q.answerText}</span></div>
      )}
      {editing && (
        <div className="mt-3 space-y-2">
          <textarea className="input min-h-[70px]" maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a short reply for the class…" aria-label="Your reply" autoFocus />
          <div className="flex gap-2">
            <button className="btn-primary btn-sm" disabled={disabled} onClick={async () => { await call("PATCH", url, { answerText: reply }); setEditing(false); }}>Save reply</button>
            <button className="btn-ghost btn-sm" onClick={() => { setReply(q.answerText); setEditing(false); }}>Cancel</button>
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
        {!editing && <button className="btn-ghost btn-sm" disabled={disabled} onClick={() => { setReply(q.answerText); setEditing(true); }}>✎ {q.answerText ? "Edit reply" : "Reply"}</button>}
        <button className="btn-ghost btn-sm" disabled={disabled} onClick={() => call("PATCH", url, { answered: !q.answered })}>{q.answered ? "Mark as open" : "✓ Mark answered"}</button>
        <button className="btn-ghost btn-sm" disabled={disabled} onClick={() => call("PATCH", url, { pinned: !q.pinned })}>{q.pinned ? "Unpin" : "📌 Pin"}</button>
        <button className="btn-ghost btn-sm" disabled={disabled} onClick={() => call("PATCH", url, { hidden: !q.hidden })}>{q.hidden ? "Show to class" : "Hide from class"}</button>
        <button className="btn-ghost btn-sm text-rose-700" disabled={disabled} onClick={() => { if (confirm("Delete this question permanently?")) void call("DELETE", url); }}>Delete</button>
      </div>
    </li>
  );
}
