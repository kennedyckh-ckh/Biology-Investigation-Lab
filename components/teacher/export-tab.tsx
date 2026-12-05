"use client";
import { useState } from "react";
import { usePoll } from "@/lib/client/api";
import { Spinner, ErrorBox, Empty, useToast } from "@/components/ui";
import { WorkspaceIcon } from "@/components/workspace-icon";
import type { SessionDetail } from "./types";

interface Contact { id: number; name: string; class: string; classNo: string; email: string; group: string; entries: number }

const mailto = (to: string[], subject: string, body: string, field: "to" | "bcc" = "to") =>
  field === "to"
    ? `mailto:${encodeURIComponent(to.join(",")).replace(/%40/g, "@").replace(/%2C/g, ",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : `mailto:?bcc=${encodeURIComponent(to.join(",")).replace(/%40/g, "@").replace(/%2C/g, ",")}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

export function ExportTab({ session }: { session: SessionDetail }) {
  const toast = useToast();
  const base = `/api/teacher/sessions/${session.id}`;
  const { data, error, loading, refresh } = usePoll<{ title: string; students: Contact[] }>(`/teacher/sessions/${session.id}/students-contact`, 15000);
  const [message, setMessage] = useState("");
  const students = data?.students ?? [];
  const withEmail = students.filter((s) => s.email);
  const subject = `Your work: ${session.title}`;
  const bodyFor = (name: string) => message.replace(/\{name\}/g, name) || `Hi ${name},\n\nHere is your work from “${session.title}”. It is attached as an Excel file.\n\nWell done!`;
  const bccUrl = mailto(withEmail.map((s) => s.email), subject, bodyFor("everyone"), "bcc");

  const items = [
    { href: `${base}/export-instructions.docx`, title: "Instructions & questions (Word)", sub: "Every part, task, link and guiding question in one editable document, with your answer keys marked.", icon: "📄" },
    { href: `${base}/export-xlsx`, title: "Everything (Excel)", sub: "One workbook: all entries, students and emails, data tables, writing activity, pasted text, Q&A wall and AI outputs.", icon: "📗" },
    { href: `${base}/export-students-zip`, title: "One Excel file per student (ZIP)", sub: "Each student gets a workbook of their own entries and their group’s entries, ready to attach to an email.", icon: "🗂️" },
    { href: `${base}/student-emails`, title: "Student emails (CSV)", sub: "Name, class, group and the email each student chose to share.", icon: "✉️" },
    { href: `${base}/export?format=csv&kind=entries`, title: "Student responses (CSV)", sub: "One row per entry: student name, class, class number, tag, stage, group, text, status…", icon: "⬇" },
    { href: `${base}/export?format=json`, title: "Everything (JSON)", sub: "Stage labels, guiding questions, entries with tags and tables, and all AI outputs.", icon: "⬇" },
    { href: `${base}/export?format=csv&kind=ai`, title: "AI outputs (CSV)", sub: "Summaries, comparisons and discussion points with cited entry IDs and publish status.", icon: "⬇" },
  ];

  return (
    <div className="space-y-8">
      <div className="grid gap-4 md:grid-cols-3">
        {items.map((i) => (
          <a key={i.href} href={i.href} className="card block hover:border-blue-400 hover:shadow-md" download>
            <div className="mb-1 text-2xl" aria-hidden>{i.icon}</div>
            <div className="font-bold">{i.title}</div>
            <p className="mt-1 text-sm text-slate-600">{i.sub}</p>
          </a>
        ))}
        <p className="text-xs text-slate-500 md:col-span-3">Exports contain original student wording, names and any email addresses students gave. Handle them according to your school’s data policy. Picture attachments are flagged but not included in the files.</p>
      </div>

      <section className="card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h3 className="flex items-center gap-2 text-lg font-bold"><WorkspaceIcon name="share" /> Send students their work</h3>
            <p className="mt-1 text-sm text-slate-600">
              Where a student has an email address on file, download their Excel file, then open an email draft to them and attach the file. Emails open in <b>your own email app</b>; this site does not send mail for you.
            </p>
          </div>
          <div className="text-right text-sm">
            <div className="text-2xl font-extrabold text-blue-800">{withEmail.length}<span className="text-base font-semibold text-slate-400"> / {students.length}</span></div>
            <div className="text-xs text-slate-500">students gave an email</div>
          </div>
        </div>

        <label className="block">
          <span className="label">Message (use {"{name}"} for the student’s name)</span>
          <textarea className="input min-h-[90px]" value={message} onChange={(e) => setMessage(e.target.value)} placeholder={bodyFor("{name}")} maxLength={1500} />
        </label>

        <div className="flex flex-wrap gap-2">
          <a className="btn-primary" href={`${base}/export-students-zip`} download>⬇ Download all student files (ZIP)</a>
          <a className={`btn-accent ${withEmail.length ? "" : "pointer-events-none opacity-50"}`} href={withEmail.length ? bccUrl : undefined} aria-disabled={!withEmail.length}>✉ Draft one email to everyone with an address</a>
          <button className="btn-ghost" disabled={!withEmail.length} onClick={async () => { await navigator.clipboard?.writeText(withEmail.map((s) => s.email).join(", ")); toast("Email addresses copied"); }}>Copy all addresses</button>
        </div>
        {bccUrl.length > 1800 && withEmail.length > 0 && <p className="text-xs text-amber-800">That is a long list for some email apps. If the draft does not open, use Copy all addresses and paste them into the Bcc field.</p>}

        {loading && !data && <Spinner />}
        {error && !data && <ErrorBox message={error.message} onRetry={refresh} />}
        {data && students.length === 0 && <Empty>No students have joined yet.</Empty>}
        {students.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="p-3">Student</th><th className="p-3">Group</th><th className="p-3">Email</th><th className="p-3 text-right">Their work</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((s) => (
                  <tr key={s.id}>
                    <td className="p-3 font-semibold">{s.name} <span className="font-normal text-slate-500">{s.class}/{s.classNo}</span></td>
                    <td className="p-3">{s.group}</td>
                    <td className="p-3">{s.email ? <span className="break-all">{s.email}</span> : <span className="text-slate-400">not given</span>}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <a className="btn-ghost btn-sm" href={`${base}/students/${s.id}/export-xlsx`} download>⬇ Excel</a>
                        {s.email ? <a className="btn-accent btn-sm" href={mailto([s.email], subject, bodyFor(s.name))}>✉ Email draft</a> : <span className="btn-ghost btn-sm pointer-events-none opacity-40" aria-disabled="true">✉ No email</span>}
                      </div>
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
