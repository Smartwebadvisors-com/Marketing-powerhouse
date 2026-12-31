/**
 * @jest-environment node
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const research = require('../server/research');
research.resolvePublicAddresses = async () => ['93.184.216.34'];

const {
  LIVE_ACTIVATION_PHRASE,
  validateProspectDiscoverySetup,
  scopedPilotLiveAuthorized,
  enqueueSourceJob,
  importApprovedProspects,
} = require('../server/prospectDiscovery');
const { executeProspectRetrieval, weblinkRowsFromListingResponse } = require('../scripts/fleet-ai-worker.cjs');
const core = require('../src/prospectSourcesCore.mjs');

function scopedConfig(overrides = {}) {
  return {
    enabled: true,
    operatorApproved: true,
    targetIndustries: ['handyman'],
    serviceArea: 'Allentown, PA',
    exclusions: '',
    maxRowsPerSource: 3,
    maxPagesPerSite: 1,
    maxRetrievalSeconds: 20,
    minRequestIntervalMs: 10000,
    retrieveWebsites: true,
    schedule: { enabled: false, intervalMinutes: 1440, paused: false, lastRunAt: '' },
    liveActivation: { enabled: true, attestation: LIVE_ACTIVATION_PHRASE, territoryApproved: true },
    approvedSources: [{
      id: 'chamber',
      label: 'Greater Lehigh Valley Chamber handyman directory',
      type: 'weblink-atlas-directory',
      tenant: 'LehighValleyPACOC',
      url: 'https://web.lehighvalleychamber.org/Handyman-Repair-Services',
      format: 'json',
      enabled: true,
      permissionConfirmed: true,
      operatorApproved: true,
      maxRows: 3,
      retrieveWebsites: true,
    }],
    ...overrides,
  };
}

function liveEnv() {
  process.env.MP_PRIVATE_PILOT = '1';
  process.env.MP_LIVE_DISCOVERY_ENABLED = '1';
  process.env.MP_SCOPED_LIVE_DISCOVERY_ENABLED = '1';
}

describe('scoped live discovery controls', () => {
  const oldEnv = { ...process.env };
  afterEach(() => {
    Object.keys(process.env).forEach((key) => delete process.env[key]);
    Object.assign(process.env, oldEnv);
  });

  test('allows only the exact Allentown handyman scoped pilot shape and marks jobs live', () => {
    liveEnv();
    const config = scopedConfig();
    expect(validateProspectDiscoverySetup(config, { privatePilot: true })).toEqual([]);
    expect(scopedPilotLiveAuthorized(config)).toBe(true);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scoped-queue-'));
    process.env.FLEET_AI_QUEUE_PATH = path.join(tmp, 'queue.json');
    const enqueued = enqueueSourceJob(config.approvedSources[0], config, '2026-12-31T12:00:00.000Z');
    expect(enqueued.result.job.fictional).toBe(false);
    expect(enqueued.result.job.payload.privatePilot).toBe(false);
    expect(enqueued.result.job.payload.scopedLive).toBe(true);
    expect(enqueued.result.job.payload.targetIndustries).toEqual(['handyman']);
  });

  test('rejects widened geography, industry, row caps, schedules and missing server switches', () => {
    liveEnv();
    expect(validateProspectDiscoverySetup(scopedConfig({ serviceArea: 'Bethlehem, PA' }), { privatePilot: true }).join(' ')).toContain('Allentown, PA');
    expect(validateProspectDiscoverySetup(scopedConfig({ targetIndustries: ['handyman', 'remodeling'] }), { privatePilot: true }).join(' ')).toContain('one handyman target industry');
    expect(validateProspectDiscoverySetup(scopedConfig({ maxRowsPerSource: 4 }), { privatePilot: true }).join(' ')).toContain('at most three rows');
    expect(validateProspectDiscoverySetup(scopedConfig({ schedule: { enabled: true, intervalMinutes: 1440 } }), { privatePilot: true }).join(' ')).toContain('schedules must stay disabled');
    delete process.env.MP_SCOPED_LIVE_DISCOVERY_ENABLED;
    expect(validateProspectDiscoverySetup(scopedConfig(), { privatePilot: true }).join(' ')).toContain('MP_SCOPED_LIVE_DISCOVERY_ENABLED=1');
  });

  test('server import kill switch blocks scoped preview rows from becoming CRM records', () => {
    liveEnv();
    process.env.MP_DISCOVERY_IMPORTS_DISABLED = '1';
    const workspace = { organizations: [], contacts: [], evidence: [], activities: [], suppressions: [], importBatches: [], setup: {}, paused: false };
    expect(() => importApprovedProspects(workspace, { config: scopedConfig(), keys: ['x'], candidates: [{ key: 'x', name: 'Example' }] })).toThrow(/imports are disabled/);
  });

  test('robots crawl-delay parsing is enforced as a per-host minimum', () => {
    const robots = 'User-agent: *\nCrawl-delay: 10\nDisallow: /private\n';
    expect(core.robotsCrawlDelayMs(robots)).toBe(10000);
    expect(core.robotsAllows(robots, '/category')).toBe(true);
    expect(core.robotsAllows(robots, '/private/x')).toBe(false);
  });

  test('weblink rows are deduplicated, minimized and do not invent consent or contact routes', () => {
    const rows = weblinkRowsFromListingResponse({
      Result: [
        { ListingId: 1, DisplayName: 'Ace Example', ListingCategory: 'Handyman & Repair Services', City: 'Allentown', State: 'PA', Website: 'ace.example', ShortDescr: 'Handyman repairs and maintenance.', Email: 'person@example.com', WorkPhone: '555-0100', CategoryUrlName: 'Handyman-Repair-Services', ListingUrlName: 'Ace-Example-1' },
        { ListingId: 2, DisplayName: 'Ace Example', ListingCategory: 'Home Improvement', City: 'Allentown', State: 'PA', Website: 'ace.example', ShortDescr: 'Duplicate category row.', Email: 'person@example.com', WorkPhone: '555-0100' },
        { ListingId: 3, DisplayName: 'Outside Example', ListingCategory: 'Handyman & Repair Services', City: 'Easton', State: 'PA', Website: 'outside.example', ShortDescr: 'Out-of-territory handyman row that must not enter the scoped pilot.' },
      ],
    }, { maxRows: 3, targetIndustries: ['handyman'], serviceArea: 'Allentown, PA' }, { url: 'https://web.lehighvalleychamber.org/Handyman-Repair-Services' }, '2026-12-31T12:00:00.000Z');
    expect(rows).toHaveLength(1);
    expect(rows[0].email).toBe('');
    expect(rows[0].phone).toBe('');
    expect(rows[0].industry).toBe('handyman');
    expect(rows[0].implication).toContain('buyer intent');
    expect(rows[0].sourceUrl).toContain('Ace-Example-1');
  });

  test('worker executes the Weblink adapter through bounded mocked HTTP without persisting contact details', async () => {
    const listing = {
      Result: [{
        ListingId: 11,
        DisplayName: 'Allentown Fixture Repair',
        ListingCategory: 'Handyman & Repair Services',
        City: 'Allentown',
        State: 'PA',
        Website: 'fixture-repair.example.net',
        ShortDescr: 'Handyman repairs for homes and small businesses.',
        Email: 'owner@example.net',
        WorkPhone: '610-555-0100',
        CategoryUrlName: 'Handyman-Repair-Services',
        ListingUrlName: 'Allentown-Fixture-Repair-11',
      }],
      TotalCount: 1,
    };
    const fetchImpl = async (url, options = {}) => {
      const target = String(url);
      const makeResponse = (value, status = 200, type = 'text/plain') => ({
        status,
        headers: { get: (name) => String(name).toLowerCase() === 'content-type' ? type : null },
        text: async () => value,
      });
      const json = (value, status = 200) => makeResponse(JSON.stringify(value), status, 'application/json');
      const text = (value, status = 200, type = 'text/plain') => makeResponse(value, status, type);
      if (target === 'https://web.lehighvalleychamber.org/robots.txt') return text('User-agent: *\nCrawl-delay: 0\n');
      if (target === 'https://api-internal.weblinkconnect.com/robots.txt') return text('Unauthorized', 401);
      if (target.startsWith('https://web.lehighvalleychamber.org/Handyman-Repair-Services')) return text('<html>directory shell</html>', 200, 'text/html');
      if (target.endsWith('/Security/Public/AtlasMemberPortalSpa/Tenant/Current')) {
        expect(options.headers['x-tenant']).toBe('LehighValleyPACOC');
        expect(options.headers['x-tenant-hostname']).toBe('web.lehighvalleychamber.org');
        expect(options.headers.origin).toBe('https://web.lehighvalleychamber.org');
        return json({ AccessToken: 'public-test-token', Tenant: 'TestTenant' });
      }
      if (target.endsWith('/website/v2/listing/search')) {
        expect(options.method).toBe('POST');
        return json(listing);
      }
      if (target === 'https://fixture-repair.example.net/robots.txt') return text('', 404);
      if (target === 'https://fixture-repair.example.net/') return text('<html><body><a href="/contact">Contact us</a><form><input name="name"><input name="email"><textarea name="message"></textarea></form></body></html>', 200, 'text/html');
      throw new Error(`unexpected fetch ${target}`);
    };
    const output = await executeProspectRetrieval({
      payload: {
        jobKind: 'prospect-source',
        source: { id: 'chamber', type: 'weblink-atlas-directory', tenant: 'LehighValleyPACOC', url: 'https://web.lehighvalleychamber.org/Handyman-Repair-Services', format: 'json' },
        maxRows: 3,
        retrieveWebsites: true,
        maxPagesPerSite: 1,
        maxRetrievalSeconds: 20,
        minRequestIntervalMs: 0,
        targetIndustries: ['handyman'],
        serviceArea: 'Allentown, PA',
      },
    }, {}, fetchImpl, { MP_PRIVATE_PILOT: '0', MP_ALLOW_LIVE_PROSPECT_RETRIEVAL: '1', MP_LIVE_DISCOVERY_ENABLED: '1' });
    expect(output.retrievalStatus).toBe('retrieved');
    expect(output.candidates).toHaveLength(1);
    expect(output.candidates[0].name).toBe('Allentown Fixture Repair');
    expect(output.candidates[0].email).toBe('');
    expect(output.candidates[0].phone).toBe('');
    expect(output.candidates[0].websiteRetrievalStatus).toBe('retrieved');
    expect(output.candidates[0].evidence.some((item) => /does not ask service type/.test(item.fact))).toBe(true);
  });
});
