"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { api, usePoll, fmtTime, ApiError } from "@/lib/client/api";
import { EnlargeView, EntryBody, TagBadge, Modal, Spinner, ErrorBox, Empty, useToast, type TableData } from "@/components/ui";
import { partIcon, WorkspaceHeading, WorkspaceIcon } from "@/components/workspace-icon";
import { choicesOf, isAnswerable, type DesignTagHint, type GuidingQuestion, type InstructionFile } from "@/lib/constants";
import { RichText } from "@/components/rich-text";
import { plainText } from "@/lib/text";
import { useServerNow } from "@/lib/client/clock";
import { sendActivity } from "@/lib/client/activity";
import { TimerBanner } from "@/components/timer-banner";
import { EntryEditor, draftStorage, prepareImage } from "./entry-editor";
import { HintChat } from "./hint-chat";
import type { Entry, PartInfo, SaveStatus, Submission } from "./types";

interface EntriesResp {
  entries: Entry[];
  editing: { studentId: number; name: string; entryId: number }[];
  submission: Submission;
  individualSubmission: Submission;
  answers?: Record<string, { value: unknown; correct: boolean | null; hasPhoto?: boolean; updatedAt: number }>;
  answerSubmission?: Submission;
  automarkEnabled?: boolean;
}

export interface QaRuntime {
  part: number;
  answers: Record<string, { value: unknown; correct: boolean | null; hasPhoto?: boolean; updatedAt?: number }>;
  readOnly: boolean;
  onAnswer: (key: string, value: unknown, image?: string | null) => Promise<boolean>;
  hintKeys: string[];
  botName: string;
}

function QuestionChoices({ q }: { q: GuidingQuestion }) {
  const choices = choicesOf(q);
  if (!choices.length) return null;
  return <ol className="mt-1.5 space-y-0.5 text-sm text-slate-700">
    {choices.map((opt, i) => (
      <li key={i} className="flex gap-2">
        <span aria-hidden="true" className="font-bold text-blue-800">{q.type === "tf" ? (i === 0 ? "T" : "F") : String.fromCharCode(65 + i)}</span>
        <span className="break-words">{opt}</span>
      </li>
    ))}
  </ol>;
}

function AnswerFeedback({ answer }: { answer?: { correct: boolean | null } }) {
  if (!answer) return null;
  if (answer.correct === true) return <span className="badge bg-emerald-100 text-emerald-800" role="status">✓ Correct</span>;
  if (answer.correct === false) return <span className="badge bg-amber-100 text-amber-900" role="status">Not yet</span>;
  return <span className="badge bg-slate-100 text-slate-600" role="status">Saved</span>;
}

