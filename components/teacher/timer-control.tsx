"use client";
import { useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { useToast } from "@/components/ui";
import { TONE, timerView, useServerNow, type TimerState } from "@/lib/client/clock";

const PRESETS = [5, 10, 15, 20, 30, 45];

/** Optional time limit for one part: start, extend, switch "close at zero" on or off, or stop. */
export function TimerControl({ sessionId, part, timer, offset, disabled, onChanged }: {
  sessionId: number; part: number; timer: TimerState | null; offset: number; disabled: boolean; onChanged: () => void;
}) {
  const toast = useToast();
  const now = useServerNow(offset);
  const [minutes, setMinutes] = useState(15);
  const [enforce, setEnforce] = useState(false);
  const [allowSubmitAfter, setAllowSubmitAfter] = useState(false);
  // "class": the teacher starts one countdown now. "student": the teacher sets the limit and each student starts their own.
  const [mode, setMode] = useState<"class" | "student">("class");
  const [busy, setBusy] = useState(false);
  const base = `/teacher/sessions/${sessionId}/parts/${part}/timer`;

  async function call(method: string, path: string, body?: unknown, ok?: string) {
    setBusy(true);
    try {
      await api(method, path, body);
      if (ok) toast(ok);
      onChanged();
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally {
      setBusy(false);
    }
  }

  if (timer && timer.mode === "student") {
    const mins = Math.round((timer.durationMs ?? 0) / 60000);
    return (
      <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-violet-900">⏱ Student-started time limit</span>
          <span className="font-mono text-2xl font-extrabold tabular-nums text-violet-900">{mins} min</span>
        </div>
        <p className="mt-2 text-xs text-violet-900">
          Each student has {mins} minutes from when they press <b>Start my timer</b>.{" "}
          {timer.enforce ? (timer.allowSubmitAfter ? "Writing opens when they start. Editing locks at zero, but submitting stays open." : "Writing opens when they start. Editing and submitting lock at zero (test conditions).") : "Countdown only. Students can keep working after zero."}
        </p>
        <p className="mt-1 text-xs font-semibold text-violet-900">{timer.startedCount ?? 0} started · {timer.expiredCount ?? 0} out of time</p>
        <p className="mt-1 text-xs text-violet-900">Need to reopen one student? In <b>Group progress</b>, open that student’s <b>Individual</b> list and press <b>Allow to submit</b>.</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => call("POST", `${base}/extend`, { minutes: 5 }, "Added 5 minutes for every student")}>+5 min</button>
          <button className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => call("POST", `${base}/extend`, { minutes: 10 }, "Added 10 minutes for every student")}>+10 min</button>
          <button className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => call("PUT", `${base}/enforce`, { enforce: !timer.enforce }, timer.enforce ? "Students can keep working after zero" : "Work will lock when each student's time is up")}>
            {timer.enforce ? "Don’t lock at zero" : "Lock at zero"}
          </button>
          <button className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => call("PUT", `${base}/enforce`, { enforce: timer.enforce, allowSubmitAfter: !timer.allowSubmitAfter }, timer.allowSubmitAfter ? "Submitting closes at zero" : "Students can submit after zero")}>
            {timer.allowSubmitAfter ? "Don’t allow submit after zero" : "Allow submit after zero"}
          </button>
          <button className="btn-ghost btn-sm text-rose-700" disabled={busy || disabled} onClick={() => { if (confirm("Remove this timer? Students' start times are cleared.")) call("DELETE", base, undefined, "Timer removed"); }}>Stop timer</button>
        </div>
      </div>
    );
  }

  if (timer) {
    const v = timerView(timer, now);
    const c = TONE[v.tone];
    return (
      <div className={`mt-3 rounded-xl border p-3 ${c.box}`}>
        <div className="flex items-center justify-between gap-2">
          <span className={`text-xs font-bold uppercase tracking-wide ${c.text}`}>⏱ Time limit</span>
          <span className={`font-mono text-2xl font-extrabold tabular-nums ${c.text}`}>{v.expired ? "00:00" : v.text}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/70"><div className={`h-full ${c.bar}`} style={{ width: `${Math.round((1 - v.used) * 100)}%` }} /></div>
        <p className={`mt-2 text-xs ${c.text}`}>{timer.enforce ? (timer.allowSubmitAfter ? "Editing closes at zero; submitting stays open." : "Editing and submitting close at zero (test conditions).") : "Countdown only. Students can keep working after zero."}{v.expired ? " Time is up." : ""}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => call("POST", `${base}/extend`, { minutes: 5 }, "Added 5 minutes")}>+5 min</button>
          <button className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => call("POST", `${base}/extend`, { minutes: 10 }, "Added 10 minutes")}>+10 min</button>
          <button className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => call("PUT", `${base}/enforce`, { enforce: !timer.enforce }, timer.enforce ? "Students can keep working after zero" : "Part will close at zero")}>
            {timer.enforce ? "Don’t close at zero" : "Close at zero"}
          </button>
          <button className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => call("PUT", `${base}/enforce`, { enforce: timer.enforce, allowSubmitAfter: !timer.allowSubmitAfter }, timer.allowSubmitAfter ? "Submitting closes at zero" : "Students can submit after zero")}>
            {timer.allowSubmitAfter ? "Don’t allow submit after zero" : "Allow submit after zero"}
          </button>
          <button className="btn-ghost btn-sm text-rose-700" disabled={busy || disabled} onClick={() => call("DELETE", base, undefined, "Timer removed")}>Stop timer</button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3 border-t border-slate-200 pt-3">
      <div className="text-xs font-bold uppercase tracking-wide text-slate-500">⏱ Time limit (optional)</div>
      <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-semibold" role="radiogroup" aria-label="Who starts the timer">
        {([["class", "I start it now"], ["student", "Students start it"]] as const).map(([m, label]) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={`rounded-md px-2 py-1.5 ${mode === m ? "bg-blue-700 text-white" : "text-slate-700 hover:bg-white"}`}
            onClick={() => { setMode(m); if (m === "student") setEnforce(true); }}>{label}</button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-slate-600">{mode === "class" ? "One countdown for the whole class, starting as soon as you press Start." : "You set the limit. Each student presses Start on their own screen and gets the full time from that moment."}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {PRESETS.map((m) => (
          <button key={m} type="button" aria-pressed={minutes === m} className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${minutes === m ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-blue-50"}`} onClick={() => setMinutes(m)}>{m} min</button>
        ))}
        <label className="flex items-center gap-1 text-xs text-slate-600">
          <span className="sr-only">Minutes</span>
          <input type="number" min={1} max={600} className="input !w-16 !px-2 !py-1" value={minutes} onChange={(e) => setMinutes(Math.max(1, Math.min(600, Number(e.target.value) || 1)))} /> min
        </label>
      </div>
      <label className="mt-2 flex items-start gap-2 text-xs text-slate-700">
        <input type="checkbox" className="mt-0.5 accent-blue-700" checked={enforce} onChange={(e) => setEnforce(e.target.checked)} />
        <span>{mode === "student" ? "Lock editing when each student’s time is up. Students can’t write until they press Start." : "Close editing when time is up. Leave this off for a countdown students can see but that does not stop them."}</span>
      </label>
      {enforce && (
        <label className="mt-2 flex items-start gap-2 text-xs text-slate-700">
          <input type="checkbox" className="mt-0.5 accent-blue-700" checked={allowSubmitAfter} onChange={(e) => setAllowSubmitAfter(e.target.checked)} />
          <span>Allow students to submit after time is up. Leave this off for a test, so submitting closes at zero.</span>
        </label>
      )}
      <button className="btn-accent btn-sm mt-2" disabled={busy || disabled} onClick={() => call("PUT", base, { minutes, enforce, mode, allowSubmitAfter }, mode === "class" ? `Timer started: ${minutes} minutes` : `Time limit set: ${minutes} minutes per student`)}>
        {mode === "class" ? `Start ${minutes}-minute timer` : `Set ${minutes}-minute limit for students`}
      </button>
    </div>
  );
}
