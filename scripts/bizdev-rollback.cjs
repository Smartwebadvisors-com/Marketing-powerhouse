#!/usr/bin/env node
const fs = require("fs");
const path = require("path");

const file = process.env.BIZDEV_DATA_PATH || path.join(__dirname, "..", "data", "business-development.json");
const backup = process.argv[2];

if (!backup) {
  console.error("Usage: node scripts/bizdev-rollback.cjs <backup-file>");
  console.error(`Current data file: ${file}`);
  process.exit(1);
}
const resolved = path.resolve(backup);
if (!fs.existsSync(resolved)) {
  console.error(`Backup not found: ${resolved}`);
  process.exit(1);
}
if (!fs.existsSync(file)) {
  console.error(`Current data file not found: ${file}`);
  process.exit(1);
}
const safety = `${file}.before-rollback-${new Date().toISOString().replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, safety);
fs.copyFileSync(resolved, file);
console.log(`Rolled back ${file} from ${resolved}`);
console.log(`Safety copy written to ${safety}`);
