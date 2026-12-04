import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteAudienceDatabaseForTests, captureConsent, withdrawConsent } from "@stackalign/audience-manager";
import { AutomationDatabase, createGatedEmailPort, AutomationRuntime, CommunityPoller, DexieAutomationStore, DiscourseConnector, MemoryAutomationStore, MemoryCursorStore, RedditConnector, createWebhookPort, isPublicHttpsUrl, validateAutomation, type Automation, type AutomationEvent, type AutomationPorts, type AutomationStore, type CommunityEvent, type ContactSnapshot } from "../src";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T0 = Date.parse("2026-12-02T12:00:00Z");

function harness(store: AutomationStore, init: Record<string, ContactSnapshot> = { c1: { id: "c1", status: "active", tags: [] } }) {
  const contacts = new Map(Object.entries(init).map(([k, v]) => [k, structuredClone(v)]));
  const log: string[] = []; let now = T0; let failNext = 0; let blocked: string[] | undefined;
  const ports: AutomationPorts = {
    getContact: async (id) => contacts.get(id),
    addTag: async (id, tag) => { const c = contacts.get(id)!; if (!c.tags.includes(tag)) c.tags.push(tag); },
    removeTag: async (id, tag) => { const c = contacts.get(id)!; c.tags = c.tags.filter((t) => t !== tag); },
    sendEmail: async (a) => { if (failNext > 0) { failNext--; throw new Error("smtp down"); } if (blocked) return { status: "blocked", blockers: blocked }; log.push(`email:${a.templateId}:${a.idempotencyKey}`); return { status: "sent" }; },
    callWebhook: async (a) => { log.push(`hook:${a.url}:${a.idempotencyKey}`); },
  };
  const runtime = new AutomationRuntime(store, ports, { now: () => now, leaseMs: 5 * MIN });
  return { runtime, contacts, log, advance: (ms: number) => { now += ms; }, setNow: (n: number) => { now = n; }, fail: (n: number) => { failNext = n; }, block: (b?: string[]) => { blocked = b; }, get now() { return now; } };
}

const welcome: Automation = {
  id: "welcome", name: "Welcome", status: "draft", entryNodeId: "t",
  nodes: [
    { id: "t", type: "trigger", on: "form_submitted", next: "tag" },
    { id: "tag", type: "add-tag", tag: "subscriber", next: "wait" },
    { id: "wait", type: "wait", durationMs: 2 * DAY, next: "cond" },
    { id: "cond", type: "condition", if: { field: "contact.tag", op: "contains", value: "vip" }, onTrue: "vipMail", onFalse: "mail" },
    { id: "vipMail", type: "send-email", templateId: "vip-welcome" },
    { id: "mail", type: "send-email", templateId: "welcome", next: "hook" },
    { id: "hook", type: "webhook", url: "https://example.com/hook" },
  ],
};
const submit = (id = "e1", contactId = "c1"): AutomationEvent => ({ id, kind: "form_submitted", contactId, occurredAt: new Date(T0).toISOString(), source: "stackalign" });

