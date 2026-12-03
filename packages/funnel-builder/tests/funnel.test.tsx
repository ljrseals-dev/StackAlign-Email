// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryEventStore, StoreEventSink, type MarketingEvent } from "@stackalign/analytics";
import { deleteAudienceDatabaseForTests, getAudienceDatabase } from "@stackalign/audience-manager";
import { AbandonedCartJob, FlowGraphEditor, FunnelRuntime, FunnelStepView, MemoryAbandonedCartMarkers, STARTER_FUNNELS, addStep, connect, findAbandonedCarts, getStarterFunnel, layoutSteps, parseFunnel, pickVariant, publishFunnel, removeStep, validateFunnel, type Funnel, type FunnelError } from "../src";

const ctx = { ip: "203.0.113.9", userAgent: "vitest", jurisdiction: "CAN_SPAM" as const };

describe("flow graph validation", () => {
  it("accepts all 8 starter funnels, as JSON round-trips too", () => {
    expect(STARTER_FUNNELS).toHaveLength(8);
    for (const f of STARTER_FUNNELS) {
      expect(validateFunnel(f), f.slug).toEqual([]);
      const copy = parseFunnel(JSON.parse(JSON.stringify(f)));
      expect(validateFunnel(copy), `${f.slug} JSON`).toEqual([]);
    }
    expect(new Set(STARTER_FUNNELS.map((f) => f.slug)).size).toBe(8);
  });
  it("rejects a cycle with no exit but allows a loop that can leave", () => {
    const base = getStarterFunnel("lead-magnet");
    const trap = connect(removeEdge(base, "lead-magnet-e2"), { id: "back", from: "optin", to: "landing", condition: "submitted" });
    const issues = validateFunnel(trap).map((i) => i.code);
    expect(issues).toContain("CYCLE_WITHOUT_EXIT");
    expect(issues).toContain("UNREACHABLE_STEP");
    // tripwire has upsell→downsell and loops back safely: add a retry edge that still has an exit
    const ok = connect(getStarterFunnel("tripwire"), { id: "retry", from: "downsell", to: "offer", condition: "accepted" });
    const remove = removeEdge(ok, "tripwire-e7");
    expect(validateFunnel(remove).map((i) => i.code)).not.toContain("CYCLE_WITHOUT_EXIT");
  });
  it("reports structural problems", () => {
    const f = getStarterFunnel("lead-magnet");
    expect(validateFunnel({ ...f, entryStepId: "nope" }).map((i) => i.code)).toContain("MISSING_ENTRY");
    expect(validateFunnel(connect(f, { id: "x", from: "landing", to: "ghost", condition: "default" })).map((i) => i.code)).toContain("DANGLING_EDGE");
    expect(validateFunnel(removeEdge(f, "lead-magnet-e2")).map((i) => i.code)).toEqual(expect.arrayContaining(["DEAD_END", "UNREACHABLE_STEP"]));
    expect(validateFunnel({ ...f, steps: f.steps.map((s) => s.id === "optin" ? { ...s, consentText: "" } : s) }).map((i) => i.code)).toContain("OPT_IN_MISSING_CONSENT_TEXT");
    expect(validateFunnel({ ...f, steps: f.steps.map((s) => s.id === "thanks" ? { ...s, slug: "landing" } : s) }).map((i) => i.code)).toContain("DUPLICATE_SLUG");
    expect(validateFunnel(connect(f, { id: "t", from: "thanks", to: "landing", condition: "default" })).map((i) => i.code)).toContain("BAD_EDGE_CONDITION");
    expect(() => publishFunnel({ ...f, entryStepId: "nope" })).toThrow(/MISSING_ENTRY/);
  });
  it("editor operations are pure and layout places the entry first", () => {
    const f = getStarterFunnel("lead-magnet");
    const g = removeStep(f, "optin");
    expect(f.steps).toHaveLength(3); expect(g.steps).toHaveLength(2); expect(g.edges).toHaveLength(0);
    expect(addStep(f, { ...f.steps[0]!, id: "extra" }).steps).toHaveLength(4);
    const pos = layoutSteps(f);
    expect(pos.get("landing")!.x).toBeLessThan(pos.get("optin")!.x);
    expect(pos.get("optin")!.x).toBeLessThan(pos.get("thanks")!.x);
  });
  it("renders the editor with a validity status and accessible SVG", () => {
    const html = renderToStaticMarkup(<FlowGraphEditor funnel={getStarterFunnel("webinar")} onChange={() => undefined} />);
    expect(html).toContain("Flow is valid.");
    expect(html).toContain('aria-label="Flow graph with 3 steps"');
  });
});

