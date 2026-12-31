#!/usr/bin/env node
/* Private Fleet AI worker: outbound polling only; loopback/private local inference only; never downloads models. */
const { privateIp, cloudBackedModelName } = require("../server/zeroAiPolicy");
const prospectCore = require("../src/prospectSourcesCore.mjs");
const { pinnedDispatcher, resolvePublicAddresses } = require("../server/research");

function compact(value) {
  return String(value || "").trim();
}

function loopbackOrPrivate(urlText) {
  try {
    const url = new URL(urlText || "");
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (url.username || url.password) return null;
    if (privateIp(host)) return url.toString().replace(/\/+$/, "");
    return null;
  } catch {
    return null;
  }
}


function workerServerUrl(urlText) {
  try {
    const url = new URL(urlText || "");
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const localOrPrivate = privateIp(host);
    if (localOrPrivate && ["http:", "https:"].includes(url.protocol)) return url.toString().replace(/\/+$/, "");
    // The control plane may be the authenticated public Fleet app; inference itself must remain local/private.
    if (!localOrPrivate && url.protocol === "https:") return url.toString().replace(/\/+$/, "");
    return null;
  } catch {
    return null;
  }
}

function config(env = process.env) {
  const serverUrl = workerServerUrl(env.MP_FLEET_SERVER_URL || env.MP_SERVER_URL || "http://127.0.0.1:3003");
  const endpoint = loopbackOrPrivate(env.MP_MODEL_ENDPOINT || "http://127.0.0.1:11434/api/generate");
  return {
    serverUrl,
    endpoint,
    token: compact(env.FLEET_AI_WORKER_TOKEN),
    workerId: compact(env.FLEET_AI_WORKER_ID) || `worker-${require("node:os").hostname().toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    model: compact(env.MP_MODEL_NAME) || "qwen2.5:7b-instruct",
    fallbackModel: compact(env.MP_MODEL_FALLBACK_NAME),
    maxConcurrent: Math.max(1, Math.min(4, Number(env.FLEET_AI_WORKER_CONCURRENCY) || 1)),
    pollMs: Math.max(1000, Math.min(60000, Number(env.FLEET_AI_WORKER_POLL_MS) || 5000)),
    timeoutMs: Math.max(1000, Math.min(180000, Number(env.MP_MODEL_TIMEOUT_MS) || 120000)),
    retryLimit: Math.max(0, Math.min(5, Number(env.FLEET_AI_WORKER_RETRY_LIMIT) || 2)),
    requestedCapabilities: compact(env.FLEET_AI_WORKER_CAPABILITIES).split(/[\s,]+/).filter(Boolean),
    pairingScope: compact(env.FLEET_AI_WORKER_SCOPE),
  };
}

async function fetchJson(url, options = {}, timeoutMs = 10000, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...options, redirect: "manual", signal: controller.signal });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    return { ok: res.ok, status: res.status, data, text };
  } finally {
    clearTimeout(timer);
  }
}

function modelInterface(endpoint) {
  return /\/chat\/completions\/?$/.test(new URL(endpoint).pathname) ? "openai-compatible-chat" : "ollama-generate";
}

async function detectCapabilities(cfg, fetchImpl = fetch) {
  const iface = modelInterface(cfg.endpoint);
  if (iface === "openai-compatible-chat") {
    const base = cfg.endpoint.replace(/\/chat\/completions\/?$/, "");
    const result = await fetchJson(`${base}/models`, {}, 5000, fetchImpl).catch(() => null);
    const models = Array.isArray(result?.data?.data) ? result.data.data.map((item) => item.id).filter(Boolean) : [cfg.model];
    const discoveryUnsupported = result && [404, 405].includes(Number(result.status));
    return { ok: Boolean(result?.ok || discoveryUnsupported), interface: iface, models, modelDiscovery: result?.ok ? "models-endpoint" : discoveryUnsupported ? "configured-model-only" : "unavailable", capabilities: ["text-generation", "content-brief", "consulting", "structured-output", "prospect-evidence-retrieval"] };
  }
  const base = cfg.endpoint.replace(/\/api\/generate\/?$/, "");
  const result = await fetchJson(`${base}/api/tags`, {}, 5000, fetchImpl).catch(() => null);
  const models = Array.isArray(result?.data?.models) ? result.data.models.map((item) => item.name || item.model).filter(Boolean) : [];
  return { ok: Boolean(result?.ok), interface: iface, models: models.length ? models : [cfg.model], capabilities: ["text-generation", "content-brief", "consulting", "structured-output", "prospect-evidence-retrieval"] };
}

function chatPrompt(payload) {
  const system = compact(payload.system);
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  return `${system ? `${system}\n\n` : ""}${messages.map((message) => `${message.role || "user"}: ${message.content || ""}`).join("\n\n")}`;
}


function privatePilotEnv(env = process.env) {
  return String(env.MP_PRIVATE_PILOT || "1") !== "0";
}

async function pinnedRetrievalDispatcher(url, env) {
  if (privatePilotEnv(env) || String(env.MP_ALLOW_LIVE_PROSPECT_RETRIEVAL || "0") !== "1" || String(env.MP_LIVE_DISCOVERY_ENABLED || "0") !== "1") return null;
  const addresses = await resolvePublicAddresses(url);
  return pinnedDispatcher(url, addresses);
}

async function fetchPermitted(url, env, fetchImpl, options = {}) {
  const common = {
    fetchImpl,
    privatePilot: privatePilotEnv(env),
    allowPublicLive: String(env.MP_ALLOW_LIVE_PROSPECT_RETRIEVAL || "0") === "1" && String(env.MP_LIVE_DISCOVERY_ENABLED || "0") === "1",
    maxBytes: options.maxBytes || 128 * 1024,
    timeoutMs: options.timeoutMs || 4000,
    throttleState: options.throttleState,
    method: options.method,
    body: options.body,
    headers: options.headers,
    robotsUnavailable: options.robotsUnavailable,
    dispatcherFactory: options.dispatcherFactory || (typeof fetch === "function" && fetchImpl === fetch ? ((target) => pinnedRetrievalDispatcher(target, env)) : null),
  };
  const throttle = common.throttleState && typeof common.throttleState === "object" ? common.throttleState : null;
  if (throttle) {
    throttle.robotsCache = throttle.robotsCache && typeof throttle.robotsCache === "object" ? throttle.robotsCache : {};
    throttle.crawlDelayMsByHost = throttle.crawlDelayMsByHost && typeof throttle.crawlDelayMsByHost === "object" ? throttle.crawlDelayMsByHost : {};
  }
  const assertRobotsAllowed = async (target) => {
    const hostKey = target.host.toLowerCase();
    let robotsText = throttle?.robotsCache?.[hostKey]?.text;
    if (robotsText == null) {
      const robotsUrl = `${target.origin}/robots.txt`;
      try {
        const robots = await prospectCore.fetchBoundedUntrusted(robotsUrl, { ...common, redirectValidator: null, maxBytes: 32 * 1024, timeoutMs: 2000, maxRedirects: 1 });
        robotsText = robots.text;
        if (throttle) throttle.robotsCache[hostKey] = { text: robotsText, status: robots.status, checkedAt: robots.retrievedAt };
      } catch (error) {
        const message = String(error.message);
        const publicAtlasApiRobotsUnavailable = options.robotsUnavailable === "allow-public-atlas-api"
          && target.hostname === "api-internal.weblinkconnect.com"
          && /HTTP (401|403)/.test(message);
        if (!/HTTP 404/.test(message) && !publicAtlasApiRobotsUnavailable) throw error;
        robotsText = "";
        if (throttle) throttle.robotsCache[hostKey] = { text: "", status: /HTTP 404/.test(message) ? 404 : "unavailable-authorized-public-api", checkedAt: new Date().toISOString() };
      }
    }
    if (robotsText && !prospectCore.robotsAllows(robotsText, target.pathname + target.search)) {
      throw new Error(`robots.txt disallows ${target.pathname || "/"}`);
    }
    const crawlDelayMs = robotsText ? prospectCore.robotsCrawlDelayMs(robotsText) : 0;
    if (throttle && crawlDelayMs) throttle.crawlDelayMsByHost[hostKey] = Math.max(Number(throttle.crawlDelayMsByHost[hostKey]) || 0, crawlDelayMs);
  };
  common.redirectValidator = async (redirected) => assertRobotsAllowed(redirected);
  const target = prospectCore.validateRetrievalUrl(url, common);
  await assertRobotsAllowed(target);
  try {
    return await prospectCore.fetchBoundedUntrusted(target.toString(), common);
  } catch (error) {
    throw new Error(`${target.hostname}${target.pathname}: ${error.message}`);
  }
}

function boundedInteger(value, fallback, min, max) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(min, Math.min(max, Math.round(numeric))) : fallback;
}


function mergeWebsiteEvidence(pages, errors) {
  const seenFacts = new Set();
  const facts = [];
  const missingInfo = [];
  const excerpts = [];
  for (const page of pages) {
    for (const fact of page.evidence.facts || []) {
      const key = `${fact.kind}:${fact.fact}`;
      if (!seenFacts.has(key) && facts.length < 8) {
        seenFacts.add(key);
        facts.push({ ...fact, pageMissingInfo: Array.isArray(page.evidence.missingInfo) ? [...page.evidence.missingInfo] : [], extractionStatus: "observed", retrievalStatus: "retrieved" });
      }
    }
    for (const item of page.evidence.missingInfo || []) if (!missingInfo.includes(item)) missingInfo.push(item);
    if (page.evidence.excerpt && excerpts.join(" ").length < 1000) excerpts.push(page.evidence.excerpt);
  }
  return {
    retrievedAt: pages[pages.length - 1]?.page.retrievedAt || new Date().toISOString(),
    finalUrl: pages[pages.length - 1]?.page.url || "",
    pages: pages.map((page) => ({ url: page.page.url, status: page.page.status, bytes: page.page.bytes, retrievedAt: page.page.retrievedAt })),
    pageCount: pages.length,
    followUpErrors: errors,
    filteredInstructionLikeText: pages.some((page) => page.evidence.filteredInstructionLikeText),
    excerpt: excerpts.join(" ").slice(0, 1200),
    facts,
    missingInfo,
  };
}

async function researchWebsite(startUrl, env, fetchImpl, options = {}) {
  const maxPages = boundedInteger(options.maxPagesPerSite, 3, 1, 5);
  const maxRetrievalSeconds = boundedInteger(options.maxRetrievalSeconds, 20, 5, 60);
  const throttleState = options.throttleState || { minIntervalMs: 0, lastRequestAt: 0 };
  const startedAt = Date.now();
  const deadline = startedAt + maxRetrievalSeconds * 1000;
  const queue = [startUrl];
  const seen = new Set();
  const pages = [];
  const errors = [];
  while (queue.length && pages.length < maxPages) {
    if (Date.now() >= deadline) {
      errors.push("website research time budget reached");
      break;
    }
    const url = queue.shift();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const remainingMs = deadline - Date.now();
    try {
      const page = await fetchPermitted(url, env, fetchImpl, { maxBytes: 128 * 1024, timeoutMs: Math.min(5000, Math.max(250, remainingMs)), throttleState });
      const evidence = prospectCore.extractWebsiteEvidence(page.text, page.url, page.retrievedAt);
      pages.push({ page, evidence });
      if (pages.length === 1 && maxPages > 1) {
        const links = prospectCore.extractSameOriginResearchLinks(page.text, page.url, Math.max(0, maxPages - 1));
        for (const link of links) if (!seen.has(link)) queue.push(link);
      }
    } catch (error) {
      if (!pages.length) throw error;
      errors.push(`follow-up page unavailable: ${error.message}`);
    }
  }
  if (!pages.length) throw new Error(errors.join("; ") || "website research retrieved no pages");
  return mergeWebsiteEvidence(pages, errors);
}


function firstTargetIndustry(payload) {
  return compact(Array.isArray(payload.targetIndustries) ? payload.targetIndustries[0] : payload.targetIndustry || "handyman") || "handyman";
}

function listingIndustry(item, targetIndustry) {
  const category = prospectCore.compact(item.ListingCategory, 120);
  const text = `${category} ${item.ListingSubCategory || ""} ${item.ShortDescr || ""} ${item.Descr || ""}`.toLowerCase();
  const target = String(targetIndustry || "").toLowerCase();
  return target && text.includes(target) ? targetIndustry : category || "unknown";
}

function listingPublicUrl(item, sourceUrl) {
  try {
    const base = new URL(sourceUrl);
    const category = compact(item.CategoryUrlName).replace(/^\/+|\/+$/g, "");
    const listing = compact(item.ListingUrlName).replace(/^\/+|\/+$/g, "");
    if (!category || !listing) return sourceUrl;
    return new URL(`${base.origin}/${category}/${listing}`).toString();
  } catch {
    return sourceUrl;
  }
}

function listingMatchesServiceArea(item, payload) {
  const area = compact(payload.serviceArea).toLowerCase();
  if (!area) return true;
  const [expectedCity = "", expectedState = ""] = area.split(",").map((part) => part.trim());
  const city = compact(item.City).toLowerCase();
  const state = compact(item.State).toLowerCase();
  if (expectedCity && !new RegExp(`(?:^|\\b)${expectedCity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\b|$)`).test(city)) return false;
  if (expectedState) {
    const stateMatches = expectedState === "pa" || expectedState === "pennsylvania" ? ["pa", "pennsylvania"].includes(state) : state === expectedState;
    if (!stateMatches) return false;
  }
  return true;
}

function weblinkRowsFromListingResponse(data, payload, source, retrievedAt) {
  const targetIndustry = firstTargetIndustry(payload);
  const maxRows = Math.max(1, Math.min(25, Number(payload.maxRows) || 3));
  const rows = [];
  const seen = new Set();
  for (const item of Array.isArray(data?.Result) ? data.Result : []) {
    if (!listingMatchesServiceArea(item, payload)) continue;
    const name = prospectCore.sanitizeUntrusted(item.DisplayName || "", 180);
    const website = prospectCore.normalizeUrl(item.Website || "");
    const key = `${name} ${website}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    if (!name || seen.has(key)) continue;
    seen.add(key);
    const place = [item.City, item.State].map((part) => compact(part)).filter(Boolean).join(" ");
    const description = prospectCore.sanitizeUntrusted(prospectCore.stripHtml(item.ShortDescr || item.Descr || ""), 520);
    rows.push({
      name,
      industry: listingIndustry(item, targetIndustry),
      branch: "Main",
      serviceArea: place,
      website,
      email: "",
      phone: "",
      fact: description ? `Directory listing retrieved ${retrievedAt.slice(0, 10)} says: ${description}` : "Directory listing confirms the business name and category but supplies no useful service description.",
      implication: description && description.toLowerCase().includes(String(targetIndustry).toLowerCase()) ? `The public listing indicates ${targetIndustry} may be within the service mix; buyer intent and contact permission are not established.` : "The listing is context only; buyer intent and contact permission are not established.",
      ownerQuestion: "For later review only: which customer action or service mix should be verified before any assessment is offered?",
      observedAt: retrievedAt,
      sourceNote: `Weblink Atlas public listing ${item.ListingId || "unknown"}; contact fields intentionally minimized${item.MemberSince ? `; member since ${String(item.MemberSince).slice(0, 10)}` : ""}`,
      sourceUrl: listingPublicUrl(item, source.url || ""),
      evidence: [
        { kind: "directory", fact: description ? `Directory listing says: ${description}` : "Directory listing confirms the business name and category but supplies no useful service description.", implication: "Directory evidence supports category and locality only; buyer intent and contact permission are not established.", ownerQuestion: "For later review only: which public customer path should be verified?", sourceUrl: listingPublicUrl(item, source.url || ""), observedAt: retrievedAt, extractionStatus: "observed" },
        { kind: "local-search-visibility", fact: `The Chamber directory includes ${name} in a public local Handyman/Repair category page; this evidences presence in that directory, not search ranking or customer demand.`, implication: "Directory visibility is observable, but its quality and ranking remain unknown.", ownerQuestion: "For later review only: which visibility evidence should be verified before deciding whether help is useful?", sourceUrl: source.url || "", observedAt: retrievedAt, extractionStatus: "observed" },
      ],
    });
    if (rows.length >= maxRows) break;
  }
  return rows;
}


