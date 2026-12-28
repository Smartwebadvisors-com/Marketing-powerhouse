const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const http = require("http");
const https = require("https");
const dns = require("dns");
const net = require("net");

const EXPECTED_VERSION = "0.9.22";
const REQUIRED_SKILLS = ["source-intelligence", "brand-profile", "strategy", "local-services", "quality-review"];

function configuredPluginPath() {
  return process.env.MP_PLUGIN_PATH || process.env.MARKETING_POWERHOUSE_PLUGIN_PATH || "";
}

function pluginCandidates() {
  if (process.env.MP_DISABLE_DISCOVERY === "1") return [configuredPluginPath()].filter(Boolean);
  return [
    configuredPluginPath(),
    path.join(__dirname, "..", "vendor", "marketing-powerhouse"),
  ].filter(Boolean);
}

function runtimePath() {
  return process.env.MP_RUNTIME_PATH || "";
}

function runtimeArgs() {
  try {
    const parsed = JSON.parse(process.env.MP_RUNTIME_ARGS || "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function bundledPlugin() {
  const bundlePath = path.join(__dirname, "..", "src", "plugin-bundle.json");
  const bundle = readJson(bundlePath);
  if (!bundle || typeof bundle !== "object" || !bundle.documents) return null;
  return {
    kind: "bundle",
    root: "src/plugin-bundle.json",
    bundlePath,
    manifestPath: bundlePath,
    manifest: { name: "marketing-powerhouse", version: bundle.version || "unknown", bundled: true, source: bundle.source, commit: bundle.commit },
    bundle,
  };
}

function findPlugin() {
  for (const candidate of pluginCandidates()) {
    const manifestPath = path.join(candidate, "plugin.json");
    if (fs.existsSync(manifestPath)) return { kind: "directory", root: candidate, manifestPath, manifest: readJson(manifestPath) };
  }
  return bundledPlugin() || { root: "", manifestPath: "", manifest: null };
}

function frontMatter(text) {
  const match = String(text).match(/^---\n([\s\S]*?)\n---/);
  const out = {};
  if (!match) return out;
  match[1].split("\n").forEach((line) => {
    const index = line.indexOf(":");
    if (index > 0) out[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  });
  return out;
}

function skillRecord(id, text, fallbackHash = "") {
  const meta = frontMatter(text);
  return {
    id: meta.name || id,
    description: meta.description || "",
    sha256: crypto.createHash("sha256").update(text).digest("hex").slice(0, 16) || fallbackHash,
    loaded: true,
    executedInference: false,
  };
}

function loadSkills(plugin) {
  if (plugin?.kind === "bundle") {
    return Object.entries(plugin.bundle.documents).filter(([file]) => /^skills\/[^/]+\/SKILL\.md$/.test(file)).map(([file, doc]) => {
      const id = file.split("/")[1];
      return skillRecord(id, doc.text || "", doc.sha256 || "");
    }).sort((a, b) => a.id.localeCompare(b.id));
  }
  const root = plugin?.root || plugin;
  const skillsRoot = path.join(root, "skills");
  if (!root || !fs.existsSync(skillsRoot)) return [];
  return fs.readdirSync(skillsRoot).sort().map((name) => {
    const file = path.join(skillsRoot, name, "SKILL.md");
    if (!fs.existsSync(file)) return null;
    return skillRecord(name, fs.readFileSync(file, "utf8"));
  }).filter(Boolean);
}

function utilityInventory(plugin) {
  if (!plugin || plugin.kind !== "directory" || !plugin.root) return [];
  const utilities = [];
  function walk(dir) {
    if (utilities.length >= 20) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/scripts.*\.(py|js|cjs|mjs)$/.test(full)) {
        utilities.push({
          file: path.relative(plugin.root, full),
          sha256: crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex").slice(0, 16),
          applicableToAssessment: false,
          execution: "not run — utility is not part of the assessment evidence-to-recommendation contract",
        });
      }
      if (utilities.length >= 20) break;
    }
  }
  try { walk(path.join(plugin.root, "skills")); } catch {}
  return utilities;
}

function loopbackEndpoint(value) {
  try {
    const url = new URL(String(value || ""));
    const host = url.hostname.toLowerCase();
    if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) return null;
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function modelConfigPath() {
  return process.env.MP_MODEL_CONFIG_PATH || path.join(__dirname, "..", "data", "mp-local-model.json");
}

function storedModelConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(modelConfigPath(), "utf8"));
    return {
      endpoint: typeof parsed.endpoint === "string" ? parsed.endpoint : "",
      model: typeof parsed.model === "string" ? parsed.model : "",
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      source: "operator-selected-local-config",
    };
  } catch {
    return { endpoint: "", model: "", updatedAt: "", source: "" };
  }
}

function configuredModel() {
  const stored = storedModelConfig();
  const useStored = Boolean(stored.endpoint || stored.model);
  const rawEndpoint = useStored ? stored.endpoint : (process.env.MP_MODEL_ENDPOINT || "");
  const endpoint = loopbackEndpoint(rawEndpoint);
  const model = String(useStored ? stored.model : (process.env.MP_MODEL_NAME || "")).trim();
  return { rawEndpoint, endpoint, model, source: useStored ? stored.source || "operator-selected-local-config" : process.env.MP_MODEL_ENDPOINT ? "environment" : "none", timeoutMs: Math.max(100, Math.min(120000, Number(process.env.MP_MODEL_TIMEOUT_MS) || 30000)) };
}

function cloudBackedModelName(model) {
  return /(?:^|[:+/@._ -])cloud(?:$|[:+/@._ -])/i.test(String(model || "").trim());
}

