const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const EXPECTED_VERSION = "0.9.0";
const INTERFACE = "schema-v2 client record; capabilities/intake/validate/ingest/calculate/report/resume/save through workflow.py JSON stdin/stdout";
const ALLOWED_OPERATIONS = new Set(["capabilities", "intake", "validate", "ingest", "calculate", "report", "resume", "save"]);
const MAX_INPUT_BYTES = 2 * 1024 * 1024;

let cachedPythonExecutable = "";

function pythonCandidates() {
  return [process.env.BGA_PYTHON_EXECUTABLE, process.platform === "win32" ? "python" : "python3", process.platform === "win32" ? "python3" : "python"].filter(Boolean);
}

function resolvePythonExecutable() {
  if (cachedPythonExecutable) return cachedPythonExecutable;
  for (const candidate of pythonCandidates()) {
    const probe = spawnSync(candidate, ["--version"], { encoding: "utf8", timeout: 3000 });
    if (!probe.error && probe.status === 0) {
      cachedPythonExecutable = candidate;
      return candidate;
    }
  }
  return "";
}

function configuredRuntimePath() {
  return process.env.BGA_RUNTIME_PATH || "";
}

function configuredPluginPath() {
  return process.env.BGA_PLUGIN_PATH || process.env.BUSINESS_GROWTH_ADVISOR_PLUGIN_PATH || "";
}

