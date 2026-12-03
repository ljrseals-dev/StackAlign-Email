import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Email, SyncState } from "../../domain/src/models";

type StoredEmail = Email & { accountId: string };
interface StackAlignDB extends DBSchema {
  emails: { key: string; value: StoredEmail; indexes: { "by-account": string; "by-received": string } };
  syncState: { key: string; value: SyncState };
  mutations: {
    key: string;
    value: { id: string; accountId: string; objectId: string; type: string; payload: unknown; status: "pending" | "processing" | "confirmed" | "conflict" | "failed"; attempts: number; createdAt: number; nextAttemptAt: number; idempotencyKey: string };
    indexes: { "by-status": string; "by-account": string };
  };
  preferences: { key: string; value: { key: string; value: unknown } };
}

let database: Promise<IDBPDatabase<StackAlignDB>> | undefined;
export function getDatabase() {
  database ??= openDB<StackAlignDB>("stackalign-email", 2, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const mutations = db.createObjectStore("mutations", { keyPath: "id" });
        mutations.createIndex("by-status", "status");
        mutations.createIndex("by-account", "accountId");
        db.createObjectStore("preferences", { keyPath: "key" });
      }
      if (oldVersion < 2) {
        const emails = db.createObjectStore("emails", { keyPath: "id" });
        emails.createIndex("by-account", "accountId", { unique: false });
        emails.createIndex("by-received", "receivedAt");
        db.createObjectStore("syncState", { keyPath: "accountId" });
      }
    }
  });
  return database;
}

export async function resetDatabaseForTests(): Promise<void> {
  if (database) {
    try { (await database).close(); } catch { /* The database may not have opened. */ }
  }
  database = undefined;
}

function serializeEmail(email: Email): Email {
  const json = JSON.stringify(email);
  if (typeof json !== "string") throw new TypeError("Email serialization failed");
  const parsed: unknown = JSON.parse(json);
  if (!parsed || typeof parsed !== "object" || typeof (parsed as Email).id !== "string") {
    throw new TypeError("Invalid email summary");
  }
  return parsed as Email;
}

/** Writes the email page and cursor in one IndexedDB transaction. */
export async function commitEmailPage(accountId: string, emails: Email[], state: string): Promise<void> {
  const db = await getDatabase();
  const tx = db.transaction(["emails", "syncState"], "readwrite");
  const emailStore = tx.objectStore("emails");
  const stateStore = tx.objectStore("syncState");
  try {
    const existing = await emailStore.index("by-account").getAllKeys(accountId);
    for (const key of existing) await emailStore.delete(key);
    // Serialize each summary while the transaction is active. If a later item
    // is malformed, earlier queued writes are rolled back with the cursor update.
    for (const email of emails) {
      const safeEmail = serializeEmail(email);
      await emailStore.put({ ...safeEmail, accountId });
    }
    await stateStore.put({ accountId, emailState: state, updatedAt: Date.now() });
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already have aborted. */ }
    try { await tx.done; } catch { /* Consume the abort rejection. */ }
    throw error;
  }
}

export async function getSyncState(accountId: string): Promise<SyncState | undefined> {
  return (await getDatabase()).get("syncState", accountId);
}
export async function getEmails(accountId?: string): Promise<Email[]> {
  const db = await getDatabase();
  const rows = accountId ? await db.getAllFromIndex("emails", "by-account", accountId) : await db.getAll("emails");
  return rows.map((row) => {
    const email: Email = { ...row };
    delete (email as Email & { accountId?: string }).accountId;
    return email;
  });
}
