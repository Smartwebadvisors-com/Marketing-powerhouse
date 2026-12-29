const net = require("node:net");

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
  if (host === "localhost") return true;
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split(".").map((part) => Number(part));
    return parts[0] === 10
      || parts[0] === 127
      || (parts[0] === 192 && parts[1] === 168)
      || (parts[0] === 169 && parts[1] === 254)
      || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31);
  }
  if (ipVersion === 6) {
    return host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:");
  }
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
  if (payload.local_only === false || payload.localOnly === false || payload.self_hosted_only === false || payload.selfHostedOnly === false) {
    return { ok: false, reason: "route policy explicitly contradicts local-only execution" };
  }
  if (payload.external_inference === true || payload.externalInference === true || payload.allow_external === true || payload.allowExternal === true) {
    return { ok: false, reason: "route policy permits external inference" };
  }
  const aliases = [
    "routePolicy",
    "route_policy",
    "upstreamPolicy",
    "upstream_policy",
    "upstreamRoutePolicy",
    "upstream_route_policy",
    "inferencePolicy",
    "inference_policy",
  ];
  const accepted = new Set(["self-hosted-only", "fleet-local-only", "local-only"]);
  const declared = [];
  for (const alias of aliases) {
    const raw = payload[alias];
    if (raw === undefined || raw === null || compact(raw) === "") continue;
    const normalized = compact(raw).toLowerCase().replace(/[\s_]+/g, "-");
    declared.push({ alias, value: normalized });
  }
  const invalid = declared.find((item) => !accepted.has(item.value));
  if (invalid) {
    return { ok: false, reason: `route policy alias ${invalid.alias} declares nonlocal or unrecognized policy ${invalid.value}` };
  }
  if (declared.length) {
    const proof = declared.some((item) => item.value === "self-hosted-only") ? "self-hosted-only" : declared[0].value;
    return { ok: true, proof };
  }
  if (payload.self_hosted_only === true || payload.selfHostedOnly === true) return { ok: true, proof: "self-hosted-only" };
  if (payload.local_only === true || payload.localOnly === true) return { ok: true, proof: "local-only" };
  return { ok: false, reason: "mesh status does not prove a consistent self-hosted-only upstream policy" };
}


function cloudBackedModelName(model) {
  return /(?:^|[:+/@._ -])cloud(?:$|[:+/@._ -])/i.test(String(model || "").trim());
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
  cloudBackedModelName,
  routePolicyProof,
  zeroAiPublicStatus,
  paidAiBlockedError,
};
