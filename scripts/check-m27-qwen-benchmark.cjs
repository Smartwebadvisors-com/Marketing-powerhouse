#!/usr/bin/env node
const fs = require("fs");
const mpAdapter = require("../server/mpAdapter");

function solidBaseline() {
  return {
    intakeOnly: false,
    action: {
      title: "Make the remodeling estimate action prominent",
      description: "Add a prominent “Request a Remodeling Estimate” button near the top of the relevant page, keep the existing detailed service explanation below it, and link the button to the existing contact path. Record source, service and qualified status for each inquiry so the change can be tracked.",
      measure: "For 30 days, compare qualified estimate inquiries with the prior 30-day baseline. Treat an increase as a positive signal only if inquiry quality is maintained. If volume rises while quality drops, check source, service fit and response handling before expanding; if flat or down, check placement and tracking.",
      hypotheses: [
        "If the existing contact path uses a form, simplify inputs to project type, location and timeline, then verify whether qualified completion improves.",
        "Track inquiry to appointment to estimate to job won before attributing any result to the page change.",
      ],
    },
    unknowns: ["Qualified inquiry baseline is missing."],
    questions: [
      "How many estimate requests arrive in a typical month?",
      "How quickly does the team usually reply?",
      "Which project types are most profitable?",
    ],
    priorities: [{ title: "Make the estimate action prominent", rationale: "The contact step is buried.", evidenceRefs: ["ev-solid"] }],
    plan: [],
    goal: "Decide whether to improve qualified estimate inquiries",
  };
}

function inboundEnrichedEvidence() {
  return [
    { id: "ev-inbound", fact: "The owner asked for a complimentary review through the demo inbound form.", extractionStatus: "owner-reported", retrievalStatus: "owner-statement", evidenceOrigin: "manual", sourceUrl: "manual://owner", observedAt: "2026-01-01T00:00:00.000Z" },
    { id: "ev-inbound-volume", fact: "Last month, 10 of 12 inquiries received “Please use this link to book a consultation” within an hour. Four booked online; outcomes for the other two inquiries are unknown.", extractionStatus: "owner-reported", retrievalStatus: "owner-statement", evidenceOrigin: "manual", sourceUrl: "manual://owner", observedAt: "2026-01-01T00:00:00.000Z" },
    { id: "ev-inbound-hours", fact: "The published calendar offers weekdays 9am–3pm.", extractionStatus: "owner-reported", retrievalStatus: "owner-statement", evidenceOrigin: "manual", sourceUrl: "manual://owner", observedAt: "2026-01-01T00:00:00.000Z" },
    { id: "ev-inbound-afterwork", fact: "Of six non-bookers among the ten answered inquiries, three requested after-work slots and staff booked two of those three by phone at 5pm.", extractionStatus: "owner-reported", retrievalStatus: "owner-statement", evidenceOrigin: "manual", sourceUrl: "manual://owner", observedAt: "2026-01-01T00:00:00.000Z" },
  ];
}

function solidEnrichedEvidence() {
  return [
    { id: "ev-solid", fact: "The page explains remodeling services but the estimate action is buried.", extractionStatus: "observed", retrievalStatus: "retrieved", evidenceOrigin: "fixture", sourceUrl: "https://solid.example", observedAt: "2026-01-01T00:00:00.000Z" },
    { id: "ev-solid-funnel", fact: "Last month 30 mobile visitors started the remodeling estimate form. Nine submitted it. Fifteen last appeared on the required project photo upload step, which also shows the office phone number.", implication: "", ownerQuestion: "", extractionStatus: "owner-reported", retrievalStatus: "owner-statement", evidenceOrigin: "manual", sourceUrl: "manual://owner", observedAt: "2026-01-01T00:00:00.000Z" },
    { id: "ev-solid-calls", fact: "Staff logged eight remodeling calls last month. Five callers mentioned trouble attaching photos and three of those five scheduled estimates by phone. No calls were linked to individual website sessions.", implication: "", ownerQuestion: "", extractionStatus: "owner-reported", retrievalStatus: "owner-statement", evidenceOrigin: "manual", sourceUrl: "manual://owner", observedAt: "2026-01-01T00:00:00.000Z" },
  ];
}

