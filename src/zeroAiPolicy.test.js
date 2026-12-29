/**
 * @jest-environment node
 */
const http = require("http");
const os = require("os");
const path = require("path");
const express = require("express");
const { mountClaude } = require("../server/claudeProxy");
const { zeroPaidAiEnabled, routePolicyProof, trustedEndpoint } = require("../server/zeroAiPolicy");

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function post(port, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body || {});
    const req = http.request({ host: "127.0.0.1", port, method: "POST", path: route, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload), ...headers } }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

describe("zero-paid-AI enforcement", () => {
  const originalZero = process.env.MP_ZERO_PAID_AI;
  const originalQueue = process.env.FLEET_AI_QUEUE_PATH;
  const originalMeshKey = process.env.FLEET_MESH_KEY;
  const originalAnthropic = process.env.ANTHROPIC_API_KEY;
  let server;

  beforeEach(() => {
    process.env.MP_ZERO_PAID_AI = "1";
    process.env.FLEET_AI_QUEUE_PATH = path.join(os.tmpdir(), `zero-ai-${Date.now()}-${Math.random()}.json`);
    delete process.env.FLEET_MESH_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    server = null;
    if (originalZero === undefined) delete process.env.MP_ZERO_PAID_AI; else process.env.MP_ZERO_PAID_AI = originalZero;
    if (originalQueue === undefined) delete process.env.FLEET_AI_QUEUE_PATH; else process.env.FLEET_AI_QUEUE_PATH = originalQueue;
    if (originalMeshKey === undefined) delete process.env.FLEET_MESH_KEY; else process.env.FLEET_MESH_KEY = originalMeshKey;
    if (originalAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = originalAnthropic;
    delete global.fetch;
    jest.restoreAllMocks();
  });

  test("blocks browser API key overrides without any upstream call", async () => {
    process.env.ANTHROPIC_API_KEY = "server-key-must-not-be-used";
    global.fetch = jest.fn();
    const app = express();
    mountClaude(app);
    server = await listen(app);
    const res = await post(server.address().port, "/api/claude", { messages: [{ role: "user", content: "fictional example.test" }] }, { "x-api-key": "browser-key" });
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body)).toMatchObject({ zeroPaidAi: true, browserKeyOverridesBlocked: true });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("queues safely when no verified self-hosted route exists and never falls back to Anthropic", async () => {
    process.env.ANTHROPIC_API_KEY = "server-key-must-not-be-used";
    global.fetch = jest.fn();
    const app = express();
    mountClaude(app);
    server = await listen(app);
    const res = await post(server.address().port, "/api/claude", { messages: [{ role: "user", content: "fictional example.test" }] });
    const body = JSON.parse(res.body);
    expect(res.status).toBe(503);
    expect(body.status).toBe("self-hosted-ai-unavailable");
    expect(body.queuedJobId).toMatch(/^aijob_/);
    expect(body.zeroPaidAi).toBe(true);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(global.fetch.mock.calls.filter(([url]) => String(url).includes("anthropic.com"))).toHaveLength(0);
  });

  test("rejects an unverified mesh even when it advertises free OpenRouter lanes", async () => {
    process.env.FLEET_MESH_KEY = "mesh-key";
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({ gpu_models: {}, or_keys: 3 }) });
    const app = express();
    mountClaude(app);
    server = await listen(app);
    const res = await post(server.address().port, "/api/claude", { messages: [{ role: "user", content: "fictional example.test" }] });
    expect(res.status).toBe(503);
    expect(JSON.parse(res.body).reason).toMatch(/not verified local-only/);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(String(global.fetch.mock.calls[0][0])).toContain("/v1/mesh/status");
    expect(global.fetch.mock.calls.filter(([url]) => String(url).includes("/chat/completions"))).toHaveLength(0);
  });


  test("requires consistent self-hosted proof and validates IP-like hosts", () => {
    expect(routePolicyProof({ zeroPaidAi: true, localOnly: false }).ok).toBe(false);
    expect(routePolicyProof({ zeroPaidAi: true }).ok).toBe(false);
    expect(routePolicyProof({ localOnly: true, zeroPaidAi: true }).ok).toBe(true);
    expect(routePolicyProof({ localOnly: true, upstreamPolicy: "external" }).ok).toBe(false);
    expect(routePolicyProof({ routePolicy: "local-only", upstreamPolicy: "cloud" }).ok).toBe(false);
    expect(routePolicyProof({ routePolicy: "local-only", upstreamPolicy: "self-hosted-only" }).ok).toBe(true);
    expect(routePolicyProof({ route_policy: "local_only", upstream_policy: "fleet_local_only" }).ok).toBe(true);
    expect(routePolicyProof({ routePolicy: "hybrid", localOnly: true }).ok).toBe(false);
    expect(trustedEndpoint("https://fdata.example").ok).toBe(false);
    expect(trustedEndpoint("http://192.168.1.20:11434").ok).toBe(true);
    expect(trustedEndpoint("http://[fd00::20]:11434").ok).toBe(true);
  });


  test("does not silently use generated content that fails the quality gate", async () => {
    process.env.FLEET_MESH_KEY = "mesh-key";
    global.fetch = jest.fn((url) => {
      if (String(url).includes("/v1/mesh/status")) return Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify({ local_only: true, gpu_models: { qwen: {} }, gpu_dead: [] }) });
      return Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify({ model: "qwen2.5:7b-instruct", choices: [{ message: { content: "Studies show this will double revenue." } }] }) });
    });
    const app = express();
    mountClaude(app);
    server = await listen(app);
    const res = await post(server.address().port, "/api/claude", { max_tokens: 300, messages: [{ role: "user", content: "quality-gate fictional example" }] });
    expect(res.status).toBe(422);
    const body = JSON.parse(res.body);
    expect(body.error).toMatch(/operator review/i);
    expect(body.qualityReview.status).toBe("review-required");
    const replay = await post(server.address().port, "/api/claude", { max_tokens: 300, messages: [{ role: "user", content: "quality-gate fictional example" }] });
    expect(replay.status).toBe(422);
    expect(JSON.parse(replay.body).content).toBeUndefined();
  });

  test("rejects redirected mesh status and cloud-backed advertised models", async () => {
    process.env.FLEET_MESH_KEY = "mesh-key";
    global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 302, text: async () => "" }));
    let app = express();
    mountClaude(app);
    server = await listen(app);
    let res = await post(server.address().port, "/api/claude", { messages: [{ role: "user", content: "fictional example.test" }] });
    expect(res.status).toBe(503);
    expect(JSON.parse(res.body).reason).toMatch(/redirect/i);
    server.close();

    global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify({ local_only: true, gpu_models: { gpu1: { models: ["qwen-cloud"] } }, gpu_dead: [] }) }));
    app = express();
    mountClaude(app);
    server = await listen(app);
    res = await post(server.address().port, "/api/claude", { messages: [{ role: "user", content: "fictional example.test" }] });
    expect(res.status).toBe(503);
    expect(JSON.parse(res.body).reason).toMatch(/cloud-backed/i);
    expect(global.fetch.mock.calls.filter(([url]) => String(url).includes("/chat/completions"))).toHaveLength(0);
  });

  test("uses a mesh only after machine-readable local-only proof and marks the result", async () => {
    process.env.FLEET_MESH_KEY = "mesh-key";
    global.fetch = jest.fn((url) => {
      if (String(url).includes("/v1/mesh/status")) {
        return Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify({ local_only: true, gpu_models: { qwen: {} }, gpu_dead: [] }) });
      }
      return Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify({ model: "qwen2.5:7b-instruct", choices: [{ message: { content: "fictional draft" } }] }) });
    });
    const app = express();
    mountClaude(app);
    server = await listen(app);
    const res = await post(server.address().port, "/api/claude", { max_tokens: 300, messages: [{ role: "user", content: "fictional example.test" }] });
    const body = JSON.parse(res.body);
    expect(res.status).toBe(200);
    expect(body.content[0].text).toBe("fictional draft");
    expect(body.fleet).toMatchObject({ provider: "fleet-self-hosted", zeroPaidAi: true, paid: false, externalInference: false });
    const generation = global.fetch.mock.calls.find(([url]) => String(url).includes("/chat/completions"));
    expect(JSON.parse(generation[1].body)).toMatchObject({ subs: false, paid: false, local_only: true, allow_external: false, zero_paid_ai: true });

    const replay = await post(server.address().port, "/api/claude", { max_tokens: 300, messages: [{ role: "user", content: "fictional example.test" }] });
    expect(replay.status).toBe(200);
    expect(JSON.parse(replay.body).fleet.idempotentReplay).toBe(true);
    expect(global.fetch.mock.calls.filter(([url]) => String(url).includes("/chat/completions"))).toHaveLength(1);
  });
});


describe("zero-paid policy lock", () => {
  const oldZero = process.env.MP_ZERO_PAID_AI;
  const oldPilot = process.env.MP_PRIVATE_PILOT;
  afterEach(() => {
    if (oldZero === undefined) delete process.env.MP_ZERO_PAID_AI; else process.env.MP_ZERO_PAID_AI = oldZero;
    if (oldPilot === undefined) delete process.env.MP_PRIVATE_PILOT; else process.env.MP_PRIVATE_PILOT = oldPilot;
  });
  test("private pilot lock wins over an attempted zero-mode opt-out", () => {
    process.env.MP_PRIVATE_PILOT = "1";
    process.env.MP_ZERO_PAID_AI = "0";
    expect(zeroPaidAiEnabled()).toBe(true);
  });
});
