import {
  uid,
  isoNow,
  normalizeDomain,
  normalizeEmail,
  normalizePhone,
  isSuppressed,
  isExcluded,
  scoreOrganization,
  recommendedNext,
} from "./bizdevLogic";
import prospectQualification from "./prospectQualification.mjs";
import prospectSourcesCore from "./prospectSourcesCore.mjs";

function compact(value) {
  return String(value || "").trim();
}

function findOrgByIdentity(state, candidate) {
  const domain = normalizeDomain(candidate.domain || candidate.website);
  const email = normalizeEmail(candidate.email);
  const nameKey = String(candidate.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return state.organizations.find((org) => {
    if (domain && normalizeDomain(org.domain || org.website) === domain) return true;
    if (email && state.contacts.some((contact) => contact.organizationId === org.id && normalizeEmail(contact.email) === email)) return true;
    const orgKey = String(org.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return Boolean(nameKey && orgKey === nameKey && String(org.branch || "") === String(candidate.branch || ""));
  }) || null;
}

export function fictionalDiscoverySources() {
  const observedAt = isoNow();
  return [
    {
      id: "fixture-chamber-directory",
      label: "Fictional chamber directory adapter",
      simulated: true,
      description: "Offline .example directory rows; no live discovery or retrieval.",
      candidates: [
        {
          key: "riverbend-plumbing",
          name: "Riverbend Plumbing",
          industry: "Home Services",
          branch: "Main",
          serviceArea: "Demo County",
          website: "https://riverbendplumbing.example",
          domain: "riverbendplumbing.example",
          email: "owner@riverbendplumbing.example",
          phone: "5550142",
          sourceNote: "fixture row chamber-104",
          observedAt,
          fact: "The fictional directory row links to a service page where the request-a-call step is below several long sections.",
          implication: "A ready customer may not notice the next step quickly, but the fictional row still requires review before outreach.",
          ownerQuestion: "What decision should a short review help you make?",
        },
        {
          key: "northstar-books",
          name: "Northstar Books",
          industry: "Retail",
          branch: "Main",
          serviceArea: "Demo County",
          website: "https://northstarbooks.example",
          domain: "northstarbooks.example",
          email: "owner@northstarbooks.example",
          phone: "",
          sourceNote: "fixture row chamber-211",
          observedAt,
          fact: "The fictional directory row lists active events but does not show enough evidence for a supported opportunity.",
          implication: "Collect more evidence before treating this as qualified.",
          ownerQuestion: "Which customer action matters most this month?",
        },
      ],
    },
    {
      id: "fixture-referral-inbox",
      label: "Fictional referral inbox adapter",
      simulated: true,
      description: "Offline referral rows with named fictional partners; referrals are first-class, never cold outreach.",
      candidates: [
        {
          key: "harborlight-rehab",
          name: "Harborlight Rehab",
          industry: "Professional Services",
          branch: "Main",
          serviceArea: "Demo County",
          website: "https://harborlightrehab.example",
          domain: "harborlightrehab.example",
          email: "owner@harborlightrehab.example",
          phone: "5550198",
          referralPartner: "Demo Referral Partner",
          sourceNote: "fixture referral R-18",
          observedAt,
          fact: "The fictional referral partner says the owner wants more consultation requests but no public opportunity has been verified.",
          implication: "Prepare an introduction-first review rather than a cold pitch.",
          ownerQuestion: "Would an introduction be useful this week?",
        },
        {
          key: "solidrockcontracting",
          name: "Solid Rock Contracting",
          industry: "Home Services",
          branch: "East Branch",
          serviceArea: "Demo County",
          website: "https://solidrockcontracting.example/east",
          domain: "solidrockcontracting.example",
          email: "owner@solidrockcontracting.example",
          phone: "5550101",
          sourceNote: "fixture duplicate check D-2",
          observedAt,
          fact: "Duplicate fictional row used to verify deduplication.",
          implication: "This row should be reviewed as a duplicate rather than imported.",
          ownerQuestion: "",
        },
      ],
    },
    {
      id: "fixture-three-business-pilot",
      label: "Fictional three-business handyman pilot",
      simulated: true,
      description: "Three fictional .example rows modeling anonymized website-research patterns only; no real prospect data, consent, buyer intent or sales loss.",
      candidates: [
        {
          key: "keystone-detail-services",
          name: "Keystone Detail Services",
          industry: "Home Services",
          branch: "Main",
          serviceArea: "Demo County",
          website: "https://keystonedetailservices.example",
          domain: "keystonedetailservices.example",
          email: "owner@keystonedetailservices.example",
          phone: "5550181",
          sourceNote: "fictional pilot pattern P-1",
          observedAt,
          fact: "The contact page offers a name/email/message form for mixed repair services, but the form does not ask service type, timing or location before the message.",
          implication: "Hypothesis only: broader qualification questions may help the owner sort fit, but demand, confusion and business impact are unverified.",
          ownerQuestion: "Which details would help you decide whether a repair inquiry is a good fit before replying?",
        },
        {
          key: "steady-home-maintenance",
          name: "Steady Home Maintenance",
          industry: "Home Services",
          branch: "Main",
          serviceArea: "Demo County",
          website: "https://steadyhomemaintenance.example",
          domain: "steadyhomemaintenance.example",
          email: "owner@steadyhomemaintenance.example",
          phone: "5550182",
          sourceNote: "fictional pilot pattern P-2",
          observedAt,
          fact: "The services page lists many job types, but estimates are phone-led and there is no clearly visible after-hours intake path.",
          implication: "Hypothesis only: after-hours visitors may need a clearer way to describe job mix and urgency, but call behavior and lost opportunities are unverified.",
          ownerQuestion: "When a homeowner needs help after hours, what should they do next?",
        },
        {
          key: "small-fix-remodeling",
          name: "Small Fix Remodeling",
          industry: "Home Services",
          branch: "Main",
          serviceArea: "Demo County",
          website: "https://smallfixremodeling.example",
          domain: "smallfixremodeling.example",
          email: "owner@smallfixremodeling.example",
          phone: "5550183",
          sourceNote: "fictional pilot pattern P-3",
          observedAt,
          fact: "The site covers small repairs and larger remodels through one general quote form, and separate quote paths are not clearly visible.",
          implication: "Hypothesis only: separate quote paths may help visitors choose the right scope, but visitor confusion, demand and impact are unverified.",
          ownerQuestion: "Should small repairs and larger remodels start with the same quote path or different ones?",
        },
      ],
    },
  ];
}

export function previewDiscoveryCandidates(state, candidates) {
  return (Array.isArray(candidates) ? candidates : []).map((candidate) => {
    const existing = findOrgByIdentity(state, candidate);
    const suppressionCheck = {
      ...candidate,
      id: candidate.key || candidate.name,
      status: "new",
    };
    const contacts = [{ email: candidate.email, phone: candidate.phone }];
    const suppressed = isSuppressed(state, suppressionCheck, contacts) || Boolean(existing && isSuppressed(state, existing));
    const excluded = isExcluded(state, suppressionCheck) || Boolean(existing && isExcluded(state, existing));
    const errors = [];
    if (!compact(candidate.name)) errors.push("missing business name");
    if (!compact(candidate.domain || candidate.website) && !compact(candidate.email) && !compact(candidate.phone)) errors.push("needs website, email or phone");
    if (!compact(candidate.fact)) errors.push("missing evidence note");
    const industryFit = (state.setup.industries || []).map((item) => String(item).toLowerCase()).includes(String(candidate.industry || "").toLowerCase());
    const territoryFit = compact(state.setup.territory) && String(candidate.serviceArea || "").toLowerCase().includes(String(state.setup.territory).split(" ")[0].toLowerCase());
    const reasons = [];
    if (candidate.referralPartner) reasons.push(`referral from ${candidate.referralPartner}`);
    if (industryFit) reasons.push("industry matches the configured focus");
    if (territoryFit) reasons.push("service area matches the configured territory");
    if (candidate.email) reasons.push("email contact route is present");
    else if (candidate.phone) reasons.push("phone contact route is present");
    if (!candidate.referralPartner) reasons.push("still requires evidence review; source priority is not sales qualification");
    const supportedOpportunity = prospectSourcesCore.supportedOpportunityText(`${candidate.fact || ""} ${candidate.implication || ""}`);
    const evidenceStale = Number.isFinite(Date.parse(candidate.observedAt)) && prospectQualification.evidenceAgeDays(candidate.observedAt) > 90;
    const decision = prospectQualification.decideProspectNext({
      suppressed,
      excluded,
      researchHold: Boolean(candidate.researchHold),
      referralPartner: candidate.referralPartner,
      supportedOpportunity,
      missingEvidence: !supportedOpportunity,
      evidenceStale,
      score: supportedOpportunity ? 60 : (reasons.length ? 50 : 0),
    });
    return {
      ...candidate,
      duplicate: Boolean(existing),
      duplicateOf: existing?.id || "",
      suppressed,
      excluded,
      errors,
      importable: !existing && !suppressed && !excluded && !errors.length,
      rankingReasons: reasons,
      supportedOpportunity,
      nextStep: decision.step,
      nextActionKey: decision.nextActionKey,
      evidenceGate: decision.evidenceGate,
      buyerIntent: decision.buyerIntent,
      salesQualification: decision.salesQualification,
      contactQualifiesBuyer: false,
      scoreQualifiesBuyer: false,
    };
  });
}

export function runFictionalDiscovery(state, sourceIds = [], now = isoNow(), selectedKeys = null) {
  const selected = fictionalDiscoverySources().filter((source) => !sourceIds.length || sourceIds.includes(source.id));
  const rows = previewDiscoveryCandidates(state, selected.flatMap((source) => source.candidates.map((candidate) => ({ ...candidate, sourceAdapter: source.id, sourceAdapterLabel: source.label }))))
    .filter((row) => !Array.isArray(selectedKeys) || selectedKeys.includes(row.key));
  const accepted = rows.filter((row) => row.importable);
  accepted.forEach((row) => {
    const id = uid("org");
    state.organizations.unshift({
      id,
      name: row.name,
      alternateNames: [],
      industry: row.industry || "Unknown",
      branch: row.branch || "Main",
      serviceArea: row.serviceArea || state.setup.territory || "Unknown",
      website: row.website || (row.domain ? `https://${row.domain}` : ""),
      domain: normalizeDomain(row.domain || row.website),
      source: row.sourceAdapter,
      firstSource: row.sourceAdapter,
      sourceAdapterLabel: row.sourceAdapterLabel,
      sourceNote: row.sourceNote || "",
      referralPartner: row.referralPartner || "",
      status: row.referralPartner ? "referred" : "new",
      inbound: false,
      interested: false,
      reviewRequested: false,
      createdAt: now,
      updatedAt: now,
    });
    if (row.email || row.phone) {
      state.contacts.push({ id: uid("ct"), organizationId: id, name: "Primary contact", email: normalizeEmail(row.email), phone: normalizePhone(row.phone), role: "unknown", createdAt: now, source: row.sourceAdapter });
    }
    state.evidence.unshift({
      id: uid("ev"),
      organizationId: id,
      sourceUrl: row.website || `${row.sourceAdapter} fixture`,
      retrievedAt: now,
      observedAt: row.observedAt || now,
      fact: row.fact,
      implication: row.implication || "",
      ownerQuestion: row.ownerQuestion || "",
      extractionStatus: row.referralPartner ? "owner-reported" : "observed",
      confidence: row.referralPartner ? "medium" : "high",
      gaps: row.referralPartner ? "Referral evidence requires confirmation" : "Fictional adapter row; public retrieval not performed",
      evidenceOrigin: "fixture",
      retrievalStatus: "fixture-not-retrieved",
      evidenceProvenance: `${row.sourceAdapterLabel || row.sourceAdapter}; ${row.sourceNote || "fixture row"}`,
      dateKind: "fixture date",
    });
    state.activities.unshift({ id: uid("act"), organizationId: id, type: "fictional-discovery-import", note: `${row.name} imported from ${row.sourceAdapterLabel}; simulated source only`, at: now });
  });
  const run = {
    id: uid("discovery"),
    adapterIds: selected.map((source) => source.id),
    simulated: true,
    liveDiscovery: false,
    startedAt: now,
    finishedAt: now,
    candidatesSeen: rows.length,
    imported: accepted.length,
    skippedDuplicates: rows.filter((row) => row.duplicate).length,
    skippedSuppressed: rows.filter((row) => row.suppressed).length,
    skippedInvalid: rows.filter((row) => row.errors.length).length,
    candidateKeys: rows.map((row) => row.key),
    selectedCandidateKeys: Array.isArray(selectedKeys) ? selectedKeys : rows.map((row) => row.key),
  };
  state.discoveryRuns.unshift(run);
  state.activities.unshift({ id: uid("act"), organizationId: "", type: "fictional-discovery-run", note: `${accepted.length}/${rows.length} fictional candidates imported; duplicates and suppressed rows were skipped`, at: now });
  return { state, run, rows };
}

export function pipelineSnapshot(state) {
  const statusOf = (org) => {
    if (isSuppressed(state, org)) return "suppressed";
    if (org.status === "rejected") return "rejected";
    if (state.checkoutOrders?.some((order) => order.organizationId === org.id && order.status === "paid")) return "purchased";
    if (state.checkoutOrders?.some((order) => order.organizationId === org.id && order.status === "refunded")) return "refunded";
    if (state.consultations?.some((item) => item.organizationId === org.id && item.status === "completed")) return "consulted";
    if (state.consultations?.some((item) => item.organizationId === org.id && item.status === "scheduled")) return "consultation-scheduled";
    if (state.assessments?.some((item) => item.organizationId === org.id && item.type === "complimentary")) return "assessment-ready";
    if (org.reviewRequested || org.interested) return "interested";
    if (state.outreachMessages?.some((item) => item.organizationId === org.id)) return "in-outreach";
    return org.status === "referred" ? "referred" : "discovered";
  };
  const rows = state.organizations.map((org) => ({ organizationId: org.id, name: org.name, stage: statusOf(org), score: scoreOrganization(state, org) }));
  const counts = rows.reduce((acc, row) => ({ ...acc, [row.stage]: (acc[row.stage] || 0) + 1 }), {});
  return { rows, counts };
}

function minutes(time) {
  const [hour, minute] = String(time || "00:00").split(":").map(Number);
  return hour * 60 + minute;
}

function partsInZone(date, timeZone) {
  const parts = Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date).reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export function zonedTimeToUtc(date, time, timeZone) {
  const desired = `${date}T${time}:00`;
  let utc = Date.parse(`${desired}Z`);
  for (let index = 0; index < 3; index += 1) {
    const actual = partsInZone(new Date(utc), timeZone);
    const delta = Date.parse(`${actual}Z`) - Date.parse(`${desired}Z`);
    if (!delta) break;
    utc -= delta;
  }
  return new Date(utc).toISOString();
}

export function utcToZoneParts(iso, timeZone) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return { date: "", time: "" };
  const value = partsInZone(date, timeZone);
  return { date: value.slice(0, 10), time: value.slice(11, 16) };
}

export function availableConsultationSlots(state, date, durationMinutes = 30) {
  const availability = state.availability || {};
  const timeZone = availability.timeZone || state.setup.timeZone || "America/New_York";
  const duration = Math.max(15, Number(durationMinutes) || Number(availability.slotMinutes) || 30);
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const windows = (availability.windows || []).filter((window) => Number(window.day) === weekday);
  const slots = [];
  windows.forEach((window) => {
    for (let minute = minutes(window.start); minute + duration <= minutes(window.end); minute += duration + (Number(availability.bufferMinutes) || 0)) {
      const hh = String(Math.floor(minute / 60)).padStart(2, "0");
      const mm = String(minute % 60).padStart(2, "0");
      const start = zonedTimeToUtc(date, `${hh}:${mm}`, timeZone);
      const end = new Date(Date.parse(start) + duration * 60000).toISOString();
      if (!hasConsultationConflict(state, start, end)) slots.push({ start, end, localDate: date, localTime: `${hh}:${mm}`, timeZone });
    }
  });
  return slots;
}

export function hasConsultationConflict(state, start, end, ignoreId = "") {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  return (state.consultations || []).some((item) => item.id !== ignoreId && item.status === "scheduled" && Date.parse(item.start) < endMs && Date.parse(item.end) > startMs);
}

export function bookConsultation(state, input, now = isoNow()) {
  const org = state.organizations.find((item) => item.id === input.organizationId);
  if (!org) throw new Error("Choose a fictional business before booking a simulated consultation.");
  const duration = Math.max(15, Number(input.durationMinutes) || 30);
  const start = input.start;
  const end = input.end || new Date(Date.parse(start) + duration * 60000).toISOString();
  if (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) throw new Error("Consultation start/end is invalid.");
  if (hasConsultationConflict(state, start, end)) throw new Error("That simulated consultation conflicts with an existing scheduled consultation.");
  const item = {
    id: uid("consult"),
    organizationId: org.id,
    type: input.type || "assessment-walkthrough",
    status: "scheduled",
    start,
    end,
    timeZone: input.timeZone || state.availability?.timeZone || state.setup.timeZone || "America/New_York",
    source: input.source || "simulated-calendar",
    simulated: true,
    externalWrite: false,
    notes: compact(input.notes),
    outcome: "",
    createdAt: now,
    updatedAt: now,
  };
  state.consultations.unshift(item);
  state.tasks.unshift({ id: uid("task"), organizationId: org.id, kind: "consultation", title: `Prepare ${item.type}`, owner: "Larry", dueDate: String(start).slice(0, 10), status: "open", relatedId: item.id, createdAt: now });
  state.activities.unshift({ id: uid("act"), organizationId: org.id, type: "consultation-scheduled", note: "Consultation scheduled in the simulated calendar only", at: now });
  return item;
}

export function rescheduleConsultation(state, id, start, end, now = isoNow()) {
  const item = state.consultations.find((entry) => entry.id === id);
  if (!item) throw new Error("Consultation not found.");
  if (item.status !== "scheduled") throw new Error("Only scheduled consultations can be rescheduled.");
  if (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) throw new Error("New consultation start/end is invalid.");
  if (hasConsultationConflict(state, start, end, id)) throw new Error("The new time conflicts with another scheduled consultation.");
  item.start = start;
  item.end = end;
  item.updatedAt = now;
  item.rescheduledAt = now;
  state.activities.unshift({ id: uid("act"), organizationId: item.organizationId, type: "consultation-rescheduled", note: "Consultation moved inside the simulated calendar only", at: now });
  return item;
}

export function cancelConsultation(state, id, reason, now = isoNow()) {
  const item = state.consultations.find((entry) => entry.id === id);
  if (!item) throw new Error("Consultation not found.");
  if (item.status === "completed") throw new Error("Completed consultations cannot be cancelled.");
  item.status = "cancelled";
  item.cancellationReason = compact(reason) || "operator cancelled";
  item.updatedAt = now;
  state.tasks = state.tasks.map((task) => task.relatedId === id && task.status === "open" ? { ...task, status: "cancelled" } : task);
  state.activities.unshift({ id: uid("act"), organizationId: item.organizationId, type: "consultation-cancelled", note: item.cancellationReason, at: now });
  return item;
}

export function completeConsultation(state, id, outcome, notes, now = isoNow()) {
  const item = state.consultations.find((entry) => entry.id === id);
  if (!item) throw new Error("Consultation not found.");
  if (item.status !== "scheduled") throw new Error("Only scheduled consultations can be completed.");
  item.status = "completed";
  item.outcome = outcome || "open";
  item.notes = compact(notes);
  item.completedAt = now;
  item.updatedAt = now;
  state.tasks = state.tasks.map((task) => task.relatedId === id && task.status === "open" ? { ...task, status: "done" } : task);
  if (!state.outcomes.some((entry) => entry.organizationId === item.organizationId)) {
    state.outcomes.unshift({ id: uid("outcome"), organizationId: item.organizationId, result: ["won", "lost"].includes(item.outcome) ? item.outcome : "open", note: item.notes, updatedAt: now, createdAt: now });
  }
  state.activities.unshift({ id: uid("act"), organizationId: item.organizationId, type: "consultation-completed", note: `Outcome ${item.outcome}; notes saved locally`, at: now });
  return item;
}

function cents(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) : fallback;
}

