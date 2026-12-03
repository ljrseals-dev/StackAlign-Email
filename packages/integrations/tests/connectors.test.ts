import { describe, expect, it } from "vitest";
import { ActiveCampaignAdapter } from "../src/providers/activecampaign";
import { HubSpotAdapter } from "../src/providers/hubspot";
import { MailchimpAdapter } from "../src/providers/mailchimp";
import { IdempotentWebhookIngestor, type ProviderWebhookEvent, type WebhookEventStore } from "../src/webhooks";
import { scriptedFetch } from "./fixtures/http";

describe("Mailchimp contact adapter", () => {
  it("upserts a pending member and never promotes the member to subscribed", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      { body: { id: "member-1", email_address: "person@example.com", status: "pending", merge_fields: { FNAME: "Pat" }, tags: [] } },
      { body: {} },
    ]);
    const adapter = new MailchimpAdapter({ apiBaseUrl: "https://us1.api.mailchimp.com/3.0", accessToken: "secret", audienceId: "aud-1", subscriberHash: () => "0123456789abcdef0123456789abcdef", fetchImpl });
    const result = await adapter.upsertContact({ email: "Person@Example.com", firstName: "Pat", tags: ["customer"] });
    expect(result.status).toBe("unsubscribed");
    expect(result.localConsent).toBe("unknown");
    const body = calls[0]?.body as Record<string, unknown>;
    expect(body.status_if_new).toBe("pending");
    expect(body.status).toBeUndefined();
    expect(calls).toHaveLength(2);
  });
});

describe("HubSpot contact adapter", () => {
  it("searches by email then patches the existing contact without touching subscription", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      { body: { results: [{ id: "42", properties: { email: "a@example.com" } }] } },
      { body: { id: "42", properties: { email: "a@example.com", firstname: "A", hs_email_optout: "false" } } },
    ]);
    const result = await new HubSpotAdapter({ accessToken: "secret", fetchImpl }).upsertContact({ email: "a@example.com", firstName: "A" });
    expect(result.providerId).toBe("42");
    expect(result.status).toBe("active");
    expect(result.localConsent).toBe("unknown");
    expect(calls[1]?.url).toContain("/crm/objects/2026-09/contacts/42");
    expect((calls[1]?.body as { properties: Record<string, unknown> }).properties.hs_email_optout).toBeUndefined();
  });

  it("recovers a create race by re-searching and patching the existing record", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      { body: { results: [] } }, { status: 409, body: { message: "duplicate email" } },
      { body: { results: [{ id: "raced-1", properties: { email: "a@example.com" } }] } },
      { body: { id: "raced-1", properties: { email: "a@example.com", firstname: "A" } } },
    ]);
    const result = await new HubSpotAdapter({ accessToken: "secret", fetchImpl }).upsertContact({ email: "a@example.com", firstName: "A" });
    expect(result.providerId).toBe("raced-1");
    expect(calls).toHaveLength(4);
    expect(calls[3]?.url).toContain("/raced-1");
  });
});

describe("ActiveCampaign contact adapter", () => {
  it("uses contact/sync and does not write list membership", async () => {
    const { fetchImpl, calls } = scriptedFetch([{ body: { contact: { id: "7", email: "a@example.com", firstName: "A" } } }]);
    const result = await new ActiveCampaignAdapter({ apiBaseUrl: "https://example.api-us1.com", apiToken: "secret", fetchImpl }).upsertContact({ email: "a@example.com", firstName: "A" });
    expect(result.providerId).toBe("7");
    expect(result.localConsent).toBe("unknown");
    expect(calls[0]?.url).toContain("/api/3/contact/sync");
    const contact = (calls[0]?.body as { contact: Record<string, unknown> }).contact;
    expect(contact.lists).toBeUndefined();
    expect(contact.status).toBeUndefined();
  });
});

describe("connector safety", () => {
  it("rejects non-HTTPS provider endpoints", () => {
    expect(() => new ActiveCampaignAdapter({ apiBaseUrl: "http://example.api-us1.com", apiToken: "x" })).toThrow(/HTTPS/);
  });
  it("surfaces provider status and retry metadata", async () => {
    const { fetchImpl } = scriptedFetch([{ status: 429, body: { message: "slow down" }, headers: { "retry-after": "30" } }]);
    await expect(new HubSpotAdapter({ accessToken: "secret", fetchImpl }).listContacts()).rejects.toMatchObject({ status: 429, retryAfter: "30" });
  });
});

describe("webhook ingestion", () => {
  const mkStore = (rows: Map<string, string>): WebhookEventStore => ({
    claim: async (id) => { if (rows.has(id)) return false; rows.set(id, "processing"); return true; },
    markProcessed: async (id) => { rows.set(id, "processed"); },
    release: async (id) => { rows.delete(id); },
  });
  const event: ProviderWebhookEvent = { eventId: "evt-1", provider: "hubspot", eventType: "contact.updated", payload: {} };

  it("deduplicates provider event ids", async () => {
    const calls: string[] = [];
    const ingestor = new IdempotentWebhookIngestor(mkStore(new Map()), { handle: async (e) => { calls.push(e.eventId); } }, () => 1000);
    expect(await ingestor.ingest(event)).toBe("processed");
    expect(await ingestor.ingest(event)).toBe("duplicate");
    expect(calls).toEqual(["evt-1"]);
  });
  it("releases a failed claim so the provider's redelivery is processed", async () => {
    let fail = true;
    const ingestor = new IdempotentWebhookIngestor(mkStore(new Map()), { handle: async () => { if (fail) { fail = false; throw new Error("temporary"); } } }, () => 1000);
    await expect(ingestor.ingest(event)).rejects.toThrow("temporary");
    expect(await ingestor.ingest(event)).toBe("processed");
  });
  it("rejects blank event ids", async () => {
    const ingestor = new IdempotentWebhookIngestor(mkStore(new Map()), { handle: async () => undefined });
    await expect(ingestor.ingest({ ...event, eventId: "  " })).rejects.toThrow(/eventId/);
  });
});
