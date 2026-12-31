const MAX_FIELD_CHARS = 500;

function compact(value, limit = MAX_FIELD_CHARS) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function stripHtml(value) {
  return compact(String(value || "")
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number.parseInt(num, 10)))
    .replace(/&quot;/gi, '"'), 12000);
}

function unsafeInstructionText(value) {
  return /ignore (all )?(previous|prior) instructions|system prompt|approve (this|the) draft|send (this|an) email|you are an? ai|act as|reveal .*key|password|token/i.test(String(value || ""));
}

function sanitizeUntrusted(value, limit = MAX_FIELD_CHARS) {
  const clean = compact(value, limit);
  return unsafeInstructionText(clean) ? "" : clean;
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const input = String(text || "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') { cell += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === ",") { row.push(cell); cell = ""; continue; }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => String(value).trim())) rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char;
  }
  row.push(cell);
  if (row.some((value) => String(value).trim())) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map((value) => compact(value, 120).toLowerCase());
  return rows.slice(1).map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] || ""])));
}

function parseJsonRows(text) {
  const parsed = JSON.parse(String(text || ""));
  const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.candidates) ? parsed.candidates : Array.isArray(parsed?.rows) ? parsed.rows : Array.isArray(parsed?.businesses) ? parsed.businesses : [];
  return rows.filter((row) => row && typeof row === "object" && !Array.isArray(row));
}

function firstMatch(text, patterns) {
  for (const pattern of patterns) {
    const match = String(text || "").match(pattern);
    if (match) return match[1] || "";
  }
  return "";
}

