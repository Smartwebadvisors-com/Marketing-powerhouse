# Smart Web Advisors AI Business Development Assistant — Milestones 1, 2 and 2.5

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
- Assessment generation now opens the assessment view immediately and shows business, branch, prepared date/time, status and type. A single saved structured client document drives the editable document, accurate paginated PDF preview, branded Word export and branded PDF export. Editing or deleting a block updates that same document; exports do not regenerate stale sections.
- Branded DOCX and PDF export endpoints are authenticated. Exports use the saved client-safe document and omit technical readiness, integration provenance, scores, setup state, sales notes, private advisor briefing and pricing rationale. Complimentary exports fit one readable page for both standard fictional Main cases in regression verification. Report headers use the validated offline Smart Web Advisors logo when `server/assets/smart-web-advisors-logo.png` is present and valid; otherwise they keep the single existing text wordmark and never invent a substitute. Each generated report ends with one separate compact Next step invitation linking manually to `https://smartwebadvisors.com/contact/`; it causes no navigation, submission or outreach by itself.
- Paid comprehensive assessments are blocked until scope and engagement are both confirmed. When confirmed, they include explicit unknowns, inquiry funnel math with open estimates separated from decided outcomes, contribution only when every job has revenue and variable cost, evidence conflicts, owners/resources/costs/stop rules, a 30/60/90-day plan and a 45-minute walkthrough agenda. No net-profit, cash or lost-sale claim is invented.
- Private advisor briefing remains visible to the operator in a clearly marked section but is omitted from DOCX/PDF payloads and client text download.
- Business Growth Advisor handoff produces a schema-v2 client record with nulls preserved, evidence/source references, a copyable prompt and manual JSON import. Imports validate schema and client identity before merging. No hosted API or installed 0.9.0 runtime is claimed.
- Integration status distinguishes internal/manual fixture synthesis, manual handoff, unavailable configured runtime and disabled recurring research.

Actual integration status:

- Marketing Powerhouse: exact private package `0.9.22` is verified for local adapter use. Fifteen skill files load server-side. A loopback-only local model adapter now supports an already-installed no-cost Ollama `/api/generate` or OpenAI-compatible `/chat/completions` interface through `MP_MODEL_ENDPOINT`/`MP_MODEL_NAME`; output must match the validated evidence-reference schema before use. This VM has no verified authorized local model endpoint, so live MP inference remains unverified and deterministic synthesis remains explicitly labeled. The committed `0.9.19` bundle remains only a labeled fallback when exact files are absent.
- Business Growth Advisor: exact private package `0.9.0` is verified for local adapter use. Its workflow runtime interface reports `0.7.0`; capabilities, intake, validation, assessment report and calculation executed through the app in local fictional-data smoke tests. The older `0.8.0` reference is no longer auto-discovered or required.
- No provider enrollment, paid API usage, hosted plugin API, live schedule, crawl campaign or outreach exists.

Milestone 2 regression coverage includes both corrected assessment cases, an unseen industry, unavailable sources, duplicate branches, unknown costs, open estimates/zero denominators, evidence conflicts, cross-client handoff isolation, authenticated exports, edited-preview export behavior, private-payload exclusion, owner-reported intake staying out of findings, public intake consent/privacy handling, stale-save conflicts, research fallback, DNS-pinned SSRF protections, injection-like text filtering, touch-target sizing and PDF pagination.

## Milestone 2.5 adapter additions on this branch

Milestone 2.5 remains fictional/demo-only and non-deploying. It does not upload or commit private plugin source archives.

What works now:

- Server-side adapter checks are configurable and visible in plain English. Marketing Powerhouse uses `MP_PLUGIN_PATH`/`MARKETING_POWERHOUSE_PLUGIN_PATH` for an authorized plugin directory and optional `MP_RUNTIME_PATH`/`MP_RUNTIME_ARGS` for a JSON stdin/stdout runtime. If no directory is configured, the already committed project bundle `src/plugin-bundle.json` is loaded as authorized reference material.
- Marketing Powerhouse exact package `0.9.22` was privately supplied and verified locally. Source-intelligence, brand-profile, strategy/customer-journey, local-services/conversion, prospecting and quality-review skill files are loaded and hashed server-side. This is real skill loading, not model inference. No executable assessment/model inference runtime is present in the handoff, so live inference remains unavailable and is labeled as such; no simulated live success is shown.
- Business Growth Advisor exact package `0.9.0` was privately supplied and verified locally. `BGA_RUNTIME_PATH` can point to its supported local `workflow.py`; the adapter exercises capabilities, schema-v2 intake, validation, report generation and, only with explicit financial scenario inputs, calculation. Inputs and outputs are bounded JSON objects with a timeout, fixed operation allowlist, no shell interpolation and no request-controlled runtime paths.
- Exact endpoint smoke verification through the app succeeded locally: BGA `0.9.0` package with runtime interface `0.7.0` executed intake, validation, report and a paid unit-economics calculation; the fictional $1,000 price / $650 variable-cost scenario returned contribution per unit `350`. The missing-data inbound case executed intake/validation/report with readiness `needs_confirmation`, 4 readiness gaps, 3 intake questions and no calculation. Arithmetic is not business validation.
- Complimentary and paid generation call the server integration endpoint while using the current operator workspace. Evidence snapshots are validated to the selected client only, are never written by the endpoint, and cannot reference another client's evidence. Per-client identity, assessment business and BGA client ID mismatches are rejected.
- Adapter output is private operator provenance. Client DOCX/PDF/text payloads exclude integration metadata, runtime paths, advisor notes, pricing/sales strategy and private briefing.
- Evidence wording now distinguishes successful retrieval, fixture examples that were not retrieved, owner statements, blocked evidence, missing/unreachable evidence and unavailable evidence. Reports only claim retrieval when retrieval succeeded.
- Inbound complimentary review remains interest-only and uses a friendly intake summary, one decision question and one useful evidence request instead of repeated unavailable fields.
- The paid plan keeps the prominent remodeling-estimate recommendation once in the structured plan, uses concise 30/60/90 ownership/resources/measure/stop-rule lines, separates the two labeled hypotheses, and removes repeated recommendation text and near-duplicate questions.
- Branded PDF exports use buffered accurate page totals, a Unicode font when available, punctuation cleanup, heading space reservation and duplicate recommendation suppression. The concise complimentary sample remains one page.
- Optional paid unit-economics inputs are scenario inputs only. Empty or unknown currency, period, price or cost fields do not become profit claims and do not run a calculation.

Milestone 2.5 regression coverage adds adapter version mismatch, configured executable runtime execution, missing/unconfigured runtime, BGA capabilities/intake/validation/report/calculation, evidence-snapshot client isolation, cross-client rejection, derived and incomplete financial inputs, retrieval-state export labels, accurate one-page complimentary export behavior, duplicate recommendation suppression, private integration provenance exclusion, evidence changes in an unseen industry, and zero-send preservation.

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

## Milestone 2.5 follow-up document and model boundaries

- Owner-facing complimentary reports now use branded text-wordmark headers, restrained navy/teal sections, readable embedded type, highlighted next-action cards, concise owner-friendly copy and balanced spacing. Inbound requests remain interest-only intake: thank the owner, ask what decision matters, request one useful page/screenshot/inquiry outcome, and avoid invented visits, diagnoses, unavailable strengths or unavailable opportunities. Solid Rock keeps the clear remodeling-service description, buried contact step, why-it-matters explanation, one prominent estimate action, 30-day qualified-inquiry comparison, and clearly separated hypotheses. Demo wording now says plainly that fictional sample URLs were not visited or retrieved; internal setup/territory boilerplate stays out of client reports.
- The canonical document stores ordered heading/paragraph/emphasis/bullet blocks. The on-screen editor mutates those blocks, the server-rendered inline PDF preview reads the saved assessment, and DOCX/PDF exports iterate the same blocks. Required fictional-demo disclosure is a locked block. Operator-only integration status remains outside the client document.
- MP local inference is loopback-only by design: non-loopback endpoints are rejected before any data is sent, and DNS answers for the configured host must resolve exclusively to loopback. The operator Setup view includes a Windows-safe connection check that sends only a benign JSON prompt to the configured model—never client evidence—and reports success or the exact failure. Prompts include authorized skill instructions and the selected client's evidence only after the operator configures a local endpoint. Valid output must include the five workflow coverage entries plus evidence-ID-backed findings/recommendations. Complimentary model output replaces the deterministic action section; paid output is appended to Decision and recommendation. Missing endpoint/model, non-loopback configuration, timeout, malformed JSON and schema violations all fall back with explicit unclaimed-inference provenance.
- No verified authorized no-cost local model is installed in this build VM. Controlled loopback fixtures prove the adapter wiring, evidence-change propagation, redaction and error handling; they are tests only and are not represented as real AI execution.
- Numeric assessment inputs blur on mouse-wheel interaction so scrolling cannot silently change financial scenario values.
- BGA local workflow execution is preserved. Python resolution is portable: `BGA_PYTHON_EXECUTABLE` is honored first, then the platform-appropriate `python`/`python3` commands. This supports Windows launchers that map `python3` to installed Python as well as direct `python` installs.

