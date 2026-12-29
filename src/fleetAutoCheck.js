import { recurringRunKey } from "./fleetIntelligence";

export function shouldRunFleetAutoCheck(automation, now = new Date().toISOString()) {
  if (!automation?.enabled || !automation?.autoCheck || automation?.paused) return false;
  const last = Date.parse(automation.lastRunAt || "");
  if (!Number.isFinite(last)) return true;
  return recurringRunKey(automation, new Date(last).toISOString()) !== recurringRunKey(automation, now);
}

export function claimFleetAutoCheckLock(storage, { key = "mp.bizdev.fleetAutoCheckLock", owner, now = Date.now(), ttlMs = 120000 } = {}) {
  if (!storage || !owner) return false;
  try {
    const existing = JSON.parse(storage.getItem(key) || "null");
    if (existing && existing.owner !== owner && Number(existing.expiresAt) > now) return false;
    storage.setItem(key, JSON.stringify({ owner, expiresAt: now + ttlMs }));
    const confirm = JSON.parse(storage.getItem(key) || "null");
    return confirm?.owner === owner && Number(confirm.expiresAt) > now;
  } catch {
    return false;
  }
}
