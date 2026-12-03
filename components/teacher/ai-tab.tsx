"use client";
import { useState } from "react";
import { api, usePoll, ApiError } from "@/lib/client/api";
import { Spinner, ErrorBox, Empty, Field, useToast, TagBadge } from "@/components/ui";
import { AiView, type AiContent } from "@/components/ai-view";
import { PART_TITLES } from "@/lib/constants";
import { plainText } from "@/lib/text";
import type { SessionDetail, TEntry } from "./types";

interface Output {
  id: number;
  kind: "group_summary" | "cross_group" | "discussion_points";
  part: number;
  groupName: string | null;
  groupNames?: string[] | null;
  provider: string;
  status: "draft" | "edited" | "published" | "revealed";
  content: AiContent;
  citedIds: number[];
  createdAt: number;
}

const KIND_LABEL: Record<Output["kind"], string> = {
  group_summary: "Group summary",
  cross_group: "Cross-group comparison",
  discussion_points: "Discussion points",
};
const STATUS_STYLE: Record<Output["status"], string> = {
  draft: "bg-slate-100 text-slate-700",
  edited: "bg-amber-100 text-amber-800",
  published: "bg-emerald-100 text-emerald-800",
  revealed: "bg-violet-100 text-violet-800",
};
const STATUS_TEXT: Record<Output["status"], string> = {
  draft: "Draft – only you can see this",
  edited: "Edited draft – only you can see this",
  published: "Published to class",
  revealed: "Revealed to class",
};

interface UsageResp { mode: "mock" | "live" | "unconfigured"; daily: { used: number; limit: number } }

