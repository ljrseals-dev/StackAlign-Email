import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { OptInRecord, SubmissionStore, UnsubscribeRecord } from "./types";

interface State { accepted: Record<string, string>; unsubscribes: UnsubscribeRecord[]; optins: OptInRecord[] }

/** JSON-file store: survives restarts so idempotency, unsubscribes and un-imported sign-ups are not lost. Single-process only. */
export class FileSubmissionStore implements SubmissionStore {
  private state: State = { accepted: {}, unsubscribes: [], optins: [] };
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly path: string) {
    if (existsSync(path)) this.state = { ...this.state, ...(JSON.parse(readFileSync(path, "utf8")) as Partial<State>) };
  }
  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.state);
    this.queue = this.queue.then(() => { const tmp = `${this.path}.tmp`; writeFileSync(tmp, snapshot, { mode: 0o600 }); renameSync(tmp, this.path); });
    return this.queue;
  }
  async getAccepted(key: string) { const id = this.state.accepted[key]; return id ? { submissionId: id } : undefined; }
  async markAccepted(key: string, id: string) { this.state.accepted[key] = id; await this.persist(); }
  async addUnsubscribe(r: UnsubscribeRecord) { if (!this.state.unsubscribes.some((u) => u.email === r.email && u.campaignId === r.campaignId)) { this.state.unsubscribes.push(r); await this.persist(); } }
  async listUnsubscribes(since: number) { return this.state.unsubscribes.filter((u) => u.at > since); }
  async addOptIn(r: OptInRecord) { this.state.optins.push(r); await this.persist(); }
  async listOptIns(since: number) { return this.state.optins.filter((o) => o.at > since); }
}
