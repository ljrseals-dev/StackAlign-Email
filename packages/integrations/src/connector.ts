import type { PageDocument } from "@stackalign/page-editor/schema";
import type { MarketingProvider } from "./types";
import type { EspEvent } from "./events";

/** The caller asserts the local ComplianceGate (AudienceManager.canSend) passed. This type forces the assertion to be explicit; it is not a verification. */
export interface ComplianceAssertion { gate: "passed"; checkedAt: string; recipientCount: number }

/** Connector-local campaign shape. Deliberately independent of campaign-engine internals. */
export interface ConnectorCampaignInput {
  name: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  /** Provider audience / list reference (Mailchimp list id). Contact data never leaves AEGIS-side consent rules. */
  audienceRef: string;
  /** Required for CAN-SPAM/CASL; providers print it in the footer. */
  postalAddress: string;
  /** Pre-rendered HTML (from renderEmail) or a PageDocument; at least one is required. */
  html?: string;
  document?: PageDocument;
  compliance: ComplianceAssertion;
}

export type CampaignSendState = "sending" | "queued" | "sent" | "unknown";
export interface SendResult { externalId: string; state: CampaignSendState; queuedReason?: string }

export interface CampaignStats {
  externalId: string;
  sent?: number;
  delivered?: number;
  clicks: number;
  uniqueClicks?: number;
  bounces: number;
  unsubscribes?: number;
  complaints?: number;
  /** Opens are inflated by Apple Mail Privacy Protection and image proxies. Display-only; never a success metric, A/B criterion or segmentation trigger. */
  opens: { count: number; reliability: "unreliable-apple-mpp" };
}

export interface WebhookSubscription { id: string; url: string }
export type HeaderBag = Record<string, string | string[] | undefined>;

export interface PreSendRequirement { id: string; met: boolean; detail: string }
export interface PreSendReport { ready: boolean; requirements: PreSendRequirement[] }

export interface Connector {
  readonly provider: MarketingProvider;
  createCampaign(campaign: ConnectorCampaignInput): Promise<string>;
  sendCampaign(externalId: string): Promise<SendResult>;
  getCampaignStats(externalId: string): Promise<CampaignStats>;
  subscribeWebhooks(url: string): Promise<WebhookSubscription>;
  verifyWebhookSignature(payload: string | Uint8Array, headers: HeaderBag): boolean;
  /** Normalizes a verified provider payload into provider-neutral events. Unknown event types are dropped. */
  parseWebhook(payload: string | Uint8Array): EspEvent[];
}

export type ConnectorErrorCode = "NOT_SUPPORTED" | "PRECONDITION_FAILED" | "INVALID_INPUT" | "UNEXPECTED_RESPONSE";
export class ConnectorError extends Error {
  constructor(readonly code: ConnectorErrorCode, message: string) { super(message); this.name = "ConnectorError"; }
}

export function assertCampaignInput(input: ConnectorCampaignInput): void {
  const need = (v: string, name: string) => { if (!v?.trim()) throw new ConnectorError("INVALID_INPUT", `${name} is required`); };
  need(input.name, "name"); need(input.subject, "subject"); need(input.fromName, "fromName");
  need(input.fromEmail, "fromEmail"); need(input.replyTo, "replyTo"); need(input.audienceRef, "audienceRef");
  need(input.postalAddress, "postalAddress");
  if (!input.html?.trim() && !input.document) throw new ConnectorError("INVALID_INPUT", "html or document is required");
  if (input.compliance?.gate !== "passed") throw new ConnectorError("PRECONDITION_FAILED", "Campaign must pass the local compliance gate before it is handed to an ESP");
  if (!(input.compliance.recipientCount > 0)) throw new ConnectorError("PRECONDITION_FAILED", "Compliance gate produced no recipients");
}

export function domainOf(email: string): string { return email.trim().toLowerCase().split("@")[1] ?? ""; }
export function toNumber(value: unknown): number { const n = Number(value); return Number.isFinite(n) ? n : 0; }
