import { useState, useEffect, useRef, useMemo } from "react";
import PowerhouseWorkspace from './PowerhouseWorkspace';
import BusinessDevelopment from './BusinessDevelopment';
import { coreInstructions } from './powerhouse';
import { imageStudioLink, studioSnapshot, studioSyncPlan } from "./studioSync";
import { GhlPublishPanel, ImageGenerationStudio, IntegrationsStatusBar } from "./FleetIntegrations";
import { VideoStudio, CampaignBuilder as FleetCampaignBuilder, ClientUploads, FleetDashboard } from "./FleetAdditions";
import CreativeStudio from "./CreativeStudio";
import ProspectHunter from "./ProspectHunter";
import {
  audienceReadPrompt,
  AUDIENCE_READ_SYSTEM,
  clientFactBlock,
  DRAFT_SYSTEM,
  draftBrief,
  goalFromFacts,
  PASS_SCORE,
  parseRating,
  platformShape,
  ratingPrompt,
  rewritePrompt,
  RATING_SYSTEM,
  voiceCardPrompt,
  VOICE_CARD_SYSTEM,
} from "./writerContext";

const COLORS = {
  bg: "#080E1A",
  card: "#0D1525",
  cardAlt: "#111B33",
  border: "#1B2942",
  teal: "#00D4B0",
  tealDim: "#00A88C",
  white: "#EEF4FF",
  muted: "#7B8AA8",
  danger: "#FF5C7A",
  warn: "#FFB547",
  good: "#3BE0A6",
};

const BUILD_LANE_MARKER = "marketing_powerhouse_image_enhance_20261210";
const BUILD_IDENTITY = {
  version: process.env.REACT_APP_APP_VERSION || "dev",
  commit: process.env.REACT_APP_BUILD_COMMIT || "uncommitted-local",
  environment: process.env.REACT_APP_BUILD_ENVIRONMENT || "development",
  releaseTargetMode: process.env.REACT_APP_RELEASE_TARGET_MODE || "review-build-only",
  expectedReleaseHost: process.env.REACT_APP_EXPECTED_RELEASE_HOST || "larry-powerhouse.p2psites.com",
};

const PRIMARY_SECTIONS = [
  { id: "dashboard", label: "Home / Dashboard", shortLabel: "Home", icon: "▦", group: "Core" },
];

const SECONDARY_SECTIONS = [
  { id: "creative-studio", label: "Creative Studio", shortLabel: "Creative", icon: "◆", group: "Create" },
  { id: "image-studio", label: "Image Generation", shortLabel: "Image Gen", icon: "◧", group: "Create" },
  { id: "video-studio", label: "Video Studio", shortLabel: "Video", icon: "▶", group: "Create" },
  { id: "generator", label: "Social Posts", shortLabel: "Social Posts", icon: "✦", group: "Create" },
  { id: "blog", label: "Articles / Blog Writer", shortLabel: "Articles", icon: "📝", group: "Create" },
  { id: "brief", label: "Content Brief", icon: "✎", group: "Create" },
  { id: "bulk", label: "Bulk Generate", icon: "⎘", group: "Create" },
  { id: "repurpose", label: "Repurpose", icon: "♻", group: "Create" },
  { id: "powerhouse", label: "Powerhouse Workflows", icon: "✦", group: "Create" },
  { id: "bizdev", label: "Business Development", shortLabel: "Biz Dev", icon: "◇", group: "Campaigns" },
  { id: "prospect-hunter", label: "Prospect Hunter", shortLabel: "Prospects", icon: "◎", group: "Campaigns" },
  { id: "campaign", label: "Campaign Plan", shortLabel: "Campaigns", icon: "◈", group: "Campaigns" },
  { id: "brand-analysis", label: "Brand Analysis", shortLabel: "Brand Analysis", icon: "◎", group: "Campaigns" },
  { id: "library", label: "Saved Library", icon: "❑", group: "Media" },
  { id: "templates", label: "Templates", icon: "▢", group: "Media" },
  { id: "results", label: "Results & Logs", shortLabel: "Results & Logs", icon: "❑", group: "Media" },
  { id: "calendar", label: "Content Calendar", icon: "▤", group: "Calendar" },
  { id: "scheduling", label: "Scheduling", icon: "◷", group: "Calendar" },
  { id: "approval", label: "Approval Workflow", icon: "▶", group: "Calendar" },
  { id: "clients", label: "Clients", shortLabel: "Clients", icon: "◔", group: "Clients" },
  { id: "voice", label: "Voice Trainer", icon: "♫", group: "Clients" },
  { id: "digest", label: "Weekly Digest", icon: "✉", group: "Clients" },
  { id: "tracker", label: "Performance Tracker", icon: "◎", group: "Analytics" },
  { id: "audit", label: "SEO / Content Audit", icon: "✓", group: "Analytics" },
  { id: "competitor", label: "Competitor Analysis", icon: "⊙", group: "Analytics" },
  { id: "trending", label: "Trending Topics", icon: "🔥", group: "Analytics" },
  { id: "hashtag", label: "Hashtag Analyzer", icon: "#", group: "Analytics" },
  { id: "quality", label: "Quality Score", icon: "★", group: "Analytics" },
  { id: "predictor", label: "Performance Predictor", icon: "↗", group: "Analytics" },
  { id: "abtester", label: "A/B Tester", icon: "⇄", group: "Analytics" },
  { id: "reviewer", label: "AI Reviewer", icon: "◉", group: "Analytics" },
];

const DASHBOARD_QUICK_ACTIONS = [
  {
    id: "qa-creative-studio",
    title: "Creative Studio",
    target: "creative-studio",
    icon: "◆",
    badge: "Production + QA",
    desc: "Create exact-copy branded visuals with fleet generation, deterministic layout, rights evidence, and campaign handoff.",
    cta: "Open Creative Studio",
  },
  {
    id: "qa-brand-analysis",
    title: "Brand Analysis",
    target: "brand-analysis",
    icon: "◎",
    badge: "Source & Brand",
    desc: "Analyze pasted site excerpts, brand voice, audience insights, and positioning.",
    cta: "Open Brand Analysis",
  },
  {
    id: "qa-image-generation",
    title: "Image Generation",
    target: "image-studio",
    icon: "◧",
    badge: "Creative Prompts",
    desc: "Direct branded visual concepts and AI image prompts (links to Image Studio when configured).",
    cta: "Open Image Generation",
  },
  {
    id: "qa-social-post-creator",
    title: "Social Post Creator",
    target: "generator",
    icon: "✦",
    badge: "Draft + CSV Export",
    desc: "Draft multi-variant social posts and export CSV packages (direct publishing not connected).",
    cta: "Create Social Posts",
  },
  {
    id: "qa-article-blog-writer",
    title: "Article / Blog Writer",
    target: "blog",
    icon: "📝",
    badge: "Blog Studio",
    desc: "Write SEO articles, briefs, blog-to-social drafts, and editorial calendars.",
    cta: "Open Blog Writer",
  },
  {
    id: "qa-campaign-calendar",
    title: "Campaign Plan / Content Calendar",
    target: "campaign",
    secondaryTarget: "calendar",
    secondaryLabel: "Open Calendar",
    icon: "◈",
    badge: "Plan & Schedule",
    desc: "Build multi-week campaign arcs and organize upcoming posts on your calendar.",
    cta: "Plan Campaign",
  },
  {
    id: "qa-results-logs",
    title: "Results & Logs",
    target: "results",
    icon: "❑",
    badge: "Outputs & History",
    desc: "Review saved posts, workflow outputs, blog drafts, calendar entries, and performance logs.",
    cta: "View Results & Logs",
  },
];

const PLATFORMS = ["Instagram", "Facebook", "LinkedIn", "TikTok", "YouTube Shorts", "X/Twitter", "Threads", "Pinterest"];

const BRAND_VOICES = ["Professional", "Witty", "Bold", "Educational", "Inspirational", "Casual", "Authoritative", "Friendly", "Luxury"];
const GOALS = ["Awareness", "Engagement", "Lead Generation", "Sales", "Retention", "Recruiting", "Community Growth"];
const INDUSTRIES = ["", "Retail", "SaaS", "Hospitality", "Healthcare", "Real Estate", "Professional Services", "Fitness", "Food & Beverage", "Education", "Finance", "Beauty", "Home Services", "Nonprofit", "Other"];

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function clientToBrief(c) {
  if (!c) return null;
  return {
    brand: c.businessName || "",
    audience: c.targetAudience || "",
    objective: c.goal || "Awareness",
    tone: c.brandVoice || "Professional",
    keyMessage: c.mainOffer || "",
    constraints: c.notes || "",
  };
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "true") return resolve();
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)));
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.dataset.src = src;
    s.onload = () => { s.dataset.loaded = "true"; resolve(); };
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

async function readDocAsText(file) {
  const name = (file.name || "").toLowerCase();
  if (name.endsWith(".docx")) {
    if (!window.mammoth) {
      await loadScript("https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js");
    }
    const arrayBuffer = await file.arrayBuffer();
    const result = await window.mammoth.extractRawText({ arrayBuffer });
    return result.value || "";
  }
  return await file.text();
}

function downloadCSV(filename, headers, rows) {
  const escape = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(escape).join(",")];
  for (const row of rows) lines.push(row.map(escape).join(","));
  const csv = lines.join("\r\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function callClaude(apiKey, system, userPrompt, maxTokens = 2048) {
  // Browser-held provider keys are blocked in zero-paid-AI mode; keep the parameter for legacy call sites.
  void apiKey;
  const headers = { "Content-Type": "application/json" };
  const res = await fetch("/api/claude", {
    method: "POST",
    headers,
    body: JSON.stringify({
      max_tokens: maxTokens,
      system: `${coreInstructions()}\n\nTask instructions:\n${system}`,
      messages: [{ role: "user", content: userPrompt }],
    }),
  });
  const txt = await res.text();
  let data = null;
  try {
    data = txt ? JSON.parse(txt) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (data?.queuedJobId && [429, 503].includes(res.status)) {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        const jobRes = await fetch(`/api/fleet-ai/jobs/${encodeURIComponent(data.queuedJobId)}`);
        const jobData = jobRes.ok ? await jobRes.json().catch(() => null) : null;
        const job = jobData?.job;
        if (job?.status === "succeeded") {
          const quality = job.result?.qualityReview;
          if (quality && quality.status !== "passed") throw new Error(`Fleet AI output requires operator review: ${(quality.findings || []).join("; ") || job.error || "quality gate did not pass"}`);
          const text = job.result?.content?.map((c) => c.text).join("\n") || "";
          if (text.trim()) return text;
          throw new Error("Fleet AI worker completed without text output.");
        }
        if (job?.status === "failed") throw new Error(job.error || "Fleet AI worker failed; deterministic fallback remains available.");
      }
      throw new Error("Fleet AI worker did not finish before the browser timeout; the queued job remains available for review.");
    }
    const message = typeof data?.error === "string"
      ? data.error
      : data?.error?.message || txt || `API ${res.status}`;
    throw new Error(message);
  }
  return data?.content?.map((c) => c.text).join("\n") || "";
}

async function writeFromAudience({ apiKey, facts, task, goal, maxTokens = 2500 }) {
  const jobGoal = goal || goalFromFacts(facts);
  const read = await callClaude(apiKey, AUDIENCE_READ_SYSTEM, audienceReadPrompt(facts), 1200);
  let draft = await callClaude(apiKey, DRAFT_SYSTEM, draftBrief(facts, read, task, jobGoal), maxTokens);
  const ratingText = await callClaude(apiKey, RATING_SYSTEM, ratingPrompt({ facts, read, draft, goal: jobGoal }), 600);
  const rating = parseRating(ratingText);
  const weak = rating.score == null || rating.score < PASS_SCORE;
  let rewritten = false;
  if (weak) {
    draft = await callClaude(
      apiKey,
      DRAFT_SYSTEM,
      rewritePrompt({ facts, read, draft, rating, goal: jobGoal }),
      maxTokens
    );
    rewritten = true;
  }
  return { read, draft, rating, rewritten };
}

function AudienceRead({ text }) {
  if (!text) return null;
  return (
    <div style={styles.card}>
      <h3 style={{ marginTop: 0 }}>Audience read</h3>
      <div style={{ whiteSpace: "pre-wrap", fontSize: 13.5, lineHeight: 1.55 }}>{text}</div>
    </div>
  );
}

function DraftScore({ rating, rewritten }) {
  if (!rating) return null;
  const score = rating.score;
  return (
    <div style={styles.card}>
      <h3 style={{ marginTop: 0 }}>Content rating</h3>
      <div style={{ fontSize: 13.5, lineHeight: 1.55 }}>
        {score == null ? "The draft was checked." : `Score ${score} out of 100.`}
        {rewritten
          ? " It was under 75, so it was rewritten once. This is the stronger version."
          : " It was strong enough to keep."}
      </div>
      {rating.why ? <div style={{ marginTop: 8, fontSize: 13.5, lineHeight: 1.55 }}>{rating.why}</div> : null}
    </div>
  );
}

function useLocalState(key, initial) {
  const [v, setV] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {}
  }, [key, v]);
  return [v, setV];
}

const styles = {
  app: {
    background: COLORS.bg,
    color: COLORS.white,
    minHeight: "100vh",
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif",
    display: "flex",
  },
  sidebar: {
    width: 260,
    background: COLORS.card,
    borderRight: `1px solid ${COLORS.border}`,
    padding: "20px 0",
    overflowY: "auto",
    position: "sticky",
    top: 0,
    height: "100vh",
    flexShrink: 0,
  },
  brand: {
    padding: "0 22px 18px",
    borderBottom: `1px solid ${COLORS.border}`,
    marginBottom: 14,
  },
  brandTitle: { fontSize: 18, fontWeight: 700, color: COLORS.white, letterSpacing: 0.3 },
  brandSub: { fontSize: 11, color: COLORS.teal, marginTop: 4, textTransform: "uppercase", letterSpacing: 2 },
  groupLabel: {
    fontSize: 10,
    color: COLORS.muted,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    padding: "14px 22px 6px",
    fontWeight: 600,
  },
  navItem: (active) => ({
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 22px",
    cursor: "pointer",
    fontSize: 13.5,
    color: active ? COLORS.teal : COLORS.white,
    background: active ? "rgba(0,212,176,0.08)" : "transparent",
    borderLeft: active ? `3px solid ${COLORS.teal}` : "3px solid transparent",
    transition: "background 0.15s",
    userSelect: "none",
  }),
  navIcon: { width: 18, textAlign: "center", opacity: 0.85 },
  main: { flex: 1, padding: "28px 36px", minWidth: 0 },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
    marginBottom: 26,
    paddingBottom: 18,
    borderBottom: `1px solid ${COLORS.border}`,
  },
  h1: { fontSize: 24, fontWeight: 700, margin: 0 },
  subtitle: { fontSize: 13, color: COLORS.muted, marginTop: 4 },
  btn: {
    background: COLORS.teal,
    color: "#04141A",
    border: "none",
    padding: "10px 18px",
    borderRadius: 8,
    fontWeight: 600,
    cursor: "pointer",
    fontSize: 13,
    minHeight: 44,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
  btnGhost: {
    background: "transparent",
    color: COLORS.white,
    border: `1px solid ${COLORS.border}`,
    padding: "9px 16px",
    borderRadius: 8,
    cursor: "pointer",
    fontSize: 13,
    minHeight: 44,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    background: COLORS.card,
    border: `1px solid ${COLORS.border}`,
    borderRadius: 12,
    padding: 22,
    marginBottom: 18,
  },
  input: {
    width: "100%",
    background: COLORS.bg,
    border: `1px solid ${COLORS.border}`,
    color: COLORS.white,
    padding: "10px 12px",
    borderRadius: 8,
    fontSize: 13.5,
    boxSizing: "border-box",
    fontFamily: "inherit",
  },
  textarea: {
    width: "100%",
    background: COLORS.bg,
    border: `1px solid ${COLORS.border}`,
    color: COLORS.white,
    padding: "12px",
    borderRadius: 8,
    fontSize: 13.5,
    minHeight: 110,
    boxSizing: "border-box",
    fontFamily: "inherit",
    resize: "vertical",
  },
  label: { display: "block", fontSize: 12, color: COLORS.muted, marginBottom: 6, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.5 },
  row: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginBottom: 14 },
  pill: {
    display: "inline-block",
    padding: "4px 10px",
    borderRadius: 99,
    background: "rgba(0,212,176,0.12)",
    color: COLORS.teal,
    fontSize: 11,
    fontWeight: 600,
    marginRight: 6,
  },
  output: {
    background: COLORS.bg,
    border: `1px solid ${COLORS.border}`,
    borderRadius: 10,
    padding: 18,
    whiteSpace: "pre-wrap",
    fontSize: 14,
    lineHeight: 1.6,
    fontFamily: "inherit",
    maxHeight: 600,
    overflowY: "auto",
  },
  statGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14, marginBottom: 22 },
  stat: { background: COLORS.card, border: `1px solid ${COLORS.border}`, padding: 18, borderRadius: 12 },
  statValue: { fontSize: 28, fontWeight: 700, color: COLORS.teal, marginTop: 4 },
  statLabel: { fontSize: 11, color: COLORS.muted, textTransform: "uppercase", letterSpacing: 1 },
  spinner: {
    display: "inline-block",
    width: 14,
    height: 14,
    border: `2px solid rgba(255,255,255,0.2)`,
    borderTopColor: COLORS.teal,
    borderRadius: "50%",
    animation: "spin 0.8s linear infinite",
    marginRight: 8,
    verticalAlign: "middle",
  },
};

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={styles.label}>{label}</label>
      {children}
    </div>
  );
}

