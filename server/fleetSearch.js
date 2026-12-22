const DEFAULT_SEARCH_URL = "http://127.0.0.1:8895";
const SEARX_FALLBACK_ENGINES = "bing,mojeek,qwant,startpage,wikipedia";

function searchHubConfig() {
  const baseUrl = (process.env.FLEET_SEARCH_URL || DEFAULT_SEARCH_URL).trim().replace(/\/+$/, "");
  const key = (process.env.FLEET_SEARCH_KEY || process.env.SEARCH_API_KEY || "").trim();
  return {
    configured: Boolean(key),
    key,
    baseUrl,
    healthUrl: `${baseUrl}/health`,
    searchUrl: `${baseUrl}/search`,
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function hostFromUrl(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function normalizeSearxResults(data, limit = 8) {
  const rows = Array.isArray(data && data.results) ? data.results : [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const url = String(row.url || "").trim();
    const title = String(row.title || "").trim();
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    out.push({
      title,
      url,
      snippet: String(row.content || row.snippet || "").replace(/\s+/g, " ").trim().slice(0, 420),
      source: hostFromUrl(url) || String(row.engine || "web"),
      engine: Array.isArray(row.engines) ? row.engines.join(",") : String(row.engine || "searxng"),
      publishedDate: row.publishedDate || null,
    });
    if (out.length >= limit) break;
  }
  return out;
}

function parseJinaSearchResults(markdown, limit = 8) {
  const text = String(markdown || "");
  if (!text.trim()) return [];
  const entries = new Map();
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\[(\d+)\]\s+(Title|URL Source|Description):\s*(.+)$/i);
    if (!m) continue;
    const idx = m[1];
    const field = m[2].toLowerCase();
    const val = m[3].trim();
    if (!entries.has(idx)) entries.set(idx, { title: "", url: "", snippet: "" });
    const item = entries.get(idx);
    if (field === "title") item.title = val;
    else if (field === "url source") item.url = val;
    else if (field === "description") item.snippet = val;
  }
  const out = [];
  const seen = new Set();
  for (const item of entries.values()) {
    if (!item.url || !item.title || seen.has(item.url)) continue;
    seen.add(item.url);
    out.push({
      title: item.title,
      url: item.url,
      snippet: item.snippet.replace(/\s+/g, " ").trim().slice(0, 420),
      source: hostFromUrl(item.url) || "web",
      engine: "jina-search",
      publishedDate: null,
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function getSearchStatus() {
  const cfg = searchHubConfig();
  if (!cfg.configured) {
    return {
      configured: false,
      connected: false,
      status: "offline",
      provider: "fleet-search-hub",
      nodesCount: 0,
      details: "FLEET_SEARCH_KEY is not configured on the server",
    };
  }
  try {
    const res = await fetchWithTimeout(cfg.healthUrl, {}, 4000);
    const data = await res.json().catch(() => null);
    const nodes = Array.isArray(data && data.nodes) ? data.nodes : [];
    const ok = Boolean(res.ok && data && data.ok);
    return {
      configured: true,
      connected: ok,
      status: ok ? "connected" : "degraded",
      provider: "fleet-search-hub",
      nodesCount: nodes.length,
      details: ok
        ? `Fleet Search Hub online (${nodes.length} SearXNG node${nodes.length === 1 ? "" : "s"} + Jina escalation)`
        : `Fleet Search Hub health returned HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      status: "offline",
      provider: "fleet-search-hub",
      nodesCount: 0,
      details: `Fleet Search Hub unreachable: ${err.message || "timeout"}`,
    };
  }
}

async function executeFleetSearch(query, { limit = 8, engine = "" } = {}) {
  const cfg = searchHubConfig();
  if (!cfg.configured) {
    const err = new Error("Fleet search key is not configured on the server.");
    err.status = 503;
    throw err;
  }
  const q = String(query || "").trim();
  if (!q) {
    const err = new Error("Query parameter q is required.");
    err.status = 400;
    throw err;
  }
  const cappedLimit = Math.min(Math.max(Number(limit) || 8, 1), 20);
  const headers = { Authorization: `Bearer ${cfg.key}` };
  const requestedEngine = String(engine || "").trim().toLowerCase();

  const tryJina = async () => {
    const jinaUrl = `${cfg.searchUrl}?q=${encodeURIComponent(q)}&engine=jina`;
    const res = await fetchWithTimeout(jinaUrl, { headers }, 30000);
    if (!res.ok) throw new Error(`Jina escalation HTTP ${res.status}`);
    const md = await res.text();
    return parseJinaSearchResults(md, cappedLimit);
  };

  // Prospect discovery can explicitly request the non-paid Jina lane because generic
  // search engines often ignore local intent and return businesses in the wrong state.
  if (requestedEngine === "jina") {
    let results = [];
    let lastError = "";
    try {
      results = await tryJina();
    } catch (err) {
      lastError = err.message || "jina timeout";
    }
    return {
      query: q,
      provider: "fleet-search-hub",
      engineUsed: "search-hub:jina",
      node: cfg.baseUrl,
      count: results.length,
      results,
      warning: results.length === 0 ? (lastError || "No web results returned for this query.") : undefined,
      checkedAt: new Date().toISOString(),
    };
  }

  // 1. Primary: self-hosted SearXNG pool (default engines)
  let node = "";
  let results = [];
  let engineUsed = "searxng";
  let lastError = "";

  const trySearx = async (extraParams = "") => {
    const url = `${cfg.searchUrl}?q=${encodeURIComponent(q)}${extraParams}`;
    const res = await fetchWithTimeout(url, { headers }, 18000);
    if (!res.ok) {
      lastError = `Search hub HTTP ${res.status}`;
      return null;
    }
    const data = await res.json().catch(() => null);
    if (!data) return null;
    node = data._node || node;
    return normalizeSearxResults(data, cappedLimit);
  };

  try {
    const primary = await trySearx("");
    if (primary && primary.length > 0) {
      results = primary;
      engineUsed = "searxng";
    }
  } catch (err) {
    lastError = err.message || "searxng timeout";
  }

  // 2. Fallback within self-hosted SearXNG: explicit alternate engines when default engines are throttled
  if (results.length === 0) {
    try {
      const alt = await trySearx(`&engines=${encodeURIComponent(SEARX_FALLBACK_ENGINES)}`);
      if (alt && alt.length > 0) {
        results = alt;
        engineUsed = "searxng:alt-engines";
      }
    } catch (err) {
      lastError = err.message || lastError;
    }
  }

  // 3. Documented Search Hub non-paid quality escalation: engine=jina (never paid serper/tavily)
  if (results.length === 0) {
    try {
      const parsed = await tryJina();
      if (parsed.length > 0) {
        results = parsed;
        engineUsed = "search-hub:jina";
      }
    } catch (err) {
      lastError = err.message || lastError;
    }
  }

  return {
    query: q,
    provider: "fleet-search-hub",
    engineUsed,
    node: node || cfg.baseUrl,
    count: results.length,
    results,
    warning: results.length === 0 ? (lastError || "No web results returned for this query.") : undefined,
    checkedAt: new Date().toISOString(),
  };
}

function mountFleetSearch(app) {
  app.get("/api/search/status", async (req, res) => {
    const status = await getSearchStatus();
    res.json(status);
  });

  app.get("/api/search", async (req, res) => {
    try {
      const q = String(req.query.q || "").trim();
      const limit = Number(req.query.limit || 8);
      const data = await executeFleetSearch(q, { limit });
      res.status(200).json(data);
    } catch (err) {
      res.status(err.status || 502).json({
        error: err.message || "Fleet search failed.",
        provider: "fleet-search-hub",
      });
    }
  });
}

module.exports = {
  mountFleetSearch,
  searchHubConfig,
  getSearchStatus,
  executeFleetSearch,
  normalizeSearxResults,
  parseJinaSearchResults,
};
