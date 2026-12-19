/**
 * État de connexion et fonctionnement hors ligne.
 *
 * Ce qui est RÉELLEMENT pris en charge hors ligne (rien d'autre) :
 * - détection de la perte / du retour de connexion (événements navigateur + échec des requêtes
 *   + sonde périodique `GET /health/` tant que le serveur est injoignable) ;
 * - avec le coffre déverrouillé : enregistrement chiffré des CRÉATIONS de données du dossier
 *   (entités synchronisables) dans une file, envoyée au retour du réseau par `POST /sync/push/` ;
 * - avec le coffre déverrouillé : consultation de la dernière copie chiffrée d'un dossier
 *   ou de la liste des patientes déjà ouverts sur cet appareil.
 * Non pris en charge hors ligne : modifications, validations, téléexpertise, rendez-vous,
 * documents, administration (actions en ligne, cf. docs/04 §3).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../api/endpoints";
import { isApiError, renewAccessToken, setNetworkListener } from "../api/client";
import { useQuery, type QueryState } from "../api/hooks";
import type { SyncEntity } from "../api/types";
import { onSessionEnd, useAuth } from "../auth/AuthContext";
import { canWriteRecords } from "../lib/roles";
import { buildCreateOperation, flushOutbox, type FlushReport } from "./outbox";
import { vault, type OutboxEntry, type VaultStatus } from "./vault";

const AUTO_LOCK_MS = 5 * 60 * 1000;
const PROBE_INTERVAL_MS = 20_000;

interface OfflineValue {
  online: boolean;
  vaultStatus: VaultStatus;
  pendingCount: number;
  entries: OutboxEntry[];
  syncing: boolean;
  lastReport: (FlushReport & { at: string }) | null;
  /** Le profil peut-il utiliser la saisie hors ligne ? */
  supported: boolean;
  createVault: (pin: string) => Promise<void>;
  unlock: (pin: string) => Promise<void>;
  lock: () => void;
  wipe: () => Promise<void>;
  sync: () => Promise<void>;
  retry: (entry: OutboxEntry) => Promise<void>;
  discard: (entry: OutboxEntry) => Promise<void>;
  saveClinical: <T>(
    entity: SyncEntity,
    label: string,
    body: { id: string } & Record<string, unknown>,
    restCreate: () => Promise<T>,
  ) => Promise<{ queued: false; data: T } | { queued: true }>;
  cachedRead: <T>(key: string, fetcher: () => Promise<T>) => Promise<{ data: T; savedAt: string | null }>;
}

const OfflineContext = createContext<OfflineValue | null>(null);

