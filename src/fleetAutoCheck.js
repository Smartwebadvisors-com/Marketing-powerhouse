export function shouldRunFleetAutoCheck(automation, now = new Date().toISOString()) {
  if (!automation?.enabled || !automation?.autoCheck || automation?.paused) return false;
  const intervalMs = Math.max(60, Number(automation.intervalMinutes) || 1440) * 60000;
  const last = Date.parse(automation.lastRunAt || "");
  return !Number.isFinite(last) || Date.parse(now) - last >= intervalMs;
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