function jsonLdBlocks(html) {
  const blocks = [];
  const pattern = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = pattern.exec(String(html || "")))) {
    try { blocks.push(JSON.parse(match[1].replace(/&quot;/g, '"'))); } catch { /* ignore malformed public markup */ }
  }
  return blocks;
}

function retrieveAdapterRetrieved(page, adapter, extra = {}) {
  return {
    url: page.url,
    status: page.status,
    bytes: page.bytes,
    redirects: page.redirects || [],
    retrievedAt: page.retrievedAt,
    adapter,
    contactMinimized: true,
    ...extra,
  };
}

function originalypRowsFromHtml(html, payload, source, retrievedAt) {
  const rows = [];
  const seen = new Set();
  const pattern = /<button\b[^>]*class=["'][^"']*\brecord\b[^"']*["'][\s\S]*?<\/button>/gi;
  let match;
  while ((match = pattern.exec(String(html || "")))) {
    const block = match[0];
    const pick = (re) => {
      const found = block.match(re);
      return found ? prospectCore.stripHtml(found[1]) : "";
    };
    const name = pick(/itemprop=["']name["'][^>]*>([\s\S]*?)<\//i) || pick(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const locality = pick(/itemprop=["']addressLocality["'][^>]*>([\s\S]*?)<\//i).replace(/,\s*$/, "");
    const region = pick(/itemprop=["']addressRegion["'][^>]*>([\s\S]*?)<\//i);
    const href = (block.match(/href=["']([^"']+)["'][^>]*class=["'][^"']*record-website-link/i) || block.match(/class=["'][^"']*record-website-link[^"']*["'][^>]*href=["']([^"']+)["']/i) || [])[1] || "";
    if (!name || !/^allentown$/i.test(locality) || !/^pa$/i.test(region)) continue;
    const key = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    if (seen.has(key)) continue;
    seen.add(key);
    const sourceUrl = href ? new URL(href, source.url).toString() : source.url;
    rows.push({
      name,
      industry: "handyman",
      branch: "Main",
      serviceArea: `${locality}, ${region}`,
      website: "",
      email: "",
      phone: "",
      fact: `OriginalYP public directory listing retrieved ${String(retrievedAt).slice(0, 10)} places ${name} in its Handyman Services results for Allentown, PA. The listing supplies locality evidence but no public business website, review evidence, social profile or buying-intent evidence.`,
      implication: "The directory category supports handyman fit and Allentown presence; it does not establish ownership, deficiencies, marketing consent or buyer intent.",
      ownerQuestion: "For later review only: which existing public website or customer action should be verified before any assessment is offered?",
      observedAt: retrievedAt,
      sourceNote: "OriginalYP public server-rendered directory; street and phone details intentionally minimized",
      sourceUrl,
      evidence: [
        { kind: "directory", fact: `OriginalYP lists ${name} under Handyman Services in Allentown, PA.`, implication: "Dated directory evidence supports category and locality only.", ownerQuestion: "For later review only: which public customer path should be verified?", sourceUrl, observedAt: retrievedAt, extractionStatus: "observed" },
        { kind: "local-search-visibility", fact: `OriginalYP includes ${name} in a public local handyman directory page for Allentown; this evidences presence in that directory, not search ranking or customer demand.`, implication: "Directory visibility is observable, but its quality and ranking remain unknown.", ownerQuestion: "For later review only: which visibility evidence should be verified before deciding whether help is useful?", sourceUrl: source.url, observedAt: retrievedAt, extractionStatus: "observed" },
      ],
      missingInfo: ["public business website not supplied by this permitted source", "review evidence unknown", "social profile evidence unknown", "buyer intent unknown"],
    });
    if (rows.length >= Math.max(1, Number(payload.maxRows) || 3)) break;
  }
  return rows;
}

async function retrieveOriginalypRows(source, payload, env, fetchImpl, retrievalLimits) {
  const page = await fetchPermitted(source.url || payload.url, env, fetchImpl, { maxBytes: 192 * 1024, timeoutMs: 6000, throttleState: retrievalLimits.throttleState });
  return { rows: originalypRowsFromHtml(page.text, payload, source, page.retrievedAt), retrieved: retrieveAdapterRetrieved(page, "originalyp-directory") };
}

function servicejanCardMap(html, sourceUrl) {
  const cards = new Map();
  const pattern = /<a\b[^>]*class=["'][^"']*pro-card[^"']*["'][^>]*href=["']([^"']+)["'][\s\S]*?<\/a>/gi;
  let match;
  while ((match = pattern.exec(String(html || "")))) {
    const href = new URL(match[1], sourceUrl).toString();
    const block = match[0];
    const pick = (re) => {
      const found = block.match(re);
      return found ? prospectCore.stripHtml(found[1]) : "";
    };
    cards.set(href, {
      name: pick(/<h3[^>]*>([\s\S]*?)<\/h3>/i),
      place: pick(/<p\b[^>]*class=["'][^"']*pro-place[^"']*["'][^>]*>([\s\S]*?)<\/p>/i).replace(/,\s*,/g, ","),
      category: pick(/<div\b[^>]*class=["'][^"']*pro-category[^"']*["'][^>]*>([\s\S]*?)<\/div>/i).replace(/\+\s*\d+.*$/, "").trim(),
      excerpt: pick(/<p\b[^>]*class=["'][^"']*pro-excerpt[^"']*["'][^>]*>([\s\S]*?)<\/p>/i),
    });
  }
  return cards;
}

function servicejanPreliminaryScore(item, card) {
  const text = `${item.name || ""} ${card.category || ""} ${card.excerpt || ""}`.toLowerCase();
  let score = 0;
  if (/\bhandyman\b/.test(item.name || "")) score += 5;
  if ((card.category || "").toLowerCase().startsWith("handyman")) score += 4;
  if ((card.excerpt || "").toLowerCase().includes("handyman")) score += 3;
  if (/home maintenance|home repair/.test(text)) score += 2;
  if (/plumbing|electrical|hvac|generator|painting|landscaping|construction/.test(text)) score -= 2;
  return score;
}

function servicejanBusinessJson(html, profileUrl) {
  return jsonLdBlocks(html).find((item) => item && typeof item === "object" && item["@id"] === `${profileUrl}#business`)
    || jsonLdBlocks(html).find((item) => item && typeof item === "object" && item.name && item.address && item["@type"] !== "Organization")
    || null;
}

async function retrieveServicejanRows(source, payload, env, fetchImpl, retrievalLimits) {
  const page = await fetchPermitted(source.url || payload.url, env, fetchImpl, { maxBytes: 192 * 1024, timeoutMs: 6000, throttleState: retrievalLimits.throttleState });
  const itemList = jsonLdBlocks(page.text).find((item) => item && item["@type"] === "ItemList" && Array.isArray(item.itemListElement));
  if (!itemList) return { rows: [], retrieved: retrieveAdapterRetrieved(page, "servicejan-directory", { emptyReason: "no server-rendered item list" }) };
  const cards = servicejanCardMap(page.text, page.url);
  const targetRows = (itemList.itemListElement || []).map((item) => {
    const url = compact(item.url, 500);
    const card = cards.get(url) || {};
    const place = compact(card.place || "", 120).replace(/\s+/g, " ");
    return { item, url, card, place };
  }).filter((entry) => entry.url && /^allentown\s*,?\s*pa$/i.test(entry.place));
  targetRows.sort((a, b) => servicejanPreliminaryScore(b.item, b.card) - servicejanPreliminaryScore(a.item, a.card));
  const rows = [];
  const maxRows = Math.max(1, Number(payload.maxRows) || 3);
  for (const entry of targetRows.slice(0, maxRows)) {
    const profile = await fetchPermitted(entry.url, env, fetchImpl, { maxBytes: 160 * 1024, timeoutMs: 6000, throttleState: retrievalLimits.throttleState });
    const business = servicejanBusinessJson(profile.text, entry.url) || {};
    const areas = (Array.isArray(business.areaServed) ? business.areaServed : []).map((area) => compact(area.name, 80)).filter(Boolean).slice(0, 8);
    const description = prospectCore.sanitizeUntrusted(business.description || entry.card.excerpt || "", 520);
    const name = prospectCore.sanitizeUntrusted(business.name || entry.item.name || entry.card.name, 180);
    if (!name) continue;
    const factParts = [
      `ServiceJan public directory profile retrieved ${String(profile.retrievedAt).slice(0, 10)} describes the business as: ${description || "service detail unavailable"}`,
      areas.length ? `Published service area includes ${areas.slice(0, 5).join(", ")}.` : "Published service area detail unavailable.",
      entry.card.category ? `Directory category summary: ${entry.card.category}.` : "Directory category summary unavailable.",
    ];
    rows.push({
      name,
      industry: "handyman",
      branch: "Main",
      serviceArea: "Allentown, PA",
      website: "",
      email: "",
      phone: "",
      fact: factParts.join(" "),
      implication: "The public profile supports service/category fit and demonstrated Allentown service area only; it does not establish ownership, deficiencies, marketing consent or buyer intent.",
      ownerQuestion: "For later review only: which customer action or service mix should be verified before any assessment is offered?",
      observedAt: profile.retrievedAt,
      sourceNote: "ServiceJan public server-rendered directory/profile; no contact details collected",
      sourceUrl: entry.url,
      evidence: [
        { kind: "directory", fact: `ServiceJan lists ${name} in its handyman results for Allentown, PA.`, implication: "Dated directory evidence supports category and locality only.", ownerQuestion: "For later review only: which public customer path should be verified?", sourceUrl: page.url, observedAt: page.retrievedAt, extractionStatus: "observed" },
        { kind: "directory-profile", fact: factParts.join(" "), implication: "Profile text is source evidence, not proof of a customer-path problem or buying intent.", ownerQuestion: "For later review only: which existing quote or service path should be verified?", sourceUrl: entry.url, observedAt: profile.retrievedAt, extractionStatus: "observed" },
        { kind: "local-search-visibility", fact: `ServiceJan includes ${name} in a public local handyman directory page for Allentown; this evidences presence in that directory, not search ranking or customer demand.`, implication: "Directory visibility is observable, but its quality and ranking remain unknown.", ownerQuestion: "For later review only: which visibility evidence should be verified before deciding whether help is useful?", sourceUrl: page.url, observedAt: page.retrievedAt, extractionStatus: "observed" },
      ],
      missingInfo: ["public business website not supplied by this permitted source", "review evidence unknown", "social profile evidence unknown", "buyer intent unknown"],
    });
  }
  return { rows, retrieved: retrieveAdapterRetrieved(page, "servicejan-directory", { profileRequests: rows.length, bytes: page.bytes, apiRequests: 0 }) };
}

async function retrieveWeblinkAtlasRows(source, payload, env, fetchImpl, retrievalLimits) {
  const sourceUrl = source.url || payload.url;
  const directoryPage = await fetchPermitted(sourceUrl, env, fetchImpl, { maxBytes: 64 * 1024, timeoutMs: 5000, throttleState: retrievalLimits.throttleState });
  const apiBase = "https://api-internal.weblinkconnect.com/api";
  const apiOptions = { maxBytes: 192 * 1024, timeoutMs: 6000, throttleState: retrievalLimits.throttleState, robotsUnavailable: "allow-public-atlas-api" };
  const sourceOrigin = new URL(sourceUrl).origin;
  const tenantHeaders = {
    origin: sourceOrigin,
    referer: `${sourceOrigin}/`,
    "x-tenant-hostname": new URL(sourceUrl).hostname,
    ...(compact(source.tenant || payload.tenant) ? { "x-tenant": compact(source.tenant || payload.tenant) } : {}),
  };
  const tenantResponse = await fetchPermitted(`${apiBase}/Security/Public/AtlasMemberPortalSpa/Tenant/Current`, env, fetchImpl, { ...apiOptions, maxBytes: 32 * 1024, maxRedirects: 0, headers: tenantHeaders });
  const tenant = JSON.parse(tenantResponse.text || "{}");
  if (!tenant.AccessToken || !tenant.Tenant) throw new Error("Weblink Atlas public tenant token response was incomplete.");
  const targetIndustry = firstTargetIndustry(payload);
  const requestedRows = Math.max(Number(payload.maxRows) || 3, Math.min(9, (Number(payload.maxRows) || 3) * 2));
  const searchBody = { PageSize: requestedRows, PageNumber: 1, SettingBatch: "", Keywords: targetIndustry };
  const searchResponse = await fetchPermitted(`${apiBase}/website/v2/listing/search`, env, fetchImpl, {
    ...apiOptions,
    method: "POST",
    maxBytes: 192 * 1024,
    maxRedirects: 0,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${tenant.AccessToken}`,
      "x-tenant": tenant.Tenant,
      origin: sourceOrigin,
      referer: `${sourceOrigin}/`,
    },
    body: JSON.stringify(searchBody),
  });
  const searchData = JSON.parse(searchResponse.text || "{}");
  const rows = weblinkRowsFromListingResponse(searchData, payload, source, searchResponse.retrievedAt);
  return {
    rows,
    retrieved: {
      url: directoryPage.url,
      status: directoryPage.status,
      bytes: directoryPage.bytes + tenantResponse.bytes + searchResponse.bytes,
      redirects: directoryPage.redirects || [],
      retrievedAt: searchResponse.retrievedAt,
      adapter: "weblink-atlas-directory",
      apiRequests: 2,
      contactMinimized: true,
      totalCount: Number(searchData.TotalCount) || rows.length,
    },
  };
}

async function executeProspectRetrieval(job, cfg, fetchImpl = fetch, env = process.env) {
  const payload = job.payload || {};
  const source = payload.source && typeof payload.source === "object" ? payload.source : {};
  const maxRows = Math.max(1, Math.min(25, Number(payload.maxRows) || 10));
  const retrievalLimits = {
    maxPagesPerSite: boundedInteger(payload.maxPagesPerSite, 3, 1, 5),
    maxRetrievalSeconds: boundedInteger(payload.maxRetrievalSeconds, 20, 5, 60),
    throttleState: { minIntervalMs: boundedInteger(payload.minRequestIntervalMs, 250, 0, 15000), lastRequestAt: 0 },
  };
  const errors = [];
  if (payload.jobKind === "website-evidence") {
    if (payload.privatePilot !== false && prospectCore.nonRetrievableDemoUrl(payload.url)) {
      return { deterministic: true, jobKind: "website-evidence", transport: "fleet-worker", retrievalStatus: "skipped-demo-domain", url: payload.url || "", evidence: null, errors: [], skippedReason: "fictional .example domain is not retrievable in the private pilot", fetchedAt: new Date().toISOString() };
    }
    try {
      const evidence = await researchWebsite(payload.url, env, fetchImpl, retrievalLimits);
      return { deterministic: true, jobKind: "website-evidence", transport: "fleet-worker", retrievalStatus: "retrieved", url: evidence.finalUrl, evidence, errors: evidence.followUpErrors || [], fetchedAt: new Date().toISOString() };
    } catch (error) {
      return { deterministic: true, jobKind: "website-evidence", transport: "fleet-worker", retrievalStatus: "failed", url: payload.url || "", evidence: null, errors: [error.message], fetchedAt: new Date().toISOString() };
    }
  }
  let rawText = "";
  let retrieved = null;
  let rows = [];
  if (typeof payload.inlineContent === "string" && payload.inlineContent.trim()) {
    rawText = payload.inlineContent.slice(0, 128 * 1024);
    retrieved = { url: source.url || "inline-manual-content", status: 200, bytes: Buffer.byteLength(rawText), redirects: [], retrievedAt: new Date().toISOString(), inline: true };
  } else if (["weblink-atlas-directory", "originalyp-directory", "servicejan-directory"].includes(source.type || payload.sourceType)) {
    try {
      const adapterType = source.type || payload.sourceType;
      const adapterResult = adapterType === "weblink-atlas-directory"
        ? await retrieveWeblinkAtlasRows(source, payload, env, fetchImpl, retrievalLimits)
        : adapterType === "originalyp-directory"
          ? await retrieveOriginalypRows(source, payload, env, fetchImpl, retrievalLimits)
          : await retrieveServicejanRows(source, payload, env, fetchImpl, retrievalLimits);
      rows = adapterResult.rows;
      retrieved = adapterResult.retrieved;
    } catch (error) {
      return {
        deterministic: true,
        sourceId: source.id || payload.sourceId || "source",
        transport: "fleet-worker",
        retrievalStatus: "failed",
        errors: [error.message],
        candidates: [],
        fetchedAt: new Date().toISOString(),
      };
    }
  } else {
    try {
      retrieved = await fetchPermitted(source.url || payload.url, env, fetchImpl, { maxBytes: 128 * 1024, timeoutMs: 5000, throttleState: retrievalLimits.throttleState });
      rawText = retrieved.text;
    } catch (error) {
      return {
        deterministic: true,
        sourceId: source.id || payload.sourceId || "source",
        transport: "fleet-worker",
        retrievalStatus: "failed",
        errors: [error.message],
        candidates: [],
        fetchedAt: new Date().toISOString(),
      };
    }
  }
  if (!rows.length && rawText) {
    try {
      rows = prospectCore.parseSourceRows(source.format || payload.format || "csv", rawText, retrieved.url).slice(0, maxRows);
    } catch (error) {
      errors.push(`source parse failed: ${error.message}`);
    }
  } else {
    rows = rows.slice(0, maxRows);
  }
  const candidates = [];
  for (const [index, row] of rows.entries()) {
    const normalized = prospectCore.normalizeProspectRow(row, { ...source, url: retrieved.url }, index);
    normalized.sourceType = source.type || payload.sourceType || "";
    normalized.retrievalStatus = retrieved.inline ? "inline-manual-content" : "retrieved";
    normalized.sourceRetrievedAt = retrieved.retrievedAt;
    normalized.sourceBytes = retrieved.bytes;
    normalized.redirects = retrieved.redirects || [];
    normalized.transport = "fleet-worker";
    normalized.evidence = [];
    if (Array.isArray(row.evidence)) {
      row.evidence.slice(0, 6).forEach((item) => {
        if (!item || !item.fact) return;
        normalized.evidence.push({
          kind: compact(item.kind) || "directory",
          fact: prospectCore.sanitizeUntrusted(item.fact, 700),
          implication: prospectCore.sanitizeUntrusted(item.implication, 500),
          ownerQuestion: prospectCore.sanitizeUntrusted(item.ownerQuestion, 300),
          sourceUrl: prospectCore.normalizeUrl(item.sourceUrl) || compact(item.sourceUrl),
          observedAt: Number.isFinite(Date.parse(item.observedAt)) ? new Date(item.observedAt).toISOString() : retrieved.retrievedAt,
          extractionStatus: item.extractionStatus === "owner-reported" ? "owner-reported" : "observed",
        });
      });
    }
    if (Array.isArray(row.missingInfo)) normalized.missingInfo = [...new Set([...(normalized.missingInfo || []), ...row.missingInfo.map((item) => compact(item, 180)).filter(Boolean)])];
    if (!normalized.evidence.length && normalized.fact) {
      normalized.evidence.push({
        kind: source.type === "referral-inbox" ? "referral" : source.type === "inbound-export" ? "inbound-request" : "directory",
        fact: normalized.fact,
        implication: normalized.implication,
        ownerQuestion: normalized.ownerQuestion,
        sourceUrl: normalized.sourceUrl || retrieved.url,
        observedAt: normalized.observedAt || retrieved.retrievedAt,
        extractionStatus: ["referral-inbox", "inbound-export"].includes(source.type) ? "owner-reported" : "observed",
      });
    }
    if (payload.retrieveWebsites !== false && normalized.website && env.MP_PRIVATE_PILOT !== "0" && prospectCore.nonRetrievableDemoUrl(normalized.website)) {
      normalized.websiteRetrievalStatus = "skipped-demo-domain";
      normalized.missingInfo = [...new Set([...(normalized.missingInfo || []), "fictional .example website was not retrieved in the private pilot; use loopback fixture sites or manual evidence"])];
    } else if (payload.retrieveWebsites !== false && normalized.website && candidates.length < Math.min(maxRows, 5)) {
      try {
        const evidence = await researchWebsite(normalized.website, env, fetchImpl, retrievalLimits);
        normalized.websiteEvidence = evidence;
        evidence.facts.slice(0, 5).forEach((fact) => normalized.evidence.push({ ...fact, extractionStatus: "observed", retrievalStatus: "retrieved" }));
        normalized.websiteRetrievalStatus = "retrieved";
        normalized.websitePages = evidence.pageCount;
        normalized.websiteFollowUpErrors = evidence.followUpErrors || [];
        normalized.missingInfo = [...new Set([...(normalized.missingInfo || []), ...(evidence.missingInfo || [])])];
      } catch (error) {
        normalized.websiteRetrievalStatus = "failed";
        normalized.missingInfo = [...new Set([...(normalized.missingInfo || []), `website evidence unavailable: ${error.message}`])];
      }
    } else if (normalized.website) {
      normalized.websiteRetrievalStatus = "not-requested-or-cap-limited";
    } else {
      normalized.websiteRetrievalStatus = "missing-website";
    }
    candidates.push(normalized);
  }
  return {
    deterministic: true,
    sourceId: source.id || payload.sourceId || "source",
    transport: "fleet-worker",
    retrievalStatus: errors.length && !candidates.length ? "failed" : candidates.length ? "retrieved" : "empty",
    errors,
    candidates,
    empty: rows.length === 0,
    fetchedAt: new Date().toISOString(),
  };
}

async function executeLocal(job, cfg, fetchImpl = fetch) {
  const payload = job.payload || {};
  const iface = modelInterface(cfg.endpoint);
  const exactModel = compact(job.requiredModel || payload.requiredModel);
  if (exactModel && exactModel !== cfg.model) throw new Error(`exact model mismatch: job requires ${exactModel}, worker is configured for ${cfg.model}`);
  if (iface === "openai-compatible-chat") {
    const result = await fetchJson(cfg.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: exactModel || cfg.model,
        messages: [{ role: "system", content: payload.system || "" }, ...(payload.messages || [])].filter((message) => message.content),
        max_tokens: payload.maxTokens || 1200,
        temperature: typeof payload.temperature === "number" ? payload.temperature : 0.2,
        stream: false,
      }),
    }, cfg.timeoutMs, fetchImpl);
    if (!result.ok) throw new Error(`local OpenAI-compatible endpoint HTTP ${result.status}`);
    const text = result.data?.choices?.[0]?.message?.content || "";
    if (!text.trim()) throw new Error("local model returned an empty response");
    return { text, interface: iface, model: cfg.model };
  }
  const modelCandidates = exactModel ? [exactModel] : [...new Set([cfg.model, cfg.fallbackModel].filter(Boolean))];
  let lastError = null;
  for (const model of modelCandidates) {
    try {
      const result = await fetchJson(cfg.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          prompt: chatPrompt(payload),
          stream: false,
          options: { temperature: typeof payload.temperature === "number" ? payload.temperature : 0.2, num_ctx: 8192, num_predict: payload.maxTokens || 700, seed: 42 },
        }),
      }, cfg.timeoutMs, fetchImpl);
      if (!result.ok) throw new Error(`local Ollama endpoint HTTP ${result.status}`);
      const text = result.data?.response || "";
      if (!text.trim()) throw new Error("local model returned an empty response");
      return { text, interface: iface, model, requestedModel: exactModel || cfg.model, fallbackUsed: model !== (exactModel || cfg.model) };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`configured local model${modelCandidates.length > 1 ? " and fallback" : ""} failed: ${lastError?.message || "unknown error"}`);
}

async function pollOnce(env = process.env, fetchImpl = fetch) {
  const cfg = config(env);
  if (!cfg.serverUrl) return { ok: false, error: "MP_FLEET_SERVER_URL must be loopback/private or authenticated HTTPS; insecure public worker control endpoints are not allowed." };
  if (!cfg.endpoint) return { ok: false, error: "MP_MODEL_ENDPOINT must be loopback or private-network; public Ollama/OpenAI endpoints are not allowed." };
  if (!cfg.token) return { ok: false, error: "FLEET_AI_WORKER_TOKEN is required." };
  if (cloudBackedModelName(cfg.model)) return { ok: false, error: "cloud-backed model selection is blocked; choose an installed local model." };
  let detected;
  let modelUnavailable = "";
  try {
    detected = await detectCapabilities(cfg, fetchImpl);
    if (!detected.ok) modelUnavailable = "local model endpoint unavailable";
  } catch (error) {
    modelUnavailable = `local model capability detection failed: ${error.message}`;
  }
  if (modelUnavailable) {
    detected = { ok: false, interface: "model-unavailable", models: [], capabilities: ["prospect-evidence-retrieval"], modelError: modelUnavailable };
  }
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${cfg.token}` };
  const allowedCapabilities = cfg.requestedCapabilities.length ? detected.capabilities.filter((capability) => cfg.requestedCapabilities.includes(capability)) : detected.capabilities;
  const registration = {
    workerId: cfg.workerId,
    capabilities: allowedCapabilities,
    models: detected.models,
    maxConcurrent: cfg.maxConcurrent,
    privateNetwork: true,
    publicInferencePortExposed: false,
    routePolicy: `${detected.interface}-self-hosted`,
    modelInterface: detected.interface,
    timeoutMs: cfg.timeoutMs,
    retryLimit: cfg.retryLimit,
    modelError: detected.modelError || "",
    pairingScope: cfg.pairingScope,
  };
  let lease;
  try {
    const heartbeat = await fetchJson(`${cfg.serverUrl}/api/fleet-ai/worker/heartbeat`, {
      method: "POST",
      headers,
      body: JSON.stringify(registration),
    }, 10000, fetchImpl);
    if (!heartbeat.ok) return { ok: false, error: `worker heartbeat failed with HTTP ${heartbeat.status}` };
    lease = await fetchJson(`${cfg.serverUrl}/api/fleet-ai/worker/poll`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...registration, leaseMs: Math.max(120000, Math.min(600000, Number(env.FLEET_AI_WORKER_LEASE_MS) || 300000)) }),
    }, 10000, fetchImpl);
  } catch (error) {
    return { ok: false, error: `${modelUnavailable ? `${modelUnavailable}; ` : ""}worker control poll failed: ${error.message}` };
  }
  if (!lease.ok) return { ok: false, error: `poll failed with HTTP ${lease.status}` };
  const job = lease.data && lease.data.job;
  if (!job) return { ok: true, leased: false, detected };
  try {
    if (job.capability === "prospect-evidence-retrieval") {
      const output = await executeProspectRetrieval(job, cfg, fetchImpl, env);
      const completion = await fetchJson(`${cfg.serverUrl}/api/fleet-ai/worker/complete`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jobId: job.id,
          leaseToken: job.leaseToken,
          workerId: cfg.workerId,
          ok: output.retrievalStatus !== "failed",
          error: output.retrievalStatus === "failed" ? (output.errors || []).join("; ") || "deterministic prospect retrieval failed" : undefined,
          model: "deterministic-no-model",
          route: { provider: "fleet-worker-local-retrieval", interface: "deterministic-parser", externalInference: false, paid: false },
          result: { content: [{ type: "text", text: `deterministic prospect retrieval ${output.retrievalStatus}` }], retrieval: output, deterministic: true, model: "none" },
        }),
      }, 10000, fetchImpl);
      return { ok: completion.ok, leased: true, jobId: job.id, completed: completion.ok, detected };
    }
    const output = await executeLocal(job, cfg, fetchImpl);
    const completion = await fetchJson(`${cfg.serverUrl}/api/fleet-ai/worker/complete`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jobId: job.id,
        leaseToken: job.leaseToken,
        workerId: cfg.workerId,
        ok: true,
        model: output.model,
        route: { provider: "fleet-worker-self-hosted", interface: output.interface, externalInference: false, paid: false },
        result: { content: [{ type: "text", text: output.text }], model: output.model, requestedModel: output.requestedModel || output.model, fallbackUsed: output.fallbackUsed === true, workerInterface: output.interface },
      }),
    }, 10000, fetchImpl);
    return { ok: completion.ok, leased: true, jobId: job.id, completed: completion.ok, detected };
  } catch (error) {
    await fetchJson(`${cfg.serverUrl}/api/fleet-ai/worker/complete`, {
      method: "POST",
      headers,
      body: JSON.stringify({ jobId: job.id, leaseToken: job.leaseToken, workerId: cfg.workerId, ok: false, error: error.message }),
    }, 10000, fetchImpl).catch(() => null);
    return { ok: false, leased: true, jobId: job.id, error: error.message };
  }
}

async function main() {
  const once = process.argv.includes("--once");
  const cfg = config();
  for (;;) {
    let result;
    try {
      result = await pollOnce(process.env);
    } catch (error) {
      result = { ok: false, error: `poll interrupted without changing jobs: ${error.message}` };
    }
    if (process.env.FLEET_AI_WORKER_VERBOSE === "1") console.log(JSON.stringify({ at: new Date().toISOString(), ...result }));
    if (once) {
      if (!result.ok) process.exitCode = 1;
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, cfg.pollMs));
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Fleet AI worker stopped without changing external state: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { config, loopbackOrPrivate, workerServerUrl, detectCapabilities, executeLocal, executeProspectRetrieval, retrieveWeblinkAtlasRows, retrieveOriginalypRows, retrieveServicejanRows, originalypRowsFromHtml, servicejanCardMap, weblinkRowsFromListingResponse, researchWebsite, fetchPermitted, pollOnce, chatPrompt };
