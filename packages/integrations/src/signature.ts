import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { HeaderBag } from "./connector";

export function header(headers: HeaderBag, name: string): string | undefined {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return Array.isArray(value) ? value[0] : value;
  }
  return undefined;
}

/** Constant-time string comparison independent of input length. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

export const HUBSPOT_MAX_SKEW_MS = 5 * 60 * 1000;

/** HubSpot v3: base64(HMAC-SHA256(clientSecret, METHOD + URL + body + timestamp)), timestamp within 5 minutes. */
export function verifyHubSpotV3(opts: { clientSecret: string; method: string; url: string; body: string; headers: HeaderBag; now: number }): boolean {
  const signature = header(opts.headers, "x-hubspot-signature-v3");
  const timestamp = header(opts.headers, "x-hubspot-request-timestamp");
  if (!signature || !timestamp || !/^\d{10,16}$/.test(timestamp)) return false;
  if (Math.abs(opts.now - Number(timestamp)) > HUBSPOT_MAX_SKEW_MS) return false;
  const expected = createHmac("sha256", opts.clientSecret).update(`${opts.method.toUpperCase()}${opts.url}${opts.body}${timestamp}`).digest("base64");
  return safeEqual(expected, signature);
}

export const SHARED_SECRET_HEADER = "x-stackalign-webhook-secret";
export const MIN_SHARED_SECRET_LENGTH = 32;

export function assertStrongSecret(secret: string): void {
  if (secret.length < MIN_SHARED_SECRET_LENGTH) throw new Error(`Webhook shared secret must be at least ${MIN_SHARED_SECRET_LENGTH} characters of random data`);
}

/**
 * Mailchimp and ActiveCampaign do not sign webhook payloads (per their docs). The registered URL carries a high-entropy
 * secret query parameter `s`; the HTTPS ingress must copy it into the SHARED_SECRET_HEADER before calling verify.
 * This authenticates the URL, not the payload bytes.
 */
export function verifySharedSecret(secret: string, headers: HeaderBag): boolean {
  const presented = header(headers, SHARED_SECRET_HEADER);
  return !!presented && safeEqual(secret, presented);
}

export function withSecretQuery(url: string, secret: string): string {
  assertStrongSecret(secret);
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("Webhook URL must be HTTPS");
  parsed.searchParams.set("s", secret);
  return parsed.toString();
}

export function sha256Hex(parts: Array<string | undefined>): string {
  return createHash("sha256").update(parts.map((p) => p ?? "").join("\u001f")).digest("hex");
}
