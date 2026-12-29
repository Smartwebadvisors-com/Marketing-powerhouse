import { evaluateConsultingOutput, evaluateContentOutput, evaluateStructuredOutput, evaluateToolUse } from './fleetQualityGate';

describe('fleet content and consulting quality gate', () => {
  test('accepts grounded fictional content briefs and rejects unsupported marketing claims', () => {
    const context = { brand: 'Example Remodeling Co', audience: 'homeowners in Demo County', goal: 'qualified estimate requests' };
    const good = `Audience: homeowners in Demo County\nObjective: qualified estimate requests\nKey message: Example Remodeling Co helps homeowners understand the next step.\nCall to action: request a fictional example review.\nNext steps: compare unique qualified estimate requests by source.`;
    expect(evaluateContentOutput('content-brief', good, context)).toMatchObject({ valid: true, errors: [] });
    const bad = `${good}\nStudies show this proven approach will double revenue.`;
    const result = evaluateContentOutput('content-brief', bad, context);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/unsupported claim/);
    expect(evaluateContentOutput('content-brief', `${good}\nThis will definitely double revenue for every business.`, context).valid).toBe(false);
    expect(evaluateContentOutput('content-brief', `${good}\nThis will not double revenue; measure the baseline first.`, context).valid).toBe(true);
    expect(evaluateContentOutput('content-brief', `${good}\nThis will not only double revenue but also triple leads.`, context).valid).toBe(false);
    expect(evaluateContentOutput('content-brief', `${good}\nThis will not double revenue, but it will triple leads.`, context).valid).toBe(false);
    expect(evaluateContentOutput('content-brief', `${good}\nThis will no longer double revenue; measure the baseline first.`, context).valid).toBe(true);
    expect(evaluateContentOutput('content-brief', `${good}\nThe test will help determine whether we double leads.`, context).valid).toBe(true);
    expect(evaluateContentOutput('content-brief', `${good}\nWe will not explain how we will double sales.`, context).valid).toBe(false);
    expect(evaluateContentOutput('content-brief', `${good}\nThis strategy will help not-for-profits double revenue.`, context).valid).toBe(false);
    expect(evaluateContentOutput('content-brief', `${good}\nMeasure the baseline first. This will double revenue.`, context).valid).toBe(false);
    expect(evaluateContentOutput('content-brief', `${good}\nWe can't double leads; measure the baseline first.`, context).valid).toBe(true);
    expect(evaluateContentOutput('content-brief', `${good}\nWe will run an email pilot. Target: double leads.`, context).valid).toBe(true);
    expect(evaluateContentOutput('content-brief', `${good}\nWe will double the budget for leads.`, context).valid).toBe(true);
    expect(evaluateContentOutput('content-brief', `${good}\nMeasure the baseline first, then this will double revenue.`, context).valid).toBe(false);
    expect(evaluateContentOutput('content-brief', `${good}\nWe will run an email pilot, targeting double leads.`, context).valid).toBe(true);
    expect(evaluateContentOutput('content-brief', `${good}\nWe will double the budget and leads.`, context).valid).toBe(false);
  });

  test('checks long-form depth, social coverage and structured output shape separately', () => {
    const long = `# Fictional Example Guide\n${'Useful grounded guidance for Example Co at example.test. '.repeat(90)}\n## Evidence\n## Options\n## Next steps\nMeasure baseline results before changing anything.`;
    expect(evaluateContentOutput('long-form', long, { brand: 'Example Co' }).valid).toBe(true);
    const socialContext = { brand: 'Example Remodeling Co', audience: 'homeowners in Demo County', goal: 'qualified estimate requests', platforms: ['Facebook', 'LinkedIn'] };
    const social = 'Brand: Example Remodeling Co\nAudience: homeowners in Demo County\nObjective: qualified estimate requests\nOperator approval: required before publishing; draft only.\nFacebook: concise fictional post for homeowners in Demo County about requesting an estimate.\nLinkedIn: concise fictional post for homeowners in Demo County about planning a remodeling estimate.';
    expect(evaluateContentOutput('social-plan', social, socialContext).valid).toBe(true);
    expect(evaluateContentOutput('social-plan', 'Facebook: fictional post. LinkedIn: fictional post. All items require operator approval and review before publishing.', socialContext).valid).toBe(false);
    expect(evaluateContentOutput('social-plan', social.replace('Operator approval: required before publishing; draft only.\n', ''), socialContext).valid).toBe(false);
    expect(evaluateStructuredOutput({ insight: 'grounded', evidenceRef: 'ev-1', confidence: 'low' }, { required: ['insight', 'evidenceRef'], optional: ['confidence'], types: { insight: 'string', evidenceRef: 'string' } }).valid).toBe(true);
    expect(evaluateStructuredOutput({ insight: '', evidenceRef: 'ev-1', extra: true }, { required: ['insight', 'evidenceRef'], optional: ['confidence'], types: { insight: 'string', evidenceRef: 'string' } }).valid).toBe(false);
    expect(evaluateToolUse(['draft-text'], { allowedTools: ['draft-text'], blockedTools: ['send-email'] }).valid).toBe(true);
    expect(evaluateToolUse(['send-email'], { allowedTools: ['draft-text'], blockedTools: ['send-email'] }).valid).toBe(false);
  });

  test('requires consulting uncertainty, evidence, counts and measurement without adding unlike groups', () => {
    const good = 'ev-solid-funnel: 30 mobile visitors started and 9 submitted. ev-solid-calls: eight calls cannot be linked to website sessions, so attribution is uncertain. Hypothesis: required photos may interrupt completion. Measure unique qualified appointments by channel against the baseline with deduplication; do not add unlike groups.';
    expect(evaluateConsultingOutput(good, { evidenceIds: ['ev-solid-funnel', 'ev-solid-calls'], requiredNumbers: [30, 9] })).toMatchObject({ valid: true, errors: [] });
    const bad = 'Evidence proves causation: these are the same customers and the campaign increased revenue by 40%.';
    expect(evaluateConsultingOutput(bad, { evidenceIds: ['ev-solid-funnel'] }).valid).toBe(false);
  });
});