## What is simulated or manual

- All businesses, observations, replies and evidence are fictional/manual. No crawler, public business search, email provider, CRM, calendar or payment provider is connected.
- Complimentary and paid report generation is deterministic local DOCX/PDF output. The Word documents were read and used as structural references only; proprietary documents were not committed.
- The existing studio login is a shared operator password, not per-user tenant isolation. Server data is restricted to authenticated operators, but true multi-account isolation remains a production gap.
- No live outreach is possible in this milestone.

## Reuse matrix

| Source | Version/commit inspected | Working interface or pattern | Reused? | Evidence | Gap / fallback |
| --- | --- | --- | --- | --- | --- |
| `Marketing-powerhouse` | live baseline `4e96c8a`; default `main` `5300f91` also inspected | React 19 + Express, `server/studio.js` auth and JSON persistence, existing plugin/fleet workflows | Yes | tests/build below | Default main is stale relative to the live baseline; merge governance requires review |
| `src/plugin-bundle.json` | bundle `0.9.19`, marketplace commit `a6d720ae…` | source-intelligence, brand, strategy/journey, conversion and quality instruction bundle | Yes — loaded server-side as labeled guidance | adapter tests and endpoint smoke verification | Required package is `0.9.22`; loaded instructions are not executed inference |
| `swa-plugin-marketplace` | `b5410e3` | downloadable plugin ZIPs; Marketing Powerhouse ZIP is also `0.9.19` | Instructions/reference only | inspected inventory and archives | Archives are not web APIs; no unreviewed archive executed |
| Email Conversion Architect | `0.2.1+bundle.7785…` | concise invitation/copy guidance | Conceptual only | inspected archive metadata | Not a runtime API |
| Inbox Ready Email Architect | `0.3.1+bundle.0db1…` | email review guidance | Conceptual only | inspected archive metadata | Not a runtime API |
| Directconnect | `613d540` | Supabase user-scoped contacts, statuses, source filtering | Patterns only | inspected `src/pages/Contacts.tsx` | Separate CRM/users/records; no migration or second CRM |
| cited | `b8f6cf7` | SSRF-safe public scan concept, dated scan facts and scoring | Not used in M1 | inspected README and `src/lib/scan/analyze.ts` | Optional provider interface belongs to M2; no visibility score used as revenue-loss evidence |
| swa-tool | `1346aca` | auto-deploy warning/reference | No | inspected README | Treated read-only; no deployment trigger used |
| Business Growth Advisor runtime | exact privately supplied `0.9.0`; workflow runtime interface `0.7.0` | local Python JSON stdin/stdout `workflow.py` operations | Yes — exact local runtime through server adapter | endpoint smoke: capabilities/intake/validation/report/calculation executed | Source remains private/outside version control; no hosted or durable storage claimed |

## Private adapter setup guide

Private plugin sources must remain outside version control, static assets, browser bundles, logs, client exports and pull requests. `/vendor` and `SWA-Milestone-*.zip` are ignored locally, but the preferred install location is an operator-controlled directory outside the repository.

Report logo asset: the verified public source is `https://smartwebadvisors.com/assets/logo.png` (expected 1200 × 319 PNG). During this VM session direct shell retrieval timed out even though the public homepage content was reachable through the web-reading tool, so no logo was invented or bundled. The offline asset slot is `server/assets/smart-web-advisors-logo.png`; dropping the verified PNG there and restarting the server enables proportional embedding in the paginated PDF preview, downloaded PDF and Word export. The exporter validates PNG signature, dimensions and approximately 1200:319 proportions before use.

1. Verify the archive checksums locally before use. In this handoff one filename had a ZIP filename-encoding mismatch; its bytes matched the listed checksum, the filename was normalized locally, and all 144 listed files then passed `sha256sum -c`.
2. Extract privately; do not copy the archive or source tree into `src`, `public`, `build`, a commit, a PR description or generated client reports.
3. Start the server with version-pinned environment variables, replacing the illustrative install root only on the operator machine:

```sh
MP_PLUGIN_PATH=<authorized-local-plugin-path> \
BGA_RUNTIME_PATH=<authorized-local-workflow-runtime-path> \
node server.js
```

Windows PowerShell preview example, using only operator-controlled local install locations:

```powershell
$env:MP_PLUGIN_PATH='<authorized-local-plugin-path>'
$env:BGA_RUNTIME_PATH='<authorized-local-workflow-runtime-path>'
# Optional when neither python nor python3 is on PATH:
# $env:BGA_PYTHON_EXECUTABLE='C:\Path\To\python.exe'
# Optional real local inference after a no-cost local model is already installed and verified:
# $env:MP_MODEL_ENDPOINT='http://127.0.0.1:11434/api/generate'
# $env:MP_MODEL_NAME='<installed-local-model-name>'
node server.js
```

`BGA_PLUGIN_PATH`/`BUSINESS_GROWTH_ADVISOR_PLUGIN_PATH` may instead point to the exact package root. `MP_MODEL_ENDPOINT` must be loopback (`localhost`, `127.0.0.1` or `::1`) and may be either an Ollama `/api/generate` URL or a local OpenAI-compatible `/chat/completions` URL. The model must already be installed locally; no external provider, credential, account or paid API is used. Models whose local API name is marked cloud-backed (for example Ollama `:cloud` names) are rejected because cloud inference would transmit assessment evidence off the computer. Once an operator selects a discovered model in Setup, that saved local selection is the preferred pairing on restart; environment variables provide the initial/default configuration when no selection exists. Do not set `MP_RUNTIME_PATH` unless a separate executable assessment interface has been reviewed; loading skill text is not inference.
4. Open **Setup** and use **Discover local models**. Discovery is loopback-only, DNS-pinned and limited to standard local Ollama/LM Studio/GPT4All ports plus any configured loopback endpoint; it does not download anything or scan a network. If an existing model is listed, select it in the operator UI, then use **Check local MP model connection**. The check sends a benign JSON-only prompt, never client evidence. A green check means the local server answered; it is not by itself proof of assessment inference. Then generate a fictional review and confirm `executedInference=true` plus redacted model hash, interface, version-unreported status and skills used. The verified Windows pairing is `MP_MODEL_ENDPOINT=http://127.0.0.1:11434/api/generate`, `MP_MODEL_NAME=qwen2.5:7b-instruct` and `MP_MODEL_TIMEOUT_MS=180000`; the timeout setting is optional and capped at 180 seconds. Cold starts can be slow, so a first assessment may take much longer than a warm connection check. Until a real loopback assessment call succeeds, MP inference remains `unverified-missing-local-model` or another explicit error state. BGA should show package `0.9.0`, runtime interface `0.7.0`, capabilities verified. Any version mismatch, missing runtime, timeout or malformed output remains labeled and manual fallback continues. Windows operators can run `node scripts\check-mp-model-readiness.cjs` for the same loopback-only readiness scan and exact next step.

Local MP inference quality rule: the evidence-backed deterministic consulting draft is the baseline and the model is only an editor. Complimentary and paid tiers use separate loopback JSON schemas/output budgets. Schema-valid output is still rejected if it merely rewords the baseline without a useful evidence-grounded implementation detail, trade-off, decision rule or targeted question, or if it drifts from the protected decision, evidence IDs, quoted customer action, KPI, time window, uncertainty, implementation/tracking detail or essential intake question; unsupported audit/visit/diagnosis/history/ROI claims, invented quantities/forms/projections, repeated filler and metric drift also fail. Solid Rock-style measurements must keep qualified inquiries over 30 days versus the prior 30 days and explain what to check if volume rises while quality drops. The adapter retries once with targeted feedback when the response is otherwise usable, then preserves the stronger baseline if the retry remains weaker. Private operator details distinguish model attempted, executed, validated and actually used, with before/after action text and the preservation reason; those diagnostics are never written into the client report. Complimentary output stays focused on one action or one intake decision/evidence request. Paid output may edit the decision, trade-offs, owner/resources/timing, three measurable 30/60/90 rows, missing-evidence decision impact and walkthrough agenda. Semantic section keys route observations, action, measure and hypotheses to one appropriate section; generated assembly removes exact and paraphrased repeats while preserving evidence limits and unique details. Generated complimentary reports are budgeted for one readable logo/invitation page; custom edits are never silently deleted, and the operator sees a capacity warning when edits exceed the one-page estimate.

