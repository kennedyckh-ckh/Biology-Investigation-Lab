"use client";
import { useEffect, useState } from "react";

export interface TimerState {
  mode?: "class" | "student";
  durationMs?: number;
  notStarted?: boolean;
  startedCount?: number;
  expiredCount?: number;
  /** Student-started timer reopened by the teacher for this student. */
  unlocked?: boolean;
  startedAt: number;
  endsAt: number;
  enforce: boolean;
  /** Teacher choice: allow submitting after an enforced timer reaches zero. */
  allowSubmitAfter?: boolean;
  expired?: boolean;
}

/** Server time, ticking every second. `offset` is serverTime minus the browser's clock when it was received. */
export function useServerNow(offset: number, everyMs = 1000) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    const t = setInterval(() => setNow(Date.now() + offset), everyMs);
    return () => clearInterval(t);
  }, [offset, everyMs]);
  return now;
}

export function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Time left, how much of the time is used, and a tone for colouring it. */
export function timerView(timer: TimerState, now: number) {
  const left = timer.endsAt - now;
  const total = Math.max(1, timer.endsAt - timer.startedAt);
  const used = Math.min(1, Math.max(0, 1 - left / total));
  const tone: "ok" | "warn" | "danger" | "done" = left <= 0 ? "done" : left <= 60_000 ? "danger" : left <= 5 * 60_000 ? "warn" : "ok";
  return { left, used, tone, expired: left <= 0, text: left <= 0 ? "Time is up" : formatClock(left) };
}

export const TONE: Record<"ok" | "warn" | "danger" | "done", { box: string; bar: string; text: string }> = {
  ok: { box: "border-blue-200 bg-blue-50", bar: "bg-blue-600", text: "text-blue-900" },
  warn: { box: "border-amber-300 bg-amber-50", bar: "bg-amber-500", text: "text-amber-900" },
  danger: { box: "border-rose-300 bg-rose-50", bar: "bg-rose-600", text: "text-rose-900" },
  done: { box: "border-slate-300 bg-slate-100", bar: "bg-slate-500", text: "text-slate-800" },
};
