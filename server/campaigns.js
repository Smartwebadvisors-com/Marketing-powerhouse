// campaigns.js — campaign brain + multi-platform batch generation + audience read + fabrication check.
// Fleet mesh only — zero paid API calls. Ported from the mp-gen operator console.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { isDeletedCampaignCalendarEntry } = require("./studio");
const { verifyTrustedMesh } = require("./claudeProxy");
const { zeroPaidAiEnabled } = require("./zeroAiPolicy");
const { reviewAiOutput } = require("./aiOutputQuality");

function meshConfig() {
  const key = (process.env.FLEET_MESH_KEY || "").trim();
  const baseUrl = (process.env.FLEET_MESH_URL || "http://127.0.0.1:11441").trim().replace(/\/+$/, "");
  return { key, chatUrl: `${baseUrl}/v1/chat/completions` };
}

async function meshChat(prompt, { maxTokens, timeoutMs = 120000, validateOutput = true } = {}) {
  const mesh = meshConfig();
  if (zeroPaidAiEnabled()) {
    const verified = await verifyTrustedMesh();
    if (!verified.ok) {
      const error = new Error(`Zero-paid-AI mode blocked campaign generation: ${verified.reason}`);
      error.code = "zero-paid-ai-unverified-route";
      throw error;
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(mesh.chatUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mesh.key}` },
      redirect: "manual",
      body: JSON.stringify({
        model: "auto",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.9,
        stream: false,
        paid: false,
        subs: false,
        local_only: true,
        allow_external: false,
        zero_paid_ai: true,
        ...(maxTokens ? { max_tokens: maxTokens } : {}),
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`mesh HTTP ${res.status}`);
    const data = await res.json();
    const choice = data && data.choices && data.choices[0];
    const text = choice && choice.message && typeof choice.message.content === "string" ? choice.message.content : "";
    const output = { content: text.trim(), lane: data.x_mesh_lane || "auto", model: data.model || "auto" };
    const quality = reviewAiOutput({ content: [{ type: "text", text: output.content }] }, "content");
    if (validateOutput && quality.status !== "passed") {
      const error = new Error(`Fleet AI content output requires review: ${quality.findings.join("; ")}`);
      error.code = "fleet-quality-review";
      error.qualityReview = quality;
      throw error;
    }
    return output;
  } finally {
    clearTimeout(timer);
  }
}

function dataDir() {
  const studioData = process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
  return path.dirname(studioData);
}

function campaignsFile() {
  return path.join(dataDir(), "campaigns.json");
}

function readCampaigns() {
  try {
    const raw = JSON.parse(fs.readFileSync(campaignsFile(), "utf8"));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeCampaigns(list) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const file = campaignsFile();
  // keep one rotating backup of the last good state before overwriting
  try {
    const prev = fs.readFileSync(file, "utf8");
    if (prev.length > 10) fs.writeFileSync(`${file}.bak`, prev, "utf8");
  } catch { /* no previous file */ }
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), "utf8");
  fs.renameSync(tmp, file);
}


function studioFile() {
  return process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
}

// Write-through: every campaign's planned posts appear in the app's main Calendar.
// Entries are tagged with _campaignId and fully replaced per campaign on each sync.
function syncCalendarEntries(campaign) {
  try {
    const file = studioFile();
    let studio = {};
    try { studio = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return; }
    const cal = Array.isArray(studio.calendar) ? studio.calendar : [];
    const kept = cal.filter((e) => e && e._campaignId !== campaign.id);
    const statusByIndex = {};
    for (const d of campaign.deliverables || []) {
      const idx = (campaign.plannedPosts || []).findIndex((p) => p.platform === d.platform && p.scheduledAt === d.scheduledAt);
      if (idx >= 0) statusByIndex[idx] = d.reviewStatus || "draft";
    }
    const deletedKeys = Array.isArray(studio.deletedCampaignCalendarEntryKeys) ? studio.deletedCampaignCalendarEntryKeys : [];
    const added = (campaign.plannedPosts || []).map((post, idx) => {
      const dt = new Date(post.scheduledAt);
      const date = Number.isNaN(dt.getTime()) ? "" : dt.toISOString().slice(0, 10);
      const time = Number.isNaN(dt.getTime()) ? "" : dt.toTimeString().slice(0, 5);
      const st = statusByIndex[idx] || "planned";
      return {
        id: `camp_${campaign.id}_${idx}`,
        _campaignId: campaign.id,
        _campaignEntryKey: crypto.createHash("sha256").update(JSON.stringify([campaign.id, idx, post.platform, post.scheduledAt, post.pillar])).digest("hex"),
        text: `[${campaign.name}] ${post.pillar} post (${st})`,
        platform: post.platform,
        date,
        time,
      };
    }).filter((e) => e.date && !isDeletedCampaignCalendarEntry(e, deletedKeys));
    studio.calendar = [...kept, ...added];
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(studio, null, 2));
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error("[campaigns] calendar sync failed", err && err.message);
  }
}

function upsertCampaign(camp) {
  const all = readCampaigns();
  const idx = all.findIndex((c) => c.id === camp.id);
  if (idx >= 0) all[idx] = camp; else all.unshift(camp);
  writeCampaigns(all);
  syncCalendarEntries(camp);
}

function readStudio() {
  try {
    return JSON.parse(fs.readFileSync(process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json"), "utf8"));
  } catch {
    return {};
  }
}

function findClient(clientId) {
  const studio = readStudio();
  const clients = Array.isArray(studio.clients) ? studio.clients : [];
  return clients.find((c) => c.id === clientId) || null;
}

const DEFAULT_PILLARS = ["value education", "social proof", "behind the scenes", "offer or invitation"];

// Angle facets rotate independently of pillars so no two posts in a campaign
// ever receive the same writing brief — the root cause of duplicate output.
const ANGLE_FACETS = [
  "open with a question the audience is already asking themselves",
  "open with a common mistake and correct it",
  "tell it as a short story or scene",
  "open with a myth and bust it",
  "give one quick practical win they can use today",
  "open with a contrarian statement then earn it back",
  "write it as a direct letter to one specific reader",
  "open with a before-and-after contrast",
  "lead with the cost of doing nothing",
  "open with a small concrete detail then zoom out",
  "frame it as advice to a friend in the same business",
  "open with what most people get backwards about this",
  "use a simple numbered list format",
  "open with an admission or honest confession",
];

function planCampaignPosts(template, startDate) {
  const posts = [];
  const start = startDate ? new Date(startDate) : new Date();
  if (Number.isNaN(start.getTime())) start.setTime(Date.now());
  const days = template.weeks * 7;
  const totalPosts = template.weeks * template.postsPerWeek;
  for (let i = 0; i < totalPosts; i++) {
    const dayOffset = Math.floor((i / totalPosts) * days);
    const date = new Date(start.getTime() + dayOffset * 86400000);
    date.setHours(10, 0, 0, 0);
    const week = Math.floor(i / template.postsPerWeek) + 1;
    const facet = ANGLE_FACETS[(i * 5 + week) % ANGLE_FACETS.length];
    posts.push({
      index: i,
      platform: template.platforms[i % template.platforms.length],
      pillar: template.pillarRotation[i % template.pillarRotation.length],
      notes: `Week ${week} — ${facet}. This must be a distinctly different post from every other in the campaign.`,
      scheduledAt: date.toISOString(),
      cta: template.cta,
    });
  }
  return posts;
}

function campaignBrainBlock(campaign) {
  const parts = [];
  if (campaign.objective) parts.push(`Objective: ${campaign.objective}`);
  if (campaign.bigIdea) parts.push(`Big idea (one value, one job — every post must serve it): ${campaign.bigIdea}`);
  if (campaign.keyMessages) parts.push(`Key messages to reinforce across the campaign:\n${campaign.keyMessages}`);
  if (campaign.audienceRead) parts.push(`Audience read (who they are, what they fear, what proof they trust — write TO this):\n${campaign.audienceRead}`);
  if (!parts.length) return "";
  return `## CAMPAIGN BRAIN\n${parts.join("\n\n")}`;
}

function clientFactsBlock(client) {
  if (!client) return "";
  const facts = [];
  if (client.businessName) facts.push(`Business: ${client.businessName}`);
  if (client.industry) facts.push(`Industry: ${client.industry}`);
  if (client.audience) facts.push(`Audience: ${client.audience}`);
  if (client.brandVoice) facts.push(`Brand voice: ${client.brandVoice}`);
  if (client.voice) facts.push(`Voice: ${client.voice}`);
  if (client.voiceCard) facts.push(`Voice card (trained): ${String(client.voiceCard).slice(0, 1200)}`);
  if (client.brandAudit && client.brandAudit.exampleCopy) facts.push(`Example of their real voice: "${client.brandAudit.exampleCopy}"`);
  if (client.brandAudit && Array.isArray(client.brandAudit.bannedWords) && client.brandAudit.bannedWords.length) facts.push(`Words to avoid: ${client.brandAudit.bannedWords.join(", ")}`);
  const extra = Array.isArray(client.facts) ? client.facts : [];
  for (const f of extra.slice(0, 30)) facts.push(`- ${f}`);
  const restrictions = Array.isArray(client.restrictions) ? client.restrictions : [];
  if (restrictions.length) facts.push(`NEVER do these: ${restrictions.join("; ")}`);
  return facts.join("\n");
}

function buildPostPrompt(campaign, post, client, priorPosts) {
  const brain = campaignBrainBlock(campaign);
  const memory = Array.isArray(priorPosts) && priorPosts.length
    ? [
        "## ALREADY WRITTEN FOR THIS CAMPAIGN — do not reuse these openings, angles, stories, or phrasings",
        ...priorPosts.slice(-14).map((t, i) => `${i + 1}. ${String(t).replace(/\s+/g, " ").slice(0, 140)}`),
        "",
      ].join("\n")
    : "";
  return [
    "You are an expert social media copywriter at a marketing agency.",
    "You never fabricate facts, statistics, customer names, quotes, or testimonials. If a detail is not in the client facts, do not invent it.",
    "",
    "## CLIENT FACTS",
    clientFactsBlock(client) || "(no facts on file)",
    "",
    brain,
    "",
    memory,
    "## TASK",
    `Write a ${post.platform} post for the campaign "${campaign.name}".`,
    `Content pillar for this post: ${post.pillar}.`,
    post.notes ? `Specific angle/notes for this post: ${post.notes}` : "",
    `End with a call to action in the spirit of: "${post.cta}".`,
    `Format: native ${post.platform} post — concise reader-facing draft under 110 words, line breaks, and hashtags only if natural for the platform. No markdown headers. Never mention week numbers, content pillars, or these instructions in the post itself — write only what the reader should see.`,
  ].filter((s) => s !== "").join("\n");
}

// Fabrication detector — second pass asking whether any claim in the post is NOT
// traceable to the client facts. Returns {clean, flags[]} — cheap on free lanes.
async function fabricationCheck(content, client) {
  try {
    const prompt = [
      "You are a fact-checking editor. Compare the social media post against the client facts.",
      "List every specific claim in the post that is NOT supported by the client facts — invented names, dates, customer stories, statistics, quotes, or details.",
      "If everything is supported or generic, answer exactly: CLEAN",
      "Otherwise list each unsupported claim on its own line, no commentary.",
      "",
      "## CLIENT FACTS",
      clientFactsBlock(client) || "(none)",
      "",
      "## POST",
      content,
    ].join("\n");
    const result = await meshChat(prompt, { timeoutMs: 60000, validateOutput: false });
    const text = result.content.trim();
    if (/^CLEAN\b/i.test(text)) return { clean: true, flags: [] };
    const flags = text.split("\n").map((l) => l.replace(/^[-*•\d.\s]+/, "").trim()).filter((l) => l.length > 4).slice(0, 8);
    return { clean: flags.length === 0, flags };
  } catch {
    return { clean: null, flags: [] }; // checker unavailable — don't block
  }
}

async function generateAudienceRead(campaign, client) {
  const prompt = [
    "You are a senior audience strategist at a marketing agency.",
    "Write an audience read for a social media campaign. Be specific, honest, and mark inferences as (Likely). Never invent statistics, quotes, or named customers.",
    "",
    "## CLIENT",
    clientFactsBlock(client) || "(no facts)",
    "",
    "## CAMPAIGN",
    `Name: ${campaign.name}`,
    campaign.objective ? `Objective: ${campaign.objective}` : "",
    campaign.bigIdea ? `Big idea: ${campaign.bigIdea}` : "",
    "",
    "## OUTPUT FORMAT — exactly these 12 numbered sections, 2-4 sentences each",
    "1. Who this is for",
    "2. Environmental factors",
    "3. Socioeconomic factors",
    "4. Class (how they see themselves)",
    "5. History that shapes how they hear a message",
    "6. The pressure they are under",
    "7. The one belief to challenge",
    "8. Proof the writer may use",
    "9. What they want to feel",
    "10. What they fear being seen as",
    "11. The objection already in their head",
    "12. The kind of proof they trust",
  ].filter(Boolean).join("\n");
  const result = await meshChat(prompt, { timeoutMs: 120000 });
  return result.content;
}

const batchState = new Map(); // campaignId -> {status,total,done,errors,startedAt}

function archiveReplacedDeliverables(campaign, supersededAt) {
  const prior = Array.isArray(campaign.deliverables) ? campaign.deliverables : [];
  const worthPreserving = prior.filter((d) => d && (
    (d.reviewStatus && d.reviewStatus !== "draft") || d.publishedAt || d.ghlResult || d.editedAt
  ));
  if (!worthPreserving.length) return;
  const history = Array.isArray(campaign.deliverableHistory) ? campaign.deliverableHistory : [];
  const knownIds = new Set(history.map((d) => d && d.id));
  const archived = worthPreserving
    .filter((d) => !knownIds.has(d.id))
    .map((d) => ({ ...d, supersededAt }));
  campaign.deliverableHistory = [...archived, ...history].slice(0, 500);
}

async function runBatch(campaignId) {
  const all = readCampaigns();
  const campaign = all.find((c) => c.id === campaignId);
  if (!campaign) return;
  const client = findClient(campaign.clientId);
  const posts = Array.isArray(campaign.plannedPosts) ? campaign.plannedPosts : [];
  batchState.set(campaignId, { status: "running", total: posts.length, done: 0, errors: [], startedAt: new Date().toISOString() });
  campaign.status = "generating";
  upsertCampaign(campaign);

  const deliverables = [];
  const sig = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  const tooSimilar = (a, b) => {
    const sa = sig(a).slice(0, 200);
    const sb = sig(b).slice(0, 200);
    if (!sa || !sb) return false;
    if (sa === sb) return true;
    const wa = new Set(sa.split(" "));
    const wb = new Set(sb.split(" "));
    const inter = [...wa].filter((w) => wb.has(w)).length;
    return inter / Math.max(wa.size, 1) > 0.75;
  };
  for (const post of posts) {
    try {
      const priors = deliverables.map((d) => d.content);
      const prompt = buildPostPrompt(campaign, post, client, priors);
      let result = await meshChat(prompt);
      if (!result.content) throw new Error("empty generation");
      if (priors.some((t) => tooSimilar(result.content, t))) {
        const retry = await meshChat(
          prompt + "\n\nIMPORTANT: your previous draft was too similar to an earlier post. Write a completely different post — new opening, new angle, new structure."
        );
        if (retry.content && !priors.some((t) => tooSimilar(retry.content, t))) result = retry;
      }
      const check = await fabricationCheck(result.content, client);
      deliverables.push({
        id: `cd_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
        platform: post.platform,
        pillar: post.pillar,
        scheduledAt: post.scheduledAt,
        content: result.content,
        lane: result.lane,
        model: result.model,
        fabricationClean: check.clean,
        fabricationFlags: check.flags,
        createdAt: new Date().toISOString(),
      });
      const st = batchState.get(campaignId);
      st.done += 1;
      batchState.set(campaignId, st);
    } catch (err) {
      const st = batchState.get(campaignId);
      st.done += 1;
      st.errors.push({ post: post.index, error: String(err && err.message || err).slice(0, 160) });
      batchState.set(campaignId, st);
    }
  }

  const final = batchState.get(campaignId);
  final.status = "done";
  batchState.set(campaignId, final);
  const fresh = readCampaigns().find((c) => c.id === campaignId);
  if (fresh) {
    const generatedAt = new Date().toISOString();
    fresh.status = final.errors.length >= posts.length ? "draft" : "review";
    archiveReplacedDeliverables(fresh, generatedAt);
    fresh.deliverables = deliverables;
    fresh.generatedAt = generatedAt;
    upsertCampaign(fresh);
  }
}

const TEMPLATES = [
  {
    id: "awareness_4wk", name: "4-Week Awareness Campaign",
    description: "3 posts per week building brand awareness — education, social proof, behind-the-scenes rotation.",
    weeks: 4, postsPerWeek: 3, platforms: ["facebook", "instagram"],
    pillarRotation: ["industry education", "customer success story", "behind the scenes", "brand values"],
    cta: "Learn more",
  },
  {
    id: "promo_offer", name: "Promotional Offer Push",
    description: "1-week intensive — 5 posts driving a specific offer with urgency escalation.",
    weeks: 1, postsPerWeek: 5, platforms: ["facebook", "instagram", "linkedin"],
    pillarRotation: ["offer announcement", "objection handling", "testimonial proof", "urgency reminder", "last call"],
    cta: "Claim the offer",
  },
  {
    id: "community_engagement", name: "Community Engagement",
    description: "2 weeks of conversation-driving posts — questions, polls, local flavor.",
    weeks: 2, postsPerWeek: 3, platforms: ["facebook", "instagram"],
    pillarRotation: ["question post", "local community", "behind the scenes", "customer spotlight"],
    cta: "Join the conversation",
  },
  {
    id: "authority_linkedin", name: "B2B Authority (LinkedIn)",
    description: "2 weeks of authority-building posts for professional services.",
    weeks: 2, postsPerWeek: 3, platforms: ["linkedin"],
    pillarRotation: ["industry insight", "contrarian take", "case study", "practical how-to"],
    cta: "Connect or comment",
  },
];

function mountCampaigns(app) {
  app.get("/api/campaigns/templates", (req, res) => {
    res.json({ templates: TEMPLATES });
  });

  app.get("/api/campaigns/list", (req, res) => {
    res.json({ campaigns: readCampaigns() });
  });

  app.delete("/api/campaigns/:id", (req, res) => {
    const all = readCampaigns();
    const idx = all.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "campaign not found" });
      return;
    }
    const removed = all.splice(idx, 1)[0];
    writeCampaigns(all);
    syncCalendarEntries({ id: removed.id, plannedPosts: [], deliverables: [], name: removed.name });
    res.json({ ok: true, removed: { id: removed.id, name: removed.name } });
  });

  app.post("/api/campaigns/generate", express.json({ limit: "2mb" }), async (req, res) => {
    const body = req.body || {};

    if (body.create) {
      const c = body.create;
      if (!c.clientId) {
        res.status(400).json({ error: "clientId required" });
        return;
      }
      let template;
      if (c.custom && c.custom.weeks) {
        const weeks = Math.min(13, Math.max(1, parseInt(c.custom.weeks, 10) || 1));
        const postsPerWeek = Math.min(7, Math.max(1, parseInt(c.custom.postsPerWeek, 10) || 1));
        const platforms = Array.isArray(c.custom.platforms) && c.custom.platforms.length ? c.custom.platforms : ["facebook"];
        template = {
          id: "custom", name: c.name || "Custom campaign", weeks, postsPerWeek, platforms,
          pillarRotation: DEFAULT_PILLARS, cta: "Learn more",
        };
      } else {
        template = TEMPLATES.find((t) => t.id === c.templateId);
      }
      if (!template) {
        res.status(400).json({ error: "unknown template" });
        return;
      }
      const campaign = {
        id: `camp_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
        name: c.name || template.name,
        clientId: c.clientId,
        templateId: template.id,
        objective: String(c.objective || ""),
        bigIdea: String(c.bigIdea || ""),
        keyMessages: String(c.keyMessages || ""),
        audienceRead: String(c.audienceRead || ""),
        status: "draft",
        plannedPosts: planCampaignPosts(template, c.startDate),
        platforms: template.platforms,
        startDate: c.startDate || new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      upsertCampaign(campaign);
      res.status(201).json({ campaign });
      return;
    }

    if (body.updateBrain) {
      const u = body.updateBrain;
      const all = readCampaigns();
      const camp = all.find((x) => x.id === u.campaignId);
      if (!camp) {
        res.status(404).json({ error: "campaign not found" });
        return;
      }
      for (const k of ["objective", "bigIdea", "keyMessages", "audienceRead", "name"]) {
        if (u[k] !== undefined) camp[k] = String(u[k]);
      }
      camp.updatedAt = new Date().toISOString();
      upsertCampaign(camp);
      res.json({ campaign: camp });
      return;
    }

    if (body.generateAudienceRead) {
      const all = readCampaigns();
      const camp = all.find((x) => x.id === body.generateAudienceRead.campaignId);
      if (!camp) {
        res.status(404).json({ error: "campaign not found" });
        return;
      }
      const client = findClient(camp.clientId);
      try {
        const read = await generateAudienceRead(camp, client || {});
        if (!read) throw new Error("empty read");
        camp.audienceRead = read;
        camp.updatedAt = new Date().toISOString();
        upsertCampaign(camp);
        res.json({ campaign: camp, audienceRead: read });
      } catch (err) {
        res.status(502).json({ error: `audience read failed: ${String(err && err.message || err).slice(0, 160)}` });
      }
      return;
    }

    if (body.campaignId) {
      const existing = batchState.get(body.campaignId);
      if (existing && existing.status === "running") {
        res.status(202).json({ batch: existing, already_running: true });
        return;
      }
      const all = readCampaigns();
      const camp = all.find((x) => x.id === body.campaignId);
      if (!camp) {
        res.status(404).json({ error: "campaign not found" });
        return;
      }
      runBatch(body.campaignId).catch((err) => console.error("[campaigns] batch failed", err && err.message));
      res.status(202).json({ started: true, campaignId: body.campaignId });
      return;
    }

    res.status(400).json({ error: "unrecognized request" });
  });

  app.get("/api/campaigns/batch", (req, res) => {
    const campaignId = String(req.query.campaignId || "");
    res.json({ batch: batchState.get(campaignId) || null });
  });

  // fabrication check on arbitrary content — reusable from social posts UI too

  app.patch("/api/campaigns/deliverable", express.json({ limit: "1mb" }), (req, res) => {
    const body = req.body || {};
    const all = readCampaigns();
    const camp = all.find((c) => c.id === body.campaignId);
    if (!camp) {
      res.status(404).json({ error: "campaign not found" });
      return;
    }
    const d = (camp.deliverables || []).find((x) => x.id === body.deliverableId);
    if (!d) {
      res.status(404).json({ error: "deliverable not found" });
      return;
    }
    if (body.action === "approve") d.reviewStatus = "approved";
    else if (body.action === "reject") d.reviewStatus = "rejected";
    else if (body.action === "edit" && typeof body.content === "string") {
      d.content = body.content;
      d.editedAt = new Date().toISOString();
      d.fabricationClean = null; // edited content is unverified until re-checked
    } else if (body.action === "markPublished") {
      d.reviewStatus = "published";
      d.publishedAt = new Date().toISOString();
      d.ghlResult = body.ghlResult || null;
    } else if (body.action === "unapprove") {
      d.reviewStatus = "draft";
    }
    upsertCampaign(camp);
    res.json({ ok: true, deliverable: d });
  });


  app.get("/api/analytics/summary", (req, res) => {
    const campaigns = readCampaigns();
    let videos = [];
    let images = [];
    try {
      const vh = JSON.parse(fs.readFileSync(path.join(dataDir(), "generated_videos", "history.json"), "utf8"));
      videos = Array.isArray(vh) ? vh : [];
    } catch { /* none */ }
    try {
      const ih = JSON.parse(fs.readFileSync(path.join(dataDir(), "generated_images", "history.json"), "utf8"));
      images = Array.isArray(ih) ? ih : [];
    } catch { /* none */ }

    const laneCounts = {};
    let posts = 0, clean = 0, flagged = 0, approved = 0, published = 0, rejected = 0;
    const perCampaign = [];
    for (const c of campaigns) {
      const ds = c.deliverables || [];
      const cp = { id: c.id, name: c.name, posts: ds.length, approved: 0, published: 0, flagged: 0 };
      for (const d of ds) {
        posts++;
        if (d.fabricationClean === true) clean++;
        if (d.fabricationClean === false) { flagged++; cp.flagged++; }
        if (d.reviewStatus === "approved") { approved++; cp.approved++; }
        if (d.reviewStatus === "published") { published++; cp.published++; }
        if (d.reviewStatus === "rejected") rejected++;
        const lane = d.lane || "unknown";
        laneCounts[lane] = (laneCounts[lane] || 0) + 1;
      }
      perCampaign.push(cp);
    }
    res.json({
      campaigns: campaigns.length,
      posts,
      fabrication: { clean, flagged, unchecked: posts - clean - flagged },
      review: { approved, published, rejected, draft: posts - approved - published - rejected },
      videos: videos.length,
      images: images.length,
      lanes: laneCounts,
      perCampaign: perCampaign.slice(0, 20),
    });
  });


  // Client-facing export: self-contained HTML deliverable of a campaign's posts.
  // Default: approved/published posts only (the client-facing set). ?all=1 includes drafts.
  app.get("/api/campaigns/:id/export", (req, res) => {
    const campaigns = readCampaigns();
    const camp = campaigns.find((c) => c.id === req.params.id);
    if (!camp) {
      res.status(404).send("campaign not found");
      return;
    }
    const studio = (() => { try { return JSON.parse(fs.readFileSync(studioFile(), "utf8")); } catch { return {}; } })();
    const client = (studio.clients || []).find((c) => c && c.id === camp.clientId) || {};
    const includeAll = req.query.all === "1";
    const posts = (camp.deliverables || []).filter((d) =>
      includeAll || d.reviewStatus === "approved" || d.reviewStatus === "published"
    );
    if (!posts.length) {
      res.status(400).send(includeAll ? "no posts in this campaign" : "no approved posts yet — approve posts first");
      return;
    }
    const esc = (t) => String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const byPlatform = {};
    for (const d of posts) {
      (byPlatform[d.platform] = byPlatform[d.platform] || []).push(d);
    }
    for (const k of Object.keys(byPlatform)) {
      byPlatform[k].sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)));
    }
    const dateFmt = (iso) => {
      try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); } catch { return iso || ""; }
    };
    const totalPosts = posts.length;
    const sections = Object.entries(byPlatform).map(([platform, arr]) => `
      <h2>${esc(platform.charAt(0).toUpperCase() + platform.slice(1))} — ${arr.length} post${arr.length === 1 ? "" : "s"}</h2>
      ${arr.map((d) => `
        <div class="post">
          <div class="meta">${dateFmt(d.scheduledAt)}${d.pillar ? ` · ${esc(d.pillar)}` : ""}</div>
          <div class="body">${esc(d.content).replace(/\n/g, "<br>")}</div>
        </div>`).join("")}`).join("");

    const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(camp.name)} — Content Deliverable</title>
