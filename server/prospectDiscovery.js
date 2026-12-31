const crypto = require("node:crypto");
const core = require("../src/prospectSourcesCore.mjs");
const qualification = require("../src/prospectQualification.mjs");
const shortlistCore = require("../src/prospectShortlistCore.mjs");
const { outputText } = require("./aiOutputQuality");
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
    maxPagesPerSite: 3,
    maxRetrievalSeconds: 20,
    minRequestIntervalMs: 250,
    retrieveWebsites: true,
    schedule: { enabled: false, intervalMinutes: 1440, paused: false, lastRunAt: "" },
    liveActivation: { enabled: false, attestation: "", territoryApproved: false },
    updatedAt: "",
  };
}

function sanitizeSource(input = {}, index = 0) {
  return {
    id: compact(input.id, 80) || `source-${index + 1}`,
    label: compact(input.label, 160) || `Approved source ${index + 1}`,
    type: ["directory-feed", "weblink-atlas-directory", "manual-csv", "manual-url", "referral-inbox", "inbound-export"].includes(input.type) ? input.type : "directory-feed",
    url: core.normalizeUrl(input.url),
    format: ["csv", "json", "html", "feed-json", "directory-html"].includes(input.format) ? input.format : "csv",
    tenant: compact(input.tenant, 120),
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
  const requestInterval = Number(input.minRequestIntervalMs ?? base.minRequestIntervalMs);
  return {
    enabled: input.enabled === true,
    operatorApproved: input.operatorApproved === true,
    targetIndustries: normalizeList(input.targetIndustries),
    serviceArea: compact(input.serviceArea, 160),
    exclusions: compact(input.exclusions, 2000),
    approvedSources: (Array.isArray(input.approvedSources) ? input.approvedSources : []).slice(0, 10).map(sanitizeSource),
    maxRowsPerSource: Math.max(1, Math.min(25, Number(input.maxRowsPerSource) || base.maxRowsPerSource)),
    maxPagesPerSite: Math.max(1, Math.min(5, Number(input.maxPagesPerSite) || base.maxPagesPerSite)),
    maxRetrievalSeconds: Math.max(5, Math.min(60, Number(input.maxRetrievalSeconds) || base.maxRetrievalSeconds)),
    minRequestIntervalMs: Number.isFinite(requestInterval) ? Math.max(0, Math.min(15000, requestInterval)) : base.minRequestIntervalMs,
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
      territoryApproved: input.liveActivation?.territoryApproved === true,
    },
    updatedAt: compact(input.updatedAt, 80),
  };
}

function liveRetrievalAuthorized(config) {
  const activation = config.liveActivation || {};
  const approvedUrlSources = (Array.isArray(config.approvedSources) ? config.approvedSources : [])
    .filter((source) => source && source.enabled !== false && source.url);
  return process.env.MP_LIVE_DISCOVERY_ENABLED === "1"
    && activation.enabled === true
    && activation.attestation === LIVE_ACTIVATION_PHRASE
    && activation.territoryApproved === true
    && config.operatorApproved === true
    && Boolean(config.serviceArea)
    && Array.isArray(config.targetIndustries)
    && config.targetIndustries.length > 0
    && approvedUrlSources.length > 0
    && approvedUrlSources.every((source) => source.permissionConfirmed === true && source.operatorApproved === true);
}


function scopedPilotLiveScopeValid(config) {
  const area = compact(config.serviceArea, 160).toLowerCase();
  const industries = (Array.isArray(config.targetIndustries) ? config.targetIndustries : []).map((item) => compact(item, 120).toLowerCase());
  const urlSources = (Array.isArray(config.approvedSources) ? config.approvedSources : []).filter((source) => source && source.enabled !== false && source.url);
  return /(?:^|\b)allentown(?:\b|,)/.test(area)
    && (/(?:^|\b)pa(?:\b|$)/.test(area) || /pennsylvania/.test(area))
    && industries.length === 1
    && ["handyman", "handyman services", "handyman & repair services", "handyman repair services"].includes(industries[0])
    && Number(config.maxRowsPerSource) <= 3
    && Number(config.maxPagesPerSite) <= 2
    && Number(config.minRequestIntervalMs) >= 1000
    && config.schedule?.enabled !== true
    && urlSources.length === 1
    && urlSources.every((source) => Number(source.maxRows) <= 3 && source.permissionConfirmed === true && source.operatorApproved === true);
}

function scopedPilotLiveAuthorized(config, env = process.env) {
  return privatePilotEnabled()
    && env.MP_SCOPED_LIVE_DISCOVERY_ENABLED === "1"
    && liveRetrievalAuthorized(config)
    && scopedPilotLiveScopeValid(config);
}

function liveUrlRetrievalAllowed(config, privatePilot = privatePilotEnabled()) {
  if (!liveRetrievalAuthorized(config)) return false;
  return privatePilot ? scopedPilotLiveAuthorized(config) : true;
}

