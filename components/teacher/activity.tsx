"use client";
import { useState } from "react";
import { api, usePoll, fmtTime, ApiError } from "@/lib/client/api";
import { Spinner, ErrorBox, Empty, Field, TagBadge } from "@/components/ui";
import { PART_TITLES } from "@/lib/constants";
import type { SessionDetail } from "./types";

interface Flag { level: "review" | "note"; text: string }
interface Paste { id: number; kind: "paste" | "drop"; at: number; chars: number; text: string; stillInEntry: boolean }
interface EntryRep { entryId: number; part: number; tag: string | null; text: string; chars: number; revisions: number; keystrokes: number; pastedChars: number; pastedShare: number; maxJump: number; pastes: Paste[]; flags: Flag[] }
interface StudentRep {
  studentId: number; name: string; class: string; classNo: string; group: string; level: "ok" | "note" | "review"; flags: Flag[];
  totals: { entries: number; chars: number; pasteEvents: number; pastedChars: number; largestPaste: number; keystrokes: number; awayCount: number; awaySeconds: number };
  entries: EntryRep[];
}
interface Resp { students: StudentRep[] }

const LEVEL = {
  review: { label: "Review suggested", chip: "bg-rose-100 text-rose-800", ring: "border-rose-300" },
  note: { label: "Worth a look", chip: "bg-amber-100 text-amber-800", ring: "border-amber-300" },
  ok: { label: "No flags", chip: "bg-emerald-100 text-emerald-800", ring: "border-slate-200" },
} as const;

