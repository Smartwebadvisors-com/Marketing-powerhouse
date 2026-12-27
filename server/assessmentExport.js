const {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  TextRun,
} = require("docx");
const PDFDocument = require("pdfkit");

function clean(value) {
  return String(value == null ? "" : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
}

const DEMO_DISCLOSURE = "Sample report: all businesses and observations are fictional. Demo URLs were not visited or retrieved.";
const BRAND_NAVY = "17365D";
const BRAND_TEAL = "0E7490";
const ACTION_FILL = "EEF5F8";
const TEXT_DARK = "1F2937";
const TEXT_MUTED = "5B6575";

function isSampleDisclosure(value) {
  return /fictional demo records|sample report: all businesses/i.test(String(value || ""));
}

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
  if ((source.demoData === true || (Array.isArray(source.assumptions) && source.assumptions.some((item) => isSampleDisclosure(item)))) && !blocks.some((block) => isSampleDisclosure(block.text))) {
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
    demoData: source.demoData === true || (Array.isArray(source.assumptions) && source.assumptions.some((item) => isSampleDisclosure(item))),
  };
}

function needsDemoDisclosure(data) {
  return data.demoData && !data.sections.some((section) => isSampleDisclosure(section));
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
  if (fixture) return `${source} — fictional sample URL recorded ${date}; it was not visited or retrieved — ${item.excerpt || "no excerpt"}`;
  if (status === "owner-reported" || retrieval === "owner-statement") return `${source} — owner statement dated ${date}; not independently retrieved — ${item.excerpt || "no excerpt"}`;
  if (status === "unavailable" || retrieval === "failed" || retrieval === "not-retrieved") {
    const access = item.accessState === "blocked" ? "blocked by retrieval safeguards or access limits" : item.accessState === "missing" ? "missing or unreachable" : "unavailable";
    return `${source} — not retrieved; evidence ${access} — ${item.excerpt || "no excerpt"}`;
  }
  return `${source} — recorded ${date}; retrieval not verified — ${item.excerpt || "no excerpt"}`;
}

function unicodeFontPaths() {
  const candidates = [
    ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"],
    ["/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"],
    ["/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"],
  ];
  return candidates.map(([regular, bold]) => ({ regular, bold })).find((pair) => {
    try { return require("fs").existsSync(pair.regular) && require("fs").existsSync(pair.bold); } catch { return false; }
  }) || null;
}

function pdfText(text, unicodeReady) {
  const cleaned = clean(text);
  if (unicodeReady) return cleaned;
  return cleaned.replace(/→/g, "->").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/—/g, "-").replace(/•/g, "*");
}

function sectionGroups(blocks) {
  const groups = [];
  let current = { heading: "", blocks: [] };
  (Array.isArray(blocks) ? blocks : []).forEach((block) => {
    if (block.kind === "heading") {
      if (current.heading || current.blocks.length) groups.push(current);
      current = { heading: block.text, blocks: [] };
    } else {
      current.blocks.push(block);
    }
  });
  if (current.heading || current.blocks.length) groups.push(current);
  return groups;
}

function isActionSection(headingText, type) {
  if (/what would make this useful|one improvement to try this week/i.test(headingText)) return true;
  return type === "paid" && /decision and recommendation|30\/60\/90-day action plan/i.test(headingText);
}

function run(text, options = {}) {
  return new TextRun({ text: clean(text), font: "Arial", ...options });
}

function para(text, options = {}) {
  const highlighted = options.highlighted === true;
  return new Paragraph({
    spacing: { after: highlighted ? 45 : 90 },
    shading: highlighted ? { type: ShadingType.CLEAR, fill: ACTION_FILL } : undefined,
    border: highlighted ? { left: { color: BRAND_TEAL, space: 5, style: BorderStyle.SINGLE, size: 16 } } : undefined,
    children: [run(text, { size: 21, color: options.color || TEXT_DARK, bold: options.bold === true, italics: options.italics === true })],
  });
}

