"use client";
import { TONE, timerView, type TimerState } from "@/lib/client/clock";

/** The countdown a student sees on a part when the teacher has set a time limit. */
export function TimerBanner({ timer, now }: { timer: TimerState; now: number }) {
  if (timer.unlocked) return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3" role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900"><span aria-hidden="true">⏱</span>Your teacher reopened this part</div>
        <span className="badge bg-emerald-100 text-emerald-800">Extra time</span>
      </div>
      <p className="mt-2 text-xs text-emerald-900">Your timer had finished, but you can now edit your work and submit it. Your saved work is unchanged.</p>
    </div>
  );
  const v = timerView(timer, now);
  const c = TONE[v.tone];
  return (
    <div className={`rounded-xl border p-3 ${c.box}`} role="timer" aria-live="off">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`flex items-center gap-2 text-sm font-semibold ${c.text}`}>
          <span aria-hidden="true">⏱</span>
          {v.expired ? "Time is up" : "Time left"}
        </div>
        <div className={`font-mono text-2xl font-extrabold tabular-nums ${c.text}`} aria-label={v.expired ? "Time is up" : `${v.text} left`}>
          {v.expired ? "00:00" : v.text}
        </div>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/70" aria-hidden="true">
        <div className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${c.bar}`} style={{ width: `${Math.round((1 - v.used) * 100)}%` }} />
      </div>
      <p className={`mt-2 text-xs ${c.text}`}>
        {v.expired
          ? timer.enforce
            ? (timer.allowSubmitAfter ? "Editing is closed, but you can still submit your saved work." : "Editing and submitting are closed for this timed part. Ask your teacher if you need to hand it in.")
            : "The suggested time has passed. Please finish and submit your work."
          : timer.enforce
            ? (timer.allowSubmitAfter ? "Editing closes at zero; submitting stays open." : "Editing and submitting close at zero for this timed part.")
            : "Aim to submit before the timer reaches zero."}
      </p>
    </div>
  );
}
