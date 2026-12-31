const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { reviewAiOutput } = require("./aiOutputQuality");
const fleetDevices = require("./fleetDevices");
const express = require("express");

const QUEUE_VERSION = 1;
const ACTIVE_STATUSES = new Set(["queued", "leased"]);

function nowIso() {
  return new Date().toISOString();
}

function compact(value) {
  return String(value || "").trim();
}

function intInRange(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(number)));
}

function queuePath() {
  return process.env.FLEET_AI_QUEUE_PATH || path.join(__dirname, "..", "data", "fleet-ai-queue.json");
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

function stableStringify(value) {
  return JSON.stringify(stableValue(value));
}

function idempotencyKeyFor(type, capability, payload) {
  return crypto.createHash("sha256").update(stableStringify({ type, capability, payload })).digest("hex").slice(0, 32);
}

function emptyQueue() {
  return {
    version: QUEUE_VERSION,
    updatedAt: nowIso(),
    paused: false,
    caps: { globalConcurrency: 4, perWorkerConcurrency: 2, dailyJobs: 100 },
    jobs: [],
    workers: [],
    schedules: [],
    events: [],
  };
}

function sanitizeJob(input) {
  const src = input && typeof input === "object" ? input : {};
  return {
    id: compact(src.id),
    idempotencyKey: compact(src.idempotencyKey),
    type: compact(src.type) || "chat",
    capability: compact(src.capability) || "text-generation",
    payload: src.payload && typeof src.payload === "object" ? src.payload : {},
    status: ["queued", "leased", "succeeded", "failed", "cancelled"].includes(src.status) ? src.status : "queued",
    priority: intInRange(src.priority, 50, 1, 100),
    attempts: Math.max(0, intInRange(src.attempts, 0, 0, 20)),
    maxAttempts: Math.max(1, intInRange(src.maxAttempts, 2, 1, 8)),
    leaseToken: compact(src.leaseToken),
    leaseExpiresAt: compact(src.leaseExpiresAt),
    workerId: compact(src.workerId),
    retryAt: compact(src.retryAt),
    createdAt: compact(src.createdAt) || nowIso(),
    updatedAt: compact(src.updatedAt) || nowIso(),
    completedAt: compact(src.completedAt),
    error: compact(src.error),
    result: src.result && typeof src.result === "object" ? src.result : null,
    route: src.route && typeof src.route === "object" ? src.route : null,
    model: compact(src.model),
    requiredModel: compact(src.requiredModel),
    scheduleId: compact(src.scheduleId),
    fictional: src.fictional !== false,
    externalProvider: false,
    paidApi: false,
  };
}

function sanitizeQueue(input) {
  const base = emptyQueue();
  const src = input && typeof input === "object" ? input : {};
  const caps = src.caps && typeof src.caps === "object" ? src.caps : {};
  return {
    version: QUEUE_VERSION,
    updatedAt: compact(src.updatedAt) || base.updatedAt,
    paused: Boolean(src.paused),
    caps: {
      globalConcurrency: intInRange(caps.globalConcurrency, base.caps.globalConcurrency, 1, 16),
      perWorkerConcurrency: intInRange(caps.perWorkerConcurrency, base.caps.perWorkerConcurrency, 1, 8),
      dailyJobs: intInRange(caps.dailyJobs, base.caps.dailyJobs, 1, 1000),
    },
    jobs: (() => {
      const jobs = (Array.isArray(src.jobs) ? src.jobs : []).map(sanitizeJob).filter((job) => job.id && job.idempotencyKey);
      const active = jobs.filter((job) => ACTIVE_STATUSES.has(job.status));
      const finished = jobs
        .filter((job) => !ACTIVE_STATUSES.has(job.status))
        .sort((a, b) => (Date.parse(b.completedAt || b.createdAt || b.updatedAt || "") || 0) - (Date.parse(a.completedAt || a.createdAt || a.updatedAt || "") || 0))
        .slice(0, 500);
      return [...active, ...finished];
    })(),
    workers: (Array.isArray(src.workers) ? src.workers : []).filter((worker) => worker && typeof worker === "object").map((worker) => ({
      workerId: compact(worker.workerId),
      capabilities: Array.isArray(worker.capabilities) ? worker.capabilities.map(compact).filter(Boolean).slice(0, 30) : [],
      models: Array.isArray(worker.models) ? worker.models.map(compact).filter(Boolean).slice(0, 30) : [],
      maxConcurrent: intInRange(worker.maxConcurrent, 1, 1, 8),
      registeredAt: compact(worker.registeredAt),
      lastSeenAt: compact(worker.lastSeenAt),
      lastSuccessAt: compact(worker.lastSuccessAt),
      lastSuccessJobId: compact(worker.lastSuccessJobId),
      lastFailureAt: compact(worker.lastFailureAt),
      lastFailureReason: compact(worker.lastFailureReason),
      routePolicy: compact(worker.routePolicy) || "declared-self-hosted",
      modelInterface: compact(worker.modelInterface),
      timeoutMs: intInRange(worker.timeoutMs, 120000, 1000, 180000),
      retryLimit: intInRange(worker.retryLimit, 2, 0, 5),
      modelError: compact(worker.modelError),
      pairingScope: compact(worker.pairingScope),
      deviceId: compact(worker.deviceId),
      privateNetwork: worker.privateNetwork !== false,
      publicInferencePortExposed: Boolean(worker.publicInferencePortExposed),
    })).filter((worker) => worker.workerId).slice(0, 100),
    schedules: (Array.isArray(src.schedules) ? src.schedules : []).filter((schedule) => schedule && typeof schedule === "object").map((schedule) => ({
      id: compact(schedule.id),
      enabled: Boolean(schedule.id) && Boolean(schedule.enabled),
      intervalMinutes: intInRange(schedule.intervalMinutes, 1440, 60, 10080),
      capability: compact(schedule.capability) || "text-generation",
      type: compact(schedule.type) || "chat",
      payload: schedule.payload && typeof schedule.payload === "object" ? schedule.payload : {},
      lastRunAt: compact(schedule.lastRunAt),
      fictional: schedule.fictional !== false,
      updatedAt: compact(schedule.updatedAt) || nowIso(),
    })).filter((schedule) => schedule.id).slice(0, 50),
    events: (Array.isArray(src.events) ? src.events : []).filter((event) => event && typeof event === "object").slice(-300),
  };
}

function readQueue(file = queuePath()) {
  try {
    return sanitizeQueue(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return emptyQueue();
  }
}

function writeQueue(store, file = queuePath()) {
  const clean = sanitizeQueue({ ...store, updatedAt: nowIso() });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    const previous = fs.readFileSync(file, "utf8");
    if (previous.length > 10) {
      fs.writeFileSync(`${file}.bak`, previous, "utf8");
      const backupDir = path.join(path.dirname(file), "fleet-ai-queue-backups");
      fs.mkdirSync(backupDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      fs.writeFileSync(path.join(backupDir, `fleet-ai-queue-${stamp}.json`), previous, "utf8");
      const backups = fs.readdirSync(backupDir).filter((name) => name.startsWith("fleet-ai-queue-") && name.endsWith(".json")).sort();
      backups.slice(0, Math.max(0, backups.length - 20)).forEach((name) => {
        try { fs.unlinkSync(path.join(backupDir, name)); } catch { /* best-effort rotation */ }
      });
    }
  } catch { /* first write has no backup */ }
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2));
  fs.renameSync(tmp, file);
  return clean;
}

