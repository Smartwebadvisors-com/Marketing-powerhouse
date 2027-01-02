import {
  complimentaryReview,
  validateBgaClientRecord,
  estimateFunnelMetrics,
  contributionSummary,
  comprehensiveAssessment,
  buildBgaHandoff,
  buildBgaClientRecord,
  exportCsv,
  findDuplicateGroups,
  isSuppressed,
  normalizeDomain,
  normalizeEmail,
  normalizePhone,
  mergeWorkspaceStates,
  parseCsv,
  recommendedNext,
  scoreOrganization,
  seedDemoState,
  workspaceFitsServerLimit,
  workspaceSizeBytes,
  clientTextRepeat,
  dedupeGeneratedClientDocument,
  estimateComplimentaryCapacity,
  normalizeClientDocument,
} from './bizdevLogic';

function sparseM30State() {
  const state = seedDemoState();
  state.evidence = state.evidence.filter((item) => !/ev_(inbound_(volume|hours|afterwork)|solid_(funnel|calls))/.test(item.id));
  return state;
}


test('legacy generated form-field owner question is qualified only at the exact legacy wording', () => {
  const legacy = normalizeClientDocument({ title: 'Legacy', type: 'complimentary', preparedFor: 'Fixture', blocks: [
    { kind: 'bullet', text: 'Owner question: Which form fields do homeowners complete before deciding to call?' },
    { kind: 'bullet', text: 'Owner question: Which form fields do visitors complete before calling?' },
  ] });
  expect(legacy.blocks[0].text).toBe('Owner question: If a form exists, which fields do homeowners complete?');
  expect(legacy.blocks[1].text).toBe('Owner question: Which form fields do visitors complete before calling?');
});

test('demo seed uses fictional example domains and puts inbound review first', () => {
  const state = seedDemoState();
  expect(state.organizations.length).toBeGreaterThanOrEqual(8);
  expect(state.organizations.every((org) => org.domain.endsWith('.example'))).toBe(true);
  const inbound = state.organizations.find((org) => org.reviewRequested);
  expect(recommendedNext(state, inbound).step).toMatch(/complimentary review/i);
  expect(state.mode).toBe('demo');
});

test('normalizes domains email and phone without merging branches', () => {
  expect(normalizeDomain('https://WWW.Example.COM/path?q=1')).toBe('example.com');
  expect(normalizeEmail(' Owner@Example.COM ')).toBe('owner@example.com');
  expect(normalizePhone('1 (555) 010-2233')).toBe('5550102233');
  const state = seedDemoState();
  const groups = findDuplicateGroups(state);
  expect(groups.some((group) => group.type === 'shared-domain')).toBe(true);
  expect(groups.some((group) => group.note.includes('never auto-merge'))).toBe(true);
});

test('transparent score gives no unsupported points for missing evidence', () => {
  const state = seedDemoState();
  const missing = state.organizations.find((org) => org.id === 'quietmissingevidence');
  const score = scoreOrganization(state, missing);
  expect(score.components.find((c) => c.key === 'observedOpportunity').points).toBe(0);
  expect(score.components.find((c) => c.key === 'freshnessConfidence').points).toBe(0);
  expect(score.components.every((c) => c.reason && ['zero', 'half', 'full'].includes(c.anchor))).toBe(true);
});

test('suppression blocks sending regardless of score and survives state recalculation', () => {
  const state = seedDemoState();
  const opted = state.organizations.find((org) => org.id === 'mapleoptout');
  expect(isSuppressed(state, opted)).toBe(true);
  expect(scoreOrganization(state, opted).blocked).toBe(true);
  expect(recommendedNext(state, opted).step).toMatch(/do not contact/i);
});

test('csv parser preserves utf8 and export defuses spreadsheet formulas', () => {
  const parsed = parseCsv('\uFEFFname,email\nCafé Démo,owner@café.example\n');
  expect(parsed.records[0].raw.name).toBe('Café Démo');
  const state = seedDemoState();
  state.organizations[0].name = '=HYPERLINK("https://bad.example")';
  expect(exportCsv(state)).toContain("'=HYPERLINK");
});

test('complimentary review cites evidence and avoids unsupported loss claims', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const review = complimentaryReview(state, org);
  expect(review.title).toContain(org.name);
  expect(review.sections.join('\n')).toMatch(/What we reviewed/);
  expect(review.sections.join('\n')).toMatch(/cannot show lost sales/i);
});

test('csv import preserves plus-prefixed email addresses while export still defuses formulas', () => {
  const parsed = parseCsv('name,email\nPlus Co,+owner@plus.example\n');
  expect(parsed.records[0].raw.email).toBe('+owner@plus.example');
});

test('phone-only suppression blocks drafting and scoring', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const contact = state.contacts.find((item) => item.organizationId === org.id);
  contact.email = '';
  contact.phone = '5550101';
  state.suppressions.push({ id: 'sup_phone', phone: '5550101', reason: 'never-contact', createdAt: new Date().toISOString() });
  expect(isSuppressed(state, org)).toBe(true);
  expect(scoreOrganization(state, org).blocked).toBe(true);
});

