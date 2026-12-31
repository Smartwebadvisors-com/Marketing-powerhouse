#!/usr/bin/env node
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const mpAdapter = require("../server/mpAdapter");
const { modelPlainEnglish } = require("../server/bizdevStore");

function writeExactMpFixture(root) {
  for (const skill of ["source-intelligence", "brand-profile", "strategy", "local-services", "quality-review"]) {
    fs.mkdirSync(path.join(root, "skills", skill), { recursive: true });
    fs.writeFileSync(path.join(root, "skills", skill, "SKILL.md"), `---\nname: ${skill}\ndescription: fixture review guidance\n---\nUse evidence only; never invent facts.\n`);
  }
  fs.writeFileSync(path.join(root, "plugin.json"), JSON.stringify({ name: "marketing-powerhouse", version: "0.9.22" }));
}

function baseline(title, description, measure) {
  return {
    intakeOnly: false,
    action: { title, description, measure, hypotheses: ["The observed pattern may help; alternatively it may add friction or only shift behavior, so the comparison decides."] },
    questions: [],
    unknowns: [],
    priorities: [],
    plan: [],
  };
}

const serviceBaseline = baseline(
  "Test a service-type selector",
  "Add a concise service-type selector with an “Other” option before the message box. Keep it optional at first if completion drops, and use the answers only to route or prioritize replies.",
  "For 30 days, compare completed inquiries and qualified inquiries with the prior 30 days. Check abandonment or shorter messages for added friction before keeping or expanding the test.",
);
const afterHoursBaseline = baseline(
  "Test an after-hours intake path",
  "Add a simple after-hours request path that tells customers when to expect a reply. Do not imply immediate emergency response unless the owner confirms it.",
  "For 30 days, compare after-hours starts, completed requests and qualified inquiries with the prior baseline. Check whether customers abandon the added path before treating it as useful.",
);
const quoteBaseline = baseline(
  "Test distinct repair and remodel quote paths",
  "Offer clearly labeled repair and remodel quote choices, each with only the questions needed for that type of work and a shared fallback for unsure customers.",
  "For 30 days, compare completed quote requests and qualified inquiries by path with the prior baseline. Check whether the extra choice adds friction before keeping it.",
);
const sparseBaseline = baseline(
  "Collect missing evidence before recommending a change",
  "Request the missing public-page text, screenshots or measurement evidence needed to support a finding before recommending a customer-facing change.",
  "No customer-facing measurement is proposed until supported evidence exists.",
);
sparseBaseline.action.hypotheses = [];

function ev(id, fact, extra = {}) {
  return { id, fact, implication: "Possible impact is unverified.", extractionStatus: "observed", retrievalStatus: "recorded-manual", evidenceOrigin: "manual-entry", sourceUrl: "https://manual.example/page", observedAt: "2026-12-30T00:00:00.000Z", ...extra };
}

const cases = [
  {
    id: "service-qualification-complimentary",
    mock: "invalid-twice",
    input: { assessmentType: "complimentary", organization: { name: "Fictional Service Qualification Co" }, evidence: [ev("ev-service", "The contact form does not ask service type or qualification questions.")], consultingBaseline: serviceBaseline, actionDraft: serviceBaseline.action },
    expect: { fallback: true, invalidated: true, measure: /30 days/, implementation: /service-type selector/ },
  },
  {
    id: "after-hours-complimentary",
    mock: "abstain-n2",
    input: { assessmentType: "complimentary", organization: { name: "Fictional After Hours Co" }, evidence: [ev("ev-after", "There is no clearly visible after-hours intake for phone-led estimate requests.")], consultingBaseline: afterHoursBaseline, actionDraft: afterHoursBaseline.action },
    expect: { abstentionOrNoValue: true, measure: /30 days/, implementation: /after-hours/ },
  },
  {
    id: "quote-paths-complimentary",
    mock: "invalid-then-abstain",
    input: { assessmentType: "complimentary", organization: { name: "Fictional Quote Path Co" }, evidence: [ev("ev-quote", "Separate quote paths for repairs and remodels are not clearly visible.")], consultingBaseline: quoteBaseline, actionDraft: quoteBaseline.action },
    expect: { abstentionOrNoValue: true, measure: /30 days/, implementation: /repair and remodel quote/ },
  },
  {
    id: "cross-channel-accepted-selection",
    mock: "select-first-card",
    input: {
      assessmentType: "complimentary",
      organization: { name: "Fictional Cross Channel Co" },
      evidence: [
        ev("ev-form", "Last month 20 visitors started the quote form and 8 submitted it; outcomes for incomplete attempts are unknown.", { extractionStatus: "owner-reported", retrievalStatus: "owner-statement" }),
        ev("ev-phone", "Staff logged 6 quote calls last month, and no calls were linked to individual website sessions.", { extractionStatus: "owner-reported", retrievalStatus: "owner-statement" }),
      ],
      consultingBaseline: sparseBaseline,
      actionDraft: sparseBaseline.action,
    },
    expect: { acceptedSelection: true },
  },
  {
    id: "sparse-conflicting-evidence",
    mock: "abstain-n1",
    input: { assessmentType: "complimentary", organization: { name: "Fictional Sparse Evidence Co" }, evidence: [ev("ev-sparse", "The public page is sparse and does not show enough evidence to evaluate the customer path."), ev("ev-conflict", "The owner reports one conflicting informal test but no dated measurement.", { extractionStatus: "owner-reported", retrievalStatus: "owner-statement" })], consultingBaseline: sparseBaseline, actionDraft: sparseBaseline.action },
    expect: { abstentionOrNoValue: true, noSalesLoss: true },
  },
  {
    id: "service-qualification-paid",
    mock: "paid-valid",
    input: { assessmentType: "paid", organization: { name: "Fictional Paid Service Qualification Co" }, evidence: [ev("ev-service", "The contact form does not ask service type or qualification questions.")], consultingBaseline: serviceBaseline, actionDraft: serviceBaseline.action },
    expect: { paid: true, measure: /30 days/, implementation: /service-type selector/ },
  },
];

