// Creative Studio: deterministic production, asset lineage, QA evidence, and fleet-owned generation.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { spawn } = require("child_process");
const {
  validateUploadedImage,
  compileFleetPrompt,
  getImageFleetStatus,
  runOnWorker,
  findStoredImageFile,
  parseImageMeta,
} = require("./imageFleet");

const PLUGIN_ROOT = path.join(__dirname, "..", "vendor", "swa-creative-studio", "plugin-source");
const SCRIPT_DIR = path.join(PLUGIN_ROOT, "skills", "creative-director", "scripts");
const EVAL_DIR = path.join(PLUGIN_ROOT, "evaluation");
const TENANT_ID = "default";
const IMAGE_KINDS = new Set(["source", "logo", "mask", "generated-candidate"]);
const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;
const REVIEW_STATUSES = new Set(["PASS", "FAIL", "REVIEW", "NOT VERIFIED"]);

function now() {
  return new Date().toISOString();
}

function id(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function dataDir() {
  const studioData = process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
  return path.dirname(studioData);
}

function creativeRoot() {
  return process.env.CREATIVE_STUDIO_ROOT || path.join(dataDir(), "creative-studio");
}

function workspacesRoot() {
  return path.join(creativeRoot(), "workspaces");
}

function storeFile() {
  return path.join(creativeRoot(), "creative-store.json");
}

function emptyStore() {
  return { version: 1, jobs: [] };
}

function readStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(storeFile(), "utf8"));
    return {
      version: 1,
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(store) {
  fs.mkdirSync(creativeRoot(), { recursive: true });
  const tmp = `${storeFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, jobs: store.jobs || [] }, null, 2));
  fs.renameSync(tmp, storeFile());
}

let writeQueue = Promise.resolve();
function updateStore(mutator) {
  const run = writeQueue.then(async () => {
    const store = readStore();
    const result = await mutator(store);
    writeStore(store);
    return result;
  });
  writeQueue = run.catch(() => {});
  return run;
}

function readStudio() {
  try {
    return JSON.parse(fs.readFileSync(process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json"), "utf8"));
  } catch {
    return {};
  }
}

function readCampaigns() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir(), "campaigns.json"), "utf8"));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeCampaigns(list) {
  const file = path.join(dataDir(), "campaigns.json");
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, file);
}

function findClient(clientId) {
  const clients = Array.isArray(readStudio().clients) ? readStudio().clients : [];
  return clients.find((c) => c && c.id === clientId) || null;
}

function findCampaign(campaignId) {
  return readCampaigns().find((c) => c && c.id === campaignId) || null;
}

function scopeSlug(prefix, value) {
  return `${prefix}-${crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 16)}`;
}

function jobScope(job) {
  return {
    client: scopeSlug("client", job.clientId),
    job: scopeSlug("job", job.id),
  };
}

function jobRoot(job) {
  const scope = jobScope(job);
  return path.join(workspacesRoot(), scope.client, scope.job);
}

function ensureJobWorkspace(job) {
  const root = jobRoot(job);
  for (const sub of ["imports", "revisions", "specs", "proofs"]) {
    fs.mkdirSync(path.join(root, sub), { recursive: true });
  }
  return root;
}

function assertInside(root, candidate) {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(candidate);
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error("unsafe path outside creative workspace");
  }
  return resolved;
}

function fullJobPath(job, relPath) {
  if (typeof relPath !== "string" || relPath.includes("\\") || relPath.includes(":") || path.isAbsolute(relPath)) {
    throw new Error("invalid workspace path");
  }
  const parts = relPath.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) throw new Error("invalid workspace path");
  return assertInside(jobRoot(job), path.join(jobRoot(job), relPath));
}

function normalizeRights(input, fallbackStatus = "pending") {
  const rights = input && typeof input === "object" ? input : {};
  const status = ["approved", "pending", "restricted", "denied"].includes(rights.status) ? rights.status : fallbackStatus;
  return {
    status,
    approvedUses: Array.isArray(rights.approvedUses) ? rights.approvedUses.map(String).filter(Boolean).slice(0, 30) : [],
    expires: typeof rights.expires === "string" ? rights.expires : null,
    evidenceFileId: typeof rights.evidenceFileId === "string" ? rights.evidenceFileId : null,
  };
}

function publicJob(job) {
  if (!job) return null;
  return JSON.parse(JSON.stringify(job));
}

function findJob(store, jobId) {
  return (store.jobs || []).find((job) => job && job.id === jobId && job.tenantId === TENANT_ID) || null;
}

function findFile(job, fileId) {
  return (job.files || []).find((file) => file && file.id === fileId) || null;
}

function sanitizeFilename(filename, fallbackExt) {
  const base = path.basename(String(filename || "asset"));
  const clean = base.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90) || `asset${fallbackExt}`;
  return clean;
}

function registerFile(job, details) {
  const abs = fullJobPath(job, details.relPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error("file missing inside creative workspace");
  const stat = fs.statSync(abs);
  const file = {
    id: details.id || id("file"),
    kind: details.kind,
    label: String(details.label || details.kind || "asset"),
    filename: details.filename || path.basename(details.relPath),
    relPath: details.relPath,
    sha256: sha256File(abs),
    sizeBytes: stat.size,
    mimeType: details.mimeType || "application/octet-stream",
    width: details.width || null,
    height: details.height || null,
    createdAt: now(),
    operation: details.operation || "import",
    parentFileId: details.parentFileId || null,
    immutable: details.immutable !== false,
    rights: normalizeRights(details.rights, details.kind === "generated-candidate" ? "pending" : "approved"),
    provenance: {
      source: String(details.source || "operator-upload"),
      tool: String(details.tool || "marketing-powerhouse-creative-studio"),
      humanContributions: String(details.humanContributions || "Operator selected, reviewed, and approved asset use."),
      model: details.model || null,
      lane: details.lane || null,
      seed: details.seed === undefined ? null : details.seed,
      paid: Boolean(details.paid),
    },
  };
  job.files.unshift(file);
  return file;
}

function decodeBase64Payload(payload) {
  const raw = String(payload || "").trim();
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw);
  const base64 = match ? match[2].replace(/\s+/g, "") : raw.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) throw new Error("invalid base64 payload");
  const buffer = Buffer.from(base64, "base64");
  if (!buffer.length) throw new Error("empty file payload");
  if (buffer.length > MAX_UPLOAD_BYTES) throw new Error("file exceeds the 16 MB limit");
  return { buffer, declaredMime: match ? match[1].toLowerCase() : "" };
}

function validateFontUpload(buffer, filename) {
  const ext = path.extname(String(filename || "")).toLowerCase();
  const ttf = buffer.length > 4 && buffer[0] === 0 && buffer[1] === 1 && buffer[2] === 0 && buffer[3] === 0;
  const otf = buffer.length > 4 && buffer.slice(0, 4).toString("latin1") === "OTTO";
  if (![".ttf", ".otf"].includes(ext) || (!ttf && !otf)) {
    throw new Error("font must be a valid TTF or OTF file");
  }
  return { ext, mimeType: ext === ".ttf" ? "font/ttf" : "font/otf" };
}

function pythonExecutable() {
  return process.env.CREATIVE_PYTHON || "python3";
}

function runPython(script, args, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonExecutable(), [script, ...args], {
      cwd: SCRIPT_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("creative worker timed out"));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.length > 1024 * 1024) stdout = stdout.slice(-1024 * 1024);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.length > 256 * 1024) stderr = stderr.slice(-256 * 1024);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const output = `${stdout}\n${stderr}`.trim();
      const line = stdout.trim().split("\n").filter(Boolean).pop() || "{}";
      try {
        const parsed = JSON.parse(line);
        if (code !== 0 && code !== 1) {
          reject(new Error(output.split("\n").filter(Boolean).pop() || `creative worker exited ${code}`));
          return;
        }
        resolve(parsed);
        return;
      } catch {
        if (code !== 0) {
          reject(new Error(output.split("\n").filter(Boolean).pop() || `creative worker exited ${code}`));
          return;
        }
        reject(new Error(`creative worker returned non-JSON output: ${line.slice(0, 180)}`));
      }
    });
  });
}

function studioImageArgs(job, commandArgs) {
  const scope = jobScope(job);
  return ["--job", workspacesRoot(), scope.client, scope.job, ...commandArgs];
}

function runStudioImage(job, commandArgs, timeoutMs = 30000) {
  return runPython(path.join(SCRIPT_DIR, "studio_image.py"), studioImageArgs(job, commandArgs), timeoutMs);
}

function runJobAssets(job, use) {
  const scope = jobScope(job);
  return runPython(path.join(SCRIPT_DIR, "job_assets.py"), [workspacesRoot(), scope.client, scope.job, use], 15000);
}

function runTextMeasure(job, specRel) {
  const scope = jobScope(job);
  return runPython(path.join(__dirname, "creative_text_measure.py"), [workspacesRoot(), scope.client, scope.job, specRel], 15000);
}

function requireImageFile(job, fileId, label) {
  const file = findFile(job, fileId);
  if (!file) {
    const err = new Error(`${label} not found in this creative job`);
    err.status = 404;
    throw err;
  }
  if (!String(file.mimeType || "").startsWith("image/")) {
    const err = new Error(`${label} must be an image`);
    err.status = 400;
    throw err;
  }
  return file;
}

function ensureDefaultFont(job) {
  const existing = (job.files || []).find((file) => file.kind === "font" && file.label === "DejaVu Sans Bold default");
  if (existing) return existing;
  const candidates = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
  ];
  const systemFont = candidates.find((candidate) => fs.existsSync(candidate));
  if (!systemFont) throw new Error("No approved font uploaded and the DejaVu fallback font is unavailable");
  const root = ensureJobWorkspace(job);
  const relPath = "imports/approved-font-dejavu-sans-bold.ttf";
  const dest = path.join(root, relPath);
  if (!fs.existsSync(dest)) fs.copyFileSync(systemFont, dest);
  return registerFile(job, {
    kind: "font",
    label: "DejaVu Sans Bold default",
    filename: "DejaVuSans-Bold.ttf",
    relPath,
    mimeType: "font/ttf",
    source: "System DejaVu font fallback; upload a brand-approved font for client-final work.",
    tool: "system-font",
    humanContributions: "Fallback selected automatically because no approved font was supplied.",
    rights: { status: "pending", approvedUses: [] },
  });
}

function intInRange(value, min, max, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function explicitIntInRange(value, min, max, fallback, label) {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be an integer between ${min} and ${max}`);
  return n;
}

