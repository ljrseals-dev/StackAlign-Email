import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { MemorySubmissionStore, type SubmissionStore, type SubmitRequest, type SubmitResponse } from "./types";
import { RateLimiter, SessionManager, parseCookies, type UserRecord } from "./auth";
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { createUnsubscribeToken, verifyUnsubscribeToken } from "./unsubscribe";

export interface SubmissionServiceOptions {
  smtp: SMTPTransport.Options;
  /** Envelope/From address on the authenticated sending domain. Fixed by configuration, never taken from a request. */
  fromAddress: string;
  /** Bearer token the workspace must present. */
  apiToken: string;
  /** Public https base URL of this service, used to build the unsubscribe link. */
  publicBaseUrl: string;
  unsubscribeSecret: string;
  store?: SubmissionStore;
  now?: () => number;
  maxBodyBytes?: number;
  /** Browser origins allowed to call /v1/* (the workspace). Empty by default: no cross-origin access. */
  allowedOrigins?: string[];
  /** Operators who may sign in with a password (scrypt hashes from `hashPassword`). */
  users?: UserRecord[];
  /** Set true behind a TLS-terminating proxy that you control, to trust X-Forwarded-For and mark cookies Secure. */
  trustProxy?: boolean;
  /** Origins allowed to POST public opt-ins (your landing pages). Same-origin posts are always allowed. */
  publicOptInOrigins?: string[];
  /** Directory of the built workspace (dist) to serve at `/`. */
  staticDir?: string;
}