function invalidDecisionPayload() {
  return { decisionInsight: { selection: { decisionOptionId: "D99", testChoiceId: "D99-T", firstActionChoiceId: "D99-A1", secondActionChoiceId: "D99-A2" } } };
}
function abstainPayload(reason = "N1") {
  return { decisionInsight: { abstention: { abstentionReasonId: reason } } };
}
function selectionPayload(body) {
  const id = String(body?.prompt || "").match(/\b(D\d+) evidence=/)?.[1];
  return id ? { decisionInsight: { selection: { decisionOptionId: id, testChoiceId: `${id}-T`, firstActionChoiceId: `${id}-A1`, secondActionChoiceId: `${id}-A2` } } } : abstainPayload("N2");
}
function paidPayload() {
  return { decisionSupport: {
    mainBottleneck: "The evidence-backed decision gap is whether service-type detail improves inquiry qualification without completion friction.",
    decisionTradeoff: "Test the selector before broader page or lead spending because the baseline and friction measurement are missing.",
    missingEvidenceDecision: "Missing completion and qualified-inquiry baselines prevent deciding whether the selector should remain.",
    walkthroughFocus: "Confirm the evidence, baseline, service-type test, measurement owner and stop rule before implementation.",
  } };
}

async function startMockModel() {
  const calls = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      calls.push(body.prompt || "");
      const scenario = cases.find((item) => (body.prompt || "").includes(item.input.organization.name));
      const mode = scenario?.mock || "abstain-n1";
      const ordinal = calls.filter((prompt) => prompt.includes(scenario?.input.organization.name || "__none__")).length;
      let payload;
      if (mode === "invalid-twice") payload = invalidDecisionPayload();
      else if (mode === "invalid-then-abstain") payload = ordinal === 1 ? invalidDecisionPayload() : abstainPayload("N2");
      else if (mode === "select-first-card") payload = selectionPayload(body);
      else if (mode === "paid-valid") payload = paidPayload();
      else payload = abstainPayload(mode === "abstain-n2" ? "N2" : "N1");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ model: "fictional-local-test-model", response: JSON.stringify(payload), done: true, eval_count: 20, prompt_eval_count: 100 }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, calls, endpoint: `http://127.0.0.1:${server.address().port}/api/generate` };
}

function summarize(testCase, result) {
  const review = result.modelReview || {};
  const contribution = review.contribution || {};
  const protectedAction = testCase.input.consultingBaseline?.action || testCase.input.actionDraft || {};
  const recommendation = result.output?.recommendations?.[0] || protectedAction;
  const selected = contribution.modelChoice || null;
  const proposed = contribution.status === "insufficient-evidence"
    ? `abstention: ${contribution.rationale || "insufficient evidence or no improvement"}`
    : contribution.unresolvedDecision || contribution.mainBottleneck || "no usable proposal";
  const acceptedAdvice = result.contributionUsed
    ? { contribution: result.output?.decisionInsight || result.output?.decisionSupport || null, baselineRecommendation: recommendation }
    : { contribution: null, baselineRecommendation: recommendation };
  return {
    case: testCase.id,
    simulatedModelTest: process.env.MP_COMPARE_REAL_QWEN !== "1",
    model: process.env.MP_COMPARE_REAL_QWEN === "1" ? (process.env.MP_MODEL_NAME || "qwen2.5:7b-instruct") : "fictional-local-test-model",
    proposed,
    acceptedAdvice,
    acceptedContribution: result.contributionUsed === true,
    outputValidated: result.outputValidated === true,
    abstention: result.abstention === true,
    fallbackUsed: result.fallbackUsed === true,
    attempts: review.attempts || 0,
    failureReasons: review.semanticErrors || contribution.rejectionReasons || [],
    attemptReviews: review.attemptReviews || [],
    modelChoice: selected,
    plainEnglish: modelPlainEnglish(result),
    benefit: result.contributionUsed
      ? "accepted contribution added a validated discriminator without rewriting protected facts"
      : result.outputValidated
        ? "validation prevented duplication or no-value prose while preserving the evidence-backed baseline"
        : "validation rejected weak output and preserved practical tracked baseline advice",
    baselineImplementation: recommendation.description || protectedAction.description || "",
    baselineMeasure: recommendation.measure || protectedAction.measure || "",
    workflowBasis: result.output?.workflowBasis || "",
  };
}

