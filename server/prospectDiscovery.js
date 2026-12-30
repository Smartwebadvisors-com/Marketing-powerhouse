const crypto = require("node:crypto");
const core = require("../src/prospectSourcesCore.mjs");
const qualification = require("../src/prospectQualification.mjs");
const { createQueueAccess } = require("./fleetAiQueue");
const { privatePilotEnabled } = require("./zeroAiPolicy");

const LIVE_ACTIVATION_PHRASE = "I authorize live permitted source retrieval";

function compact(value, limit = 500) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function normalizeList(value) {
  if (Array.isArray(value)) return value.map((item) => compact(item, 120)).filter(Boolean).slice(0, 30);
  return String(value || "").split(/[\n,]/).map((item) => compact(item, 120)).filter(Boolean).slice(0, 30);
}

function defaultProspectDiscoveryConfig() {
  return {
    enabled: false,
    operatorApproved: false,
    targetIndustries: [],
    serviceArea: "",
    exclusions: "",
    approvedSources: [],
    maxRowsPerSource: 10,
    retrieveWebsites: true,
    schedule: { enabled: false, intervalMinutes: 1440, paused: false, lastRunAt: "" },
    liveActivation: { enabled: false, attestation: "" },
    updatedAt: "",
  };
}

function sanitizeSource(input = {}, index = 0) {
  return {
    id: compact(input.id, 80) || `source-${index + 1}`,
    label: compact(input.label, 160) || `Approved source ${index + 1}`,
    type: ["directory-feed", "manual-csv", "manual-url", "referral-inbox", "inbound-export"].includes(input.type) ? input.type : "directory-feed",
    url: core.normalizeUrl(input.url),
    format: ["csv", "json", "html", "feed-json", "directory-html"].includes(input.format) ? input.format : "csv",
    enabled: input.enabled !== false,
    permissionConfirmed: input.permissionConfirmed === true,
    operatorApproved: input.operatorApproved === true,
    inlineContent: typeof input.inlineContent === "string" ? input.inlineContent.slice(0, 128 * 1024) : "",
    maxRows: Math.max(1, Math.min(25, Number(input.maxRows) || 10)),
    retrieveWebsites: input.retrieveWebsites !== false,
    notes: compact(input.notes, 300),
  };
}

function sanitizeProspectDiscoveryConfig(input = {}) {
  const base = defaultProspectDiscoveryConfig();
  const scheduleInput = input.schedule && typeof input.schedule === "object" ? input.schedule : {};
  return {
    enabled: input.enabled === true,
    operatorApproved: input.operatorApproved === true,
    targetIndustries: normalizeList(input.targetIndustries),
    serviceArea: compact(input.serviceArea, 160),
    exclusions: compact(input.exclusions, 2000),
    approvedSources: (Array.isArray(input.approvedSources) ? input.approvedSources : []).slice(0, 10).map(sanitizeSource),
    maxRowsPerSource: Math.max(1, Math.min(25, Number(input.maxRowsPerSource) || base.maxRowsPerSource)),
    retrieveWebsites: input.retrieveWebsites !== false,
    schedule: {
      enabled: scheduleInput.enabled === true,
      intervalMinutes: Math.max(60, Math.min(10080, Number(scheduleInput.intervalMinutes) || 1440)),
      paused: scheduleInput.paused === true,
      lastRunAt: compact(scheduleInput.lastRunAt, 80),
    },
    liveActivation: {
      enabled: input.liveActivation?.enabled === true,
      attestation: compact(input.liveActivation?.attestation, 240),
    },
    updatedAt: compact(input.updatedAt, 80),
  };
}