test('workspace sync merge keeps offline additions, newer edits and suppressions', () => {
  const server = seedDemoState();
  server.organizations = server.organizations.slice(0, 1);
  server.contacts = [];
  server.suppressions = [];
  server.updatedAt = '2026-01-01T00:00:00.000Z';
  const local = seedDemoState();
  const kept = server.organizations[0];
  local.organizations = [{ ...kept, status: 'rejected', updatedAt: '2026-01-02T00:00:00.000Z' }, { id: 'offline-new', name: 'Offline Prospect', domain: 'offline.example', createdAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }];
  local.suppressions = [{ id: 'offline-sup', email: 'offline@example.com', createdAt: '2026-01-02T00:00:00.000Z' }];
  local.updatedAt = '2026-01-02T00:00:00.000Z';
  server.prospectDiscoveryConfig = { serviceArea: 'Allentown, PA', enabled: true };
  local.prospectDiscoveryConfig = { serviceArea: 'fictional example', enabled: false };
  const merged = mergeWorkspaceStates(server, local);
  expect(merged.prospectDiscoveryConfig.serviceArea).toBe('Allentown, PA');
  expect(merged.organizations.some((org) => org.id === 'offline-new')).toBe(true);
  expect(merged.organizations.find((org) => org.id === kept.id).status).toBe('rejected');
  expect(merged.suppressions.some((sup) => sup.id === 'offline-sup')).toBe(true);
});

test('workspace size guard rejects imports too large for durable server persistence', () => {
  const small = seedDemoState();
  expect(workspaceFitsServerLimit(small)).toBe(true);
  const large = { organizations: [{ id: 'x'.repeat(20 * 1024 * 1024) }] };
  expect(workspaceSizeBytes(large)).toBeGreaterThan(20 * 1024 * 1024);
  expect(workspaceFitsServerLimit(large)).toBe(false);
});

test('fresh offline demo cache does not replace approved server settings or pause state', () => {
  const server = seedDemoState();
  server.mode = 'manual';
  server.paused = true;
  server.setup = { ...server.setup, territory: 'Approved County', connectionStatus: 'Connected' };
  server.setupComplete = true;
  server.updatedAt = '2026-01-01T00:00:00.000Z';
  const untouchedOfflineDemo = seedDemoState();
  untouchedOfflineDemo.updatedAt = '2027-01-01T00:00:00.000Z';
  const merged = mergeWorkspaceStates(server, untouchedOfflineDemo);
  expect(merged.paused).toBe(true);
  expect(merged.setup.territory).toBe('Approved County');
  expect(merged.mode).toBe('manual');
});

test('fresh offline demo copies do not replace edited server prospects or drafts', () => {
  const server = seedDemoState();
  server.mode = 'manual';
  server.organizations[0] = { ...server.organizations[0], status: 'rejected', updatedAt: '2026-01-01T00:00:00.000Z' };
  server.drafts[0] = { ...server.drafts[0], body: 'Larry’s edited copy', updatedAt: '2026-01-01T00:00:00.000Z' };
  const untouchedOfflineDemo = seedDemoState();
  untouchedOfflineDemo.updatedAt = '2027-01-01T00:00:00.000Z';
  const merged = mergeWorkspaceStates(server, untouchedOfflineDemo);
  expect(merged.organizations.find((org) => org.id === server.organizations[0].id).status).toBe('rejected');
  expect(merged.drafts.find((draft) => draft.id === server.drafts[0].id).body).toBe('Larry’s edited copy');
});

test('offline-approved setup wins first sync to an uninitialized server', () => {
  const server = seedDemoState();
  server.setup = { ...server.setup, territory: '', industries: [], desiredCustomer: '', service: '' };
  server.setupComplete = false;
  server.mode = 'demo';
  const local = seedDemoState();
  local.setup = { ...local.setup, territory: 'Approved County' };
  local.setupComplete = true;
  local.mode = 'manual';
  local.setupUpdatedAt = '2026-01-03T00:00:00.000Z';
  const merged = mergeWorkspaceStates(server, local);
  expect(merged.setup.territory).toBe('Approved County');
  expect(merged.setupComplete).toBe(true);
  expect(merged.mode).toBe('manual');
});

test('newer cleared territory carries incomplete setup state through sync', () => {
  const server = seedDemoState();
  server.setup = { ...server.setup, territory: 'Approved County' };
  server.setupComplete = true;
  server.mode = 'manual';
  server.setupUpdatedAt = '2026-01-01T00:00:00.000Z';
  const local = seedDemoState();
  local.setup = { ...local.setup, territory: '' };
  local.setupComplete = false;
  local.mode = 'demo';
  local.setupUpdatedAt = '2026-01-02T00:00:00.000Z';
  const merged = mergeWorkspaceStates(server, local);
  expect(merged.setup.territory).toBe('');
  expect(merged.setupComplete).toBe(false);
  expect(merged.mode).toBe('demo');
});

