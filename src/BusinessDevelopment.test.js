import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import BusinessDevelopment, { compactDecisionInsightParts, mergeAdapterOutputs } from './BusinessDevelopment';
import { complimentaryReview, estimateComplimentaryCapacity, seedDemoState } from './bizdevLogic';

jest.setTimeout(15000);

function sparseM30State() {
  const state = seedDemoState();
  state.evidence = state.evidence.filter((item) => !/ev_(inbound_(volume|hours|afterwork)|solid_(funnel|calls))/.test(item.id));
  return state;
}

function mockFetch() {
  global.fetch = jest.fn((url, options = {}) => {
    if (String(url).includes('/api/bizdev') && (!options.method || options.method === 'GET')) {
      return Promise.resolve({ ok: false, status: 401, json: async () => ({ error: 'offline' }) });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
  });
}

beforeEach(() => {
  localStorage.clear();
  mockFetch();
});

test('shows the fictional demo queue with requested reviews first and pause control', async () => {
  render(<BusinessDevelopment />);
  expect(await screen.findByRole('heading', { name: /review queue/i })).toBeInTheDocument();
  expect(screen.getByText(/Demo mode: every business uses fictional/i)).toBeInTheDocument();
  expect(screen.getAllByText(/\.example/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/Requested review \/ interested reply/i).length).toBeGreaterThan(0);
  expect(screen.getByText('Requested service')).toBeInTheDocument();
  expect(screen.getByText('Complimentary website review')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /pause all/i })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /pause all/i }));
  expect(await screen.findByText(/Paused: draft and research actions are disabled/i)).toBeInTheDocument();
});

test('editing approved copy invalidates approval and approval causes no send', async () => {
  render(<BusinessDevelopment />);
  fireEvent.click(await screen.findByRole('button', { name: 'Drafts' }));
  const approveButtons = await screen.findAllByRole('button', { name: /approve draft/i });
  fireEvent.click(approveButtons[0]);
  expect(await screen.findByText(/Draft approved as copy only\. Approval never sends email/i)).toBeInTheDocument();
  expect(screen.getAllByText(/approval valid for this exact copy/i).length).toBeGreaterThan(0);
  const subject = screen.getAllByLabelText(/subject/i)[0];
  fireEvent.change(subject, { target: { value: 'Changed subject' } });
  await waitFor(() => expect(screen.getAllByText(/approval not valid/i).length).toBeGreaterThan(0));
  expect(global.fetch.mock.calls.filter(([url, options]) => String(url).includes('/api/bizdev') && options?.method === 'PUT')).toHaveLength(0);
});

test('setup wizard keeps live discovery off until territory approval is entered', async () => {
  render(<BusinessDevelopment />);
  fireEvent.click(await screen.findByRole('button', { name: 'Setup' }));
  expect(screen.getByText(/Required before any live discovery/i)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/approved territory/i), { target: { value: 'Demo County' } });
  fireEvent.click(screen.getByRole('button', { name: /save setup/i }));
  expect(await screen.findByText(/Setup saved\. Live discovery remains off/i)).toBeInTheDocument();
});