export function createMockCheckoutOrder(state, input, now = isoNow()) {
  const org = state.organizations.find((item) => item.id === input.organizationId);
  if (!org) throw new Error("Choose a fictional business before creating a mock checkout order.");
  const assessment = state.assessments.find((item) => item.id === input.assessmentId && item.organizationId === org.id && item.type === "paid");
  if (!assessment) throw new Error("Create the paid assessment draft before mock checkout.");
  const duplicateOpen = state.checkoutOrders.find((order) => order.organizationId === org.id && order.assessmentId === assessment.id && !["failed", "cancelled", "refunded", "blocked"].includes(order.status));
  if (duplicateOpen) return duplicateOpen;
  const amountCents = cents(input.amount, 14900);
  const order = {
    id: uid("order"),
    organizationId: org.id,
    assessmentId: assessment.id,
    amountCents,
    currency: compact(input.currency).toUpperCase() || "USD",
    description: compact(input.description) || "Fictional comprehensive assessment",
    pricingEditable: true,
    livePayment: false,
    simulated: true,
    status: "created",
    checkoutStatus: "not-started",
    intakeSnapshot: {
      scopeConfirmed: input.scopeConfirmed === true,
      engagementConfirmed: input.engagementConfirmed === true,
      goal: compact(input.goal),
    },
    events: [],
    createdAt: now,
    updatedAt: now,
  };
  state.checkoutOrders.unshift(order);
  state.activities.unshift({ id: uid("act"), organizationId: org.id, type: "mock-checkout-created", note: `Mock checkout order created for ${order.currency} ${(amountCents / 100).toFixed(2)}; no real card or payment`, at: now });
  return order;
}

