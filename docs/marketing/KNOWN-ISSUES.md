# Known issues

Fixed since v1.0.0: sender-address gate; sync-engine edit reverted (file matches the original); SMTP delivery; login/CSRF; lint warnings; legacy database migration; Mailchimp status mapping; SBOM and release workflow.

Remaining:
1. **HubSpot widget payload unverified**; no connector was run against a live provider and fixtures are hand-written.
2. **Public funnel pages are not hosted** by the server; only `POST /public/optin` exists. Funnels run as an in-app preview.
3. **No payment provider**; checkout is preview-only.
4. **Server state is a JSON file, single process**; sessions and rate limits are in memory. Use a shared store for more than one instance.
5. **Delivery is browser-driven**: "Send queued now" must be clicked in an open workspace (the outbox lives in the browser). A server-side scheduler would need server-side audience storage.
6. **Consent records live in the browser's IndexedDB**, so they are not tamper-evident.
7. **The mail client itself has no login**; only Marketing Studio delivery uses the server session. Mail JMAP credentials handling is unchanged from the original.
8. Release workflow and SBOM were not run in GitHub Actions; the SBOM was generated locally with cdxgen (341 components) and the workflow YAML only parses. Cosign signing is untested.
9. The lazy Dexie "database" chunk is about 33 KB gzip (not in the initial bundle).
