import { AudienceManager } from "@stackalign/audience-manager";
import type { CampaignSendBackend } from "./backend";
import { assignVariant, splitAbTest } from "./ab-testing";
import { getCampaignDatabase } from "./database";
import { HourlyRateLimiter } from "./rate-limiter";
import { validateSchedule } from "./scheduler";
import { createComplianceBlockedError, type Campaign, type CampaignCreateInput, type CampaignSend, type CampaignStatus } from "./types";

const allowedTransitions: Record<CampaignStatus, CampaignStatus[]> = {
  draft: ["scheduled"], scheduled: ["sending"], sending: ["paused", "sent"], paused: ["sending"], sent: []
};

export interface CampaignEngineOptions {
  audience?: AudienceManager;
  rateLimiter?: HourlyRateLimiter;
  now?: () => number;
}

export class CampaignEngine {
  private readonly audience: AudienceManager;
  private readonly limiter: HourlyRateLimiter;
  private readonly now: () => number;

  constructor(private readonly backend: CampaignSendBackend, options: CampaignEngineOptions = {}) {
    this.audience = options.audience ?? new AudienceManager();
    this.limiter = options.rateLimiter ?? new HourlyRateLimiter();
    this.now = options.now ?? Date.now;
  }

  async create(input: CampaignCreateInput): Promise<Campaign> {
    if (!input.id.trim() || !input.name.trim()) throw new Error("Campaign id and name are required.");
    if (!Number.isInteger(input.rateLimitPerHour) || input.rateLimitPerHour < 1) throw new RangeError("rateLimitPerHour must be a positive integer.");
    new Intl.DateTimeFormat("en-US", { timeZone: input.timezone });
    if (input.abTest && (!Number.isFinite(input.abTest.samplePercent) || input.abTest.samplePercent <= 0 || input.abTest.samplePercent >= 100)) {
      throw new RangeError("A/B samplePercent must be greater than 0 and less than 100.");
    }
    const now = this.now();
    const campaign: Campaign = {
      ...input,
      status: "draft",
      sendAt: null,
      recipientLocalNineAm: false,
      variants: input.variants?.length ? input.variants : [{ id: "default", name: "Default", contentDocumentId: "default", weight: 1 }],
      createdAt: now,
      updatedAt: now
    };
    await getCampaignDatabase().campaigns.add(campaign);
    return campaign;
  }

  async get(id: string): Promise<Campaign | undefined> { return getCampaignDatabase().campaigns.get(id); }

  async schedule(id: string, sendAt: number): Promise<Campaign> {
    validateSchedule(sendAt, this.now());
    const db = getCampaignDatabase();
    return db.transaction("rw", db.campaigns, async () => {
      const campaign = await db.campaigns.get(id);
      if (!campaign) throw new Error(`Campaign ${id} does not exist.`);
      this.assertTransition(campaign.status, "scheduled");
      const next = { ...campaign, status: "scheduled" as const, sendAt, scheduledAt: this.now(), updatedAt: this.now() };
      await db.campaigns.put(next);
      return next;
    });
  }

  async scheduleForRecipientLocalNineAm(id: string, timeZone: string): Promise<Campaign> {
    const { nextRecipientLocalNineAm } = await import("./scheduler");
    const sendAt = nextRecipientLocalNineAm(this.now(), timeZone);
    return this.schedule(id, sendAt);
  }

  /** Scheduler worker entrypoint: dispatch all due campaigns in stable send-time order. */
  async dispatchScheduledDue(limit = 50): Promise<Array<{ campaign: Campaign; accepted: number; queued: number }>> {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError("Scheduler limit must be a positive integer.");
    const due = await getCampaignDatabase().campaigns.where("status").equals("scheduled")
      .filter((campaign) => campaign.sendAt !== null && campaign.sendAt <= this.now())
      .sortBy("sendAt");
    const results: Array<{ campaign: Campaign; accepted: number; queued: number }> = [];
    // A blocked campaign must not starve the others that are due: process every one, then surface the first failure.
    let firstError: unknown;
    for (const campaign of due.slice(0, limit)) {
      try { results.push(await this.dispatchDue(campaign.id)); }
      catch (error) { firstError ??= error; }
    }
    if (firstError !== undefined) throw firstError;
    return results;
  }

