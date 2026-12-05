"use client";
import { useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { WorkspaceIcon } from "@/components/workspace-icon";

interface Message {
  role: "you" | "helper";
  text: string;
}

/**
 * The part-level hint helper. The teacher uploads a PDF; the server answers with a nudge that points at the
 * relevant section but never reveals the answer. The conversation stays in this browser.
 */
export function HintChat({ path, title = "Stuck? Ask for a hint", compact = false }: { path: string; title?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const message = value.trim();
    if (!message || busy) return;
    setError("");
    setBusy(true);
    setMessages((m) => [...m, { role: "you", text: message }]);
    setValue("");
    try {
      const r = await api<{ reply: string }>("POST", path, { message });
      setMessages((m) => [...m, { role: "helper", text: r.reply }]);
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setBusy(false);
      requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: "nearest" }));
    }
  }

  return (
    <section className={compact ? "mt-2 rounded-xl border border-violet-200 bg-violet-50/70" : "rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-blue-50"}>
      <button type="button" className={`flex w-full items-center justify-between gap-3 text-left ${compact ? "px-2.5 py-1.5" : "px-4 py-3"}`} aria-expanded={open} onClick={() => { setOpen(!open); setTimeout(() => inputRef.current?.focus(), 50); }}>
        <span className={`flex min-w-0 items-center gap-2 font-semibold text-violet-950 ${compact ? "text-xs" : "text-sm"}`}>
          <span className={`grid shrink-0 place-items-center rounded-full bg-violet-600 text-white ${compact ? "h-5 w-5" : "h-7 w-7"}`}><WorkspaceIcon name="spark" className={compact ? "h-3 w-3" : "h-4 w-4"} /></span>
          {title}
        </span>
        <span className="text-xs font-semibold text-violet-700">{open ? "Hide" : compact ? "Ask" : "Open"}</span>
      </button>
      {open && (
        <div className={`space-y-3 border-t border-violet-200/70 ${compact ? "px-2.5 py-2" : "px-4 py-3"}`}>
          <p className="text-xs leading-relaxed text-violet-900">
            This helper knows the teacher’s notes, but it <b>will not give you the answer</b>. It asks questions to help you find it yourself.
          </p>
          {messages.length > 0 && (
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl bg-white/80 p-2.5 text-sm" aria-live="polite">
              {messages.map((m, i) => (
                <div key={i} className={`max-w-[92%] rounded-xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${m.role === "you" ? "ml-auto bg-blue-700 text-white" : "bg-violet-100 text-violet-950"}`}>
                  {m.text}
                </div>
              ))}
              {busy && <p className="text-xs font-medium text-violet-700">Thinking of a nudge…</p>}
              <div ref={endRef} />
            </div>
          )}
          {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
          <form onSubmit={send} className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Your question for the hint helper</span>
              <input ref={inputRef} className="input" value={value} onChange={(e) => setValue(e.target.value)} maxLength={600}
                placeholder="What would you like a hint about?" autoComplete="off" disabled={busy} />
            </label>
            <button className="btn-primary" disabled={busy || !value.trim()}>{busy ? "Sending…" : "Ask"}</button>
          </form>
        </div>
      )}
    </section>
  );
}
