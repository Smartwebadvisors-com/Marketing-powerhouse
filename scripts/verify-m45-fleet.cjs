#!/usr/bin/env node
/* Repeatable isolated Milestone 4.5 Fleet verification. Uses only loopback fictional fixtures; no live data, spending or external inference. */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { spawn } = require("node:child_process");

function compact(value) { return String(value || "").trim(); }
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function request(port, method, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body == null ? null : JSON.stringify(body);
    const req = http.request({ hostname: "127.0.0.1", port, path: route, method, headers: { ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.setTimeout(10000, () => req.destroy(new Error(`timeout ${method} ${route}`)));
    if (payload) req.write(payload);
    req.end();
  });
}
function json(res) { try { return JSON.parse(res.body.toString("utf8")); } catch { return {}; } }
function cookiePair(res) { const raw = res.headers["set-cookie"]; const line = Array.isArray(raw) ? raw[0] : raw; return line ? line.split(";")[0] : ""; }
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function waitForServer(port, child, attempts = 80) {
  for (let index = 0; index < attempts; index += 1) {
    if (child.exitCode != null) throw new Error(`server exited early with ${child.exitCode}`);
    try {
      const res = await request(port, "GET", "/api/fleet-ai/status");
      if (res.status) return;
    } catch { /* starting */ }
    await sleep(150);
  }
  throw new Error("server did not start");
}
async function runWorker(root, serverPort, modelPort, workerToken) {
  const env = {
    ...process.env,
    MP_FLEET_SERVER_URL: `http://127.0.0.1:${serverPort}`,
    MP_MODEL_ENDPOINT: `http://127.0.0.1:${modelPort}/api/generate`,
    MP_MODEL_NAME: "qwen2.5:7b-instruct",
    FLEET_AI_WORKER_TOKEN: workerToken,
    FLEET_AI_WORKER_ID: "m45-windows-verification-worker",
    FLEET_AI_QUEUE_PATH: path.join(root, "fleet-ai-queue.json"),
    MP_PRIVATE_PILOT: "1",
    FLEET_AI_WORKER_VERBOSE: "1",
  };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, "fleet-ai-worker.cjs"), "--once"], { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), 45000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (status) => {
      clearTimeout(timer);
      const result = { status, stdout, stderr };
      console.log(`worker exit=${status} stdout=${compact(stdout)} stderr=${compact(stderr)}`);
      resolve(result);
    });
  });
}

