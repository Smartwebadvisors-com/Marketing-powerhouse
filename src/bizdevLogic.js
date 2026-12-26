export const BIZDEV_VERSION = 1;
export const BIZDEV_SERVER_LIMIT_BYTES = 25 * 1024 * 1024;
export const BIZDEV_CLIENT_LIMIT_BYTES = 20 * 1024 * 1024;

export function workspaceSizeBytes(state) {
  return new Blob([JSON.stringify(state || {})]).size;
}

export function workspaceFitsServerLimit(state) {
  return workspaceSizeBytes(state) <= BIZDEV_CLIENT_LIMIT_BYTES;
}

export function uid(prefix = "bd") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function isoNow() {
  return new Date().toISOString();
}

export function normalizeDomain(value) {
  if (!value) return "";
  let text = String(value).trim().toLowerCase();
  if (!text) return "";
  text = text.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  return text.replace(/\.$/, "");
}

export function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

export function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
}

export function normalizeName(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function safeCsvCell(value) {
  const text = value == null ? "" : String(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const source = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell); cell = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((v) => v !== "")) rows.push(row);
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows[0].map((h) => h.trim());
  return {
    headers,
    records: rows.slice(1).map((values, index) => ({
      rowNumber: index + 2,
      raw: Object.fromEntries(headers.map((h, i) => [h, values[i] || ""])),
    })),
  };
}

function timeValue(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? time : 0;
}

function recordTime(item) {
  if (!item || typeof item !== "object") return 0;
  return Math.max(...["updatedAt", "approvedAt", "createdAt", "at", "retrievedAt", "observedAt"].map((key) => timeValue(item[key])));
}

function stableRecordKey(item, index) {
  if (!item || typeof item !== "object") return `row:${index}`;
  if (item.id) return `id:${item.id}`;
  return `key:${[item.organizationId, item.draftId, item.email, item.domain, item.phone, item.type, item.title].filter(Boolean).join("|") || index}`;
}

const MERGE_COLLECTIONS = ["organizations", "contacts", "evidence", "activities", "drafts", "approvals", "tasks", "suppressions", "assessments", "outcomes", "importBatches"];
const TIMESTAMP_KEYS = new Set(["updatedAt", "approvedAt", "createdAt", "at", "retrievedAt", "observedAt"]);
let canonicalSeedCache = null;

function stableMergeValue(value) {
  if (Array.isArray(value)) return value.map(stableMergeValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().filter((key) => !TIMESTAMP_KEYS.has(key) && key !== "revision").map((key) => [key, stableMergeValue(value[key])]));
  }
  return value;
}

function canonicalSeedMap() {
  if (canonicalSeedCache) return canonicalSeedCache;
  const seed = seedDemoState();
  canonicalSeedCache = new Map();
  MERGE_COLLECTIONS.forEach((collection) => {
    (seed[collection] || []).forEach((item) => {
      if (item && item.id) canonicalSeedCache.set(`${collection}:${item.id}`, JSON.stringify(stableMergeValue(item)));
    });
  });
  return canonicalSeedCache;
}

function isCanonicalSeedRecord(collection, item) {
  if (!item || !item.id) return false;
  return canonicalSeedMap().get(`${collection}:${item.id}`) === JSON.stringify(stableMergeValue(item));
}

function sameMeaningfulSetup(setup, canonical) {
  const a = setup && typeof setup === "object" ? setup : {};
  const b = canonical && typeof canonical === "object" ? canonical : {};
  return ["brand", "territory", "desiredCustomer", "service", "timeZone", "excludedCompanies"].every((key) => String(a[key] || "") === String(b[key] || ""))
    && JSON.stringify(a.industries || []) === JSON.stringify(b.industries || [])
    && Number(a.researchCap || 5) === Number(b.researchCap || 5);
}

function isCanonicalDemoSetup(setup) {
  return sameMeaningfulSetup(setup, seedDemoState().setup);
}

function mergeRecordLists(collection, serverList, localList) {
  const merged = [];
  const positions = new Map();
  const add = (item, index, preferLocal) => {
    const key = stableRecordKey(item, index);
    if (!positions.has(key)) {
      positions.set(key, merged.length);
      merged.push(item);
      return;
    }
    const position = positions.get(key);
    const existing = merged[position];
    const existingCanonical = isCanonicalSeedRecord(collection, existing);
    const nextCanonical = isCanonicalSeedRecord(collection, item);
    if (nextCanonical && !existingCanonical) return;
    if (!nextCanonical && existingCanonical) {
      merged[position] = item;
      return;
    }
    const existingTime = recordTime(existing);
    const nextTime = recordTime(item);
    if (nextTime > existingTime || (nextTime === existingTime && preferLocal)) merged[position] = item;
  };
  (Array.isArray(serverList) ? serverList : []).forEach((item, index) => add(item, index, false));
  (Array.isArray(localList) ? localList : []).forEach((item, index) => add(item, index, true));
  return merged;
}

