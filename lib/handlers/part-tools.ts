import { route, bad, notFound, str, partNo, type Ctx } from "../router";
import { get, run, now, num } from "../db";
import { requireStudent, assertStudentCanRead, ownSetupSession, mustBeActive } from "../authz";
import { partTitle, LIMITS } from "../constants";
import { receiveInstructionFile, removeInstructionFile } from "../instruction-files";
import { extractPdfText } from "../pdf-text";
import { passagesFromText, nudgeReply } from "../hintbot";
import { chatEnabled } from "../sessions";
import { entriesWhere, readImage } from "../entries";
import { docx, type DocBlock } from "../docx";
import { plainText } from "../text";
import { UPLOAD_DIR } from "../db";
import path from "node:path";
import fs from "node:fs";

/* ---------------- Teacher: the hint-chatbot PDF for each part ---------------- */

function setupTarget(ctx: Ctx) {
  const s = ownSetupSession(ctx, ctx.params.id);
  mustBeActive(s);
  return { s, studentVisiblePart: partNo(ctx.params.n) };
}

route("PUT", "/teacher/sessions/:id/parts/:n/chat", async (ctx) => {
  const { s } = setupTarget(ctx);
  const sid = num(s.id);
  const part = partNo(ctx.params.n);
  const file = await receiveInstructionFile(ctx.req, false, true);
  try {
    const data = fs.readFileSync(path.join(UPLOAD_DIR, "instructions", file.storageName));
    const excerpt = extractPdfText(data);
    if (excerpt.length < 60) {
      throw bad("This PDF has no readable text (it may be a scan). Upload a text-based PDF, or export it again from Word or Google Docs.", "pdf_no_text");
    }
    const old = get("SELECT storage_name FROM part_chat WHERE session_id=? AND part=?", sid, part);
    run(
      "INSERT INTO part_chat(session_id,part,enabled,storage_name,name,size,excerpt) VALUES(?,?,1,?,?,?,?) ON CONFLICT(session_id,part) DO UPDATE SET enabled=1,storage_name=excluded.storage_name,name=excluded.name,size=excluded.size,excerpt=excluded.excerpt",
      sid, part, file.storageName, file.name, file.size, excerpt
    );
    if (old?.storage_name) removeInstructionFile(String(old.storage_name));
    return { chat: { enabled: true, name: file.name, size: file.size } };
  } catch (error) {
    removeInstructionFile(file.storageName);
    throw error;
  }
}, { binary: true });

route("PATCH", "/teacher/sessions/:id/parts/:n/chat", (ctx) => {
  const { s } = setupTarget(ctx);
  const sid = num(s.id);
  const part = partNo(ctx.params.n);
  const row = get("SELECT * FROM part_chat WHERE session_id=? AND part=?", sid, part);
  if (!row) throw notFound("Upload a PDF before turning the hint chatbot on.");
  const enabled = ctx.body?.enabled === true;
  if (enabled && !String(row.excerpt ?? "").trim()) throw bad("This PDF has no readable text. Replace it with a text-based PDF.", "pdf_no_text");
  run("UPDATE part_chat SET enabled=? WHERE session_id=? AND part=?", enabled ? 1 : 0, sid, part);
  return { chat: { enabled, name: String(row.name ?? ""), size: num(row.size) } };
});

route("DELETE", "/teacher/sessions/:id/parts/:n/chat", (ctx) => {
  const { s } = setupTarget(ctx);
  const sid = num(s.id);
  const part = partNo(ctx.params.n);
  const row = get("SELECT storage_name FROM part_chat WHERE session_id=? AND part=?", sid, part);
  run("DELETE FROM part_chat WHERE session_id=? AND part=?", sid, part);
  if (row?.storage_name) removeInstructionFile(String(row.storage_name));
  return { chat: { enabled: false, name: "", size: 0 } };
});

/* ---------------- Student: ask the hint chatbot ---------------- */

const recent = new Map<string, number[]>();

route("POST", "/student/parts/:n/hint", (ctx) => {
  const sc = requireStudent(ctx);
  const part = partNo(ctx.params.n);
  assertStudentCanRead(sc, part);
  const sid = num(sc.session.id);
  if (!chatEnabled(sid, part)) throw notFound("There is no hint helper for this part.");
  const message = str(ctx.body?.message, LIMITS.chatMessageMax, "Your question");
  // Simple in-memory throttle (per process), so one student cannot flood the panel.
  const key = `${num(sc.student.id)}:${part}`;
  const t = Date.now();
  const times = (recent.get(key) ?? []).filter((x) => t - x < 60_000);
  if (times.length >= LIMITS.chatPerMinute) throw bad("Give the helper a moment. Try again in a minute.", "chat_slow_down");
  times.push(t);
  recent.set(key, times);

  const row = get("SELECT excerpt FROM part_chat WHERE session_id=? AND part=?", sid, part);
  const passages = passagesFromText(String(row?.excerpt ?? ""));
  return { reply: nudgeReply(message, passages), at: now() };
});

