import type { CampaignSendBackend } from "@stackalign/campaign-engine";
import { getMarketingOutboxDatabase } from "./database";
import type { MailServerSubmissionPort, MarketingOutboxJob } from "./types";

export class InternalMarketingSendBridge implements CampaignSendBackend {
  constructor(private readonly submission: MailServerSubmissionPort, private readonly now: () => number = Date.now) {}

  /** Durable, idempotent enqueue. Accepted means safely persisted to the marketing outbox. */
  async enqueue(send: MarketingOutboxJob["send"]): Promise<{ accepted: boolean; externalJobId?: string }> {
    const db = getMarketingOutboxDatabase();
    const existing = await db.marketingOutbox.where("idempotencyKey").equals(send.idempotencyKey).first();
    if (existing) return { accepted: true, externalJobId: existing.id };
    const now = this.now();
    const job: MarketingOutboxJob = {
      id: send.id,
      idempotencyKey: send.idempotencyKey,
      campaignId: send.campaignId,
      send,
      status: "pending",
      createdAt: now,
      updatedAt: now,
      attempts: 0
    };
    try {
      await db.marketingOutbox.add(job);
      return { accepted: true, externalJobId: job.id };
    } catch (error) {
      // Concurrent duplicate insert: only treat it as accepted if the stable key now exists.
      const duplicate = await db.marketingOutbox.where("idempotencyKey").equals(send.idempotencyKey).first();
      if (duplicate) return { accepted: true, externalJobId: duplicate.id };
      throw error;
    }
  }

  /** Drain durable jobs into the mail server's submission service; safe to retry after crashes. */
  async drain(limit = 100): Promise<{ submitted: number; failed: number; pending: number }> {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError("Drain limit must be a positive integer.");
    const db = getMarketingOutboxDatabase();
    const staleBefore = this.now() - 2 * 60 * 1000;
    const jobs = await db.marketingOutbox.orderBy("createdAt").filter((job) =>
      job.status === "pending" || job.status === "failed" || (job.status === "dispatching" && (job.claimedAt ?? 0) <= staleBefore)
    ).limit(limit).toArray();
    let submitted = 0;
    let failed = 0;
    for (const job of jobs) {
      const claimed = await db.transaction("rw", db.marketingOutbox, async () => {
        const current = await db.marketingOutbox.get(job.id);
        if (!current || !(current.status === "pending" || current.status === "failed" || (current.status === "dispatching" && (current.claimedAt ?? 0) <= staleBefore))) return null;
        const next = { ...current, status: "dispatching" as const, claimedAt: this.now(), attempts: current.attempts + 1, updatedAt: this.now() };
        await db.marketingOutbox.put(next);
        return next;
      });
      if (!claimed) continue;
      try {
        const result = await this.submission.submitCampaignMessage(claimed.send, claimed.idempotencyKey);
        if (result.accepted) {
          await db.marketingOutbox.update(claimed.id, { status: "submitted", submittedAt: this.now(), updatedAt: this.now(), lastError: undefined });
          submitted += 1;
        } else {
          await db.marketingOutbox.update(claimed.id, { status: "pending", updatedAt: this.now() });
        }
      } catch (error) {
        await db.marketingOutbox.update(claimed.id, { status: "failed", lastError: error instanceof Error ? error.message : "Submission failed", updatedAt: this.now() });
        failed += 1;
      }
    }
    const pending = await db.marketingOutbox.where("status").anyOf("pending", "failed", "dispatching").count();
    return { submitted, failed, pending };
  }
}
