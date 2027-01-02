import { outreachEligibleOrganizations } from "./bizdevOutreach";
import { seedDemoState, complimentaryReview, comprehensiveAssessment, recommendedNext, scoreOrganization, makeDraft } from './bizdevLogic';
import {
  fictionalDiscoverySources,
  previewDiscoveryCandidates,
  runFictionalDiscovery,
  pipelineSnapshot,
  availableConsultationSlots,
  zonedTimeToUtc,
  utcToZoneParts,
  bookConsultation,
  rescheduleConsultation,
  cancelConsultation,
  completeConsultation,
  createMockCheckoutOrder,
  processMockCheckoutEvent,
  dailyPriorities,
  operatorOnboarding,
  releaseReadinessAudit,
  buildAggregatePaidIntake,
} from './bizdevWorkflow';
import { createOutreachSequence, outreachEligibility } from './bizdevOutreach';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('fictional discovery adapters import selected rows with source tracking and skip duplicates', () => {
  const state = seedDemoState();
  const sources = fictionalDiscoverySources();
  expect(sources.length).toBeGreaterThanOrEqual(2);
  expect(sources.every((source) => source.simulated)).toBe(true);
  const all = previewDiscoveryCandidates(state, sources.flatMap((source) => source.candidates));
  expect(all.some((row) => row.key === 'solidrockcontracting' && row.duplicate)).toBe(true);
  expect(all.find((row) => row.key === 'harborlight-rehab').rankingReasons.join(' ')).toMatch(/referral from Demo Referral Partner/);
  const result = runFictionalDiscovery(state, sources.map((source) => source.id), '2026-02-02T14:00:00.000Z');
  expect(result.run.liveDiscovery).toBe(false);
  expect(result.run.imported).toBe(6);
  expect(result.run.skippedDuplicates).toBe(1);
  expect(state.discoveryRuns[0].simulated).toBe(true);
  const riverbend = state.organizations.find((org) => org.name === 'Riverbend Plumbing');
  expect(riverbend.firstSource).toBe('fixture-chamber-directory');
  expect(riverbend.sourceNote).toBe('fixture row chamber-104');
  expect(state.evidence.find((item) => item.organizationId === riverbend.id).retrievalStatus).toBe('fixture-not-retrieved');
});

test('walkthrough qualification separates research priority from drafts and buyer qualification', () => {
  const state = seedDemoState();
  const previewRows = previewDiscoveryCandidates(seedDemoState(), fictionalDiscoverySources()[0].candidates);
  expect(previewRows.find((row) => row.key === 'riverbend-plumbing')).toMatchObject({ nextActionKey: 'review-opportunity' });
  expect(previewRows.find((row) => row.key === 'northstar-books')).toMatchObject({ nextActionKey: 'collect-evidence' });
  const result = runFictionalDiscovery(state, fictionalDiscoverySources().map((source) => source.id), '2026-02-02T14:00:00.000Z');
  expect(result.run.imported).toBe(6);
  const byName = (name) => state.organizations.find((org) => org.name === name);

  const riverbend = byName('Riverbend Plumbing');
  const riverbendScore = scoreOrganization(state, riverbend);
  expect(riverbendScore.total).toBeGreaterThanOrEqual(60);
  expect(riverbendScore.evidenceSufficiency).toBe('supported-opportunity');
  const riverbendNext = recommendedNext(state, riverbend);
  expect(riverbendNext.nextActionKey).toBe('review-opportunity');
  expect(riverbendNext.step).toMatch(/Review the supported opportunity/);
  expect(riverbendNext.step).not.toMatch(/draft|email/i);
  expect(JSON.stringify(riverbendNext)).not.toMatch(/lost sales/i);

  const harborlight = byName('Harborlight Rehab');
  const harborlightNext = recommendedNext(state, harborlight);
  expect(harborlightNext.nextActionKey).toBe('warm-introduction');
  expect(harborlightNext.step).toMatch(/warm introduction/);
  const warmDraft = makeDraft(harborlight, state.evidence.find((item) => item.organizationId === harborlight.id), 'warm');
  expect(warmDraft.variant).toBe('warm');
  expect(warmDraft.body).toMatch(/comfortable introducing me/i);
  expect(warmDraft.body).not.toMatch(/\bLarry (reviewed|will|does|can|would)\b/i);
  expect(warmDraft.body).toMatch(/not a cold pitch/i);
  expect(warmDraft.body).toMatch(/unverified referral note/i);
  expect(harborlightNext.buyerIntent).toBe('unverified-referral');
  expect(harborlightNext.step).not.toMatch(/cold pitch|email draft/i);

  const northstar = byName('Northstar Books');
  const northstarScore = scoreOrganization(state, northstar);
  expect(northstarScore.total).toBeGreaterThanOrEqual(40);
  expect(northstarScore.evidenceSufficiency).not.toBe('supported-opportunity');
  const northstarNext = recommendedNext(state, northstar);
  expect(northstarNext.nextActionKey).toBe('collect-evidence');
  expect(northstarNext.step).toBe('Collect evidence');
  expect(northstarNext.reason).toMatch(/contact address or score alone never qualifies/i);
  expect(northstarNext.step).not.toMatch(/draft|email/i);
  expect(northstarNext.contactQualifiesBuyer).toBe(false);
  expect(northstarNext.scoreQualifiesBuyer).toBe(false);
  expect(() => createOutreachSequence(state, northstar.id, '2026-02-02T15:00:00.000Z')).toThrow(/contact address or score alone never qualifies|Collect evidence/);
});

