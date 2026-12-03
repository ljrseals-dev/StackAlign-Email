import type { CampaignComplianceRequest, Contact } from "@stackalign/audience-manager";

export type CampaignStatus = "draft" | "scheduled" | "sending" | "paused" | "sent";
export type CampaignSendStatus = "queued" | "dispatching" | "accepted" | "delivered" | "failed";

export interface CampaignVariant {
  id: string;
  name: string;
  /** Stable variant key; the engine never treats opens as a success signal. */
  contentDocumentId: string;
  weight: number;
}

export interface Campaign {
  id: string;
  name: string;
  status: CampaignStatus;
  recipientContactIds: string[];
  listUnsubscribeHeaderPresent: boolean;
  senderAuthenticated: boolean;
  /** Absolute instant in UTC, stored as epoch milliseconds. */
  sendAt: number | null;
  timezone: string;
  recipientLocalNineAm: boolean;
  rateLimitPerHour: number;
  variants: CampaignVariant[];
  abTest?: { samplePercent: number; seed: string; winnerVariantId?: string; remainderSent: boolean };
  createdAt: number;
  updatedAt: number;
  scheduledAt?: number;
  startedAt?: number;
  completedAt?: number;
  pauseReason?: string;
}

export interface CampaignSend {
  id: string;
  campaignId: string;
  recipientContactId: string;
  recipientEmail: string;
  variantId: string | null;
  idempotencyKey: string;
  status: CampaignSendStatus;
  createdAt: number;
  acceptedAt?: number;
  claimedAt?: number;
  error?: string;
}

export interface CampaignCreateInput {
  id: string;
  name: string;
  recipientContactIds: string[];
  listUnsubscribeHeaderPresent: boolean;
  senderAuthenticated: boolean;
  timezone: string;
  rateLimitPerHour: number;
  variants?: CampaignVariant[];
  abTest?: { samplePercent: number; seed: string; winnerVariantId?: string; remainderSent: boolean };
}

export type CampaignCompliance = CampaignComplianceRequest;
export type CampaignRecipient = Contact;

export interface CampaignBlockerError extends Error {
  code: "COMPLIANCE_BLOCKED";
  blockers: Array<{ code: string; message: string; contactId?: string; email?: string }>;
}

export function createComplianceBlockedError(blockers: CampaignBlockerError["blockers"]): CampaignBlockerError {
  const error = new Error(`Campaign is blocked by ${blockers.length} compliance requirement(s).`) as CampaignBlockerError;
  error.name = "CampaignBlockerError";
  error.code = "COMPLIANCE_BLOCKED";
  error.blockers = blockers;
  return error;
}
