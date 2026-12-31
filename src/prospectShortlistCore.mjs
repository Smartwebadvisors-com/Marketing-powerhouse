function compact(value, limit = 500) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function evidenceRows(row) {
  if (Array.isArray(row?.evidence) && row.evidence.length) return row.evidence;
  if (row?.fact) return [{ fact: row.fact, implication: row.implication, ownerQuestion: row.ownerQuestion, sourceUrl: row.sourceUrl, observedAt: row.observedAt, extractionStatus: row.extractionStatus || "observed" }];
  return [];
}

function orderedEvidence(row) {
  return evidenceRows(row).map((item, index) => {
    const text = `${item.fact || ""} ${item.implication || ""}`.toLowerCase();
    const negative = /no clear customer action|missing action text|insufficient evidence|missing evidence|does not show enough evidence/.test(text);
    const obstacleAction = /below several long sections|buried|hidden|hard to find|unclear|difficult/.test(text) && /customer action|request|contact|quote|estimate|booking|consultation|call/.test(text);
    const positiveAction = /includes a customer action|request a call|request an estimate|book|schedule/.test(text);
    const referral = /referral|partner|introduction|consultation/.test(text);
    const weight = negative ? 0 : obstacleAction ? 5 : positiveAction ? 4 : referral ? 3 : item.fact ? 2 : 1;
    return { item, index, weight };
  }).sort((a, b) => b.weight - a.weight || a.index - b.index).map((entry) => entry.item);
}

function actionWeight(actionKey, row = {}) {
  if (row.reviewRequested || row.inbound || actionKey === "prepare-requested-review") return 100;
  if (actionKey === "review-warm-draft") return 94;
  if (actionKey === "warm-introduction") return 90;
  if (["review-opportunity", "prepare-assessment"].includes(actionKey)) return 80;
  if (actionKey === "reconcile-evidence") return 70;
  if (actionKey === "refresh-evidence") return 66;
  if (actionKey === "collect-evidence") return 50;
  if (actionKey === "research-hold") return 20;
  if (["do-not-contact", "review-exclusion"].includes(actionKey)) return 0;
  return 40;
}

function confidenceFor(row, evidence) {
  if (!evidence.length) return "missing";
  if (row.evidenceConflicts?.length || row.conflictingEvidence) return "limited — conflicting evidence";
  if (row.evidenceStale) return "limited — stale evidence";
  const retrieved = evidence.some((item) => ["observed", "owner-reported"].includes(item.extractionStatus));
  const supported = row.supportedOpportunity || evidence.some((item) => /customer action|consultation|request|booking|referral/i.test(`${item.fact || ""} ${item.implication || ""}`));
  if (retrieved && supported) return "medium — verified observation, owner confirmation still needed";
  if (retrieved) return "limited — verified observation without a supported opportunity";
  return "low";
}

function hypothesisFor(row, evidence) {
  const implication = compact(evidence.map((item) => item.implication).find(Boolean), 420);
  if (implication) return /^hypothesis:/i.test(implication) ? implication : `Hypothesis: ${implication}`;
  if (row.supportedOpportunity) return "Hypothesis: the observed customer path may be harder to use than intended; owner confirmation is required.";
  return "Hypothesis: none yet; there is not enough evidence to infer need, impact or buying intent.";
}

function businessImpactFor(row) {
  if (!row.supportedOpportunity) return "Business impact is unknown until owner-confirmed evidence exists.";
  return "Potential impact: customers who are already interested may have more difficulty taking the next step. Size, cause and revenue impact are unverified.";
}

function serviceFitFor(row) {
  const industry = compact(row.industry || "local service business", 80);
  if (row.nextActionKey === "warm-introduction" || row.nextActionKey === "review-warm-draft") return `Warm partner introduction for a human-reviewed complimentary website/customer-path assessment in ${industry}.`;
  if (row.supportedOpportunity) return `Human-reviewed complimentary website/customer-path assessment for a ${industry} business, only after evidence review.`;
  return `Evidence-only research fit check for a ${industry} business; no sales or outreach fit is established.`;
}

