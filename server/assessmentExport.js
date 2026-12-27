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

function clientPayload(assessment) {
  const source = assessment && typeof assessment === "object" ? assessment : {};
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
    assumptions: Array.isArray(source.assumptions) ? source.assumptions : [],
    unknowns: Array.isArray(source.unknowns) ? source.unknowns : [],
    sources: Array.isArray(source.sources) ? source.sources : [],
    funnel: source.funnel && typeof source.funnel === "object" ? source.funnel : null,
    contribution: source.contribution && typeof source.contribution === "object" ? source.contribution : null,
    priorities: Array.isArray(source.priorities) ? source.priorities : [],
    plan: Array.isArray(source.plan) ? source.plan : [],
    walkthrough: source.walkthrough && typeof source.walkthrough === "object" ? source.walkthrough : null,
    conflicts: Array.isArray(source.conflicts) ? source.conflicts : [],
    sections: Array.isArray(source.sections) ? source.sections.map(clean).filter(Boolean) : [],
  };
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
  if (data.type === "complimentary") {
    children.push(heading("What already works"));
    children.push(para(data.strengths[0]?.text || "Unavailable — no verified strength has been recorded."));
    children.push(heading("Opportunities to discuss"));
    if (data.opportunities.length) {
      data.opportunities.slice(0, 3).forEach((item, index) => {
        children.push(bullet(`${index + 1}. Observed: ${item.observation}`));
        children.push(bullet(`Try or confirm: ${item.tryOrConfirm}`));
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
    if (data.plan.length) {
      children.push(heading("90-day action plan"));
      data.plan.forEach((item) => children.push(bullet(`${item.when}: ${item.action} Owner: ${item.owner}. Resources: ${item.resources}. Measure: ${item.measure}. Stop rule: ${item.stopRule}`)));
    }
    if (data.walkthrough?.agenda) {
      children.push(heading("45-minute walkthrough agenda"));
      data.walkthrough.agenda.forEach((item) => children.push(bullet(item)));
    }
  }
  children.push(heading("Assumptions, unknowns and evidence"));
  [...data.assumptions, ...data.unknowns].forEach((item) => children.push(bullet(item)));
  if (data.conflicts.length) data.conflicts.forEach((item) => children.push(bullet(`Evidence conflict: ${item.note}`)));
  if (data.sources.length) data.sources.forEach((item) => children.push(bullet(`${item.url || "source unavailable"} — checked ${String(item.observedAt || "").slice(0, 10) || "date unavailable"} — ${item.excerpt || "no excerpt"}`)));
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
        default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Smart Web Advisors — client report — page ", size: 16 }), new TextRun({ children: [PageNumber.CURRENT], size: 16 })] })] }),
      },
      children: docxChildren(data),
    }],
  });
  return Packer.toBuffer(doc);
}

function pdfWriteText(doc, text, options = {}) {
  doc.fontSize(options.size || 10).fillColor(options.color || "#222222").text(clean(text), options);
}

function buildPdfBuffer(assessment) {
  const data = clientPayload(assessment);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margins: { top: 54, bottom: 54, left: 54, right: 54 }, info: { Title: data.title, Author: "Smart Web Advisors" } });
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
    const writeHeading = (text) => { doc.moveDown(0.35); doc.fontSize(12).fillColor("#17365D").text(text); doc.moveDown(0.15); };
    const writeBullet = (text) => pdfWriteText(doc, `• ${text}`, { indent: 12 });
    if (data.type === "complimentary") {
      writeHeading("What already works");
      pdfWriteText(doc, data.strengths[0]?.text || "Unavailable — no verified strength has been recorded.");
      writeHeading("Opportunities to discuss");
      if (data.opportunities.length) data.opportunities.slice(0, 3).forEach((item, index) => {
        writeBullet(`${index + 1}. Observed: ${item.observation}`);
        writeBullet(`Try or confirm: ${item.tryOrConfirm}`);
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
      writeHeading("90-day action plan");
      data.plan.forEach((item) => writeBullet(`${item.when}: ${item.action} Owner: ${item.owner}. Resources: ${item.resources}. Measure: ${item.measure}. Stop rule: ${item.stopRule}`));
      if (data.walkthrough?.agenda) {
        writeHeading("45-minute walkthrough agenda");
        data.walkthrough.agenda.forEach(writeBullet);
      }
    }
    writeHeading("Assumptions, unknowns and evidence");
    [...data.assumptions, ...data.unknowns].forEach(writeBullet);
    data.conflicts.forEach((item) => writeBullet(`Evidence conflict: ${item.note}`));
    if (data.sources.length) data.sources.forEach((item) => writeBullet(`${item.url || "source unavailable"} — checked ${String(item.observedAt || "").slice(0, 10) || "date unavailable"} — ${item.excerpt || "no excerpt"}`));
    else pdfWriteText(doc, "No public sources reviewed.");
    pdfWriteText(doc, "Public information alone cannot establish lost sales, profitability or how quickly staff respond.");
    doc.end();
  });
}

module.exports = { buildDocxBuffer, buildPdfBuffer, clientPayload };
