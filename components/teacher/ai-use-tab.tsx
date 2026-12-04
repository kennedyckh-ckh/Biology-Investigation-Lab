"use client";
import { useEffect, useState } from "react";
import { api, usePoll, fmtTime, ApiError } from "@/lib/client/api";
import { ErrorBox, Spinner, Empty, useToast } from "@/components/ui";
import { RichTextArea } from "@/components/rich-text";
import { WorkspaceHeading } from "@/components/workspace-icon";
import type { SessionDetail } from "./types";

interface DeclarationConfig { intro: string; options: string[]; askTools: boolean; askDetails: boolean }
interface PolicyResp {
  guideVisible: boolean;
  guideText: string;
  guideIsDraft: boolean;
  declarationVisible: boolean;
  declaration: DeclarationConfig;
  defaults: { guideText: string; declaration: DeclarationConfig };
  limits: { guideMax: number; introMax: number; optionMax: number; optionCount: number };
}
interface DeclRow {
  id: number; name: string; class: string; classNo: string; groupName: string;
  declaration: { choices: string[]; tools: string; details: string; updatedAt: number } | null;
}

function VisibilitySwitch({ label, visible, disabled, onChange }: { label: string; visible: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <span className="text-sm text-slate-700">
        {label}: <b className={visible ? "text-emerald-700" : "text-slate-600"}>{visible ? "Visible to students" : "Hidden from students"}</b>
      </span>
      <button type="button" className={visible ? "btn-ghost btn-sm" : "btn-primary btn-sm"} disabled={disabled} onClick={() => onChange(!visible)}>
        {visible ? "Hide from students" : "Show to students"}
      </button>
    </div>
  );
}

