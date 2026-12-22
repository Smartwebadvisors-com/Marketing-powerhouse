/**
 * @jest-environment node
 */
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const { mountStudio } = require("../server/studio");
const { mountCreativeStudio, defaultLayoutSpec, applyMeasuredLayout } = require("../server/creativeStudio");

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
  test("rejects an explicit headline size outside the canvas limit", () => {
    expect(() => defaultLayoutSpec({ brief: {} }, { width: 1200, height: 628 }, {
      headline: "TEST HEADLINE",
      headlineSize: 151,
    })).toThrow(/between 12 and 150/);
  });

  test("stacks text using measured visible ink rather than estimated boxes", () => {
    const spec = defaultLayoutSpec({ brief: {} }, { width: 1200, height: 500 }, {
      headline: "TEST HEADLINE",
      subline: "Supporting exact copy",
      headlineSize: 100,
      logoFileId: "logo-file",
    });
    applyMeasuredLayout(spec, { width: 1200, height: 500 }, [
      { width: 500, height: 110, inkWidth: 490, inkHeight: 80 },
      { width: 400, height: 55, inkWidth: 390, inkHeight: 35 },
      null,
    ]);
    const headline = spec.layers[0];
    const subline = spec.layers[1];
    const logo = spec.layers[2];
    expect(headline.box).toEqual([28, 28, 1172, 138]);
    expect(subline.box[1]).toBe(28 + 80 + 10);
    expect(subline.box[1] + 35 + 10).toBeLessThanOrEqual(logo.box[1]);
  });

  test("accepts text whose visible ink fits even when font metrics cross logo clearance", () => {
    const spec = defaultLayoutSpec({ brief: {} }, { width: 1200, height: 250 }, {
      headline: "TEST HEADLINE",
      headlineSize: 150,
      logoFileId: "logo-file",
    });
    expect(() => applyMeasuredLayout(spec, { width: 1200, height: 250 }, [
      { width: 500, height: 170, inkWidth: 490, inkHeight: 130 },
      null,
    ])).not.toThrow();
    expect(spec.layers[0].box[3]).toBe(194);
  });

  test("rejects text whose measured visible ink enters the logo clearance", () => {
    const spec = defaultLayoutSpec({ brief: {} }, { width: 1200, height: 250 }, {
      headline: "TEST HEADLINE",
      headlineSize: 150,
      logoFileId: "logo-file",
    });
    expect(() => applyMeasuredLayout(spec, { width: 1200, height: 250 }, [
      { width: 500, height: 190, inkWidth: 490, inkHeight: 170 },
      null,
    ])).toThrow(/do not fit together/);
  });

  test("rejects measured horizontal overflow before rendering", () => {
    const spec = defaultLayoutSpec({ brief: {} }, { width: 600, height: 400 }, {
      headline: "TEST HEADLINE",
      headlineSize: 60,
    });
    expect(() => applyMeasuredLayout(spec, { width: 600, height: 400 }, [
      { width: 700, height: 60, inkWidth: 690, inkHeight: 45 },
    ])).toThrow(/horizontal area/);
  });
  test("lets logo-free text reach the bottom margin without a logo gap", () => {
    const spec = defaultLayoutSpec({ brief: {} }, { width: 1200, height: 500 }, {
      headline: "TEST HEADLINE",
      headlineSize: 100,
    });
    expect(() => applyMeasuredLayout(spec, { width: 1200, height: 500 }, [
      { width: 500, height: 450, inkWidth: 490, inkHeight: 444 },
    ])).not.toThrow();
    expect(spec.layers[0].box[1] + 444).toBe(472);
  });

  test("bounds exact layout text before worker measurement", () => {
    expect(() => defaultLayoutSpec({ brief: {} }, { width: 1200, height: 500 }, {
      headline: "x".repeat(2001),
    })).toThrow(/2000 characters or fewer/);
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

  test("creates templates, backups, system status, social exports, and fleet vision QA evidence", async () => {
    const port = server.address().port;
    const headers = { Cookie: cookie };
    const create = await request(port, "POST", "/api/creative/jobs", {
      clientId: "client-a",
      name: "Enhancement acceptance job",
      exactCopy: "TEST HEADLINE",
    }, headers);
    expect(create.status).toBe(201);
    const job = JSON.parse(create.body).job;

    const templateSave = await request(port, "POST", "/api/creative/templates", {
      clientId: "client-a",
      name: "Local services social",
      exactCopy: "TEST HEADLINE",
      visualPrompt: "Professional service scene with clean empty space",
      width: 1200,
      height: 628,
    }, headers);
    expect(templateSave.status).toBe(201);
    const template = JSON.parse(templateSave.body).template;
    const templateList = await request(port, "GET", "/api/creative/templates?clientId=client-a", null, headers);
    expect(templateList.status).toBe(200);
    expect(JSON.parse(templateList.body).templates.some((tpl) => tpl.id === template.id)).toBe(true);

    const asset = await request(port, "POST", `/api/creative/jobs/${job.id}/assets`, {
      kind: "source",
      filename: "source.png",
      dataUrl: `data:image/png;base64,${PNG_BASE64}`,
      rights: { status: "approved", approvedUses: ["marketing-campaign"] },
    }, headers);
    expect(asset.status).toBe(201);
    const source = JSON.parse(asset.body).file;

    const exported = await request(port, "POST", `/api/creative/jobs/${job.id}/social-export`, {
      fileId: source.id,
      width: 300,
      height: 300,
      mode: "pad",
    }, headers);
    expect(exported.status).toBe(201);
    const social = JSON.parse(exported.body).file;
    expect(social.kind).toBe("social-export");
    expect([social.width, social.height]).toEqual([300, 300]);
    expect(social.rights.status).toBe("approved");

    const videosDir = path.join(tmpDir, "generated_videos");
    fs.mkdirSync(videosDir, { recursive: true });
    const mp4 = Buffer.alloc(128);
    mp4.writeUInt32BE(24, 0);
    mp4.write("ftypisom", 4, "ascii");
    fs.writeFileSync(path.join(videosDir, "vid_test.mp4"), mp4);
    fs.writeFileSync(path.join(videosDir, "history.json"), JSON.stringify([{ id: "vid_test", prompt: "Shop exterior motion", lane: "ltx-pro6000", mediaBankUrl: "https://example.invalid/vid.mp4" }]));
    const importedVideo = await request(port, "POST", `/api/creative/jobs/${job.id}/import-video`, { videoId: "vid_test" }, headers);
    expect(importedVideo.status).toBe(201);
    const videoFile = JSON.parse(importedVideo.body).file;
    expect(videoFile.kind).toBe("video-candidate");
    expect(videoFile.rights.status).toBe("pending");
    const videoReview = await request(port, "POST", `/api/creative/jobs/${job.id}/review`, { fileId: videoFile.id, status: "PASS", notes: "Reviewed motion, focus, and artifacts." }, headers);
    expect(videoReview.status).toBe(201);
    const videoApproval = await request(port, "POST", `/api/creative/jobs/${job.id}/approve`, { fileId: videoFile.id, rightsApproved: true, approvedUses: ["marketing-campaign"] }, headers);
    expect(videoApproval.status).toBe(200);

    const originalFetch = global.fetch;
    process.env.FLEET_MESH_KEY = "vision-test-key";
    global.fetch = jest.fn(async () => ({
      ok: true,
      text: async () => JSON.stringify({
        model: "gemma3:27b",
        choices: [{ message: { content: JSON.stringify({
          scores: { exact_copy_accuracy: 9, typography_legibility: 8 },
          average: 8.5,
          verdict: "pass",
          hard_blockers: [],
          issues: [],
          strengths: ["Readable exact copy"],
        }) } }],
      }),
    }));
    try {
      const vision = await request(port, "POST", `/api/creative/jobs/${job.id}/vision-review`, { fileId: social.id }, headers);
      expect(vision.status).toBe(201);
      const review = JSON.parse(vision.body).visionReview;
      expect(review.average).toBe(8.5);
      expect(review.verdict).toBe("pass");
    } finally {
      global.fetch = originalFetch;
    }

    const backup = await request(port, "POST", "/api/creative/backups", {}, headers);
    expect(backup.status).toBe(201);
    expect(JSON.parse(backup.body).backup.jobCount).toBeGreaterThanOrEqual(1);
    const backupList = await request(port, "GET", "/api/creative/backups", null, headers);
    expect(backupList.status).toBe(200);
    const backupBody = JSON.parse(backupList.body);
    expect(backupBody.count).toBeGreaterThanOrEqual(1);
    fs.mkdirSync(path.join(process.env.CREATIVE_STUDIO_ROOT, "backups", "pre-rollback-29990101T000000Z"), { recursive: true });
    const backupListWithSafetyCopy = await request(port, "GET", "/api/creative/backups", null, headers);
    expect(backupListWithSafetyCopy.status).toBe(200);
    const backupBodyWithSafetyCopy = JSON.parse(backupListWithSafetyCopy.body);
    expect(backupBodyWithSafetyCopy.count).toBe(backupBody.count);
    expect(backupBodyWithSafetyCopy.latest.id).not.toMatch(/^pre-rollback-/);
    expect(Number.isNaN(Date.parse(backupBodyWithSafetyCopy.latest.createdAt))).toBe(false);

    const status = await request(port, "GET", "/api/creative/system-status", null, headers);
    expect(status.status).toBe(200);
    const system = JSON.parse(status.body);
    expect(system.stores.templates).toBeGreaterThanOrEqual(1);
    expect(system.backups.count).toBeGreaterThanOrEqual(1);

    const removed = await request(port, "DELETE", `/api/creative/templates/${template.id}`, null, headers);
    expect(removed.status).toBe(200);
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

    const logoUpload = await request(port, "POST", `/api/creative/jobs/${job.id}/assets`, {
      kind: "logo",
      filename: "approved-logo.png",
      dataUrl: `data:image/png;base64,${PNG_BASE64}`,
      rights: { status: "approved", approvedUses: ["marketing-campaign"] },
    }, headers);
    expect(logoUpload.status).toBe(201);
    const logo = JSON.parse(logoUpload.body).file;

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
      logoFileId: logo.id,
      headline: "TEST HEADLINE",
      subline: "Measured supporting copy",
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
