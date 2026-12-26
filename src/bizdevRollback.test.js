/**
 * @jest-environment node
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { mergeCurrentSuppressions, rollbackDataFile, salvageSuppressions } = require("../scripts/bizdev-rollback.cjs");

test("rollback preserves opt-outs recorded after the backup", () => {
  const backup = {
    version: 1,
    workspaces: { operator: { suppressions: [{ id: "old", email: "old@example.com", reason: "opt-out" }] } },
  };
  const current = {
    version: 1,
    workspaces: { operator: { suppressions: [
      { id: "old", email: "old@example.com", reason: "opt-out" },
      { id: "new", phone: "5550101", reason: "never-contact" },
    ] } },
  };
  const merged = mergeCurrentSuppressions(JSON.parse(JSON.stringify(backup)), current);
  expect(merged.workspaces.operator.suppressions).toHaveLength(2);
  expect(merged.workspaces.operator.suppressions.map((s) => s.id)).toEqual(["old", "new"]);
});

test("rollbackDataFile writes a safety copy and merged suppression list", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bizdev-rollback-"));
  const file = path.join(dir, "business-development.json");
  const backup = path.join(dir, "backup.json");
  fs.writeFileSync(backup, JSON.stringify({ workspaces: { operator: { suppressions: [] } } }));
  fs.writeFileSync(file, JSON.stringify({ workspaces: { operator: { suppressions: [{ id: "newer", email: "newer@example.com" }] } } }));
  const result = rollbackDataFile(file, backup);
  const restored = JSON.parse(fs.readFileSync(file, "utf8"));
  expect(restored.workspaces.operator.suppressions[0].id).toBe("newer");
  expect(fs.existsSync(result.safety)).toBe(true);
});

test("rollbackDataFile restores a valid backup when the active file is malformed", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bizdev-rollback-damaged-"));
  const file = path.join(dir, "business-development.json");
  const backup = path.join(dir, "backup.json");
  fs.writeFileSync(backup, JSON.stringify({ workspaces: { operator: { suppressions: [{ id: "backup-sup" }] } } }));
  fs.writeFileSync(file, "{\"workspaces\": {\"operator\": {\"suppressions\": [{\"id\": \"post-backup-optout\", \"email\": \"newer@example.com\", \"reason\": \"opt-out\"}] damaged");
  const result = rollbackDataFile(file, backup);
  const restored = JSON.parse(fs.readFileSync(file, "utf8"));
  expect(restored.workspaces.operator.suppressions.map((item) => item.id)).toEqual(expect.arrayContaining(["backup-sup", "post-backup-optout"]));
  expect(restored.workspaces.operator.paused).toBe(true);
  expect(Date.parse(restored.workspaces.operator.pausedAt)).toBeGreaterThan(0);
  expect(result.warnings[0]).toMatch(/malformed/);
  expect(fs.readFileSync(result.safety, "utf8")).toContain("post-backup-optout");
});

test("salvage does not treat prospects as opt-outs when damage occurs before suppressions", () => {
  const damagedBeforeSuppressions = JSON.stringify({
    workspaces: { operator: {
      organizations: [{ id: "org1", domain: "ordinary.example" }],
      contacts: [{ id: "ct1", email: "owner@ordinary.example", phone: "5550101" }],
    } },
  }).slice(0, 120);
  expect(salvageSuppressions(damagedBeforeSuppressions)).toEqual([]);
});