test('conflict merge keeps newest assessments first and newer local content', () => {
  const server = seedDemoState();
  const local = seedDemoState();
  server.assessments = [{ id: 'older', organizationId: 'solidrockcontracting', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', content: { sections: ['server older'] } }];
  local.assessments = [
    { id: 'newer', organizationId: 'solidrockcontracting', createdAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', content: { sections: ['local newer edit'] } },
    ...server.assessments,
  ];
  const merged = mergeWorkspaceStates(server, local);
  expect(merged.assessments[0].id).toBe('newer');
  expect(merged.assessments[0].content.sections[0]).toBe('local newer edit');
});

test('older cached demo records missing additive display fields remain canonical', () => {
  const server = seedDemoState();
  const local = seedDemoState();
  const serverInbound = server.organizations.find((item) => item.id === 'inboundreviewrequest');
  const localInbound = local.organizations.find((item) => item.id === 'inboundreviewrequest');
  serverInbound.status = 'rejected';
  serverInbound.updatedAt = '2026-01-01T00:00:00.000Z';
  delete localInbound.requestedService;
  localInbound.updatedAt = '2026-01-03T00:00:00.000Z';
  local.updatedAt = '2026-01-03T00:00:00.000Z';
  const merged = mergeWorkspaceStates(server, local);
  expect(merged.organizations.find((item) => item.id === 'inboundreviewrequest').status).toBe('rejected');
});

test('newer explicit resume wins over an older paused copy', () => {
  const server = seedDemoState();
  server.paused = true;
  server.pausedAt = '2026-01-01T00:00:00.000Z';
  const local = seedDemoState();
  local.paused = false;
  local.pausedAt = '2026-01-02T00:00:00.000Z';
  const merged = mergeWorkspaceStates(server, local);
  expect(merged.paused).toBe(false);
  expect(merged.pausedAt).toBe(local.pausedAt);
});

test('inbound review request is intent only and setup assumptions stay unconfirmed', () => {
  const state = sparseM30State();
  const org = state.organizations.find((item) => item.id === 'inboundreviewrequest');
  const review = complimentaryReview(state, org);
  expect(review.strengths).toHaveLength(0);
  expect(review.opportunities).toHaveLength(0);
  expect(review.action.title).toMatch(/confirm the decision/i);
  expect(review.questions.join(' ')).toMatch(/what decision should this review help/i);
  expect(review.sections.join('\n')).toMatch(/interest only/i);
  expect(review.sections.join('\n')).not.toMatch(/what already works: the owner asked/i);
  const score = scoreOrganization(state, org);
  expect(score.total).toBe(50);
  expect(score.components.find((c) => c.key === 'serviceFit').reason).toMatch(/demo or unconfirmed/i);
  expect(score.components.find((c) => c.key === 'observedOpportunity').points).toBe(0);
  expect(review.sections.join('\n')).toMatch(/Thank you for requesting/);
  expect(review.sections.join('\n')).toMatch(/Please share one recent inquiry and your first reply/);
  expect(review.sections.join('\n')).toMatch(/One example can guide a test, but it cannot establish a pattern/);
  expect(estimateComplimentaryCapacity(review.clientDocument).exceedsCapacity).toBe(false);
  expect(review.sections.join('\n')).not.toMatch(/What already works: Unavailable/);
  expect(review.sections.join('\n')).not.toMatch(/checked/i);
  expect(review.sections.join('\n')).toMatch(/fictional sample URL recorded .*not visited or retrieved/i);
});

test('owner-reported booking difficulty asks for evidence instead of recommending the fix', () => {
  const state = seedDemoState();
  const org = { ...state.organizations[0], id: 'owner-report-only', name: 'Owner Report Only Co' };
  state.organizations.push(org);
  state.evidence.push({ id: 'ev_owner_report', organizationId: org.id, sourceUrl: 'inbound-form', retrievedAt: new Date().toISOString(), observedAt: new Date().toISOString(), fact: 'The owner says the booking form is hard to find.', implication: 'This is owner-reported context, not independent evidence.', ownerQuestion: 'Can you share the page or a screenshot?', extractionStatus: 'owner-reported', confidence: 'medium', gaps: 'Not independently verified.' });
  const review = complimentaryReview(state, org);
  expect(review.opportunities).toHaveLength(0);
  expect(review.action.title).toMatch(/confirm the decision|collect missing evidence/i);
  expect(review.sections.join('\n')).not.toMatch(/move the.*booking form/i);
});

test('solid rock evidence separates explanation strength from buried estimate opportunity', () => {
  const state = sparseM30State();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const review = complimentaryReview(state, org);
  expect(review.strengths[0].text).toMatch(/clearly explains remodeling services/i);
  expect(review.opportunities[0].observation).toMatch(/contact step is below several long sections/i);
  expect(review.opportunities[0].observation).not.toMatch(/the the/i);
  expect(review.action.description).toMatch(/Request a Remodeling Estimate/i);
  expect(review.action.description).toMatch(/near the top/i);
  expect(review.action.measure).toMatch(/30 days/i);
  expect(review.action.hypotheses.join(' ')).toMatch(/project type, location and timeline/i);
  expect(review.action.hypotheses.join(' ')).toMatch(/inquiry to appointment to estimate to job won/i);
  expect(review.questions.join(' ')).toMatch(/profitable/i);
  expect(review.questions.join(' ')).toMatch(/spare capacity/i);
  const score = scoreOrganization(state, org);
  expect(score.total).toBe(80);
  expect(score.components.find((c) => c.key === 'observedOpportunity').points).toBe(30);
  expect(score.evidenceSufficiency).toBe('supported-opportunity');
  expect(review.questions).toHaveLength(5);
  expect([...review.questions, ...review.opportunities.map((item) => item.ownerQuestion || '')].join(' ')).not.toMatch(/Which jobs would you like more of this season/i);
  expect(review.sections.join('\n')).not.toMatch(/What to try or confirm/i);
  expect(review.sections.join('\n')).not.toMatch(/checked/i);
  expect(findDuplicateGroups(state).some((group) => group.organizationIds.includes('solidrockcontracting-east'))).toBe(true);
});

test('paid funnel separates open estimates from decisions and zero denominators are unavailable', () => {
  const rows = [
    ...Array.from({ length: 3 }, (_, i) => ({ id: `w${i}`, qualified: true, estimateIssued: true, outcome: 'won' })),
    ...Array.from({ length: 2 }, (_, i) => ({ id: `l${i}`, qualified: true, estimateIssued: true, outcome: 'lost' })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: `o${i}`, qualified: true, estimateIssued: true, outcome: 'open' })),
  ];
  const metrics = estimateFunnelMetrics(rows);
  expect(metrics.winRate).toBe(0.6);
  expect(metrics.open).toBe(5);
  expect(estimateFunnelMetrics([{ outcome: 'open', estimateIssued: true }]).winRate).toBeNull();
  expect(estimateFunnelMetrics([{ outcome: 'open', estimateIssued: true }]).winRateLabel).toMatch(/unavailable/);
});

test('missing costs prevent profit claims and confirmed paid scope produces a 30/60/90 plan', () => {
  expect(contributionSummary([{ revenue: 1000 }, { revenue: 900, variableCost: 500 }]).status).toBe('unavailable');
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const assessment = comprehensiveAssessment(state, org, {
    scopeConfirmed: true,
    engagementConfirmed: true,
    goal: 'Decide whether to invest in more remodeling leads in the next 90 days',
    currency: 'USD',
    period: 'demo period',
    owner: 'Owner',
    inquiries: [
      { qualified: true, estimateIssued: true, outcome: 'won' },
      { qualified: true, estimateIssued: true, outcome: 'lost' },
      { qualified: true, estimateIssued: true, outcome: 'open' },
    ],
    jobs: [{ revenue: 1000, variableCost: 500 }],
  });
  expect(assessment.status).toBe('draft');
  expect(assessment.plan).toHaveLength(3);
  expect(assessment.funnel.winRate).toBe(0.5);
  expect(assessment.contribution.contributionPerJob).toBe(500);
  expect(assessment.sections.join(' ')).toMatch(/Days 1–30/);
  expect(assessment.sections.join(' ')).toMatch(/Owner: Owner/);
  expect(assessment.sections.join(' ')).toMatch(/Resources\/cost:/);
  expect(assessment.sections.join(' ')).toMatch(/Stop rule:/);
  expect(assessment.sections.join(' ')).not.toMatch(/net profit/i);
  expect(assessment.privateBriefing.engagementRecommendation).toBeTruthy();
  expect(assessment.sections.join(' ')).not.toContain(assessment.privateBriefing.engagementRecommendation);
});

test('paid assessment blocks before scope and engagement confirmation', () => {
  const state = seedDemoState();
  const org = state.organizations[0];
  const assessment = comprehensiveAssessment(state, org, { inquiries: [] });
  expect(assessment.status).toBe('blocked');
  expect(assessment.sections.join(' ')).toMatch(/must confirm scope and engagement/i);
});

test('schema-v2 handoff preserves nulls, source references and explicit manual status', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const handoff = buildBgaHandoff(state, org, complimentaryReview(state, org));
  expect(handoff.mode).toBe('manual');
  expect(handoff.validation.valid).toBe(true);
  expect(validateBgaClientRecord(handoff.record).valid).toBe(true);
  expect(handoff.record.schema_version).toBe(2);
  expect(handoff.record.profile.goal).toBeNull();
  expect(handoff.record.evidence[0].source).toBe(handoff.record.evidence[0].id);
  expect(handoff.prompt).toMatch(/do not send anything/i);
  expect(buildBgaClientRecord(state, org).extensions.prospect_organization_id).toBe(org.id);
});

