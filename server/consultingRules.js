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

function hasOwnerMeasurementEvidence(input = {}) {
  const text = textOf(input);
  return /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(text) && /last month|past \d+|30 days|calendar|weekday|received|booked|starts?|submissions?|calls?/i.test(text);
}

function hasSchedulingAccessPattern(input = {}) {
  const text = textOf(input);
  return hasOwnerMeasurementEvidence(input) && /after[- ]work|evening|after hours|outside (?:normal |working )?hours/i.test(text) && /calendar|weekdays?|business hours|9\s*(?:am|a\.m\.)/i.test(text) && /online|web|link|booking/.test(text) && /phone|call/.test(text);
}

function hasAttachmentChannelPattern(input = {}) {
  const text = textOf(input);
  return hasOwnerMeasurementEvidence(input) && /photo|attachment|upload/i.test(text) && /required|trouble|last seen|exit/i.test(text) && /form|mobile|submission|online|web/.test(text) && /phone|call/.test(text);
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
      evidenceRequest: "Please share one recent inquiry and your first reply, with personal details removed.",
      evidenceClues: {
        offerClarity: "Questions about fit, service scope, price framing or what is included point to offer/page clarity.",
        replyQuality: "A missing next step, unanswered question or generic response points to first-reply quality.",
      },
      intakeSupport: hasSchedulingAccessPattern(input) ? {
        decisionQuestion: "Whether limited booking availability creates additional unique bookings or only shifts customers between channels?",
        evidenceRequest: "Use the owner-supplied inquiry, booking, calendar and phone counts already provided; do not request those same facts again.",
        decisionEvidenceClarifies: "whether after-work demand creates incremental unique bookings or merely shifts bookings between web and phone",
        firstDecisionPath: "test one clearly labeled after-work booking option before changing reply copy or buying leads",
        secondDecisionPath: "keep the reply copy and improve source and deduplication measurement when bookings only shift channels",
        limitation: "Owner-reported counts cannot prove causality, especially while some outcomes or cross-channel links remain unknown.",
      } : {
        decisionQuestion: "Are you deciding whether to clarify the page/offer or improve the first reply?",
        evidenceRequest: "Please share one recent inquiry and your first reply, with personal details removed.",
        decisionEvidenceClarifies: "whether customer uncertainty about fit, scope or what is included points to the service page, or a missing next step points to the reply",
        firstDecisionPath: "clarify the service page when the customer was unsure what you offer",
        secondDecisionPath: "revise the first reply when the customer understood the offer but did not know what to do next",
        limitation: "One example can guide a test, but it cannot establish a pattern.",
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
        decisionIfWorks: hasAttachmentChannelPattern(input) ? "Working route: test letting customers submit first and add photos later, then compare unique qualified appointments across phone and web with source and deduplication." : "Working route: compare route clicks with completed qualified requests to locate drop-off.",
        learn: hasAttachmentChannelPattern(input) ? "whether to improve visibility, repair access or investigate qualification drop-off versus attachment-driven channel switching or phone preference" : "whether to improve visibility, repair access or investigate qualification",
      },
    };
  }
  return null;
}

module.exports = { buildConsultingDecisionRule, inferCustomerAction };