function modelInterfaceStatus() {
  const config = configuredModel();
  if (!rawEndpointConfigured()) {
    return {
      inferenceAttempted: false,
      inferenceAvailable: false,
      status: "unverified-missing-local-model",
      missingDependency: "A verified authorized no-cost loopback model endpoint is missing. Use Discover local models or configure MP_MODEL_ENDPOINT to a local Ollama /api/generate or OpenAI-compatible /chat/completions URL and MP_MODEL_NAME to an already-installed local model; no download or external/private-data transmission is permitted.",
    };
  }
  if (!config.endpoint) {
    return {
      inferenceAttempted: false,
      inferenceAvailable: false,
      status: "rejected-non-loopback-endpoint",
      missingDependency: "MP_MODEL_ENDPOINT must use localhost, 127.0.0.1 or ::1 so private assessment data is never transmitted externally.",
    };
  }
  if (!config.model) {
    return {
      inferenceAttempted: false,
      inferenceAvailable: false,
      status: "unverified-missing-model-name",
      missingDependency: "MP_MODEL_NAME is required and must name an already-installed no-cost local model.",
    };
  }
  if (cloudBackedModelName(config.model)) {
    return {
      inferenceAttempted: false,
      inferenceAvailable: false,
      status: "rejected-cloud-backed-model",
      missingDependency: "The configured model name is marked as cloud-backed. Select an installed local model instead so private assessment evidence is never sent to a cloud provider.",
    };
  }
  return {
    inferenceAttempted: false,
    inferenceAvailable: true,
    status: "configured-unverified-local-model",
    interface: /\/chat\/completions\/?$/.test(new URL(config.endpoint).pathname) ? "local-openai-compatible-chat" : "local-ollama-generate",
    endpoint: config.endpoint,
    modelIdentifierSha256: crypto.createHash("sha256").update(config.model).digest("hex").slice(0, 12),
    timeoutMs: config.timeoutMs,
    missingDependency: "",
  };
}

function rawEndpointConfigured() {
  return Boolean(String(process.env.MP_MODEL_ENDPOINT || storedModelConfig().endpoint || "").trim());
}

function versionStatus(manifest) {
  const version = String(manifest?.version || "unknown");
  return {
    expectedVersion: EXPECTED_VERSION,
    packageVersion: version,
    exactVersionAvailable: version === EXPECTED_VERSION,
    dependencyNeeded: version === EXPECTED_VERSION ? "" : `Marketing Powerhouse ${EXPECTED_VERSION} plugin/runtime files; observed package is ${version}`,
  };
}

function adapterStatus() {
  const plugin = findPlugin();
  const runtime = runtimePath();
  const versions = versionStatus(plugin.manifest);
  if (!plugin.manifest) {
    return {
      adapter: "marketing-powerhouse",
      mode: "manual-handoff",
      status: "unconfigured",
      ...versions,
      loadedSkills: [],
      missingSkills: REQUIRED_SKILLS,
      executedInference: false,
      detail: "No authorized Marketing Powerhouse plugin directory was found. Set MP_PLUGIN_PATH to the authorized plugin directory and MP_RUNTIME_PATH to a JSON stdin/stdout runtime if one exists.",
      plainEnglish: `Marketing Powerhouse is not connected. The app needs the authorized ${EXPECTED_VERSION} plugin/runtime before it can claim real integration.`,
    };
  }
  const skills = loadSkills(plugin);
  const missingSkills = REQUIRED_SKILLS.filter((name) => !skills.some((skill) => skill.id === name));
  const runtimeExists = runtime && fs.existsSync(runtime);
  const localModel = modelInterfaceStatus();
  return {
    adapter: "marketing-powerhouse",
    mode: runtimeExists ? "local-runtime+skills" : localModel.inferenceAvailable ? "local-model+skills" : "instruction-guided-local",
    status: runtimeExists ? "configured" : localModel.inferenceAvailable ? "skills-loaded-model-configured-unverified" : versions.exactVersionAvailable ? "skills-loaded-runtime-missing" : "skills-loaded-version-mismatch",
    ...versions,
    pluginPath: plugin.root,
    runtimePath: runtimeExists ? runtime : "",
    loadedSkills: skills,
    missingSkills,
    supportedUtilities: utilityInventory(plugin),
    modelInterface: modelInterfaceStatus(),
    workflowLoaderVersion: `mp-workflow-loader-1+${WORKFLOW_CONTRACT_VERSION}`,
    executedInference: false,
    detail: runtimeExists
      ? `Plugin files loaded from ${plugin.root}; runtime configured at ${runtime}.`
      : plugin.kind === "bundle"
        ? "Authorized committed plugin instructions loaded from src/plugin-bundle.json; no executable Marketing Powerhouse runtime is configured, so workflow text is guidance rather than executed plugin inference."
        : `Plugin instructions loaded from ${plugin.root}; no executable Marketing Powerhouse runtime is configured, so workflow text is guidance rather than executed plugin inference.`,
    plainEnglish: versions.exactVersionAvailable
      ? runtimeExists
        ? "Marketing Powerhouse 0.9.22 files are present and a runtime is configured; a capabilities call still must succeed before live integration is claimed."
        : localModel.inferenceAvailable
          ? "Marketing Powerhouse 0.9.22 skill files are loaded exactly and a loopback local model is configured, but inference remains unverified until a real validated local call succeeds."
          : `Marketing Powerhouse 0.9.22 skill files are loaded exactly, but no verified loopback local model is configured; loaded instructions are guidance, not inference. ${localModel.missingDependency || ""}`
      : `Marketing Powerhouse files are present, but the package is ${versions.packageVersion}, not required ${EXPECTED_VERSION}. The app uses labeled local workflow guidance and does not claim exact integration.`,
  };
}

