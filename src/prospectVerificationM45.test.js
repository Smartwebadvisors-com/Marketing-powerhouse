/**
 * @jest-environment node
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const prospect = require('../server/prospectDiscovery');
const { createQueueAccess } = require('../server/fleetAiQueue');

const NOW = '2026-02-04T15:00:00.000Z';

function useQueue() {
  process.env.FLEET_AI_QUEUE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'm45-queue-')), 'queue.json');
}
function config() {
  return {
    enabled: true,
    operatorApproved: true,
    targetIndustries: ['Home Services'],
    serviceArea: 'Demo County',
    retrieveWebsites: true,
    approvedSources: [{ id: 'fixture', label: 'Fixture', type: 'manual-csv', format: 'csv', inlineContent: 'name,industry,servicearea,fact\nRiverbend Verify Plumbing,Home Services,Demo County,A request step is buried.', enabled: true, permissionConfirmed: true, operatorApproved: true, retrieveWebsites: false }],
  };
}

describe('Milestone 4.5 prospecting Fleet verification preflight', () => {
  beforeEach(() => {
    useQueue();
    process.env.MP_PRIVATE_PILOT = '1';
    delete process.env.MP_ALLOW_LIVE_PROSPECT_RETRIEVAL;
  });

  test('reports ready diagnostics for a recent retrieval and structured-output worker without exposing endpoints or secrets', () => {
    const access = createQueueAccess();
    access.mutate((store) => {
      store.workers.push({ workerId: 'verify-worker', capabilities: ['prospect-evidence-retrieval', 'structured-output'], models: ['qwen2.5:7b-instruct'], maxConcurrent: 1, lastSeenAt: NOW, routePolicy: 'verified-self-hosted', privateNetwork: true, modelInterface: 'ollama-generate', timeoutMs: 180000, retryLimit: 2 });
      store.jobs.push({ id: 'job1', idempotencyKey: 'job1', type: 'prospect-source-retrieval', capability: 'prospect-evidence-retrieval', payload: { token: 'must-not-leak' }, status: 'queued', priority: 30, attempts: 0, maxAttempts: 2, createdAt: NOW, updatedAt: NOW, fictional: true, paidApi: false, externalProvider: false });
    });
    const preflight = prospect.prospectDiscoveryPreflight({ prospectDiscoveryConfig: config() }, NOW);
    expect(preflight.status).toBe('ready');
    expect(preflight.diagnostics).toMatchObject({ retrievalWorkerCount: 1, structuredWorkerCount: 1, modelNames: ['qwen2.5:7b-instruct'], activeProspectJobs: 1, externalInference: false, paidApi: false });
    const text = JSON.stringify(preflight);
    expect(text).not.toMatch(/must-not-leak|https?:\/\//);
    expect(preflight.checks.find((item) => item.id === 'model-identity').status).toBe('pass');
    expect(preflight.checks.find((item) => item.id === 'worker-health').status).toBe('pass');
    expect(preflight.diagnostics.workers[0]).toMatchObject({ heartbeatStatus: 'fresh', heartbeatAgeSeconds: 0, capabilities: ['prospect-evidence-retrieval', 'structured-output'], modelInterface: 'ollama-generate', timeoutMs: 180000, retryLimit: 2, actualModelUsed: 'none completed' });
    expect(preflight.diagnostics.simulatedLocalRemote).toMatchObject({ simulated: { status: 'fixture-verified-only' }, local: { status: 'local-worker-heartbeat-present' }, remote: { status: 'disabled-unverified' } });
    expect(preflight.diagnostics.workerInstructions.persistentWindows.join(' ')).toMatch(/visible PowerShell|operator-managed/);
  });

  test('degrades honestly when no worker heartbeat exists while preserving deterministic fallback', () => {
    const preflight = prospect.prospectDiscoveryPreflight({ prospectDiscoveryConfig: config() }, NOW);
    expect(preflight.status).toBe('degraded');
    expect(preflight.checks.find((item) => item.id === 'worker-health').status).toBe('warn');
    expect(preflight.checks.find((item) => item.id === 'model-identity').status).toBe('warn');
    expect(preflight.deterministicFallbackAvailable).toBe(true);
    expect(preflight.liveCollectionEnabled).toBe(false);
  });

  test('detects duplicate active idempotency keys and explains offline fallback', () => {
    createQueueAccess().mutate((store) => {
      ['a', 'b'].forEach((id) => store.jobs.push({ id, idempotencyKey: 'same-prospect-day', type: 'prospect-source-retrieval', capability: 'prospect-evidence-retrieval', payload: {}, status: 'queued', priority: 30, attempts: 0, maxAttempts: 2, createdAt: NOW, updatedAt: NOW, fictional: true, paidApi: false, externalProvider: false }));
    });
    const preflight = prospect.prospectDiscoveryPreflight({ prospectDiscoveryConfig: config() }, NOW);
    expect(preflight.checks.find((item) => item.id === 'duplicate-jobs').status).toBe('fail');
    expect(preflight.diagnostics.duplicateActiveIdempotencyKeys).toEqual(['same-prospect-day']);
    expect(preflight.diagnostics.offlineFallback.behavior).toMatch(/queued honestly|validates evidence/);
  });

  test('blocks unsafe setup and marks pause state separately', () => {
    const bad = config();
    bad.operatorApproved = false;
    bad.approvedSources = [];
    createQueueAccess().mutate((store) => { store.paused = true; });
    const preflight = prospect.prospectDiscoveryPreflight({ prospectDiscoveryConfig: bad }, NOW);
    expect(preflight.status).toBe('blocked');
    expect(preflight.checks.find((item) => item.id === 'operator-setup').status).toBe('fail');
    expect(preflight.checks.find((item) => item.id === 'pause-state').status).toBe('warn');
  });

  test('manual inline content warning explains single-preview persistence clearly', () => {
    const bad = config();
    bad.approvedSources = [{ id: 'manual', label: 'Manual CSV / referral rows', type: 'manual-csv', format: 'csv', inlineContent: '', enabled: true, permissionConfirmed: true, operatorApproved: true }];
    const errors = prospect.validateProspectDiscoverySetup(bad);
    expect(errors.join(' ')).toMatch(/paste manual CSV\/JSON content again for this one-time preview because inline text is not stored/);
  });
});
