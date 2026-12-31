/**
 * @jest-environment node
 */
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const { mountStudio } = require("../server/studio");
const {
  mountClaude,
  anthropicToOpenAIMessages,
  openAIToAnthropicResponse,
} = require("../server/claudeProxy");
const zlib = require("zlib");
const {
  mountImageFleet,
  compileFleetPrompt,
  compileEnhanceRefreshPrompt,
  buildZImageWorkflow,
  buildUpscaleWorkflow,
  buildImg2ImgWorkflow,
  validateUploadedImage,
  sanitizeFilename,
  extractComboOptions,
  computeImg2ImgDimensions,
  computeUpscalePreScale,
  resolveEnhanceDenoise,
  clearImageStatusCache,
} = require("../server/imageFleet");
const {
  mountFleetSearch,
  normalizeSearxResults,
  parseJinaSearchResults,
} = require("../server/fleetSearch");
const {
  mountGhl,
  buildGhlPostPayload,
  clearGhlStatusCache,
} = require("../server/ghl");
const { mountIntegrations } = require("../server/integrations");

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function request(port, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path: urlPath,
        headers: {
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => { data += chunk; });
        res.on("end", () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function buildFullApp() {
  const app = express();
  mountStudio(app);
  mountClaude(app);
  mountImageFleet(app);
  mountFleetSearch(app);
  mountGhl(app);
  mountIntegrations(app);
  return app;
}

describe("fleet integrations backend", () => {
  const savedEnv = { ...process.env };
  let server;
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mp-fleet-"));
    process.env.STUDIO_DATA_PATH = path.join(tmpDir, "studio.json");
    process.env.STUDIO_PASSWORD = "test-password";
    process.env.STUDIO_AUTH_REQUIRED = "1";
    process.env.MP_ZERO_PAID_AI = "0";
    process.env.MP_PRIVATE_PILOT = "0";
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.FLEET_MESH_KEY;
    delete process.env.FLEET_SEARCH_KEY;
    delete process.env.GHL_PRIVATE_INTEGRATION_TOKEN;
    delete process.env.GHL_LOCATION_PIT;
    delete process.env.GHL_LOCATION_ID;
    delete process.env.GHL_LOCATION_NAME;
    delete process.env.GHL_USER_ID;
    delete process.env.ZIMAGE_WORKERS_FILE;
    delete process.env.ZIMAGE_WORKERS_JSON;
    clearGhlStatusCache();
    clearImageStatusCache();
  });

  afterEach(async () => {
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
    delete global.fetch;
    jest.restoreAllMocks();
  });

  test("converts Anthropic messages to OpenAI format and back with paid:false metadata", () => {
    const msgs = anthropicToOpenAIMessages({
      system: "You are a brand strategist.",
      messages: [
        { role: "user", content: [{ type: "text", text: "Write a headline" }] },
        { role: "assistant", content: "Draft headline" },
      ],
    });
    expect(msgs).toEqual([
      { role: "system", content: "You are a brand strategist." },
      { role: "user", content: "Write a headline" },
      { role: "assistant", content: "Draft headline" },
    ]);

    const converted = openAIToAnthropicResponse({
      id: "mesh-123",
      model: "gemma3:27b",
      x_mesh_lane: "gpu:cmp3",
      x_mesh_cached: false,
      choices: [{ message: { role: "assistant", content: "Fresh marketing copy" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 40, completion_tokens: 12 },
    });
    expect(converted.content[0].text).toBe("Fresh marketing copy");
    expect(converted.fleet).toEqual({
      provider: "fleet-mesh",
      lane: "gpu:cmp3",
      model: "gemma3:27b",
      cached: false,
      paid: false,
    });
  });

  test("blocks all new integration endpoints when unauthenticated", async () => {
    server = await listen(buildFullApp());
    const port = server.address().port;

    for (const [method, endpoint] of [
      ["GET", "/api/integrations/status"],
      ["GET", "/api/image/status"],
      ["GET", "/api/image/templates"],
      ["GET", "/api/image/history"],
      ["POST", "/api/image/generate"],
      ["POST", "/api/image/enhance"],
      ["GET", "/api/image/jobs/job_123"],
      ["GET", "/api/image/file/img_123"],
      ["GET", "/api/search/status"],
      ["GET", "/api/search?q=test"],
      ["GET", "/api/ghl/status"],
      ["POST", "/api/ghl/publish"],
      ["POST", "/api/ghl/schedule"],
    ]) {
      const res = await request(port, method, endpoint, method === "POST" ? {} : null);
      expect(res.status).toBe(401);
    }
  });

  test("routes POST /api/claude through Fleet Mesh with subs:true and paid:false without browser key", async () => {
    process.env.FLEET_MESH_KEY = "mesh-secret-token";
    process.env.FLEET_MESH_URL = "http://127.0.0.1:11441";

    const fetchSpy = jest.fn(async (url, opts) => {
      if (String(url).endsWith("/v1/mesh/status")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ gpu_models: { "gpu:cmp3": ["gemma3:27b"] }, gpu_dead: [], or_keys: 2 }),
        };
      }
      const sent = JSON.parse(opts.body);
      expect(sent.model).toBe("auto");
      expect(sent.subs).toBe(true);
      expect(sent.paid).toBe(false);
      expect(opts.headers.Authorization).toBe("Bearer mesh-secret-token");
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          id: "mesh-abc",
          model: "gemma3:27b",
          x_mesh_lane: "gpu:cmp3",
          x_mesh_cached: false,
          choices: [{ message: { role: "assistant", content: "Fleet reply" } }],
        }),
      };
    });
    global.fetch = fetchSpy;

    server = await listen(buildFullApp());
    const port = server.address().port;
    const login = await request(port, "POST", "/api/login", { password: "test-password" });
    const cookie = login.headers["set-cookie"][0].split(";")[0];

    const st = await request(port, "GET", "/api/claude/status", null, { Cookie: cookie });
    expect(st.status).toBe(200);
    expect(JSON.parse(st.body)).toMatchObject({
      configured: true,
      connected: true,
      provider: "fleet-mesh",
      paid: false,
    });

    const gen = await request(
      port,
      "POST",
      "/api/claude",
      { system: "Be concise.", messages: [{ role: "user", content: "Hi" }], max_tokens: 128, paid: true },
      { Cookie: cookie }
    );
    expect(gen.status).toBe(200);
    const data = JSON.parse(gen.body);
    expect(data.content[0].text).toBe("Fleet reply");
    expect(data.fleet.lane).toBe("gpu:cmp3");
    expect(data.fleet.paid).toBe(false);
  });

  test("compiles canonical fleet prompt template and builds z-image ComfyUI workflow", () => {
    const compiled = compileFleetPrompt({
      subject: "Espresso pour at sunrise",
      templateId: "universal_product_spotlight",
      clientName: "Harbor Cafe",
      industry: "Hospitality",
      brandColors: "warm amber and navy",
      style: "clean editorial",
      aspect: "1:1",
    });
    expect(compiled.templateId).toBe("universal_product_spotlight");
    expect(compiled.compiledPrompt).toContain("Harbor Cafe");
    expect(compiled.compiledPrompt).toContain("Espresso pour at sunrise");
    expect(compiled.width).toBe(768);
    expect(compiled.height).toBe(768);

    const wf = buildZImageWorkflow({
      prompt: compiled.compiledPrompt,
      negative: compiled.negativePrompt,
      width: 768,
      height: 768,
      seed: 42,
      clipType: "qwen_image",
    });
    expect(wf["10"].inputs.unet_name).toBe("z_image_turbo-Q8_0.gguf");
    expect(wf["12"].inputs.clip_name).toBe("zimage_te_merged.safetensors");
    expect(wf["12"].inputs.type).toBe("qwen_image");
    expect(wf["11"].inputs.vae_name).toBe("zimage_vae.safetensors");
  });

  test("normalizes SearXNG and Jina search outputs cleanly", () => {
    const searx = normalizeSearxResults({
      results: [
        { title: "HubSpot Guide", url: "https://www.hubspot.com/guide", content: "Marketing automation guide.", engine: "bing" },
        { title: "Duplicate", url: "https://www.hubspot.com/guide", content: "Dup" },
      ],
    });
    expect(searx).toHaveLength(1);
    expect(searx[0]).toMatchObject({ title: "HubSpot Guide", source: "hubspot.com", engine: "bing" });

    const jina = parseJinaSearchResults(
      "[1] Title: Example Tool\n[1] URL Source: https://example.com/tool\n[1] Description: Great marketing platform."
    );
    expect(jina).toHaveLength(1);
    expect(jina[0]).toMatchObject({ title: "Example Tool", url: "https://example.com/tool", source: "example.com" });
  });

  test("reports GoHighLevel scope limitation honestly without leaking token and validates dry-run payload", async () => {
    process.env.GHL_PRIVATE_INTEGRATION_TOKEN = "pit-secret-test-token-value-1234567890";
    process.env.GHL_LOCATION_ID = "loc123";

    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.includes("/locations/search")) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ locations: [{ id: "loc123" }] }) };
      }
      if (u.endsWith("/locations/loc123")) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ location: { id: "loc123", name: "Demo Location" } }) };
      }
      return {
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ statusCode: 401, message: "The token is not authorized for this scope." }),
      };
    });

    server = await listen(buildFullApp());
    const port = server.address().port;
    const login = await request(port, "POST", "/api/login", { password: "test-password" });
    const cookie = login.headers["set-cookie"][0].split(";")[0];

    const stRes = await request(port, "GET", "/api/ghl/status?refresh=1", null, { Cookie: cookie });
    expect(stRes.status).toBe(200);
    expect(stRes.body).not.toContain("pit-secret-test-token");
    const st = JSON.parse(stRes.body);
    expect(st.status).toBe("scope_limited");
    expect(st.canPublish).toBe(false);
    expect(st.locationName).toBe("Demo Location");
    expect(st.missingScopes).toContain("socialplanner/post.write");

    const built = buildGhlPostPayload({
      summary: "Launch announcement",
      accountIds: ["acc1"],
      mode: "schedule",
      scheduleDate: "2026-12-15T15:00:00.000Z",
    });
    expect(built.valid).toBe(true);
    expect(built.payload.status).toBe("scheduled");

    const dry = await request(
      port,
      "POST",
      "/api/ghl/schedule",
      { summary: "Launch announcement", accountIds: ["acc1"], scheduleDate: "2026-12-15T15:00:00.000Z", dryRun: true },
      { Cookie: cookie }
    );
    expect(dry.status).toBe(200);
    expect(JSON.parse(dry.body).dryRun).toBe(true);

    const liveBlocked = await request(
      port,
      "POST",
      "/api/ghl/publish",
      { summary: "Launch announcement", accountIds: ["acc1"] },
      { Cookie: cookie }
    );
    expect(liveBlocked.status).toBe(403);
  });

  test("prefers GHL_LOCATION_PIT, normalizes results.accounts, resolves userId dynamically, and keeps dry-run local-only", async () => {
    process.env.GHL_PRIVATE_INTEGRATION_TOKEN = "pit-agency-fallback-token-00000000000000";
    process.env.GHL_LOCATION_PIT = "pit-location-subaccount-token-1234567890";
    process.env.GHL_LOCATION_ID = "AHfRBCaLaferISTALWzm";
    process.env.GHL_COMPANY_ID = "ixc0Vh5GdGmy5wbJZwq2";
    delete process.env.GHL_USER_ID;

    let writeAttempted = false;
    global.fetch = jest.fn(async (url, opts) => {
      const u = String(url);
      expect(opts.headers.Authorization).toBe("Bearer pit-location-subaccount-token-1234567890");
      if (u.endsWith("/locations/AHfRBCaLaferISTALWzm")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ location: { id: "AHfRBCaLaferISTALWzm", name: "Straight Line Painting LLC", companyId: "ixc0Vh5GdGmy5wbJZwq2" } }),
        };
      }
      if (u.endsWith("/social-media-posting/AHfRBCaLaferISTALWzm/accounts")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            success: true,
            results: {
              accounts: [
                { id: "acc_google_1", name: "Straight Line Painting LLC", platform: "google", type: "location", active: true, deleted: false, isExpired: false },
                { id: "acc_fb_1", name: "Straight Line Painting Co, LLC", platform: "facebook", type: "page", active: true, deleted: false, isExpired: false },
                { id: "acc_li_1", name: "Straight Line Painting LLC", platform: "linkedin", type: "page", active: true, deleted: false, isExpired: false },
              ],
            },
          }),
        };
      }
      if (u.endsWith("/social-media-posting/AHfRBCaLaferISTALWzm/posts/list")) {
        return { ok: true, status: 201, text: async () => JSON.stringify({ success: true, results: { posts: [] } }) };
      }
      if (u.includes("/users/?locationId=AHfRBCaLaferISTALWzm")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            users: [{ id: "wytuLDbkNeweyJupgf7z", name: "Alpha Dennison", deleted: false }],
          }),
        };
      }
      if (u.endsWith("/social-media-posting/AHfRBCaLaferISTALWzm/posts")) {
        writeAttempted = true;
        return { ok: true, status: 201, text: async () => JSON.stringify({ id: "should-never-happen" }) };
      }
      throw new Error(`Unexpected GHL URL: ${u}`);
    });

    server = await listen(buildFullApp());
    const port = server.address().port;
    const login = await request(port, "POST", "/api/login", { password: "test-password" });
    const cookie = login.headers["set-cookie"][0].split(";")[0];

    const stRes = await request(port, "GET", "/api/ghl/status?refresh=1", null, { Cookie: cookie });
    expect(stRes.status).toBe(200);
    expect(stRes.body).not.toContain("pit-location-subaccount-token");
    expect(stRes.body).not.toContain("pit-agency-fallback-token");
    const st = JSON.parse(stRes.body);
    expect(st.connected).toBe(true);
    expect(st.canPublish).toBe(true);
    expect(st.locationName).toBe("Straight Line Painting LLC");
    expect(st.token.source).toBe("GHL_LOCATION_PIT");
    expect(st.platforms).toEqual(["google", "facebook", "linkedin"]);
    expect(st.userId).toBe("wytuLDbkNeweyJupgf7z");
    expect(st.userIdSource).toBe("dynamic_lookup");

    const accRes = await request(port, "GET", "/api/ghl/accounts", null, { Cookie: cookie });
    expect(accRes.status).toBe(200);
    const accData = JSON.parse(accRes.body);
    expect(accData.platforms).toEqual(["google", "facebook", "linkedin"]);
    expect(accData.accounts).toHaveLength(3);

    // Reject dryrun-* placeholder when real accounts are connected
    const badDry = await request(
      port,
      "POST",
      "/api/ghl/publish",
      { summary: "Test", accountIds: ["dryrun-linkedin"], dryRun: true },
      { Cookie: cookie }
    );
    expect(badDry.status).toBe(400);

    // Valid dry-run publish includes media: [], real accountId, and resolved userId without hitting write endpoint
    const dryPub = await request(
      port,
      "POST",
      "/api/ghl/publish",
      { summary: "Interior painting spring tip", accountIds: ["acc_li_1"], dryRun: true },
      { Cookie: cookie }
    );
    expect(dryPub.status).toBe(200);
    const dryPubData = JSON.parse(dryPub.body);
    expect(dryPubData.dryRun).toBe(true);
    expect(dryPubData.payload).toMatchObject({
      accountIds: ["acc_li_1"],
      summary: "Interior painting spring tip",
      type: "post",
      status: "published",
      media: [],
      userId: "wytuLDbkNeweyJupgf7z",
    });

    // Valid dry-run schedule includes scheduleDate, media: [], real accountId, and resolved userId
    const drySched = await request(
      port,
      "POST",
      "/api/ghl/schedule",
      { summary: "Scheduled post", accountIds: ["acc_fb_1"], scheduleDate: "2026-12-20T15:00:00.000Z", dryRun: true },
      { Cookie: cookie }
    );
    expect(drySched.status).toBe(200);
    const drySchedData = JSON.parse(drySched.body);
    expect(drySchedData.payload).toMatchObject({
      accountIds: ["acc_fb_1"],
      status: "scheduled",
      media: [],
      userId: "wytuLDbkNeweyJupgf7z",
      scheduleDate: "2026-12-20T15:00:00.000Z",
    });
    expect(writeAttempted).toBe(false);
  });

  test("treats Social Planner auth as connected/canPublish when /locations and /users return 401, infers userId from latest post createdBy, and rejects expired accounts", async () => {
    process.env.GHL_PRIVATE_INTEGRATION_TOKEN = "pit-agency-meta-token-000000000000000000000";
    process.env.GHL_LOCATION_PIT = "pit-swa-subaccount-token-000000000000000000";
    process.env.GHL_LOCATION_ID = "u6gEGJJZSrZ8FZKs6E62";
    process.env.GHL_COMPANY_ID = "ixc0Vh5GdGmy5wbJZwq2";
    delete process.env.GHL_USER_ID;
    delete process.env.GHL_LOCATION_NAME;

    let writeAttempted = false;
    global.fetch = jest.fn(async (url, opts) => {
      const u = String(url);
      const auth = opts && opts.headers ? opts.headers.Authorization : "";
      if (u.endsWith("/locations/u6gEGJJZSrZ8FZKs6E62")) {
        if (auth === "Bearer pit-agency-meta-token-000000000000000000000") {
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
              location: { id: "u6gEGJJZSrZ8FZKs6E62", name: "Smart Web Advisors", companyId: "ixc0Vh5GdGmy5wbJZwq2" },
            }),
          };
        }
        return {
          ok: false,
          status: 401,
          text: async () => JSON.stringify({ statusCode: 401, message: "The token is not authorized for this scope." }),
        };
      }
      if (u.endsWith("/social-media-posting/u6gEGJJZSrZ8FZKs6E62/accounts")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            success: true,
            results: {
              accounts: [
                { id: "acc_google_swa", name: "smart web advisors", platform: "google", type: "location", active: true, deleted: false, isExpired: false },
                { id: "acc_fb_bbr", name: "Blind Bean Roasters", platform: "facebook", type: "page", active: true, deleted: false, isExpired: false },
                { id: "acc_fb_swa", name: "Smart Web Advisors", platform: "facebook", type: "page", active: true, deleted: false, isExpired: false },
                { id: "acc_li_swa_exp", name: "Smart Web Advisors", platform: "linkedin", type: "page", active: false, deleted: false, isExpired: true },
                { id: "acc_pin_swa", name: "Smart Web Advisors", platform: "pinterest", type: "profile", active: true, deleted: false, isExpired: false },
              ],
            },
          }),
        };
      }
      if (u.endsWith("/social-media-posting/u6gEGJJZSrZ8FZKs6E62/posts/list")) {
        return {
          ok: true,
          status: 201,
          text: async () => JSON.stringify({
            success: true,
            results: {
              posts: [{ _id: "post_1", createdBy: "tBvN4S0ixNKWOLVN2ZCm", status: "scheduled" }],
            },
          }),
        };
      }
      if (u.includes("/users/?locationId=u6gEGJJZSrZ8FZKs6E62")) {
        return {
          ok: false,
          status: 401,
          text: async () => JSON.stringify({ statusCode: 401, message: "The token is not authorized for this scope." }),
        };
      }
      if (u.endsWith("/social-media-posting/u6gEGJJZSrZ8FZKs6E62/posts")) {
        writeAttempted = true;
        return { ok: true, status: 201, text: async () => JSON.stringify({ id: "must-not-write" }) };
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    server = await listen(buildFullApp());
    const port = server.address().port;
    const login = await request(port, "POST", "/api/login", { password: "test-password" });
    const cookie = login.headers["set-cookie"][0].split(";")[0];

    const stRes = await request(port, "GET", "/api/ghl/status?refresh=1", null, { Cookie: cookie });
    expect(stRes.status).toBe(200);
    expect(stRes.body).not.toContain("pit-swa-subaccount-token");
    expect(stRes.body).not.toContain("pit-agency-meta-token");
    const st = JSON.parse(stRes.body);
    expect(st.connected).toBe(true);
    expect(st.canPublish).toBe(true);
    expect(st.locationName).toBe("Smart Web Advisors");
    expect(st.userId).toBe("tBvN4S0ixNKWOLVN2ZCm");
    expect(st.userIdSource).toBe("latest_post_createdBy");
    expect(st.scopeDetails).toMatchObject({
      social_accounts_read: "authorized",
      social_posts_read: "authorized",
      location_read: "missing_scope",
      users_read: "missing_scope",
    });
    expect(st.platforms).toEqual(["google", "facebook", "pinterest"]);
    expect(st.expiredPlatforms).toEqual(["linkedin"]);

    // Reject expired account selection
    const expDry = await request(
      port,
      "POST",
      "/api/ghl/publish",
      { summary: "Expired test", accountIds: ["acc_li_swa_exp"], dryRun: true },
      { Cookie: cookie }
    );
    expect(expDry.status).toBe(400);
    expect(JSON.parse(expDry.body).error).toMatch(/expired/i);

    // Dry-run succeeds locally with real account + inferred userId
    const okDry = await request(
      port,
      "POST",
      "/api/ghl/publish",
      { summary: "Smart Web Advisors update", accountIds: ["acc_fb_swa"], dryRun: true },
      { Cookie: cookie }
    );
    expect(okDry.status).toBe(200);
    const okData = JSON.parse(okDry.body);
    expect(okData.userIdSource).toBe("latest_post_createdBy");
    expect(okData.payload).toMatchObject({
      accountIds: ["acc_fb_swa"],
      userId: "tBvN4S0ixNKWOLVN2ZCm",
      media: [],
      status: "published",
    });
    expect(writeAttempted).toBe(false);
  });

  function makeTestPng(width = 64, height = 48) {
    function crc32(buf) {
      let c = 0xffffffff;
      for (let i = 0; i < buf.length; i++) {
        c ^= buf[i];
        for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
      }
      return (c ^ 0xffffffff) >>> 0;
    }
    function chunk(type, data) {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const t = Buffer.from(type, "ascii");
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
      return Buffer.concat([len, t, data, crc]);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const raw = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
      raw[y * (width * 3 + 1)] = 0;
      for (let x = 0; x < width; x++) {
        const idx = y * (width * 3 + 1) + 1 + x * 3;
        raw[idx] = (x * 7 + y * 3) & 255;
        raw[idx + 1] = (x * 5 + y * 11) & 255;
        raw[idx + 2] = 140;
      }
    }
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("IDAT", zlib.deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  }

  test("validates uploaded PNG/JPEG/WebP metadata, rejects invalid types/extensions/dimensions, and sanitizes filenames", () => {
    const validPng = makeTestPng(128, 96);
    const pngRes = validateUploadedImage({
      imageDataUrl: `data:image/png;base64,${validPng.toString("base64")}`,
      filename: "../../evil/path/Hero Photo (Final)!.png",
    });
    expect(pngRes.ok).toBe(true);
    expect(pngRes.mimeType).toBe("image/png");
    expect(pngRes.width).toBe(128);
    expect(pngRes.height).toBe(96);
    expect(pngRes.originalFilename).not.toContain("..");
    expect(pngRes.originalFilename).not.toContain("/");
    expect(sanitizeFilename("../../../etc/passwd")).toBe("passwd");

    // Minimal valid JPEG with SOF0 (80x60) padded to >= 64 bytes
    const minimalJpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x3c, 0x00, 0x50, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]),
      Buffer.alloc(60, 0x00),
      Buffer.from([0xff, 0xd9]),
    ]);
    const jpgRes = validateUploadedImage({
      imageDataUrl: `data:image/jpeg;base64,${minimalJpeg.toString("base64")}`,
      filename: "sample.jpg",
    });
    expect(jpgRes.ok).toBe(true);
    expect(jpgRes.mimeType).toBe("image/jpeg");
    expect(jpgRes.width).toBe(80);
    expect(jpgRes.height).toBe(60);

    // Minimal valid WebP VP8X (200x100)
    const webp = Buffer.alloc(80, 0);
    webp.write("RIFF", 0, "ascii");
    webp.writeUInt32LE(72, 4);
    webp.write("WEBP", 8, "ascii");
    webp.write("VP8X", 12, "ascii");
    webp.writeUInt32LE(10, 16);
    webp[24] = 199; // width - 1 = 199 -> 200
    webp[27] = 99;  // height - 1 = 99 -> 100
    const webpRes = validateUploadedImage({
      imageDataUrl: `data:image/webp;base64,${webp.toString("base64")}`,
      filename: "banner.webp",
    });
    expect(webpRes.ok).toBe(true);
    expect(webpRes.mimeType).toBe("image/webp");
    expect(webpRes.width).toBe(200);
    expect(webpRes.height).toBe(100);

    // Reject disallowed MIME (SVG)
    const svgRes = validateUploadedImage({
      imageDataUrl: `data:image/svg+xml;base64,${Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>".repeat(4)).toString("base64")}`,
      filename: "bad.svg",
    });
    expect(svgRes.ok).toBe(false);

    // Reject spoofed PNG header (plain text pretending to be PNG)
    const spoofRes = validateUploadedImage({
      imageDataUrl: `data:image/png;base64,${Buffer.from("not actually a png file at all ".repeat(5)).toString("base64")}`,
      filename: "fake.png",
    });
    expect(spoofRes.ok).toBe(false);

    // Reject mismatched extension (.jpg on PNG bytes)
    const mismatchRes = validateUploadedImage({
      imageDataUrl: `data:image/png;base64,${validPng.toString("base64")}`,
      filename: "wrong.jpg",
    });
    expect(mismatchRes.ok).toBe(false);

    // Reject tiny dimensions (< 16px)
    const tinyPng = makeTestPng(8, 8);
    const tinyRes = validateUploadedImage({
      imageDataUrl: `data:image/png;base64,${tinyPng.toString("base64")}`,
      filename: "tiny.png",
    });
    expect(tinyRes.ok).toBe(false);
  });

  test("builds RealESRGAN upscale and z-image img2img workflows and parses V3 COMBO options", () => {
    expect(extractComboOptions(["COMBO", { options: ["RealESRGAN_x4plus.pth"] }])).toEqual(["RealESRGAN_x4plus.pth"]);
    expect(extractComboOptions([["qwen_image", "lumina2"]])).toEqual(["qwen_image", "lumina2"]);

    const upWf = buildUpscaleWorkflow({
      inputFilename: "src_123.png",
      upscaleModel: "RealESRGAN_x4plus.pth",
      filenamePrefix: "mp_up_test",
    });
    expect(upWf["1"].class_type).toBe("LoadImage");
    expect(upWf["2"].inputs.model_name).toBe("RealESRGAN_x4plus.pth");
    expect(upWf["3"].class_type).toBe("ImageUpscaleWithModel");
    expect(upWf["3"].inputs.image).toEqual(["1", 0]);

    const preScale = computeUpscalePreScale(2048, 1024);
    expect(preScale).toEqual({ width: 1024, height: 512 });
    const preScaledWf = buildUpscaleWorkflow({
      inputFilename: "src_big.png",
      upscaleModel: "RealESRGAN_x4plus.pth",
      preScale,
    });
    expect(preScaledWf["10"].class_type).toBe("ImageScale");
    expect(preScaledWf["3"].inputs.image).toEqual(["10", 0]);

    expect(computeImg2ImgDimensions(320, 240)).toEqual({ width: 768, height: 576 });
    expect(resolveEnhanceDenoise({ strength: "subtle" })).toEqual({ denoise: 0.32, strength: "subtle" });
    expect(resolveEnhanceDenoise({ denoise: 0.99 }).denoise).toBe(0.65);

    const compiled = compileEnhanceRefreshPrompt({
      prompt: "Warm studio key light",
      clientName: "Smart Web Advisors",
      style: "editorial",
    });
    expect(compiled.compiledPrompt).toContain("Warm studio key light");
    expect(compiled.compiledPrompt).toContain("Smart Web Advisors");

    const i2iWf = buildImg2ImgWorkflow({
      inputFilename: "src_123.png",
      prompt: compiled.compiledPrompt,
      negative: compiled.negativePrompt,
      width: 768,
      height: 576,
      seed: 99,
      denoise: 0.42,
      clipType: "qwen_image",
    });
    expect(i2iWf["5"].class_type).toBe("VAEEncode");
    expect(i2iWf["3"].inputs.denoise).toBe(0.42);
    expect(i2iWf["3"].inputs.latent_image).toEqual(["5", 0]);
    expect(i2iWf["10"].inputs.unet_name).toBe("z_image_turbo-Q8_0.gguf");
  });

  test("reports enhancement status truthfully and executes POST /api/image/enhance with failover and history persistence", async () => {
    process.env.ZIMAGE_WORKERS_JSON = JSON.stringify({
      zimage: {
        "worker-fail": "http://127.0.0.1:19901",
        "worker-ok": "http://127.0.0.1:19902",
      },
    });

    const inputPng = makeTestPng(64, 64);
    const outputPng = makeTestPng(256, 256); // > 2KB when uncompressed? Wait: check size!
    // Ensure output PNG is > 2048 bytes (noise pattern prevents high compression)
    const richOutputPng = (() => {
      const w = 128, h = 128;
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
      const raw = Buffer.alloc((w * 3 + 1) * h);
      let s = 123456789;
      for (let y = 0; y < h; y++) {
        raw[y * (w * 3 + 1)] = 0;
        for (let x = 0; x < w * 3; x++) {
          s = (s * 1664525 + 1013904223) >>> 0;
          raw[y * (w * 3 + 1) + 1 + x] = (s >>> 24) & 255;
        }
      }
      function crc32(buf) {
        let c = 0xffffffff;
        for (let i = 0; i < buf.length; i++) { c ^= buf[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
        return (c ^ 0xffffffff) >>> 0;
      }
      function chunk(type, data) {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
        const t = Buffer.from(type, "ascii");
        const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
        return Buffer.concat([len, t, data, crc]);
      }
      return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
    })();
    expect(outputPng.length).toBeGreaterThan(64);
    expect(richOutputPng.length).toBeGreaterThan(2048);

    global.fetch = jest.fn(async (url, opts) => {
      const u = String(url);
      if (u.endsWith("/queue")) {
        return { ok: true, status: 200, json: async () => ({ queue_running: [], queue_pending: [] }) };
      }
      if (u.endsWith("/object_info/CLIPLoader")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            CLIPLoader: { input: { required: { clip_name: [["zimage_te_merged.safetensors"]], type: [["qwen_image", "lumina2"]] } } },
          }),
        };
      }
      if (u.endsWith("/object_info/UpscaleModelLoader")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            UpscaleModelLoader: { input: { required: { model_name: ["COMBO", { options: ["RealESRGAN_x4plus.pth"] }] } } },
          }),
        };
      }
      if (u.endsWith("/object_info/ImageUpscaleWithModel")) {
        return { ok: true, status: 200, json: async () => ({ ImageUpscaleWithModel: { input: { required: {} } } }) };
      }
      if (u.endsWith("/object_info/LoadImage")) {
        return { ok: true, status: 200, json: async () => ({ LoadImage: { input: { required: {} } } }) };
      }
      if (u.endsWith("/object_info/VAEEncode")) {
        return { ok: true, status: 200, json: async () => ({ VAEEncode: { input: { required: {} } } }) };
      }
      if (u.startsWith("http://127.0.0.1:19901/upload/image")) {
        return { ok: false, status: 500, text: async () => "simulated worker failure" };
      }
      if (u.startsWith("http://127.0.0.1:19902/upload/image")) {
        return { ok: true, status: 200, json: async () => ({ name: "uploaded_src.png", subfolder: "", type: "input" }) };
      }
      if (u.startsWith("http://127.0.0.1:19902/prompt")) {
        const sent = JSON.parse(opts.body);
        expect(sent.prompt["2"].inputs.model_name).toBe("RealESRGAN_x4plus.pth");
        return { ok: true, status: 200, json: async () => ({ prompt_id: "prompt-up-1" }) };
      }
      if (u.startsWith("http://127.0.0.1:19902/history/prompt-up-1")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            "prompt-up-1": {
              outputs: { "4": { images: [{ filename: "mp_up_00001_.png", subfolder: "", type: "output" }] } },
              status: { status_str: "success" },
            },
          }),
        };
      }
      if (u.startsWith("http://127.0.0.1:19902/view?")) {
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => richOutputPng.buffer.slice(richOutputPng.byteOffset, richOutputPng.byteOffset + richOutputPng.byteLength),
        };
      }
      return { ok: false, status: 404, text: async () => "not found" };
    });

    server = await listen(buildFullApp());
    const port = server.address().port;
    const login = await request(port, "POST", "/api/login", { password: "test-password" });
    const cookie = login.headers["set-cookie"][0].split(";")[0];

    const statusRes = await request(port, "GET", "/api/image/status?refresh=1", null, { Cookie: cookie });
    expect(statusRes.status).toBe(200);
    const statusJson = JSON.parse(statusRes.body);
    expect(statusJson.enhancement).toMatchObject({
      connected: true,
      status: "connected",
      healthyLaneCount: 2,
      upscaleAvailable: true,
      upscaleModel: "RealESRGAN_x4plus.pth",
      img2imgAvailable: true,
    });

    const enhRes = await request(
      port,
      "POST",
      "/api/image/enhance",
      {
        operation: "upscale",
        imageDataUrl: `data:image/png;base64,${inputPng.toString("base64")}`,
        filename: "hero-shot.png",
        waitMs: 5000,
      },
      { Cookie: cookie }
    );
    expect(enhRes.status).toBe(200);
    expect(enhRes.body).not.toContain(tmpDir);
    expect(enhRes.body).not.toContain("127.0.0.1:19902");
    const enhData = JSON.parse(enhRes.body);
    expect(enhData.status).toBe("completed");
    expect(enhData.image).toMatchObject({
      operation: "upscale",
      lane: "worker-ok",
      model: "RealESRGAN_x4plus.pth",
      sourceWidth: 64,
      sourceHeight: 64,
      width: 128,
      height: 128,
    });
    expect(enhData.image.sourceImageId).toMatch(/^src_/);
    expect(enhData.image.sha256).toHaveLength(64);

    // Persisted in history and downloadable via authenticated file endpoint
    const histRes = await request(port, "GET", "/api/image/history", null, { Cookie: cookie });
    const histJson = JSON.parse(histRes.body);
    expect(histJson.images).toHaveLength(1);
    expect(histJson.images[0].id).toBe(enhData.image.id);

    const fileRes = await request(port, "GET", enhData.image.imageUrl, null, { Cookie: cookie });
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers["content-type"]).toBe("image/png");

    const srcFileRes = await request(port, "GET", enhData.image.sourceImageUrl, null, { Cookie: cookie });
    expect(srcFileRes.status).toBe(200);
    expect(srcFileRes.headers["content-type"]).toBe("image/png");
  });
});
