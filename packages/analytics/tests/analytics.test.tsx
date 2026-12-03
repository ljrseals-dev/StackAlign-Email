// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnalyticsDashboard, AnalyticsDatabase, DexieEventStore, EspAnalyticsSink, InvalidEventError, MemoryEventStore, StoreEventSink, attributeConversion, campaignPerformance, createAggregateHandler, espEventToMarketingEvent, funnelConversion, topVariants, withSubmissionAnalytics, type MarketingEvent } from "../src";

const DAY = 86_400_000;
const T0 = Date.parse("2026-12-01T00:00:00Z");
const at = (ms: number) => new Date(T0 + ms).toISOString();
const click = (id: string, campaignId: string, ms: number, contactId = "c1", variantId?: string): MarketingEvent => ({ id, kind: "clicked", campaignId, contactId, variantId, occurredAt: at(ms), source: "stackalign" });
const buy = (id: string, ms: number, contactId = "c1", valueMinor = 5000): MarketingEvent => ({ id, kind: "checkout_completed", contactId, occurredAt: at(ms), valueMinor, source: "stackalign" });

describe("attribution", () => {
  const journey = [click("k1", "A", 0), click("k2", "B", DAY), click("k3", "C", 2 * DAY), buy("p1", 3 * DAY)];
  it("last-touch credits the most recent click; first-touch credits the earliest — they differ on a multi-campaign journey", () => {
    expect(attributeConversion(journey[3]!, journey).campaignId).toBe("C");
    expect(attributeConversion(journey[3]!, journey, { model: "first-touch" }).campaignId).toBe("A");
  });
  it("applies the 7-day default window and a configurable one", () => {
    const late = [click("k1", "A", 0), buy("p1", 8 * DAY)];
    expect(attributeConversion(late[1]!, late)).toMatchObject({ unattributedReason: "no-touch-in-window" });
    expect(attributeConversion(late[1]!, late, { windowMs: 9 * DAY }).campaignId).toBe("A");
    const edge = [click("k1", "A", 0), buy("p1", 7 * DAY)];
    expect(attributeConversion(edge[1]!, edge).campaignId).toBe("A");
  });
  it("ignores opens, other contacts' clicks, and clicks after the purchase", () => {
    const events: MarketingEvent[] = [
      { id: "o1", kind: "opened", unreliable: true, campaignId: "OPEN", contactId: "c1", occurredAt: at(DAY), source: "stackalign" },
      click("k-other", "OTHER", DAY, "c2"), click("k-after", "AFTER", 4 * DAY), click("k-real", "REAL", 0), buy("p1", 3 * DAY),
    ];
    expect(attributeConversion(events[events.length - 1]!, events).campaignId).toBe("REAL");
  });
  it("does not attribute anonymous conversions and carries the variant", () => {
    expect(attributeConversion({ ...buy("p", 0), contactId: undefined }, [])).toMatchObject({ unattributedReason: "no-contact" });
    const e = [click("k", "A", 0, "c1", "v2"), buy("p", DAY)];
    expect(attributeConversion(e[1]!, e)).toMatchObject({ campaignId: "A", variantId: "v2", touchEventId: "k" });
  });
});

describe("metrics", () => {
  const events: MarketingEvent[] = [
    ...["c1", "c2", "c3"].map((c, i): MarketingEvent => ({ id: `s${i}`, kind: "sent", campaignId: "A", contactId: c, variantId: i === 2 ? "v2" : "v1", occurredAt: at(0), source: "stackalign" })),
    { id: "d1", kind: "delivered", campaignId: "A", contactId: "c1", occurredAt: at(1), source: "stackalign" },
    { id: "o1", kind: "opened", unreliable: true, campaignId: "A", contactId: "c1", occurredAt: at(2), source: "stackalign" },
    { id: "u1", kind: "unsubscribed", campaignId: "A", contactId: "c3", occurredAt: at(3), source: "stackalign" },
    click("k1", "A", 10, "c1", "v1"), click("k2", "A", 11, "c1", "v1"), click("k3", "A", 12, "c2", "v1"), buy("p1", DAY),
  ];
  it("computes campaign performance with unique clickers, attributed conversions, and opens labelled unreliable", () => {
    const [a] = campaignPerformance(events);
    expect(a).toMatchObject({ campaignId: "A", sent: 3, delivered: 1, clicks: 3, uniqueClickers: 2, conversions: 1, revenueMinor: 5000, unsubscribes: 1 });
    expect(a!.opens.label).toMatch(/unreliable.*Apple MPP/);
  });
  it("ranks variants by click rate, ignoring opens", () => {
    const manyOpens: MarketingEvent[] = Array.from({ length: 50 }, (_, i) => ({ id: `ov${i}`, kind: "opened", unreliable: true, campaignId: "A", variantId: "v2", contactId: `x${i}`, occurredAt: at(5), source: "stackalign" }));
    const ranked = topVariants([...events, ...manyOpens]);
    expect(ranked.map((v) => v.variantId)).toEqual(["v1", "v2"]);
    expect(ranked[0]).toMatchObject({ sent: 2, clicks: 3, clickRate: 1.5 });
  });
  it("computes funnel step conversion from distinct visitors", () => {
    const view = (id: string, stepId: string, who: string): MarketingEvent => ({ id, kind: "funnel_viewed", funnelId: "F", stepId, sessionId: who, occurredAt: at(0), source: "stackalign" });
    const ev = [view("1", "landing", "a"), view("2", "landing", "a"), view("3", "landing", "b"), view("4", "landing", "c"), view("5", "optin", "a"), view("6", "optin", "b"), view("7", "thanks", "a")];
    const s = funnelConversion(ev, "F", ["landing", "optin", "thanks"]);
    expect(s.map((x) => x.visitors)).toEqual([3, 2, 1]);
    expect(s[1]!.rateFromPrevious).toBeCloseTo(2 / 3);
    expect(s[2]!.rateFromPrevious).toBeCloseTo(1 / 2);
    expect(s[2]!.rateFromEntry).toBeCloseTo(1 / 3);
  });
});

