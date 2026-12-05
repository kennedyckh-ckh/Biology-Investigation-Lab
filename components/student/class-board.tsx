"use client";
import { useState } from "react";
import { api, usePoll, ApiError } from "@/lib/client/api";
import { EnlargeView, EntryBody, TagBadge, Spinner, ErrorBox, Empty, useToast, type TableData } from "@/components/ui";
import { AiView, type AiContent } from "@/components/ai-view";
import { ReactionIcon } from "@/components/reaction-icon";
import { partIcon, WorkspaceHeading, WorkspaceIcon } from "@/components/workspace-icon";
import type { PeerReaction } from "@/lib/constants";

interface ClassResp {
  closed?: boolean;
  anonymised: boolean;
  shares: {
    shareId: number;
    entryId: number;
    label: string;
    part: number;
    tag: string | null;
    body: string;
    hasImage: boolean;
    table: TableData | null;
    canReact: boolean;
    reactions: { like: number; heart: number; mine: PeerReaction | null };
    critiques: { id: number; promptLabel: string; body: string; mine: boolean; authorLabel: string }[];
  }[];
  ai: { id: number; kind: string; part: number; content: AiContent }[];
  prompts: { key: string; label: string }[];
  promptsByPart: Record<number, { key: string; label: string }[]>;
  answerShares?: AnswerShare[];
}

interface AnswerShare {
  shareId: number; part: number; partTitle: string; question: string; criterion: string;
  type: string; taskTitle: string; choices: string[]; answer: unknown; hasPhoto: boolean;
  imageUrl: string | null; label: string; canReact: boolean;
  reactions: { like: number; heart: number; mine: PeerReaction | null };
}

