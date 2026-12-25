// brandAudit.js — brand audit from public websites, extracted with the fleet mesh LLM.
// Ported from the mp-gen operator console. Zero paid APIs.
const fs = require("fs");
const path = require("path");
const dns = require("dns").promises;
const net = require("net");
const http = require("http");
const https = require("https");
const zlib = require("zlib");
const express = require("express");
const { meshChat } = require("./campaigns.js");

const UA = "Mozilla/5.0 (compatible; MarketingPowerhouse-BrandAudit/1.0)";

function studioFile() {
  return process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
}

function readStudio() {
  try { return JSON.parse(fs.readFileSync(studioFile(), "utf8")); } catch { return {}; }
}

function writeStudioAtomic(studio) {
  const file = studioFile();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(studio, null, 2));
  fs.renameSync(tmp, file);
}

function findClient(studio, id) {
  const clients = Array.isArray(studio.clients) ? studio.clients : [];
  return clients.find((c) => c && c.id === id);
}

function ipv6Hextets(ip) {
  if (ip.includes("%")) return null;
  const double = ip.split("::");
  if (double.length > 2) return null;
  const left = double[0] ? double[0].split(":") : [];
  const right = double.length === 2 && double[1] ? double[1].split(":") : [];
  if (double.length === 1 && left.length !== 8) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (double.length === 2 && missing < 1)) return null;
  const parts = [...left, ...Array(missing).fill("0"), ...right];
  if (parts.length !== 8) return null;
  const values = parts.map((part) => parseInt(part, 16));
  if (values.some((value, index) => !Number.isInteger(value) || value < 0 || value > 0xffff || parts[index].length > 4)) return null;
  return values;
}

function isPrivateIpv4(ip) {
  const parts = ip.split(".").map((part) => Number(part));
  const [a, b, c] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) || a >= 224;
}

function isPublicIp(ip) {
  const version = net.isIP(ip);
  if (version === 4) return !isPrivateIpv4(ip);
  if (version !== 6) return false;
  if (ip.includes(".")) {
    const embedded = ip.split(":").pop();
    return net.isIPv4(embedded) && !isPrivateIpv4(embedded);
  }
  const h = ipv6Hextets(ip.toLowerCase());
  if (!h) return false;
  if (h.every((value) => value === 0)) return false;
  if (h.slice(0, 7).every((value) => value === 0) && h[7] === 1) return false;
  if (h.slice(0, 5).every((value) => value === 0) && h[5] === 0xffff) {
    const embedded = `${h[6] >> 8}.${h[6] & 255}.${h[7] >> 8}.${h[7] & 255}`;
    return !isPrivateIpv4(embedded);
  }
  if (h[0] === 0x0064 && h[1] === 0xff9b) {
    const embedded = `${h[6] >> 8}.${h[6] & 255}.${h[7] >> 8}.${h[7] & 255}`;
    return !isPrivateIpv4(embedded);
  }
  if ((h[0] & 0xff00) === 0xff00) return false;
  if ((h[0] & 0xfe00) === 0xfc00) return false;
  if ((h[0] & 0xffc0) === 0xfe80) return false;
  if (h[0] === 0x2001 && h[1] === 0x0db8) return false;
  return true;
}

function auditUrlError() {
  return new Error("Brand audits only allow public http(s) websites");
}

async function resolvePublicAuditUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw auditUrlError();
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw auditUrlError();
  const host = String(url.hostname || "").replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home") || host.endsWith(".corp")) {
    throw auditUrlError();
  }
  if (net.isIP(host)) {
    if (!isPublicIp(host)) throw auditUrlError();
    return { url, addresses: [{ address: host, family: net.isIP(host) }] };
  }
  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw auditUrlError();
  }
  if (!addresses.length || addresses.some((entry) => !isPublicIp(entry.address))) throw auditUrlError();
  return { url, addresses: addresses.map((entry) => ({ address: entry.address, family: entry.family })) };
}

async function assertPublicAuditUrl(input) {
  return (await resolvePublicAuditUrl(input)).url;
}

