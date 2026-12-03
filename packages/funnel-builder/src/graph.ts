import type { EdgeCondition, Funnel, FunnelEdge, FunnelStep, StepKind } from "./types";
import { STEP_KINDS } from "./types";
import { parsePageDocument } from "@stackalign/page-editor/schema";

export interface GraphIssue { code: "MISSING_ENTRY" | "DUPLICATE_ID" | "DUPLICATE_SLUG" | "BAD_SLUG" | "DANGLING_EDGE" | "UNREACHABLE_STEP" | "CYCLE_WITHOUT_EXIT" | "NO_TERMINAL" | "DEAD_END" | "OPT_IN_MISSING_CONSENT_TEXT" | "BAD_EDGE_CONDITION" | "BAD_VARIANTS"; message: string; stepId?: string }

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CONDITIONS: Record<StepKind, EdgeCondition[]> = {
  landing: ["default"], "opt-in": ["submitted"], sales: ["default", "accepted", "declined"], upsell: ["accepted", "declined"],
  downsell: ["accepted", "declined"], checkout: ["completed", "default"], "thank-you": [],
};

/** Terminal steps end a funnel; `thank-you` steps must have no outgoing edges and every other step must reach one. */
export function isTerminal(step: FunnelStep): boolean { return step.kind === "thank-you"; }

function strongComponents(ids: string[], out: Map<string, string[]>): string[][] {
  let index = 0; const idx = new Map<string, number>(); const low = new Map<string, number>(); const stack: string[] = []; const on = new Set<string>(); const result: string[][] = [];
  const visit = (v: string) => {
    idx.set(v, index); low.set(v, index); index++; stack.push(v); on.add(v);
    for (const w of out.get(v) ?? []) {
      if (!idx.has(w)) { visit(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!));
    }
    if (low.get(v) === idx.get(v)) { const comp: string[] = []; let w: string; do { w = stack.pop()!; on.delete(w); comp.push(w); } while (w !== v); result.push(comp); }
  };
  for (const id of ids) if (!idx.has(id)) visit(id);
  return result;
}

export function validateFunnel(funnel: Funnel): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const byId = new Map<string, FunnelStep>();
  const slugs = new Set<string>();
  for (const s of funnel.steps) {
    if (byId.has(s.id)) issues.push({ code: "DUPLICATE_ID", message: `Duplicate step id ${s.id}`, stepId: s.id });
    byId.set(s.id, s);
    if (!SLUG.test(s.slug)) issues.push({ code: "BAD_SLUG", message: `Step ${s.id} slug must be lowercase letters, digits and hyphens`, stepId: s.id });
    if (slugs.has(s.slug)) issues.push({ code: "DUPLICATE_SLUG", message: `Duplicate slug ${s.slug}`, stepId: s.id });
    slugs.add(s.slug);
    if (!STEP_KINDS.includes(s.kind)) issues.push({ code: "BAD_EDGE_CONDITION", message: `Unknown kind ${String(s.kind)}`, stepId: s.id });
    if (s.kind === "opt-in" && !s.consentText?.trim()) issues.push({ code: "OPT_IN_MISSING_CONSENT_TEXT", message: `Opt-in step ${s.id} needs consent text`, stepId: s.id });
    if (s.variants?.length) {
      const total = s.variants.reduce((n, v) => n + v.weight, 0);
      if (s.variants.some((v) => !(v.weight > 0)) || !(total > 0)) issues.push({ code: "BAD_VARIANTS", message: `Variant weights on ${s.id} must be positive`, stepId: s.id });
      if (new Set(s.variants.map((v) => v.id)).size !== s.variants.length) issues.push({ code: "BAD_VARIANTS", message: `Duplicate variant ids on ${s.id}`, stepId: s.id });
    }
  }
  if (!byId.has(funnel.entryStepId)) issues.push({ code: "MISSING_ENTRY", message: "entryStepId does not name a step" });
  const out = new Map<string, string[]>(funnel.steps.map((s) => [s.id, []]));
  const seenCond = new Set<string>();
  for (const e of funnel.edges) {
    const from = byId.get(e.from), to = byId.get(e.to);
    if (!from || !to) { issues.push({ code: "DANGLING_EDGE", message: `Edge ${e.id} references a missing step` }); continue; }
    if (!CONDITIONS[from.kind].includes(e.condition)) issues.push({ code: "BAD_EDGE_CONDITION", message: `${from.kind} step ${from.id} cannot have a "${e.condition}" edge`, stepId: from.id });
    const key = `${e.from}:${e.condition}`;
    if (seenCond.has(key)) issues.push({ code: "BAD_EDGE_CONDITION", message: `Step ${e.from} has two "${e.condition}" edges`, stepId: e.from });
    seenCond.add(key);
    out.get(e.from)!.push(e.to);
  }
  if (!byId.has(funnel.entryStepId)) return issues;

  const reachable = new Set<string>(); const queue = [funnel.entryStepId];
  while (queue.length) { const v = queue.pop()!; if (reachable.has(v)) continue; reachable.add(v); queue.push(...(out.get(v) ?? [])); }
  for (const s of funnel.steps) if (!reachable.has(s.id)) issues.push({ code: "UNREACHABLE_STEP", message: `Step ${s.id} cannot be reached from the entry`, stepId: s.id });

  // A cycle is allowed only when something on it can leave toward a terminal; an SCC with no edge out is a trap.
  for (const comp of strongComponents(funnel.steps.map((s) => s.id), out)) {
    const members = new Set(comp);
    const cyclic = comp.length > 1 || (out.get(comp[0]!) ?? []).includes(comp[0]!);
    if (cyclic && !comp.some((id) => (out.get(id) ?? []).some((t) => !members.has(t))) && !comp.some((id) => isTerminal(byId.get(id)!))) {
      issues.push({ code: "CYCLE_WITHOUT_EXIT", message: `Steps ${comp.join(", ")} loop forever with no exit`, stepId: comp[0] });
    }
  }
  const terminals = funnel.steps.filter(isTerminal);
  if (!terminals.length) issues.push({ code: "NO_TERMINAL", message: "A funnel needs at least one thank-you step" });
  for (const t of terminals) if ((out.get(t.id) ?? []).length) issues.push({ code: "BAD_EDGE_CONDITION", message: `Thank-you step ${t.id} must not have outgoing edges`, stepId: t.id });
  // Every reachable step must be able to reach a terminal.
  const rev = new Map<string, string[]>(funnel.steps.map((s) => [s.id, []]));
  for (const [from, tos] of out) for (const to of tos) rev.get(to)!.push(from);
  const canFinish = new Set<string>(); const q = terminals.map((t) => t.id);
  while (q.length) { const v = q.pop()!; if (canFinish.has(v)) continue; canFinish.add(v); q.push(...(rev.get(v) ?? [])); }
  for (const id of reachable) if (!canFinish.has(id) && !issues.some((i) => i.stepId === id && i.code === "CYCLE_WITHOUT_EXIT")) issues.push({ code: "DEAD_END", message: `Step ${id} cannot reach a thank-you step`, stepId: id });
  return issues;
}

