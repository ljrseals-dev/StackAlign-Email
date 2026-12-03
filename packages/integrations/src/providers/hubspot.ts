import { ConnectorHttp, bearer } from "../http";
import { ConnectorHttpError } from "../types";
import { normalizeEmail, type ContactPage, type ContactProviderAdapter, type ContactUpsert, type ConnectorHttpOptions, type ExternalContact } from "../types";

interface HubSpotContact {
  id: string;
  properties?: Record<string, string | null>;
  updatedAt?: string;
}
interface HubSpotListResponse { results: HubSpotContact[]; paging?: { next?: { after: string } }; }
interface HubSpotSearchResponse { results: HubSpotContact[]; }
const PROPERTIES = "email,firstname,lastname,address,city,state,zip,country,hs_email_optout";

export interface HubSpotOptions extends ConnectorHttpOptions { accessToken: string; }

export class HubSpotAdapter implements ContactProviderAdapter {
  readonly provider = "hubspot" as const;
  private readonly http: ConnectorHttp;
  private readonly headers: HeadersInit;
  private readonly base = new URL("https://api.hubapi.com");

  constructor(options: HubSpotOptions) {
    if (!options.accessToken.trim()) throw new Error("HubSpot access token is required");
    this.http = new ConnectorHttp(options); this.headers = bearer(options.accessToken);
  }

  async listContacts(cursor?: string): Promise<ContactPage> {
    const url = new URL("/crm/objects/2026-09/contacts", this.base);
    url.searchParams.set("limit", "100"); url.searchParams.set("properties", PROPERTIES);
    if (cursor) url.searchParams.set("after", cursor);
    const result = await this.http.request<HubSpotListResponse>(url, { method: "GET", headers: this.headers });
    return { contacts: result.results.map((item) => this.mapContact(item)), nextCursor: result.paging?.next?.after };
  }

  async upsertContact(input: ContactUpsert): Promise<ExternalContact> {
    const email = normalizeEmail(input.email);
    const searchUrl = new URL("/crm/objects/2026-09/contacts/search", this.base);
    const found = await this.searchByEmail(searchUrl, email);
    const properties: Record<string, string> = { email };
    if (input.firstName !== undefined) properties.firstname = input.firstName;
    if (input.lastName !== undefined) properties.lastname = input.lastName;
    if (input.postalAddress !== undefined) properties.address = input.postalAddress;
    const existing = found.results[0];
    const url = existing
      ? new URL(`/crm/objects/2026-09/contacts/${encodeURIComponent(existing.id)}`, this.base)
      : new URL("/crm/objects/2026-09/contacts", this.base);
    let saved: HubSpotContact;
    try {
      saved = await this.http.request<HubSpotContact>(url, {
        method: existing ? "PATCH" : "POST", headers: this.headers, body: JSON.stringify({ properties }),
      });
    } catch (error) {
      // Close the search/create race without retrying arbitrary provider failures.
      if (existing || !(error instanceof ConnectorHttpError) || error.status !== 409) throw error;
      const raced = await this.searchByEmail(searchUrl, email);
      if (!raced.results[0]) throw error;
      const retryUrl = new URL(`/crm/objects/2026-09/contacts/${encodeURIComponent(raced.results[0].id)}`, this.base);
      saved = await this.http.request<HubSpotContact>(retryUrl, {
        method: "PATCH", headers: this.headers, body: JSON.stringify({ properties }),
      });
    }
    // No subscription-status endpoint is called; CRM contact existence is not marketing consent.
    return this.mapContact(saved);
  }

  private searchByEmail(url: URL, email: string): Promise<HubSpotSearchResponse> {
    return this.http.request<HubSpotSearchResponse>(url, {
      method: "POST", headers: this.headers,
      body: JSON.stringify({ filterGroups: [{ filters: [{ propertyName: "email", operator: "EQ", value: email }] }], properties: PROPERTIES.split(","), limit: 1 }),
    });
  }

  private mapContact(contact: HubSpotContact): ExternalContact {
    const p = contact.properties ?? {};
    const address = [p.address, p.city, p.state, p.zip, p.country].filter(Boolean).join(", ") || undefined;
    return {
      provider: this.provider, providerId: contact.id, email: p.email ?? "",
      firstName: p.firstname ?? undefined, lastName: p.lastname ?? undefined,
      postalAddress: address, status: p.hs_email_optout === "true" ? "unsubscribed" : "active",
      tags: [], updatedAt: contact.updatedAt, localConsent: "unknown",
    };
  }
}
