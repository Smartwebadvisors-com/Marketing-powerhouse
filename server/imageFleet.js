const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const { zeroPaidAiEnabled, trustedEndpoint } = require("./zeroAiPolicy");

const DEFAULT_WORKERS_FILE = "/root/app/worker-tunnels.json";
const TEMPLATES_FILE = path.join(__dirname, "promptTemplates.json");

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const MIN_UPLOAD_BYTES = 64;
const MIN_IMAGE_DIM = 16;
const MAX_IMAGE_DIM = 4096;
const MAX_IMAGE_PIXELS = 16 * 1024 * 1024;
const MAX_UPSCALE_INPUT_SIDE = 1024; // RealESRGAN x4 -> up to 4096px output safely

const ALLOWED_IMAGE_TYPES = {
  "image/png": { ext: ".png", extensions: [".png"] },
  "image/jpeg": { ext: ".jpg", extensions: [".jpg", ".jpeg"] },
  "image/webp": { ext: ".webp", extensions: [".webp"] },
};

const EXT_TO_MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const STRENGTH_TO_DENOISE = {
  subtle: 0.32,
  balanced: 0.42,
  creative: 0.56,
};

const ASPECT_DIMENSIONS = {
  "1:1": { width: 768, height: 768 },
  "16:9": { width: 1024, height: 576 },
  "4:5": { width: 768, height: 960 },
  "9:16": { width: 576, height: 1024 },
  "4:3": { width: 896, height: 672 },
  "512": { width: 512, height: 512 },
};

function imagesRootDir() {
  if (process.env.STUDIO_IMAGES_DIR) return process.env.STUDIO_IMAGES_DIR;
  const studioData = process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
  return path.join(path.dirname(studioData), "generated_images");
}

function historyFilePath() {
  return path.join(imagesRootDir(), "history.json");
}

function assertPathInsideImagesRoot(filePath) {
  const root = path.resolve(imagesRootDir());
  const resolved = path.resolve(filePath);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error("Path traversal blocked.");
  }
  return resolved;
}

function sanitizeFilename(name, fallbackExt = ".png") {
  const base = path.basename(String(name || "")).replace(/[\u0000-\u001f\u007f/\\]+/g, "");
  const cleaned = base
    .replace(/[^a-zA-Z0-9._ -]+/g, "_")
    .replace(/\s+/g, " ")
    .replace(/\.{2,}/g, ".")
    .trim();
  if (!cleaned || cleaned === ".") {
    return `uploaded-image${fallbackExt}`;
  }
  if (cleaned.length <= 96) return cleaned;
  const ext = path.extname(cleaned).slice(0, 10);
  const stem = cleaned.slice(0, Math.max(1, 96 - ext.length));
  return `${stem}${ext}`;
}

function extractComboOptions(fieldDef) {
  if (!Array.isArray(fieldDef) || fieldDef.length === 0) return [];
  if (Array.isArray(fieldDef[0])) return fieldDef[0].map((v) => String(v));
  if (fieldDef[0] === "COMBO" && fieldDef[1] && Array.isArray(fieldDef[1].options)) {
    return fieldDef[1].options.map((v) => String(v));
  }
  return [];
}

function loadPromptTemplates() {
  const candidates = [];
  if (process.env.FLEET_PROMPT_LIBRARY_PATH) candidates.push(process.env.FLEET_PROMPT_LIBRARY_PATH);
  candidates.push(TEMPLATES_FILE);
  for (const file of candidates) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (Array.isArray(raw) && raw.length > 0) return raw;
    } catch {
      /* try next candidate */
    }
  }
  return [];
}

