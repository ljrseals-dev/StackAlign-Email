/** Wire format between the workspace (renders content) and the submission service (speaks SMTP). */
export interface SubmitRequest {
  idempotencyKey: string;
  sendId: string;
  campaignId: string;
  to: string;
  fromName: string;
  subject: string;
  html: string;
  text?: string;
}

export interface SubmitResponse { accepted: boolean; submissionId?: string; duplicate?: boolean; error?: string }

export interface UnsubscribeRecord { email: string; campaignId: string; at: number }

/** A public opt-in captured server-side, so the ConsentRecord carries the visitor's real IP and user agent. */
export interface OptInRecord { id: string; email: string; consentText: string; source: string; ip: string; userAgent: string; at: number }

export interface SubmissionStore {
  addOptIn(record: OptInRecord): Promise<void>;
  listOptIns(since: number): Promise<OptInRecord[]>;
  getAccepted(idempotencyKey: string): Promise<{ submissionId: string } | undefined>;
  markAccepted(idempotencyKey: string, submissionId: string): Promise<void>;
  addUnsubscribe(record: UnsubscribeRecord): Promise<void>;
  listUnsubscribes(since: number): Promise<UnsubscribeRecord[]>;
}

export class MemorySubmissionStore implements SubmissionStore {
  private readonly accepted = new Map<string, string>();
  private readonly unsubs: UnsubscribeRecord[] = [];
  private readonly optins: OptInRecord[] = [];
  async addOptIn(r: OptInRecord) { this.optins.push(r); }
  async listOptIns(since: number) { return this.optins.filter((o) => o.at > since); }
  async getAccepted(key: string) { const id = this.accepted.get(key); return id ? { submissionId: id } : undefined; }
  async markAccepted(key: string, id: string) { this.accepted.set(key, id); }
  async addUnsubscribe(r: UnsubscribeRecord) { if (!this.unsubs.some((u) => u.email === r.email && u.campaignId === r.campaignId)) this.unsubs.push(r); }
  async listUnsubscribes(since: number) { return this.unsubs.filter((u) => u.at > since); }
}
