import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SMTPServer } from "smtp-server";
import { simpleParser, type ParsedMail } from "mailparser";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { CampaignSend } from "@stackalign/campaign-engine";
import { InternalMarketingSendBridge, deleteMarketingOutboxDatabaseForTests } from "@stackalign/marketing-send-bridge";
import { SubmissionService } from "../src/service";
import { HttpSubmissionPort } from "../src/client";
import { createUnsubscribeToken, verifyUnsubscribeToken } from "../src/unsubscribe";

const TOKEN = "t".repeat(24), SECRET = "s".repeat(24);
let smtp: SMTPServer, smtpPort: number, received: ParsedMail[], rejectTo: string | undefined;
let http: Server, base: string, service: SubmissionService;

const send = (n: number, email = `r${n}@example.test`): CampaignSend => ({ id: `c1:${n}`, campaignId: "c1", recipientContactId: `k${n}`, recipientEmail: email, variantId: "v", idempotencyKey: `stackalign-campaign:c1:${n}`, status: "queued", createdAt: 1 });
const render = async () => ({ subject: "Hello", html: "<p>Hi</p><p>1 Sender Way, Boston</p>", text: "Hi", fromName: "Acme" });

beforeEach(async () => {
  received = []; rejectTo = undefined;
  smtp = new SMTPServer({ authOptional: true, disabledCommands: ["STARTTLS"],
    onRcptTo(addr, _s, cb) { if (addr.address === rejectTo) { const e = Object.assign(new Error("550 no such user"), { responseCode: 550 }); return cb(e); } cb(); },
    onData(stream, _s, cb) { simpleParser(stream).then((m) => { received.push(m); cb(); }, cb); } });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  smtpPort = (smtp.server.address() as AddressInfo).port;
  service = new SubmissionService({ smtp: { host: "127.0.0.1", port: smtpPort, secure: false, ignoreTLS: true }, fromAddress: "news@example.test", apiToken: TOKEN, unsubscribeSecret: SECRET, publicBaseUrl: "https://mail.example.test" });
  http = service.createServer();
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  await deleteMarketingOutboxDatabaseForTests();
});
afterEach(async () => { http.close(); await new Promise((r) => smtp.close(() => r(null))); await deleteMarketingOutboxDatabaseForTests(); });

describe("mail submission over real SMTP", () => {
  it("delivers through the bridge with RFC 8058 headers, marks submitted only on acceptance, and does not double-send", async () => {
    const port = new HttpSubmissionPort({ baseUrl: base, token: TOKEN, render });
    const bridge = new InternalMarketingSendBridge(port);
    await bridge.enqueue(send(1));
    expect(await bridge.drain()).toMatchObject({ submitted: 1, failed: 0, pending: 0 });
    expect(received).toHaveLength(1);
    const mail = received[0]!;
    expect(mail.to).toMatchObject({ text: "r1@example.test" });
    expect(mail.from?.text).toContain("news@example.test");
    expect(mail.headerLines.find((h) => h.key === "list-unsubscribe-post")?.line).toMatch(/List-Unsubscribe=One-Click/);
    const lu = mail.headerLines.find((h) => h.key === "list-unsubscribe")?.line ?? "";
    const url = /<(https:\/\/mail\.example\.test\/u\/[^>]+)>/.exec(lu)?.[1];
    expect(url).toBeTruthy();
    expect(verifyUnsubscribeToken(SECRET, url!.split("/u/")[1]!)).toEqual({ email: "r1@example.test", campaignId: "c1" });
    // Same idempotency key submitted again (e.g. after a crash before the outbox update) must not send a second email.
    expect(await port.submitCampaignMessage(send(1), send(1).idempotencyKey)).toMatchObject({ accepted: true });
    expect(received).toHaveLength(1);
  });

  it("reports a rejected recipient as not accepted and never as submitted", async () => {
    rejectTo = "bad@example.test";
    const bridge = new InternalMarketingSendBridge(new HttpSubmissionPort({ baseUrl: base, token: TOKEN, render }));
    await bridge.enqueue(send(2, "bad@example.test"));
    const result = await bridge.drain();
    expect(result.submitted).toBe(0);
    expect(result.pending + result.failed).toBeGreaterThan(0);
    expect(received).toHaveLength(0);
  });

  it("rejects missing or wrong tokens and header-injection attempts", async () => {
    const bad = new HttpSubmissionPort({ baseUrl: base, token: "x".repeat(24), render });
    await expect(bad.submitCampaignMessage(send(3), "k3")).rejects.toThrow(/401/);
    const inj = new HttpSubmissionPort({ baseUrl: base, token: TOKEN, render: async () => ({ ...(await render()), subject: "Hi\r\nBcc: evil@example.test" }) });
    await expect(inj.submitCampaignMessage(send(4), "k4")).rejects.toThrow(/400/);
    expect(received).toHaveLength(0);
  });

  it("one-click unsubscribe is recorded from a signed link and exposed to the workspace; forged links are refused", async () => {
    const token = createUnsubscribeToken(SECRET, "Gone@Example.test", "c1");
    expect((await fetch(`${base}/u/${token}`, { method: "POST" })).status).toBe(200);
    expect((await fetch(`${base}/u/${token}x`, { method: "POST" })).status).toBe(400);
    const port = new HttpSubmissionPort({ baseUrl: base, token: TOKEN, render });
    expect(await port.fetchUnsubscribes(0)).toMatchObject([{ email: "gone@example.test", campaignId: "c1" }]);
  });

  it("client refuses non-https remote service URLs", () => {
    expect(() => new HttpSubmissionPort({ baseUrl: "http://mail.example.test", token: TOKEN, render })).toThrow(/https/);
  });
});

