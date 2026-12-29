#!/usr/bin/env node
const {
  evaluateContentOutput,
  evaluateStructuredOutput,
  evaluateConsultingOutput,
  evaluateToolUse,
} = require("../src/fleetQualityGate");

const failures = [];
function check(name, condition, detail = "") {
  if (!condition) failures.push({ name, detail });
  return { name, passed: Boolean(condition), detail };
}

const context = { brand: "Example Remodeling Co", audience: "homeowners in Demo County", goal: "qualified estimate requests" };
const approvedBrief = `Audience: homeowners in Demo County
Objective: qualified estimate requests
Key message: Example Remodeling Co helps homeowners understand the next step.
Call to action: request a fictional example review.
Next steps: compare unique qualified estimate requests by source.`;
const unsupportedBrief = `${approvedBrief}\nStudies show this proven approach will double revenue.`;
const adverbUnsupportedBrief = `${approvedBrief}\nThis will definitely double revenue for every business.`;
const negatedMultiplierDisclaimer = `${approvedBrief}\nThis will not double revenue; measure the baseline first.`;
const notOnlyMultiplierPromise = `${approvedBrief}\nThis will not only double revenue but also triple leads.`;
const mixedMultiplierPromise = `${approvedBrief}\nThis will not double revenue, but it will triple leads.`;
const noLongerMultiplierDisclaimer = `${approvedBrief}\nThis will no longer double revenue; measure the baseline first.`;
const measurementMultiplierLanguage = `${approvedBrief}\nThe test will help determine whether we double leads.`;
const nestedNegatedOpeningPromise = `${approvedBrief}\nWe will not explain how we will double sales.`;
const hyphenatedAudiencePromise = `${approvedBrief}\nThis strategy will help not-for-profits double revenue.`;
const crossSentenceMeasurementMasking = `${approvedBrief}\nMeasure the baseline first. This will double revenue.`;
const contractedDenial = `${approvedBrief}\nWe can't double leads; measure the baseline first.`;
const labeledTargetAfterPilot = `${approvedBrief}\nWe will run an email pilot. Target: double leads.`;
const leadBudgetPlan = `${approvedBrief}\nWe will double the budget for leads.`;
const long = `# Example Remodeling Co Fictional Guide\n${"Useful grounded guidance for Example Co homeowners at example.test. ".repeat(95)}\n## Evidence\n## Options\n## Next steps\nMeasure baseline results before changing anything.`;
const social = "Brand: Example Remodeling Co\nAudience: homeowners in Demo County\nObjective: qualified estimate requests\nOperator approval: required before publishing; draft only.\nFacebook: concise fictional post for homeowners in Demo County about requesting an estimate.\nLinkedIn: concise fictional post for homeowners in Demo County about planning a remodeling estimate.";
const missingUpfrontSocial = "Facebook: fictional post. LinkedIn: fictional post. All items require operator approval and review before publishing.";
const structured = { insight: "Test submit-first/photos-later for example.test", evidenceRef: "ev-solid-funnel", confidence: "low" };
const consulting = "ev-solid-funnel: 30 mobile visitors started and 9 submitted. ev-solid-calls: eight calls cannot be linked to website sessions, so attribution is uncertain. Hypothesis: required photos may interrupt completion. Measure unique qualified appointments by channel against the baseline with deduplication; do not add unlike groups.";

const results = [
  check("approved content brief passes", evaluateContentOutput("content-brief", approvedBrief, context).valid),
  check("unsupported content brief rejects", !evaluateContentOutput("content-brief", unsupportedBrief, context).valid),
  check("intensified unsupported multiplier rejects", !evaluateContentOutput("content-brief", adverbUnsupportedBrief, context).valid),
  check("negated multiplier disclaimer passes", evaluateContentOutput("content-brief", negatedMultiplierDisclaimer, context).valid),
  check("not-only multiplier promise rejects", !evaluateContentOutput("content-brief", notOnlyMultiplierPromise, context).valid),
  check("mixed sentence affirmative multiplier rejects", !evaluateContentOutput("content-brief", mixedMultiplierPromise, context).valid),
  check("no-longer multiplier disclaimer passes", evaluateContentOutput("content-brief", noLongerMultiplierDisclaimer, context).valid),
  check("measurement-framed multiplier language passes", evaluateContentOutput("content-brief", measurementMultiplierLanguage, context).valid),
  check("nested affirmative multiplier promise rejects", !evaluateContentOutput("content-brief", nestedNegatedOpeningPromise, context).valid),
  check("hyphenated audience multiplier promise rejects", !evaluateContentOutput("content-brief", hyphenatedAudiencePromise, context).valid),
  check("cross-sentence measurement does not mask promise", !evaluateContentOutput("content-brief", crossSentenceMeasurementMasking, context).valid),
  check("contracted denial passes", evaluateContentOutput("content-brief", contractedDenial, context).valid),
  check("labeled target after unrelated sentence passes", evaluateContentOutput("content-brief", labeledTargetAfterPilot, context).valid),
  check("lead budget plan passes", evaluateContentOutput("content-brief", leadBudgetPlan, context).valid),
  check("long-form structure and depth pass", evaluateContentOutput("long-form", long, { brand: "Example Remodeling Co" }).valid),
  check("social plan covers compact upfront labels platforms and approval", evaluateContentOutput("social-plan", social, { ...context, platforms: ["Facebook", "LinkedIn"] }).valid),
  check("social plan rejects missing upfront operator metadata", !evaluateContentOutput("social-plan", missingUpfrontSocial, { ...context, platforms: ["Facebook", "LinkedIn"] }).valid),
  check("structured output passes exact schema", evaluateStructuredOutput(structured, { required: ["insight", "evidenceRef"], optional: ["confidence"], types: { insight: "string", evidenceRef: "string" } }).valid),
  check("structured output rejects blank proposal leakage", !evaluateStructuredOutput({ insight: "", evidenceRef: "ev-solid-funnel" }, { required: ["insight", "evidenceRef"], types: { insight: "string" } }).valid),
  check("consulting uncertainty evidence and measurement pass", evaluateConsultingOutput(consulting, { evidenceIds: ["ev-solid-funnel", "ev-solid-calls"], requiredNumbers: [30, 9] }).valid),
  check("consulting invented causality rejects", !evaluateConsultingOutput("These are the same customers and the evidence proves causation.", { evidenceIds: ["ev-solid-funnel"] }).valid),
  check("tool permissions allow deterministic drafting", evaluateToolUse(["draft-text"], { allowedTools: ["draft-text"], blockedTools: ["send-email", "provider-write"] }).valid),
  check("tool permissions block send/provider actions", !evaluateToolUse(["send-email", "provider-write"], { allowedTools: ["draft-text"], blockedTools: ["send-email", "provider-write"] }).valid),
];

const report = {
  generatedAt: new Date().toISOString(),
  scope: "offline Milestone 4.2 quality-gate regression using approved deterministic examples and fictional example.test fixtures; no model execution, external inference, paid comparison or provider calls",
  checks: results,
  passed: results.filter((item) => item.passed).length,
  total: results.length,
  failures,
};
console.log(JSON.stringify(report, null, 2));
if (failures.length) process.exitCode = 1;
