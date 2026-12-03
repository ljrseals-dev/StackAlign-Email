/** First-party marketing events. Clicks and conversions are the primary signals; opens are display-only. */
export type MarketingEventKind =
  | "sent" | "delivered" | "opened" | "clicked" | "bounced"
  | "funnel_viewed" | "form_submitted" | "checkout_started" | "checkout_completed" | "unsubscribed";

interface EventBase {
  /** Globally unique and deterministic for externally sourced events so redelivery is idempotent. */
  id: string;
  /** ISO-8601 instant. */
  occurredAt: string;
  contactId?: string;
  /** Anonymous visitor id for pre-identification funnel traffic. */
  sessionId?: string;
  campaignId?: string;
  variantId?: string;
  funnelId?: string;
  stepId?: string;
  source: "stackalign" | "mailchimp" | "hubspot" | "activecampaign";
}

export type MarketingEvent =
  | (EventBase & { kind: "sent" | "delivered" | "bounced" | "unsubscribed" | "form_submitted" | "funnel_viewed" | "checkout_started" })
  | (EventBase & { kind: "clicked"; url?: string })
  | (EventBase & { kind: "opened"; /** Always true: Apple Mail Privacy Protection and image proxies inflate opens. */ unreliable: true })
  | (EventBase & { kind: "checkout_completed"; /** Minor currency units, e.g. cents. */ valueMinor?: number; currency?: string });

export interface EventQuery { kind?: MarketingEventKind | MarketingEventKind[]; campaignId?: string; funnelId?: string; contactId?: string; from?: string; to?: string }

export interface EventStore {
  /** Idempotent by event id. Returns true when the event was newly stored. */
  append(event: MarketingEvent): Promise<boolean>;
  query(query?: EventQuery): Promise<MarketingEvent[]>;
}

export class InvalidEventError extends Error { constructor(message: string) { super(message); this.name = "InvalidEventError"; } }

const KINDS: readonly MarketingEventKind[] = ["sent", "delivered", "opened", "clicked", "bounced", "funnel_viewed", "form_submitted", "checkout_started", "checkout_completed", "unsubscribed"];

export function validateEvent(event: MarketingEvent): MarketingEvent {
  if (!event.id?.trim()) throw new InvalidEventError("Event id is required");
  if (!KINDS.includes(event.kind)) throw new InvalidEventError(`Unknown event kind: ${String(event.kind)}`);
  if (Number.isNaN(Date.parse(event.occurredAt))) throw new InvalidEventError("occurredAt must be an ISO-8601 instant");
  if (event.kind === "opened" && event.unreliable !== true) throw new InvalidEventError("opened events must be flagged unreliable");
  return event;
}

export function matches(event: MarketingEvent, q: EventQuery): boolean {
  if (q.kind && !(Array.isArray(q.kind) ? q.kind : [q.kind]).includes(event.kind)) return false;
  if (q.campaignId && event.campaignId !== q.campaignId) return false;
  if (q.funnelId && event.funnelId !== q.funnelId) return false;
  if (q.contactId && event.contactId !== q.contactId) return false;
  const t = Date.parse(event.occurredAt);
  if (q.from && t < Date.parse(q.from)) return false;
  if (q.to && t > Date.parse(q.to)) return false;
  return true;
}