function Select({ value, onChange, options }) {
  return (
    <select style={styles.input} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

function Button({ children, onClick, loading, ghost, style }) {
  return (
    <button
      style={{ ...(ghost ? styles.btnGhost : styles.btn), opacity: loading ? 0.6 : 1, ...style }}
      onClick={onClick}
      disabled={loading}
    >
      {loading && <span style={styles.spinner} />}
      {children}
    </button>
  );
}

function Output({ text, loading }) {
  if (loading) {
    return (
      <div style={styles.output}>
        <span style={styles.spinner} /> Generating with Claude...
      </div>
    );
  }
  if (!text) return null;
  return <div style={styles.output}>{text}</div>;
}

function DocUploader({ onText, label = "Upload Brand Doc" }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const handle = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setErr("");
    try {
      const text = await readDocAsText(file);
      if (!text.trim()) throw new Error("No readable text found in file.");
      onText(text);
    } catch (ex) {
      setErr(ex.message || "Failed to read file");
    }
    setBusy(false);
  };
  return (
    <div style={{ display: "inline-block" }}>
      <input ref={inputRef} type="file" accept=".txt,.docx" style={{ display: "none" }} onChange={handle} />
      <Button ghost loading={busy} onClick={() => inputRef.current?.click()}>{label}</Button>
      {err && <div style={{ color: COLORS.danger, marginTop: 6, fontSize: 12 }}>{err}</div>}
    </div>
  );
}

function SectionHeader({ title, subtitle, actions }) {
  return (
    <div style={styles.header} className="mp-section-header">
      <div style={{ minWidth: 0 }}>
        <h1 style={styles.h1}>{title}</h1>
        <div style={styles.subtitle}>{subtitle}</div>
      </div>
      {actions ? <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>{actions}</div> : null}
    </div>
  );
}

// ============ SECTIONS ============

function Dashboard({ library, tracking, blogs, calendar, clients, activeClient, setActive, onAddClient, integrations, integrationsLoading, onRefreshIntegrations }) {
  const totalPosts = library.length;
  const activeClients = (clients || []).filter((c) => !c.archived);
  return (
    <div>
      <SectionHeader
        title="Home / Dashboard"
        subtitle="Marketing Powerhouse · Jump directly into your core marketing workflows"
        actions={
          <Button ghost onClick={() => setActive("clients")}>
            {activeClient ? `Client: ${activeClient.businessName}` : "Manage Clients"}
          </Button>
        }
      />

      <IntegrationsStatusBar
        integrations={integrations}
        loading={integrationsLoading}
        onRefresh={onRefreshIntegrations}
        onNavigate={setActive}
      />

      <section aria-label="Marketing Powerhouse Quick Actions" style={{ ...styles.card, borderColor: "rgba(0,212,176,0.35)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 11, color: COLORS.teal, textTransform: "uppercase", letterSpacing: 1.6, fontWeight: 700 }}>
              Quick Actions
            </div>
            <h2 style={{ margin: "4px 0 0", fontSize: 20 }}>Marketing Powerhouse</h2>
          </div>
          <div style={{ fontSize: 12.5, color: COLORS.muted }}>
            Pick a core job below — advanced research &amp; agency tools stay in More Tools.
          </div>
        </div>
        <div className="mp-quick-grid">
          {DASHBOARD_QUICK_ACTIONS.map((action) => {
            let badge = action.badge;
            let desc = action.desc;
            if (action.id === "qa-social-post-creator" && integrations?.ghl?.connected) {
              const formatPlat = (p) =>
                p === "google"
                  ? "Google Business"
                  : p === "facebook"
                  ? "Facebook"
                  : p === "instagram"
                  ? "Instagram"
                  : p === "linkedin"
                  ? "LinkedIn"
                  : p === "pinterest"
                  ? "Pinterest"
                  : p;
              const plats = (integrations.ghl.platforms || []).map(formatPlat);
              const locLabel = integrations.ghl.locationName || "GoHighLevel";
              badge = `GHL Connected — ${locLabel}`;
              desc = plats.length
                ? `Draft multi-variant social posts and publish or schedule via GoHighLevel (${plats.join(", ")}) or CSV export.`
                : "Draft multi-variant social posts and publish or schedule via GoHighLevel or CSV export.";
            }
            return (
            <div key={action.id} className="mp-quick-card" data-testid={action.id}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 18, color: COLORS.teal }}>{action.icon}</span>
                <span style={styles.pill}>{badge}</span>
              </div>
              <div style={{ fontSize: 15.5, fontWeight: 700, color: COLORS.white, marginBottom: 6 }}>{action.title}</div>
              <div style={{ fontSize: 12.5, color: COLORS.muted, lineHeight: 1.5, marginBottom: 14, flex: 1 }}>{desc}</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button style={{ padding: "8px 13px", fontSize: 12.5 }} onClick={() => setActive(action.target)}>
                  {action.cta} →
                </Button>
                {action.secondaryTarget && (
                  <Button ghost style={{ padding: "7px 11px", fontSize: 12 }} onClick={() => setActive(action.secondaryTarget)}>
                    {action.secondaryLabel}
                  </Button>
                )}
              </div>
            </div>
            );
          })}
        </div>
      </section>

      <div style={styles.card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h3 style={{ margin: "0 0 4px" }}>Client Workspace</h3>
            {activeClients.length === 0 ? (
              <div style={{ color: COLORS.muted, fontSize: 13.5 }}>
                No clients yet. Add a client profile so Brand Analysis, Social Posts, and Articles tailor outputs to their voice.
              </div>
            ) : activeClient ? (
              <div style={{ color: COLORS.muted, fontSize: 13.5 }}>
                Active brand: <strong style={{ color: COLORS.white }}>{activeClient.businessName}</strong> ({activeClients.length} active {activeClients.length === 1 ? "client" : "clients"}).
              </div>
            ) : (
              <div style={{ color: COLORS.muted, fontSize: 13.5 }}>
                {activeClients.length} {activeClients.length === 1 ? "client" : "clients"} saved. Select a client to personalize workflow outputs.
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button onClick={onAddClient}>+ Add New Client</Button>
            {activeClients.length > 0 && (
              <Button ghost onClick={() => setActive("clients")}>Switch Client</Button>
            )}
          </div>
        </div>
      </div>

      <div style={styles.statGrid}>
        <div style={styles.stat}>
          <div style={styles.statLabel}>Saved Outputs</div>
          <div style={styles.statValue}>{totalPosts}</div>
        </div>
        <div style={styles.stat}>
          <div style={styles.statLabel}>Articles Saved</div>
          <div style={styles.statValue}>{(blogs || []).length}</div>
        </div>
        <div style={styles.stat}>
          <div style={styles.statLabel}>Performance Logs</div>
          <div style={styles.statValue}>{(tracking || []).length}</div>
        </div>
        <div style={styles.stat}>
          <div style={styles.statLabel}>Calendar Items</div>
          <div style={styles.statValue}>{(calendar || []).length}</div>
        </div>
      </div>

      <div style={styles.card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Recent Activity</h3>
          <Button ghost style={{ padding: "7px 12px", fontSize: 12 }} onClick={() => setActive("results")}>
            Open Results &amp; Logs →
          </Button>
        </div>
        {library.length === 0 ? (
          <div style={{ color: COLORS.muted, fontSize: 13 }}>No saved content yet. Use Social Post Creator, Blog Writer, or Brand Analysis to create your first output.</div>
        ) : (
          library.slice(-5).reverse().map((it, i) => (
            <div key={i} style={{ padding: "10px 0", borderBottom: `1px solid ${COLORS.border}` }}>
              <span style={styles.pill}>{it.platform}</span>
              <span style={{ fontSize: 13 }}>{(it.text || "").slice(0, 100)}...</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function ContentBrief({ apiKey, brief, setBrief, client, voice }) {
  const [out, setOut] = useState("");
  const [read, setRead] = useState("");
  const [rating, setRating] = useState(null);
  const [rewritten, setRewritten] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const facts = clientFactBlock({ client, brief, voice });
      const result = await writeFromAudience({
        apiKey,
        facts,
        goal: brief.objective || client?.goal,
        maxTokens: 2500,
        task: `Build a complete content brief.

Deliver: (1) positioning statement, (2) three message pillars, (3) tone guardrails, (4) success metrics, (5) creative angles (5 ideas). Use the audience read, including the psychology it worked out. Do the one job. Do not invent a named customer, a statistic, or a quote.`,
      });
      setRead(result.read);
      setRating(result.rating);
      setRewritten(result.rewritten);
      setOut(result.draft);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Content Brief" subtitle="Define the strategic foundation for every piece you generate." />
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Brand / Client">
            <input style={styles.input} value={brief.brand} onChange={(e) => setBrief({ ...brief, brand: e.target.value })} placeholder="Acme Inc." />
          </Field>
          <Field label="Target Audience">
            <input style={styles.input} value={brief.audience} onChange={(e) => setBrief({ ...brief, audience: e.target.value })} placeholder="B2B founders, 30-50, US/EU" />
          </Field>
        </div>
        <div style={styles.row}>
          <Field label="Primary Objective">
            <Select value={brief.objective} onChange={(v) => setBrief({ ...brief, objective: v })} options={["Awareness", "Engagement", "Lead Generation", "Sales", "Retention", "Recruiting"]} />
          </Field>
          <Field label="Tone of Voice">
            <Select value={brief.tone} onChange={(v) => setBrief({ ...brief, tone: v })} options={["Professional", "Witty", "Bold", "Educational", "Inspirational", "Casual", "Authoritative"]} />
          </Field>
        </div>
        <Field label="Key Message">
          <div style={{ marginBottom: 8 }}>
            <DocUploader onText={(t) => setBrief({ ...brief, keyMessage: t })} />
          </div>
          <textarea style={styles.textarea} value={brief.keyMessage} onChange={(e) => setBrief({ ...brief, keyMessage: e.target.value })} placeholder="What's the one thing you want the audience to remember? Or upload a brand doc." />
        </Field>
        <Field label="Constraints & Guardrails">
          <textarea style={styles.textarea} value={brief.constraints} onChange={(e) => setBrief({ ...brief, constraints: e.target.value })} placeholder="Compliance, banned words, mandatories..." />
        </Field>
        <Button onClick={run} loading={loading}>Generate Strategic Brief</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <AudienceRead text={read} />
      <DraftScore rating={rating} rewritten={rewritten} />
      <Output text={out} loading={loading} />
    </div>
  );
}

function Generator({ apiKey, brief, library, setLibrary, client, voice, ghlStatus, onRefreshIntegrations }) {
  const [platform, setPlatform] = useState("LinkedIn");
  const [topic, setTopic] = useState("");
  const [variants, setVariants] = useState(3);
  const [cta, setCta] = useState("Learn more");
  const [out, setOut] = useState("");
  const [read, setRead] = useState("");
  const [rating, setRating] = useState(null);
  const [rewritten, setRewritten] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    setRead("");
    setRating(null);
    try {
      const facts = clientFactBlock({ client, brief, voice });
      const result = await writeFromAudience({
        apiKey,
        facts,
        goal: brief.objective || client?.goal,
        maxTokens: 2500,
        task: `Write ${variants} distinct ${platform} post variants on: "${topic}".

Shape for this platform:
${platformShape(platform)}

Each post must:
- Use the call to action "${cta}" only when the job is leads and sales. If the job is engagement, end with one question. If the job is authority, do not sell.
- Use the audience read, including the environment, socioeconomic pressure, class, history, and psychology it worked out
- Carry one value from the voice card when one is on file
- Use a concrete detail from the owner only when one is on file
- Not invent a named customer, a statistic, or a quote

Label each variant clearly: "Variant 1", "Variant 2", etc.`,
      });
      setRead(result.read);
      setRating(result.rating);
      setRewritten(result.rewritten);
      setOut(result.draft);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  const save = () => {
    if (!out) return;
    setLibrary([...library, { platform, text: out, topic, savedAt: new Date().toISOString() }]);
  };

  const exportCSV = () => {
    if (!out) return;
    downloadCSV(
      `ghl-post-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Post Content", "Platform", "Scheduled Date", "Scheduled Time", "Status"],
      [[out, platform, "", "", "Draft"]]
    );
  };

  return (
    <div>
      <SectionHeader
        title="Social Post Creator"
        subtitle="Multi-variant social post writer powered by Fleet Mesh with GoHighLevel publishing & CSV export."
      />
      <GhlPublishPanel
        ghlStatus={ghlStatus}
        postText={out}
        platform={platform}
        clientName={client?.businessName || ""}
        onExportCSV={exportCSV}
        onRefresh={onRefreshIntegrations}
      />
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
          <Field label="Variants">
            <Select value={String(variants)} onChange={(v) => setVariants(Number(v))} options={["1", "2", "3", "5"]} />
          </Field>
        </div>
        <Field label="Topic / Angle">
          <input style={styles.input} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. why founders should obsess over retention" />
        </Field>
        <Field label="Call to Action">
          <input style={styles.input} value={cta} onChange={(e) => setCta(e.target.value)} />
        </Field>
        <div style={{ color: COLORS.muted, fontSize: 12, marginBottom: 12 }}>
          {client ? "Studies this client's audience, including psychology, then writes for one job: a reply, authority, or a sale. You do not fill in environment, class, or history." : "No client selected. Open a client so the writer can study that audience."}
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Button onClick={run} loading={loading}>Generate</Button>
          {out && <Button ghost onClick={save}>Save to Library</Button>}
          {out && <Button ghost onClick={exportCSV}>Download CSV</Button>}
        </div>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <AudienceRead text={read} />
      <DraftScore rating={rating} rewritten={rewritten} />
      <Output text={out} loading={loading} />
    </div>
  );
}

function BulkGenerate({ apiKey, brief, library, setLibrary, client, voice }) {
  const [topics, setTopics] = useState("");
  const [platform, setPlatform] = useState("LinkedIn");
  const [out, setOut] = useState("");
  const [read, setRead] = useState("");
  const [rating, setRating] = useState(null);
  const [rewritten, setRewritten] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    setRead("");
    setRating(null);
    try {
      const list = topics.split("\n").filter((t) => t.trim());
      const facts = clientFactBlock({ client, brief, voice });
      const result = await writeFromAudience({
        apiKey,
        facts,
        goal: brief.objective || client?.goal,
        maxTokens: 4000,
        task: `Write a separate ${platform} post for each topic below. Number them.

Shape for this platform:
${platformShape(platform)}

Each post must use the audience read, including the psychology it worked out, and do the one job. Do not invent a named customer, a statistic, or a quote.

Topics:
${list.map((t, i) => `${i + 1}. ${t}`).join("\n")}`,
      });
      setRead(result.read);
      setRating(result.rating);
      setRewritten(result.rewritten);
      setOut(result.draft);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  const items = useMemo(() => {
    if (!out) return [];
    const parts = out.split(/(?:^|\n)\s*\d+\.\s+/).map((s) => s.trim()).filter((s) => s.length > 0);
    return parts.length ? parts : [out.trim()];
  }, [out]);

  const exportAllCSV = () => {
    if (!items.length) return;
    const rows = items.map((text) => [text, platform, "", "", "Draft"]);
    downloadCSV(
      `ghl-bulk-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Post Content", "Platform", "Scheduled Date", "Scheduled Time", "Status"],
      rows
    );
  };

  const exportOneCSV = (text) => {
    downloadCSV(
      `ghl-bulk-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Post Content", "Platform", "Scheduled Date", "Scheduled Time", "Status"],
      [[text, platform, "", "", "Draft"]]
    );
  };

  return (
    <div>
      <SectionHeader title="Bulk Generate" subtitle="Turn a list of topics into a queue of ready-to-post content." />
      <div style={styles.card}>
        <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
        <Field label="Topics (one per line)">
          <textarea style={{ ...styles.textarea, minHeight: 180 }} value={topics} onChange={(e) => setTopics(e.target.value)} placeholder={"Why retention matters more than acquisition\nThe death of vanity metrics\n3 lessons from our worst launch"} />
        </Field>
        <Button onClick={run} loading={loading}>Generate All Posts</Button>
        {out && (
          <Button ghost style={{ marginLeft: 10 }} onClick={() => setLibrary([...library, { platform, text: out, topic: "Bulk batch", savedAt: new Date().toISOString() }])}>
            Save Batch
          </Button>
        )}
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <AudienceRead text={read} />
      <DraftScore rating={rating} rewritten={rewritten} />
      {loading && <Output text={out} loading={loading} />}
      {!loading && items.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ fontSize: 13, color: COLORS.muted }}>{items.length} post{items.length === 1 ? "" : "s"} generated</div>
            <Button ghost onClick={exportAllCSV}>Download All as CSV</Button>
          </div>
          {items.map((text, i) => (
            <div key={i} style={{ ...styles.card, marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <div style={{ fontSize: 12, color: COLORS.muted, textTransform: "uppercase", letterSpacing: 0.5 }}>Post {i + 1} · {platform}</div>
                <Button ghost onClick={() => exportOneCSV(text)}>Download CSV</Button>
              </div>
              <div style={{ whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.6 }}>{text}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CampaignBuilder({ apiKey, brief, client, voice, onOpenCalendar }) {
  const [theme, setTheme] = useState("");
  const [duration, setDuration] = useState("2 weeks");
  const [platforms, setPlatforms] = useState("Instagram, Facebook, LinkedIn, TikTok, YouTube Shorts, X/Twitter, Threads, Pinterest");
  const [out, setOut] = useState("");
  const [read, setRead] = useState("");
  const [rating, setRating] = useState(null);
  const [rewritten, setRewritten] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const facts = clientFactBlock({ client, brief, voice });
      const result = await writeFromAudience({
        apiKey,
        facts,
        goal: brief.objective || client?.goal,
        maxTokens: 3000,
        task: `Build a multi-platform campaign plan.

Campaign theme: ${theme}
Duration: ${duration}
Platforms: ${platforms}

Deliver:
1. Big idea (one sentence)
2. Week-by-week content arc
3. Per-platform post breakdown with examples that use the client facts
4. KPIs to track
5. Risk / mitigation table

Every example does the one job and uses the psychology in the audience read. Do not invent a named customer, a statistic, or a quote.`,
      });
      setRead(result.read);
      setRating(result.rating);
      setRewritten(result.rewritten);
      setOut(result.draft);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader
        title="Campaign Builder"
        subtitle="Orchestrate connected campaigns across platforms."
        actions={onOpenCalendar ? <Button ghost onClick={onOpenCalendar}>Open Content Calendar →</Button> : null}
      />
      <div style={styles.card}>
        <Field label="Campaign Theme">
          <input style={styles.input} value={theme} onChange={(e) => setTheme(e.target.value)} placeholder="e.g. 'The Builder's Edge' product launch" />
        </Field>
        <div style={styles.row}>
          <Field label="Duration">
            <Select value={duration} onChange={setDuration} options={["1 week", "2 weeks", "1 month", "Quarter"]} />
          </Field>
          <Field label="Platforms">
            <input style={styles.input} value={platforms} onChange={(e) => setPlatforms(e.target.value)} />
          </Field>
        </div>
        <Button onClick={run} loading={loading}>Build Campaign</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <AudienceRead text={read} />
      <DraftScore rating={rating} rewritten={rewritten} />
      <Output text={out} loading={loading} />
    </div>
  );
}

function QualityScore({ apiKey }) {
  const [content, setContent] = useState("");
  const [platform, setPlatform] = useState("LinkedIn");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are a strict content quality auditor. You score posts honestly with specific evidence.";
      const prompt = `Evaluate this ${platform} post and return scores 0-10 for each category, plus a final overall score 0-100.

Categories: Hook strength, Clarity, Relevance to audience, Emotional impact, Specificity, CTA quality, Platform fit, Brevity, Originality, Shareability.

Then list: 3 strengths, 3 weaknesses, and a rewritten "even better" version.

POST:
${content}`;
      const txt = await callClaude(apiKey, sys, prompt, 2000);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Quality Score" subtitle="Honest, evidence-based scoring of any post." />
      <div style={styles.card}>
        <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
        <Field label="Paste a post to evaluate">
          <textarea style={styles.textarea} value={content} onChange={(e) => setContent(e.target.value)} />
        </Field>
        <Button onClick={run} loading={loading}>Score Post</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function PerformancePredictor({ apiKey }) {
  const [content, setContent] = useState("");
  const [platform, setPlatform] = useState("LinkedIn");
  const [audience, setAudience] = useState("");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are a social media performance analyst. Predict engagement honestly using observable signals from the copy.";
      const prompt = `Predict performance for this ${platform} post targeting: ${audience}.

Return:
1. Predicted engagement rate band (low/med/high) with reasoning
2. Expected reactions vs comments vs shares mix
3. Top 3 friction points
4. Two concrete edits that would boost performance

POST:
${content}`;
      const txt = await callClaude(apiKey, sys, prompt, 1800);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Performance Predictor" subtitle="Forecast likely reach and engagement before you post." />
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
          <Field label="Audience"><input style={styles.input} value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="e.g. B2B founders" /></Field>
        </div>
        <Field label="Post copy">
          <textarea style={styles.textarea} value={content} onChange={(e) => setContent(e.target.value)} />
        </Field>
        <Button onClick={run} loading={loading}>Predict Performance</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function ABTester({ apiKey }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [platform, setPlatform] = useState("LinkedIn");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are an A/B testing expert. Pick a winner and justify it with copywriting principles.";
      const prompt = `Compare these two ${platform} posts and declare a winner.

Return:
- Winner (A or B) with confidence (low/med/high)
- Reasoning: hook, clarity, CTA, platform fit
- A merged "best of both" version

VARIANT A:
${a}

VARIANT B:
${b}`;
      const txt = await callClaude(apiKey, sys, prompt, 2000);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="A/B Tester" subtitle="Pit two variants against each other and merge the winner." />
      <div style={styles.card}>
        <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
        <div style={styles.row}>
          <Field label="Variant A"><textarea style={styles.textarea} value={a} onChange={(e) => setA(e.target.value)} /></Field>
          <Field label="Variant B"><textarea style={styles.textarea} value={b} onChange={(e) => setB(e.target.value)} /></Field>
        </div>
        <Button onClick={run} loading={loading}>Run A/B Analysis</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function AIReviewer({ apiKey, brief }) {
  const [content, setContent] = useState("");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = `You are a senior creative director reviewing junior work. Be candid but constructive. Brand voice: ${brief.tone}.`;
      const prompt = `Review this content as if you were a creative director at a top agency. Give:
1. First impression (one line)
2. What's working
3. What needs to change (specific)
4. Brand alignment check (Brand: ${brief.brand})
5. Sign-off decision: APPROVED / REVISIONS NEEDED / REJECTED

CONTENT:
${content}`;
      const txt = await callClaude(apiKey, sys, prompt, 1800);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="AI Reviewer" subtitle="Get a creative-director-level review of any draft." />
      <div style={styles.card}>
        <Field label="Content to review">
          <textarea style={styles.textarea} value={content} onChange={(e) => setContent(e.target.value)} />
        </Field>
        <Button onClick={run} loading={loading}>Get Senior Review</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function Repurpose({ apiKey }) {
  const [source, setSource] = useState("");
  const [targets, setTargets] = useState("Instagram carousel, Facebook post, LinkedIn post, TikTok script, YouTube Shorts script, X/Twitter thread, Threads post, Pinterest pin");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are an expert at content repurposing. Preserve the core idea while fitting each platform's native format.";
      const prompt = `Repurpose the source content into these formats: ${targets}.

For each, deliver platform-native output (not a summary). Label each section.

SOURCE:
${source}`;
      const txt = await callClaude(apiKey, sys, prompt, 3500);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Repurpose" subtitle="One source → many platform-native formats." />
      <div style={styles.card}>
        <Field label="Source content (blog, transcript, email, etc.)">
          <textarea style={{ ...styles.textarea, minHeight: 180 }} value={source} onChange={(e) => setSource(e.target.value)} />
        </Field>
        <Field label="Target formats (comma-separated)">
          <input style={styles.input} value={targets} onChange={(e) => setTargets(e.target.value)} />
        </Field>
        <Button onClick={run} loading={loading}>Repurpose</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function TrendingTopics({ apiKey }) {
  const [industry, setIndustry] = useState("");
  const [platform, setPlatform] = useState("LinkedIn");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are a trend analyst. Surface durable themes (not fads) backed by reasoning, not links.";
      const prompt = `Identify 10 trending content angles for "${industry}" on ${platform} right now.

For each: title, why it resonates, suggested hook line, and a sample first sentence of a post.`;
      const txt = await callClaude(apiKey, sys, prompt, 2500);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Trending Topics" subtitle="Find angles that are resonating right now." />
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Industry / Niche"><input style={styles.input} value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="e.g. B2B SaaS" /></Field>
          <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
        </div>
        <Button onClick={run} loading={loading}>Find Trends</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function CompetitorAnalysis({ apiKey }) {
  const [competitor, setCompetitor] = useState("");
  const [angle, setAngle] = useState("");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are a competitive intelligence analyst for marketing teams.";
      const prompt = `Profile competitor: "${competitor}". Focus angle: "${angle || "social content strategy"}".

Deliver:
1. Likely positioning & audience
2. Content pillars they own
3. Content gaps you could exploit
4. 5 hooks they would never write — and you should
5. A 30-day differentiation plan`;
      const txt = await callClaude(apiKey, sys, prompt, 2500);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Competitor Analysis" subtitle="Find the gaps competitors are leaving on the table." />
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Competitor"><input style={styles.input} value={competitor} onChange={(e) => setCompetitor(e.target.value)} placeholder="Brand or handle" /></Field>
          <Field label="Focus angle"><input style={styles.input} value={angle} onChange={(e) => setAngle(e.target.value)} placeholder="e.g. their LinkedIn play" /></Field>
        </div>
        <Button onClick={run} loading={loading}>Analyze</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function ContentAudit({ apiKey }) {
  const [posts, setPosts] = useState("");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are an editorial auditor. Look for patterns, gaps, and pillars across a body of work.";
      const prompt = `Audit the following posts as a body of work. Identify:
1. Dominant themes (with counts)
2. Tone consistency issues
3. Missing content types
4. 3 strongest pieces and why
5. 3 weakest pieces and why
6. Strategic recommendations

POSTS (separated by ---):
${posts}`;
      const txt = await callClaude(apiKey, sys, prompt, 2500);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Content Audit" subtitle="See your whole catalog with fresh, ruthless eyes." />
      <div style={styles.card}>
        <Field label="Paste posts (separate each with ---)">
          <textarea style={{ ...styles.textarea, minHeight: 220 }} value={posts} onChange={(e) => setPosts(e.target.value)} />
        </Field>
        <Button onClick={run} loading={loading}>Audit Content</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function HashtagAnalyzer({ apiKey }) {
  const [topic, setTopic] = useState("");
  const [platform, setPlatform] = useState("Instagram");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are a hashtag strategist. Balance reach (broad), niche (intent), and brand (owned).";
      const prompt = `Recommend a hashtag set for "${topic}" on ${platform}.

Return three tiers:
- Broad reach (3-5): high volume
- Niche intent (5-8): lower volume, higher relevance
- Brand / community (2-3): owned or community

Then a single "ready to paste" line in optimal order.`;
      const txt = await callClaude(apiKey, sys, prompt, 1800);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Hashtag Analyzer" subtitle="Build tiered hashtag sets that actually convert." />
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Topic"><input style={styles.input} value={topic} onChange={(e) => setTopic(e.target.value)} /></Field>
          <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
        </div>
        <Button onClick={run} loading={loading}>Analyze Hashtags</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function ApprovalWorkflow({ approvals, setApprovals }) {
  const [draft, setDraft] = useState("");
  const [owner, setOwner] = useState("");
  const [platform, setPlatform] = useState("LinkedIn");
  const [schedDate, setSchedDate] = useState("");
  const [schedTime, setSchedTime] = useState("");

  const submit = () => {
    if (!draft) return;
    setApprovals([...approvals, { id: Date.now(), text: draft, owner, platform, schedDate, schedTime, status: "Pending", submittedAt: new Date().toISOString() }]);
    setDraft("");
    setOwner("");
    setSchedDate("");
    setSchedTime("");
  };

  const setStatus = (id, status) => {
    setApprovals(approvals.map((a) => (a.id === id ? { ...a, status } : a)));
  };

  const statusColor = (s) =>
    s === "Approved" ? COLORS.good :
    s === "Scheduled" ? COLORS.teal :
    s === "Rejected" ? COLORS.danger :
    COLORS.warn;

  const exportable = approvals.filter((a) => a.status === "Approved" || a.status === "Scheduled");

  const exportCSV = () => {
    if (!exportable.length) return;
    const rows = exportable.map((a) => [a.text || "", a.platform || "", a.schedDate || "", a.schedTime || "", a.status]);
    downloadCSV(`ghl-approvals-${new Date().toISOString().slice(0, 10)}.csv`, ["Post Content", "Platform", "Scheduled Date", "Scheduled Time", "Status"], rows);
  };

  return (
    <div>
      <SectionHeader
        title="Approval Workflow"
        subtitle="Submit, route, and sign off on content drafts."
        actions={<Button ghost onClick={exportCSV} style={{ opacity: exportable.length ? 1 : 0.5 }}>Export to GHL CSV ({exportable.length})</Button>}
      />
      <div style={styles.card}>
        <Field label="Draft"><textarea style={styles.textarea} value={draft} onChange={(e) => setDraft(e.target.value)} /></Field>
        <div style={styles.row}>
          <Field label="Owner / Submitter"><input style={styles.input} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Name" /></Field>
          <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
        </div>
        <div style={styles.row}>
          <Field label="Scheduled Date"><input style={styles.input} type="date" value={schedDate} onChange={(e) => setSchedDate(e.target.value)} /></Field>
          <Field label="Scheduled Time"><input style={styles.input} type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} /></Field>
        </div>
        <Button onClick={submit}>Submit for Approval</Button>
      </div>
      <div style={styles.card}>
        <h3 style={{ marginTop: 0 }}>Queue ({approvals.length})</h3>
        {approvals.length === 0 ? (
          <div style={{ color: COLORS.muted, fontSize: 13 }}>Queue empty.</div>
        ) : (
          approvals.map((a) => (
            <div key={a.id} style={{ borderBottom: `1px solid ${COLORS.border}`, padding: "14px 0" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{a.owner || "Unassigned"}</span>
                  {a.platform && <span style={styles.pill}>{a.platform}</span>}
                  {(a.schedDate || a.schedTime) && (
                    <span style={{ fontSize: 12, color: COLORS.muted }}>
                      {a.schedDate}{a.schedTime ? ` · ${a.schedTime}` : ""}
                    </span>
                  )}
                </div>
                <span style={{ ...styles.pill, background: `${statusColor(a.status)}22`, color: statusColor(a.status) }}>{a.status}</span>
              </div>
              <div style={{ fontSize: 13, marginBottom: 10, color: COLORS.white, whiteSpace: "pre-wrap" }}>{a.text}</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {a.status === "Pending" && (
                  <>
                    <button style={{ ...styles.btn, padding: "6px 12px", fontSize: 12 }} onClick={() => setStatus(a.id, "Approved")}>Approve</button>
                    <button style={{ ...styles.btnGhost, padding: "6px 12px", fontSize: 12 }} onClick={() => setStatus(a.id, "Rejected")}>Reject</button>
                  </>
                )}
                {a.status === "Approved" && (
                  <button style={{ ...styles.btn, padding: "6px 12px", fontSize: 12 }} onClick={() => setStatus(a.id, "Scheduled")}>Mark Scheduled</button>
                )}
                {a.status === "Scheduled" && (
                  <button style={{ ...styles.btnGhost, padding: "6px 12px", fontSize: 12 }} onClick={() => setStatus(a.id, "Approved")}>Unschedule</button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function CalendarView({ calendar, setCalendar }) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [platform, setPlatform] = useState("LinkedIn");
  const [text, setText] = useState("");
  const [monthFilter, setMonthFilter] = useState(() => new Date().toISOString().slice(0, 7));

  const add = () => {
    if (!date || !text) return;
    setCalendar([...calendar, { id: Date.now(), date, time, platform, text }]);
    setText("");
    setTime("");
  };

  const remove = (id) => {
    const entry = calendar.find((c) => c.id === id);
    setCalendar(calendar.filter((c) => c.id !== id));
    if (entry && entry._campaignId && typeof fetch === "function") {
      fetch(`/api/studio/calendar/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    }
  };

  const visible = monthFilter ? calendar.filter((c) => (c.date || "").startsWith(monthFilter)) : calendar;

  const grouped = visible.reduce((acc, c) => {
    (acc[c.date] = acc[c.date] || []).push(c);
    return acc;
  }, {});
  const sortedDates = Object.keys(grouped).sort();

  const exportCSV = () => {
    if (!visible.length) return;
    const rows = visible
      .slice()
      .sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || ""))
      .map((c) => [c.text || "", c.platform || "", c.date || "", c.time || "", "Scheduled"]);
    const tag = monthFilter || "all";
    downloadCSV(`ghl-calendar-${tag}.csv`, ["Post Content", "Platform", "Scheduled Date", "Scheduled Time", "Status"], rows);
  };

  return (
    <div>
      <SectionHeader
        title="Content Calendar"
        subtitle="Plot every piece against the dates that matter."
        actions={<Button ghost onClick={exportCSV} style={{ opacity: visible.length ? 1 : 0.5 }}>Export to GHL CSV ({visible.length})</Button>}
      />
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Date"><input style={styles.input} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Time"><input style={styles.input} type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        </div>
        <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
        <Field label="Post"><textarea style={styles.textarea} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Button onClick={add}>Add to Calendar</Button>
      </div>
      <div style={styles.card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 12, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>Scheduled · {monthFilter || "All"} ({visible.length})</h3>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input style={{ ...styles.input, width: 160 }} type="month" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} />
            {monthFilter && <button style={{ ...styles.btnGhost, padding: "6px 10px", fontSize: 11 }} onClick={() => setMonthFilter("")}>Show all</button>}
          </div>
        </div>
        {sortedDates.length === 0 ? (
          <div style={{ color: COLORS.muted, fontSize: 13 }}>No items planned for this month.</div>
        ) : (
          sortedDates.map((d) => (
            <div key={d} style={{ marginBottom: 16 }}>
              <div style={{ color: COLORS.teal, fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>{d}</div>
              {grouped[d].map((c) => (
                <div key={c.id} style={{ background: COLORS.cardAlt, padding: 12, borderRadius: 8, marginBottom: 8, display: "flex", justifyContent: "space-between", gap: 12 }}>
                  <div style={{ flex: 1 }}>
                    <span style={styles.pill}>{c.platform}</span>
                    {c.time && <span style={{ fontSize: 12, color: COLORS.muted, marginLeft: 6 }}>{c.time}</span>}
                    <div style={{ fontSize: 13, marginTop: 6, whiteSpace: "pre-wrap" }}>{c.text}</div>
                  </div>
                  <button style={{ ...styles.btnGhost, padding: "4px 10px", fontSize: 11, height: "fit-content" }} onClick={() => remove(c.id)}>×</button>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function Scheduling({ apiKey }) {
  const [content, setContent] = useState("");
  const [audience, setAudience] = useState("");
  const [tz, setTz] = useState("America/New_York");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are a social media scheduling expert who reasons about audience time-zones and platform behavior.";
      const prompt = `Recommend the optimal posting time for this content.

Audience: ${audience}
Time zone: ${tz}

For each of Instagram, Facebook, LinkedIn, TikTok, YouTube Shorts, X/Twitter, Threads and Pinterest return:
- Best day(s) of week
- Best window of time
- Reasoning (one line)

Then provide a 7-day rotation schedule with specific times.

CONTENT:
${content}`;
      const txt = await callClaude(apiKey, sys, prompt, 2000);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Scheduling" subtitle="Recommend optimal posting times by audience." />
      <div style={styles.card}>
        <Field label="Content"><textarea style={styles.textarea} value={content} onChange={(e) => setContent(e.target.value)} /></Field>
        <div style={styles.row}>
          <Field label="Primary audience"><input style={styles.input} value={audience} onChange={(e) => setAudience(e.target.value)} /></Field>
          <Field label="Time zone"><input style={styles.input} value={tz} onChange={(e) => setTz(e.target.value)} /></Field>
        </div>
        <Button onClick={run} loading={loading}>Recommend Times</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function PerformanceTracker({ tracking, setTracking }) {
  const [label, setLabel] = useState("");
  const [platform, setPlatform] = useState("LinkedIn");
  const [impressions, setImpressions] = useState("");
  const [eng, setEng] = useState("");

  const add = () => {
    if (!label) return;
    setTracking([...tracking, { id: Date.now(), label, platform, impressions: Number(impressions) || 0, eng: Number(eng) || 0, date: new Date().toISOString().slice(0, 10) }]);
    setLabel("");
    setImpressions("");
    setEng("");
  };

  const remove = (id) => setTracking(tracking.filter((t) => t.id !== id));

  const total = tracking.reduce((a, t) => a + t.impressions, 0);
  const engTotal = tracking.reduce((a, t) => a + t.eng, 0);
  const engRate = total ? ((engTotal / total) * 100).toFixed(2) : "0.00";

  return (
    <div>
      <SectionHeader title="Performance Tracker" subtitle="Log results and watch the engagement rate move." />
      <div style={styles.statGrid}>
        <div style={styles.stat}><div style={styles.statLabel}>Posts Tracked</div><div style={styles.statValue}>{tracking.length}</div></div>
        <div style={styles.stat}><div style={styles.statLabel}>Total Impressions</div><div style={styles.statValue}>{total.toLocaleString()}</div></div>
        <div style={styles.stat}><div style={styles.statLabel}>Total Engagements</div><div style={styles.statValue}>{engTotal.toLocaleString()}</div></div>
        <div style={styles.stat}><div style={styles.statLabel}>Engagement Rate</div><div style={styles.statValue}>{engRate}%</div></div>
      </div>
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Post label"><input style={styles.input} value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
          <Field label="Platform"><Select value={platform} onChange={setPlatform} options={PLATFORMS} /></Field>
        </div>
        <div style={styles.row}>
          <Field label="Impressions"><input style={styles.input} type="number" value={impressions} onChange={(e) => setImpressions(e.target.value)} /></Field>
          <Field label="Engagements"><input style={styles.input} type="number" value={eng} onChange={(e) => setEng(e.target.value)} /></Field>
        </div>
        <Button onClick={add}>Log Entry</Button>
      </div>
      <div style={styles.card}>
        <h3 style={{ marginTop: 0 }}>Entries</h3>
        {tracking.length === 0 ? (
          <div style={{ color: COLORS.muted, fontSize: 13 }}>No data yet.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 460 }}>
            <thead>
              <tr style={{ textAlign: "left", color: COLORS.muted }}>
                <th style={{ padding: "8px 4px" }}>Date</th>
                <th>Label</th>
                <th>Platform</th>
                <th>Impr.</th>
                <th>Eng.</th>
                <th>Rate</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {tracking.map((t) => (
                <tr key={t.id} style={{ borderTop: `1px solid ${COLORS.border}` }}>
                  <td style={{ padding: "8px 4px" }}>{t.date}</td>
                  <td>{t.label}</td>
                  <td>{t.platform}</td>
                  <td>{t.impressions.toLocaleString()}</td>
                  <td>{t.eng.toLocaleString()}</td>
                  <td>{t.impressions ? ((t.eng / t.impressions) * 100).toFixed(2) : "0.00"}%</td>
                  <td><button style={{ ...styles.btnGhost, padding: "4px 8px", fontSize: 11 }} onClick={() => remove(t.id)}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
}

function WeeklyDigest({ apiKey, tracking }) {
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are a marketing analyst writing a candid weekly digest for an agency lead.";
      const summary = tracking.length
        ? tracking.map((t) => `${t.date} · ${t.platform} · "${t.label}" — ${t.impressions} impr · ${t.eng} eng`).join("\n")
        : "No tracking data logged this week.";
      const prompt = `Write a sharp weekly performance digest.

Performance data:
${summary}

Deliver:
1. Headline takeaway (one sentence)
2. Top 3 wins
3. Top 2 misses
4. Pattern observed
5. 3 specific recommendations for next week`;
      const txt = await callClaude(apiKey, sys, prompt, 2000);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Weekly Digest" subtitle="An honest weekly readout for the team." />
      <div style={styles.card}>
        <p style={{ color: COLORS.muted, fontSize: 13, marginTop: 0 }}>Generates a digest from your Performance Tracker entries.</p>
        <Button onClick={run} loading={loading}>Generate Weekly Digest</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function SavedLibrary({ library, setLibrary, clients, imageStudioUrl, onMakeImage }) {
  const [filter, setFilter] = useState("All");
  const filtered = filter === "All" ? library : library.filter((l) => l.platform === filter);
  const clientFor = (item) => (clients || []).find((c) => c.id === item.clientId) || null;

  return (
    <div>
      <SectionHeader title="Saved Library" subtitle="Your reusable archive of generated content." />
      <div style={styles.card}>
        <Field label="Filter by platform"><Select value={filter} onChange={setFilter} options={["All", ...PLATFORMS]} /></Field>
        {filtered.length === 0 ? (
          <div style={{ color: COLORS.muted, fontSize: 13 }}>Nothing saved yet. Generate something and click Save.</div>
        ) : (
          <>
            {filtered.map((it, i) => {
              const itemClient = clientFor(it);
              const href = imageStudioLink(imageStudioUrl, it, itemClient);
              return (
                <div key={i} style={{ background: COLORS.cardAlt, padding: 14, borderRadius: 8, marginBottom: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
                    <div>
                      <span style={styles.pill}>{it.platform}</span>
                      <span style={{ fontSize: 12, color: COLORS.muted, marginLeft: 8 }}>{it.savedAt?.slice(0, 10)}</span>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      {href ? (
                        <a href={href} target="_blank" rel="noreferrer" style={{ ...styles.btn, padding: "4px 10px", fontSize: 11, textDecoration: "none" }}>Make the image</a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onMakeImage && onMakeImage(it, itemClient)}
                          style={{ ...styles.btn, padding: "4px 10px", fontSize: 11 }}
                        >
                          Make the image
                        </button>
                      )}
                      <button style={{ ...styles.btnGhost, padding: "4px 10px", fontSize: 11 }} onClick={() => setLibrary(library.filter((_, idx) => library.indexOf(it) !== idx))}>Delete</button>
                    </div>
                  </div>
                  <div style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{it.text}</div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

function ResultsLogs({ library, setLibrary, tracking, setTracking, blogs, calendar, setCalendar, clients, imageStudioUrl, setActive, images, onDeleteImage, onMakeImage }) {
  const [tab, setTab] = useState("outputs");
  const imgList = Array.isArray(images) ? images : [];
  const tabs = [
    { id: "outputs", label: `Saved Outputs (${library.length})` },
    { id: "images", label: `Generated Images (${imgList.length})` },
    { id: "performance", label: `Performance Log (${tracking.length})` },
    { id: "articles", label: `Blog History (${(blogs || []).length})` },
    { id: "calendar", label: `Content Calendar (${calendar.length})` },
  ];

  return (
    <div>
      <SectionHeader
        title="Results & Logs"
        subtitle="Unified view of your saved studio outputs, generated z-image assets, performance entries, article drafts, and scheduled calendar items."
        actions={
          <Button ghost onClick={() => setActive("generator")}>
            Create New Post
          </Button>
        }
      />
      <div style={{ background: "rgba(0,212,176,0.08)", border: "1px solid rgba(0,212,176,0.3)", borderRadius: 10, padding: "12px 14px", marginBottom: 16, fontSize: 13, color: "#dbeafe", lineHeight: 1.5 }}>
        <strong>Output &amp; History Surface:</strong> Displays studio text outputs, generated fleet images, and performance logs synced to server storage.
      </div>
      <div style={styles.statGrid}>
        <div style={styles.stat}>
          <div style={styles.statLabel}>Saved Outputs</div>
          <div style={styles.statValue}>{library.length}</div>
        </div>
        <div style={styles.stat}>
          <div style={styles.statLabel}>Generated Images</div>
          <div style={styles.statValue}>{imgList.length}</div>
        </div>
        <div style={styles.stat}>
          <div style={styles.statLabel}>Performance Entries</div>
          <div style={styles.statValue}>{tracking.length}</div>
        </div>
        <div style={styles.stat}>
          <div style={styles.statLabel}>Saved Articles</div>
          <div style={styles.statValue}>{(blogs || []).length}</div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 6, borderBottom: `1px solid ${COLORS.border}`, marginBottom: 20, flexWrap: "wrap" }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            style={{
              background: "transparent",
              border: "none",
              color: tab === t.id ? COLORS.teal : COLORS.white,
              padding: "10px 14px",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 600,
              borderBottom: tab === t.id ? `2px solid ${COLORS.teal}` : "2px solid transparent",
              marginBottom: -1,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "outputs" && (
        <SavedLibrary library={library} setLibrary={setLibrary} clients={clients} imageStudioUrl={imageStudioUrl} onMakeImage={onMakeImage} />
      )}
      {tab === "images" && (
        <div style={styles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Generated Fleet Images ({imgList.length})</h3>
            <Button ghost onClick={() => setActive("image-studio")}>Open Image Generation</Button>
          </div>
          {imgList.length === 0 ? (
            <div style={{ color: COLORS.muted, fontSize: 13 }}>No images rendered yet. Open Image Generation to create visuals on owned z-image GPUs.</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 14 }}>
              {imgList.map((img) => {
                const opLabel = img.operation === "upscale"
                  ? "Enhanced / Upscaled"
                  : img.operation === "img2img"
                  ? "AI Refresh"
                  : "Generated";
                return (
                  <div key={img.id} data-testid={`results-image-${img.id}`} style={{ background: COLORS.cardAlt, border: `1px solid ${COLORS.border}`, borderRadius: 10, overflow: "hidden", display: "flex", flexDirection: "column" }}>
                    <a href={img.imageUrl} target="_blank" rel="noreferrer">
                      <img src={img.imageUrl} alt={img.subject || "Generated fleet visual"} style={{ width: "100%", height: 180, objectFit: "cover", display: "block", background: COLORS.bg }} />
                    </a>
                    <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 5, flex: 1 }}>
                      <div>
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: img.operation === "upscale" ? "#3BE0A6" : img.operation === "img2img" ? COLORS.teal : COLORS.muted, border: `1px solid ${COLORS.border}`, borderRadius: 999, padding: "1px 7px" }}>
                          {opLabel}
                        </span>
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: COLORS.white, overflowWrap: "anywhere" }}>{(img.subject || "Rendered visual").slice(0, 80)}</div>
                      <div style={{ fontSize: 11.5, color: COLORS.muted }}>
                        Lane: {img.lane} · {img.sourceWidth && img.sourceHeight ? `${img.sourceWidth}×${img.sourceHeight} → ` : ""}{img.width}×{img.height} · {img.latencyMs ? `${(img.latencyMs / 1000).toFixed(1)}s` : ""}
                      </div>
                      <div style={{ fontSize: 11, color: COLORS.muted }}>
                        {img.model || img.templateId} · {img.createdAt ? img.createdAt.slice(0, 10) : ""}
                      </div>
                      <div style={{ display: "flex", gap: 8, marginTop: "auto", paddingTop: 6 }}>
                        <a href={img.imageUrl} download={`${img.id}.png`} style={{ ...styles.btnGhost, padding: "4px 10px", fontSize: 11, textDecoration: "none" }}>Download</a>
                        {onDeleteImage && (
                          <button type="button" onClick={() => onDeleteImage(img.id)} style={{ ...styles.btnGhost, padding: "4px 10px", fontSize: 11 }}>Delete</button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {tab === "performance" && (
        <PerformanceTracker tracking={tracking} setTracking={setTracking} />
      )}
      {tab === "articles" && (
        <div style={styles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Saved Articles &amp; SEO Briefs</h3>
            <Button ghost onClick={() => setActive("blog")}>Open Articles / Blog Writer</Button>
          </div>
          {(!blogs || blogs.length === 0) ? (
            <div style={{ color: COLORS.muted, fontSize: 13 }}>No articles or SEO briefs saved yet. Generate one in Articles / Blog Writer to see it here.</div>
          ) : (
            [...blogs].reverse().map((b, idx) => (
              <div key={b.id || idx} style={{ background: COLORS.cardAlt, padding: 14, borderRadius: 8, marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 6 }}>
                  <strong>{b.title || b.topic || "Untitled Draft"}</strong>
                  <div>
                    <span style={styles.pill}>{b.type || "blog"}</span>
                    {b.savedAt && <span style={{ fontSize: 12, color: COLORS.muted }}>{b.savedAt.slice(0, 10)}</span>}
                  </div>
                </div>
                <div style={{ fontSize: 13, color: COLORS.muted, whiteSpace: "pre-wrap" }}>{(b.content || "").slice(0, 260)}{(b.content || "").length > 260 ? "…" : ""}</div>
              </div>
            ))
          )}
        </div>
      )}
      {tab === "calendar" && (
        <CalendarView calendar={calendar} setCalendar={setCalendar} />
      )}
    </div>
  );
}

const DEFAULT_TEMPLATES = [
  { name: "Founder Insight", body: "I used to think X. Then [event] happened. Now I believe Y. Here's what changed my mind: [3 points]. Takeaway: [insight]." },
  { name: "Hot Take", body: "Unpopular opinion: [statement]. Most people [common belief]. But here's the data / story: [evidence]. The lesson: [insight]." },
  { name: "Case Study Mini", body: "How we [outcome] in [timeframe]: 1) Problem: 2) Approach: 3) Result: Lesson others can steal:" },
  { name: "Listicle Hook", body: "[N] things I wish I'd known about [topic]: 1. ... 2. ... [N]. ... Save this if you're [audience]." },
];

function Templates({ templates, setTemplates }) {
  const [name, setName] = useState("");
  const [body, setBody] = useState("");

  const add = () => {
    if (!name || !body) return;
    setTemplates([...templates, { name, body }]);
    setName("");
    setBody("");
  };
  const remove = (i) => setTemplates(templates.filter((_, idx) => idx !== i));

  return (
    <div>
      <SectionHeader title="Templates" subtitle="Reusable post skeletons you can fill in fast." />
      <div style={styles.card}>
        <Field label="Template name"><input style={styles.input} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Body"><textarea style={styles.textarea} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        <Button onClick={add}>Add Template</Button>
      </div>
      <div style={styles.card}>
        <h3 style={{ marginTop: 0 }}>Library</h3>
        {templates.map((t, i) => (
          <div key={i} style={{ background: COLORS.cardAlt, padding: 14, borderRadius: 8, marginBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontWeight: 600 }}>{t.name}</div>
              <button style={{ ...styles.btnGhost, padding: "4px 10px", fontSize: 11 }} onClick={() => remove(i)}>×</button>
            </div>
            <div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: COLORS.white }}>{t.body}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function VoiceTrainer({ apiKey, voice, setVoice }) {
  const [samples, setSamples] = useState(voice.samples || "");
  const [out, setOut] = useState(voice.profile || "");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [testPrompt, setTestPrompt] = useState("");
  const [testOut, setTestOut] = useState("");

  const train = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = "You are a linguist who profiles writing voice. You produce reusable, exact voice fingerprints.";
      const prompt = `Analyze the writing samples below and produce a portable VOICE PROFILE another writer could follow.

Include:
1. Sentence rhythm and length tendencies
2. Lexical signatures (favorite words/phrases)
3. Punctuation habits
4. Argument structure
5. Energy / tone descriptors (5 adjectives)
6. Two "do" examples and two "don't" examples
7. A 200-word style guide section that could be pasted into any prompt

SAMPLES (separated by ---):
${samples}`;
      const txt = await callClaude(apiKey, sys, prompt, 3000);
      setOut(txt);
      setVoice({ samples, profile: txt });
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  const test = async () => {
    setLoading(true);
    setErr("");
    try {
      const sys = `You write in this exact voice profile. Follow it precisely.\n\nVOICE PROFILE:\n${out}`;
      const txt = await callClaude(apiKey, sys, `Write a short social post about: ${testPrompt}`, 1500);
      setTestOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  return (
    <div>
      <SectionHeader title="Voice Trainer" subtitle="Lock in a portable voice profile from real samples." />
      <div style={styles.card}>
        <Field label="Paste 3-5 writing samples (separated with ---)">
          <div style={{ marginBottom: 8 }}>
            <DocUploader onText={(t) => setSamples(samples ? `${samples}\n---\n${t}` : t)} label="Upload Sample Doc" />
          </div>
          <textarea style={{ ...styles.textarea, minHeight: 200 }} value={samples} onChange={(e) => setSamples(e.target.value)} />
        </Field>
        <Button onClick={train} loading={loading}>Train Voice Profile</Button>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>
      {out && (
        <>
          <Output text={out} />
          <div style={styles.card}>
            <h3 style={{ marginTop: 0 }}>Test the Voice</h3>
            <Field label="Topic"><input style={styles.input} value={testPrompt} onChange={(e) => setTestPrompt(e.target.value)} placeholder="What to write a post about" /></Field>
            <Button onClick={test} loading={loading}>Write in This Voice</Button>
            {testOut && <div style={{ marginTop: 14 }}><Output text={testOut} /></div>}
          </div>
        </>
      )}
    </div>
  );
}

// ============ BLOG STUDIO ============

const BLOG_TONES = ["Professional", "Conversational", "Educational", "Authoritative", "Friendly"];
const BLOG_TYPES = ["How-To Guide", "Listicle", "Opinion", "Case Study", "Educational", "SEO-Focused"];
const BLOG_LENGTHS = [
  { label: "Short (500 words)", words: 500 },
  { label: "Medium (1000 words)", words: 1000 },
  { label: "Long (2000 words)", words: 2000 },
];
const BLOG_STATUSES = ["Idea", "Outline", "Draft", "Review", "Published"];
const BLOG_SOCIAL_PLATFORMS = [
  { key: "INSTAGRAM", label: "Instagram", csv: "Instagram" },
  { key: "LINKEDIN", label: "LinkedIn", csv: "LinkedIn" },
  { key: "TWITTER", label: "X/Twitter Thread", csv: "X/Twitter" },
  { key: "FACEBOOK", label: "Facebook", csv: "Facebook" },
  { key: "TIKTOK", label: "TikTok Hook", csv: "TikTok" },
  { key: "YOUTUBE", label: "YouTube Shorts", csv: "YouTube Shorts" },
  { key: "THREADS", label: "Threads", csv: "Threads" },
  { key: "PINTEREST", label: "Pinterest", csv: "Pinterest" },
];

function extractTag(text, tag) {
  if (!text) return "";
  const re = new RegExp(`\\[${tag}\\]([\\s\\S]*?)\\[\\/${tag}\\]`);
  const m = text.match(re);
  return m ? m[1].trim() : "";
}

function blogStatusColor(s) {
  if (s === "Published") return COLORS.good;
  if (s === "Draft") return COLORS.teal;
  if (s === "Review") return COLORS.danger;
  if (s === "Outline") return COLORS.warn;
  return COLORS.muted;
}

function downloadTXT(filename, content) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text);
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); } catch {}
  document.body.removeChild(ta);
  return Promise.resolve();
}

function BlogGeneratorTab({ apiKey, activeClient, blogs, setBlogs, onBlogGenerated, voice }) {
  const [topic, setTopic] = useState("");
  const [keyword, setKeyword] = useState("");
  const [audience, setAudience] = useState(activeClient?.targetAudience || "");
  const [business, setBusiness] = useState(activeClient?.businessName || "");
  const [tone, setTone] = useState("Professional");
  const [blogType, setBlogType] = useState("How-To Guide");
  const [lengthLabel, setLengthLabel] = useState(BLOG_LENGTHS[1].label);
  const [raw, setRaw] = useState("");
  const [read, setRead] = useState("");
  const [rating, setRating] = useState(null);
  const [rewritten, setRewritten] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (activeClient) {
      setBusiness((b) => b || activeClient.businessName || "");
      setAudience((a) => a || activeClient.targetAudience || "");
    }
  }, [activeClient]);

  const lengthWords = (BLOG_LENGTHS.find((l) => l.label === lengthLabel) || BLOG_LENGTHS[1]).words;

  const run = async () => {
    setLoading(true);
    setErr("");
    setRaw("");
    setRead("");
    setRating(null);
    try {
      const facts = clientFactBlock({
        client: activeClient,
        brief: { brand: business, audience, tone, objective: activeClient?.goal, constraints: activeClient?.notes },
        voice,
      });
      const result = await writeFromAudience({
        apiKey,
        facts,
        goal: activeClient?.goal,
        maxTokens: 6000,
        task: `Write a complete, polished ${blogType} blog post.

Topic: ${topic}
Target Keyword: ${keyword}
Approximate length: ${lengthWords} words

Structure the post with:
- A single H1 title using "# "
- The answer in the first two paragraphs
- Multiple H2 sections using "## " built from this client's world
- A clear conclusion
- Mention the offer once, near the end, only when the job is leads and sales and an offer is on file

After the blog, return SEO metadata using these EXACT markers:

[META_TITLE]
SEO meta title (max 60 characters, includes the target keyword)
[/META_TITLE]

[META_DESCRIPTION]
SEO meta description (max 155 characters, compelling, includes the keyword)
[/META_DESCRIPTION]

[TAGS]
exactly 5 comma-separated tags relevant for content tagging and search
[/TAGS]

Return ONLY the blog (in markdown) followed by the three tagged metadata blocks. No preamble.`,
      });
      setRead(result.read);
      setRating(result.rating);
      setRewritten(result.rewritten);
      setRaw(result.draft);
      const blog = result.draft.split(/\[META_TITLE\]/)[0].trim();
      if (onBlogGenerated && blog) onBlogGenerated(blog);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  const blogPart = raw ? raw.split(/\[META_TITLE\]/)[0].trim() : "";
  const metaTitle = extractTag(raw, "META_TITLE");
  const metaDesc = extractTag(raw, "META_DESCRIPTION");
  const tags = extractTag(raw, "TAGS");

  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 1500); };

  const copyFull = async () => { await copyToClipboard(blogPart); flash("Blog post copied"); };
  const copyMeta = async () => {
    await copyToClipboard(`Meta Title: ${metaTitle}\nMeta Description: ${metaDesc}\nTags: ${tags}`);
    flash("Meta copied");
  };

  const saveBlog = () => {
    if (!blogPart) return;
    const titleMatch = blogPart.match(/^#\s+(.+)$/m);
    setBlogs([
      ...blogs,
      {
        id: uid(),
        type: "blog",
        title: titleMatch ? titleMatch[1] : (topic || "Untitled"),
        content: blogPart,
        metaTitle,
        metaDescription: metaDesc,
        tags,
        topic,
        keyword,
        audience,
        business,
        tone,
        blogType,
        length: lengthLabel,
        clientId: activeClient?.id || null,
        savedAt: new Date().toISOString(),
      },
    ]);
    flash("Saved to library");
  };

  const safeSlug = () => (topic || "blog").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "blog";
  const today = () => new Date().toISOString().slice(0, 10);

  const downloadTxt = () => {
    if (!blogPart) return;
    downloadTXT(`${safeSlug()}-${today()}.txt`, blogPart);
  };

  const downloadDocxReady = () => {
    if (!blogPart) return;
    const lines = blogPart.split("\n");
    const formatted = [];
    for (const line of lines) {
      const h1 = line.match(/^#\s+(.+)$/);
      const h2 = line.match(/^##\s+(.+)$/);
      const h3 = line.match(/^###\s+(.+)$/);
      if (h1) {
        formatted.push(h1[1].toUpperCase());
        formatted.push("=".repeat(Math.min(h1[1].length, 80)));
      } else if (h2) {
        formatted.push("");
        formatted.push(h2[1].toUpperCase());
        formatted.push("-".repeat(Math.min(h2[1].length, 80)));
      } else if (h3) {
        formatted.push("");
        formatted.push(h3[1]);
        formatted.push("");
      } else {
        const cleaned = line
          .replace(/\*\*(.+?)\*\*/g, "$1")
          .replace(/__(.+?)__/g, "$1")
          .replace(/\*(.+?)\*/g, "$1")
          .replace(/_(.+?)_/g, "$1")
          .replace(/`(.+?)`/g, "$1")
          .replace(/^\s*[-*]\s+/, "• ");
        formatted.push(cleaned);
      }
    }
    downloadTXT(`${safeSlug()}-${today()}-docx.txt`, formatted.join("\n"));
  };

  const downloadMetaTxt = () => {
    if (!metaTitle && !metaDesc && !tags) return;
    const body = `Meta Title: ${metaTitle || ""}\nMeta Description: ${metaDesc || ""}\nTags: ${tags || ""}\n`;
    downloadTXT(`${safeSlug()}-${today()}-meta.txt`, body);
  };

  return (
    <div>
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Topic">
            <input style={styles.input} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. the founder's guide to retention" />
          </Field>
          <Field label="Target Keyword">
            <input style={styles.input} value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="e.g. customer retention strategies" />
          </Field>
        </div>
        <div style={styles.row}>
          <Field label="Audience">
            <input style={styles.input} value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="e.g. B2B founders, 30-50" />
          </Field>
          <Field label="Business Name">
            <input style={styles.input} value={business} onChange={(e) => setBusiness(e.target.value)} placeholder="Acme Inc." />
          </Field>
        </div>
        <div style={styles.row}>
          <Field label="Tone"><Select value={tone} onChange={setTone} options={BLOG_TONES} /></Field>
          <Field label="Blog Type"><Select value={blogType} onChange={setBlogType} options={BLOG_TYPES} /></Field>
        </div>
        <Field label="Length"><Select value={lengthLabel} onChange={setLengthLabel} options={BLOG_LENGTHS.map((l) => l.label)} /></Field>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Button onClick={run} loading={loading}>Generate Blog Post</Button>
          {blogPart && !loading && <Button ghost onClick={run}>Regenerate</Button>}
        </div>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>

      {loading && <Output loading={true} />}
      <AudienceRead text={read} />
      <DraftScore rating={rating} rewritten={rewritten} />

      {!loading && blogPart && (
        <>
          <div style={styles.card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 10 }}>
              <h3 style={{ margin: 0 }}>Blog Post</h3>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button ghost onClick={copyFull}>Copy Full Post</Button>
                <Button ghost onClick={saveBlog}>Save to Library</Button>
                <Button ghost onClick={downloadTxt}>Download as TXT</Button>
                <Button ghost onClick={downloadDocxReady}>Download as DOCX-ready TXT</Button>
              </div>
            </div>
            <div style={styles.output}>{blogPart}</div>
          </div>

          {(metaTitle || metaDesc || tags) && (
            <div style={styles.card}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 10 }}>
                <h3 style={{ margin: 0 }}>SEO Metadata</h3>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Button ghost onClick={copyMeta}>Copy Meta</Button>
                  <Button ghost onClick={downloadMetaTxt}>Download Meta as TXT</Button>
                </div>
              </div>
              <Field label="Meta Title">
                <div style={{ ...styles.output, maxHeight: "none", padding: 12 }}>{metaTitle || "—"}</div>
              </Field>
              <Field label="Meta Description">
                <div style={{ ...styles.output, maxHeight: "none", padding: 12 }}>{metaDesc || "—"}</div>
              </Field>
              <Field label="Suggested Tags">
                {tags ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {tags.split(",").map((t, i) => (
                      <span key={i} style={styles.pill}>{t.trim()}</span>
                    ))}
                  </div>
                ) : (
                  <div style={{ color: COLORS.muted, fontSize: 13 }}>—</div>
                )}
              </Field>
            </div>
          )}

          {msg && <div style={{ color: COLORS.teal, fontSize: 12 }}>{msg}</div>}
        </>
      )}
    </div>
  );
}

function BlogToSocialTab({ apiKey, lastBlog, library, setLibrary, client, voice }) {
  const [content, setContent] = useState("");
  const [raw, setRaw] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 1500); };

  const useLast = () => {
    if (lastBlog) setContent(lastBlog);
  };

  const run = async () => {
    if (!content.trim()) {
      setErr("Paste a blog post or click 'Use Last Generated Blog'.");
      return;
    }
    setLoading(true);
    setErr("");
    setRaw("");
    try {
      const facts = clientFactBlock({ client, voice });
      const sys = "You are an expert social media copywriter. Convert long-form content into platform-native posts. Use only the client facts you are given.";
      const prompt = `Given the blog post below, create platform-specific social posts.

CLIENT FACTS:
${facts}

Use EXACTLY these markers (nothing outside them):

[INSTAGRAM]
A polished Instagram caption with a strong opening hook, key takeaways, and 8-12 relevant hashtags at the end.
[/INSTAGRAM]

[LINKEDIN]
A LinkedIn post (180-250 words) for professionals, with clean line breaks and a thoughtful CTA.
[/LINKEDIN]

[TWITTER]
An X/Twitter thread of exactly 5 numbered tweets ("1/5" through "5/5"). Each under 280 characters. Hook → 3 insights → CTA.
[/TWITTER]

[FACEBOOK]
A Facebook post (100-180 words) — conversational, easy to read, with one clear CTA.
[/FACEBOOK]

[TIKTOK]
A TikTok video script. Start with a 3-second punchy hook, then 3 short scene beats, then a call-to-engage.
[/TIKTOK]

[YOUTUBE]
A YouTube Shorts concept: title, 30-45 second script with on-screen text cues and a hook in the first 2 seconds.
[/YOUTUBE]

[THREADS]
A Threads post (250-400 chars) — casual, conversational, ends with a question to drive replies.
[/THREADS]

[PINTEREST]
A Pinterest description (max 500 chars) optimized for search — keyword-rich, descriptive, no hashtags.
[/PINTEREST]

BLOG:
${content}`;
      const txt = await callClaude(apiKey, sys, prompt, 5000);
      setRaw(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  const parsed = BLOG_SOCIAL_PLATFORMS.map((p) => ({ ...p, text: extractTag(raw, p.key) }));
  const hasAny = parsed.some((p) => p.text);

  const copyOne = async (p) => { await copyToClipboard(p.text); flash(`${p.label} copied`); };

  const saveOne = (p) => {
    if (!p.text) return;
    setLibrary([
      ...library,
      {
        platform: p.csv,
        text: p.text,
        topic: "From blog post",
        savedAt: new Date().toISOString(),
      },
    ]);
    flash(`${p.label} saved`);
  };

  const exportAllCSV = () => {
    const rows = parsed.filter((p) => p.text).map((p) => [p.text, p.csv, "", "", "Draft"]);
    if (!rows.length) return;
    downloadCSV(
      `ghl-blog-social-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Post Content", "Platform", "Scheduled Date", "Scheduled Time", "Status"],
      rows
    );
  };

  const downloadOne = (p) => {
    if (!p.text) return;
    const slug = p.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    downloadTXT(`${slug}-${new Date().toISOString().slice(0, 10)}.txt`, p.text);
  };

  return (
    <div>
      <div style={styles.card}>
        <Field label="Blog content">
          <textarea
            style={{ ...styles.textarea, minHeight: 180 }}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Paste a blog post here, or click 'Use Last Generated Blog'."
          />
        </Field>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Button onClick={run} loading={loading}>Generate Social Posts</Button>
          {lastBlog && <Button ghost onClick={useLast}>Use Last Generated Blog</Button>}
        </div>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
      </div>

      {loading && <Output loading={true} />}

      {!loading && hasAny && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 10 }}>
            <div style={{ fontSize: 13, color: COLORS.muted }}>
              {parsed.filter((p) => p.text).length} platforms generated
            </div>
            <Button ghost onClick={exportAllCSV}>Download All as CSV</Button>
          </div>
          {parsed.map((p) => p.text && (
            <div key={p.key} style={styles.card}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 10, flexWrap: "wrap" }}>
                <span style={styles.pill}>{p.label}</span>
                <div style={{ display: "flex", gap: 8 }}>
                  <button style={{ ...styles.btnGhost, padding: "6px 12px", fontSize: 12 }} onClick={() => copyOne(p)}>Copy</button>
                  <button style={{ ...styles.btnGhost, padding: "6px 12px", fontSize: 12 }} onClick={() => saveOne(p)}>Save</button>
                  <button style={{ ...styles.btnGhost, padding: "6px 12px", fontSize: 12 }} onClick={() => downloadOne(p)}>Download</button>
                </div>
              </div>
              <div style={{ whiteSpace: "pre-wrap", fontSize: 13.5, lineHeight: 1.6 }}>{p.text}</div>
            </div>
          ))}
          {msg && <div style={{ color: COLORS.teal, fontSize: 12 }}>{msg}</div>}
        </>
      )}
    </div>
  );
}

function SEOBriefTab({ apiKey, activeClient, blogs, setBlogs, voice }) {
  const [keyword, setKeyword] = useState("");
  const [industry, setIndustry] = useState(activeClient?.industry || "");
  const [audience, setAudience] = useState(activeClient?.targetAudience || "");
  const [competitor, setCompetitor] = useState("");
  const [out, setOut] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 1500); };

  const run = async () => {
    setLoading(true);
    setErr("");
    try {
      const facts = clientFactBlock({
        client: activeClient,
        brief: { audience, brand: activeClient?.businessName },
        voice,
      });
      const sys = "You are an SEO content strategist. Produce briefs that are specific, search-aligned, and immediately actionable for writers. Use only the client facts you are given.";
      const prompt = `Create a complete SEO content brief for the target keyword below.

Target Keyword: ${keyword}
Industry: ${industry}
${competitor ? `Competitor URL to consider: ${competitor}` : ""}

CLIENT FACTS:
${facts}

Deliver the brief with these sections (use clear bold headings):

1. SEARCH INTENT
   - Primary intent (informational / commercial / transactional / navigational) with reasoning
   - What the user is really trying to accomplish

2. RECOMMENDED H1
   - One strong H1 title

3. SUGGESTED H2 HEADINGS (exactly 8)
   - Numbered list of H2 section headings that fully cover the topic

4. RELATED KEYWORDS
   - 10-15 related / LSI keywords as a comma-separated list

5. RECOMMENDED WORD COUNT
   - A specific number with rationale

6. CONTENT ANGLE RECOMMENDATIONS
   - 3-5 unique angles that would outperform generic competitor coverage

7. META TITLE
   - Under 60 characters

8. META DESCRIPTION
   - Under 155 characters`;
      const txt = await callClaude(apiKey, sys, prompt, 3000);
      setOut(txt);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  };

  const copyBrief = async () => { await copyToClipboard(out); flash("SEO brief copied"); };

  const downloadBrief = () => {
    if (!out) return;
    const safe = (keyword || "seo-brief").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "seo-brief";
    downloadTXT(`${safe}-brief-${new Date().toISOString().slice(0, 10)}.txt`, out);
  };

  const saveBrief = () => {
    if (!out) return;
    setBlogs([
      ...blogs,
      {
        id: uid(),
        type: "seo_brief",
        keyword,
        industry,
        audience,
        competitor,
        content: out,
        clientId: activeClient?.id || null,
        savedAt: new Date().toISOString(),
      },
    ]);
    flash("Brief saved");
  };

  return (
    <div>
      <div style={styles.card}>
        <div style={styles.row}>
          <Field label="Target Keyword">
            <input style={styles.input} value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="e.g. customer retention strategies" />
          </Field>
          <Field label="Industry">
            <input style={styles.input} value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="e.g. B2B SaaS" />
          </Field>
        </div>
        <div style={styles.row}>
          <Field label="Audience">
            <input style={styles.input} value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="e.g. founders and growth leads" />
          </Field>
          <Field label="Competitor URL (optional)">
            <input style={styles.input} value={competitor} onChange={(e) => setCompetitor(e.target.value)} placeholder="https://competitor.com/post" />
          </Field>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Button onClick={run} loading={loading}>Generate SEO Brief</Button>
          {out && !loading && <Button ghost onClick={copyBrief}>Copy</Button>}
          {out && !loading && <Button ghost onClick={saveBrief}>Save</Button>}
          {out && !loading && <Button ghost onClick={downloadBrief}>Download Brief as TXT</Button>}
        </div>
        {err && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{err}</div>}
        {msg && <div style={{ color: COLORS.teal, marginTop: 10, fontSize: 12 }}>{msg}</div>}
      </div>
      <Output text={out} loading={loading} />
    </div>
  );
}

function BlogCalendarTab({ clients, activeClient, blogCalendar, setBlogCalendar }) {
  const [showForm, setShowForm] = useState(false);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [clientFilter, setClientFilter] = useState(activeClient?.id || "all");

  const [title, setTitle] = useState("");
  const [keyword, setKeyword] = useState("");
  const [formClientId, setFormClientId] = useState(activeClient?.id || (clients[0]?.id || ""));
  const [status, setStatus] = useState("Idea");
  const [date, setDate] = useState("");

  const reset = () => { setTitle(""); setKeyword(""); setStatus("Idea"); setDate(""); };

  const add = () => {
    if (!title.trim() || !date) return;
    setBlogCalendar([
      ...blogCalendar,
      { id: uid(), title: title.trim(), keyword: keyword.trim(), clientId: formClientId || null, status, date, createdAt: new Date().toISOString() },
    ]);
    reset();
    setShowForm(false);
  };

  const remove = (id) => setBlogCalendar(blogCalendar.filter((e) => e.id !== id));
  const updateStatus = (id, s) => setBlogCalendar(blogCalendar.map((e) => (e.id === id ? { ...e, status: s } : e)));

  const clientName = (id) => clients.find((c) => c.id === id)?.businessName || "—";

  const filtered = blogCalendar
    .filter((e) => (month ? (e.date || "").startsWith(month) : true))
    .filter((e) => (clientFilter === "all" ? true : e.clientId === clientFilter));

  const grouped = filtered.reduce((acc, e) => {
    (acc[e.date] = acc[e.date] || []).push(e);
    return acc;
  }, {});
  const sortedDates = Object.keys(grouped).sort();

  const exportCSV = () => {
    if (!filtered.length) return;
    const rows = filtered
      .slice()
      .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
      .map((e) => [e.title, e.keyword || "", clientName(e.clientId), e.status, e.date]);
    downloadCSV(
      `blog-calendar-${month || "all"}.csv`,
      ["Title", "Target Keyword", "Client", "Status", "Scheduled Date"],
      rows
    );
  };

  return (
    <div>
      <div style={styles.card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>Editorial Calendar</h3>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Button onClick={() => setShowForm((v) => !v)}>{showForm ? "Close" : "+ Add Blog Topic"}</Button>
            <Button ghost onClick={exportCSV} style={{ opacity: filtered.length ? 1 : 0.5 }}>Export Calendar as CSV</Button>
          </div>
        </div>

        {showForm && (
          <div style={{ background: COLORS.cardAlt, padding: 16, borderRadius: 8, marginBottom: 16 }}>
            <div style={styles.row}>
              <Field label="Title">
                <input style={styles.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Blog post title" />
              </Field>
              <Field label="Target Keyword">
                <input style={styles.input} value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="primary keyword" />
              </Field>
            </div>
            <div style={styles.row}>
              <Field label="Client">
                <select
                  style={styles.input}
                  value={formClientId}
                  onChange={(e) => setFormClientId(e.target.value)}
                >
                  {clients.length === 0 && <option value="">(no clients yet)</option>}
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>{c.businessName}</option>
                  ))}
                </select>
              </Field>
              <Field label="Status">
                <Select value={status} onChange={setStatus} options={BLOG_STATUSES} />
              </Field>
            </div>
            <Field label="Scheduled Date">
              <input style={styles.input} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <div style={{ display: "flex", gap: 10 }}>
              <Button onClick={add}>Save Topic</Button>
              <Button ghost onClick={() => { reset(); setShowForm(false); }}>Cancel</Button>
            </div>
          </div>
        )}

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input style={{ ...styles.input, width: 180 }} type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          {month && <button style={{ ...styles.btnGhost, padding: "6px 10px", fontSize: 11 }} onClick={() => setMonth("")}>All months</button>}
          <select
            style={{ ...styles.input, width: 220 }}
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
          >
            <option value="all">All clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.businessName}</option>
            ))}
          </select>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginLeft: "auto" }}>
            {BLOG_STATUSES.map((s) => (
              <span key={s} style={{ ...styles.pill, background: `${blogStatusColor(s)}22`, color: blogStatusColor(s) }}>{s}</span>
            ))}
          </div>
        </div>
      </div>

      <div style={styles.card}>
        <h3 style={{ marginTop: 0 }}>
          {month || "All months"} ({filtered.length})
        </h3>
        {sortedDates.length === 0 ? (
          <div style={{ color: COLORS.muted, fontSize: 13 }}>No blog topics planned. Click "+ Add Blog Topic" to get started.</div>
        ) : (
          sortedDates.map((d) => (
            <div key={d} style={{ marginBottom: 16 }}>
              <div style={{ color: COLORS.teal, fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>{d}</div>
              {grouped[d].map((e) => (
                <div
                  key={e.id}
                  style={{
                    background: COLORS.cardAlt,
                    padding: 14,
                    borderRadius: 8,
                    marginBottom: 8,
                    borderLeft: `3px solid ${blogStatusColor(e.status)}`,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 12,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
                      <span style={{ ...styles.pill, background: `${blogStatusColor(e.status)}22`, color: blogStatusColor(e.status) }}>{e.status}</span>
                      <span style={{ fontSize: 12, color: COLORS.muted }}>{clientName(e.clientId)}</span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: COLORS.white }}>{e.title}</div>
                    {e.keyword && <div style={{ fontSize: 12, color: COLORS.muted, marginTop: 4 }}>Keyword: {e.keyword}</div>}
                  </div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
                    <select
                      style={{ ...styles.input, width: 130, padding: "6px 10px", fontSize: 12 }}
                      value={e.status}
                      onChange={(ev) => updateStatus(e.id, ev.target.value)}
                    >
                      {BLOG_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                    <button style={{ ...styles.btnGhost, padding: "6px 10px", fontSize: 11 }} onClick={() => remove(e.id)}>×</button>
                  </div>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function BlogStudio({ apiKey, activeClient, clients, blogs, setBlogs, library, setLibrary, blogCalendar, setBlogCalendar, voice }) {
  const [tab, setTab] = useState("generator");
  const [lastBlog, setLastBlog] = useState(() => {
    const lastSaved = [...blogs].reverse().find((b) => b.type === "blog");
    return lastSaved?.content || "";
  });

  const tabs = [
    { id: "generator", label: "Blog Generator" },
    { id: "social", label: "Blog to Social" },
    { id: "seo", label: "SEO Brief" },
    { id: "calendar", label: "Blog Calendar" },
  ];

  return (
    <div>
      <SectionHeader
        title="Blog Studio"
        subtitle="Long-form content, social distribution, SEO briefs, and an editorial calendar."
      />
      <div style={{ display: "flex", gap: 4, borderBottom: `1px solid ${COLORS.border}`, marginBottom: 20, flexWrap: "wrap" }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              background: "transparent",
              border: "none",
              color: tab === t.id ? COLORS.teal : COLORS.white,
              padding: "10px 16px",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 600,
              borderBottom: tab === t.id ? `2px solid ${COLORS.teal}` : "2px solid transparent",
              marginBottom: -1,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "generator" && (
        <BlogGeneratorTab
          apiKey={apiKey}
          activeClient={activeClient}
          blogs={blogs}
          setBlogs={setBlogs}
          onBlogGenerated={setLastBlog}
          voice={voice}
        />
      )}
      {tab === "social" && (
        <BlogToSocialTab
          apiKey={apiKey}
          lastBlog={lastBlog}
          library={library}
          setLibrary={setLibrary}
          client={activeClient}
          voice={voice}
        />
      )}
      {tab === "seo" && (
        <SEOBriefTab
          apiKey={apiKey}
          activeClient={activeClient}
          blogs={blogs}
          setBlogs={setBlogs}
          voice={voice}
        />
      )}
      {tab === "calendar" && (
        <BlogCalendarTab
          clients={clients}
          activeClient={activeClient}
          blogCalendar={blogCalendar}
          setBlogCalendar={setBlogCalendar}
        />
      )}
    </div>
  );
}

// ============ CLIENTS ============

const EMPTY_CLIENT = {
  businessName: "",
  industry: "",
  location: "",
  website: "",
  targetAudience: "",
  brandVoice: "Professional",
  brandColors: "",
  goal: "Awareness",
  platforms: [],
  mainOffer: "",
  notes: "",
  whatTheyDo: "",
  whoItsFor: "",
  refuses: "",
  industryGripe: "",
  customerStory: "",
  messySample: "",
  voiceCard: "",
};

function ClientForm({ initial, onSave, onCancel, apiKey }) {
  const [c, setC] = useState(() => ({ ...EMPTY_CLIENT, ...(initial || {}) }));
  const [cardLoading, setCardLoading] = useState(false);
  const [cardErr, setCardErr] = useState("");
  const set = (k, v) => setC((prev) => ({ ...prev, [k]: v }));
  const buildVoiceCard = async () => {
    const answers = [c.whatTheyDo, c.whoItsFor, c.refuses, c.industryGripe, c.customerStory, c.messySample, c.targetAudience, c.mainOffer];
    if (!answers.some((value) => String(value || "").trim())) {
      setCardErr("Answer at least one question in plain words first.");
      return;
    }
    setCardLoading(true);
    setCardErr("");
    try {
      const card = await callClaude(apiKey, VOICE_CARD_SYSTEM, voiceCardPrompt(c), 1200);
      setC((prev) => ({ ...prev, voiceCard: card }));
    } catch (e) {
      setCardErr(e.message);
    }
    setCardLoading(false);
  };
  const togglePlatform = (p) => {
    setC((prev) => {
      const has = prev.platforms.includes(p);
      return { ...prev, platforms: has ? prev.platforms.filter((x) => x !== p) : [...prev.platforms, p] };
    });
  };
  const submit = () => {
    if (!c.businessName.trim()) return;
    onSave(c);
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(4,10,20,0.78)",
        zIndex: 50,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "60px 20px",
        overflowY: "auto",
      }}
      onClick={onCancel}
    >
      <div
        style={{
          background: COLORS.card,
          border: `1px solid ${COLORS.border}`,
          borderRadius: 14,
          padding: 26,
          width: "100%",
          maxWidth: 720,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>{initial?.id ? "Edit Client" : "Add New Client"}</h2>
          <button style={{ ...styles.btnGhost, padding: "4px 10px", fontSize: 12 }} onClick={onCancel}>×</button>
        </div>
        <div style={styles.row}>
          <Field label="Business Name *">
            <input style={styles.input} value={c.businessName} onChange={(e) => set("businessName", e.target.value)} placeholder="Acme Inc." />
          </Field>
          <Field label="Industry">
            <Select value={c.industry} onChange={(v) => set("industry", v)} options={INDUSTRIES} />
          </Field>
        </div>
        <div style={styles.row}>
          <Field label="Location">
            <input style={styles.input} value={c.location} onChange={(e) => set("location", e.target.value)} placeholder="Austin, TX" />
          </Field>
          <Field label="Website">
            <input style={styles.input} value={c.website} onChange={(e) => set("website", e.target.value)} placeholder="https://" />
          </Field>
        </div>
        <Field label="Target Audience">
          <textarea style={{ ...styles.textarea, minHeight: 70 }} value={c.targetAudience} onChange={(e) => set("targetAudience", e.target.value)} placeholder="Who they sell to, in plain words" />
        </Field>
        <div style={styles.row}>
          <Field label="Brand Voice">
            <Select value={c.brandVoice} onChange={(v) => set("brandVoice", v)} options={BRAND_VOICES} />
          </Field>
          <Field label="Goal">
            <Select value={c.goal} onChange={(v) => set("goal", v)} options={GOALS} />
          </Field>
        </div>
        <Field label="Brand Colors">
          <input style={styles.input} value={c.brandColors || ""} onChange={(e) => set("brandColors", e.target.value)} placeholder="navy #001122, cream #F5EFE3" />
        </Field>
        <Field label="Platforms">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {PLATFORMS.map((p) => {
              const checked = c.platforms.includes(p);
              return (
                <label
                  key={p}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 12px",
                    borderRadius: 99,
                    border: `1px solid ${checked ? COLORS.teal : COLORS.border}`,
                    background: checked ? "rgba(0,212,176,0.10)" : "transparent",
                    color: checked ? COLORS.teal : COLORS.white,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  <input type="checkbox" checked={checked} onChange={() => togglePlatform(p)} style={{ accentColor: COLORS.teal }} />
                  {p}
                </label>
              );
            })}
          </div>
        </Field>
        <Field label="Main Offer">
          <textarea style={{ ...styles.textarea, minHeight: 70 }} value={c.mainOffer} onChange={(e) => set("mainOffer", e.target.value)} placeholder="What they sell or the core promise" />
        </Field>
        <Field label="Notes">
          <textarea style={{ ...styles.textarea, minHeight: 70 }} value={c.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Compliance, banned words, mandatories, internal notes..." />
        </Field>
        <div style={{ borderTop: `1px solid ${COLORS.border}`, paddingTop: 16, marginTop: 4 }}>
          <h3 style={{ margin: "0 0 6px", fontSize: 16 }}>Voice, in their words</h3>
          <p style={{ color: COLORS.muted, fontSize: 13, marginTop: 0, lineHeight: 1.5 }}>
            Owners often cannot name their voice. Answer in plain words. The studio writes a voice card from the values it hears. Correct one line if it is wrong.
          </p>
          <Field label="What do you do?">
            <textarea style={{ ...styles.textarea, minHeight: 70 }} value={c.whatTheyDo} onChange={(e) => set("whatTheyDo", e.target.value)} placeholder="We run a weeknight dinner for independent cafes" />
          </Field>
          <Field label="Who is it for?">
            <textarea style={{ ...styles.textarea, minHeight: 70 }} value={c.whoItsFor} onChange={(e) => set("whoItsFor", e.target.value)} placeholder="Cafe owners who cook the food themselves" />
          </Field>
          <Field label="What do you refuse to do?">
            <textarea style={{ ...styles.textarea, minHeight: 70 }} value={c.refuses} onChange={(e) => set("refuses", e.target.value)} placeholder="We do not discount the food to fill seats" />
          </Field>
          <Field label="What bothers you about your industry?">
            <textarea style={{ ...styles.textarea, minHeight: 70 }} value={c.industryGripe} onChange={(e) => set("industryGripe", e.target.value)} placeholder="Everyone copies the same lunch special" />
          </Field>
          <Field label="One customer story, in your words">
            <textarea style={{ ...styles.textarea, minHeight: 70 }} value={c.customerStory} onChange={(e) => set("customerStory", e.target.value)} placeholder="A cafe owner told us Tuesday used to be empty" />
          </Field>
          <Field label="Paste a messy page or email (optional)">
            <textarea style={{ ...styles.textarea, minHeight: 90 }} value={c.messySample} onChange={(e) => set("messySample", e.target.value)} placeholder="Paste a rough about page, a text, or an email" />
          </Field>
          <Button onClick={buildVoiceCard} loading={cardLoading}>Build voice card</Button>
          {cardErr && <div style={{ color: COLORS.danger, marginTop: 12, fontSize: 13 }}>{cardErr}</div>}
          <Field label="Voice card">
            <textarea style={{ ...styles.textarea, minHeight: 140 }} value={c.voiceCard} onChange={(e) => set("voiceCard", e.target.value)} placeholder="The card appears here. Correct one line if it is wrong." />
          </Field>
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 6 }}>
          <Button ghost onClick={onCancel}>Cancel</Button>
          <Button onClick={submit}>{initial?.id ? "Save Changes" : "Create Client"}</Button>
        </div>
      </div>
    </div>
  );
}

function ClientCard({ client, contentCount, onOpen, onEdit, onArchive }) {
  const updated = client.updatedAt || client.createdAt;
  return (
    <div
      onClick={onOpen}
      style={{
        background: COLORS.card,
        border: `1px solid ${COLORS.border}`,
        borderRadius: 12,
        padding: 20,
        cursor: "pointer",
        transition: "border-color 0.15s, transform 0.15s",
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
      onMouseEnter={(e) => { e.currentTarget.style.borderColor = COLORS.teal; }}
      onMouseLeave={(e) => { e.currentTarget.style.borderColor = COLORS.border; }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.white, marginBottom: 2 }}>{client.businessName}</div>
          {client.industry && <div style={{ fontSize: 12, color: COLORS.muted }}>{client.industry}</div>}
        </div>
        {client.archived && <span style={{ ...styles.pill, background: "rgba(255,181,71,0.12)", color: COLORS.warn }}>Archived</span>}
      </div>
      {client.platforms?.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {client.platforms.map((p) => (
            <span key={p} style={{ ...styles.pill, marginRight: 0 }}>{p}</span>
          ))}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 12 }}>
        <div>
          <div style={{ color: COLORS.muted, textTransform: "uppercase", letterSpacing: 0.5, fontSize: 10, marginBottom: 2 }}>Voice</div>
          <div style={{ color: COLORS.white }}>{client.brandVoice || "—"}</div>
          {client.voiceCard ? <div style={{ fontSize: 11, color: COLORS.teal, marginTop: 4 }}>Voice card ready</div> : null}
        </div>
        <div>
          <div style={{ color: COLORS.muted, textTransform: "uppercase", letterSpacing: 0.5, fontSize: 10, marginBottom: 2 }}>Content</div>
          <div style={{ color: COLORS.teal, fontWeight: 600 }}>{contentCount} pieces</div>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 8, borderTop: `1px solid ${COLORS.border}` }}>
        <div style={{ fontSize: 11, color: COLORS.muted }}>
          Updated {updated ? new Date(updated).toLocaleDateString() : "—"}
        </div>
        <div style={{ display: "flex", gap: 6 }} onClick={(e) => e.stopPropagation()}>
          <button style={{ ...styles.btnGhost, padding: "4px 10px", fontSize: 11 }} onClick={onEdit}>Edit</button>
          <button style={{ ...styles.btnGhost, padding: "4px 10px", fontSize: 11 }} onClick={onArchive}>
            {client.archived ? "Restore" : "Archive"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ClientsDashboard({ clients, setClients, library, onOpenClient, apiKey, openNewForm, onClearOpenNewForm, onOpenDashboard }) {
  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(Boolean(openNewForm));
  const [editing, setEditing] = useState(null);
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    if (openNewForm) {
      setEditing(null);
      setShowForm(true);
      if (onClearOpenNewForm) onClearOpenNewForm();
    }
  }, [openNewForm, onClearOpenNewForm]);

  const countFor = (id) => library.filter((l) => l.clientId === id).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return clients
      .filter((c) => showArchived ? c.archived : !c.archived)
      .filter((c) => {
        if (!q) return true;
        return (
          (c.businessName || "").toLowerCase().includes(q) ||
          (c.industry || "").toLowerCase().includes(q) ||
          (c.brandVoice || "").toLowerCase().includes(q) ||
          (c.platforms || []).some((p) => p.toLowerCase().includes(q))
        );
      });
  }, [clients, query, showArchived]);

  const saveClient = (data) => {
    const now = new Date().toISOString();
    if (data.id) {
      setClients(clients.map((c) => (c.id === data.id ? { ...c, ...data, updatedAt: now } : c)));
    } else {
      setClients([...clients, { ...data, id: uid(), createdAt: now, updatedAt: now, archived: false }]);
    }
    setShowForm(false);
    setEditing(null);
  };

  const toggleArchive = (id) => {
    setClients(clients.map((c) => (c.id === id ? { ...c, archived: !c.archived, updatedAt: new Date().toISOString() } : c)));
  };

  const activeCount = clients.filter((c) => !c.archived).length;
  const archivedCount = clients.filter((c) => c.archived).length;
  const isEmpty = clients.length === 0;

  return (
    <div>
      <SectionHeader
        title="Clients"
        subtitle="Every brand you run content for, in one place."
        actions={
          <>
            {onOpenDashboard && <Button ghost onClick={onOpenDashboard}>Home / Dashboard</Button>}
            <Button onClick={() => { setEditing(null); setShowForm(true); }}>+ Add New Client</Button>
          </>
        }
      />

      {isEmpty ? (
        <div style={{ ...styles.card, textAlign: "center", padding: "60px 24px" }}>
          <div style={{ fontSize: 40, marginBottom: 12, opacity: 0.6 }}>◔</div>
          <h3 style={{ marginTop: 0, marginBottom: 8 }}>No clients yet</h3>
          <p style={{ color: COLORS.muted, fontSize: 14, marginBottom: 22, maxWidth: 420, margin: "0 auto 22px" }}>
            Add your first client to spin up a dedicated content workspace — brief, generator, calendar, and tracking, all scoped to them.
          </p>
          <Button onClick={() => { setEditing(null); setShowForm(true); }}>+ Add Your First Client</Button>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 10, marginBottom: 18, flexWrap: "wrap", alignItems: "center" }}>
            <input
              style={{ ...styles.input, flex: "1 1 240px", maxWidth: 360 }}
              placeholder="Search clients by name, industry, voice, or platform…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              style={{ ...styles.btnGhost, padding: "9px 14px", fontSize: 12 }}
              onClick={() => setShowArchived((v) => !v)}
            >
              {showArchived ? `Active (${activeCount})` : `Archived (${archivedCount})`}
            </button>
          </div>

          {filtered.length === 0 ? (
            <div style={{ ...styles.card, textAlign: "center", color: COLORS.muted, fontSize: 13 }}>
              No clients match.
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 16 }}>
              {filtered.map((c) => (
                <ClientCard
                  key={c.id}
                  client={c}
                  contentCount={countFor(c.id)}
                  onOpen={() => onOpenClient(c.id)}
                  onEdit={() => { setEditing(c); setShowForm(true); }}
                  onArchive={() => toggleArchive(c.id)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {showForm && (
        <>
          <ClientForm
            apiKey={apiKey}
            initial={editing}
            onSave={saveClient}
            onCancel={() => { setShowForm(false); setEditing(null); }}
          />
          {editing && editing.id && (
            <ClientUploads
              client={editing}
              onUpdated={(updated) => {
                setEditing((prev) => (prev ? { ...prev, ...updated } : prev));
                setClients(clients.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)));
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

// ============ APP ============

export default function App() {
  const [active, setActive] = useLocalState("mp.active", "dashboard");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [openClientFormOnVisit, setOpenClientFormOnVisit] = useState(false);
  const [apiKey] = useLocalState("mp.apiKey", "");
  const [brief, setBrief] = useLocalState("mp.brief", {
    brand: "",
    audience: "",
    objective: "Awareness",
    tone: "Professional",
    keyMessage: "",
    constraints: "",
  });
  const [clients, setClients] = useLocalState("mp.clients", []);
  const [activeClientId, setActiveClientId] = useLocalState("mp.activeClientId", "");
  const [library, setLibrary] = useLocalState("mp.library", []);
  const [approvals, setApprovals] = useLocalState("mp.approvals", []);
  const [calendar, setCalendar] = useLocalState("mp.calendar", []);
  const [tracking, setTracking] = useLocalState("mp.tracking", []);
  const [templates, setTemplates] = useLocalState("mp.templates", DEFAULT_TEMPLATES);
  const [voice, setVoice] = useLocalState("mp.voice", { samples: "", profile: "" });
  const [blogs, setBlogs] = useLocalState("mp.blogs", []);
  const [blogCalendar, setBlogCalendar] = useLocalState("mp.blogCalendar", []);
  const [images, setImages] = useLocalState("mp.images", []);
  const [imageStudioUrl, setImageStudioUrl] = useState("");
  const [authRequired, setAuthRequired] = useState(true);
  const [integrations, setIntegrations] = useState(null);
  const [integrationsLoading, setIntegrationsLoading] = useState(false);
  const [imagePrefill, setImagePrefill] = useState(null);
  const [syncReady, setSyncReady] = useState(false);

  const mergeImageLists = (primary, secondary) => {
    const map = new Map();
    for (const item of [...(Array.isArray(primary) ? primary : []), ...(Array.isArray(secondary) ? secondary : [])]) {
      if (item && item.id && !map.has(item.id)) map.set(item.id, item);
    }
    return Array.from(map.values()).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  };

  const refreshIntegrations = async (force = false) => {
    if (typeof fetch !== "function") return;
    setIntegrationsLoading(true);
    try {
      const res = await fetch(`/api/integrations/status${force ? "?refresh=1" : ""}`);
      if (res.ok) {
        const data = await res.json();
        setIntegrations(data);
      }
    } catch {
      /* keep previous status */
    } finally {
      setIntegrationsLoading(false);
    }
  };

  const adoptStudio = (data) => {
    setClients(Array.isArray(data.clients) ? data.clients : []);
    setActiveClientId(typeof data.activeClientId === "string" ? data.activeClientId : "");
    if (data.brief && typeof data.brief === "object") setBrief(data.brief);
    setLibrary(Array.isArray(data.library) ? data.library : []);
    setApprovals(Array.isArray(data.approvals) ? data.approvals : []);
    setCalendar(Array.isArray(data.calendar) ? data.calendar : []);
    setTracking(Array.isArray(data.tracking) ? data.tracking : []);
    if (Array.isArray(data.templates) && data.templates.length > 0) setTemplates(data.templates);
    if (data.voice && typeof data.voice === "object") {
      setVoice({ samples: data.voice.samples || "", profile: data.voice.profile || "" });
    }
    setBlogs(Array.isArray(data.blogs) ? data.blogs : []);
    setBlogCalendar(Array.isArray(data.blogCalendar) ? data.blogCalendar : []);
    if (Array.isArray(data.images) && data.images.length > 0) {
      setImages((prev) => {
        const serverIds = new Set((data.images || []).map((i) => i && i.id));
        const surviving = prev.filter((i) => i && serverIds.has(i.id));
        return mergeImageLists(data.images || [], surviving);
      });
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (typeof fetch !== "function") return undefined;
    const local = studioSnapshot({
      clients,
      activeClientId,
      brief,
      library,
      approvals,
      calendar,
      tracking,
      templates,
      voice,
      blogs,
      blogCalendar,
      images,
    });
    (async () => {
      try {
        const configRes = await fetch("/api/config");
        const config = configRes.ok ? await configRes.json() : null;
        if (!cancelled) {
          setImageStudioUrl(typeof config?.imageStudioUrl === "string" ? config.imageStudioUrl : "");
          setAuthRequired(config?.authRequired !== false);
        }
      } catch {
        if (!cancelled) setImageStudioUrl("");
      }
      try {
        const intRes = await fetch("/api/integrations/status");
        const intData = intRes.ok ? await intRes.json() : null;
        if (!cancelled && intData && (intData.text || intData.image || intData.search || intData.ghl)) {
          setIntegrations(intData);
        }
      } catch {
        /* optional in minimal unit-test mocks */
      }
      try {
        const histRes = await fetch("/api/image/history");
        const histData = histRes.ok ? await histRes.json() : null;
        if (!cancelled && histData && Array.isArray(histData.images)) {
          setImages((prev) => {
            const serverIds = new Set(histData.images.map((i) => i && i.id));
            // keep browser-local items only if they also exist server-side; server is the truth
            const surviving = prev.filter((i) => i && serverIds.has(i.id));
            return mergeImageLists(histData.images, surviving);
          });
        }
      } catch {
        /* optional in minimal unit-test mocks */
      }
      let server = null;
      try {
        const studioRes = await fetch("/api/studio");
        if (studioRes.ok) server = await studioRes.json();
      } catch {
        server = null;
      }
      if (cancelled) return;
      const plan = studioSyncPlan(server, local);
      if (plan === "adopt") adoptStudio(server);
      if (plan !== "offline") setSyncReady(true);
    })();
    return () => {
      cancelled = true;
    };
    // Hydrate once from the copy already in this browser, then keep the server copy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!syncReady || typeof fetch !== "function") return undefined;
    const handle = setTimeout(() => {
      fetch("/api/studio", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(studioSnapshot({
          clients,
          activeClientId,
          brief,
          library,
          approvals,
          calendar,
          tracking,
          templates,
          voice,
          blogs,
          blogCalendar,
          images,
        })),
      }).catch(() => {});
    }, 400);
    return () => clearTimeout(handle);
  }, [syncReady, clients, activeClientId, brief, library, approvals, calendar, tracking, templates, voice, blogs, blogCalendar, images]);

  const signOut = async () => {
    try {
      await fetch("/api/logout", { method: "POST" });
    } catch {
      /* reload still returns to the password page when the cookie is missing */
    }
    window.location.reload();
  };


  const activeClient = useMemo(
    () => clients.find((c) => c.id === activeClientId) || null,
    [clients, activeClientId]
  );

  const openClient = (id) => {
    setActiveClientId(id);
    const c = clients.find((x) => x.id === id);
    if (c) {
      setBrief(clientToBrief(c));
      setActive("dashboard");
    }
  };

  const wrappedSetLibrary = (next) => {
    const prevLen = library.length;
    const tagged = next.map((item, i) => {
      if (i >= prevLen && !item.clientId && activeClientId) {
        return { ...item, clientId: activeClientId };
      }
      return item;
    });
    setLibrary(tagged);
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.__MP_BUILD_LANE__ = BUILD_LANE_MARKER;
    }
  }, []);

  const navigateTo = (sectionId) => {
    setActive(sectionId);
    setMobileNavOpen(false);
  };

  const openNewClientModal = () => {
    setOpenClientFormOnVisit(true);
    navigateTo("clients");
  };

  const visibleSecondarySections = SECONDARY_SECTIONS;
  const secondaryGroups = visibleSecondarySections.reduce((acc, s) => {
    (acc[s.group] = acc[s.group] || []).push(s);
    return acc;
  }, {});

  const handleImageCreated = (img) => {
    if (!img || !img.id) return;
    setImages((prev) => mergeImageLists([img], prev));
    const isEnhance = img.operation === "upscale" || img.operation === "img2img";
    const summaryText = isEnhance
      ? `${img.operationLabel || "Enhanced image"} (${img.sourceWidth && img.sourceHeight ? `${img.sourceWidth}x${img.sourceHeight} -> ` : ""}${img.width}x${img.height}, lane ${img.lane}): ${img.subject || img.sourceFilename || ""}`
      : `Generated image (${img.width}x${img.height}, lane ${img.lane}, template ${img.templateId}): ${img.subject || img.compiledPrompt || ""}`;
    setLibrary((prev) => [
      ...prev,
      {
        platform: isEnhance ? "Image Enhancement" : "Image Generation",
        text: summaryText,
        imageId: img.id,
        imageUrl: img.imageUrl,
        clientId: img.clientId || activeClientId || "",
        savedAt: img.createdAt || new Date().toISOString(),
      },
    ]);
  };

  const handleDeleteImage = async (id) => {
    setImages((prev) => prev.filter((item) => item.id !== id));
    try {
      await fetch(`/api/image/history/${encodeURIComponent(id)}`, { method: "DELETE" });
    } catch {
      /* ignore network delete error */
    }
  };

  const handleMakeImageFromItem = (item, itemClient) => {
    setImagePrefill({
      prompt: String(item?.text || "").slice(0, 800),
      style: itemClient?.brandVoice || "",
    });
    navigateTo("image-studio");
  };

  const renderSection = () => {
    switch (active) {
      case "clients":
        return (
          <ClientsDashboard
            clients={clients}
            setClients={setClients}
            library={library}
            onOpenClient={openClient}
            apiKey={apiKey}
            openNewForm={openClientFormOnVisit}
            onClearOpenNewForm={() => setOpenClientFormOnVisit(false)}
            onOpenDashboard={() => navigateTo("dashboard")}
          />
        );
      case "dashboard":
        return (
          <div>
            <FleetDashboard onNavigate={navigateTo} />
            <details style={{ marginTop: 6 }}>
              <summary style={{ cursor: "pointer", fontWeight: 700, color: "#EEF4FF", fontSize: 13, padding: "8px 0" }}>
                Classic dashboard (library, tracking, calendar widgets)
              </summary>
              <Dashboard
            library={library}
            tracking={tracking}
            blogs={blogs}
            calendar={calendar}
            clients={clients}
            activeClient={activeClient}
            setActive={navigateTo}
            onAddClient={openNewClientModal}
            integrations={integrations}
            integrationsLoading={integrationsLoading}
            onRefreshIntegrations={refreshIntegrations}
            />
            </details>
          </div>
        );
      case "brand-analysis":
        return (
          <PowerhouseWorkspace
            key={`brand-${activeClientId}`}
            client={activeClient}
            brief={brief}
            initialWorkflow="source-intelligence"
            title="Brand Analysis"
            subtitle="Audit brand voice, audience intelligence, and positioning with live Fleet Web Search and client evidence."
            enableSearch
            searchStatus={integrations?.search}
            quickWorkflows={["source-intelligence", "brand-profile", "strategy"]}
            quickLinks={[
              { label: "Content Brief", target: "brief" },
              { label: "Competitor Analysis", target: "competitor" },
              { label: "SEO / Content Audit", target: "audit" },
            ]}
            onNavigate={navigateTo}
            requestPlaceholder="Analyze our brand positioning, target audience pain points, and messaging gaps using live search findings and brand copy."
            generate={(system, prompt, maxTokens) => callClaude(apiKey, system, prompt, maxTokens)}
            onSave={(item) => {
              const next = [...library, { ...item, platform: "Brand Analysis" }];
              localStorage.setItem("mp.library", JSON.stringify(next));
              setLibrary(next);
            }}
          />
        );
      case "image-studio":
        return (
          <div>
            <ImageGenerationStudio
              client={activeClient}
              imageStatus={integrations?.image}
              images={images}
              onImageCreated={handleImageCreated}
              onDeleteImage={handleDeleteImage}
              prefill={imagePrefill}
              onClearPrefill={() => setImagePrefill(null)}
              imageStudioUrl={imageStudioUrl}
              onNavigate={navigateTo}
            />
            <details style={{ ...styles.card, marginTop: 8 }}>
              <summary style={{ cursor: "pointer", fontWeight: 700, color: COLORS.white, fontSize: 14 }}>
                Creative Briefs &amp; Concept Prompts (Text Workflow)
              </summary>
              <div style={{ marginTop: 14 }}>
                <PowerhouseWorkspace
                  key={`image-${activeClientId}`}
                  client={activeClient}
                  brief={brief}
                  initialWorkflow="creative"
                  title="Creative Briefs & Art Direction"
                  subtitle="Draft multi-concept art direction and prompt packages using Fleet Mesh."
                  quickWorkflows={["creative", "content", "quality-review"]}
                  onNavigate={navigateTo}
                  requestPlaceholder="Create 3 branded social visual concepts and detailed image generation prompts for our upcoming offer."
                  generate={(system, prompt, maxTokens) => callClaude(apiKey, system, prompt, maxTokens)}
                  onSave={(item) => {
                    const next = [...library, { ...item, platform: "Image / Creative Brief" }];
                    localStorage.setItem("mp.library", JSON.stringify(next));
                    setLibrary(next);
                  }}
                />
              </div>
            </details>
          </div>
        );
      case "results":
        return (
          <ResultsLogs
            library={library}
            setLibrary={setLibrary}
            tracking={tracking}
            setTracking={setTracking}
            blogs={blogs}
            calendar={calendar}
            setCalendar={setCalendar}
            clients={clients}
            imageStudioUrl={imageStudioUrl}
            setActive={navigateTo}
            images={images}
            onDeleteImage={handleDeleteImage}
            onMakeImage={handleMakeImageFromItem}
          />
        );
      case "powerhouse":
        return (
          <PowerhouseWorkspace
            key={activeClientId}
            client={activeClient}
            brief={brief}
            onNavigate={navigateTo}
            generate={(system, prompt, maxTokens) => callClaude(apiKey, system, prompt, maxTokens)}
            onSave={(item) => {
              const next = [...library, item];
              localStorage.setItem("mp.library", JSON.stringify(next));
              setLibrary(next);
            }}
          />
        );
      case "bizdev": return <BusinessDevelopment />;
      case "brief": return <ContentBrief apiKey={apiKey} brief={brief} setBrief={setBrief} client={activeClient} voice={voice} />;
      case "generator": return <Generator apiKey={apiKey} brief={brief} library={library} setLibrary={wrappedSetLibrary} client={activeClient} voice={voice} ghlStatus={integrations?.ghl} onRefreshIntegrations={refreshIntegrations} />;
      case "bulk": return <BulkGenerate apiKey={apiKey} brief={brief} library={library} setLibrary={wrappedSetLibrary} client={activeClient} voice={voice} />;
      case "campaign": return (
        <div>
          <FleetCampaignBuilder client={activeClient} clients={clients} />
          <details style={{ ...styles.card, marginTop: 8 }}>
            <summary style={{ cursor: "pointer", fontWeight: 700, color: COLORS.white, fontSize: 14 }}>
              Classic campaign plan (text workflow)
            </summary>
            <div style={{ marginTop: 14 }}>
              <CampaignBuilder apiKey={apiKey} brief={brief} client={activeClient} voice={voice} onOpenCalendar={() => navigateTo("calendar")} />
            </div>
          </details>
        </div>
      );
      case "creative-studio": return <CreativeStudio client={activeClient} clients={clients} onNavigate={navigateTo} />;
      case "prospect-hunter": return <ProspectHunter onNavigate={navigateTo} />;
      case "video-studio": return <VideoStudio client={activeClient} images={images} />;
      case "blog": return <BlogStudio apiKey={apiKey} activeClient={activeClient} clients={clients} blogs={blogs} setBlogs={setBlogs} library={library} setLibrary={wrappedSetLibrary} blogCalendar={blogCalendar} setBlogCalendar={setBlogCalendar} voice={voice} />;
      case "quality": return <QualityScore apiKey={apiKey} />;
      case "predictor": return <PerformancePredictor apiKey={apiKey} />;
      case "abtester": return <ABTester apiKey={apiKey} />;
      case "reviewer": return <AIReviewer apiKey={apiKey} brief={brief} />;
      case "repurpose": return <Repurpose apiKey={apiKey} />;
      case "trending": return <TrendingTopics apiKey={apiKey} />;
      case "competitor": return <CompetitorAnalysis apiKey={apiKey} />;
      case "audit": return <ContentAudit apiKey={apiKey} />;
      case "hashtag": return <HashtagAnalyzer apiKey={apiKey} />;
      case "approval": return <ApprovalWorkflow approvals={approvals} setApprovals={setApprovals} />;
      case "calendar": return <CalendarView calendar={calendar} setCalendar={setCalendar} />;
      case "scheduling": return <Scheduling apiKey={apiKey} />;
      case "tracker": return <PerformanceTracker tracking={tracking} setTracking={setTracking} />;
      case "digest": return <WeeklyDigest apiKey={apiKey} tracking={tracking} />;
      case "library": return <SavedLibrary library={library} setLibrary={setLibrary} clients={clients} imageStudioUrl={imageStudioUrl} onMakeImage={handleMakeImageFromItem} />;
      case "templates": return <Templates templates={templates} setTemplates={setTemplates} />;
      case "voice": return <VoiceTrainer apiKey={apiKey} voice={voice} setVoice={setVoice} />;
      default:
        return (
          <Dashboard
            library={library}
            tracking={tracking}
            blogs={blogs}
            calendar={calendar}
            clients={clients}
            activeClient={activeClient}
            setActive={navigateTo}
            onAddClient={openNewClientModal}
            integrations={integrations}
            integrationsLoading={integrationsLoading}
            onRefreshIntegrations={refreshIntegrations}
          />
        );
    }
  };

  return (
    <div style={styles.app} className="mp-app" data-build-lane={BUILD_LANE_MARKER}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        * { box-sizing: border-box; }
        body { margin: 0; background: ${COLORS.bg}; overflow-x: hidden; }
        input::placeholder, textarea::placeholder { color: ${COLORS.muted}; opacity: 0.7; }
        input:focus, textarea:focus, select:focus { outline: none; border-color: ${COLORS.teal} !important; }
        button:hover:not(:disabled) { filter: brightness(1.1); }
        select option { background: ${COLORS.card}; }
        ::-webkit-scrollbar { width: 8px; height: 8px; }
        ::-webkit-scrollbar-track { background: ${COLORS.bg}; }
        ::-webkit-scrollbar-thumb { background: ${COLORS.border}; border-radius: 4px; }
        ::-webkit-scrollbar-thumb:hover { background: ${COLORS.tealDim}; }

        .mp-quick-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }
        .mp-integrations-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
        }
        .mp-compare-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }
        .mp-quick-card {
          background: ${COLORS.cardAlt};
          border: 1px solid ${COLORS.border};
          border-radius: 10px;
          padding: 16px;
          display: flex;
          flex-direction: column;
        }
        .mp-quick-card:hover {
          border-color: rgba(0,212,176,0.45);
        }
        .mp-nav-details {
          margin: 2px 0;
        }
        .mp-nav-summary {
          list-style: none;
          cursor: pointer;
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 10px 22px;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 1.2px;
          text-transform: uppercase;
          color: ${COLORS.muted};
          user-select: none;
        }
        .mp-nav-summary::-webkit-details-marker { display: none; }
        .mp-nav-summary:hover { color: ${COLORS.white}; }
        .mp-nav-details[open] > .mp-nav-summary .mp-caret { transform: rotate(90deg); }
        .mp-caret { display: inline-block; transition: transform 0.15s; font-size: 10px; }

        .mp-mobile-shell { display: none; }
        .mp-sidebar-close { display: none; }
        .mp-sidebar-backdrop { display: none; }

        @media (max-width: 1100px) {
          .mp-quick-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .mp-integrations-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }

        @media (max-width: 900px) {
          .mp-app { flex-direction: column !important; }
          .mp-mobile-shell {
            display: block;
            position: sticky;
            top: 0;
            z-index: 40;
            background: ${COLORS.card};
            border-bottom: 1px solid ${COLORS.border};
          }
          .mp-mobile-topbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 10px 14px;
          }
          .mp-mobile-quicknav {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            padding: 0 14px 10px;
          }
          .mp-mobile-pill {
            background: ${COLORS.bg};
            color: ${COLORS.white};
            border: 1px solid ${COLORS.border};
            border-radius: 99px;
            padding: 6px 11px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            line-height: 1.2;
          }
          .mp-mobile-pill.active {
            background: rgba(0,212,176,0.16);
            border-color: ${COLORS.teal};
            color: ${COLORS.teal};
          }
          .mp-sidebar {
            display: none;
            position: fixed !important;
            top: 0;
            left: 0;
            bottom: 0;
            width: min(290px, 85vw) !important;
            height: 100vh !important;
            z-index: 60;
            box-shadow: 8px 0 32px rgba(0,0,0,0.65);
          }
          .mp-sidebar.open { display: block; }
          .mp-sidebar-close {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            background: transparent;
            border: 1px solid ${COLORS.border};
            color: ${COLORS.white};
            border-radius: 6px;
            padding: 4px 10px;
            font-size: 13px;
            cursor: pointer;
          }
          .mp-sidebar-backdrop.open {
            display: block;
            position: fixed;
            inset: 0;
            background: rgba(4, 10, 22, 0.72);
            z-index: 50;
          }
          .mp-main {
            padding: 14px 14px 32px !important;
            width: 100%;
          }
          .mp-top-actions {
            justify-content: flex-start !important;
            flex-wrap: wrap;
          }
          .mp-api-input { width: 100% !important; max-width: 220px; }
        }

        @media (max-width: 640px) {
          .mp-quick-grid { grid-template-columns: 1fr; }
          .mp-integrations-grid { grid-template-columns: 1fr; }
          .mp-compare-grid { grid-template-columns: 1fr; }
        }
      `}</style>

      <div className="mp-mobile-shell">
        <div className="mp-mobile-topbar">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: COLORS.white }}>Marketing Powerhouse</div>
            <div style={{ fontSize: 11, color: COLORS.teal, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {activeClient ? activeClient.businessName : "Smart Web Advisors"}
            </div>
          </div>
          <button
            type="button"
            className="mp-mobile-pill"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileNavOpen((v) => !v)}
          >
            ☰ All Tools
          </button>
        </div>
        <nav className="mp-mobile-quicknav" aria-label="Core workflows">
          {PRIMARY_SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`mp-mobile-pill${active === s.id ? " active" : ""}`}
              onClick={() => navigateTo(s.id)}
            >
              {s.shortLabel || s.label}
            </button>
          ))}
        </nav>
      </div>

      <div
        className={`mp-sidebar-backdrop${mobileNavOpen ? " open" : ""}`}
        onClick={() => setMobileNavOpen(false)}
      />

      <aside style={styles.sidebar} className={`mp-sidebar${mobileNavOpen ? " open" : ""}`} aria-label="Primary navigation">
        <div style={styles.brand}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
            <div>
              <div style={styles.brandTitle}>Smart Web Advisors</div>
              <div style={styles.brandSub}>Marketing Powerhouse</div>
            </div>
            <button
              type="button"
              className="mp-sidebar-close"
              aria-label="Close navigation menu"
              onClick={() => setMobileNavOpen(false)}
            >
              ✕
            </button>
          </div>
          {activeClient ? (
            <div
              style={{
                marginTop: 12,
                padding: "10px 12px",
                background: "rgba(0,212,176,0.08)",
                border: `1px solid ${COLORS.teal}`,
                borderRadius: 8,
              }}
            >
              <div style={{ fontSize: 10, color: COLORS.teal, textTransform: "uppercase", letterSpacing: 1.2, fontWeight: 700 }}>Active Client</div>
              <div style={{ fontSize: 13, color: COLORS.white, fontWeight: 600, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {activeClient.businessName}
              </div>
              <button
                style={{
                  marginTop: 6,
                  background: "transparent",
                  border: "none",
                  color: COLORS.muted,
                  fontSize: 11,
                  padding: 0,
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
                onClick={() => navigateTo("clients")}
              >
                Switch client
              </button>
            </div>
          ) : (
            <div style={{ marginTop: 10, fontSize: 11, color: COLORS.muted }}>No client selected</div>
          )}
        </div>

        <div>
          <div style={styles.groupLabel}>Core Workflows</div>
          {PRIMARY_SECTIONS.map((s) => (
            <div
              key={s.id}
              role="button"
              tabIndex={0}
              style={styles.navItem(active === s.id)}
              onClick={() => navigateTo(s.id)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigateTo(s.id); } }}
            >
              <span style={styles.navIcon}>{s.icon}</span>
              {s.label}
            </div>
          ))}
        </div>

        <div style={{ borderTop: `1px solid ${COLORS.border}`, margin: "14px 16px 6px", paddingTop: 10 }}>
          <div style={{ fontSize: 10, color: COLORS.muted, textTransform: "uppercase", letterSpacing: 1.5, padding: "0 6px 4px", fontWeight: 700 }}>
            More Tools
          </div>
        </div>

        {Object.entries(secondaryGroups).map(([group, items]) => {
          const containsActive = items.some((item) => item.id === active);
          return (
            <details key={group} className="mp-nav-details" open={containsActive || undefined}>
              <summary className="mp-nav-summary">
                <span>{group} ({items.length})</span>
                <span className="mp-caret">▸</span>
              </summary>
              <div>
                {items.map((s) => (
                  <div
                    key={s.id}
                    role="button"
                    tabIndex={0}
                    style={{ ...styles.navItem(active === s.id), padding: "8px 22px 8px 26px", fontSize: 13 }}
                    onClick={() => navigateTo(s.id)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigateTo(s.id); } }}
                  >
                    <span style={styles.navIcon}>{s.icon}</span>
                    {s.label}
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </aside>

      <main style={styles.main} className="mp-main">
        <div className="mp-top-actions" style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginBottom: 12 }}>
          {authRequired && <button style={styles.btnGhost} onClick={signOut}>Sign out</button>}
          <span style={{ alignSelf: "center", color: "#9fb0ca", fontSize: 12 }}>
            Zero paid AI: browser key overrides blocked · self-hosted Fleet/local routes only
          </span>
          <span
            data-testid="build-identity"
            style={{ alignSelf: "center", color: "#b8c7df", fontSize: 11, border: `1px solid ${COLORS.border}`, borderRadius: 6, padding: "6px 8px", maxWidth: "100%", overflowWrap: "anywhere" }}
            title={`Expected release target: ${BUILD_IDENTITY.expectedReleaseHost}`}
          >
            {BUILD_IDENTITY.environment} · v{BUILD_IDENTITY.version} · build {BUILD_IDENTITY.commit.slice(0, 12)} · {BUILD_IDENTITY.releaseTargetMode}
          </span>
        </div>
        {renderSection()}
      </main>
    </div>
  );
}
