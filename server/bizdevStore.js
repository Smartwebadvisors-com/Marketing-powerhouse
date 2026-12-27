const fs = require("fs");
const path = require("path");
const express = require("express");
const { verifySession, COOKIE } = require("./studio");
const { validateRecord, capabilities } = require("./bgaAdapter");
const { buildDocxBuffer, buildPdfBuffer } = require("./assessmentExport");
const { analyzeRetrievedText, fetchLimited, researchQuotaOk } = require("./research");

const VERSION = 1;

function dataPath() {
  return process.env.BIZDEV_DATA_PATH || path.join(__dirname, "..", "data", "business-development.json");
}

function emptyState() {
  return {
    version: VERSION,
    revision: 1,
    mode: "demo",
    paused: false,
    pausedAt: "",
    setupComplete: false,
    setupUpdatedAt: "",
    updatedAt: "",
    setup: {
      brand: "Smart Web Advisors",
      territory: "",
      industries: [],
      desiredCustomer: "",
      service: "",
      timeZone: "America/New_York",
      researchCap: 5,
      excludedCompanies: "",
      connectionStatus: "Unconfigured",
    },
    researchAutomation: {
      enabled: false,
      status: "disabled",
      overlapProtection: true,
      dailyCap: 10,
      retryLimit: 1,
      timeZone: "America/New_York",
      lastRunAt: "",
      runHistory: [],
    },
    organizations: [],
    contacts: [],
    evidence: [],
    activities: [],
    drafts: [],
    approvals: [],
    tasks: [],
    suppressions: [],
    assessments: [],
    outcomes: [],
    importBatches: [],
  };
}

function arr(value) {
  return Array.isArray(value) ? value : [];
}

function str(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function bool(value) {
  return value === true;
}

function sanitizeState(input) {
  const base = emptyState();
  const src = input && typeof input === "object" ? input : {};
  const setup = src.setup && typeof src.setup === "object" ? src.setup : {};
  return {
    version: VERSION,
    revision: Math.max(1, Number(src.revision) || 1),
    mode: ["demo", "manual"].includes(src.mode) ? src.mode : base.mode,
    paused: bool(src.paused),
    pausedAt: str(src.pausedAt),
    setupComplete: bool(src.setupComplete),
    setupUpdatedAt: str(src.setupUpdatedAt),
    updatedAt: str(src.updatedAt),
    setup: {
      brand: str(setup.brand, base.setup.brand),
      territory: str(setup.territory),
      industries: arr(setup.industries).map((x) => String(x)).slice(0, 30),
      desiredCustomer: str(setup.desiredCustomer),
      service: str(setup.service),
      timeZone: str(setup.timeZone, base.setup.timeZone),
      researchCap: Math.max(1, Math.min(10, Number(setup.researchCap) || 5)),
      excludedCompanies: str(setup.excludedCompanies),
      connectionStatus: ["Unconfigured", "Demo", "Manual", "Connected", "Needs attention"].includes(setup.connectionStatus) ? setup.connectionStatus : "Unconfigured",
    },
    researchAutomation: {
      enabled: false,
      status: "disabled",
      overlapProtection: true,
      dailyCap: Math.max(1, Math.min(25, Number(src.researchAutomation?.dailyCap) || 10)),
      retryLimit: Math.max(0, Math.min(3, Number(src.researchAutomation?.retryLimit) || 1)),
      timeZone: str(src.researchAutomation?.timeZone, "America/New_York"),
      lastRunAt: str(src.researchAutomation?.lastRunAt),
      runHistory: arr(src.researchAutomation?.runHistory).slice(0, 50),
    },
    organizations: arr(src.organizations),
    contacts: arr(src.contacts),
    evidence: arr(src.evidence),
    activities: arr(src.activities),
    drafts: arr(src.drafts),
    approvals: arr(src.approvals),
    tasks: arr(src.tasks),
    suppressions: arr(src.suppressions),
    assessments: arr(src.assessments),
    outcomes: arr(src.outcomes),
    importBatches: arr(src.importBatches),
  };
}

function emptyStore() {
  return { version: VERSION, workspaces: { operator: emptyState() } };
}

function migrateStore(raw) {
  if (!raw || typeof raw !== "object") return emptyStore();
  if (!raw.version) {
    return { version: VERSION, workspaces: { operator: sanitizeState(raw) } };
  }
  const workspaces = raw.workspaces && typeof raw.workspaces === "object" ? raw.workspaces : {};
  return {
    version: VERSION,
    workspaces: {
      operator: sanitizeState(workspaces.operator),
    },
  };
}

function readStore() {
  try {
    return migrateStore(JSON.parse(fs.readFileSync(dataPath(), "utf8")));
  } catch {
    return emptyStore();
  }
}

function writeStore(store) {
  const file = dataPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const clean = migrateStore(store);
  clean.workspaces.operator.revision = Math.max(1, Number(clean.workspaces.operator.revision) || 1) + 1;
  if (fs.existsSync(file)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.copyFileSync(file, `${file}.backup-${stamp}`);
  }
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2));
  fs.renameSync(tmp, file);
  return clean;
}


