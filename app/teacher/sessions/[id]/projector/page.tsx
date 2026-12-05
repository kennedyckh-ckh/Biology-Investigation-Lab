"use client";
import { use, useEffect, useRef, useState, type ReactNode } from "react";
import { usePoll } from "@/lib/client/api";
import { EntryBody, TagBadge, Spinner, ErrorBox } from "@/components/ui";
import { AiView, type AiContent } from "@/components/ai-view";
import { BrandLogo } from "@/components/brand-logo";
import { RichText } from "@/components/rich-text";
import { ReactionChips, type QaQuestion } from "@/components/qa-parts";
import { TONE, timerView, useServerNow, type TimerState } from "@/lib/client/clock";
import type { TableData } from "@/components/ui";

type Status = "draft" | "submitted" | "revising";
interface Proj {
  title: string;
  joinCode: string;
  anonymised: boolean;
  serverTime: number;
  currentPart: number | null;
  parts: {
    part: number; title: string; visibility: "hidden" | "visible" | "open"; instructions: string; questions: string[];
    diagram: { url: string; name: string } | null;
    tasks: { id: string; title: string; text: string; questions: string[]; diagram: { url: string; name: string } | null }[];
    timer: TimerState | null;
  }[];
  progress: {
    groups: { id: number; name: string; members: number; online: number; parts: { part: number; status: Status; entryCount: number; late: boolean }[] }[];
    summary: { part: number; activeGroups: number; submitted: number }[];
  };
  qa: { open: boolean; questions: QaQuestion[] };
  shares: { shareId: number; entryId: number; label: string; part: number; tag: string | null; body: string; hasImage: boolean; table: TableData | null; critiques: { id: number; promptLabel: string; body: string; authorLabel: string }[] }[];
  ai: { id: number; kind: string; part: number; content: AiContent }[];
}

const PANELS = [
  { key: "join", label: "Join code" },
  { key: "timer", label: "Timer" },
  { key: "instructions", label: "Task instructions" },
  { key: "progress", label: "Group progress" },
  { key: "wall", label: "Student work wall" },
  { key: "qa", label: "Q&A" },
] as const;
type PanelKey = (typeof PANELS)[number]["key"];
const ALL_ON = Object.fromEntries(PANELS.map((p) => [p.key, true])) as Record<PanelKey, boolean>;

/**
 * Classroom Projector View. It shows only what the class may see: released instructions, published responses and
 * summaries, group progress as counts (no student names), the timer and the Q&A wall (asked by "A classmate").
 * Drafts, unpublished AI output and teacher controls are never fetched.
 */
