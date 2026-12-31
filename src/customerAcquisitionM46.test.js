/**
 * @jest-environment node
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const prospect = require('../server/prospectDiscovery');
const { seedDemoState } = require('./bizdevLogic');
const { createOutreachSequence, outreachConsentBlockedOrganizations, outreachEligibleOrganizations, outreachEligibility } = require('./bizdevOutreach');

const NOW = '2026-02-05T12:00:00.000Z';

function useQueue() {
  process.env.FLEET_AI_QUEUE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'm46-queue-')), 'queue.json');
}

async function importConsentedProspect(state) {
  const config = {
    enabled: true,
    operatorApproved: true,
    targetIndustries: ['Home Services'],
    serviceArea: 'Demo County',
    retrieveWebsites: false,
    approvedSources: [{ id: 'consented-csv', label: 'Consented fictional CSV', type: 'manual-csv', format: 'csv', inlineContent: 'name,industry,servicearea,website,email,marketingconsent,consentbasis,consentcapturedat,fact\nConsenting Remodeling Co,Home Services,Demo County,consentingremodeling.example,owner@consentingremodeling.example,true,fictional inbound consent record,2026-02-01,The estimate action is buried below long sections.', enabled: true, permissionConfirmed: true, operatorApproved: true, retrieveWebsites: false }],
  };
  const preview = await prospect.previewProspectDiscovery(state, { config }, NOW);
  const keys = preview.rows.filter((row) => row.importable).map((row) => row.key);
  const result = prospect.importApprovedProspects(state, { config, candidates: preview.rows, keys }, NOW);
  return { result, orgId: result.imported[0]?.organizationId };
}

describe('Milestone 4.6 acquisition consent and local-preview regressions', () => {
  beforeEach(() => {
    useQueue();
    process.env.MP_PRIVATE_PILOT = '1';
  });

  test('approved-source consent fields are preserved on the imported contact and permit a fictional sequence', async () => {
    const state = seedDemoState();
    const { orgId } = await importConsentedProspect(state);
    expect(orgId).toBeTruthy();
    const contact = state.contacts.find((item) => item.organizationId === orgId);
    expect(contact.marketingConsent).toBe(true);
    expect(contact.consent).toMatchObject({ marketing: true, basis: 'fictional inbound consent record' });
    const org = state.organizations.find((item) => item.id === orgId);
    org.evidenceReviewedAt = NOW;
    org.evidenceReviewedBy = 'operator test';
    const updated = createOutreachSequence(state, orgId, NOW);
    const first = updated.outreachMessages.find((item) => item.organizationId === orgId && item.step === 1);
    expect(first.consent.granted).toBe(true);
    expect(first.suppressionChecked).toBe(true);
    expect(first.unsubscribeHandling).toMatch(/unsubscribe/);
    expect(first.body).toMatch(/reply “no” or “unsubscribe”/);
    expect((first.body.match(/reply “no” or “unsubscribe”/g) || []).length).toBe(1);
    expect(first.body).toMatch(/checked before every step/);
    expect(first.body).not.toMatch(/simulation|simulated/i);
  });

  test('a contact address or referral context without marketing consent cannot create or approve outreach', () => {
    const state = seedDemoState();
    const contact = state.contacts.find((item) => item.organizationId === 'solidrockcontracting');
    delete contact.marketingConsent;
    delete contact.consent;
    expect(() => createOutreachSequence(state, 'solidrockcontracting', NOW)).toThrow(/explicit marketing consent is missing/i);
    expect(outreachEligibleOrganizations(state, NOW).some((org) => org.id === 'solidrockcontracting')).toBe(false);
    expect(outreachConsentBlockedOrganizations(state, NOW).map((org) => org.id)).toContain('solidrockcontracting');
    const eligibility = outreachEligibility(state, { organizationId: 'solidrockcontracting', recipient: contact.email, sender: 'larry@smartwebadvisors.example', scheduledFor: NOW, step: 1, status: 'draft' }, NOW);
    expect(eligibility).toMatchObject({ ok: false, reason: 'missing-marketing-consent', final: true });
  });

  test('editing preserves operator spacing and punctuation in subject and body', () => {
  let state = seedDemoState();
  state = createOutreachSequence(state, 'solidrockcontracting', NOW);
  const message = state.outreachMessages[0];
  const subject = 'A review idea for Solid Rock Contracting — edited with  spacing';
  const body = `${message.body}

Second paragraph   keeps intentional spacing.`;
  state = require('./bizdevOutreach').editOutreachMessage(state, message.id, { subject, body }, NOW);
  expect(state.outreachMessages[0].subject).toBe(subject);
  expect(state.outreachMessages[0].body).toBe(body);
});

test('all timed follow-up previews include unsubscribe handling before any simulated delivery', () => {
    const state = createOutreachSequence(seedDemoState(), 'solidrockcontracting', NOW);
    expect(state.outreachMessages).toHaveLength(3);
    for (const message of state.outreachMessages) {
      expect(message.body).toMatch(/reply “no” or “unsubscribe”/);
      expect((message.body.match(/reply “no” or “unsubscribe”/g) || []).length).toBe(1);
      expect(message.status).toBe('draft');
      expect(message.sentAt).toBeUndefined();
    }
  });
});
