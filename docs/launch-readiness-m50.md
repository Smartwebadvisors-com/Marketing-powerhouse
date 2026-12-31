# Milestone 5.0 — launch readiness verification (never publish or activate)

Milestone 5.0 adds a minimal public health endpoint, an authenticated launch-readiness report, a repeatable disposable backup/restore rehearsal, and a consolidated Windows/private review path. It does **not** publish, deploy, activate live discovery, send outreach, connect providers or authorize release.

## What the server verifies

`GET /api/health` is intentionally public and minimal: service name, liveness/status and time only. It contains no workspace data, local paths, model endpoints, tokens or provider details.

`GET /api/bizdev/launch-readiness` requires the operator session. It reports:

- authentication required for business-development records;
- operator-only data isolation and cross-client evidence rejection;
- private-pilot safe defaults, live retrieval/activation off, recurring research off and external routing off;
- absence of external delivery, live commerce, provider-write, paid prospect-job or external-provider markers;
- workspace and queue readability;
- timestamped backup support and rollback-script presence;
- redacted local file/queue details;
- launch authorization explicitly **false** and activation **off**;
- release checklist and rollback plan.

A passing report uses status `verification-pass-launch-blocked`: local safety checks pass, but launch remains blocked until Larry separately approves and verifies real dependencies.

## Repeatable verification

Windows PowerShell from the repository root:

```powershell
npm ci
npm run build
node scripts\verify-m50-launch.cjs
```

or:

```powershell
npm run verify:m50
```

The harness uses a disposable temporary workspace and queue by default. To inspect artifacts, choose a folder first:

```powershell
$env:M50_VERIFY_ROOT = "$env:TEMP\m50-launch-review"
node scripts\verify-m50-launch.cjs
```

It verifies:

1. public health is minimal and secret-free;
2. anonymous workspace/readiness access returns 401;
3. wrong password fails and operator login succeeds;
4. readiness is authenticated, redacted, safe by default and launch-blocked;
5. paid browser-key override and live research/search/intake/GHL paths fail closed;
6. disposable writes create timestamped backups;
7. malformed active data can be rolled back with `scripts/bizdev-rollback.cjs`;
8. rollback creates a safety copy, restores the selected pre-write marker, salvages opt-outs and pauses the workspace;
9. restored data survives a server restart;
10. the Milestone 4.6 customer journey regression passes;
11. the Milestone 4.5 worker/discovery regression passes.

A successful fixture run does **not** verify real Fleet connectivity, real Qwen quality, public websites, deliverability, production persistence, deployment or rollback on the production host.

## Windows private walkthrough

Use only fictional `.example` data and local/disposable files.

1. Install Node 22, then run `npm ci` and `npm run build`.
2. Choose a disposable data folder, for example `$env:TEMP\swa-private-release`.
3. Set environment variables in PowerShell:

```powershell
$env:BIZDEV_DATA_PATH = "$env:TEMP\swa-private-release\business-development.json"
$env:FLEET_AI_QUEUE_PATH = "$env:TEMP\swa-private-release\fleet-ai-queue.json"
$env:STUDIO_PASSWORD = "choose-a-local-test-password"
$env:FLEET_AI_WORKER_TOKEN = "choose-a-local-test-token"
$env:MP_PRIVATE_PILOT = "1"
```

4. Start with `node server.js`, open the printed local address and sign in.
5. Open **Business Development → Release** and compare the client-side audit with the authenticated server launch-readiness checks.
6. Confirm the release page says launch is not authorized and activation is off.
7. Walk the fictional journey: discovery preview/import, evidence review, complimentary assessment, consent-aware outreach preview, unsubscribe/reply stop, mock calendar, mock checkout and paid handoff. Nothing should send, book, charge or publish.
8. Run `npm run verify:m50` in a second PowerShell window for the backup/restore rehearsal.
9. Inspect the rollback output and safety copy location. Do not use production data for this rehearsal.

## Release checklist before any future launch decision

Larry must separately approve and evidence every item below:

- merge/release authorization and exact commit;
- production host, TLS/domain, process owner, port/proxy and deployment/rollback owner;
- production authentication and operator-account issuance;
- production backup retention, restore rehearsal and safety-copy handling;
- real Fleet worker connectivity and Windows Qwen behavior on target machines;
- approved target industries, territory, sources, robots/terms permission, rate/page/time limits and retention;
- live suppression synchronization and pause authority;
- real consent capture before any marketing follow-up;
- sandbox-tested email delivery, reply ingestion, calendar, payment, refund, cancellation and webhook behavior;
- verified Smart Web Advisors logo and final brand/accessibility review;
- monitoring, audit review, incident pause procedure and data-retention decision;
- final negative test proving no paid/hosted AI fallback, external inference or provider write is enabled.

Do not activate the exact server-side live retrieval phrase or any provider writes as part of this build/test milestone.

## Rollback plan

1. Stop the application and preserve the active data file; do not delete backups or safety copies.
2. Choose the newest timestamped `business-development.json.backup-*` file created before the problematic write.
3. Run:

```powershell
node scripts\bizdev-rollback.cjs <backup-file>
```

with `BIZDEV_DATA_PATH` pointed at the target disposable or approved data file.

4. Restart the application, sign in and verify restored records, suppressions and pause state.
5. If rollback reports malformed active data, inspect the `.before-rollback-*` safety copy before resuming or writing again.
6. Document the exact backup filename, safety copy, operator, time and reason before any future production use.
