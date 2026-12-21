// uploads.js — client file uploads: logos, brand assets, fact/proof documents.
// Files travel as base64 JSON (no multipart parser dependency); media files go to the
// media bank for public URLs, text files are mined line-by-line into client facts.
const express = require("express");
const fs = require("fs");
const path = require("path");

const MEDIA_BANK_URL = process.env.MEDIA_BANK_UPLOAD_URL || "https://api.p2pdojo.com/api/upload/simple";
const MAX_BYTES = 15 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"]);

function studioPath() {
  return process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
}

function readStudio() {
  try {
    return JSON.parse(fs.readFileSync(studioPath(), "utf8"));
  } catch {
    return {};
  }
}

function writeStudio(data) {
  fs.writeFileSync(studioPath(), JSON.stringify(data, null, 2), "utf8");
}

async function uploadToMediaBank(buffer, filename, mime) {
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: mime }), filename);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const res = await fetch(MEDIA_BANK_URL, { method: "POST", body: form, signal: controller.signal });
    if (!res.ok) throw new Error(`media bank HTTP ${res.status}`);
    const data = await res.json().catch(() => null);
    if (!data || !data.ok || !data.url) throw new Error("media bank did not return a url");
    return data.url;
  } finally {
    clearTimeout(timer);
  }
}

function extractFactsFromText(text) {
  return String(text)
    .split(/\r?\n+/)
    .map((l) => l.replace(/^[-*•#\s]+/, "").trim())
    .filter((l) => l.length >= 12 && l.length <= 500)
    .slice(0, 200);
}

function mountUploads(app) {
  // POST /api/clients/:id/upload {kind: logo|asset|facts, filename, mime, dataBase64}
  app.post("/api/clients/:id/upload", express.json({ limit: "30mb" }), async (req, res) => {
    const studio = readStudio();
    const clients = Array.isArray(studio.clients) ? studio.clients : [];
    const client = clients.find((c) => c.id === req.params.id);
    if (!client) {
      res.status(404).json({ error: "client not found" });
      return;
    }
    const body = req.body || {};
    const kind = String(body.kind || "asset");
    if (!["logo", "asset", "facts"].includes(kind)) {
      res.status(400).json({ error: "kind must be logo, asset, or facts" });
      return;
    }
    const filename = String(body.filename || "upload").replace(/[^\w.\- ]+/g, "_").slice(-120);
    const mime = String(body.mime || "application/octet-stream");
    let buffer;
    try {
      buffer = Buffer.from(String(body.dataBase64 || ""), "base64");
    } catch {
      res.status(400).json({ error: "invalid base64 data" });
      return;
    }
    if (!buffer.length) {
      res.status(400).json({ error: "empty file" });
      return;
    }
    if (buffer.length > MAX_BYTES) {
      res.status(413).json({ error: "file exceeds 15MB limit" });
      return;
    }

    const result = { kind, filename, mime, bytes: buffer.length };
    client.files = Array.isArray(client.files) ? client.files : [];
    const rememberFile = (url) => {
      client.files.push({ name: filename, url, kind, mime, bytes: buffer.length, uploadedAt: new Date().toISOString() });
    };

    try {
      if (kind === "facts") {
        const isText = /^text\//.test(mime) || /\.(txt|md|csv|json|html?)$/i.test(filename) || mime === "application/json";
        if (!isText) {
          const url = await uploadToMediaBank(buffer, filename, mime);
          rememberFile(url);
          result.url = url;
          result.factsAdded = 0;
          result.note = "stored as file; use .txt/.md for automatic fact extraction";
        } else {
          const lines = extractFactsFromText(buffer.toString("utf8"));
          if (!lines.length) {
            res.status(400).json({ error: "no usable fact lines found in file" });
            return;
          }
          client.facts = Array.isArray(client.facts) ? client.facts : [];
          const existing = new Set(client.facts.map((f) => String(f).trim().toLowerCase()));
          let added = 0;
          for (const line of lines) {
            if (!existing.has(line.trim().toLowerCase())) {
              client.facts.push(line);
              added += 1;
            }
          }
          result.factsAdded = added;
          result.factsSkippedDupes = lines.length - added;
        }
      } else {
        if (kind === "logo" && !IMAGE_TYPES.has(mime)) {
          res.status(400).json({ error: "logo must be an image (png/jpg/webp/gif/svg)" });
          return;
        }
        const url = await uploadToMediaBank(buffer, filename, mime);
        rememberFile(url);
        result.url = url;
        if (kind === "logo") client.logoUrl = url;
      }
    } catch (err) {
      res.status(502).json({ error: `upload failed: ${String(err && err.message || err).slice(0, 160)}` });
      return;
    }

    writeStudio(studio);
    res.json({ ok: true, ...result, client });
  });
}


// appended by delete-everything pass: removes one uploaded file entry from a client
function mountUploadsDelete(app) {
  app.delete("/api/clients/:id/files/:index", (req, res) => {
    const studio = readStudio();
    const client = (studio.clients || []).find((c) => c && c.id === req.params.id);
    if (!client) { res.status(404).json({ error: "client not found" }); return; }
    const idx = parseInt(req.params.index, 10);
    client.files = Array.isArray(client.files) ? client.files : [];
    if (isNaN(idx) || idx < 0 || idx >= client.files.length) {
      res.status(400).json({ error: "file index out of range" }); return;
    }
    const removed = client.files.splice(idx, 1)[0];
    writeStudio(studio);
    res.json({ ok: true, removed, client });
  });
}

module.exports = { mountUploads, mountUploadsDelete };
