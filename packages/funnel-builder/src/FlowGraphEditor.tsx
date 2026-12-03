import { useMemo, useState } from "react";
import { createBlock, createPageDocument } from "@stackalign/page-editor";
import { addStep, connect, disconnect, layoutSteps, publishFunnel, removeStep, validateFunnel } from "./graph";
import { STEP_KINDS, type EdgeCondition, type Funnel, type StepKind } from "./types";

export interface FlowGraphEditorProps { funnel: Funnel; onChange(funnel: Funnel): void; onPublish?(funnel: Funnel): void }
const CONDITIONS: EdgeCondition[] = ["default", "submitted", "accepted", "declined", "completed"];
const BOX = { w: 160, h: 56 };

/** Nodes are steps; edges are next-state transitions. Validation runs on every change and Publish is blocked while issues remain. */
export function FlowGraphEditor({ funnel, onChange, onPublish }: FlowGraphEditorProps) {
  const [kind, setKind] = useState<StepKind>("landing");
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [cond, setCond] = useState<EdgeCondition>("default");
  const [error, setError] = useState("");
  const pos = useMemo(() => layoutSteps(funnel), [funnel]);
  const issues = useMemo(() => validateFunnel(funnel), [funnel]);
  const width = Math.max(480, ...[...pos.values()].map((p) => p.x + BOX.w + 24));
  const height = Math.max(160, ...[...pos.values()].map((p) => p.y + BOX.h + 24));

  function add() {
    const n = funnel.steps.length + 1; let id = `${kind}-${n}`; while (funnel.steps.some((s) => s.id === id)) id = `${kind}-${Math.random().toString(36).slice(2, 6)}`;
    const doc = createPageDocument(id, "web"); doc.id = `${funnel.id}:${id}`; doc.blocks = [createBlock("heading", `${id}-h`)];
    const next = addStep(funnel, { id, kind, title: id, slug: id, page: doc, ...(kind === "opt-in" ? { consentText: "I agree to receive marketing email. I can unsubscribe at any time." } : {}) });
    onChange(funnel.entryStepId ? next : { ...next, entryStepId: id });
  }
  function link() {
    if (!from || !to) return;
    onChange(connect(funnel, { id: `${from}-${cond}-${to}`, from, to, condition: cond }));
  }
  function publish() {
    try { const published = publishFunnel(funnel); setError(""); onChange(published); onPublish?.(published); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to publish"); }
  }

  return (
    <section aria-label="Funnel flow editor" className="stackalign-flow-editor">
      <div role="toolbar" aria-label="Funnel tools">
        <label>Step kind <select value={kind} onChange={(e) => setKind(e.target.value as StepKind)}>{STEP_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
        <button type="button" onClick={add}>Add step</button>
        <label>From <select value={from} onChange={(e) => setFrom(e.target.value)}><option value="">—</option>{funnel.steps.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}</select></label>
        <label>To <select value={to} onChange={(e) => setTo(e.target.value)}><option value="">—</option>{funnel.steps.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}</select></label>
        <label>When <select value={cond} onChange={(e) => setCond(e.target.value as EdgeCondition)}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select></label>
        <button type="button" onClick={link}>Connect</button>
        <button type="button" onClick={publish}>Publish</button>
      </div>
      <svg role="img" aria-label={`Flow graph with ${funnel.steps.length} steps`} width={width} height={height}>
        <defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor" /></marker></defs>
        {funnel.edges.map((e) => {
          const a = pos.get(e.from), b = pos.get(e.to); if (!a || !b) return null;
          return <g key={e.id}><line x1={a.x + BOX.w} y1={a.y + BOX.h / 2} x2={b.x} y2={b.y + BOX.h / 2} stroke="currentColor" markerEnd="url(#arrow)" /><text x={(a.x + BOX.w + b.x) / 2} y={(a.y + b.y) / 2 + BOX.h / 2 - 4} fontSize="11" textAnchor="middle">{e.condition}</text></g>;
        })}
        {funnel.steps.map((s) => { const p = pos.get(s.id)!; return (
          <g key={s.id} data-step-node={s.id}><rect x={p.x} y={p.y} width={BOX.w} height={BOX.h} rx="8" fill="none" stroke="currentColor" strokeWidth={s.id === funnel.entryStepId ? 3 : 1} /><text x={p.x + 10} y={p.y + 22} fontSize="13" fontWeight="600">{s.title}</text><text x={p.x + 10} y={p.y + 42} fontSize="11">{s.kind}</text></g>); })}
      </svg>
      <ul aria-label="Steps">{funnel.steps.map((s) => <li key={s.id}>{s.id} ({s.kind}){s.id === funnel.entryStepId ? " — entry" : <button type="button" onClick={() => onChange({ ...funnel, entryStepId: s.id })}>Make entry</button>} <button type="button" onClick={() => onChange(removeStep(funnel, s.id))}>Remove</button></li>)}</ul>
      <ul aria-label="Connections">{funnel.edges.map((e) => <li key={e.id}>{e.from} → {e.to} ({e.condition}) <button type="button" onClick={() => onChange(disconnect(funnel, e.id))}>Remove</button></li>)}</ul>
      <div role="status" aria-live="polite">{error || (issues.length ? `${issues.length} issue(s): ${issues.map((i) => i.message).join("; ")}` : "Flow is valid.")}</div>
    </section>
  );
}