/* ---------------- Student: download their submitted work as a Word document ---------------- */

function safeFile(s: string, max = 40) {
  return s.replace(/[^A-Za-z0-9一-鿿]+/g, "_").replace(/^_+|_+$/g, "").slice(0, max) || "file";
}

function when(t: number) {
  return new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

function richParagraphs(text: string): DocBlock[] {
  return plainText(text)
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => (/^[-•*]\s+/.test(line) ? { kind: "bullet" as const, text: line.replace(/^[-•*]\s+/, "") } : { kind: "paragraph" as const, text: line }));
}

route("GET", "/student/download.docx", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true });
  const sid = num(sc.session.id);
  const studentId = num(sc.student.id);
  const rawPart = ctx.query.get("part") ?? "all";
  const parts = rawPart === "all" ? [1, 2, 3] : [partNo(rawPart)];

  const blocks: DocBlock[] = [
    { kind: "title", text: String(sc.session.title) },
    { kind: "subtitle", text: `${sc.student.name} · ${sc.student.class} · Class no. ${sc.student.class_no}` },
  ];

  let included = 0;
  for (const part of parts) {
    // A hidden part is not theirs to download; a locked one they have seen is fine.
    const pr = get("SELECT visibility,title FROM session_parts WHERE session_id=? AND part=?", sid, part);
    if (!pr || pr.visibility === "hidden") continue;
    const title = partTitle(part, pr.title);
    const own = entriesWhere("e.student_id=? AND e.part=? AND e.session_id=?", studentId, part, sid);
    if (!own.length) continue;

    const individual = get(
      "SELECT revision,submitted_at FROM individual_submissions WHERE student_id=? AND part=? ORDER BY revision DESC LIMIT 1",
      studentId, part
    );
    const groupSub = get(
      "SELECT ps.revision,ps.submitted_at FROM part_submissions ps WHERE ps.group_id=? AND ps.part=? ORDER BY ps.revision DESC LIMIT 1",
      num(sc.group.id), part
    );
    const status = individual
      ? `Your submitted work · revision ${num(individual.revision)} · ${when(num(individual.submitted_at))}`
      : groupSub
        ? `Submitted with your group · revision ${num(groupSub.revision)} · ${when(num(groupSub.submitted_at))}`
        : "Working copy (not submitted yet)";

    if (included > 0) blocks.push({ kind: "spacer" });
    blocks.push({ kind: "heading", text: title }, { kind: "meta", text: status });
    included += 1;

    for (const e of [...own].sort((a, b) => a.createdAt - b.createdAt)) {
      blocks.push({ kind: "subheading", text: `${e.tag || "Entry"} · ${when(e.createdAt)}` });
      blocks.push(...richParagraphs(e.body));
      if (e.table) {
        blocks.push({ kind: "spacer" }, { kind: "table", columns: e.table.columns, rows: e.table.rows });
      }
      if (e.hasImage) {
        const row = get("SELECT image_file FROM entries WHERE id=?", e.id);
        const img = row?.image_file ? readImage(String(row.image_file)) : null;
        if (img) {
          const ext = String(row!.image_file).endsWith(".png") ? "png" : String(row!.image_file).endsWith(".webp") ? null : "jpg";
          if (ext) {
            blocks.push({ kind: "image", data: img.data, ext: ext as "png" | "jpg", alt: `Evidence attached to ${e.tag || "entry"}` });
          } else {
            blocks.push({ kind: "meta", text: "A WebP image was attached. Open it in the app; Word documents support PNG and JPEG images." });
          }
        }
      }
    }
  }

  if (!included) throw notFound("There is no work to download for that part yet.");

  blocks.push({ kind: "spacer" }, {
    kind: "meta",
    text: `Downloaded ${when(now())} from Scientific Investigations. This document contains only your own entries.`,
  });

  const buf = docx(blocks);
  const name = `${safeFile(String(sc.session.title))}_${safeFile(String(sc.student.name))}_${rawPart === "all" ? "all_parts" : `part_${rawPart}`}.docx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
});
