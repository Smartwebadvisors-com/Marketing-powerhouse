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
  return /buried|below|hidden|unclear|hard to find|missing (?:customer )?(?:action|step|button|link|cta)|contact step|estimate action|next step/.test(text) && /contact|request|estimate|quote|booking|consult/.test(text);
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

function hasServiceQualificationPattern(input = {}) {
  const text = textOf(input);
  return /does not ask service type|service type or qualification|qualification questions/.test(text) && /form|message|contact/.test(text);
}

function hasAfterHoursIntakePattern(input = {}) {
  const text = textOf(input);
  return /after-hours|after hours/.test(text) && /intake|phone-led|phone led|estimate|repair/.test(text);
}

function hasQuotePathPattern(input = {}) {
  const text = textOf(input);
  return /separate quote paths|repairs and remodels|repair and remodel/.test(text) && /quote|estimate/.test(text);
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
  if (hasServiceQualificationPattern(input)) {
    return {
      type: "service-qualification-intake",
      observations,
      customerAction: "service-type selection",
      unknowns: [...new Set(["Whether service-type detail improves qualification without reducing completion", "Whether an added input creates friction", ...(Array.isArray(baseline.unknowns) ? baseline.unknowns.map(String) : [])])].slice(0, 5),
      diagnosticStep: {
        step: "Before changing placement or wording, test the existing contact form route on a phone without submitting, then prototype a concise service-type selector with Other.",
        decisionIfFails: "Missing route: improve visibility first; blocked route: repair the first obstacle before judging the selector, and remove prototype friction if completion falls.",
        decisionIfWorks: "Working route: compare route clicks, completed inquiries and qualified requests over 30 days with the prior baseline, then check abandonment or shorter messages for added friction.",
        learn: "whether visibility/access repair, service-type qualification or completion friction should be addressed first",
      },
    };
  }
  if (hasAfterHoursIntakePattern(input)) {
    return {
      type: "after-hours-intake",
      observations,
      customerAction: "after-hours estimate intake",
      unknowns: [...new Set(["Whether after-hours intake creates completed qualified requests or only shifts timing/channel", "Whether customers prefer phone contact during business hours", ...(Array.isArray(baseline.unknowns) ? baseline.unknowns.map(String) : [])])].slice(0, 5),
      diagnosticStep: {
        step: "Before changing placement or wording, test the existing estimate contact route on a phone without submitting, then prototype a simple after-hours intake path with response expectations.",
        decisionIfFails: "Missing route: improve visibility first; blocked route: repair the first obstacle before judging after-hours demand, and pause the intake path if it creates misleading expectations.",
        decisionIfWorks: "Working route: compare route clicks, completed qualified requests and after-hours starts over 30 days with the prior baseline, checking completion friction before keeping the test.",
        learn: "whether visibility/access repair, after-hours qualification demand or phone preference should be addressed first",
      },
    };
  }
  if (hasQuotePathPattern(input)) {
    return {
      type: "repair-remodel-quote-paths",
      observations,
      customerAction: "repair or remodel quote selection",
      unknowns: [...new Set(["Whether distinct quote paths clarify fit or add unnecessary choice friction", "Whether one shared quote path is simpler for customers", ...(Array.isArray(baseline.unknowns) ? baseline.unknowns.map(String) : [])])].slice(0, 5),
      diagnosticStep: {
        step: "Before changing placement or wording, test the existing quote route on a phone without submitting, then prototype distinct repair and remodel quote paths with an unsure fallback.",
        decisionIfFails: "Missing route: improve visibility first; blocked route: repair the first obstacle before judging separate quote paths, and remove extra choice friction if completion falls.",
        decisionIfWorks: "Working route: compare route clicks, completed qualified requests and quote-path completion over 30 days with the prior baseline, checking whether the extra choice adds friction.",
        learn: "whether visibility/access repair, quote-path qualification or completion friction should be addressed first",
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

module.exports = { buildConsultingDecisionRule, inferCustomerAction, hasServiceQualificationPattern, hasAfterHoursIntakePattern, hasQuotePathPattern };
