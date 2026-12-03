import { ConnectorHttp, bearer, requireHttpsBaseUrl } from "../http";
import { mapProviderStatus, normalizeEmail, type ContactPage, type ContactProviderAdapter, type ContactUpsert, type ConnectorHttpOptions, type ExternalContact } from "../types";

interface MailchimpMember {
  id: string; email_address: string; status: string;
  merge_fields?: Record<string, unknown>; tags?: Array<{ name: string }>;
  last_changed?: string;
}
interface MailchimpMembersResponse { members: MailchimpMember[]; total_items: number; }

export interface MailchimpOptions extends ConnectorHttpOptions {
  /** Data center base, e.g. https://usX.api.mailchimp.com/3.0 */
  apiBaseUrl: string;
  accessToken: string;
  audienceId: string;
  /** Server-side MD5 function for lowercase email. Do not implement this in the browser. */
  subscriberHash(email: string): Promise<string> | string;
  mergeFields?: { firstName: string; lastName: string; address?: string };
}

export class MailchimpAdapter implements ContactProviderAdapter {
  readonly provider = "mailchimp" as const;
  private readonly http: ConnectorHttp;
  private readonly base: URL;
  private readonly headers: HeadersInit;
  private readonly fields: NonNullable<MailchimpOptions["mergeFields"]>;

  constructor(private readonly options: MailchimpOptions) {
    this.base = requireHttpsBaseUrl(options.apiBaseUrl);
    if (!/\.api\.mailchimp\.com$/.test(this.base.hostname) || !["/3.0", "/3.0/"].includes(this.base.pathname)) {
      throw new Error("Mailchimp API base must be a data-center /3.0 endpoint");
    }
    if (!options.audienceId) throw new Error("Mailchimp audienceId is required");
    this.http = new ConnectorHttp(options);
    this.headers = bearer(options.accessToken);
    this.fields = options.mergeFields ?? { firstName: "FNAME", lastName: "LNAME", address: "ADDRESS" };
  }

  async listContacts(cursor?: string): Promise<ContactPage> {
    const offset = cursor ? Number(cursor) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid Mailchimp pagination cursor");
    const url = new URL(`${this.base.toString().replace(/\/$/, "")}/lists/${encodeURIComponent(this.options.audienceId)}/members`);
    url.searchParams.set("count", "100"); url.searchParams.set("offset", String(offset));
    const result = await this.http.request<MailchimpMembersResponse>(url, { method: "GET", headers: this.headers });
    return {
      contacts: result.members.map((member) => this.mapMember(member)),
      nextCursor: offset + result.members.length < result.total_items ? String(offset + result.members.length) : undefined,
    };
  }

  async upsertContact(input: ContactUpsert): Promise<ExternalContact> {
    const email = normalizeEmail(input.email);
    const hash = await this.options.subscriberHash(email);
    if (!/^[a-f0-9]{32}$/i.test(hash)) throw new Error("subscriberHash must return a 32-character MD5 digest");
    const merge_fields: Record<string, string> = {};
    if (input.firstName !== undefined) merge_fields[this.fields.firstName] = input.firstName;
    if (input.lastName !== undefined) merge_fields[this.fields.lastName] = input.lastName;
    if (input.postalAddress !== undefined && this.fields.address) merge_fields[this.fields.address] = input.postalAddress;
    const url = new URL(`${this.base.toString().replace(/\/$/, "")}/lists/${encodeURIComponent(this.options.audienceId)}/members/${hash}`);
    // status_if_new=pending prevents this contact upsert from granting marketing consent.
    const member = await this.http.request<MailchimpMember>(url, {
      method: "PUT", headers: this.headers,
      body: JSON.stringify({ email_address: email, status_if_new: "pending", merge_fields }),
    });
    if (input.tags?.length) {
      const tagsUrl = new URL(`${url.toString()}/tags`);
      await this.http.request(tagsUrl, {
        method: "POST", headers: this.headers,
        body: JSON.stringify({ tags: [...new Set(input.tags)].map((name) => ({ name, status: "active" })) }),
      });
    }
    const mapped = this.mapMember(member);
    if (input.tags?.length) mapped.tags = [...new Set([...(mapped.tags ?? []), ...input.tags])];
    return mapped;
  }

  private mapMember(member: MailchimpMember): ExternalContact {
    return {
      provider: this.provider, providerId: member.id, email: member.email_address,
      firstName: stringValue(member.merge_fields?.[this.fields.firstName]),
      lastName: stringValue(member.merge_fields?.[this.fields.lastName]),
      postalAddress: this.fields.address ? stringValue(member.merge_fields?.[this.fields.address]) : undefined,
      status: mapProviderStatus(member.status), tags: (member.tags ?? []).map((tag) => tag.name),
      updatedAt: member.last_changed, localConsent: "unknown",
    };
  }
}
function stringValue(value: unknown): string | undefined { return typeof value === "string" && value ? value : undefined; }