function docxHeading(text, highlighted = false) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: highlighted ? 100 : 170, after: highlighted ? 55 : 75 },
    shading: highlighted ? { type: ShadingType.CLEAR, fill: ACTION_FILL } : undefined,
    border: highlighted ? { left: { color: BRAND_TEAL, space: 5, style: BorderStyle.SINGLE, size: 16 } } : undefined,
    children: [run(text, { bold: true, color: BRAND_NAVY, size: highlighted ? 24 : 23 })],
  });
}

function bullet(text, highlighted = false) {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: highlighted ? 40 : 58 },
    shading: highlighted ? { type: ShadingType.CLEAR, fill: ACTION_FILL } : undefined,
    border: highlighted ? { left: { color: BRAND_TEAL, space: 5, style: BorderStyle.SINGLE, size: 16 } } : undefined,
    children: [run(text, { size: 21, color: TEXT_DARK })],
  });
}

function docxChildren(data) {
  const typeLabel = data.type === "paid" ? "Paid assessment" : "Complimentary review";
  const children = [
    new Paragraph({ spacing: { after: 20 }, children: [run("Smart Web Advisors", { bold: true, color: BRAND_NAVY, size: 30 })] }),
    new Paragraph({ spacing: { after: 120 }, children: [run(typeLabel, { bold: true, color: BRAND_TEAL, size: 17 })] }),
    new Paragraph({ spacing: { after: 70 }, children: [run(data.clientDocument.title, { bold: true, color: "111827", size: 32 })] }),
    new Paragraph({
      spacing: { after: 150 },
      border: { bottom: { color: BRAND_TEAL, space: 8, style: BorderStyle.SINGLE, size: 12 } },
      children: [run(`Prepared for ${data.clientDocument.preparedFor} — ${data.clientDocument.branch}. Prepared ${String(data.clientDocument.preparedAt).slice(0, 10) || "date unavailable"}.`, { size: 19, color: TEXT_MUTED })],
    }),
  ];
  sectionGroups(data.clientDocument.blocks).forEach((group) => {
    const highlighted = isActionSection(group.heading, data.type);
    if (group.heading) children.push(docxHeading(group.heading, highlighted));
    group.blocks.forEach((block) => renderClientBlock(block, {
      heading: (text) => children.push(docxHeading(text, highlighted)),
      paragraph: (text) => children.push(para(text, { highlighted })),
      emphasis: (text) => children.push(para(text, { highlighted, bold: true, italics: true, color: BRAND_NAVY })),
      bullet: (text) => children.push(bullet(text, highlighted)),
    }));
  });
  return children;
}

async function buildDocxBuffer(assessment) {
  const data = clientPayload(assessment);
  const doc = new Document({
    creator: "Smart Web Advisors",
    title: data.title,
    description: "Client-ready assessment export; private advisor briefing excluded.",
    sections: [{
      properties: { page: { margin: { top: 820, right: 820, bottom: 820, left: 820 } } },
      footers: {
        default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Smart Web Advisors — client report — page ", font: "Arial", size: 16 }), new TextRun({ children: [PageNumber.CURRENT], font: "Arial", size: 16 }), new TextRun({ text: " of ", font: "Arial", size: 16 }), new TextRun({ children: [PageNumber.TOTAL_PAGES], font: "Arial", size: 16 })] })] }),
      },
      children: docxChildren(data),
    }],
  });
  return Packer.toBuffer(doc);
}

function pdfContentWidth(doc, inset = 0) {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right - inset;
}

function pdfEnsureSpace(doc, needed) {
  const bottom = doc.page.height - doc.page.margins.bottom;
  if (doc.y + needed > bottom) doc.addPage();
}

function pdfUseFont(doc, bold = false) {
  if (doc._swaUnicodeReady) doc.font(bold ? "swa-bold" : "swa-regular");
  else doc.font(bold ? "Helvetica-Bold" : "Helvetica");
}

function pdfMeasureText(doc, text, options = {}) {
  const size = options.size || 10.2;
  const width = options.width || pdfContentWidth(doc);
  pdfUseFont(doc, options.bold === true);
  doc.fontSize(size);
  return Math.max(12, doc.heightOfString(pdfText(text, doc._swaUnicodeReady), { width, lineGap: options.lineGap ?? 2.4 }));
}

