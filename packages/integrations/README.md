# StackAlign Marketing Connectors (M4)

Server-side contact adapters for Mailchimp Marketing API, HubSpot CRM, and ActiveCampaign API v3. The package has no browser UI, credential persistence, SMTP implementation, or direct campaign-send path.

## Supported operations

| Provider | Read contacts | Upsert CRM/contact record | Provider webhook ingestion |
|---|---:|---:|---|
| Mailchimp | Yes, paginated | Yes, new records start `pending`; existing subscription state is not changed | Normalized event envelope; signature verification is an upstream requirement |
| HubSpot | Yes, paginated | Yes, search-by-email then create/patch | Normalized event envelope; signature verification is an upstream requirement |
| ActiveCampaign | Yes, paginated | Yes, `/contact/sync`; list membership is not written | Normalized event envelope; signature verification is an upstream requirement |

The common `ContactProviderAdapter` is intentionally narrow. Provider-specific campaign authoring, provider-side sending, list membership writes, automation management, and analytics are not claimed as implemented.

## Security and compliance invariants

- Construct adapters only in a trusted server process. Never ship API keys, OAuth access tokens, or ActiveCampaign account API tokens to browser code.
- Supply credentials from a secret manager at runtime. This package does not persist credentials.
- All configured provider endpoints must use HTTPS. Mailchimp's Marketing API is server-to-server; it does not support client-side CORS use.
- Upserts do not grant marketing consent. Mailchimp uses `status_if_new: "pending"`; HubSpot upserts CRM properties without writing subscription preferences; ActiveCampaign uses contact sync without list membership or subscription status.
- `ExternalContact.localConsent` is always `"unknown"`. Provider contact existence, tags, CRM lifecycle state, and subscription state are not converted into StackAlign `ConsentRecord` evidence.
- Do not import a contact into a sendable StackAlign audience without a separately captured, valid local `ConsentRecord` and a successful `AudienceManager.canSend()` check.
- Provider opt-outs/bounces/complaints must be reconciled into the local suppression system before future sends. A provider-side `active`/`subscribed` value must never clear a local suppression or manufacture consent.
- Verify provider-specific webhook signatures at the HTTP ingress before calling `IdempotentWebhookIngestor`. Persist event claims with a unique `(provider,event_id)` key and processing lease; handlers must be idempotent because a crash between side effect and acknowledgement can cause redelivery.
- No tracking pixels are added. First-party click/conversion events remain the meaningful engagement signals.

## Example (server only)

```ts
import { MailchimpAdapter } from "@stackalign/integrations";

const mailchimp = new MailchimpAdapter({
  apiBaseUrl: process.env.MAILCHIMP_API_BASE!,
  accessToken: process.env.MAILCHIMP_ACCESS_TOKEN!,
  audienceId: process.env.MAILCHIMP_AUDIENCE_ID!,
  // Implement with the Node crypto module in the server package.
  subscriberHash: (email) => createHash("md5").update(email).digest("hex"),
});

const page = await mailchimp.listContacts();
```

The caller supplies `createHash` from Node's `node:crypto`; the browser must not calculate credentials or call the Marketing API. OAuth is the appropriate authorization model when connecting third-party Mailchimp accounts; an account API key is only suitable for an integration operating on the key owner's own account.

## API version notes

HubSpot uses date-based API paths. This adapter pins its contact object calls to `/crm/objects/2026-09/contacts`, rather than relying on the legacy `/crm/v3/objects/contacts` path. Upgrade the version only after checking the exact documented path and contract for every endpoint used.

## Pagination

`listContacts(cursor)` returns at most 100 normalized records and an opaque provider cursor. Continue until `nextCursor` is absent. Cursors are provider-specific and must not be persisted as a global cross-provider cursor.

## Error handling

`ConnectorHttpError` includes HTTP status and optional `Retry-After`. Respect provider rate limits and retry only retryable failures with bounded exponential backoff and jitter in the calling job runner. Do not retry non-idempotent operations blindly. Provider response bodies are intentionally not copied wholesale into logs.

## Known integration work

- Add production credential storage, OAuth lifecycle/refresh, tenant isolation, and secret rotation in the server integration service.
- Implement provider-specific webhook signature verification and durable SQL event store.
- Wire suppression reconciliation and contact import through the existing audience compliance service.
- Add contract tests against sandbox/test accounts and provider-specific pagination/rate-limit fixtures.
- HubSpot `hs_email_optout` is mapped as a conservative unsubscribe indicator only; subscription-type preferences need a dedicated subscription-preferences integration before any subscription claims.
- ActiveCampaign custom address fields are account-defined and are not guessed or mapped to `postalAddress`.

## Provider references

- Mailchimp authentication: https://mailchimp.com/developer/marketing/api-concepts/authentication/
- Mailchimp members/import guide: https://mailchimp.com/developer/marketing/build/quickstarts/import-and-export-contacts/
- HubSpot date-based API versioning: https://developers.hubspot.com/changelog/introducing-date-based-api-versioning
- HubSpot CRM contact object guide: https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide
- ActiveCampaign API v3 overview: https://developers.activecampaign.com/reference/overview
- ActiveCampaign contact sync: https://developers.activecampaign.com/reference/create-a-new-contact