function fulfillmentTasksForOrder(state, order) {
  return (state.tasks || []).filter((task) => task.kind === "paid-delivery" && task.organizationId === order.organizationId && (
    task.orderId === order.id || (!task.orderId && task.relatedId === order.assessmentId)
  ));
}

function ensureFulfillmentHandoff(state, order, now) {
  const candidates = fulfillmentTasksForOrder(state, order);
  let primary = candidates.find((task) => task.id === order.fulfillmentTaskId);
  if (!primary || primary.status === "cancelled") primary = candidates.find((task) => task.status === "open");
  if (!primary || primary.status === "cancelled") {
    primary = {
      id: uid("task"),
      organizationId: order.organizationId,
      kind: "paid-delivery",
      title: "Deliver paid assessment walkthrough",
      owner: "Larry",
      dueDate: now.slice(0, 10),
      status: "open",
      relatedId: order.assessmentId,
      orderId: order.id,
      createdAt: now,
    };
    state.tasks.unshift(primary);
  }
  order.fulfillmentTaskId = primary.id;
  const duplicateOpenIds = new Set(candidates.filter((task) => task.status === "open" && task.id !== primary.id).map((task) => task.id));
  if (duplicateOpenIds.size) {
    state.tasks = state.tasks.map((task) => duplicateOpenIds.has(task.id) ? { ...task, status: "cancelled", cancelledAt: now, cancellationReason: "duplicate-fulfillment-handoff" } : task);
  }
  return primary;
}

