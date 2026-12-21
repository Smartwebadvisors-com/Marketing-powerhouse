# Marketing Powerhouse — Creative Studio integration blueprint

## 1. Purpose and module boundaries
Make Creative Studio a native module within Marketing Powerhouse (MP), using its existing application shell, brand/client workspace, campaigns, asset storage, user access and reporting rather than duplicating them. The architecture below is a proposed contract, not an audit of MP's code. Confirm repository conventions before settling names or technologies.

**MP owns:** client/brand selection, campaign strategy, content briefs, social copy, channel plans, schedules, approval and reporting.  
**Creative Studio owns:** creative brief interpretation, generation or import, visual design and editing, deterministic layouts, evidence-based QA, native master/derivative tracking, print preflight, mockups and commercial-use evidence.  
**Shared platform:** tenant isolation, authenticated roles, job queue, storage, audit trail, budget/usage, provider config and secrets.

## 2. Source map

| Original path | Role in the module |
|---|---|
| `plugin.json`, `.codex-plugin/plugin.json` | Identity/version and host-specific presentation metadata. Keep as source evidence; don't treat them as web runtime manifests. |
| `skills/creative-director/SKILL.md` | Router and production policy. |
| `skills/creative-director/agents/openai.yaml` | Original agent presentation configuration. |
| `references/production.md`, `generation-masters.md` | Still and motion creative brief, native dimensions, master handling. |
| `references/layout.md`, `operations.md` | Exact typography/logo placement; selective edit, restore, lift shadows, print preflight, job isolation. |
| `references/commercial-suite.md`, `inspectors.md` | Collections, merchandise, rights, MP brief/handoff, quality checks. |
| `references/evaluation.md`, `test-manifest.json` | Evaluation criteria and required coverage. |
| `scripts/studio_image.py` | Deterministic edit, restoration, shadow adjustment, verification, layout, print preflight and proof CLI. |
| `scripts/studio_layout.py` | Exact flat typography and logo compositing. |
| `scripts/print_size.py` | Target dimensions/effective PPI math. |
| `scripts/job_assets.py` | Scoped asset evidence and rights audit; not a multi-tenant security boundary. |
| `evaluation/` | Test manager, SQLite benchmark evidence, fixture manifest, runner, package validation, cost guard/reservation/preflight, unit tests. |

Paths below `skills/creative-director/` above are relative to that skill. Read scripts before wrapping them; respect actual argument names, outputs and exit codes.

## 3. Proposed workflow
1. Open a brand and campaign in MP; select Create Creative Job.
2. MP sends a normalized brief; Studio checks required inputs and resolves approved assets with server-side identity checks.
3. Studio routes still art, branded layout, selective edit, restore, fine art, merchandise, print, or motion planning. It estimates supported provider capability, dimensions and cost before any live request.
4. Generate a candidate with an authorized provider or import an original. Retain native original bytes and source metadata. Use deterministic overlays/retouches when required.
5. Inspect the actual output against the brief and approved brand source; compare protected pixels where applicable. Record attempted output and QA; make no more than two corrections, preserving history.
6. Select and store approved native master. Export channel crops, proof or merchandise mockup from the approved master. A proof is not automatically a vendor-approved production file.
7. Return the approved asset manifest to MP campaign workspace. Display draft/ready-for-review/approved/proof/release-blocked accurately. Publishing is a separate permissioned workflow.

## 4. Suggested brief and result contracts (adapt to current MP schema)

Example input (synthetic only):
```json
{
  "brief_id":"brief-001",
  "tenant_id":"tenant-demo",
  "client_id":"client-demo",
  "brand_id":"brand-demo",
  "campaign_id":"campaign-001",
  "objective":"Launch a new service",
  "audience":"Local business owners",
  "channel":"social",
  "deliverable_type":"branded_graphic",
  "dimensions":{"width":1200,"height":628},
  "exact_copy":"Grow with confidence.",
  "cta":"Book a consultation",
  "approved_asset_ids":["logo-v1","font-v1"],
  "restrictions":["Use approved logo and copy","Do not publish automatically"],
  "rights_status":"pending",
  "requested_budget":{"currency":"USD","max_cents":0}
}
```
Resolve IDs under the authenticated tenant and campaign; do not trust a caller's tenant ID for authorization.

