/*
 * Small, dependency-free PDF text extractor for the hint chatbot.
 *
 * It walks the PDF's indirect objects, inflates FlateDecode content streams, and reads the text-showing
 * operators (Tj, TJ, ', "). It is intended for teacher-authored text PDFs (answer keys, notes): it does not
 * OCR scanned pages, reconstruct complex layouts or decode every font encoding. When nothing readable comes
 * out, the caller tells the teacher to upload a text-based PDF instead.
 */
import zlib from "node:zlib";

/** Adobe ASCII85, as used by many PDF generators before the flate stream. */
function ascii85(buf: Buffer): Buffer {
  let text = buf.toString("latin1").replace(/\s+/g, "");
  if (text.startsWith("<~")) text = text.slice(2);
  const end = text.indexOf("~>");
  if (end >= 0) text = text.slice(0, end);
  const out: number[] = [];
  let group: number[] = [];
  const flush = (n: number) => {
    while (group.length < 5) group.push(84);
    let value = 0;
    for (const c of group) value = value * 85 + (c - 33);
    const bytes = [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
    out.push(...bytes.slice(0, n));
    group = [];
  };
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code === 122 && group.length === 0) { out.push(0, 0, 0, 0); continue; } // "z" = four zero bytes
    if (code < 33 || code > 117) continue;
    group.push(code);
    if (group.length === 5) flush(4);
  }
  if (group.length) flush(group.length - 1);
  return Buffer.from(out);
}

function asciiHex(buf: Buffer): Buffer {
  const hex = buf.toString("latin1").replace(/[^0-9a-fA-F]/g, "");
  return Buffer.from(hex.length % 2 ? hex + "0" : hex, "hex");
}

/** Applies the /Filter chain recorded in a stream dictionary. */
function decodeStream(raw: Buffer, dict: string): Buffer | null {
  const filters = Array.from(dict.matchAll(/\/(ASCII85Decode|ASCIIHexDecode|FlateDecode)/g)).map((m) => m[1]);
  if (!filters.length) filters.push("FlateDecode");
  let data = raw;
  for (const filter of filters) {
    try {
      if (filter === "ASCII85Decode") data = ascii85(data);
      else if (filter === "ASCIIHexDecode") data = asciiHex(data);
      else data = zlib.inflateSync(data);
    } catch {
      return null;
    }
  }
  return data;
}

function decodePdfString(raw: string): string {
  // A literal PDF string, e.g. (Hello \(world\)) or <48656C6C6F>.
  if (raw.startsWith("<")) {
    const hex = raw.slice(1, -1).replace(/[^0-9a-fA-F]/g, "");
    let out = "";
    for (let i = 0; i + 1 < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    return out;
  }
  const body = raw.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== "\\") { bytes.push(c.charCodeAt(0)); continue; }
    const n = body[++i];
    if (n === undefined) break;
    if (n === "n") bytes.push(10);
    else if (n === "r") bytes.push(13);
    else if (n === "t") bytes.push(9);
    else if (n === "b") bytes.push(8);
    else if (n === "f") bytes.push(12);
    else if (n === "\n") { /* line continuation */ }
    else if (n === "\r") { if (body[i + 1] === "\n") i++; }
    else if (n >= "0" && n <= "7") {
      let oct = n;
      for (let k = 0; k < 2 && body[i + 1] >= "0" && body[i + 1] <= "7"; k++) oct += body[++i];
      bytes.push(parseInt(oct, 8) & 0xff);
    } else bytes.push(n.charCodeAt(0));
  }
  // PDF literal strings are usually single-byte; decode as UTF-8 when it is valid, otherwise Latin-1.
  const buf = Buffer.from(bytes);
  const utf8 = buf.toString("utf8");
  return utf8.includes("\uFFFD") ? buf.toString("latin1") : utf8;
}

/** Pulls readable text runs out of one decompressed content stream. */
function textFromContent(content: string): string {
  const out: string[] = [];
  let lastY = "";
  const re = /(-?[\d.]+)\s+(-?[\d.]+)\s+Td|(-?[\d.]+)\s+(-?[\d.]+)\s+TD|T\*|\[((?:[^\][\\]|\\.)*)\]\s*TJ|(\((?:\\[\s\S]|[^\\)])*\)|<[0-9A-Fa-f\s]*>)\s*(?:Tj|'|")|(ET)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    if (m[3] !== undefined || m[4] !== undefined) {
      const y = m[4] ?? m[2];
      if (lastY && y !== lastY) out.push("\n");
      lastY = y;
    } else if (m[0] === "T*" || m[0] === "ET") out.push("\n");
    else if (m[5] !== undefined) {
      // TJ array: strings separated by kerning adjustments.
      const part = m[5];
      const strRe = /\((?:\\[\s\S]|[^\\)])*\)|<[0-9A-Fa-f\s]*>/g;
      let s: RegExpExecArray | null;
      while ((s = strRe.exec(part))) out.push(decodePdfString(s[0]));
    } else if (m[6] !== undefined) out.push(decodePdfString(m[6]));
  }
  return out.join("");
}

export function extractPdfText(buf: Buffer): string {
  const latin = buf.toString("latin1");
  const chunks: string[] = [];

  // Streams whose dictionary mentions FlateDecode come first; uncompressed streams are read too.
  const streamRe = /stream\r?\n?([\s\S]*?)endstream/g;
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(latin))) {
    const start = Math.max(0, m.index - 400);
    const dict = latin.slice(start, m.index);
    const raw = Buffer.from(m[1], "latin1");
    let data: Buffer | null = null;
    if (/\/Filter/.test(dict)) data = decodeStream(raw, dict);
    else if (!/DCTDecode|JPXDecode|CCITTFaxDecode|\/Image\b/.test(dict)) data = raw;
    if (!data) continue;
    const text = data.toString("latin1");
    if (!/(\)\s*Tj|TJ|BT\b)/.test(text)) continue;
    chunks.push(textFromContent(text));
  }

  // Fallback for very small or unusual files: look for text operators in the raw file.
  if (!chunks.join("").trim()) chunks.push(textFromContent(latin));

  return chunks
    .join("\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .replace(/[^\S\n]+$/gm, "")
    .trim()
    .slice(0, 200_000);
}

/** Splits extracted text into readable passages for retrieval. */
export function pdfPassages(text: string): { heading: string; body: string }[] {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const passages: { heading: string; body: string }[] = [];
  let heading = "Overview";
  let buffer: string[] = [];
  const flush = () => {
    if (!buffer.length) return;
    const body = buffer.join(" ").replace(/\s+/g, " ").trim();
    if (body.length > 40) passages.push({ heading, body });
    buffer = [];
  };
  for (const line of lines) {
    const looksLikeHeading = line.length < 90 && (/^[0-9]+[.)]?\s+\S/.test(line) || line.length < 60 && !/[.!?]$/.test(line));
    if (looksLikeHeading && buffer.join(" ").length > 80) {
      flush();
      heading = line.replace(/^[0-9]+[.)]?\s*/, "");
    } else if (looksLikeHeading && !buffer.length) {
      heading = line.replace(/^[0-9]+[.)]?\s*/, "");
    }
    buffer.push(line);
    if (buffer.join(" ").length > 700) flush();
  }
  flush();
  return passages.slice(0, 400);
}
