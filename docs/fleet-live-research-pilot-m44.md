# Milestone 4.4 — live prospect discovery and research pilot

Milestone 4.4 builds the future live pilot inside the existing Larry Marketing Powerhouse Fleet application while keeping live public collection **off**. It extends Milestone 4.3 rather than replacing it. The private build still uses only fictional `.example` data, isolated loopback/private servers and deterministic worker retrieval.

## Operator-facing pilot

In **Business Development → Discovery**, the approved-source setup now exposes plain-English controls for:

- target industries, service area and exclusions;
- approved directory/feed, referral inbox, inbound export, manual CSV or manual URL sources;
- rows per source;
- website pages per business;
- seconds per website;
- delay between retrieval requests;
- preview, explicit row selection, import, schedule and pause;
- discovery audit refresh.

The audit view shows prospect retrieval/enrichment jobs, failures, evidence-review activity, imports and research holds without exposing secrets. Empty, offline, stale and failed states remain visible instead of being filled with weak prospects.

## Bounded website research

A worker no longer retrieves only one page. For each approved business website it may follow a small number of same-origin research links such as contact, services, booking, quote or about pages. It does not follow login, account, cart, checkout, payment, offsite or form-submission links and never submits a form.

The worker enforces:

- a page cap of 1–5 pages per website;
- a whole-website time budget of 5–60 seconds;
- a configurable delay before every retrieval request, including robots.txt;
- manual same-origin redirect handling only;
- byte, content-type and timeout limits;
- robots.txt disallow rules;
- private-network and embedded-credential rejection;
- untrusted-text filtering and minimized evidence retention.

Retrieved page count, follow-up errors, source URL, retrieval date, excerpt, missing information and evidence limits are preserved. Unreachable sites and empty results are surfaced honestly.

## Daily ranked shortlist

Approved-source previews and imported workspace records produce a daily ranked research shortlist. Each row separates:

- source URL and source/observation date;
- supporting excerpt;
- verified observation from hypothesis;
- confidence;
- missing information;
- potential business impact without revenue invention;
- specific service fit;
- owner question;
- exactly one recommended action.

Research priority is still not verified need, buying intent or permission to contact. A contact address or score alone never qualifies a buyer. Requested reviews rank first; actionable warm introductions rank ahead of generic evidence collection. A single organization should not receive both a draft-like task and a generic collect-evidence instruction for the same underlying contradiction.

## Optional local Qwen enrichment

The deterministic evidence rules are the fallback and are sufficient to render the shortlist. If the trusted Fleet/local worker is available, one daily idempotent `prospect-shortlist-enrichment` job may ask local Qwen to select among server-supplied row, action and evidence IDs, or abstain. A missing local model does not block deterministic website/source retrieval: the worker advertises only retrieval capability in that state and never leases text-generation work. Workspace pause renders the deterministic shortlist without enqueueing enrichment work.

The model may not author prose, invent a business, infer lost revenue, create buying intent or choose outreach. The server rejects unknown row/action/evidence IDs, mixed selection-plus-abstention output and non-JSON output. Rejected, queued, unavailable and failed enrichment are distinct from validated use. Validated model selection can only reorder/annotate a row using supplied IDs; it never bypasses evidence review, draft gates, warm-introduction rules or no-send controls. While one enrichment job is already queued or leased, later previews reuse that active job instead of accumulating stale offline jobs; after it finishes, changed evidence can create a new dated/idempotent job.

## Consistent action routing and research holds

The shared routing layer now supports an operator research hold. A held business displays one consistent non-contact action: review evidence or release the hold explicitly. Holds block outreach eligibility and are recorded in audit activity. They do not delete evidence or suppression.

Today, prospect cards, drafts, pipeline and server-side gates use the same evidence state. Draft-like tasks are suppressed when the business actually needs evidence collection, refresh, reconciliation or a hold review. Requested reviews remain first unless the operator explicitly places that record on hold; then the hold is the only consistent non-contact action. Otherwise commitments come next, then warm/evidence-review actions, then generic research. Priority labels include branch names when present so same-name branches are not visually conflated.

## Complimentary assessment handoff

