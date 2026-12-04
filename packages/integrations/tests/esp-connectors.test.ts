import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ActiveCampaignConnector, ConnectorError, EspWebhookReceiver, HubSpotConnector, InMemoryWebhookEventStore, MailchimpConnector, WebhookRejectedError, ensureFooter, mapDocumentToWidgets, type EspEvent } from "../src";
import { campaignInput, compliance, scriptedFetch, SECRET } from "./fixtures/http";

const MC_BASE = "https://us1.api.mailchimp.com/3.0";
const mailchimp = (fetchImpl: typeof fetch) => new MailchimpConnector({ apiBaseUrl: MC_BASE, accessToken: "tok", webhookSecret: SECRET, fetchImpl });
const ac = (fetchImpl: typeof fetch, extra = {}) => new ActiveCampaignConnector({ apiBaseUrl: "https://acct.api-us1.com", apiToken: "tok", webhookSecret: SECRET, fetchImpl, ...extra });

describe("input guards", () => {
  it("refuses to hand a campaign to an ESP without the local compliance assertion", async () => {
    const { fetchImpl, calls } = scriptedFetch([]);
    await expect(mailchimp(fetchImpl).createCampaign({ ...campaignInput, compliance: { ...compliance, gate: "failed" as never } })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(mailchimp(fetchImpl).createCampaign({ ...campaignInput, postalAddress: " " })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(calls).toHaveLength(0);
  });
});

describe("MailchimpConnector", () => {
  it("creates a campaign with open tracking off, then uploads content that carries unsubscribe + postal address", async () => {
    const { fetchImpl, calls } = scriptedFetch([{ body: { id: "cmp-1" } }, { body: {} }]);
    expect(await mailchimp(fetchImpl).createCampaign(campaignInput)).toBe("cmp-1");
    expect(calls[0]).toMatchObject({ method: "POST", url: `${MC_BASE}/campaigns` });
    expect((calls[0]!.body as any).recipients.list_id).toBe("list-1");
    expect((calls[0]!.body as any).tracking.opens).toBe(false);
    expect(calls[1]).toMatchObject({ method: "PUT", url: `${MC_BASE}/campaigns/cmp-1/content` });
    const html = (calls[1]!.body as { html: string }).html;
    expect(html).toContain("*|UNSUB|*");
    expect(html).toContain("1 Main St, Boston, MA 02110");
    expect(calls[0]!.headers.authorization).toBe("Bearer tok");
  });
  it("ensureFooter is idempotent", () => {
    const once = ensureFooter("<body></body>", "1 Main St");
    expect(ensureFooter(once, "1 Main St")).toBe(once);
  });
  it("reports the DKIM/authentication requirement before first send", async () => {
    const bad = scriptedFetch([{ body: { domains: [{ domain: "example.com", verified: true, authenticated: false }] } }]);
    const report = await mailchimp(bad.fetchImpl).preSendRequirements("news@example.com");
    expect(report.ready).toBe(false);
    expect(report.requirements[0]).toMatchObject({ id: "sender-domain-authenticated", met: false });
    const unknown = scriptedFetch([{ body: { domains: [] } }]);
    expect((await mailchimp(unknown.fetchImpl).preSendRequirements("news@example.com")).requirements[0]!.detail).toMatch(/not registered/);
    const good = scriptedFetch([{ body: { domains: [{ domain: "example.com", verified: true, authenticated: true }] } }, { body: { is_ready: true, items: [] } }]);
    expect((await mailchimp(good.fetchImpl).preSendRequirements("news@example.com", "cmp-1")).ready).toBe(true);
  });
  it("sends via /actions/send after the checklist passes and reports sending", async () => {
    const { fetchImpl, calls } = scriptedFetch([{ body: { is_ready: true } }, { status: 204 }, { body: { status: "sending" } }]);
    expect(await mailchimp(fetchImpl).sendCampaign("cmp-1")).toEqual({ externalId: "cmp-1", state: "sending" });
    expect(calls[1]).toMatchObject({ method: "POST", url: `${MC_BASE}/campaigns/cmp-1/actions/send` });
  });
  it("blocks send when the checklist fails (no send call made)", async () => {
    const { fetchImpl, calls } = scriptedFetch([{ body: { is_ready: false } }]);
    await expect(mailchimp(fetchImpl).sendCampaign("cmp-1")).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(calls).toHaveLength(1);
  });
  it("maps documented Mailchimp statuses: schedule→queued, sending/delivering→sending, sent/delivered→sent, anything else→unknown", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ status: "schedule" }, "queued"], [{ status: "sending" }, "sending"], [{ status: "save", delivery_status: { status: "delivering" } }, "sending"],
      [{ status: "sent" }, "sent"], [{ status: "save", delivery_status: { status: "delivered" } }, "sent"], [{ status: "paused" }, "unknown"],
    ];
    for (const [body, state] of cases) {
      const { fetchImpl } = scriptedFetch([{ body: { is_ready: true } }, { status: 204 }, { body }]);
      expect(await mailchimp(fetchImpl).sendCampaign("cmp-1")).toEqual({ externalId: "cmp-1", state });
    }
  });
  it("labels opens unreliable and sums bounces", async () => {
    const { fetchImpl } = scriptedFetch([{ body: { emails_sent: 10, opens: { opens_total: 9 }, clicks: { clicks_total: 4, unique_clicks: 3 }, bounces: { hard_bounces: 1, soft_bounces: 2, syntax_errors: 0 }, unsubscribed: 1, abuse_reports: 0 } }]);
    const stats = await mailchimp(fetchImpl).getCampaignStats("cmp-1");
    expect(stats).toMatchObject({ sent: 10, clicks: 4, uniqueClicks: 3, bounces: 3, opens: { count: 9, reliability: "unreliable-apple-mpp" } });
  });
  it("registers a webhook whose URL carries the secret; propagates provider errors", async () => {
    const { fetchImpl, calls } = scriptedFetch([{ body: { id: "wh-1" } }]);
    const sub = await mailchimp(fetchImpl).subscribeWebhooks("https://hooks.example.com/esp/mailchimp", "list-1");
    expect(sub).toEqual({ id: "wh-1", url: "https://hooks.example.com/esp/mailchimp" });
    expect((calls[0]!.body as { url: string }).url).toContain(`s=${SECRET}`);
    const err = scriptedFetch([{ status: 400, body: { detail: "bad" } }]);
    await expect(mailchimp(err.fetchImpl).subscribeWebhooks("https://hooks.example.com/x", "list-1")).rejects.toMatchObject({ status: 400 });
    await expect(mailchimp(fetchImpl).subscribeWebhooks("http://hooks.example.com/x", "list-1")).rejects.toThrow(/HTTPS/);
  });
  it("rejects weak webhook secrets and non-data-center hosts", () => {
    const { fetchImpl } = scriptedFetch([]);
    expect(() => new MailchimpConnector({ apiBaseUrl: MC_BASE, accessToken: "t", webhookSecret: "short", fetchImpl })).toThrow(/at least/);
    expect(() => new MailchimpConnector({ apiBaseUrl: "https://evil.example.com/3.0", accessToken: "t", webhookSecret: SECRET, fetchImpl })).toThrow(/data-center/);
  });
});

