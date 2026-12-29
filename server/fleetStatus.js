const DEFAULT_TIMEOUT_MS = 1500;
const MAX_ENDPOINTS = 4;
const MAX_BYTES = 64 * 1024;

function compact(value) {
  return String(value || "").trim();
}

function truthy(value) {
  return ["1", "true", "yes", "on"].includes(String(value || "").toLowerCase());
}

function parseEndpoint(entry) {
  const raw = compact(entry);
  if (!raw) return null;
  const pipe = raw.indexOf("|");
  const equal = raw.indexOf("=");
  const split = pipe > -1 ? pipe : (/^(search|research|mesh|image|video|localModel)=/i.test(raw) ? equal : -1);
  const kind = split > -1 ? raw.slice(0, split) : "";
  const urlText = split > -1 ? raw.slice(split + 1) : raw;
  try {
    const url = new URL(urlText);
    const inferred = compact(kind) || (/search/i.test(url.pathname) ? "search" : /claude|mesh/i.test(url.pathname) ? "mesh" : /image/i.test(url.pathname) ? "image" : /video|ltx/i.test(url.pathname) ? "video" : /research/i.test(url.pathname) ? "research" : "unknown");
    return { kind: inferred, url };
  } catch {
    return null;
  }
}

function isLoopbackOrPrivateHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (["localhost", "127.0.0.1", "::1"].includes(host)) return true;
  if (/^10\./.test(host) || /^192\.168\./.test(host)) return true;
  const second = host.match(/^172\.(\d+)\./);
  return Boolean(second && Number(second[1]) >= 16 && Number(second[1]) <= 31);
}

function configuredEndpoints(env) {
  const raw = compact(env.SWA_FLEET_STATUS_URLS);
  const allowlist = compact(env.SWA_FLEET_STATUS_ALLOWLIST).split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  const entries = raw.split(",").map(parseEndpoint).filter(Boolean);
  let accepted = [];
  const rejected = [];
  entries.forEach((entry) => {
    const host = entry.url.hostname.toLowerCase();
    const protocolOk = entry.url.protocol === "https:" || (entry.url.protocol === "http:" && isLoopbackOrPrivateHost(host));
    if (!protocolOk) rejected.push({ kind: entry.kind, reason: "protocol-not-allowed" });
    else if (!allowlist.includes(host)) rejected.push({ kind: entry.kind, reason: "host-not-allowlisted" });
    else accepted.push(entry);
  });
  if (accepted.length > MAX_ENDPOINTS) {
    accepted.slice(MAX_ENDPOINTS).forEach((entry) => rejected.push({ kind: entry.kind, reason: "endpoint-cap" }));
    accepted = accepted.slice(0, MAX_ENDPOINTS);
  }
  return { accepted, rejected, allowlistCount: allowlist.length };
}

function inferNodeStatus(value) {
  const text = String(value?.status ?? value?.state ?? value?.health ?? "").toLowerCase();
  if (["healthy", "connected", "online", "ok", "up", "ready"].includes(text) || value?.healthy === true || value?.connected === true || value?.online === true) return "healthy";
  if (["degraded", "partial", "warning", "busy"].includes(text)) return "degraded";
  if (["offline", "down", "failed", "error", "unhealthy", "disconnected"].includes(text) || value?.healthy === false || value?.connected === false || value?.online === false) return "offline";
  return "unknown";
}

