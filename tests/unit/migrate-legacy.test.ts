import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { migrateDatabase } from "../../packages/storage/src/migrate-legacy";

const open = (idb: IDBFactory, name: string, version?: number, upgrade?: (db: IDBDatabase) => void) => new Promise<IDBDatabase>((res, rej) => { const r = idb.open(name, version); r.onupgradeneeded = () => upgrade?.(r.result); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const all = (db: IDBDatabase, store: string) => new Promise<unknown[]>((res) => { const g = db.transaction(store).objectStore(store).getAll(); g.onsuccess = () => res(g.result); });

async function seed(idb: IDBFactory) {
  const db = await open(idb, "aegis-marketing-audience", 10, (d) => {
    const c = d.createObjectStore("contacts", { keyPath: "id" }); c.createIndex("email", "email", { unique: true }); c.createIndex("tags", "tags", { multiEntry: true });
    d.createObjectStore("settings"); // out-of-line keys
  });
  await new Promise<void>((res) => { const t = db.transaction(["contacts", "settings"], "readwrite"); t.objectStore("contacts").put({ id: "1", email: "a@example.test", tags: ["x"] }); t.objectStore("settings").put({ v: 1 }, "k"); t.oncomplete = () => res(); });
  db.close();
}

describe("legacy database migration", () => {
  it("copies data, indexes and keys to the new name and removes the old database", async () => {
    const idb = new IDBFactory(); await seed(idb);
    expect(await migrateDatabase("aegis-marketing-audience", "stackalign-marketing-audience", idb)).toBe("migrated");
    expect((await idb.databases()).map((d) => d.name)).toEqual(["stackalign-marketing-audience"]);
    const db = await open(idb, "stackalign-marketing-audience");
    expect(db.version).toBe(10);
    expect(await all(db, "contacts")).toEqual([{ id: "1", email: "a@example.test", tags: ["x"] }]);
    const byEmail = await new Promise<unknown>((res) => { const g = db.transaction("contacts").objectStore("contacts").index("email").get("a@example.test"); g.onsuccess = () => res(g.result); });
    expect(byEmail).toMatchObject({ id: "1" });
    const setting = await new Promise<unknown>((res) => { const g = db.transaction("settings").objectStore("settings").get("k"); g.onsuccess = () => res(g.result); });
    expect(setting).toEqual({ v: 1 });
    db.close();
  });
  it("does nothing when the old database is missing, and never overwrites an existing new database", async () => {
    const idb = new IDBFactory();
    expect(await migrateDatabase("aegis-marketing-audience", "stackalign-marketing-audience", idb)).toBe("skipped");
    await seed(idb);
    (await open(idb, "stackalign-marketing-audience", 10, (d) => d.createObjectStore("contacts", { keyPath: "id" }))).close();
    expect(await migrateDatabase("aegis-marketing-audience", "stackalign-marketing-audience", idb)).toBe("skipped");
    expect((await idb.databases()).map((d) => d.name).sort()).toEqual(["aegis-marketing-audience", "stackalign-marketing-audience"]);
  });
});
