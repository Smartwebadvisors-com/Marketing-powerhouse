import { isSuppressed, isoNow, makeDraft, normalizeDomain, normalizeEmail, ownerFacingEvidenceFact, recommendedNext, scoreOrganization, uid } from "./bizdevLogic";

export const OUTREACH_STATUSES = ["draft", "approved", "queued", "accepted", "delivered", "failed", "unknown", "suppressed"];
export const OUTREACH_STOP_EVENTS = new Set(["reply", "optout", "bounce", "complaint", "booking", "conversion"]);
export const OUTREACH_STEPS = [1, 5, 12];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function addDays(iso, days) {
  const base = Date.parse(iso);
  const time = Number.isFinite(base) ? base : Date.now();
  return new Date(time + days * 86400000).toISOString();
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function shortHash(value) {
  let hash = 5381;
  const text = stableStringify(value);
  for (let index = 0; index < text.length; index += 1) hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  return hash.toString(36);
}

export function outreachSnapshot(message) {
  return {
    subject: clean(message?.subject),
    body: clean(message?.body),
    recipient: normalizeEmail(message?.recipient),
    channel: clean(message?.channel || "email"),
    sender: clean(message?.sender),
    timing: clean(message?.timing),
    scheduledFor: clean(message?.scheduledFor),
  };
}

export function outreachApprovalHash(message) {
  return shortHash(outreachSnapshot(message));
}

export function outreachIdempotencyKey(message) {
  return `outreach:${message.organizationId}:${message.step}:${outreachApprovalHash(message)}`;
}

function exactApprovedSnapshot(message) {
  return stableStringify(outreachSnapshot(message)) === stableStringify(message?.approvedSnapshot || {});
}

function audit(state, message, type, detail, at = isoNow()) {
  state.outreachAudit = Array.isArray(state.outreachAudit) ? state.outreachAudit : [];
  state.outreachAudit.unshift({
    id: uid("audit"),
    messageId: message?.id || "",
    organizationId: message?.organizationId || "",
    type,
    detail,
    simulated: true,
    at,
  });
}

function emitLocalAdapters(state, message, type, detail, adapters, at) {
  state.simulatedCrmRecords = Array.isArray(state.simulatedCrmRecords) ? state.simulatedCrmRecords : [];
  state.simulatedWebhookEvents = Array.isArray(state.simulatedWebhookEvents) ? state.simulatedWebhookEvents : [];
  state.simulatedBookingEvents = Array.isArray(state.simulatedBookingEvents) ? state.simulatedBookingEvents : [];
  const record = {
    id: uid("crm"),
    messageId: message?.id || "",
    organizationId: message?.organizationId || "",
    type,
    detail,
    simulated: true,
    at,
  };
  if (!adapters || adapters.crm?.simulated !== false) {
    const receipt = adapters?.crm?.upsert ? adapters.crm.upsert(record) : { id: uid("crmreceipt"), simulated: true, localOnly: true };
    state.simulatedCrmRecords.unshift({ ...record, adapter: "simulated-crm", receipt });
  }
  if (!adapters || adapters.webhook?.simulated !== false) {
    const webhookEvent = { ...record, id: uid("hook"), adapter: "simulated-webhook", delivery: "recorded-locally-no-network" };
    const receipt = adapters?.webhook?.emit ? adapters.webhook.emit(webhookEvent) : { id: uid("hookreceipt"), simulated: true, localOnly: true };
    state.simulatedWebhookEvents.unshift({ ...webhookEvent, receipt });
  }
  if (type === "outreach-booking" && (!adapters || adapters.booking?.simulated !== false)) {
    const bookingEvent = { ...record, id: uid("booking"), adapter: "simulated-booking", delivery: "recorded-locally-no-calendar-write" };
    const receipt = adapters?.booking?.confirm ? adapters.booking.confirm(bookingEvent) : { id: uid("bookingreceipt"), simulated: true, localOnly: true };
    state.simulatedBookingEvents.unshift({ ...bookingEvent, receipt });
  }
}

function plainReason(reason) {
  return String(reason || "unknown").replace(/-/g, " ");
}

export function contactMarketingConsent(contact) {
  const nested = contact?.consent && typeof contact.consent === "object" ? contact.consent : {};
  const granted = contact?.marketingConsent === true || nested.marketing === true;
  return {
    granted,
    basis: clean(contact?.consentBasis || nested.basis || nested.source || (granted ? "recorded fictional consent" : "")),
    capturedAt: clean(contact?.consentCapturedAt || nested.capturedAt || nested.at),
    wording: clean(contact?.consentWording || nested.wording || (granted ? "Optional Smart Web Advisors marketing messages" : "")),
  };
}

function contactFor(state, organizationId) {
  return (state.contacts || []).find((contact) => contact.organizationId === organizationId) || null;
}

function stopEventFor(state, organizationId) {
  return (state.outreachEvents || []).find((event) => event.organizationId === organizationId && OUTREACH_STOP_EVENTS.has(event.type)) || null;
}

function priorMessage(state, message) {
  const priorStep = message.step === 5 ? 1 : message.step === 12 ? 5 : null;
  if (!priorStep) return null;
  return (state.outreachMessages || []).find((item) => item.organizationId === message.organizationId && item.step === priorStep) || null;
}

export function outreachEligibility(state, message, now = isoNow(), adapters = null, options = {}) {
  if (!message || !message.organizationId) return { ok: false, final: true, reason: "missing-message" };
  const org = (state.organizations || []).find((item) => item.id === message.organizationId);
  const contact = contactFor(state, message.organizationId);
  if (!org) return { ok: false, final: true, reason: "missing-organization" };
  if (!contactMarketingConsent(contact).granted) return { ok: false, final: true, reason: "missing-marketing-consent" };
  const configuredSender = normalizeEmail(options.configuredSender || "");
  const senderAllowed = /\.example$/i.test(normalizeEmail(message.sender || "")) || (configuredSender && normalizeEmail(message.sender || "") === configuredSender);
  if (!/\.example$/i.test(normalizeEmail(message.recipient)) || !/\.example$/i.test(normalizeDomain(org.domain || "")) || !senderAllowed) {
    return { ok: false, final: true, reason: "simulation-requires-fictional-example-addresses" };
  }
  if (state.paused) return { ok: false, final: false, reason: "workspace-paused" };
  if (isSuppressed(state, org, contact ? [contact] : [])) return { ok: false, final: true, reason: "suppressed" };
  const stop = stopEventFor(state, message.organizationId);
  if (stop) return { ok: false, final: true, reason: `${stop.type}-stop`, event: stop };
  if (["suppressed", "rejected", "booked", "converted"].includes(org.status)) return { ok: false, final: true, reason: `organization-${org.status}` };
  if (org.interested || org.reviewRequested) return { ok: false, final: true, reason: "reply-or-review-request-stop" };
  const nextAction = recommendedNext(state, org, now);
  if (!["warm-introduction", "prepare-assessment", "review-warm-draft", "review-draft"].includes(nextAction.nextActionKey)) {
    return { ok: false, final: true, reason: `evidence-gate-${nextAction.nextActionKey || "insufficient"}` };
  }
  const prior = priorMessage(state, message);
  if (prior && prior.status !== "delivered") return { ok: false, final: false, reason: "prior-confirmed-simulated-send-missing" };
  const due = Date.parse(message.scheduledFor || "") <= Date.parse(now);
  if (!due) return { ok: false, final: false, reason: "not-due" };
  if ((message.attempts || 0) >= (message.maxAttempts || 2) && message.status === "failed") return { ok: false, final: true, reason: "attempt-limit" };
  if (adapters) {
    const health = [adapters.mail?.health?.(), adapters.booking?.health?.(), adapters.crm?.health?.(), adapters.webhook?.health?.()];
    if (health.some((item) => !item || item.ok !== true || item.simulated !== true)) return { ok: false, final: false, reason: "adapter-health-unavailable-or-not-simulated" };
  }
  return { ok: true, reason: "eligible" };
}

function withComplianceFooter(body) {
  const text = String(body || "");
  const optOutSentence = "If this is not useful, reply “no” or “unsubscribe” and I will stop.";
  const hasOptOut = /reply\s+[“"]?no[”"]?\s+or\s+[“"]?unsubscribe/i.test(text);
  const base = hasOptOut ? text : `${text}\n\n${optOutSentence}`;
  return /checked before every step/i.test(base) ? base : `${base} Consent, opt-outs and replies are checked before every step.`;
}

function outreachCopy(state, org, evidence, step) {
  const first = makeDraft(org, evidence);
  if (step === 1) return { subject: first.subject, body: withComplianceFooter(first.body) };
  const evidenceSentence = evidence?.fact
    ? `The specific observation I reviewed was that ${ownerFacingEvidenceFact(evidence)}. I would verify it with you before treating it as a problem.`
    : "I do not yet have a verified observation and would say that plainly rather than invent one.";
  if (step === 5) {
    return {
      subject: `Re: ${first.subject}`,
      body: withComplianceFooter(`Hello,

I wanted to check whether the complimentary review idea for ${org.name} would be useful. ${evidenceSentence}

If it is not a fit, a short no is fine and I will stop.

Larry
Smart Web Advisors`),
    };
  }
  return {
    subject: `Final note: ${org.name} review`,
    body: withComplianceFooter(`Hello,

This is the final follow-up about the complimentary written review for ${org.name}. ${evidenceSentence}

I will close the task unless you ask for the review. No call is required.

Larry
Smart Web Advisors`),
  };
}

export function createOutreachSequence(state, organizationId, now = isoNow(), options = {}) {
  const next = clone(state);
  next.outreachMessages = Array.isArray(next.outreachMessages) ? next.outreachMessages : [];
  next.outbox = Array.isArray(next.outbox) ? next.outbox : [];
  next.outreachAudit = Array.isArray(next.outreachAudit) ? next.outreachAudit : [];
  const org = (next.organizations || []).find((item) => item.id === organizationId);
  if (!org) throw new Error("Choose a business before creating outreach tasks.");
  const contact = contactFor(next, organizationId);
  if (!contact?.email) throw new Error("A fictional contact email is required before creating outreach tasks.");
  if ((next.outreachMessages || []).some((item) => item.organizationId === organizationId && !["failed", "suppressed"].includes(item.status))) {
    throw new Error("This business already has an active supervised outreach sequence.");
  }
  if (org.interested || org.reviewRequested) throw new Error("Interested or requested-review businesses go to the review lane, not an outreach sequence.");
  const nextAction = recommendedNext(next, org, now);
  if (!["warm-introduction", "prepare-assessment", "review-warm-draft", "review-draft"].includes(nextAction.nextActionKey)) {
    throw new Error(`Cannot create outreach: ${nextAction.step}. A contact address or score alone never qualifies a buyer.`);
  }
  const configuredSender = normalizeEmail(options.configuredSender || "");
  const sender = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configuredSender) ? configuredSender : "larry@smartwebadvisors.example";
  const consent = contactMarketingConsent(contact);
  if (!consent.granted) throw new Error("Cannot create outreach: explicit marketing consent is missing. A contact address, referral context or research score is not consent.");
  const probe = { organizationId, recipient: contact.email, sender, scheduledFor: now, step: 1, status: "draft", attempts: 0 };
  const eligibility = outreachEligibility(next, probe, now, null, options);
  if (!eligibility.ok && eligibility.reason !== "not-due") throw new Error(`Cannot create outreach: ${eligibility.reason}`);
  const evidence = (next.evidence || []).find((item) => item.organizationId === organizationId);
  const created = OUTREACH_STEPS.map((step) => {
    const copy = outreachCopy(next, org, evidence, step);
    const scheduledFor = addDays(now, step - 1);
    const message = {
      id: uid(`outreach${step}`),
      organizationId,
      contactId: contact.id || "",
      step,
      channel: "email",
      recipient: normalizeEmail(contact.email),
      sender,
      timing: `day-${step}`,
      scheduledFor,
      subject: copy.subject,
      body: copy.body,
      status: "draft",
      approvalValid: false,
      approvalId: "",
      attempts: 0,
      maxAttempts: 2,
      consent,
      suppressionChecked: true,
      unsubscribeHandling: "reply-no-or-unsubscribe-stops-sequence-before-any-further-simulated-step",
      createdAt: now,
      updatedAt: now,
    };
    message.idempotencyKey = outreachIdempotencyKey(message);
    return message;
  });
  next.outreachMessages.unshift(...created);
  next.tasks = Array.isArray(next.tasks) ? next.tasks : [];
  created.forEach((message) => next.tasks.unshift({
    id: uid("task"),
    organizationId,
    messageId: message.id,
    kind: `outreach-day-${message.step}`,
    title: `Review/edit day ${message.step} supervised email task`,
    owner: "Larry",
    dueDate: message.scheduledFor.slice(0, 10),
    status: "open",
    createdAt: now,
  }));
  created.forEach((message) => audit(next, message, "draft-created", `Editable day ${message.step} task created; approval and queue are separate; nothing sent`, now));
  return next;
}

export function editOutreachMessage(state, messageId, patch, now = isoNow()) {
  const next = clone(state);
  const message = (next.outreachMessages || []).find((item) => item.id === messageId);
  if (!message) throw new Error("Outreach message not found.");
  if (!["draft", "approved"].includes(message.status)) throw new Error("Only draft or approved-not-queued copy can be edited.");
  if (message.stopReason) throw new Error("Stopped follow-up is retained only as an audit record and cannot be edited.");
  ["subject", "body", "recipient", "sender", "timing", "scheduledFor"].forEach((key) => {
    if (patch[key] !== undefined) message[key] = clean(patch[key]);
  });
  message.status = "draft";
  message.approvalValid = false;
  message.approvalId = "";
  message.idempotencyKey = outreachIdempotencyKey(message);
  message.updatedAt = now;
  const latest = (next.outreachAudit || [])[0];
  if (latest?.type === "edited" && latest.messageId === message.id) {
    latest.detail = "Copy or timing edited again in the same editing session; any exact approval remains invalid and nothing was sent";
    latest.at = now;
  } else {
    audit(next, message, "edited", "Copy or timing edited; any exact approval is invalid and nothing was sent", now);
  }
  return next;
}

export function approveOutreachMessage(state, messageId, now = isoNow(), options = {}) {
  const next = clone(state);
  const message = (next.outreachMessages || []).find((item) => item.id === messageId);
  if (!message) throw new Error("Outreach message not found.");
  if (message.status !== "draft") throw new Error("Only current draft copy can be approved.");
  const eligibility = outreachEligibility(next, message, now, null, options);
  if (!eligibility.ok && !["not-due", "workspace-paused", "prior-confirmed-simulated-send-missing"].includes(eligibility.reason)) throw new Error(`Cannot approve outreach: ${plainReason(eligibility.reason)}`);
  const snapshot = outreachSnapshot(message);
  const approvalHash = outreachApprovalHash(message);
  const approval = {
    id: uid("approval"),
    messageId,
    organizationId: message.organizationId,
    ...snapshot,
    approvalHash,
    approvedAt: now,
    immutable: true,
    simulated: true,
    approvalOnly: true,
  };
  next.approvals = Array.isArray(next.approvals) ? next.approvals : [];
  next.approvals.push(approval);
  message.status = "approved";
  message.approvalValid = true;
  message.approvalId = approval.id;
  message.approvedSnapshot = snapshot;
  message.approvalHash = approvalHash;
  message.idempotencyKey = outreachIdempotencyKey(message);
  message.updatedAt = now;
  audit(next, message, "approved", "Exact content/recipient/channel/sender/timing approved; approval itself sent nothing", now);
  return next;
}

function findOutbox(state, message) {
  return (state.outbox || []).find((entry) => entry.idempotencyKey === message.idempotencyKey && !["failed", "suppressed"].includes(entry.status));
}

export function queueOutreachMessage(state, messageId, now = isoNow(), options = {}) {
  const next = clone(state);
  next.outbox = Array.isArray(next.outbox) ? next.outbox : [];
  const message = (next.outreachMessages || []).find((item) => item.id === messageId);
  if (!message) throw new Error("Outreach message not found.");
  if (message.status === "queued") {
    audit(next, message, "queue-idempotent", "Message was already queued; no duplicate outbox entry created", now);
    return next;
  }
  if (message.status !== "approved" || !message.approvalValid || outreachApprovalHash(message) !== message.approvalHash || !exactApprovedSnapshot(message)) {
    throw new Error("Only unedited exact approved content can be queued.");
  }
  const eligibility = outreachEligibility(next, message, now, null, options);
  if (!eligibility.ok && eligibility.reason !== "not-due" && eligibility.reason !== "workspace-paused") throw new Error(`Cannot queue outreach: ${plainReason(eligibility.reason)}`);
  const existing = findOutbox(next, message);
  if (existing) {
    message.status = existing.status === "delivered" ? "delivered" : "queued";
    audit(next, message, "queue-idempotent", "Matching outbox entry already existed; no duplicate queued", now);
    return next;
  }
  const entry = {
    id: uid("outbox"),
    messageId,
    organizationId: message.organizationId,
    idempotencyKey: message.idempotencyKey,
    status: "queued",
    attempts: 0,
    queuedAt: now,
    updatedAt: now,
    simulated: true,
  };
  next.outbox.unshift(entry);
  message.status = "queued";
  message.updatedAt = now;
  audit(next, message, "queued", "Exact approved copy placed in local simulated outbox; no send occurred at approval or queue", now);
  return next;
}

function markFinal(next, message, entry, status, reason, now, adapters) {
  message.status = status;
  message.updatedAt = now;
  if (entry) {
    entry.status = status;
    entry.updatedAt = now;
    entry.lastError = reason || "";
  }
  audit(next, message, status, reason || `Message marked ${status}`, now);
  emitLocalAdapters(next, message, `outreach-${status}`, reason || `Message marked ${status}`, adapters, now);
}

export function dispatchOutreach(state, options = {}) {
  const now = options.now || isoNow();
  const adapters = options.adapters || createSimulatedOutreachAdapters();
  const next = clone(state);
  const results = [];
  (next.outbox || []).filter((entry) => entry.status === "queued").forEach((entry) => {
    const message = (next.outreachMessages || []).find((item) => item.id === entry.messageId);
    if (!message) {
      entry.status = "failed";
      entry.lastError = "missing-message";
      return;
    }
    const eligibility = outreachEligibility(next, message, now, adapters);
    if (!eligibility.ok) {
      if (eligibility.final) {
        const finalStatus = eligibility.reason === "suppressed" ? "suppressed" : "failed";
        markFinal(next, message, entry, finalStatus, `dispatch blocked: ${eligibility.reason}`, now, adapters);
        results.push({ messageId: message.id, status: finalStatus, reason: eligibility.reason });
      } else {
        entry.lastError = eligibility.reason;
        entry.updatedAt = now;
        audit(next, message, "dispatch-deferred", `Dispatch recheck deferred send: ${eligibility.reason}`, now);
        results.push({ messageId: message.id, status: "deferred", reason: eligibility.reason });
      }
      return;
    }
    if (outreachApprovalHash(message) !== message.approvalHash || !exactApprovedSnapshot(message)) {
      markFinal(next, message, entry, "failed", "dispatch blocked: approval no longer matches exact content/recipient/channel/sender/timing", now, adapters);
      results.push({ messageId: message.id, status: "failed", reason: "approval-mismatch" });
      return;
    }
    entry.attempts = (entry.attempts || 0) + 1;
    message.attempts = (message.attempts || 0) + 1;
    const sendResult = adapters.mail.send(outreachSnapshot(message), entry.idempotencyKey);
    entry.providerMessageId = sendResult.providerMessageId || entry.providerMessageId || "";
    message.providerMessageId = entry.providerMessageId;
    audit(next, message, "send-attempt", `Simulated mail attempt ${entry.attempts}; idempotency key ${entry.idempotencyKey}`, now);
    if (sendResult.outcome === "accepted") {
      message.status = "accepted";
      message.acceptedAt = now;
      entry.status = "accepted";
      entry.updatedAt = now;
      audit(next, message, "accepted", "Simulated mail adapter accepted the exact approved message locally", now);
      emitLocalAdapters(next, message, "outreach-accepted", "Simulated CRM/webhook acceptance recorded locally", adapters, now);
      const delivery = sendResult.delivery || { outcome: "delivered" };
      if (delivery.outcome === "delivered") {
        message.status = "delivered";
        message.deliveredAt = now;
        entry.status = "delivered";
        entry.updatedAt = now;
        const task = (next.tasks || []).find((item) => item.messageId === message.id);
        if (task) task.status = "done";
        audit(next, message, "delivered", "Simulated delivery confirmed; no external email exists", now);
        emitLocalAdapters(next, message, "outreach-delivered", "Simulated CRM/webhook delivery attribution recorded locally", adapters, now);
        results.push({ messageId: message.id, status: "delivered", providerMessageId: entry.providerMessageId });
      } else {
        results.push({ messageId: message.id, status: "accepted", providerMessageId: entry.providerMessageId });
      }
    } else if (sendResult.outcome === "timeout") {
      message.status = "unknown";
      entry.status = "unknown";
      entry.updatedAt = now;
      entry.lastError = sendResult.error || "simulated timeout before delivery confirmation";
      audit(next, message, "unknown", "Simulated send timed out; outcome is unknown until reconciliation, so no follow-up is allowed", now);
      results.push({ messageId: message.id, status: "unknown", providerMessageId: entry.providerMessageId });
    } else {
      const transient = sendResult.transient !== false;
      if (transient && entry.attempts < (message.maxAttempts || 2)) {
        entry.status = "queued";
        entry.lastError = sendResult.error || "transient simulated failure";
        message.status = "queued";
        audit(next, message, "retry-scheduled", entry.lastError, now);
        results.push({ messageId: message.id, status: "retry", reason: entry.lastError });
      } else {
        markFinal(next, message, entry, "failed", sendResult.error || "simulated adapter failure", now, adapters);
        results.push({ messageId: message.id, status: "failed", reason: entry.lastError });
      }
    }
  });
  return { state: next, results };
}

export function reconcileOutreach(state, options = {}) {
  const now = options.now || isoNow();
  const adapters = options.adapters || createSimulatedOutreachAdapters();
  const next = clone(state);
  const results = [];
  (next.outbox || []).filter((entry) => entry.status === "unknown").forEach((entry) => {
    const message = (next.outreachMessages || []).find((item) => item.id === entry.messageId);
    if (!message || !entry.providerMessageId) {
      if (entry) entry.lastError = "missing provider receipt";
      results.push({ messageId: entry.messageId, status: "unknown", reason: "missing provider receipt" });
      return;
    }
    const receipt = adapters.mail.reconcile(entry.providerMessageId);
    if (!receipt || receipt.outcome === "unknown" || receipt.outcome === "timeout") {
      entry.lastError = "provider outcome remains uncertain";
      entry.updatedAt = now;
      audit(next, message, "reconcile-still-unknown", "Timeout reconciliation could not confirm the simulated outcome; fail-closed unknown retained", now);
      results.push({ messageId: message.id, status: "unknown" });
    } else if (receipt.outcome === "delivered") {
      markFinal(next, message, entry, "delivered", "Timeout reconciled as simulated delivered", now, adapters);
      message.deliveredAt = now;
      results.push({ messageId: message.id, status: "delivered" });
    } else {
      markFinal(next, message, entry, "failed", receipt.error || "Timeout reconciled as failed", now, adapters);
      results.push({ messageId: message.id, status: "failed" });
    }
  });
  return { state: next, results };
}

export function overrideOutreachMessage(state, messageId, status, reason, now = isoNow()) {
  const next = clone(state);
  const message = (next.outreachMessages || []).find((item) => item.id === messageId);
  if (!message || message.status !== "unknown") throw new Error("Manual override is limited to unknown outcomes.");
  if (!["delivered", "failed"].includes(status)) throw new Error("Manual override can only mark delivered or failed after operator review.");
  const entry = (next.outbox || []).find((item) => item.messageId === messageId);
  markFinal(next, message, entry, status, `manual override after simulated receipt review: ${clean(reason) || "no reason recorded"}`, now, null);
  if (status === "delivered") message.deliveredAt = now;
  return next;
}

export function recordOutreachEvent(state, event, now = isoNow()) {
  const next = clone(state);
  const type = clean(event.type).toLowerCase();
  if (!OUTREACH_STOP_EVENTS.has(type)) throw new Error("Unsupported simulated outreach event.");
  const organizationId = event.organizationId;
  const org = (next.organizations || []).find((item) => item.id === organizationId);
  if (!org) throw new Error("Organization not found for simulated outreach event.");
  const message = event.messageId
    ? (next.outreachMessages || []).find((item) => item.id === event.messageId)
    : [...(next.outreachMessages || [])].filter((item) => item.organizationId === organizationId && item.status === "delivered").sort((a, b) => b.step - a.step)[0];
  const record = {
    id: uid("event"),
    organizationId,
    messageId: message?.id || "",
    step: message?.step || null,
    type,
    detail: clean(event.detail) || `simulated ${type}`,
    simulated: true,
    at: now,
  };
  next.outreachEvents = Array.isArray(next.outreachEvents) ? next.outreachEvents : [];
  next.outreachEvents.unshift(record);
  next.outcomes = Array.isArray(next.outcomes) ? next.outcomes : [];
  next.outcomes.unshift({ id: uid("outcome"), organizationId, type: `outreach-${type}`, at: now, simulated: true, attributionMessageId: message?.id || "", note: record.detail });
  next.activities.unshift({ id: uid("act"), organizationId, type: `outreach-${type}`, note: `${record.detail}; sequence stopped`, at: now });
  if (type === "reply") {
    const explicitReviewRequest = /\b(please send|send me|send the|yes,? please|i would like|i'd like|requesting|requested)\b[\s\S]{0,80}\b(review|assessment)\b|\b(review|assessment)\b[\s\S]{0,60}\b(please|yes)\b/i.test(record.detail);
    org.interested = true;
    org.reviewRequested = explicitReviewRequest;
    org.replyClassification = explicitReviewRequest ? "explicit-review-request" : "generic-reply";
    org.status = "interested";
    if (explicitReviewRequest) {
      next.tasks = next.tasks.filter((task) => !(task.organizationId === organizationId && task.kind === "requested-review" && task.status === "open"));
      next.tasks.unshift({ id: uid("task"), organizationId, kind: "requested-review", title: "Prepare requested complimentary review", owner: "Larry", dueDate: now.slice(0, 10), status: "open", createdAt: now, sourceEventId: record.id });
    } else if (!next.tasks.some((task) => task.organizationId === organizationId && task.kind === "reply-triage" && task.status === "open")) {
      next.tasks.unshift({ id: uid("task"), organizationId, kind: "reply-triage", title: "Read the reply and choose the next human response", owner: "Larry", dueDate: now.slice(0, 10), status: "open", createdAt: now, sourceEventId: record.id });
    }
  }
  if (type === "booking") org.status = "booked";
  if (type === "conversion") org.status = "converted";
  if (type === "optout" || type === "complaint") {
    const contact = contactFor(next, organizationId);
    next.suppressions.push({ id: uid("sup"), email: contact?.email || "", phone: contact?.phone || "", domain: normalizeDomain(org.domain), reason: type === "optout" ? "opt-out" : "complaint", createdAt: now, source: "simulated outreach event" });
    org.status = "suppressed";
  }
  (next.outreachMessages || []).filter((item) => item.organizationId === organizationId).forEach((item) => {
    if (["draft", "approved", "queued"].includes(item.status)) {
      item.stoppedAt = now;
      item.stopReason = type;
      if (type === "optout" || type === "complaint") item.status = "suppressed";
      const entry = (next.outbox || []).find((outbox) => outbox.messageId === item.id && ["queued", "unknown"].includes(outbox.status));
      if (entry) {
        entry.status = type === "optout" || type === "complaint" ? "suppressed" : "failed";
        entry.lastError = `${type} stop event`;
        entry.updatedAt = now;
      }
    }
  });
  (next.tasks || []).forEach((task) => {
    if (task.organizationId === organizationId && String(task.kind || "").startsWith("outreach-day-") && task.status === "open") {
      task.status = "cancelled";
      task.note = `Cancelled after simulated ${type}; no further follow-up is allowed`;
      task.updatedAt = now;
    }
  });
  audit(next, message || { organizationId }, `stop-${type}`, `${type} event recorded; all remaining follow-up is stopped`, now);
  emitLocalAdapters(next, message || { organizationId }, `outreach-${type}`, record.detail, null, now);
  return next;
}

export function outreachEligibleOrganizations(state, now = isoNow()) {
  const activeByOrg = new Set((state.outreachMessages || []).filter((item) => !["failed", "suppressed"].includes(item.status)).map((item) => item.organizationId));
  return (state.organizations || []).filter((org) => {
    const score = scoreOrganization(state, org);
    const decision = recommendedNext(state, org, now);
    const contactReady = (state.contacts || []).some((contact) => contact.organizationId === org.id && contact.email && contactMarketingConsent(contact).granted);
    const laneAllowed = ["warm-introduction", "review-warm-draft", "prepare-assessment", "prepare-requested-review", "review-draft"].includes(decision.nextActionKey);
    return contactReady && !score.blocked && !org.interested && !org.reviewRequested && !activeByOrg.has(org.id) && laneAllowed;
  });
}

export function outreachConsentBlockedOrganizations(state, now = isoNow()) {
  const activeByOrg = new Set((state.outreachMessages || []).filter((item) => !["failed", "suppressed"].includes(item.status)).map((item) => item.organizationId));
  return (state.organizations || []).filter((org) => {
    const contact = (state.contacts || []).find((item) => item.organizationId === org.id && item.email);
    if (!contact || contactMarketingConsent(contact).granted) return false;
    const score = scoreOrganization(state, org);
    const decision = recommendedNext(state, org, now);
    const laneAllowed = ["warm-introduction", "review-warm-draft", "prepare-assessment", "review-draft"].includes(decision.nextActionKey);
    return laneAllowed && !score.blocked && !org.interested && !org.reviewRequested && !activeByOrg.has(org.id);
  });
}

export function outreachFunnelMetrics(state) {
  const messages = Array.isArray(state?.outreachMessages) ? state.outreachMessages : [];
  const events = Array.isArray(state?.outreachEvents) ? state.outreachEvents : [];
  const byStatus = Object.fromEntries(OUTREACH_STATUSES.map((status) => [status, messages.filter((message) => message.status === status).length]));
  const countEvent = (type) => events.filter((event) => event.type === type).length;
  const attribution = events.reduce((acc, event) => {
    const key = event.messageId || "unattributed";
    acc[key] = acc[key] || { messageId: event.messageId || "", organizationId: event.organizationId, replies: 0, bookings: 0, conversions: 0 };
    if (event.type === "reply") acc[key].replies += 1;
    if (event.type === "booking") acc[key].bookings += 1;
    if (event.type === "conversion") acc[key].conversions += 1;
    return acc;
  }, {});
  return {
    demoOnly: true,
    productionTotalsExcluded: true,
    sequences: new Set(messages.map((message) => message.organizationId)).size,
    messages: messages.length,
    byStatus,
    replies: countEvent("reply"),
    optouts: countEvent("optout"),
    bounces: countEvent("bounce"),
    complaints: countEvent("complaint"),
    bookings: countEvent("booking"),
    conversions: countEvent("conversion"),
    attribution: Object.values(attribution),
    note: "Demo-only simulated funnel; no live sends or production claims.",
  };
}

export function createSimulatedOutreachAdapters(options = {}) {
  const sent = new Map();
  const health = { ok: true, simulated: true };
  const mailHealth = options.mailHealth || health;
  let timeoutCount = 0;
  return {
    mail: {
      simulated: true,
      health: () => mailHealth,
      send(message, idempotencyKey) {
        if (sent.has(idempotencyKey)) return { ...sent.get(idempotencyKey).response, providerMessageId: sent.get(idempotencyKey).providerMessageId, idempotentReplay: true };
        const providerMessageId = `simmail_${shortHash({ idempotencyKey, recipient: message.recipient })}`;
        let response;
        let hiddenOutcome = "delivered";
        const scripted = Array.isArray(options.mailOutcomes) && options.mailOutcomes.length ? options.mailOutcomes[Math.min(timeoutCount, options.mailOutcomes.length - 1)] : null;
        timeoutCount += 1;
        if (scripted === "timeout" || (!scripted && options.mailOutcome === "timeout" && timeoutCount === 1)) {
          response = { outcome: "timeout", error: "simulated timeout before delivery confirmation" };
        } else if (scripted === "failed" || (!scripted && options.mailOutcome === "failed")) {
          response = { outcome: "failed", transient: options.transient !== false, error: options.failureReason || "simulated transient mail failure" };
          hiddenOutcome = "failed";
        } else {
          response = { outcome: "accepted", delivery: { outcome: "delivered" } };
        }
        if (response.outcome !== "failed" || response.transient === false) sent.set(idempotencyKey, { providerMessageId, response, hiddenOutcome });
        return { ...response, providerMessageId };
      },
      reconcile(providerMessageId) {
        const record = [...sent.values()].find((item) => item.providerMessageId === providerMessageId);
        if (!record) return { outcome: "unknown" };
        if (record.hiddenOutcome === "delivered") return { outcome: "delivered", providerMessageId };
        return { outcome: "failed", error: "simulated provider reconciliation failed" };
      },
    },
    booking: {
      simulated: true,
      health: () => options.bookingHealth || health,
      confirm: (event) => ({ id: `simbooking_${shortHash({ messageId: event.messageId, type: event.type })}`, simulated: true, localOnly: true, externalWrite: false }),
    },
    crm: {
      simulated: true,
      health: () => options.crmHealth || health,
      upsert: (record) => ({ id: `simcrm_${shortHash({ messageId: record.messageId, type: record.type })}`, simulated: true, localOnly: true, externalWrite: false }),
    },
    webhook: {
      simulated: true,
      health: () => options.webhookHealth || health,
      emit: (event) => ({ id: `simhook_${shortHash({ messageId: event.messageId, type: event.type })}`, simulated: true, localOnly: true, externalWrite: false, transmitted: false }),
    },
  };
}
