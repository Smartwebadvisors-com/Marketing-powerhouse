#!/usr/bin/env node
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const express = require("express");
const { execFileSync } = require("node:child_process");
const { mountStudio } = require("../server/studio");
const { mountBizdev, emptyState } = require("../server/bizdevStore");
const delivery = require("../server/outreachDelivery");
const { validateReleaseTarget } = require("./releaseTarget.cjs");
const core = require("../src/prospectSourcesCore.mjs");

const checks = [];
function check(name, condition, detail = "") {
  checks.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}
function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}
function close(server) {
  return new Promise((resolve) => server.close(resolve));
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
        if (command === "EHLO" || command === "HELO") socket.write("250-sink.example\r\n250 AUTH LOGIN\r\n");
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
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, received })));
}
function workspaceWithApprovedMessage(now) {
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

async function main() {
  const workflow = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", "ci.yml"), "utf8");
  check("repo-ci-has-no-deploy-step", !/deploy|publish|hostinger|p2psites|ssh/i.test(workflow.replace(/upload-artifact/g, "")), "validation/build artifact only");
  const noTarget = validateReleaseTarget({});
  const exactTarget = validateReleaseTarget({ MP_RELEASE_TARGET_URL: "https://larry-powerhouse.p2psites.com/" });
  const hostingerTarget = validateReleaseTarget({ MP_RELEASE_TARGET_URL: "https://example.hostinger.com/" });
  const mpcomTarget = validateReleaseTarget({ MP_RELEASE_TARGET_URL: "https://marketingpowerhouse.com/" });
  check("release-target-review-default-and-larry-exact", noTarget.ok && noTarget.mode === "review-build-only" && exactTarget.ok, exactTarget.detail);
  check("release-target-blocks-hostinger-and-marketingpowerhouse", !hostingerTarget.ok && hostingerTarget.error === "forbidden-release-host" && !mpcomTarget.ok && mpcomTarget.error === "forbidden-release-host", `${hostingerTarget.error}; ${mpcomTarget.error}`);
  const appSource = fs.readFileSync(path.join(__dirname, "..", "src", "App.js"), "utf8");
  const buildScript = fs.readFileSync(path.join(__dirname, "build-with-identity.cjs"), "utf8");
  check("visible-build-identity-and-build-meta-implemented", appSource.includes("data-testid=\"build-identity\"") && buildScript.includes("build-meta.json") && buildScript.includes("validateReleaseTarget"), "UI marker and build identity script present");

  const pilotFacts = [
    "The name/email/message form does not ask service type or qualification questions.",
    "There is no clearly visible after-hours intake for phone-led estimate requests.",
    "Separate quote paths for repairs and remodels are not clearly visible.",
  ];
  check("allentown-pilot-patterns-supported-consistently", pilotFacts.every((fact) => core.supportedOpportunityText(fact)), "3/3 fictional patterns recognized");

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "m52-verify-"));
  const original = { ...process.env };
  let server;
  let sink;
  try {
    sink = await startSmtpSink();
    const now = new Date(Date.now() - 3600000).toISOString();
    const seeded = workspaceWithApprovedMessage(now);
    process.env.BIZDEV_DATA_PATH = path.join(root, "business-development.json");
    process.env.FLEET_AI_QUEUE_PATH = path.join(root, "fleet-ai-queue.json");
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
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: seeded.workspace } }, null, 2));
    const app = express();
    mountStudio(app);
    mountBizdev(app);
    server = await listen(app);
    const port = server.address().port;
    const login = await request(port, "POST", "/api/login", { password: process.env.STUDIO_PASSWORD });
    const cookie = String(login.headers["set-cookie"] || "").split(";")[0];
    const initial = JSON.parse((await request(port, "GET", "/api/bizdev/outreach-delivery-status", null, { Cookie: cookie })).body);
    const premature = await request(port, "POST", "/api/bizdev/outreach-deliver", { messageId: seeded.message.id, approvalHash: seeded.message.approvalHash, recipient: seeded.message.recipient, subject: seeded.message.subject, body: seeded.message.body, confirmation: delivery.SEND_CONFIRMATION }, { Cookie: cookie });
    check("smtp-fails-closed-before-verification", initial.adapter === "smtp" && initial.deliverable === false && premature.status === 403 && sink.received.length === 0, `premature ${premature.status}`);
    const publicOverrideAttempt = await delivery.verifyTransport(emptyState(), { ...process.env, MP_OUTREACH_SMTP_HOST: "203.0.113.10" });
    check("smtp-public-host-override-blocked-in-private-pilot", publicOverrideAttempt.ok === false && publicOverrideAttempt.reason === "private-pilot-smtp-requires-loopback-or-private-sink", publicOverrideAttempt.reason);
    const verify = await request(port, "POST", "/api/bizdev/outreach-transport-verify", {}, { Cookie: cookie });
    const verified = JSON.parse(verify.body);
    check("smtp-sender-verification-loopback-only", verify.status === 200 && verified.verification.hostClass === "loopback-or-private-test-sink" && verified.readiness.deliverable === true && verified.verification.credentialStored === false, `verify ${verify.status}`);
    const send = await request(port, "POST", "/api/bizdev/outreach-deliver", { messageId: seeded.message.id, approvalHash: seeded.message.approvalHash, recipient: seeded.message.recipient, subject: seeded.message.subject, body: seeded.message.body, confirmation: delivery.SEND_CONFIRMATION }, { Cookie: cookie });
    const sendData = JSON.parse(send.body);
    const mimeOptOutCount = sink.received.length === 1 ? (sink.received[0].match(/reply\s+“no”\s+or\s+“unsubscribe”/g) || []).length : 0;
    check("smtp-delivers-exact-copy-to-isolated-sink-once", send.status === 200 && sendData.externalDelivery === false && sendData.message.deliveryMode === "smtp-loopback-sink" && sink.received.length === 1 && sink.received[0].includes("If this is not useful") && mimeOptOutCount === 1, `send ${send.status}; optoutCount=${mimeOptOutCount}`);
    check("smtp-response-redacts-addresses-and-body", !send.body.includes("owner@smtpclient.example") && !send.body.includes(seeded.message.body), "redacted delivery log/audit response");
    const duplicate = await request(port, "POST", "/api/bizdev/outreach-deliver", { messageId: seeded.message.id, approvalHash: seeded.message.approvalHash, recipient: seeded.message.recipient, subject: seeded.message.subject, body: seeded.message.body, confirmation: delivery.SEND_CONFIRMATION }, { Cookie: cookie });
    check("smtp-duplicate-send-blocked", duplicate.status === 409 && sink.received.length === 1, `duplicate ${duplicate.status}`);
    const badEvent = await request(port, "POST", "/api/bizdev/outreach-provider-event", { organizationId: "smtpclient", type: "reply", detail: "Thanks, I saw this." }, { Authorization: "Bearer wrong" });
    const reply = await request(port, "POST", "/api/bizdev/outreach-provider-event", { organizationId: "smtpclient", type: "reply", detail: "Thanks, I saw this." }, { Authorization: "Bearer fixture-provider-event-token" });
    const stateAfterReply = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, "utf8")).workspaces.operator;
    check("provider-webhook-token-and-redacted-generic-reply", badEvent.status === 403 && reply.status === 200 && JSON.parse(reply.body).event.classification === "generic-reply" && stateAfterReply.organizations[0].reviewRequested === false && !stateAfterReply.outreachEvents[0].detail.includes("Thanks, I saw this"), `bad ${badEvent.status}, reply ${reply.status}`);
    const optout = await request(port, "POST", "/api/bizdev/outreach-provider-event", { organizationId: "smtpclient", type: "optout", detail: "unsubscribe" }, { Authorization: "Bearer fixture-provider-event-token" });
    const afterOptout = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, "utf8")).workspaces.operator;
    check("provider-optout-suppresses-and-stops-followup", optout.status === 200 && afterOptout.suppressions.some((item) => item.email === "owner@smtpclient.example") && !afterOptout.outreachEvents[0].detail.includes("unsubscribe"), `optout ${optout.status}`);
  } finally {
    if (server) await close(server);
    if (sink) await close(sink.server);
    Object.keys(process.env).forEach((key) => { if (!(key in original)) delete process.env[key]; });
    Object.assign(process.env, original);
    fs.rmSync(root, { recursive: true, force: true });
  }

  const failed = checks.filter((item) => !item.pass);
  console.log(`Milestone 5.2 verification: ${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exit(1);
});