describe("HubSpotConnector", () => {
  const NOW = 1_800_000_000_000;
  const mk = (fetchImpl: typeof fetch) => new HubSpotConnector({ accessToken: "tok", clientSecret: "client-secret", webhookUrl: "https://hooks.example.com/esp/hubspot", fetchImpl, now: () => NOW, templatePath: "@hubspot/email/dnd/plain_email.html" });
  const doc = { schemaVersion: 1 as const, id: "d", title: "t", mode: "email" as const, updatedAt: "x", blocks: [{ id: "h-1", type: "heading" as const, props: { text: "Hi", level: 1, align: "left" } }, { id: "b 2", type: "button" as const, props: { text: "Go", href: "javascript:alert(1)", align: "center" } }] };

  it("maps PageDocument blocks to widgetContainers and creates via POST /marketing/emails/2026-09", async () => {
    const { fetchImpl, calls } = scriptedFetch([{ status: 201, body: { id: "987" } }]);
    const id = await mk(fetchImpl).createCampaign({ ...campaignInput, html: undefined, document: doc });
    expect(id).toBe("987");
    expect(calls[0]).toMatchObject({ method: "POST", url: "https://api.hubapi.com/marketing/emails/2026-09" });
    const body = calls[0]!.body as any;
    expect(body.content.widgetContainers.main.widgets).toEqual(["sa_h_1", "sa_b_2"]);
    expect(body.content.widgets.sa_h_1.body.html).toContain("Hi");
    expect(JSON.stringify(body)).not.toContain("javascript:");
    expect(body.to.contactLists.include).toEqual(["list-1"]);
  });
  it("mapDocumentToWidgets gives stable ids", () => {
    expect(Object.keys(mapDocumentToWidgets(doc, () => "x").widgets)).toEqual(["sa_h_1", "sa_b_2"]);
  });
  it("sends a list email via publish and a single recipient via single-send", async () => {
    const { fetchImpl, calls } = scriptedFetch([{ status: 204 }, { body: { status: "PENDING", statusId: "st-1" } }]);
    const c = mk(fetchImpl);
    expect(await c.sendCampaign("987")).toEqual({ externalId: "987", state: "sending" });
    expect(calls[0]).toMatchObject({ method: "POST", url: "https://api.hubapi.com/marketing/emails/2026-09/987/publish" });
    expect(await c.sendSingle({ emailId: 987, to: "a@example.com", sendId: "once" })).toEqual({ status: "PENDING", statusId: "st-1" });
    expect(calls[1]!.url).toBe("https://api.hubapi.com/marketing/email-campaigns/2026-09/single-send");
    expect((calls[1]!.body as any).message.sendId).toBe("once");
  });
  it("reads stats and labels opens unreliable", async () => {
    const { fetchImpl } = scriptedFetch([{ body: { stats: { counters: { sent: 5, delivered: 4, open: 4, click: 2, bounce: 1, unsubscribed: 0, spamreport: 0 } } } }]);
    expect(await mk(fetchImpl).getCampaignStats("987")).toMatchObject({ sent: 5, clicks: 2, bounces: 1, opens: { count: 4, reliability: "unreliable-apple-mpp" } });
  });
  it("refuses programmatic webhook registration (app-level setting)", async () => {
    await expect(mk(scriptedFetch([]).fetchImpl).subscribeWebhooks("https://x.example.com")).rejects.toMatchObject({ code: "NOT_SUPPORTED" });
  });
  it("verifies v3 signatures: valid, tampered body, stale timestamp, missing headers", () => {
    const c = mk(scriptedFetch([]).fetchImpl);
    const body = JSON.stringify([{ eventId: 1 }]);
    const ts = String(NOW - 1000);
    const sig = createHmac("sha256", "client-secret").update(`POST${"https://hooks.example.com/esp/hubspot"}${body}${ts}`).digest("base64");
    const headers = { "X-HubSpot-Signature-v3": sig, "X-HubSpot-Request-Timestamp": ts };
    expect(c.verifyWebhookSignature(body, headers)).toBe(true);
    expect(c.verifyWebhookSignature(body + " ", headers)).toBe(false);
    const stale = String(NOW - 10 * 60_000);
    const staleSig = createHmac("sha256", "client-secret").update(`POST${"https://hooks.example.com/esp/hubspot"}${body}${stale}`).digest("base64");
    expect(c.verifyWebhookSignature(body, { "x-hubspot-signature-v3": staleSig, "x-hubspot-request-timestamp": stale })).toBe(false);
    expect(c.verifyWebhookSignature(body, {})).toBe(false);
  });
});

