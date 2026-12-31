#!/usr/bin/env node
/* Repeatable fictional-only Milestone 4.6 customer-acquisition journey verification. No network, live delivery, booking, payment or provider write. */
process.env.NODE_ENV = process.env.NODE_ENV || "test";
const fs = require("fs");
const os = require("os");
const path = require("path");
const babel = require("@babel/core");
const { buildPdfBuffer, clientPayload } = require("../server/assessmentExport");

function load(file) {
  const code = babel.transformFileSync(file, { presets: [require.resolve("babel-preset-react-app")], babelrc: false, configFile: false }).code;
  const mod = { exports: {} };
  new Function("require", "module", "exports", code)((spec) => spec.startsWith(".") ? load(require.resolve(path.resolve(path.dirname(file), spec))) : require(spec), mod, mod.exports);
  return mod.exports;
}
const root = path.join(__dirname, "..");
const logic = load(path.join(root, "src/bizdevLogic.js"));
const outreach = load(path.join(root, "src/bizdevOutreach.js"));
const workflow = load(path.join(root, "src/bizdevWorkflow.js"));

const NOW = "2026-02-05T12:00:00.000Z";
const failures = [];
const checks = [];
function check(id, pass, detail = "") {
  checks.push({ id, status: pass ? "pass" : "fail", detail });
  if (!pass) failures.push(`${id}: ${detail || "failed"}`);
  console.log(`${pass ? "PASS" : "FAIL"} ${id}${detail ? ` — ${detail}` : ""}`);
}
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function msg(state, step) { return state.outreachMessages.find((item) => item.step === step); }
async function main() {
  let state = logic.seedDemoState();
  const solid = state.organizations.find((org) => org.id === "solidrockcontracting");
  const inbound = state.organizations.find((org) => org.id === "inboundreviewrequest");
  check("inbound-review-request-comes-first", workflow.dailyPriorities(state, NOW).find((item) => item.organizationId === inbound.id)?.type === "requested-review", "requested review lane");
  check("solid-rock-has-one-consistent-action", workflow.dailyPriorities(state, NOW).filter((item) => item.organizationId === solid.id).length <= 1, "no draft-plus-collect conflict");

  const noConsent = clone(state);
  const noConsentContact = noConsent.contacts.find((item) => item.organizationId === solid.id);
  delete noConsentContact.marketingConsent;
  delete noConsentContact.consent;
  let blocked = false;
  try { outreach.createOutreachSequence(noConsent, solid.id, NOW); } catch (error) { blocked = /marketing consent/i.test(error.message); }
  check("missing-consent-blocks-sequence", blocked, "contact alone is not consent");

  state = outreach.createOutreachSequence(state, solid.id, NOW);
  check("consented-day-1-5-12-previews-created", state.outreachMessages.length === 3 && state.outreachMessages.every((item) => item.status === "draft" && item.consent?.granted === true && /unsubscribe/.test(item.body)), "3 editable local previews");
  check("timed-followups-stay-local-and-unscheduled", state.outreachMessages.every((item) => !item.sentAt && item.scheduledFor), "no delivery or external schedule");
  state = outreach.editOutreachMessage(state, msg(state, 1).id, { body: `${msg(state, 1).body}\n\nOperator edit: confirm whether email is useful.` }, NOW);
  check("editing-invalidates-exact-approval", msg(state, 1).status === "draft" && msg(state, 1).approvalValid === false, "approval invalid after edit");
  state = outreach.approveOutreachMessage(state, msg(state, 1).id, NOW);
  state = outreach.queueOutreachMessage(state, msg(state, 1).id, NOW);
  state = outreach.dispatchOutreach(state, { now: NOW, adapters: outreach.createSimulatedOutreachAdapters() }).state;
  check("local-dispatch-records-simulated-receipt-only", msg(state, 1).status === "delivered" && state.outbox.every((item) => !item.externalDelivery), msg(state, 1).status);
  const beforeStop = msg(state, 5).status;
  state = outreach.recordOutreachEvent(state, { organizationId: solid.id, type: "optout", detail: "fictional unsubscribe reply" }, NOW);
  check("unsubscribe-stops-remaining-followup", beforeStop === "draft" && Boolean(msg(state, 5).stopReason) && logic.isSuppressed(state, solid), msg(state, 5).stopReason || "missing stop");
  const repeatImport = { key: solid.domain, name: solid.name, industry: solid.industry, branch: solid.branch, serviceArea: solid.serviceArea, website: solid.website, email: "owner@solidrockcontracting.example", fact: "duplicate import row", evidence: [] };
  const importResult = require("../server/prospectDiscovery").importApprovedProspects(state, { config: { enabled: true, operatorApproved: true, targetIndustries: ["Home Services"], serviceArea: "Demo County", approvedSources: [{ id: "repeat", type: "manual-csv", enabled: true, permissionConfirmed: true, operatorApproved: true, inlineContent: "x" }] }, candidates: [repeatImport], keys: [repeatImport.key] }, NOW);
  check("suppression-and-dedupe-survive-repeat-import", importResult.imported.length === 0 && importResult.skipped.some((item) => /suppressed|duplicate/.test(item.reason)), importResult.skipped[0]?.reason || "not skipped");

  state = clone(state);
  const slots = workflow.availableConsultationSlots(state, "2026-02-06");
  const consultation = workflow.bookConsultation(state, { organizationId: inbound.id, start: slots[0].start, end: slots[0].end, notes: "Preview only" }, NOW);
  check("appointment-preview-books-in-mock-calendar", consultation.status === "scheduled" && consultation.externalWrite === false, consultation.start);
  const moved = workflow.rescheduleConsultation(state, consultation.id, slots[1].start, slots[1].end, NOW);
  check("appointment-preview-reschedules-in-mock-calendar", moved.status === "scheduled" && moved.start === slots[1].start, moved.start);
  workflow.cancelConsultation(state, consultation.id, "operator cancellation test", NOW);
  check("cancellation-is-recorded-and-tasks-stop", consultation.status === "cancelled" && Boolean(consultation.cancellationReason), consultation.cancellationReason);

  for (const org of [solid, inbound]) {
    const review = logic.complimentaryReview(state, org);
    const payload = clientPayload(review);
    const pdf = await buildPdfBuffer(review);
    check(`complimentary-${org.id}-mp-evidence-report`, review.type === "complimentary" && payload.type === "complimentary" && payload.preparedFor === org.name && pdf.toString("latin1").startsWith("%PDF"), `${payload.clientDocument.blocks.length} blocks`);
    const paid = logic.comprehensiveAssessment(state, org, { goal: "Decide whether to improve qualified inquiries", owner: "Owner", period: "Prior 30 days", inquiriesTotal: "10", qualifiedInquiries: "8", estimatesIssued: "4", wonEstimates: "2", lostEstimates: "1", openEstimates: "1", capacity: "4 hours weekly", cashTiming: "Deposit before scheduling", scopeConfirmed: true, engagementConfirmed: true, inquiries: workflow.buildAggregatePaidIntake({ inquiriesTotal: "10", qualifiedInquiries: "8", estimatesIssued: "4", wonEstimates: "2", lostEstimates: "1", openEstimates: "1" }).inquiries, jobs: workflow.buildAggregatePaidIntake({ inquiriesTotal: "10", qualifiedInquiries: "8", estimatesIssued: "4", wonEstimates: "2", lostEstimates: "1", openEstimates: "1" }).jobs });
    const paidPayload = clientPayload(paid);
    const paidPdf = await buildPdfBuffer(paid);
    check(`paid-${org.id}-report-pdf-consistent`, paid.type === "paid" && paidPayload.type === "paid" && paidPayload.preparedFor === org.name && paidPdf.toString("latin1").startsWith("%PDF") && paid.plan.length === 3, `${paid.plan.length} plan phases`);
    const handoff = logic.buildBgaHandoff(state, org, paid);
    check(`bga-${org.id}-handoff-valid`, handoff.status === "ready-for-local-runtime" && handoff.validation.valid === true && /schema-v2/.test(handoff.expectedInterface), handoff.status);
  }

  const failed = checks.filter((item) => item.status !== "pass");
  const report = { generatedAt: new Date().toISOString(), result: failed.length ? "fail" : "pass", passed: checks.length - failed.length, total: checks.length, boundary: "fictional local journey only; no live outreach, booking, payment, provider write, external inference or deployment", checks };
  const reportRoot = process.env.M46_VERIFY_ROOT || os.tmpdir();
  fs.mkdirSync(reportRoot, { recursive: true });
  fs.writeFileSync(path.join(reportRoot, "m46-journey-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ result: report.result, passed: report.passed, total: report.total }, null, 2));
  if (failed.length) process.exitCode = 1;
}
main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
