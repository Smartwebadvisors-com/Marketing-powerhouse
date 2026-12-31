// FleetAdditions.js — video studio, campaign builder (brain + batch), client uploads.
// Ported capabilities from the mp-gen operator console, styled to match FleetIntegrations.
import { useEffect, useRef, useState } from "react";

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

const styles = {
  card: {
    background: COLORS.card,
    border: `1px solid ${COLORS.border}`,
    borderRadius: 14,
    padding: 18,
    marginBottom: 14,
  },
  h2: { color: COLORS.white, fontSize: 18, margin: "0 0 4px" },
  sub: { color: COLORS.muted, fontSize: 13, margin: "0 0 14px" },
  label: { color: COLORS.muted, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", margin: "10px 0 4px" },
  input: {
    width: "100%", background: COLORS.cardAlt, border: `1px solid ${COLORS.border}`, borderRadius: 8,
    color: COLORS.white, padding: "8px 10px", fontSize: 13, boxSizing: "border-box",
  },
  textarea: {
    width: "100%", background: COLORS.cardAlt, border: `1px solid ${COLORS.border}`, borderRadius: 8,
    color: COLORS.white, padding: "8px 10px", fontSize: 13, fontFamily: "inherit", resize: "vertical", boxSizing: "border-box",
  },
  btn: {
    background: COLORS.teal, color: "#04241D", border: 0, borderRadius: 8, padding: "8px 16px",
    fontSize: 13, fontWeight: 700, cursor: "pointer",
  },
  btnGhost: {
    background: "transparent", color: COLORS.teal, border: `1px solid ${COLORS.teal}`, borderRadius: 8,
    padding: "7px 14px", fontSize: 12, cursor: "pointer",
  },
  btnDisabled: { opacity: 0.5, cursor: "default" },
  row: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" },
  muted: { color: COLORS.muted, fontSize: 12 },
  err: { color: COLORS.danger, fontSize: 12, marginTop: 8 },
  ok: { color: COLORS.good, fontSize: 12, marginTop: 8 },
};

function Badge({ tone, children }) {
  const color = tone === "good" ? COLORS.good : tone === "warn" ? COLORS.warn : tone === "danger" ? COLORS.danger : COLORS.teal;
  return (
    <span style={{
      color, background: `${color}1f`, border: `1px solid ${color}55`, borderRadius: 20,
      padding: "2px 10px", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap",
    }}>{children}</span>
  );
}

// ─── Operator dashboard: lane health, review queue, output stats, schedule ──

export function FleetDashboard({ onNavigate }) {
  const [data, setData] = useState(null);
  const [imgStatus, setImgStatus] = useState(null);
  const [vidStatus, setVidStatus] = useState(null);
  const [integrations, setIntegrations] = useState(null);
  const [campaigns, setCampaigns] = useState([]);

  useEffect(() => {
    fetch("/api/analytics/summary").then((r) => r.ok ? r.json() : null).then(setData).catch(() => {});
    fetch("/api/image/status").then((r) => r.ok ? r.json() : null).then(setImgStatus).catch(() => {});
    fetch("/api/video/status").then((r) => r.ok ? r.json() : null).then(setVidStatus).catch(() => {});
    fetch("/api/integrations/status").then((r) => r.ok ? r.json() : null).then(setIntegrations).catch(() => {});
    fetch("/api/campaigns/list").then((r) => r.ok ? r.json() : null).then((d) => {
      if (d && Array.isArray(d.campaigns)) setCampaigns(d.campaigns);
    }).catch(() => {});
  }, []);

  const reviewQueue = [];
  const upcoming = [];
  for (const c of campaigns) {
    for (const d of c.deliverables || []) {
      if (!d.reviewStatus || d.reviewStatus === "draft") reviewQueue.push({ ...d, campaignName: c.name });
      if (d.reviewStatus === "approved") upcoming.push({ ...d, campaignName: c.name });
    }
  }
  upcoming.sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)));

  const Stat = ({ label, value, sub }) => (
    <div style={{ ...styles.card, marginBottom: 0, padding: 14 }}>
      <div style={{ color: COLORS.white, fontSize: 22, fontWeight: 700 }}>{value}</div>
      <div style={{ color: COLORS.muted, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }}>{label}</div>
      {sub && <div style={{ color: COLORS.muted, fontSize: 11, marginTop: 2 }}>{sub}</div>}
    </div>
  );

  const fabrication = (data && data.fabrication) || { clean: 0, flagged: 0 };
  const review = (data && data.review) || { draft: 0, approved: 0, published: 0 };

  return (
    <div>
      <div style={styles.card}>
        <h2 style={styles.h2}>Good morning — operator overview</h2>
        <p style={styles.sub}>Fleet lanes, review queue, and output across every client.</p>
        <div style={styles.row}>
          {vidStatus && <Badge tone={vidStatus.online ? "good" : "danger"}>Video lane {vidStatus.online ? "online" : "offline"}</Badge>}
          {imgStatus && (
            <Badge tone={imgStatus.healthyCount > 0 ? (imgStatus.status === "degraded" ? "warn" : "good") : "danger"}>
              Image lanes {imgStatus.healthyCount}/{imgStatus.totalCount} {imgStatus.healthyCount > 0 ? "online" : "down"}
            </Badge>
          )}
          <Badge tone={integrations?.text?.connected ? "good" : ["unverified", "offline"].includes(integrations?.text?.status) ? "danger" : "warn"}>
            Text AI {integrations?.text?.connected ? "verified self-hosted" : integrations?.text?.status || "unknown"}
          </Badge>
        </div>
      </div>

      {data && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10, marginBottom: 14 }}>
          <Stat label="Posts generated" value={data.posts || 0} sub={`${fabrication.clean} verified clean`} />
          <Stat label="Awaiting review" value={review.draft} sub="across all campaigns" />
          <Stat label="Approved" value={review.approved} sub={`${review.published} published`} />
          <Stat label="Videos" value={data.videos || 0} sub={`${data.images || 0} images`} />
          <Stat label="Campaigns" value={data.campaigns || 0} sub={fabrication.flagged ? `⚠ ${fabrication.flagged} flagged` : "none flagged"} />
        </div>
      )}

      {reviewQueue.length > 0 && (
        <div style={styles.card}>
          <h3 style={{ ...styles.h2, fontSize: 15 }}>Review queue — {reviewQueue.length} posts waiting on you</h3>
          {reviewQueue.slice(0, 8).map((d) => (
            <div key={d.id} style={{ background: COLORS.cardAlt, borderRadius: 8, padding: 10, marginTop: 8, fontSize: 12 }}>
              <div style={{ color: COLORS.white }}>
                <Badge tone={d.fabricationClean === false ? "warn" : "good"}>{d.fabricationClean === false ? "⚠" : "✓"}</Badge>
                {" "}{d.platform} · {d.campaignName}
              </div>
              <div style={{ color: COLORS.muted, marginTop: 4 }}>{(d.content || "").slice(0, 140)}{(d.content || "").length > 140 ? "…" : ""}</div>
            </div>
          ))}
          {reviewQueue.length > 8 && <p style={styles.muted}>…and {reviewQueue.length - 8} more — open Campaign Plan to work through them.</p>}
          <div style={{ marginTop: 10 }}>
            <button type="button" style={{ ...styles.btn, fontSize: 12, padding: "6px 14px" }} onClick={() => onNavigate && onNavigate("campaign")}>
              Open campaigns
            </button>
          </div>
        </div>
      )}

      {upcoming.length > 0 && (
        <div style={styles.card}>
          <h3 style={{ ...styles.h2, fontSize: 15 }}>Approved — ready to publish ({upcoming.length})</h3>
          {upcoming.slice(0, 6).map((d) => (
            <div key={d.id} style={{ fontSize: 12, color: COLORS.muted, marginTop: 6 }}>
              <span style={{ color: COLORS.good }}>●</span> {d.platform} · {new Date(d.scheduledAt).toLocaleDateString()} · {d.campaignName}
            </div>
          ))}
        </div>
      )}

      {data && (data.posts || 0) === 0 && (
        <div style={styles.card}>
          <h3 style={{ ...styles.h2, fontSize: 15 }}>Start here</h3>
          <p style={styles.sub}>No campaign posts yet. Create a campaign, generate a week or a quarter of posts, review them, publish to GoHighLevel.</p>
          <div style={styles.row}>
            <button type="button" style={styles.btn} onClick={() => onNavigate && onNavigate("campaign")}>Open campaign builder</button>
            <button type="button" style={styles.btnGhost} onClick={() => onNavigate && onNavigate("video-studio")}>Video studio</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Speech-to-text mic (browser built-in Web Speech API — zero cost, no server) ──

let mpMicStyleInjected = false;
function injectMicStyle() {
  if (mpMicStyleInjected || typeof document === "undefined") return;
  mpMicStyleInjected = true;
  const el = document.createElement("style");
  el.textContent = "@keyframes mp-mic-pulse { 0% { box-shadow: 0 0 0 0 rgba(255,92,122,0.55); } 70% { box-shadow: 0 0 0 9px rgba(255,92,122,0); } 100% { box-shadow: 0 0 0 0 rgba(255,92,122,0); } }";
  document.head.appendChild(el);
}

export function DictateMic({ onText, style }) {
  injectMicStyle();
  const [listening, setListening] = useState(false);
  const recRef = useRef(null);
  const supported = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
  if (!supported) return null;

  const stop = () => {
    try { recRef.current && recRef.current.stop(); } catch (e) { void e; }
    setListening(false);
  };

  const toggle = () => {
    if (listening) { stop(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = "en-US";
    rec.onresult = (ev) => {
      let out = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) out += ev.results[i][0].transcript;
      }
      if (out.trim()) onText(out.trim());
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch (e) {
      setListening(false);
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      title={listening ? "Stop dictating" : "Dictate — speak instead of typing"}
      style={{
        background: listening ? COLORS.danger : COLORS.cardAlt,
        color: listening ? "#fff" : COLORS.teal,
        border: `1px solid ${listening ? COLORS.danger : COLORS.border}`,
        borderRadius: "50%", width: 30, height: 30, fontSize: 14, cursor: "pointer",
        display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        animation: listening ? "mp-mic-pulse 1.2s infinite" : "none",
        ...(style || {}),
      }}
    >
      {listening ? "■" : "🎙"}
    </button>
  );
}

// Textarea with a dictation mic pinned top-right.
export function DictateTextarea({ value, onChange, rows = 3, placeholder, style }) {
  return (
    <div style={{ position: "relative" }}>
      <textarea
        style={{ ...styles.textarea, paddingRight: 38, ...(style || {}) }}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      <DictateMic
        style={{ position: "absolute", top: 6, right: 6 }}
        onText={(t) => onChange(value ? `${value.replace(/\s+$/, "")} ${t}` : t)}
      />
    </div>
  );
}

// ─── Video Studio ────────────────────────────────────────────────────────────

// ─── Multi-scene video: brief → AI scene plan → editable scenes → assembled final ──

function MultiScenePanel({ client, images, onDone }) {
  const [brief, setBrief] = useState("");
  const [totalSeconds, setTotalSeconds] = useState(30);
  const [scenes, setScenes] = useState([]);
  const [transition, setTransition] = useState("fade");
  const [logoImageId, setLogoImageId] = useState("");
  const [uploaded, setUploaded] = useState([]);
  const [busy, setBusy] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const pollRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => () => { if (pollRef.current) clearTimeout(pollRef.current); }, []);

  const generated = Array.isArray(images) ? images : [];
  const allImages = [
    ...uploaded.map((u) => ({ id: u.id, prompt: u.name || "uploaded image", uploaded: true })),
    ...generated,
  ];

  const planWithAI = async () => {
    if (!brief.trim()) { setError("Describe the video first — what should it say and show?"); return; }
    setPlanning(true); setError(""); setMsg("");
    try {
      const res = await fetch("/api/video/plan-scenes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brief: brief.trim(), totalSeconds, clientName: client?.businessName || "" }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "planning failed");
      setScenes(d.scenes.map((sc) => ({ ...sc, sourceImageId: "" })));
      setMsg(`${d.scenes.length} scenes planned — edit any of them before generating.`);
    } catch (e) { setError(e.message); }
    setPlanning(false);
  };

  const setScene = (i, patch) => setScenes((prev) => prev.map((sc, idx) => idx === i ? { ...sc, ...patch } : sc));

  const uploadImage = async (file, asLogo) => {
    if (!file) return;
    const data = await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1] || "");
      r.readAsDataURL(file);
    });
    try {
      const res = await fetch("/api/video/upload-image", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mime: file.type || "image/png", dataBase64: data }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "upload failed");
      setUploaded((prev) => [{ id: d.id, name: file.name }, ...prev]);
      if (asLogo) setLogoImageId(d.id);
      setMsg(asLogo ? "Logo uploaded and set as overlay." : "Image uploaded — pick it in any scene.");
    } catch (e) { setError(e.message); }
  };

  const pollJob = (jobId) => {
    fetch(`/api/video/jobs/${jobId}`).then((r) => r.json()).then((job) => {
      if (job.status === "done") {
        setBusy(false); setProgress("");
        setMsg("Video assembled — it is in the gallery below.");
        onDone && onDone();
        return;
      }
      if (job.status === "error") {
        setBusy(false); setProgress("");
        setError(job.error || "generation failed");
        return;
      }
      const elapsed = Math.round((Date.now() - job.startedAt) / 1000);
      const mins = Math.floor(elapsed / 60);
      setProgress(`${job.message || "Working…"} (${mins}m ${elapsed % 60}s)`);
      pollRef.current = setTimeout(() => pollJob(jobId), 5000);
    }).catch(() => {
      pollRef.current = setTimeout(() => pollJob(jobId), 7000);
    });
  };

  const generate = async () => {
    const valid = scenes.filter((sc) => sc.prompt && sc.prompt.trim());
    if (!valid.length) { setError("Plan scenes with AI or add scenes manually first."); return; }
    setBusy(true); setError(""); setMsg(""); setProgress("Submitting…");
    try {
      const res = await fetch("/api/video/scenes/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenes: valid,
          transition,
          clientName: client?.businessName || "",
          logoImageId: logoImageId || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || `Failed (${res.status})`);
      pollJob(d.jobId);
    } catch (e) { setBusy(false); setProgress(""); setError(e.message); }
  };

  return (
    <div>
      <label style={styles.label}>Video brief — what should it say and show? (or dictate it)</label>
      <DictateTextarea rows={3} value={brief} onChange={setBrief}
        placeholder="e.g. 30-second awareness ad for our spring soap line — warm, handmade feel, opening on the workshop, ending on the product lineup" />

      <div style={{ ...styles.row, marginTop: 10 }}>
        <label style={{ ...styles.label, margin: 0 }}>Total length
          <select style={{ ...styles.input, width: 90 }} value={totalSeconds} onChange={(e) => setTotalSeconds(+e.target.value)}>
            {[15, 30, 45, 60, 90, 120].map((v) => <option key={v} value={v}>{v}s</option>)}
          </select>
        </label>
        <label style={{ ...styles.label, margin: 0 }}>Transitions
          <select style={{ ...styles.input, width: 110 }} value={transition} onChange={(e) => setTransition(e.target.value)}>
            <option value="fade">crossfade</option>
            <option value="cut">hard cuts</option>
          </select>
        </label>
        <label style={{ ...styles.label, margin: 0 }}>Logo overlay (optional)
          <select style={{ ...styles.input, width: 200 }} value={logoImageId} onChange={(e) => setLogoImageId(e.target.value)}>
            <option value="">— none —</option>
            {allImages.map((im) => <option key={im.id} value={im.id}>{(im.prompt || im.id).slice(0, 36)}</option>)}
          </select>
        </label>
        <button type="button" style={{ ...styles.btnGhost, marginTop: 14 }} disabled={planning} onClick={planWithAI}>
          {planning ? "Planning…" : scenes.length ? "Re-plan scenes with AI" : "Plan scenes with AI"}
        </button>
        <button type="button" style={{ ...styles.btnGhost, marginTop: 14 }}
          onClick={() => fileRef.current && fileRef.current.click()}>
          Upload image / logo
        </button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: "none" }}
          onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ""; uploadImage(f, false); }} />
      </div>

      {uploaded.length > 0 && (
        <div style={{ ...styles.row, marginTop: 8 }}>
          {uploaded.map((u) => (
            <div key={u.id} style={{ textAlign: "center" }}>
              <img src={`/api/video/image/${u.id}`} alt={u.name} style={{ width: 72, height: 48, objectFit: "cover", borderRadius: 6, border: `1px solid ${COLORS.border}` }} />
              <div style={{ ...styles.muted, fontSize: 10, maxWidth: 80, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</div>
              <button type="button" style={{ ...styles.btnGhost, fontSize: 10, padding: "2px 8px", marginTop: 2 }} onClick={() => setLogoImageId(u.id)}>use as logo</button>
            </div>
          ))}
        </div>
      )}

      {scenes.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <label style={styles.label}>Scene plan — edit anything before generating ({scenes.length} scenes)</label>
          {scenes.map((sc, i) => (
            <div key={i} style={{ background: COLORS.cardAlt, borderRadius: 10, padding: 10, marginBottom: 8 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                <span style={{ color: COLORS.teal, fontWeight: 700, fontSize: 12, marginTop: 8, flexShrink: 0 }}>#{i + 1}</span>
                <div style={{ flex: 1 }}>
                  <DictateTextarea rows={2} value={sc.prompt} onChange={(v) => setScene(i, { prompt: v })} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4, flexShrink: 0 }}>
                  <select style={{ ...styles.input, width: 70 }} value={sc.seconds} onChange={(e) => setScene(i, { seconds: +e.target.value })}>
                    {[2, 3, 4, 5, 6, 8, 10].map((v) => <option key={v} value={v}>{v}s</option>)}
                  </select>
                  <select style={{ ...styles.input, width: 70, fontSize: 10 }} value={sc.sourceImageId || ""} title="Animate an image as this scene's first frame"
                    onChange={(e) => setScene(i, { sourceImageId: e.target.value || "" })}>
                    <option value="">t2v</option>
                    {allImages.map((im) => <option key={im.id} value={im.id}>img</option>)}
                  </select>
                  <button type="button" style={{ ...styles.btnGhost, fontSize: 10, padding: "2px 6px", color: COLORS.danger, borderColor: "transparent" }}
                    onClick={() => setScenes((prev) => prev.filter((_, idx) => idx !== i))}>✕</button>
                </div>
              </div>
            </div>
          ))}
          <button type="button" style={{ ...styles.btnGhost, fontSize: 11, marginBottom: 8 }}
            onClick={() => setScenes((prev) => [...prev, { prompt: "", seconds: 4, sourceImageId: "" }])}>
            + Add scene
          </button>
        </div>
      )}

      <div style={{ ...styles.row, marginTop: 10 }}>
        <button type="button" style={{ ...styles.btn, ...(busy ? styles.btnDisabled : {}) }} disabled={busy} onClick={generate}>
          {busy ? "Generating…" : scenes.length ? `Generate ${scenes.length}-scene video` : "Generate video"}
        </button>
        {scenes.length === 0 && (
          <button type="button" style={styles.btnGhost} disabled={busy}
            onClick={() => setScenes([{ prompt: "", seconds: 4, sourceImageId: "" }])}>
            Write scenes manually
          </button>
        )}
      </div>

      {progress && <p style={{ ...styles.muted, marginTop: 10 }}>{progress}</p>}
      {msg && <p style={styles.ok}>{msg}</p>}
      {error && <p style={styles.err}>{error}</p>}
    </div>
  );
}

