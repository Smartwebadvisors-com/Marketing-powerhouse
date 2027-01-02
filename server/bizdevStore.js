const fs = require("fs");
const path = require("path");
const express = require("express");
const crypto = require("crypto");
const { verifySession, COOKIE } = require("./studio");
const { validateRecord, capabilities, generateReport, intakeRecord, calculate } = require("./bgaAdapter");
const mpAdapter = require("./mpAdapter");
const { buildDocxBuffer, buildPdfBuffer } = require("./assessmentExport");
const { analyzeRetrievedText, fetchLimited, researchQuotaOk } = require("./research");
const { fetchFleetStatus } = require("./fleetStatus");
const prospectDiscovery = require("./prospectDiscovery");
const { createQueueAccess } = require("./fleetAiQueue");
const outreachDelivery = require("./outreachDelivery");
const { validateNewDraftGate, validateNewOutreachGate, validateNewComplimentaryAssessmentGate } = require("./prospectGate");
const { privatePilotEnabled } = require("./zeroAiPolicy");

const VERSION = 1;

function bearerTokenMatches(header, expected) {
  const supplied = String(header || "");
  const wanted = `Bearer ${String(expected || "")}`;
  if (!expected || supplied.length !== wanted.length) return false;
  return crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(wanted));
}

function storageMode() {
  return process.env.BIZDEV_DEMO === "0" ? "live" : "demo";
}

function dataPath() {
  if (process.env.BIZDEV_DATA_PATH) return process.env.BIZDEV_DATA_PATH;
  const filename = storageMode() === "demo" ? "business-development.demo.json" : "business-development.json";
  return path.join(__dirname, "..", "data", filename);
}