function pluginCandidates() {
  if (process.env.BGA_DISABLE_DISCOVERY === "1") return [configuredPluginPath()].filter(Boolean);
  return [
    configuredPluginPath(),
    path.join(__dirname, "..", "vendor", "business-growth-advisor"),
  ].filter(Boolean);
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function realPath(file) {
  try { return fs.realpathSync(file); } catch { return ""; }
}

function inferPluginRoot(runtime) {
  if (!runtime || path.basename(runtime) !== "workflow.py") return "";
  const resolved = path.resolve(runtime);
  const parts = resolved.split(path.sep);
  const tail = parts.slice(-5).join(path.sep);
  if (tail !== path.join("skills", "client-workspace", "scripts", "bga_runtime", "workflow.py")) return "";
  return path.resolve(path.dirname(resolved), "..", "..", "..", "..");
}

function findPlugin() {
  const candidates = pluginCandidates();
  const inferred = inferPluginRoot(configuredRuntimePath());
  if (inferred) candidates.push(inferred);
  for (const candidate of candidates) {
    const manifestPath = path.join(candidate, "plugin.json");
    if (fs.existsSync(manifestPath)) return { root: candidate, manifestPath, manifest: readJson(manifestPath) };
  }
  return { root: "", manifestPath: "", manifest: null };
}

function runtimeCandidates() {
  const plugin = findPlugin();
  return [
    configuredRuntimePath(),
    plugin.root ? path.join(plugin.root, "skills", "client-workspace", "scripts", "bga_runtime", "workflow.py") : "",
  ].filter(Boolean);
}

function runtimePath() {
  const candidate = runtimeCandidates().find((item) => fs.existsSync(item));
  return candidate ? realPath(candidate) : configuredRuntimePath() || "";
}

function runtimeWorkingDirectory(runtime, pluginRoot) {
  if (pluginRoot) return realPath(pluginRoot) || path.resolve(pluginRoot);
  const inferred = inferPluginRoot(runtime);
  return inferred || path.dirname(runtime);
}

function runtimeVersion(runtime) {
  if (!runtime) return "unavailable";
  const readme = path.join(path.dirname(runtime), "README.md");
  try {
    const first = fs.readFileSync(readme, "utf8").split("\n")[0] || "";
    const match = first.match(/v(\d+\.\d+\.\d+)/);
    if (match) return match[1];
  } catch {}
  return "not reported by runtime";
}

function runtimeHash(runtime) {
  try { return crypto.createHash("sha256").update(fs.readFileSync(runtime)).digest("hex").slice(0, 16); } catch { return ""; }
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
  const plugin = findPlugin();
  const runtime = runtimePath();
  const packageVersion = String(plugin.manifest?.version || "unknown");
  const exactVersionAvailable = packageVersion === EXPECTED_VERSION;
  const base = {
    adapter: "business-growth-advisor",
    expectedVersion: EXPECTED_VERSION,
    packageVersion,
    exactVersionAvailable,
    dependencyNeeded: exactVersionAvailable ? "" : `Business Growth Advisor ${EXPECTED_VERSION} plugin/runtime files; observed package is ${packageVersion}`,
    interface: INTERFACE,
    pluginPath: plugin.root,
  };
  if (!runtime) {
    return {
      ...base,
      mode: "manual-handoff",
      status: "unconfigured",
      runtimeVersion: "unavailable",
      detail: "No supported local workflow.py runtime was found. Set BGA_RUNTIME_PATH to the authorized package runtime or BGA_PLUGIN_PATH to the authorized package root.",
      plainEnglish: `Business Growth Advisor is not connected. The authorized ${EXPECTED_VERSION} local workflow runtime is required before the app can claim exact integration.`,
    };
  }
  if (!fs.existsSync(runtime)) {
    return {
      ...base,
      mode: "manual-handoff",
      status: "needs attention",
      runtimeVersion: "unavailable",
      detail: "Configured runtime file is missing.",
      plainEnglish: "Business Growth Advisor is configured but the runtime file is missing; manual handoff remains available.",
    };
  }
  if (path.basename(runtime) !== "workflow.py") {
    return {
      ...base,
      mode: "manual-handoff",
      status: "needs attention",
      runtimeVersion: "unavailable",
      detail: "Configured runtime must be the package workflow.py file.",
      plainEnglish: "Business Growth Advisor runtime configuration does not point at workflow.py; manual handoff remains available.",
    };
  }
  return {
    ...base,
    mode: "local-runtime",
    status: exactVersionAvailable ? "configured" : "configured-version-mismatch",
    runtimePath: runtime,
    runtimeVersion: runtimeVersion(runtime),
    runtimeSha256: runtimeHash(runtime),
    runtimeWorkingDirectory: runtimeWorkingDirectory(runtime, plugin.root),
    detail: `Local workflow runtime found; package manifest version ${packageVersion}, runtime interface version ${runtimeVersion(runtime)}. Capabilities validation is required before use.`,
    plainEnglish: exactVersionAvailable
      ? "Business Growth Advisor 0.9.0 files are present; each operation still must execute successfully before integration is claimed."
      : `Business Growth Advisor runtime is present, but the package is ${packageVersion}, not required ${EXPECTED_VERSION}. It can be tested only as a labeled version-mismatched fallback.`,
  };
}

function validateRuntimeResult(operation, result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return "top-level JSON object required";
  if (operation === "capabilities" && result.python_runtime !== true) return "capabilities result must verify python_runtime";
  if (["intake", "validate", "ingest", "calculate", "report", "resume", "save"].includes(operation) && (!result.record || typeof result.record !== "object" || Array.isArray(result.record))) return `${operation} result must include a record object`;
  if (operation === "report" && typeof result.report_markdown !== "string") return "report result must include report_markdown";
  if (operation === "calculate" && (!result.calculation || typeof result.calculation !== "object" || Array.isArray(result.calculation))) return "calculate result must include a calculation object";
  if (operation === "intake" && !Array.isArray(result.next_questions)) return "intake result must include next_questions array";
  return "";
}

function runOperation(operation, payload = {}, timeoutMs = 10000) {
  const status = adapterStatus();
  if (!ALLOWED_OPERATIONS.has(operation)) return { ok: false, status: "invalid", adapter: status, error: "operation is not in the supported restricted set" };
  if (status.mode !== "local-runtime") return { ok: false, status: "manual-required", adapter: status, error: status.detail };
  const started = new Date().toISOString();
  const input = JSON.stringify({ operation, ...payload });
  if (Buffer.byteLength(input) > MAX_INPUT_BYTES) return { ok: false, status: "invalid", adapter: status, error: "operation input exceeds the 2 MB adapter bound" };
  const result = spawnSync(resolvePythonExecutable() || (process.platform === "win32" ? "python" : "python3"), [status.runtimePath], {
    cwd: status.runtimeWorkingDirectory,
    input,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
  });
  const provenance = {
    mode: "local-runtime",
    operation,
    runtimeVersion: status.runtimeVersion,
    runtimeSha256: status.runtimeSha256,
    started,
  };
  if (result.error) return { ok: false, status: "needs attention", adapter: status, error: String(result.error.message || result.error), provenance };
  if (result.status !== 0) return { ok: false, status: "needs attention", adapter: status, error: (result.stderr || "runtime failed").trim(), provenance };
  try {
    const parsed = JSON.parse(result.stdout);
    const invalid = validateRuntimeResult(operation, parsed);
    if (invalid) throw new Error(invalid);
    return { ok: true, status: "completed", adapter: status, result: parsed, provenance: { ...provenance, completedAt: new Date().toISOString() } };
  } catch (error) {
    return { ok: false, status: "needs attention", adapter: status, error: `runtime returned malformed structured JSON: ${error.message}`, provenance };
  }
}

function capabilities() {
  const status = adapterStatus();
  if (status.mode !== "local-runtime") return { adapter: status, capabilities: null };
  const result = runOperation("capabilities", {}, 8000);
  return {
    adapter: {
      ...status,
      status: result.ok ? (status.exactVersionAvailable ? "connected" : "connected-version-mismatch") : "needs attention",
      capabilitiesVerified: result.ok,
    },
    capabilities: result.ok ? result.result : null,
    error: result.error || "",
    provenance: result.provenance || null,
  };
}

function validateRecord(record) {
  const shape = validateRecordShape(record);
  if (!shape.valid) return { ok: false, status: "invalid", validation: shape, adapter: adapterStatus() };
  const runtime = runOperation("validate", { record });
  if (!runtime.ok) return { ok: true, status: "manual-validated", validation: shape, adapter: runtime.adapter, manualReason: runtime.error };
  return { ok: true, status: runtime.adapter.exactVersionAvailable ? "runtime-validated" : "runtime-validated-version-mismatch", validation: shape, runtime: runtime.result, adapter: runtime.adapter, provenance: runtime.provenance };
}

function intakeRecord(clientId, answers, record = null) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(clientId || "")) return { ok: false, status: "invalid", error: "client_id must use schema-v2 slug format", adapter: adapterStatus() };
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return { ok: false, status: "invalid", error: "answers object required", adapter: adapterStatus() };
  return runOperation("intake", { client_id: clientId, answers, ...(record ? { record } : {}) });
}

