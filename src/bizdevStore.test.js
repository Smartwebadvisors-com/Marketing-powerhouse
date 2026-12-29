/**
 * @jest-environment node
 */
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const { mountStudio } = require("../server/studio");
const { mountBizdev, emptyState, migrateStore, sanitizeState } = require("../server/bizdevStore");

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function request(port, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({ host: "127.0.0.1", port, method, path: urlPath, headers: { ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}), ...headers } }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cookiePair(res) {
  const raw = res.headers["set-cookie"];
  const line = Array.isArray(raw) ? raw[0] : raw;
  return line ? line.split(";")[0] : "";
}

describe("business development persistence", () => {
  const originalPassword = process.env.STUDIO_PASSWORD;
  const originalData = process.env.BIZDEV_DATA_PATH;
  let server;
  let dataFile;

  beforeEach(() => {
    dataFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mp-bizdev-")), "bizdev.json");
    process.env.BIZDEV_DATA_PATH = dataFile;
    process.env.STUDIO_PASSWORD = "studio-pass";
    process.env.STUDIO_AUTH_REQUIRED = "1";
  });

  afterEach(async () => {
    if (originalPassword === undefined) delete process.env.STUDIO_PASSWORD;
    else process.env.STUDIO_PASSWORD = originalPassword;
    if (originalData === undefined) delete process.env.BIZDEV_DATA_PATH;
    else process.env.BIZDEV_DATA_PATH = originalData;
    if (server) await new Promise((resolve) => server.close(resolve));
    server = null;
  });

  async function start() {
    const app = express();
    mountStudio(app);
    mountBizdev(app);
    server = await listen(app);
    return server.address().port;
  }

  test("requires the authenticated operator and persists a migration-versioned workspace", async () => {
    const port = await start();
    const denied = await request(port, "GET", "/api/bizdev");
    expect(denied.status).toBe(401);

    const login = await request(port, "POST", "/api/login", { password: "studio-pass" });
    const headers = { Cookie: cookiePair(login) };
    const initial = await request(port, "GET", "/api/bizdev", null, headers);
    expect(initial.status).toBe(200);
    expect(JSON.parse(initial.body).version).toBe(1);

    const next = emptyState();
    next.mode = "manual";
    next.organizations.push({ id: "org1", name: "Fictional Co", domain: "fictional.example" });
    next.outreachMessages.push({ id: "outreach1", organizationId: "org1", status: "draft", recipient: "owner@fictional.example" });
    next.outbox.push({ id: "outbox1", messageId: "outreach1", status: "queued", idempotencyKey: "k" });
    next.outreachEvents.push({ id: "event1", organizationId: "org1", type: "reply", simulated: true });
    next.outreachAudit.push({ id: "audit1", messageId: "outreach1", type: "draft-created", simulated: true });
    next.simulatedCrmRecords.push({ id: "crm1", messageId: "outreach1", simulated: true });
    next.simulatedWebhookEvents.push({ id: "hook1", messageId: "outreach1", simulated: true });
    next.simulatedBookingEvents.push({ id: "booking1", messageId: "outreach1", simulated: true });
    next.discoveryRuns.push({ id: "disc1", simulated: true, liveDiscovery: false });
    next.consultations.push({ id: "consult1", organizationId: "org1", status: "scheduled", simulated: true, externalWrite: false });
    next.checkoutOrders.push({ id: "order1", organizationId: "org1", status: "refunded", paidAt: "2026-02-02T12:05:00.000Z", refundedAt: "2026-02-02T12:10:00.000Z", fulfillmentTaskId: "fulfill1", livePayment: false, simulated: true });
    next.paymentEvents.push({ id: "pay1", orderId: "order1", type: "success", idempotencyKey: "pay-key", effect: "paid", simulated: true });
    next.tasks.push({ id: "fulfill1", organizationId: "org1", kind: "paid-delivery", status: "cancelled", cancellationReason: "mock-refund", orderId: "order1", relatedId: "assess1" });
    next.fleetCandidates.push({ id: "fleetcand1", key: "cedar", reviewStatus: "approved", simulated: true, liveDiscovery: false });
    next.fleetDiscoveryRuns.push({ id: "fleetrun1", runKey: "run-key", status: "success", simulated: true, externalCalls: 0 });
    next.fleetRoutingSnapshots.push({ id: "fleetsnap1", scenario: "degraded", simulated: true, externalRouting: false });
    next.fleetDiscoveryAutomation = { ...next.fleetDiscoveryAutomation, enabled: true, autoCheck: true, paused: true, industry: "Home Services", geography: "Demo County", dailyCap: 2, runHistory: [{ runId: "fleetrun1" }] };
    next.availability.windows = [{ day: 2, start: "10:00", end: "12:00" }];
    const saved = await request(port, "PUT", "/api/bizdev", next, headers);
    expect(saved.status).toBe(200);
    expect(JSON.parse(saved.body).organizations[0].domain).toBe("fictional.example");
    expect(fs.readFileSync(dataFile, "utf8")).toMatch(/fictional\.example/);

    const reread = await request(port, "GET", "/api/bizdev", null, headers);
    const persisted = JSON.parse(reread.body);
    expect(persisted.mode).toBe("manual");
    expect(persisted.outreachMessages[0].id).toBe("outreach1");
    expect(persisted.outbox[0].id).toBe("outbox1");
    expect(persisted.outreachEvents[0].id).toBe("event1");
    expect(persisted.outreachAudit[0].id).toBe("audit1");
    expect(persisted.simulatedCrmRecords[0].id).toBe("crm1");
    expect(persisted.simulatedWebhookEvents[0].id).toBe("hook1");
    expect(persisted.simulatedBookingEvents[0].id).toBe("booking1");
    expect(persisted.discoveryRuns[0].id).toBe("disc1");
    expect(persisted.consultations[0].id).toBe("consult1");
    expect(persisted.checkoutOrders[0].id).toBe("order1");
    expect(persisted.paymentEvents[0].idempotencyKey).toBe("pay-key");
    expect(persisted.paymentEvents[0].effect).toBe("paid");
    expect(persisted.checkoutOrders[0].fulfillmentTaskId).toBe("fulfill1");
    expect(persisted.tasks[0].orderId).toBe("order1");
    expect(persisted.tasks[0].cancellationReason).toBe("mock-refund");
    expect(persisted.fleetCandidates[0].key).toBe("cedar");
    expect(persisted.fleetDiscoveryRuns[0].runKey).toBe("run-key");
    expect(persisted.fleetRoutingSnapshots[0].scenario).toBe("degraded");
    expect(persisted.fleetDiscoveryAutomation.enabled).toBe(true);
    expect(persisted.fleetDiscoveryAutomation.autoCheck).toBe(true);
    expect(persisted.fleetDiscoveryAutomation.paused).toBe(true);
    expect(persisted.fleetDiscoveryAutomation.externalRouting).toBe(false);
    expect(persisted.availability.windows[0].start).toBe("10:00");
  });

  test("migrates a version zero flat state into the operator workspace", () => {
    const migrated = migrateStore({ organizations: [{ id: "old" }], contacts: [] });
    expect(migrated.version).toBe(1);
    expect(migrated.workspaces.operator.organizations[0].id).toBe("old");
  });
});

test('server sanitization preserves zero fleet retry limit for auto-check equality', () => {
  const state = emptyState();
  state.fleetDiscoveryAutomation.retryLimit = 0;
  expect(sanitizeState(state).fleetDiscoveryAutomation.retryLimit).toBe(0);
});