function audit(store, type, details = {}, now = new Date().toISOString()) {
  store.events.push({ id: `evt_${crypto.randomBytes(6).toString("hex")}`, type, at: now, ...details });
  store.events = store.events.slice(-300);
}

function dayKey(now) {
  return new Date(now).toISOString().slice(0, 10);
}

function jobsToday(store, now) {
  const day = dayKey(now);
  return store.jobs.filter((job) => String(job.createdAt || "").slice(0, 10) === day).length;
}

function enqueueJob(store, input = {}, now = new Date().toISOString()) {
  const type = compact(input.type) || "chat";
  const capability = compact(input.capability) || "text-generation";
  const payload = input.payload && typeof input.payload === "object" ? input.payload : {};
  const idempotencyKey = compact(input.idempotencyKey) || idempotencyKeyFor(type, capability, payload);
  const matching = store.jobs.filter((job) => job.idempotencyKey === idempotencyKey || job.idempotencyKey.startsWith(`${idempotencyKey}:retry:`));
  const existing = matching.find((job) => ACTIVE_STATUSES.has(job.status)) || matching.find((job) => job.status === "succeeded");
  if (existing) return { job: existing, duplicate: true };
  if (input.reuseTerminalFailure === true) {
    const terminal = matching.find((job) => ["failed", "cancelled"].includes(job.status));
    if (terminal) return { job: terminal, duplicate: true, terminalFailure: true };
  }
  let effectiveKey = idempotencyKey;
  if (matching.some((job) => ["failed", "cancelled"].includes(job.status))) {
    effectiveKey = `${idempotencyKey}:retry:${matching.length + 1}`;
  }
  if (jobsToday(store, now) >= store.caps.dailyJobs) {
    const error = new Error("Fleet AI daily job cap reached.");
    error.code = "daily-cap";
    throw error;
  }
  const job = sanitizeJob({
    id: `aijob_${crypto.randomBytes(8).toString("hex")}`,
    idempotencyKey: effectiveKey,
    type,
    capability,
    payload,
    priority: input.priority,
    maxAttempts: input.maxAttempts,
    createdAt: now,
    updatedAt: now,
    scheduleId: input.scheduleId,
    fictional: input.fictional !== false,
    requiredModel: compact(input.requiredModel || payload.requiredModel),
  });
  store.jobs.unshift(job);
  audit(store, "job-enqueued", { jobId: job.id, idempotencyKey: effectiveKey, capability }, now);
  return { job, duplicate: false };
}

