import type { AutomationRuntime } from "../runtime";
import type { CommunityConnector } from "./types";

export interface CursorStore { get(key: string): Promise<string | undefined>; set(key: string, value: string): Promise<void> }
export class MemoryCursorStore implements CursorStore { private m = new Map<string, string>(); async get(k: string) { return this.m.get(k); } async set(k: string, v: string) { this.m.set(k, v); } }

/** Polls a connector and feeds new community events into the automation runtime. Duplicates are harmless: run ids derive from event ids. */
export class CommunityPoller {
  constructor(private readonly connector: CommunityConnector, private readonly runtime: Pick<AutomationRuntime, "handleEvent">, private readonly cursors: CursorStore, private readonly key = connector.platform) {}
  async pollOnce(): Promise<{ events: number; runs: number }> {
    const { events, nextCursor } = await this.connector.poll(await this.cursors.get(this.key));
    let runs = 0;
    for (const e of events) runs += (await this.runtime.handleEvent(e)).length;
    if (nextCursor) await this.cursors.set(this.key, nextCursor); // Advance only after every event was handed off.
    return { events: events.length, runs };
  }
}