test('rejecting and simulating interest mutate the visible prospect state', async () => {
  render(<BusinessDevelopment />);
  fireEvent.click(await screen.findByRole('button', { name: 'Prospects' }));
  expect(await screen.findByText('Harbor Law Firm')).toBeInTheDocument();
  const harborHeading = screen.getByText('Harbor Law Firm');
  const harborCard = harborHeading.closest('article');
  fireEvent.click(Array.from(harborCard.querySelectorAll('button')).find((button) => button.textContent === 'Skip'));
  expect(await screen.findByText('Harbor Law Firm rejected.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Today' }));
  await waitFor(() => expect(screen.queryByText('Harbor Law Firm')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Prospects' }));

  const blueHeading = screen.getByText('Blue Lantern Cafe');
  const blueCard = blueHeading.closest('article');
  fireEvent.click(Array.from(blueCard.querySelectorAll('button')).find((button) => button.textContent === 'Simulate interested reply'));
  expect(await screen.findByText(/Interested reply simulated/i)).toBeInTheDocument();
  await waitFor(() => {
    const updatedCard = screen.getByText('Blue Lantern Cafe').closest('article');
    expect(updatedCard.textContent).toMatch(/Requested review \/ interested reply/);
    expect(updatedCard.textContent).toMatch(/Prepare the requested complimentary review/);
  });
});

test('shows the evidence source URL and pause disables prospect actions', async () => {
  render(<BusinessDevelopment />);
  expect((await screen.findAllByText('Evidence source')).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/https:\/\/.*\.example/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('button', { name: /pause all/i }));
  await screen.findByText(/Paused: draft and research actions are disabled/i);
  const card = screen.getByText('Blue Lantern Cafe').closest('article');
  for (const label of ['Create draft', 'Simulate interested reply', 'Generate review', 'Skip', 'Never contact']) {
    expect(Array.from(card.querySelectorAll('button')).find((button) => button.textContent === label)).toBeDisabled();
  }
});


test('live server storage starts empty without seeding or merging demo records', async () => {
  const liveState = { ...seedDemoState(), mode: 'manual', organizations: [], contacts: [], evidence: [], storageMode: 'live' };
  global.fetch = jest.fn((url, options = {}) => {
    if (String(url).includes('/api/bizdev') && (!options.method || options.method === 'GET')) {
      return Promise.resolve({ ok: true, status: 200, json: async () => liveState });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => liveState });
  });
  localStorage.setItem('mp.bizdev.demo', JSON.stringify(seedDemoState()));
  render(<BusinessDevelopment />);
  expect(await screen.findByRole('heading', { name: /review queue/i })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('Solid Rock Contracting')).not.toBeInTheDocument());
  expect(screen.queryByText(/Demo mode: every business uses fictional/i)).not.toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([url, options]) => String(url).includes('/api/bizdev') && options?.method === 'PUT')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Discovery' }));
  expect(await screen.findByText(/Built-in fictional discovery is hidden in the live workspace/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Load fictional Allentown pilot/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Preview fictional sources/i })).not.toBeInTheDocument();
});

test('server-connected records sync to the API without exposure in the offline demo cache', async () => {
  const serverState = { ...seedDemoState(), mode: 'manual' };
  global.fetch = jest.fn((url, options = {}) => {
    if (String(url).includes('/api/bizdev') && (!options.method || options.method === 'GET')) {
      return Promise.resolve({ ok: true, status: 200, json: async () => serverState });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => serverState });
  });
  localStorage.setItem('mp.bizdev.demo', JSON.stringify(seedDemoState()));
  render(<BusinessDevelopment />);
  expect(await screen.findByRole('heading', { name: /review queue/i })).toBeInTheDocument();
  await waitFor(() => expect(global.fetch.mock.calls.some(([url, options]) => String(url).includes('/api/bizdev') && options?.method === 'PUT')).toBe(true));
  expect(localStorage.getItem('mp.bizdev.demo')).toBeNull();
});