function inboundEnrichedBaseline() {
  return {
    intakeOnly: true,
    action: {
      title: "Test the best-supported customer-completion hypothesis",
      description: "Before changing reply copy or buying leads, test one clearly labeled after-work booking option for a small period.",
      measure: "For 30 days, compare unique bookings per inquiry across web and phone; separate incremental bookings from channel shifts. Dedupe by source; do not claim causality.",
      hypotheses: ["Limited booking availability may push some interested customers toward phone contact or prevent completion. Alternatively: Phone bookings may instead reflect customer preference or demand that would never have completed online."],
    },
    questions: [],
    unknowns: ["Some inquiry outcomes are unknown."],
  };
}

function solidEnrichedBaseline() {
  const base = solidBaseline();
  return {
    ...base,
    action: {
      ...base.action,
      description: "If the mobile route otherwise works, run a small test that lets customers submit first and add photos later.",
      measure: "For 30 days, compare unique qualified appointments across phone and web; do not add unlinked cohorts together. Dedupe by source.",
      hypotheses: ["The required attachment step may cause some customers to continue by phone rather than complete online. Alternatively: Callers may be different customers or may simply prefer phone contact, so online exits cannot be counted as losses."],
    },
    questions: base.questions.filter((item) => !/How many estimate requests/i.test(item)),
    unknowns: ["Customer contacts cannot be linked across channels or sessions."],
  };
}

const cases = [
  {
    id: "inbound-main-sparse-fixed-seed",
    input: {
      assessmentType: "complimentary",
      organization: { name: "Inbound Review Request Co", branch: "Main" },
      evidence: [{ id: "ev-inbound", fact: "The owner asked for a complimentary review through the demo inbound form.", extractionStatus: "owner-reported", retrievalStatus: "owner-statement", evidenceOrigin: "manual", sourceUrl: "manual://owner", observedAt: "2026-01-01T00:00:00.000Z" }],
      consultingBaseline: { intakeOnly: true, questions: ["What decision should this review help you make?"], unknowns: [] },
    },
  },
  {
    id: "inbound-main-enriched-fixed-seed",
    deterministicClientValue: true,
    input: {
      assessmentType: "complimentary",
      organization: { name: "Inbound Review Request Co", branch: "Main" },
      evidence: inboundEnrichedEvidence(),
      consultingBaseline: inboundEnrichedBaseline(),
    },
  },
  {
    id: "solidrock-main-sparse-fixed-seed",
    input: {
      assessmentType: "complimentary",
      organization: { name: "Solid Rock Contracting", branch: "Main" },
      evidence: [{ id: "ev-solid", fact: "The page explains remodeling services but the estimate action is buried.", extractionStatus: "observed", retrievalStatus: "retrieved", evidenceOrigin: "fixture", sourceUrl: "https://solid.example", observedAt: "2026-01-01T00:00:00.000Z" }],
      consultingBaseline: solidBaseline(),
      actionDraft: solidBaseline().action,
    },
  },
  {
    id: "solidrock-main-enriched-fixed-seed",
    deterministicClientValue: true,
    input: {
      assessmentType: "complimentary",
      organization: { name: "Solid Rock Contracting", branch: "Main" },
      evidence: solidEnrichedEvidence(),
      consultingBaseline: solidEnrichedBaseline(),
      actionDraft: solidEnrichedBaseline().action,
    },
  },
];