export function OfflineProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [browserOnline, setBrowserOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [reachable, setReachable] = useState(true);
  const [vaultStatus, setVaultStatus] = useState<VaultStatus>("none");
  const [pendingCount, setPendingCount] = useState(0);
  const [entries, setEntries] = useState<OutboxEntry[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastReport, setLastReport] = useState<OfflineValue["lastReport"]>(null);
  const online = browserOnline && reachable;
  const supported = Boolean(user && canWriteRecords(user.role));
  const syncingRef = useRef(false);

  const refreshVault = useCallback(async () => {
    if (!user) {
      setVaultStatus("none");
      return;
    }
    setVaultStatus(await vault.status(user.id, user.structure_id));
    setPendingCount(await vault.outbox.count());
    setEntries(vault.unlocked ? await vault.outbox.list().catch(() => []) : []);
  }, [user]);

  // Événements navigateur + résultat réseau de chaque requête API.
  useEffect(() => {
    const up = () => setBrowserOnline(true);
    const down = () => setBrowserOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    setNetworkListener(setReachable);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      setNetworkListener(() => {});
    };
  }, []);

  // Sonde : tant que le serveur est injoignable, vérifier périodiquement son retour.
  useEffect(() => {
    if (reachable || !browserOnline) return;
    const timer = setInterval(() => {
      api.health.live().catch(() => {});
    }, PROBE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [reachable, browserOnline]);

  useEffect(() => {
    void refreshVault();
  }, [refreshVault]);

  // Fin de session : verrouillage ; effacement complet si aucune saisie n'attend l'envoi.
  useEffect(
    () =>
      onSessionEnd(async () => {
        const pending = await vault.outbox.count();
        if (pending === 0) await vault.wipe();
        else vault.lock();
        setVaultStatus("none");
        setEntries([]);
      }),
    [],
  );

  // Verrouillage automatique après inactivité.
  useEffect(() => {
    if (vaultStatus !== "unlocked") return;
    let timer = setTimeout(() => lockNow(), AUTO_LOCK_MS);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => lockNow(), AUTO_LOCK_MS);
    };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((name) => window.addEventListener(name, reset, { passive: true }));
    function lockNow() {
      vault.lock();
      setVaultStatus("locked");
      setEntries([]);
    }
    return () => {
      clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, reset));
    };
  }, [vaultStatus]);

  const sync = useCallback(async () => {
    if (!user || !vault.unlocked || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      await renewAccessToken();
      const deviceId = await vault.deviceId();
      const report = await flushOutbox(vault.outbox, (operations) => api.sync.push(operations, deviceId), {
        isNetworkError: (error) => isApiError(error) && error.isNetwork,
      });
      setLastReport({ ...report, at: new Date().toISOString() });
    } finally {
      syncingRef.current = false;
      setSyncing(false);
      await refreshVault();
    }
  }, [user, refreshVault]);

  // Retour du réseau : envoi automatique de la file.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && vault.unlocked) void sync();
    wasOnline.current = online;
  }, [online, sync]);

  const value = useMemo<OfflineValue>(
    () => ({
      online,
      vaultStatus,
      pendingCount,
      entries,
      syncing,
      lastReport,
      supported,
      async createVault(pin) {
        if (!user) return;
        await vault.create(pin, user.id, user.structure_id);
        await refreshVault();
      },
      async unlock(pin) {
        if (!user) return;
        try {
          await vault.unlock(pin, user.id, user.structure_id);
        } finally {
          await refreshVault();
        }
        if (online) void sync();
      },
      lock() {
        vault.lock();
        void refreshVault();
      },
      async wipe() {
        await vault.wipe();
        await refreshVault();
      },
      sync,
      async retry(entry) {
        await vault.outbox.update({ ...entry, state: "pending", message: undefined });
        await refreshVault();
        if (online) await sync();
      },
      async discard(entry) {
        await vault.outbox.remove(entry.op.op_id);
        await refreshVault();
      },
      async saveClinical(entity, label, body, restCreate) {
        if (online) {
          try {
            return { queued: false as const, data: await restCreate() };
          } catch (error) {
            if (!(isApiError(error) && error.isNetwork)) throw error;
          }
        }
        if (!vault.unlocked) {
          throw new Error(
            "Connexion indisponible. Déverrouillez le coffre hors ligne (bouton « Hors ligne » en haut) pour enregistrer cette saisie sur l'appareil, ou réessayez plus tard.",
          );
        }
        await vault.outbox.add({
          op: buildCreateOperation(entity, body),
          label,
          state: "pending",
          attempts: 0,
          createdAt: new Date().toISOString(),
        });
        await refreshVault();
        return { queued: true as const };
      },
      async cachedRead(key, fetcher) {
        try {
          const data = await fetcher();
          if (vault.unlocked && user) void vault.cache.put(`${user.id}:${key}`, data).catch(() => {});
          return { data, savedAt: null };
        } catch (error) {
          if (isApiError(error) && error.isNetwork && vault.unlocked && user) {
            const cached = await vault.cache.get<Awaited<ReturnType<typeof fetcher>>>(`${user.id}:${key}`).catch(() => null);
            if (cached) return { data: cached.data, savedAt: cached.savedAt };
          }
          throw error;
        }
      },
    }),
    [online, vaultStatus, pendingCount, entries, syncing, lastReport, supported, user, refreshVault, sync],
  );

  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>;
}

export function useOffline(): OfflineValue {
  const value = useContext(OfflineContext);
  if (!value) throw new Error("useOffline doit être utilisé dans <OfflineProvider>.");
  return value;
}

/**
 * Lecture avec repli sur la copie locale chiffrée (si le coffre est déverrouillé).
 * `savedAt` est renseigné quand les données affichées proviennent de l'appareil.
 */
export function useCachedQuery<T>(
  key: string,
  fetcher: () => Promise<T>,
  deps: unknown[],
  options: { tags?: string[]; enabled?: boolean } = {},
): QueryState<T> & { savedAt: string | null } {
  const { cachedRead } = useOffline();
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const query = useQuery(
    async () => {
      const result = await cachedRead(key, fetcher);
      setSavedAt(result.savedAt);
      return result.data;
    },
    [key, ...deps],
    options,
  );
  return { ...query, savedAt };
}