function workerCapabilities(worker) {
  return new Set((Array.isArray(worker.capabilities) ? worker.capabilities : []).map(compact).filter(Boolean));
}

function workerRegistration(workerInput = {}, now = new Date().toISOString(), existingWorker = null) {
  return {
    workerId: compact(workerInput.workerId),
    capabilities: Array.isArray(workerInput.capabilities) ? workerInput.capabilities.map(compact).filter(Boolean) : (existingWorker?.capabilities || []),
    models: Array.isArray(workerInput.models) ? workerInput.models.map(compact).filter(Boolean) : (existingWorker?.models || []),
    maxConcurrent: intInRange(workerInput.maxConcurrent, 1, 1, 8),
    registeredAt: existingWorker?.registeredAt || compact(workerInput.registeredAt) || now,
    lastSeenAt: now,
    lastSuccessAt: existingWorker?.lastSuccessAt || compact(workerInput.lastSuccessAt),
    lastSuccessJobId: existingWorker?.lastSuccessJobId || compact(workerInput.lastSuccessJobId),
    lastFailureAt: existingWorker?.lastFailureAt || compact(workerInput.lastFailureAt),
    lastFailureReason: existingWorker?.lastFailureReason || compact(workerInput.lastFailureReason),
    routePolicy: compact(workerInput.routePolicy) || "declared-self-hosted",
    modelInterface: compact(workerInput.modelInterface),
    timeoutMs: intInRange(workerInput.timeoutMs, 120000, 1000, 180000),
    retryLimit: intInRange(workerInput.retryLimit, 2, 0, 5),
    modelError: compact(workerInput.modelError),
    pairingScope: compact(workerInput.pairingScope),
    deviceId: compact(workerInput.deviceId),
    privateNetwork: workerInput.privateNetwork !== false,
    publicInferencePortExposed: Boolean(workerInput.publicInferencePortExposed),
  };
}