<style>
  body { font-family: Georgia, 'Times New Roman', serif; max-width: 760px; margin: 40px auto; padding: 0 24px; color: #1a1a1a; line-height: 1.55; }
  h1 { font-size: 26px; margin-bottom: 4px; }
  h2 { font-size: 19px; margin-top: 36px; padding-bottom: 6px; border-bottom: 2px solid #0d9488; }
  .sub { color: #666; font-size: 14px; margin-bottom: 8px; }
  .post { background: #f9f9f7; border-left: 3px solid #0d9488; border-radius: 4px; padding: 14px 16px; margin: 14px 0; page-break-inside: avoid; }
  .meta { font-size: 12px; color: #0d9488; font-weight: bold; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 6px; font-family: system-ui, sans-serif; }
  .body { font-size: 15px; white-space: normal; }
  .footer { margin-top: 48px; padding-top: 16px; border-top: 1px solid #ddd; font-size: 12px; color: #999; font-family: system-ui, sans-serif; }
  @media print { body { margin: 0; } .post { border-left-color: #333; } }
</style></head><body>
<h1>${esc(camp.name)}</h1>
<div class="sub">Prepared for <strong>${esc(client.businessName || client.name || "Client")}</strong> · ${totalPosts} posts · ${dateFmt(new Date().toISOString())}</div>
${camp.objective ? `<p style="color:#444;font-size:14px"><em>${esc(camp.objective)}</em></p>` : ""}
${sections}
<div class="footer">Generated by Marketing Powerhouse${client.businessName ? ` for ${esc(client.businessName)}` : ""}. Print or save as PDF for a clean client copy.</div>
</body></html>`;

    const fname = `${(camp.name || "campaign").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase()}-deliverable.html`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
    res.send(html);
  });

  app.post("/api/campaigns/factcheck", express.json({ limit: "1mb" }), async (req, res) => {
    const body = req.body || {};
    const client = body.clientId ? findClient(body.clientId) : null;
    try {
      const result = await fabricationCheck(String(body.content || ""), client || {});
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: String(err && err.message || err) });
    }
  });
}

module.exports = { mountCampaigns, meshChat, archiveReplacedDeliverables, syncCalendarEntries };
