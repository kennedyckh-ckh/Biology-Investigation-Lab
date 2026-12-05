"use client";
import { usePoll } from "@/lib/client/api";
import { ErrorBox, Spinner } from "@/components/ui";
import { WorkspaceHeading } from "@/components/workspace-icon";

interface ResultAnswer {
  key: string;
  text: string;
  type: "text" | "short" | "long" | "photo" | "mc" | "checkbox" | "tf";
  taskTitle: string;
  criterion?: string;
  choices: string[];
  answer: unknown;
  correct: boolean | null;
  hasPhoto: boolean;
  imageUrl: string | null;
}

interface ResultsResp { parts: ResultPart[]; resultsVisible: boolean; automarkEnabled: boolean }

interface ResultPart {
  part: number;
  title: string;
  questions: ResultAnswer[];
  score: { answered: number; graded: number; correct: number };
}

/** The teacher-controlled results wall. It shows the student's own answers and auto-marked score. */
export function MyResults() {
  const { data, error, loading, refresh } = usePoll<ResultsResp>("/student/results", 10000);
  if (loading && !data) return <Spinner label="Loading your results…" />;
  if (error && !data) return <ErrorBox message={error.message} onRetry={refresh} />;
  if (!data) return null;

  const answerText = (q: ResultAnswer) => {
    if (q.type === "tf") return q.choices[Number(q.answer)] ?? "";
    if (q.type === "mc") return q.choices[Number(q.answer)] ?? "";
    if (q.type === "checkbox") return Array.isArray(q.answer) ? (q.answer as number[]).map((i) => q.choices[i]).filter(Boolean).join(", ") : "";
    return String(q.answer ?? "");
  };

  if (!data.parts.length) return (
    <div className="card text-center text-sm text-slate-600" role="status">
      You have not answered any guiding questions yet. Your answers will appear here after you save them.
    </div>
  );

  return (
    <div className="space-y-5">
      {!data.automarkEnabled && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Auto-marking is not switched on yet. Your answers are saved, but no correct / not-correct marks are shown.</div>}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-blue-50 p-4 text-sm text-blue-900">
        <span>These are your own answers and the marks for questions with an answer key. Your teacher has made this page visible to you.</span>
        <a className="btn-ghost btn-sm" href="/api/student/download-answers.docx?part=all" download>⬇ My answers (Word)</a>
      </div>
      {data.parts.map((p) => {
        const graded = p.score.graded > 0;
        return <section key={p.part} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <WorkspaceHeading as="h4" icon="task">{p.title}</WorkspaceHeading>
            <span className="badge bg-blue-100 text-blue-900">
              {graded ? `Auto-marked: ${p.score.correct} / ${p.score.graded} correct` : `${p.score.answered} answer${p.score.answered === 1 ? "" : "s"} saved`}
            </span>
          </div>
          <div className="space-y-2">
            {p.questions.map((q) => <article key={q.key} className="card space-y-1.5">
              {q.taskTitle && <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{q.taskTitle}</p>}
              {q.criterion && <span className="inline-block rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-violet-800 uppercase">{q.criterion}</span>}
              <p className="text-sm font-semibold text-slate-900">{q.text}</p>
              {q.hasPhoto && q.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={q.imageUrl} alt="Your attached photo" className="max-h-56 w-auto max-w-full rounded-lg border border-slate-200 object-contain" />
              )}
              {q.type !== "photo" && <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{answerText(q) || <span className="text-slate-500">No answer saved</span>}</p>}
              {q.correct === true && <span className="badge bg-emerald-100 text-emerald-800">✓ Correct</span>}
              {q.correct === false && <span className="badge bg-amber-100 text-amber-900">Not correct</span>}
            </article>)}
          </div>
        </section>;
      })}
      <p className="text-xs text-slate-500">Only questions with an answer key are marked automatically. Short, extended and photo answers are kept for your teacher to read. If you think a mark is wrong, speak to your teacher.</p>
    </div>
  );
}