function ownerQuestionFor(row, evidence) {
  return compact(evidence.map((item) => item.ownerQuestion).find(Boolean), 360)
    || (row.supportedOpportunity
      ? "When customers decide to contact you, what step do they actually use first, and where do they get stuck?"
      : "What customer problem or requested outcome should be verified before any review is considered?");
}

function shortlistRow(row, index, now) {
  const evidence = orderedEvidence(row);
  const primary = evidence[0] || {};
  const verifiedObservation = compact(primary.fact, 520) || "No verified observation yet.";
  const sourceDate = compact(primary.observedAt || row.observedAt || row.sourceRetrievedAt, 80);
  const supportingExcerpt = compact(primary.excerpt || row.websiteEvidence?.excerpt || primary.fact || row.fact || "", 700);
  const missing = [...new Set([...(Array.isArray(row.missingInfo) ? row.missingInfo : []), ...(Array.isArray(row.missingEvidence) ? row.missingEvidence : [])])].filter(Boolean).slice(0, 8);
  return {
    rank: index + 1,
    key: row.key || row.id || row.name,
    name: row.name,
    industry: row.industry || "",
    researchPriorityScore: Number(row.researchPriorityScore ?? row.score ?? 0) || 0,
    sourceUrl: compact(primary.sourceUrl || row.sourceUrl || row.website || "", 500),
    sourceDate,
    supportingExcerpt,
    verifiedObservation,
    observationType: primary.fact ? (primary.extractionStatus === "owner-reported" ? "owner-reported observation — unverified" : "verified observation") : "no verified observation",
    hypothesis: hypothesisFor(row, evidence),
    confidence: confidenceFor(row, evidence),
    missingInformation: missing.length ? missing : ["owner confirmation", "current customer demand", "permission to contact"],
    businessImpact: businessImpactFor(row),
    serviceFit: serviceFitFor(row),
    ownerQuestion: ownerQuestionFor(row, evidence),
    oneRecommendedAction: row.nextStep || "Collect evidence before any sales or outreach decision.",
    nextActionKey: row.nextActionKey || "collect-evidence",
    evidenceGate: row.evidenceGate || "missing",
    buyerIntent: row.buyerIntent || "unknown",
    permissionToContact: row.permissionToContact || "none-established",
    qualificationStatus: "unverified-research-only",
    explanation: "Research priority is not verified need, buying intent or permission to contact.",
    retrievedPages: row.websiteEvidence?.pageCount || row.websitePages || 0,
    stale: row.evidenceStale === true,
    conflicting: Boolean(row.evidenceConflicts?.length || row.conflictingEvidence),
    deterministicFallback: true,
    generatedAt: now,
  };
}

function buildProspectShortlist(rows = [], now = new Date().toISOString()) {
  const eligible = (Array.isArray(rows) ? rows : []).filter((row) => row && !row.duplicate && !row.suppressed && !row.excluded);
  const ranked = eligible.map((row) => ({ row, rankScore: actionWeight(row.nextActionKey, row) + (Number(row.researchPriorityScore ?? row.score ?? 0) || 0) / 10 }))
    .sort((a, b) => b.rankScore - a.rankScore || String(a.row.name || "").localeCompare(String(b.row.name || "")))
    .slice(0, 10);
  return {
    date: String(now).slice(0, 10),
    generatedAt: now,
    rows: ranked.map((entry, index) => ({ ...shortlistRow(entry.row, index, now), rankScore: Math.round(entry.rankScore * 10) / 10 })),
    empty: ranked.length === 0,
    deterministicFallback: true,
    disclaimer: "Ranked research shortlist only; entries do not establish verified need, buying intent or permission to contact.",
  };
}

