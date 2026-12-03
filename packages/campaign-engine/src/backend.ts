import type { CampaignSend } from "./types";

/**
 * Narrow transport boundary. Implementations may enqueue to the StackAlign mail-server
 * submission service or delegate to an ESP. This package contains no SMTP/JMAP code.
 */
export interface CampaignSendBackend {
  enqueue(send: CampaignSend): Promise<{ accepted: boolean; externalJobId?: string }>;
}

export interface CampaignSendReceipt {
  accepted: number;
  queued: number;
  campaignId: string;
}
