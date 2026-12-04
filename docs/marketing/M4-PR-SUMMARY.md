# M4 summary

`@stackalign/integrations` adds Mailchimp, HubSpot and ActiveCampaign connectors behind one `Connector` interface (injected fetch, HTTPS-only), HMAC/shared-secret webhook verification and an idempotent receiver that dedupes by event id. Opens are always labelled unreliable. See `M4-VALIDATION.md` for what was executed and `M4-SPEC-CONFLICTS.md` for deviations.
