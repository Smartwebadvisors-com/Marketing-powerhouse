# Milestone 5.2 supervised email transport and fictional pilot

## Default posture

Live collection and live delivery remain OFF. The SMTP transport is real transport code, but in the private fictional pilot it may connect only to loopback/private isolated mail sinks. No real prospect, customer or external provider may be contacted.

## Server-only SMTP configuration

Set these only in the server environment. Never commit them or place them in browser storage:

```powershell
$env:MP_OUTREACH_DELIVERY_ENABLED="1"
$env:MP_OUTREACH_DELIVERY_ACTIVATION="I authorize supervised outreach delivery"
$env:MP_OUTREACH_TRANSPORT="smtp"
$env:MP_OUTREACH_SMTP_HOST="127.0.0.1"
$env:MP_OUTREACH_SMTP_PORT="<local-sink-port>"
$env:MP_OUTREACH_SMTP_SECURE="0"
$env:MP_OUTREACH_SMTP_STARTTLS="0"
$env:MP_OUTREACH_SENDER_EMAIL="larry@smartwebadvisors.example"
$env:MP_OUTREACH_SENDER_NAME="Larry"
$env:MP_OUTREACH_EVENT_TOKEN="<long-random-test-token>"
```

Optional authentication uses `MP_OUTREACH_SMTP_USERNAME` and `MP_OUTREACH_SMTP_PASSWORD`; AUTH PLAIN or AUTH LOGIN is selected from server capabilities. The password remains server-only and is never written to workspace data. `MP_OUTREACH_KILL_SWITCH=1` is an emergency server-side stop that blocks even fully configured delivery. For a private pilot, a non-loopback/public SMTP host fails closed. `MP_OUTREACH_LIVE_TRANSPORT_ENABLED=1` exists only as a separate future gate and does not authorize live use by itself. Live public discovery likewise requires the server-side `MP_LIVE_DISCOVERY_ENABLED=1` switch and worker-side `MP_ALLOW_LIVE_PROSPECT_RETRIEVAL=1` in addition to the exact activation attestation, territory approval, operator approval and source permissions; both are off in this milestone.

## Verification and dispatch controls

1. Configure SMTP server-side.
2. Run `node server.js` with disposable fictional data.
3. Sign in, open Business Development → Outreach, and choose **Verify SMTP sender transport**.
4. Verification performs only SMTP EHLO/STARTTLS capability plus optional AUTH/MAIL FROM validation and records a redacted configuration hash/sender verification state. It stores no credential and sends no message.
5. Delivery still requires documented consent, exact per-message approval, a separate deliberate send action, current suppression/hold/rechecks, correct sequence timing and matching recipient/subject/body.
6. Editing invalidates approval. Activation alone sends nothing. Startup sends nothing. Replies, opt-outs, bounces, complaints, bookings, conversion events, holds or pause stop later steps.
7. Duplicate sends are blocked by message status, delivery log, outbox state and idempotency key.

## Provider event webhook

`POST /api/bizdev/outreach-provider-event` accepts `Authorization: Bearer <MP_OUTREACH_EVENT_TOKEN>` without a studio cookie because the token is the provider credential. It accepts fictional/test event types `reply`, `optout`, `bounce`, `complaint`, `booking` and `conversion`.

Provider content is classified for explicit review requests but is not stored verbatim. Stored event details are redacted. Generic replies create human reply-triage only; explicit requests create the requested-review lane. Opt-outs/complaints add suppression. All stop remaining follow-up.

## 3-result fictional Allentown PA handyman pilot

In Discovery choose **Load fictional Allentown pilot**. It loads exactly three fictional `.example` rows:

- Keystone Detail Services — form does not ask service type/qualification questions.
- Steady Home Maintenance — no clearly visible after-hours intake for phone-led estimates.
- Small Fix Remodeling — repair and remodel quote paths are not clearly separated.

These are hypotheses only. The button does not approve sources, confirm permission, retrieve live websites, import rows or enable live activation. Review the boxes and preview directly from the visible form (or save setup first for repeatable URL sources), inspect evidence and explicitly select rows before import. Inline CSV remains single-preview-only by design; paste/reload it again after restart.

## Windows private test outline

1. Use Node 22 and a clean checkout of the review branch.
2. Copy fictional demo data or use a new disposable `BIZDEV_DATA_PATH`; never use real prospect data.
3. Run an isolated local SMTP sink on `127.0.0.1` (the automated tests use a test-only sink; do not use a real mailbox provider).
4. Set the server variables above plus `MP_PRIVATE_PILOT=1`, `STUDIO_PASSWORD`, `BIZDEV_DATA_PATH` and `FLEET_AI_QUEUE_PATH`.
5. Run `npm ci`, `npm test -- --watchAll=false --runInBand`, `npm run smoke:bizdev`, `npm run verify:m52`, `npm run verify:m53`, `npm run build`, then `node server.js`.
6. In the browser confirm visible environment/version/build identity, discovery default-off state, pilot setup, evidence review path, generic versus explicit reply behavior, SMTP verification, exact-copy delivery to the isolated sink, duplicate blocking, opt-out suppression and zero external delivery.

## Still unverified live dependencies

Real public directories/feeds, live DNS/redirects, production Fleet workers, real Windows Qwen behavior, public source permission enforcement, production sender DNS/authentication/deliverability, real reply/bounce/complaint webhooks, production persistence/TLS/backups, deployment and rollback are not verified by this milestone. They require separate written activation and a non-production rehearsal.
