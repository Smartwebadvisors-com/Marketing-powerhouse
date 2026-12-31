#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const { validateReleaseTarget, EXPECTED_RELEASE_URL } = require("./releaseTarget.cjs");

function gitCommit() {
  if (process.env.SOURCE_VERSION && /^[0-9a-f]{7,40}$/i.test(process.env.SOURCE_VERSION)) return process.env.SOURCE_VERSION;
  if (process.env.GITHUB_SHA && /^[0-9a-f]{7,40}$/i.test(process.env.GITHUB_SHA)) return process.env.GITHUB_SHA;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: path.resolve(__dirname, ".."), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch (error) {
    return "unknown-commit";
  }
}

const target = validateReleaseTarget(process.env);
if (!target.ok) {
  console.error(`Build blocked: ${target.error}. ${target.detail}`);
  process.exit(1);
}

const root = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const commit = gitCommit();
const buildId = `${commit.slice(0, 12)}-${Date.now().toString(36)}`;
const environment = process.env.MP_APP_ENVIRONMENT || (process.env.CI === "true" ? "ci" : "local-review");
process.env.REACT_APP_BUILD_COMMIT = commit;
process.env.REACT_APP_BUILD_ID = buildId;
process.env.REACT_APP_BUILD_ENVIRONMENT = environment;
process.env.REACT_APP_APP_VERSION = pkg.version;
process.env.REACT_APP_RELEASE_TARGET_MODE = target.configured ? "configured-larry-target" : "review-build-only";
process.env.REACT_APP_EXPECTED_RELEASE_HOST = "larry-powerhouse.p2psites.com";

const buildScript = path.join(root, "node_modules", "react-scripts", "scripts", "build.js");
const result = spawnSync(process.execPath, [buildScript], { cwd: root, env: process.env, stdio: "inherit" });
if (result.status !== 0) process.exit(result.status || 1);

const meta = {
  app: pkg.name,
  version: pkg.version,
  commit,
  buildId,
  environment,
  builtAt: new Date().toISOString(),
  expectedReleaseUrl: EXPECTED_RELEASE_URL,
  releaseTargetMode: target.configured ? "configured-larry-target" : "review-build-only",
  releaseTargetCheck: target,
  publishingPerformed: false,
};
fs.writeFileSync(path.join(root, "build", "build-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
console.log(`Build identity written: ${commit.slice(0, 12)} (${environment}); release target mode ${meta.releaseTargetCheck.mode || "configured-larry-target"}.`);