(async () => {
  const real = process.env.MP_COMPARE_REAL_QWEN === "1";
  const originalPlugin = process.env.MP_PLUGIN_PATH;
  const originalEndpoint = process.env.MP_MODEL_ENDPOINT;
  const originalModel = process.env.MP_MODEL_NAME;
  let tempRoot = "";
  let mock = null;
  if (!process.env.MP_PLUGIN_PATH) {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "m54-mp-fixture-"));
    writeExactMpFixture(tempRoot);
    process.env.MP_PLUGIN_PATH = tempRoot;
  }
  if (!real) {
    mock = await startMockModel();
    process.env.MP_MODEL_ENDPOINT = mock.endpoint;
    process.env.MP_MODEL_NAME = "fictional-local-test-model";
  } else {
    process.env.MP_MODEL_ENDPOINT = process.env.MP_MODEL_ENDPOINT || "http://127.0.0.1:11434/api/generate";
    process.env.MP_MODEL_NAME = process.env.MP_MODEL_NAME || "qwen2.5:7b-instruct";
  }
  const results = [];
  try {
    for (const testCase of cases) {
      const result = await mpAdapter.assess(testCase.input);
      results.push(summarize(testCase, result));
    }
  } finally {
    if (mock) await new Promise((resolve) => mock.server.close(resolve));
    if (tempRoot) {
      if (originalPlugin === undefined) delete process.env.MP_PLUGIN_PATH; else process.env.MP_PLUGIN_PATH = originalPlugin;
    }
    if (originalEndpoint === undefined) delete process.env.MP_MODEL_ENDPOINT; else process.env.MP_MODEL_ENDPOINT = originalEndpoint;
    if (originalModel === undefined) delete process.env.MP_MODEL_NAME; else process.env.MP_MODEL_NAME = originalModel;
  }
  const report = {
    generatedAt: new Date().toISOString(),
    mode: real ? "real-local-qwen-comparison" : "simulated-loopback-model-comparison",
    simulatedModelTest: !real,
    note: real ? "Real local Qwen path requested; inspect per-case execution and failure reasons." : "Real Qwen unavailable or not requested; controlled loopback responses are clearly simulated and do not prove model quality.",
    fixedModelOptions: { temperature: 0.1, num_ctx: 8192, num_predict: "700 complimentary / 1400 paid", seed: 42 },
    results,
  };
  console.log(JSON.stringify(report, null, 2));
  const reportArg = process.argv.find((arg) => arg.startsWith("--report="));
  if (reportArg) fs.writeFileSync(reportArg.slice("--report=".length), JSON.stringify(report, null, 2));

  const failures = [];
  results.forEach((item, index) => {
    const testCase = cases[index];
    if (item.outputValidated === false && /passed validation/i.test(item.plainEnglish)) failures.push(`${item.case}: plainEnglish contradicts rejected output`);
    if (!/30 days|No customer-facing measurement/.test(item.baselineMeasure) && !testCase.expect.acceptedSelection) failures.push(`${item.case}: baseline measurement lacks a window or honest no-measurement state`);
    if (testCase.expect.measure && !testCase.expect.measure.test(item.baselineMeasure)) failures.push(`${item.case}: missing expected 30-day baseline measurement`);
    if (testCase.expect.implementation && !testCase.expect.implementation.test(item.baselineImplementation)) failures.push(`${item.case}: missing expected implementation detail`);
    if (testCase.expect.noSalesLoss && /(?:are|is|were)\s+losing customers|lost\s+\$|you lost/i.test(`${item.baselineImplementation} ${item.proposed}`)) failures.push(`${item.case}: sales-loss invention detected`);
    if (!real) {
      if (testCase.expect.invalidated && (!item.fallbackUsed || item.outputValidated)) failures.push(`${item.case}: invalid simulated output was not rejected with fallback`);
      if (testCase.expect.abstentionOrNoValue && item.acceptedContribution) failures.push(`${item.case}: duplicate/no-value simulated contribution was unexpectedly accepted`);
      if (testCase.expect.acceptedSelection && !item.acceptedContribution) failures.push(`${item.case}: valid constrained simulated selection was not accepted`);
      if (testCase.expect.paid && !item.outputValidated) failures.push(`${item.case}: valid simulated paid decision support was rejected`);
    }
  });
  if (failures.length) {
    console.error(`M5.4 comparison failed:\n${failures.join("\n")}`);
    process.exitCode = 1;
  } else {
    console.error(`M5.4 comparison passed (${report.mode}); ${results.length} fictional cases compared without external inference.`);
  }
})().catch((error) => {
  console.error(`M5.4 comparison failed safely: ${error.message}`);
  process.exitCode = 1;
});
