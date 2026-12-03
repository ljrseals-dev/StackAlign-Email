export interface ProviderWebhookEvent {
  eventId: string;
  provider: "mailchimp" | "hubspot" | "activecampaign";
  eventType: string;
  occurredAt?: string;
  payload: unknown;
}

export interface WebhookEventStore {
  /** Atomically claims a previously unseen event, or an expired processing lease. */
  claim(eventId: string, provider: ProviderWebhookEvent["provider"], claimedAt: number, leaseMs: number): Promise<boolean>;
  markProcessed(eventId: string, provider: ProviderWebhookEvent["provider"], processedAt: number): Promise<void>;
  release(eventId: string, provider: ProviderWebhookEvent["provider"]): Promise<void>;
}

export interface WebhookHandler { handle(event: ProviderWebhookEvent): Promise<void>; }

/** Verify provider-specific signatures before calling ingest. Handlers must remain idempotent. */
export class IdempotentWebhookIngestor {
  constructor(
    private readonly store: WebhookEventStore,
    private readonly handler: WebhookHandler,
    private readonly now = Date.now,
    private readonly leaseMs = 60_000,
  ) {}

  async ingest(event: ProviderWebhookEvent): Promise<"processed" | "duplicate"> {
    if (!event.eventId.trim()) throw new Error("Webhook eventId is required");
    const claimed = await this.store.claim(event.eventId, event.provider, this.now(), this.leaseMs);
    if (!claimed) return "duplicate";
    try {
      await this.handler.handle(event);
      await this.store.markProcessed(event.eventId, event.provider, this.now());
      return "processed";
    } catch (error) {
      await this.store.release(event.eventId, event.provider);
      throw error;
    }
  }
}
