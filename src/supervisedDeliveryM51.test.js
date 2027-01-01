/**
 * @jest-environment node
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const express = require("express");
const { mountHealth } = require("../server/health");
const { mountStudio } = require("../server/studio");
const { mountBizdev, emptyState } = require("../server/bizdevStore");
const delivery = require("../server/outreachDelivery");
const { validateNewOutreachGate } = require("../server/prospectGate");

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function request(port, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({ host: "127.0.0.1", port, method, path: urlPath, headers: { ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function workspaceWithApprovedMessage(now = new Date(Date.now() - 3600000).toISOString()) {
  const workspace = emptyState();
  workspace.organizations.push({
    id: "m51client", name: "M51 Fictional Client", industry: "Home Services", branch: "Main", serviceArea: "Demo County",
    domain: "m51client.example", status: "new", evidenceReviewedAt: now, evidenceReviewedBy: "operator", createdAt: now, updatedAt: now,
  });
  workspace.contacts.push({ id: "ct1", organizationId: "m51client", email: "owner@m51client.example", marketingConsent: true, consentBasis: "fictional written consent fixture", consentCapturedAt: now });
  workspace.evidence.push({ id: "ev1", organizationId: "m51client", sourceUrl: "https://m51client.example/service", retrievedAt: now, observedAt: now, fact: "The request-a-call step is below several long sections.", implication: "A ready customer may not notice the next step quickly; business impact is unverified.", extractionStatus: "observed" });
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

describe("Milestone 5.1 supervised delivery controls", () => {
  const original = { ...process.env };
  let dir;
  let server;
  let port;
  let cookie;
  let approvedMessage;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "m51-delivery-test-"));
    process.env.BIZDEV_DATA_PATH = path.join(dir, "business-development.json");
    process.env.FLEET_AI_QUEUE_PATH = path.join(dir, "fleet-ai-queue.json");
    process.env.STUDIO_PASSWORD = "fixture-password-m51";
    process.env.FLEET_AI_WORKER_TOKEN = "fixture-worker-token-m51";
    process.env.MP_PRIVATE_PILOT = "1";
    const seeded = workspaceWithApprovedMessage();
    approvedMessage = seeded.message;
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: seeded.workspace } }, null, 2));
    const app = express();
    mountHealth(app);
    mountStudio(app);
    mountBizdev(app);
    server = await listen(app);
    port = server.address().port;
    const login = await request(port, "POST", "/api/login", { password: "fixture-password-m51" });
    cookie = String(login.headers["set-cookie"] || "").split(";")[0];
  });

  beforeEach(() => {
    delete process.env.MP_OUTREACH_DELIVERY_ENABLED;
    delete process.env.MP_OUTREACH_DELIVERY_ACTIVATION;
    delete process.env.MP_OUTREACH_SENDER_EMAIL;
    delete process.env.MP_OUTREACH_SENDER_NAME;
    delete process.env.MP_OUTREACH_MOCK_OUTBOX_PATH;
    delete process.env.MP_OUTREACH_KILL_SWITCH;
  });

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    Object.keys(process.env).forEach((key) => { if (!(key in original)) delete process.env[key]; });
    Object.assign(process.env, original);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("delivery is default-off, requires authentication, and startup/approval alone write no mock outbox", async () => {
    expect((await request(port, "GET", "/api/bizdev/outreach-delivery-status")).status).toBe(401);
    const status = await request(port, "GET", "/api/bizdev/outreach-delivery-status", null, { Cookie: cookie });
    expect(status.status).toBe(200);
    const readiness = JSON.parse(status.body);
    expect(readiness.deliverable).toBe(false);
    expect(readiness.externalDeliveryImplemented).toBe(true);
    expect(readiness.externalDeliveryPermittedInCurrentMode).toBe(false);
    expect(readiness.checks.find((item) => item.id === "automatic-send").status).toBe("pass");
    const attempt = await request(port, "POST", "/api/bizdev/outreach-deliver", {
      messageId: approvedMessage.id,
      approvalHash: approvedMessage.approvalHash,
      recipient: approvedMessage.recipient,
      subject: approvedMessage.subject,
      body: approvedMessage.body,
      confirmation: delivery.SEND_CONFIRMATION,
    }, { Cookie: cookie });
    expect(attempt.status).toBe(403);
    expect(attempt.body).toMatch(/delivery-controls-blocked/);
    expect(fs.existsSync(path.join(dir, "mock-outbox.jsonl"))).toBe(false);
  });

  test("server kill switch blocks even fully configured mock delivery", async () => {
    process.env.MP_OUTREACH_DELIVERY_ENABLED = "1";
    process.env.MP_OUTREACH_DELIVERY_ACTIVATION = delivery.ACTIVATION_PHRASE;
    process.env.MP_OUTREACH_SENDER_EMAIL = "larry@smartwebadvisors.example";
    process.env.MP_OUTREACH_SENDER_NAME = "Larry";
    process.env.MP_OUTREACH_MOCK_OUTBOX_PATH = path.join(dir, "mock-outbox.jsonl");
    process.env.MP_OUTREACH_KILL_SWITCH = "1";
    const status = await request(port, "GET", "/api/bizdev/outreach-delivery-status", null, { Cookie: cookie });
    const readiness = JSON.parse(status.body);
    expect(readiness.deliverable).toBe(false);
    expect(readiness.killSwitchActive).toBe(true);
    expect(readiness.checks.find((item) => item.id === "kill-switch").status).toBe("blocked");
  });

  test("enabled mock delivery requires exact copy and writes only local mock output with redacted audit", async () => {
    process.env.MP_OUTREACH_DELIVERY_ENABLED = "1";
    process.env.MP_OUTREACH_DELIVERY_ACTIVATION = delivery.ACTIVATION_PHRASE;
    process.env.MP_OUTREACH_SENDER_EMAIL = "larry@smartwebadvisors.example";
    process.env.MP_OUTREACH_SENDER_NAME = "Larry";
    process.env.MP_OUTREACH_MOCK_OUTBOX_PATH = path.join(dir, "mock-outbox.jsonl");

    const wrongCopy = await request(port, "POST", "/api/bizdev/outreach-deliver", {
      messageId: approvedMessage.id,
      approvalHash: approvedMessage.approvalHash,
      recipient: approvedMessage.recipient,
      subject: approvedMessage.subject,
      body: `${approvedMessage.body} edited`,
      confirmation: delivery.SEND_CONFIRMATION,
    }, { Cookie: cookie });
    expect(wrongCopy.status).toBe(409);
    expect(wrongCopy.body).toMatch(/operator-confirmed-copy-mismatch/);
    expect(fs.existsSync(process.env.MP_OUTREACH_MOCK_OUTBOX_PATH)).toBe(false);

    const delivered = await request(port, "POST", "/api/bizdev/outreach-deliver", {
      messageId: approvedMessage.id,
      approvalHash: approvedMessage.approvalHash,
      recipient: approvedMessage.recipient,
      subject: approvedMessage.subject,
      body: approvedMessage.body,
      confirmation: delivery.SEND_CONFIRMATION,
    }, { Cookie: cookie });
    expect(delivered.status).toBe(200);
    const result = JSON.parse(delivered.body);
    expect(result.simulated).toBe(true);
    expect(result.externalDelivery).toBe(false);
    expect(result.delivery.recipientHash).toMatch(/^[a-f0-9]{64}$/);
    expect(delivered.body).not.toContain("owner@m51client.example");
    expect(delivered.body).not.toMatch(/mock-outbox\.jsonl/);
    const lines = fs.readFileSync(process.env.MP_OUTREACH_MOCK_OUTBOX_PATH, "utf8").trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ simulated: true, externalDelivery: false, recipient: "owner@m51client.example", subject: approvedMessage.subject });

    const duplicate = await request(port, "POST", "/api/bizdev/outreach-deliver", {
      messageId: approvedMessage.id,
      approvalHash: approvedMessage.approvalHash,
      recipient: approvedMessage.recipient,
      subject: approvedMessage.subject,
      body: approvedMessage.body,
      confirmation: delivery.SEND_CONFIRMATION,
    }, { Cookie: cookie });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toMatch(/message-not-approved-only|already-delivered-idempotent/);
    expect(fs.readFileSync(process.env.MP_OUTREACH_MOCK_OUTBOX_PATH, "utf8").trim().split("\n")).toHaveLength(1);
  });
});

test("target validation fails closed for edits, missing consent, suppression, stop events and stale approved steps", () => {
  const base = workspaceWithApprovedMessage();
  const message = base.workspace.outreachMessages[0];
  expect(delivery.validateDeliveryTarget(base.workspace, message).ok).toBe(true);

  const edited = workspaceWithApprovedMessage();
  edited.workspace.outreachMessages[0].body = "changed after approval";
  expect(delivery.validateDeliveryTarget(edited.workspace, edited.workspace.outreachMessages[0]).reason).toBe("content-changed-after-approval");

  const noConsent = workspaceWithApprovedMessage();
  delete noConsent.workspace.contacts[0].marketingConsent;
  expect(delivery.validateDeliveryTarget(noConsent.workspace, noConsent.workspace.outreachMessages[0]).reason).toBe("documented-marketing-consent-missing");

  const suppressed = workspaceWithApprovedMessage();
  suppressed.workspace.suppressions.push({ email: "owner@m51client.example", reason: "fictional unsubscribe" });
  expect(delivery.validateDeliveryTarget(suppressed.workspace, suppressed.workspace.outreachMessages[0]).reason).toBe("suppressed-or-unsubscribed");

  const optedOut = workspaceWithApprovedMessage();
  optedOut.workspace.outreachEvents.push({ organizationId: "m51client", type: "optout", at: new Date().toISOString() });
  expect(delivery.validateDeliveryTarget(optedOut.workspace, optedOut.workspace.outreachMessages[0]).reason).toBe("optout-stop");

  const stale = workspaceWithApprovedMessage();
  stale.workspace.outreachMessages[0].scheduledFor = new Date(Date.now() - 20 * 86400000).toISOString();
  stale.workspace.outreachMessages[0].approvedSnapshot = delivery.outreachSnapshot(stale.workspace.outreachMessages[0]);
  stale.workspace.outreachMessages[0].approvalHash = delivery.outreachApprovalHash(stale.workspace.outreachMessages[0]);
  stale.workspace.outreachMessages[0].idempotencyKey = delivery.outreachIdempotencyKey(stale.workspace.outreachMessages[0]);
  stale.workspace.approvals[0] = { ...stale.workspace.approvals[0], ...stale.workspace.outreachMessages[0].approvedSnapshot, approvalHash: stale.workspace.outreachMessages[0].approvalHash };
  expect(delivery.validateDeliveryTarget(stale.workspace, stale.workspace.outreachMessages[0]).reason).toBe("stale-approved-step-requires-review");
});


test("intended sender identity is review-ready while delivery remains off and transport unconfigured", () => {
  const { workspace } = workspaceWithApprovedMessage();
  const readiness = delivery.deliveryReadiness(workspace, {
    MP_PRIVATE_PILOT: "1",
    MP_OUTREACH_SENDER_EMAIL: "larry@smartwebadvisors.com",
    MP_OUTREACH_SENDER_NAME: "Larry",
    MP_OUTREACH_KILL_SWITCH: "1",
    MP_OUTREACH_LIVE_TRANSPORT_ENABLED: "0",
  });
  expect(readiness.sender).toMatchObject({ email: "larry@smartwebadvisors.com", name: "Larry", configured: true, reviewReady: true, credentialExposed: false });
  expect(readiness.checks.find((check) => check.id === "fictional-private-pilot-sender").status).toBe("pass");
  expect(readiness.checks.find((check) => check.id === "private-pilot-delivery-sender").status).toBe("blocked");
  expect(readiness.smtpConfigured).toBe(false);
  expect(readiness.killSwitchActive).toBe(true);
  expect(readiness.deliverable).toBe(false);
  expect(readiness.externalDeliveryPermittedInCurrentMode).toBe(false);
});

test("server persistence accepts only the exact configured intended sender or fictional sender", () => {
  const { workspace, message } = workspaceWithApprovedMessage();
  const real = { ...message, sender: "larry@smartwebadvisors.com", status: "draft" };
  const env = { MP_OUTREACH_SENDER_EMAIL: "larry@smartwebadvisors.com" };
  expect(validateNewOutreachGate(workspace, real, new Date().toISOString(), env).ok).toBe(true);
  const wrongReal = { ...real, sender: "other@smartwebadvisors.com" };
  expect(validateNewOutreachGate(workspace, wrongReal, new Date().toISOString(), env).ok).toBe(false);
  expect(validateNewOutreachGate(workspace, message, new Date().toISOString(), env).ok).toBe(true);
});

test("target validation enforces step order and configured sender identity", async () => {
  const prior = workspaceWithApprovedMessage();
  prior.workspace.outreachMessages[0].step = 5;
  prior.workspace.outreachMessages[0].approvedSnapshot = delivery.outreachSnapshot(prior.workspace.outreachMessages[0]);
  prior.workspace.outreachMessages[0].approvalHash = delivery.outreachApprovalHash(prior.workspace.outreachMessages[0]);
  prior.workspace.outreachMessages[0].idempotencyKey = delivery.outreachIdempotencyKey(prior.workspace.outreachMessages[0]);
  prior.workspace.approvals[0] = { ...prior.workspace.approvals[0], ...prior.workspace.outreachMessages[0].approvedSnapshot, approvalHash: prior.workspace.outreachMessages[0].approvalHash };
  expect(delivery.validateDeliveryTarget(prior.workspace, prior.workspace.outreachMessages[0]).reason).toBe("prior-confirmed-delivery-missing");

  const sender = workspaceWithApprovedMessage();
  process.env.MP_OUTREACH_DELIVERY_ENABLED = "1";
  process.env.MP_OUTREACH_DELIVERY_ACTIVATION = delivery.ACTIVATION_PHRASE;
  process.env.MP_OUTREACH_SENDER_EMAIL = "other@smartwebadvisors.example";
  process.env.MP_OUTREACH_SENDER_NAME = "Larry";
  process.env.MP_OUTREACH_MOCK_OUTBOX_PATH = path.join(os.tmpdir(), `m51-unused-${Date.now()}.jsonl`);
  const blocked = await delivery.deliverApprovedMessage(sender.workspace, {
    messageId: sender.message.id,
    approvalHash: sender.message.approvalHash,
    recipient: sender.message.recipient,
    subject: sender.message.subject,
    body: sender.message.body,
    confirmation: delivery.SEND_CONFIRMATION,
  }, process.env);
  expect(blocked.ok).toBe(false);
  expect(blocked.reason).toBe("configured-sender-mismatch");
});

test("external SMTP verification fails closed without the separate live transport switch", async () => {
  const state = workspaceWithApprovedMessage();
  const previousPilot = process.env.MP_PRIVATE_PILOT;
  process.env.MP_PRIVATE_PILOT = "0";
  try {
    const result = await delivery.verifyTransport(state.workspace, {
      MP_PRIVATE_PILOT: "0",
      MP_OUTREACH_DELIVERY_ENABLED: "1",
      MP_OUTREACH_DELIVERY_ACTIVATION: delivery.ACTIVATION_PHRASE,
      MP_OUTREACH_TRANSPORT: "smtp",
      MP_OUTREACH_SMTP_HOST: "smtp.smartwebadvisors.example",
      MP_OUTREACH_SMTP_PORT: "587",
      MP_OUTREACH_SMTP_USERNAME: "fictional-user",
      MP_OUTREACH_SMTP_PASSWORD: "fictional-password",
      MP_OUTREACH_SENDER_EMAIL: "larry@smartwebadvisors.example",
      MP_OUTREACH_SENDER_NAME: "Larry",
    });
    expect(result).toMatchObject({ ok: false, status: 403, reason: "live-smtp-transport-requires-separate-enablement" });
  } finally {
    if (previousPilot === undefined) delete process.env.MP_PRIVATE_PILOT; else process.env.MP_PRIVATE_PILOT = previousPilot;
  }
});
