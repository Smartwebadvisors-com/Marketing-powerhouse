import { seedDemoState, complimentaryReview, makeDraft } from './bizdevLogic';
import { createOutreachSequence } from './bizdevOutreach';
import {
  analyzeFleetCandidateEvidence,
  approveFleetCandidate,
  fictionalFleetProspectFixtures,
  fictionalFleetStatusFixture,
  fleetAutomationDefaults,
  fleetDailyDashboard,
  fleetRoutingView,
  importApprovedFleetCandidates,
  normalizeFleetStatusSnapshot,
  previewFleetCandidates,
  runDueRecurringFleetDiscovery,
  runFleetDiscovery,
  simulateFleetRouting,
  skipFleetCandidate,
  updateFleetDiscoveryAutomation,
} from './fleetIntelligence';

const NOW = '2026-02-03T14:00:00.000Z';

function configuredState() {
  const state = seedDemoState();
  updateFleetDiscoveryAutomation(state, { industry: 'Home Services', geography: 'Demo County', timeZone: 'America/New_York', dailyCap: 5, parallelism: 2, retryLimit: 1, timeoutMs: 500 });
  return state;
}

test('fleet routing view reports timestamp source capacity stale unknown offline and fallback reasons without external routing', () => {
  const healthy = fleetRoutingView(fictionalFleetStatusFixture('healthy', NOW), NOW);
  const search = healthy.rows.find((row) => row.key === 'search');
  expect(search).toMatchObject({ status: 'healthy', capacity: 4, healthyNodes: 2, totalNodes: 2, timestamp: NOW, simulated: true, externalRouting: false });
  expect(search.source).toMatch(/Fictional fleet fixture/);
  const offline = fleetRoutingView(fictionalFleetStatusFixture('offline', NOW), NOW);
  expect(offline.rows.find((row) => row.key === 'research').status).toBe('degraded');
  expect(offline.rows.find((row) => row.key === 'video').status).toBe('offline');
  expect(offline.rows.every((row) => row.fallbackReason)).toBe(true);
  const stale = fleetRoutingView({ ...fictionalFleetStatusFixture('healthy', '2026-02-03T13:00:00.000Z') }, NOW);
  expect(stale.rows.find((row) => row.key === 'search').status).toBe('stale');
  expect(stale.rows.find((row) => row.key === 'search').fallbackReason).toMatch(/stale/);
  const unknown = normalizeFleetStatusSnapshot({ fetchedAt: NOW, source: { label: 'mock' }, capabilities: { search: { nodes: [{ id: 'x', capacity: 1 }] } } }, NOW);
  expect(unknown.capabilities.search.status).toBe('unknown');
});

test('simulated routing is bounded, retries timeouts, reports partial failure and never makes external calls', () => {
  const jobs = [
    { id: 'a', type: 'research', outcomeSequence: ['success'] },
    { id: 'b', type: 'research', outcomeSequence: ['timeout', 'success'] },
    { id: 'c', type: 'research', outcomeSequence: ['failure'] },
  ];
  const result = simulateFleetRouting(fictionalFleetStatusFixture('degraded', NOW), jobs, { now: NOW, parallelism: 2, retryLimit: 1, timeoutMs: 400 });
  expect(result.simulated).toBe(true);
  expect(result.externalCalls).toBe(0);
  expect(result.externalRouting).toBe(false);
  expect(result.parallelism).toBe(2);
  expect(result.status).toBe('partial-failure');
  expect(result.results.find((item) => item.jobId === 'b')).toMatchObject({ status: 'success', attempts: 2, retriesUsed: 1 });
  expect(result.results.find((item) => item.jobId === 'c').status).toBe('failed');
  const offline = simulateFleetRouting(fictionalFleetStatusFixture('offline', NOW), [{ id: 'x', type: 'search' }], { now: NOW });
  expect(offline.results[0].status).toBe('offline-fallback');
  expect(offline.results[0].output.usedLiveInference).toBe(false);
  expect(offline.results[0].externalCalls).toBe(0);
});