export function assertValidFunnel(funnel: Funnel): void {
  const issues = validateFunnel(funnel);
  if (issues.length) throw new Error(`Invalid funnel: ${issues.map((i) => `${i.code}: ${i.message}`).join("; ")}`);
}

export function parseFunnel(input: unknown): Funnel {
  if (!input || typeof input !== "object") throw new Error("Funnel must be an object");
  const f = input as Funnel;
  if (f.schemaVersion !== 1) throw new Error(`Unsupported funnel schema version: ${String((f as { schemaVersion?: unknown }).schemaVersion)}`);
  if (!Array.isArray(f.steps) || !Array.isArray(f.edges)) throw new Error("Funnel steps and edges must be arrays");
  const steps = f.steps.map((s) => ({ ...s, page: parsePageDocument(s.page), variants: s.variants?.map((v) => ({ ...v, page: parsePageDocument(v.page) })) }));
  return { ...f, steps };
}

// ---- Pure editor operations (used by the flow graph editor UI) ----
export const addStep = (f: Funnel, step: FunnelStep): Funnel => ({ ...f, steps: [...f.steps, step] });
export const removeStep = (f: Funnel, id: string): Funnel => ({ ...f, steps: f.steps.filter((s) => s.id !== id), edges: f.edges.filter((e) => e.from !== id && e.to !== id), entryStepId: f.entryStepId === id ? (f.steps.find((s) => s.id !== id)?.id ?? "") : f.entryStepId });
export const connect = (f: Funnel, edge: FunnelEdge): Funnel => ({ ...f, edges: [...f.edges.filter((e) => e.id !== edge.id), edge] });
export const disconnect = (f: Funnel, edgeId: string): Funnel => ({ ...f, edges: f.edges.filter((e) => e.id !== edgeId) });

/** Publishing is refused unless the graph is valid. */
export function publishFunnel(f: Funnel): Funnel { assertValidFunnel(f); return { ...f, status: "published" }; }

/** Layered layout by BFS depth from the entry, for the editor canvas. */
export function layoutSteps(f: Funnel): Map<string, { x: number; y: number }> {
  const depth = new Map<string, number>([[f.entryStepId, 0]]); const queue = [f.entryStepId];
  while (queue.length) { const v = queue.shift()!; for (const e of f.edges) if (e.from === v && !depth.has(e.to)) { depth.set(e.to, depth.get(v)! + 1); queue.push(e.to); } }
  let extra = Math.max(0, ...depth.values()) + 1;
  for (const s of f.steps) if (!depth.has(s.id)) depth.set(s.id, extra++);
  const perDepth = new Map<number, number>(); const pos = new Map<string, { x: number; y: number }>();
  for (const s of f.steps) { const d = depth.get(s.id)!; const row = perDepth.get(d) ?? 0; perDepth.set(d, row + 1); pos.set(s.id, { x: 24 + d * 200, y: 24 + row * 96 }); }
  return pos;
}
