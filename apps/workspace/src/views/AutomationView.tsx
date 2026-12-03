import { useCallback, useEffect, useState } from "react";
import { validateAutomation, type Automation, type AutomationRun } from "@stackalign/marketing-automation";
import { automationRuntime, automationStore, eventSink } from "../services";
import { AttestationPanel } from "./AttestationPanel";

const WELCOME: Automation = {
  id: "welcome-series", name: "Welcome series", status: "draft", entryNodeId: "t",
  nodes: [
    { id: "t", type: "trigger", on: "form_submitted", next: "tag" },
    { id: "tag", type: "add-tag", tag: "subscriber", next: "wait" },
    { id: "wait", type: "wait", durationMs: 24 * 3600 * 1000, next: "mail" },
    { id: "mail", type: "send-email", templateId: "welcome" },
  ],
};

export default function AutomationView() {
  const [automations, setAutomations] = useState<Automation[]>([]); const [runs, setRuns] = useState<AutomationRun[]>([]); const [message, setMessage] = useState(""); const [error, setError] = useState("");
  const refresh = useCallback(async () => { setAutomations(await automationStore.listAutomations()); setRuns(await automationStore.listRuns()); }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  async function act(fn: () => Promise<unknown>, ok: string) { setError(""); try { await fn(); setMessage(ok); } catch (e) { setError(e instanceof Error ? e.message : "Failed"); } await refresh(); }

  return (
    <section className="studio" aria-labelledby="automation-h">
      <div className="eyebrow">MARKETING STUDIO</div>
      <h1 id="automation-h">Automation</h1>
      <p className="lede">Trigger → action workflows. Runs are stored durably, waits survive reloads, and every automated email passes the same compliance gate as a campaign. Opens can never trigger a workflow.</p>
      <div className="studio-banner" role="note">Workflows advance while this workspace is open. A deployment should run the runtime on a server so waits resume without a browser.</div>
      <AttestationPanel />
      <div className="row">
        <button type="button" className="primary" disabled={automations.some((a) => a.id === WELCOME.id)} onClick={() => void act(() => automationRuntime.activate(WELCOME), "Welcome series activated.")}>Activate welcome series template</button>
        <button type="button" onClick={() => void act(async () => { const n = await automationRuntime.tick(); setMessage(`Processed ${n} due step(s).`); }, "")}>Run due steps</button>
        <button type="button" onClick={() => void act(() => eventSink.record({ id: `manual:${Date.now()}`, kind: "form_submitted", occurredAt: new Date().toISOString(), source: "stackalign" }), "Recorded a test event without a contact.")}>Record test event</button>
      </div>
      <div role="status" aria-live="polite">{message}</div>{error && <div className="error" role="alert">{error}</div>}
      <h2>Workflows</h2>
      <table><thead><tr><th scope="col">Name</th><th scope="col">Status</th><th scope="col">Steps</th><th scope="col">Actions</th></tr></thead><tbody>
        {automations.length === 0 ? <tr><td colSpan={4}>No workflows yet.</td></tr> : automations.map((a) => (
          <tr key={a.id}><th scope="row">{a.name}</th><td><span className="pill">{a.status}</span></td><td>{a.nodes.length}{validateAutomation(a).length ? " (invalid)" : ""}</td>
            <td>{a.status === "active" ? <button type="button" onClick={() => void act(() => automationRuntime.pauseAutomation(a.id), "Paused.")}>Pause</button> : <button type="button" onClick={() => void act(() => automationRuntime.activate(a), "Activated.")}>Activate</button>}</td></tr>
        ))}
      </tbody></table>
      <h2>Runs</h2>
      <table><thead><tr><th scope="col">Run</th><th scope="col">Status</th><th scope="col">Position</th><th scope="col">Actions</th></tr></thead><tbody>
        {runs.length === 0 ? <tr><td colSpan={4}>No runs yet.</td></tr> : runs.map((r) => (
          <tr key={r.id}><th scope="row">{r.id}</th><td><span className="pill">{r.status}</span>{r.error ? ` — ${r.error}` : ""}</td><td>{r.currentNodeId ?? "—"}</td>
            <td>{(r.status === "running" || r.status === "waiting") && <button type="button" onClick={() => void act(() => automationRuntime.pauseRun(r.id), "Run paused.")}>Pause</button>}{r.status === "paused" && <button type="button" onClick={() => void act(() => automationRuntime.resumeRun(r.id), "Run resumed.")}>Resume</button>}</td></tr>
        ))}
      </tbody></table>
    </section>
  );
}
