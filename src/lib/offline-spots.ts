// Spots saved on this phone while offline, waiting to upload. Kept in the
// browser's IndexedDB, which survives closing the app. Browser only.

export type QueuedSpot = {
  /** Random key; the database saves each key only once per person. */
  key: string;
  /** The account that saved it; only that account uploads it. */
  memberId: string;
  name: string;
  kind: string;
  audience: string; // "everyone" or a circle id
  audienceLabel: string;
  notes: string;
  lat: number;
  lng: number;
  /** "When it's good" months (missing on spots saved before months existed). */
  months?: number[];
  savedAt: string;
  /** Why the last upload was refused, if it was. */
  error?: string;
};

const DB = "wolfpack";
const STORE = "queued-spots";
/** Fired on window whenever the list changes, so every view can refresh. */
export const QUEUE_EVENT = "wp-queued-spots";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function changed() {
  window.dispatchEvent(new Event(QUEUE_EVENT));
}

export async function listQueuedSpots(): Promise<QueuedSpot[]> {
  if (typeof indexedDB === "undefined") return [];
  const all = await run<QueuedSpot[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedSpot[]>);
  return all.sort((a, b) => a.savedAt.localeCompare(b.savedAt));
}

export async function queueSpot(spot: QueuedSpot): Promise<void> {
  await run("readwrite", (s) => s.put(spot));
  changed();
}

export async function removeQueuedSpot(key: string): Promise<void> {
  await run("readwrite", (s) => s.delete(key));
  changed();
}

export async function markQueuedSpot(key: string, error: string | undefined): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const get = store.get(key);
      get.onsuccess = () => {
        if (get.result) store.put({ ...get.result, error });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
  changed();
}

/** Rejects if `promise` takes longer than `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** A random UUID, also where crypto.randomUUID is missing (plain http). */
export function randomKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The form fields a queued spot uploads with, as the spot form would send them. */
export function queuedSpotForm(spot: QueuedSpot): FormData {
  const f = new FormData();
  f.set("client_key", spot.key);
  f.set("name", spot.name);
  f.set("kind", spot.kind);
  f.set("audience", spot.audience);
  f.set("notes", spot.notes);
  f.set("lat", String(spot.lat));
  f.set("lng", String(spot.lng));
  for (const m of spot.months ?? []) f.append("month", String(m));
  return f;
}
