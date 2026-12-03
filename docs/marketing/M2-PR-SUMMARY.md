# M2 — Audience Manager + Consent Gate

## Scope delivered

- `packages/audience-manager`: contact, tag, segment, consent and suppression contracts.
- Dexie database with five indexed stores.
- Atomic contact + consent capture and append-only withdrawal evidence.
- Segment resolver using indexed Dexie constraints and residual filter predicates.
- `AudienceManager.canSend()` / `ComplianceGate.canSend()` hard-stop gate for consent, suppression, active status, postal address, List-Unsubscribe and sender authentication.
- Jurisdiction unsubscribe policy helpers for GDPR, CCPA, CAN-SPAM and CASL.
- Reusable React consent capture form and a dedicated verification page.
- Vitest and Playwright coverage.

## Explicit limits

- This package does not send email and does not integrate a campaign scheduler; those belong to M3.
- The opt-in demo uses a TEST-NET IP fixture. Production must inject server-derived IP and enforce CSRF, bot mitigation and rate limits.
- Policy helpers encode the product's requested operational deadlines; they are not legal advice or a full compliance determination.
- Full automated test/build results depend on installing the workspace dependencies. Report actual command results in `M2-VALIDATION.md`.