function runOperation(operation, payload = {}, timeoutMs = 10000) {
  const status = adapterStatus();
  const executable = runtimePath();
  if (!executable || !fs.existsSync(executable)) {
    return { ok: false, status: "manual-required", adapter: status, error: "No executable Marketing Powerhouse runtime configured." };
  }
  const started = new Date().toISOString();
  const result = spawnSync(executable, runtimeArgs(), {
    input: JSON.stringify({ operation, ...payload }),
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error) return { ok: false, status: "needs attention", adapter: status, error: String(result.error.message || result.error), provenance: { mode: "local-runtime", operation, started } };
  if (result.status !== 0) return { ok: false, status: "needs attention", adapter: status, error: (result.stderr || "runtime failed").trim(), provenance: { mode: "local-runtime", operation, started } };
  try {
    const parsed = JSON.parse(result.stdout);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("top-level JSON object required");
    return { ok: true, status: "completed", adapter: { ...status, executedInference: true }, result: parsed, provenance: { mode: "local-runtime", operation, started, completedAt: new Date().toISOString() } };
  } catch (error) {
    return { ok: false, status: "needs attention", adapter: status, error: `runtime returned invalid structured JSON: ${error.message}`, provenance: { mode: "local-runtime", operation, started } };
  }
}

function capabilities() {
  const status = adapterStatus();
  if (!status.runtimePath) {
    return {
      adapter: status,
      capabilities: {
        package: status.packageVersion,
        expectedVersion: status.expectedVersion,
        loadedSkills: status.loadedSkills,
        missingSkills: status.missingSkills,
        inferenceExecution: "not executed — no executable assessment runtime or verified authorized free/local model interface configured",
        modelInterface: status.modelInterface || modelInterfaceStatus(),
        supportedUtilities: status.supportedUtilities || [],
        localDeterministicSynthesis: true,
      },
    };
  }
  const result = runOperation("capabilities");
  const runtimeVersion = result.ok ? String(result.result.version || result.result.package_version || result.result.runtime_version || "unreported") : "unverified";
  return {
    adapter: result.ok ? { ...status, status: status.exactVersionAvailable ? "connected" : "connected-version-mismatch", executedInference: true, runtimeVersion } : { ...status, status: "needs attention", runtimeVersion },
    capabilities: result.ok ? result.result : null,
    error: result.error || "",
    provenance: result.provenance || null,
  };
}

const WORKFLOW_CONTRACT_VERSION = "mp-evidence-recommendation-v1";

function validateEvidenceContract(evidence) {
  const errors = [];
  if (!Array.isArray(evidence)) return { valid: false, errors: ["evidence must be an array"] };
  evidence.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) errors.push(`evidence[${index}] must be an object`);
    if (item?.extractionStatus === "observed" && !String(item.fact || "").trim()) errors.push(`observed evidence[${index}] requires fact text`);
    if (item?.extractionStatus === "observed" && !String(item.sourceUrl || item.url || "").trim()) errors.push(`observed evidence[${index}] requires a source reference`);
  });
  return { valid: errors.length === 0, errors: errors.slice(0, 10) };
}

function loadSkillTexts(plugin) {
  const skillsRoot = plugin?.kind === "directory" ? path.join(plugin.root, "skills") : "";
  return REQUIRED_SKILLS.map((id) => {
    let text = "";
    if (plugin?.kind === "bundle") text = plugin.bundle.documents?.[`skills/${id}/SKILL.md`]?.text || "";
    else if (skillsRoot) {
      const file = path.join(skillsRoot, id, "SKILL.md");
      if (fs.existsSync(file)) text = fs.readFileSync(file, "utf8");
    }
    return { id, loaded: Boolean(text), text: text.slice(0, 12000) };
  });
}

function extractJsonObject(text) {
  const cleaned = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try { return JSON.parse(cleaned); } catch {}
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
  throw new Error("model response did not contain a JSON object");
}

function evidenceForPrompt(evidence) {
  return (Array.isArray(evidence) ? evidence : []).slice(0, 80).map((item) => ({
    id: item.id,
    fact: item.fact || "",
    implication: item.implication || "",
    ownerQuestion: item.ownerQuestion || "",
    extractionStatus: item.extractionStatus || "unavailable",
    retrievalStatus: item.retrievalStatus || "",
    evidenceOrigin: item.evidenceOrigin || "",
    observedAt: item.observedAt || item.retrievedAt || "",
  }));
}

function inferencePrompt(input, skillTexts) {
  const skillInstructions = skillTexts.filter((item) => item.loaded).map((item) => `Skill ${item.id}:\n${item.text}`).join("\n\n");
  return `You are running the authorized Marketing Powerhouse assessment workflow locally. Use the skill instructions as review criteria, not as facts. Analyze only the evidence supplied below. Do not invent visits, findings, demand, lost sales, ROI, profitability, capacity or measurements. If evidence is missing, say what decision-relevant evidence is missing. Write plainly to the business owner. Exclude scores, technical readiness, provenance, setup status, sales notes and internal instructions.

Return only one JSON object with this exact shape:
{
  "workflowCoverage": [{"workflow":"source intelligence","skill":"source-intelligence","appliedChecks":["..."]},{"workflow":"brand and message clarity","skill":"brand-profile","appliedChecks":["..."]},{"workflow":"customer journey","skill":"strategy","appliedChecks":["..."]},{"workflow":"conversion and measurement","skill":"local-services","appliedChecks":["..."]},{"workflow":"quality review","skill":"quality-review","appliedChecks":["..."]}],
  "ownerSummary": "one concise owner-facing paragraph grounded only in evidence",
  "evidenceFindings": [{"text":"finding tied to evidence","evidenceIds":["evidence-id"]}],
  "recommendations": [{"title":"short action","description":"what to try","measure":"how to compare results without inventing a target","evidenceIds":["evidence-id"],"hypotheses":["clearly labeled hypothesis"]}]
}

Assessment type: ${input.assessmentType || "complimentary"}
Business context: ${JSON.stringify(input.organization || {})}
Evidence: ${JSON.stringify(evidenceForPrompt(input.evidence))}

Authorized skill instructions:
${skillInstructions}`;
}