function scopedPilotLiveScopeErrors(config) {
  const errors = [];
  const area = compact(config.serviceArea, 160).toLowerCase();
  const industries = (Array.isArray(config.targetIndustries) ? config.targetIndustries : []).map((item) => compact(item, 120).toLowerCase());
  const urlSources = (Array.isArray(config.approvedSources) ? config.approvedSources : []).filter((source) => source && source.enabled !== false && source.url);
  if (!(/(?:^|\b)allentown(?:\b|,)/.test(area) && (/(?:^|\b)pa(?:\b|$)/.test(area) || /pennsylvania/.test(area)))) errors.push("scoped pilot live retrieval is limited to Allentown, PA");
  if (!(industries.length === 1 && ["handyman", "handyman services", "handyman & repair services", "handyman repair services"].includes(industries[0]))) errors.push("scoped pilot live retrieval is limited to one handyman target industry");
  if (Number(config.maxRowsPerSource) > 3 || urlSources.some((source) => Number(source.maxRows) > 3)) errors.push("scoped pilot live retrieval allows at most three rows");
  if (Number(config.maxPagesPerSite) > 2) errors.push("scoped pilot live retrieval allows at most two pages per company site");
  if (Number(config.minRequestIntervalMs) < 1000) errors.push("scoped pilot live retrieval requires at least 1000ms between requests");
  if (config.schedule?.enabled === true) errors.push("scoped pilot live retrieval is operator-triggered only; schedules must stay disabled");
  if (urlSources.length !== 1) errors.push("scoped pilot live retrieval allows exactly one approved public URL source per run");
  return errors;
}

