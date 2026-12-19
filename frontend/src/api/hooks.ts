/**
 * Accès aux données côté composants.
 *
 * - `useQuery` : chargement, erreur, rechargement, données conservées pendant le
 *   rafraîchissement (pas de clignotement), abonnement à des « étiquettes ».
 * - `invalidate(tag)` : après une création / modification, recharge toutes les vues
 *   abonnées à l'étiquette (cohérence du dossier entre ses sections).
 * - `useAction` : exécution d'une mutation avec état occupé, message et erreurs par champ.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, errorMessage, type FieldErrors } from "./client";

type Listener = (tag: string) => void;
const listeners = new Set<Listener>();

/** Recharge les requêtes abonnées à l'une des étiquettes (préfixe accepté avec `*`). */
export function invalidate(...tags: string[]) {
  for (const tag of tags) listeners.forEach((listener) => listener(tag));
}

function matches(subscribed: string[], tag: string): boolean {
  return subscribed.some((item) =>
    tag.endsWith("*") ? item.startsWith(tag.slice(0, -1)) : item === tag,
  );
}

export interface QueryState<T> {
  data: T | undefined;
  error: ApiError | Error | undefined;
  loading: boolean;
  /** Rechargement en cours alors que des données sont déjà affichées. */
  refreshing: boolean;
  reload: () => void;
  setData: (updater: (current: T | undefined) => T | undefined) => void;
}

export function useQuery<T>(
  load: () => Promise<T>,
  deps: unknown[],
  options: { tags?: string[]; enabled?: boolean; keepPrevious?: boolean } = {},
): QueryState<T> {
  const { tags = [], enabled = true, keepPrevious = true } = options;
  const [data, setDataState] = useState<T>();
  const [error, setError] = useState<ApiError | Error>();
  const [loading, setLoading] = useState(enabled);
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const tagKey = tags.join("|");

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(undefined);
    if (!keepPrevious) setDataState(undefined);
    loadRef.current().then(
      (result) => {
        if (!active) return;
        setDataState(result);
        setLoading(false);
      },
      (caught: unknown) => {
        if (!active) return;
        setError(caught instanceof Error ? caught : new Error(errorMessage(caught)));
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt, enabled]);

  useEffect(() => {
    if (!tagKey) return;
    const subscribed = tagKey.split("|");
    const listener: Listener = (tag) => {
      if (matches(subscribed, tag)) setAttempt((value) => value + 1);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [tagKey]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const setData = useCallback(
    (updater: (current: T | undefined) => T | undefined) => setDataState((current) => updater(current)),
    [],
  );

  return {
    data,
    error,
    loading: loading && data === undefined,
    refreshing: loading && data !== undefined,
    reload,
    setData,
  };
}

export interface ActionState<A extends unknown[], R> {
  run: (...args: A) => Promise<R | undefined>;
  busy: boolean;
  error: string;
  fieldErrors: FieldErrors;
  reset: () => void;
}

/**
 * Mutation : renvoie `undefined` en cas d'échec (l'erreur est exposée dans `error`),
 * pour que l'appelant n'ait pas à gérer d'exception.
 */
export function useAction<A extends unknown[], R>(
  action: (...args: A) => Promise<R>,
  options: { onSuccess?: (result: R) => void; invalidates?: string[] } = {},
): ActionState<A, R> {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const mounted = useRef(true);
  const actionRef = useRef(action);
  actionRef.current = action;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async (...args: A) => {
    setBusy(true);
    setError("");
    setFieldErrors({});
    try {
      const result = await actionRef.current(...args);
      if (optionsRef.current.invalidates?.length) invalidate(...optionsRef.current.invalidates);
      optionsRef.current.onSuccess?.(result);
      return result;
    } catch (caught) {
      if (mounted.current) {
        setError(errorMessage(caught));
        setFieldErrors(caught instanceof ApiError ? caught.fieldErrors : {});
      }
      return undefined;
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, []);

  const reset = useCallback(() => {
    setError("");
    setFieldErrors({});
  }, []);

  return { run, busy, error, fieldErrors, reset };
}

/** Valeur retardée (recherche à la frappe sans appel API à chaque touche). */
export function useDebounced<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * Actualisation périodique (pas de canal temps réel côté serveur) : appelle `tick`
 * toutes les `ms` millisecondes, uniquement quand l'onglet est visible, et une fois
 * au retour sur l'onglet.
 */
export function usePolling(tick: () => void, ms: number, enabled = true) {
  const tickRef = useRef(tick);
  tickRef.current = tick;
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") tickRef.current();
    }, ms);
    const onVisible = () => {
      if (document.visibilityState === "visible") tickRef.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ms, enabled]);
}
