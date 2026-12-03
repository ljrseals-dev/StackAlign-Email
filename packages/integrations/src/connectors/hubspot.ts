import { ConnectorHttp, bearer } from "../http";
import { ConnectorError, assertCampaignInput, toNumber, type CampaignStats, type Connector, type ConnectorCampaignInput, type HeaderBag, type SendResult, type WebhookSubscription } from "../connector";
import { parseHubSpotWebhook, type EspEvent } from "../events";
import { decodeBody } from "../events";
import { verifyHubSpotV3 } from "../signature";
import type { ConnectorHttpOptions } from "../types";
import type { PageDocument } from "@stackalign/page-editor/schema";

export interface HubSpotConnectorOptions extends ConnectorHttpOptions {
  accessToken: string;
  /** Private-app/OAuth client secret used to verify X-HubSpot-Signature-v3. */
  clientSecret: string;
  /** Exact public URL HubSpot posts webhooks to (signature input). */
  webhookUrl: string;
  /** Date-based API version. Default 2026-09 per spec; verified present in current HubSpot docs. */
  apiVersion?: string;
  /** Theme template the email is built on. Required by HubSpot in practice; the API spec does not define a format. */
  templatePath?: string;
  now?: () => number;
}

export interface WidgetMapping { widgetContainers: Record<string, unknown>; widgets: Record<string, unknown>; }

/**
 * Maps PageDocument blocks → HubSpot widgetContainers/widgets. HubSpot's published OpenAPI leaves these maps untyped, so the
 * rich_text widget shape here follows HubSpot's email module convention and is UNVERIFIED against a live portal.
 */
export function mapDocumentToWidgets(document: PageDocument, renderBlock: (block: PageDocument["blocks"][number]) => string): WidgetMapping {
  const widgets: Record<string, unknown> = {};
  const ids: string[] = [];
  for (const block of document.blocks) {
    const id = `sa_${block.id}`.replace(/[^A-Za-z0-9_]/g, "_");
    ids.push(id);
    widgets[id] = { id, name: id, type: "rich_text", order: ids.length, body: { html: renderBlock(block) } };
  }
  return { widgetContainers: { main: { name: "main", widgets: ids, type: "cell" } }, widgets };
}

export class HubSpotConnector implements Connector {
  readonly provider = "hubspot" as const;
  private readonly http: ConnectorHttp;
  private readonly headers: HeadersInit;
  private readonly base = "https://api.hubapi.com";
  private readonly version: string;

  constructor(private readonly options: HubSpotConnectorOptions) {
    if (!options.clientSecret.trim()) throw new Error("HubSpot client secret is required");
    if (new URL(options.webhookUrl).protocol !== "https:") throw new Error("HubSpot webhook URL must be HTTPS");
    this.version = options.apiVersion ?? "2026-09";
    if (!/^\d{4}-\d{2}$/.test(this.version)) throw new Error("HubSpot apiVersion must look like YYYY-MM");
    this.http = new ConnectorHttp(options);
    this.headers = bearer(options.accessToken);
  }

  private url(path: string) { return new URL(path, this.base); }

  async createCampaign(input: ConnectorCampaignInput): Promise<string> {
    assertCampaignInput(input);
    let widgetMapping: WidgetMapping;
    if (input.document) {
      const { sanitizeBlockProps, blockRegistry } = await import("@stackalign/page-editor");
      widgetMapping = mapDocumentToWidgets(input.document, (block) => `<table role="presentation" width="100%">${blockRegistry[block.type].renderEmail(sanitizeBlockProps(block))}</table>`);
    } else {
      widgetMapping = mapDocumentToWidgets({ schemaVersion: 1, id: "html", title: input.name, mode: "email", updatedAt: new Date(0).toISOString(), blocks: [{ id: "body", type: "html", props: { html: input.html } }] }, () => input.html!);
    }
    const body = {
      name: input.name, subject: input.subject,
      from: { fromName: input.fromName, replyTo: input.fromEmail },
      to: { contactLists: { include: [input.audienceRef] } },
      content: { ...(this.options.templatePath ? { templatePath: this.options.templatePath } : {}), ...widgetMapping, flexAreas: {} },
    };
    const created = await this.http.request<{ id?: string | number }>(this.url(`/marketing/emails/${this.version}`), { method: "POST", headers: this.headers, body: JSON.stringify(body) });
    if (created?.id === undefined || created.id === null) throw new ConnectorError("UNEXPECTED_RESPONSE", "HubSpot did not return an email id");
    return String(created.id);
  }

  /** Sends/schedules a regular marketing email to its configured lists. HubSpot docs: publish works with Marketing Hub Enterprise or the Transactional Email add-on. */
  async sendCampaign(externalId: string): Promise<SendResult> {
    await this.http.request<void>(this.url(`/marketing/emails/${this.version}/${encodeURIComponent(externalId)}/publish`), { method: "POST", headers: this.headers });
    return { externalId, state: "sending" };
  }

  /** Per-recipient send of an existing email template (the spec's single-send). Not a list send. */
  async sendSingle(args: { emailId: number; to: string; contactProperties?: Record<string, string>; customProperties?: Record<string, unknown>; sendId?: string }): Promise<{ status: string; statusId: string }> {
    const r = await this.http.request<{ status: string; statusId: string }>(this.url(`/marketing/email-campaigns/${this.version}/single-send`), {
      method: "POST", headers: this.headers,
      body: JSON.stringify({ emailId: args.emailId, message: { to: args.to, cc: [], bcc: [], replyTo: [], ...(args.sendId ? { sendId: args.sendId } : {}) }, contactProperties: args.contactProperties ?? {}, customProperties: args.customProperties ?? {} }),
    });
    return r;
  }

  async getCampaignStats(externalId: string): Promise<CampaignStats> {
    const u = this.url(`/marketing/emails/${this.version}/${encodeURIComponent(externalId)}`);
    u.searchParams.set("includeStats", "true");
    const r = await this.http.request<{ stats?: { counters?: Record<string, number> } }>(u, { method: "GET", headers: this.headers });
    const c = r.stats?.counters ?? {};
    return { externalId, sent: toNumber(c.sent), delivered: toNumber(c.delivered), clicks: toNumber(c.click), bounces: toNumber(c.bounce), unsubscribes: toNumber(c.unsubscribed), complaints: toNumber(c.spamreport), opens: { count: toNumber(c.open), reliability: "unreliable-apple-mpp" } };
  }

  /** HubSpot webhook target URLs are configured on the developer app, not through a portal-token API call. */
  async subscribeWebhooks(_url: string): Promise<WebhookSubscription> {
    throw new ConnectorError("NOT_SUPPORTED", "HubSpot webhook target URLs are set in the developer app's webhook settings; this connector only verifies deliveries");
  }

  verifyWebhookSignature(payload: string | Uint8Array, headers: HeaderBag): boolean {
    return verifyHubSpotV3({ clientSecret: this.options.clientSecret, method: "POST", url: this.options.webhookUrl, body: decodeBody(payload), headers, now: (this.options.now ?? Date.now)() });
  }
  parseWebhook(payload: string | Uint8Array): EspEvent[] { return parseHubSpotWebhook(payload); }
}
