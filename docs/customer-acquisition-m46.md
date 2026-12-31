# Milestone 4.6 — customer acquisition and follow-up

Milestone 4.6 strengthens the existing fictional acquisition workflow inside the Fleet app. It remains local-preview-only: nothing sends email, writes a calendar, books a real appointment, charges a card, writes a CRM/provider or uses hosted inference.

## Working workflow

- Prospects keep Milestone 4.4 evidence ranking rules. Requested reviews and interested replies enter the review lane first; warm referral introductions stay ahead of generic research; research holds suppress draft/contact tasks.
- Drafts remain personalized and editable. Editing invalidates exact-copy approval. Approval is local evidence of operator review only and never sends.
- Supervised follow-up creates editable day 1/5/12 tasks with a simulated clock. Each step is separately approved, queued and locally dispatched only after the prior simulated delivery is confirmed.
- Every follow-up preview now states that the recipient may reply “no” or “unsubscribe” and that consent, opt-outs and replies are checked before every simulated step.
- A contact address, source score, referral context or evidence review is **not consent**. Sequences require an explicit recorded marketing-consent field on the contact. Fictional approved sources may carry `marketingconsent`, `consentbasis` and `consentcapturedat`; import preserves them as contact consent metadata.
- Suppression/do-not-contact remains first-class. Reply, opt-out, bounce, complaint, booking and conversion stop remaining follow-up. Cancellation/refund paths cancel fulfillment while preserving audit history.
- Simulated availability supports appointment preview, booking, reschedule, completion and cancellation without an external calendar write.
- Mock checkout supports paid consulting handoff, idempotent events, blocked incomplete intake, failure/cancel/refund rehearsal and delivery-task cancellation. No card data or payment provider exists.
- Marketing Powerhouse complimentary reviews and comprehensive paid assessments both retain deterministic local integration labels. Business Growth Advisor remains a schema-v2 manual/local handoff, not a hosted write.

## Repeatable verification

Run from the repository root on Windows, Linux or macOS:

```powershell
npm ci
node scripts\verify-m46-journey.cjs
```

or `npm run verify:m46`. The harness uses only in-memory fictional `.example` records. It verifies:

1. Inbound Review Request Co enters the requested-review lane first;
2. Solid Rock does not receive contradictory draft-plus-collect actions;
3. missing marketing consent blocks outreach even when contact/evidence fit exists;
4. day 1/5/12 previews are editable, unsent, consent-bound and include unsubscribe handling;
5. editing invalidates approval;
6. simulated local dispatch does not create a real delivery;
7. reply stops remaining follow-up and routes to review;
8. research hold outranks consent;
9. unsubscribe suppression is recorded;
10. mock calendar preview/reschedule/cancel causes no external write;
11. complimentary and paid report/PDF generation is consistent for both Inbound Review Request Co and Solid Rock Contracting;
12. Marketing Powerhouse/Business Growth Advisor integration labels and schema-v2 handoff stay truthful;
13. paid consulting handoff is idempotent and refund/cancel preserves audit while cancelling delivery.

A pass does not verify real deliverability, spam law compliance, live consent capture, real calendars, real payments, production persistence or hosted adapter behavior.

## Operator boundary

Before any future live use, Larry must separately approve the exact consent source/language, suppression synchronization, sender identity, unsubscribe mechanism, provider terms, calendar provider, payment provider, data-retention policy and activation runbook. Those are outside this fictional build and remain disabled server-side.
