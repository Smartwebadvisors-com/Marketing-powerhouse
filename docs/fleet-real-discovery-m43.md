# Milestone 4.3 — real-world prospect discovery and qualification

Milestone 4.3 adds a default-off, operator-approved discovery path for the existing Larry Marketing Powerhouse Fleet application. It is designed for plain-English review: Larry should see why a business is worth researching, what evidence is missing, what to verify, and the single next step. Research priority is never represented as verified sales qualification or buying intent.

## Private-build boundary

This build is private and fictional only:

- discovery is disabled by default and requires explicit operator approval;
- only isolated loopback/private sources or operator-supplied fictional `.example` rows are permitted in private pilot mode;
- no live discovery, production access, Hostinger access, deployment, outreach, booking, payment, provider write or merge is enabled;
- retrieval is deterministic parsing only — no AI inference is attempted, executed or required;
- if a worker is offline, evidence retrieval remains queued and the UI says so instead of inventing evidence;
- manual CSV/referral content is used for the current preview only and is stripped before workspace persistence.

## What the connector does

The connector supports four operator-approved input paths:

1. **Directory/feed connector** — CSV, JSON or simple HTML directory rows read from an approved source URL.
2. **Business website evidence retrieval** — bounded read-only retrieval through the existing Fleet worker queue.
3. **Manual CSV or referral rows** — pasted by the operator for a single preview.
4. **Manual business website URL** — a single operator-supplied URL whose public text is retrieved through a worker for evidence.

Inbound requests and referrals remain first-class. Referral rows produce a warm-introduction next step and partner-directed draft wording rather than a cold pitch.

## Plain-English setup

In **Business Development → Discovery → Approved-source discovery setup**, configure:

- target industries;
- service area;
- exclusions;
- approved source URLs, one per line;
- optional manual CSV/referral rows;
- source type and format;
- rows-per-source limit;
- whether business website evidence may be retrieved;
- schedule interval and pause controls;
- source permission/robots confirmation;
- explicit source and operator preview approvals.

Nothing runs merely because a URL is present. The operator must save the setup, preview, inspect evidence and select rows before import. Built-in fictional preview rows also start unselected.

## Retrieval safeguards

The server and worker enforce these controls:

- loopback/private-only retrieval while private pilot mode is enabled;
- public live retrieval requires separate future activation and is blocked in this build;
- embedded credentials and non-HTTP(S) URLs are rejected;
- redirects are manual, bounded and cross-origin redirects are rejected;
- responses are time-, size- and content-type-bounded;
- robots.txt is read before retrieval and disallowed paths fail closed;
- fetched text is untrusted: HTML/scripts/styles and instruction-like text are removed or ignored;
- only minimized facts, short excerpts, source URLs, dates, retrieval status and evidence limits are retained;
- jobs use dated idempotency keys so repeat previews, retries and restarts within the same UTC date do not duplicate queue work, while a later date may refresh evidence once;
- terminal worker failures are reused and surfaced as failures instead of being hidden behind endless retry jobs;
- offline workers produce an explicit queued/offline state, not fabricated research.

## Qualification model

The connector reports separate concepts:

- **research priority score** — whether the record is worth operator research;
- **evidence strength** — supported, limited or missing;
- **buyer intent** — unknown, requested review or unverified referral;
- **sales qualification** — always unverified at discovery time;
- **one next step** — collect evidence, refresh stale evidence, reconcile conflicts, review a supported opportunity, prepare a complimentary assessment or use a warm introduction.

A contact address, industry fit, geography fit or score alone never qualifies a buyer. Supported opportunities require human review. Weak, stale, conflicting or missing evidence routes to research rather than draft creation or outreach.

The walkthrough regressions are encoded as tests:

- Riverbend Plumbing: buried request-a-call evidence may justify human review and then a complimentary assessment; no lost-sales claim is made.
- Harborlight Rehab: an unverified partner referral routes to a warm introduction, not a cold pitch.
- Northstar Books: events/context without a supported opportunity routes only to evidence collection, never a draft.
- duplicate Solid Rock-style rows stay blocked and are not imported repeatedly.

## Scheduling and offline recovery

Schedules are opt-in and run only while the app is open. There is no hidden background scheduler in this build. Due checks are interval/slot based, pause-aware and recorded in plain language. Queue leases expire safely and can be recovered by the existing Fleet queue retry behavior. Repeating a due slot or retrying a failed worker does not create duplicate jobs because idempotency keys are stable.

## Server-side import gates

`POST /api/bizdev/prospect-discovery/preview` validates setup, permissions, source safety, robots/worker status, evidence strength, duplicates, suppression, exclusions, conflicts, staleness and target fit.

`POST /api/bizdev/prospect-discovery/import` requires:

- the current workspace revision;
- explicit selected candidate keys;
- server-recalculated importability;
- no duplicate, suppression, exclusion, conflict or out-of-scope row.

Import creates organizations, contacts, dated evidence records, source provenance and pipeline entries only. Import approval is not evidence review: a supported opportunity still needs the explicit operator evidence-review step before a draft invitation or complimentary-assessment lane. New complimentary assessments, drafts and outreach tasks are also gated server-side; weak, stale, conflicting or missing evidence cannot be bypassed by editing browser state. Import does not create outreach, send anything, book anything or claim buyer intent.

## Future live activation prerequisites

Live public source retrieval is not authorized by this milestone. Before any future live use, a separate operator-approved activation must document and implement:

1. the exact approved sources, permissions, robots policy, rate limits and terms of use;
2. the exact live activation attestation and who approved it;
3. production deployment approval for the operator-managed Fleet installation;
4. worker identity, network location, logging, secrets storage and rollback procedure;
5. DNS resolution pinning/validation for public destinations and redirect policy, plus tamper-evident worker job/evidence references so future imports cannot rely on editable client-supplied preview JSON;
6. data-minimization, retention, suppression sync and opt-out enforcement;
7. a test plan using non-production data before the first live row;
8. confirmation that no paid AI or external inference path is enabled.

The activation phrase constant is `I authorize live permitted source retrieval`; merely setting configuration or a price/zero-paid flag is not activation.

## Deployment prerequisite for the Fleet target

No non-secret documented release mechanism in this repository currently authorizes this workspace to update the original Fleet installation automatically. Existing documentation records the original Fleet installation as a separate operator-managed application. CI produces a build artifact but does not deploy it.

## Verification scope in this build

Locally exercised here:

- real CSV parsing and deterministic website evidence extraction;
- the real Fleet worker execution path against isolated fictional loopback-shaped responses;
- queueing, idempotent repeat previews, offline/empty states, robots denial and redirect rejection;
- server-side setup, preview, import, duplicate, suppression and revision gates;
- stale evidence, unsafe instruction-like input and weak-contact qualification regression cases;
- draft/outreach evidence gates and honest deterministic/no-inference labeling.

Still untested here:

- real public websites, real directories, real referrals or production data;
- real Windows/Fleet worker connectivity for this milestone;
- live activation, production deployment, rollback or live source permissions;
- any live outreach, booking, payment or provider write.