A human-reviewed supported opportunity can still generate a complimentary assessment draft through the existing Marketing Powerhouse/Business Growth Advisor path. The Business Growth Advisor handoff remains a validated manual/local prompt path unless a trusted local runtime is separately configured. Generating a review does not send it, book anything or create marketing consent.

## Live activation boundary

Live public retrieval is built but deliberately off. Server-side validation blocks public sources unless all of the following are true outside private pilot mode:

1. discovery and operator approval are explicitly enabled;
2. target industries and service area are configured;
3. sources are individually permission-confirmed and operator-approved;
4. the exact activation phrase is present: `I authorize live permitted source retrieval`;
5. the service area/territory is separately approved;
6. the destination uses HTTPS and does not resolve or redirect to private/network-internal addresses;
7. the Fleet worker environment also explicitly allows live prospect retrieval.

The operator UI in this private build always saves live activation as disabled. Changing activation is a separate future operator decision, not part of normal preview setup.

Direct operator-initiated public website research also fails closed outside the private pilot until the same activation, source and territory prerequisites are complete. Blocked attempts are audited. In the private fictional pilot, external website research remains blocked by pilot safety.

## Separate activation checklist

Before Larry activates any live source or territory, document all items below in writing:

- exact source owner, URL, permission/terms basis and robots policy;
- exact industries and territory approved by Larry;
- maximum rows, pages, seconds and request delay;
- retention period, suppression synchronization and opt-out enforcement;
- worker host identity, private network posture, queue token storage and log review;
- production DNS behavior and certificate/redirect expectations;
- proof that no login, form submission, crawling beyond approved pages, outreach, booking, payment or provider write is enabled;
- proof that local inference endpoints are installed/trusted and no paid or hosted inference fallback exists;
- rollback/pause procedure and the person authorized to pause;
- one non-production end-to-end rehearsal with fictional data immediately before activation;
- exact activation attestation, date, approver and territory approval.

Do not activate merely because a source is free, a model is local, or a zero-paid flag is set.

## Windows private walkthrough

From a clean Windows checkout of the review PR:

1. Install Node 22 and run `npm ci`.
2. Copy `data/business-development.example.json` to a temporary private data file if you want a clean workspace; do not use real data.
3. Set `BIZDEV_DATA_PATH` to that temporary file and `FLEET_AI_QUEUE_PATH` to a temporary queue file.
4. Keep `MP_PRIVATE_PILOT=1`. Do not set live activation variables.
5. Run `npm run build`, then `node server.js`.
6. Open the local app, sign in with the private studio password, and open **Business Development → Discovery**.
7. Use only loopback fixtures such as `http://127.0.0.1:<port>/directory.csv` or paste fictional `.example` manual rows.
8. Confirm source permission and approvals, save setup, preview, inspect the daily shortlist, select rows explicitly and import.
9. Start the local worker with a loopback `MP_FLEET_SERVER_URL`, loopback `MP_MODEL_ENDPOINT`, worker token and no model downloads. The deterministic retrieval path does not require a model.
10. Preview again after worker completion; verify bounded website follow-up evidence, source URL/date/excerpt, missing information, one action and honest offline/failure labels.
11. Repeat preview/import and confirm duplicates stay blocked. Pause scheduled discovery and confirm no due run occurs.
12. Hold research on one business and confirm the same non-contact action in Today/Prospects and zero outreach eligibility.
13. Review evidence explicitly for a supported opportunity before generating a complimentary review. Confirm no send, booking, payment or external call occurs.
14. Open the audit panel and confirm jobs, failures, imports, evidence reviews and holds are visible.

The local Qwen enrichment lane is optional. If Ollama/Qwen is unavailable or returns invalid selections, the UI must still show deterministic evidence fallback. Never install or download a model as part of this walkthrough.

## Verification boundary

This milestone's automated coverage exercises parser and worker code end to end against isolated fictional sources, including follow-up website research, repeat imports, robots denial, redirects, worker failure/offline behavior, invalid model selections, pause behavior, no paid calls and no outreach. Real public websites, real directories, production Fleet connectivity, live DNS behavior and live source permission enforcement remain unverified until a separate approved activation rehearsal.
