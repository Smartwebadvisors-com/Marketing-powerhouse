# Milestone 5.3 — Fleet discovery workers and supervised SMTP adapters

Milestone 5.3 makes the existing adapter boundaries more explicit and production-capable while keeping them disabled by default. The private review build still uses fictional `.example` data, loopback sources, a controlled model fixture and an isolated SMTP sink only. No live collection, external delivery, provider write, deployment or activation is performed.

## What is now wired end to end

### Fleet discovery and worker control

- Operator-approved source configuration feeds server preview, durable queue jobs, authenticated worker leasing, deterministic retrieval, website evidence, dedupe, explicit selected-row import, qualification and report evidence.
- Workers register and heartbeat through `POST /api/fleet-ai/worker/heartbeat` using the bearer worker token. Job claim remains separate through `/api/fleet-ai/worker/poll`; completion requires the active lease token.
- Worker records preserve registration time, heartbeat age, capabilities, model interface, timeout/retry settings, last success, last failure and actionable failure detail. Public inference-port declarations are rejected.
- Expired leases recover without duplicating jobs. Failed jobs retry within bounded attempts and terminal failures remain visible.
- Local inference is limited to loopback/private Ollama or OpenAI-compatible endpoints. Cloud-backed model names and paid/hosted fallback are blocked. Retrieval itself is deterministic and continues safely when the model is unavailable.
- Public retrieval requires both server-side `MP_LIVE_DISCOVERY_ENABLED=1` and worker-side `MP_ALLOW_LIVE_PROSPECT_RETRIEVAL=1`, in addition to the exact activation attestation, territory approval, operator approval and per-source permissions. These switches are off in review.

### Supervised SMTP and provider events

- SMTP uses real EHLO, STARTTLS/implicit TLS, AUTH PLAIN or AUTH LOGIN, MAIL FROM, RCPT TO, DATA, dot-stuffing and deterministic Message-ID handling.
- Sender verification is configuration-hash bound and fresh for 24 hours. Credentials remain server-only and are never written to workspace data.
- External plaintext SMTP fails closed. In the private pilot only loopback/private isolated sinks are allowed.
- Production-capable external delivery is implemented but not permitted unless the app is outside the private pilot and the separate `MP_OUTREACH_LIVE_TRANSPORT_ENABLED=1` gate is deliberately configured after activation.
- `MP_OUTREACH_KILL_SWITCH=1` blocks all delivery immediately even when other settings are complete.
- Exact recipient/subject/body approval, documented consent, suppression/hold/reply/bounce/booking rechecks, step ordering, stale-step review, separate deliberate send confirmation and idempotency remain mandatory for initial messages and follow-ups.
- Authenticated provider events use `Authorization: Bearer <MP_OUTREACH_EVENT_TOKEN>` with constant-time token comparison. Reply, bounce, complaint and opt-out content is redacted; generic replies and explicit review requests are separated; suppression and task cancellation are applied.

## Windows isolated verification

Use a clean checkout and Node 22. Do not use real prospects, real inboxes, real source URLs or production credentials.

```powershell
cd <repository>
npm ci
npm test -- --watchAll=false --runInBand
npm run smoke:bizdev
npm run verify:m45
npm run verify:m52
npm run verify:m53
npm run build
```

What these prove:

- `verify:m45` starts the production Express server, fixture directory/websites/model endpoint and the real worker process. It covers offline disconnect, pause/resume, retry/recovery, heartbeat/registration/last success, bounded website evidence, controlled local model contract, selected import, repeat-import dedupe and redacted diagnostics.
- `verify:m52` starts the production server and isolated SMTP sink. It covers sender verification, exact-copy delivery, duplicate blocking, redacted audit, generic reply handling and opt-out suppression.
- `verify:m53` aggregates those same-code-path checks with adapter unit regressions, invalid setup, stale lease recovery, kill switch, import-selection UX implementation and security labels.

A loopback model endpoint is only a contract fixture. It is not proof of real Qwen quality. Fixture directories/sites are not proof of public sources, DNS, robots interpretation or real Fleet connectivity.

## Windows worker startup and diagnostics

Local private verification worker:

