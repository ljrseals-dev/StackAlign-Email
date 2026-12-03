import Dexie, { type Table } from "dexie";
import type { MarketingOutboxJob } from "./types";

export class MarketingOutboxDatabase extends Dexie {
  marketingOutbox!: Table<MarketingOutboxJob, string>;
  constructor(name = "stackalign-marketing-outbox") {
    super(name);
    this.version(1).stores({
      marketingOutbox: "&id,&idempotencyKey,status,createdAt,updatedAt,claimedAt,campaignId"
    });
  }
}
let database: MarketingOutboxDatabase | undefined;
export function getMarketingOutboxDatabase(): MarketingOutboxDatabase {
  database ??= new MarketingOutboxDatabase();
  return database;
}
export async function deleteMarketingOutboxDatabaseForTests(name = "stackalign-marketing-outbox"): Promise<void> {
  database?.close();
  database = undefined;
  await Dexie.delete(name);
}
