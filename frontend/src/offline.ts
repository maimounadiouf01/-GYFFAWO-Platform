const DB_NAME = "gyffawo-secure-offline";
const DB_VERSION = 1;
const ITERATIONS = 310000;
const MARKER = "GYFFAWO_SECURE_VAULT_V1";

type VaultMeta = {
  key: string;
  userId: string;
  structureId: string | null;
  salt: string;
  iv: string;
  verifier: string;
};

type EncryptedRecord = {
  key: string;
  userId: string;
  structureId: string | null;
  entity: string;
  recordId: string;
  iv: string;
  payload: string;
};

type EncryptedOperation = {
  op_id: string;
  userId: string;
  structureId: string | null;
  iv: string;
  payload: string;
};

let activeKey: CryptoKey | null = null;
let activeIdentity: { userId: string; structureId: string | null } | null = null;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("records")) {
        db.createObjectStore("records", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("outbox")) {
        db.createObjectStore("outbox", { keyPath: "op_id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transaction<T>(
  storeName: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const request = action(tx.objectStore(storeName));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => db.close();
      }),
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function deriveKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const saltBuffer = new Uint8Array(salt).buffer as ArrayBuffer;
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: saltBuffer, iterations: ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encrypt(value: unknown, key: CryptoKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: new Uint8Array(iv).buffer as ArrayBuffer },
    key,
    bytes,
  );
  return { iv: toBase64(iv), payload: toBase64(new Uint8Array(encrypted)) };
}

async function decrypt<T>(
  iv: string,
  payload: string,
  key: CryptoKey,
): Promise<T> {
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(fromBase64(iv)).buffer as ArrayBuffer },
    key,
    new Uint8Array(fromBase64(payload)).buffer as ArrayBuffer,
  );
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

function assertIdentity(userId: string, structureId: string | null) {
  if (!activeKey || !activeIdentity) {
    throw new Error("Le coffre local est verrouillé.");
  }
  if (
    activeIdentity.userId !== userId ||
    activeIdentity.structureId !== structureId
  ) {
    throw new Error("Le coffre appartient à un autre compte ou structure.");
  }
}

export const offlineVault = {
  get isUnlocked() {
    return activeKey !== null;
  },

  async isConfigured(userId: string, structureId: string | null) {
    const meta = await transaction<VaultMeta | undefined>(
      "meta",
      "readonly",
      (store) => store.get("vault"),
    );
    return Boolean(
      meta &&
        meta.userId === userId &&
        meta.structureId === structureId,
    );
  },

  async create(
    pin: string,
    userId: string,
    structureId: string | null,
  ) {
    if (!/^\d{6,12}$/.test(pin)) {
      throw new Error("Le code PIN doit contenir entre 6 et 12 chiffres.");
    }

    const existing = await transaction<VaultMeta | undefined>(
      "meta",
      "readonly",
      (store) => store.get("vault"),
    );

    if (
      existing &&
      (existing.userId !== userId ||
        existing.structureId !== structureId)
    ) {
      throw new Error(
        "Un coffre d'un autre compte existe. Il faut traiter ce changement de compte avant de continuer.",
      );
    }

    if (existing) {
      throw new Error("Un coffre existe déjà. Déverrouille-le.");
    }

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(pin, salt);
    const encrypted = await encrypt(MARKER, key);

    const meta: VaultMeta = {
      key: "vault",
      userId,
      structureId,
      salt: toBase64(salt),
      iv: encrypted.iv,
      verifier: encrypted.payload,
    };

    await transaction("meta", "readwrite", (store) => store.put(meta));
    activeKey = key;
    activeIdentity = { userId, structureId };
  },

  async unlock(
    pin: string,
    userId: string,
    structureId: string | null,
  ) {
    const meta = await transaction<VaultMeta | undefined>(
      "meta",
      "readonly",
      (store) => store.get("vault"),
    );

    if (
      !meta ||
      meta.userId !== userId ||
      meta.structureId !== structureId
    ) {
      throw new Error("Aucun coffre correspondant à ce compte.");
    }

    try {
      const key = await deriveKey(pin, fromBase64(meta.salt));
      const marker = await decrypt<string>(meta.iv, meta.verifier, key);

      if (marker !== MARKER) throw new Error("PIN invalide.");

      activeKey = key;
      activeIdentity = { userId, structureId };
    } catch {
      activeKey = null;
      activeIdentity = null;
      throw new Error("Code PIN incorrect ou coffre illisible.");
    }
  },

  lock() {
    activeKey = null;
    activeIdentity = null;
  },

  async saveRecord(
    entity: string,
    recordId: string,
    data: unknown,
    userId: string,
    structureId: string | null,
  ) {
    assertIdentity(userId, structureId);
    const encrypted = await encrypt(data, activeKey!);

    const record: EncryptedRecord = {
      key: `${entity}:${recordId}`,
      userId,
      structureId,
      entity,
      recordId,
      ...encrypted,
    };

    await transaction("records", "readwrite", (store) =>
      store.put(record),
    );
  },

  async readRecord<T>(
    entity: string,
    recordId: string,
    userId: string,
    structureId: string | null,
  ): Promise<T | null> {
    assertIdentity(userId, structureId);
    const record = await transaction<EncryptedRecord | undefined>(
      "records",
      "readonly",
      (store) => store.get(`${entity}:${recordId}`),
    );

    if (!record) return null;
    if (
      record.userId !== userId ||
      record.structureId !== structureId
    ) {
      throw new Error("Accès au cache refusé.");
    }

    return decrypt<T>(record.iv, record.payload, activeKey!);
  },

  async enqueue(
    operation: Record<string, unknown> & { op_id: string },
    userId: string,
    structureId: string | null,
  ) {
    assertIdentity(userId, structureId);
    const encrypted = await encrypt(operation, activeKey!);

    const item: EncryptedOperation = {
      op_id: operation.op_id,
      userId,
      structureId,
      ...encrypted,
    };

    await transaction("outbox", "readwrite", (store) =>
      store.put(item),
    );
  },

  async pendingOperations(
    userId: string,
    structureId: string | null,
  ) {
    assertIdentity(userId, structureId);
    const items = await transaction<EncryptedOperation[]>(
      "outbox",
      "readonly",
      (store) => store.getAll(),
    );

    const matching = items.filter(
      (item) =>
        item.userId === userId &&
        item.structureId === structureId,
    );

    return Promise.all(
      matching.map((item) =>
        decrypt<Record<string, unknown>>(
          item.iv,
          item.payload,
          activeKey!,
        ),
      ),
    );
  },

  async removeOperation(opId: string) {
    if (!activeKey) throw new Error("Coffre verrouillé.");
    await transaction("outbox", "readwrite", (store) =>
      store.delete(opId),
    );
  },
};