describe.each([
  ["memory", () => ({ store: new MemoryAutomationStore(), close: () => undefined })],
  ["dexie", () => { const s = new DexieAutomationStore(new AutomationDatabase(`auto-${Math.random()}`)); return { store: s as AutomationStore, close: () => s.close() }; }],
])("runtime (%s store)", (_name, make) => {
  let h: ReturnType<typeof harness>; let ctx: ReturnType<typeof make>;
  beforeEach(async () => { ctx = make(); h = harness(ctx.store); await h.runtime.activate(welcome); });
  afterEach(() => ctx.close());

  it("a wait node resumes only after the correct duration", async () => {
    expect(await h.runtime.handleEvent(submit())).toEqual(["welcome:e1"]);
    expect(await h.runtime.tick()).toBe(2); // add-tag, then the wait begins
    expect(h.contacts.get("c1")!.tags).toEqual(["subscriber"]);
    expect(await h.runtime.tick()).toBe(0);
    h.advance(2 * DAY - 1); expect(await h.runtime.tick()).toBe(0);
    expect((await ctx.store.getRun("welcome:e1"))!.status).toBe("waiting");
    expect(h.log).toEqual([]);
    h.advance(1); expect(await h.runtime.tick()).toBe(3); // condition, send-email, webhook
    expect(h.log).toEqual(["email:welcome:welcome:e1:mail", "hook:https://example.com/hook:welcome:e1:hook"]);
  });

  it("a condition node routes to the correct branch", async () => {
    h.contacts.set("c1", { id: "c1", status: "active", tags: ["vip"] });
    await h.runtime.handleEvent(submit()); await h.runtime.tick(); h.advance(2 * DAY);
    await h.runtime.tick();
    expect(h.log.filter((l) => l.startsWith("email:")).map((l) => l.split(":")[1])).toEqual(["vip-welcome"]);
    expect((await ctx.store.getRun("welcome:e1"))!.history.map((s) => s.outcome)).toContain("branch-true");
    expect((await ctx.store.getRun("welcome:e1"))!.status).toBe("completed");

    await h.runtime.handleEvent(submit("e2", "c1")); h.contacts.set("c1", { id: "c1", status: "active", tags: [] }); await h.runtime.tick(); h.advance(2 * DAY);
    await h.runtime.tick();
    const second = await ctx.store.getRun("welcome:e2");
    expect(second!.history.map((s) => s.outcome)).toContain("branch-false");
    expect(h.log.filter((l) => l.startsWith("email:")).map((l) => l.split(":")[1])).toEqual(["vip-welcome", "welcome"]);
    expect(h.log.some((l) => l.startsWith("hook:https://example.com/hook:welcome:e2:hook"))).toBe(true);
  });

  it("is idempotent per event id and ignores non-matching or inactive automations", async () => {
    await h.runtime.handleEvent(submit()); expect(await h.runtime.handleEvent(submit())).toEqual([]);
    expect(await ctx.store.listRuns()).toHaveLength(1);
    expect(await h.runtime.handleEvent({ ...submit("e9"), kind: "clicked" } as AutomationEvent)).toEqual([]);
    await h.runtime.pauseAutomation("welcome");
    expect(await h.runtime.handleEvent(submit("e10"))).toEqual([]);
  });

  it("never triggers on opens", async () => {
    expect(await h.runtime.handleEvent({ id: "o1", kind: "opened", unreliable: true, contactId: "c1", occurredAt: new Date(T0).toISOString(), source: "stackalign" })).toEqual([]);
    expect(validateAutomation({ ...welcome, nodes: [{ id: "t", type: "trigger", on: "opened" as never, next: "tag" }, welcome.nodes[1]!, { id: "wait", type: "wait", durationMs: 1 }, welcome.nodes[3]!, welcome.nodes[4]!, welcome.nodes[5]!, welcome.nodes[6]!] }).map((i) => i.code)).toContain("UNRELIABLE_TRIGGER");
    expect(validateAutomation({ ...welcome, nodes: welcome.nodes.map((n) => n.id === "cond" ? { ...n, if: { field: "event.kind" as const, op: "equals" as const, value: "opened" } } : n) }).map((i) => i.code)).toContain("UNRELIABLE_CONDITION");
  });

  it("pauses and resumes a run without losing or repeating work", async () => {
    await h.runtime.handleEvent(submit()); await h.runtime.tick();
    await h.runtime.pauseRun("welcome:e1");
    h.advance(3 * DAY); expect(await h.runtime.tick()).toBe(0);
    expect((await ctx.store.getRun("welcome:e1"))!.status).toBe("paused");
    await h.runtime.resumeRun("welcome:e1");
    await h.runtime.tick();
    expect((await ctx.store.getRun("welcome:e1"))!.status).toBe("completed");
    expect(h.log.filter((l) => l.startsWith("email:"))).toHaveLength(1);
  });

  it("an unsubscribe cancels the contact's in-flight runs, and sends are blocked for non-active contacts", async () => {
    await h.runtime.handleEvent(submit()); await h.runtime.tick();
    await h.runtime.handleEvent({ id: "u1", kind: "unsubscribed", contactId: "c1", occurredAt: new Date(T0).toISOString(), source: "stackalign" });
    expect((await ctx.store.getRun("welcome:e1"))!.status).toBe("cancelled");
    h.advance(3 * DAY); await h.runtime.tick();
    expect(h.log).toEqual([]);
    h.contacts.set("c2", { id: "c2", status: "unsubscribed", tags: [] });
    await h.runtime.handleEvent(submit("e5", "c2")); await h.runtime.tick(); h.advance(3 * DAY);
    await h.runtime.tick();
    const run = await ctx.store.getRun("welcome:e5");
    expect(run!.history.at(-1)).toMatchObject({ nodeId: "mail", outcome: "blocked" });
    expect(h.log).toEqual([]);
  });

  it("a compliance-blocked send ends the run without retrying", async () => {
    h.block(["No consent record"]);
    await h.runtime.handleEvent(submit()); await h.runtime.tick(); h.advance(2 * DAY);
    await h.runtime.tick();
    const run = (await ctx.store.getRun("welcome:e1"))!;
    expect(run.status).toBe("completed");
    expect(run.history.at(-1)).toMatchObject({ outcome: "blocked", detail: "No consent record" });
  });

  it("retries a failed action after the lease, with the same idempotency key", async () => {
    await h.runtime.handleEvent(submit()); await h.runtime.tick(); h.advance(2 * DAY);
    h.fail(1);
    await h.runtime.tick();
    expect(h.log.filter((l) => l.startsWith("email:"))).toHaveLength(0);
    expect((await ctx.store.getRun("welcome:e1"))!.error).toMatch(/smtp down/);
    h.advance(6 * MIN);
    await h.runtime.tick();
    const emails = h.log.filter((l) => l.startsWith("email:"));
    expect(emails).toEqual(["email:welcome:welcome:e1:mail"]);
  });

  it("survives a restart: a new runtime over the same store resumes the wait", async () => {
    await h.runtime.handleEvent(submit()); await h.runtime.tick();
    const h2 = harness(ctx.store, { c1: { id: "c1", status: "active", tags: [] } }); h2.setNow(T0 + 2 * DAY);
    await h2.runtime.tick();
    expect(h2.log.filter((l) => l.startsWith("email:"))).toHaveLength(1);
  });
});