function validateProspectDiscoverySetup(config, { privatePilot = privatePilotEnabled() } = {}) {
  config = { ...defaultProspectDiscoveryConfig(), ...(config || {}), liveActivation: { ...defaultProspectDiscoveryConfig().liveActivation, ...((config || {}).liveActivation || {}) } };
  const errors = [];
  if (!config.enabled) errors.push("discovery is disabled by default");
  if (!config.operatorApproved) errors.push("explicit operator approval is required before preview or import");
  if (!config.targetIndustries.length) errors.push("choose at least one target industry");
  if (!config.serviceArea) errors.push("enter the service area in plain English");
  if (!config.approvedSources.some((source) => source.enabled)) errors.push("approve at least one source before discovery");
  config.approvedSources.filter((source) => source.enabled).forEach((source) => {
    if (!source.permissionConfirmed) errors.push(`${source.label}: source permission/robots review is not confirmed`);
    if (!source.operatorApproved) errors.push(`${source.label}: explicit operator source approval is missing`);
    if (!source.url && !source.inlineContent) errors.push(`${source.label}: provide an approved URL, or paste manual CSV/JSON content again for this one-time preview because inline text is not stored`);
    if (source.url) {
      const liveAllowed = liveUrlRetrievalAllowed(config, privatePilot);
      try { core.validateRetrievalUrl(source.url, { privatePilot, allowPublicLive: liveAllowed }); } catch (error) { errors.push(`${source.label}: ${error.message}`); }
    }
  });
  if (privatePilot && config.liveActivation.enabled) {
    if (process.env.MP_SCOPED_LIVE_DISCOVERY_ENABLED !== "1") errors.push("scoped pilot live retrieval requires the separate server MP_SCOPED_LIVE_DISCOVERY_ENABLED=1 switch");
    if (process.env.MP_LIVE_DISCOVERY_ENABLED !== "1") errors.push("scoped pilot live retrieval requires the separate server MP_LIVE_DISCOVERY_ENABLED=1 switch");
    if (config.liveActivation.attestation !== LIVE_ACTIVATION_PHRASE) errors.push("scoped pilot live retrieval requires the exact separate activation attestation");
    if (config.liveActivation.territoryApproved !== true) errors.push("scoped pilot live retrieval requires separate approval of the service area/territory");
    errors.push(...scopedPilotLiveScopeErrors(config));
  }
  if (!privatePilot && config.liveActivation.enabled && process.env.MP_LIVE_DISCOVERY_ENABLED !== "1") errors.push("future live use requires the separate server MP_LIVE_DISCOVERY_ENABLED=1 switch in addition to operator activation");
  if (!privatePilot && config.liveActivation.enabled && config.liveActivation.attestation !== LIVE_ACTIVATION_PHRASE) errors.push("future live use requires the exact separate activation attestation");
  if (!privatePilot && config.liveActivation.enabled && config.liveActivation.attestation === LIVE_ACTIVATION_PHRASE && config.liveActivation.territoryApproved !== true) errors.push("future live use requires separate approval of the service area/territory");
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

function websiteDedupeKey(value) {
  const normalized = core.normalizeUrl(value);
  if (!normalized) return normalizeDomain(value);
  try {
    const url = new URL(normalized);
    if (core.privateHostOrIp(url.hostname)) return `${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, "")}` || url.hostname.toLowerCase();
  } catch { /* fall through */ }
  return normalizeDomain(normalized);
}

function anyWebsiteKeyMatch(candidate, org) {
  const candidateKey = websiteDedupeKey(candidate.website || candidate.domain);
  const orgKeys = [org.website, org.domain].map(websiteDedupeKey).filter(Boolean);
  return Boolean(candidateKey && orgKeys.includes(candidateKey));
}

function findExistingOrganization(workspace, candidate) {
  const domain = normalizeDomain(candidate.domain || candidate.website);
  const email = normalizeEmail(candidate.email);
  const nameKey = normalizeName(candidate.name);
  return (workspace.organizations || []).find((org) => {
    if (domain && anyWebsiteKeyMatch(candidate, org)) return true;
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
        ...(Array.isArray(item.pageMissingInfo) ? { pageMissingInfo: item.pageMissingInfo.slice(0, 6).map((gap) => compact(gap, 180)).filter(Boolean) } : {}),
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
  const candidateDomain = websiteDedupeKey(clean.website || clean.domain);
  const domainMatch = candidateDomain ? (workspace.organizations || []).find((org) => anyWebsiteKeyMatch(clean, org)) : null;
  const branchAmbiguous = Boolean(domainMatch && String(domainMatch.branch || "") !== String(clean.branch || ""));
  const batchKey = clean.key || websiteDedupeKey(clean.website || clean.domain) || normalizeEmail(clean.email) || normalizeName(clean.name);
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

const SOURCE_ADAPTER_IMPLEMENTATION_VERSION = "atlas-safe-redirect-2026-12-31";

function stableSourceKey(source, config) {
  return crypto.createHash("sha256").update(JSON.stringify({
    adapterImplementation: SOURCE_ADAPTER_IMPLEMENTATION_VERSION,
    id: source.id,
    url: source.url,
    format: source.format,
    type: source.type,
    tenant: source.tenant || "",
    contentHash: source.inlineContent ? crypto.createHash("sha256").update(source.inlineContent).digest("hex") : "",
    maxRows: Math.min(source.maxRows, config.maxRowsPerSource),
    retrieveWebsites: source.retrieveWebsites && config.retrieveWebsites,
  })).digest("hex").slice(0, 24);
}

function enqueueSourceJob(source, config, now = new Date().toISOString()) {
  const payload = {
    jobKind: "prospect-source",
    source: { ...source, inlineContent: undefined },
    adapterImplementation: SOURCE_ADAPTER_IMPLEMENTATION_VERSION,
    maxRows: Math.min(source.maxRows, config.maxRowsPerSource),
    retrieveWebsites: source.retrieveWebsites && config.retrieveWebsites,
    maxPagesPerSite: config.maxPagesPerSite,
    maxRetrievalSeconds: config.maxRetrievalSeconds,
    minRequestIntervalMs: config.minRequestIntervalMs,
    targetIndustries: config.targetIndustries,
    serviceArea: config.serviceArea,
    scopedLive: scopedPilotLiveAuthorized(config),
    privatePilot: !scopedPilotLiveAuthorized(config),
  };
  return createQueueAccess().enqueue({
    type: "prospect-source-retrieval",
    capability: "prospect-evidence-retrieval",
    payload,
    priority: 30,
    maxAttempts: 2,
    fictional: !scopedPilotLiveAuthorized(config),
    reuseTerminalFailure: true,
    idempotencyKey: `prospect-source:${stableSourceKey(source, config)}:${String(now).slice(0, 10)}`,
  }, now);
}

function enqueueWebsiteJob(url, candidateKey, now = new Date().toISOString(), config = {}) {
  return createQueueAccess().enqueue({
    type: "prospect-website-evidence",
    capability: "prospect-evidence-retrieval",
    payload: { jobKind: "website-evidence", url, candidateKey, maxPagesPerSite: config.maxPagesPerSite, maxRetrievalSeconds: config.maxRetrievalSeconds, minRequestIntervalMs: config.minRequestIntervalMs, scopedLive: scopedPilotLiveAuthorized(config), privatePilot: !scopedPilotLiveAuthorized(config) },
    priority: 25,
    maxAttempts: 2,
    fictional: !scopedPilotLiveAuthorized(config),
    reuseTerminalFailure: true,
    idempotencyKey: `prospect-website:${crypto.createHash("sha256").update(`${SOURCE_ADAPTER_IMPLEMENTATION_VERSION}:${core.normalizeUrl(url)}:${compact(candidateKey, 120)}`).digest("hex").slice(0, 24)}:${String(now).slice(0, 10)}`,
  }, now);
}

function discoveryExperimentFields(candidate) {
  const evidenceText = [
    ...(Array.isArray(candidate.evidence) ? candidate.evidence.map((item) => `${item.fact || ""} ${item.implication || ""}`) : []),
    ...(Array.isArray(candidate.missingInfo) ? candidate.missingInfo : []),
  ].join(" ").toLowerCase();
  const uncertaintyBase = "Retrieved public evidence does not establish buyer intent, marketing consent, lost revenue or current conversion performance.";
  if (/same page|empty fragment|mobile rendering was not verified/.test(evidenceText)) {
    return {
      uncertainty: `${uncertaintyBase} The quote-link destination is uncertain because text-only retrieval cannot verify mobile menus, modals or anchored forms.`,
      lowEffortExperiment: "On one phone and one desktop, verify where the quote or estimate link lands; if it does not reach a usable quote form or anchored form, point it directly to that destination without changing services or pricing.",
      thirtyDayMetric: "For 30 days compare quote-form starts, completed quote forms and abandoned quote-page visits before and after the link correction.",
      decisionRule: "Keep the correction if completed quote forms rise or stay flat while abandonment falls; revert or redesign only if completion drops materially or owner feedback reports added confusion.",
    };
  }
  if (/service type|qualification question|job type/.test(evidenceText)) {
    return {
      uncertainty: `${uncertaintyBase} Missing qualification detail may be neutral or even helpful friction; only measurement can show whether it affects fit or completion.`,
      lowEffortExperiment: "Add a simple service-type selector with an Other option plus at most one plain-English qualification question to the existing form; keep the experiment passive and do not contact customers as part of the test.",
      thirtyDayMetric: "For 30 days compare form completion rate, qualified inquiry rate and incomplete submissions against the prior baseline or a simple before/after note.",
      decisionRule: "Keep the selector if completion does not fall materially and qualified inquiries become easier to identify; remove or simplify it if completion falls or owners report friction.",
    };
  }
  if (/20\+ services|many services|broad service mix|service mix|including handyman|in addition,?.{0,80}services/.test(evidenceText)) {
    return {
      uncertainty: `${uncertaintyBase} A broad public service mix does not prove visitors are confused or that handyman demand is being lost.`,
      lowEffortExperiment: "Add one plainly labeled service-type selector or service-category path to the existing quote/contact page using only services the business already publicly lists; keep the change passive and do not contact customers as part of the test.",
      thirtyDayMetric: "For 30 days compare form completion rate, selected service categories and owner notes about inquiry fit before and after the change.",
      decisionRule: "Keep the selector or paths if completion stays stable and inquiry fit becomes clearer; remove or simplify them if completion falls or the categories confuse the owner.",
    };
  }
  if (/after-hours|after hours|phone-led|evening|weekend/.test(evidenceText)) {
    return {
      uncertainty: `${uncertaintyBase} A phone-led path may still work well for the business; no evening demand or lost request is assumed.`,
      lowEffortExperiment: "Publish one clear after-hours intake expectation on the existing estimate page, such as what information to leave in the form and when the office reviews it; do not add calls, messages or automatic follow-up.",
      thirtyDayMetric: "For 30 days compare after-hours form starts, completed forms and next-business-day review time before and after the wording change.",
      decisionRule: "Keep the wording if completed after-hours requests rise without reducing total completion; simplify it if completion falls or inquiries become less qualified.",
    };
  }
  if (/repairs and remodels|separate quote paths|repair quote|remodel quote/.test(evidenceText)) {
    return {
      uncertainty: `${uncertaintyBase} A shared quote path may be intentional; the evidence does not prove customers are choosing the wrong path.`,
      lowEffortExperiment: "Add two plainly labeled paths on the existing quote page, one for repairs and one for remodels, while keeping the same simple form behind both paths.",
      thirtyDayMetric: "For 30 days compare quote-path selection, completed forms and owner notes about whether each inquiry fit the intended service category.",
      decisionRule: "Keep separate paths if completion stays stable and service fit becomes clearer; recombine them if completion drops or the distinction confuses customers.",
    };
  }
  if (/no clear customer action/.test(evidenceText)) {
    return {
      uncertainty: `${uncertaintyBase} Retrieval may have missed a button rendered by scripts or a mobile layout.`,
      lowEffortExperiment: "Add or clarify one primary customer action near the top of the main service page, using wording already supported by the business services, then review the page on phone and desktop.",
      thirtyDayMetric: "For 30 days compare customer-action clicks or form starts and completed inquiries before and after the clarification.",
      decisionRule: "Keep the clearer action if completed inquiries rise or stay stable; revise the wording if completion falls or owner feedback says it misrepresents services.",
    };
  }
  return {
    uncertainty: uncertaintyBase,
    lowEffortExperiment: "Choose one evidence-supported website clarity improvement from the retrieved observation, make the smallest passive page change, and avoid any customer-contact test.",
    thirtyDayMetric: "For 30 days compare completed inquiries or quote-form completions before and after the change, with owner notes about inquiry fit.",
    decisionRule: "Keep the change only if completion or inquiry fit improves without a material drop in total completions; otherwise revert and record the evidence limit.",
  };
}

function candidatesFromWorkerResult(result, source) {
  const retrieval = result?.retrieval;
  if (!retrieval || retrieval.transport !== "fleet-worker") return { candidates: [], errors: ["worker result did not use the expected deterministic retrieval contract"] };
  return {
    candidates: (Array.isArray(retrieval.candidates) ? retrieval.candidates : []).map((candidate) => ({
      ...candidate,
      ...discoveryExperimentFields(candidate),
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

function prospectEnrichmentInputHash(rows, now) {
  return crypto.createHash("sha256").update(JSON.stringify({
    date: String(now).slice(0, 10),
    rows: rows.map((row) => ({ key: row.key, action: row.nextActionKey, observation: row.verifiedObservation, sourceDate: row.sourceDate })),
  })).digest("hex").slice(0, 24);
}

function prospectEnrichmentPayload(rows) {
  const options = shortlistCore.enrichmentOptions(rows);
  return {
    system: "You are a constrained local evidence-selection assistant inside the operator's private Fleet. Return strict JSON only. Never invent businesses, evidence, need, lost revenue, buying intent or permission to contact. Select only supplied IDs or abstain.",
    messages: [{
      role: "user",
      content: `Choose the most actionable shortlist row only when the supplied evidence already supports that row's existing action. Do not write prose. Valid response shapes: {"selectedRowId":"...","actionId":"...","supportingEvidenceIds":["..."]} or {"abstainReasonId":"no-new-evidence"}. Other valid abstention IDs are "insufficient-confidence" and "options-already-covered". Supplied options: ${JSON.stringify(options)}`,
    }],
    maxTokens: 180,
    temperature: 0.1,
  };
}

function resolveProspectShortlist(rows, now = new Date().toISOString(), options = {}) {
  const deterministic = shortlistCore.buildProspectShortlist(rows, now);
  if (options.enqueueEnrichment === false) {
    return {
      shortlist: { ...deterministic, aiInference: { status: options.paused === true ? "paused" : "not-requested", deterministicFallback: true, externalInference: false, paidApi: false, attempted: false, executed: false, used: false } },
      enrichmentJob: null,
    };
  }
  if (!deterministic.rows.length) {
    return {
      shortlist: { ...deterministic, aiInference: { status: "empty", deterministicFallback: true, externalInference: false, paidApi: false } },
      enrichmentJob: null,
    };
  }
  const key = `prospect-shortlist:${prospectEnrichmentInputHash(deterministic.rows, now)}`;
  const queueAccess = createQueueAccess();
  const activeEnrichment = queueAccess.read().jobs.find((job) => job.type === "prospect-shortlist-enrichment" && ["queued", "leased"].includes(job.status));
  let job = activeEnrichment || null;
  let duplicate = Boolean(activeEnrichment);
  if (!job) {
    try {
      const enqueued = queueAccess.enqueue({
        type: "prospect-shortlist-enrichment",
        capability: "structured-output",
        payload: prospectEnrichmentPayload(deterministic.rows),
        priority: 20,
        maxAttempts: 2,
        fictional: privatePilotEnabled(),
        idempotencyKey: key,
      }, now);
      job = enqueued.result.job;
      duplicate = enqueued.result.duplicate === true;
    } catch (error) {
      return {
        shortlist: shortlistCore.applyProspectEnrichment(deterministic, { status: "invalid", reason: error.message }, { status: "unavailable" }),
        enrichmentJob: null,
      };
    }
  }
  const metadata = { jobId: job.id, model: job.model || "", workerStatus: job.status };
  let validation = { status: job.status, reason: `local enrichment ${job.status}; deterministic fallback used` };
  if (job.status === "succeeded") {
    validation = shortlistCore.validateProspectEnrichmentOutput(outputText(job.result), deterministic.rows);
    if (validation.status === "invalid") validation = { ...validation, reason: `rejected local model selection: ${validation.reason}` };
  } else if (job.status === "failed") {
    validation = { status: "failed", reason: `local enrichment worker failed: ${job.error || "unknown error"}` };
  }
  const shortlist = shortlistCore.applyProspectEnrichment(deterministic, validation, metadata);
  shortlist.aiInference = {
    ...shortlist.aiInference,
    attempted: true,
    executed: job.status === "succeeded",
    used: shortlist.aiInference.status === "validated",
  };
  return {
    shortlist,
    enrichmentJob: { id: job.id, status: job.status, attempts: job.attempts, duplicate },
  };
}

async function previewProspectDiscovery(workspace, input = {}, now = new Date().toISOString()) {
  const saved = workspace.prospectDiscoveryConfig && typeof workspace.prospectDiscoveryConfig === "object" ? workspace.prospectDiscoveryConfig : {};
  const config = sanitizeProspectDiscoveryConfig({ ...saved, ...(input.config || {}), approvedSources: input.config?.approvedSources || saved.approvedSources || [] });
  const errors = validateProspectDiscoverySetup(config);
  const warnings = [];
  if (workspace.paused || (input.scheduled === true && config.schedule.paused)) errors.push("discovery is paused");
  const liveActivationRequired = config.approvedSources.some((source) => source.enabled && source.url) && !liveUrlRetrievalAllowed(config);
  if (errors.length) return { ok: false, errors, warnings, config, rows: [], queuedJobs: [], shortlist: { ...shortlistCore.buildProspectShortlist([], now), aiInference: { status: "blocked", deterministicFallback: true, externalInference: false, paidApi: false } }, empty: false, offline: false, liveActivationRequired, deterministic: true, aiInference: inferenceMetadata() };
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
      if (usesIndividualWebsiteJobs && config.retrieveWebsites && merged.website && merged.websiteRetrievalStatus !== "retrieved" && privatePilotEnabled() && core.nonRetrievableDemoUrl(merged.website)) {
        merged.websiteRetrievalStatus = "skipped-demo-domain";
        merged.missingInfo = [...new Set([...(merged.missingInfo || []), "fictional .example website was not retrieved in the private pilot; use the loopback fixture sites or record manual evidence"])];
      } else if (usesIndividualWebsiteJobs && config.retrieveWebsites && merged.website && merged.websiteRetrievalStatus !== "retrieved") {
        const websiteJobResult = enqueueWebsiteJob(merged.website, merged.key, now, config);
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
  const resolvedShortlist = resolveProspectShortlist(rows, now);
  return {
    ok: true,
    errors: [],
    warnings,
    config: publicConfig(config),
    rows,
    queuedJobs,
    shortlist: resolvedShortlist.shortlist,
    enrichmentJob: resolvedShortlist.enrichmentJob,
    empty: rows.length === 0,
    offline: anyQueued,
    staleCount: rows.filter((row) => row.evidenceLimits.stale).length,
    liveActivationRequired,
    liveMode: scopedPilotLiveAuthorized(config) ? "scoped-live" : privatePilotEnabled() ? "simulated-or-manual-pilot" : liveRetrievalAuthorized(config) ? "live" : "preview-disabled",
    deterministic: true,
    aiInference: resolvedShortlist.shortlist.aiInference || inferenceMetadata(),
    runAt: now,
  };
}

function workspaceProspectRows(workspace, now = new Date().toISOString()) {
  return (workspace.organizations || []).filter((org) => !["rejected", "suppressed"].includes(org.status)).map((org) => {
    const evidence = (workspace.evidence || []).filter((item) => item.organizationId === org.id);
    const supportedOpportunity = evidence.some((item) => core.supportedOpportunityText(`${item.fact || ""} ${item.implication || ""}`));
    const conflicts = qualification.evidenceConflicts(evidence);
    const ages = evidence.map((item) => qualification.evidenceAgeDays(item.observedAt || item.retrievedAt)).filter((age) => Number.isFinite(age));
    const evidenceStale = evidence.length > 0 && Math.min(...ages, Infinity) > 90;
    const decision = qualification.decideProspectNext({
      suppressed: org.status === "suppressed",
      excluded: false,
      researchHold: Boolean(org.researchHold),
      referralPartner: org.referralPartner,
      inbound: org.inbound,
      reviewRequested: org.reviewRequested,
      supportedOpportunity,
      missingEvidence: !supportedOpportunity,
      evidenceStale,
      conflictingEvidence: conflicts.length > 0,
      hasDraft: (workspace.drafts || []).some((item) => item.organizationId === org.id && item.status !== "archived"),
      humanReviewed: Boolean(org.evidenceReviewedAt),
      score: Number(org.researchPriorityScore) || 50,
    });
    return {
      key: org.id,
      id: org.id,
      name: org.name,
      industry: org.industry,
      serviceArea: org.serviceArea,
      website: org.website,
      referralPartner: org.referralPartner,
      inbound: org.inbound,
      reviewRequested: org.reviewRequested,
      researchPriorityScore: Number(org.researchPriorityScore) || (supportedOpportunity ? 70 : 45),
      supportedOpportunity,
      evidence,
      evidenceConflicts: conflicts,
      evidenceStale,
      missingInfo: evidence.length ? evidence.flatMap((item) => String(item.gaps || "").split(";").map((gap) => compact(gap, 140)).filter(Boolean)).slice(0, 8) : ["no source evidence recorded"],
      nextStep: decision.step,
      nextActionKey: decision.nextActionKey,
      evidenceGate: decision.evidenceGate,
      buyerIntent: decision.buyerIntent,
      permissionToContact: "none-established",
      duplicate: false,
      suppressed: org.status === "suppressed",
      excluded: false,
    };
  });
}

function workspaceDailyShortlist(workspace, now = new Date().toISOString()) {
  return resolveProspectShortlist(workspaceProspectRows(workspace, now), now, { enqueueEnrichment: !workspace.paused, paused: workspace.paused === true }).shortlist;
}


function workerDiagnosticRows(queue, now) {
  const nowMs = Date.parse(now);
  return (queue.workers || []).map((worker) => {
    const seenMs = Date.parse(worker.lastSeenAt || "");
    const heartbeatAgeSeconds = Number.isFinite(seenMs) ? Math.max(0, Math.round((nowMs - seenMs) / 1000)) : null;
    const heartbeatStatus = heartbeatAgeSeconds == null ? "missing" : heartbeatAgeSeconds <= 300 ? "fresh" : heartbeatAgeSeconds <= 1800 ? "stale" : "offline";
    const completedByWorker = (queue.jobs || []).filter((job) => job.workerId === worker.workerId && job.status === "succeeded" && job.model).sort((a, b) => String(b.completedAt || "").localeCompare(String(a.completedAt || "")))[0];
    return {
      workerId: worker.workerId,
      heartbeatAgeSeconds,
      heartbeatStatus,
      capabilities: worker.capabilities || [],
      models: worker.models || [],
      modelInterface: worker.modelInterface || "unverified",
      timeoutMs: worker.timeoutMs || 120000,
      retryLimit: worker.retryLimit ?? 2,
      modelError: worker.modelError || "",
      routePolicy: worker.routePolicy || "unverified",
      registeredAt: worker.registeredAt || "",
      lastSuccessAt: worker.lastSuccessAt || "",
      lastSuccessJobId: worker.lastSuccessJobId || "",
      lastFailureAt: worker.lastFailureAt || "",
      lastFailureReason: worker.lastFailureReason || "",
      actionableFailure: worker.modelError || worker.lastFailureReason || (heartbeatStatus === "fresh" ? "" : "Start or recover the outbound-polling worker; queued jobs remain safe."),
      actualModelUsed: completedByWorker?.model || worker.lastSuccessJobId && (queue.jobs || []).find((job) => job.id === worker.lastSuccessJobId)?.model || "none completed",
      actualModelCompletedAt: completedByWorker?.completedAt || worker.lastSuccessAt || "",
    };
  });
}

function duplicateActiveKeys(jobs) {
  const counts = new Map();
  jobs.filter((job) => ["queued", "leased"].includes(job.status)).forEach((job) => counts.set(job.idempotencyKey, (counts.get(job.idempotencyKey) || 0) + 1));
  return [...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key);
}

function workerStartStopInstructions() {
  return {
    startOnceWindows: [
      "cd <repository>",
      "$env:MP_FLEET_SERVER_URL='<local-app-url>'",
      "$env:MP_MODEL_ENDPOINT='<local-ollama-generate-endpoint>'",
      "$env:MP_MODEL_NAME='qwen2.5:7b-instruct'",
      "$env:FLEET_AI_WORKER_TOKEN='<local-test-token>'",
      "node scripts\\fleet-ai-worker.cjs --once",
    ],
    persistentWindows: [
      "Start a visible PowerShell window with the same environment, then run: node scripts\\fleet-ai-worker.cjs",
      "For a persistent operator-managed window: Start-Process powershell -ArgumentList '-NoExit','-Command','cd <repository>; node scripts\\fleet-ai-worker.cjs'",
      "Do not install a hidden service as part of this fictional verification; startup does not create or send work.",
    ],
    stopWindows: [
      "Close the visible worker PowerShell window, or use Ctrl+C in that window.",
      "If started with Start-Process, identify the node process for scripts\\fleet-ai-worker.cjs before stopping it; never kill unrelated node processes.",
    ],
    restartNote: "The worker is outbound-polling only. After reboot, start it deliberately again; the app does not auto-start it.",
  };
}

function prospectDiscoveryPreflight(workspace, now = new Date().toISOString()) {
  const config = sanitizeProspectDiscoveryConfig(workspace.prospectDiscoveryConfig || {});
  const setupErrors = validateProspectDiscoverySetup(config);
  const queue = createQueueAccess().read();
  const prospectJobs = queue.jobs.filter((job) => /^prospect-/.test(job.type || ""));
  const activeProspectJobs = prospectJobs.filter((job) => ["queued", "leased"].includes(job.status));
  const recentWorkers = queue.workers.filter((worker) => {
    const seen = Date.parse(worker.lastSeenAt || "");
    return Number.isFinite(seen) && Date.parse(now) - seen <= 10 * 60 * 1000;
  });
  const retrievalWorkers = recentWorkers.filter((worker) => (worker.capabilities || []).includes("prospect-evidence-retrieval"));
  const structuredWorkers = recentWorkers.filter((worker) => (worker.capabilities || []).includes("structured-output"));
  const modelNames = [...new Set(structuredWorkers.flatMap((worker) => worker.models || []))];
  const paidOrExternalJobs = prospectJobs.filter((job) => job.paidApi === true || job.externalProvider === true);
  const liveRequired = config.approvedSources.some((source) => source.enabled && source.url) && !liveUrlRetrievalAllowed(config);
  const checks = [];
  const add = (id, status, label, detail, nextStep) => checks.push({ id, status, label, detail, nextStep });
  add("operator-setup", setupErrors.length ? "fail" : "pass", "Operator setup and approval", setupErrors.length ? setupErrors.join("; ") : `${config.targetIndustries.length} industries, territory '${config.serviceArea}', ${config.approvedSources.length} approved source(s), exclusions and explicit operator approval are configured.`, setupErrors.length ? "Complete the plain-English discovery setup before previewing." : "Preview before import; setup approval is not evidence review.");
  add("source-permissions", config.approvedSources.every((source) => !source.enabled || (!source.url && !source.inlineContent) || (source.permissionConfirmed && source.operatorApproved)) ? "pass" : "fail", "Approved-source permissions", `${config.approvedSources.filter((source) => source.enabled).length} enabled source(s); every URL/manual source must be individually permission-confirmed and operator-approved.`, "Review source permission before any future live activation.");
  add("retrieval-limits", config.maxRowsPerSource >= 1 && config.maxRowsPerSource <= 25 && config.maxPagesPerSite >= 1 && config.maxPagesPerSite <= 5 && config.maxRetrievalSeconds >= 5 && config.maxRetrievalSeconds <= 60 && config.minRequestIntervalMs >= 0 && config.minRequestIntervalMs <= 15000 ? "pass" : "fail", "Retrieval limits", `${config.maxRowsPerSource} rows/source, ${config.maxPagesPerSite} pages/site, ${config.maxRetrievalSeconds}s/site, ${config.minRequestIntervalMs}ms between requests.`, "Keep limits conservative; lower them before live use if source terms require it.");
  add("activation-boundary", !liveRequired ? "pass" : "fail", "Live activation remains separate", scopedPilotLiveAuthorized(config) ? "Scoped live retrieval is authorized only for the exact Allentown PA handyman pilot; unrelated pilot safeguards remain active." : privatePilotEnabled() ? "Private pilot is isolated; public/live collection is blocked except the separately approved scoped pilot configuration." : liveRequired ? "Live retrieval prerequisites are incomplete." : "Live activation prerequisites are complete in configuration, but this does not verify live behavior.", "Do not activate live retrieval without the separate written checklist.");
  add("durable-queue", Array.isArray(queue.jobs) && Array.isArray(queue.events) ? "pass" : "fail", "Durable local queue", `${prospectJobs.length} prospect job(s), ${activeProspectJobs.length} active, queue ${queue.paused ? "paused" : "not paused"}.`, "Use pause/resume explicitly; no hidden background scheduler is implied.");
  add("worker-health", retrievalWorkers.length ? "pass" : "warn", "Fleet worker health", retrievalWorkers.length ? `${retrievalWorkers.length} recent worker(s) can lease deterministic prospect retrieval.` : recentWorkers.length ? "Recent worker(s) exist but none advertised prospect-evidence-retrieval." : "No recent Fleet worker heartbeat; retrieval will remain honestly queued offline.", retrievalWorkers.length ? "Worker polling is healthy enough for retrieval." : "Start or recover the local worker; deterministic fallback remains safe while queued.");
  add("model-identity", structuredWorkers.length && modelNames.length ? "pass" : "warn", "Local model identity", structuredWorkers.length && modelNames.length ? `Structured-output worker advertised local model(s): ${modelNames.join(", ")}.` : "No structured-output worker/model identity is currently verified; deterministic evidence fallback is expected.", "Optional Qwen enrichment is not required for retrieval or rankings.");
  add("zero-paid-boundary", paidOrExternalJobs.length ? "fail" : "pass", "Zero-paid/external boundary", paidOrExternalJobs.length ? `${paidOrExternalJobs.length} prospect job(s) are incorrectly marked paid/external.` : "No prospect job is marked paid API or external provider.", "Keep paid and hosted inference blocked server-side.");
  add("pause-state", queue.paused || workspace.paused ? "warn" : "pass", "Pause state", queue.paused || workspace.paused ? `Pause is active (${workspace.paused ? "workspace" : "queue"}); new work should remain blocked or deterministic-only.` : "Workspace and queue are not paused.", "Pause is a safe operator control, not a failure.");
  const duplicateKeys = duplicateActiveKeys(prospectJobs);
  add("duplicate-jobs", duplicateKeys.length ? "fail" : "pass", "No duplicate active jobs", duplicateKeys.length ? `${duplicateKeys.length} duplicate active idempotency key(s) found.` : "Active prospect jobs are idempotent; repeat previews and retries do not duplicate sends or retrieval.", "Inspect the queue before retrying if duplicates ever appear.");
  const failed = checks.filter((check) => check.status === "fail");
  const warnings = checks.filter((check) => check.status === "warn");
  return {
    generatedAt: now,
    status: failed.length ? "blocked" : warnings.length ? "degraded" : "ready",
    plainEnglish: failed.length ? "Setup is not safe to preview yet. Fix the failed items first." : warnings.length ? "Setup is safe for deterministic preview, but one or more optional worker/model lanes need attention." : "Setup, source permissions, queue and worker health are ready for isolated verification.",
    fictionalMode: privatePilotEnabled(),
    liveCollectionEnabled: liveUrlRetrievalAllowed(config),
    scopedPilotLive: scopedPilotLiveAuthorized(config),
    deterministicFallbackAvailable: true,
    checks,
    diagnostics: {
      workerCount: recentWorkers.length,
      retrievalWorkerCount: retrievalWorkers.length,
      structuredWorkerCount: structuredWorkers.length,
      modelNames,
      activeProspectJobs: activeProspectJobs.length,
      prospectJobs: prospectJobs.length,
      queueCounts: {
        queued: queue.jobs.filter((job) => job.status === "queued").length,
        leased: queue.jobs.filter((job) => job.status === "leased").length,
        succeeded: queue.jobs.filter((job) => job.status === "succeeded").length,
        failed: queue.jobs.filter((job) => job.status === "failed").length,
      },
      queuePaused: queue.paused === true,
      workspacePaused: workspace.paused === true,
      externalInference: false,
      paidApi: false,
      workers: workerDiagnosticRows(queue, now),
      duplicateActiveIdempotencyKeys: duplicateKeys,
      offlineFallback: {
        available: true,
        behavior: retrievalWorkers.length ? "Worker available; deterministic retrieval still validates evidence and never invents missing facts." : "No recent retrieval worker: jobs remain queued honestly and deterministic rankings use only existing evidence.",
      },
      simulatedLocalRemote: {
        simulated: { status: "fixture-verified-only", detail: "Loopback .example fixtures prove parser, queue, retry, fallback and UI behavior only." },
        local: { status: retrievalWorkers.length ? "local-worker-heartbeat-present" : "local-worker-unverified", detail: structuredWorkers.length && modelNames.length ? `Local structured-output identity advertised: ${modelNames.join(", ")}; cold answers may take about a minute and are optional.` : "No current structured-output model identity; deterministic retrieval remains available." },
        remote: { status: "disabled-unverified", detail: "Remote Fleet status and other machines were not probed or verified in this fictional build." },
      },
      workerInstructions: workerStartStopInstructions(),
    },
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
  if (process.env.MP_DISCOVERY_IMPORTS_DISABLED === "1") setupErrors.push("discovery imports are disabled by server control; preview-only mode is active");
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
      researchPriorityScore: Number(evaluated.researchPriorityScore) || 0,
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
      workspace.contacts.push({ id: contactId, organizationId, name: "Primary contact", email: normalizeEmail(evaluated.email), phone: normalizePhone(evaluated.phone), role: "unknown", createdAt: now, source: evaluated.sourceAdapter || "approved-discovery-source", ...(evaluated.marketingConsent === true ? { marketingConsent: true, consent: { marketing: true, basis: evaluated.consentBasis || `${evaluated.sourceAdapterLabel || "approved source"} consent field`, capturedAt: evaluated.consentCapturedAt || now, wording: "Optional Smart Web Advisors marketing messages" } } : {}) });
      contactIds.push(contactId);
    }
    evaluated.evidence.slice(0, 8).forEach((item) => {
      const evidenceGaps = Array.isArray(item.pageMissingInfo) ? item.pageMissingInfo : (evaluated.missingInfo || []);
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
        gaps: [...evidenceGaps, item.retrievalStatus === "retrieved" ? "retrieved text is untrusted and minimized" : "manual/directory row was not independently retrieved"].filter(Boolean).join("; ") || "evidence limits not recorded",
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
  liveRetrievalAuthorized,
  scopedPilotLiveAuthorized,
  scopedPilotLiveScopeValid,
  liveUrlRetrievalAllowed,
  resolveProspectShortlist,
  workspaceDailyShortlist,
  prospectDiscoveryPreflight,
  inferenceMetadata,
  prospectDiscoveryScheduleStatus,
};
