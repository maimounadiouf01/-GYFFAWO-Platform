/**
 * Chiffrement local (WebCrypto) des données conservées hors ligne.
 *
 * - Clé AES-GCM 256 bits dérivée d'un code PIN local par PBKDF2-SHA-256 (310 000 itérations).
 * - La clé n'est JAMAIS stockée : elle vit en mémoire pendant le déverrouillage.
 * - IV aléatoire de 96 bits par chiffrement.
 *
 * Limite : protège un terminal perdu ou volé VERROUILLÉ, pas un terminal compromis
 * pendant son utilisation (docs/04-hors-ligne-synchronisation.md §5).
 */

export const PBKDF2_ITERATIONS = 310_000;
export const VERIFIER_MARKER = "GYFFAWO_SECURE_VAULT_V1";

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

const buffer = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer as ArrayBuffer;

export function isValidPin(pin: string): boolean {
  return /^\d{6,12}$/.test(pin);
}

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export async function deriveKey(pin: string, salt: Uint8Array, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: buffer(salt), iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export interface Sealed {
  iv: string;
  payload: string;
}

export async function seal(value: unknown, key: CryptoKey): Promise<Sealed> {
  const iv = randomBytes(12);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: buffer(iv) },
    key,
    buffer(new TextEncoder().encode(JSON.stringify(value))),
  );
  return { iv: toBase64(iv), payload: toBase64(new Uint8Array(encrypted)) };
}

export async function open<T>(sealed: Sealed, key: CryptoKey): Promise<T> {
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: buffer(fromBase64(sealed.iv)) },
    key,
    buffer(fromBase64(sealed.payload)),
  );
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

/** Vérifie qu'une clé déchiffre le témoin (PIN correct). */
export async function checkVerifier(sealed: Sealed, key: CryptoKey): Promise<boolean> {
  try {
    return (await open<string>(sealed, key)) === VERIFIER_MARKER;
  } catch {
    return false;
  }
}
