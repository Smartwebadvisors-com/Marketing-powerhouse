import { useEffect, useRef, useState } from "react";
import { DictateMic } from "./FleetAdditions";

const COLORS = {
  bg: "#080E1A",
  card: "#0D1525",
  cardAlt: "#111B33",
  border: "#1B2942",
  teal: "#00D4B0",
  white: "#EEF4FF",
  muted: "#7B8AA8",
  danger: "#FF5C7A",
  warn: "#FFB547",
  good: "#3BE0A6",
};

function statusTone(status) {
  if (status === "connected") {
    return {
      color: COLORS.good,
      bg: "rgba(59,224,166,0.12)",
      border: "rgba(59,224,166,0.35)",
      label: "Connected",
    };
  }
  if (status === "scope_limited") {
    return {
      color: COLORS.warn,
      bg: "rgba(255,181,71,0.12)",
      border: "rgba(255,181,71,0.35)",
      label: "Scope-Limited",
    };
  }
  if (status === "degraded") {
    return {
      color: COLORS.warn,
      bg: "rgba(255,181,71,0.12)",
      border: "rgba(255,181,71,0.35)",
      label: "Degraded",
    };
  }
  if (status === "pilot-disabled" || status === "pilot-dry-run-only") {
    return {
      color: COLORS.warn,
      bg: "rgba(255,181,71,0.12)",
      border: "rgba(255,181,71,0.35)",
      label: "Pilot-Blocked",
    };
  }
  if (status === "configured-self-hosted-fleet") {
    return {
      color: COLORS.warn,
      bg: "rgba(255,181,71,0.12)",
      border: "rgba(255,181,71,0.35)",
      label: "Unprobed",
    };
  }
  return {
    color: COLORS.danger,
    bg: "rgba(255,92,122,0.12)",
    border: "rgba(255,92,122,0.35)",
    label: "Offline",
  };
}