test('reconnecting merges offline prospects into the server queue before clearing the cache', async () => {
  const serverState = { ...seedDemoState(), mode: 'manual', organizations: [], contacts: [] };
  const offlineState = seedDemoState();
  offlineState.mode = 'manual';
  offlineState.organizations.unshift({ id: 'offline-only', name: 'Offline Only Co', domain: 'offline-only.example', industry: 'Contractor', branch: 'Main', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  global.fetch = jest.fn((url, options = {}) => {
    if (String(url).includes('/api/bizdev') && (!options.method || options.method === 'GET')) {
      return Promise.resolve({ ok: true, status: 200, json: async () => serverState });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => serverState });
  });
  localStorage.setItem('mp.bizdev.demo', JSON.stringify(offlineState));
  render(<BusinessDevelopment />);
  expect(await screen.findByRole('heading', { name: /review queue/i })).toBeInTheDocument();
  await waitFor(() => expect(global.fetch.mock.calls.some(([url, options]) => String(url).includes('/api/bizdev') && options?.method === 'PUT')).toBe(true));
  const put = global.fetch.mock.calls.find(([url, options]) => String(url).includes('/api/bizdev') && options?.method === 'PUT');
  expect(put[1].body).toContain('offline-only');
  await waitFor(() => expect(localStorage.getItem('mp.bizdev.demo')).toBeNull());
});

test('generating a review opens an editable client-safe assessment with exports and private briefing separation', async () => {
  render(<BusinessDevelopment />);
  fireEvent.click(await screen.findByRole('button', { name: 'Prospects' }));
  const solidHeading = (await screen.findAllByText('Solid Rock Contracting'))[0];
  const card = solidHeading.closest('article');
  fireEvent.click(Array.from(card.querySelectorAll('button')).find((button) => button.textContent === 'Generate review'));
  expect(await screen.findByRole('heading', { name: /Business Growth Opportunity Review.*Solid Rock Contracting/i })).toBeInTheDocument();
  expect(screen.getByText(/branch Main/i)).toBeInTheDocument();
  expect(screen.getByText(/status draft/i)).toBeInTheDocument();
  expect(screen.getByText(/type complimentary/i)).toBeInTheDocument();
  expect(screen.getByText(/Edit client document/i)).toBeInTheDocument();
  expect(screen.getByText(/Accurate paginated client preview/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /download branded word/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /download branded pdf/i })).toBeInTheDocument();
  expect(screen.getByText(/Private advisor briefing — never exported or sent to the client/i)).toBeInTheDocument();
  const sections = screen.getAllByLabelText(/Client section /i).map((item) => item.value).join('\n');
  expect(sections).toContain('https://solidrockcontracting.example');
  expect(sections).not.toMatch(/source unavailable checked/i);
  expect(sections).not.toMatch(/The the /i);
  const editor = screen.getAllByLabelText(/Client section 1/i)[0];
  fireEvent.change(editor, { target: { value: 'Larry edited this client-safe section.' } });
  expect(editor.value).toBe('Larry edited this client-safe section.');
  fireEvent.change(editor, { target: { value: `Larry edited this client-safe section. ${'x'.repeat(900)}` } });
  expect(await screen.findByText(/exceed the one-page capacity estimate/i)).toBeInTheDocument();
  expect(editor.value).toContain('Larry edited this client-safe section.');
  fireEvent.change(editor, { target: { value: 'Larry edited this client-safe section.' } });
  const beforeDelete = screen.getAllByLabelText(/Client section /i).length;
  fireEvent.click(screen.getAllByRole('button', { name: /delete section/i })[0]);
  await waitFor(() => expect(screen.getAllByLabelText(/Client section /i)).toHaveLength(beforeDelete - 1));
});

test('paid assessment stays blocked until scope and engagement are both confirmed', async () => {
  render(<BusinessDevelopment />);
  fireEvent.click(await screen.findByRole('button', { name: 'Assessments' }));
  expect(await screen.findByText(/Blocked until Larry confirms scope and engagement/i)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/^Business$/), { target: { value: 'solidrockcontracting' } });
  fireEvent.click(screen.getByRole('button', { name: /prepare paid assessment/i }));
  expect(await screen.findByText(/Paid assessment correctly blocked/i)).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: /Business Growth Assessment.*Solid Rock Contracting/i })).toBeInTheDocument();
  expect(screen.getByText(/status blocked/i)).toBeInTheDocument();
});

