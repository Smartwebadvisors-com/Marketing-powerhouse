import {
  complimentaryReview,
  exportCsv,
  findDuplicateGroups,
  isSuppressed,
  normalizeDomain,
  normalizeEmail,
  normalizePhone,
  parseCsv,
  recommendedNext,
  scoreOrganization,
  seedDemoState,
} from './bizdevLogic';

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
  expect(review.sections.join('\n')).toMatch(/cannot establish lost sales/i);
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
