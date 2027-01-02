/**
 * @jest-environment node
 */
const geo = require('../server/usGeoScope');
const prospect = require('../server/prospectDiscovery');
const { originalypRowsFromHtml, executeProspectRetrieval } = require('../scripts/fleet-ai-worker.cjs');

function liveConfig(overrides = {}) {
  return {
    enabled: true,
    operatorApproved: true,
    targetIndustries: ['coffee shops'],
    serviceArea: 'Seattle, WA',
    exclusions: '',
    maxRowsPerSource: 10,
    maxPagesPerSite: 5,
    maxRetrievalSeconds: 30,
    minRequestIntervalMs: 10000,
    retrieveWebsites: false,
    schedule: { enabled: false, intervalMinutes: 1440, paused: false, lastRunAt: '' },
    liveActivation: { enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: true },
    approvedSources: [{
      id: 'originalyp-coffee-seattle',
      label: 'OriginalYP Seattle coffee directory',
      type: 'originalyp-directory',
      url: 'https://www.originalyp.com/results/records?classification=COFFEE+SHOPS&location=Seattle%2C+WA',
      format: 'directory-html',
      enabled: true,
      permissionConfirmed: true,
      operatorApproved: true,
      maxRows: 10,
      retrieveWebsites: false,
      tenant: '',
    }],
    ...overrides,
  };
}