test('research hold is one consistent non-contact action and blocks outreach eligibility', () => {
  const state = seedDemoState();
  runFictionalDiscovery(state, fictionalDiscoverySources().map((source) => source.id), '2026-02-02T14:00:00.000Z');
  const org = state.organizations.find((item) => item.name === 'Harborlight Rehab');
  org.researchHold = { at: '2026-02-03T14:00:00.000Z', reason: 'operator paused research' };
  expect(recommendedNext(state, org, '2026-02-03T14:00:00.000Z')).toMatchObject({ nextActionKey: 'research-hold', evidenceGate: 'research-hold' });
  expect(outreachEligibleOrganizations(state, '2026-02-03T14:00:00.000Z').map((item) => item.name)).not.toContain('Harborlight Rehab');
});

test('supervised outreach choices mirror evidence gates instead of offering unreviewed prospects', () => {
  const state = seedDemoState();
  const now = "2026-02-03T14:00:00.000Z";
  runFictionalDiscovery(state, fictionalDiscoverySources().map((source) => source.id), "2026-02-02T14:00:00.000Z");
  const names = outreachEligibleOrganizations(state, now).map((org) => org.name);
  expect(names).not.toContain("Northstar Books");
  const supported = state.organizations.find((org) => org.name === "Riverbend Plumbing");
  expect(names).not.toContain(supported.name);
  supported.evidenceReviewedAt = now;
  supported.evidenceReviewedBy = "operator";
  const supportedContact = state.contacts.find((contact) => contact.organizationId === supported.id);
  supportedContact.marketingConsent = true;
  supportedContact.consent = { marketing: true, basis: "fictional test consent", capturedAt: now, wording: "Optional marketing messages" };
  const reviewedNames = outreachEligibleOrganizations(state, now).map((org) => org.name);
  expect(reviewedNames).toContain(supported.name);
});

test('stale referral evidence routes to refresh before a warm introduction draft', () => {
  const state = seedDemoState();
  state.organizations.unshift({ id: "stalereferral", name: "Stale Referral Co", industry: "Professional Services", branch: "Main", serviceArea: "Demo County", domain: "stalereferral.example", status: "referred", referralPartner: "Demo Partner", createdAt: "2025-01-01T12:00:00.000Z", updatedAt: "2025-01-01T12:00:00.000Z" });
  state.evidence.push({ id: "stalereferralevidence", organizationId: "stalereferral", fact: "The partner previously requested more consultations.", sourceUrl: "manual referral note", observedAt: "2025-01-01T12:00:00.000Z", retrievedAt: "2025-01-01T12:00:00.000Z", extractionStatus: "owner-reported", gaps: "stale unverified referral" });
  const org = state.organizations.find((item) => item.id === "stalereferral");
  expect(recommendedNext(state, org, "2026-02-03T14:00:00.000Z")).toMatchObject({ nextActionKey: "refresh-evidence", evidenceGate: "stale" });
});

