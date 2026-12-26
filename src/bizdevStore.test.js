/**
 * @jest-environment node
 */
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const { mountStudio } = require("../server/studio");
const { mountBizdev, emptyState, migrateStore } = require("../server/bizdevStore");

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
    const saved = await request(port, "PUT", "/api/bizdev", next, headers);
    expect(saved.status).toBe(200);
    expect(JSON.parse(saved.body).organizations[0].domain).toBe("fictional.example");
    expect(fs.readFileSync(dataFile, "utf8")).toMatch(/fictional\.example/);

    const reread = await request(port, "GET", "/api/bizdev", null, headers);
    expect(JSON.parse(reread.body).mode).toBe("manual");
  });

  test("migrates a version zero flat state into the operator workspace", () => {
    const migrated = migrateStore({ organizations: [{ id: "old" }], contacts: [] });
    expect(migrated.version).toBe(1);
    expect(migrated.workspaces.operator.organizations[0].id).toBe("old");
  });
});