describe("event stores", () => {
  const evt = (id: string): MarketingEvent => ({ id, kind: "sent", campaignId: "A", occurredAt: at(0), source: "stackalign" });
  it("MemoryEventStore and DexieEventStore are idempotent by id and validate input", async () => {
    const dexie = new DexieEventStore(new AnalyticsDatabase("analytics-test-1"));
    for (const store of [new MemoryEventStore(), dexie]) {
      expect(await store.append(evt("e1"))).toBe(true);
      expect(await store.append(evt("e1"))).toBe(false);
      expect(await store.query()).toHaveLength(1);
      await expect(store.append({ ...evt(" ") })).rejects.toBeInstanceOf(InvalidEventError);
      await expect(store.append({ id: "bad", kind: "opened", occurredAt: at(0), source: "stackalign" } as unknown as MarketingEvent)).rejects.toThrow(/unreliable/);
      await expect(store.append({ ...evt("e2"), occurredAt: "nope" })).rejects.toThrow(/ISO/);
    }
    dexie.close();
  });
});

describe("pipeline bridges", () => {
  it("duplicate ESP event ids yield one analytics event; opens stay flagged unreliable; subscribed/complained are not analytics kinds", async () => {
    const store = new MemoryEventStore();
    const sink = new EspAnalyticsSink(new StoreEventSink(store));
    const open = { eventId: "x1", provider: "activecampaign" as const, kind: "opened" as const, campaignExternalId: "55", occurredAt: at(0) };
    await sink.record(open); await sink.record(open);
    await sink.record({ ...open, eventId: "x2", kind: "subscribed" }); await sink.record({ ...open, eventId: "x3", kind: "complained" });
    const all = await store.query();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ kind: "opened", unreliable: true, campaignId: "55", source: "activecampaign" });
    expect(espEventToMarketingEvent({ ...open, kind: "clicked", url: "https://e.com" })).toMatchObject({ kind: "clicked", url: "https://e.com" });
  });
  it("withSubmissionAnalytics emits `sent` only for accepted submissions and passes the receipt through", async () => {
    const store = new MemoryEventStore();
    const port = withSubmissionAnalytics({ submitCampaignMessage: async (s) => ({ accepted: s.recipientContactId !== "rejected", submissionId: "sub" }) }, new StoreEventSink(store), () => T0);
    const mk = (id: string, c: string) => ({ id, campaignId: "A", recipientContactId: c, recipientEmail: "a@e.com", variantId: "v1", idempotencyKey: id, status: "queued" as const, createdAt: 0 });
    expect(await port.submitCampaignMessage(mk("s1", "c1"), "k")).toEqual({ accepted: true, submissionId: "sub" });
    expect((await port.submitCampaignMessage(mk("s2", "rejected"), "k")).accepted).toBe(false);
    const events = await store.query();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: "send:s1", kind: "sent", campaignId: "A", variantId: "v1", contactId: "c1" });
  });
});

describe("aggregate endpoint and dashboard", () => {
  it("requires authorization and returns aggregates only", async () => {
    const store = new MemoryEventStore(); await store.append({ id: "s1", kind: "sent", campaignId: "A", contactId: "secret-contact", occurredAt: at(0), source: "stackalign" });
    let allowed = false;
    const handler = createAggregateHandler(store, () => allowed);
    expect((await handler(new Request("https://x.test/agg"))).status).toBe(401);
    expect((await handler(new Request("https://x.test/agg", { method: "POST" }))).status).toBe(405);
    allowed = true;
    const res = await handler(new Request("https://x.test/agg"));
    const text = await res.text();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(JSON.parse(text).campaigns[0]).toMatchObject({ campaignId: "A", sent: 1 });
    expect(text).not.toContain("secret-contact");
  });
  it("renders from events with the opens label and an accessible table", () => {
    const html = renderToStaticMarkup(<AnalyticsDashboard events={[{ id: "s", kind: "sent", campaignId: "A", occurredAt: at(0), source: "stackalign" }]} funnels={[{ funnelId: "F", name: "Launch", stepIds: ["landing"] }]} />);
    expect(html).toContain("Opens (unreliable — Apple MPP)");
    expect(html).toContain('scope="col"');
    expect(html).toContain("Funnel: Launch");
  });
});
