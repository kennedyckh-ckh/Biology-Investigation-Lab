"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "@/lib/client/api";
import { EnlargeView, Field, useToast } from "@/components/ui";
import {
  LIMITS, PART_TITLES, QUESTION_TYPES, TAGS, DEFAULT_CRITIQUE_PROMPTS, DEFAULT_PROMPTS_BY_PART, DEFAULT_TAGS_BY_PART,
  defaultHintRecords, isAnswerable, isGraded,
  type GuidingQuestion, type InstructionFile, type QuestionType,
} from "@/lib/constants";
import { partIcon, WorkspaceHeading, WorkspaceIcon } from "@/components/workspace-icon";
import { RichTextArea } from "@/components/rich-text";
import type { SessionDetail, PartCfg } from "./types";

export function Setup({ session, onSaved }: { session: SessionDetail; onSaved: () => void }) {
  const archived = session.status === "archived";
  return (
    <div className="space-y-6">
      {session.source && (
        <div className="rounded-xl bg-violet-50 p-4 text-sm text-violet-950">
          Imported from the Teacher Educator template <b>“{session.source.title}”</b> (version {session.source.importedVersion}). This session is your own copy; edits here never change the original.
          {session.source.currentVersion !== null && session.source.currentVersion !== session.source.importedVersion && <span className="ml-1 text-amber-700">The master has since been updated (v{session.source.currentVersion}); import it again for a new session if you want the changes.</span>}
          {session.pedagogyNotes && (
            <details className="mt-2">
              <summary className="cursor-pointer font-semibold">Pedagogical notes from your Teacher Educator</summary>
              <p className="mt-2 whitespace-pre-wrap">{session.pedagogyNotes}</p>
            </details>
          )}
        </div>
      )}
      <SessionSettings session={session} onSaved={onSaved} disabled={archived} />
      <PartsSetup session={session} onSaved={onSaved} disabled={archived} />
    </div>
  );
}

/**
 * The part, task and stage-settings editors. Teachers use them in a session's Setup tab; Teacher Educators use the
 * same editors on a template (its hidden design session), so both see exactly the same task instruction tools.
 */
export function PartsSetup({ session, onSaved, disabled = false, forTemplate = false }: { session: SessionDetail; onSaved: () => void; disabled?: boolean; forTemplate?: boolean }) {
  return <>
    <ImportInstructions sessionId={session.id} onSaved={onSaved} disabled={disabled} />
    {session.parts.map((p) => (
      <PartEditor key={p.part} sessionId={session.id} cfg={p} onSaved={onSaved} disabled={disabled}
        stageSettings={<StageSettings session={session} cfg={p} onSaved={onSaved} disabled={disabled} forTemplate={forTemplate} />} />
    ))}
  </>;
}

function ImportInstructions({ sessionId, onSaved, disabled }: { sessionId: number; onSaved: () => void; disabled: boolean }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<{ tasks: number; questions: number } | null>(null);
  const [inputVersion, setInputVersion] = useState(0);

  async function runImport() {
    if (!file) return;
    if (!confirm("Import this Word file? It will replace the overview, tasks and guiding questions in Parts 1–3 of this session. Entries, students and stage settings are kept. Attached diagrams and PDFs are not in a Word file, so re-attach them afterwards.")) return;
    setBusy(true);
    setError("");
    setSummary(null);
    try {
      const res = await fetch(`/api/teacher/sessions/${sessionId}/import-instructions`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "X-Instruction-Filename": encodeURIComponent(file.name) },
        body: file,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || `Import failed (${res.status}).`);
      setSummary(body.summary);
      setFile(null);
      setInputVersion((n) => n + 1);
      toast(`Imported ${body.summary.tasks} tasks and ${body.summary.questions} questions`);
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The file could not be imported.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-3 border-dashed">
      <WorkspaceHeading icon="upload">Set up from a Word file</WorkspaceHeading>
      <p className="text-sm text-slate-600">
        Upload a <b>.docx</b> downloaded from this system’s <b>Export → Instructions &amp; questions (Word)</b>. It rebuilds Parts 1–3, task blocks, guiding questions, choices, formats and answer keys. Student work and stage settings are not changed. Diagrams and PDFs stay as they are or need re-attaching.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input key={inputVersion} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="input min-w-0 max-w-sm" disabled={disabled || busy}
          aria-label="Choose a Word instructions file"
          onChange={(e) => {
            const selected = e.target.files?.[0] ?? null;
            const badType = selected && !/\.docx$/i.test(selected.name);
            setFile(badType ? null : selected);
            setError(badType ? "Choose a .docx file." : "");
            setSummary(null);
          }} />
        <button type="button" className="btn-accent" disabled={!file || disabled || busy} onClick={runImport}>
          {busy ? "Importing…" : "Import and set up"}
        </button>
      </div>
      {summary && <p className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900" role="status">Imported {summary.tasks} task{summary.tasks === 1 ? "" : "s"} and {summary.questions} guiding question{summary.questions === 1 ? "" : "s"}. Check the parts below.</p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    </section>
  );
}

function SessionSettings({ session, onSaved, disabled }: { session: SessionDetail; onSaved: () => void; disabled: boolean }) {
  const toast = useToast();
  const [title, setTitle] = useState(session.title);
  const [criteria, setCriteria] = useState(session.aiCriteria);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api("PATCH", `/teacher/sessions/${session.id}`, { title, aiCriteria: criteria });
      toast("Session settings saved");
      onSaved();
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally {
      setBusy(false);
    }
  }
  return <section className="card space-y-4">
    <WorkspaceHeading icon="settings">Session settings</WorkspaceHeading>
    <Field label="Session title">
      <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy || disabled} maxLength={150} />
    </Field>
    <Field label="Criteria for AI analysis" hint="What should the AI look for? It always prioritises divergent findings, uncontrolled variables, evidence-to-claim gaps and misconceptions.">
      <textarea className="input min-h-20" value={criteria} onChange={(e) => setCriteria(e.target.value)} disabled={busy || disabled} maxLength={2000} />
    </Field>
    <button className="btn-primary" disabled={busy || disabled} onClick={save}>Save session settings</button>
  </section>;
}

