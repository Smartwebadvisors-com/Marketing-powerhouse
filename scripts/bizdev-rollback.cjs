#!/usr/bin/env node
const fs = require("fs");
const path = require("path");

function operatorWorkspace(store) {
  if (store && typeof store === "object" && store.workspaces && typeof store.workspaces === "object") {
    if (!store.workspaces.operator || typeof store.workspaces.operator !== "object") store.workspaces.operator = {};
    return store.workspaces.operator;
  }
  return store && typeof store === "object" ? store : {};
}

function suppressionKey(item) {
  const s = item && typeof item === "object" ? item : {};
  if (s.id) return `id:${s.id}`;
  return [
    String(s.email || "").toLowerCase(),
    String(s.domain || "").toLowerCase(),
    String(s.phone || "").replace(/\D/g, ""),
    String(s.reason || "").toLowerCase(),
  ].join("|");
}

function mergeCurrentSuppressions(backupStore, currentStore) {
  const backupWorkspace = operatorWorkspace(backupStore);
  const currentWorkspace = operatorWorkspace(currentStore);
  const merged = Array.isArray(backupWorkspace.suppressions) ? [...backupWorkspace.suppressions] : [];
  const seen = new Set(merged.map(suppressionKey));
  for (const item of Array.isArray(currentWorkspace.suppressions) ? currentWorkspace.suppressions : []) {
    const key = suppressionKey(item);
    if (!seen.has(key)) {
      merged.push(item);
      seen.add(key);
    }
  }
  backupWorkspace.suppressions = merged;
  return backupStore;
}

function rollbackDataFile(file, backup) {
  const resolved = path.resolve(backup);
  if (!fs.existsSync(resolved)) throw new Error(`Backup not found: ${resolved}`);
  if (!fs.existsSync(file)) throw new Error(`Current data file not found: ${file}`);
  const safety = `${file}.before-rollback-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  fs.copyFileSync(file, safety);
  let current = null;
  try {
    current = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    current = null;
  }
  const backupData = JSON.parse(fs.readFileSync(resolved, "utf8"));
  const merged = current ? mergeCurrentSuppressions(backupData, current) : backupData;
  fs.writeFileSync(file, JSON.stringify(merged, null, 2));
  return { safety, suppressions: operatorWorkspace(merged).suppressions.length };
}

if (require.main === module) {
  const file = process.env.BIZDEV_DATA_PATH || path.join(__dirname, "..", "data", "business-development.json");
  const backup = process.argv[2];
  if (!backup) {
    console.error("Usage: node scripts/bizdev-rollback.cjs <backup-file>");
    console.error(`Current data file: ${file}`);
    process.exit(1);
  }
  try {
    const result = rollbackDataFile(file, backup);
    console.log(`Rolled back ${file} from ${path.resolve(backup)}`);
    console.log(`Safety copy written to ${result.safety}`);
    console.log(`Suppressions preserved: ${result.suppressions}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { mergeCurrentSuppressions, rollbackDataFile, suppressionKey };
