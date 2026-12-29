function zeroPaidAiEnabled() {
  if (privatePilotEnabled()) return true;
  return String(process.env.MP_ZERO_PAID_AI || "1") !== "0";
}

function privatePilotEnabled() {
  return String(process.env.MP_PRIVATE_PILOT || "1") !== "0";
}

function compact(value) {
  return String(value || "").trim();
}

function privateIp(hostname) {
  const host = compact(hostname).replace(/^\[|\]$/g, "").toLowerCase();
  if (["localhost", "127.0.0.1", "::1"].includes(host)) return true;
  if (/^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
  const match = host.match(/^172\.(\d+)\./);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return true;
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) return true;
  return false;
}

function trustedHostnames() {
  return new Set(["localhost", "127.0.0.1", "::1", ...compact(process.env.MP_AI_TRUSTED_HOSTS).split(",").map((item) => item.trim().toLowerCase()).filter(Boolean)]);
}

function trustedEndpoint(rawUrl) {
  try {
    const url = new URL(rawUrl || "");
    if (!["http:", "https:"].includes(url.protocol)) return { ok: false, reason: "route must use HTTP or HTTPS" };
    if (url.username || url.password) return { ok: false, reason: "credentials in route URLs are not accepted" };
    const host = url.hostname.toLowerCase();
    if (privateIp(host) || trustedHostnames().has(host)) return { ok: true, url, host, privateNetwork: true };
    return { ok: false, reason: "route host is not loopback, private-network or explicitly trusted", host };
  } catch {
    return { ok: false, reason: "route URL is invalid" };
  }
}

function routePolicyProof(payload) {
  if (!payload || typeof payload !== "object") return { ok: false, reason: "trusted route did not provide a machine-readable local-only policy" };
  const policy = compact(payload.routePolicy || payload.route_policy || payload.upstreamPolicy || payload.upstream_policy).toLowerCase();
  if (payload.local_only === true || payload.localOnly === true || payload.zeroPaidAi === true || payload.zero_paid_ai === true) return { ok: true, proof: "local_only" };
  if (["local-only", "self-hosted-only", "fleet-local-only", "zero-paid-ai"].includes(policy)) return { ok: true, proof: policy };
  return { ok: false, reason: "mesh status does not prove a local-only upstream policy" };
}

function zeroAiPublicStatus(overrides = {}) {
  return {
    zeroPaidAi: zeroPaidAiEnabled(),
    lockedForPilot: zeroPaidAiEnabled() && privatePilotEnabled(),
    browserKeyOverridesBlocked: zeroPaidAiEnabled(),
    paidProvidersBlocked: zeroPaidAiEnabled(),
    externalInferenceBlocked: zeroPaidAiEnabled(),
    unverifiedMeshBlocked: zeroPaidAiEnabled(),
    deterministicFallbackAvailable: true,
    ...overrides,
  };
}

function paidAiBlockedError(message = "Zero-paid-AI mode blocks paid, browser-key and unverified external AI routes.") {
  return {
    error: message,
    zeroPaidAi: true,
    paidProvidersBlocked: true,
    browserKeyOverridesBlocked: true,
    deterministicFallbackAvailable: true,
  };
}

module.exports = {
  zeroPaidAiEnabled,
  privatePilotEnabled,
  privateIp,
  trustedEndpoint,
  trustedHostnames,
  routePolicyProof,
  zeroAiPublicStatus,
  paidAiBlockedError,
};
