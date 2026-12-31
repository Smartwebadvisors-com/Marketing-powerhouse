#!/usr/bin/env node
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const delivery = require("../server/outreachDelivery");
const { emptyState } = require("../server/bizdevStore");
const { validateProspectDiscoverySetup } = require("../server/prospectDiscovery");
const { emptyQueue, enqueueJob, leaseJob, recoverExpiredLeases } = require("../server/fleetAiQueue");

const checks = [];
function check(name, condition, detail = "") {
  checks.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}
function run(command, args, env = {}) {
  const result = spawnSync(command, args, { cwd: path.join(__dirname, ".."), env: { ...process.env, CI: "true", ...env }, encoding: "utf8", timeout: 240000 });
  return { status: result.status, error: result.error, output: `${result.stdout || ""}\n${result.stderr || ""}` };
}
function runNpm(args, env = {}) {
  const npmCli = process.env.npm_execpath;
  if (npmCli && fs.existsSync(npmCli) && /npm-cli\.js$/i.test(npmCli)) return run(process.execPath, [npmCli, ...args], env);
  return run(process.platform === "win32" ? "npm.cmd" : "npm", args, env);
}


async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "m53-adapter-verify-"));
  const m45 = run(process.execPath, [path.join(__dirname, "verify-m45-fleet.cjs")]);
  check("fixture-directory-worker-model-end-to-end", m45.status === 0 && /"passed": 17/.test(m45.output) && /worker-registration-heartbeat-last-success/.test(m45.output), m45.status === 0 ? "actual worker process, fixture directory/sites, controlled model endpoint, offline/retry/pause and heartbeat verified" : `harness failed status=${m45.status}; ${m45.error?.message || m45.output.slice(-300)}`);

  const m52 = run(process.execPath, [path.join(__dirname, "verify-m52-supervised-email.cjs")]);
  check("smtp-inbox-provider-events-end-to-end", m52.status === 0 && /13\/13 checks passed/.test(m52.output), m52.status === 0 ? "isolated SMTP inbox, exact-copy send, duplicate block, reply/opt-out webhook verified" : `harness failed status=${m52.status}; ${m52.error?.message || m52.output.slice(-300)}`);

  const evidenceTests = runNpm(["test", "--", "--runInBand", "--watchAll=false", "src/m53EvidenceInvitation.test.js", "src/fleetAiQueue.test.js", "src/fleetAiWorker.test.js", "src/supervisedDeliveryM51.test.js", "src/supervisedEmailTransportM52.test.js", "src/prospectPilotM44.test.js", "src/prospectVerificationM45.test.js"]);
  check("adapter-unit-regressions", evidenceTests.status === 0, evidenceTests.status === 0 ? "manual evidence/invitation, worker registration, AUTH PLAIN/LOGIN, kill switch, discovery import/report and delivery gates verified" : `unit harness failed status=${evidenceTests.status}; ${evidenceTests.error?.message || evidenceTests.output.slice(-300)}`);

  const privateEnv = {
    MP_PRIVATE_PILOT: "1",
    MP_OUTREACH_DELIVERY_ENABLED: "1",
    MP_OUTREACH_DELIVERY_ACTIVATION: delivery.ACTIVATION_PHRASE,
    MP_OUTREACH_SENDER_EMAIL: "larry@smartwebadvisors.example",
    MP_OUTREACH_SENDER_NAME: "Larry",
    MP_OUTREACH_MOCK_OUTBOX_PATH: path.join(root, "mock.jsonl"),
    MP_OUTREACH_SMTP_HOST: "127.0.0.1",
    MP_OUTREACH_SMTP_PORT: "2525",
    MP_OUTREACH_SMTP_STARTTLS: "0",
  };
  const readiness = delivery.deliveryReadiness(emptyState(), privateEnv);
  check("production-capable-smtp-exposed-but-private-external-blocked", readiness.externalDeliveryImplemented === true && readiness.externalDeliveryPermittedInCurrentMode === false && readiness.adapterCapability.includes("production-capable-smtp"), `${readiness.adapterCapability}; permitted=${readiness.externalDeliveryPermittedInCurrentMode}`);
  const killed = delivery.deliveryReadiness(emptyState(), { ...privateEnv, MP_OUTREACH_KILL_SWITCH: "1" });
  check("explicit-delivery-kill-switch", killed.deliverable === false && killed.killSwitchActive === true && killed.checks.find((item) => item.id === "kill-switch")?.status === "blocked", "kill switch blocks even configured delivery");

  const invalid = validateProspectDiscoverySetup({ enabled: true, operatorApproved: true, targetIndustries: ["Home Services"], serviceArea: "Demo County", approvedSources: [{ id: "bad", label: "Bad", type: "directory-feed", url: "https://directory.example/feed.csv", format: "csv", enabled: true, permissionConfirmed: false, operatorApproved: false }] }, { privatePilot: true });
  check("invalid-source-setup-fails-closed", invalid.join(" ").includes("source permission") && invalid.join(" ").includes("operator source approval"), invalid.slice(0, 2).join("; "));

  const queue = emptyQueue();
  const job = enqueueJob(queue, { type: "prospect-source-retrieval", capability: "prospect-evidence-retrieval", payload: { fixture: true }, maxAttempts: 2 }, "2026-02-03T14:00:00.000Z").job;
  leaseJob(queue, { workerId: "stale-worker", capabilities: ["prospect-evidence-retrieval"] }, "2026-02-03T14:01:00.000Z", 1000);
  const recovered = recoverExpiredLeases(queue, "2026-02-03T14:01:03.000Z");
  check("stale-worker-lease-recovers-without-duplicates", recovered === 1 && job.status === "queued" && !job.workerId && queue.jobs.filter((item) => item.idempotencyKey === job.idempotencyKey).length === 1, `recovered=${recovered}; status=${job.status}`);

  const ui = fs.readFileSync(path.join(__dirname, "..", "src", "BusinessDevelopment.js"), "utf8");
  check("import-selection-counts-inline-feedback-implemented", ui.includes("Select all importable rows") && ui.includes("prospect-import-feedback") && ui.includes("of {prospectPreview.rows.length} preview row(s) selected") && ui.includes("Import approved rows ({"), "selection/counts/feedback visible beside preview results");
  const workerSource = fs.readFileSync(path.join(__dirname, "fleet-ai-worker.cjs"), "utf8");
  const queueSource = fs.readFileSync(path.join(__dirname, "..", "server", "fleetAiQueue.js"), "utf8");
  check("worker-heartbeat-registration-and-live-double-switch-implemented", workerSource.includes("/api/fleet-ai/worker/heartbeat") && workerSource.includes("MP_ALLOW_LIVE_PROSPECT_RETRIEVAL") && workerSource.includes("MP_LIVE_DISCOVERY_ENABLED") && queueSource.includes("worker-registered") && queueSource.includes("upsertWorkerHeartbeat"), "explicit heartbeat endpoint, registration audit and dual live switches present");
  const storeSource = fs.readFileSync(path.join(__dirname, "..", "server", "bizdevStore.js"), "utf8");
  check("provider-and-discovery-adapter-security-labels", storeSource.includes("timingSafeEqual") && storeSource.includes("production-capable-fleet-worker-retrieval-disabled-by-default") && storeSource.includes("workerLiveSwitchRequired"), "token comparison constant-time; adapter capability/defaults explicit");

  const passed = checks.filter((item) => item.pass).length;
  const report = { generatedAt: new Date().toISOString(), result: checks.every((item) => item.pass) ? "pass" : "fail", passed, total: checks.length, boundary: "isolated fictional loopback verification only; production-capable adapters remain disabled by default and real public sources/providers/Fleet/Qwen are unverified", checks };
  const reportPath = path.join(root, "m53-adapter-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ result: report.result, passed, total: checks.length, reportPath }, null, 2));
  if (report.result !== "pass") process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
