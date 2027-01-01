const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { privatePilotEnabled } = require("./zeroAiPolicy");
const { evidenceGateInput } = require("./prospectGate");
const qualification = require("../src/prospectQualification.mjs");
const { smtpConfig, verifySmtpTransport, sendSmtpMessage } = require("./smtpTransport");

const ACTIVATION_PHRASE = "I authorize supervised outreach delivery";
const SEND_CONFIRMATION = "send exact approved message";
const STOP_EVENTS = new Set(["reply", "optout", "bounce", "complaint", "booking", "conversion"]);

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function normalizeEmail(value) {
  return clean(value).toLowerCase();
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

function sha256(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function outreachSnapshot(message) {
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

function outreachApprovalHash(message) {
  return shortHash(outreachSnapshot(message));
}

function outreachIdempotencyKey(message) {
  return `outreach:${message.organizationId}:${message.step}:${outreachApprovalHash(message)}`;
}

function exactApprovedSnapshot(message) {
  return stableStringify(outreachSnapshot(message)) === stableStringify(message?.approvedSnapshot || {});
}

function consentFor(workspace, organizationId) {
  const contact = (workspace.contacts || []).find((item) => item.organizationId === organizationId);
  const nested = contact?.consent && typeof contact.consent === "object" ? contact.consent : {};
  return {
    contact,
    granted: contact?.marketingConsent === true || nested.marketing === true,
    basis: clean(contact?.consentBasis || nested.basis),
    capturedAt: clean(contact?.consentCapturedAt || nested.capturedAt),
  };
}

function verificationFor(workspace, config, nowMs = Date.now()) {
  const verification = workspace?.emailTransportVerification && typeof workspace.emailTransportVerification === "object" ? workspace.emailTransportVerification : null;
  if (!verification || verification.configHash !== config.configHash || normalizeEmail(verification.senderEmail) !== normalizeEmail(config.senderEmail)) return { fresh: false, verification };
  const verifiedMs = Date.parse(verification.verifiedAt || "");
  const fresh = Number.isFinite(verifiedMs) && nowMs - verifiedMs <= 24 * 3600000;
  return { fresh, verification };
}

function deliveryReadiness(workspace, env = process.env) {
  const enabled = env.MP_OUTREACH_DELIVERY_ENABLED === "1";
  const activation = env.MP_OUTREACH_DELIVERY_ACTIVATION === ACTIVATION_PHRASE;
  const killSwitch = env.MP_OUTREACH_KILL_SWITCH === "1";
  const senderEmail = normalizeEmail(env.MP_OUTREACH_SENDER_EMAIL || "");
  const senderName = clean(env.MP_OUTREACH_SENDER_NAME || "");
  const mockPath = clean(env.MP_OUTREACH_MOCK_OUTBOX_PATH || "");
  const fictionalPilot = privatePilotEnabled();
  const senderValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail);
  const senderFictional = /\.example$/i.test(senderEmail);
  const smtp = smtpConfig(env);
  const smtpSelected = smtp.enabled;
  const verification = verificationFor(workspace, smtp);
  const liveHostAllowed = smtp.loopbackOrPrivate || env.MP_OUTREACH_LIVE_TRANSPORT_ENABLED === "1";
  const adapter = smtpSelected ? "smtp" : mockPath ? "mock-local-file" : "none";
  const adapterReady = smtpSelected
    ? smtp.configured && verification.fresh && (!fictionalPilot || smtp.loopbackOrPrivate) && liveHostAllowed
    : Boolean(fictionalPilot && mockPath);
  const adapterDetail = smtpSelected
    ? !smtp.configured
      ? "SMTP transport is selected but host, port, sender or authentication configuration is incomplete."
      : fictionalPilot && !smtp.loopbackOrPrivate
        ? "Private pilot permits SMTP transport tests only against loopback/private isolated mail sinks."
        : !liveHostAllowed
          ? "Non-loopback SMTP requires the separate MP_OUTREACH_LIVE_TRANSPORT_ENABLED=1 control after future authorization."
          : verification.fresh
            ? `SMTP sender envelope verified for this exact server configuration at ${verification.verification.verifiedAt}; credentials are never stored.`
            : "SMTP is configured but sender verification is missing, stale or for different configuration; run transport verification first."
    : fictionalPilot
      ? mockPath
        ? "Mock local file adapter is configured for disposable verification; no external provider is called."
        : "No mock local outbox path configured; no delivery attempt can occur."
      : "No real provider adapter is enabled or verified.";
  const checks = [
    { id: "delivery-control-enabled", status: enabled ? "pass" : "blocked", detail: enabled ? "Separate server delivery control is explicitly enabled." : "Delivery control is default-off; MP_OUTREACH_DELIVERY_ENABLED is not exactly 1." },
    { id: "activation-phrase", status: activation ? "pass" : "blocked", detail: activation ? "Exact written activation phrase is present in server configuration." : "Exact written activation phrase is absent; approval alone never activates delivery." },
    { id: "sender-configuration", status: senderValid && senderName ? "pass" : "blocked", detail: senderValid && senderName ? "Sender identity is configured without exposing credentials." : "Sender name and valid sender email are not configured." },
    { id: "fictional-private-pilot-sender", status: !fictionalPilot || senderValid ? "pass" : "blocked", detail: fictionalPilot ? (senderFictional ? "Fictional .example sender is valid for isolated mock delivery tests." : "Real intended sender is valid for draft/review readiness only; private-pilot delivery still requires fictional .example sender and remains blocked.") : "Non-pilot sender policy requires separate live verification." },
    { id: "private-pilot-delivery-sender", status: !fictionalPilot || senderFictional ? "pass" : "blocked", detail: fictionalPilot ? (senderFictional ? "Delivery sender remains fictional .example in the isolated private pilot." : "The real intended sender is review-only in private pilot; delivery remains blocked unless a future separately authorized live mode is configured.") : "Delivery sender policy requires separate live verification." },
    { id: "delivery-adapter", status: adapterReady ? "pass" : "blocked", detail: adapterDetail },
    { id: "unsubscribe-handling", status: "pass", detail: "Approved copy must retain reply-no-or-unsubscribe instructions; reply/opt-out/bounce/booking events stop future steps before dispatch." },
    { id: "automatic-send", status: "pass", detail: "No startup job, schedule or activation hook sends; only a separate deliberate POST can attempt delivery." },
    { id: "kill-switch", status: killSwitch ? "blocked" : "pass", detail: killSwitch ? "MP_OUTREACH_KILL_SWITCH=1 blocks every delivery attempt immediately." : "No server kill switch is active." },
  ];
  return {
    enabled,
    activationComplete: activation,
    adapter,
    fictionalPilot,
    deliverable: checks.every((check) => check.status === "pass"),
    checks,
    redacted: true,
    requiredActivationPhrase: ACTIVATION_PHRASE,
    requiredSendConfirmation: SEND_CONFIRMATION,
    externalDeliveryImplemented: true,
    externalDeliveryPermittedInCurrentMode: !fictionalPilot && env.MP_OUTREACH_LIVE_TRANSPORT_ENABLED === "1",
    adapterCapability: smtpSelected ? "production-capable-smtp-disabled-unless-verified-and-authorized" : mockPath ? "isolated-mock-file" : "none",
    killSwitchActive: killSwitch,
    sender: {
      email: senderEmail,
      name: senderName,
      configured: senderValid && Boolean(senderName),
      reviewReady: senderValid && Boolean(senderName),
      fictionalExampleSender: senderFictional,
      readiness: senderValid && senderName ? (smtpSelected ? "identity-configured-transport-selected-verification-required" : "identity-configured-no-transport-configured") : "sender-identity-incomplete",
      credentialExposed: false,
    },
    smtpTransportImplemented: true,
    smtpConfigured: smtpSelected && smtp.configured,
    smtpVerified: smtpSelected && verification.fresh,
    smtpLoopbackOrPrivateOnly: fictionalPilot,
    liveTransportEnabled: env.MP_OUTREACH_LIVE_TRANSPORT_ENABLED === "1",
  };
}

async function verifyTransport(workspace, env = process.env, now = new Date().toISOString()) {
  // Sender verification is explicitly non-sending: EHLO/STARTTLS/AUTH plus MAIL FROM/RSET only,
  // never RCPT/DATA. Delivery controls and the kill switch therefore remain independent.
  const config = smtpConfig(env);
  if (!config.enabled || !config.configured) return { ok: false, status: 422, reason: "smtp-configuration-incomplete" };
  if (privatePilotEnabled() && !config.loopbackOrPrivate) return { ok: false, status: 422, reason: "private-pilot-smtp-requires-loopback-or-private-sink" };
  if (!config.loopbackOrPrivate && env.MP_OUTREACH_LIVE_TRANSPORT_ENABLED !== "1") return { ok: false, status: 403, reason: "live-smtp-transport-requires-separate-enablement" };
  try {
    const result = await verifySmtpTransport(config);
    workspace.emailTransportVerification = {
      adapter: "smtp",
      configHash: config.configHash,
      senderEmail: normalizeEmail(config.senderEmail),
      senderName: clean(config.senderName),
      hostClass: config.loopbackOrPrivate ? "loopback-or-private-test-sink" : "external-unverified-live-host",
      verifiedAt: now,
      externalDeliveryApproved: false,
      credentialStored: false,
      verificationMode: "non-sending-sender-envelope",
    };
    return { ok: true, status: 200, verification: workspace.emailTransportVerification, serverResponse: result.response };
  } catch (error) {
    workspace.emailTransportVerification = {
      adapter: "smtp",
      configHash: config.configHash,
      senderEmail: normalizeEmail(config.senderEmail),
      verifiedAt: "",
      lastFailureAt: now,
      lastFailureReason: clean(error.message).replace(/password|token|secret/gi, "[redacted]").slice(0, 180),
      credentialStored: false,
    };
    return { ok: false, status: 502, reason: "smtp-sender-verification-failed", detail: workspace.emailTransportVerification.lastFailureReason };
  }
}

function validateDeliveryTarget(workspace, message, now = new Date().toISOString()) {
  if (!message || !message.id) return { ok: false, status: 404, reason: "message-not-found" };
  if (message.status !== "approved") return { ok: false, status: 409, reason: "message-not-approved-only" };
  if (!message.approvalValid || !message.approvalId) return { ok: false, status: 409, reason: "approval-invalid-or-missing" };
  const approval = (workspace.approvals || []).find((item) => item.id === message.approvalId);
  if (!approval) return { ok: false, status: 409, reason: "approval-record-missing" };
  const currentHash = outreachApprovalHash(message);
  if (currentHash !== message.approvalHash || currentHash !== approval.approvalHash || !exactApprovedSnapshot(message)) return { ok: false, status: 409, reason: "content-changed-after-approval" };
  if (message.idempotencyKey !== outreachIdempotencyKey(message)) return { ok: false, status: 409, reason: "stale-idempotency-key" };
  const org = (workspace.organizations || []).find((item) => item.id === message.organizationId);
  if (!org) return { ok: false, status: 404, reason: "organization-not-found" };
  const consent = consentFor(workspace, message.organizationId);
  if (!consent.granted || !consent.basis || !consent.capturedAt) return { ok: false, status: 422, reason: "documented-marketing-consent-missing" };
  if (workspace.paused || org.researchHold) return { ok: false, status: 409, reason: workspace.paused ? "workspace-paused" : "research-hold" };
  if (org.interested || org.reviewRequested) return { ok: false, status: 409, reason: "reply-or-booking-stop" };
  if (["suppressed", "rejected", "booked", "converted"].includes(org.status)) return { ok: false, status: 409, reason: `organization-${org.status}` };
  const stop = (workspace.outreachEvents || []).find((event) => event.organizationId === message.organizationId && STOP_EVENTS.has(event.type));
  if (stop) return { ok: false, status: 409, reason: `${stop.type}-stop` };
  const domain = clean(org.domain || org.website).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  const contactEmails = consent.contact ? [normalizeEmail(consent.contact.email)] : [];
  const suppressed = org.status === "suppressed" || (workspace.suppressions || []).some((item) =>
    (item.domain && clean(item.domain).toLowerCase() === domain)
    || (item.email && contactEmails.includes(normalizeEmail(item.email)))
    || (item.email && normalizeEmail(item.email) === normalizeEmail(message.recipient))
  );
  if (suppressed) return { ok: false, status: 409, reason: "suppressed-or-unsubscribed" };
  const gate = qualification.decideProspectNext(evidenceGateInput(workspace, org, now));
  if (!["warm-introduction", "prepare-assessment", "review-warm-draft", "review-draft"].includes(gate.nextActionKey)) return { ok: false, status: 422, reason: `evidence-gate-${gate.nextActionKey || "insufficient"}` };
  const due = Date.parse(message.scheduledFor || "");
  const nowMs = Date.parse(now);
  if (!Number.isFinite(due) || due > nowMs) return { ok: false, status: 409, reason: "not-due" };
  if (nowMs - due > 14 * 86400000) return { ok: false, status: 409, reason: "stale-approved-step-requires-review" };
  const priorStep = message.step === 5 ? 1 : message.step === 12 ? 5 : null;
  if (priorStep) {
    const prior = (workspace.outreachMessages || []).find((item) => item.organizationId === message.organizationId && item.step === priorStep);
    if (!prior || prior.status !== "delivered") return { ok: false, status: 409, reason: "prior-confirmed-delivery-missing" };
  }
  if ((workspace.outbox || []).some((entry) => entry.idempotencyKey === message.idempotencyKey && !["failed", "suppressed"].includes(entry.status))) return { ok: false, status: 409, reason: "already-queued-idempotent" };
  if ((workspace.deliveryLog || []).some((entry) => entry.idempotencyKey === message.idempotencyKey && entry.status === "delivered")) return { ok: false, status: 409, reason: "already-delivered-idempotent" };
  if ((message.attempts || 0) >= (message.maxAttempts || 2)) return { ok: false, status: 409, reason: "attempt-limit" };
  if (!/reply [“"]?no|unsubscribe/i.test(message.body || "")) return { ok: false, status: 422, reason: "unsubscribe-instructions-missing" };
  return { ok: true, org, consent };
}

async function deliverApprovedMessage(workspace, input = {}, env = process.env, now = new Date().toISOString()) {
  const readiness = deliveryReadiness(workspace, env);
  if (!readiness.deliverable) return { ok: false, status: 403, reason: "delivery-controls-blocked", readiness };
  if (clean(input.confirmation) !== SEND_CONFIRMATION) return { ok: false, status: 400, reason: "separate-deliberate-send-confirmation-required", readiness };
  const message = (workspace.outreachMessages || []).find((item) => item.id === clean(input.messageId));
  const target = validateDeliveryTarget(workspace, message, now);
  if (!target.ok) return { ...target, readiness };
  if (normalizeEmail(env.MP_OUTREACH_SENDER_EMAIL) !== normalizeEmail(message.sender)) return { ok: false, status: 409, reason: "configured-sender-mismatch", readiness };
  if (clean(input.approvalHash) !== message.approvalHash) return { ok: false, status: 409, reason: "approval-hash-mismatch", readiness };
  if (normalizeEmail(input.recipient) !== normalizeEmail(message.recipient) || clean(input.subject) !== clean(message.subject) || clean(input.body) !== clean(message.body)) {
    return { ok: false, status: 409, reason: "operator-confirmed-copy-mismatch", readiness };
  }
  if (privatePilotEnabled() && (!/\.example$/i.test(message.recipient) || !/\.example$/i.test(message.sender))) {
    return { ok: false, status: 422, reason: "private-pilot-requires-example-addresses", readiness };
  }
  const smtp = smtpConfig(env);
  const smtpSelected = smtp.enabled;
  let envelope = null;
  let adapter = "mock-local-file";
  let externalDelivery = false;
  let providerMessageId = "";
  let providerResponse = "";
  if (smtpSelected) {
    try {
      const sent = await sendSmtpMessage(smtp, message);
      adapter = smtp.loopbackOrPrivate ? "smtp-loopback-sink" : "smtp";
      externalDelivery = !smtp.loopbackOrPrivate && !privatePilotEnabled();
      providerMessageId = sent.providerMessageId;
      providerResponse = sent.response;
    } catch (error) {
      message.attempts = (message.attempts || 0) + 1;
      message.status = "failed";
      message.updatedAt = now;
      return { ok: false, status: 502, reason: "smtp-send-failed", detail: clean(error.message).replace(/password|token|secret/gi, "[redacted]").slice(0, 180), readiness };
    }
  } else {
    const mockPath = clean(env.MP_OUTREACH_MOCK_OUTBOX_PATH || "");
    if (!mockPath) return { ok: false, status: 403, reason: "mock-adapter-missing", readiness };
    const resolved = path.resolve(mockPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    envelope = {
      id: `mock_${crypto.randomBytes(8).toString("hex")}`,
      at: now,
      simulated: true,
      externalDelivery: false,
      recipient: normalizeEmail(message.recipient),
      sender: normalizeEmail(message.sender),
      subject: clean(message.subject),
      body: clean(message.body),
      idempotencyKey: message.idempotencyKey,
    };
    fs.appendFileSync(resolved, `${JSON.stringify(envelope)}\n`);
  }
  message.status = "delivered";
  message.deliveredAt = now;
  message.deliveryMode = adapter;
  message.externalDelivery = externalDelivery;
  message.providerMessageId = providerMessageId || message.providerMessageId || "";
  message.attempts = (message.attempts || 0) + 1;
  message.updatedAt = now;
  workspace.deliveryLog = Array.isArray(workspace.deliveryLog) ? workspace.deliveryLog : [];
  const logEntry = {
    id: `dlv_${crypto.randomBytes(8).toString("hex")}`,
    messageId: message.id,
    organizationId: message.organizationId,
    status: "delivered",
    adapter,
    simulated: !externalDelivery,
    externalDelivery,
    recipientHash: sha256(normalizeEmail(message.recipient)),
    subjectHash: sha256(clean(message.subject)),
    bodyHash: sha256(clean(message.body)),
    approvalHash: message.approvalHash,
    idempotencyKey: message.idempotencyKey,
    consentBasisHash: sha256(target.consent.basis),
    at: now,
  };
  workspace.deliveryLog.unshift(logEntry);
  workspace.outreachAudit = Array.isArray(workspace.outreachAudit) ? workspace.outreachAudit : [];
  workspace.outreachAudit.unshift({
    id: `audit_${crypto.randomBytes(8).toString("hex")}`,
    messageId: message.id,
    organizationId: message.organizationId,
    type: "supervised-delivery-completed",
    detail: `Separate deliberate operator action accepted by the ${adapter} adapter after consent, suppression, exact-copy, stop-event, timing and idempotency rechecks; ${externalDelivery ? "external transport was used" : "no external delivery occurred"}${providerResponse ? "; server response redacted" : ""}`,
    simulated: !externalDelivery,
    at: now,
  });
  return { ok: true, status: 200, message, logEntry, readiness };
}

module.exports = {
  ACTIVATION_PHRASE,
  SEND_CONFIRMATION,
  deliveryReadiness,
  validateDeliveryTarget,
  deliverApprovedMessage,
  verifyTransport,
  outreachApprovalHash,
  outreachSnapshot,
  outreachIdempotencyKey,
};
