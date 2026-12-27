# Smart Web Advisors AI Business Development Assistant — Milestones 1 and 2

## Repository and deployment match

**Repository used:** `Smartwebadvisors-com/Marketing-powerhouse`. The review branch is based on `origin/baseline/live-2026-12-21` (`4e96c8a`), the preserved live-app baseline, rather than the much older `origin/main` (`5300f91`).

Evidence and caution:

- The build kit names Marketing Powerhouse as preferred host.
- Prior deployment records in this workspace identify Larry's Marketing Powerhouse as the React/Express app served through `larry-powerhouse.p2psites.com`, backed by `/home/lanebot/larry_fleet/src/Marketing-powerhouse` on the fleet host.
- The user-supplied project identifier is `Larry-MarketingPowerhouse.P2PSites.com`. That exact host could not be content-verified from this VM because Cloudflare returned error 1010 to both that name and the previously recorded `larry-powerhouse.p2psites.com`. No DNS or production record was changed.
- The repository has a remote `baseline/live-2026-12-21` branch containing production-only Creative Studio/fleet additions not present on `main`. The repository match is strong, but the canonical branch is unclear: `main` is the default branch while the deployment records match the live baseline. This Milestone 1 branch therefore uses the live baseline and targets it for review, so the diff does not include the unrelated production catch-up payload. The branch-baseline governance gap still needs Larry/reviewer confirmation before any merge or deployment.
- `.github/workflows/ci.yml` runs on pull requests and pushes to `main` only. Pushing this feature branch does not deploy. The separate `swa-tool` repository documents Hostinger auto-deploy for that repository only and was treated as read-only.


## Milestone 2 additions on this branch

Milestone 2 is implemented on top of the Milestone 1 review head. It remains fictional/demo-only and non-deploying.

What works now:

- Evidence-aware complimentary reviews distinguish observed, owner-reported, calculated, hypothetical and unavailable evidence. Inbound interest is intent only, not a strength or business problem. Supported observations can produce a strength and a separate opportunity; unsupported industries are not padded with generic findings.
- Operator-initiated public page research uses safe URL parsing, DNS/private-network checks with connections pinned to the validated addresses, redirect limits, content-type limits, a 300 KB page cap, per-day quota accounting and instruction-like text filtering. Retrieval failures create explicitly unavailable evidence and a manual-evidence fallback; they never fabricate findings. Recurring research is modeled as disabled and cannot be enabled through workspace sync.
- Manual evidence entry labels provenance, confidence, implications, owner questions and access limits.
- Public staging review-request page: `/review-request`; JSON/form endpoint: `/api/public/review-request`. It includes a privacy notice, honeypot, rate limit, duplicate handling, and a separate optional marketing-consent checkbox. Submitting does not enroll the requester in marketing, send outreach, mutate an existing private prospect, reveal whether a matching private record exists, or contact anyone. Exact repeat inbound submissions are idempotent; possible existing records are only flagged for operator review.
- Assessment generation now opens the assessment view immediately and shows business, branch, prepared date/time, status and type. The client preview is editable, and branded exports render the saved edited preview rather than the discarded original sections.
- Branded DOCX and PDF export endpoints are authenticated. Exports use a client-safe payload that excludes private advisor briefing, sales strategy and pricing rationale. PDF pagination/footer behavior is regression-tested with long text; the complimentary export fits one page for the standard fictional examples.
- Paid comprehensive assessments are blocked until scope and engagement are both confirmed. When confirmed, they include explicit unknowns, inquiry funnel math with open estimates separated from decided outcomes, contribution only when every job has revenue and variable cost, evidence conflicts, owners/resources/costs/stop rules, a 30/60/90-day plan and a 45-minute walkthrough agenda. No net-profit, cash or lost-sale claim is invented.
- Private advisor briefing remains visible to the operator in a clearly marked section but is omitted from DOCX/PDF payloads and client text download.
- Business Growth Advisor handoff produces a schema-v2 client record with nulls preserved, evidence/source references, a copyable prompt and manual JSON import. Imports validate schema and client identity before merging. No hosted API or installed 0.9.0 runtime is claimed.
- Integration status distinguishes internal/manual fixture synthesis, manual handoff, unavailable configured runtime and disabled recurring research.