test('conflicting imported evidence consistently routes to reconciliation before drafts or outreach', () => {
  const state = seedDemoState();
  state.organizations.unshift({ id: "conflictcase", name: "Conflict Case Services", industry: "Home Services", branch: "Main", serviceArea: "Demo County", domain: "conflictcase.example", status: "new", evidenceReviewedAt: "2026-02-03T12:00:00.000Z", createdAt: "2026-02-03T12:00:00.000Z", updatedAt: "2026-02-03T12:00:00.000Z" });
  state.contacts.push({ id: "conflictcontact", organizationId: "conflictcase", email: "owner@conflictcase.example", createdAt: "2026-02-03T12:00:00.000Z", marketingConsent: true, consent: { marketing: true, basis: "fictional test consent", capturedAt: "2026-02-03T12:00:00.000Z", wording: "Optional marketing messages" } });
  state.evidence.push(
    { id: "conflict-a", organizationId: "conflictcase", fact: "The booking path works and is clearly visible.", sourceUrl: "https://conflictcase.example/book", observedAt: "2026-02-03T12:00:00.000Z", retrievedAt: "2026-02-03T12:00:00.000Z", extractionStatus: "observed", gaps: "" },
    { id: "conflict-b", organizationId: "conflictcase", fact: "The booking path is broken and not visible in the current page.", sourceUrl: "https://conflictcase.example/status", observedAt: "2026-02-03T12:00:00.000Z", retrievedAt: "2026-02-03T12:00:00.000Z", extractionStatus: "observed", gaps: "" }
  );
  const org = state.organizations.find((item) => item.id === "conflictcase");
  const next = recommendedNext(state, org, "2026-02-03T14:00:00.000Z");
  expect(next.nextActionKey).toBe("reconcile-evidence");
  expect(outreachEligibility(state, { organizationId: "conflictcase", recipient: "owner@conflictcase.example", sender: "larry@smartwebadvisors.example" }, "2026-02-03T14:00:00.000Z")).toMatchObject({ ok: false, reason: "evidence-gate-reconcile-evidence" });
  expect(() => createOutreachSequence(state, "conflictcase", "2026-02-03T14:00:00.000Z")).toThrow(/Reconcile conflicting evidence/);
});

test('discovery honors suppression and never imports suppressed fictional rows', () => {
  const state = seedDemoState();
  state.suppressions.push({ email: 'owner@riverbendplumbing.example', reason: 'opt-out' });
  const rows = previewDiscoveryCandidates(state, fictionalDiscoverySources()[0].candidates);
  expect(rows.find((row) => row.key === 'riverbend-plumbing')).toMatchObject({ suppressed: true, importable: false });
  const before = state.organizations.length;
  runFictionalDiscovery(state, ['fixture-chamber-directory']);
  expect(state.organizations.length).toBe(before + 1);
  expect(state.organizations.some((org) => org.name === 'Northstar Books')).toBe(true);
  expect(state.organizations.some((org) => org.name === 'Riverbend Plumbing')).toBe(false);
});

test('availability slots use operator time zone and prevent conflicts', () => {
  const state = seedDemoState();
  const slots = availableConsultationSlots(state, '2026-02-02');
  expect(slots.length).toBeGreaterThan(0);
  expect(utcToZoneParts(slots[0].start, 'America/New_York')).toMatchObject({ date: '2026-02-02', time: '09:00' });
  expect(zonedTimeToUtc('2026-07-06', '09:00', 'America/New_York')).toBe('2026-07-06T13:00:00.000Z');
  const first = bookConsultation(state, { organizationId: 'solidrockcontracting', start: slots[0].start, end: slots[0].end }, '2026-02-01T12:00:00.000Z');
  expect(first.simulated).toBe(true);
  expect(first.externalWrite).toBe(false);
  expect(() => bookConsultation(state, { organizationId: 'harborlaw', start: slots[0].start, end: slots[0].end })).toThrow(/conflicts/);
  const next = slots[1];
  const moved = rescheduleConsultation(state, first.id, next.start, next.end);
  expect(moved.start).toBe(next.start);
  expect(state.consultations[0].rescheduledAt).toBeTruthy();
});

