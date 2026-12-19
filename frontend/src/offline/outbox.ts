/**
 * Moteur d'envoi de la file d'opérations hors ligne vers `POST /sync/push/`.
 *
 * Indépendant du stockage et du réseau (injectés) pour être testé unitairement.
 * Règles (docs/04-hors-ligne-synchronisation.md) :
 * - envoi dans l'ordre de saisie, par lots de `batchSize` (100 max côté serveur) ;
 * - `applied` / `duplicate` → retirée de la file (idempotence par op_id et id client) ;
 * - `conflict` / `rejected` / `forbidden` / `not_found` → conservée, à traiter par l'utilisateur ;
 * - `error` ou réseau indisponible → conservée en attente, nouvel essai plus tard ;
 * - jamais d'écrasement automatique d'une donnée clinique.
 */
import type { SyncEntity, SyncOperation, SyncResult } from "../api/types";
import type { OutboxEntry } from "./vault";

export interface OutboxStore {
  list(): Promise<OutboxEntry[]>;
  update(entry: OutboxEntry): Promise<void>;
  remove(opId: string): Promise<void>;
}

export type PushFn = (operations: SyncOperation[]) => Promise<{ results: SyncResult[] }>;

export interface FlushReport {
  applied: number;
  needsAttention: number;
  retryLater: number;
  networkError: boolean;
}

export function buildCreateOperation(entity: SyncEntity, body: { id: string } & Record<string, unknown>): SyncOperation {
  const { id, ...data } = body;
  return {
    op_id: crypto.randomUUID(),
    entity,
    action: "create",
    id,
    data,
    client_timestamp: new Date().toISOString(),
  };
}

function describe(result: SyncResult): string {
  if (result.result === "conflict") return result.detail ?? "Conflit : la donnée a été modifiée sur le serveur.";
  if (result.result === "forbidden") return "Action refusée pour votre profil ou ce dossier.";
  if (result.result === "not_found") return "Dossier introuvable ou hors de votre périmètre.";
  const fields = result.errors
    ? Object.entries(result.errors)
        .map(([field, messages]) => `${field} : ${(Array.isArray(messages) ? messages : [messages]).join(" ")}`)
        .join(" · ")
    : "";
  return fields || result.detail || "Données refusées par le serveur.";
}

export async function flushOutbox(
  store: OutboxStore,
  push: PushFn,
  options: { batchSize?: number; isNetworkError?: (error: unknown) => boolean } = {},
): Promise<FlushReport> {
  const batchSize = Math.min(options.batchSize ?? 100, 100);
  const isNetworkError = options.isNetworkError ?? (() => true);
  const report: FlushReport = { applied: 0, needsAttention: 0, retryLater: 0, networkError: false };

  const pending = (await store.list()).filter((entry) => entry.state === "pending");
  for (let start = 0; start < pending.length; start += batchSize) {
    const batch = pending.slice(start, start + batchSize);
    let results: SyncResult[];
    try {
      results = (await push(batch.map((entry) => entry.op))).results;
    } catch (error) {
      if (isNetworkError(error)) {
        report.networkError = true;
        report.retryLater += pending.length - start;
        return report;
      }
      // Lot refusé en bloc (ex. 400) : chaque opération est signalée à l'utilisateur.
      for (const entry of batch) {
        await store.update({
          ...entry,
          state: "rejected",
          attempts: entry.attempts + 1,
          message: error instanceof Error ? error.message : "Envoi refusé par le serveur.",
        });
        report.needsAttention += 1;
      }
      continue;
    }

    const byOp = new Map(results.map((result) => [result.op_id, result]));
    for (const entry of batch) {
      const result = byOp.get(entry.op.op_id);
      if (!result || result.result === "error") {
        await store.update({ ...entry, attempts: entry.attempts + 1 });
        report.retryLater += 1;
      } else if (result.result === "applied" || result.result === "duplicate") {
        await store.remove(entry.op.op_id);
        report.applied += 1;
      } else {
        await store.update({
          ...entry,
          state: result.result === "conflict" ? "conflict" : "rejected",
          attempts: entry.attempts + 1,
          message: describe(result),
        });
        report.needsAttention += 1;
      }
    }
  }
  return report;
}
