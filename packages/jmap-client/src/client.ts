import { z } from "zod";

const SessionSchema = z.object({
  apiUrl: z.string().url(),
  downloadUrl: z.string(),
  uploadUrl: z.string(),
  eventSourceUrl: z.string(),
  accounts: z.record(z.string(), z.object({
    name: z.string(),
    isPrimary: z.boolean().optional(),
    accountCapabilities: z.record(z.string(), z.unknown()).optional()
  })),
  primaryAccounts: z.record(z.string(), z.string()).optional(),
  capabilities: z.record(z.string(), z.unknown())
});

export type JmapSession = z.infer<typeof SessionSchema>;

export class JmapClient {
  constructor(
    private readonly sessionUrl: string,
    private readonly fetcher: typeof fetch = fetch
  ) {}

  async discover(signal?: AbortSignal): Promise<JmapSession> {
    const response = await this.fetcher(this.sessionUrl, {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
      signal
    });
    if (!response.ok) throw new Error(`JMAP session discovery failed: ${response.status}`);
    const json: unknown = await response.json();
    return SessionSchema.parse(json);
  }

  async call<T>(
    apiUrl: string,
    using: string[],
    methodCalls: unknown[],
    signal?: AbortSignal
  ): Promise<T> {
    const response = await this.fetcher(apiUrl, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ using, methodCalls }),
      signal
    });
    if (!response.ok) throw new Error(`JMAP request failed: ${response.status}`);
    return await response.json() as T;
  }
}
