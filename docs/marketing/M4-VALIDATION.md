# M4 validation report

## Implemented

- Three provider adapters with pagination and contact upsert.
- Credentials supplied at construction and not persisted by this package.
- HTTPS endpoint validation and fetch timeout.
- Mailchimp new-member upsert is pending, not subscribed.
- HubSpot contact upsert does not write subscription preferences.
- ActiveCampaign contact sync does not write list membership or status.
- External records explicitly carry `localConsent: "unknown"`.
- Webhook claim/mark/release contract supports deduplication and retry after handler failure.
- Unit tests authored in `packages/marketing-connectors/tests/connectors.test.ts`.

## Not verified in this environment

- Vitest execution, full TypeScript project build, lint, and Vite build.
- Live API calls against Mailchimp, HubSpot, or ActiveCampaign sandbox accounts.
- OAuth authorization/refresh, provider webhook signatures, durable database event store, production secrets management, rate-limit job orchestration, and cross-tenant isolation.
- Provider-specific subscription preferences and suppression reconciliation.

## Explicit non-claims

- This is not a production-ready ESP sending connector.
- No provider-side campaign creation, scheduling, delivery, or analytics API is implemented.
- No provider subscription status is treated as proof of StackAlign consent.
- No webhook endpoint is exposed by this package; ingress authentication is an integration responsibility.

## Checks executed in the reconstructed workspace

- Focused strict TypeScript check for all M4 source and test files: **PASS**, using temporary local Vitest/Dexie-free declarations and the actual StackAlign audience type module. This is not a full workspace dependency typecheck.
- TypeScript source transpilation: **PASS**, 7 source files, zero syntax diagnostics.
- Runtime smoke checks with injected mock fetch: **PASS** for Mailchimp pending-only upsert, HubSpot `/2026-09/` contact search/create path, ActiveCampaign contact-only sync, and webhook event deduplication.
- Full Vitest suite: **NOT RUN** (Vitest and workspace dependencies are not installed).
- Live provider API/sandbox calls: **NOT RUN**.
- M4 patch application against the exact M1–M3 source ZIP: **PASS**; the patched tree matched the completed M4 working tree byte-for-byte.
- Protected-package/SMTP source boundary scan: **PASS**.
- Additional runtime smoke check: **PASS** for HubSpot's duplicate-create race recovery (HTTP 409 → re-search → patch).
