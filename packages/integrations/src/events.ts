import type { MarketingProvider } from "./types";
import { sha256Hex } from "./signature";
import { IdempotentWebhookIngestor, type ProviderWebhookEvent, type WebhookEventStore, type WebhookHandler } from "./webhooks";

export type EspEventKind = "sent" | "delivered" | "opened" | "clicked" | "bounced" | "subscribed" | "unsubscribed" | "complained";

export interface EspEvent {
  eventId: string;
  provider: MarketingProvider;
  kind: EspEventKind;
  campaignExternalId?: string;
  email?: string;
  occurredAt: string;
  url?: string;
  /** True for `opened`: Apple MPP / image proxies make opens unreliable. Never use as a success metric or trigger. */
  unreliable?: boolean;
}

export interface EspEventSink { record(event: EspEvent): Promise<void> }

export function decodeBody(payload: string | Uint8Array): string {
  return typeof payload === "string" ? payload : new TextDecoder().decode(payload);
}

/** Parses application/x-www-form-urlencoded with PHP-style bracket keys into a flat map ("contact[email]" kept verbatim). */
export function parseForm(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(body)) out[k] = v;
  return out;
}

function iso(value: string | undefined, assumeUtc = false): string {
  if (!value) return new Date(0).toISOString();
  const normalized = assumeUtc && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? `${value.replace(" ", "T")}Z` : value;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
}

const email = (v: string | undefined) => v?.trim().toLowerCase() || undefined;

/** Mailchimp list webhooks. No event id is provided, so a deterministic fingerprint is derived. fired_at timezone is not documented clearly; treated as UTC. */
export function parseMailchimpWebhook(payload: string | Uint8Array): EspEvent[] {
  const f = parseForm(decodeBody(payload));
  const type = f.type;
  let kind: EspEventKind | undefined;
  if (type === "subscribe") kind = "subscribed";
  else if (type === "unsubscribe") kind = "unsubscribed";
  else if (type === "cleaned") kind = f["data[reason]"] === "abuse" ? "complained" : "bounced";
  else if (type === "campaign" && f["data[status]"] === "sent") kind = "sent";
  if (!kind) return [];
  const eventId = sha256Hex(["mailchimp", type, f.fired_at, f["data[id]"], f["data[email]"], f["data[list_id]"]]);
  return [{ eventId, provider: "mailchimp", kind, email: email(f["data[email]"]), campaignExternalId: type === "campaign" ? f["data[id]"] : undefined, occurredAt: iso(f.fired_at, true) }];
}

/** ActiveCampaign webhooks (form-encoded). Docs show no event id and no signature; id is a deterministic fingerprint. */
export function parseActiveCampaignWebhook(payload: string | Uint8Array): EspEvent[] {
  const f = parseForm(decodeBody(payload));
  const map: Record<string, EspEventKind> = { sent: "sent", open: "opened", click: "clicked", bounce: "bounced", subscribe: "subscribed", unsubscribe: "unsubscribed" };
  const kind = f.type ? map[f.type] : undefined;
  if (!kind) return [];
  const url = f.link || f["link[url]"] || undefined;
  const eventId = sha256Hex(["activecampaign", f.type, f.date_time, f["campaign[id]"], f["contact[id]"], f["contact[email]"], url]);
  return [{ eventId, provider: "activecampaign", kind, email: email(f["contact[email]"]), campaignExternalId: f["campaign[id]"] || undefined, occurredAt: iso(f.date_time), url, unreliable: kind === "opened" || undefined }];
}

/** HubSpot webhook batches are JSON arrays carrying eventId. Type mapping is best-effort; unknown types are dropped. */
export function parseHubSpotWebhook(payload: string | Uint8Array): EspEvent[] {
  let data: unknown;
  try { data = JSON.parse(decodeBody(payload)); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const events: EspEvent[] = [];
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const type = String(r.subscriptionType ?? r.eventType ?? "").toLowerCase();
    const kind: EspEventKind | undefined = /unsub/.test(type) ? "unsubscribed" : /spam|complain/.test(type) ? "complained" : /bounce/.test(type) ? "bounced"
      : /click/.test(type) ? "clicked" : /open/.test(type) ? "opened" : /deliver/.test(type) ? "delivered" : /(^|[._])sent$/.test(type) ? "sent" : undefined;
    if (!kind || r.eventId === undefined || r.eventId === null) continue;
    const when = typeof r.occurredAt === "number" ? new Date(r.occurredAt).toISOString() : iso(String(r.occurredAt ?? ""));
    events.push({ eventId: `hubspot:${String(r.eventId)}`, provider: "hubspot", kind, occurredAt: when, campaignExternalId: r.objectId !== undefined ? String(r.objectId) : undefined, unreliable: kind === "opened" || undefined });
  }
  return events;
}

/** Forwards each deduplicated event to the analytics sink. */
export class EspSinkHandler implements WebhookHandler {
  constructor(private readonly sink: EspEventSink) {}
  async handle(event: ProviderWebhookEvent): Promise<void> { await this.sink.record(event.payload as EspEvent); }
}

export interface EspWebhookResult { processed: number; duplicate: number; ignored: number }
export class WebhookRejectedError extends Error { constructor() { super("Webhook signature/secret verification failed"); this.name = "WebhookRejectedError"; } }

/** verify → parse → idempotent ingest → sink. Duplicate event ids produce exactly one sink.record call. */
export class EspWebhookReceiver {
  private readonly ingestor: IdempotentWebhookIngestor;
  constructor(
    private readonly connector: { verifyWebhookSignature(p: string | Uint8Array, h: Record<string, string | string[] | undefined>): boolean; parseWebhook(p: string | Uint8Array): EspEvent[] },
    store: WebhookEventStore, sink: EspEventSink, now: () => number = Date.now,
  ) { this.ingestor = new IdempotentWebhookIngestor(store, new EspSinkHandler(sink), now); }

  async receive(payload: string | Uint8Array, headers: Record<string, string | string[] | undefined>): Promise<EspWebhookResult> {
    if (!this.connector.verifyWebhookSignature(payload, headers)) throw new WebhookRejectedError();
    const events = this.connector.parseWebhook(payload);
    const result: EspWebhookResult = { processed: 0, duplicate: 0, ignored: 0 };
    for (const e of events) {
      const outcome = await this.ingestor.ingest({ eventId: e.eventId, provider: e.provider, eventType: e.kind, occurredAt: e.occurredAt, payload: e });
      result[outcome]++;
    }
    return result;
  }
}

/** Process-local store for tests and single-process dev. Production needs a durable unique-key store with leases. */
export class InMemoryWebhookEventStore implements WebhookEventStore {
  private readonly rows = new Map<string, { state: "processing" | "processed"; leaseUntil: number }>();
  async claim(eventId: string, provider: string, claimedAt: number, leaseMs: number): Promise<boolean> {
    const key = `${provider}:${eventId}`; const row = this.rows.get(key);
    if (row && (row.state === "processed" || row.leaseUntil > claimedAt)) return false;
    this.rows.set(key, { state: "processing", leaseUntil: claimedAt + leaseMs }); return true;
  }
  async markProcessed(eventId: string, provider: string): Promise<void> { this.rows.set(`${provider}:${eventId}`, { state: "processed", leaseUntil: 0 }); }
  async release(eventId: string, provider: string): Promise<void> { this.rows.delete(`${provider}:${eventId}`); }
}
