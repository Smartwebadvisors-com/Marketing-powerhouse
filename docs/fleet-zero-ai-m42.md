# Milestone 4.2 — Unified private Fleet build with zero paid AI

## Corrected target and scope

The only integration target for this milestone is the existing Larry Marketing Powerhouse Fleet application at `https://larry-powerhouse.p2psites.com/`, backed by the `Smartwebadvisors-com/Marketing-powerhouse` repository. Hostinger and `MarketingPowerhouse.com` are **not** targets for this build and must not be accessed or modified from this milestone.

The target application, its login, clients, data, campaigns, brand/content workflows, social calendar, analytics, Creative Studio, Fleet interfaces and Business Development workflow must be preserved. This review build is private and fictional-only; it does not deploy, merge, migrate, copy real data or perform live outreach.

## Deployment prerequisites, read-only

No non-secret documented release mechanism in this repository currently authorizes this workspace to update the original Fleet installation automatically. Existing documentation records the original Fleet installation as a separate operator-managed application. CI produces a build artifact but does not deploy it.

Before any real release, a separate operator with existing target access must provide/perform:

1. A verified host/application snapshot or equivalent backup of code, environment and persistent data.
2. The current production branch/revision and any unmerged local differences.
3. The exact process manager, service name, port, reverse-proxy route and data directories.
4. A maintenance window and rollback approval.
5. A non-secret update procedure confirming how the separate operator installs a reviewed artifact.
6. Explicit environment values for trusted self-hosted AI/media routes and worker credentials, stored outside git.

This build does not inspect secret values, probe the host, access production, change DNS/configuration, merge or deploy.


## Read-only operator preflight, staging, migration and rollback checklist

This checklist is documentation only; none of it has been performed against the target.

### Read-only preflight

- [ ] Record the target's current branch, commit, uncommitted differences, process manager service, port, reverse-proxy route and environment variable names without exposing secret values.
- [ ] Snapshot code, build configuration, `data/studio.json`, `data/business-development.json`, generated media metadata/files, queue data and any other operator-confirmed persistent files.
- [ ] Verify snapshot integrity by restoring to a disposable staging location, not production.
- [ ] Confirm the separate operator owns the release and rollback decision.
- [ ] Confirm trusted local-only Mesh/worker route policy and worker token provisioning outside git.
- [ ] Confirm no public Ollama/model port is exposed.

### Staging/parity rehearsal

- [ ] Install the reviewed build in staging with fictional data only.
- [ ] Run `npm test`, `npm run build`, `npm run smoke:bizdev`, `node scripts/pilot-check.cjs` and `npm run quality:m42`.
- [ ] Compare login, clients, campaigns, brand/content workflows, social/calendar/analytics, Creative Studio, Fleet interfaces, MP/BGA adapters, both assessment levels, branded exports, pipeline, discovery, draft-only outreach, mock checkout, dashboard and 4.1 stale-tab/restart behavior.
- [ ] Verify zero outbound AI/provider/send/payment/booking calls with mocks or network logging.
- [ ] Verify queue pause/resume, worker failover, lease recovery, backups and restart restore.
- [ ] Record every difference as parity pass, intentional pilot block, or unresolved mismatch; do not claim real parity from repository comparison alone.

### Migration and rollback gates

- [ ] Production migration remains prohibited until a verified host snapshot and explicit operator approval exist.
- [ ] Rollback must restore the exact verified code/data snapshot and restart the pre-existing service/process definition.
- [ ] Rollback verification must include login, representative client/campaign visibility, assessment export, deterministic BizDev workflow, and no unintended provider/AI network calls.
- [ ] Any missing fact remains a launch blocker rather than an assumption.

## Zero-paid-AI policy

`MP_ZERO_PAID_AI` defaults to on. `MP_PRIVATE_PILOT` also defaults to on and **locks** zero-paid-AI mode so an attempted `MP_ZERO_PAID_AI=0` cannot weaken the pilot. In this mode:

