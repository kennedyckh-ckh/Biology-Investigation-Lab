"use client";
import { useState } from "react";
import { api, usePoll, ApiError } from "@/lib/client/api";
import { EntryBody, TagBadge, Spinner, ErrorBox, Empty, useToast } from "@/components/ui";
import { PEER_REACTIONS, type PeerReaction } from "@/lib/constants";
import { ReactionIcon } from "@/components/reaction-icon";
import { rankSharedResponses, type ReactionOrder } from "@/lib/reaction-ranking";
import type { SessionDetail, TEntry } from "./types";

interface SharesResp {
  anonymised: boolean;
  shares: {
    shareId: number;
    seq: number;
    entry: TEntry;
    groupName: string;
    publicLabel: string;
    reactions: { like: number; heart: number };
    critiques: { id: number; promptLabel: string; body: string; hidden: boolean; author: string }[];
  }[];
}

const orders: { value: ReactionOrder; label: string }[] = [
  { value: "shared", label: "Shared order" },
  { value: "stars", label: "Most stars" },
  { value: "hearts", label: "Most hearts" },
  { value: "total", label: "Total reactions" },
];

export function Sharing({ session, onSaved }: { session: SessionDetail; onSaved: () => void }) {
  const toast = useToast();
  const { data, error, loading, refresh } = usePoll<SharesResp>(`/teacher/sessions/${session.id}/shares`, 6000);
  const archived = session.status === "archived";
  const [chosen,setChosen] = useState<PeerReaction[]>(session.enabledReactions ?? ["like","heart"]);
  const [groupOn,setGroupOn] = useState(session.groupSubmissionEnabled !== false);
  async function saveOptions() { try { await api("PATCH", `/teacher/sessions/${session.id}`, { enabledReactions: chosen, groupSubmissionEnabled: groupOn }); toast("Peer reactions and submission settings saved"); onSaved(); refresh(); } catch(e) { toast((e as ApiError).message,"err"); } }
  const [order, setOrder] = useState<ReactionOrder>("shared");
  const ranked = rankSharedResponses(data?.shares ?? [], order);

  async function setAnon(v: boolean) {
    try {
      await api("PATCH", `/teacher/sessions/${session.id}`, { anonymiseSharing: v });
      toast(v ? "Responses are now anonymous to the class" : "Responses now show group names");
      onSaved();
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }
  async function unshare(id: number) {
    try {
      await api("DELETE", `/teacher/sessions/${session.id}/shares/${id}`);
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }
  async function hide(id: number, hidden: boolean) {
    try {
      await api("POST", `/teacher/sessions/${session.id}/critiques/${id}/hide`, { hidden });
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }

  return (
    <div className="space-y-6">
      <section className="card space-y-3">
        <h3 className="font-bold text-blue-950">Peer reactions and submissions</h3>
        <p className="text-sm text-slate-600">Select the reactions students can use on shared responses. Selecting a reaction again removes it.</p>
        <div className="flex flex-wrap gap-3">{PEER_REACTIONS.map(r=><label key={r.key} className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 text-sm"><input type="checkbox" checked={chosen.includes(r.key)} disabled={archived} onChange={ev=>setChosen(cur=>ev.target.checked?[...cur,r.key]:cur.filter(x=>x!==r.key))}/>{r.emoji} {r.label}</label>)}</div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={groupOn} disabled={archived} onChange={ev=>setGroupOn(ev.target.checked)}/>Allow group submissions (individual submission is always available)</label>
        <button className="btn-primary" disabled={archived} onClick={saveOptions}>Save reaction and submission settings</button>
      </section>
      <section className="card flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-xl">
          <h3 className="text-lg font-bold">Anonymised class sharing</h3>
          <p className="mt-1 text-sm text-slate-600">When on, students and the projector see “Sample Response #1, #2…” instead of group names, so the class critiques the science rather than the people. Individual student names are never shown to the class either way.</p>
        </div>
        <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold">
          <span>Show group names</span>
          <button role="switch" aria-checked={session.anonymiseSharing} disabled={archived} onClick={() => setAnon(!session.anonymiseSharing)} className={`relative h-7 w-12 rounded-full transition ${session.anonymiseSharing ? "bg-violet-600" : "bg-slate-300"}`}>
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition ${session.anonymiseSharing ? "left-[22px]" : "left-0.5"}`} />
          </button>
          <span className={session.anonymiseSharing ? "text-violet-700" : "text-slate-400"}>Anonymous</span>
        </label>
      </section>

      {loading && !data && <Spinner />}
      {error && !data && <ErrorBox message={error.message} onRetry={refresh} />}
      {error && data && <ErrorBox message="Reaction counts could not refresh. Showing the last update." onRetry={refresh} />}
      {data && data.shares.length === 0 && <Empty>Nothing is shared yet. Open the Contributions tab and choose entries to share.</Empty>}
      {ranked.length > 0 && (
        <section className="card space-y-3 border-blue-200 bg-blue-50/80" aria-labelledby="shared-ranking">
          <div>
            <h3 id="shared-ranking" className="text-lg font-semibold text-blue-950">Rank shared responses</h3>
            <p className="mt-1 text-sm text-slate-600">Ranking changes only this teacher view. Responses with the same count share a rank.</p>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Rank shared responses">
            {orders.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={order === value} className={`${order === value ? "btn-primary" : "btn-ghost"} btn-sm min-h-9`} onClick={() => setOrder(value)}>
                {value === "stars" && <ReactionIcon reaction="like" className="h-4 w-4" />}
                {value === "hearts" && <ReactionIcon reaction="heart" className="h-4 w-4" />}
                {label}
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {ranked.map(({ item: s, rank }) => (
          <article key={s.shareId} className="card min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs uppercase tracking-wide text-slate-500">The class sees</div>
                <div className="flex flex-wrap items-center gap-2 font-bold text-blue-950">
                  {rank !== null && <span className="badge bg-blue-100 font-semibold text-blue-900">Rank {rank}</span>}
                  <span className="break-words">{s.publicLabel}</span>
                </div>
                <div className="text-xs text-slate-500">
                  (Only you can see: {s.groupName} · {s.entry.author.name} {s.entry.author.class}/{s.entry.author.classNo})
                </div>
              </div>
              <div className="flex items-center gap-2">
                <TagBadge tag={s.entry.tag} />
                {!archived && (
                  <button className="btn-ghost btn-sm" onClick={() => unshare(s.shareId)}>
                    Unshare
                  </button>
                )}
              </div>
            </div>
            <EntryBody body={s.entry.body} hasImage={s.entry.hasImage} entryId={s.entry.id} table={s.entry.table} />
            <div className="flex flex-wrap gap-2 text-xs font-medium tabular-nums">
              <span className="badge gap-1.5 bg-amber-50 text-amber-900"><ReactionIcon reaction="like" className="h-4 w-4" /> Stars: {s.reactions.like}</span>
              <span className="badge gap-1.5 bg-rose-50 text-rose-900"><ReactionIcon reaction="heart" className="h-4 w-4" /> Hearts: {s.reactions.heart}</span>
              {order === "total" && <span className="badge bg-blue-100 text-blue-900">Total: {s.reactions.like + s.reactions.heart}</span>}
            </div>
            {s.critiques.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Peer critiques ({s.critiques.length})</div>
                <ul className="space-y-2">
                  {s.critiques.map((c) => (
                    <li key={c.id} className={`rounded-lg p-3 text-sm ${c.hidden ? "bg-slate-100 text-slate-400 line-through" : "bg-slate-50"}`}>
                      <div className="mb-0.5 flex items-center justify-between text-xs">
                        <span>
                          <b>{c.promptLabel}</b> · {c.author}
                        </span>
                        <button className="font-semibold text-blue-700 hover:underline" onClick={() => hide(c.id, !c.hidden)}>
                          {c.hidden ? "Show again" : "Hide from class"}
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{c.body}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