Repeatable Windows Qwen retest for the structured consulting improvement:

1. Check out the review commit, install dependencies and run `npm run build` plus `CI=true npm test -- --runInBand --watchAll=false`.
2. Start Ollama only on loopback with `qwen2.5:7b-instruct`; set `MP_MODEL_ENDPOINT=http://127.0.0.1:11434/api/generate`, `MP_MODEL_NAME=qwen2.5:7b-instruct` and optionally `MP_MODEL_TIMEOUT_MS=180000`. Run `node scripts\check-mp-model-readiness.cjs`.
3. Start the app with the operator-controlled MP/BGA paths and the verified local logo slot if available. Generate fictional Main-branch Inbound Review Request Co and Solid Rock Contracting complimentary reports twice on separate runs.
4. For Inbound, accepted output should ask one direct either/or decision, request exactly one minimal redacted inquiry/reply or relevant public evidence example, connect that evidence to two different actions, and state that one example is directional rather than proof. For Solid Rock, accepted output should add a feasible pre-change diagnostic such as testing the existing estimate route on a phone, with distinct failure/working branches and the decision it clarifies.
5. In operator-only provenance record attempts, first-attempt rejection reasons, final validation reason, and whether output was actually used. Rejection with a strong baseline is honest fallback, not failure by itself; forced acceptance is not a pass.
6. Verify accepted advice appears exactly once in preview, PDF and Word; the unedited complimentary PDFs remain one readable page with logo/invitation/link and no pre-edit capacity warning; edited/deleted/reloaded documents export the saved text. Generate one paid sample and confirm the paid schema, pagination, fallback metadata and 30/60/90 rows remain intact.
7. If Ollama/Qwen is unavailable, label any loopback fixture result as fixture-only and report that live inference was not verified.

Exact remaining prerequisite on this VM and Larry's PC when no endpoint responds: an already-installed no-cost local model server/model must be present and listening on loopback. Example values are `MP_MODEL_ENDPOINT=http://127.0.0.1:11434/api/generate` and `MP_MODEL_NAME=<installed-local-model-name>`. This project does not download a model, create an account, use an external provider or transmit private evidence off-loopback. Proposed but not performed download: `qwen2.5:7b-instruct` through Ollama, reported by the Ollama library as a 4.7 GB Q4_K_M download under Apache License 2.0. CPU-only use is possible; practically plan for at least 8 GB free RAM and preferably 16 GB, while a compatible GPU is optional for latency. The Ollama installer size varies by Windows release and was not downloaded or verified. Larry must approve both the installer/download and model download before installation. Do not use `qwen2.5:3b` for this business workflow without separate license review because the 3B model uses the Qwen Research license rather than Apache 2.0.
5. Filesystem paths are redacted from adapter API responses. Runtime hashes/versions and operation provenance remain visible to the operator only; client exports exclude integration provenance entirely.

## Actual vs fallback verification matrix

| Area | Result in local fictional-data verification | Execution type | Remaining limitation |
| --- | --- | --- | --- |
| MP package/manifest | `0.9.22` exact, 15 skills loaded and hashed | Real local file loading through app endpoint | No assessment/model inference runtime included |
| MP workflow contract | structured evidence/recommendation synthesis produced with source, brand, journey, conversion and quality checks | Labeled deterministic fallback guided by loaded skills | Not model inference until a loopback local model passes schema/evidence validation |
| MP local model adapter | controlled loopback fixtures proved validated wiring, changed-evidence propagation, tier-specific schemas, semantic retry/quality rejection, stronger-baseline preservation, redaction, malformed/timeout/missing/non-loopback handling, benign connection-check behavior, loopback-only discovery and operator selection persistence | Adapter path real; fixture inference is test-only | No verified authorized no-cost local model endpoint exists in this VM, so live inference remains unverified |
| MP utilities | campaign/social utility scripts inventoried but not run | Not applicable to assessment contract | No false utility execution claimed |
| BGA capabilities | package `0.9.0`, runtime interface `0.7.0`, capabilities verified | Real local runtime execution through app endpoint | Local only; no hosted/durable storage |
| BGA intake/validation/report | exact runtime statuses `runtime-intake`, `runtime-validated`, `runtime-report` | Real execution through app endpoint | Missing inputs remain gaps/questions |
| BGA paid calculation | fictional scenario returned contribution per unit `350` | Real execution through app endpoint | Scenario arithmetic only, not validation/ROI/profit |
| BGA missing-data complimentary case | readiness `needs_confirmation`, 4 gaps, 3 intake questions, calculation not run | Real execution through app endpoint | Correctly awaits owner evidence |
| Version mismatch/missing/malformed runtime | covered by fixture regressions | Labeled fallback/error handling | Exact private fixtures are not committed |
| Client exports | deterministic DOCX/PDF rendering of edited previews | Real local export generation | Visual source documents are structure references, not embedded assets |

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

## Private fictional pilot

The private pilot is local-only and uses fictional `.example` records. It does not enable live discovery, outreach, external delivery, deployment or production data.

Startup:

```sh
npm install
npm run build
# optional private exact runtimes, with paths supplied only in the operator environment:
#   MP_PLUGIN_PATH=<private Marketing Powerhouse 0.9.22 path>
#   BGA_PLUGIN_PATH=<private Business Growth Advisor 0.9.0 package path>
#   or BGA_RUNTIME_PATH=<private bga_runtime/workflow.py path>
PORT=3001 STUDIO_PASSWORD=<choose-a-local-password> STUDIO_AUTH_REQUIRED=1 node server.js
# in another terminal, optionally with the same private plugin variables:
node scripts/pilot-check.cjs
```

Five-minute walkthrough:

1. Open the local app, sign in, and open **Business Development**. Confirm the demo banner, incomplete setup warning and **Pause all** control.
2. In **Today**, confirm the inbound/requested review appears before ordinary prospects. Open Solid Rock Contracting and Inbound Review Request Co; review source, evidence type/date, owner question and score reasons.
3. In **Drafts**, edit copy and confirm approval is copy-only and never sends. Editing invalidates approval.
4. Generate complimentary reviews for both Main cases. Open **Assessments**, edit/delete/reload a client block, compare the paginated preview and download branded PDF/Word.
5. Prepare one paid fictional assessment after confirming scope and engagement; review decision, priorities, 30/60/90 rows, evidence limits, private operator adapter status and exports.
6. Use **Import** for a small UTF-8 fictional CSV; inspect mapping, duplicate review and undo. Use **Inbound** for a staging `.example` request and confirm no marketing enrollment.
7. Open **Results** and confirm demo-only counts remain separated from sent/replied/booked/won claims. There are no live sends.

Pilot checklist covered by `scripts/pilot-check.cjs`: authenticated access isolation, demo seed, inbound intake, duplicate branch preservation, opt-out blocking, transparent scores, local editable drafts, exact approval invalidation without sends, CSV import preview/duplicate/suppression/undo behavior, complimentary and paid assessment generation, explicit Qwen/MP fallback or validated loopback inference when configured, BGA runtime/manual status, branded PDF/DOCX exports, restart persistence, backup creation, exact backup restoration and server reload after rollback in isolated data, no-send behavior, fictional-domain isolation and demo pipeline counts. The script exits nonzero if a check fails and writes `private-pilot-report.json` inside its isolated pilot directory.

Explicit launch blockers after a passing pilot:

- Real Windows retest with Larry's loopback Qwen pairing is required before claiming live MP inference.
- The verified Smart Web Advisors logo PNG must be supplied in the documented local asset slot before final branding is claimed.
- No external mail, booking, CRM, webhook or live outreach provider is authorized or connected.
- Production migration, real client data, live sending, DNS/deployment and provider writes remain blocked pending separate review and approval.

