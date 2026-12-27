const dns = require("dns").promises;
const net = require("net");

const MAX_BYTES = 300 * 1024;
const MAX_REDIRECTS = 2;
const TIMEOUT_MS = 8000;

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    return parts[0] === 10 || parts[0] === 127 || parts[0] === 0 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 169 && parts[1] === 254);
  }
  const lower = ip.toLowerCase();
  return lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80") || lower === "::";
}

function parsePublicUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Enter a valid http or https URL.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only public http and https URLs are allowed.");
  if (url.username || url.password) throw new Error("URLs with embedded credentials are not allowed.");
  const host = url.hostname.toLowerCase();
  if (["localhost", "localhost.localdomain"].includes(host) || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("Private hostnames are not allowed.");
  if (net.isIP(host) && privateIp(host)) throw new Error("Private network destinations are not allowed.");
  return url;
}

async function assertPublicHost(url, lookup = dns.lookup) {
  const host = url.hostname;
  if (net.isIP(host)) return;
  let addresses;
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch (error) {
    throw new Error(`Could not resolve public host: ${error.code || error.message}`);
  }
  if (!addresses.length || addresses.some((entry) => privateIp(entry.address))) throw new Error("DNS resolves to a private or unavailable network address.");
}

function htmlToText(html) {
  return String(html)
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function injectionish(line) {
  return /ignore (all )?(previous|prior) instructions|system prompt|approve (this|the) draft|send (this|an) email|you are an? ai|act as/i.test(line);
}

function analyzeRetrievedText(text) {
  const clean = htmlToText(text).slice(0, 12000);
  const sentences = clean.split(/(?<=[.!?])\s+/).filter((line) => line && !injectionish(line));
  const lower = clean.toLowerCase();
  const facts = [];
  const serviceMatch = sentences.find((line) => /services|remodel|repair|menu|consult|legal|care|education/i.test(line) && line.length < 260);
  if (serviceMatch) facts.push({ kind: "service-clarity", fact: serviceMatch });
  const actionWords = ["request an estimate", "get a quote", "contact us", "book", "call now", "schedule"];
  const actionIndex = actionWords.map((phrase) => lower.indexOf(phrase)).filter((index) => index >= 0).sort((a, b) => a - b)[0];
  if (actionIndex >= 0) {
    const position = actionIndex < lower.length * 0.35 ? "near the top" : actionIndex < lower.length * 0.7 ? "in the middle" : "below several long sections";
    facts.push({ kind: "customer-path", fact: `The public page includes a customer action ${position}.`, actionFound: true, actionPosition: position });
  } else facts.push({ kind: "customer-path", fact: "No clear customer action was found in the retrieved public text.", actionFound: false });
  return {
    excerpt: sentences.slice(0, 5).join(" ").slice(0, 1200),
    facts,
    filteredInstructionLikeText: sentences.length !== clean.split(/(?<=[.!?])\s+/).filter(Boolean).length,
  };
}

async function fetchLimited(url, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const lookup = options.lookup || dns.lookup;
  let current = parsePublicUrl(url);
  const redirects = [];
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertPublicHost(current, lookup);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || TIMEOUT_MS);
    let response;
    try {
      response = await fetchImpl(current, { redirect: "manual", signal: controller.signal, headers: { "user-agent": "SmartWebAdvisorsAssessmentResearch/0.1 (+operator-initiated; contact owner for questions)", accept: "text/html,text/plain;q=0.8" } });
    } finally {
      clearTimeout(timer);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error(`Redirect response ${response.status} had no location.`);
      redirects.push({ from: current.toString(), status: response.status, location });
      current = parsePublicUrl(new URL(location, current).toString());
      continue;
    }
    const type = response.headers.get("content-type") || "";
    if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) throw new Error(`Unsupported content type for public evidence: ${type || "unknown"}`);
    const reader = response.body?.getReader ? response.body.getReader() : null;
    let bytes;
    if (reader) {
      const chunks = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) throw new Error("Public page exceeded the 300 KB evidence retrieval limit.");
        chunks.push(value);
      }
      bytes = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
    } else {
      const text = await response.text();
      if (Buffer.byteLength(text) > MAX_BYTES) throw new Error("Public page exceeded the 300 KB evidence retrieval limit.");
      bytes = Buffer.from(text);
    }
    return { url: current.toString(), redirects, status: response.status, contentType: type, text: bytes.toString("utf8"), bytes: bytes.length, retrievedAt: new Date().toISOString() };
  }
  throw new Error("Too many redirects while retrieving public evidence.");
}

function researchQuotaOk(state, cap = 10) {
  const today = new Date().toISOString().slice(0, 10);
  const count = (state.activities || []).filter((item) => item.type === "research-run" && String(item.at || "").slice(0, 10) === today).length;
  return { ok: count < cap, count, cap };
}

module.exports = { MAX_BYTES, analyzeRetrievedText, assertPublicHost, fetchLimited, htmlToText, parsePublicUrl, privateIp, researchQuotaOk };