Actual integration status:

- Marketing Powerhouse: repository workflow/reference bundle 0.9.19; user-observed installed 0.9.22 was not available in this repository environment. This branch implements local structured synthesis and does not claim a live MP adapter call.
- Business Growth Advisor: marketplace reference runtime observed 0.8.0; user-observed installed 0.9.0 was not available here. `BGA_RUNTIME_PATH` can point to a local `workflow.py`; without it validation is manual-labeled. A reference runtime capabilities call succeeded locally, but no production runtime or credential exists in this branch.
- No provider enrollment, paid API usage, hosted plugin API, live schedule, crawl campaign or outreach exists.

Milestone 2 regression coverage includes both corrected assessment cases, an unseen industry, unavailable sources, duplicate branches, unknown costs, open estimates/zero denominators, evidence conflicts, cross-client handoff isolation, authenticated exports, edited-preview export behavior, private-payload exclusion, owner-reported intake staying out of findings, public intake consent/privacy handling, stale-save conflicts, research fallback, DNS-pinned SSRF protections, injection-like text filtering, touch-target sizing and PDF pagination.

## What is working in this milestone

- Default-off Business Development navigation flag. Enable locally with `?bizdev=1` or `REACT_APP_BUSINESS_DEV=1`; it remains hidden otherwise.
- Demo mode with fictional `.example` records covering contractor, restaurant, professional firm, referral, duplicate/shared-domain branches, opt-out, missing evidence and inbound assessment request.
- Setup wizard for brand, approved territory, industries, desired customer, service, time zone, research cap and exclusions. Live discovery is not implemented and remains off.
- Today, Prospects, Drafts, Assessments and Results views. Interested/requested-review records sort first. Every prospect shows one recommended next step, reason, owner and date.
- Prominent Pause all control and explicit Demo banner.
- Manual URL, referral and inbound inquiry entry. First source and referral partner are preserved.
- UTF-8 CSV import with header mapping, preview, row errors, duplicate review, suppressed-row labeling, batch history and undo that preserves earlier history/suppressions.
- Normalization for domain, email and phone. Shared domains are flagged as possible branches and never auto-merged.
- Transparent scoring: service fit 25, observed opportunity 30, contactability 20, market relevance 15, freshness/confidence 10. Components display zero/half/full anchors, reasons and evidence IDs. Missing evidence receives no unsupported points. Exclusions and suppressions block regardless of score.
- Draft email creation with concise deterministic copy, warm-referral variant, Edit/Approve/Skip/Ask-for-more-evidence/Never-contact actions. Approving a draft writes a local immutable approval snapshot and never sends. Editing invalidates approval.
- Fictional interested-reply simulation that cancels remaining open tasks for that prospect and creates a requested-review task.
- Complimentary review preview following the supplied one-page structure, with dated evidence and a plain statement that public information cannot establish lost sales, profitability or response speed. Download is editable text in this milestone.
- CSV export with spreadsheet-formula defusing.
- Authenticated same-origin `/api/bizdev` persistence with optimistic workspace revision checks using the existing signed studio session. A stale browser save receives a mergeable conflict instead of erasing public submissions accepted after that browser loaded. The business-development API verifies the operator session independently, so it stays closed even when the rest of Larry's studio is running passwordless. Data defaults to `data/business-development.json`; local demo fallback uses browser storage when the API is unavailable or authentication is disabled. On reconnect, offline records are merged with the server queue by stable IDs and record timestamps before the offline cache is cleared; setup and pause/resume conflicts use their own explicit timestamps. CSV imports are preflighted against a 20 MB client persistence guard; oversized files are rejected with instructions instead of being accepted only in memory.
- Store migration from flat version-zero data into a versioned operator workspace. A timestamped backup is written before every server-side update.