test('consultation cancel and completion manage tasks notes outcomes and pipeline', () => {
  const state = seedDemoState();
  const slots = availableConsultationSlots(state, '2026-02-02');
  const first = bookConsultation(state, { organizationId: 'solidrockcontracting', start: slots[0].start, end: slots[0].end, notes: 'Review the photo upload evidence.' });
  completeConsultation(state, first.id, 'open', 'Owner wants the paid assessment scope clarified.', '2026-02-02T15:00:00.000Z');
  expect(state.consultations[0]).toMatchObject({ status: 'completed', outcome: 'open' });
  expect(state.tasks.find((task) => task.relatedId === first.id).status).toBe('done');
  expect(state.outcomes[0].result).toBe('open');
  expect(pipelineSnapshot(state).rows.find((row) => row.organizationId === 'solidrockcontracting').stage).toBe('consulted');
  const second = bookConsultation(state, { organizationId: 'harborlaw', start: slots[1].start, end: slots[1].end });
  cancelConsultation(state, second.id, 'fictional reschedule requested');
  expect(state.consultations.find((item) => item.id === second.id).status).toBe('cancelled');
  expect(state.tasks.filter((task) => task.relatedId === second.id && task.status === 'cancelled').length).toBe(1);
});

test('mock checkout supports success failure cancel refund and duplicate event handling', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const paid = comprehensiveAssessment(state, org, { goal: 'Decide whether to improve estimate flow', scopeConfirmed: true, engagementConfirmed: true, currency: 'USD', inquiries: [], jobs: [] });
  state.assessments.unshift({ id: 'assess_paid_test', organizationId: org.id, type: 'paid', status: 'draft', content: paid, createdAt: '2026-02-01T12:00:00.000Z', updatedAt: '2026-02-01T12:00:00.000Z' });
  const order = createMockCheckoutOrder(state, { organizationId: org.id, assessmentId: 'assess_paid_test', amount: 249, currency: 'usd', scopeConfirmed: true, engagementConfirmed: true, goal: paid.intake.goal }, '2026-02-02T12:00:00.000Z');
  expect(order).toMatchObject({ amountCents: 24900, currency: 'USD', livePayment: false, simulated: true, status: 'created' });
  expect(createMockCheckoutOrder(state, { organizationId: org.id, assessmentId: 'assess_paid_test', amount: 299, currency: 'usd', scopeConfirmed: true, engagementConfirmed: true })).toBe(order);
  const success = processMockCheckoutEvent(state, { orderId: order.id, type: 'success', idempotencyKey: 'evt-success-1' }, '2026-02-02T12:05:00.000Z');
  expect(success.order.status).toBe('paid');
  expect(state.tasks.some((task) => task.kind === 'paid-delivery' && task.status === 'open')).toBe(true);
  const duplicate = processMockCheckoutEvent(state, { orderId: order.id, type: 'success', idempotencyKey: 'evt-success-1' }, '2026-02-02T12:06:00.000Z');
  expect(duplicate.duplicate).toBe(true);
  expect(state.paymentEvents.filter((event) => event.idempotencyKey === 'evt-success-1').length).toBe(1);
  processMockCheckoutEvent(state, { orderId: order.id, type: 'refund', idempotencyKey: 'evt-refund-1' });
  expect(order.status).toBe('refunded');
  expect(pipelineSnapshot(state).rows.find((row) => row.organizationId === org.id).stage).toBe('refunded');
});

test('mock checkout blocks success when scope or engagement confirmation is missing', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  state.assessments.unshift({ id: 'assess_paid_test', organizationId: org.id, type: 'paid', status: 'draft', content: {}, createdAt: '2026-02-01T12:00:00.000Z', updatedAt: '2026-02-01T12:00:00.000Z' });
  const order = createMockCheckoutOrder(state, { organizationId: org.id, assessmentId: 'assess_paid_test', amount: 149, currency: 'USD', scopeConfirmed: false, engagementConfirmed: true });
  processMockCheckoutEvent(state, { orderId: order.id, type: 'success' });
  expect(order.status).toBe('blocked');
  expect(order.checkoutStatus).toBe('intake-incomplete');
});

