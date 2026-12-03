import { openDB, type IDBPDatabase } from "idb";
import type { PageDocument } from "../schema";

interface EditorDb { documents: { key: string; value: PageDocument; indexes: { "by-updated": string } }; }
let dbPromise: Promise<IDBPDatabase<EditorDb>> | undefined;
function getDb() {
  dbPromise ??= openDB<EditorDb>("stackalign-marketing-editor", 1, { upgrade(db) { const store = db.createObjectStore("documents", { keyPath: "id" }); store.createIndex("by-updated", "updatedAt"); } });
  return dbPromise;
}
export async function savePageDocument(document: PageDocument): Promise<void> { const db = await getDb(); await db.put("documents", document); }
export async function loadPageDocument(id: string): Promise<PageDocument | undefined> { const db = await getDb(); return db.get("documents", id); }
export async function listPageDocuments(): Promise<PageDocument[]> { const db = await getDb(); return db.getAllFromIndex("documents", "by-updated"); }
