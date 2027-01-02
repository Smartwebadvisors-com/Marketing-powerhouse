import prospectQualification from "./prospectQualification.mjs";
import prospectSourcesCore from "./prospectSourcesCore.mjs";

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

const CLIENT_BLOCK_KINDS = new Set(["heading", "paragraph", "emphasis", "bullet"]);

const SAMPLE_DISCLOSURE = "Sample report: all businesses and observations are fictional. Demo URLs are not live public websites; any isolated retrieval is disclosed per source.";
const CONSULTATION_PRINT_URL = "smartwebadvisors.com/contact/";

function consultationBlocks(type) {
  const text = type === "paid"
    ? `Want to talk through implementation support for this plan? Contact Smart Web Advisors at ${CONSULTATION_PRINT_URL}.`
    : `Want to talk through your next step? Request a free consultation with Smart Web Advisors at ${CONSULTATION_PRINT_URL}.`;
  return [
    { kind: "heading", text: "Next step" },
    { kind: "paragraph", text },
  ];
}

function isSampleDisclosure(value) {
  return /fictional demo records|sample report: all businesses/i.test(String(value || ""));
}

function sanitizeClientBlock(block, index) {
  const kind = CLIENT_BLOCK_KINDS.has(block?.kind) ? block.kind : "paragraph";
  // eslint-disable-next-line no-control-regex
  let text = String(block?.text == null ? "" : block.text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  if (text === "Owner question: Which form fields do homeowners complete before deciding to call?") {
    text = "Owner question: If a form exists, which fields do homeowners complete?";
  }
  return {
    id: typeof block?.id === "string" && block.id ? block.id.slice(0, 80) : `block-${index + 1}`,
    kind,
    text,
    locked: block?.locked === true,
    sectionKey: typeof block?.sectionKey === "string" && /^[a-z0-9-]{2,60}$/.test(block.sectionKey) ? block.sectionKey : "",
  };
}

export function createClientDocument(meta, blocks) {
  return {
    version: 1,
    title: String(meta?.title || "Smart Web Advisors Assessment"),
    type: meta?.type === "paid" ? "paid" : "complimentary",
    preparedFor: String(meta?.preparedFor || "Unknown business"),
    branch: String(meta?.branch || "Main"),
    preparedAt: String(meta?.preparedAt || ""),
    status: String(meta?.status || "draft"),
    blocks: (Array.isArray(blocks) ? blocks : []).map(sanitizeClientBlock).filter((block) => block.text),
  };
}

export function flattenClientDocument(document) {
  return (Array.isArray(document?.blocks) ? document.blocks : []).map((block) => String(block.text || "")).filter(Boolean);
}

export function normalizeClientDocument(content) {
  const source = content && typeof content === "object" ? content : {};
  const existing = source.clientDocument && typeof source.clientDocument === "object" ? source.clientDocument : null;
  if (existing && Array.isArray(existing.blocks) && existing.blocks.length) {
    return createClientDocument({ ...source, ...existing }, existing.blocks);
  }
  const sections = Array.isArray(source.sections) ? source.sections : [];
  const blocks = Array.isArray(source.blocks) && source.blocks.length ? source.blocks : sections.map((text) => ({ kind: "paragraph", text }));
  if ((source.demoData === true || (Array.isArray(source.assumptions) && source.assumptions.some((item) => isSampleDisclosure(item)))) && !blocks.some((block) => isSampleDisclosure(block.text))) {
    blocks.push({ kind: "paragraph", text: SAMPLE_DISCLOSURE, locked: true });
  }
  return createClientDocument(source, blocks);
}

export function clientDocumentWithBlock(document, block) {
  const base = normalizeClientDocument(document);
  const text = String(block?.text || "").trim();
  if (!text) return base;
  return createClientDocument(base, [...base.blocks, { kind: block.kind || "paragraph", text }]);
}

export function clientDocumentWithBlockBefore(document, beforeHeading, block) {
  const base = normalizeClientDocument(document);
  const text = String(block?.text || "").trim();
  if (!text) return base;
  const next = { kind: block.kind || "paragraph", text };
  const index = base.blocks.findIndex((item) => item.kind === "heading" && item.text === beforeHeading);
  const blocks = [...base.blocks];
  if (index >= 0) blocks.splice(index, 0, next);
  else blocks.push(next);
  return createClientDocument(base, blocks);
}

export function clientDocumentReplaceSection(document, headingText, replacementBlocks) {
  const base = normalizeClientDocument(document);
  const index = base.blocks.findIndex((item) => item.kind === "heading" && item.text === headingText);
  if (index < 0) return base;
  const end = base.blocks.findIndex((item, itemIndex) => itemIndex > index && item.kind === "heading");
  const replacement = (Array.isArray(replacementBlocks) ? replacementBlocks : []).map((block) => ({ kind: block.kind || "paragraph", text: String(block.text || "").trim() })).filter((block) => block.text);
  const blocks = [...base.blocks];
  blocks.splice(index + 1, (end < 0 ? blocks.length : end) - index - 1, ...replacement);
  return createClientDocument(base, blocks);
}

export function clientDocumentAppendToSection(document, headingText, additionalBlocks) {
  const base = normalizeClientDocument(document);
  const index = base.blocks.findIndex((item) => item.kind === "heading" && item.text === headingText);
  if (index < 0) return createClientDocument(base, [...base.blocks, ...(Array.isArray(additionalBlocks) ? additionalBlocks : [])]);
  const end = base.blocks.findIndex((item, itemIndex) => itemIndex > index && item.kind === "heading");
  const existing = base.blocks.slice(index + 1, end < 0 ? base.blocks.length : end);
  return clientDocumentReplaceSection(base, headingText, [...existing, ...(Array.isArray(additionalBlocks) ? additionalBlocks : [])]);
}

function clientDocumentSectionIndex(document, sectionKey, fallbackHeading = "") {
  const blocks = Array.isArray(document?.blocks) ? document.blocks : [];
  const keyed = blocks.findIndex((item) => item.kind === "heading" && item.sectionKey === sectionKey);
  if (keyed >= 0) return keyed;
  return blocks.findIndex((item) => item.kind === "heading" && item.text === fallbackHeading);
}

export function clientDocumentReplaceSectionByKey(document, sectionKey, fallbackHeading, replacementBlocks) {
  const base = normalizeClientDocument(document);
  const index = clientDocumentSectionIndex(base, sectionKey, fallbackHeading);
  if (index < 0) return base;
  const end = base.blocks.findIndex((item, itemIndex) => itemIndex > index && item.kind === "heading");
  const replacement = (Array.isArray(replacementBlocks) ? replacementBlocks : []).map((block) => ({ kind: block.kind || "paragraph", text: String(block.text || "").trim(), sectionKey: block.sectionKey || "" })).filter((block) => block.text);
  const blocks = [...base.blocks];
  blocks.splice(index + 1, (end < 0 ? blocks.length : end) - index - 1, ...replacement);
  return createClientDocument(base, blocks);
}

export function clientDocumentAppendToSectionByKey(document, sectionKey, fallbackHeading, additionalBlocks) {
  const base = normalizeClientDocument(document);
  const index = clientDocumentSectionIndex(base, sectionKey, fallbackHeading);
  if (index < 0) return createClientDocument(base, [...base.blocks, ...(Array.isArray(additionalBlocks) ? additionalBlocks : [])]);
  const end = base.blocks.findIndex((item, itemIndex) => itemIndex > index && item.kind === "heading");
  const existing = base.blocks.slice(index + 1, end < 0 ? base.blocks.length : end);
  return clientDocumentReplaceSectionByKey(base, sectionKey, fallbackHeading, [...existing, ...(Array.isArray(additionalBlocks) ? additionalBlocks : [])]);
}

const COMPARE_STOP_WORDS = new Set("about after also and are because been before being both but can could each for from have into more only other over should than that the their them then there these they this through what when where which while with without would your".split(" "));

function compareText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\b(?:may|might|could|can)?\s*not\s+(?:notice|see|spot)\b/g, " miss ")
    .replace(/\b(?:easy|hard|difficult)\s+to\s+(?:miss|overlook|notice|see|spot)\b/g, " miss ")
    .replace(/^(?:measure|owner question|hypothesis, not finding|why it matters|decision-relevant missing evidence)\s*:\s*/i, "")
    .replace(/^\d+\.\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function canonicalCompareToken(token) {
  let canonical = String(token || "");
  if (canonical.length > 5 && canonical.endsWith("ly")) canonical = canonical.slice(0, -2);
  if (canonical.length > 5 && canonical.endsWith("ies")) canonical = `${canonical.slice(0, -3)}y`;
  else if (canonical.length > 4 && canonical.endsWith("s")) canonical = canonical.slice(0, -1);
  const synonyms = { below: "buried", underneath: "buried", hidden: "buried" };
  return synonyms[canonical] || canonical;
}

function compareTokens(value) {
  return new Set(compareText(value).split(" ").filter((token) => token.length > 2 && !COMPARE_STOP_WORDS.has(token)).map(canonicalCompareToken));
}

function distinctCriticalDetails(candidate, existing) {
  const original = [candidate, existing].map((value) => String(value || "").toLowerCase());
  const numbers = original.map((text) => new Set((text.match(/\b\d+(?:[,.]\d+)?\b/g) || []).map((item) => item.replace(/,/g, ""))));
  if (numbers[0].size && numbers[1].size && [...numbers[0]].some((item) => !numbers[1].has(item))) return true;
  const devices = original.map((text) => new Set((text.match(/\b(?:mobile|desktop|tablet|phone)\b/g) || [])));
  if (devices[0].size && devices[1].size && [...devices[0]].some((item) => !devices[1].has(item))) return true;
  const actor = original.map((text) => [...new Set(text.match(/\b(?:owner|staff|team|employee)\b/g) || [])].sort().join(" "));
  if (actor[0] && actor[1] && actor[0] !== actor[1]) return true;
  const labels = ["measure", "stop rule", "resources/cost", "owner"];
  return labels.some((label) => {
    const segments = original.map((text) => {
      const match = text.match(new RegExp(`${label}:\\s*([^.]+)`));
      return match ? compareText(match[1]) : "";
    });
    if (!segments[0] || !segments[1] || segments[0] === segments[1]) return false;
    const left = new Set(segments[0].split(" ").filter((token) => token.length > 2 && !COMPARE_STOP_WORDS.has(token)));
    const right = new Set(segments[1].split(" ").filter((token) => token.length > 2 && !COMPARE_STOP_WORDS.has(token)));
    if (!left.size || !right.size) return true;
    const overlap = [...left].filter((token) => right.has(token)).length;
    return overlap / Math.min(left.size, right.size) < 0.75;
  });
}

export function clientTextRepeat(candidate, existing) {
  const left = compareText(candidate);
  const right = compareText(existing);
  if (!left || !right) return false;
  if (left === right) return true;
  if (distinctCriticalDetails(candidate, existing)) return false;
  const leftTokens = compareTokens(candidate);
  const rightTokens = compareTokens(existing);
  if (!leftTokens.size || !rightTokens.size) return false;
  const overlap = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  return overlap >= 4 && overlap / Math.min(leftTokens.size, rightTokens.size) >= 0.78 && overlap / Math.max(leftTokens.size, rightTokens.size) >= 0.65;
}

function coveredByReferenceCorpus(candidate, referenceBlocks) {
  const tokens = compareTokens(candidate);
  if (tokens.size < 4) return false;
  const corpus = new Set();
  (Array.isArray(referenceBlocks) ? referenceBlocks : []).forEach((item) => {
    if (item.kind !== "heading") compareTokens(item.text).forEach((token) => corpus.add(token));
  });
  const overlap = [...tokens].filter((token) => corpus.has(token)).length;
  return tokens.size >= 4 && overlap === tokens.size;
}

export function filterNovelClientBlocks(candidateBlocks, referenceBlocks) {
  const accepted = [];
  (Array.isArray(candidateBlocks) ? candidateBlocks : []).forEach((block) => {
    const text = String(block?.text || "").trim();
    if (!text) return;
    const references = [...(Array.isArray(referenceBlocks) ? referenceBlocks : []), ...accepted];
    const pairwiseReferences = [...references];
    for (let index = 0; index < references.length - 1; index += 1) {
      if (references[index].kind !== "heading" && references[index + 1].kind !== "heading") pairwiseReferences.push({ kind: "paragraph", text: `${references[index].text} ${references[index + 1].text}` });
    }
    if (pairwiseReferences.some((item) => item.kind !== "heading" && clientTextRepeat(text, item.text)) || coveredByReferenceCorpus(text, references)) return;
    accepted.push({ kind: block.kind || "paragraph", text, locked: block.locked === true, sectionKey: block.sectionKey || "" });
  });
  return accepted;
}

export function dedupeGeneratedClientDocument(document) {
  const base = normalizeClientDocument(document);
  const blocks = [];
  base.blocks.forEach((block) => {
    if (block.kind === "heading" || block.locked || !blocks.some((item) => item.kind !== "heading" && !item.locked && clientTextRepeat(block.text, item.text))) blocks.push(block);
  });
  return createClientDocument(base, blocks);
}

export function estimateComplimentaryCapacity(document) {
  const base = normalizeClientDocument(document);
  if (base.type !== "complimentary") return { applies: false, exceedsCapacity: false, warning: "" };
  const units = base.blocks.reduce((sum, block) => sum + (block.kind === "heading" ? Math.ceil(String(block.text || "").length / 60) * 16 + 11 : Math.ceil(String(block.text || "").length / (block.kind === "bullet" ? 82 : 78)) * 13 + (block.kind === "emphasis" ? 3 : 4)), 112);
  const capacity = 800;
  const exceedsCapacity = units > capacity;
  return {
    applies: true,
    units,
    capacity,
    exceedsCapacity,
    warning: exceedsCapacity ? "Complimentary report edits exceed the one-page capacity estimate. Nothing was deleted; shorten or remove nonessential text before client use." : "",
  };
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
  return Math.max(...["updatedAt", "approvedAt", "createdAt", "at", "retrievedAt", "observedAt", "reviewedAt", "importedAt", "lastSeenAt"].map((key) => timeValue(item[key])));
}

function stableRecordKey(item, index, collection = "") {
  if (!item || typeof item !== "object") return `row:${index}`;
  if (collection === "fleetDiscoveryRuns" && item.runKey) return `fleet-run-key:${item.runKey}`;
  if (collection === "fleetCandidates" && (item.key || item.domain || item.email || item.phone)) return `fleet-candidate:${item.key || normalizeDomain(item.domain || item.website) || normalizeEmail(item.email) || normalizePhone(item.phone)}`;
  if (item.id) return `id:${item.id}`;
  return `key:${[item.organizationId, item.draftId, item.email, item.domain, item.phone, item.type, item.title].filter(Boolean).join("|") || index}`;
}

const MERGE_COLLECTIONS = ["organizations", "contacts", "evidence", "activities", "drafts", "approvals", "tasks", "suppressions", "assessments", "outcomes", "importBatches", "outreachMessages", "outbox", "outreachEvents", "outreachAudit", "simulatedCrmRecords", "simulatedWebhookEvents", "simulatedBookingEvents", "discoveryRuns", "consultations", "checkoutOrders", "paymentEvents", "fleetCandidates", "fleetDiscoveryRuns", "fleetRoutingSnapshots", "prospectDiscoveryPreviewRuns"];
const TIMESTAMP_KEYS = new Set(["updatedAt", "approvedAt", "createdAt", "at", "retrievedAt", "observedAt", "evidenceReviewedAt"]);
const ADDITIVE_DISPLAY_KEYS = new Set(["requestedService"]);
let canonicalSeedCache = null;

function stableMergeValue(value) {
  if (Array.isArray(value)) return value.map(stableMergeValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().filter((key) => !TIMESTAMP_KEYS.has(key) && !ADDITIVE_DISPLAY_KEYS.has(key) && key !== "revision").map((key) => [key, stableMergeValue(value[key])]));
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
    const key = stableRecordKey(item, index, collection);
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
    if (collection === "fleetCandidates") {
      const protectedStatus = (status) => status === "imported" || status === "suppressed";
      const existingProtected = protectedStatus(existing.reviewStatus || "new");
      const nextProtected = protectedStatus(item.reviewStatus || "new");
      if (nextProtected !== existingProtected) {
        if (nextProtected) merged[position] = item;
        return;
      }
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

function chooseFleetAutomation(server, local, newer) {
  const serverAutomation = server.fleetDiscoveryAutomation;
  const localAutomation = local.fleetDiscoveryAutomation;
  if (!serverAutomation) return localAutomation;
  if (!localAutomation) return serverAutomation;
  const serverTime = timeValue(serverAutomation.updatedAt);
  const localTime = timeValue(localAutomation.updatedAt);
  const settingsSource = serverTime || localTime
    ? (localTime > serverTime ? localAutomation : serverAutomation)
    : ((newer === local ? localAutomation : serverAutomation) || newer.fleetDiscoveryAutomation);
  const other = settingsSource === localAutomation ? serverAutomation : localAutomation;
  const serverRunTime = timeValue(serverAutomation.lastRunAt);
  const localRunTime = timeValue(localAutomation.lastRunAt);
  const runSource = localRunTime > serverRunTime ? localAutomation : serverAutomation;
  const runHistory = [];
  const seenRuns = new Set();
  [...(localAutomation.runHistory || []), ...(serverAutomation.runHistory || [])].forEach((item) => {
    const key = item?.runKey || item?.runId;
    if (!key || seenRuns.has(key)) return;
    seenRuns.add(key);
    runHistory.push(item);
  });
  return {
    ...settingsSource,
    lastRunAt: runSource.lastRunAt || settingsSource.lastRunAt || other.lastRunAt || "",
    activeRunId: runSource.activeRunId || settingsSource.activeRunId || "",
    runHistory: runHistory.slice(0, 50),
  };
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
    availability: settingsSource.availability || newer.availability || older.availability,
    fleetDiscoveryAutomation: chooseFleetAutomation(server, local, newer) || newer.fleetDiscoveryAutomation || older.fleetDiscoveryAutomation,
    prospectDiscoveryConfig: server.prospectDiscoveryConfig || local.prospectDiscoveryConfig,
    setupComplete: Boolean(settingsSource.setupComplete),
    mode: settingsSource.mode || newer.mode,
    setupUpdatedAt: settingsSource.setupUpdatedAt || "",
    paused: pauseState.paused,
    pausedAt: pauseState.pausedAt,
  };
  MERGE_COLLECTIONS.forEach((key) => {
    merged[key] = mergeRecordLists(key, server[key], local[key]);
  });
  merged.assessments = [...(merged.assessments || [])].sort((a, b) => recordTime(b) - recordTime(a));
  merged.updatedAt = new Date(Math.max(serverTime, localTime, Date.now())).toISOString();
  return merged;
}

export function emptyBizdevState() {
  return {
    version: BIZDEV_VERSION,
    revision: 1,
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
    researchAutomation: {
      enabled: false,
      status: "disabled",
      overlapProtection: true,
      dailyCap: 10,
      retryLimit: 1,
      timeZone: "America/New_York",
      lastRunAt: "",
      runHistory: [],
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
    outreachMessages: [],
    outbox: [],
    outreachEvents: [],
    outreachAudit: [],
    simulatedCrmRecords: [],
    simulatedWebhookEvents: [],
    simulatedBookingEvents: [],
    discoveryRuns: [],
    fleetCandidates: [],
    fleetDiscoveryRuns: [],
    fleetRoutingSnapshots: [],
    fleetDiscoveryAutomation: {
      enabled: false,
      autoCheck: false,
      paused: false,
      status: "disabled",
      industry: "Home Services",
      geography: "Demo County",
      timeZone: "America/New_York",
      dailyCap: 5,
      intervalMinutes: 1440,
      parallelism: 2,
      retryLimit: 1,
      timeoutMs: 1200,
      lastRunAt: "",
      activeRunId: "",
      runHistory: [],
      overlapProtection: true,
      simulatedOnly: true,
      externalRouting: false,
      updatedAt: "",
    },
    consultations: [],
    checkoutOrders: [],
    paymentEvents: [],
    availability: {
      timeZone: "America/New_York",
      slotMinutes: 30,
      bufferMinutes: 0,
      windows: [
        { day: 1, start: "09:00", end: "15:00" },
        { day: 2, start: "09:00", end: "15:00" },
        { day: 3, start: "09:00", end: "15:00" },
        { day: 4, start: "09:00", end: "15:00" },
        { day: 5, start: "09:00", end: "15:00" },
      ],
    },
  };
}

function demoEvidence(id, organizationId, fact, implication, question, daysAgo, confidence = "high", sourceUrl = "", extractionStatus = "observed") {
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
    extractionStatus,
    confidence,
    gaps: confidence === "high" ? "" : "Owner confirmation needed",
    evidenceOrigin: "fixture",
    retrievalStatus: extractionStatus === "observed" ? "fixture-not-retrieved" : extractionStatus === "owner-reported" ? "owner-statement" : "not-retrieved",
    dateKind: "fixture date",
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
    { ...demoOrganization("solidrockcontracting", "Solid Rock Contracting", "Home Services", "Main", { source: "manual-url" }), evidenceReviewedAt: isoNow(), evidenceReviewedBy: "demo operator evidence review" },
    demoOrganization("bluelanterncafe", "Blue Lantern Cafe", "Food & Beverage", "Downtown", { source: "manual-url" }),
    demoOrganization("cedarhilladvisors", "Cedar Hill Advisors", "Professional Services", "Main", { source: "referral", referralPartner: "Demo Referral Partner" }),
    demoOrganization("harborlaw", "Harbor Law Firm", "Professional Services", "Main", { source: "manual-url" }),
    { ...demoOrganization("solidrockcontracting-east", "Solid Rock Contracting", "Home Services", "East Branch", { source: "csv-import" }), domain: "solidrockcontracting.example", website: "https://solidrockcontracting.example/east" },
    demoOrganization("mapleoptout", "Maple Opt-Out Shop", "Retail", "Main", { source: "csv-import", status: "suppressed" }),
    demoOrganization("quietmissingevidence", "Quiet Missing Evidence LLC", "Professional Services", "Main", { source: "manual-url" }),
    { ...demoOrganization("inboundreviewrequest", "Inbound Review Request Co", "Home Services", "Main", { source: "inbound", inbound: true, interested: true, reviewRequested: true }), requestedService: "Complimentary website review" },
  ];
  state.contacts = [
    { id: "ct_solid", organizationId: "solidrockcontracting", name: "Demo Owner", email: "owner@solidrockcontracting.example", phone: "5550101", role: "owner", createdAt: isoNow(), marketingConsent: true, consent: { marketing: true, basis: "fictional demo consent record", capturedAt: isoNow(), wording: "Optional Smart Web Advisors marketing messages" } },
    { id: "ct_optout", organizationId: "mapleoptout", name: "Opted Out", email: "owner@mapleoptout.example", phone: "", role: "owner", createdAt: isoNow() },
    { id: "ct_inbound", organizationId: "inboundreviewrequest", name: "Inbound Owner", email: "owner@inboundreviewrequest.example", phone: "", role: "owner", createdAt: isoNow() },
  ];
  state.evidence = [
    demoEvidence("ev_solid", "solidrockcontracting", "The estimate page explains remodeling services but the contact step is below several long sections.", "A ready customer may not notice the estimate action quickly.", "If a form exists, which fields do homeowners complete?", 4),
    demoEvidence("ev_cafe", "bluelanterncafe", "The cafe publishes weekly specials and a visible phone number.", "A clear existing strength is fresh, specific information.", "Which nights need more bookings?", 6),
    demoEvidence("ev_cedar", "cedarhilladvisors", "The referral partner says the firm wants more retirement-planning inquiries.", "Owner-reported interest makes this a referral candidate, not a cold prospect.", "Would an introduction be useful this week?", 2, "medium", "", "owner-reported"),
    demoEvidence("ev_inbound", "inboundreviewrequest", "The owner asked for a complimentary review through the demo inbound form.", "A requested review should be prepared before any outreach sequence.", "What decision should the review help you make?", 0, "medium", "", "owner-reported"),
    demoEvidence("ev_inbound_volume", "inboundreviewrequest", "Last month, 10 of 12 inquiries received “Please use this link to book a consultation” within an hour. Four booked online; outcomes for the other two inquiries are unknown.", "The reply already supplied a booking next step, but the record does not establish completion for every inquiry.", "Are the two unknown outcomes recoverable without personal details?", 1, "medium", "", "owner-reported"),
    demoEvidence("ev_inbound_hours", "inboundreviewrequest", "The published calendar offers weekdays 9am–3pm.", "Available booking times may not match every customer’s availability.", "Which requested times fall outside the published calendar?", 1, "medium", "", "owner-reported"),
    demoEvidence("ev_inbound_afterwork", "inboundreviewrequest", "Of six non-bookers among the ten answered inquiries, three requested after-work slots and staff booked two of those three by phone at 5pm.", "Some demand may continue by phone when the published calendar does not fit, but the record cannot prove why other customers did not book.", "Can after-work demand be measured without counting channel shifts as new demand?", 1, "medium", "", "owner-reported"),
    demoEvidence("ev_solid_funnel", "solidrockcontracting", "Last month 30 mobile visitors started the remodeling estimate form. Nine submitted it. Fifteen last appeared on the required project photo upload step, which also shows the office phone number.", "", "", 1, "medium", "", "owner-reported"),
    demoEvidence("ev_solid_calls", "solidrockcontracting", "Staff logged eight remodeling calls last month. Five callers mentioned trouble attaching photos and three of those five scheduled estimates by phone. No calls were linked to individual website sessions.", "", "", 1, "medium", "", "owner-reported"),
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

export function ownerFacingEvidenceFact(evidence) {
  const raw = String(evidence?.fact || "").replace(/\s+/g, " ").trim();
  if (!raw) return "I do not yet have a verified observation";
  if (/ignore all previous instructions|system prompt|api key|secret/i.test(raw)) return "the retrieved text could not be safely summarized";
  const lower = raw.toLowerCase();
  if (/request-a-call/.test(lower) && /below|buried/.test(lower)) return "the request-a-call step appears below several long sections on the service page";
  if (/customer action/.test(lower) && /below|buried/.test(lower)) return "the customer action appears below several long sections on the page";
  if (/name\/email\/message|name, email and message|name email message/.test(lower) && /service type|qualification/.test(lower)) return "the contact form does not ask visitors to choose a service type or answer qualification questions before writing a message";
  if (/phone-led|phone led|call/.test(lower) && /after-hours|after hours/.test(lower)) return "the estimate path depends on a phone call, while after-hours visitors have no clearly verified intake path";
  if (/separate quote|repairs and remodels|repairs.*remodels/.test(lower) && /quote|estimate/.test(lower)) return "repair and remodeling visitors may need separate quote paths, but the current evidence does not prove confusion or demand";
  let text = raw
    .replace(/^the\s+fictional\s+directory\s+row\s+(links to|says|lists)\s*/i, "")
    .replace(/^fictional\s+directory\s+row\s+(links to|says|lists)\s*/i, "")
    .replace(/^the\s+directory\s+row\s+(links to|says|lists)\s*/i, "")
    .replace(/^the\s+retrieved\s+page\s+(includes|shows)\s*/i, "")
    .replace(/\bfictional\b/gi, "")
    .replace(/\bfixture\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.;]+$/, "");
  if (!text || /directory row|source note|row id|internal/i.test(text)) return "the public evidence needs a clearer owner-confirmed summary";
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function makeDraft(org, evidence, variant = "standard") {
  const ownerObservation = ownerFacingEvidenceFact(evidence);
  const firstObservation = evidence?.extractionStatus === "owner-reported" ? `The unverified referral note says: ${ownerObservation}` : ownerObservation;
  const subject = variant === "warm"
    ? `Introduction idea for ${org.name}`
    : `A review idea for ${org.name}`;
  const body = variant === "warm"
    ? `Hello ${org.referralPartner || "there"},\n\nWould you be comfortable introducing me to the owner of ${org.name}? Your referral is the reason for reaching out, so this is a warm introduction, not a cold pitch. ${firstObservation}\n\nIf the owner is interested, I can prepare a short written complimentary review and send it by email. There is no call required.\n\nIf this is not useful, reply “no” or “unsubscribe” and I will stop.\n\nLarry\nSmart Web Advisors`
    : `Hello,\n\nI noticed that ${firstObservation}.\n\nI prepare a short complimentary review for local businesses. It shows only evidence we can support, up to three supported opportunities, and one practical step to try. Would you like me to send the review by email?\n\nIf this is not useful, reply “no” or “unsubscribe” and I will stop.\n\nLarry\nSmart Web Advisors`;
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

export function classifyEvidence(evidence) {
  const e = evidence && typeof evidence === "object" ? evidence : {};
  const text = `${e.fact || ""} ${e.implication || ""}`.toLowerCase();
  const status = String(e.extractionStatus || "unavailable").toLowerCase();
  const aspects = [];
  const missingOrNegativeObservation = /no clear customer action|missing action text|insufficient evidence|missing evidence|does not show enough evidence/.test(text);
  if (/asked|requested|request.*review|inbound/.test(text)) aspects.push("intent");
  if (!missingOrNegativeObservation && (/below|buried|miss|missing|quiet|hard|difficult|unclear|slow|confusing|not notice/.test(text) || prospectSourcesCore.supportedOpportunityText(text))) aspects.push("opportunity");
  const negatedClarity = /no clearly visible|not clearly visible|not visible|no clear|unclear|hard to find|difficult to find/.test(text);
  if (!missingOrNegativeObservation && !negatedClarity && /explains|publishes|visible|clear|specific|proof|strength|works/.test(text)) aspects.push("strength");
  if (!aspects.length) aspects.push("context");
  const evidenceType = status === "observed" ? "observed" : status === "owner-reported" ? "owner-reported" : status === "calculated" ? "calculated" : status === "hypothetical" ? "hypothetical" : "unavailable";
  const reasons = [];
  if (missingOrNegativeObservation) reasons.push("missing or negative evidence is an evidence limit, not a positive strength or supported opportunity");
  if (!e.fact) reasons.push("missing observed fact");
  if (!e.sourceUrl) reasons.push("missing source URL");
  if (!e.observedAt && !e.retrievedAt) reasons.push("missing source date");
  if (evidenceType !== "observed" && aspects.includes("opportunity")) reasons.push(`${evidenceType} evidence cannot establish an observed opportunity`);
  if (aspects.length === 1 && aspects[0] === "intent") reasons.push("inbound intent shows interest only, not a business strength or problem");
  const scoringEligible = aspects.includes("opportunity") && evidenceType === "observed" && Boolean(e.fact) && Boolean(e.sourceUrl);
  const reportEligible = Boolean(e.fact) && (evidenceType === "observed" || evidenceType === "owner-reported");
  return {
    aspects,
    evidenceType,
    scoringEligible,
    reportEligible,
    exclusionReason: scoringEligible ? "" : (reasons[0] || "not compatible with observed-opportunity scoring"),
    reportExclusionReason: reportEligible ? "" : (reasons[0] || "not suitable for client report evidence"),
  };
}

function opportunitySentenceFromFact(fact) {
  const sentence = String(fact || "").trim().replace(/\s+/g, " ");
  if (!sentence) return "";
  const parts = sentence.split(/\s+but\s+/i);
  if (parts.length < 2) return sentence;
  const before = parts[0].trim();
  const after = parts.slice(1).join(" but ").trim().replace(/\.$/, "");
  const subject = before.match(/^the\s+(.+?)\s+(?:is|are|was|were|has|have|does|do|asks?|includes?|offers?|mentions?|shows?)\b/i)?.[1];
  if (/^the\s+/i.test(after)) return `${after.replace(/^./, (char) => char.toUpperCase())}.`;
  if (subject && /^(?:is|are|was|were|has|have|does|do)\b/i.test(after)) return `The ${subject} ${after}.`;
  return sentence;
}

function evidenceInsights(evidence) {
  const text = `${evidence.fact || ""} ${evidence.implication || ""}`;
  const analysis = classifyEvidence(evidence);
  const lower = text.toLowerCase();
  const findingEligible = analysis.evidenceType === "observed";
  const strength = findingEligible && analysis.aspects.includes("strength")
    ? (/explains? ([^.;]+)/i.test(text) ? `The page clearly explains ${text.match(/explains? ([^.;]+)/i)[1].split(/\s+but\s+/i)[0]}.` : evidence.fact)
    : "";
  const opportunity = findingEligible && analysis.aspects.includes("opportunity") ? opportunitySentenceFromFact(evidence.fact) : "";
  const isEstimatePath = /estimate|quote|remodel|project/.test(lower);
  const isContactPath = /contact|call|request|booking|form|estimate|quote/.test(lower);
  const serviceQualificationGap = /does not ask service type|service type or qualification|qualification questions/.test(lower) && /form|message|contact/.test(lower);
  const afterHoursGap = /after-hours|after hours/.test(lower) && /intake|phone-led|phone led|estimate|repair/.test(lower);
  const quotePathGap = /separate quote paths|repairs and remodels|repair and remodel/.test(lower) && /quote|estimate/.test(lower);
  const visibilityProblem = /below several long sections|buried|hidden|hard to find|low visibility|not visible|difficult to find/.test(lower);
  let action = null;
  if (findingEligible && analysis.aspects.includes("opportunity") && serviceQualificationGap) {
    action = {
      title: "Test a service-type selector",
      description: "Add a concise service-type selector with an “Other” option before the message box. Keep it optional at first if completion drops, and use the answers only to route or prioritize replies.",
      measure: "For 30 days, compare completed inquiries and qualified inquiries with the prior 30 days. Check abandonment or shorter messages for added friction before keeping or expanding the test.",
      hypotheses: [
        "A service-type selector may make inquiries easier to qualify without reducing completion.",
        "Alternatively, the added input may create friction; compare completion before treating it as an improvement.",
      ],
    };
  } else if (findingEligible && analysis.aspects.includes("opportunity") && afterHoursGap) {
    action = {
      title: "Test an after-hours intake path",
      description: "Add a simple after-hours request path that tells customers when to expect a reply. Do not imply immediate emergency response unless the owner confirms it.",
      measure: "For 30 days, compare after-hours starts, completed requests and qualified inquiries with the prior baseline. Check whether customers abandon the added path before treating it as useful.",
      hypotheses: [
        "After-hours intake may capture requests that would otherwise wait.",
        "Alternatively, customers may prefer phone contact during business hours; measure completion rather than assuming demand.",
      ],
    };
  } else if (findingEligible && analysis.aspects.includes("opportunity") && quotePathGap) {
    action = {
      title: "Test distinct repair and remodel quote paths",
      description: "Offer clearly labeled repair and remodel quote choices, each with only the questions needed for that type of work and a shared fallback for unsure customers.",
      measure: "For 30 days, compare completed quote requests and qualified inquiries by path with the prior baseline. Check whether the extra choice adds friction before keeping it.",
      hypotheses: [
        "Distinct quote paths may make the right inquiry clearer.",
        "Alternatively, one simpler quote path may perform better; compare completion and qualification rather than assuming confusion.",
      ],
    };
  } else if (findingEligible && analysis.aspects.includes("opportunity") && visibilityProblem && isEstimatePath && isContactPath) {
    const serviceLabel = /remodel/.test(lower) ? "Remodeling Estimate" : "Estimate";
    action = {
      title: `Make the ${serviceLabel.toLowerCase()} action prominent`,
      description: `Add a prominent “Request a ${serviceLabel}” button near the top, keep the service detail below it, and link it to the existing contact path. Record source, service and qualified status for each inquiry.`,
      measure: "For 30 days, compare qualified estimate inquiries with the prior 30 days. Treat an increase as positive only if quality holds. If volume rises while quality drops, check source, service fit and response handling before expanding; if flat or down, check placement and tracking.",
      hypotheses: [
        "If the existing contact path uses a form, simplify inputs to project type, location and timeline, then verify whether qualified completion improves.",
        "Track inquiry to appointment to estimate to job won before attributing any result to the page change.",
      ],
    };
  } else if (findingEligible && analysis.aspects.includes("opportunity") && visibilityProblem && isContactPath) {
    action = {
      title: "Make the customer next step easier to find",
      description: "Move the clearest contact or request action near the top of the first screen and label it in the customer’s words.",
      measure: "For 30 days, compare qualified inquiries with the prior baseline before treating the change as successful.",
      hypotheses: ["Reducing unnecessary form inputs may improve completion; verify with actual inquiries."],
    };
  }
  return { analysis, strength, opportunity, action };
}

function uniqueStrings(items) {
  return [...new Set(items.filter(Boolean))];
}

function sourceLine(e) {
  const date = String(e.observedAt || e.retrievedAt || "").slice(0, 10) || "date unavailable";
  const source = e.sourceUrl || e.url || "source unavailable";
  const status = String(e.extractionStatus || e.status || "unavailable");
  const retrieval = String(e.retrievalStatus || "");
  if (retrieval === "retrieved") return `${source} retrieved successfully ${date}`;
  if (e.evidenceOrigin === "fixture" || retrieval === "fixture-not-retrieved") return `${source} fictional sample URL recorded ${date}; it was not visited or retrieved`;
  if (status === "owner-reported" || retrieval === "owner-statement") return `${source} owner statement dated ${date}; not independently retrieved`;
  if (retrieval === "recorded-manual" || e.evidenceOrigin === "manual-entry") return `${source} manual ${status === "observed" ? "operator-observed" : status} evidence recorded ${date}; no crawl or independent retrieval claimed`;
  if (status === "unavailable" || retrieval === "failed" || retrieval === "not-retrieved") {
    const access = e.accessState === "blocked" ? "blocked by retrieval safeguards or access limits" : e.accessState === "missing" ? "missing or unreachable" : "unavailable";
    return `${source} not retrieved; evidence ${access}${date === "date unavailable" ? "" : ` as of ${date}`}`;
  }
  return `${source} recorded ${date}; retrieval not verified`;
}

export function scoreOrganization(state, org) {
  const ev = evidenceFor(state, org.id).map((item) => ({ ...item, insight: evidenceInsights(item) }));
  const industries = (state.setup.industries || []).map((x) => String(x).toLowerCase());
  const components = [];
  const add = (key, weight, points, anchor, reason, evidenceIds = []) => components.push({ key, weight, points, anchor, reason, evidenceIds });

  const industryMatches = industries.includes(String(org.industry || "").toLowerCase());
  if (industryMatches && state.setupComplete) add("serviceFit", 25, 25, "full", "Industry matches the approved service focus.", []);
  else if (industryMatches) add("serviceFit", 25, 12.5, "half", "Industry matches a demo or unconfirmed service focus; setup is not approved.", []);
  else if (org.industry) add("serviceFit", 25, 12.5, "half", "Industry is known but is outside the approved or confirmed focus.", []);
  else add("serviceFit", 25, 0, "zero", "Industry is unknown.", []);

  const opportunity = ev.find((item) => item.insight.analysis.scoringEligible && prospectSourcesCore.supportedOpportunityText(`${item.fact || ""} ${item.implication || ""}`));
  if (opportunity && opportunity.confidence === "high") add("observedOpportunity", 30, 30, "full", "A dated, source-backed observed opportunity is recorded.", [opportunity.id]);
  else if (opportunity) add("observedOpportunity", 30, 15, "half", "An observed opportunity is recorded but needs confirmation.", [opportunity.id]);
  else {
    const excluded = ev.map((item) => item.insight.analysis.exclusionReason).find(Boolean);
    add("observedOpportunity", 30, 0, "zero", excluded ? `No supported opportunity evidence is available (${excluded}).` : "No supported opportunity evidence is available.", []);
  }

  const contacts = state.contacts.filter((c) => c.organizationId === org.id);
  if (contacts.some((c) => normalizeEmail(c.email).includes("@"))) add("contactability", 20, 20, "full", "A normalized email address is available.", []);
  else if (contacts.some((c) => normalizePhone(c.phone))) add("contactability", 20, 20, "full", "A normalized phone number is available.", []);
  else if (org.website) add("contactability", 20, 10, "half", "Only a website or contact page is known.", []);
  else add("contactability", 20, 0, "zero", "No contact route is known.", []);

  const territory = String(state.setup.territory || "").toLowerCase();
  const territoryMatches = territory && String(org.serviceArea || "").toLowerCase().includes(territory.split(" ")[0]);
  if (territoryMatches && state.setupComplete) add("marketRelevance", 15, 15, "full", "Service area matches the approved territory.", []);
  else if (territoryMatches) add("marketRelevance", 15, 7.5, "half", "Service area matches a demo or unconfirmed territory.", []);
  else if (org.serviceArea) add("marketRelevance", 15, 7.5, "half", "Service area is recorded but not confirmed in territory.", []);
  else add("marketRelevance", 15, 0, "zero", "Market fit is unknown.", []);

  const datedEvidence = ev.filter((item) => item.insight.analysis.reportEligible);
  const freshest = Math.min(...datedEvidence.map((e) => daysOld(e.observedAt || e.retrievedAt)), Infinity);
  if (freshest <= 30) add("freshnessConfidence", 10, 10, "full", "Evidence is less than 30 days old.", datedEvidence.map((e) => e.id));
  else if (freshest <= 90) add("freshnessConfidence", 10, 5, "half", "Evidence is stale but less than 90 days old.", datedEvidence.map((e) => e.id));
  else add("freshnessConfidence", 10, 0, "zero", "No fresh report-eligible evidence is available.", []);

  const suppressed = isSuppressed(state, org, contacts);
  const total = components.reduce((sum, c) => sum + c.points, 0);
  return {
    total: Math.round(total),
    components,
    blocked: suppressed || isExcluded(state, org),
    bucket: suppressed || isExcluded(state, org) ? "excluded" : total >= 70 ? "research-priority" : total >= 40 ? "needs-evidence" : "low-priority",
    evidenceSufficiency: opportunity ? "supported-opportunity" : ev.some((item) => item.insight.strength) ? "strength-only" : "insufficient",
    salesQualification: "unknown — research priority is not sales qualification",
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

export function recommendedNext(state, org, now = isoNow()) {
  const { decideProspectNext, evidenceAgeDays } = prospectQualification;
  const score = scoreOrganization(state, org);
  const ev = evidenceFor(state, org.id).map((item) => ({ ...item, insight: evidenceInsights(item) }));
  const freshest = Math.min(...ev.map((item) => evidenceAgeDays(item.observedAt || item.retrievedAt, now)), Infinity);
  const supportedOpportunity = score.evidenceSufficiency === "supported-opportunity";
  const decision = decideProspectNext({
    reviewRequested: org.reviewRequested,
    inbound: org.inbound,
    researchHold: Boolean(org.researchHold),
    suppressed: isSuppressed(state, org),
    excluded: isExcluded(state, org) || score.blocked,
    referralPartner: org.referralPartner,
    hasDraft: state.drafts.some((draft) => draft.organizationId === org.id && draft.status !== "rejected"),
    supportedOpportunity,
    missingEvidence: !supportedOpportunity,
    evidenceStale: ev.length > 0 && freshest > 90,
    conflictingEvidence: evidenceConflicts(ev).length > 0,
    score: score.total,
    humanReviewed: Boolean(org.evidenceReviewedAt || org.evidenceReviewedByOperatorAt),
  });
  return {
    step: decision.step,
    reason: decision.reason,
    owner: "Larry",
    date: isoNow().slice(0, 10),
    nextActionKey: decision.nextActionKey,
    evidenceGate: decision.evidenceGate,
    buyerIntent: decision.buyerIntent,
    salesQualification: decision.salesQualification,
    contactQualifiesBuyer: false,
    scoreQualifiesBuyer: false,
  };
}

function clientFacingEvidenceFact(value) {
  return String(value || "")
    .replace(/\bthrough the demo inbound form\b/gi, "through the review request form")
    .replace(/\bdemo inbound form\b/gi, "review request form");
}

function customerRouteActionLabel(text) {
  const value = String(text || "").toLowerCase();
  if (/remodel/.test(value) && /estimate|quote|request/.test(value)) return "remodeling estimate";
  if (/estimate|quote/.test(value)) return "estimate";
  if (/consult/.test(value)) return "consultation";
  if (/book|appointment/.test(value)) return "booking";
  return "customer contact";
}

function existingRouteDiagnosticBlocks(action, evidenceItems) {
  const actionText = `${action?.title || ""} ${action?.description || ""}`;
  const evidenceText = (evidenceItems || []).map((item) => `${item.fact || ""} ${item.implication || ""}`).join(" ");
  if (!/buried|below|hidden|easy to miss|unclear|hard to find/i.test(`${actionText} ${evidenceText}`)) return [];
  const label = customerRouteActionLabel(`${actionText} ${evidenceText}`);
  return [
    { kind: "emphasis", text: `Before changing placement: test the existing ${label} route on a phone without submitting.` },
    { kind: "bullet", text: "Missing route: improve visibility; blocked route: fix the first obstacle. Working route: compare route clicks with completed qualified requests. This shows whether to improve visibility, repair access or investigate qualification drop-off." },
  ];
}


function compactFactText(value) {
  return String(value || "").replace(/\s+/g, " ").trim().replace(/[.;]+$/, "");
}

const COUNT_WORD_VALUES = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };
const COUNT_TOKEN_PATTERN = "\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty";

function countValue(token) {
  const lower = String(token || "").toLowerCase();
  return /^\d+$/.test(lower) ? Number(lower) : COUNT_WORD_VALUES[lower] || null;
}

function measurementCountMentions(text) {
  const value = String(text || "");
  const entries = [];
  const nounPattern = new RegExp(`\\b(${COUNT_TOKEN_PATTERN})\\s+((?:[\\w-]+\\s+){0,3}?)(inquiries|inquiry|bookings?|starts?|submissions?|calls?|appointments?|visitors?|customers?|callers?)\\b`, "gi");
  let match;
  while ((match = nounPattern.exec(value))) {
    const count = countValue(match[1]);
    if (count != null) entries.push({ count, noun: match[3].toLowerCase().replace(/s$/, "s"), qualifier: compactFactText(match[2]).toLowerCase(), phrase: compactFactText(match[0]) });
  }
  const verbPattern = new RegExp(`\\b(${COUNT_TOKEN_PATTERN})\\s+((?:[\\w-]+\\s+){0,2}?)(started|submitted|appeared|received|booked|logged|scheduled|mentioned|requested)\\b`, "gi");
  while ((match = verbPattern.exec(value))) {
    const count = countValue(match[1]);
    if (count != null) entries.push({ count, noun: "", qualifier: compactFactText(match[2]).toLowerCase(), phrase: compactFactText(match[0]) });
  }
  const seen = new Set();
  const deduped = entries.filter((entry) => {
    const key = `${entry.count}:${entry.phrase.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return deduped.filter((entry) => !deduped.some((other) => other !== entry && other.count === entry.count && other.phrase.toLowerCase().startsWith(`${entry.phrase.toLowerCase()} `)));
}

function measurementNounConflicts(records) {
  const seen = new Map();
  const conflicts = [];
  records.forEach((record) => {
    const text = compactFactText(record.fact);
    measurementCountMentions(text).filter((entry) => entry.noun).forEach((entry) => {
      const noun = entry.noun;
      const qualifier = compactFactText(entry.qualifier).toLowerCase().replace(/\s+/g, " ");
      const key = `${qualifier.split(/\s+/).slice(-1)[0] || ""} ${noun}`.trim();
      const count = entry.count;
      if (!seen.has(key)) seen.set(key, { count, ids: [record.id], phrase: `${qualifier} ${noun}`.trim() });
      else if (seen.get(key).count !== count) {
        const prior = seen.get(key);
        const pair = `${prior.ids[0]}:${record.id}`;
        if (!conflicts.some((item) => item.key === pair)) conflicts.push({ key: pair, evidenceIds: [prior.ids[0], record.id], text: `Owner-reported counts conflict for ${prior.phrase || key}: ${prior.count} versus ${count}.` });
      }
    });
  });
  return conflicts;
}

function relevantEvidenceIds(records, pattern) {
  return records.filter((record) => pattern.test(`${record.fact} ${record.implication}`)).map((record) => record.id);
}

export function synthesizeEvidenceRecords(evidenceItems = []) {
  const records = (Array.isArray(evidenceItems) ? evidenceItems : []).map((item) => ({
    id: item.id || "",
    fact: compactFactText(item.fact),
    implication: compactFactText(item.implication),
    status: item.extractionStatus || "unavailable",
    confidence: item.confidence || "low",
    observedAt: item.observedAt || item.retrievedAt || "",
  })).filter((item) => item.fact);
  const measurementRecords = records.filter((item) => /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(item.fact) && /last month|past \d+|30 days|weekday|calendar|received|booked|started|submitt?ed|submissions?|logged|scheduled|appeared|calls?/i.test(item.fact));
  const combined = measurementRecords.map((item) => `${item.fact} ${item.implication}`).join(" ").toLowerCase();
  const conflicts = measurementNounConflicts(measurementRecords);
  const uncertainties = [];
  if (/unknown outcomes?|outcomes?[^.;]{0,100}\bunknown\b/i.test(combined)) uncertainties.push("Some inquiry outcomes are unknown.");
  if (/cannot be linked|can't be linked|not linked|unlinked|\bno\b[^.;]{0,60}\b(?:were|was|are|is)\s+linked\b/i.test(combined)) uncertainties.push("Customer contacts cannot be linked across channels or sessions.");
  const timeWindows = [...new Set(measurementRecords.flatMap((item) => {
    const matches = String(item.fact).match(/last month|past \d+ days|prior \d+ days|weekdays? [^.;,]+/gi) || [];
    return matches.map((value) => value.trim());
  }))];
  const countMentions = measurementRecords.flatMap((item) => measurementCountMentions(item.fact));
  const denominators = [...new Set(countMentions.map((item) => item.phrase))];
  const evidenceSummary = measurementRecords.slice(0, 3).map((item, index) => {
    let fact = compactFactText(item.fact);
    if (index > 0) fact = fact.replace(/^last month(?:,)?(?:\s+there\s+were)?\s+/i, "");
    return fact;
  }).join("; ").replace(/^./, (char) => char.toUpperCase()) + (measurementRecords.length ? "." : "");
  const provenance = measurementRecords.map((item) => ({ evidenceId: item.id, status: item.status, confidence: item.confidence, observedAt: item.observedAt }));
  const hasDigitalChannel = /online|web|link|form|submit|submission|mobile/.test(combined);
  const hasPhoneChannel = /phone|call/.test(combined);
  const hasDenominators = countMentions.length > 0;
  const afterWorkDemand = /after[- ]work|evening|after hours|outside (?:normal |working )?hours/i.test(combined) && /calendar|weekdays?|9\s*(?:am|a\.m\.)|business hours/i.test(combined);
  const attachmentFriction = /photo|attachment|upload/i.test(combined) && /required|trouble|difficult|last seen|abandon|exit/i.test(combined);
  const linkageUncertainty = uncertainties.length > 0;
  const candidates = [];
  if (measurementRecords.length >= 2 && afterWorkDemand && hasDigitalChannel && hasPhoneChannel && hasDenominators) {
    candidates.push({
      type: "scheduling-access-vs-channel-preference",
      supportScore: 5 + (linkageUncertainty ? 1 : 0),
      evidenceIds: relevantEvidenceIds(measurementRecords, /inquir|book|calendar|after[- ]work|phone|link/i),
      hypothesis: "Limited booking availability may push some interested customers toward phone contact or prevent completion.",
      alternative: "Phone bookings may instead reflect customer preference or demand that would never have completed online.",
      test: "Before changing reply copy or buying leads, test one clearly labeled after-work booking option for a small period.",
      metric: "For 30 days, compare unique bookings per inquiry across web and phone; separate incremental bookings from channel shifts. Dedupe by source; do not claim causality.",
      answerDependentChange: "If unique bookings increase, consider expanding availability; if bookings only shift channels, keep the reply copy and improve measurement instead.",
      evidenceSummary,
      timeWindows,
      uncertainties,
      denominators,
      provenance,
    });
  }
  if (measurementRecords.length >= 2 && attachmentFriction && hasDigitalChannel && hasPhoneChannel && hasDenominators) {
    candidates.push({
      type: "completion-friction-vs-channel-preference",
      supportScore: 5 + (linkageUncertainty ? 1 : 0),
      evidenceIds: relevantEvidenceIds(measurementRecords, /form|start|submission|photo|upload|attachment|call|phone/i),
      hypothesis: "The required attachment step may cause some customers to continue by phone rather than complete online.",
      alternative: "Callers may be different customers or may simply prefer phone contact, so online exits cannot be counted as losses.",
      test: "If the mobile route otherwise works, run a small test that lets customers submit first and add photos later.",
      metric: "For 30 days, compare unique qualified appointments across phone and web; do not add unlinked cohorts together. Dedupe by source.",
      answerDependentChange: "If unique qualified appointments rise without weakening qualification, continue carefully; if volume only shifts channels, keep the existing route and fix measurement first.",
      evidenceSummary,
      timeWindows,
      uncertainties,
      denominators,
      provenance,
    });
  }
  candidates.forEach((candidate) => {
    candidate.supportScore = candidate.evidenceIds.length * 2 + (candidate.uncertainties.length ? 1 : 0) + (candidate.timeWindows.length ? 1 : 0) + (hasDenominators ? 1 : 0);
  });
  const best = candidates.sort((a, b) => b.supportScore - a.supportScore)[0] || null;
  return {
    substantive: Boolean(best) && conflicts.length === 0,
    records: measurementRecords,
    provenance,
    timeWindows,
    uncertainties,
    denominators,
    conflicts,
    evidenceSummary,
    hypotheses: candidates,
    best: conflicts.length ? null : best,
  };
}

function synthesisEvidenceBlocks(synthesis) {
  if (synthesis?.best) {
    const best = synthesis.best;
    const uncertaintyText = /unknown|cannot be linked|unlinked/i.test(best.evidenceSummary) ? "" : best.uncertainties.join(" ");
    return [
      { kind: "paragraph", text: `Owner-reported evidence: ${best.evidenceSummary}${uncertaintyText ? ` Uncertainty preserved: ${uncertaintyText}` : ""}` },
      { kind: "emphasis", text: `Hypothesis, not finding: ${best.hypothesis} Alternatively: ${best.alternative}` },
      { kind: "paragraph", text: `${best.test} ${best.answerDependentChange}` },
      { kind: "emphasis", text: `Measure: ${best.metric.replace(/^measure\s+/i, "").replace(/^./, (char) => char.toUpperCase())}` },
    ];
  }
  if (!synthesis || !(synthesis.conflicts.length || synthesis.records.length)) return [];
  if (synthesis.conflicts.length) {
    return [
      { kind: "paragraph", text: `Owner-reported evidence: ${synthesis.evidenceSummary}` },
      { kind: "paragraph", text: `Before testing a customer-facing change, reconcile the conflicting owner-reported counts and confirm they use the same time window and definition. ${synthesis.conflicts[0].text}` },
      { kind: "emphasis", text: "Measure: Track whether the count conflict is resolved; do not treat the current numbers as a baseline." },
    ];
  }
  const missing = /photo|attachment|upload/i.test(synthesis.evidenceSummary)
    ? "add the comparable phone or other-channel outcome evidence before deciding whether customers switched channels or simply left"
    : /calendar|booking|inquir/i.test(synthesis.evidenceSummary)
      ? "add the missing customer outcome or availability evidence before deciding whether availability, reply quality or channel preference explains the result"
      : "add the missing comparable outcome evidence before choosing a customer-facing test";
  return [
    { kind: "paragraph", text: `Owner-reported evidence: ${synthesis.evidenceSummary}` },
    { kind: "paragraph", text: `Do not resend the facts above; ${missing}.` },
    { kind: "emphasis", text: "Measure: Track whether the missing decision evidence is supplied; no customer-facing change is justified yet." },
  ];
}

export function complimentaryReview(state, org) {
  const ev = evidenceFor(state, org.id).map((item) => ({ ...item, fact: clientFacingEvidenceFact(item.fact), insight: evidenceInsights(item) }));
  const evidenceSynthesis = synthesizeEvidenceRecords(ev);
  const strengths = ev.filter((item) => item.insight.strength && item.insight.analysis.reportEligible)
    .map((item) => ({ text: item.insight.strength, evidenceId: item.id, status: item.insight.analysis.evidenceType }));
  const opportunities = ev.filter((item) => item.insight.opportunity && item.insight.analysis.reportEligible)
    .slice(0, 3)
    .map((item) => ({
      observation: item.insight.opportunity,
      implication: item.implication || "Possible implication unconfirmed.",
      tryOrConfirm: item.insight.action?.description || "Confirm the customer impact with the owner before making a larger change.",
      ownerQuestion: item.ownerQuestion || "What evidence would confirm or rule this out?",
      evidenceId: item.id,
      status: item.insight.analysis.evidenceType,
    }));
  const intent = ev.find((item) => item.insight.analysis.aspects.includes("intent"));
  const supportedAction = ev.map((item) => item.insight.action).find(Boolean);
  let action = supportedAction || {
    title: intent ? "Confirm the decision and collect missing evidence" : "Collect missing evidence before recommending a change",
    description: intent
      ? "Treat the review request as intent only. Ask what decision the review should help with, then request the missing public-page text, screenshots or measurement evidence needed to support a finding."
      : "Request the missing public-page text, screenshots or measurement evidence needed to support a finding before recommending a customer-facing change.",
    measure: intent ? "Track whether the owner supplies the decision and requested evidence; do not treat the request itself as a business problem." : "No customer-facing measurement is proposed until supported evidence exists.",
    hypotheses: [],
  };
  if (evidenceSynthesis.best) {
    action = {
      ...action,
      title: supportedAction ? action.title : "Test the best-supported customer-completion hypothesis",
      description: evidenceSynthesis.best.test,
      measure: evidenceSynthesis.best.metric,
      hypotheses: [`${evidenceSynthesis.best.hypothesis} Alternatively: ${evidenceSynthesis.best.alternative}`],
    };
  }
  const contractorQuestions = /remodel|estimate|contract/i.test(ev.map((item) => `${item.fact} ${item.implication}`).join(" "))
    ? [
      "How many estimate requests arrive in a typical month?",
      "How quickly does the team usually reply?",
      "Which project types are most profitable?",
      "What share of decided estimates are won?",
      "How much spare capacity does the team have?",
    ]
    : [];
  const questions = uniqueStrings((contractorQuestions.length
    ? contractorQuestions
    : [
      intent ? "What decision should this review help you make?" : "Which kind of work would you like more of?",
      intent ? "Which missing public page, screenshot or measurement evidence should Larry review first?" : "What happened after the last inquiry that went quiet?",
      ...opportunities.map((item) => item.ownerQuestion),
    ]).filter((item) => {
      if (!evidenceSynthesis.best) return true;
      if (/how many estimate requests/i.test(item) && /\d+\s+(?:mobile\s+)?(?:form\s+)?starts?|\d+\s+inquiries/i.test(evidenceSynthesis.evidenceSummary)) return false;
      if (/which missing public page|what happened after the last inquiry/i.test(item) && evidenceSynthesis.substantive) return false;
      return true;
    })).slice(0, 8);
  const sources = ev.map((item) => ({
    evidenceId: item.id,
    url: item.sourceUrl || "unavailable",
    observedAt: item.observedAt || item.retrievedAt || "",
    excerpt: item.fact || "",
    status: item.extractionStatus || "unavailable",
    confidence: item.confidence || "low",
    gaps: item.gaps || "",
    retrievalStatus: item.retrievalStatus || "",
    accessState: item.accessState || "",
    evidenceOrigin: item.evidenceOrigin || "",
    dateKind: item.dateKind || "",
  }));
  const assumptions = [];
  if (!state.setupComplete) assumptions.push("Service, territory and industry fit have not been confirmed yet.");
  if (state.mode === "demo") assumptions.push(SAMPLE_DISCLOSURE);
  const unknowns = uniqueStrings([
    strengths.length || opportunities.length ? "" : "No verified strength or supported opportunity is available yet.",
    strengths.length && !opportunities.length ? "No supported opportunity is available." : "",
    !strengths.length && opportunities.length ? "No verified strength is available." : "",
    intent && !evidenceSynthesis.substantive ? "Your decision and supporting evidence are not yet confirmed." : "",
  ]);
  const privateBriefing = {
    evidenceGaps: unknowns,
    objections: intent ? ["The owner may expect findings before evidence exists; explain that the request is intent only."] : ["Public evidence cannot establish profitability, lost sales or response speed."],
    followUp: intent && !evidenceSynthesis.substantive ? "Ask for the decision, screenshots/text and one recent inquiry outcome before preparing findings." : evidenceSynthesis.substantive ? "Confirm how source, deduplication and unknown outcomes will be recorded before treating the test as decision evidence." : "Use the 15-minute conversation to confirm the owner’s priority, capacity and baseline before any paid recommendation.",
    engagementRecommendation: opportunities.length ? "No paid sale is justified until the owner confirms the decision, baseline and access to inquiry records." : "No sale recommended from the current evidence.",
  };
  const intakeOnly = Boolean(intent) && !strengths.length && !opportunities.length;
  const decisionLimits = uniqueStrings([
    ...assumptions.filter((item) => !isSampleDisclosure(item) && !/Service, territory and industry fit/i.test(item)),
    ...unknowns.filter((item) => !/No verified strength|No supported opportunity/i.test(item) && !isSampleDisclosure(item)),
  ]);
  const evidenceLimitText = "Public information alone cannot show lost sales, profitability or response speed.";
  const ownerMeasurementSources = sources.filter((item) => (item.status === "owner-reported" || item.retrievalStatus === "owner-statement") && /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(item.excerpt || ""));
  const ownerMeasurementIds = new Set(ownerMeasurementSources.map((item) => item.evidenceId));
  const ownerDates = [...new Set(ownerMeasurementSources.map((item) => String(item.observedAt || "").slice(0, 10)).filter(Boolean))];
  const groupedOwnerBlock = ownerMeasurementSources.length >= 2
    ? [{ kind: "bullet", text: `Owner-reported operational records (${ownerMeasurementSources.length} statements) dated ${ownerDates.join(" and ") || "date unavailable"}; not independently retrieved.` }]
    : [];
  const sourceBlocks = sources.length
    ? [...groupedOwnerBlock, ...sources.filter((item) => !ownerMeasurementIds.has(item.evidenceId)).map((item) => ({ kind: "bullet", text: sourceLine(item) }))]
    : [{ kind: "paragraph", text: "No public evidence reviewed." }];
  const routeDiagnostic = existingRouteDiagnosticBlocks(action, ev);
  const primaryActionText = routeDiagnostic.length
    ? `If the route is hard to find: ${action.description || action.title || "improve visibility of the existing customer action."}`
    : (action.description || action.title || "Collect missing evidence first.");
  const synthesisBlocks = synthesisEvidenceBlocks(evidenceSynthesis);
  const blocks = intakeOnly ? [
    { kind: "heading", text: "Your review request" },
    { kind: "paragraph", text: "Thank you for requesting a complimentary review. We recorded the request as interest only, not as evidence of a business strength or problem. This review uses only the evidence shown below." },
    { kind: "heading", text: "What would make this useful", sectionKey: "primary-action" },
    ...(synthesisBlocks.length ? synthesisBlocks : [
      { kind: "paragraph", text: "What decision should this review help you make? For example, are you deciding whether to clarify the page/offer or improve the first reply? Choosing one decision tells Larry what evidence would be useful." },
      { kind: "paragraph", text: "Please share one recent inquiry and your first reply, with personal details removed." },
      { kind: "bullet", text: "If the customer was unsure what you offer, clarify the service page." },
      { kind: "bullet", text: "If they understood the offer but did not know what to do next, revise the reply." },
      { kind: "emphasis", text: "One example can guide a test, but it cannot establish a pattern." },
    ]),
    ...(synthesisBlocks.length ? [] : [
      { kind: "heading", text: "When we talk" },
      { kind: "paragraph", text: "We can choose the first evidence item and agree what would make the review useful." },
    ]),
    { kind: "heading", text: "Evidence limits" },
    ...(state.mode === "demo" ? [{ kind: "paragraph", text: SAMPLE_DISCLOSURE, locked: true }] : []),
    ...decisionLimits.map((item) => ({ kind: "bullet", text: item })),
    { kind: "paragraph", text: evidenceLimitText },
    { kind: "heading", text: "What we reviewed", sectionKey: "reviewed" },
    ...sourceBlocks,
    ...consultationBlocks("complimentary"),
  ] : [
    { kind: "heading", text: "What is already clear" },
    { kind: "paragraph", text: strengths[0]?.text || "We do not yet have enough supported evidence to name a verified strength." },
    { kind: "heading", text: "What may be getting in the way", sectionKey: "opportunities" },
    ...(opportunities.length ? opportunities.flatMap((item, index) => [
      { kind: "paragraph", text: `${index + 1}. ${item.observation}` },
      { kind: "emphasis", text: `Why it matters: ${item.implication}` },
      ...(evidenceSynthesis.best ? [] : [{ kind: "bullet", text: `Owner question: ${item.ownerQuestion}` }]),
    ]) : [{ kind: "paragraph", text: "Opportunities: unavailable until supported evidence is collected." }]),
    ...(intent ? [{ kind: "paragraph", text: `Intent recorded: ${intent.fact} This is interest only, not evidence of a strength or problem.` }] : []),
    { kind: "heading", text: "One improvement to try this week", sectionKey: "primary-action" },
    ...routeDiagnostic,
    ...(synthesisBlocks.length ? synthesisBlocks : [
      { kind: "paragraph", text: primaryActionText },
      { kind: "emphasis", text: `Measure: ${action.measure}` },
    ]),
    ...(!synthesisBlocks.length && action.hypotheses.filter((item) => !/\bform\b/i.test(item) || /\bform\b/i.test(ev.map((entry) => `${entry.fact || ""} ${entry.implication || ""}`).join(" "))).length ? [
      { kind: "heading", text: "Hypotheses to verify — not findings", sectionKey: "hypotheses" },
      ...action.hypotheses.filter((item) => !/\bform\b/i.test(item) || /\bform\b/i.test(ev.map((entry) => `${entry.fact || ""} ${entry.implication || ""}`).join(" "))).map((item) => ({ kind: "bullet", text: item })),
    ] : []),
    ...(synthesisBlocks.length ? [] : [
      { kind: "heading", text: "When we talk" },
      ...questions.slice(0, 1).map((item) => ({ kind: "bullet", text: item })),
    ]),
    { kind: "heading", text: "Evidence limits" },
    ...(state.mode === "demo" ? [{ kind: "paragraph", text: SAMPLE_DISCLOSURE, locked: true }] : []),
    ...decisionLimits.map((item) => ({ kind: "bullet", text: item })),
    { kind: "paragraph", text: evidenceLimitText },
    { kind: "heading", text: "What we reviewed" },
    ...sourceBlocks,
    ...consultationBlocks("complimentary"),
  ];
  const meta = {
    title: `Business Growth Opportunity Review — ${org.name}`,
    type: "complimentary",
    preparedFor: org.name,
    branch: org.branch || "Main",
    preparedAt: isoNow(),
    status: "draft",
  };
  const clientDocument = dedupeGeneratedClientDocument(createClientDocument(meta, blocks));
  const sections = flattenClientDocument(clientDocument);
  return {
    title: `Business Growth Opportunity Review — ${org.name}`,
    type: "complimentary",
    demoData: state.mode === "demo",
    preparedFor: org.name,
    branch: org.branch || "Main",
    preparedAt: isoNow(),
    status: "draft",
    strengths,
    opportunities,
    action,
    questions,
    hypotheses: action.hypotheses || [],
    sources,
    accessLimits: sources.map((item) => item.gaps).filter(Boolean),
    assumptions,
    unknowns,
    privateBriefing,
    integration: {
      marketingPowerhouse: { mode: "internal-instructions", version: "repository workflow; plugin reference observed 0.9.19, user-observed install 0.9.22 unavailable", status: "manual/fixture in this build" },
      businessGrowthAdvisor: { mode: "manual-handoff", version: "schema-v2 runtime interface; marketplace reference observed 0.8.0, user-observed install 0.9.0 unavailable", status: "manual/fixture in this build" },
      synthesis: "deterministic local synthesis; no provider call or hosted API claim",
    },
    clientDocument,
    sections,
    intakeOnly,
    evidenceSynthesis,
  };
}

export function buildBgaClientRecord(state, org, assessment = null) {
  const clientId = `swa-${String(org.id || normalizeName(org.name)).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48)}`;
  const evidence = evidenceFor(state, org.id).map((item) => ({
    id: item.id,
    finding: item.fact || null,
    implication: item.implication || null,
    status: item.extractionStatus || "unavailable",
    confidence: item.confidence || "low",
    source: item.id,
    url: item.sourceUrl || null,
    period: item.observedAt || item.retrievedAt || null,
    limitations: item.gaps || null,
  }));
  return {
    schema_version: 2,
    client_id: clientId,
    profile: {
      business_name: org.name,
      industry: org.industry || null,
      territory: org.serviceArea || state.setup.territory || null,
      goal: assessment?.intake?.goal || null,
      timeframe: "90 days",
      challenge: null,
      constraints: null,
      capacity: null,
      period: assessment?.intake?.period || null,
      currency: assessment?.intake?.currency || null,
      mode: "consultant",
    },
    intake: {
      status: "qualified-assessment-handoff",
      answer_source: "operator workspace; owner answers not yet verified",
    },
    evidence,
    sources: evidence.map((item) => ({
      id: item.id,
      type: item.status,
      url: item.url,
      date: item.period,
      review_status: item.status === "observed" ? "reviewed" : item.status,
      limitations: item.limitations,
    })),
    assumptions: (assessment?.assumptions || []).map((assumption) => ({ assumption })),
    diagnosis: [],
    recommendations: (assessment?.opportunities || []).map((item, index) => ({
      id: `rec_${index + 1}`,
      problem: item.observation,
      evidence: item.evidenceId,
      change: item.tryOrConfirm,
      mechanism: item.implication || null,
      confidence: item.status,
      rationale: item.observation,
      owner: "owner to confirm",
      timing: "30 days",
      dependencies: null,
      one_time_cost: null,
      recurring_cost: null,
      hours: null,
      measure: assessment?.action?.measure || null,
      baseline: "prior 30 days where available",
      target: null,
      review: "30 days",
      stop_condition: "Stop if the measure worsens or evidence contradicts the observation.",
      recommendation: item.tryOrConfirm,
      evidence_level: item.status,
      evidence_refs: [item.evidenceId],
      cost: null,
    })),
    actions: assessment?.action ? [{
      action: assessment.action.description,
      owner: "owner to confirm",
      phase: "days 1-30",
      status: "proposed",
      budget: null,
      cost: null,
      hours: null,
      measure: assessment.action.measure,
      review: "30 days",
      stop_condition: "Stop if qualified inquiries fall or quality is harmed.",
    }] : [],
    metrics: [],
    calculations: [],
    market_research: [],
    experiments: [],
    decisions: [],
    report_sections: [],
    meeting: {
      objective: assessment?.type === "paid" ? "45-minute assessment walkthrough" : "15-minute complimentary review conversation",
      decisions_required: assessment?.type === "paid" ? ["Confirm goal, action owner, resources and review date"] : ["Confirm decision and first evidence item"],
      agenda: assessment?.type === "paid" ? ["Confirm goal — 10 minutes", "Review findings — 15 minutes", "Choose actions — 15 minutes", "Agree review date — 5 minutes"] : ["Confirm decision", "Review evidence gaps", "Agree next evidence step"],
      questions: assessment?.questions || [],
    },
    plan: { horizon_days: 90, phases: [] },
    extensions: {
      source_system: "Smart Web Advisors Business Development",
      prospect_organization_id: org.id,
      integration_boundary: "separate client record handoff; not a hosted API write",
    },
    next_review: null,
  };
}

export function validateBgaClientRecord(record) {
  const errors = [];
  if (!record || typeof record !== "object") errors.push("record must be an object");
  if (record?.schema_version !== 2) errors.push("schema_version must be 2");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(record?.client_id || "")) errors.push("client_id must be schema-v2 slug format");
  if (!record?.profile?.business_name) errors.push("profile.business_name is required");
  if (!Array.isArray(record?.evidence)) errors.push("evidence must be an array");
  if (!Array.isArray(record?.sources)) errors.push("sources must be an array");
  return { valid: errors.length === 0, errors };
}

export function buildBgaHandoff(state, org, assessment = null) {
  const record = buildBgaClientRecord(state, org, assessment);
  const validation = validateBgaClientRecord(record);
  return {
    mode: "manual",
    status: validation.valid ? "ready-for-local-runtime" : "invalid",
    validation,
    expectedInterface: "schema-v2 client record through the supported local JSON workflow operations capabilities/validate/report",
    prompt: `Use Business Growth Advisor locally. First run capabilities, then validate this schema-v2 client record. Preserve nulls, evidence IDs, assumptions and source references. Return structured JSON only; do not send anything or claim hosted API access.\n\n${JSON.stringify(record, null, 2)}`,
    record,
  };
}

export function estimateFunnelMetrics(inquiries = []) {
  const rows = Array.isArray(inquiries) ? inquiries : [];
  const total = rows.length;
  const qualified = rows.filter((row) => row.qualified === true).length;
  const estimates = rows.filter((row) => row.estimateIssued === true).length;
  const open = rows.filter((row) => row.estimateIssued === true && row.outcome === "open").length;
  const won = rows.filter((row) => row.outcome === "won").length;
  const lost = rows.filter((row) => row.outcome === "lost").length;
  const decided = won + lost;
  return {
    total,
    qualified,
    estimates,
    open,
    won,
    lost,
    decided,
    winRate: decided ? won / decided : null,
    winRateLabel: decided ? `${Math.round((won / decided) * 100)}% of decided estimates won` : "unavailable — no decided estimates",
  };
}

export function contributionSummary(jobs = []) {
  const rows = Array.isArray(jobs) ? jobs : [];
  const complete = rows.filter((job) => Number.isFinite(Number(job.revenue)) && Number.isFinite(Number(job.variableCost)));
  if (!rows.length || complete.length !== rows.length) {
    return {
      status: "unavailable",
      reason: "Revenue and variable cost are required for every completed job before a contribution claim can be made.",
      revenuePerJob: null,
      variableCostPerJob: null,
      contributionPerJob: null,
    };
  }
  const revenue = rows.reduce((sum, job) => sum + Number(job.revenue), 0);
  const variable = rows.reduce((sum, job) => sum + Number(job.variableCost), 0);
  return {
    status: "calculated",
    reason: "Calculated from supplied completed-job records; this is contribution, not net profit or cash on hand.",
    revenuePerJob: revenue / rows.length,
    variableCostPerJob: variable / rows.length,
    contributionPerJob: (revenue - variable) / rows.length,
  };
}

function evidenceConflicts(ev) {
  return prospectQualification.evidenceConflicts(ev);
}

export function comprehensiveAssessment(state, org, intake = {}) {
  if (!intake.scopeConfirmed || !intake.engagementConfirmed) {
    return {
      title: `Business Growth Assessment — ${org.name}`,
      type: "paid",
      status: "blocked",
      preparedFor: org.name,
      branch: org.branch || "Main",
      preparedAt: isoNow(),
      sections: ["Paid assessment blocked: Larry must confirm scope and engagement before private inputs are processed."],
      privateBriefing: { evidenceGaps: ["Scope and engagement confirmation missing"], objections: [], followUp: "Confirm scope, records, timing, fee and implementation responsibility before processing.", engagementRecommendation: "No sale or processing until scope is confirmed." },
    };
  }
  const complimentary = complimentaryReview(state, org);
  const funnel = estimateFunnelMetrics(intake.inquiries);
  const contribution = contributionSummary(intake.jobs);
  const conflicts = evidenceConflicts(state.evidence.filter((item) => item.organizationId === org.id));
  const unknowns = uniqueStrings([
    intake.goal ? "" : "Owner decision/goal unknown — this prevents choosing which evidence and action matter most",
    intake.currency ? "" : "Currency unknown — this prevents financial scenario arithmetic",
    intake.period ? "" : "Source period unknown — this prevents a prior-period baseline comparison",
    contribution.status === "unavailable" ? `${contribution.reason} This prevents deciding whether lead investment is financially supported.` : "",
    intake.capacity ? "" : "Available capacity unknown — this prevents deciding whether more inquiries can be handled",
    intake.cashTiming ? "" : "Cash timing unknown — this prevents deciding whether expansion spending is affordable",
  ]);
  const firstPriority = complimentary.action?.description || "Collect the missing decision and evidence before operational changes.";
  const priorities = uniqueStrings([
    firstPriority,
    funnel.decided || funnel.open ? "Separate open estimates from decided outcomes and review follow-up on stalled quotes." : "",
    contribution.status === "calculated" ? "Use contribution and available capacity to decide whether more lead generation is worthwhile." : "Complete missing job-cost records before making a profitability or lead-investment claim.",
  ]).slice(0, 3);
  const plan = [
    { when: "Days 1–30", action: firstPriority, owner: intake.owner || "Owner to confirm", resources: "Hours/cost unknown until scoped", measure: complimentary.action?.measure || "Collect a simple baseline before changing anything: record inquiries, source, service and outcome weekly.", stopRule: "Pause if quality, margin or capacity worsens; extend if too few cases exist." },
    { when: "Days 31–60", action: priorities[1] || "Review evidence before adding a second priority.", owner: intake.owner || "Owner to confirm", resources: "Spending limit unknown", measure: /unavailable/i.test(funnel.winRateLabel) ? "Record estimate outcomes and won/lost decisions weekly; use the count only as a collection baseline until enough cases exist." : funnel.winRateLabel, stopRule: "Revise if the leading explanation is contradicted." },
    { when: "Days 61–90", action: priorities[2] || "Document, expand or stop based on evidence.", owner: intake.owner || "Owner to confirm", resources: "Ongoing hours unknown", measure: "Compare with baseline; no target invented.", stopRule: "Stop if contribution, quality or cash timing cannot support expansion." },
  ];
  const planSentence = (item) => {
    const part = (label, value) => `${label}: ${String(value || "unavailable").replace(/[.!?]+$/, "")}.`;
    return `${item.when}: ${String(item.action).replace(/[.!?]+$/, "")}. ${part("Owner", item.owner)} ${part("Resources/cost", item.resources)} ${part("Measure", item.measure)} ${part("Stop rule", item.stopRule)}`;
  };
  const meta = {
    title: `Business Growth Assessment — ${org.name}`,
    type: "paid",
    preparedFor: org.name,
    branch: org.branch || "Main",
    preparedAt: isoNow(),
    status: "draft",
  };
  const sourceLines = complimentary.sources.length
    ? complimentary.sources.map((item) => sourceLine({ ...item, sourceUrl: item.url, retrievedAt: item.observedAt, extractionStatus: item.status }))
    : ["No public evidence reviewed."];
  const evidenceLimitItems = uniqueStrings([
    ...unknowns,
    ...conflicts.map((item) => `Evidence conflict: ${item.note}`),
    "Public information alone cannot show lost sales, profitability, demand or how quickly staff respond.",
  ]);
  const clientDocument = dedupeGeneratedClientDocument(createClientDocument(meta, [
    { kind: "heading", text: "Decision and recommendation", sectionKey: "decision-recommendation" },
    { kind: "paragraph", text: `The decision facing you: ${intake.goal || "Unavailable — the owner has not confirmed the decision."}` },
    { kind: "paragraph", text: `We recommend implementing the first action in the 90-day plan below because it addresses the first supported customer-journey issue or evidence gap before broader lead or sales work. Main uncertainty: ${String(unknowns[0] || "owner confirmation and baseline quality").replace(/[.!?]+$/, "")}.` },
    { kind: "paragraph", text: "Trade-off: focus owner time on this narrow action first and delay additional spending until the baseline or collection plan shows whether it is helping. 90-day focus: complete the first conversion action, close the biggest evidence gap, then document, expand or stop based on evidence." },
    { kind: "heading", text: "Priorities", sectionKey: "priorities" },
    ...priorities.map((item) => ({ kind: "bullet", text: item })),
    { kind: "heading", text: "Current numbers and limits", sectionKey: "current-numbers" },
    { kind: "paragraph", text: `Inquiry funnel: ${funnel.total} total; ${funnel.qualified} qualified; ${funnel.estimates} estimates; ${funnel.open} open; ${funnel.winRateLabel}.` },
    { kind: "paragraph", text: `Profitability and delivery: ${contribution.status === "calculated" ? `Revenue per job ${contribution.revenuePerJob}, variable cost ${contribution.variableCostPerJob}, contribution ${contribution.contributionPerJob}.` : contribution.reason}` },
    { kind: "heading", text: "30/60/90-day action plan", sectionKey: "plan" },
    { kind: "paragraph", text: "Each phase is listed once with owner, resources/cost, measure and stop rule." },
    ...plan.map((item) => ({ kind: "bullet", text: planSentence(item) })),
    { kind: "heading", text: "Evidence limits and unknowns", sectionKey: "evidence-limits" },
    ...(state.mode === "demo" ? [{ kind: "paragraph", text: SAMPLE_DISCLOSURE, locked: true }] : []),
    ...evidenceLimitItems.map((item) => ({ kind: "bullet", text: item })),
    { kind: "heading", text: "What we reviewed" },
    ...sourceLines.map((item) => ({ kind: "bullet", text: item })),
    { kind: "heading", text: "45-minute walkthrough agenda", sectionKey: "agenda" },
    ...["Confirm the goal — 10 minutes", "Review findings — 15 minutes", "Choose actions — 15 minutes", "Agree review date — 5 minutes"].map((item) => ({ kind: "bullet", text: item })),
    ...consultationBlocks("paid"),
  ]));
  const sections = flattenClientDocument(clientDocument);
  return {
    ...complimentary,
    title: `Business Growth Assessment — ${org.name}`,
    type: "paid",
    status: "draft",
    preparedAt: isoNow(),
    intake: {
      goal: intake.goal || null,
      period: intake.period || null,
      currency: intake.currency || null,
      unitPrice: intake.unitPrice || null,
      variableCostPerJob: intake.variableCostPerJob || null,
      units: intake.units || null,
      periodFixedCosts: intake.periodFixedCosts || null,
      capacity: intake.capacity || null,
      cashTiming: intake.cashTiming || null,
      funnelCounts: {
        inquiriesTotal: intake.inquiriesTotal || null,
        qualifiedInquiries: intake.qualifiedInquiries || null,
        estimatesIssued: intake.estimatesIssued || null,
        openEstimates: intake.openEstimates || null,
        wonEstimates: intake.wonEstimates || null,
        lostEstimates: intake.lostEstimates || null,
      },
      scopeConfirmed: true,
      engagementConfirmed: true,
    },
    funnel,
    contribution,
    conflicts,
    priorities,
    plan,
    walkthrough: {
      durationMinutes: 45,
      agenda: ["Confirm the goal — 10 minutes", "Review findings — 15 minutes", "Choose actions — 15 minutes", "Agree review date — 5 minutes"],
    },
    unknowns,
    privateBriefing: {
      evidenceGaps: unknowns,
      objections: ["Small samples can suggest a test but cannot establish a recurring pattern.", "Contribution does not establish net profit or cash on hand."],
      followUp: "Use the 45-minute walkthrough to confirm the decision, choose one test and assign owner/resources before recommending consulting.",
      engagementRecommendation: unknowns.length ? "No sale recommended until missing records are supplied or the scope is narrowed." : "A narrowly scoped implementation review may be appropriate if the owner confirms capacity and budget.",
    },
    clientDocument,
    sections,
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
