import {
  uid,
  isoNow,
  normalizeDomain,
  normalizeEmail,
  normalizePhone,
  isSuppressed,
  isExcluded,
} from "./bizdevLogic";
import prospectQualification from "./prospectQualification.mjs";
import prospectSourcesCore from "./prospectSourcesCore.mjs";

function compact(value) {
  return String(value || "").trim();
}

function intInRange(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function validTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function dayKeyInTimeZone(iso, timeZone = "America/New_York") {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "unknown-date";
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const get = (type) => parts.find((part) => part.type === type)?.value || "00";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return String(iso).slice(0, 10);
  }
}

export function ensureFleetIntelligenceState(state) {
  state.fleetCandidates = Array.isArray(state.fleetCandidates) ? state.fleetCandidates : [];
  state.fleetDiscoveryRuns = Array.isArray(state.fleetDiscoveryRuns) ? state.fleetDiscoveryRuns : [];
  state.fleetRoutingSnapshots = Array.isArray(state.fleetRoutingSnapshots) ? state.fleetRoutingSnapshots : [];
  state.fleetDiscoveryAutomation = state.fleetDiscoveryAutomation && typeof state.fleetDiscoveryAutomation === "object" ? state.fleetDiscoveryAutomation : {};
  return state;
}

export function fleetAutomationDefaults() {
  return {
    enabled: false,
    autoCheck: false,
    paused: false,
    status: "disabled",
    industry: "Home Services",
    geography: "Demo County",
    timeZone: "America/New_York",
    dailyCap: 3,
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
  };
}

export function updateFleetDiscoveryAutomation(state, input = {}) {
  ensureFleetIntelligenceState(state);
  const current = { ...fleetAutomationDefaults(), ...state.fleetDiscoveryAutomation };
  const settingKeys = ["enabled", "autoCheck", "paused", "industry", "geography", "timeZone", "dailyCap", "intervalMinutes", "parallelism", "retryLimit", "timeoutMs"];
  const settingsChanged = settingKeys.some((key) => input[key] !== undefined && input[key] !== current[key]);
  const next = {
    ...current,
    ...input,
    updatedAt: settingsChanged ? isoNow() : current.updatedAt || "",
    enabled: input.enabled === undefined ? current.enabled : input.enabled === true,
    autoCheck: input.autoCheck === undefined ? current.autoCheck : input.autoCheck === true,
    paused: input.paused === undefined ? current.paused : input.paused === true,
    industry: compact(input.industry || current.industry),
    geography: compact(input.geography || current.geography),
    timeZone: compact(input.timeZone || current.timeZone) || "America/New_York",
    dailyCap: intInRange(input.dailyCap ?? current.dailyCap, current.dailyCap, 1, 10),
    intervalMinutes: intInRange(input.intervalMinutes ?? current.intervalMinutes, current.intervalMinutes, 60, 10080),
    parallelism: intInRange(input.parallelism ?? current.parallelism, current.parallelism, 1, 4),
    retryLimit: intInRange(input.retryLimit ?? current.retryLimit, current.retryLimit, 0, 3),
    timeoutMs: intInRange(input.timeoutMs ?? current.timeoutMs, current.timeoutMs, 100, 10000),
    overlapProtection: true,
    simulatedOnly: true,
    externalRouting: false,
  };
  if (!next.industry) throw new Error("Choose an industry filter for fictional fleet discovery.");
  if (!next.geography) throw new Error("Choose a geography filter for fictional fleet discovery.");
  if (!validTimeZone(next.timeZone)) throw new Error("Choose a valid IANA time zone for recurring fictional discovery.");
  next.status = !next.enabled ? "disabled" : next.paused ? "paused" : "enabled-simulation";
  state.fleetDiscoveryAutomation = next;
  return next;
}

function node(id, status, capacity, extra = {}) {
  return { id, status, capacity, simulated: true, ...extra };
}

export function fictionalFleetStatusFixture(scenario = "healthy", now = isoNow()) {
  const healthy = scenario === "healthy";
  const offline = scenario === "offline";
  const degraded = scenario === "degraded";
  const searchNodes = offline
    ? [node("fixture-search-a", "offline", 0, { outcomeSequence: ["failure"] }), node("fixture-search-b", "unknown", 0)]
    : degraded
      ? [node("fixture-search-a", "healthy", 1, { latencyMs: 120, outcomeSequence: ["success"] }), node("fixture-search-b", "degraded", 1, { latencyMs: 900, outcomeSequence: ["timeout", "failure"] }), node("fixture-search-c", "offline", 0)]
      : [node("fixture-search-a", "healthy", 2, { latencyMs: 90, outcomeSequence: ["success"] }), node("fixture-search-b", "healthy", 2, { latencyMs: 110, outcomeSequence: ["success"] })];
  const researchNodes = offline
    ? [node("fixture-research-a", "offline", 0), node("fixture-research-b", "unknown", 0)]
    : degraded
      ? [node("fixture-research-a", "healthy", 1, { latencyMs: 180, outcomeSequence: ["success"] }), node("fixture-research-b", "degraded", 1, { latencyMs: 950, outcomeSequence: ["timeout", "success"] })]
      : [node("fixture-research-a", "healthy", 1, { latencyMs: 150, outcomeSequence: ["success"] }), node("fixture-research-b", "healthy", 1, { latencyMs: 170, outcomeSequence: ["success"] })];
  return {
    fetchedAt: now,
    source: {
      type: "simulated-fixture",
      label: "Fictional fleet fixture",
      adapter: "disabled",
      simulation: true,
      externalRouting: false,
    },
    capabilities: {
      search: { label: "Simulated search workers", nodes: searchNodes },
      research: { label: "Simulated research workers", nodes: researchNodes },
      mesh: { label: "Simulated mesh inference routing", nodes: offline ? [node("fixture-mesh-a", "offline", 0)] : degraded ? [node("fixture-mesh-a", "degraded", 1)] : healthy ? [node("fixture-mesh-a", "healthy", 1)] : [node("fixture-mesh-a", "unknown", 0)] },
      image: { label: "Simulated image workers", nodes: [node("fixture-image-a", offline ? "offline" : "unknown", 0)] },
      video: { label: "Simulated video workers", nodes: [node("fixture-video-a", "offline", 0)] },
      localModel: { label: "Local model interface", nodes: [node("fixture-local-qwen-7b", offline ? "unknown" : "healthy", 1, { note: "preferred local 7B interface; no inference is executed by fleet simulation" })] },
    },
  };
}

