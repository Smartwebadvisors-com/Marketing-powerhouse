// videoFleet.js — LTX 2.5 video generation on the fleet's own GPUs (free lane, no paid APIs).
// Ported from the mp-gen operator console (which ported it from the fleet's canonical mesh_video.py).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { zeroPaidAiEnabled, privatePilotEnabled, trustedEndpoint } = require("./zeroAiPolicy");

const VIDEO_LANES = [
  {
    name: "ltx-pro6000",
    base: process.env.LTX_LANE_URL || "http://127.0.0.1:18204",
    ckpt: "ltx-2.5-22b-dev-transformer-bf16.safetensors",
    clip: "gemma4-12b-with-proj-ltx-2.5-bf16.safetensors",
    video_vae: "ltx-2.5-video-vae-bf16.safetensors",
    audio_vae: "ltx-2.5-audio-vae-bf16.safetensors",
    sampler_name: "res_multistep",
    model: "ltx-2.5-22b-dev-bf16 full-step CFG native audio+video",
    maxSeconds: 10,
  },
];

function videosRootDir() {
  const studioData = process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
  return path.join(path.dirname(studioData), "generated_videos");
}

function imagesRootDir() {
  if (process.env.STUDIO_IMAGES_DIR) return process.env.STUDIO_IMAGES_DIR;
  const studioData = process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
  return path.join(path.dirname(studioData), "generated_images");
}

function historyFilePath() {
  return path.join(videosRootDir(), "history.json");
}