function loadConfiguredWorkers() {
  if (process.env.ZIMAGE_WORKERS_JSON) {
    try {
      const parsed = JSON.parse(process.env.ZIMAGE_WORKERS_JSON);
      if (parsed && typeof parsed === "object") {
        const map = parsed.zimage || parsed.image || parsed;
        return Object.entries(map)
          .filter(([, url]) => typeof url === "string" && /^https?:\/\//i.test(url))
          .map(([name, url]) => ({ name, url: url.replace(/\/+$/, "") }));
      }
    } catch {
      return [];
    }
  }
  const file = (process.env.ZIMAGE_WORKERS_FILE || DEFAULT_WORKERS_FILE).trim();
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const map = (parsed && (parsed.zimage || parsed.image)) || {};
    return Object.entries(map)
      .filter(([, url]) => typeof url === "string" && /^https?:\/\//i.test(url))
      .map(([name, url]) => ({ name, url: url.replace(/\/+$/, "") }));
  } catch {
    return [];
  }
}

function selectTemplate(templates, { templateId, industry, aspect }) {
  if (!Array.isArray(templates) || templates.length === 0) return null;
  if (templateId && templateId !== "auto") {
    const exact = templates.find((t) => t.id === templateId);
    if (exact) return exact;
  }
  const ind = String(industry || "").toLowerCase();
  if (/home services|contractor|plumb|hvac|roof|electric|trade|solar/.test(ind)) {
    const match = templates.find((t) => t.id === "trade_contractor_panel_hero");
    if (match) return match;
  }
  if (/finance|saas|professional|consult|b2b|advis/.test(ind)) {
    const match = templates.find((t) => t.id === "financial_advisor_planning_hero");
    if (match) return match;
  }
  if (aspect === "1:1") {
    return templates.find((t) => t.id === "universal_product_spotlight") || templates[0];
  }
  if (aspect === "4:5") {
    return templates.find((t) => t.id === "universal_social_portrait") || templates[0];
  }
  if (aspect === "9:16") {
    return templates.find((t) => t.id === "universal_story_vertical") || templates[0];
  }
  return templates.find((t) => t.id === "universal_marketing_hero") || templates[0];
}

function compileFleetPrompt({
  subject,
  templateId = "auto",
  clientName = "",
  industry = "",
  brandColors = "",
  style = "",
  aspect = "1:1",
  width,
  height,
  negativeExtra = "",
}) {
  const cleanSubject = String(subject || "").trim();
  const templates = loadPromptTemplates();
  const tpl = selectTemplate(templates, { templateId, industry, aspect });
  const chosenAspect = ASPECT_DIMENSIONS[aspect] ? aspect : (tpl && ASPECT_DIMENSIONS[tpl.aspect] ? tpl.aspect : "1:1");
  const dims = ASPECT_DIMENSIONS[chosenAspect] || ASPECT_DIMENSIONS["1:1"];
  const finalWidth = Math.min(Math.max(Math.round((Number(width) || dims.width) / 64) * 64, 512), 1280);
  const finalHeight = Math.min(Math.max(Math.round((Number(height) || dims.height) / 64) * 64, 512), 1280);

  const vars = {
    "{subject}": cleanSubject || "modern commercial marketing scene",
    "{client_name}": String(clientName || "").trim() || "the brand",
    "{industry}": String(industry || "").trim() || "modern business",
    "{colors}": String(brandColors || "").trim() || "clean balanced neutral",
    "{style}": String(style || "").trim() || "editorial photorealistic",
  };

  let compiledPrompt = tpl ? String(tpl.prompt || "") : cleanSubject;
  for (const [token, replacement] of Object.entries(vars)) {
    compiledPrompt = compiledPrompt.split(token).join(replacement);
  }
  if (cleanSubject && !compiledPrompt.toLowerCase().includes(cleanSubject.slice(0, 24).toLowerCase())) {
    compiledPrompt = `${cleanSubject}. ${compiledPrompt}`;
  }

  const baseNeg = tpl && tpl.negative
    ? String(tpl.negative)
    : "text, watermark, logo, blurry, distorted hands, extra fingers, low quality";
  const negativePrompt = negativeExtra
    ? `${baseNeg}, ${String(negativeExtra).trim()}`
    : baseNeg;

  return {
    templateId: tpl ? tpl.id : "custom",
    templateName: tpl ? tpl.name : "Custom Prompt",
    templateSource: tpl ? tpl.source : "direct",
    compiledPrompt: compiledPrompt.trim(),
    negativePrompt: negativePrompt.trim(),
    aspect: chosenAspect,
    width: finalWidth,
    height: finalHeight,
  };
}

function compileEnhanceRefreshPrompt({
  prompt = "",
  style = "",
  clientName = "",
  industry = "",
  brandColors = "",
  templateId = "auto",
  negativeExtra = "",
}) {
  const cleanPrompt = String(prompt || "").trim();
  const cleanStyle = String(style || "").trim();
  const cleanClient = String(clientName || "").trim();
  const cleanIndustry = String(industry || "").trim();
  const cleanColors = String(brandColors || "").trim();

  const templates = loadPromptTemplates();
  const selectedTpl = templateId && templateId !== "auto"
    ? templates.find((t) => t.id === templateId) || null
    : null;

  const parts = [
    "Preserve the main subject, framing, and layout of the source image while refreshing visual quality, lighting, sharpness, and surface detail.",
  ];
  if (cleanPrompt) parts.push(cleanPrompt);
  if (cleanStyle) parts.push(`Visual style: ${cleanStyle}.`);
  if (cleanClient) parts.push(`Brand context: ${cleanClient}${cleanIndustry ? ` (${cleanIndustry})` : ""}.`);
  if (cleanColors) parts.push(`Subtle palette accents: ${cleanColors}.`);
  if (selectedTpl && selectedTpl.description) {
    parts.push(`Art direction reference: ${selectedTpl.description}`);
  }
  parts.push("Clean editorial commercial finish, natural textures, crisp focus, no text overlays, no watermarks.");

  const baseNeg = (selectedTpl && selectedTpl.negative)
    ? String(selectedTpl.negative)
    : "blurry, distorted anatomy, extra limbs, watermark, text overlay, logo artifacts, low quality, oversaturated, plastic skin";
  const negativePrompt = negativeExtra
    ? `${baseNeg}, ${String(negativeExtra).trim()}`
    : baseNeg;

  return {
    templateId: selectedTpl ? selectedTpl.id : "zimage_ai_refresh",
    templateName: selectedTpl ? `${selectedTpl.name} (AI Refresh)` : "AI Refresh / Variation",
    templateSource: selectedTpl ? selectedTpl.source : "fleet_enhance_img2img",
    compiledPrompt: parts.join(" ").trim(),
    negativePrompt: negativePrompt.trim(),
  };
}

function parsePngMeta(buf) {
  const valid = Buffer.isBuffer(buf)
    && buf.length > 24
    && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    && buf.subarray(12, 16).toString("ascii") === "IHDR";
  if (!valid) return { valid: false, width: null, height: null, sizeBytes: buf ? buf.length : 0 };
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { valid: width > 0 && height > 0, width, height, sizeBytes: buf.length };
}

function parseJpegMeta(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return { valid: false, width: null, height: null, sizeBytes: buf ? buf.length : 0 };
  }
  let offset = 2;
  while (offset + 3 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;
    const isSof = (marker >= 0xc0 && marker <= 0xc3)
      || (marker >= 0xc5 && marker <= 0xc7)
      || (marker >= 0xc9 && marker <= 0xcb)
      || (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segLen >= 7) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return { valid: width > 0 && height > 0, width, height, sizeBytes: buf.length };
    }
    offset += segLen;
  }
  return { valid: false, width: null, height: null, sizeBytes: buf.length };
}

function parseWebpMeta(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 30) {
    return { valid: false, width: null, height: null, sizeBytes: buf ? buf.length : 0 };
  }
  if (buf.subarray(0, 4).toString("ascii") !== "RIFF" || buf.subarray(8, 12).toString("ascii") !== "WEBP") {
    return { valid: false, width: null, height: null, sizeBytes: buf.length };
  }
  const chunkType = buf.subarray(12, 16).toString("ascii");
  if (chunkType === "VP8 " && buf.length >= 30) {
    if (buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      return { valid: width > 0 && height > 0, width, height, sizeBytes: buf.length };
    }
  } else if (chunkType === "VP8L" && buf.length >= 25) {
    if (buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { valid: width > 0 && height > 0, width, height, sizeBytes: buf.length };
    }
  } else if (chunkType === "VP8X" && buf.length >= 30) {
    const width = 1 + buf[24] + (buf[25] << 8) + (buf[26] << 16);
    const height = 1 + buf[27] + (buf[28] << 8) + (buf[29] << 16);
    return { valid: width > 0 && height > 0, width, height, sizeBytes: buf.length };
  }
  return { valid: false, width: null, height: null, sizeBytes: buf.length };
}

function parseImageMeta(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) {
    return { valid: false, mimeType: null, ext: null, width: null, height: null, sizeBytes: buf ? buf.length : 0 };
  }
  const png = parsePngMeta(buf);
  if (png.valid) return { ...png, mimeType: "image/png", ext: ".png" };
  const jpg = parseJpegMeta(buf);
  if (jpg.valid) return { ...jpg, mimeType: "image/jpeg", ext: ".jpg" };
  const webp = parseWebpMeta(buf);
  if (webp.valid) return { ...webp, mimeType: "image/webp", ext: ".webp" };
  return { valid: false, mimeType: null, ext: null, width: null, height: null, sizeBytes: buf.length };
}

function normalizeDeclaredMime(mime) {
  const low = String(mime || "").split(";")[0].trim().toLowerCase();
  if (low === "image/jpg") return "image/jpeg";
  return low;
}

