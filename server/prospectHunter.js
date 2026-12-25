// Prospect Hunter: user-triggered, evidence-backed local business discovery and website evaluation.
// Uses the existing self-hosted fleet search hub; no paid search or crawling APIs.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { executeFleetSearch, getSearchStatus } = require("./fleetSearch");
const { fetchPublicPage } = require("./brandAudit");

const UA = "Mozilla/5.0 (compatible; MarketingPowerhouse-ProspectHunter/1.0)";
const MAX_PROSPECTS_PER_HUNT = 12;
const BLOCKED_HOST_PARTS = [
  "google.", "bing.", "yahoo.", "facebook.", "instagram.", "linkedin.", "youtube.", "tiktok.", "pinterest.",
  "yelp.", "yellowpages.", "bbb.", "angi.", "thumbtack.", "nextdoor.", "tripadvisor.", "mapquest.",
  "chamberofcommerce.", "wikipedia.", "reddit.", "indeed.", "glassdoor.", "craigslist.", "amazon.",
  "apple.", "bing.com", "duckduckgo.", "startpage.", "mojeek.", "qwant.", "x.com", "twitter.",
];

function dataDir() {
  const studioData = process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
  return path.dirname(studioData);
}

function prospectsFile() {
  return path.join(dataDir(), "prospects.json");
}

function emptyProspectStore() {
  return { version: 1, hunts: [], prospects: [] };
}

function readProspects() {
  try {
    const parsed = JSON.parse(fs.readFileSync(prospectsFile(), "utf8"));
    return {
      version: 1,
      hunts: Array.isArray(parsed.hunts) ? parsed.hunts : [],
      prospects: Array.isArray(parsed.prospects) ? parsed.prospects : [],
    };
  } catch {
    return emptyProspectStore();
  }
}

function writeProspects(store) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const file = prospectsFile();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({
    version: 1,
    hunts: (store.hunts || []).slice(0, 30),
    prospects: (store.prospects || []).slice(0, 150),
  }, null, 2));
  fs.renameSync(tmp, file);
}

function id(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

function now() {
  return new Date().toISOString();
}

function cleanText(value, max = 500) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function hostnameOf(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  } catch {
    return "";
  }
}

function originOf(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return `${url.protocol}//${url.host}`;
  } catch {
    return "";
  }
}

function blockedProspectHost(host) {
  return !host || BLOCKED_HOST_PARTS.some((part) => host.includes(part));
}

function inferBusinessName(result, host) {
  const title = cleanText(result.title, 160);
  const withoutSeparators = title.split(/\s+[|—–-]\s+/)[0].trim();
  if (withoutSeparators && withoutSeparators.length >= 3 && !/^(home|welcome|official site)$/i.test(withoutSeparators)) return withoutSeparators.slice(0, 100);
  return host.split(".")[0].replace(/[-_]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()).slice(0, 100);
}

function buildProspectQueries({ geography, industry, serviceFocus }) {
  const geo = cleanText(geography, 120);
  const ind = cleanText(industry, 90);
  const focus = cleanText(serviceFocus, 80);
  const subject = ind || "small business";
  const queries = [`${subject} ${geo} official website`, `${subject} ${geo} contact`];
  if (focus && focus !== "all") queries.push(`${subject} ${geo} ${focus}`);
  else queries.push(`${subject} ${geo} services`);
  return [...new Set(queries)].slice(0, 3);
}

