/**
 * @jest-environment node
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const prospect = require('../server/prospectDiscovery');
const { executeProspectRetrieval, researchWebsite } = require('../scripts/fleet-ai-worker.cjs');
const { createQueueAccess } = require('../server/fleetAiQueue');
const core = require('../src/prospectSourcesCore.mjs');
const { seedDemoState, makeDraft, complimentaryReview } = require('./bizdevLogic');
const { dailyPriorities } = require('./bizdevWorkflow');

const NOW = '2026-02-03T14:00:00.000Z';

function response(text, status = 200, contentType = 'text/html') {
  return Promise.resolve({ status, headers: { get: (name) => name.toLowerCase() === 'content-type' ? contentType : null }, text: async () => text });
}

function makeFetch(routes) {
  const calls = [];
  const fetchImpl = jest.fn((url) => {
    calls.push(String(url));
    const key = new URL(String(url)).pathname;
    const route = routes[key];
    if (route !== undefined) return response(typeof route === 'string' ? route : route.text, route.status || 200, route.contentType || (key.endsWith('.csv') ? 'text/csv' : 'text/html'));
    return response('not found', 404, 'text/plain');
  });
  fetchImpl.calls = calls;
  return fetchImpl;
}

function tempQueue() {
  process.env.FLEET_AI_QUEUE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'm44-queue-')), 'queue.json');
}

function baseConfig(url, extras = {}) {
  return {
    enabled: true,
    operatorApproved: true,
    targetIndustries: ['Home Services', 'Retail', 'Professional Services'],
    serviceArea: 'Demo County',
    retrieveWebsites: true,
    maxRowsPerSource: 10,
    maxPagesPerSite: 3,
    maxRetrievalSeconds: 20,
    minRequestIntervalMs: 0,
    approvedSources: [{ id: 'directory', label: 'Isolated directory', type: 'directory-feed', url, format: 'csv', enabled: true, permissionConfirmed: true, operatorApproved: true, maxRows: 10, retrieveWebsites: true }],
    ...extras,
  };
}

describe('Milestone 4.4 live research pilot regressions', () => {
  beforeEach(() => {
    tempQueue();
    process.env.MP_PRIVATE_PILOT = '1';
    delete process.env.MP_ALLOW_LIVE_PROSPECT_RETRIEVAL;
  });

  test('an explicit research hold outranks even requested-review preparation', () => {
    const state = seedDemoState();
    const org = { id: 'held-inbound', name: 'Held Inbound Fixture Co', industry: 'Retail', branch: 'Main', serviceArea: 'Demo County', domain: 'heldinbound.example', status: 'new', inbound: true, reviewRequested: true, researchHold: { at: NOW, reason: 'operator hold' }, createdAt: NOW, updatedAt: NOW };
    state.organizations.unshift(org);
    state.tasks.push({ id: 'task-held-inbound-review', organizationId: org.id, kind: 'requested-review', title: 'Prepare requested complimentary review', status: 'open', dueDate: '2026-02-03' });
    const priorities = dailyPriorities(state, NOW).filter((item) => item.organizationId === org.id);
    expect(priorities.map((item) => item.type)).toEqual(['research-hold']);
    expect(priorities[0].title).toMatch(/Research is on hold/);
    expect(priorities[0].title).not.toMatch(/Prepare the requested review/);
  });

  test('daily priorities do not show a conflicting draft task and collect evidence for the same business', () => {
    const state = seedDemoState();
    const weak = { id: 'solidweak', name: 'Solid Rock Contracting', industry: 'Home Services', branch: 'Main', serviceArea: 'Demo County', domain: 'solidrock.example', status: 'new', createdAt: NOW, updatedAt: NOW };
    state.organizations.unshift(weak);
    state.contacts.push({ id: 'ct-solidweak', organizationId: 'solidweak', email: 'owner@solidrock.example' });
    state.evidence.push({ id: 'ev-solidweak', organizationId: 'solidweak', fact: 'Only a contact address is present.', sourceUrl: 'manual', observedAt: NOW, extractionStatus: 'observed' });
    const draft = makeDraft(weak, state.evidence[0]);
    draft.status = 'draft';
    state.drafts.unshift(draft);
    state.tasks.push({ id: 'task-solid-draft', organizationId: 'solidweak', kind: 'draft-review', title: 'Review draft invitation for Solid Rock Contracting', status: 'open', dueDate: '2026-02-03' });
    const items = dailyPriorities(state, NOW);
    const solidItems = items.filter((item) => item.organizationId === 'solidweak');
    expect(solidItems).toHaveLength(1);
    expect(solidItems[0].type).toBe('needs-evidence');
    expect(solidItems[0].title).toMatch(/Collect evidence/);
    expect(solidItems[0].title).not.toMatch(/draft/i);
  });

  test('actionable warm referrals rank ahead of generic evidence collection in daily priorities', () => {
    const state = seedDemoState();
    state.organizations.unshift(
      { id: 'warm', name: 'Warm Referral Co', industry: 'Professional Services', branch: 'Main', serviceArea: 'Demo County', domain: 'warm.example', referralPartner: 'Demo Partner', status: 'referred', createdAt: NOW, updatedAt: NOW },
      { id: 'generic', name: 'Generic Research Co', industry: 'Retail', branch: 'Main', serviceArea: 'Demo County', domain: 'generic.example', status: 'new', createdAt: NOW, updatedAt: NOW },
    );
    state.evidence.push(
      { id: 'ev-warm', organizationId: 'warm', fact: 'The referral partner says the owner wants more consultation requests.', sourceUrl: 'manual referral', observedAt: NOW, extractionStatus: 'owner-reported' },
      { id: 'ev-generic', organizationId: 'generic', fact: 'Only a contact address is present.', sourceUrl: 'manual', observedAt: NOW, extractionStatus: 'observed' },
    );
    const items = dailyPriorities(state, NOW);
    expect(items.findIndex((item) => item.organizationId === 'warm')).toBeGreaterThanOrEqual(0);
    expect(items.findIndex((item) => item.organizationId === 'warm')).toBeLessThan(items.findIndex((item) => item.organizationId === 'generic'));
  });

  test('worker follows bounded same-origin research links and honors page caps', async () => {
    const csv = 'name,industry,servicearea,website,email,fact,observedat\nLinked Plumbing,Home Services,Demo County,http://127.0.0.1:43981/home,owner@linked.example,Directory listing only,2026-02-02';
    const padding = 'Useful service detail. '.repeat(100);
    const routes = {
      '/robots.txt': { text: 'User-agent: *\nDisallow:', contentType: 'text/plain' },
      '/directory.csv': { text: csv, contentType: 'text/csv' },
      '/home': `<html><body><p>${padding}</p><a href="/contact">Contact</a></body></html>`,
      '/contact': `<html><body><p>${padding}</p><a>Request a call</a></body></html>`,
    };
    const fetchImpl = makeFetch(routes);
    const output = await executeProspectRetrieval({ payload: { jobKind: 'prospect-source', source: { id: 'directory', url: 'http://127.0.0.1:43981/directory.csv', format: 'csv' }, maxRows: 5, retrieveWebsites: true, maxPagesPerSite: 3, minRequestIntervalMs: 0, maxRetrievalSeconds: 20 } }, {}, fetchImpl, { MP_PRIVATE_PILOT: '1' });
    expect(output.retrievalStatus).toBe('retrieved');
    expect(fetchImpl.calls.some((url) => url.endsWith('/contact'))).toBe(true);
    const facts = output.candidates[0].evidence.map((item) => `${item.sourceUrl} ${item.fact}`).join(' ');
    expect(facts).toMatch(/\/contact/);
    expect(facts).toMatch(/customer action below several long sections/);

    const cappedFetch = makeFetch(routes);
    const capped = await executeProspectRetrieval({ payload: { jobKind: 'prospect-source', source: { id: 'directory', url: 'http://127.0.0.1:43981/directory.csv', format: 'csv' }, maxRows: 5, retrieveWebsites: true, maxPagesPerSite: 1, minRequestIntervalMs: 0, maxRetrievalSeconds: 20 } }, {}, cappedFetch, { MP_PRIVATE_PILOT: '1' });
    expect(cappedFetch.calls.some((url) => url.endsWith('/contact'))).toBe(false);
    expect(capped.candidates[0].websiteRetrievalStatus).toBe('retrieved');
  });

  test('public live capability remains server-gated until exact activation and territory approval', () => {
    const old = process.env.MP_PRIVATE_PILOT;
    process.env.MP_PRIVATE_PILOT = '0';
    const oldLiveSwitch = process.env.MP_LIVE_DISCOVERY_ENABLED;
    delete process.env.MP_LIVE_DISCOVERY_ENABLED;
    const config = baseConfig('https://directory.example/feed.csv');
    expect(prospect.validateProspectDiscoverySetup(config, { privatePilot: false }).join(' ')).toMatch(/separate explicit operator activation/);
    const partial = { ...config, liveActivation: { enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: false } };
    expect(prospect.validateProspectDiscoverySetup(partial, { privatePilot: false }).join(' ')).toMatch(/territory/);
    const activated = { ...config, liveActivation: { enabled: true, attestation: prospect.LIVE_ACTIVATION_PHRASE, territoryApproved: true } };
    expect(prospect.validateProspectDiscoverySetup(activated, { privatePilot: false }).join(' ')).toMatch(/MP_LIVE_DISCOVERY_ENABLED/);
    expect(prospect.liveRetrievalAuthorized(activated)).toBe(false);
    process.env.MP_LIVE_DISCOVERY_ENABLED = '1';
    expect(prospect.validateProspectDiscoverySetup(activated, { privatePilot: false })).toEqual([]);
    expect(prospect.liveRetrievalAuthorized(activated)).toBe(true);
    expect(prospect.liveRetrievalAuthorized({ ...activated, approvedSources: [] })).toBe(false);
    expect(prospect.liveRetrievalAuthorized({ ...activated, approvedSources: [{ ...activated.approvedSources[0], permissionConfirmed: false }] })).toBe(false);
    process.env.MP_PRIVATE_PILOT = old;
    if (oldLiveSwitch === undefined) delete process.env.MP_LIVE_DISCOVERY_ENABLED; else process.env.MP_LIVE_DISCOVERY_ENABLED = oldLiveSwitch;
  });

  test('preview returns a daily ranked shortlist with observation hypothesis confidence impact fit question and one action', async () => {
    const config = baseConfig('', {
      retrieveWebsites: false,
      approvedSources: [{ id: 'manual', label: 'Manual rows', type: 'manual-csv', format: 'csv', inlineContent: 'name,industry,servicearea,website,email,referralpartner,fact,observedat\nHarborlight Rehab,Professional Services,Demo County,,owner@harborlight.example,Demo Partner,The referral partner says the owner wants more consultation requests.,2026-02-02\nNorthstar Books,Retail,Demo County,northstarbooks.example,owner@northstarbooks.example,,The directory lists events but no supported opportunity.,2026-02-02', enabled: true, permissionConfirmed: true, operatorApproved: true, retrieveWebsites: false }],
    });
    const preview = await prospect.previewProspectDiscovery({ organizations: [], contacts: [], evidence: [], activities: [], suppressions: [], importBatches: [], setup: {}, paused: false }, { config }, NOW);
    expect(preview.shortlist).toBeTruthy();
    expect(preview.shortlist.rows.length).toBe(2);
    const warm = preview.shortlist.rows.find((row) => row.name === 'Harborlight Rehab');
    expect(warm).toMatchObject({ verifiedObservation: expect.any(String), hypothesis: expect.any(String), confidence: expect.any(String), missingInformation: expect.any(Array), businessImpact: expect.any(String), serviceFit: expect.any(String), ownerQuestion: expect.any(String), oneRecommendedAction: expect.any(String) });
    expect(warm.oneRecommendedAction).toMatch(/warm introduction/i);
    expect(warm.verifiedObservation).not.toMatch(/lost revenue|lost sales/i);
    expect(preview.shortlist.rows[0].name).toBe('Harborlight Rehab');
    expect(preview.aiInference.deterministicFallback).toBe(true);
  });

  test('workspace daily shortlist keeps requested reviews first after import', () => {
    const state = seedDemoState();
    const shortlist = prospect.workspaceDailyShortlist(state, NOW);
    expect(shortlist.rows.length).toBeGreaterThan(0);
    expect(shortlist.rows[0].nextActionKey).toBe('prepare-requested-review');
    expect(shortlist.rows[0].qualificationStatus).toBe('unverified-research-only');
    expect(shortlist.rows[0].oneRecommendedAction).not.toMatch(/cold|send automatically/i);
    expect(shortlist.disclaimer).toMatch(/not establish verified need/i);
  });

  test('request throttling applies to every retrieval request', async () => {
    const fetchImpl = jest.fn(() => response('ok', 200, 'text/plain'));
    const throttleState = { minIntervalMs: 20, lastRequestAt: 0 };
    const started = Date.now();
    await core.fetchBoundedUntrusted('http://127.0.0.1:43981/one.txt', { fetchImpl, privatePilot: true, throttleState, maxRedirects: 0 });
    await core.fetchBoundedUntrusted('http://127.0.0.1:43981/two.txt', { fetchImpl, privatePilot: true, throttleState, maxRedirects: 0 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(18);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('website research stops follow-up pages when the time budget is exhausted', async () => {
    const padding = 'Useful service detail. '.repeat(100);
    let now = 1000000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const fetchImpl = jest.fn((url) => {
      now += 6000;
      const pathname = new URL(String(url)).pathname;
      if (pathname === '/robots.txt') return response('User-agent: *\nDisallow:', 200, 'text/plain');
      if (pathname === '/home') return response(`<p>${padding}</p><a href="/contact">Contact</a>`, 200, 'text/html');
      return response(`<p>${padding}</p><a>Request a call</a>`, 200, 'text/html');
    });
    try {
      const evidence = await researchWebsite('http://127.0.0.1:43981/home', { MP_PRIVATE_PILOT: '1' }, fetchImpl, { maxPagesPerSite: 3, maxRetrievalSeconds: 5, throttleState: { minIntervalMs: 0, lastRequestAt: 0 } });
      expect(evidence.pageCount).toBe(1);
      expect(evidence.followUpErrors.join(' ')).toMatch(/time budget/);
      expect(fetchImpl.mock.calls.some(([url]) => String(url).endsWith('/contact'))).toBe(false);
    } finally {
      Date.now.mockRestore();
    }
  });

  test('local Qwen enrichment uses validated IDs or falls back without invented prose', async () => {
    const inline = 'name,industry,servicearea,website,email,fact,observedat\nNorthstar Books,Retail,Demo County,northstarbooks.example,owner@northstarbooks.example,The directory lists events but no supported opportunity.,2026-02-02';
    const config = baseConfig('', {
      retrieveWebsites: false,
      approvedSources: [{ id: 'manual', label: 'Manual rows', type: 'manual-csv', format: 'csv', inlineContent: inline, enabled: true, permissionConfirmed: true, operatorApproved: true, retrieveWebsites: false }],
    });
    const workspace = { organizations: [], contacts: [], evidence: [], activities: [], suppressions: [], importBatches: [], setup: {}, paused: false };
    const first = await prospect.previewProspectDiscovery(workspace, { config }, NOW);
    expect(first.enrichmentJob).toBeTruthy();
    const rowKey = first.shortlist.rows[0].key;
    const validOutput = JSON.stringify({ selectedRowId: rowKey, actionId: first.shortlist.rows[0].nextActionKey, supportingEvidenceIds: [`${rowKey}:e1`] });
    createQueueAccess().mutate((store) => {
      const job = store.jobs.find((item) => item.id === first.enrichmentJob.id);
      job.status = 'succeeded';
      job.result = { content: [{ type: 'text', text: validOutput }] };
      job.model = 'qwen2.5:7b-instruct';
    });
    const enriched = await prospect.previewProspectDiscovery(workspace, { config }, NOW);
    expect(enriched.shortlist.rows[0].modelContribution.used).toBe(true);
    expect(enriched.shortlist.rows[0].modelContribution.note).toMatch(/did not invent evidence/);
    expect(enriched.shortlist.aiInference.status).toBe('validated');
    expect(enriched.shortlist.aiInference.externalInference).toBe(false);
  });

  test('invalid local enrichment selections are rejected distinctly from deterministic fallback', async () => {
    const inline = 'name,industry,servicearea,website,email,fact,observedat\nNorthstar Books,Retail,Demo County,northstarbooks.example,owner@northstarbooks.example,The directory lists events but no supported opportunity.,2026-02-02';
    const config = baseConfig('', {
      retrieveWebsites: false,
      approvedSources: [{ id: 'manual', label: 'Manual rows', type: 'manual-csv', format: 'csv', inlineContent: inline, enabled: true, permissionConfirmed: true, operatorApproved: true, retrieveWebsites: false }],
    });
    const workspace = { organizations: [], contacts: [], evidence: [], activities: [], suppressions: [], importBatches: [], setup: {}, paused: false };
    const first = await prospect.previewProspectDiscovery(workspace, { config }, NOW);
    createQueueAccess().mutate((store) => {
      const job = store.jobs.find((item) => item.id === first.enrichmentJob.id);
      job.status = 'succeeded';
      job.result = { content: [{ type: 'text', text: JSON.stringify({ selectedRowId: 'invented-business', actionId: 'send-email', supportingEvidenceIds: ['invented-evidence'] }) }] };
      job.model = 'qwen2.5:7b-instruct';
    });
    const rejected = await prospect.previewProspectDiscovery(workspace, { config }, NOW);
    expect(rejected.shortlist.aiInference.status).toBe('invalid');
    expect(rejected.shortlist.aiInference.rejectionReason).toMatch(/unknown shortlist row/);
    expect(rejected.shortlist.rows[0].modelContribution.used).toBe(false);
    expect(rejected.shortlist.rows[0].deterministicFallback).toBe(true);
  });

  test('bookstore text does not false-positive as a customer booking action', () => {
    const evidence = core.extractWebsiteEvidence('<html><body><p>Northstar Books is a bookstore with events and reading hours.</p></body></html>', 'http://127.0.0.1:43981/northstar', NOW);
    expect(evidence.facts.map((item) => item.fact).join(' ')).toMatch(/No clear customer action/);
    expect(evidence.facts.map((item) => item.fact).join(' ')).not.toMatch(/includes a customer action/);
  });

  test('retrieved assessments do not claim URLs were unvisited or treat missing action as a strength', () => {
    const state = seedDemoState();
    const org = { id: 'riverbend-m44', name: 'Riverbend Fixture Plumbing', industry: 'Home Services', branch: 'Main', serviceArea: 'Demo County', domain: 'riverbend.example', status: 'new', createdAt: NOW, updatedAt: NOW };
    state.organizations.unshift(org);
    state.evidence.push(
      { id: 'ev-home-gap', organizationId: org.id, fact: 'No clear customer action was found in the retrieved public text.', implication: 'Missing action text is an evidence limit, not proof of a business problem.', sourceUrl: 'http://127.0.0.1:43981/home', observedAt: NOW, extractionStatus: 'observed', retrievalStatus: 'retrieved' },
      { id: 'ev-contact-action', organizationId: org.id, fact: 'The retrieved page includes a customer action below several long sections.', implication: 'A ready customer may not notice the next step quickly; no sales loss is claimed.', sourceUrl: 'http://127.0.0.1:43981/contact', observedAt: NOW, extractionStatus: 'observed', retrievalStatus: 'retrieved' },
    );
    const review = complimentaryReview(state, org);
    const text = review.sections.join('\n');
    expect(text).not.toMatch(/Demo URLs were not visited or retrieved/);
    const strengths = text.match(/What is already clear[\s\S]*?(?=What needs attention|Evidence limits|$)/i)?.[0] || '';
    expect(strengths).not.toMatch(/No clear customer action/);
    expect(text).not.toMatch(/No clear customer action was found in the retrieved public text\.[\s\S]{0,500}No clear customer action was found in the retrieved public text/);
  });

  test('daily priority titles disambiguate same-name branches', () => {
    const state = seedDemoState();
    state.organizations.unshift(
      { id: 'solid-main', name: 'Solid Rock Contracting', industry: 'Home Services', branch: 'Main', serviceArea: 'Demo County', domain: 'solid.example', status: 'new', createdAt: NOW, updatedAt: NOW },
      { id: 'solid-east', name: 'Solid Rock Contracting', industry: 'Home Services', branch: 'East Branch', serviceArea: 'Demo County', domain: 'solideast.example', status: 'new', createdAt: NOW, updatedAt: NOW },
    );
    const titles = dailyPriorities(state, NOW).map((item) => item.title).join(' ');
    expect(titles).not.toMatch(/Collect evidence for Solid Rock Contracting(?! —)/);
  });

  test('shortlist leads with decisive supported follow-up evidence before homepage negative evidence', () => {
    const shortlist = prospect.workspaceDailyShortlist({
      organizations: [{ id: 'riverbend-m44', name: 'Riverbend Fixture Plumbing', industry: 'Home Services', branch: 'Main', serviceArea: 'Demo County', domain: 'riverbend.example', status: 'new', researchPriorityScore: 80, createdAt: NOW, updatedAt: NOW }],
      contacts: [], drafts: [], evidence: [
        { id: 'ev-home-gap', organizationId: 'riverbend-m44', fact: 'No clear customer action was found in the retrieved public text.', sourceUrl: 'http://127.0.0.1:43981/home', observedAt: NOW, extractionStatus: 'observed', retrievalStatus: 'retrieved' },
        { id: 'ev-contact-action', organizationId: 'riverbend-m44', fact: 'The retrieved page includes a customer action below several long sections.', implication: 'A ready customer may not notice the next step quickly; no sales loss is claimed.', sourceUrl: 'http://127.0.0.1:43981/contact', observedAt: NOW, extractionStatus: 'observed', retrievalStatus: 'retrieved' },
      ], activities: [], suppressions: [], importBatches: [], setup: {}, paused: false,
    }, NOW);
    expect(shortlist.rows[0].verifiedObservation).toMatch(/includes a customer action below several long sections/);
    expect(shortlist.rows[0].sourceUrl).toMatch(/\/contact/);
  });

  test('workspace pause shows deterministic shortlist without enqueueing local enrichment work', () => {
    const workspace = seedDemoState();
    workspace.paused = true;
    const before = createQueueAccess().read().jobs.length;
    const shortlist = prospect.workspaceDailyShortlist(workspace, NOW);
    const after = createQueueAccess().read().jobs.length;
    expect(shortlist.rows.length).toBeGreaterThan(0);
    expect(shortlist.aiInference).toMatchObject({ status: 'paused', attempted: false, executed: false, deterministicFallback: true, externalInference: false, paidApi: false });
    expect(after).toBe(before);
  });

  test('offline shortlist enrichment does not reuse a mismatched active job as evidence changes', () => {
    const makeRow = (key, fact) => ({
      key, name: `Fixture ${key}`, industry: 'Retail', researchPriorityScore: 50, nextActionKey: 'collect-evidence', nextStep: 'Collect evidence before any sales or outreach decision.', evidenceGate: 'missing', evidence: [{ fact, sourceUrl: 'http://127.0.0.1:43981/source', observedAt: NOW, extractionStatus: 'observed' }],
    });
    const first = prospect.resolveProspectShortlist([makeRow('one', 'First fixture observation.')], NOW);
    const second = prospect.resolveProspectShortlist([makeRow('two', 'Second fixture observation.')], NOW);
    const queue = createQueueAccess().read();
    const active = queue.jobs.filter((job) => job.type === 'prospect-shortlist-enrichment' && ['queued', 'leased'].includes(job.status));
    expect(first.enrichmentJob.status).toBe('queued');
    expect(second.enrichmentJob.status).toBe('queued');
    expect(second.enrichmentJob.id).not.toBe(first.enrichmentJob.id);
    expect(second.enrichmentJob.duplicate).toBe(false);
    expect(active).toHaveLength(2);
  });

  test('import preserves page-specific missing information instead of copying homepage gaps to contact evidence', () => {
    const workspace = seedDemoState();
    const config = baseConfig('http://127.0.0.1:43981/directory.csv');
    const candidate = {
      key: 'riverbend-page-gaps', name: 'Riverbend Fixture Plumbing', industry: 'Home Services', branch: 'Main', serviceArea: 'Demo County', website: 'http://127.0.0.1:43981/riverbend-home', sourceUrl: 'http://127.0.0.1:43981/directory.csv', observedAt: NOW,
      missingInfo: ['No clear customer action was found in the retrieved text.'],
      evidence: [
        { kind: 'customer-path', fact: 'No clear customer action was found in the retrieved public text.', sourceUrl: 'http://127.0.0.1:43981/riverbend-home', observedAt: NOW, extractionStatus: 'observed', retrievalStatus: 'retrieved', pageMissingInfo: ['No clear customer action was found in the retrieved text.'] },
        { kind: 'customer-path', fact: 'The retrieved page includes a customer action below several long sections.', implication: 'A ready customer may not notice the next step quickly; no sales loss is claimed.', sourceUrl: 'http://127.0.0.1:43981/contact', observedAt: NOW, extractionStatus: 'observed', retrievalStatus: 'retrieved', pageMissingInfo: [] },
      ],
    };
    const result = prospect.importApprovedProspects(workspace, { config, candidates: [candidate], keys: ['riverbend-page-gaps'] }, NOW);
    expect(result.imported).toHaveLength(1);
    const importedEvidence = workspace.evidence.filter((item) => item.organizationId === result.imported[0].organizationId);
    const contactEvidence = importedEvidence.find((item) => /\/contact/.test(item.sourceUrl));
    expect(contactEvidence.gaps).not.toMatch(/No clear customer action was found/);
    expect(contactEvidence.gaps).toMatch(/retrieved text is untrusted/);
    const homeEvidence = importedEvidence.find((item) => /riverbend-home/.test(item.sourceUrl));
    expect(homeEvidence.gaps).toMatch(/No clear customer action was found/);
  });

  test('research link extraction ignores login form and offsite links', () => {
    const links = core.extractSameOriginResearchLinks('<a href="/contact">Contact</a><a href="/login">Login</a><a href="https://other.example/contact">Offsite</a><form action="/submit"></form>', 'http://127.0.0.1:43981/home', 5);
    expect(links).toEqual(['http://127.0.0.1:43981/contact']);
  });

  test('fictional .example websites are skipped up front without queueing retry jobs', async () => {
    const state = seedDemoState();
    const inline = 'name,industry,servicearea,website,email,fact,observedat\nKeystone Detail Services,Handyman,Allentown PA,https://keystone-detail.example,owner@keystone-detail.example,Manual observation only.,2026-12-30';
    const config = {
      enabled: true,
      operatorApproved: true,
      targetIndustries: ['Handyman'],
      serviceArea: 'Allentown PA',
      retrieveWebsites: true,
      maxRowsPerSource: 3,
      approvedSources: [{ id: 'manual', label: 'Manual rows', type: 'manual-csv', format: 'csv', inlineContent: inline, enabled: true, permissionConfirmed: true, operatorApproved: true, retrieveWebsites: true }],
    };
    const preview = await prospect.previewProspectDiscovery(state, { config }, NOW);
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0].websiteRetrievalStatus).toBe('skipped-demo-domain');
    expect(preview.rows[0].missingInfo.join(' ')).toMatch(/not retrieved in the private pilot/);
    expect(preview.queuedJobs).toHaveLength(0);
    expect(createQueueAccess().read().jobs.filter((job) => job.type === "prospect-website-evidence")).toHaveLength(0);
  });

  test('fixture extraction identifies service qualification, after-hours intake and quote-path evidence without inventing visibility problems', () => {
    const { fixtureSites } = require('../server/demoFixtures');
    const base = 'http://127.0.0.1:3001';
    const pages = fixtureSites(base);
    const keystone = core.extractWebsiteEvidence(pages['keystone/contact'], `${base}/keystone/contact`, NOW);
    expect(keystone.facts.map((item) => item.fact).join(' ')).toMatch(/does not ask service type or qualification questions/);
    expect(keystone.facts.map((item) => item.fact).join(' ')).not.toMatch(/below several long sections/);
    const steady = core.extractWebsiteEvidence(pages['steady/contact'], `${base}/steady/contact`, NOW);
    expect(steady.facts.map((item) => item.fact).join(' ')).toMatch(/no clearly visible after-hours intake/);
    const smallFix = core.extractWebsiteEvidence(pages['smallfix/contact'], `${base}/smallfix/contact`, NOW);
    expect(smallFix.facts.map((item) => item.fact).join(' ')).toMatch(/separate quote paths for repairs and remodels are not clearly visible/);
  });

});