const EMAIL = /^[^\s@<>",;:\\]+@[^\s@<>",;:\\]+\.[^\s@<>",;:\\]+$/;
const noLineBreaks = (v: string) => !/[\r\n]/.test(v);

const PLACEHOLDER = /\{\{\s*unsubscribe_url\s*\}\}/g;
/** Fills `{{unsubscribe_url}}`; when the body has no placeholder a visible unsubscribe link is appended so every message carries one. */
export function withUnsubscribeLink(body: string, url: string, kind: "html" | "text"): string {
  if (PLACEHOLDER.test(body)) { PLACEHOLDER.lastIndex = 0; return body.replace(PLACEHOLDER, url); }
  PLACEHOLDER.lastIndex = 0;
  if (kind === "text") return `${body}\n\nUnsubscribe: ${url}\n`;
  const footer = `<p style="font-size:12px;color:#555;text-align:center"><a href="${url}">Unsubscribe</a></p>`;
  return /<\/body>/i.test(body) ? body.replace(/<\/body>/i, `${footer}</body>`) : body + footer;
}

export class SubmissionValidationError extends Error { constructor(message: string) { super(message); this.name = "SubmissionValidationError"; } }

export function validateSubmitRequest(body: unknown): SubmitRequest {
  const b = body as Partial<SubmitRequest> | null;
  if (!b || typeof b !== "object") throw new SubmissionValidationError("Body must be a JSON object.");
  for (const k of ["idempotencyKey", "sendId", "campaignId", "to", "fromName", "subject", "html"] as const) {
    if (typeof b[k] !== "string" || !b[k]!.trim()) throw new SubmissionValidationError(`${k} is required.`);
  }
  if (!EMAIL.test(b.to!) || !noLineBreaks(b.to!)) throw new SubmissionValidationError("to must be a single valid email address.");
  if (!noLineBreaks(b.subject!) || !noLineBreaks(b.fromName!) || b.fromName!.length > 100 || b.subject!.length > 300) throw new SubmissionValidationError("subject and fromName must be single-line and of reasonable length.");
  if (b.text !== undefined && typeof b.text !== "string") throw new SubmissionValidationError("text must be a string.");
  return b as SubmitRequest;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export class SubmissionService {
  readonly store: SubmissionStore;
  private readonly transporter: Transporter<SMTPTransport.SentMessageInfo>;
  private readonly inflight = new Map<string, Promise<SubmitResponse>>();
  private readonly now: () => number;
  readonly sessions: SessionManager;
  private readonly loginLimiter = new RateLimiter(5, 15 * 60_000);
  private readonly optInLimiter = new RateLimiter(10, 60 * 60_000);

  constructor(private readonly options: SubmissionServiceOptions, transporter?: Transporter<SMTPTransport.SentMessageInfo>) {
    if (!options.apiToken || options.apiToken.length < 16) throw new Error("apiToken must be at least 16 characters.");
    if (!options.unsubscribeSecret || options.unsubscribeSecret.length < 16) throw new Error("unsubscribeSecret must be at least 16 characters.");
    if (!EMAIL.test(options.fromAddress)) throw new Error("fromAddress must be a valid email address.");
    this.store = options.store ?? new MemorySubmissionStore();
    this.now = options.now ?? Date.now;
    this.sessions = new SessionManager(options.users ?? [], undefined, this.now);
    this.transporter = transporter ?? nodemailer.createTransport(options.smtp);
  }

  unsubscribeUrl(email: string, campaignId: string): string {
    return `${this.options.publicBaseUrl.replace(/\/$/, "")}/u/${createUnsubscribeToken(this.options.unsubscribeSecret, email, campaignId)}`;
  }

  /** Resolves `accepted: true` only after the SMTP server accepted the recipient. Duplicate keys never send twice. */
  submit(request: SubmitRequest): Promise<SubmitResponse> {
    const running = this.inflight.get(request.idempotencyKey);
    if (running) return running;
    const task = this.doSubmit(request).finally(() => this.inflight.delete(request.idempotencyKey));
    this.inflight.set(request.idempotencyKey, task);
    return task;
  }

  private async doSubmit(request: SubmitRequest): Promise<SubmitResponse> {
    const prior = await this.store.getAccepted(request.idempotencyKey);
    if (prior) return { accepted: true, submissionId: prior.submissionId, duplicate: true };
    const url = this.unsubscribeUrl(request.to, request.campaignId);
    const html = withUnsubscribeLink(request.html, url, "html");
    const text = request.text === undefined ? undefined : withUnsubscribeLink(request.text, url, "text");
    const info = await this.transporter.sendMail({
      from: { name: request.fromName, address: this.options.fromAddress },
      to: request.to,
      subject: request.subject,
      html,
      text,
      headers: {
        "List-Unsubscribe": `<${url}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        "Precedence": "bulk",
        "X-StackAlign-Campaign": request.campaignId.replace(/[\r\n]/g, "")
      }
    });
    const accepted = info.accepted.map((a) => String(typeof a === "string" ? a : a.address).toLowerCase());
    if (!accepted.includes(request.to.toLowerCase()) || info.rejected.length > 0) return { accepted: false, error: "The mail server rejected the recipient." };
    await this.store.markAccepted(request.idempotencyKey, info.messageId);
    return { accepted: true, submissionId: info.messageId };
  }

  private async readJson(req: IncomingMessage): Promise<unknown> {
    const limit = this.options.maxBodyBytes ?? 1_000_000;
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > limit) throw new SubmissionValidationError("Request body too large.");
      chunks.push(chunk as Buffer);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new SubmissionValidationError("Body is not valid JSON."); }
  }

  private clientIp(req: IncomingMessage): string {
    if (this.options.trustProxy) { const f = String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim(); if (f) return f; }
    return req.socket.remoteAddress ?? "unknown";
  }

  private get cookieName() { return this.options.trustProxy ? "__Host-sa_session" : "sa_session"; }

  /** Bearer token (service-to-service) OR a signed-in session. Session-authenticated writes must also present the CSRF token. */
  private authorized(req: IncomingMessage): boolean {
    const h = req.headers.authorization ?? "";
    if (h.startsWith("Bearer ")) return safeEqual(h.slice(7), this.options.apiToken);
    const session = this.sessions.get(parseCookies(req.headers.cookie)[this.cookieName]);
    if (!session) return false;
    if (req.method !== "GET" && req.method !== "HEAD") {
      const sent = String(req.headers["x-csrf-token"] ?? "");
      if (!safeEqual(sent, session.csrf)) return false;
      const origin = req.headers.origin;
      if (origin && !this.sameOrigin(req, origin)) return false;
    }
    return true;
  }

  private sameOrigin(req: IncomingMessage, origin: string): boolean {
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  }

  private serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): boolean {
    const root = this.options.staticDir;
    if (!root || (req.method !== "GET" && req.method !== "HEAD")) return false;
    const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
    let file = join(root, rel === "" ? "index.html" : rel);
    if (!file.startsWith(root + sep) && file !== root) return false;
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, "index.html");
    if (!existsSync(file)) return false;
    const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY" });
    createReadStream(file).pipe(res);
    return true;
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const json = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
    const html = (status: number, body: string) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); res.end(body); };

    const origin = req.headers.origin;
    if (origin && url.pathname.startsWith("/v1/") && !this.sameOrigin(req, origin)) {
      if (!(this.options.allowedOrigins ?? []).includes(origin)) return json(403, { error: "Origin not allowed" });
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "Origin");
      if (req.method === "OPTIONS") { res.writeHead(204, { "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST", "access-control-max-age": "600" }); return void res.end(); }
    }

    if (url.pathname.startsWith("/u/")) {
      const parsed = verifyUnsubscribeToken(this.options.unsubscribeSecret, url.pathname.slice(3));
      if (!parsed) return html(400, "<!doctype html><title>Invalid link</title><p>This unsubscribe link is not valid.</p>");
      if (req.method === "GET") return html(200, `<!doctype html><meta charset="utf-8"><title>Unsubscribe</title><form method="post"><p>Unsubscribe ${parsed.email.replace(/[<>&"]/g, "")} from this sender?</p><button type="submit">Unsubscribe</button></form>`);
      if (req.method === "POST") {
        await this.store.addUnsubscribe({ email: parsed.email, campaignId: parsed.campaignId, at: this.now() });
        return html(200, "<!doctype html><meta charset=\"utf-8\"><title>Unsubscribed</title><p>You have been unsubscribed.</p>");
      }
      return json(405, { error: "Method not allowed" });
    }

    if (url.pathname === "/auth/login" && req.method === "POST") {
      const ip = this.clientIp(req);
      const body = (await this.readJson(req)) as { username?: unknown; password?: unknown };
      const username = typeof body.username === "string" ? body.username : "";
      if (!this.loginLimiter.take(`ip:${ip}`) || !this.loginLimiter.take(`user:${username}`)) return json(429, { error: "Too many sign-in attempts. Try again later." });
      const origin = req.headers.origin;
      if (origin && !this.sameOrigin(req, origin)) return json(403, { error: "Cross-origin sign-in is not allowed." });
      const session = typeof body.password === "string" ? await this.sessions.login(username, body.password) : null;
      if (!session) return json(401, { error: "Invalid username or password." });
      res.setHeader("set-cookie", `${this.cookieName}=${session.id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor((session.expiresAt - this.now()) / 1000)}${this.options.trustProxy ? "; Secure" : ""}`);
      return json(200, { username: session.username, csrfToken: session.csrf });
    }
    if (url.pathname === "/auth/session" && req.method === "GET") {
      const s = this.sessions.get(parseCookies(req.headers.cookie)[this.cookieName]);
      return s ? json(200, { username: s.username, csrfToken: s.csrf }) : json(401, { error: "Not signed in." });
    }
    if (url.pathname === "/auth/logout" && req.method === "POST") {
      if (!this.authorized(req)) return json(401, { error: "Unauthorized" });
      this.sessions.destroy(parseCookies(req.headers.cookie)[this.cookieName]);
      res.setHeader("set-cookie", `${this.cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
      return json(200, { ok: true });
    }

    if (url.pathname === "/public/optin") {
      const origin = req.headers.origin;
      const allowed = !origin || this.sameOrigin(req, origin) || (this.options.publicOptInOrigins ?? []).includes(origin);
      if (!allowed) return json(403, { error: "Origin not allowed" });
      if (origin) { res.setHeader("access-control-allow-origin", origin); res.setHeader("vary", "Origin"); }
      if (req.method === "OPTIONS") { res.writeHead(204, { "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST", "access-control-max-age": "600" }); return void res.end(); }
      if (req.method !== "POST") return json(405, { error: "Method not allowed" });
      const ip = this.clientIp(req);
      if (!this.optInLimiter.take(ip)) return json(429, { error: "Too many sign-ups from this address. Try again later." });
      const b = (await this.readJson(req)) as { email?: unknown; consentText?: unknown; consentChecked?: unknown; source?: unknown; website?: unknown };
      // Honeypot: real visitors never see this field. Pretend success so bots learn nothing; store nothing.
      if (typeof b.website === "string" && b.website.trim() !== "") return json(200, { ok: true });
      if (typeof b.email !== "string" || !EMAIL.test(b.email) || b.email.length > 254) throw new SubmissionValidationError("A valid email address is required.");
      if (b.consentChecked !== true) throw new SubmissionValidationError("Consent must be given explicitly.");
      if (typeof b.consentText !== "string" || !b.consentText.trim() || b.consentText.length > 1000) throw new SubmissionValidationError("The consent text shown to the visitor is required.");
      const source = typeof b.source === "string" ? b.source.slice(0, 200) : "public-optin";
      await this.store.addOptIn({ id: randomUUID(), email: b.email.toLowerCase(), consentText: b.consentText, source, ip, userAgent: String(req.headers["user-agent"] ?? "unknown").slice(0, 300), at: this.now() });
      return json(200, { ok: true });
    }

    if (!url.pathname.startsWith("/v1/")) { if (this.serveStatic(req, res, url.pathname)) return; return json(404, { error: "Not found" }); }
    if (!this.authorized(req)) return json(401, { error: "Unauthorized" });
    if (url.pathname === "/v1/submit" && req.method === "POST") {
      const body = validateSubmitRequest(await this.readJson(req));
      const result = await this.submit(body);
      return json(result.accepted ? 200 : 422, result);
    }
    if (url.pathname === "/v1/optins" && req.method === "GET") {
      const since = Number(url.searchParams.get("since") ?? 0);
      return json(200, { optins: await this.store.listOptIns(Number.isFinite(since) ? since : 0) });
    }
    if (url.pathname === "/v1/unsubscribes" && req.method === "GET") {
      const since = Number(url.searchParams.get("since") ?? 0);
      return json(200, { unsubscribes: await this.store.listUnsubscribes(Number.isFinite(since) ? since : 0) });
    }
    return json(404, { error: "Not found" });
  }

  createServer(): Server {
    return createServer((req, res) => {
      this.handle(req, res).catch((error: unknown) => {
        const status = error instanceof SubmissionValidationError ? 400 : 502;
        // SMTP/transient failures: 502 so the bridge records the send as failed and retries; the message is never reported as accepted.
        if (!res.headersSent) res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify({ accepted: false, error: error instanceof Error ? error.message : "Submission failed" }));
      });
    });
  }
}
