const core = require("../src/prospectSourcesCore.mjs");
const qualification = require("../src/prospectQualification.mjs");

function compact(value, limit = 500) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}
function normalizeDomain(value) { return core.normalizeDomain(value); }
function normalizeEmail(value) { return compact(value, 180).toLowerCase(); }
function normalizePhone(value) { return compact(value, 80).replace(/[^0-9+]/g, ""); }
function normalizeName(value) { return compact(value, 180).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }

function evidenceConflicts(evidence) {
  return qualification.evidenceConflicts(evidence);
}

function isSuppressed(workspace, org) {
  const domain = normalizeDomain(org.domain || org.website);
  const contacts = (workspace.contacts || []).filter((item) => item.organizationId === org.id);
  const emails = contacts.map((item) => normalizeEmail(item.email));
  const phones = contacts.map((item) => normalizePhone(item.phone));
  return org.status === "suppressed" || (workspace.suppressions || []).some((item) =>
    (item.domain && normalizeDomain(item.domain) === domain)
    || (item.email && emails.includes(normalizeEmail(item.email)))
    || (item.phone && phones.includes(normalizePhone(item.phone)))
  );
}

function isExcluded(workspace, org) {
  const excluded = String(workspace.setup?.excludedCompanies || "").split(/[\n,]/).map(normalizeName).filter(Boolean);
  return excluded.includes(normalizeName(org.name));
}

function evidenceGateInput(workspace, org, now = new Date().toISOString()) {
  const evidence = (workspace.evidence || []).filter((item) => item.organizationId === org.id);
  const supportedEvidence = evidence.filter((item) => (item.extractionStatus || "observed") === "observed" && item.fact && item.sourceUrl && core.supportedOpportunityText(`${item.fact || ""} ${item.implication || ""}`));
  const supportedOpportunity = supportedEvidence.length > 0;
  const ages = evidence.map((item) => qualification.evidenceAgeDays(item.observedAt || item.retrievedAt, now)).filter(Number.isFinite);
  const stale = evidence.length > 0 && Math.min(...ages, Infinity) > 90;
  return {
    reviewRequested: org.reviewRequested,
    inbound: org.inbound,
    researchHold: Boolean(org.researchHold),
    suppressed: isSuppressed(workspace, org),
    excluded: isExcluded(workspace, org),
    referralPartner: org.referralPartner,
    hasDraft: (workspace.drafts || []).some((draft) => draft.organizationId === org.id && draft.status !== "rejected"),
    supportedOpportunity,
    missingEvidence: !supportedOpportunity,
    evidenceStale: stale,
    conflictingEvidence: evidenceConflicts(evidence).length > 0,
    score: Number(org.researchPriorityScore) || 0,
    humanReviewed: Boolean(org.evidenceReviewedAt || org.evidenceReviewedByOperatorAt),
  };
}

function validateNewDraftGate(workspace, organizationId, now = new Date().toISOString()) {
  const org = (workspace.organizations || []).find((item) => item.id === organizationId);
  if (!org) return { ok: false, error: "Choose a business before creating a draft.", status: 400 };
  if ((workspace.drafts || []).some((draft) => draft.organizationId === organizationId && draft.status !== "rejected")) {
    return { ok: false, error: "This business already has a local draft; review the existing draft instead of creating a duplicate.", status: 409 };
  }
  const decision = qualification.decideProspectNext(evidenceGateInput(workspace, org, now));
  if (!["warm-introduction", "prepare-assessment"].includes(decision.nextActionKey)) {
    return { ok: false, error: `Cannot create outreach draft: ${decision.step}. A contact address or score alone never qualifies a buyer.`, status: 422, decision };
  }
  return { ok: true, decision, org };
}


function validateNewOutreachGate(workspace, message, now = new Date().toISOString(), env = process.env) {
  const organizationId = compact(message?.organizationId, 120);
  const org = (workspace.organizations || []).find((item) => item.id === organizationId);
  if (!org) return { ok: false, error: "Choose a business before creating outreach tasks.", status: 400 };
  const recipient = normalizeEmail(message?.recipient);
  const sender = normalizeEmail(message?.sender || "larry@smartwebadvisors.example");
  const domain = normalizeDomain(org.domain || org.website);
  const configuredSender = normalizeEmail(env.MP_OUTREACH_SENDER_EMAIL || "");
  const senderAllowed = /\.example$/i.test(sender) || (configuredSender && sender === configuredSender);
  if (!/\.example$/i.test(recipient) || !senderAllowed || (domain && !/\.example$/i.test(domain))) {
    return { ok: false, error: "Outreach persistence is fictional-only: recipient and business domain must use .example; sender must be fictional .example or the exact server-configured intended sender.", status: 422 };
  }
  const decision = qualification.decideProspectNext(evidenceGateInput(workspace, org, now));
  if (!["warm-introduction", "prepare-assessment", "review-warm-draft", "review-draft"].includes(decision.nextActionKey)) {
    return { ok: false, error: `Cannot create outreach: ${decision.step}. A contact address or score alone never qualifies a buyer.`, status: 422, decision };
  }
  return { ok: true, decision, org };
}

function validateNewComplimentaryAssessmentGate(workspace, assessment, now = new Date().toISOString()) {
  const type = compact(assessment?.type || assessment?.content?.type || "complimentary", 60) || "complimentary";
  if (type !== "complimentary") return { ok: true, skipped: true };
  const organizationId = compact(assessment?.organizationId, 120);
  const org = (workspace.organizations || []).find((item) => item.id === organizationId);
  if (!org) return { ok: false, error: "Choose a business before preparing a complimentary assessment.", status: 400 };
  const gateInput = evidenceGateInput(workspace, org, now);
  const decision = qualification.decideProspectNext(gateInput);
  const eligibleExistingDraft = gateInput.humanReviewed && !gateInput.referralPartner && ["review-draft", "review-warm-draft"].includes(decision.nextActionKey);
  if (!["prepare-assessment", "prepare-requested-review"].includes(decision.nextActionKey) && !eligibleExistingDraft) {
    return { ok: false, error: `Cannot prepare a complimentary assessment: ${decision.step}. Evidence review or an explicit review request is required.`, status: 422, decision };
  }
  return { ok: true, decision, org };
}


module.exports = { evidenceGateInput, validateNewDraftGate, validateNewOutreachGate, validateNewComplimentaryAssessmentGate, evidenceConflicts };
