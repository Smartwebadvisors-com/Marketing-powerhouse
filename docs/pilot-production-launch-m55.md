# Milestone 5.5 — scoped Larry pilot-production launch hardening

This document covers the scoped release candidate that merges the Milestone 1–5.4 Business Development work into the actual Larry production codebase state. It is written for `https://larry-powerhouse.p2psites.com/` only. Hostinger and `MarketingPowerhouse.com` are forbidden targets.

## Read-only production evidence collected 2026-12-31

Verified with existing authorized stampede access; no secret values were copied:

- application path `/home/lanebot/larry_fleet/src/Marketing-powerhouse`;
- supervisor `/home/lanebot/larry_fleet/run.sh` with the `larry-fleet` Cloudflare tunnel and port `3011`;
- process user `lanebot`; Node `v22.23.2`; runtime data under `/home/lanebot/larry_fleet/data`;
- current deployed git base `2999f7fd0f9370526ef28fb95a657c013ab08e22` on `devin/1766432060-creative-studio`, plus uncommitted production changes;
- active persistent files include `powerhouse_studio.json`, `campaigns.json`, generated image/video history and Creative Studio backups;
- current runtime has `STUDIO_AUTH_REQUIRED=0`, which conflicts with the launch requirement for an authenticated operator app and is corrected by the scoped runtime template;
- current build has no `build/build-meta.json` or `/api/version` JSON and is older than the Business Development milestones.

Repository workflow evidence remains build-only: `.github/workflows/ci.yml` runs install, tests, smoke, build and artifact upload. It has no deployment, SSH, hosting, Hostinger or p2psites step. No evidence shows that opening or merging a GitHub PR itself updates the Larry host. The deployment route verified here is the existing operator-managed stampede path above.

## Release-base decision

The release base is an exact source snapshot of the deployed production application, not merely `main` and not the tip of the later creative-studio branch. This avoids dropping production behavior or silently shipping unrelated later work.

The scoped merge preserves the existing Studio, Creative Studio, Prospect Hunter, campaign, media, integration and persistence workflows while adding Business Development. One inactive untracked `server/imageEdit.js` adapter found on the host was intentionally excluded from the release: it was not mounted by the running app and its direct external Gemini editing path conflicts with the zero-paid/Fleet-only launch boundary. No active production feature depended on it.

## Launch hardening in this branch

- Fictional fixture routes now require `MP_BIZDEV_FIXTURES_ENABLED=1` in addition to private-pilot mode. Production must leave this unset or `0`.
- Live Business Development storage starts as an empty manual operator workspace instead of silently seeding fictional demo records.
- Browser reconnect logic does not merge cached demo records into live server storage.
- `/api/version` exposes non-secret build identity matching `build/build-meta.json`.
- `HOST` is configurable; the Larry runtime template binds the Node service to `127.1` because Cloudflare Tunnel is the public route.
- `deploy/larry-powerhouse.run.sh` preserves existing secret-file handling while forcing safe production overrides: authentication on, private pilot/zero-paid mode on, live discovery/retrieval/SMTP off, fixtures off, live Business Development storage under the shared data directory.
- Live Prospect Hunter collection is blocked in private-pilot mode; existing prospect history remains visible, but new real hunts are inactive until separately authorized.

## Required pre-deploy verification

Before deployment, record outputs for:

1. exact release SHA and scoped PR diff from the production-base snapshot;
2. passing GitHub CI for the scoped release PR;
3. local full Jest, production build, `verify:m50`, `verify:m54`, smoke and negative pilot-safety checks;
4. `MP_RELEASE_TARGET_URL=https://larry-powerhouse.p2psites.com/ npm run release:check` returning success;
5. release build metadata containing the same exact SHA, `environment=production` and the Larry-only expected URL;
6. verified backup archive containing the current app source/build, runtime scripts and data files, with restoration verified into a disposable directory;
7. rollback script syntax and dry verification;
8. confirmation that no Hostinger/MarketingPowerhouse.com credential, target, DNS or deployment setting is used.

## Deployment sequence

Use only the existing authorized stampede path. Do not change DNS, Cloudflare tunnel configuration, Hostinger or account permissions.

1. Prepare the new release outside the live path, including prebuilt `build/` and production dependencies.
2. Create the timestamped pre-release backup on the server with restrictive permissions.
3. Verify the backup by extracting it to a disposable directory and comparing key hashes.
4. Install the scoped runtime script as `/home/lanebot/larry_fleet/run.sh` after preserving the old copy in the backup.
5. Stop the existing Node process, synchronize the verified release into the application path, and start it through the existing supervisor route.
6. Verify locally on the server before public smoke tests: `/api/health`, `/api/version`, unauthenticated `/api/bizdev` rejection, authenticated safe defaults, fixture 404, correct storage paths and no live switches.
7. Verify externally at `https://larry-powerhouse.p2psites.com/`: HTTP 200 or login page as appropriate, exact build asset/meta commit, authentication required, no exposed fixture/demo records, and health/version identity.
8. If smoke fails, execute rollback immediately.

## Rollback route

The pre-release backup must include the prior app tree, prior `run.sh`, runtime environment file references (without copying secrets into git), and data inventory/checksums. Rollback is:

1. stop the new Node process;
2. restore the backed-up application tree and prior `run.sh` into their original paths;
3. leave newer Business Development data in place unless it is corrupted; if corrupted, restore the newest pre-release BizDev backup and preserve suppression keys fail-closed;
4. restart through the existing watchdog/supervisor path;
5. verify prior bundle/health/login behavior and record the rollback cause and hashes.

## Functions intentionally inactive after launch

- live public prospect discovery/retrieval and recurring discovery schedules;
- real Prospect Hunter hunts;
- external SMTP delivery, automatic follow-up sends and provider writes;
- real booking/calendar and payment automation;
- live GoHighLevel publishing/scheduling;
- public review intake while private-pilot protection remains enabled;
- fictional fixture endpoints;
- paid/hosted AI fallback and browser API-key overrides.

Operator-initiated manual evidence, assessments, pipeline review, Creative Studio work and existing authenticated Studio/campaign workflows remain available subject to their existing zero-paid and private-pilot guards.
