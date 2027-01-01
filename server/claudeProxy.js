const express = require("express");
const { createHash } = require("node:crypto");
const { zeroPaidAiEnabled, privatePilotEnabled, trustedEndpoint, cloudBackedModelName, routePolicyProof, zeroAiPublicStatus, paidAiBlockedError } = require("./zeroAiPolicy");
const { createQueueAccess, findRecentModelWorker, waitForQueueJob } = require("./fleetAiQueue");

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_MESH_URL = "http://127.0.0.1:11441";

function serverApiKey() {
  return (process.env.ANTHROPIC_API_KEY || "").trim();
}

function openAiV1Base(baseUrl) {
  return /\/v1$/i.test(baseUrl) ? baseUrl : `${baseUrl}/v1`;
}

function fleetMeshConfig() {
  const key = (process.env.FLEET_MESH_KEY || "").trim();
  const handshake = (process.env.FLEET_MESH_HANDSHAKE || "").trim();
  const baseUrl = (process.env.FLEET_MESH_URL || DEFAULT_MESH_URL).trim().replace(/\/+$/, "");
  const brainBaseUrl = (process.env.FLEET_BRAIN_URL || baseUrl).trim().replace(/\/+$/, "");
  const brainV1Base = openAiV1Base(brainBaseUrl);
  return {
    configured: Boolean(key),
    key,
    handshake,
    baseUrl,
    brainBaseUrl,
    brainV1Base,
    chatUrl: `${brainV1Base}/chat/completions`,
    statusUrl: `${baseUrl}/v1/mesh/status`,
    healthUrl: `${baseUrl}/health`,
  };
}

function fleetMeshHeaders(mesh = fleetMeshConfig(), extra = {}) {
  const headers = { ...extra };
  if (mesh.key) headers.Authorization = `Bearer ${mesh.key}`;
  if (mesh.handshake) headers["X-Fleet-Handshake"] = mesh.handshake;
  return headers;
}

function browserApiKey(req) {
  const header = req.headers["x-api-key"];
  return (Array.isArray(header) ? header[0] : header || "").trim();
}

function flattenContent(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === "string") return block;
        if (block && typeof block.text === "string") return block.text;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function anthropicToOpenAIMessages(body) {
  const out = [];
  const sysText = flattenContent(body && body.system);
  if (sysText.trim()) {
    out.push({ role: "system", content: sysText.trim() });
  }
  const incoming = Array.isArray(body && body.messages) ? body.messages : [];
  for (const msg of incoming) {
    if (!msg || typeof msg !== "object") continue;
    const role = msg.role === "assistant" || msg.role === "system" ? msg.role : "user";
    const text = flattenContent(msg.content);
    out.push({ role, content: text });
  }
  return out;
}

function openAIToAnthropicResponse(data, fallbackModel = "fleet-mesh") {
  const choice = Array.isArray(data && data.choices) ? data.choices[0] : null;
  const text =
    (choice && choice.message && typeof choice.message.content === "string" && choice.message.content) ||
    (choice && typeof choice.text === "string" && choice.text) ||
    "";
  const usage = (data && data.usage && typeof data.usage === "object") ? data.usage : {};
  return {
    id: (data && data.id) || `mesh-${Date.now()}`,
    type: "message",
    role: "assistant",
    model: (data && data.model) || fallbackModel,
    content: [{ type: "text", text }],
    stop_reason: (choice && choice.finish_reason === "length") ? "max_tokens" : "end_turn",
    usage: {
      input_tokens: Number(usage.prompt_tokens || usage.input_tokens || 0),
      output_tokens: Number(usage.completion_tokens || usage.output_tokens || 0),
    },
    fleet: {
      provider: "fleet-mesh",
      lane: (data && data.x_mesh_lane) || "auto",
      model: (data && data.model) || fallbackModel,
      cached: Boolean(data && data.x_mesh_cached),
      paid: false,
    },
  };
}


function meshLaneFacts(data) {
  const gpuModels = data && data.gpu_models && typeof data.gpu_models === "object" ? data.gpu_models : {};
  const dead = new Set(Array.isArray(data && data.gpu_dead) ? data.gpu_dead : []);
  const gpuLanes = Object.keys(gpuModels).filter((lane) => !dead.has(lane));
  return { gpuLanes, orKeys: Number(data && data.or_keys || 0) };
}

