#!/usr/bin/env node
const { validateReleaseTarget } = require("./releaseTarget.cjs");
const result = validateReleaseTarget(process.env);
console.log(JSON.stringify(result, null, 2));
process.exit(result.ok ? 0 : 1);