test('switching paid assessment businesses clears the prior goal and confirmations', async () => {
  render(<BusinessDevelopment />);
  fireEvent.click(await screen.findByRole('button', { name: 'Assessments' }));
  const business = await screen.findByLabelText(/^Business$/);
  fireEvent.change(business, { target: { value: 'solidrockcontracting' } });
  fireEvent.change(screen.getByLabelText(/Owner decision\/goal/i), { target: { value: 'Prior goal' } });
  fireEvent.change(screen.getByLabelText(/Currency for scenario/i), { target: { value: 'USD' } });
  fireEvent.click(screen.getByLabelText(/Scope confirmed/i));
  fireEvent.click(screen.getByLabelText(/Engagement confirmed/i));
  expect(screen.getByLabelText(/Scope confirmed/i)).toBeChecked();
  fireEvent.change(business, { target: { value: 'bluelanterncafe' } });
  expect(screen.getByLabelText(/Owner decision\/goal/i).value).toBe('');
  expect(screen.getByLabelText(/Currency for scenario/i).value).toBe('');
  expect(screen.getByLabelText(/Scope confirmed/i)).not.toBeChecked();
  expect(screen.getByLabelText(/Engagement confirmed/i)).not.toBeChecked();
});

test('staging inbound form separates review consent from marketing consent and labels manual evidence', async () => {
  render(<BusinessDevelopment />);
  fireEvent.click(await screen.findByRole('button', { name: 'Inbound' }));
  expect(await screen.findByText(/does not send marketing, enroll the requester, or contact anyone/i)).toBeInTheDocument();
  expect(screen.getByText(/Optional: I consent to occasional Smart Web Advisors marketing messages/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  expect(await screen.findByText(/Use screenshots, copied page text or owner reports/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/Evidence type/i)).toBeInTheDocument();
});


test('adapter calculation output enters paid client report only as labeled scenario arithmetic', () => {
  const merged = mergeAdapterOutputs({ type: 'paid', sections: ['Base'], unknowns: [] }, {
    integration: { businessGrowthAdvisor: { status: 'runtime-report' } },
    bgaCalculation: { model: 'unit_economics', input: { evidence_status: 'scenario' }, output: { results: { contribution_per_unit: '350', contribution_margin: '0.35', operating_result: '700', limits: 'stable costs only' } } },
    bgaReport: { readiness: { gaps: [{ field: 'constraints', reason: 'required for review' }] } },
  });
  expect(merged.sections.join(' ')).toMatch(/scenario arithmetic only/i);
  expect(merged.sections.join(' ')).not.toMatch(/verified profit|invented profit/i);
  expect(merged.contributionScenario.contributionPerUnit).toBe('350');
  expect(merged.unknowns.join(' ')).not.toMatch(/constraints unknown|BGA schema-v2 readiness/i);
  expect(merged.operatorNotes.join(' ')).toMatch(/constraints unknown/i);
  expect(merged.sections.join(' ')).not.toMatch(/BGA schema-v2 readiness/i);
});

test('validated MP local inference output replaces the complimentary deterministic action in the canonical client document', () => {
  const merged = mergeAdapterOutputs({
    type: 'complimentary',
    unknowns: [],
    clientDocument: {
      blocks: [
        { kind: 'heading', text: 'What is already clear' },
        { kind: 'paragraph', text: 'The page clearly explains remodeling services.' },
        { kind: 'heading', text: 'What may be getting in the way', sectionKey: 'opportunities' },
        { kind: 'paragraph', text: 'The contact step is buried below long sections.' },
        { kind: 'heading', text: 'One improvement to try this week' },
        { kind: 'paragraph', text: 'Original deterministic action' },
        { kind: 'emphasis', text: 'Measure: original measure' },
        { kind: 'heading', text: 'Hypotheses to verify — not findings', sectionKey: 'hypotheses' },
        { kind: 'heading', text: 'Evidence limits' },
      ],
    },
  }, {
    integration: { marketingPowerhouse: { executedInference: true } },
    mpModelReview: { modelAttempted: true, modelExecuted: true, outputValidated: true, actuallyUsed: true, attempts: 2, reason: 'validated model output used' },
    mpOutput: {
      workflowBasis: 'real loopback model inference using authorized Marketing Powerhouse skill instructions; output validated against supplied evidence IDs',
      ownerSummary: 'The service description is clear, but the next step may be hard to notice.',
      evidenceFindings: [{ text: 'The contact step is buried below long sections.', evidenceIds: ['ev1'] }],
      recommendations: [{ title: 'Make the estimate action prominent', description: 'Place one request action near the top.', measure: 'Compare qualified inquiries for 30 days with the prior 30 days.', evidenceIds: ['ev1'], hypotheses: ['A shorter form may improve completion.'] }],
    },
  });
  const flattened = merged.clientDocument.blocks.map((block) => block.text);
  expect(flattened).toEqual(merged.sections);
  expect(merged.sections.join(' ')).toContain('The service description is clear');
  expect(merged.sections.join(' ')).toContain('Make the estimate action prominent');
  expect(merged.sections.join(' ')).toContain('Hypotheses to verify — not findings');
  expect(merged.sections.join(' ')).not.toContain('Original deterministic action');
  expect(flattened.indexOf('The service description is clear, but the next step may be hard to notice.')).toBeLessThan(flattened.indexOf('One improvement to try this week'));
  expect(flattened.indexOf('The service description is clear, but the next step may be hard to notice.')).toBeLessThan(flattened.indexOf('Evidence limits'));
});


test('accepted MP output is routed once across observations action measurement and hypotheses', () => {
  const state = sparseM30State();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const review = complimentaryReview(state, org);
  const repeatedFormHypothesis = 'If the existing contact path uses a form, simplify inputs to project type, location and timeline, then verify whether qualified completion improves.';
  const repeatedTrackingHypothesis = 'Track inquiry to appointment to estimate to job won before attributing any result to the page change.';
  const merged = mergeAdapterOutputs(review, {
    integration: { marketingPowerhouse: { executedInference: true } },
    mpModelReview: { modelAttempted: true, modelExecuted: true, outputValidated: true, actuallyUsed: true, attempts: 1, reason: 'validated useful addition used' },
    mpOutput: {
      ownerSummary: 'The remodeling services are clear, while the estimate next step is easy to miss.',
      evidenceFindings: [{ text: 'The page explains remodeling services but the estimate action is buried.', evidenceIds: [review.opportunities[0].evidenceId] }],
      recommendations: [{
        title: 'Make the remodeling estimate action prominent',
        description: 'Place one prominent “Request a Remodeling Estimate” button above the first service paragraph near the top, link it to the existing contact path, and record source, service and qualified status for each inquiry.',
        measure: 'For 30 days, compare qualified estimate inquiries with the prior 30-day baseline; treat improvement as a signal only if inquiry quality is maintained. If volume rises while quality drops, check source, service fit and response handling before expanding; if flat or down, check placement and tracking.',
        evidenceIds: [review.opportunities[0].evidenceId],
        hypotheses: [repeatedFormHypothesis, repeatedTrackingHypothesis, "A clearer next step may improve qualified completion; verify before expanding."],
      }],
      diagnosticStep: {
        step: "Before changing placement, test the existing estimate route on a phone.",
        decisionIfFails: "Fix the existing route before judging placement.",
        decisionIfWorks: "Working route: compare route clicks with completed qualified requests to locate the drop-off.",
        learn: "Whether to fix the route or investigate qualification drop-off.",
      },
      decisionInsight: {
        status: "propose-insight",
        hypothesis: "Customers may abandon after starting the route.",
        alternativeExplanation: "Alternatively, customers might continue by phone or another channel.",
        questionOrTest: "Ask whether one recent customer continued by phone or another channel after starting the route.",
        answerDependentChange: "If they abandoned, investigate completion friction; if they switched channels, measure channel switching before changing placement.",
      },
    },
  });
  const text = merged.sections.join('\n');
  const occurrences = (needle) => (text.match(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  expect(occurrences('simplify inputs to project type, location and timeline')).toBe(0);
  expect(occurrences('Track inquiry to appointment to estimate to job won')).toBe(1);
  expect(occurrences('contact step is below several long sections')).toBe(1);
  expect(text).not.toContain('estimate next step is easy to miss');
  expect(text).not.toContain('The page explains remodeling services but the estimate action is buried.');
  expect(occurrences('Request a Remodeling Estimate')).toBe(1);
  expect(occurrences('compare qualified estimate inquiries with the prior 30-day baseline')).toBe(1);
  expect(occurrences('test the existing estimate route on a phone')).toBe(1);
  expect(text).toContain('Hypothesis: Customers may abandon after starting the route.');
  expect(text).toContain('Alternatively, customers might continue by phone or another channel.');
  expect(text).toContain('Ask whether one recent customer continued that way.');
  expect(text).not.toContain('continued by phone or another channel after starting the route');
  expect(text).toContain('If they abandoned, investigate completion friction; if they switched channels, measure channel switching before changing placement.');
  expect(text).not.toContain('This shows whether to fix the route');
  expect(text).not.toMatch(/Working:\s*Working route:/i);
  expect(text).toContain('Compare route clicks with completed qualified requests to locate the drop-off.');
  expect(occurrences('smartwebadvisors.com/contact/')).toBe(1);
  expect(estimateComplimentaryCapacity(merged.clientDocument).exceedsCapacity).toBe(false);
  const hypothesisIndex = merged.clientDocument.blocks.findIndex((block) => block.text === 'Hypotheses to verify — not findings');
  const firstHypothesisIndex = merged.clientDocument.blocks.findIndex((block) => block.text.includes('Track inquiry to appointment to estimate to job won'));
  expect(firstHypothesisIndex).toBeGreaterThan(hypothesisIndex);

});


test('decision insight condensation preserves unrepeated location and conditional context', () => {
  const parts = compactDecisionInsightParts({
    hypothesis: 'The customer may have misunderstood the service in the first reply.',
    alternativeExplanation: 'Alternatively, the customer could have understood the offer in the first reply but not known what to do next.',
    questionOrTest: 'Ask what happened in the first reply when the customer responded.',
    answerDependentChange: 'If the reply was unclear, revise it; if the customer understood, simplify the next step when the customer responded.',
  });
  expect(parts[2]).toContain('in the first reply');
  expect(parts[2]).toContain('when the customer responded');
  expect(parts[3]).toContain('when the customer responded');
});

test('accepted structured intake MP output asks the direct choice and evidence request once', () => {
  const state = sparseM30State();
  const org = state.organizations.find((item) => item.id === 'inboundreviewrequest');
  const review = complimentaryReview(state, org);
  const question = 'Are you deciding whether to change the page or improve the first follow-up reply?';
  const evidenceRequest = 'Please send one redacted recent inquiry and your first reply.';
  const merged = mergeAdapterOutputs(review, {
    integration: { marketingPowerhouse: { executedInference: true } },
    mpModelReview: { modelAttempted: true, modelExecuted: true, outputValidated: true, actuallyUsed: true, attempts: 2, reason: 'validated useful addition used' },
    mpOutput: {
      ownerSummary: question,
      evidenceFindings: [{ text: 'The owner asked for a complimentary review through the demo inbound form.', evidenceIds: ['ev1'] }],
      intakeSupport: {
        decisionQuestion: question,
        evidenceRequest,
        decisionEvidenceClarifies: 'Whether the inquiry indicates fit or scope questions point to the offer/page',
        firstDecisionPath: 'Clarify the offer and service scope on the public page when the inquiry shows fit confusion',
        secondDecisionPath: 'Test a revised first reply with one clear next step when the next step is unclear',
        limitation: 'One example is directional only and does not prove a pattern.',
      },
      decisionInsight: {
        status: "propose-insight",
        hypothesis: "The next step may never have been offered in the first reply.",
        alternativeExplanation: "Alternatively, the next step could have been clearly offered but hard to complete.",
        questionOrTest: "Ask what happened immediately after the first reply in one redacted example.",
        answerDependentChange: "If no next step was offered, revise the reply; if completion was hard, simplify that step.",
      },
      recommendations: [{
        title: 'Choose the useful evidence',
        description: `${evidenceRequest} Use it to clarify whether the page message or the first response needs attention and decide whether to clarify the page offer or test a different first reply. One example is directional only and does not prove a pattern.`,
        measure: 'No business result is claimed until the owner chooses the decision and supplies this evidence.',
        evidenceIds: [review.sources?.[0]?.evidenceId || 'ev1'],
        hypotheses: [],
      }],
    },
  });
  const text = merged.sections.join('\n');
  const occurrences = (needle) => (text.match(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  expect(occurrences(question)).toBe(1);
  expect(occurrences(evidenceRequest)).toBe(1);
  expect(occurrences('One example is directional only and does not prove a pattern.')).toBe(1);
  expect(text).not.toMatch(/previous reviews|response time|audit|diagnos/i);
  expect(text).not.toMatch(/demo inbound form/i);
  expect(text).toMatch(/review request form/i);
  expect(text).not.toMatch(/clarify Whether|to Clarify|or Test\b/);
  expect(text).not.toContain('Measure: No business result is claimed');
  expect(text).toContain('If the evidence points to the page or offer, clarify the offer and service scope on the public page.');
  expect(text).toContain('If it points to the first reply or next step, test a revised first reply with one clear next step.');
  expect(text).toContain('Ask what happened immediately after the first reply in one redacted example.');
  expect(text).toContain('If no next step was offered, revise the reply; if completion was hard, simplify that step.');
  expect((text.match(/decide whether/g) || []).length).toBeLessThanOrEqual(1);
  expect(estimateComplimentaryCapacity(merged.clientDocument).exceedsCapacity).toBe(false);
});

test('profitability and response-speed questions stay in operator notes outside the client report', () => {
  const state = sparseM30State();
  const org = state.organizations.find((item) => item.id === 'solidrockcontracting');
  const review = complimentaryReview(state, org);
  const merged = mergeAdapterOutputs(review, { integration: { marketingPowerhouse: { executedInference: false } }, mpModelReview: { actuallyUsed: false } });
  expect(merged.operatorNotes.join(' ')).toMatch(/How quickly does the team usually reply/);
  expect(merged.operatorNotes.join(' ')).toMatch(/Which project types are most profitable/);
  expect(merged.sections.join(' ')).not.toMatch(/Which project types are most profitable/);
  expect(merged.sections.join(' ')).toContain('If a form exists, which fields do homeowners complete?');
});

test('unvalidated or weak MP output does not replace the stronger baseline document', () => {
  const merged = mergeAdapterOutputs({
    type: 'complimentary',
    unknowns: [],
    clientDocument: { blocks: [
      { kind: 'heading', text: 'One improvement to try this week', sectionKey: 'primary-action' },
      { kind: 'paragraph', text: 'Add a prominent “Request a Remodeling Estimate” button near the top.' },
      { kind: 'emphasis', text: 'Measure: compare qualified estimate inquiries with the prior 30-day baseline.' },
    ] },
  }, {
    integration: { marketingPowerhouse: { executedInference: true } },
    mpModelReview: { modelAttempted: true, modelExecuted: true, outputValidated: false, actuallyUsed: false, attempts: 2, reason: 'metric drift; baseline preserved' },
    mpOutput: { ownerSummary: 'Weaker model text', recommendations: [{ title: 'Draft a review', description: 'Compare response time.', measure: 'Count reviews.', evidenceIds: ['ev1'], hypotheses: [] }] },
  });
  expect(merged.sections.join(' ')).toContain('Request a Remodeling Estimate');
  expect(merged.sections.join(' ')).not.toContain('Compare response time');
  expect(merged.adapterSynthesis.marketingPowerhouseModelReview.reason).toMatch(/baseline preserved/);
});

test('validated paid MP output uses semantic section keys for decision plan missing evidence and agenda', () => {
  const merged = mergeAdapterOutputs({
    type: 'paid',
    unknowns: [],
    intake: { goal: 'Decide whether to increase qualified remodeling inquiries' },
    clientDocument: { blocks: [
      { kind: 'heading', text: 'Decision and recommendation', sectionKey: 'decision-recommendation' },
      { kind: 'paragraph', text: 'Baseline decision' },
      { kind: 'heading', text: '30/60/90-day action plan', sectionKey: 'plan' },
      { kind: 'bullet', text: 'Baseline plan row' },
      { kind: 'heading', text: 'Evidence limits and unknowns', sectionKey: 'evidence-limits' },
      { kind: 'bullet', text: 'Baseline unknown' },
      { kind: 'heading', text: '45-minute walkthrough agenda', sectionKey: 'agenda' },
      { kind: 'bullet', text: 'Baseline agenda' },
    ] },
  }, {
    integration: { marketingPowerhouse: { executedInference: true } },
    mpModelReview: { actuallyUsed: true, outputValidated: true },
    mpOutput: {
      ownerSummary: 'The estimate path is the first supported bottleneck.',
      evidenceFindings: [],
      decisionSupport: { mainBottleneck: 'The estimate path is the first supported bottleneck.', decisionTradeoff: 'Delay broader spending until the baseline shows whether the narrow action helps.', missingEvidenceDecision: 'Qualified inquiry baseline missing; without it Larry cannot decide whether the change worked.', walkthroughFocus: 'Confirm decision — 10 minutes' },
      recommendations: [{ title: 'Make the estimate action prominent', description: 'Place the estimate action near the top.', measure: 'Compare qualified inquiries with the prior baseline.', evidenceIds: ['ev1'], hypotheses: [] }],
      tradeoffs: ['Delay broader spending until the baseline shows whether the narrow action helps.'],
      planActions: [
        { phase: '30 days', action: 'Place action and tracking', owner: 'Owner', resources: 'One session', measure: 'Record weekly baseline', decisionRule: 'Fix tracking first if incomplete', evidenceIds: ['ev1'] },
        { phase: '60 days', action: 'Review quality', owner: 'Owner', resources: 'Thirty minutes', measure: 'Compare quality', decisionRule: 'Pause if down', evidenceIds: ['ev1'] },
        { phase: '90 days', action: 'Document or stop', owner: 'Owner and Larry', resources: 'Review meeting', measure: 'Compare full period', decisionRule: 'Expand only if quality holds', evidenceIds: ['ev1'] },
      ],
      missingDecisionEvidence: ['Qualified inquiry baseline missing; without it Larry cannot decide whether the change worked.'],
      agenda: ['Confirm decision — 10 minutes', 'Review evidence — 15 minutes', 'Choose actions — 15 minutes', 'Agree review date — 5 minutes'],
    },
  });
  const text = merged.sections.join(' ');
  expect(text).toContain('The decision facing you: Decide whether to increase qualified remodeling inquiries');
  expect(text.indexOf('The decision facing you:')).toBeLessThan(text.indexOf('first supported bottleneck'));
  expect(text).toContain('Evidence-backed bottleneck or decision gap: The estimate path is the first supported bottleneck.');
  expect(text).toContain('Trade-off: Delay broader spending');
  expect(text).toContain('30 days: Place action and tracking');
  expect(text).toContain('Decision rule: Fix tracking first');
  expect(text).toContain('without it Larry cannot decide');
  expect(text).toContain('Confirm decision — 10 minutes');
  expect(text).not.toContain('Baseline plan row');
  expect(text).not.toContain('Baseline agenda');
});


test('changing discovery scope requires fresh visible source and live-scope approval', async () => {
  render(<BusinessDevelopment />);
  fireEvent.click(await screen.findByRole('button', { name: 'Discovery' }));
  const activation = await screen.findByLabelText(/Enable operator-triggered read-only live retrieval/i);
  const territory = screen.getByLabelText(/I approve this territory/i);
  const permission = screen.getByLabelText(/confirmed each source permits/i);
  fireEvent.click(activation);
  fireEvent.click(territory);
  fireEvent.click(permission);
  expect(activation.checked).toBe(true);
  expect(territory.checked).toBe(true);
  expect(permission.checked).toBe(true);
  fireEvent.change(screen.getByLabelText(/US location or Nationwide/i), { target: { value: 'Seattle, WA' } });
  expect(activation.checked).toBe(false);
  expect(territory.checked).toBe(false);
  expect(permission.checked).toBe(false);
});
