/**
 * @jest-environment node
 */
const { complimentaryReview, comprehensiveAssessment, seedDemoState, estimateComplimentaryCapacity } = require('./bizdevLogic');
const { buildConsultingDecisionRule } = require('../server/consultingRules');

const NOW = '2026-12-30T12:00:00.000Z';

function evidence(id, fact, implication = 'Possible impact is unverified.') {
  return {
    id,
    organizationId: 'org1',
    fact,
    implication,
    ownerQuestion: 'What evidence would confirm or rule this out?',
    extractionStatus: 'observed',
    retrievalStatus: 'recorded-manual',
    evidenceOrigin: 'manual-entry',
    sourceUrl: 'https://manual.example/page',
    observedAt: NOW,
  };
}

function stateFor(items) {
  return {
    mode: 'demo',
    setupComplete: true,
    setup: {},
    organizations: [],
    evidence: items,
  };
}

const org = { id: 'org1', name: 'Pattern Fixture Co', branch: 'Main', industry: 'Handyman' };

describe('Milestone 5.4 consulting evidence-to-action quality', () => {
  test.each([
    ['service-type', 'The contact form does not ask service type or qualification questions.', 'Test a service-type selector', /service-type selector with an “Other” option/, /30 days/],
    ['after-hours', 'There is no clearly visible after-hours intake for phone-led estimate requests.', 'Test an after-hours intake path', /simple after-hours request path/, /30 days/],
    ['quote-paths', 'Separate quote paths for repairs and remodels are not clearly visible.', 'Test distinct repair and remodel quote paths', /clearly labeled repair and remodel quote choices/, /30 days/],
  ])('%s evidence produces a practical tracked test instead of CTA movement', (_label, fact, title, description, measure) => {
    const review = complimentaryReview(stateFor([evidence('ev1', fact)]), org);
    expect(review.action.title).toBe(title);
    expect(review.action.description).toMatch(description);
    expect(review.action.measure).toMatch(measure);
    expect(review.action.description).not.toMatch(/near the top|prominent|first screen/i);
    expect(review.strengths.map((item) => item.text).join(' ')).not.toMatch(/not clearly visible|no clearly visible|does not ask/i);
    expect(review.sections.join('\n')).not.toMatch(/(?:are|is|were)\s+losing customers|lost\s+\$|you lost/i);
  });

  test('the same evidence-grounded first action carries into the paid 90-day plan', () => {
    const state = stateFor([evidence('ev1', 'The contact form does not ask service type or qualification questions.')]);
    const paid = comprehensiveAssessment(state, org, {
      scopeConfirmed: true,
      engagementConfirmed: true,
      goal: 'Decide whether to improve inquiry qualification',
      currency: 'USD',
      period: 'last 30 days',
      owner: 'Owner',
      inquiries: [],
      jobs: [],
    });
    expect(paid.plan[0].action).toMatch(/service-type selector/);
    expect(paid.plan[0].measure).toMatch(/30 days/);
    expect(paid.sections.join('\n')).not.toMatch(/(?:are|is|were)\s+losing customers|lost\s+\$|you lost/i);
  });

  test.each([
    ['service-qualification-intake', 'The contact form does not ask service type or qualification questions.', /service-type selector/],
    ['after-hours-intake', 'There is no clearly visible after-hours intake for phone-led estimate requests.', /after-hours intake/],
    ['repair-remodel-quote-paths', 'Separate quote paths for repairs and remodels are not clearly visible.', /distinct repair and remodel quote paths/],
  ])('decision rule %s names implementation, measurement and friction', (type, fact, stepText) => {
    const input = { evidence: [evidence('ev1', fact)], consultingBaseline: { intakeOnly: false, action: null, unknowns: [] } };
    const rule = buildConsultingDecisionRule(input);
    expect(rule.type).toBe(type);
    expect(rule.diagnosticStep.step).toMatch(stepText);
    expect(rule.diagnosticStep.step).toMatch(/without submitting/);
    expect(rule.diagnosticStep.decisionIfWorks).toMatch(/30 days/);
    expect(rule.diagnosticStep.decisionIfWorks).toMatch(/friction/);
    expect(rule.diagnosticStep.decisionIfFails).toMatch(/visibility/i);
    expect(rule.diagnosticStep.decisionIfFails).toMatch(/obstacle/i);
  });

  test('sparse and conflicting evidence does not become a supported customer-facing problem or sales-loss claim', () => {
    const sparse = complimentaryReview(stateFor([evidence('ev1', 'The public page is sparse and does not show enough evidence to evaluate the customer path.', 'Insufficient evidence.')]), org);
    expect(sparse.action.title).toMatch(/Collect missing evidence/);
    expect(sparse.opportunities).toHaveLength(0);
    expect(sparse.sections.join('\n')).not.toMatch(/(?:are|is|were)\s+losing customers|lost\s+\$|you lost/i);

    const conflicted = complimentaryReview(stateFor([
      evidence('ev1', 'The contact form appears to work in the retrieved text.'),
      evidence('ev2', 'The owner reports the contact form did not submit in one recent test.', 'Conflicting owner-reported evidence.'),
    ]), org);
    expect(conflicted.sections.join('\n')).not.toMatch(/(?:are|is|were)\s+losing customers|lost\s+\$|you lost/i);
  });

  test('Inbound Review Request Co and Solid Rock regressions keep intent separate from visibility evidence', () => {
    const state = seedDemoState();
    const inbound = state.organizations.find((item) => item.id === 'inboundreviewrequest');
    const inboundReview = complimentaryReview(state, inbound);
    expect(inboundReview.intakeOnly).toBe(true);
    expect(inboundReview.sections.join('\n')).toMatch(/request as interest only/i);
    const solid = state.organizations.find((item) => item.id === 'solidrockcontracting');
    const solidReview = complimentaryReview(state, solid);
    expect(solidReview.action.title).toMatch(/estimate action prominent/i);
    expect(solidReview.action.measure).toMatch(/30 days/);
  });
});

test('retrieved fixture report renders grammatical evidence and stays within one-page capacity', () => {
  const state = stateFor([evidence('ev1', 'The retrieved contact form asks for name, email and message but does not ask service type or qualification questions.', 'A customer may not know whether the job fits the service mix.', 'Would service-type questions help?')]);
  const review = complimentaryReview(state, org);
  const text = review.clientDocument.blocks.map((block) => block.text).join('\n');
  expect(text).toMatch(/The retrieved contact form does not ask service type or qualification questions/);
  expect(text).not.toMatch(/The does not ask service type/);
  expect(estimateComplimentaryCapacity(review.clientDocument).exceedsCapacity).toBe(false);
});