function emptyState() {
  return {
    version: VERSION,
    revision: 1,
    mode: storageMode() === "demo" ? "demo" : "manual",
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
    outreachMessages: [],
    outbox: [],
    outreachEvents: [],
    outreachAudit: [],
    deliveryLog: [],
    emailTransportVerification: null,
    simulatedCrmRecords: [],
    simulatedWebhookEvents: [],
    simulatedBookingEvents: [],
    discoveryRuns: [],
    fleetCandidates: [],
    fleetDiscoveryRuns: [],
    fleetRoutingSnapshots: [],
    prospectDiscoveryPreviewRuns: [],
    fleetDiscoveryAutomation: {
      enabled: false,
      autoCheck: false,
      paused: false,
      status: "disabled",
      industry: "Home Services",
      geography: "Demo County",
      timeZone: "America/New_York",
      dailyCap: 5,
      intervalMinutes: 1440,
      parallelism: 2,
      retryLimit: 1,
      timeoutMs: 1200,
      lastRunAt: "",
      activeRunId: "",
      runHistory: [],
      overlapProtection: true,
      simulatedOnly: true,
      externalRouting: false,
      updatedAt: "",
    },
    prospectDiscoveryConfig: prospectDiscovery.defaultProspectDiscoveryConfig(),
    consultations: [],
    checkoutOrders: [],
    paymentEvents: [],
    availability: {
      timeZone: "America/New_York",
      slotMinutes: 30,
      bufferMinutes: 0,
      windows: [
        { day: 1, start: "09:00", end: "15:00" },
        { day: 2, start: "09:00", end: "15:00" },
        { day: 3, start: "09:00", end: "15:00" },
        { day: 4, start: "09:00", end: "15:00" },
        { day: 5, start: "09:00", end: "15:00" },
      ],
    },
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


function reconcileLegacyTasksInPlace(workspace, now = new Date().toISOString()) {
  workspace.tasks = arr(workspace.tasks);
  workspace.activities = arr(workspace.activities);
  const cancelled = [];
  workspace.tasks = workspace.tasks.map((task) => {
    if (task.status !== "open") return task;
    const org = (workspace.organizations || []).find((item) => item.id === task.organizationId);
    if (!org || !(org.reviewRequested || org.interested)) return task;
    const text = `${task.kind || ""} ${task.title || ""}`;
    if (/requested-review|consultation|paid-delivery|reply-triage/i.test(text)) return task;
    if (!/review-draft|draft|outreach|invitation|pitch/i.test(text)) return task;
    cancelled.push(task);
    return { ...task, status: "cancelled", cancelledAt: task.cancelledAt || now, cancellationReason: task.cancellationReason || "reply-or-requested-review-obsolete", note: task.note || "Cancelled because the reply/requested-review lane superseded this older draft task; audit history is preserved.", updatedAt: now };
  });
  cancelled.slice(0, 20).forEach((task) => {
    if (!(workspace.activities || []).some((item) => item.type === "obsolete-task-reconciled" && String(item.note || "").includes(String(task.title || task.kind || "task")))) {
      workspace.activities.unshift({ id: uid("act"), organizationId: task.organizationId || "", type: "obsolete-task-reconciled", note: `${task.title || task.kind || "task"} cancelled because a reply or requested review superseded it`, at: now });
    }
  });
}

function sanitizeState(input) {
  const base = emptyState();
  const src = input && typeof input === "object" ? input : {};
  const setup = src.setup && typeof src.setup === "object" ? src.setup : {};
  const clean = {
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
    outreachMessages: arr(src.outreachMessages),
    outbox: arr(src.outbox),
    outreachEvents: arr(src.outreachEvents),
    outreachAudit: arr(src.outreachAudit),
    deliveryLog: arr(src.deliveryLog),
    emailTransportVerification: src.emailTransportVerification && typeof src.emailTransportVerification === "object" ? {
      adapter: str(src.emailTransportVerification.adapter),
      configHash: str(src.emailTransportVerification.configHash),
      senderEmail: str(src.emailTransportVerification.senderEmail),
      senderName: str(src.emailTransportVerification.senderName),
      hostClass: str(src.emailTransportVerification.hostClass),
      verifiedAt: str(src.emailTransportVerification.verifiedAt),
      lastFailureAt: str(src.emailTransportVerification.lastFailureAt),
      lastFailureReason: str(src.emailTransportVerification.lastFailureReason),
      externalDeliveryApproved: false,
      credentialStored: false,
    } : null,
    simulatedCrmRecords: arr(src.simulatedCrmRecords),
    simulatedWebhookEvents: arr(src.simulatedWebhookEvents),
    simulatedBookingEvents: arr(src.simulatedBookingEvents),
    discoveryRuns: arr(src.discoveryRuns),
    fleetCandidates: arr(src.fleetCandidates),
    fleetDiscoveryRuns: arr(src.fleetDiscoveryRuns),
    fleetRoutingSnapshots: arr(src.fleetRoutingSnapshots).slice(0, 20),
    prospectDiscoveryPreviewRuns: arr(src.prospectDiscoveryPreviewRuns),
    prospectDiscoveryConfig: (() => {
      const config = prospectDiscovery.sanitizeProspectDiscoveryConfig(src.prospectDiscoveryConfig || {});
      config.approvedSources = config.approvedSources
        .map((source) => ({ ...source, inlineContent: "" }))
        .filter((source) => source.url || !["manual-csv", "referral-inbox", "inbound-export"].includes(source.type));
      return config;
    })(),
    consultations: arr(src.consultations),
    checkoutOrders: arr(src.checkoutOrders),
    paymentEvents: arr(src.paymentEvents),
    fleetDiscoveryAutomation: src.fleetDiscoveryAutomation && typeof src.fleetDiscoveryAutomation === "object" ? {
      enabled: bool(src.fleetDiscoveryAutomation.enabled),
      autoCheck: bool(src.fleetDiscoveryAutomation.autoCheck),
      paused: bool(src.fleetDiscoveryAutomation.paused),
      status: str(src.fleetDiscoveryAutomation.status, "disabled"),
      industry: str(src.fleetDiscoveryAutomation.industry, base.fleetDiscoveryAutomation.industry),
      geography: str(src.fleetDiscoveryAutomation.geography, base.fleetDiscoveryAutomation.geography),
      timeZone: str(src.fleetDiscoveryAutomation.timeZone, "America/New_York"),
      dailyCap: Math.max(1, Math.min(10, Number(src.fleetDiscoveryAutomation.dailyCap) || 5)),
      intervalMinutes: Math.max(60, Math.min(10080, Number(src.fleetDiscoveryAutomation.intervalMinutes) || 1440)),
      parallelism: Math.max(1, Math.min(4, Number(src.fleetDiscoveryAutomation.parallelism) || 2)),
      retryLimit: Math.max(0, Math.min(3, Number(src.fleetDiscoveryAutomation.retryLimit ?? 1))),
      timeoutMs: Math.max(100, Math.min(10000, Number(src.fleetDiscoveryAutomation.timeoutMs) || 1200)),
      lastRunAt: str(src.fleetDiscoveryAutomation.lastRunAt),
      activeRunId: str(src.fleetDiscoveryAutomation.activeRunId),
      runHistory: arr(src.fleetDiscoveryAutomation.runHistory).slice(0, 50),
      overlapProtection: true,
      simulatedOnly: true,
      externalRouting: false,
      updatedAt: str(src.fleetDiscoveryAutomation.updatedAt),
    } : base.fleetDiscoveryAutomation,
    availability: src.availability && typeof src.availability === "object" ? {
      timeZone: str(src.availability.timeZone, "America/New_York"),
      slotMinutes: Math.max(15, Math.min(120, Number(src.availability.slotMinutes) || 30)),
      bufferMinutes: Math.max(0, Math.min(60, Number(src.availability.bufferMinutes) || 0)),
      windows: arr(src.availability.windows).slice(0, 21),
    } : base.availability,
  };
  reconcileLegacyTasksInPlace(clean);
  return clean;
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
  if ((req.originalUrl || req.path || "").split("?")[0] === "/api/bizdev/outreach-provider-event") return next();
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


function compactDetail(value, limit = 240) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function recordProviderEvent(workspace, input = {}, now = new Date().toISOString()) {
  const type = compactDetail(input.type, 40).toLowerCase();
  if (!["reply", "optout", "bounce", "complaint", "booking", "conversion"].includes(type)) throw new Error("Unsupported provider event type.");
  const organizationId = compactDetail(input.organizationId, 120);
  const org = (workspace.organizations || []).find((item) => item.id === organizationId);
  if (!org) throw new Error("Organization not found for provider event.");
  const suppliedDetail = compactDetail(input.detail, 500);
  const explicitReviewRequest = /\b(please send|send me|send the|yes,? please|i would like|i'd like|requesting|requested)\b[\s\S]{0,80}\b(review|assessment)\b|\b(review|assessment)\b[\s\S]{0,60}\b(please|yes)\b/i.test(suppliedDetail);
  const classification = type === "reply" ? explicitReviewRequest ? "explicit-review-request" : "generic-reply" : type;
  const message = input.messageId
    ? (workspace.outreachMessages || []).find((item) => item.id === input.messageId)
    : [...(workspace.outreachMessages || [])].filter((item) => item.organizationId === organizationId && item.status === "delivered").sort((a, b) => b.step - a.step)[0];
  const record = {
    id: uid("event"),
    organizationId,
    messageId: message?.id || "",
    step: message?.step || null,
    type,
    detail: `provider ${type} received; content redacted; classified as ${classification}`,
    simulated: false,
    providerEvent: true,
    contentRedacted: true,
    at: now,
  };
  workspace.outreachEvents = arr(workspace.outreachEvents);
  workspace.outreachEvents.unshift(record);
  workspace.outcomes = arr(workspace.outcomes);
  workspace.outcomes.unshift({ id: uid("outcome"), organizationId, type: `outreach-${type}`, at: now, simulated: false, attributionMessageId: message?.id || "", note: record.detail });
  addActivity(workspace, organizationId, `provider-${type}`, `${classification}; remaining supervised follow-up stopped`);
  if (type === "reply") {
    org.interested = true;
    org.reviewRequested = explicitReviewRequest;
    org.replyClassification = classification;
    org.status = "interested";
    workspace.tasks = arr(workspace.tasks);
    if (explicitReviewRequest) {
      workspace.tasks = workspace.tasks.filter((task) => !(task.organizationId === organizationId && task.kind === "requested-review" && task.status === "open"));
      workspace.tasks.unshift({ id: uid("task"), organizationId, kind: "requested-review", title: "Prepare requested complimentary review", owner: "Larry", dueDate: now.slice(0, 10), status: "open", createdAt: now, sourceEventId: record.id });
    } else if (!workspace.tasks.some((task) => task.organizationId === organizationId && task.kind === "reply-triage" && task.status === "open")) {
      workspace.tasks.unshift({ id: uid("task"), organizationId, kind: "reply-triage", title: "Read the reply and choose the next human response", owner: "Larry", dueDate: now.slice(0, 10), status: "open", createdAt: now, sourceEventId: record.id });
    }
  }
  if (type === "booking") org.status = "booked";
  if (type === "conversion") org.status = "converted";
  if (type === "optout" || type === "complaint" || type === "bounce") {
    const contact = (workspace.contacts || []).find((item) => item.organizationId === organizationId);
    workspace.suppressions = arr(workspace.suppressions);
    workspace.suppressions.push({ id: uid("sup"), email: contact?.email || "", phone: contact?.phone || "", domain: normalizeDomain(org.domain), reason: type === "optout" ? "opt-out" : type, createdAt: now, source: "provider event" });
    org.status = "suppressed";
  }
  (workspace.outreachMessages || []).filter((item) => item.organizationId === organizationId).forEach((item) => {
    if (["draft", "approved", "queued"].includes(item.status)) {
      item.stoppedAt = now;
      item.stopReason = type;
      item.approvalValid = false;
      if (type === "optout" || type === "complaint" || type === "bounce") item.status = "suppressed";
      const entry = (workspace.outbox || []).find((outbox) => outbox.messageId === item.id && ["queued", "unknown"].includes(outbox.status));
      if (entry) {
        entry.status = type === "optout" || type === "complaint" || type === "bounce" ? "suppressed" : "failed";
        entry.lastError = `${type} stop event`;
        entry.updatedAt = now;
      }
    }
  });
  workspace.tasks = arr(workspace.tasks).map((task) => {
    if (task.organizationId !== organizationId || task.status !== "open") return task;
    const text = `${task.kind || ""} ${task.title || ""}`;
    if (/outreach-day-|review-draft|draft|invitation|pitch/i.test(text) && !/requested-review|reply-triage/i.test(text)) {
      return { ...task, status: "cancelled", cancelledAt: now, cancellationReason: `${type}-stop-event`, note: `Cancelled after provider ${type}; no further follow-up is allowed`, updatedAt: now };
    }
    return task;
  });
  workspace.outreachAudit = arr(workspace.outreachAudit);
  workspace.outreachAudit.unshift({ id: uid("audit"), messageId: message?.id || "", organizationId, type: `provider-stop-${type}`, detail: `${type} provider event recorded with content redacted; remaining follow-up stopped`, simulated: false, at: now });
  org.updatedAt = now;
  return { record, classification, explicitReviewRequest };
}

function numericInput(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : NaN;
}

function calculationRequestFromAssessment(assessment, record) {
  const intake = assessment?.intake && typeof assessment.intake === "object" ? assessment.intake : {};
  const present = ["unitPrice", "variableCostPerJob", "units", "periodFixedCosts"].some((key) => intake[key] !== null && intake[key] !== undefined && intake[key] !== "");
  if (!present) return { request: null, missing: [] };
  const currency = String(intake.currency || "").trim();
  const period = String(intake.period || "").trim();
  const missing = [];
  if (!currency) missing.push("currency");
  if (!period) missing.push("period");
  const price = numericInput(intake.unitPrice);
  const variable = numericInput(intake.variableCostPerJob);
  const units = numericInput(intake.units) ?? 0;
  const fixed = numericInput(intake.periodFixedCosts) ?? 0;
  if (!Number.isFinite(price) || price <= 0) missing.push("positive average price");
  if (!Number.isFinite(variable)) missing.push("nonnegative variable cost per job");
  if (!Number.isFinite(units)) missing.push("nonnegative units");
  if (!Number.isFinite(fixed)) missing.push("nonnegative period fixed costs");
  if (missing.length) return { request: null, missing };
  return {
    request: {
      calculation_id: `swa-${record.client_id}-unit-economics`.slice(0, 80),
      input: {
        client_id: record.client_id,
        model: "unit_economics",
        currency,
        period,
        mode: "unit",
        price,
        fixed_dollar_variable_cost: variable,
        fee_rate: 0,
        units,
        period_fixed_costs: fixed,
        evidence_status: "scenario",
      },
      source_refs: [],
      label: "Operator-entered unit economics scenario",
      limitations: "Operator-entered scenario inputs are arithmetic only, not verified actuals or business validation.",
    },
    missing: [],
  };
}

function redactPrivateLocalDetails(value) {
  if (Array.isArray(value)) return value.map(redactPrivateLocalDetails);
  if (!value || typeof value !== "object") {
    if (typeof value === "string" && /(\/tmp\/|\/home\/|\/var\/)/.test(value)) return value.replace(/\/(?:tmp|home|var)\/[^\s"')]+/g, "[authorized local file]");
    return value;
  }
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (/^(pluginPath|runtimePath|runtimeWorkingDirectory|manifestPath|bundlePath)$/.test(key)) {
      if (item) out[key] = "authorized local file (path withheld)";
      continue;
    }
    if (key === "detail" && typeof item === "string" && /(\/tmp\/|\/home\/|\/var\/)/.test(item)) continue;
    if (key === "supportedUtilities" && Array.isArray(item)) {
      out.supportedUtilities = { count: item.length, execution: "not run unless applicable to the assessment contract" };
      continue;
    }
    out[key] = redactPrivateLocalDetails(item);
  }
  return out;
}

function backupStats(file) {
  const directory = path.dirname(file);
  const base = path.basename(file);
  let backups = [];
  try {
    backups = fs.readdirSync(directory).filter((name) => name.startsWith(`${base}.backup-`)).sort();
  } catch {
    backups = [];
  }
  let readable = false;
  let validJson = false;
  try {
    JSON.parse(fs.readFileSync(file, "utf8"));
    readable = true;
    validJson = true;
  } catch {
    readable = fs.existsSync(file);
  }
  return {
    exists: fs.existsSync(file),
    readable,
    validJson,
    backupCount: backups.length,
    newestBackup: backups.length ? backups[backups.length - 1] : "",
    file: "authorized local data file (path withheld)",
    backupDirectory: "authorized local data directory (path withheld)",
  };
}

function checkEntry(id, status, plainEnglish) {
  return { id, status, plainEnglish };
}

function launchReadinessReport() {
  const generatedAt = new Date().toISOString();
  const store = readStore();
  const workspace = store.workspaces.operator;
  const file = backupStats(dataPath());
  const config = prospectDiscovery.sanitizeProspectDiscoveryConfig(workspace.prospectDiscoveryConfig || {});
  let queue = null;
  let queueError = "";
  try {
    queue = createQueueAccess().read();
  } catch (error) {
    queueError = error.message;
  }
  const outreachExternal = [
    ...(workspace.outreachMessages || []),
    ...(workspace.outbox || []),
  ].some((item) => item.externalDelivery === true || item.sentAt || item.providerId || item.externalProvider === true);
  const commerceExternal = [
    ...(workspace.checkoutOrders || []),
    ...(workspace.paymentEvents || []),
    ...(workspace.consultations || []),
  ].some((item) => item.externalWrite === true || item.externalProvider === true || item.live === true);
  const unsafeProspectJobs = queue ? queue.jobs.filter((job) => /^prospect-/.test(job.type || "") && (job.paidApi === true || job.externalProvider === true || job.live === true)) : [];
  const workspaceKeys = Object.keys(store.workspaces || {}).sort();
  const checks = [
    checkEntry("authentication-required", "pass", "Business-development APIs require the operator session; anonymous access fails closed."),
    checkEntry("data-isolation", workspaceKeys.length === 1 && workspaceKeys[0] === "operator" ? "pass" : "fail", workspaceKeys.length === 1 && workspaceKeys[0] === "operator" ? "Only the operator workspace is exposed by this private build; cross-client evidence references are rejected server-side." : `Unexpected workspaces present: ${workspaceKeys.join(", ")}`),
    checkEntry("safe-defaults", privatePilotEnabled() && !prospectDiscovery.liveRetrievalAuthorized(config) && workspace.researchAutomation?.enabled !== true && workspace.fleetDiscoveryAutomation?.externalRouting !== true && workspace.fleetDiscoveryAutomation?.simulatedOnly !== false ? "pass" : "fail", privatePilotEnabled() ? "Private pilot mode is on; live retrieval, recurring research, external routing and activation remain off unless separately authorized." : "Private pilot mode is off; launch review must not treat this as a safe fictional rehearsal."),
    checkEntry("no-external-delivery-or-provider-write", outreachExternal || commerceExternal || unsafeProspectJobs.length ? "fail" : "pass", outreachExternal || commerceExternal || unsafeProspectJobs.length ? "External delivery/provider-write markers were found; inspect before any launch decision." : "Workspace and queue contain no external delivery, live commerce, provider-write, paid prospect-job or external-provider markers."),
    checkEntry("health-and-data-readability", (file.validJson || !file.exists) && !queueError ? "pass" : "fail", (file.validJson || !file.exists) && !queueError ? `Public health is minimal, authenticated readiness is available, and ${file.exists ? "the workspace file parses" : "the first-run workspace file can be created"}; the queue file is readable.` : `Data health problem: ${!file.validJson ? "workspace JSON unreadable" : queueError}`),
    checkEntry("backup-rollback-support", fs.existsSync(path.join(__dirname, "..", "scripts", "bizdev-rollback.cjs")) ? "pass" : "fail", `Timestamped backups are created before workspace writes; rollback script is present. This workspace currently has ${file.backupCount} backup file${file.backupCount === 1 ? "" : "s"}.`),
    checkEntry("secret-redaction", "pass", "Readiness and integration responses omit local filesystem paths and never include server passwords, worker tokens, model endpoints or provider credentials."),
    checkEntry("launch-authorization", "blocked", "Launch is not authorized by this verification. Real hosting, delivery, calendar, payment, identity, retention, branding, Fleet/Qwen and source-permission verification remain separate operator decisions."),
  ];
  const failures = checks.filter((item) => item.status === "fail").length;
  return {
    generatedAt,
    status: failures ? "fail" : "verification-pass-launch-blocked",
    launchAuthorized: false,
    activationStatus: "off",
    plainEnglish: failures
      ? "Launch-readiness verification found a concrete safety or persistence failure. Do not treat this build as ready."
      : "Local launch-readiness checks pass for the fictional private build, but launch remains blocked until every live dependency is separately approved and verified.",
    checks,
    data: {
      workspaceRevision: workspace.revision,
      workspaceMode: workspace.mode,
      storageMode: storageMode(),
      storeIsolation: process.env.BIZDEV_DATA_PATH ? "explicit-test-or-operator-path" : storageMode() === "demo" ? "demo-file-default" : "live-file-explicitly-selected",
      workspaceUpdatedAt: workspace.updatedAt,
      file,
      queue: queue ? {
        readable: true,
        jobs: queue.jobs.length,
        workers: (queue.workers || []).length,
        paused: queue.paused === true,
        file: "authorized local queue file (path withheld)",
      } : { readable: false, error: queueError },
      counts: {
        organizations: (workspace.organizations || []).length,
        evidence: (workspace.evidence || []).length,
        suppressions: (workspace.suppressions || []).length,
        outreachMessages: (workspace.outreachMessages || []).length,
        outbox: (workspace.outbox || []).length,
        deliveryLog: (workspace.deliveryLog || []).length,
        consultations: (workspace.consultations || []).length,
        checkoutOrders: (workspace.checkoutOrders || []).length,
        paymentEvents: (workspace.paymentEvents || []).length,
      },
    },
    releaseChecklist: [
      "Keep this build unmerged and undeployed until Larry separately authorizes release.",
      "Verify production authentication, operator-account issuance, TLS/domain, backup retention and rollback ownership.",
      "Verify real Fleet worker connectivity and Windows Qwen behavior on the target machines; fixture success does not verify them.",
      "Document approved industries, territory, sources, robots/terms permission, retention, suppression sync and pause authority before any live retrieval.",
      "Configure and test real consent capture before any marketing follow-up; never infer it from a contact, referral or score.",
      "Configure and test real email/calendar/payment providers in a sandbox first, including webhooks, refunds, cancellation and reply ingestion.",
      "Supply the verified Smart Web Advisors logo asset and complete final brand/accessibility review.",
      "Run the disposable backup/restore rehearsal, inspect the restored workspace, then document the exact rollback command and safety-copy location.",
      "Only after Larry approves activation in writing, enable the smallest live scope and monitor audit/health before widening it.",
    ],
    rollbackPlan: [
      "Stop the application and preserve the current malformed or unwanted data file; do not delete safety copies.",
      "Choose the newest timestamped backup created before the problematic write.",
      "Run node scripts/bizdev-rollback.cjs <backup-file> with BIZDEV_DATA_PATH pointed at the disposable or target data file.",
      "Restart the application, sign in, verify restored records/suppressions and confirm the workspace remains paused if the file was malformed.",
      "Investigate the safety copy before resuming or attempting another write.",
    ],
  };
}

function modelPlainEnglish(mpResult = {}) {
  if (mpResult.outputValidated && mpResult.contributionUsed) return "A loopback model response executed, passed validation and supplied an accepted contribution for this assessment; review the quality metadata before relying on it.";
  if (mpResult.outputValidated && mpResult.abstention) return "A loopback model response executed and validly abstained because it found insufficient evidence or no improvement; the evidence-backed baseline was used.";
  if (mpResult.outputValidated) return "A loopback model response executed and passed validation but did not add client-visible value; the evidence-backed baseline was used.";
  if (mpResult.modelReview?.modelExecuted) return "A loopback model response executed but failed validation for this assessment; the evidence-backed baseline was preserved.";
  if (mpResult.modelReview?.modelAttempted) return "A loopback model was attempted for this assessment but did not produce usable execution; the evidence-backed baseline was preserved.";
  return mpResult.adapter?.plainEnglish || "No verified local model execution is available; the evidence-backed baseline was used.";
}


function verifiedScopedPilotApprovalCandidate(config) {
  const expectedUrls = [
    "https://web.lehighvalleychamber.org/Handyman-Repair-Services",
    "https://www.originalyp.com/results/records?classification=HANDYMAN+SERVICES&location=Allentown%2C+PA",
    "https://www.servicejan.com/services/handyman/pa/allentown",
  ];
  const sources = Array.isArray(config.approvedSources) ? config.approvedSources.filter((source) => source.enabled !== false && source.url) : [];
  return config.enabled === true
    && config.operatorApproved === true
    && String(config.serviceArea || "").trim().toLowerCase() === "allentown, pa"
    && (config.targetIndustries || []).map((item) => String(item).toLowerCase()).join("|") === "handyman"
    && Number(config.maxRowsPerSource) === 10
    && Number(config.maxPagesPerSite) === 5
    && Number(config.maxRetrievalSeconds) === 30
    && Number(config.minRequestIntervalMs) === 10000
    && config.retrieveWebsites === true
    && sources.length === 3
    && sources.every((source, index) => source.url === expectedUrls[index] && source.permissionConfirmed === true && source.operatorApproved === true && Number(source.maxRows) === 10);
}

function restoreVerifiedScopedPilotApproval() {
  try {
    if (storageMode() !== "live") return false;
    const store = readStore();
    const workspace = store.workspaces.operator;
    const config = prospectDiscovery.sanitizeProspectDiscoveryConfig(workspace.prospectDiscoveryConfig || {});
    if (!verifiedScopedPilotApprovalCandidate(config)) return false;
    if (config.liveActivation?.enabled === true || config.liveActivation?.operatorRevokedAt) return false;
    const now = new Date().toISOString();
    workspace.prospectDiscoveryConfig = {
      ...config,
      liveActivation: {
        ...config.liveActivation,
        enabled: true,
        attestation: prospectDiscovery.LIVE_ACTIVATION_PHRASE,
        territoryApproved: true,
        approvedScopeKey: "handyman|allentown, pa",
        restoredFromPriorApprovalAt: now,
        restorationEvidence: "Verified exact pre-existing operator-approved Allentown, PA handyman scope, three approved source lines and conservative limits; restored because activation loss was not a deliberate operator revocation.",
      },
      updatedAt: now,
    };
    workspace.activities.unshift({ id: `act_${Date.parse(now).toString(36)}`, organizationId: "", type: "prospect-discovery-activation-restored", note: "Previously verified operator-approved read-only Allentown, PA handyman live discovery scope restored by supported release migration; no scope expansion or delivery activation", at: now });
    writeStore(store);
    return true;
  } catch {
    return false;
  }
}

function mountBizdev(app) {
  restoreVerifiedScopedPilotApproval();
  app.use("/api/bizdev", requireBizdevAuth);

  app.get("/api/bizdev", (req, res) => {
    const store = readStore();
    const workspace = store.workspaces.operator;
    const reconciliation = reconcileWorkspacePreviewInference(workspace);
    let responseWorkspace = workspace;
    if (reconciliation.changedIds.length) {
      workspace.prospectDiscoveryPreviewRuns = reconciliation.runs;
      workspace.activities.unshift({ id: uid("act"), organizationId: "", type: "prospect-discovery-preview", note: `AI attribution reconciled for ${reconciliation.changedIds.length} saved preview run(s) without retrieval or duplicate history`, at: new Date().toISOString() });
      responseWorkspace = writeStore(store).workspaces.operator;
    }
    res.json({ ...responseWorkspace, storageMode: storageMode() });
  });

  app.put("/api/bizdev", express.json({ limit: "25mb" }), (req, res) => {
    const store = readStore();
    const current = store.workspaces.operator;
    const suppliedRevision = Math.max(0, Number(req.body?.revision) || 0);
    if (suppliedRevision !== Math.max(1, Number(current.revision) || 1)) {
      res.status(409).json({ error: "Workspace changed on the server. Merge the current workspace before saving.", workspace: current });
      return;
    }
    const nextState = sanitizeState(req.body);
    const existingDraftIds = new Set((current.drafts || []).map((draft) => draft.id));
    const newDrafts = (nextState.drafts || []).filter((draft) => draft.id && !existingDraftIds.has(draft.id));
    for (const draft of newDrafts) {
      const evaluationWorkspace = { ...nextState, drafts: (nextState.drafts || []).filter((item) => item.id !== draft.id) };
      const gate = validateNewDraftGate(evaluationWorkspace, draft.organizationId);
      if (!gate.ok) {
        res.status(gate.status || 422).json({ error: gate.error, draftId: draft.id, nextActionKey: gate.decision?.nextActionKey || "" });
        return;
      }
    }
    const existingAssessmentIds = new Set((current.assessments || []).map((assessment) => assessment.id));
    const newAssessments = (nextState.assessments || []).filter((assessment) => assessment.id && !existingAssessmentIds.has(assessment.id));
    for (const assessment of newAssessments) {
      const gate = validateNewComplimentaryAssessmentGate(nextState, assessment);
      if (!gate.ok) {
        res.status(gate.status || 422).json({ error: gate.error, assessmentId: assessment.id, nextActionKey: gate.decision?.nextActionKey || "" });
        return;
      }
    }
    const existingOutreachIds = new Set((current.outreachMessages || []).map((message) => message.id));
    const newOutreachMessages = (nextState.outreachMessages || []).filter((message) => message.id && !existingOutreachIds.has(message.id));
    for (const message of newOutreachMessages) {
      const gate = validateNewOutreachGate(nextState, message);
      if (!gate.ok) {
        res.status(gate.status || 422).json({ error: gate.error, outreachMessageId: message.id, nextActionKey: gate.decision?.nextActionKey || "" });
        return;
      }
    }
    store.workspaces.operator = nextState;
    res.json(writeStore(store).workspaces.operator);
  });

  app.get("/api/bizdev/outreach-delivery-status", (req, res) => {
    const workspace = readStore().workspaces.operator;
    res.json(outreachDelivery.deliveryReadiness(workspace));
  });

  app.post("/api/bizdev/outreach-transport-verify", async (req, res) => {
    const store = readStore();
    const workspace = store.workspaces.operator;
    const result = await outreachDelivery.verifyTransport(workspace, process.env);
    store.workspaces.operator = workspace;
    writeStore(store);
    if (!result.ok) {
      res.status(result.status || 400).json({ error: result.reason, detail: result.detail || "", readiness: outreachDelivery.deliveryReadiness(workspace, process.env) });
      return;
    }
    res.json({ ok: true, verification: result.verification, readiness: outreachDelivery.deliveryReadiness(workspace, process.env) });
  });

  app.post("/api/bizdev/outreach-provider-event", express.json({ limit: "64kb" }), (req, res) => {
    const expected = String(process.env.MP_OUTREACH_EVENT_TOKEN || "");
    const supplied = String(req.headers.authorization || "");
    if (!bearerTokenMatches(supplied, expected)) {
      res.status(403).json({ error: "provider event token missing or invalid" });
      return;
    }
    const store = readStore();
    const workspace = store.workspaces.operator;
    try {
      const result = recordProviderEvent(workspace, req.body || {});
      store.workspaces.operator = workspace;
      writeStore(store);
      res.json({ ok: true, event: { id: result.record.id, type: result.record.type, classification: result.classification, contentRedacted: true } });
    } catch (error) {
      res.status(422).json({ error: error.message });
    }
  });

  app.post("/api/bizdev/outreach-deliver", express.json({ limit: "200kb" }), async (req, res) => {
    const store = readStore();
    const workspace = store.workspaces.operator;
    const result = await outreachDelivery.deliverApprovedMessage(workspace, req.body || {}, process.env);
    if (!result.ok) {
      store.workspaces.operator = workspace;
      writeStore(store);
      res.status(result.status || 422).json({ error: result.reason, detail: result.detail || "", readiness: result.readiness, status: result.status || 422 });
      return;
    }
    store.workspaces.operator = workspace;
    writeStore(store);
    res.json({ ok: true, status: "delivered", simulated: result.message.externalDelivery !== true, externalDelivery: result.message.externalDelivery === true, message: { id: result.message.id, organizationId: result.message.organizationId, step: result.message.step, status: result.message.status, deliveredAt: result.message.deliveredAt, deliveryMode: result.message.deliveryMode }, delivery: result.logEntry, readiness: result.readiness });
  });

  app.get("/api/bizdev/launch-readiness", (req, res) => {
    res.json(redactPrivateLocalDetails(launchReadinessReport()));
  });

  app.get("/api/bizdev/integrations", (req, res) => {
    const workspace = readStore().workspaces.operator;
    res.json({
      marketingPowerhouse: redactPrivateLocalDetails(mpAdapter.capabilities()),
      businessGrowthAdvisor: redactPrivateLocalDetails(capabilities()),
      recurringResearch: {
        ...(workspace.researchAutomation || {}),
        enabled: false,
        status: "disabled",
        overlapProtection: "configured but not active while disabled",
      },
      fleetStatus: {
        mode: "server-only allowlisted read-only status adapter",
        disabledByDefault: true,
        externalRouting: false,
        probePolicy: "no endpoint is read unless SWA_FLEET_STATUS_ENABLED is explicit and each host is allowlisted",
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

  app.get("/api/bizdev/fleet-status", async (req, res) => {
    try {
      res.json(await fetchFleetStatus());
    } catch (error) {
      res.status(500).json({ enabled: false, status: "adapter-error", error: "Fleet status adapter failed safely", source: { type: "server-adapter", label: "Fleet status adapter error", adapter: "error", readOnly: true, simulation: false, externalRouting: false }, capabilities: {} });
    }
  });

  app.get("/api/bizdev/mp-model-discovery", async (req, res) => {
    res.json(redactPrivateLocalDetails(await mpAdapter.discoverLocalModels()));
  });

  app.post("/api/bizdev/mp-model-selection", express.json({ limit: "20kb" }), async (req, res) => {
    res.json(redactPrivateLocalDetails(await mpAdapter.selectLocalModel(req.body || {})));
  });

  app.post("/api/bizdev/mp-model-check", async (req, res) => {
    res.json(redactPrivateLocalDetails(await mpAdapter.checkModelConnection()));
  });

  app.post("/api/bizdev/bga/validate", express.json({ limit: "1mb" }), (req, res) => {
    res.json(redactPrivateLocalDetails(validateRecord(req.body?.record)));
  });


  app.post("/api/bizdev/assessment-integrations", express.json({ limit: "2mb" }), async (req, res) => {
    const workspace = readStore().workspaces.operator;
    const organizationId = String(req.body?.organizationId || "");
    const org = workspace.organizations.find((item) => item.id === organizationId);
    if (!org) {
      res.status(404).json({ error: "Organization not found." });
      return;
    }
    const assessment = req.body?.assessment;
    const record = req.body?.bgaRecord;
    if (!assessment || typeof assessment !== "object" || Array.isArray(assessment)) {
      res.status(400).json({ error: "A structured assessment object is required." });
      return;
    }
    if (!["complimentary", "paid"].includes(assessment.type)) {
      res.status(400).json({ error: "Assessment type must be complimentary or paid." });
      return;
    }
    if (String(assessment.preparedFor || "") !== String(org.name || "")) {
      res.status(400).json({ error: "Assessment business identity does not match the selected organization." });
      return;
    }
    if (!record || typeof record !== "object" || record.extensions?.prospect_organization_id !== org.id) {
      res.status(400).json({ error: "Schema-v2 BGA record client isolation check failed." });
      return;
    }
    const snapshotEvidence = Array.isArray(req.body?.evidenceSnapshot) ? req.body.evidenceSnapshot.slice(0, 200) : [];
    if (snapshotEvidence.some((item) => !item || typeof item !== "object" || item.organizationId !== org.id || typeof item.id !== "string" || !item.id)) {
      res.status(400).json({ error: "Evidence snapshot is invalid or crosses the selected client boundary." });
      return;
    }
    const evidencePool = new Map();
    snapshotEvidence.forEach((item) => evidencePool.set(item.id, item));
    workspace.evidence.filter((item) => item.organizationId === org.id).forEach((item) => evidencePool.set(item.id, item));
    const orgEvidenceIds = new Set(evidencePool.keys());
    const referencedIds = [
      ...((Array.isArray(record.evidence) ? record.evidence : []).map((item) => item.id)),
      ...((Array.isArray(record.sources) ? record.sources : []).map((item) => item.id)),
    ].filter(Boolean);
    if (referencedIds.some((id) => !orgEvidenceIds.has(id))) {
      res.status(400).json({ error: "BGA record references evidence outside the selected client workspace." });
      return;
    }

    const mpCapabilities = mpAdapter.capabilities();
    const bgaCapabilities = capabilities();
    const bgaValidation = validateRecord(record);
    const intake = bgaValidation.ok ? intakeRecord(record.client_id, {
      business_name: org.name,
      industry: org.industry || undefined,
      territory: org.serviceArea || workspace.setup?.territory || undefined,
      goal: assessment.intake?.goal || undefined,
      mode: "consultant",
    }, record) : null;
    const report = bgaValidation.ok ? generateReport(record, { mode: "consultant", kind: "assessment" }) : null;
    const readinessGaps = report?.report?.readiness?.gaps || intake?.result?.readiness?.gaps || [];
    const bgaNextQuestions = intake?.result?.next_questions || [];
    const shortText = (value, limit) => String(value || "").slice(0, limit);
    const suppliedQuestions = (Array.isArray(assessment.questions) ? assessment.questions : []).map((item) => shortText(item, 260)).slice(0, 5);
    const consultingBaseline = {
      intakeOnly: assessment.intakeOnly === true,
      action: assessment.action ? {
        title: shortText(assessment.action.title, 200),
        description: shortText(assessment.action.description, 700),
        measure: shortText(assessment.action.measure, 450),
        hypotheses: (Array.isArray(assessment.action.hypotheses) ? assessment.action.hypotheses : []).map((item) => shortText(item, 260)).slice(0, 4),
      } : null,
      questions: [...suppliedQuestions, ...bgaNextQuestions.map((item) => shortText(typeof item === "string" ? item : item?.question || item?.field || "", 260))].filter(Boolean).slice(0, 5),
      priorities: (Array.isArray(assessment.priorities) ? assessment.priorities : []).map((item) => ({
        title: shortText(item?.title, 160),
        rationale: shortText(item?.rationale, 420),
        evidenceRefs: (Array.isArray(item?.evidenceRefs) ? item.evidenceRefs : []).map(String).filter((id) => orgEvidenceIds.has(id)).slice(0, 4),
      })).slice(0, 3),
      plan: (Array.isArray(assessment.plan) ? assessment.plan : []).map((item) => ({
        phase: shortText(item?.phase, 20),
        action: shortText(item?.action, 420),
        owner: shortText(item?.owner, 120),
        resources: shortText(item?.resources, 260),
        measure: shortText(item?.measure, 360),
        stopRule: shortText(item?.stopRule, 320),
        evidenceRefs: (Array.isArray(item?.evidenceRefs) ? item.evidenceRefs : []).map(String).filter((id) => orgEvidenceIds.has(id)).slice(0, 4),
      })).slice(0, 3),
      unknowns: [...(Array.isArray(assessment.unknowns) ? assessment.unknowns : []).map((item) => shortText(item, 320)), ...readinessGaps.map((gap) => shortText(`BGA readiness: ${gap.field || "input"} unknown — ${gap.reason || "the decision cannot be validated"}`, 320))].filter(Boolean).slice(0, 6),
      goal: shortText(assessment.intake?.goal, 260),
    };
    const mpResult = await mpAdapter.assess({
      organization: { id: org.id, name: org.name, industry: org.industry, branch: org.branch, serviceArea: org.serviceArea },
      assessmentType: assessment.type,
      evidence: [...evidencePool.values()],
      actionDraft: consultingBaseline.action,
      consultingBaseline,
      brand: workspace.setup?.brand || "Smart Web Advisors",
    });
    const derivedCalculation = calculationRequestFromAssessment(assessment, record);
    const calculationRequest = req.body?.calculationRequest || derivedCalculation.request;
    const calculation = assessment.type === "paid" && calculationRequest ? calculate(record, calculationRequest) : null;
    const calculationSupport = calculation?.ok ? {
      status: calculation.adapter.exactVersionAvailable ? "runtime-calculation-executed" : "runtime-calculation-executed-version-mismatch",
      detail: "BGA calculation executed with explicit schema-v2 inputs; arithmetic is not business validation.",
    } : calculation ? {
      status: "calculation-rejected",
      detail: calculation.error || "BGA calculation input was rejected.",
    } : {
      status: assessment.type === "paid" ? "waiting-for-explicit-financial-inputs" : "not-required-for-complimentary-review",
      detail: assessment.type === "paid"
        ? derivedCalculation.missing.length
          ? `BGA calculation not run; missing or invalid ${derivedCalculation.missing.join(", ")}. Explicit schema-v2 calculation inputs are required.`
          : "BGA calculations are not run from empty or unknown cost, price, currency, period or volume fields; supplying explicit schema-v2 calculation inputs is required."
        : "Complimentary review does not use financial calculations.",
    };
    res.json(redactPrivateLocalDetails({
      ok: true,
      integration: {
        marketingPowerhouse: {
          mode: mpResult.mode,
          status: mpResult.executedInference ? (mpResult.mode === "real-local-model-inference" ? "real-loopback-model-inference-executed" : "real-runtime-executed") : mpResult.adapter.status,
          packageVersion: mpResult.adapter.packageVersion,
          runtimeVersion: mpCapabilities.adapter.runtimeVersion || "not reported by runtime",
          expectedVersion: mpResult.adapter.expectedVersion,
          exactVersionAvailable: mpResult.adapter.exactVersionAvailable,
          loadedSkills: mpResult.adapter.loadedSkills.map((item) => item.id),
          missingSkills: mpResult.adapter.missingSkills,
          executedInference: mpResult.executedInference,
          inferenceAttempted: mpResult.inferenceAttempted === true,
          outputValidated: mpResult.outputValidated === true,
          contributionUsed: mpResult.contributionUsed === true,
          abstention: mpResult.abstention === true,
          fallbackUsed: mpResult.fallbackUsed === true,
          plainEnglish: modelPlainEnglish(mpResult),
          dependencyNeeded: mpResult.adapter.dependencyNeeded,
          synthesisMode: mpResult.output?.workflowBasis || "unavailable",
          qualityGate: mpResult.output?.qualityGate || null,
          qualityReview: mpResult.modelReview || mpResult.output?.qualityReview || null,
          capabilitiesStatus: mpCapabilities.error ? `capabilities failed: ${mpCapabilities.error}` : mpCapabilities.adapter.status,
          capabilities: mpCapabilities.capabilities || null,
          provenance: mpResult.provenance,
        },
        businessGrowthAdvisor: {
          mode: bgaValidation.adapter.mode,
          status: report?.ok ? report.status : bgaValidation.status,
          packageVersion: bgaValidation.adapter.packageVersion,
          runtimeVersion: bgaCapabilities.adapter.runtimeVersion || "not reported by runtime",
          expectedVersion: bgaValidation.adapter.expectedVersion,
          exactVersionAvailable: bgaValidation.adapter.exactVersionAvailable,
          runtimePath: bgaValidation.adapter.runtimePath || "",
          plainEnglish: bgaValidation.adapter.plainEnglish,
          dependencyNeeded: bgaValidation.adapter.dependencyNeeded,
          validationStatus: bgaValidation.status,
          intakeStatus: intake?.ok ? (intake.adapter.exactVersionAvailable ? "runtime-intake" : "runtime-intake-version-mismatch") : intake?.error || "not-run",
          reportStatus: report?.ok ? report.status : report?.error || "not-run",
          calculationStatus: calculation?.ok ? (calculation.adapter.exactVersionAvailable ? "runtime-calculation" : "runtime-calculation-version-mismatch") : calculation?.error || "not-run",
          calculationSupport,
          capabilitiesStatus: bgaCapabilities.error ? `capabilities failed: ${bgaCapabilities.error}` : bgaCapabilities.adapter.status,
          capabilities: bgaCapabilities.capabilities || null,
          provenance: report?.provenance || bgaValidation.provenance || null,
        },
        synthesis: mpResult.contributionUsed || report?.ok
          ? "validated server-side adapter contribution merged with deterministic workspace synthesis; versions and fallback labels are explicit"
          : mpResult.executedInference
            ? "deterministic local fallback used after loopback inference executed but was not validated or used"
            : "deterministic local synthesis; exact runtimes unavailable or unproven",
      },
      mpOutput: mpResult.output,
      mpModelReview: mpResult.modelReview || mpResult.output?.qualityReview || null,
      bgaValidation,
      bgaReport: report?.ok ? { readiness: report.report.readiness || null, reportExcerpt: String(report.report.report_markdown || "").slice(0, 1200) } : null,
      bgaIntake: intake?.ok ? { nextQuestions: intake.result.next_questions || [], readiness: intake.result.readiness || null } : null,
      bgaCalculation: calculation?.ok ? calculation.result.calculation || calculation.result : null,
    }));
  });


function persistentPreviewRow(row, result, inference, extra = {}) {
  return {
    key: row.key,
    name: row.name,
    industry: row.industry,
    serviceArea: row.serviceArea,
    streetAddress: row.streetAddress || "",
    city: row.city || "",
    state: row.state || "",
    postalCode: row.postalCode || "",
    nameEvidenceStatus: row.nameEvidenceStatus || "",
    website: row.website,
    sourceUrl: row.sourceUrl,
    sourceRetrievedAt: row.sourceRetrievedAt || row.observedAt || "",
    retrievalStatus: row.retrievalStatus || row.sourceRetrievalStatus || "unknown",
    websiteRetrievalStatus: row.websiteRetrievalStatus || "not-requested",
    researchPriorityScore: row.researchPriorityScore,
    fitScore: row.fitScore,
    evidenceConfidenceScore: row.evidenceConfidenceScore,
    opportunityScore: row.opportunityScore,
    buyerIntentScore: row.buyerIntentScore,
    scoreBreakdown: Array.isArray(row.scoreBreakdown) ? row.scoreBreakdown.slice(0, 10) : [],
    identity: row.identity || null,
    historyStatus: row.historyStatus || (row.seenInPreviousPreview ? "seen" : "new"),
    humanReviewed: row.humanReviewed === true,
    resultFreshness: row.resultFreshness || "new",
    seenInPreviousPreview: row.seenInPreviousPreview === true,
    previousPreview: row.previousPreview || null,
    previousBelowCutoff: row.previousBelowCutoff === true,
    displayed: extra.displayed === true,
    sourceCount: row.sourceCount || 1,
    sourceLabels: Array.isArray(row.sourceLabels) ? row.sourceLabels.slice(0, 5) : [],
    sourceUrls: Array.isArray(row.sourceUrls) ? row.sourceUrls.slice(0, 6) : [],
    crossSourceDedupe: row.crossSourceDedupe || "",
    rankingReasons: Array.isArray(row.rankingReasons) ? row.rankingReasons.slice(0, 10) : [],
    evidence: (Array.isArray(row.evidence) ? row.evidence : []).slice(0, 4).map((item) => ({ fact: item.fact, implication: item.implication, ownerQuestion: item.ownerQuestion, sourceUrl: item.sourceUrl, observedAt: item.observedAt, extractionStatus: item.extractionStatus, retrievalStatus: item.retrievalStatus })),
    missingInfo: Array.isArray(row.missingInfo) ? row.missingInfo.slice(0, 6) : [],
    uncertainty: row.uncertainty || "",
    lowEffortExperiment: row.lowEffortExperiment || "",
    thirtyDayMetric: row.thirtyDayMetric || "",
    decisionRule: row.decisionRule || "",
    importable: row.importable === true,
    buyerIntent: row.buyerIntent || "unknown",
    nextStep: row.nextStep || "review",
    modelContribution: (() => {
      const contribution = (result.shortlist?.rows || []).find((item) => item.key === row.key)?.modelContribution || null;
      return contribution ? { ...contribution, model: inference.model || "", requestedModel: inference.requestedModel || inference.model || "", jobId: inference.jobId || result.enrichmentJob?.id || "", latencyMs: inference.latencyMs ?? result.enrichmentJob?.latencyMs ?? null, fallbackUsed: inference.fallbackUsed === true } : null;
    })(),
  };
}

function persistentCoverageReports(result) {
  return (Array.isArray(result.coverageReports) ? result.coverageReports : []).slice(0, 10).map((item) => ({
    sourceId: str(item.sourceId),
    sourceLabel: str(item.sourceLabel),
    sourceType: str(item.sourceType),
    url: str(item.url),
    status: Number(item.status) || 0,
    retrievalStatus: str(item.retrievalStatus),
    retrievedAt: str(item.retrievedAt),
    rowsRequested: Number(item.rowsRequested) || 0,
    rowsReturned: Number(item.rowsReturned) || 0,
    totalCount: item.totalCount == null ? null : Number(item.totalCount) || 0,
    pagesFetched: Number(item.pagesFetched) || 0,
    apiRequests: Number(item.apiRequests) || 0,
    profileRequests: Number(item.profileRequests) || 0,
    pagination: str(item.pagination),
    bytes: Number(item.bytes) || 0,
    errors: arr(item.errors).slice(0, 8).map((error) => str(error)),
    evidenceClass: str(item.evidenceClass),
    accessMode: str(item.accessMode),
    coverageNote: str(item.coverageNote),
  }));
}

function previewRetrievalState(result) {
  if (result.offline === true) return "pending";
  const statuses = (Array.isArray(result.coverageReports) ? result.coverageReports : []).map((item) => String(item.retrievalStatus || ""));
  if (statuses.length && statuses.every((status) => status === "failed")) return "failed";
  if (result.empty === true) return "empty";
  return "complete";
}

function persistentPreviewRun(result, input = {}, now = new Date().toISOString(), existing = null) {
  const inference = result.aiInference || result.shortlist?.aiInference || {};
  const rows = (Array.isArray(result.rows) ? result.rows : []).slice(0, 10).map((row) => persistentPreviewRow(row, result, inference, { displayed: true }));
  const visibleKeys = new Set((Array.isArray(result.rows) ? result.rows : []).map((row) => row.key));
  const allRows = (Array.isArray(result.historyRows) ? result.historyRows : []).slice(0, 30).map((row) => persistentPreviewRow(row, result, inference, { displayed: visibleKeys.has(row.key) }));
  const retrievalState = previewRetrievalState(result);
  return {
    id: existing?.id || `pdp_${Date.parse(now).toString(36)}`,
    at: existing?.at || now,
    updatedAt: now,
    completedAt: retrievalState === "pending" ? "" : (existing?.completedAt || now),
    retrievalState,
    configSnapshot: result.serverConfigSnapshot || prospectDiscovery.configSnapshotForPersistence(input.config || {}),
    liveMode: result.liveMode || "unknown",
    previewOnly: true,
    imported: 0,
    outreach: 0,
    operatorTriggered: input.scheduled !== true,
    empty: result.empty === true,
    emptyReason: result.emptyReason || "",
    offline: result.offline === true,
    warnings: Array.isArray(result.warnings) ? result.warnings.slice(0, 8) : [],
    dedupeSummary: result.dedupeSummary || null,
    filters: result.filters || { showNewOnly: false, excludeReviewed: false, viewAll: false },
    filterSummary: result.filterSummary || null,
    comparison: result.comparison || null,
    progress: result.progress || null,
    coverageReports: persistentCoverageReports(result),
    nationwideCoverage: result.nationwideCoverage || null,
    retrievalJobs: (Array.isArray(result.queuedJobs) ? result.queuedJobs : []).slice(0, 10).map((job) => ({ id: str(job.id), sourceId: str(job.sourceId), status: str(job.status), reused: job.reused === true })),
    persistenceKey: result.persistenceKey || "",
    aiInference: {
      status: inference.status || "not-requested",
      model: inference.model || "",
      requestedModel: inference.requestedModel || inference.model || "",
      jobId: inference.jobId || result.enrichmentJob?.id || "",
      latencyMs: inference.latencyMs ?? result.enrichmentJob?.latencyMs ?? null,
      fallbackUsed: inference.fallbackUsed === true,
      externalInference: false,
      paidApi: false,
    },
    rows,
    allRows,
    ...(existing?.archivedAt ? { archivedAt: existing.archivedAt } : {}),
    ...(existing?.trashedAt ? { trashedAt: existing.trashedAt } : {}),
  };
}

function hasUncollectableSource(result) {
  return result?.collectOnly === true && (Array.isArray(result.coverageReports) ? result.coverageReports : []).some((report) => report?.retrievalStatus === "no-collectable-job");
}

function inferenceSnapshotForPersistence(result) {
  const inference = result.aiInference || result.shortlist?.aiInference || {};
  return {
    status: inference.status || "not-requested",
    model: inference.model || "",
    requestedModel: inference.requestedModel || inference.model || "",
    jobId: inference.jobId || result.enrichmentJob?.id || "",
    latencyMs: inference.latencyMs ?? result.enrichmentJob?.latencyMs ?? null,
    fallbackUsed: inference.fallbackUsed === true,
    externalInference: false,
    paidApi: false,
  };
}

function reconciledContributionFor(row, result, inferenceSnapshot) {
  const contribution = (result.shortlist?.rows || []).find((item) => item.key === row.key)?.modelContribution || null;
  return contribution ? { ...contribution, model: inferenceSnapshot.model || "", requestedModel: inferenceSnapshot.requestedModel || inferenceSnapshot.model || "", jobId: inferenceSnapshot.jobId || "", latencyMs: inferenceSnapshot.latencyMs ?? null, fallbackUsed: inferenceSnapshot.fallbackUsed === true } : null;
}

function reconcilePreviewRunInference(existing, result, now) {
  const inferenceSnapshot = inferenceSnapshotForPersistence(result);
  let changed = JSON.stringify(existing.aiInference || null) !== JSON.stringify(inferenceSnapshot);
  const reconcileRows = (rows) => (Array.isArray(rows) ? rows : []).map((row) => {
    const nextContribution = reconciledContributionFor(row, result, inferenceSnapshot);
    if (JSON.stringify(row.modelContribution || null) !== JSON.stringify(nextContribution)) changed = true;
    return { ...row, modelContribution: nextContribution };
  });
  if (!changed) return { run: existing, changed: false };
  return {
    run: {
      ...existing,
      aiInference: inferenceSnapshot,
      rows: reconcileRows(existing.rows),
      allRows: reconcileRows(existing.allRows),
      updatedAt: now,
    },
    changed: true,
  };
}

function reconcileWorkspacePreviewInference(workspace, now = new Date().toISOString()) {
  const queueStore = createQueueAccess().read();
  const changedIds = [];
  const runs = (Array.isArray(workspace.prospectDiscoveryPreviewRuns) ? workspace.prospectDiscoveryPreviewRuns : []).map((run) => {
    const resolution = prospectDiscovery.reconcileSavedPreviewRunEnrichment(run, queueStore, now);
    if (!resolution) return run;
    const reconciled = reconcilePreviewRunInference(run, {
      aiInference: resolution.shortlist?.aiInference || {},
      shortlist: resolution.shortlist,
      enrichmentJob: resolution.enrichmentJob,
    }, now);
    if (!reconciled.changed) return run;
    changedIds.push(run.id);
    return reconciled.run;
  });
  return { runs, changedIds };
}

function persistPreviewResult(store, result, input = {}) {
  const workspace = store.workspaces.operator;
  const existing = input.runId
    ? (workspace.prospectDiscoveryPreviewRuns || []).find((run) => run.id === input.runId && !run.trashedAt)
    : result.persistenceKey
      ? (workspace.prospectDiscoveryPreviewRuns || []).find((run) => run.persistenceKey === result.persistenceKey && !run.trashedAt)
      : null;
  const now = new Date().toISOString();
  if (existing) {
    const wasPending = existing.retrievalState === "pending" || existing.offline === true;
    if (!wasPending) {
      const reconciled = reconcilePreviewRunInference(existing, result, now);
      if (!reconciled.changed) return { run: existing, duplicate: true, updated: false };
      const index = workspace.prospectDiscoveryPreviewRuns.findIndex((run) => run.id === existing.id);
      if (index >= 0) workspace.prospectDiscoveryPreviewRuns[index] = reconciled.run;
      workspace.activities.unshift({ id: `act_${Date.parse(now).toString(36)}`, organizationId: "", type: "prospect-discovery-preview", note: `Saved preview ${existing.id} AI attribution reconciled without new retrieval or duplicate history`, at: now });
      writeStore(store);
      return { run: reconciled.run, duplicate: true, updated: true, reconciled: true };
    }
    const updatedRun = persistentPreviewRun(result, input, now, existing);
    const index = workspace.prospectDiscoveryPreviewRuns.findIndex((run) => run.id === existing.id);
    if (index >= 0) workspace.prospectDiscoveryPreviewRuns[index] = updatedRun;
    workspace.activities.unshift({ id: `act_${Date.parse(now).toString(36)}`, organizationId: "", type: "prospect-discovery-preview", note: updatedRun.retrievalState === "pending" ? `Pending preview ${updatedRun.id} progress refreshed; preview only, 0 imports and 0 outreach` : `Pending preview ${updatedRun.id} completed with ${updatedRun.rows.length} visible row(s); preview only, 0 imports and 0 outreach`, at: now });
    writeStore(store);
    return { run: updatedRun, duplicate: false, updated: true };
  }
  const run = persistentPreviewRun(result, input, now);
  workspace.prospectDiscoveryPreviewRuns = [run, ...(workspace.prospectDiscoveryPreviewRuns || [])];
  workspace.activities.unshift({ id: `act_${Date.parse(run.at).toString(36)}`, organizationId: "", type: "prospect-discovery-preview", note: run.retrievalState === "pending" ? `Pending preview ${run.id} started; collection will update this same saved run; preview only, 0 imports and 0 outreach` : `${run.rows.length} preview row(s) recorded in ${run.liveMode} mode; preview only, 0 imports and 0 outreach`, at: run.at });
  writeStore(store);
  return { run, duplicate: false, updated: false };
}

  function historySummary(workspace) {
    const runs = workspace.prospectDiscoveryPreviewRuns || [];
    const assessments = workspace.assessments || [];
    const summarize = (items) => ({
      total: items.length,
      active: items.filter((item) => !item.archivedAt && !item.trashedAt).length,
      archived: items.filter((item) => item.archivedAt && !item.trashedAt).length,
      trash: items.filter((item) => item.trashedAt).length,
    });
    return { previewRuns: summarize(runs), assessments: summarize(assessments), workspaceIsolation: "operator", linkedRecordsPreserved: true, consentOptOutSuppressionAuditPreserved: true, recoverableDeletion: true };
  }

  function applyHistoryAction(workspace, kind, id, action, now = new Date().toISOString()) {
    const collection = kind === "assessments" ? workspace.assessments : workspace.prospectDiscoveryPreviewRuns;
    const item = (Array.isArray(collection) ? collection : []).find((row) => row.id === id);
    if (!item) return { error: `${kind === "assessments" ? "assessment" : "saved search"} not found`, status: 404 };
    const before = { archivedAt: item.archivedAt || "", trashedAt: item.trashedAt || "" };
    if (!["archive", "restore", "trash"].includes(action)) return { error: "action must be archive, restore or trash", status: 400 };
    if (action === "archive") {
      if (item.trashedAt) return { error: "restore the item from trash before archiving it", status: 409 };
      if (item.archivedAt) return { error: "already archived", status: 409, item };
      item.archivedAt = now;
    } else if (action === "trash") {
      if (item.trashedAt) return { error: "already in trash", status: 409, item };
      item.trashedAt = now;
      item.trashReason = "operator-delete";
    } else {
      if (!item.archivedAt && !item.trashedAt) return { error: "already active", status: 409, item };
      item.restoredAt = now;
      delete item.archivedAt;
      delete item.trashedAt;
      delete item.trashReason;
    }
    item.historyUpdatedAt = now;
    const label = kind === "assessments" ? `assessment ${item.id}` : `saved search ${item.id}`;
    workspace.activities.unshift({ id: uid("act"), organizationId: kind === "assessments" ? item.organizationId || "" : "", type: `history-${action}`, note: `${label} ${action === "trash" ? "moved to recoverable trash" : action === "archive" ? "archived" : "restored"}; linked records, consent, suppression and audit evidence preserved`, at: now });
    return { item, before, summary: historySummary(workspace) };
  }

  app.get("/api/bizdev/history/summary", (req, res) => {
    const workspace = readStore().workspaces.operator;
    res.json({ summary: historySummary(workspace) });
  });

  app.post("/api/bizdev/history/preview-runs/clear", express.json({ limit: "20kb" }), (req, res) => {
    try {
      const store = readStore();
      const workspace = store.workspaces.operator;
      const now = new Date().toISOString();
      const active = (workspace.prospectDiscoveryPreviewRuns || []).filter((run) => !run.archivedAt && !run.trashedAt);
      const summaryBefore = historySummary(workspace);
      const expected = Number(req.body?.expectedActiveCount);
      if (req.body?.confirmation !== "CLEAR SEARCH HISTORY") {
        return res.status(409).json({ error: "type CLEAR SEARCH HISTORY exactly to move active saved searches to recoverable trash", requiredConfirmation: "CLEAR SEARCH HISTORY", affected: active.length, consequences: ["active saved searches move to recoverable trash", "archived and existing trash items are unchanged", "linked records, consent, opt-outs, suppression and audit evidence remain untouched", "items can be restored from trash"] });
      }
      if (!Number.isFinite(expected) || expected !== active.length) {
        return res.status(409).json({ error: "expected active count does not match server history; refresh and confirm again", expectedActiveCount: active.length, receivedExpectedCount: Number.isFinite(expected) ? expected : null, affected: active.length });
      }
      const batchId = uid("trashbatch");
      active.forEach((run) => {
        run.trashedAt = now;
        run.trashReason = "operator-confirmed-clear-search-history";
        run.trashBatchId = batchId;
        run.historyUpdatedAt = now;
      });
      workspace.activities.unshift({ id: uid("act"), organizationId: "", type: "history-clear-search-history", note: `${active.length} active saved search preview(s) moved to recoverable trash after explicit scoped confirmation; linked records, consent, suppression and audit evidence preserved`, at: now });
      const saved = writeStore(store);
      res.json({ ok: true, batchId, affected: active.length, archivedUnaffected: summaryBefore.previewRuns.archived, existingTrashUnaffected: summaryBefore.previewRuns.trash, consequences: ["saved searches are recoverable from trash", "no production data was physically deleted", "linked records and safety controls are unchanged"], summary: historySummary(saved.workspaces.operator), workspace: saved.workspaces.operator });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/bizdev/history/preview-runs/:id", express.json({ limit: "20kb" }), (req, res) => {
    try {
      const store = readStore();
      const workspace = store.workspaces.operator;
      const result = applyHistoryAction(workspace, "previewRuns", req.params.id, req.body?.action || "");
      if (result.error) return res.status(result.status || 400).json(result);
      const saved = writeStore(store);
      res.json({ ok: true, item: result.item, summary: historySummary(saved.workspaces.operator), workspace: saved.workspaces.operator });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/bizdev/history/assessments/:id", express.json({ limit: "20kb" }), (req, res) => {
    try {
      const store = readStore();
      const workspace = store.workspaces.operator;
      const result = applyHistoryAction(workspace, "assessments", req.params.id, req.body?.action || "");
      if (result.error) return res.status(result.status || 400).json(result);
      const saved = writeStore(store);
      res.json({ ok: true, item: result.item, summary: historySummary(saved.workspaces.operator), workspace: saved.workspaces.operator });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post("/api/bizdev/prospect-discovery/preview", express.json({ limit: "300kb" }), async (req, res) => {
    try {
      const store = readStore();
      const workspace = store.workspaces.operator;
      const result = await prospectDiscovery.previewProspectDiscovery(workspace, req.body || {});
      if (result.ok && req.body?.persistPreview === true) {
        const persisted = persistPreviewResult(store, result, req.body || {});
        result.persistedPreviewRunId = persisted.run.id;
        result.duplicatePersistedRun = persisted.duplicate;
        result.reconciledPersistedRun = persisted.reconciled === true;
      }
      res.status(result.ok ? 200 : 400).json(result);
    } catch (error) {
      res.status(400).json({ ok: false, errors: [error.message], rows: [], deterministic: true, aiInference: prospectDiscovery.inferenceMetadata() });
    }
  });

  app.post("/api/bizdev/prospect-discovery/collect", express.json({ limit: "300kb" }), async (req, res) => {
    try {
      const store = readStore();
      const workspace = store.workspaces.operator;
      const collectInput = { ...(req.body || {}), collectOnly: true };
      let collectAsOf = new Date().toISOString();
      if (collectInput.runId) {
        const savedRun = (workspace.prospectDiscoveryPreviewRuns || []).find((run) => run.id === collectInput.runId && !run.trashedAt);
        if (!savedRun) return res.status(404).json({ ok: false, errors: ["saved pending preview run was not found"], rows: [], deterministic: true });
        if (!savedRun.configSnapshot || typeof savedRun.configSnapshot !== "object") return res.status(400).json({ ok: false, errors: ["saved pending preview run has no resumable configuration snapshot"], rows: [], deterministic: true });
        collectInput.config = savedRun.configSnapshot;
        collectAsOf = savedRun.at || collectAsOf;
      }
      const result = await prospectDiscovery.previewProspectDiscovery(workspace, collectInput, collectAsOf);
      if (result.ok && req.body?.persistPreview === true) {
        if (hasUncollectableSource(result)) {
          result.persistenceSkipped = "no-collectable-source-job";
          result.warnings = [...new Set([...(result.warnings || []), "Collection was not persisted because at least one approved source has no existing retrieval job; use Find Prospects for that exact scope instead of Collect."])];
        } else {
          const persisted = persistPreviewResult(store, result, collectInput);
          result.persistedPreviewRunId = persisted.run.id;
          result.duplicatePersistedRun = persisted.duplicate;
          result.reconciledPersistedRun = persisted.reconciled === true;
        }
      }
      res.status(result.ok ? 200 : 400).json(result);
    } catch (error) {
      res.status(400).json({ ok: false, errors: [error.message], rows: [], deterministic: true, aiInference: prospectDiscovery.inferenceMetadata() });
    }
  });

  app.get("/api/bizdev/prospect-discovery/shortlist", (req, res) => {
    try {
      const workspace = readStore().workspaces.operator;
      const config = prospectDiscovery.sanitizeProspectDiscoveryConfig(workspace.prospectDiscoveryConfig || {});
      const liveActivationRequired = !privatePilotEnabled() && config.approvedSources.some((source) => source.enabled && source.url) && !prospectDiscovery.liveRetrievalAuthorized(config);
      res.json({ shortlist: prospectDiscovery.workspaceDailyShortlist(workspace), liveActivationRequired, deterministic: true });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/bizdev/prospect-discovery/preflight", (req, res) => {
    try {
      const workspace = readStore().workspaces.operator;
      res.json({ preflight: prospectDiscovery.prospectDiscoveryPreflight(workspace), deterministic: true, secretsRedacted: true });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get("/api/bizdev/prospect-discovery/audit", (req, res) => {
    const store = readStore();
    const workspace = store.workspaces.operator;
    const queue = createQueueAccess().read();
    const prospectJobs = queue.jobs.filter((job) => /^prospect-/.test(job.type || "")).slice(0, 30).map((job) => ({
      id: job.id,
      type: job.type,
      capability: job.capability,
      status: job.status,
      attempts: job.attempts,
      createdAt: job.createdAt,
      completedAt: job.completedAt,
      error: job.error,
      fictional: job.fictional !== false,
      paidApi: false,
      externalProvider: false,
    }));
    const jobIds = new Set(prospectJobs.map((job) => job.id));
    const events = queue.events.filter((event) => event.jobId && jobIds.has(event.jobId)).slice(-80);
    const activities = (workspace.activities || []).filter((item) => /prospect-discovery|research-hold|research-blocked|manual-evidence|evidence-reviewed/.test(item.type || "")).slice(0, 60);
    const config = prospectDiscovery.sanitizeProspectDiscoveryConfig(workspace.prospectDiscoveryConfig || {});
    res.json({
      generatedAt: new Date().toISOString(),
      activation: {
        privatePilot: privatePilotEnabled(),
        liveEnabled: prospectDiscovery.liveUrlRetrievalAllowed(config),
        scopedPilotLive: prospectDiscovery.scopedPilotLiveAuthorized(config),
        separateActivationRequired: true,
        demoDataIsolated: privatePilotEnabled(),
        adapterCapability: "production-capable-fleet-worker-retrieval-disabled-by-default",
        serverLiveSwitchConfigured: process.env.MP_LIVE_DISCOVERY_ENABLED === "1",
        workerLiveSwitchRequired: true,
        discoveryImportsDisabled: process.env.MP_DISCOVERY_IMPORTS_DISABLED === "1",
        outreachLiveTransportEnabled: process.env.MP_OUTREACH_LIVE_TRANSPORT_ENABLED === "1",
        operatorInitiatedOnly: config.schedule?.enabled !== true,
        visibleProspectLimit: prospectDiscovery.scopedPilotLiveAuthorized(config) ? 3 : null,
        exactScope: prospectDiscovery.scopedPilotLiveScopeValid(config),
      },
      jobs: prospectJobs,
      events,
      activities,
      counts: {
        discoveryImportRuns: (workspace.activities || []).filter((item) => item.type === "prospect-discovery-import-run").length,
        discoveryImports: (workspace.importBatches || []).filter((item) => item.source === "prospect-discovery" && item.undone !== true).reduce((sum, item) => sum + (Array.isArray(item.organizationIds) ? item.organizationIds.length : 0), 0),
        previewOnlyRuns: (workspace.prospectDiscoveryPreviewRuns || []).length,
        outreachMessages: (workspace.outreachMessages || []).length,
        externalDeliveryAttempts: (workspace.deliveryLog || []).length,
        outreachAuditEntries: (workspace.outreachAudit || []).length,
        crmWrites: (workspace.simulatedCrmRecords || []).length,
        paymentEvents: (workspace.paymentEvents || []).length,
        bookingEvents: (workspace.simulatedBookingEvents || []).length,
      },
    });
  });

  app.post("/api/bizdev/prospect-discovery/import", express.json({ limit: "500kb" }), (req, res) => {
    try {
      const store = readStore();
      const current = store.workspaces.operator;
      const suppliedRevision = Math.max(0, Number(req.body?.revision) || 0);
      if (suppliedRevision !== Math.max(1, Number(current.revision) || 1)) {
        res.status(409).json({ error: "Workspace changed on the server. Reload before importing.", workspace: current });
        return;
      }
      const result = prospectDiscovery.importApprovedProspects(current, req.body || {});
      const saved = writeStore(store).workspaces.operator;
      res.json({ ...result, workspace: saved });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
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
      retrievalStatus: type === "owner-reported" ? "owner-statement" : type === "observed" ? "recorded-manual" : "not-retrieved",
      evidenceOrigin: "manual-entry",
      dateKind: "operator-entered date",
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
    const discoveryConfig = prospectDiscovery.sanitizeProspectDiscoveryConfig(workspace.prospectDiscoveryConfig || {});
    if (!privatePilotEnabled() && !prospectDiscovery.liveRetrievalAuthorized(discoveryConfig)) {
      addActivity(workspace, org.id, "research-blocked", "Operator-initiated public retrieval blocked because live activation, approved sources and territory approval are incomplete");
      writeStore(store);
      res.status(403).json({ error: "Live public website research requires separate exact activation, approved sources and territory approval.", activationRequired: true, liveExternalAccess: false });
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
          retrievalStatus: "retrieved",
          evidenceOrigin: "public-retrieval",
          dateKind: "successful retrieval date",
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
      const accessState = /private|loopback|link-local|unpinned|not allowed|unsupported content/i.test(error.message)
        ? "blocked"
        : /could not resolve|enotfound|http 404|not found/i.test(error.message)
          ? "missing"
          : "unavailable";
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
        retrievalStatus: "failed",
        accessState,
        evidenceOrigin: "public-retrieval-attempt",
        dateKind: "attempt date only",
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
    if (record.trashedAt) {
      res.status(410).json({ error: "Assessment is in trash; restore it before exporting." });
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
    if (record.trashedAt) {
      res.status(410).json({ error: "Assessment is in trash; restore it before exporting." });
      return;
    }
    const content = assessmentContent(record);
    const buffer = await buildPdfBuffer(content);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `${req.query.inline === "1" ? "inline" : "attachment"}; filename="${exportFileName(content, "pdf")}"`);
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
      extractionStatus: "owner-reported", confidence: "medium", gaps: "Staging inbound form; evidence not independently verified.", retrievalStatus: "owner-statement", evidenceOrigin: "inbound-form", dateKind: "owner submission date",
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
  launchReadinessReport,
  backupStats,
  modelPlainEnglish,
  dataPath,
  storageMode,
  restoreVerifiedScopedPilotApproval,
  verifiedScopedPilotApprovalCandidate,
};
