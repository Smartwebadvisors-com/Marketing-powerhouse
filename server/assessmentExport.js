const {
  AlignmentType,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  TextRun,
} = require("docx");
const PDFDocument = require("pdfkit");

function clean(value) {
  return String(value == null ? "" : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
}

const DEMO_DISCLOSURE = "All businesses and observations in this workspace are fictional demo records; no real crawl of demo URLs occurred.";

const CLIENT_BLOCK_KINDS = new Set(["heading", "paragraph", "emphasis", "bullet"]);

function sanitizeClientBlock(block, index) {
  return {
    id: typeof block?.id === "string" && block.id ? block.id.slice(0, 80) : `block-${index + 1}`,
    kind: CLIENT_BLOCK_KINDS.has(block?.kind) ? block.kind : "paragraph",
    text: clean(block?.text),
    locked: block?.locked === true,
  };
}

function createClientDocument(meta, blocks) {
  return {
    version: 1,
    title: clean(meta?.title || "Smart Web Advisors Assessment"),
    type: meta?.type === "paid" ? "paid" : "complimentary",
    preparedFor: clean(meta?.preparedFor || "Unknown business"),
    branch: clean(meta?.branch || "Main"),
    preparedAt: clean(meta?.preparedAt || ""),
    status: clean(meta?.status || "draft"),
    blocks: (Array.isArray(blocks) ? blocks : []).map(sanitizeClientBlock).filter((block) => block.text),
  };
}

function normalizeClientDocument(source) {
  const existing = source.clientDocument && typeof source.clientDocument === "object" ? source.clientDocument : null;
  if (existing && Array.isArray(existing.blocks) && existing.blocks.length) return createClientDocument({ ...source, ...existing }, existing.blocks);
  const blocks = Array.isArray(source.blocks) && source.blocks.length ? source.blocks : (Array.isArray(source.sections) ? source.sections : []).map((text) => ({ kind: "paragraph", text }));
  if ((source.demoData === true || (Array.isArray(source.assumptions) && source.assumptions.some((item) => /fictional demo records/i.test(String(item))))) && !blocks.some((block) => /fictional demo records/i.test(block.text))) {
    blocks.push({ kind: "paragraph", text: DEMO_DISCLOSURE, locked: true });
  }
  return createClientDocument(source, blocks);
}

function renderClientBlock(block, render) {
  if (block.kind === "heading") render.heading(block.text);
  else if (block.kind === "bullet") render.bullet(block.text);
  else if (block.kind === "emphasis") render.emphasis(block.text);
  else render.paragraph(block.text);
}

function clientPayload(assessment) {
  const source = assessment && typeof assessment === "object" ? assessment : {};
  const clientDocument = normalizeClientDocument(source);
  return {
    title: clientDocument.title,
    type: clientDocument.type,
    preparedFor: clientDocument.preparedFor,
    branch: clientDocument.branch,
    preparedAt: clientDocument.preparedAt,
    status: clientDocument.status,
    clientDocument,
    sections: clientDocument.blocks.map((block) => block.text),
    previewEdited: source.previewEdited === true,
    demoData: source.demoData === true || (Array.isArray(source.assumptions) && source.assumptions.some((item) => /fictional demo records/i.test(String(item)))),
  };
}

function needsDemoDisclosure(data) {
  return data.demoData && !data.sections.some((section) => /fictional demo records/i.test(String(section)));
}

function normalizedRecommendation(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function sameRecommendation(a, b) {
  const left = normalizedRecommendation(a);
  const right = normalizedRecommendation(b);
  return Boolean(left && right && (left === right || left.includes(right) || right.includes(left)));
}

function sentencePart(label, value) {
  const body = clean(value).replace(/[.!?]+$/, "");
  return body ? `${label}: ${body}.` : `${label}: unavailable.`;
}

function sourceExportLine(item, demoData = false) {
  const date = String(item.observedAt || "").slice(0, 10) || "date unavailable";
  const source = item.url || "source unavailable";
  const retrieval = String(item.retrievalStatus || "");
  const status = String(item.status || "unavailable");
  const fixture = item.evidenceOrigin === "fixture" || retrieval === "fixture-not-retrieved" || (demoData && /\.example(?:\/|$)/i.test(source));
  if (retrieval === "retrieved") return `${source} — retrieved successfully ${date} — ${item.excerpt || "no excerpt"}`;
  if (fixture) return `${source} — fixture example dated ${date}; not retrieved — ${item.excerpt || "no excerpt"}`;
  if (status === "owner-reported" || retrieval === "owner-statement") return `${source} — owner statement dated ${date}; not independently retrieved — ${item.excerpt || "no excerpt"}`;
  if (status === "unavailable" || retrieval === "failed" || retrieval === "not-retrieved") {
    const access = item.accessState === "blocked" ? "blocked by retrieval safeguards or access limits" : item.accessState === "missing" ? "missing or unreachable" : "unavailable";
    return `${source} — not retrieved; evidence ${access} — ${item.excerpt || "no excerpt"}`;
  }
  return `${source} — recorded ${date}; retrieval not verified — ${item.excerpt || "no excerpt"}`;
}

function unicodeFontPath() {
  const candidates = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
  ];
  return candidates.find((candidate) => {
    try { return require("fs").existsSync(candidate); } catch { return false; }
  }) || "";
}

function pdfText(text, unicodeReady) {
  const cleaned = clean(text);
  if (unicodeReady) return cleaned;
  return cleaned.replace(/→/g, "->").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/—/g, "-").replace(/•/g, "*");
}