function StageSettings({ session, cfg, onSaved, disabled, forTemplate }: { session: SessionDetail; cfg: PartCfg; onSaved: () => void; disabled: boolean; forTemplate: boolean }) {
  const toast = useToast();
  const [prompts, setPrompts] = useState(cfg.critiquePrompts);
  const [tags, setTags] = useState(cfg.entryTags.join("\n"));
  const [tagsEdited, setTagsEdited] = useState(false);
  const [hints, setHints] = useState(cfg.tagHints);
  const [hintsEdited, setHintsEdited] = useState(false);
  const [hintTag, setHintTag] = useState("");
  const tagList = [...new Set(tags.split(/\r?\n/).map((tag) => tag.trim()).filter(Boolean))];
  const activeHintTag = tagList.includes(hintTag) ? hintTag : tagList[0] ?? "";
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(cfg.stageSettingsEnabled !== false);
  const [hintsVisible, setHintsVisible] = useState(cfg.tagHintsVisible);
  useEffect(() => { setEnabled(cfg.stageSettingsEnabled !== false); setHintsVisible(cfg.tagHintsVisible); }, [cfg.stageSettingsEnabled, cfg.tagHintsVisible]);

  async function toggleStageSettings(next: boolean) {
    setBusy(true);
    try {
      await api("PATCH", `/teacher/sessions/${session.id}/parts/${cfg.part}/settings`, { stageSettingsEnabled: next });
      setEnabled(next);
      toast(next ? `Stage settings are on for Part ${cfg.part}` : `Stage settings are off for Part ${cfg.part}`);
      onSaved();
    } catch (e) { toast((e as ApiError).message, "err"); }
    finally { setBusy(false); }
  }
  async function toggleHintsVisible(next: boolean) {
    setBusy(true);
    try {
      await api("PUT", `/teacher/sessions/${session.id}/parts/${cfg.part}/tag-hints/visibility`, { visible: next });
      setHintsVisible(next);
      toast(next ? `Part ${cfg.part} hints are visible to students` : `Part ${cfg.part} hints are hidden`);
      onSaved();
    } catch (e) { toast((e as ApiError).message, "err"); }
    finally { setBusy(false); }
  }

  function updatePrompt(key: string, update: { label?: string; enabled?: boolean }) {
    setPrompts((ps) => ps.map((p) => p.key === key ? { ...p, ...update } : p));
  }
  async function save() {
    setBusy(true);
    try {
      const saved = await api<SessionDetail>("PATCH", `/teacher/sessions/${session.id}/parts/${cfg.part}/settings`, {
        critiquePrompts: prompts,
        ...(tagsEdited ? { entryTags: tags.split(/\r?\n/).map((tag) => tag.trim()).filter(Boolean) } : {}),
        ...(tagsEdited || hintsEdited ? { tagHints: hints.filter(({ tag }) => tagList.includes(tag)) } : {}),
      });
      const savedPart = saved.parts.find((p) => p.part === cfg.part)!;
      setPrompts(savedPart.critiquePrompts);
      setTags(savedPart.entryTags.join("\n"));
      setTagsEdited(false);
      setHints(savedPart.tagHints);
      setHintsEdited(false);
      toast(`Part ${cfg.part} stage settings saved`);
      onSaved();
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally {
      setBusy(false);
    }
  }
  if (!enabled) return (
    <section className="rounded-lg border border-slate-200 bg-slate-50 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-800"><WorkspaceIcon name="settings" />Stage settings are off for Part {cfg.part}</h4>
          <p className="mt-1 text-xs text-slate-600">Students will not see the peer critique prompts or the entry-tag hints for this part. Entry tags stay available so students can still label their work.</p>
        </div>
        <button type="button" className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => toggleStageSettings(true)}>Enable stage settings</button>
      </div>
    </section>
  );

  return (
    <details className="rounded-lg border border-blue-200 bg-blue-50/65 p-3 sm:p-4" open>
      <summary className="cursor-pointer text-sm font-semibold text-blue-950">
        <span className="ml-1 inline-flex items-center gap-2 align-middle"><WorkspaceIcon name="settings" />Stage settings: critique prompts, entry tags and hints</span>
      </summary>
      <div className="mt-3 flex justify-end">
        <button type="button" className="btn-ghost btn-sm text-rose-700" disabled={busy || disabled} onClick={() => toggleStageSettings(false)}>Turn off stage settings</button>
      </div>
      <div className="mt-1 space-y-4">
      <fieldset className="min-w-0" disabled={busy || disabled} aria-describedby={`critique-prompts-help-${cfg.part}`}>
        <legend className="label">Peer critique prompts for Part {cfg.part}</legend>
        <p id={`critique-prompts-help-${cfg.part}`} className="mb-2 text-xs text-slate-600">
          These prompts appear only on shared work from this stage. Untick a prompt to hide it without removing previous critiques. Clear a built-in label to restore its original wording.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {prompts.map((p, i) => (
            <div key={p.key} className="flex min-w-0 items-center gap-1 rounded-lg border border-slate-200 p-1.5">
              <label className="flex h-11 w-11 shrink-0 items-center justify-center">
                <span className="sr-only">Use prompt {i + 1}</span>
                <input type="checkbox" checked={p.enabled} onChange={(e) => updatePrompt(p.key, { enabled: e.target.checked })} />
              </label>
              <input
                className="input min-h-11 min-w-0"
                aria-label={`Prompt ${i + 1} label`}
                value={p.label}
                onChange={(e) => updatePrompt(p.key, { label: e.target.value })}
                maxLength={LIMITS.critiqueLabelMax}
              />
            </div>
          ))}
        </div>
        <button type="button" className="btn-ghost btn-sm mt-2" disabled={prompts.length >= LIMITS.critiquePromptCount} onClick={() => {
          setPrompts((current) => [...current, { key: crypto.randomUUID(), label: "", enabled: true }]);
        }}>Add critique prompt</button>
        {prompts.some((p) => !cfg.critiquePrompts.some((saved) => saved.key === p.key)) && (
          <button type="button" className="btn-ghost btn-sm mt-2 ml-2" onClick={() => setPrompts((current) => current.filter((p) => cfg.critiquePrompts.some((saved) => saved.key === p.key)))}>
            Discard new prompts
          </button>
        )}
        <button type="button" className="btn-ghost btn-sm mt-2 ml-2" disabled={busy || disabled}
          onClick={() => setPrompts((DEFAULT_PROMPTS_BY_PART[cfg.part] ?? DEFAULT_CRITIQUE_PROMPTS).map((p) => ({ ...p })))}>
          Restore Part {cfg.part} default prompts
        </button>
      </fieldset>
      <details className="rounded-lg border border-blue-100 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold">Customise entry tags</summary>
        <div className="mt-3 space-y-2">
          <Field label={`Entry tags for Part ${cfg.part}`} hint="Enter one tag per line. This list applies only to this stage. Existing entries keep their original tags.">
            <textarea className="input min-h-[140px]" rows={6} value={tags} onChange={(e) => { setTags(e.target.value); setTagsEdited(true); }} disabled={busy || disabled} />
          </Field>
          <button type="button" className="btn-ghost btn-sm" onClick={() => { setTags((DEFAULT_TAGS_BY_PART[cfg.part] ?? TAGS).join("\n")); setTagsEdited(true); }} disabled={busy || disabled}>
            Restore Part {cfg.part} default tags
          </button>
        </div>
      </details>
      <details className="rounded-lg border border-blue-100 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold text-blue-900">{cfg.part === 1 ? "Design entry-tag hints" : `Part ${cfg.part} entry-tag hints`}</summary>
        <div className="mt-3 space-y-3">
          <p className="text-sm text-slate-600">Write a short definition, example or question, then save your settings. {forTemplate ? `Hints are copied to each teacher's session.` : hintsVisible ? `Students can open these hints while Part ${cfg.part} is open.` : `Students cannot see these hints yet.`}</p>
          {!forTemplate && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`btn-sm ${hintsVisible ? "btn-ghost" : "btn-primary"}`} disabled={busy || disabled} onClick={() => toggleHintsVisible(!hintsVisible)}>
                {hintsVisible ? "Hide hints from students" : "Show hints to students"}
              </button>
              <button type="button" className="btn-ghost btn-sm" disabled={busy || disabled} onClick={() => { setHints(defaultHintRecords(cfg.part)); setHintsEdited(true); }}>
                Load Part {cfg.part} default hints
              </button>
            </div>
          )}
          {activeHintTag ? (
            <>
              <Field label="Choose a tag">
                <select className="input max-w-sm" disabled={busy || disabled} value={activeHintTag} onChange={(e) => setHintTag(e.target.value)}>
                  {tagList.map((tag) => <option key={tag}>{tag}</option>)}
                </select>
              </Field>
              <Field label="Hint for the selected tag" hint="Leave this blank if you don’t want a hint for this tag.">
                <textarea className="input min-h-24" disabled={busy || disabled} maxLength={LIMITS.designHintMax}
                  value={hints.find((h) => h.tag === activeHintTag)?.hint ?? ""}
                  placeholder={cfg.part === 1 ? "Example: The independent variable is what you deliberately change." : cfg.part === 2 ? "Example: Record what you see, not what you expected to see." : "Example: A limitation is a feature of the method that reduces confidence in the conclusion."}
                  onChange={(e) => {
                    const text = e.target.value;
                    setHints((current) => [...current.filter(({ tag }) => tag !== activeHintTag), { tag: activeHintTag, hint: text }]);
                    setHintsEdited(true);
                  }} />
              </Field>
              <p className="text-xs text-slate-500">{hints.filter(({ tag, hint }) => tagList.includes(tag) && hint.trim()).length} tags with hints.</p>
            </>
          ) : <p className="text-sm text-slate-600">Add an entry tag before writing a hint.</p>}
        </div>
      </details>
      <button className="btn-primary btn-sm" disabled={busy || disabled} onClick={save}>{busy ? "Saving…" : `Save Part ${cfg.part} stage settings`}</button>
      </div>
    </details>
  );
}