function removeEdge(f: Funnel, id: string): Funnel { return { ...f, edges: f.edges.filter((e) => e.id !== id) }; }

describe("runtime", () => {
  let events: MemoryEventStore; let runtime: FunnelRuntime; let t: number;
  beforeEach(async () => {
    await deleteAudienceDatabaseForTests();
    events = new MemoryEventStore(); t = Date.parse("2026-12-02T12:00:00Z");
    runtime = new FunnelRuntime({ events: new StoreEventSink(events), now: () => t });
    runtime.publish(publish(getStarterFunnel("lead-magnet")));
  });
  afterEach(async () => { await deleteAudienceDatabaseForTests(); });

  it("only serves published, valid funnels", () => {
    expect(() => runtime.publish(getStarterFunnel("webinar"))).toThrow(/published/);
    expect(() => runtime.publish({ ...publish(getStarterFunnel("webinar")), entryStepId: "x" })).toThrow(/Invalid funnel/);
  });
  it("resolves the entry URL and a step URL, recording funnel_viewed", async () => {
    expect(runtime.entryUrl("lead-magnet")).toBe("/f/lead-magnet");
    const entry = await runtime.resolve("lead-magnet", undefined, { sessionId: "s1" });
    expect(entry.step.id).toBe("landing");
    await runtime.resolve("lead-magnet", "optin", { sessionId: "s1" });
    await expect(runtime.resolve("lead-magnet", "ghost", { sessionId: "s1" })).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<FunnelError>);
    await expect(runtime.resolve("nope", undefined, { sessionId: "s1" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const viewed = await events.query({ kind: "funnel_viewed" });
    expect(viewed.map((e) => e.stepId)).toEqual(["landing", "optin"]);
  });
  it("opt-in writes the contact and a ConsentRecord with the STEP's exact text, then lands on thank-you", async () => {
    const result = await runtime.submitOptIn("lead-magnet", "optin", { email: "New@Example.com", firstName: "Nia", consentChecked: true }, ctx, { sessionId: "s1" });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.next?.step.kind).toBe("thank-you");
    const db = getAudienceDatabase();
    const contact = await db.contacts.get(result.contactId);
    expect(contact).toMatchObject({ email: "new@example.com", status: "active", jurisdiction: "CAN_SPAM" });
    const consent = await db.consentRecords.get(result.consentId);
    expect(consent).toMatchObject({ status: "granted", ip: ctx.ip, userAgent: ctx.userAgent, source: "funnel:lead-magnet/optin", consentText: getStarterFunnel("lead-magnet").steps[1]!.consentText });
    const sub = await events.query({ kind: "form_submitted" });
    expect(sub).toHaveLength(1); expect(sub[0]!.contactId).toBe(result.contactId);
    expect((await events.query({ kind: "funnel_viewed" })).some((e) => e.stepId === "thanks" && e.contactId === result.contactId)).toBe(true);
  });
  it("writes nothing without explicit consent, for honeypot hits, and invalid emails", async () => {
    expect(await runtime.submitOptIn("lead-magnet", "optin", { email: "a@example.com", consentChecked: false }, ctx, { sessionId: "s" })).toEqual({ status: "rejected", reason: "consent-not-given" });
    expect(await runtime.submitOptIn("lead-magnet", "optin", { email: "a@example.com", consentChecked: true, website: "http://spam" }, ctx, { sessionId: "s" })).toEqual({ status: "rejected", reason: "honeypot" });
    expect(await runtime.submitOptIn("lead-magnet", "optin", { email: "not-an-email", consentChecked: true }, ctx, { sessionId: "s" })).toEqual({ status: "rejected", reason: "invalid-email" });
    expect(await getAudienceDatabase().contacts.count()).toBe(0);
    expect(await getAudienceDatabase().consentRecords.count()).toBe(0);
    await expect(runtime.submitOptIn("lead-magnet", "landing", { email: "a@example.com", consentChecked: true }, ctx, { sessionId: "s" })).rejects.toMatchObject({ code: "INVALID_STEP" });
  });
  it("rate-limits opt-ins per IP within the window", async () => {
    for (let i = 0; i < 5; i++) await runtime.submitOptIn("lead-magnet", "optin", { email: `u${i}@example.com`, consentChecked: true }, ctx, { sessionId: "s" });
    await expect(runtime.submitOptIn("lead-magnet", "optin", { email: "u9@example.com", consentChecked: true }, ctx, { sessionId: "s" })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    t += 61_000;
    await expect(runtime.submitOptIn("lead-magnet", "optin", { email: "u9@example.com", consentChecked: true }, ctx, { sessionId: "s" })).resolves.toMatchObject({ status: "ok" });
    await expect(runtime.submitOptIn("lead-magnet", "optin", { email: "o@example.com", consentChecked: true }, { ...ctx, ip: "198.51.100.1" }, { sessionId: "s" })).resolves.toMatchObject({ status: "ok" });
  });
  it("assigns variants deterministically by weight", () => {
    const step = { ...getStarterFunnel("lead-magnet").steps[0]!, variants: [{ id: "a", weight: 1, page: getStarterFunnel("lead-magnet").steps[0]!.page }, { id: "b", weight: 1, page: getStarterFunnel("lead-magnet").steps[0]!.page }] };
    expect(pickVariant(step, "visitor-1").variantId).toBe(pickVariant(step, "visitor-1").variantId);
    const counts = { a: 0, b: 0 };
    for (let i = 0; i < 2000; i++) counts[pickVariant(step, `v${i}`).variantId as "a" | "b"]++;
    expect(counts.a).toBeGreaterThan(850); expect(counts.b).toBeGreaterThan(850);
    expect(pickVariant({ ...step, variants: [step.variants[0]!, { ...step.variants[1]!, weight: 0.0001 }] }, "v1").variantId).toBe("a");
  });
  it("renders opt-in steps with unchecked consent, exact text, and a hidden honeypot", async () => {
    const resolved = await runtime.resolve("lead-magnet", "optin", { sessionId: "s" });
    const html = renderToStaticMarkup(<FunnelStepView resolved={resolved} />);
    expect(html).toContain(resolved.step.consentText!);
    expect(html).toContain('type="checkbox"');
    expect(html).not.toMatch(/checked=""/);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('name="website"');
  });
  it("checkout emits start/complete events and returns the next step", async () => {
    const r = new FunnelRuntime({ events: new StoreEventSink(events), now: () => t });
    r.publish(publish(getStarterFunnel("tripwire")));
    await r.checkoutStarted("tripwire", "checkout", { sessionId: "s", contactId: "c1" });
    const next = await r.checkoutCompleted("tripwire", "checkout", { sessionId: "s", contactId: "c1" }, { valueMinor: 4900, currency: "USD" });
    expect(next?.id).toBe("upsell");
    expect((await events.query({ kind: "checkout_completed" }))[0]).toMatchObject({ valueMinor: 4900, currency: "USD" });
    await expect(r.checkoutStarted("tripwire", "offer", { sessionId: "s" })).rejects.toMatchObject({ code: "INVALID_STEP" });
  });
});

function publish(f: Funnel): Funnel { return publishFunnel(f); }

describe("abandoned cart", () => {
  const H = 3_600_000; const T0 = Date.parse("2026-12-02T00:00:00Z");
  const ev = (id: string, kind: "checkout_started" | "checkout_completed", contactId: string | undefined, ms: number, funnelId = "F"): MarketingEvent => ({ id, kind, contactId, funnelId, stepId: "checkout", occurredAt: new Date(T0 + ms).toISOString(), source: "stackalign" });
  it("lists only identified contacts who started but never completed, after the delay", async () => {
    const store = new MemoryEventStore();
    for (const e of [ev("1", "checkout_started", "alice", 0), ev("2", "checkout_started", "bob", 0), ev("3", "checkout_completed", "bob", H / 2), ev("4", "checkout_started", "carol", 0.9 * H),
      ev("5", "checkout_started", undefined, 0), ev("6", "checkout_started", "dave", 0), ev("7", "checkout_completed", "dave", -H), ev("8", "checkout_started", "erin", 0, "OTHER"), ev("9", "checkout_completed", "erin", H, "F")]) await store.append(e);
    const carts = await findAbandonedCarts(store, { delayMs: H, now: T0 + 2 * H });
    // bob completed; dave's completion predates his start so it does not count; erin's cart in OTHER is separate from her purchase in F; the anonymous session is excluded.
    expect(carts.map((c) => c.contactId)).toEqual(["alice", "dave", "erin", "carol"]);
    expect(carts.find((c) => c.contactId === "erin")?.funnelId).toBe("OTHER");
    expect((await findAbandonedCarts(store, { delayMs: H, now: T0 + 0.95 * H })).map((c) => c.contactId)).toEqual([]);
  });
  it("job reports each cart once across repeated runs", async () => {
    const store = new MemoryEventStore(); await store.append(ev("1", "checkout_started", "alice", 0));
    const seen: string[][] = [];
    const job = new AbandonedCartJob(store, new MemoryAbandonedCartMarkers(), async (c) => { seen.push(c.map((x) => x.contactId)); }, H);
    expect((await job.run(T0 + 2 * H)).length).toBe(1);
    expect((await job.run(T0 + 3 * H)).length).toBe(0);
    expect(seen).toEqual([["alice"]]);
  });
});
