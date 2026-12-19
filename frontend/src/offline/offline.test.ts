import { describe, expect, it } from "vitest";
import type { SyncOperation, SyncResult } from "../api/types";
import { checkVerifier, deriveKey, isValidPin, open, randomBytes, seal, VERIFIER_MARKER } from "./crypto";
import { buildCreateOperation, flushOutbox, type OutboxStore } from "./outbox";
import type { OutboxEntry } from "./vault";

// Itérations réduites en test : seul le temps de calcul change, pas l'algorithme.
const FAST = 1_000;

describe("chiffrement local", () => {
  it("accepte uniquement un PIN de 6 à 12 chiffres", () => {
    expect(isValidPin("123456")).toBe(true);
    expect(isValidPin("123456789012")).toBe(true);
    expect(isValidPin("12345")).toBe(false);
    expect(isValidPin("12345a")).toBe(false);
    expect(isValidPin("1234567890123")).toBe(false);
  });

  it("chiffre puis déchiffre avec le bon PIN, sans texte clair dans le résultat", async () => {
    const salt = randomBytes(16);
    const key = await deriveKey("482913", salt, FAST);
    const record = { patient: "Awa Diop", note: "TA 150/95" };
    const sealed = await seal(record, key);
    expect(sealed.payload).not.toContain("Awa");
    expect(atob(sealed.payload)).not.toContain("Awa");
    expect(await open(sealed, key)).toEqual(record);
  });

  it("produit un IV différent à chaque chiffrement", async () => {
    const key = await deriveKey("482913", randomBytes(16), FAST);
    const a = await seal("même contenu", key);
    const b = await seal("même contenu", key);
    expect(a.iv).not.toBe(b.iv);
    expect(a.payload).not.toBe(b.payload);
  });

  it("refuse un mauvais PIN (témoin non déchiffrable)", async () => {
    const salt = randomBytes(16);
    const good = await deriveKey("482913", salt, FAST);
    const bad = await deriveKey("000000", salt, FAST);
    const verifier = await seal(VERIFIER_MARKER, good);
    expect(await checkVerifier(verifier, good)).toBe(true);
    expect(await checkVerifier(verifier, bad)).toBe(false);
    await expect(open(verifier, bad)).rejects.toBeTruthy();
  });
});

function memoryStore(entries: OutboxEntry[]): OutboxStore & { entries: OutboxEntry[] } {
  const store = {
    entries: [...entries],
    async list() {
      return [...store.entries];
    },
    async update(entry: OutboxEntry) {
      store.entries = store.entries.map((item) => (item.op.op_id === entry.op.op_id ? entry : item));
    },
    async remove(opId: string) {
      store.entries = store.entries.filter((item) => item.op.op_id !== opId);
    },
  };
  return store;
}

function entry(label: string): OutboxEntry {
  return {
    op: buildCreateOperation("vital_signs", { id: crypto.randomUUID(), patient: "p1", pulse: 80 }),
    label,
    state: "pending",
    attempts: 0,
    createdAt: new Date().toISOString(),
  };
}

const answer = (ops: SyncOperation[], kinds: SyncResult["result"][]) => ({
  results: ops.map((op, index) => ({ op_id: op.op_id, entity: op.entity, id: op.id, result: kinds[index] }) as SyncResult),
});

describe("file de synchronisation", () => {
  it("construit une opération de création sans l'id dans les données", () => {
    const op = buildCreateOperation("patient", { id: "abc", first_name: "Awa" });
    expect(op).toMatchObject({ entity: "patient", action: "create", id: "abc", data: { first_name: "Awa" } });
    expect(op.data).not.toHaveProperty("id");
    expect(op.op_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("retire les opérations appliquées ou en double, conserve conflits et refus", async () => {
    const store = memoryStore([entry("a"), entry("b"), entry("c"), entry("d")]);
    const report = await flushOutbox(store, async (ops) => answer(ops, ["applied", "duplicate", "conflict", "rejected"]));
    expect(report).toEqual({ applied: 2, needsAttention: 2, retryLater: 0, networkError: false });
    expect(store.entries.map((item) => [item.label, item.state])).toEqual([
      ["c", "conflict"],
      ["d", "rejected"],
    ]);
  });

  it("laisse en attente les erreurs serveur et incrémente les tentatives", async () => {
    const store = memoryStore([entry("a")]);
    const report = await flushOutbox(store, async (ops) => answer(ops, ["error"]));
    expect(report.retryLater).toBe(1);
    expect(store.entries[0]).toMatchObject({ state: "pending", attempts: 1 });
  });

  it("s'arrête sans rien perdre si le réseau tombe", async () => {
    const store = memoryStore([entry("a"), entry("b")]);
    const report = await flushOutbox(store, async () => {
      throw new Error("offline");
    });
    expect(report).toMatchObject({ networkError: true, retryLater: 2, applied: 0 });
    expect(store.entries).toHaveLength(2);
    expect(store.entries.every((item) => item.state === "pending" && item.attempts === 0)).toBe(true);
  });

  it("envoie par lots dans l'ordre de saisie et ignore les entrées déjà en conflit", async () => {
    const blocked = { ...entry("bloquée"), state: "conflict" as const };
    const store = memoryStore([entry("1"), blocked, entry("2"), entry("3")]);
    const batches: string[][] = [];
    await flushOutbox(
      store,
      async (ops) => {
        batches.push(ops.map((op) => op.op_id));
        return answer(ops, ops.map(() => "applied"));
      },
      { batchSize: 2 },
    );
    expect(batches).toHaveLength(2);
    expect(batches.flat()).not.toContain(blocked.op.op_id);
    expect(store.entries.map((item) => item.label)).toEqual(["bloquée"]);
  });
});
