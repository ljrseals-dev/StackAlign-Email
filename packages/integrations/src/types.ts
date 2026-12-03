import type { ContactStatus } from "@stackalign/audience-manager";

export type MarketingProvider = "mailchimp" | "hubspot" | "activecampaign";

/** Provider contact data is deliberately separate from local consent evidence. */
export interface ExternalContact {
  provider: MarketingProvider;
  providerId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  postalAddress?: string;
  status: ContactStatus;
  tags: string[];
  updatedAt?: string;
  /** Always unknown until independently established by StackAlign ConsentRecord. */
  localConsent: "unknown";
}

export interface ContactUpsert {
  email: string;
  firstName?: string;
  lastName?: string;
  postalAddress?: string;
  tags?: string[];
}

export interface ContactPage {
  contacts: ExternalContact[];
  nextCursor?: string;
}

export interface ContactProviderAdapter {
  readonly provider: MarketingProvider;
  listContacts(cursor?: string): Promise<ContactPage>;
  upsertContact(contact: ContactUpsert): Promise<ExternalContact>;
}

export interface ConnectorHttpOptions {
  /** Server-side fetch implementation. Never construct these clients in browser bundles. */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class ConnectorHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter?: string,
  ) {
    super(message);
    this.name = "ConnectorHttpError";
  }
}

export function normalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error("A valid email address is required");
  }
  return normalized;
}

export function mapProviderStatus(value: unknown): ContactStatus {
  const status = String(value ?? "").toLowerCase();
  if (["subscribed", "active", "confirmed", "opted_in"].includes(status)) return "active";
  if (["cleaned", "bounced", "hard_bounce"].includes(status)) return "bounced";
  if (["complaint", "complained", "abuse"].includes(status)) return "complained";
  return "unsubscribed";
}