function pinnedLookup(addresses) {
  const pinned = addresses.map((entry) => ({ address: entry.address, family: entry.family }));
  return (hostname, options, callback) => {
    const family = options && options.family ? options.family : 0;
    const candidates = pinned.filter((entry) => !family || entry.family === family);
    if (!candidates.length) {
      callback(new Error("No pinned public address is available for this address family"));
      return;
    }
    if (options && options.all) callback(null, candidates);
    else callback(null, candidates[0].address, candidates[0].family);
  };
}

function decodedBodyStream(message) {
  const encoding = String(message.headers && message.headers["content-encoding"] || "").toLowerCase().trim();
  let decoder = null;
  if (encoding === "gzip" || encoding === "x-gzip") decoder = zlib.createGunzip();
  else if (encoding === "deflate") decoder = zlib.createInflate();
  else if (encoding === "br") decoder = zlib.createBrotliDecompress();
  if (!decoder) return message;
  message.on("error", (err) => decoder.destroy(err));
  message.on("aborted", () => decoder.destroy(new Error("response aborted")));
  message.on("close", () => {
    if (!message.readableEnded && !decoder.destroyed) decoder.destroy(new Error("response closed before completion"));
  });
  decoder.on("error", () => message.destroy());
  return message.pipe(decoder);
}

class PublicHttpResponse {
  constructor(message) {
    this.status = message.statusCode || 0;
    this.statusText = message.statusMessage || "";
    this.ok = this.status >= 200 && this.status < 300;
    this._message = message;
    this._stream = decodedBodyStream(message);
    this.headers = {
      get: (name) => {
        const value = message.headers[String(name || "").toLowerCase()];
        if (Array.isArray(value)) return value[0] || null;
        return value == null ? null : String(value);
      },
    };
  }

  _cancelBody() {
    this._stream.destroy();
    if (this._stream !== this._message) this._message.destroy();
  }

  async text(maxBytes = 1000000) {
    const chunks = [];
    let total = 0;
    for await (const chunk of this._stream) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const remaining = Math.max(maxBytes - total, 0);
      if (buffer.byteLength > remaining) {
        chunks.push(buffer.subarray(0, remaining));
        total = maxBytes;
        this._cancelBody();
        break;
      }
      chunks.push(buffer);
      total += buffer.byteLength;
      if (total >= maxBytes) {
        this._cancelBody();
        break;
      }
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  get body() {
    const stream = this._stream;
    return {
      getReader: () => {
        const iterator = stream[Symbol.asyncIterator]();
        return {
          read: () => iterator.next(),
          cancel: async () => {
            this._cancelBody();
          },
        };
      },
    };
  }
}

function requestPublicUrl(resolution, headers, signal) {
  const transport = resolution.url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    let req;
    try {
      req = transport.request(resolution.url, {
        method: "GET",
        headers,
        lookup: pinnedLookup(resolution.addresses),
        signal,
      }, (message) => resolve(new PublicHttpResponse(message)));
    } catch (err) {
      reject(err);
      return;
    }
    req.on("error", reject);
    req.end();
  });
}

async function fetchPublicPage(startUrl, headers, signal) {
  let current = startUrl;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    const validated = await resolvePublicAuditUrl(current);
    const res = await requestPublicUrl(validated, headers, signal);
    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get("location")) {
      current = new URL(res.headers.get("location"), validated.url).toString();
      res.body.getReader().cancel().catch(() => {});
      continue;
    }
    return { res, finalUrl: validated.url.toString() };
  }
  throw new Error("too many redirects");
}