function validateInferenceOutput(output, evidence) {
  const base = validateSynthesisOutput(output);
  const errors = [...base.errors];
  const evidenceIds = new Set((Array.isArray(evidence) ? evidence : []).map((item) => item.id).filter(Boolean));
  if (typeof output?.ownerSummary !== "string" || output.ownerSummary.trim().length < 20) errors.push("ownerSummary must be a concise string");
  if (!Array.isArray(output?.evidenceFindings)) errors.push("evidenceFindings must be an array");
  if (!Array.isArray(output?.recommendations)) errors.push("recommendations must be an array");
  (output?.evidenceFindings || []).slice(0, 10).forEach((item, index) => {
    if (!String(item?.text || "").trim()) errors.push(`evidenceFindings[${index}].text is required`);
    if (!Array.isArray(item?.evidenceIds) || !item.evidenceIds.length || item.evidenceIds.some((id) => !evidenceIds.has(id))) errors.push(`evidenceFindings[${index}] must reference supplied evidence IDs`);
  });
  (output?.recommendations || []).slice(0, 5).forEach((item, index) => {
    ["title", "description", "measure"].forEach((field) => { if (!String(item?.[field] || "").trim()) errors.push(`recommendations[${index}].${field} is required`); });
    if (!Array.isArray(item?.evidenceIds) || !item.evidenceIds.length || item.evidenceIds.some((id) => !evidenceIds.has(id))) errors.push(`recommendations[${index}] must reference supplied evidence IDs`);
    if (!Array.isArray(item?.hypotheses)) errors.push(`recommendations[${index}].hypotheses must be an array`);
  });
  const text = JSON.stringify(output);
  if (/guaranteed|guarantee|proven ROI|invented revenue|lost sales are certain/i.test(text)) errors.push("model output contains an unsupported certainty or ROI claim");
  return { valid: errors.length === 0, errors: [...new Set(errors)].slice(0, 12) };
}

function normalizedInferenceOutput(output, input, modelResult, status) {
  const loaded = new Set((status.loadedSkills || []).map((skill) => skill.id));
  return {
    contractVersion: WORKFLOW_CONTRACT_VERSION,
    workflowLoaderVersion: `mp-workflow-loader-1+${WORKFLOW_CONTRACT_VERSION}`,
    workflowBasis: "real loopback model inference using authorized Marketing Powerhouse skill instructions; output validated against supplied evidence IDs",
    workflowCoverage: (output.workflowCoverage || []).map((item) => ({
      workflow: String(item.workflow || ""),
      skill: String(item.skill || ""),
      skillLoaded: loaded.has(item.skill),
      inferenceExecuted: true,
      appliedChecks: Array.isArray(item.appliedChecks) ? item.appliedChecks.map(String).slice(0, 8) : [],
    })),
    ownerSummary: String(output.ownerSummary || "").trim(),
    evidenceFindings: (output.evidenceFindings || []).slice(0, 6).map((item) => ({ text: String(item.text || "").trim(), evidenceIds: item.evidenceIds.map(String) })),
    recommendations: (output.recommendations || []).slice(0, 3).map((item) => ({
      title: String(item.title || "").trim(),
      description: String(item.description || "").trim(),
      measure: String(item.measure || "").trim(),
      evidenceIds: item.evidenceIds.map(String),
      hypotheses: item.hypotheses.map(String).slice(0, 4),
    })),
    localModel: {
      interface: modelResult.interface || "local-model",
      modelName: modelResult.model || configuredModel().model,
      modelVersion: "not reported by local interface",
      modelIdentifierSha256: crypto.createHash("sha256").update(String(modelResult.model || configuredModel().model)).digest("hex").slice(0, 12),
      endpoint: "loopback endpoint (redacted)",
      skillsUsed: REQUIRED_SKILLS.filter((id) => loaded.has(id)),
    },
    sourceIntelligence: deterministicSynthesis(input).sourceIntelligence,
    qualityGate: {
      falseVisitClaimsAllowed: false,
      privateSalesNotesAllowedInClientOutput: false,
      paddingAllowed: false,
      evidenceIdsValidated: true,
    },
  };
}

function isLoopbackAddress(address) {
  if (net.isIPv4(address)) return address.split(".").map(Number)[0] === 127;
  return address === "::1" || /^::ffff:127\./i.test(address);
}