/** Teacher controls for the optional responsible-AI pages: guidance, AI-use declaration and the students' responses. */
export function AiUseTab({ session }: { session: SessionDetail }) {
  const toast = useToast();
  const base = `/teacher/sessions/${session.id}`;
  const archived = session.status === "archived";
  const { data, error, refresh, setData } = usePoll<PolicyResp>(`${base}/ai-policy`, 0);
  const decls = usePoll<{ students: DeclRow[] }>(`${base}/ai-declarations`, 15000);
  const [guide, setGuide] = useState("");
  const [intro, setIntro] = useState("");
  const [options, setOptions] = useState<string[]>([]);
  const [askTools, setAskTools] = useState(true);
  const [askDetails, setAskDetails] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!data || loaded) return;
    setGuide(data.guideText);
    setIntro(data.declaration.intro);
    setOptions(data.declaration.options);
    setAskTools(data.declaration.askTools);
    setAskDetails(data.declaration.askDetails);
    setLoaded(true);
  }, [data, loaded]);

  if (error && !data) return <ErrorBox message={error.message} onRetry={refresh} />;
  if (!data) return <Spinner />;

  async function save(body: Record<string, unknown>, ok: string) {
    setBusy(true);
    try {
      const next = await api<Omit<PolicyResp, "defaults" | "limits">>("PUT", `${base}/ai-policy`, body);
      setData((cur) => (cur ? { ...cur, ...next } : cur));
      toast(ok);
      return next;
    } catch (e) {
      toast((e as ApiError).message, "err");
      return null;
    } finally {
      setBusy(false);
    }
  }

  const guideDirty = guide !== data.guideText;
  const declDirty = intro !== data.declaration.intro || askTools !== data.declaration.askTools || askDetails !== data.declaration.askDetails || options.join("\n") !== data.declaration.options.join("\n");
  const cleanOptions = options.map((o) => o.trim()).filter(Boolean);
  const rows = decls.data?.students ?? [];
  const declared = rows.filter((r) => r.declaration);

  function downloadCsv() {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [["Name", "Class", "Class no.", "Group", "Declared", "Choices", "Tools", "How AI was used"].map(esc).join(",")];
    for (const r of rows) {
      const d = r.declaration;
      lines.push([r.name, r.class, r.classNo, r.groupName, d ? fmtTime(d.updatedAt) : "Not yet", d ? d.choices.join(" | ") : "", d?.tools ?? "", d?.details ?? ""].map(esc).join(","));
    }
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${session.title.replace(/[^\w\- ]+/g, "").trim() || "session"} - AI-use declarations.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="space-y-6">
      <section className="card space-y-3">
        <WorkspaceHeading icon="spark">Using AI responsibly: student guidance page</WorkspaceHeading>
        <p className="text-sm text-slate-600">
          A page of best practices students can read in their workspace. {data.guideIsDraft ? "This is a draft to edit for your class." : "You have edited this guidance."} It stays hidden until you show it.
        </p>
        <VisibilitySwitch label="Guidance page" visible={data.guideVisible} disabled={busy || archived} onChange={(v) => save({ guideVisible: v }, v ? "Guidance page is now visible to students" : "Guidance page hidden")} />
        <RichTextArea label="Guidance text" value={guide} onChange={setGuide} maxLength={data.limits.guideMax} minHeight="min-h-80" disabled={archived} />
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy || archived || !guideDirty} onClick={() => save({ guideText: guide }, "Guidance saved")}>Save guidance</button>
          <button className="btn-ghost" disabled={busy || archived} onClick={async () => {
            if (!confirm("Replace this guidance with the original draft?")) return;
            const next = await save({ guideText: null }, "Draft guidance restored");
            if (next) setGuide(next.guideText);
          }}>Restore draft</button>
        </div>
      </section>

      <section className="card space-y-3">
        <WorkspaceHeading icon="task">AI-use declaration page</WorkspaceHeading>
        <p className="text-sm text-slate-600">Students tick the options that apply and can add which tools they used and how. Only you see their answers. The page stays hidden until you show it. If the first option begins with “I did not use”, students can’t combine it with other options.</p>
        <VisibilitySwitch label="Declaration page" visible={data.declarationVisible} disabled={busy || archived} onChange={(v) => save({ declarationVisible: v }, v ? "Declaration page is now visible to students" : "Declaration page hidden")} />
        <div>
          <label className="label" htmlFor="decl-intro">Introduction shown to students</label>
          <textarea id="decl-intro" className="input min-h-20" value={intro} maxLength={data.limits.introMax} disabled={archived} onChange={(e) => setIntro(e.target.value)} />
        </div>
        <fieldset className="space-y-2">
          <legend className="label">Options students can choose ({cleanOptions.length}/{data.limits.optionCount})</legend>
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-right text-xs text-slate-500">{i + 1}.</span>
              <input className="input" value={o} maxLength={data.limits.optionMax} disabled={archived} aria-label={`Option ${i + 1}`} onChange={(e) => setOptions((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))} />
              <button type="button" className="btn-ghost btn-sm" disabled={archived || i === 0} aria-label={`Move option ${i + 1} up`} onClick={() => setOptions((cur) => { const n = [...cur]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })}>↑</button>
              <button type="button" className="btn-ghost btn-sm text-rose-700" disabled={archived || options.length <= 1} aria-label={`Remove option ${i + 1}`} onClick={() => setOptions((cur) => cur.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          <button type="button" className="btn-ghost btn-sm" disabled={archived || options.length >= data.limits.optionCount} onClick={() => setOptions((cur) => [...cur, ""])}>+ Add option</button>
        </fieldset>
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5 accent-blue-700" checked={askTools} disabled={archived} onChange={(e) => setAskTools(e.target.checked)} />
          <span>Ask which AI tools they used</span>
        </label>
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5 accent-blue-700" checked={askDetails} disabled={archived} onChange={(e) => setAskDetails(e.target.checked)} />
          <span>Ask students to describe how they used AI</span>
        </label>
        <p className="text-xs text-slate-500">Changing an option’s wording doesn’t change answers already given; students who declared earlier keep their original choices until they update.</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy || archived || !declDirty || !cleanOptions.length} onClick={async () => {
            const next = await save({ declaration: { intro, options: cleanOptions, askTools, askDetails } }, "Declaration options saved");
            if (next) setOptions(next.declaration.options);
          }}>Save declaration options</button>
          <button className="btn-ghost" disabled={busy || archived} onClick={async () => {
            if (!confirm("Replace the declaration options with the original draft?")) return;
            const next = await save({ declaration: null }, "Draft options restored");
            if (next) { setIntro(next.declaration.intro); setOptions(next.declaration.options); setAskTools(next.declaration.askTools); setAskDetails(next.declaration.askDetails); }
          }}>Restore draft options</button>
        </div>
      </section>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <WorkspaceHeading icon="entries">Student declarations</WorkspaceHeading>
          <button className="btn-ghost btn-sm" disabled={!rows.length} onClick={downloadCsv}>Download CSV</button>
        </div>
        <p className="text-sm text-slate-600">{declared.length} of {rows.length} students have declared.</p>
        {decls.error && !decls.data && <ErrorBox message={decls.error.message} onRetry={decls.refresh} />}
        {!decls.data && !decls.error && <Spinner />}
        {decls.data && !rows.length && <Empty>No students have joined yet.</Empty>}
        {!!rows.length && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[42rem] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="py-2 pr-3">Student</th><th className="py-2 pr-3">Group</th><th className="py-2 pr-3">Declared</th><th className="py-2 pr-3">Tools and details</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 align-top">
                    <td className="py-2 pr-3"><b className="text-slate-900">{r.name}</b><div className="text-xs text-slate-500">{r.class} · No. {r.classNo}</div></td>
                    <td className="py-2 pr-3 text-slate-700">{r.groupName}</td>
                    <td className="py-2 pr-3">
                      {r.declaration ? (
                        <>
                          <ul className="list-disc space-y-0.5 pl-4 text-slate-800">{r.declaration.choices.map((c) => <li key={c}>{c}</li>)}</ul>
                          <div className="mt-1 text-xs text-slate-500">{fmtTime(r.declaration.updatedAt)}</div>
                        </>
                      ) : <span className="text-slate-500">Not yet</span>}
                    </td>
                    <td className="py-2 pr-3 text-slate-700">
                      {r.declaration?.tools && <div><span className="text-xs font-semibold text-slate-500">Tools:</span> {r.declaration.tools}</div>}
                      {r.declaration?.details && <p className="mt-1 whitespace-pre-wrap break-words">{r.declaration.details}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