function cancelFulfillmentHandoff(state, order, now) {
  const candidateIds = new Set(fulfillmentTasksForOrder(state, order).map((task) => task.id));
  if (!candidateIds.size) return;
  state.tasks = state.tasks.map((task) => candidateIds.has(task.id) && task.status === "open" ? {
    ...task,
    status: "cancelled",
    cancelledAt: now,
    cancellationReason: "mock-refund",
  } : task);
}

function assertMockCheckoutTransition(order, type) {
  if (type === "success") {
    if (["cancelled", "refunded"].includes(order.status)) throw new Error(`Cannot record success after ${order.status}; create a new mock checkout order for a repurchase.`);
    return;
  }
  if (type === "refund") {
    if (order.status !== "paid") throw new Error("Refund is valid only after a successful mock payment.");
    return;
  }
  if (!["created", "failed"].includes(order.status)) {
    if (order.status === "paid") throw new Error(`Cannot record ${type} after payment; use refund for a paid simulated order.`);
    throw new Error(`Cannot record ${type} while the mock checkout order is ${order.status}.`);
  }
}

export function processMockCheckoutEvent(state, input, now = isoNow()) {
  const order = state.checkoutOrders.find((item) => item.id === input.orderId);
  if (!order) throw new Error("Mock checkout order not found.");
  const type = compact(input.type);
  if (!["success", "failure", "cancel", "refund"].includes(type)) throw new Error("Mock checkout event must be success, failure, cancel or refund.");
  const key = compact(input.idempotencyKey) || `${order.id}:${type}`;
  const existing = (state.paymentEvents || []).find((event) => event.idempotencyKey === key);
  if (existing) return { order, event: existing, duplicate: true };
  assertMockCheckoutTransition(order, type);
  const event = {
    id: uid("payevent"),
    orderId: order.id,
    organizationId: order.organizationId,
    type,
    idempotencyKey: key,
    simulated: true,
    cardDataProcessed: false,
    livePayment: false,
    detail: compact(input.detail),
    effect: "recorded",
    at: now,
  };
  state.paymentEvents.unshift(event);
  order.events.push(event.id);
  const priorStatus = order.status;
  if (type === "success") {
    if (!order.intakeSnapshot.scopeConfirmed || !order.intakeSnapshot.engagementConfirmed) {
      order.status = "blocked";
      order.checkoutStatus = "intake-incomplete";
      event.effect = "blocked-intake";
    } else {
      order.status = "paid";
      order.checkoutStatus = "success";
      if (!order.paidAt) order.paidAt = now;
      event.effect = priorStatus === "paid" ? "duplicate-success" : "paid";
      ensureFulfillmentHandoff(state, order, now);
    }
  } else if (type === "failure") {
    order.status = "failed";
    order.checkoutStatus = "failure";
    event.effect = priorStatus === "failed" ? "duplicate-failure" : "failed";
  } else if (type === "cancel") {
    order.status = "cancelled";
    order.checkoutStatus = "cancelled";
    event.effect = "cancelled";
  } else if (type === "refund") {
    order.status = "refunded";
    order.checkoutStatus = "refunded";
    order.refundedAt = now;
    event.effect = "refunded";
    cancelFulfillmentHandoff(state, order, now);
  }
  order.updatedAt = now;
  state.activities.unshift({ id: uid("act"), organizationId: order.organizationId, type: `mock-checkout-${type}`, note: `Mock checkout ${type}; prior status ${priorStatus}; duplicate events are idempotent`, at: now });
  return { order, event, duplicate: false };
}


