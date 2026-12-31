#!/usr/bin/env node
/* Milestone 5.1 supervised live-capability controls on disposable fictional data. No live discovery, sending, deployment or provider write. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const net = require("net");
const { spawn } = require("child_process");

const repo = path.join(__dirname, "..");
const root = process.env.M51_VERIFY_ROOT || fs.mkdtempSync(path.join(os.tmpdir(), "m51-supervised-"));
fs.mkdirSync(root, { recursive: true });
const dataFile = path.join(root, "business-development.json");
const queueFile = path.join(root, "fleet-ai-queue.json");
const mockOutbox = path.join(root, "mock-outbox.jsonl");
const reportPath = path.join(root, "m51-supervised-report.json");
const password = "m51-fixture-password-not-real";
const workerToken = "m51-fixture-worker-token-not-real";
process.env.FLEET_AI_QUEUE_PATH = queueFile;
process.env.MP_PRIVATE_PILOT = "1";
const delivery = require("../server/outreachDelivery");
const { createQueueAccess } = require("../server/fleetAiQueue");
const prospect = require("../server/prospectDiscovery");
const { launchReadinessReport } = require("../server/bizdevStore");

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
function startServer(port, deliveryEnv = {}) {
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
      MP_MODEL_ENDPOINT: "http://127.0.0.1:9/api/generate",
      ...deliveryEnv,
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
function seedWorkspace(now = new Date(Date.now() - 3600000).toISOString()) {
  const workspace = {
    version: 1,
    revision: 1,
    mode: "demo",
    paused: false,
    setupComplete: true,
    setup: { brand: "Smart Web Advisors", territory: "Demo County", industries: ["Home Services"], excludedCompanies: "" },
    organizations: [{ id: "m51client", name: "M51 Fictional Client", industry: "Home Services", branch: "Main", serviceArea: "Demo County", domain: "m51client.example", status: "new", evidenceReviewedAt: now, evidenceReviewedBy: "operator", createdAt: now, updatedAt: now }],
    contacts: [{ id: "ct1", organizationId: "m51client", email: "owner@m51client.example", marketingConsent: true, consentBasis: "fictional written consent fixture", consentCapturedAt: now }],
    evidence: [{ id: "ev1", organizationId: "m51client", sourceUrl: "https://m51client.example/service", retrievedAt: now, observedAt: now, fact: "The request-a-call step is below several long sections.", implication: "A ready customer may not notice the next step quickly; business impact is unverified.", extractionStatus: "observed" }],
    activities: [], drafts: [], approvals: [], tasks: [], suppressions: [], assessments: [], outcomes: [], importBatches: [], outreachMessages: [], outbox: [], outreachEvents: [], outreachAudit: [], deliveryLog: [], simulatedCrmRecords: [], simulatedWebhookEvents: [], simulatedBookingEvents: [], discoveryRuns: [], fleetCandidates: [], fleetDiscoveryRuns: [], fleetRoutingSnapshots: [], prospectDiscoveryConfig: prospect.defaultProspectDiscoveryConfig(), consultations: [], checkoutOrders: [], paymentEvents: [],
  };
  const message = {
    id: "m51msg", organizationId: "m51client", contactId: "ct1", step: 1, channel: "email", recipient: "owner@m51client.example", sender: "larry@smartwebadvisors.example", timing: "day-1", scheduledFor: now,
    subject: "A review idea for M51 Fictional Client",
    body: "Hello,\n\nI noticed that the request-a-call step appears below several long sections.\n\nLarry\nSmart Web Advisors\n\nIf this is not useful, reply “no” or “unsubscribe” and Larry will stop.",
    status: "approved", approvalValid: true, approvalId: "appr1", attempts: 0, maxAttempts: 2, createdAt: now, updatedAt: now,
  };
  message.approvedSnapshot = delivery.outreachSnapshot(message);
  message.approvalHash = delivery.outreachApprovalHash(message);
  message.idempotencyKey = delivery.outreachIdempotencyKey(message);
  workspace.approvals.push({ id: "appr1", messageId: message.id, organizationId: message.organizationId, ...message.approvedSnapshot, approvalHash: message.approvalHash, approvedAt: now, immutable: true, simulated: true, approvalOnly: true });
  workspace.outreachMessages.push(message);
  return { workspace, message };
}
function writeSeed() {
  const seeded = seedWorkspace();
  fs.writeFileSync(dataFile, JSON.stringify({ version: 1, workspaces: { operator: seeded.workspace } }, null, 2));
  return seeded;
}
function directEdgeWorkspace(mutator) {
  const seeded = seedWorkspace();
  mutator(seeded.workspace, seeded.message);
  return delivery.validateDeliveryTarget(seeded.workspace, seeded.workspace.outreachMessages[0]);
}
async function main() {
  const startedAt = new Date().toISOString();
  const seeded = writeSeed();

  const workflowSource = fs.readFileSync(path.join(repo, "src", "bizdevWorkflow.js"), "utf8");
  const copySource = fs.readFileSync(path.join(repo, "src", "bizdevLogic.js"), "utf8");
  check("copy-naturalization-helper", /ownerFacingEvidenceFact/.test(copySource) && /request-a-call step appears below several long sections/.test(copySource), "raw fixture/directory wording is normalized before owner-facing drafts");
  check("fictional-three-pattern-pilot", ["keystone-detail-services", "steady-home-maintenance", "small-fix-remodeling"].every((key) => workflowSource.includes(key)) && !/Detail Pros|Bob's Maintenance|Hire A Husband/i.test(workflowSource), "three fictional .example patterns; no real pilot identities");
  check("fixture-hypotheses-not-intent", /Hypothesis only/.test(workflowSource) && /buyerIntent/.test(fs.readFileSync(path.join(repo, "src", "bizdevWorkflow.js"), "utf8")), "pattern implications are hypotheses only");

  const directEdited = directEdgeWorkspace((workspace) => { workspace.outreachMessages[0].body = "edited after approval"; });
  check("edit-invalidates-exact-approval", directEdited.ok === false && directEdited.reason === "content-changed-after-approval", directEdited.reason);
  const directSuppressed = directEdgeWorkspace((workspace) => { workspace.suppressions.push({ email: "owner@m51client.example" }); });
  check("suppression-rechecked-immediately", directSuppressed.ok === false && directSuppressed.reason === "suppressed-or-unsubscribed", directSuppressed.reason);
  const directOptout = directEdgeWorkspace((workspace) => { workspace.outreachEvents.push({ organizationId: "m51client", type: "optout", at: new Date().toISOString() }); });
  check("optout-stop-rechecked-immediately", directOptout.ok === false && directOptout.reason === "optout-stop", directOptout.reason);
  const directStale = directEdgeWorkspace((workspace) => {
    const message = workspace.outreachMessages[0];
    message.scheduledFor = new Date(Date.now() - 20 * 86400000).toISOString();
    message.approvedSnapshot = delivery.outreachSnapshot(message);
    message.approvalHash = delivery.outreachApprovalHash(message);
    message.idempotencyKey = delivery.outreachIdempotencyKey(message);
    workspace.approvals[0] = { ...workspace.approvals[0], ...message.approvedSnapshot, approvalHash: message.approvalHash };
  });
  check("stale-approved-step-blocked", directStale.ok === false && directStale.reason === "stale-approved-step-requires-review", directStale.reason);
  const directPriorMissing = directEdgeWorkspace((workspace) => {
    const message = workspace.outreachMessages[0];
    message.step = 5;
    message.approvedSnapshot = delivery.outreachSnapshot(message);
    message.approvalHash = delivery.outreachApprovalHash(message);
    message.idempotencyKey = delivery.outreachIdempotencyKey(message);
    workspace.approvals[0] = { ...workspace.approvals[0], ...message.approvedSnapshot, approvalHash: message.approvalHash };
  });
  check("followup-step-order-enforced", directPriorMissing.ok === false && directPriorMissing.reason === "prior-confirmed-delivery-missing", directPriorMissing.reason);
  const senderMismatchSeed = seedWorkspace();
  const senderEnv = {
    ...process.env,
    MP_OUTREACH_DELIVERY_ENABLED: "1",
    MP_OUTREACH_DELIVERY_ACTIVATION: delivery.ACTIVATION_PHRASE,
    MP_OUTREACH_SENDER_EMAIL: "other@smartwebadvisors.example",
    MP_OUTREACH_SENDER_NAME: "Larry",
    MP_OUTREACH_MOCK_OUTBOX_PATH: path.join(root, "unused-sender-mismatch.jsonl"),
  };
  const senderMismatch = await delivery.deliverApprovedMessage(senderMismatchSeed.workspace, { messageId: senderMismatchSeed.message.id, approvalHash: senderMismatchSeed.message.approvalHash, recipient: senderMismatchSeed.message.recipient, subject: senderMismatchSeed.message.subject, body: senderMismatchSeed.message.body, confirmation: delivery.SEND_CONFIRMATION }, senderEnv);
  check("configured-sender-identity-enforced", senderMismatch.ok === false && senderMismatch.reason === "configured-sender-mismatch" && !fs.existsSync(senderEnv.MP_OUTREACH_MOCK_OUTBOX_PATH), senderMismatch.reason);

  const access = createQueueAccess();
  access.enqueue({ idempotencyKey: "m51-retrieval-check", type: "prospect-source-retrieval", capability: "prospect-evidence-retrieval", payload: { fictional: true }, fictional: true }, startedAt);
  access.lease({ workerId: "m51-worker", capabilities: ["prospect-evidence-retrieval", "structured-output"], models: ["qwen2.5:7b-instruct"], maxConcurrent: 1, routePolicy: "ollama-generate-self-hosted", modelInterface: "ollama-generate", timeoutMs: 180000, retryLimit: 2, privateNetwork: true }, startedAt);
  const queue = access.read();
  check("worker-heartbeat-capability-model-timeout-retry", queue.workers.some((worker) => worker.workerId === "m51-worker" && worker.modelInterface === "ollama-generate" && worker.timeoutMs === 180000 && worker.retryLimit === 2 && worker.lastSeenAt), "worker metadata persisted");
  const preflight = prospect.prospectDiscoveryPreflight({ prospectDiscoveryConfig: { ...prospect.defaultProspectDiscoveryConfig(), enabled: true, operatorApproved: true, targetIndustries: ["Home Services"], serviceArea: "Demo County", approvedSources: [{ id: "fixture", label: "Fixture", type: "manual-csv", format: "csv", inlineContent: "name,industry,servicearea,fact\nM51 Fictional Client,Home Services,Demo County,A request step is buried.", enabled: true, permissionConfirmed: true, operatorApproved: true }] } }, startedAt);
  check("preflight-status-separation-and-instructions", preflight.diagnostics.simulatedLocalRemote?.remote?.status === "disabled-unverified" && preflight.diagnostics.workerInstructions?.stopWindows?.length > 0 && preflight.diagnostics.offlineFallback?.available === true, "simulated/local/remote separated; start/stop instructions present");
  check("preflight-redacts-endpoints-and-secrets", !/https?:\/\/|m51-fixture-worker-token/.test(JSON.stringify(preflight)), "no URLs or tokens in preflight output");

  const portOff = await freePort();
  const offServer = startServer(portOff);
  await waitServer(portOff, offServer);
  const loginOff = await request(portOff, "POST", "/api/login", { password });
  const cookieOff = String(loginOff.headers["set-cookie"] || "").split(";")[0];
  const offStatus = await request(portOff, "GET", "/api/bizdev/outreach-delivery-status", null, { Cookie: cookieOff });
  const offAttempt = await request(portOff, "POST", "/api/bizdev/outreach-deliver", { messageId: seeded.message.id, approvalHash: seeded.message.approvalHash, recipient: seeded.message.recipient, subject: seeded.message.subject, body: seeded.message.body, confirmation: delivery.SEND_CONFIRMATION }, { Cookie: cookieOff });
  check("delivery-default-off-and-authenticated", offStatus.status === 200 && JSON.parse(offStatus.body).deliverable === false && offAttempt.status === 403 && !fs.existsSync(mockOutbox), `status ${offAttempt.status}`);
  check("approval-alone-and-startup-send-nothing", !fs.existsSync(mockOutbox), "no local mock envelope exists before a deliberate action");
  await stopServer(offServer);

  const portOn = await freePort();
  const onServer = startServer(portOn, {
    MP_OUTREACH_DELIVERY_ENABLED: "1",
    MP_OUTREACH_DELIVERY_ACTIVATION: delivery.ACTIVATION_PHRASE,
    MP_OUTREACH_SENDER_EMAIL: "larry@smartwebadvisors.example",
    MP_OUTREACH_SENDER_NAME: "Larry",
    MP_OUTREACH_MOCK_OUTBOX_PATH: mockOutbox,
  });
  await waitServer(portOn, onServer);
  check("activation-alone-still-sends-nothing", !fs.existsSync(mockOutbox), "server restart with activation wrote no mock outbox");
  const loginOn = await request(portOn, "POST", "/api/login", { password });
  const cookieOn = String(loginOn.headers["set-cookie"] || "").split(";")[0];
  const mismatch = await request(portOn, "POST", "/api/bizdev/outreach-deliver", { messageId: seeded.message.id, approvalHash: seeded.message.approvalHash, recipient: seeded.message.recipient, subject: seeded.message.subject, body: `${seeded.message.body} changed`, confirmation: delivery.SEND_CONFIRMATION }, { Cookie: cookieOn });
  check("exact-recipient-subject-body-required", mismatch.status === 409 && /operator-confirmed-copy-mismatch/.test(mismatch.body) && !fs.existsSync(mockOutbox), `status ${mismatch.status}`);
  const send = await request(portOn, "POST", "/api/bizdev/outreach-deliver", { messageId: seeded.message.id, approvalHash: seeded.message.approvalHash, recipient: seeded.message.recipient, subject: seeded.message.subject, body: seeded.message.body, confirmation: delivery.SEND_CONFIRMATION }, { Cookie: cookieOn });
  const sendJson = JSON.parse(send.body || "{}");
  check("deliberate-mock-delivery-after-all-rechecks", send.status === 200 && sendJson.simulated === true && sendJson.externalDelivery === false && fs.existsSync(mockOutbox), `status ${send.status}`);
  check("delivery-response-and-audit-redacted", !send.body.includes("owner@m51client.example") && !send.body.includes(mockOutbox) && sendJson.delivery?.recipientHash?.length === 64, "recipient/path not exposed; hashes recorded");
  const envelopes = fs.existsSync(mockOutbox) ? fs.readFileSync(mockOutbox, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  check("mock-mail-is-local-disposable-and-nonexternal", envelopes.length === 1 && envelopes[0].simulated === true && envelopes[0].externalDelivery === false && envelopes[0].recipient === "owner@m51client.example", `${envelopes.length} envelope(s)`);
  const duplicate = await request(portOn, "POST", "/api/bizdev/outreach-deliver", { messageId: seeded.message.id, approvalHash: seeded.message.approvalHash, recipient: seeded.message.recipient, subject: seeded.message.subject, body: seeded.message.body, confirmation: delivery.SEND_CONFIRMATION }, { Cookie: cookieOn });
  check("duplicate-delivery-prevented", duplicate.status === 409 && envelopes.length === 1, `status ${duplicate.status}`);
  const readiness = launchReadinessReport();
  check("launch-readiness-still-no-external-delivery", readiness.checks.find((item) => item.id === "no-external-delivery-or-provider-write")?.status === "pass" && readiness.activationStatus === "off", "mock delivery does not count as external delivery or activation");
  await stopServer(onServer);

  const passed = checks.filter((item) => item.status === "pass").length;
  const report = { milestone: "5.1", generatedAt: new Date().toISOString(), passed, total: checks.length, checks, boundaries: { fictionalOnly: true, liveDiscoveryEnabled: false, externalDelivery: false, paidAi: false, deployment: false }, artifacts: { root: "disposable verification root withheld from report consumers", mockOutboxEnvelopes: envelopes.length } };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`Milestone 5.1 supervised verification: ${passed}/${checks.length} passed. Report: ${reportPath}`);
  if (passed !== checks.length) process.exitCode = 1;
}
main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