function validateProspectDiscoverySetup(config, { privatePilot = privatePilotEnabled() } = {}) {
  const errors = [];
  if (!config.enabled) errors.push("discovery is disabled by default");
  if (!config.operatorApproved) errors.push("explicit operator approval is required before preview or import");
  if (!config.targetIndustries.length) errors.push("choose at least one target industry");
  if (!config.serviceArea) errors.push("enter the service area in plain English");
  if (!config.approvedSources.some((source) => source.enabled)) errors.push("approve at least one source before discovery");
  config.approvedSources.filter((source) => source.enabled).forEach((source) => {
    if (!source.permissionConfirmed) errors.push(`${source.label}: source permission/robots review is not confirmed`);
    if (!source.operatorApproved) errors.push(`${source.label}: explicit operator source approval is missing`);
    if (!source.url && !source.inlineContent) errors.push(`${source.label}: provide a URL or manual CSV/JSON content`);
    if (source.url) {
      const liveAllowed = !privatePilot && config.liveActivation.enabled && config.liveActivation.attestation === LIVE_ACTIVATION_PHRASE;
      try { core.validateRetrievalUrl(source.url, { privatePilot, allowPublicLive: liveAllowed }); } catch (error) { errors.push(`${source.label}: ${error.message}`); }
    }
  });
  if (privatePilot && config.liveActivation.enabled) errors.push("live activation is unavailable in the private fictional pilot");
  if (!privatePilot && config.liveActivation.enabled && config.liveActivation.attestation !== LIVE_ACTIVATION_PHRASE) errors.push("future live use requires the exact separate activation attestation");
  return errors;
}

function normalizeEmail(value) {
  return compact(value, 180).toLowerCase();
}

function normalizePhone(value) {
  return compact(value, 80).replace(/[^0-9+]/g, "");
}

function normalizeDomain(value) {
  return core.normalizeDomain(value);
}