async function main() {
  const root = process.env.M45_VERIFY_ROOT ? path.resolve(process.env.M45_VERIFY_ROOT) : fs.mkdtempSync(path.join(os.tmpdir(), "m45-fleet-verify-"));
  fs.mkdirSync(root, { recursive: true });
  const reportPath = path.join(root, "m45-fleet-verification-report.json");
  const checks = [];
  const artifacts = { root, reportPath, requests: [], modelCalls: [] };
  const check = (id, pass, detail) => { console.log(`${pass ? "PASS" : "FAIL"} ${id}: ${compact(detail)}`); checks.push({ id, status: pass ? "pass" : "fail", detail: compact(detail) }); };
  const appPort = await freePort();
  const fixturePort = await freePort();
  const deadPort = await freePort();
  const workerToken = `m45-fixture-${Date.now().toString(36)}`;
  const state = { directoryFailures: 1, modelMode: "offline" };
  const longHome = `${"<p>Reliable fictional plumbing for Demo County homes. We explain services and maintenance plainly.</p>".repeat(18)}<a href="/contact">Contact us</a><a href="/login">Login</a><a href="http://127.0.0.8/offsite">Offsite</a>`;
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${fixturePort}`);
    artifacts.requests.push({ at: new Date().toISOString(), path: url.pathname, method: req.method });
    fs.writeFileSync(path.join(root, "fixture-requests.json"), JSON.stringify(artifacts.requests, null, 2));
    const send = (status, type, text) => { res.writeHead(status, { "content-type": type }); res.end(text); };
    if (url.pathname === "/robots.txt") return send(404, "text/plain", "not found");
    if (url.pathname === "/directory.csv") {
      if (state.directoryFailures > 0) { state.directoryFailures -= 1; return send(500, "text/csv", "temporary fictional failure"); }
      return send(200, "text/csv", `name,industry,servicearea,website,email,fact,observedat\nRiverbend Verify Plumbing,Home Services,Demo County,http://127.0.0.1:${fixturePort}/riverbend-home,owner@riverbendverify.example,The directory row links the public website but needs retrieval.,2026-02-02\n`);
    }
    if (url.pathname === "/riverbend-home") return send(200, "text/html", `<html><body>${longHome}</body></html>`);
    if (url.pathname === "/contact") return send(200, "text/html", `<html><body><h1>Contact</h1>${"<p>Service detail and customer reassurance.</p>".repeat(35)}<p>Request a call for a plumbing estimate.</p></body></html>`);
    if (url.pathname === "/api/tags") {
      if (state.modelMode === "offline") return send(503, "application/json", JSON.stringify({ error: "fictional offline model" }));
      return send(200, "application/json", JSON.stringify({ models: [{ name: "qwen2.5:7b-instruct" }] }));
    }
    if (url.pathname === "/api/generate" && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        artifacts.modelCalls.push({ at: new Date().toISOString(), body: body.slice(0, 4000) });
        if (state.modelMode === "invalid") return send(200, "application/json", JSON.stringify({ response: "{\"selectedRowId\":\"invented\"}" }));
        send(200, "application/json", JSON.stringify({ response: "{\"abstainReasonId\":\"insufficient-confidence\"}" }));
      });
      return;
    }
    return send(404, "text/plain", "not found");
  });
  await new Promise((resolve) => fixture.listen(fixturePort, "127.0.0.1", resolve));

  const env = {
    ...process.env,
    PORT: String(appPort),
    BIZDEV_DATA_PATH: path.join(root, "business-development.json"),
    FLEET_AI_QUEUE_PATH: path.join(root, "fleet-ai-queue.json"),
    STUDIO_PASSWORD: "m45-fixture-password",
    STUDIO_AUTH_REQUIRED: "1",
    FLEET_AI_WORKER_TOKEN: workerToken,
    MP_PRIVATE_PILOT: "1",
  };
  delete env.MP_ALLOW_LIVE_PROSPECT_RETRIEVAL;
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  fs.writeFileSync(path.join(root, "server.env.redacted.json"), JSON.stringify({ PORT: appPort, fixturePort, privatePilot: true, secrets: "redacted" }, null, 2));
  child.stdout.on("data", (data) => fs.appendFileSync(path.join(root, "server.log"), data));
  child.stderr.on("data", (data) => fs.appendFileSync(path.join(root, "server.log"), data));
  try {
    await waitForServer(appPort, child);
    const login = await request(appPort, "POST", "/api/login", { password: "m45-fixture-password" });
    const headers = { Cookie: cookiePair(login) };
    check("operator-auth", login.status === 200 && Boolean(headers.Cookie), `login HTTP ${login.status}`);
    const preflightInitial = json(await request(appPort, "GET", "/api/bizdev/prospect-discovery/preflight", null, headers)).preflight;
    check("preflight-diagnostics-present", Boolean(preflightInitial && Array.isArray(preflightInitial.checks) && preflightInitial.diagnostics), `initial status=${preflightInitial?.status || "missing"}`);

    const config = {
      enabled: true,
      operatorApproved: true,
      targetIndustries: ["Home Services"],
      serviceArea: "Demo County",
      retrieveWebsites: true,
      maxRowsPerSource: 5,
      maxPagesPerSite: 3,
      maxRetrievalSeconds: 20,
      minRequestIntervalMs: 0,
      approvedSources: [{ id: "verify-directory", label: "Isolated verification directory", type: "directory-feed", url: `http://127.0.0.1:${fixturePort}/directory.csv`, format: "csv", enabled: true, permissionConfirmed: true, operatorApproved: true, maxRows: 5, retrieveWebsites: true }],
    };
    const firstPreview = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/preview", { config }, headers));
    check("preview-queues-real-worker-jobs", firstPreview.ok === true && firstPreview.queuedJobs.length >= 1 && firstPreview.offline === true, `queued=${firstPreview.queuedJobs?.length || 0}; offline=${firstPreview.offline}`);

    const disconnected = await runWorker(root, deadPort, fixturePort, workerToken);
    check("worker-control-disconnect-safe", disconnected.status !== 0 && /poll failed|worker control poll failed|ECONNREFUSED/i.test(`${disconnected.stdout}\n${disconnected.stderr}`), `disconnect exit=${disconnected.status}`);

    await request(appPort, "POST", "/api/fleet-ai/pause", {}, headers);
    const pausedRun = await runWorker(root, appPort, fixturePort, workerToken);
    const pausedQueue = json(await request(appPort, "GET", "/api/fleet-ai/status", null, headers));
    check("queue-pause-blocks-leasing", pausedRun.status === 0 && pausedQueue.paused === true, `paused worker exit=${pausedRun.status}; queue paused=${pausedQueue.paused}`);
    await request(appPort, "POST", "/api/fleet-ai/resume", {}, headers);

    const failedRun = await runWorker(root, appPort, fixturePort, workerToken);
    const queueAfterFailure = json(await request(appPort, "GET", "/api/fleet-ai/status", null, headers));
    const retrievalAfterFailure = (queueAfterFailure.recentJobs || []).find((job) => job.type === "prospect-source-retrieval");
    check("source-failure-completes-as-retryable", retrievalAfterFailure?.status === "queued" && retrievalAfterFailure?.attempts === 1 && /Source returned HTTP 500/.test(retrievalAfterFailure?.error || ""), `first retrieval exit=${failedRun.status}; job=${retrievalAfterFailure?.status}/${retrievalAfterFailure?.attempts}`);
    await sleep(2200);
    const retryRun = await runWorker(root, appPort, fixturePort, workerToken);
    const queueAfterRetry = json(await request(appPort, "GET", "/api/fleet-ai/status", null, headers));
    const retrievalAfterRetry = (queueAfterRetry.recentJobs || []).find((job) => job.type === "prospect-source-retrieval");
    check("worker-retry-recovers-source", retryRun.status === 0 && retrievalAfterRetry?.status === "succeeded", `retry exit=${retryRun.status}; job=${retrievalAfterRetry?.status}`);

    const retrievedPreview = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/preview", { config }, headers));
    const row = (retrievedPreview.rows || []).find((item) => item.name === "Riverbend Verify Plumbing");
    const rowText = JSON.stringify(row || {});
    check("actual-discovery-through-website-research", retrievedPreview.ok === true && row && row.websitePages >= 2 && /customer action/.test(rowText) && row.nextActionKey === "review-opportunity", `pages=${row?.websitePages}; action=${row?.nextActionKey}`);
    check("no-login-or-offsite-retrieval", !artifacts.requests.some((item) => item.path === "/login") && !artifacts.requests.some((item) => item.path === "/offsite"), `fixture requests=${artifacts.requests.length}`);

    state.modelMode = "online";
    const enrichmentRun = await runWorker(root, appPort, fixturePort, workerToken);
    const modelBody = artifacts.modelCalls.map((item) => item.body).join("\n");
    check("local-model-identity-and-optional-enrichment", enrichmentRun.status === 0 && artifacts.modelCalls.length >= 1 && /qwen2\.5:7b-instruct/.test(modelBody), `worker exit=${enrichmentRun.status}; local model calls=${artifacts.modelCalls.length}`);
    const enrichedPreview = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/preview", { config }, headers));
    check("valid-abstention-keeps-deterministic-fallback", ["abstained", "queued", "invalid"].includes(enrichedPreview.aiInference?.status) && enrichedPreview.aiInference?.externalInference === false && enrichedPreview.aiInference?.paidApi === false, `AI=${enrichedPreview.aiInference?.status}; external=${enrichedPreview.aiInference?.externalInference}`);

    const beforeImport = json(await request(appPort, "GET", "/api/bizdev", null, headers));
    const importResponse = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/import", { revision: beforeImport.revision, config, candidates: retrievedPreview.rows, keys: [row.key] }, headers));
    const importedOrg = (importResponse.workspace?.organizations || []).find((item) => item.name === "Riverbend Verify Plumbing");
    const importedEvidence = (importResponse.workspace?.evidence || []).filter((item) => item.organizationId === importedOrg?.id);
    check("selected-row-imports-with-provenance-qualification", importResponse.imported?.length === 1 && importedOrg && importedOrg.researchPriorityScore >= 80 && importedEvidence.length >= 1 && importedEvidence.every((item) => item.sourceUrl && item.observedAt && item.evidenceProvenance), `imported=${importResponse.imported?.length || 0}; evidence=${importedEvidence.length}; score=${importedOrg?.researchPriorityScore}`);
    const repeatWorkspace = json(await request(appPort, "GET", "/api/bizdev", null, headers));
    const repeatImport = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/import", { revision: repeatWorkspace.revision, config, candidates: retrievedPreview.rows, keys: [row.key] }, headers));
    check("repeat-selected-import-is-duplicate-not-copied", repeatImport.imported?.length === 0 && /duplicate/.test((repeatImport.skipped || []).map((item) => item.reason).join(" ")), `repeat imported=${repeatImport.imported?.length || 0}; skipped=${(repeatImport.skipped || []).map((item) => item.reason).join("|")}`);


    const preflightFinal = json(await request(appPort, "GET", "/api/bizdev/prospect-discovery/preflight", null, headers)).preflight;
    const preflightText = JSON.stringify(preflightFinal || {});
    check("preflight-worker-model-ready", preflightFinal && preflightFinal.diagnostics.retrievalWorkerCount >= 1 && preflightFinal.diagnostics.structuredWorkerCount >= 1 && preflightFinal.diagnostics.modelNames.includes("qwen2.5:7b-instruct"), `status=${preflightFinal?.status}; retrieval=${preflightFinal?.diagnostics?.retrievalWorkerCount}; structured=${preflightFinal?.diagnostics?.structuredWorkerCount}`);
    const workerRow = (preflightFinal?.diagnostics?.workers || []).find((worker) => worker.workerId === "m45-windows-verification-worker");
    check("worker-registration-heartbeat-last-success", Boolean(workerRow && workerRow.registeredAt && workerRow.heartbeatStatus === "fresh" && workerRow.lastSuccessAt && workerRow.actualModelUsed === "qwen2.5:7b-instruct"), `registered=${workerRow?.registeredAt || "missing"}; heartbeat=${workerRow?.heartbeatStatus}; success=${workerRow?.lastSuccessAt || "none"}; model=${workerRow?.actualModelUsed}`);
    check("preflight-redacts-secrets", !preflightText.includes(workerToken) && !preflightText.includes(String(appPort)) && !preflightText.includes(String(fixturePort)), "no token or local endpoint values in preflight JSON");
    const audit = json(await request(appPort, "GET", "/api/bizdev/prospect-discovery/audit", null, headers));
    check("audit-no-paid-or-external", audit.activation?.privatePilot === true && audit.activation?.liveEnabled === false && (audit.jobs || []).every((job) => job.paidApi === false && job.externalProvider === false), `jobs=${audit.jobs?.length || 0}; live=${audit.activation?.liveEnabled}`);
  } finally {
    child.kill("SIGTERM");
    fixture.close();
  }
  const passed = checks.filter((item) => item.status === "pass").length;
  const report = { generatedAt: new Date().toISOString(), result: checks.every((item) => item.status === "pass") ? "pass" : "fail", passed, total: checks.length, boundary: "isolated loopback fictional verification only; does not verify real Fleet, real Qwen quality or public data", checks, artifacts };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ result: report.result, passed, total: checks.length, reportPath }, null, 2));
  if (report.result !== "pass") process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
