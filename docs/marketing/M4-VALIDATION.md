# M4 validation (executed results only)

- `pnpm exec vitest run packages/integrations` → 33 passed.
- Mailchimp status mapping was checked against the documented enums (campaign `status`: save, paused, schedule, sending, sent, canceled, canceling, archived; `delivery_status.status`: delivering, delivered, canceling, canceled). The earlier `queued_reason` field is not documented and was removed.
- HubSpot: `POST /marketing/emails/2026-09` body fields (`name`, `subject`, `from`, `to.contactLists`, `content.{templatePath, widgets, widgetContainers, flexAreas}`) match the published reference. **The inner shape of each widget is not defined in that reference**, so the widget payload is unverified.
- No live API call was made to any provider; fixtures are hand-written.