function QuestionPhoto({ qkey, qa, answer, value, allow, requireValue = true }: {
  qkey: string; qa: QaRuntime; answer?: { hasPhoto?: boolean; updatedAt?: number };
  value: unknown; allow?: boolean; requireValue?: boolean;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const readOnly = qa.readOnly;
  const hasPhoto = !!answer?.hasPhoto || !!preview;
  const hasValue = !requireValue || !(value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0));
  if (!allow && !hasPhoto) return null;

  async function pick(file: File | undefined) {
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      const url = await prepareImage(file);
      if (await qa.onAnswer(qkey, value, url)) setPreview(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : (e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setError("");
    setBusy(true);
    try {
      if (await qa.onAnswer(qkey, value, null)) setPreview(null);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const src = preview ?? (answer?.hasPhoto ? `/api/student/parts/${qa.part}/answers/${encodeURIComponent(qkey)}/image?v=${answer.updatedAt ?? 0}` : null);

  return <div className="mt-2 space-y-1.5">
    {src && (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="Photo attached to this answer" className="max-h-56 w-auto max-w-full rounded-lg border border-blue-200 bg-white object-contain" />
    )}
    <div className="flex flex-wrap items-center gap-2">
      <label className={`btn-ghost btn-sm ${readOnly || busy || !hasValue ? "cursor-not-allowed opacity-55" : "cursor-pointer"}`}>
        📷 {hasPhoto ? "Replace photo" : "Attach a photo"}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={readOnly || busy || !hasValue}
          onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {hasPhoto && !readOnly && <button type="button" className="btn-ghost btn-sm text-rose-700" disabled={busy} onClick={remove}>Remove photo</button>}
      {busy && <span className="text-xs text-slate-600" role="status">Saving photo…</span>}
      {!hasValue && !hasPhoto && <span className="text-xs text-slate-500">Answer the question first, then you can attach a photo.</span>}
    </div>
    {error && <p className="text-xs text-rose-700" role="alert">{error}</p>}
  </div>;
}

function QuestionAnswer({ q, qa }: { q: GuidingQuestion & { key?: string }; qa: QaRuntime }) {
  const key = q.key;
  const answer = key ? qa.answers[key] : undefined;
  const choices = choicesOf(q);
  const [short, setShort] = useState(typeof answer?.value === "string" ? answer.value : "");
  const typedChars = useRef(0);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logActivity = (events: { kind: "paste" | "typing"; chars?: number; text?: string }[]) => {
    if (!key) return;
    void api("POST", `/student/parts/${qa.part}/question-activity`, { key, events }).catch(() => {});
  };
  const flushTyping = () => {
    if (typedChars.current > 0) {
      const chars = typedChars.current;
      typedChars.current = 0;
      logActivity([{ kind: "typing", chars }]);
    }
  };
  useEffect(() => () => { if (typingTimer.current) clearTimeout(typingTimer.current); }, []);
  useEffect(() => { setShort(typeof answer?.value === "string" ? answer.value : ""); }, [answer?.value]);
  if (!key || !isAnswerable(q.type)) return <QuestionChoices q={q} />;
  const readOnly = qa.readOnly;
  const save = (value: unknown) => qa.onAnswer(key, value);
  const hint = qa.hintKeys.includes(key) && <HintChat compact path={`/student/parts/${qa.part}/questions/${encodeURIComponent(key)}/hint`} title={`Ask ${qa.botName} about this question`} />;
  if (q.type === "photo") {
    return <div className="mt-2 space-y-1.5">
      <QuestionPhoto qkey={key} qa={qa} answer={answer} value="" allow requireValue={false} />
      {answer?.hasPhoto ? <span className="badge bg-emerald-100 text-emerald-800">Photo attached</span> : <p className="text-xs text-slate-600">Attach one photo to answer this question.</p>}
      {hint}
    </div>;
  }

  if (q.type === "short" || q.type === "long") {
    return <div className="mt-2 space-y-1.5">
      <textarea className={`input text-sm ${q.type === "long" ? "min-h-40" : "min-h-20"}`} value={short} maxLength={q.type === "long" ? 5000 : 1500} disabled={readOnly}
        placeholder={q.type === "long" ? "Write your extended response here" : "Write your answer here"} aria-label={`Answer: ${q.text}`}
        onChange={(e) => {
          const next = e.target.value;
          const delta = next.length - short.length;
          setShort(next);
          if (delta > 0 && !readOnly) {
            typedChars.current += delta;
            if (!typingTimer.current) typingTimer.current = setTimeout(() => { typingTimer.current = null; flushTyping(); }, 1500);
          }
        }}
        onBlur={() => flushTyping()}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text");
          if (text.trim()) { flushTyping(); logActivity([{ kind: "paste", chars: text.length, text }]); }
        }}
        onDrop={(e) => {
          const text = e.dataTransfer.getData("text");
          if (text.trim()) { flushTyping(); logActivity([{ kind: "paste", chars: text.length, text }]); }
        }} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary btn-sm" disabled={readOnly || short.trim() === (typeof answer?.value === "string" ? answer.value : "")}
          onClick={() => save(short.trim())}>Save answer</button>
        <AnswerFeedback answer={answer} />
      </div>
      <QuestionPhoto qkey={key} qa={qa} answer={answer} value={short.trim()} allow={!!q.allowPhoto} />
      {hint}
    </div>;
  }

  const value = answer?.value;
  if (q.type === "checkbox") {
    const selected = Array.isArray(value) ? (value as number[]) : [];
    return <div className="mt-2 space-y-1.5">
      <fieldset className="space-y-1" disabled={readOnly}>
        <legend className="sr-only">Choose one or more answers</legend>
        {choices.map((opt, i) => (
          <label key={i} className="flex items-start gap-2 rounded-md bg-white/70 px-2 py-1 text-sm text-slate-800">
            <input type="checkbox" className="mt-0.5 accent-blue-700" checked={selected.includes(i)}
              onChange={(e) => save(e.target.checked ? [...selected, i].sort((a, b) => a - b) : selected.filter((x) => x !== i))} />
            <span className="break-words"><b className="mr-1 text-blue-800">{String.fromCharCode(65 + i)}.</b>{opt}</span>
          </label>
        ))}
      </fieldset>
      <AnswerFeedback answer={answer} />
      <QuestionPhoto qkey={key} qa={qa} answer={answer} value={selected} allow={!!q.allowPhoto} />
      {hint}
    </div>;
  }

  // mc and tf: one choice.
  return <div className="mt-2 space-y-1.5">
    <fieldset className="space-y-1" disabled={readOnly}>
      <legend className="sr-only">Choose one answer</legend>
      {choices.map((opt, i) => (
        <label key={i} className="flex items-start gap-2 rounded-md bg-white/70 px-2 py-1 text-sm text-slate-800">
          <input type="radio" name={key} className="mt-0.5 accent-blue-700" checked={value === i} onChange={() => save(i)} />
          <span className="break-words"><b className="mr-1 text-blue-800">{q.type === "tf" ? (i === 0 ? "True" : "False") : `${String.fromCharCode(65 + i)}.`}</b>{q.type === "tf" ? "" : opt}</span>
        </label>
      ))}
    </fieldset>
    <AnswerFeedback answer={answer} />
    <QuestionPhoto qkey={key} qa={qa} answer={answer} value={value} allow={!!q.allowPhoto} />
    {hint}
  </div>;
}

function GuidingQuestions({ qs, task = false, qa }: { qs: (GuidingQuestion & { id?: number })[]; task?: boolean; qa?: QaRuntime }) {
  if (!qs.length) return null;
  return (
    <div className={task ? "mt-3 border-l-2 border-blue-400 bg-white/75 px-3 py-2" : "mt-4 rounded-xl border border-blue-100 bg-blue-50 p-4"}>
      {task ? <h6 className="flex items-center gap-2 text-sm font-semibold text-blue-950"><WorkspaceIcon name="question" className="h-4 w-4 text-blue-700" />Guiding questions</h6>
        : <WorkspaceHeading as="h4" icon="question">Part-wide guiding questions</WorkspaceHeading>}
      <ol className="mt-2 list-decimal space-y-3 pl-5 text-sm text-blue-950">
        {qs.map((q, i) => (
          <li key={q.id ?? q.key ?? i} className="break-words">
            {q.criterion && <span className="mb-1 mr-1 inline-block rounded-md bg-violet-100 px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-violet-800 uppercase">{q.criterion}</span>}
            {q.text}
            {qa ? <QuestionAnswer q={q} qa={qa} /> : <QuestionChoices q={q} />}
          </li>
        ))}
      </ol>
    </div>
  );
}

function InstructionResource({ file, title }: { file: InstructionFile; title: string }) {
  const [failed, setFailed] = useState(false);
  if (!file.previewUrl) return (
    <a className="btn-ghost btn-sm mt-3 max-w-full break-all" href={file.url} download>
      <WorkspaceIcon name="task" /> Download instruction file: {file.name}
    </a>
  );
  return (
    <figure className="mt-3 w-fit max-w-full space-y-2 rounded-lg border border-blue-100 bg-white p-2.5">
      {failed ? <p role="status" className="text-sm text-slate-700">This diagram could not be displayed. Ask your teacher to check the image, or reload the page to try again.</p>
        // The image is authenticated with the student cookie, so it must load directly in the browser.
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={file.previewUrl} alt={`${title}: ${file.name}`} decoding="async" loading="lazy" className="block h-auto max-h-40 w-auto max-w-[min(100%,20rem)] rounded-md object-contain" onError={() => setFailed(true)} />}
      <figcaption className="flex max-w-xs flex-wrap items-center gap-2 break-all text-xs text-slate-600">
        <span>{file.name}</span>
        {!failed && <EnlargeView title={title} label="Enlarge diagram">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={file.previewUrl} alt={`${title}: ${file.name}`} className="mx-auto h-auto max-h-[68dvh] max-w-full object-contain" />
        </EnlargeView>}
      </figcaption>
    </figure>
  );
}

function PdfResource({ file, title }: { file: InstructionFile; title: string }) {
  return <div className="mt-3 flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-blue-100 bg-white px-3 py-2 text-sm">
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-rose-700" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H6v18h12V7l-4-4Zm0 0v4h4" /><path d="M8.5 16.5h7M8.5 13h7" strokeLinecap="round" /></svg>
    <span className="min-w-0 break-all font-medium text-slate-800">{file.name}</span>
    <a className="btn-ghost btn-sm" href={file.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${title}: ${file.name} in a new tab`}>Open PDF</a>
    <a className="btn-ghost btn-sm" href={file.url} download={file.name} aria-label={`Download ${title}: ${file.name}`}><WorkspaceIcon name="download" />Download</a>
  </div>;
}

function EntryTagHelp({ hints }: { hints: DesignTagHint[] }) {
  const [open, setOpen] = useState(false);
  const [selectedTag, setSelectedTag] = useState("");
  const panelId = useId();
  const selectId = useId();
  const selected = hints.find(({ tag }) => tag === selectedTag) ?? hints[0];
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <WorkspaceHeading icon="entries">Group entries</WorkspaceHeading>
      <button type="button" className="btn-ghost btn-sm" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        <WorkspaceIcon name="question" /> {open ? "Hide entry-tag hints" : "Entry-tag hints"}
      </button>
      <div id={panelId} hidden={!open} className="w-full rounded-xl border border-blue-200 bg-blue-50 p-3 sm:p-4">
        {selected ? <>
          <label htmlFor={selectId} className="label">Choose an entry tag</label>
          <select id={selectId} className="input max-w-xs" value={selected.tag} onChange={(e) => setSelectedTag(e.target.value)}>
            {hints.map(({ tag }) => <option key={tag}>{tag}</option>)}
          </select>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-blue-950" aria-live="polite">{selected.hint}</p>
        </> : <p role="status" className="text-sm text-slate-700">Your teacher has not shared any entry-tag hints yet.</p>}
      </div>
    </div>
  );
}

export function GroupEntryHeading({ info }: { info: PartInfo }) {
  return <div className="rounded-xl border border-blue-100 bg-white p-3">
    {info.designTagHints ? <EntryTagHelp hints={info.designTagHints} /> : <WorkspaceHeading icon="entries">Group entries</WorkspaceHeading>}
  </div>;
}

function ResourceLink({ url, label }: { url: string; label: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" className="btn-ghost btn-sm mt-3 max-w-full">
    <WorkspaceIcon name="link" /> {label} <span className="font-normal text-slate-600">(new tab)</span>
  </a>;
}

export function StudentPartInstructions({ info, qa }: { info: PartInfo; qa?: QaRuntime }) {
  if (info.locked) return (
    <div className="card flex flex-col items-center gap-3 py-16 text-center">
      <WorkspaceHeading icon="lock">{info.title}</WorkspaceHeading>
      <p className="max-w-md text-sm text-slate-600">This part is locked. Your teacher will unlock it when the class is ready. This page checks automatically.</p>
    </div>
  );
  return <section className="card no-copy" data-no-copy="task-text">
    <WorkspaceHeading icon={partIcon(info.part)}>{info.title}</WorkspaceHeading>
    {info.instructions && <RichText text={info.instructions} className="mt-2 space-y-1 text-[15px] leading-relaxed text-slate-700" />}
    {(info.webLink || info.attachment || info.diagram) && <div className="mt-3 border-t border-blue-100 pt-2">
      <p className="text-xs font-semibold text-blue-900">Shared part resources</p>
      {info.diagram && <InstructionResource key={info.diagram.previewUrl ?? info.diagram.name} file={info.diagram} title="Shared part diagram" />}
      <div className="flex flex-wrap gap-2">
        {info.webLink && <ResourceLink url={info.webLink} label="Open the part resource" />}
        {info.attachment && !info.attachment.previewUrl && <InstructionResource file={info.attachment} title="Shared part file" />}
      </div>
      {info.attachment?.previewUrl && <InstructionResource key={info.attachment.previewUrl} file={info.attachment} title="Shared part file" />}
    </div>}
    {!!info.instructionBlocks?.length && (
      <div className="mt-4 space-y-3">
        <WorkspaceHeading as="h4" icon="task">Tasks</WorkspaceHeading>
        <ol className="space-y-2">
          {info.instructionBlocks.map(({ id, title, text, webLink, attachment, pdf, questions }, i) => (
            <li key={id} className="rounded-lg border border-blue-100 bg-blue-50/60 p-3 sm:p-4">
              <h5 className="break-words text-sm font-semibold text-blue-950">Task {i + 1}{title ? `: ${title}` : ""}</h5>
              <RichText text={text} className="mt-1 space-y-1 text-sm leading-relaxed text-slate-700" />
              <GuidingQuestions qs={questions} task qa={qa} />
              {attachment && <InstructionResource key={attachment.previewUrl ?? attachment.name} file={attachment} title={`Task ${i + 1} diagram${title ? `: ${title}` : ""}`} />}
              {pdf && <PdfResource file={pdf} title={`Task ${i + 1} PDF`} />}
              {webLink && <ResourceLink url={webLink} label="Open task resource" />}
            </li>
          ))}
        </ol>
      </div>
    )}
    {!info.instructions && !info.instructionBlocks?.length && !info.attachment && !info.diagram && !info.webLink && !info.questions?.length && <p className="mt-2 text-sm text-slate-600">No instructions yet.</p>}
    <GuidingQuestions qs={info.questions ?? []} qa={qa} />
    <p className="mt-3 text-[11px] text-slate-500">Copying is turned off for the task text. Answer in your own words.</p>
  </section>;
}

export function PartView({ info, entryTags, studentId, active, onChanged, serverOffset = 0 }: { info: PartInfo; entryTags: readonly string[]; studentId: number; active: boolean; onChanged: () => void; serverOffset?: number }) {
  const toast = useToast();
  const clock = useServerNow(serverOffset);
  const timer = info.timer ?? null;
  // A student-started timer that hasn't been started yet keeps writing closed when the teacher enforces the limit.
  const notStarted = !!timer?.notStarted;
  // A reopened student-started timer lets this student finish and submit even though their clock has run out.
  const timeUp = !!timer && timer.enforce && !timer.unlocked && (notStarted || clock >= timer.endsAt);
  const submitLocked = timeUp && !timer?.allowSubmitAfter;
  const [startBusy, setStartBusy] = useState(false);
  const [confirmStart, setConfirmStart] = useState(false);
  async function startTimer() {
    setStartBusy(true);
    try {
      await api("POST", "/student/timer/start", { part: info.part });
      setConfirmStart(false);
      toast("Your timer has started");
      onChanged();
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally {
      setStartBusy(false);
    }
  }
  const { data, error, loading, refresh, setData } = usePoll<EntriesResp>(info.locked ? null : `/student/entries?part=${info.part}`, active ? 4000 : 0);
  const [drafts, setDrafts] = useState<{ key: string; entry: Entry | null }[]>([]);
  const [statuses, setStatuses] = useState<Record<string, SaveStatus>>({});
  const [editingMap, setEditingMap] = useState<Record<string, number>>({});
  const [showSubmit, setShowSubmit] = useState(false);
  const [showIndividual, setShowIndividual] = useState(false);
  const [individualBusy, setIndividualBusy] = useState(false);
  const [individualError, setIndividualError] = useState("");
  const [answerBusy, setAnswerBusy] = useState(false);
  const restored = useRef(false);

  const sub = data?.submission ?? info.submission ?? { status: "draft", revision: 0, submittedAt: null };
  const individual = data?.individualSubmission ?? info.individualSubmission;
  const individualOnly = info.entryMode === "individual";
  const entriesOn = info.entriesEnabled !== false;
  const groupSubmitted = entriesOn && !individualOnly && sub.status === "submitted";
  const ownSubmitted = individual?.status === "submitted";
  const readOnly = groupSubmitted || ownSubmitted || timeUp;
  const canDownload = !!data?.entries.some((e) => e.mine);

  async function submitOwn() {
    setIndividualBusy(true);
    setIndividualError("");
    try {
      const result = await api<{ individualSubmission: Submission }>("POST", "/student/submit-individual", { part: info.part, confirm: true });
      setData((current) => current && { ...current, individualSubmission: result.individualSubmission });
      setShowIndividual(false);
      toast("Your individual work was submitted");
      refresh();
      onChanged();
    } catch (e) {
      setIndividualError((e as ApiError).message);
    } finally {
      setIndividualBusy(false);
    }
  }

  // Restore any new entries that were typed but never reached the server (refresh / crash).
  useEffect(() => {
    if (restored.current || info.locked) return;
    restored.current = true;
    const prefix = `si:${studentId}:p${info.part}:new-`;
    const found: { key: string; entry: null }[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) found.push({ key: k.slice(prefix.length - 4), entry: null });
      }
    } catch {
      /* ignore */
    }
    if (found.length) setDrafts((d) => [...found, ...d]);
  }, [info.locked, info.part, studentId]);

  const onStatus = useCallback((key: string, s: SaveStatus) => setStatuses((m) => (m[key] === s ? m : { ...m, [key]: s })), []);
  const onEditing = useCallback((key: string, editing: boolean, entryId: number | null) => {
    setEditingMap((m) => {
      if (editing) return m[key] === (entryId ?? 0) ? m : { ...m, [key]: entryId ?? 0 };
      if (!(key in m)) return m;
      const n = { ...m };
      delete n[key];
      return n;
    });
  }, []);
  const onSaved = useCallback(
    (e: Entry) => {
      setData((cur) => {
        if (!cur) return cur;
        const mine = { ...e, mine: true };
        const exists = cur.entries.some((x) => x.id === e.id);
        return { ...cur, entries: exists ? cur.entries.map((x) => (x.id === e.id ? mine : x)) : [...cur.entries, mine] };
      });
    },
    [setData]
  );
  const onDeleted = useCallback(
    (key: string, id: number | null) => {
      setDrafts((ds) => ds.filter((d) => d.key !== key));
      if (id !== null) setData((cur) => (cur ? { ...cur, entries: cur.entries.filter((x) => x.id !== id) } : cur));
      refresh();
    },
    [setData, refresh]
  );

  // Guiding-question answers save on every change and come back marked when the teacher set an answer key.
  const answers = data?.answers ?? {};
  const automark = !!data?.automarkEnabled;
  const answerSubmission = data?.answerSubmission ?? info.answerSubmission ?? { status: "draft", revision: 0, submittedAt: null };
  const answersSubmitted = answerSubmission.status === "submitted";
  const onAnswer = useCallback(async (key: string, value: unknown, image?: string | null) => {
    try {
      const body: Record<string, unknown> = { key, value };
      if (image !== undefined) body.image = image;
      const r = await api<{ key: string; value: unknown; correct: boolean | null; hasPhoto: boolean; updatedAt: number }>("POST", `/student/parts/${info.part}/answers`, body);
      setData((cur) => cur ? { ...cur, answers: { ...(cur.answers ?? {}), [r.key]: { value: r.value, correct: r.correct, hasPhoto: r.hasPhoto, updatedAt: r.updatedAt } } } : cur);
      return true;
    } catch (e) {
      toast((e as ApiError).message, "err");
      return false;
    }
  }, [info.part, setData, toast]);

  async function submitAnswers() {
    if (answersSubmitted) return;
    if (!confirm("Submit your answers to the guiding questions? You will not be able to change them unless your teacher reopens them.")) return;
    setAnswerBusy(true);
    try {
      await api("POST", `/student/parts/${info.part}/answers/submit`, { confirm: true });
      toast("Your answers were submitted");
      refresh();
    } catch (e) {
      toast((e as ApiError).message, "err");
    } finally {
      setAnswerBusy(false);
    }
  }

  // Presence heartbeat: lets teammates (and the submit check) know someone has unsaved work.
  const editingIds = Object.values(editingMap);
  const isEditing = editingIds.length > 0;
  const firstEditing = isEditing ? editingIds[0] : null;
  useEffect(() => {
    if (info.locked) return;
    const send = () => api("POST", "/student/presence", { part: info.part, editingEntryId: firstEditing }).catch(() => {});
    send();
    if (!isEditing) return;
    const t = setInterval(send, 5000);
    return () => clearInterval(t);
  }, [isEditing, firstEditing, info.part, info.locked]);

  // Time away from the page shortly after writing is reported to the teacher (best effort, never blocks writing).
  const editingRef = useRef(false);
  const lastEditEnd = useRef(0);
  useEffect(() => {
    if (editingRef.current && !isEditing) lastEditEnd.current = Date.now();
    editingRef.current = isEditing;
  }, [isEditing]);
  useEffect(() => {
    if (!active || info.locked || readOnly) return;
    let awaySince: number | null = null;
    const leave = () => {
      if (awaySince === null && (editingRef.current || Date.now() - lastEditEnd.current < 20000)) awaySince = Date.now();
    };
    const back = () => {
      if (awaySince === null) return;
      const ms = Date.now() - awaySince;
      awaySince = null;
      if (ms >= 5000) void sendActivity(info.part, [{ kind: "away", entryId: null, ms, at: Date.now() }]);
    };
    const onVis = () => (document.visibilityState === "hidden" ? leave() : back());
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
    };
  }, [active, info.locked, info.part, readOnly]);

  const unsaved = Object.values(statuses).some((s) => s === "unsaved" || s === "saving" || s === "error");
  useEffect(() => {
    if (!unsaved) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [unsaved]);

  const draftEntryIds = new Set(drafts.map((d) => d.entry?.id).filter((x): x is number => !!x));
  const mineFromServer = (data?.entries ?? []).filter((e) => e.mine && !draftEntryIds.has(e.id));
  const others = (data?.entries ?? []).filter((e) => !e.mine);
  const editingNames = useMemo(() => (data?.editing ?? []).map((e) => e.name), [data]);

  if (info.locked) return <StudentPartInstructions info={info} />;

  // A student-started timer is the first thing they see. The instructions and questions stay hidden until Start.
  if (info.awaitingStart) return (
    <div className="space-y-5">
      <section className="card">
        <WorkspaceHeading icon={partIcon(info.part)}>{info.title}</WorkspaceHeading>
        <p className="mt-2 text-sm text-slate-700">
          Your timer comes first. The instructions and guiding questions will appear as soon as you press <b>Start</b>.
        </p>
      </section>
      {timer && <StartTimerCard minutes={Math.round((timer.durationMs ?? 0) / 60000)} enforce={timer.enforce} busy={startBusy} onStart={() => setConfirmStart(true)} />}
      {confirmStart && timer && (
        <Modal title={`Start your ${Math.round((timer.durationMs ?? 0) / 60000)}-minute timer?`} onClose={() => { if (!startBusy) setConfirmStart(false); }}>
          <p className="text-sm text-slate-700">The countdown can’t be paused once it starts, even if you leave this page.{timer.enforce ? " When it reaches zero, editing and answering close, but you can still submit." : ""}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn-ghost" disabled={startBusy} onClick={() => setConfirmStart(false)}>Not yet</button>
            <button className="btn-primary" disabled={startBusy} onClick={startTimer}>{startBusy ? "Starting…" : "Start my timer"}</button>
          </div>
        </Modal>
      )}
    </div>
  );

  const newKey = () => `new-${Math.random().toString(36).slice(2, 10)}`;
  const entryCount = (data?.entries.length ?? 0) + drafts.filter((d) => d.entry === null).length;
  const qa: QaRuntime = {
    part: info.part,
    answers,
    readOnly: readOnly || answersSubmitted,
    onAnswer: (key, value, image) => onAnswer(key, value, image),
    hintKeys: info.questionHintKeys ?? [],
    botName: info.hintChatName || "the hint helper",
  };
  const everyQuestion = [
    ...(info.questions ?? []),
    ...(info.instructionBlocks ?? []).flatMap((b) => b.questions ?? []),
  ];
  const hasAnswerable = everyQuestion.some((q) => q.type !== "text" && !!q.key);
  const savedAnswerCount = Object.keys(answers).length;
  const allQuestions = everyQuestion.filter((q) => (q.correct?.length ?? 0) > 0 && !!q.key);
  const marked = allQuestions.map((q) => answers[q.key!]).filter(Boolean);
  const correctCount = marked.filter((a) => a.correct === true).length;

  if (!entriesOn) return (
    <div className="space-y-5">
      <StudentPartInstructions info={info} qa={qa} />
      {automark && allQuestions.length > 0 && marked.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-white p-3 text-sm" role="status">
          <span className="font-semibold text-blue-950">Auto-marked answers: {correctCount} of {allQuestions.length} correct</span>
          <span className="text-xs text-slate-600">Answers save as you change them.</span>
        </div>
      )}
      {hasAnswerable && <AnswerSubmitBar part={info.part} submitted={answersSubmitted} submittedAt={answerSubmission.submittedAt} count={savedAnswerCount} busy={answerBusy} onSubmit={submitAnswers} locked={submitLocked} />}
      {timer && (notStarted
        ? <StartTimerCard minutes={Math.round((timer.durationMs ?? 0) / 60000)} enforce={timer.enforce} busy={startBusy} onStart={() => setConfirmStart(true)} />
        : <TimerBanner timer={timer} now={clock} />)}
      {confirmStart && timer && (
        <Modal title={`Start your ${Math.round((timer.durationMs ?? 0) / 60000)}-minute timer?`} onClose={() => { if (!startBusy) setConfirmStart(false); }}>
          <p className="text-sm text-slate-700">The countdown can’t be paused once it starts, even if you leave this page.{timer.enforce ? " When it reaches zero, editing and answering close, but you can still submit." : ""}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn-ghost" disabled={startBusy} onClick={() => setConfirmStart(false)}>Not yet</button>
            <button className="btn-primary" disabled={startBusy} onClick={startTimer}>{startBusy ? "Starting…" : "Start my timer"}</button>
          </div>
        </Modal>
      )}
      {info.hintChat && <HintChat path={`/student/parts/${info.part}/hint`} title={`Stuck? Ask ${info.hintChatName || "for a hint"}`} />}
      <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950" role="status">
        <b>This part only asks you to answer the guiding questions.</b> There are no entries to write or submit.
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <StudentPartInstructions info={info} qa={qa} />
      {automark && allQuestions.length > 0 && marked.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-white p-3 text-sm" role="status">
          <span className="font-semibold text-blue-950">Auto-marked answers: {correctCount} of {allQuestions.length} correct</span>
          <span className="text-xs text-slate-600">You can change your answers any time before you submit.</span>
        </div>
      )}
      {hasAnswerable && <AnswerSubmitBar part={info.part} submitted={answersSubmitted} submittedAt={answerSubmission.submittedAt} count={savedAnswerCount} busy={answerBusy} onSubmit={submitAnswers} locked={submitLocked} />}
      {timer && (notStarted
        ? <StartTimerCard minutes={Math.round((timer.durationMs ?? 0) / 60000)} enforce={timer.enforce} busy={startBusy} onStart={() => setConfirmStart(true)} />
        : <TimerBanner timer={timer} now={clock} />)}
      {confirmStart && timer && (
        <Modal title={`Start your ${Math.round((timer.durationMs ?? 0) / 60000)}-minute timer?`} onClose={() => { if (!startBusy) setConfirmStart(false); }}>
          <p className="text-sm text-slate-700">The countdown can’t be paused once it starts, even if you leave this page.{timer.enforce ? " When it reaches zero, editing closes, but you can still submit your saved work." : ""}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn-ghost" disabled={startBusy} onClick={() => setConfirmStart(false)}>Not yet</button>
            <button className="btn-primary" disabled={startBusy} onClick={startTimer}>{startBusy ? "Starting…" : "Start my timer"}</button>
          </div>
        </Modal>
      )}

      {individualOnly && <div className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm text-violet-950" role="status">
        <b>Individual part.</b> Only you can see and submit your entries here. Group entries and group submission are turned off for this part.
      </div>}
      {!individualOnly && sub.status === "submitted" && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" role="status">
          <b>Submitted</b> by your group{sub.submittedAt ? ` on ${fmtTime(sub.submittedAt)}` : ""}
          {sub.revision > 1 ? ` (revision ${sub.revision})` : ""}. Entries are locked. If you need to change something, ask your teacher to unlock it.
        </div>
      )}
      {!individualOnly && sub.status === "revising" && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status">
          Your teacher has <b>reopened this part for revisions</b>. Make your changes, then submit again. Your earlier submission (revision {sub.revision}) is kept.
        </div>
      )}
      {ownSubmitted && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900" role="status">
          <b>Your individual work is submitted.</b> Your entries are read-only until your teacher reopens them. This is separate from the group submission.
        </div>
      )}

      {individualOnly
        ? <div className="rounded-xl border border-blue-100 bg-white p-3"><WorkspaceHeading icon="entries">My entries</WorkspaceHeading></div>
        : <GroupEntryHeading info={info} />}
      {info.hintChat && !info.locked && <HintChat path={`/student/parts/${info.part}/hint`} title={`Stuck? Ask ${info.hintChatName || "for a hint"}`} />}
      {!readOnly && (
        <p className="-mt-2 text-xs text-slate-600">
          Your work saves as you type, and <b>Save draft</b> on an entry saves it right away. Nothing is handed in until you press Submit. Your teacher can see when text is pasted into an entry and how it changed while you wrote.
        </p>
      )}
      {error && !data && <ErrorBox message={error.message} onRetry={refresh} />}
      {error && data && <div className="rounded-lg bg-amber-50 p-2 text-center text-xs text-amber-800">Connection problem – showing the last update. Your own typing is still being kept safe.</div>}
      {loading && !data && <Spinner label="Loading your group’s entries…" />}

      {data && (
        <>
          {editingNames.length > 0 && (
            <p className="text-xs font-medium text-violet-700" aria-live="polite">
              ✎ {editingNames.join(", ")} {editingNames.length === 1 ? "is" : "are"} writing…
            </p>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {[...drafts.map((d) => ({ kind: "draft" as const, d })), ...mineFromServer.map((e) => ({ kind: "mine" as const, e }))].map((x) =>
              x.kind === "draft" ? (
                <EntryEditor key={x.d.key} part={info.part} entryTags={entryTags} studentId={studentId} entry={x.d.entry} draftKey={x.d.key} readOnly={readOnly} onSaved={(e) => { setDrafts((ds) => ds.map((d) => (d.key === x.d.key ? { ...d, entry: e } : d))); onSaved(e); }} onDeleted={onDeleted} onStatus={onStatus} onEditing={onEditing} />
              ) : (
                <EntryEditor key={`e-${x.e.id}`} part={info.part} entryTags={entryTags} studentId={studentId} entry={x.e} draftKey={`e${x.e.id}`} readOnly={readOnly} onSaved={onSaved} onDeleted={onDeleted} onStatus={onStatus} onEditing={onEditing} />
              )
            )}
            {others.map((e) => (
              <div key={e.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-600">
                    <b className="text-slate-900">{e.author.name}</b> · {e.author.class} · No. {e.author.classNo}
                  </div>
                  <TagBadge tag={e.tag} />
                </div>
                <EntryBody body={e.body} hasImage={e.hasImage} entryId={e.id} table={e.table as TableData | null} />
              </div>
            ))}
          </div>

          {!readOnly && (
            <button className="btn-primary" onClick={() => setDrafts((d) => [{ key: newKey(), entry: null }, ...d])}>
              + Add my entry
            </button>
          )}
          {entryCount === 0 && <Empty>{notStarted && timer?.enforce ? "Start your timer to add your first entry." : individualOnly ? "No entries yet. Add your first one; only you and your teacher can see it." : "No entries yet. Add your first one, and your group will see it appear."}</Empty>}
        </>
      )}

      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">
        <div className="text-sm">
          {unsaved ? <span className="font-semibold text-amber-700">Saving your latest changes…</span> : <span className="text-slate-600">All your changes are saved.</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ownSubmitted ? <span className="badge bg-blue-100 text-blue-900">My work submitted</span> : (
            <button className="btn-primary" disabled={unsaved || !data?.entries.some((e) => e.mine) || individualBusy || submitLocked} onClick={() => { setIndividualError(""); setShowIndividual(true); }}>
              Submit my work…
            </button>
          )}
          {individualOnly ? null : groupSubmitted ? <span className="badge bg-emerald-100 text-emerald-800">Group submitted</span> : (
            <button className="btn-ghost" disabled={unsaved || !data || entryCount === 0 || submitLocked} onClick={() => setShowSubmit(true)}>
              Submit as a group…
            </button>
          )}
          {canDownload && (
            <a className="btn-ghost" href={`/api/student/download.docx?part=${info.part}`} download>
              <WorkspaceIcon name="download" /> My work (Word)
            </a>
          )}
        </div>
      </div>

      {showIndividual && (
        <Modal title={`Submit your own work for Part ${info.part}?`} onClose={() => { if (!individualBusy) setShowIndividual(false); }}>
          <p className="text-sm text-slate-700">Only your entries will be submitted. Your teammates can keep working, and this won’t submit the group’s work.</p>
          {individualError && <p className="mt-3 text-sm text-rose-700" role="alert">{individualError}</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button className="btn-ghost" disabled={individualBusy} onClick={() => setShowIndividual(false)}>Cancel</button>
            <button className="btn-primary" disabled={individualBusy || unsaved} onClick={submitOwn}>{individualBusy ? "Submitting…" : "Confirm my submission"}</button>
          </div>
        </Modal>
      )}
      {showSubmit && (
        <SubmitDialog
          part={info.part}
          onClose={() => setShowSubmit(false)}
          onDone={() => {
            setShowSubmit(false);
            toast("Part submitted for your group");
            refresh();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function AnswerSubmitBar({ part, submitted, submittedAt, count, busy, onSubmit, locked = false }: {
  part: number; submitted: boolean; submittedAt: number | null; count: number; busy: boolean; onSubmit: () => void; locked?: boolean;
}) {
  const download = <a className="btn-ghost btn-sm" href={`/api/student/download-answers.docx?part=${part}`} download>⬇ My answers (Word)</a>;
  if (submitted) return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">
      <span><b>Your answers are submitted</b>{submittedAt ? ` on ${fmtTime(submittedAt)}` : ""}. They are read-only until your teacher reopens them.</span>
      {download}
    </div>
  );
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-white p-3 text-sm">
      <div>
        <p className="font-semibold text-blue-950">Guiding questions: {count} answer{count === 1 ? "" : "s"} saved</p>
        <p className="text-xs text-slate-600">{locked ? "Time is up and submissions are closed for this part." : "You can submit your answers now, before the timer ends. After that they are read-only until your teacher reopens them."}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {count > 0 && download}
        <button type="button" className="btn-primary" disabled={busy || count === 0 || locked} onClick={onSubmit}>{busy ? "Submitting…" : "Submit my answers"}</button>
      </div>
    </div>
  );
}

function StartTimerCard({ minutes, enforce, busy, onStart }: { minutes: number; enforce: boolean; busy: boolean; onStart: () => void }) {
  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-4" role="region" aria-label="Your timer">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-blue-950"><span aria-hidden="true">⏱</span> You have {minutes} minute{minutes === 1 ? "" : "s"} for this part</p>
          <p className="mt-1 text-xs text-blue-900">
            {enforce
              ? "Press Start when you’re ready to begin. The instructions and guiding questions appear after you start. Editing closes when your time is up, but you can still submit."
              : "Press Start when you’re ready. The instructions and questions appear after you start; the countdown is a guide and does not stop you from working."}
          </p>
        </div>
        <button className="btn-primary" disabled={busy} onClick={onStart}>Start my timer</button>
      </div>
    </div>
  );
}

interface CheckResp {
  members: { id: number; name: string; class: string; classNo: string; entries: Entry[] }[];
  editors: { studentId: number; name: string; class: string; classNo: string }[];
  entryCount: number;
}

function SubmitDialog({ part, onClose, onDone }: { part: number; onClose: () => void; onDone: () => void }) {
  const { data, error, refresh } = usePoll<CheckResp>(`/student/submit-check?part=${part}`, 4000);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const editors = data?.editors ?? [];
  async function go() {
    setBusy(true);
    setErr("");
    try {
      await api("POST", "/student/submit", { part, confirm: true, acknowledgeEditors: ack });
      onDone();
    } catch (e) {
      const a = e as ApiError;
      setErr(a.message);
      if (a.code === "editors_active") refresh();
      setBusy(false);
    }
  }
  return (
    <Modal title={`Submit Part ${part} for your whole group?`} onClose={onClose} wide>
      <p className="mb-4 text-sm text-slate-600">Check everyone’s contributions first. After you submit, entries are locked until your teacher unlocks them.</p>
      {!data && !error && <Spinner />}
      {error && <ErrorBox message={error.message} onRetry={refresh} />}
      {data && (
        <div className="max-h-[45vh] space-y-3 overflow-y-auto pr-1">
          {data.members.map((m) => (
            <div key={m.id} className="rounded-xl border border-slate-200 p-3">
              <div className="mb-2 text-sm font-bold">
                {m.name} <span className="font-normal text-slate-500">· {m.class} · No. {m.classNo}</span>
              </div>
              {m.entries.length === 0 ? (
                <p className="text-sm font-medium text-amber-700">⚠ No entries from this member.</p>
              ) : (
                <ul className="space-y-2">
                  {m.entries.map((e) => (
                    <li key={e.id} className="flex gap-2 text-sm">
                      <TagBadge tag={e.tag} />
                      <span className="line-clamp-2 flex-1 text-slate-700">
                        {plainText(e.body) || <i className="text-slate-400">(no text)</i>} {e.hasImage && "📷"} {e.table && "▦"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
      {editors.length > 0 && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          <b>⚠ {editors.map((e) => e.name).join(", ")} {editors.length === 1 ? "is" : "are"} still editing an unsaved entry.</b> Their latest words may not be included.
          <label className="mt-2 flex items-center gap-2 font-medium">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> Submit anyway
          </label>
        </div>
      )}
      {err && <p className="mt-3 text-sm text-rose-700" role="alert">{err}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>
          Not yet
        </button>
        <button className="btn-accent" disabled={busy || !data || (editors.length > 0 && !ack)} onClick={go}>
          {busy ? "Submitting…" : "Submit collectively"}
        </button>
      </div>
    </Modal>
  );
}

interface RefResp {
  parts: { part: number; title: string; submitted: boolean; revision?: number; submittedAt?: number; entries: Entry[] }[];
}

/** Persistent, collapsible panel with the group's SUBMITTED earlier work, for comparing plan with findings. */
export function ReferencePanel({ part }: { part: number }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    try {
      const v = localStorage.getItem("si:refpanel");
      if (v !== null) setOpen(v === "1");
    } catch {
      /* ignore */
    }
  }, []);
  const { data, error, refresh } = usePoll<RefResp>(open ? `/student/reference?part=${part}` : null, 15000);
  const toggle = () => {
    setOpen((o) => {
      try {
        localStorage.setItem("si:refpanel", o ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !o;
    });
  };
  void draftStorage;
  return (
    <aside className="rounded-2xl border-2 border-violet-200 bg-violet-50/60" aria-label="Reference Panel">
      <button className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left" onClick={toggle} aria-expanded={open}>
        <span className="text-sm font-bold text-violet-900">📑 Reference Panel <span className="font-normal text-violet-700">– what your group submitted earlier</span></span>
        <span className="text-violet-700">{open ? "▲ Hide" : "▼ Show"}</span>
      </button>
      {open && (
        <div className="max-h-[70vh] space-y-4 overflow-y-auto border-t border-violet-200 p-4">
          {error && <ErrorBox message={error.message} onRetry={refresh} />}
          {!data && !error && <Spinner />}
          {data?.parts.map((p) => (
            <section key={p.part}>
              <h4 className="mb-2 text-sm font-bold text-slate-900">
                {p.title}
                {p.submitted && <span className="ml-2 font-normal text-slate-500">submitted{p.revision && p.revision > 1 ? ` (rev. ${p.revision})` : ""}</span>}
              </h4>
              {!p.submitted ? (
                <p className="rounded-lg bg-white p-3 text-sm text-slate-500">Your group has not submitted this part yet.</p>
              ) : (
                <ul className="space-y-2">
                  {p.entries.map((e) => (
                    <li key={e.id} className="rounded-xl border border-violet-100 bg-white p-3">
                      <div className="mb-1 flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span>{e.author.name} · {e.author.class} · No. {e.author.classNo}</span>
                        <TagBadge tag={e.tag} />
                      </div>
                      <EntryBody body={e.body} hasImage={e.hasImage} entryId={e.id} table={e.table as TableData | null} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </aside>
  );
}
