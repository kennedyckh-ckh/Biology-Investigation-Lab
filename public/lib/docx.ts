/*
 * Minimal, dependency-free .docx writer (a .docx is a ZIP of WordprocessingML files).
 * Supports a title, headings, paragraphs, bullet lines, tables and PNG/JPEG images.
 * Reuses the ZIP builder from lib/xlsx.ts so no extra package is needed.
 */
import { zip, type ZipFile } from "./xlsx";

export type DocBlock =
  | { kind: "title"; text: string }
  | { kind: "subtitle"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "subheading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "meta"; text: string }
  | { kind: "bullet"; text: string }
  | { kind: "spacer" }
  | { kind: "table"; columns: string[]; rows: string[][] }
  | { kind: "image"; data: Buffer; ext: "png" | "jpg" | "jpeg"; alt?: string };

const xmlEsc = (s: string) =>
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const EMU = 914400;
const MAX_W = Math.round(6.0 * EMU);
const MAX_H = Math.round(8.4 * EMU);

function imageSize(data: Buffer, ext: string): { w: number; h: number } {
  try {
    if (ext === "png" && data.length > 24 && data.toString("latin1", 12, 16) === "IHDR") {
      return { w: data.readUInt32BE(16), h: data.readUInt32BE(20) };
    }
    if ((ext === "jpg" || ext === "jpeg") && data[0] === 0xff && data[1] === 0xd8) {
      let i = 2;
      while (i + 9 < data.length) {
        if (data[i] !== 0xff) { i++; continue; }
        const marker = data[i + 1];
        const len = data.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { w: data.readUInt16BE(i + 7), h: data.readUInt16BE(i + 5) };
        }
        i += 2 + len;
      }
    }
  } catch {
    /* fall through to a default size */
  }
  return { w: 800, h: 600 };
}

function run(text: string, opts: { bold?: boolean; size?: number; color?: string; italic?: boolean } = {}) {
  const rPr = [
    opts.bold ? "<w:b/>" : "",
    opts.italic ? "<w:i/>" : "",
    opts.color ? `<w:color w:val="${opts.color}"/>` : "",
    opts.size ? `<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>` : "",
  ].join("");
  const lines = text.split("\n");
  return lines
    .map((line, i) => `${i ? "<w:r><w:br/></w:r>" : ""}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${xmlEsc(line)}</w:t></w:r>`)
    .join("");
}

function para(text: string, style?: string, opts: { bold?: boolean; size?: number; color?: string; italic?: boolean; spacingAfter?: number } = {}) {
  const pPr = `${style ? `<w:pStyle w:val="${style}"/>` : ""}${opts.spacingAfter !== undefined ? `<w:spacing w:after="${opts.spacingAfter}"/>` : ""}`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${run(text, opts)}</w:p>`;
}

function bullet(text: string) {
  return `<w:p><w:pPr><w:pStyle w:val="ListBullet"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run(text)}</w:p>`;
}

function table(columns: string[], rows: string[][]) {
  const cols = Math.max(1, columns.length);
  const width = Math.floor(9360 / cols);
  const border = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => `<w:${s} w:val="single" w:sz="4" w:color="C7D2E5"/>`).join("")}</w:tblBorders>`;
  const cell = (text: string, head = false) =>
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF3FB"/>' : ""}</w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${run(text, { bold: head, size: 20 })}</w:p></w:tc>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/>${border}</w:tblPr><w:tblGrid>${Array(cols).fill(`<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>` +
    `<w:tr>${columns.map((c) => cell(c, true)).join("")}</w:tr>` +
    rows.map((r) => `<w:tr>${Array.from({ length: cols }, (_, i) => cell(r[i] ?? "")).join("")}</w:tr>`).join("") +
    `</w:tbl><w:p><w:pPr><w:spacing w:after="80"/></w:pPr></w:p>`;
}

export function docx(blocks: DocBlock[], media: { data: Buffer; ext: string }[] = []): Buffer {
  let imageIndex = 0;
  const body = blocks.map((b) => {
    switch (b.kind) {
      case "title": return para(b.text, "Title", { bold: true, size: 52, color: "16224A", spacingAfter: 60 });
      case "subtitle": return para(b.text, undefined, { size: 24, color: "4B587C", spacingAfter: 240 });
      case "heading": return para(b.text, "Heading1", { bold: true, size: 34, color: "1B3B8F" });
      case "subheading": return para(b.text, "Heading2", { bold: true, size: 26, color: "5A2AA8" });
      case "meta": return para(b.text, undefined, { size: 18, color: "6F7EA6", spacingAfter: 120 });
      case "bullet": return bullet(b.text);
      case "spacer": return `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>`;
      case "table": return table(b.columns, b.rows);
      case "paragraph": return para(b.text, undefined, { size: 22, spacingAfter: 120 });
      case "image": {
        imageIndex += 1;
        const relId = `rIdImg${imageIndex}`;
        const ext = b.ext === "jpeg" ? "jpg" : b.ext;
        media.push({ data: b.data, ext });
        const px = imageSize(b.data, ext);
        let w = MAX_W;
        let h = Math.round((w * px.h) / Math.max(1, px.w));
        if (h > MAX_H) {
          h = MAX_H;
          w = Math.round((h * px.w) / Math.max(1, px.h));
        }
        return `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
          `<wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${imageIndex}" name="Picture ${imageIndex}" descr="${xmlEsc(b.alt ?? "Attached evidence")}"/>` +
          `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
          `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${imageIndex}" name="image${imageIndex}.${ext}"/><pic:cNvPicPr/></pic:nvPicPr>` +
          `<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
          `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
          `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
      }
      default: return "";
    }
  }).join("");

  const images = media.length;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
${images ? '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>' : ""}
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
${media.map((m, i) => `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.${m.ext === "jpeg" ? "jpg" : m.ext}"/>`).join("")}
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body>
${body}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>
</w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:spacing w:after="120"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:style>
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:basedOn w:val="Normal"/><w:spacing w:after="40"/></w:style>
</w:styles>`;

  const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:creator>Scientific Investigations</dc:creator><cp:lastModifiedBy>Scientific Investigations</cp:lastModifiedBy>
<dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>
</cp:coreProperties>`;
  const appXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Scientific Investigations</Application></Properties>`;

  const files: ZipFile[] = [
    { name: "[Content_Types].xml", data: Buffer.from(contentTypes) },
    { name: "_rels/.rels", data: Buffer.from(rootRels) },
    { name: "docProps/core.xml", data: Buffer.from(coreXml) },
    { name: "docProps/app.xml", data: Buffer.from(appXml) },
    { name: "word/document.xml", data: Buffer.from(documentXml) },
    { name: "word/_rels/document.xml.rels", data: Buffer.from(documentRels) },
    { name: "word/styles.xml", data: Buffer.from(stylesXml) },
    { name: "word/numbering.xml", data: Buffer.from(numberingXml) },
    ...media.map((m, i) => ({ name: `word/media/image${i + 1}.${m.ext === "jpeg" ? "jpg" : m.ext}`, data: m.data })),
  ];
  return zip(files);
}
