# Milestone 5.2 Larry release-target audit

## Read-only evidence collected on 2026-12-30

Repository/remotes:

- Review branch: `devin/1798700000-qualification-supervised-email-m52`, started from PR #31 SHA `ada86752997da055813a1ed4aa5591d232ee23cc`.
- `origin/main`: `5300f9117fcbba8bc81584464ed3b072c233e701`.
- `origin/baseline/live-2026-12-21`: `4e96c8a588ccce2467605fd60941ee9e9b6ad933`.
- `origin/devin/1798660000-supervised-outreach-m51`: `ada86752997da055813a1ed4aa5591d232ee23cc`.

Repository workflow evidence:

- `.github/workflows/ci.yml` runs only `npm ci`, tests, smoke, production build and artifact upload.
- It has no deploy, publish, hosting, Hostinger, p2psites, SSH or release step.
- Push triggers are limited to `main`; pull requests also run validation. A stacked review branch/PR can run CI but cannot deploy through this workflow.

Live target evidence:

- `https://larry-powerhouse.p2psites.com/` serves `static/js/main.b74c424f.js` and `static/css/main.86f0cef8.css` with Cloudflare/Express headers and `last-modified: Tue, 22 Dec 2026 18:58:08 GMT`.
- The live HTML still has build lane `marketing_powerhouse_image_enhance_20261210` and Google tag `G-YGBHH4F2HQ`.
- `/api/health` and `/api/version` return SPA HTML rather than API JSON.
- The downloaded live bundle is 718,184 bytes, SHA256 `994b637a5bf4f9ec443611e01ed0141632295c2f061b085826f516e1138300ca`. It contains the old image lane marker but no `Business Development`, `bizdev`, supervised-outreach or review-opportunity strings.
- A read-only local build of `baseline/live-2026-12-21` produced `main.4cfaefcd.js`, SHA256 `17ac3468a9f5e6acf32a5f668e1956b38c3261e3b635710552a2a32393246a07`, size 669,537 bytes. That build also lacked Business Development strings but did not match the live bundle. This comparison is inconclusive because the first baseline build reused current `node_modules` through a symlink.
- The pre-5.2 PR #31 local bundle was `main.4183e81e.js`, SHA256 `487f1bf16eb74affa9aaa8d37c4f117d82814b32f7bd9a60332951e5f9f835e6`; Larry reported the Windows 5.1 bundle as `main.65bbad7f.js`. Neither matches the live `main.b74c424f.js` evidence already gathered.

## Current mapping conclusion

Verified:

1. The intended release target is only `https://larry-powerhouse.p2psites.com/`.
2. This repository's visible GitHub workflow does not deploy anything.
3. The current live Larry site is not serving the Milestone 5.x Business Development application; it appears to be an older pre-Business-Development build.
4. Hostinger and `MarketingPowerhouse.com` are forbidden targets and were not accessed or modified.

Unknown/unverified:

- No provider-side deployment hook can be verified from repository files. Any p2psites/Cloudflare/hosting hook, manual deployment, upstream build cache or external automation outside this repository remains unknown.
- The alleged Hostinger linkage is unverified. No evidence in this repo maps a GitHub push or PR to Hostinger.
- The exact source commit/build environment for live `main.b74c424f.js` is unknown. Build-identity gaps in older builds make retrospective mapping unreliable.

## New build/release controls

Milestone 5.2 adds:

- `scripts/build-with-identity.cjs` as the production build path. It embeds app version, full commit, environment and release-target mode into the browser bundle and writes `build/build-meta.json`.
- `scripts/check-release-target.cjs` / `npm run release:check`, which fails closed for Hostinger, `marketingpowerhouse.com`, non-HTTPS or any target other than exactly `https://larry-powerhouse.p2psites.com/`.
- Visible in-app identity text showing environment, version, build commit and release-target mode.
- If no release target is configured, the build is explicitly `review-build-only` and is not authorized for publishing.

These checks do not deploy or change infrastructure. They prevent a future release script/operator from treating an incorrect configured target as valid, but they cannot control provider-side hooks outside the repository.

## Safe Larry-only future release procedure

Use this only after Larry separately authorizes release in writing:

1. Choose the exact reviewed commit SHA and confirm all stacked dependencies are merged/available in the intended order.
2. Checkout that SHA cleanly; run `npm ci`, full tests, `npm run smoke:bizdev`, `npm run build` and `npm run release:check`.
3. Confirm `build/build-meta.json` contains the exact SHA and `expectedReleaseUrl` `https://larry-powerhouse.p2psites.com/`; do not use a build without this identity.
4. Set `MP_RELEASE_TARGET_URL=https://larry-powerhouse.p2psites.com/` only for the release command. If `npm run release:check` fails, stop.
5. Before changing the live Larry app, capture a rollback bundle: current HTML, static asset names/hashes, server artifact/container/process identifier, data backup and restore checksum.
6. Deploy only through the operator-managed Larry Fleet/p2psites procedure. Never deploy to Hostinger or `MarketingPowerhouse.com`.
7. After deployment, verify the served HTML references the new bundle and the visible build identity matches the exact SHA. Check login, health, Business Development, and rollback controls.
8. Record release time, operator, SHA, artifact hashes, data backup ID and rollback artifact location.

## Rollback procedure

1. Stop further writes and pause business-development work in the UI.
2. Restore the prior artifact/process/static bundle captured in step 5.
3. Restore the prior data backup only if the release corrupted data; otherwise preserve the newer data and reconcile manually.
4. Verify the visible build identity returned to the prior SHA and run login/health/Business Development smoke checks.
5. Record the rollback cause, exact restored SHA/artifact hashes and remaining data differences.

## Push/PR safety for this milestone

A push to the stacked review branch and opening a PR do not trigger deployment according to the visible workflow. They can trigger validation only. Because provider-side hooks outside the repo are unknown, this audit labels that residual risk explicitly; no deployment settings or infrastructure were changed.
