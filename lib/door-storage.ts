"use client";

// IndexedDB for the door: the signed bundle and the scans it has taken. Nothing
// here talks to the server; sync is a later stage, and the records are shaped so
// it can replay them unchanged.
import type { QueuedScan, StoredBundle } from "@/lib/door-types";

const DB_NAME = "door";
const DB_VERSION = 1;
const BUNDLES = "bundles";
const SCANS = "scans";

let cached: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (cached) {
    return cached;
  }

  cached = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(BUNDLES)) {
        db.createObjectStore(BUNDLES, { keyPath: "eventId" });
      }
      if (!db.objectStoreNames.contains(SCANS)) {
        const scans = db.createObjectStore(SCANS, { keyPath: "clientScanId" });
        scans.createIndex("eventId", "eventId");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return cached;
}

function run<T>(
  store: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return openDatabase().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const transaction = db.transaction(store, mode);
        const request = action(transaction.objectStore(store));
        transaction.oncomplete = () =>
          resolve(request ? request.result : undefined);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      }),
  );
}

export function loadBundle(eventId: string) {
  return run<StoredBundle>(BUNDLES, "readonly", (store) =>
    store.get(eventId),
  );
}

export function saveBundle(bundle: StoredBundle) {
  return run(BUNDLES, "readwrite", (store) => store.put(bundle));
}

export function saveScan(scan: QueuedScan) {
  return run(SCANS, "readwrite", (store) => store.put(scan));
}

// Called once the server has answered for a scan, so what is left in the store
// is exactly what still has to go up.
export function deleteScan(clientScanId: string) {
  return run(SCANS, "readwrite", (store) => store.delete(clientScanId));
}

export async function listScans(eventId: string): Promise<QueuedScan[]> {
  const scans = await run<QueuedScan[]>(SCANS, "readonly", (store) =>
    store.index("eventId").getAll(eventId),
  );
  return scans ?? [];
}
