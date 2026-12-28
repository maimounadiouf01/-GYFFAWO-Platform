/**
 * Client HTTP unique de GYFFAWO.
 *
 * - Jeton d'accès conservé en MÉMOIRE uniquement (jamais localStorage/sessionStorage).
 * - Jeton de renouvellement : cookie HttpOnly posé par le serveur (chemin /api/v1/auth/).
 * - Sur un 401, un seul renouvellement mutualisé, puis rejeu de la requête.
 * - Erreurs normalisées ({code, detail, errors}) en `ApiError`.
 * - Délai maximal par requête, pour les réseaux instables.
 */
import type { LoginResponse, RefreshResponse } from "./types";

export const API_BASE = (import.meta.env.VITE_API_URL ?? "/api/v1").replace(/\/+$/, "");

const DEFAULT_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 120_000;
const PUBLIC_PATHS = new Set(["/auth/login/", "/auth/refresh/", "/auth/register/"]);

type Method = "GET" | "POST" | "PATCH" | "DELETE";
export type Query = Record<string, string | number | boolean | null | undefined>;

export type FieldErrors = Record<string, string[]>;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public fieldErrors: FieldErrors = {},
    public payload?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Erreur réseau (serveur injoignable, délai dépassé, hors ligne). */
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;

/** Message lisible pour l'utilisateur, quel que soit le type d'erreur. */
export function errorMessage(error: unknown, fallback = "Une erreur est survenue. Réessayez."): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

// --- État de session (module) ------------------------------------------

let accessToken: string | null = null;
let renewing: Promise<boolean> | null = null;
let onSessionExpired: () => void = () => {};
let networkListener: (online: boolean) => void = () => {};

export function setSessionExpiredHandler(handler: () => void) {
  onSessionExpired = handler;
}

/** Reçoit le succès/échec réseau de chaque requête (bandeau de connexion). */
export function setNetworkListener(listener: (reachable: boolean) => void) {
  networkListener = listener;
}

export function hasAccessToken(): boolean {
  return accessToken !== null;
}

export function clearSession() {
  accessToken = null;
}

// --- Construction des requêtes -----------------------------------------

export function buildQuery(query?: Query): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

const STATUS_MESSAGES: Record<number, string> = {
  400: "Les informations fournies sont invalides.",
  401: "Session expirée ou identifiants invalides.",
  403: "Cette action n'est pas autorisée pour votre profil.",
  404: "Élément introuvable ou hors de votre périmètre.",
  409: "Conflit avec les données enregistrées : actualisez puis réessayez.",
  413: "Fichier trop volumineux.",
  423: "Cet élément est verrouillé et ne peut plus être modifié.",
  429: "Trop de tentatives. Patientez avant de réessayer.",
  500: "Erreur du serveur. Réessayez plus tard.",
  502: "Service momentanément indisponible.",
  503: "Service temporairement indisponible.",
  504: "Le serveur ne répond pas. Réessayez.",
};

const CODE_MESSAGES: Record<string, string> = {
  conflict: "Ces données ont été modifiées entre-temps par quelqu'un d'autre. Actualisez puis refaites votre modification.",
  invalid_state: "Cette action n'est pas possible dans l'état actuel de l'élément.",
  locked: "Cet élément est verrouillé et ne peut plus être modifié.",
  record_not_linked: "Aucun dossier médical n'est encore relié à votre compte.",
  id_conflict: "Identifiant déjà utilisé. Réessayez.",
};

/** Libellés français des champs pour les messages de validation. */
const FIELD_LABELS: Record<string, string> = {
  non_field_errors: "",
  email: "E-mail",
  password: "Mot de passe",
  new_password: "Nouveau mot de passe",
  current_password: "Mot de passe actuel",
  first_name: "Prénom",
  last_name: "Nom",
  record_number: "N° de dossier",
  structure_id: "Structure",
  structure: "Structure",
  patient: "Patiente",
  justification: "Justification",
  duration_minutes: "Durée",
  reason: "Motif",
  question: "Question",
  code: "Code",
  version: "Version",
  file: "Fichier",
  to_structure: "Structure d'accueil",
  requested_start: "Créneau",
  scheduled_start: "Créneau",
  consent: "Consentement",
};

