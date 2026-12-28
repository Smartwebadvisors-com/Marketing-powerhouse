function textOf(input = {}) {
  const evidence = Array.isArray(input.evidence) ? input.evidence : [];
  const baseline = input.consultingBaseline || {};
  return [
    ...evidence.map((item) => `${item.fact || ""} ${item.implication || ""}`),
    baseline.action?.title || "",
    baseline.action?.description || "",
    baseline.goal || "",
  ].join(" ").toLowerCase();
}

function inferCustomerAction(input = {}) {
  const text = textOf(input);
  if (/remodel/.test(text) && /estimate|quote|request/.test(text)) return "remodeling estimate";
  if (/estimate|quote/.test(text)) return "estimate";
  if (/consult/.test(text)) return "consultation";
  if (/book|appointment/.test(text)) return "booking";
  return "customer contact";
}

function hasIntentEvidence(input = {}) {
  return (Array.isArray(input.evidence) ? input.evidence : []).some((item) => /asked|requested|request.*review|inbound/i.test(`${item.fact || ""} ${item.implication || ""}`));
}

function hasRouteOpportunity(input = {}) {
  const text = textOf(input);
  return /buried|below|hidden|miss|unclear|hard to find|contact step|estimate action|next step/.test(text) && /contact|request|estimate|quote|booking|consult/.test(text);
}

function buildConsultingDecisionRule(input = {}) {
  const baseline = input.consultingBaseline || {};
  const evidence = Array.isArray(input.evidence) ? input.evidence : [];
  const observations = evidence.map((item) => String(item.fact || "").trim()).filter(Boolean).slice(0, 3);
  if (baseline.intakeOnly === true || hasIntentEvidence(input)) {
    return {
      type: "offer-clarity-vs-first-reply",
      observations,
      unknowns: [...new Set(["Whether offer/page clarity or first-reply quality is the useful decision target", ...(Array.isArray(baseline.unknowns) ? baseline.unknowns.map(String) : [])])].slice(0, 5),
      discriminatingQuestion: "Are you deciding whether to clarify the page/offer or improve the first reply?",
      evidenceRequest: "Please send one redacted recent inquiry and your first reply.",
      evidenceClues: {
        offerClarity: "Questions about fit, service scope, price framing or what is included point to offer/page clarity.",
        replyQuality: "A missing next step, unanswered question or generic response points to first-reply quality.",
      },
      intakeSupport: {
        decisionQuestion: "Are you deciding whether to clarify the page/offer or improve the first reply?",
        evidenceRequest: "Please send one redacted recent inquiry and your first reply.",
        decisionEvidenceClarifies: "whether fit or scope questions point to the offer/page, or missing next steps point to the first reply",
        firstDecisionPath: "clarify the page offer when the inquiry shows fit, scope or promise confusion",
        secondDecisionPath: "test a revised first reply when the inquiry shows an unclear or missing next step",
        limitation: "One example is directional only and does not prove a pattern.",
      },
    };
  }
  if (hasRouteOpportunity(input)) {
    const action = inferCustomerAction(input);
    return {
      type: "customer-route-diagnosis",
      observations,
      customerAction: action,
      unknowns: [...new Set(["Whether the route is hard to see, blocked, or losing qualified people after a working click", ...(Array.isArray(baseline.unknowns) ? baseline.unknowns.map(String) : [])])].slice(0, 5),
      diagnosticStep: {
        step: `Before changing placement, test the existing ${action} route on a phone without submitting.`,
        decisionIfFails: "Missing route: improve visibility; blocked route: fix the first obstacle before judging placement.",
        decisionIfWorks: "Working route: compare route clicks with completed qualified requests to locate drop-off.",
        learn: "whether to improve visibility, repair access or investigate qualification",
      },
    };
  }
  return null;
}

module.exports = { buildConsultingDecisionRule, inferCustomerAction };
