# StackAlign Audience Manager and Consent Gate (M2)

## Package boundary

`@stackalign/audience-manager` is a Marketing Studio package. It depends on Dexie and React only. It does not import the mail sync engine, JMAP client/adapter, mail storage, or the mail client's outbox. Campaign-engine integration must call `AudienceManager.canSend()` through this package's public API.

## IndexedDB schema

The `stackalign-marketing-audience` Dexie database contains `contacts`, `tags`, `segments`, `consentRecords`, and `suppression`. Contact email is unique. Consent evidence is append-only at the service layer: capture adds a record; withdrawal adds a withdrawal record and a suppression entry rather than mutating or deleting the original grant.

## Consent capture trust boundary

`captureConsent()` atomically writes the contact and its consent record. The record stores timestamp, source, IP, user agent, jurisdiction, purpose, status, and the exact consent text shown. `ConsentCaptureContext.ip` must be populated by a trusted server/request boundary; never accept an IP address from a form field or trust the demo fixture in production. The form component receives the trusted context from its host.

## Mandatory campaign gate

A send request is blocked unless the sender is authenticated, the List-Unsubscribe header is present, and every recipient exists, is active and unsuppressed, has a postal address, and has a complete latest affirmative marketing-consent record. A missing or invalid recipient blocks the entire requested send; partial delivery is not returned.

## Jurisdiction policy

The product applies a stricter opt-in requirement across all configured jurisdictions. The policy helper models GDPR objections as immediate, CAN-SPAM unsubscribe processing within ten business days, CCPA opt-out processing within fifteen business days, and CASL unsubscribe-link validity for sixty days. These are product workflow deadlines, not a complete legal analysis. Obtain jurisdiction-specific counsel before production use; law and guidance can change and applicability depends on facts.

## Segment resolution

Segments support indexed status, jurisdiction and multi-entry tag constraints, followed by deterministic residual predicates for creation time and email. `match: all` requires every filter; `match: any` requires at least one.

## Validation

- Vitest: consent gate, missing address, missing consent, withdrawn/suppressed recipient, sender authentication, List-Unsubscribe, segment resolution and jurisdiction deadlines.
- Playwright: opt-in form submits and stores the complete `ConsentRecord` in IndexedDB.
- The demo IP is TEST-NET fixture data only. Production requires server-derived request metadata and rate limiting/CSRF protection at the form endpoint.
