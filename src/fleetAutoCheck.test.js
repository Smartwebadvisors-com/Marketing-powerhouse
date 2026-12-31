import { claimFleetAutoCheckLock, shouldRunFleetAutoCheck, workspacesMateriallyEqual } from './fleetAutoCheck';

function automation(overrides = {}) {
  return {
    enabled: true,
    autoCheck: true,
    paused: false,
    intervalMinutes: 60,
    lastRunAt: '2026-02-03T14:00:00.000Z',
    ...overrides,
  };
}

test('open-app automatic due checks are opt-in and honor pause and interval with fake clocks', () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-02-03T14:59:00.000Z'));
  expect(shouldRunFleetAutoCheck(automation())).toBe(false);
  jest.setSystemTime(new Date('2026-02-03T15:00:00.000Z'));
  expect(shouldRunFleetAutoCheck(automation())).toBe(true);
  expect(shouldRunFleetAutoCheck(automation({ enabled: false }))).toBe(false);
  expect(shouldRunFleetAutoCheck(automation({ autoCheck: false }))).toBe(false);
  expect(shouldRunFleetAutoCheck(automation({ paused: true }))).toBe(false);
  expect(shouldRunFleetAutoCheck(automation({ lastRunAt: '' }))).toBe(true);
  jest.useRealTimers();
});

test('cross-tab auto-check lock rejects a second tab until expiry and survives reload-shaped storage', () => {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
  };
  const now = Date.parse('2026-02-03T15:00:00.000Z');
  expect(claimFleetAutoCheckLock(storage, { owner: 'tab-a', now, ttlMs: 120000 })).toBe(true);
  expect(claimFleetAutoCheckLock(storage, { owner: 'tab-b', now: now + 1000, ttlMs: 120000 })).toBe(false);
  expect(claimFleetAutoCheckLock(storage, { owner: 'tab-a', now: now + 1000, ttlMs: 120000 })).toBe(true);
  expect(claimFleetAutoCheckLock(storage, { owner: 'tab-b', now: now + 121000, ttlMs: 120000 })).toBe(true);
  const reloaded = JSON.parse(storage.getItem('mp.bizdev.fleetAutoCheckLock'));
  expect(reloaded.owner).toBe('tab-b');
});

import { seedDemoState, mergeWorkspaceStates } from './bizdevLogic';
import { runDueRecurringFleetDiscovery, updateFleetDiscoveryAutomation } from './fleetIntelligence';

test('stale tabs cannot duplicate a completed recurring slot after the cross-tab lease expires', () => {
  const base = seedDemoState();
  updateFleetDiscoveryAutomation(base, { industry: 'Home Services', geography: 'Demo County', timeZone: 'America/New_York', enabled: true, autoCheck: true, dailyCap: 3, intervalMinutes: 60 });
  const a = JSON.parse(JSON.stringify(base));
  const b = JSON.parse(JSON.stringify(base));
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
  };
  const aTime = Date.parse('2026-02-03T14:00:00.000Z');
  const bTime = Date.parse('2026-02-03T14:02:30.000Z');
  expect(shouldRunFleetAutoCheck(a.fleetDiscoveryAutomation, new Date(aTime).toISOString())).toBe(true);
  expect(claimFleetAutoCheckLock(storage, { owner: 'tab-a', now: aTime, ttlMs: 120000 })).toBe(true);
  const aRun = runDueRecurringFleetDiscovery(a, { now: new Date(aTime).toISOString(), scenario: 'healthy' });
  expect(aRun.run.status).not.toBe('restart-duplicate');
  expect(shouldRunFleetAutoCheck(b.fleetDiscoveryAutomation, new Date(bTime).toISOString())).toBe(true);
  expect(claimFleetAutoCheckLock(storage, { owner: 'tab-b', now: bTime, ttlMs: 120000 })).toBe(true);
  const bRun = runDueRecurringFleetDiscovery(b, { now: new Date(bTime).toISOString(), scenario: 'healthy' });
  expect(bRun.run.runKey).toBe(aRun.run.runKey);
  const merged = mergeWorkspaceStates(a, b);
  expect(merged.fleetDiscoveryRuns.filter((run) => run.runKey === aRun.run.runKey)).toHaveLength(1);
  expect(merged.fleetDiscoveryAutomation.runHistory.filter((run) => run.runKey === aRun.run.runKey)).toHaveLength(1);

  const nextSlotState = JSON.parse(JSON.stringify(merged));
  const cappedNext = runDueRecurringFleetDiscovery(nextSlotState, { now: '2026-02-03T15:00:00.000Z', scenario: 'healthy' });
  expect(cappedNext.skipped).toBe(true);
  expect(cappedNext.reason).toBe('daily-cap');
  const reloaded = mergeWorkspaceStates(JSON.parse(JSON.stringify(merged)), JSON.parse(JSON.stringify(merged)));
  expect(reloaded.fleetDiscoveryRuns.filter((run) => run.runKey === aRun.run.runKey)).toHaveLength(1);
});