function readVideoHistory() {
  try {
    const raw = JSON.parse(fs.readFileSync(historyFilePath(), "utf8"));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function appendHistory(entry) {
  try {
    fs.mkdirSync(videosRootDir(), { recursive: true });
    const history = readVideoHistory();
    history.unshift(entry);
    fs.writeFileSync(historyFilePath(), JSON.stringify(history.slice(0, 100), null, 2), "utf8");
  } catch (err) {
    console.error("[videoFleet] history write failed", err && err.message);
  }
}

function findStoredVideoFile(id) {
  const safe = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safe) return null;
  const file = path.join(videosRootDir(), `${safe}.mp4`);
  return fs.existsSync(file) ? file : null;
}

function findStoredImageFile(id) {
  const safe = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safe) return null;
  const root = imagesRootDir();
  for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
    const p = path.join(root, `${safe}${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function buildLtxWorkflow(lane, { prompt, negative, seconds = 4, width = 1280, height = 704, fps = 24, steps = 30, seed, inputImage }) {
  const frames = Math.max(9, Math.round((seconds * fps) / 8) * 8 + 1);
  const w = Math.max(256, Math.floor(width / 32) * 32);
  const h = Math.max(256, Math.floor(height / 32) * 32);
  const neg = negative || "pc game, console game, video game, cartoon, childish, ugly, blurry, watermark, distorted";
  const noiseSeed = seed ?? Math.floor(Math.random() * 2 ** 31 - 1) + 1;

  const wf = {
    "1": { class_type: "CLIPLoader", inputs: { clip_name: lane.clip, type: "ltxv", device: "default" } },
    "2": { class_type: "CLIPTextEncode", inputs: { clip: ["1", 0], text: prompt } },
    "3": { class_type: "CLIPTextEncode", inputs: { clip: ["1", 0], text: neg } },
    "4": { class_type: "LTXVConditioning", inputs: { positive: ["2", 0], negative: ["3", 0], frame_rate: fps } },
    "5": { class_type: "UNETLoader", inputs: { unet_name: lane.ckpt, weight_dtype: "default" } },
    "6": { class_type: "VAELoader", inputs: { vae_name: lane.video_vae } },
    "7": { class_type: "VAELoader", inputs: { vae_name: lane.audio_vae } },
    "9": { class_type: "EmptyLTXVLatentVideo", inputs: { width: w, height: h, length: frames, batch_size: 1 } },
    "10": { class_type: "LTXVEmptyLatentAudio", inputs: { frames_number: frames, frame_rate: fps, batch_size: 1, audio_vae: ["7", 0] } },
    "11": { class_type: "LTXVConcatAVLatent", inputs: { video_latent: ["9", 0], audio_latent: ["10", 0] } },
    "12": { class_type: "LTXVScheduler", inputs: { steps, max_shift: 2.05, base_shift: 0.95, stretch: true, terminal: 0.1, latent: ["11", 0] } },
    "13": { class_type: "RandomNoise", inputs: { noise_seed: noiseSeed } },
    "14": { class_type: "KSamplerSelect", inputs: { sampler_name: lane.sampler_name || "res_multistep" } },
    "15": { class_type: "LTXVDualCFGGuider", inputs: { model: ["5", 0], positive: ["4", 0], negative: ["4", 1], video_cfg: 3.5, audio_cfg: 7.0 } },
    "16": { class_type: "SamplerCustomAdvanced", inputs: { noise: ["13", 0], guider: ["15", 0], sampler: ["14", 0], sigmas: ["12", 0], latent_image: ["11", 0] } },
    "17": { class_type: "LTXVSeparateAVLatent", inputs: { av_latent: ["16", 0] } },
    "26": { class_type: "VAEDecodeTiled", inputs: { samples: ["17", 0], vae: ["6", 0], tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 16 } },
    "27": { class_type: "LTXVAudioVAEDecode", inputs: { samples: ["17", 1], audio_vae: ["7", 0] } },
    "28": { class_type: "CreateVideo", inputs: { images: ["26", 0], audio: ["27", 0], fps, bit_depth: "auto", color_space: "sRGB", chroma_subsampling: "auto", codec: "none" } },
    "29": { class_type: "SaveVideo", inputs: { video: ["28", 0], filename_prefix: `mp_video/mp_${Date.now()}`, format: "mp4", "format.codec": "h264" } },
  };

  if (inputImage) {
    wf["31"] = { class_type: "LoadImage", inputs: { image: inputImage } };
    wf["9"] = { class_type: "LTXVImgToVideo", inputs: {
      positive: ["4", 0], negative: ["4", 1], vae: ["6", 0], image: ["31", 0],
      width: w, height: h, length: frames, batch_size: 1, strength: 0.95,
    } };
    wf["11"].inputs.video_latent = ["9", 2];
  }
  return wf;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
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

async function uploadImageToWorker(lane, buffer, filename) {
  const form = new FormData();
  form.append("image", new Blob([buffer], { type: "image/png" }), filename);
  form.append("overwrite", "true");
  form.append("type", "input");
  const res = await fetchWithTimeout(`${lane.base}/upload/image`, { method: "POST", body: form }, 60000);
  if (!res.ok) throw new Error(`${lane.name} image upload HTTP ${res.status}`);
  const data = await res.json().catch(() => ({}));
  return data.name || filename;
}

async function submitAndWaitVideo(lane, workflow, { timeoutMs = 900000 } = {}) {
  const submitRes = await fetchWithTimeout(
    `${lane.base}/prompt`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: workflow }) },
    30000
  );
  if (!submitRes.ok) {
    const errBody = await submitRes.text().catch(() => "");
    throw new Error(`${lane.name} /prompt HTTP ${submitRes.status}: ${errBody.slice(0, 200)}`);
  }
  const submitJson = await submitRes.json().catch(() => ({}));
  const promptId = submitJson && submitJson.prompt_id;
  if (!promptId) throw new Error(`${lane.name} returned no prompt_id`);

  const deadline = Date.now() + timeoutMs;
  let videoRef = null;
  while (Date.now() < deadline) {
    const histRes = await fetchWithTimeout(`${lane.base}/history/${encodeURIComponent(promptId)}`, {}, 15000).catch(() => null);
    if (histRes && histRes.ok) {
      const hist = await histRes.json().catch(() => ({}));
      const entry = hist && hist[promptId];
      if (entry) {
        const outputs = entry.outputs || {};
        for (const nodeOut of Object.values(outputs)) {
          if (!nodeOut) continue;
          const items = [
            ...(Array.isArray(nodeOut.videos) ? nodeOut.videos : []),
            ...(Array.isArray(nodeOut.gifs) ? nodeOut.gifs : []),
            ...(Array.isArray(nodeOut.images) ? nodeOut.images.filter((i) => /\.(mp4|webm|mov)$/i.test(i.filename || "")) : []),
          ];
          if (items.length > 0) { videoRef = items[0]; break; }
        }
        if (videoRef) break;
        const st = entry.status || {};
        if (st.status_str === "error") {
          throw new Error(`${lane.name} execution error: ${JSON.stringify(st.messages || st).slice(0, 250)}`);
        }
      }
    }
    await new Promise((r) => setTimeout(r, 5000));
  }

  if (!videoRef) throw new Error(`${lane.name} timed out waiting for video output`);

  const params = new URLSearchParams({
    filename: videoRef.filename || "",
    subfolder: videoRef.subfolder || "",
    type: videoRef.type || "output",
  });
  const viewRes = await fetchWithTimeout(`${lane.base}/view?${params.toString()}`, {}, 120000);
  if (!viewRes.ok) throw new Error(`${lane.name} /view HTTP ${viewRes.status}`);
  const buf = Buffer.from(await viewRes.arrayBuffer());
  if (buf.length < 10000) throw new Error(`${lane.name} returned suspiciously small video (${buf.length} bytes)`);

  const id = `vid_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  fs.mkdirSync(videosRootDir(), { recursive: true });
  fs.writeFileSync(path.join(videosRootDir(), `${id}.mp4`), buf);
  return { id, sizeBytes: buf.length, promptId };
}

const MEDIA_BANK_URL = process.env.MEDIA_BANK_UPLOAD_URL || "https://api.p2pdojo.com/api/upload/simple";

async function uploadToMediaBank(buffer, filename, mime = "video/mp4") {
  if (privatePilotEnabled()) return null;
  try {
    const form = new FormData();
    form.append("file", new Blob([buffer], { type: mime }), filename);
    const res = await fetchWithTimeout(MEDIA_BANK_URL, { method: "POST", body: form }, 120000);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data && data.ok && data.url ? data.url : null;
  } catch {
    return null;
  }
}

const jobs = new Map();

function startVideoJob(params) {
  const jobId = `vjob_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const job = {
    jobId, status: "running", stage: "queued", message: "Queued",
    lane: null, video: null, error: null,
    params: { prompt: params.prompt, seconds: params.seconds, clientName: params.clientName },
    startedAt: Date.now(),
  };
  jobs.set(jobId, job);
  if (jobs.size > 30) {
    const keys = Array.from(jobs.keys());
    for (const k of keys.slice(0, keys.length - 30)) jobs.delete(k);
  }

  (async () => {
    try {
      const lane = VIDEO_LANES[0];
      job.lane = lane.name;
      job.stage = "rendering";
      job.message = `Rendering on ${lane.name} (LTX 2.5 — this takes several minutes)…`;

      const seconds = Math.min(Math.max(Number(params.seconds) || 4, 2), lane.maxSeconds);
      let inputImage = null;
      if (params.sourceImageId) {
        const srcPath = findStoredImageFile(params.sourceImageId);
        if (!srcPath) throw new Error(`source image ${params.sourceImageId} not found`);
        job.message = `Uploading source image to ${lane.name}…`;
        const buf = fs.readFileSync(srcPath);
        inputImage = await uploadImageToWorker(lane, buf, `${params.sourceImageId}.png`);
        job.message = `Animating on ${lane.name} (LTX 2.5 — this takes several minutes)…`;
      }

      const workflow = buildLtxWorkflow(lane, {
        prompt: params.prompt,
        seconds,
        width: params.width || 1280,
        height: params.height || 704,
        fps: 24,
        steps: 30,
        inputImage,
      });

      const result = await submitAndWaitVideo(lane, workflow, {});
      job.stage = "uploading";
      job.message = "Uploading to media bank…";
      const buf = fs.readFileSync(path.join(videosRootDir(), `${result.id}.mp4`));
      const mediaBankUrl = await uploadToMediaBank(buf, `${result.id}.mp4`);

      const record = {
        id: result.id,
        prompt: params.prompt,
        seconds,
        clientName: params.clientName || "",
        lane: lane.name,
        sizeBytes: result.sizeBytes,
        mediaBankUrl,
        createdAt: new Date().toISOString(),
      };
      appendHistory(record);
      job.status = "done";
      job.stage = "done";
      job.video = record;
      job.message = "Done";
    } catch (err) {
      job.status = "error";
      job.stage = "error";
      job.error = String(err && err.message || err).slice(0, 300);
      job.message = job.error;
    }
  })();

  return job;
}


// ─── Multi-scene pipeline: brief → scene plan → sequential clips → ffmpeg assembly ──

const { execFileSync, execFile } = require("child_process");

function probeDuration(file) {
  try {
    const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { timeout: 10000 }).toString().trim();
    return parseFloat(out) || 0;
  } catch { return 0; }
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", args, { timeout: 600000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`ffmpeg: ${String(stderr || err.message).slice(-300)}`));
      else resolve();
    });
  });
}

// Assemble clips into one video. transition: "cut" | "fade". logoPath optional overlay.
async function assembleVideo(clipFiles, outFile, { transition = "fade", logoPath = null } = {}) {
  const durations = clipFiles.map(probeDuration);
  if (durations.some((d) => d <= 0)) throw new Error("could not probe clip durations");
  const inputs = clipFiles.flatMap((f) => ["-i", f]);
  let logoIndex = -1;
  if (logoPath && fs.existsSync(logoPath)) {
    inputs.push("-loop", "1", "-i", logoPath);
    logoIndex = clipFiles.length;
  }
  const fade = transition === "fade" && clipFiles.length > 1 ? 0.5 : 0;

  let videoLabel = "0:v";
  let audioLabel = "0:a";
  const filters = [];
  if (clipFiles.length === 1) {
    filters.push(`[0:v]null[v0]`);
    filters.push(`[0:a]acopy[a0]`);
    videoLabel = "[v0]";
    audioLabel = "[a0]";
  } else {
    // xfade chain with accumulating offsets
    let cumulative = durations[0];
    let prevV = "[0:v]";
    let prevA = "[0:a]";
    for (let i = 1; i < clipFiles.length; i++) {
      const vOut = i === clipFiles.length - 1 ? "" : `[vx${i}]`;
      const aOut = i === clipFiles.length - 1 ? "" : `[ax${i}]`;
      if (fade > 0) {
        const offset = Math.max(0, cumulative - fade);
        filters.push(`${prevV}[${i}:v]xfade=transition=fade:duration=${fade}:offset=${offset.toFixed(3)}${vOut || "[vout]"}`);
        filters.push(`${prevA}[${i}:a]acrossfade=d=${fade}${aOut || "[aout]"}`);
        cumulative = cumulative + durations[i] - fade;
      } else {
        // hard cut — concat filter, same codec params
        if (i === 1) {
          filters.push(`[0:v][1:v]concat=n=${clipFiles.length}:v=1:a=0[vcat]`);
          filters.push(`[0:a][1:a]` + (clipFiles.length > 2 ? "" : ""));
          break; // concat handles all inputs in one filter — rebuilt below
        }
      }
      if (vOut) { prevV = vOut; prevA = aOut; }
    }
    if (fade === 0) {
      // rebuild properly: single concat filter over all inputs
      filters.length = 0;
      const vIns = clipFiles.map((_, i) => `[${i}:v]`).join("");
      const aIns = clipFiles.map((_, i) => `[${i}:a]`).join("");
      filters.push(`${vIns}concat=n=${clipFiles.length}:v=1:a=0[vout]`);
      filters.push(`${aIns}concat=n=${clipFiles.length}:v=0:a=1[aout]`);
    }
    videoLabel = "[vout]";
    audioLabel = "[aout]";
  }

  // optional logo overlay (bottom-right). eof_action=pass plus the -t cap below keep
  // the looped logo input from making ffmpeg encode forever.
  if (logoIndex >= 0) {
    filters.push(`[${logoIndex}:v]scale=150:-1,format=rgba,colorchannelmixer=aa=0.85[logo]`);
    filters.push(`${videoLabel}[logo]overlay=W-w-24:H-h-24:eof_action=pass[vfinal]`);
    videoLabel = "[vfinal]";
  }

  let totalDuration;
  if (clipFiles.length === 1) totalDuration = durations[0];
  else if (fade > 0) totalDuration = durations.reduce((a, b) => a + b, 0) - fade * (clipFiles.length - 1);
  else totalDuration = durations.reduce((a, b) => a + b, 0);

  const args = ["-y", ...inputs,
    "-filter_complex", filters.join(";"),
    "-map", videoLabel, "-map", audioLabel,
    "-c:v", "libx264", "-preset", "fast", "-crf", "19", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "160k",
    "-movflags", "+faststart",
    "-t", totalDuration.toFixed(3),
    outFile];
  await runFfmpeg(args);
}

async function planScenes(brief, totalSeconds, clientName) {
  const { meshChat } = require("./campaigns.js");
  const count = Math.max(2, Math.min(12, Math.round(totalSeconds / 6)));
  const per = Math.max(3, Math.min(10, Math.round(totalSeconds / count)));
  const prompt = [
    "You are a commercial video director. Break the brief into a shot list of scenes for a short marketing video.",
    "Each scene is ONE visual shot, described as a text-to-video generation prompt: concrete visual details, camera move, lighting, mood.",
    "Never include text overlays, logos, or words in the scene descriptions. Never fabricate brand facts — keep visuals generic-but-on-brand unless the brief gives specifics.",
    clientName ? `The business is: ${clientName}.` : "",
    "",
    `## BRIEF\n${brief}`,
    "",
    `## OUTPUT — strict JSON array of exactly ${count} scenes, no commentary:`,
    `[{"prompt": "visual scene description", "seconds": ${per}}, ...]`,
  ].filter(Boolean).join("\n");
  const result = await meshChat(prompt, { timeoutMs: 90000 });
  const text = result.content || "";
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) throw new Error("scene plan was not valid JSON");
  const scenes = JSON.parse(match[0]);
  if (!Array.isArray(scenes) || !scenes.length) throw new Error("empty scene plan");
  return scenes.map((sc) => ({
    prompt: String(sc.prompt || "").slice(0, 600),
    seconds: Math.max(2, Math.min(10, parseInt(sc.seconds, 10) || per)),
  })).filter((sc) => sc.prompt);
}