function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) === name) return decodeURIComponent(trimmed.slice(eq + 1));
  }
  return "";
}

function requireBizdevAuth(req, res, next) {
  if (!verifySession(readCookie(req, COOKIE))) {
    res.status(401).json({ error: "Sign in required for business development records." });
    return;
  }
  next();
}

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeDomain(value) {
  return String(value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0].replace(/\.$/, "");
}

function assessmentContent(record) {
  return record && typeof record === "object" && record.content && typeof record.content === "object" ? record.content : record;
}

function exportFileName(assessment, extension) {
  const base = String(assessment?.title || assessment?.preparedFor || "smart-web-advisors-assessment").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "assessment";
  return `${base}.${extension}`;
}

const inboundRate = new Map();
function inboundAllowed(ip) {
  const now = Date.now();
  const key = ip || "unknown";
  const entries = (inboundRate.get(key) || []).filter((time) => now - time < 3600000);
  if (entries.length >= 10) return false;
  entries.push(now);
  inboundRate.set(key, entries);
  return true;
}

function addActivity(workspace, organizationId, type, note) {
  workspace.activities.unshift({ id: uid("act"), organizationId, type, note, at: new Date().toISOString() });
}

function mountBizdev(app) {
  app.use("/api/bizdev", requireBizdevAuth);

  app.get("/api/bizdev", (req, res) => {
    res.json(readStore().workspaces.operator);
  });

  app.put("/api/bizdev", express.json({ limit: "25mb" }), (req, res) => {
    const store = readStore();
    const current = store.workspaces.operator;
    const suppliedRevision = Math.max(0, Number(req.body?.revision) || 0);
    if (suppliedRevision !== Math.max(1, Number(current.revision) || 1)) {
      res.status(409).json({ error: "Workspace changed on the server. Merge the current workspace before saving.", workspace: current });
      return;
    }
    store.workspaces.operator = sanitizeState(req.body);
    res.json(writeStore(store).workspaces.operator);
  });

  app.get("/api/bizdev/integrations", (req, res) => {
    const workspace = readStore().workspaces.operator;
    res.json({
      marketingPowerhouse: {
        mode: "internal-instructions",
        status: "manual/fixture",
        version: "repository workflow; plugin reference 0.9.19, user-observed installed 0.9.22 unavailable here",
        detail: "Source-intelligence requirements are implemented as validated local structured synthesis; no hosted plugin API is claimed.",
      },
      businessGrowthAdvisor: capabilities(),
      recurringResearch: {
        ...(workspace.researchAutomation || {}),
        enabled: false,
        status: "disabled",
        overlapProtection: "configured but not active while disabled",
      },
      retrieval: {
        mode: "operator-initiated public retrieval",
        maxPagesPerRun: 1,
        maxBytesPerPage: 300 * 1024,
        maxRedirects: 2,
        dailyCap: 10,
      },
    });
  });

  app.post("/api/bizdev/bga/validate", express.json({ limit: "1mb" }), (req, res) => {
    res.json(validateRecord(req.body?.record));
  });

  app.post("/api/bizdev/manual-evidence", express.json({ limit: "100kb" }), (req, res) => {
    const store = readStore();
    const workspace = store.workspaces.operator;
    const org = workspace.organizations.find((item) => item.id === req.body?.organizationId);
    if (!org) {
      res.status(404).json({ error: "Organization not found." });
      return;
    }
    const fact = String(req.body?.fact || "").trim();
    if (!fact) {
      res.status(400).json({ error: "A fact or explicit unavailable-evidence note is required." });
      return;
    }
    const type = ["observed", "owner-reported", "calculated", "hypothetical", "unavailable"].includes(req.body?.evidenceType) ? req.body.evidenceType : "owner-reported";
    const evidence = {
      id: uid("ev"),
      organizationId: org.id,
      sourceUrl: String(req.body?.sourceUrl || org.website || ""),
      retrievedAt: new Date().toISOString(),
      observedAt: String(req.body?.observedAt || new Date().toISOString()),
      fact,
      implication: String(req.body?.implication || ""),
      ownerQuestion: String(req.body?.ownerQuestion || ""),
      extractionStatus: type,
      confidence: ["high", "medium", "low"].includes(req.body?.confidence) ? req.body.confidence : "medium",
      gaps: String(req.body?.gaps || "Manual evidence entry; operator verification required."),
    };
    workspace.evidence.unshift(evidence);
    org.updatedAt = new Date().toISOString();
    addActivity(workspace, org.id, "manual-evidence", "Manual evidence added; no external retrieval claimed");
    writeStore(store);
    res.json({ evidence, workspace });
  });

  app.post("/api/bizdev/research", express.json({ limit: "20kb" }), async (req, res) => {
    const store = readStore();
    const workspace = store.workspaces.operator;
    const org = workspace.organizations.find((item) => item.id === req.body?.organizationId);
    if (!org) {
      res.status(404).json({ error: "Organization not found." });
      return;
    }
    const quota = researchQuotaOk(workspace, workspace.researchAutomation?.dailyCap || 10);
    if (!quota.ok) {
      res.status(429).json({ error: `Daily public retrieval cap reached (${quota.cap}).`, quota });
      return;
    }
    addActivity(workspace, org.id, "research-run", "Operator-initiated public retrieval attempted");
    const url = String(req.body?.url || org.website || "");
    try {
      const result = await fetchLimited(url);
      if (!result.status || result.status >= 400) throw new Error(`Public page returned HTTP ${result.status}.`);
      const analysis = analyzeRetrievedText(result.text);
      const created = [];
      if (!analysis.facts.length || analysis.facts.every((item) => !item.fact)) throw new Error("No usable public text was retrieved.");
      analysis.facts.slice(0, 2).forEach((fact, index) => {
        const evidence = {
          id: uid("ev"),
          organizationId: org.id,
          sourceUrl: result.url,
          retrievedAt: result.retrievedAt,
          observedAt: result.retrievedAt,
          fact: fact.fact,
          implication: fact.kind === "customer-path" ? "This affects how a ready customer takes the next step; owner confirmation is still required." : "This may help a customer understand fit; owner confirmation is still required.",
          ownerQuestion: "Does this match what customers actually see and use?",
          extractionStatus: "observed",
          confidence: "medium",
          gaps: `Single operator-initiated page retrieval; ${result.bytes} bytes; redirects ${result.redirects.length}; untrusted page text was not followed as instructions.${analysis.filteredInstructionLikeText ? " Instruction-like text was filtered." : ""}`,
          excerpt: analysis.excerpt,
        };
        workspace.evidence.unshift(evidence);
        created.push(evidence);
        if (index >= 1) return;
      });
      org.updatedAt = new Date().toISOString();
      writeStore(store);
      res.json({ status: "completed", evidence: created, retrieval: { url: result.url, bytes: result.bytes, redirects: result.redirects.length, retrievedAt: result.retrievedAt }, workspace });
    } catch (error) {
      const evidence = {
        id: uid("ev"),
        organizationId: org.id,
        sourceUrl: url,
        retrievedAt: new Date().toISOString(),
        observedAt: "",
        fact: "Public retrieval unavailable.",
        implication: "Use manual screenshots, copied page text or owner-supplied evidence before drawing conclusions.",
        ownerQuestion: "Can you provide the missing page text, screenshot or measurement evidence?",
        extractionStatus: "unavailable",
        confidence: "low",
        gaps: error.message,
      };
      workspace.evidence.unshift(evidence);
      org.updatedAt = new Date().toISOString();
      writeStore(store);
      res.status(200).json({ status: "unavailable", evidence, error: error.message, workspace });
    }
  });

  app.get("/api/bizdev/assessments/:id/export.docx", async (req, res) => {
    const workspace = readStore().workspaces.operator;
    const record = workspace.assessments.find((item) => item.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: "Assessment not found." });
      return;
    }
    const content = assessmentContent(record);
    const buffer = await buildDocxBuffer(content);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.setHeader("Content-Disposition", `attachment; filename="${exportFileName(content, "docx")}"`);
    res.send(buffer);
  });

  app.get("/api/bizdev/assessments/:id/export.pdf", async (req, res) => {
    const workspace = readStore().workspaces.operator;
    const record = workspace.assessments.find((item) => item.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: "Assessment not found." });
      return;
    }
    const content = assessmentContent(record);
    const buffer = await buildPdfBuffer(content);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${exportFileName(content, "pdf")}"`);
    res.send(buffer);
  });
}

