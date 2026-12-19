/** Formatage des dates et valeurs (fr-FR) et conversions de formulaires. */

const pad = (value: number) => String(value).padStart(2, "0");

/** Date calendaire AAAA-MM-JJ sans décalage de fuseau. */
function parseDateOnly(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

const isDateOnly = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

function toDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  return isDateOnly(value) ? parseDateOnly(value) : new Date(value);
}

export function formatDate(value: string | Date | null | undefined, fallback = "—"): string {
  if (!value) return fallback;
  const date = toDate(value);
  return Number.isNaN(date.getTime())
    ? fallback
    : date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateLong(value: string | Date | null | undefined, fallback = "—"): string {
  if (!value) return fallback;
  const date = toDate(value);
  return Number.isNaN(date.getTime())
    ? fallback
    : date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export function formatDateTime(value: string | Date | null | undefined, fallback = "—"): string {
  if (!value) return fallback;
  const date = toDate(value);
  return Number.isNaN(date.getTime())
    ? fallback
    : date.toLocaleString("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatTime(value: string | Date | null | undefined): string {
  if (!value) return "";
  const date = toDate(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

/** « il y a 5 min », « il y a 2 j »… */
export function formatRelative(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (Number.isNaN(seconds)) return "";
  if (seconds < 60) return "à l'instant";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `il y a ${days} j`;
  return formatDate(value);
}

/**
 * Valeur pour un champ `datetime-local` à partir d'un horodatage ISO, en HEURE LOCALE.
 * (`toISOString().slice(0,16)` donnerait l'heure UTC : décalage d'affichage.)
 */
export function toDateTimeLocal(value: string | Date | null | undefined = new Date()): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Valeur d'un champ `datetime-local` (heure locale) → ISO 8601 UTC pour l'API. */
export function fromDateTimeLocal(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** AAAA-MM-JJ du jour, en heure locale. */
export function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Clé de jour AAAA-MM-JJ (heure locale) d'un horodatage. */
export function dayKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function initials(first?: string | null, last?: string | null): string {
  return `${first?.trim().charAt(0) ?? ""}${last?.trim().charAt(0) ?? ""}`.toUpperCase() || "?";
}

export function fullName(person: { first_name?: string; last_name?: string } | null | undefined): string {
  if (!person) return "";
  return [person.first_name, person.last_name].filter(Boolean).join(" ");
}

/** Âge en années révolues à partir d'une date de naissance. */
export function ageFrom(birthDate: string | null | undefined): number | null {
  if (!birthDate) return null;
  const birth = parseDateOnly(birthDate);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  if (today.getMonth() < birth.getMonth() || (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age;
}

/**
 * Âge gestationnel (SA + jours) calculé à partir de la date des dernières règles.
 * Arithmétique calendaire simple, à titre indicatif ; ne remplace pas l'évaluation clinique.
 */
export function gestationalAge(lmp: string | null | undefined, at: Date = new Date()): { weeks: number; days: number } | null {
  if (!lmp) return null;
  const start = parseDateOnly(lmp);
  const diff = Math.floor((at.getTime() - start.getTime()) / 86_400_000);
  if (diff < 0 || diff > 320) return null;
  return { weeks: Math.floor(diff / 7), days: diff % 7 };
}

/**
 * Terme estimé par la règle de Naegele (DDR + 280 jours), au format AAAA-MM-JJ.
 * Indicatif : n'est affiché que si aucun terme n'a été saisi par un soignant.
 */
export function estimatedDueDate(lmp: string | null | undefined): string | null {
  if (!lmp) return null;
  const date = parseDateOnly(lmp);
  date.setDate(date.getDate() + 280);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Nombre décimal d'un champ de formulaire (vide → null). */
export function numberOrNull(value: FormDataEntryValue | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(",", ".");
  if (text === "") return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

export function textOf(value: FormDataEntryValue | null | undefined): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

export function dateOrNull(value: FormDataEntryValue | null | undefined): string | null {
  const text = textOf(value);
  return text === "" ? null : text;
}

/** Date des dernières règles déduite du terme prévu (règle de Naegele : terme − 280 jours). */
export function lmpFromDueDate(dueDate: string | null | undefined): string | null {
  if (!dueDate) return null;
  const due = parseDateOnly(dueDate);
  if (Number.isNaN(due.getTime())) return null;
  const lmp = new Date(due.getFullYear(), due.getMonth(), due.getDate() - 280);
  return `${lmp.getFullYear()}-${String(lmp.getMonth() + 1).padStart(2, "0")}-${String(lmp.getDate()).padStart(2, "0")}`;
}