function validateUploadedImage({ imageDataUrl, imageBase64, mimeType, filename }) {
  let declaredMime = normalizeDeclaredMime(mimeType);
  let rawB64 = "";

  if (typeof imageDataUrl === "string" && imageDataUrl.trim()) {
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(imageDataUrl.trim());
    if (!match) {
      return { ok: false, status: 400, error: "Invalid image data URL. Please upload a valid PNG, JPEG, or WebP file." };
    }
    declaredMime = normalizeDeclaredMime(match[1]);
    rawB64 = match[2].replace(/\s+/g, "");
  } else if (typeof imageBase64 === "string" && imageBase64.trim()) {
    rawB64 = imageBase64.trim().replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/=]+$/.test(rawB64)) {
      return { ok: false, status: 400, error: "Invalid base64 image payload." };
    }
  } else {
    return { ok: false, status: 400, error: "Please upload an image (PNG, JPEG, or WebP) before enhancing." };
  }

  if (declaredMime && !ALLOWED_IMAGE_TYPES[declaredMime]) {
    return { ok: false, status: 400, error: `Unsupported image type (${declaredMime}). Allowed formats: PNG, JPEG, WebP.` };
  }

  const cleanFilename = sanitizeFilename(filename, declaredMime && ALLOWED_IMAGE_TYPES[declaredMime] ? ALLOWED_IMAGE_TYPES[declaredMime].ext : ".png");
  const suppliedExt = path.extname(String(filename || "").trim()).toLowerCase();
  if (suppliedExt && !EXT_TO_MIME[suppliedExt]) {
    return { ok: false, status: 400, error: `Unsupported file extension (${suppliedExt}). Allowed formats: .png, .jpg, .jpeg, .webp.` };
  }

  const approxBytes = Math.floor((rawB64.length * 3) / 4);
  if (approxBytes > MAX_UPLOAD_BYTES + 1024) {
    return { ok: false, status: 413, error: `Uploaded image exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB size limit.` };
  }

  const buffer = Buffer.from(rawB64, "base64");
  if (buffer.length < MIN_UPLOAD_BYTES) {
    return { ok: false, status: 400, error: "Uploaded image file is empty or too small." };
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: `Uploaded image exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB size limit.` };
  }

  const meta = parseImageMeta(buffer);
  if (!meta.valid || !meta.mimeType || !ALLOWED_IMAGE_TYPES[meta.mimeType]) {
    return { ok: false, status: 400, error: "File could not be verified as a valid PNG, JPEG, or WebP image." };
  }

  if (declaredMime && declaredMime !== meta.mimeType) {
    return { ok: false, status: 400, error: `File contents (${meta.mimeType}) do not match declared type (${declaredMime}).` };
  }
  if (suppliedExt && EXT_TO_MIME[suppliedExt] !== meta.mimeType) {
    return { ok: false, status: 400, error: `File extension (${suppliedExt}) does not match actual image format (${meta.mimeType}).` };
  }

  if (meta.width < MIN_IMAGE_DIM || meta.height < MIN_IMAGE_DIM) {
    return { ok: false, status: 400, error: `Image dimensions (${meta.width}x${meta.height}) are too small. Minimum is ${MIN_IMAGE_DIM}x${MIN_IMAGE_DIM}px.` };
  }
  if (meta.width > MAX_IMAGE_DIM || meta.height > MAX_IMAGE_DIM || meta.width * meta.height > MAX_IMAGE_PIXELS) {
    return { ok: false, status: 400, error: `Image dimensions (${meta.width}x${meta.height}) exceed the maximum supported size (${MAX_IMAGE_DIM}x${MAX_IMAGE_DIM}px).` };
  }

  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  return {
    ok: true,
    buffer,
    mimeType: meta.mimeType,
    ext: meta.ext,
    width: meta.width,
    height: meta.height,
    sizeBytes: buffer.length,
    sha256,
    originalFilename: cleanFilename,
  };
}

function computeImg2ImgDimensions(srcWidth, srcHeight) {
  const w = Math.max(MIN_IMAGE_DIM, Number(srcWidth) || 768);
  const h = Math.max(MIN_IMAGE_DIM, Number(srcHeight) || 768);
  const maxSide = Math.max(w, h);
  let targetLong = maxSide;
  if (targetLong < 512) targetLong = 768;
  if (targetLong > 1024) targetLong = 1024;
  const scale = targetLong / maxSide;
  const scaledW = Math.min(1024, Math.max(512, Math.round((w * scale) / 64) * 64));
  const scaledH = Math.min(1024, Math.max(512, Math.round((h * scale) / 64) * 64));
  return { width: scaledW, height: scaledH };
}

function computeUpscalePreScale(srcWidth, srcHeight) {
  const w = Number(srcWidth) || 0;
  const h = Number(srcHeight) || 0;
  const maxSide = Math.max(w, h);
  if (!maxSide || maxSide <= MAX_UPSCALE_INPUT_SIDE) return null;
  const scale = MAX_UPSCALE_INPUT_SIDE / maxSide;
  return {
    width: Math.max(64, Math.round((w * scale) / 2) * 2),
    height: Math.max(64, Math.round((h * scale) / 2) * 2),
  };
}

function resolveEnhanceDenoise({ strength, denoise }) {
  if (typeof denoise === "number" && Number.isFinite(denoise)) {
    const clamped = Math.min(0.65, Math.max(0.25, Math.round(denoise * 100) / 100));
    const label = clamped <= 0.35 ? "subtle" : clamped >= 0.5 ? "creative" : "balanced";
    return { denoise: clamped, strength: label };
  }
  const key = String(strength || "balanced").trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(STRENGTH_TO_DENOISE, key)) {
    return { denoise: STRENGTH_TO_DENOISE[key], strength: key };
  }
  return { denoise: STRENGTH_TO_DENOISE.balanced, strength: "balanced" };
}

