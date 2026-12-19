/**
 * Coffre local chiffré (IndexedDB) : copie temporaire de données consultées et
 * file d'opérations saisies hors ligne. Tout contenu médical est chiffré
 * (offline/crypto.ts) ; seuls des identifiants techniques restent en clair.
 *
 * Règles :
 * - un coffre appartient à UN compte et UNE structure ; tout changement impose l'effacement ;
 * - 5 codes PIN erronés consécutifs effacent le coffre ;
 * - la clé disparaît au verrouillage (déconnexion, inactivité, fermeture de l'onglet).
 */
import type { SyncOperation } from "../api/types";
import { checkVerifier, deriveKey, fromBase64, isValidPin, open, randomBytes, seal, toBase64, VERIFIER_MARKER, type Sealed } from "./crypto";

const DB_NAME = "gyffawo-secure-offline";
const DB_VERSION = 2;
export const MAX_PIN_FAILURES = 5;

interface VaultMeta {
  key: "vault";
  userId: string;
  structureId: string | null;
  salt: string;
  verifier: Sealed;
  failures: number;
  deviceId: string;
  createdAt: string;
}

interface CacheRow extends Sealed {
  key: string;
  savedAt: string;
}

interface OutboxRow extends Sealed {
  op_id: string;
  seq: number;
}

export type OutboxState = "pending" | "conflict" | "rejected";

/** Entrée de la file (chiffrée au repos). */
export interface OutboxEntry {
  op: SyncOperation;
  /** Libellé lisible par l'utilisateur (ex. « Constantes · Awa Diop »). */
  label: string;
  state: OutboxState;
  message?: string;
  attempts: number;
  createdAt: string;
}

export type VaultStatus = "none" | "locked" | "unlocked" | "other_account" | "unavailable";

let activeKey: CryptoKey | null = null;
let activeOwner: { userId: string; structureId: string | null } | null = null;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Stockage local indisponible sur ce navigateur."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      // La version 1 (frontend précédent) ne contenait aucune donnée utile : on repart à neuf.
      for (const name of Array.from(db.objectStoreNames)) db.deleteObjectStore(name);
      db.createObjectStore("meta", { keyPath: "key" });
      db.createObjectStore("records", { keyPath: "key" });
      db.createObjectStore("outbox", { keyPath: "op_id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function run<T>(store: string, mode: IDBTransactionMode, action: (objectStore: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const request = action(tx.objectStore(store));
        let result: T;
        request.onsuccess = () => {
          result = request.result;
        };
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

const readMeta = () => run<VaultMeta | undefined>("meta", "readonly", (store) => store.get("vault"));
const writeMeta = (meta: VaultMeta) => run("meta", "readwrite", (store) => store.put(meta));

function requireKey(): CryptoKey {
  if (!activeKey) throw new Error("Le coffre local est verrouillé.");
  return activeKey;
}

export const vault = {
  get unlocked(): boolean {
    return activeKey !== null;
  },

  async status(userId: string, structureId: string | null): Promise<VaultStatus> {
    try {
      const meta = await readMeta();
      if (!meta) return "none";
      if (meta.userId !== userId || meta.structureId !== structureId) return "other_account";
      return activeKey && activeOwner?.userId === userId ? "unlocked" : "locked";
    } catch {
      return "unavailable";
    }
  },

  async create(pin: string, userId: string, structureId: string | null): Promise<void> {
    if (!isValidPin(pin)) throw new Error("Le code PIN doit contenir entre 6 et 12 chiffres.");
    if (await readMeta()) throw new Error("Un coffre existe déjà sur cet appareil.");
    const salt = randomBytes(16);
    const key = await deriveKey(pin, salt);
    await writeMeta({
      key: "vault",
      userId,
      structureId,
      salt: toBase64(salt),
      verifier: await seal(VERIFIER_MARKER, key),
      failures: 0,
      deviceId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    });
    activeKey = key;
    activeOwner = { userId, structureId };
  },

  async unlock(pin: string, userId: string, structureId: string | null): Promise<void> {
    const meta = await readMeta();
    if (!meta || meta.userId !== userId || meta.structureId !== structureId) {
      throw new Error("Aucun coffre local pour ce compte.");
    }
    const key = await deriveKey(pin, fromBase64(meta.salt));
    if (!(await checkVerifier(meta.verifier, key))) {
      const failures = meta.failures + 1;
      if (failures >= MAX_PIN_FAILURES) {
        await vault.wipe();
        throw new Error("Trop de codes PIN erronés : le coffre local a été effacé par sécurité.");
      }
      await writeMeta({ ...meta, failures });
      throw new Error(`Code PIN incorrect. ${MAX_PIN_FAILURES - failures} essai(s) restant(s) avant effacement.`);
    }
    if (meta.failures) await writeMeta({ ...meta, failures: 0 });
    activeKey = key;
    activeOwner = { userId, structureId };
  },

  lock(): void {
    activeKey = null;
    activeOwner = null;
  },

  /** Efface tout le coffre (données en cache ET opérations non synchronisées). */
  async wipe(): Promise<void> {
    vault.lock();
    await new Promise<void>((resolve, reject) => {
      if (typeof indexedDB === "undefined") return resolve();
      const request = indexedDB.deleteDatabase(DB_NAME);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => resolve();
    });
  },

  async deviceId(): Promise<string> {
    return (await readMeta())?.deviceId ?? "navigateur";
  },

  cache: {
    async put(key: string, data: unknown): Promise<void> {
      const sealed = await seal(data, requireKey());
      await run("records", "readwrite", (store) => store.put({ key, savedAt: new Date().toISOString(), ...sealed } satisfies CacheRow));
    },
    async get<T>(key: string): Promise<{ data: T; savedAt: string } | null> {
      const row = await run<CacheRow | undefined>("records", "readonly", (store) => store.get(key));
      if (!row) return null;
      return { data: await open<T>(row, requireKey()), savedAt: row.savedAt };
    },
  },

  outbox: {
    async add(entry: OutboxEntry): Promise<void> {
      const sealed = await seal(entry, requireKey());
      await run("outbox", "readwrite", (store) =>
        store.put({ op_id: entry.op.op_id, seq: Date.now() + Math.random(), ...sealed } satisfies OutboxRow),
      );
    },
    async list(): Promise<OutboxEntry[]> {
      const key = requireKey();
      const rows = await run<OutboxRow[]>("outbox", "readonly", (store) => store.getAll());
      rows.sort((a, b) => a.seq - b.seq);
      return Promise.all(rows.map((row) => open<OutboxEntry>(row, key)));
    },
    async update(entry: OutboxEntry): Promise<void> {
      const row = await run<OutboxRow | undefined>("outbox", "readonly", (store) => store.get(entry.op.op_id));
      const sealed = await seal(entry, requireKey());
      await run("outbox", "readwrite", (store) =>
        store.put({ op_id: entry.op.op_id, seq: row?.seq ?? Date.now(), ...sealed } satisfies OutboxRow),
      );
    },
    async remove(opId: string): Promise<void> {
      await run("outbox", "readwrite", (store) => store.delete(opId));
    },
    /** Nombre d'opérations en attente (lisible sans déverrouiller : aucun contenu exposé). */
    async count(): Promise<number> {
      try {
        return await run<number>("outbox", "readonly", (store) => store.count());
      } catch {
        return 0;
      }
    },
  },
};