function normalizeCapability(key, capability, stale) {
  const nodes = (Array.isArray(capability?.nodes) ? capability.nodes : []).map((item) => {
    const baseStatus = ["healthy", "degraded", "offline", "unknown"].includes(item.status) ? item.status : "unknown";
    const effectiveStatus = stale && ["healthy", "degraded"].includes(baseStatus) ? "stale" : baseStatus;
    return {
      ...item,
      capacity: Math.max(0, intInRange(item.capacity, 0, 0, 10)),
      effectiveStatus,
      routable: effectiveStatus === "healthy" && Math.max(0, intInRange(item.capacity, 0, 0, 10)) > 0,
    };
  });
  const healthy = nodes.filter((item) => item.effectiveStatus === "healthy").length;
  const degraded = nodes.filter((item) => item.effectiveStatus === "degraded").length;
  const offline = nodes.filter((item) => item.effectiveStatus === "offline").length;
  const unknown = nodes.filter((item) => item.effectiveStatus === "unknown").length;
  const staleCount = nodes.filter((item) => item.effectiveStatus === "stale").length;
  const capacity = nodes.filter((item) => item.routable).reduce((sum, item) => sum + item.capacity, 0);
  let status = "unknown";
  if (!nodes.length) status = "unknown";
  else if (staleCount === nodes.length) status = "stale";
  else if (healthy > 0 && (degraded || offline || unknown || staleCount)) status = "degraded";
  else if (healthy > 0) status = "healthy";
  else if (degraded > 0) status = "degraded";
  else if (offline > 0 && unknown === 0) status = "offline";
  else if (offline > 0) status = "degraded";
  const fallbackReason = stale
    ? "status snapshot is stale, so deterministic offline fallback is used"
    : capacity > 0
      ? degraded || offline || unknown ? "some simulated nodes are degraded, offline or unknown; healthy capacity only is used" : "healthy simulated capacity available"
      : degraded > 0
        ? "no healthy capacity; degraded nodes require operator review rather than automatic routing"
        : offline > 0
          ? "no healthy capacity because simulated nodes are offline"
          : "node health is unknown, so deterministic offline fallback is used";
  return { key, label: capability?.label || key, nodes, healthy, degraded, offline, unknown, stale: staleCount, total: nodes.length, capacity, status, fallbackReason };
}

export function normalizeFleetStatusSnapshot(snapshot = {}, now = isoNow(), staleAfterMs = 10 * 60 * 1000) {
  const fetchedAt = compact(snapshot.fetchedAt) || "";
  const ageMs = fetchedAt && Number.isFinite(Date.parse(fetchedAt)) ? Math.max(0, Date.parse(now) - Date.parse(fetchedAt)) : Infinity;
  const stale = !fetchedAt || ageMs > staleAfterMs;
  const source = snapshot.source && typeof snapshot.source === "object" ? snapshot.source : { type: "unknown", label: "Unknown status source", adapter: "disabled", simulation: true, externalRouting: false };
  const inputCapabilities = snapshot.capabilities && typeof snapshot.capabilities === "object" ? snapshot.capabilities : {};
  const keys = ["search", "research", "mesh", "image", "video", "localModel"];
  const capabilities = Object.fromEntries(keys.map((key) => [key, normalizeCapability(key, inputCapabilities[key], stale)]));
  return {
    fetchedAt,
    ageMs,
    stale,
    source: { ...source, simulation: source.simulation !== false, externalRouting: false },
    capabilities,
    simulated: true,
    externalRouting: false,
  };
}

export function fleetRoutingView(snapshot, now = isoNow()) {
  const normalized = normalizeFleetStatusSnapshot(snapshot, now);
  const rows = Object.values(normalized.capabilities).map((capability) => ({
    key: capability.key,
    label: capability.label,
    status: capability.status,
    timestamp: normalized.fetchedAt || "unknown",
    source: normalized.source.label || normalized.source.type || "unknown",
    stale: normalized.stale,
    capacity: capability.capacity,
    healthyNodes: capability.healthy,
    totalNodes: capability.total,
    fallbackReason: capability.fallbackReason,
    simulated: true,
    externalRouting: false,
  }));
  return { rows, normalized, simulated: true, externalRouting: false };
}

