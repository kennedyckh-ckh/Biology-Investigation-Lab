"use client";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { Modal, useToast } from "@/components/ui";

const DISMISS_KEY = "si:email-nudge";

/**
 * Optional: a student can give an email address so the teacher can send them their work afterwards.
 * Only the teacher can see it. Nothing else in the app depends on it.
 */
export function EmailButton({ email, onSaved }: { email: string; onSaved: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(email);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [nudge, setNudge] = useState(false);

  useEffect(() => {
    try {
      setNudge(!email && localStorage.getItem(DISMISS_KEY) !== "1");
    } catch {
      setNudge(!email);
    }
  }, [email]);

  function dismiss() {
    setNudge(false);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
  }
  async function save(next: string) {
    setBusy(true);
    setErr("");
    try {
      await api("PUT", "/student/email", { email: next });
      toast(next ? "Email saved. Only your teacher can see it." : "Email removed");
      setOpen(false);
      onSaved();
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="btn-ghost btn-sm" onClick={() => { setValue(email); setErr(""); setOpen(true); }} aria-haspopup="dialog">
        ✉ {email ? "My email" : "Add email"}
      </button>
      {nudge && !open && (
        <div className="fixed bottom-4 left-4 z-40 max-w-xs rounded-xl border border-violet-200 bg-white p-3 text-sm shadow-lg" role="status">
          <p className="font-semibold text-violet-900">Want your work sent to you?</p>
          <p className="mt-1 text-xs text-slate-600">Add your email (optional) and your teacher can send you your files later.</p>
          <div className="mt-2 flex gap-2">
            <button className="btn-primary btn-sm" onClick={() => { dismiss(); setOpen(true); }}>Add email</button>
            <button className="btn-ghost btn-sm" onClick={dismiss}>Not now</button>
          </div>
        </div>
      )}
      {open && (
        <Modal title="Send me my work" onClose={() => { if (!busy) setOpen(false); }}>
          <p className="text-sm text-slate-700">If you add an email address, your teacher can send you a copy of your work later. This is optional. Only your teacher can see it, and you can change or remove it at any time.</p>
          <label className="mt-4 block">
            <span className="label">Your email</span>
            <input className="input" type="email" inputMode="email" autoComplete="email" maxLength={120} value={value} placeholder="name@example.com" autoFocus
              onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !busy) save(value.trim()); }} />
          </label>
          {err && <p className="mt-2 text-sm text-rose-700" role="alert">{err}</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {email && <button className="btn-ghost text-rose-700" disabled={busy} onClick={() => save("")}>Remove my email</button>}
            <button className="btn-ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn-primary" disabled={busy || !value.trim()} onClick={() => save(value.trim())}>{busy ? "Saving…" : "Save email"}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
