import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, describe, expect, it } from "vitest";
import type { Email } from "../../packages/domain/src/models";
import { getDatabase, getEmails, getSyncState, resetDatabaseForTests } from "../../packages/storage/src/database";
import { MailSyncEngine } from "../../packages/sync-engine/src/mail-sync";
import { MockJmapServer } from "../../apps/mock-jmap-server/src/server";

const ACCOUNT = "account-1";
function makeEmail(id: string): Email {
  return { id, threadId: `thread-${id}`, mailboxIds: { inbox: true }, keywords: {}, from: [{ email: "sender@example.test" }], to: [{ email: "reader@example.test" }], subject: `Message ${id}`, receivedAt: new Date(0).toISOString(), preview: "Fixture" };
}
async function cleanDb() {
  await resetDatabaseForTests();
  const db = await getDatabase();
  db.close();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("stackalign-email");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Database deletion blocked"));
  });
  await resetDatabaseForTests();
}
afterEach(async () => cleanDb());

describe("incremental mail synchronization", () => {
  it("migrates the v1 database without losing the existing durable outbox", async () => {
    await resetDatabaseForTests();
    const legacy = await openDB("stackalign-email", 1, {
      upgrade(db) {
        const mutations = db.createObjectStore("mutations", { keyPath: "id" });
        mutations.createIndex("by-status", "status");
        mutations.createIndex("by-account", "accountId");
        db.createObjectStore("preferences", { keyPath: "key" });
      }
    });
    await legacy.put("mutations", {
      id: "legacy-outbox", accountId: ACCOUNT, objectId: "mail-1", type: "archive",
      payload: {}, status: "pending", attempts: 0, createdAt: 1, nextAttemptAt: 1,
      idempotencyKey: "legacy-key"
    });
    legacy.close();
    const migrated = await getDatabase();
    expect(migrated.objectStoreNames.contains("emails")).toBe(true);
    expect(migrated.objectStoreNames.contains("syncState")).toBe(true);
    expect(await migrated.get("mutations", "legacy-outbox")).toMatchObject({ status: "pending" });
  });
  it("paginates 600 mutations into two changes/get cycles and commits the final state", async () => {
    const server = new MockJmapServer(500);
    server.create(makeEmail("seed-a"));
    server.create(makeEmail("seed-b"));
    const engine = new MailSyncEngine(server, ACCOUNT);
    const initial = await engine.sync();
    expect(initial.mode).toBe("full");

    for (let index = 0; index < 600; index += 1) server.create(makeEmail(`new-${index}`));
    const result = await engine.sync();
    expect(result.mode).toBe("incremental");
    expect(result.pages).toBe(2);
    expect(server.emailChangesCalls).toBe(2);
    expect(server.emailGetCalls).toBe(2);
    expect(await getSyncState(ACCOUNT)).toMatchObject({ emailState: server.changes.currentState });
    expect((await getEmails(ACCOUNT)).length).toBe(602);
  });

  it("falls back to one full sync when the server cannot calculate changes", async () => {
    const server = new MockJmapServer(500);
    server.create(makeEmail("old-a"));
    server.create(makeEmail("old-b"));
    const engine = new MailSyncEngine(server, ACCOUNT);
    await engine.sync();
    server.fullSyncCalls = 0;
    server.resetChangeLog();
    server.emails.clear();
    server.create(makeEmail("fresh-a"));
    server.create(makeEmail("fresh-b"));

    const result = await engine.sync();
    expect(result.mode).toBe("full");
    expect(server.fullSyncCalls).toBe(1);
    expect(server.emailChangesCalls).toBe(1);
    expect(server.emailGetCalls).toBe(0);
    expect((await getEmails(ACCOUNT)).map((email) => email.id).sort()).toEqual(["fresh-a", "fresh-b"]);
    expect(await getSyncState(ACCOUNT)).toMatchObject({ emailState: server.changes.currentState });
  });

  it("keeps email data and sync state atomic when serialization fails", async () => {
    const { commitEmailPage } = await import("../../packages/storage/src/database");
    await commitEmailPage(ACCOUNT, [], "s1");
    const before = await getSyncState(ACCOUNT);
    const malformed = makeEmail("broken") as Email & { circular?: unknown };
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    malformed.circular = circular;
    await expect(commitEmailPage(ACCOUNT, [makeEmail("partial"), malformed], "s2")).rejects.toThrow();
    expect(await getEmails(ACCOUNT)).toEqual([]);
    expect(await getSyncState(ACCOUNT)).toEqual(before);
    await commitEmailPage(ACCOUNT, [makeEmail("fixed")], "s2");
    expect((await getEmails(ACCOUNT)).map((email) => email.id)).toEqual(["fixed"]);
    expect(await getSyncState(ACCOUNT)).toMatchObject({ emailState: "s2" });
  });
});