function deterministicOfflineResult(job) {
  return {
    summary: `Offline deterministic ${job.type || "research"} fallback`,
    confidence: "fixture-only",
    externalRouting: false,
    usedLiveInference: false,
  };
}

export function simulateFleetRouting(snapshot, jobs = [], options = {}) {
  const now = options.now || isoNow();
  const normalized = normalizeFleetStatusSnapshot(snapshot, now, options.staleAfterMs);
  const parallelism = intInRange(options.parallelism, 2, 1, 4);
  const retryLimit = intInRange(options.retryLimit, 1, 0, 3);
  const timeoutMs = intInRange(options.timeoutMs, 1200, 100, 10000);
  const results = jobs.map((job, index) => {
    const capability = normalized.capabilities[job.type === "search" ? "search" : "research"];
    const routable = capability.nodes.filter((item) => item.routable);
    if (!routable.length) {
      return {
        jobId: job.id,
        status: "offline-fallback",
        nodeId: "offline-deterministic",
        attempts: 0,
        retriesUsed: 0,
        durationMs: 0,
        fallbackReason: capability.fallbackReason,
        output: deterministicOfflineResult(job),
        simulated: true,
        externalCalls: 0,
      };
    }
    const assigned = routable[index % routable.length];
    const sequence = Array.isArray(job.outcomeSequence) && job.outcomeSequence.length ? job.outcomeSequence : (Array.isArray(assigned.outcomeSequence) ? assigned.outcomeSequence : ["success"]);
    let final = "failure";
    let attempts = 0;
    let durationMs = 0;
    for (let attempt = 0; attempt <= retryLimit; attempt += 1) {
      attempts += 1;
      const outcome = sequence[Math.min(attempt, sequence.length - 1)] || "failure";
      durationMs += outcome === "timeout" ? timeoutMs : Math.max(20, Number(assigned.latencyMs) || 100);
      final = outcome;
      if (outcome === "success") break;
    }
    const wave = Math.floor(index / Math.max(1, Math.min(parallelism, routable.reduce((sum, item) => sum + item.capacity, 0))));
    return {
      jobId: job.id,
      status: final === "success" ? "success" : final === "timeout" ? "timeout" : "failed",
      nodeId: assigned.id,
      attempts,
      retriesUsed: Math.max(0, attempts - 1),
      durationMs: durationMs + wave * 25,
      wave,
      fallbackReason: final === "success" ? "" : `simulated ${final} after ${attempts} attempt${attempts === 1 ? "" : "s"}`,
      output: final === "success" ? { summary: `Simulated ${job.type || "research"} completed`, confidence: "fixture-only", externalRouting: false } : deterministicOfflineResult(job),
      simulated: true,
      externalCalls: 0,
    };
  });
  const failures = results.filter((item) => ["failed", "timeout"].includes(item.status)).length;
  const fallbacks = results.filter((item) => item.status === "offline-fallback").length;
  return {
    simulated: true,
    externalCalls: 0,
    externalRouting: false,
    status: failures && failures < results.length ? "partial-failure" : failures && failures === results.length ? "failed" : fallbacks ? "offline-fallback" : "success",
    parallelism,
    retryLimit,
    timeoutMs,
    results,
    snapshot: normalized,
  };
}

function fixtureEvidence(id, kind, sourceUrl, daysAgo, fact, implication, ownerQuestion, topic = "") {
  return {
    id,
    kind,
    topic,
    sourceUrl,
    observedDaysAgo: daysAgo,
    fact,
    implication,
    ownerQuestion,
  };
}

