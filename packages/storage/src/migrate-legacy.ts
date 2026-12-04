/** Databases renamed by the AEGIS → StackAlign rebrand. */
export const LEGACY_DATABASES: ReadonlyArray<readonly [string, string]> = [
  ["aegis-webmail", "stackalign-email"],
  ["aegis-marketing-audience", "stackalign-marketing-audience"],
  ["aegis-marketing-campaigns", "stackalign-marketing-campaigns"],
  ["aegis-marketing-outbox", "stackalign-marketing-outbox"],
  ["aegis-marketing-editor", "stackalign-marketing-editor"],
];

const wrap = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/**
 * Copies one legacy database (same stores, keys, indexes and IDB version) into its new name, verifies row counts, then deletes the old one.
 * Skipped when the old database is absent or the new one already exists. A failed copy removes the partial new database and keeps the old one.
 */
export async function migrateDatabase(oldName: string, newName: string, idb: IDBFactory = indexedDB): Promise<"migrated" | "skipped"> {
  const names = (await idb.databases()).map((d) => d.name);
  if (!names.includes(oldName) || names.includes(newName)) return "skipped";
  const src = await new Promise<IDBDatabase>((res, rej) => { const r = idb.open(oldName); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const storeNames = [...src.objectStoreNames];
  const tx = src.transaction(storeNames, "readonly");
  const layout = storeNames.map((n) => { const s = tx.objectStore(n); return { name: n, keyPath: s.keyPath, autoIncrement: s.autoIncrement, indexes: [...s.indexNames].map((i) => { const x = s.index(i); return { name: i, keyPath: x.keyPath, unique: x.unique, multiEntry: x.multiEntry }; }) }; });
  const data = new Map<string, Array<{ key: IDBValidKey; value: unknown }>>();
  for (const n of storeNames) {
    const s = tx.objectStore(n);
    const [keys, values] = await Promise.all([wrap(s.getAllKeys()), wrap(s.getAll())]);
    data.set(n, keys.map((key, i) => ({ key, value: values[i] })));
  }
  const version = src.version;
  src.close();

  try {
    const dst = await new Promise<IDBDatabase>((res, rej) => {
      const r = idb.open(newName, version);
      r.onupgradeneeded = () => {
        for (const l of layout) {
          const s = r.result.createObjectStore(l.name, l.keyPath === null ? { autoIncrement: l.autoIncrement } : { keyPath: l.keyPath, autoIncrement: l.autoIncrement });
          for (const i of l.indexes) s.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multiEntry });
        }
      };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    if (storeNames.length) {
      const w = dst.transaction(storeNames, "readwrite");
      await new Promise<void>((res, rej) => {
        for (const l of layout) for (const row of data.get(l.name)!) { if (l.keyPath === null) w.objectStore(l.name).put(row.value, row.key); else w.objectStore(l.name).put(row.value); }
        w.oncomplete = () => res(); w.onerror = () => rej(w.error); w.onabort = () => rej(w.error);
      });
      const v = dst.transaction(storeNames, "readonly");
      for (const l of layout) if ((await wrap(v.objectStore(l.name).count())) !== data.get(l.name)!.length) throw new Error(`Row count mismatch in ${newName}/${l.name}`);
    }
    dst.close();
  } catch (error) {
    await wrap(idb.deleteDatabase(newName)).catch(() => undefined);
    throw error;
  }
  await wrap(idb.deleteDatabase(oldName));
  return "migrated";
}

/** Run once before any app code opens its databases. Never throws: a failure leaves the old data in place and the app starts fresh. */
export async function migrateLegacyDatabases(): Promise<void> {
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return;
  for (const [oldName, newName] of LEGACY_DATABASES) {
    try { await migrateDatabase(oldName, newName); } catch (error) { console.error(`StackAlign: could not migrate ${oldName}`, error); }
  }
}