function upsertWorkerHeartbeat(store, workerInput = {}, now = new Date().toISOString()) {
  const workerId = compact(workerInput.workerId);
  if (!workerId) return null;
  const existingWorker = store.workers.find((item) => item.workerId === workerId);
  const worker = workerRegistration(workerInput, now, existingWorker);
  if (!existingWorker) {
    store.workers.unshift(worker);
    audit(store, "worker-registered", { workerId, capabilities: worker.capabilities }, now);
  } else {
    Object.assign(existingWorker, worker);
  }
  return worker;
}

function leaseJob(store, workerInput = {}, now = new Date().toISOString(), leaseMs = 120000) {
  recoverExpiredLeases(store, now);
  if (store.paused) return null;
  const workerId = compact(workerInput.workerId);
  if (!workerId) return null;
  const worker = upsertWorkerHeartbeat(store, workerInput, now);
  if (!worker) return null;
  if (worker.publicInferencePortExposed) {
    audit(store, "worker-rejected-public-inference-port", { workerId }, now);
    return null;
  }
  const activeForWorker = store.jobs.filter((job) => job.status === "leased" && job.workerId === workerId).length;
  const activeGlobal = store.jobs.filter((job) => job.status === "leased").length;
  if (activeForWorker >= Math.min(worker.maxConcurrent, store.caps.perWorkerConcurrency) || activeGlobal >= store.caps.globalConcurrency) return null;
  const capabilities = workerCapabilities(worker);
  const nowMs = Date.parse(now);
  const requestedJobId = compact(workerInput.jobId);
  const job = store.jobs
    .filter((item) => item.status === "queued" && (!requestedJobId || item.id === requestedJobId) && capabilities.has(item.capability) && (!item.requiredModel || (Array.isArray(worker.models) && worker.models.includes(item.requiredModel))) && (!item.retryAt || Date.parse(item.retryAt) <= nowMs))
    .sort((a, b) => b.priority - a.priority || Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
  if (!job) return null;
  job.status = "leased";
  job.workerId = workerId;
  job.leaseToken = crypto.randomBytes(16).toString("hex");
  job.leaseExpiresAt = new Date(nowMs + leaseMs).toISOString();
  job.attempts += 1;
  job.updatedAt = now;
  audit(store, "job-leased", { jobId: job.id, workerId, attempt: job.attempts }, now);
  return job;
}

function recordWorkerOutcome(store, workerId, outcome, now) {
  const worker = store.workers.find((item) => item.workerId === compact(workerId));
  if (!worker) return;
  worker.lastSeenAt = now;
  if (outcome.ok) {
    worker.lastSuccessAt = now;
    worker.lastSuccessJobId = compact(outcome.jobId);
    worker.lastFailureReason = "";
  } else {
    worker.lastFailureAt = now;
    worker.lastFailureReason = compact(outcome.error, 240);
  }
}

function completeJob(store, completion = {}, now = new Date().toISOString()) {
  const job = store.jobs.find((item) => item.id === compact(completion.jobId));
  if (!job) return { ok: false, status: 404, error: "Fleet AI job not found." };
  if (!job.leaseToken || job.leaseToken !== compact(completion.leaseToken) || job.workerId !== compact(completion.workerId)) {
    audit(store, "job-completion-rejected", { jobId: job.id, workerId: compact(completion.workerId) }, now);
    return { ok: false, status: 409, error: "Fleet AI job lease is no longer valid." };
  }
  if (job.requiredModel && compact(completion.model) !== job.requiredModel) {
    audit(store, "job-completion-rejected", { jobId: job.id, workerId: compact(completion.workerId) }, now);
    return { ok: false, status: 422, error: `exact model required: ${job.requiredModel}` };
  }
  if (job.requiredModel && completion.result && completion.result.fallbackUsed === true) {
    audit(store, "job-completion-rejected", { jobId: job.id, workerId: compact(completion.workerId) }, now);
    return { ok: false, status: 422, error: `fallback substitution is not allowed for exact model ${job.requiredModel}` };
  }
  job.leaseToken = "";
  job.leaseExpiresAt = "";
  job.updatedAt = now;
  if (completion.ok !== false) {
    job.status = "succeeded";
    job.completedAt = now;
    job.result = completion.result && typeof completion.result === "object" ? completion.result : {};
    const qualityReview = job.capability === "prospect-evidence-retrieval"
      ? { status: "not-applicable-deterministic-retrieval", findings: [], checkedAt: now, gate: "deterministic-no-ai-output" }
      : reviewAiOutput(job.result, job.capability);
    job.result = { ...job.result, qualityReview };
    job.route = completion.route && typeof completion.route === "object" ? completion.route : null;
    job.model = compact(completion.model);
    job.error = qualityReview.status === "passed" || qualityReview.status === "not-applicable-deterministic-retrieval" ? "" : `quality review required: ${qualityReview.findings.join("; ")}`;
    audit(store, "job-succeeded", { jobId: job.id, workerId: job.workerId, model: job.model, quality: qualityReview.status }, now);
  } else {
    const error = compact(completion.error) || "worker failed";
    if (job.attempts >= job.maxAttempts) {
      job.status = "failed";
      job.completedAt = now;
      job.error = error;
      audit(store, "job-failed", { jobId: job.id, workerId: job.workerId, error }, now);
    } else {
      job.status = "queued";
      job.retryAt = new Date(Date.parse(now) + Math.min(30000, 1000 * (2 ** job.attempts))).toISOString();
      job.error = error;
      audit(store, "job-retry-scheduled", { jobId: job.id, workerId: job.workerId, error }, now);
    }
    job.workerId = "";
  }
  recordWorkerOutcome(store, completion.workerId, { ok: completion.ok !== false, jobId: job.id, error: compact(completion.error) || job.error }, now);
  return { ok: true, job };
}

function recoverExpiredLeases(store, now = new Date().toISOString()) {
  const nowMs = Date.parse(now);
  let recovered = 0;
  store.jobs.forEach((job) => {
    if (job.status !== "leased" || !job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) > nowMs) return;
    if (job.attempts >= job.maxAttempts) {
      job.status = "failed";
      job.completedAt = now;
      job.error = "worker lease expired after final attempt";
    } else {
      job.status = "queued";
      job.error = "worker lease expired";
    }
    job.leaseToken = "";
    job.leaseExpiresAt = "";
    job.workerId = "";
    job.updatedAt = now;
    recovered += 1;
    audit(store, "job-lease-recovered", { jobId: job.id }, now);
  });
  return recovered;
}

