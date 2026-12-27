const fs = require("fs");
const { spawnSync } = require("child_process");

function runtimePath() {
  return process.env.BGA_RUNTIME_PATH || "";
}

function validateRecordShape(record) {
  const errors = [];
  if (!record || typeof record !== "object") errors.push("record must be an object");
  if (record?.schema_version !== 2) errors.push("schema_version must be 2");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(record?.client_id || "")) errors.push("client_id must use schema-v2 slug format");
  if (!record?.profile?.business_name) errors.push("profile.business_name is required");
  if (!Array.isArray(record?.evidence)) errors.push("evidence must be an array");
  if (!Array.isArray(record?.sources)) errors.push("sources must be an array");
  return { valid: errors.length === 0, errors };
}

function adapterStatus() {
  const path = runtimePath();
  if (!path) {
    return {
      mode: "manual-handoff",
      status: "unconfigured",
      version: "unknown",
      interface: "schema-v2 client record; capabilities/validate/report through workflow.py",
      detail: "BGA_RUNTIME_PATH is empty. Marketplace reference observed version 0.8.0; user-observed installed version 0.9.0 is not available in this repository environment.",
    };
  }
  if (!fs.existsSync(path)) {
    return {
      mode: "manual-handoff",
      status: "needs attention",
      version: "unknown",
      interface: "schema-v2 client record; capabilities/validate/report through workflow.py",
      detail: `Configured runtime does not exist: ${path}`,
    };
  }
  return {
    mode: "local-runtime",
    status: "configured",
    version: "unknown until capabilities call",
    interface: "schema-v2 client record; capabilities/validate/report through workflow.py",
    detail: path,
  };
}

function runOperation(operation, payload = {}, timeoutMs = 10000) {
  const status = adapterStatus();
  if (status.mode !== "local-runtime") {
    return { ok: false, status: "manual-required", adapter: status, error: status.detail };
  }
  const started = new Date().toISOString();
  const result = spawnSync("python3", [runtimePath()], {
    input: JSON.stringify({ operation, ...payload }),
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error) {
    return { ok: false, status: "needs attention", adapter: status, error: String(result.error.message || result.error), provenance: { mode: "local-runtime", started } };
  }
  if (result.status !== 0) {
    return { ok: false, status: "needs attention", adapter: status, error: (result.stderr || "runtime failed").trim(), provenance: { mode: "local-runtime", started } };
  }
  try {
    return { ok: true, status: "completed", adapter: status, result: JSON.parse(result.stdout), provenance: { mode: "local-runtime", started, completedAt: new Date().toISOString() } };
  } catch (error) {
    return { ok: false, status: "needs attention", adapter: status, error: `runtime returned invalid JSON: ${error.message}`, provenance: { mode: "local-runtime", started } };
  }
}

function capabilities() {
  const status = adapterStatus();
  if (status.mode !== "local-runtime") return { adapter: status, capabilities: null };
  const result = runOperation("capabilities");
  return { adapter: { ...status, status: result.ok ? "connected" : "needs attention", version: result.ok ? "local runtime capabilities verified" : status.version }, capabilities: result.ok ? result.result : null, error: result.error || "" };
}

function validateRecord(record) {
  const shape = validateRecordShape(record);
  if (!shape.valid) return { ok: false, status: "invalid", validation: shape, adapter: adapterStatus() };
  const runtime = runOperation("validate", { record });
  if (!runtime.ok) return { ok: true, status: "manual-validated", validation: shape, adapter: runtime.adapter, manualReason: runtime.error };
  return { ok: true, status: "runtime-validated", validation: shape, runtime: runtime.result, adapter: runtime.adapter, provenance: runtime.provenance };
}

module.exports = { adapterStatus, capabilities, runOperation, validateRecord, validateRecordShape };