test('unseen industry does not pad unsupported opportunities and evidence changes recommendations', () => {
  const state = seedDemoState();
  const org = { ...state.organizations[0], id: 'unseenindustry', name: 'Unseen Industry Co', industry: 'Education', evidence: [] };
  state.organizations.push(org);
  state.evidence.push({ id: 'ev_unseen', organizationId: org.id, sourceUrl: 'https://unseen.example', retrievedAt: new Date().toISOString(), observedAt: new Date().toISOString(), fact: 'The education page lists a visible phone number.', implication: 'A clear contact route is present.', ownerQuestion: 'Which programs need more inquiries?', extractionStatus: 'observed', confidence: 'high', gaps: '' });
  const before = complimentaryReview(state, org);
  expect(before.opportunities).toHaveLength(0);
  expect(before.sections.join('\n')).toMatch(/Opportunities: unavailable/);
  const unseenIndex = state.evidence.findIndex((item) => item.id === 'ev_unseen');
  state.evidence[unseenIndex] = { ...state.evidence[unseenIndex], fact: 'The education page explains programs but the contact step is below several long sections.' };
  const after = complimentaryReview(state, org);
  expect(after.opportunities).toHaveLength(1);
  expect(after.action.description).not.toBe(before.action.description);
  expect(after.action.description).toMatch(/near the top/i);
});

