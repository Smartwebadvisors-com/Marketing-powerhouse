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
    store.workspaces.operator = sanitizeState(req.body);
    res.json(writeStore(store).workspaces.operator);
  });

  app.get("/api/bizdev/integrations", (req, res) => {
    res.json({
      marketingPowerhouse: {
        mode: "internal-instructions",
        status: "manual/fixture",
        version: "repository workflow; plugin reference 0.9.19, user-observed installed 0.9.22 unavailable here",
        detail: "Source-intelligence requirements are implemented as validated local structured synthesis; no hosted plugin API is claimed.",
      },
      businessGrowthAdvisor: capabilities(),
      recurringResearch: {
        enabled: false,
        status: "disabled",
        overlapProtection: "not active while disabled",
        dailyCap: 10,
        retryLimit: 0,
        timeZone: "operator configured",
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
    const quota = researchQuotaOk(workspace, 10);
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
        observedAt: new Date().toISOString(),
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

function mountPublicBizdev(app) {
  app.post("/api/public/review-request", express.json({ limit: "20kb" }), (req, res) => {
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
    let org = workspace.organizations.find((item) => (domain && normalizeDomain(item.domain || item.website) === domain) || workspace.contacts.some((contact) => contact.organizationId === item.id && normalizeEmail(contact.email) === email));
    const now = new Date().toISOString();
    let duplicate = Boolean(org);
    if (!org) {
      org = {
        id: uid("org"), name: String(req.body.business).trim(), alternateNames: [], industry: String(req.body.industry || "Unknown"), branch: "Main",
        serviceArea: String(req.body.serviceArea || workspace.setup.territory || "Unknown"), website: domain ? `https://${domain}` : "", domain,
        source: "inbound", firstSource: "inbound", referralPartner: "", status: "interested", inbound: true, interested: true, reviewRequested: true,
        createdAt: now, updatedAt: now,
      };
      workspace.organizations.unshift(org);
    } else {
      org.inbound = true;
      org.interested = true;
      org.reviewRequested = true;
      org.status = "interested";
      org.updatedAt = now;
    }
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
      fact: `The owner requested a review and described the main challenge as: ${String(req.body.mainChallenge).trim().slice(0, 500)}`,
      implication: "This is owner-reported intent and context, not independent evidence of a problem.",
      ownerQuestion: "What decision should this review help you make?",
      extractionStatus: "owner-reported", confidence: "medium", gaps: "Staging inbound form; evidence not independently verified.",
    });
    workspace.tasks = workspace.tasks.filter((task) => !(task.organizationId === org.id && task.kind === "requested-review" && task.status === "open"));
    workspace.tasks.unshift({ id: uid("task"), organizationId: org.id, kind: "requested-review", title: "Prepare requested complimentary review", owner: "Larry", dueDate: now.slice(0, 10), status: "open", createdAt: now });
    addActivity(workspace, org.id, duplicate ? "inbound-duplicate" : "inbound-request", "Staging inbound review request received; no marketing enrollment occurred");
    writeStore(store);
    res.json({ ok: true, status: duplicate ? "duplicate-review-updated" : "received", marketingEnrolled: false });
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