  async dispatchDue(id: string): Promise<{ campaign: Campaign; accepted: number; queued: number }> {
    const db = getCampaignDatabase();
    const campaign = await db.campaigns.get(id);
    if (!campaign) throw new Error(`Campaign ${id} does not exist.`);
    if (campaign.status !== "scheduled") throw new Error(`Only scheduled campaigns can dispatch; current state is ${campaign.status}.`);
    if (campaign.sendAt === null || campaign.sendAt > this.now()) throw new Error("Campaign is not due yet.");

    // Mandatory compliance re-check immediately before scheduled -> sending.
    const compliance = await this.audience.canSend({
      id: campaign.id,
      recipientContactIds: campaign.recipientContactIds,
      listUnsubscribeHeaderPresent: campaign.listUnsubscribeHeaderPresent,
      senderAuthenticated: campaign.senderAuthenticated,
      sender: campaign.sender
    });
    if (!compliance.ok) throw createComplianceBlockedError(compliance.blockers);

    const started = await db.transaction("rw", db.campaigns, async () => {
      const current = await db.campaigns.get(id);
      if (!current || current.status !== "scheduled") return false;
      if (current.sendAt === null || current.sendAt > this.now()) return false;
      await db.campaigns.put({ ...current, status: "sending", startedAt: this.now(), updatedAt: this.now() });
      return true;
    });
    if (!started) throw new Error("Campaign was concurrently changed; dispatch aborted.");

    const dispatchRecipients = campaign.abTest
      ? splitAbTest(compliance.recipients, campaign.abTest.samplePercent, campaign.abTest.seed, (contact) => contact.id).sample
      : compliance.recipients;
    for (const recipient of dispatchRecipients) {
      const variant = assignVariant(recipient.id, campaign.variants, campaign.abTest?.seed ?? campaign.id);
      const send: CampaignSend = {
        id: `${campaign.id}:${recipient.id}`,
        campaignId: campaign.id,
        recipientContactId: recipient.id,
        recipientEmail: recipient.email,
        variantId: variant.id,
        idempotencyKey: `stackalign-campaign:${campaign.id}:${recipient.id}`,
        status: "queued",
        createdAt: this.now()
      };
      if (!(await db.sends.get(send.id))) await db.sends.add(send);
    }
    const dispatched = await this.drainPending(id);
    const accepted = dispatched.accepted;
    const queued = dispatched.queued;
    const remaining = await db.sends.where("campaignId").equals(campaign.id).filter((send) => send.status === "queued" || send.status === "failed" || send.status === "dispatching").count();
    const latest = (await db.campaigns.get(id))!;
    if (remaining === 0 && (!latest.abTest || latest.abTest.remainderSent)) {
      await db.campaigns.put({ ...latest, status: "sent", completedAt: this.now(), updatedAt: this.now() });
    }
    return { campaign: (await db.campaigns.get(id))!, accepted, queued };
  }

  /** Retry queued/failed jobs through the configured backend using stable idempotency keys. */
  async drainPending(id: string): Promise<{ accepted: number; queued: number }> {
    const db = getCampaignDatabase();
    const campaign = await db.campaigns.get(id);
    if (!campaign) throw new Error(`Campaign ${id} does not exist.`);
    if (campaign.status !== "sending") throw new Error("Pending sends can only drain while a campaign is sending.");
    let accepted = 0;
    let queued = 0;
    const staleDispatchBefore = this.now() - 2 * 60 * 1000;
    const pending = await db.sends.where("campaignId").equals(id).filter((send) => send.status === "queued" || send.status === "failed" || (send.status === "dispatching" && (send.claimedAt ?? 0) <= staleDispatchBefore)).toArray();
    for (const prior of pending) {
      const reservation = this.limiter.reserve(campaign.id, campaign.rateLimitPerHour, this.now());
      if (!reservation.allowed) { queued += 1; continue; }
      const claimed = await db.transaction("rw", db.sends, async () => {
        const current = await db.sends.get(prior.id);
        if (!current || (current.status !== "queued" && current.status !== "failed" && !(current.status === "dispatching" && (current.claimedAt ?? 0) <= staleDispatchBefore))) return null;
        const dispatching = { ...current, status: "dispatching" as const, claimedAt: this.now(), error: undefined };
        await db.sends.put(dispatching);
        return dispatching;
      });
      if (!claimed) continue;
      const send: CampaignSend = claimed;
      try {
        const result = await this.backend.enqueue(send);
        if (result.accepted) {
          await db.sends.update(send.id, { status: "accepted", acceptedAt: this.now(), error: undefined });
          accepted += 1;
        } else {
          await db.sends.update(send.id, { status: "queued", claimedAt: undefined });
          queued += 1;
        }
      } catch (error) {
        await db.sends.update(send.id, { status: "failed", error: error instanceof Error ? error.message : "Backend enqueue failed" });
        queued += 1;
      }
    }
    const stillPending = await db.sends.where("campaignId").equals(id).filter((send) => send.status === "queued" || send.status === "failed" || send.status === "dispatching").count();
    if (stillPending === 0 && campaign.status === "sending" && (!campaign.abTest || campaign.abTest.remainderSent)) {
      const latest = await db.campaigns.get(id);
      if (latest?.status === "sending") await db.campaigns.put({ ...latest, status: "sent", completedAt: this.now(), updatedAt: this.now() });
    }
    return { accepted, queued };
  }

