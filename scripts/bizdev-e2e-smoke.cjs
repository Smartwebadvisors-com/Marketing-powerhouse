#!/usr/bin/env node
/* Repeatable fictional-only offline end-to-end smoke test. No server, network, live provider or inference is used. */
process.env.NODE_ENV = process.env.NODE_ENV || "test";
const fs = require("fs");
const path = require("path");
const babel = require("@babel/core");

function load(file) {
  const code = babel.transformFileSync(file, {
    presets: [require.resolve("babel-preset-react-app")],
    babelrc: false,
    configFile: false,
  }).code;
  const mod = { exports: {} };
  new Function("require", "module", "exports", code)((spec) => spec.startsWith(".") ? load(require.resolve(path.resolve(path.dirname(file), spec))) : require(spec), mod, mod.exports);
  return mod.exports;
}

const root = path.join(__dirname, "..");
const logic = load(path.join(root, "src/bizdevLogic.js"));
const outreach = load(path.join(root, "src/bizdevOutreach.js"));
const workflow = load(path.join(root, "src/bizdevWorkflow.js"));
const fleet = load(path.join(root, "src/fleetIntelligence.js"));

const failures = [];
function check(name, condition, detail = "") {
  if (!condition) failures.push(`${name}: ${detail || "failed"}`);
  console.log(`${condition ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
function throwsMatching(fn, pattern) {
  try { fn(); } catch (error) { return pattern.test(error.message); }
  return false;
}
function msg(state, step) {
  return state.outreachMessages.find((item) => item.step === step);
}

const NOW = "2026-02-01T12:00:00.000Z";
let state = logic.seedDemoState();

const healthyRouting = fleet.simulateFleetRouting(fleet.fictionalFleetStatusFixture("healthy", NOW), ["a", "b", "c", "d"].map((id) => ({ id, type: "research" })), { now: NOW, parallelism: 2, retryLimit: 1, timeoutMs: 1200 });
check("healthy fleet routing is bounded and simulated", healthyRouting.status === "success" && healthyRouting.parallelism <= 2 && healthyRouting.externalCalls === 0 && healthyRouting.externalRouting === false, `${healthyRouting.results.length} results`);
const degradedRouting = fleet.simulateFleetRouting(fleet.fictionalFleetStatusFixture("degraded", NOW), ["a", "b", "c", "d", "e", "f"].map((id, index) => ({ id, type: "research", outcomeSequence: index % 3 === 0 ? ["timeout", "success"] : index % 3 === 1 ? ["failure"] : ["success"] })), { now: NOW, parallelism: 3, retryLimit: 1, timeoutMs: 1200 });
check("degraded fleet routing handles retries partial failure and fallback", degradedRouting.results.some((item) => item.retriesUsed > 0) && degradedRouting.results.some((item) => item.status === "failed") && degradedRouting.externalCalls === 0, degradedRouting.status);
const offlineRouting = fleet.simulateFleetRouting(fleet.fictionalFleetStatusFixture("offline", NOW), ["a", "b"].map((id) => ({ id, type: "research" })), { now: NOW, parallelism: 2, retryLimit: 1, timeoutMs: 1200 });
check("offline fleet routing is deterministic fallback only", offlineRouting.status === "offline-fallback" && offlineRouting.results.every((item) => item.status === "offline-fallback" && item.externalCalls === 0), offlineRouting.status);
const fleetRun = fleet.runFleetDiscovery(state, { now: NOW, scenario: "healthy", mode: "manual", runKey: "smoke-fleet-manual" });
check("manual fleet discovery persists run and candidate review state", fleetRun.run.candidatesSeen > 0 && state.fleetCandidates.length === fleetRun.run.candidatesEvaluated && state.fleetDiscoveryRuns.length === 1, `${fleetRun.run.candidatesSeen} candidates`);
check("fleet daily cap is enforced", fleetRun.run.candidatesSeen <= state.fleetDiscoveryAutomation.dailyCap, `${fleetRun.run.candidatesSeen}/${state.fleetDiscoveryAutomation.dailyCap}`);
const restartDuplicate = fleet.runFleetDiscovery(state, { now: NOW, scenario: "healthy", mode: "manual", runKey: "smoke-fleet-manual" });
check("restart-shaped duplicate fleet run is skipped", restartDuplicate.skipped === true && restartDuplicate.reason === "restart-duplicate" && state.fleetDiscoveryRuns.length === 1, restartDuplicate.reason || "not skipped");
const dashboard = fleet.fleetDailyDashboard(state, NOW);
check("fleet dashboard separates review research skipped and suppressed", dashboard.newCount > 0 && dashboard.suppressedCount > 0 && /not verified interest or sales qualification/.test(dashboard.qualificationNote), `${dashboard.newCount} new/${dashboard.suppressedCount} suppressed`);
const fleetCedar = state.fleetCandidates.find((item) => item.key === "cedarmountainplumbing");
fleet.approveFleetCandidate(state, fleetCedar.key, NOW);
const fleetImport = fleet.importApprovedFleetCandidates(state, [fleetCedar.key], NOW);
const fleetLead = state.organizations.find((org) => org.name === "Cedar Mountain Plumbing");
check("explicit approval imports fictional fleet candidate once", fleetImport.imported.length === 1 && Boolean(fleetLead) && fleetImport.skipped.length === 0, `${fleetImport.imported.length} imported`);
check("fleet import deduplicates and does not import suppressed rows", fleetImport.imported.every((item) => item.key === fleetCedar.key) && !fleetImport.imported.some((item) => /maple/.test(item.key)), "suppression enforced");
const fleetEvidence = state.evidence.filter((item) => item.organizationId === fleetLead.id);
const fleetReview = logic.complimentaryReview(state, fleetLead);
check("approved fleet candidate connects to complimentary assessment", fleetReview.type === "complimentary" && fleetReview.clientDocument.blocks.length > 5 && fleetEvidence.length >= 2, `${fleetReview.clientDocument.blocks.length} blocks`);
const fleetDraft = logic.makeDraft(fleetLead, fleetEvidence[0]);
check("approved fleet candidate connects to editable unsent draft", Boolean(fleetDraft.subject && fleetDraft.body && !fleetDraft.sentAt), fleetDraft.subject);
state = clone(state);
check("fleet candidates and runs survive restart-shaped persistence", clone(state).fleetCandidates.length === fleetRun.run.candidatesEvaluated && clone(state).fleetDiscoveryRuns.length === 1, "JSON round trip");
const discovery = workflow.runFictionalDiscovery(state, workflow.fictionalDiscoverySources().map((source) => source.id), NOW);
state = discovery.state;
check("fictional discovery imports selected sources", discovery.run.imported >= 3 && discovery.run.liveDiscovery === false, `${discovery.run.imported} imported`);
check("deduplication is enforced", discovery.run.skippedDuplicates >= 1, `${discovery.run.skippedDuplicates} duplicate rows skipped`);
const lead = state.organizations.find((org) => org.name === "Riverbend Plumbing");
check("discovered lead is fictional", Boolean(lead && lead.domain.endsWith(".example")), lead?.domain || "missing");
lead.evidenceReviewedAt = NOW;
lead.evidenceReviewedBy = "smoke operator evidence review";
const leadContact = state.contacts.find((contact) => contact.organizationId === lead.id);
if (leadContact) {
  leadContact.marketingConsent = true;
  leadContact.consent = { marketing: true, basis: "fictional smoke consent record", capturedAt: NOW, wording: "Optional Smart Web Advisors marketing messages" };
}
const score = logic.scoreOrganization(state, lead);
check("lead ranking is explainable and not sales qualification", score.components.length >= 5 && /not sales qualification/.test(score.note), `${score.total}/100`);

state = outreach.createOutreachSequence(state, lead.id, NOW);
check("supervised follow-up tasks are editable and unsent", state.outreachMessages.length === 3 && state.outreachMessages.every((item) => item.status === "draft" && !item.sentAt), "day 1/5/12 drafts");
state = outreach.approveOutreachMessage(state, msg(state, 1).id, NOW);
check("approval history binds exact copy", state.approvals.some((item) => item.id === msg(state, 1).approvalId && item.approvalHash), "approval hash recorded");
state = outreach.queueOutreachMessage(state, msg(state, 1).id, NOW);
const firstQueueCount = state.outbox.length;
state = outreach.queueOutreachMessage(state, msg(state, 1).id, NOW);
check("queue duplication is prevented", state.outbox.length === firstQueueCount, `${state.outbox.length} outbox row`);
state = outreach.dispatchOutreach(state, { now: NOW, adapters: outreach.createSimulatedOutreachAdapters() }).state;
check("simulated day-one delivery is local only", msg(state, 1).status === "delivered" && state.simulatedWebhookEvents.every((item) => item.delivery !== "sent"), msg(state, 1).status);
const beforeStop = msg(state, 5).status;
state = outreach.recordOutreachEvent(state, { organizationId: lead.id, type: "reply", detail: "Please send the complimentary review" }, NOW);
check("reply stops remaining follow-up", beforeStop === "draft" && Boolean(msg(state, 5).stopReason) && msg(state, 5).status !== "delivered", msg(state, 5).stopReason || "missing stop");
check("reply creates review-first state", lead.id && state.organizations.find((org) => org.id === lead.id).reviewRequested === true, "review requested");
check("suppression remains active elsewhere", logic.isSuppressed(state, state.organizations.find((org) => org.id === "mapleoptout")), "demo opt-out blocked");

const refreshed = clone(state);
check("refresh-shaped persistence preserves workflow state", refreshed.outreachMessages.length === state.outreachMessages.length && refreshed.organizations.length === state.organizations.length, "JSON round trip");
state = refreshed;
const refreshedLead = state.organizations.find((org) => org.id === lead.id);
const review = logic.complimentaryReview(state, refreshedLead);
state.assessments.unshift({ id: "smoke-complimentary", organizationId: lead.id, type: "complimentary", status: "draft", content: review, createdAt: NOW, updatedAt: NOW });
check("complimentary assessment is generated offline", review.type === "complimentary" && review.clientDocument.blocks.length > 5, `${review.clientDocument.blocks.length} blocks`);
check("complimentary report remains one-page-capable", review.complimentaryCapacity?.exceedsCapacity !== true && logic.estimateComplimentaryCapacity(review.clientDocument).exceedsCapacity !== true, `${logic.estimateComplimentaryCapacity(review.clientDocument).units}/${logic.estimateComplimentaryCapacity(review.clientDocument).capacity}`);
check("client report labels fictional evidence", review.sections.join("\n").includes("fictional") && !JSON.stringify(review.clientDocument).includes("Private advisor briefing"), "sample/privacy boundary");

const slots = workflow.availableConsultationSlots(state, "2026-02-02");
check("simulated availability produces time-zone-aware slots", slots.length > 0 && slots[0].timeZone === "America/New_York", `${slots.length} slots`);
const consultation = workflow.bookConsultation(state, { organizationId: lead.id, start: slots[0].start, end: slots[0].end, notes: "Walk through the complimentary report." }, NOW);
check("consultation books without external write", consultation.status === "scheduled" && consultation.externalWrite === false, consultation.start);
check("double booking conflict is rejected", (() => { try { workflow.bookConsultation(state, { organizationId: "harborlaw", start: slots[0].start, end: slots[0].end }, NOW); return false; } catch { return true; } })(), "conflict thrown");
workflow.completeConsultation(state, consultation.id, "open", "Owner asked for a narrow paid assessment scope.", "2026-02-02T15:00:00.000Z");
check("consultation completion updates notes/tasks/outcome", state.consultations.find((item) => item.id === consultation.id).status === "completed" && state.outcomes.some((item) => item.organizationId === lead.id), "completed/open outcome");

const aggregate = workflow.buildAggregatePaidIntake({ inquiriesTotal: "10", qualifiedInquiries: "8", estimatesIssued: "4", openEstimates: "1", wonEstimates: "2", lostEstimates: "1", units: "2", unitPrice: "500", variableCostPerJob: "300" });
check("comprehensive intake counts reconcile", aggregate.intakeErrors.length === 0 && aggregate.inquiries.length === 10 && aggregate.jobs.length === 2, "10 inquiries/2 jobs");
const paid = logic.comprehensiveAssessment(state, refreshedLead, { goal: "Decide whether to improve the request-a-call path", currency: "USD", period: "Prior 30 days", inquiriesTotal: "10", qualifiedInquiries: "8", estimatesIssued: "4", openEstimates: "1", wonEstimates: "2", lostEstimates: "1", capacity: "4 owner hours weekly", cashTiming: "Deposit before scheduling", scopeConfirmed: true, engagementConfirmed: true, inquiries: aggregate.inquiries, jobs: aggregate.jobs });
state.assessments.unshift({ id: "smoke-paid", organizationId: lead.id, type: "paid", status: paid.status, content: paid, createdAt: NOW, updatedAt: NOW });
check("paid assessment requires confirmed scope and engagement", paid.status === "draft" && paid.clientDocument.blocks.some((block) => /30\/60\/90/.test(block.text)), paid.status);
check("paid report includes current funnel numbers and action plan", paid.funnel.total === 10 && paid.funnel.won === 2 && paid.plan.length === 3 && paid.intake.capacity === "4 owner hours weekly", `${paid.funnel.total} inquiries/${paid.funnel.won} won`);
const order = workflow.createMockCheckoutOrder(state, { organizationId: lead.id, assessmentId: "smoke-paid", amount: 249, currency: "usd", scopeConfirmed: true, engagementConfirmed: true, goal: paid.intake.goal }, NOW);
check("mock checkout uses editable fictional pricing without card data", order.amountCents === 24900 && order.livePayment === false && order.simulated === true, `${order.currency} ${(order.amountCents / 100).toFixed(2)}`);
const success = workflow.processMockCheckoutEvent(state, { orderId: order.id, type: "success", idempotencyKey: "smoke-success" }, NOW);
const repeated = workflow.processMockCheckoutEvent(state, { orderId: order.id, type: "success", idempotencyKey: "smoke-success-distinct" }, NOW);
check("distinct repeated success does not duplicate fulfillment", repeated.duplicate === false && state.paymentEvents.filter((event) => event.orderId === order.id && event.type === "success").length === 2 && state.tasks.filter((task) => task.kind === "paid-delivery" && task.orderId === order.id && task.status === "open").length === 1, "one active handoff");
const duplicate = workflow.processMockCheckoutEvent(state, { orderId: order.id, type: "success", idempotencyKey: "smoke-success" }, NOW);
check("mock success creates paid delivery handoff", success.order.status === "paid" && state.tasks.some((task) => task.kind === "paid-delivery"), success.order.status);
check("duplicate payment event is idempotent", duplicate.duplicate === true && state.paymentEvents.filter((event) => event.idempotencyKey === "smoke-success").length === 1, "one event");
check("late failure after payment is rejected", throwsMatching(() => workflow.processMockCheckoutEvent(state, { orderId: order.id, type: "failure", idempotencyKey: "smoke-late-failure" }, NOW), /after payment/) && order.status === "paid" && !state.paymentEvents.some((event) => event.idempotencyKey === "smoke-late-failure"), order.status);
workflow.processMockCheckoutEvent(state, { orderId: order.id, type: "refund", idempotencyKey: "smoke-refund" }, NOW);
check("mock refund path is recorded", order.status === "refunded", order.status);
check("refund cancels pending fulfillment without deleting history", state.tasks.some((task) => task.kind === "paid-delivery" && task.orderId === order.id && task.status === "cancelled" && task.cancellationReason === "mock-refund") && !state.tasks.some((task) => task.kind === "paid-delivery" && task.orderId === order.id && task.status === "open"), "fulfillment cancelled");
check("checkout success remains onboarding evidence after refund", workflow.operatorOnboarding(state, true).steps.find((step) => step.key === "checkout").done === true, "onboarding");

state.assessments.unshift({ id: "smoke-paid-negative", organizationId: lead.id, type: "paid", status: "draft", content: paid, createdAt: NOW, updatedAt: NOW });
const negativeOrder = workflow.createMockCheckoutOrder(state, { organizationId: lead.id, assessmentId: "smoke-paid-negative", amount: 149, currency: "USD", scopeConfirmed: false, engagementConfirmed: true }, NOW);
workflow.processMockCheckoutEvent(state, { orderId: negativeOrder.id, type: "success", idempotencyKey: "smoke-negative-success" }, NOW);
check("incomplete intake blocks mock payment success", negativeOrder.status === "blocked" && negativeOrder.checkoutStatus === "intake-incomplete", negativeOrder.checkoutStatus);
const failureOrder = workflow.createMockCheckoutOrder(state, { organizationId: lead.id, assessmentId: "smoke-paid-negative", amount: 149, currency: "USD", scopeConfirmed: true, engagementConfirmed: true }, NOW);
check("refund before payment is rejected", throwsMatching(() => workflow.processMockCheckoutEvent(state, { orderId: failureOrder.id, type: "refund", idempotencyKey: "smoke-invalid-refund" }, NOW), /only after a successful mock payment/) && failureOrder.status === "created", failureOrder.status);
workflow.processMockCheckoutEvent(state, { orderId: failureOrder.id, type: "failure", idempotencyKey: "smoke-failure" }, NOW);
check("mock failure path is recorded", failureOrder.status === "failed", failureOrder.status);
const cancelOrder = workflow.createMockCheckoutOrder(state, { organizationId: lead.id, assessmentId: "smoke-paid-negative", amount: 149, currency: "USD", scopeConfirmed: true, engagementConfirmed: true }, NOW);
workflow.processMockCheckoutEvent(state, { orderId: cancelOrder.id, type: "cancel", idempotencyKey: "smoke-cancel" }, NOW);
check("mock cancel path is recorded", cancelOrder.status === "cancelled", cancelOrder.status);

const offlineClone = clone(state);
const offlineReview = logic.complimentaryReview(offlineClone, offlineClone.organizations.find((org) => org.id === lead.id));
check("offline restart-shaped state still generates deterministic fallback", offlineReview.sections.length > 5 && !offlineReview.adapterSynthesis, `sections ${offlineReview.sections.length}; deterministic synthesis ${offlineReview.evidenceSynthesis?.substantive ? "available" : "not needed"}`);
const priorities = workflow.dailyPriorities(state, NOW);
check("daily priorities are explainable", priorities.length > 0 && priorities.every((item) => item.reason && item.action), `${priorities.length} priorities`);
const audit = workflow.releaseReadinessAudit(state, false);
check("release audit keeps live operations disabled", audit.authorization.liveOutreachEnabled === false && audit.authorization.externalProviderWrites === false && audit.unresolvedLiveDependencies.length >= 5, "simulation boundary");
check("pipeline reflects refunded status until re-purchase", workflow.pipelineSnapshot(state).rows.some((row) => row.organizationId === lead.id && row.stage === "refunded"), workflow.pipelineSnapshot(state).rows.find((row) => row.organizationId === lead.id)?.stage || "missing");
const reloadedCheckout = clone(state);
check("checkout fulfillment state survives reload-shaped persistence", reloadedCheckout.tasks.some((task) => task.kind === "paid-delivery" && task.orderId === order.id && task.status === "cancelled" && task.cancellationReason === "mock-refund") && reloadedCheckout.paymentEvents.filter((event) => event.orderId === order.id && event.type === "success").length === 2, "reload preserved");

if (failures.length) {
  console.error(`\n${failures.length} smoke checks failed:`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
console.log("\nFictional offline end-to-end smoke passed. No live discovery, outreach, booking, payment, external inference or provider write occurred.");