test('unavailable evidence is explicit and cannot become a client finding', () => {
  const state = seedDemoState();
  const org = { ...state.organizations[0], id: 'unavailable-source', name: 'Unavailable Source Co' };
  state.organizations.push(org);
  state.evidence.push({ id: 'ev_unavailable', organizationId: org.id, sourceUrl: 'https://blocked.example', retrievedAt: new Date().toISOString(), observedAt: new Date().toISOString(), fact: 'Public retrieval unavailable.', implication: 'Use manual evidence before drawing conclusions.', ownerQuestion: 'Can you provide the page text?', extractionStatus: 'unavailable', confidence: 'low', gaps: 'DNS resolution failed' });
  const review = complimentaryReview(state, org);
  expect(review.strengths).toHaveLength(0);
  expect(review.opportunities).toHaveLength(0);
  expect(review.sources[0].status).toBe('unavailable');
  expect(review.sections.join('\n')).toMatch(/unavailable until supported evidence/i);
});

test('evidence conflicts are surfaced without deciding which side is true', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  state.evidence.push({ id: 'ev_conflict', organizationId: org.id, fact: 'The contact button is not visible on the copied mobile page.', implication: 'This may contradict desktop evidence.', extractionStatus: 'observed', confidence: 'medium', sourceUrl: 'https://solidrock.example/mobile', observedAt: new Date().toISOString(), retrievedAt: new Date().toISOString() });
  const assessment = comprehensiveAssessment(state, org, { scopeConfirmed: true, engagementConfirmed: true, inquiries: [], jobs: [] });
  expect(assessment.conflicts.length).toBeGreaterThan(0);
  expect(assessment.sections.join(' ')).toMatch(/operator review required/i);
});

test('BGA handoff isolates evidence and client identifiers across organizations', () => {
  const state = seedDemoState();
  const solid = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const inbound = state.organizations.find((item) => item.id === 'inboundreviewrequest');
  const solidRecord = buildBgaClientRecord(state, solid);
  const inboundRecord = buildBgaClientRecord(state, inbound);
  expect(solidRecord.client_id).not.toBe(inboundRecord.client_id);
  expect(solidRecord.evidence.every((item) => item.id && item.source)).toBe(true);
  expect(JSON.stringify(solidRecord)).not.toContain(inbound.id);
  expect(JSON.stringify(inboundRecord)).not.toContain(solid.id);
});


test('paid fallback keeps every 30/60/90 row measurable and frames missing evidence as prevented decisions', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const paid = comprehensiveAssessment(state, org, { scopeConfirmed: true, engagementConfirmed: true, goal: 'Decide whether to increase qualified remodeling estimate inquiries', owner: 'Owner' });
  const text = paid.sections.join('\n');
  expect(text).toMatch(/Days 31–60:.*Measure: Record estimate outcomes and won\/lost decisions weekly/s);
  expect(text).not.toMatch(/Measure: unavailable — no decided estimates/);
  expect(text).toMatch(/Available capacity unknown — this prevents deciding whether more inquiries can be handled/);
  expect(text).toMatch(/Cash timing unknown — this prevents deciding whether expansion spending is affordable/);
  expect(text).toMatch(/prevents deciding whether lead investment is financially supported/);
  expect(text).toMatch(/Trade-off: focus owner time/);
});


test('generated document dedupe removes paraphrased repeats but preserves distinct evidence details', () => {
  expect(clientTextRepeat('Track inquiry to appointment, estimate and job won before crediting the page change.', 'Track inquiry to appointment to estimate to job won before attributing any result to the page change.')).toBe(true);
  expect(clientTextRepeat('Record source, service and qualified status for each inquiry.', 'Track inquiry to appointment to estimate to job won before attributing any result to the page change.')).toBe(false);
  expect(clientTextRepeat('Days 1–30: place the estimate action first. Owner: owner. Measure: compare qualified inquiries. Stop rule: pause if quality drops.', 'Days 31–60: place the estimate action first. Owner: owner. Measure: compare qualified inquiries. Stop rule: expand only after outcomes are recorded.')).toBe(false);
  expect(clientTextRepeat('The mobile estimate button is below the service details, so phone visitors may miss it.', 'The desktop estimate button is below the service details, so desktop visitors may miss it.')).toBe(false);
  expect(clientTextRepeat('If the owner owner tracks inquiry source and qualified status weekly, verify completion quality.', 'If the owner tracks inquiry source and qualified status weekly, verify completion quality.')).toBe(true);
  const state = sparseM30State();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const review = complimentaryReview(state, org);
  const duplicated = {
    ...review.clientDocument,
    blocks: [
      ...review.clientDocument.blocks,
      { kind: 'bullet', text: 'If the existing contact path uses a form, simplify inputs to project type, location and timeline, then verify whether qualified completion improves.' },
    ],
  };
  const deduped = dedupeGeneratedClientDocument(duplicated);
  expect(deduped.blocks.filter((block) => /simplify inputs to project type/.test(block.text))).toHaveLength(1);
  expect(deduped.blocks.some((block) => /Track inquiry/.test(block.text))).toBe(true);
  expect(deduped.blocks.some((block) => /Public information alone cannot show/.test(block.text))).toBe(true);
});