  /** Send the non-sample remainder using the click-winning variant, at most once. */
  async sendAbTestRemainder(id: string): Promise<{ accepted: number; queued: number }> {
    const db = getCampaignDatabase();
    const campaign = await db.campaigns.get(id);
    if (!campaign?.abTest?.winnerVariantId) throw new Error("Select an A/B winner before sending the remainder.");
    if (campaign.abTest.remainderSent) throw new Error("A/B remainder has already been dispatched.");
    if (campaign.status !== "sending") throw new Error("Campaign must be sending to dispatch the A/B remainder.");
    const compliance = await this.audience.canSend({ id, recipientContactIds: campaign.recipientContactIds, listUnsubscribeHeaderPresent: campaign.listUnsubscribeHeaderPresent, senderAuthenticated: campaign.senderAuthenticated, sender: campaign.sender });
    if (!compliance.ok) throw createComplianceBlockedError(compliance.blockers);
    const existing = new Set((await db.sends.where("campaignId").equals(id).toArray()).map((send) => send.recipientContactId));
    const remainder = compliance.recipients.filter((contact) => !existing.has(contact.id));
    let accepted = 0;
    let queued = 0;
    for (const recipient of remainder) {
      const send: CampaignSend = {
        id: `${campaign.id}:${recipient.id}`, campaignId: campaign.id, recipientContactId: recipient.id,
        recipientEmail: recipient.email, variantId: campaign.abTest.winnerVariantId,
        idempotencyKey: `stackalign-campaign:${campaign.id}:${recipient.id}`, status: "queued", createdAt: this.now()
      };
      await db.sends.add(send);
    }
    await db.campaigns.update(id, { abTest: { ...campaign.abTest, remainderSent: true }, updatedAt: this.now() });
    const drained = await this.drainPending(id);
    accepted += drained.accepted;
    queued += drained.queued;
    return { accepted, queued };
  }

  /** Winner selection is click-based; opens are deliberately not accepted as input. */
  async selectAbTestWinner(id: string, clicksByVariant: Record<string, number>): Promise<Campaign> {
    const db = getCampaignDatabase();
    return db.transaction("rw", db.campaigns, async () => {
      const campaign = await db.campaigns.get(id);
      if (!campaign?.abTest) throw new Error("Campaign has no configured A/B test.");
      const ranked = campaign.variants.map((variant) => ({ id: variant.id, clicks: clicksByVariant[variant.id] ?? 0 }));
      if (ranked.some((item) => !Number.isFinite(item.clicks) || item.clicks < 0)) throw new RangeError("Click counts must be non-negative finite numbers.");
      ranked.sort((a, b) => b.clicks - a.clicks || a.id.localeCompare(b.id));
      const winnerVariantId = ranked[0]?.id;
      if (!winnerVariantId) throw new Error("No variants are available for winner selection.");
      const next = { ...campaign, abTest: { ...campaign.abTest, winnerVariantId, remainderSent: false }, updatedAt: this.now() };
      await db.campaigns.put(next);
      return next;
    });
  }

  async pause(id: string, reason = "Paused by operator"): Promise<Campaign> {
    return this.transition(id, "paused", { pauseReason: reason });
  }

  async resume(id: string): Promise<Campaign> {
    const campaign = await this.get(id);
    if (!campaign) throw new Error(`Campaign ${id} does not exist.`);
    // Re-check compliance before a paused campaign re-enters sending.
    const compliance = await this.audience.canSend({ id, recipientContactIds: campaign.recipientContactIds, listUnsubscribeHeaderPresent: campaign.listUnsubscribeHeaderPresent, senderAuthenticated: campaign.senderAuthenticated, sender: campaign.sender });
    if (!compliance.ok) throw createComplianceBlockedError(compliance.blockers);
    const resumed = await this.transition(id, "sending", { pauseReason: undefined });
    await this.drainPending(id);
    return (await this.get(id)) ?? resumed;
  }

  async markSent(id: string): Promise<Campaign> {
    const db = getCampaignDatabase();
    const campaign = await db.campaigns.get(id);
    if (!campaign) throw new Error(`Campaign ${id} does not exist.`);
    if (campaign.abTest && !campaign.abTest.remainderSent) throw new Error("The A/B remainder must be resolved before marking the campaign sent.");
    const pending = await db.sends.where("campaignId").equals(id).filter((send) => send.status === "queued" || send.status === "dispatching" || send.status === "failed").count();
    if (pending > 0) throw new Error("Campaign still has queued, dispatching, or failed send jobs.");
    return this.transition(id, "sent", { completedAt: this.now() });
  }

  private async transition(id: string, status: CampaignStatus, patch: Partial<Campaign> = {}): Promise<Campaign> {
    const db = getCampaignDatabase();
    return db.transaction("rw", db.campaigns, async () => {
      const campaign = await db.campaigns.get(id);
      if (!campaign) throw new Error(`Campaign ${id} does not exist.`);
      this.assertTransition(campaign.status, status);
      const next = { ...campaign, ...patch, status, updatedAt: this.now() };
      await db.campaigns.put(next);
      return next;
    });
  }

  private assertTransition(from: CampaignStatus, to: CampaignStatus): void {
    if (!allowedTransitions[from].includes(to)) throw new Error(`Invalid campaign transition: ${from} -> ${to}.`);
  }
}
