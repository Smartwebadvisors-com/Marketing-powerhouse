/**
 * @jest-environment node
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const prospect = require('../server/prospectDiscovery');
const { originalypRowsFromHtml } = require('../scripts/fleet-ai-worker.cjs');
const { createQueueAccess } = require('../server/fleetAiQueue');
const { mountStudio } = require('../server/studio');
const { mountBizdev, emptyState, verifiedScopedPilotApprovalCandidate } = require('../server/bizdevStore');

const NOW = '2027-01-02T12:00:00.000Z';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function request(port, method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: { ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks), headers: res.headers }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cookiePair(res) {
  const raw = res.headers['set-cookie'];
  const line = Array.isArray(raw) ? raw[0] : raw;
  return line ? line.split(';')[0] : '';
}

function liveBase(overrides = {}) {
  return {
    enabled: true,
    operatorApproved: true,
    targetIndustries: ['handyman'],
    serviceArea: 'Allentown, PA',
    exclusions: '',
    maxRowsPerSource: 10,
    maxPagesPerSite: 5,
    maxRetrievalSeconds: 30,
    minRequestIntervalMs: 10000,
    retrieveWebsites: false,
    desiredResultCount: 3,
    autoGenerateSources: true,
    sourcePermissionConfirmed: true,
    sourcesOperatorApproved: true,
    schedule: { enabled: false, intervalMinutes: 1440, paused: true, lastRunAt: '' },
    liveActivation: { enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: true, approvedScopeKey: 'handyman|allentown, pa' },
    approvedSources: [],
    ...overrides,
  };
}

function exactPilotSources() {
  return [
    { id: 'chamber', label: 'Lehigh Valley Chamber handyman directory', type: 'weblink-atlas-directory', url: 'https://web.lehighvalleychamber.org/Handyman-Repair-Services', tenant: 'LehighValleyPACOC', format: 'directory-html', enabled: true, permissionConfirmed: true, operatorApproved: true, maxRows: 10, retrieveWebsites: false },
    { id: 'originalyp', label: 'OriginalYP handyman directory', type: 'originalyp-directory', url: 'https://www.originalyp.com/results/records?classification=HANDYMAN+SERVICES&location=Allentown%2C+PA', tenant: '', format: 'directory-html', enabled: true, permissionConfirmed: true, operatorApproved: true, maxRows: 10, retrieveWebsites: false },
    { id: 'servicejan', label: 'ServiceJan handyman directory', type: 'servicejan-directory', url: 'https://www.servicejan.com/services/handyman/pa/allentown', tenant: '', format: 'directory-html', enabled: true, permissionConfirmed: true, operatorApproved: true, maxRows: 10, retrieveWebsites: false },
  ];
}

describe('M63 ordinary nationwide workflow and exact-once persistence', () => {
  test('automatic source generation tri-state preserves unset, true and deliberately false values', () => {
    expect(prospect.sanitizeProspectDiscoveryConfig({ autoGenerateSources: null }).autoGenerateSources).toBeNull();
    expect(prospect.sanitizeProspectDiscoveryConfig({ autoGenerateSources: true }).autoGenerateSources).toBe(true);
    expect(prospect.sanitizeProspectDiscoveryConfig({ autoGenerateSources: false }).autoGenerateSources).toBe(false);
    expect(prospect.sanitizeProspectDiscoveryConfig({}).autoGenerateSources).toBeNull();
  });

  const oldEnv = { ...process.env };
  let tmp;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'm63-'));
    process.env.FLEET_AI_QUEUE_PATH = path.join(tmp, 'queue.json');
    process.env.BIZDEV_DATA_PATH = path.join(tmp, 'bizdev.json');
    process.env.BIZDEV_DEMO = '0';
    process.env.MP_PRIVATE_PILOT = '1';
    process.env.MP_LIVE_DISCOVERY_ENABLED = '1';
    process.env.MP_SCOPED_LIVE_DISCOVERY_ENABLED = '1';
    process.env.STUDIO_PASSWORD = 'studio-pass';
    process.env.STUDIO_AUTH_REQUIRED = '1';
  });
  afterEach(() => {
    Object.keys(process.env).forEach((key) => delete process.env[key]);
    Object.assign(process.env, oldEnv);
  });

  test('generates bounded approved sources for a city while preserving matching original approved source lines', () => {
    const config = prospect.sanitizeProspectDiscoveryConfig(liveBase({ approvedSources: exactPilotSources() }));
    const prepared = prospect.withGeneratedDiscoverySources(config);
    const urls = prepared.config.approvedSources.map((source) => source.url);
    expect(urls).toContain('https://web.lehighvalleychamber.org/Handyman-Repair-Services');
    expect(urls).toContain('https://www.servicejan.com/services/handyman/pa/allentown');
    expect(urls.filter((url) => url === 'https://www.originalyp.com/results/records?classification=HANDYMAN+SERVICES&location=Allentown%2C+PA')).toHaveLength(1);
    expect(prepared.config.approvedSources.find((source) => source.type === 'originalyp-directory')).toMatchObject({ id: 'originalyp', maxRows: 10, permissionConfirmed: true, operatorApproved: true });
    expect(prospect.validateProspectDiscoverySetup(prepared.config, { privatePilot: true })).toEqual([]);
  });

  test('generated scopes exclude unrelated pilot chamber and ServiceJan sources instead of polluting results', () => {
    const seattle = prospect.sanitizeProspectDiscoveryConfig(liveBase({
      targetIndustries: ['coffee shops'],
      serviceArea: 'Seattle, WA',
      desiredResultCount: 2,
      approvedSources: exactPilotSources(),
      liveActivation: { enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: true, approvedScopeKey: 'coffee shops|seattle, wa' },
    }));
    const preparedSeattle = prospect.withGeneratedDiscoverySources(seattle);
    expect(preparedSeattle.config.approvedSources.map((source) => source.type)).toEqual(['originalyp-directory']);
    expect(preparedSeattle.config.approvedSources[0].url).toContain('location=Seattle%2C+WA');
    expect(prospect.validateProspectDiscoverySetup(preparedSeattle.config, { privatePilot: true })).toEqual([]);

    const statewide = prospect.sanitizeProspectDiscoveryConfig(liveBase({
      serviceArea: 'Pennsylvania statewide',
      desiredResultCount: 2,
      approvedSources: exactPilotSources(),
      liveActivation: { enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: true, approvedScopeKey: 'handyman|pennsylvania statewide' },
    }));
    const preparedStatewide = prospect.withGeneratedDiscoverySources(statewide);
    expect(preparedStatewide.config.approvedSources.map((source) => source.type)).toEqual(['originalyp-directory']);
    expect(preparedStatewide.config.approvedSources[0].url).toContain('location=Pennsylvania');
  });

  test('generates rotating three-state nationwide batches with honest visible coverage and rejects a single nationwide query', () => {
    const config = prospect.sanitizeProspectDiscoveryConfig(liveBase({ targetIndustries: ['All Industries'], serviceArea: 'nationwide', desiredResultCount: 3, liveActivation: { enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: true, approvedScopeKey: 'all industries|nationwide' } }));
    const prepared = prospect.withGeneratedDiscoverySources(config);
    expect(prepared.config.approvedSources).toHaveLength(3);
    expect(prepared.config.approvedSources.map((source) => source.batchServiceArea)).toEqual(['Alabama', 'Alaska', 'Arizona']);
    expect(prepared.config.approvedSources.every((source) => source.maxRows === 1 && source.generated === true)).toBe(true);
    expect(prepared.generation.nationwideCoverage).toMatchObject({ batchNumber: 1, batchCount: 17, nextBatchIndex: 1, totalStatesIncludingDc: 51, rowsPerStateCap: 1, resumable: true });
    expect(prepared.generation.nationwideCoverage.coverageNote).toContain('not the whole country');
    expect(prospect.validateProspectDiscoverySetup(prepared.config, { privatePilot: true })).toEqual([]);
    const direct = prospect.sanitizeProspectDiscoveryConfig(liveBase({
      targetIndustries: ['All Industries'], serviceArea: 'nationwide', autoGenerateSources: false,
      approvedSources: [{ ...exactPilotSources()[1], url: 'https://www.originalyp.com/results/records?classification=BUSINESS&location=nationwide' }],
      liveActivation: { enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: true, approvedScopeKey: 'all industries|nationwide' },
    }));
    expect(prospect.validateProspectDiscoverySetup(direct, { privatePilot: true }).join(' ')).toContain('single nationwide OriginalYP query is not accepted');
  });

  test('parser keeps nested business names intact and branch-aware identity preserves distinct locations', () => {
    const html = `<button class="record"><a href="/seattle-wa/recovery-cafe/coffee-shops/x" class="record-website-link"><section><h2 itemprop="name"><a>RECOVERY <span>CAFÉ</span></a></h2><span itemprop="streetAddress">123 Example Ave</span><span itemprop="addressLocality">Seattle,</span><span itemprop="addressRegion">WA</span><span itemprop="postalCode">98121</span></section></a></button>`;
    const rows = originalypRowsFromHtml(html, { maxRows: 3, serviceArea: 'Seattle, WA', targetIndustries: ['coffee shops'] }, { url: 'https://www.originalyp.com/results/records?classification=COFFEE+SHOPS&location=Seattle%2C+WA' }, NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'RECOVERY CAFÉ', streetAddress: '123 Example Ave', postalCode: '98121', nameEvidenceStatus: 'structured-name' });
    expect(rows[0].missingInfo.join(' ')).toContain('verify exact spelling before use');

    const merged = prospect.dedupeEvaluatedPreviewRows([
      { key: 'a', name: '1ST FAMILY DENTAL', serviceArea: 'Chicago, IL 60640', researchPriorityScore: 70, evidence: [{ fact: 'north branch fixture', sourceUrl: 'fixture://a', observedAt: NOW }], sourceAdapter: 'one', sourceAdapterLabel: 'One' },
      { key: 'b', name: '1ST FAMILY DENTAL LITTLE VLG', serviceArea: 'Chicago, IL 60625', researchPriorityScore: 69, evidence: [{ fact: 'little village branch fixture', sourceUrl: 'fixture://b', observedAt: NOW }], sourceAdapter: 'one', sourceAdapterLabel: 'One' },
      { key: 'c', name: 'SAME NAME DENTAL', serviceArea: 'Chicago, IL 60640', researchPriorityScore: 68, evidence: [{ fact: 'same city zip fixture', sourceUrl: 'fixture://c', observedAt: NOW }], sourceAdapter: 'one', sourceAdapterLabel: 'One' },
      { key: 'd', name: 'SAME NAME DENTAL', serviceArea: 'Chicago, IL 60625', researchPriorityScore: 67, evidence: [{ fact: 'different zip fixture', sourceUrl: 'fixture://d', observedAt: NOW }], sourceAdapter: 'one', sourceAdapterLabel: 'One' },
    ]);
    expect(merged.map((row) => row.name)).toContain('1ST FAMILY DENTAL');
    expect(merged.map((row) => row.name)).toContain('1ST FAMILY DENTAL LITTLE VLG');
    expect(merged.filter((row) => row.name === 'SAME NAME DENTAL')).toHaveLength(2);

    const hierarchical = prospect.dedupeEvaluatedPreviewRows([
      { key: 'e', name: 'HIERARCHY DENTAL', serviceArea: 'Chicago, IL', researchPriorityScore: 70, evidence: [{ fact: 'city fixture', sourceUrl: 'fixture://e', observedAt: NOW }], sourceAdapter: 'one', sourceAdapterLabel: 'One' },
      { key: 'f', name: 'HIERARCHY DENTAL', serviceArea: 'Chicago, IL 60640', researchPriorityScore: 69, evidence: [{ fact: 'zip fixture', sourceUrl: 'fixture://f', observedAt: NOW }], sourceAdapter: 'two', sourceAdapterLabel: 'Two' },
    ]);
    expect(hierarchical.filter((row) => row.name === 'HIERARCHY DENTAL')).toHaveLength(1);
  });

  test('exact-model enrichment jobs are row-specific, reuse cached success offline and fail stale unavailable jobs', () => {
    process.env.MP_FLEET_REQUIRED_MODEL = 'qwen2.5:14b-instruct';
    const access = createQueueAccess();
    access.mutate((store) => {
      store.workers.push({ workerId: 'fixture-qwen14b', capabilities: ['structured-output'], models: ['qwen2.5:14b-instruct'], maxConcurrent: 1, registeredAt: NOW, lastSeenAt: NOW, routePolicy: 'ollama-generate-self-hosted', modelInterface: 'ollama-generate', timeoutMs: 180000, retryLimit: 2, pairingScope: 'model-only', deviceId: 'fixture-device', privateNetwork: true, publicInferencePortExposed: false });
    });
    const row = (key, name) => ({
      key,
      name,
      industry: 'handyman',
      serviceArea: 'Allentown, PA',
      researchPriorityScore: 70,
      nextActionKey: 'collect-evidence',
      fact: `OriginalYP lists ${name} under handyman services in Allentown.`,
      sourceUrl: `fixture://${key}`,
      observedAt: NOW,
      extractionStatus: 'observed',
    });
    const first = prospect.resolveProspectShortlist([row('row-a', 'Alpha Handyman')], NOW);
    const second = prospect.resolveProspectShortlist([row('row-b', 'Beta Handyman')], NOW);
    expect(first.enrichmentJob.id).toBeTruthy();
    expect(second.enrichmentJob.id).toBeTruthy();
    expect(second.enrichmentJob.id).not.toBe(first.enrichmentJob.id);

    const lease = access.lease({ workerId: 'fixture-qwen14b', capabilities: ['structured-output'], models: ['qwen2.5:14b-instruct'], jobId: first.enrichmentJob.id }, NOW, 120000).result;
    expect(lease.id).toBe(first.enrichmentJob.id);
    access.complete({
      jobId: first.enrichmentJob.id,
      workerId: 'fixture-qwen14b',
      leaseToken: lease.leaseToken,
      model: 'qwen2.5:14b-instruct',
      result: { content: [{ type: 'text', text: JSON.stringify({ selectedRowId: 'row-a', actionId: 'collect-evidence', supportingEvidenceIds: ['row-a:e1'] }) }], requestedModel: 'qwen2.5:14b-instruct', fallbackUsed: false },
    }, NOW);

    access.mutate((store) => {
      store.workers.forEach((worker) => { worker.lastSeenAt = '2027-01-02T11:30:00.000Z'; });
    });
    const cached = prospect.resolveProspectShortlist([row('row-a', 'Alpha Handyman')], NOW);
    expect(cached.enrichmentJob.id).toBe(first.enrichmentJob.id);
    expect(cached.enrichmentJob.status).toBe('succeeded');
    expect(cached.shortlist.aiInference.externalInference).toBe(false);

    const later = '2027-01-02T12:12:00.000Z';
    const failedIds = prospect.failStaleUnavailableEnrichmentJobs(access, 'qwen2.5:14b-instruct', later);
    expect(failedIds).toContain(second.enrichmentJob.id);
    const offline = prospect.resolveProspectShortlist([row('row-c', 'Gamma Handyman')], NOW);
    expect(offline.enrichmentJob).toBeNull();
    expect(offline.shortlist.aiInference.status).toBe('worker-offline');
    expect(access.read().jobs.filter((job) => ['queued', 'leased'].includes(job.status))).toHaveLength(0);
    delete process.env.MP_FLEET_REQUIRED_MODEL;
  });

  test('pending previews persist once, resume by saved run snapshot and update the same run exactly once', async () => {
    const state = emptyState();
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: state } }, null, 2));
    const app = express();
    mountStudio(app);
    mountBizdev(app);
    const server = await listen(app);
    const port = server.address().port;
    try {
      const login = await request(port, 'POST', '/api/login', { password: 'studio-pass' });
      const auth = { Cookie: cookiePair(login) };
      const config = liveBase({ approvedSources: exactPilotSources(), autoGenerateSources: false });
      const first = await request(port, 'POST', '/api/bizdev/prospect-discovery/preview', { config, persistPreview: true }, auth);
      expect(first.status).toBe(200);
      const firstBody = JSON.parse(first.body.toString());
      expect(firstBody.offline).toBe(true);
      expect(firstBody.persistedPreviewRunId).toMatch(/^pdp_/);
      let saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns).toHaveLength(1);
      expect(saved.prospectDiscoveryPreviewRuns[0]).toMatchObject({ id: firstBody.persistedPreviewRunId, retrievalState: 'pending', rows: [] });
      expect(saved.prospectDiscoveryPreviewRuns[0].configSnapshot.serviceArea).toBe('Allentown, PA');

      const access = createQueueAccess();
      const sourceJobs = access.read().jobs.filter((job) => job.type === 'prospect-source-retrieval');
      expect(sourceJobs.length).toBeGreaterThan(0);
      for (const job of sourceJobs) {
        const leased = access.lease({ workerId: 'fixture-retrieval', capabilities: ['prospect-evidence-retrieval'], models: [], jobId: job.id }, NOW, 120000).result;
        access.complete({ jobId: job.id, workerId: 'fixture-retrieval', leaseToken: leased.leaseToken, result: { retrieval: { transport: 'fleet-worker', retrievalStatus: 'retrieved', candidates: [{ key: `fixture-${job.id.slice(-4)}`, name: `Fixture ${job.id.slice(-4)} Handyman`, industry: 'handyman', serviceArea: 'Allentown, PA', fact: 'Directory fixture evidence for handyman services.', observedAt: NOW, sourceUrl: 'fixture://retrieval' }], errors: [] } } }, NOW);
      }

      const storeBeforeCollect = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8'));
      storeBeforeCollect.workspaces.operator.prospectDiscoveryPreviewRuns[0].persistenceKey = "legacy-persistence-key-before-source-isolation-repair";
      fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify(storeBeforeCollect, null, 2));

      const collected = await request(port, 'POST', '/api/bizdev/prospect-discovery/collect', { runId: firstBody.persistedPreviewRunId, persistPreview: true }, auth);
      expect(collected.status).toBe(200);
      const collectedBody = JSON.parse(collected.body.toString());
      expect(collectedBody.offline).toBe(false);
      expect(collectedBody.persistedPreviewRunId).toBe(firstBody.persistedPreviewRunId);
      saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns).toHaveLength(1);
      expect(saved.prospectDiscoveryPreviewRuns[0]).toMatchObject({ id: firstBody.persistedPreviewRunId, retrievalState: 'complete' });
      expect(saved.prospectDiscoveryPreviewRuns[0].rows.length).toBeGreaterThan(0);

      const enrichmentJobId = collectedBody.enrichmentJob?.id;
      expect(enrichmentJobId).toBeTruthy();
      const enrichmentLease = access.lease({ workerId: 'fixture-enrichment', capabilities: ['structured-output'], models: ['fixture-local'], jobId: enrichmentJobId }, NOW, 120000).result;
      const selectedRow = collectedBody.shortlist.rows[0];
      access.complete({
        jobId: enrichmentJobId,
        workerId: 'fixture-enrichment',
        leaseToken: enrichmentLease.leaseToken,
        model: 'fixture-local',
        result: { content: [{ type: 'text', text: JSON.stringify({ selectedRowId: selectedRow.key, actionId: selectedRow.nextActionKey, supportingEvidenceIds: [`${selectedRow.key}:e1`] }) }], requestedModel: 'fixture-local', fallbackUsed: false },
      }, NOW);

      const workspaceResponse = await request(port, 'GET', '/api/bizdev', null, auth);
      expect(workspaceResponse.status).toBe(200);
      const workspaceBody = JSON.parse(workspaceResponse.body.toString());
      expect(workspaceBody.prospectDiscoveryPreviewRuns[0].aiInference).toMatchObject({ status: 'validated', model: 'fixture-local', jobId: enrichmentJobId });

      const staleStore = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8'));
      staleStore.workspaces.operator.prospectDiscoveryPreviewRuns[0].aiInference = { status: 'queued', model: '', requestedModel: '', jobId: 'stale-wrong-job', latencyMs: null, fallbackUsed: false, externalInference: false, paidApi: false };
      fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify(staleStore, null, 2));

      const reconciled = await request(port, 'POST', '/api/bizdev/prospect-discovery/collect', { runId: firstBody.persistedPreviewRunId, persistPreview: true }, auth);
      const reconciledBody = JSON.parse(reconciled.body.toString());
      expect(reconciledBody.persistedPreviewRunId).toBe(firstBody.persistedPreviewRunId);
      expect(reconciledBody.duplicatePersistedRun).toBe(true);
      expect(reconciledBody.reconciledPersistedRun).toBe(true);
      expect(reconciledBody.aiInference.status).toBe('validated');
      saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns).toHaveLength(1);
      expect(saved.prospectDiscoveryPreviewRuns[0].aiInference).toMatchObject({ status: 'validated', model: 'fixture-local', jobId: enrichmentJobId });

      const again = await request(port, 'POST', '/api/bizdev/prospect-discovery/collect', { runId: firstBody.persistedPreviewRunId, persistPreview: true }, auth);
      const againBody = JSON.parse(again.body.toString());
      expect(againBody.persistedPreviewRunId).toBe(firstBody.persistedPreviewRunId);
      expect(againBody.duplicatePersistedRun).toBe(true);
      expect(againBody.reconciledPersistedRun).toBe(false);
      saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns).toHaveLength(1);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('saved preview history is not automatically evicted after ten runs', async () => {
    const state = emptyState();
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: state } }, null, 2));
    const app = express();
    mountStudio(app);
    mountBizdev(app);
    const server = await listen(app);
    const port = server.address().port;
    try {
      const login = await request(port, 'POST', '/api/login', { password: 'studio-pass' });
      const auth = { Cookie: cookiePair(login) };
      const ids = [];
      for (let index = 0; index < 11; index += 1) {
        const name = `Fixture ${index} Handyman`;
        const config = liveBase({
          autoGenerateSources: false,
          liveActivation: { enabled: false, attestation: '', territoryApproved: false },
          approvedSources: [{
            id: `fixture-${index}`, label: `Fixture ${index}`, type: 'manual-csv', url: '', tenant: '', format: 'csv', enabled: true, permissionConfirmed: true, operatorApproved: true, maxRows: 10, retrieveWebsites: false,
            inlineContent: `name,industry,servicearea,website,email,fact,observedat\n${name},handyman,Allentown PA,https://fixture${index}.example,,OriginalYP lists ${name} under handyman services in Allentown.,2027-01-02`,
          }],
        });
        const response = await request(port, 'POST', '/api/bizdev/prospect-discovery/preview', { config, persistPreview: true }, auth);
        expect(response.status).toBe(200);
        const body = JSON.parse(response.body.toString());
        expect(body.persistedPreviewRunId).toMatch(/^pdp_/);
        ids.push(body.persistedPreviewRunId);
      }
      const saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns.map((run) => run.id).sort()).toEqual(ids.sort());
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('collect-only does not persist a run when any approved source lacks an existing retrieval job', async () => {
    const state = emptyState();
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: state } }, null, 2));
    const app = express();
    mountStudio(app);
    mountBizdev(app);
    const server = await listen(app);
    const port = server.address().port;
    try {
      const login = await request(port, 'POST', '/api/login', { password: 'studio-pass' });
      const auth = { Cookie: cookiePair(login) };
      const config = liveBase({ approvedSources: exactPilotSources(), autoGenerateSources: false });
      const collect = await request(port, 'POST', '/api/bizdev/prospect-discovery/collect', { config, persistPreview: true }, auth);
      expect(collect.status).toBe(200);
      const body = JSON.parse(collect.body.toString());
      expect(body.coverageReports.some((report) => report.retrievalStatus === 'no-collectable-job')).toBe(true);
      expect(body.persistenceSkipped).toBe('no-collectable-source-job');
      expect(body.persistedPreviewRunId).toBeUndefined();
      const saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns || []).toHaveLength(0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('supported migration restores only the exact verified prior Allentown approval and honors operator revocation', () => {
    const exact = prospect.sanitizeProspectDiscoveryConfig(liveBase({ retrieveWebsites: true, approvedSources: exactPilotSources(), liveActivation: { enabled: false, attestation: '', territoryApproved: false } }));
    expect(verifiedScopedPilotApprovalCandidate(exact)).toBe(true);
    const state = emptyState();
    state.prospectDiscoveryConfig = exact;
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: state } }, null, 2));
    const app = express();
    mountStudio(app);
    mountBizdev(app);
    const migrated = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator.prospectDiscoveryConfig;
    expect(migrated.liveActivation).toMatchObject({ enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: true, approvedScopeKey: 'handyman|allentown, pa' });
    expect(migrated.liveActivation.restorationEvidence).toContain('not a deliberate operator revocation');

    const revoked = { ...exact, liveActivation: { enabled: false, attestation: '', territoryApproved: false, operatorRevokedAt: NOW } };
    state.prospectDiscoveryConfig = revoked;
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: state } }, null, 2));
    const appTwo = express();
    mountStudio(appTwo);
    mountBizdev(appTwo);
    const unchanged = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator.prospectDiscoveryConfig;
    expect(unchanged.liveActivation.enabled).toBe(false);
    expect(unchanged.liveActivation.operatorRevokedAt).toBe(NOW);
  });
});
