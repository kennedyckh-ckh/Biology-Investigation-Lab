"use client";
import { useRef, useState } from "react";
import { api, usePoll, fmtTime, ApiError } from "@/lib/client/api";
import { Spinner, ErrorBox, Modal, Field, useToast, EntryBody, TagBadge, type TableData } from "@/components/ui";
import { TimerControl } from "./timer-control";
import type { SessionDetail, StatusResp } from "./types";

const VIS = [
  { v: "hidden", label: "Hidden", hint: "Students can't see this part exists" },
  { v: "visible", label: "Locked", hint: "Students see it is coming" },
  { v: "open", label: "Open", hint: "Students can work on it" },
] as const;

function IndividualReview({ sessionId, target, archived, onClose, onChanged }: {
  sessionId: number; target: { studentId: number; part: number; name: string }; archived: boolean;
  onClose: () => void; onChanged: () => void;
}) {
  const path = `/teacher/sessions/${sessionId}/students/${target.studentId}/parts/${target.part}/submission`;
  const { data, error, refresh } = usePoll<{
    revision: number; submittedAt: number; reopened: boolean;
    entries: { id: number; tag: string | null; body: string; hasImage: boolean; table: TableData | null }[];
  }>(path, 0);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function reopen() {
    setBusy(true);
    try {
      await api("POST", path);
      toast("Individual work unlocked for resubmission");
      onChanged();
      onClose();
    } catch (e) { toast((e as ApiError).message, "err"); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={`${target.name}: Part ${target.part} submission`} onClose={onClose} wide>
      {error && <ErrorBox message={error.message} onRetry={refresh} />}
      {!data && !error && <Spinner />}
      {data && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Revision {data.revision} · Submitted {fmtTime(data.submittedAt)}</p>
          <div className="max-h-[52vh] space-y-3 overflow-y-auto">
            {data.entries.map((entry) => (
              <article key={entry.id} className="rounded-lg border border-slate-200 p-3">
                <TagBadge tag={entry.tag} />
                <EntryBody body={entry.body} table={entry.table} entryId={entry.id} hasImage={entry.hasImage && !data.reopened} />
                {entry.hasImage && data.reopened && <p className="mt-2 text-xs text-slate-500">An image was attached. Its earlier version is not shown after reopening.</p>}
              </article>
            ))}
          </div>
          {!data.reopened && !archived && <button className="btn-ghost" disabled={busy} onClick={reopen}>Unlock for resubmission</button>}
        </div>
      )}
    </Modal>
  );
}