function loopbackLookup(hostname, options, callback) {
  const normalizedHost = String(hostname || "").replace(/^\[|\]$/g, "");
  const respond = (addresses) => {
    if (!addresses.length || addresses.some((entry) => !isLoopbackAddress(entry.address))) {
      callback(new Error("configured model host does not resolve exclusively to loopback"));
      return;
    }
    const requestedFamily = options && (options.family === 4 || options.family === 6) ? options.family : 0;
    const matching = requestedFamily ? addresses.filter((entry) => entry.family === requestedFamily) : addresses;
    if (!matching.length) {
      callback(new Error("configured model host has no loopback address for the requested IP family"));
      return;
    }
    if (options && options.all) {
      callback(null, matching);
      return;
    }
    callback(null, matching[0].address, matching[0].family);
  };
  if (net.isIP(normalizedHost)) {
    respond([{ address: normalizedHost, family: net.isIP(normalizedHost) }]);
    return;
  }
  dns.lookup(normalizedHost, { all: true, verbatim: true }, (error, addresses) => {
    if (error) {
      callback(error);
      return;
    }
    respond(addresses);
  });
}

function postJson(endpoint, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint);
    const client = url.protocol === "https:" ? https : http;
    const req = client.request({
      method: "POST",
      lookup: loopbackLookup,
      hostname: url.hostname,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "Connection": "close" },
      timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      let ended = false;
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        ended = true;
        resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") });
      });
      res.on("error", reject);
      res.on("close", () => {
        if (!ended) reject(new Error("local model response closed before completion"));
      });
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("local model request timed out"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function runLocalModelInference(input, status, timeoutMs = 30000) {
  const modelStatus = modelInterfaceStatus();
  if (!modelStatus.inferenceAvailable) {
    return { ok: false, status: modelStatus.status, error: modelStatus.missingDependency, modelInterface: modelStatus };
  }
  const config = configuredModel();
  const plugin = findPlugin();
  const skillTexts = loadSkillTexts(plugin);
  const missingSkills = REQUIRED_SKILLS.filter((id) => !skillTexts.some((item) => item.id === id && item.loaded));
  if (missingSkills.length) {
    return { ok: false, status: "missing-required-skills", error: `Required skill instructions missing for local inference: ${missingSkills.join(", ")}`, modelInterface: modelStatus };
  }
  const started = new Date().toISOString();
  const isChat = /\/chat\/completions\/?$/.test(new URL(config.endpoint).pathname);
  let envelope;
  try {
    const requestBody = JSON.stringify(isChat ? {
      model: config.model,
      messages: [
        { role: "system", content: "Return only valid JSON matching the requested schema. Never invent facts." },
        { role: "user", content: inferencePrompt(input, skillTexts) },
      ],
      temperature: 0.1,
      response_format: { type: "json_object" },
    } : {
      model: config.model,
      prompt: inferencePrompt(input, skillTexts),
      stream: false,
      format: "json",
      options: { temperature: 0.1 },
    });
    const response = await postJson(config.endpoint, requestBody, Math.min(timeoutMs, config.timeoutMs));
    const text = response.text;
    if (response.status < 200 || response.status >= 300) throw new Error(`local model endpoint returned HTTP ${response.status}: ${text.slice(0, 240)}`);
    const parsedEnvelope = JSON.parse(text);
    envelope = {
      ok: true,
      text: isChat ? parsedEnvelope.choices?.[0]?.message?.content : parsedEnvelope.response,
      model: parsedEnvelope.model || config.model,
      interface: isChat ? "local-openai-compatible-chat" : "local-ollama-generate",
    };
    if (typeof envelope.text !== "string" || !envelope.text.trim()) throw new Error("local model returned no text content");
  } catch (error) {
    const timedOut = error && (error.name === "AbortError" || /aborted|timed out|timeout/i.test(String(error.message || error)));
    return { ok: false, status: timedOut ? "local-model-timeout" : "local-model-error", error: timedOut ? "local model request timed out" : String(error.message || error), modelInterface: { ...modelStatus, inferenceAttempted: true }, provenance: { mode: "local-model", started } };
  }
  let parsed;
  try { parsed = extractJsonObject(envelope.text); } catch (error) {
    return { ok: false, status: "malformed-model-output", error: error.message, modelInterface: { ...modelStatus, inferenceAttempted: true }, provenance: { mode: "local-model", started } };
  }
  const validation = validateInferenceOutput(parsed, input.evidence || []);
  if (!validation.valid) {
    return { ok: false, status: "invalid-model-output", error: validation.errors.join("; "), validation, modelInterface: { ...modelStatus, inferenceAttempted: true }, provenance: { mode: "local-model", started } };
  }
  return {
    ok: true,
    status: "local-model-inference-executed",
    output: normalizedInferenceOutput(parsed, input, envelope, status),
    validation,
    modelInterface: { ...modelStatus, inferenceAttempted: true, status: "executed-local-loopback-model" },
    provenance: {
      mode: "local-model-loopback",
      started,
      completedAt: new Date().toISOString(),
      endpoint: "loopback endpoint (redacted)",
      modelIdentifierSha256: crypto.createHash("sha256").update(String(envelope.model || config.model)).digest("hex").slice(0, 12),
      skillsUsed: REQUIRED_SKILLS,
      evidenceIds: (input.evidence || []).map((item) => item.id).filter(Boolean).slice(0, 80),
    },
  };
}

function getJson(endpoint, timeoutMs = 1200) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint);
    const client = url.protocol === "https:" ? https : http;
    const req = client.request({
      method: "GET",
      lookup: loopbackLookup,
      hostname: url.hostname,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      headers: { "Accept": "application/json", "Connection": "close" },
      timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      let ended = false;
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        ended = true;
        resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") });
      });
      res.on("error", reject);
      res.on("close", () => {
        if (!ended) reject(new Error("local discovery response closed before completion"));
      });
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("local discovery probe timed out"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end();
  });
}

function errorText(error) {
  return String(error?.code || error?.message || error || "unavailable").slice(0, 160);
}