function scheduleSlot(schedule, now) {
  const intervalMs = Math.max(60, Number(schedule.intervalMinutes) || 1440) * 60000;
  return Math.floor(Date.parse(now) / intervalMs);
}

function runDueSchedules(store, now = new Date().toISOString()) {
  const created = [];
  store.schedules.forEach((schedule) => {
    if (!schedule.enabled) return;
    const slot = scheduleSlot(schedule, now);
    const lastSlot = schedule.lastRunAt ? scheduleSlot(schedule, schedule.lastRunAt) : null;
    if (lastSlot === slot) return;
    const key = `schedule:${schedule.id}:${slot}`;
    const result = enqueueJob(store, {
      type: schedule.type,
      capability: schedule.capability,
      payload: schedule.payload,
      idempotencyKey: key,
      scheduleId: schedule.id,
      fictional: true,
    }, now);
    if (!result.duplicate) created.push(result.job);
    schedule.lastRunAt = now;
    schedule.updatedAt = now;
  });
  return created;
}

function configureSchedule(store, input = {}, now = new Date().toISOString()) {
  const id = compact(input.id);
  if (!id) throw new Error("Schedule id is required.");
  let schedule = store.schedules.find((item) => item.id === id);
  if (!schedule) {
    schedule = { id, enabled: false, intervalMinutes: 1440, capability: "text-generation", type: "chat", payload: {}, lastRunAt: "", fictional: true, updatedAt: now };
    store.schedules.push(schedule);
  }
  if (input.enabled !== undefined) schedule.enabled = Boolean(input.enabled);
  if (input.intervalMinutes !== undefined) schedule.intervalMinutes = intInRange(input.intervalMinutes, schedule.intervalMinutes, 60, 10080);
  if (input.capability !== undefined) schedule.capability = compact(input.capability) || schedule.capability;
  if (input.type !== undefined) schedule.type = compact(input.type) || schedule.type;
  if (input.payload && typeof input.payload === "object") schedule.payload = input.payload;
  schedule.fictional = true;
  schedule.updatedAt = now;
  audit(store, "schedule-configured", { scheduleId: id, enabled: schedule.enabled }, now);
  return schedule;
}

