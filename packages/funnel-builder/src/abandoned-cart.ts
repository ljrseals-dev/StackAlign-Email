import type { EventStore } from "@stackalign/analytics";

export interface AbandonedCart { contactId: string; funnelId: string; stepId?: string; startedAt: string }
export interface AbandonedCartMarkers { has(key: string): Promise<boolean> | boolean; add(key: string): Promise<void> | void }
export class MemoryAbandonedCartMarkers implements AbandonedCartMarkers { private readonly s = new Set<string>(); has(k: string) { return this.s.has(k); } add(k: string) { this.s.add(k); } }

/**
 * Contacts whose latest checkout_started has no later checkout_completed in the same funnel, and is older than `delayMs`.
 * Anonymous sessions are excluded: there is nobody to contact and no consent. The result is a candidate list only —
 * any follow-up email must still pass AudienceManager.canSend().
 */
export async function findAbandonedCarts(store: EventStore, opts: { delayMs: number; now: number }): Promise<AbandonedCart[]> {
  const events = await store.query({ kind: ["checkout_started", "checkout_completed"] });
  const latest = new Map<string, AbandonedCart & { startMs: number }>();
  for (const e of events) {
    if (!e.contactId || !e.funnelId) continue;
    const key = `${e.funnelId}\u0000${e.contactId}`;
    if (e.kind === "checkout_started") latest.set(key, { contactId: e.contactId, funnelId: e.funnelId, stepId: e.stepId, startedAt: e.occurredAt, startMs: Date.parse(e.occurredAt) });
    else if (e.kind === "checkout_completed") { const cur = latest.get(key); if (cur && Date.parse(e.occurredAt) >= cur.startMs) latest.delete(key); }
  }
  return [...latest.values()].filter((c) => opts.now - c.startMs >= opts.delayMs).map(({ startMs: _s, ...rest }) => rest)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.contactId.localeCompare(b.contactId));
}

/** Scheduled job body. Emits each abandoned cart once, even across overlapping runs. */
export class AbandonedCartJob {
  constructor(private readonly store: EventStore, private readonly markers: AbandonedCartMarkers, private readonly onAbandoned: (carts: AbandonedCart[]) => Promise<void>, private readonly delayMs = 60 * 60 * 1000) {}
  async run(now = Date.now()): Promise<AbandonedCart[]> {
    const fresh: AbandonedCart[] = [];
    for (const cart of await findAbandonedCarts(this.store, { delayMs: this.delayMs, now })) {
      const key = `${cart.funnelId}|${cart.contactId}|${cart.startedAt}`;
      if (!(await this.markers.has(key))) fresh.push(cart);
    }
    if (fresh.length) await this.onAbandoned(fresh);
    for (const c of fresh) await this.markers.add(`${c.funnelId}|${c.contactId}|${c.startedAt}`);
    return fresh;
  }
}