const MAX_LAYOUT_LAYERS = 24;
const MAX_LAYOUT_TEXT_CHARS = 2000;

function validateLayoutSpecPayload(spec) {
  if (!Array.isArray(spec.layers) || spec.layers.length > MAX_LAYOUT_LAYERS) {
    throw new Error(`layoutSpec may contain at most ${MAX_LAYOUT_LAYERS} layers`);
  }
  for (const layer of spec.layers) {
    if (layer && layer.kind === "text" && String(layer.text || "").length > MAX_LAYOUT_TEXT_CHARS) {
      throw new Error(`Exact layout text must be ${MAX_LAYOUT_TEXT_CHARS} characters or fewer`);
    }
  }
}

function defaultLayoutSpec(job, source, body) {
  const width = source.width;
  const height = source.height;
  if (!width || !height) throw new Error("source dimensions are unavailable");
  const margin = Math.max(24, Math.round(Math.min(width, height) * 0.055));
  const exactCopy = String(body.headline || job.brief.exactCopy || "").trim();
  if (!exactCopy) throw new Error("Exact approved headline/copy is required before layout");
  const layers = [];
  const maxHeadlineSize = Math.max(12, Math.floor(width / 8));
  const headlineSize = explicitIntInRange(body.headlineSize, 12, maxHeadlineSize, Math.max(24, Math.floor(width / 18)), `Headline size for a ${width}px wide canvas`);
  const estimatedHeadlineBottom = Math.max(margin + headlineSize + 12, Math.round(height * 0.28));
  layers.push({
    kind: "text",
    text: exactCopy,
    font: "",
    size_px: headlineSize,
    fill: String(body.fill || "#FFFFFF"),
    box: [margin, margin, width - margin, height - margin],
    line_spacing_px: intInRange(body.lineSpacing, 0, 40, 6),
  });
  const subline = String(body.subline || "").trim();
  if (subline) {
    const subSize = Math.max(14, Math.floor(headlineSize * 0.48));
    const sublineTop = estimatedHeadlineBottom + Math.max(10, Math.round(headlineSize * 0.16));
    layers.push({
      kind: "text",
      text: subline,
      font: "",
      size_px: subSize,
      fill: String(body.sublineFill || "#FFFFFF"),
      box: [margin, sublineTop, width - margin, height - margin],
      line_spacing_px: 5,
    });
  }
  if (body.logoFileId) {
    const logoHeight = Math.max(42, Math.round(height * 0.13));
    layers.push({
      kind: "logo",
      asset: "",
      box: [margin, height - margin - logoHeight, margin + Math.round(width * 0.28), height - margin],
    });
  }
  const spec = { canvas_size: [width, height], layers };
  validateLayoutSpecPayload(spec);
  return spec;
}

