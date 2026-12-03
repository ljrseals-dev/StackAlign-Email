import type { Email } from "../../domain/src/models";
import { commitEmailPage, getEmails, getSyncState } from "../../storage/src/database";

export interface FullSyncSnapshot { emails: Email[]; state: string }
export interface MailSyncGateway {
  emailChanges(state: string): Promise<{ oldState: string; newState: string; hasMoreChanges: boolean; created: string[]; updated: string[]; destroyed: string[] }> | { oldState: string; newState: string; hasMoreChanges: boolean; created: string[]; updated: string[]; destroyed: string[] };
  emailGet(ids: string[]): Promise<Email[]> | Email[];
  fullSync(): Promise<FullSyncSnapshot> | FullSyncSnapshot;
}
export interface SyncResult { mode: "incremental" | "full"; pages: number; emails: Email[]; state: string }

export class MailSyncEngine {
  constructor(private readonly gateway: MailSyncGateway, private readonly accountId: string) {}
  async sync(): Promise<SyncResult> {
    const current = await getSyncState(this.accountId);
    if (!current) {
      const snapshot = await this.gateway.fullSync();
      await commitEmailPage(this.accountId, snapshot.emails, snapshot.state);
      return { mode: "full", pages: 1, emails: await getEmails(this.accountId), state: snapshot.state };
    }
    let cursor = current.emailState;
    let pages = 0;
    try {
      let hasMore = true;
      while (hasMore) {
        const page = await this.gateway.emailChanges(cursor);
        if (page.oldState !== cursor) throw new Error("JMAP changes page oldState does not match requested state");
        if (page.hasMoreChanges && page.newState === cursor) throw new Error("JMAP changes page did not advance its state");
        const ids = [...new Set([...page.created, ...page.updated])];
        const changed = await this.gateway.emailGet(ids);
        const existing = await getEmails(this.accountId);
        const destroyed = new Set(page.destroyed);
        const merged = [...existing.filter((email) => !destroyed.has(email.id) && !changed.some((item) => item.id === email.id)), ...changed];
        await commitEmailPage(this.accountId, merged, page.newState);
        cursor = page.newState;
        hasMore = page.hasMoreChanges;
        pages += 1;
      }
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("cannotCalculateChanges")) throw error;
      const snapshot = await this.gateway.fullSync();
      await commitEmailPage(this.accountId, snapshot.emails, snapshot.state);
      return { mode: "full", pages: 1, emails: await getEmails(this.accountId), state: snapshot.state };
    }
    return { mode: "incremental", pages, emails: await getEmails(this.accountId), state: cursor };
  }
}
