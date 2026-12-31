# Milestone 5.4 — live prospecting and consulting quality verification

Milestone 5.4 remains a private review build. It improves the existing Larry Marketing Powerhouse Fleet application without activating live public retrieval, external sending, bookings, payments or production deployment. All verification uses fictional businesses, loopback fixture sites, isolated workers and a controlled local/simulated model endpoint.

## What changed

- Fictional `.example` websites are skipped before a worker job is queued and receive the clear status `skipped-demo-domain` instead of repeated expected failures.
- The private app serves a three-row fictional Allentown handyman directory and loopback websites at `/api/bizdev-fixtures/allentown/...` only when private pilot mode is on.
- Actual worker retrieval can complete the full loopback walkthrough: directory retrieval, bounded website research, evidence extraction, preview, explicit selection, import and repeat-import duplicate protection.
- Fixture websites are distinct path tenants on loopback; loopback path identity is considered during dedupe so three fixture businesses sharing `127.0.0.1` are not falsely merged.
- Evidence extraction now distinguishes service qualification gaps, phone-led/after-hours intake gaps and unclear repair-versus-remodel quote paths.
- Consulting actions are evidence-led:
  - service-type/qualification gap → optional service-type selector with **Other**, completion and qualified-inquiry comparison over 30 days, plus friction check;
  - phone-led normal-hours estimate path → after-hours intake test without claiming emergency response;
  - mixed repairs/remodels without clear paths → distinct repair/remodel quote path test;
  - CTA movement is not recommended unless visibility evidence exists.
- Model truthfulness is separated: execution, valid abstention, validation pass, accepted contribution, rejection and fallback have distinct plain-English labels. A rejected model no longer appears as if it passed validation.
- The repeatable comparison harness reports proposed versus actually accepted advice, failure reasons, fallback and benefit. Simulated loopback tests are explicitly labeled. It supports a real loopback Qwen endpoint only when the operator already has one; it never downloads models or uses hosted inference.
- Final supervised email bodies render the opt-out sentence once in drafts, sequence steps and the MIME message verified against the isolated SMTP sink.
- Windows harness execution uses the npm CLI through Node where available and failure detail no longer uses unconditional success wording.
- Express 5 fixture routes are compatible with the production server entry; the fictional fixture endpoints bypass operator login only inside private pilot mode because they contain no real data and must be reachable by the isolated worker.

## Isolated proof

`npm run verify:m54` proves, in one disposable loopback environment:

1. authenticated operator access;
2. three fictional Allentown rows served by the fixture directory;
3. truthful offline/queued state before a worker exists;
4. an actual worker process completing retrieval;
5. two pages retrieved per fixture site;
6. evidence for all three consulting patterns;
7. buyer intent remains unknown and a directory listing never creates marketing consent;
8. explicit selection imports 3/3 and repeat import is blocked as duplicate;
9. `.example` rows are skipped before queueing website jobs;
10. imported evidence produces the practical tracked actions above;
11. the Qwen comparison passes as a labeled simulated loopback test when real Qwen is not configured;
12. public retrieval and live switches remain off in redacted audit output.

This does not prove real public sources, production Fleet connectivity, real Windows Qwen behavior, real sender deliverability or production deployment.

## Windows private preflight

From a clean checkout of the review branch on Windows:

```powershell
cd <checkout>\Marketing-powerhouse
powershell -ExecutionPolicy Bypass -File scripts\windows-m54-preflight.ps1
```

The script checks Node/npm, verifies live activation variables are unset, installs locked dependencies only if missing, runs the labeled simulated model comparison and runs the isolated fixture verification. It does not download models, collect real prospects, send mail or activate anything.

If Larry already has Ollama with `qwen2.5:7b-instruct` installed and running on loopback, the real-model comparison can be run without downloading anything:

```powershell
$env:MP_MODEL_ENDPOINT="http://127.0.0.1:11434/api/generate"
powershell -ExecutionPolicy Bypass -File scripts\windows-m54-preflight.ps1 -RealQwen
Remove-Item Env:MP_MODEL_ENDPOINT
```

If the endpoint is stopped or the model is absent, the script must fail visibly. Do not treat a stopped local model as a Fleet outage.

## Windows fixture walkthrough