function applyMeasuredLayout(spec, source, measurements) {
  const width = source.width;
  const height = source.height;
  const margin = Math.max(24, Math.round(Math.min(width, height) * 0.055));
  const gap = Math.max(8, Math.round(height * 0.02));
  if (!Array.isArray(measurements) || measurements.length !== spec.layers.length) {
    throw new Error("Exact text measurement did not match the layout");
  }
  let nextTop = margin;
  let lastVisibleBottom = null;
  spec.layers.forEach((layer, index) => {
    if (layer.kind !== "text") return;
    const measured = measurements[index];
    if (!measured || !Number.isInteger(measured.width) || !Number.isInteger(measured.height) || !Number.isInteger(measured.inkHeight)) {
      throw new Error("Exact text measurement was incomplete");
    }
    const boxWidth = layer.box[2] - layer.box[0];
    if (measured.width > boxWidth) {
      throw new Error("Exact text overflows the safe horizontal area at the approved font size");
    }
    if (nextTop + measured.height > height) {
      throw new Error("Exact text does not fit within the canvas at the approved font size");
    }
    layer.box[1] = nextTop;
    layer.box[3] = nextTop + measured.height;
    lastVisibleBottom = nextTop + measured.inkHeight;
    nextTop = lastVisibleBottom + gap;
  });
  const logo = spec.layers.find((layer) => layer.kind === "logo");
  const clearanceBottom = logo ? logo.box[1] : height - margin;
  const requiredGap = logo ? gap : 0;
  if (lastVisibleBottom !== null && lastVisibleBottom + requiredGap > clearanceBottom) {
    throw new Error(logo
      ? "Exact text and approved logo do not fit together at the approved font size"
      : "Exact text does not fit inside the bottom margin at the approved font size");
  }
  return spec;
}

function normalizeLayoutSpec(job, source, body) {
  if (body.layoutSpec !== undefined && body.layoutSpec !== null) {
    if (typeof body.layoutSpec !== "object" || Array.isArray(body.layoutSpec)) throw new Error("layoutSpec must be an object");
    const spec = JSON.parse(JSON.stringify(body.layoutSpec));
    if (!Array.isArray(spec.canvas_size) || spec.canvas_size.length !== 2) throw new Error("layoutSpec.canvas_size must be [width,height]");
    if (spec.canvas_size[0] !== source.width || spec.canvas_size[1] !== source.height) throw new Error("layoutSpec canvas size must match the selected source image");
    if (!Array.isArray(spec.layers) || !spec.layers.length) throw new Error("layoutSpec.layers must be a nonempty array");
    validateLayoutSpecPayload(spec);
    return spec;
  }
  return defaultLayoutSpec(job, source, body);
}

