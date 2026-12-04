# Spec conflicts surfaced

1. **Mailchimp `queued_reason`** appears in the original spec but not in Mailchimp's API docs. Implemented the documented enums instead; a scheduled campaign maps to `queued` without a reason.
2. **HubSpot webhook subscription**: target URLs are set in the developer app, so `subscribeWebhooks` throws `NOT_SUPPORTED` rather than pretending.
3. **ActiveCampaign send**: no send action is exposed by the connector; it throws `NOT_SUPPORTED`.
4. **canSend recipient address** (fixed): the gate checked the recipient's postal address; CAN-SPAM requires the sender's. It now requires a sender profile (`fromName`, `physicalAddress`).
5. **Sync core**: `packages/sync-engine/src/outbox.ts` is unchanged from the original (apart from the rebrand rename). The earlier type fix was reverted because it dropped fields; the type error was fixed in `packages/storage` instead.
6. **Server needed for delivery**: the outbox lives in the browser, so SMTP submission needs a server (`packages/mail-submission`); content is rendered in the browser and posted over authenticated HTTP.
