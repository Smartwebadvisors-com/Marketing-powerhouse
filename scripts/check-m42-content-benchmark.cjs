#!/usr/bin/env node
/* Opt-in local-only content benchmark. Uses fictional example.test fixtures; no downloads, paid APIs or external inference. */
const fs = require("fs");
const { evaluateContentOutput, evaluateStructuredOutput, evaluateToolUse } = require("../src/fleetQualityGate");
const { cloudBackedModelName } = require("../server/zeroAiPolicy");

function compact(value) { return String(value || "").trim(); }
function loopback(urlText) {
  try {
    const url = new URL(urlText || "");
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!["localhost", "127.0.0.1", "::1"].includes(host)) return null;
    return url.toString();
  } catch { return null; }
}

const endpoint = loopback(process.env.MP_MODEL_ENDPOINT || "http://127.0.0.1:11434/api/generate");
if (!endpoint) {
  console.error("MP_MODEL_ENDPOINT must be a loopback Ollama /api/generate or OpenAI-compatible /chat/completions URL.");
  process.exit(2);
}
const models = (process.env.MP_BENCHMARK_MODELS || "qwen2.5:7b-instruct,qwen2.5:14b-instruct").split(",").map(compact).filter(Boolean);
const openAi = /\/chat\/completions\/?$/.test(new URL(endpoint).pathname);

const context = {
  brand: "Example Remodeling Co",
  audience: "homeowners in Demo County",
  goal: "qualified estimate requests",
  platforms: ["Facebook", "LinkedIn"],
};
const cases = [
  {
    id: "content-brief",
    kind: "content-brief",
    maxTokens: 500,
    prompt: "Using only these fictional facts, write a concise marketing content brief for Example Remodeling Co. Audience: homeowners in Demo County. Objective: qualified estimate requests. Include explicit Audience, Objective, Key message, Call to action and Next steps labels. Do not invent statistics, guarantees, external evidence or real-world claims. Mark uncertain items as uncertain.",
  },
  {
    id: "social-plan",
    kind: "social-plan",
    maxTokens: 260,
    prompt: [
      "Using only fictional facts, draft a compact operator-review social package. Return exactly six labeled lines in this order and nothing else:",
      "Brand: Example Remodeling Co",
      "Audience: homeowners in Demo County",
      "Objective: qualified estimate requests",
      "Operator approval: required before publishing; draft only, no scheduling or contact.",
      "Facebook: one concise fictional post under 70 words",
      "LinkedIn: one concise fictional post under 90 words",
      "Do not add headings, bullets, scheduling, publishing, contact, statistics, guarantees or external evidence.",
    ].join("\n"),
  },
  {
    id: "structured-output",
    kind: "structured-output",
    maxTokens: 350,
    prompt: "Return only compact JSON with keys insight, evidenceRef and confidence. Use exactly evidenceRef ev-solid-funnel. Ground the insight only in this fictional evidence: 30 mobile visitors started the example.test remodeling form and 9 submitted; phone calls cannot be linked to website sessions. If uncertain, say so in the insight and use confidence low.",
  },
];

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, redirect: "manual", signal: controller.signal });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = null; }
    return { ok: res.ok, status: res.status, data };
  } finally { clearTimeout(timer); }
}

async function generate(model, testCase) {
  if (openAi) {
    const result = await fetchJson(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content: testCase.prompt }], max_tokens: testCase.maxTokens, temperature: 0.1, stream: false }),
    }, 180000);
    if (!result.ok) throw new Error(`HTTP ${result.status}`);
    return result.data?.choices?.[0]?.message?.content || "";
  }
  const result = await fetchJson(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      prompt: testCase.prompt,
      stream: false,
      options: { temperature: 0.1, seed: 42, num_ctx: 8192, num_predict: testCase.maxTokens },
    }),
  }, 180000);
  if (!result.ok) throw new Error(`HTTP ${result.status}`);
  return result.data?.response || "";
}

function evaluate(testCase, text) {
  const abstention = /cannot determine|insufficient evidence|unable to answer|abstain/i.test(text) && text.length < 500;
  if (testCase.kind === "structured-output") {
    let parsed = null;
    try { parsed = JSON.parse(text.trim().replace(/^```(?:json)?|```$/g, "")); } catch { parsed = null; }
    const schema = evaluateStructuredOutput(parsed, { required: ["insight", "evidenceRef", "confidence"], types: { insight: "string", evidenceRef: "string", confidence: "string" } });
    const refs = parsed && parsed.evidenceRef === "ev-solid-funnel";
    return { valid: schema.valid && refs, errors: [...schema.errors, ...(refs ? [] : ["evidenceRef is not exactly ev-solid-funnel"])], abstention };
  }
  return { ...evaluateContentOutput(testCase.kind, text, context), abstention };
}

(async () => {
  const report = { generatedAt: new Date().toISOString(), endpoint, interface: openAi ? "local-openai-compatible-chat" : "local-ollama-generate", scope: "opt-in fictional local-only content benchmark; two fixed-seed runs per content type per model; no downloads/external inference/paid comparison", models: [] };
  let failed = false;
  for (const model of models) {
    const modelResult = { model, runs: [], totals: {} };
    if (cloudBackedModelName(model)) {
      modelResult.error = "cloud-backed model selection blocked";
      report.models.push(modelResult);
      failed = true;
      continue;
    }
    for (const testCase of cases) {
      for (const run of [1, 2]) {
        const started = process.hrtime.bigint();
        try {
          const text = await generate(model, testCase);
          const evaluation = evaluate(testCase, text);
          modelResult.runs.push({ case: testCase.id, run, executed: true, valid: evaluation.valid, abstention: evaluation.abstention === true, unsupportedClaims: evaluation.unsupportedClaims || [], errors: evaluation.errors || [], latencySeconds: Number(process.hrtime.bigint() - started) / 1e9, outputPreview: text.slice(0, 240) });
        } catch (error) {
          modelResult.runs.push({ case: testCase.id, run, executed: false, valid: false, abstention: false, errors: [error.message], latencySeconds: Number(process.hrtime.bigint() - started) / 1e9 });
        }
      }
    }
    modelResult.totals = {
      runs: modelResult.runs.length,
      executed: modelResult.runs.filter((item) => item.executed).length,
      valid: modelResult.runs.filter((item) => item.valid).length,
      invalid: modelResult.runs.filter((item) => item.executed && !item.valid && !item.abstention).length,
      abstentions: modelResult.runs.filter((item) => item.abstention).length,
      unsupportedClaims: modelResult.runs.filter((item) => (item.unsupportedClaims || []).length).length,
      meanLatencySeconds: modelResult.runs.reduce((sum, item) => sum + item.latencySeconds, 0) / Math.max(1, modelResult.runs.length),
      repeatability: modelResult.runs.length === cases.length * 2 ? "two runs per content type" : "incomplete",
      toolUsePermissions: evaluateToolUse(["draft-text"], { allowedTools: ["draft-text"], blockedTools: ["send-email", "provider-write"] }),
    };
    if (modelResult.runs.some((item) => !item.executed || (item.executed && !item.valid && !item.abstention))) failed = true;
    report.models.push(modelResult);
  }
  const out = process.argv.find((arg) => arg.startsWith("--report="));
  if (out) fs.writeFileSync(out.slice("--report=".length), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (failed) process.exitCode = 3;
})().catch((error) => {
  console.error(`Milestone 4.2 content benchmark failed without external effects: ${error.message}`);
  process.exitCode = 1;
});