test('a real later recurring slot is not blocked by a stale run timestamp inside the prior hour', () => {
  const state = seedDemoState();
  updateFleetDiscoveryAutomation(state, { industry: 'Home Services', geography: 'Demo County', timeZone: 'America/New_York', enabled: true, autoCheck: true, dailyCap: 10, intervalMinutes: 60 });
  state.fleetDiscoveryAutomation.lastRunAt = '2026-02-03T14:02:30.000Z';
  expect(shouldRunFleetAutoCheck(state.fleetDiscoveryAutomation, '2026-02-03T14:59:00.000Z')).toBe(false);
  expect(shouldRunFleetAutoCheck(state.fleetDiscoveryAutomation, '2026-02-03T15:00:00.000Z')).toBe(true);
  const next = runDueRecurringFleetDiscovery(state, { now: '2026-02-03T15:00:00.000Z', scenario: 'healthy' });
  expect(next.skipped).toBe(false);
  expect(next.run.runKey).not.toBe('recurring:2026-02-03:491702');
});


test('automatic workspace synchronization treats removals and pending imports as divergence', () => {
  const base = seedDemoState();
  const sameButNewerSave = JSON.parse(JSON.stringify(base));
  sameButNewerSave.updatedAt = '2026-02-03T14:00:00.000Z';
  sameButNewerSave.revision = 9;
  expect(workspacesMateriallyEqual(base, sameButNewerSave)).toBe(true);
  const reordered = JSON.parse(JSON.stringify(base));
  reordered.setup = Object.fromEntries(Object.keys(reordered.setup).reverse().map((key) => [key, reordered.setup[key]]));
  expect(workspacesMateriallyEqual(base, reordered)).toBe(true);

  const undone = JSON.parse(JSON.stringify(base));
  undone.organizations = undone.organizations.filter((org) => !/Inbound Review Request Co/i.test(org.name));
  expect(workspacesMateriallyEqual(base, undone)).toBe(false);

  const pendingImport = JSON.parse(JSON.stringify(base));
  pendingImport.organizations.unshift({ id: 'org-pending', name: 'Cedar Mountain Plumbing', createdAt: '2026-02-03T14:00:00.000Z' });
  expect(workspacesMateriallyEqual(base, pendingImport)).toBe(false);
});


test('local midnight does not bypass a longer recurring interval slot', () => {
  const automation = { enabled: true, autoCheck: true, paused: false, intervalMinutes: 10080, timeZone: 'America/New_York', lastRunAt: '2026-02-02T12:00:00.000Z' };
  expect(shouldRunFleetAutoCheck(automation, '2026-02-03T05:00:00.000Z')).toBe(false);
  expect(shouldRunFleetAutoCheck(automation, '2026-02-09T12:00:00.000Z')).toBe(true);
});
