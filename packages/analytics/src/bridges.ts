import type { EspEvent, EspEventSink } from "@stackalign/integrations";
import type { MailServerSubmissionPort } from "@stackalign/marketing-send-bridge";
import type { CampaignSend } from "@stackalign/campaign-engine/types";
import type { MarketingEvent, MarketingEventKind } from "./types";
import type { MarketingEventSink } from "./store";

const KIND_MAP: Partial<Record<EspEvent["kind"], MarketingEventKind>> = { sent: "sent", delivered: "delivered", opened: "opened", clicked: "clicked", bounced: "bounced", unsubscribed: "unsubscribed" };

/** Converts a provider event into a MarketingEvent. `subscribed`/`complained` have no MarketingEvent kind: suppression reconciliation owns them. */
export function espEventToMarketingEvent(e: EspEvent): MarketingEvent | undefined {
  const kind = KIND_MAP[e.kind];
  if (!kind) return undefined;
  const base = { id: `esp:${e.provider}:${e.eventId}`, occurredAt: e.occurredAt, campaignId: e.campaignExternalId, source: e.provider } as const;
  if (kind === "opened") return { ...base, kind, unreliable: true };
  if (kind === "clicked") return { ...base, kind, url: e.url };
  return { ...base, kind };
}

/** Implements the integrations EspEventSink; dedupe happens twice: by webhook claim and by deterministic event id. */
export class EspAnalyticsSink implements EspEventSink {
  constructor(private readonly sink: MarketingEventSink) {}
  async record(event: EspEvent): Promise<void> {
    const mapped = espEventToMarketingEvent(event);
    if (mapped) await this.sink.record(mapped);
  }
}

/**
 * Wraps the mail-server submission port so a `sent` event is emitted only after the server ACCEPTED the message
 * (not when a job is merely persisted to the marketing outbox). Delivery behavior and errors pass through unchanged.
 */
export function withSubmissionAnalytics(port: MailServerSubmissionPort, sink: MarketingEventSink, now: () => number = Date.now): MailServerSubmissionPort {
  return {
    async submitCampaignMessage(send: CampaignSend, idempotencyKey: string) {
      const receipt = await port.submitCampaignMessage(send, idempotencyKey);
      if (receipt.accepted) await sink.record({ id: `send:${send.id}`, kind: "sent", occurredAt: new Date(now()).toISOString(), contactId: send.recipientContactId, campaignId: send.campaignId, variantId: send.variantId ?? undefined, source: "stackalign" });
      return receipt;
    },
  };
}
