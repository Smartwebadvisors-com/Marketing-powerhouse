# Devin task: integrate SWA Creative Studio into Marketing Powerhouse

You are implementing a first-party Creative Studio module in my existing Marketing Powerhouse application. Do not build a disconnected standalone product, replace the existing app, duplicate its brand or campaign data, or deploy to production without my authorization.

The attached source handoff contains the complete installed SWA Creative Studio release, v1.0.0-rc.4, under `plugin-source/`. Preserve it as an immutable vendor snapshot (include both manifests and all original files), and implement your adaptations separately. Read `README.md`, `source-metadata.json`, `MARKETING_POWERHOUSE_INTEGRATION.md`, all creative director references and scripts, and the entire evaluation directory.

## Required first steps
1. Inspect the actual Marketing Powerhouse repository, application architecture, authentication and authorization, tenancy, existing campaign/brand/asset models, creative features, provider integrations, queue/storage infrastructure, conventions, deployment and tests. Do not assume a framework or database.
2. Verify source hashes against `source-metadata.json`; run the unmodified source's local regression suite. Identify exactly which capabilities are implemented in Python, which are instruction-driven, and which depend on native ChatGPT tools or external APIs.
3. Return a concise implementation plan, the files/modules to change, dependencies, data migrations, risks and a rollback strategy. Reuse existing infrastructure; avoid replacing working systems. Use a dedicated feature branch.

## Implementation
4. Add Creative Studio to Marketing Powerhouse navigation and its existing brand/client/campaign workspace. Let a campaign brief create a creative job with explicit approved copy, brand assets, deliverable specs, rights, and budget. Introduce one source of truth for assets and revisions; support originals, generated candidates, approved masters, edits, proofs, social exports and QA evidence.
5. Adapt the creative director's routing and reference documents into versioned orchestration policies. Wrap existing Python production functions/CLI in a validated, tenant-scoped execution boundary. No arbitrary commands, user-supplied filesystem roots or unsafe path access.
6. Add provider adapters behind capability flags for image generation/editing and, later, optional motion/video generation; use the app's existing integration layer when possible. Use approved model configuration and server-side secret references. Never present unsupported capabilities as working. Build deterministic local edit, typography/logo, verification, preflight, and proof workflows before paid generation.
7. Add bounded review/correction workflow: review actual artifacts, retain evidence and original attempts, permit at most two corrective attempts, preserve untouched regions when required, and prevent commercial release when rights or required QA fail. Add usage/cost reservations and reconciliation with explicit approvals and no live paid test by default.
8. Connect completed approved assets back to the originating campaign and allow export/download. Marketing Powerhouse remains responsible for downstream scheduling/publishing; no post/send without explicit approval.
9. Implement the tests and security gates defined in the integration brief. Preserve the original 45-run benchmark protocol and use separate host/integration tests. Report actual evidence rather than claiming inherited acceptance. Run in staging with mocked providers first.

## Deliverables
- Source inventory and confirmed integration plan.
- Reviewed feature branch with migrations, adapter interfaces, module UI, service/worker implementation, tests, documentation, and configuration template with no real keys.
- Baseline and post-change test outputs, limitations, provider setup/credential checklist, staging verification and rollback instructions.
- A short demo using synthetic brand and campaign data that generates or imports a candidate (mock provider is fine), performs deterministic branded layout, reviews evidence, approves a master and attaches an export back to a Marketing Powerhouse campaign.

Work incrementally. Stop before paid API calls, external publication, destructive migration, secrets exposure or production deployment; ask for authorization and report the consequence. Do not alter the installed ChatGPT plugin itself.