## What is simulated or manual

- All businesses, observations, replies and evidence are fictional/manual. No crawler, public business search, email provider, CRM, calendar or payment provider is connected.
- Complimentary and paid report generation is deterministic local DOCX/PDF output. The Word documents were read and used as structural references only; proprietary documents were not committed.
- The existing studio login is a shared operator password, not per-user tenant isolation. Server data is restricted to authenticated operators, but true multi-account isolation remains a production gap.
- No live outreach is possible in this milestone.

## Reuse matrix

| Source | Version/commit inspected | Working interface or pattern | Reused? | Evidence | Gap / fallback |
| --- | --- | --- | --- | --- | --- |
| `Marketing-powerhouse` | live baseline `4e96c8a`; default `main` `5300f91` also inspected | React 19 + Express, `server/studio.js` auth and JSON persistence, existing plugin/fleet workflows | Yes | tests/build below | Default main is stale relative to the live baseline; merge governance requires review |
| `src/plugin-bundle.json` | bundle `0.9.19`, marketplace commit `a6d720ae…` | quality/campaign/prospecting instruction bundle | Reference only | existing Powerhouse workflow tests pass | User kit observed installed package `0.9.22`; repository bundle is `0.9.19`, so no direct integration claimed |
| `swa-plugin-marketplace` | `b5410e3` | downloadable plugin ZIPs; Marketing Powerhouse ZIP is also `0.9.19` | Instructions/reference only | inspected inventory and archives | Archives are not web APIs; no unreviewed archive executed |
| Email Conversion Architect | `0.2.1+bundle.7785…` | concise invitation/copy guidance | Conceptual only | inspected archive metadata | Not a runtime API |
| Inbox Ready Email Architect | `0.3.1+bundle.0db1…` | email review guidance | Conceptual only | inspected archive metadata | Not a runtime API |
| Directconnect | `613d540` | Supabase user-scoped contacts, statuses, source filtering | Patterns only | inspected `src/pages/Contacts.tsx` | Separate CRM/users/records; no migration or second CRM |
| cited | `b8f6cf7` | SSRF-safe public scan concept, dated scan facts and scoring | Not used in M1 | inspected README and `src/lib/scan/analyze.ts` | Optional provider interface belongs to M2; no visibility score used as revenue-loss evidence |
| swa-tool | `1346aca` | auto-deploy warning/reference | No | inspected README | Treated read-only; no deployment trigger used |
| Business Growth Advisor runtime | user kit says `0.9.0` local Python JSON interface | Not present in this repository | No | not found locally in inspected host repo | Manual handoff gap remains |

## Migration and rollback

Migration is automatic when the server reads older flat JSON without a `version` field: it becomes `version: 1` under `workspaces.operator` and unknown future writes are sanitized into the known collections.

Every PUT writes `data/business-development.json.backup-<timestamp>` before replacing the current file. To roll back:

```sh
node scripts/bizdev-rollback.cjs /path/to/business-development.json.backup-<timestamp>
```

The script first writes a `before-rollback` safety copy, then unions suppression records from the active file into the restored backup so newer opt-outs continue to block drafting. If the active file is malformed, the script salvages suppression keys where possible, warns the operator, and restores the queue paused in Needs attention so drafting cannot resume before review. Suppressions are intentionally fail-closed.

## Five-minute fictional demo script

1. Open the studio with `?bizdev=1` and choose **Business Development**.
2. In **Today**, point out the demo banner and Pause all control. The inbound `.example` request appears first.
3. Open one prospect and inspect the dated source URL, observed fact, possible implication, owner question and transparent score reasons.
4. Open **Drafts**, edit a subject, show approval invalidation, then approve the exact copy. State clearly: approval caused zero sends.
5. Return to **Prospects**, reject one weak prospect and use Never contact on the opt-out demo record.
6. Simulate an interested reply on one candidate; show that it moves into the requested-review path and remaining tasks are cancelled.
7. Generate a complimentary review and download the editable text preview.
8. Open **Import**, show CSV mapping/preview/duplicate review/undo. Reimport does not merge branches or erase suppression.
9. Open **Results** and explain that demo activity is excluded from production totals and no live sends exist.