function advertisedMeshModels(data) {
  const names = new Set();
  ["model", "local_model", "localModel"].forEach((key) => {
    if (typeof data?.[key] === "string" && data[key].trim()) names.add(data[key].trim());
  });
  const collect = (value) => {
    if (typeof value === "string" && value.trim()) names.add(value.trim());
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  collect(data?.gpu_models || {});
  collect(data?.models || {});
  return [...names];
}

async function verifyTrustedMesh(fetchImpl = fetch, timeoutMs = 4000) {
  const mesh = fleetMeshConfig();
  if (!mesh.configured) {
    return { ok: false, connected: false, reason: "FLEET_MESH_KEY is not configured for a trusted self-hosted route.", mesh };
  }
  const endpoint = trustedEndpoint(mesh.baseUrl);
  if (!endpoint.ok) {
    return { ok: false, connected: false, reason: `Fleet Mesh route is not trusted: ${endpoint.reason}.`, mesh };
  }
  const brainEndpoint = trustedEndpoint(mesh.brainBaseUrl);
  if (!brainEndpoint.ok) {
    return { ok: false, connected: false, reason: `Fleet Brain route is not trusted: ${brainEndpoint.reason}.`, mesh };
  }
  try {
    const res = await fetchWithTimeout(mesh.statusUrl, { headers: fleetMeshHeaders(mesh), redirect: "manual" }, timeoutMs, fetchImpl);
    if (Number(res.status) >= 300 && Number(res.status) < 400) {
      return { ok: false, connected: false, reason: "Fleet Mesh status attempted a redirect; redirects are not trusted for local AI routes.", mesh };
    }
    const raw = await res.text();
    let data = null;
    try { data = JSON.parse(raw); } catch { data = null; }
    if (!res.ok || !data) return { ok: false, connected: false, reason: `Fleet Mesh status returned HTTP ${res.status}.`, mesh };
    const proof = routePolicyProof(data);
    if (!proof.ok) return { ok: false, connected: false, reason: `Fleet Mesh is not verified local-only: ${proof.reason}.`, mesh, data };
    const lanes = meshLaneFacts(data);
    const advertisedModels = advertisedMeshModels(data);
    if (advertisedModels.some((model) => cloudBackedModelName(model)) || lanes.gpuLanes.some((lane) => cloudBackedModelName(lane))) {
      return { ok: false, connected: false, reason: "Fleet Mesh advertises a cloud-backed model or lane; cloud-backed selection is blocked.", mesh, data };
    }
    return {
      ok: true,
      connected: true,
      mesh,
      data,
      proof: proof.proof,
      gpuLanes: lanes.gpuLanes,
      model: data.model || data.local_model || lanes.gpuLanes[0] || "fleet-local-auto",
      details: `Verified local-only Fleet Mesh route (${proof.proof}${lanes.gpuLanes.length ? `, ${lanes.gpuLanes.length} GPU lane${lanes.gpuLanes.length === 1 ? "" : "s"}` : ""})`,
    };
  } catch (error) {
    return { ok: false, connected: false, reason: `Fleet Mesh unreachable: ${error.message || "timeout"}.`, mesh };
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function exactFleetModel() {
  return (process.env.MP_FLEET_REQUIRED_MODEL || "").trim();
}

function exactFleetWaitMs() {
  return Math.max(30000, Math.min(300000, Number(process.env.MP_FLEET_INFERENCE_WAIT_MS) || 180000));
}

function exactFleetWorker(requiredModel) {
  if (!requiredModel) return null;
  return findRecentModelWorker(createQueueAccess().read(), requiredModel, ["text-generation"], 90000);
}

function workerResultToAnthropic(job) {
  const result = job?.result && typeof job.result === "object" ? job.result : {};
  const content = Array.isArray(result.content) ? result.content : [];
  const text = content.map((block) => block && typeof block.text === "string" ? block.text : "").filter(Boolean).join("\n");
  return {
    id: `fleet-worker-${job.id}`,
    type: "message",
    role: "assistant",
    model: result.model || job.model || "",
    content: content.length ? content : [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: 0, output_tokens: 0 },
    fleet: {
      provider: "fleet-worker-self-hosted",
      queueJobId: job.id,
      workerId: job.workerId,
      model: result.model || job.model || "",
      requestedModel: result.requestedModel || job.requiredModel || result.model || job.model || "",
      fallbackUsed: result.fallbackUsed === true,
      externalInference: false,
      paid: false,
      zeroPaidAi: true,
      routePolicy: job.route?.provider || "fleet-worker-self-hosted",
    },
  };
}

async function getTextLaneStatus() {
  if (zeroPaidAiEnabled()) {
    const requiredModel = exactFleetModel();
    if (requiredModel) {
      const worker = exactFleetWorker(requiredModel);
      if (worker) {
        return zeroAiPublicStatus({
          configured: true,
          connected: true,
          status: "connected",
          provider: "fleet-worker-self-hosted",
          lane: worker.workerId,
          model: requiredModel,
          gpuLanes: [],
          routePolicy: worker.pairingScope === "model-only" ? "paired-model-only-outbound-worker" : "operator-worker-outbound",
          paid: false,
          details: `Verified outbound Fleet worker ${worker.workerId} advertises exact local model ${requiredModel}; no public Ollama or external inference is used.`,
        });
      }
      return zeroAiPublicStatus({
        configured: true,
        connected: false,
        status: "offline",
        provider: "none-verified-self-hosted",
        lane: "",
        gpuLanes: [],
        routePolicy: "exact-model-worker-required",
        paid: false,
        details: `Exact local model ${requiredModel} is required, but no recent outbound Fleet worker heartbeat advertises it. Pair the approved Windows operator PC; external inference and silent model substitution remain blocked.`,
      });
    }
    const verified = await verifyTrustedMesh();
    if (verified.ok) {
      return zeroAiPublicStatus({
        configured: true,
        connected: true,
        status: "connected",
        provider: "fleet-self-hosted",
        lane: verified.gpuLanes[0] || "fleet-local-auto",
        model: verified.model,
        gpuLanes: verified.gpuLanes,
        routePolicy: verified.proof,
        paid: false,
        details: verified.details,
      });
    }
    return zeroAiPublicStatus({
      configured: Boolean(fleetMeshConfig().configured),
      connected: false,
      status: "offline",
      provider: "none-verified-self-hosted",
      lane: "",
      gpuLanes: [],
      routePolicy: "unverified",
      paid: false,
      details: `${verified.reason} Paid APIs, browser key overrides, subscription fallbacks and external inference are blocked.`,
    });
  }

  const mesh = fleetMeshConfig();
  const anthropicConfigured = Boolean(serverApiKey());

  if (mesh.configured) {
    try {
      const res = await fetchWithTimeout(
        mesh.statusUrl,
        { headers: fleetMeshHeaders(mesh) },
        4000
      );
      const raw = await res.text();
      let data = null;
      try { data = JSON.parse(raw); } catch { data = null; }
      if (res.ok && data) {
        const lanes = meshLaneFacts(data);
        const gpuLanes = lanes.gpuLanes;
        const orKeys = lanes.orKeys;
        const healthy = gpuLanes.length > 0 || orKeys > 0;
        return {
          configured: true,
          connected: healthy,
          status: healthy ? "connected" : "degraded",
          provider: "fleet-mesh",
          lane: gpuLanes[0] || (orKeys > 0 ? "openrouter-free" : "subs-only"),
          gpuLanes,
          orFreeKeys: orKeys,
          paid: false,
          details: gpuLanes.length
            ? `Fleet Mesh online (${gpuLanes.length} GPU lane${gpuLanes.length === 1 ? "" : "s"}, free/subs only)`
            : "Fleet Mesh reachable (no active GPU lanes; using free/subscription pool)",
        };
      }
      return {
        configured: true,
        connected: false,
        status: "degraded",
        provider: "fleet-mesh",
        lane: "",
        gpuLanes: [],
        paid: false,
        details: `Fleet Mesh status returned HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        configured: true,
        connected: false,
        status: "offline",
        provider: "fleet-mesh",
        lane: "",
        gpuLanes: [],
        paid: false,
        details: `Fleet Mesh unreachable: ${err.message || "timeout"}`,
      };
    }
  }

  if (anthropicConfigured) {
    return {
      configured: true,
      connected: true,
      status: "connected",
      provider: "anthropic",
      lane: (process.env.ANTHROPIC_MODEL || "anthropic-auto").trim(),
      gpuLanes: [],
      paid: false,
      details: "Server Anthropic API key configured",
    };
  }

  return {
    configured: false,
    connected: false,
    status: "offline",
    provider: "none",
    lane: "",
    gpuLanes: [],
    paid: false,
    details: "No server fleet mesh key or API key configured",
  };
}

function mountClaude(app) {
  const modelCache = new Map();

  async function availableModel(apiKey) {
    const configured = (process.env.ANTHROPIC_MODEL || "").trim();
    if (configured) return configured;
    const cacheKey = createHash("sha256").update(apiKey).digest("hex");
    const cached = modelCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) return cached.model;
    const response = await fetch("https://api.anthropic.com/v1/models?limit=100", {
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = null; }
    if (response.status >= 400) {
      const error = new Error((data && data.error && data.error.message) || "Could not list models available to this API key.");
      error.status = response.status;
      throw error;
    }
    const models = (Array.isArray(data && data.data) ? data.data : [])
      .filter((item) => typeof item.id === "string" && /sonnet/i.test(item.id))
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    if (!models.length) {
      const error = new Error("No Sonnet model is available to this API key. Set ANTHROPIC_MODEL on the server to a model your account can access.");
      error.status = 503;
      throw error;
    }
    if (modelCache.size >= 20) modelCache.delete(modelCache.keys().next().value);
    modelCache.set(cacheKey, { model: models[0].id, expires: Date.now() + 5 * 60 * 1000 });
    return models[0].id;
  }

  app.get("/api/claude/status", async (req, res) => {
    const status = await getTextLaneStatus();
    res.json(status);
  });

  app.post("/api/claude", express.json({ limit: "2mb" }), async (req, res) => {
    const headerKey = browserApiKey(req);
    const mesh = fleetMeshConfig();
    const fallbackAnthropicKey = serverApiKey();

    if (zeroPaidAiEnabled()) {
      if (headerKey) {
        res.status(403).json(paidAiBlockedError("Browser API key overrides are blocked. Use only a verified self-hosted Fleet/local AI route."));
        return;
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const payload = {
        system: flattenContent(body.system),
        messages: anthropicToOpenAIMessages(body),
        maxTokens: Math.min(Math.max(Number(body.max_tokens || 1400) || 1400, 64), 2048),
        temperature: typeof body.temperature === "number" ? body.temperature : 0.7,
      };
      const access = createQueueAccess();
      let queued;
      try {
        queued = access.enqueue({ type: "chat", capability: "text-generation", payload: { ...payload, requiredModel: exactFleetModel() }, requiredModel: exactFleetModel(), fictional: privatePilotEnabled() }).result;
      } catch (error) {
        res.status(error.code === "daily-cap" ? 429 : 500).json({ ...paidAiBlockedError("Fleet AI queue rejected the request."), queueError: error.message });
        return;
      }
      const job = queued.job;
      if (queued.duplicate && job.status === "succeeded" && job.result && Array.isArray(job.result.content)) {
        const qualityReview = job.result.qualityReview;
        if (qualityReview && qualityReview.status !== "passed") {
          res.status(422).json({
            error: `Fleet AI output requires operator review: ${qualityReview.findings.join("; ")}`,
            queuedJobId: job.id,
            qualityReview,
            fleet: { provider: "fleet-self-hosted", paid: false, zeroPaidAi: true },
          });
          return;
        }
        res.status(200).json({ ...job.result, fleet: { ...(job.result.fleet || {}), queueJobId: job.id, idempotentReplay: true, zeroPaidAi: true, paid: false } });
        return;
      }
      const requiredModel = exactFleetModel();
      if (requiredModel) {
        const worker = exactFleetWorker(requiredModel);
        if (!worker) {
          res.status(503).json({
            ...paidAiBlockedError(`Exact local model ${requiredModel} requires a recent paired outbound Fleet worker. The request remains queued safely; no silent substitution or external inference was used.`),
            status: "exact-model-worker-unavailable",
            queuedJobId: job.id,
            queueStatus: job.status,
            requiredModel,
            route: "queued-for-paired-windows-worker",
          });
          return;
        }
        const waited = await waitForQueueJob(job.id, exactFleetWaitMs(), 2000);
        const finished = waited.job || job;
        if (finished.status === "succeeded" && finished.model === requiredModel && finished.result?.fallbackUsed !== true) {
          const converted = workerResultToAnthropic(finished);
          const qualityReview = finished.result?.qualityReview;
          if (qualityReview && qualityReview.status !== "passed") {
            res.status(422).json({
              error: `Fleet AI output requires operator review: ${qualityReview.findings.join("; ")}`,
              queuedJobId: finished.id,
              qualityReview,
              fleet: converted.fleet,
            });
            return;
          }
          res.status(200).json(converted);
          return;
        }
        res.status(waited.timedOut ? 504 : 503).json({
          ...paidAiBlockedError(finished.status === "failed"
            ? `Exact local model worker failed safely: ${finished.error || "unknown error"}`
            : waited.timedOut
              ? `Exact local model ${requiredModel} did not finish within ${exactFleetWaitMs()} ms; cold model loading can be slow, so the request remains queued safely.`
              : `Exact local model ${requiredModel} is still unavailable; no substitution was used.`),
          status: waited.timedOut ? "exact-model-timeout" : "exact-model-unavailable",
          queuedJobId: finished.id,
          queueStatus: finished.status,
          requiredModel,
          route: "paired-windows-worker",
        });
        return;
      }
      const verified = await verifyTrustedMesh();
      if (!verified.ok) {
        res.status(503).json({
          ...paidAiBlockedError("No verified self-hosted Fleet/local AI route is available. The request was queued safely; deterministic workflows remain available offline."),
          status: "self-hosted-ai-unavailable",
          reason: verified.reason,
          queuedJobId: job.id,
          queueStatus: job.status,
          route: "queued-for-private-worker",
        });
        return;
      }
      const leased = access.lease({ workerId: "server-direct-fleet-mesh", jobId: job.id, capabilities: ["text-generation"], models: [verified.model], maxConcurrent: 1, routePolicy: verified.proof, privateNetwork: true }, new Date().toISOString(), 120000).result;
      if (!leased || leased.id !== job.id) {
        res.status(429).json({
          error: "Verified self-hosted Fleet AI is busy. The request remains queued safely.",
          queuedJobId: job.id,
          queueStatus: job.status,
          zeroPaidAi: true,
        });
        return;
      }
      try {
        const upstream = await fetchWithTimeout(
          mesh.chatUrl,
          {
            method: "POST",
            headers: fleetMeshHeaders(mesh, { "Content-Type": "application/json" }),
            redirect: "manual",
            body: JSON.stringify({
              model: "auto",
              messages: payload.messages,
              max_tokens: payload.maxTokens,
              temperature: payload.temperature,
              subs: false,
              paid: false,
              cache: body.cache !== false,
              timeout: 45,
              local_only: true,
              allow_external: false,
              zero_paid_ai: true,
            }),
          },
          92000
        );
        const raw = await upstream.text();
        let data = null;
        try { data = JSON.parse(raw); } catch { data = null; }
        if (!upstream.ok) {
          const errMsg = (data && (data.error || data.detail)) || `Fleet mesh returned HTTP ${upstream.status}.`;
          access.complete({ jobId: job.id, leaseToken: leased.leaseToken, workerId: leased.workerId, ok: false, error: String(errMsg) });
          res.status(upstream.status >= 400 ? upstream.status : 502).json({
            error: typeof errMsg === "string" ? errMsg : JSON.stringify(errMsg),
            queuedJobId: job.id,
            fleet: { provider: "fleet-self-hosted", paid: false, zeroPaidAi: true },
          });
          return;
        }
        const converted = openAIToAnthropicResponse(data || {}, verified.model || "fleet-self-hosted");
        converted.fleet = {
          ...converted.fleet,
          provider: "fleet-self-hosted",
          routePolicy: verified.proof,
          paid: false,
          zeroPaidAi: true,
          externalInference: false,
          queueJobId: job.id,
        };
        const completion = access.complete({ jobId: job.id, leaseToken: leased.leaseToken, workerId: leased.workerId, ok: true, result: converted, model: converted.model, route: converted.fleet });
        const qualityReview = completion?.result?.job?.result?.qualityReview;
        if (qualityReview && qualityReview.status !== "passed") {
          res.status(422).json({
            error: `Fleet AI output requires operator review: ${qualityReview.findings.join("; ")}`,
            queuedJobId: job.id,
            qualityReview,
            fleet: { provider: "fleet-self-hosted", paid: false, zeroPaidAi: true },
          });
          return;
        }
        res.status(200).json(converted);
        return;
      } catch (err) {
        access.complete({ jobId: job.id, leaseToken: leased.leaseToken, workerId: leased.workerId, ok: false, error: err.message || "Could not reach the Fleet Mesh text service." });
        res.status(err.status || 502).json({
          error: err.message || "Could not reach the Fleet Mesh text service.",
          queuedJobId: job.id,
          fleet: { provider: "fleet-self-hosted", paid: false, zeroPaidAi: true },
        });
        return;
      }
    }

    // 1. Primary path: Fleet Mesh server-side (unless caller explicitly sends a browser x-api-key override)
    if (!headerKey && mesh.configured) {
      try {
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const messages = anthropicToOpenAIMessages(body);
        const maxTokens = Math.min(Math.max(Number(body.max_tokens || 1400) || 1400, 64), 2048);
        const temperature = typeof body.temperature === "number" ? body.temperature : 0.7;
        const payload = {
          model: "auto",
          messages,
          max_tokens: maxTokens,
          temperature,
          subs: true,
          paid: false,
          cache: body.cache !== false,
          timeout: 45,
        };
        const upstream = await fetchWithTimeout(
          mesh.chatUrl,
          {
            method: "POST",
            headers: fleetMeshHeaders(mesh, { "Content-Type": "application/json" }),
            body: JSON.stringify(payload),
          },
          92000
        );
        const raw = await upstream.text();
        let data = null;
        try { data = JSON.parse(raw); } catch { data = null; }
        if (!upstream.ok) {
          const errMsg =
            (data && (data.error || data.detail)) ||
            `Fleet mesh returned HTTP ${upstream.status}.`;
          res.status(upstream.status >= 400 ? upstream.status : 502).json({
            error: typeof errMsg === "string" ? errMsg : JSON.stringify(errMsg),
            fleet: { provider: "fleet-mesh", paid: false },
          });
          return;
        }
        const converted = openAIToAnthropicResponse(data || {}, "fleet-mesh");
        res.status(200).json(converted);
        return;
      } catch (err) {
        res.status(err.status || 502).json({
          error: err.message || "Could not reach the Fleet Mesh text service.",
          fleet: { provider: "fleet-mesh", paid: false },
        });
        return;
      }
    }

    // 2. Explicit Anthropic override (browser x-api-key or server ANTHROPIC_API_KEY fallback)
    const apiKey = headerKey || fallbackAnthropicKey;
    if (!apiKey) {
      res.status(401).json({
        error: "Missing API key. Fleet Mesh is not configured on this server; use Set API Key at the top right or configure FLEET_MESH_KEY / ANTHROPIC_API_KEY.",
      });
      return;
    }

    try {
      const model = await availableModel(apiKey);
      const upstream = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({ ...req.body, model }),
      });
      if (upstream.status === 404) modelCache.delete(createHash("sha256").update(apiKey).digest("hex"));
      const text = await upstream.text();
      res.status(upstream.status).type(upstream.headers.get("content-type") || "application/json").send(text);
    } catch (err) {
      res.status(err.status || 502).json({ error: err.message || "Could not reach the Anthropic API." });
    }
  });
}

module.exports = {
  mountClaude,
  serverApiKey,
  fleetMeshConfig,
  fleetMeshHeaders,
  anthropicToOpenAIMessages,
  openAIToAnthropicResponse,
  getTextLaneStatus,
  verifyTrustedMesh,
};
