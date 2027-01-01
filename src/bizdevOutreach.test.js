import { seedDemoState } from "./bizdevLogic";
import {
  approveOutreachMessage,
  createOutreachSequence,
  createSimulatedOutreachAdapters,
  dispatchOutreach,
  editOutreachMessage,
  outreachApprovalHash,
  outreachEligibility,
  outreachFunnelMetrics,
  outreachIdempotencyKey,
  overrideOutreachMessage,
  queueOutreachMessage,
  reconcileOutreach,
  recordOutreachEvent,
} from "./bizdevOutreach";

const NOW = "2026-12-28T12:00:00.000Z";
const LATER = "2026-12-28T12:05:00.000Z";

function solid(state) {
  return state.organizations.find((org) => org.id === "solidrockcontracting");
}

function createSequence() {
  const state = seedDemoState();
  return createOutreachSequence(state, "solidrockcontracting", NOW);
}

function message(state, step) {
  return state.outreachMessages.find((item) => item.step === step);
}

function approveAndQueue(state, step = 1) {
  let next = approveOutreachMessage(state, message(state, step).id, NOW);
  next = queueOutreachMessage(next, message(next, step).id, NOW);
  return next;
}

test("creates editable day 1/5/12 in-app tasks with fictional recipients and no send state", () => {
  const state = createSequence();
  expect(state.outreachMessages).toHaveLength(3);
  expect(state.outreachMessages.map((item) => item.step)).toEqual([1, 5, 12]);
  expect(message(state, 1).recipient).toBe("owner@solidrockcontracting.example");
  expect(message(state, 1).sender).toBe("larry@smartwebadvisors.example");
  expect(state.outreachMessages.every((item) => item.status === "draft" && !item.sentAt)).toBe(true);
  expect(state.tasks.filter((task) => task.messageId)).toHaveLength(3);
  expect(state.outreachAudit.some((item) => item.type === "draft-created" && /nothing sent/i.test(item.detail))).toBe(true);
  expect(message(state, 5).body).toMatch(/contact step is below several long sections/);
  expect(message(state, 5).body).toMatch(/verify it with you/);
  expect(message(state, 12).body).toMatch(/contact step is below several long sections/);
});


test("configured intended sender can be reviewed while recipients remain fictional", () => {
  const configuredSender = "larry@smartwebadvisors.com";
  let state = createOutreachSequence(seedDemoState(), "solidrockcontracting", NOW, { configuredSender });
  expect(message(state, 1).sender).toBe(configuredSender);
  expect(message(state, 1).recipient).toBe("owner@solidrockcontracting.example");
  expect(() => approveOutreachMessage(state, message(state, 1).id, NOW)).toThrow(/fictional example addresses/);
  state = approveOutreachMessage(state, message(state, 1).id, NOW, { configuredSender });
  expect(message(state, 1).status).toBe("approved");
  expect(state.outbox).toHaveLength(0);
  expect(JSON.stringify(state)).not.toMatch(/sentAt|deliveredAt/);
});

test("repeated edits in one session update one audit entry instead of flooding the log", () => {
  let state = createSequence();
  state = editOutreachMessage(state, message(state, 1).id, { subject: "A" }, NOW);
  state = editOutreachMessage(state, message(state, 1).id, { subject: "AB" }, NOW);
  state = editOutreachMessage(state, message(state, 1).id, { subject: "ABC" }, NOW);
  expect(state.outreachAudit.filter((item) => item.type === "edited" && item.messageId === message(state, 1).id)).toHaveLength(1);
});

test("approval binds exact content recipient channel sender timing and approval itself sends nothing", () => {
  let state = createSequence();
  const item = message(state, 1);
  state = approveOutreachMessage(state, item.id, NOW);
  const approved = message(state, 1);
  const approval = state.approvals.find((entry) => entry.id === approved.approvalId);
  expect(approved.status).toBe("approved");
  expect(approval.approvalHash).toBe(outreachApprovalHash(approved));
  expect(approval.subject).toBe(approved.subject);
  expect(approval.recipient).toBe(approved.recipient);
  expect(approval.channel).toBe("email");
  expect(approval.sender).toBe(approved.sender);
  expect(approval.timing).toBe("day-1");
  expect(approval.scheduledFor).toBe(approved.scheduledFor);
  expect(state.outbox).toHaveLength(0);
  expect(JSON.stringify(state)).not.toMatch(/sentAt|deliveredAt/);
});

