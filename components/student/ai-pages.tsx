"use client";
import { useEffect, useState } from "react";
import { api, usePoll, fmtTime, ApiError } from "@/lib/client/api";
import { ErrorBox, Spinner, useToast } from "@/components/ui";
import { WorkspaceHeading } from "@/components/workspace-icon";
import { RichText } from "@/components/rich-text";

/** Responsible-AI guidance written (or adapted from the draft) by the teacher. */
/** One wall for both the guidance and the declaration, shown after the Class board. */
export function AiUsePage() {
  return <div className="space-y-5">
    <AiGuidePage />
    <AiDeclarationPage />
  </div>;
}

export function AiGuidePage() {
  const { data, error, refresh } = usePoll<{ text: string }>("/student/ai-guide", 30000);
  if (error && !data) return <ErrorBox message={error.message} onRetry={refresh} />;
  if (!data) return <Spinner label="Loading the AI guidance…" />;
  return (
    <section className="card">
      <WorkspaceHeading icon="spark">Using AI responsibly</WorkspaceHeading>
      <RichText text={data.text} className="mt-3 space-y-2 text-[15px] leading-relaxed text-slate-700" />
    </section>
  );
}

interface DeclarationResp {
  config: { intro: string; options: string[]; askTools: boolean; askDetails: boolean };
  declaration: { choices: string[]; tools: string; details: string; updatedAt: number } | null;
  limits: { toolsMax: number; detailsMax: number };
  archived: boolean;
}

/** The student's AI-use declaration. The options come from the teacher. */
export function AiDeclarationPage() {
  const toast = useToast();
  const { data, error, refresh } = usePoll<DeclarationResp>("/student/ai-declaration", 0);
  const [choices, setChoices] = useState<string[]>([]);
  const [tools, setTools] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!data || loaded) return;
    setChoices(data.declaration?.choices ?? []);
    setTools(data.declaration?.tools ?? "");
    setDetails(data.declaration?.details ?? "");
    setLoaded(true);
  }, [data, loaded]);

  if (error && !data) return <ErrorBox message={error.message} onRetry={refresh} />;
  if (!data) return <Spinner label="Loading the AI-use declaration…" />;
  const { config, limits, archived } = data;
  const noneOption = config.options[0]?.toLowerCase().includes("did not use") ? config.options[0] : null;

  function toggle(option: string, on: boolean) {
    setChoices((cur) => {
      let next = on ? [...cur, option] : cur.filter((c) => c !== option);
      // "I did not use AI" cannot be combined with ways of using it.
      if (on && noneOption) next = option === noneOption ? [noneOption] : next.filter((c) => c !== noneOption);
      return config.options.filter((o) => next.includes(o));
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api("PUT", "/student/ai-declaration", { choices, tools, details });
      toast("Your AI-use declaration was saved");
      refresh();
    } catch (x) {
      setErr((x as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const onlyNone = !!noneOption && choices.length === 1 && choices[0] === noneOption;
  return (
    <form className="card space-y-4" onSubmit={save}>
      <WorkspaceHeading icon="task">AI-use declaration</WorkspaceHeading>
      {config.intro && <p className="text-sm leading-relaxed text-slate-700">{config.intro}</p>}
      <fieldset className="space-y-2" disabled={archived}>
        <legend className="label">Choose all that apply</legend>
        {config.options.map((o) => (
          <label key={o} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-sm text-slate-800 hover:border-blue-300">
            <input type="checkbox" className="mt-0.5 accent-blue-700" checked={choices.includes(o)} onChange={(e) => toggle(o, e.target.checked)} />
            <span>{o}</span>
          </label>
        ))}
      </fieldset>
      {config.askTools && !onlyNone && (
        <div>
          <label className="label" htmlFor="ai-tools">Which AI tools did you use?</label>
          <input id="ai-tools" className="input" value={tools} maxLength={limits.toolsMax} disabled={archived} placeholder="e.g. ChatGPT, Gemini, a translation app" onChange={(e) => setTools(e.target.value)} />
        </div>
      )}
      {config.askDetails && !onlyNone && (
        <div>
          <label className="label" htmlFor="ai-details">How did you use them, and for which part?</label>
          <textarea id="ai-details" className="input min-h-28" value={details} maxLength={limits.detailsMax} disabled={archived} placeholder="e.g. In Part 1, I asked AI to explain what a control group is, then wrote my own plan." onChange={(e) => setDetails(e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">{details.length}/{limits.detailsMax}</p>
        </div>
      )}
      {err && <p className="text-sm text-rose-700" role="alert">{err}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={busy || archived || choices.length === 0}>{busy ? "Saving…" : data.declaration ? "Update my declaration" : "Save my declaration"}</button>
        {data.declaration && <span className="text-xs text-slate-600">Last saved {fmtTime(data.declaration.updatedAt)}. Only your teacher can see this.</span>}
        {!data.declaration && <span className="text-xs text-slate-600">Only your teacher can see this.</span>}
      </div>
    </form>
  );
}
