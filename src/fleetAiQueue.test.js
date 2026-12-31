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
  sanitizeQueue,
  enqueueJob,
  leaseJob,
  completeJob,
  recoverExpiredLeases,
  runDueSchedules,
  configureSchedule,
  writeQueue,
  readQueue,
  mountFleetAi,
} = require("../server/fleetAiQueue");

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
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

describe("fleet AI queue", () => {
  test("deduplicates jobs, persists state and recovers expired leases safely", () => {
    const store = emptyQueue();
    const payload = { messages: [{ role: "user", content: "fictional content brief for example.test" }] };
    const first = enqueueJob(store, { type: "chat", capability: "text-generation", payload }, "2026-02-03T14:00:00.000Z");
    const second = enqueueJob(store, { type: "chat", capability: "text-generation", payload }, "2026-02-03T14:00:10.000Z");
    expect(second.duplicate).toBe(true);
    expect(store.jobs).toHaveLength(1);

    const lease = leaseJob(store, { workerId: "windows-qwen", capabilities: ["text-generation"], models: ["qwen2.5:7b-instruct"], maxConcurrent: 1 }, "2026-02-03T14:01:00.000Z", 1000);
    expect(lease.id).toBe(first.job.id);
    expect(lease.status).toBe("leased");
    expect(recoverExpiredLeases(store, "2026-02-03T14:01:02.000Z")).toBe(1);
    expect(first.job.status).toBe("queued");
    expect(first.job.workerId).toBe("");

    const file = tempFile("fleet-ai-queue");
    writeQueue(store, file);
    store.paused = true;
    writeQueue(store, file);
    const restored = readQueue(file);
    expect(restored.jobs[0].idempotencyKey).toBe(first.job.idempotencyKey);
    expect(restored.jobs[0].paidApi).toBe(false);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);
    const backupDir = path.join(path.dirname(file), "fleet-ai-queue-backups");
    expect(fs.readdirSync(backupDir).some((name) => name.startsWith("fleet-ai-queue-"))).toBe(true);
    fs.unlinkSync(file);
  });

  test("schedules are opt-in, fictional and idempotent per slot", () => {
    const store = emptyQueue();
    configureSchedule(store, {
      id: "fictional-content-check",
      enabled: true,
      intervalMinutes: 60,
      payload: { prompt: "fictional example.test quality check" },
    }, "2026-02-03T13:00:00.000Z");
    const first = runDueSchedules(store, "2026-02-03T14:00:00.000Z");
    const duplicate = runDueSchedules(store, "2026-02-03T14:30:00.000Z");
    expect(first).toHaveLength(1);
    expect(duplicate).toHaveLength(0);
    expect(store.jobs).toHaveLength(1);
    expect(store.jobs[0].fictional).toBe(true);
    expect(store.jobs[0].idempotencyKey).toMatch(/^schedule:fictional-content-check:/);
  });

  test("completion requires the active lease token and failure retries within attempts", () => {
    const store = emptyQueue();
    const queued = enqueueJob(store, { payload: { prompt: "example.test" }, maxAttempts: 2 }, "2026-02-03T14:00:00.000Z").job;
    const lease = leaseJob(store, { workerId: "worker-a", capabilities: ["text-generation"] }, "2026-02-03T14:01:00.000Z");
    const denied = completeJob(store, { jobId: queued.id, leaseToken: "wrong", workerId: "worker-a", ok: true }, "2026-02-03T14:02:00.000Z");
    expect(denied.ok).toBe(false);
    expect(queued.status).toBe("leased");
    const failed = completeJob(store, { jobId: queued.id, leaseToken: lease.leaseToken, workerId: "worker-a", ok: false, error: "local model unavailable" }, "2026-02-03T14:02:00.000Z");
    expect(failed.ok).toBe(true);
    expect(queued.status).toBe("queued");
    expect(queued.error).toBe("local model unavailable");
    expect(store.workers[0]).toMatchObject({ workerId: "worker-a", registeredAt: "2026-02-03T14:01:00.000Z", lastFailureAt: "2026-02-03T14:02:00.000Z", lastFailureReason: "local model unavailable" });
    const retryLease = leaseJob(store, { workerId: "worker-a", capabilities: ["text-generation"] }, "2026-02-03T14:03:00.000Z");
    const completed = completeJob(store, { jobId: queued.id, leaseToken: retryLease.leaseToken, workerId: "worker-a", ok: true, result: { content: [{ type: "text", text: "grounded fictional answer" }] } }, "2026-02-03T14:04:00.000Z");
    expect(completed.ok).toBe(true);
    expect(store.workers[0]).toMatchObject({ lastSuccessAt: "2026-02-03T14:04:00.000Z", lastSuccessJobId: queued.id, lastFailureReason: "" });
  });

  test("rejects workers that declare a public inference port", () => {
    const store = emptyQueue();
    enqueueJob(store, { payload: { prompt: "example.test" } }, "2026-02-03T14:00:00.000Z");
    const lease = leaseJob(store, { workerId: "unsafe-worker", capabilities: ["text-generation"], publicInferencePortExposed: true }, "2026-02-03T14:01:00.000Z");
    expect(lease).toBeNull();
    expect(store.events.some((event) => event.type === "worker-rejected-public-inference-port")).toBe(true);
  });



  test("does not evict active jobs when terminal history reaches capacity", () => {
    const active = { id: "active", idempotencyKey: "active", status: "queued", capability: "text-generation", createdAt: "2026-01-02T00:00:00.000Z" };
    const finished = Array.from({ length: 500 }, (_, index) => ({ id: `done${index}`, idempotencyKey: `done${index}`, status: "succeeded", capability: "text-generation", createdAt: `2026-01-01T00:${String(index % 60).padStart(2, "0")}:00.000Z` }));
    const latestResult = { id: "latest-result", idempotencyKey: "latest-result", status: "succeeded", capability: "text-generation", createdAt: "2026-01-01T01:00:00.000Z", completedAt: "2026-01-02T00:00:00.000Z" };
    const sanitized = sanitizeQueue({ jobs: [active, latestResult, ...finished] });
    expect(sanitized.jobs.some((job) => job.id === "active")).toBe(true);
    expect(sanitized.jobs.some((job) => job.id === "latest-result")).toBe(true);
    expect(sanitized.jobs.filter((job) => ["queued", "leased"].includes(job.status))).toHaveLength(1);
  });

  test("failed submissions create a retry key instead of replaying terminal failure", () => {
    const store = emptyQueue();
    const first = enqueueJob(store, { type: "chat", payload: { a: 1 }, idempotencyKey: "same-request", maxAttempts: 1 }, "2026-01-01T00:00:00.000Z").job;
    const leased = leaseJob(store, { workerId: "w1", capabilities: ["text-generation"] }, "2026-01-01T00:00:01.000Z");
    completeJob(store, { jobId: first.id, leaseToken: leased.leaseToken, workerId: "w1", ok: false, error: "offline" }, "2026-01-01T00:00:02.000Z");
    const again = enqueueJob(store, { type: "chat", payload: { a: 1 }, idempotencyKey: "same-request" }, "2026-01-01T00:00:04.000Z");
    expect(again.duplicate).toBe(false);
    expect(again.job.idempotencyKey).toMatch(/^same-request:retry:/);
    expect(again.job.status).toBe("queued");
    const retryLease = leaseJob(store, { workerId: "w1", capabilities: ["text-generation"] }, "2026-01-01T00:00:05.000Z");
    completeJob(store, { jobId: retryLease.id, leaseToken: retryLease.leaseToken, workerId: "w1", ok: true, result: { content: [{ type: "text", text: "grounded fictional answer" }] } }, "2026-01-01T00:00:06.000Z");
    const replay = enqueueJob(store, { type: "chat", payload: { a: 1 }, idempotencyKey: "same-request" }, "2026-01-01T00:00:07.000Z");
    expect(replay.duplicate).toBe(true);
    expect(replay.job.status).toBe("succeeded");
  });

  test("prospect retrieval can reuse terminal failure instead of hiding it behind endless retries", () => {
    const store = emptyQueue();
    const first = enqueueJob(store, { type: "prospect-source-retrieval", capability: "prospect-evidence-retrieval", payload: { a: 1 }, idempotencyKey: "prospect-terminal", maxAttempts: 1 }, "2026-01-01T00:00:00.000Z").job;
    const leased = leaseJob(store, { workerId: "w1", capabilities: ["prospect-evidence-retrieval"] }, "2026-01-01T00:00:01.000Z");
    completeJob(store, { jobId: first.id, leaseToken: leased.leaseToken, workerId: "w1", ok: false, error: "Cross-origin redirects are not trusted for prospect evidence retrieval." }, "2026-01-01T00:00:02.000Z");
    const again = enqueueJob(store, { type: "prospect-source-retrieval", capability: "prospect-evidence-retrieval", payload: { a: 1 }, idempotencyKey: "prospect-terminal", reuseTerminalFailure: true }, "2026-01-01T00:00:04.000Z");
    expect(again.duplicate).toBe(true);
    expect(again.terminalFailure).toBe(true);
    expect(again.job.id).toBe(first.id);
    expect(again.job.status).toBe("failed");
    expect(store.jobs.filter((job) => job.idempotencyKey.startsWith("prospect-terminal"))).toHaveLength(1);
  });

  test("job-targeted leases do not claim older queued work", () => {
    const store = emptyQueue();
    const older = enqueueJob(store, { type: "chat", payload: { a: 1 }, idempotencyKey: "older" }, "2026-01-01T00:00:00.000Z").job;
    const newer = enqueueJob(store, { type: "chat", payload: { a: 2 }, idempotencyKey: "newer" }, "2026-01-01T00:00:01.000Z").job;
    const leased = leaseJob(store, { workerId: "w1", jobId: newer.id, capabilities: ["text-generation"] }, "2026-01-01T00:00:02.000Z");
    expect(leased.id).toBe(newer.id);
    expect(store.jobs.find((job) => job.id === older.id).status).toBe("queued");
  });

  test("worker results with unsupported claims are flagged for review", () => {
    const store = emptyQueue();
    const job = enqueueJob(store, { type: "chat", payload: { a: 1 }, idempotencyKey: "quality" }, "2026-01-01T00:00:00.000Z").job;
    const leased = leaseJob(store, { workerId: "w1", capabilities: ["text-generation"] }, "2026-01-01T00:00:01.000Z");
    const result = completeJob(store, { jobId: job.id, leaseToken: leased.leaseToken, workerId: "w1", ok: true, result: { content: [{ type: "text", text: "Studies show this will double revenue." }] } }, "2026-01-01T00:00:02.000Z");
    expect(result.job.result.qualityReview.status).toBe("review-required");
    expect(result.job.error).toMatch(/quality review required/);
  });

describe("fleet AI worker endpoints", () => {
  const oldToken = process.env.FLEET_AI_WORKER_TOKEN;
  const oldPath = process.env.FLEET_AI_QUEUE_PATH;
  let server;

  beforeEach(() => {
    process.env.FLEET_AI_WORKER_TOKEN = "test-worker-token";
    process.env.FLEET_AI_QUEUE_PATH = tempFile("fleet-ai-http");
  });

  afterEach(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    server = null;
    if (oldToken === undefined) delete process.env.FLEET_AI_WORKER_TOKEN; else process.env.FLEET_AI_WORKER_TOKEN = oldToken;
    if (oldPath === undefined) delete process.env.FLEET_AI_QUEUE_PATH; else process.env.FLEET_AI_QUEUE_PATH = oldPath;
  });

  test("requires bearer auth, leases once and rejects stale completion tokens", async () => {
    const app = express();
    mountFleetAi(app);
    server = await listen(app);
    const port = server.address().port;
    const denied = await requestJson(port, "/api/fleet-ai/worker/poll", { workerId: "w1", capabilities: ["text-generation"] });
    expect(denied.status).toBe(401);

    const deniedHeartbeat = await requestJson(port, "/api/fleet-ai/worker/heartbeat", { workerId: "w1", capabilities: ["text-generation"] });
    expect(deniedHeartbeat.status).toBe(401);
    const heartbeat = await requestJson(port, "/api/fleet-ai/worker/heartbeat", { workerId: "w1", capabilities: ["text-generation"], models: ["qwen2.5:7b-instruct"], privateNetwork: true }, "test-worker-token");
    expect(heartbeat.status).toBe(200);
    expect(JSON.parse(heartbeat.body)).toMatchObject({ ok: true, workerId: "w1" });

    const enqueued = await requestJson(port, "/api/fleet-ai/jobs", { type: "chat", capability: "text-generation", payload: { prompt: "fictional example.test" } });
    expect(enqueued.status).toBe(201);
    const first = await requestJson(port, "/api/fleet-ai/worker/poll", { workerId: "w1", capabilities: ["text-generation"], privateNetwork: true }, "test-worker-token");
    expect(first.status).toBe(200);
    const job = JSON.parse(first.body).job;
    expect(job.id).toMatch(/^aijob_/);
    const second = await requestJson(port, "/api/fleet-ai/worker/poll", { workerId: "w2", capabilities: ["text-generation"], privateNetwork: true }, "test-worker-token");
    expect(JSON.parse(second.body).job).toBeNull();
    const stale = await requestJson(port, "/api/fleet-ai/worker/complete", { jobId: job.id, leaseToken: "stale", workerId: "w1", ok: true }, "test-worker-token");
    expect(stale.status).toBe(409);
    const complete = await requestJson(port, "/api/fleet-ai/worker/complete", { jobId: job.id, leaseToken: job.leaseToken, workerId: "w1", ok: true, result: { content: [{ text: "done" }] }, route: { provider: "fleet-worker-self-hosted" }, model: "qwen2.5:7b-instruct" }, "test-worker-token");
    expect(complete.status).toBe(200);
    const store = readQueue(process.env.FLEET_AI_QUEUE_PATH);
    expect(store.workers.find((worker) => worker.workerId === "w1")).toMatchObject({ lastSuccessJobId: job.id, models: ["qwen2.5:7b-instruct"] });
    expect(store.events.some((event) => event.type === "worker-registered")).toBe(true);
  });
});
});