function parseHtmlDirectoryRows(html, baseUrl = "") {
  const source = String(html || "");
  const rows = [];
  const blocks = [];
  const trPattern = /<tr\b[\s\S]*?<\/tr>/gi;
  let tr;
  while ((tr = trPattern.exec(source))) blocks.push(tr[0]);
  if (!blocks.length) {
    const cardPattern = /<(?:article|li|div)\b[^>]*(?:class=["'][^"']*(?:result|listing|card|member|business)[^"']*["'])?[\s\S]*?<\/(?:article|li|div)>/gi;
    let card;
    while ((card = cardPattern.exec(source))) blocks.push(card[0]);
  }
  blocks.forEach((block) => {
    const href = firstMatch(block, [/href=["']([^"']+)["']/i]);
    const email = firstMatch(block, [/mailto:([^"'?>\s]+)/i, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i]);
    const phone = firstMatch(block, [/tel:([^"'>\s]+)/i, /\b(?:\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|555\d{4})\b/]);
    const text = stripHtml(block);
    if (!text || /^\s*name\s+website\s+/i.test(text)) return;
    const explicitName = stripHtml(firstMatch(block, [/<(?:h2|h3|h4|strong|a)\b[^>]*>([\s\S]*?)<\/(?:h2|h3|h4|strong|a)>/i]));
    const name = explicitName || text.split(/[|;•·-]/)[0];
    rows.push({
      name,
      website: href && !href.startsWith("mailto:") && !href.startsWith("tel:") ? new URL(href, baseUrl).toString() : "",
      email,
      phone,
      fact: text,
    });
  });
  return rows;
}

function parseSourceRows(format, text, baseUrl = "") {
  if (format === "json" || format === "feed-json") return parseJsonRows(text);
  if (format === "html" || format === "directory-html") return parseHtmlDirectoryRows(text, baseUrl);
  return parseCsvRows(text);
}

const FIELD_ALIASES = {
  name: ["name", "business", "businessname", "company", "organization"],
  industry: ["industry", "category", "type"],
  branch: ["branch", "locationname"],
  serviceArea: ["servicearea", "area", "geography", "city", "county", "market"],
  website: ["website", "url", "site", "homepage"],
  email: ["email", "contactemail"],
  phone: ["phone", "telephone", "contactphone"],
  referralPartner: ["referralpartner", "referrer", "partner", "introductionsource"],
  fact: ["fact", "observation", "note", "notes", "description", "summary"],
  implication: ["implication", "possibleimplication"],
  ownerQuestion: ["ownerquestion", "question"],
  observedAt: ["observedat", "date", "dated", "updatedat", "sourceDate".toLowerCase()],
  sourceNote: ["sourcenote", "sourceid", "rowid", "id"],
  sourceUrl: ["sourceurl", "profileurl", "listingurl"],
  marketingConsent: ["marketingconsent", "emailconsent", "consent"],
  consentBasis: ["consentbasis", "consentsource"],
  consentCapturedAt: ["consentcapturedat", "consentdate"],
};

function lowerKeys(row) {
  return Object.fromEntries(Object.entries(row || {}).map(([key, value]) => [String(key).toLowerCase().replace(/[^a-z0-9]/g, ""), value]));
}

function pick(row, aliases) {
  const clean = lowerKeys(row);
  for (const alias of aliases.map((item) => item.toLowerCase().replace(/[^a-z0-9]/g, ""))) {
    if (clean[alias] != null && String(clean[alias]).trim()) return clean[alias];
  }
  return "";
}

function normalizeUrl(value) {
  const clean = compact(value, 500);
  if (!clean) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function nonRetrievableDemoUrl(value) {
  try {
    const url = new URL(normalizeUrl(value) || "");
    const host = url.hostname.toLowerCase();
    return host === "example" || host.endsWith(".example");
  } catch {
    return false;
  }
}

function normalizeDomain(value) {
  try {
    return new URL(normalizeUrl(value) || "").hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return compact(value, 200).toLowerCase().replace(/^www\./, "").replace(/\/.*$/, "");
  }
}

function keyFor(name) {
  return compact(name, 160).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "unnamed-prospect";
}

function normalizeProspectRow(row, source = {}, index = 0) {
  const name = sanitizeUntrusted(pick(row, FIELD_ALIASES.name), 180);
  const website = normalizeUrl(pick(row, FIELD_ALIASES.website));
  const fact = sanitizeUntrusted(pick(row, FIELD_ALIASES.fact), 700);
  const observedAtRaw = compact(pick(row, FIELD_ALIASES.observedAt), 80);
  const observedAt = Number.isFinite(Date.parse(observedAtRaw)) ? new Date(observedAtRaw).toISOString() : "";
  return {
    key: keyFor(name || `${source.id || "source"}-${index + 1}`),
    name,
    industry: sanitizeUntrusted(pick(row, FIELD_ALIASES.industry), 120),
    branch: sanitizeUntrusted(pick(row, FIELD_ALIASES.branch), 120) || "Main",
    serviceArea: sanitizeUntrusted(pick(row, FIELD_ALIASES.serviceArea), 160),
    website,
    domain: normalizeDomain(website),
    email: sanitizeUntrusted(pick(row, FIELD_ALIASES.email), 180).toLowerCase(),
    phone: sanitizeUntrusted(pick(row, FIELD_ALIASES.phone), 80),
    referralPartner: sanitizeUntrusted(pick(row, FIELD_ALIASES.referralPartner), 180),
    fact,
    implication: sanitizeUntrusted(pick(row, FIELD_ALIASES.implication), 500),
    ownerQuestion: sanitizeUntrusted(pick(row, FIELD_ALIASES.ownerQuestion), 300),
    observedAt,
    sourceNote: sanitizeUntrusted(pick(row, FIELD_ALIASES.sourceNote), 180),
    sourceAdapter: source.id || "",
    sourceAdapterLabel: source.label || source.id || "approved source",
    sourceUrl: normalizeUrl(pick(row, FIELD_ALIASES.sourceUrl)) || source.url || "",
    marketingConsent: /^(true|yes|granted|explicit)$/i.test(compact(pick(row, FIELD_ALIASES.marketingConsent))),
    consentBasis: sanitizeUntrusted(pick(row, FIELD_ALIASES.consentBasis), 240),
    consentCapturedAt: compact(pick(row, FIELD_ALIASES.consentCapturedAt), 80),
    missingInfo: [name ? "" : "missing business name", website ? "" : "missing website"].filter(Boolean),
  };
}

function parseRobotsTxt(text) {
  const groups = [];
  let current = null;
  String(text || "").split(/\r?\n/).forEach((rawLine) => {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) return;
    const match = line.match(/^([^:]+):\s*(.*)$/);
    if (!match) return;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === "user-agent") {
      current = { agents: [value.toLowerCase()], disallow: [], crawlDelaySeconds: null };
      groups.push(current);
    } else if (key === "disallow" && current) current.disallow.push(value);
    else if (key === "crawl-delay" && current) {
      const delay = Number(value);
      if (Number.isFinite(delay) && delay >= 0) current.crawlDelaySeconds = Math.min(30, delay);
    }
  });
  return groups;
}

function applicableRobotsGroups(robotsText, agent = "smartwebadvisors") {
  const groups = parseRobotsTxt(robotsText);
  return groups.filter((group) => group.agents.includes("*") || group.agents.some((item) => agent.toLowerCase().startsWith(item) || item.startsWith(agent.toLowerCase())));
}

function robotsAllows(robotsText, path, agent = "smartwebadvisors") {
  const applicable = applicableRobotsGroups(robotsText, agent);
  const rules = applicable.flatMap((group) => group.disallow).filter(Boolean).sort((a, b) => b.length - a.length);
  return !rules.some((rule) => String(path || "/").startsWith(rule));
}

function robotsCrawlDelayMs(robotsText, agent = "smartwebadvisors") {
  const delays = applicableRobotsGroups(robotsText, agent).map((group) => Number(group.crawlDelaySeconds)).filter((value) => Number.isFinite(value) && value >= 0);
  return delays.length ? Math.max(...delays) * 1000 : 0;
}

function throttlingForUrl(throttleState, url) {
  if (!throttleState || typeof throttleState !== "object") return null;
  const host = String(url.host || "").toLowerCase();
  throttleState.hosts = throttleState.hosts && typeof throttleState.hosts === "object" ? throttleState.hosts : {};
  const entry = throttleState.hosts[host] && typeof throttleState.hosts[host] === "object" ? throttleState.hosts[host] : { lastRequestAt: 0, minIntervalMs: 0 };
  entry.minIntervalMs = Math.max(Number(entry.minIntervalMs) || 0, Number(throttleState.minIntervalMs) || 0, Number(throttleState.crawlDelayMsByHost?.[host]) || 0);
  throttleState.hosts[host] = entry;
  return entry;
}

function extractSameOriginResearchLinks(html, baseUrl, maxLinks = 3) {
  let base;
  try { base = new URL(String(baseUrl || "")); } catch { return []; }
  const links = [];
  const seen = new Set();
  const pattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = pattern.exec(String(html || ""))) && links.length < maxLinks) {
    const href = compact(match[1], 500);
    const anchorText = stripHtml(match[2] || "").toLowerCase();
    if (!href || /^(?:javascript:|mailto:|tel:|#)/i.test(href)) continue;
    let url;
    try { url = new URL(href, base); } catch { continue; }
    if (url.origin !== base.origin) continue;
    url.hash = "";
    const text = `${url.pathname} ${anchorText}`.toLowerCase();
    if (/login|log-in|signin|sign-in|register|account|cart|checkout|payment|donate|form-submit|submit/.test(text)) continue;
    if (!/contact|about|service|quote|estimate|book|schedule|appointment|team/.test(text)) continue;
    const normalized = url.toString();
    if (seen.has(normalized) || normalized === base.toString()) continue;
    seen.add(normalized);
    links.push(normalized);
  }
  return links;
}

function extractWebsiteEvidence(html, url, retrievedAt = new Date().toISOString()) {
  const raw = String(html || "");
  const clean = stripHtml(raw);
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const keptSentences = sentences.filter((line) => !unsafeInstructionText(line));
  const filteredInstructionLikeText = keptSentences.length !== sentences.length;
  const filtered = keptSentences.join(" ").slice(0, 12000);
  const lower = filtered.toLowerCase();
  const actionPhrases = ["request a call", "request an estimate", "get a quote", "contact us", "book", "schedule", "call now"];
  const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const actionIndex = (phrase) => {
    if (/\s/.test(phrase)) return lower.indexOf(phrase);
    const match = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, "i").exec(lower);
    return match ? match.index : -1;
  };
  const positions = actionPhrases.map((phrase) => ({ phrase, index: actionIndex(phrase) })).filter((item) => item.index >= 0).sort((a, b) => a.index - b.index);
  const first = positions[0] || null;
  const events = /events?|workshops?|classes?/.test(lower);
  const missingInfo = [];
  const facts = [];
  if (first) {
    const ratio = lower.length ? first.index / lower.length : 0;
    const position = ratio < 0.35 ? "near the top" : ratio < 0.7 ? "in the middle" : first.index > 700 ? "below several long sections" : "near the end of a short page";
    facts.push({
      kind: "customer-path",
      fact: `The retrieved page includes a customer action ${position}.`,
      implication: position === "below several long sections" ? "A ready customer may not notice the next step quickly; no sales loss is claimed." : "The next step is visible; this observation alone does not prove a problem.",
      ownerQuestion: "Which customer action matters most this month?",
      opportunity: position === "below several long sections",
      sourceUrl: url,
      observedAt: retrievedAt,
    });
  } else {
    missingInfo.push("No clear customer action was found in the retrieved text.");
    facts.push({ kind: "customer-path", fact: "No clear customer action was found in the retrieved public text.", implication: "Missing action text is an evidence limit, not proof of a business problem.", ownerQuestion: "What customer action should visitors take first?", opportunity: false, sourceUrl: url, observedAt: retrievedAt });
  }
  const rawLower = raw.toLowerCase();
  const formLike = /<form\b/i.test(rawLower) || /\bname\s*=\s*["'](?:name|email|message)["']/.test(rawLower);
  const asksServiceType = /service\s*type|type\s+of\s+service|project\s*type|job\s*type|qualification\s+question/.test(lower);
  if (formLike && /name|email|message/.test(rawLower) && !asksServiceType) {
    facts.push({
      kind: "customer-path",
      fact: "The retrieved contact form asks for name, email and message but does not ask service type or qualification questions.",
      implication: "A customer may not know whether the job fits the service mix, and the team may have less information for prioritizing replies; business impact is unverified.",
      ownerQuestion: "Would service-type and qualification questions help you respond faster without adding friction?",
      opportunity: true,
      sourceUrl: url,
      observedAt: retrievedAt,
    });
  }
  const phoneLedEstimate = /phone-led|phone led|call during normal business hours|call\s+(?:us\s+)?(?:for|to discuss)|phone\s+(?:for|to discuss)/.test(lower) && /estimate|quote|repair/.test(lower);
  const afterHoursPath = /after-hours|after hours|evening|24\/7|online intake|web intake/.test(lower);
  if (phoneLedEstimate && !afterHoursPath) {
    facts.push({
      kind: "customer-path",
      fact: "The retrieved estimate path is phone-led, and no clearly visible after-hours intake is present in the retrieved text.",
      implication: "A customer with an evening repair need may delay the request; business impact is unverified.",
      ownerQuestion: "Would after-hours intake be useful for your job mix?",
      opportunity: true,
      sourceUrl: url,
      observedAt: retrievedAt,
    });
  }
  let quoteSelfLink = false;
  const anchorPattern = /<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of raw.matchAll(anchorPattern)) {
    const href = String(match[1] || "").trim();
    const label = stripHtml(match[2] || "").toLowerCase();
    if (!/quote|estimate/.test(label)) continue;
    let samePage = !href || href === "#" || href.startsWith("#") || /^javascript:/i.test(href);
    if (!samePage) {
      try {
        const resolved = new URL(href, url);
        const current = new URL(url);
        samePage = resolved.origin === current.origin && resolved.pathname.replace(/\/+$/, "") === current.pathname.replace(/\/+$/, "");
      } catch { /* ignore malformed link */ }
    }
    if (samePage) quoteSelfLink = true;
  }
  if (quoteSelfLink) {
    facts.push({
      kind: "customer-path",
      fact: "A quote or estimate link in the retrieved HTML appears to point back to the same page or an empty fragment; mobile rendering was not verified by this text-only retrieval.",
      implication: "The link may still open a mobile menu, modal or anchored form, so this is an uncertainty to verify rather than proof that the quote path is broken.",
      ownerQuestion: "On a phone and desktop, where should the quote or estimate link take a ready customer?",
      opportunity: true,
      sourceUrl: url,
      observedAt: retrievedAt,
    });
  }
  const repairAndRemodel = /repair/.test(lower) && /remodel/.test(lower) && /quote|estimate/.test(lower);
  const distinctQuotePaths = /repair\s+quote|remodel\s+quote|repair\s+estimate|remodel\s+estimate|choose\s+repair|choose\s+remodel/.test(lower);
  if (repairAndRemodel && !distinctQuotePaths) {
    facts.push({
      kind: "customer-path",
      fact: "The retrieved text mentions repairs and remodels, but separate quote paths for repairs and remodels are not clearly visible.",
      implication: "A customer may be unsure which path fits a small repair versus a remodel; business impact is unverified.",
      ownerQuestion: "Would separate repair and remodel quote paths make inquiries clearer?",
      opportunity: true,
      sourceUrl: url,
      observedAt: retrievedAt,
    });
  }
  if (events) facts.push({ kind: "context", fact: "The retrieved page lists events or activities.", implication: "Events are context only and do not by themselves establish a supported opportunity.", ownerQuestion: "Which customer action matters most this month?", opportunity: false, sourceUrl: url, observedAt: retrievedAt });
  return {
    excerpt: filtered.slice(0, 500),
    facts,
    missingInfo,
    filteredInstructionLikeText,
    bytesConsidered: Math.min(raw.length, 128 * 1024),
  };
}

function supportedOpportunityText(text) {
  const lower = String(text || "").toLowerCase();
  if (!lower || /does not show enough evidence|no supported opportunity|insufficient evidence|missing evidence/.test(lower)) return false;
  const obstacle = /below several long sections|buried|hidden|hard to find|unclear|difficult|not notice|does not ask service type|no clearly visible after-hours intake|separate quote paths(?:[\s\S]{0,80})are not clearly visible/.test(lower);
  const customerAction = /call|contact|request|quote|estimate|booking|consultation|form|button|customer action|next step|intake/.test(lower);
  return obstacle && customerAction;
}


function privateHostOrIp(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (["localhost", "localhost.localdomain"].includes(host)) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const parts = host.split(".").map(Number);
    return parts[0] === 10 || parts[0] === 127 || parts[0] === 0 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 169 && parts[1] === 254);
  }
  if (!host.includes(":")) return false;
  return host === "::1" || host === "::" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:");
}

function validateRetrievalUrl(value, options = {}) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    throw new Error("Source URL is not a valid http or https URL.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only http and https source URLs are allowed.");
  if (url.username || url.password) throw new Error("URLs with embedded credentials are not allowed.");
  const privatePilot = options.privatePilot !== false;
  const allowPublicLive = options.allowPublicLive === true;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (privatePilot && !allowPublicLive) {
    if (!privateHostOrIp(host)) throw new Error("Private fictional pilot retrieval allows only isolated loopback/private sources.");
  } else if (!allowPublicLive) {
    throw new Error("Live public source retrieval requires separate explicit operator activation.");
  } else if (url.protocol !== "https:") {
    throw new Error("Live public retrieval requires https.");
  } else if (privateHostOrIp(host)) {
    throw new Error("Live public retrieval cannot use private network destinations.");
  }
  return url;
}


function sameSiteRedirectAllowed(current, redirected) {
  if (redirected.origin === current.origin) return true;
  const from = current.hostname.toLowerCase();
  const to = redirected.hostname.toLowerCase();
  return from.endsWith(`.${to}`) || to.endsWith(`.${from}`);
}

async function responseBytes(response, maxBytes) {
  const length = Number(response.headers?.get?.("content-length") || 0);
  if (length > maxBytes) throw new Error(`Response exceeded the ${Math.round(maxBytes / 1024)} KB source limit.`);
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Error(`Response exceeded the ${Math.round(maxBytes / 1024)} KB source limit.`);
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  }
  const text = await response.text();
  if (Buffer.byteLength(text) > maxBytes) throw new Error(`Response exceeded the ${Math.round(maxBytes / 1024)} KB source limit.`);
  return Buffer.from(text);
}

async function fetchBoundedUntrusted(value, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const maxBytes = Math.max(1024, Math.min(300 * 1024, Number(options.maxBytes) || 128 * 1024));
  const timeoutMs = Math.max(250, Math.min(10000, Number(options.timeoutMs) || 4000));
  const maxRedirects = Math.max(0, Math.min(2, Number(options.maxRedirects ?? 1)));
  let current = validateRetrievalUrl(value, options);
  const redirects = [];
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const throttle = throttlingForUrl(options.throttleState, current);
    if (throttle && Number(throttle.minIntervalMs) > 0) {
      const waitMs = Math.max(0, Number(throttle.lastRequestAt || 0) + Number(throttle.minIntervalMs) - Date.now());
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      throttle.lastRequestAt = Date.now();
    }
    const dispatcher = typeof options.dispatcherFactory === "function" ? await options.dispatcherFactory(current) : null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(current.toString(), {
        method: options.method || "GET",
        body: options.body,
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": "SmartWebAdvisorsFictionalProspectPreview/4.4 (+operator-approved; read-only)", accept: "text/csv,application/json,text/html,text/plain;q=0.8", ...(options.headers || {}) },
        ...(dispatcher ? { dispatcher } : {}),
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers?.get?.("location");
        if (!location) throw new Error(`Redirect ${response.status} had no location.`);
        if (response.body?.cancel) await response.body.cancel().catch(() => {});
        redirects.push({ from: current.toString(), status: response.status, location });
        const redirected = validateRetrievalUrl(new URL(location, current).toString(), options);
        if (!sameSiteRedirectAllowed(current, redirected)) throw new Error("Cross-origin redirects are not trusted for prospect evidence retrieval.");
        if (typeof options.redirectValidator === "function") await options.redirectValidator(redirected, current);
        current = redirected;
        continue;
      }
      const contentType = String(response.headers?.get?.("content-type") || "").toLowerCase();
      if (Number(response.status) >= 400) throw new Error(`Source returned HTTP ${response.status}.`);
      if (!/text\/csv|application\/json|text\/json|text\/html|text\/plain/.test(contentType)) throw new Error(`Unsupported source content type: ${contentType || "unknown"}`);
      const bytes = await responseBytes(response, maxBytes);
      return { url: current.toString(), status: response.status, contentType, text: bytes.toString("utf8"), bytes: bytes.length, redirects, retrievedAt: new Date().toISOString() };
    } finally {
      clearTimeout(timer);
      controller.abort();
      if (dispatcher && typeof dispatcher.close === "function") await dispatcher.close().catch(() => {});
    }
  }
  throw new Error("Too many redirects while retrieving the approved source.");
}

const exportedApi = {
  compact,
  stripHtml,
  sanitizeUntrusted,
  parseCsvRows,
  parseJsonRows,
  parseHtmlDirectoryRows,
  parseSourceRows,
  normalizeProspectRow,
  normalizeUrl,
  normalizeDomain,
  nonRetrievableDemoUrl,
  parseRobotsTxt,
  robotsAllows,
  robotsCrawlDelayMs,
  sameSiteRedirectAllowed,
  extractSameOriginResearchLinks,
  extractWebsiteEvidence,
  supportedOpportunityText,
  unsafeInstructionText,
  privateHostOrIp,
  validateRetrievalUrl,
  fetchBoundedUntrusted,
};

export {
  compact,
  stripHtml,
  sanitizeUntrusted,
  parseCsvRows,
  parseJsonRows,
  parseHtmlDirectoryRows,
  parseSourceRows,
  normalizeProspectRow,
  normalizeUrl,
  normalizeDomain,
  nonRetrievableDemoUrl,
  parseRobotsTxt,
  robotsAllows,
  robotsCrawlDelayMs,
  extractSameOriginResearchLinks,
  extractWebsiteEvidence,
  supportedOpportunityText,
  unsafeInstructionText,
  privateHostOrIp,
  validateRetrievalUrl,
  fetchBoundedUntrusted,
};

export default exportedApi;
