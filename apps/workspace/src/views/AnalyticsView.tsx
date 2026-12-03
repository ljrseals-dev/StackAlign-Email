import { useEffect, useState } from "react";
import { AnalyticsDashboard, type MarketingEvent } from "@stackalign/analytics";
import { STARTER_FUNNELS } from "@stackalign/funnel-builder";
import { events } from "../services";

export default function AnalyticsView() {
  const [list, setList] = useState<MarketingEvent[] | null>(null);
  useEffect(() => { void events.query().then(setList); }, []);
  return (
    <section className="studio" aria-labelledby="analytics-h">
      <div className="eyebrow">MARKETING STUDIO</div>
      <h1 id="analytics-h">Analytics</h1>
      <p className="lede">Computed from first-party events only. Clicks and conversions are the success metrics; opens are shown for reference and labelled unreliable.</p>
      {list === null ? <div role="status">Loading…</div> : <AnalyticsDashboard events={list} funnels={STARTER_FUNNELS.map((f) => ({ funnelId: f.id, name: f.name, stepIds: f.steps.map((s) => s.id) }))} />}
    </section>
  );
}