function buildZImageWorkflow({ prompt, negative, width, height, seed, clipType = "qwen_image", filenamePrefix = "mp_zimage" }) {
  return {
    "3": {
      class_type: "KSampler",
      inputs: {
        seed,
        steps: 8,
        cfg: 1.0,
        sampler_name: "euler",
        scheduler: "simple",
        denoise: 1.0,
        model: ["10", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: ["14", 0],
      },
    },
    "6": {
      class_type: "CLIPTextEncode",
      inputs: { text: prompt, clip: ["12", 0] },
    },
    "7": {
      class_type: "CLIPTextEncode",
      inputs: { text: negative, clip: ["12", 0] },
    },
    "8": {
      class_type: "VAEDecode",
      inputs: { samples: ["3", 0], vae: ["11", 0] },
    },
    "9": {
      class_type: "SaveImage",
      inputs: { filename_prefix: filenamePrefix, images: ["8", 0] },
    },
    "10": {
      class_type: "UnetLoaderGGUF",
      inputs: { unet_name: "z_image_turbo-Q8_0.gguf" },
    },
    "11": {
      class_type: "VAELoader",
      inputs: { vae_name: "zimage_vae.safetensors" },
    },
    "12": {
      class_type: "CLIPLoader",
      inputs: { clip_name: "zimage_te_merged.safetensors", type: clipType },
    },
    "14": {
      class_type: "EmptyLatentImage",
      inputs: { width, height, batch_size: 1 },
    },
  };
}

function buildUpscaleWorkflow({
  inputFilename,
  upscaleModel = "RealESRGAN_x4plus.pth",
  filenamePrefix = "mp_upscale",
  preScale = null,
}) {
  const wf = {
    "1": {
      class_type: "LoadImage",
      inputs: { image: inputFilename },
    },
    "2": {
      class_type: "UpscaleModelLoader",
      inputs: { model_name: upscaleModel },
    },
  };
  let imageLink = ["1", 0];
  if (preScale && preScale.width && preScale.height) {
    wf["10"] = {
      class_type: "ImageScale",
      inputs: {
        image: ["1", 0],
        upscale_method: "lanczos",
        width: preScale.width,
        height: preScale.height,
        crop: "disabled",
      },
    };
    imageLink = ["10", 0];
  }
  wf["3"] = {
    class_type: "ImageUpscaleWithModel",
    inputs: {
      upscale_model: ["2", 0],
      image: imageLink,
    },
  };
  wf["4"] = {
    class_type: "SaveImage",
    inputs: {
      filename_prefix: filenamePrefix,
      images: ["3", 0],
    },
  };
  return wf;
}

function buildImg2ImgWorkflow({
  inputFilename,
  prompt,
  negative,
  width,
  height,
  seed,
  denoise = 0.42,
  clipType = "qwen_image",
  filenamePrefix = "mp_refresh",
}) {
  return {
    "1": {
      class_type: "LoadImage",
      inputs: { image: inputFilename },
    },
    "2": {
      class_type: "ImageScale",
      inputs: {
        image: ["1", 0],
        upscale_method: "lanczos",
        width,
        height,
        crop: "disabled",
      },
    },
    "3": {
      class_type: "KSampler",
      inputs: {
        seed,
        steps: 8,
        cfg: 1.0,
        sampler_name: "euler",
        scheduler: "simple",
        denoise,
        model: ["10", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: ["5", 0],
      },
    },
    "5": {
      class_type: "VAEEncode",
      inputs: {
        pixels: ["2", 0],
        vae: ["11", 0],
      },
    },
    "6": {
      class_type: "CLIPTextEncode",
      inputs: { text: prompt, clip: ["12", 0] },
    },
    "7": {
      class_type: "CLIPTextEncode",
      inputs: { text: negative, clip: ["12", 0] },
    },
    "8": {
      class_type: "VAEDecode",
      inputs: { samples: ["3", 0], vae: ["11", 0] },
    },
    "9": {
      class_type: "SaveImage",
      inputs: { filename_prefix: filenamePrefix, images: ["8", 0] },
    },
    "10": {
      class_type: "UnetLoaderGGUF",
      inputs: { unet_name: "z_image_turbo-Q8_0.gguf" },
    },
    "11": {
      class_type: "VAELoader",
      inputs: { vae_name: "zimage_vae.safetensors" },
    },
    "12": {
      class_type: "CLIPLoader",
      inputs: { clip_name: "zimage_te_merged.safetensors", type: clipType },
    },
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 4000) {
  if (zeroPaidAiEnabled() && !trustedEndpoint(url).ok) {
    throw new Error("zero-paid-AI mode blocks unverified fleet media route");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, redirect: "manual", signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function probeWorker(worker) {
  const started = Date.now();
  try {
    const [queueRes, clipRes, upscaleLoaderRes, upscaleNodeRes, loadImgRes, vaeEncRes] = await Promise.all([
      fetchWithTimeout(`${worker.url}/queue`, {}, 3500),
      fetchWithTimeout(`${worker.url}/object_info/CLIPLoader`, {}, 3500).catch(() => ({ ok: false })),
      fetchWithTimeout(`${worker.url}/object_info/UpscaleModelLoader`, {}, 3500).catch(() => ({ ok: false })),
      fetchWithTimeout(`${worker.url}/object_info/ImageUpscaleWithModel`, {}, 3500).catch(() => ({ ok: false })),
      fetchWithTimeout(`${worker.url}/object_info/LoadImage`, {}, 3500).catch(() => ({ ok: false })),
      fetchWithTimeout(`${worker.url}/object_info/VAEEncode`, {}, 3500).catch(() => ({ ok: false })),
    ]);
    if (!queueRes.ok) {
      return {
        name: worker.name,
        url: worker.url,
        healthy: false,
        canUpscale: false,
        canImg2Img: false,
        upscaleModel: null,
        error: `queue HTTP ${queueRes.status}`,
      };
    }
    const qData = await queueRes.json().catch(() => ({}));
    const running = Array.isArray(qData.queue_running) ? qData.queue_running.length : 0;
    const pending = Array.isArray(qData.queue_pending) ? qData.queue_pending.length : 0;

    let clipType = "qwen_image";
    let hasZImageTe = true;
    if (clipRes && clipRes.ok) {
      const cData = await clipRes.json().catch(() => null);
      const req = cData && cData.CLIPLoader && cData.CLIPLoader.input && cData.CLIPLoader.input.required;
      const types = extractComboOptions(req && req.type);
      const names = extractComboOptions(req && req.clip_name);
      if (types.length && !types.includes("qwen_image") && types.includes("lumina2")) {
        clipType = "lumina2";
      }
      if (names.length) {
        hasZImageTe = names.some((n) => String(n).includes("zimage_te_merged"));
      }
    }

    let upscaleModel = null;
    if (upscaleLoaderRes && upscaleLoaderRes.ok) {
      const uData = await upscaleLoaderRes.json().catch(() => null);
      const req = uData && uData.UpscaleModelLoader && uData.UpscaleModelLoader.input && uData.UpscaleModelLoader.input.required;
      const models = extractComboOptions(req && req.model_name);
      if (models.includes("RealESRGAN_x4plus.pth")) {
        upscaleModel = "RealESRGAN_x4plus.pth";
      } else if (models.length > 0) {
        upscaleModel = models[0];
      }
    }

    let hasUpscaleNode = false;
    if (upscaleNodeRes && upscaleNodeRes.ok) {
      const nData = await upscaleNodeRes.json().catch(() => null);
      hasUpscaleNode = Boolean(nData && nData.ImageUpscaleWithModel);
    }

    let hasLoadImage = false;
    if (loadImgRes && loadImgRes.ok) {
      const lData = await loadImgRes.json().catch(() => null);
      hasLoadImage = Boolean(lData && lData.LoadImage);
    }

    let hasVaeEncode = false;
    if (vaeEncRes && vaeEncRes.ok) {
      const vData = await vaeEncRes.json().catch(() => null);
      hasVaeEncode = Boolean(vData && vData.VAEEncode);
    }

    const canUpscale = Boolean(hasLoadImage && hasUpscaleNode && upscaleModel);
    const canImg2Img = Boolean(hasZImageTe && hasLoadImage && hasVaeEncode);

    return {
      name: worker.name,
      url: worker.url,
      healthy: hasZImageTe,
      canUpscale,
      canImg2Img,
      upscaleModel,
      running,
      pending,
      load: running + pending,
      clipType,
      probeMs: Date.now() - started,
      error: hasZImageTe ? null : "zimage_te_merged missing",
    };
  } catch (err) {
    return {
      name: worker.name,
      url: worker.url,
      healthy: false,
      canUpscale: false,
      canImg2Img: false,
      upscaleModel: null,
      running: 0,
      pending: 0,
      load: 999,
      clipType: "qwen_image",
      probeMs: Date.now() - started,
      error: err.message || "unreachable",
    };
  }
}

let cachedImageStatus = null;
let cachedImageStatusAt = 0;
const IMAGE_STATUS_CACHE_MS = 20 * 1000;
const workerPenalties = new Map(); // key: `${op}:${workerName}` -> penaltyUntilMs

function penalizeWorker(op, workerName, ms = 5 * 60 * 1000) {
  workerPenalties.set(`${op}:${workerName}`, Date.now() + ms);
}

function workerPenaltyScore(op, workerName) {
  const until = workerPenalties.get(`${op}:${workerName}`) || 0;
  return until > Date.now() ? 1 : 0;
}

function rankWorkersForOp(workers, op) {
  return [...workers].sort(
    (a, b) =>
      workerPenaltyScore(op, a.name) - workerPenaltyScore(op, b.name)
      || a.load - b.load
      || a.probeMs - b.probeMs
  );
}

async function getImageFleetStatus({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedImageStatus && Date.now() - cachedImageStatusAt < IMAGE_STATUS_CACHE_MS) {
    return cachedImageStatus;
  }
  const configured = loadConfiguredWorkers();
  const templates = loadPromptTemplates();
  if (configured.length === 0) {
    return {
      configured: false,
      connected: false,
      status: "offline",
      provider: "fleet-zimage-comfyui",
      healthyCount: 0,
      totalCount: 0,
      templatesCount: templates.length,
      workers: [],
      enhancement: {
        connected: false,
        status: "offline",
        healthyLaneCount: 0,
        totalLaneCount: 0,
        upscaleAvailable: false,
        upscaleLaneCount: 0,
        upscaleModel: null,
        img2imgAvailable: false,
        img2imgLaneCount: 0,
        maxUploadBytes: MAX_UPLOAD_BYTES,
        supportedFormats: Object.keys(ALLOWED_IMAGE_TYPES),
        details: "No owned fleet ComfyUI workers configured",
      },
      details: "No z-image workers found in worker-tunnels.json",
      checkedAt: new Date().toISOString(),
    };
  }
  const workers = await Promise.all(configured.map(probeWorker));
  const healthy = rankWorkersForOp(workers.filter((w) => w.healthy), "generate");
  const upscaleHealthy = rankWorkersForOp(workers.filter((w) => w.canUpscale), "upscale");
  const img2imgHealthy = rankWorkersForOp(workers.filter((w) => w.canImg2Img), "img2img");
  const enhanceCapableCount = workers.filter((w) => w.canUpscale || w.canImg2Img).length;

  const status = healthy.length >= 2 ? "connected" : healthy.length === 1 ? "degraded" : "offline";
  const enhanceStatus = enhanceCapableCount >= 2 ? "connected" : enhanceCapableCount === 1 ? "degraded" : "offline";

  const capabilitiesSummary = [
    upscaleHealthy.length > 0 ? `Upscale (${upscaleHealthy.length} lanes)` : "Upscale unavailable",
    img2imgHealthy.length > 0 ? `AI Refresh (${img2imgHealthy.length} lanes)` : "AI Refresh unavailable",
  ].join(" · ");

  const out = {
    configured: true,
    connected: healthy.length > 0,
    status,
    provider: "fleet-zimage-comfyui",
    healthyCount: healthy.length,
    totalCount: workers.length,
    templatesCount: templates.length,
    workers: workers.map((w) => ({
      name: w.name,
      healthy: w.healthy,
      canUpscale: Boolean(w.canUpscale),
      canImg2Img: Boolean(w.canImg2Img),
      upscaleModel: w.upscaleModel || null,
      running: w.running,
      pending: w.pending,
      clipType: w.clipType,
      probeMs: w.probeMs,
      error: w.error,
    })),
    enhancement: {
      connected: enhanceCapableCount > 0,
      status: enhanceStatus,
      healthyLaneCount: enhanceCapableCount,
      totalLaneCount: workers.length,
      upscaleAvailable: upscaleHealthy.length > 0,
      upscaleLaneCount: upscaleHealthy.length,
      upscaleModel: upscaleHealthy[0] ? upscaleHealthy[0].upscaleModel : null,
      img2imgAvailable: img2imgHealthy.length > 0,
      img2imgLaneCount: img2imgHealthy.length,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      supportedFormats: Object.keys(ALLOWED_IMAGE_TYPES),
      details: enhanceCapableCount > 0
        ? `${enhanceCapableCount}/${workers.length} owned GPU lanes ready · ${capabilitiesSummary}`
        : `0/${workers.length} enhancement GPU lanes reachable`,
    },
    _rankedHealthy: healthy,
    _rankedUpscale: upscaleHealthy,
    _rankedImg2Img: img2imgHealthy,
    details: healthy.length > 0
      ? `${healthy.length}/${workers.length} owned z-image GPU worker${healthy.length === 1 ? "" : "s"} online (free fleet)`
      : `0/${workers.length} z-image GPU workers reachable`,
    checkedAt: new Date().toISOString(),
  };
  cachedImageStatus = out;
  cachedImageStatusAt = Date.now();
  return out;
}

function sanitizePublicImageRecord(record) {
  if (!record || typeof record !== "object") return record;
  const { endpoint, filePath, localPath, ...safe } = record;
  return safe;
}

function readImageHistory() {
  try {
    const raw = JSON.parse(fs.readFileSync(historyFilePath(), "utf8"));
    return Array.isArray(raw) ? raw.map(sanitizePublicImageRecord) : [];
  } catch {
    return [];
  }
}

function writeImageHistory(items) {
  const dir = imagesRootDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = historyFilePath();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items.slice(0, 100).map(sanitizePublicImageRecord), null, 2));
  fs.renameSync(tmp, file);
}

function appendImageHistory(record) {
  const clean = sanitizePublicImageRecord(record);
  const existing = readImageHistory().filter((item) => item.id !== clean.id);
  const next = [clean, ...existing];
  writeImageHistory(next);
  return clean;
}

function findStoredImageFile(id) {
  if (!/^[a-zA-Z0-9_-]+$/.test(String(id || ""))) return null;
  const dir = imagesRootDir();
  for (const [ext, mimeType] of [
    [".png", "image/png"],
    [".jpg", "image/jpeg"],
    [".webp", "image/webp"],
  ]) {
    const candidate = assertPathInsideImagesRoot(path.join(dir, `${id}${ext}`));
    if (fs.existsSync(candidate)) {
      return { filePath: candidate, ext, mimeType };
    }
  }
  return null;
}

function persistUploadedSource(validated) {
  const sourceId = `src_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const dir = imagesRootDir();
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${sourceId}${validated.ext}`;
  const filePath = assertPathInsideImagesRoot(path.join(dir, filename));
  fs.writeFileSync(filePath, validated.buffer);
  return {
    sourceImageId: sourceId,
    sourceImageUrl: `/api/image/file/${sourceId}`,
    sourceFilename: validated.originalFilename,
    sourceMimeType: validated.mimeType,
    sourceExt: validated.ext,
    sourceWidth: validated.width,
    sourceHeight: validated.height,
    sourceBytes: validated.sizeBytes,
    sourceSha256: validated.sha256,
    buffer: validated.buffer,
  };
}

function loadExistingSourceImage(sourceImageId) {
  const found = findStoredImageFile(sourceImageId);
  if (!found) return null;
  const buffer = fs.readFileSync(found.filePath);
  const meta = parseImageMeta(buffer);
  if (!meta.valid) return null;
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  return {
    sourceImageId,
    sourceImageUrl: `/api/image/file/${sourceImageId}`,
    sourceFilename: `${sourceImageId}${found.ext}`,
    sourceMimeType: meta.mimeType,
    sourceExt: meta.ext,
    sourceWidth: meta.width,
    sourceHeight: meta.height,
    sourceBytes: buffer.length,
    sourceSha256: sha256,
    buffer,
  };
}

async function uploadImageToComfyWorker(worker, buffer, mimeType, uploadName) {
  const safeName = sanitizeFilename(uploadName, ".png").replace(/["\r\n]/g, "_");
  const boundary = `----mpFleetBoundary${crypto.randomBytes(12).toString("hex")}`;
  const headerPart = Buffer.from(
    `--${boundary}\r\n`
    + `Content-Disposition: form-data; name="image"; filename="${safeName}"\r\n`
    + `Content-Type: ${mimeType || "image/png"}\r\n\r\n`,
    "utf8"
  );
  const overwritePart = Buffer.from(
    `\r\n--${boundary}\r\n`
    + `Content-Disposition: form-data; name="overwrite"\r\n\r\n`
    + `true\r\n`
    + `--${boundary}--\r\n`,
    "utf8"
  );
  const body = Buffer.concat([headerPart, buffer, overwritePart]);

  const res = await fetchWithTimeout(
    `${worker.url}/upload/image`,
    {
      method: "POST",
      headers: {
        "Content-Type": `multipart/form-data; boundary=${boundary}`,
        "Content-Length": String(body.length),
      },
      body,
    },
    30000
  );
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`${worker.name} /upload/image HTTP ${res.status}: ${errBody.slice(0, 180)}`);
  }
  const data = await res.json().catch(() => ({}));
  if (!data || !data.name) {
    throw new Error(`${worker.name} /upload/image returned no filename`);
  }
  return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
}

async function submitAndWaitComfyImage(worker, workflow, onStage, { timeoutMs = 240000, stageLabel = "Rendering" } = {}) {
  onStage && onStage("submitting", `Submitting to ${worker.name}...`);
  const submitRes = await fetchWithTimeout(
    `${worker.url}/prompt`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow }),
    },
    20000
  );
  if (!submitRes.ok) {
    const errBody = await submitRes.text().catch(() => "");
    throw new Error(`${worker.name} /prompt HTTP ${submitRes.status}: ${errBody.slice(0, 200)}`);
  }
  const submitJson = await submitRes.json();
  const promptId = submitJson && submitJson.prompt_id;
  if (!promptId) throw new Error(`${worker.name} returned no prompt_id`);

  onStage && onStage("rendering", `${stageLabel} on ${worker.name} (prompt ${promptId.slice(0, 8)})...`);
  const deadline = Date.now() + timeoutMs;
  let imageRef = null;
  while (Date.now() < deadline) {
    const histRes = await fetchWithTimeout(`${worker.url}/history/${encodeURIComponent(promptId)}`, {}, 15000);
    if (histRes.ok) {
      const hist = await histRes.json().catch(() => ({}));
      const entry = hist && hist[promptId];
      if (entry) {
        const outputs = entry.outputs || {};
        for (const nodeOut of Object.values(outputs)) {
          if (nodeOut && Array.isArray(nodeOut.images) && nodeOut.images.length > 0) {
            imageRef = nodeOut.images[0];
            break;
          }
        }
        if (imageRef) break;
        const st = entry.status || {};
        if (st.status_str === "error") {
          throw new Error(`${worker.name} ComfyUI execution error: ${JSON.stringify(st.messages || st).slice(0, 260)}`);
        }
      }
    }
    await new Promise((r) => setTimeout(r, 2000));
  }

  if (!imageRef) {
    throw new Error(`${worker.name} timed out waiting for image output`);
  }

  onStage && onStage("downloading", `Downloading enhanced PNG from ${worker.name}...`);
  const params = new URLSearchParams({
    filename: imageRef.filename || "",
    subfolder: imageRef.subfolder || "",
    type: imageRef.type || "output",
  });
  const viewRes = await fetchWithTimeout(`${worker.url}/view?${params.toString()}`, {}, 45000);
  if (!viewRes.ok) {
    throw new Error(`${worker.name} /view HTTP ${viewRes.status}`);
  }
  const arrayBuf = await viewRes.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  const png = parsePngMeta(buf);
  if (!png.valid || png.sizeBytes < 2048) {
    throw new Error(`${worker.name} returned invalid or empty PNG (${png.sizeBytes} bytes)`);
  }

  const id = `img_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const dir = imagesRootDir();
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${id}.png`;
  const filePath = assertPathInsideImagesRoot(path.join(dir, filename));
  fs.writeFileSync(filePath, buf);

  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  return {
    id,
    filename,
    imageUrl: `/api/image/file/${id}`,
    promptId,
    width: png.width,
    height: png.height,
    sizeBytes: png.sizeBytes,
    sha256,
  };
}