describe("ActiveCampaignConnector", () => {
  it("creates a campaign record only and states that send is unsupported", async () => {
    const { fetchImpl, calls } = scriptedFetch([{ body: { campaign: { id: "55" } } }]);
    const c = ac(fetchImpl);
    expect(await c.createCampaign(campaignInput)).toBe("55");
    expect(calls[0]).toMatchObject({ method: "POST", url: "https://acct.api-us1.com/api/3/campaign" });
    expect(calls[0]!.headers["api-token"]).toBe("tok");
    await expect(c.sendCampaign("55")).rejects.toBeInstanceOf(ConnectorError);
    await expect(c.sendCampaign("55")).rejects.toMatchObject({ code: "NOT_SUPPORTED" });
  });
  it("registers webhooks for sent/open/click/bounce/subscribe/unsubscribe with the secret in the URL", async () => {
    const { fetchImpl, calls } = scriptedFetch([{ body: { webhook: { id: "9" } } }]);
    await ac(fetchImpl).subscribeWebhooks("https://hooks.example.com/esp/ac");
    const hook = (calls[0]!.body as any).webhook;
    expect(hook.events).toEqual(["sent", "open", "click", "bounce", "subscribe", "unsubscribe"]);
    expect(hook.url).toContain(`s=${SECRET}`);
  });
  it("maps stats", async () => {
    const { fetchImpl } = scriptedFetch([{ body: { campaign: { send_amt: "10", opens: "8", linkclicks: "3", uniquelinkclicks: "2", hardbounces: "1", softbounces: "1", unsubscribes: "0" } } }]);
    expect(await ac(fetchImpl).getCampaignStats("55")).toMatchObject({ sent: 10, clicks: 3, bounces: 2, opens: { count: 8, reliability: "unreliable-apple-mpp" } });
  });
  it("authenticates the URL secret and, when configured, the HMAC body signature", () => {
    const { fetchImpl } = scriptedFetch([]);
    const plain = ac(fetchImpl);
    expect(plain.verifyWebhookSignature("a=b", { "x-stackalign-webhook-secret": SECRET })).toBe(true);
    expect(plain.verifyWebhookSignature("a=b", { "x-stackalign-webhook-secret": SECRET + "x" })).toBe(false);
    expect(plain.verifyWebhookSignature("a=b", {})).toBe(false);
    const signSecret = "h".repeat(32);
    const signed = ac(fetchImpl, { signature: { header: "X-Sig", secret: signSecret } });
    const hex = createHmac("sha256", signSecret).update("a=b").digest("hex");
    expect(signed.verifyWebhookSignature("a=b", { "x-stackalign-webhook-secret": SECRET, "x-sig": hex })).toBe(true);
    expect(signed.verifyWebhookSignature("a=c", { "x-stackalign-webhook-secret": SECRET, "x-sig": hex })).toBe(false);
    expect(signed.verifyWebhookSignature("a=b", { "x-stackalign-webhook-secret": SECRET })).toBe(false);
  });
});