function pdfWriteText(doc, text, options = {}) {
  const size = options.size || 10.2;
  const x = options.x ?? doc.page.margins.left;
  const width = options.width || pdfContentWidth(doc);
  const after = options.after ?? 4;
  const cleaned = pdfText(text, doc._swaUnicodeReady);
  const height = pdfMeasureText(doc, cleaned, { ...options, width, size }) + after;
  if (options.ensureSpace !== false) pdfEnsureSpace(doc, height);
  pdfUseFont(doc, options.bold === true);
  doc.fontSize(size).fillColor(options.color || "#1f2937").text(cleaned, x, doc.y, { width, lineGap: options.lineGap ?? 2.4 });
  doc.y += after;
}

function pdfBlockText(block) {
  return block.kind === "bullet" ? `• ${block.text}` : block.text;
}

function pdfCompact(data) {
  return data.type === "complimentary" && data.clientDocument.blocks.length >= 20;
}

function pdfBlockRhythm(data, block) {
  if (data.type === "paid") return { lineGap: 2.7, after: block.kind === "bullet" ? 4.5 : 5.5 };
  const compact = pdfCompact(data);
  return { lineGap: compact ? 2.35 : 3.2, after: block.kind === "bullet" ? (compact ? 3 : 6) : (compact ? 4 : 7) };
}

function pdfMeasureBlock(doc, block, width, data) {
  const compact = pdfCompact(data);
  const rhythm = pdfBlockRhythm(data, block);
  const size = data.type === "complimentary" ? (compact ? 10.0 : 10.9) : 10.4;
  return pdfMeasureText(doc, pdfBlockText(block), { width, size, bold: block.kind === "emphasis", lineGap: rhythm.lineGap }) + rhythm.after;
}

function pdfWriteBlock(doc, block, x, width, data) {
  const compact = pdfCompact(data);
  const rhythm = pdfBlockRhythm(data, block);
  const size = data.type === "complimentary" ? (compact ? 10.0 : 10.9) : 10.4;
  const isEmphasis = block.kind === "emphasis";
  pdfWriteText(doc, pdfBlockText(block), {
    x,
    width,
    size,
    bold: isEmphasis,
    color: isEmphasis ? "#17365d" : "#1f2937",
    after: rhythm.after,
    lineGap: rhythm.lineGap,
  });
}

function pdfWriteSectionHeading(doc, text, x, width, options = {}) {
  pdfWriteText(doc, text, {
    x,
    width,
    size: options.size || 11.4,
    bold: true,
    color: "#17365d",
    after: options.after ?? 5,
    lineGap: 2,
    ensureSpace: options.ensureSpace !== false,
  });
}

function pdfHeadingSize(data) {
  if (data.type === "paid") return 11.4;
  return pdfCompact(data) ? 11.1 : 11.9;
}

function pdfMeasureSection(doc, group, data, innerWidth) {
  const headingSize = pdfHeadingSize(data);
  const headingHeight = group.heading ? pdfMeasureText(doc, group.heading, { width: innerWidth, size: headingSize, bold: true, lineGap: 2 }) + 5 : 0;
  const bodyHeight = group.blocks.reduce((sum, block) => sum + pdfMeasureBlock(doc, block, innerWidth, data), 0);
  return headingHeight + bodyHeight;
}