describe("validation", () => {
  it("rejects cycles, dangling nodes, bad webhooks, and non-trigger entries", () => {
    const codes = (a: Automation) => validateAutomation(a).map((i) => i.code);
    expect(validateAutomation(welcome)).toEqual([]);
    expect(codes({ ...welcome, nodes: welcome.nodes.map((n) => n.id === "hook" ? { ...n, next: "tag" } : n) })).toContain("CYCLE");
    expect(codes({ ...welcome, nodes: welcome.nodes.map((n) => n.id === "tag" ? { ...n, next: "ghost" } : n) })).toContain("DANGLING_NEXT");
    expect(codes({ ...welcome, nodes: welcome.nodes.map((n) => n.id === "hook" ? { ...n, url: "http://example.com" } : n) })).toContain("BAD_WEBHOOK");
    expect(codes({ ...welcome, entryNodeId: "tag" })).toContain("NO_TRIGGER");
    expect(codes({ ...welcome, nodes: [...welcome.nodes, { id: "orphan", type: "add-tag", tag: "x" }] })).toContain("UNREACHABLE");
  });
  it("refuses to activate an invalid automation", async () => {
    const h = harness(new MemoryAutomationStore());
    await expect(h.runtime.activate({ ...welcome, entryNodeId: "nope" })).rejects.toThrow(/Invalid automation/);
  });
});

describe("webhook port", () => {
  it("blocks non-public targets, refuses redirects and sends the idempotency key", async () => {
    for (const bad of ["http://example.com", "https://localhost/x", "https://127.0.0.1/x", "https://10.0.0.5/x", "https://192.168.1.2", "https://169.254.169.254/latest", "https://[::1]/x", "https://user:pw@example.com", "https://svc.internal/x"]) expect(isPublicHttpsUrl(bad), bad).toBe(false);
    expect(isPublicHttpsUrl("https://example.com/hook")).toBe(true);
    let seen: RequestInit | undefined;
    const call = createWebhookPort({ fetchImpl: (async (_u: unknown, init?: RequestInit) => { seen = init; return new Response("{}", { status: 200 }); }) as typeof fetch });
    await call({ url: "https://example.com/h", method: "POST", body: { a: 1 }, idempotencyKey: "k1" });
    expect(seen).toMatchObject({ redirect: "error", method: "POST" });
    expect((seen!.headers as Record<string, string>)["idempotency-key"]).toBe("k1");
    await expect(call({ url: "https://localhost/h", method: "POST", body: {}, idempotencyKey: "k" })).rejects.toThrow(/public HTTPS/);
    const failing = createWebhookPort({ fetchImpl: (async () => new Response("no", { status: 500 })) as typeof fetch });
    await expect(failing({ url: "https://example.com/h", method: "POST", body: {}, idempotencyKey: "k" })).rejects.toThrow(/500/);
  });
});

