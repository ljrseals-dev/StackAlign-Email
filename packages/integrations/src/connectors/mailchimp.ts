import { ConnectorHttp, bearer, requireHttpsBaseUrl } from "../http";
import { ConnectorError, assertCampaignInput, toNumber, domainOf, type CampaignStats, type Connector, type ConnectorCampaignInput, type HeaderBag, type PreSendReport, type SendResult, type WebhookSubscription } from "../connector";
import { parseMailchimpWebhook, type EspEvent } from "../events";
import { assertStrongSecret, verifySharedSecret, withSecretQuery } from "../signature";
import type { ConnectorHttpOptions } from "../types";

export interface MailchimpConnectorOptions extends ConnectorHttpOptions {
  /** https://usX.api.mailchimp.com/3.0 */
  apiBaseUrl: string;
  accessToken: string;
  /** ≥32 random chars. Carried in the registered webhook URL; Mailchimp does not sign webhook payloads. */
  webhookSecret: string;
}

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const norm = (v: unknown) => String(v ?? "").toLowerCase();

/** Mailchimp Marketing API campaign connector. Contacts/consent stay in StackAlign; the audience must already exist and be consented. */
export class MailchimpConnector implements Connector {
  readonly provider = "mailchimp" as const;
  private readonly http: ConnectorHttp;
  private readonly base: string;
  private readonly headers: HeadersInit;

  constructor(private readonly options: MailchimpConnectorOptions) {
    const url = requireHttpsBaseUrl(options.apiBaseUrl);
    if (!/\.api\.mailchimp\.com$/.test(url.hostname) || !["/3.0", "/3.0/"].includes(url.pathname)) throw new Error("Mailchimp API base must be a data-center /3.0 endpoint");
    assertStrongSecret(options.webhookSecret);
    this.base = url.toString().replace(/\/$/, "");
    this.http = new ConnectorHttp(options);
    this.headers = bearer(options.accessToken);
  }

  private url(path: string): URL { return new URL(`${this.base}${path}`); }
  private get<T>(path: string) { return this.http.request<T>(this.url(path), { method: "GET", headers: this.headers }); }
  private send<T>(method: string, path: string, body?: unknown) { return this.http.request<T>(this.url(path), { method, headers: this.headers, body: body === undefined ? undefined : JSON.stringify(body) }); }

  async createCampaign(input: ConnectorCampaignInput): Promise<string> {
    assertCampaignInput(input);
    const html = await this.resolveHtml(input);
    const created = await this.send<{ id?: string }>("POST", "/campaigns", {
      type: "regular",
      recipients: { list_id: input.audienceRef },
      settings: { subject_line: input.subject, title: input.name, from_name: input.fromName, reply_to: input.replyTo },
      tracking: { opens: false, html_clicks: true, text_clicks: true },
    });
    if (!created?.id) throw new ConnectorError("UNEXPECTED_RESPONSE", "Mailchimp did not return a campaign id");
    await this.send("PUT", `/campaigns/${encodeURIComponent(created.id)}/content`, { html: ensureFooter(html, input.postalAddress) });
    return created.id;
  }

  /** Surfaces the sender-domain authentication (DKIM) requirement and Mailchimp's own send checklist. Call before the first send and show the result in the UI. */
  async preSendRequirements(fromEmail: string, externalId?: string): Promise<PreSendReport> {
    const domain = domainOf(fromEmail);
    const domains = await this.get<{ domains?: Array<{ domain: string; authenticated?: boolean; verified?: boolean }> }>("/verified-domains");
    const match = domains.domains?.find((d) => d.domain.toLowerCase() === domain);
    const requirements: PreSendReport["requirements"] = [{
      id: "sender-domain-authenticated", met: !!match?.authenticated && !!match?.verified,
      detail: match ? `Domain ${domain}: verified=${!!match.verified}, authenticated(DKIM/SPF)=${!!match.authenticated}` : `Domain ${domain} is not registered in Mailchimp; add it and publish the DKIM/SPF DNS records before sending`,
    }];
    if (externalId) {
      const list = await this.get<{ is_ready?: boolean; items?: Array<{ type: string; heading?: string; details?: string }> }>(`/campaigns/${encodeURIComponent(externalId)}/send-checklist`);
      requirements.push({ id: "mailchimp-send-checklist", met: !!list.is_ready, detail: (list.items ?? []).filter((i) => i.type === "error").map((i) => `${i.heading ?? "item"}: ${i.details ?? ""}`).join("; ") || (list.is_ready ? "Ready" : "Not ready") });
    }
    return { ready: requirements.every((r) => r.met), requirements };
  }