export function reconcileObsoleteTasks(state, now = isoNow()) {
  const next = JSON.parse(JSON.stringify(state));
  next.tasks = Array.isArray(next.tasks) ? next.tasks : [];
  next.activities = Array.isArray(next.activities) ? next.activities : [];
  const obsolete = [];
  next.tasks = next.tasks.map((task) => {
    if (task.status !== "open") return task;
    const org = (next.organizations || []).find((item) => item.id === task.organizationId);
    if (!org || !(org.reviewRequested || org.interested)) return task;
    const text = `${task.kind || ""} ${task.title || ""}`;
    const protectedTask = /requested-review|consultation|paid-delivery|reply-triage/i.test(text);
    const obsoleteProspectTask = /review-draft|draft|outreach|invitation|pitch/i.test(text);
    if (!protectedTask && obsoleteProspectTask) {
      obsolete.push(task);
      return { ...task, status: "cancelled", cancelledAt: now, cancellationReason: "reply-or-requested-review-obsolete", note: "Cancelled because the reply/requested-review lane superseded this older draft task; audit history is preserved.", updatedAt: now };
    }
    return task;
  });
  obsolete.forEach((task) => {
    next.activities.unshift({ id: uid("act"), organizationId: task.organizationId || "", type: "obsolete-task-reconciled", note: `${task.title || task.kind || "task"} cancelled because a reply or requested review superseded it`, at: now });
  });
  return next;
}