const US_STATES = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca", colorado: "co", connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga", hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia", kansas: "ks", kentucky: "ky", louisiana: "la", maine: "me", maryland: "md", massachusetts: "ma", michigan: "mi", minnesota: "mn", mississippi: "ms", missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv", "new hampshire": "nh", "new jersey": "nj", "new mexico": "nm", "new york": "ny", "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok", oregon: "or", pennsylvania: "pa", "rhode island": "ri", "south carolina": "sc", "south dakota": "sd", tennessee: "tn", texas: "tx", utah: "ut", vermont: "vt", virginia: "va", washington: "wa", "west virginia": "wv", wisconsin: "wi", wyoming: "wy", "district of columbia": "dc",
};
const STATE_ABBR_TO_NAME = Object.fromEntries(Object.entries(US_STATES).map(([name, abbr]) => [abbr, name]));
const AMBIGUOUS_STATE_ABBREVIATIONS = new Set(["hi", "in", "me", "oh", "ok", "or"]);
const GENERIC_GEO_TOKENS = new Set(["city", "county", "state", "region", "area", "valley", "metro", "northern", "southern", "eastern", "western", "central", "north", "south", "east", "west"]);

function normalizeGeoText(value) {
  return String(value || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function broadGeography(geography) {
  const normalized = normalizeGeoText(geography);
  return /^(united states|united states of america|usa|u s|us|america|nationwide|national)$/.test(normalized);
}

const STATE_NAMES_BY_LENGTH = Object.keys(US_STATES).sort((a, b) => b.length - a.length);

function addStateTerms(terms, term) {
  if (US_STATES[term]) {
    terms.add(term);
    terms.add(US_STATES[term]);
    return true;
  }
  if (STATE_ABBR_TO_NAME[term]) {
    terms.add(term);
    terms.add(STATE_ABBR_TO_NAME[term]);
    return true;
  }
  return false;
}

function splitTrailingState(normalized) {
  const tokens = normalized.split(" ").filter(Boolean);
  for (const state of STATE_NAMES_BY_LENGTH) {
    const stateTokens = state.split(" ");
    if (tokens.length > stateTokens.length && tokens.slice(-stateTokens.length).join(" ") === state) {
      return { state, remainder: tokens.slice(0, -stateTokens.length).join(" ") };
    }
  }
  const last = tokens[tokens.length - 1] || "";
  if (tokens.length > 1 && STATE_ABBR_TO_NAME[last]) {
    return { state: last, remainder: tokens.slice(0, -1).join(" ") };
  }
  return null;
}

function geographyTerms(geography) {
  if (broadGeography(geography)) return [];
  const original = cleanText(geography, 120);
  const normalized = normalizeGeoText(original);
  const terms = new Set();
  const commaPieces = original.split(",").map((piece) => normalizeGeoText(piece)).filter(Boolean);
  let pieces = commaPieces.length ? commaPieces : [normalized];
  const last = pieces[pieces.length - 1] || "";
  if (addStateTerms(terms, last)) {
    pieces = pieces.slice(0, -1);
  } else {
    const trailingState = splitTrailingState(last);
    if (trailingState) {
      addStateTerms(terms, trailingState.state);
      if (trailingState.remainder) terms.add(normalized);
      pieces = [...pieces.slice(0, -1), trailingState.remainder].filter(Boolean);
    } else if (US_STATES[normalized]) {
      addStateTerms(terms, normalized);
      pieces = [];
    }
  }
  for (const piece of pieces) {
    if (!piece) continue;
    if (US_STATES[piece]) {
      addStateTerms(terms, piece);
      continue;
    }
    const tokens = piece.split(" ").filter(Boolean);
    if (!tokens.length) continue;
    if (tokens.length > 1) {
      terms.add(piece);
      continue;
    }
    const first = tokens[0];
    if (first.length >= 3 && !GENERIC_GEO_TOKENS.has(first)) terms.add(first);
  }
  return [...terms].filter((term) => term.length >= 2).slice(0, 10);
}

function isStateTerm(term) {
  return Boolean(US_STATES[term] || STATE_ABBR_TO_NAME[term]);
}

function matchableGeoTerms(terms) {
  return terms.filter((term) => {
    if (!STATE_ABBR_TO_NAME[term] || !AMBIGUOUS_STATE_ABBREVIATIONS.has(term)) return true;
    return !terms.includes(STATE_ABBR_TO_NAME[term]);
  });
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termInNormalizedText(term, normalizedText) {
  const escaped = escapeRegExp(term);
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(normalizedText);
}

function flexiblePlacePattern(place) {
  return String(place).split(" ").filter(Boolean).map(escapeRegExp).join("[\\s.-]+");
}

function stateAbbreviationEvidenceMatch(abbreviation, localTerms, rawText) {
  const state = escapeRegExp(abbreviation);
  const upper = escapeRegExp(abbreviation.toUpperCase());
  if (!localTerms.length) {
    if (!AMBIGUOUS_STATE_ABBREVIATIONS.has(abbreviation)) {
      const standalone = new RegExp(`(^|[^A-Za-z0-9])(${upper})(?![A-Za-z0-9])`, "g");
      for (const match of rawText.matchAll(standalone)) {
        if (match[1] !== ".") return true;
      }
      const zipState = new RegExp(`\\b${state}\\s+\\d{5}(?:-\\d{4})?\\b`, "i");
      if (zipState.test(rawText)) return true;
    } else {
      const commaZipState = new RegExp(`,\\s*${state}\\s+\\d{5}(?:-\\d{4})?\\b`, "i");
      if (commaZipState.test(rawText)) return true;
    }
    const upperZip = new RegExp(`\\b${upper}\\s+\\d{5}(?:-\\d{4})?\\b`);
    if (upperZip.test(rawText)) return true;
    return false;
  }
  return localTerms.some((local) => {
    const place = flexiblePlacePattern(local);
    const adjacentPostal = new RegExp(`\\b${place}(\\s*,\\s*|\\s+)(${state})\\b`, "gi");
    for (const match of rawText.matchAll(adjacentPostal)) {
      const uppercaseState = match[2] === abbreviation.toUpperCase();
      const commaSeparated = match[1].includes(",");
      if (uppercaseState && (!AMBIGUOUS_STATE_ABBREVIATIONS.has(abbreviation) || commaSeparated)) return true;
    }
    const zipPostal = new RegExp(`\\b${place}(?:\\s*,\\s*|\\s+)${state}\\s+\\d{5}(?:-\\d{4})?\\b`, "i");
    return zipPostal.test(rawText);
  });
}

function termPositions(term, normalizedText) {
  const escaped = escapeRegExp(term);
  const regex = new RegExp(`(^|[^a-z0-9])${escaped}(?=[^a-z0-9]|$)`, "gi");
  const positions = [];
  for (const match of normalizedText.matchAll(regex)) {
    const start = match.index + match[1].length;
    positions.push({ start, end: start + term.length });
  }
  return positions;
}

function termsWithin(first, second, normalizedText, maxDistance = 80) {
  const firstPositions = termPositions(first, normalizedText);
  const secondPositions = termPositions(second, normalizedText);
  return firstPositions.some((a) => secondPositions.some((b) => Math.max(a.start - b.end, b.start - a.end, 0) <= maxDistance));
}

function assessGeographyRelevance({ geography, result, evaluation, html }) {
  const terms = geographyTerms(geography);
  if (!terms.length) return { applicable: false, verified: true, matched: [], terms };
  const homepageText = html ? stripHtml(html).slice(0, 12000) : "";
  const evidenceText = [
    result && result.title,
    result && result.snippet,
    evaluation && evaluation.title,
    evaluation && evaluation.description,
    homepageText,
  ].filter(Boolean).join(" ");
  const normalized = normalizeGeoText(evidenceText);
  const matched = matchableGeoTerms(terms).filter((term) => !STATE_ABBR_TO_NAME[term] && termInNormalizedText(term, normalized));
  const localTargets = terms.filter((term) => !isStateTerm(term));
  for (const term of terms) {
    if (!STATE_ABBR_TO_NAME[term] || matched.includes(term)) continue;
    if (stateAbbreviationEvidenceMatch(term, localTargets, evidenceText)) matched.push(term);
  }
  const matchedState = matched.filter(isStateTerm);
  const matchedLocal = matched.filter((term) => !isStateTerm(term));
  const hasStateTarget = terms.some(isStateTerm);
  const hasLocalTarget = terms.some((term) => !isStateTerm(term));
  const verified = hasStateTarget && hasLocalTarget
    ? matchedLocal.some((local) => matchedState.some((state) => termsWithin(local, state, normalized)))
    : matched.length > 0;
  return { applicable: true, verified, matched, matchedState, matchedLocal, terms };
}

function extractTag(html, tag) {
  const match = html.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? cleanText(match[1].replace(/<[^>]+>/g, " "), 500) : "";
}

function parseAttrs(tagText) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+)/g;
  let match;
  while ((match = re.exec(tagText))) {
    attrs[match[1].toLowerCase()] = match[3] !== undefined ? match[3] : (match[4] !== undefined ? match[4] : match[2]);
  }
  return attrs;
}

function metaContent(html, key, value) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attrs = parseAttrs(tag);
    if (String(attrs[key] || "").toLowerCase() === value.toLowerCase()) return cleanText(attrs.content || "", 500);
  }
  return "";
}

