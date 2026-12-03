import Dexie, { type Table } from "dexie";
import type { Automation, AutomationJob, AutomationRun, AutomationStore, RunStatus } from "./types";

export class MemoryAutomationStore implements AutomationStore {
  private automations = new Map<string, Automation>(); private runs = new Map<string, AutomationRun>(); private jobs = new Map<string, AutomationJob>();
  async saveAutomation(a: Automation) { this.automations.set(a.id, structuredClone(a)); }
  async listAutomations() { return structuredClone([...this.automations.values()]); }
  async createRun(run: AutomationRun) { if (this.runs.has(run.id)) return false; this.runs.set(run.id, structuredClone(run)); return true; }
  async getRun(id: string) { const r = this.runs.get(id); return r && structuredClone(r); }
  async updateRun(run: AutomationRun) { this.runs.set(run.id, structuredClone(run)); }
  async listRuns(f: { contactId?: string; status?: RunStatus } = {}) { return structuredClone([...this.runs.values()].filter((r) => (!f.contactId || r.contactId === f.contactId) && (!f.status || r.status === f.status))); }
  async enqueueJob(job: AutomationJob) { if (this.jobs.has(job.id)) return false; this.jobs.set(job.id, structuredClone(job)); return true; }
  async claimDueJobs(now: number, limit: number, leaseMs: number) {
    const out: AutomationJob[] = [];
    for (const j of [...this.jobs.values()].sort((a, b) => a.runAt - b.runAt || a.id.localeCompare(b.id))) {
      if (out.length >= limit) break;
      const reclaimable = j.status === "claimed" && now - (j.claimedAt ?? 0) >= leaseMs;
      if ((j.status !== "pending" && !reclaimable) || j.runAt > now || this.runs.get(j.runId)?.status === "paused") continue;
      j.status = "claimed"; j.claimedAt = now; j.attempts++; out.push(structuredClone(j));
    }
    return out;
  }
  async completeJob(id: string) { const j = this.jobs.get(id); if (j) j.status = "done"; }
  async releaseJob(id: string) { const j = this.jobs.get(id); if (j && j.status === "claimed") { j.status = "pending"; delete j.claimedAt; } }
  async listJobs(runId?: string) { return structuredClone([...this.jobs.values()].filter((j) => !runId || j.runId === runId)); }
}

export class AutomationDatabase extends Dexie {
  automations!: Table<Automation, string>; runs!: Table<AutomationRun, string>; jobs!: Table<AutomationJob, string>;
  constructor(name = "stackalign-marketing-automation") {
    super(name);
    this.version(1).stores({ automations: "id", runs: "id, automationId, contactId, status", jobs: "id, runId, status, runAt" });
  }
}

/** Durable store: runs and jobs survive reloads/crashes. Claims are transactional; stale claims are reclaimed after the lease. */
export class DexieAutomationStore implements AutomationStore {
  constructor(private readonly db: AutomationDatabase = new AutomationDatabase()) {}
  async saveAutomation(a: Automation) { await this.db.automations.put(a); }
  listAutomations() { return this.db.automations.toArray(); }
  createRun(run: AutomationRun) { return this.db.transaction("rw", this.db.runs, async () => { if (await this.db.runs.get(run.id)) return false; await this.db.runs.add(run); return true; }); }
  getRun(id: string) { return this.db.runs.get(id); }
  async updateRun(run: AutomationRun) { await this.db.runs.put(run); }
  async listRuns(f: { contactId?: string; status?: RunStatus } = {}) { return (await this.db.runs.toArray()).filter((r) => (!f.contactId || r.contactId === f.contactId) && (!f.status || r.status === f.status)); }
  enqueueJob(job: AutomationJob) { return this.db.transaction("rw", this.db.jobs, async () => { if (await this.db.jobs.get(job.id)) return false; await this.db.jobs.add(job); return true; }); }
  claimDueJobs(now: number, limit: number, leaseMs: number) {
    return this.db.transaction("rw", this.db.jobs, this.db.runs, async () => {
      const all = (await this.db.jobs.toArray()).sort((a, b) => a.runAt - b.runAt || a.id.localeCompare(b.id));
      const out: AutomationJob[] = [];
      for (const j of all) {
        if (out.length >= limit) break;
        const reclaimable = j.status === "claimed" && now - (j.claimedAt ?? 0) >= leaseMs;
        if ((j.status !== "pending" && !reclaimable) || j.runAt > now) continue;
        if ((await this.db.runs.get(j.runId))?.status === "paused") continue;
        const claimed = { ...j, status: "claimed" as const, claimedAt: now, attempts: j.attempts + 1 };
        await this.db.jobs.put(claimed); out.push(claimed);
      }
      return out;
    });
  }
  async completeJob(id: string) { await this.db.jobs.update(id, { status: "done" }); }
  async releaseJob(id: string) { await this.db.jobs.where("id").equals(id).modify((j) => { if (j.status === "claimed") { j.status = "pending"; delete j.claimedAt; } }); }
  listJobs(runId?: string) { return runId ? this.db.jobs.where("runId").equals(runId).toArray() : this.db.jobs.toArray(); }
  close() { this.db.close(); }
}