export function dailyPriorities(state, now = isoNow()) {
  const today = String(now).slice(0, 10);
  const items = [];
  const handledOrganizations = new Set();
  const push = (priority, type, organizationId, title, reason, action) => {
    items.push({ id: `${type}-${organizationId || "workspace"}-${items.length}`, priority, type, organizationId, title, reason, action });
    if (organizationId) handledOrganizations.add(organizationId);
  };
  const decisionFor = (org) => recommendedNext(state, org, now);
  const orgLabel = (org) => org ? `${org.name}${org.branch ? ` — ${org.branch}` : ""}` : "unknown business";
  const evidenceKeys = ["collect-evidence", "refresh-evidence", "reconcile-evidence"];
  const blockedKeys = [...evidenceKeys, "do-not-contact", "review-exclusion", "research-hold"];
  const draftLike = (task) => /draft|email|outreach|invitation|pitch/i.test(`${task.kind || ""} ${task.title || ""}`);
  const prospectingTask = (task) => /draft|email|outreach|invitation|pitch|research|evidence|assessment|review/i.test(`${task.kind || ""} ${task.title || ""}`);
  const emittedTaskOrganizations = new Set();

  state.organizations.filter((org) => org.reviewRequested).forEach((org) => {
    const hasReview = state.assessments.some((item) => item.organizationId === org.id && item.type === "complimentary");
    if (!hasReview && decisionFor(org).nextActionKey !== "research-hold") push(1, "requested-review", org.id, `Prepare the requested review for ${orgLabel(org)}`, "Interested replies and inbound requests come before cold prospects.", "Open the business and choose Generate review.");
  });
  state.organizations.filter((org) => org.interested && !org.reviewRequested && !["suppressed", "rejected"].includes(org.status)).forEach((org) => {
    const openTriage = (state.tasks || []).some((task) => task.organizationId === org.id && task.kind === "reply-triage" && task.status === "open");
    if (openTriage) push(2, "reply-triage", org.id, `Read the reply from ${orgLabel(org)}`, "A generic reply stops follow-up but is not an explicit review request.", "Read the exact reply, answer it humanly, or mark it handled; do not restart outreach automatically.");
  });
  (state.consultations || []).filter((item) => item.status === "scheduled").sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).forEach((item) => {
    const org = state.organizations.find((candidate) => candidate.id === item.organizationId);
    if (String(item.start).slice(0, 10) <= today) push(1, "consultation", item.organizationId, `Prepare today's consultation for ${orgLabel(org)}`, "A scheduled commitment outranks new prospect work.", "Review notes, evidence and the latest assessment before the appointment.");
  });
  state.tasks.filter((task) => task.status === "open" && String(task.dueDate || "") <= today).forEach((task) => {
    if (!task.organizationId || emittedTaskOrganizations.has(task.organizationId)) return;
    if (handledOrganizations.has(task.organizationId) && (prospectingTask(task) || task.kind === "reply-triage")) return;
    const org = state.organizations.find((candidate) => candidate.id === task.organizationId);
    const next = org ? decisionFor(org) : null;
    if (org && next && ((draftLike(task) && blockedKeys.includes(next.nextActionKey)) || (next.nextActionKey === "research-hold" && prospectingTask(task)))) return;
    push(2, "due-task", task.organizationId, task.title, `${task.kind || "task"} is due for ${org ? orgLabel(org) : "the workspace"}.`, "Complete, reschedule or cancel the task explicitly.");
    emittedTaskOrganizations.add(task.organizationId);
    if (!prospectingTask(task)) handledOrganizations.delete(task.organizationId);
  });
  (state.outbox || []).filter((entry) => entry.status === "unknown").forEach((entry) => {
    const message = state.outreachMessages.find((item) => item.id === entry.messageId);
    if (message?.organizationId && handledOrganizations.has(message.organizationId)) return;
    push(2, "unknown-outcome", message?.organizationId || "", "Review an unknown simulated outreach outcome", "Follow-up is blocked until the uncertain outcome is reconciled or overridden.", "Open Outreach and reconcile unknowns without guessing.");
  });
  state.organizations.filter((org) => !["rejected", "suppressed"].includes(org.status) && (!(org.reviewRequested || org.interested) || decisionFor(org).nextActionKey === "research-hold") && !handledOrganizations.has(org.id)).forEach((org) => {
    const score = scoreOrganization(state, org);
    const next = decisionFor(org);
    if (next.nextActionKey === "research-hold") {
      push(5, "research-hold", org.id, `Research is on hold for ${orgLabel(org)}`, next.reason, "Review evidence or release the hold explicitly; do not fill the gap with outreach.");
    } else if (evidenceKeys.includes(next.nextActionKey)) {
      push(4, "needs-evidence", org.id, `${next.step} for ${orgLabel(org)}`, next.reason || score.components.find((item) => item.key === "observedOpportunity")?.reason || "No supported opportunity evidence is available.", "Use approved-source research or manual evidence; do not fill quota with weak prospects.");
    } else if (["warm-introduction", "review-opportunity", "prepare-assessment"].includes(next.nextActionKey) && !state.drafts.some((draft) => draft.organizationId === org.id) && !state.outreachMessages.some((message) => message.organizationId === org.id)) {
      push(3, next.nextActionKey === "warm-introduction" ? "warm-introduction" : "evidence-review", org.id, `${next.step} for ${orgLabel(org)}`, `Research priority is ${score.total}/100 with ${score.evidenceSufficiency}; this is not sales qualification.`, next.nextActionKey === "warm-introduction" ? "Use the partner introduction path; do not treat referral context as a cold pitch." : "Read the evidence and score explanation, then mark the evidence reviewed before any draft.");
    }
  });
  const weight = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 };
  return items.sort((a, b) => weight[a.priority] - weight[b.priority] || a.title.localeCompare(b.title)).slice(0, 12);
}