export function fictionalFleetProspectFixtures(config = {}, now = isoNow()) {
  return [
    {
      key: "cedarmountainplumbing",
      name: "Cedar Mountain Plumbing",
      industry: "Home Services",
      branch: "Main",
      serviceArea: "Demo County",
      website: "https://cedarmountainplumbing.example",
      domain: "cedarmountainplumbing.example",
      email: "owner@cedarmountainplumbing.example",
      phone: "5550148",
      sourceNote: "fixture fleet search result F-101",
      outcomeSequence: ["success"],
      evidence: [
        fixtureEvidence("cm-web-1", "website", "https://cedarmountainplumbing.example/services", 2, "The service page explains emergency plumbing but the request-a-call action appears after several long sections.", "A ready customer may not notice the next step quickly.", "Which customer action matters most this month?", "contact-path"),
        fixtureEvidence("cm-comp-1", "competitor", "https://competitor-index.example/cedar-mountain-plumbing", 3, "A fictional competitor comparison shows two local competitors place request buttons near the top of equivalent service pages.", "The comparison is context only and does not prove lost demand.", "Should the page test a clearer first action before copying competitors?", "contact-path"),
      ],
    },
    {
      key: "bluehillroofing",
      name: "Blue Hill Roofing",
      industry: "Home Services",
      branch: "Main",
      serviceArea: "Demo County",
      website: "https://bluehillroofing.example",
      domain: "bluehillroofing.example",
      email: "owner@bluehillroofing.example",
      phone: "",
      sourceNote: "fixture fleet search result F-102",
      outcomeSequence: ["timeout", "success"],
      evidence: [
        fixtureEvidence("bh-web-1", "website", "https://bluehillroofing.example/estimate", 4, "The estimate page is available on mobile, but the first screen does not show whether a photo is required before submission.", "The requirement may surprise a ready customer, but the fixture does not establish completion impact.", "What evidence shows where mobile visitors stop?", "estimate-path"),
        fixtureEvidence("bh-comp-1", "competitor", "https://competitor-index.example/blue-hill-roofing", 4, "A fictional competitor comparison says one competitor labels photo upload as optional before submission.", "This is a practice difference to verify, not a performance claim.", "Would a submit-first/photos-later test be useful?", "estimate-path"),
      ],
    },
    {
      key: "conflictingheating",
      name: "Conflicting Heating Example",
      industry: "Home Services",
      branch: "Main",
      serviceArea: "Demo County",
      website: "https://conflictingheating.example",
      domain: "conflictingheating.example",
      email: "owner@conflictingheating.example",
      phone: "5550177",
      sourceNote: "fixture conflict control F-103",
      outcomeSequence: ["success"],
      evidence: [
        fixtureEvidence("ch-web-1", "website", "https://conflictingheating.example/booking", 1, "The booking page says online scheduling is available.", "The availability claim needs verification.", "Does the booking path actually work?", "booking-path"),
        fixtureEvidence("ch-web-2", "website", "https://conflictingheating.example/status", 2, "A later fictional status note says online scheduling is unavailable this week.", "This conflicts with the booking page and should be reconciled before any claim.", "Which source date is current?", "booking-path"),
      ],
    },
    {
      key: "unsupportedgrowth",
      name: "Unsupported Growth Example",
      industry: "Home Services",
      branch: "Main",
      serviceArea: "Demo County",
      website: "https://unsupportedgrowth.example",
      domain: "unsupportedgrowth.example",
      email: "owner@unsupportedgrowth.example",
      phone: "",
      sourceNote: "fixture unsupported claim control F-104",
      outcomeSequence: ["success"],
      evidence: [
        fixtureEvidence("ug-web-1", "website", "https://unsupportedgrowth.example", 5, "The page says the business is the best choice and claims the layout caused more inquiries.", "This causal claim is unsupported by the fixture.", "What measured evidence exists?", "causal-claim"),
      ],
    },
    {
      key: "mapleoptout-fixture",
      name: "Maple Opt-Out Shop",
      industry: "Retail",
      branch: "Main",
      serviceArea: "Demo County",
      website: "https://mapleoptout.example",
      domain: "mapleoptout.example",
      email: "owner@mapleoptout.example",
      phone: "",
      sourceNote: "fixture suppression control F-105",
      outcomeSequence: ["success"],
      evidence: [fixtureEvidence("mo-web-1", "website", "https://mapleoptout.example", 2, "The fictional row exists only to verify suppression enforcement.", "Suppression must prevent import and outreach.", "", "suppression-control")],
    },
    {
      key: "outsideareaexample",
      name: "Outside Area Example",
      industry: "Manufacturing",
      branch: "Main",
      serviceArea: "Outside County",
      website: "https://outsidearea.example",
      domain: "outsidearea.example",
      email: "owner@outsidearea.example",
      phone: "",
      sourceNote: "fixture out-of-scope control F-106",
      outcomeSequence: ["success"],
      evidence: [fixtureEvidence("oa-web-1", "website", "https://outsidearea.example", 6, "The fictional row is outside the configured industry and geography.", "It should not be treated as a fit.", "", "scope-control")],
    },
  ].map((candidate) => ({
    ...candidate,
    evidence: candidate.evidence.map((item) => ({ ...item, observedAt: item.observedAt || new Date(Date.parse(now) - (Number(item.observedDaysAgo) || 0) * 86400000).toISOString() })),
    simulated: true,
    fixture: true,
    discoveredAt: now,
  }));
}

function evidenceAnalysisItem(item) {
  const gaps = [];
  if (!compact(item.sourceUrl)) gaps.push("missing source URL");
  if (!Number.isFinite(Number(item.observedDaysAgo)) && !compact(item.observedAt)) gaps.push("missing source date");
  if (!compact(item.fact)) gaps.push("missing evidence fact");
  const unsupported = /\b(best|guarantee[ds]?|proven|caused|because of this layout)\b/i.test(item.fact || "");
  if (unsupported) gaps.push("unsupported causal or superiority claim excluded");
  return {
    ...item,
    gaps,
    unsupported,
    reportable: !gaps.length,
  };
}

function positiveNegativeConflicts(items) {
  const positive = /\b(available|visible|active|working|online)\b/i;
  const negative = /\b(unavailable|not available|missing|offline|broken|not visible)\b/i;
  const byTopic = new Map();
  items.forEach((item) => {
    const topic = compact(item.topic) || item.kind || "general";
    if (!byTopic.has(topic)) byTopic.set(topic, []);
    byTopic.get(topic).push(item);
  });
  const conflicts = [];
  byTopic.forEach((rows, topic) => {
    const hasPositive = rows.some((item) => positive.test(item.fact || "") && !negative.test(item.fact || ""));
    const hasNegative = rows.some((item) => negative.test(item.fact || ""));
    if (hasPositive && hasNegative) conflicts.push(`Conflicting ${topic} evidence: one source says available/working while another says unavailable/missing.`);
  });
  return conflicts;
}