Stack fit: the open review chain is intentionally cumulative. PR #5 supplies the review-queue foundation, #6 the assessment workflow, #8 exact adapter/report corrections, #9 canonical client documents, #10 presentation/readiness, #11 branding/invitation/model discovery, #12 local AI quality gating, and #13 dedupe/capacity/consulting-value hardening. The private-pilot follow-up sits on top of #13, Milestone 3 simulated outreach sits on the pilot, Milestone 2.6 sits on that preserved chain, Milestone 2.7 sits on Milestone 2.6, the 2.7 prose follow-up sits on 2.7, Milestone 2.8 sits on that follow-up, and Milestone 2.9 sits on Milestone 2.8. The focused 2.9 contract correction sits on 2.9, and Milestone 3.0 evidence synthesis sits on that correction without merging or reordering them.



## Milestone 2.6 consulting intelligence and validation improvements

Milestone 2.6 changes local model use from full-report rewriting to a protected evidence-backed baseline plus one narrow contribution at a time. Marketing Powerhouse supplies the workflow criteria and deterministic protected baseline structure; Business Growth Advisor validation/readiness is evaluated before MP inference and readiness gaps are included in the evidence-backed baseline. Protected evidence IDs, facts, baseline actions, metrics and the fixed consultation destination cannot be rewritten by model output.

The model is asked only for one object appropriate to the tier: complimentary intake `intakeSupport`, complimentary diagnostic `diagnosticStep`, or paid `decisionSupport`. A direct object or schema-wrapped object is accepted; attempted rewrites of protected report fields are ignored and privately recorded. Validation requires concrete actions, evidence links, distinct consequences, exactly one minimal intake evidence request, grounded paid bottlenecks/trade-offs and no vague `fix it`/`check it` advice, excessive evidence requests, mismatched decision paths, unobserved forms, invented metrics, unsupported claims or repeated baseline wording. Equivalent wording such as attach/share, check/test and repair/fix is normalized so semantically equivalent advice is not falsely rejected. Only the deficient narrow contribution is retried once with the exact rejection reasons; otherwise the deterministic baseline remains the honest fallback.

Private operator metadata now records contribution kind/source, attempted/executed/validated/actually-used, before/after, first-attempt rejection reasons, final rejection reasons, protected fields and ignored protected-field rewrites. These details stay outside client reports/exports. Solid Rock profitability and response-speed questions are preserved in private operator notes when space keeps them off the one-page client report.

Controlled local browser validation used fictional `.example` records and a labeled loopback fixture only — not live Qwen inference. It verified both Main complimentary cases, exactly-once accepted advice, protected action/measure preservation, branded one-page PDFs, preview/PDF/Word parity, edit/delete/reload/immediate export behavior, paid bottleneck/plan/missing-evidence/agenda pagination, private metadata rendering, operator-note separation, draft no-send behavior, simulated outreach dispatch/reply-stop regression and zero external browser resources. Real Qwen remains unverified until Larry runs the Windows check below.

Repeatable Windows/Qwen retest with fixed seed 42 and fictional records only:

```bat
set MP_MODEL_ENDPOINT=http://127.0.0.1:11434/api/generate
set MP_MODEL_NAME=qwen2.5:7b-instruct
set MP_MODEL_TIMEOUT_MS=180000
rem Set MP_PLUGIN_PATH and BGA_RUNTIME_PATH to the authorized local package paths first.
node scripts\check-mp-model-readiness.cjs
node scripts\check-m26-qwen-consulting.cjs --report=m26-qwen-report.json
```

`check-m26-qwen-consulting.cjs` runs both Main fictional cases twice locally. Exit `0` means validated narrow advice was actually used in all four runs. Exit `2` means MP skills were not loaded. Exit `3` means at least one case honestly fell back; inspect `rejectionReasons`, `attempts`, before/after and `actuallyUsed` in the JSON rather than treating fallback as a pass. Then regenerate both Main complimentary reports and one fictional paid report in the app and confirm preview/PDF/Word parity, one-page complimentary exports, private contribution metadata and operator notes. No external inference, download, send or provider write is part of this check.

## Milestone 2.7 consulting decision logic, refinement and formatting

Milestone 2.7 keeps the Milestone 2.6 protected-baseline architecture but changes the model job from inventing missing advice to refining one grounded decision section. Reusable evidence-driven rules now derive observations, unknowns, one discriminating question or diagnostic test, concrete clues and distinct next actions without company-name branches. The intake rule distinguishes offer/page clarity from first-reply quality using one redacted inquiry and first reply; fit, scope or price-framing questions point to the offer/page while an unanswered question or missing next step points to the reply. The customer-route rule separates missing-route visibility, a blocked route and qualification drop-off: test the existing route on a phone without submitting, improve visibility if it is missing, fix the first obstacle if blocked, and compare route clicks with completed qualified requests if it works.

The deterministic complimentary baseline now includes that decision logic even when local Qwen fails. Form-specific hypotheses are shown only when form evidence exists; no phone number or form is assumed. Protected facts, evidence IDs, actions, measurements, outcome order and the fixed consultation link remain application-controlled. Local Qwen receives the grounded section and may only refine it in plain English. Exact baseline repetition is not counted as model use. Validation checks meaning and actionability across equivalent paraphrases and caveats while rejecting reversed decision paths, unsupported promises, invented channels or numbers, fragments, unobserved forms, vague actions, excessive evidence requests and changed-evidence mismatches. Attached M26 7B/14B outputs are represented in tests as labeled distilled replay fixtures, not live inference and not copied raw benchmark files.

Drafting space is now separate from final one-page layout. Diagnostic draft fields allow up to 240/180 characters while final fields target 125/95 characters; wider intake/paid budgets are recorded in `CONTRIBUTION_BUDGETS`. Generated model text is condensed only at sentence or clause boundaries, then revalidated for meaning and branch order. If condensation would leave a fragment or drop required meaning, the contribution is rejected and the baseline remains. Custom operator edits are never silently deleted. Private operator metadata records accepted/rejected/degraded classification, redacted rejected proposals, sentence-condensed fields, per-attempt latency, token counts when the local interface reports them, stop reasons and request/response hashes.

Controlled local browser validation at the final application commit used fictional `.example` records and a labeled loopback fixture only — not live Qwen. It verified deterministic fallback decision logic, valid narrow refinements, sentence-boundary condensation, protected actions/measures, unobserved-form hypothesis exclusion, one-page complimentary PDFs, preview/PDF/Word parity, edit/delete/reload/immediate export behavior, paid three-page pagination, private classification/rejected-proposal/run telemetry without client-export leakage, draft approval without send, Milestone 3 simulated dispatch/reply-stop regression and zero external browser resources. The validated Smart Web Advisors logo PNG remains absent from this checkout, so browser exports used the text wordmark; that launch blocker is unchanged.

Repeatable Windows 7B benchmark with fixed seed 42, temperature 0.1, 8192 context, 700 complimentary output tokens and fictional Main inputs:

```bat
set MP_MODEL_ENDPOINT=http://127.0.0.1:11434/api/generate
set MP_MODEL_NAME=qwen2.5:7b-instruct
set MP_MODEL_TIMEOUT_MS=180000
rem Set MP_PLUGIN_PATH and BGA_RUNTIME_PATH to the authorized local package paths first.
node scripts\check-mp-model-readiness.cjs
node scripts\check-m27-qwen-benchmark.cjs --report=m27-qwen-report.json
```

`check-m27-qwen-benchmark.cjs` runs both Main fictional cases twice, reports per-run total latency, per-attempt token/stop evidence when available, before/after advice, acceptance classification and rejection reasons. Exit `0` means validated refined advice was actually used in all four runs. Exit `2` means MP skills were not loaded. Exit `3` means at least one run honestly retained the baseline; fallback is not a pass. This benchmark verifies only this application configuration and these fictional cases; it is not a broad pilot-readiness claim.

## Milestone 2.7 follow-up consulting prose and diagnostic normalization

The Milestone 2.7 follow-up responds to Larry’s Windows `63b996d` run without weakening the quality gate. Intake contributions are synthesized into independent, correctly cased client sentences or short bullets instead of one run-on decision paragraph. The internal no-result measure remains private rather than being mislabeled as a client-facing measurement, and client-visible evidence no longer narrates the internal demo inbound form; the required fictional disclosure remains. Solid Rock-style diagnostics lead with testing the existing mobile route before any visibility recommendation. The visibility action is conditional on a hard-to-find route, blocked routes repair the first obstacle, and working routes compare route clicks with completed qualified requests.