function startSceneJob(params) {
  const jobId = `sjob_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const scenes = params.scenes.slice(0, 12);
  const job = {
    jobId, status: "running", stage: "queued", message: "Queued",
    lane: null, video: null, error: null, multiScene: true,
    sceneProgress: { done: 0, total: scenes.length },
    params: { clientName: params.clientName, sceneCount: scenes.length },
    startedAt: Date.now(),
  };
  jobs.set(jobId, job);
  if (jobs.size > 30) {
    const keys = Array.from(jobs.keys());
    for (const k of keys.slice(0, keys.length - 30)) jobs.delete(k);
  }

  (async () => {
    const lane = VIDEO_LANES[0];
    job.lane = lane.name;
    const clipFiles = [];
    try {
      for (let i = 0; i < scenes.length; i++) {
        const scene = scenes[i];
        job.stage = "rendering";
        job.message = `Scene ${i + 1}/${scenes.length}: rendering on ${lane.name}…`;
        let inputImage = null;
        if (scene.sourceImageId) {
          const srcPath = findStoredImageFile(scene.sourceImageId);
          if (srcPath) {
            job.message = `Scene ${i + 1}/${scenes.length}: uploading source image…`;
            inputImage = await uploadImageToWorker(lane, fs.readFileSync(srcPath), `${scene.sourceImageId}.png`);
          }
        }
        const workflow = buildLtxWorkflow(lane, {
          prompt: scene.prompt,
          seconds: Math.min(Math.max(Number(scene.seconds) || 4, 2), lane.maxSeconds),
          width: params.width || 1280,
          height: params.height || 704,
          fps: 24,
          steps: 30,
          inputImage,
        });
        job.message = `Scene ${i + 1}/${scenes.length}: rendering (several minutes)…`;
        const result = await submitAndWaitVideo(lane, workflow, {});
        clipFiles.push(path.join(videosRootDir(), `${result.id}.mp4`));
        job.sceneProgress.done = i + 1;
      }

      job.stage = "assembling";
      job.message = "Assembling final video with ffmpeg…";
      const outId = `vid_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const outFile = path.join(videosRootDir(), `${outId}.mp4`);
      let logoPath = null;
      if (params.logoImageId) {
        logoPath = findStoredImageFile(params.logoImageId);
      }
      await assembleVideo(clipFiles, outFile, { transition: params.transition || "fade", logoPath });

      job.stage = "uploading";
      job.message = "Uploading to media bank…";
      const buf = fs.readFileSync(outFile);
      const mediaBankUrl = await uploadToMediaBank(buf, `${outId}.mp4`);
      const totalSeconds = probeDuration(outFile);

      const record = {
        id: outId,
        prompt: `Multi-scene video (${scenes.length} scenes)${params.clientName ? ` — ${params.clientName}` : ""}`,
        scenes: scenes.map((sc) => sc.prompt.slice(0, 140)),
        seconds: Math.round(totalSeconds * 10) / 10,
        clientName: params.clientName || "",
        lane: lane.name,
        sizeBytes: buf.length,
        mediaBankUrl,
        multiScene: true,
        createdAt: new Date().toISOString(),
      };
      appendHistory(record);
      job.status = "done";
      job.stage = "done";
      job.video = record;
      job.message = "Done";
    } catch (err) {
      job.status = "error";
      job.stage = "error";
      job.error = String(err && err.message || err).slice(0, 300);
      job.message = job.error;
    }
  })();

  return job;
}