function jsonFetch(routes: Array<[RegExp, unknown | ((init?: RequestInit) => unknown)]>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input); calls.push({ url, init });
    const r = routes.find(([re]) => re.test(url)); if (!r) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(typeof r[1] === "function" ? (r[1] as (i?: RequestInit) => unknown)(init) : r[1]), { status: 200 });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe("community connectors feed automation triggers", () => {
  it("Discourse: polls new topics, resolves identities, and sends replies", async () => {
    const { fetchImpl, calls } = jsonFetch([
      [/latest\.json/, { topic_list: { topics: [{ id: 1, title: "Help <b>please</b>", slug: "help", created_at: "2026-12-02T10:00:00Z", posts_count: 1, last_poster_username: "pat" }, { id: 2, title: "Old", slug: "old", created_at: "2026-11-01T00:00:00Z", posts_count: 4, last_poster_username: "sam" }] } }],
      [/posts\.json/, { id: 77 }],
    ]);
    const d = new DiscourseConnector({ baseUrl: "https://forum.example.com", apiKey: "k", apiUsername: "system", fetchImpl, identities: { resolve: async (_p, h) => (h === "pat" ? "c1" : undefined) } });
    const first = await d.poll();
    expect(first.events.map((e) => [e.action, e.author, e.contactId])).toEqual([["reply", "sam", undefined], ["post", "pat", "c1"]]);
    expect(first.events[1]!.title).toBe("Help please".replace("Help please", "Help please"));
    expect(calls[0]!.init?.headers).toMatchObject({ "api-key": "k", "api-username": "system" });
    expect((await d.poll(first.nextCursor)).events).toEqual([]);
    expect(await d.reply(1, "Thanks!")).toEqual({ postId: 77 });
    expect(JSON.parse(String(calls.at(-1)!.init!.body))).toEqual({ topic_id: 1, raw: "Thanks!" });
    expect(() => new DiscourseConnector({ baseUrl: "http://forum.example.com", apiKey: "k", apiUsername: "u" })).toThrow(/HTTPS/);
    await expect(d.reply(1, "  ")).rejects.toThrow(/required/);
  });

  it("Reddit: reads subreddit posts and mentions with OAuth, never posting", async () => {
    const { fetchImpl, calls } = jsonFetch([
      [/\/r\/saas\/new/, { data: { children: [{ kind: "t3", data: { name: "t3_a", title: "Alternatives to X?", selftext: "need help", author: "pat", created_utc: 1_800_000_000, permalink: "/r/saas/comments/a/x/" } }] } }],
      [/message\/mentions/, { data: { children: [{ kind: "t1", data: { name: "t1_b", body: "u/brand is great", author: "sam", created_utc: 1_800_000_100, permalink: "/r/saas/comments/a/x/b/" } }] } }],
    ]);
    const r = new RedditConnector({ accessToken: "tok", userAgent: "web:stackalign:v1 (by /u/brand)", subreddit: "saas", monitorMentions: true, fetchImpl });
    const { events, nextCursor } = await r.poll();
    expect(events.map((e) => [e.action, e.author])).toEqual([["post", "pat"], ["mention", "sam"]]);
    expect(events[0]!.url).toBe("https://www.reddit.com/r/saas/comments/a/x/");
    expect(nextCursor).toBe("1800000100");
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(calls.every((c) => c.init?.method === undefined)).toBe(true);
    expect((await r.poll(nextCursor)).events).toEqual([]);
    expect(() => new RedditConnector({ accessToken: "t", userAgent: "ua", subreddit: "bad name" })).toThrow(/subreddit/);
    expect(() => new RedditConnector({ accessToken: "t", userAgent: "" , subreddit: "saas" })).toThrow(/User-Agent/);
  });

  it("a forum mention starts a workflow that tags the resolved contact and emails them; unknown authors only run non-contact steps", async () => {
    const store = new MemoryAutomationStore(); const h = harness(store);
    await h.runtime.activate({ id: "forum", name: "Forum reply", status: "draft", entryNodeId: "t", nodes: [
      { id: "t", type: "trigger", on: "community_event", match: [{ field: "community.platform", op: "equals", value: "discourse" }, { field: "community.text", op: "contains", value: "pricing" }], next: "tag" },
      { id: "tag", type: "add-tag", tag: "asked-pricing", next: "mail" }, { id: "mail", type: "send-email", templateId: "pricing-followup" }] });
    const mk = (id: string, text: string, contactId?: string): CommunityEvent => ({ id, kind: "community_event", platform: "discourse", action: "post", occurredAt: new Date(T0).toISOString(), url: "https://forum.example.com/t/1", author: "pat", title: text, contactId });
    const { fetchImpl } = jsonFetch([[/latest\.json/, { topic_list: { topics: [] } }]]);
    void fetchImpl;
    const fake = { platform: "discourse" as const, poll: async () => ({ events: [mk("d1", "Question about PRICING", "c1"), mk("d2", "Unrelated", "c1"), mk("d3", "pricing question", undefined)], nextCursor: "n1" }) };
    const cursors = new MemoryCursorStore();
    const poller = new CommunityPoller(fake, h.runtime, cursors);
    expect(await poller.pollOnce()).toEqual({ events: 3, runs: 2 });
    await h.runtime.tick();
    expect(h.contacts.get("c1")!.tags).toContain("asked-pricing");
    expect(h.log.filter((l) => l.startsWith("email:"))).toHaveLength(1);
    const anon = (await store.getRun("forum:d3"))!;
    expect(anon.history.filter((s) => s.outcome === "skipped")).toHaveLength(2);
    expect(await cursors.get("discourse")).toBe("n1");
    expect((await poller.pollOnce()).runs).toBe(0); // same events again: deduplicated by run id
  });
});