function htmlToVisibleText(html) {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<nav[^>]*>[\s\S]*?<\/nav\s*>/gi, " ")
    .replace(/<footer[^>]*>[\s\S]*?<\/footer\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<!--[\s\S]*$/g, " ")
    .replace(/<(script|style|nav|footer)\b[^>]*>[\s\S]*$/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchPageText(url, maxChars = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const page = await fetchPublicPage(url, { "User-Agent": UA, Accept: "text/html,*/*;q=0.8" }, controller.signal);
    const res = page.res;
    if (!res.ok) {
      if (res.body && typeof res.body.getReader === "function") res.body.getReader().cancel().catch(() => {});
      throw new Error(`HTTP ${res.status}`);
    }
    const html = await res.text();
    const text = htmlToVisibleText(html);
    const colors = [...new Set((html.match(/#[0-9a-fA-F]{6}\b/g) || []))].slice(0, 12);
    return { text: text.slice(0, maxChars), colors, finalUrl: page.finalUrl };
  } finally {
    clearTimeout(timer);
  }
}

function parseJsonFromText(text) {
  if (!text) return null;
  const cleaned = text.replace(/```json|```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { return null; }
}

async function runBrandAudit(websiteUrl) {
  const normalized = /^https?:\/\//i.test(websiteUrl) ? websiteUrl : `https://${websiteUrl}`;
  const page = await fetchPageText(normalized);
  if (!page.text || page.text.length < 80) throw new Error("page had too little readable text");
  const prompt = [
    "You are a brand analyst for a marketing agency. Analyze this company's website text and extract a brand profile.",
    "Respond with ONLY valid JSON, no commentary, in exactly this shape:",
    "{",
    '  "voice": "one-paragraph voice description",',
    '  "tone": "comma-separated tone adjectives",',
    '  "formality": "one of: casual, conversational, professional, formal",',
    '  "contentPillars": ["3-6 recurring themes"],',
    '  "bannedWords": ["words this brand would plausibly avoid, empty array if none evident"],',
    '  "audience": "who they address",',
    '  "services": ["their actual offerings, verbatim from evidence only"],',
    '  "facts": ["verified facts found on the site — one per array item"],',
    '  "exampleCopy": "the single most representative sentence of their voice from the site"',
    "}",
    "Never invent facts. If the evidence is thin, say less.",
    "",
    "## WEBSITE TEXT",
    page.text,
  ].join("\n");
  const result = await meshChat(prompt, { timeoutMs: 120000 });
  const parsed = parseJsonFromText(result.content);
  if (!parsed) throw new Error("LLM returned no parseable JSON");
  return {
    url: page.finalUrl || normalized,
    auditedAt: new Date().toISOString(),
    colorsFound: page.colors,
    ...parsed,
  };
}

function mountBrandAudit(app) {
  app.post("/api/clients/:id/audit", express.json({ limit: "1mb" }), async (req, res) => {
    const studio = readStudio();
    const client = findClient(studio, req.params.id);
    if (!client) {
      res.status(404).json({ error: "client not found" });
      return;
    }
    const url = String((req.body || {}).url || client.website || "").trim();
    if (!url) {
      res.status(400).json({ error: "website URL required" });
      return;
    }
    try {
      const audit = await runBrandAudit(url);
      client.brandAudit = audit;
      writeStudioAtomic(studio);
      res.json({ ok: true, audit });
    } catch (err) {
      res.status(502).json({ error: String(err && err.message || err).slice(0, 200) });
    }
  });

  // Merge audit results into the client's working voice/facts (operator-triggered).
  app.post("/api/clients/:id/audit/apply", express.json({ limit: "1mb" }), (req, res) => {
    const studio = readStudio();
    const client = findClient(studio, req.params.id);
    if (!client || !client.brandAudit) {
      res.status(400).json({ error: "no audit on file — run one first" });
      return;
    }
    const a = client.brandAudit;
    if (a.voice) client.brandVoice = a.voice;
    if (a.audience) client.targetAudience = a.audience;
    if (Array.isArray(a.colorsFound) && a.colorsFound.length) client.colors = a.colorsFound.slice(0, 6).join(", ");
    const existing = Array.isArray(client.facts) ? client.facts : [];
    const seen = new Set(existing.map((f) => String(f).toLowerCase().trim()));
    let added = 0;
    for (const f of Array.isArray(a.facts) ? a.facts : []) {
      const line = String(f || "").trim();
      if (line.length > 8 && line.length < 500 && !seen.has(line.toLowerCase())) {
        existing.push(line);
        seen.add(line.toLowerCase());
        added++;
      }
    }
    client.facts = existing;
    writeStudioAtomic(studio);
    res.json({ ok: true, applied: { voice: Boolean(a.voice), factsAdded: added }, client });
  });
}

module.exports = { mountBrandAudit, assertPublicAuditUrl, fetchPublicPage, isPublicIp, pinnedLookup, PublicHttpResponse, htmlToVisibleText };
