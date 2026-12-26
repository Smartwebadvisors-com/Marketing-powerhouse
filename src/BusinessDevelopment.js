import { useEffect, useMemo, useRef, useState } from "react";
import {
  complimentaryReview,
  exportCsv,
  findDuplicateGroups,
  makeDraft,
  mergeWorkspaceStates,
  normalizeDomain,
  normalizeEmail,
  normalizePhone,
  parseCsv,
  recommendedNext,
  scoreOrganization,
  seedDemoState,
  workspaceFitsServerLimit,
  workspaceSizeBytes,
  uid,
  isoNow,
} from "./bizdevLogic";
import "./BusinessDevelopment.css";

const TABS = [
  ["today", "Today"],
  ["prospects", "Prospects"],
  ["drafts", "Drafts"],
  ["assessments", "Assessments"],
  ["results", "Results"],
  ["setup", "Setup"],
  ["import", "Import"],
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function downloadText(filename, text, type = "text/plain") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Field({ label, children, hint }) {
  return <label className="bd-field"><span>{label}</span>{children}{hint ? <small>{hint}</small> : null}</label>;
}

function addImportRows(draft, valid, totalRows, fileName) {
  const batch = { id: uid("batch"), fileName, createdAt: isoNow(), organizationIds: [], contactIds: [], skipped: totalRows - valid.length, undone: false };
  valid.forEach((row) => {
    const id = uid("org");
    batch.organizationIds.push(id);
    draft.organizations.unshift({
      id, name: row.name, alternateNames: [], industry: row.industry, branch: "Main", serviceArea: row.serviceArea,
      website: row.domain ? `https://${row.domain}` : "", domain: row.domain, source: "csv-import", firstSource: "csv-import", referralPartner: row.referralPartner,
      status: row.suppressed ? "suppressed" : "new", inbound: false, interested: false, reviewRequested: false, createdAt: isoNow(), updatedAt: isoNow(), importBatchId: batch.id,
    });
    if (row.email || row.phone) {
      const cid = uid("ct");
      batch.contactIds.push(cid);
      draft.contacts.push({ id: cid, organizationId: id, name: "Imported contact", email: row.email, phone: row.phone, role: "unknown", createdAt: isoNow(), importBatchId: batch.id });
    }
  });
  draft.importBatches.unshift(batch);
  draft.activities.unshift({ id: uid("act"), organizationId: "", type: "csv-import", note: `${batch.organizationIds.length} rows imported; ${batch.skipped} skipped for review`, at: isoNow() });
}

export default function BusinessDevelopment() {
  const [state, setState] = useState(null);
  const [tab, setTab] = useState("today");
  const [serverStatus, setServerStatus] = useState("Manual");
  const [notice, setNotice] = useState("");
  const [manual, setManual] = useState({ type: "manual-url", name: "", website: "", industry: "", email: "", phone: "", referralPartner: "", serviceArea: "" });
  const [csv, setCsv] = useState(null);
  const [mapping, setMapping] = useState({ name: "name", website: "website", email: "email", phone: "phone", industry: "industry", serviceArea: "serviceArea", referralPartner: "referralPartner" });
  const [selectedAssessmentOrg, setSelectedAssessmentOrg] = useState("");
  const [serverSynced, setServerSynced] = useState(false);
  const stateRef = useRef(null);
  const syncRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next = null;
      let status = "Manual";
      let synced = false;
      let cached = null;
      try {
        const rawLocal = localStorage.getItem("mp.bizdev.demo");
        cached = rawLocal ? JSON.parse(rawLocal) : null;
      } catch {
        cached = null;
      }
      try {
        const res = await fetch("/api/bizdev");
        if (res.ok) {
          next = await res.json();
          status = "Connected";
          synced = true;
          if (cached && Array.isArray(cached.organizations)) next = mergeWorkspaceStates(next, cached);
        }
      } catch {
        next = null;
      }
      if (!next || !Array.isArray(next.organizations)) {
        next = cached || seedDemoState();
        status = next.mode === "demo" ? "Demo" : "Manual";
      }
      if (!next.organizations.length) next = seedDemoState();
      if (!cancelled) {
        setServerSynced(synced);
        syncRef.current = synced;
        setState(next);
        stateRef.current = next;
        setServerStatus(status);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    stateRef.current = state;
    syncRef.current = serverSynced;
  }, [state, serverSynced]);

  const persistState = (snapshot, synced) => {
    if (!snapshot) return;
    if (!synced) {
      localStorage.setItem("mp.bizdev.demo", JSON.stringify(snapshot));
      return;
    }
    fetch("/api/bizdev", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(snapshot),
    }).then((res) => {
      if (res.ok) {
        localStorage.removeItem("mp.bizdev.demo");
        setServerStatus("Connected");
      } else if (res.status === 401) setServerStatus("Manual");
      else setServerStatus("Needs attention");
    }).catch(() => setServerStatus("Needs attention"));
  };

  useEffect(() => {
    if (!state) return undefined;
    const handle = setTimeout(() => persistState(state, serverSynced), 250);
    return () => clearTimeout(handle);
  }, [state, serverSynced]);

  useEffect(() => () => {
    persistState(stateRef.current, syncRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const duplicates = useMemo(() => (state ? findDuplicateGroups(state) : []), [state]);
  const ranked = useMemo(() => {
    if (!state) return [];
    return state.organizations.map((org) => ({ org, score: scoreOrganization(state, org), next: recommendedNext(state, org) }))
      .sort((a, b) => Number(b.org.reviewRequested || b.org.interested) - Number(a.org.reviewRequested || a.org.interested) || b.score.total - a.score.total);
  }, [state]);

  const update = (fn, message = "") => {
    setState((current) => {
      const next = clone(current);
      fn(next);
      next.updatedAt = isoNow();
      return next;
    });
    if (message) setNotice(message);
  };

  const addActivity = (draft, organizationId, type, note) => {
    draft.activities.unshift({ id: uid("act"), organizationId, type, note, at: isoNow() });
  };

  const pauseAll = () => update((draft) => {
    draft.paused = !draft.paused;
    draft.pausedAt = isoNow();
    draft.activities.unshift({ id: uid("act"), organizationId: "", type: draft.paused ? "paused" : "resumed", note: draft.paused ? "Pause all enabled" : "Pause all cleared", at: isoNow() });
  }, state.paused ? "Business development resumed." : "All business development work is paused.");

  const saveSetup = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    update((draft) => {
      draft.setup = {
        brand: String(form.get("brand") || ""),
        territory: String(form.get("territory") || ""),
        industries: String(form.get("industries") || "").split(",").map((x) => x.trim()).filter(Boolean),
        desiredCustomer: String(form.get("desiredCustomer") || ""),
        service: String(form.get("service") || ""),
        timeZone: String(form.get("timeZone") || "America/New_York"),
        researchCap: Number(form.get("researchCap") || 5),
        excludedCompanies: String(form.get("excludedCompanies") || ""),
        connectionStatus: serverStatus,
      };
      draft.setupComplete = Boolean(String(form.get("territory") || "").trim());
      draft.setupUpdatedAt = isoNow();
      draft.mode = draft.setupComplete ? "manual" : "demo";
      draft.activities.unshift({ id: uid("act"), organizationId: "", type: "setup", note: "Setup wizard saved; live discovery remains off.", at: isoNow() });
    }, "Setup saved. Live discovery remains off.");
  };

  const addManual = (event) => {
    event.preventDefault();
    if (!manual.name.trim()) {
      setNotice("Enter a business name first.");
      return;
    }
    update((draft) => {
      const id = uid("org");
      const domain = normalizeDomain(manual.website);
      const org = {
        id,
        name: manual.name.trim(),
        alternateNames: [],
        industry: manual.industry || "Unknown",
        branch: "Main",
        serviceArea: manual.serviceArea || draft.setup.territory || "Unknown",
        website: manual.website ? `https://${domain}` : "",
        domain,
        source: manual.type,
        firstSource: manual.type,
        referralPartner: manual.referralPartner,
        status: manual.type === "inbound" ? "interested" : "new",
        inbound: manual.type === "inbound",
        interested: manual.type === "inbound",
        reviewRequested: manual.type === "inbound",
        createdAt: isoNow(),
        updatedAt: isoNow(),
      };
      draft.organizations.unshift(org);
      if (manual.email || manual.phone) {
        draft.contacts.push({ id: uid("ct"), organizationId: id, name: "Primary contact", email: normalizeEmail(manual.email), phone: normalizePhone(manual.phone), role: "unknown", createdAt: isoNow() });
      }
      draft.evidence.push({
        id: uid("ev"), organizationId: id, sourceUrl: org.website || "manual entry", retrievedAt: isoNow(), observedAt: isoNow(),
        fact: manual.type === "inbound" ? "The owner requested a review through the manual inbound route." : "The record was entered manually; no public claim has been verified.",
        implication: manual.type === "inbound" ? "Prepare the requested review before any outreach." : "Collect evidence before treating this as qualified.",
        ownerQuestion: "What decision should this review help you make?", extractionStatus: manual.type === "inbound" ? "owner-reported" : "unavailable", confidence: manual.type === "inbound" ? "medium" : "low", gaps: "Manual entry",
      });
      addActivity(draft, id, "created", `${manual.type} record added manually`);
    }, "Record added. No outreach was sent.");
    setManual({ type: "manual-url", name: "", website: "", industry: "", email: "", phone: "", referralPartner: "", serviceArea: "" });
  };

  const readCsv = async (file) => {
    const parsed = parseCsv(await file.text());
    setCsv({ fileName: file.name, ...parsed });
    const lower = parsed.headers.map((h) => h.toLowerCase());
    const guess = (names, fallback) => parsed.headers[names.map((n) => lower.indexOf(n)).find((i) => i >= 0)] || fallback;
    setMapping({
      name: guess(["name", "business", "company"], parsed.headers[0] || ""),
      website: guess(["website", "url", "domain"], ""),
      email: guess(["email", "e-mail"], ""),
      phone: guess(["phone", "telephone"], ""),
      industry: guess(["industry", "category"], ""),
      serviceArea: guess(["servicearea", "city", "area", "location"], ""),
      referralPartner: guess(["referralpartner", "referrer", "partner"], ""),
    });
  };

  const csvPreview = useMemo(() => {
    if (!csv || !state) return [];
    return csv.records.map((record) => {
      const get = (key) => mapping[key] ? String(record.raw[mapping[key]] || "").trim() : "";
      const row = {
        rowNumber: record.rowNumber,
        name: get("name"),
        domain: normalizeDomain(get("website")),
        email: normalizeEmail(get("email")),
        phone: normalizePhone(get("phone")),
        industry: get("industry") || "Unknown",
        serviceArea: get("serviceArea") || state.setup.territory || "Unknown",
        referralPartner: get("referralPartner"),
      };
      row.errors = [];
      if (!row.name) row.errors.push("missing business name");
      if (!row.domain && !row.email && !row.phone) row.errors.push("needs website, email or phone");
      row.duplicate = state.organizations.some((org) => normalizeDomain(org.domain) && normalizeDomain(org.domain) === row.domain)
        || state.contacts.some((ct) => row.email && normalizeEmail(ct.email) === row.email);
      row.suppressed = state.suppressions.some((s) => (row.email && normalizeEmail(s.email) === row.email) || (row.domain && normalizeDomain(s.domain) === row.domain));
      return row;
    });
  }, [csv, mapping, state]);

  if (!state) return <main className="bd-shell"><p>Loading business development demo…</p></main>;

  const applyImport = () => {
    const valid = csvPreview.filter((row) => !row.errors.length && !row.duplicate);
    if (!valid.length) {
      setNotice("No valid new rows to import.");
      return;
    }
    const prospective = clone(state);
    addImportRows(prospective, valid, csvPreview.length, csv.fileName);
    prospective.updatedAt = isoNow();
    if (!workspaceFitsServerLimit(prospective)) {
      setNotice(`This import would make the workspace ${Math.ceil(workspaceSizeBytes(prospective) / (1024 * 1024))} MB, above the 20 MB persistence limit. Split the CSV and import it in smaller parts; nothing was imported.`);
      return;
    }
    setState(prospective);
    setNotice(`${valid.length} rows imported. Duplicates and errors were skipped, not merged.`);
    setCsv(null);
  };

  const undoImport = (batchId) => update((draft) => {
    const batch = draft.importBatches.find((b) => b.id === batchId);
    if (!batch || batch.undone) return;
    batch.undone = true;
    draft.organizations = draft.organizations.filter((o) => !batch.organizationIds.includes(o.id));
    draft.contacts = draft.contacts.filter((c) => !batch.contactIds.includes(c.id));
    draft.activities.unshift({ id: uid("act"), organizationId: "", type: "csv-undo", note: `Import ${batch.fileName} undone; earlier history and suppressions preserved`, at: isoNow() });
  }, "Import undone. Earlier history and suppressions were preserved.");

  const createDraft = (org) => update((draft) => {
    const ev = draft.evidence.find((e) => e.organizationId === org.id);
    const item = makeDraft(org, ev);
    item.id = uid("draft");
    draft.drafts.unshift(item);
    addActivity(draft, org.id, "draft-created", "Local draft created; it has not been sent");
  }, "Local draft created. Nothing was sent.");

  const patchDraft = (draftId, patch, activityNote = "Draft edited") => update((stateDraft) => {
    const item = stateDraft.drafts.find((d) => d.id === draftId);
    if (!item) return;
    Object.assign(item, patch, { updatedAt: isoNow() });
    if (patch.subject !== undefined || patch.body !== undefined) {
      item.approvalValid = false;
      activityNote = "Draft edited; prior approval invalidated";
    }
    addActivity(stateDraft, item.organizationId, "draft-change", activityNote);
  });

  const approveDraft = (draftId) => update((stateDraft) => {
    const item = stateDraft.drafts.find((d) => d.id === draftId);
    if (!item) return;
    item.status = "approved-local";
    item.approvalValid = true;
    const contact = stateDraft.contacts.find((c) => c.organizationId === item.organizationId);
    const snapshot = { draftId, organizationId: item.organizationId, subject: item.subject, body: item.body, recipient: contact?.email || "", sender: "Larry — manual copy/export only", channel: "email", timing: "not-scheduled", approvedAt: isoNow(), immutable: true };
    stateDraft.approvals.push({ id: uid("approval"), ...snapshot });
    addActivity(stateDraft, item.organizationId, "draft-approved", "Draft approved locally; zero sends occurred");
  }, "Draft approved as copy only. Approval never sends email.");

  const rejectProspect = (org) => update((draft) => {
    const current = draft.organizations.find((item) => item.id === org.id);
    if (!current) return;
    current.status = "rejected";
    current.updatedAt = isoNow();
    addActivity(draft, org.id, "rejected", "Prospect rejected by operator");
  }, `${org.name} rejected.`);

  const neverContact = (org) => update((draft) => {
    const current = draft.organizations.find((item) => item.id === org.id);
    if (!current) return;
    const contacts = draft.contacts.filter((c) => c.organizationId === org.id);
    draft.suppressions.push({ id: uid("sup"), email: contacts[0]?.email || "", phone: contacts[0]?.phone || "", domain: normalizeDomain(org.domain), reason: "never-contact", createdAt: isoNow(), source: "operator action" });
    current.status = "suppressed";
    current.updatedAt = isoNow();
    addActivity(draft, org.id, "suppressed", "Never contact selected; minimal suppression retained");
  }, `${org.name} is suppressed and will remain opted out through reimport.`);

  const simulateInterested = (org) => update((draft) => {
    const current = draft.organizations.find((item) => item.id === org.id);
    if (!current) return;
    current.interested = true;
    current.reviewRequested = true;
    current.status = "interested";
    current.updatedAt = isoNow();
    draft.tasks = draft.tasks.map((t) => t.organizationId === org.id ? { ...t, status: "cancelled" } : t);
    draft.tasks.unshift({ id: uid("task"), organizationId: org.id, kind: "requested-review", title: "Prepare requested complimentary review", owner: "Larry", dueDate: isoNow().slice(0, 10), status: "open", createdAt: isoNow() });
    addActivity(draft, org.id, "interested-reply", "Simulated interested reply received; remaining follow-up cancelled");
  }, "Interested reply simulated. It is now in the requested-review lane in Today.");

  const generateReview = (org) => {
    update((draft) => {
      const review = complimentaryReview(draft, org);
      draft.assessments.unshift({ id: uid("assess"), organizationId: org.id, type: "complimentary", status: "draft", content: review, createdAt: isoNow(), updatedAt: isoNow() });
      draft.tasks = draft.tasks.map((t) => t.organizationId === org.id && t.kind === "requested-review" ? { ...t, status: "done" } : t);
      addActivity(draft, org.id, "review-generated", "Complimentary review generated locally");
    }, "Complimentary review generated.");
    setSelectedAssessmentOrg(org.id);
  };

  const exportAll = () => downloadText("business-development-export.csv", exportCsv(state), "text/csv;charset=utf-8");

  const renderCard = ({ org, score, next }) => {
    const contact = state.contacts.find((c) => c.organizationId === org.id) || {};
    const ev = state.evidence.filter((e) => e.organizationId === org.id);
    const shared = duplicates.filter((d) => d.organizationIds.includes(org.id));
    return <article className="bd-card" key={org.id}>
      <div className="bd-card-head">
        <div><h3>{org.name}</h3><p>{org.industry} · {org.branch} · first source: {org.firstSource}{org.referralPartner ? ` · referred by ${org.referralPartner}` : ""}</p></div>
        <strong className={`bd-score ${score.blocked ? "blocked" : ""}`}>{score.blocked ? "Blocked" : `${score.total}/100`}</strong>
      </div>
      {org.reviewRequested ? <div className="bd-priority">Requested review / interested reply</div> : null}
      {shared.map((d) => <div className="bd-warning" key={d.type + d.key}>{d.note}</div>)}
      <dl className="bd-facts">
        <dt>Website</dt><dd>{org.website ? <a href={org.website} target="_blank" rel="noreferrer">{org.website}</a> : "Unavailable"}</dd>
        <dt>Evidence source</dt><dd>{ev[0]?.sourceUrl ? <a href={ev[0].sourceUrl} target="_blank" rel="noreferrer">{ev[0].sourceUrl}</a> : "Missing evidence source"}</dd>
        <dt>Observed fact</dt><dd>{ev[0]?.fact || "Missing evidence"}</dd>
        <dt>Possible implication</dt><dd>{ev[0]?.implication || "Unknown"}</dd>
        <dt>Owner question</dt><dd>{ev[0]?.ownerQuestion || "Not enough evidence to ask a useful question."}</dd>
      </dl>
      <details><summary>Why this score?</summary>{score.components.map((c) => <p key={c.key}><strong>{c.key}</strong>: {c.points}/{c.weight} ({c.anchor}) — {c.reason}</p>)}<p>{score.note}</p></details>
      <div className="bd-next"><strong>Next:</strong> {next.step} <span>{next.reason} Owner: {next.owner}; date: {next.date}</span></div>
      <div className="bd-actions">
        <button type="button" onClick={() => createDraft(org)} disabled={state.paused || score.blocked}>Create draft</button>
        <button type="button" onClick={() => simulateInterested(org)} disabled={state.paused}>Simulate interested reply</button>
        <button type="button" onClick={() => generateReview(org)} disabled={state.paused}>Generate review</button>
        <button type="button" className="secondary" onClick={() => rejectProspect(org)} disabled={state.paused}>Skip</button>
        <button type="button" className="danger" onClick={() => neverContact(org)} disabled={state.paused}>Never contact</button>
      </div>
      {contact.email ? <small>Contact: {contact.email}</small> : <small>No direct contact recorded.</small>}
    </article>;
  };

  const today = ranked.filter(({ org }) => org.status !== "rejected").slice(0, state.setup.researchCap || 5);

  return <main className="bd-shell">
    <header className="bd-hero">
      <div><p className="bd-kicker">Business Development</p><h1>Review queue</h1><p>Research, drafts and assessments with no live outreach. Approving a draft never sends it.</p></div>
      <div className="bd-status"><span>Status: {serverStatus}</span><span>Mode: {state.mode === "demo" ? "Demo" : "Manual"}</span><button type="button" className={state.paused ? "danger" : "secondary"} onClick={pauseAll}>{state.paused ? "Paused — resume" : "Pause all"}</button></div>
    </header>
    {state.mode === "demo" ? <div className="bd-banner">Demo mode: every business uses fictional .example data. Nothing is sent and no live discovery is enabled.</div> : null}
    {state.paused ? <div className="bd-banner danger-banner">Paused: draft and research actions are disabled until Larry resumes.</div> : null}
    {notice ? <div role="status" className="bd-notice">{notice}</div> : null}
    {!state.setupComplete ? <div className="bd-banner">Setup is incomplete. You can use the demo now, but live discovery stays disabled until territory is approved.</div> : null}
    <nav className="bd-tabs" aria-label="Business development views">{TABS.map(([id, label]) => <button key={id} type="button" className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>)}</nav>

    {tab === "today" ? <section><div className="bd-section-head"><h2>Today</h2><button type="button" onClick={exportAll}>Export CSV</button></div>{today.length ? today.map(renderCard) : <p className="bd-empty">No candidates yet. Add a manual record or import a CSV.</p>}</section> : null}

    {tab === "prospects" ? <section><h2>Prospects</h2>{ranked.length ? ranked.map(renderCard) : <p className="bd-empty">No prospects. The empty state is safe: no quota is filled with weak prospects.</p>}</section> : null}

    {tab === "drafts" ? <section><h2>Drafts</h2>{state.drafts.length ? state.drafts.map((item) => {
      const org = state.organizations.find((o) => o.id === item.organizationId);
      return <article className="bd-card" key={item.id}>
        <h3>{org?.name || "Unknown business"}</h3>
        <Field label="Subject"><input value={item.subject} onChange={(e) => patchDraft(item.id, { subject: e.target.value })} /></Field>
        <Field label="Email draft"><textarea value={item.body} onChange={(e) => patchDraft(item.id, { body: e.target.value })} rows={8} /></Field>
        <p className="bd-muted">Status: {item.status}; approval {item.approvalValid ? "valid for this exact copy" : "not valid"}. Editing invalidates approval. Approval never sends.</p>
        <div className="bd-actions"><button type="button" onClick={() => approveDraft(item.id)} disabled={state.paused}>Approve draft</button><button type="button" className="secondary" onClick={() => patchDraft(item.id, { status: "rejected" }, "Draft skipped")}>Skip</button><button type="button" className="secondary" onClick={() => patchDraft(item.id, { status: "needs-evidence" }, "More evidence requested")}>Ask for more evidence</button></div>
      </article>;
    }) : <p className="bd-empty">No drafts yet. Create one from a prospect after reviewing the evidence.</p>}</section> : null}

    {tab === "assessments" ? <section><h2>Assessments</h2>
      <p className="bd-muted">Complimentary reviews use the supplied Smart Web Advisors structure. This milestone creates editable text previews, not DOCX files.</p>
      {state.assessments.length ? state.assessments.map((assessment) => {
        const org = state.organizations.find((o) => o.id === assessment.organizationId);
        return <article className="bd-card" key={assessment.id}>
          <h3>{assessment.content.title}{selectedAssessmentOrg === assessment.organizationId ? " — newest" : ""}</h3><p>Prepared for {org?.name}; status: {assessment.status}</p>
          {assessment.content.sections.map((section, i) => <p key={i}>{section}</p>)}
          <button type="button" onClick={() => downloadText(`${assessment.content.preparedFor}-complimentary-review.txt`, `${assessment.content.title}\n\n${assessment.content.sections.join("\n\n")}`)}>Download editable text</button>
        </article>;
      }) : <p className="bd-empty">No reviews yet. Generate one from Today or Prospects.</p>}
    </section> : null}

    {tab === "results" ? <Results state={state} /> : null}

    {tab === "setup" ? <section><h2>Setup wizard</h2><form className="bd-form" onSubmit={saveSetup}>
      <Field label="SWA brand"><input name="brand" defaultValue={state.setup.brand} /></Field>
      <Field label="Approved territory" hint="Required before any live discovery in a later milestone."><input name="territory" defaultValue={state.setup.territory} /></Field>
      <Field label="Industries" hint="Comma-separated"><input name="industries" defaultValue={(state.setup.industries || []).join(", ")} /></Field>
      <Field label="Desired customer"><input name="desiredCustomer" defaultValue={state.setup.desiredCustomer} /></Field>
      <Field label="Service"><input name="service" defaultValue={state.setup.service} /></Field>
      <Field label="Time zone"><input name="timeZone" defaultValue={state.setup.timeZone} /></Field>
      <Field label="Research cap per run"><input name="researchCap" type="number" min="1" max="10" defaultValue={state.setup.researchCap} /></Field>
      <Field label="Excluded companies" hint="Comma or line separated"><textarea name="excludedCompanies" defaultValue={state.setup.excludedCompanies} /></Field>
      <button type="submit">Save setup</button>
    </form></section> : null}

    {tab === "import" ? <section><h2>Import and manual entry</h2>
      <div className="bd-grid">
        <form className="bd-form" onSubmit={addManual}>
          <h3>Add one record</h3>
          <Field label="Route"><select value={manual.type} onChange={(e) => setManual({ ...manual, type: e.target.value })}><option value="manual-url">Manual URL</option><option value="referral">Referral</option><option value="inbound">Inbound inquiry</option></select></Field>
          <Field label="Business name"><input value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} /></Field>
          <Field label="Website"><input value={manual.website} onChange={(e) => setManual({ ...manual, website: e.target.value })} placeholder="business.example" /></Field>
          <Field label="Industry"><input value={manual.industry} onChange={(e) => setManual({ ...manual, industry: e.target.value })} /></Field>
          <Field label="Email"><input value={manual.email} onChange={(e) => setManual({ ...manual, email: e.target.value })} /></Field>
          <Field label="Phone"><input value={manual.phone} onChange={(e) => setManual({ ...manual, phone: e.target.value })} /></Field>
          {manual.type === "referral" ? <Field label="Referral partner"><input value={manual.referralPartner} onChange={(e) => setManual({ ...manual, referralPartner: e.target.value })} /></Field> : null}
          <Field label="Service area"><input value={manual.serviceArea} onChange={(e) => setManual({ ...manual, serviceArea: e.target.value })} /></Field>
          <button type="submit">Add record</button>
        </form>
        <div className="bd-form"><h3>UTF-8 CSV import</h3><input aria-label="CSV file" type="file" accept=".csv,text/csv" onChange={(e) => e.target.files[0] && readCsv(e.target.files[0])} />
          {csv ? <div><h4>Mapping and preview</h4>{Object.keys(mapping).map((key) => <Field key={key} label={key}><select value={mapping[key]} onChange={(e) => setMapping({ ...mapping, [key]: e.target.value })}><option value="">Not imported</option>{csv.headers.map((h) => <option key={h} value={h}>{h}</option>)}</select></Field>)}
          <div className="bd-table-wrap"><table><thead><tr><th>Row</th><th>Business</th><th>Status</th></tr></thead><tbody>{csvPreview.map((row) => <tr key={row.rowNumber}><td>{row.rowNumber}</td><td>{row.name || "Missing"}</td><td>{row.errors.join("; ") || (row.duplicate ? "Duplicate review" : row.suppressed ? "Suppressed import" : "Ready")}</td></tr>)}</tbody></table></div>
          <button type="button" onClick={applyImport}>Import valid new rows</button></div> : <p className="bd-empty">Choose a CSV to map, preview and review duplicates before anything is imported.</p>}
          <h4>Import history</h4>{state.importBatches.map((batch) => <p key={batch.id}>{batch.fileName}: {batch.organizationIds.length} imported, {batch.skipped} skipped {batch.undone ? "(undone)" : <button type="button" className="secondary" onClick={() => undoImport(batch.id)}>Undo</button>}</p>)}
        </div>
      </div>
    </section> : null}
  </main>;
}

function Results({ state }) {
  const outcomes = state.outcomes || [];
  const won = outcomes.filter((o) => o.result === "won").length;
  const lost = outcomes.filter((o) => o.result === "lost").length;
  const open = outcomes.filter((o) => o.result === "open").length;
  const decided = won + lost;
  const winRate = decided ? `${Math.round((won / decided) * 100)}%` : "Unavailable";
  const counts = {
    businesses: state.organizations.length,
    interested: state.organizations.filter((o) => o.interested).length,
    reviews: state.assessments.length,
    approvals: state.approvals.length,
    suppressed: state.suppressions.length,
  };
  return <section><h2>Results</h2><div className="bd-metrics">
    {Object.entries(counts).map(([k, v]) => <div key={k}><strong>{v}</strong><span>{k}</span></div>)}
    <div><strong>{winRate}</strong><span>decided estimates won</span></div>
    <div><strong>{open}</strong><span>open estimates</span></div>
  </div><p className="bd-muted">Demo activity is labeled demo and is not a production total. Sent, replied, booked and won remain separate. No live sends exist in this milestone.</p></section>;
}