## Plain-English setup and daily use

Setup: open Business Development, choose Setup, type the territory Larry is allowed to work in, the industries he wants, the service he wants to sell, and any companies to avoid. Save. Until territory is approved, the app stays in demo/manual mode and discovery remains off.

Daily: open Today, review only the small list, read why each business is there, edit or approve a draft, skip weak fits, prepare requested reviews first, then stop. There is no dialer, cold texting, social DM automation, or required phone task.

## Provider capability and cost matrix

| Capability | M1 status | Cost control |
| --- | --- | --- |
| Public business search | Not connected | Milestone 2 requires provider terms, cap, quota and operator-approved territory |
| Firecrawl/equivalent retrieval | Not connected | URL/manual evidence fallback; request/page/runtime caps required |
| Email sending | Not connected | Local drafts only; provider sandbox and test-recipient allowlist required later |
| CRM sync | Not connected | CSV first; no workflows or tags by default |
| AI generation | Not used for M1 demo | Deterministic fallback means demo requires no credentials or paid calls |
| DOCX/PDF generation | Local deterministic exports implemented | No subscription or paid rendering service |
| Calendar booking | Manual | Handoff/manual confirmation first |

## Test evidence

Commands run in this branch:

```sh
CI=true npm test -- --watchAll=false --runInBand
# Milestone 2 current: 12 passed, 12 total; 101 passed, 101 total

npm run build
# Compiled successfully
```

The test suite covers demo seed shape, normalization, duplicate/shared-domain detection, suppression blocking, transparent missing-evidence scoring, CSV formula defense and persistence-size guarding, offline/server merge behavior, complimentary-review citations, authenticated persistence, migration, hidden/default-off feature flag, pause control, setup copy, approval invalidation and approval-without-send behavior.

## UI demo verification

A browser-driven local demo was recorded against the unauthenticated `/api/bizdev` fallback. It verified the five fictional candidates, requested-review ordering, source/evidence/score display, draft approval invalidation with immutable approval history, zero-send approval behavior, rejection, simulated interested reply, complimentary review generation, pause controls, and desktop/tablet/mobile responsiveness (1440px, 768px and 390px). No horizontal overflow was found; measured controls and inputs met the 44px/16px responsive checks.

## Remaining decisions and revised estimate

Decisions needed before Milestone 2:

1. Confirm whether `origin/main` or `baseline/live-2026-12-21` is the canonical long-term target. Current evidence says the live app is closer to the baseline branch, so this PR uses that baseline.
2. Confirm the exact public hostname/project identifier and whether `Larry-MarketingPowerhouse.P2PSites.com` is intended as a new static site, a portal alias, or the existing React app.
3. Choose the approved public business search provider and retrieval provider after terms/quota review.
4. Decide whether authentication should become per-operator accounts before real private prospect data is stored.
5. Decide how DOCX generation should run locally without a new subscription.

Revised effort estimate after inspecting the host and completing the first vertical slice:

- Milestone 1 remaining hardening and hostname/authentication confirmation: 0.5–1 focused session.
- Milestone 2 remaining review hardening, browser evidence review and integration/runtime provisioning if Larry supplies the real plugins: 1 focused session.
- Milestone 3 supervised mailbox/outbox automation with compliance and reconciliation: 4–7 focused sessions.
- Production hardening (true accounts, tenant isolation, deployment reconciliation, migration rehearsal): 2–4 focused sessions.

These are implementation sessions, not calendar promises, and exclude waiting on provider approval, DNS or account access.