function buildPrintSpec(image, body) {
  if (!image.width || !image.height) throw new Error("image dimensions unavailable");
  const widthInches = Number(body.trimWidthInches || 8);
  const heightInches = Number(body.trimHeightInches || 10);
  const bleed = Number(body.bleedInches === undefined ? 0.125 : body.bleedInches);
  const safe = Number(body.safeInches === undefined ? 0.25 : body.safeInches);
  const format = String(body.format || "TIFF").toUpperCase();
  return {
    trim_inches: [widthInches, heightInches],
    bleed_inches: [bleed, bleed, bleed, bleed],
    ppi: intInRange(body.ppi, 72, 1200, 300),
    format,
    crop: [0, 0, image.width, image.height],
    alpha: ["required", "forbidden", "allowed"].includes(body.alpha) ? body.alpha : "allowed",
    icc_sha256: body.iccSha256 || null,
    safe_inches: [safe, safe, safe, safe],
  };
}

function writeJsonJobFile(job, relPath, value) {
  const abs = fullJobPath(job, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(value, null, 2));
  return relPath;
}

function writeRightsManifest(job) {
  const files = (job.files || []).slice().reverse();
  const scope = jobScope(job);
  const manifest = {
    client: scope.client,
    job: scope.job,
    marketingPowerhouseClientId: job.clientId,
    marketingPowerhouseJobId: job.id,
    generatedAt: now(),
    assets: files.map((file) => {
      const evidenceFile = file.rights && file.rights.evidenceFileId ? findFile(job, file.rights.evidenceFileId) : null;
      let evidenceSha = null;
      if (evidenceFile) {
        try { evidenceSha = sha256File(fullJobPath(job, evidenceFile.relPath)); } catch { evidenceSha = null; }
      }
      return {
        id: file.id.replace(/[^a-z0-9_-]+/gi, "_").toLowerCase().slice(0, 64),
        path: file.relPath,
        sha256: file.sha256,
        source: file.provenance.source,
        tool: file.provenance.tool,
        human_contributions: file.provenance.humanContributions,
        rights: file.rights.status,
        approved_uses: file.rights.approvedUses,
        expires: file.rights.expires,
        evidence: evidenceFile ? evidenceFile.relPath : null,
        evidence_sha256: evidenceSha,
      };
    }),
  };
  writeJsonJobFile(job, "assets.json", manifest);
}

function campaignAssetSummary(job, file) {
  return {
    creativeJobId: job.id,
    fileId: file.id,
    sha256: file.sha256,
    filename: file.filename,
    width: file.width,
    height: file.height,
    mimeType: file.mimeType,
    approvedAt: file.approvedAt,
    downloadPath: `/api/creative/jobs/${job.id}/files/${file.id}`,
    attachedAt: now(),
  };
}

function errorStatus(err) {
  return err && err.status ? err.status : 500;
}

function errorMessage(err) {
  return String((err && err.message) || err || "Creative Studio operation failed").slice(0, 500);
}

async function layoutOperation(job, body) {
  ensureJobWorkspace(job);
  const source = requireImageFile(job, body.sourceFileId, "source image");
  let logo = null;
  if (body.logoFileId) {
    logo = requireImageFile(job, body.logoFileId, "approved logo");
    if (logo.mimeType !== "image/png") throw new Error("approved logo must be a PNG");
  }
  let font = null;
  if (body.fontFileId) {
    font = findFile(job, body.fontFileId);
    if (!font || font.kind !== "font") throw new Error("approved font not found in this creative job");
  } else {
    font = ensureDefaultFont(job);
  }
  const generatedDefault = body.layoutSpec === undefined || body.layoutSpec === null;
  const spec = normalizeLayoutSpec(job, source, body);
  for (const layer of spec.layers) {
    if (layer.kind === "text" && !layer.font) layer.font = font.relPath;
    if (layer.kind === "logo") {
      if (!logo) throw new Error("layout contains a logo layer but no approved logo was selected");
      layer.asset = logo.relPath;
    }
  }
  const outputId = id("file");
  const specRel = writeJsonJobFile(job, `specs/layout-${outputId}.json`, spec);
  if (generatedDefault) {
    const measured = await runTextMeasure(job, specRel);
    applyMeasuredLayout(spec, source, measured.measurements);
    writeJsonJobFile(job, specRel, spec);
  }
  const outputRel = `revisions/layout-${outputId}.png`;
  const report = await runStudioImage(job, ["layout", source.relPath, specRel, outputRel], 30000);
  const file = registerFile(job, {
    id: outputId,
    kind: "layout-master",
    label: body.label || "Exact copy/logo layout",
    filename: `${outputId}.png`,
    relPath: outputRel,
    mimeType: "image/png",
    width: source.width,
    height: source.height,
    operation: "layout",
    parentFileId: source.id,
    source: "deterministic-layout",
    tool: "swa-creative-studio/studio_image.py",
    humanContributions: "Operator supplied approved copy, layout inputs, and release decision.",
    rights: { status: "pending", approvedUses: [] },
  });
  job.revisions.unshift({
    id: id("rev"),
    operation: "layout",
    sourceFileId: source.id,
    outputFileId: file.id,
    specSha256: sha256File(fullJobPath(job, specRel)),
    report,
    createdAt: now(),
  });
  return { file, report };
}