test('complimentary capacity estimate warns without deleting custom content', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const review = complimentaryReview(state, org);
  expect(estimateComplimentaryCapacity(review.clientDocument).exceedsCapacity).toBe(false);
  const edited = {
    ...review.clientDocument,
    blocks: [...review.clientDocument.blocks, { kind: 'paragraph', text: `Operator-added detail ${'x'.repeat(900)}` }],
  };
  const capacity = estimateComplimentaryCapacity(edited);
  expect(capacity.exceedsCapacity).toBe(true);
  expect(capacity.warning).toMatch(/Nothing was deleted/i);
  expect(edited.blocks.some((block) => /Operator-added detail/.test(block.text))).toBe(true);
});

test('M3 enriched inbound evidence deterministically tests availability without asking for supplied reply facts', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'inboundreviewrequest');
  const review = complimentaryReview(state, org);
  const text = review.sections.join('\n');
  expect(review.evidenceSynthesis).toMatchObject({ substantive: true });
  expect(review.evidenceSynthesis.best.type).toBe('scheduling-access-vs-channel-preference');
  expect(review.evidenceSynthesis.best.evidenceIds).toHaveLength(3);
  expect(review.evidenceSynthesis.timeWindows.join(' ')).toMatch(/last month/i);
  expect(text).toMatch(/10 of 12 inquiries/);
  expect(text).toMatch(/three requested after-work slots/);
  expect(text).toMatch(/test one clearly labeled after-work booking option/);
  expect(text).toMatch(/unique bookings per inquiry across web and phone/);
  expect(text).toMatch(/separate incremental bookings from channel shifts/);
  expect(text).not.toMatch(/Please share one recent inquiry and your first reply/);
  expect(text).not.toMatch(/whether a next step existed/i);
  expect(text).not.toMatch(/buying leads.*causality/i);
  expect(estimateComplimentaryCapacity(review.clientDocument).exceedsCapacity).toBe(false);
});

test('M3 enriched Solid evidence keeps mobile diagnosis first and synthesizes photo-later channel measurement offline', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const review = complimentaryReview(state, org);
  const text = review.sections.join('\n');
  expect(review.evidenceSynthesis.best.type).toBe('completion-friction-vs-channel-preference');
  expect(review.evidenceSynthesis.uncertainties.join(' ')).toMatch(/cannot be linked/i);
  expect(text.indexOf('test the existing remodeling estimate route on a phone')).toBeLessThan(text.indexOf('add photos later'));
  expect(text).toMatch(/30 mobile visitors started the remodeling estimate form/);
  expect(text).toMatch(/Fifteen last appeared on the required project photo upload step/);
  expect(text).toMatch(/No calls were linked to individual website sessions/i);
  expect(text).toMatch(/unique qualified appointments across phone and web/i);
  expect(text).toMatch(/do not add unlinked cohorts together/);
  expect(text).not.toMatch(/simplify inputs to project type, location and timeline/);
  expect(text).not.toMatch(/whether a form exists/i);
  expect(text).not.toMatch(/How many estimate requests arrive/);
  expect((text.match(/fictional sample URL recorded/g) || [])).toHaveLength(1);
  expect(estimateComplimentaryCapacity(review.clientDocument).exceedsCapacity).toBe(false);
});

test('M3 sparse fixtures preserve honest missing-evidence fallback', () => {
  const state = sparseM30State();
  const inbound = state.organizations.find((item) => item.id === 'inboundreviewrequest');
  const solid = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const inboundReview = complimentaryReview(state, inbound);
  const solidReview = complimentaryReview(state, solid);
  expect(inboundReview.evidenceSynthesis.best).toBeNull();
  expect(inboundReview.sections.join('\n')).toMatch(/Please share one recent inquiry and your first reply/);
  expect(inboundReview.sections.join('\n')).toMatch(/One example can guide a test/);
  expect(solidReview.evidenceSynthesis.best).toBeNull();
  expect(solidReview.action.description).toMatch(/Request a Remodeling Estimate/);
  expect(solidReview.action.measure).toMatch(/prior 30 days/);
});