describe("cross-origin access", () => {
  it("answers preflight only for allowed origins", async () => {
    const svc = new SubmissionService({ smtp: { host: "127.0.0.1", port: 1 }, fromAddress: "news@example.test", apiToken: TOKEN, unsubscribeSecret: SECRET, publicBaseUrl: "https://mail.example.test", allowedOrigins: ["https://app.example.test"] });
    const srv = svc.createServer(); await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const b = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const ok = await fetch(`${b}/v1/submit`, { method: "OPTIONS", headers: { origin: "https://app.example.test" } });
    expect(ok.status).toBe(204); expect(ok.headers.get("access-control-allow-origin")).toBe("https://app.example.test");
    expect((await fetch(`${b}/v1/submit`, { method: "OPTIONS", headers: { origin: "https://evil.example.test" } })).status).toBe(403);
    srv.close();
  });
});

import { hashPassword, RateLimiter } from "../src/auth";

describe("authentication, CSRF and public opt-in", () => {
  let srv: Server, b: string, svc: SubmissionService;
  beforeEach(async () => {
    svc = new SubmissionService({ smtp: { host: "127.0.0.1", port: smtpPort, ignoreTLS: true }, fromAddress: "news@example.test", apiToken: TOKEN, unsubscribeSecret: SECRET, publicBaseUrl: "https://mail.example.test",
      users: [{ username: "admin", passwordHash: await hashPassword("correct horse battery") }], publicOptInOrigins: ["https://landing.example.test"] });
    srv = svc.createServer(); await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    b = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterEach(() => { srv.close(); });
  const login = (password: string, username = "admin") => fetch(`${b}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });

  it("signs in with a password, sets an HttpOnly SameSite=Strict cookie, and rejects wrong passwords", async () => {
    expect((await login("wrong password!!")).status).toBe(401);
    expect((await login("correct horse battery", "nobody")).status).toBe(401);
    const ok = await login("correct horse battery");
    expect(ok.status).toBe(200);
    const cookie = ok.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/); expect(cookie).toMatch(/SameSite=Strict/);
    const { csrfToken } = (await ok.json()) as { csrfToken: string };
    const session = cookie.split(";")[0]!;
    expect((await fetch(`${b}/auth/session`, { headers: { cookie: session } })).status).toBe(200);
    expect((await fetch(`${b}/v1/optins`)).status).toBe(401);
    expect((await fetch(`${b}/v1/optins`, { headers: { cookie: session } })).status).toBe(200);
    // CSRF: a cookie-authenticated write without the token, or from another origin, is refused.
    const payload = JSON.stringify({ idempotencyKey: "csrf1", sendId: "s", campaignId: "c", to: "csrf@example.test", fromName: "A", subject: "S", html: "<p>x</p>" });
    const headers = { "content-type": "application/json", cookie: session };
    expect((await fetch(`${b}/v1/submit`, { method: "POST", headers, body: payload })).status).toBe(401);
    expect((await fetch(`${b}/v1/submit`, { method: "POST", headers: { ...headers, "x-csrf-token": csrfToken, origin: "https://evil.example.test" }, body: payload })).status).toBe(403);
    expect(received).toHaveLength(0);
    expect((await fetch(`${b}/v1/submit`, { method: "POST", headers: { ...headers, "x-csrf-token": csrfToken }, body: payload })).status).toBe(200);
    expect(received).toHaveLength(1);
    expect((await fetch(`${b}/auth/logout`, { method: "POST", headers: { cookie: session, "x-csrf-token": csrfToken } })).status).toBe(200);
    expect((await fetch(`${b}/auth/session`, { headers: { cookie: session } })).status).toBe(401);
  });

  it("locks out repeated failed sign-ins", async () => {
    for (let i = 0; i < 5; i++) await login("bad password 123");
    expect((await login("correct horse battery")).status).toBe(429);
  });

  it("captures the visitor's IP and user agent server-side, ignores honeypot submissions and enforces consent and rate limits", async () => {
    const post = (body: object, headers: Record<string, string> = {}) => fetch(`${b}/public/optin`, { method: "POST", headers: { "content-type": "application/json", "user-agent": "VisitorBrowser/1.0", ...headers }, body: JSON.stringify(body) });
    const good = { email: "Visitor@Example.test", consentText: "I agree to receive email.", consentChecked: true, source: "funnel:lead/optin" };
    expect((await post(good, { origin: "https://landing.example.test" })).status).toBe(200);
    expect((await post({ ...good, email: "bot@example.test", website: "http://spam" })).status).toBe(200); // silently dropped
    expect((await post({ ...good, consentChecked: false })).status).toBe(400);
    expect((await post(good, { origin: "https://evil.example.test" })).status).toBe(403);
    const list = await svc.store.listOptIns(0);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ email: "visitor@example.test", consentText: "I agree to receive email.", userAgent: "VisitorBrowser/1.0", source: "funnel:lead/optin" });
    expect(list[0]!.ip).toMatch(/127\.0\.0\.1|::1/); // client-supplied values are never trusted
    const spoof = await post({ ...good, email: "spoof@example.test", ip: "9.9.9.9" }, { "x-forwarded-for": "9.9.9.9" });
    expect(spoof.status).toBe(200);
    expect((await svc.store.listOptIns(0)).at(-1)!.ip).not.toBe("9.9.9.9"); // proxy headers ignored unless trustProxy
    let status = 200; for (let i = 0; i < 12 && status === 200; i++) status = (await post({ ...good, email: `n${i}@example.test` })).status;
    expect(status).toBe(429);
  });

  it("rate limiter resets after its window", () => {
    let t = 0; const rl = new RateLimiter(2, 1000, () => t);
    expect([rl.take("a"), rl.take("a"), rl.take("a")]).toEqual([true, true, false]);
    t = 1001; expect(rl.take("a")).toBe(true);
  });
});

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileSubmissionStore } from "../src/file-store";
describe("file store", () => {
  it("keeps accepted keys, unsubscribes and sign-ups across a restart", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "sa-store-")), "state.json");
    const a = new FileSubmissionStore(path);
    await a.markAccepted("k", "m1"); await a.addUnsubscribe({ email: "x@example.test", campaignId: "c", at: 5 });
    await a.addOptIn({ id: "1", email: "y@example.test", consentText: "ok", source: "s", ip: "1.1.1.1", userAgent: "ua", at: 6 });
    const b = new FileSubmissionStore(path);
    expect(await b.getAccepted("k")).toEqual({ submissionId: "m1" });
    expect(await b.listUnsubscribes(0)).toHaveLength(1);
    expect(await b.listOptIns(0)).toHaveLength(1);
  });
});
