import { createHmac, timingSafeEqual } from "node:crypto";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const sign = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("base64url");

/** Self-contained, HMAC-signed unsubscribe token: no lookup table is needed to verify it. */
export function createUnsubscribeToken(secret: string, email: string, campaignId: string): string {
  const body = b64(JSON.stringify({ e: email.toLowerCase(), c: campaignId }));
  return `${body}.${sign(secret, body)}`;
}

export function verifyUnsubscribeToken(secret: string, token: string): { email: string; campaignId: string } | null {
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) return null;
  const expected = Buffer.from(sign(secret, body)); const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { e?: unknown; c?: unknown };
    return typeof parsed.e === "string" && typeof parsed.c === "string" ? { email: parsed.e, campaignId: parsed.c } : null;
  } catch { return null; }
}