Example result (illustrative, not generated evidence):
```json
{
  "brief_id":"brief-001",
  "job_id":"job-001",
  "campaign_id":"campaign-001",
  "status":"ready_for_review",
  "assets":[
    {
      "asset_id":"asset-001",
      "revision":1,
      "role":"candidate",
      "dimensions":{"width":1200,"height":628},
      "format":"PNG",
      "qa_status":"REVIEW",
      "source_asset_ids":["logo-v1","font-v1"],
      "unresolved_requirements":["Commercial rights review"],
      "usage_notes":"Review required before release"
    }
  ]
}
```
Use persisted asset IDs or authorized signed download links, not local CLI paths. Measure actual output dimensions and format. Persist hashes, origin/provider/version, prompts, native vs exported dimensions, edit masks, license evidence, human contributions, reviewer and approved uses.

Suggested records (reuse MP equivalents):
- creative_job: tenant/client/brand/campaign/brief ID, requested operation, state, budget, idempotency key and timestamps.
- creative_asset + revision: role, storage key, sha256, source lineage, dimensions, format, ICC/alpha metadata, native dimensions, approval state.
- creative_attempt: original/subsequent attempts, tools/model, exact parameters, cost, errors, evidence and timestamps.
- creative_review: checks, actual evidence, scores, unresolved defects, correction, reviewer, commercial decision.
- creative_usage: reservation, authorized cap, reconciliation, provider usage and expiry.
Keep IDs, attribution, access controls and history consistent with MP.

## 5. Existing deterministic production routes

The following commands use a private root and an existing client/job directory; adapt these to safe server-assigned paths and validate input types. Never let clients specify the host root or arbitrary arguments. Invoke a fixed command list with structured arguments, not shell concatenation. Run worker processes with restricted permissions and CPU/memory/time limits.

```sh
# Working directory: plugin-source/
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 edit source.png candidate.png allowed.png edited.png
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 verify-outside source.png edited.png allowed.png
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 lift-shadows source.png allowed.png lifted.png --lift 12 --feather 8
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 restore source.png dust-mask.png restored.png
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 layout background.png layout.json branded.png
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 preflight branded.png vendor.json
python skills/creative-director/scripts/studio_image.py --job /private/studio client-a job-1 proof branded.png vendor.json proof.tiff
python skills/creative-director/scripts/job_assets.py /private/studio client-a job-1 print
python skills/creative-director/scripts/print_size.py 8 10 --ppi 300
```

These are example invocations; the named source images, fonts, logo, masks, specs and rights manifests must actually exist inside the active isolated job. Match each operation's input constraints. For edit masks, 255 permits change for edit/composite; verify-outside checks the complement. The separate verify operation uses the protected mask. Decode JSON reports, exit statuses and failure messages; failed checks must not become successful jobs. Persist outputs only after validation, preserve originals and prevent overwrite. For print: obtain real vendor trim, bleed, safe area, format, ICC, alpha and PPI; a resampled image does not recover native detail.

## 6. Application surfaces and integration
Use MP's existing design system, routes and RBAC. Provide a Creative Studio workspace with:
- Brand/campaign context, approved asset picker, creative brief, presets and deliverable specifications.
- Studio job list, progress, attempts and clear error/retry state.
- Preview, zoom/crop review, source/candidate comparison, selective-edit mask upload, and quality checklist.
- Approval and export controls, version history, rights evidence and attach-to-campaign action.
- Print proof and merchandise workflows, separately labeling artwork, mockups, vendor proof and reviewed deliverables.
- Motion/storyboard planning as a distinct feature; show rendering only when a real authorized adapter exists.

Suggested service routes, subject to existing conventions: create job, read/list job, submit review, request allowed correction, approve revision, export derivative, attach approved asset to campaign, and cancel queued job. Use authenticated access, ownership checks and idempotency. Prefer queues for image/video work; validate callbacks and reconcile asynchronous provider events.

## 7. Generation and provider adapters (new engineering)
The original source does **not** implement a paid image generator/video API adapter or web frontend. Its native-tool references are instructions for the original host. Connect MP's existing provider layer or add a capability-based interface, e.g. generate, edit, status, cancel, and cost estimate/reconcile methods as actually supported. Keep availability, model selection, native sizes, masks, output format, job states, usage and licensing explicit. Mock provider first. Connect live services only after the user authorizes provider selection and budget. Verify current API documentation and model-specific behavior during implementation. Optional Runway/video integrations likewise require independently configured credentials, provider policy and cost checks.