test('manual fleet discovery analyzes website and competitor evidence with conflicts gaps unsupported claims suppression and explicit review', () => {
  const state = configuredState();
  const result = runFleetDiscovery(state, { now: NOW, scenario: 'healthy', config: { dailyCap: 5 } });
  expect(result.run.simulated).toBe(true);
  expect(result.run.externalCalls).toBe(0);
  expect(result.rows.length).toBeGreaterThanOrEqual(4);
  const cedar = result.rows.find((row) => row.key === 'cedarmountainplumbing');
  expect(cedar.analysis.supportedEvidenceCount).toBe(2);
  expect(cedar.analysis.rankingReasons.join(' ')).toMatch(/competitor context/);
  expect(cedar.analysis.qualificationStatus).toBe('unverified-research-only');
  expect(cedar.analysis.qualificationNote).toMatch(/not verified interest/);
  const conflict = result.rows.find((row) => row.key === 'conflictingheating');
  expect(conflict.analysis.conflicts.join(' ')).toMatch(/Conflicting booking-path evidence/);
  expect(conflict.analysis.nextAction).toMatch(/Reconcile/);
  const unsupported = result.rows.find((row) => row.key === 'unsupportedgrowth');
  expect(unsupported.analysis.unsupportedEvidenceCount).toBe(1);
  expect(unsupported.importable).toBe(false);
  const suppressed = result.rows.find((row) => row.key === 'mapleoptout-fixture');
  expect(suppressed.suppressed).toBe(true);
  expect(suppressed.importable).toBe(false);
  expect(result.run.skippedSuppressed).toBeGreaterThanOrEqual(1);
  expect(state.fleetCandidates.length).toBe(result.rows.length);
  expect(state.fleetDiscoveryRuns[0].routingStatus).toBe('success');
});

test('explicit approval is required before import and imported candidates connect to review draft and supervised outreach', () => {
  const state = configuredState();
  runFleetDiscovery(state, { now: NOW, scenario: 'healthy', config: { dailyCap: 2 } });
  const early = importApprovedFleetCandidates(state, ['cedarmountainplumbing'], NOW);
  expect(early.imported).toHaveLength(0);
  expect(early.skipped[0].reason).toMatch(/explicit review/);
  const approved = approveFleetCandidate(state, 'cedarmountainplumbing', NOW);
  expect(approved.reviewStatus).toBe('approved');
  const result = importApprovedFleetCandidates(state, ['cedarmountainplumbing'], NOW);
  expect(result.imported).toHaveLength(1);
  const org = state.organizations.find((item) => item.id === result.imported[0].organizationId);
  expect(org.domain).toBe('cedarmountainplumbing.example');
  expect(state.evidence.filter((item) => item.organizationId === org.id)).toHaveLength(2);
  const review = complimentaryReview(state, org);
  expect(review.sections.join('\n')).toMatch(/request-a-call action appears after several long sections/);
  const draft = makeDraft(org, state.evidence.find((item) => item.organizationId === org.id));
  expect(draft.body).toMatch(/request-a-call action appears/);
  expect(() => createOutreachSequence(state, org.id, NOW)).toThrow(/Review the supported opportunity/);
  org.evidenceReviewedAt = NOW;
  org.evidenceReviewedBy = "operator test evidence review";
  const contact = state.contacts.find((item) => item.organizationId === org.id);
  contact.marketingConsent = true;
  contact.consent = { marketing: true, basis: "fictional test consent", capturedAt: NOW, wording: "Optional marketing messages" };
  const outreach = createOutreachSequence(state, org.id, NOW);
  expect(outreach.outreachMessages).toHaveLength(3);
  expect(outreach.outreachMessages[0].status).toBe('draft');
  const again = importApprovedFleetCandidates(state, ['cedarmountainplumbing'], NOW);
  expect(again.imported).toHaveLength(0);
  expect(state.organizations.filter((item) => item.domain === 'cedarmountainplumbing.example')).toHaveLength(1);
});

