#!/usr/bin/env node
const { discoverLocalModels, adapterStatus } = require("../server/mpAdapter");

(async () => {
  const discovery = await discoverLocalModels();
  const mp = adapterStatus();
  console.log("Smart Web Advisors local MP model readiness check");
  console.log(`Scope: ${discovery.scope}`);
  console.log(`MP package: ${mp.packageVersion} (expected ${mp.expectedVersion}); skills loaded: ${(mp.loadedSkills || []).length}`);
  console.log(`Discovery status: ${discovery.status}`);
  discovery.candidates.forEach((candidate) => {
    console.log(`- ${candidate.label}: ${candidate.reachable ? candidate.status : `not reachable (${candidate.error})`}`);
    candidate.models.forEach((model) => console.log(`  model: ${model.name}${model.sizeBytes ? ` — ${Math.round(model.sizeBytes / 1024 / 1024 / 1024 * 10) / 10} GB` : ""}`));
  });
  if (!discovery.ok) {
    console.log("\nNo usable local model was found. Nothing was downloaded or changed.");
    console.log("Exact next setup step after Larry approves the download:");
    console.log("1. Install and start Ollama locally on this Windows computer.");
    console.log("2. Run: ollama pull qwen2.5:7b-instruct");
    console.log("3. Start the app again, open Business Development > Setup, choose Discover local models, select qwen2.5:7b-instruct, then run the benign connection check.");
    console.log(`Proposed model download: ${discovery.setup.proposedModel.downloadSize}; license: ${discovery.setup.proposedModel.license}.`);
    console.log(`Hardware guidance: ${discovery.setup.proposedModel.hardware}`);
    process.exitCode = 2;
  }
})().catch((error) => {
  console.error(`Readiness check failed without changing anything: ${error.message}`);
  process.exitCode = 1;
});