test('daily priorities favor requested reviews consultations and uncertainty over cold drafting', () => {
  const state = seedDemoState();
  const businessDate = new Date();
  while (![1, 2, 3, 4, 5].includes(businessDate.getUTCDay())) businessDate.setUTCDate(businessDate.getUTCDate() + 1);
  const today = businessDate.toISOString().slice(0, 10);
  const slots = availableConsultationSlots(state, today);
  expect(slots.length).toBeGreaterThan(0);
  bookConsultation(state, { organizationId: 'solidrockcontracting', start: slots[0].start, end: slots[0].end });
  state.tasks.push({ id: "task_unrelated_due", organizationId: "cedarhilladvisors", kind: "review-evidence", title: "Review unrelated evidence", owner: "Larry", dueDate: today, status: "open", createdAt: `${today}T12:00:00.000Z` });
  const priorities = dailyPriorities(state, `${today}T12:00:00.000Z`);
  expect(priorities[0].type).toBe('requested-review');
  expect(priorities.some((item) => item.type === 'due-task' && item.organizationId === 'cedarhilladvisors')).toBe(true);
  expect(priorities.some((item) => item.type === 'due-task' && item.organizationId === 'solidrockcontracting')).toBe(false);
  expect(priorities.find((item) => item.type === 'requested-review').reason).toMatch(/before cold prospects/);
});

test('operator onboarding and release readiness audit report simulation authorization privacy persistence and dependencies', () => {
  const state = seedDemoState();
  const onboarding = operatorOnboarding(state, true);
  expect(onboarding.steps.find((step) => step.key === 'simulation').done).toBe(true);
  expect(onboarding.steps.find((step) => step.key === 'discovery').done).toBe(false);
  const audit = releaseReadinessAudit(state, true);
  expect(audit.authorization.liveOutreachEnabled).toBe(false);
  expect(audit.authorization.finding).toMatch(/approval never sends/);
  expect(audit.privacy.suppressions).toBeGreaterThan(0);
  expect(audit.persistence.backupBehavior).toMatch(/bizdev-rollback/);
  expect(audit.unresolvedLiveDependencies.join(' ')).toMatch(/Real email sending provider/);
  expect(audit.unresolvedLiveDependencies.join(' ')).toMatch(/Live Windows Qwen/);
});

test('workflow survives refresh-shaped cloned state and offline sparse complimentary review without form assumptions', () => {
  const state = clone(seedDemoState());
  state.evidence = state.evidence.filter((item) => item.organizationId !== 'solidrockcontracting' || item.id === 'ev_solid');
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const report = complimentaryReview(state, org);
  const text = report.sections.join('\n');
  expect(text).not.toMatch(/simplify inputs to project type, location and timeline/);
  const clonedAgain = clone(state);
  expect(clonedAgain.organizations.length).toBe(state.organizations.length);
});


test('aggregate paid intake validates reconciled fictional scenario counts and builds rows', () => {
  const valid = buildAggregatePaidIntake({ inquiriesTotal: '10', qualifiedInquiries: '8', estimatesIssued: '4', openEstimates: '1', wonEstimates: '2', lostEstimates: '1', units: '2', unitPrice: '500', variableCostPerJob: '300' });
  expect(valid.intakeErrors).toEqual([]);
  expect(valid.inquiries).toHaveLength(10);
  expect(valid.inquiries.filter((item) => item.qualified)).toHaveLength(8);
  expect(valid.inquiries.filter((item) => item.estimateIssued)).toHaveLength(4);
  expect(valid.inquiries.filter((item) => item.outcome === 'won')).toHaveLength(2);
  expect(valid.jobs).toHaveLength(2);
  expect(valid.jobs[0]).toMatchObject({ revenue: 500, variableCost: 300, scenario: true });
  const invalid = buildAggregatePaidIntake({ inquiriesTotal: '3', qualifiedInquiries: '4' });
  expect(invalid.intakeErrors.join(' ')).toMatch(/qualified inquiries cannot exceed total inquiries/);
  const outcomes = buildAggregatePaidIntake({ inquiriesTotal: '5', qualifiedInquiries: '4', estimatesIssued: '3', openEstimates: '2', wonEstimates: '2' });
  expect(outcomes.intakeErrors.join(' ')).toMatch(/cannot exceed issued estimates/);
});


test('refund after a successful mock checkout does not regress onboarding completion evidence', () => {
  const orderState = seedDemoState();
  const org = orderState.organizations[0];
  orderState.assessments.unshift({ id: 'assess1', organizationId: org.id, type: 'paid', status: 'draft', content: {}, createdAt: '2026-02-01T12:00:00.000Z', updatedAt: '2026-02-01T12:00:00.000Z' });
  createMockCheckoutOrder(orderState, { organizationId: org.id, assessmentId: 'assess1', amount: 149, currency: 'USD', scopeConfirmed: true, engagementConfirmed: true });
  processMockCheckoutEvent(orderState, { orderId: orderState.checkoutOrders[0].id, type: 'success' });
  processMockCheckoutEvent(orderState, { orderId: orderState.checkoutOrders[0].id, type: 'refund' });
  expect(orderState.checkoutOrders[0].status).toBe('refunded');
  expect(orderState.paymentEvents.filter((event) => event.type === 'success')).toHaveLength(1);
  const step = operatorOnboarding(orderState, true).steps.find((item) => item.key === 'checkout');
  expect(step.done).toBe(true);
});

