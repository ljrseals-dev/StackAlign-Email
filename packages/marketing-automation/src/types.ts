import type { MarketingEvent, MarketingEventKind } from "@stackalign/analytics";

/** An event from a community platform (forum post, reply, mention). Authors are NOT contacts until an identity resolver says so. */
export interface CommunityEvent {
  id: string;
  kind: "community_event";
  platform: "discourse" | "reddit";
  action: "post" | "reply" | "mention";
  occurredAt: string;
  url: string;
  author: string;
  title?: string;
  body?: string;
  /** Resolved via the integrator's IdentityResolver; absent when the author is not a known contact. */
  contactId?: string;
}
export type AutomationEvent = MarketingEvent | CommunityEvent;

export type ConditionField = "contact.tag" | "contact.status" | "event.kind" | "event.campaignId" | "event.funnelId" | "event.url" | "community.platform" | "community.text";
export interface Condition { field: ConditionField; op: "equals" | "not-equals" | "contains" | "not-contains"; value: string }

interface NodeBase { id: string; next?: string }
export type AutomationNode =
  | (NodeBase & { type: "trigger"; on: MarketingEventKind | "community_event"; match?: Condition[] })
  | (NodeBase & { type: "wait"; durationMs: number })
  | (NodeBase & { type: "send-email"; templateId: string; subject?: string })
  | (NodeBase & { type: "add-tag"; tag: string })
  | (NodeBase & { type: "remove-tag"; tag: string })
  | { id: string; type: "condition"; if: Condition; onTrue?: string; onFalse?: string }
  | (NodeBase & { type: "webhook"; url: string; method?: "POST" | "PUT" });

export interface Automation {
  id: string;
  name: string;
  status: "draft" | "active" | "paused";
  entryNodeId: string;
  nodes: AutomationNode[];
}

export type RunStatus = "running" | "waiting" | "paused" | "completed" | "failed" | "cancelled";
export interface RunStep { nodeId: string; at: number; outcome: "executed" | "skipped" | "blocked" | "failed" | "branch-true" | "branch-false"; detail?: string }
export interface AutomationRun {
  id: string; automationId: string; contactId?: string; status: RunStatus;
  trigger: AutomationEvent; currentNodeId?: string; history: RunStep[]; startedAt: number; updatedAt: number; error?: string;
}
export interface AutomationJob {
  /** `${runId}:${nodeId}:${n}` — deterministic, so re-enqueue after a crash cannot duplicate. */
  id: string; runId: string; nodeId: string; runAt: number; status: "pending" | "claimed" | "done"; attempts: number; claimedAt?: number;
}

export interface AutomationStore {
  saveAutomation(a: Automation): Promise<void>;
  listAutomations(): Promise<Automation[]>;
  /** Creates the run only if its id is new. Returns false for duplicates. */
  createRun(run: AutomationRun): Promise<boolean>;
  getRun(id: string): Promise<AutomationRun | undefined>;
  updateRun(run: AutomationRun): Promise<void>;
  listRuns(filter?: { contactId?: string; status?: RunStatus }): Promise<AutomationRun[]>;
  enqueueJob(job: AutomationJob): Promise<boolean>;
  /** Atomically claims due, pending jobs whose runs are not paused. Claims older than leaseMs are reclaimable (crash recovery). */
  claimDueJobs(now: number, limit: number, leaseMs: number): Promise<AutomationJob[]>;
  completeJob(id: string): Promise<void>;
  releaseJob(id: string): Promise<void>;
  listJobs(runId?: string): Promise<AutomationJob[]>;
}

export interface ContactSnapshot { id: string; status: "active" | "unsubscribed" | "bounced" | "complained"; tags: string[] }
export interface AutomationPorts {
  getContact(contactId: string): Promise<ContactSnapshot | undefined>;
  addTag(contactId: string, tag: string): Promise<void>;
  removeTag(contactId: string, tag: string): Promise<void>;
  /** Must enforce AudienceManager.canSend() (consent, suppression, address, unsubscribe header, authentication). */
  sendEmail(args: { contactId: string; templateId: string; subject?: string; runId: string; idempotencyKey: string }): Promise<{ status: "sent" } | { status: "blocked"; blockers: string[] }>;
  callWebhook(args: { url: string; method: "POST" | "PUT"; body: unknown; idempotencyKey: string }): Promise<void>;
}