describe('M62 nationwide generalized discovery scope', () => {
  const oldEnv = { ...process.env };
  beforeEach(() => {
    process.env.MP_PRIVATE_PILOT = '1';
    process.env.MP_LIVE_DISCOVERY_ENABLED = '1';
    process.env.MP_SCOPED_LIVE_DISCOVERY_ENABLED = '1';
  });
  afterEach(() => {
    Object.keys(process.env).forEach((key) => delete process.env[key]);
    Object.assign(process.env, oldEnv);
  });

  test('recognizes city/state, county, ZIP, statewide and nationwide forms for all states and DC', () => {
    for (const [code, name] of geo.US_STATES) {
      expect(geo.parseUsLocationScope(`Example City, ${code}`)).toMatchObject({ recognized: true, kind: 'city-state', stateCode: code });
      expect(geo.parseUsLocationScope(`${name} statewide`)).toMatchObject({ recognized: true, kind: 'statewide', stateCode: code });
    }
    expect(geo.US_STATES).toHaveLength(51);
    expect(geo.parseUsLocationScope('Lehigh County, PA')).toMatchObject({ recognized: true, kind: 'county-state', stateCode: 'PA' });
    expect(geo.parseUsLocationScope('98101')).toMatchObject({ recognized: true, kind: 'zip', zip: '98101' });
    expect(geo.parseUsLocationScope('nationwide')).toMatchObject({ recognized: true, kind: 'nationwide', nationwide: true });
    expect(geo.parseUsLocationScope('Washington, DC')).toMatchObject({ recognized: true, kind: 'city-state', stateCode: 'DC' });
  });

  test('validation accepts unrelated non-trades, statewide, county, ZIP and nationwide scopes with matching bounded sources', () => {
    expect(prospect.validateProspectDiscoverySetup(liveConfig(), { privatePilot: true })).toEqual([]);
    const forScope = (serviceArea, location) => liveConfig({
      serviceArea,
      approvedSources: [{ ...liveConfig().approvedSources[0], url: `https://www.originalyp.com/results/records?classification=COFFEE+SHOPS&location=${encodeURIComponent(location)}` }],
    });
    expect(prospect.validateProspectDiscoverySetup(forScope('Washington', 'Washington'), { privatePilot: true })).toEqual([]);
    expect(prospect.validateProspectDiscoverySetup(forScope('King County, WA', 'King County, WA'), { privatePilot: true })).toEqual([]);
    expect(prospect.validateProspectDiscoverySetup(forScope('98101', '98101'), { privatePilot: true })).toEqual([]);
    const singleNationwideErrors = prospect.validateProspectDiscoverySetup(forScope('nationwide', 'nationwide'), { privatePilot: true }).join(' ');
    expect(singleNationwideErrors).toContain('nationwide retrieval requires a generated bounded state/city batch');
    const batchConfig = liveConfig({
      serviceArea: 'nationwide',
      targetIndustries: ['All Industries'],
      approvedSources: [{ ...liveConfig().approvedSources[0], url: 'https://www.originalyp.com/results/records?classification=BUSINESS&location=Alabama', batchServiceArea: 'Alabama', maxRows: 1 }],
    });
    expect(prospect.validateProspectDiscoverySetup(batchConfig, { privatePilot: true })).toEqual([]);
  });

  test('validation rejects mismatched location/category and unrecognized live scopes', () => {
    expect(prospect.validateProspectDiscoverySetup(liveConfig({ serviceArea: 'Austin, TX' }), { privatePilot: true }).join(' ')).toContain('does not match configured scope');
    expect(prospect.validateProspectDiscoverySetup(liveConfig({ targetIndustries: ['dentists'] }), { privatePilot: true }).join(' ')).toContain('does not match the requested category');
    expect(prospect.validateProspectDiscoverySetup(liveConfig({ serviceArea: 'Earth' }), { privatePilot: true }).join(' ')).toContain('recognized United States scope');
  });

  test('OriginalYP generalized parser preserves non-trades rows and excludes outside geography', () => {
    const html = `<button class="record"><a href="/seattle-wa/panama-hotel-tea-and-coffee-hse/coffee-shops/x" class="record-website-link"><section><h2 itemprop="name">PANAMA HOTEL TEA & COFFEE HSE</h2><span itemprop="addressLocality">Seattle,</span><span itemprop="addressRegion">WA</span></section></a></button>
    <button class="record"><section><h2 itemprop="name">TACOMA COFFEE EXAMPLE</h2><span itemprop="addressLocality">Tacoma,</span><span itemprop="addressRegion">WA</span></section></button>`;
    const rows = originalypRowsFromHtml(html, { maxRows: 3, serviceArea: 'Seattle, WA', targetIndustries: ['coffee shops'] }, { url: 'https://www.originalyp.com/results/records?classification=COFFEE+SHOPS&location=Seattle%2C+WA' }, '2027-01-02T12:00:00.000Z');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'PANAMA HOTEL TEA & COFFEE HSE', industry: 'coffee shops', serviceArea: 'Seattle, WA', locationPrecision: 'city-state' });
    expect(rows[0].missingInfo.join(' ')).toContain('buyer intent unknown');
  });

  test('all-industry and flexible keyword matching remain evidence-based with unknown intent', () => {
    const workspace = { organizations: [], contacts: [], evidence: [], suppressions: [], importBatches: [], prospectDiscoveryPreviewRuns: [] };
    const baseCandidate = {
      key: 'coffee-fixture', name: 'Seattle Coffee Fixture', industry: 'hospitality', serviceArea: 'Seattle, WA',
      fact: 'Directory category summary: coffee shops. Provides coffee shops service in Seattle.',
      evidence: [{ kind: 'directory', fact: 'OriginalYP lists coffee shops in Seattle, WA.', sourceUrl: 'https://www.originalyp.com/example', observedAt: '2027-01-02T12:00:00.000Z', extractionStatus: 'observed' }],
      missingInfo: [], websiteRetrievalStatus: 'missing-website',
    };
    const coffee = prospect.evaluateProspectCandidate(workspace, liveConfig(), baseCandidate, '2027-01-02T12:30:00.000Z', new Set());
    expect(coffee.eligibleForReview).toBe(true);
    expect(coffee.buyerIntent).toBe('unknown');
    expect(coffee.scoreBreakdown.map((item) => item.explanation).join(' ')).toContain('coffee shops');
    const allIndustry = prospect.evaluateProspectCandidate(workspace, liveConfig({ targetIndustries: ['All Industries'] }), { ...baseCandidate, industry: 'unknown', fact: 'Directory business listing retrieved for Seattle.' }, '2027-01-02T12:30:00.000Z', new Set());
    expect(allIndustry.eligibleForReview).toBe(true);
    expect(allIndustry.scoreBreakdown.map((item) => item.explanation).join(' ')).toContain('all-industry scope');
    expect(allIndustry.scoreBreakdown.map((item) => item.explanation).join(' ')).not.toContain('primary specialist service');
  });

  test('ZIP/county relevance can be source-query precision without inventing exact geography', () => {
    const workspace = { organizations: [], contacts: [], evidence: [], suppressions: [], importBatches: [], prospectDiscoveryPreviewRuns: [] };
    const row = prospect.evaluateProspectCandidate(workspace, liveConfig({ serviceArea: '98101' }), {
      key: 'zip-fixture', name: 'ZIP Coffee Fixture', industry: 'coffee shops', serviceArea: 'Seattle, WA', locationPrecision: 'source-query', sourceQueryLocation: '98101',
      fact: 'OriginalYP source query 98101 returned this Seattle business.', evidence: [{ kind: 'directory', fact: 'OriginalYP source query 98101 returned this Seattle business.', sourceUrl: 'https://www.originalyp.com/example', observedAt: '2027-01-02T12:00:00.000Z', extractionStatus: 'observed' }], missingInfo: [],
    }, '2027-01-02T12:30:00.000Z', new Set());
    expect(row.errors).toEqual([]);
    expect(row.scoreBreakdown.map((item) => item.explanation).join(' ')).toContain('source-query precision');
  });

  test('OriginalYP follows only bounded enabled numeric pagination when the first page does not satisfy the row cap', async () => {
    const sourceUrl = 'https://www.originalyp.com/results/records?classification=COFFEE+SHOPS&location=Seattle%2C+WA';
    const pageTwoUrl = 'https://www.originalyp.com/results/records?location=Seattle%2C+WA&classification=Coffee+Shops&page=2';
    const record = (name) => `<button class="record"><a href="/seattle-wa/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}/coffee-shops/x" class="record-website-link"><section><h2 itemprop="name">${name}</h2><span itemprop="addressLocality">Seattle,</span><span itemprop="addressRegion">WA</span></section></a></button>`;
    const pageOne = `<html><div class="pagination-nav"><a class="disabled">First</a><a class="disabled">Back</a><a class="zoom-in" href="/results/records?location=Seattle%2C+WA&amp;classification=Coffee+Shops&amp;page=2">&gt; Next</a><a class="zoom-in" href="/results/records?location=Seattle%2C+WA&amp;classification=Coffee+Shops&amp;page=9">&gt;&gt; Last</a></div>${record('PAGE ONE COFFEE')}</html>`;
    const pageTwo = `<html><div class="pagination-nav"><a class="disabled">First</a><a href="/results/records?page=1">Back</a><a class="disabled">Next</a><a class="disabled">Last</a></div>${record('PAGE TWO COFFEE')}</html>`;
    const fetchImpl = async (url) => {
      const target = String(url);
      const response = (text, status = 200, type = 'text/html') => ({ status, headers: { get: (name) => String(name).toLowerCase() === 'content-type' ? type : null }, text: async () => text });
      if (target === 'https://www.originalyp.com/robots.txt') return response('User-agent: *\nAllow: /\n', 200, 'text/plain');
      if (target === sourceUrl) return response(pageOne);
      if (target === pageTwoUrl) return response(pageTwo);
      throw new Error(`unexpected fetch ${target}`);
    };
    const output = await executeProspectRetrieval({ payload: { jobKind: 'prospect-source', source: { id: 'originalyp-paged', type: 'originalyp-directory', url: sourceUrl }, maxRows: 2, retrieveWebsites: false, minRequestIntervalMs: 0, targetIndustries: ['coffee shops'], serviceArea: 'Seattle, WA' } }, {}, fetchImpl, { MP_PRIVATE_PILOT: '0', MP_ALLOW_LIVE_PROSPECT_RETRIEVAL: '1', MP_LIVE_DISCOVERY_ENABLED: '1' });
    expect(output.retrievalStatus).toBe('retrieved');
    expect(output.candidates.map((row) => row.name)).toEqual(['PAGE ONE COFFEE', 'PAGE TWO COFFEE']);
    expect(output.coverage).toMatchObject({ pagesFetched: 2, rowsReturned: 2 });
    expect(output.coverage.pagination).toContain('bounded numeric pagination');
    expect(output.coverage.pagination).toContain('letter-search link');
  });

  test('nationwide OriginalYP batches fail closed with an explicit coverage gap rather than pretending coverage', async () => {
    const output = await executeProspectRetrieval({
      payload: {
        jobKind: 'prospect-source',
        source: { id: 'originalyp-nationwide', type: 'originalyp-directory', url: 'https://www.originalyp.com/results/records?classification=BUSINESS&location=nationwide' },
        maxRows: 3,
        retrieveWebsites: false,
        targetIndustries: ['All Industries'],
        serviceArea: 'nationwide',
      },
    }, {}, async () => { throw new Error('network should not be requested for an unsupported nationwide query'); }, { MP_PRIVATE_PILOT: '0', MP_ALLOW_LIVE_PROSPECT_RETRIEVAL: '1', MP_LIVE_DISCOVERY_ENABLED: '1' });
    expect(output.retrievalStatus).toBe('failed');
    expect(output.errors.join(' ')).toContain('does not expose a single nationwide results query');
    expect(output.coverage).toMatchObject({ rowsReturned: 0, pagesFetched: 0 });
    expect(output.coverage.coverageNote).toContain('not exhaustive');
  });

});