export function ClassBoard({ previewEndpoint }: { previewEndpoint?: string } = {}) {
  const { data, error, loading, refresh, setData } = usePoll<ClassResp>(previewEndpoint ?? "/student/class", 5000);
  if (loading && !data) return <Spinner />;
  if (error && !data) return <ErrorBox message={error.message} onRetry={refresh} />;
  if (!data) return null;
  if (data.closed) return (
    <div className="card space-y-2 text-center" role="status">
      <WorkspaceHeading as="h4" icon="lock" >Class wall is closed</WorkspaceHeading>
      <p className="text-sm text-slate-600">Your teacher has closed the class wall for now. It will open again when your teacher turns it back on.</p>
    </div>
  );
  const discussion = data.ai.filter((a) => a.kind === "discussion_points");
  const summaries = data.ai.filter((a) => a.kind !== "discussion_points");
  return (
    <div className="space-y-8">
      <div className="rounded-xl bg-blue-50 p-4 text-sm text-blue-900">
        This is where your teacher shares chosen responses with the whole class. Critique the <b>science</b>, not the people.
        {data.anonymised && " Responses are anonymous."}
      </div>

      {discussion.length > 0 && (
        <section>
          <WorkspaceHeading icon="reflect">Questions for class discussion</WorkspaceHeading>
          <div className="mt-3 space-y-4">
            {discussion.map((d) => (
              <div key={d.id} className="card border-violet-200 bg-violet-50/50">
                <AiView content={d.content} />
              </div>
            ))}
          </div>
        </section>
      )}

      {summaries.length > 0 && (
        <section>
          <WorkspaceHeading icon="task">Summaries from your teacher</WorkspaceHeading>
          <div className="mt-3 space-y-4">
            {summaries.map((d) => (
              <div key={d.id} className="card">
                <AiView content={d.content} />
              </div>
            ))}
          </div>
        </section>
      )}

      {!!data.answerShares?.length && (
        <section className="space-y-3">
          <WorkspaceHeading icon="question">Answers to guiding questions</WorkspaceHeading>
          <div className="grid gap-4 lg:grid-cols-2">
            {data.answerShares.map((a) => <AnswerShareCard key={a.shareId} a={a} readOnly={!!previewEndpoint} onReaction={(reactions) => {
              setData((cur) => cur && { ...cur, answerShares: cur.answerShares?.map((x) => x.shareId === a.shareId ? { ...x, reactions } : x) });
            }} />)}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <WorkspaceHeading icon="board">Shared responses</WorkspaceHeading>
        {data.shares.length === 0 ? (
          <Empty>Nothing has been shared yet. Your teacher will share responses here.</Empty>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {data.shares.map((s) => (
              <ShareCard key={s.shareId} s={s} prompts={data.promptsByPart?.[s.part] ?? data.prompts} readOnly={!!previewEndpoint} onChanged={refresh} onReaction={(reactions) => {
                setData((current) => current && { ...current, shares: current.shares.map((item) => item.shareId === s.shareId ? { ...item, reactions } : item) });
              }} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ShareCard({ s, prompts, readOnly, onChanged, onReaction }: {
  s: ClassResp["shares"][number]; prompts: ClassResp["prompts"]; onChanged: () => void;
  readOnly: boolean;
  onReaction: (r: ClassResp["shares"][number]["reactions"]) => void;
}) {
  const toast = useToast();
  const [selectedKey, setSelectedKey] = useState("");
  const key = prompts.some((p) => p.key === selectedKey) ? selectedKey : prompts[0]?.key ?? "";
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [reacting, setReacting] = useState(false);
  async function react(reaction: PeerReaction) {
    setReacting(true);
    try {
      const result = await api<{ reactions: typeof s.reactions }>("PUT", `/student/shares/${s.shareId}/reaction`, {
        reaction: s.reactions.mine === reaction ? null : reaction,
      });
      onReaction(result.reactions);
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally {
      setReacting(false);
    }
  }
  async function post() {
    setBusy(true);
    try {
      await api("POST", "/student/critiques", { shareId: s.shareId, promptKey: key, body: text });
      setText("");
      toast("Critique posted");
      onChanged();
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="card flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-bold text-slate-900">{s.label}</h4>
        <div className="flex items-center gap-2">
          <span className="badge gap-1.5 bg-blue-50 text-blue-900"><WorkspaceIcon name={partIcon(s.part)} className="h-3.5 w-3.5" />Part {s.part}</span>
          <TagBadge tag={s.tag} />
        </div>
      </div>
      <EntryBody body={s.body} hasImage={s.hasImage} entryId={s.entryId} table={s.table} />
      <EnlargeView title={`${s.label} · Part ${s.part}`} label="Enlarge response">
        <EntryBody body={s.body} hasImage={s.hasImage} entryId={s.entryId} table={s.table} enlarged />
      </EnlargeView>
      {!readOnly && s.canReact ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Reactions">
          {(["like", "heart"] as const).map((reaction) => (
            <button key={reaction} type="button" className={`btn-ghost min-h-11 ${s.reactions.mine === reaction ? (reaction === "like" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-700") : ""}`}
              aria-label={`${reaction === "like" ? "Star" : "Heart"} ${s.reactions[reaction]}`} aria-pressed={s.reactions.mine === reaction} disabled={reacting} onClick={() => react(reaction)}>
              <ReactionIcon reaction={reaction} filled={s.reactions.mine === reaction} /> <span className="tabular-nums">{s.reactions[reaction]}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="flex gap-4 text-sm text-slate-600">
          <span className="inline-flex items-center gap-1" aria-label={`${s.reactions.like} stars`}><ReactionIcon reaction="like" />{s.reactions.like}</span>
          <span className="inline-flex items-center gap-1" aria-label={`${s.reactions.heart} hearts`}><ReactionIcon reaction="heart" />{s.reactions.heart}</span>
        </p>
      )}
      <div className="border-t border-slate-100 pt-3">
        {s.critiques.length > 0 && (
          <ul className="mb-3 space-y-2">
            {s.critiques.map((c) => (
              <li key={c.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                <div className="mb-0.5 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    <b className="text-violet-700">{c.promptLabel}</b> · {c.authorLabel}
                    {c.mine && " (you)"}
                  </span>
                  {!readOnly && c.mine && (
                    <button className="text-rose-600 hover:underline" onClick={async () => { await api("DELETE", `/student/critiques/${c.id}`).catch(() => {}); onChanged(); }}>
                      Delete
                    </button>
                  )}
                </div>
                <p className="whitespace-pre-wrap break-words">{c.body}</p>
              </li>
            ))}
          </ul>
        )}
        {readOnly ? null : prompts.length > 0 ? (
          <div className="space-y-2">
            <select className="input" value={key} onChange={(e) => setSelectedKey(e.target.value)} aria-label="Type of critique">
              {prompts.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
            <textarea className="input min-h-[70px]" placeholder="Write your response…" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
            <button className="btn-accent btn-sm" disabled={busy || !text.trim()} onClick={post}>
              Post critique
            </button>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Your teacher has not turned on critique prompts for this stage.</p>
        )}
      </div>
    </article>
  );
}


function AnswerShareCard({ a, readOnly, onReaction }: {
  a: AnswerShare; readOnly: boolean;
  onReaction: (reactions: AnswerShare["reactions"]) => void;
}) {
  const toast = useToast();
  const [reacting, setReacting] = useState(false);
  async function react(reaction: PeerReaction) {
    setReacting(true);
    try {
      const result = await api<{ reactions: AnswerShare["reactions"] }>("PUT", `/student/answer-shares/${a.shareId}/reaction`, {
        reaction: a.reactions.mine === reaction ? null : reaction,
      });
      onReaction(result.reactions);
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally { setReacting(false); }
  }
  const text = Array.isArray(a.answer)
    ? (a.answer as number[]).map((i) => a.choices[i]).filter(Boolean).join(", ")
    : a.type === "mc" || a.type === "tf" ? a.choices[Number(a.answer)] ?? String(a.answer ?? "") : String(a.answer ?? "");
  return (
    <article className="card flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-bold text-slate-900">{a.label}</h4>
        <div className="flex items-center gap-2">
          <span className="badge bg-blue-50 text-blue-900">{a.partTitle}</span>
          {a.criterion && <span className="badge bg-violet-100 text-violet-800">{a.criterion}</span>}
        </div>
      </div>
      {a.taskTitle && <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{a.taskTitle}</p>}
      <p className="text-sm font-semibold text-slate-900">{a.question}</p>
      {a.hasPhoto && a.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={a.imageUrl} alt="Photo attached to the shared answer" className="max-h-72 w-auto max-w-full rounded-lg border border-slate-200 object-contain" />
      )}
      {a.type !== "photo" && <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{text || "No text answer."}</p>}
      {!readOnly && a.canReact ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Reactions">
          {(["like", "heart"] as const).map((reaction) => (
            <button key={reaction} type="button" className={`btn-ghost min-h-11 ${a.reactions.mine === reaction ? (reaction === "like" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-700") : ""}`}
              aria-label={`${reaction === "like" ? "Star" : "Heart"} ${a.reactions[reaction]}`} aria-pressed={a.reactions.mine === reaction} disabled={reacting} onClick={() => react(reaction)}>
              <ReactionIcon reaction={reaction} filled={a.reactions.mine === reaction} /> <span className="tabular-nums">{a.reactions[reaction]}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="flex gap-4 text-sm text-slate-600">
          <span className="inline-flex items-center gap-1"><ReactionIcon reaction="like" />{a.reactions.like}</span>
          <span className="inline-flex items-center gap-1"><ReactionIcon reaction="heart" />{a.reactions.heart}</span>
        </p>
      )}
    </article>
  );
}