Do not embed credentials or request captured ChatGPT session tokens; use secret manager/server-side environment configuration. The source's $10 cap is an evaluation-safety cap, not a production pricing model. Make production limits separately configurable and approved; keep reservations durable and atomic, authorize against worst-case cost, reconcile actual cost and handle retries/failed requests. No paid requests by default.

## 8. Security, rights and operational requirements
- Enforce tenant-scoped authorization for every record, upload, object read, signed link, job, review and campaign association; check worker ownership server-side. No shared cross-tenant asset directories.
- Treat inputs and provider results as untrusted. Check upload MIME/magic, dimensions, byte limits, decompression, file names and policy; reject unsafe paths/symlinks and malformed masks/specs. Harden workers, restrict egress and add timeouts. Limit direct file operations to private job workspaces. Source path checks alone do not establish multi-user security.
- Preserve exact approved brand logos and text through deterministic layout when appropriate; review actual outputs visually, check glyphs, contrast, legibility, crops, masks and file integrity.
- Keep originals immutable, revisions auditable and recoverable, with explicit retention and deletion policies. Evidence, client files, secrets and production outputs stay outside Git.
- Asset rights need documented permission for intended use and a responsible reviewer; preserve licensing evidence. Do not imply that generated art establishes exclusivity or registrations.
- Reuse the current MP app's approval and publishing workflow. Do not auto-publish or auto-send based on generation alone.
- Monitor job failures, queue latency, provider health, spend, storage and safety issues; avoid logging private asset contents or credentials.

## 9. Implementation phases and exit gates

| Phase | Outcome and exit gate |
|---|---|
| 0 — Discovery | Inspect MP repository and map real models, services, existing creative features, stack, deployment and ownership. Verify source hash baseline and regression tests. |
| 1 — Foundation | Immutable source snapshot, module UI/permissions, feature flag, job model, asset lineage, safe worker and mock provider. Test tenant separation. |
| 2 — Deterministic studio | Scoped edits, masks, restoration, exact typography/logo layout, print-size/preflight/proof and rights audit. Validate originals remain intact. |
| 3 — Creative generation | Authorized provider adapters, capability discovery, native master persistence, review loop, budgets, retries, errors and cancellation. Mock all live calls in CI. |
| 4 — Campaign integration | Brief contract, asset approvals, derivative export, campaign attachment and downstream scheduling handoff. Verify access and rollback. |
| 5 — Staging and release | Run MP integration/security suites and the original benchmark protocol as applicable; log first- and final-pass evidence, approved budget, actual host evidence, defects and rollback. Production release only after authorized sign-off. |

## 10. Acceptance tests
- Existing plugin local suite: run unmodified source tests; compare against this handoff's baseline of 31/31 passing.
- End-to-end mock flow: select synthetic brand/campaign; create scoped brief; produce/import candidate; apply exact copy and approved flat logo; inspect; retain and approve native master; export crop; attach to same MP campaign.
- Identity: a user from another tenant cannot view, modify, download, execute or associate another tenant's job, rights evidence or assets.
- Precision: out-of-mask RGB/alpha and ICC/canvas restrictions verified; invalid masks, overflowed text, missing logos, malformed specs and unsafe paths fail closed.
- Print: compute native effective PPI and measured bleed-inclusive proof dimensions; check alpha/ICC; low native resolution and pending vendor approval are surfaced. Do not market an unverified proof as print-ready.
- QA: original attempt preserved, up to two corrections, all required evidence recorded, blocking QA/rights defects prevent release.
- Cost: no real charges in tests; simulated cap, duplicate request, reservation race, reconciliation and failure cases are tested.
- Provider unavailable: UI and worker report NOT AVAILABLE/NOT VERIFIED, not successful rendering.
- Release protocol: preserve the source's 15 scenarios × 3 = 45 independent runs, required evidence and scoring; separate local unit tests from host/production acceptance. All 45 were NOT RUN for this export.

Make a staging demo and share a test report with actual outcomes. Do not claim the new module is production-ready until its integration, tenant isolation, live provider behavior (with approval), and launch controls have been verified.
