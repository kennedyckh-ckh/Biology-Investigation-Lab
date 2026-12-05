/*
 * Import the Word file produced by "Instructions & questions (Word)" back into a session.
 * Reads a .docx (ZIP + WordprocessingML), reconstructs parts, tasks, guiding questions, choices,
 * formats and answer keys. Files (diagrams/PDFs) cannot be carried in a Word file and are not restored.
 */
import zlib from "node:zlib";
import { randomUUID } from "node:crypto";
import { MAX_QUESTION_OPTIONS, type GuidingQuestion, type QuestionType } from "./constants";

interface Paragraph { style: string; text: string }

export interface ImportedPart {
  title: string;
  instructions: string;
  webLink: string;
  tasks: { id: string; title: string; text: string; webLink: string; questions: GuidingQuestion[] }[];
  questions: GuidingQuestion[];
}

export interface ImportedDoc {
  title: string;
  parts: ImportedPart[];
}

/* ----------------------------- tiny ZIP reader ----------------------------- */

function findEocd(buf: Buffer): number {
  const min = Math.max(0, buf.length - 65_557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function readZipEntry(buf: Buffer, wanted: string): Buffer | null {
  const eocd = findEocd(buf);
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (name === wanted) {
      const lp = localOffset;
      if (buf.readUInt32LE(lp) !== 0x04034b50) return null;
      const lName = buf.readUInt16LE(lp + 26);
      const lExtra = buf.readUInt16LE(lp + 28);
      const start = lp + 30 + lName + lExtra;
      const data = buf.subarray(start, start + compSize);
      if (method === 0) return data;
      if (method === 8) {
        try { return zlib.inflateRawSync(data, { maxOutputLength: 60 * 1024 * 1024 }); } catch { return null; }
      }
      return null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

/* ----------------------------- WordprocessingML ----------------------------- */

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

function paragraphText(xml: string): string {
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:br\s*\/>|<w:tab\s*\/>/g;
  let out = "";
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (m[1] !== undefined) out += decodeXml(m[1]);
    else if (m[0].startsWith("<w:br")) out += "\n";
    else out += " ";
  }
  return out.replace(/\u00a0/g, " ").trim();
}

function paragraphs(docXml: string): Paragraph[] {
  const out: Paragraph[] = [];
  const re = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(docXml))) {
    const inner = m[1];
    const style = /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(inner)?.[1] ?? "Normal";
    const text = paragraphText(inner);
    if (text) out.push({ style, text });
  }
  return out;
}

/* ----------------------------- structure ----------------------------- */

const TYPE_BY_LABEL: Record<string, QuestionType> = {
  "Discussion (no answer box)": "text",
  "Short answer": "short",
  "Extended response": "long",
  "Photo only": "photo",
  "Multiple choice (one)": "mc",
  "Checkboxes (one or more)": "checkbox",
  "True / False": "tf",
};

const stripBullet = (p: Paragraph) => p.style === "ListBullet" ? `- ${p.text}` : p.text;

function parseQuestion(number: number, text: string, body: string[], kind: "part" | "task"): GuidingQuestion | null {
  let format: string | null = null;
  let allowPhoto = false;
  let criterion = "";
  const options: string[] = [];
  const correct: number[] = [];
  for (const raw of body.flatMap((b) => b.split("\n"))) {
    const line = raw.trim();
    if (!line) continue;
    const tag = /^Tag:\s*(.*)$/i.exec(line);
    if (tag) { criterion = tag[1].trim().slice(0, 60); continue; }
    const f = /^Format:\s*(.+?)(?:\s*·.*)?$/i.exec(line);
    if (f) {
      format = f[1].trim();
      allowPhoto = /photo allowed/i.test(line);
      continue;
    }
    const choice = /^([A-H])\.\s*(.*)$/.exec(line);
    if (choice) {
      const isCorrect = /✓\s*answer/i.test(choice[2]);
      const label = choice[2].replace(/\s*✓\s*answer\s*$/i, "").trim();
      if (label) {
        if (isCorrect) correct.push(options.length);
        options.push(label);
      }
    }
  }
  let type: QuestionType = (format ? TYPE_BY_LABEL[format] : undefined) ?? "text";
  if (!format && options.length) type = options.length === 2 && options[0].toLowerCase() === "true" ? "tf" : "mc";
  if (!format && !options.length && kind === "task") type = "text";
  if (type === "mc" || type === "checkbox") {
    if (options.length < 2) return { text, type: "text" };
  }
  if (type === "tf" && options.length !== 2) return { text, type: "text" };
  return {
    text,
    type,
    ...(type === "mc" || type === "checkbox" ? { options: options.slice(0, MAX_QUESTION_OPTIONS) } : {}),
    ...(type === "mc" || type === "checkbox" || type === "tf" ? { correct: correct.filter((i) => i < options.length) } : {}),
    ...(allowPhoto && type !== "text" ? { allowPhoto: true } : {}),
    ...(criterion ? { criterion } : {}),
    qid: randomUUID(),
  };
}

export function parseInstructionsDocx(buf: Buffer): ImportedDoc {
  const doc = readZipEntry(buf, "word/document.xml");
  if (!doc) throw new Error("That file is not a .docx document.");
  const paras = paragraphs(doc.toString("utf8"));
  if (!paras.length) throw new Error("The Word document is empty.");

  const titlePara = paras.find((p) => p.style === "Title");
  const title = titlePara?.text ?? "Imported instructions";
  const parts: ImportedPart[] = [];
  let part: ImportedPart | null = null;
  let section: "overview" | "tasks" | "task" | "taskQuestions" | "partQuestions" = "overview";
  let task: ImportedPart["tasks"][number] | null = null;
  let current: { number: number; text: string; body: string[]; kind: "part" | "task" } | null = null;

  const flushQuestion = () => {
    if (!current || !part) return;
    const q = parseQuestion(current.number, current.text, current.body, current.kind);
    if (q) {
      if (current.kind === "task" && task) task.questions.push(q);
      else part.questions.push(q);
    }
    current = null;
  };
  const flushTask = () => {
    flushQuestion();
    if (task) {
      task.text = task.text.trim();
      task.questions = task.questions.filter((q) => q.text);
    }
    task = null;
  };

  for (const para of paras) {
    if (para.style === "Title") continue;
    if (para.style === "Heading1") {
      flushTask();
      flushQuestion();
      part = { title: para.text, instructions: "", webLink: "", tasks: [], questions: [] };
      parts.push(part);
      section = "overview";
      task = null;
      current = null;
      continue;
    }
    if (!part) continue;
    if (para.style === "Heading2") {
      flushQuestion();
      if (/^Tasks$/i.test(para.text)) { flushTask(); section = "tasks"; continue; }
      if (/^Part-wide guiding questions$/i.test(para.text)) { flushTask(); section = "partQuestions"; continue; }
      if (/^Task\s+\d+/i.test(para.text)) {
        flushTask();
        section = "task";
        task = { id: randomUUID(), title: para.text.replace(/^Task\s+\d+\s*:?\s*/i, ""), text: "", webLink: "", questions: [] };
        part.tasks.push(task);
        continue;
      }
      continue;
    }
    const text = para.style === "ListBullet" ? stripBullet(para) : para.text;

    if (section === "overview") {
      if (/^Part link:\s*/i.test(text)) { part.webLink = text.replace(/^Part link:\s*/i, "").trim(); continue; }
      if (/^(Shared part file|Shared part diagram):/i.test(text)) continue;
      if (/^Exported\s/i.test(text)) continue;
      part.instructions += (part.instructions ? "\n" : "") + text;
      continue;
    }
    if (section === "tasks") continue;

    if (section === "task" && task) {
      if (/^Task link:\s*/i.test(text)) { task.webLink = text.replace(/^Task link:\s*/i, "").trim(); continue; }
      if (/^(Task diagram|Task PDF):/i.test(text)) continue;
      if (/^Guiding questions for this task$/i.test(text)) { flushQuestion(); section = "taskQuestions"; continue; }
      if (/^Task link:/i.test(text)) continue;
      task.text += (task.text ? "\n" : "") + text;
      continue;
    }

    // Question sections.
    const start = /^(\d+)\.\s*(.*)$/.exec(text);
    if (start) {
      flushQuestion();
      const kind: "part" | "task" = section === "taskQuestions" ? "task" : "part";
      current = { number: Number(start[1]), text: start[2].trim(), body: [], kind };
      continue;
    }
    if (current) {
      current.body.push(text);
      if (/^Format:/i.test(text)) {
        // Format is always the last line our exporter writes for a question.
        flushQuestion();
      }
    }
  }
  flushTask();
  flushQuestion();

  const visible = parts.filter((p) => p.title).slice(0, 3).map((p) => ({
    ...p,
    instructions: p.instructions.trim(),
    tasks: p.tasks.filter((t) => t.title || t.text || t.questions.length),
  }));
  if (!visible.length) throw new Error("No part headings were found. Use a Word file downloaded from this system.");
  return { title, parts: visible };
}