/** Writing activity: what the browser saw while students wrote. Signals for a conversation, never proof. */
export function ActivityTab({ session }: { session: SessionDetail }) {
  const [part, setPart] = useState(0);
  const { data, error, loading, refresh } = usePoll<Resp>(`/teacher/sessions/${session.id}/integrity${part ? `?part=${part}` : ""}`, 15000);
  const [open, setOpen] = useState<number | null>(null);
  const [level, setLevel] = useState<"all" | "review" | "note">("all");
  const rows = (data?.students ?? []).filter((s) => (level === "all" ? true : s.level === level));
  const count = (l: StudentRep["level"]) => data?.students.filter((s) => s.level === l).length ?? 0;

  return (
    <div className="space-y-5">
      <section className="card space-y-2">
        <h3 className="text-lg font-bold">Writing activity</h3>
        <p className="text-sm text-slate-600">
          For each student this shows text <b>pasted or dropped</b> into an entry, how many characters were <b>typed</b>, how an entry <b>grew between saves</b>, and time spent <b>away from the page</b> while writing. Students are told this is recorded.
        </p>
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <b>What this can and cannot tell you.</b> The app sees what happens in the browser. It <b>cannot tell whether pasted text came from an AI tool</b>, a website, a book or the student’s own notes, and it cannot see what happens on another device or in another window beyond when the student left the page. Treat every flag as a reason to ask the student about their process, not as proof.
        </p>
      </section>

      <div className="flex flex-wrap items-end gap-4">
        <Field label="Stage">
          <select className="input" value={part} onChange={(e) => { setPart(Number(e.target.value)); setOpen(null); }}>
            <option value={0}>All stages</option>
            {[1, 2, 3].map((p) => <option key={p} value={p}>{PART_TITLES[p]}</option>)}
          </select>
        </Field>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter by result">
          {([["all", `Everyone (${data?.students.length ?? 0})`], ["review", `Review suggested (${count("review")})`], ["note", `Worth a look (${count("note")})`]] as [typeof level, string][]).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={level === k} onClick={() => setLevel(k)} className={`rounded-full px-3 py-1 text-sm font-semibold ${level === k ? "bg-blue-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-blue-50"}`}>{label}</button>
          ))}
        </div>
        <a className="btn-ghost btn-sm ml-auto" href={`/api/teacher/sessions/${session.id}/export-xlsx`} download>⬇ Excel with activity sheets</a>
      </div>

      {loading && !data && <Spinner />}
      {error && !data && <ErrorBox message={error.message} onRetry={refresh} />}
      {data && rows.length === 0 && <Empty>{data.students.length ? "No students match this filter." : "No students have joined yet."}</Empty>}

      <ul className="space-y-3">
        {rows.map((s) => {
          const L = LEVEL[s.level];
          const isOpen = open === s.studentId;
          return (
            <li key={s.studentId} className={`rounded-2xl border bg-white ${L.ring}`}>
              <button className="flex w-full flex-wrap items-center gap-3 p-4 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.studentId)}>
                <span className={`badge ${L.chip}`}>{L.label}</span>
                <span className="font-semibold">{s.name} <span className="font-normal text-slate-500">· {s.class}/{s.classNo} · {s.group}</span></span>
                <span className="ml-auto flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span>{s.totals.entries} {s.totals.entries === 1 ? "entry" : "entries"}</span>
                  <span>{s.totals.pasteEvents} {s.totals.pasteEvents === 1 ? "paste" : "pastes"} ({s.totals.pastedChars} chars)</span>
                  <span>{s.totals.keystrokes} typed</span>
                  <span>left page {s.totals.awayCount}×</span>
                </span>
                <span aria-hidden="true" className="text-slate-400">{isOpen ? "▲" : "▼"}</span>
              </button>
              {s.flags.length > 0 && (
                <ul className="space-y-1 px-4 pb-3 text-sm text-slate-700">
                  {s.flags.map((f, i) => <li key={i} className="flex gap-2"><span aria-hidden="true">{f.level === "review" ? "🔴" : "🟡"}</span>{f.text}</li>)}
                </ul>
              )}
              {isOpen && (
                <div className="space-y-4 border-t border-slate-100 p-4">
                  {s.entries.length === 0 && <p className="text-sm text-slate-500">No entries yet.</p>}
                  {s.entries.map((e) => <EntryDetail key={e.entryId} e={e} sessionId={session.id} />)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function EntryDetail({ e, sessionId }: { e: EntryRep; sessionId: number }) {
  const [revs, setRevs] = useState<{ id: number; savedAt: number; text: string }[] | null>(null);
  const [err, setErr] = useState("");
  async function load() {
    try {
      const r = await api<{ revisions: { id: number; savedAt: number; text: string }[] }>("GET", `/teacher/sessions/${sessionId}/entries/${e.entryId}/revisions`);
      setRevs(r.revisions);
    } catch (x) {
      setErr((x as ApiError).message);
    }
  }
  const share = Math.round(e.pastedShare * 100);
  return (
    <article className="rounded-xl border border-slate-200 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className="font-semibold">{PART_TITLES[e.part]}</span>
        <TagBadge tag={e.tag} />
        <span>{e.chars} characters</span>
        <span>· {e.keystrokes} typed</span>
        <span>· {e.pastedChars} pasted and kept ({share}%)</span>
        <span>· {e.revisions} saves</span>
      </div>
      <div className="mb-2 h-2 overflow-hidden rounded-full bg-slate-100" title={`${share}% of this entry matches text that was pasted`} aria-hidden="true">
        <div className="h-full bg-gradient-to-r from-violet-500 to-rose-500" style={{ width: `${share}%` }} />
      </div>
      <p className="line-clamp-4 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 text-sm text-slate-800">{e.text || "(no text)"}</p>
      {e.flags.map((f, i) => <p key={i} className="mt-2 text-sm text-slate-700">{f.level === "review" ? "🔴" : "🟡"} {f.text}</p>)}
      {e.pastes.length > 0 && (
        <div className="mt-3">
          <h5 className="text-xs font-bold uppercase tracking-wide text-slate-500">Text that was pasted or dropped in</h5>
          <ul className="mt-1 space-y-2">
            {e.pastes.map((p) => (
              <li key={p.id} className="rounded-lg border border-violet-200 bg-violet-50/60 p-2 text-sm">
                <div className="mb-1 flex flex-wrap gap-2 text-xs text-slate-600">
                  <span>{p.kind === "drop" ? "Dropped" : "Pasted"} {fmtTime(p.at)}</span>
                  <span>{p.chars} characters</span>
                  <span className={p.stillInEntry ? "font-semibold text-rose-700" : "text-slate-500"}>{p.stillInEntry ? "still in the entry" : "not found in the final text"}</span>
                </div>
                <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-slate-800">{p.text || "(text not recorded)"}{p.chars > p.text.length ? "…" : ""}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3">
        {revs === null ? (
          <button className="btn-ghost btn-sm" onClick={load}>Show how this entry grew ({e.revisions} saves)</button>
        ) : (
          <div>
            <h5 className="text-xs font-bold uppercase tracking-wide text-slate-500">Saved versions</h5>
            <ol className="mt-1 max-h-64 space-y-1 overflow-auto text-xs">
              {revs.map((r, i) => {
                const prev = i ? revs[i - 1].text.length : 0;
                const diff = r.text.length - prev;
                return (
                  <li key={r.id} className="rounded bg-slate-50 p-2">
                    <span className="font-mono text-slate-500">{new Date(r.savedAt).toLocaleTimeString()}</span>{" "}
                    <span className={diff >= 250 ? "font-bold text-rose-700" : "text-slate-700"}>{r.text.length} chars ({diff >= 0 ? "+" : ""}{diff})</span>
                    <span className="ml-2 text-slate-600">{r.text.slice(0, 120)}{r.text.length > 120 ? "…" : ""}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
        {err && <p className="mt-1 text-xs text-rose-700" role="alert">{err}</p>}
      </div>
    </article>
  );
}