function publicQueueStatus(store, policy = {}) {
  recoverExpiredLeases(store);
  return {
    enabled: true,
    paused: store.paused,
    caps: store.caps,
    counts: {
      queued: store.jobs.filter((job) => job.status === "queued").length,
      leased: store.jobs.filter((job) => job.status === "leased").length,
      succeeded: store.jobs.filter((job) => job.status === "succeeded").length,
      failed: store.jobs.filter((job) => job.status === "failed").length,
    },
    workers: store.workers.map((worker) => {
      const seenMs = Date.parse(worker.lastSeenAt || "");
      const heartbeatAgeSeconds = Number.isFinite(seenMs) ? Math.max(0, Math.round((Date.now() - seenMs) / 1000)) : null;
      return {
        ...worker,
        heartbeatAgeSeconds,
        heartbeatStatus: heartbeatAgeSeconds == null ? "missing" : heartbeatAgeSeconds <= 300 ? "fresh" : heartbeatAgeSeconds <= 1800 ? "stale" : "offline",
        activeJobs: store.jobs.filter((job) => job.status === "leased" && job.workerId === worker.workerId).length,
      };
    }),
    schedules: store.schedules.map((schedule) => ({ ...schedule, payload: undefined })),
    recentJobs: store.jobs.slice(0, 20).map((job) => ({ id: job.id, type: job.type, capability: job.capability, status: job.status, attempts: job.attempts, createdAt: job.createdAt, completedAt: job.completedAt, model: job.model, fictional: job.fictional, error: job.error })),
    events: store.events.slice(-30),
    policy,
    updatedAt: store.updatedAt,
  };
}

function workerToken() {
  return compact(process.env.FLEET_AI_WORKER_TOKEN);
}

function workerAuthorization(req, workerId = "") {
  const expected = workerToken();
  const header = String(req.headers.authorization || "");
  if (expected) {
    const wanted = `Bearer ${expected}`;
    if (header.length === wanted.length && crypto.timingSafeEqual(Buffer.from(header), Buffer.from(wanted))) {
      return { type: "operator-worker-token", scope: "operator", capabilities: [] };
    }
  }
  return fleetDevices.authorizeBearer(req, workerId);
}

function scopedWorkerRegistration(body, authorization) {
  const registration = { ...(body || {}) };
  if (authorization?.scope === "model-only") {
    registration.capabilities = (Array.isArray(registration.capabilities) ? registration.capabilities : []).filter((capability) => fleetDevices.MODEL_ONLY_CAPABILITIES.includes(capability));
    registration.pairingScope = "model-only";
    registration.deviceId = authorization.deviceId;
  }
  return registration;
}

function createQueueAccess(file = queuePath()) {
  const mutate = (fn) => {
    const store = readQueue(file);
    const result = fn(store);
    const saved = writeQueue(store, file);
    return { result, store: saved };
  };
  return {
    file,
    read: () => readQueue(file),
    mutate,
    enqueue(input, now) {
      return mutate((store) => enqueueJob(store, input, now));
    },
    lease(worker, now, leaseMs) {
      return mutate((store) => leaseJob(store, worker, now, leaseMs));
    },
    complete(completion, now) {
      return mutate((store) => completeJob(store, completion, now));
    },
  };
}

