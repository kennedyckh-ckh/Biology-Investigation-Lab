"use client";
import { useState } from "react";
import { api, usePoll, ApiError } from "@/lib/client/api";
import { Spinner, ErrorBox, Empty, useToast } from "@/components/ui";
import { WorkspaceHeading } from "@/components/workspace-icon";
import type { SessionDetail } from "./types";

interface AnswerItem {
  studentId: number; student: string; className: string; classNo: string; group: string;
  part: number; partTitle: string; key: string; taskTitle: string; text: string; type: string; criterion?: string;
  choices: string[]; answer: unknown; correct: boolean | null; hasPhoto: boolean;
  imageUrl: string | null; submittedAt: number | null; flags: string[];
  pastedChars: number; typedChars: number; pasteEvents: number; answerChars: number; pasteText: string;
  shared: boolean; shareId: number | null;
}

interface AnswersResp {
  resultsVisible: boolean;
  automarkEnabled: boolean;
  summary: { answers: number; students: number; flagged: number; graded: number; correct: number };
  items: AnswerItem[];
}

const typeLabel: Record<string, string> = {
  short: "Short answer", long: "Extended response", photo: "Photo only", mc: "Multiple choice",
  checkbox: "Checkboxes", tf: "True / False", text: "Discussion",
};

export function AnswersTab({ session, onSaved }: { session: SessionDetail; onSaved: () => void }) {
  const toast = useToast();
  const { data, error, loading, refresh } = usePoll<AnswersResp>(`/teacher/sessions/${session.id}/answers`, 5000);
  const [part, setPart] = useState<"all" | 1 | 2 | 3>("all");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const archived = session.status === "archived";

  async function setAutomark(next: boolean) {
    try {
      await api("PATCH", `/teacher/sessions/${session.id}`, { automarkEnabled: next });
      toast(next ? "Auto-marking is on" : "Auto-marking is off");
      onSaved();
      refresh();
    } catch (e) { toast((e as ApiError).message, "err"); }
  }
  async function shareAnswer(i: AnswerItem, next: boolean) {
    try {
      if (next) await api("POST", `/teacher/sessions/${session.id}/answer-shares`, { studentId: i.studentId, part: i.part, key: i.key });
      else if (i.shareId) await api("DELETE", `/teacher/sessions/${session.id}/answer-shares/${i.shareId}`);
      toast(next ? "Answer shared on the class wall" : "Answer removed from the class wall");
      refresh();
    } catch (e) { toast((e as ApiError).message, "err"); }
  }
  async function setResultsVisible(next: boolean) {
    try {
      await api("PATCH", `/teacher/sessions/${session.id}`, { resultsVisible: next });
      toast(next ? "Students can now see their results" : "Results page hidden from students");
      onSaved();
      refresh();
    } catch (e) { toast((e as ApiError).message, "err"); }
  }

  if (loading && !data) return <Spinner />;
  if (error && !data) return <ErrorBox message={error.message} onRetry={refresh} />;
  if (!data) return null;
  const items = data.items.filter((i) => (part === "all" || i.part === part) && (!flaggedOnly || i.flags.length > 0));

  function answerText(i: AnswerItem) {
    if (i.type === "checkbox" && Array.isArray(i.answer)) return (i.answer as number[]).map((n) => i.choices[n]).filter(Boolean).join(", ");
    if (i.type === "mc" || i.type === "tf") return i.choices[Number(i.answer)] ?? String(i.answer ?? "");
    return String(i.answer ?? "");
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-4">
        <div className="card"><div className="text-2xl font-extrabold text-blue-900">{data.summary.answers}</div><div className="text-xs text-slate-500">answers saved</div></div>
        <div className="card"><div className="text-2xl font-extrabold text-blue-900">{data.summary.students}</div><div className="text-xs text-slate-500">students answered</div></div>
        <div className="card"><div className="text-2xl font-extrabold text-emerald-700">{data.summary.correct}<span className="text-base text-slate-400"> / {data.summary.graded}</span></div><div className="text-xs text-slate-500">auto-marked correct</div></div>
        <div className={`card ${data.summary.flagged ? "border-amber-300 bg-amber-50" : ""}`}><div className="text-2xl font-extrabold text-amber-800">{data.summary.flagged}</div><div className="text-xs text-slate-500">responses to review</div></div>
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-xl">
          <h3 className="text-lg font-bold">Auto-marking</h3>
          <p className="mt-1 text-sm text-slate-600">Answers are only marked and shown as correct / not correct after you switch this on. Turning it on marks existing answers too; answer keys are never shown to students.</p>
        </div>
        <button type="button" role="switch" aria-checked={data.automarkEnabled} disabled={archived}
          className={`btn-sm ${data.automarkEnabled ? "btn-ghost" : "btn-primary"}`} onClick={() => setAutomark(!data.automarkEnabled)}>
          {data.automarkEnabled ? "Turn auto-marking off" : "Enable auto-marking"}
        </button>
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-xl">
          <h3 className="text-lg font-bold">Results page for students</h3>
          <p className="mt-1 text-sm text-slate-600">When shown, students get a <b>My results</b> tab with their own answers and auto-marked score. Correct answer keys are not shown.</p>
        </div>
        <button type="button" role="switch" aria-checked={data.resultsVisible} disabled={archived}
          className={`btn-sm ${data.resultsVisible ? "btn-ghost" : "btn-primary"}`} onClick={() => setResultsVisible(!data.resultsVisible)}>
          {data.resultsVisible ? "Hide results page" : "Show results page to students"}
        </button>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <WorkspaceHeading icon="entries">All guiding-question answers</WorkspaceHeading>
          <div className="flex flex-wrap items-center gap-2">
            <select className="input !w-auto !py-1.5 text-sm" value={part} onChange={(e) => setPart(e.target.value === "all" ? "all" : Number(e.target.value) as 1 | 2 | 3)} aria-label="Filter by part">
              <option value="all">All parts</option>
              {[1, 2, 3].map((n) => <option key={n} value={n}>Part {n}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-sm text-slate-700"><input type="checkbox" className="accent-amber-600" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} /> Only flagged</label>
            <a className="btn-ghost btn-sm" href={`/api/teacher/sessions/${session.id}/export-answers.xlsx`} download>⬇ Download (Excel)</a>
          </div>
        </div>
        {items.length === 0 ? <Empty>No answers match this filter yet.</Empty> : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="p-3">Student</th><th className="p-3">Question</th><th className="p-3">Answer</th><th className="p-3">Mark</th><th className="p-3">Tracking</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i) => <tr key={`${i.studentId}-${i.part}-${i.key}`} className={i.flags.length ? "bg-amber-50/50" : ""}>
                  <td className="p-3 align-top">
                    <div className="font-semibold">{i.student}</div>
                    <div className="text-xs text-slate-500">{i.className}/{i.classNo} · {i.group}</div>
                    <div className="mt-1 text-xs text-slate-500">{i.partTitle}</div>
                    {i.submittedAt && <span className="badge mt-1 bg-emerald-100 text-emerald-800">Answers submitted</span>}
                  </td>
                  <td className="p-3 align-top">
                    {i.taskTitle && <div className="text-[11px] font-semibold text-slate-500 uppercase">{i.taskTitle}</div>}
                    {i.criterion && <span className="mb-1 inline-block rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-800">{i.criterion}</span>}
                    <div className="max-w-xs font-medium text-slate-900">{i.text}</div>
                    <div className="mt-1 text-xs text-slate-500">{typeLabel[i.type] ?? i.type}</div>
                  </td>
                  <td className="p-3 align-top">
                    <div className="max-w-sm whitespace-pre-wrap break-words text-slate-700">{answerText(i) || <span className="text-slate-400">No text</span>}</div>
                    {i.hasPhoto && i.imageUrl && <a href={i.imageUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={i.imageUrl} alt="Student photo" className="max-h-24 w-auto rounded border border-slate-200 object-contain" />
                    </a>}
                  </td>
                  <td className="p-3 align-top">
                    {i.correct === true ? <span className="badge bg-emerald-100 text-emerald-800">✓ Correct</span> : i.correct === false ? <span className="badge bg-rose-100 text-rose-800">Not correct</span> : <span className="text-xs text-slate-500">Not auto-marked</span>}
                    <div className="mt-2">
                      <button type="button" className="text-xs font-semibold text-blue-800 underline" onClick={() => shareAnswer(i, !i.shared)}>
                        {i.shared ? "Unshare from class wall" : "Share to class wall"}
                      </button>
                    </div>
                  </td>
                  <td className="p-3 align-top">
                    {i.flags.length === 0 ? <span className="text-xs text-slate-400">No flags</span> : <>
                      <div className="space-y-1">{i.flags.map((f) => <span key={f} className="badge block w-fit bg-amber-100 text-amber-900">{f}</span>)}</div>
                      <div className="mt-1 text-[11px] text-slate-600">{i.pastedChars} pasted · {i.typedChars} typed · {i.answerChars} characters</div>
                      {i.pasteText && <details className="mt-1 text-[11px] text-slate-600"><summary className="cursor-pointer font-semibold">Pasted text</summary><p className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded bg-white p-1.5">{i.pasteText}</p></details>}
                    </>}
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-slate-500">Tracking records pasted text and typed characters in short and extended answers, not where text came from. Flags are a prompt for a conversation, not proof of AI use.</p>
      </section>
    </div>
  );
}