Prompt schema descriptions now state the required field shape plainly. Retry feedback is field-specific rather than a repeated raw error list. Validation accepts safe equivalent hard-to-find/mobile/no-submit phrasing, normalizes only redundant generic branch prefixes such as a repeated working-route label, and still rejects missing mobile/no-submit safeguards, mismatched visibility-versus-obstacle consequences, unsupported forms/channels/numbers, fragments and changed evidence. Private operator provenance records branch-condition normalization separately from sentence-boundary condensation.

Report titles are split into report title and company name in the operator UI and exports. PDF company wrapping is balanced to avoid a single orphaned word where practical, metadata avoids repeating the prepared-for company when it is already the title company, markdown emphasis markers are removed, generated arrows become plain-language `to`, and highlight/spacing hierarchy is preserved. Long-name balancing, logo-present and wordmark-fallback variants remain regression-tested.

Controlled browser validation used fictional `.example` records and loopback fixtures only — not live Qwen. It verified clean Inbound prose, non-duplicative Solid diagnostic labels, standard and safe alternate diagnostic wording, private normalization provenance, invalid-output fallback, one-page complimentary PDFs, PDF/Word canonical parity, edit/delete/reload/immediate export preservation, paid three-page pagination, approval without send, Milestone 3 simulated reply-stop behavior and zero external browser resources. Real Windows `qwen2.5:7b-instruct` retesting is still required with the same `check-m27-qwen-benchmark.cjs` command above.

## Milestone 2.8 semantic validation and consulting quality improvements

Milestone 2.8 responds to the Windows `5882918` validation evidence without treating fallback as failure to hide. Validation now separates three decisions: whether the original model output is semantically valid, whether final-layout condensation preserves that meaning, and whether the proposal adds enough evidence-grounded value to replace the protected baseline. Original fields are validated before condensation and processed fields are validated afterward. Missing/hidden, blocked and working customer paths remain distinct; condensation can compact their wording only when the original proposal already contains the required outcomes, so it cannot synthesize or erase a blocked-route repair. Private per-attempt metadata records original versus processed wording, original model errors, condensation/normalization, error stage, application-loss fields, redundancy, added-value reasons, actual-use candidacy, repaired fields and preserved correct fields without logging prompts or secrets.

Contradictory advice is rejected by checking action, target, condition and polarity together. The regression replay includes the deliberately bad `do not improve visibility` / `do not fix the first obstacle` control, wrong-target intake actions, reversed consequences, omitted blocked outcomes, vague actions, unsupported channels/numbers, fragments and missing mobile/no-submit safeguards. Intake decision paths are parsed as action first and optional condition second, so valid verbs such as revise/improve/test/rewrite are accepted while an action aimed at the wrong object is rejected. Safe paraphrases can be semantically valid but are classified as `valid-redundant` rather than used when they merely restate the baseline. Qwen is used only when it adds concrete evidence-grounded decision detail, such as a price-framing clue, a reply-quality clue, a first stopping point, confirmation-level test detail or a same-period measurement comparison.

The retry loop now asks for only failed fields and merges retry text into those fields while preserving correct first-attempt fields. Prompt schema descriptions, field-specific retry feedback, drafting budgets and final report budgets use the same action/target/branch shape. Distilled Windows replay fixtures cover all eight stored attempts and eighteen analyst controls; prompts, raw attachments and telemetry are not committed. The fixtures are labeled replay evidence, not live Qwen results.

PDF report titles are split into report title and company before fallback-font dash conversion, preventing fallback mode from losing the em-dash split and orphaning company text. Both Unicode and fallback title modes are regression-tested. One-page complimentary exports, Word parity, edit/reload behavior, paid pagination, consultation links and the text-wordmark fallback remain protected.

Controlled validation in this branch: full Jest `13/13` suites and `166/166` tests; production build compiled successfully; private fictional pilot `20/20` checks; controlled loopback benchmark exit `0` with four accepted added-value fixture runs. Browser/export validation with the controlled fixture confirmed accepted added-value Inbound and Solid reports, invalid-output fallback, valid-redundant baseline retention, clean one-page complimentary PDFs, correct title/company wrapping, canonical PDF/Word parity, edit/delete/reload/immediate export behavior, three-page paid pagination, approval without send, simulated Milestone 3 reply-stop behavior, zero external browser resources and no private-metadata leakage. The private operator panel now explicitly renders semantic validity, redundancy, added-value reasons, selective retry handling and expandable per-attempt original/processed provenance; those details remain outside client exports. The controlled fixture is not live Qwen. Windows retesting still uses `node scripts\check-m27-qwen-benchmark.cjs --report=m27-qwen-report.json`; exit `0` means all four fixed-seed live loopback runs actually used validated added-value refinements, while exit `3` honestly reports baseline retention. The report now includes classification, redundancy, added value, error stage, application-loss fields and per-attempt original/processed reviews.

## Milestone 2.9 deeper consulting insights and Qwen added value

Milestone 2.9 changes the complimentary local-model job again because the Windows Milestone 2.8 evidence showed four semantically valid but redundant proposals and zero actual use. Qwen is no longer asked to rephrase the protected intake or diagnostic section. The deterministic baseline still supplies those sections unchanged. The narrow complimentary schema is now `decisionInsight`: an explicit `propose-insight` or `insufficient-evidence` status, concise rationale, unresolved owner decision, exact supplied evidence reference, one uncertain hypothesis, one distinct plausible alternative explanation, one small discriminating question or test, and what different answers would change next.

The validator protects facts, evidence IDs, existing actions, measurements and the fixed consultation link. It rejects missing evidence references, hypotheses stated as facts, alternatives that merely repeat the hypothesis, vague or excessive evidence demands, privacy-unsafe customer-detail requests, answer branches that do not change the next action, predicted benefits or outcomes, invented customer behavior, unobserved forms, and phone/channel claims stated as facts. Phone or another channel is acceptable only as an uncertain alternative to test, and an unobserved form must be explicitly conditional. An insight that merely restates the built-in report is semantically valid but `valid-redundant` and is not used. Validity, novelty, actual use and conservative consulting value are tracked separately. `insufficient-evidence` is a valid no-improvement outcome: inference may execute and validate, but `actuallyUsed` remains false and the baseline report is preserved.

The final client report renders only an accepted concise hypothesis check. It uses compact hypothesis/question/answer wording and omits the repeated diagnostic learning sentence when an insight is present so the complimentary report remains one page. For an interest-only review request, the intended class of added value is distinguishing a next step never offered from one clearly offered but hard to complete, and asking what happened immediately after the reply. For a buried customer route, it is distinguishing abandonment from continuation by phone or another channel before interpreting a completion gap. These are illustrative hypotheses, not hardcoded facts or expected answers. Privacy and the one-example caveat remain protected.

Selective retry is field-aware for decision insights: a retry can repair a missing discriminator or defective alternative without replacing correct hypothesis/question fields. Private operator provenance records original and processed attempts, validity, redundancy, novelty, added/consulting value, actual-use candidacy, error stage, repaired and preserved fields, exactly what survived client-side, and explicit no-improvement outcomes. Raw prompts, report images, attachments, telemetry and secrets are not committed. The attached eight Milestone 2.8 Windows attempts are distilled into fictional replay rows and remain legacy controls: Solid first attempts still fail the missing blocked-route distinction, while repaired Solid and Inbound attempts remain valid-redundant. Prior wrong-target, polarity, paraphrase, unsupported-claim, sparse-evidence and unobserved-form controls remain regression-tested.

Controlled validation in this branch is fixture-based, not live Qwen: full Jest coverage passes, the controlled loopback benchmark exits `0` with four accepted decision insights, production build succeeds, and the private fictional pilot remains passing. Browser/export regression must confirm the concise insight is client-visible, private provenance is operator-only, complimentary PDFs remain one page, Word matches the canonical document, and simulated Milestone 3 no-send/reply-stop behavior remains unchanged.

### Milestone 2.9 focused response-contract correction

The focused Milestone 2.9 correction responds to Windows evidence where Inbound attempts returned the legacy `intakeSupport` shape while extraction expected `decisionInsight`, and Solid attempts mixed `insufficient-evidence` with populated proposal fields. Complimentary schema selection now checks the narrow contribution kind before the legacy intake/diagnostic fallback, so prompt, Ollama `format`, extraction, retry and validation share the same `decisionInsight` contract for both intake-only and customer-route inputs. Legacy direct validation and paid `decisionSupport` behavior remain separate.