export function operatorOnboarding(state, serverSynced) {
  const steps = [
    { key: "simulation", title: "Understand the simulation boundary", done: true, detail: "All discovery, outreach, calendar, checkout and payment actions are fictional/local simulations; live operations remain server-disabled." },
    { key: "setup", title: "Save setup", done: Boolean(state.setupComplete), detail: "Territory, industries, desired customer, service and time zone determine explainable ranking." },
    { key: "discovery", title: "Run fictional discovery", done: (state.discoveryRuns || []).length > 0, detail: "Import .example adapter rows, review duplicates and read the source/ranking explanation before drafting." },
    { key: "review", title: "Prepare a complimentary review", done: state.assessments.some((item) => item.type === "complimentary"), detail: "Use evidence-backed findings; valid AI abstention is honest and is never forced." },
    { key: "outreach", title: "Practice supervised simulated outreach", done: (state.outreachMessages || []).length > 0, detail: "Approval never sends; stop conditions and suppression are enforced throughout." },
    { key: "pipeline", title: "Schedule and complete a simulated consultation", done: (state.consultations || []).some((item) => item.status === "completed"), detail: "Availability, conflicts, time zones, notes and outcomes stay local." },
    { key: "checkout", title: "Test mock checkout and paid delivery", done: (state.checkoutOrders || []).some((item) => item.status === "paid" || Boolean(item.paidAt)), detail: "Success/failure/cancel/refund paths are idempotent and process no card data." },
    { key: "persistence", title: "Confirm persistence and recovery", done: serverSynced === true, detail: "Connected server writes create timestamped backups before overwrite; offline changes use local recovery storage." },
  ];
  return { steps, complete: steps.every((step) => step.done) };
}