function AnswersReview({ sessionId, target, onClose }: {
  sessionId: number; target: { studentId: number; part: number; name: string }; onClose: () => void;
}) {
  const { data, error, refresh } = usePoll<{
    student: { name: string; class: string; classNo: string };
    part: number;
    items: { key: string; taskTitle: string; text: string; type: string; choices: string[]; correct: number[]; answer: unknown; correctAnswer: boolean | null; hasPhoto: boolean; imageUrl: string | null }[];
  }>(`/teacher/sessions/${sessionId}/students/${target.studentId}/parts/${target.part}/answers`, 0);
  const label = (value: unknown, type: string, choices: string[]) => {
    if (Array.isArray(value)) return value.map((i) => choices[Number(i)]).join(", ");
    if (type === "tf" || type === "mc") return choices[Number(value)] ?? String(value);
    return String(value);
  };
  return (
    <Modal title={`${target.name}: Part ${target.part} answers`} onClose={onClose} wide>
      {error && <ErrorBox message={error.message} onRetry={refresh} />}
      {!data && !error && <Spinner />}
      {data && data.items.length === 0 && <p className="text-sm text-slate-600">No guiding-question answers or photos yet.</p>}
      {data && data.items.length > 0 && <div className="max-h-[62vh] space-y-3 overflow-y-auto pr-1">
        {data.items.map((item) => <article key={item.key} className="rounded-lg border border-slate-200 p-3">
          {item.taskTitle && <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{item.taskTitle}</p>}
          <p className="text-sm font-semibold text-slate-900">{item.text}</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{item.answer === null ? <span className="text-slate-500">No answer</span> : label(item.answer, item.type, item.choices)}</p>
          {item.correct.length > 0 && <p className="mt-1 text-xs text-slate-600">Answer key: {item.correct.map((i) => item.choices[i] ?? (item.type === "tf" ? (i === 0 ? "True" : "False") : "")).join(", ")}</p>}
          {item.correctAnswer !== null && <p className="mt-1 text-xs"><span className={`badge ${item.correctAnswer ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>{item.correctAnswer ? "✓ Correct" : "Not yet"}</span></p>}
          {item.hasPhoto && item.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.imageUrl} alt="Photo attached to this answer" className="mt-2 max-h-72 w-auto max-w-full rounded-lg border border-slate-200 object-contain" />
          )}
        </article>)}
      </div>}
    </Modal>
  );
}

export function Monitor({ session, onRead, onSessionChanged }: { session: SessionDetail; onRead: (groupId: number, part: number) => void; onSessionChanged: () => void }) {
  const toast = useToast();
  const { data, error, loading, refresh } = usePoll<StatusResp>(`/teacher/sessions/${session.id}/status`, 4000);
  const [override, setOverride] = useState<null | { part: number; message: string }>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [individual, setIndividual] = useState<{ studentId: number; part: number; name: string } | null>(null);
  const [answersView, setAnswersView] = useState<{ studentId: number; part: number; name: string } | null>(null);
  const archived = session.status === "archived";
  // How far this computer's clock is from the server's, so the timer matches what students see.
  const offset = useRef(0);
  if (data?.serverTime) offset.current = data.serverTime - Date.now();
  async function toggleHints(part: number, visible: boolean) {
    setBusy(true);
    try {
      await api("PUT", `/teacher/sessions/${session.id}/parts/${part}/tag-hints/visibility`, { visible });
      await refresh();
      onSessionChanged();
      toast(visible ? `Part ${part} entry-tag hints shown to students` : `Part ${part} entry-tag hints hidden from students`);
    } catch (e) { toast((e as ApiError).message, "err"); }
    finally { setBusy(false); }
  }
  async function unlockAll(part: number) {
    if (!confirm(`Unlock every submitted group and individual submission for Part ${part}, so students can revise and resubmit? Submitted versions are kept.`)) return;
    setBusy(true);
    try {
      const r = await api<{ groups: number; individual: number }>("POST", `/teacher/sessions/${session.id}/parts/${part}/unlock-all`);
      toast(r.groups + r.individual ? `Unlocked ${r.groups} group ${r.groups === 1 ? "submission" : "submissions"} and ${r.individual} individual ${r.individual === 1 ? "submission" : "submissions"}` : `No locked submissions in Part ${part}`);
      refresh();
    } catch (e) { toast((e as ApiError).message, "err"); }
    finally { setBusy(false); }
  }
  async function unlockAnswers(studentId: number, part: number, name: string) {
    try {
      await api("POST", `/teacher/sessions/${session.id}/students/${studentId}/parts/${part}/answers/unlock`);
      toast(`${name} can change their answers for Part ${part} again`);
      refresh();
    } catch (e) { toast((e as ApiError).message, "err"); }
  }
  async function setTimerUnlock(studentId: number, part: number, name: string, unlocked: boolean) {
    try {
      await api("PUT", `/teacher/sessions/${session.id}/students/${studentId}/parts/${part}/timer-unlock`, { unlocked });
      toast(unlocked ? `${name} can submit Part ${part} again` : `${name}'s part is locked again`);
      refresh();
    } catch (e) { toast((e as ApiError).message, "err"); }
  }
  async function reopenOne(studentId: number, part: number, name: string) {
    try {
      await api("POST", `/teacher/sessions/${session.id}/students/${studentId}/parts/${part}/submission`);
      toast(`${name} can now revise and resubmit Part ${part}`);
      refresh();
    } catch (e) { toast((e as ApiError).message, "err"); }
  }

  async function setVis(part: number, visibility: string, ov?: { reason: string }) {
    setBusy(true);
    try {
      await api("POST", `/teacher/sessions/${session.id}/parts/${part}/visibility`, { visibility, ...(ov ? { override: true, reason: ov.reason } : {}) });
      setOverride(null);
      setReason("");
      toast(visibility === "open" ? `Part ${part} is now open to students` : `Part ${part} set to ${visibility === "visible" ? "locked" : "hidden"}`);
      refresh();
      onSessionChanged();
    } catch (e) {
      const a = e as ApiError;
      if (a.code === "groups_missing") setOverride({ part, message: a.message });
      else toast(a.message, "err");
    } finally {
      setBusy(false);
    }
  }
  async function unlock(groupId: number, part: number, name: string) {
    if (!confirm(`Unlock ${name}'s Part ${part} so its members can revise and resubmit? This also reopens members' individual submissions for Part ${part}. Submitted versions are kept.`)) return;
    try {
      await api("POST", `/teacher/sessions/${session.id}/unlock-submission`, { groupId, part });
      toast(`${name} can now revise and resubmit Part ${part}`);
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }
  async function approve(id: number) {
    try {
      await api("POST", `/teacher/sessions/${session.id}/recovery/${id}/approve`);
      toast("Device approved. The student can now continue.");
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    }
  }

  if (loading && !data) return <Spinner />;
  if (error && !data) return <ErrorBox message={error.message} onRetry={refresh} />;
  if (!data) return null;

  return (
    <div className="space-y-8">
      <section className="grid gap-4 md:grid-cols-[auto_1fr]">
        <div className="card flex flex-col items-center justify-center border-blue-200 bg-blue-50 text-blue-900">
          <div className="text-xs font-semibold uppercase tracking-widest text-blue-700">Students join with</div>
          <div className="my-1 font-mono text-5xl font-extrabold tracking-[0.3em]" aria-label={`Join code ${session.joinCode.split("").join(" ")}`}>{session.joinCode}</div>
          <button className="btn-ghost btn-sm mt-1" onClick={() => { navigator.clipboard?.writeText(session.joinCode); toast("Code copied"); }}>
            Copy code
          </button>
        </div>
        <div className="card">
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-500">Who has submitted?</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            {data.summary.map((s) => (
              <div key={s.part} className="rounded-xl bg-slate-50 p-3">
                <div className="text-xs font-semibold text-slate-500">Part {s.part}</div>
                <div className="text-2xl font-extrabold text-slate-900">
                  {s.submitted}<span className="text-base font-semibold text-slate-400"> / {s.activeGroups}</span>
                </div>
                <div className="text-xs text-slate-500">active groups submitted</div>
                {s.missing.length > 0 && s.activeGroups > 0 && <div className="mt-1 text-xs text-amber-700">Waiting: {s.missing.join(", ")}</div>}
                {s.activeGroups > 0 && s.missing.length === 0 && <div className="mt-1 text-xs text-emerald-700">All groups submitted ✓</div>}
                {!archived && (s.submitted > 0 || data.groups.some((g) => g.members.some((m) => m.individualSubmissions[s.part - 1].status === "submitted"))) && (
                  <button className="btn-ghost btn-sm mt-2" disabled={busy} onClick={() => unlockAll(s.part)}>Unlock all for resubmission</button>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section>
        <h3 className="mb-3 text-lg font-bold">Release parts to students</h3>
        <div className="grid gap-3 lg:grid-cols-3">
          {data.parts.map((p) => (
            <div key={p.part} className="card">
              <div className="mb-3 text-sm font-bold">
                {p.title}
                {p.entriesEnabled === false
                  ? <span className="badge ml-2 bg-sky-100 text-sky-900">Questions only</span>
                  : p.entryMode === "individual" && <span className="badge ml-2 bg-violet-100 text-violet-800">Individual entries</span>}
                {p.stageSettingsEnabled === false && <span className="badge ml-2 bg-slate-200 text-slate-700">Stage settings off</span>}
              </div>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label={`Visibility of Part ${p.part}`}>
                {VIS.map((o) => (
                  <button key={o.v} role="radio" aria-checked={p.visibility === o.v} title={o.hint} disabled={busy || archived || p.visibility === o.v} onClick={() => setVis(p.part, o.v)} className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition ${p.visibility === o.v ? (o.v === "open" ? "bg-emerald-600 text-white" : o.v === "visible" ? "bg-amber-500 text-white" : "bg-slate-700 text-white") : "text-slate-600 hover:bg-white"}`}>
                    {o.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">{VIS.find((o) => o.v === p.visibility)?.hint}</p>
              {(() => {
                const h = data.hints.find((x) => x.part === p.part) ?? { visible: false, count: 0 };
                const noun = p.part === 1 ? "design tag hints" : `Part ${p.part} hints`;
                return (
                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <button className="btn-ghost btn-sm" disabled={busy || archived || (!h.visible && !h.count)} onClick={() => toggleHints(p.part, !h.visible)}>
                      {h.visible ? `Hide ${noun}` : `Show ${noun}`}
                    </button>
                    <p className="mt-1 text-xs text-slate-600">{!h.count ? `Write and save at least one Part ${p.part} entry-tag hint in Setup.` : h.visible ? (p.visibility === "open" ? "Students can open the hints next to Group entries." : `Hints are released and will be available when Part ${p.part} opens.`) : `${h.count} saved ${h.count === 1 ? "hint" : "hints"}. Students cannot read them until you release them.`}</p>
                  </div>
                );
              })()}
              <TimerControl sessionId={session.id} part={p.part} timer={data.timers.find((t) => t.part === p.part)?.timer ?? null} offset={offset.current} disabled={archived} onChanged={refresh} />
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-3 text-lg font-bold">Group progress</h3>
        {data.unassignedCount > 0 && <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-900">{data.unassignedCount} {data.unassignedCount === 1 ? "student is" : "students are"} not in a group. Add them to a group in the Groups tab.</p>}
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="p-3">Group</th>
                {[1, 2, 3].map((p) => (
                  <th key={p} className="p-3">Part {p}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.groups.map((g) => (
                <tr key={g.id} className="align-top">
                  <td className="p-3">
                    <div className="font-semibold">{g.name}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      {g.members.length === 0 ? "No students yet" : g.members.map((m) => (
                        <span key={m.id} className="mr-2 inline-flex items-center gap-1">
                          <span className={`h-1.5 w-1.5 rounded-full ${m.online ? "bg-emerald-500" : "bg-slate-300"}`} />
                          {m.name} ({m.class}/{m.classNo})
                        </span>
                      ))}
                    </div>
                  </td>
                  {g.parts.map((p) => {
                    const open = data.parts[p.part - 1].visibility === "open";
                    const st = p.submission.status;
                    const partTimer = data.timers.find((t) => t.part === p.part)?.timer;
                    const studentStarted = partTimer?.mode === "student";
                    return (
                      <td key={p.part} className="p-3">
                        {st === "submitted" ? (
                          <span className="badge bg-emerald-100 text-emerald-800">Submitted{p.submission.revision > 1 ? ` (rev ${p.submission.revision})` : ""}</span>
                        ) : st === "revising" ? (
                          <span className="badge bg-amber-100 text-amber-800">Revising (rev {p.submission.revision} kept)</span>
                        ) : p.entryCount > 0 ? (
                          <span className="badge bg-blue-100 text-blue-800">Draft</span>
                        ) : (
                          <span className="badge bg-slate-100 text-slate-500">{open ? "Not started" : "–"}</span>
                        )}
                        <div className="mt-1 text-xs text-slate-500">
                          {p.entryCount} entr{p.entryCount === 1 ? "y" : "ies"}
                          {p.editing > 0 && <span className="ml-1 text-violet-700">· ✎ editing now</span>}
                        </div>
                        <div className="mt-1.5 flex gap-1.5">
                          {p.entryCount > 0 && (
                            <button className="btn-ghost btn-sm" onClick={() => onRead(g.id, p.part)}>
                              Read
                            </button>
                          )}
                          {st === "submitted" && !archived && (
                            <button className="btn-ghost btn-sm" onClick={() => unlock(g.id, p.part, g.name)}>
                              Unlock for resubmission
                            </button>
                          )}
                        </div>
                        {g.members.length > 0 && (
                          <details className="mt-2 text-xs text-slate-600">
                            <summary className="cursor-pointer font-semibold">
                              Individual: {g.members.filter((m) => m.individualSubmissions[p.part - 1].status === "submitted").length}/{g.members.length} submitted
                            </summary>
                            <ul className="mt-2 space-y-1">
                              {g.members.map((m) => {
                                const my = m.individualSubmissions[p.part - 1];
                                return <li key={m.id} className="flex flex-wrap items-center gap-2"><span>{m.name}</span>{my.revision ? (<>
                                  <button className="text-blue-800 underline" onClick={() => setIndividual({ studentId: m.id, part: p.part, name: m.name })}>
                                    {my.status === "revising" ? "Reopened · View last submission" : "View submission"}
                                  </button>
                                  {my.status === "submitted" && !archived && <button className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-50" onClick={() => reopenOne(m.id, p.part, m.name)}>Unlock to resubmit</button>}
                                </>) : <span className="text-slate-500">Not submitted</span>}
                                  {!!m.scores?.[p.part - 1]?.graded && (
                                    <span className={`badge ${m.scores[p.part - 1].answered ? "bg-blue-100 text-blue-900" : "bg-slate-100 text-slate-600"}`}>
                                      Quiz {m.scores[p.part - 1].correct}/{m.scores[p.part - 1].graded}
                                    </span>
                                  )}
                                  {!!m.scores?.[p.part - 1]?.answered && (
                                    <button className="text-blue-800 underline" onClick={() => setAnswersView({ studentId: m.id, part: p.part, name: m.name })}>Answers</button>
                                  )}
                                  {m.answerSubmissions?.[p.part - 1]?.status === "submitted" && (
                                    <>
                                      <span className="badge bg-emerald-100 text-emerald-800">Answers ✓</span>
                                      {!archived && <button className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-50" onClick={() => unlockAnswers(m.id, p.part, m.name)}>Unlock answers</button>}
                                    </>
                                  )}
                                  {studentStarted && (() => {
                                    const st2 = m.timers?.[p.part - 1];
                                    if (!st2) return null;
                                    if (st2.notStarted) return <span className="text-slate-500">⏱ not started</span>;
                                    if (!st2.expired) {
                                      const left = Math.max(0, st2.endsAt - (Date.now() + offset.current));
                                      return <span className="text-slate-600">⏱ {Math.ceil(left / 60000)} min left</span>;
                                    }
                                    return <>
                                      <span className={`badge ${st2.unlocked ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>{st2.unlocked ? "Time up · reopened" : "Time up"}</span>
                                      {!archived && <button className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-50" onClick={() => setTimerUnlock(m.id, p.part, m.name, !st2.unlocked)}>{st2.unlocked ? "Lock again" : "Allow to submit"}</button>}
                                    </>;
                                  })()}
                                </li>;
                              })}
                            </ul>
                          </details>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {individual && <IndividualReview sessionId={session.id} target={individual} archived={archived} onClose={() => setIndividual(null)} onChanged={refresh} />}
      {answersView && <AnswersReview sessionId={session.id} target={answersView} onClose={() => setAnswersView(null)} />}

      {data.recovery.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <h3 className="mb-2 font-bold text-amber-900">Devices waiting for approval</h3>
          <p className="mb-3 text-xs text-amber-800">These students re-entered their name on a new device. Approve only if it is really them.</p>
          <ul className="space-y-2">
            {data.recovery.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 rounded-lg bg-white p-3 text-sm">
                <span>
                  <b>{r.name}</b> · {r.class} · No. {r.classNo} · {r.group} <span className="text-xs text-slate-500">({fmtTime(r.createdAt)})</span>
                </span>
                <button className="btn-primary btn-sm" onClick={() => approve(r.id)}>
                  Approve device
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.overrides.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-500">Override log</h3>
          <ul className="space-y-1 text-sm text-slate-600">
            {data.overrides.map((o, i) => (
              <li key={i}>
                {fmtTime(o.at)} – Part {o.part} opened without: {o.missing.map((m) => m.name).join(", ")}. <i>“{o.reason}”</i>
              </li>
            ))}
          </ul>
        </section>
      )}

      {override && (
        <Modal title={`Open Part ${override.part} without every group?`} onClose={() => setOverride(null)}>
          <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{override.message}</p>
          <p className="mb-3 text-sm text-slate-600">You can proceed deliberately. Groups that haven’t submitted will still be able to see their earlier work, but they are not “submitted”. Your reason is recorded.</p>
          <Field label="Reason for proceeding">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus placeholder="e.g. Group B was absent today" />
          </Field>
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn-ghost" onClick={() => setOverride(null)}>
              Wait for groups
            </button>
            <button className="btn-danger" disabled={busy || !reason.trim()} onClick={() => setVis(override.part, "open", { reason })}>
              Proceed anyway
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