async function runOnWorker(worker, compiled, seed, onStage) {
  const started = Date.now();
  const wf = buildZImageWorkflow({
    prompt: compiled.compiledPrompt,
    negative: compiled.negativePrompt,
    width: compiled.width,
    height: compiled.height,
    seed,
    clipType: worker.clipType || "qwen_image",
    filenamePrefix: `mp_${Date.now()}`,
  });

  const saved = await submitAndWaitComfyImage(worker, wf, onStage, {
    timeoutMs: 240000,
    stageLabel: "Rendering",
  });

  return {
    ...saved,
    operation: "generate",
    operationLabel: "Generated Image",
    lane: worker.name,
    model: "z_image_turbo-Q8_0.gguf",
    seed,
    latencyMs: Date.now() - started,
    width: saved.width || compiled.width,
    height: saved.height || compiled.height,
    templateId: compiled.templateId,
    templateName: compiled.templateName,
    templateSource: compiled.templateSource,
    compiledPrompt: compiled.compiledPrompt,
    negativePrompt: compiled.negativePrompt,
    aspect: compiled.aspect,
    createdAt: new Date().toISOString(),
  };
}

async function runEnhanceOnWorker(worker, { operation, source, compiled, seed, denoise, strength }, onStage) {
  const started = Date.now();
  const uploadName = `${source.sourceImageId}${source.sourceExt}`;
  onStage && onStage("uploading", `Uploading source image to ${worker.name}...`);
  const remoteInputName = await uploadImageToComfyWorker(worker, source.buffer, source.sourceMimeType, uploadName);

  let workflow;
  let modelUsed;
  let stageLabel;
  if (operation === "upscale") {
    modelUsed = worker.upscaleModel || "RealESRGAN_x4plus.pth";
    const preScale = computeUpscalePreScale(source.sourceWidth, source.sourceHeight);
    workflow = buildUpscaleWorkflow({
      inputFilename: remoteInputName,
      upscaleModel: modelUsed,
      filenamePrefix: `mp_up_${Date.now()}`,
      preScale,
    });
    stageLabel = "Upscaling (RealESRGAN 4x)";
  } else {
    modelUsed = "z_image_turbo-Q8_0.gguf";
    const dims = computeImg2ImgDimensions(source.sourceWidth, source.sourceHeight);
    workflow = buildImg2ImgWorkflow({
      inputFilename: remoteInputName,
      prompt: compiled.compiledPrompt,
      negative: compiled.negativePrompt,
      width: dims.width,
      height: dims.height,
      seed,
      denoise,
      clipType: worker.clipType || "qwen_image",
      filenamePrefix: `mp_ref_${Date.now()}`,
    });
    stageLabel = "Refreshing image on Z-Image GPU";
  }

  const saved = await submitAndWaitComfyImage(worker, workflow, onStage, {
    timeoutMs: 240000,
    stageLabel,
  });

  return {
    ...saved,
    operation,
    operationLabel: operation === "upscale" ? "Enhanced / Upscaled (4x)" : "AI Refresh / Variation",
    sourceImageId: source.sourceImageId,
    sourceImageUrl: source.sourceImageUrl,
    sourceFilename: source.sourceFilename,
    sourceWidth: source.sourceWidth,
    sourceHeight: source.sourceHeight,
    sourceBytes: source.sourceBytes,
    sourceSha256: source.sourceSha256,
    sourceMimeType: source.sourceMimeType,
    lane: worker.name,
    model: modelUsed,
    seed: operation === "img2img" ? seed : null,
    denoise: operation === "img2img" ? denoise : null,
    strength: operation === "img2img" ? strength : null,
    latencyMs: Date.now() - started,
    templateId: operation === "upscale" ? "realesrgan_x4_upscale" : compiled.templateId,
    templateName: operation === "upscale" ? "RealESRGAN 4x Upscale" : compiled.templateName,
    templateSource: operation === "upscale" ? "fleet_realesrgan_upscale" : compiled.templateSource,
    compiledPrompt: operation === "upscale" ? "" : compiled.compiledPrompt,
    negativePrompt: operation === "upscale" ? "" : compiled.negativePrompt,
    aspect: `${saved.width}x${saved.height}`,
    createdAt: new Date().toISOString(),
  };
}

