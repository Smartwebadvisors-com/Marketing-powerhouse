import { claimFleetAutoCheckLock, shouldRunFleetAutoCheck } from './fleetAutoCheck';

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
