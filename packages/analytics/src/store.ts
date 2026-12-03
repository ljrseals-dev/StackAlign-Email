import Dexie, { type Table } from "dexie";
import { matches, validateEvent, type EventQuery, type EventStore, type MarketingEvent } from "./types";

export class MemoryEventStore implements EventStore {
  private readonly events = new Map<string, MarketingEvent>();
  async append(event: MarketingEvent): Promise<boolean> {
    validateEvent(event);
    if (this.events.has(event.id)) return false;
    this.events.set(event.id, structuredClone(event));
    return true;
  }
  async query(q: EventQuery = {}): Promise<MarketingEvent[]> {
    return [...this.events.values()].filter((e) => matches(e, q)).sort(byTime);
  }
}

export const byTime = (a: MarketingEvent, b: MarketingEvent) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id.localeCompare(b.id);

export class AnalyticsDatabase extends Dexie {
  events!: Table<MarketingEvent, string>;
  constructor(name = "stackalign-marketing-analytics") {
    super(name);
    this.version(1).stores({ events: "id, kind, campaignId, funnelId, contactId, occurredAt" });
  }
}

/** Dexie-backed event store. Dashboard metrics are computed from this table only; there is no separate analytics database. */
export class DexieEventStore implements EventStore {
  constructor(private readonly db: AnalyticsDatabase = new AnalyticsDatabase()) {}
  async append(event: MarketingEvent): Promise<boolean> {
    validateEvent(event);
    return this.db.transaction("rw", this.db.events, async () => {
      if (await this.db.events.get(event.id)) return false;
      await this.db.events.add(event);
      return true;
    });
  }
  async query(q: EventQuery = {}): Promise<MarketingEvent[]> {
    return (await this.db.events.toArray()).filter((e) => matches(e, q)).sort(byTime);
  }
  close(): void { this.db.close(); }
}

/** Convenience recorder used by campaign, funnel, and automation code so every marketing action emits an event. */
export interface MarketingEventSink { record(event: MarketingEvent): Promise<boolean> }
export class StoreEventSink implements MarketingEventSink {
  constructor(private readonly store: EventStore) {}
  record(event: MarketingEvent) { return this.store.append(event); }
}