function normalizeOllamaModels(parsed) {
  return (Array.isArray(parsed?.models) ? parsed.models : []).slice(0, 30).map((item) => ({
    name: String(item.name || item.model || "").trim(),
    sizeBytes: Number(item.size) || null,
    digestSha256: crypto.createHash("sha256").update(String(item.digest || item.name || "")).digest("hex").slice(0, 12),
    details: item.details ? { family: item.details.family || "", parameterSize: item.details.parameter_size || "", quantization: item.details.quantization_level || "" } : {},
    cloudBacked: cloudBackedModelName(item.name || item.model || ""),
  })).filter((item) => item.name);
}

function normalizeOpenAiModels(parsed) {
  return (Array.isArray(parsed?.data) ? parsed.data : []).slice(0, 30).map((item) => ({
    name: String(item.id || "").trim(),
    sizeBytes: null,
    digestSha256: crypto.createHash("sha256").update(String(item.id || "")).digest("hex").slice(0, 12),
    details: {},
    cloudBacked: cloudBackedModelName(item.id || ""),
  })).filter((item) => item.name);
}

async function probeLoopbackCandidate(candidate) {
  const started = new Date().toISOString();
  try {
    const response = await getJson(candidate.probeUrl, candidate.timeoutMs || 1200);
    if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
    const parsed = JSON.parse(response.text || "{}");
    const models = candidate.kind === "ollama" ? normalizeOllamaModels(parsed) : normalizeOpenAiModels(parsed);
    const localModels = models.filter((item) => !item.cloudBacked);
    return {
      ...candidate,
      reachable: true,
      status: localModels.length ? "models-available" : models.length ? "reachable-only-cloud-backed-models" : "reachable-no-models-installed",
      models,
      started,
      error: "",
    };
  } catch (error) {
    return { ...candidate, reachable: false, status: "not reachable", models: [], started, error: errorText(error) };
  }
}

function discoveryCandidates() {
  const candidates = [
    { id: "ollama-default", kind: "ollama", label: "Ollama on this computer", probeUrl: "http://127.0.0.1:11434/api/tags", inferenceEndpoint: "http://127.0.0.1:11434/api/generate" },
    { id: "lmstudio-default", kind: "openai-compatible", label: "LM Studio/OpenAI-compatible server", probeUrl: "http://127.0.0.1:1234/v1/models", inferenceEndpoint: "http://127.0.0.1:1234/v1/chat/completions" },
    { id: "gpt4all-default", kind: "openai-compatible", label: "GPT4All/OpenAI-compatible server", probeUrl: "http://127.0.0.1:4891/v1/models", inferenceEndpoint: "http://127.0.0.1:4891/v1/chat/completions" },
  ];
  const configured = configuredModel();
  const endpointSources = [];
  if (configured.endpoint) endpointSources.push({ endpoint: configured.endpoint, idPrefix: "configured", labelPrefix: "Configured" });
  const environmentEndpoint = loopbackEndpoint(process.env.MP_MODEL_ENDPOINT || "");
  if (environmentEndpoint && environmentEndpoint !== configured.endpoint) endpointSources.push({ endpoint: environmentEndpoint, idPrefix: "environment", labelPrefix: "Environment" });
  endpointSources.slice(0, 2).reverse().forEach((source) => {
    if (candidates.some((item) => item.inferenceEndpoint === source.endpoint)) return;
    try {
      const url = new URL(source.endpoint);
      if (/\/api\/generate\/?$/.test(url.pathname)) {
        const probe = new URL(url.toString());
        probe.pathname = "/api/tags";
        candidates.unshift({ id: `${source.idPrefix}-ollama`, kind: "ollama", label: `${source.labelPrefix} Ollama endpoint`, probeUrl: probe.toString(), inferenceEndpoint: source.endpoint });
      } else if (/\/chat\/completions\/?$/.test(url.pathname)) {
        const probe = new URL(url.toString());
        probe.pathname = probe.pathname.replace(/\/chat\/completions\/?$/, "/models");
        candidates.unshift({ id: `${source.idPrefix}-openai-compatible`, kind: "openai-compatible", label: `${source.labelPrefix} OpenAI-compatible endpoint`, probeUrl: probe.toString(), inferenceEndpoint: source.endpoint });
      }
    } catch {}
  });
  return candidates.slice(0, 6);
}

function proposedModelSetup() {
  return {
    approvedDownloadPerformed: false,
    exactNextStep: "If Larry approves the download, install/start Ollama locally, run `ollama pull qwen2.5:7b-instruct`, start the Ollama loopback server, run discovery again, select the model, then run the benign connection check and a fictional assessment.",
    proposedModel: {
      name: "qwen2.5:7b-instruct",
      downloadSize: "4.7 GB model download reported by the Ollama model library",
      license: "Apache License 2.0",
      hardware: "CPU-only is possible; practically plan for at least 8 GB free RAM, with 16 GB recommended. A compatible GPU can reduce latency but is not required.",
      approvalNeeded: "Larry must approve the Ollama installer/download and the 4.7 GB model download before either is installed.",
      installerSize: "Ollama installer size varies by Windows release and was not downloaded or verified here.",
    },
  };
}

