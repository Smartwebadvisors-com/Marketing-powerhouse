const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const MODEL_ONLY_CAPABILITIES = ["text-generation", "content-brief", "consulting", "structured-output"];

function compact(value) {
  return String(value || "").trim();
}

function nowIso() {
  return new Date().toISOString();
}

function devicesPath() {
  return process.env.FLEET_AI_DEVICE_TOKENS_PATH || path.join(__dirname, "..", "data", "fleet-ai-devices.json");
}

function emptyStore() {
  return { version: 1, updatedAt: nowIso(), pairingCodes: [], devices: [] };
}

function sanitizeStore(input) {
  const src = input && typeof input === "object" ? input : {};
  return {
    version: 1,
    updatedAt: compact(src.updatedAt) || nowIso(),
    pairingCodes: (Array.isArray(src.pairingCodes) ? src.pairingCodes : []).filter((item) => item && item.codeHash).map((item) => ({
      id: compact(item.id),
      codeHash: compact(item.codeHash),
      scope: compact(item.scope) || "model-only",
      label: compact(item.label),
      createdAt: compact(item.createdAt),
      expiresAt: compact(item.expiresAt),
      usedAt: compact(item.usedAt),
      deviceId: compact(item.deviceId),
    })).slice(-100),
    devices: (Array.isArray(src.devices) ? src.devices : []).filter((item) => item && item.tokenHash).map((item) => ({
      id: compact(item.id),
      tokenHash: compact(item.tokenHash),
      scope: compact(item.scope) || "model-only",
      workerId: compact(item.workerId),
      label: compact(item.label),
      createdAt: compact(item.createdAt),
      expiresAt: compact(item.expiresAt),
      revokedAt: compact(item.revokedAt),
      lastUsedAt: compact(item.lastUsedAt),
    })).slice(-100),
  };
}

function readStore(file = devicesPath()) {
  try { return sanitizeStore(JSON.parse(fs.readFileSync(file, "utf8"))); } catch { return emptyStore(); }
}

function writeStore(store, file = devicesPath()) {
  const clean = sanitizeStore({ ...store, updatedAt: nowIso() });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch {}
  return clean;
}

function mutate(fn, file = devicesPath()) {
  const store = readStore(file);
  const result = fn(store);
  const saved = writeStore(store, file);
  return { result, store: saved };
}

function hashSecret(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function expired(iso, nowMs = Date.now()) {
  return !iso || Date.parse(iso) <= nowMs;
}

function createPairingCode(input = {}, now = nowIso()) {
  const label = compact(input.label).slice(0, 120);
  const ttlMs = Math.max(5 * 60 * 1000, Math.min(60 * 60 * 1000, Number(input.ttlMs) || 15 * 60 * 1000));
  const code = `fpc_${crypto.randomBytes(18).toString("hex")}`;
  const record = {
    id: `pair_${crypto.randomBytes(8).toString("hex")}`,
    codeHash: hashSecret(code),
    scope: "model-only",
    label,
    createdAt: now,
    expiresAt: new Date(Date.parse(now) + ttlMs).toISOString(),
    usedAt: "",
    deviceId: "",
  };
  mutate((store) => {
    store.pairingCodes.unshift(record);
    store.pairingCodes = store.pairingCodes.slice(0, 100);
  });
  return { code, pairing: { ...record, codeHash: undefined } };
}

function safeWorkerId(value) {
  const id = compact(value).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return id || `windows-qwen-${crypto.randomBytes(4).toString("hex")}`;
}

function exchangePairingCode(input = {}, now = nowIso()) {
  const code = compact(input.code);
  const workerId = safeWorkerId(input.workerId);
  if (!code) return { ok: false, status: 400, error: "pairing code is required" };
  const codeHash = hashSecret(code);
  let outcome = null;
  mutate((store) => {
    const pairing = store.pairingCodes.find((item) => item.codeHash === codeHash);
    if (!pairing || pairing.usedAt || expired(pairing.expiresAt, Date.parse(now))) {
      outcome = { ok: false, status: 401, error: "pairing code is invalid, used or expired" };
      return;
    }
    const token = `fwt_${crypto.randomBytes(32).toString("hex")}`;
    const device = {
      id: `dev_${crypto.randomBytes(8).toString("hex")}`,
      tokenHash: hashSecret(token),
      scope: "model-only",
      workerId,
      label: compact(input.label || pairing.label).slice(0, 120),
      createdAt: now,
      expiresAt: new Date(Date.parse(now) + 90 * 24 * 60 * 60 * 1000).toISOString(),
      revokedAt: "",
      lastUsedAt: "",
    };
    pairing.usedAt = now;
    pairing.deviceId = device.id;
    store.devices.unshift(device);
    store.devices = store.devices.slice(0, 100);
    outcome = {
      ok: true,
      token,
      device: { ...device, tokenHash: undefined },
      capabilities: MODEL_ONLY_CAPABILITIES,
    };
  });
  return outcome;
}

function publicDevices() {
  const store = readStore();
  return store.devices.map((item) => ({ ...item, tokenHash: undefined }));
}

function revokeDevice(id, now = nowIso()) {
  const target = compact(id);
  let found = false;
  mutate((store) => {
    const device = store.devices.find((item) => item.id === target || item.workerId === target);
    if (device && !device.revokedAt) {
      device.revokedAt = now;
      found = true;
    }
  });
  return found;
}

function authorizeBearer(req, workerId = "") {
  const header = String(req.headers.authorization || "");
  if (!header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  if (!token) return null;
  const hash = hashSecret(token);
  const store = readStore();
  const device = store.devices.find((item) => item.tokenHash === hash);
  if (!device || device.revokedAt || expired(device.expiresAt)) return null;
  if (device.workerId && workerId && device.workerId !== safeWorkerId(workerId)) return null;
  mutate((draft) => {
    const current = draft.devices.find((item) => item.id === device.id);
    if (current) current.lastUsedAt = nowIso();
  });
  return { type: "paired-device", scope: device.scope, deviceId: device.id, workerId: device.workerId, capabilities: MODEL_ONLY_CAPABILITIES };
}

module.exports = {
  MODEL_ONLY_CAPABILITIES,
  devicesPath,
  readStore,
  createPairingCode,
  exchangePairingCode,
  publicDevices,
  revokeDevice,
  authorizeBearer,
  safeWorkerId,
};