function normalizeName(value) {
  return compact(value, 180).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findExistingOrganization(workspace, candidate) {
  const domain = normalizeDomain(candidate.domain || candidate.website);
  const email = normalizeEmail(candidate.email);
  const nameKey = normalizeName(candidate.name);
  return (workspace.organizations || []).find((org) => {
    if (domain && normalizeDomain(org.domain || org.website) === domain) return true;
    if (email && (workspace.contacts || []).some((contact) => contact.organizationId === org.id && normalizeEmail(contact.email) === email)) return true;
    return Boolean(nameKey && normalizeName(org.name) === nameKey && String(org.branch || "") === String(candidate.branch || ""));
  }) || null;
}

function suppressionMatch(workspace, candidate) {
  const domain = normalizeDomain(candidate.domain || candidate.website);
  const email = normalizeEmail(candidate.email);
  const phone = normalizePhone(candidate.phone);
  return (workspace.suppressions || []).some((item) => (item.domain && normalizeDomain(item.domain) === domain) || (item.email && normalizeEmail(item.email) === email) || (item.phone && normalizePhone(item.phone) === phone));
}

function exclusionMatch(config, workspace, candidate) {
  const configured = `${config.exclusions || ""}\n${workspace.setup?.excludedCompanies || ""}`;
  return normalizeList(configured).map(normalizeName).includes(normalizeName(candidate.name));
}

function filterMatches(config, candidate) {
  const industries = config.targetIndustries.map((item) => item.toLowerCase());
  const industry = industries.length ? industries.includes(String(candidate.industry || "").toLowerCase()) : true;
  const area = String(config.serviceArea || "").toLowerCase().split(/\s+/)[0];
  const geography = area ? String(candidate.serviceArea || "").toLowerCase().includes(area) : true;
  return { industry, geography };
}

function evidenceConflicts(evidence) {
  return qualification.evidenceConflicts(evidence).map((item) => `conflicting ${item.kind} evidence`);
}

function sourceTypeIsInbound(candidate) {
  return ["inbound-export", "inbound-request"].includes(compact(candidate.sourceType || candidate.sourceAdapterType || candidate.kind || "", 80));
}

function evaluateProspectCandidate(workspace, config, candidate, now = new Date().toISOString(), batchSeen = new Set()) {
  const clean = {
    ...candidate,
    name: core.sanitizeUntrusted(candidate.name, 180),
    industry: core.sanitizeUntrusted(candidate.industry, 120),
    serviceArea: core.sanitizeUntrusted(candidate.serviceArea, 160),
    fact: core.sanitizeUntrusted(candidate.fact, 700),
    implication: core.sanitizeUntrusted(candidate.implication, 500),
    ownerQuestion: core.sanitizeUntrusted(candidate.ownerQuestion, 300),
    referralPartner: core.sanitizeUntrusted(candidate.referralPartner, 180),
  };
  const evidence = [];
  if (Array.isArray(candidate.evidence)) {
    candidate.evidence.slice(0, 8).forEach((item, index) => {
      const fact = core.sanitizeUntrusted(item.fact, 700);
      if (!fact) return;
      evidence.push({
        id: compact(item.id, 80) || `${clean.key || "candidate"}-ev-${index + 1}`,
        kind: compact(item.kind, 60) || "source",
        fact,
        implication: core.sanitizeUntrusted(item.implication, 500),
        ownerQuestion: core.sanitizeUntrusted(item.ownerQuestion, 300),
        sourceUrl: core.normalizeUrl(item.sourceUrl) || compact(item.sourceUrl, 300),
        observedAt: Number.isFinite(Date.parse(item.observedAt)) ? new Date(item.observedAt).toISOString() : compact(candidate.observedAt, 80) || now,
        extractionStatus: ["observed", "owner-reported", "unavailable"].includes(item.extractionStatus) ? item.extractionStatus : "observed",
        retrievalStatus: compact(item.retrievalStatus, 80) || compact(candidate.retrievalStatus, 80) || "not-retrieved",
      });
    });
  }
  if (!evidence.length && clean.fact) {
    evidence.push({ id: `${clean.key || "candidate"}-ev-1`, kind: candidate.sourceAdapter?.includes("referral") ? "referral" : "directory", fact: clean.fact, implication: clean.implication, ownerQuestion: clean.ownerQuestion, sourceUrl: candidate.sourceUrl || candidate.website || "manual source", observedAt: candidate.observedAt || now, extractionStatus: clean.referralPartner ? "owner-reported" : "observed", retrievalStatus: candidate.retrievalStatus || "manual-content" });
  }
  const missingInfo = [...new Set([...(Array.isArray(candidate.missingInfo) ? candidate.missingInfo.map((item) => compact(item, 180)) : []), clean.name ? "" : "missing business name", evidence.length ? "" : "missing evidence"].filter(Boolean))];
  const conflicts = evidenceConflicts(evidence);
  const newestAge = Math.min(...evidence.map((item) => qualification.evidenceAgeDays(item.observedAt, now)), Infinity);
  const stale = evidence.length > 0 && newestAge > 90;
  const observedOpportunity = evidence.some((item) => item.extractionStatus === "observed" && core.supportedOpportunityText(`${item.fact || ""} ${item.implication || ""}`));
  const match = filterMatches(config, clean);
  let score = 0;
  const reasons = [];
  if (match.industry) { score += 20; reasons.push("industry matches the configured target"); } else reasons.push("industry does not match the configured target");
  if (match.geography) { score += 20; reasons.push("service area matches the configured area"); } else reasons.push("service area is outside the configured area");
  if (observedOpportunity) { score += 30; reasons.push("a dated observed customer-path opportunity is present"); } else reasons.push("no supported observed opportunity is present");
  if (clean.email || clean.phone) { score += 15; reasons.push("a contact route is present but never qualifies a buyer by itself"); }
  if (clean.referralPartner) { score += 15; reasons.push(`unverified referral context from ${clean.referralPartner}`); }
  if (stale) { score -= 15; reasons.push("evidence is stale and must be refreshed"); }
  if (conflicts.length) { score -= 15; reasons.push("conflicting evidence reduces confidence"); }
  score = Math.max(0, Math.min(100, score));
  const existing = findExistingOrganization(workspace, clean);
  const candidateDomain = normalizeDomain(clean.domain || clean.website);
  const domainMatch = candidateDomain ? (workspace.organizations || []).find((org) => normalizeDomain(org.domain || org.website) === candidateDomain) : null;
  const branchAmbiguous = Boolean(domainMatch && String(domainMatch.branch || "") !== String(clean.branch || ""));
  const batchKey = clean.key || normalizeDomain(clean.domain || clean.website) || normalizeEmail(clean.email) || normalizeName(clean.name);
  const duplicateInBatch = batchSeen.has(batchKey);
  batchSeen.add(batchKey);
  const suppressed = suppressionMatch(workspace, clean);
  const excluded = exclusionMatch(config, workspace, clean);
  const errors = [];
  if (!clean.name) errors.push("missing business name");
  if (!match.industry || !match.geography) errors.push("outside configured target industry or service area");
  if (conflicts.length) errors.push("conflicting evidence requires reconciliation");
  const inboundRequest = candidate.sourceAdapter === "inbound-export" || sourceTypeIsInbound(candidate) || /\b(?:asked|requested|requesting)\b[\s\S]{0,80}\b(?:review|assessment)\b/i.test(evidence.map((item) => item.fact).join(" "));
  const requestedReview = inboundRequest || /\b(?:complimentary review|requested review|review request)\b/i.test(evidence.map((item) => item.fact).join(" "));
  const decision = qualification.decideProspectNext({
    suppressed,
    excluded,
    reviewRequested: requestedReview,
    inbound: inboundRequest,
    referralPartner: clean.referralPartner,
    supportedOpportunity: observedOpportunity,
    missingEvidence: !observedOpportunity,
    evidenceStale: stale,
    conflictingEvidence: conflicts.length > 0,
    score,
  });
  return {
    ...clean,
    evidence,
    missingInfo,
    conflicts,
    supportedOpportunity: observedOpportunity,
    evidenceStrength: observedOpportunity && !stale && !conflicts.length ? "supported" : evidence.length ? "limited" : "missing",
    researchPriorityScore: score,
    rankingReasons: reasons,
    duplicate: Boolean(existing || duplicateInBatch),
    duplicateOf: existing?.id || "",
    branchAmbiguous,
    duplicateReason: branchAmbiguous ? "shared-domain branch ambiguity; never auto-merged" : existing ? "already in pipeline" : duplicateInBatch ? "duplicate in this preview batch" : "",
    suppressed,
    excluded,
    errors,
    inboundRequest,
    reviewRequested: requestedReview,
    importable: Boolean(clean.name) && !existing && !duplicateInBatch && !suppressed && !excluded && match.industry && match.geography && !conflicts.length,
    nextStep: decision.step,
    nextActionKey: decision.nextActionKey,
    evidenceGate: decision.evidenceGate,
    buyerIntent: decision.buyerIntent,
    salesQualification: decision.salesQualification,
    contactQualifiesBuyer: false,
    scoreQualifiesBuyer: false,
    humanReviewRequired: true,
    evidenceLimits: {
      stale,
      conflicts,
      missingInfo,
      retrievalStatus: candidate.retrievalStatus || "unknown",
      websiteRetrievalStatus: candidate.websiteRetrievalStatus || "not-requested",
    },
  };
}

function stableSourceKey(source, config) {
  return crypto.createHash("sha256").update(JSON.stringify({
    id: source.id,
    url: source.url,
    format: source.format,
    contentHash: source.inlineContent ? crypto.createHash("sha256").update(source.inlineContent).digest("hex") : "",
    maxRows: Math.min(source.maxRows, config.maxRowsPerSource),
    retrieveWebsites: source.retrieveWebsites && config.retrieveWebsites,
  })).digest("hex").slice(0, 24);
}

function enqueueSourceJob(source, config, now = new Date().toISOString()) {
  const payload = {
    jobKind: "prospect-source",
    source: { ...source, inlineContent: undefined },
    maxRows: Math.min(source.maxRows, config.maxRowsPerSource),
    retrieveWebsites: source.retrieveWebsites && config.retrieveWebsites,
    privatePilot: privatePilotEnabled(),
  };
  return createQueueAccess().enqueue({
    type: "prospect-source-retrieval",
    capability: "prospect-evidence-retrieval",
    payload,
    priority: 30,
    maxAttempts: 2,
    fictional: true,
    reuseTerminalFailure: true,
    idempotencyKey: `prospect-source:${stableSourceKey(source, config)}:${String(now).slice(0, 10)}`,
  }, now);
}

function enqueueWebsiteJob(url, candidateKey, now = new Date().toISOString()) {
  return createQueueAccess().enqueue({
    type: "prospect-website-evidence",
    capability: "prospect-evidence-retrieval",
    payload: { jobKind: "website-evidence", url, candidateKey, privatePilot: privatePilotEnabled() },
    priority: 25,
    maxAttempts: 2,
    fictional: true,
    reuseTerminalFailure: true,
    idempotencyKey: `prospect-website:${crypto.createHash("sha256").update(`${core.normalizeUrl(url)}:${compact(candidateKey, 120)}`).digest("hex").slice(0, 24)}:${String(now).slice(0, 10)}`,
  }, now);
}

function candidatesFromWorkerResult(result, source) {
  const retrieval = result?.retrieval;
  if (!retrieval || retrieval.transport !== "fleet-worker") return { candidates: [], errors: ["worker result did not use the expected deterministic retrieval contract"] };
  return {
    candidates: (Array.isArray(retrieval.candidates) ? retrieval.candidates : []).map((candidate) => ({
      ...candidate,
      sourceAdapter: source.id,
      sourceAdapterLabel: source.label,
      sourceUrl: retrieval.retrievalStatus === "failed" ? source.url : (candidate.sourceUrl || source.url),
      transport: "fleet-worker",
    })),
    errors: Array.isArray(retrieval.errors) ? retrieval.errors : [],
    empty: retrieval.empty === true || retrieval.retrievalStatus === "empty",
    retrievalStatus: retrieval.retrievalStatus || "unknown",
  };
}

function parseInlineCandidates(source, config) {
  const rows = core.parseSourceRows(source.format, source.inlineContent, source.url || "manual-inline").slice(0, Math.min(source.maxRows, config.maxRowsPerSource));
  return rows.map((row, index) => {
    const normalized = core.normalizeProspectRow(row, source, index);
    normalized.sourceType = source.type;
    normalized.retrievalStatus = "inline-manual-content";
    normalized.transport = "server-parser-no-network";
    const ownerReported = ["referral-inbox", "inbound-export"].includes(source.type);
    normalized.evidence = normalized.fact ? [{ kind: source.type === "referral-inbox" ? "referral" : source.type === "inbound-export" ? "inbound-request" : "directory", fact: normalized.fact, implication: normalized.implication, ownerQuestion: normalized.ownerQuestion, sourceUrl: normalized.sourceUrl || source.url || "manual inline content", observedAt: normalized.observedAt || new Date().toISOString(), extractionStatus: ownerReported ? "owner-reported" : "observed", retrievalStatus: "inline-manual-content" }] : [];
    return normalized;
  });
}

function manualUrlCandidate(source, config, now) {
  const website = core.normalizeUrl(source.url);
  const domain = core.normalizeDomain(website);
  return {
    key: domain ? domain.replace(/[^a-z0-9]+/g, "-") : source.id,
    name: source.label && !/^Approved /.test(source.label) ? source.label.replace(/\s+manual URL$/i, "") : domain,
    industry: config.targetIndustries[0] || "Unknown",
    branch: "Main",
    serviceArea: config.serviceArea,
    website,
    domain,
    email: "",
    phone: "",
    sourceNote: "manual URL supplied by operator",
    sourceAdapter: source.id,
    sourceAdapterLabel: source.label,
    sourceUrl: website,
    retrievalStatus: "manual-url",
    transport: "manual-url",
    observedAt: now,
    evidence: [],
    missingInfo: ["manual URL supplies no contact route or directory evidence"],
  };
}

async function previewProspectDiscovery(workspace, input = {}, now = new Date().toISOString()) {
  const saved = workspace.prospectDiscoveryConfig && typeof workspace.prospectDiscoveryConfig === "object" ? workspace.prospectDiscoveryConfig : {};
  const config = sanitizeProspectDiscoveryConfig({ ...saved, ...(input.config || {}), approvedSources: input.config?.approvedSources || saved.approvedSources || [] });
  const errors = validateProspectDiscoverySetup(config);
  const warnings = [];
  if (workspace.paused || (input.scheduled === true && config.schedule.paused)) errors.push("discovery is paused");
  if (errors.length) return { ok: false, errors, warnings, config, rows: [], queuedJobs: [], empty: false, offline: false, liveActivationRequired: false, deterministic: true, aiInference: inferenceMetadata() };
  const rows = [];
  const queuedJobs = [];
  const batchSeen = new Set();
  let anyQueued = false;
  let anyEmpty = false;
  for (const source of config.approvedSources.filter((item) => item.enabled)) {
    let parsed = { candidates: [], errors: [], empty: false, retrievalStatus: "not-started" };
    let job = null;
    if (source.type === "manual-url") {
      parsed = { candidates: [manualUrlCandidate(source, config, now)], errors: [], empty: false, retrievalStatus: "manual-url" };
    } else if (source.inlineContent) {
      try {
        parsed = { candidates: parseInlineCandidates(source, config), errors: [], empty: false, retrievalStatus: "inline-manual-content" };
        parsed.empty = parsed.candidates.length === 0;
      } catch (error) {
        parsed = { candidates: [], errors: [`manual content parse failed: ${error.message}`], empty: false, retrievalStatus: "failed" };
      }
    } else {
      const enqueued = enqueueSourceJob(source, config, now);
      job = enqueued.result.job;
      if (job.status === "succeeded") parsed = candidatesFromWorkerResult(job.result, source);
      else if (job.status === "failed") parsed = { candidates: [], errors: [job.error || "worker retrieval failed safely"], empty: false, retrievalStatus: "failed" };
      else parsed = { candidates: [], errors: [], empty: false, retrievalStatus: job.status === "leased" ? "worker-running" : "queued-offline" };
      if (["queued", "leased"].includes(job.status)) {
        anyQueued = true;
        queuedJobs.push({ id: job.id, sourceId: source.id, status: job.status, attempts: job.attempts, duplicate: enqueued.result.duplicate === true });
      }
    }
    parsed.errors.forEach((error) => warnings.push(`${source.label}: ${error}`));
    anyEmpty = anyEmpty || parsed.empty;
    parsed.candidates.forEach((candidate) => {
      let merged = { ...candidate, sourceAdapter: source.id, sourceAdapterLabel: source.label };
      const usesIndividualWebsiteJobs = source.type === "manual-url" || Boolean(source.inlineContent);
      if (usesIndividualWebsiteJobs && config.retrieveWebsites && merged.website && merged.websiteRetrievalStatus !== "retrieved") {
        const websiteJobResult = enqueueWebsiteJob(merged.website, merged.key, now);
        const websiteJob = websiteJobResult.result.job;
        if (websiteJob.status === "succeeded" && websiteJob.result?.retrieval?.evidence) {
          const workerEvidence = websiteJob.result.retrieval.evidence;
          merged.websiteEvidence = workerEvidence;
          merged.websiteRetrievalStatus = "retrieved";
          merged.evidence = [...(merged.evidence || []), ...workerEvidence.facts.slice(0, 3).map((fact) => ({ ...fact, extractionStatus: "observed", retrievalStatus: "retrieved" }))];
          merged.missingInfo = [...new Set([...(merged.missingInfo || []), ...(workerEvidence.missingInfo || [])])];
        } else if (["queued", "leased"].includes(websiteJob.status)) {
          anyQueued = true;
          queuedJobs.push({ id: websiteJob.id, sourceId: `${source.id}:website`, status: websiteJob.status, attempts: websiteJob.attempts, duplicate: websiteJobResult.result.duplicate === true });
          merged.websiteRetrievalStatus = websiteJob.status === "leased" ? "worker-running" : "queued-offline";
        } else if (websiteJob.status === "failed") {
          merged.websiteRetrievalStatus = "failed";
          merged.missingInfo = [...new Set([...(merged.missingInfo || []), `website evidence unavailable: ${websiteJob.error || "worker failed"}`])];
        }
      }
      rows.push({ ...evaluateProspectCandidate(workspace, config, merged, now, batchSeen), sourceRetrievalStatus: parsed.retrievalStatus });
    });
  }
  return {
    ok: true,
    errors: [],
    warnings,
    config: publicConfig(config),
    rows,
    queuedJobs,
    empty: rows.length === 0,
    offline: anyQueued,
    staleCount: rows.filter((row) => row.evidenceLimits.stale).length,
    liveActivationRequired: false,
    deterministic: true,
    aiInference: inferenceMetadata(),
    runAt: now,
  };
}

function prospectDiscoveryScheduleStatus(configInput = {}, now = new Date().toISOString()) {
  const config = sanitizeProspectDiscoveryConfig(configInput);
  const schedule = config.schedule;
  if (!config.enabled || !config.operatorApproved || !schedule.enabled) return { due: false, status: "disabled", reason: "scheduled discovery is default-off until explicitly enabled and approved" };
  if (schedule.paused) return { due: false, status: "paused", reason: "scheduled discovery is paused" };
  const intervalMs = Math.max(60, Number(schedule.intervalMinutes) || 1440) * 60000;
  const slot = Math.floor(Date.parse(now) / intervalMs);
  const last = Date.parse(schedule.lastRunAt || "");
  const lastSlot = Number.isFinite(last) ? Math.floor(last / intervalMs) : null;
  return { due: lastSlot !== slot, status: lastSlot === slot ? "not-due" : "due", slot, lastSlot, intervalMinutes: schedule.intervalMinutes, openAppRequired: true, backgroundScheduler: false };
}

function inferenceMetadata() {
  return {
    attempted: false,
    executed: false,
    validated: false,
    used: false,
    abstention: false,
    deterministicFallback: true,
    label: "deterministic parser/worker evidence retrieval; no AI inference attempted",
  };
}

function publicConfig(config) {
  return {
    ...config,
    approvedSources: config.approvedSources.map((source) => ({ ...source, inlineContent: source.inlineContent ? `${source.inlineContent.length} characters supplied` : "" })),
    liveActivation: { enabled: false, requiredSeparately: true },
  };
}

function uid(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

function importApprovedProspects(workspace, input = {}, now = new Date().toISOString()) {
  const config = sanitizeProspectDiscoveryConfig(input.config || workspace.prospectDiscoveryConfig || {});
  const setupErrors = validateProspectDiscoverySetup(config);
  if (workspace.paused) setupErrors.push("workspace is paused");
  if (setupErrors.length) throw new Error(`Prospect discovery setup gates blocked import: ${setupErrors.join("; ")}`);
  const keys = Array.isArray(input.keys) ? input.keys.map((item) => compact(item, 160)).filter(Boolean) : [];
  if (!keys.length) throw new Error("Select at least one previewed candidate; import requires explicit operator approval.");
  const candidates = Array.isArray(input.candidates) ? input.candidates : [];
  const batchSeen = new Set();
  const imported = [];
  const skipped = [];
  candidates.forEach((candidate) => {
    const evaluated = evaluateProspectCandidate(workspace, config, candidate, now, batchSeen);
    if (!keys.includes(evaluated.key)) {
      skipped.push({ key: evaluated.key, reason: "not selected" });
      return;
    }
    if (!evaluated.importable) {
      skipped.push({ key: evaluated.key, reason: evaluated.suppressed ? "suppressed" : evaluated.excluded ? "excluded" : evaluated.duplicate ? "duplicate or already in pipeline" : evaluated.errors.join("; ") || "not importable" });
      return;
    }
    const organizationId = uid("org");
    workspace.organizations.unshift({
      id: organizationId,
      name: evaluated.name,
      alternateNames: [],
      industry: evaluated.industry || "Unknown",
      branch: evaluated.branch || "Main",
      serviceArea: evaluated.serviceArea || config.serviceArea || "Unknown",
      website: evaluated.website || "",
      domain: normalizeDomain(evaluated.domain || evaluated.website),
      source: evaluated.sourceAdapter || "approved-discovery-source",
      firstSource: evaluated.sourceAdapter || "approved-discovery-source",
      sourceAdapterLabel: evaluated.sourceAdapterLabel || "Approved discovery source",
      sourceNote: evaluated.sourceNote || "",
      referralPartner: evaluated.referralPartner || "",
      status: evaluated.referralPartner ? "referred" : "new",
      inbound: evaluated.inboundRequest === true,
      interested: evaluated.reviewRequested === true,
      reviewRequested: evaluated.reviewRequested === true,
      createdAt: now,
      updatedAt: now,
    });
    const contactIds = [];
    if (evaluated.email || evaluated.phone) {
      const contactId = uid("ct");
      workspace.contacts.push({ id: contactId, organizationId, name: "Primary contact", email: normalizeEmail(evaluated.email), phone: normalizePhone(evaluated.phone), role: "unknown", createdAt: now, source: evaluated.sourceAdapter || "approved-discovery-source" });
      contactIds.push(contactId);
    }
    evaluated.evidence.slice(0, 8).forEach((item) => {
      workspace.evidence.unshift({
        id: uid("ev"),
        organizationId,
        sourceUrl: item.sourceUrl || evaluated.sourceUrl || "approved source",
        retrievedAt: now,
        observedAt: item.observedAt || now,
        fact: item.fact,
        implication: item.implication || "",
        ownerQuestion: item.ownerQuestion || "",
        extractionStatus: item.extractionStatus || "observed",
        confidence: item.extractionStatus === "owner-reported" ? "medium" : "high",
        gaps: [...(evaluated.missingInfo || []), item.retrievalStatus === "retrieved" ? "retrieved text is untrusted and minimized" : "manual/directory row was not independently retrieved"].filter(Boolean).join("; ") || "evidence limits not recorded",
        evidenceOrigin: evaluated.transport === "fleet-worker" ? "fleet-worker-retrieval" : "manual-source",
        retrievalStatus: item.retrievalStatus || evaluated.retrievalStatus || "not-retrieved",
        evidenceProvenance: `${evaluated.sourceAdapterLabel || evaluated.sourceAdapter}; dated source URL preserved; deterministic parser only`,
        evidenceClass: item.kind || "source",
        dateKind: "source date",
      });
    });
    const activityId = uid("act");
    workspace.activities.unshift({ id: activityId, organizationId, type: "prospect-discovery-import", note: `${evaluated.name} imported after explicit operator approval; research priority is not sales qualification`, at: now });
    imported.push({ key: evaluated.key, organizationId, contactIds, nextActionKey: evaluated.nextActionKey });
  });
  if (imported.length) {
    workspace.importBatches.unshift({ id: uid("batch"), fileName: "approved discovery preview", organizationIds: imported.map((item) => item.organizationId), contactIds: imported.flatMap((item) => item.contactIds), createdAt: now, undone: false, source: "prospect-discovery" });
    workspace.activities.unshift({ id: uid("act"), organizationId: "", type: "prospect-discovery-import-run", note: `${imported.length} approved prospects imported; ${skipped.length} rows skipped`, at: now });
  }
  return { imported, skipped };
}

module.exports = {
  LIVE_ACTIVATION_PHRASE,
  defaultProspectDiscoveryConfig,
  sanitizeProspectDiscoveryConfig,
  validateProspectDiscoverySetup,
  evaluateProspectCandidate,
  previewProspectDiscovery,
  importApprovedProspects,
  parseInlineCandidates,
  enqueueSourceJob,
  enqueueWebsiteJob,
  candidatesFromWorkerResult,
  inferenceMetadata,
  prospectDiscoveryScheduleStatus,
};
