"use client";
import { api } from "./api";

/** One thing the browser saw while a student wrote. The teacher reads these in the Writing activity tab. */
export interface ActivityEvent {
  kind: "paste" | "drop" | "cut" | "away" | "typing";
  entryId: number | null;
  chars?: number;
  ms?: number;
  text?: string;
  at: number;
}

export async function sendActivity(part: number, events: ActivityEvent[]) {
  if (!events.length) return;
  try {
    await api("POST", "/student/activity", { part, events });
  } catch {
    /* activity is best-effort: it must never get in the way of writing */
  }
}

/** Used when the page is closing, where an ordinary request may be cancelled. */
export function beaconActivity(part: number, events: ActivityEvent[]) {
  if (!events.length) return;
  try {
    navigator.sendBeacon("/api/student/activity", new Blob([JSON.stringify({ part, events })], { type: "application/json" }));
  } catch {
    /* ignore */
  }
}