function summarize(testCase, run, result) {
  const review = result.modelReview || result.output?.qualityReview || {};
  const contribution = review.contribution || {};
  return {
    case: testCase.id,
    run,
    mode: result.mode,
    realLoopbackInferenceExecuted: result.executedInference === true,
    inferenceAttempted: result.inferenceAttempted === true,
    simulated: false,
    fallbackUsed: result.fallbackUsed === true,
    deterministicFallbackUsed: result.fallbackUsed === true,
    outputValidated: result.outputValidated === true,
    contributionUsed: result.contributionUsed === true,
    explicitAbstention: result.abstention === true,
    attempts: review.attempts || 0,
    validated: review.outputValidated === true,
    actuallyUsed: review.actuallyUsed === true,
    contributionKind: contribution.kind || "",
    rejectionReasons: review.semanticErrors || contribution.rejectionReasons || [],
    before: contribution.before || review.before || null,
    after: contribution.after || review.after || null,
    protectedAction: review.protectedFields?.action || "",
    protectedMeasure: review.protectedFields?.measure || "",
    narrowAdvice: result.output?.decisionInsight || result.output?.intakeSupport || result.output?.diagnosticStep || null,
    classification: contribution.classification || (review.outputValidated === true && review.actuallyUsed === true ? "accepted" : review.semanticErrors?.join(" ").match(/fragment|condensed|malformed|timeout|incomplete/i) ? "degraded" : "rejected"),
    semanticallyValid: contribution.semanticallyValid === true,
    redundant: contribution.redundant === true,
    addedValue: contribution.addedValue === true,
    novel: contribution.novel === true,
    consultingValue: contribution.consultingValue === true,
    formatCompatible: contribution.formatCompatible === true,
    abstention: contribution.abstention === true,
    clientVisibleAddedValue: contribution.clientVisibleAddedValue === true,
    valueReasons: contribution.valueReasons || [],
    errorStage: contribution.errorStage || "",
    applicationLossFields: contribution.applicationLossFields || [],
    attemptReviews: review.attemptReviews || [],
    modelRuns: review.modelRuns || [],
    protectedRecommendation: result.output?.recommendations?.[0] || null,
    deterministicClientValue: testCase.deterministicClientValue === true,
    workflowBasis: result.output?.workflowBasis || "deterministic fallback; no model output used",
    error: result.error || "",
  };
}

(async () => {
  const mp = mpAdapter.adapterStatus();
  const results = [];
  for (const testCase of cases) {
    for (const run of [1, 2]) {
      const started = process.hrtime.bigint();
      const result = await mpAdapter.assess(testCase.input);
      const summary = summarize(testCase, run, result);
      summary.latencySeconds = Number(process.hrtime.bigint() - started) / 1e9;
      results.push(summary);
    }
  }
  const report = {
    generatedAt: new Date().toISOString(),
    scope: "repeatable local-only Milestone 3.0 sparse/enriched Windows/Qwen 7B benchmark; fictional records only; no external inference, sends or provider writes",
    fixedModelOptions: { temperature: 0.1, num_ctx: 8192, num_predict: 700, seed: 42 },
    configuredModel: process.env.MP_MODEL_NAME || "qwen2.5:7b-instruct",
    expectedDefaultModel: "qwen2.5:7b-instruct",
    fieldBudgetComparison: mpAdapter.CONTRIBUTION_BUDGETS,
    mpPackageVersion: mp.packageVersion,
    loadedSkills: (mp.loadedSkills || []).map((item) => item.id),
    results,
  };
  console.log(JSON.stringify(report, null, 2));
  const reportPath = process.argv.find((arg) => arg.startsWith("--report="));
  if (reportPath) fs.writeFileSync(reportPath.slice("--report=".length), JSON.stringify(report, null, 2));
  if (!(mp.loadedSkills || []).length) {
    console.error("MP skill files were not loaded. Set MP_PLUGIN_PATH to the authorized Marketing Powerhouse 0.9.22 package before interpreting results.");
    process.exitCode = 2;
    return;
  }
  if (results.some((item) => item.realLoopbackInferenceExecuted && !item.formatCompatible)) {
    console.error("At least one fixed-seed fictional case produced a format-incompatible result. Inspect attemptReviews and modelRuns in the JSON above.");
    process.exitCode = 3;
  } else if (results.some((item) => item.realLoopbackInferenceExecuted && !item.semanticallyValid)) {
    console.error("At least one fixed-seed fictional case produced semantically invalid model output. Valid abstention is acceptable; invalid output is not.");
    process.exitCode = 3;
  } else if (results.some((item) => !item.realLoopbackInferenceExecuted)) {
    console.error("At least one fixed-seed fictional case did not execute local loopback inference. Deterministic client synthesis may still be present, but the model path was not verified.");
    process.exitCode = 3;
  }
})().catch((error) => {
  console.error(`Milestone 2.7 local Qwen benchmark failed without changing anything: ${error.message}`);
  process.exitCode = 1;
});
