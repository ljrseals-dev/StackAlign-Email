# M4 — Marketing platform connectors

## Scope

Adds a separate `@stackalign/marketing-connectors` package with server-side contact adapters for Mailchimp Marketing API, HubSpot CRM (date-based `/2026-09/` contacts API), and ActiveCampaign API v3. It also adds a provider-neutral webhook event envelope and a durable-store interface for idempotent webhook processing.

## Implementation

- Paginated contact reads for all three providers.
- Contact upsert: Mailchimp member upsert (new records `pending`), HubSpot email search + create/patch, ActiveCampaign `/contact/sync`.
- HTTPS-only endpoint validation, injected server-side fetch, request timeout, bounded provider error details, and `Retry-After` exposure.
- Provider contact status is normalized conservatively; local consent remains `unknown` for every external record.
- Upsert methods do not write marketing subscription preferences or list membership.
- Webhook ingestor claims event IDs, marks successful events processed, releases failed claims for retry, and documents the required durable unique-key/lease implementation.

## Boundary checks

The connector package does not import `sync-engine`, `jmap-client`, or mail `storage`; it does not import or call SMTP; it does not modify the protected mail packages. The campaign engine continues to use the internal StackAlign send bridge, not external provider send APIs.

## Validation

See `M4-VALIDATION.md`. Source-level tests are authored for request paths, consent-safe payloads, provider error propagation, HTTPS enforcement, webhook deduplication, and retry after handler failure. Full Vitest/typecheck/build execution depends on installing the workspace dependencies and remains unverified in this environment.
