/**
 * Hand-authored HTTP fixtures derived from provider documentation (Mailchimp Marketing API, HubSpot 2026-09, ActiveCampaign v3).
 * They are NOT recordings of live API traffic. Live sandbox contract tests remain outstanding.
 */
export interface RecordedCall { url: string; method: string; headers: Record<string, string>; body: unknown }
export type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };

export function scriptedFetch(replies: Reply[] | ((call: RecordedCall) => Reply)) {
  const calls: RecordedCall[] = [];
  let i = 0;
  const fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const raw = init?.body;
    const call: RecordedCall = { url: String(input), method: String(init?.method ?? "GET"), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof raw === "string" ? JSON.parse(raw) : undefined };
    calls.push(call);
    const reply = typeof replies === "function" ? replies(call) : replies[i++];
    if (!reply) throw new Error(`Unscripted request #${calls.length}: ${call.method} ${call.url}`);
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(reply.body ?? {}), { status, headers: { "content-type": "application/json", ...reply.headers } });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

export const SECRET = "s3cr3t-s3cr3t-s3cr3t-s3cr3t-s3cr3t-0123";
export const compliance = { gate: "passed" as const, checkedAt: "2026-12-02T00:00:00.000Z", recipientCount: 3 };
export const campaignInput = {
  name: "December news", subject: "Hello", fromName: "StackAlign", fromEmail: "news@example.com", replyTo: "reply@example.com",
  audienceRef: "list-1", postalAddress: "1 Main St, Boston, MA 02110", html: "<html><body><p>Hi</p></body></html>", compliance,
};
