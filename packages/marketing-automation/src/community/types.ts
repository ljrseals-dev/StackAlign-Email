import type { CommunityEvent } from "../types";

export interface IdentityResolver { resolve(platform: CommunityEvent["platform"], handle: string): Promise<string | undefined> }
export interface CommunityConnector { readonly platform: CommunityEvent["platform"]; poll(cursor?: string): Promise<{ events: CommunityEvent[]; nextCursor?: string }> }

export class CommunityHttpError extends Error { constructor(message: string, readonly status: number) { super(message); this.name = "CommunityHttpError"; } }

export async function getJson<T>(fetcher: typeof fetch, url: URL, headers: Record<string, string>, timeoutMs = 15_000): Promise<T> {
  if (url.protocol !== "https:") throw new Error("Community endpoints must use HTTPS");
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetcher(url, { headers: { accept: "application/json", ...headers }, signal: controller.signal, redirect: "error" });
    if (!res.ok) throw new CommunityHttpError(`Community API responded ${res.status}`, res.status);
    return (await res.json()) as T;
  } finally { clearTimeout(timer); }
}

export function plainText(html: string, max = 1000): string { return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max); }
