import type { CampaignSend } from "@stackalign/campaign-engine";
import type { MailServerSubmissionPort } from "@stackalign/marketing-send-bridge";
import type { OptInRecord, SubmitRequest, SubmitResponse, UnsubscribeRecord } from "./types";

export interface RenderedMessage { subject: string; html: string; text?: string; fromName: string }

export interface HttpSubmissionPortOptions {
  baseUrl: string;
  /** Service-to-service bearer token. Omit when using a signed-in same-origin session. */
  token?: string;
  /** CSRF token returned by /auth/login; with it, requests use the session cookie instead of a bearer token. */
  csrfToken?: string;
  /** Renders the campaign's content for one recipient. Must include the sender's physical address and an unsubscribe link in the body. */
  render: (send: CampaignSend) => Promise<RenderedMessage>;
  fetch?: typeof fetch;
}

function assertSecureBase(baseUrl: string): URL {
  const u = new URL(baseUrl);
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) throw new Error("Submission service URL must be https (http is allowed only for localhost).");
  return u;
}

/** MailServerSubmissionPort that talks to the SubmissionService. `accepted: true` is returned only when the service confirms SMTP acceptance. */
export class HttpSubmissionPort implements MailServerSubmissionPort {
  private readonly base: URL;
  private readonly doFetch: typeof fetch;
  constructor(private readonly options: HttpSubmissionPortOptions) {
    this.base = assertSecureBase(options.baseUrl);
    this.doFetch = options.fetch ?? ((...a) => fetch(...a));
  }

  private authInit(): RequestInit & { headers: Record<string, string> } {
    if (this.options.csrfToken) return { credentials: "same-origin", headers: { "x-csrf-token": this.options.csrfToken } };
    if (!this.options.token) throw new Error("Neither an API token nor a signed-in session is configured.");
    return { headers: { authorization: `Bearer ${this.options.token}` } };
  }

  async submitCampaignMessage(send: CampaignSend, idempotencyKey: string): Promise<{ accepted: boolean; submissionId?: string }> {
    const rendered = await this.options.render(send);
    const body: SubmitRequest = { idempotencyKey, sendId: send.id, campaignId: send.campaignId, to: send.recipientEmail, ...rendered };
    const res = await this.doFetch(new URL("/v1/submit", this.base), { method: "POST", ...this.authInit(), headers: { "content-type": "application/json", ...this.authInit().headers }, body: JSON.stringify(body) });
    const parsed = (await res.json().catch(() => ({}))) as Partial<SubmitResponse>;
    if (res.status === 200 && parsed.accepted === true) return { accepted: true, submissionId: parsed.submissionId };
    if (res.status === 422) return { accepted: false };
    throw new Error(`Submission service error ${res.status}: ${parsed.error ?? "unknown"}`);
  }

  async fetchUnsubscribes(since: number): Promise<UnsubscribeRecord[]> {
    const res = await this.doFetch(new URL(`/v1/unsubscribes?since=${since}`, this.base), this.authInit());
    if (!res.ok) throw new Error(`Unsubscribe fetch failed with ${res.status}`);
    return ((await res.json()) as { unsubscribes: UnsubscribeRecord[] }).unsubscribes;
  }

  async fetchOptIns(since: number): Promise<OptInRecord[]> {
    const res = await this.doFetch(new URL(`/v1/optins?since=${since}`, this.base), this.authInit());
    if (!res.ok) throw new Error(`Opt-in fetch failed with ${res.status}`);
    return ((await res.json()) as { optins: OptInRecord[] }).optins;
  }
}
