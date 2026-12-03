"use client";
import { useState } from "react";
import { api, usePoll, ApiError } from "@/lib/client/api";
import { Spinner, ErrorBox, Empty, useToast } from "@/components/ui";
import { WorkspaceHeading } from "@/components/workspace-icon";
import { ReactionChips, ago, type QaQuestion } from "@/components/qa-parts";

interface QaResp {
  open: boolean;
  questions: QaQuestion[];
}
const MAX = 500;

/** Live Q&A wall: ask a question after Part 3, see everyone's questions, add "me too", read teacher replies. */
export function QaWall() {
  const toast = useToast();
  const { data, error, loading, refresh } = usePoll<QaResp>("/student/qa", 3000);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask() {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await api("POST", "/student/qa", { body });
      setText("");
      toast("Your question is on the wall");
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally {
      setBusy(false);
    }
  }
  async function vote(id: number) {
    try {
      await api("PUT", `/student/qa/${id}/vote`);
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }
  async function remove(id: number) {
    if (!confirm("Remove your question from the wall?")) return;
    try {
      await api("DELETE", `/student/qa/${id}`);
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }

  if (loading && !data) return <Spinner />;
  if (error && !data) return <ErrorBox message={error.message} onRetry={refresh} />;
  if (!data) return null;
  const open = data.questions.filter((q) => !q.answered);
  const answered = data.questions.filter((q) => q.answered);

  const card = (q: QaQuestion) => (
    <li key={q.id} className={`rounded-2xl border bg-white p-4 shadow-xs ${q.pinned ? "border-violet-400 ring-2 ring-violet-100" : "border-slate-200"}`}>
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        {q.pinned && <span className="badge bg-violet-100 text-violet-800">📌 Pinned by your teacher</span>}
        {q.answered && <span className="badge bg-emerald-100 text-emerald-800">✓ Answered</span>}
        <span>{q.mine ? "You" : "A classmate"} · {ago(q.createdAt)}</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-900">{q.body}</p>
      <div className="mt-2"><ReactionChips reactions={q.reactions} /></div>
      {q.answerText && (
        <div className="mt-3 rounded-xl border-l-4 border-emerald-400 bg-emerald-50 p-3 text-sm text-emerald-950">
          <b>Teacher:</b> <span className="whitespace-pre-wrap break-words">{q.answerText}</span>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {q.mine ? (
          <>
            <span className="text-xs text-slate-500">{q.votes} {q.votes === 1 ? "classmate" : "classmates"} asked this too</span>
            <button className="btn-ghost btn-sm text-rose-700" onClick={() => remove(q.id)}>Remove</button>
          </>
        ) : (
          <button className={`btn-sm ${q.voted ? "btn-primary" : "btn-ghost"}`} aria-pressed={q.voted} onClick={() => vote(q.id)}>
            🙋 Me too · {q.votes}
          </button>
        )}
      </div>
    </li>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="rounded-xl bg-violet-50 p-4 text-sm text-violet-950">
        <b>Q&amp;A wall.</b> Ask anything about the investigation. Your teacher can see who asked; classmates only see “A classmate”. Press <b>Me too</b> on a question you also want answered. This page updates by itself.
      </div>

      <section className="card space-y-3">
        <WorkspaceHeading icon="question">Ask a question</WorkspaceHeading>
        {data.open ? (
          <>
            <textarea className="input min-h-[90px]" maxLength={MAX} value={text} placeholder="What are you wondering about?" aria-label="Your question" onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") ask(); }} />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">{text.length}/{MAX}</span>
              <button className="btn-primary" disabled={busy || !text.trim()} onClick={ask}>{busy ? "Posting…" : "Post question"}</button>
            </div>
          </>
        ) : (
          <p className="rounded-lg bg-slate-100 p-3 text-sm text-slate-600" role="status">Your teacher has paused new questions. You can still read the wall and press Me too.</p>
        )}
      </section>

      {data.questions.length === 0 && <Empty>No questions yet. Be the first to ask one.</Empty>}
      {open.length > 0 && <ul className="space-y-3" aria-label="Open questions">{open.map(card)}</ul>}
      {answered.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-bold uppercase tracking-wide text-emerald-800">Answered ({answered.length})</h3>
          <ul className="space-y-3">{answered.map(card)}</ul>
        </section>
      )}
    </div>
  );
}