export async function parseError(response: Response): Promise<ApiError> {
  const data = (await response.json().catch(() => null)) as
    | { code?: string; detail?: unknown; errors?: unknown; retry_after?: number }
    | null;

  const fieldErrors: FieldErrors = {};
  if (data?.errors && typeof data.errors === "object" && !Array.isArray(data.errors)) {
    for (const [field, value] of Object.entries(data.errors as Record<string, unknown>)) {
      const list = Array.isArray(value) ? value : [value];
      fieldErrors[field] = list.map((item) =>
        typeof item === "string" ? item : JSON.stringify(item),
      );
    }
  }

  const detail = typeof data?.detail === "string" ? data.detail : "";
  // Un conflit de version a un message dédié ; sinon le détail précis du serveur prime.
  let message =
    (data?.code === "conflict" && CODE_MESSAGES.conflict) ||
    (detail && data?.code !== "validation_error" ? detail : "") ||
    (data?.code && CODE_MESSAGES[data.code]) ||
    STATUS_MESSAGES[response.status] ||
    "Une erreur est survenue. Réessayez.";

  const fieldSummary = Object.entries(fieldErrors)
    .map(([field, errors]) => {
      const label = FIELD_LABELS[field] ?? field;
      return label ? `${label} : ${errors.join(" ")}` : errors.join(" ");
    })
    .join(" · ");
  if (fieldSummary && response.status === 400) message = fieldSummary;
  if (response.status === 429 && data?.retry_after) {
    message = `Trop de tentatives. Réessayez dans ${Math.ceil(data.retry_after)} secondes.`;
  }

  return new ApiError(response.status, message, data?.code, fieldErrors, data);
}

interface SendOptions {
  method?: Method;
  body?: unknown;
  timeoutMs?: number;
}

async function send(path: string, { method, body, timeoutMs }: SendOptions = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  const bare = path.split("?")[0];
  if (accessToken && !PUBLIC_PATHS.has(bare)) headers.Authorization = `Bearer ${accessToken}`;

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      credentials: "include",
      headers,
      signal: controller.signal,
      ...(body !== undefined ? { body: isForm ? (body as FormData) : JSON.stringify(body) } : {}),
    });
    networkListener(true);
    return response;
  } catch (error) {
    networkListener(false);
    const aborted = (error as Error)?.name === "AbortError";
    throw new ApiError(
      0,
      aborted
        ? "Le serveur met trop de temps à répondre. Vérifiez votre connexion puis réessayez."
        : "Serveur injoignable. Vérifiez votre connexion puis réessayez.",
      aborted ? "timeout" : "network",
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Renouvelle le jeton d'accès via le cookie (appels concurrents mutualisés). */
export function renewAccessToken(): Promise<boolean> {
  if (renewing) return renewing;
  renewing = (async () => {
    const response = await send("/auth/refresh/", { method: "POST", body: {} });
    if (!response.ok) return false;
    const data = (await response.json()) as RefreshResponse;
    if (!data.access) return false;
    accessToken = data.access;
    return true;
  })()
    .catch(() => false)
    .finally(() => {
      renewing = null;
    });
  return renewing;
}

async function authorizedSend(path: string, options: SendOptions): Promise<Response> {
  let response = await send(path, options);
  const bare = path.split("?")[0];
  if (response.status === 401 && !PUBLIC_PATHS.has(bare)) {
    const renewed = accessToken !== null && (await renewAccessToken());
    if (renewed) response = await send(path, options);
    if (response.status === 401) {
      accessToken = null;
      onSessionExpired();
    }
  }
  return response;
}

export async function request<T>(path: string, options: SendOptions = {}): Promise<T> {
  const response = await authorizedSend(path, options);
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const http = {
  get: <T>(path: string, query?: Query) => request<T>(`${path}${buildQuery(query)}`),
  post: <T>(path: string, body: unknown = {}) => request<T>(path, { method: "POST", body }),
  patch: <T>(path: string, body: unknown) => request<T>(path, { method: "PATCH", body }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  upload: <T>(path: string, form: FormData) =>
    request<T>(path, { method: "POST", body: form, timeoutMs: UPLOAD_TIMEOUT_MS }),
};

/** Téléchargement authentifié d'un fichier (aucune URL publique, aucun cache). */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const response = await authorizedSend(path, { timeoutMs: UPLOAD_TIMEOUT_MS });
  if (!response.ok) throw await parseError(response);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- Session -------------------------------------------------------------

export async function login(email: string, password: string) {
  accessToken = null;
  const result = await request<LoginResponse>("/auth/login/", {
    method: "POST",
    body: { email, password },
  });
  accessToken = result.access;
  return result.user;
}

export async function logout(): Promise<void> {
  try {
    await request<void>("/auth/logout/", { method: "POST", body: {} });
  } finally {
    accessToken = null;
  }
}