export function VideoStudio({ client, images, onVideoReady }) {
  const [mode, setMode] = useState("single");
  const [uploadedImages, setUploadedImages] = useState([]);
  const uploadRef = useRef(null);
  const [prompt, setPrompt] = useState("");
  const [seconds, setSeconds] = useState(4);
  const [sourceImageId, setSourceImageId] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [videos, setVideos] = useState([]);
  const pollRef = useRef(null);

  const loadHistory = () => {
    fetch("/api/video/history").then((r) => r.ok ? r.json() : null).then((d) => {
      if (d && Array.isArray(d.videos)) setVideos(d.videos);
    }).catch(() => {});
  };

  useEffect(() => {
    fetch("/api/video/status").then((r) => r.json()).then(setStatus).catch(() => setStatus({ online: false }));
    loadHistory();
    return () => { if (pollRef.current) clearTimeout(pollRef.current); };
  }, []);

  const pollJob = (jobId) => {
    fetch(`/api/video/jobs/${jobId}`).then((r) => r.json()).then((job) => {
      if (job.status === "done") {
        setBusy(false);
        setProgress("");
        loadHistory();
        if (job.video && typeof onVideoReady === "function") onVideoReady(job.video);
        return;
      }
      if (job.status === "error") {
        setBusy(false);
        setProgress("");
        setError(job.error || "Video generation failed");
        return;
      }
      const elapsed = Math.round((Date.now() - job.startedAt) / 1000);
      setProgress(`${job.message || "Working…"} (${elapsed}s)`);
      pollRef.current = setTimeout(() => pollJob(jobId), 4000);
    }).catch(() => {
      pollRef.current = setTimeout(() => pollJob(jobId), 6000);
    });
  };

  const generate = async () => {
    if (!prompt.trim()) { setError("Describe the video first."); return; }
    setBusy(true); setError(""); setProgress("Submitting…");
    try {
      const res = await fetch("/api/video/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          seconds,
          clientName: client?.businessName || "",
          sourceImageId: sourceImageId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed (${res.status})`);
      pollJob(data.jobId);
    } catch (e) {
      setBusy(false); setProgress("");
      setError(e.message);
    }
  };

  const uploadSingleImage = async (file) => {
    if (!file) return;
    const data = await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1] || "");
      r.readAsDataURL(file);
    });
    try {
      const res = await fetch("/api/video/upload-image", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mime: file.type || "image/png", dataBase64: data }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "upload failed");
      setUploadedImages((prev) => [{ id: d.id, prompt: file.name || "uploaded image" }, ...prev]);
      setSourceImageId(d.id);
    } catch (e) { setError(e.message); }
  };

  const imageOptions = [...uploadedImages, ...(Array.isArray(images) ? images : [])];

  return (
    <div>
      <div style={styles.card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div>
            <h2 style={styles.h2}>Video Studio</h2>
            <p style={styles.sub}>Generate native audio+video clips on the fleet&apos;s own LTX 2.5 22B GPU — free lane, no paid APIs. Renders take 2-5 minutes.</p>
          </div>
          {status && (
            <Badge tone={status.online ? "good" : "danger"}>
              {status.online ? `LTX lane online` : "LTX lane offline"}
            </Badge>
          )}
        </div>

        <div style={{ ...styles.row, marginBottom: 10 }}>
          {[{ id: "single", label: "Single clip (2-10s)" }, { id: "scenes", label: "Multi-scene video (up to 2 min)" }].map((m) => (
            <button key={m.id} type="button" onClick={() => setMode(m.id)}
              style={{ ...styles.btnGhost, fontSize: 12, padding: "6px 14px", background: mode === m.id ? `${COLORS.teal}22` : "transparent", fontWeight: mode === m.id ? 700 : 400 }}>
              {m.label}
            </button>
          ))}
        </div>

        {mode === "scenes" ? (
          <MultiScenePanel client={client} images={images} onDone={loadHistory} />
        ) : (
        <>
        <label style={styles.label}>Video prompt</label>
        <DictateTextarea rows={3} value={prompt} onChange={setPrompt}
          placeholder="e.g. slow cinematic pan across handmade soap bars on a rustic wooden counter, warm morning window light, steam rising gently" />

        <div style={{ ...styles.row, marginTop: 10 }}>
          <label style={{ ...styles.label, margin: 0 }}>Duration
            <select style={{ ...styles.input, width: 90 }} value={seconds} onChange={(e) => setSeconds(+e.target.value)}>
              {[2, 3, 4, 5, 6, 8, 10].map((s) => <option key={s} value={s}>{s}s</option>)}
            </select>
          </label>
          <label style={{ ...styles.label, margin: 0 }}>Animate a generated image (optional)
            <select style={{ ...styles.input, width: 220 }} value={sourceImageId} onChange={(e) => setSourceImageId(e.target.value)}>
              <option value="">— text-to-video —</option>
              {imageOptions.map((im) => <option key={im.id} value={im.id}>{(im.prompt || im.id).slice(0, 40)}</option>)}
            </select>
          </label>
          <button type="button" style={{ ...styles.btnGhost, marginTop: 14 }} onClick={() => uploadRef.current && uploadRef.current.click()}>
            Upload image
          </button>
          <input ref={uploadRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: "none" }}
            onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ""; uploadSingleImage(f); }} />
          <button type="button" style={{ ...styles.btn, ...(busy ? styles.btnDisabled : {}), marginTop: 14 }} onClick={generate} disabled={busy}>
            {busy ? "Rendering…" : "Generate video"}
          </button>
        </div>

        {progress && <p style={{ ...styles.muted, marginTop: 10 }}>{progress}</p>}
        {error && <p style={styles.err}>{error}</p>}
        </>
        )}
      </div>

      {videos.length > 0 && (
        <div style={styles.card}>
          <h3 style={{ ...styles.h2, fontSize: 15 }}>Generated videos</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12, marginTop: 10 }}>
            {videos.map((v) => (
              <div key={v.id} style={{ background: COLORS.cardAlt, borderRadius: 10, padding: 10, border: `1px solid ${COLORS.border}` }}>
                <video controls preload="metadata" style={{ width: "100%", borderRadius: 8, background: "#000" }}
                  src={`/api/video/file/${v.id}`} />
                <div style={{ ...styles.muted, marginTop: 6 }}>{(v.prompt || "").slice(0, 80)}</div>
                <div style={{ ...styles.muted, fontSize: 11 }}>{v.seconds}s · {v.lane} · {new Date(v.createdAt).toLocaleDateString()}</div>
                {v.mediaBankUrl && (
                  <div style={{ marginTop: 6 }}>
                    <a href={v.mediaBankUrl} target="_blank" rel="noreferrer" style={{ color: COLORS.teal, fontSize: 11, wordBreak: "break-all" }}>media bank URL</a>
                    <button type="button" style={{ ...styles.btnGhost, marginLeft: 8, padding: "2px 8px", fontSize: 11 }}
                      onClick={() => { navigator.clipboard?.writeText(v.mediaBankUrl); }}>copy</button>
                  </div>
                )}
                <button type="button"
                  style={{ ...styles.btnGhost, marginTop: 6, padding: "2px 8px", fontSize: 11, color: COLORS.warn || "#e0a34a", borderColor: "transparent" }}
                  onClick={async () => {
                    if (!window.confirm("Delete this video? This cannot be undone.")) return;
                    try { await fetch(`/api/video/history/${encodeURIComponent(v.id)}`, { method: "DELETE" }); } catch { /* ignore */ }
                    setVideos((prev) => prev.filter((x) => x.id !== v.id));
                  }}>
                  Delete
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Campaign Builder ────────────────────────────────────────────────────────

const ALL_PLATFORMS = ["facebook", "instagram", "linkedin", "gbp", "tiktok", "youtube"];
const STATUS_TONES = { draft: "muted", generating: "warn", review: "good", scheduled: "good", published: "good" };

export function CampaignBuilder({ client, clients }) {
  const [templates, setTemplates] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [clientId, setClientId] = useState(client?.id || "");
  const [mode, setMode] = useState("template");
  const [templateId, setTemplateId] = useState("");
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [name, setName] = useState("");
  const [objective, setObjective] = useState("");
  const [bigIdea, setBigIdea] = useState("");
  const [keyMessages, setKeyMessages] = useState("");
  const [weeks, setWeeks] = useState(4);
  const [postsPerWeek, setPostsPerWeek] = useState(3);
  const [platforms, setPlatforms] = useState(["facebook", "instagram", "linkedin"]);
  const [autoRead, setAutoRead] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [batches, setBatches] = useState({});
  const [expanded, setExpanded] = useState({});

  const allClients = Array.isArray(clients) && clients.length ? clients : (client ? [client] : []);

  const load = () => {
    fetch("/api/campaigns/templates").then((r) => r.json()).then((d) => setTemplates(d.templates || [])).catch(() => {});
    fetch("/api/campaigns/list").then((r) => r.json()).then((d) => setCampaigns(d.campaigns || [])).catch(() => {});
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { if (client?.id && !clientId) setClientId(client.id); }, [client?.id]); // eslint-disable-line

  // poll running batches
  useEffect(() => {
    const running = campaigns.filter((c) => c.status === "generating");
    if (!running.length) return;
    const timer = setInterval(() => {
      running.forEach((c) => {
        fetch(`/api/campaigns/batch?campaignId=${encodeURIComponent(c.id)}`).then((r) => r.json()).then((d) => {
          setBatches((b) => ({ ...b, [c.id]: d.batch }));
          if (d.batch && d.batch.status === "done") load();
        }).catch(() => {});
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [campaigns]);

  const togglePlatform = (p) => setPlatforms((cur) => cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]);
  const totalPosts = mode === "custom" ? weeks * postsPerWeek : (templates.find((t) => t.id === templateId)?.weeks || 0) * (templates.find((t) => t.id === templateId)?.postsPerWeek || 0);

  const create = async () => {
    if (!clientId) { setMessage("Pick a client."); return; }
    if (mode === "template" && !templateId) { setMessage("Pick a template or switch to custom."); return; }
    if (mode === "custom" && !platforms.length) { setMessage("Pick at least one platform."); return; }
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/campaigns/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          create: {
            name: name.trim() || undefined, clientId,
            templateId: mode === "template" ? templateId : undefined,
            startDate, objective, bigIdea, keyMessages,
            custom: mode === "custom" ? { weeks, postsPerWeek, platforms } : undefined,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed (${res.status})`);
      const camp = data.campaign;
      setMessage(`Campaign created — ${camp.plannedPosts.length} posts planned${autoRead ? ", writing audience read…" : "."}`);
      setName("");
      if (autoRead) {
        fetch("/api/campaigns/generate", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ generateAudienceRead: { campaignId: camp.id } }),
        }).then(() => { setMessage(`Campaign ready — ${camp.plannedPosts.length} posts planned, audience read written.`); load(); }).catch(() => load());
      }
      load();
    } catch (e) { setMessage(e.message); } finally { setBusy(false); }
  };

  const removeCampaign = async (campaignId, name) => {
    if (!window.confirm(`Delete campaign "${name}"? This removes the plan and all generated posts. This cannot be undone.`)) return;
    try {
      const res = await fetch(`/api/campaigns/${campaignId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete failed");
      setCampaigns((prev) => prev.filter((c) => c.id !== campaignId));
    } catch (e) {
      setMessage("Delete failed: " + e.message);
    }
  };

  const generate = async (id) => {
    setBatches((b) => ({ ...b, [id]: { status: "running", done: 0, total: 0 } }));
    await fetch("/api/campaigns/generate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId: id }),
    });
    load();
  };

  const saveBrain = async (camp, fields) => {
    await fetch("/api/campaigns/generate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updateBrain: { campaignId: camp.id, ...fields } }),
    });
    load();
  };

  return (
    <div>
      <div style={styles.card}>
        <h2 style={styles.h2}>Campaign builder</h2>
        <p style={styles.sub}>
          Build the brain first — objective, big idea, key messages. Generation writes native posts per platform
          (up to a full quarter), each fact-checked against client facts. Free fleet lanes only.
        </p>

        <div style={{ ...styles.row }}>
          <select style={{ ...styles.input, flex: 1, minWidth: 150 }} value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="">Client…</option>
            {allClients.map((c) => <option key={c.id} value={c.id}>{c.businessName || c.name}</option>)}
          </select>
          <input style={{ ...styles.input, flex: 1, minWidth: 150 }} placeholder="Campaign name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
          <input style={{ ...styles.input, width: 140 }} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <div style={{ display: "flex", border: `1px solid ${COLORS.border}`, borderRadius: 8, overflow: "hidden" }}>
            <button type="button" onClick={() => setMode("template")} style={{ ...styles.btnGhost, border: 0, borderRadius: 0, background: mode === "template" ? COLORS.teal : "transparent", color: mode === "template" ? "#04241D" : COLORS.teal }}>Template</button>
            <button type="button" onClick={() => setMode("custom")} style={{ ...styles.btnGhost, border: 0, borderRadius: 0, background: mode === "custom" ? COLORS.teal : "transparent", color: mode === "custom" ? "#04241D" : COLORS.teal }}>Custom schedule</button>
          </div>
        </div>

        {mode === "template" ? (
          <select style={{ ...styles.input, marginTop: 8 }} value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            <option value="">Template…</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name} — {t.weeks * t.postsPerWeek} posts</option>)}
          </select>
        ) : (
          <div style={{ marginTop: 8 }}>
            <div style={styles.row}>
              <label style={{ ...styles.label, margin: 0 }}>Weeks (up to 13)
                <input style={{ ...styles.input, width: 64 }} type="number" min="1" max="13" value={weeks} onChange={(e) => setWeeks(Math.min(13, Math.max(1, +e.target.value || 1)))} />
              </label>
              <label style={{ ...styles.label, margin: 0 }}>Posts/week
                <input style={{ ...styles.input, width: 64 }} type="number" min="1" max="7" value={postsPerWeek} onChange={(e) => setPostsPerWeek(Math.min(7, Math.max(1, +e.target.value || 1)))} />
              </label>
              <span style={{ color: COLORS.teal, fontSize: 12 }}>{totalPosts} posts total</span>
            </div>
            <div style={{ ...styles.row, marginTop: 8 }}>
              {ALL_PLATFORMS.map((p) => (
                <button key={p} type="button" onClick={() => togglePlatform(p)} style={{
                  ...styles.btnGhost, borderRadius: 20, fontSize: 11,
                  background: platforms.includes(p) ? `${COLORS.teal}22` : "transparent",
                }}>{p}</button>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8, marginTop: 10 }}>
          <DictateTextarea rows={2} placeholder="Objective — what should this campaign achieve?" value={objective} onChange={setObjective} />
          <DictateTextarea rows={2} placeholder="Big idea — one value, one job, every post serves it" value={bigIdea} onChange={setBigIdea} />
          <DictateTextarea rows={2} placeholder="Key messages to reinforce (one per line)" value={keyMessages} onChange={setKeyMessages} />
        </div>

        <div style={{ ...styles.row, justifyContent: "flex-end", marginTop: 10 }}>
          <label style={{ ...styles.muted, display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={autoRead} onChange={(e) => setAutoRead(e.target.checked)} /> auto-write audience read
          </label>
          <button type="button" style={{ ...styles.btn, ...(busy ? styles.btnDisabled : {}) }} onClick={create} disabled={busy}>
            {busy ? "Creating…" : "Create campaign"}
          </button>
        </div>
        {message && <p style={styles.ok}>{message}</p>}
      </div>

      {campaigns.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 12 }}>
          {campaigns.map((c) => {
            const batch = batches[c.id];
            const isOpen = expanded[c.id];
            const clientName = (allClients.find((x) => x.id === c.clientId) || {}).businessName || c.clientId;
            const flagged = (c.deliverables || []).filter((d) => d.fabricationClean === false);
            return (
              <div key={c.id} style={styles.card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ color: COLORS.white, fontSize: 14 }}>{c.name}</strong>
                  <Badge tone={STATUS_TONES[c.status] === "warn" ? "warn" : c.status === "review" ? "good" : "muted"}>{c.status}</Badge>
                </div>
                <div style={styles.muted}>{clientName} · {(c.plannedPosts || []).length} posts · {(c.platforms || []).join(", ")}</div>

                {batch && batch.status === "running" && (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ background: COLORS.cardAlt, borderRadius: 6, height: 16, overflow: "hidden", position: "relative" }}>
                      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${batch.total ? Math.round((batch.done / batch.total) * 100) : 5}%`, background: `${COLORS.teal}44`, transition: "width 0.4s" }} />
                      <span style={{ position: "relative", fontSize: 11, paddingLeft: 8, color: COLORS.white }}>{batch.done}/{batch.total || "?"} generated</span>
                    </div>
                  </div>
                )}

                {c.generatedAt && (
                  <div style={{ ...styles.muted, marginTop: 6 }}>
                    {(c.deliverables || []).length} posts written
                    {flagged.length > 0 && <span style={{ color: COLORS.warn }}> · ⚠ {flagged.length} flagged for invented claims</span>}
                  </div>
                )}

                <div style={{ ...styles.row, marginTop: 8 }}>
                  {(c.status === "draft" || c.status === "review") && (
                    <button type="button" style={{ ...styles.btn, fontSize: 12, padding: "6px 12px" }} onClick={() => generate(c.id)}
                      disabled={batch && batch.status === "running"}>
                      {batch && batch.status === "running" ? "Generating…" : c.generatedAt ? "Regenerate content" : "Generate all posts"}
                    </button>
                  )}
                  <button type="button" style={styles.btnGhost} onClick={() => setExpanded((e) => ({ ...e, [c.id]: !isOpen }))}>
                    {isOpen ? "Hide" : "Brain & posts"}
                  </button>
                  <button type="button"
                    style={{ ...styles.btnGhost, fontSize: 12 }}
                    title="Download a clean client-facing HTML copy of this campaign's approved posts"
                    onClick={() => { window.location.href = `/api/campaigns/${c.id}/export`; }}>
                    Export
                  </button>
                  <button type="button"
                    style={{ ...styles.btnGhost, marginLeft: "auto", color: COLORS.warn || "#e0a34a", borderColor: "transparent", fontSize: 12 }}
                    onClick={() => removeCampaign(c.id, c.name)}
                    disabled={batch && batch.status === "running"}>
                    Delete
                  </button>
                </div>

                {isOpen && (
                  <div style={{ marginTop: 10 }}>
                    {Array.isArray(c.creativeAssets) && c.creativeAssets.length > 0 && (
                      <div style={{ marginBottom: 10 }}>
                        <div style={{ ...styles.muted, marginBottom: 6 }}>Approved Creative Studio assets</div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {c.creativeAssets.map((asset) => {
                            const previewable = ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(String(asset.mimeType || "").toLowerCase());
                            return (
                              <a key={asset.fileId} href={asset.downloadPath} target="_blank" rel="noreferrer" title={`${asset.filename} · ${asset.width}×${asset.height}`}>
                                {previewable ? (
                                  <img src={asset.downloadPath} alt={asset.filename || "Approved creative asset"} style={{ width: 112, height: 72, objectFit: "cover", borderRadius: 6, border: `1px solid ${COLORS.border}`, display: "block" }} />
                                ) : (
                                  <div style={{ width: 112, height: 72, borderRadius: 6, border: `1px solid ${COLORS.border}`, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 6, color: COLORS.muted, fontSize: 11 }}>
                                    {(asset.mimeType || "file").replace("image/", "").toUpperCase()} asset
                                  </div>
                                )}
                              </a>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <BrainEditor campaign={c} onSave={(fields) => saveBrain(c, fields)} />
                    {(c.deliverables || []).length > 0 && (
                      <div style={{ marginTop: 10, maxHeight: 300, overflow: "auto" }}>
                        {c.deliverables.map((d) => (
                          <DeliverableCard key={d.id} d={d} campaignId={c.id} onChanged={load} />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── GHL publish modal: preview payload → confirm → publish/schedule ──

function PublishModal({ deliverable, campaignId, onClose, onPublished }) {
  const [accounts, setAccounts] = useState(null);
  const [selected, setSelected] = useState([]);
  const [when, setWhen] = useState("");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    fetch("/api/ghl/accounts").then((r) => r.json()).then((d) => {
      const list = Array.isArray(d.accounts) ? d.accounts : Array.isArray(d) ? d : [];
      setAccounts(list);
      if (list.length === 1) setSelected([list[0].id]);
    }).catch(() => setAccounts([]));
  }, []);

  const toggle = (id) => setSelected((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);

  const buildBody = (dryRun) => ({
    summary: deliverable.content,
    accountIds: selected,
    ...(when ? { scheduleDate: new Date(when).toISOString() } : {}),
    ...(dryRun ? { dryRun: true } : {}),
  });

  const doPreview = async () => {
    if (!selected.length) { setError("Pick at least one social account."); return; }
    setBusy(true); setError(""); setPreview(null);
    try {
      const res = await fetch("/api/ghl/publish", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildBody(true)),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "preview failed");
      setPreview(d);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const doPublish = async () => {
    setBusy(true); setError("");
    try {
      const mode = when ? "schedule" : "publish";
      const res = await fetch(`/api/ghl/${mode}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildBody(false)),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "publish failed");
      await fetch("/api/campaigns/deliverable", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, deliverableId: deliverable.id, action: "markPublished", ghlResult: { mode, at: new Date().toISOString() } }),
      });
      setDone(when ? "Scheduled in GoHighLevel." : "Published to GoHighLevel.");
      onPublished && onPublished();
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(4,8,16,0.78)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}
      onClick={onClose}>
      <div style={{ ...styles.card, maxWidth: 560, width: "100%", maxHeight: "86vh", overflow: "auto" }} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ ...styles.h2, fontSize: 16 }}>Publish to GoHighLevel</h3>
        <p style={styles.sub}>{when ? "Will be scheduled." : "Will publish immediately."} Nothing leaves until you confirm the preview.</p>

        <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, color: COLORS.muted, fontFamily: "inherit", background: COLORS.cardAlt, borderRadius: 8, padding: 10, maxHeight: 120, overflow: "auto" }}>{deliverable.content}</pre>

        <label style={styles.label}>Accounts</label>
        {accounts === null ? <p style={styles.muted}>Loading accounts…</p> : accounts.length === 0 ? (
          <p style={styles.err}>No social accounts connected in GoHighLevel. Connect them in your GHL sub-account first.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {accounts.map((a) => (
              <label key={a.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: COLORS.white, cursor: "pointer" }}>
                <input type="checkbox" checked={selected.includes(a.id)} onChange={() => toggle(a.id)} />
                {a.name || a.id} <span style={{ color: COLORS.muted, fontSize: 11 }}>({a.platform || a.type || "account"})</span>
              </label>
            ))}
          </div>
        )}

        <label style={styles.label}>Schedule time (leave empty to publish now)</label>
        <input type="datetime-local" style={{ ...styles.input, width: 240 }} value={when} onChange={(e) => setWhen(e.target.value)} />

        {preview && (
          <div style={{ marginTop: 10, background: COLORS.cardAlt, borderRadius: 8, padding: 10, fontSize: 12, color: COLORS.good }}>
            Preview validated — payload accepted by GHL account checks.
            <div style={{ color: COLORS.muted, marginTop: 4 }}>
              {(preview.selectedAccounts || []).map((a) => a.name || a.id).join(", ")} · {when ? "scheduled " + new Date(when).toLocaleString() : "publish now"}
            </div>
          </div>
        )}

        {error && <p style={styles.err}>{error}</p>}
        {done ? (
          <div>
            <p style={styles.ok}>{done}</p>
            <button type="button" style={{ ...styles.btn, marginTop: 8 }} onClick={onClose}>Close</button>
          </div>
        ) : (
          <div style={{ ...styles.row, marginTop: 12 }}>
            {!preview ? (
              <button type="button" style={styles.btn} disabled={busy || !accounts || !accounts.length} onClick={doPreview}>
                {busy ? "Checking…" : "Preview payload"}
              </button>
            ) : (
              <button type="button" style={styles.btn} disabled={busy} onClick={doPublish}>
                {busy ? "Sending…" : when ? "Confirm — schedule it" : "Confirm — publish now"}
              </button>
            )}
            <button type="button" style={styles.btnGhost} onClick={onClose}>Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── One campaign deliverable: edit / approve / reject / publish ──

function DeliverableCard({ d, campaignId, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(d.content || "");
  const [publishing, setPublishing] = useState(false);
  const [msg, setMsg] = useState("");

  const patch = async (action, extra) => {
    const res = await fetch("/api/campaigns/deliverable", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId, deliverableId: d.id, action, ...(extra || {}) }),
    });
    if (res.ok) onChanged && onChanged();
  };

  const status = d.reviewStatus || "draft";
  const tone = status === "approved" ? "good" : status === "rejected" ? "danger" : status === "published" ? "good" : "muted";
  const fabTone = d.fabricationClean === false ? "warn" : d.fabricationClean === null ? "muted" : "good";

  return (
    <details style={{ marginBottom: 6, background: COLORS.cardAlt, borderRadius: 8, padding: 8 }}>
      <summary style={{ cursor: "pointer", fontSize: 12, color: COLORS.white }}>
        <Badge tone={fabTone}>{d.fabricationClean === false ? "⚠ check" : d.fabricationClean === null ? "edited" : "✓"}</Badge>
        {" "}<Badge tone={tone}>{status}</Badge>
        {" "}{d.platform} · {d.pillar} · {new Date(d.scheduledAt).toLocaleDateString()}
      </summary>

      {editing ? (
        <div style={{ marginTop: 8 }}>
          <DictateTextarea rows={7} value={draft} onChange={setDraft} />
          <div style={{ ...styles.row, marginTop: 6 }}>
            <button type="button" style={{ ...styles.btn, fontSize: 11, padding: "4px 10px" }}
              onClick={async () => { await patch("edit", { content: draft }); setEditing(false); setMsg("Edit saved."); }}>
              Save edit
            </button>
            <button type="button" style={{ ...styles.btnGhost, fontSize: 11, padding: "4px 10px" }} onClick={() => { setEditing(false); setDraft(d.content || ""); }}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, color: COLORS.muted, fontFamily: "inherit", marginTop: 8 }}>{d.content}</pre>
      )}

      {d.fabricationClean === false && d.fabricationFlags && d.fabricationFlags.length > 0 && (
        <div style={{ color: COLORS.warn, fontSize: 11, marginTop: 6 }}>
          Unsupported claims: {d.fabricationFlags.join(" · ")}
        </div>
      )}

      <div style={{ ...styles.row, marginTop: 8 }}>
        {status !== "approved" && status !== "published" && (
          <button type="button" style={{ ...styles.btnGhost, fontSize: 11, padding: "3px 10px", color: COLORS.good, borderColor: COLORS.good }}
            onClick={() => patch("approve")}>Approve</button>
        )}
        {status === "approved" && (
          <button type="button" style={{ ...styles.btnGhost, fontSize: 11, padding: "3px 10px" }} onClick={() => patch("unapprove")}>Unapprove</button>
        )}
        {status !== "rejected" && status !== "published" && (
          <button type="button" style={{ ...styles.btnGhost, fontSize: 11, padding: "3px 10px", color: COLORS.danger, borderColor: "transparent" }}
            onClick={() => patch("reject")}>Reject</button>
        )}
        {status !== "published" && (
          <button type="button" style={{ ...styles.btnGhost, fontSize: 11, padding: "3px 10px" }} onClick={() => { setDraft(d.content || ""); setEditing(true); }}>
            Edit
          </button>
        )}
        {(status === "approved") && (
          <button type="button" style={{ ...styles.btn, fontSize: 11, padding: "4px 12px" }} onClick={() => setPublishing(true)}>
            Publish →
          </button>
        )}
        {status === "published" && d.publishedAt && (
          <span style={{ ...styles.muted, fontSize: 11 }}>published {new Date(d.publishedAt).toLocaleString()}</span>
        )}
      </div>
      {msg && <p style={styles.ok}>{msg}</p>}

      {publishing && (
        <PublishModal deliverable={d} campaignId={campaignId} onClose={() => setPublishing(false)}
          onPublished={() => { setPublishing(false); onChanged && onChanged(); }} />
      )}
    </details>
  );
}

function BrainEditor({ campaign, onSave }) {
  const [objective, setObjective] = useState(campaign.objective || "");
  const [bigIdea, setBigIdea] = useState(campaign.bigIdea || "");
  const [keyMessages, setKeyMessages] = useState(campaign.keyMessages || "");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  const genRead = async () => {
    setBusy("read"); setMsg("");
    try {
      const res = await fetch("/api/campaigns/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ generateAudienceRead: { campaignId: campaign.id } }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "failed");
      setMsg("Audience read generated.");
      onSave({});
    } catch (e) { setMsg(e.message); } finally { setBusy(""); }
  };

  return (
    <div style={{ borderTop: `1px solid ${COLORS.border}`, paddingTop: 8 }}>
      <label style={styles.label}>Objective</label>
      <DictateTextarea rows={2} value={objective} onChange={setObjective} />
      <label style={styles.label}>Big idea</label>
      <DictateTextarea rows={2} value={bigIdea} onChange={setBigIdea} />
      <label style={styles.label}>Key messages</label>
      <DictateTextarea rows={2} value={keyMessages} onChange={setKeyMessages} />
      <div style={{ ...styles.row, marginTop: 8 }}>
        <button type="button" style={{ ...styles.btn, fontSize: 12, padding: "6px 12px" }} disabled={!!busy}
          onClick={async () => { setBusy("save"); await onSave({ objective, bigIdea, keyMessages }); setBusy(""); setMsg("Brain saved — next generation uses it."); }}>
          {busy === "save" ? "Saving…" : "Save brain"}
        </button>
        <button type="button" style={styles.btnGhost} onClick={genRead} disabled={!!busy}>
          {busy === "read" ? "Writing…" : campaign.audienceRead ? "Regenerate audience read" : "Generate audience read"}
        </button>
      </div>
      {msg && <p style={styles.ok}>{msg}</p>}
      {campaign.audienceRead && (
        <details style={{ marginTop: 8 }}>
          <summary style={{ cursor: "pointer", fontSize: 12, color: COLORS.teal }}>Audience read (injected into every post)</summary>
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 11, color: COLORS.muted, fontFamily: "inherit", background: COLORS.cardAlt, borderRadius: 8, padding: 10, maxHeight: 240, overflow: "auto" }}>{campaign.audienceRead}</pre>
        </details>
      )}
    </div>
  );
}

// ─── Client Uploads ──────────────────────────────────────────────────────────

export function ClientUploads({ client, onUpdated }) {
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const logoRef = useRef(null);
  const assetRef = useRef(null);
  const factsRef = useRef(null);

  const upload = (kind, file) => {
    if (!file) return;
    setBusy(kind); setMessage("");
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result || "");
        const dataBase64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
        const res = await fetch(`/api/clients/${client.id}/upload`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind, filename: file.name, mime: file.type || "application/octet-stream", dataBase64 }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Failed (${res.status})`);
        if (kind === "facts") {
          setMessage(data.factsAdded > 0
            ? `${data.factsAdded} facts added from ${data.filename}${data.factsSkippedDupes ? ` (${data.factsSkippedDupes} dupes skipped)` : ""}`
            : (data.note || "Stored, no facts extracted"));
        } else {
          setMessage(kind === "logo" ? "Logo uploaded" : `${data.filename} uploaded`);
        }
        onUpdated && onUpdated(data.client);
      } catch (e) {
        setMessage(`Upload failed: ${e.message}`);
      } finally {
        setBusy("");
      }
    };
    reader.readAsDataURL(file);
  };

  const [auditUrl, setAuditUrl] = useState(client.website || "");
  const [auditBusy, setAuditBusy] = useState("");
  const audit = client.brandAudit;

  const runAudit = async () => {
    if (!auditUrl.trim()) { setMessage("Enter the client's website URL first."); return; }
    setAuditBusy("run"); setMessage("");
    try {
      const res = await fetch(`/api/clients/${client.id}/audit`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: auditUrl.trim() }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "audit failed");
      setMessage("Brand audit complete — review it below, then apply it.");
      onUpdated && onUpdated({ ...client, brandAudit: d.audit });
    } catch (e) { setMessage(`Audit failed: ${e.message}`); }
    setAuditBusy("");
  };

  const applyAudit = async () => {
    setAuditBusy("apply"); setMessage("");
    try {
      const res = await fetch(`/api/clients/${client.id}/audit/apply`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "apply failed");
      setMessage(`Applied — voice updated, ${d.applied ? d.applied.factsAdded : 0} facts merged.`);
      onUpdated && onUpdated(d.client);
    } catch (e) { setMessage(`Apply failed: ${e.message}`); }
    setAuditBusy("");
  };

  const files = Array.isArray(client.files) ? client.files : [];

  return (
    <div style={{ ...styles.card, marginTop: 12 }}>
      <h3 style={{ ...styles.h2, fontSize: 15 }}>Files &amp; brand assets</h3>
      <p style={styles.sub}>
        Upload the client&apos;s logo, brand images, and fact/proof documents. Text files (.txt, .md, .csv)
        are mined line-by-line into client facts — every generation uses them.
      </p>

      {client.logoUrl && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "8px 0" }}>
          <img src={client.logoUrl} alt="client logo" style={{ maxHeight: 48, maxWidth: 160, borderRadius: 6, background: "#fff", padding: 4 }} />
          <span style={styles.muted}>current logo</span>
        </div>
      )}

      <input ref={logoRef} type="file" accept="image/*" hidden onChange={(e) => { upload("logo", e.target.files[0]); e.target.value = ""; }} />
      <input ref={assetRef} type="file" hidden onChange={(e) => { upload("asset", e.target.files[0]); e.target.value = ""; }} />
      <input ref={factsRef} type="file" accept=".txt,.md,.csv,.json,.html,text/*" hidden onChange={(e) => { upload("facts", e.target.files[0]); e.target.value = ""; }} />

      <div style={styles.row}>
        <button type="button" style={{ ...styles.btn, fontSize: 12, padding: "6px 12px" }} disabled={!!busy} onClick={() => logoRef.current.click()}>
          {busy === "logo" ? "Uploading…" : "Upload logo"}
        </button>
        <button type="button" style={{ ...styles.btn, fontSize: 12, padding: "6px 12px" }} disabled={!!busy} onClick={() => assetRef.current.click()}>
          {busy === "asset" ? "Uploading…" : "Upload brand file"}
        </button>
        <button type="button" style={{ ...styles.btn, fontSize: 12, padding: "6px 12px" }} disabled={!!busy} onClick={() => factsRef.current.click()}>
          {busy === "facts" ? "Extracting…" : "Upload facts document"}
        </button>
      </div>

      {message && <p style={message.startsWith("Upload failed") ? styles.err : styles.ok}>{message}</p>}

      {files.length > 0 && (
        <ul style={{ fontSize: 12, paddingLeft: 18, marginTop: 8, color: COLORS.muted }}>
          {files.map((f, realIdx) => ({ f, realIdx })).slice(-12).reverse().map(({ f, realIdx }, i) => (
            <li key={i} style={{ marginBottom: 3 }}>
              <a href={f.url} target="_blank" rel="noreferrer" style={{ color: COLORS.teal }}>{f.name}</a>
              {" "}— {f.kind}{f.bytes ? `, ${(f.bytes / 1024).toFixed(0)}KB` : ""}
              {" "}
              <button type="button"
                style={{ ...styles.btnGhost, padding: "0 6px", fontSize: 10, color: COLORS.warn || "#e0a34a", borderColor: "transparent" }}
                onClick={async () => {
                  if (!window.confirm(`Remove ${f.name} from this client?`)) return;
                  try {
                    const res = await fetch(`/api/clients/${client.id}/files/${realIdx}`, { method: "DELETE" });
                    const d = await res.json();
                    if (res.ok && d.client) onUpdated && onUpdated(d.client);
                  } catch { /* ignore */ }
                }}>
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div style={{ borderTop: `1px solid ${COLORS.border}`, marginTop: 12, paddingTop: 10 }}>
        <label style={styles.label}>Brand audit — learn this client's voice from their website</label>
        <div style={styles.row}>
          <input style={{ ...styles.input, flex: 1, minWidth: 180 }} placeholder="https://clientsite.com"
            value={auditUrl} onChange={(e) => setAuditUrl(e.target.value)} />
          <button type="button" style={{ ...styles.btn, fontSize: 12, padding: "6px 12px" }} disabled={!!auditBusy} onClick={runAudit}>
            {auditBusy === "run" ? "Auditing…" : audit ? "Re-run audit" : "Run audit"}
          </button>
          {audit && (
            <button type="button" style={styles.btnGhost} disabled={!!auditBusy} onClick={applyAudit}>
              {auditBusy === "apply" ? "Applying…" : "Apply to client"}
            </button>
          )}
        </div>
        {audit && (
          <div style={{ marginTop: 8, fontSize: 12, color: COLORS.muted }}>
            <div><strong style={{ color: COLORS.white }}>Voice:</strong> {audit.voice || "—"}</div>
            {audit.tone && <div style={{ marginTop: 4 }}><strong style={{ color: COLORS.white }}>Tone:</strong> {audit.tone}</div>}
            {Array.isArray(audit.contentPillars) && audit.contentPillars.length > 0 && (
              <div style={{ marginTop: 4 }}><strong style={{ color: COLORS.white }}>Pillars:</strong> {audit.contentPillars.join(" · ")}</div>
            )}
            {Array.isArray(audit.facts) && audit.facts.length > 0 && (
              <div style={{ marginTop: 4 }}><strong style={{ color: COLORS.white }}>Facts found:</strong> {audit.facts.length} — applying merges them into generation</div>
            )}
            {Array.isArray(audit.colorsFound) && audit.colorsFound.length > 0 && (
              <div style={{ marginTop: 6, display: "flex", gap: 4 }}>
                {audit.colorsFound.slice(0, 8).map((c) => (
                  <span key={c} title={c} style={{ width: 18, height: 18, borderRadius: 4, background: c, display: "inline-block", border: `1px solid ${COLORS.border}` }} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
