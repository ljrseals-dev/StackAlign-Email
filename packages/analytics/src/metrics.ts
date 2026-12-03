import { attributeAll, type AttributionOptions } from "./attribution";
import type { MarketingEvent } from "./types";

export const OPENS_LABEL = "Opens (unreliable — Apple MPP)";

export interface CampaignPerformance {
  campaignId: string; sent: number; delivered: number; clicks: number; uniqueClickers: number;
  conversions: number; revenueMinor: number; unsubscribes: number; bounces: number;
  /** Display-only. Never feeds ranking, segmentation, or A/B winner selection. */
  opens: { count: number; label: typeof OPENS_LABEL };
}

export function campaignPerformance(events: MarketingEvent[], options: AttributionOptions = {}): CampaignPerformance[] {
  const rows = new Map<string, CampaignPerformance>();
  const clickers = new Map<string, Set<string>>();
  const row = (id: string) => { let r = rows.get(id); if (!r) { r = { campaignId: id, sent: 0, delivered: 0, clicks: 0, uniqueClickers: 0, conversions: 0, revenueMinor: 0, unsubscribes: 0, bounces: 0, opens: { count: 0, label: OPENS_LABEL } }; rows.set(id, r); } return r; };
  for (const e of events) {
    if (!e.campaignId) continue;
    const r = row(e.campaignId);
    if (e.kind === "sent") r.sent++;
    else if (e.kind === "delivered") r.delivered++;
    else if (e.kind === "bounced") r.bounces++;
    else if (e.kind === "unsubscribed") r.unsubscribes++;
    else if (e.kind === "opened") r.opens.count++;
    else if (e.kind === "clicked") { r.clicks++; if (e.contactId) { const s = clickers.get(e.campaignId) ?? new Set(); s.add(e.contactId); clickers.set(e.campaignId, s); } }
  }
  const conversions = new Map(events.filter((e) => e.kind === "checkout_completed").map((e) => [e.id, e]));
  for (const a of attributeAll(events, options)) {
    if (!a.campaignId) continue;
    const r = row(a.campaignId); r.conversions++;
    const c = conversions.get(a.conversionId);
    if (c?.kind === "checkout_completed") r.revenueMinor += c.valueMinor ?? 0;
  }
  for (const [id, set] of clickers) row(id).uniqueClickers = set.size;
  return [...rows.values()].sort((a, b) => a.campaignId.localeCompare(b.campaignId));
}

export interface FunnelStepStat { stepId: string; visitors: number; /** Share of the previous step's visitors; 1 for the first step. */ rateFromPrevious: number; rateFromEntry: number }

/** Distinct visitors (contact or session) per ordered step, from funnel_viewed events. A visitor counts for a step only if seen there. */
export function funnelConversion(events: MarketingEvent[], funnelId: string, orderedStepIds: string[]): FunnelStepStat[] {
  const seen = orderedStepIds.map(() => new Set<string>());
  for (const e of events) {
    if (e.funnelId !== funnelId || e.kind !== "funnel_viewed" || !e.stepId) continue;
    const idx = orderedStepIds.indexOf(e.stepId);
    const who = e.contactId ?? e.sessionId;
    if (idx >= 0 && who) seen[idx]!.add(who);
  }
  const entry = seen[0]?.size ?? 0;
  return orderedStepIds.map((stepId, i) => {
    const visitors = seen[i]!.size; const prev = i === 0 ? visitors : seen[i - 1]!.size;
    return { stepId, visitors, rateFromPrevious: i === 0 ? 1 : prev ? visitors / prev : 0, rateFromEntry: entry ? visitors / entry : 0 };
  });
}

export interface VariantPerformance { campaignId: string; variantId: string; sent: number; clicks: number; clickRate: number }

/** Ranks variants by click-through rate (clicks ÷ sent). Opens are deliberately not an input. */
export function topVariants(events: MarketingEvent[], minSent = 1): VariantPerformance[] {
  const m = new Map<string, VariantPerformance>();
  for (const e of events) {
    if (!e.campaignId || !e.variantId || (e.kind !== "sent" && e.kind !== "clicked")) continue;
    const key = `${e.campaignId}\u0000${e.variantId}`;
    const r = m.get(key) ?? { campaignId: e.campaignId, variantId: e.variantId, sent: 0, clicks: 0, clickRate: 0 };
    if (e.kind === "sent") r.sent++; else r.clicks++;
    m.set(key, r);
  }
  return [...m.values()].filter((v) => v.sent >= minSent).map((v) => ({ ...v, clickRate: v.sent ? v.clicks / v.sent : 0 }))
    .sort((a, b) => b.clickRate - a.clickRate || b.clicks - a.clicks || a.variantId.localeCompare(b.variantId));
}
