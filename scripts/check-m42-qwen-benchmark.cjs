#!/usr/bin/env node
/* Opt-in local Windows benchmark wrapper. Runs no downloads and no external inference.
   Requires already-installed loopback models and MP/BGA private package configuration. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { countValidAbstentions } = require("./benchmarkMetrics");

const models = (process.env.MP_BENCHMARK_MODELS || "qwen2.5:7b-instruct,qwen2.5:14b-instruct").split(",").map((item) => item.trim()).filter(Boolean);
const endpoint = process.env.MP_MODEL_ENDPOINT || "http://127.0.0.1:11434/api/generate";
if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|::1)(?::\d+)?\//i.test(endpoint)) {
  console.error("MP_MODEL_ENDPOINT must be loopback; this benchmark never sends private evidence externally.");
  process.exit(2);
}
const aggregate = { generatedAt: new Date().toISOString(), endpoint, models: [], scope: "opt-in local-only Milestone 4.2 Qwen benchmark: two runs per business per sparse/rich evidence level for each installed model; no downloads or external inference" };
let failed = false;
for (const model of models) {
  const reportPath = path.join(os.tmpdir(), `m42-qwen-${model.replace(/[^a-z0-9]+/gi, "-")}-${Date.now()}.json`);
  const env = { ...process.env, MP_MODEL_ENDPOINT: endpoint, MP_MODEL_NAME: model, MP_MODEL_CONFIG_PATH: path.join(os.tmpdir(), `missing-mp-model-config-${Date.now()}.json`) };
  const run = spawnSync(process.execPath, [path.join(__dirname, "check-m27-qwen-benchmark.cjs"), `--report=${reportPath}`], { env, encoding: "utf8", timeout: 1000 * 60 * 30 });
  let report = null;
  try { report = JSON.parse(fs.readFileSync(reportPath, "utf8")); } catch { report = null; }
  const results = Array.isArray(report?.results) ? report.results : [];
  aggregate.models.push({
    model,
    exitCode: run.status,
    runs: results.length,
    realLoopbackInferenceExecuted: results.filter((item) => item.realLoopbackInferenceExecuted).length,
    formatCompatible: results.filter((item) => item.formatCompatible).length,
    semanticallyValid: results.filter((item) => item.semanticallyValid).length,
    accepted: results.filter((item) => item.actuallyUsed).length,
    validAbstentions: countValidAbstentions(results),
    clientVisibleAddedValue: results.filter((item) => item.clientVisibleAddedValue).length,
    deterministicClientValue: results.filter((item) => item.deterministicClientValue).length,
    meanLatencySeconds: results.length ? results.reduce((sum, item) => sum + Number(item.latencySeconds || 0), 0) / results.length : 0,
    repeatability: results.length === 8 ? "two fixed-seed runs per business per evidence level" : "incomplete",
    error: run.error ? run.error.message : (run.status !== 0 ? String(run.stderr || "").slice(-1000) : ""),
  });
  if (run.status !== 0 || results.length !== 8 || results.some((item) => !item.realLoopbackInferenceExecuted || !item.formatCompatible || !item.semanticallyValid)) failed = true;
}
const out = process.argv.find((arg) => arg.startsWith("--report="));
if (out) fs.writeFileSync(out.slice("--report=".length), JSON.stringify(aggregate, null, 2));
console.log(JSON.stringify(aggregate, null, 2));
if (failed) process.exitCode = 3;