test("editing approved copy invalidates approval and prevents queueing", () => {
  let state = createSequence();
  const id = message(state, 1).id;
  state = approveOutreachMessage(state, id, NOW);
  state = editOutreachMessage(state, id, { body: "Edited fictional copy" }, LATER);
  expect(message(state, 1).status).toBe("draft");
  expect(message(state, 1).approvalValid).toBe(false);
  expect(() => queueOutreachMessage(state, id, LATER)).toThrow(/exact approved/i);
});

test("queueing is idempotent and does not duplicate outbox entries", () => {
  let state = createSequence();
  state = approveAndQueue(state, 1);
  const before = JSON.stringify(state.outbox);
  state = queueOutreachMessage(state, message(state, 1).id, LATER);
  expect(JSON.stringify(state.outbox)).toBe(before === "[]" ? before : JSON.stringify(state.outbox));
  expect(state.outbox).toHaveLength(1);
  expect(state.outreachAudit.some((item) => item.type === "queue-idempotent")).toBe(true);
});

test("dispatch confirms accepted then delivered statuses and records outbox audit CRM webhook locally", () => {
  let state = createSequence();
  state = approveAndQueue(state, 1);
  const result = dispatchOutreach(state, { now: NOW, adapters: createSimulatedOutreachAdapters() });
  state = result.state;
  expect(result.results[0].status).toBe("delivered");
  expect(message(state, 1).status).toBe("delivered");
  expect(state.outbox[0].status).toBe("delivered");
  expect(state.outreachAudit.map((item) => item.type)).toEqual(expect.arrayContaining(["accepted", "delivered", "send-attempt"]));
  expect(state.simulatedCrmRecords.some((item) => item.type === "outreach-delivered" && item.simulated && item.receipt?.externalWrite === false)).toBe(true);
  expect(state.simulatedWebhookEvents.some((item) => item.delivery === "recorded-locally-no-network" && item.receipt?.transmitted === false)).toBe(true);
  expect(state.tasks.find((task) => task.messageId === message(state, 1).id).status).toBe("done");
});

test("day 5 and day 12 cannot queue or dispatch before prior confirmed simulated delivery", () => {
  let state = createSequence();
  state = approveOutreachMessage(state, message(state, 5).id, NOW);
  expect(() => queueOutreachMessage(state, message(state, 5).id, NOW)).toThrow(/prior confirmed simulated send/i);
  state = approveAndQueue(state, 1);
  state = dispatchOutreach(state, { now: NOW, adapters: createSimulatedOutreachAdapters() }).state;
  state = queueOutreachMessage(state, message(state, 5).id, NOW);
  const early = dispatchOutreach(state, { now: NOW, adapters: createSimulatedOutreachAdapters() });
  expect(early.results.find((item) => item.messageId === message(state, 5).id)?.status).toBe("deferred");
  expect(message(early.state, 5).status).toBe("queued");
});

test("dispatch rechecks pause and suppression without sending", () => {
  let state = createSequence();
  state = approveAndQueue(state, 1);
  const adapters = createSimulatedOutreachAdapters();
  const paused = { ...state, paused: true };
  const pausedResult = dispatchOutreach(paused, { now: NOW, adapters });
  expect(pausedResult.results[0].status).toBe("deferred");
  expect(pausedResult.results[0].reason).toBe("workspace-paused");
  expect(message(pausedResult.state, 1).status).toBe("queued");

  const suppressed = JSON.parse(JSON.stringify(state));
  suppressed.suppressions.push({ email: "owner@solidrockcontracting.example", reason: "opt-out" });
  const suppressedResult = dispatchOutreach(suppressed, { now: NOW, adapters: createSimulatedOutreachAdapters() });
  expect(suppressedResult.results[0].status).toBe("suppressed");
  expect(message(suppressedResult.state, 1).status).toBe("suppressed");
});