export default function ProjectorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, refresh } = usePoll<Proj>(`/teacher/sessions/${id}/projector`, 3000);
  const [hideBar, setHideBar] = useState(false);
  const [on, setOn] = useState<Record<PanelKey, boolean>>(ALL_ON);
  const [focus, setFocus] = useState<PanelKey | null>(null);
  const [partTab, setPartTab] = useState<number | null>(null);
  const offset = useRef(0);
  if (data?.serverTime) offset.current = data.serverTime - Date.now();
  const clock = useServerNow(offset.current);
  const storeKey = `si:projector:${id}`;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storeKey);
      if (saved) setOn({ ...ALL_ON, ...JSON.parse(saved) });
    } catch {
      /* ignore */
    }
  }, [storeKey]);
  const toggle = (k: PanelKey) =>
    setOn((cur) => {
      const next = { ...cur, [k]: !cur[k] };
      try {
        localStorage.setItem(storeKey, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });

  useEffect(() => {
    if (!hideBar) return;
    const h = () => setHideBar(false);
    window.addEventListener("mousemove", h, { once: true });
    return () => window.removeEventListener("mousemove", h);
  }, [hideBar]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && setFocus(null);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (error && !data) return <div className="mx-auto max-w-lg p-8"><ErrorBox message={error.message} onRetry={refresh} /></div>;
  if (!data) return <Spinner />;

  const discussion = data.ai.filter((a) => a.kind === "discussion_points");
  const summaries = data.ai.filter((a) => a.kind !== "discussion_points");
  const shown = (k: PanelKey) => on[k] && (focus === null || focus === k);
  const part = data.parts.find((p) => p.part === (partTab ?? data.currentPart ?? 1)) ?? data.parts[0];
  // The timer to show: the one on the part being displayed, else any running timer.
  const activeTimer = (part?.timer && part) || data.parts.find((p) => p.timer && p.timer.endsAt > clock) || data.parts.find((p) => p.timer) || null;
  const origin = typeof window !== "undefined" ? window.location.host : "";

  return (
    <div className="projector min-h-screen bg-gradient-to-b from-white via-blue-50/40 to-violet-50/50 px-[3vw] py-[2.5vh] text-slate-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <BrandLogo className="h-auto w-36 sm:w-48" />
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">Projector view</span>
        </div>
        <div className={`flex flex-wrap items-center gap-2 ${hideBar ? "invisible" : ""}`}>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Choose what to show">
            {PANELS.map((p) => (
              <button key={p.key} type="button" aria-pressed={on[p.key]} onClick={() => toggle(p.key)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition ${on[p.key] ? "bg-blue-700 text-white ring-blue-700" : "bg-white text-slate-600 ring-slate-300 hover:bg-blue-50"}`}>
                {on[p.key] ? "✓ " : ""}{p.label}
              </button>
            ))}
          </div>
          {focus && <button className="btn-accent btn-sm" onClick={() => setFocus(null)}>Show all panels (Esc)</button>}
          <button className="btn-ghost btn-sm" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())}>Full screen</button>
          <button className="btn-ghost btn-sm" onClick={() => setHideBar(true)}>Hide buttons</button>
          <button className="btn-ghost btn-sm" onClick={() => window.close()}>Close</button>
        </div>
      </div>
      <h1 className="mb-[2vh] text-[1.7em] font-extrabold text-blue-900">{data.title}</h1>

      {(shown("join") || shown("timer")) && (
        <div className={`mb-[3vh] grid gap-[1.5vw] ${shown("join") && shown("timer") ? "md:grid-cols-2" : ""}`}>
          {shown("join") && (
            <Panel title="Join the session" onFocus={() => setFocus("join")} focused={focus === "join"} tone="blue">
              <div className="text-center">
                <div className="font-mono text-[2.6em] font-extrabold leading-none tracking-[0.25em] text-blue-900" aria-label={`Join code ${data.joinCode.split("").join(" ")}`}>{data.joinCode}</div>
                {origin && <div className="mt-2 text-[0.7em] text-slate-600">Go to <b>{origin}</b> and enter this code</div>}
              </div>
            </Panel>
          )}
          {shown("timer") && (
            <Panel title="Timer" onFocus={() => setFocus("timer")} focused={focus === "timer"} tone="violet">
              {activeTimer?.timer ? <BigTimer timer={activeTimer.timer} now={clock} label={activeTimer.title} /> : <p className="py-3 text-center text-[0.85em] text-slate-500">No timer is running.</p>}
            </Panel>
          )}
        </div>
      )}

      <div className={`grid gap-[2vw] ${shown("instructions") && shown("progress") ? "xl:grid-cols-2" : ""}`}>
        {shown("instructions") && part && (
          <Panel title="Task instructions" onFocus={() => setFocus("instructions")} focused={focus === "instructions"} tone="blue"
            right={
              <div className="flex gap-1" role="tablist" aria-label="Part">
                {data.parts.filter((p) => p.visibility !== "hidden").map((p) => (
                  <button key={p.part} role="tab" aria-selected={p.part === part.part} onClick={() => setPartTab(p.part)}
                    className={`rounded-full px-2.5 py-0.5 text-[0.55em] font-bold ${p.part === part.part ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-blue-50"}`}>Part {p.part}</button>
                ))}
              </div>
            }>
            <h3 className="mb-2 text-[1.05em] font-extrabold text-blue-900">{part.title}</h3>
            {part.visibility !== "open" && <p className="mb-2 rounded-lg bg-amber-50 p-2 text-[0.6em] text-amber-900">This part is {part.visibility === "visible" ? "locked" : "hidden"} for students right now.</p>}
            {part.instructions && <RichText text={part.instructions} className="space-y-1 text-[0.8em] leading-relaxed text-slate-800" />}
            {part.diagram && <figure className="mt-2"><Pic file={part.diagram} className="max-h-[28vh]" /></figure>}
            {part.tasks.length > 0 && (
              <ol className="mt-3 space-y-2">
                {part.tasks.map((t, i) => (
                  <li key={t.id} className="rounded-xl border border-blue-100 bg-blue-50/60 p-[0.8em]">
                    <h4 className="text-[0.85em] font-bold text-blue-950">Task {i + 1}{t.title ? `: ${t.title}` : ""}</h4>
                    <RichText text={t.text} className="mt-1 space-y-1 text-[0.75em] leading-relaxed text-slate-800" />
                    {t.diagram && <figure className="mt-2"><Pic file={t.diagram} className="max-h-[24vh]" /></figure>}
                    {t.questions.length > 0 && <ol className="mt-1 list-decimal pl-[1.4em] text-[0.7em] text-blue-950">{t.questions.map((q, j) => <li key={j}>{q}</li>)}</ol>}
                  </li>
                ))}
              </ol>
            )}
            {part.questions.length > 0 && (
              <div className="mt-3 rounded-xl border border-violet-100 bg-violet-50 p-[0.8em]">
                <h4 className="text-[0.8em] font-bold text-violet-900">Guiding questions</h4>
                <ol className="mt-1 list-decimal pl-[1.4em] text-[0.75em] text-violet-950">{part.questions.map((q, j) => <li key={j}>{q}</li>)}</ol>
              </div>
            )}
            {!part.instructions && !part.tasks.length && !part.questions.length && <p className="text-[0.8em] text-slate-500">No instructions have been written for this part.</p>}
          </Panel>
        )}

        {shown("progress") && (
          <Panel title="Group progress" onFocus={() => setFocus("progress")} focused={focus === "progress"} tone="violet">
            <div className="mb-3 grid gap-2 sm:grid-cols-3">
              {data.progress.summary.map((s) => {
                const p = data.parts[s.part - 1];
                const pct = s.activeGroups ? Math.round((s.submitted / s.activeGroups) * 100) : 0;
                return (
                  <div key={s.part} className="rounded-xl bg-white p-[0.7em] ring-1 ring-slate-200">
                    <div className="text-[0.6em] font-bold uppercase tracking-wide text-slate-500">Part {s.part}{p.visibility !== "open" ? ` · ${p.visibility === "visible" ? "locked" : "hidden"}` : ""}</div>
                    <div className="text-[1.3em] font-extrabold">{s.submitted}<span className="text-[0.6em] font-semibold text-slate-400"> / {s.activeGroups} submitted</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-600 transition-all" style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
            </div>
            {data.anonymised && <p className="mb-2 text-[0.55em] text-slate-500">Groups are numbered because class sharing is anonymous.</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-[0.7em]">
                <thead className="text-left text-[0.8em] uppercase tracking-wide text-slate-500">
                  <tr><th className="p-2">Group</th><th className="p-2">Online</th>{[1, 2, 3].map((n) => <th key={n} className="p-2">Part {n}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {data.progress.groups.filter((g) => g.members > 0).map((g) => (
                    <tr key={g.id}>
                      <td className="p-2 font-bold">{g.name}</td>
                      <td className="p-2 text-slate-600"><span className={`mr-1 inline-block h-2 w-2 rounded-full ${g.online ? "bg-emerald-500" : "bg-slate-300"}`} />{g.online}/{g.members}</td>
                      {g.parts.map((p) => {
                        const open = data.parts[p.part - 1].visibility === "open";
                        return (
                          <td key={p.part} className="p-2">
                            {p.status === "submitted" ? <span className={`badge ${p.late ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>✓ Submitted{p.late ? " late" : ""}</span>
                              : p.status === "revising" ? <span className="badge bg-amber-100 text-amber-800">Revising</span>
                              : open ? <span className={`badge ${p.entryCount ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-600"}`}>{p.entryCount ? `Writing · ${p.entryCount}` : "Not started"}</span>
                              : <span className="text-slate-300">—</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {data.progress.groups.every((g) => g.members === 0) && <tr><td colSpan={5} className="p-3 text-center text-slate-500">No students have joined yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </div>

      {shown("wall") && (
        <div className="mt-[3vh] space-y-[3vh]">
          {discussion.length > 0 && (
            <Panel title="💬 Let’s discuss" tone="violet" onFocus={() => setFocus("wall")} focused={focus === "wall"}>
              <div className="space-y-6">{discussion.map((d) => <AiView key={d.id} content={d.content} big />)}</div>
            </Panel>
          )}
          {summaries.length > 0 && (
            <Panel title="Summaries" tone="blue">
              <div className="space-y-6">{summaries.map((d) => <div key={d.id} className="rounded-2xl border-2 border-blue-100 bg-white p-[1.5vw]"><AiView content={d.content} big /></div>)}</div>
            </Panel>
          )}
          <Panel title={`Student work wall${data.shares.length ? ` (${data.shares.length})` : ""}`} tone="slate" onFocus={() => setFocus("wall")} focused={focus === "wall"}>
            {data.shares.length === 0 ? (
              <p className="py-6 text-center text-[0.85em] text-slate-500">Nothing has been shared yet. Responses you share with the class appear here.</p>
            ) : (
              <div className="grid gap-[2vw] lg:grid-cols-2">
                {data.shares.map((s) => (
                  <article key={s.shareId} className="rounded-3xl border-2 border-slate-200 bg-white p-[1.4vw]">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <h3 className="text-[1.1em] font-extrabold text-violet-800">{s.label}</h3>
                      <TagBadge tag={s.tag} />
                    </div>
                    <div className="text-[1em]"><EntryBody body={s.body} hasImage={s.hasImage} entryId={s.entryId} table={s.table} /></div>
                    {s.critiques.length > 0 && (
                      <ul className="mt-4 space-y-2 border-t border-slate-200 pt-3 text-[0.8em]">
                        {s.critiques.map((c) => <li key={c.id} className="rounded-xl bg-slate-50 p-3"><b className="text-violet-700">{c.promptLabel}:</b> {c.body}</li>)}
                      </ul>
                    )}
                  </article>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {shown("qa") && (
        <div className="mt-[3vh]">
          <Panel title={`Q&A${data.qa.questions.length ? ` (${data.qa.questions.length})` : ""}`} tone="violet" onFocus={() => setFocus("qa")} focused={focus === "qa"}
            right={<span className={`badge ${data.qa.open ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>{data.qa.open ? "Open for questions" : "Paused"}</span>}>
            {data.qa.questions.length === 0 ? (
              <p className="py-6 text-center text-[0.85em] text-slate-500">No questions yet. Students ask them from the Q&amp;A wall tab on their device.</p>
            ) : (
              <ul className="grid gap-[1.2vw] lg:grid-cols-2">
                {data.qa.questions.map((q) => (
                  <li key={q.id} className={`rounded-2xl border-2 bg-white p-[1.1vw] ${q.pinned ? "border-violet-400" : "border-slate-200"}`}>
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-[0.55em] text-slate-500">
                      {q.pinned && <span className="badge bg-violet-100 text-violet-800">📌 Pinned</span>}
                      {q.answered && <span className="badge bg-emerald-100 text-emerald-800">✓ Answered</span>}
                      <span>A classmate</span>
                      {q.votes > 0 && <span className="font-bold text-blue-800">🙋 {q.votes} me too</span>}
                    </div>
                    <p className="whitespace-pre-wrap break-words text-[0.95em] font-semibold leading-snug text-slate-900">{q.body}</p>
                    <div className="mt-1"><ReactionChips reactions={q.reactions} big /></div>
                    {q.answerText && <p className="mt-2 rounded-xl border-l-4 border-emerald-400 bg-emerald-50 p-2 text-[0.75em] text-emerald-950"><b>Teacher:</b> {q.answerText}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {PANELS.every((p) => !on[p.key]) && (
        <div className="flex min-h-[50vh] items-center justify-center text-center text-[1.1em] text-slate-400">Every panel is switched off. Use the buttons at the top to choose what to show.</div>
      )}
    </div>
  );
}

/** Teacher-authenticated instruction diagram. A plain img is right here: the file is served by a permission-checked route. */
function Pic({ file, className }: { file: { url: string; name: string }; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={file.url} alt={file.name} className={`${className} rounded-lg border border-slate-200 object-contain`} />;
}

const TONES = {
  blue: "border-blue-200 bg-white/90",
  violet: "border-violet-200 bg-white/90",
  slate: "border-slate-200 bg-white/90",
};
const TITLE_TONES = { blue: "text-blue-800", violet: "text-violet-800", slate: "text-slate-800" };

function Panel({ title, children, tone, onFocus, focused, right }: { title: string; children: ReactNode; tone: keyof typeof TONES; onFocus?: () => void; focused?: boolean; right?: ReactNode }) {
  return (
    <section className={`rounded-3xl border-2 p-[1.4vw] shadow-sm ${TONES[tone]}`}>
      <div className="mb-[1.2vh] flex flex-wrap items-center justify-between gap-2">
        <h2 className={`text-[1.1em] font-extrabold ${TITLE_TONES[tone]}`}>{title}</h2>
        <div className="flex items-center gap-2">
          {right}
          {onFocus && !focused && <button type="button" onClick={onFocus} className="rounded-md px-2 py-0.5 text-[0.55em] font-semibold text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50" aria-label={`Show only ${title}`}>⤢ Focus</button>}
        </div>
      </div>
      {children}
    </section>
  );
}

function BigTimer({ timer, now, label }: { timer: TimerState; now: number; label: string }) {
  const v = timerView(timer, now);
  const c = TONE[v.tone];
  return (
    <div className="text-center">
      <div className={`font-mono text-[3.2em] font-extrabold leading-none tabular-nums ${c.text}`} role="timer">{v.expired ? "00:00" : v.text}</div>
      <div className="mx-auto mt-3 h-3 max-w-md overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${c.bar}`} style={{ width: `${Math.round((1 - v.used) * 100)}%` }} /></div>
      <div className={`mt-2 text-[0.65em] font-semibold ${c.text}`}>{v.expired ? "Time is up" : label}{timer.enforce && !v.expired ? " · editing closes at zero" : ""}</div>
    </div>
  );
}