describe("EspWebhookReceiver — duplicate event ids produce one analytics event", () => {
  it("ActiveCampaign at-least-once redelivery is recorded once", async () => {
    const recorded: EspEvent[] = [];
    const { fetchImpl } = scriptedFetch([]);
    const receiver = new EspWebhookReceiver(ac(fetchImpl), new InMemoryWebhookEventStore(), { record: async (e) => { recorded.push(e); } });
    const payload = "type=click&date_time=2026-12-02T10:00:00-06:00&campaign%5Bid%5D=55&contact%5Bid%5D=7&contact%5Bemail%5D=A%40Example.com&link=https%3A%2F%2Fexample.com%2Fa";
    const headers = { "x-stackalign-webhook-secret": SECRET };
    expect(await receiver.receive(payload, headers)).toEqual({ processed: 1, duplicate: 0, ignored: 0 });
    expect(await receiver.receive(payload, headers)).toEqual({ processed: 0, duplicate: 1, ignored: 0 });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ provider: "activecampaign", kind: "clicked", email: "a@example.com", campaignExternalId: "55", url: "https://example.com/a" });
  });
  it("HubSpot batches dedupe on eventId; opens are flagged unreliable", async () => {
    const recorded: EspEvent[] = [];
    const NOW = 1_800_000_000_000;
    const c = new HubSpotConnector({ accessToken: "t", clientSecret: "cs", webhookUrl: "https://h.example.com/hs", fetchImpl: scriptedFetch([]).fetchImpl, now: () => NOW });
    const body = JSON.stringify([{ eventId: 11, subscriptionType: "email.open", occurredAt: NOW, objectId: 987 }, { eventId: 11, subscriptionType: "email.open", occurredAt: NOW, objectId: 987 }]);
    const ts = String(NOW);
    const sig = createHmac("sha256", "cs").update(`POSThttps://h.example.com/hs${body}${ts}`).digest("base64");
    const receiver = new EspWebhookReceiver(c, new InMemoryWebhookEventStore(), { record: async (e) => { recorded.push(e); } }, () => NOW);
    expect(await receiver.receive(body, { "x-hubspot-signature-v3": sig, "x-hubspot-request-timestamp": ts })).toEqual({ processed: 1, duplicate: 1, ignored: 0 });
    expect(recorded[0]).toMatchObject({ kind: "opened", unreliable: true });
  });
  it("rejects unverified deliveries before anything is parsed or recorded", async () => {
    const recorded: EspEvent[] = [];
    const receiver = new EspWebhookReceiver(ac(scriptedFetch([]).fetchImpl), new InMemoryWebhookEventStore(), { record: async (e) => { recorded.push(e); } });
    await expect(receiver.receive("type=click", {})).rejects.toBeInstanceOf(WebhookRejectedError);
    expect(recorded).toHaveLength(0);
  });
  it("Mailchimp form payloads normalize; unknown types are ignored", async () => {
    const recorded: EspEvent[] = [];
    const c = mailchimp(scriptedFetch([]).fetchImpl);
    const receiver = new EspWebhookReceiver(c, new InMemoryWebhookEventStore(), { record: async (e) => { recorded.push(e); } });
    const h = { "x-stackalign-webhook-secret": SECRET };
    await receiver.receive("type=unsubscribe&fired_at=2026-12-02 10:00:00&data%5Bemail%5D=a%40example.com&data%5Bid%5D=m1&data%5Blist_id%5D=l1", h);
    expect(await receiver.receive("type=profile&fired_at=2026-12-02 10:00:00", h)).toEqual({ processed: 0, duplicate: 0, ignored: 0 });
    expect(recorded.map((e) => e.kind)).toEqual(["unsubscribed"]);
  });
});