function countValue(payload, names) {
  for (const name of names) {
    const value = payload?.[name];
    if (Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function nodesFromPayload(kind, payload) {
  const lists = [payload?.nodes, payload?.workers, payload?.lanes, payload?.instances, payload?.gpus].filter(Array.isArray);
  const rows = lists.flat().slice(0, 30).map((item, index) => {
    if (!item || typeof item !== "object") return null;
    const status = inferNodeStatus(item);
    return {
      id: compact(item.id || item.name || item.label || `${kind}-reported-${index + 1}`) || `${kind}-reported-${index + 1}`,
      status,
      capacity: Math.max(0, Number(item.capacity ?? item.slots ?? (status === "healthy" ? 1 : 0)) || 0),
      logicalOnly: true,
      note: "reported logical worker state only; physical computer availability is not established",
    };
  }).filter(Boolean);
  if (rows.length) return rows;
  const healthy = countValue(payload, ["healthy", "healthyCount", "connected", "connectedCount", "online", "gpuLanes", "gpu_lanes"]);
  const total = countValue(payload, ["total", "totalCount", "nodes", "workers", "count", "lanes"]);
  if (healthy != null || total != null || payload?.connected === true || payload?.mesh === "connected") {
    const usable = Math.max(0, Number(healthy ?? (payload?.connected === true || payload?.mesh === "connected" ? 1 : 0)) || 0);
    return [{
      id: `${kind}-aggregate-report`,
      status: usable > 0 ? "healthy" : total > 0 ? "offline" : "unknown",
      capacity: usable,
      logicalOnly: true,
      aggregate: true,
      note: "aggregate logical status only; physical computer availability is not established",
    }];
  }
  return [{ id: `${kind}-unrecognized-report`, status: "unknown", capacity: 0, logicalOnly: true, note: "status payload shape was not recognized" }];
}

function capabilityLabel(kind) {
  return { search: "Configured search status", research: "Configured research status", mesh: "Configured mesh status", image: "Configured image status", video: "Configured video status", localModel: "Configured local model status", unknown: "Configured status" }[kind] || "Configured status";
}

async function readCappedText(response) {
  if (!response.body) return response.text();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  const append = (chunk) => {
    bytes += chunk.byteLength || chunk.length || 0;
    if (bytes >= MAX_BYTES) return false;
    text += decoder.decode(chunk, { stream: true });
    return true;
  };
  if (typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && !append(value)) {
        await reader.cancel().catch(() => {});
        return { text, truncated: true, bytes };
      }
    }
    text += decoder.decode();
    return { text, truncated: false, bytes };
  }
  if (typeof response.body[Symbol.asyncIterator] === "function") {
    for await (const chunk of response.body) {
      if (!append(chunk)) return { text, truncated: true, bytes };
    }
    text += decoder.decode();
    return { text, truncated: false, bytes };
  }
  return response.text();
}

function errorKind(error) {
  if (error?.name === "AbortError") return "timeout";
  return "network-or-parse-error";
}

async function cancelResponseBody(response) {
  try {
    if (response?.body && typeof response.body.cancel === "function") await response.body.cancel();
    else if (response?.body && typeof response.body.getReader === "function") await response.body.getReader().cancel();
  } catch {
    // best-effort cleanup only
  }
}

async function fetchOne(entry, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(entry.url.toString(), { method: "GET", redirect: "manual", signal: controller.signal, headers: { Accept: "application/json" } });
    if (response.status >= 300 && response.status < 400) {
      await cancelResponseBody(response);
      return { kind: entry.kind, nodes: [{ id: `${entry.kind}-redirect`, status: "unknown", capacity: 0, logicalOnly: true, note: "redirects are not followed because the target host cannot be reverified" }], error: "redirect-not-followed" };
    }
    if (!response.ok) {
      await cancelResponseBody(response);
      return { kind: entry.kind, nodes: [{ id: `${entry.kind}-http-${response.status}`, status: "unknown", capacity: 0, logicalOnly: true, note: "HTTP status was not successful" }], error: "http-status" };
    }
    const body = await readCappedText(response);
    const text = typeof body === "string" ? body : body.text;
    if ((typeof body === "object" && body.truncated) || text.length > MAX_BYTES) return { kind: entry.kind, nodes: [{ id: `${entry.kind}-too-large`, status: "unknown", capacity: 0, logicalOnly: true, note: "status response exceeded the read cap" }], error: "response-too-large" };
    let payload = {};
    try { payload = text ? JSON.parse(text) : {}; } catch { return { kind: entry.kind, nodes: [{ id: `${entry.kind}-invalid-json`, status: "unknown", capacity: 0, logicalOnly: true, note: "status response was not JSON" }], error: "invalid-json" }; }
    return { kind: entry.kind, nodes: nodesFromPayload(entry.kind, payload), error: "" };
  } catch (error) {
    return { kind: entry.kind, nodes: [{ id: `${entry.kind}-unavailable`, status: "unknown", capacity: 0, logicalOnly: true, note: "configured status endpoint could not be read" }], error: errorKind(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFleetStatus(options = {}) {
  const env = options.env || process.env;
  const now = options.now || new Date().toISOString();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Math.max(200, Math.min(5000, Number(options.timeoutMs || env.SWA_FLEET_STATUS_TIMEOUT_MS || DEFAULT_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS));
  if (!truthy(env.SWA_FLEET_STATUS_ENABLED)) {
    return {
      enabled: false,
      status: "disabled",
      fetchedAt: now,
      source: { type: "server-adapter", label: "Fleet status adapter disabled by default", adapter: "disabled", readOnly: true, simulation: false, externalRouting: false },
      capabilities: {},
      endpointsConfigured: 0,
      endpointsRead: 0,
      endpointsRejected: 0,
      errors: [],
    };
  }
  const { accepted, rejected, allowlistCount } = configuredEndpoints(env);
  if (!accepted.length) {
    return {
      enabled: true,
      status: "misconfigured",
      fetchedAt: now,
      source: { type: "server-adapter", label: "Fleet status adapter misconfigured", adapter: "enabled-no-allowlisted-endpoints", readOnly: true, simulation: false, externalRouting: false },
      capabilities: {},
      endpointsConfigured: accepted.length + rejected.length,
      endpointsRead: 0,
      endpointsRejected: rejected.length,
      errors: rejected.map((item) => `${item.kind}:${item.reason}`).concat(allowlistCount ? [] : ["allowlist-empty"]),
    };
  }
  const results = await Promise.all(accepted.map((entry) => fetchOne(entry, fetchImpl, timeoutMs)));
  const capabilities = {};
  results.forEach((result) => {
    const key = ["search", "research", "mesh", "image", "video", "localModel"].includes(result.kind) ? result.kind : "unknown";
    if (!capabilities[key]) capabilities[key] = { label: capabilityLabel(key), nodes: [] };
    capabilities[key].nodes.push(...result.nodes);
  });
  const errors = results.filter((result) => result.error).map((result) => `${result.kind}:${result.error}`).concat(rejected.map((item) => `${item.kind}:${item.reason}`));
  return {
    enabled: true,
    status: errors.length ? "degraded" : "ok",
    fetchedAt: now,
    source: { type: "server-adapter", label: "Allowlisted server fleet status adapter", adapter: "enabled-read-only", readOnly: true, simulation: false, externalRouting: false },
    capabilities,
    endpointsConfigured: accepted.length + rejected.length,
    endpointsRead: results.length,
    endpointsRejected: rejected.length,
    errors,
  };
}

module.exports = {
  fetchFleetStatus,
  configuredEndpoints,
  nodesFromPayload,
};
