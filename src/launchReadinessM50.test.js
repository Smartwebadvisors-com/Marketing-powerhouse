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

describe("Milestone 5.0 launch readiness health and safety", () => {
  const original = { ...process.env };
  let dir;
  let server;
  let port;
  let cookie;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "m50-test-"));
    process.env.BIZDEV_DATA_PATH = path.join(dir, "business-development.json");
    process.env.FLEET_AI_QUEUE_PATH = path.join(dir, "fleet-ai-queue.json");
    process.env.STUDIO_PASSWORD = "fixture-password-m50";
    process.env.FLEET_AI_WORKER_TOKEN = "fixture-worker-token-m50";
    process.env.MP_PRIVATE_PILOT = "1";
    process.env.MP_MODEL_ENDPOINT = "http://127.0.0.1:11434/api/generate";
    const workspace = emptyState();
    workspace.organizations.push({ id: "m50client", name: "M50 Fictional Client", industry: "Home Services", branch: "Main", serviceArea: "Demo County", domain: "m50client.example", status: "new", createdAt: "2026-02-05T12:00:00.000Z", updatedAt: "2026-02-05T12:00:00.000Z" });
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: workspace } }, null, 2));
    const app = express();
    mountHealth(app);
    mountStudio(app);
    mountBizdev(app);
    server = await listen(app);
    port = server.address().port;
    const login = await request(port, "POST", "/api/login", { password: "fixture-password-m50" });
    expect(login.status).toBe(200);
    cookie = String(login.headers["set-cookie"] || "").split(";")[0];
  });

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    Object.keys(process.env).forEach((key) => { if (!(key in original)) delete process.env[key]; });
    Object.assign(process.env, original);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("public health is minimal while business data and readiness require authentication", async () => {
    const health = await request(port, "GET", "/api/health");
    expect(health.status).toBe(200);
    const healthJson = JSON.parse(health.body);
    expect(healthJson).toMatchObject({ ok: true, status: "up", service: "marketing-powerhouse" });
    expect(health.body).not.toMatch(/fixture-password|fixture-worker-token|11434|\/tmp\//);
    expect((await request(port, "GET", "/api/bizdev")).status).toBe(401);
    expect((await request(port, "GET", "/api/bizdev/launch-readiness")).status).toBe(401);
  });

  test("authenticated readiness reports safe defaults, redacted persistence and blocked launch", async () => {
    const response = await request(port, "GET", "/api/bizdev/launch-readiness", null, { Cookie: cookie });
    expect(response.status).toBe(200);
    const report = JSON.parse(response.body);
    expect(report.status).toBe("verification-pass-launch-blocked");
    expect(report.launchAuthorized).toBe(false);
    expect(report.activationStatus).toBe("off");
    expect(report.checks.map((item) => item.id)).toEqual(expect.arrayContaining(["authentication-required", "data-isolation", "safe-defaults", "no-external-delivery-or-provider-write", "health-and-data-readability", "backup-rollback-support", "secret-redaction", "launch-authorization"]));
    expect(report.checks.find((item) => item.id === "launch-authorization").status).toBe("blocked");
    expect(report.data.file.file).toBe("authorized local data file (path withheld)");
    expect(response.body).not.toMatch(/fixture-password|fixture-worker-token|11434|\/tmp\/|m50-test-/);
  });

  test("cross-client evidence references still fail closed server-side", async () => {
    const workspaceResponse = await request(port, "GET", "/api/bizdev", null, { Cookie: cookie });
    const workspace = JSON.parse(workspaceResponse.body);
    const org = workspace.organizations[0];
    const response = await request(port, "POST", "/api/bizdev/assessment-integrations", {
      organizationId: org.id,
      assessment: { type: "complimentary", preparedFor: org.name },
      bgaRecord: { extensions: { prospect_organization_id: org.id }, evidence: [{ id: "evidence-from-another-client" }] },
      evidenceSnapshot: [],
    }, { Cookie: cookie });
    expect(response.status).toBe(400);
    expect(response.body).toMatch(/outside the selected client|client isolation/i);
  });
});

test("demo and live stores are distinct by default while explicit test paths remain authoritative", () => {
  jest.resetModules();
  const priorDemo = process.env.BIZDEV_DEMO;
  const priorPath = process.env.BIZDEV_DATA_PATH;
  delete process.env.BIZDEV_DEMO;
  delete process.env.BIZDEV_DATA_PATH;
  const fresh = require("../server/bizdevStore");
  expect(fresh.dataPath().endsWith(path.join("data", "business-development.demo.json"))).toBe(true);
  process.env.BIZDEV_DEMO = "0";
  expect(fresh.dataPath().endsWith(path.join("data", "business-development.json"))).toBe(true);
  process.env.BIZDEV_DATA_PATH = "/tmp/isolated-m50.json";
  expect(fresh.dataPath()).toBe("/tmp/isolated-m50.json");
  if (priorDemo == null) delete process.env.BIZDEV_DEMO; else process.env.BIZDEV_DEMO = priorDemo;
  if (priorPath == null) delete process.env.BIZDEV_DATA_PATH; else process.env.BIZDEV_DATA_PATH = priorPath;
});