async function discoverLocalModels() {
  const candidates = await Promise.all(discoveryCandidates().map((candidate) => probeLoopbackCandidate(candidate)));
  const configured = configuredModel();
  return {
    ok: candidates.some((item) => item.reachable && item.models.some((model) => !model.cloudBacked)),
    status: candidates.some((item) => item.reachable && item.models.some((model) => !model.cloudBacked)) ? "local-models-discovered" : candidates.some((item) => item.reachable) ? "server-reachable-no-local-models" : "no-local-model-server-discovered",
    scannedAt: new Date().toISOString(),
    scope: "loopback-only; checked a small allowlist of standard local model ports and any configured loopback endpoint; no download or external request",
    configured: {
      endpointConfigured: Boolean(configured.rawEndpoint),
      endpointValidLoopback: Boolean(configured.endpoint),
      modelConfigured: Boolean(configured.model),
      source: configured.source || "none",
    },
    candidates,
    availableModels: candidates.flatMap((candidate) => candidate.models.filter((model) => !model.cloudBacked).map((model) => ({ ...model, candidateId: candidate.id, candidateLabel: candidate.label, inferenceEndpoint: candidate.inferenceEndpoint }))).slice(0, 50),
    setup: proposedModelSetup(),
  };
}

function validateModelSelection(input) {
  const endpoint = loopbackEndpoint(input?.endpoint || "");
  const model = String(input?.model || "").trim();
  const errors = [];
  if (!endpoint) errors.push("endpoint must be a loopback Ollama /api/generate or OpenAI-compatible /chat/completions URL");
  else if (!/\/(api\/generate|v1\/chat\/completions|chat\/completions)\/?$/.test(new URL(endpoint).pathname)) errors.push("endpoint path must be /api/generate or /chat/completions");
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/+@ -]{0,119}$/.test(model)) errors.push("model must be a simple installed local model identifier");
  else if (cloudBackedModelName(model)) errors.push("cloud-backed models are not eligible because inference must remain local");
  return { valid: errors.length === 0, errors, endpoint, model };
}

async function selectLocalModel(input = {}) {
  const validation = validateModelSelection(input);
  if (!validation.valid) return { ok: false, status: "invalid-model-selection", errors: validation.errors };
  const discovery = await discoverLocalModels();
  const match = discovery.availableModels.find((item) => item.inferenceEndpoint === validation.endpoint && item.name === validation.model);
  if (!match) {
    return { ok: false, status: "selected-model-not-found", error: "The selected model was not reported by that loopback server during discovery. No configuration was saved.", validation, discovery };
  }
  const record = { endpoint: validation.endpoint, model: validation.model, updatedAt: new Date().toISOString(), selectedFrom: match.candidateLabel };
  const file = modelConfigPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(record, null, 2));
  fs.renameSync(tmp, file);
  process.env.MP_MODEL_ENDPOINT = validation.endpoint;
  process.env.MP_MODEL_NAME = validation.model;
  return {
    ok: true,
    status: "local-model-selected",
    detail: "Loopback model selection saved locally. Run the benign connection check, then generate a fictional assessment; assessment output still must pass schema and evidence validation.",
    selection: { endpoint: validation.endpoint, model: validation.model, modelIdentifierSha256: crypto.createHash("sha256").update(validation.model).digest("hex").slice(0, 12), source: "operator-selected-local-config" },
    modelInterface: modelInterfaceStatus(),
  };
}

async function checkModelConnection(timeoutMs = 8000) {
  const modelStatus = modelInterfaceStatus();
  if (!modelStatus.inferenceAvailable) {
    return { ok: false, status: modelStatus.status, error: modelStatus.missingDependency, modelInterface: modelStatus };
  }
  const config = configuredModel();
  const isChat = /\/chat\/completions\/?$/.test(new URL(config.endpoint).pathname);
  const started = new Date().toISOString();
  try {
    const requestBody = JSON.stringify(isChat ? {
      model: config.model,
      messages: [{ role: "user", content: "Connection check only. Reply with the JSON object {\"ok\":true}." }],
      temperature: 0,
    } : {
      model: config.model,
      prompt: "Connection check only. Reply with the JSON object {\"ok\":true}.",
      stream: false,
      options: { temperature: 0 },
    });
    const response = await postJson(config.endpoint, requestBody, Math.min(timeoutMs, config.timeoutMs));
    if (response.status < 200 || response.status >= 300) throw new Error(`local model endpoint returned HTTP ${response.status}: ${response.text.slice(0, 180)}`);
    const parsed = JSON.parse(response.text);
    const text = isChat ? parsed.choices?.[0]?.message?.content : parsed.response;
    if (typeof text !== "string" || !text.trim()) throw new Error("local model connection check returned no text content");
    return {
      ok: true,
      status: "local-model-connection-ok",
      detail: "Loopback model connection answered a benign JSON-only check. No client evidence was sent; assessment inference still must pass schema and evidence validation before use.",
      modelInterface: { ...modelStatus, inferenceAttempted: true, status: "connection-check-ok" },
      provenance: {
        mode: "loopback-connection-check",
        started,
        completedAt: new Date().toISOString(),
        endpoint: "loopback endpoint (redacted)",
        modelIdentifierSha256: crypto.createHash("sha256").update(String(parsed.model || config.model)).digest("hex").slice(0, 12),
        privateDataTransmitted: false,
      },
    };
  } catch (error) {
    const timedOut = error && (/aborted|timed out|timeout/i.test(String(error.message || error)));
    return {
      ok: false,
      status: timedOut ? "local-model-timeout" : "local-model-connection-failed",
      error: timedOut ? "local model connection check timed out" : String(error.message || error),
      modelInterface: { ...modelStatus, inferenceAttempted: true },
      provenance: { mode: "loopback-connection-check", started, endpoint: "loopback endpoint (redacted)", privateDataTransmitted: false },
    };
  }
}

