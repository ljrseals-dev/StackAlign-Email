import type { Automation, AutomationNode } from "./types";

export interface AutomationIssue { code: "NO_TRIGGER" | "BAD_ENTRY" | "DUPLICATE_ID" | "DANGLING_NEXT" | "CYCLE" | "UNRELIABLE_TRIGGER" | "UNRELIABLE_CONDITION" | "BAD_WAIT" | "BAD_WEBHOOK" | "UNREACHABLE"; message: string; nodeId?: string }

const nexts = (n: AutomationNode): string[] => n.type === "condition" ? [n.onTrue, n.onFalse].filter((x): x is string => !!x) : n.next ? [n.next] : [];
export const MAX_WAIT_MS = 365 * 24 * 3600 * 1000;

/** Opens are unreliable (Apple MPP) and may never drive automation: neither as a trigger nor in a condition. */
export function validateAutomation(a: Automation): AutomationIssue[] {
  const issues: AutomationIssue[] = []; const byId = new Map<string, AutomationNode>();
  for (const n of a.nodes) { if (byId.has(n.id)) issues.push({ code: "DUPLICATE_ID", message: `Duplicate node ${n.id}`, nodeId: n.id }); byId.set(n.id, n); }
  const entry = byId.get(a.entryNodeId);
  if (!entry || entry.type !== "trigger") issues.push({ code: entry ? "NO_TRIGGER" : "BAD_ENTRY", message: "The entry node must be a trigger" });
  for (const n of a.nodes) {
    for (const t of nexts(n)) if (!byId.has(t)) issues.push({ code: "DANGLING_NEXT", message: `Node ${n.id} points to missing ${t}`, nodeId: n.id });
    if (n.type === "trigger") {
      if ((n.on as string) === "opened") issues.push({ code: "UNRELIABLE_TRIGGER", message: "Opens are unreliable (Apple MPP) and cannot trigger automations", nodeId: n.id });
      if (n.id !== a.entryNodeId) issues.push({ code: "NO_TRIGGER", message: "Only the entry node may be a trigger", nodeId: n.id });
    }
    if (n.type === "condition" && n.if.field === "event.kind" && n.if.value === "opened") issues.push({ code: "UNRELIABLE_CONDITION", message: "Conditions may not branch on opens", nodeId: n.id });
    if (n.type === "wait" && !(n.durationMs >= 0 && n.durationMs <= MAX_WAIT_MS)) issues.push({ code: "BAD_WAIT", message: "Wait must be between 0 and 365 days", nodeId: n.id });
    if (n.type === "webhook") { try { if (new URL(n.url).protocol !== "https:") throw new Error(); } catch { issues.push({ code: "BAD_WEBHOOK", message: "Webhook URL must be an absolute HTTPS URL", nodeId: n.id }); } }
  }
  const state = new Map<string, 1 | 2>();
  const dfs = (id: string): boolean => { if (state.get(id) === 1) return true; if (state.get(id) === 2) return false; state.set(id, 1); for (const t of nexts(byId.get(id)!)) if (byId.has(t) && dfs(t)) return true; state.set(id, 2); return false; };
  if (entry && dfs(a.entryNodeId)) issues.push({ code: "CYCLE", message: "Automations must be acyclic" });
  for (const n of a.nodes) if (!state.has(n.id) && entry) issues.push({ code: "UNREACHABLE", message: `Node ${n.id} is unreachable`, nodeId: n.id });
  return issues;
}

export function assertValidAutomation(a: Automation): void {
  const issues = validateAutomation(a);
  if (issues.length) throw new Error(`Invalid automation: ${issues.map((i) => `${i.code}: ${i.message}`).join("; ")}`);
}
