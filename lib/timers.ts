import { get, num, now } from "./db";
import { forbidden } from "./router";

export type TimerMode = "class" | "student";

export interface TimerInfo {
  /** "class": the teacher started one countdown for everyone. "student": each student starts their own countdown. */
  mode: TimerMode;
  /** Time allowed. For student-started timers this is what each student gets from the moment they press Start. */
  durationMs: number;
  startedAt: number;
  endsAt: number;
  /** true: editing closes when time is up. false: a visible countdown only. */
  enforce: boolean;
  /** Teacher choice: allow submissions after an enforced timer reaches zero (off by default, for tests). */
  allowSubmitAfter: boolean;
  expired: boolean;
  /** Student-started timers only: this student has not pressed Start yet (startedAt and endsAt are 0). */
  notStarted?: boolean;
  /** Teacher view of a student-started timer: how many students have started, and how many have run out of time. */
  startedCount?: number;
  expiredCount?: number;
  /** Student-started timer only: the teacher reopened this student's part after time ran out. */
  unlocked?: boolean;
}

function timerRow(sessionId: number, part: number) {
  return get("SELECT started_at,ends_at,enforce,mode,duration_ms,allow_submit_after FROM part_timers WHERE session_id=? AND part=?", sessionId, part);
}

/**
 * The optional countdown for a part, or null when the teacher has not set one.
 * Pass `studentId` to get that student's own countdown when the timer is student-started.
 * Without it, a student-started timer is described for the teacher (duration plus counts).
 */
export function timerFor(sessionId: number, part: number, studentId?: number): TimerInfo | null {
  const r = timerRow(sessionId, part);
  if (!r) return null;
  const enforce = !!num(r.enforce);
  const allowSubmitAfter = !!num(r.allow_submit_after ?? 0);
  const mode: TimerMode = r.mode === "student" ? "student" : "class";
  if (mode === "class") {
    const startedAt = num(r.started_at);
    const endsAt = num(r.ends_at);
    return { mode, durationMs: endsAt - startedAt, startedAt, endsAt, enforce, allowSubmitAfter, expired: now() >= endsAt };
  }
  const durationMs = num(r.duration_ms);
  if (studentId !== undefined) {
    const s = get("SELECT started_at,unlocked_at FROM student_timers WHERE student_id=? AND part=? AND session_id=?", studentId, part, sessionId);
    if (!s) return { mode, durationMs, startedAt: 0, endsAt: 0, enforce, allowSubmitAfter, expired: false, notStarted: true, unlocked: false };
    const startedAt = num(s.started_at);
    const endsAt = startedAt + durationMs;
    const unlocked = s.unlocked_at != null;
    return { mode, durationMs, startedAt, endsAt, enforce, allowSubmitAfter, expired: now() >= endsAt, unlocked };
  }
  const counts = get(
    "SELECT COUNT(*) AS started, SUM(CASE WHEN started_at + ? <= ? AND unlocked_at IS NULL THEN 1 ELSE 0 END) AS expired FROM student_timers WHERE session_id=? AND part=?",
    durationMs, now(), sessionId, part
  );
  return {
    mode, durationMs, startedAt: num(r.started_at), endsAt: 0, enforce, allowSubmitAfter, expired: false,
    startedCount: num(counts?.started ?? 0), expiredCount: num(counts?.expired ?? 0),
  };
}

/** A whole-class countdown only (used where there is no single student, such as the projector). */
export function classTimerFor(sessionId: number, part: number): TimerInfo | null {
  const t = timerFor(sessionId, part);
  return t && t.mode === "class" ? t : null;
}

/**
 * Students are stopped only when the teacher chose "close when time is up".
 * `graceMs` lets a save that was already on its way when the timer hit zero still arrive, so the last words are not lost.
 * With a student-started, enforced timer the student must press Start before writing or submitting.
 */
export function assertTimeLeft(sessionId: number, part: number, graceMs = 0, studentId?: number) {
  const t = timerFor(sessionId, part, studentId);
  if (!t || !t.enforce) return;
  if (t.notStarted) throw forbidden("Start your timer for this part before you write or submit.", "timer_not_started");
  // A teacher can reopen one student's part after their time is up, without changing anyone else's countdown.
  if (t.unlocked) return;
  if (now() >= t.endsAt + graceMs) {
    throw forbidden("Time is up for this part. Your saved work is kept. Ask your teacher if you need more time.", "time_up");
  }
}


/** A student-started timer must be started before any submission, even though time-up no longer blocks it. */
export function assertTimerStarted(sessionId: number, part: number, studentId: number) {
  const t = timerFor(sessionId, part, studentId);
  if (t?.mode === "student" && t.notStarted) {
    throw forbidden("Start your timer for this part before you submit.", "timer_not_started");
  }
}


/**
 * Whether the student may hand work in. Time-up blocks submission unless the teacher allowed
 * "submit after zero" for this part's timer; a student-started timer must have been started.
 */
export function assertSubmissionAllowed(sessionId: number, part: number, studentId: number) {
  const t = timerFor(sessionId, part, studentId);
  if (!t) return;
  if (t.mode === "student" && t.notStarted) throw forbidden("Start your timer for this part before you submit.", "timer_not_started");
  if (t.enforce && !t.allowSubmitAfter && !t.unlocked && now() >= t.endsAt) {
    throw forbidden("Time is up and submissions are closed for this part. Ask your teacher if you need to hand it in.", "time_up");
  }
}