function enrichmentOptions(rows = []) {
  return rows.slice(0, 5).map((row) => ({
    rowId: row.key,
    actionId: row.nextActionKey,
    evidence: [{ evidenceId: `${row.key}:e1`, fact: row.verifiedObservation, sourceUrl: row.sourceUrl, sourceDate: row.sourceDate }],
  }));
}

function parseJsonObject(text) {
  const clean = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  try {
    const parsed = JSON.parse(clean);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function validateProspectEnrichmentOutput(text, rows = []) {
  const options = enrichmentOptions(rows);
  const parsed = parseJsonObject(text);
  if (!parsed) return { status: "invalid", reason: "output was not strict JSON" };
  const abstainIds = new Set(["no-new-evidence", "insufficient-confidence", "options-already-covered"]);
  const selectedRowId = compact(parsed.selectedRowId, 160);
  const abstainReasonId = compact(parsed.abstainReasonId, 160);
  if (selectedRowId && abstainReasonId) return { status: "invalid", reason: "selection and abstention are mutually exclusive" };
  if (abstainReasonId) {
    if (!abstainIds.has(abstainReasonId)) return { status: "invalid", reason: "unknown abstention option" };
    return { status: "abstained", abstainReasonId, reason: "validated abstention" };
  }
  const option = options.find((item) => item.rowId === selectedRowId);
  if (!option) return { status: "invalid", reason: "unknown shortlist row selection" };
  const actionId = compact(parsed.actionId, 120);
  if (actionId !== option.actionId) return { status: "invalid", reason: "selected action does not match the supplied row action" };
  const validEvidence = new Set(option.evidence.map((item) => item.evidenceId));
  const ids = Array.isArray(parsed.supportingEvidenceIds) ? parsed.supportingEvidenceIds.map((item) => compact(item, 160)) : [];
  if (!ids.length || ids.some((id) => !validEvidence.has(id))) return { status: "invalid", reason: "supporting evidence selection is missing or unknown" };
  return { status: "validated", selectedRowId, actionId, supportingEvidenceIds: ids };
}

function applyProspectEnrichment(shortlist, validation, metadata = {}) {
  const baseRows = (shortlist.rows || []).map((row) => ({ ...row, deterministicFallback: true, modelContribution: { used: false, reason: "deterministic evidence fallback" } }));
  if (!validation || validation.status === "abstained") {
    return { ...shortlist, rows: baseRows, aiInference: { ...metadata, status: "abstained", deterministicFallback: true, externalInference: false, paidApi: false } };
  }
  if (!validation || validation.status !== "validated") {
    return { ...shortlist, rows: baseRows, aiInference: { ...metadata, status: validation?.status || "unavailable", rejectionReason: validation?.reason || "local enrichment unavailable", deterministicFallback: true, externalInference: false, paidApi: false } };
  }
  const rows = baseRows.map((row) => {
    if (row.key !== validation.selectedRowId) return row;
    return {
      ...row,
      rankScore: (Number(row.rankScore) || 0) + 5,
      modelContribution: {
        used: true,
        selectedByLocalModel: true,
        actionId: validation.actionId,
        supportingEvidenceIds: validation.supportingEvidenceIds,
        note: "Local model selected among server-supplied evidence/action IDs only; it did not invent evidence or author prose.",
      },
      deterministicFallback: false,
    };
  }).sort((a, b) => (Number(b.rankScore) || 0) - (Number(a.rankScore) || 0)).map((row, index) => ({ ...row, rank: index + 1 }));
  return { ...shortlist, rows, deterministicFallback: false, aiInference: { ...metadata, status: "validated", deterministicFallback: false, externalInference: false, paidApi: false } };
}

const exportedApi = { buildProspectShortlist, enrichmentOptions, validateProspectEnrichmentOutput, applyProspectEnrichment };
export { buildProspectShortlist, enrichmentOptions, validateProspectEnrichmentOutput, applyProspectEnrichment };
export default exportedApi;
