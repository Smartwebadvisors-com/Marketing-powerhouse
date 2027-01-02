const crypto = require("node:crypto");
const core = require("../src/prospectSourcesCore.mjs");
const qualification = require("../src/prospectQualification.mjs");
const shortlistCore = require("../src/prospectShortlistCore.mjs");
const { outputText } = require("./aiOutputQuality");
const { createQueueAccess, findRecentModelWorker, waitForQueueJob } = require("./fleetAiQueue");
const { privatePilotEnabled } = require("./zeroAiPolicy");
const geo = require("./usGeoScope");

const LIVE_ACTIVATION_PHRASE = "I authorize live permitted source retrieval";
const SCOPED_SOURCE_REQUIREMENTS = [
  { type: "weblink-atlas-directory", url: "https://web.lehighvalleychamber.org/Handyman-Repair-Services", tenant: "LehighValleyPACOC", label: "Lehigh Valley Chamber" },
  { type: "originalyp-directory", url: "https://www.originalyp.com/results/records?classification=HANDYMAN+SERVICES&location=Allentown%2C+PA", tenant: "", label: "OriginalYP" },
  { type: "servicejan-directory", url: "https://www.servicejan.com/services/handyman/pa/allentown", tenant: "", label: "ServiceJan" },
];
const SCOPED_VISIBLE_PROSPECT_LIMIT = 3;
const SCOPED_MAX_ROWS_PER_SOURCE = 10;
const SCOPED_MAX_PAGES_PER_SITE = 5;
const SCOPED_MAX_RETRIEVAL_SECONDS = 30;
const SCOPED_MIN_REQUEST_INTERVAL_MS = 10000;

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
    minRequestIntervalMs: 10000,
    retrieveWebsites: true,
    desiredResultCount: 3,
    autoGenerateSources: null,
    sourcePermissionConfirmed: false,
    sourcesOperatorApproved: false,
    nationwideBatchIndex: 0,
    displayFilters: { showNewOnly: false, excludeReviewed: false },
    schedule: { enabled: false, intervalMinutes: 1440, paused: false, lastRunAt: "" },
    liveActivation: { enabled: false, attestation: "", territoryApproved: false },
    updatedAt: "",
  };
}

function sanitizeSource(input = {}, index = 0) {
  return {
    id: compact(input.id, 80) || `source-${index + 1}`,
    label: compact(input.label, 160) || `Approved source ${index + 1}`,
    type: ["directory-feed", "weblink-atlas-directory", "manual-csv", "manual-url", "referral-inbox", "inbound-export", "originalyp-directory", "servicejan-directory"].includes(input.type) ? input.type : "directory-feed",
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
    generated: input.generated === true,
    batchServiceArea: compact(input.batchServiceArea, 160),
    batchIndex: Number.isFinite(Number(input.batchIndex)) ? Math.max(0, Number(input.batchIndex)) : null,
  };
}

function sanitizeProspectDiscoveryConfig(input = {}) {
  const base = defaultProspectDiscoveryConfig();
  const scheduleInput = input.schedule && typeof input.schedule === "object" ? input.schedule : {};
  const requestInterval = Number(input.minRequestIntervalMs ?? base.minRequestIntervalMs);
  const liveActivationEnabled = input.liveActivation?.enabled === true;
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
    desiredResultCount: Math.max(1, Math.min(10, Number(input.desiredResultCount) || base.desiredResultCount)),
    autoGenerateSources: Object.prototype.hasOwnProperty.call(input, "autoGenerateSources") ? (input.autoGenerateSources === true ? true : input.autoGenerateSources === false ? false : null) : base.autoGenerateSources,
    sourcePermissionConfirmed: input.sourcePermissionConfirmed === true,
    sourcesOperatorApproved: input.sourcesOperatorApproved === true,
    nationwideBatchIndex: Math.max(0, Math.min(16, Number(input.nationwideBatchIndex) || 0)),
    displayFilters: {
      showNewOnly: input.displayFilters?.showNewOnly === true,
      excludeReviewed: input.displayFilters?.excludeReviewed === true,
    },
    schedule: {
      enabled: scheduleInput.enabled === true && !liveActivationEnabled,
      intervalMinutes: Math.max(60, Math.min(10080, Number(scheduleInput.intervalMinutes) || 1440)),
      paused: scheduleInput.paused === true,
      lastRunAt: compact(scheduleInput.lastRunAt, 80),
    },
    liveActivation: {
      enabled: input.liveActivation?.enabled === true,
      attestation: compact(input.liveActivation?.attestation, 240),
      territoryApproved: input.liveActivation?.territoryApproved === true,
      operatorRevokedAt: compact(input.liveActivation?.operatorRevokedAt, 80),
      approvedScopeKey: compact(input.liveActivation?.approvedScopeKey, 240),
      restoredFromPriorApprovalAt: compact(input.liveActivation?.restoredFromPriorApprovalAt, 80),
      restorationEvidence: compact(input.liveActivation?.restorationEvidence, 240),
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


function normalizeScopedSourceUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "").toLowerCase();
}

const GENERAL_LIVE_SOURCE_TYPES = ["weblink-atlas-directory", "originalyp-directory", "servicejan-directory"];

function sourceTypeHostValid(source) {
  try {
    const host = new URL(source.url).hostname.toLowerCase();
    if (source.type === "originalyp-directory") return host === "originalyp.com" || host.endsWith(".originalyp.com");
    if (source.type === "servicejan-directory") return host === "servicejan.com" || host.endsWith(".servicejan.com");
    if (source.type === "weblink-atlas-directory") return Boolean(host) && !core.privateHostOrIp(host);
  } catch {
    return false;
  }
  return false;
}

function exactPilotSourcesPresent(urlSources) {
  return urlSources.length === SCOPED_SOURCE_REQUIREMENTS.length && SCOPED_SOURCE_REQUIREMENTS.every((required) => urlSources.some((source) => source.type === required.type
    && normalizeScopedSourceUrl(source.url) === normalizeScopedSourceUrl(required.url)
    && String(source.tenant || "") === required.tenant));
}

function scopedSourceTypesValid(urlSources) {
  if (!urlSources.length) return false;
  if (exactPilotSourcesPresent(urlSources)) return true;
  return urlSources.every((source) => GENERAL_LIVE_SOURCE_TYPES.includes(source.type) && sourceTypeHostValid(source))
    && urlSources.some((source) => ["originalyp-directory", "servicejan-directory"].includes(source.type));
}

