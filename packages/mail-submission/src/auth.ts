import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

/** Format: scrypt$<saltB64>$<hashB64>. */
export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12) throw new Error("Password must be at least 12 characters.");
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${(await scrypt(password, salt, 64)).toString("base64")}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scrypt(password, Buffer.from(salt, "base64"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Fixed-window limiter. In-memory: one process only; put a shared limiter in front for multi-instance deployments. */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  constructor(private readonly max: number, private readonly windowMs: number, private readonly now: () => number = Date.now) {}
  /** Returns true when the action is allowed (and counts it). */
  take(key: string): boolean {
    const t = this.now();
    const e = this.hits.get(key);
    if (!e || e.resetAt <= t) { this.hits.set(key, { count: 1, resetAt: t + this.windowMs }); this.prune(t); return true; }
    if (e.count >= this.max) return false;
    e.count += 1; return true;
  }
  private prune(t: number) { if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k); }
}

export interface Session { id: string; username: string; csrf: string; expiresAt: number }
export interface UserRecord { username: string; passwordHash: string }

export class SessionManager {
  private readonly sessions = new Map<string, Session>();
  constructor(private readonly users: UserRecord[], private readonly ttlMs = 8 * 3600_000, private readonly now: () => number = Date.now) {}

  async login(username: string, password: string): Promise<Session | null> {
    const user = this.users.find((u) => u.username === username);
    // Always run a hash comparison so unknown users and wrong passwords take similar time.
    const ok = await verifyPassword(password, user?.passwordHash ?? "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(64).toString("base64"));
    if (!user || !ok) return null;
    const session: Session = { id: randomBytes(32).toString("base64url"), username, csrf: randomBytes(24).toString("base64url"), expiresAt: this.now() + this.ttlMs };
    this.sessions.set(session.id, session);
    return session;
  }
  get(id: string | undefined): Session | undefined {
    if (!id) return undefined;
    const s = this.sessions.get(id);
    if (!s) return undefined;
    if (s.expiresAt <= this.now()) { this.sessions.delete(id); return undefined; }
    return s;
  }
  destroy(id: string | undefined) { if (id) this.sessions.delete(id); }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) { const i = part.indexOf("="); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
