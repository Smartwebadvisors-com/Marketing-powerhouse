/**
 * @jest-environment node
 */
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const { mountStudio } = require("../server/studio");
const { mountCreativeStudio, defaultLayoutSpec } = require("../server/creativeStudio");

const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAeAAAAJYCAIAAAA1x6JHAAAGW0lEQVR42u3UMQ0AAAzDsMIYmAEb/NHoYckIciSzB0ChSABg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDYBBAxg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGLQKAAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNIBBqwBg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDYBBAxg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNIBBA2DQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNYNASABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGrQKAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNIBBA2DQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNYNAqABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNIBBA2DQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNYNAAGDQABg1g0AAYNIBBA2DQABg0gEEDYNAABg2AQQMYtAQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0gEGrAGDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNIBBA2DQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNYNAAGDQABg1g0AAYNIBBA2DQABg0gEEDYNAABg2AQQMYtAoAjR4LSrCB/DQnqQAAAABJRU5ErkJggg==";

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function request(port, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({
      host: "127.0.0.1",
      port,
      method,
      path: urlPath,
      headers: {
        ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    }, (res) => {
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

function buildApp() {
  const app = express();
  mountStudio(app);
  mountCreativeStudio(app);
  return app;
}


describe("creative layout geometry", () => {
  test("keeps the subline below a maximum-size headline", () => {
    const spec = defaultLayoutSpec({ brief: {} }, { width: 1200, height: 628 }, {
      headline: "TEST HEADLINE",
      subline: "Supporting exact copy",
      headlineSize: 150,
    });
    expect(spec.layers[1].box[1]).toBeGreaterThanOrEqual(spec.layers[0].box[3]);
  });

  test("rejects an explicit headline size outside the canvas limit", () => {
    expect(() => defaultLayoutSpec({ brief: {} }, { width: 1200, height: 628 }, {
      headline: "TEST HEADLINE",
      headlineSize: 151,
    })).toThrow(/between 12 and 150/);
  });

  test("reserves logo space below the subline", () => {
    const spec = defaultLayoutSpec({ brief: {} }, { width: 1200, height: 500 }, {
      headline: "TEST HEADLINE",
      subline: "Supporting exact copy",
      headlineSize: 100,
      logoFileId: "logo-file",
    });
    const subline = spec.layers.find((layer) => layer.kind === "text" && layer.text === "Supporting exact copy");
    const logo = spec.layers.find((layer) => layer.kind === "logo");
    expect(subline.box[3]).toBeLessThanOrEqual(logo.box[1]);
  });

  test("lets the renderer measure borderline sublines instead of applying a font-size heuristic", () => {
    expect(() => defaultLayoutSpec({ brief: {} }, { width: 1975, height: 470 }, {
      headline: "TEST HEADLINE",
      subline: "Supporting exact copy",
      headlineSize: 245,
    })).not.toThrow();
  });
  test("fails closed when a large headline enters the logo-safe area", () => {
    expect(() => defaultLayoutSpec({ brief: {} }, { width: 1200, height: 250 }, {
      headline: "TEST HEADLINE",
      headlineSize: 150,
      logoFileId: "logo-file",
    })).toThrow(/safe content area/);
  });
});

describe("Creative Studio integration", () => {
  const savedEnv = { ...process.env };
  let server;
  let tmpDir;
  let cookie;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mp-creative-test-"));
    process.env.STUDIO_DATA_PATH = path.join(tmpDir, "studio.json");
    process.env.CREATIVE_STUDIO_ROOT = path.join(tmpDir, "creative");
    process.env.STUDIO_PASSWORD = "creative-test-pass";
    delete process.env.STUDIO_AUTH_REQUIRED;
    if (!process.env.CREATIVE_PYTHON && fs.existsSync("/tmp/swa-creative-venv312/bin/python")) {
      process.env.CREATIVE_PYTHON = "/tmp/swa-creative-venv312/bin/python";
    }
    fs.writeFileSync(process.env.STUDIO_DATA_PATH, JSON.stringify({
      clients: [
        { id: "client-a", businessName: "Client A" },
        { id: "client-b", businessName: "Client B" },
      ],
    }));
    fs.writeFileSync(path.join(tmpDir, "campaigns.json"), JSON.stringify([
      { id: "camp-a", clientId: "client-a", name: "Campaign A" },
      { id: "camp-b", clientId: "client-b", name: "Campaign B" },
    ]));
    server = await listen(buildApp());
    const login = await request(server.address().port, "POST", "/api/login", { password: "creative-test-pass" });
    cookie = cookiePair(login);
  });

  afterEach(async () => {
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
    if (server) await new Promise((resolve) => server.close(resolve));
    server = null;
  });

  test("requires authentication for creative endpoints", async () => {
    const port = server.address().port;
    for (const [method, endpoint] of [
      ["GET", "/api/creative/status"],
      ["GET", "/api/creative/jobs"],
      ["POST", "/api/creative/jobs"],
    ]) {
      const res = await request(port, method, endpoint, method === "POST" ? {} : null);
      expect(res.status).toBe(401);
    }
  });

  test("rejects mismatched client/campaign ownership", async () => {
    const port = server.address().port;
    const res = await request(port, "POST", "/api/creative/jobs", {
      clientId: "client-a",
      campaignId: "camp-b",
      name: "wrong tenant scope",
    }, { Cookie: cookie });
    expect(res.status).toBe(403);
  });

  test("runs imported image through exact layout, PASS review, approval, campaign attachment, and rights audit", async () => {
    const port = server.address().port;
    const headers = { Cookie: cookie };
    const create = await request(port, "POST", "/api/creative/jobs", {
      clientId: "client-a",
      campaignId: "camp-a",
      name: "Integration acceptance job",
      exactCopy: "TEST HEADLINE",
    }, headers);
    expect(create.status).toBe(201);
    const job = JSON.parse(create.body).job;

    const asset = await request(port, "POST", `/api/creative/jobs/${job.id}/assets`, {
      kind: "source",
      filename: "source.png",
      dataUrl: `data:image/png;base64,${PNG_BASE64}`,
      rights: { status: "approved", approvedUses: ["marketing-campaign"] },
    }, headers);
    expect(asset.status).toBe(201);
    const source = JSON.parse(asset.body).file;
    expect(source.width).toBe(480);
    expect(source.height).toBe(600);

    const evidenceUpload = await request(port, "POST", `/api/creative/jobs/${job.id}/assets`, {
      kind: "evidence",
      filename: "rights.html",
      dataUrl: `data:text/html;base64,${Buffer.from("<html><script>alert(1)</script></html>").toString("base64")}`,
      rights: { status: "approved", approvedUses: ["marketing-campaign"] },
    }, headers);
    expect(evidenceUpload.status).toBe(201);
    const evidence = JSON.parse(evidenceUpload.body).file;
    const evidenceDownload = await request(port, "GET", `/api/creative/jobs/${job.id}/files/${evidence.id}`, null, headers);
    expect(evidenceDownload.status).toBe(200);
    expect(evidenceDownload.headers["content-disposition"]).toMatch(/^attachment/);

    const layout = await request(port, "POST", `/api/creative/jobs/${job.id}/layout`, {
      sourceFileId: source.id,
      headline: "TEST HEADLINE",
      headlineSize: 34,
    }, headers);
    expect(layout.status).toBe(201);
    const laidOut = JSON.parse(layout.body).file;
    expect(laidOut.mimeType).toBe("image/png");
    expect(fs.existsSync(path.join(process.env.CREATIVE_STUDIO_ROOT, "workspaces"))).toBe(true);

    const download = await request(port, "GET", `/api/creative/jobs/${job.id}/files/${laidOut.id}`, null, headers);
    expect(download.status).toBe(200);
    expect(download.headers["content-type"]).toMatch(/image\/png/);

    const premature = await request(port, "POST", `/api/creative/jobs/${job.id}/approve`, {
      fileId: laidOut.id,
      rightsApproved: true,
    }, headers);
    expect(premature.status).toBe(409);

    const review = await request(port, "POST", `/api/creative/jobs/${job.id}/review`, {
      fileId: laidOut.id,
      status: "PASS",
      notes: "Exact copy and dimensions verified in integration test.",
    }, headers);
    expect(review.status).toBe(201);

    const approve = await request(port, "POST", `/api/creative/jobs/${job.id}/approve`, {
      fileId: laidOut.id,
      rightsApproved: true,
      approvedUses: ["marketing-campaign"],
    }, headers);
    expect(approve.status).toBe(200);

    const failReview = await request(port, "POST", `/api/creative/jobs/${job.id}/review`, {
      fileId: laidOut.id,
      status: "FAIL",
      blockingDefects: ["test blocking defect"],
    }, headers);
    expect(failReview.status).toBe(201);
    const failedAttach = await request(port, "POST", `/api/creative/jobs/${job.id}/attach`, {
      campaignId: "camp-a",
      fileId: laidOut.id,
    }, headers);
    expect(failedAttach.status).toBe(409);
    const repairedReview = await request(port, "POST", `/api/creative/jobs/${job.id}/review`, {
      fileId: laidOut.id,
      status: "PASS",
      notes: "Operator re-reviewed and cleared the test defect.",
    }, headers);
    expect(repairedReview.status).toBe(201);

    const attach = await request(port, "POST", `/api/creative/jobs/${job.id}/attach`, {
      campaignId: "camp-a",
      fileId: laidOut.id,
    }, headers);
    expect(attach.status).toBe(200);
    const campaigns = JSON.parse(fs.readFileSync(path.join(tmpDir, "campaigns.json"), "utf8"));
    expect(campaigns[0].creativeAssets[0].fileId).toBe(laidOut.id);

    const preflight = await request(port, "POST", `/api/creative/jobs/${job.id}/preflight`, {
      fileId: laidOut.id,
      trimWidthInches: 8,
      trimHeightInches: 10,
      ppi: 300,
      bleedInches: 0,
    }, headers);
    expect(preflight.status).toBe(200);
    expect(JSON.parse(preflight.body).report.target_pixels).toEqual([2400, 3000]);

    const rights = await request(port, "POST", `/api/creative/jobs/${job.id}/rights-audit`, {
      use: "marketing-campaign",
    }, headers);
    expect(rights.status).toBe(200);
    expect(["DOCUMENTED", "REVIEW"]).toContain(JSON.parse(rights.body).report.status);
  }, 30000);
});