  async sendCampaign(externalId: string): Promise<SendResult> {
    const id = encodeURIComponent(externalId);
    const checklist = await this.get<{ is_ready?: boolean }>(`/campaigns/${id}/send-checklist`);
    if (!checklist.is_ready) throw new ConnectorError("PRECONDITION_FAILED", "Mailchimp send checklist is not satisfied");
    await this.send("POST", `/campaigns/${id}/actions/send`);
    const status = await this.get<{ status?: string; queued_reason?: string; delivery_status?: { status?: string; reason?: string } }>(`/campaigns/${id}`);
    const reason = status.queued_reason ?? status.delivery_status?.reason;
    const s = norm(status.status), d = norm(status.delivery_status?.status);
    // Mailchimp's documented delivery_status can be "delayed"; the original spec also names "queued"/queued_reason. Treat all as backlog, never as failure.
    if (s === "queued" || d === "queued" || d === "delayed" || s === "schedule" || status.queued_reason) return { externalId, state: "queued", queuedReason: reason };
    if (s === "sent") return { externalId, state: "sent" };
    if (s === "sending") return { externalId, state: "sending" };
    return { externalId, state: "unknown" };
  }

  async getCampaignStats(externalId: string): Promise<CampaignStats> {
    const r = await this.get<{ emails_sent?: number; opens?: { opens_total?: number }; clicks?: { clicks_total?: number; unique_clicks?: number }; bounces?: { hard_bounces?: number; soft_bounces?: number; syntax_errors?: number }; unsubscribed?: number; abuse_reports?: number }>(`/reports/${encodeURIComponent(externalId)}`);
    return {
      externalId, sent: toNumber(r.emails_sent), clicks: toNumber(r.clicks?.clicks_total), uniqueClicks: toNumber(r.clicks?.unique_clicks),
      bounces: toNumber(r.bounces?.hard_bounces) + toNumber(r.bounces?.soft_bounces) + toNumber(r.bounces?.syntax_errors),
      unsubscribes: toNumber(r.unsubscribed), complaints: toNumber(r.abuse_reports),
      opens: { count: toNumber(r.opens?.opens_total), reliability: "unreliable-apple-mpp" },
    };
  }

  /** Registers a list webhook. The audience id is taken from the connector call argument. */
  async subscribeWebhooks(url: string, audienceId?: string): Promise<WebhookSubscription> {
    if (!audienceId) throw new ConnectorError("INVALID_INPUT", "Mailchimp webhooks are per audience: pass audienceId");
    const target = withSecretQuery(url, this.options.webhookSecret);
    const r = await this.send<{ id?: string }>("POST", `/lists/${encodeURIComponent(audienceId)}/webhooks`, {
      url: target, events: { subscribe: true, unsubscribe: true, cleaned: true, campaign: true, profile: false, upemail: false }, sources: { user: true, admin: true, api: true },
    });
    if (!r?.id) throw new ConnectorError("UNEXPECTED_RESPONSE", "Mailchimp did not return a webhook id");
    return { id: r.id, url };
  }

  verifyWebhookSignature(_payload: string | Uint8Array, headers: HeaderBag): boolean { return verifySharedSecret(this.options.webhookSecret, headers); }
  parseWebhook(payload: string | Uint8Array): EspEvent[] { return parseMailchimpWebhook(payload); }

  private async resolveHtml(input: ConnectorCampaignInput): Promise<string> {
    if (input.html?.trim()) return input.html;
    const { renderEmail } = await import("@stackalign/page-editor/email");
    return renderEmail(input.document!);
  }
}

/** CAN-SPAM/CASL: every message needs a postal address and an unsubscribe link. Mailchimp substitutes *|UNSUB|*. */
export function ensureFooter(html: string, postalAddress: string): string {
  if (html.includes("*|UNSUB|*") && html.includes(esc(postalAddress))) return html;
  const footer = `<p style="font-family:Arial,sans-serif;font-size:12px;color:#666666;text-align:center;">${esc(postalAddress)}<br><a href="*|UNSUB|*">Unsubscribe</a></p>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${footer}</body>`) : html + footer;
}