function pdfRenderActionSection(doc, group, data) {
  const outerWidth = pdfContentWidth(doc);
  const compact = pdfCompact(data);
  const padX = compact ? 12 : 15;
  const padY = compact ? 8 : 11;
  const innerWidth = outerWidth - padX * 2;
  const contentHeight = pdfMeasureSection(doc, group, data, innerWidth);
  const totalHeight = contentHeight + padY * 2 + 3;
  pdfEnsureSpace(doc, totalHeight + 9);
  const x = doc.page.margins.left;
  const y = doc.y;
  doc.save();
  doc.roundedRect(x, y, outerWidth, totalHeight, 8).fill("#eef5f8");
  doc.rect(x, y, 4, totalHeight).fill("#0e7490");
  doc.restore();
  doc.y = y + padY;
  if (group.heading) pdfWriteSectionHeading(doc, group.heading, x + padX, innerWidth, { ensureSpace: false, size: pdfHeadingSize(data) });
  group.blocks.forEach((block) => pdfWriteBlock(doc, block, x + padX, innerWidth, data));
  doc.y = y + totalHeight + (compact ? 5 : 9);
  doc.fillColor("#1f2937");
}

function pdfRenderPaidPlanSection(doc, group, data) {
  const width = pdfContentWidth(doc);
  const headingSize = pdfHeadingSize(data);
  const introBlocks = [];
  const rows = [];
  const trailingBlocks = [];
  let sawRow = false;
  group.blocks.forEach((block) => {
    if (block.kind === "bullet") {
      sawRow = true;
      rows.push(block);
    } else if (sawRow) trailingBlocks.push(block);
    else introBlocks.push(block);
  });
  const headingHeight = group.heading ? pdfMeasureText(doc, group.heading, { width, size: headingSize, bold: true, lineGap: 2 }) + 5 : 0;
  const introHeight = introBlocks.reduce((sum, block) => sum + pdfMeasureBlock(doc, block, width, data), 0);
  pdfEnsureSpace(doc, 7 + headingHeight + introHeight + 8);
  doc.y += 7;
  if (group.heading) {
    pdfWriteSectionHeading(doc, group.heading, doc.page.margins.left, width, { ensureSpace: false, size: headingSize });
    const lineY = doc.y - 2;
    doc.save();
    doc.moveTo(doc.page.margins.left, lineY).lineTo(doc.page.margins.left + Math.min(92, width), lineY).lineWidth(0.8).strokeColor("#9cc5cf").stroke();
    doc.restore();
    doc.y += 3;
  }
  introBlocks.forEach((block) => pdfWriteBlock(doc, block, doc.page.margins.left, width, data));
  rows.forEach((block) => {
    const outerWidth = width;
    const padX = 12;
    const padY = 7;
    const innerWidth = outerWidth - padX * 2;
    const contentHeight = pdfMeasureBlock(doc, block, innerWidth, data);
    const totalHeight = contentHeight + padY * 2;
    pdfEnsureSpace(doc, totalHeight + 5);
    const x = doc.page.margins.left;
    const y = doc.y;
    doc.save();
    doc.roundedRect(x, y, outerWidth, totalHeight, 6).fill("#f3f7fa");
    doc.rect(x, y, 3, totalHeight).fill("#0e7490");
    doc.restore();
    doc.y = y + padY;
    pdfWriteBlock(doc, block, x + padX, innerWidth, data);
    doc.y = y + totalHeight + 5;
  });
  trailingBlocks.forEach((block) => pdfWriteBlock(doc, block, doc.page.margins.left, width, data));
}

function pdfRenderPlainSection(doc, group, data) {
  const compact = pdfCompact(data);
  const before = data.type === "paid" ? 9 : (compact ? 4 : 16);
  const width = pdfContentWidth(doc);
  const firstBlock = group.blocks[0];
  const headingHeight = group.heading ? pdfMeasureText(doc, group.heading, { width, size: pdfHeadingSize(data), bold: true, lineGap: 2 }) + (compact ? 4 : 5) : 0;
  const firstHeight = firstBlock ? pdfMeasureBlock(doc, firstBlock, width, data) : 0;
  pdfEnsureSpace(doc, before + headingHeight + firstHeight + 8);
  doc.y += before;
  if (group.heading) {
    pdfWriteSectionHeading(doc, group.heading, doc.page.margins.left, width, { ensureSpace: false, size: pdfHeadingSize(data) });
    const lineY = doc.y - 2;
    doc.save();
    doc.moveTo(doc.page.margins.left, lineY).lineTo(doc.page.margins.left + Math.min(92, width), lineY).lineWidth(0.8).strokeColor("#9cc5cf").stroke();
    doc.restore();
    doc.y += 3;
  }
  group.blocks.forEach((block) => pdfWriteBlock(doc, block, doc.page.margins.left + (block.kind === "bullet" ? 8 : 0), width - (block.kind === "bullet" ? 8 : 0), data));
}

