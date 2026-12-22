import { useEffect, useMemo, useState } from "react";
import { VideoStudio } from "./FleetAdditions";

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
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(310px,1fr))", gap: 14, alignItems: "start" },
  card: { background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16 },
  title: { margin: "0 0 4px", color: C.white, fontSize: 18, fontWeight: 800 },
  sub: { margin: "0 0 14px", color: C.muted, fontSize: 13, lineHeight: 1.45 },
  label: { display: "block", color: C.muted, fontSize: 11, fontWeight: 700, margin: "10px 0 5px", textTransform: "uppercase", letterSpacing: 0.5 },
  input: { width: "100%", boxSizing: "border-box", background: C.bg, color: C.white, border: `1px solid ${C.border}`, borderRadius: 8, padding: "9px 10px", fontSize: 16 },
  textarea: { width: "100%", boxSizing: "border-box", minHeight: 82, background: C.bg, color: C.white, border: `1px solid ${C.border}`, borderRadius: 8, padding: "9px 10px", fontSize: 16, resize: "vertical" },
  btn: { border: 0, borderRadius: 8, padding: "9px 13px", background: C.teal, color: "#04141A", fontWeight: 800, cursor: "pointer", fontSize: 13 },
  ghost: { border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 11px", background: "transparent", color: C.white, fontWeight: 700, cursor: "pointer", fontSize: 12 },
  danger: { border: `1px solid ${C.danger}`, borderRadius: 8, padding: "8px 11px", background: "transparent", color: C.danger, fontWeight: 700, cursor: "pointer", fontSize: 12 },
  row: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
  pill: { display: "inline-flex", alignItems: "center", borderRadius: 999, padding: "3px 8px", fontSize: 11, fontWeight: 800, background: C.alt, color: C.muted, border: `1px solid ${C.border}` },
  file: { display: "grid", gridTemplateColumns: "74px 1fr", gap: 10, padding: 10, border: `1px solid ${C.border}`, borderRadius: 10, background: C.alt, marginTop: 8 },
  thumb: { width: 74, height: 58, objectFit: "cover", borderRadius: 7, background: C.bg, border: `1px solid ${C.border}` },
  mono: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11, color: C.muted, overflowWrap: "anywhere" },
  notice: { border: `1px solid ${C.border}`, background: C.alt, color: C.muted, borderRadius: 10, padding: 10, fontSize: 13, lineHeight: 1.45 },
  error: { border: `1px solid ${C.danger}`, background: "rgba(255,92,122,.08)", color: C.danger, borderRadius: 10, padding: 10, fontSize: 13, marginTop: 10 },
  success: { border: `1px solid ${C.good}`, background: "rgba(59,224,166,.08)", color: C.good, borderRadius: 10, padding: 10, fontSize: 13, marginTop: 10 },
  compareGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 10, marginTop: 10 },
  compareImg: { width: "100%", maxHeight: 280, objectFit: "contain", background: C.bg, borderRadius: 8, border: `1px solid ${C.border}` },
  stat: { color: C.white, fontSize: 12, fontWeight: 800 },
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

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function fmtBytes(n) {
  if (!n) return "0 B";
 if (n > 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function statusColor(status) {
  if (status === "PASS" || status === "approved" || status === "attached" || status === "DOCUMENTED") return C.good;
  if (status === "FAIL" || status === "denied") return C.danger;
  if (status === "REVIEW" || status === "pending") return C.warn;
  return C.muted;
}

function Field({ label, children }) {
  return <label style={{ display: "block" }}><span style={s.label}>{label}</span>{children}</label>;
}

function CreativeStudio({ client }) {
  const [status, setStatus] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [job, setJob] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [createForm, setCreateForm] = useState({ name: "", campaignId: "", exactCopy: "", visualPrompt: "", objective: "", dimensions: "1200x628" });
  const [uploadKind, setUploadKind] = useState("source");
  const [layoutForm, setLayoutForm] = useState({ sourceFileId: "", logoFileId: "", fontFileId: "", headline: "", subline: "", headlineSize: "", width: 1200, height: 628 });
  const [generateForm, setGenerateForm] = useState({ prompt: "", width: 1200, height: 628, style: "" });
  const [reviewForm, setReviewForm] = useState({ fileId: "", notes: "", blockingDefects: "", rightsApproved: false });
  const [printForm, setPrintForm] = useState({ fileId: "", trimWidthInches: 8, trimHeightInches: 10, ppi: 300, format: "TIFF" });
  const [opForm, setOpForm] = useState({ operation: "verify-outside", sourceFileId: "", candidateFileId: "", maskFileId: "" });
  const [exportForm, setExportForm] = useState({ fileId: "", preset: "square", mode: "crop" });
  const [templates, setTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [systemStatus, setSystemStatus] = useState(null);
  const [compareIds, setCompareIds] = useState([]);
  const [videoImportId, setVideoImportId] = useState("");
  const [showVideo, setShowVideo] = useState(false);
  const [lastReport, setLastReport] = useState(null);

  const clientId = client?.id || "";
  const imageFiles = useMemo(() => (job?.files || []).filter((f) => String(f.mimeType || "").startsWith("image/")), [job]);
  const videoFiles = useMemo(() => (job?.files || []).filter((f) => String(f.mimeType || "").startsWith("video/")), [job]);
  const reviewableFiles = useMemo(() => [...imageFiles, ...videoFiles], [imageFiles, videoFiles]);
  const fontFiles = useMemo(() => (job?.files || []).filter((f) => f.kind === "font"), [job]);
  const maskFiles = useMemo(() => (job?.files || []).filter((f) => f.kind === "mask"), [job]);
  const approvedFile = useMemo(() => (job?.files || []).find((f) => f.id === job?.approvedMasterFileId), [job]);
  const latestEvidence = useMemo(() => (job?.files || []).find((f) => f.kind === "evidence"), [job]);
  const compareFiles = useMemo(() => compareIds.map((id) => (job?.files || []).find((f) => f.id === id)).filter(Boolean), [compareIds, job]);
  const latestVisionReview = useMemo(() => (job?.audits || []).find((a) => a.type === "vision-qa" && a.fileId === reviewForm.fileId), [job, reviewForm.fileId]);
  const reviewFile = useMemo(() => (job?.files || []).find((f) => f.id === reviewForm.fileId), [job, reviewForm.fileId]);

  async function loadSystemStatus() {
    const data = await api("/api/creative/system-status");
    setSystemStatus(data);
  }

  async function loadTemplates() {
    if (!clientId) { setTemplates([]); return; }
    const data = await api(`/api/creative/templates?clientId=${encodeURIComponent(clientId)}`);
    setTemplates(data.templates || []);
  }

  async function loadJobs() {
    if (!clientId) { setJobs([]); return; }
    const data = await api(`/api/creative/jobs?clientId=${encodeURIComponent(clientId)}`);
    setJobs(data.jobs || []);
  }

  async function loadJob(id) {
    if (!id) { setJob(null); return; }
    const data = await api(`/api/creative/jobs/${encodeURIComponent(id)}`);
    setJob(data.job);
    const firstSource = (data.job.files || []).find((f) => f.kind === "source" || f.kind === "generated-candidate");
    const firstLogo = (data.job.files || []).find((f) => f.kind === "logo");
    const firstFont = (data.job.files || []).find((f) => f.kind === "font");
    setLayoutForm((prev) => ({
      ...prev,
      sourceFileId: prev.sourceFileId || firstSource?.id || "",
      logoFileId: prev.logoFileId || firstLogo?.id || "",
      fontFileId: prev.fontFileId || firstFont?.id || "",
      headline: prev.headline || data.job.brief?.exactCopy || "",
    }));
    setGenerateForm((prev) => ({ ...prev, prompt: prev.prompt || data.job.brief?.visualPrompt || "" }));
  }

  useEffect(() => {
    api("/api/creative/status").then(setStatus).catch((err) => setError(err.message));
    api("/api/campaigns/list").then((data) => setCampaigns(data.campaigns || [])).catch(() => setCampaigns([]));
    loadSystemStatus().catch(() => {});
  }, []);

  useEffect(() => {
    setJob(null);
    setError("");
    loadJobs().catch((err) => setError(err.message));
    loadTemplates().catch(() => setTemplates([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    if (approvedFile?.id) {
      setExportForm((prev) => prev.fileId ? prev : { ...prev, fileId: approvedFile.id });
    }
  }, [approvedFile?.id]);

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

  async function saveTemplate() {
    const name = templateName.trim();
    if (!name) { setError("Name the template before saving."); return; }
    const out = await run("template", () => api("/api/creative/templates", {
      method: "POST",
      body: JSON.stringify({
        clientId,
        name,
        exactCopy: createForm.exactCopy || layoutForm.headline,
        subline: layoutForm.subline,
        visualPrompt: createForm.visualPrompt || generateForm.prompt,
        objective: createForm.objective,
        style: generateForm.style,
        width: Number(generateForm.width) || 1200,
        height: Number(generateForm.height) || 628,
        headlineSize: layoutForm.headlineSize || null,
      }),
    }), "Creative template saved.");
    if (out?.template) {
      setTemplateName("");
      setSelectedTemplateId(out.template.id);
      await loadTemplates();
    }
  }

  function applyTemplate(id) {
    setSelectedTemplateId(id);
    const tpl = templates.find((item) => item.id === id);
    if (!tpl) return;
    setCreateForm((prev) => ({ ...prev, exactCopy: tpl.exactCopy || prev.exactCopy, visualPrompt: tpl.visualPrompt || prev.visualPrompt, objective: tpl.objective || prev.objective }));
    setGenerateForm((prev) => ({ ...prev, prompt: tpl.visualPrompt || prev.prompt, style: tpl.style || prev.style, width: tpl.width || prev.width, height: tpl.height || prev.height }));
    setLayoutForm((prev) => ({ ...prev, headline: tpl.exactCopy || prev.headline, subline: tpl.subline || prev.subline, headlineSize: tpl.headlineSize || prev.headlineSize }));
    setNotice(`Template “${tpl.name}” applied.`);
  }

  async function removeTemplate() {
    if (!selectedTemplateId) return;
    const out = await run("template-delete", () => api(`/api/creative/templates/${encodeURIComponent(selectedTemplateId)}`, { method: "DELETE" }), "Template deleted.");
    if (out) {
      setSelectedTemplateId("");
      await loadTemplates();
    }
  }

  async function createBackup() {
    const out = await run("backup", () => api("/api/creative/backups", { method: "POST", body: JSON.stringify({}) }), "Durable backup snapshot created.");
    if (out) await loadSystemStatus().catch(() => {});
  }

  async function createJob() {
    const out = await run("create", () => api("/api/creative/jobs", {
      method: "POST",
      body: JSON.stringify({ ...createForm, clientId }),
    }), "Creative job created.");
    if (out?.job) {
      setCreateForm((prev) => ({ ...prev, name: "" }));
      await loadJobs();
      await loadJob(out.job.id);
    }
  }

  async function uploadAsset(ev) {
    const input = ev.target;
    const file = input.files && input.files[0];
    if (!file || !job) return;
    const dataUrl = await fileToDataUrl(file);
    await run("upload", () => api(`/api/creative/jobs/${job.id}/assets`, {
      method: "POST",
      body: JSON.stringify({
        kind: uploadKind,
        filename: file.name,
        dataUrl,
        label: file.name,
        rights: { status: uploadKind === "evidence" ? "approved" : "approved", approvedUses: ["marketing-campaign"] },
      }),
    }), `${file.name} uploaded.`);
    input.value = "";
    await loadJob(job.id);
  }

  async function generatePlate() {
    const generateWithRetry = async () => {
      let lastError = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          return await api(`/api/creative/jobs/${job.id}/generate-plate`, {
            method: "POST",
            body: JSON.stringify(generateForm),
          });
        } catch (err) {
          lastError = err;
          if (!/busy|unavailable|workers/i.test(err.message) || attempt === 2) throw err;
          setNotice(`Owned z-image workers are busy; retrying in 15 seconds (${attempt + 1}/2). No paid fallback will be used.`);
          await new Promise((resolve) => setTimeout(resolve, 15000));
        }
      }
      throw lastError;
    };
    const out = await run("generate", generateWithRetry, "Fleet clean plate generated with no paid API usage.");
    if (out?.file) {
      setLayoutForm((prev) => ({ ...prev, sourceFileId: out.file.id }));
      await loadJob(job.id);
      await loadSystemStatus().catch(() => {});
    }
  }

  async function runLayout() {
    const out = await run("layout", () => api(`/api/creative/jobs/${job.id}/layout`, {
      method: "POST",
      body: JSON.stringify(layoutForm),
    }), "Deterministic exact-copy layout created.");
    if (out?.file) {
      setReviewForm((prev) => ({ ...prev, fileId: out.file.id }));
      setPrintForm((prev) => ({ ...prev, fileId: out.file.id }));
      setLastReport(out.report || null);
      await loadJob(job.id);
    }
  }

  async function review(status) {
    const out = await run("review", () => api(`/api/creative/jobs/${job.id}/review`, {
      method: "POST",
      body: JSON.stringify({
        fileId: reviewForm.fileId,
        status,
        notes: reviewForm.notes,
        blockingDefects: status === "FAIL"
          ? (reviewForm.blockingDefects.split("\n").map((item) => item.trim()).filter(Boolean).length ? reviewForm.blockingDefects.split("\n").map((item) => item.trim()).filter(Boolean) : ["Operator marked blocking defect"])
          : [],
      }),
    }), `Review recorded as ${status}.`);
    if (out) await loadJob(job.id);
  }

  async function visionReview() {
    const out = await run("vision", () => api(`/api/creative/jobs/${job.id}/vision-review`, {
      method: "POST",
      body: JSON.stringify({ fileId: reviewForm.fileId }),
    }), "Fleet vision QA evidence recorded.");
    if (out) {
      setLastReport(out.visionReview || null);
      await loadJob(job.id);
    }
  }

  async function createSocialExport() {
    const presets = {
      square: [1080, 1080, "Square social export"],
      portrait: [1080, 1350, "Portrait social export"],
      story: [1080, 1920, "Story/vertical export"],
      landscape: [1200, 628, "Landscape social export"],
    };
    const [width, height, label] = presets[exportForm.preset] || presets.square;
    const out = await run("social-export", () => api(`/api/creative/jobs/${job.id}/social-export`, {
      method: "POST",
      body: JSON.stringify({ fileId: exportForm.fileId, width, height, label, mode: exportForm.mode }),
    }), `${label} created.`);
    if (out?.file) {
      setLastReport(out.report || null);
      await loadJob(job.id);
    }
  }

  function toggleCompare(fileId) {
    setCompareIds((prev) => {
      if (prev.includes(fileId)) return prev.filter((item) => item !== fileId);
      return [...prev, fileId].slice(-2);
    });
  }

  async function importFleetVideo(videoId = videoImportId) {
    const cleanId = String(videoId || "").trim();
    if (!cleanId) { setError("Enter or generate a fleet video id first."); return; }
    const out = await run("video-import", () => api(`/api/creative/jobs/${job.id}/import-video`, {
      method: "POST",
      body: JSON.stringify({ videoId: cleanId }),
    }), "Fleet video imported into Creative Studio review.");
    if (out?.file) {
      setReviewForm((prev) => ({ ...prev, fileId: out.file.id }));
      await loadJob(job.id);
    }
  }

  async function approve() {
    const out = await run("approve", () => api(`/api/creative/jobs/${job.id}/approve`, {
      method: "POST",
      body: JSON.stringify({ fileId: reviewForm.fileId, rightsApproved: reviewForm.rightsApproved, approvedUses: ["marketing-campaign"] }),
    }), "Master approved immutably.");
    if (out) await loadJob(job.id);
  }

  async function attach() {
    const campaignId = job.campaignId || createForm.campaignId;
    const out = await run("attach", () => api(`/api/creative/jobs/${job.id}/attach`, {
      method: "POST",
      body: JSON.stringify({ campaignId, fileId: job.approvedMasterFileId }),
    }), "Approved asset attached back to the campaign.");
    if (out) await loadJob(job.id);
  }

  async function runOperation() {
    const out = await run("operation", () => api(`/api/creative/jobs/${job.id}/operations/${opForm.operation}`, {
      method: "POST",
      body: JSON.stringify(opForm),
    }), "Deterministic operation completed.");
    if (out) {
      setLastReport(out.report || null);
      await loadJob(job.id);
    }
  }

  async function preflight() {
    const out = await run("preflight", () => api(`/api/creative/jobs/${job.id}/preflight`, {
      method: "POST",
      body: JSON.stringify(printForm),
    }), "Print preflight completed.");
    if (out) {
      setLastReport(out.report || null);
      await loadJob(job.id);
    }
  }

  async function proof() {
    const out = await run("proof", () => api(`/api/creative/jobs/${job.id}/proof`, {
      method: "POST",
      body: JSON.stringify(printForm),
    }), "Vendor proof exported.");
    if (out) {
      setLastReport(out.report || null);
      await loadJob(job.id);
    }
  }

  async function linkEvidence(fileId, evidenceFileId) {
    const out = await run("rights-link", () => api(`/api/creative/jobs/${job.id}/files/${fileId}/rights`, {
      method: "POST",
      body: JSON.stringify({ status: "approved", approvedUses: ["marketing-campaign"], evidenceFileId }),
    }), "Rights evidence linked.");
    if (out) await loadJob(job.id);
  }

  async function rightsAudit() {
    const out = await run("rights", () => api(`/api/creative/jobs/${job.id}/rights-audit`, {
      method: "POST",
      body: JSON.stringify({ use: "marketing-campaign" }),
    }), "Rights audit completed.");
    if (out) {
      setLastReport(out.report || null);
      await loadJob(job.id);
    }
  }

  if (!client) {
    return <div style={s.card}><h2 style={s.title}>Creative Studio</h2><p style={s.sub}>Select a client first. Creative jobs are isolated by client and can be attached only to that client's campaigns.</p></div>;
  }

  const clientCampaigns = campaigns.filter((c) => c.clientId === clientId);
  const imageLane = systemStatus?.lanes?.image || null;
  const videoLane = systemStatus?.lanes?.video || null;
  const latestBackup = systemStatus?.backups?.latest || null;

  return (
    <div>
      <div style={{ ...s.card, marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div>
            <h2 style={s.title}>Creative Studio</h2>
            <p style={s.sub}>Fleet-powered production workspace for exact copy, approved logos, deterministic edits, QA evidence, rights review, and campaign handoff.</p>
          </div>
          <div style={s.row}>
            <span style={{ ...s.pill, color: status?.capabilities?.paidProviders ? C.warn : C.good }}>Paid providers disabled</span>
            <span style={s.pill}>Plugin {status?.plugin?.version || "rc.4"}</span>
            <span style={{ ...s.pill, color: C.warn }}>Benchmark {status?.benchmark?.status || "NOT RUN"}</span>
          </div>
        </div>
        <div style={s.notice}>
          The first integrated milestone uses imported or fleet-generated clean plates, deterministic typography/logo placement, protected pixel checks, human PASS review, explicit rights confirmation, and campaign attachment. It does not publish externally or use paid generation APIs.
        </div>
        <div style={{ ...s.row, marginTop: 10 }}>
          <span style={{ ...s.pill, color: imageLane?.connected ? C.good : C.warn }}>z-image {imageLane ? `${imageLane.healthyCount || 0}/${imageLane.totalCount || 0}` : "checking…"}</span>
          <span style={{ ...s.pill, color: videoLane?.online ? C.good : C.warn }}>LTX video {videoLane?.online ? "online" : "checking/offline"}</span>
          <span style={{ ...s.pill, color: systemStatus?.lanes?.vision?.configured ? C.good : C.warn }}>vision QA {systemStatus?.lanes?.vision?.configured ? "configured" : "not configured"}</span>
          <span style={s.pill}>backup {latestBackup?.createdAt ? new Date(latestBackup.createdAt).toLocaleString() : "none yet"}</span>
          <button style={s.ghost} disabled={busy === "backup"} onClick={createBackup}>{busy === "backup" ? "Backing up…" : "Backup now"}</button>
        </div>
        {systemStatus && <div style={{ ...s.mono, marginTop: 8 }}>
          commit {systemStatus.server?.gitSha} · {systemStatus.stores?.jobs} jobs · {systemStatus.stores?.approvedMasters} approved masters · {systemStatus.backups?.count} restorable backups · rollback: {systemStatus.rollback?.command}
        </div>}
        {error && <div style={s.error}>{error}</div>}
        {notice && <div style={s.success}>{notice}</div>}
      </div>

      <div style={s.grid}>
        <section style={s.card}>
          <h3 style={s.title}>1. Job</h3>
          <p style={s.sub}>Create or select a client-scoped production job.</p>
          <Field label="Creative template / brand starting point">
            <select style={s.input} value={selectedTemplateId} onChange={(e) => applyTemplate(e.target.value)}>
              <option value="">Apply saved template…</option>
              {templates.map((tpl) => <option key={tpl.id} value={tpl.id}>{tpl.name}</option>)}
            </select>
          </Field>
          <div style={s.row}>
            <input style={{ ...s.input, flex: 1, minWidth: 150 }} value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Template name" />
            <button style={s.ghost} disabled={busy || !templateName.trim()} onClick={saveTemplate}>Save current</button>
            {selectedTemplateId && <button style={s.danger} disabled={busy} onClick={removeTemplate}>Delete</button>}
          </div>
          <Field label="Existing jobs">
            <select style={s.input} value={job?.id || ""} onChange={(e) => loadJob(e.target.value)}>
              <option value="">Create/select…</option>
              {jobs.map((j) => <option key={j.id} value={j.id}>{j.name} — {j.status}</option>)}
            </select>
          </Field>
          <Field label="New job name">
            <input style={s.input} value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} placeholder="Spring social graphic" />
          </Field>
          <Field label="Campaign">
            <select style={s.input} value={createForm.campaignId} onChange={(e) => setCreateForm({ ...createForm, campaignId: e.target.value })}>
              <option value="">No campaign yet</option>
              {clientCampaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Exact approved copy">
            <input style={s.input} value={createForm.exactCopy} onChange={(e) => setCreateForm({ ...createForm, exactCopy: e.target.value })} placeholder="FIND YOUR NEXT CUSTOMER" />
          </Field>
          <Field label="Commercial objective (optional)">
            <input style={s.input} value={createForm.objective} onChange={(e) => setCreateForm({ ...createForm, objective: e.target.value })} placeholder="Book more spring consultations" />
          </Field>
          <Field label="Visual direction / clean plate prompt">
            <textarea style={s.textarea} value={createForm.visualPrompt} onChange={(e) => setCreateForm({ ...createForm, visualPrompt: e.target.value })} placeholder="Professional local service scene, empty lower-left area for typography, no text or logos…" />
          </Field>
          <div style={{ ...s.row, marginTop: 12 }}>
            <button style={s.btn} disabled={busy || !createForm.name.trim()} onClick={createJob}>{busy === "create" ? "Creating…" : "Create job"}</button>
            {job && <span style={s.pill}>{job.status}</span>}
          </div>
        </section>

        <section style={s.card}>
          <h3 style={s.title}>2. Assets</h3>
          <p style={s.sub}>Upload approved sources/logos/masks/fonts or generate a clean plate on owned z-image GPUs.</p>
          {!job ? <div style={s.notice}>Create/select a job first.</div> : <>
            <Field label="Asset type">
              <select style={s.input} value={uploadKind} onChange={(e) => setUploadKind(e.target.value)}>
                <option value="source">Source / clean plate</option>
                <option value="logo">Approved PNG logo</option>
                <option value="mask">Binary mask</option>
                <option value="font">Approved font (TTF/OTF)</option>
                <option value="evidence">Rights evidence</option>
                <option value="reference">Reference image</option>
              </select>
            </Field>
            <input type="file" onChange={uploadAsset} style={{ ...s.input, padding: 8 }} disabled={busy === "upload"} />
            <hr style={{ border: 0, borderTop: `1px solid ${C.border}`, margin: "14px 0" }} />
            <Field label="Fleet clean plate prompt">
              <textarea style={s.textarea} value={generateForm.prompt} onChange={(e) => setGenerateForm({ ...generateForm, prompt: e.target.value })} />
            </Field>
            <div style={s.row}>
              <input style={{ ...s.input, width: 95 }} value={generateForm.width} onChange={(e) => setGenerateForm({ ...generateForm, width: e.target.value })} placeholder="Width" />
              <input style={{ ...s.input, width: 95 }} value={generateForm.height} onChange={(e) => setGenerateForm({ ...generateForm, height: e.target.value })} placeholder="Height" />
              <button style={s.ghost} disabled={busy || !generateForm.prompt.trim()} onClick={generatePlate}>{busy === "generate" ? "Generating…" : "Generate on fleet"}</button>
            </div>
          </>}
        </section>

        <section style={s.card}>
          <h3 style={s.title}>3. Exact layout</h3>
          <p style={s.sub}>Generate artwork with room for layout, then place exact copy/logos deterministically.</p>
          {!job ? <div style={s.notice}>Create/select a job first.</div> : <>
            <Field label="Canvas/source image">
              <select style={s.input} value={layoutForm.sourceFileId} onChange={(e) => setLayoutForm({ ...layoutForm, sourceFileId: e.target.value })}>
                <option value="">Select image…</option>
                {imageFiles.map((f) => <option key={f.id} value={f.id}>{f.label} — {f.width}×{f.height}</option>)}
              </select>
            </Field>
            <Field label="Approved logo (optional)">
              <select style={s.input} value={layoutForm.logoFileId} onChange={(e) => setLayoutForm({ ...layoutForm, logoFileId: e.target.value })}>
                <option value="">No logo layer</option>
                {imageFiles.filter((f) => f.kind === "logo").map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </Field>
            <Field label="Approved font (optional)">
              <select style={s.input} value={layoutForm.fontFileId} onChange={(e) => setLayoutForm({ ...layoutForm, fontFileId: e.target.value })}>
                <option value="">DejaVu fallback / pending rights</option>
                {fontFiles.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </Field>
            <Field label="Exact headline">
              <input style={s.input} value={layoutForm.headline} onChange={(e) => setLayoutForm({ ...layoutForm, headline: e.target.value })} />
            </Field>
            <Field label="Exact subline (optional)">
              <input style={s.input} value={layoutForm.subline} onChange={(e) => setLayoutForm({ ...layoutForm, subline: e.target.value })} />
            </Field>
            <Field label="Headline size px (optional)">
              <input style={s.input} type="number" min="12" value={layoutForm.headlineSize} onChange={(e) => setLayoutForm({ ...layoutForm, headlineSize: e.target.value })} placeholder="Auto" />
            </Field>
            <button style={s.btn} disabled={busy || !layoutForm.sourceFileId || !layoutForm.headline.trim()} onClick={runLayout}>{busy === "layout" ? "Compositing…" : "Create exact layout"}</button>
          </>}
        </section>
      </div>

      {job && <div style={{ ...s.grid, marginTop: 14 }}>
        <section style={s.card}>
          <h3 style={s.title}>Job files</h3>
          <p style={s.sub}>Immutable originals, generated candidates, layout masters, proofs, hashes, and rights state.</p>
          {(job.files || []).map((f) => {
            const url = `/api/creative/jobs/${job.id}/files/${f.id}`;
            return <div key={f.id} style={s.file}>
              {String(f.mimeType).startsWith("image/") ? <img src={url} alt={f.label} style={s.thumb} /> : String(f.mimeType).startsWith("video/") ? <video src={url} controls preload="metadata" style={s.thumb} /> : <div style={{ ...s.thumb, display: "flex", alignItems: "center", justifyContent: "center", color: C.muted, fontSize: 11 }}>FILE</div>}
              <div>
                <div style={{ color: C.white, fontSize: 13, fontWeight: 800 }}>{f.label}</div>
                <div style={{ ...s.row, margin: "4px 0" }}>
                  <span style={s.pill}>{f.kind}</span>
                  <span style={{ ...s.pill, color: statusColor(f.rights?.status) }}>rights {f.rights?.status}</span>
                  {job.approvedMasterFileId === f.id && <span style={{ ...s.pill, color: C.good }}>approved master</span>}
                </div>
                <div style={s.mono}>{f.width || "?"}×{f.height || "?"} · {fmtBytes(f.sizeBytes)} · sha256 {String(f.sha256).slice(0, 18)}…</div>
                <div style={{ ...s.row, marginTop: 6 }}>
                  <a style={{ ...s.ghost, textDecoration: "none" }} href={url} target="_blank" rel="noreferrer">Open</a>
                  {(String(f.mimeType).startsWith("image/") || String(f.mimeType).startsWith("video/")) && <button style={s.ghost} onClick={() => setReviewForm({ ...reviewForm, fileId: f.id })}>Review</button>}
                  {String(f.mimeType).startsWith("image/") && <button style={{ ...s.ghost, color: compareIds.includes(f.id) ? C.good : C.text }} onClick={() => toggleCompare(f.id)}>{compareIds.includes(f.id) ? "Comparing" : "Compare"}</button>}
                  {latestEvidence && f.id !== latestEvidence.id && !f.rights?.evidenceFileId && <button style={s.ghost} onClick={() => linkEvidence(f.id, latestEvidence.id)}>Link evidence</button>}
                </div>
              </div>
            </div>;
          })}
          {compareFiles.length > 0 && <div>
            <div style={{ color: C.white, fontSize: 13, fontWeight: 800, marginTop: 12 }}>Side-by-side revision comparison</div>
            <div style={s.compareGrid}>
              {compareFiles.map((f) => <div key={`compare-${f.id}`}>
                <img src={`/api/creative/jobs/${job.id}/files/${f.id}`} alt={f.label} style={s.compareImg} />
                <div style={{ ...s.mono, marginTop: 4 }}>{f.label} · {f.width}×{f.height} · {String(f.sha256).slice(0, 12)}…</div>
              </div>)}
            </div>
          </div>}
        </section>

        <section style={s.card}>
          <h3 style={s.title}>4. QA and release</h3>
          <p style={s.sub}>Human review remains required. PASS evidence must match the current file hash before approval.</p>
          <Field label="File under review">
            <select style={s.input} value={reviewForm.fileId} onChange={(e) => setReviewForm({ ...reviewForm, fileId: e.target.value })}>
              <option value="">Select image or video…</option>
              {reviewableFiles.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </Field>
          <Field label="Review evidence / notes">
            <textarea style={s.textarea} value={reviewForm.notes} onChange={(e) => setReviewForm({ ...reviewForm, notes: e.target.value })} placeholder="Checked exact copy, logo fidelity, readability, composition, dimensions, and no protected-region changes…" />
          </Field>
          <div style={s.row}>
            {String(reviewFile?.mimeType || "").startsWith("image/") && <button style={s.ghost} disabled={busy || !reviewForm.fileId} onClick={visionReview}>{busy === "vision" ? "Grading…" : "Fleet vision QA"}</button>}
          </div>
          {latestVisionReview && <div style={latestVisionReview.verdict === "pass" ? s.success : s.error}>
            Fleet vision {latestVisionReview.verdict}: {latestVisionReview.average}/10
            {latestVisionReview.hardBlockers?.length > 0 && <div>Hard blockers: {latestVisionReview.hardBlockers.join("; ")}</div>}
            {latestVisionReview.issues?.length > 0 && <div>Issues: {latestVisionReview.issues.slice(0, 4).join("; ")}</div>}
          </div>}
          <Field label="Blocking defects if failed (one per line)">
            <textarea style={s.textarea} value={reviewForm.blockingDefects} onChange={(e) => setReviewForm({ ...reviewForm, blockingDefects: e.target.value })} placeholder="Wrong exact copy
Unreadable typography
Logo distortion" />
          </Field>
          <div style={s.row}>
            <button style={s.btn} disabled={busy || !reviewForm.fileId} onClick={() => review("PASS")}>Record PASS</button>
            <button style={s.ghost} disabled={busy || !reviewForm.fileId} onClick={() => review("REVIEW")}>Needs review</button>
            <button style={s.danger} disabled={busy || !reviewForm.fileId} onClick={() => review("FAIL")}>Fail/block</button>
          </div>
          <label style={{ display: "flex", gap: 8, color: C.white, fontSize: 13, marginTop: 12, alignItems: "flex-start" }}>
            <input type="checkbox" checked={reviewForm.rightsApproved} onChange={(e) => setReviewForm({ ...reviewForm, rightsApproved: e.target.checked })} />
            <span>I confirm rights and approved commercial use for this master.</span>
          </label>
          <div style={{ ...s.row, marginTop: 10 }}>
            <button style={s.btn} disabled={busy || !reviewForm.fileId || !reviewForm.rightsApproved} onClick={approve}>Approve master</button>
            <button style={s.ghost} disabled={busy || !job.approvedMasterFileId || !(job.campaignId || createForm.campaignId)} onClick={attach}>Attach to campaign</button>
          </div>
          <hr style={{ border: 0, borderTop: `1px solid ${C.border}`, margin: "14px 0" }} />
          <div style={{ color: C.white, fontSize: 13, fontWeight: 800 }}>One-click social export</div>
          <div style={s.row}>
            <select style={s.input} value={exportForm.fileId || ""} onChange={(e) => setExportForm({ ...exportForm, fileId: e.target.value })}>
              <option value="">Source artwork…</option>
              {imageFiles.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
            <select style={{ ...s.input, width: 130 }} value={exportForm.preset} onChange={(e) => setExportForm({ ...exportForm, preset: e.target.value })}>
              <option value="square">1:1 square</option>
              <option value="portrait">4:5 portrait</option>
              <option value="story">9:16 story</option>
              <option value="landscape">Landscape</option>
            </select>
            <select style={{ ...s.input, width: 96 }} value={exportForm.mode} onChange={(e) => setExportForm({ ...exportForm, mode: e.target.value })}>
              <option value="crop">Crop</option>
              <option value="pad">Pad/blur</option>
            </select>
          </div>
          <button style={{ ...s.ghost, marginTop: 8 }} disabled={busy || !exportForm.fileId} onClick={createSocialExport}>{busy === "social-export" ? "Exporting…" : "Create export"}</button>
          {approvedFile && <div style={s.success}>Approved master: {approvedFile.label} ({approvedFile.width}×{approvedFile.height})</div>}
          {job.campaignAttachment && <div style={s.success}>Attached to campaign at {job.campaignAttachment.attachedAt}</div>}
        </section>

        <section style={s.card}>
          <h3 style={s.title}>5. Verification, print, rights</h3>
          <p style={s.sub}>Advanced deterministic operations and release evidence.</p>
          <Field label="Operation">
            <select style={s.input} value={opForm.operation} onChange={(e) => setOpForm({ ...opForm, operation: e.target.value })}>
              <option value="verify-outside">Verify protected outside pixels</option>
              <option value="verify">Verify protected pixels</option>
              <option value="edit">Composite masked edit</option>
              <option value="restore">Dust restoration</option>
              <option value="lift-shadows">Lift shadows</option>
            </select>
          </Field>
          {["sourceFileId", "candidateFileId", "maskFileId"].map((key) => <Field key={key} label={key.replace("FileId", " file")}>
            <select style={s.input} value={opForm[key]} onChange={(e) => setOpForm({ ...opForm, [key]: e.target.value })}>
              <option value="">Select…</option>
              {(key === "maskFileId" ? maskFiles : imageFiles).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </Field>)}
          <button style={s.ghost} disabled={busy || !opForm.sourceFileId || !opForm.maskFileId || ((opForm.operation === "edit" || opForm.operation.startsWith("verify")) && !opForm.candidateFileId)} onClick={runOperation}>Run operation</button>
          <hr style={{ border: 0, borderTop: `1px solid ${C.border}`, margin: "14px 0" }} />
          <Field label="Artwork for print">
            <select style={s.input} value={printForm.fileId} onChange={(e) => setPrintForm({ ...printForm, fileId: e.target.value })}>
              <option value="">Select…</option>
              {imageFiles.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </Field>
          <div style={s.row}>
            <input style={{ ...s.input, width: 76 }} value={printForm.trimWidthInches} onChange={(e) => setPrintForm({ ...printForm, trimWidthInches: e.target.value })} placeholder="W in" />
            <input style={{ ...s.input, width: 76 }} value={printForm.trimHeightInches} onChange={(e) => setPrintForm({ ...printForm, trimHeightInches: e.target.value })} placeholder="H in" />
            <input style={{ ...s.input, width: 76 }} value={printForm.ppi} onChange={(e) => setPrintForm({ ...printForm, ppi: e.target.value })} placeholder="PPI" />
            <select style={{ ...s.input, width: 92 }} value={printForm.format} onChange={(e) => setPrintForm({ ...printForm, format: e.target.value })}>
              <option>TIFF</option><option>PNG</option><option>JPEG</option>
            </select>
          </div>
          <div style={{ ...s.row, marginTop: 10 }}>
            <button style={s.ghost} disabled={busy || !printForm.fileId} onClick={preflight}>Preflight</button>
            <button style={s.ghost} disabled={busy || !printForm.fileId} onClick={proof}>Export proof</button>
            <button style={s.ghost} disabled={busy} onClick={rightsAudit}>Rights audit</button>
          </div>
          {lastReport && <pre style={{ ...s.notice, whiteSpace: "pre-wrap", maxHeight: 260, overflow: "auto" }}>{JSON.stringify(lastReport, null, 2)}</pre>}
        </section>
      </div>}

      <div style={{ ...s.card, marginTop: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div>
            <h3 style={s.title}>6. Video workflow foundation</h3>
            <p style={s.sub}>Owned LTX video generation uses the same fleet-first/free-first cost discipline. Review, captions, and exact overlays remain separate follow-up production steps.</p>
          </div>
          <div style={s.row}>
            <input style={{ ...s.input, width: 180 }} value={videoImportId} onChange={(e) => setVideoImportId(e.target.value)} placeholder="Fleet video id" />
            <button style={s.ghost} disabled={busy || !job || !videoImportId.trim()} onClick={() => importFleetVideo()}>{busy === "video-import" ? "Importing…" : "Import for approval"}</button>
            <button style={s.ghost} onClick={() => setShowVideo((v) => !v)}>{showVideo ? "Hide video workflow" : "Open video workflow"}</button>
          </div>
        </div>
        {showVideo && <div style={{ marginTop: 12 }}><VideoStudio client={client} images={[]} onVideoReady={(video) => { if (video?.id) { setVideoImportId(video.id); setNotice(`Video ${video.id} is ready to import into Creative Studio approval.`); } }} /></div>}
      </div>
    </div>
  );
}

export default CreativeStudio;
