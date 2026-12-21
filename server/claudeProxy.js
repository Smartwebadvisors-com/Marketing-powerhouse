const express = require("express");
const { createHash } = require("node:crypto");

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_MESH_URL = "http://127.0.0.1:11441";

function serverApiKey() {
  return (process.env.ANTHROPIC_API_KEY || "").trim();
}

function fleetMeshConfig() {
  const key = (process.env.FLEET_MESH_KEY || "").trim();
  const baseUrl = (process.env.FLEET_MESH_URL || DEFAULT_MESH_URL).trim().replace(/\/+$/, "");
  return {
    configured: Boolean(key),
    key,
    baseUrl,
    chatUrl: `${baseUrl}/v1/chat/completions`,
    statusUrl: `${baseUrl}/v1/mesh/status`,
    healthUrl: `${baseUrl}/health`,
  };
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

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getTextLaneStatus() {
  const mesh = fleetMeshConfig();
  const anthropicConfigured = Boolean(serverApiKey());

  if (mesh.configured) {
    try {
      const res = await fetchWithTimeout(
        mesh.statusUrl,
        { headers: { Authorization: `Bearer ${mesh.key}` } },
        4000
      );
      const raw = await res.text();
      let data = null;
      try { data = JSON.parse(raw); } catch { data = null; }
      if (res.ok && data) {
        const gpuModels = data.gpu_models && typeof data.gpu_models === "object" ? data.gpu_models : {};
        const dead = new Set(Array.isArray(data.gpu_dead) ? data.gpu_dead : []);
        const gpuLanes = Object.keys(gpuModels).filter((lane) => !dead.has(lane));
        const orKeys = Number(data.or_keys || 0);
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
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${mesh.key}`,
            },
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
  anthropicToOpenAIMessages,
  openAIToAnthropicResponse,
  getTextLaneStatus,
};
