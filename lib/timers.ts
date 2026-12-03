import { get, num, now } from "./db";
import { forbidden } from "./router";

export interface TimerInfo {
  startedAt: number;
  endsAt: number;
  /** true: editing and submitting close when time is up. false: a visible countdown only. */
  enforce: boolean;
  expired: boolean;
}

/** The optional countdown for a part, or null when the teacher has not set one. */
export function timerFor(sessionId: number, part: number): TimerInfo | null {
  const r = get("SELECT started_at,ends_at,enforce FROM part_timers WHERE session_id=? AND part=?", sessionId, part);
  if (!r) return null;
  const endsAt = num(r.ends_at);
  return { startedAt: num(r.started_at), endsAt, enforce: !!num(r.enforce), expired: now() >= endsAt };
}

/**
 * Students are stopped only when the teacher chose "close when time is up".
 * `graceMs` lets a save that was already on its way when the timer hit zero still arrive, so the last words are not lost.
 */
export function assertTimeLeft(sessionId: number, part: number, graceMs = 0) {
  const t = timerFor(sessionId, part);
  if (t && t.enforce && now() >= t.endsAt + graceMs) {
    throw forbidden("Time is up for this part. Your saved work is kept. Ask your teacher if you need more time.", "time_up");
  }
}
