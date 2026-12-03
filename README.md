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

## Not included — read before deploying
- **No login/auth.** Only a local session port exists.
- **No mail-submission service.** Campaign sends accumulate in the marketing outbox and are never delivered until a server-side service implements `MailServerSubmissionPort`. The UI says so and never reports "delivered".
- **No payment provider.** Checkout steps are preview-only.
- **ESP connectors are tested against hand-authored fixtures**, not live APIs. The HubSpot widget shape and Mailchimp queued status are unverified.
- See `docs/marketing/KNOWN-ISSUES.md`.