function seedPaidCheckout(scopeConfirmed = true, engagementConfirmed = true) {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  state.assessments.unshift({ id: 'assess-checkout-regression', organizationId: org.id, type: 'paid', status: 'draft', content: {}, createdAt: '2026-02-01T12:00:00.000Z', updatedAt: '2026-02-01T12:00:00.000Z' });
  const order = createMockCheckoutOrder(state, { organizationId: org.id, assessmentId: 'assess-checkout-regression', amount: 149, currency: 'USD', scopeConfirmed, engagementConfirmed, goal: 'fictional regression' }, '2026-02-02T12:00:00.000Z');
  return { state, org, order };
}

function deliveryTasksFor(state, order) {
  return state.tasks.filter((task) => task.kind === 'paid-delivery' && (task.orderId === order.id || (!task.orderId && task.relatedId === order.assessmentId)));
}

test('refund cancels pending fulfillment without deleting history or onboarding credit', () => {
  const { state, order } = seedPaidCheckout();
  processMockCheckoutEvent(state, { orderId: order.id, type: 'success' }, '2026-02-02T12:05:00.000Z');
  expect(deliveryTasksFor(state, order).filter((task) => task.status === 'open')).toHaveLength(1);
  processMockCheckoutEvent(state, { orderId: order.id, type: 'refund' }, '2026-02-02T12:10:00.000Z');
  expect(order.status).toBe('refunded');
  const tasks = deliveryTasksFor(state, order);
  expect(tasks).toHaveLength(1);
  expect(tasks[0].status).toBe('cancelled');
  expect(tasks[0].cancellationReason).toBe('mock-refund');
  expect(state.tasks.some((task) => task.kind === 'paid-delivery' && task.status === 'open')).toBe(false);
  expect(dailyPriorities(state, '2026-02-02T12:11:00.000Z').some((item) => /Deliver paid assessment/.test(item.title))).toBe(false);
  expect(pipelineSnapshot(state).rows.find((row) => row.organizationId === order.organizationId).stage).toBe('refunded');
  expect(operatorOnboarding(state, true).steps.find((step) => step.key === 'checkout').done).toBe(true);
});

test('distinct repeated success notifications do not create duplicate active handoffs and refund affects only this order', () => {
  const { state, order } = seedPaidCheckout();
  processMockCheckoutEvent(state, { orderId: order.id, type: 'success', idempotencyKey: 'success-a' }, '2026-02-02T12:05:00.000Z');
  processMockCheckoutEvent(state, { orderId: order.id, type: 'success', idempotencyKey: 'success-b' }, '2026-02-02T12:06:00.000Z');
  expect(state.paymentEvents.filter((event) => event.orderId === order.id && event.type === 'success')).toHaveLength(2);
  expect(deliveryTasksFor(state, order).filter((task) => task.status === 'open')).toHaveLength(1);

  const otherOrg = state.organizations.find((item) => item.id !== order.organizationId && !item.archived);
  state.assessments.unshift({ id: 'assess-other-order', organizationId: otherOrg.id, type: 'paid', status: 'draft', content: {}, createdAt: '2026-02-01T12:00:00.000Z', updatedAt: '2026-02-01T12:00:00.000Z' });
  const otherOrder = createMockCheckoutOrder(state, { organizationId: otherOrg.id, assessmentId: 'assess-other-order', amount: 149, currency: 'USD', scopeConfirmed: true, engagementConfirmed: true }, '2026-02-02T12:06:30.000Z');
  processMockCheckoutEvent(state, { orderId: otherOrder.id, type: 'success', idempotencyKey: 'other-success' }, '2026-02-02T12:07:00.000Z');
  const otherTaskBefore = state.tasks.find((task) => task.kind === 'paid-delivery' && task.orderId === otherOrder.id && task.status === 'open');
  expect(otherTaskBefore).toBeTruthy();

  processMockCheckoutEvent(state, { orderId: order.id, type: 'refund', idempotencyKey: 'refund-a' }, '2026-02-02T12:10:00.000Z');
  expect(deliveryTasksFor(state, order).every((task) => task.status !== 'open')).toBe(true);
  const otherTaskAfter = state.tasks.find((task) => task.id === otherTaskBefore.id);
  expect(otherTaskAfter.status).toBe('open');
  expect(state.paymentEvents.filter((event) => event.orderId === order.id)).toHaveLength(3);
});

