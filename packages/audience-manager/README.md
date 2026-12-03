# @stackalign/audience-manager

Marketing Studio audience storage and compliance gate. This package is deliberately isolated from mail synchronization, JMAP adapters, and mail storage.

## Public API

- `getAudienceDatabase()` — Dexie database with contacts, tags, segments, consentRecords, and suppression stores.
- `captureConsent(input, trustedContext)` — atomically writes a contact and complete consent evidence.
- `withdrawConsent(contactId, context)` — appends withdrawal evidence, marks the contact unsubscribed, and creates a suppression entry.
- `new AudienceManager().canSend(campaign)` / `new ComplianceGate().canSend(campaign)` — hard-stop pre-send gate.
- `resolveSegment(segment)` — deterministic segment resolution.
- `ConsentCaptureForm` — reusable React opt-in form that stores the exact displayed consent copy.
- `JURISDICTION_POLICIES`, `unsubscribeDeadline()`, and `unsubscribeLinkExpiresAt()` — operational policy helpers.

## Important security contract

`ConsentCaptureContext.ip` must come from a trusted server-side request boundary. It must never be collected from a client form field. The included demo uses TEST-NET fixture data and is not a production IP-resolution implementation.