The two decision-insight outcomes are mutually exclusive. A proposal must include the exact evidence reference, distinct uncertain alternatives, a concrete small check and different answer-dependent next steps. An abstention must include one complete grounded rationale and blank or absent proposal fields; absent fields are normalized to blanks only when they are truly absent, never when populated contradiction text needs review. Long private abstention rationales are not shortened because abstentions are never client-visible. Contradictions are detected before any shortening. Retry feedback asks the model to choose one coherent outcome, and blank retry fields may replace contradictory first-attempt fields only when the retry itself is a coherent abstention. An abstention is never silently promoted to advice or counted as used. Private provenance and benchmark output now separate `formatCompatible`, semantic validity, `abstention`, `clientVisibleAddedValue`, actual use and conservative consulting value.

The exact legacy generated owner question `Which form fields do homeowners complete before deciding to call?` is qualified as `If a form exists, which fields do homeowners complete?` when old generated client documents are normalized for display/export. Stored evidence is not rewritten, and other owner-question wording is not broadly transformed.

Distilled replay rows cover the attached Windows outputs without prompts, raw attachments, telemetry or report images: four Inbound empty-contract failures and four Solid contradictory/truncated-abstention attempts. Additional controls cover valid abstentions with absent fields, safe rationale paraphrases, long grounded rationales, truncated rationales, conflicting outcomes, useful proposals, redundant proposals and unsafe customer-behavior claims. Controlled Ollama-format tests capture both attempts for intake-only and non-intake inputs and build fixture answers from the received schema rather than using a prebuilt top-level answer.

Repeatable Windows 7B benchmark — two runs per fictional Main company in each sparse/enriched condition (eight total), fixed seed 42, temperature 0.1, 8192 context, 700 complimentary output tokens:

```bat
set MP_MODEL_ENDPOINT=http://127.0.0.1:11434/api/generate
set MP_MODEL_NAME=qwen2.5:7b-instruct
set MP_MODEL_TIMEOUT_MS=180000
rem Set MP_PLUGIN_PATH and BGA_RUNTIME_PATH to the authorized local package paths first.
node scripts\check-mp-model-readiness.cjs
node scripts\check-m27-qwen-benchmark.cjs --report=m30-qwen-report.json
```

Exit `0` means every live loopback run executed, was format-compatible and was semantically valid; accepted proposals and valid abstentions are reported separately. Exit `2` means MP skills were not loaded. Exit `3` means at least one run did not execute loopback inference or produced format-incompatible/semantically invalid output. A valid abstention is not a failure and must never be forced into acceptance. Inspect `classification`, `actuallyUsed`, `abstention`, `clientVisibleAddedValue`, `deterministicClientValue`, `attemptReviews` and request/response hashes separately.

## Milestone 3.0 cross-record evidence synthesis

Milestone 3.0 responds to controlled Windows evidence where sparse records produced valid abstentions but enriched records still produced contradictory/truncated abstentions and no client-visible improvement. The complimentary structured response now uses separate `proposal` and `abstention` objects inside `decisionInsight`; the objects are mutually exclusive and private drafting budgets are larger than final client-report budgets. Complete sentences are condensed only at sentence boundaries. Truncated, vague, conflicting, repetitive, unsupported or mixed outcome/proposal fields remain invalid. Schema-constrained controls verify both attempts for intake-only and customer-route inputs.

Deterministic evidence synthesis is now the protected fallback, not a static request for evidence the owner already supplied. It combines measurement-bearing owner-reported records across evidence IDs while preserving provenance, confidence, time windows, denominators, unknown outcomes and cross-channel linkage uncertainty. Conflicting counts fail closed with a reconciliation instruction instead of producing advice. Incomplete measurement evidence asks only for the missing discriminator. Substantive owner facts update intake-only routing and server-side built-in advice so the model and client report do not ask for the same facts again.

For generalized scheduling-access evidence, the deterministic hypothesis distinguishes limited availability from phone preference and tests one clearly labeled after-work booking option before changing reply copy or buying leads; measurement uses unique bookings per inquiry across web and phone with source/deduplication and does not claim causality. For generalized attachment/channel evidence after a working mobile route, the hypothesis distinguishes completion friction from channel preference and tests submit-first/photos-later only after the mobile/no-submit diagnosis; measurement uses unique qualified appointments across phone and web with source/deduplication and does not add unlinked cohorts. These patterns key on evidence structure, never company names or fixture IDs. Sparse evidence keeps the honest missing-evidence report.

Operator-only diagnostics expose deterministic synthesis type, evidence IDs, uncertainty/conflicts and the separate model metrics `formatCompatible`, semantic validity, abstention, client-visible added value and actual use. Client PDF/DOCX exports omit those internals. Enriched complimentary preview/PDF parity remains one page, Word uses the canonical blocks, the fixed consultation link is retained and text wordmark fallback remains while the final logo PNG is absent.

Controlled validation is simulation rather than live Qwen: sparse loopback fixture proposals are accepted and used; enriched loopback fixture abstentions are valid but not used because deterministic synthesis already covers the useful decision test. Offline enriched reports still differ meaningfully because deterministic synthesis is client-visible. Browser regression covers one-page enriched preview/PDF/Word parity, edit/reload/immediate export, paid pagination, approval-without-send, simulated outreach reply-stop, operator/private separation, zero external resources and a mobile-readable canonical preview when the fixed-width PDF iframe would otherwise require horizontal scrolling.

### Milestone 3.0 focused evidence normalization correction

The focused correction uses Larry's exact owner-reported Solid Rock wording as separate records with blank implications/questions: numeric and word counts such as `30 mobile visitors started`, `Nine submitted`, `Fifteen last appeared`, `eight remodeling calls`, `Five callers mentioned` and `three ... scheduled` are normalized only when attached to measurement nouns or operational count verbs. Arbitrary times, durations or unrelated numbers are not treated as counts. `No calls were linked` is recognized as linkage uncertainty, alongside cannot/not/unlinked forms. Exact multi-sentence evidence can support itself without being rejected merely because a later negative clause follows an `and` conjunction.

With those exact facts, deterministic synthesis now reaches the same submit-first/photos-later test and deduplicated unique qualified appointment measurement as the rewritten fixture wording, while preserving the unlinked-session uncertainty and omitting the redundant conditional form-field owner question because the form is established. Numeric and worded variants, changed numbers, conflicts, incomplete evidence and unchanged sparse fixtures are regression-tested.

The structured proposal schema now gives required proposal/abstention strings minimum lengths and constrains `evidenceRef` to a semicolon-separated pattern made only from exact supplied evidence IDs. Retry feedback distinguishes completeness and grounding failures: a model is told either to complete every proposal field from supported evidence or choose the separate grounded abstention, never a blank/partial proposal. Unsupported increases/decreases/trends and unsupported causal facts reject even when phrased plausibly. Strict novelty, redundancy, polarity, evidence and abstention gates remain unchanged.

## Milestone 3 simulated supervised outreach

The Milestone 3 follow-up adds a finite-state, local-only supervised outreach workflow for fictional `.example` records. It is deliberately not a mail integration.

What is implemented:

- Editable day 1/day 5/day 12 in-app email tasks for reviewed fictional candidates.
- Exact-copy approval bound to content, recipient, channel, sender, timing and scheduled send time. Approval creates only an immutable simulated approval record; it does not queue or send.
- Editing copy or timing returns the message to draft, invalidates approval, changes the idempotency key and records a coalesced audit entry.
- Separate draft, approved, queued, accepted, delivered, failed, unknown and suppressed states.
- A local simulated outbox and simulated mail/booking/CRM/webhook adapters. Adapter receipts are local-only, non-transmitted and never contact external providers.
- Dispatch-time rechecks for pause, suppression, stop events, organization status, prior confirmed simulated delivery, due date, attempt limits, exact approval hash and adapter health.
- Idempotency keys and replay protection so repeat queue/send operations do not duplicate messages.
- Bounded transient retries, timeout-to-unknown handling, explicit reconciliation and manual operator override limited to unknown outcomes.
- Stop handling for simulated replies, opt-outs, bounces, complaints, bookings and conversions. Remaining follow-up is blocked and visibly labeled stopped; opt-outs/complaints create suppression records.
- Local audit log, attribution records and demo-only funnel metrics. Results remain separated from production totals.

