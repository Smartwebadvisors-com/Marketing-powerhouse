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

function extractBalancedObjects(text, startIndex) {
  const objects = [];
  let inArray = false;
  let inString = false;
  let escaped = false;
  let objectDepth = 0;
  let objectStart = -1;
  for (let i = startIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (!inArray) {
      if (ch === "[") inArray = true;
      continue;
    }
    if (ch === "{") {
      if (objectDepth === 0) objectStart = i;
      objectDepth += 1;
    } else if (ch === "}" && objectDepth > 0) {
      objectDepth -= 1;
      if (objectDepth === 0 && objectStart >= 0) {
        objects.push(text.slice(objectStart, i + 1));
        objectStart = -1;
      }
    } else if (ch === "]" && objectDepth === 0) break;
  }
  return objects;
}

function salvageSuppressions(text) {
  const salvaged = [];
  const seen = new Set();
  const add = (item) => {
    if (!item || typeof item !== "object") return;
    if (!item.email && !item.domain && !item.phone) return;
    const key = suppressionKey(item);
    if (seen.has(key)) return;
    seen.add(key);
    salvaged.push({ source: "malformed-file salvage", reason: "opt-out", ...item });
  };
  let searchFrom = 0;
  while (searchFrom < text.length) {
    const keyIndex = text.indexOf('"suppressions"', searchFrom);
    if (keyIndex === -1) break;
    extractBalancedObjects(text, keyIndex).forEach((chunk) => {
      try {
        add(JSON.parse(chunk));
      } catch {
        // Individual malformed objects are supplemented by the scalar scan below.
      }
    });
    searchFrom = keyIndex + '"suppressions"'.length;
  }
  const firstSuppressionKey = text.indexOf('"suppressions"');
  if (firstSuppressionKey !== -1) {
    const arrayStart = text.indexOf("[", firstSuppressionKey);
    if (arrayStart !== -1) {
      const arrayEnd = text.indexOf("]", arrayStart);
      const nextCollection = text.slice(arrayStart + 1).search(/\n\s*"(assessments|outcomes|importBatches|organizations|contacts|evidence|activities|drafts|approvals|tasks)"\s*:/);
      const candidates = [text.length, arrayStart + 20000];
      if (arrayEnd !== -1) candidates.push(arrayEnd + 1);
      if (nextCollection !== -1) candidates.push(arrayStart + 1 + nextCollection);
      const scalarSection = text.slice(arrayStart, Math.min(...candidates));
      const scalarPatterns = [
        ["email", /"email"\s*:\s*"([^"]+)"/g],
        ["domain", /"domain"\s*:\s*"([^"]+)"/g],
        ["phone", /"phone"\s*:\s*"([^"]+)"/g],
      ];
      scalarPatterns.forEach(([field, pattern]) => {
        for (const match of scalarSection.matchAll(pattern)) {
          add({ id: `salvaged_${field}_${match[1].replace(/[^a-z0-9]+/gi, "_")}`, [field]: match[1] });
        }
      });
    }
  }
  return salvaged;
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
  const currentText = fs.readFileSync(file, "utf8");
  const backupData = JSON.parse(fs.readFileSync(resolved, "utf8"));
  const warnings = [];
  let merged;
  if (current) {
    merged = mergeCurrentSuppressions(backupData, current);
  } else {
    const salvaged = salvageSuppressions(currentText);
    merged = mergeCurrentSuppressions(backupData, { workspaces: { operator: { suppressions: salvaged } } });
    const workspace = operatorWorkspace(merged);
    workspace.paused = true;
    workspace.pausedAt = new Date().toISOString();
    if (workspace.setup && typeof workspace.setup === "object") workspace.setup.connectionStatus = "Needs attention";
    warnings.push(salvaged.length
      ? `Active file was malformed; salvaged ${salvaged.length} suppression key(s) and paused the restored queue for operator review.`
      : "Active file was malformed; no suppressions could be recovered, so the restored queue was paused for operator review. Inspect the safety copy before resuming.");
  }
  fs.writeFileSync(file, JSON.stringify(merged, null, 2));
  return { safety, suppressions: operatorWorkspace(merged).suppressions.length, warnings };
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
    result.warnings.forEach((warning) => console.warn(`Warning: ${warning}`));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { mergeCurrentSuppressions, rollbackDataFile, salvageSuppressions, suppressionKey };
