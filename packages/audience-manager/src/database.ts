import Dexie, { type Table } from "dexie";
import type { ConsentRecord, Contact, Segment, SuppressionEntry, Tag } from "./types";

export class AudienceDatabase extends Dexie {
  contacts!: Table<Contact, string>;
  tags!: Table<Tag, string>;
  segments!: Table<Segment, string>;
  consentRecords!: Table<ConsentRecord, string>;
  suppression!: Table<SuppressionEntry, string>;

  constructor(name = "stackalign-marketing-audience") {
    super(name);
    this.version(1).stores({
      contacts: "&id,&email,status,jurisdiction,createdAt,updatedAt,*tags",
      tags: "&id,&name,createdAt",
      segments: "&id,name,createdAt,updatedAt",
      consentRecords: "&id,contactId,purpose,status,timestamp,[contactId+purpose+timestamp]",
      suppression: "&id,&email,contactId,reason,createdAt"
    });
  }
}

let db: AudienceDatabase | undefined;
export function getAudienceDatabase(): AudienceDatabase {
  db ??= new AudienceDatabase();
  return db;
}

export async function closeAudienceDatabaseForTests(): Promise<void> {
  if (db) {
    db.close();
    db = undefined;
  }
}

export async function deleteAudienceDatabaseForTests(name = "stackalign-marketing-audience"): Promise<void> {
  await closeAudienceDatabaseForTests();
  await Dexie.delete(name);
}
