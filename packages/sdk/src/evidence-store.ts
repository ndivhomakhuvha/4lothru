import {
  EvidenceBundleSchema,
  EvidenceRunSchema,
  type EvidenceBundle,
  type EvidenceRun,
} from "../../guide-schema/src/index.js";

/**
 * Local browser evidence storage. There is no server or database: evidence runs
 * (including screenshots) live in IndexedDB in the current origin. If IndexedDB
 * is unavailable (private windows, jsdom, tests) an in-memory map is used.
 */

const DB_NAME = "4lothru-evidence";
const DB_VERSION = 1;
const STORE_NAME = "runs";

const memory = new Map<string, EvidenceRun>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function clone<T>(value: T): T {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
          store.createIndex("guide", ["release", "guideId"], { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveEvidenceRun(run: EvidenceRun): Promise<void> {
  const copy = clone(run);
  const db = await openDatabase();
  if (!db) {
    memory.set(copy.id, copy);
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(copy);
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        memory.set(copy.id, copy);
        resolve();
      };
      tx.onabort = () => {
        memory.set(copy.id, copy);
        resolve();
      };
    } catch {
      memory.set(copy.id, copy);
      resolve();
    }
  });
}

export async function getEvidenceRun(id: string): Promise<EvidenceRun | null> {
  const db = await openDatabase();
  if (!db) return memory.get(id) ?? null;

  try {
    const tx = db.transaction(STORE_NAME, "readonly");
    const value = await requestResult(tx.objectStore(STORE_NAME).get(id));
    if (value) return value as EvidenceRun;
  } catch {
    // Fall through to memory.
  }
  return memory.get(id) ?? null;
}

export async function listEvidenceRuns(
  filter: { release?: string; guideId?: string } = {},
): Promise<EvidenceRun[]> {
  const db = await openDatabase();
  let runs: EvidenceRun[] = [];
  if (!db) {
    runs = [...memory.values()];
  } else {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      runs = (await requestResult(tx.objectStore(STORE_NAME).getAll())) as EvidenceRun[];
    } catch {
      runs = [...memory.values()];
    }
  }

  return runs
    .filter((run) => (!filter.release || run.release === filter.release) && (!filter.guideId || run.guideId === filter.guideId))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function deleteEvidenceRun(id: string): Promise<void> {
  memory.delete(id);
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function mergeEvidenceRuns(...groups: EvidenceRun[][]): EvidenceRun[] {
  const byId = new Map<string, EvidenceRun>();
  for (const group of groups) {
    for (const run of group) {
      if (!byId.has(run.id)) byId.set(run.id, run);
    }
  }
  return [...byId.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function importEvidenceBundleText(text: string): Promise<number> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("The evidence file is not valid JSON.");
  }
  const list = Array.isArray(raw) ? raw : (raw as { runs?: unknown })?.runs;
  if (!Array.isArray(list)) throw new Error("No evidence runs found in the file.");
  let imported = 0;
  for (const entry of list) {
    const parsed = EvidenceRunSchema.safeParse(entry);
    if (!parsed.success) continue;
    await saveEvidenceRun(parsed.data);
    imported += 1;
  }
  return imported;
}

export function buildEvidenceBundle(runs: EvidenceRun[]): EvidenceBundle {
  return EvidenceBundleSchema.parse({ exportedAt: new Date().toISOString(), runs });
}

export async function clearEvidenceRuns(): Promise<void> {
  memory.clear();
  const db = await openDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Test helper: clears the in-memory fallback store. */
export function resetMemoryEvidenceStore(): void {
  memory.clear();
}