test('M3 evidence synthesis is name-independent, handles changed facts, and fails closed on conflicts or incomplete data', () => {
  const state = seedDemoState();
  const org = state.organizations.find((item) => item.id === 'inboundreviewrequest');
  org.name = 'Renamed Fictional Service Co';
  state.evidence = state.evidence.map((item) => item.organizationId !== org.id ? item : { ...item, fact: String(item.fact || '').replace(/10 of 12 inquiries/, '16 of 20 inquiries').replace(/three requested after-work slots/, 'five requested after-work slots') });
  const renamed = complimentaryReview(state, org);
  expect(renamed.evidenceSynthesis.best?.type).toBe('scheduling-access-vs-channel-preference');
  expect(renamed.sections.join('\n')).toMatch(/16 of 20 inquiries/);

  const conflicted = seedDemoState();
  conflicted.evidence = conflicted.evidence.map((item) => item.id === 'ev_inbound_hours' ? { ...item, fact: 'Last month, 14 inquiries were recorded in a separate owner count.' } : item);
  const conflictOrg = conflicted.organizations.find((item) => item.id === 'inboundreviewrequest');
  const conflictReview = complimentaryReview(conflicted, conflictOrg);
  expect(conflictReview.evidenceSynthesis.conflicts.length).toBeGreaterThan(0);
  expect(conflictReview.evidenceSynthesis.best).toBeNull();
  expect(conflictReview.sections.join('\n')).toMatch(/reconcile the conflicting owner-reported counts/);
  expect(conflictReview.sections.join('\n')).not.toMatch(/Please share one recent inquiry/);

  const incomplete = seedDemoState();
  incomplete.evidence = incomplete.evidence.filter((item) => item.id !== 'ev_inbound_afterwork');
  const incompleteReview = complimentaryReview(incomplete, conflictOrg);
  expect(incompleteReview.evidenceSynthesis.best).toBeNull();
  expect(incompleteReview.sections.join('\n')).toMatch(/Do not resend the facts above/);
});

test('M3 correction synthesizes exact worded or numeric Solid owner facts without asking established form questions', () => {
  const exactFacts = (worded = true, scale = 0) => [
    `Last month ${worded ? '30' : 30 + scale} mobile visitors started the remodeling estimate form. ${worded ? 'Nine' : 9 + scale} submitted it. ${worded ? 'Fifteen' : 15 + scale} last appeared on the required project photo upload step, which also shows the office phone number.`,
    `Staff logged ${worded ? 'eight' : 8 + scale} remodeling calls last month. ${worded ? 'Five' : 5 + scale} callers mentioned trouble attaching photos and ${worded ? 'three' : 3 + scale} of those ${worded ? 'five' : 5 + scale} scheduled estimates by phone. No calls were linked to individual website sessions.`,
  ];
  for (const worded of [true, false]) {
    const state = sparseM30State();
    state.evidence = state.evidence.filter((item) => item.organizationId !== 'solidrockcontracting' || item.id === 'ev_solid');
    exactFacts(worded, worded ? 0 : 2).forEach((fact, index) => state.evidence.push({
      id: `exact-solid-${index + 1}`,
      organizationId: 'solidrockcontracting',
      fact,
      implication: '',
      ownerQuestion: '',
      extractionStatus: 'owner-reported',
      confidence: 'medium',
      observedAt: '2026-12-28T00:00:00.000Z',
    }));
    const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
    const review = complimentaryReview(state, org);
    const text = review.sections.join('\n');
    expect(review.evidenceSynthesis.substantive).toBe(true);
    expect(review.evidenceSynthesis.best.type).toBe('completion-friction-vs-channel-preference');
    expect(review.evidenceSynthesis.uncertainties.join(' ')).toMatch(/cannot be linked/);
    expect(review.evidenceSynthesis.denominators.length).toBeGreaterThanOrEqual(4);
    expect(text).toMatch(/submit first and add photos later/);
    expect(text).toMatch(/unique qualified appointments across phone and web/i);
    expect(text).toMatch(/Uncertainty preserved: Customer contacts cannot be linked/);
    expect(text).not.toMatch(/If a form exists, which fields/);
    expect(text).not.toMatch(/add the comparable phone or other-channel outcome evidence/);
    expect(text).not.toMatch(/no customer-facing change is justified yet/i);
  }
});

test('workspace merge chooses fleet automation by its own timestamp rather than general setup recency', () => {
  const server = seedDemoState();
  server.setupUpdatedAt = '2026-02-03T00:00:00.000Z';
  server.updatedAt = '2026-02-03T00:00:00.000Z';
  server.fleetDiscoveryAutomation = { ...server.fleetDiscoveryAutomation, industry: 'Server Industry', updatedAt: '2026-02-01T00:00:00.000Z' };
  const local = seedDemoState();
  local.setupUpdatedAt = '2026-02-01T00:00:00.000Z';
  local.updatedAt = '2026-02-01T00:00:00.000Z';
  local.fleetDiscoveryAutomation = { ...local.fleetDiscoveryAutomation, industry: 'Offline Industry', updatedAt: '2026-02-02T00:00:00.000Z' };
  const merged = mergeWorkspaceStates(server, local);
  expect(merged.setupUpdatedAt).toBe('2026-02-03T00:00:00.000Z');
  expect(merged.fleetDiscoveryAutomation.industry).toBe('Offline Industry');
});

test('workspace merge preserves the latest recurring fleet checkpoint when settings timestamps tie', () => {
  const server = seedDemoState();
  const local = seedDemoState();
  server.updatedAt = '2026-02-03T00:00:00.000Z';
  local.updatedAt = '2026-02-02T00:00:00.000Z';
  server.fleetDiscoveryAutomation = { ...server.fleetDiscoveryAutomation, updatedAt: '2026-02-03T00:00:00.000Z', lastRunAt: '2026-02-03T10:00:00.000Z', runHistory: [{ runId: 'server-run', at: '2026-02-03T10:00:00.000Z' }] };
  local.fleetDiscoveryAutomation = { ...local.fleetDiscoveryAutomation, updatedAt: '2026-02-03T00:00:00.000Z', lastRunAt: '2026-02-03T11:00:00.000Z', runHistory: [{ runId: 'local-run', at: '2026-02-03T11:00:00.000Z' }] };
  const merged = mergeWorkspaceStates(server, local);
  expect(merged.fleetDiscoveryAutomation.lastRunAt).toBe('2026-02-03T11:00:00.000Z');
  expect(merged.fleetDiscoveryAutomation.runHistory.map((item) => item.runId)).toEqual(expect.arrayContaining(['server-run', 'local-run']));
});

