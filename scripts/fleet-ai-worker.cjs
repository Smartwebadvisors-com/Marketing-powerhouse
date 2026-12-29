#!/usr/bin/env node
/* Private Fleet AI worker: outbound polling only; loopback/private local inference only; never downloads models. */
const { privateIp, cloudBackedModelName } = require("../server/zeroAiPolicy");
const prospectCore = require("../src/prospectSourcesCore.mjs");

function compact(value) {
  return String(value || "").trim();
}

function loopbackOrPrivate(urlText) {
  try {
    const url = new URL(urlText || "");
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (url.username || url.password) return null;
    if (privateIp(host)) return url.toString().replace(/\/+$/, "");
    return null;
  } catch {
    return null;
  }
}


function workerServerUrl(urlText) {
  try {
    const url = new URL(urlText || "");
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const localOrPrivate = privateIp(host);
    if (localOrPrivate && ["http:", "https:"].includes(url.protocol)) return url.toString().replace(/\/+$/, "");
    // The control plane may be the authenticated public Fleet app; inference itself must remain local/private.
    if (!localOrPrivate && url.protocol === "https:") return url.toString().replace(/\/+$/, "");
    return null;
  } catch {
    return null;
  }
}

function config(env = process.env) {
  const serverUrl = workerServerUrl(env.MP_FLEET_SERVER_URL || env.MP_SERVER_URL || "http://127.0.0.1:3003");
  const endpoint = loopbackOrPrivate(env.MP_MODEL_ENDPOINT || "http://127.0.0.1:11434/api/generate");
  return {
    serverUrl,
    endpoint,
    token: compact(env.FLEET_AI_WORKER_TOKEN),
    workerId: compact(env.FLEET_AI_WORKER_ID) || `worker-${require("node:os").hostname().toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    model: compact(env.MP_MODEL_NAME) || "qwen2.5:7b-instruct",
    maxConcurrent: Math.max(1, Math.min(4, Number(env.FLEET_AI_WORKER_CONCURRENCY) || 1)),
    pollMs: Math.max(1000, Math.min(60000, Number(env.FLEET_AI_WORKER_POLL_MS) || 5000)),
    timeoutMs: Math.max(1000, Math.min(180000, Number(env.MP_MODEL_TIMEOUT_MS) || 120000)),
  };
}

async function fetchJson(url, options = {}, timeoutMs = 10000, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...options, redirect: "manual", signal: controller.signal });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    return { ok: res.ok, status: res.status, data, text };
  } finally {
    clearTimeout(timer);
  }
}

function modelInterface(endpoint) {
  return /\/chat\/completions\/?$/.test(new URL(endpoint).pathname) ? "openai-compatible-chat" : "ollama-generate";
}

async function detectCapabilities(cfg, fetchImpl = fetch) {
  const iface = modelInterface(cfg.endpoint);
  if (iface === "openai-compatible-chat") {
    const base = cfg.endpoint.replace(/\/chat\/completions\/?$/, "");
    const result = await fetchJson(`${base}/models`, {}, 5000, fetchImpl).catch(() => null);
    const models = Array.isArray(result?.data?.data) ? result.data.data.map((item) => item.id).filter(Boolean) : [cfg.model];
    const discoveryUnsupported = result && [404, 405].includes(Number(result.status));
    return { ok: Boolean(result?.ok || discoveryUnsupported), interface: iface, models, modelDiscovery: result?.ok ? "models-endpoint" : discoveryUnsupported ? "configured-model-only" : "unavailable", capabilities: ["text-generation", "content-brief", "consulting", "structured-output", "prospect-evidence-retrieval"] };
  }
  const base = cfg.endpoint.replace(/\/api\/generate\/?$/, "");
  const result = await fetchJson(`${base}/api/tags`, {}, 5000, fetchImpl).catch(() => null);
  const models = Array.isArray(result?.data?.models) ? result.data.models.map((item) => item.name || item.model).filter(Boolean) : [];
  return { ok: Boolean(result?.ok), interface: iface, models: models.length ? models : [cfg.model], capabilities: ["text-generation", "content-brief", "consulting", "structured-output", "prospect-evidence-retrieval"] };
}

function chatPrompt(payload) {
  const system = compact(payload.system);
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  return `${system ? `${system}\n\n` : ""}${messages.map((message) => `${message.role || "user"}: ${message.content || ""}`).join("\n\n")}`;
}


function privatePilotEnv(env = process.env) {
  return String(env.MP_PRIVATE_PILOT || "1") !== "0";
}

async function fetchPermitted(url, env, fetchImpl, options = {}) {
  const common = {
    fetchImpl,
    privatePilot: privatePilotEnv(env),
    allowPublicLive: String(env.MP_ALLOW_LIVE_PROSPECT_RETRIEVAL || "0") === "1",
    maxBytes: options.maxBytes || 128 * 1024,
    timeoutMs: options.timeoutMs || 4000,
  };
  const target = prospectCore.validateRetrievalUrl(url, common);
  const robotsUrl = `${target.origin}/robots.txt`;
  try {
    const robots = await prospectCore.fetchBoundedUntrusted(robotsUrl, { ...common, maxBytes: 32 * 1024, timeoutMs: 2000, maxRedirects: 0 });
    if (!prospectCore.robotsAllows(robots.text, target.pathname + target.search)) {
      throw new Error(`robots.txt disallows ${target.pathname || "/"}`);
    }
  } catch (error) {
    if (/robots\.txt disallows/.test(String(error.message))) throw error;
    if (!/HTTP 404/.test(String(error.message))) throw error;
  }
  return prospectCore.fetchBoundedUntrusted(target.toString(), common);
}

async function executeProspectRetrieval(job, cfg, fetchImpl = fetch, env = process.env) {
  const payload = job.payload || {};
  const source = payload.source && typeof payload.source === "object" ? payload.source : {};
  const maxRows = Math.max(1, Math.min(25, Number(payload.maxRows) || 10));
  const errors = [];
  if (payload.jobKind === "website-evidence") {
    try {
      const page = await fetchPermitted(payload.url, env, fetchImpl, { maxBytes: 128 * 1024, timeoutMs: 5000 });
      const evidence = prospectCore.extractWebsiteEvidence(page.text, page.url, page.retrievedAt);
      return { deterministic: true, jobKind: "website-evidence", transport: "fleet-worker", retrievalStatus: "retrieved", url: page.url, evidence, errors: [], fetchedAt: new Date().toISOString() };
    } catch (error) {
      return { deterministic: true, jobKind: "website-evidence", transport: "fleet-worker", retrievalStatus: "failed", url: payload.url || "", evidence: null, errors: [error.message], fetchedAt: new Date().toISOString() };
    }
  }
  let rawText = "";
  let retrieved = null;
  if (typeof payload.inlineContent === "string" && payload.inlineContent.trim()) {
    rawText = payload.inlineContent.slice(0, 128 * 1024);
    retrieved = { url: source.url || "inline-manual-content", status: 200, bytes: Buffer.byteLength(rawText), redirects: [], retrievedAt: new Date().toISOString(), inline: true };
  } else {
    try {
      retrieved = await fetchPermitted(source.url || payload.url, env, fetchImpl, { maxBytes: 128 * 1024, timeoutMs: 5000 });
      rawText = retrieved.text;
    } catch (error) {
      return {
        deterministic: true,
        sourceId: source.id || payload.sourceId || "source",
        transport: "fleet-worker",
        retrievalStatus: "failed",
        errors: [error.message],
        candidates: [],
        fetchedAt: new Date().toISOString(),
      };
    }
  }
  let rows = [];
  try {
    rows = prospectCore.parseSourceRows(source.format || payload.format || "csv", rawText, retrieved.url).slice(0, maxRows);
  } catch (error) {
    errors.push(`source parse failed: ${error.message}`);
  }
  const candidates = [];
  for (const [index, row] of rows.entries()) {
    const normalized = prospectCore.normalizeProspectRow(row, { ...source, url: retrieved.url }, index);
    normalized.sourceType = source.type || payload.sourceType || "";
    normalized.retrievalStatus = retrieved.inline ? "inline-manual-content" : "retrieved";
    normalized.sourceRetrievedAt = retrieved.retrievedAt;
    normalized.sourceBytes = retrieved.bytes;
    normalized.redirects = retrieved.redirects || [];
    normalized.transport = "fleet-worker";
    normalized.evidence = [];
    if (normalized.fact) {
      normalized.evidence.push({
        kind: source.type === "referral-inbox" ? "referral" : source.type === "inbound-export" ? "inbound-request" : "directory",
        fact: normalized.fact,
        implication: normalized.implication,
        ownerQuestion: normalized.ownerQuestion,
        sourceUrl: normalized.sourceUrl || retrieved.url,
        observedAt: normalized.observedAt || retrieved.retrievedAt,
        extractionStatus: ["referral-inbox", "inbound-export"].includes(source.type) ? "owner-reported" : "observed",
      });
    }
    if (payload.retrieveWebsites !== false && normalized.website && candidates.length < Math.min(maxRows, 5)) {
      try {
        const page = await fetchPermitted(normalized.website, env, fetchImpl, { maxBytes: 128 * 1024, timeoutMs: 5000 });
        const evidence = prospectCore.extractWebsiteEvidence(page.text, page.url, page.retrievedAt);
        normalized.websiteEvidence = evidence;
        evidence.facts.slice(0, 3).forEach((fact) => normalized.evidence.push({ ...fact, extractionStatus: "observed", retrievalStatus: "retrieved" }));
        normalized.websiteRetrievalStatus = "retrieved";
        normalized.missingInfo = [...new Set([...(normalized.missingInfo || []), ...(evidence.missingInfo || [])])];
      } catch (error) {
        normalized.websiteRetrievalStatus = "failed";
        normalized.missingInfo = [...new Set([...(normalized.missingInfo || []), `website evidence unavailable: ${error.message}`])];
      }
    } else if (normalized.website) {
      normalized.websiteRetrievalStatus = "not-requested-or-cap-limited";
    } else {
      normalized.websiteRetrievalStatus = "missing-website";
    }
    candidates.push(normalized);
  }
  return {
    deterministic: true,
    sourceId: source.id || payload.sourceId || "source",
    transport: "fleet-worker",
    retrievalStatus: errors.length && !candidates.length ? "failed" : candidates.length ? "retrieved" : "empty",
    errors,
    candidates,
    empty: rows.length === 0,
    fetchedAt: new Date().toISOString(),
  };
}

async function executeLocal(job, cfg, fetchImpl = fetch) {
  const payload = job.payload || {};
  const iface = modelInterface(cfg.endpoint);
  if (iface === "openai-compatible-chat") {
    const result = await fetchJson(cfg.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: "system", content: payload.system || "" }, ...(payload.messages || [])].filter((message) => message.content),
        max_tokens: payload.maxTokens || 1200,
        temperature: typeof payload.temperature === "number" ? payload.temperature : 0.2,
        stream: false,
      }),
    }, cfg.timeoutMs, fetchImpl);
    if (!result.ok) throw new Error(`local OpenAI-compatible endpoint HTTP ${result.status}`);
    const text = result.data?.choices?.[0]?.message?.content || "";
    if (!text.trim()) throw new Error("local model returned an empty response");
    return { text, interface: iface, model: cfg.model };
  }
  const result = await fetchJson(cfg.endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: cfg.model,
      prompt: chatPrompt(payload),
      stream: false,
      options: { temperature: typeof payload.temperature === "number" ? payload.temperature : 0.2, num_ctx: 8192, num_predict: payload.maxTokens || 700, seed: 42 },
    }),
  }, cfg.timeoutMs, fetchImpl);
  if (!result.ok) throw new Error(`local Ollama endpoint HTTP ${result.status}`);
  const text = result.data?.response || "";
  if (!text.trim()) throw new Error("local model returned an empty response");
  return { text, interface: iface, model: cfg.model };
}

async function pollOnce(env = process.env, fetchImpl = fetch) {
  const cfg = config(env);
  if (!cfg.serverUrl) return { ok: false, error: "MP_FLEET_SERVER_URL must be loopback/private or authenticated HTTPS; insecure public worker control endpoints are not allowed." };
  if (!cfg.endpoint) return { ok: false, error: "MP_MODEL_ENDPOINT must be loopback or private-network; public Ollama/OpenAI endpoints are not allowed." };
  if (!cfg.token) return { ok: false, error: "FLEET_AI_WORKER_TOKEN is required." };
  if (cloudBackedModelName(cfg.model)) return { ok: false, error: "cloud-backed model selection is blocked; choose an installed local model." };
  let detected;
  try {
    detected = await detectCapabilities(cfg, fetchImpl);
  } catch (error) {
    return { ok: false, error: `local model capability detection failed: ${error.message}` };
  }
  if (!detected.ok) return { ok: false, error: "local model endpoint unavailable; no job leased" };
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${cfg.token}` };
  const lease = await fetchJson(`${cfg.serverUrl}/api/fleet-ai/worker/poll`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      workerId: cfg.workerId,
      capabilities: detected.capabilities,
      models: detected.models,
      maxConcurrent: cfg.maxConcurrent,
      privateNetwork: true,
      publicInferencePortExposed: false,
      routePolicy: `${detected.interface}-self-hosted`,
    }),
  }, 10000, fetchImpl);
  if (!lease.ok) return { ok: false, error: `poll failed with HTTP ${lease.status}` };
  const job = lease.data && lease.data.job;
  if (!job) return { ok: true, leased: false, detected };
  try {
    if (job.capability === "prospect-evidence-retrieval") {
      const output = await executeProspectRetrieval(job, cfg, fetchImpl, process.env);
      const completion = await fetchJson(`${cfg.serverUrl}/api/fleet-ai/worker/complete`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jobId: job.id,
          leaseToken: job.leaseToken,
          workerId: cfg.workerId,
          ok: output.retrievalStatus !== "failed",
          error: output.retrievalStatus === "failed" ? (output.errors || []).join("; ") || "deterministic prospect retrieval failed" : undefined,
          model: "deterministic-no-model",
          route: { provider: "fleet-worker-local-retrieval", interface: "deterministic-parser", externalInference: false, paid: false },
          result: { content: [{ type: "text", text: `deterministic prospect retrieval ${output.retrievalStatus}` }], retrieval: output, deterministic: true, model: "none" },
        }),
      }, 10000, fetchImpl);
      return { ok: completion.ok, leased: true, jobId: job.id, completed: completion.ok, detected };
    }
    const output = await executeLocal(job, cfg, fetchImpl);
    const completion = await fetchJson(`${cfg.serverUrl}/api/fleet-ai/worker/complete`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jobId: job.id,
        leaseToken: job.leaseToken,
        workerId: cfg.workerId,
        ok: true,
        model: output.model,
        route: { provider: "fleet-worker-self-hosted", interface: output.interface, externalInference: false, paid: false },
        result: { content: [{ type: "text", text: output.text }], model: output.model, workerInterface: output.interface },
      }),
    }, 10000, fetchImpl);
    return { ok: completion.ok, leased: true, jobId: job.id, completed: completion.ok, detected };
  } catch (error) {
    await fetchJson(`${cfg.serverUrl}/api/fleet-ai/worker/complete`, {
      method: "POST",
      headers,
      body: JSON.stringify({ jobId: job.id, leaseToken: job.leaseToken, workerId: cfg.workerId, ok: false, error: error.message }),
    }, 10000, fetchImpl).catch(() => null);
    return { ok: false, leased: true, jobId: job.id, error: error.message };
  }
}

async function main() {
  const once = process.argv.includes("--once");
  const cfg = config();
  for (;;) {
    let result;
    try {
      result = await pollOnce(process.env);
    } catch (error) {
      result = { ok: false, error: `poll interrupted without changing jobs: ${error.message}` };
    }
    if (process.env.FLEET_AI_WORKER_VERBOSE === "1") console.log(JSON.stringify({ at: new Date().toISOString(), ...result }));
    if (once) {
      if (!result.ok) process.exitCode = 1;
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, cfg.pollMs));
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Fleet AI worker stopped without changing external state: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { config, loopbackOrPrivate, workerServerUrl, detectCapabilities, executeLocal, executeProspectRetrieval, fetchPermitted, pollOnce, chatPrompt };
