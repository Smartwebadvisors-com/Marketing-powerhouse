# Milestone 5.1 — Live-capable prospecting controls and supervised delivery (development build)

Milestone 5.1 builds the control plane for operator-controlled discovery and supervised outreach in the existing Fleet application. It is still a development/test build: live discovery, real sending, schedules, production deployment and provider writes remain disabled.

## What changed

- Owner-facing draft and follow-up copy now summarizes evidence naturally instead of copying raw directory/fixture wording. Unsafe or instruction-like retrieved text is replaced with a safe evidence-limit statement.
- A built-in **fictional three-business handyman-pattern pilot** models only anonymized `.example` website patterns:
  - mixed repair services with a basic name/email/message form and no service-type/qualification questions;
  - many job types with phone-led estimates and no clearly visible after-hours intake path;
  - small repairs and larger remodels sharing one quote form without clearly separate quote paths.
- Those patterns are hypotheses only. They do not establish consent, buyer intent, confusion, sales loss, demand or business impact. No real Allentown prospect names, websites, observations or contact details are stored or hardcoded.
- Fleet worker readiness diagnostics now report heartbeat age/status, capabilities, advertised models/interface, timeout/retry metadata, latest completed model identity when available, duplicate active idempotency keys, offline fallback behavior, and explicit simulated/local/remote status separation.
- Preflight includes operator-managed Windows worker start/stop instructions. The app never auto-starts a worker or installs a hidden service.
- Default persistence is now split:
  - `data/business-development.demo.json` when `BIZDEV_DEMO` is unset or not `0`;
  - `data/business-development.json` only when `BIZDEV_DEMO=0`;
  - `BIZDEV_DATA_PATH` still wins for isolated tests and rehearsals.
- A server-side supervised delivery control plane exists behind separate default-off controls. In this milestone the only implemented adapter is a disposable local mock JSONL outbox. No real provider adapter or external delivery is implemented.

## Delivery safety model

Approval alone never sends. Activation alone never sends. Startup never sends. Queueing a simulated message never uses the delivery endpoint. A separate deliberate POST/button action must provide the exact recipient, subject, body, approval hash and confirmation phrase:

```text
send exact approved message
```

Immediately before mock delivery the server rechecks:

- separate delivery enablement and exact activation phrase;
- sender identity configuration and private-pilot `.example` address policy;
- exact immutable approval snapshot and hash;
- exact configured sender identity;
- prior-step confirmed delivery before day 5 or day 12;
- documented marketing consent basis and capture date;
- suppression/unsubscribe state;
- reply, opt-out, bounce, complaint, booking or conversion stop events;
- workspace pause and research hold;
- organization terminal states and interested/review-requested state;
- evidence-routing gate;
- due date, 14-day stale approved-step cutoff and attempt cap;
- unsubscribe instructions in the exact body;
- active outbox and prior delivery idempotency.

The redacted delivery audit stores hashes, adapter, timestamps, approval/idempotency keys and simulation markers, not the body or plaintext recipient. The local mock envelope does contain the exact fictional message because it is the disposable test double for a future provider adapter.

## Server controls for isolated verification

These are intentionally absent by default. Do not set them in production or for real prospects.

```powershell
$env:MP_OUTREACH_DELIVERY_ENABLED='1'
$env:MP_OUTREACH_DELIVERY_ACTIVATION='I authorize supervised outreach delivery'
$env:MP_OUTREACH_SENDER_EMAIL='larry@smartwebadvisors.example'
$env:MP_OUTREACH_SENDER_NAME='Larry'
$env:MP_OUTREACH_MOCK_OUTBOX_PATH='<disposable-folder>\mock-outbox.jsonl'
```

Removing any one control blocks delivery. There is no implementation for a live provider in this milestone.

## Windows private walkthrough

Use Node 22 if available; the CI target is Node 22. Use only disposable fictional data.

1. Check out the 5.1 review branch and run `npm ci`.
2. Create a disposable folder, for example `<disposable-folder>`.
3. In PowerShell:

```powershell
cd <repository>
$env:BIZDEV_DATA_PATH='<disposable-folder>\business-development.json'
$env:FLEET_AI_QUEUE_PATH='<disposable-folder>\fleet-ai-queue.json'
$env:STUDIO_PASSWORD='<local-test-password>'
$env:FLEET_AI_WORKER_TOKEN='<local-test-token>'
$env:MP_PRIVATE_PILOT='1'
$env:MP_MODEL_ENDPOINT='<local-ollama-generate-endpoint>'
$env:MP_MODEL_NAME='qwen2.5:7b-instruct'
npm run build
node server.js
```