- Browser `x-api-key` overrides are rejected before any upstream call.
- Anthropic, OpenRouter, subscription and free-cloud fallback routes are not used even if credentials exist.
- A generic Fleet Mesh label is insufficient. `/api/claude` first reads Mesh status and requires machine-readable proof such as `local_only: true`, `localOnly: true` or a route policy of `local-only`, `self-hosted-only`, `fleet-local-only` or `zero-paid-ai`.
- Mesh generation requests carry `paid:false`, `subs:false`, `local_only:true`, `allow_external:false` and `zero_paid_ai:true`.
- Campaign/brand/video text generation uses the same verified route check and fails closed when unavailable.
- Image/video worker URLs must be loopback/private or explicitly trusted through `MP_AI_TRUSTED_HOSTS`; otherwise the request is blocked before network use.
- Public intake, external research, live search, website audits and non-dry-run GHL provider writes are disabled in the private pilot.
- MP/BGA assessment inference remains restricted to loopback local-model endpoints.

## Fleet worker and queue design

The server persists a local JSON queue (`data/fleet-ai-queue.json` or `FLEET_AI_QUEUE_PATH`) with:

- idempotency keys, bounded daily/global/per-worker caps, priorities and audit events;
- authenticated outbound worker polling, never a public inference listener;
- lease tokens, expiry recovery, retry backoff and maximum attempts;
- pause/resume controls and opt-in schedules that are disabled by default;
- fictional schedule jobs deduplicated by interval slot across restarts;
- model/route/result metadata for operator review.

Workers must poll `/api/fleet-ai/worker/poll` with `Authorization: Bearer $FLEET_AI_WORKER_TOKEN`; completion uses `/api/fleet-ai/worker/complete` with the exact active lease token. Worker registration is rejected when it declares a public inference port. The token is a live dependency and is never committed.

`npm run worker:fleet-ai` starts the reference private worker. Required environment:

```bash
MP_FLEET_SERVER_URL=http://127.0.0.1:3003
MP_MODEL_ENDPOINT=http://127.0.0.1:11434/api/generate
MP_MODEL_NAME=qwen2.5:7b-instruct
FLEET_AI_WORKER_TOKEN=<operator-provided-secret>
FLEET_AI_WORKER_ID=windows-qwen
```

The worker supports Ollama `/api/generate` and OpenAI-compatible `/chat/completions`, performs read-only capability detection (`/api/tags` or `/models`), accepts loopback/private control endpoints or the authenticated HTTPS Fleet application control plane, and accepts only loopback/private model endpoints. It never downloads models, never opens a public inference listener and never assumes the server localhost is Larry's Windows machine.

## Quality gates and benchmarks

`npm run quality:m42` runs deterministic offline quality-gate regressions for fictional content briefs, long-form structure, social plans, exact structured output shape, unsupported claims, consulting uncertainty, evidence references, counts, calculations/measurement and causality safeguards. These checks compare with approved deterministic examples only; they do not invoke a model or invent paid-model comparisons.

For Windows machines with Qwen already installed, the opt-in local benchmark is:

```bat
set MP_MODEL_ENDPOINT=http://127.0.0.1:11434/api/generate
set MP_PLUGIN_PATH=<authorized local MP package path>
set BGA_RUNTIME_PATH=<authorized local BGA runtime path>
npm run benchmark:m42:qwen -- --report=m42-qwen-report.json
npm run benchmark:m42:content -- --report=m42-content-report.json
```

The consulting benchmark defaults to `qwen2.5:7b-instruct,qwen2.5:14b-instruct` and runs the existing two-run-per-business, sparse/rich fixed-seed assessment benchmark for each model. The content benchmark runs two fixed-seed fictional content brief, social plan and structured-output cases per model and reports validity, unsupported claims, abstention, formatting, speed and repeatability separately. Override `MP_BENCHMARK_MODELS` only with already-installed local models. Valid abstention remains acceptable; invalid output and missing loopback execution fail. Decision-insight generation is constrained: the server derives short evidence-grounded decision cards with exact IDs, the local model chooses one coherent card or a supplied abstention reason, and the server validates the IDs before rendering concise prose. Model-authored prose, invented or mismatched IDs, rejection and deterministic fallback remain distinct. These benchmarks do not download models or send private evidence externally.


