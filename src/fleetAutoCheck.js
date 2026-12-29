import { recurringFleetSlot } from "./fleetIntelligence";

export function shouldRunFleetAutoCheck(automation, now = new Date().toISOString()) {
  if (!automation?.enabled || !automation?.autoCheck || automation?.paused) return false;
  const last = Date.parse(automation.lastRunAt || "");
  if (!Number.isFinite(last)) return true;
  return recurringFleetSlot(automation, new Date(last).toISOString()) !== recurringFleetSlot(automation, now);
}


export function workspacesMateriallyEqual(left, right) {
  if (!left || !right) return false;
  const normalize = (workspace) => ({ ...workspace, updatedAt: "", revision: 0 });
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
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
