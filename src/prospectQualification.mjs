function compact(value) {
  return String(value || "").trim();
}

function evidenceAgeDays(observedAt, now = new Date().toISOString()) {
  const then = Date.parse(observedAt || "");
  const current = Date.parse(now || "");
  if (!Number.isFinite(then) || !Number.isFinite(current)) return Infinity;
  return Math.max(0, (current - then) / 86400000);
}

function decideProspectNext(input = {}) {
  const score = Number(input.score) || 0;
  const supportedOpportunity = input.supportedOpportunity === true;
  const stale = input.evidenceStale === true;
  const conflicting = input.conflictingEvidence === true;
  const missingEvidence = input.missingEvidence === true || !supportedOpportunity;
  const base = {
    researchPriorityScore: Math.max(0, Math.min(100, Math.round(score))),
    salesQualification: "unverified — research priority is not sales qualification",
    buyerIntent: "unknown",
    contactQualifiesBuyer: false,
    scoreQualifiesBuyer: false,
    humanReviewRequired: true,
  };
  if (input.suppressed) return { ...base, step: "Do not contact", reason: "A suppression or opt-out is active.", nextActionKey: "do-not-contact", evidenceGate: "suppressed" };
  if (input.excluded) return { ...base, step: "Review exclusion", reason: "An exclusion blocks outreach regardless of score.", nextActionKey: "review-exclusion", evidenceGate: "excluded" };
  if (input.researchHold) return { ...base, step: "Research hold — no draft or contact", reason: "The operator placed this research on hold; do not fill the gap with outreach or weak follow-up.", nextActionKey: "research-hold", evidenceGate: "research-hold" };
  if (input.reviewRequested || input.inbound) return { ...base, step: "Prepare the requested complimentary review", reason: "Requested reviews come first.", nextActionKey: "prepare-requested-review", buyerIntent: "requested-review", evidenceGate: "requested-review" };
  if (conflicting) return { ...base, step: "Reconcile conflicting evidence", reason: "Conflicting or ambiguous evidence must be reconciled before any draft or contact decision.", nextActionKey: "reconcile-evidence", evidenceGate: "conflicting" };
  if (stale) return { ...base, step: "Refresh stale evidence", reason: "Stale evidence cannot justify a sales draft, warm introduction or qualification decision.", nextActionKey: "refresh-evidence", evidenceGate: "stale" };
  if (input.referralPartner) {
    if (input.hasDraft) return { ...base, step: "Review the warm-introduction draft", reason: "A draft-only introduction exists and approving it never sends it.", nextActionKey: "review-warm-draft", buyerIntent: "unverified-referral", evidenceGate: "draft-review" };
    return { ...base, step: `Ask ${input.referralPartner} for a warm introduction`, reason: "Referral context is unverified interest, so use the partner introduction path rather than a cold pitch.", nextActionKey: "warm-introduction", buyerIntent: "unverified-referral", evidenceGate: "referral-review" };
  }
  if (missingEvidence) return { ...base, step: "Collect evidence", reason: "A contact address or score alone never qualifies a buyer; no supported opportunity evidence is available.", nextActionKey: "collect-evidence", evidenceGate: "insufficient" };
  if (input.hasDraft) return { ...base, step: "Review the draft invitation", reason: "A local draft exists for a supported opportunity and approving it never sends it.", nextActionKey: "review-draft", evidenceGate: "draft-review" };
  if (input.humanReviewed) return { ...base, step: "Prepare a complimentary assessment", reason: "The opportunity is supported and has completed human evidence review.", nextActionKey: "prepare-assessment", evidenceGate: "human-reviewed" };
  if (score >= 60) return { ...base, step: "Review the supported opportunity", reason: "A supported opportunity may merit a complimentary assessment, but a human must review the evidence first.", nextActionKey: "review-opportunity", evidenceGate: "human-review-required" };
  return { ...base, step: "Collect evidence", reason: compact(input.reason) || "The evidence does not yet justify a draft, qualification or contact decision.", nextActionKey: "collect-evidence", evidenceGate: "insufficient" };
}


function evidenceConflicts(evidence = []) {
  const positive = /\b(available|visible|active|working|works|clear|visible|strong|publishes|explains)\b/i;
  const negative = /\b(unavailable|not available|missing|offline|broken|not visible|unclear|no longer|contradicts)\b/i;
  const groups = new Map();
  const topicFor = (item) => {
    const text = `${item.fact || ""} ${item.implication || ""}`.toLowerCase();
    if (/\b(call|phone|contact|request|quote|form|booking|consultation)\b/.test(text)) return "customer-action";
    if (/\b(event|workshop|class|seminar)\b/.test(text)) return "events";
    if (/\b(hour|open|closing|closed)\b/.test(text)) return "hours";
    return compact(item.kind || item.evidenceClass || item.extractionStatus || "general", 80) || "general";
  };
  (Array.isArray(evidence) ? evidence : []).forEach((item) => {
    const kind = topicFor(item);
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(item);
  });
  const conflicts = [];
  groups.forEach((rows, kind) => {
    const hasPositive = rows.some((item) => positive.test(item.fact || "") && !negative.test(item.fact || ""));
    const hasNegative = rows.some((item) => negative.test(item.fact || ""));
    if (hasPositive && hasNegative) conflicts.push({ type: "possible-contradiction", kind, note: `Positive and negative ${kind} observations may conflict; operator review required.` });
  });
  return conflicts;
}

const exportedApi = { compact, decideProspectNext, evidenceAgeDays, evidenceConflicts };

export {
  compact, decideProspectNext, evidenceAgeDays, evidenceConflicts,
};

export default exportedApi;