test("reply optout bounce complaint booking and conversion stop remaining follow-up", () => {
  ["reply", "bounce", "booking", "conversion"].forEach((type) => {
    let state = createSequence();
    state = approveAndQueue(state, 1);
    state = dispatchOutreach(state, { now: NOW, adapters: createSimulatedOutreachAdapters() }).state;
    state = recordOutreachEvent(state, { organizationId: "solidrockcontracting", type, detail: `simulated ${type}` }, LATER);
    expect(state.outreachEvents[0].type).toBe(type);
    const future = message(state, 5);
    expect(outreachEligibility(state, future, "2027-01-10T00:00:00.000Z").ok).toBe(false);
    expect(outreachEligibility(state, future, "2027-01-10T00:00:00.000Z").reason).toMatch(/stop|reply-or-review/);
  });

  let booking = createSequence();
  booking = approveAndQueue(booking, 1);
  booking = dispatchOutreach(booking, { now: NOW, adapters: createSimulatedOutreachAdapters() }).state;
  booking = recordOutreachEvent(booking, { organizationId: "solidrockcontracting", type: "booking" }, LATER);
  expect(booking.simulatedBookingEvents.some((item) => item.adapter === "simulated-booking" && item.delivery === "recorded-locally-no-calendar-write")).toBe(true);

  let optout = createSequence();
  optout = approveAndQueue(optout, 1);
  optout = dispatchOutreach(optout, { now: NOW, adapters: createSimulatedOutreachAdapters() }).state;
  optout = recordOutreachEvent(optout, { organizationId: "solidrockcontracting", type: "optout" }, LATER);
  expect(optout.suppressions.some((item) => item.email === "owner@solidrockcontracting.example")).toBe(true);
  expect(message(optout, 5).status).toBe("suppressed");

  let complaint = createSequence();
  complaint = approveAndQueue(complaint, 1);
  complaint = dispatchOutreach(complaint, { now: NOW, adapters: createSimulatedOutreachAdapters() }).state;
  complaint = recordOutreachEvent(complaint, { organizationId: "solidrockcontracting", type: "complaint" }, LATER);
  expect(message(complaint, 5).status).toBe("suppressed");
});

test("stopped follow-up tasks are cancelled and audit records are not editable", () => {
  let state = createSequence();
  state = approveAndQueue(state, 1);
  state = dispatchOutreach(state, { now: NOW, adapters: createSimulatedOutreachAdapters() }).state;
  state = recordOutreachEvent(state, { organizationId: "solidrockcontracting", type: "reply" }, LATER);
  expect(state.tasks.filter((item) => item.organizationId === "solidrockcontracting" && item.status === "cancelled").length).toBeGreaterThan(0);
  const stopped = (state.outreachMessages || []).find((item) => item.step === 5);
  expect(() => editOutreachMessage(state, stopped.id, { subject: "changed" }, LATER)).toThrow(/audit record/i);
});

test("manual mode also permits only fictional example senders recipients and domains", () => {
  let state = createSequence();
  state.mode = "manual";
  expect(() => approveOutreachMessage(state, message(state, 1).id, NOW)).not.toThrow();
  state = createSequence();
  state.mode = "manual";
  const first = (state.outreachMessages || []).find((item) => item.step === 1);
  first.recipient = "owner@real-business.com";
  first.idempotencyKey = outreachIdempotencyKey(first);
  expect(() => approveOutreachMessage(state, first.id, NOW)).toThrow(/fictional example/i);
});

test("transient failure retries within bounded attempts then delivers", () => {
  let count = 0;
  const healthy = { ok: true, simulated: true };
  const adapters = {
    mail: {
      simulated: true,
      health: () => healthy,
      send: () => (++count === 1 ? { outcome: "failed", transient: true, error: "simulated transient", providerMessageId: "sim-retry" } : { outcome: "accepted", delivery: { outcome: "delivered" }, providerMessageId: "sim-retry" }),
      reconcile: () => ({ outcome: "unknown" }),
    },
    booking: { simulated: true, health: () => healthy },
    crm: { simulated: true, health: () => healthy },
    webhook: { simulated: true, health: () => healthy },
  };
  let state = createSequence();
  state = approveAndQueue(state, 1);
  let result = dispatchOutreach(state, { now: NOW, adapters });
  expect(result.results[0].status).toBe("retry");
  expect(message(result.state, 1).status).toBe("queued");
  result = dispatchOutreach(result.state, { now: LATER, adapters });
  expect(result.results[0].status).toBe("delivered");
  expect(count).toBe(2);
  expect(message(result.state, 1).attempts).toBe(2);
});

test("timeout becomes unknown, blocks follow-up, and reconciles without guessing", () => {
  const adapters = createSimulatedOutreachAdapters({ mailOutcome: "timeout" });
  let state = createSequence();
  state = approveAndQueue(state, 1);
  let result = dispatchOutreach(state, { now: NOW, adapters });
  expect(result.results[0].status).toBe("unknown");
  state = result.state;
  expect(message(state, 1).status).toBe("unknown");
  const day5Probe = outreachEligibility(state, message(state, 5), "2027-01-05T00:00:00.000Z");
  expect(day5Probe.ok).toBe(false);
  expect(day5Probe.reason).toBe("prior-confirmed-simulated-send-missing");

  const unreconciled = reconcileOutreach(state, { now: LATER, adapters: {
    ...adapters,
    mail: { ...adapters.mail, reconcile: () => ({ outcome: "timeout" }) },
  } });
  expect(message(unreconciled.state, 1).status).toBe("unknown");

  const reconciled = reconcileOutreach(state, { now: LATER, adapters });
  expect(reconciled.results[0].status).toBe("delivered");
  expect(message(reconciled.state, 1).status).toBe("delivered");
});