export function releaseReadinessAudit(state, serverSynced) {
  const suppressions = (state.suppressions || []).length;
  const liveIntegrations = [];
  return {
    authorization: {
      liveDiscoveryEnabled: false,
      liveOutreachEnabled: false,
      externalProviderWrites: false,
      autoApproval: false,
      finding: liveIntegrations.length ? `Unexpected live integrations: ${liveIntegrations.join(", ")}` : "Live discovery, outreach, booking, payment and provider writes remain disabled server-side; approval never sends.",
    },
    privacy: {
      fictionalMode: state.mode === "demo",
      suppressions,
      finding: `Workspace contains ${suppressions} suppression record${suppressions === 1 ? "" : "s"}; exports exclude operator diagnostics/private briefing, and fictional .example data is labeled.`,
    },
    persistence: {
      serverSynced: Boolean(serverSynced),
      backupBehavior: "server copies the prior workspace to a timestamped backup before each write; scripts/bizdev-rollback.cjs restores a chosen backup exactly",
      finding: serverSynced ? "Server persistence is connected; revision conflicts merge rather than silently overwrite." : "Offline/local mode is available, but server persistence is not connected in this session.",
    },
    accessibility: {
      finding: "Workflow uses native form controls, labels, status regions and a readable canonical mobile preview; verify contrast/keyboard manually before launch.",
    },
    unresolvedLiveDependencies: [
      "Authorized production domain/hosting and deployment decision",
      "Real email sending provider, mailbox webhook/reply ingestion and suppression sync",
      "Real calendar provider availability, conflict and write integration",
      "Real payment provider, live pricing approval, tax/refund policy and webhook verification",
      "Production authentication/operator accounts and backup retention policy",
      "Verified production logo asset and final brand approval",
      "Live Windows Qwen 7B behavior may abstain; no visible AI contribution is acceptable",
    ],
    rollbackChecklist: [
      "Stop using the release candidate workspace.",
      "Choose the newest timestamped business-development.json.backup-* file created before the problematic write.",
      "Run node scripts/bizdev-rollback.cjs <backup-file> from the repository root.",
      "Restart the local server and verify /api/bizdev loads the restored records before reopening the UI.",
    ],
  };
}

function nonNegativeInt(value) {
  if (value === "" || value == null) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new Error("Intake counts must be zero or positive whole numbers.");
  return number;
}

export function buildAggregatePaidIntake(form = {}) {
  const total = nonNegativeInt(form.inquiriesTotal);
  const qualified = nonNegativeInt(form.qualifiedInquiries);
  const estimates = nonNegativeInt(form.estimatesIssued);
  const open = nonNegativeInt(form.openEstimates);
  const won = nonNegativeInt(form.wonEstimates);
  const lost = nonNegativeInt(form.lostEstimates);
  const supplied = [total, qualified, estimates, open, won, lost].some((value) => value != null);
  if (!supplied) return { inquiries: [], jobs: [], intakeErrors: [] };
  const errors = [];
  if (total == null) errors.push("total inquiries are required when any funnel count is supplied");
  if ((qualified || 0) > (total || 0)) errors.push("qualified inquiries cannot exceed total inquiries");
  if ((estimates || 0) > (qualified || 0)) errors.push("estimates cannot exceed qualified inquiries");
  if ((open || 0) + (won || 0) + (lost || 0) > (estimates || 0)) errors.push("open/won/lost outcomes cannot exceed issued estimates");
  if (errors.length) return { inquiries: [], jobs: [], intakeErrors: errors };
  const inquiries = [];
  for (let index = 0; index < total; index += 1) {
    const isQualified = index < (qualified || 0);
    const estimateIndex = index;
    const estimateIssued = isQualified && estimateIndex < (estimates || 0);
    let outcome = "none";
    if (estimateIssued) {
      if (estimateIndex < (open || 0)) outcome = "open";
      else if (estimateIndex < (open || 0) + (won || 0)) outcome = "won";
      else if (estimateIndex < (open || 0) + (won || 0) + (lost || 0)) outcome = "lost";
    }
    inquiries.push({ id: `scenario-inquiry-${index + 1}`, qualified: isQualified, estimateIssued, outcome, scenario: true });
  }
  const units = nonNegativeInt(form.units);
  const jobs = [];
  if (units != null) {
    for (let index = 0; index < units; index += 1) {
      jobs.push({ id: `scenario-job-${index + 1}`, revenue: form.unitPrice === "" ? null : Number(form.unitPrice), variableCost: form.variableCostPerJob === "" ? null : Number(form.variableCostPerJob), scenario: true });
    }
  }
  return { inquiries, jobs, intakeErrors: [] };
}