export function analyzeFleetCandidateEvidence(candidate) {
  const evidence = (Array.isArray(candidate.evidence) ? candidate.evidence : []).map(evidenceAnalysisItem);
  const gaps = evidence.flatMap((item) => item.gaps.map((gap) => `${item.id || item.kind || "evidence"}: ${gap}`));
  if (!compact(candidate.email) && !compact(candidate.phone) && !compact(candidate.website)) gaps.push("missing contact route");
  const conflicts = positiveNegativeConflicts(evidence);
  const supported = evidence.filter((item) => item.reportable);
  let score = 0;
  const reasons = [];
  if (candidate.industryMatchesFilter) { score += 20; reasons.push("industry matches the configured filter"); } else reasons.push("industry does not match the configured filter");
  if (candidate.geographyMatchesFilter) { score += 20; reasons.push("geography matches the configured filter"); } else reasons.push("geography is outside the configured filter");
  if (supported.some((item) => item.kind === "website")) { score += 20; reasons.push("dated fictional website evidence is present"); }
  if (supported.some((item) => item.kind === "competitor")) { score += 10; reasons.push("dated fictional competitor context is present"); }
  if (candidate.email || candidate.phone) { score += 15; reasons.push("a contact route is present"); }
  if (candidate.referralPartner) { score += 15; reasons.push("referral context is present"); }
  if (conflicts.length) { score -= 15; reasons.push("conflicting evidence reduces confidence"); }
  if (evidence.some((item) => item.unsupported)) { score -= 20; reasons.push("unsupported causal/superiority claims are excluded"); }
  if (!supported.length) reasons.push("no supported reportable evidence remains");
  score = Math.max(0, Math.min(100, score));
  const supportedOpportunity = supported.some((item) => prospectSourcesCore.supportedOpportunityText(`${item.fact || ""} ${item.implication || ""}`));
  const evidenceAges = evidence.map((item) => Number.isFinite(Number(item.observedDaysAgo)) ? Number(item.observedDaysAgo) : prospectQualification.evidenceAgeDays(item.observedAt));
  const stale = evidence.length > 0 && Math.min(...evidenceAges, Infinity) > 90;
  const decision = prospectQualification.decideProspectNext({
    referralPartner: candidate.referralPartner,
    researchHold: Boolean(candidate.researchHold),
    supportedOpportunity,
    missingEvidence: !supportedOpportunity,
    evidenceStale: stale,
    conflictingEvidence: conflicts.length > 0,
    score,
    humanReviewed: false,
  });
  return {
    evidence,
    gaps,
    conflicts,
    supportedEvidenceCount: supported.length,
    unsupportedEvidenceCount: evidence.filter((item) => item.unsupported).length,
    supportedOpportunity,
    evidenceStrength: supportedOpportunity && !stale && !conflicts.length ? "supported" : supported.length ? "limited" : "missing",
    evidenceStale: stale,
    researchPriorityScore: score,
    rankingReasons: reasons,
    qualificationStatus: "unverified-research-only",
    qualificationNote: "Research priority is not verified interest, sales qualification or permission to contact. A contact address or score alone never qualifies a buyer.",
    buyerIntent: decision.buyerIntent,
    salesQualification: decision.salesQualification,
    nextActionKey: decision.nextActionKey,
    contactQualifiesBuyer: false,
    scoreQualifiesBuyer: false,
    nextAction: decision.step,
  };
}

