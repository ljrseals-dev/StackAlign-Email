import { assertValidAutomation } from "./validate";
import type { Automation, AutomationEvent, AutomationJob, AutomationNode, AutomationPorts, AutomationRun, AutomationStore, Condition, ContactSnapshot, RunStep } from "./types";

export interface RuntimeOptions { now?: () => number; leaseMs?: number; batch?: number; maxSteps?: number }

function evalCondition(c: Condition, contact: ContactSnapshot | undefined, event: AutomationEvent): boolean {
  let actual: string[];
  switch (c.field) {
    case "contact.tag": actual = contact?.tags ?? []; break;
    case "contact.status": actual = contact ? [contact.status] : []; break;
    case "event.kind": actual = [event.kind]; break;
    case "event.campaignId": actual = event.kind !== "community_event" && event.campaignId ? [event.campaignId] : []; break;
    case "event.funnelId": actual = event.kind !== "community_event" && event.funnelId ? [event.funnelId] : []; break;
    case "event.url": actual = event.kind === "clicked" && event.url ? [event.url] : event.kind === "community_event" ? [event.url] : []; break;
    case "community.platform": actual = event.kind === "community_event" ? [event.platform] : []; break;
    case "community.text": actual = event.kind === "community_event" ? [`${event.title ?? ""}\n${event.body ?? ""}`.toLowerCase()] : []; break;
  }
  const v = c.field === "community.text" ? c.value.toLowerCase() : c.value;
  const has = c.op === "contains" || c.op === "not-contains" ? actual.some((a) => a.includes(v)) : actual.includes(v);
  return c.op === "equals" || c.op === "contains" ? has : !has;
}

/**
 * Subscribes to events (call handleEvent), creates idempotent runs, and executes nodes as durable jobs (call tick on a timer).
 * Waits schedule a resume job at runAt, so a wait survives restarts. Consent and suppression are enforced by the sendEmail port
 * AND re-checked here: a contact who is not `active` never receives an automated email.
 */
export class AutomationRuntime {
  private readonly now: () => number; private readonly leaseMs: number; private readonly batch: number; private readonly maxSteps: number;
  constructor(private readonly store: AutomationStore, private readonly ports: AutomationPorts, options: RuntimeOptions = {}) {
    this.now = options.now ?? Date.now; this.leaseMs = options.leaseMs ?? 60_000; this.batch = options.batch ?? 50; this.maxSteps = options.maxSteps ?? 100;
  }

  async activate(automation: Automation): Promise<void> { assertValidAutomation(automation); await this.store.saveAutomation({ ...automation, status: "active" }); }
  async pauseAutomation(id: string): Promise<void> { const a = (await this.store.listAutomations()).find((x) => x.id === id); if (a) await this.store.saveAutomation({ ...a, status: "paused" }); }

  private matchTrigger(a: Automation, event: AutomationEvent, contact: ContactSnapshot | undefined): boolean {
    const t = a.nodes.find((n) => n.id === a.entryNodeId);
    if (!t || t.type !== "trigger" || t.on !== event.kind) return false;
    return (t.match ?? []).every((c) => evalCondition(c, contact, event));
  }

  /** Creates at most one run per (automation, event id). An `unsubscribed` event cancels that contact's live runs first. */
  async handleEvent(event: AutomationEvent): Promise<string[]> {
    if (event.kind === "opened") return []; // Unreliable: never an automation trigger.
    const contactId = event.contactId;
    if (event.kind === "unsubscribed" && contactId) await this.cancelContactRuns(contactId, "unsubscribed");
    const contact = contactId ? await this.ports.getContact(contactId) : undefined;
    const created: string[] = [];
    for (const a of await this.store.listAutomations()) {
      if (a.status !== "active" || !this.matchTrigger(a, event, contact)) continue;
      const trigger = a.nodes.find((n) => n.id === a.entryNodeId)!;
      const runId = `${a.id}:${event.id}`; const now = this.now();
      const run: AutomationRun = { id: runId, automationId: a.id, contactId, status: "running", trigger: event, currentNodeId: trigger.type === "trigger" ? trigger.next : undefined, history: [{ nodeId: trigger.id, at: now, outcome: "executed" }], startedAt: now, updatedAt: now };
      if (!(await this.store.createRun(run))) continue;
      created.push(runId);
      if (run.currentNodeId) await this.schedule(run, run.currentNodeId, now);
      else await this.finish(run, "completed");
    }
    return created;
  }

  private async schedule(run: AutomationRun, nodeId: string, runAt: number): Promise<void> {
    const n = run.history.length;
    await this.store.enqueueJob({ id: `${run.id}:${nodeId}:${n}`, runId: run.id, nodeId, runAt, status: "pending", attempts: 0 });
  }

  private async finish(run: AutomationRun, status: "completed" | "failed" | "cancelled", error?: string): Promise<void> {
    await this.store.updateRun({ ...run, status, currentNodeId: undefined, error, updatedAt: this.now() });
  }

