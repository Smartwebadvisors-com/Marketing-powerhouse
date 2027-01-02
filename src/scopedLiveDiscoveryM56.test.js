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
  sanitizeProspectDiscoveryConfig,
  prospectDiscoveryPreflight,
  scopedPilotLiveAuthorized,
  enqueueSourceJob,
  importApprovedProspects,
  evaluateProspectCandidate,
  dedupeEvaluatedPreviewRows,
} = require('../server/prospectDiscovery');
const { executeProspectRetrieval, weblinkRowsFromListingResponse, originalypRowsFromHtml } = require('../scripts/fleet-ai-worker.cjs');
const core = require('../src/prospectSourcesCore.mjs');

function scopedConfig(overrides = {}) {
  const baseSource = {
    label: 'Approved source',
    format: 'directory-html',
    enabled: true,
    permissionConfirmed: true,
    operatorApproved: true,
    maxRows: 10,
    retrieveWebsites: true,
    tenant: '',
  };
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
    retrieveWebsites: true,
    schedule: { enabled: false, intervalMinutes: 1440, paused: false, lastRunAt: '' },
    liveActivation: { enabled: true, attestation: LIVE_ACTIVATION_PHRASE, territoryApproved: true },
    approvedSources: [
      { ...baseSource, id: 'chamber', label: 'Lehigh Valley Chamber handyman directory', type: 'weblink-atlas-directory', tenant: 'LehighValleyPACOC', url: 'https://web.lehighvalleychamber.org/Handyman-Repair-Services' },
      { ...baseSource, id: 'originalyp', label: 'OriginalYP handyman directory', type: 'originalyp-directory', url: 'https://www.originalyp.com/results/records?classification=HANDYMAN+SERVICES&location=Allentown%2C+PA' },
      { ...baseSource, id: 'servicejan', label: 'ServiceJan handyman directory', type: 'servicejan-directory', url: 'https://www.servicejan.com/services/handyman/pa/allentown' },
    ],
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


  test('scoped activation forces schedules off while preserving approved operator limits', () => {
    liveEnv();
    const config = sanitizeProspectDiscoveryConfig(scopedConfig({ schedule: { enabled: true, intervalMinutes: 1440, paused: true, lastRunAt: '' } }));
    expect(config.schedule.enabled).toBe(false);
    expect(config.maxRowsPerSource).toBe(10);
    expect(config.maxPagesPerSite).toBe(5);
    expect(config.maxRetrievalSeconds).toBe(30);
    expect(config.minRequestIntervalMs).toBe(10000);
    expect(validateProspectDiscoverySetup(config, { privatePilot: true })).toEqual([]);
    expect(scopedPilotLiveAuthorized(config)).toBe(true);
  });


  test('preflight agrees that exact scoped live is ready while private data isolation remains on', () => {
    liveEnv();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scoped-preflight-'));
    process.env.FLEET_AI_QUEUE_PATH = path.join(tmp, 'queue.json');
    const preflight = prospectDiscoveryPreflight({ prospectDiscoveryConfig: scopedConfig(), paused: false }, '2026-12-31T12:00:00.000Z');
    expect(preflight.fictionalMode).toBe(true);
    expect(preflight.liveCollectionEnabled).toBe(true);
    expect(preflight.scopedPilotLive).toBe(true);
    expect(preflight.operatorInitiatedOnly).toBe(true);
    expect(preflight.visibleProspectLimit).toBe(3);
    expect(preflight.exactApprovedScope).toBe(true);
    expect(preflight.checks.find((check) => check.id === 'activation-boundary')).toMatchObject({ status: 'pass' });
    expect(preflight.checks.find((check) => check.id === 'operator-setup')).toMatchObject({ status: 'pass' });
  });

  test('accepts recognized widened geography and flexible industries while retaining safety caps', () => {
    liveEnv();
    const baseSource = scopedConfig().approvedSources[1];
    const widenedSources = [
      { ...baseSource, id: 'originalyp-bethlehem', label: 'OriginalYP Bethlehem directory', url: 'https://www.originalyp.com/results/records?classification=HANDYMAN+SERVICES&location=Bethlehem%2C+PA' },
      { ...scopedConfig().approvedSources[2], id: 'servicejan-bethlehem', label: 'ServiceJan Bethlehem directory', url: 'https://www.servicejan.com/services/handyman/pa/bethlehem' },
    ];
    expect(validateProspectDiscoverySetup(scopedConfig({ serviceArea: 'Bethlehem, PA', targetIndustries: ['handyman', 'remodeling'], approvedSources: widenedSources }), { privatePilot: true })).toEqual([]);
    expect(validateProspectDiscoverySetup(scopedConfig({ serviceArea: 'Not a real United States scope', approvedSources: widenedSources }), { privatePilot: true }).join(' ')).toContain('recognized United States scope');
    expect(validateProspectDiscoverySetup(scopedConfig({ maxRowsPerSource: 11 }), { privatePilot: true }).join(' ')).toContain('at most ten rows');
    expect(validateProspectDiscoverySetup(scopedConfig({ approvedSources: scopedConfig().approvedSources.slice(0, 1) }), { privatePilot: true }).join(' ')).toContain('OriginalYP or ServiceJan');
    expect(validateProspectDiscoverySetup(scopedConfig({ maxRetrievalSeconds: 31 }), { privatePilot: true }).join(' ')).toContain('at most thirty seconds');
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


  test('OriginalYP parser extracts exact Allentown handyman rows while minimizing contact details', () => {
    const html = `<button class="record"><a href="/allentown-pa/dr-handyman/handyman-services/ne1?from=search" class="record-website-link"><section><h2 itemprop="name">DR HANDYMAN</h2><span itemprop="streetAddress">385 Stonegate Ct.</span><span itemprop="addressLocality">Allentown,</span><span itemprop="addressRegion">PA</span><h3 itemprop="telephone">(484) 265-1567</h3></section></a></button>
    <button class="record"><section><h2 itemprop="name">NEARBY HANDYMAN</h2><span itemprop="addressLocality">Emmaus,</span><span itemprop="addressRegion">PA</span></section></button>`;
    const rows = originalypRowsFromHtml(html, { maxRows: 3 }, { url: 'https://www.originalyp.com/results/records?classification=HANDYMAN+SERVICES&location=Allentown%2C+PA' }, '2026-12-31T16:00:00.000Z');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('DR HANDYMAN');
    expect(rows[0].serviceArea).toBe('Allentown, PA');
    expect(rows[0].phone).toBe('');
    expect(rows[0].email).toBe('');
    expect(rows[0].website).toBe('');
    expect(rows[0].sourceUrl).toContain('/allentown-pa/dr-handyman/');
    expect(rows[0].missingInfo.join(' ')).toContain('review evidence unknown');
  });

  test('ServiceJan adapter retrieves server-rendered Allentown profiles through bounded mocked HTTP', async () => {
    const sourceUrl = 'https://www.servicejan.com/services/handyman/pa/allentown';
    const profileUrl = 'https://www.servicejan.com/pro/lehigh-handyman-repair-wizards-llc-allentown-pa-c5rayjmcg';
    const listing = `<html><script type="application/ld+json">${JSON.stringify({ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Lehigh Handyman (Repair Wizards, LLC)', url: profileUrl }] })}</script><a class="pro-card" href="/pro/lehigh-handyman-repair-wizards-llc-allentown-pa-c5rayjmcg"><div class="pro-category">Handyman</div><h3>Lehigh Handyman (Repair Wizards, LLC)</h3><p class="pro-place">Allentown<!-- -->, <!-- -->PA</p><p class="pro-excerpt">Lehigh Handyman provides handyman services in Allentown, Pennsylvania.</p></a></html>`;
    const profile = `<html><script type="application/ld+json">${JSON.stringify({ '@type': 'HomeAndConstructionBusiness', '@id': `${profileUrl}#business`, name: 'Lehigh Handyman (Repair Wizards, LLC)', description: 'Provides handyman services for home and business repairs, maintenance, and remodeling.', address: { addressLocality: 'Allentown', addressRegion: 'PA' }, areaServed: [{ name: 'Allentown, PA' }, { name: 'Bethlehem, PA' }] })}</script></html>`;
    const fetchImpl = async (url) => {
      const target = String(url);
      const response = (text, status = 200, type = 'text/html') => ({ status, headers: { get: (name) => String(name).toLowerCase() === 'content-type' ? type : null }, text: async () => text });
      if (target === 'https://www.servicejan.com/robots.txt') return response('User-agent: *\nAllow: /\nDisallow: /api/\n', 200, 'text/plain');
      if (target === sourceUrl) return response(listing);
      if (target === profileUrl) return response(profile);
      throw new Error(`unexpected fetch ${target}`);
    };
    const output = await executeProspectRetrieval({ payload: { jobKind: 'prospect-source', source: { id: 'servicejan', type: 'servicejan-directory', url: sourceUrl }, maxRows: 3, retrieveWebsites: true, minRequestIntervalMs: 0, targetIndustries: ['handyman'], serviceArea: 'Allentown, PA' } }, {}, fetchImpl, { MP_PRIVATE_PILOT: '0', MP_ALLOW_LIVE_PROSPECT_RETRIEVAL: '1', MP_LIVE_DISCOVERY_ENABLED: '1' });
    expect(output.retrievalStatus).toBe('retrieved');
    expect(output.candidates).toHaveLength(1);
    expect(output.candidates[0].name).toBe('Lehigh Handyman (Repair Wizards, LLC)');
    expect(output.candidates[0].industry).toBe('handyman');
    expect(output.candidates[0].serviceArea).toBe('Allentown, PA');
    expect(output.candidates[0].phone).toBe('');
    expect(output.candidates[0].evidence.some((item) => item.kind === 'directory-profile' && item.sourceUrl === profileUrl)).toBe(true);
    expect(output.candidates[0].missingInfo.join(' ')).toContain('public business website not supplied');
  });

  test('explainable scoring separates fit evidence opportunity and unknown intent', () => {
    const workspace = { organizations: [], contacts: [], evidence: [], suppressions: [], importBatches: [], prospectDiscoveryPreviewRuns: [] };
    const row = evaluateProspectCandidate(workspace, scopedConfig(), {
      key: 'lehigh-handyman', name: 'Lehigh Handyman (Repair Wizards, LLC)', industry: 'handyman', serviceArea: 'Allentown, PA', fact: 'Directory category summary: Handyman. Provides handyman services in Allentown.', evidence: [{ kind: 'directory-profile', fact: 'ServiceJan lists handyman services in Allentown, PA.', sourceUrl: 'https://www.servicejan.com/pro/example', observedAt: '2026-12-31T16:00:00.000Z', extractionStatus: 'observed' }], missingInfo: [], websiteRetrievalStatus: 'missing-website',
    }, '2026-12-31T16:30:00.000Z', new Set());
    expect(row.fitScore).toBe(60);
    expect(row.evidenceConfidenceScore).toBe(5);
    expect(row.opportunityScore).toBe(0);
    expect(row.buyerIntentScore).toBe(0);
    expect(row.researchPriorityScore).toBe(65);
    expect(row.buyerIntent).toBe('unknown');
    expect(row.scoreBreakdown.map((item) => item.explanation).join(' ')).toContain('+30 fit');
    expect(row.scoreBreakdown.map((item) => item.explanation).join(' ')).toContain('+0 intent');
  });

  test('cross-source dedupe merges repeated businesses once and explains corroboration', () => {
    const base = {
      key: 'ally-one', name: 'Ally Handyman Services, LLC', researchPriorityScore: 57, evidenceConfidenceScore: 5, sourceAdapter: 'servicejan', sourceAdapterLabel: 'ServiceJan', sourceUrl: 'https://www.servicejan.com/pro/example', evidence: [{ fact: 'ServiceJan profile evidence', sourceUrl: 'https://www.servicejan.com/pro/example' }], missingInfo: [], scoreBreakdown: [{ dimension: 'evidence', points: 0, max: 8, explanation: '+0 evidence: no independent-source corroboration yet' }], rankingReasons: ['+0 evidence: no independent-source corroboration yet'],
    };
    const rows = dedupeEvaluatedPreviewRows([base, { ...base, key: 'ally-two', name: 'Ally Handyman Services', sourceAdapter: 'originalyp', sourceAdapterLabel: 'OriginalYP', sourceUrl: 'https://www.originalyp.com/example', evidence: [{ fact: 'OriginalYP listing evidence', sourceUrl: 'https://www.originalyp.com/example' }] }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceCount).toBe(2);
    expect(rows[0].researchPriorityScore).toBe(65);
    expect(rows[0].evidence).toHaveLength(2);
    expect(rows[0].crossSourceDedupe).toContain('counted once');
    expect(rows[0].duplicate).toBe(false);
  });



  test('previous preview matches annotate repeats without counting them as new', () => {
    const workspace = { organizations: [], contacts: [], evidence: [], suppressions: [], importBatches: [], prospectDiscoveryPreviewRuns: [{ id: 'pdp_previous', at: '2026-12-31T15:00:00.000Z', rows: [{ name: 'City Wide Facility Solutions', website: 'https://gocitywide.com/lehighvalley/', researchPriorityScore: 20 }] }] };
    const row = evaluateProspectCandidate(workspace, scopedConfig(), {
      key: 'city-wide', name: 'City Wide Facility Solutions', industry: 'handyman', serviceArea: 'Allentown, PA', website: 'https://gocitywide.com/lehighvalley/', fact: 'Directory lists 20+ services including handyman services.', evidence: [{ kind: 'directory', fact: 'Directory lists 20+ services including handyman services.', sourceUrl: 'https://web.lehighvalleychamber.org/Handyman-Repair-Services', observedAt: '2026-12-31T16:00:00.000Z', extractionStatus: 'observed' }], missingInfo: [],
    }, '2026-12-31T16:30:00.000Z', new Set());
    expect(row.resultFreshness).toBe('repeated');
    expect(row.seenInPreviousPreview).toBe(true);
    expect(row.previousPreview).toMatchObject({ runId: 'pdp_previous', score: 20 });
  });

});