export function AiTab({ session }: { session: SessionDetail }) {
  const toast = useToast();
  const outs = usePoll<{ outputs: Output[] }>(`/teacher/sessions/${session.id}/ai`, 0);
  const ents = usePoll<{ entries: TEntry[] }>(`/teacher/sessions/${session.id}/entries`, 20000);
  const usage = usePoll<UsageResp>("/teacher/api-usage", 0);
  const [part, setPart] = useState(1);
  // Which groups to analyse. Starts with every group so one click covers the whole class.
  const [picked, setPicked] = useState<Set<number>>(() => new Set(session.groups.map((g) => g.id)));
  const [criteria, setCriteria] = useState(session.aiCriteria);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const archived = session.status === "archived";
  const entryMap = new Map((ents.data?.entries ?? []).map((e) => [e.id, e]));
  const counts = new Map<number, number>();
  for (const e of ents.data?.entries ?? []) if (e.part === part) counts.set(e.groupId, (counts.get(e.groupId) ?? 0) + 1);
  const chosen = session.groups.filter((g) => picked.has(g.id));
  const chosenWithWork = chosen.filter((g) => (counts.get(g.id) ?? 0) > 0);
  const allPicked = chosen.length === session.groups.length;
  const live = usage.data?.mode === "live";

  const toggle = (id: number) => setPicked((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  type Job = { kind: Output["kind"]; groupId?: number; label: string };
  /** Runs jobs one after another. A job that fails does not stop the rest. */
  async function run(label: string, jobs: Job[]) {
    setBusy(label);
    setProgress({ done: 0, total: jobs.length });
    const failed: string[] = [];
    let made = 0;
    for (const [i, job] of jobs.entries()) {
      try {
        await api("POST", `/teacher/sessions/${session.id}/ai/generate`, {
          kind: job.kind, part, criteria,
          ...(job.kind === "group_summary" ? { groupId: job.groupId } : { groupIds: chosen.map((g) => g.id) }),
        });
        made++;
      } catch (e) {
        failed.push(`${job.label}: ${(e as ApiError).message}`);
      }
      setProgress({ done: i + 1, total: jobs.length });
    }
    setBusy(null);
    setProgress(null);
    outs.refresh();
    if (made) toast(`${made} ${made === 1 ? "draft" : "drafts"} created. Review before sharing.${failed.length ? ` ${failed.length} could not be made.` : ""}`);
    if (failed.length) toast(failed[0], "err");
  }

  const cross: Job = { kind: "cross_group", label: "Group comparison" };
  const questions: Job = { kind: "discussion_points", label: "Discussion questions" };
  const summaries: Job[] = chosenWithWork.map((g) => ({ kind: "group_summary", groupId: g.id, label: `Summary of ${g.name}` }));
  const everything = [cross, questions, ...summaries];
  const noneChosen = chosen.length === 0;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        <b>{live ? "AI analysis" : "Mock analyser in use."}</b>{" "}
        {live
          ? "Drafts come from the configured language model."
          : "Drafts come from a built-in rule-based analyser, not a language model, so you can test the whole review-and-publish workflow."}{" "}
        Every point cites its source entries (E-numbers), disagreements are kept, student names are replaced with neutral labels, and nothing reaches students until you publish or reveal it. Short or sparse entries are still analysed: they are flagged as prompts to expand, never skipped.
      </div>

      <section className="card space-y-4">
        <h3 className="text-lg font-bold">Create an AI draft</h3>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Stage to analyse">
            <select className="input" value={part} onChange={(e) => setPart(Number(e.target.value))}>
              {[1, 2, 3].map((p) => (
                <option key={p} value={p}>
                  {PART_TITLES[p]}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <fieldset>
          <legend className="label">Groups to analyse ({chosen.length} of {session.groups.length} selected)</legend>
          <div className="mb-2 flex flex-wrap gap-2">
            <button type="button" className="btn-accent btn-sm" disabled={allPicked} onClick={() => setPicked(new Set(session.groups.map((g) => g.id)))}>
              {allPicked ? "✓ All groups selected" : "Select all groups"}
            </button>
            <button type="button" className="btn-ghost btn-sm" disabled={noneChosen} onClick={() => setPicked(new Set())}>
              Clear
            </button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setPicked(new Set(session.groups.filter((g) => (counts.get(g.id) ?? 0) > 0).map((g) => g.id)))}>
              Only groups with entries
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {session.groups.map((g) => {
              const n = counts.get(g.id) ?? 0;
              const on = picked.has(g.id);
              return (
                <label key={g.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm transition ${on ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white hover:border-blue-300"}`}>
                  <input type="checkbox" className="h-4 w-4 accent-blue-700" checked={on} onChange={() => toggle(g.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{g.name}</span>
                    <span className={`text-xs ${n ? "text-slate-500" : "text-amber-700"}`}>{n ? `${n} ${n === 1 ? "entry" : "entries"} in this stage` : "No entries yet in this stage"}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500">A selected group with no entries yet is named in the draft and skipped. The analysis carries on with the rest.</p>
        </fieldset>

        <Field label="Your criteria for the analysis" hint="Always prioritised: divergent findings, uncontrolled variables, evidence-to-claim gaps, misconceptions. Student text is treated strictly as data.">
          <textarea className="input min-h-[70px]" value={criteria} onChange={(e) => setCriteria(e.target.value)} maxLength={2000} />
        </Field>

        <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-primary" disabled={archived || !!busy || noneChosen} onClick={() => run("all", everything)}>
              {busy === "all" ? "Working…" : `✨ Generate all results (${everything.length})`}
            </button>
            <span className="text-xs text-slate-600">One click: a comparison, discussion questions and a summary for each selected group{chosenWithWork.length < chosen.length ? " that has entries" : ""}.</span>
          </div>
          {live && <p className="mt-2 text-xs text-amber-800">This sends {everything.length} requests to the AI provider{usage.data ? ` (${usage.data.daily.used} of ${usage.data.daily.limit} used today)` : ""}. Use the buttons below to run just one.</p>}
        </div>

        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={archived || !!busy || noneChosen} onClick={() => run("cross_group", [cross])}>
            {busy === "cross_group" ? "Working…" : chosen.length === 1 ? "Analyse selected group" : `Compare ${allPicked ? "all" : chosen.length} groups`}
          </button>
          <button className="btn-primary" disabled={archived || !!busy || chosenWithWork.length === 0} onClick={() => run("group_summary", summaries)}>
            {busy === "group_summary" ? "Working…" : `Summarise ${chosenWithWork.length === 1 ? "selected group" : `each of ${chosenWithWork.length} groups`}`}
          </button>
          <button className="btn-accent" disabled={archived || !!busy || noneChosen} onClick={() => run("discussion_points", [questions])}>
            {busy === "discussion_points" ? "Working…" : "Suggest discussion questions"}
          </button>
        </div>
        {progress && (
          <div role="status" aria-live="polite" className="text-sm text-slate-700">
            <div className="mb-1">Created {progress.done} of {progress.total}…</div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-600 transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
          </div>
        )}
      </section>

      {outs.loading && !outs.data && <Spinner />}
      {outs.error && !outs.data && <ErrorBox message={outs.error.message} onRetry={outs.refresh} />}
      {outs.data && outs.data.outputs.length === 0 && <Empty>No drafts yet. Create one above.</Empty>}
      <div className="space-y-5">
        {outs.data?.outputs.map((o) => (
          <OutputCard key={o.id} o={o} sessionId={session.id} entryMap={entryMap} archived={archived} onChanged={outs.refresh} />
        ))}
      </div>
    </div>
  );
}

function OutputCard({ o, sessionId, entryMap, archived, onChanged }: { o: Output; sessionId: number; entryMap: Map<number, TEntry>; archived: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AiContent>(o.content);
  const [reviewed, setReviewed] = useState(false);
  const [showSrc, setShowSrc] = useState(false);
  const live = o.status === "published" || o.status === "revealed";
  const isQ = o.kind === "discussion_points";

  async function call(method: string, path: string, body?: unknown, ok?: string) {
    try {
      await api(method, `/teacher/sessions/${sessionId}/ai/${o.id}${path}`, body);
      if (ok) toast(ok);
      setEditing(false);
      setReviewed(false);
      onChanged();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }

  return (
    <article className={`card space-y-4 ${live ? "border-emerald-300" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-bold">{KIND_LABEL[o.kind]}</span>
          {o.groupName && <span className="text-slate-500">· {o.groupName}</span>}
          {o.groupNames && <span className="text-slate-500">· {o.groupNames.join(", ")}</span>}
          <span className="text-slate-500">· Part {o.part}</span>
          <span className={`badge ${STATUS_STYLE[o.status]}`}>{STATUS_TEXT[o.status]}</span>
        </div>
        <span className="text-xs text-slate-400">{o.provider}</span>
      </div>

      {editing ? (
        <ContentEditor content={draft} onChange={setDraft} />
      ) : (
        <AiView content={o.content} />
      )}

      <div>
        <button className="text-xs font-semibold text-blue-700 hover:underline" onClick={() => setShowSrc((v) => !v)}>
          {showSrc ? "Hide" : "Show"} the {o.citedIds.length} source entries cited
        </button>
        {showSrc && (
          <ul className="mt-2 space-y-1.5">
            {o.citedIds.map((id) => {
              const e = entryMap.get(id);
              return (
                <li key={id} className="flex gap-2 rounded-lg bg-slate-50 p-2 text-xs">
                  <span className="font-mono font-bold text-slate-600">E{id}</span>
                  {e ? (
                    <span className="flex-1">
                      <TagBadge tag={e.tag} /> <b>{e.author.name}</b> ({e.groupName}): {plainText(e.body).slice(0, 160)}
                    </span>
                  ) : (
                    <span className="italic text-slate-400">(entry removed)</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {!archived && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          {editing ? (
            <>
              <button className="btn-primary btn-sm" onClick={() => call("PATCH", "", { content: draft }, "Edits saved")}>
                Save edits
              </button>
              <button className="btn-ghost btn-sm" onClick={() => { setEditing(false); setDraft(o.content); }}>
                Cancel
              </button>
            </>
          ) : live ? (
            <button className="btn-ghost btn-sm" onClick={() => call("POST", "/unpublish", {}, "Hidden from students again")}>
              Take back from class
            </button>
          ) : (
            <>
              <button className="btn-ghost btn-sm" onClick={() => { setDraft(o.content); setEditing(true); }}>
                ✎ Edit draft
              </button>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                I have read this{isQ ? "" : " and checked it quotes nothing I don’t want the class to see"}
              </label>
              {isQ ? (
                <button className="btn-accent btn-sm" disabled={!reviewed} onClick={() => call("POST", "/reveal", { reviewed }, "Discussion questions revealed to the class")}>
                  💡 Reveal discussion questions
                </button>
              ) : (
                <button className="btn-primary btn-sm" disabled={!reviewed} onClick={() => call("POST", "/publish", { reviewed }, "Summary published to the class")}>
                  Publish summary
                </button>
              )}
              <button className="btn-ghost btn-sm text-rose-700" onClick={() => confirm("Delete this draft?") && call("DELETE", "", undefined, "Draft deleted")}>
                Delete
              </button>
            </>
          )}
        </div>
      )}
    </article>
  );
}

function ContentEditor({ content, onChange }: { content: AiContent; onChange: (c: AiContent) => void }) {
  const setItem = (si: number, ii: number, text: string) => onChange({ ...content, sections: content.sections.map((s, a) => (a !== si ? s : { ...s, items: s.items.map((it, b) => (b === ii ? { ...it, text } : it)) })) });
  const delItem = (si: number, ii: number) =>
    onChange({
      ...content,
      sections: content.sections.map((s, a) => (a !== si ? s : { ...s, items: s.items.filter((_, b) => b !== ii) })).filter((s) => s.items.length > 0),
    });
  return (
    <div className="space-y-4 rounded-xl bg-blue-50/50 p-4">
      <Field label="Title">
        <input className="input" value={content.title} onChange={(e) => onChange({ ...content, title: e.target.value })} />
      </Field>
      {content.sections.map((s, si) => (
        <div key={si}>
          <input className="input mb-2 font-semibold" value={s.heading} onChange={(e) => onChange({ ...content, sections: content.sections.map((x, a) => (a === si ? { ...x, heading: e.target.value } : x)) })} aria-label="Section heading" />
          <ul className="space-y-2">
            {s.items.map((it, ii) => (
              <li key={ii} className="flex gap-2">
                <div className="flex-1">
                  <textarea className="input min-h-[60px]" value={it.text} onChange={(e) => setItem(si, ii, e.target.value)} />
                  <div className="mt-1 text-xs text-slate-500">Sources (kept): {it.cites.map((c) => `E${c}`).join(", ")}</div>
                </div>
                <button className="btn-ghost btn-sm self-start text-rose-700" onClick={() => delItem(si, ii)} aria-label="Remove item">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="text-xs text-slate-500">Every point must keep at least one source entry. Questions must still end with a question mark.</p>
    </div>
  );
}