function pdfAddFooters(doc) {
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const width = pdfContentWidth(doc);
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    pdfUseFont(doc, false);
    const footerY = doc.page.height - 31;
    doc.moveTo(doc.page.margins.left, footerY - 8).lineTo(doc.page.width - doc.page.margins.right, footerY - 8).lineWidth(0.5).strokeColor("#c7d2da").stroke();
    doc.fontSize(8).fillColor("#5b6575").text(`Smart Web Advisors — client report — page ${index + 1} of ${range.count}`, doc.page.margins.left, footerY, { width, align: "center", lineBreak: false });
    doc.page.margins.bottom = bottomMargin;
  }
}

function pdfWriteHeader(doc, data) {
  const width = pdfContentWidth(doc);
  const left = doc.page.margins.left;
  doc.rect(0, 0, doc.page.width, 8).fill("#17365d");
  doc.rect(0, 8, doc.page.width, 2).fill("#0e7490");
  pdfUseFont(doc, true);
  doc.fontSize(15).fillColor("#17365d").text("Smart Web Advisors", left, 28, { width: width - 130, lineBreak: false });
  pdfUseFont(doc, true);
  const label = data.type === "paid" ? "PAID ASSESSMENT" : "COMPLIMENTARY REVIEW";
  doc.fontSize(8.5).fillColor("#0e7490").text(label, left, 31, { width, align: "right", lineBreak: false });
  const titleY = 61;
  const title = pdfText(data.clientDocument.title, doc._swaUnicodeReady);
  pdfUseFont(doc, true);
  doc.fontSize(18).fillColor("#111827").text(title, left, titleY, { width, lineGap: 2 });
  const titleHeight = doc.heightOfString(title, { width, lineGap: 2 });
  const meta = `Prepared for ${data.clientDocument.preparedFor} — ${data.clientDocument.branch}. Prepared ${String(data.clientDocument.preparedAt).slice(0, 10) || "date unavailable"}.`;
  const metaY = titleY + titleHeight + 8;
  pdfUseFont(doc, false);
  doc.fontSize(9).fillColor("#5b6575").text(meta, left, metaY, { width, lineGap: 1.5 });
  const metaHeight = doc.heightOfString(meta, { width, lineGap: 1.5 });
  const ruleY = metaY + metaHeight + 10;
  doc.moveTo(left, ruleY).lineTo(left + width, ruleY).lineWidth(1).strokeColor("#9cc5cf").stroke();
  doc.y = ruleY + 15;
  doc.fillColor("#1f2937");
}

function buildPdfBuffer(assessment) {
  const data = clientPayload(assessment);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", bufferPages: true, margins: { top: 42, bottom: 52, left: 58, right: 58 }, info: { Title: data.clientDocument.title, Author: "Smart Web Advisors" } });
    const fonts = unicodeFontPaths();
    doc._swaUnicodeReady = Boolean(fonts);
    if (fonts) {
      doc.registerFont("swa-regular", fonts.regular);
      doc.registerFont("swa-bold", fonts.bold);
      doc.font("swa-regular");
    }
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    pdfWriteHeader(doc, data);
    sectionGroups(data.clientDocument.blocks).forEach((group) => {
      if (data.type === "paid" && /30\/60\/90-day action plan/i.test(group.heading)) pdfRenderPaidPlanSection(doc, group, data);
      else if (isActionSection(group.heading, data.type)) pdfRenderActionSection(doc, group, data);
      else pdfRenderPlainSection(doc, group, data);
    });
    pdfAddFooters(doc);
    doc.end();
  });
}

module.exports = { buildDocxBuffer, buildPdfBuffer, clientPayload, docxChildren, sourceExportLine, sameRecommendation, normalizeClientDocument };
