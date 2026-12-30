#!/usr/bin/env node
/* Milestone 5.0 launch-readiness verification on disposable fictional data. Never deploys, publishes, activates or uses live providers. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const net = require("net");
const { spawn, spawnSync } = require("child_process");

const repo = path.join(__dirname, "..");
const root = process.env.M50_VERIFY_ROOT || fs.mkdtempSync(path.join(os.tmpdir(), "m50-launch-"));
fs.mkdirSync(root, { recursive: true });
const dataFile = path.join(root, "business-development.json");
const queueFile = path.join(root, "fleet-ai-queue.json");
const reportPath = path.join(root, "m50-launch-readiness-report.json");
const password = "m50-fixture-password-not-real";
const workerToken = "m50-fixture-worker-token-not-real";
const modelEndpoint = "http://127.0.0.1:11434/api/generate";
const checks = [];
function check(id, pass, detail = "") {
  checks.push({ id, status: pass ? "pass" : "fail", detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id}${detail ? ` — ${detail}` : ""}`);
  return pass;
}
function request(port, method, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({ hostname: "127.0.0.1", port, path: route, method, headers: { ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
function startServer(port) {
  const child = spawn(process.execPath, ["server.js"], {
    cwd: repo,
    env: {
      ...process.env,
      PORT: String(port),
      BIZDEV_DATA_PATH: dataFile,
      FLEET_AI_QUEUE_PATH: queueFile,
      STUDIO_PASSWORD: password,
      FLEET_AI_WORKER_TOKEN: workerToken,
      MP_PRIVATE_PILOT: "1",
      MP_MODEL_ENDPOINT: modelEndpoint,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(fs.createWriteStream(path.join(root, "server.log"), { flags: "a" }));
  child.stderr.pipe(fs.createWriteStream(path.join(root, "server.err.log"), { flags: "a" }));
  return child;
}
async function waitServer(port, child) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode != null) throw new Error(`server exited ${child.exitCode}`);
    try {
      const res = await request(port, "GET", "/api/health");
      if (res.status === 200) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("server did not become healthy");
}
async function stopServer(child) {
  if (!child || child.exitCode != null) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 3000);
    child.once("exit", () => { clearTimeout(timer); resolve(); });
  });
}
function backupFiles() {
  return fs.readdirSync(root).filter((name) => name.startsWith("business-development.json.backup-")).sort().map((name) => path.join(root, name));
}
function noSecrets(text) {
  return ![password, workerToken, modelEndpoint, root].some((needle) => text.includes(needle)) && !/sk-[A-Za-z0-9]|Bearer\s+[A-Za-z0-9_-]{10,}/.test(text);
}
async function main() {
  fs.writeFileSync(dataFile, JSON.stringify({ version: 1, workspaces: { operator: {} } }, null, 2));
  const port = await freePort();
  let server = startServer(port);
  let cookie = "";
  try {
    await waitServer(port, server);
    const health = await request(port, "GET", "/api/health");
    check("public-health-minimal", health.status === 200 && JSON.parse(health.body).status === "up" && noSecrets(health.body), "no data/secrets in public health");
    check("anonymous-data-isolated", (await request(port, "GET", "/api/bizdev")).status === 401, "anonymous workspace 401");
    check("anonymous-readiness-isolated", (await request(port, "GET", "/api/bizdev/launch-readiness")).status === 401, "anonymous readiness 401");
    check("wrong-login-fails", (await request(port, "POST", "/api/login", { password: "wrong" })).status === 401, "wrong password rejected");
    const login = await request(port, "POST", "/api/login", { password });
    cookie = String(login.headers["set-cookie"] || "").split(";")[0];
    check("operator-login", login.status === 200 && cookie.length > 20, "cookie session established");

    const readiness = await request(port, "GET", "/api/bizdev/launch-readiness", null, { Cookie: cookie });
    const report = JSON.parse(readiness.body || "{}");
    check("authenticated-readiness-blocked-but-verified", readiness.status === 200 && report.status === "verification-pass-launch-blocked" && report.launchAuthorized === false && report.activationStatus === "off", report.status);
    check("readiness-secret-redaction", readiness.status === 200 && noSecrets(readiness.body), "no password/token/model endpoint/local root in readiness");
    check("safe-defaults-and-no-provider-write", report.checks?.find((item) => item.id === "safe-defaults")?.status === "pass" && report.checks?.find((item) => item.id === "no-external-delivery-or-provider-write")?.status === "pass", "safe defaults pass");
    check("health-check-data-queue-readable", report.checks?.find((item) => item.id === "health-and-data-readability")?.status === "pass", "workspace/queue readable");

    const paidOverride = await request(port, "POST", "/api/claude", { messages: [{ role: "user", content: "negative test" }] }, { Cookie: cookie, "x-api-key": "sk-live-should-never-be-used" });
    check("paid-browser-key-override-rejected", paidOverride.status === 403 && /blocked/i.test(paidOverride.body), `HTTP ${paidOverride.status}`);
    for (const [route, method] of [["/api/public/review-request", "POST"], ["/api/bizdev/research", "POST"], ["/api/search", "POST"], ["/api/ghl/status", "GET"]]) {
      const res = await request(port, method, route, method === "POST" ? {} : null, { Cookie: cookie });
      check(`live-side-effect-blocked-${route.replace(/[^a-z0-9]+/gi, "-")}`, res.status === 403, `HTTP ${res.status}`);
    }

    let workspaceRes = await request(port, "GET", "/api/bizdev", null, { Cookie: cookie });
    let workspace = JSON.parse(workspaceRes.body);
    workspace.setup.desiredCustomer = "first disposable restore marker";
    workspace.setupUpdatedAt = new Date().toISOString();
    const firstWrite = await request(port, "PUT", "/api/bizdev", workspace, { Cookie: cookie });
    check("first-disposable-write", firstWrite.status === 200, `HTTP ${firstWrite.status}`);
    workspace = JSON.parse(firstWrite.body);
    workspace.setup.desiredCustomer = "second disposable post-backup marker";
    const secondWrite = await request(port, "PUT", "/api/bizdev", workspace, { Cookie: cookie });
    check("second-disposable-write-creates-backup", secondWrite.status === 200 && backupFiles().length >= 2, `HTTP ${secondWrite.status}; backups=${backupFiles().length}`);
    const restoreBackup = backupFiles()[backupFiles().length - 1];
    fs.writeFileSync(dataFile, '{"workspaces":{"operator":{"suppressions":[{"id":"post_backup_optout","email":"post@example.com","reason":"opt-out"}] damaged');
    const rollback = spawnSync(process.execPath, [path.join(repo, "scripts", "bizdev-rollback.cjs"), restoreBackup], { cwd: repo, env: { ...process.env, BIZDEV_DATA_PATH: dataFile }, encoding: "utf8" });
    check("malformed-disposable-data-rollback-runs", rollback.status === 0, (rollback.stderr || rollback.stdout || "").trim().split("\n")[0] || "exit 0");
    const restoredText = fs.readFileSync(dataFile, "utf8");
    const restored = JSON.parse(restoredText);
    const restoredWorkspace = restored.workspaces.operator;
    check("restore-returns-pre-write-marker", restoredWorkspace.setup?.desiredCustomer === "first disposable restore marker", restoredWorkspace.setup?.desiredCustomer || "missing marker");
    check("malformed-restore-pauses-and-salvages-suppression", restoredWorkspace.paused === true && (restoredWorkspace.suppressions || []).some((item) => item.email === "post@example.com"), `paused=${restoredWorkspace.paused}; suppressions=${(restoredWorkspace.suppressions || []).length}`);
    check("rollback-safety-copy-created", fs.readdirSync(root).some((name) => name.includes("before-rollback")), "safety copy retained");

    await stopServer(server);
    server = startServer(port);
    await waitServer(port, server);
    const afterRestart = await request(port, "GET", "/api/bizdev", null, { Cookie: cookie });
    const restartedWorkspace = JSON.parse(afterRestart.body || "{}");
    check("restored-data-survives-restart", afterRestart.status === 200 && restartedWorkspace.setup?.desiredCustomer === "first disposable restore marker" && restartedWorkspace.paused === true, "restart reload verified");
    const finalReadiness = await request(port, "GET", "/api/bizdev/launch-readiness", null, { Cookie: cookie });
    check("post-restore-readiness-redacted", finalReadiness.status === 200 && noSecrets(finalReadiness.body), "post-restore readiness safe");

    const m46 = spawnSync(process.execPath, [path.join(repo, "scripts", "verify-m46-journey.cjs")], { cwd: repo, env: { ...process.env, M46_VERIFY_ROOT: path.join(root, "m46") }, encoding: "utf8" });
    fs.writeFileSync(path.join(root, "m46-journey.log"), `${m46.stdout}\n${m46.stderr}`);
    check("full-customer-journey-regression", m46.status === 0 && /"result": "pass"/.test(m46.stdout), "M4.6 journey child verification");
    fs.mkdirSync(path.join(root, "m45"), { recursive: true });
    const m45 = spawnSync(process.execPath, [path.join(repo, "scripts", "verify-m45-fleet.cjs")], { cwd: repo, env: { ...process.env, M45_VERIFY_ROOT: path.join(root, "m45") }, encoding: "utf8", timeout: 120000 });
    fs.writeFileSync(path.join(root, "m45-fleet.log"), `${m45.stdout}\n${m45.stderr}`);
    check("prospect-fleet-journey-regression", m45.status === 0 && /"result": "pass"/.test(m45.stdout), "M4.5 worker/discovery child verification");
  } finally {
    await stopServer(server);
  }
  const failed = checks.filter((item) => item.status !== "pass");
  const output = {
    generatedAt: new Date().toISOString(),
    result: failed.length ? "fail" : "pass",
    passed: checks.length - failed.length,
    total: checks.length,
    boundary: "disposable fictional launch-readiness verification only; no publish, activation, deployment, live collection, external send, booking, payment, provider write, hosted inference or production access",
    checks,
    artifacts: { root, dataFile: "redacted local disposable file", queueFile: "redacted local disposable file" },
  };
  fs.writeFileSync(reportPath, JSON.stringify(output, null, 2));
  console.log(JSON.stringify({ result: output.result, passed: output.passed, total: output.total, reportPath }, null, 2));
  if (failed.length) process.exitCode = 1;
}
main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