type AttachmentVariant = "file" | "taskDiagram" | "taskPdf" | "partDiagram";
const VARIANTS: Record<AttachmentVariant, { legend: string; help: string; accept?: string; noun: string; icon?: "diagram" | "task"; uploaded: string; removed: string }> = {
  file: { legend: "Shared part file", help: "Any file type, up to 500 MB. Students download it from the part's shared resources.", noun: "file", uploaded: "Instruction file uploaded", removed: "Instruction file removed" },
  partDiagram: { legend: "Shared part diagram (optional)", help: "PNG, JPEG, WebP or GIF, up to 500 MB. Shown with the part's shared resources, and students can enlarge it.", accept: "image/png,image/jpeg,image/webp,image/gif", noun: "diagram", icon: "diagram", uploaded: "Part diagram uploaded", removed: "Part diagram removed" },
  taskDiagram: { legend: "Task diagram (optional)", help: "PNG, JPEG, WebP or GIF, up to 500 MB. Students can enlarge the diagram without leaving the task.", accept: "image/png,image/jpeg,image/webp,image/gif", noun: "diagram", icon: "diagram", uploaded: "Task diagram uploaded", removed: "Task diagram removed" },
  taskPdf: { legend: "Task PDF (optional)", help: "A PDF worksheet, protocol or reading, up to 500 MB. Students can open it in the browser or download it.", accept: "application/pdf,.pdf", noun: "PDF", icon: "task", uploaded: "Task PDF attached", removed: "Task PDF removed" },
};