function calculate(record, calculationRequest) {
  if (!calculationRequest || typeof calculationRequest !== "object" || Array.isArray(calculationRequest)) {
    return { ok: false, status: "invalid", error: "calculationRequest object required", adapter: adapterStatus() };
  }
  if (!calculationRequest.input || typeof calculationRequest.input !== "object" || Array.isArray(calculationRequest.input)) {
    return { ok: false, status: "invalid", error: "calculationRequest.input object required", adapter: adapterStatus() };
  }
  if (calculationRequest.input.client_id !== record.client_id) {
    return { ok: false, status: "invalid", error: "calculation input client_id does not match the selected client record", adapter: adapterStatus() };
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/.test(calculationRequest.calculation_id || "")) {
    return { ok: false, status: "invalid", error: "calculation_id must be a unique safe identifier", adapter: adapterStatus() };
  }
  return runOperation("calculate", { record, ...calculationRequest }, 10000);
}

function generateReport(record, options = {}) {
  const runtime = runOperation("report", { record, mode: options.mode || "consultant", kind: options.kind || "assessment" }, options.timeoutMs || 10000);
  if (!runtime.ok) return { ok: false, status: "manual-required", adapter: runtime.adapter, error: runtime.error, provenance: runtime.provenance || null };
  return { ok: true, status: runtime.adapter.exactVersionAvailable ? "runtime-report" : "runtime-report-version-mismatch", adapter: runtime.adapter, report: runtime.result, provenance: runtime.provenance };
}

module.exports = { adapterStatus, capabilities, runOperation, validateRecord, validateRecordShape, generateReport, intakeRecord, calculate, EXPECTED_VERSION, INTERFACE };
