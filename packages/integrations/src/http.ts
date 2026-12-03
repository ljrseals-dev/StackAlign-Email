import { ConnectorHttpError, type ConnectorHttpOptions } from "./types";

export class ConnectorHttp {
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: ConnectorHttpOptions = {}) {
    this.fetcher = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async request<T>(url: URL, init: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetcher(url, { ...init, signal: controller.signal });
      const body = response.status === 204 ? undefined : await response.json().catch(() => undefined);
      if (!response.ok) {
        const detail = extractDetail(body) ?? `Provider returned HTTP ${response.status}`;
        throw new ConnectorHttpError(detail, response.status, response.headers.get("retry-after") ?? undefined);
      }
      return body as T;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function requireHttpsBaseUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Provider base URL must be HTTPS and contain no embedded credentials, query, or fragment");
  }
  return url;
}

export function bearer(token: string): HeadersInit {
  if (!token.trim()) throw new Error("Provider access token is required");
  return { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" };
}

/** Provider error bodies use `detail` (Mailchimp), `message` (HubSpot/ActiveCampaign); bounded and never includes request data. */
function extractDetail(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const record = body as Record<string, unknown>;
  for (const key of ["detail", "message"]) {
    if (typeof record[key] === "string" && record[key]) return String(record[key]).slice(0, 240);
  }
  return undefined;
}
