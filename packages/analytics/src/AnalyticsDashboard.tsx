import { campaignPerformance, funnelConversion, OPENS_LABEL, topVariants } from "./metrics";
import type { MarketingEvent } from "./types";

export interface AnalyticsDashboardProps { events: MarketingEvent[]; funnels?: Array<{ funnelId: string; name: string; stepIds: string[] }> }

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** Renders from events only. Opens appear in a clearly labelled, de-emphasised column and never rank anything. */
export function AnalyticsDashboard({ events, funnels = [] }: AnalyticsDashboardProps) {
  const campaigns = campaignPerformance(events);
  const variants = topVariants(events);
  return (
    <section aria-labelledby="analytics-heading" className="stackalign-analytics">
      <h2 id="analytics-heading">Analytics</h2>
      <h3>Campaign performance</h3>
      <table>
        <thead><tr><th scope="col">Campaign</th><th scope="col">Sent</th><th scope="col">Delivered</th><th scope="col">Clicks</th><th scope="col">Conversions</th><th scope="col">Unsubscribes</th><th scope="col">{OPENS_LABEL}</th></tr></thead>
        <tbody>
          {campaigns.length === 0 ? <tr><td colSpan={7}>No events yet.</td></tr> : campaigns.map((c) => (
            <tr key={c.campaignId}><th scope="row">{c.campaignId}</th><td>{c.sent}</td><td>{c.delivered}</td><td>{c.clicks}</td><td>{c.conversions}</td><td>{c.unsubscribes}</td><td>{c.opens.count}</td></tr>
          ))}
        </tbody>
      </table>
      {funnels.map((f) => (
        <div key={f.funnelId}>
          <h3>Funnel: {f.name}</h3>
          <table><thead><tr><th scope="col">Step</th><th scope="col">Visitors</th><th scope="col">From previous</th><th scope="col">From entry</th></tr></thead>
            <tbody>{funnelConversion(events, f.funnelId, f.stepIds).map((s) => <tr key={s.stepId}><th scope="row">{s.stepId}</th><td>{s.visitors}</td><td>{pct(s.rateFromPrevious)}</td><td>{pct(s.rateFromEntry)}</td></tr>)}</tbody></table>
        </div>
      ))}
      <h3>Top-performing variants (by click rate)</h3>
      <ol>{variants.length === 0 ? <li>No variant data yet.</li> : variants.map((v) => <li key={`${v.campaignId}/${v.variantId}`}>{v.campaignId} / {v.variantId}: {pct(v.clickRate)} ({v.clicks} clicks / {v.sent} sent)</li>)}</ol>
    </section>
  );
}