function chooseSettingsSource(server, local, newer) {
  const serverSetupTime = timeValue(server.setupUpdatedAt);
  const localSetupTime = timeValue(local.setupUpdatedAt);
  if (serverSetupTime || localSetupTime) return localSetupTime > serverSetupTime ? local : server;
  const serverCanonical = isCanonicalDemoSetup(server.setup);
  const localCanonical = isCanonicalDemoSetup(local.setup);
  if (localCanonical && !serverCanonical) return server;
  if (serverCanonical && !localCanonical) return local;
  return newer;
}

function choosePaused(server, local) {
  const serverTime = timeValue(server.pausedAt);
  const localTime = timeValue(local.pausedAt);
  if (serverTime || localTime) {
    const source = localTime > serverTime ? local : server;
    return { paused: Boolean(source.paused), pausedAt: source.pausedAt || "" };
  }
  return { paused: Boolean(server.paused) || Boolean(local.paused), pausedAt: "" };
}

export function mergeWorkspaceStates(serverState, localState) {
  const server = serverState && typeof serverState === "object" ? serverState : {};
  const local = localState && typeof localState === "object" ? localState : {};
  const serverTime = timeValue(server.updatedAt);
  const localTime = timeValue(local.updatedAt);
  const newer = localTime >= serverTime ? local : server;
  const older = newer === local ? server : local;
  const settingsSource = chooseSettingsSource(server, local, newer);
  const pauseState = choosePaused(server, local);
  const merged = {
    ...older,
    ...newer,
    setup: { ...(settingsSource.setup || {}) },
    setupComplete: Boolean(settingsSource.setupComplete),
    mode: settingsSource.mode || newer.mode,
    setupUpdatedAt: settingsSource.setupUpdatedAt || "",
    paused: pauseState.paused,
    pausedAt: pauseState.pausedAt,
  };
  MERGE_COLLECTIONS.forEach((key) => {
    merged[key] = mergeRecordLists(key, server[key], local[key]);
  });
  merged.updatedAt = new Date(Math.max(serverTime, localTime, Date.now())).toISOString();
  return merged;
}

export function emptyBizdevState() {
  return {
    version: BIZDEV_VERSION,
    mode: "demo",
    paused: false,
    pausedAt: "",
    setupComplete: false,
    setupUpdatedAt: "",
    updatedAt: isoNow(),
    setup: {
      brand: "Smart Web Advisors",
      territory: "",
      industries: [],
      desiredCustomer: "",
      service: "",
      timeZone: "America/New_York",
      researchCap: 5,
      excludedCompanies: "",
      connectionStatus: "Demo",
    },
    organizations: [],
    contacts: [],
    evidence: [],
    activities: [],
    drafts: [],
    approvals: [],
    tasks: [],
    suppressions: [],
    assessments: [],
    outcomes: [],
    importBatches: [],
  };
}

function demoEvidence(id, organizationId, fact, implication, question, daysAgo, confidence = "high", sourceUrl = "") {
  const at = new Date(Date.now() - daysAgo * 86400000).toISOString();
  return {
    id,
    organizationId,
    sourceUrl: sourceUrl || `https://${organizationId}.example`,
    retrievedAt: at,
    observedAt: at,
    fact,
    implication,
    ownerQuestion: question,
    extractionStatus: "observed",
    confidence,
    gaps: confidence === "high" ? "" : "Owner confirmation needed",
  };
}

function demoOrganization(id, name, industry, branch, extra = {}) {
  return {
    id,
    name,
    alternateNames: extra.alternateNames || [],
    industry,
    branch,
    serviceArea: extra.serviceArea || "Demo territory",
    website: `https://${id}.example`,
    domain: `${id}.example`,
    source: extra.source || "manual-url",
    firstSource: extra.source || "manual-url",
    referralPartner: extra.referralPartner || "",
    status: extra.status || "new",
    inbound: Boolean(extra.inbound),
    interested: Boolean(extra.interested),
    reviewRequested: Boolean(extra.reviewRequested),
    createdAt: extra.createdAt || isoNow(),
    updatedAt: extra.updatedAt || isoNow(),
  };
}

