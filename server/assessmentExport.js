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

function clientPayload(assessment) {
  const source = assessment && typeof assessment === "object" ? assessment : {};
  const assumptions = Array.isArray(source.assumptions) ? source.assumptions : [];
  return {
    title: clean(source.title || "Smart Web Advisors Assessment"),
    type: source.type === "paid" ? "paid" : "complimentary",
    preparedFor: clean(source.preparedFor || "Unknown business"),
    branch: clean(source.branch || "Main"),
    preparedAt: clean(source.preparedAt || ""),
    status: clean(source.status || "draft"),
    strengths: Array.isArray(source.strengths) ? source.strengths : [],
    opportunities: Array.isArray(source.opportunities) ? source.opportunities : [],
    action: source.action && typeof source.action === "object" ? source.action : {},
    questions: Array.isArray(source.questions) ? source.questions : [],
    hypotheses: Array.isArray(source.hypotheses) ? source.hypotheses : [],
    assumptions,
    unknowns: Array.isArray(source.unknowns) ? source.unknowns : [],
    sources: Array.isArray(source.sources) ? source.sources : [],
    funnel: source.funnel && typeof source.funnel === "object" ? source.funnel : null,
    contribution: source.contribution && typeof source.contribution === "object" ? source.contribution : null,
    priorities: Array.isArray(source.priorities) ? source.priorities : [],
    plan: Array.isArray(source.plan) ? source.plan : [],
    walkthrough: source.walkthrough && typeof source.walkthrough === "object" ? source.walkthrough : null,
    conflicts: Array.isArray(source.conflicts) ? source.conflicts : [],
    sections: Array.isArray(source.sections) ? source.sections.map(clean).filter(Boolean) : [],
    previewEdited: source.previewEdited === true,
    demoData: source.demoData === true || assumptions.some((item) => /fictional demo records/i.test(String(item))),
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
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: "Smart Web Advisors", bold: true, color: "17365D", size: 28 })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 180 }, children: [new TextRun({ text: data.title, bold: true, size: 32 })] }),
    para(`Prepared for ${data.preparedFor} — ${data.branch}. Prepared ${String(data.preparedAt).slice(0, 10) || "date unavailable"}. Status: ${data.status}.`),
  ];
  if (data.previewEdited) {
    children.push(heading("Edited client preview"));
    data.sections.forEach((section) => children.push(para(section)));
    if (needsDemoDisclosure(data)) {
      children.push(heading("Demo data disclosure"));
      children.push(para(DEMO_DISCLOSURE));
    }
    if (data.type === "paid" && data.walkthrough?.agenda) {
      children.push(heading("45-minute walkthrough agenda"));
      data.walkthrough.agenda.forEach((item) => children.push(bullet(item)));
    }
    return children;
  }
  if (data.type === "complimentary") {
    children.push(heading("What already works"));
    children.push(para(data.strengths[0]?.text || "Unavailable — no verified strength has been recorded."));
    children.push(heading("Opportunities to discuss"));
    if (data.opportunities.length) {
      data.opportunities.slice(0, 3).forEach((item, index) => {
        children.push(bullet(`${index + 1}. Observed: ${item.observation}`));
        if (!sameRecommendation(item.tryOrConfirm, data.action?.description)) children.push(bullet(`Try or confirm: ${item.tryOrConfirm}`));
        children.push(bullet(`Owner question: ${item.ownerQuestion}`));
      });
    } else children.push(para("Unavailable until supported evidence is collected. No padding is added."));
    children.push(heading("One improvement to try this week"));
    children.push(para(`${data.action.title || "Unavailable"} — ${data.action.description || "Collect missing evidence first."}`));
    children.push(para(`Measure: ${data.action.measure || "Unavailable"}`));
    if (data.hypotheses.length) {
      children.push(heading("Hypotheses to verify — not findings"));
      data.hypotheses.forEach((item) => children.push(bullet(item)));
    }
    children.push(heading("For the 15-minute conversation"));
    data.questions.slice(0, 6).forEach((item) => children.push(bullet(item)));
  } else {
    children.push(heading("Assessment summary"));
    data.sections.forEach((section) => children.push(para(section)));
    const planInSections = data.sections.some((section) => /Days 1–30:/.test(String(section)));
    if (data.plan.length && !planInSections) {
      children.push(heading("90-day action plan"));
      data.plan.forEach((item) => children.push(bullet([`${item.when}: ${clean(item.action).replace(/[.!?]+$/, "")}.`, sentencePart("Owner", item.owner), sentencePart("Resources", item.resources), sentencePart("Measure", item.measure), sentencePart("Stop rule", item.stopRule)].join(" "))));
    }
    if (data.walkthrough?.agenda) {
      children.push(heading("45-minute walkthrough agenda"));
      data.walkthrough.agenda.forEach((item) => children.push(bullet(item)));
    }
  }
  children.push(heading("Assumptions, unknowns and evidence"));
  [...data.assumptions, ...data.unknowns].forEach((item) => children.push(bullet(item)));
  if (data.conflicts.length) data.conflicts.forEach((item) => children.push(bullet(`Evidence conflict: ${item.note}`)));
  if (data.sources.length) data.sources.forEach((item) => children.push(bullet(sourceExportLine(item, data.demoData))));
  else children.push(para("No public sources reviewed."));
  children.push(para("Public information alone cannot establish lost sales, profitability or how quickly staff respond."));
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
    const doc = new PDFDocument({ size: "LETTER", bufferPages: true, margins: { top: 54, bottom: 54, left: 54, right: 54 }, info: { Title: data.title, Author: "Smart Web Advisors" } });
    const fontPath = unicodeFontPath();
    doc._swaUnicodeReady = Boolean(fontPath);
    if (fontPath) doc.font(fontPath);
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(13).fillColor("#17365D").text("Smart Web Advisors", { align: "center" });
    doc.moveDown(0.4);
    doc.fontSize(17).fillColor("#111111").text(data.title, { align: "center" });
    doc.moveDown(0.6);
    pdfWriteText(doc, `Prepared for ${data.preparedFor} — ${data.branch}. Prepared ${String(data.preparedAt).slice(0, 10) || "date unavailable"}. Status: ${data.status}.`);
    doc.moveDown(0.5);
    const writeHeading = (text) => pdfWriteHeading(doc, text);
    const writeBullet = (text) => pdfWriteText(doc, `• ${text}`, { indent: 12 });
    if (data.previewEdited) {
      writeHeading("Edited client preview");
      data.sections.forEach((section) => pdfWriteText(doc, section));
      if (needsDemoDisclosure(data)) {
        writeHeading("Demo data disclosure");
        pdfWriteText(doc, DEMO_DISCLOSURE);
      }
      if (data.type === "paid" && data.walkthrough?.agenda) {
        writeHeading("45-minute walkthrough agenda");
        data.walkthrough.agenda.forEach(writeBullet);
      }
      pdfAddFooters(doc);
      doc.end();
      return;
    }
    if (data.type === "complimentary") {
      writeHeading("What already works");
      pdfWriteText(doc, data.strengths[0]?.text || "Unavailable — no verified strength has been recorded.");
      writeHeading("Opportunities to discuss");
      if (data.opportunities.length) data.opportunities.slice(0, 3).forEach((item, index) => {
        writeBullet(`${index + 1}. Observed: ${item.observation}`);
        if (!sameRecommendation(item.tryOrConfirm, data.action?.description)) writeBullet(`Try or confirm: ${item.tryOrConfirm}`);
        writeBullet(`Owner question: ${item.ownerQuestion}`);
      });
      else pdfWriteText(doc, "Unavailable until supported evidence is collected. No padding is added.");
      writeHeading("One improvement to try this week");
      pdfWriteText(doc, `${data.action.title || "Unavailable"} — ${data.action.description || "Collect missing evidence first."}`);
      pdfWriteText(doc, `Measure: ${data.action.measure || "Unavailable"}`);
      if (data.hypotheses.length) {
        writeHeading("Hypotheses to verify — not findings");
        data.hypotheses.forEach(writeBullet);
      }
      writeHeading("For the 15-minute conversation");
      data.questions.slice(0, 6).forEach(writeBullet);
    } else {
      writeHeading("Assessment summary");
      data.sections.forEach((section) => pdfWriteText(doc, section));
      const planInSections = data.sections.some((section) => /Days 1–30:/.test(String(section)));
      if (!planInSections) writeHeading("90-day action plan");
      if (!planInSections) data.plan.forEach((item) => writeBullet([`${item.when}: ${clean(item.action).replace(/[.!?]+$/, "")}.`, sentencePart("Owner", item.owner), sentencePart("Resources", item.resources), sentencePart("Measure", item.measure), sentencePart("Stop rule", item.stopRule)].join(" ")));
      if (data.walkthrough?.agenda) {
        writeHeading("45-minute walkthrough agenda");
        data.walkthrough.agenda.forEach(writeBullet);
      }
    }
    writeHeading("Assumptions, unknowns and evidence");
    [...data.assumptions, ...data.unknowns].forEach(writeBullet);
    data.conflicts.forEach((item) => writeBullet(`Evidence conflict: ${item.note}`));
    if (data.sources.length) data.sources.forEach((item) => writeBullet(sourceExportLine(item, data.demoData)));
    else pdfWriteText(doc, "No public sources reviewed.");
    pdfWriteText(doc, "Public information alone cannot establish lost sales, profitability or how quickly staff respond.");
    pdfAddFooters(doc);
    doc.end();
  });
}

module.exports = { buildDocxBuffer, buildPdfBuffer, clientPayload, docxChildren, sourceExportLine, sameRecommendation };