function mountImageFleet(app) {
  const jobs = new Map();

  function pruneOldJobs() {
    if (jobs.size <= 50) return;
    const keys = Array.from(jobs.keys());
    for (const k of keys.slice(0, keys.length - 50)) jobs.delete(k);
  }

  app.get("/api/image/status", async (req, res) => {
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const status = await getImageFleetStatus({ forceRefresh });
    const { _rankedHealthy, _rankedUpscale, _rankedImg2Img, ...publicStatus } = status;
    res.json(publicStatus);
  });

  app.get("/api/image/templates", (req, res) => {
    const templates = loadPromptTemplates().map((t) => ({
      id: t.id,
      name: t.name,
      category: t.category,
      aspect: t.aspect,
      source: t.source,
      description: t.description,
    }));
    res.json({ templates });
  });

  app.get("/api/image/history", (req, res) => {
    res.json({ images: readImageHistory() });
  });

  app.delete("/api/image/history/:id", (req, res) => {
    const id = String(req.params.id || "");
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ error: "Invalid image id." });
      return;
    }
    const items = readImageHistory();
    const next = items.filter((it) => it.id !== id);
    writeImageHistory(next);
    try {
      const studioPath = process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
      const studio = JSON.parse(fs.readFileSync(studioPath, "utf8"));
      if (Array.isArray(studio.images) && studio.images.some((im) => im && im.id === id)) {
        studio.images = studio.images.filter((im) => !im || im.id !== id);
        const tmp = `${studioPath}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(studio, null, 2));
        fs.renameSync(tmp, studioPath);
      }
    } catch { /* studio cascade is best-effort */ }
    const found = findStoredImageFile(id);
    if (found) {
      try { fs.unlinkSync(found.filePath); } catch { /* ignore missing file */ }
    }
    res.json({ ok: true, id });
  });

  app.get("/api/image/file/:id", (req, res) => {
    const id = String(req.params.id || "");
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ error: "Invalid image id." });
      return;
    }
    const found = findStoredImageFile(id);
    if (!found) {
      res.status(404).json({ error: "Image not found." });
      return;
    }
    res.setHeader("Content-Type", found.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.sendFile(path.resolve(found.filePath));
  });

  app.get("/api/image/jobs/:jobId", (req, res) => {
    const job = jobs.get(String(req.params.jobId || ""));
    if (!job) {
      res.status(404).json({ error: "Image generation job not found." });
      return;
    }
    res.json({
      jobId: job.jobId,
      operation: job.operation || "generate",
      status: job.status,
      stage: job.stage,
      message: job.message,
      lane: job.lane,
      attempts: job.attempts,
      elapsedMs: Date.now() - job.startedAt,
      sourceImageId: job.sourceImageId || null,
      sourceImageUrl: job.sourceImageUrl || null,
      templateId: job.compiled ? job.compiled.templateId : null,
      templateName: job.compiled ? job.compiled.templateName : null,
      compiledPrompt: job.compiled ? job.compiled.compiledPrompt : "",
      image: job.image ? sanitizePublicImageRecord(job.image) : null,
      error: job.error || null,
    });
  });

  app.post("/api/image/generate", express.json({ limit: "1mb" }), async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const subject = String(body.prompt || body.subject || "").trim();
    if (!subject) {
      res.status(400).json({ error: "Please enter an image subject or prompt." });
      return;
    }

    const compiled = compileFleetPrompt({
      subject,
      templateId: body.templateId || "auto",
      clientName: body.clientName || body.client || "",
      industry: body.industry || "",
      brandColors: body.brandColors || body.colors || "",
      style: body.style || "",
      aspect: body.aspect || "1:1",
      width: body.width,
      height: body.height,
      negativeExtra: body.negative || "",
    });

    const fleet = await getImageFleetStatus({ forceRefresh: true });
    const candidates = Array.isArray(fleet._rankedHealthy) ? fleet._rankedHealthy : [];
    if (candidates.length === 0) {
      res.status(503).json({
        error: "No healthy owned z-image GPU workers are currently available. Please retry shortly.",
        fleet: { healthyCount: 0, totalCount: fleet.totalCount },
      });
      return;
    }

    const jobId = `job_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const seed = Number.isInteger(body.seed) ? body.seed : Math.floor(Math.random() * 2147483647);
    const job = {
      jobId,
      operation: "generate",
      status: "running",
      stage: "queued",
      message: `Starting on ${candidates[0].name}...`,
      lane: candidates[0].name,
      attempts: [],
      startedAt: Date.now(),
      compiled,
      image: null,
      error: null,
    };
    jobs.set(jobId, job);
    pruneOldJobs();

    const workerPromise = (async () => {
      const errors = [];
      for (const worker of candidates.slice(0, 6)) {
        job.lane = worker.name;
        job.attempts.push(worker.name);
        try {
          const result = await runOnWorker(worker, compiled, seed, (stage, message) => {
            job.stage = stage;
            job.message = message;
          });
          const record = appendImageHistory({
            ...result,
            subject,
            clientId: body.clientId || "",
            clientName: body.clientName || body.client || "",
            style: body.style || "",
          });
          job.image = record;
          job.status = "completed";
          job.stage = "completed";
          job.message = `Rendered on ${worker.name} in ${(result.latencyMs / 1000).toFixed(1)}s`;
          return record;
        } catch (err) {
          penalizeWorker("generate", worker.name);
          errors.push(`${worker.name}: ${err.message || "failed"}`);
          job.stage = "failover";
          job.message = `${worker.name} failed, failing over to next z-image worker...`;
        }
      }
      job.status = "failed";
      job.stage = "failed";
      job.error = `All attempted z-image workers failed: ${errors.join(" | ")}`;
      job.message = job.error;
      return null;
    })();

    const requestedWait = body.waitMs !== undefined ? Number(body.waitMs) : 15000;
    const waitMs = Math.min(Math.max(Number.isFinite(requestedWait) ? requestedWait : 15000, 0), 90000);

    if (waitMs > 0) {
      let waitTimer;
      await Promise.race([
        workerPromise,
        new Promise((resolve) => { waitTimer = setTimeout(resolve, waitMs); }),
      ]);
      clearTimeout(waitTimer);
    }

    if (job.status === "completed" && job.image) {
      res.status(200).json({
        jobId,
        status: "completed",
        image: job.image,
      });
      return;
    }
    if (job.status === "failed") {
      res.status(502).json({
        jobId,
        status: "failed",
        error: job.error,
        attempts: job.attempts,
      });
      return;
    }
    res.status(202).json({
      jobId,
      status: job.status,
      stage: job.stage,
      message: job.message,
      lane: job.lane,
      templateId: compiled.templateId,
      templateName: compiled.templateName,
      compiledPrompt: compiled.compiledPrompt,
      pollUrl: `/api/image/jobs/${jobId}`,
    });
  });

  app.post(
    "/api/image/enhance",
    (req, res, next) => {
      express.json({ limit: "16mb" })(req, res, (err) => {
        if (!err) return next();
        if (err.type === "entity.too.large" || err.status === 413) {
          res.status(413).json({
            error: `Uploaded image exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB size limit.`,
          });
          return;
        }
        res.status(400).json({ error: "Invalid JSON upload payload." });
      });
    },
    async (req, res) => {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const rawOp = String(body.operation || body.mode || "upscale").trim().toLowerCase();
      const operation = rawOp === "refresh" || rawOp === "variation" || rawOp === "img2img"
        ? "img2img"
        : rawOp === "upscale" || rawOp === "enhance"
        ? "upscale"
        : "";

      if (!operation) {
        res.status(400).json({ error: "Unsupported enhancement operation. Use 'upscale' or 'img2img'." });
        return;
      }

      let source = null;
      if (body.sourceImageId && !body.imageDataUrl && !body.imageBase64) {
        const sid = String(body.sourceImageId || "").trim();
        if (!/^[a-zA-Z0-9_-]+$/.test(sid)) {
          res.status(400).json({ error: "Invalid sourceImageId." });
          return;
        }
        source = loadExistingSourceImage(sid);
        if (!source) {
          res.status(404).json({ error: "Source image not found." });
          return;
        }
      } else {
        const validated = validateUploadedImage({
          imageDataUrl: body.imageDataUrl,
          imageBase64: body.imageBase64,
          mimeType: body.mimeType,
          filename: body.filename,
        });
        if (!validated.ok) {
          res.status(validated.status || 400).json({ error: validated.error });
          return;
        }
        source = persistUploadedSource(validated);
      }

      const fleet = await getImageFleetStatus({ forceRefresh: true });
      const candidates = operation === "upscale"
        ? (Array.isArray(fleet._rankedUpscale) ? fleet._rankedUpscale : [])
        : (Array.isArray(fleet._rankedImg2Img) ? fleet._rankedImg2Img : []);

      if (candidates.length === 0) {
        res.status(503).json({
          error: operation === "upscale"
            ? "No owned fleet RealESRGAN upscale GPU workers are currently available. Please retry shortly."
            : "No owned fleet z-image AI Refresh GPU workers are currently available. Please retry shortly.",
          enhancement: fleet.enhancement,
        });
        return;
      }

      const userPrompt = String(body.prompt || body.instructions || "").trim();
      const { denoise, strength } = resolveEnhanceDenoise({
        strength: body.strength,
        denoise: body.denoise !== undefined ? Number(body.denoise) : undefined,
      });
      const compiled = operation === "img2img"
        ? compileEnhanceRefreshPrompt({
            prompt: userPrompt,
            style: body.style || "",
            clientName: body.clientName || body.client || "",
            industry: body.industry || "",
            brandColors: body.brandColors || body.colors || "",
            templateId: body.templateId || "auto",
            negativeExtra: body.negative || "",
          })
        : {
            templateId: "realesrgan_x4_upscale",
            templateName: "RealESRGAN 4x Upscale",
            templateSource: "fleet_realesrgan_upscale",
            compiledPrompt: "",
            negativePrompt: "",
          };

      const seed = Number.isInteger(body.seed) ? body.seed : Math.floor(Math.random() * 2147483647);
      const jobId = `enh_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
      const displaySubject = userPrompt
        ? `${operation === "upscale" ? "Enhanced" : "AI Refresh"}: ${userPrompt}`
        : `${operation === "upscale" ? "Enhanced / Upscaled" : "AI Refreshed"}: ${source.sourceFilename}`;

      const job = {
        jobId,
        operation,
        status: "running",
        stage: "queued",
        message: `Starting ${operation === "upscale" ? "4x upscale" : "AI refresh"} on ${candidates[0].name}...`,
        lane: candidates[0].name,
        attempts: [],
        startedAt: Date.now(),
        sourceImageId: source.sourceImageId,
        sourceImageUrl: source.sourceImageUrl,
        compiled,
        image: null,
        error: null,
      };
      jobs.set(jobId, job);
      pruneOldJobs();

      const workerPromise = (async () => {
        const errors = [];
        for (const worker of candidates.slice(0, 6)) {
          job.lane = worker.name;
          job.attempts.push(worker.name);
          try {
            const result = await runEnhanceOnWorker(
              worker,
              { operation, source, compiled, seed, denoise, strength },
              (stage, message) => {
                job.stage = stage;
                job.message = message;
              }
            );
            const record = appendImageHistory({
              ...result,
              subject: displaySubject,
              userPrompt,
              clientId: body.clientId || "",
              clientName: body.clientName || body.client || "",
              style: body.style || "",
            });
            job.image = record;
            job.status = "completed";
            job.stage = "completed";
            job.message = `${operation === "upscale" ? "Upscaled" : "Refreshed"} on ${worker.name} in ${(result.latencyMs / 1000).toFixed(1)}s`;
            return record;
          } catch (err) {
            penalizeWorker(operation, worker.name);
            errors.push(`${worker.name}: ${err.message || "failed"}`);
            job.stage = "failover";
            job.message = `${worker.name} failed, failing over to next owned GPU worker...`;
          }
        }
        job.status = "failed";
        job.stage = "failed";
        job.error = `All attempted enhancement workers failed: ${errors.join(" | ")}`;
        job.message = job.error;
        return null;
      })();

      const requestedWait = body.waitMs !== undefined ? Number(body.waitMs) : 12000;
      const waitMs = Math.min(Math.max(Number.isFinite(requestedWait) ? requestedWait : 12000, 0), 90000);

      if (waitMs > 0) {
        let waitTimer = null;
        const waitTimeout = new Promise((resolve) => { waitTimer = setTimeout(resolve, waitMs); });
        try {
          await Promise.race([workerPromise, waitTimeout]);
        } finally {
          clearTimeout(waitTimer);
        }
      }

      if (job.status === "completed" && job.image) {
        res.status(200).json({
          jobId,
          operation,
          status: "completed",
          sourceImageId: source.sourceImageId,
          sourceImageUrl: source.sourceImageUrl,
          image: job.image,
        });
        return;
      }
      if (job.status === "failed") {
        res.status(502).json({
          jobId,
          operation,
          status: "failed",
          error: job.error,
          attempts: job.attempts,
        });
        return;
      }
      res.status(202).json({
        jobId,
        operation,
        status: job.status,
        stage: job.stage,
        message: job.message,
        lane: job.lane,
        sourceImageId: source.sourceImageId,
        sourceImageUrl: source.sourceImageUrl,
        templateId: compiled.templateId,
        templateName: compiled.templateName,
        compiledPrompt: compiled.compiledPrompt,
        pollUrl: `/api/image/jobs/${jobId}`,
      });
    }
  );
}

function clearImageStatusCache() {
  cachedImageStatus = null;
  cachedImageStatusAt = 0;
  workerPenalties.clear();
}

module.exports = {
  mountImageFleet,
  loadPromptTemplates,
  loadConfiguredWorkers,
  compileFleetPrompt,
  compileEnhanceRefreshPrompt,
  buildZImageWorkflow,
  buildUpscaleWorkflow,
  buildImg2ImgWorkflow,
  getImageFleetStatus,
  readImageHistory,
  findStoredImageFile,
  runOnWorker,
  parsePngMeta,
  parseJpegMeta,
  parseWebpMeta,
  parseImageMeta,
  validateUploadedImage,
  sanitizeFilename,
  extractComboOptions,
  computeImg2ImgDimensions,
  computeUpscalePreScale,
  resolveEnhanceDenoise,
  clearImageStatusCache,
  MAX_UPLOAD_BYTES,
};
