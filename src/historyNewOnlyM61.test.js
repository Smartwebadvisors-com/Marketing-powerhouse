/**
 * @jest-environment node
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const prospect = require('../server/prospectDiscovery');
const { createQueueAccess } = require('../server/fleetAiQueue');
const { mountStudio } = require('../server/studio');
const { mountBizdev, emptyState } = require('../server/bizdevStore');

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

function sourceBase(overrides = {}) {
  return {
    label: 'Approved source',
    format: 'csv',
    enabled: true,
    permissionConfirmed: true,
    operatorApproved: true,
    maxRows: 10,
    retrieveWebsites: false,
    tenant: '',
    ...overrides,
  };
}

function csvRows(rows) {
  return [
    'name,industry,servicearea,website,email,phone,fact,observedat',
    ...rows.map((row) => [row.name, 'handyman', 'Allentown, PA', row.website || '', '', '', row.fact || `${row.name} is listed for handyman services in Allentown.`, '2027-01-01'].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')),
  ].join('\n');
}

function scopedInlineConfig(rowsBySource, extras = {}) {
  const chamberRows = rowsBySource.chamber || [];
  const ypRows = rowsBySource.originalyp || [];
  const sjRows = rowsBySource.servicejan || [];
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
    displayFilters: { showNewOnly: false, excludeReviewed: false, ...(extras.displayFilters || {}) },
    schedule: { enabled: false, intervalMinutes: 1440, paused: false, lastRunAt: '' },
    liveActivation: { enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: true },
    approvedSources: [
      sourceBase({ id: 'chamber', label: 'Lehigh Valley Chamber handyman directory', type: 'weblink-atlas-directory', tenant: 'LehighValleyPACOC', url: 'https://web.lehighvalleychamber.org/Handyman-Repair-Services', inlineContent: csvRows(chamberRows) }),
      sourceBase({ id: 'originalyp', label: 'OriginalYP handyman directory', type: 'originalyp-directory', url: 'https://www.originalyp.com/results/records?classification=HANDYMAN+SERVICES&location=Allentown%2C+PA', inlineContent: csvRows(ypRows) }),
      sourceBase({ id: 'servicejan', label: 'ServiceJan handyman directory', type: 'servicejan-directory', url: 'https://www.servicejan.com/services/handyman/pa/allentown', inlineContent: csvRows(sjRows) }),
    ],
    ...extras,
  };
}

function workspaceFixture() {
  return {
    organizations: [],
    contacts: [],
    evidence: [],
    activities: [],
    suppressions: [],
    importBatches: [],
    prospectDiscoveryPreviewRuns: [],
    setup: { territory: 'Allentown, PA', industries: ['handyman'], excludedCompanies: '' },
    paused: false,
  };
}

function historyRow(name, displayed, extra = {}) {
  const row = {
    key: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name,
    industry: 'handyman',
    serviceArea: 'Allentown, PA',
    researchPriorityScore: extra.score || 70,
    evidence: [{ fact: `${name} fixture evidence`, sourceUrl: 'fixture://history', observedAt: '2027-01-01T12:00:00.000Z' }],
    displayed,
    ...extra,
  };
  row.identity = prospect.businessIdentity(row);
  if (extra.aliases) row.identity.aliases = [...new Set([...(row.identity.aliases || []), ...extra.aliases])];
  return row;
}

describe('M61 history management and new-only discovery', () => {
  const oldEnv = { ...process.env };
  let tmp;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'm61-'));
    process.env.FLEET_AI_QUEUE_PATH = path.join(tmp, 'queue.json');
    process.env.BIZDEV_DATA_PATH = path.join(tmp, 'bizdev.json');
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

  test('filters the full eligible set before the three-card cap and distinguishes new seen reviewed and below-cutoff history', async () => {
    const workspace = workspaceFixture();
    workspace.prospectDiscoveryPreviewRuns = [{
      id: 'pdp_prior',
      at: '2027-01-01T12:00:00.000Z',
      rows: [historyRow('Repeat One Handyman', true, { score: 90, aliases: ['repeat-one-handyman-services'] }), historyRow('Repeat Two Handyman', true, { score: 88 }), historyRow('Repeat Three Handyman', true, { score: 86 })],
      allRows: [historyRow('Repeat One Handyman', true, { score: 90, aliases: ['repeat-one-handyman-services'] }), historyRow('Repeat Two Handyman', true, { score: 88 }), historyRow('Repeat Three Handyman', true, { score: 86 }), historyRow('Below Cutoff Handyman', false, { score: 65 })],
    }];
    workspace.organizations.push({ id: 'org_reviewed', name: 'Reviewed Handyman', branch: 'Main', evidenceReviewedAt: NOW });
    const rows = [
      { name: 'Repeat One Handyman Services' },
      { name: 'Repeat Two Handyman' },
      { name: 'Repeat Three Handyman' },
      { name: 'Reviewed Handyman' },
      { name: 'Below Cutoff Handyman' },
      { name: 'Lower New Handyman', fact: 'A directory lists plumbing, electrical, hvac, and handyman in a broad service mix for Lower New Handyman.' },
    ];
    const config = scopedInlineConfig({ chamber: rows });
    const all = await prospect.previewProspectDiscovery(workspace, { config }, NOW);
    expect(all.ok).toBe(true);
    expect(all.filterSummary.evaluatedRows).toBe(6);
    expect(all.filterSummary.eligibleRows).toBe(6);
    expect(all.rows.map((row) => row.name)).not.toContain('Lower New Handyman');
    expect(all.allRows.map((row) => row.name)).toContain('Lower New Handyman');
    const repeatOne = all.allRows.find((row) => row.name === 'Repeat One Handyman Services');
    expect(repeatOne.historyStatus).toBe('seen');
    expect(repeatOne.previousPreview.runId).toBe('pdp_prior');
    expect(all.allRows.find((row) => row.name === 'Below Cutoff Handyman')).toMatchObject({ historyStatus: 'seen', previousBelowCutoff: true });
    expect(all.allRows.find((row) => row.name === 'Reviewed Handyman')).toMatchObject({ historyStatus: 'human-reviewed', humanReviewed: true });
    expect(all.comparison.sameRetrieval).toBe(true);
    expect(all.coverageReports).toHaveLength(3);
    expect(all.coverageReports[0]).toMatchObject({ evidenceClass: 'test/fixture/manual', accessMode: 'no network fetch' });
    expect(all.coverageReports[0].coverageNote).toContain('not exhaustive');

    const newOnly = await prospect.previewProspectDiscovery(workspace, { config: scopedInlineConfig({ chamber: rows }, { displayFilters: { showNewOnly: true } }) }, NOW);
    expect(newOnly.rows.map((row) => row.name)).toEqual(['Lower New Handyman']);
    expect(newOnly.filterSummary).toMatchObject({ eligibleRows: 6, newRows: 1, repeatedRows: 4, reviewedRows: 1, hiddenByFilters: 5, displayedRows: 1 });
    expect(newOnly.comparison.allVisibleRows).toBe(3);
    expect(newOnly.comparison.filteredVisibleRows).toBe(1);
    expect(newOnly.historyRows.find((row) => row.name === 'Repeat One Handyman Services')).toMatchObject({ displayed: null, filteredOut: 'new-only' });
    expect(newOnly.historyRows.find((row) => row.name === 'Reviewed Handyman')).toMatchObject({ displayed: null, filteredOut: 'new-only' });
    expect(newOnly.historyRows.find((row) => row.name === 'Lower New Handyman')).toMatchObject({ displayed: true });

    const noReviewed = await prospect.previewProspectDiscovery(workspace, { config: scopedInlineConfig({ chamber: rows }, { displayFilters: { excludeReviewed: true } }) }, NOW);
    expect(noReviewed.historyRows.find((row) => row.name === 'Reviewed Handyman')).toMatchObject({ displayed: null, filteredOut: 'exclude-reviewed' });

    const empty = await prospect.previewProspectDiscovery(workspace, { config: scopedInlineConfig({ chamber: rows.slice(0, 5) }, { displayFilters: { showNewOnly: true } }) }, NOW);
    expect(empty.rows).toEqual([]);
    expect(empty.empty).toBe(true);
    expect(empty.emptyReason).toMatch(/hide every eligible result/i);
  });

  test('collects completed retrieval jobs without duplicate retrieval and reports pending progress', async () => {
    const baseConfig = scopedInlineConfig({});
    baseConfig.approvedSources.forEach((source) => { delete source.inlineContent; });
    const workspace = workspaceFixture();
    const first = await prospect.previewProspectDiscovery(workspace, { config: baseConfig }, NOW);
    expect(first.offline).toBe(true);
    expect(first.progress.totalJobs).toBe(3);
    expect(first.progress.queued).toBe(3);
    const beforeIds = createQueueAccess().read().jobs.map((job) => job.id).sort();
    const duplicate = await prospect.previewProspectDiscovery(workspace, { config: baseConfig }, NOW);
    expect(createQueueAccess().read().jobs.map((job) => job.id).sort()).toEqual(beforeIds);
    expect(duplicate.queuedJobs.every((job) => job.duplicate)).toBe(true);
    await Promise.all([
      prospect.previewProspectDiscovery(workspace, { config: baseConfig }, NOW),
      prospect.previewProspectDiscovery(workspace, { config: baseConfig }, NOW),
    ]);
    expect(createQueueAccess().read().jobs.filter((job) => job.type === 'prospect-source-retrieval')).toHaveLength(3);

    const access = createQueueAccess();
    const worker = { workerId: 'fixture-retrieval', capabilities: ['prospect-evidence-retrieval'], models: [], maxConcurrent: 3 };
    for (const jobId of beforeIds) {
      const leased = access.lease({ ...worker, jobId }, NOW, 120000).result;
      expect(leased.id).toBe(jobId);
      access.complete({ jobId, workerId: worker.workerId, leaseToken: leased.leaseToken, result: { retrieval: { transport: 'fleet-worker', retrievalStatus: 'retrieved', candidates: [{ key: `fixture-${jobId.slice(-4)}`, name: `Fixture ${jobId.slice(-4)} Handyman`, industry: 'handyman', serviceArea: 'Allentown, PA', fact: 'Directory fixture evidence for handyman services.', observedAt: '2027-01-01T12:00:00.000Z', sourceUrl: 'fixture://retrieval' }], errors: [] } } }, NOW);
    }
    const collected = await prospect.previewProspectDiscovery(workspace, { config: baseConfig, collectOnly: true }, NOW);
    expect(collected.collectOnly).toBe(true);
    expect(collected.offline).toBe(false);
    expect(collected.progress).toMatchObject({ totalJobs: 3, queued: 0, leased: 0, succeeded: 3 });
    expect(collected.rows.length).toBeGreaterThan(0);
    expect(createQueueAccess().read().jobs.filter((job) => job.type === 'prospect-source-retrieval').map((job) => job.id).sort()).toEqual(beforeIds);
    expect(createQueueAccess().read().jobs.filter((job) => job.type === 'prospect-source-retrieval')).toHaveLength(3);
    expect(collected.filterSummary.displayedRows).toBeLessThanOrEqual(3);
  });

  test('preview persistence deduplicates the same completed retrieval and survives server restart', async () => {
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: emptyState() } }, null, 2));
    const config = scopedInlineConfig({ chamber: [{ name: 'Fixture Persistence Handyman' }] });
    const startServer = async () => {
      const app = express();
      mountStudio(app);
      mountBizdev(app);
      const server = await listen(app);
      return server;
    };
    let server = await startServer();
    try {
      const login = await request(server.address().port, 'POST', '/api/login', { password: 'studio-pass' });
      const auth = { Cookie: cookiePair(login) };
      const first = await request(server.address().port, 'POST', '/api/bizdev/prospect-discovery/preview', { config, persistPreview: true }, auth);
      expect(first.status).toBe(200);
      const firstBody = JSON.parse(first.body.toString());
      expect(firstBody.persistedPreviewRunId).toMatch(/^pdp_/);
      const second = await request(server.address().port, 'POST', '/api/bizdev/prospect-discovery/preview', { config, persistPreview: true }, auth);
      const secondBody = JSON.parse(second.body.toString());
      expect(secondBody.duplicatePersistedRun).toBe(true);
      expect(secondBody.persistedPreviewRunId).toBe(firstBody.persistedPreviewRunId);
      let saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns).toHaveLength(1);
      expect(saved.prospectDiscoveryPreviewRuns[0].allRows.length).toBeGreaterThan(0);
      expect(saved.outreachMessages).toHaveLength(0);
      expect(saved.deliveryLog).toHaveLength(0);
      await new Promise((resolve) => server.close(resolve));
      server = await startServer();
      const loginAgain = await request(server.address().port, 'POST', '/api/login', { password: 'studio-pass' });
      const restartRead = await request(server.address().port, 'GET', '/api/bizdev', null, { Cookie: cookiePair(loginAgain) });
      expect(restartRead.status).toBe(200);
      saved = JSON.parse(restartRead.body.toString());
      expect(saved.prospectDiscoveryPreviewRuns).toHaveLength(1);
      expect(saved.prospectDiscoveryPreviewRuns[0].id).toBe(firstBody.persistedPreviewRunId);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('server history actions are authenticated recoverable persistent and preserve linked safety records', async () => {
    const state = emptyState();
    state.organizations.push({ id: 'org_keep', name: 'Fixture Business', domain: 'fixture.example', branch: 'Main', status: 'interested' });
    state.contacts.push({ id: 'ct_keep', organizationId: 'org_keep', email: 'owner@fixture.example', consent: { marketing: true } });
    state.suppressions.push({ id: 'sup_keep', email: 'optout@example.com', reason: 'opt-out' });
    state.activities.push({ id: 'act_keep', organizationId: 'org_keep', type: 'evidence-reviewed', note: 'preexisting audit', at: NOW });
    state.prospectDiscoveryPreviewRuns.push(
      { id: 'pdp_one', at: NOW, liveMode: 'simulated-or-manual-pilot', rows: [], allRows: [], imported: 0, outreach: 0 },
      { id: 'pdp_two', at: NOW, liveMode: 'simulated-or-manual-pilot', rows: [], allRows: [], imported: 0, outreach: 0 },
    );
    state.assessments.push({ id: 'assess_one', organizationId: 'org_keep', type: 'complimentary', status: 'draft', createdAt: NOW, content: { title: 'Fixture review', preparedFor: 'Fixture Business', clientDocument: { title: 'Fixture review', blocks: [{ id: 'b1', kind: 'paragraph', text: 'keep me' }] } } });
    fs.writeFileSync(process.env.BIZDEV_DATA_PATH, JSON.stringify({ version: 1, workspaces: { operator: state } }, null, 2));

    const app = express();
    mountStudio(app);
    mountBizdev(app);
    const server = await listen(app);
    const port = server.address().port;
    try {
      const unauth = await request(port, 'POST', '/api/bizdev/history/preview-runs/pdp_one', { action: 'archive' });
      expect(unauth.status).toBe(401);
      const login = await request(port, 'POST', '/api/login', { password: 'studio-pass' });
      const auth = { Cookie: cookiePair(login) };

      const archive = await request(port, 'POST', '/api/bizdev/history/preview-runs/pdp_one', { action: 'archive' }, auth);
      expect(archive.status).toBe(200);
      let saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns.find((run) => run.id === 'pdp_one').archivedAt).toBeTruthy();
      expect(saved.organizations).toHaveLength(1);
      expect(saved.contacts[0].consent.marketing).toBe(true);
      expect(saved.suppressions).toHaveLength(1);
      expect(saved.activities.some((item) => item.id === 'act_keep')).toBe(true);

      const trashAssessment = await request(port, 'POST', '/api/bizdev/history/assessments/assess_one', { action: 'trash' }, auth);
      expect(trashAssessment.status).toBe(200);
      const blockedExport = await request(port, 'GET', '/api/bizdev/assessments/assess_one/export.pdf', null, auth);
      expect(blockedExport.status).toBe(410);
      const restoreAssessment = await request(port, 'POST', '/api/bizdev/history/assessments/assess_one', { action: 'restore' }, auth);
      expect(restoreAssessment.status).toBe(200);
      saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.assessments[0].trashedAt).toBeUndefined();
      expect(saved.assessments[0].content.clientDocument.blocks).toHaveLength(1);

      const mismatch = await request(port, 'POST', '/api/bizdev/history/preview-runs/clear', { confirmation: 'CLEAR SEARCH HISTORY', expectedActiveCount: 99 }, auth);
      expect(mismatch.status).toBe(409);
      const badPhrase = await request(port, 'POST', '/api/bizdev/history/preview-runs/clear', { confirmation: 'delete everything', expectedActiveCount: 1 }, auth);
      expect(badPhrase.status).toBe(409);
      expect(JSON.parse(badPhrase.body.toString()).consequences.join(' ')).toMatch(/recoverable trash/);
      const clear = await request(port, 'POST', '/api/bizdev/history/preview-runs/clear', { confirmation: 'CLEAR SEARCH HISTORY', expectedActiveCount: 1 }, auth);
      expect(clear.status).toBe(200);
      saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns.find((run) => run.id === 'pdp_two').trashedAt).toBeTruthy();
      expect(saved.prospectDiscoveryPreviewRuns.find((run) => run.id === 'pdp_one').archivedAt).toBeTruthy();
      expect(saved.prospectDiscoveryPreviewRuns.find((run) => run.id === 'pdp_one').trashedAt).toBeUndefined();
      expect(saved.outreachMessages).toHaveLength(0);
      expect(saved.deliveryLog).toHaveLength(0);
      const undo = await request(port, 'POST', '/api/bizdev/history/preview-runs/pdp_two', { action: 'restore' }, auth);
      expect(undo.status).toBe(200);
      saved = JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces.operator;
      expect(saved.prospectDiscoveryPreviewRuns.find((run) => run.id === 'pdp_two').trashedAt).toBeUndefined();
      expect(Object.keys(JSON.parse(fs.readFileSync(process.env.BIZDEV_DATA_PATH, 'utf8')).workspaces)).toEqual(['operator']);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
