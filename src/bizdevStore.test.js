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
const { scoreOrganization, recommendedNext } = require("./bizdevLogic");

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
    next.organizations.push({ id: "org1", name: "Fictional Co", domain: "fictional.example", evidenceReviewedAt: "2026-02-02T12:00:00.000Z", evidenceReviewedBy: "operator test" });
    next.evidence.push({ id: "evidence1", organizationId: "org1", sourceUrl: "https://fictional.example/contact", observedAt: new Date().toISOString(), retrievedAt: new Date().toISOString(), fact: "The request-a-call step is buried below several long sections.", extractionStatus: "observed" });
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

  test("authenticates and server-gates prospect discovery preview/import while stripping manual content at rest", async () => {
    const port = await start();
    const denied = await request(port, "POST", "/api/bizdev/prospect-discovery/preview", {});
    expect(denied.status).toBe(401);
    const login = await request(port, "POST", "/api/login", { password: "studio-pass" });
    const headers = { Cookie: cookiePair(login) };

    const invalid = await request(port, "POST", "/api/bizdev/prospect-discovery/preview", { config: { enabled: true } }, headers);
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatch(/operator approval|target industry|service area/i);

    const config = {
      enabled: true,
      operatorApproved: true,
      targetIndustries: ["Home Services"],
      serviceArea: "Demo County",
      retrieveWebsites: false,
      maxRowsPerSource: 5,
      approvedSources: [{
        id: "manual-server-test",
        label: "Manual server fictional CSV",
        type: "manual-csv",
        format: "csv",
        inlineContent: "name,industry,servicearea,website,email,fact,observedat\nServer Test Plumbing,Home Services,Demo County,https://servertestplumbing.example,owner@servertestplumbing.example,The request-a-call step is buried below several long sections.,",
        enabled: true,
        permissionConfirmed: true,
        operatorApproved: true,
        retrieveWebsites: false,
      }],
    };
    const preview = await request(port, "POST", "/api/bizdev/prospect-discovery/preview", { config }, headers);
    expect(preview.status).toBe(200);
    const previewData = JSON.parse(preview.body);
    expect(previewData.rows[0]).toMatchObject({ name: "Server Test Plumbing", supportedOpportunity: true, nextActionKey: "review-opportunity", contactQualifiesBuyer: false });

    const current = JSON.parse((await request(port, "GET", "/api/bizdev", null, headers)).body);
    const imported = await request(port, "POST", "/api/bizdev/prospect-discovery/import", { revision: current.revision, config, candidates: previewData.rows, keys: [previewData.rows[0].key] }, headers);
    expect(imported.status).toBe(200);
    const importedData = JSON.parse(imported.body);
    expect(importedData.imported).toHaveLength(1);
    expect(importedData.workspace.organizations[0]).toMatchObject({ name: "Server Test Plumbing" });
    expect(importedData.workspace.organizations[0].evidenceReviewedAt || "").toBe("");
    expect(importedData.workspace.evidence[0].sourceUrl).toMatch(/manual inline content|servertestplumbing/);
    const importedScore = scoreOrganization(importedData.workspace, importedData.workspace.organizations[0]);
    const importedNext = recommendedNext(importedData.workspace, importedData.workspace.organizations[0]);
    expect(importedScore.evidenceSufficiency).toBe("supported-opportunity");
    expect(importedNext).toMatchObject({ nextActionKey: "review-opportunity", contactQualifiesBuyer: false, scoreQualifiesBuyer: false });
    const reloadedAfterImport = JSON.parse((await request(port, "GET", "/api/bizdev", null, headers)).body);
    const reloadedOrg = reloadedAfterImport.organizations.find((item) => item.name === "Server Test Plumbing");
    expect(recommendedNext(reloadedAfterImport, reloadedOrg).nextActionKey).toBe("review-opportunity");

    const savedState = { ...importedData.workspace };
    savedState.prospectDiscoveryConfig = config;
    const put = await request(port, "PUT", "/api/bizdev", savedState, headers);
    expect(put.status).toBe(200);
    expect(fs.readFileSync(dataFile, "utf8")).not.toMatch(/Server Test Plumbing,Home Services/);
    expect(JSON.parse(put.body).prospectDiscoveryConfig.approvedSources[0].inlineContent).toBe("");

    const gatedWorkspace = JSON.parse(put.body);
    const importedOrg = gatedWorkspace.organizations[0];
    const operatorReviewedWorkspace = { ...gatedWorkspace, organizations: gatedWorkspace.organizations.map((org, index) => index === 0 ? { ...org, evidenceReviewedAt: new Date().toISOString(), evidenceReviewedBy: "operator test review" } : org) };
    const validDraftWorkspace = { ...operatorReviewedWorkspace, drafts: [{ id: "draft_gate_valid", organizationId: importedOrg.id, channel: "email", status: "draft", subject: "A review idea", body: "Fictional draft", recipient: "owner@servertestplumbing.example", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }] };
    const validDraftSave = await request(port, "PUT", "/api/bizdev", validDraftWorkspace, headers);
    expect(validDraftSave.status).toBe(200);
    const duplicateDraftWorkspace = JSON.parse(validDraftSave.body);
    duplicateDraftWorkspace.drafts.unshift({ ...duplicateDraftWorkspace.drafts[0], id: "draft_gate_duplicate" });
    const duplicateDraftSave = await request(port, "PUT", "/api/bizdev", duplicateDraftWorkspace, headers);
    expect(duplicateDraftSave.status).toBe(409);
    expect(duplicateDraftSave.body).toMatch(/already has a local draft/);

    const validAssessmentWorkspace = JSON.parse(validDraftSave.body);
    validAssessmentWorkspace.organizations.unshift({ id: "assessmentgateorg", name: "Assessment Gate Co", domain: "assessmentgate.example", website: "https://assessmentgate.example", industry: "Home Services", serviceArea: "Demo County", status: "new", evidenceReviewedAt: new Date().toISOString(), evidenceReviewedBy: "operator test review", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    validAssessmentWorkspace.evidence.push({ id: "assessmentgateevidence", organizationId: "assessmentgateorg", sourceUrl: "https://assessmentgate.example/contact", observedAt: new Date().toISOString(), retrievedAt: new Date().toISOString(), fact: "The request-a-call step is buried below several long sections.", extractionStatus: "observed" });
    validAssessmentWorkspace.assessments.unshift({ id: "assessment_gate_valid", organizationId: "assessmentgateorg", type: "complimentary", status: "draft", content: { type: "complimentary", title: "Fictional complimentary review" }, createdAt: new Date().toISOString() });
    const validAssessmentSave = await request(port, "PUT", "/api/bizdev", validAssessmentWorkspace, headers);
    expect(validAssessmentSave.status).toBe(200);

    const weakAssessmentWorkspace = JSON.parse(validAssessmentSave.body);
    weakAssessmentWorkspace.organizations.unshift({ id: "weakassessmentorg", name: "Weak Assessment Co", domain: "weakassessment.example", website: "https://weakassessment.example", industry: "Home Services", serviceArea: "Demo County", status: "new", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    weakAssessmentWorkspace.assessments.unshift({ id: "assessment_gate_weak", organizationId: "weakassessmentorg", type: "complimentary", status: "draft", content: { type: "complimentary", title: "Weak fictional review" }, createdAt: new Date().toISOString() });
    const weakAssessmentSave = await request(port, "PUT", "/api/bizdev", weakAssessmentWorkspace, headers);
    expect(weakAssessmentSave.status).toBe(422);
    expect(weakAssessmentSave.body).toMatch(/Cannot prepare a complimentary assessment: Collect evidence|Evidence review or an explicit review request is required/);

    const weakWorkspace = JSON.parse(validAssessmentSave.body);
    weakWorkspace.organizations.unshift({ id: "weakgate", name: "Weak Gate Co", domain: "weakgate.example", website: "https://weakgate.example", industry: "Home Services", serviceArea: "Demo County", status: "new", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    weakWorkspace.drafts.unshift({ id: "draft_gate_weak", organizationId: "weakgate", channel: "email", status: "draft", subject: "A review idea", body: "Fictional draft", recipient: "owner@weakgate.example", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    const weakDraftSave = await request(port, "PUT", "/api/bizdev", weakWorkspace, headers);
    expect(weakDraftSave.status).toBe(422);
    expect(weakDraftSave.body).toMatch(/Collect evidence|contact address or score alone never qualifies/);

    const weakOutreachWorkspace = JSON.parse(validAssessmentSave.body);
    weakOutreachWorkspace.organizations.unshift({ id: "weakoutreachorg", name: "Weak Outreach Co", domain: "weakoutreach.example", website: "https://weakoutreach.example", industry: "Home Services", serviceArea: "Demo County", status: "new", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    weakOutreachWorkspace.contacts.push({ id: "weakoutreachcontact", organizationId: "weakoutreachorg", email: "owner@weakoutreach.example", createdAt: new Date().toISOString() });
    weakOutreachWorkspace.outreachMessages.unshift({ id: "outreach_gate_weak", organizationId: "weakoutreachorg", recipient: "owner@weakoutreach.example", sender: "larry@smartwebadvisors.example", status: "draft", step: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    const weakOutreachSave = await request(port, "PUT", "/api/bizdev", weakOutreachWorkspace, headers);
    expect(weakOutreachSave.status).toBe(422);
    expect(weakOutreachSave.body).toMatch(/Cannot create outreach: Collect evidence|contact address or score alone never qualifies/);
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