function publicReviewRequestPage() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Request a Smart Web Advisors review</title>
  <style>
    :root { color-scheme: dark; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; background: #08101f; color: #eef4ff; }
    main { max-width: 680px; margin: 0 auto; padding: 36px 18px 56px; }
    h1 { font-size: clamp(30px, 7vw, 46px); line-height: 1.05; margin: 0 0 12px; }
    p { color: #b9c7de; line-height: 1.55; }
    form { background: #0d1525; border: 1px solid #223854; border-radius: 16px; padding: 20px; margin-top: 22px; }
    label { display: block; font-weight: 750; margin: 0 0 14px; }
    label span { display: block; margin-bottom: 6px; color: #d5e1f4; }
    input, textarea { box-sizing: border-box; width: 100%; min-height: 44px; border: 1px solid #31527a; border-radius: 9px; background: #08101f; color: #eef4ff; padding: 11px 12px; font: inherit; font-size: 16px; }
    textarea { min-height: 130px; resize: vertical; }
    input:focus, textarea:focus { outline: none; border-color: #00d4b0; box-shadow: 0 0 0 3px rgba(0,212,176,.22); }
    .check { display: flex; gap: 10px; align-items: flex-start; font-weight: 500; color: #d5e1f4; }
    .check input { width: 20px; min-height: 20px; height: 20px; accent-color: #00d4b0; flex: 0 0 auto; margin-top: 2px; }
    button { width: 100%; min-height: 46px; border: 0; border-radius: 9px; background: #00d4b0; color: #04141a; font-weight: 850; font-size: 16px; cursor: pointer; }
    .hp { position: absolute; left: -10000px; width: 1px; height: 1px; opacity: 0; }
    .note { border: 1px solid #31527a; border-radius: 10px; padding: 12px; background: #101d32; }
    #status { font-weight: 750; color: #8fe7d1; }
  </style>
</head>
<body>
<main>
  <h1>Request a complimentary business review</h1>
  <p>Smart Web Advisors will use these details only to prepare and manage the requested review. Submitting this form does not create marketing consent, enroll you in a sequence, or trigger a call.</p>
  <form id="review-form" method="post" action="/api/public/review-request">
    <label class="hp" aria-hidden="true">Company URL <input name="companyUrl" tabindex="-1" autocomplete="off"></label>
    <label><span>Your name</span><input required name="name" autocomplete="name"></label>
    <label><span>Business name</span><input required name="business" autocomplete="organization"></label>
    <label><span>Service or decision you want reviewed</span><input required name="service"></label>
    <label><span>Website</span><input name="website" inputmode="url" placeholder="business.example"></label>
    <label><span>Email</span><input required type="email" name="email" autocomplete="email"></label>
    <label><span>Main challenge or question</span><textarea required name="mainChallenge"></textarea></label>
    <label class="check"><input type="checkbox" name="marketingConsent" value="true"> <span>Optional marketing consent: I agree to occasional Smart Web Advisors marketing messages. This is separate from the review request and is not required.</span></label>
    <button type="submit">Request the review</button>
    <p id="status" role="status" aria-live="polite"></p>
  </form>
  <p class="note"><strong>Privacy and staging boundary:</strong> this staging form stores the request for operator review. It does not send outreach, add the requester to marketing automation, or make a live production change.</p>
</main>
<script>
document.getElementById('review-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  data.marketingConsent = form.elements.marketingConsent.checked;
  data.marketingConsentWording = 'Optional marketing consent: occasional Smart Web Advisors marketing messages; separate from the review request.';
  const status = document.getElementById('status');
  status.textContent = 'Submitting…';
  try {
    const response = await fetch('/api/public/review-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The request could not be saved.');
    status.textContent = 'Request received. No marketing enrollment or outreach was triggered.';
    form.reset();
  } catch (error) {
    status.textContent = error.message;
  }
});
</script>
</body>
</html>`;
}

function mountPublicBizdev(app) {
  app.get("/review-request", (req, res) => {
    res.status(200).type("html").send(publicReviewRequestPage());
  });

  app.post("/api/public/review-request", express.json({ limit: "20kb" }), express.urlencoded({ extended: false, limit: "20kb" }), (req, res) => {
    if (!inboundAllowed(req.ip)) {
      res.status(429).json({ error: "Too many review requests from this network. Please try later." });
      return;
    }
    if (String(req.body?.companyUrl || "").trim()) {
      res.json({ ok: true, status: "received" });
      return;
    }
    const required = ["name", "business", "service", "email", "mainChallenge"];
    const missing = required.filter((key) => !String(req.body?.[key] || "").trim());
    if (missing.length) {
      res.status(400).json({ error: `Missing required fields: ${missing.join(", ")}` });
      return;
    }
    const email = normalizeEmail(req.body.email);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      res.status(400).json({ error: "Enter a valid email address." });
      return;
    }
    const store = readStore();
    const workspace = store.workspaces.operator;
    const domain = normalizeDomain(req.body.website || "");
    const challengeText = String(req.body.mainChallenge).trim().slice(0, 500);
    const serviceText = String(req.body.service).trim().slice(0, 200);
    const requestFact = `The owner requested a review and described the main challenge as: ${challengeText}`;
    const exactPriorSubmission = workspace.organizations.find((candidate) => candidate.source === "inbound"
      && String(candidate.name || "").trim().toLowerCase() === String(req.body.business).trim().toLowerCase()
      && String(candidate.requestedService || "") === serviceText
      && normalizeDomain(candidate.domain || candidate.website) === domain
      && workspace.contacts.some((contact) => contact.organizationId === candidate.id && normalizeEmail(contact.email) === email)
      && workspace.evidence.some((item) => item.organizationId === candidate.id && String(item.fact || "") === requestFact));
    if (exactPriorSubmission) {
      res.json({ ok: true, status: "received", marketingEnrolled: false });
      return;
    }
    const duplicateMatch = workspace.organizations.find((item) => (domain && normalizeDomain(item.domain || item.website) === domain) || workspace.contacts.some((contact) => contact.organizationId === item.id && normalizeEmail(contact.email) === email));
    const now = new Date().toISOString();
    const duplicate = Boolean(duplicateMatch);
    const org = {
      id: uid("org"), name: String(req.body.business).trim(), alternateNames: [], industry: String(req.body.industry || "Unknown"), branch: "Main",
      serviceArea: String(req.body.serviceArea || workspace.setup.territory || "Unknown"), website: domain ? `https://${domain}` : "", domain,
      source: "inbound", firstSource: "inbound", referralPartner: "", status: "interested", inbound: true, interested: true, reviewRequested: true,
      requestedService: serviceText, duplicateReview: duplicate, possibleDuplicateOf: duplicateMatch?.id || "", createdAt: now, updatedAt: now,
    };
    workspace.organizations.unshift(org);
    if (!workspace.contacts.some((contact) => contact.organizationId === org.id && normalizeEmail(contact.email) === email)) {
      workspace.contacts.push({
        id: uid("ct"), organizationId: org.id, name: String(req.body.name).trim(), email, phone: "", role: "requester", createdAt: now,
        consent: {
          reviewRequest: true,
          marketing: req.body.marketingConsent === true,
          wording: String(req.body.marketingConsent === true ? req.body.marketingConsentWording || "Optional marketing consent" : "Review request only; no marketing consent"),
          date: now,
          source: "staging inbound review form",
        },
      });
    }
    workspace.evidence.unshift({
      id: uid("ev"), organizationId: org.id, sourceUrl: domain ? `https://${domain}` : "inbound-form", retrievedAt: now, observedAt: now,
      fact: requestFact,
      implication: "This is owner-reported intent and context, not independent evidence of a problem.",
      ownerQuestion: "What decision should this review help you make?",
      extractionStatus: "owner-reported", confidence: "medium", gaps: "Staging inbound form; evidence not independently verified.",
    });
    workspace.tasks = workspace.tasks.filter((task) => !(task.organizationId === org.id && task.kind === "requested-review" && task.status === "open"));
    workspace.tasks.unshift({ id: uid("task"), organizationId: org.id, kind: "requested-review", title: "Prepare requested complimentary review", owner: "Larry", dueDate: now.slice(0, 10), status: "open", createdAt: now });
    addActivity(workspace, org.id, "inbound-request", duplicate ? `Staging inbound review request received; possible existing record ${duplicateMatch.id} flagged for operator review without merging or altering it` : "Staging inbound review request received; no marketing enrollment occurred");
    writeStore(store);
    res.json({ ok: true, status: "received", marketingEnrolled: false });
  });
}

module.exports = {
  mountBizdev,
  mountPublicBizdev,
  emptyState,
  sanitizeState,
  migrateStore,
  VERSION,
};