What is not implemented: enabled external delivery, mailbox drafts, provider writes, real recipient use, recurring jobs, production migration or live outreach. Even `.example` mail is represented only as local state/receipts.

Operator walkthrough:

1. Open **Outreach** in the demo workspace.
2. Choose a reviewed fictional business and create supervised tasks. Inspect the three editable day 1/5/12 drafts.
3. Edit copy, approve exact copy, then queue it. Approval alone must leave the outbox empty; queue must create at most one entry.
4. Run **Run simulated dispatch**. Confirm dispatch statuses, audit entries and local CRM/webhook receipts. No external request or send occurs.
5. Confirm a follow-up cannot queue before the prior step is delivered. Adjust only the fictional scheduled date when testing later steps.
6. Record a simulated reply/booking/opt-out event and confirm remaining follow-up is stopped, attribution appears, and Results labels all counts demo-only.
7. Reload or restart and confirm messages, outbox, events, audit and metrics persist.

## Test evidence

Commands run in this branch:

```sh
CI=true npm test -- --watchAll=false --runInBand
# Milestone 2.8 semantic validation: 13 passed, 13 total; 166 passed, 166 total; no Jest open-handle warning

MP_PLUGIN_PATH=<private Marketing Powerhouse 0.9.22 path> \
BGA_RUNTIME_PATH=<private bga_runtime/workflow.py path> \
PILOT_ROOT=<isolated local pilot directory> node scripts/pilot-check.cjs
# private fictional pilot: pass, 20 checks; loopback HTTP only, fictional .example records, no live inference claim unless a validated local model is configured

npm run build
# Compiled successfully
```

The test suite covers demo seed shape, normalization, duplicate/shared-domain detection, suppression blocking, transparent missing-evidence scoring, CSV formula defense and persistence-size guarding, offline/server merge behavior, complimentary-review citations, authenticated persistence, migration, hidden/default-off feature flag, pause control, setup copy, approval invalidation and approval-without-send behavior. Milestone 3 tests cover exact approval binding, edit invalidation, queue/send idempotency, prior-delivery gating, pause/suppression, stop events, bounded retries, timeout reconciliation, manual overrides, unhealthy adapters, `.example` fail-closed behavior, audit coalescing, local adapter receipts, attribution, demo-only funnel metrics and persistence of outreach collections.

## UI demo verification

A browser-driven local demo was recorded against the unauthenticated `/api/bizdev` fallback. It verified the five fictional candidates, requested-review ordering, source/evidence/score display, draft approval invalidation with immutable approval history, zero-send approval behavior, rejection, simulated interested reply, complimentary review generation, pause controls, and desktop/tablet/mobile responsiveness (1440px, 768px and 390px). No horizontal overflow was found; measured controls and inputs met the 44px/16px responsive checks.

Milestone 2.5 exact-runtime browser verification used the production build, isolated fictional `.example` data and privately configured local adapters. The follow-up verification exercised the canonical document editor, deletion, save/reload, immediate export, accurate inline paginated preview and rendered-page comparison. The logo/consultation/model-discovery follow-up additionally verified exactly one final Next step invitation, print URL visibility, exact PDF/DOCX hyperlink destinations, paid implementation-support wording, one-page complimentary exports, clean two-page paid pagination, proportional header fallback behavior with no invented logo, loopback-only local model discovery, the Windows readiness command, and no unapproved download or external navigation. It verified automatic assessment opening; both Main scores remained `50/100` and `80/100`; MP `0.9.22` exact skill loading with `executedInference=false` plus the explicit missing loopback-model dependency; the benign Windows-friendly MP connection check; BGA `0.9.0` / runtime `0.7.0` real intake/validation/report/calculation; contribution per unit `350` for the fictional scenario; inbound friendly intake-only wording; Solid Rock service/contact/why-it-matters/estimate-action/30-day comparison/hypotheses; canonical-to-DOCX/PDF equality before and after edits; exactly one-page branded complimentary PDFs; balanced paid pagination with row-level 30/60/90 cards; contribution scenario placement inside evidence limits; detailed owner/resources/cost/measure/stop-rule rows exactly once; the 45-minute agenda; responsive behavior at 1440/768/390; locked demo disclosure; no technical readiness/provenance/private sales notes/private paths/archive leakage in client documents or exports; and zero sends/external requests. Browser verification found one number-input wheel accidental-edit hazard, which was corrected by blurring number inputs on wheel interaction before final build.

## Milestone 2.5 AI-quality implementation notes

The current branch adapts Larry's verified Windows Ollama/Qwen reference without hard-coding PC paths: Ollama structured schema output uses `num_ctx: 8192`, seed `42`, temperature `0.1`, complimentary output budget `700` tokens and paid budget `1400` tokens; inference timeout default/cap is 180 seconds and the benign connection check default is 60 seconds. Windows `.py` runtime execution uses the `python` launcher for MP as BGA already did. Controlled fixtures prove schema-valid-but-weak advice is retried once and then rejected when it drifts into review-drafting, response-time comparison, unsupported history or metric drift. The exact generated Solid Rock complimentary PDF and an accepted-model merged document with repeated hypotheses are regression-tested as one logo-present page, with the consultation hyperlink retained. Discovery fixture assertions are scoped to the configured loopback candidate so coexistence with a real second local model such as qwen2.5:7b-instruct does not fail on Larry's Windows machine. Paid deterministic fallback keeps every 30/60/90 row measurable with collection baselines and frames capacity/cash/job-cost gaps as the decisions they prevent. Jest's prior open-handle warning was investigated: `--detectOpenHandles` identified integration test servers/timers; test server connections are closed explicitly and the image-enhancement wait timer is cleared after completion, so the fleet integration suite no longer emits the warning locally.

Windows retest after Larry approves/starts the local model: run `node scripts\check-mp-model-readiness.cjs`, confirm `qwen2.5:7b-instruct` in Setup, run the benign check, regenerate both fictional Main complimentary reports and one paid report, then confirm operator quality metadata shows attempted/executed/validated/actually-used and before/after text. Also confirm weak output preservation by temporarily pointing at a controlled fixture if desired; do not use external inference.

## Remaining decisions and revised estimate

Decisions needed before Milestone 2:

1. Confirm whether `origin/main` or `baseline/live-2026-12-21` is the canonical long-term target. Current evidence says the live app is closer to the baseline branch, so this PR uses that baseline.
2. Confirm the exact public hostname/project identifier and whether `Larry-MarketingPowerhouse.P2PSites.com` is intended as a new static site, a portal alias, or the existing React app.
3. Choose the approved public business search provider and retrieval provider after terms/quota review.
4. Decide whether authentication should become per-operator accounts before real private prospect data is stored.
5. Decide how DOCX generation should run locally without a new subscription.

Revised effort estimate after inspecting the host and completing the first vertical slice:

- Milestone 1 remaining hardening and hostname/authentication confirmation: 0.5–1 focused session.
- Milestone 2.5 remaining review hardening and production-install reconciliation: 0.5–1 focused session.
- Milestone 3 supervised mailbox/outbox automation with compliance and reconciliation: 4–7 focused sessions.
- Production hardening (true accounts, tenant isolation, deployment reconciliation, migration rehearsal): 2–4 focused sessions.

These are implementation sessions, not calendar promises, and exclude waiting on provider approval, DNS or account access.

## Milestone 3.1–4.0 private release candidate workflow

This release candidate remains fictional and local-only. It integrates discovery, qualification, assessments, supervised simulated outreach, simulated consultation/pipeline work, mock checkout and release readiness into one operator workflow. It does not deploy or enable live discovery, outreach, booking, payment, external inference or provider writes.

### Implemented workflow