describe("gated automated email", () => {
  const jobs: Array<{ idempotencyKey: string; email: string }> = [];
  const outbox = { enqueue: async (j: { idempotencyKey: string; email: string }) => { jobs.push(j); return { accepted: true }; } };
  const args = (contactId: string) => ({ contactId, templateId: "t", runId: "r", idempotencyKey: `r:${contactId}` });
  const ctx = { ip: "203.0.113.1", userAgent: "ua", source: "test", jurisdiction: "CAN_SPAM" as const };
  beforeEach(async () => { await deleteAudienceDatabaseForTests(); jobs.length = 0; });

  it("blocks without consent or authentication and enqueues once a compliant contact passes the gate", async () => {
    const { contact } = await captureConsent({ email: "a@example.com", consentText: "Yes" }, ctx);
    let authed = false;
    const sender = { fromName: "Acme", physicalAddress: "1 Sender Way, Boston, MA 02110" };
    expect(await createGatedEmailPort({ outbox, senderAuthenticated: () => true })(args(contact.id))).toMatchObject({ status: "blocked", blockers: [expect.stringMatching(/sender/i), expect.stringMatching(/sender/i)] });
    const send = createGatedEmailPort({ outbox, senderAuthenticated: () => authed, sender: () => sender });
    expect(await send(args(contact.id))).toMatchObject({ status: "blocked", blockers: [expect.stringMatching(/authenticated/)] });
    authed = true;
    expect(await send(args(contact.id))).toEqual({ status: "sent" });
    expect(jobs).toEqual([{ id: `r:${contact.id}`, idempotencyKey: `r:${contact.id}`, contactId: contact.id, email: "a@example.com", templateId: "t", subject: undefined, runId: "r" }]);
    expect(await send(args("missing"))).toMatchObject({ status: "blocked" });
    await withdrawConsent(contact.id, ctx);
    expect((await send(args(contact.id))).status).toBe("blocked");
    expect(jobs).toHaveLength(1);
  });
});