4. Sign in locally and open **Business Development → Discovery**.
5. Save only fictional/loopback approved sources or use the built-in fictional adapters. Confirm territory, industries, permissions, caps, robots/rate-limit understanding, preview-before-import and pause controls. Pasted manual CSV/JSON is intentionally single-preview-only and is not stored; paste it again after reload or use an approved URL for a repeatable source.
6. Open **Prospecting Fleet preflight**. Confirm:
   - worker heartbeat age/status and capabilities;
   - advertised model/interface, timeout and retry metadata;
   - duplicate active key count;
   - deterministic offline fallback explanation;
   - simulated/local/remote status separation;
   - start/stop instructions.
7. To exercise the worker, start it visibly in a second PowerShell window:

```powershell
cd <repository>
$env:MP_FLEET_SERVER_URL='<local-app-url>'
$env:MP_MODEL_ENDPOINT='<local-ollama-generate-endpoint>'
$env:MP_MODEL_NAME='qwen2.5:7b-instruct'
$env:FLEET_AI_WORKER_TOKEN='<local-test-token>'
node scripts\fleet-ai-worker.cjs --once
```

For a persistent operator-managed visible window:

```powershell
Start-Process powershell -ArgumentList '-NoExit','-Command','cd <repository>; node scripts\fleet-ai-worker.cjs'
```

Stop it with Ctrl+C or by closing that visible window. Do not install a hidden service for this rehearsal. After reboot, start it deliberately again.

8. Preview the fictional three-business handyman-pattern source. Confirm all rows are `.example`, provenance/date/source note are visible, buyer intent is not verified, contact eligibility is separate, and each implication is labeled as a hypothesis.
9. Import selected rows, review evidence explicitly, and inspect generated owner questions/drafts. Copy should read naturally and must not include “fictional directory row”, fixture labels or unsafe retrieved instructions.
10. For supervised delivery verification only, stop the server, set the five mock delivery variables shown above, restart, approve exact copy, then use the separate **Send exact approved mock copy** button. Confirm the response says mock/local only and the redacted delivery log contains hashes.
11. Record a fictional reply or opt-out and confirm later steps stop. Edit approved copy and confirm approval invalidates. Repeat the send action and confirm duplicate delivery is blocked.
12. Run local validation:

```powershell
npm test -- --watchAll=false
npm run build
node scripts\bizdev-e2e-smoke.cjs
node scripts\pilot-check.cjs
node scripts\check-m42-quality.cjs
node scripts\verify-m50-launch.cjs
node scripts\verify-m51-supervised.cjs
```

## Real Fleet/Qwen/live behavior still unverified

Verified here means local fictional fixtures, loopback/mock adapters, server gates and deterministic worker control-plane behavior. It does **not** verify:

- real public directories, websites, DNS, robots responses, redirects or rate limiting;
- production Fleet connectivity or other machines;
- real Windows Qwen quality/latency, including the installed but untested 14B model;
- real sender identity, DNS/authentication, deliverability, reply ingestion, unsubscribe synchronization, bounce classification or mailbox access;
- real calendar, CRM, payment or booking providers;
- production persistence, TLS/domain, backup retention, deployment or rollback.

## Separate activation checklist

Before any future live discovery or real delivery is even considered, document all of the following in writing and test them in a non-production rehearsal:

1. Exact territories, industries, exclusions, row/page/time/rate caps and retention period approved by Larry.
2. Exact source owner/URL, permission/terms basis, robots policy, approved linked-business website scope and suppression synchronization.
3. Proof retrieval remains read-only: no login, form submission, crawling beyond approved pages, credential use or data enrichment beyond minimization rules.
4. Worker host identity, network posture, no public inference port, token storage, logging review and pause/rollback ownership.
5. Real local Qwen model identity/latency/quality on the target machine; deterministic fallback behavior when stopped or slow.
6. Data-protection review for prospect/contact storage, correction/deletion, audit retention and breach response.
7. Consent language, evidence of consent capture, unsubscribe workflow, suppression propagation and reply/bounce/booking stop ingestion.
8. Sender domain identity, SPF/DKIM/DMARC or equivalent provider authentication, mailbox ownership, reply monitoring and complaint handling.
9. Exact provider adapter implementation/review, secrets storage, provider write scopes, rate limits, error reconciliation and test-recipient procedure.
10. Human approval workflow proving exact recipient/subject/body/step review, change invalidation and deliberate send separation.
11. Non-production end-to-end rehearsal with test mailboxes owned by the operator, followed by explicit written activation naming date, approver, environment and rollback trigger.

Until every item is separately approved, live discovery and real delivery remain off.