export function seedDemoState() {
  const state = emptyBizdevState();
  state.mode = "demo";
  state.setup = {
    ...state.setup,
    territory: "Demo County",
    industries: ["Home Services", "Food & Beverage", "Professional Services"],
    desiredCustomer: "Owner-operated local service businesses",
    service: "Website review and customer-inquiry improvement",
    connectionStatus: "Demo",
  };
  state.organizations = [
    demoOrganization("solidrockcontracting", "Solid Rock Contracting", "Home Services", "Main", { source: "manual-url" }),
    demoOrganization("bluelanterncafe", "Blue Lantern Cafe", "Food & Beverage", "Downtown", { source: "manual-url" }),
    demoOrganization("cedarhilladvisors", "Cedar Hill Advisors", "Professional Services", "Main", { source: "referral", referralPartner: "Demo Referral Partner" }),
    demoOrganization("harborlaw", "Harbor Law Firm", "Professional Services", "Main", { source: "manual-url" }),
    { ...demoOrganization("solidrockcontracting-east", "Solid Rock Contracting", "Home Services", "East Branch", { source: "csv-import" }), domain: "solidrockcontracting.example", website: "https://solidrockcontracting.example/east" },
    demoOrganization("mapleoptout", "Maple Opt-Out Shop", "Retail", "Main", { source: "csv-import", status: "suppressed" }),
    demoOrganization("quietmissingevidence", "Quiet Missing Evidence LLC", "Professional Services", "Main", { source: "manual-url" }),
    demoOrganization("inboundreviewrequest", "Inbound Review Request Co", "Home Services", "Main", { source: "inbound", inbound: true, interested: true, reviewRequested: true }),
  ];
  state.contacts = [
    { id: "ct_solid", organizationId: "solidrockcontracting", name: "Demo Owner", email: "owner@solidrockcontracting.example", phone: "5550101", role: "owner", createdAt: isoNow() },
    { id: "ct_optout", organizationId: "mapleoptout", name: "Opted Out", email: "owner@mapleoptout.example", phone: "", role: "owner", createdAt: isoNow() },
    { id: "ct_inbound", organizationId: "inboundreviewrequest", name: "Inbound Owner", email: "owner@inboundreviewrequest.example", phone: "", role: "owner", createdAt: isoNow() },
  ];
  state.evidence = [
    demoEvidence("ev_solid", "solidrockcontracting", "The estimate page explains remodeling services but the contact step is below several long sections.", "A ready customer may not notice the estimate action quickly.", "Which jobs would you like more of this season?", 4),
    demoEvidence("ev_cafe", "bluelanterncafe", "The cafe publishes weekly specials and a visible phone number.", "A clear existing strength is fresh, specific information.", "Which nights need more bookings?", 6),
    demoEvidence("ev_cedar", "cedarhilladvisors", "The referral partner says the firm wants more retirement-planning inquiries.", "Owner-reported interest makes this a referral candidate, not a cold prospect.", "Would an introduction be useful this week?", 2, "medium"),
    demoEvidence("ev_inbound", "inboundreviewrequest", "The owner asked for a complimentary review through the demo inbound form.", "A requested review should be prepared before any outreach sequence.", "What decision should the review help you make?", 0),
  ];
  state.suppressions = [{ id: "sup_maple", email: "owner@mapleoptout.example", domain: "mapleoptout.example", reason: "opt-out", createdAt: isoNow(), source: "demo seed" }];
  state.drafts = [
    makeDraft(state.organizations[0], state.evidence[0]),
    makeDraft(state.organizations[2], state.evidence[2], "warm"),
  ];
  state.tasks = [
    { id: "task_inbound", organizationId: "inboundreviewrequest", kind: "requested-review", title: "Prepare requested complimentary review", owner: "Larry", dueDate: isoNow().slice(0, 10), status: "open", createdAt: isoNow() },
    { id: "task_solid", organizationId: "solidrockcontracting", kind: "review-draft", title: "Review draft invitation", owner: "Larry", dueDate: isoNow().slice(0, 10), status: "open", createdAt: isoNow() },
  ];
  state.activities = state.organizations.map((org) => ({ id: `act_${org.id}`, organizationId: org.id, type: "seeded", note: "Synthetic demo record created", at: org.createdAt }));
  return state;
}

