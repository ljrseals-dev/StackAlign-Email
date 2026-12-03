import Dexie, { type Table } from "dexie";
import type { Campaign, CampaignSend } from "./types";

export class CampaignDatabase extends Dexie {
  campaigns!: Table<Campaign, string>;
  sends!: Table<CampaignSend, string>;

  constructor(name = "stackalign-marketing-campaigns") {
    super(name);
    this.version(1).stores({
      campaigns: "&id,status,sendAt,updatedAt",
      sends: "&id,campaignId,recipientContactId,status,&idempotencyKey,[campaignId+recipientContactId]"
    });
  }
}

let database: CampaignDatabase | undefined;
export function getCampaignDatabase(): CampaignDatabase {
  database ??= new CampaignDatabase();
  return database;
}
export async function closeCampaignDatabaseForTests(): Promise<void> {
  database?.close();
  database = undefined;
}
export async function deleteCampaignDatabaseForTests(name = "stackalign-marketing-campaigns"): Promise<void> {
  await closeCampaignDatabaseForTests();
  await Dexie.delete(name);
}
