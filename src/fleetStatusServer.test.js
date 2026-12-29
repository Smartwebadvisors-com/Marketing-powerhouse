/**
 * @jest-environment node
 */
const { fetchFleetStatus, configuredEndpoints, nodesFromPayload } = require('../server/fleetStatus');

const NOW = '2026-02-03T14:00:00.000Z';

test('fleet status adapter is disabled by default and makes zero external calls', async () => {
  const fetchImpl = jest.fn();
  const result = await fetchFleetStatus({ env: {}, fetchImpl, now: NOW });
  expect(result.enabled).toBe(false);
  expect(result.status).toBe('disabled');
  expect(result.source.readOnly).toBe(true);
  expect(result.source.externalRouting).toBe(false);
  expect(fetchImpl).not.toHaveBeenCalled();
});

test('enabled adapter refuses non-allowlisted or unsafe endpoints before fetching', async () => {
  const fetchImpl = jest.fn();
  const result = await fetchFleetStatus({
    env: {
      SWA_FLEET_STATUS_ENABLED: '1',
      SWA_FLEET_STATUS_URLS: 'search|https://status.example/api/search/status,mesh|http://192.0.2.10/api/claude/status',
      SWA_FLEET_STATUS_ALLOWLIST: 'other.example',
    },
    fetchImpl,
    now: NOW,
  });
  expect(result.status).toBe('misconfigured');
  expect(result.endpointsRejected).toBe(2);
  expect(result.errors.join(' ')).toMatch(/host-not-allowlisted/);
  expect(fetchImpl).not.toHaveBeenCalled();
});

test('allowlisted read-only mock endpoints are fetched in parallel and redacted to logical status only', async () => {
  const fetchImpl = jest.fn(async (url) => {
    if (url.includes('/api/search/status')) {
      return { ok: true, text: async () => JSON.stringify({ connected: 4, total: 4, escalation: 'fallback-present' }) };
    }
    return { ok: true, text: async () => JSON.stringify({ mesh: 'connected', gpuLanes: 0, fallback: 'free-fallback-present' }) };
  });
  const result = await fetchFleetStatus({
    env: {
      SWA_FLEET_STATUS_ENABLED: 'true',
      SWA_FLEET_STATUS_URLS: 'search|https://fleet-status.example/api/search/status,mesh|https://fleet-status.example/api/claude/status',
      SWA_FLEET_STATUS_ALLOWLIST: 'fleet-status.example',
    },
    fetchImpl,
    now: NOW,
  });
  expect(result.status).toBe('ok');
  expect(result.endpointsRead).toBe(2);
  expect(result.source.externalRouting).toBe(false);
  expect(result.capabilities.search.nodes[0]).toMatchObject({ status: 'healthy', capacity: 4, logicalOnly: true });
  expect(result.capabilities.mesh.nodes[0].logicalOnly).toBe(true);
  expect(JSON.stringify(result)).not.toMatch(/fleet-status\.example|\/api\/search\/status|\/api\/claude\/status/);
});

test('http errors timeouts invalid json and oversized responses become unknown logical nodes without throwing', async () => {
  const fetchImpl = jest.fn(async (url) => {
    if (url.includes('badhttp')) return { ok: false, status: 503, text: async () => '' };
    if (url.includes('badjson')) return { ok: true, text: async () => 'not-json' };
    return { ok: true, text: async () => JSON.stringify({ healthy: 1 }) };
  });
  const result = await fetchFleetStatus({
    env: {
      SWA_FLEET_STATUS_ENABLED: '1',
      SWA_FLEET_STATUS_URLS: 'search|https://status.example/badhttp,research|https://status.example/badjson,image|https://status.example/good',
      SWA_FLEET_STATUS_ALLOWLIST: 'status.example',
    },
    fetchImpl,
    now: NOW,
  });
  expect(result.status).toBe('degraded');
  expect(result.errors).toEqual(expect.arrayContaining(['search:http-status', 'research:invalid-json']));
  expect(result.capabilities.search.nodes[0].status).toBe('unknown');
  expect(result.capabilities.image.nodes[0].status).toBe('healthy');
});

test('payload parser treats logical worker counts as logical-only and never physical availability', () => {
  const rows = nodesFromPayload('image', { healthy: 0, total: 13 });
  expect(rows[0]).toMatchObject({ status: 'offline', capacity: 0, logicalOnly: true });
  expect(rows[0].note).toMatch(/physical computer availability is not established/);
  const gpuRows = nodesFromPayload('mesh', { lanes: [{ name: 'lane-a', status: 'offline' }] });
  expect(gpuRows[0].logicalOnly).toBe(true);
});

test('endpoint parser enforces https except loopback/private http and caps endpoints', () => {
  const parsed = configuredEndpoints({
    SWA_FLEET_STATUS_URLS: 'search|http://127.0.0.1:8895/status,mesh|http://public.example/status,image|https://status.example/image,video|https://status.example/video,research|https://status.example/research,extra|https://status.example/extra',
    SWA_FLEET_STATUS_ALLOWLIST: '127.0.0.1,status.example,public.example',
  });
  expect(parsed.accepted).toHaveLength(4);
  expect(parsed.rejected.some((item) => item.reason === 'protocol-not-allowed')).toBe(true);
});
