# StackAlign Email

One product: a local-first webmail client with an integrated Marketing Studio rail.

```
StackAlign Email  (apps/workspace, entry: index.html)
├─ Mail            eager · sync-engine, jmap-adapter, mail store
└─ Marketing Studio  lazy · five views, never loaded until opened
   ├─ Campaigns    page-editor · campaign-engine · marketing-send-bridge
   ├─ Funnels      funnel-builder (8 starter funnels)
   ├─ Audience     audience-manager (contacts, ConsentRecords, suppression)
   ├─ Automation   marketing-automation (+ Discourse/Reddit community pollers)
   └─ Analytics    analytics (clicks-based attribution, funnel conversion)
packages/integrations  Mailchimp, HubSpot, ActiveCampaign connectors + webhook receiver
```

Boundaries: Marketing Studio never imports the sync engine, JMAP adapter or mail store; the mail client never imports Marketing Studio. Only `apps/workspace` composes them.

## Quick start
```bash
pnpm install
pnpm dev          # workspace at /  (mail-only build: /mail.html)
pnpm check        # typecheck + unit tests
pnpm build && pnpm budget
pnpm exec playwright test   # set PW_CHROMIUM_EXECUTABLE if your Chromium differs
```

## Invariants (enforced by code and tests)
- Every campaign passes `AudienceManager.canSend()` before leaving "scheduled", re-checked at dispatch.
- Every opt-in stores a full ConsentRecord with the exact consent text shown.
- No tracking pixels. Opens are labelled unreliable (Apple MPP) and are never a metric, trigger or condition.
- The campaign engine does not speak SMTP; sends go to a durable outbox.
- Webhooks are verified (HMAC/shared secret) and deduplicated by event id.
- Unimplemented features throw a typed NOT_IMPLEMENTED / NOT_SUPPORTED error.
- Mail initial bundle ≤ 150 KB gzip (currently ~87 KB; `pnpm budget`).

## Running with delivery (server)
```bash
pnpm build
SMTP_URL=smtps://user:pass@smtp.example.com FROM_ADDRESS=news@example.com \
API_TOKEN=<24+ chars> UNSUBSCRIBE_SECRET=<24+ chars> PUBLIC_BASE_URL=https://mail.example.com \
ADMIN_USER=admin ADMIN_PASSWORD_HASH='scrypt$...' TRUST_PROXY=1 STATIC_DIR=dist \
node --import tsx packages/mail-submission/src/server-main.ts
```
Open the server URL, go to Campaigns, sign in, and use **Send queued now**. See `packages/mail-submission/src/server-main.ts` for generating the password hash. Put TLS in front of the server.

## Docs
`docs/marketing/`: editor, campaign, funnel and compliance guides; per-provider ESP setup; `THREAT-MODEL.md`; `M4-SPEC-CONFLICTS.md`; `MILESTONE-STATUS.md`; `KNOWN-ISSUES.md`. SBOM: `release/sbom.cdx.json`.

## Not included — read before deploying
- Public funnel pages are not hosted; checkout is preview-only (no payments).
- The mail client has no login of its own.
- ESP connectors were tested against hand-written fixtures only, and the HubSpot widget payload is unverified.
- Server state is a single-process JSON file.
- Full list: `docs/marketing/KNOWN-ISSUES.md`.
