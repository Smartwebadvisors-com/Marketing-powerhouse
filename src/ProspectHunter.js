import { useEffect, useMemo, useState } from "react";

const C = {
  bg: "#080E1A",
  card: "#0D1525",
  alt: "#111B33",
  border: "#1B2942",
  teal: "#00D4B0",
  white: "#EEF4FF",
  muted: "#7B8AA8",
  danger: "#FF5C7A",
  warn: "#FFB547",
  good: "#3BE0A6",
};

const s = {
  card: { background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16 },
  title: { margin: "0 0 4px", color: C.white, fontSize: 18, fontWeight: 800 },
  sub: { margin: "0 0 14px", color: C.muted, fontSize: 13, lineHeight: 1.45 },
  label: { display: "block", color: C.muted, fontSize: 11, fontWeight: 700, margin: "10px 0 5px", textTransform: "uppercase", letterSpacing: 0.5 },
  input: { width: "100%", boxSizing: "border-box", background: C.bg, color: C.white, border: `1px solid ${C.border}`, borderRadius: 8, padding: "9px 10px", fontSize: 16 },
  btn: { border: 0, borderRadius: 8, padding: "9px 13px", background: C.teal, color: "#04141A", fontWeight: 800, cursor: "pointer", fontSize: 13 },
  ghost: { border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 11px", background: "transparent", color: C.white, fontWeight: 700, cursor: "pointer", fontSize: 12, textDecoration: "none", display: "inline-flex", alignItems: "center" },
  danger: { border: `1px solid ${C.danger}`, borderRadius: 8, padding: "8px 11px", background: "transparent", color: C.danger, fontWeight: 700, cursor: "pointer", fontSize: 12 },
  row: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
  pill: { display: "inline-flex", alignItems: "center", borderRadius: 999, padding: "3px 8px", fontSize: 11, fontWeight: 800, background: C.alt, color: C.muted, border: `1px solid ${C.border}` },
  notice: { border: `1px solid ${C.border}`, background: C.alt, color: C.muted, borderRadius: 10, padding: 10, fontSize: 13, lineHeight: 1.45 },
  error: { border: `1px solid ${C.danger}`, background: "rgba(255,92,122,.08)", color: C.danger, borderRadius: 10, padding: 10, fontSize: 13, marginTop: 10 },
  success: { border: `1px solid ${C.good}`, background: "rgba(59,224,166,.08)", color: C.good, borderRadius: 10, padding: 10, fontSize: 13, marginTop: 10 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 14, alignItems: "start" },
  prospect: { background: C.alt, border: `1px solid ${C.border}`, borderRadius: 12, padding: 13 },
  mono: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11, color: C.muted, overflowWrap: "anywhere" },
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function toneForPriority(priority) {
  if (priority === "hot") return C.danger;
  if (priority === "warm") return C.warn;
  return C.good;
}

function Field({ label, children }) {
  return <label style={{ display: "block" }}><span style={s.label}>{label}</span>{children}</label>;
}

function ProspectHunter() {
  const [status, setStatus] = useState(null);
  const [prospects, setProspects] = useState([]);
  const [hunts, setHunts] = useState([]);
  const [form, setForm] = useState({ geography: "", industry: "", serviceFocus: "all", maxResults: 10 });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expanded, setExpanded] = useState({});

  const sorted = useMemo(() => [...prospects].sort((a, b) => (b.opportunityScore || 0) - (a.opportunityScore || 0)), [prospects]);

  async function load() {
    const [statusData, listData] = await Promise.all([
      api("/api/prospects/status"),
      api("/api/prospects"),
    ]);
    setStatus(statusData);
    setProspects(listData.prospects || []);
    setHunts(listData.hunts || []);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function run(label, fn, success) {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      const out = await fn();
      if (success) setNotice(success);
      return out;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy("");
    }
  }

  async function hunt() {
    const out = await run("hunt", () => api("/api/prospects/hunt", {
      method: "POST",
      body: JSON.stringify(form),
    }));
    if (out) {
      const relevance = out.hunt && out.hunt.relevance ? out.hunt.relevance : {};
      const filtered = relevance.filteredOut ? ` Filtered out ${relevance.filteredOut} result${relevance.filteredOut === 1 ? "" : "s"} whose public evidence did not match the target geography.` : "";
      setNotice((out.hunt && out.hunt.resultCount ? `Prospect hunt completed: ${out.hunt.resultCount} verified prospect${out.hunt.resultCount === 1 ? "" : "s"} saved.` : "No prospects had enough public evidence matching that geography. Try a narrower industry or a more specific city/state.") + filtered);
      await load().catch(() => {});
    }
  }

  async function createClient(prospect) {
    const out = await run(`client-${prospect.id}`, () => api(`/api/prospects/${encodeURIComponent(prospect.id)}/create-client`, {
      method: "POST",
      body: JSON.stringify({}),
    }));
    if (out) setNotice(out.existing ? `${prospect.businessName} already exists as a client.` : `${prospect.businessName} was added as a client.`);
  }

  async function remove(prospect) {
    if (!window.confirm(`Remove ${prospect.businessName} from prospect history?`)) return;
    const out = await run(`delete-${prospect.id}`, () => api(`/api/prospects/${encodeURIComponent(prospect.id)}`, { method: "DELETE" }), "Prospect removed.");
    if (out) await load().catch(() => {});
  }

  const searchConnected = status?.search?.connected;

  return (
    <div>
      <div style={{ ...s.card, marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div>
            <h2 style={s.title}>Prospect Hunter</h2>
            <p style={s.sub}>Find businesses in any target geography, inspect public websites, and identify evidence-backed website, SEO, content, conversion, and social-media opportunities.</p>
          </div>
          <div style={s.row}>
            <span style={{ ...s.pill, color: searchConnected ? C.good : C.warn }}>fleet search {status ? (searchConnected ? "online" : "degraded/offline") : "checking…"}</span>
            <span style={s.pill}>{status?.prospects || 0} saved prospects</span>
            <span style={s.pill}>max {status?.maxProspectsPerHunt || 8} sites/hunt</span>
          </div>
        </div>
        <div style={s.notice}>
          This is intentionally user-triggered and evidence-based: each hunt performs a small number of fleet searches, evaluates at most twelve public homepages, does not recursively crawl sites, and records the exact observable problems behind each score.
        </div>
        {error && <div style={s.error}>{error}</div>}
        {notice && <div style={s.success}>{notice}</div>}
      </div>

      <div style={s.grid}>
        <section style={s.card}>
          <h3 style={s.title}>1. Hunt prospects</h3>
          <p style={s.sub}>Use any city, county, state, region, or broad national target. Add an industry when you want a narrower list.</p>
          <Field label="Target geography">
            <input style={s.input} value={form.geography} onChange={(e) => setForm({ ...form, geography: e.target.value })} placeholder="Lehigh Valley, PA · Texas · United States · Phoenix, AZ" />
          </Field>
          <Field label="Industry / business type (optional)">
            <input style={s.input} value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} placeholder="roofers, dentists, restaurants, HVAC, attorneys…" />
          </Field>
          <div style={s.row}>
            <label style={{ flex: "1 1 160px" }}><span style={s.label}>Service focus</span>
              <select style={s.input} value={form.serviceFocus} onChange={(e) => setForm({ ...form, serviceFocus: e.target.value })}>
                <option value="all">All marketing gaps</option>
                <option value="website">Website problems</option>
                <option value="SEO">SEO/local search</option>
                <option value="social media">Social media</option>
              </select>
            </label>
            <label style={{ width: 112 }}><span style={s.label}>Results</span>
              <select style={s.input} value={form.maxResults} onChange={(e) => setForm({ ...form, maxResults: Number(e.target.value) })}>
                {[6, 10, 12].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <button style={{ ...s.btn, marginTop: 12 }} disabled={busy || form.geography.trim().length < 2} onClick={hunt}>
            {busy === "hunt" ? "Hunting/evaluating…" : "Hunt prospects"}
          </button>
          {busy === "hunt" && <div style={{ ...s.notice, marginTop: 10 }}>Searching and inspecting public homepages. This can take 30–90 seconds and never uses paid search APIs.</div>}
          {hunts.length > 0 && <div style={{ marginTop: 14 }}>
            <div style={{ color: C.white, fontSize: 13, fontWeight: 800, marginBottom: 6 }}>Recent hunts</div>
            {hunts.slice(0, 4).map((hunt) => <div key={hunt.id} style={{ ...s.mono, marginTop: 5 }}>
              {new Date(hunt.createdAt).toLocaleString()} · {hunt.geography}{hunt.industry ? ` · ${hunt.industry}` : ""} · {hunt.resultCount} evaluated
            </div>)}
          </div>}
        </section>

        <section style={s.card}>
          <h3 style={s.title}>2. Opportunity list</h3>
          <p style={s.sub}>Higher scores mean more observable marketing need. Review evidence before outreach; these are public-site observations, not claims about the business owner's intent.</p>
          {!sorted.length ? <div style={s.notice}>No prospects yet. Run a hunt to build the first evidence-backed list.</div> : sorted.map((p) => {
            const evaluation = p.evaluation || {};
            const issues = Array.isArray(evaluation.issues) ? evaluation.issues : [];
            const positives = Array.isArray(evaluation.evidence) ? evaluation.evidence : [];
            const open = Boolean(expanded[p.id]);
            return <article key={p.id} style={{ ...s.prospect, marginTop: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: C.white, fontSize: 15, fontWeight: 800 }}>{p.businessName}</div>
                  <div style={{ ...s.mono, marginTop: 3 }}>{p.host} · {p.geography}{p.industry ? ` · ${p.industry}` : ""}</div>
                </div>
                <div style={s.row}>
                  <span style={{ ...s.pill, color: toneForPriority(p.priority) }}>{p.priority} · {p.opportunityScore}/100</span>
                </div>
              </div>
              {p.sourceSnippet && <div style={{ color: C.muted, fontSize: 12, marginTop: 8, lineHeight: 1.4 }}>{p.sourceSnippet}</div>}
              <div style={{ ...s.row, marginTop: 9 }}>
                {(p.recommendedServices || []).slice(0, 4).map((service) => <span key={service} style={{ ...s.pill, color: C.warn }}>{service}</span>)}
              </div>
              <div style={{ marginTop: 9 }}>
                {issues.slice(0, open ? 8 : 3).map((issue, idx) => <div key={`${p.id}-issue-${idx}`} style={{ color: issue.severity === "high" ? C.danger : C.muted, fontSize: 12, marginTop: 4 }}>
                  • {issue.finding}
                </div>)}
                {open && positives.slice(0, 5).map((item, idx) => <div key={`${p.id}-positive-${idx}`} style={{ color: C.good, fontSize: 12, marginTop: 4 }}>
                  • Positive evidence: {item}
                </div>)}
              </div>
              {open && <div style={{ ...s.notice, marginTop: 9 }}>
                <strong style={{ color: C.white }}>Outreach angle:</strong> {p.outreachAngle || "Mention one specific observed website issue and offer a focused audit."}
              </div>}
              <div style={{ ...s.row, marginTop: 10 }}>
                <button style={s.ghost} onClick={() => setExpanded((prev) => ({ ...prev, [p.id]: !open }))}>{open ? "Less evidence" : "Evidence/outreach"}</button>
                <a style={s.ghost} href={p.website} target="_blank" rel="noreferrer">Open site</a>
                <button style={s.btn} disabled={busy} onClick={() => createClient(p)}>{busy === `client-${p.id}` ? "Adding…" : "Create client"}</button>
                <button style={s.danger} disabled={busy} onClick={() => remove(p)}>Remove</button>
              </div>
            </article>;
          })}
        </section>
      </div>
    </div>
  );
}

export default ProspectHunter;
