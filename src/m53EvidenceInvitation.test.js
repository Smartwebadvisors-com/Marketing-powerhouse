import { makeDraft, complimentaryReview } from './bizdevLogic';

const now = '2026-02-03T12:00:00.000Z';

function baseState(evidence) {
  return {
    mode: 'demo',
    setupComplete: true,
    organizations: [{ id: 'org1', name: 'Manual Evidence Co', branch: 'Main', industry: 'Home Services' }],
    evidence,
    setup: {},
  };
}

test('standard invitation does not promise a strength without supporting strength evidence', () => {
  const org = { id: 'org1', name: 'Manual Evidence Co' };
  const evidence = {
    id: 'ev1', organizationId: 'org1', sourceUrl: 'https://manual.example/page', observedAt: now, retrievedAt: now,
    fact: 'The contact form does not ask service type or qualification questions.', implication: 'The team may not be able to prioritize inquiries.', extractionStatus: 'observed', retrievalStatus: 'recorded-manual', evidenceOrigin: 'manual-entry',
  };
  const draft = makeDraft(org, evidence, 'standard');
  expect(draft.body).toMatch(/only evidence we can support/);
  expect(draft.body).not.toMatch(/one thing that is already working/);
  expect(draft.body).toMatch(/reply “no” or “unsubscribe” and I will stop/i);
});

test('manual operator-observed evidence is not labeled unavailable in the report source trail', () => {
  const evidence = {
    id: 'ev1', organizationId: 'org1', sourceUrl: 'https://manual.example/page', observedAt: now, retrievedAt: now,
    fact: 'The contact form does not ask service type or qualification questions.', implication: 'The team may not be able to prioritize inquiries.', ownerQuestion: 'Which service types matter most?',
    extractionStatus: 'observed', retrievalStatus: 'recorded-manual', evidenceOrigin: 'manual-entry', confidence: 'medium',
  };
  const review = complimentaryReview(baseState([evidence]), baseState([evidence]).organizations[0]);
  const sourceText = review.clientDocument.blocks.map((block) => block.text || '').join('\n');
  expect(sourceText).toMatch(/manual operator-observed evidence recorded/);
  expect(sourceText).not.toMatch(/manual\.example\/page not retrieved; evidence unavailable/);
  expect(review.sources[0].status).toBe('observed');
});
