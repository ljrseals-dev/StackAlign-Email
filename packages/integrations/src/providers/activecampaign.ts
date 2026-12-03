import { ConnectorHttp, requireHttpsBaseUrl } from "../http";
import { mapProviderStatus, normalizeEmail, type ContactPage, type ContactProviderAdapter, type ContactUpsert, type ConnectorHttpOptions, type ExternalContact } from "../types";

interface ActiveCampaignContact {
  id: string; email: string; firstName?: string; lastName?: string; phone?: string; udate?: string;
  fieldValues?: Array<{ field: string; value: string }>;
  contactLists?: Array<{ status: string }>;
}
interface ActiveCampaignListResponse { contacts: ActiveCampaignContact[]; meta?: { total?: string | number }; }
interface ActiveCampaignSyncResponse { contact: ActiveCampaignContact; }

export interface ActiveCampaignOptions extends ConnectorHttpOptions {
  apiBaseUrl: string;
  apiToken: string;
}

export class ActiveCampaignAdapter implements ContactProviderAdapter {
  readonly provider = "activecampaign" as const;
  private readonly http: ConnectorHttp;
  private readonly base: URL;
  private readonly headers: HeadersInit;

  constructor(options: ActiveCampaignOptions) {
    this.base = requireHttpsBaseUrl(options.apiBaseUrl);
    if (!/\.api-[a-z0-9-]+\.com$/.test(this.base.hostname) || this.base.pathname && this.base.pathname !== "/") {
      throw new Error("ActiveCampaign API base must be an account HTTPS API hostname");
    }
    if (!options.apiToken.trim()) throw new Error("ActiveCampaign API token is required");
    this.http = new ConnectorHttp(options);
    this.headers = { "Api-Token": options.apiToken, Accept: "application/json", "Content-Type": "application/json" };
  }

  async listContacts(cursor?: string): Promise<ContactPage> {
    const offset = cursor ? Number(cursor) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid ActiveCampaign pagination cursor");
    const url = new URL("/api/3/contacts", this.base);
    url.searchParams.set("limit", "100"); url.searchParams.set("offset", String(offset));
    const result = await this.http.request<ActiveCampaignListResponse>(url, { method: "GET", headers: this.headers });
    const total = Number(result.meta?.total ?? 0);
    return {
      contacts: result.contacts.map((item) => this.mapContact(item)),
      nextCursor: offset + result.contacts.length < total ? String(offset + result.contacts.length) : undefined,
    };
  }

  async upsertContact(input: ContactUpsert): Promise<ExternalContact> {
    const email = normalizeEmail(input.email);
    const contact: Record<string, string> = { email };
    if (input.firstName !== undefined) contact.firstName = input.firstName;
    if (input.lastName !== undefined) contact.lastName = input.lastName;
    const result = await this.http.request<ActiveCampaignSyncResponse>(new URL("/api/3/contact/sync", this.base), {
      method: "POST", headers: this.headers, body: JSON.stringify({ contact }),
    });
    // Deliberately does not write list membership or subscribe status.
    return this.mapContact(result.contact);
  }

  private mapContact(contact: ActiveCampaignContact): ExternalContact {
    const status = contact.contactLists?.some((list) => list.status === "2") ? "unsubscribed" : "active";
      return {
      provider: this.provider, providerId: contact.id, email: contact.email,
      firstName: contact.firstName || undefined, lastName: contact.lastName || undefined,
      postalAddress: undefined, status: mapProviderStatus(status), tags: [],
      updatedAt: contact.udate, localConsent: "unknown",
    };
  }
}