## Repository inventory

Repository comparison was read-only. `origin/main` (`5300f9117fcbba8bc81584464ed3b072c233e701`) is the merge-base of `origin/baseline/live-2026-12-21` (`4e96c8a588ccce2467605fd60941ee9e9b6ad933`); therefore the checked baseline is strictly ahead and no unique `main` commit is lost by building on it. The baseline commit adds approximately 10,120 lines in 23 files, principally:

- Fleet text Mesh proxy and status integration;
- SearXNG/Fleet search interfaces and Jina-labelled escalation path (blocked in pilot);
- self-hosted z-image/image-enhancement and LTX video lanes;
- campaign generation, brand audit, uploads and prompt-template library;
- GoHighLevel publishing/scheduling interfaces (dry-run only in pilot);
- Creative Studio/Fleet navigation, dashboard and integrations UI.

Milestones 1-4.1 then add the Business Development workflow, MP/BGA adapters, evidence, branded exports, simulated outreach/pipeline/checkout, persistence/rollback, fictional discovery, recurring automation and review fixes. These are already layered below this PR; no capability was intentionally removed. The exact original Fleet host revision and data remain unverified because production access is outside scope.

## Unified capability/parity matrix

| Area | Unified review-build state | Verification type |
|---|---|---|
| Single login/private shell | Existing Studio cookie auth protects unified app and `/api/*`; worker routes use separate bearer auth | Server tests |
| Navigation | Business Development integrated by default beside Fleet, Creative Studio and campaign workflows | Jest/browser |
| Clients/campaigns/content/calendar | Existing Fleet/Studio workflows preserved | Existing suites |
| MP/BGA assessments | Existing adapters, evidence and branded PDF/Word exports preserved | Existing suites/smoke/pilot |
| Discovery/outreach/pipeline/checkout | Fictional 4.1 workflows and no-send safeguards preserved | Existing suites/smoke/pilot |
| Text generation | Verified local-only Mesh or queued worker; deterministic workflows remain offline | Mocked server tests |
| Image/video generation | Fleet self-hosted lane interfaces preserved; untrusted routes fail closed | Mocked configuration/tests |
| Live search/research/public intake | Disabled in pilot | Middleware tests |
| GHL publishing | Dry-run interface preserved; live writes blocked in pilot | Middleware tests |
| Persistent AI queue/worker | Implemented with lease recovery, caps, retry, pause, audit and opt-in schedules | Node/Jest tests |
| Local Qwen quality | Harness implemented; not executed in this Linux VM | Windows-only opt-in |


## Inference telemetry semantics

Assessment diagnostics separate `inferenceAttempted`, confirmed `executedInference`, `outputValidated`, `contributionUsed`, explicit `abstention`, and deterministic `fallbackUsed`. A rejected or abstaining model response can therefore prove loopback execution without being counted as accepted advice or hidden as “no inference.” Retry guidance targets exact constrained-choice failures such as unknown, mixed or mismatched IDs and authored prose, while strict evidence gates still permit a validated abstention rather than forcing acceptance. Benchmark summaries count an abstention only when it is both validated and semantically valid.

## Simulated versus verified

Simulated/mocked in this private review build: Mesh health/status, worker execution, content generation, media workers, provider interactions, external failures, failover and quality fixture evaluation.

Verified locally in this VM: queue persistence and idempotency, auth rejection, lease recovery, schedules, pilot blocking, browser-key override blocking, unverified Mesh rejection, zero Anthropic fallback, unified navigation, offline deterministic workflows, tests/build/browser behavior.

Not verified in this VM: real Windows Qwen execution, real Fleet Mesh/private worker connectivity, real production data/workflow parity and deployment. Those require the separate target operator and must remain outside this fictional review build until explicitly authorized.
