import { createHmac } from "node:crypto";
import { ConnectorHttp, requireHttpsBaseUrl } from "../http";
import { ConnectorError, assertCampaignInput, toNumber, type CampaignStats, type Connector, type ConnectorCampaignInput, type HeaderBag, type SendResult, type WebhookSubscription } from "../connector";
import { decodeBody, parseActiveCampaignWebhook, type EspEvent } from "../events";
import { assertStrongSecret, header, safeEqual, verifySharedSecret, withSecretQuery } from "../signature";
import type { ConnectorHttpOptions } from "../types";

export interface ActiveCampaignConnectorOptions extends ConnectorHttpOptions {
  apiBaseUrl: string;
  apiToken: string;
  /** ≥32 random chars carried in the registered webhook URL. */
  webhookSecret: string;
  /** Optional: ActiveCampaign can HMAC-SHA256 the body into a custom header (webhook custom header with is_signature). Name and secret must match what was registered. */
  signature?: { header: string; secret: string };
}

export const ACTIVECAMPAIGN_WEBHOOK_EVENTS = ["sent", "open", "click", "bounce", "subscribe", "unsubscribe"] as const;

/**
 * ActiveCampaign v3 documents campaign *record* creation only (POST /campaign: name + type). Message content, audience and
 * scheduling are not documented in v3, so sendCampaign returns a typed NOT_SUPPORTED error instead of pretending.
 */
export class ActiveCampaignConnector implements Connector {
  readonly provider = "activecampaign" as const;
  private readonly http: ConnectorHttp;
  private readonly base: URL;
  private readonly headers: HeadersInit;

  constructor(private readonly options: ActiveCampaignConnectorOptions) {
    this.base = requireHttpsBaseUrl(options.apiBaseUrl);
    if (!/\.api-[a-z0-9-]+\.com$/.test(this.base.hostname) || (this.base.pathname && this.base.pathname !== "/")) throw new Error("ActiveCampaign API base must be an account HTTPS API hostname");
    if (!options.apiToken.trim()) throw new Error("ActiveCampaign API token is required");
    assertStrongSecret(options.webhookSecret);
    if (options.signature) assertStrongSecret(options.signature.secret);
    this.http = new ConnectorHttp(options);
    this.headers = { "Api-Token": options.apiToken, Accept: "application/json", "Content-Type": "application/json" };
  }

  async createCampaign(input: ConnectorCampaignInput): Promise<string> {
    assertCampaignInput(input);
    const r = await this.http.request<{ campaign?: { id?: string } ; id?: string }>(new URL("/api/3/campaign", this.base), { method: "POST", headers: this.headers, body: JSON.stringify({ campaign: { name: input.name, type: "single" } }) });
    const id = r?.campaign?.id ?? r?.id;
    if (!id) throw new ConnectorError("UNEXPECTED_RESPONSE", "ActiveCampaign did not return a campaign id");
    return String(id);
  }

  async sendCampaign(_externalId: string): Promise<SendResult> {
    throw new ConnectorError("NOT_SUPPORTED", "ActiveCampaign API v3 documents no message-content or send operation for campaigns; send from the ActiveCampaign UI or use the internal StackAlign send backend");
  }

  async getCampaignStats(externalId: string): Promise<CampaignStats> {
    const r = await this.http.request<{ campaign?: Record<string, unknown> }>(new URL(`/api/3/campaigns/${encodeURIComponent(externalId)}`, this.base), { method: "GET", headers: this.headers });
    const c = r.campaign ?? {};
    return { externalId, sent: toNumber(c.send_amt), clicks: toNumber(c.linkclicks), uniqueClicks: toNumber(c.uniquelinkclicks), bounces: toNumber(c.hardbounces) + toNumber(c.softbounces), unsubscribes: toNumber(c.unsubscribes), opens: { count: toNumber(c.opens), reliability: "unreliable-apple-mpp" } };
  }

  async subscribeWebhooks(url: string): Promise<WebhookSubscription> {
    const target = withSecretQuery(url, this.options.webhookSecret);
    const r = await this.http.request<{ webhook?: { id?: string } }>(new URL("/api/3/webhooks", this.base), {
      method: "POST", headers: this.headers,
      body: JSON.stringify({ webhook: { name: "StackAlign analytics", url: target, events: [...ACTIVECAMPAIGN_WEBHOOK_EVENTS], sources: ["public", "admin", "api", "system"] } }),
    });
    const id = r?.webhook?.id;
    if (!id) throw new ConnectorError("UNEXPECTED_RESPONSE", "ActiveCampaign did not return a webhook id");
    return { id: String(id), url };
  }

  /** Authenticates the URL secret; when a body signature header is configured it must ALSO verify (hex or base64 HMAC-SHA256). */
  verifyWebhookSignature(payload: string | Uint8Array, headers: HeaderBag): boolean {
    if (!verifySharedSecret(this.options.webhookSecret, headers)) return false;
    const sig = this.options.signature;
    if (!sig) return true;
    const presented = header(headers, sig.header);
    if (!presented) return false;
    const mac = createHmac("sha256", sig.secret).update(decodeBody(payload));
    const digest = mac.digest();
    return safeEqual(digest.toString("hex"), presented.toLowerCase()) || safeEqual(digest.toString("base64"), presented);
  }
  parseWebhook(payload: string | Uint8Array): EspEvent[] { return parseActiveCampaignWebhook(payload); }
}
