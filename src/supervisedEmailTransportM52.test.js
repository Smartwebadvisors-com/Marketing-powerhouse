/**
 * @jest-environment node
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const net = require("net");
const express = require("express");
const { mountStudio } = require("../server/studio");
const { mountBizdev, emptyState } = require("../server/bizdevStore");
const delivery = require("../server/outreachDelivery");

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

function startSmtpSink() {
  const received = [];
  const server = net.createServer((socket) => {
    let buffer = "";
    let authState = "";
    let inData = false;
    let data = "";
    socket.write("220 sink.example ESMTP test sink\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) break;
          data += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          received.push(data);
          data = "";
          inData = false;
          socket.write("250 2.0.0 accepted test-message\r\n");
          continue;
        }
        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const command = line.split(/\s+/)[0].toUpperCase();
        if (command === "EHLO" || command === "HELO") socket.write("250-sink.example\r\n250 AUTH PLAIN LOGIN\r\n");
        else if (command === "AUTH" && /^AUTH\s+PLAIN\s+/i.test(line)) { authState = ""; socket.write("235 2.7.0 authenticated\r\n"); }
        else if (command === "AUTH") { authState = "user"; socket.write("334 VXNlcm5hbWU6\r\n"); }
        else if (command === "MAIL") socket.write("250 2.1.0 sender accepted\r\n");
        else if (command === "RCPT") socket.write("250 2.1.5 recipient accepted\r\n");
        else if (command === "DATA") { inData = true; socket.write("354 end with dot\r\n"); }
        else if (command === "RSET") socket.write("250 2.0.0 reset\r\n");
        else if (command === "QUIT") socket.write("221 2.0.0 bye\r\n");
        else if (authState === "user" && /^[A-Za-z0-9+/=]+$/.test(line)) { authState = "password"; socket.write("334 UGFzc3dvcmQ6\r\n"); }
        else if (authState === "password" && /^[A-Za-z0-9+/=]+$/.test(line)) { authState = ""; socket.write("235 2.7.0 authenticated\r\n"); }
        else socket.write("250 2.0.0 ok\r\n");
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, received }));
  });
}

function workspaceWithApprovedMessage(now = new Date(Date.now() - 3600000).toISOString()) {
  const workspace = emptyState();
  workspace.organizations.push({ id: "smtpclient", name: "SMTP Fictional Client", industry: "Home Services", branch: "Main", serviceArea: "Demo County", domain: "smtpclient.example", status: "new", evidenceReviewedAt: now, evidenceReviewedBy: "operator", createdAt: now, updatedAt: now });
  workspace.contacts.push({ id: "ct1", organizationId: "smtpclient", email: "owner@smtpclient.example", marketingConsent: true, consentBasis: "fictional written consent fixture", consentCapturedAt: now });
  workspace.evidence.push({ id: "ev1", organizationId: "smtpclient", sourceUrl: "https://smtpclient.example/service", retrievedAt: now, observedAt: now, fact: "The request-a-call step is below several long sections.", implication: "A ready customer may not notice the next step quickly; business impact is unverified.", extractionStatus: "observed" });
  const message = {
    id: "smtpmsg", organizationId: "smtpclient", contactId: "ct1", step: 1, channel: "email", recipient: "owner@smtpclient.example", sender: "larry@smartwebadvisors.example", timing: "day-1", scheduledFor: now,
    subject: "A review idea for SMTP Fictional Client",
    body: "Hello,\n\nI noticed that the request-a-call step appears below several long sections.\n\nLarry\nSmart Web Advisors\n\nIf this is not useful, reply “no” or “unsubscribe” and I will stop.",
    status: "approved", approvalValid: true, approvalId: "appr1", attempts: 0, maxAttempts: 2, createdAt: now, updatedAt: now,
  };
  message.approvedSnapshot = delivery.outreachSnapshot(message);
  message.approvalHash = delivery.outreachApprovalHash(message);
  message.idempotencyKey = delivery.outreachIdempotencyKey(message);
  workspace.approvals.push({ id: "appr1", messageId: message.id, organizationId: message.organizationId, ...message.approvedSnapshot, approvalHash: message.approvalHash, approvedAt: now, immutable: true, simulated: true, approvalOnly: true });
  workspace.outreachMessages.push(message);
  return { workspace, message };
}

describe("Milestone 5.2 supervised SMTP transport", () => {
  const original = { ...process.env };
  let dir;
  let sink;
  let server;
  let port;
  let cookie;
  let approvedMessage;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "m52-smtp-test-"));
    sink = await startSmtpSink();
    process.env.BIZDEV_DATA_PATH = path.join(dir, "business-development.json");
    process.env.FLEET_AI_QUEUE_PATH = path.join(dir, "fleet-ai-queue.json");
    process.env.STUDIO_PASSWORD = "fixture-password-m52";
    process.env.FLEET_AI_WORKER_TOKEN = "fixture-worker-token-m52";
    process.env.MP_PRIVATE_PILOT = "1";
    process.env.MP_OUTREACH_DELIVERY_ENABLED = "1";
    process.env.MP_OUTREACH_DELIVERY_ACTIVATION = delivery.ACTIVATION_PHRASE;
    process.env.MP_OUTREACH_SENDER_EMAIL = "larry@smartwebadvisors.example";
    process.env.MP_OUTREACH_SENDER_NAME = "Larry";
    process.env.MP_OUTREACH_TRANSPORT = "smtp";
    process.env.MP_OUTREACH_SMTP_HOST = "127.0.0.1";
    process.env.MP_OUTREACH_SMTP_PORT = String(sink.port);
    process.env.MP_OUTREACH_SMTP_SECURE = "0";
    process.env.MP_OUTREACH_SMTP_STARTTLS = "0";
    process.env.MP_OUTREACH_SMTP_USERNAME = "fixture-smtp-user";
    process.env.MP_OUTREACH_SMTP_PASSWORD = "fixture-smtp-password";
    process.env.MP_OUTREACH_EVENT_TOKEN = "fixture-provider-event-token";
    const seeded = workspaceWithApprovedMessage();
    approvedMessage = seeded.message;
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: seeded.workspace } }, null, 2));
    const app = express();
    mountStudio(app);
    mountBizdev(app);
    server = await listen(app);
    port = server.address().port;
    const login = await request(port, "POST", "/api/login", { password: "fixture-password-m52" });
    cookie = String(login.headers["set-cookie"] || "").split(";")[0];
  });

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (sink?.server) await new Promise((resolve) => sink.server.close(resolve));
    Object.keys(process.env).forEach((key) => { if (!(key in original)) delete process.env[key]; });
    Object.assign(process.env, original);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("SMTP transport requires sender verification then delivers exact approved copy only to isolated sink", async () => {
    const initial = JSON.parse((await request(port, "GET", "/api/bizdev/outreach-delivery-status", null, { Cookie: cookie })).body);
    expect(initial.adapter).toBe("smtp");
    expect(initial.smtpConfigured).toBe(true);
    expect(initial.smtpVerified).toBe(false);
    expect(initial.deliverable).toBe(false);

    process.env.MP_OUTREACH_DELIVERY_ENABLED = "0";
    process.env.MP_OUTREACH_DELIVERY_ACTIVATION = "";
    process.env.MP_OUTREACH_KILL_SWITCH = "1";
    const verify = await request(port, "POST", "/api/bizdev/outreach-transport-verify", {}, { Cookie: cookie });
    process.env.MP_OUTREACH_DELIVERY_ENABLED = "1";
    process.env.MP_OUTREACH_DELIVERY_ACTIVATION = delivery.ACTIVATION_PHRASE;
    delete process.env.MP_OUTREACH_KILL_SWITCH;
    expect(verify.status).toBe(200);
    const verified = JSON.parse(verify.body);
    expect(verified.verification.hostClass).toBe("loopback-or-private-test-sink");
    expect(verified.verification.verificationMode).toBe("non-sending-sender-envelope");
    expect(verified.readiness.deliverable).toBe(false);
    const enabledStatus = JSON.parse((await request(port, "GET", "/api/bizdev/outreach-delivery-status", null, { Cookie: cookie })).body);
    expect(enabledStatus.deliverable).toBe(true);

    const sent = await request(port, "POST", "/api/bizdev/outreach-deliver", {
      messageId: approvedMessage.id,
      approvalHash: approvedMessage.approvalHash,
      recipient: approvedMessage.recipient,
      subject: approvedMessage.subject,
      body: approvedMessage.body,
      confirmation: delivery.SEND_CONFIRMATION,
    }, { Cookie: cookie });
    expect(sent.status).toBe(200);
    const result = JSON.parse(sent.body);
    expect(result.externalDelivery).toBe(false);
    expect(result.message.deliveryMode).toBe("smtp-loopback-sink");
    expect(result.delivery.adapter).toBe("smtp-loopback-sink");
    expect(sent.body).not.toContain("owner@smtpclient.example");
    expect(sink.received.length).toBe(1);
    expect(sink.received[0]).toContain("Subject: A review idea for SMTP Fictional Client");
    expect(sink.received[0]).toContain("If this is not useful, reply");

    const duplicate = await request(port, "POST", "/api/bizdev/outreach-deliver", {
      messageId: approvedMessage.id,
      approvalHash: approvedMessage.approvalHash,
      recipient: approvedMessage.recipient,
      subject: approvedMessage.subject,
      body: approvedMessage.body,
      confirmation: delivery.SEND_CONFIRMATION,
    }, { Cookie: cookie });
    expect(duplicate.status).toBe(409);
    expect(sink.received.length).toBe(1);
  });

  test("provider webhook handles generic reply and opt-out with redacted stop state and no cookie", async () => {
    const bad = await request(port, "POST", "/api/bizdev/outreach-provider-event", { organizationId: "smtpclient", type: "reply", detail: "Thanks, I saw this." }, { Authorization: "Bearer wrong" });
    expect(bad.status).toBe(403);
    const reply = await request(port, "POST", "/api/bizdev/outreach-provider-event", { organizationId: "smtpclient", type: "reply", detail: "Thanks, I saw this." }, { Authorization: "Bearer fixture-provider-event-token" });
    expect(reply.status).toBe(200);
    expect(JSON.parse(reply.body).event.classification).toBe("generic-reply");
    const workspace = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, "utf8")).workspaces.operator;
    const org = workspace.organizations.find((item) => item.id === "smtpclient");
    expect(org.interested).toBe(true);
    expect(org.reviewRequested).toBe(false);
    expect(workspace.outreachEvents[0].detail).not.toContain("Thanks, I saw this");
    expect(workspace.tasks.some((task) => task.kind === "reply-triage" && task.status === "open")).toBe(true);

    const optout = await request(port, "POST", "/api/bizdev/outreach-provider-event", { organizationId: "smtpclient", type: "optout", detail: "unsubscribe" }, { Authorization: "Bearer fixture-provider-event-token" });
    expect(optout.status).toBe(200);
    const after = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, "utf8")).workspaces.operator;
    expect(after.suppressions.some((item) => item.email === "owner@smtpclient.example")).toBe(true);
    expect(after.outreachEvents[0].detail).not.toContain("unsubscribe");
  });
});