export function makeDraft(org, evidence, variant = "standard") {
  const firstObservation = evidence?.fact || "I do not yet have a verified observation.";
  const subject = variant === "warm"
    ? `Introduction idea for ${org.name}`
    : `A review idea for ${org.name}`;
  const body = variant === "warm"
    ? `Hello,\n\n${org.referralPartner || "A mutual contact"} thought ${org.name} might be a good fit for a complimentary Smart Web Advisors review. ${firstObservation}\n\nWould you like Larry to prepare a short written review and send it by email? There is no call required.\n\nSmart Web Advisors`
    : `Hello,\n\nI noticed that ${firstObservation}\n\nI prepare a short complimentary review for local businesses. It shows one thing that is already working, up to three supported opportunities, and one practical step to try. Would you like me to send the review by email?\n\nLarry\nSmart Web Advisors`;
  return {
    id: `draft_${org.id}_${variant}`,
    organizationId: org.id,
    channel: "email",
    variant,
    subject,
    body,
    status: "local-draft",
    approvalValid: false,
    createdAt: isoNow(),
    updatedAt: isoNow(),
  };
}

function evidenceFor(state, organizationId) {
  return state.evidence.filter((e) => e.organizationId === organizationId);
}

function daysOld(iso) {
  const time = Date.parse(iso || "");
  if (!Number.isFinite(time)) return Infinity;
  return (Date.now() - time) / 86400000;
}

export function scoreOrganization(state, org) {
  const ev = evidenceFor(state, org.id);
  const industries = (state.setup.industries || []).map((x) => String(x).toLowerCase());
  const components = [];
  const add = (key, weight, points, anchor, reason, evidenceIds = []) => components.push({ key, weight, points, anchor, reason, evidenceIds });

  if (industries.includes(String(org.industry || "").toLowerCase())) add("serviceFit", 25, 25, "full", "Industry matches the approved service focus.", ev.map((e) => e.id).slice(0, 1));
  else if (org.industry) add("serviceFit", 25, 12.5, "half", "Industry is known but is outside the approved focus.", []);
  else add("serviceFit", 25, 0, "zero", "Industry is unknown.", []);

  const opportunity = ev.find((e) => /may|could|opportunity|below|quiet|missing/i.test(`${e.fact} ${e.implication}`));
  if (opportunity && opportunity.confidence === "high") add("observedOpportunity", 30, 30, "full", "A dated observed opportunity is recorded.", [opportunity.id]);
  else if (opportunity) add("observedOpportunity", 30, 15, "half", "An opportunity is recorded but needs confirmation.", [opportunity.id]);
  else add("observedOpportunity", 30, 0, "zero", "No supported opportunity evidence is available.", []);

  const contacts = state.contacts.filter((c) => c.organizationId === org.id);
  if (contacts.some((c) => normalizeEmail(c.email).includes("@"))) add("contactability", 20, 20, "full", "A normalized email address is available.", []);
  else if (contacts.some((c) => normalizePhone(c.phone))) add("contactability", 20, 20, "full", "A normalized phone number is available.", []);
  else if (org.website) add("contactability", 20, 10, "half", "Only a website or contact page is known.", []);
  else add("contactability", 20, 0, "zero", "No contact route is known.", []);

  const territory = String(state.setup.territory || "").toLowerCase();
  if (territory && String(org.serviceArea || "").toLowerCase().includes(territory.split(" ")[0])) add("marketRelevance", 15, 15, "full", "Service area matches the approved territory.", []);
  else if (org.serviceArea) add("marketRelevance", 15, 7.5, "half", "Service area is recorded but not confirmed in territory.", []);
  else add("marketRelevance", 15, 0, "zero", "Market fit is unknown.", []);

  const freshest = Math.min(...ev.map((e) => daysOld(e.observedAt || e.retrievedAt)), Infinity);
  if (freshest <= 30) add("freshnessConfidence", 10, 10, "full", "Evidence is less than 30 days old.", ev.map((e) => e.id));
  else if (freshest <= 90) add("freshnessConfidence", 10, 5, "half", "Evidence is stale but less than 90 days old.", ev.map((e) => e.id));
  else add("freshnessConfidence", 10, 0, "zero", "No fresh evidence is available.", []);

  const suppressed = isSuppressed(state, org, contacts);
  const total = components.reduce((sum, c) => sum + c.points, 0);
  return {
    total: Math.round(total),
    components,
    blocked: suppressed || isExcluded(state, org),
    bucket: suppressed || isExcluded(state, org) ? "excluded" : total >= 70 ? "research-priority" : total >= 40 ? "needs-evidence" : "low-priority",
    note: "Research priority only; it is not sales qualification.",
  };
}

export function isExcluded(state, org) {
  const excluded = String(state.setup.excludedCompanies || "").toLowerCase().split(/[\n,]/).map((x) => normalizeName(x)).filter(Boolean);
  return excluded.includes(normalizeName(org.name));
}

