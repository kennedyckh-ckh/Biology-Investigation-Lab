"use client";
import { useState, use } from "react";
import { useRouter } from "next/navigation";
import { api, usePoll, ApiError } from "@/lib/client/api";
import { StaffShell } from "@/components/staff-shell";
import { Spinner, ErrorBox, Modal, Field, useToast } from "@/components/ui";
import { Monitor } from "@/components/teacher/monitor";
import { Setup } from "@/components/teacher/setup";
import { Groups } from "@/components/teacher/groups";
import { Contributions } from "@/components/teacher/contributions";
import { Sharing } from "@/components/teacher/sharing";
import { ExportTab } from "@/components/teacher/export-tab";
import { AiTab } from "@/components/teacher/ai-tab";
import { QaTab } from "@/components/teacher/qa";
import { ActivityTab } from "@/components/teacher/activity";
import { AnswersTab } from "@/components/teacher/answers";
import { AiUseTab } from "@/components/teacher/ai-use-tab";
import type { SessionDetail } from "@/components/teacher/types";
import { WorkspaceIcon } from "@/components/workspace-icon";

const TABS = [
  ["monitor", "Live monitor", "monitor"],
  ["setup", "Setup", "settings"],
  ["groups", "Groups", "groups"],
  ["contrib", "Contributions", "entries"],
  ["sharing", "Sharing", "share"],
  ["ai", "AI analysis", "analysis"],
  ["qa", "Q&A wall", "question"],
  ["answers", "Answers", "question"],
  ["activity", "Writing activity", "eye"],
  ["aiuse", "AI use", "spark"],
  ["export", "Export", "download"],
] as const;
type Tab = (typeof TABS)[number][0];

export default function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StaffShell role="teacher">{() => <Inner id={id} />}</StaffShell>;
}

function Inner({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const { data: s, error, loading, refresh } = usePoll<SessionDetail>(`/teacher/sessions/${id}`, 0);
  const [tab, setTab] = useState<Tab>("monitor");
  const [focus, setFocus] = useState<{ groupId: number; part: number } | null>(null);
  const [del, setDel] = useState(false);
  const [confirmTitle, setConfirmTitle] = useState("");
  const [cloneTitle, setCloneTitle] = useState<string | null>(null);
  const [cloning, setCloning] = useState(false);

  if (loading && !s) return <Spinner />;
  if (error || !s) return <div className="mx-auto max-w-lg p-8"><ErrorBox message={error?.message || "Session not found"} onRetry={refresh} /></div>;
  const archived = s.status === "archived";

  async function archive(v: boolean) {
    if (v && !confirm("Archive this session? Students will no longer be able to join or edit. You can restore it later.")) return;
    try {
      await api("POST", `/teacher/sessions/${id}/${v ? "archive" : "restore"}`);
      toast(v ? "Session archived" : "Session restored");
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }
  async function clone() {
    if (cloneTitle === null) return;
    setCloning(true);
    try {
      const r = await api<{ id: number }>("POST", `/teacher/sessions/${id}/clone`, { title: cloneTitle });
      toast("Session copied. You’re now editing the copy.");
      setCloneTitle(null);
      router.push(`/teacher/sessions/${r.id}`);
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally {
      setCloning(false);
    }
  }
  async function remove() {
    try {
      await api("DELETE", `/teacher/sessions/${id}`, { confirmTitle });
      router.push("/teacher");
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">{s.title}</h1>
          <p className="text-sm text-slate-500">
            Join code <span className="font-mono font-bold text-blue-800">{s.joinCode}</span> · {archived ? "Archived" : "Live"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn-primary" href={`/teacher/sessions/${s.id}/student-view`} target="_blank" rel="noopener noreferrer"><WorkspaceIcon name="eye" />Student view</a>
          <a className="btn-accent" href={`/teacher/sessions/${s.id}/projector`} target="_blank" rel="noopener noreferrer">
            <WorkspaceIcon name="board" />Projector view
          </a>
          <button className="btn-ghost" onClick={() => setCloneTitle(`${s.title} (copy)`.slice(0, 150))}>Copy session</button>
          {archived ? (
            <>
              <button className="btn-ghost" onClick={() => archive(false)}>
                Restore
              </button>
              <button className="btn-danger" onClick={() => { setDel(true); setConfirmTitle(""); }}>
                Delete…
              </button>
            </>
          ) : (
            <button className="btn-ghost" onClick={() => archive(true)}>
              Archive
            </button>
          )}
        </div>
      </div>
      {archived && <div className="mb-4 rounded-xl bg-amber-100 p-3 text-sm font-medium text-amber-900">This session is archived: read-only for you, closed to students. Restore it to make changes, or delete it permanently.</div>}

      <nav className="mb-6 flex gap-1 overflow-x-auto rounded-t-lg border-b border-blue-200 bg-white" aria-label="Session sections">
        {TABS.map(([k, label, icon]) => (
          <button key={k} onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined} className={`flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === k ? "border-blue-700 bg-blue-50 text-blue-900" : "border-transparent text-slate-600 hover:bg-blue-50 hover:text-blue-900"}`}>
            <WorkspaceIcon name={icon} />{label}
          </button>
        ))}
      </nav>

      {tab === "monitor" && <Monitor session={s} onSessionChanged={refresh} onRead={(groupId, part) => { setFocus({ groupId, part }); setTab("contrib"); }} />}
      {tab === "setup" && <Setup session={s} onSaved={refresh} />}
      {tab === "groups" && <Groups session={s} onSaved={refresh} />}
      {tab === "contrib" && <Contributions session={s} focus={focus} />}
      {tab === "sharing" && <Sharing session={s} onSaved={refresh} />}
      {tab === "ai" && <AiTab session={s} />}
      {tab === "qa" && <QaTab session={s} />}
      {tab === "answers" && <AnswersTab session={s} onSaved={refresh} />}
      {tab === "activity" && <ActivityTab session={s} />}
      {tab === "aiuse" && <AiUseTab session={s} />}
      {tab === "export" && <ExportTab session={s} />}

      {cloneTitle !== null && (
        <Modal title="Copy this session" onClose={() => { if (!cloning) setCloneTitle(null); }}>
          <p className="mb-3 text-sm text-slate-600">The copy gets a new join code. It includes session settings, all three parts with their tasks, formatting, files, diagrams and PDFs, stage settings and hints, and the group names, PINs and seat caps. Students, their work, shared responses and AI drafts are not copied. Hints start hidden, and only Part 1 starts open.</p>
          <Field label="Title for the copy">
            <input className="input" value={cloneTitle} maxLength={150} onChange={(e) => setCloneTitle(e.target.value)} autoFocus />
          </Field>
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn-ghost" disabled={cloning} onClick={() => setCloneTitle(null)}>Cancel</button>
            <button className="btn-primary" disabled={cloning || !cloneTitle.trim()} onClick={clone}>{cloning ? "Copying…" : "Create copy"}</button>
          </div>
        </Modal>
      )}

      {del && (
        <Modal title="Delete this session permanently?" onClose={() => setDel(false)}>
          <p className="mb-3 text-sm text-slate-600">All groups, student entries, pictures, shared items and AI drafts will be deleted and cannot be recovered. Export first if you need a copy.</p>
          <Field label={`Type the session title to confirm: ${s.title}`}>
            <input className="input" value={confirmTitle} onChange={(e) => setConfirmTitle(e.target.value)} autoFocus />
          </Field>
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn-ghost" onClick={() => setDel(false)}>
              Cancel
            </button>
            <button className="btn-danger" disabled={confirmTitle !== s.title} onClick={remove}>
              Delete forever
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