  /** Executes every due job. Returns the number processed. Safe to run concurrently with other workers sharing the store. */
  async tick(): Promise<number> {
    let processed = 0;
    // Drain everything due at this instant (a chain of immediate nodes runs in one tick). A failed job stays claimed until its
    // lease expires, so it is not retried inside this loop; the loop is also hard-bounded.
    for (let round = 0; round < this.maxSteps; round++) {
      const jobs = await this.store.claimDueJobs(this.now(), this.batch, this.leaseMs);
      if (!jobs.length) break;
      for (const job of jobs) await this.execute(job);
      processed += jobs.length;
    }
    return processed;
  }

  private async execute(job: AutomationJob): Promise<void> {
    const run = await this.store.getRun(job.runId);
    if (!run || run.status === "cancelled" || run.status === "completed" || run.status === "failed") { await this.store.completeJob(job.id); return; }
    const automation = (await this.store.listAutomations()).find((a) => a.id === run.automationId);
    const node = automation?.nodes.find((n) => n.id === job.nodeId);
    if (!automation || !node) { await this.finish(run, "failed", `Missing node ${job.nodeId}`); await this.store.completeJob(job.id); return; }
    try {
      const outcome = await this.runNode(node, run, `${run.id}:${node.id}`);
      const step: RunStep = { nodeId: node.id, at: this.now(), outcome: outcome.outcome, detail: outcome.detail };
      const latest = (await this.store.getRun(run.id)) ?? run;
      if (latest.status === "cancelled") { await this.store.completeJob(job.id); return; }
      const next: AutomationRun = { ...latest, history: [...run.history, step], updatedAt: this.now(), status: "running", currentNodeId: outcome.next };
      const wasPaused = latest.status === "paused";
      if (next.history.length > this.maxSteps) { await this.finish(next, "failed", "Step limit exceeded"); }
      else if (outcome.stop) { await this.finish(next, "completed"); }
      else if (!outcome.next) { await this.finish(next, "completed"); }
      else { await this.store.updateRun({ ...next, status: wasPaused ? "paused" : outcome.delayMs ? "waiting" : "running" }); await this.schedule(next, outcome.next, this.now() + (outcome.delayMs ?? 0)); }
      await this.store.completeJob(job.id);
    } catch (error) {
      // The job stays claimed and is reclaimed after the lease; ports receive a stable idempotency key so retries cannot double-act.
      await this.store.updateRun({ ...run, updatedAt: this.now(), error: error instanceof Error ? error.message : String(error) });
    }
  }

  private async runNode(node: AutomationNode, run: AutomationRun, key: string): Promise<{ outcome: RunStep["outcome"]; next?: string; delayMs?: number; stop?: boolean; detail?: string }> {
    const contactId = run.contactId;
    switch (node.type) {
      case "trigger": return { outcome: "executed", next: node.next };
      case "wait": return { outcome: "executed", next: node.next, delayMs: node.durationMs };
      case "condition": {
        const contact = contactId ? await this.ports.getContact(contactId) : undefined;
        const yes = evalCondition(node.if, contact, run.trigger);
        return { outcome: yes ? "branch-true" : "branch-false", next: yes ? node.onTrue : node.onFalse };
      }
      case "add-tag": case "remove-tag": {
        if (!contactId) return { outcome: "skipped", next: node.next, detail: "no contact" };
        await (node.type === "add-tag" ? this.ports.addTag(contactId, node.tag) : this.ports.removeTag(contactId, node.tag));
        return { outcome: "executed", next: node.next };
      }
      case "send-email": {
        if (!contactId) return { outcome: "skipped", next: node.next, detail: "no contact" };
        const contact = await this.ports.getContact(contactId);
        if (!contact || contact.status !== "active") return { outcome: "blocked", stop: true, detail: `contact status ${contact?.status ?? "missing"}` };
        const result = await this.ports.sendEmail({ contactId, templateId: node.templateId, subject: node.subject, runId: run.id, idempotencyKey: key });
        if (result.status === "blocked") return { outcome: "blocked", stop: true, detail: result.blockers.join("; ") };
        return { outcome: "executed", next: node.next };
      }
      case "webhook": {
        await this.ports.callWebhook({ url: node.url, method: node.method ?? "POST", idempotencyKey: key, body: { runId: run.id, automationId: run.automationId, contactId, event: { id: run.trigger.id, kind: run.trigger.kind } } });
        return { outcome: "executed", next: node.next };
      }
    }
  }

  /** Pause holds the run's pending jobs (they are not claimed); resume makes overdue jobs run on the next tick. */
  async pauseRun(runId: string): Promise<void> { const r = await this.store.getRun(runId); if (r && (r.status === "running" || r.status === "waiting")) await this.store.updateRun({ ...r, status: "paused", updatedAt: this.now() }); }
  async resumeRun(runId: string): Promise<void> {
    const r = await this.store.getRun(runId);
    if (r?.status !== "paused") return;
    const jobs = await this.store.listJobs(runId);
    await this.store.updateRun({ ...r, status: jobs.some((j) => j.status !== "done" && j.runAt > this.now()) ? "waiting" : "running", updatedAt: this.now() });
  }
  async cancelContactRuns(contactId: string, reason: string): Promise<number> {
    let n = 0;
    for (const r of await this.store.listRuns({ contactId })) if (r.status === "running" || r.status === "waiting" || r.status === "paused") { await this.finish(r, "cancelled", reason); n++; }
    return n;
  }
}