function findExistingOrganization(state, candidate) {
  const domain = normalizeDomain(candidate.domain || candidate.website);
  const email = normalizeEmail(candidate.email);
  const nameKey = String(candidate.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return (state.organizations || []).find((org) => {
    if (domain && normalizeDomain(org.domain || org.website) === domain) return true;
    if (email && (state.contacts || []).some((contact) => contact.organizationId === org.id && normalizeEmail(contact.email) === email)) return true;
    const orgKey = String(org.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return Boolean(nameKey && orgKey === nameKey && String(org.branch || "") === String(candidate.branch || ""));
  }) || null;
}

export function previewFleetCandidates(state, candidates) {
  ensureFleetIntelligenceState(state);
  const seen = new Set();
  return (Array.isArray(candidates) ? candidates : []).map((candidate) => {
    const enriched = {
      ...candidate,
      industryMatchesFilter: compact(candidate.industry).toLowerCase() === compact(state.fleetDiscoveryAutomation?.industry || candidate.industry).toLowerCase(),
      geographyMatchesFilter: compact(candidate.serviceArea).toLowerCase().includes(compact(state.fleetDiscoveryAutomation?.geography || candidate.serviceArea).toLowerCase()),
    };
    const analysis = analyzeFleetCandidateEvidence(enriched);
    const existing = findExistingOrganization(state, candidate);
    const domain = normalizeDomain(candidate.domain || candidate.website);
    const email = normalizeEmail(candidate.email);
    const poolMatch = (state.fleetCandidates || []).find((item) => item.key === candidate.key || (domain && normalizeDomain(item.domain || item.website) === domain) || (email && normalizeEmail(item.email) === email));
    const batchKey = candidate.key || domain || email || candidate.name;
    const duplicateInBatch = seen.has(batchKey);
    seen.add(batchKey);
    const suppressionCheck = { ...candidate, id: candidate.key || candidate.name, status: "new" };
    const suppressed = isSuppressed(state, suppressionCheck, [{ email: candidate.email, phone: candidate.phone }]) || Boolean(existing && isSuppressed(state, existing));
    const excluded = isExcluded(state, suppressionCheck) || Boolean(existing && isExcluded(state, existing));
    const hardErrors = [];
    if (!compact(candidate.name)) hardErrors.push("missing business name");
    if (!analysis.supportedEvidenceCount) hardErrors.push("no supported evidence remains after unsupported claims are excluded");
    if (!industryOrGeographyMatch(enriched)) hardErrors.push("outside configured industry or geography");
    if (analysis.conflicts.length) hardErrors.push("conflicting evidence requires reconciliation before import or outreach");
    return {
      ...candidate,
      analysis,
      duplicate: Boolean(existing || duplicateInBatch || poolMatch?.reviewStatus === "imported"),
      duplicateOf: existing?.id || poolMatch?.organizationId || "",
      duplicateInBatch,
      alreadyInFleetPool: Boolean(poolMatch),
      suppressed,
      excluded,
      hardErrors,
      importable: !existing && !duplicateInBatch && !suppressed && !excluded && !hardErrors.length,
      reviewStatus: poolMatch?.reviewStatus || "new",
      organizationId: poolMatch?.organizationId || existing?.id || "",
    };
  });
}

function industryOrGeographyMatch(candidate) {
  return candidate.industryMatchesFilter && candidate.geographyMatchesFilter;
}

function upsertCandidate(state, row, now) {
  const existing = (state.fleetCandidates || []).find((item) => item.key === row.key || (row.domain && normalizeDomain(item.domain || item.website) === normalizeDomain(row.domain || row.website)));
  const record = {
    ...row,
    reviewStatus: existing?.reviewStatus || row.reviewStatus || "new",
    organizationId: existing?.organizationId || row.organizationId || "",
    discoveredAt: existing?.discoveredAt || row.discoveredAt || now,
    lastSeenAt: now,
    simulated: true,
    liveDiscovery: false,
  };
  if (existing) Object.assign(existing, record);
  else state.fleetCandidates.unshift(record);
  return existing || record;
}

export function runFleetDiscovery(state, options = {}) {
  ensureFleetIntelligenceState(state);
  const now = options.now || isoNow();
  const automation = updateFleetDiscoveryAutomation(state, { ...state.fleetDiscoveryAutomation, ...(options.config || {}) });
  if (state.paused || automation.paused) return { skipped: true, reason: "paused", run: null, rows: [] };
  const active = state.fleetDiscoveryRuns.find((run) => run.status === "running");
  if (automation.overlapProtection && active) return { skipped: true, reason: "overlap", duplicate: true, run: active, rows: [] };
  const mode = options.mode === "recurring" ? "recurring" : "manual";
  const dayKey = dayKeyInTimeZone(now, automation.timeZone);
  const runKey = compact(options.runKey) || (mode === "recurring" ? `recurring:${dayKey}` : `manual:${uid("fleetrun")}`);
  const existingRun = state.fleetDiscoveryRuns.find((run) => run.runKey === runKey);
  if (existingRun) return { skipped: true, reason: "restart-duplicate", duplicate: true, run: existingRun, rows: state.fleetCandidates.filter((candidate) => existingRun.candidateKeys?.includes(candidate.key)) };
  const todaysSeen = state.fleetDiscoveryRuns.filter((run) => run.dayKey === dayKey).reduce((sum, run) => sum + (Number(run.candidatesSeen) || 0), 0);
  const remainingCap = Math.max(0, automation.dailyCap - todaysSeen);
  if (!remainingCap) {
    const capRun = { id: uid("fleetrun"), runKey, mode, status: "cap-reached", dayKey, startedAt: now, finishedAt: now, candidatesSeen: 0, simulated: true, liveDiscovery: false, externalRouting: false, reason: "daily cap reached" };
    state.fleetDiscoveryRuns.unshift(capRun);
    return { skipped: true, reason: "daily-cap", run: capRun, rows: [] };
  }
  const scenario = options.scenario || "healthy";
  const snapshot = fictionalFleetStatusFixture(scenario, now);
  const fixtures = fictionalFleetProspectFixtures(automation, now);
  const jobs = fixtures.map((candidate) => ({ id: candidate.key, type: "research", outcomeSequence: candidate.outcomeSequence }));
  const routing = simulateFleetRouting(snapshot, jobs, { now, parallelism: automation.parallelism, retryLimit: automation.retryLimit, timeoutMs: automation.timeoutMs });
  const resultByJob = Object.fromEntries(routing.results.map((result) => [result.jobId, result]));
  const previewed = previewFleetCandidates(state, fixtures);
  const selectionRank = (row) => {
    if (row.suppressed || row.excluded || row.hardErrors.length) return 1;
    if (row.duplicate) return 3;
    if (row.reviewStatus !== "new") return 2;
    return 0;
  };
  const usable = previewed.filter((row) => {
    const result = resultByJob[row.key];
    return !row.alreadyInFleetPool && ["success", "offline-fallback"].includes(result?.status);
  }).sort((a, b) => selectionRank(a) - selectionRank(b));
  const outOfScope = (row) => row.hardErrors.includes("outside configured industry or geography");
  const cappedInScope = usable.filter((row) => !outOfScope(row)).slice(0, remainingCap);
  const rows = cappedInScope.concat(usable.filter(outOfScope)).map((row) => ({ ...row, routing: resultByJob[row.key] || null }));
  rows.forEach((row) => upsertCandidate(state, row, now));
  const run = {
    id: uid("fleetrun"),
    runKey,
    mode,
    status: routing.status === "failed" ? "partial-failure" : routing.status,
    scenario,
    dayKey,
    timeZone: automation.timeZone,
    filters: { industry: automation.industry, geography: automation.geography },
    startedAt: now,
    finishedAt: now,
    candidatesSeen: cappedInScope.length,
    candidatesEvaluated: rows.length,
    candidatesNew: rows.filter((row) => row.reviewStatus === "new").length,
    skippedDuplicates: rows.filter((row) => row.duplicate).length,
    skippedSuppressed: rows.filter((row) => row.suppressed).length,
    skippedOutOfScope: rows.filter((row) => row.hardErrors.includes("outside configured industry or geography")).length,
    routingStatus: routing.status,
    routingResults: routing.results,
    fallbackReasons: routing.results.map((result) => result.fallbackReason).filter(Boolean),
    candidateKeys: rows.map((row) => row.key),
    simulated: true,
    liveDiscovery: false,
    externalRouting: false,
    externalCalls: 0,
  };
  state.fleetDiscoveryRuns.unshift(run);
  state.fleetRoutingSnapshots.unshift({ id: uid("fleetsnap"), at: now, scenario, snapshot: routing.snapshot, simulated: true, externalRouting: false });
  state.fleetRoutingSnapshots = state.fleetRoutingSnapshots.slice(0, 20);
  automation.lastRunAt = now;
  automation.activeRunId = "";
  automation.runHistory = [{ runId: run.id, runKey, at: now, status: run.status, candidatesSeen: run.candidatesSeen, mode }, ...(automation.runHistory || [])].slice(0, 50);
  state.activities.unshift({ id: uid("act"), organizationId: "", type: "fleet-discovery-run", note: `${rows.length} fictional fleet candidates analyzed; no external routing or live discovery`, at: now });
  return { skipped: false, run, rows, routing };
}

export function recurringFleetSlot(automation, now) {
  const intervalMs = Math.max(60, Number(automation.intervalMinutes) || 1440) * 60000;
  return Math.floor(Date.parse(now) / intervalMs);
}

export function recurringRunKey(automation, now) {
  return `recurring:${dayKeyInTimeZone(now, automation.timeZone)}:${recurringFleetSlot(automation, now)}`;
}

export function runDueRecurringFleetDiscovery(state, options = {}) {
  ensureFleetIntelligenceState(state);
  const automation = { ...fleetAutomationDefaults(), ...state.fleetDiscoveryAutomation };
  const now = options.now || isoNow();
  if (!automation.enabled) return { skipped: true, reason: "disabled", run: null, rows: [] };
  if (automation.paused) return { skipped: true, reason: "paused", run: null, rows: [] };
  const currentRunKey = options.runKey || recurringRunKey(automation, now);
  const last = Date.parse(automation.lastRunAt || "");
  const lastSlot = Number.isFinite(last) ? recurringFleetSlot(automation, new Date(last).toISOString()) : null;
  if (lastSlot !== null && lastSlot === recurringFleetSlot(automation, now)) return { skipped: true, reason: "not-due", run: null, rows: [] };
  return runFleetDiscovery(state, { ...options, mode: "recurring", now, runKey: currentRunKey });
}

export function approveFleetCandidate(state, key, now = isoNow()) {
  ensureFleetIntelligenceState(state);
  const row = previewFleetCandidates(state, state.fleetCandidates).find((candidate) => candidate.key === key);
  if (!row) throw new Error("Fictional fleet candidate not found.");
  if (row.suppressed) throw new Error("Suppressed candidates cannot be approved or imported.");
  if (row.excluded) throw new Error("Excluded candidates cannot be approved or imported.");
  if (row.hardErrors.length) throw new Error(row.hardErrors.join("; "));
  const target = state.fleetCandidates.find((candidate) => candidate.key === key);
  target.reviewStatus = "approved";
  target.reviewedAt = now;
  target.analysis = row.analysis;
  return target;
}

export function skipFleetCandidate(state, key, reason = "operator skipped after review", now = isoNow()) {
  ensureFleetIntelligenceState(state);
  const target = state.fleetCandidates.find((candidate) => candidate.key === key);
  if (!target) throw new Error("Fictional fleet candidate not found.");
  target.reviewStatus = "skipped";
  target.skipReason = compact(reason) || "operator skipped after review";
  target.reviewedAt = now;
  return target;
}

function evidenceRecordFor(candidate, item, organizationId, now) {
  const observedAt = item.observedAt || new Date(Date.parse(now) - (Number(item.observedDaysAgo) || 0) * 86400000).toISOString();
  return {
    id: uid("ev"),
    organizationId,
    sourceUrl: item.sourceUrl,
    retrievedAt: now,
    observedAt,
    fact: item.fact,
    implication: item.implication || "",
    ownerQuestion: item.ownerQuestion || "",
    extractionStatus: "observed",
    confidence: item.kind === "competitor" ? "medium" : "high",
    gaps: item.kind === "competitor" ? "Fictional competitor context; does not prove business performance" : "Fictional fleet fixture row; public retrieval not performed",
    evidenceOrigin: "fixture",
    retrievalStatus: "fixture-not-retrieved",
    evidenceProvenance: `fictional fleet ${item.kind} evidence; ${candidate.sourceNote || "fixture row"}`,
    evidenceClass: item.kind,
    dateKind: "fixture date",
  };
}

export function importApprovedFleetCandidates(state, keys = [], now = isoNow()) {
  ensureFleetIntelligenceState(state);
  const selected = state.fleetCandidates.filter((candidate) => !keys.length || keys.includes(candidate.key));
  const rows = previewFleetCandidates(state, selected);
  const imported = [];
  const skipped = [];
  rows.forEach((row) => {
    const target = state.fleetCandidates.find((candidate) => candidate.key === row.key);
    if (row.reviewStatus !== "approved" && target?.reviewStatus !== "approved") {
      skipped.push({ key: row.key, reason: "explicit review required before import" });
      return;
    }
    if (!row.importable) {
      skipped.push({ key: row.key, reason: row.suppressed ? "suppressed" : row.duplicate ? "duplicate" : row.hardErrors.join("; ") || "not importable" });
      if (row.suppressed) target.reviewStatus = "suppressed";
      return;
    }
    const organizationId = uid("org");
    state.organizations.unshift({
      id: organizationId,
      name: row.name,
      alternateNames: [],
      industry: row.industry || "Unknown",
      branch: row.branch || "Main",
      serviceArea: row.serviceArea || state.setup.territory || "Unknown",
      website: row.website || (row.domain ? `https://${row.domain}` : ""),
      domain: normalizeDomain(row.domain || row.website),
      source: "fictional-fleet-discovery",
      firstSource: "fictional-fleet-discovery",
      sourceAdapterLabel: "Fictional fleet-assisted prospecting",
      sourceNote: row.sourceNote || "",
      status: row.referralPartner ? "referred" : "new",
      inbound: false,
      interested: false,
      reviewRequested: false,
      createdAt: now,
      updatedAt: now,
    });
    if (row.email || row.phone) state.contacts.push({ id: uid("ct"), organizationId, name: "Primary contact", email: normalizeEmail(row.email), phone: normalizePhone(row.phone), role: "unknown", createdAt: now, source: "fictional-fleet-discovery" });
    row.analysis.evidence.filter((item) => item.reportable).slice().reverse().forEach((item) => state.evidence.unshift(evidenceRecordFor(row, item, organizationId, now)));
    target.reviewStatus = "imported";
    target.organizationId = organizationId;
    target.importedAt = now;
    state.activities.unshift({ id: uid("act"), organizationId, type: "fleet-candidate-imported", note: `${row.name} imported after explicit review; fictional simulation only`, at: now });
    imported.push({ key: row.key, organizationId });
  });
  return { imported, skipped };
}

export function fleetDailyDashboard(state, now = isoNow()) {
  ensureFleetIntelligenceState(state);
  const timeZone = state.fleetDiscoveryAutomation?.timeZone || "America/New_York";
  const day = dayKeyInTimeZone(now, timeZone);
  const todays = state.fleetCandidates.filter((candidate) => dayKeyInTimeZone(candidate.discoveredAt || candidate.lastSeenAt || now, timeZone) === day);
  const rows = todays.map((candidate) => {
    const preview = previewFleetCandidates(state, [candidate])[0];
    const qualificationReasons = [];
    if (preview.suppressed) qualificationReasons.push("suppressed");
    if (preview.excluded) qualificationReasons.push("excluded");
    if (preview.duplicate) qualificationReasons.push("duplicate or already in the pipeline");
    if ((candidate.reviewStatus || "new") === "skipped") qualificationReasons.push("skipped by operator");
    if (preview.analysis.conflicts.length) qualificationReasons.push("conflicting evidence requires reconciliation");
    preview.hardErrors.filter((reason) => !qualificationReasons.some((existing) => reason.includes(existing) || existing.includes(reason))).forEach((reason) => qualificationReasons.push(reason));
    const actionable = preview.importable && !preview.suppressed && !preview.excluded && !preview.duplicate && (candidate.reviewStatus || "new") !== "skipped" && !preview.analysis.conflicts.length;
    return {
      key: candidate.key,
      name: candidate.name,
      reviewStatus: candidate.reviewStatus || "new",
      researchPriorityScore: preview.analysis.researchPriorityScore,
      qualificationStatus: preview.analysis.qualificationStatus,
      nextAction: preview.analysis.nextAction,
      suppressed: preview.suppressed,
      excluded: preview.excluded,
      duplicate: preview.duplicate,
      importable: preview.importable,
      hardErrors: preview.hardErrors,
      conflictCount: preview.analysis.conflicts.length,
      actionable,
      qualificationReasons,
    };
  });
  return {
    day,
    timeZone,
    newCount: rows.filter((row) => row.reviewStatus === "new").length,
    researchQualifiedCount: rows.filter((row) => row.actionable && row.researchPriorityScore >= 60).length,
    qualificationExclusions: {
      conflicting: rows.filter((row) => row.conflictCount > 0).length,
      suppressed: rows.filter((row) => row.suppressed).length,
      excluded: rows.filter((row) => row.excluded).length,
      skipped: rows.filter((row) => row.reviewStatus === "skipped").length,
      duplicate: rows.filter((row) => row.duplicate).length,
      blocked: rows.filter((row) => row.hardErrors.length && !row.conflictCount).length,
    },
    skippedCount: rows.filter((row) => row.reviewStatus === "skipped").length,
    suppressedCount: rows.filter((row) => row.suppressed || row.reviewStatus === "suppressed").length,
    importedCount: rows.filter((row) => row.reviewStatus === "imported").length,
    rows,
    qualificationNote: "Research-qualified means worth review only; it is not verified interest or sales qualification.",
    simulated: true,
  };
}