async function imageOperation(job, operation, body) {
  ensureJobWorkspace(job);
  if (operation === "verify" || operation === "verify-outside") {
    const source = requireImageFile(job, body.sourceFileId, "source image");
    const candidate = requireImageFile(job, body.candidateFileId, "candidate image");
    const mask = requireImageFile(job, body.maskFileId, "mask");
    const report = await runStudioImage(job, [operation, source.relPath, candidate.relPath, mask.relPath]);
    job.revisions.unshift({ id: id("rev"), operation, sourceFileId: source.id, candidateFileId: candidate.id, maskFileId: mask.id, report, createdAt: now() });
    return { report };
  }
  const source = requireImageFile(job, body.sourceFileId, "source image");
  const mask = requireImageFile(job, body.maskFileId, "mask");
  const outputId = id("file");
  const outputRel = `revisions/${operation}-${outputId}.png`;
  let args;
  if (operation === "edit") {
    const candidate = requireImageFile(job, body.candidateFileId, "candidate image");
    args = ["edit", source.relPath, candidate.relPath, mask.relPath, outputRel];
  } else if (operation === "restore") {
    args = ["restore", source.relPath, mask.relPath, outputRel];
  } else if (operation === "lift-shadows") {
    args = ["lift-shadows", source.relPath, mask.relPath, outputRel, "--lift", String(intInRange(body.lift, 1, 32, 12)), "--feather", String(intInRange(body.feather, 0, 32, 8))];
  } else {
    throw new Error("unsupported deterministic operation");
  }
  const report = await runStudioImage(job, args);
  const file = registerFile(job, {
    id: outputId,
    kind: "edit-candidate",
    label: `${operation} output`,
    filename: `${outputId}.png`,
    relPath: outputRel,
    mimeType: "image/png",
    width: source.width,
    height: source.height,
    operation,
    parentFileId: source.id,
    source: "deterministic-edit",
    tool: "swa-creative-studio/studio_image.py",
    rights: { status: "pending", approvedUses: [] },
  });
  job.revisions.unshift({ id: id("rev"), operation, sourceFileId: source.id, outputFileId: file.id, report, createdAt: now() });
  return { file, report };
}

async function generateFleetPlate(job, body) {
  if (process.env.CREATIVE_GENERATION_ENABLED === "0") {
    const err = new Error("Creative fleet generation is disabled by feature flag");
    err.status = 403;
    throw err;
  }
  const prompt = String(body.prompt || job.brief.visualPrompt || "").trim();
  if (!prompt) throw new Error("A visual prompt is required for fleet plate generation");
  const client = findClient(job.clientId) || {};
  const aspect = body.aspect || (Number(body.width) && Number(body.height) ? `${body.width}x${body.height}` : "1:1");
  const compiled = compileFleetPrompt({
    subject: prompt,
    templateId: body.templateId || "auto",
    clientName: client.businessName || "",
    industry: client.industry || "",
    brandColors: client.brandColors || "",
    style: body.style || "",
    aspect,
    width: body.width,
    height: body.height,
    negativeExtra: "readable empty space for post-production typography, no embedded text, no logos, no watermark",
  });
  const fleet = await getImageFleetStatus({ forceRefresh: true });
  const healthy = Array.isArray(fleet._rankedHealthy) ? fleet._rankedHealthy : [];
  const candidates = healthy.filter((worker) => !Number(worker.running || 0) && !Number(worker.pending || 0)).slice(0, 2);
  if (!candidates.length) {
    const busy = healthy.filter((worker) => Number(worker.running || 0) || Number(worker.pending || 0)).length;
    const err = new Error(busy
      ? "Owned z-image workers are busy; retry when the fleet queue clears"
      : "No healthy owned z-image workers are available");
    err.status = 503;
    throw err;
  }
  const errors = [];
  for (const worker of candidates) {
    const seed = Number.isInteger(body.seed) ? body.seed : Math.floor(Math.random() * 2147483647);
    try {
      const result = await runOnWorker(worker, compiled, seed, null);
      const stored = findStoredImageFile(result.id);
      if (!stored) throw new Error("generated image missing from fleet image store");
      ensureJobWorkspace(job);
      const outputId = id("file");
      const relPath = `imports/generated-${outputId}.png`;
      fs.copyFileSync(stored.filePath, fullJobPath(job, relPath));
      const file = registerFile(job, {
        id: outputId,
        kind: "generated-candidate",
        label: "Fleet-generated clean plate",
        filename: `${outputId}.png`,
        relPath,
        mimeType: "image/png",
        width: result.width,
        height: result.height,
        operation: "fleet-generate",
        source: "owned-zimage-fleet",
        tool: "z-image turbo through Marketing Powerhouse fleet adapter",
        humanContributions: "Operator supplied creative brief and will inspect before approval.",
        model: result.model,
        lane: result.lane,
        seed,
        paid: false,
        rights: { status: "pending", approvedUses: [] },
      });
      job.attempts.unshift({
        id: id("attempt"),
        operation: "fleet-generate",
        lane: result.lane,
        model: result.model,
        seed,
        templateId: result.templateId,
        templateName: result.templateName,
        compiledPrompt: result.compiledPrompt,
        outputFileId: file.id,
        paid: false,
        latencyMs: result.latencyMs,
        createdAt: now(),
      });
      return { file, generation: job.attempts[0] };
    } catch (err) {
      errors.push(`${worker.name}: ${errorMessage(err)}`);
    }
  }
  const err = new Error(`Owned z-image generation failed: ${errors.join(" | ")}`);
  err.status = 502;
  throw err;
}