export function isSuppressed(state, org, contacts = null) {
  const domain = normalizeDomain(org.domain || org.website);
  const contactList = contacts || state.contacts.filter((c) => c.organizationId === org.id);
  const emails = contactList.map((c) => normalizeEmail(c.email));
  const phones = contactList.map((c) => normalizePhone(c.phone));
  return org.status === "suppressed" || state.suppressions.some((s) => (s.domain && normalizeDomain(s.domain) === domain) || (s.email && emails.includes(normalizeEmail(s.email))) || (s.phone && phones.includes(normalizePhone(s.phone))));
}

export function findDuplicateGroups(state) {
  const groups = [];
  const byDomain = new Map();
  state.organizations.forEach((org) => {
    const domain = normalizeDomain(org.domain || org.website);
    if (!domain) return;
    if (!byDomain.has(domain)) byDomain.set(domain, []);
    byDomain.get(domain).push(org);
  });
  byDomain.forEach((orgs, domain) => {
    if (orgs.length > 1) groups.push({ type: "shared-domain", key: domain, organizationIds: orgs.map((o) => o.id), note: "Possible branches sharing a domain; never auto-merge." });
  });
  const byName = new Map();
  state.organizations.forEach((org) => {
    const key = normalizeName(org.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(org);
  });
  byName.forEach((orgs, name) => {
    if (orgs.length > 1) groups.push({ type: "likely-name-match", key: name, organizationIds: orgs.map((o) => o.id), note: "Exact or alternate business name match requires review." });
  });
  return groups;
}

export function recommendedNext(state, org) {
  if (org.reviewRequested || org.inbound) return { step: "Prepare the requested complimentary review", reason: "Requested reviews come first.", owner: "Larry", date: isoNow().slice(0, 10) };
  if (isSuppressed(state, org)) return { step: "Do not contact", reason: "A suppression or opt-out is active.", owner: "Larry", date: isoNow().slice(0, 10) };
  const score = scoreOrganization(state, org);
  if (score.blocked) return { step: "Review exclusion", reason: "An exclusion blocks outreach regardless of score.", owner: "Larry", date: isoNow().slice(0, 10) };
  const draft = state.drafts.find((d) => d.organizationId === org.id && d.status !== "rejected");
  if (draft) return { step: "Review the draft invitation", reason: "A local draft exists and approving it never sends it.", owner: "Larry", date: isoNow().slice(0, 10) };
  if (score.total < 40) return { step: "Ask for more evidence", reason: "The transparent score lacks enough supported evidence.", owner: "Larry", date: isoNow().slice(0, 10) };
  return { step: "Create a concise email draft", reason: "The record is contactable and has a supported observation.", owner: "Larry", date: isoNow().slice(0, 10) };
}

export function complimentaryReview(state, org) {
  const ev = evidenceFor(state, org.id);
  const first = ev[0];
  const strength = ev.find((e) => /publishes|visible|strength|works/i.test(`${e.fact} ${e.implication}`)) || first;
  const opportunities = ev.filter((e) => e !== strength).slice(0, 3);
  return {
    title: `Business Growth Opportunity Review — ${org.name}`,
    preparedFor: org.name,
    preparedAt: isoNow(),
    sections: [
      `What already works: ${strength ? strength.fact : "Unavailable — no verified strength has been recorded."}`,
      ...opportunities.map((e, i) => `Opportunity ${i + 1}: ${e.fact} Try or confirm: ${e.implication} Owner question: ${e.ownerQuestion}`),
      opportunities.length ? "" : "Opportunities: unavailable until supported evidence is collected.",
      `One improvement to try this week: confirm the customer next step on ${org.website || org.domain} and track qualified inquiries for the next 30 days.`,
      "For the 15-minute conversation: Which kind of work would you like more of? What happened after the last inquiry?",
      `What we reviewed: ${ev.map((e) => `${e.sourceUrl} checked ${String(e.observedAt || e.retrievedAt).slice(0, 10)}`).join("; ") || "No public evidence reviewed"}. Public information alone cannot establish lost sales, profitability or response speed.`,
    ].filter(Boolean),
  };
}

export function exportCsv(state) {
  const headers = ["organization", "domain", "email", "status", "score", "first_source", "referral_partner"];
  const rows = state.organizations.map((org) => {
    const contact = state.contacts.find((c) => c.organizationId === org.id) || {};
    const score = scoreOrganization(state, org).total;
    return [org.name, org.domain, contact.email || "", org.status, String(score), org.firstSource, org.referralPartner].map(safeCsvCell);
  });
  const esc = (v) => /[",\n\r]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v;
  return `${headers.join(",")}\n${rows.map((r) => r.map(esc).join(",")).join("\n")}`;
}
