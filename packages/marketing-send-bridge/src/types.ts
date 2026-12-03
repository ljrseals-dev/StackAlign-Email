import type { CampaignSend } from "@stackalign/campaign-engine";

export type MarketingOutboxStatus = "pending" | "dispatching" | "submitted" | "failed";
export interface MarketingOutboxJob {
  id: string;
  idempotencyKey: string;
  campaignId: string;
  send: CampaignSend;
  status: MarketingOutboxStatus;
  createdAt: number;
  updatedAt: number;
  claimedAt?: number;
  submittedAt?: number;
  attempts: number;
  lastError?: string;
}

/** Implemented by the server-side StackAlign mail submission integration. No SMTP/JMAP client leaks here. */
export interface MailServerSubmissionPort {
  submitCampaignMessage(send: CampaignSend, idempotencyKey: string): Promise<{ accepted: boolean; submissionId?: string }>;
}