function validateSynthesisOutput(output) {
  const errors = [];
  if (!output || typeof output !== "object" || Array.isArray(output)) errors.push("synthesis output must be an object");
  if (!Array.isArray(output?.workflowCoverage) || output.workflowCoverage.length < 5) errors.push("workflowCoverage must cover the five required workflows");
  (output?.workflowCoverage || []).forEach((item, index) => {
    if (!item.workflow || !item.skill || !Array.isArray(item.appliedChecks)) errors.push(`workflowCoverage[${index}] is incomplete`);
  });
  return { valid: errors.length === 0, errors };
}

function deterministicSynthesis(input = {}) {
  const evidence = Array.isArray(input.evidence) ? input.evidence : [];
  const counts = evidence.reduce((acc, item) => {
    const key = item.extractionStatus || "unavailable";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const observed = evidence.filter((item) => item.extractionStatus === "observed");
  const conversionEvidence = observed.filter((item) => /contact|estimate|quote|booking|form|call|request/i.test(`${item.fact || ""} ${item.implication || ""}`));
  const loaded = new Set((adapterStatus().loadedSkills || []).map((skill) => skill.id));
  const workflow = (name, skill, appliedChecks) => ({ workflow: name, skill, skillLoaded: loaded.has(skill), inferenceExecuted: false, appliedChecks });
  return {
    contractVersion: WORKFLOW_CONTRACT_VERSION,
    workflowLoaderVersion: `mp-workflow-loader-1+${WORKFLOW_CONTRACT_VERSION}`,
    workflowBasis: "loaded Marketing Powerhouse skill instructions applied by Smart Web Advisors deterministic local code; not plugin runtime inference",
    workflowCoverage: [
      workflow("source intelligence", "source-intelligence", ["source dates", "retrieval status", "coverage limits", "no false visit claims"]),
      workflow("brand and message clarity", "brand-profile", ["client isolation", "unverified claims excluded", "plain-language message clarity"]),
      workflow("customer journey", "strategy", ["customer next step", "buying friction", "decision question"]),
      workflow("conversion and measurement", "local-services", ["qualified inquiry baseline", "CTA clarity", "no fabricated demand"]),
      workflow("quality review", "quality-review", ["no padding", "evidence labels", "private note exclusion"]),
    ],
    sourceIntelligence: {
      coverage: counts,
      successfulRetrievals: evidence.filter((item) => item.retrievalStatus === "retrieved").length,
      fixtureItems: evidence.filter((item) => item.evidenceOrigin === "fixture").length,
      accessLimitations: evidence.map((item) => item.gaps).filter(Boolean).slice(0, 5),
    },
    brandAndMessage: {
      clarityFindings: observed.filter((item) => /explains|clear|visible|specific/i.test(item.fact || "")).map((item) => item.fact).slice(0, 3),
      unverifiedClaimsExcluded: true,
    },
    customerJourneyAndConversion: {
      conversionPathFindings: conversionEvidence.map((item) => item.fact).slice(0, 3),
      measurementRule: "Compare qualified inquiries with a prior 30-day baseline; do not infer causality without tracking.",
    },
    qualityGate: {
      falseVisitClaimsAllowed: false,
      privateSalesNotesAllowedInClientOutput: false,
      paddingAllowed: false,
    },
  };
}

async function assess(input = {}) {
  const status = adapterStatus();
  const evidenceValidation = validateEvidenceContract(input.evidence || []);
  if (!evidenceValidation.valid) {
    return { mode: "invalid-input", executedInference: false, adapter: status, error: evidenceValidation.errors.join("; "), validation: evidenceValidation };
  }
  const runtime = status.runtimePath ? runOperation("assess", input) : null;
  if (runtime?.ok) {
    const outputValidation = validateSynthesisOutput(runtime.result);
    if (!outputValidation.valid) {
      return { mode: "invalid-runtime-output", executedInference: false, adapter: status, error: outputValidation.errors.join("; "), validation: outputValidation, provenance: runtime.provenance };
    }
    return {
      mode: "real-runtime",
      executedInference: true,
      adapter: runtime.adapter,
      output: runtime.result,
      provenance: runtime.provenance,
    };
  }
  const localInference = runtime ? null : await runLocalModelInference(input, status);
  if (localInference?.ok) {
    return {
      mode: "real-local-model-inference",
      executedInference: true,
      adapter: { ...status, executedInference: true, status: "real-local-model-inference-executed", modelInterface: localInference.modelInterface },
      output: localInference.output,
      validation: { input: evidenceValidation, output: localInference.validation },
      provenance: localInference.provenance,
    };
  }
  const output = deterministicSynthesis(input);
  const outputValidation = validateSynthesisOutput(output);
  return {
    mode: status.mode,
    executedInference: false,
    adapter: status,
    output,
    validation: { input: evidenceValidation, output: outputValidation },
    provenance: {
      mode: status.mode,
      contractVersion: WORKFLOW_CONTRACT_VERSION,
      packageVersion: status.packageVersion,
      expectedVersion: status.expectedVersion,
      skillLoading: status.loadedSkills.length ? "real skill files loaded and hashed" : "no skill files loaded",
      modelInference: localInference?.error ? `not executed — ${localInference.status}: ${localInference.error}` : "not executed; no verified authorized free/local model interface is configured for this environment",
      modelInterface: localInference?.modelInterface || modelInterfaceStatus(),
      runtimeError: runtime?.error || "",
      executedAt: new Date().toISOString(),
    },
  };
}

module.exports = { adapterStatus, capabilities, runOperation, assess, checkModelConnection, discoverLocalModels, selectLocalModel, deterministicSynthesis, validateEvidenceContract, validateSynthesisOutput, validateInferenceOutput, loadSkills, runLocalModelInference, EXPECTED_VERSION, REQUIRED_SKILLS, WORKFLOW_CONTRACT_VERSION };