function stripHtml(html) {
  return cleanText(html
    .replace(/<script[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<noscript[^>]*>[\s\S]*?<\/noscript\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<!--[\s\S]*$/g, " ")
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*$/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"'), 20000);
}

function analyzeHomepage({ html, finalUrl, status }) {
  const lower = html.toLowerCase();
  const title = extractTag(html, "title");
  const description = metaContent(html, "name", "description") || metaContent(html, "property", "og:description");
  const h1Count = (html.match(/<h1\b/gi) || []).length;
  const viewport = metaContent(html, "name", "viewport") || (/<meta\b[^>]*name=["']viewport["'][^>]*>/i.test(html) ? "present" : "");
  const text = stripHtml(html);
  const socialHosts = ["facebook.com", "instagram.com", "linkedin.com", "youtube.com", "tiktok.com"].filter((host) => lower.includes(host));
  const hasPhone = /href=["']tel:/i.test(html) || /\(\d{3}\)\s*\d{3}[-\s]\d{4}|\d{3}[-.]\d{3}[-.]\d{4}/.test(text);
  const hasEmail = /href=["']mailto:/i.test(html);
  const hasContactCta = hasPhone || hasEmail || /contact us|get a quote|request (a )?(quote|estimate)|book now|schedule/i.test(text);
  const hasLocalSchema = /application\/ld\+json/i.test(html) && /localbusiness|organization|professional service/i.test(html);
  const yearMatches = [...html.matchAll(/(?:©|&copy;|copyright)?\s*(20\d{2})/g)].map((m) => Number(m[1])).filter((y) => y >= 2000 && y <= new Date().getFullYear());
  const copyrightYear = yearMatches.length ? Math.max(...yearMatches) : null;
  const currentYear = new Date().getFullYear();
  const secure = String(finalUrl || "").startsWith("https://");
  const issues = [];
  const recommendations = new Set();
  const evidence = [];
  let score = 18;

  const add = (weight, severity, category, finding, recommendation) => {
    score += weight;
    issues.push({ severity, category, finding });
    if (recommendation) recommendations.add(recommendation);
  };
  const positive = (item) => evidence.push(item);

  if (!secure) add(18, "high", "website", "Site does not resolve cleanly to HTTPS", "Website modernization");
  else positive("HTTPS is available");
  if (!viewport) add(14, "high", "website", "No mobile viewport meta tag was detected", "Mobile website repair");
  else positive("Mobile viewport tag is present");
  if (!title) add(12, "high", "seo", "Missing page title", "SEO optimization");
  else if (title.length < 18) add(7, "medium", "seo", `Page title is very short (${title.length} characters)`, "SEO optimization");
  else if (title.length > 65) add(5, "medium", "seo", `Page title is likely too long (${title.length} characters)`, "SEO optimization");
  else positive(`Title present: “${title.slice(0, 80)}”`);
  if (!description) add(12, "high", "seo", "Missing meta description", "SEO optimization");
  else positive("Meta description is present");
  if (h1Count === 0) add(8, "medium", "seo", "No H1 heading detected", "SEO/content structure");
  else if (h1Count > 1) add(4, "low", "seo", `${h1Count} H1 headings detected`, "SEO/content structure");
  else positive("Exactly one H1 heading detected");
  if (text.length < 600) add(10, "medium", "content", `Very thin readable homepage copy (${text.length} characters extracted)`, "Website content development");
  else positive(`Readable homepage text extracted (${text.length} characters)`);
  if (!hasLocalSchema) add(8, "medium", "seo", "No obvious LocalBusiness/Organization schema detected", "Local SEO/schema implementation");
  else positive("Organization or local-business schema detected");
  if (!socialHosts.length) add(8, "medium", "social", "No obvious linked Facebook, Instagram, LinkedIn, YouTube, or TikTok presence detected", "Social media setup/management");
  else positive(`Social profile links detected: ${socialHosts.join(", ")}`);
  const hasContentHub = /href=["'][^"']*(blog|news|resources|learning-center|articles|guides)/i.test(html);
  if (!hasContentHub) add(4, "low", "content", "No obvious blog, learning center, resources, or guide content link detected", "Content marketing strategy");
  else positive("Content/resources link detected");
  const hasTrustProof = /\breviews?\b|\btestimonials?\b|customer feedback/i.test(text);
  if (!hasTrustProof) add(4, "low", "conversion", "No obvious reviews or testimonials surfaced on the homepage", "Reputation and trust content");
  else positive("Reviews/testimonials evidence detected");
  const ogTags = html.match(/<meta\b[^>]*(?:property|name)=["']og:(title|image|description)["'][^>]*>/gi) || [];
  if (!ogTags.length) add(3, "low", "social", "No Open Graph social-share metadata detected", "Social sharing optimization");
  else positive("Open Graph social-share metadata detected");
  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  if (imgTags.length >= 5) {
    const missingAlt = imgTags.filter((tag) => {
      const attrs = parseAttrs(tag);
      return attrs.alt === undefined;
    }).length;
    if (missingAlt / imgTags.length >= 0.6) add(5, "medium", "seo", `${missingAlt} of ${imgTags.length} image tags are missing alt attributes`, "Website accessibility/SEO cleanup");
    else positive(`Image alt attributes present on most images (${imgTags.length - missingAlt}/${imgTags.length})`);
  }
  if (!hasContactCta) add(12, "high", "conversion", "No obvious phone, email, quote, booking, or contact call-to-action detected", "Conversion-focused website improvement");
  else positive("At least one contact or conversion path detected");
  if (copyrightYear && copyrightYear <= currentYear - 2) add(6, "medium", "website", `Visible copyright appears outdated (${copyrightYear})`, "Website maintenance/modernization");

  score = Math.max(0, Math.min(100, Math.round(score)));
  return {
    finalUrl,
    httpStatus: status,
    title,
    description,
    textLength: text.length,
    socialHosts,
    hasPhone,
    hasEmail,
    hasContactCta,
    hasLocalSchema,
    viewport: Boolean(viewport),
    secure,
    copyrightYear,
    issues,
    evidence,
    recommendedServices: [...recommendations],
    opportunityScore: score,
    priority: score >= 75 ? "hot" : score >= 50 ? "warm" : "watch",
  };
}

function unreachableEvaluation(error) {
  return {
    finalUrl: "",
    httpStatus: null,
    title: "",
    description: "",
    textLength: 0,
    socialHosts: [],
    hasPhone: false,
    hasEmail: false,
    hasContactCta: false,
    hasLocalSchema: false,
    viewport: false,
    secure: false,
    copyrightYear: null,
    issues: [{ severity: "medium", category: "access", finding: `Website could not be evaluated: ${cleanText(error && error.message, 140) || "unreachable"}` }],
    evidence: [],
    recommendedServices: ["Website audit and repair"],
    opportunityScore: 45,
    priority: "watch",
  };
}

async function readLimitedText(res, maxBytes = 800000) {
  if (!res.body || typeof res.body.getReader !== "function") return String(await res.text()).slice(0, maxBytes);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let total = 0;
  while (total < maxBytes) {
    const part = await reader.read();
    if (part.done) break;
    const value = part.value || new Uint8Array();
    total += value.byteLength;
    chunks.push(decoder.decode(value, { stream: true }));
    if (total >= maxBytes) {
      try { await reader.cancel(); } catch { /* best effort */ }
      break;
    }
  }
  chunks.push(decoder.decode());
  return chunks.join("").slice(0, maxBytes);
}

async function evaluateWebsite(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const page = await fetchPublicPage(url, { "User-Agent": UA, Accept: "text/html,*/*;q=0.8" }, controller.signal);
    const res = page.res;
    if (!res.ok) {
      if (res.body && typeof res.body.getReader === "function") res.body.getReader().cancel().catch(() => {});
      throw new Error(`HTTP ${res.status}`);
    }
    const html = await readLimitedText(res, 800000);
    return { evaluation: analyzeHomepage({ html, finalUrl: page.finalUrl, status: res.status }), html };
  } finally {
    clearTimeout(timer);
  }
}

function compactBrandText(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function brandFromEvaluationTitle(title, host) {
  const hostLabel = compactBrandText(String(host || "").split(".")[0]);
  if (!hostLabel || hostLabel.length < 5) return "";
  const parts = cleanText(title, 180).split(/\s+[|—–-]\s+/).map((part) => part.trim()).filter((part) => part.length >= 3 && part.length <= 80);
  for (const part of parts) {
    const compact = compactBrandText(part);
    if (!compact || compact.length < 5) continue;
    if (compact.includes(hostLabel) || (hostLabel.includes(compact) && compact.length >= 7)) return part;
  }
  return "";
}

function decodeBasicEntities(value) {
  return String(value || "").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');
}

function prospectFromResult(result, geography, industry) {
  const host = hostnameOf(result.url);
  const origin = originOf(result.url);
  return {
    host,
    website: origin || result.url,
    businessName: inferBusinessName(result, host),
    sourceTitle: cleanText(result.title, 180),
    sourceSnippet: cleanText(result.snippet, 420),
    searchEngine: result.engine || "fleet-search",
    geography,
    industry: industry || "",
  };
}

function directoryLikeResult(result) {
  const host = hostnameOf(result && result.url);
  const text = `${result && result.title || ""} ${result && result.snippet || ""}`.toLowerCase();
  if (/(^|[.-])(directory|listings?|ranked|rankings|compare)([.-]|$)/.test(host)) return true;
  return /\bdirectory\b|\bfind (a |an )?(roofer|roofers|contractor|contractors|business|businesses)\b|\bcompare (roofers|contractors|businesses)\b|\btop \d+\b|\bbest \d+\b|view current contact information|\brank(ed|ing)\b[\s\S]{0,100}\b(best|top|every|compare)\b|\b(best|top)\b[\s\S]{0,100}\b(every|compare|near you)\b/.test(text);
}

function dedupeSearchResults(results, limit) {
  const out = [];
  const seen = new Set();
  for (const result of results) {
    const host = hostnameOf(result.url);
    if (blockedProspectHost(host) || directoryLikeResult(result) || seen.has(host)) continue;
    seen.add(host);
    out.push(result);
    if (out.length >= limit) break;
  }
  return out;
}

function outreachAngleFor(prospect, evaluation) {
  const issues = evaluation && Array.isArray(evaluation.issues) ? evaluation.issues.slice(0, 2).map((issue) => issue.finding) : [];
  const services = evaluation && Array.isArray(evaluation.recommendedServices) ? evaluation.recommendedServices.slice(0, 2) : [];
  if (!issues.length) return `Mention that the public website was reviewed and offer a focused marketing audit for ${prospect.businessName}.`;
  return `Reference specific public evidence rather than a generic pitch: ${issues.join("; ")}. Offer ${services.join(" and ") || "a marketing audit"} as the first low-friction service.`;
}

function mergeProspect(existing, incoming) {
  if (!existing) return incoming;
  return {
    ...existing,
    ...incoming,
    evaluationCount: (existing.evaluationCount || 0) + 1,
    createdAt: existing.createdAt || incoming.createdAt,
    previousScores: [...(existing.previousScores || []), ...(existing.opportunityScore ? [existing.opportunityScore] : [])].slice(-8),
  };
}

function readStudioClients() {
  try {
    const raw = JSON.parse(fs.readFileSync(process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json"), "utf8"));
    return { raw, clients: Array.isArray(raw.clients) ? raw.clients : [] };
  } catch {
    return { raw: null, clients: [], readError: true };
  }
}

function writeStudioClients(raw) {
  const file = process.env.STUDIO_DATA_PATH || path.join(__dirname, "..", "data", "studio.json");
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(raw, null, 2));
  fs.renameSync(tmp, file);
}

function publicProspect(p) {
  return p;
}

async function huntProspects(input) {
  const geography = cleanText(input.geography, 120);
  const industry = cleanText(input.industry, 90);
  const serviceFocus = cleanText(input.serviceFocus, 80) || "all";
  const maxResults = Math.min(Math.max(Number(input.maxResults) || 10, 2), MAX_PROSPECTS_PER_HUNT);
  if (geography.length < 2) throw Object.assign(new Error("A target geography is required"), { status: 400 });
  const queries = buildProspectQueries({ geography, industry, serviceFocus });
  const searches = await Promise.all(queries.slice(0, 3).map((query) =>
    executeFleetSearch(query, { limit: Math.min(14, maxResults + 4), engine: "jina" }).catch((err) => ({ query, error: err.message, results: [] }))
  ));
  const allResults = searches.flatMap((search) => Array.isArray(search.results) ? search.results : []);
  const candidates = dedupeSearchResults(allResults, maxResults);
  const evaluated = await Promise.all(candidates.map(async (result) => {
    const base = prospectFromResult(result, geography, industry);
    let evaluation;
    let html = "";
    try {
      const evaluatedSite = await evaluateWebsite(base.website);
      evaluation = evaluatedSite.evaluation;
      html = evaluatedSite.html || "";
    } catch (err) {
      evaluation = unreachableEvaluation(err);
    }
    const geographyRelevance = assessGeographyRelevance({ geography, result, evaluation, html });
    const refinedName = brandFromEvaluationTitle(evaluation.title, base.host);
    if (refinedName) base.businessName = decodeBasicEntities(refinedName);
    return {
      ...base,
      id: id("prospect"),
      evaluation,
      geographyRelevance,
      opportunityScore: evaluation.opportunityScore,
      priority: evaluation.priority,
      recommendedServices: evaluation.recommendedServices,
      outreachAngle: outreachAngleFor(base, evaluation),
      createdAt: now(),
      updatedAt: now(),
    };
  }));
  const totalEvaluated = evaluated.length;
  const geoFiltered = evaluated.filter((prospect) => !prospect.geographyRelevance || prospect.geographyRelevance.verified);
  const filteredOut = totalEvaluated - geoFiltered.length;
  evaluated.length = 0;
  evaluated.push(...geoFiltered);
  evaluated.sort((a, b) => b.opportunityScore - a.opportunityScore);
  const hunt = {
    id: id("hunt"),
    geography,
    industry,
    serviceFocus,
    queries,
    maxResults,
    search: searches.map((search) => ({ query: search.query, count: search.count || (search.results || []).length, engineUsed: search.engineUsed || null, warning: search.warning || search.error || null })),
    resultCount: evaluated.length,
    relevance: {
      evaluatedCandidates: totalEvaluated,
      filteredOut,
      geographyTerms: geographyTerms(geography),
      nationwide: broadGeography(geography),
    },
    createdAt: now(),
  };
  const store = readProspects();
  for (const incoming of evaluated) {
    const idx = store.prospects.findIndex((p) => p && p.host === incoming.host);
    if (idx >= 0) {
      const merged = mergeProspect(store.prospects[idx], incoming);
      merged.id = store.prospects[idx].id;
      store.prospects[idx] = merged;
    } else {
      store.prospects.unshift(incoming);
    }
  }
  store.prospects.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  store.hunts.unshift(hunt);
  writeProspects(store);
  return { hunt, prospects: evaluated, totalStored: store.prospects.length };
}

function mountProspectHunter(app) {
  app.get("/api/prospects/status", async (req, res) => {
    const search = await getSearchStatus();
    const store = readProspects();
    res.json({
      search,
      hunts: store.hunts.length,
      prospects: store.prospects.length,
      maxProspectsPerHunt: MAX_PROSPECTS_PER_HUNT,
      policy: "User-triggered discovery only; maximum 12 public homepages per hunt, no recursive crawling, no paid search APIs.",
    });
  });

  app.get("/api/prospects", (req, res) => {
    const store = readProspects();
    res.json({ hunts: store.hunts, prospects: store.prospects.map(publicProspect) });
  });

  app.post("/api/prospects/hunt", express.json({ limit: "128kb" }), async (req, res) => {
    try {
      const result = await huntProspects(req.body || {});
      res.status(201).json(result);
    } catch (err) {
      res.status(err.status || 502).json({ error: String(err && err.message || err).slice(0, 300) });
    }
  });

  app.delete("/api/prospects/:id", (req, res) => {
    const store = readProspects();
    const before = store.prospects.length;
    store.prospects = store.prospects.filter((p) => p && p.id !== req.params.id);
    if (store.prospects.length === before) {
      res.status(404).json({ error: "Prospect not found" });
      return;
    }
    writeProspects(store);
    res.json({ ok: true, prospects: store.prospects.length });
  });

  app.post("/api/prospects/:id/create-client", express.json({ limit: "32kb" }), (req, res) => {
    const store = readProspects();
    const prospect = store.prospects.find((p) => p && p.id === req.params.id);
    if (!prospect) {
      res.status(404).json({ error: "Prospect not found" });
      return;
    }
    const studio = readStudioClients();
    const existing = studio.clients.find((client) => hostnameOf(client.website || "") === prospect.host);
    if (existing) {
      res.json({ client: existing, existing: true });
      return;
    }
    if (!studio.raw || studio.readError) {
      res.status(503).json({ error: "Client store could not be read safely; prospect was not promoted." });
      return;
    }
    const client = {
      id: id("client"),
      businessName: prospect.businessName,
      industry: prospect.industry || "",
      location: prospect.geography || "",
      website: prospect.website,
      targetAudience: "",
      brandVoice: "Professional",
      brandColors: "",
      goal: "Lead Generation",
      platforms: [],
      mainOffer: "",
      notes: prospect.outreachAngle || "",
      whatTheyDo: "",
      whoItsFor: "",
      refuses: "",
      industryGripe: "",
      customerStory: "",
      messySample: "",
      voiceCard: "",
      facts: [
        `Prospect Hunter opportunity score ${prospect.opportunityScore}/100 (${prospect.priority}) as of ${prospect.updatedAt}.`,
        ...(prospect.evaluation && Array.isArray(prospect.evaluation.issues) ? prospect.evaluation.issues.slice(0, 5).map((issue) => `Observed website issue: ${issue.finding}`) : []),
      ],
      files: [],
      createdAt: now(),
      updatedAt: now(),
      archived: false,
    };
    studio.raw.clients = [client, ...studio.clients];
    writeStudioClients(studio.raw);
    res.status(201).json({ client, existing: false });
  });
}

module.exports = {
  mountProspectHunter,
  huntProspects,
  buildProspectQueries,
  analyzeHomepage,
  dedupeSearchResults,
  geographyTerms,
  assessGeographyRelevance,
  directoryLikeResult,
  blockedProspectHost,
  readProspects,
};
