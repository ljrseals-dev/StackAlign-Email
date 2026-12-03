import type { Email } from "../../../packages/domain/src/models";
import { IncrementalEmailLog } from "./incremental";

export class MockJmapServer {
  readonly changes: IncrementalEmailLog;
  readonly emails = new Map<string, Email>();
  emailChangesCalls = 0;
  emailGetCalls = 0;
  fullSyncCalls = 0;
  constructor(maxChangesPerPage = 0) { this.changes = new IncrementalEmailLog(maxChangesPerPage); }
  create(email: Email): void { this.emails.set(email.id, email); this.changes.append({ type: "created", id: email.id, email }); }
  update(email: Email): void { this.emails.set(email.id, email); this.changes.append({ type: "updated", id: email.id, email }); }
  destroy(id: string): void { this.emails.delete(id); this.changes.append({ type: "destroyed", id }); }
  emailChanges(state: string) { this.emailChangesCalls += 1; return this.changes.since(state); }
  emailGet(ids: string[]): Email[] { this.emailGetCalls += 1; return ids.flatMap((id) => { const email = this.emails.get(id); return email ? [email] : []; }); }
  fullSync(): { emails: Email[]; state: string } {
    this.fullSyncCalls += 1;
    return { emails: [...this.emails.values()], state: this.changes.currentState };
  }
  resetChangeLog(): string { return this.changes.reset(); }
}