function mountFleetAi(app, { policyStatus = () => ({}) } = {}) {
  const access = () => createQueueAccess();
  app.get("/api/fleet-ai/status", (req, res) => {
    const store = access().read();
    res.json(publicQueueStatus(store, policyStatus()));
  });
  app.post("/api/fleet-ai/jobs", express.json({ limit: "1mb" }), (req, res) => {
    try {
      const { result } = access().enqueue({ ...(req.body || {}), fictional: true });
      res.status(result.duplicate ? 200 : 201).json({ job: result.job, duplicate: result.duplicate });
    } catch (error) {
      res.status(error.code === "daily-cap" ? 429 : 400).json({ error: error.message });
    }
  });
  app.post("/api/fleet-ai/pause", express.json({ limit: "20kb" }), (req, res) => {
    const { store } = access().mutate((store) => {
      store.paused = true;
      audit(store, "queue-paused");
    });
    res.json({ paused: store.paused });
  });
  app.post("/api/fleet-ai/resume", express.json({ limit: "20kb" }), (req, res) => {
    const { store } = access().mutate((store) => {
      store.paused = false;
      audit(store, "queue-resumed");
    });
    res.json({ paused: store.paused });
  });
  app.post("/api/fleet-ai/schedules", express.json({ limit: "100kb" }), (req, res) => {
    try {
      const { result } = access().mutate((store) => configureSchedule(store, req.body || {}));
      res.json({ schedule: { ...result, payload: undefined } });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });
  app.post("/api/fleet-ai/schedules/run-due", express.json({ limit: "20kb" }), (req, res) => {
    const now = compact((req.body || {}).now) || nowIso();
    const { result } = access().mutate((store) => runDueSchedules(store, now));
    res.json({ created: result.map((job) => ({ id: job.id, idempotencyKey: job.idempotencyKey })) });
  });
  app.get("/api/fleet-ai/jobs/:id", (req, res) => {
    const store = access().read();
    const job = store.jobs.find((item) => item.id === compact(req.params.id));
    if (!job) {
      res.status(404).json({ error: "Fleet AI job not found." });
      return;
    }
    const { payload, leaseToken, ...safeJob } = job;
    res.json({ job: safeJob });
  });
  app.post("/api/fleet-ai/pairing-codes", express.json({ limit: "20kb" }), (req, res) => {
    const result = fleetDevices.createPairingCode(req.body || {});
    res.status(201).json({
      code: result.code,
      pairing: result.pairing,
      scope: "model-only",
      instructions: "Use once on the approved Windows operator PC within the expiry window. The exchanged device token is never stored by the server in plaintext and can be revoked by device ID.",
    });
  });

  app.get("/api/fleet-ai/devices", (req, res) => {
    res.json({ devices: fleetDevices.publicDevices(), modelOnlyCapabilities: fleetDevices.MODEL_ONLY_CAPABILITIES });
  });

  app.post("/api/fleet-ai/devices/revoke", express.json({ limit: "20kb" }), (req, res) => {
    const revoked = fleetDevices.revokeDevice(req.body?.deviceId || req.body?.workerId || "");
    res.status(revoked ? 200 : 404).json({ revoked });
  });

  app.post("/api/fleet-ai/worker/pair", express.json({ limit: "20kb" }), (req, res) => {
    const result = fleetDevices.exchangePairingCode(req.body || {});
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ ok: true, token: result.token, device: result.device, capabilities: result.capabilities, scope: "model-only" });
  });

  app.post("/api/fleet-ai/worker/heartbeat", express.json({ limit: "100kb" }), (req, res) => {
    const authorization = workerAuthorization(req, req.body?.workerId || "");
    if (!authorization) {
      res.status(401).json({ error: "Fleet AI worker authentication failed." });
      return;
    }
    const registration = scopedWorkerRegistration(req.body || {}, authorization);
    const { result } = access().mutate((store) => upsertWorkerHeartbeat(store, registration, nowIso()));
    if (!result) {
      res.status(400).json({ error: "workerId is required." });
      return;
    }
    res.json({ ok: true, workerId: result.workerId, registeredAt: result.registeredAt, lastSeenAt: result.lastSeenAt, capabilities: result.capabilities });
  });

  app.post("/api/fleet-ai/worker/poll", express.json({ limit: "100kb" }), (req, res) => {
    const authorization = workerAuthorization(req, req.body?.workerId || "");
    if (!authorization) {
      res.status(401).json({ error: "Fleet AI worker authentication failed." });
      return;
    }
    const registration = scopedWorkerRegistration(req.body || {}, authorization);
    const leaseMs = intInRange((req.body || {}).leaseMs, 120000, 10000, 600000);
    const { result } = access().lease(registration, nowIso(), leaseMs);
    res.json({ job: result || null });
  });
  app.post("/api/fleet-ai/worker/complete", express.json({ limit: "2mb" }), (req, res) => {
    if (process.env.FLEET_AI_DEBUG === "1") console.error(`fleet-complete received job=${req.body?.jobId} bytes=${JSON.stringify(req.body || {}).length}`);
    const authorization = workerAuthorization(req, req.body?.workerId || "");
    if (!authorization) {
      res.status(401).json({ error: "Fleet AI worker authentication failed." });
      return;
    }
    const completionInput = { ...(req.body || {}) };
    if (authorization.scope === "model-only" && completionInput.model === "deterministic-no-model") {
      res.status(403).json({ error: "model-only paired workers cannot complete deterministic retrieval jobs." });
      return;
    }
    const { result } = access().complete(completionInput);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (process.env.FLEET_AI_DEBUG === "1") console.error(`fleet-complete response job=${result.job.id} status=${result.job.status}`);
    res.json({ ok: true, job: { id: result.job.id, status: result.job.status } });
  });
}

