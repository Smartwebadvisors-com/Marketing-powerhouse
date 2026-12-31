# Milestone 4.5 — prospecting and Fleet verification

Milestone 4.5 adds a server-side prospecting preflight and a repeatable isolated Fleet verification harness. It does **not** activate live collection, prove real public data, prove production Fleet connectivity, or prove real Qwen quality.

## Operator preflight

The authenticated `GET /api/bizdev/prospect-discovery/preflight` endpoint evaluates the saved discovery setup and the durable Fleet queue without exposing endpoints, payloads or secrets. The Discovery UI renders the same checks in plain English:

- target industries, territory, exclusions, operator approval and approved sources;
- per-source permission and operator approval;
- row/page/time/rate limits;
- the separate live-activation boundary;
- durable queue state, active prospect jobs and pause state;
- recent worker heartbeat and whether a worker advertises `prospect-evidence-retrieval`;
- whether a structured-output worker advertises a local model identity such as `qwen2.5:7b-instruct`;
- zero-paid and zero-external-inference job boundaries.

Statuses mean:

- `ready`: no failed setup check; optional worker/model warnings may still exist;
- `degraded`: deterministic preview/ranking remains safe, but worker or model verification needs attention;
- `blocked`: setup or safety prerequisites are incomplete.

Model identity is only what an authenticated worker advertised during verification. It is not proof of real Qwen output quality. Deterministic evidence parsing, dedupe, rankings and fallback do not depend on Qwen.

## Repeatable isolated verification

Run locally or on Windows from the repository root:

```powershell
npm ci
npm run build
node scripts\verify-m45-fleet.cjs
```

Linux/macOS use the same command with forward slashes or `npm run verify:m45`. The script allocates temporary loopback ports, creates disposable data/queue files under a temporary verification root, starts the real production Express server, starts a loopback fictional directory/website/model fixture, and spawns the real `scripts/fleet-ai-worker.cjs` process. It writes `m45-fleet-verification-report.json` in the temporary root and exits nonzero if any check fails. Set `M45_VERIFY_ROOT` to keep artifacts in a chosen folder.

Verified behavior:

1. operator authentication and preflight diagnostics;
2. actual queued worker discovery from a fictional directory;
3. bounded retrieval of the linked business website and `/contact` follow-up;
4. no login or offsite retrieval;
5. worker control-plane disconnect handled without partial state;
6. queue pause blocks leasing and resume restores it;
7. a transient source failure is completed as a retryable job, then a later worker run recovers it;
8. offline local model still permits deterministic retrieval;
9. online loopback model identity is recorded when advertised;
10. a valid constrained abstention leaves deterministic fallback/ranking intact;
11. explicit worker registration/heartbeat/last-success diagnostics;
12. selected-row import preserves dated source provenance and repeat import deduplicates;
13. audit and preflight contain no token or endpoint values and no paid/external jobs.

The loopback “Qwen” endpoint is a fixture that returns constrained JSON. It validates contract handling only; it is not a real model. A `pass` result therefore means the application, queue and worker code paths were exercised correctly in isolation. It does not mean real Fleet workers, real Qwen, real DNS, real robots interpretation or public collection were verified.

## Separate approval remains required for live use

Do not set live activation variables or connect real sources during this verification. Live use still requires the separate Milestone 4.4 checklist: written source permission, exact territory, robots/terms review, retention and suppression decisions, worker host review, rollback/pause ownership, one final isolated rehearsal, and Larry's exact activation attestation. Fixture success must never be represented as live verification.