function mountVideoFleet(app) {
  app.get("/api/video/status", async (req, res) => {
    const lane = VIDEO_LANES[0];
    try {
      const probe = await fetchWithTimeout(`${lane.base}/system_stats`, {}, 5000);
      res.json({ online: probe.ok, lane: lane.name, model: lane.model, maxSeconds: lane.maxSeconds });
    } catch {
      res.json({ online: false, lane: lane.name, model: lane.model, maxSeconds: lane.maxSeconds });
    }
  });

  app.get("/api/video/history", (req, res) => {
    res.json({ videos: readVideoHistory() });
  });

  app.get("/api/video/file/:id", (req, res) => {
    const safe = String(req.params.id || "").replace(/[^a-zA-Z0-9_-]/g, "");
    const root = path.resolve(videosRootDir());
    const resolved = path.resolve(path.join(root, `${safe}.mp4`));
    if (!resolved.startsWith(root + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: "Video not found." });
      return;
    }
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("X-Content-Type-Options", "nosniff");
    fs.createReadStream(resolved).pipe(res);
  });

  app.delete("/api/video/history/:id", (req, res) => {
    const id = String(req.params.id || "").replace(/[^a-zA-Z0-9_-]/g, "");
    if (!id) {
      res.status(400).json({ error: "Invalid video id." });
      return;
    }
    const history = readVideoHistory().filter((v) => v && v.id !== id);
    try {
      fs.writeFileSync(historyFilePath(), JSON.stringify(history, null, 2), "utf8");
    } catch { /* ignore */ }
    const root = path.resolve(videosRootDir());
    const file = path.resolve(path.join(root, `${id}.mp4`));
    if (file.startsWith(root + path.sep) && fs.existsSync(file)) {
      try { fs.unlinkSync(file); } catch { /* ignore */ }
    }
    res.json({ ok: true, id });
  });

  app.get("/api/video/jobs/:jobId", (req, res) => {
    const job = jobs.get(String(req.params.jobId || ""));
    if (!job) {
      res.status(404).json({ error: "Unknown job id." });
      return;
    }
    res.json(job);
  });

  app.post("/api/video/generate", express.json({ limit: "1mb" }), (req, res) => {
    const body = req.body || {};
    const prompt = String(body.prompt || "").trim();
    if (!prompt) {
      res.status(400).json({ error: "Prompt is required." });
      return;
    }
    const job = startVideoJob({
      prompt,
      seconds: body.seconds,
      width: body.width,
      height: body.height,
      clientName: body.clientName,
      sourceImageId: body.sourceImageId,
    });
    res.status(202).json({ jobId: job.jobId });
  });

  app.post("/api/video/upload-image", express.json({ limit: "30mb" }), (req, res) => {
    const body = req.body || {};
    const b64 = String(body.dataBase64 || "");
    const mime = String(body.mime || "image/png");
    if (!/^image\/(png|jpeg|jpg|webp)$/.test(mime)) {
      res.status(400).json({ error: "image must be png, jpg, or webp" });
      return;
    }
    const buf = Buffer.from(b64, "base64");
    if (!buf.length || buf.length > 20 * 1024 * 1024) {
      res.status(400).json({ error: "empty or too large (max 20MB)" });
      return;
    }
    const ext = mime.includes("png") ? ".png" : mime.includes("webp") ? ".webp" : ".jpg";
    const id = `up_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    try {
      fs.mkdirSync(imagesRootDir(), { recursive: true });
      fs.writeFileSync(path.join(imagesRootDir(), `${id}${ext}`), buf);
      res.json({ ok: true, id, bytes: buf.length });
    } catch (err) {
      res.status(500).json({ error: String(err && err.message || err).slice(0, 120) });
    }
  });

  app.get("/api/video/image/:id", (req, res) => {
    const fp = findStoredImageFile(req.params.id);
    if (!fp) {
      res.status(404).json({ error: "not found" });
      return;
    }
    const ext = path.extname(fp).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    res.setHeader("Content-Type", mime);
    res.setHeader("Cache-Control", "private, max-age=3600");
    fs.createReadStream(fp).pipe(res);
  });

  app.post("/api/video/plan-scenes", express.json({ limit: "1mb" }), async (req, res) => {
    const body = req.body || {};
    const brief = String(body.brief || "").trim();
    if (!brief) {
      res.status(400).json({ error: "brief is required" });
      return;
    }
    try {
      const scenes = await planScenes(brief, Math.max(10, Math.min(120, parseInt(body.totalSeconds, 10) || 30)), body.clientName);
      res.json({ ok: true, scenes });
    } catch (err) {
      res.status(502).json({ error: String(err && err.message || err).slice(0, 200) });
    }
  });

  app.post("/api/video/scenes/generate", express.json({ limit: "1mb" }), (req, res) => {
    const body = req.body || {};
    const scenes = Array.isArray(body.scenes) ? body.scenes : [];
    const valid = scenes.filter((sc) => sc && String(sc.prompt || "").trim()).map((sc) => ({
      prompt: String(sc.prompt).slice(0, 600),
      seconds: Math.max(2, Math.min(10, parseInt(sc.seconds, 10) || 4)),
      sourceImageId: sc.sourceImageId ? String(sc.sourceImageId) : null,
    }));
    if (valid.length < 1) {
      res.status(400).json({ error: "at least one scene with a prompt is required" });
      return;
    }
    if (valid.length > 12) {
      res.status(400).json({ error: "max 12 scenes" });
      return;
    }
    const job = startSceneJob({
      scenes: valid,
      transition: body.transition === "cut" ? "cut" : "fade",
      clientName: body.clientName,
      logoImageId: body.logoImageId,
      width: body.width,
      height: body.height,
    });
    res.status(202).json({ jobId: job.jobId });
  });
}

module.exports = { mountVideoFleet, readVideoHistory, findStoredVideoFile };
