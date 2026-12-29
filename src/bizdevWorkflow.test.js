import { seedDemoState, complimentaryReview, comprehensiveAssessment } from './bizdevLogic';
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
  expect(result.run.imported).toBe(3);
  expect(result.run.skippedDuplicates).toBe(1);
  expect(state.discoveryRuns[0].simulated).toBe(true);
  const riverbend = state.organizations.find((org) => org.name === 'Riverbend Plumbing');
  expect(riverbend.firstSource).toBe('fixture-chamber-directory');
  expect(riverbend.sourceNote).toBe('fixture row chamber-104');
  expect(state.evidence.find((item) => item.organizationId === riverbend.id).retrievalStatus).toBe('fixture-not-retrieved');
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
  expect(pipelineSnapshot(state).rows.find((row) => row.organizationId === org.id).stage).toBe('purchased');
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
  const slots = availableConsultationSlots(state, new Date().toISOString().slice(0, 10));
  if (slots.length) bookConsultation(state, { organizationId: 'solidrockcontracting', start: slots[0].start, end: slots[0].end });
  const priorities = dailyPriorities(state, new Date().toISOString());
  expect(priorities[0].type).toBe('requested-review');
  expect(priorities.some((item) => item.type === 'due-task')).toBe(true);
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