function scopedPilotLiveScopeValid(config) {
  const location = geo.parseUsLocationScope(config.serviceArea);
  const industry = geo.industryScope(config.targetIndustries);
  const urlSources = (Array.isArray(config.approvedSources) ? config.approvedSources : []).filter((source) => source && source.enabled !== false && source.url);
  return location.recognized === true
    && (industry.allIndustries || industry.terms.length > 0)
    && Number(config.maxRowsPerSource) <= SCOPED_MAX_ROWS_PER_SOURCE
    && Number(config.maxPagesPerSite) <= SCOPED_MAX_PAGES_PER_SITE
    && Number(config.maxRetrievalSeconds) <= SCOPED_MAX_RETRIEVAL_SECONDS
    && Number(config.minRequestIntervalMs) >= SCOPED_MIN_REQUEST_INTERVAL_MS
    && config.schedule?.enabled !== true
    && scopedSourceTypesValid(urlSources)
    && urlSources.every((source) => Number(source.maxRows) <= SCOPED_MAX_ROWS_PER_SOURCE && source.permissionConfirmed === true && source.operatorApproved === true);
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

function canonicalLocationKey(value) {
  const scope = geo.parseUsLocationScope(value);
  if (!scope.recognized) return `custom:${scope.normalized}`;
  if (scope.kind === "nationwide") return "nationwide";
  if (scope.kind === "zip") return `zip:${scope.zip}`;
  if (scope.kind === "statewide") return `state:${scope.stateCode}`;
  return `${scope.kind}:${(scope.city || scope.county).toLowerCase()}:${scope.stateCode}`;
}

function plusEncodeQueryValue(value) {
  return encodeURIComponent(String(value || "")).replace(/%20/g, "+");
}

function originalypSearchUrl(classification, location) {
  return `https://www.originalyp.com/results/records?classification=${plusEncodeQueryValue(classification)}&location=${plusEncodeQueryValue(location)}`;
}

function discoveryClassification(config) {
  const industry = geo.industryScope(config.targetIndustries);
  if (industry.allIndustries) return "BUSINESS";
  const label = compact((industry.terms[0]?.label || config.targetIndustries[0] || "business"), 100);
  if (/^handyman(?: services?)?$/i.test(label)) return "HANDYMAN SERVICES";
  if (/^coffee(?: shops?)?$/i.test(label)) return "COFFEE SHOPS";
  return label.toUpperCase();
}

function generatedDiscoverySources(config) {
  const scope = geo.parseUsLocationScope(config.serviceArea);
  if (!scope.recognized) return { sources: [], nationwideCoverage: null, errors: ["automatic source generation requires a recognized United States scope"] };
  const classification = discoveryClassification(config);
  const desired = Math.max(1, Math.min(10, Number(config.desiredResultCount) || 3));
  const priorApproved = (Array.isArray(config.approvedSources) ? config.approvedSources : []).find((source) => source?.url);
  const permissionConfirmed = config.sourcePermissionConfirmed === true || priorApproved?.permissionConfirmed === true;
  const operatorApproved = config.sourcesOperatorApproved === true || priorApproved?.operatorApproved === true;
  const common = {
    type: "originalyp-directory",
    format: "directory-html",
    tenant: "",
    enabled: true,
    permissionConfirmed,
    operatorApproved,
    inlineContent: "",
    retrieveWebsites: config.retrieveWebsites !== false,
    generated: true,
    notes: "Automatically generated bounded public OriginalYP batch; permission and operator approval still required.",
  };
  if (scope.nationwide) {
    const batchSize = 3;
    const states = geo.US_STATES.map(([code, name]) => ({ code, name }));
    const batchCount = Math.ceil(states.length / batchSize);
    const batchIndex = Math.max(0, Math.min(batchCount - 1, Number(config.nationwideBatchIndex) || 0));
    const batchStates = states.slice(batchIndex * batchSize, batchIndex * batchSize + batchSize);
    const perSourceRows = Math.max(1, Math.min(10, Math.ceil(desired / Math.max(1, batchStates.length))));
    const sources = batchStates.map((state, index) => ({
      ...common,
      id: `generated-originalyp-nationwide-${batchIndex}-${state.code.toLowerCase()}`,
      label: `OriginalYP ${classification.toLowerCase()} ${state.name} nationwide batch ${batchIndex + 1}/${batchCount}`,
      url: originalypSearchUrl(classification, state.name),
      maxRows: Math.min(config.maxRowsPerSource, perSourceRows),
      batchServiceArea: state.name,
      batchIndex,
    }));
    return {
      sources,
      errors: [],
      nationwideCoverage: {
        mode: "rotating-state-batches",
        batchIndex,
        batchNumber: batchIndex + 1,
        batchCount,
        nextBatchIndex: (batchIndex + 1) % batchCount,
        nextBatchNumber: ((batchIndex + 1) % batchCount) + 1,
        batchSize,
        states: batchStates,
        totalStatesIncludingDc: states.length,
        desiredResultCount: desired,
        rowsPerStateCap: Math.min(config.maxRowsPerSource, perSourceRows),
        resumable: true,
        coverageNote: `Nationwide coverage is assembled only through bounded rotating state batches. This batch covers ${batchStates.map((state) => state.name).join(", ")} (${batchStates.length} of ${states.length} states/DC), not the whole country.`,
      },
    };
  }
  const queryLocation = scope.kind === "statewide" ? scope.stateName : compact(config.serviceArea, 160).replace(/\s+statewide$/i, "");
  return {
    sources: [{
      ...common,
      id: "generated-originalyp-scope",
      label: `OriginalYP ${classification.toLowerCase()} ${scope.label || queryLocation} bounded public directory`,
      url: originalypSearchUrl(classification, queryLocation),
      maxRows: Math.min(config.maxRowsPerSource, desired),
      batchServiceArea: "",
      batchIndex: null,
    }],
    errors: [],
    nationwideCoverage: null,
  };
}

function exactAllentownPilotScope(config) {
  return canonicalLocationKey(config.serviceArea).toLowerCase() === "city-state:allentown:pa"
    && (Array.isArray(config.targetIndustries) ? config.targetIndustries : []).some((item) => /handyman/i.test(String(item || "")));
}

function manualSourceCompatibleWithGeneratedScope(config, source) {
  if (!source?.url) return Boolean(source?.inlineContent);
  if (sourceScopeMismatchErrors(config, [source]).length) return false;
  if (["originalyp-directory", "servicejan-directory"].includes(source.type)) return true;
  if (source.type === "weblink-atlas-directory") {
    return exactAllentownPilotScope(config)
      && normalizeScopedSourceUrl(source.url) === normalizeScopedSourceUrl(SCOPED_SOURCE_REQUIREMENTS[0].url)
      && String(source.tenant || "") === SCOPED_SOURCE_REQUIREMENTS[0].tenant;
  }
  return false;
}

function withGeneratedDiscoverySources(config) {
  if (config.autoGenerateSources !== true) return { config, generation: { sources: [], errors: [], nationwideCoverage: null } };
  const generation = generatedDiscoverySources(config);
  if (!generation.sources.length) return { config, generation };
  const existingSources = Array.isArray(config.approvedSources) ? config.approvedSources : [];
  const validManualUrlSources = existingSources.filter((source) => source?.url && manualSourceCompatibleWithGeneratedScope(config, source));
  const manualByUrl = new Map(validManualUrlSources.map((source) => [source.url, source]));
  const generatedSources = generation.sources.map((source) => manualByUrl.get(source.url) || source);
  const generatedUrls = new Set(generation.sources.map((source) => source.url));
  const manualSources = existingSources.filter((source) => {
    if (!source) return false;
    if (!source.url) return Boolean(source.inlineContent);
    if (generatedUrls.has(source.url)) return false;
    return validManualUrlSources.includes(source);
  });
  return {
    config: { ...config, approvedSources: [...generatedSources, ...manualSources] },
    generation,
  };
}

function configSnapshotForPersistence(config) {
  return JSON.parse(JSON.stringify({
    ...config,
    approvedSources: (Array.isArray(config.approvedSources) ? config.approvedSources : []).map((source) => ({ ...source, inlineContent: "" })),
  }));
}

function servicejanPathParts(urlText) {
  try {
    const parts = new URL(urlText || "").pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (parts[0] !== "services") return { category: "", state: "", city: "" };
    return { category: parts[1] || "", state: parts[2] || "", city: parts[3] || "" };
  } catch {
    return { category: "", state: "", city: "" };
  }
}

function categoriesCompatible(targetIndustries, sourceCategory) {
  const industry = geo.industryScope(targetIndustries);
  if (industry.allIndustries) return true;
  const sourceText = compact(sourceCategory, 160).toLowerCase().replace(/[-_+]+/g, " ");
  if (!sourceText) return true;
  return industry.terms.some((term) => sourceText.includes(term.phrase) || (term.tokens.length && term.tokens.every((token) => sourceText.includes(token))) || term.tokens.some((token) => token.length > 4 && sourceText.includes(token)));
}

function sourceScopeMismatchErrors(config, urlSources) {
  const errors = [];
  const configuredKey = canonicalLocationKey(config.serviceArea);
  const configuredScope = geo.parseUsLocationScope(config.serviceArea);
  urlSources.forEach((source) => {
    try {
      const url = new URL(source.url);
      if (source.type === "originalyp-directory") {
        const queryLocation = compact(url.searchParams.get("location") || "", 160);
        const batchLocation = configuredScope.nationwide && source.batchServiceArea ? compact(source.batchServiceArea, 160) : "";
        const expectedKey = batchLocation ? canonicalLocationKey(batchLocation) : configuredKey;
        const expectedLabel = batchLocation || config.serviceArea;
        if (queryLocation && canonicalLocationKey(queryLocation) !== expectedKey) errors.push(`${source.label}: OriginalYP location '${queryLocation}' does not match configured scope '${expectedLabel}'`);
        if (configuredScope.nationwide && !batchLocation) errors.push(`${source.label}: nationwide retrieval requires a generated bounded state/city batch source; a single nationwide OriginalYP query is not accepted`);
        const classification = compact(url.searchParams.get("classification") || "", 160);
        if (classification && !categoriesCompatible(config.targetIndustries, classification)) errors.push(`${source.label}: OriginalYP classification '${classification}' does not match the requested category/keyword scope`);
      }
      if (source.type === "servicejan-directory") {
        const parts = servicejanPathParts(source.url);
        if (configuredScope.nationwide) errors.push(`${source.label}: ServiceJan city/state paths cannot prove nationwide relevance; use generated bounded OriginalYP state batches`);
        if (configuredScope.kind === "statewide") errors.push(`${source.label}: ServiceJan city/state paths cannot prove statewide coverage; use an approved statewide-capable source such as OriginalYP`);
        if (parts.state && configuredScope.stateCode && parts.state.toLowerCase() !== configuredScope.stateCode.toLowerCase()) errors.push(`${source.label}: ServiceJan state '${parts.state}' does not match configured scope '${config.serviceArea}'`);
        if (configuredScope.kind === "city-state" && (!parts.city || geo.slugifyScopePart(parts.city) !== geo.slugifyScopePart(configuredScope.city))) errors.push(`${source.label}: ServiceJan city '${parts.city || "missing"}' does not match configured scope '${config.serviceArea}'`);
        if (["zip", "county-state"].includes(configuredScope.kind)) errors.push(`${source.label}: ServiceJan city/state paths cannot prove ZIP or county relevance; use an approved ZIP/county-capable source such as OriginalYP`);
        if (parts.category && !categoriesCompatible(config.targetIndustries, parts.category.replace(/-/g, " "))) errors.push(`${source.label}: ServiceJan category '${parts.category}' does not match the requested category/keyword scope`);
      }
    } catch { /* URL validation reports the parse problem separately */ }
  });
  return errors;
}

function scopedPilotLiveScopeErrors(config) {
  const errors = [];
  const location = geo.parseUsLocationScope(config.serviceArea);
  const industry = geo.industryScope(config.targetIndustries);
  const urlSources = (Array.isArray(config.approvedSources) ? config.approvedSources : []).filter((source) => source && source.enabled !== false && source.url);
  if (!location.recognized) errors.push("live retrieval requires a recognized United States scope: city/state, county/state, ZIP, statewide state, or nationwide");
  if (!(industry.allIndustries || industry.terms.length)) errors.push("live retrieval requires at least one target category/keyword or All Industries");
  if (Number(config.maxRowsPerSource) > SCOPED_MAX_ROWS_PER_SOURCE || urlSources.some((source) => Number(source.maxRows) > SCOPED_MAX_ROWS_PER_SOURCE)) errors.push("live retrieval allows at most ten rows per approved source");
  if (Number(config.maxPagesPerSite) > SCOPED_MAX_PAGES_PER_SITE) errors.push("live retrieval allows at most five pages per company site");
  if (Number(config.maxRetrievalSeconds) > SCOPED_MAX_RETRIEVAL_SECONDS) errors.push("live retrieval allows at most thirty seconds per company site");
  if (Number(config.minRequestIntervalMs) < SCOPED_MIN_REQUEST_INTERVAL_MS) errors.push("live retrieval requires at least 10000ms between requests");
  if (config.schedule?.enabled === true) errors.push("live retrieval is operator-triggered only; schedules must stay disabled");
  if (!scopedSourceTypesValid(urlSources)) errors.push("live retrieval requires approved public OriginalYP or ServiceJan sources; Weblink/Atlas chamber sources may supplement a local scope but coverage is not nationwide or exhaustive");
  else errors.push(...sourceScopeMismatchErrors(config, urlSources));
  return errors;
}

function discoveryScopeKey(config) {
  return `${(Array.isArray(config.targetIndustries) ? config.targetIndustries : []).join(", ").toLowerCase()}|${String(config.serviceArea || "").toLowerCase()}`;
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
  if (config.liveActivation.enabled && config.liveActivation.approvedScopeKey && config.liveActivation.approvedScopeKey !== discoveryScopeKey(config)) errors.push("live activation applies only to the exact industry/location scope for which it was approved; reapprove the visible activation controls after changing scope");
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
  const industryText = [candidate.industry, candidate.name, candidate.fact, ...(Array.isArray(candidate.evidence) ? candidate.evidence.map((item) => `${item.fact || ""} ${item.kind || ""}`) : [])].filter(Boolean).join(" ");
  const industryResult = geo.industryMatches(config.targetIndustries, industryText);
  const scope = geo.parseUsLocationScope(config.serviceArea);
  const primaryLocationText = compact(candidate.serviceArea, 300);
  const supportingLocationText = [candidate.serviceArea, candidate.fact, ...(Array.isArray(candidate.evidence) ? candidate.evidence.map((item) => item.fact || "") : [])].filter(Boolean).join(" ");
  let locationResult = geo.locationMatchesScope(primaryLocationText, scope);
  if (!locationResult.match && !["zip", "county-state"].includes(scope.kind)) locationResult = geo.locationMatchesScope(supportingLocationText, scope);
  if (!locationResult.match && ["zip", "county-state"].includes(scope.kind) && candidate.locationPrecision === "source-query" && compact(candidate.sourceQueryLocation, 160).toLowerCase() === compact(config.serviceArea, 160).toLowerCase()) {
    locationResult = { match: true, precision: "source-query", reason: `the approved source was queried for ${scope.label}, but the row itself does not prove the exact ${scope.kind === "zip" ? "ZIP" : "county"}` };
  }
  const industryInfo = geo.industryScope(config.targetIndustries);
  return {
    industry: industryResult.match,
    geography: locationResult.match,
    industryReason: industryResult.reason,
    geographyReason: locationResult.reason,
    industryLabel: industryResult.matched || industryInfo.label || config.targetIndustries[0] || "target category",
    allIndustries: industryInfo.allIndustries,
    locationLabel: scope.label || config.serviceArea,
    locationPrecision: locationResult.precision,
  };
}

function evidenceConflicts(evidence) {
  return qualification.evidenceConflicts(evidence).map((item) => `conflicting ${item.kind} evidence`);
}

function sourceTypeIsInbound(candidate) {
  return ["inbound-export", "inbound-request"].includes(compact(candidate.sourceType || candidate.sourceAdapterType || candidate.kind || "", 80));
}


function businessDedupeKey(candidate = {}) {
  const domain = websiteDedupeKey(candidate.website || candidate.domain || "");
  if (domain) return `domain:${domain}`;
  const name = String(candidate.name || "").toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(llc|incorporated|inc|corporation|corp|company|co|ltd)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return name ? `name:${name.replace(/\s+/g, "-")}` : "";
}

function canonicalNameKey(candidate = {}) {
  const key = businessDedupeKey(candidate);
  return key.startsWith("name:") ? key.slice(5) : normalizeName(candidate.name).replace(/\s+/g, "-");
}


function normalizeLocationText(value) {
  return String(value || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function identityLocationEvidence(candidate = {}) {
  const explicitAddress = compact(candidate.streetAddress || candidate.address || "", 180);
  const area = compact(candidate.serviceArea || candidate.location || "", 180);
  let city = compact(candidate.city || "", 80);
  let state = compact(candidate.state || candidate.region || "", 40).toLowerCase();
  let postal = compact(candidate.postalCode || candidate.zip || "", 20);
  if (!city && area) {
    const parts = area.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length >= 2) city = parts[0].replace(/\s+\d{5}(?:-\d{4})?$/, "");
  }
  if (!state && area) {
    const stateMatch = area.match(/,\s*([a-z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/i) || area.match(/\b([a-z]{2})\s+\d{5}(?:-\d{4})?\s*$/i);
    if (stateMatch) state = stateMatch[1].toLowerCase();
  }
  if (!postal && area) {
    const zipMatch = area.match(/\b(\d{5}(?:-\d{4})?)\b/);
    if (zipMatch) postal = zipMatch[1];
  }
  const normalizedCity = normalizeLocationText(city);
  const normalizedState = normalizeLocationText(state);
  const normalizedAddress = normalizeLocationText(explicitAddress);
  let localityKey = "";
  if (normalizedAddress) localityKey = `address:${normalizedAddress}${normalizedCity ? `|${normalizedCity}` : ""}${normalizedState ? `|${normalizedState}` : ""}`;
  else if (normalizedCity && postal) localityKey = `city-zip:${normalizedCity}|${postal}`;
  else if (normalizedCity && normalizedState) localityKey = `city-state:${normalizedCity}|${normalizedState}`;
  else if (postal) localityKey = `zip:${postal}`;
  return { city: normalizedCity, state: normalizedState, postal, address: normalizedAddress, localityKey };
}

function locationEvidenceCompatible(left = {}, right = {}) {
  const leftLocation = left.locationEvidence || {};
  const rightLocation = right.locationEvidence || {};
  if (!leftLocation.localityKey || !rightLocation.localityKey) return true;
  if (leftLocation.state && rightLocation.state && leftLocation.state !== rightLocation.state) return false;
  if (leftLocation.city && rightLocation.city && leftLocation.city !== rightLocation.city) return false;
  if (leftLocation.postal && rightLocation.postal && leftLocation.postal !== rightLocation.postal) return false;
  if (leftLocation.address && rightLocation.address && leftLocation.address !== rightLocation.address) return false;
  return true;
}

function branchQualifiedNameKey(nameKey = "") {
  return /(?:^|-)(?:north|south|east|west|downtown|uptown|midtown|branch|location|plaza|center|centre|village|vlg|suite|ste|little|park|heights|station|crossing)(?:-|$)|(?:^|-)\d+(?:-|$)/i.test(String(nameKey || ""));
}

function businessIdentity(candidate = {}) {
  const domain = websiteDedupeKey(candidate.website || candidate.domain || "");
  const email = normalizeEmail(candidate.email || "");
  const phone = normalizePhone(candidate.phone || "");
  const key = businessDedupeKey(candidate) || (email ? `email:${email}` : "") || (phone ? `phone:${phone}` : "");
  const aliases = [...new Set([candidate.name, ...(Array.isArray(candidate.alternateNames) ? candidate.alternateNames : [])].map((item) => canonicalNameKey({ name: item })).filter(Boolean))];
  return {
    key,
    basis: domain ? "website-domain" : key.startsWith("name:") ? "normalized-name" : email ? "email" : phone ? "phone" : "unstable",
    domain,
    email,
    phone,
    nameKey: canonicalNameKey(candidate),
    aliases,
    locationEvidence: identityLocationEvidence(candidate),
  };
}

function identitiesOverlap(left, right) {
  if (!left?.key || !right?.key) return false;
  const compatibleLocation = locationEvidenceCompatible(left, right);
  if (!compatibleLocation) return false;
  if (left.domain && right.domain && left.domain === right.domain) return true;
  if (left.email && right.email && left.email === right.email) return true;
  if (left.phone && right.phone && left.phone === right.phone) return true;
  const leftNames = new Set([left.nameKey, ...(left.aliases || [])].filter(Boolean));
  const rightNames = new Set([right.nameKey, ...(right.aliases || [])].filter(Boolean));
  for (const name of leftNames) {
    if (rightNames.has(name)) return true;
    for (const other of rightNames) {
      if (name.length >= 8 && other.length >= 8 && (name.includes(other) || other.includes(name))) {
        if (branchQualifiedNameKey(name) || branchQualifiedNameKey(other)) continue;
        return true;
      }
    }
  }
  return false;
}

function historyRowsForRun(run) {
  const merged = new Map();
  const addRow = (row, displayedDefault) => {
    if (!row || typeof row !== "object") return;
    const identity = row.identity?.key ? row.identity : businessIdentity(row);
    const key = identity.key || row.key;
    if (!key) return;
    const normalized = { ...row, identity, displayed: row.displayed === true ? true : row.displayed === false ? false : row.displayed === null ? null : displayedDefault === true };
    const existing = merged.get(key);
    if (!existing || (!existing.displayed && normalized.displayed) || (normalized.evidence || []).length > (existing.evidence || []).length) merged.set(key, normalized);
  };
  (Array.isArray(run?.allRows) ? run.allRows : []).forEach((row) => addRow(row, false));
  (Array.isArray(run?.rows) ? run.rows : []).forEach((row) => addRow(row, true));
  return [...merged.values()];
}

function previousPreviewMatch(workspace, candidate) {
  const identity = businessIdentity(candidate);
  if (!identity.key) return null;
  const runs = Array.isArray(workspace.prospectDiscoveryPreviewRuns) ? workspace.prospectDiscoveryPreviewRuns : [];
  for (const run of runs) {
    const row = historyRowsForRun(run).find((item) => identitiesOverlap(identity, item.identity || businessIdentity(item)));
    if (row) {
      return {
        runId: run.id,
        at: run.at,
        score: row.researchPriorityScore,
        visibility: row.displayed === false ? "below-cutoff" : row.displayed === null ? "filtered-out" : "displayed",
        stableKey: row.identity?.key || identity.key,
        archived: run.archivedAt ? true : false,
        trashed: run.trashedAt ? true : false,
      };
    }
  }
  return null;
}

function evidenceHasCustomerAction(evidence) {
  return evidence.some((item) => /\b(call|contact|request|quote|estimate|booking|consultation|form|button|customer action|next step|intake)\b/i.test(`${item.fact || ""} ${item.implication || ""}`));
}

function explainableProspectScore(candidate, match, evidence, observedOpportunity, stale, conflicts) {
  const text = `${candidate.name || ""} ${candidate.fact || ""} ${evidence.map((item) => `${item.fact || ""} ${item.kind || ""}`).join(" ")}`.toLowerCase();
  const industryLabel = compact(match.industryLabel || "target category", 120);
  const industryPhrase = industryLabel.toLowerCase();
  const industryTokens = industryPhrase.split(/[^a-z0-9]+/).filter((token) => token.length > 2 && !["services", "service", "business", "businesses", "and", "the"].includes(token));
  const broadServiceMix = !match.allIndustries && /20\+ services|broad (?:public )?service mix|across handyman services,|plumbing, electrical|generator, electrical|hvac, and handyman|alongside a broad range/.test(text);
  const targetInName = !match.allIndustries && industryTokens.length && industryTokens.every((token) => String(candidate.name || "").toLowerCase().includes(token));
  const targetInCategory = !match.allIndustries && (text.includes(`directory category summary: ${industryPhrase}`) || text.includes(`provides ${industryPhrase}`) || new RegExp(`\\b${industryPhrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text));
  const explicitSpecialist = match.industry && !match.allIndustries && !broadServiceMix && (targetInName || targetInCategory);
  const servicePoints = !match.industry ? 0 : match.allIndustries ? 20 : broadServiceMix ? 15 : explicitSpecialist ? 30 : 20;
  const geographyPoints = match.geography ? 20 : 0;
  const detailPoints = evidence.length ? 10 : 0;
  const datedPoints = evidence.some((item) => Number.isFinite(Date.parse(item.observedAt || ""))) ? 5 : 0;
  const corroboratedPoints = Number(candidate.sourceCount || 1) > 1 ? 8 : 0;
  const websitePoints = candidate.websiteRetrievalStatus === "retrieved" || evidence.some((item) => item.retrievalStatus === "retrieved" && /website|customer action|page/i.test(item.kind || item.fact || "")) ? 7 : 0;
  const visibilityPoints = evidence.some((item) => /review|social|local-search|visibility/i.test(item.kind || "")) ? 5 : 0;
  const supportedPoints = observedOpportunity ? 15 : 0;
  const measurablePathPoints = !observedOpportunity && evidenceHasCustomerAction(evidence) ? 5 : 0;
  const serviceExplanation = match.allIndustries && servicePoints
    ? "+20 fit: all-industry scope matches, but no category-specific service fit is claimed"
    : servicePoints === 30
      ? `+30 fit: ${industryLabel} is explicitly presented as the primary specialist service`
      : servicePoints === 20
        ? `+20 fit: ${industryLabel} category/keyword evidence matches, but specialist focus is not explicit`
        : servicePoints === 15
          ? `+15 fit: ${industryLabel} appears inside a broader multi-service mix`
          : "+0 fit: target category/keyword evidence does not match";
  const locationLabel = compact(match.locationLabel || "the configured service area", 120);
  const locationPrecision = match.locationPrecision === "source-query" ? " at source-query precision; exact row geography remains unproven" : match.locationPrecision && match.locationPrecision.endsWith("unproven") ? " with exact geography unproven" : "";
  const breakdown = [
    { dimension: "fit", points: servicePoints, max: 30, explanation: serviceExplanation },
    { dimension: "fit", points: geographyPoints, max: 20, explanation: geographyPoints ? `+20 fit: ${locationLabel} service area is demonstrated${locationPrecision}` : `+0 fit: service area evidence does not match ${locationLabel}` },
    { dimension: "fit", points: detailPoints, max: 10, explanation: detailPoints ? "+10 fit: dated public source evidence describes the business or service mix" : "+0 fit: no usable public service detail was retrieved" },
    { dimension: "evidence", points: datedPoints, max: 5, explanation: datedPoints ? "+5 evidence: source evidence is dated" : "+0 evidence: no dated source evidence" },
    { dimension: "evidence", points: corroboratedPoints, max: 8, explanation: corroboratedPoints ? "+8 evidence: independent sources corroborate the same business" : "+0 evidence: no independent-source corroboration yet" },
    { dimension: "evidence", points: websitePoints, max: 7, explanation: websitePoints ? "+7 evidence: public business website evidence was retrieved" : "+0 evidence: public business website evidence is unknown or unavailable" },
    { dimension: "evidence", points: visibilityPoints, max: 5, explanation: visibilityPoints ? "+5 evidence: review, social or local-search visibility evidence was retrieved" : "+0 evidence: review/social/local-search visibility is unknown" },
    { dimension: "opportunity", points: supportedPoints, max: 15, explanation: supportedPoints ? "+15 opportunity: a dated observed customer-path obstacle is present" : "+0 opportunity: no supported customer-path obstacle observed" },
    { dimension: "opportunity", points: measurablePathPoints, max: 5, explanation: measurablePathPoints ? "+5 opportunity-readiness: customer-path evidence exists for measurement, without implying a deficiency" : "+0 opportunity-readiness: no measurable customer-path evidence" },
    { dimension: "intent", points: 0, max: 0, explanation: "+0 intent: buyer intent is unknown and is never inferred from a listing, score or contact route" },
  ];
  let total = breakdown.reduce((sum, item) => sum + item.points, 0);
  if (stale) total -= 15;
  if (conflicts.length) total -= 15;
  const penaltyReasons = [stale ? "-15 evidence confidence: evidence is stale and must be refreshed" : "", conflicts.length ? "-15 evidence confidence: conflicting evidence reduces confidence" : ""].filter(Boolean);
  return {
    score: Math.max(0, Math.min(100, total)),
    fitScore: servicePoints + geographyPoints + detailPoints,
    evidenceConfidenceScore: datedPoints + corroboratedPoints + websitePoints + visibilityPoints,
    opportunityScore: supportedPoints + measurablePathPoints,
    buyerIntentScore: 0,
    scoreBreakdown: breakdown,
    rankingReasons: [...breakdown.map((item) => item.explanation), ...penaltyReasons],
  };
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
  const scoring = explainableProspectScore(clean, match, evidence, observedOpportunity, stale, conflicts);
  const score = scoring.score;
  const reasons = scoring.rankingReasons;
  const existing = findExistingOrganization(workspace, clean);
  const candidateDomain = websiteDedupeKey(clean.website || clean.domain);
  const domainMatch = candidateDomain ? (workspace.organizations || []).find((org) => anyWebsiteKeyMatch(clean, org)) : null;
  const branchAmbiguous = Boolean(domainMatch && String(domainMatch.branch || "") !== String(clean.branch || ""));
  const batchLocation = identityLocationEvidence(clean).localityKey || "location-unknown";
  const batchKey = `${businessDedupeKey(clean) || clean.key || normalizeEmail(clean.email) || normalizeName(clean.name)}|${batchLocation}`;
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
  const identity = businessIdentity(clean);
  const previousPreview = previousPreviewMatch(workspace, clean);
  const humanReviewed = Boolean(existing?.evidenceReviewedAt || domainMatch?.evidenceReviewedAt);
  const historyStatus = humanReviewed ? "human-reviewed" : previousPreview ? "seen" : "new";
  const eligibleForReview = errors.length === 0 && evidence.length > 0 && !suppressed && !excluded;
  return {
    ...clean,
    evidence,
    missingInfo,
    conflicts,
    supportedOpportunity: observedOpportunity,
    evidenceStrength: observedOpportunity && !stale && !conflicts.length ? "supported" : evidence.length ? "limited" : "missing",
    researchPriorityScore: score,
    fitScore: scoring.fitScore,
    evidenceConfidenceScore: scoring.evidenceConfidenceScore,
    opportunityScore: scoring.opportunityScore,
    buyerIntentScore: scoring.buyerIntentScore,
    scoreBreakdown: scoring.scoreBreakdown,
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
    identity,
    eligibleForReview,
    historyStatus,
    humanReviewed,
    seenInPreviousPreview: Boolean(previousPreview),
    previousPreview,
    previousBelowCutoff: previousPreview?.visibility === "below-cutoff",
    resultFreshness: humanReviewed ? "human-reviewed" : previousPreview ? "repeated" : "new",
    evidenceLimits: {
      stale,
      conflicts,
      missingInfo,
      retrievalStatus: candidate.retrievalStatus || "unknown",
      websiteRetrievalStatus: candidate.websiteRetrievalStatus || "not-requested",
    },
  };
}

const SOURCE_ADAPTER_IMPLEMENTATION_VERSION = "multi-source-quality-2026-12-31";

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

function sourceJobIdempotencyKey(source, config, now = new Date().toISOString()) {
  return `prospect-source:${stableSourceKey(source, config)}:${String(now).slice(0, 10)}`;
}

function websiteJobIdempotencyKey(url, candidateKey, now = new Date().toISOString()) {
  return `prospect-website:${crypto.createHash("sha256").update(`${SOURCE_ADAPTER_IMPLEMENTATION_VERSION}:${core.normalizeUrl(url)}:${compact(candidateKey, 120)}`).digest("hex").slice(0, 24)}:${String(now).slice(0, 10)}`;
}

function findExistingJobByIdempotency(key) {
  const jobs = createQueueAccess().read().jobs || [];
  const matching = jobs.filter((job) => job.idempotencyKey === key || String(job.idempotencyKey || "").startsWith(`${key}:retry:`));
  return matching.find((job) => ["queued", "leased"].includes(job.status))
    || matching.find((job) => job.status === "succeeded")
    || matching.find((job) => ["failed", "cancelled"].includes(job.status))
    || null;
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
    serviceArea: source.batchServiceArea || config.serviceArea,
    requestServiceArea: config.serviceArea,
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
    idempotencyKey: sourceJobIdempotencyKey(source, config, now),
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
    idempotencyKey: websiteJobIdempotencyKey(url, candidateKey, now),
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
  if (/public business website not supplied|missing website|website evidence unavailable/.test(evidenceText)) {
    return {
      uncertainty: `${uncertaintyBase} The permitted sources did not supply a public business website; this does not prove the business lacks one or that any customer path is weak.`,
      lowEffortExperiment: "First verify the business's existing public website or profile through later owner-approved review. If a quote or contact page is confirmed, test one plainly labeled service-type selector using only services already publicly listed; keep the test passive and do not contact customers.",
      thirtyDayMetric: "For 30 days compare form completion rate, selected service categories and owner notes about inquiry fit before and after the verified page change; if no website is confirmed, record website evidence as unknown rather than measuring a presumed defect.",
      decisionRule: "Proceed only when the existing page is verified. Keep the selector if completion stays stable and inquiry fit becomes clearer; remove or simplify it if completion falls or the categories confuse the owner.",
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
    coverage: retrieval.coverage && typeof retrieval.coverage === "object" ? retrieval.coverage : null,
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

function requiredFleetModel() {
  return String(process.env.MP_FLEET_REQUIRED_MODEL || "").trim();
}

function fleetInferenceWaitMs() {
  return Math.max(30000, Math.min(300000, Number(process.env.MP_FLEET_INFERENCE_WAIT_MS) || 180000));
}

function prospectEnrichmentInputHash(rows, now) {
  return crypto.createHash("sha256").update(JSON.stringify({
    date: String(now).slice(0, 10),
    requiredModel: requiredFleetModel(),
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
    requiredModel: requiredFleetModel(),
  };
}

function exactModelWorkerOfflineShortlist(deterministic, model) {
  return {
    shortlist: {
      ...deterministic,
      aiInference: {
        status: "worker-offline",
        reason: `exact local model worker for ${model} is not heartbeating; deterministic fallback used and no replacement job was queued`,
        deterministicFallback: true,
        externalInference: false,
        paidApi: false,
        attempted: false,
        executed: false,
        used: false,
      },
    },
    enrichmentJob: null,
  };
}

function failStaleUnavailableEnrichmentJobs(queueAccess, model, now = new Date().toISOString()) {
  const nowMs = Date.parse(now);
  const staleBeforeMs = nowMs - 10 * 60 * 1000;
  const current = queueAccess.read();
  const exactWorkerAvailable = Boolean(findRecentModelWorker(current, model, ["structured-output"], 10 * 60 * 1000, nowMs));
  const staleIds = current.jobs
    .filter((job) => job.type === "prospect-shortlist-enrichment" && ["queued", "leased"].includes(job.status) && job.requiredModel === model)
    .filter((job) => !exactWorkerAvailable && Number.isFinite(Date.parse(job.createdAt || "")) && Date.parse(job.createdAt) <= staleBeforeMs)
    .map((job) => job.id);
  if (!staleIds.length) return [];
  queueAccess.mutate((store) => {
    store.jobs.forEach((job) => {
      if (!staleIds.includes(job.id) || !["queued", "leased"].includes(job.status)) return;
      job.status = "failed";
      job.completedAt = now;
      job.updatedAt = now;
      job.leaseToken = "";
      job.leaseExpiresAt = "";
      job.workerId = "";
      job.error = `exact local model worker unavailable for more than 10 minutes before completion; deterministic fallback used`;
      store.events.push({ id: `evt_${crypto.randomBytes(6).toString("hex")}`, type: "job-failed", at: now, jobId: job.id, error: job.error });
    });
    store.events = store.events.slice(-300);
  });
  return staleIds;
}

function resolutionFromEnrichmentJob(deterministic, job, duplicate = false) {
  const latencyMs = Number.isFinite(Date.parse(job.completedAt || "")) && Number.isFinite(Date.parse(job.createdAt || "")) ? Math.max(0, Date.parse(job.completedAt) - Date.parse(job.createdAt)) : null;
  const metadata = { jobId: job.id, model: job.model || "", requestedModel: job.result?.requestedModel || job.model || "", fallbackUsed: job.result?.fallbackUsed === true, latencyMs, workerStatus: job.status };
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
    enrichmentJob: { id: job.id, status: job.status, attempts: job.attempts, duplicate, model: job.model || "", requestedModel: job.result?.requestedModel || job.model || "", fallbackUsed: job.result?.fallbackUsed === true, latencyMs },
  };
}

function reconcileSavedPreviewRunEnrichment(run, queueStore = createQueueAccess().read(), now = new Date().toISOString()) {
  const sourceRows = Array.isArray(run?.rows) ? run.rows : [];
  if (!sourceRows.length) return null;
  const deterministic = shortlistCore.buildProspectShortlist(sourceRows, run.at || now);
  if (!deterministic.rows.length) return null;
  const key = `prospect-shortlist:${prospectEnrichmentInputHash(deterministic.rows, run.at || now)}`;
  const matching = matchingEnrichmentJobs(queueStore, key);
  const job = matching.find((item) => ["queued", "leased"].includes(item.status))
    || matching.find((item) => item.status === "succeeded")
    || matching.sort((a, b) => (Date.parse(b.completedAt || b.createdAt || "") || 0) - (Date.parse(a.completedAt || a.createdAt || "") || 0))[0];
  if (!job) {
    const model = requiredFleetModel();
    const workerAvailable = model ? findRecentModelWorker(queueStore, model, ["structured-output"], 90000, Date.parse(now)) : null;
    return model && !workerAvailable ? exactModelWorkerOfflineShortlist(deterministic, model) : null;
  }
  return resolutionFromEnrichmentJob(deterministic, job, true);
}

function matchingEnrichmentJobs(queueStore, key) {
  return (queueStore.jobs || []).filter((item) => item.type === "prospect-shortlist-enrichment" && (item.idempotencyKey === key || item.idempotencyKey.startsWith(`${key}:retry:`)));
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
  const requiredModel = requiredFleetModel();
  if (requiredModel) failStaleUnavailableEnrichmentJobs(queueAccess, requiredModel, now);
  const queueBefore = queueAccess.read();
  const matchingJobs = matchingEnrichmentJobs(queueBefore, key);
  let job = matchingJobs.find((item) => ["queued", "leased"].includes(item.status)) || matchingJobs.find((item) => item.status === "succeeded") || null;
  let duplicate = Boolean(job);
  const exactWorker = requiredModel ? findRecentModelWorker(queueBefore, requiredModel, ["structured-output"], 90000, Date.parse(now)) : null;
  if (!job && requiredModel && !exactWorker) return exactModelWorkerOfflineShortlist(deterministic, requiredModel);
  if (!job) {
    try {
      const enqueued = queueAccess.enqueue({
        type: "prospect-shortlist-enrichment",
        capability: "structured-output",
        payload: prospectEnrichmentPayload(deterministic.rows),
        requiredModel,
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
  return resolutionFromEnrichmentJob(deterministic, job, duplicate);
}


function uniqueEvidenceItems(items) {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter((item) => {
    const key = `${String(item.fact || "").toLowerCase().replace(/\s+/g, " ").trim()}|${item.sourceUrl || ""}`;
    if (!item.fact || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 8);
}

function applyCorroborationBonus(row, sourceCount) {
  if (sourceCount < 2) return row;
  const corroboration = (row.scoreBreakdown || []).find((item) => /independent-source corroboration/.test(item.explanation));
  if (!corroboration || corroboration.points === 8) return row;
  corroboration.points = 8;
  corroboration.explanation = "+8 evidence: independent sources corroborate the same business";
  const next = { ...row };
  next.scoreBreakdown = (row.scoreBreakdown || []).map((item) => ({ ...item }));
  const target = next.scoreBreakdown.find((item) => /independent-source corroboration/.test(item.explanation) || item.explanation === corroboration.explanation);
  if (target) {
    target.points = 8;
    target.explanation = "+8 evidence: independent sources corroborate the same business";
  }
  next.evidenceConfidenceScore = Math.min(25, (row.evidenceConfidenceScore || 0) + 8);
  next.researchPriorityScore = Math.min(100, (row.researchPriorityScore || 0) + 8);
  next.rankingReasons = (row.rankingReasons || []).map((reason) => /no independent-source corroboration/.test(reason) ? "+8 evidence: independent sources corroborate the same business" : reason);
  return next;
}

function dedupeEvaluatedPreviewRows(rows) {
  const merged = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const baseKey = businessDedupeKey(row) || row.key;
    const locality = identityLocationEvidence(row).localityKey || "location-unknown";
    let key = baseKey ? `${baseKey}|${locality}` : "";
    if (!key) continue;
    const rowIdentity = row.identity || businessIdentity(row);
    for (const [existingKey, existingRow] of merged.entries()) {
      if (existingKey !== key && identitiesOverlap(rowIdentity, existingRow.identity || businessIdentity(existingRow))) {
        key = existingKey;
        break;
      }
    }
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...row, sourceCount: 1, sourceAdapters: [row.sourceAdapter].filter(Boolean), sourceLabels: [row.sourceAdapterLabel].filter(Boolean), sourceUrls: [row.sourceUrl].filter(Boolean) });
      continue;
    }
    const preferIncoming = (row.researchPriorityScore || 0) > (existing.researchPriorityScore || 0)
      || ((row.researchPriorityScore || 0) === (existing.researchPriorityScore || 0) && (row.evidence || []).length > (existing.evidence || []).length);
    const base = preferIncoming ? row : existing;
    const other = preferIncoming ? existing : row;
    const sourceAdapters = [...new Set([...(base.sourceAdapters || [base.sourceAdapter]), ...(other.sourceAdapters || [other.sourceAdapter])].filter(Boolean))];
    const combinedIdentity = {
      ...(base.identity || businessIdentity(base)),
      aliases: [...new Set([...(base.identity?.aliases || []), ...(other.identity?.aliases || []), base.name, other.name].map((item) => canonicalNameKey({ name: item })).filter(Boolean))],
    };
    const combined = {
      ...base,
      identity: combinedIdentity,
      evidence: uniqueEvidenceItems([...(base.evidence || []), ...(other.evidence || [])]),
      missingInfo: [...new Set([...(base.missingInfo || []), ...(other.missingInfo || [])])].slice(0, 8),
      sourceAdapters,
      sourceLabels: [...new Set([...(base.sourceLabels || [base.sourceAdapterLabel]), ...(other.sourceLabels || [other.sourceAdapterLabel])].filter(Boolean))],
      sourceUrls: [...new Set([...(base.sourceUrls || [base.sourceUrl]), ...(other.sourceUrls || [other.sourceUrl])].filter(Boolean))],
      sourceCount: sourceAdapters.length,
      crossSourceDedupe: `Merged duplicate directory rows for the same business from ${sourceAdapters.length} sources; evidence was combined and the business is counted once.`,
      duplicate: false,
      duplicateOf: "",
      duplicateReason: "",
    };
    merged.set(key, applyCorroborationBonus(combined, sourceAdapters.length));
  }
  return [...merged.values()].sort((a, b) => (b.researchPriorityScore || 0) - (a.researchPriorityScore || 0) || String(a.name).localeCompare(String(b.name)));
}

function discoveryFilterOptions(input = {}, config = {}) {
  const requested = input.filters && typeof input.filters === "object" ? input.filters : {};
  const saved = config.displayFilters && typeof config.displayFilters === "object" ? config.displayFilters : {};
  return {
    showNewOnly: requested.showNewOnly === true || (requested.showNewOnly !== false && saved.showNewOnly === true),
    excludeReviewed: requested.excludeReviewed === true || (requested.excludeReviewed !== false && saved.excludeReviewed === true),
    viewAll: input.viewAll === true || requested.viewAll === true,
  };
}

function eligibleDiscoveryRow(row) {
  return row?.eligibleForReview === true;
}

function filterDiscoveryRows(allDedupedRows, filters = {}) {
  const eligibleRows = (Array.isArray(allDedupedRows) ? allDedupedRows : []).filter(eligibleDiscoveryRow);
  const filteredRows = eligibleRows.filter((row) => {
    if (filters.showNewOnly && row.historyStatus !== "new") return false;
    if (filters.excludeReviewed && row.historyStatus === "human-reviewed") return false;
    return true;
  });
  const newRows = eligibleRows.filter((row) => row.historyStatus === "new");
  const reviewedRows = eligibleRows.filter((row) => row.historyStatus === "human-reviewed");
  const repeatedRows = eligibleRows.filter((row) => row.historyStatus === "seen");
  return {
    eligibleRows,
    filteredRows,
    summary: {
      eligibleRows: eligibleRows.length,
      newRows: newRows.length,
      repeatedRows: repeatedRows.length,
      reviewedRows: reviewedRows.length,
      hiddenByFilters: eligibleRows.length - filteredRows.length,
      filteredRows: filteredRows.length,
      showNewOnly: filters.showNewOnly === true,
      excludeReviewed: filters.excludeReviewed === true,
    },
  };
}

function retrievalJobProgress(jobs) {
  const unique = new Map();
  (Array.isArray(jobs) ? jobs : []).forEach((job) => {
    if (job?.id && !unique.has(job.id)) unique.set(job.id, job);
  });
  const rows = [...unique.values()];
  const count = (status) => rows.filter((job) => job.status === status).length;
  return {
    state: rows.some((job) => ["queued", "leased"].includes(job.status)) ? "waiting-for-worker" : rows.length ? "complete" : "not-started",
    totalJobs: rows.length,
    queued: count("queued"),
    leased: count("leased"),
    succeeded: count("succeeded"),
    failed: count("failed"),
    jobs: rows.slice(0, 12).map((job) => ({ id: job.id, type: job.type, status: job.status, attempts: job.attempts, createdAt: job.createdAt, completedAt: job.completedAt || "", error: job.error || "" })),
  };
}

function previewPersistenceKey(config, retrievalJobs, now = new Date().toISOString()) {
  const sourceFingerprint = (config.approvedSources || []).map((source) => ({
    id: source.id,
    type: source.type,
    url: source.url,
    tenant: source.tenant || "",
    contentHash: source.inlineContent ? crypto.createHash("sha256").update(source.inlineContent).digest("hex") : "",
    maxRows: Math.min(source.maxRows, config.maxRowsPerSource),
  }));
  const jobFingerprint = (Array.isArray(retrievalJobs) ? retrievalJobs : []).map((job) => `${job.type}:${job.id}`).sort();
  return crypto.createHash("sha256").update(JSON.stringify({
    date: String(now).slice(0, 10),
    targetIndustries: config.targetIndustries,
    serviceArea: config.serviceArea,
    limits: [config.maxRowsPerSource, config.maxPagesPerSite, config.maxRetrievalSeconds, config.minRequestIntervalMs],
    sources: sourceFingerprint,
    retrievalJobs: jobFingerprint,
  })).digest("hex").slice(0, 24);
}

function sourceCoverageReport(parsed, source, job = null, { duplicate = false, collectOnly = false } = {}) {
  const coverage = parsed?.coverage && typeof parsed.coverage === "object" ? parsed.coverage : {};
  const manualOrInline = ["manual-url", "inline-manual-content"].includes(parsed?.retrievalStatus) || /manual input/.test(String(coverage.freshness || ""));
  const demoOrLoopback = (() => {
    try {
      const host = new URL(source.url || "").hostname.toLowerCase();
      return host === "example" || host.endsWith(".example") || core.privateHostOrIp(host);
    } catch {
      return manualOrInline;
    }
  })();
  const evidenceClass = manualOrInline || demoOrLoopback ? "test/fixture/manual" : parsed?.retrievalStatus === "retrieved" ? "verified live public retrieval" : "live public source pending or unverified";
  const accessMode = manualOrInline ? "no network fetch" : collectOnly ? "cached completed job collected without triggering a new fetch" : duplicate ? "reused existing idempotent retrieval job" : job ? "new retrieval job requested" : "no retrieval job";
  return {
    sourceId: source.id,
    sourceLabel: source.label,
    sourceType: source.type,
    url: coverage.url || source.url || "manual input",
    status: coverage.status || 0,
    retrievalStatus: parsed?.retrievalStatus || coverage.retrievalStatus || "unknown",
    retrievedAt: coverage.retrievedAt || job?.completedAt || "",
    rowsRequested: coverage.rowsRequested ?? Math.min(source.maxRows, 10),
    rowsReturned: coverage.rowsReturned ?? (Array.isArray(parsed?.candidates) ? parsed.candidates.length : 0),
    totalCount: coverage.totalCount ?? null,
    pagesFetched: coverage.pagesFetched ?? 0,
    apiRequests: coverage.apiRequests ?? 0,
    profileRequests: coverage.profileRequests ?? 0,
    pagination: coverage.pagination || "bounded batch; pagination details unavailable",
    bytes: coverage.bytes || 0,
    errors: [...new Set([...(Array.isArray(coverage.errors) ? coverage.errors : []), ...(Array.isArray(parsed?.errors) ? parsed.errors : [])])].slice(0, 8),
    evidenceClass,
    accessMode,
    coverageNote: coverage.coverageNote || "Bounded on-demand batch; not exhaustive coverage.",
  };
}

async function previewProspectDiscovery(workspace, input = {}, now = new Date().toISOString()) {
  const saved = workspace.prospectDiscoveryConfig && typeof workspace.prospectDiscoveryConfig === "object" ? workspace.prospectDiscoveryConfig : {};
  let config = sanitizeProspectDiscoveryConfig({ ...saved, ...(input.config || {}), approvedSources: input.config?.approvedSources || saved.approvedSources || [] });
  const prepared = withGeneratedDiscoverySources(config);
  config = prepared.config;
  const filters = discoveryFilterOptions(input, config);
  const errors = [...prepared.generation.errors, ...validateProspectDiscoverySetup(config)];
  const warnings = [];
  if (workspace.paused || (input.scheduled === true && config.schedule.paused)) errors.push("discovery is paused");
  const liveActivationRequired = config.approvedSources.some((source) => source.enabled && source.url) && !liveUrlRetrievalAllowed(config);
  if (errors.length) return { ok: false, errors, warnings, config, rows: [], allRows: [], queuedJobs: [], progress: retrievalJobProgress([]), filters, shortlist: { ...shortlistCore.buildProspectShortlist([], now), aiInference: { status: "blocked", deterministicFallback: true, externalInference: false, paidApi: false } }, empty: false, offline: false, liveActivationRequired, deterministic: true, aiInference: inferenceMetadata() };
  const rows = [];
  const queuedJobs = [];
  const retrievalJobs = [];
  const coverageReports = [];
  const batchSeen = new Set();
  const collectOnly = input.collectOnly === true;
  let anyQueued = false;
  let anyEmpty = false;
  for (const source of config.approvedSources.filter((item) => item.enabled)) {
    let parsed = { candidates: [], errors: [], empty: false, retrievalStatus: "not-started" };
    let job = null;
    let sourceJobDuplicate = false;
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
      let duplicate = false;
      if (collectOnly) {
        job = findExistingJobByIdempotency(sourceJobIdempotencyKey(source, config, now));
        if (!job) {
          parsed = { candidates: [], errors: [], empty: false, retrievalStatus: "no-collectable-job" };
          warnings.push(`${source.label}: no existing retrieval job was available to collect; use Preview approved sources first`);
        }
      } else {
        const enqueued = enqueueSourceJob(source, config, now);
        job = enqueued.result.job;
        duplicate = enqueued.result.duplicate === true;
        sourceJobDuplicate = duplicate;
      }
      if (job) {
        retrievalJobs.push(job);
        if (job.status === "succeeded") parsed = candidatesFromWorkerResult(job.result, source);
        else if (job.status === "failed") parsed = { candidates: [], errors: [job.error || "worker retrieval failed safely"], empty: false, retrievalStatus: "failed" };
        else parsed = { candidates: [], errors: [], empty: false, retrievalStatus: job.status === "leased" ? "worker-running" : "queued-offline" };
        if (["queued", "leased"].includes(job.status)) {
          anyQueued = true;
          queuedJobs.push({ id: job.id, sourceId: source.id, status: job.status, attempts: job.attempts, duplicate });
        }
      }
    }
    coverageReports.push(sourceCoverageReport(parsed, source, job, { duplicate: sourceJobDuplicate, collectOnly }));
    parsed.errors.forEach((error) => warnings.push(`${source.label}: ${error}`));
    anyEmpty = anyEmpty || parsed.empty;
    parsed.candidates.forEach((candidate) => {
      let merged = { ...candidate, sourceAdapter: source.id, sourceAdapterLabel: source.label };
      const usesIndividualWebsiteJobs = source.type === "manual-url" || Boolean(source.inlineContent);
      if (usesIndividualWebsiteJobs && config.retrieveWebsites && merged.website && merged.websiteRetrievalStatus !== "retrieved" && privatePilotEnabled() && core.nonRetrievableDemoUrl(merged.website)) {
        merged.websiteRetrievalStatus = "skipped-demo-domain";
        merged.missingInfo = [...new Set([...(merged.missingInfo || []), "fictional .example website was not retrieved in the private pilot; use the loopback fixture sites or record manual evidence"])];
      } else if (usesIndividualWebsiteJobs && config.retrieveWebsites && merged.website && merged.websiteRetrievalStatus !== "retrieved") {
        let websiteJobResult = null;
        let websiteJob = null;
        if (collectOnly) {
          websiteJob = findExistingJobByIdempotency(websiteJobIdempotencyKey(merged.website, merged.key, now));
        } else {
          websiteJobResult = enqueueWebsiteJob(merged.website, merged.key, now, config);
          websiteJob = websiteJobResult.result.job;
        }
        if (websiteJob) {
          retrievalJobs.push(websiteJob);
          if (websiteJob.status === "succeeded" && websiteJob.result?.retrieval?.evidence) {
            const workerEvidence = websiteJob.result.retrieval.evidence;
            merged.websiteEvidence = workerEvidence;
            merged.websiteRetrievalStatus = "retrieved";
            merged.evidence = [...(merged.evidence || []), ...workerEvidence.facts.slice(0, 3).map((fact) => ({ ...fact, extractionStatus: "observed", retrievalStatus: "retrieved" }))];
            merged.missingInfo = [...new Set([...(merged.missingInfo || []), ...(workerEvidence.missingInfo || [])])];
          } else if (["queued", "leased"].includes(websiteJob.status)) {
            anyQueued = true;
            queuedJobs.push({ id: websiteJob.id, sourceId: `${source.id}:website`, status: websiteJob.status, attempts: websiteJob.attempts, duplicate: websiteJobResult?.result?.duplicate === true });
            merged.websiteRetrievalStatus = websiteJob.status === "leased" ? "worker-running" : "queued-offline";
          } else if (websiteJob.status === "failed") {
            merged.websiteRetrievalStatus = "failed";
            merged.missingInfo = [...new Set([...(merged.missingInfo || []), `website evidence unavailable: ${websiteJob.error || "worker failed"}`])];
          }
        } else {
          merged.websiteRetrievalStatus = "no-collectable-job";
        }
      }
      rows.push({ ...evaluateProspectCandidate(workspace, config, merged, now, batchSeen), sourceRetrievalStatus: parsed.retrievalStatus });
    });
  }
  const allDedupedRows = dedupeEvaluatedPreviewRows(rows);
  const filtered = filterDiscoveryRows(allDedupedRows, filters);
  const desiredVisibleCap = Math.max(1, Math.min(10, Number(config.desiredResultCount) || SCOPED_VISIBLE_PROSPECT_LIMIT));
  const scopedCap = scopedPilotLiveAuthorized(config) ? desiredVisibleCap : null;
  const filtersActive = filters.showNewOnly || filters.excludeReviewed;
  const displayPool = scopedCap || filtersActive ? filtered.filteredRows : allDedupedRows;
  const visibleCap = scopedCap || displayPool.length;
  const unfilteredVisibleRows = scopedCap ? filtered.eligibleRows.slice(0, scopedCap) : filtered.eligibleRows;
  const dedupedRows = filters.viewAll ? displayPool : displayPool.slice(0, visibleCap);
  const displayedKeys = new Set(dedupedRows.map((row) => row.key));
  const displayPoolKeys = new Set(displayPool.map((row) => row.key));
  const historyRows = filtered.eligibleRows.map((row) => {
    if (!displayPoolKeys.has(row.key)) {
      const filteredOut = filters.excludeReviewed && row.historyStatus === "human-reviewed" ? "exclude-reviewed" : filters.showNewOnly && row.historyStatus !== "new" ? "new-only" : "active-filters";
      return { ...row, displayed: null, filteredOut };
    }
    return { ...row, displayed: displayedKeys.has(row.key) };
  });
  const repeatedRows = allDedupedRows.filter((row) => row.seenInPreviousPreview).map((row) => ({ key: row.key, name: row.name, researchPriorityScore: row.researchPriorityScore, previousPreview: row.previousPreview, historyStatus: row.historyStatus, includedInTopRows: dedupedRows.some((item) => item.key === row.key) }));
  const progress = retrievalJobProgress(retrievalJobs);
  const persistenceKey = previewPersistenceKey(config, retrievalJobs, now);
  let resolvedShortlist = resolveProspectShortlist(dedupedRows, now);
  const requiredModel = requiredFleetModel();
  if (requiredModel && resolvedShortlist.enrichmentJob && ["queued", "leased"].includes(resolvedShortlist.enrichmentJob.status)) {
    const exactWorker = findRecentModelWorker(createQueueAccess().read(), requiredModel, ["structured-output"], 90000);
    if (exactWorker) {
      await waitForQueueJob(resolvedShortlist.enrichmentJob.id, fleetInferenceWaitMs(), 2000);
      resolvedShortlist = resolveProspectShortlist(dedupedRows, now);
    }
  }
  const empty = dedupedRows.length === 0 && !anyQueued;
  const emptyReason = empty
    ? filtered.summary.eligibleRows === 0
      ? "No eligible rows met the approved source evidence and safety checks."
      : filtered.summary.filteredRows === 0 && (filters.showNewOnly || filters.excludeReviewed)
        ? "The selected new/reviewed filters honestly hide every eligible result."
        : "No rows are available to display."
    : "";
  const response = {
    ok: true,
    errors: [],
    warnings,
    config: publicConfig(config),
    rows: dedupedRows,
    allRows: filtered.filteredRows,
    historyRows,
    queuedJobs,
    progress,
    coverageReports,
    collectOnly,
    filters,
    filterSummary: {
      ...filtered.summary,
      evaluatedRows: rows.length,
      uniqueRows: allDedupedRows.length,
      displayedRows: dedupedRows.length,
      hiddenBelowVisibleCap: Math.max(0, displayPool.length - dedupedRows.length),
      allResultsAvailable: filtered.filteredRows.length > dedupedRows.length,
    },
    nationwideCoverage: prepared.generation.nationwideCoverage,
    comparison: {
      sameRetrieval: true,
      allEligibleRows: filtered.eligibleRows.length,
      allVisibleRows: unfilteredVisibleRows.length,
      filteredEligibleRows: filtered.filteredRows.length,
      filteredVisibleRows: dedupedRows.length,
      allVisibleBusinesses: unfilteredVisibleRows.slice(0, 10).map((row) => ({ key: row.key, name: row.name, score: row.researchPriorityScore, historyStatus: row.historyStatus })),
      filteredVisibleBusinesses: dedupedRows.slice(0, 10).map((row) => ({ key: row.key, name: row.name, score: row.researchPriorityScore, historyStatus: row.historyStatus })),
    },
    persistenceKey,
    shortlist: resolvedShortlist.shortlist,
    enrichmentJob: resolvedShortlist.enrichmentJob,
    empty,
    emptyReason,
    offline: anyQueued,
    staleCount: dedupedRows.filter((row) => row.evidenceLimits.stale).length,
    liveActivationRequired,
    liveMode: scopedPilotLiveAuthorized(config) ? "scoped-live" : privatePilotEnabled() ? "simulated-or-manual-pilot" : liveRetrievalAuthorized(config) ? "live" : "preview-disabled",
    deterministic: true,
    aiInference: resolvedShortlist.shortlist.aiInference || inferenceMetadata(),
    dedupeSummary: {
      evaluatedRows: rows.length,
      uniqueRows: allDedupedRows.length,
      crossSourceMergedRows: allDedupedRows.filter((row) => row.crossSourceDedupe).length,
      repeatedRows,
      omittedRepeatedRows: repeatedRows.filter((row) => !row.includedInTopRows),
      newRowsInTopRows: dedupedRows.filter((row) => !row.seenInPreviousPreview).length,
      repeatedRowsInTopRows: dedupedRows.filter((row) => row.seenInPreviousPreview).length,
    },
    runAt: now,
  };
  Object.defineProperty(response, "serverConfigSnapshot", { value: configSnapshotForPersistence(config), enumerable: false });
  return response;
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
  add("activation-boundary", !liveRequired ? "pass" : "fail", "Live activation remains separate", scopedPilotLiveAuthorized(config) ? "Scoped live retrieval is authorized only for the configured recognized United States scope and approved public sources; it is operator-triggered, bounded, preview-only and limited to three initially visible prospects while safeguards remain active." : privatePilotEnabled() ? "Private pilot data isolation is on; public/live collection is blocked except the separately approved exact scoped configuration." : liveRequired ? "Live retrieval prerequisites are incomplete." : "Live activation prerequisites are complete in configuration, but this does not verify live behavior.", "Do not activate live retrieval without the separate written checklist.");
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
    operatorInitiatedOnly: config.schedule?.enabled !== true,
    visibleProspectLimit: scopedPilotLiveAuthorized(config) ? SCOPED_VISIBLE_PROSPECT_LIMIT : null,
    exactApprovedScope: scopedPilotLiveScopeValid(config),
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
  generatedDiscoverySources,
  discoveryScopeKey,
  withGeneratedDiscoverySources,
  configSnapshotForPersistence,
  evaluateProspectCandidate,
  businessDedupeKey,
  businessIdentity,
  identitiesOverlap,
  historyRowsForRun,
  dedupeEvaluatedPreviewRows,
  filterDiscoveryRows,
  retrievalJobProgress,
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
  failStaleUnavailableEnrichmentJobs,
  reconcileSavedPreviewRunEnrichment,
  workspaceDailyShortlist,
  prospectDiscoveryPreflight,
  inferenceMetadata,
  prospectDiscoveryScheduleStatus,
};