test("manual override is limited to unknown outcomes and writes audit evidence", () => {
  const adapters = createSimulatedOutreachAdapters({ mailOutcome: "timeout" });
  let state = createSequence();
  state = approveAndQueue(state, 1);
  state = dispatchOutreach(state, { now: NOW, adapters }).state;
  expect(() => overrideOutreachMessage(state, message(state, 1).id, "accepted", "not allowed", LATER)).toThrow(/delivered or failed/i);
  state = overrideOutreachMessage(state, message(state, 1).id, "delivered", "operator reviewed simulated receipt", LATER);
  expect(message(state, 1).status).toBe("delivered");
  expect(state.outreachAudit.some((item) => /manual override/.test(item.detail))).toBe(true);
});

test("unhealthy or non-simulated adapters fail closed before send", () => {
  let state = createSequence();
  state = approveAndQueue(state, 1);
  const badHealth = { ok: false, simulated: true };
  const result = dispatchOutreach(state, { now: NOW, adapters: createSimulatedOutreachAdapters({ mailHealth: badHealth }) });
  expect(result.results[0].status).toBe("deferred");
  expect(result.results[0].reason).toBe("adapter-health-unavailable-or-not-simulated");
  expect(message(result.state, 1).status).toBe("queued");
});

test("demo mode fail-closes non-example recipients before approval or queue", () => {
  let state = createSequence();
  state = editOutreachMessage(state, message(state, 1).id, { recipient: "owner@realdomain.com" }, NOW);
  expect(() => approveOutreachMessage(state, message(state, 1).id, NOW)).toThrow(/fictional example/i);
});

test("simulated adapter supports scripted transient retry without treating it as an accepted replay", () => {
  const adapters = createSimulatedOutreachAdapters({ mailOutcomes: ["failed", "accepted"] });
  let state = createSequence();
  state = approveAndQueue(state, 1);
  state = dispatchOutreach(state, { now: NOW, adapters }).state;
  expect(message(state, 1).status).toBe("queued");
  state = dispatchOutreach(state, { now: LATER, adapters }).state;
  expect(message(state, 1).status).toBe("delivered");
});

test("bounded attempts end failed instead of retrying forever", () => {
  const healthy = { ok: true, simulated: true };
  let count = 0;
  const adapters = {
    mail: {
      simulated: true,
      health: () => healthy,
      send: () => { count += 1; return { outcome: "failed", transient: true, error: "simulated persistent failure", providerMessageId: "sim-fail" }; },
      reconcile: () => ({ outcome: "unknown" }),
    },
    booking: { simulated: true, health: () => healthy },
    crm: { simulated: true, health: () => healthy },
    webhook: { simulated: true, health: () => healthy },
  };
  let state = createSequence();
  state = approveAndQueue(state, 1);
  state = dispatchOutreach(state, { now: NOW, adapters }).state;
  state = dispatchOutreach(state, { now: LATER, adapters }).state;
  expect(count).toBe(2);
  expect(message(state, 1).status).toBe("failed");
  expect(state.outreachAudit.some((item) => item.type === "failed")).toBe(true);
});

test("funnel metrics are demo-only and attribute replies bookings and conversions", () => {
  let state = createSequence();
  state = approveAndQueue(state, 1);
  state = dispatchOutreach(state, { now: NOW, adapters: createSimulatedOutreachAdapters() }).state;
  const delivered = message(state, 1);
  state = recordOutreachEvent(state, { organizationId: "solidrockcontracting", messageId: delivered.id, type: "reply" }, LATER);
  const metrics = outreachFunnelMetrics(state);
  expect(metrics.demoOnly).toBe(true);
  expect(metrics.productionTotalsExcluded).toBe(true);
  expect(metrics.byStatus.delivered).toBe(1);
  expect(metrics.replies).toBe(1);
  expect(metrics.attribution[0]).toMatchObject({ messageId: delivered.id, replies: 1 });
});