1. Use a disposable data file and queue file. Never point them at real operating data.
2. Keep `MP_PRIVATE_PILOT=1` and leave all live activation variables unset.
3. Run `npm run build` and `node server.js`.
4. Sign in locally and open **Business Development → Discovery**.
5. Use **Load fictional Allentown fixture setup**. The source URL is the app's own loopback fixture directory.
6. Save setup and preview. Before a worker starts, the result must honestly say work is queued/offline rather than pretending retrieval succeeded.
7. Start the existing worker with loopback `MP_FLEET_SERVER_URL`, a loopback model endpoint, the private worker token and the same `FLEET_AI_QUEUE_PATH`.
8. Preview again. Confirm three retrieved rows, dated source URLs, excerpts, unknown buyer intent, evidence limits and selected-row counts.
9. Select all three rows and import. Confirm inline feedback says 3/3 imported.
10. Repeat import and confirm duplicate protection.
11. Open each prospect and review evidence. Keystone should show the service-type/qualification gap, Steady the after-hours intake gap and Small Fix the unclear repair/remodel quote paths.
12. Generate complimentary previews only after evidence review. Confirm the action matches the evidence, no invented sales loss appears, and preview/PDF content remain consistent.
13. Test one fictional `.example` manual row and confirm `skipped-demo-domain` appears without repeated worker failures.
14. Confirm pause, offline, failed, empty and partial states remain explicit in queue/audit views.

## Separately gated live pilot checklist

Do not perform this checklist in the private fictional build. Before any future authorized read-only live pilot for up to three Allentown handyman businesses, document all of the following in writing:

- exact public source owner, URL, permission/terms basis and date reviewed;
- robots policy for every approved source and approved business website;
- exact industry and territory approval;
- maximum three rows, page cap, time cap and request delay;
- allowed redirect behavior and proof private/network-internal redirects are rejected;
- worker host identity, queue token storage, network posture and log review;
- retention, suppression synchronization and opt-out enforcement;
- proof no login, form submission, CAPTCHA bypass, crawling outside approved pages, outreach, booking, payment or provider write is enabled;
- proof live/demo stores are separate and exports/backups do not mix them;
- proof the server `MP_LIVE_DISCOVERY_ENABLED=1` and worker `MP_ALLOW_LIVE_PROSPECT_RETRIEVAL=1` are both deliberate, reversible operator settings;
- named rollback/pause owner and the exact command or UI action used to stop retrieval;
- exact activation attestation `I authorize live permitted source retrieval`, date and approver;
- a fresh fictional loopback rehearsal immediately before activation.

A listing, website, email address or phone number is never marketing consent. Buyer intent remains unknown unless the person explicitly requests a review or introduction.

## Sender-owned inbox verification for later

No external sends are part of this milestone. Before any future authorized sender verification, use a sender-owned test inbox and document:

- mailbox ownership/control and authorization date;
- SPF, DKIM, DMARC and reverse DNS expectations;
- exact test recipient, subject and body approved by a human;
- TLS certificate chain and STARTTLS/implicit TLS behavior;
- one manual isolated send result, message ID and provider response;
- reply, bounce and opt-out webhook or inbox-processing evidence;
- suppression propagation and duplicate-send prevention;
- redacted audit entries with secrets and message bodies removed;
- rollback/kill-switch test and owner.

Approval of a message is never a send. A separate deliberate send action and future activation remain required.

## Separate prelaunch verification steps

These are distinct checks; passing one does not prove the others.

### Live discovery

Run the fictional loopback rehearsal, inspect source permission/robots evidence, verify server and worker live switches are off by default, then conduct a separately documented read-only live pilot only after the checklist above. Confirm empty, blocked, failed and partial results are shown truthfully.

### Fleet and local model

Start the Windows worker from the documented command, verify registration, heartbeat age, capabilities, model identity, last success, retry/timeout, offline fallback, disconnect recovery and no duplicate jobs. Repeat with the model stopped and then restored. Do not expose Ollama publicly.

### Mail

Use only the local SMTP sink until sender-owned inbox verification is complete. Verify exact-copy approval, edit invalidation, consent and suppression rechecks, deliberate send, duplicate blocking, replies stopping days 5/12, opt-out, bounce, kill switch and redacted provider events. Confirm zero external delivery.

### Storage and backups

On disposable data, verify atomic writes, timestamped backup creation, backup integrity, restore into a separate temporary file, restart recovery and no demo/live mixing. Keep the original backup untouched.

### Release provenance

Record the exact source commit, PR, CI run, build artifact hash and visible build identity. Verify the only intended host is `https://larry-powerhouse.p2psites.com/` and that the artifact being deployed is the reviewed build. Treat provider-side hooks as unknown until inspected with authorized access.

### Rollback

Before release, identify the previous production artifact/commit, verify its backup or artifact is restorable, rehearse rollback in a disposable environment, name the rollback owner and define smoke tests that trigger rollback. Do not rely on rebuilding during an incident.

## Remaining unverified dependencies

- real public sources, DNS behavior, redirects, robots and permission enforcement;
- production Fleet workers and remote machine health;
- real Windows Qwen quality and 14B behavior;
- production sender DNS, deliverability, replies, bounces and suppression synchronization;
- real consent capture and recipient authorization;
- production persistence, backups, TLS, deployment provenance and rollback;
- provider-side deployment hooks for the Larry hostname.