function formatPlatformLabel(platform) {
  const key = String(platform || "").toLowerCase().trim();
  if (key === "google") return "Google Business";
  if (key === "facebook") return "Facebook";
  if (key === "linkedin") return "LinkedIn";
  if (key === "instagram") return "Instagram";
  if (key === "pinterest") return "Pinterest";
  if (key === "tiktok") return "TikTok";
  if (key === "youtube" || key === "youtube shorts") return "YouTube Shorts";
  if (key === "threads") return "Threads";
  if (key === "twitter" || key === "x" || key === "x/twitter") return "X";
  if (!key) return "Social";
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function normalizePlatformKey(platform) {
  const low = String(platform || "").toLowerCase().trim();
  if (low.includes("linkedin")) return "linkedin";
  if (low.includes("facebook")) return "facebook";
  if (low.includes("google")) return "google";
  if (low.includes("instagram")) return "instagram";
  if (low.includes("pinterest")) return "pinterest";
  if (low.includes("tiktok")) return "tiktok";
  if (low.includes("youtube")) return "youtube";
  if (low.includes("threads")) return "threads";
  if (low.includes("twitter") || low === "x") return "twitter";
  return low;
}

function normalizeBrandKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function accountMatchesBrand(account, brandName) {
  const accKey = normalizeBrandKey(account && account.name);
  const brandKey = normalizeBrandKey(brandName);
  if (!accKey || !brandKey) return false;
  return accKey === brandKey || accKey.includes(brandKey) || brandKey.includes(accKey);
}

export function IntegrationsStatusBar({ integrations, loading, onRefresh, onNavigate }) {
  const allGhlAccounts = Array.isArray(integrations?.ghl?.accounts)
    ? integrations.ghl.accounts.filter((a) => a && a.id && a.deleted !== true)
    : [];
  const ghlAccounts = allGhlAccounts.filter((a) => a.active !== false && a.isExpired !== true);
  const ghlPlatforms = Array.isArray(integrations?.ghl?.platforms) && integrations.ghl.platforms.length
    ? integrations.ghl.platforms
    : Array.from(new Set(ghlAccounts.map((a) => a.platform).filter(Boolean)));
  const ghlExpiredPlatforms = Array.isArray(integrations?.ghl?.expiredPlatforms)
    ? integrations.ghl.expiredPlatforms
    : [];
  const ghlPlatformText = ghlPlatforms.map(formatPlatformLabel).join(", ");
  const ghlExpiredText = ghlExpiredPlatforms.length
    ? ` · ${ghlExpiredPlatforms.map(formatPlatformLabel).join(", ")} expired`
    : "";
  const ghlLocName = integrations?.ghl?.locationName || "Location";
  const toggleFleetAiQueue = async () => {
    if (typeof fetch !== "function") return;
    const route = integrations?.fleetAi?.paused ? "/api/fleet-ai/resume" : "/api/fleet-ai/pause";
    try {
      await fetch(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    } finally {
      if (onRefresh) onRefresh(true);
    }
  };

  const [pairing, setPairing] = useState(null);
  const [pairingError, setPairingError] = useState("");
  const [pairedDevices, setPairedDevices] = useState([]);
  const loadPairedDevices = async () => {
    if (typeof fetch !== "function") return;
    try {
      const res = await fetch("/api/fleet-ai/devices");
      const data = await res.json().catch(() => ({}));
      if (res.ok) setPairedDevices(Array.isArray(data.devices) ? data.devices : []);
    } catch {}
  };
  useEffect(() => { loadPairedDevices(); }, []);
  const createPairingCode = async () => {
    setPairingError("");
    try {
      const res = await fetch("/api/fleet-ai/pairing-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "Larry Windows qwen2.5:14b loopback Ollama", ttlMs: 15 * 60 * 1000 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `pairing failed with HTTP ${res.status}`);
      setPairing(data);
    } catch (error) {
      setPairingError(error.message || "pairing failed");
    }
  };
  const revokePairedDevice = async (deviceId) => {
    try {
      await fetch("/api/fleet-ai/devices/revoke", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId }) });
    } finally {
      loadPairedDevices();
    }
  };

  const items = [
    {
      key: "text",
      title: "Text Generation",
      target: "generator",
      status: integrations?.text?.status || "offline",
      detail: integrations?.text?.connected
        ? `${integrations.text.provider === "fleet-self-hosted" ? "Verified self-hosted Fleet" : "Fleet Mesh"} · ${integrations.text.routePolicy || "fleet route"}${integrations.text.model ? ` · ${integrations.text.model}` : ""}`
        : integrations?.text?.details || "Checking self-hosted Fleet AI…",
    },
    {
      key: "fleet-ai-queue",
      title: "AI Worker Queue",
      target: "generator",
      status: integrations?.fleetAi?.paused
        ? "degraded"
        : (integrations?.fleetAi?.workers || []).length
        ? "connected"
        : integrations?.text?.connected
        ? "connected"
        : "offline",
      detail: integrations?.fleetAi?.paused
        ? `Paused · ${integrations.fleetAi.counts?.queued || 0} queued · manual resume required`
        : (integrations?.fleetAi?.workers || []).length
        ? `${integrations.fleetAi.workers.length} private worker${integrations.fleetAi.workers.length === 1 ? "" : "s"} · ${integrations.fleetAi.counts?.queued || 0} queued · ${integrations.fleetAi.counts?.leased || 0} leased`
        : integrations?.text?.connected
        ? `Verified server route · ${integrations.fleetAi?.counts?.succeeded || 0} completed jobs`
        : "Unavailable — jobs queue safely; deterministic fallback remains offline",
    },
    {
      key: "image",
      title: "Image Generation",
      target: "image-studio",
      status: integrations?.image?.status || "offline",
      detail: integrations?.image?.connected
        ? `Z-Image Fleet · ${integrations.image.healthyCount}/${integrations.image.totalCount} GPU lanes${integrations.image.enhancement?.connected ? " · Enhance ready" : ""}`
        : integrations?.image?.details || integrations?.image?.reason || integrations?.image?.healthy || "Checking z-image workers…",
    },
    {
      key: "search",
      title: "Fleet Search",
      target: "brand-analysis",
      status: integrations?.search?.status || "offline",
      detail: integrations?.search?.connected
        ? `Search Hub · ${integrations.search.nodesCount || 0} SearXNG nodes`
        : integrations?.search?.details || integrations?.search?.reason || "Checking Search Hub…",
    },
    {
      key: "ghl",
      title: "GoHighLevel",
      target: "generator",
      status: integrations?.ghl?.status || "offline",
      detail:
        integrations?.ghl?.status === "connected"
          ? `GHL Connected — ${ghlLocName} · ${ghlPlatformText ? `${ghlPlatformText} (${ghlAccounts.length}/${allGhlAccounts.length} active)` : `${ghlAccounts.length} accounts`}${ghlExpiredText}`
          : integrations?.ghl?.status === "scope_limited"
          ? `${ghlLocName || "Agency API"} · Social scope needed (CSV active)`
          : integrations?.ghl?.details || integrations?.ghl?.reason || "Checking GoHighLevel…",
    },
  ];

  return (
    <section
      aria-label="Fleet Integrations Status"
      data-testid="integrations-status-panel"
      style={{
        background: COLORS.card,
        border: `1px solid ${COLORS.border}`,
        borderRadius: 12,
        padding: 16,
        marginBottom: 18,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 11, color: COLORS.teal, textTransform: "uppercase", letterSpacing: 1.4, fontWeight: 700 }}>
            Fleet API &amp; Integrations
          </div>
          <div style={{ fontSize: 12.5, color: COLORS.muted, marginTop: 2 }}>
            Private pilot status: paid AI and provider writes are blocked; self-hosted Fleet/local routes and deterministic fallbacks are shown truthfully.
          </div>
        </div>
        {integrations?.fleetAi ? (
          <button
            type="button"
            data-testid="fleet-ai-queue-toggle"
            onClick={toggleFleetAiQueue}
            style={{
              background: integrations.fleetAi.paused ? "rgba(255,181,71,0.12)" : "transparent",
              color: COLORS.white,
              border: `1px solid ${COLORS.border}`,
              borderRadius: 8,
              padding: "6px 12px",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {integrations.fleetAi.paused ? "Resume AI Queue" : "Pause AI Queue"}
          </button>
        ) : null}
        <button
          type="button"
          data-testid="fleet-pairing-create"
          onClick={createPairingCode}
          style={{
            background: "transparent",
            color: COLORS.teal,
            border: `1px solid ${COLORS.teal}`,
            borderRadius: 8,
            padding: "6px 12px",
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          Pair Windows 14B
        </button>
        <button
          type="button"
          onClick={() => onRefresh && onRefresh(true)}
          disabled={loading}
          style={{
            background: "transparent",
            color: COLORS.white,
            border: `1px solid ${COLORS.border}`,
            borderRadius: 8,
            padding: "6px 12px",
            fontSize: 12,
            cursor: loading ? "wait" : "pointer",
          }}
        >
          {loading ? "Checking…" : "Refresh Status"}
        </button>
      </div>
      {pairing || pairingError || pairedDevices.length ? (
        <div data-testid="fleet-pairing-panel" style={{ border: `1px solid ${COLORS.border}`, borderRadius: 10, padding: 10, marginBottom: 12, background: "rgba(0,212,176,0.04)", fontSize: 12, color: COLORS.muted }}>
          {pairingError ? <div style={{ color: COLORS.danger, marginBottom: 6 }}>Pairing error: {pairingError}</div> : null}
          {pairing ? (
            <div>
              <div style={{ color: COLORS.white, fontWeight: 700, marginBottom: 4 }}>One-time model-only pairing code — expires {pairing.pairing?.expiresAt || "soon"}</div>
              <textarea readOnly rows={2} value={pairing.code} onFocus={(event) => event.target.select()} style={{ width: "100%", boxSizing: "border-box", background: COLORS.cardAlt, color: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: 8, fontFamily: "monospace" }} />
              <div style={{ marginTop: 6 }}>
                Windows path after the reviewed commit: <code>scripts\windows-qwen14b-worker.ps1</code>. Run it in PowerShell on Larry's approved PC, paste this code once when prompted, and keep Ollama on <code>127.0.0.1:11434</code>. Do not send the code or device token in chat. The script never downloads models and registers only text/assessment model capabilities, never retrieval.
              </div>
            </div>
          ) : null}
          {pairedDevices.length ? (
            <div style={{ marginTop: pairing ? 8 : 0 }}>
              {pairedDevices.filter((device) => !device.revokedAt).map((device) => (
                <div key={device.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 4 }}>
                  <span style={{ color: COLORS.white }}>{device.workerId}</span>
                  <span>scope {device.scope} · expires {device.expiresAt || "unknown"} · last used {device.lastUsedAt || "never"}</span>
                  <button type="button" onClick={() => revokePairedDevice(device.id)} style={{ background: "transparent", color: COLORS.danger, border: `1px solid ${COLORS.danger}`, borderRadius: 6, padding: "2px 8px", fontSize: 11, cursor: "pointer" }}>Revoke</button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="mp-integrations-grid">
        {items.map((item) => {
          const tone = statusTone(item.status);
          return (
            <button
              key={item.key}
              type="button"
              data-testid={`integration-pill-${item.key}`}
              onClick={() => onNavigate && onNavigate(item.target)}
              style={{
                textAlign: "left",
                background: COLORS.cardAlt,
                border: `1px solid ${tone.border}`,
                borderRadius: 10,
                padding: "10px 12px",
                cursor: "pointer",
                color: COLORS.white,
                display: "flex",
                flexDirection: "column",
                gap: 4,
                minWidth: 0,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, width: "100%" }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: COLORS.white }}>{item.title}</span>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: tone.color,
                    background: tone.bg,
                    border: `1px solid ${tone.border}`,
                    borderRadius: 999,
                    padding: "2px 8px",
                    whiteSpace: "nowrap",
                  }}
                >
                  ● {tone.label}
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: COLORS.muted, lineHeight: 1.4, wordBreak: "break-word" }}>
                {item.detail}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function FleetSearchPanel({ client, searchStatus, onInsertEvidence }) {
  const [query, setQuery] = useState(client?.businessName ? `${client.businessName} ${client.industry || ""}`.trim() : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [meta, setMeta] = useState(null);
  const [results, setResults] = useState([]);

  useEffect(() => {
    if (!query && client?.businessName) {
      setQuery(`${client.businessName} ${client.industry || ""}`.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client?.id]);

  const runSearch = async (e) => {
    if (e) e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=8`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Search returned HTTP ${res.status}`);
      setResults(Array.isArray(data.results) ? data.results : []);
      setMeta({
        count: data.count || 0,
        engineUsed: data.engineUsed || "searxng",
        warning: data.warning || "",
      });
    } catch (err) {
      setError(err.message || "Search failed.");
      setResults([]);
    } finally {
      setBusy(false);
    }
  };

  const formatCitation = (r) =>
    `[${r.title}](${r.url}) (${r.source})\n${r.snippet || "No snippet."}`;

  const tone = statusTone(searchStatus?.status || (meta ? "connected" : "offline"));

  return (
    <div
      data-testid="fleet-search-panel"
      style={{
        background: COLORS.cardAlt,
        border: `1px solid ${COLORS.border}`,
        borderRadius: 10,
        padding: 14,
        marginBottom: 14,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <div>
          <strong style={{ fontSize: 13.5, color: COLORS.white }}>Live Fleet Web Search</strong>
          <div style={{ fontSize: 12, color: COLORS.muted }}>
            Search the live web for brand, competitor, or market evidence and add results directly into your analysis.
          </div>
        </div>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: tone.color,
            background: tone.bg,
            border: `1px solid ${tone.border}`,
            borderRadius: 999,
            padding: "2px 9px",
          }}
        >
          ● {searchStatus?.connected ? `Search ${tone.label}` : tone.label}
        </span>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          aria-label="Live web search query"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              runSearch();
            }
          }}
          placeholder="Search a company, competitor, or industry topic (e.g. marketing automation trends)"
          style={{
            flex: "1 1 240px",
            minWidth: 0,
            padding: "9px 12px",
            borderRadius: 8,
            border: `1px solid ${COLORS.border}`,
            background: COLORS.bg,
            color: COLORS.white,
            fontSize: 13.5,
          }}
        />
        <button
          type="button"
          onClick={runSearch}
          disabled={busy || !query.trim()}
          style={{
            background: COLORS.teal,
            color: "#04141A",
            border: "none",
            borderRadius: 8,
            padding: "9px 14px",
            fontWeight: 700,
            fontSize: 13,
            cursor: busy ? "wait" : "pointer",
            opacity: busy || !query.trim() ? 0.65 : 1,
          }}
        >
          {busy ? "Searching…" : "Search Web"}
        </button>
      </div>

      {error && (
        <div role="alert" style={{ color: COLORS.danger, fontSize: 12.5, marginTop: 8 }}>
          {error}
        </div>
      )}

      {meta && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 10, fontSize: 12, color: COLORS.muted }}>
          <span>
            Found <strong style={{ color: COLORS.white }}>{meta.count}</strong> live result{meta.count === 1 ? "" : "s"} via {meta.engineUsed}
            {meta.warning ? ` — ${meta.warning}` : ""}
          </span>
          {results.length > 0 && onInsertEvidence && (
            <button
              type="button"
              onClick={() => onInsertEvidence(results.slice(0, 3).map(formatCitation).join("\n\n"))}
              style={{
                background: "transparent",
                color: COLORS.teal,
                border: `1px solid rgba(0,212,176,0.4)`,
                borderRadius: 6,
                padding: "4px 10px",
                fontSize: 11.5,
                cursor: "pointer",
              }}
            >
              + Add Top 3 to Evidence
            </button>
          )}
        </div>
      )}

      {results.length > 0 && (
        <div style={{ marginTop: 10, display: "grid", gap: 8, maxHeight: 290, overflowY: "auto" }}>
          {results.map((r, idx) => (
            <div
              key={`${r.url}-${idx}`}
              style={{
                background: COLORS.bg,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 8,
                padding: "10px 12px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: COLORS.teal, fontSize: 13, fontWeight: 600, textDecoration: "none", wordBreak: "break-word" }}
                  >
                    {r.title}
                  </a>
                  <div style={{ fontSize: 11, color: COLORS.muted, marginTop: 2 }}>{r.source}</div>
                </div>
                {onInsertEvidence && (
                  <button
                    type="button"
                    onClick={() => onInsertEvidence(formatCitation(r))}
                    style={{
                      background: "transparent",
                      color: COLORS.white,
                      border: `1px solid ${COLORS.border}`,
                      borderRadius: 6,
                      padding: "4px 8px",
                      fontSize: 11,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    + Use
                  </button>
                )}
              </div>
              {r.snippet && (
                <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 5, lineHeight: 1.45 }}>
                  {r.snippet}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const MAX_CLIENT_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_UPLOAD_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

function formatBytesShort(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function operationBadge(img) {
  if (img?.operation === "upscale") {
    return { label: "Enhanced / Upscaled", color: COLORS.good, bg: "rgba(59,224,166,0.12)", border: "rgba(59,224,166,0.35)" };
  }
  if (img?.operation === "img2img") {
    return { label: "AI Refresh", color: COLORS.teal, bg: "rgba(0,212,176,0.12)", border: "rgba(0,212,176,0.35)" };
  }
  return { label: "Generated", color: COLORS.muted, bg: "rgba(123,138,168,0.12)", border: "rgba(123,138,168,0.3)" };
}

export function ImageGenerationStudio({
  client,
  imageStatus,
  images,
  onImageCreated,
  onDeleteImage,
  prefill,
  onClearPrefill,
  imageStudioUrl,
  onNavigate,
}) {
  const [subject, setSubject] = useState(prefill?.prompt || "");
  const [templateId, setTemplateId] = useState("auto");
  const [aspect, setAspect] = useState("1:1");
  const [style, setStyle] = useState(prefill?.style || client?.brandVoice || "");
  const [templates, setTemplates] = useState([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [latest, setLatest] = useState(null);
  const pollRef = useRef(null);

  // Upload & Enhance state
  const [uploadFile, setUploadFile] = useState(null); // { dataUrl, name, mimeType, sizeBytes, width, height }
  const [enhancePrompt, setEnhancePrompt] = useState("");
  const [enhanceStrength, setEnhanceStrength] = useState("balanced");
  const [enhanceBusy, setEnhanceBusy] = useState(false);
  const [enhanceOpRunning, setEnhanceOpRunning] = useState("");
  const [enhanceProgress, setEnhanceProgress] = useState("");
  const [enhanceError, setEnhanceError] = useState("");
  const [enhanceResult, setEnhanceResult] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const enhancePollRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (prefill?.prompt) {
      setSubject(prefill.prompt);
      if (prefill.style) setStyle(prefill.style);
      if (onClearPrefill) onClearPrefill();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.prompt]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/image/templates")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && Array.isArray(d.templates)) setTemplates(d.templates);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (pollRef.current) clearTimeout(pollRef.current);
      if (enhancePollRef.current) clearTimeout(enhancePollRef.current);
    };
  }, []);

  const handleSelectedFile = (file) => {
    setEnhanceError("");
    if (!file) return;
    const mime = String(file.type || "").toLowerCase();
    const extMatch = /\.(png|jpe?g|webp)$/i.test(file.name || "");
    if (!ALLOWED_UPLOAD_MIMES.has(mime) && !extMatch) {
      setEnhanceError("Please choose a PNG, JPEG, or WebP image file.");
      return;
    }
    if (file.size > MAX_CLIENT_UPLOAD_BYTES) {
      setEnhanceError("Image file is too large. Maximum supported upload size is 10 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl) {
        setEnhanceError("Could not read the selected image file.");
        return;
      }
      const next = {
        dataUrl,
        name: file.name || "uploaded-image.png",
        mimeType: mime || "image/png",
        sizeBytes: file.size || 0,
        width: null,
        height: null,
      };
      setUploadFile(next);
      setEnhanceResult(null);
      if (typeof Image !== "undefined") {
        const probe = new Image();
        probe.onload = () => {
          setUploadFile((prev) =>
            prev && prev.dataUrl === dataUrl
              ? { ...prev, width: probe.naturalWidth || null, height: probe.naturalHeight || null }
              : prev
          );
        };
        probe.src = dataUrl;
      }
    };
    reader.onerror = () => {
      setEnhanceError("Failed to read the selected image file.");
    };
    reader.readAsDataURL(file);
  };

  const clearUpload = () => {
    if (enhancePollRef.current) clearTimeout(enhancePollRef.current);
    setUploadFile(null);
    setEnhanceResult(null);
    setEnhanceError("");
    setEnhanceProgress("");
    setEnhanceBusy(false);
    setEnhanceOpRunning("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const pollEnhanceJob = async (jobId, op) => {
    try {
      const res = await fetch(`/api/image/jobs/${encodeURIComponent(jobId)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Enhancement job poll HTTP ${res.status}`);
      if (data.status === "completed" && data.image) {
        setEnhanceResult(data.image);
        setEnhanceProgress("");
        setEnhanceBusy(false);
        setEnhanceOpRunning("");
        if (onImageCreated) onImageCreated(data.image);
        return;
      }
      if (data.status === "failed") {
        setEnhanceError(data.error || "Image enhancement failed on all attempted fleet GPU lanes.");
        setEnhanceProgress("");
        setEnhanceBusy(false);
        setEnhanceOpRunning("");
        return;
      }
      const secs = Math.round((data.elapsedMs || 0) / 1000);
      const fallbackMsg = op === "upscale" ? "Upscaling on owned RealESRGAN GPU lane…" : "Refreshing on owned Z-Image GPU lane…";
      setEnhanceProgress(`${data.message || fallbackMsg} (${secs}s elapsed)`);
      enhancePollRef.current = setTimeout(() => pollEnhanceJob(jobId, op), 2500);
    } catch (err) {
      setEnhanceError(err.message || "Lost connection while polling enhancement job.");
      setEnhanceProgress("");
      setEnhanceBusy(false);
      setEnhanceOpRunning("");
    }
  };

  const runEnhance = async (operation) => {
    if (!uploadFile || enhanceBusy) return;
    if (enhancePollRef.current) clearTimeout(enhancePollRef.current);
    setEnhanceBusy(true);
    setEnhanceOpRunning(operation);
    setEnhanceError("");
    setEnhanceProgress(
      operation === "upscale"
        ? "Uploading image and starting 4× RealESRGAN upscale on owned GPU lane (typically 5–60s; up to 3 min on cold load)…"
        : "Uploading image and starting AI Refresh on owned Z-Image GPU lane (typically 15–90s; up to 3 min on cold load)…"
    );
    try {
      const res = await fetch("/api/image/enhance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation,
          imageDataUrl: uploadFile.dataUrl,
          mimeType: uploadFile.mimeType,
          filename: uploadFile.name,
          prompt: enhancePrompt.trim(),
          strength: enhanceStrength,
          style: style.trim() || client?.brandVoice || "",
          clientId: client?.id || "",
          clientName: client?.businessName || "",
          industry: client?.industry || "",
          brandColors: client?.colors || client?.brandColors || "",
          waitMs: 12000,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Enhancement returned HTTP ${res.status}`);
      if (data.status === "completed" && data.image) {
        setEnhanceResult(data.image);
        setEnhanceProgress("");
        setEnhanceBusy(false);
        setEnhanceOpRunning("");
        if (onImageCreated) onImageCreated(data.image);
      } else if (data.jobId) {
        setEnhanceProgress(
          data.message || `Queued on ${data.lane || "owned GPU fleet"} — cold GPU loads can take 30–180 seconds…`
        );
        enhancePollRef.current = setTimeout(() => pollEnhanceJob(data.jobId, operation), 2500);
      } else {
        throw new Error("Unexpected response from image enhancement service.");
      }
    } catch (err) {
      setEnhanceError(err.message || "Image enhancement failed.");
      setEnhanceProgress("");
      setEnhanceBusy(false);
      setEnhanceOpRunning("");
    }
  };

  const pollJob = async (jobId) => {
    try {
      const res = await fetch(`/api/image/jobs/${encodeURIComponent(jobId)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Job poll HTTP ${res.status}`);
      if (data.status === "completed" && data.image) {
        setLatest(data.image);
        setProgress("");
        setBusy(false);
        if (onImageCreated) onImageCreated(data.image);
        return;
      }
      if (data.status === "failed") {
        setError(data.error || "Image generation failed on all attempted workers.");
        setProgress("");
        setBusy(false);
        return;
      }
      const secs = Math.round((data.elapsedMs || 0) / 1000);
      setProgress(`${data.message || "Rendering on z-image fleet…"} (${secs}s elapsed)`);
      pollRef.current = setTimeout(() => pollJob(jobId), 2500);
    } catch (err) {
      setError(err.message || "Lost connection while polling image job.");
      setProgress("");
      setBusy(false);
    }
  };

  const generate = async (e) => {
    e.preventDefault();
    if (!subject.trim()) return;
    if (pollRef.current) clearTimeout(pollRef.current);
    setBusy(true);
    setError("");
    setProgress("Selecting healthy owned z-image GPU worker and merging fleet prompt template…");
    try {
      const res = await fetch("/api/image/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: subject.trim(),
          templateId,
          aspect,
          style: style.trim() || client?.brandVoice || "",
          clientId: client?.id || "",
          clientName: client?.businessName || "",
          industry: client?.industry || "",
          brandColors: client?.colors || client?.brandColors || "",
          waitMs: 12000,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Image generation returned HTTP ${res.status}`);
      if (data.status === "completed" && data.image) {
        setLatest(data.image);
        setProgress("");
        setBusy(false);
        if (onImageCreated) onImageCreated(data.image);
      } else if (data.jobId) {
        setProgress(data.message || `Queued on ${data.lane || "z-image fleet"} — cold GPU loads can take 1–3 minutes…`);
        pollRef.current = setTimeout(() => pollJob(data.jobId), 2500);
      } else {
        throw new Error("Unexpected response from image service.");
      }
    } catch (err) {
      setError(err.message || "Image generation failed.");
      setProgress("");
      setBusy(false);
    }
  };

  const tone = statusTone(imageStatus?.status || "offline");
  const enhInfo = imageStatus?.enhancement || null;
  const enhTone = statusTone(enhInfo?.status || (imageStatus?.connected ? "connected" : "offline"));
  const upscaleAvailable = enhInfo ? Boolean(enhInfo.upscaleAvailable) : Boolean(imageStatus?.connected);
  const img2imgAvailable = enhInfo ? Boolean(enhInfo.img2imgAvailable) : Boolean(imageStatus?.connected);
  const list = Array.isArray(images) ? images : [];

  return (
    <div data-testid="image-generation-studio">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: COLORS.white }}>Image Generation</h1>
          <p style={{ margin: "4px 0 0", fontSize: 13.5, color: COLORS.muted }}>
            Upload &amp; enhance your own images or render new marketing visuals on owned/free fleet GPU workers.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: tone.color,
              background: tone.bg,
              border: `1px solid ${tone.border}`,
              borderRadius: 999,
              padding: "5px 12px",
            }}
          >
            ● {imageStatus?.connected ? `${imageStatus.healthyCount}/${imageStatus.totalCount} Z-Image GPUs Online` : "Z-Image Fleet Offline"}
          </span>
          <span
            data-testid="enhance-status-pill"
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: enhTone.color,
              background: enhTone.bg,
              border: `1px solid ${enhTone.border}`,
              borderRadius: 999,
              padding: "5px 12px",
            }}
          >
            ● {enhInfo
              ? enhInfo.connected
                ? `Enhance Ready (${[enhInfo.upscaleAvailable && "Upscale", enhInfo.img2imgAvailable && "AI Refresh"].filter(Boolean).join(" + ") || "Online"})`
                : "Enhance Offline"
              : imageStatus?.connected
              ? "Enhance Ready"
              : "Enhance Offline"}
          </span>
          {imageStudioUrl && (
            <a
              href={imageStudioUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                background: "transparent",
                color: COLORS.teal,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 8,
                padding: "7px 12px",
                fontSize: 12.5,
                textDecoration: "none",
              }}
            >
              External Image Studio ↗
            </a>
          )}
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate("results")}
              style={{
                background: "transparent",
                color: COLORS.white,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 8,
                padding: "7px 12px",
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              View Results &amp; Logs
            </button>
          )}
        </div>
      </div>

      <section
        aria-label="Upload and Enhance Image"
        data-testid="image-enhance-panel"
        style={{
          background: COLORS.card,
          border: `1px solid ${COLORS.border}`,
          borderRadius: 12,
          padding: 20,
          marginBottom: 18,
          maxWidth: "100%",
          boxSizing: "border-box",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: COLORS.white }}>Upload &amp; Enhance</h2>
            <p style={{ margin: "3px 0 0", fontSize: 12.5, color: COLORS.muted }}>
              Upload a PNG, JPEG, or WebP photo (up to 10 MB) to sharpen &amp; upscale 4× or create an AI-refreshed variation using free owned GPUs.
            </p>
          </div>
          {uploadFile && (
            <button
              type="button"
              onClick={clearUpload}
              disabled={enhanceBusy}
              style={{
                background: "transparent",
                color: COLORS.muted,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 8,
                padding: "6px 11px",
                fontSize: 12,
                cursor: enhanceBusy ? "default" : "pointer",
              }}
            >
              Clear Image
            </button>
          )}
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const dropped = e.dataTransfer?.files?.[0];
            if (dropped) handleSelectedFile(dropped);
          }}
          style={{
            border: `1.5px dashed ${dragActive ? COLORS.teal : COLORS.border}`,
            background: dragActive ? "rgba(0,212,176,0.06)" : COLORS.bg,
            borderRadius: 10,
            padding: 16,
            marginBottom: 14,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
            <div style={{ fontSize: 13, color: COLORS.white, minWidth: 0 }}>
              <strong>{uploadFile ? "Selected source image:" : "Choose or drop an image to enhance"}</strong>
              <div style={{ fontSize: 12, color: COLORS.muted, marginTop: 2, overflowWrap: "anywhere" }}>
                {uploadFile
                  ? `${uploadFile.name}${uploadFile.width && uploadFile.height ? ` · ${uploadFile.width}×${uploadFile.height}` : ""} · ${formatBytesShort(uploadFile.sizeBytes)}`
                  : "Supports PNG, JPEG, and WebP up to 10 MB"}
              </div>
            </div>
            <label
              htmlFor="mp-enhance-file"
              style={{
                display: "inline-flex",
                alignItems: "center",
                background: COLORS.cardAlt,
                color: COLORS.white,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 8,
                padding: "8px 14px",
                fontSize: 12.5,
                fontWeight: 600,
                cursor: enhanceBusy ? "default" : "pointer",
                opacity: enhanceBusy ? 0.6 : 1,
              }}
            >
              {uploadFile ? "Choose Another Image" : "Upload Image"}
            </label>
            <input
              ref={fileInputRef}
              id="mp-enhance-file"
              data-testid="enhance-file-input"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={enhanceBusy}
              onChange={(e) => handleSelectedFile(e.target.files?.[0] || null)}
              style={{ display: "none" }}
            />
          </div>

          {uploadFile && (
            <div
              data-testid="enhance-source-preview"
              style={{
                display: "flex",
                gap: 14,
                alignItems: "center",
                flexWrap: "wrap",
                paddingTop: 8,
                borderTop: `1px solid ${COLORS.border}`,
              }}
            >
              <img
                src={uploadFile.dataUrl}
                alt={`Source preview: ${uploadFile.name}`}
                style={{
                  width: 128,
                  height: 128,
                  maxWidth: "100%",
                  objectFit: "contain",
                  borderRadius: 8,
                  border: `1px solid ${COLORS.border}`,
                  background: COLORS.card,
                }}
              />
              <div style={{ flex: "1 1 220px", minWidth: 0, fontSize: 12.5, color: COLORS.muted, lineHeight: 1.5 }}>
                <div style={{ color: COLORS.white, fontWeight: 600, overflowWrap: "anywhere" }}>{uploadFile.name}</div>
                <div>
                  {uploadFile.width && uploadFile.height ? `${uploadFile.width}×${uploadFile.height} px · ` : ""}
                  {formatBytesShort(uploadFile.sizeBytes)} · {uploadFile.mimeType}
                </div>
                <div style={{ marginTop: 4 }}>
                  Pick <strong style={{ color: COLORS.white }}>Enhance / Upscale</strong> for crisp 4× resolution, or{" "}
                  <strong style={{ color: COLORS.white }}>AI Refresh / Variation</strong> to polish lighting and detail while keeping the layout.
                </div>
              </div>
            </div>
          )}
        </div>

        {uploadFile && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginBottom: 14 }}>
            <div>
              <label htmlFor="mp-enhance-prompt" style={{ display: "block", fontSize: 11.5, color: COLORS.muted, textTransform: "uppercase", letterSpacing: 1, fontWeight: 600, marginBottom: 6 }}>
                Optional AI Refresh Notes
              </label>
              <input
                id="mp-enhance-prompt"
                data-testid="enhance-refresh-prompt"
                value={enhancePrompt}
                disabled={enhanceBusy}
                onChange={(e) => setEnhancePrompt(e.target.value)}
                placeholder="e.g. brighter studio lighting, cleaner background, crisp editorial polish"
                style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.bg, color: COLORS.white, fontSize: 13.5, boxSizing: "border-box" }}
              />
            </div>
            <div>
              <label htmlFor="mp-enhance-strength" style={{ display: "block", fontSize: 11.5, color: COLORS.muted, textTransform: "uppercase", letterSpacing: 1, fontWeight: 600, marginBottom: 6 }}>
                AI Refresh Strength
              </label>
              <select
                id="mp-enhance-strength"
                data-testid="enhance-strength-select"
                value={enhanceStrength}
                disabled={enhanceBusy}
                onChange={(e) => setEnhanceStrength(e.target.value)}
                style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.bg, color: COLORS.white, fontSize: 13.5 }}
              >
                <option value="subtle">Subtle — closest to original</option>
                <option value="balanced">Balanced — natural polish (recommended)</option>
                <option value="creative">Creative — stronger refresh</option>
              </select>
            </div>
          </div>
        )}

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            data-testid="enhance-upscale-btn"
            disabled={!uploadFile || enhanceBusy || !upscaleAvailable}
            onClick={() => runEnhance("upscale")}
            style={{
              background: COLORS.teal,
              color: "#04141A",
              border: "none",
              borderRadius: 8,
              padding: "10px 16px",
              fontWeight: 700,
              fontSize: 13.5,
              cursor: enhanceBusy ? "wait" : "pointer",
              opacity: !uploadFile || enhanceBusy || !upscaleAvailable ? 0.55 : 1,
            }}
          >
            {enhanceBusy && enhanceOpRunning === "upscale" ? "Upscaling on GPU…" : "Enhance / Upscale (4×)"}
          </button>
          <button
            type="button"
            data-testid="enhance-refresh-btn"
            disabled={!uploadFile || enhanceBusy || !img2imgAvailable}
            onClick={() => runEnhance("img2img")}
            style={{
              background: COLORS.cardAlt,
              color: COLORS.white,
              border: `1px solid ${COLORS.teal}`,
              borderRadius: 8,
              padding: "10px 16px",
              fontWeight: 700,
              fontSize: 13.5,
              cursor: enhanceBusy ? "wait" : "pointer",
              opacity: !uploadFile || enhanceBusy || !img2imgAvailable ? 0.55 : 1,
            }}
          >
            {enhanceBusy && enhanceOpRunning === "img2img" ? "Refreshing on GPU…" : "AI Refresh / Variation"}
          </button>
          <span style={{ fontSize: 12, color: COLORS.muted }}>
            Free owned fleet GPUs · Processing takes 5–180s depending on GPU warmth
          </span>
        </div>

        {enhanceProgress && (
          <div
            role="status"
            data-testid="enhance-progress"
            style={{
              marginTop: 12,
              padding: "10px 12px",
              borderRadius: 8,
              background: "rgba(0,212,176,0.08)",
              border: "1px solid rgba(0,212,176,0.3)",
              fontSize: 13,
              color: COLORS.teal,
            }}
          >
            ⏳ {enhanceProgress}
          </div>
        )}
        {enhanceError && (
          <div role="alert" data-testid="enhance-error" style={{ marginTop: 12, color: COLORS.danger, fontSize: 13 }}>
            {enhanceError}
          </div>
        )}

        {enhanceResult && (
          <div
            data-testid="enhance-result"
            style={{
              marginTop: 16,
              padding: 16,
              borderRadius: 10,
              background: COLORS.cardAlt,
              border: `1px solid rgba(0,212,176,0.4)`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ color: COLORS.white, fontSize: 15 }}>
                  {enhanceResult.operationLabel || "Enhanced Output"}
                </strong>
                <div style={{ fontSize: 12, color: COLORS.teal, marginTop: 2 }}>
                  Lane: {enhanceResult.lane} · {enhanceResult.sourceWidth && enhanceResult.sourceHeight ? `${enhanceResult.sourceWidth}×${enhanceResult.sourceHeight} → ` : ""}
                  {enhanceResult.width}×{enhanceResult.height} · {(enhanceResult.latencyMs / 1000).toFixed(1)}s
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <a
                  href={enhanceResult.imageUrl}
                  download={`${enhanceResult.id}.png`}
                  data-testid="enhance-download-link"
                  style={{
                    background: COLORS.teal,
                    color: "#04141A",
                    border: "none",
                    borderRadius: 8,
                    padding: "6px 12px",
                    fontSize: 12,
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  Download PNG
                </a>
                {onDeleteImage && (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteImage(enhanceResult.id);
                      setEnhanceResult(null);
                    }}
                    style={{
                      background: "transparent",
                      color: COLORS.muted,
                      border: `1px solid ${COLORS.border}`,
                      borderRadius: 8,
                      padding: "6px 12px",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>

            <div className="mp-compare-grid">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11.5, color: COLORS.muted, marginBottom: 6, fontWeight: 600 }}>
                  Original Source ({enhanceResult.sourceWidth || uploadFile?.width || "?"}×{enhanceResult.sourceHeight || uploadFile?.height || "?"})
                </div>
                <img
                  src={enhanceResult.sourceImageUrl || uploadFile?.dataUrl}
                  alt="Uploaded source"
                  style={{ width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 8, border: `1px solid ${COLORS.border}`, display: "block", background: COLORS.bg }}
                />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11.5, color: COLORS.teal, marginBottom: 6, fontWeight: 600 }}>
                  Enhanced Output ({enhanceResult.width}×{enhanceResult.height})
                </div>
                <img
                  src={enhanceResult.imageUrl}
                  alt={enhanceResult.subject || "Enhanced output"}
                  style={{ width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 8, border: `1px solid rgba(0,212,176,0.45)`, display: "block", background: COLORS.bg }}
                />
              </div>
            </div>

            <div style={{ fontSize: 11.5, color: COLORS.muted, marginTop: 10, lineHeight: 1.5, overflowWrap: "anywhere" }}>
              <strong style={{ color: COLORS.white }}>Model:</strong> {enhanceResult.model || enhanceResult.templateName} ·{" "}
              <strong style={{ color: COLORS.white }}>SHA-256:</strong> <code>{String(enhanceResult.sha256 || "").slice(0, 16)}…</code> · {formatBytesShort(enhanceResult.sizeBytes)}
              {enhanceResult.denoise ? ` · Denoise: ${enhanceResult.denoise} (${enhanceResult.strength || "balanced"})` : ""}
            </div>
          </div>
        )}
      </section>

      <form
        onSubmit={generate}
        style={{
          background: COLORS.card,
          border: `1px solid ${COLORS.border}`,
          borderRadius: 12,
          padding: 20,
          marginBottom: 18,
        }}
      >
        <h2 style={{ margin: "0 0 10px", fontSize: 17, fontWeight: 700, color: COLORS.white }}>Generate New Image from Prompt</h2>
        <div style={{ fontSize: 12.5, color: COLORS.muted, marginBottom: 12 }}>
          <strong style={{ color: COLORS.white }}>Active brand context:</strong>{" "}
          {client?.businessName
            ? `${client.businessName}${client.industry ? ` (${client.industry})` : ""}`
            : "None selected (universal marketing template will be used)"}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <label htmlFor="mp-img-subject" style={{ display: "block", fontSize: 11.5, color: COLORS.muted, textTransform: "uppercase", letterSpacing: 1, fontWeight: 600 }}>
            Visual Subject / Prompt
          </label>
          <DictateMic onText={(t) => setSubject((prev) => (prev ? `${prev.replace(/\s+$/, "")} ${t}` : t))} />
        </div>
        <textarea
          id="mp-img-subject"
          required
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="e.g. Artisanal espresso pour on a dark walnut counter with warm morning window light for a neighborhood cafe launch"
          style={{
            width: "100%",
            minHeight: 88,
            padding: "10px 12px",
            borderRadius: 8,
            border: `1px solid ${COLORS.border}`,
            background: COLORS.bg,
            color: COLORS.white,
            fontSize: 14,
            fontFamily: "inherit",
            marginBottom: 14,
            boxSizing: "border-box",
          }}
        />

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 14 }}>
          <div>
            <label htmlFor="mp-img-template" style={{ display: "block", fontSize: 11.5, color: COLORS.muted, textTransform: "uppercase", letterSpacing: 1, fontWeight: 600, marginBottom: 6 }}>
              Fleet Prompt Template
            </label>
            <select
              id="mp-img-template"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.bg, color: COLORS.white, fontSize: 13.5 }}
            >
              <option value="auto">Auto (Best Fleet Marketing Template)</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.aspect})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="mp-img-aspect" style={{ display: "block", fontSize: 11.5, color: COLORS.muted, textTransform: "uppercase", letterSpacing: 1, fontWeight: 600, marginBottom: 6 }}>
              Aspect Ratio
            </label>
            <select
              id="mp-img-aspect"
              value={aspect}
              onChange={(e) => setAspect(e.target.value)}
              style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.bg, color: COLORS.white, fontSize: 13.5 }}
            >
              <option value="1:1">1:1 Square (768×768)</option>
              <option value="16:9">16:9 Landscape Hero (1024×576)</option>
              <option value="4:5">4:5 Social Feed (768×960)</option>
              <option value="9:16">9:16 Vertical Story (576×1024)</option>
              <option value="4:3">4:3 Editorial Card (896×672)</option>
            </select>
          </div>
          <div>
            <label htmlFor="mp-img-style" style={{ display: "block", fontSize: 11.5, color: COLORS.muted, textTransform: "uppercase", letterSpacing: 1, fontWeight: 600, marginBottom: 6 }}>
              Visual Style / Mood
            </label>
            <input
              id="mp-img-style"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              placeholder="e.g. Clean editorial, warm lighting"
              style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.bg, color: COLORS.white, fontSize: 13.5, boxSizing: "border-box" }}
            />
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="submit"
            disabled={busy || !subject.trim()}
            style={{
              background: COLORS.teal,
              color: "#04141A",
              border: "none",
              borderRadius: 8,
              padding: "10px 18px",
              fontWeight: 700,
              fontSize: 13.5,
              cursor: busy ? "wait" : "pointer",
              opacity: busy || !subject.trim() ? 0.65 : 1,
            }}
          >
            {busy ? "Generating on Z-Image GPU…" : "Generate Image"}
          </button>
          <span style={{ fontSize: 12, color: COLORS.muted }}>
            Free owned GPU fleet · Typical render 10–45s (1–3 min on cold worker load)
          </span>
        </div>

        {progress && (
          <div role="status" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "rgba(0,212,176,0.08)", border: "1px solid rgba(0,212,176,0.3)", fontSize: 13, color: COLORS.teal }}>
            ⏳ {progress}
          </div>
        )}
        {error && (
          <div role="alert" style={{ marginTop: 12, color: COLORS.danger, fontSize: 13 }}>
            {error}
          </div>
        )}
      </form>

      {latest && (
        <div
          data-testid="latest-generated-image"
          style={{
            background: COLORS.card,
            border: `1px solid rgba(0,212,176,0.4)`,
            borderRadius: 12,
            padding: 18,
            marginBottom: 18,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <div>
              <strong style={{ color: COLORS.white, fontSize: 15 }}>Rendered Output</strong>
              <span style={{ fontSize: 12, color: COLORS.teal, marginLeft: 10 }}>
                Lane: {latest.lane} · {latest.width}×{latest.height} · {(latest.latencyMs / 1000).toFixed(1)}s
              </span>
            </div>
            <a
              href={latest.imageUrl}
              download={`${latest.id}.png`}
              style={{
                background: COLORS.cardAlt,
                color: COLORS.white,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 8,
                padding: "6px 12px",
                fontSize: 12,
                textDecoration: "none",
              }}
            >
              Download PNG
            </a>
          </div>
          <img
            src={latest.imageUrl}
            alt={latest.subject || "Generated marketing visual"}
            style={{ width: "100%", maxWidth: 640, maxHeight: 540, objectFit: "contain", borderRadius: 10, border: `1px solid ${COLORS.border}`, display: "block", background: COLORS.bg }}
          />
          <div style={{ fontSize: 12, color: COLORS.muted, marginTop: 10, lineHeight: 1.5 }}>
            <div><strong style={{ color: COLORS.white }}>Template:</strong> {latest.templateName} ({latest.templateId})</div>
            <div><strong style={{ color: COLORS.white }}>SHA-256:</strong> <code>{String(latest.sha256 || "").slice(0, 16)}…</code> · {Math.round((latest.sizeBytes || 0) / 1024)} KB</div>
            <details style={{ marginTop: 6 }}>
              <summary style={{ cursor: "pointer", color: COLORS.teal }}>View compiled fleet prompt</summary>
              <div style={{ marginTop: 6, color: "#cbd5e1", whiteSpace: "pre-wrap" }}>{latest.compiledPrompt}</div>
            </details>
          </div>
        </div>
      )}

      {list.length > 0 && (
        <div
          style={{
            background: COLORS.card,
            border: `1px solid ${COLORS.border}`,
            borderRadius: 12,
            padding: 18,
            marginBottom: 18,
          }}
        >
          <h3 style={{ margin: "0 0 12px", fontSize: 16, color: COLORS.white }}>
            Generated Image History ({list.length})
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 14 }}>
            {list.map((img) => {
              const badge = operationBadge(img);
              return (
                <div
                  key={img.id}
                  data-testid={`history-image-${img.id}`}
                  style={{
                    background: COLORS.cardAlt,
                    border: `1px solid ${COLORS.border}`,
                    borderRadius: 10,
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <a href={img.imageUrl} target="_blank" rel="noreferrer">
                    <img
                      src={img.imageUrl}
                      alt={img.subject || "Generated image"}
                      style={{ width: "100%", height: 180, objectFit: "cover", display: "block", background: COLORS.bg }}
                    />
                  </a>
                  <div style={{ padding: 10, flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div>
                      <span
                        style={{
                          display: "inline-block",
                          fontSize: 10.5,
                          fontWeight: 700,
                          color: badge.color,
                          background: badge.bg,
                          border: `1px solid ${badge.border}`,
                          borderRadius: 999,
                          padding: "1px 7px",
                        }}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: COLORS.white, fontWeight: 600, overflowWrap: "anywhere" }}>
                      {(img.subject || "Untitled visual").slice(0, 70)}
                    </div>
                    <div style={{ fontSize: 11, color: COLORS.muted }}>
                      {img.lane} · {img.sourceWidth && img.sourceHeight ? `${img.sourceWidth}×${img.sourceHeight} → ` : ""}{img.width}×{img.height}
                    </div>
                    <div style={{ display: "flex", gap: 6, marginTop: "auto" }}>
                      <a
                        href={img.imageUrl}
                        download={`${img.id}.png`}
                        style={{ flex: 1, textAlign: "center", fontSize: 11, padding: "5px 8px", borderRadius: 6, border: `1px solid ${COLORS.border}`, color: COLORS.white, textDecoration: "none" }}
                      >
                        Download
                      </a>
                      {onDeleteImage && (
                        <button
                          type="button"
                          onClick={() => onDeleteImage(img.id)}
                          style={{ fontSize: 11, padding: "5px 8px", borderRadius: 6, border: `1px solid ${COLORS.border}`, background: "transparent", color: COLORS.muted, cursor: "pointer" }}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function GhlPublishPanel({ ghlStatus, postText, platform, clientName = "", onExportCSV, onRefresh }) {
  const [selectedAccounts, setSelectedAccounts] = useState([]);
  const [scheduleDate, setScheduleDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const allAccounts = Array.isArray(ghlStatus?.accounts)
    ? ghlStatus.accounts.filter((a) => a && a.id && a.deleted !== true)
    : [];
  const activeAccounts = allAccounts.filter((a) => a.active !== false && a.isExpired !== true);
  const expiredAccounts = allAccounts.filter((a) => a.active === false || a.isExpired === true);

  const activePlatforms = Array.isArray(ghlStatus?.platforms) && ghlStatus.platforms.length
    ? ghlStatus.platforms
    : Array.from(new Set(activeAccounts.map((a) => a.platform).filter(Boolean)));
  const expiredPlatforms = Array.isArray(ghlStatus?.expiredPlatforms)
    ? ghlStatus.expiredPlatforms
    : Array.from(new Set(expiredAccounts.map((a) => a.platform).filter(Boolean))).filter(
        (p) => !activePlatforms.includes(p)
      );
  const activePlatformLabels = activePlatforms.map(formatPlatformLabel);
  const expiredPlatformLabels = expiredPlatforms.map(formatPlatformLabel);
  const socialAuthorized = Boolean(ghlStatus?.socialScopesAuthorized);
  const tone = statusTone(ghlStatus?.status || "offline");

  const accountIdsSignature = allAccounts.map((a) => `${a.id}:${a.active ? 1 : 0}`).join("|");
  const normalizedWriterPlatform = normalizePlatformKey(platform);
  const preferredBrand = (clientName || ghlStatus?.locationName || "").trim();

  const platformActiveAccounts = activeAccounts.filter(
    (a) => normalizePlatformKey(a.platform) === normalizedWriterPlatform
  );
  const platformExpiredAccounts = expiredAccounts.filter(
    (a) => normalizePlatformKey(a.platform) === normalizedWriterPlatform
  );
  const writerPlatformConnected = platformActiveAccounts.length > 0;
  const writerPlatformExpired = !writerPlatformConnected && platformExpiredAccounts.length > 0;
  const requiresExplicitMultiChoice = platformActiveAccounts.length > 1;
  const recommendedMultiMatches = requiresExplicitMultiChoice && preferredBrand
    ? platformActiveAccounts.filter((a) => accountMatchesBrand(a, preferredBrand))
    : [];

  // Group all connected accounts by platform for transparent multi-brand selection.
  const groupedAccounts = [];
  const groupMap = new Map();
  for (const acc of allAccounts) {
    const pKey = normalizePlatformKey(acc.platform);
    if (!groupMap.has(pKey)) {
      const grp = {
        platformKey: pKey,
        platformLabel: formatPlatformLabel(acc.platform),
        accounts: [],
      };
      groupMap.set(pKey, grp);
      groupedAccounts.push(grp);
    }
    groupMap.get(pKey).accounts.push(acc);
  }

  // Safe default selection:
  // - Never silently pick a page when >1 active account exists for a platform.
  // - Only auto-select a single-account platform when it matches the active client or GHL location (Smart Web Advisors).
  // - Never fall back to an unrelated platform's account.
  useEffect(() => {
    if (!activeAccounts.length) {
      setSelectedAccounts([]);
      return;
    }
    if (platformActiveAccounts.length === 1) {
      const sole = platformActiveAccounts[0];
      const matchesClient = clientName ? accountMatchesBrand(sole, clientName) : false;
      const matchesLocation = ghlStatus?.locationName ? accountMatchesBrand(sole, ghlStatus.locationName) : false;
      if (matchesClient || (!clientName && matchesLocation)) {
        setSelectedAccounts([sole.id]);
        return;
      }
    }
    setSelectedAccounts([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountIdsSignature, normalizedWriterPlatform, clientName, ghlStatus?.locationName]);

  const toggleAccount = (id) => {
    setSelectedAccounts((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectExplicitAccount = (id) => {
    setSelectedAccounts([id]);
  };

  const submitGhl = async ({ mode, dryRun }) => {
    setBusy(true);
    setFeedback(null);
    try {
      const endpoint = mode === "schedule" ? "/api/ghl/schedule" : "/api/ghl/publish";
      const validActiveIds = new Set(activeAccounts.map((a) => a.id));
      let ids = selectedAccounts.filter((id) => validActiveIds.has(id));
      if (!ids.length && !socialAuthorized && dryRun) {
        // Fallback only when GHL is scope-limited and no real connected accounts are available
        ids = [`dryrun-${(platform || "social").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`];
      }
      if (!ids.length) {
        setFeedback({
          ok: false,
          message: "Select at least one active GoHighLevel account explicitly before publishing or validating.",
        });
        setBusy(false);
        return;
      }
      const payload = {
        summary: postText,
        accountIds: ids,
        media: [],
        dryRun,
        ...(mode === "schedule" ? { scheduleDate: scheduleDate || new Date(Date.now() + 3600 * 1000).toISOString() } : {}),
      };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ ok: false, message: data.error || `GHL returned HTTP ${res.status}`, detail: data.recommendedAction || "" });
      } else {
        const targetNames = Array.isArray(data.selectedAccounts) && data.selectedAccounts.length
          ? data.selectedAccounts.map((a) => `${a.name} (${formatPlatformLabel(a.platform)})`).join(", ")
          : "";
        setFeedback({
          ok: true,
          message: dryRun
            ? `GHL ${mode} payload validated (dry-run — not publicly posted).`
            : `Submitted to GoHighLevel Social Planner (${mode}).`,
          detail: [targetNames ? `Target: ${targetNames}` : "", data.note || ""].filter(Boolean).join(" · "),
          payload: data.payload || null,
        });
      }
    } catch (err) {
      setFeedback({ ok: false, message: err.message || "Request to GoHighLevel failed." });
    } finally {
      setBusy(false);
    }
  };

  const badgeText =
    ghlStatus?.status === "connected" && ghlStatus?.locationName
      ? `GHL Connected — ${ghlStatus.locationName}`
      : `GHL ${tone.label}`;

  return (
    <div
      data-testid="ghl-publish-panel"
      style={{
        background: COLORS.card,
        border: `1px solid ${tone.border}`,
        borderRadius: 12,
        padding: 16,
        marginBottom: 16,
        maxWidth: "100%",
        boxSizing: "border-box",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <div style={{ minWidth: 0 }}>
          <strong style={{ fontSize: 14, color: COLORS.white }}>GoHighLevel Publishing Path</strong>
          <div style={{ fontSize: 12.5, color: COLORS.muted, marginTop: 2, wordBreak: "break-word" }}>
            {ghlStatus?.details || "Checking GoHighLevel LeadConnector API connection…"}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span
            data-testid="ghl-status-badge"
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: tone.color,
              background: tone.bg,
              border: `1px solid ${tone.border}`,
              borderRadius: 999,
              padding: "3px 10px",
              wordBreak: "break-word",
            }}
          >
            ● {badgeText}
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={() => onRefresh(true)}
              style={{ background: "transparent", color: COLORS.muted, border: `1px solid ${COLORS.border}`, borderRadius: 6, padding: "4px 8px", fontSize: 11, cursor: "pointer" }}
            >
              Verify
            </button>
          )}
        </div>
      </div>

      {ghlStatus?.locationId && (
        <div style={{ fontSize: 12, color: COLORS.muted, marginBottom: 8, lineHeight: 1.5, wordBreak: "break-word" }}>
          Location: <strong style={{ color: COLORS.white }}>{ghlStatus.locationName || ghlStatus.locationId}</strong> (<code>{ghlStatus.locationId}</code>)
          {activePlatformLabels.length > 0 && (
            <> · Active platforms: <strong style={{ color: COLORS.white }}>{activePlatformLabels.join(", ")}</strong></>
          )}
          {expiredPlatformLabels.length > 0 && (
            <> · Expired (reconnect in GHL): <strong style={{ color: COLORS.warn }}>{expiredPlatformLabels.join(", ")}</strong></>
          )}
          {ghlStatus.token?.sha256_12 && <> · Token fingerprint: <code>{ghlStatus.token.sha256_12}</code></>}
        </div>
      )}

      {socialAuthorized ? (
        <div style={{ marginTop: 10 }}>
          {allAccounts.length === 0 ? (
            <div style={{ fontSize: 12.5, color: COLORS.warn, marginBottom: 10 }}>
              Social Planner scopes are active, but no social profiles are connected in this GHL sub-account yet.
            </div>
          ) : (
            <div style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                <div style={{ fontSize: 11.5, color: COLORS.muted }}>
                  Connected GoHighLevel Social Accounts ({activeAccounts.length} active of {allAccounts.length} linked — explicit selection required for multi-brand pages):
                </div>
                {recommendedMultiMatches.length === 1 && selectedAccounts.length === 0 && (
                  <button
                    type="button"
                    data-testid="ghl-select-recommended"
                    onClick={() => selectExplicitAccount(recommendedMultiMatches[0].id)}
                    style={{
                      background: "rgba(0,212,176,0.12)",
                      color: COLORS.teal,
                      border: `1px solid rgba(0,212,176,0.4)`,
                      borderRadius: 6,
                      padding: "4px 9px",
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Select {recommendedMultiMatches[0].name} ({formatPlatformLabel(recommendedMultiMatches[0].platform)})
                  </button>
                )}
              </div>

              {requiresExplicitMultiChoice && selectedAccounts.length === 0 && (
                <div
                  data-testid="ghl-explicit-selection-notice"
                  style={{
                    fontSize: 12,
                    color: COLORS.warn,
                    background: "rgba(255,181,71,0.08)",
                    border: "1px solid rgba(255,181,71,0.28)",
                    borderRadius: 8,
                    padding: "8px 10px",
                    marginBottom: 8,
                  }}
                >
                  Multiple {formatPlatformLabel(platform)} accounts are linked in this sub-account ({platformActiveAccounts.map((a) => a.name).join(", ")}). Select the exact account explicitly below — no brand page is auto-selected.
                </div>
              )}

              <div data-testid="ghl-connected-accounts" style={{ display: "grid", gap: 8 }}>
                {groupedAccounts.map((group) => {
                  const activeInGroup = group.accounts.filter((a) => a.active !== false && a.isExpired !== true);
                  const expiredInGroup = group.accounts.filter((a) => a.active === false || a.isExpired === true);
                  const isCurrentWriterGroup = group.platformKey === normalizedWriterPlatform;
                  return (
                    <div
                      key={group.platformKey}
                      data-testid={`ghl-platform-group-${group.platformKey}`}
                      style={{
                        background: COLORS.bg,
                        border: `1px solid ${isCurrentWriterGroup ? "rgba(0,212,176,0.4)" : COLORS.border}`,
                        borderRadius: 9,
                        padding: "8px 10px",
                        minWidth: 0,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                        <strong style={{ fontSize: 12, color: COLORS.white }}>{group.platformLabel}</strong>
                        <span style={{ fontSize: 11, color: activeInGroup.length === 0 ? COLORS.warn : COLORS.muted }}>
                          {activeInGroup.length > 1
                            ? `${activeInGroup.length} active · select explicitly`
                            : activeInGroup.length === 1
                            ? "1 active"
                            : `${expiredInGroup.length} expired · reconnect in GHL`}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {group.accounts.map((acc) => {
                          const isExpired = acc.active === false || acc.isExpired === true;
                          const checked = !isExpired && selectedAccounts.includes(acc.id);
                          const isPreferredMatch = !isExpired && preferredBrand && accountMatchesBrand(acc, preferredBrand);
                          return (
                            <label
                              key={acc.id}
                              data-testid={`ghl-account-${acc.id}`}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                padding: "5px 10px",
                                borderRadius: 8,
                                border: `1px solid ${isExpired ? "rgba(255,181,71,0.3)" : checked ? COLORS.teal : COLORS.border}`,
                                background: isExpired
                                  ? "rgba(255,181,71,0.06)"
                                  : checked
                                  ? "rgba(0,212,176,0.12)"
                                  : COLORS.cardAlt,
                                fontSize: 12,
                                cursor: isExpired ? "not-allowed" : "pointer",
                                color: isExpired ? COLORS.muted : COLORS.white,
                                opacity: isExpired ? 0.72 : 1,
                                maxWidth: "100%",
                                wordBreak: "break-word",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isExpired}
                                onChange={() => !isExpired && toggleAccount(acc.id)}
                              />
                              <span>
                                <strong>{acc.name}</strong>
                                {acc.type ? ` (${acc.type})` : ""}
                              </span>
                              {isPreferredMatch && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    color: COLORS.teal,
                                    border: "1px solid rgba(0,212,176,0.35)",
                                    borderRadius: 999,
                                    padding: "1px 6px",
                                  }}
                                >
                                  Matches {preferredBrand}
                                </span>
                              )}
                              {isExpired && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    color: COLORS.warn,
                                    border: "1px solid rgba(255,181,71,0.35)",
                                    borderRadius: 999,
                                    padding: "1px 6px",
                                  }}
                                >
                                  Expired
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {platform && writerPlatformExpired && (
                <div data-testid="ghl-platform-warning" style={{ fontSize: 11.5, color: COLORS.warn, marginTop: 8, lineHeight: 1.45 }}>
                  Warning: {platform} accounts are connected in GoHighLevel for {ghlStatus.locationName || "this sub-account"}, but their sessions are expired and must be reconnected in GHL before direct publishing. Active publishable platforms: {activePlatformLabels.join(", ")}.
                </div>
              )}
              {platform && !writerPlatformConnected && !writerPlatformExpired && (
                <div data-testid="ghl-platform-warning" style={{ fontSize: 11.5, color: COLORS.warn, marginTop: 8, lineHeight: 1.45 }}>
                  Warning: {platform} is not connected in GoHighLevel for {ghlStatus.locationName || "this sub-account"}. Connected active platforms: {activePlatformLabels.join(", ")}{expiredPlatformLabels.length ? ` (${expiredPlatformLabels.join(", ")} expired — reconnect in GHL)` : ""}.
                </div>
              )}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
            <input
              type="datetime-local"
              aria-label="Schedule date and time"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              style={{ padding: "7px 10px", borderRadius: 8, border: `1px solid ${COLORS.border}`, background: COLORS.bg, color: COLORS.white, fontSize: 12.5, maxWidth: "100%" }}
            />
            <button
              type="button"
              disabled={busy || !postText || selectedAccounts.length === 0}
              onClick={() => submitGhl({ mode: "publish", dryRun: false })}
              style={{ background: COLORS.teal, color: "#04141A", border: "none", borderRadius: 8, padding: "8px 13px", fontWeight: 700, fontSize: 12.5, cursor: "pointer", opacity: busy || !postText || selectedAccounts.length === 0 ? 0.55 : 1 }}
            >
              Publish via GHL
            </button>
            <button
              type="button"
              disabled={busy || !postText || selectedAccounts.length === 0 || !scheduleDate}
              onClick={() => submitGhl({ mode: "schedule", dryRun: false })}
              style={{ background: COLORS.cardAlt, color: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: "8px 13px", fontWeight: 600, fontSize: 12.5, cursor: "pointer", opacity: busy || !postText || selectedAccounts.length === 0 || !scheduleDate ? 0.55 : 1 }}
            >
              Schedule via GHL
            </button>
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 12.5, color: "#fde68a", background: "rgba(255,181,71,0.08)", border: "1px solid rgba(255,181,71,0.28)", borderRadius: 8, padding: "10px 12px", marginTop: 8, lineHeight: 1.5 }}>
          <div>
            <strong>Direct OAuth/Social Planner posting requires sub-account scopes:</strong>{" "}
            {(ghlStatus?.missingScopes || ["socialplanner/account.readonly", "socialplanner/post.readonly", "socialplanner/post.write"]).join(", ")}.
          </div>
          <div style={{ marginTop: 4, color: COLORS.muted }}>
            {ghlStatus?.recommendedAction || "Export a GoHighLevel CSV package below to upload directly into GHL Social Planner."}
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
        {onExportCSV && (
          <button
            type="button"
            disabled={!postText}
            onClick={onExportCSV}
            style={{ background: "transparent", color: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: "7px 12px", fontSize: 12, cursor: postText ? "pointer" : "default", opacity: postText ? 1 : 0.5 }}
          >
            Download GHL CSV
          </button>
        )}
        <button
          type="button"
          disabled={busy || !postText || (socialAuthorized && activeAccounts.length > 0 && selectedAccounts.length === 0)}
          onClick={() => submitGhl({ mode: scheduleDate ? "schedule" : "publish", dryRun: true })}
          style={{ background: "transparent", color: COLORS.teal, border: `1px solid rgba(0,212,176,0.4)`, borderRadius: 8, padding: "7px 12px", fontSize: 12, cursor: postText ? "pointer" : "default", opacity: postText && (!socialAuthorized || activeAccounts.length === 0 || selectedAccounts.length > 0) ? 1 : 0.5 }}
        >
          Validate GHL Payload (Dry Run)
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          style={{
            marginTop: 10,
            padding: "8px 10px",
            borderRadius: 8,
            fontSize: 12,
            background: feedback.ok ? "rgba(59,224,166,0.1)" : "rgba(255,92,122,0.1)",
            border: `1px solid ${feedback.ok ? "rgba(59,224,166,0.35)" : "rgba(255,92,122,0.35)"}`,
            color: feedback.ok ? COLORS.good : COLORS.danger,
          }}
        >
          <div>{feedback.message}</div>
          {feedback.detail && <div style={{ color: COLORS.muted, marginTop: 3 }}>{feedback.detail}</div>}
          {feedback.payload && (
            <div style={{ color: COLORS.muted, marginTop: 5, fontSize: 11.5, wordBreak: "break-word" }}>
              Payload: accounts=<code>{(feedback.payload.accountIds || []).join(", ")}</code> · userId=<code>{feedback.payload.userId || "none"}</code> · media=<code>{JSON.stringify(feedback.payload.media ?? [])}</code> · status=<code>{feedback.payload.status}</code>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