test('daily cap restart duplicate overlap pause resume and recurring timezone behavior are enforced', () => {
  const state = configuredState();
  updateFleetDiscoveryAutomation(state, { enabled: true, dailyCap: 1, intervalMinutes: 60, timeZone: 'America/New_York' });
  const first = runFleetDiscovery(state, { now: NOW, scenario: 'healthy', runKey: 'fixed-run' });
  expect(first.run.candidatesSeen).toBe(1);
  const duplicate = runFleetDiscovery(state, { now: NOW, scenario: 'healthy', runKey: 'fixed-run' });
  expect(duplicate.duplicate).toBe(true);
  expect(duplicate.reason).toBe('restart-duplicate');
  const capped = runFleetDiscovery(state, { now: '2026-02-03T14:05:00.000Z', scenario: 'healthy' });
  expect(capped.reason).toBe('daily-cap');
  expect(state.fleetCandidates.filter((item) => item.discoveredAt && !item.hardErrors?.includes("outside configured industry or geography"))).toHaveLength(1);
  expect(first.run.candidatesSeen).toBe(1);

  const notDue = runDueRecurringFleetDiscovery(state, { now: '2026-02-03T14:30:00.000Z', scenario: 'healthy' });
  expect(notDue.reason).toBe('not-due');
  updateFleetDiscoveryAutomation(state, { paused: true });
  expect(runDueRecurringFleetDiscovery(state, { now: '2026-02-03T16:00:00.000Z', scenario: 'healthy' }).reason).toBe('paused');
  updateFleetDiscoveryAutomation(state, { paused: false, dailyCap: 3 });
  const due = runDueRecurringFleetDiscovery(state, { now: '2026-02-03T16:00:00.000Z', scenario: 'healthy' });
  expect(due.run.mode).toBe('recurring');
  expect(due.run.dayKey).toBe('2026-02-03');
  expect(() => updateFleetDiscoveryAutomation(state, { timeZone: 'Not/AZone' })).toThrow(/valid IANA time zone/);

  const overlapState = configuredState();
  overlapState.fleetDiscoveryRuns.unshift({ id: 'running', runKey: 'running', status: 'running', dayKey: '2026-02-03', candidatesSeen: 0 });
  const overlap = runFleetDiscovery(overlapState, { now: NOW });
  expect(overlap.reason).toBe('overlap');
});

test('daily dashboard separates new research-qualified skipped and suppressed without calling it sales qualification', () => {
  const state = configuredState();
  runFleetDiscovery(state, { now: NOW, scenario: 'healthy', config: { dailyCap: 5 } });
  skipFleetCandidate(state, 'conflictingheating', 'conflict needs reconciliation', NOW);
  const dashboard = fleetDailyDashboard(state, NOW);
  expect(dashboard.newCount).toBeGreaterThanOrEqual(1);
  expect(dashboard.researchQualifiedCount).toBeGreaterThanOrEqual(1);
  expect(dashboard.skippedCount).toBe(1);
  expect(dashboard.suppressedCount).toBeGreaterThanOrEqual(1);
  expect(dashboard.qualificationNote).toMatch(/not verified interest/);
  expect(dashboard.rows.every((row) => row.qualificationStatus === 'unverified-research-only')).toBe(true);
});

test('evidence analyzer excludes unsupported causal claims rather than treating them as facts', () => {
  const fixture = fictionalFleetProspectFixtures({ industry: 'Home Services', geography: 'Demo County' }, NOW).find((item) => item.key === 'unsupportedgrowth');
  const analysis = analyzeFleetCandidateEvidence(fixture);
  expect(analysis.unsupportedEvidenceCount).toBe(1);
  expect(analysis.supportedEvidenceCount).toBe(0);
  expect(analysis.nextAction).toBe("Collect evidence");
});

test('fixture filters do not relabel canonical businesses into unrelated industries or geographies', () => {
  const state = seedDemoState();
  updateFleetDiscoveryAutomation(state, { industry: 'Dentistry', geography: 'Boston', dailyCap: 5 });
  const result = runFleetDiscovery(state, { now: NOW, scenario: 'healthy' });
  const cedar = result.rows.find((row) => row.key === 'cedarmountainplumbing');
  expect(cedar.industry).toBe('Home Services');
  expect(cedar.serviceArea).toBe('Demo County');
  expect(cedar.hardErrors).toContain('outside configured industry or geography');
  expect(cedar.importable).toBe(false);
  expect(() => approveFleetCandidate(state, cedar.key, NOW)).toThrow(/outside configured industry or geography/);
});

test('hourly recurring runs can run again on the same local date while restart keys remain slot-specific', () => {
  const state = configuredState();
  updateFleetDiscoveryAutomation(state, { enabled: true, dailyCap: 10, intervalMinutes: 60, timeZone: 'America/New_York' });
  const first = runDueRecurringFleetDiscovery(state, { now: NOW, scenario: 'healthy' });
  expect(first.run.mode).toBe('recurring');
  const second = runDueRecurringFleetDiscovery(state, { now: '2026-02-03T15:05:00.000Z', scenario: 'healthy' });
  expect(second.reason).not.toBe('not-due');
  expect(second.reason).not.toBe('restart-duplicate');
  expect(second.run.mode).toBe('recurring');
  expect(second.run.runKey).not.toBe(first.run.runKey);
  expect(second.run.candidatesSeen).toBe(0);
});

