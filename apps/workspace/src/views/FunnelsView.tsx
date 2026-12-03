import { useMemo, useState } from "react";
import type { EdgeCondition } from "@stackalign/funnel-builder";
import { FlowGraphEditor, FunnelRuntime, FunnelStepView, STARTER_FUNNELS, getStarterFunnel, type Funnel, type OptInForm, type ResolvedStep } from "@stackalign/funnel-builder";
import { eventSink } from "../services";

export default function FunnelsView() {
  const [funnel, setFunnel] = useState<Funnel>(() => getStarterFunnel("lead-magnet"));
  const [resolved, setResolved] = useState<ResolvedStep | null>(null);
  const [error, setError] = useState("");
  const session = useMemo(() => `ws-${crypto.randomUUID()}`, []);
  const runtime = useMemo(() => new FunnelRuntime({ events: eventSink }), []);

  async function preview(f: Funnel) { setError(""); try { runtime.publish(f); setResolved(await runtime.resolve(f.slug, undefined, { sessionId: session })); } catch (e) { setError(e instanceof Error ? e.message : "Unable to preview"); } }
  async function optIn(form: OptInForm): Promise<string | void> {
    if (!resolved) return;
    const result = await runtime.submitOptIn(funnel.slug, resolved.step.slug, form, { ip: "127.0.0.1", userAgent: navigator.userAgent, jurisdiction: "CAN_SPAM" }, { sessionId: session });
    if (result.status === "rejected") return result.reason === "consent-not-given" ? "Please tick the box to agree before continuing." : "Please enter a valid email address.";
    if (result.next) setResolved(result.next);
  }

  async function advance(condition: EdgeCondition) {
    if (!resolved) return;
    const next = runtime.nextStep(funnel, resolved.step.id, condition);
    if (next) setResolved(await runtime.resolve(funnel.slug, next.slug, { sessionId: session }));
  }

  return (
    <section className="studio" aria-labelledby="funnels-h">
      <div className="eyebrow">MARKETING STUDIO</div>
      <h1 id="funnels-h">Funnels</h1>
      <p className="lede">Design a multi-step flow, publish it, and test it end to end. Opt-in steps store the contact and an auditable consent record using the exact consent text defined on the step.</p>
      <div className="row">
        <label>Start from a template<select value={funnel.slug} onChange={(e) => { setFunnel(getStarterFunnel(e.target.value)); setResolved(null); }}>{STARTER_FUNNELS.map((f) => <option key={f.slug} value={f.slug}>{f.name}</option>)}</select></label>
      </div>
      <FlowGraphEditor funnel={funnel} onChange={(f) => { setFunnel(f); setResolved(null); }} onPublish={(f) => void preview(f)} />
      {error && <div className="error" role="alert">{error}</div>}
      {resolved && (
        <>
          <h2>Published preview — step “{resolved.step.title}”</h2>
          <div className="studio-banner ok" role="note">Entry URL: <code>{runtime.entryUrl(funnel.slug)}</code>. Submissions here create real contacts and consent records in this browser's audience database, recorded as a local test (IP 127.0.0.1); public funnels must capture consent on a server that supplies the visitor's real IP and user agent.</div>
          <FunnelStepView resolved={resolved} onSubmitOptIn={optIn} onAdvance={(c) => void advance(c)} />
        </>
      )}
    </section>
  );
}