function heading(text) {
  return new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 180, after: 80 }, children: [new TextRun({ text, bold: true, color: "17365D", size: 24 })] });
}

function para(text, options = {}) {
  return new Paragraph({ spacing: { after: 90 }, children: [new TextRun({ text: clean(text), size: 21, ...options })] });
}

function bullet(text) {
  return new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: [new TextRun({ text: clean(text), size: 21 })] });
}

function docxChildren(data) {
  const children = [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 100 }, children: [new TextRun({ text: "Smart Web Advisors", bold: true, color: "17365D", size: 28 })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 150 }, children: [new TextRun({ text: data.clientDocument.title, bold: true, size: 31 })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 170 }, children: [new TextRun({ text: `Prepared for ${data.clientDocument.preparedFor} — ${data.clientDocument.branch}. Prepared ${String(data.clientDocument.preparedAt).slice(0, 10) || "date unavailable"}.`, size: 19, color: "5b6575" })] }),
  ];
  data.clientDocument.blocks.forEach((block) => renderClientBlock(block, {
    heading: (text) => children.push(heading(text)),
    paragraph: (text) => children.push(para(text)),
    emphasis: (text) => children.push(para(text, { bold: true, italics: true })),
    bullet: (text) => children.push(bullet(text)),
  }));
  return children;
}

async function buildDocxBuffer(assessment) {
  const data = clientPayload(assessment);
  const doc = new Document({
    creator: "Smart Web Advisors",
    title: data.title,
    description: "Client-ready assessment export; private advisor briefing excluded.",
    sections: [{
      properties: {},
      footers: {
        default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Smart Web Advisors — client report — page ", size: 16 }), new TextRun({ children: [PageNumber.CURRENT], size: 16 }), new TextRun({ text: " of ", size: 16 }), new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16 })] })] }),
      },
      children: docxChildren(data),
    }],
  });
  return Packer.toBuffer(doc);
}

function pdfContentWidth(doc, indent = 0) {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right - indent;
}

function pdfEnsureSpace(doc, needed) {
  const bottom = doc.page.height - doc.page.margins.bottom;
  if (doc.y + needed > bottom) doc.addPage();
}

function pdfWriteText(doc, text, options = {}) {
  const size = options.size || 10;
  const indent = options.indent || 0;
  const width = pdfContentWidth(doc, indent);
  const cleaned = pdfText(text, doc._swaUnicodeReady);
  doc.fontSize(size);
  const height = Math.max(14, doc.heightOfString(cleaned, { width, indent }) + 7);
  pdfEnsureSpace(doc, height);
  doc.fontSize(size).fillColor(options.color || "#222222").text(cleaned, { width, indent });
  doc.moveDown(0.25);
}

function pdfWriteHeading(doc, text) {
  doc.fontSize(12);
  const rendered = pdfText(text, doc._swaUnicodeReady);
  const height = Math.max(20, doc.heightOfString(rendered, { width: pdfContentWidth(doc) }) + 13);
  pdfEnsureSpace(doc, height + 26);
  doc.moveDown(0.25);
  doc.fontSize(12).fillColor("#17365D").text(rendered, { width: pdfContentWidth(doc) });
  doc.moveDown(0.15);
}

function pdfAddFooters(doc) {
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const width = pdfContentWidth(doc);
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fontSize(8).fillColor("#5b6575").text(`Smart Web Advisors — client report — page ${index + 1} of ${range.count}`, doc.page.margins.left, doc.page.height - 32, { width, align: "center", lineBreak: false });
    doc.page.margins.bottom = bottomMargin;
  }
}

function buildPdfBuffer(assessment) {
  const data = clientPayload(assessment);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", bufferPages: true, margins: { top: 50, bottom: 50, left: 54, right: 54 }, info: { Title: data.clientDocument.title, Author: "Smart Web Advisors" } });
    const fontPath = unicodeFontPath();
    doc._swaUnicodeReady = Boolean(fontPath);
    if (fontPath) doc.font(fontPath);
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(13).fillColor("#17365D").text("Smart Web Advisors", { align: "center" });
    doc.moveDown(0.3);
    doc.fontSize(16).fillColor("#111111").text(data.clientDocument.title, { align: "center" });
    doc.moveDown(0.25);
    doc.fontSize(9).fillColor("#5b6575").text(`Prepared for ${data.clientDocument.preparedFor} — ${data.clientDocument.branch}. Prepared ${String(data.clientDocument.preparedAt).slice(0, 10) || "date unavailable"}.`, { align: "center" });
    doc.moveDown(0.45);
    data.clientDocument.blocks.forEach((block) => renderClientBlock(block, {
      heading: (text) => pdfWriteHeading(doc, text),
      paragraph: (text) => pdfWriteText(doc, text, { size: data.type === "complimentary" ? 9.3 : 10 }),
      emphasis: (text) => pdfWriteText(doc, text, { size: data.type === "complimentary" ? 9.3 : 10, color: "#17365D" }),
      bullet: (text) => pdfWriteText(doc, `• ${text}`, { indent: 12, size: data.type === "complimentary" ? 9.1 : 10 }),
    }));
    pdfAddFooters(doc);
    doc.end();
  });
}

module.exports = { buildDocxBuffer, buildPdfBuffer, clientPayload, docxChildren, sourceExportLine, sameRecommendation, normalizeClientDocument };