1. **Today / onboarding** gives plain-English daily priorities: requested reviews and scheduled commitments first, due tasks and uncertain simulated outcomes second, missing evidence third, possible cold drafts last. It never treats an empty pipeline as a quota problem.
2. **Discovery** uses built-in fictional `.example` source adapters for a chamber-style directory and referral inbox. Operators preview rows before import, select valid rows deliberately, inspect source notes, duplicate/suppression/exclusion status, explainable ranking reasons and next steps. Import preserves first source, adapter label, source note, referral partner and fixture retrieval provenance. Duplicate rows are skipped rather than merged; suppression survives reimport.
3. **Prospects** adds text/source/pipeline-stage filters while keeping the existing evidence, dedupe warnings, explainable score and next-step review. Research priority remains explicitly separate from sales qualification.
4. **Outreach** uses editable evidence-based day 1/5/12 tasks. Follow-ups cite the same reviewed observation and state that Larry would verify it before treating it as a problem. Exact approval, edit invalidation, idempotent queueing, adapter health, suppression, stop events, unknown reconciliation and audit history remain enforced. Approval never sends.
5. **Pipeline** provides local simulated availability rules, weekday slots, time-zone conversion, conflict prevention, booking, reschedule, cancel, notes, tasks, outcome capture and an outcome dashboard. No external calendar is written and no invitation is sent.
6. **Paid assessment intake** collects the owner goal, period/currency, unit economics scenario inputs, aggregate inquiry/estimate counts, capacity, cash timing, and scope/engagement confirmations. Aggregate counts are validated for consistency and expanded into scenario rows rather than pretending to be customer records. Missing capacity, cash or complete job costs remain explicit unknowns.
7. **Mock checkout** starts only from a paid assessment draft. Price and currency are editable practice values, clearly not live commitments. Success requires scope and engagement confirmation; failure, cancel and refund paths are supported. Payment events use idempotency keys, so exact duplicate events are recorded once. Repeated distinct success notifications may be audited, but they create only one fulfillment handoff for the same valid purchase. Refund is accepted only after payment, late failure/cancel after payment is rejected, refund cancels pending fulfillment without deleting task history, and a refunded order can be re-purchased only through a new mock order. No card data or real payment transaction exists.
8. **Release** shows onboarding completion, authorization/privacy/persistence/accessibility audit, unresolved live dependencies, rollback instructions and reproducible local start/test commands.

### Repeatable offline end-to-end smoke

Run:

```sh
npm run smoke:bizdev
```

The script verifies one fictional lead from discovery through explainable qualification, supervised outreach, exact approval, duplicate queue protection, simulated delivery, reply stop, refresh-shaped persistence, complimentary report generation, consultation conflict handling and completion, comprehensive paid intake, paid report/action plan, mock checkout success/failure/cancel/refund, duplicate payment-event handling, offline restart behavior, daily priorities, release audit and final pipeline stage. It uses pure local modules only: no server, network, live provider, real records or external inference.

### Launch and rollback checklist

Before any future live launch, all of these must be resolved explicitly; none is resolved by this release candidate:

- authorized production domain/hosting and deployment decision;
- real email sending provider, mailbox webhook/reply ingestion and suppression synchronization;
- real calendar provider availability/conflict/write integration;
- real payment provider, approved live pricing, tax/refund policy and webhook verification;
- production authentication/operator accounts, tenant isolation and backup retention policy;
- verified production logo asset and final brand approval;
- live Windows Qwen 7B behavior, accepting that valid abstention/no visible contribution is honest success.

Rollback remains local-file based: stop using the workspace, choose the newest `data/business-development.json.backup-<timestamp>` created before the problematic write, run `node scripts/bizdev-rollback.cjs <backup-file>`, restart the local server and verify `/api/bizdev` before reopening the UI. The rollback script preserves later suppressions fail-closed.

### Local start/test instructions

```sh
npm install
npm test -- --runInBand --watchAll=false
npm run smoke:bizdev
npm run build
PILOT_ROOT=/tmp/swa-pilot MP_PLUGIN_PATH=<authorized-local-path> BGA_RUNTIME_PATH=<authorized-local-path> node scripts/pilot-check.cjs
npm start
```

Open the local app, sign in, then choose **Business Development**. Run fictional Discovery, review a prospect, generate the complimentary report, practice simulated outreach and reply stop, book/complete a simulated consultation, prepare the paid assessment, and exercise mock checkout success/failure/cancel/refund. Browser/export validation remains separate from the pure offline smoke test. Live Qwen evidence must always be reported separately from controlled fixtures and deterministic fallback.

## Milestone 4.1 fleet-assisted prospecting and lead intelligence

Milestone 4.1 adds a clearly labeled fictional simulation layer for fleet-assisted prospecting. It does not enable live fleet routing, discovery, retrieval, inference or outreach.

### Fleet health and routing view

The **Fleet intelligence** tab shows simulated search, research, mesh, image, video and local-model lanes with timestamp, source, healthy/degraded/offline/unknown/stale state, usable capacity and fallback reason. Logical worker reports are never represented as proof of physical computer availability. Routing is deterministic local simulation only: bounded parallelism, retry limits, timeout accounting, partial failures and offline fallback are modeled without any network or external routing, including free services. The preferred local Qwen 7B interface remains only an interface label; no model call is executed.

A server-only read-only status adapter exists at `/api/bizdev/fleet-status` for future operator-approved health checks. It is disabled by default and returns no hosts or endpoint URLs. Enabling it requires both `SWA_FLEET_STATUS_ENABLED` and `SWA_FLEET_STATUS_URLS`; every hostname must also be present in `SWA_FLEET_STATUS_ALLOWLIST`. HTTPS is required except loopback/private HTTP development addresses. Responses are JSON-only, GET-only, size-capped and timeout-capped. Mocked tests assert that the disabled adapter and rejected endpoints make zero external calls. Even when enabled, it is only a health/status reader: it cannot route work, infer, crawl, send, book, purchase or write provider data.

### Fictional discovery and review workflow

Manual and recurring fictional discovery use industry, geography, time zone, daily candidate caps, pause/resume, persisted run history, restart-key protection and active-run overlap protection. Manual due-run control is always available. Automatic due checks are opt-in, default off and run only while the app is open; they use a short-lived cross-tab lock plus persisted interval-slot restart keys, but there is still no background scheduler or live retrieval. Before claiming or running a slot, the open app reads the latest server or shared local workspace state and proceeds only when it materially matches the tab; a divergent or unavailable shared workspace makes the optional automatic check skip rather than overwriting operator edits, undoing removals or duplicating a completed slot after the short lock expires. Manual due-run control remains available. Workspace merges also dedupe recurring runs and run history by `runKey`, and dedupe fleet candidates by fixture/domain identity while preserving the more advanced review state such as `imported`. Caps still apply to real later slots and later days. Fixture rows are private fictional `.example` businesses with website and competitor evidence, source URLs, observation dates, implications, owner questions and deliberate gaps/conflicts/unsupported claims. Out-of-scope rows may be evaluated for transparency but do not consume the capped in-scope daily allowance.

Each candidate shows explainable research-priority scoring, ranking reasons, conflicts, evidence gaps and a next action. Research priority is not verified interest, sales qualification or permission to contact. Unsupported causal or superiority claims are excluded from imported reportable evidence. The daily dashboard counts new review, actionable research-qualified, skipped, suppressed and imported rows separately. Actionable research qualification matches high-priority importable rows; conflicting, blocked, excluded, suppressed, skipped and duplicate rows are excluded with separate reasons.

Nothing imports automatically. The operator must explicitly approve an importable candidate, then import approved candidates. Deduplication across fleet runs and the existing pipeline is enforced, and suppressed/out-of-scope rows remain unimported. Imported candidates connect to the existing complimentary assessment and editable draft workflow, including approval invalidation, suppression, stop rules and the no-send boundary.

### Operator walkthrough

1. Open **Business Development → Fleet intelligence**.
2. Inspect the health/routing table and choose healthy, degraded or offline simulation. Optionally read the server adapter status; unless explicitly configured it must report disabled without probing.
3. Save fictional discovery filters/caps or use defaults. Pause/resume recurrence as desired.
4. Run manual discovery, then try the same browser/action again and confirm overlap/restart protection or persisted history rather than duplicate import.
5. Review candidate evidence, conflicts, gaps, score reasons and next actions. Approve only strong fictional candidates; skip weak rows.
6. Import approved candidates explicitly, generate the complimentary assessment and create/edit a draft. Confirm approval alone never sends and stop/suppression rules remain active.
7. Reload or restart and confirm candidates, run history, routing snapshots, automation settings and imported pipeline records persist.

### Limitations and unverified items

- All fleet search/research outcomes are fixtures or deterministic offline fallback, not evidence about real machine availability.
- The status adapter was tested only with mocked fetch responses in this milestone.
- No hosted Larry Powerhouse endpoint, SearXNG node, mesh lane, image worker, video worker, OpenRouter, Jina, local Ollama or physical computer was contacted.
- Recurring discovery is not autonomous/background work.
- Research-qualified rows are not sales-qualified leads and must not be treated as permission to contact.
- Live discovery/outreach/email/booking/payment/provider writes, external inference, model downloads, deployment and production use remain unresolved and prohibited in this private pilot.
