/**
 * @jest-environment node
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const http = require("node:http");
const {
  emptyQueue,
  enqueueJob,
  leaseJob,
  completeJob,
  writeQueue,
  createQueueAccess,
  mountFleetAi,
} = require("../server/fleetAiQueue");
const fleetDevices = require("../server/fleetDevices");
const mpAdapter = require("../server/mpAdapter");

function tempFile(name) {
  return path.join(os.tmpdir(), `${name}-${Date.now()}-${Math.random()}.json`);
}

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function requestJson(port, route, body, token = "") {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body || {});
    const req = http.request({
      host: "127.0.0.1",
      port,
      method: "POST",
      path: route,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

describe("M5.7 exact Fleet model pairing", () => {
  const saved = {};
  beforeEach(() => {
    ["FLEET_AI_QUEUE_PATH", "FLEET_AI_DEVICE_TOKENS_PATH", "MP_FLEET_REQUIRED_MODEL", "MP_FLEET_INFERENCE_ENABLED", "MP_PLUGIN_PATH"].forEach((key) => {
      saved[key] = process.env[key];
    });
  });
  afterEach(() => {
    Object.keys(saved).forEach((key) => {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    });
  });

  test("exact model jobs lease only to exact model workers and reject substitution", () => {
    const store = emptyQueue();
    const queued = enqueueJob(store, { capability: "structured-output", payload: { prompt: "fictional" }, requiredModel: "qwen2.5:14b-instruct" }, "2026-12-31T18:00:00.000Z").job;
    expect(queued.requiredModel).toBe("qwen2.5:14b-instruct");
    expect(leaseJob(store, { workerId: "small-worker", capabilities: ["structured-output"], models: ["qwen2.5:0.5b"] }, "2026-12-31T18:00:01.000Z")).toBeNull();
    const lease = leaseJob(store, { workerId: "windows-qwen14b", capabilities: ["structured-output"], models: ["qwen2.5:14b-instruct"] }, "2026-12-31T18:00:02.000Z");
    expect(lease.id).toBe(queued.id);
    const wrong = completeJob(store, { jobId: queued.id, leaseToken: lease.leaseToken, workerId: "windows-qwen14b", ok: true, model: "qwen2.5:0.5b", result: { content: [{ type: "text", text: "wrong" }] } }, "2026-12-31T18:00:03.000Z");
    expect(wrong).toMatchObject({ ok: false, status: 422 });
    expect(wrong.error).toMatch(/exact model required/);
  });

  test("one-time pairing yields revocable model-only access and never leases retrieval", async () => {
    const queueFile = tempFile("fleet-pairing-queue");
    const devicesFile = tempFile("fleet-pairing-devices");
    process.env.FLEET_AI_QUEUE_PATH = queueFile;
    process.env.FLEET_AI_DEVICE_TOKENS_PATH = devicesFile;
    delete process.env.FLEET_AI_WORKER_TOKEN;
    writeQueue(emptyQueue(), queueFile);
    const app = express();
    mountFleetAi(app);
    const server = await listen(app);
    const port = server.address().port;
    try {
      const pairingResponse = await requestJson(port, "/api/fleet-ai/pairing-codes", { label: "fictional Windows test" });
      expect(pairingResponse.status).toBe(201);
      const pair = await requestJson(port, "/api/fleet-ai/worker/pair", { code: pairingResponse.body.code, workerId: "windows-test-14b" });
      expect(pair.status).toBe(201);
      expect(pair.body.capabilities).not.toContain("prospect-evidence-retrieval");
      const reuse = await requestJson(port, "/api/fleet-ai/worker/pair", { code: pairingResponse.body.code, workerId: "windows-test-14b" });
      expect(reuse.status).toBe(401);

      const heartbeat = await requestJson(port, "/api/fleet-ai/worker/heartbeat", {
        workerId: "windows-test-14b",
        capabilities: ["structured-output", "prospect-evidence-retrieval"],
        models: ["qwen2.5:14b-instruct"],
        maxConcurrent: 1,
      }, pair.body.token);
      expect(heartbeat.status).toBe(200);
      expect(heartbeat.body.capabilities).toContain("structured-output");
      expect(heartbeat.body.capabilities).not.toContain("prospect-evidence-retrieval");

      createQueueAccess().enqueue({ type: "retrieval", capability: "prospect-evidence-retrieval", payload: { fictional: true } });
      const noRetrieval = await requestJson(port, "/api/fleet-ai/worker/poll", {
        workerId: "windows-test-14b",
        capabilities: ["structured-output", "prospect-evidence-retrieval"],
        models: ["qwen2.5:14b-instruct"],
      }, pair.body.token);
      expect(noRetrieval.status).toBe(200);
      expect(noRetrieval.body.job).toBeNull();

      createQueueAccess().enqueue({ type: "chat", capability: "structured-output", payload: { prompt: "fictional" }, requiredModel: "qwen2.5:14b-instruct" });
      const modelPoll = await requestJson(port, "/api/fleet-ai/worker/poll", {
        workerId: "windows-test-14b",
        capabilities: ["structured-output"],
        models: ["qwen2.5:14b-instruct"],
      }, pair.body.token);
      expect(modelPoll.body.job).toMatchObject({ capability: "structured-output", requiredModel: "qwen2.5:14b-instruct" });

      expect(fleetDevices.revokeDevice(pair.body.device.id)).toBe(true);
      const revoked = await requestJson(port, "/api/fleet-ai/worker/heartbeat", { workerId: "windows-test-14b", capabilities: ["structured-output"], models: ["qwen2.5:14b-instruct"] }, pair.body.token);
      expect(revoked.status).toBe(401);
    } finally {
      server.close();
    }
  });

  test("rejected exact-model output keeps queue attribution in fallback provenance", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mp-plugin-fixture-"));
    ["source-intelligence", "brand-profile", "strategy", "local-services", "quality-review"].forEach((skill) => {
      fs.mkdirSync(path.join(root, "skills", skill), { recursive: true });
      fs.writeFileSync(path.join(root, "skills", skill, "SKILL.md"), `---\nname: ${skill}\n---\nUse only supplied evidence.`);
    });
    fs.writeFileSync(path.join(root, "plugin.json"), JSON.stringify({ name: "marketing-powerhouse", version: "0.9.22" }));
    process.env.MP_PLUGIN_PATH = root;
    process.env.MP_FLEET_INFERENCE_ENABLED = "1";
    process.env.MP_FLEET_REQUIRED_MODEL = "qwen2.5:14b-instruct";
    process.env.FLEET_AI_QUEUE_PATH = tempFile("mp-invalid-provenance-queue");
    const worker = {
      workerId: "larry-windows-qwen14b",
      capabilities: ["structured-output"],
      models: ["qwen2.5:14b-instruct"],
      maxConcurrent: 1,
      lastSeenAt: new Date().toISOString(),
      pairingScope: "model-only",
    };
    const queue = emptyQueue();
    queue.workers.push(worker);
    writeQueue(queue, process.env.FLEET_AI_QUEUE_PATH);
    const access = createQueueAccess();
    const completeNextInvalid = async () => {
      for (let index = 0; index < 80; index += 1) {
        const leased = access.lease(worker).result;
        if (leased) {
          access.complete({
            jobId: leased.id,
            leaseToken: leased.leaseToken,
            workerId: worker.workerId,
            ok: true,
            model: "qwen2.5:14b-instruct",
            result: { content: [{ type: "text", text: "{\"decisionSupport\":{\"bottleneck\":\"The estimate action is buried.\",\"tradeOff\":\"Measure before expanding.\",\"missingEvidence\":\"Without a baseline Larry cannot decide.\",\"walkthroughFocus\":\"Review the baseline decision.\"}}" }], requestedModel: "qwen2.5:14b-instruct", fallbackUsed: false },
          });
          return leased.id;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error("exact model job was not leased");
    };
    const assessmentPromise = mpAdapter.assess({
      organization: { id: "solid", name: "Solid Rock Contracting" },
      assessmentType: "paid",
      fictional: true,
      evidence: [{ id: "ev-solid", fact: "The page explains remodeling services but the estimate action is buried.", extractionStatus: "observed", sourceUrl: "https://solid.example" }],
      consultingBaseline: {
        action: { title: "Make the estimate action prominent", description: "Add a prominent estimate action linked to the existing contact path.", measure: "For 30 days, compare qualified estimate inquiries with the prior 30-day baseline.", hypotheses: [] },
        questions: ["Which inquiries count as qualified?"],
        unknowns: ["Qualified inquiry baseline is missing."],
        priorities: [],
        plan: [],
      },
    });
    const firstJobId = await completeNextInvalid();
    const secondJobId = await completeNextInvalid();
    const result = await assessmentPromise;
    expect(firstJobId).not.toBe(secondJobId);
    expect(result.fallbackUsed).toBe(true);
    expect(result.executedInference).toBe(true);
    expect(result.outputValidated).toBe(false);
    expect(result.provenance).toMatchObject({
      mode: "exact-fleet-worker-model",
      model: "qwen2.5:14b-instruct",
      requiredModel: "qwen2.5:14b-instruct",
      workerId: "larry-windows-qwen14b",
      fallbackUsed: false,
    });
    expect(result.provenance.queueJobId).toBe(secondJobId);
    expect(result.provenance.queueLatencyMs).toEqual(expect.any(Number));
  });

  test("Marketing Powerhouse status distinguishes offline and exact paired 14B workers", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mp-plugin-fixture-"));
    ["source-intelligence", "brand-profile", "strategy", "local-services", "quality-review"].forEach((skill) => {
      fs.mkdirSync(path.join(root, "skills", skill), { recursive: true });
      fs.writeFileSync(path.join(root, "skills", skill, "SKILL.md"), `---\nname: ${skill}\n---\nUse only supplied evidence.`);
    });
    fs.writeFileSync(path.join(root, "plugin.json"), JSON.stringify({ name: "marketing-powerhouse", version: "0.9.22" }));
    process.env.MP_PLUGIN_PATH = root;
    process.env.MP_FLEET_INFERENCE_ENABLED = "1";
    process.env.MP_FLEET_REQUIRED_MODEL = "qwen2.5:14b-instruct";
    process.env.FLEET_AI_QUEUE_PATH = tempFile("mp-model-status-queue");
    writeQueue(emptyQueue(), process.env.FLEET_AI_QUEUE_PATH);

    const offline = mpAdapter.adapterStatus();
    expect(offline.packageVersion).toBe("0.9.22");
    expect(offline.modelInterface.status).toBe("exact-fleet-model-worker-offline");
    expect(offline.modelInterface.inferenceAvailable).toBe(false);

    const queue = emptyQueue();
    queue.workers.push({
      workerId: "larry-windows-qwen14b",
      capabilities: ["text-generation", "structured-output"],
      models: ["qwen2.5:14b-instruct"],
      maxConcurrent: 1,
      lastSeenAt: new Date().toISOString(),
      pairingScope: "model-only",
      privateNetwork: true,
      publicInferencePortExposed: false,
    });
    writeQueue(queue, process.env.FLEET_AI_QUEUE_PATH);
    const online = mpAdapter.adapterStatus();
    expect(online.modelInterface).toMatchObject({
      status: "configured-fleet-model-worker",
      inferenceAvailable: true,
      requiredModel: "qwen2.5:14b-instruct",
      workerId: "larry-windows-qwen14b",
      pairingScope: "model-only",
    });
  });
});
