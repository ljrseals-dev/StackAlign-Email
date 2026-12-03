# M3 — Campaign Engine + Internal Send Boundary

## Included

- `@stackalign/campaign-engine`: campaign, send, and variant types; Dexie persistence; lifecycle state machine; compliance-gated scheduled dispatch; scheduler worker entrypoint; timezone scheduling; deterministic A/B assignment/splitting; click-only winner selection; optional remainder dispatch; hourly rate limiter; backend-neutral send interface.
- Stable per-recipient job IDs and idempotency keys; transactionally claimed `dispatching` state with stale-claim recovery.
- `@stackalign/marketing-send-bridge`: dedicated durable `marketingOutbox` and internal bridge to a mail-server submission port. No SMTP/JMAP implementation or imports of protected mail packages.
- M3 acceptance harness page and Playwright scenario that advances the browser clock by 60 seconds and asserts exactly one accepted send.
- Tests for schedule rejection, invalid transitions, mandatory compliance re-check, idempotency identifiers, pause/resume, A/B sample/winner/remainder, and recipient-local 09:00.

## Protected boundaries

The campaign engine imports only `@stackalign/audience-manager` and Dexie. The send bridge imports the campaign contract and Dexie. Neither imports `sync-engine`, `jmap-client`, or mail `storage`. Neither contains SMTP or JMAP protocol code. The server-side submission port owns transport integration.

## Validation status

- IMPLEMENTED: source packages, local durable outbox bridge, test suite, and browser acceptance harness authored.
- PASSED: TypeScript source syntax transpilation (no syntax diagnostics).
- NOT RUN: Vitest, full TypeScript project-reference check, Playwright, production build. Dependencies are not installed in this workspace and package-registry access is unavailable in this session.
- REQUIRES-INTEGRATION: concrete server-side `MailServerSubmissionPort`; shared distributed idempotency/reconciliation; persistent cross-worker rate limiter; per-timezone recipient batch dispatch.

This milestone does not claim production mail-server connectivity or host validation.
