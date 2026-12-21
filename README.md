# Marketing Powerhouse Web Studio

A React studio for client profiles, content, campaigns, blogs, calendars, and
reporting, with Marketing Powerhouse plugin workflows integrated into the same app.

## Develop and validate

Use Node.js 22 and npm with the committed lockfile:

```sh
npm ci
npm start
```

Production and checks:

```sh
CI=true npm test -- --watchAll=false --runInBand
npm run build
node server.js
```

The Express server serves `build/` on `PORT` (default 3001). `npm start` runs the
React development server on port 3000. GitHub Actions runs tests and a production
build and retains the build artifact. Deployment to the existing domain remains
managed by its hosting provider; no hosting credentials or deployment changes
are included here.

## Integrated plugin workflows

Choose a client, then open **Powerhouse Workflows**. Select brand profiles,
strategy, content, creative direction, launches, local services, source
intelligence, prospecting, analytics, quality review, campaign planning, or
self-audit planning. Enter a task and paste relevant source excerpts or evidence.
The request uses only the selected client’s brand fields and a matching brief.
Changing clients clears the workspace and discards pending responses. Click
**Save to Library** to retain a reviewed draft in this browser, tagged with its
client ID, workflow, and plugin version. A generated draft is not client approval.

All existing AI tools also receive the plugin’s shared brand, editorial, and
quality guidance. The integration preserves the live studio's audience writer,
voice cards, draft ratings, private login, saved records, and image-studio handoff.
AI requests use the same-origin `/api/claude` backend. Configure
`ANTHROPIC_API_KEY` on the server or use the existing personal key control.
Requests incur provider usage charges. No paid calls are made by automated tests.

The backend selects the newest Sonnet returned by Anthropic's model list for the
effective API key and caches that choice for five minutes. The browser does not
pin a model ID. To pin an account-approved model, set `ANTHROPIC_MODEL` in the
existing server process environment and restart with the updated environment.
Model discovery errors are reported without attempting a generation request.

Set `STUDIO_PASSWORD` on the server for the existing studio login. Records retain
the browser copy and sync through `/api/studio` to `STUDIO_DATA_PATH` (default
`data/studio.json`). Back up this file before deployment. The shared studio
password is not separate per-user authentication or tenant isolation. Personal
keys entered in the browser retain the app's local storage behavior. Never put
a server provider secret in a React environment variable.

On the current Hostinger VPS, the app runs from
`/var/www/Marketing-powerhouse` under PM2 process `marketing-studio`, behind
Nginx on port 3003. Keep its existing PM2 environment, data directory and Nginx
configuration when updating. Build successfully before restarting this process.

### Capabilities and limits

The integration imports plugin instructions and reference documents. The current
model connection generates text; it does not browse URLs, verify prospects,
generate images, run the plugin’s Python campaign validator, schedule or publish
posts, send outreach, or connect to a CRM. Supply source excerpts for analysis.
Creative workflows produce briefs/prompts. Campaign workflows produce drafts;
AI-generated CSV is not a substitute for the plugin’s structural export validator.
Self-audit outputs are plans or self-assessments, not independent certification.
The plugin’s Python utilities remain in the marketplace repository and are not
executed by this web app.


## Creative Studio integration

The app includes SWA Creative Studio v1.0.0-rc.4 as an immutable source snapshot in
`vendor/swa-creative-studio/`. The integrated module adds client-scoped creative jobs,
imported or fleet-generated clean plates, deterministic exact text/logo layout, masked-edit
verification, restoration/shadow operations, print preflight/proof export, rights audit
evidence, PASS review, master approval, and campaign attachment. Paid generation providers
are not enabled; image generation uses the existing owned z-image fleet adapter.

Install the isolated Python runtime before running the production worker:

```sh
./scripts/setup-creative-python.sh /home/lanebot/larry_fleet/venvs/creative-studio
```

Configure the server using `config/creative-studio.env.example` as the template. Important
values are `CREATIVE_PYTHON`, `CREATIVE_STUDIO_ROOT`, `CREATIVE_STUDIO_ENABLED=1`,
`CREATIVE_GENERATION_ENABLED=1` for owned z-image lanes, and `STUDIO_AUTH_REQUIRED=1`.
The original 45-run acceptance benchmark remains NOT RUN. Four fixture-required scenarios
need original frozen fixture files matching the source hashes before they can be executed.

Validate the vendored source with:

```sh
cd vendor/swa-creative-studio/plugin-source
/path/to/creative-python -m unittest discover -s evaluation -p 'test_*.py'
```

## Updating the imported plugin

`src/plugin-bundle.json` contains versioned source text, per-document SHA-256
hashes, and the marketplace commit. The web app builds independently of the
marketplace checkout. To refresh from a reviewed local copy:

```sh
npm run sync:plugin -- /path/to/swa-plugin-marketplace/plugins/marketing-powerhouse
```

The default source is the sibling `../swa-plugin-marketplace` checkout. Inspect
the generated diff, run tests and the production build, and commit the bundle.
The importer includes all 13 skill documents (the router plus 12 specialist
workflows) and their Markdown, text, and JSON supporting documents. Selected
workflow instructions and relevant references are included in model requests;
reference file paths do not grant filesystem access. Original plugin packages
and installed ChatGPT plugins are unchanged. Importing these private materials
does not grant redistribution rights.