test('previously imported prospects do not consume the next day low-cap review allowance', () => {
  const state = configuredState();
  updateFleetDiscoveryAutomation(state, { dailyCap: 1 });
  const first = runFleetDiscovery(state, { now: NOW, scenario: 'healthy' });
  expect(first.rows[0].key).toBe('cedarmountainplumbing');
  approveFleetCandidate(state, 'cedarmountainplumbing', NOW);
  const imported = importApprovedFleetCandidates(state, ['cedarmountainplumbing'], NOW);
  expect(imported.imported).toHaveLength(1);
  const second = runFleetDiscovery(state, { now: '2026-02-04T14:00:00.000Z', scenario: 'healthy' });
  expect(second.rows[0].key).toBe('bluehillroofing');
  expect(second.rows[0].duplicate).toBe(false);
});

test('conflicting fleet evidence cannot be approved or imported into outreach copy', () => {
  const state = configuredState();
  runFleetDiscovery(state, { now: NOW, scenario: 'healthy', config: { dailyCap: 5 } });
  const conflict = state.fleetCandidates.find((row) => row.key === 'conflictingheating');
  expect(conflict.analysis.conflicts.length).toBeGreaterThan(0);
  expect(() => approveFleetCandidate(state, conflict.key, NOW)).toThrow(/conflicting evidence requires reconciliation/);
  const result = importApprovedFleetCandidates(state, [conflict.key], NOW);
  expect(result.imported).toHaveLength(0);
});

test('out-of-scope rows do not exhaust the daily cap when filters are corrected', () => {
  const state = seedDemoState();
  updateFleetDiscoveryAutomation(state, { industry: 'Dentistry', geography: 'Boston', dailyCap: 1 });
  const wrong = runFleetDiscovery(state, { now: NOW, scenario: 'healthy' });
  expect(wrong.run.candidatesSeen).toBe(0);
  expect(wrong.run.candidatesEvaluated).toBeGreaterThan(0);
  expect(wrong.rows.every((row) => row.hardErrors.includes('outside configured industry or geography'))).toBe(true);
  updateFleetDiscoveryAutomation(state, { industry: 'Home Services', geography: 'Demo County', dailyCap: 1 });
  const correctedRows = previewFleetCandidates(state, state.fleetCandidates);
  expect(correctedRows.find((row) => row.key === 'cedarmountainplumbing').importable).toBe(true);
  const corrected = runFleetDiscovery(state, { now: '2026-02-03T14:10:00.000Z', scenario: 'healthy' });
  expect(corrected.reason).not.toBe('daily-cap');
});

test('daily dashboard actionable research qualification matches importable high-priority rows and separates exclusion reasons', () => {
  const state = seedDemoState();
  updateFleetDiscoveryAutomation(state, { industry: 'Home Services', geography: 'Demo County', timeZone: 'America/New_York', enabled: true, dailyCap: 10, intervalMinutes: 60 });
  const result = runFleetDiscovery(state, { now: NOW, scenario: 'healthy' });
  const dashboard = fleetDailyDashboard(state, NOW);
  const expected = dashboard.rows.filter((row) => row.importable && row.researchPriorityScore >= 60).length;
  expect(result.run.candidatesSeen).toBe(4);
  expect(dashboard.researchQualifiedCount).toBe(expected);
  expect(dashboard.researchQualifiedCount).toBe(2);
  expect(dashboard.rows.every((row) => row.actionable === (row.importable && row.reviewStatus !== 'skipped' && !row.conflictCount))).toBe(true);
  expect(dashboard.qualificationExclusions.conflicting).toBe(1);
  expect(dashboard.qualificationExclusions.suppressed).toBeGreaterThanOrEqual(1);
  expect(dashboard.qualificationExclusions.duplicate).toBeGreaterThanOrEqual(1);
  expect(dashboard.rows.find((row) => row.key === 'conflictingheating').qualificationReasons.join(' ')).toMatch(/conflicting evidence/);
  expect(dashboard.rows.find((row) => row.key === 'outsideareaexample').qualificationReasons.join(' ')).toMatch(/outside configured/);
});
