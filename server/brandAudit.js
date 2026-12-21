// brandAudit.js — brand audit from public websites, extracted with the fleet mesh LLM.
// Ported from the mp-gen operator console. Zero paid APIs.
const fs = require("fs");
const path = require("path");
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

async function fetchPageText(url, maxChars = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": UA, Accept: "text/html,*/*;q=0.8" },
      redirect: "follow",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    const text = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, " ")
      .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
    const colors = [...new Set((html.match(/#[0-9a-fA-F]{6}\b/g) || []))].slice(0, 12);
    return { text: text.slice(0, maxChars), colors, finalUrl: res.url };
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

module.exports = { mountBrandAudit };