```powershell
cd <repository>
$env:MP_FLEET_SERVER_URL='http://127.0.0.1:<app-port>'
$env:MP_MODEL_ENDPOINT='http://127.0.0.1:11434/api/generate'
$env:MP_MODEL_NAME='qwen2.5:7b-instruct'
$env:FLEET_AI_WORKER_TOKEN='<local-test-token>'
node scripts\fleet-ai-worker.cjs
```

Run once for diagnostics:

```powershell
node scripts\fleet-ai-worker.cjs --once
```

Stop with Ctrl+C in the visible worker window. The app never auto-starts the worker. After reboot, start it deliberately again.

For a future authorized remote Fleet worker, `MP_FLEET_SERVER_URL` may be the authenticated HTTPS Fleet app. The model endpoint must still be loopback/private to that worker's own network. Do not expose Ollama publicly, do not place model credentials in the browser and do not use cloud-backed model names. Remote Fleet connectivity remains unverified in this milestone.

The Discovery preflight shows worker heartbeat age/status, capabilities, model identity, timeout/retry, last success/failure, queue counts, duplicate active keys, pause state, actionable failures and the separation between simulated fixture proof, local worker status and unverified remote status.

## Future activation checklist — separate written approval required

Do not perform these steps from the review branch. They are prerequisites Larry must approve separately before any live use:

1. Confirm exact reviewed commit, stacked dependencies, backup, rollback artifact and Larry-only target `https://larry-powerhouse.p2psites.com/`.
2. Resolve the provider-side deployment path and prove no Hostinger/MarketingPowerhouse.com hook can publish the build.
3. Configure production persistence, TLS, authentication, backup/restore, monitoring and secret storage.
4. Document exact permitted free sources, source URLs, permission/terms/robots review, territory, industries, retention, suppression synchronization, row/page/time/rate limits and pause ownership.
5. Set server `MP_LIVE_DISCOVERY_ENABLED=1` and worker `MP_ALLOW_LIVE_PROSPECT_RETRIEVAL=1` only after the written source/territory approval. Keep both off otherwise.
6. Verify each worker is outbound-polling, uses a private/local model endpoint, does not expose inference publicly and uses the correct production worker token.
7. Rehearse one final isolated fixture retrieval, offline/reconnect, stale lease recovery and pause before enabling live retrieval.
8. For email, document consent language and capture proof, sender identity, mailbox provider, SPF/DKIM/DMARC ownership, inbound webhook mapping, bounce/complaint/opt-out handling, suppression synchronization and support ownership.
9. Configure SMTP with TLS/STARTTLS and server-only credentials. Verify the sender against a non-production sink first. Only after separate approval consider `MP_OUTREACH_LIVE_TRANSPORT_ENABLED=1` outside private pilot.
10. Configure the provider to post authenticated reply/bounce/complaint/opt-out events to the server webhook. Rehearse with fictional events before any real recipient exists.
11. Confirm `MP_OUTREACH_KILL_SWITCH` is documented and the operator knows how to set it and restart the server.
12. Record activation date, approver, exact environment variable names (never secret values), artifact hash, data backup and rollback owner.

## Rollback checklist

1. Set `MP_OUTREACH_KILL_SWITCH=1` and restart/reload the server process if delivery must stop immediately.
2. Pause workspace discovery and Fleet queue in the UI/API; stop worker windows deliberately.
3. Remove live discovery/delivery environment switches; keep private-pilot isolation on until reviewed.
4. Revoke/rotate worker and provider tokens through the operator-managed secret store if exposure is suspected.
5. Restore the prior application artifact using the Larry-only release/rollback procedure in `docs/larry-target-audit-m52.md`.
6. Restore data backup only if corruption occurred; otherwise preserve newer data and reconcile manually.
7. Verify visible build identity, login, health, Business Development, preflight, delivery blocked state and zero queued external work.
8. Record rollback time, cause, restored SHA/artifact hash, data differences and remaining manual follow-up.

## Remaining unverified dependencies

Real public directories/feeds, real DNS/redirect behavior, production Fleet workers, real Windows Qwen 2.5 quality, remote worker connectivity, production SMTP authentication/deliverability/TLS certificates, real mailbox provider webhooks, real consent capture, production persistence/backups/monitoring, deployment/rollback and provider-side Larry-site hooks remain unverified. Fixture success must not be reported as live verification.