function validateClientAndCampaign(clientId, campaignId) {
  const client = findClient(clientId);
  if (!client) {
    const err = new Error("Select an existing client before creating a creative job");
    err.status = 400;
    throw err;
  }
  if (campaignId) {
    const campaign = findCampaign(campaignId);
    if (!campaign) {
      const err = new Error("Campaign not found");
      err.status = 404;
      throw err;
    }
    if (campaign.clientId !== clientId) {
      const err = new Error("Campaign does not belong to the selected client");
      err.status = 403;
      throw err;
    }
    return { client, campaign };
  }
  return { client, campaign: null };
}

function mountCreativeStudio(app) {
  const json = express.json({ limit: "24mb" });

  app.get("/api/creative/status", (req, res) => {
    const fixtures = JSON.parse(fs.readFileSync(path.join(EVAL_DIR, "fixtures.json"), "utf8"));
    const fixtureScenarios = fixtures.scenarios.filter((s) => s.mode === "fixture-required").length;
    res.json({
      enabled: process.env.CREATIVE_STUDIO_ENABLED !== "0",
      plugin: {
        name: "swa-creative-studio",
        version: "1.0.0-rc.4",
        sourceFiles: 31,
        baselineTests: "31/31 passed in handoff validation",
      },
      capabilities: {
        deterministicLayout: true,
        maskedEdit: true,
        protectedPixelVerification: true,
        restoration: true,
        shadowLift: true,
        printPreflight: true,
        rightsAudit: true,
        fleetGeneration: process.env.CREATIVE_GENERATION_ENABLED !== "0",
        videoGeneration: false,
        paidProviders: false,
      },
      benchmark: {
        plannedRuns: 45,
        completedRuns: 0,
        status: "NOT RUN",
        fixtureRequiredScenarios: fixtureScenarios,
        fixtureBlockedRuns: fixtureScenarios * 3,
      },
      python: pythonExecutable(),
    });
  });

  app.get("/api/creative/jobs", (req, res) => {
    const store = readStore();
    const clientId = String(req.query.clientId || "");
    const campaignId = String(req.query.campaignId || "");
    const jobs = (store.jobs || []).filter((job) => job.tenantId === TENANT_ID
      && (!clientId || job.clientId === clientId)
      && (!campaignId || job.campaignId === campaignId));
    res.json({ jobs: jobs.map(publicJob) });
  });

  app.post("/api/creative/jobs", json, async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const clientId = String(body.clientId || "");
      const campaignId = String(body.campaignId || "");
      const name = String(body.name || "").trim();
      if (!name) {
        res.status(400).json({ error: "Creative job name is required" });
        return;
      }
      validateClientAndCampaign(clientId, campaignId);
      const created = await updateStore((store) => {
        const job = {
          id: id("cjob"),
          tenantId: TENANT_ID,
          clientId,
          campaignId: campaignId || null,
          name,
          deliverableType: String(body.deliverableType || "branded-social-graphic"),
          status: "draft",
          brief: {
            audience: String(body.audience || ""),
            objective: String(body.objective || ""),
            medium: String(body.medium || "social"),
            dimensions: String(body.dimensions || ""),
            exactCopy: String(body.exactCopy || ""),
            visualPrompt: String(body.visualPrompt || ""),
            constraints: String(body.constraints || ""),
            protectedRegions: String(body.protectedRegions || ""),
            rightsNotes: String(body.rightsNotes || ""),
          },
          files: [],
          revisions: [],
          attempts: [],
          reviews: [],
          audits: [],
          campaignAttachment: null,
          approvedMasterFileId: null,
          createdAt: now(),
          updatedAt: now(),
        };
        ensureJobWorkspace(job);
        store.jobs.unshift(job);
        return job;
      });
      res.status(201).json({ job: publicJob(created) });
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  function loadJobOr404(req, res) {
    const store = readStore();
    const job = findJob(store, String(req.params.jobId || ""));
    if (!job) {
      res.status(404).json({ error: "Creative job not found" });
      return null;
    }
    return job;
  }

  app.get("/api/creative/jobs/:jobId", (req, res) => {
    const job = loadJobOr404(req, res);
    if (job) res.json({ job: publicJob(job) });
  });

  app.post("/api/creative/jobs/:jobId/assets", json, async (req, res) => {
    try {
      const result = await updateStore((store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        ensureJobWorkspace(job);
        const body = req.body || {};
        const kind = String(body.kind || "source");
        if (!["source", "logo", "mask", "font", "evidence", "reference"].includes(kind)) throw new Error("unsupported asset kind");
        const filename = sanitizeFilename(body.filename, kind === "font" ? ".ttf" : ".png");
        const payload = decodeBase64Payload(body.dataUrl || body.base64 || "");
        let meta = { ext: path.extname(filename).toLowerCase() || ".bin", mimeType: payload.declaredMime || "application/octet-stream", width: null, height: null };
        if (IMAGE_KINDS.has(kind) || kind === "reference") {
          const validated = validateUploadedImage({ imageDataUrl: body.dataUrl || `data:${payload.declaredMime || "image/png"};base64,${payload.buffer.toString("base64")}`, filename });
          if (!validated.ok) throw Object.assign(new Error(validated.error), { status: validated.status || 400 });
          if (kind === "logo" && validated.mimeType !== "image/png") throw new Error("approved logos must be PNG files");
          meta = { ext: validated.ext, mimeType: validated.mimeType, width: validated.width, height: validated.height };
          payload.buffer = validated.buffer;
        } else if (kind === "font") {
          meta = validateFontUpload(payload.buffer, filename);
        }
        const fileId = id("file");
        const relPath = `imports/${fileId}${meta.ext}`;
        fs.writeFileSync(fullJobPath(job, relPath), payload.buffer, { flag: "wx" });
        const file = registerFile(job, {
          id: fileId,
          kind,
          label: String(body.label || filename),
          filename,
          relPath,
          mimeType: meta.mimeType,
          width: meta.width,
          height: meta.height,
          operation: "import",
          source: String(body.source || "operator-upload"),
          rights: body.rights,
          humanContributions: String(body.humanContributions || "Operator supplied this asset for the creative job."),
        });
        job.updatedAt = now();
        return { file };
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/layout", json, async (req, res) => {
    try {
      const result = await updateStore(async (store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        const out = await layoutOperation(job, req.body || {});
        job.updatedAt = now();
        return out;
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/generate-plate", json, async (req, res) => {
    try {
      const result = await updateStore(async (store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        const out = await generateFleetPlate(job, req.body || {});
        job.updatedAt = now();
        return out;
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/operations/:operation", json, async (req, res) => {
    try {
      const operation = String(req.params.operation || "");
      if (!["verify", "verify-outside", "edit", "restore", "lift-shadows"].includes(operation)) {
        res.status(400).json({ error: "Unsupported deterministic operation" });
        return;
      }
      const result = await updateStore(async (store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        const out = await imageOperation(job, operation, req.body || {});
        job.updatedAt = now();
        return out;
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/preflight", json, async (req, res) => {
    try {
      const result = await updateStore(async (store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        const image = requireImageFile(job, (req.body || {}).fileId, "artwork");
        ensureJobWorkspace(job);
        const spec = buildPrintSpec(image, req.body || {});
        const specRel = writeJsonJobFile(job, `specs/print-${id("spec")}.json`, spec);
        const report = await runStudioImage(job, ["preflight", image.relPath, specRel]);
        job.audits.unshift({ id: id("audit"), type: "print-preflight", fileId: image.id, spec, report, createdAt: now() });
        job.updatedAt = now();
        return { report };
      });
      res.json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/proof", json, async (req, res) => {
    try {
      const result = await updateStore(async (store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        const image = requireImageFile(job, (req.body || {}).fileId, "artwork");
        ensureJobWorkspace(job);
        const spec = buildPrintSpec(image, req.body || {});
        const outputId = id("file");
        const specRel = writeJsonJobFile(job, `specs/print-${outputId}.json`, spec);
        const ext = spec.format === "JPEG" ? "jpg" : spec.format.toLowerCase();
        const outputRel = `proofs/proof-${outputId}.${ext}`;
        const report = await runStudioImage(job, ["proof", image.relPath, specRel, outputRel], 45000);
        const file = registerFile(job, {
          id: outputId,
          kind: "vendor-proof",
          label: "Vendor proof export",
          filename: path.basename(outputRel),
          relPath: outputRel,
          mimeType: spec.format === "JPEG" ? "image/jpeg" : spec.format === "PNG" ? "image/png" : "image/tiff",
          width: report.output_pixels ? report.output_pixels[0] : null,
          height: report.output_pixels ? report.output_pixels[1] : null,
          operation: "proof",
          parentFileId: image.id,
          source: "deterministic-print-proof",
          tool: "swa-creative-studio/studio_image.py",
          rights: { status: "pending", approvedUses: [] },
        });
        job.revisions.unshift({ id: id("rev"), operation: "proof", sourceFileId: image.id, outputFileId: file.id, report, createdAt: now() });
        job.updatedAt = now();
        return { file, report };
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/rights-audit", json, async (req, res) => {
    try {
      const result = await updateStore(async (store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        ensureJobWorkspace(job);
        writeRightsManifest(job);
        const use = String((req.body || {}).use || "marketing-campaign");
        const report = await runJobAssets(job, use);
        job.audits.unshift({ id: id("audit"), type: "rights", use, report, createdAt: now() });
        job.updatedAt = now();
        return { report };
      });
      res.json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/files/:fileId/rights", json, async (req, res) => {
    try {
      const result = await updateStore((store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        const file = findFile(job, String(req.params.fileId || ""));
        if (!file) throw Object.assign(new Error("Creative file not found"), { status: 404 });
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const status = String(body.status || file.rights.status || "pending");
        if (!["approved", "pending", "restricted", "denied"].includes(status)) throw new Error("Invalid rights status");
        let evidenceFileId = body.evidenceFileId === undefined ? file.rights.evidenceFileId : body.evidenceFileId;
        if (evidenceFileId) {
          const evidence = findFile(job, String(evidenceFileId));
          if (!evidence || evidence.kind !== "evidence") throw Object.assign(new Error("Rights evidence file not found in this job"), { status: 404 });
          evidenceFileId = evidence.id;
        } else {
          evidenceFileId = null;
        }
        file.rights = {
          status,
          approvedUses: Array.isArray(body.approvedUses) ? body.approvedUses.map(String).filter(Boolean).slice(0, 30) : file.rights.approvedUses,
          expires: typeof body.expires === "string" ? body.expires : file.rights.expires,
          evidenceFileId,
        };
        job.updatedAt = now();
        return { file };
      });
      res.json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/review", json, async (req, res) => {
    try {
      const result = await updateStore((store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        const body = req.body || {};
        const status = String(body.status || "REVIEW").toUpperCase();
        if (!REVIEW_STATUSES.has(status)) throw new Error("Review status must be PASS, FAIL, REVIEW, or NOT VERIFIED");
        const file = body.fileId ? findFile(job, String(body.fileId)) : null;
        if (body.fileId && !file) throw Object.assign(new Error("Review file not found"), { status: 404 });
        const blockingDefects = Array.isArray(body.blockingDefects) ? body.blockingDefects.map(String).filter(Boolean).slice(0, 20) : [];
        const review = {
          id: id("review"),
          fileId: file ? file.id : null,
          fileSha256: file ? file.sha256 : null,
          status,
          reviewer: String(body.reviewer || "operator"),
          checks: body.checks && typeof body.checks === "object" ? body.checks : {},
          blockingDefects,
          notes: String(body.notes || "").slice(0, 4000),
          createdAt: now(),
        };
        job.reviews.unshift(review);
        job.updatedAt = now();
        return { review };
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/approve", json, async (req, res) => {
    try {
      const result = await updateStore((store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        const body = req.body || {};
        const file = findFile(job, String(body.fileId || ""));
        if (!file) throw Object.assign(new Error("Master file not found"), { status: 404 });
        const review = (job.reviews || []).find((item) => item.fileId === file.id && item.fileSha256 === file.sha256);
        if (!review || review.status !== "PASS" || review.blockingDefects.length) {
          throw Object.assign(new Error("A current PASS review with no blocking defects is required before approval"), { status: 409 });
        }
        if (body.rightsApproved !== true) {
          throw Object.assign(new Error("Confirm rights/approved use before approving a commercial master"), { status: 409 });
        }
        file.rights.status = "approved";
        file.rights.approvedUses = Array.isArray(body.approvedUses) && body.approvedUses.length ? body.approvedUses.map(String).slice(0, 20) : ["marketing-campaign"];
        file.approvedAt = now();
        file.approvedBy = String(body.reviewer || "operator");
        job.approvedMasterFileId = file.id;
        job.status = "approved";
        job.updatedAt = now();
        return { job: publicJob(job), file };
      });
      res.json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.post("/api/creative/jobs/:jobId/attach", json, async (req, res) => {
    try {
      const result = await updateStore((store) => {
        const job = findJob(store, String(req.params.jobId || ""));
        if (!job) throw Object.assign(new Error("Creative job not found"), { status: 404 });
        const body = req.body || {};
        const campaignId = String(body.campaignId || job.campaignId || "");
        if (!campaignId) throw new Error("Campaign is required for attachment");
        const campaign = findCampaign(campaignId);
        if (!campaign) throw Object.assign(new Error("Campaign not found"), { status: 404 });
        if (campaign.clientId !== job.clientId) throw Object.assign(new Error("Campaign does not belong to this creative job client"), { status: 403 });
        const file = findFile(job, String(body.fileId || job.approvedMasterFileId || ""));
        if (!file || job.approvedMasterFileId !== file.id) throw Object.assign(new Error("An approved master is required before campaign attachment"), { status: 409 });
        const review = (job.reviews || []).find((item) => item.fileId === file.id && item.fileSha256 === file.sha256);
        if (!review || review.status !== "PASS" || review.blockingDefects.length) {
          throw Object.assign(new Error("A current PASS review with no blocking defects is required before campaign attachment"), { status: 409 });
        }
        const summary = campaignAssetSummary(job, file);
        job.campaignId = campaignId;
        job.campaignAttachment = summary;
        job.status = "attached";
        job.updatedAt = now();
        const campaigns = readCampaigns();
        const idx = campaigns.findIndex((item) => item.id === campaignId);
        if (idx >= 0) {
          const existing = Array.isArray(campaigns[idx].creativeAssets) ? campaigns[idx].creativeAssets : [];
          campaigns[idx].creativeAssets = [summary, ...existing.filter((item) => item.fileId !== file.id)].slice(0, 20);
          campaigns[idx].updatedAt = now();
          writeCampaigns(campaigns);
        }
        return { attachment: summary, campaign: campaigns[idx] || campaign };
      });
      res.json(result);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });

  app.get("/api/creative/jobs/:jobId/files/:fileId", (req, res) => {
    try {
      const job = loadJobOr404(req, res);
      if (!job) return;
      const file = findFile(job, String(req.params.fileId || ""));
      if (!file) {
        res.status(404).json({ error: "Creative file not found" });
        return;
      }
      const abs = fullJobPath(job, file.relPath);
      if (!fs.existsSync(abs)) {
        res.status(404).json({ error: "Creative file bytes are missing" });
        return;
      }
      res.setHeader("Content-Type", file.mimeType || "application/octet-stream");
      res.setHeader("X-Content-Type-Options", "nosniff");
      const inlineImage = ["image/png", "image/jpeg", "image/webp"].includes(file.mimeType) && file.kind !== "evidence";
      if (!inlineImage) {
        const downloadName = encodeURIComponent(String(file.filename || "download")).replace(/'/g, "%27");
        res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${downloadName}`);
      }
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.sendFile(abs);
    } catch (err) {
      res.status(errorStatus(err)).json({ error: errorMessage(err) });
    }
  });
}

module.exports = {
  mountCreativeStudio,
  readStore,
  creativeRoot,
  jobRoot,
  defaultLayoutSpec,
  applyMeasuredLayout,
  buildPrintSpec,
};