test('invalid mock checkout transitions are rejected without mutating order or payment history', () => {
  const { state, order } = seedPaidCheckout();
  expect(() => processMockCheckoutEvent(state, { orderId: order.id, type: 'refund' })).toThrow(/only after a successful mock payment/);
  expect(order.status).toBe('created');
  expect(state.paymentEvents).toHaveLength(0);

  processMockCheckoutEvent(state, { orderId: order.id, type: 'success', idempotencyKey: 'valid-success' });
  expect(() => processMockCheckoutEvent(state, { orderId: order.id, type: 'failure', idempotencyKey: 'late-failure' })).toThrow(/after payment/);
  expect(() => processMockCheckoutEvent(state, { orderId: order.id, type: 'cancel', idempotencyKey: 'late-cancel' })).toThrow(/after payment/);
  expect(order.status).toBe('paid');
  expect(state.paymentEvents.map((event) => event.type)).toEqual(['success']);
});

test('failure retry re-purchase duplicate keys blocked success and reload-shaped state stay consistent', () => {
  const { state, order } = seedPaidCheckout();
  processMockCheckoutEvent(state, { orderId: order.id, type: 'failure', idempotencyKey: 'failure-first' }, '2026-02-02T12:01:00.000Z');
  expect(order.status).toBe('failed');
  processMockCheckoutEvent(state, { orderId: order.id, type: 'success', idempotencyKey: 'success-retry' }, '2026-02-02T12:02:00.000Z');
  expect(order.status).toBe('paid');
  expect(deliveryTasksFor(state, order).filter((task) => task.status === 'open')).toHaveLength(1);
  const duplicate = processMockCheckoutEvent(state, { orderId: order.id, type: 'success', idempotencyKey: 'success-retry' }, '2026-02-02T12:03:00.000Z');
  expect(duplicate.duplicate).toBe(true);
  expect(state.paymentEvents.filter((event) => event.idempotencyKey === 'success-retry')).toHaveLength(1);
  expect(deliveryTasksFor(state, order).filter((task) => task.status === 'open')).toHaveLength(1);

  processMockCheckoutEvent(state, { orderId: order.id, type: 'refund', idempotencyKey: 'refund-first' }, '2026-02-02T12:04:00.000Z');
  expect(deliveryTasksFor(state, order).every((task) => task.status !== 'open')).toBe(true);
  const repurchase = createMockCheckoutOrder(state, { organizationId: order.organizationId, assessmentId: order.assessmentId, amount: 149, currency: 'USD', scopeConfirmed: true, engagementConfirmed: true }, '2026-02-02T12:05:00.000Z');
  expect(repurchase.id).not.toBe(order.id);
  processMockCheckoutEvent(state, { orderId: repurchase.id, type: 'success', idempotencyKey: 'repurchase-success' }, '2026-02-02T12:06:00.000Z');
  expect(state.tasks.filter((task) => task.kind === 'paid-delivery' && task.orderId === repurchase.id && task.status === 'open')).toHaveLength(1);
  expect(pipelineSnapshot(state).rows.find((row) => row.organizationId === order.organizationId).stage).toBe('purchased');

  const reloaded = clone(state);
  expect(reloaded.tasks.filter((task) => task.kind === 'paid-delivery' && task.status === 'open')).toHaveLength(1);
  expect(reloaded.paymentEvents.filter((event) => event.orderId === order.id).length).toBe(state.paymentEvents.filter((event) => event.orderId === order.id).length);
  expect(operatorOnboarding(reloaded, true).steps.find((step) => step.key === 'checkout').done).toBe(true);

  const blocked = seedPaidCheckout(false, true);
  processMockCheckoutEvent(blocked.state, { orderId: blocked.order.id, type: 'success', idempotencyKey: 'blocked-success' });
  expect(blocked.order.status).toBe('blocked');
  expect(operatorOnboarding(blocked.state, true).steps.find((step) => step.key === 'checkout').done).toBe(false);
});