function findRecentModelWorker(store, model, capabilities = [], maxAgeMs = 90000, nowMs = Date.now()) {
  const wantedModel = compact(model);
  if (!wantedModel) return null;
  const required = new Set((Array.isArray(capabilities) ? capabilities : []).map(compact).filter(Boolean));
  return (store.workers || []).find((worker) => {
    if (!(Array.isArray(worker.models) && worker.models.includes(wantedModel))) return false;
    if (required.size && ![...required].every((capability) => (worker.capabilities || []).includes(capability))) return false;
    if (worker.publicInferencePortExposed) return false;
    const seen = Date.parse(worker.lastSeenAt || "");
    return Number.isFinite(seen) && nowMs - seen <= maxAgeMs;
  }) || null;
}

async function waitForQueueJob(jobId, timeoutMs = 180000, intervalMs = 2000, file = queuePath()) {
  const started = Date.now();
  const id = compact(jobId);
  for (;;) {
    const job = readQueue(file).jobs.find((item) => item.id === id);
    if (!job) return { status: "missing", job: null, timedOut: false };
    if (!ACTIVE_STATUSES.has(job.status)) return { status: job.status, job, timedOut: false };
    if (Date.now() - started >= timeoutMs) return { status: job.status, job, timedOut: true };
    await new Promise((resolve) => setTimeout(resolve, Math.max(250, Math.min(10000, intervalMs))));
  }
}

module.exports = {
  emptyQueue,
  sanitizeQueue,
  readQueue,
  writeQueue,
  enqueueJob,
  leaseJob,
  completeJob,
  recoverExpiredLeases,
  runDueSchedules,
  configureSchedule,
  upsertWorkerHeartbeat,
  publicQueueStatus,
  findRecentModelWorker,
  waitForQueueJob,
  createQueueAccess,
  mountFleetAi,
  idempotencyKeyFor,
  queuePath,
};
