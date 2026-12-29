/**
 * @jest-environment node
 */
const express = require("express");
const http = require("http");
const { mountPilotSafety } = require("../server/pilotSafety");

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function request(port, method, route, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : "";
    const req = http.request({ host: "127.0.0.1", port, method, path: route, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

describe("private pilot external-access safeguards", () => {
  const oldPilot = process.env.MP_PRIVATE_PILOT;
  let server;
  beforeEach(() => { process.env.MP_PRIVATE_PILOT = "1"; });
  afterEach(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    server = null;
    if (oldPilot === undefined) delete process.env.MP_PRIVATE_PILOT; else process.env.MP_PRIVATE_PILOT = oldPilot;
  });

  test("blocks public intake, external research, live search and provider writes while preserving dry-run", async () => {
    const app = express();
    mountPilotSafety(app);
    app.post("/api/public/review-request", express.json(), (req, res) => res.json({ live: true }));
    app.post("/api/bizdev/research", express.json(), (req, res) => res.json({ live: true }));
    app.get("/api/search", (req, res) => res.json({ live: true }));
    app.post("/api/clients/client1/audit", express.json(), (req, res) => res.json({ live: true }));
    app.post("/api/ghl/publish", express.json(), (req, res) => res.json({ dryRunAccepted: true }));
    server = await listen(app);
    const port = server.address().port;
    for (const [method, route] of [
      ["POST", "/api/public/review-request"],
      ["POST", "/api/bizdev/research"],
      ["GET", "/api/search?q=example.test"],
      ["POST", "/api/clients/client1/audit"],
    ]) {
      const res = await request(port, method, route, {});
      expect(res.status).toBe(403);
      expect(JSON.parse(res.body).privatePilot).toBe(true);
    }
    const write = await request(port, "POST", "/api/ghl/publish", { dryRun: false, text: "fictional" });
    expect(write.status).toBe(403);
    const dry = await request(port, "POST", "/api/ghl/publish", { dryRun: true, text: "fictional" });
    expect(dry.status).toBe(200);
    expect(JSON.parse(dry.body).dryRunAccepted).toBe(true);
  });
});
