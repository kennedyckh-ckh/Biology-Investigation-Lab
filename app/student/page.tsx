"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, usePoll } from "@/lib/client/api";
import { NO_COPY_MESSAGE, useNoCopy } from "@/lib/client/no-copy";
import { Header, Spinner, ErrorBox, useToast } from "@/components/ui";
import { PartView, ReferencePanel } from "@/components/student/part-view";
import { ClassBoard } from "@/components/student/class-board";
import { QaWall } from "@/components/student/qa-wall";
import { visibleStudentTab, WorkspaceNav, type StudentTab } from "@/components/student/workspace-nav";
import { AiUsePage } from "@/components/student/ai-pages";
import { MyResults } from "@/components/student/my-results";
import type { StateResp } from "@/components/student/types";

export default function StudentPage() {
  const router = useRouter();
  const { data, error, loading, refresh } = usePoll<StateResp>("/student/state", 5000);
  const [selectedTab, setTab] = useState<StudentTab>(1);
  // How far this device's clock is from the server's, so countdowns match what the teacher sees.
  const offset = useRef(0);
  const toast = useToast();
  const lastWarn = useRef(0);
  const warnCopy = useCallback(() => {
    if (Date.now() - lastWarn.current < 4000) return;
    lastWarn.current = Date.now();
    toast(NO_COPY_MESSAGE, "err");
  }, [toast]);
  useNoCopy(warnCopy);
  if (data?.serverTime) offset.current = data.serverTime - Date.now();

  useEffect(() => {
    if (error && (error.status === 401 || error.status === 403)) router.replace("/");
  }, [error, router]);

  if (loading && !data) return <Spinner label="Opening your workspace…" />;
  if (!data)
    return (
      <div className="mx-auto max-w-lg p-8">
        <ErrorBox message={error?.message || "Could not load your workspace."} onRetry={refresh} />
      </div>
    );

  if (data.unassigned) return (
    <div className="min-h-screen">
      <Header title={data.session.title} sub={`${data.student.name} · ${data.student.class} · No. ${data.student.classNo}`}
        right={<button className="btn-ghost btn-sm" onClick={async () => { await api("POST", "/auth/logout").catch(() => {}); router.push("/"); }}>Leave</button>} />
      <main className="mx-auto max-w-lg px-4 py-16">
        <div className="card space-y-2 text-center" role="status">
          <h2 className="text-lg font-semibold text-blue-950">You’re not in a group at the moment</h2>
          <p className="text-sm text-slate-600">Your teacher has removed you from your group. Your work has been kept. When your teacher adds you to a group, your workspace will open here automatically.</p>
        </div>
      </main>
    </div>
  );

  const tab = visibleStudentTab(data.parts, selectedTab, data.ai, data.session.resultsVisible);
  const current = typeof tab === "number" ? data.parts.find((p) => p.part === tab) : undefined;
  const hasRef = current && !current.locked && current.part > 1;

  return (
    <div className="min-h-screen">
      <Header
        title={data.session.title}
        sub={`${data.student.name} · ${data.student.class} · No. ${data.student.classNo} · ${data.group.name}`}
        right={
          <>
            <a className="btn-ghost btn-sm" href="/api/student/download.docx?part=all" download title="Download your own entries as a Word document">
              ⬇ My work (Word)
            </a>
            <div className="hidden items-center gap-1 sm:flex" aria-label="Group members">
              {data.group.members.map((m) => (
                <span key={m.id} title={`${m.name} (${m.class}/${m.classNo})${m.online ? " – online" : ""}`} className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${m.me ? "bg-blue-700 text-white" : "bg-violet-100 text-violet-800"} ${m.online ? "ring-2 ring-emerald-400" : "opacity-70"}`}>
                  {m.name.slice(0, 1).toUpperCase()}
                </span>
              ))}
            </div>
            <button className="btn-ghost btn-sm" onClick={async () => { await api("POST", "/auth/logout").catch(() => {}); router.push("/"); }}>
              Leave
            </button>
          </>
        }
      />
      {data.session.archived && <div className="bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-900">This session has been archived. You can no longer make changes.</div>}

      <WorkspaceNav parts={data.parts} tab={tab} onTab={setTab} showQa ai={data.ai} resultsVisible={data.session.resultsVisible} />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className={hasRef ? "grid gap-6 xl:grid-cols-[1fr_380px]" : ""}>
          <div>
            {/* All unlocked parts stay mounted so nothing typed is lost when switching tabs. */}
            {data.parts.map((p) => (
              <div key={p.part} hidden={tab !== p.part}>
                <PartView info={p} entryTags={p.entryTags ?? data.entryTags} studentId={data.student.id} active={tab === p.part} onChanged={refresh} serverOffset={offset.current} />
              </div>
            ))}
            {tab === "class" && <ClassBoard />}
            {tab === "results" && <MyResults />}
            {tab === "qa" && <QaWall />}
            {tab === "ai-use" && <AiUsePage />}
          </div>
          {hasRef && current && (
            <div className="xl:sticky xl:top-4 xl:self-start">
              <ReferencePanel part={current.part} />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
