#!/usr/bin/env node
/* Isolated Milestone 5.4 verification: fixture-only discovery, worker retrieval, consulting quality and copy controls. */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { spawn, spawnSync } = require("node:child_process");
const { buildPdfBuffer } = require("../server/assessmentExport");

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function compact(value) { return String(value || "").replace(/\s+/g, " ").trim(); }
function request(port, method, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body == null ? null : JSON.stringify(body);
    const req = http.request({ hostname: "127.0.0.1", port, path: route, method, headers: { ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.setTimeout(12000, () => req.destroy(new Error(`timeout ${method} ${route}`)));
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
async function waitForServer(port, child) {
  for (let index = 0; index < 90; index += 1) {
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
    FLEET_AI_WORKER_ID: "m54-fixture-worker",
    FLEET_AI_QUEUE_PATH: path.join(root, "fleet-ai-queue.json"),
    MP_PRIVATE_PILOT: "1",
    MP_BIZDEV_FIXTURES_ENABLED: "1",
    FLEET_AI_WORKER_VERBOSE: "1",
  };
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, "fleet-ai-worker.cjs"), "--once"], { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), 55000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
  });
}

async function main() {
  const root = process.env.M54_VERIFY_ROOT ? path.resolve(process.env.M54_VERIFY_ROOT) : fs.mkdtempSync(path.join(os.tmpdir(), "m54-live-quality-"));
  fs.mkdirSync(root, { recursive: true });
  const reportPath = path.join(root, "m54-verification-report.json");
  const checks = [];
  const artifacts = { root, reportPath, modelCalls: [] };
  const check = (id, pass, detail = "") => { console.log(`${pass ? "PASS" : "FAIL"} ${id}: ${compact(detail)}`); checks.push({ id, status: pass ? "pass" : "fail", detail: compact(detail) }); };
  const appPort = await freePort();
  const modelPort = await freePort();
  const workerToken = `m54-fixture-${Date.now().toString(36)}`;

  const model = http.createServer((req, res) => {
    if (req.url === "/api/tags") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ models: [{ name: "qwen2.5:7b-instruct" }] }));
      return;
    }
    if (req.url === "/api/generate" && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        artifacts.modelCalls.push({ at: new Date().toISOString(), body: body.slice(0, 2000) });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ model: "qwen2.5:7b-instruct", response: "{\"abstainReasonId\":\"insufficient-confidence\"}", done: true }));
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => model.listen(modelPort, "127.0.0.1", resolve));

  const env = {
    ...process.env,
    PORT: String(appPort),
    BIZDEV_DATA_PATH: path.join(root, "business-development.json"),
    FLEET_AI_QUEUE_PATH: path.join(root, "fleet-ai-queue.json"),
    STUDIO_PASSWORD: "m54-fixture-password",
    STUDIO_AUTH_REQUIRED: "1",
    FLEET_AI_WORKER_TOKEN: workerToken,
    MP_PRIVATE_PILOT: "1",
    MP_BIZDEV_FIXTURES_ENABLED: "1",
  };
  delete env.MP_ALLOW_LIVE_PROSPECT_RETRIEVAL;
  delete env.MP_LIVE_DISCOVERY_ENABLED;
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (data) => fs.appendFileSync(path.join(root, "server.log"), data));
  child.stderr.on("data", (data) => fs.appendFileSync(path.join(root, "server.log"), data));
  try {
    await waitForServer(appPort, child);
    const login = await request(appPort, "POST", "/api/login", { password: "m54-fixture-password" });
    const headers = { Cookie: cookiePair(login) };
    check("operator-auth-and-fixture-directory", login.status === 200 && Boolean(headers.Cookie), `login=${login.status}`);
    const csv = await request(appPort, "GET", "/api/bizdev-fixtures/allentown/directory.csv", null, headers);
    check("local-allentown-fixture-serves-three-fictional-rows", csv.status === 200 && (csv.body.toString().match(/Allentown PA/g) || []).length === 3 && csv.body.toString().includes("127.0.0.1"), `csv=${csv.status}`);

    const config = {
      enabled: true,
      operatorApproved: true,
      targetIndustries: ["Handyman"],
      serviceArea: "Allentown PA",
      retrieveWebsites: true,
      maxRowsPerSource: 3,
      maxPagesPerSite: 3,
      maxRetrievalSeconds: 20,
      minRequestIntervalMs: 0,
      approvedSources: [{ id: "local-allentown-fixture-directory", label: "Local fictional Allentown fixture directory", type: "directory-feed", url: `http://127.0.0.1:${appPort}/api/bizdev-fixtures/allentown/directory.csv`, format: "csv", enabled: true, permissionConfirmed: true, operatorApproved: true, maxRows: 3, retrieveWebsites: true }],
    };
    const firstPreview = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/preview", { config }, headers));
    check("fixture-preview-queues-worker-truthfully", firstPreview.ok === true && firstPreview.offline === true && firstPreview.queuedJobs.length >= 1, `offline=${firstPreview.offline}; queued=${firstPreview.queuedJobs?.length || 0}`);
    const workerRun = await runWorker(root, appPort, modelPort, workerToken);
    const queueAfter = json(await request(appPort, "GET", "/api/fleet-ai/status", null, headers));
    const sourceJob = (queueAfter.recentJobs || []).find((job) => job.type === "prospect-source-retrieval");
    check("actual-worker-completes-fixture-retrieval", workerRun.status === 0 && sourceJob?.status === "succeeded", `worker=${workerRun.status}; job=${sourceJob?.status}; err=${sourceJob?.error || ""}`);

    const preview = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/preview", { config }, headers));
    const rows = preview.rows || [];
    const facts = rows.map((row) => JSON.stringify(row.evidence || [])).join("\n");
    check("three-fixture-rows-retrieve-website-evidence", preview.ok === true && rows.length === 3 && rows.every((row) => row.websiteRetrievalStatus === "retrieved" && row.websitePages >= 2), rows.map((row) => `${row.name}:${row.websiteRetrievalStatus}:${row.websitePages || 0}`).join(";"));
    check("fixture-evidence-maps-to-specific-consulting-patterns", /service type or qualification/.test(facts) && /after-hours intake/.test(facts) && /separate quote paths/.test(facts), "service-type, after-hours and repair/remodel evidence present");
    check("queue-results-distinguish-retrieved-manual-hypothesis-and-intent", rows.every((row) => row.buyerIntent === "unknown" && row.contactPermission !== "marketing-consent") && /Directory listing only/.test(facts), `intent=${[...new Set(rows.map((row) => row.buyerIntent))].join(",")}`);

    const keys = rows.filter((row) => row.importable).map((row) => row.key);
    const workspace = json(await request(appPort, "GET", "/api/bizdev", null, headers));
    const imported = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/import", { config, candidates: rows, keys, revision: workspace.revision }, headers));
    artifacts.importRows = rows.map((row) => ({ name: row.name, key: row.key, importable: row.importable, errors: row.errors, duplicate: row.duplicate, duplicateReason: row.duplicateReason }));
    artifacts.importKeys = keys;
    artifacts.importResponse = { imported: imported.imported, skipped: imported.skipped, error: imported.error };
    const workspaceAfter = imported.workspace || {};
    const duplicate = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/import", { config, candidates: rows, keys, revision: workspaceAfter.revision }, headers));
    check("selected-imports-and-repeat-dedupe", imported.imported?.length === 3 && (duplicate.skipped || []).filter((item) => /duplicate|already in pipeline/.test(item.reason || "")).length >= 3 && (duplicate.imported || []).length === 0, `keys=${keys.length}; imported=${imported.imported?.length}; skipped=${(imported.skipped || []).map((item) => `${item.key}:${item.reason}`).join("|")}; repeatImported=${duplicate.imported?.length}`);

    const manualConfig = { ...config, approvedSources: [{ id: "manual-example", label: "Manual .example rows", type: "manual-csv", format: "csv", inlineContent: "name,industry,servicearea,website,email,fact,observedat\nDemo Example Co,Handyman,Allentown PA,https://demo-example.example,owner@demo-example.example,Manual observation only.,2026-12-30", enabled: true, permissionConfirmed: true, operatorApproved: true, maxRows: 1, retrieveWebsites: true }] };
    const beforeJobs = json(await request(appPort, "GET", "/api/fleet-ai/status", null, headers)).totalJobs || 0;
    const manualPreview = json(await request(appPort, "POST", "/api/bizdev/prospect-discovery/preview", { config: manualConfig }, headers));
    const afterJobs = json(await request(appPort, "GET", "/api/fleet-ai/status", null, headers)).totalJobs || 0;
    check("demo-example-domain-skipped-before-queue", manualPreview.rows?.[0]?.websiteRetrievalStatus === "skipped-demo-domain" && afterJobs - beforeJobs <= 1, `status=${manualPreview.rows?.[0]?.websiteRetrievalStatus}; jobDelta=${afterJobs - beforeJobs}`);

    const bizdev = await import("../src/bizdevLogic.js");
    const actionChecks = [
      [/service type or qualification/, /Test a service-type selector/, /Other/],
      [/after-hours intake/, /Test an after-hours intake path/, /after-hours/],
      [/separate quote paths/, /Test distinct repair and remodel quote paths/, /repair and remodel/],
    ];
    const generatedReviews = [];
    const actionResults = actionChecks.map(([evidencePattern, titlePattern, detailPattern]) => {
      const org = (workspaceAfter.organizations || []).find((item) => (workspaceAfter.evidence || []).some((ev) => ev.organizationId === item.id && evidencePattern.test(ev.fact || "")));
      if (!org) return false;
      const scoped = { ...workspaceAfter, evidence: (workspaceAfter.evidence || []).filter((ev) => ev.organizationId === org.id) };
      const review = bizdev.complimentaryReview(scoped, org);
      generatedReviews.push({ org, review });
      return titlePattern.test(review.action?.title || "") && detailPattern.test(review.action?.description || "") && /30 days/.test(review.action?.measure || "") && !/near the top|prominent|first screen/i.test(review.action?.description || "");
    });
    check("imported-evidence-produces-practical-tracked-actions", actionResults.every(Boolean), actionResults.join(","));
    const pdfChecks = [];
    for (const item of generatedReviews) {
      const pdf = await buildPdfBuffer(item.review);
      const pages = (pdf.toString("latin1").match(/\/Type \/Page(?!s)/g) || []).length;
      const reportText = JSON.stringify(item.review.clientDocument?.blocks || []);
      pdfChecks.push(pages === 1 && !/The does not ask|The separate quote paths/i.test(reportText) && bizdev.estimateComplimentaryCapacity(item.review.clientDocument).exceedsCapacity !== true);
    }
    check("complimentary-reports-grammatical-one-page-pdfs", generatedReviews.length === 3 && pdfChecks.every(Boolean), `reports=${generatedReviews.length}; checks=${pdfChecks.join(",")}`);

    const comparison = spawnSync(process.execPath, [path.join(__dirname, "check-m54-qwen-comparison.cjs"), `--report=${path.join(root, "qwen-comparison.json")}`], { cwd: path.join(__dirname, ".."), env: { ...process.env, MP_COMPARE_REAL_QWEN: "0" }, encoding: "utf8", timeout: 240000 });
    const comparisonReport = JSON.parse(fs.readFileSync(path.join(root, "qwen-comparison.json"), "utf8"));
    check("qwen-comparison-proposed-accepted-failures-labeled", comparison.status === 0 && comparisonReport.simulatedModelTest === true && comparisonReport.results.some((item) => item.acceptedContribution) && comparisonReport.results.some((item) => item.fallbackUsed) && comparisonReport.results.every((item) => item.plainEnglish), `${comparison.status}; simulated=${comparisonReport.simulatedModelTest}; cases=${comparisonReport.results.length}`);

    const audit = json(await request(appPort, "GET", "/api/bizdev/prospect-discovery/audit", null, headers));
    check("redacted-audit-shows-live-switches-off", audit.activation?.serverLiveSwitchConfigured === false && audit.activation?.workerLiveSwitchRequired === true && audit.activation?.liveEnabled === false, `live=${audit.activation?.liveEnabled}; serverSwitch=${audit.activation?.serverLiveSwitchConfigured}`);
  } finally {
    child.kill("SIGTERM");
    model.close();
  }
  const passed = checks.filter((item) => item.status === "pass").length;
  const report = { generatedAt: new Date().toISOString(), result: checks.every((item) => item.status === "pass") ? "pass" : "fail", passed, total: checks.length, boundary: "isolated fictional loopback verification only; live public retrieval, external sends and real Qwen quality remain inactive/unverified", artifacts, checks };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ result: report.result, passed, total: checks.length, reportPath }, null, 2));
  if (report.result !== "pass") process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