function InstructionAttachment({ sessionId, part, initial, onSaved, disabled, taskId, taskNumber, beforeUpload, uploadBlocked, variant = taskId ? "taskDiagram" : "file" }: {
  sessionId: number; part: number; initial: InstructionFile | null; onSaved: () => void; disabled: boolean; taskId?: string; taskNumber?: number;
  beforeUpload?: () => Promise<boolean>; uploadBlocked?: boolean; variant?: AttachmentVariant;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const [inputVersion, setInputVersion] = useState(0);
  const toast = useToast();
  const v = VARIANTS[variant];
  const endpoint = `/teacher/sessions/${sessionId}/parts/${part}${
    variant === "file" ? "/attachment" : variant === "partDiagram" ? "/diagram" : variant === "taskDiagram" ? `/tasks/${taskId}/attachment` : `/tasks/${taskId}/pdf`}`;
  const resource = v.noun;
  const busy = progress !== null || removing || preparing;
  const isImage = variant === "taskDiagram" || variant === "partDiagram";
  const where = taskNumber ? `Task ${taskNumber}` : `Part ${part}`;

  async function upload() {
    if (!file || busy || uploadBlocked) return;
    setError("");
    if (beforeUpload) {
      setPreparing(true);
      const ready = await beforeUpload();
      setPreparing(false);
      if (!ready) return;
    }
    setProgress(0);
    const request = new XMLHttpRequest();
    request.open("PUT", `/api${endpoint}`);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.setRequestHeader("X-Instruction-Filename", encodeURIComponent(file.name));
    request.upload.onprogress = (e) => { if (e.lengthComputable) setProgress(Math.min(100, Math.round(e.loaded / e.total * 100))); };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        setFile(null);
        setInputVersion((n) => n + 1);
        toast(v.uploaded);
        onSaved();
      } else {
        let message = `Upload failed (${request.status}).`;
        try { message = JSON.parse(request.responseText).message || message; } catch { /* gateway response */ }
        setError(message);
      }
      setProgress(null);
    };
    request.onerror = () => { setError("The upload did not finish. Check your connection and try again."); setProgress(null); };
    request.send(file);
  }

  async function remove() {
    setRemoving(true);
    setError("");
    try {
      await api("DELETE", endpoint);
      toast(v.removed);
      onSaved();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="label"><span className="inline-flex items-center gap-2">{v.icon && <WorkspaceIcon name={v.icon} />}{v.legend}</span></legend>
      <p className="text-xs text-slate-600">{v.help}</p>
      {initial && (isImage && initial.previewUrl
        ? <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={initial.previewUrl} alt="" className="h-14 w-auto max-w-[8rem] rounded border border-slate-200 object-contain" />
          <span className="break-all">{initial.name}</span>
          <EnlargeView title={`${where} diagram`} label="Enlarge diagram">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={initial.previewUrl} alt={`${where} diagram: ${initial.name}`} className="mx-auto h-auto max-h-[68dvh] max-w-full object-contain" />
          </EnlargeView>
        </div>
        : <p className="text-sm"><a className="break-all text-blue-700 underline" href={initial.previewUrl ?? initial.url} download={variant === "file" && !initial.previewUrl} target={variant === "taskPdf" || initial.previewUrl ? "_blank" : undefined} rel="noopener noreferrer">{initial.name}</a>
          <span className="ml-2 text-xs text-slate-500">{formatBytes(initial.size)}</span></p>)}
      {(!disabled || busy) && (
        <div className="flex flex-wrap items-center gap-2">
          <input key={inputVersion} type="file" aria-label={`Choose ${resource} for ${where}`} accept={v.accept} className="input min-w-0 max-w-sm" disabled={busy || disabled} onChange={(e) => {
            const selected = e.target.files?.[0] ?? null;
            const tooBig = selected && (selected.size > LIMITS.instructionFileBytes || selected.size === 0);
            const notPdf = variant === "taskPdf" && selected && !/\.pdf$/i.test(selected.name) && selected.type !== "application/pdf";
            setFile(tooBig || notPdf ? null : selected);
            setError(tooBig ? "Choose a non-empty file no larger than 500 MB." : notPdf ? "Choose a PDF file." : "");
            if (tooBig || notPdf) e.target.value = "";
          }} />
          <button type="button" className="btn-ghost btn-sm" disabled={!file || busy || disabled || uploadBlocked} onClick={upload}>
            <WorkspaceIcon name="upload" />{preparing ? "Saving part…" : beforeUpload ? `Save part and upload ${resource}` : initial ? `Replace ${resource}` : `Upload ${resource}`}
          </button>
          {initial && <button type="button" className="btn-ghost btn-sm text-rose-700" disabled={busy || disabled} onClick={remove}>Remove {resource}</button>}
        </div>
      )}
      {uploadBlocked && file && <p className="text-xs text-slate-600">Complete the task instructions before saving the part and uploading.</p>}
      {progress !== null && <div role="status" className="text-sm">Uploading: {progress}%<progress aria-label="Upload progress" className="ml-2 align-middle" value={progress} max={100} /></div>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    </fieldset>
  );
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function PartEditor({ sessionId, cfg, onSaved, disabled, stageSettings }: { sessionId: number; cfg: PartCfg; onSaved: () => void; disabled: boolean; stageSettings: ReactNode }) {
  const toast = useToast();
  const [title, setTitle] = useState(cfg.title.replace(/^Part \d+:\s*/, ""));
  const [entryMode, setEntryMode] = useState<"group" | "individual">(cfg.entryMode);
  const [entriesEnabled, setEntriesEnabled] = useState(cfg.entriesEnabled !== false);
  const [instructions, setInstructions] = useState(cfg.instructions);
  const [blocks, setBlocks] = useState(cfg.instructionBlocks);
  const [link, setLink] = useState(cfg.webLink);
  const [qs, setQs] = useState<GuidingQuestion[]>(cfg.questions.map((q) => ({ ...q, options: q.options ? [...q.options] : undefined, correct: q.correct ? [...q.correct] : undefined })));
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const preSaveCfg = useRef<PartCfg | null>(null);
  useEffect(() => {
    if (!dirty && cfg !== preSaveCfg.current) {
      preSaveCfg.current = null;
      setTitle(cfg.title.replace(/^Part \d+:\s*/, ""));
      setEntryMode(cfg.entryMode);
      setEntriesEnabled(cfg.entriesEnabled !== false);
      setInstructions(cfg.instructions);
      setBlocks(cfg.instructionBlocks);
      setLink(cfg.webLink);
      setQs(cfg.questions.map((q) => ({ ...q, options: q.options ? [...q.options] : undefined, correct: q.correct ? [...q.correct] : undefined })));
    }
  }, [cfg, dirty]);
  const touch = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setDirty(true);
  };
  async function save(forUpload = false) {
    setBusy(true);
    try {
      const result = await api<{ parts: PartCfg[] }>("PUT", `/teacher/sessions/${sessionId}/parts/${cfg.part}`, {
        title: title.trim(), entryMode, entriesEnabled, instructions,
        instructionBlocks: blocks.map(({ id, title, text, webLink, questions }) => ({ id, title, text, webLink, questions: questions.filter((q) => q.text.trim()) })),
        webLink: link, questions: qs.filter((q) => q.text.trim()),
      });
      const saved = result.parts.find((p) => p.part === cfg.part)!;
      preSaveCfg.current = cfg;
      setTitle(saved.title.replace(/^Part \d+:\s*/, ""));
      setEntryMode(saved.entryMode);
      setEntriesEnabled(saved.entriesEnabled !== false);
      setInstructions(saved.instructions);
      setBlocks(saved.instructionBlocks);
      setLink(saved.webLink);
      setQs(saved.questions.map((q) => ({ ...q, options: q.options ? [...q.options] : undefined, correct: q.correct ? [...q.correct] : undefined })));
      setDirty(false);
      if (!forUpload) toast(`Part ${cfg.part} saved`);
      await onSaved();
      return true;
    } catch (e) {
      toast((e as ApiError).message, "err");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card space-y-4">
      <div className="flex items-center justify-between">
        <WorkspaceHeading icon={partIcon(cfg.part)}>Part {cfg.part}: {title.trim() || PART_TITLES[cfg.part].replace(/^Part \d+:\s*/, "")}</WorkspaceHeading>
        {dirty && <span className="badge bg-amber-100 text-amber-800">Unsaved changes</span>}
      </div>
      {stageSettings}
      <div className="grid gap-3 rounded-xl border border-blue-100 bg-white p-3 sm:grid-cols-2">
        <Field label="Part name" hint={`Students see this instead of the default “${PART_TITLES[cfg.part]}”. Leave it blank to use the default.`}>
          <input className="input" value={title} onChange={(e) => touch(setTitle)(e.target.value)} disabled={disabled || busy} maxLength={120} placeholder={PART_TITLES[cfg.part].replace(/^Part \d+:\s*/, "")} />
        </Field>
        <Field label="Who writes the entries?" hint="Only used when entries are on. Individual: each student sees and submits only their own work; group entries and group submission are turned off.">
          <select className="input" value={entryMode} onChange={(e) => touch(setEntryMode)(e.target.value === "individual" ? "individual" : "group")} disabled={disabled || busy || !entriesEnabled}>
            <option value="group">Group entries (shared with the group)</option>
            <option value="individual">Individual entries (private to each student)</option>
          </select>
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/60 p-2.5 sm:col-span-2">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-blue-950">{entriesEnabled ? "Entries are on for this part" : "Questions only — entries are off"}</div>
            <p className="mt-0.5 text-xs text-slate-600">{entriesEnabled ? "Students write group or individual entries and submit them. Turn this off if this part should only ask the guiding questions." : "Students only answer the guiding questions. Entry cards, group submission and “Submit my work” are hidden for this part."}</p>
          </div>
          <button type="button" className={`btn-sm ${entriesEnabled ? "btn-ghost" : "btn-primary"}`} disabled={disabled || busy} onClick={() => touch(setEntriesEnabled)(!entriesEnabled)}>
            {entriesEnabled ? "Turn off entries" : "Turn on entries"}
          </button>
        </div>
      </div>
      <HintChatSetup sessionId={sessionId} part={cfg.part} chat={cfg.chat} onSaved={onSaved} disabled={disabled || busy} />
      <Field label="Part overview" hint="Optional. Students see this before the numbered tasks. Select text, then use the toolbar to format it.">
        <RichTextArea label={`Part ${cfg.part} overview`} value={instructions} onChange={touch(setInstructions)} disabled={disabled || busy} maxLength={LIMITS.instructionTextMax} minHeight="min-h-[110px]" />
      </Field>
      <div className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3 sm:p-4">
        <WorkspaceHeading as="h4" icon="task">Task instruction blocks</WorkspaceHeading>
        <p className="text-xs text-slate-600">Add separate tasks and arrange them in the order students should follow.</p>
        <ol className="space-y-3">
          {blocks.map((block, i) => (
            <li key={block.id} className="space-y-3 rounded-lg border border-blue-100 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="badge bg-blue-100 text-blue-900">Task {i + 1}</span>
                <div className="flex flex-wrap gap-1">
                  {([-1, 1] as const).map((d) => (
                    <button key={d} type="button" className="btn-ghost btn-sm" aria-label={`Move task ${i + 1} ${d < 0 ? "up" : "down"}`} disabled={disabled || busy || !blocks[i + d]} onClick={() => {
                      const next = blocks.slice();
                      [next[i], next[i + d]] = [next[i + d], next[i]];
                      touch(setBlocks)(next);
                    }}>{d < 0 ? "↑" : "↓"}</button>
                  ))}
                  <button type="button" className="btn-ghost btn-sm text-rose-700" aria-label={`Remove task ${i + 1}`} disabled={disabled || busy} onClick={() => touch(setBlocks)(blocks.filter((_, j) => j !== i))}>Remove</button>
                </div>
              </div>
              <Field label="Task heading (optional)">
                <input className="input" aria-label={`Task ${i + 1} heading`} value={block.title} disabled={disabled || busy} maxLength={LIMITS.instructionTitleMax} onChange={(e) => touch(setBlocks)(blocks.map((b, j) => j === i ? { ...b, title: e.target.value } : b))} />
              </Field>
              <Field label="Task instructions" hint="Select text, then use the toolbar for bold, underline, text size or bullet points.">
                <RichTextArea label={`Task ${i + 1} instructions`} value={block.text} disabled={disabled || busy} maxLength={LIMITS.instructionTextMax} onChange={(text) => touch(setBlocks)(blocks.map((b, j) => j === i ? { ...b, text } : b))} />
              </Field>
              <div className="rounded-lg border border-blue-100 bg-blue-50/70 p-3">
                <QuestionList questions={block.questions} taskNumber={i + 1} disabled={disabled || busy} onChange={(questions) => touch(setBlocks)(blocks.map((b) => b.id === block.id ? { ...b, questions } : b))} sessionId={sessionId} part={cfg.part} questionChats={cfg.questionChats} onSaved={onSaved} />
              </div>
              <Field label="Task external link (optional)">
                <input className="input" aria-label={`Task ${i + 1} external link`} value={block.webLink} disabled={disabled || busy} placeholder="https://…" maxLength={500} onChange={(e) => touch(setBlocks)(blocks.map((b) => b.id === block.id ? { ...b, webLink: e.target.value } : b))} />
              </Field>
              <div className="rounded-lg border border-blue-100 bg-slate-50 p-3">
                <InstructionAttachment sessionId={sessionId} part={cfg.part} taskId={block.id} taskNumber={i + 1}
                  initial={cfg.instructionBlocks.find((b) => b.id === block.id)?.attachment ?? null} onSaved={onSaved} disabled={disabled || busy}
                  beforeUpload={cfg.instructionBlocks.some((b) => b.id === block.id) ? undefined : () => save(true)}
                  uploadBlocked={!cfg.instructionBlocks.some((b) => b.id === block.id) && blocks.some((b) => !b.text.trim())} />
              </div>
              <div className="rounded-lg border border-blue-100 bg-slate-50 p-3">
                <InstructionAttachment sessionId={sessionId} part={cfg.part} taskId={block.id} taskNumber={i + 1} variant="taskPdf"
                  initial={cfg.instructionBlocks.find((b) => b.id === block.id)?.pdf ?? null} onSaved={onSaved} disabled={disabled || busy}
                  beforeUpload={cfg.instructionBlocks.some((b) => b.id === block.id) ? undefined : () => save(true)}
                  uploadBlocked={!cfg.instructionBlocks.some((b) => b.id === block.id) && blocks.some((b) => !b.text.trim())} />
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className="btn-ghost btn-sm" disabled={disabled || busy || blocks.length >= LIMITS.instructionBlockCount} onClick={() => touch(setBlocks)([...blocks, { id: crypto.randomUUID(), title: "", text: "", webLink: "", questions: [] }])}>+ Add task block</button>
        {blocks.some((b) => !b.text.trim()) && <p className="text-xs text-slate-600">Fill in the instructions for every task or remove blank tasks before saving.</p>}
      </div>
      <details className="rounded-lg border border-slate-200 p-3" open={!!(cfg.webLink || cfg.diagram || cfg.attachment) || undefined}>
        <summary className="cursor-pointer text-sm font-semibold">Shared part resources (optional)</summary>
        <div className="mt-3 space-y-4">
          <p className="text-xs text-slate-600">These resources apply to the whole of Part {cfg.part}. Students see them under the part overview, above the tasks.</p>
          <Field label="Shared part web link (optional)" hint="Save the part to apply a new or changed link.">
            <input className="input" value={link} placeholder="https://…" onChange={(e) => touch(setLink)(e.target.value)} disabled={disabled || busy} maxLength={500} />
          </Field>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <InstructionAttachment sessionId={sessionId} part={cfg.part} variant="partDiagram" initial={cfg.diagram} onSaved={onSaved} disabled={disabled} />
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <InstructionAttachment sessionId={sessionId} part={cfg.part} initial={cfg.attachment} onSaved={onSaved} disabled={disabled} />
          </div>
        </div>
      </details>
      <QuestionList questions={qs} disabled={disabled || busy} onChange={touch(setQs)} sessionId={sessionId} part={cfg.part} questionChats={cfg.questionChats} onSaved={onSaved} />
      <button className="btn-primary" disabled={busy || disabled || !dirty || blocks.some((b) => !b.text.trim())} onClick={() => save()}>
        {busy ? "Saving…" : `Save Part ${cfg.part}`}
      </button>
    </section>
  );
}

function HintChatSetup({ sessionId, part, chat, onSaved, disabled }: { sessionId: number; part: number; chat: PartCfg["chat"]; onSaved: () => void; disabled: boolean }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [state, setState] = useState(chat);
  const [error, setError] = useState("");
  const [inputVersion, setInputVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [botName, setBotName] = useState(chat.botName || "Hint helper");
  useEffect(() => { setState(chat); setBotName(chat.botName || "Hint helper"); }, [chat]);
  const base = `/teacher/sessions/${sessionId}/parts/${part}/chat`;

  async function upload() {
    if (!file) return;
    setError("");
    setProgress(0);
    const request = new XMLHttpRequest();
    request.open("PUT", `/api${base}`);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.setRequestHeader("X-Instruction-Filename", encodeURIComponent(file.name));
    request.upload.onprogress = (e) => { if (e.lengthComputable) setProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        try { setState(JSON.parse(request.responseText).chat); } catch { /* ignore */ }
        setFile(null);
        setInputVersion((n) => n + 1);
        toast(`Part ${part} hint helper is on`);
        onSaved();
      } else {
        let message = `Upload failed (${request.status}).`;
        try { message = JSON.parse(request.responseText).message || message; } catch { /* gateway */ }
        setError(message);
      }
      setProgress(null);
    };
    request.onerror = () => { setError("The upload did not finish. Check your connection and try again."); setProgress(null); };
    request.send(file);
  }

  async function saveName() {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ chat: PartCfg["chat"] }>("PATCH", base, { name: botName.trim() });
      setState((cur) => ({ ...cur, botName: r.chat.botName }));
      toast("Bot name saved");
      onSaved();
    } catch (e) { setError((e as ApiError).message); }
    finally { setBusy(false); }
  }

  async function setEnabled(enabled: boolean) {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ chat: PartCfg["chat"] }>("PATCH", base, { enabled });
      setState(r.chat);
      toast(enabled ? `Part ${part} hint helper is on` : `Part ${part} hint helper is off`);
      onSaved();
    } catch (e) { setError((e as ApiError).message); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!confirm("Remove the hint helper's PDF and turn it off for this part?")) return;
    setBusy(true);
    setError("");
    try {
      await api("DELETE", base);
      setState({ enabled: false, name: "", size: 0, botName: "" });
      toast("Hint helper removed");
      onSaved();
    } catch (e) { setError((e as ApiError).message); }
    finally { setBusy(false); }
  }

  return (
    <details className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 sm:p-4" open={state.enabled || undefined}>
      <summary className="cursor-pointer text-sm font-semibold text-violet-950">
        <span className="ml-1 inline-flex items-center gap-2 align-middle"><WorkspaceIcon name="spark" />Hint chatbot for Part {part} (optional)</span>
      </summary>
      <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-violet-200 bg-white p-2.5">
          <label className="min-w-0 flex-1">
            <span className="label">Name this bot</span>
            <input className="input" value={botName} maxLength={40} disabled={disabled || busy} onChange={(e) => setBotName(e.target.value)} placeholder="e.g. Lab Assistant" />
          </label>
          <button type="button" className="btn-ghost btn-sm" disabled={disabled || busy || botName.trim() === (state.botName || "Hint helper")} onClick={saveName}>Save name</button>
        </div>
        <p className="text-xs leading-relaxed text-slate-600">
          Upload a PDF with the answers or your own notes. When a student asks for help, the helper finds the relevant part of the PDF and replies with a question that nudges them towards it. <b>It never gives, quotes or paraphrases the answer</b>, and students never see the PDF itself. It works without any AI key.
        </p>
        {state.name ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-violet-200 bg-white p-2.5 text-sm">
            <span className="min-w-0 break-all font-medium text-slate-800">{state.name}</span>
            <span className="text-xs text-slate-500">{formatBytes(state.size)}</span>
            <span className={`badge ${state.enabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{state.enabled ? "On for students" : "Off"}</span>
            <button type="button" className="btn-ghost btn-sm" disabled={disabled || busy} onClick={() => setEnabled(!state.enabled)}>{state.enabled ? "Turn off" : "Turn on"}</button>
            <button type="button" className="btn-ghost btn-sm text-rose-700" disabled={disabled || busy} onClick={remove}>Remove</button>
          </div>
        ) : <p className="text-sm text-slate-600">No PDF uploaded for this part yet.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <input key={inputVersion} type="file" accept="application/pdf,.pdf" aria-label={`Choose a hint PDF for Part ${part}`} className="input min-w-0 max-w-sm"
            disabled={disabled || progress !== null}
            onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              const notPdf = selected && !/\.pdf$/i.test(selected.name) && selected.type !== "application/pdf";
              setFile(!selected || notPdf ? null : selected);
              setError(notPdf ? "Choose a PDF file." : "");
            }} />
          <button type="button" className="btn-ghost btn-sm" disabled={!file || disabled || progress !== null} onClick={upload}>
            <WorkspaceIcon name="upload" />{state.name ? "Replace PDF" : "Upload PDF"}
          </button>
        </div>
        {progress !== null && <div role="status" className="text-sm">Uploading: {progress}%<progress aria-label="Hint PDF upload progress" className="ml-2 align-middle" value={progress} max={100} /></div>}
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      </div>
    </details>
  );
}

function QuestionChatBot({ sessionId, part, questionKey, chat, onSaved, disabled }: {
  sessionId: number; part: number; questionKey: string; chat?: PartCfg["questionChats"][number]; onSaved: () => void; disabled: boolean;
}) {
  const toast = useToast();
  const [current, setCurrent] = useState(chat);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [inputVersion, setInputVersion] = useState(0);
  useEffect(() => { setCurrent(chat); }, [chat]);
  const base = `/teacher/sessions/${sessionId}/parts/${part}/questions/${encodeURIComponent(questionKey)}/chat`;

  async function upload() {
    if (!file) return;
    setError("");
    setProgress(0);
    const request = new XMLHttpRequest();
    request.open("PUT", `/api${base}`);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.setRequestHeader("X-Instruction-Filename", encodeURIComponent(file.name));
    request.upload.onprogress = (e) => { if (e.lengthComputable) setProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        try { setCurrent(JSON.parse(request.responseText).chat); } catch { /* ignore */ }
        setFile(null);
        setInputVersion((n) => n + 1);
        toast("Hint bot attached to this question");
        onSaved();
      } else {
        let message = `Upload failed (${request.status}).`;
        try { message = JSON.parse(request.responseText).message || message; } catch { /* gateway */ }
        setError(message);
      }
      setProgress(null);
    };
    request.onerror = () => { setError("The upload did not finish. Check your connection and try again."); setProgress(null); };
    request.send(file);
  }

  async function remove() {
    setError("");
    try {
      await api("DELETE", base);
      setCurrent(undefined);
      toast("Question hint bot removed");
      onSaved();
    } catch (e) { setError((e as ApiError).message); }
  }

  return (
    <details className="mt-2 rounded-lg border border-violet-200 bg-violet-50/60 px-2.5 py-2">
      <summary className="cursor-pointer text-xs font-semibold text-violet-900">
        <span className="inline-flex items-center gap-1.5 align-middle"><WorkspaceIcon name="spark" />Hint bot for this question {current?.enabled ? "· on" : ""}</span>
      </summary>
      <div className="mt-2 space-y-2">
        <p className="text-[11px] leading-relaxed text-slate-600">Attach a PDF with the answer or notes for <b>this question</b>. Students get a nudging chat beside it, using the name of this part’s bot. It never gives the answer.</p>
        {current?.name ? (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="min-w-0 break-all font-medium text-slate-800">{current.name}</span>
            <span className="text-slate-500">{formatBytes(current.size)}</span>
            <button type="button" className="btn-ghost btn-sm text-rose-700" disabled={disabled} onClick={remove}>Remove</button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-1.5">
          <input key={inputVersion} type="file" accept="application/pdf,.pdf" aria-label="Choose a PDF for this question" className="input min-w-0 max-w-xs !py-1 text-xs" disabled={disabled || progress !== null}
            onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              const notPdf = selected && !/\.pdf$/i.test(selected.name) && selected.type !== "application/pdf";
              setFile(!selected || notPdf ? null : selected);
              setError(notPdf ? "Choose a PDF file." : "");
            }} />
          <button type="button" className="btn-ghost btn-sm" disabled={!file || disabled || progress !== null} onClick={upload}>{current?.name ? "Replace PDF" : "Upload PDF"}</button>
        </div>
        {progress !== null && <div role="status" className="text-xs">Uploading: {progress}%</div>}
        {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
      </div>
    </details>
  );
}

function QuestionList({ questions, onChange, disabled, taskNumber, sessionId, part, questionChats = [], onSaved }: {
  questions: GuidingQuestion[]; onChange: (questions: GuidingQuestion[]) => void; disabled: boolean; taskNumber?: number;
  sessionId?: number; part?: number; questionChats?: PartCfg["questionChats"]; onSaved?: () => void;
}) {
  const scope = taskNumber === undefined ? "Part-wide" : `Task ${taskNumber}`;
  const lastInput = useRef<HTMLInputElement>(null);
  const focusAddedQuestion = useRef(false);
  useEffect(() => {
    if (!focusAddedQuestion.current) return;
    focusAddedQuestion.current = false;
    lastInput.current?.focus();
  }, [questions.length]);
  function move(i: number, offset: number) {
    const next = questions.slice();
    const j = i + offset;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  }
  function update(i: number, patch: Partial<GuidingQuestion>) {
    onChange(questions.map((q, j) => j === i ? { ...q, ...patch } : q));
  }
  function changeType(i: number, type: QuestionType) {
    const q = questions[i];
    const keepOptions = q.options?.length ? q.options : ["", ""];
    update(i, {
      type,
      options: type === "mc" || type === "checkbox" ? keepOptions : undefined,
      correct: undefined,
    });
  }
  function toggleCorrect(i: number, choice: number, checked: boolean) {
    const q = questions[i];
    const current = q.correct ?? [];
    let next: number[];
    if (q.type === "checkbox") next = checked ? [...new Set([...current, choice])].sort((a, b) => a - b) : current.filter((c) => c !== choice);
    else next = checked ? [choice] : [];
    update(i, { correct: next.length ? next : undefined });
  }
  return <fieldset className="min-w-0">
    <legend className="label">{taskNumber === undefined ? "Part-wide guiding questions" : "Guiding questions for this task"}</legend>
    <ol className="space-y-2">
      {questions.map((q, i) => {
        const choices = q.type === "tf" ? ["True", "False"] : q.options ?? [];
        return (
          <li key={q.qid ?? i} className="rounded-lg border border-slate-200 p-2">
            <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
              <span aria-hidden="true" className="w-4 shrink-0 text-center text-xs font-semibold text-slate-600">{i + 1}</span>
              <input ref={i === questions.length - 1 ? lastInput : undefined} className="input min-w-0 basis-[calc(100%_-_1.5rem)] sm:basis-auto" value={q.text}
                onChange={(e) => update(i, { text: e.target.value })} disabled={disabled} maxLength={LIMITS.guidingQuestionMax}
                aria-label={`${scope} guiding question ${i + 1}`} placeholder={q.type === "tf" ? "e.g. A control variable is kept the same." : "Write the question or statement"} />
              <select className="input w-auto shrink-0" value={q.type} disabled={disabled} aria-label={`${scope} question ${i + 1} format`} onChange={(e) => changeType(i, e.target.value as QuestionType)}>
                {QUESTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <div className="ml-5 flex shrink-0 gap-1 sm:ml-0">
                <button type="button" className="btn-ghost btn-sm" disabled={disabled || i === 0} aria-label={`${scope}: move question ${i + 1} up`} onClick={() => move(i, -1)}>↑</button>
                <button type="button" className="btn-ghost btn-sm" disabled={disabled || i === questions.length - 1} aria-label={`${scope}: move question ${i + 1} down`} onClick={() => move(i, 1)}>↓</button>
                <button type="button" className="btn-ghost btn-sm text-rose-700" disabled={disabled} aria-label={`${scope}: remove question ${i + 1}`} onClick={() => onChange(questions.filter((_, j) => j !== i))}>✕</button>
              </div>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-5">
              <span className="text-xs font-semibold text-slate-600">Criterion tag (optional)</span>
              <input className="input min-h-9 w-52" value={q.criterion ?? ""} maxLength={60} disabled={disabled}
                placeholder="e.g. Criterion B1" aria-label={`${scope} question ${i + 1} criterion tag`}
                onChange={(e) => update(i, { criterion: e.target.value.trim() ? e.target.value : undefined })} />
            </div>

            {(q.type === "mc" || q.type === "checkbox") && (
              <div className="mt-2 space-y-1.5 pl-5">
                <p className="text-xs font-semibold text-slate-600">Choices (2–{LIMITS.questionOptionCount})</p>
                {choices.map((opt, oi) => (
                  <div key={oi} className="flex items-center gap-1.5">
                    <span className="w-5 shrink-0 text-xs font-bold text-blue-800">{String.fromCharCode(65 + oi)}</span>
                    <input className="input min-h-9 min-w-0 flex-1" value={opt} maxLength={200} disabled={disabled} aria-label={`${scope} question ${i + 1} choice ${oi + 1}`}
                      onChange={(e) => update(i, { options: choices.map((o, j) => j === oi ? e.target.value : o) })} />
                    <button type="button" className="btn-ghost btn-sm text-rose-700" disabled={disabled || choices.length <= 2} aria-label={`Remove choice ${oi + 1}`}
                      onClick={() => update(i, { options: choices.filter((_, j) => j !== oi), correct: (q.correct ?? []).filter((c) => c !== oi).map((c) => c > oi ? c - 1 : c) })}>✕</button>
                  </div>
                ))}
                <button type="button" className="btn-ghost btn-sm" disabled={disabled || choices.length >= LIMITS.questionOptionCount}
                  onClick={() => update(i, { options: [...choices, ""] })}>+ Add choice</button>
              </div>
            )}

            {isGraded(q.type) && (
              <div className="ml-5 mt-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2">
                <p className="text-xs font-semibold text-emerald-900">Answer key (optional) — used to mark answers immediately</p>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  {choices.map((opt, ci) => (
                    <label key={ci} className="flex items-center gap-1.5 text-xs text-slate-800">
                      <input type={q.type === "checkbox" ? "checkbox" : "radio"} name={`correct-${scope}-${i}`} className="accent-emerald-700"
                        checked={(q.correct ?? []).includes(ci)} disabled={disabled} onChange={(e) => toggleCorrect(i, ci, e.target.checked)} />
                      <span className="max-w-[16rem] truncate">{q.type === "tf" ? opt : `${String.fromCharCode(65 + ci)}. ${opt || "(empty)"}`}</span>
                    </label>
                  ))}
                  {(q.correct?.length ?? 0) > 0 && <button type="button" className="text-xs font-semibold text-rose-700 underline" disabled={disabled} onClick={() => update(i, { correct: undefined })}>Clear key</button>}
                </div>
                {!(q.correct?.length) && <p className="mt-1 text-[11px] text-emerald-900/80">No key: answers are saved and shown to the teacher, but not marked.</p>}
              </div>
            )}

            {q.type === "text" && <p className="mt-1.5 pl-5 text-xs text-slate-600">A discussion prompt. Students see it but do not type an answer here.</p>}
            {isAnswerable(q.type) && q.type !== "photo" && (
              <label className="mt-2 ml-5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-950">
                <input type="checkbox" className="mt-0.5 accent-amber-700" checked={!!q.allowPhoto} disabled={disabled} onChange={(e) => update(i, { allowPhoto: e.target.checked || undefined })} />
                <span>Allow students to attach a photo to this answer. Off by default; the photo button appears only on questions you tick.</span>
              </label>
            )}
            {q.type === "short" && <p className="mt-1.5 pl-5 text-xs text-slate-600">Students write a short answer. It is saved for the teacher but not auto-marked.</p>}
            {q.type === "long" && <p className="mt-1.5 pl-5 text-xs text-slate-600">Students write an extended response (up to 5,000 characters). It is saved for the teacher but not auto-marked.</p>}
            {q.type === "photo" && <p className="mt-1.5 pl-5 text-xs text-slate-600">Students attach one photo and nothing else. It is saved for the teacher but not auto-marked.</p>}

            {isAnswerable(q.type) && q.key && sessionId !== undefined && part !== undefined && (
              <div className="pl-5">
                <QuestionChatBot sessionId={sessionId} part={part} questionKey={q.key} chat={questionChats.find((c) => c.key === q.key)} disabled={disabled} onSaved={() => onSaved?.()} />
              </div>
            )}
            {isAnswerable(q.type) && !q.key && (
              <p className="mt-1.5 pl-5 text-[11px] text-slate-500">Save the part, then you can attach a hint bot to this question.</p>
            )}
          </li>
        );
      })}
    </ol>
    <button type="button" className="btn-ghost btn-sm mt-2" disabled={disabled || questions.length >= LIMITS.taskQuestionCount} onClick={() => {
      focusAddedQuestion.current = true;
      onChange([...questions, { text: "", type: "text", qid: crypto.randomUUID() }]);
    }}>{taskNumber === undefined ? "+ Add part-wide question" : "+ Add guiding question"}</button>
  </fieldset>;
}