test('workspace merge dedupes recurring fleet slots by runKey while preserving later slots', () => {
  const a = seedDemoState();
  const b = seedDemoState();
  const shared = { runKey: 'recurring:2026-02-03:491702', mode: 'recurring', status: 'success', dayKey: '2026-02-03', candidatesSeen: 0 };
  a.fleetDiscoveryRuns = [{ ...shared, id: 'a-run', startedAt: '2026-02-03T14:00:00.000Z' }, { id: 'a-next', runKey: 'recurring:2026-02-03:491703', mode: 'recurring', status: 'success', dayKey: '2026-02-03', candidatesSeen: 1, startedAt: '2026-02-03T15:00:00.000Z' }];
  b.fleetDiscoveryRuns = [{ ...shared, id: 'b-run', startedAt: '2026-02-03T14:02:30.000Z' }];
  a.fleetDiscoveryAutomation.runHistory = [{ runId: 'a-run', runKey: shared.runKey, at: '2026-02-03T14:00:00.000Z' }];
  b.fleetDiscoveryAutomation.runHistory = [{ runId: 'b-run', runKey: shared.runKey, at: '2026-02-03T14:02:30.000Z' }];
  const merged = mergeWorkspaceStates(a, b);
  expect(merged.fleetDiscoveryRuns.filter((run) => run.runKey === shared.runKey)).toHaveLength(1);
  expect(merged.fleetDiscoveryRuns.some((run) => run.runKey === 'recurring:2026-02-03:491703')).toBe(true);
  expect(merged.fleetDiscoveryAutomation.runHistory.filter((run) => run.runKey === shared.runKey)).toHaveLength(1);
});

test('workspace merge dedupes fleet candidates by fixture key and preserves imported review state', () => {
  const server = seedDemoState();
  const local = seedDemoState();
  const shared = {
    key: 'cedarmountainplumbing', name: 'Cedar Mountain Plumbing', industry: 'Home Services', serviceArea: 'Demo County',
    website: 'https://cedarmountainplumbing.example', domain: 'cedarmountainplumbing.example', email: 'owner@cedarmountainplumbing.example', phone: '5550148',
    discoveredAt: '2026-12-29T14:00:00.000Z', lastSeenAt: '2026-12-29T14:00:00.000Z', reviewStatus: 'new', simulated: true, fixture: true,
  };
  server.fleetCandidates = [{ ...shared, reviewStatus: 'imported', organizationId: 'org-imported', reviewedAt: '2026-12-29T17:05:00.000Z', importedAt: '2026-12-29T17:05:20.000Z' }];
  local.fleetCandidates = [{ ...shared }];
  const merged = mergeWorkspaceStates(server, local);
  expect(merged.fleetCandidates.filter((candidate) => candidate.key === shared.key)).toHaveLength(1);
  expect(merged.fleetCandidates[0].reviewStatus).toBe('imported');
  expect(merged.fleetCandidates[0].organizationId).toBe('org-imported');
  const laterStaleLocal = { ...local, fleetCandidates: [{ ...shared, lastSeenAt: '2026-12-29T18:00:00.000Z' }] };
  const importedStillWins = mergeWorkspaceStates(server, laterStaleLocal);
  expect(importedStillWins.fleetCandidates[0].reviewStatus).toBe('imported');

  const corruptedServer = { ...server, fleetCandidates: [...server.fleetCandidates, { ...shared }] };
  const repaired = mergeWorkspaceStates(corruptedServer, corruptedServer);
  expect(repaired.fleetCandidates.filter((candidate) => candidate.key === shared.key)).toHaveLength(1);
});


test('newer fleet candidate skips and suppressions beat stale approvals in workspace merge', () => {
  const server = seedDemoState();
  const local = seedDemoState();
  const shared = { key: 'cedarmountainplumbing', name: 'Cedar Mountain Plumbing', domain: 'cedarmountainplumbing.example', email: 'owner@cedarmountainplumbing.example' };
  server.fleetCandidates = [{ ...shared, reviewStatus: 'approved', reviewedAt: '2026-02-03T14:00:00.000Z' }];
  local.fleetCandidates = [{ ...shared, reviewStatus: 'skipped', reviewedAt: '2026-02-03T14:05:00.000Z' }];
  const skipped = mergeWorkspaceStates(server, local);
  expect(skipped.fleetCandidates).toHaveLength(1);
  expect(skipped.fleetCandidates[0].reviewStatus).toBe('skipped');

  local.fleetCandidates = [{ ...shared, reviewStatus: 'suppressed', reviewedAt: '2026-02-03T14:01:00.000Z' }];
  const suppressed = mergeWorkspaceStates(server, local);
  expect(suppressed.fleetCandidates[0].reviewStatus).toBe('suppressed');
});
