const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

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

function modelInterfaceStatus() {
  return {
    inferenceAttempted: false,
    inferenceAvailable: false,
    status: "unavailable-under-no-spend-constraint",
    missingDependency: "A verified free/local model endpoint, or explicit authorization to use an existing paid model interface, is required before Marketing Powerhouse model inference can be claimed.",
  };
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
  return {
    adapter: "marketing-powerhouse",
    mode: runtimeExists ? "local-runtime+skills" : "instruction-guided-local",
    status: runtimeExists ? "configured" : versions.exactVersionAvailable ? "skills-loaded-runtime-missing" : "skills-loaded-version-mismatch",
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
      ? runtimeExists ? "Marketing Powerhouse 0.9.22 files are present and a runtime is configured; a capabilities call still must succeed before live integration is claimed." : "Marketing Powerhouse 0.9.22 skill files are loaded exactly, but no executable assessment/model runtime is configured; loaded instructions are guidance, not inference."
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

function assess(input = {}) {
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
      modelInference: "not executed; no verified authorized free/local model interface is configured for this environment",
      runtimeError: runtime?.error || "",
      executedAt: new Date().toISOString(),
    },
  };
}

module.exports = { adapterStatus, capabilities, runOperation, assess, deterministicSynthesis, validateEvidenceContract, validateSynthesisOutput, loadSkills, EXPECTED_VERSION, REQUIRED_SKILLS, WORKFLOW_CONTRACT_VERSION };
