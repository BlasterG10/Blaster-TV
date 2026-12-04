import type { MediaItem } from "./types";

export const CONTENT_RATINGS = ["G", "PG", "PG-13", "TV-14", "R", "NC-17", "TV-MA", "Adult", "Unrated"] as const;
export type ContentRating = (typeof CONTENT_RATINGS)[number];
export type ParentalLimit = Exclude<ContentRating, "Adult" | "Unrated">;

const LEVEL: Record<ContentRating, number> = {
  G: 0,
  PG: 1,
  "PG-13": 2,
  "TV-14": 3,
  R: 4,
  "NC-17": 5,
  "TV-MA": 5,
  Adult: 6,
  Unrated: -1,
};

export function isAdultLabel(...values: Array<string | undefined>): boolean {
  return /\b(adult|adults|adultos|xxx|porn|porno|erotic|erotica|erotismo)\b|18\s*\+|(?:^|\W)18(?:\W|$)/i.test(values.filter(Boolean).join(" "));
}

export function classifyContent(...values: Array<string | undefined>): ContentRating {
  const text = values.filter(Boolean).join(" ").toUpperCase().replace(/_/g, "-");
  if (isAdultLabel(...values)) return "Adult";
  if (/NC\s*-?\s*17/.test(text)) return "NC-17";
  if (/TV\s*-?\s*MA|\bRATED\s*R\b|\bMPAA\s*R\b/.test(text)) return /TV\s*-?\s*MA/.test(text) ? "TV-MA" : "R";
  if (/(?:^|\W)R(?:$|\W)|\b(?:16|15)\s*\+(?!\w)/.test(text)) return "R";
  if (/TV\s*-?\s*14|\b14\s*\+(?!\w)/.test(text)) return "TV-14";
  if (/PG\s*-?\s*13|\b13\s*\+(?!\w)/.test(text)) return "PG-13";
  if (/(?:^|\W)PG(?:$|\W)|\b12\s*\+(?!\w)/.test(text)) return "PG";
  if (/(?:^|\W)G(?:$|\W)|TV\s*-?\s*Y|\bALL\s*AGES\b|\bKIDS\b|\bINFANTIL(?:ES)?\b/.test(text)) return "G";
  return "Unrated";
}

export interface ParentalPolicy {
  parentalEnabled: boolean;
  parentalMaxRating: ParentalLimit;
  blockAdultContent: boolean;
  blockUnratedContent: boolean;
}

export function contentRating(item: Pick<MediaItem, "title" | "group" | "contentRating">): ContentRating {
  return item.contentRating ?? classifyContent(item.title, item.group);
}

export function adultLast<T extends Pick<MediaItem, "title" | "group" | "contentRating">>(items: T[], groupName: (item: T) => string | undefined = (item) => item.group): T[] {
  return items.sort((a, b) => Number(contentRating(a) === "Adult" || isAdultLabel(a.title, groupName(a))) - Number(contentRating(b) === "Adult" || isAdultLabel(b.title, groupName(b))));
}

export function isParentalBlock(item: Pick<MediaItem, "title" | "group" | "contentRating">, policy: ParentalPolicy): boolean {
  if (!policy.parentalEnabled) return false;
  const rating = contentRating(item);
  if (rating === "Adult") return policy.blockAdultContent;
  if (rating === "Unrated") return policy.blockUnratedContent;
  return LEVEL[rating] > LEVEL[policy.parentalMaxRating];
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

async function derivePin(pin: string, salt: Uint8Array): Promise<Uint8Array> {
  if (!globalThis.crypto?.subtle) throw new Error("Este dispositivo no ofrece almacenamiento seguro para el PIN.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new Uint8Array(salt).buffer as ArrayBuffer, iterations: 120_000, hash: "SHA-256" }, key, 256));
}

export async function hashParentalPin(pin: string): Promise<string> {
  if (!/^\d{4,8}$/.test(pin)) throw new Error("El PIN debe tener entre 4 y 8 dígitos.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `v1:${toBase64(salt)}:${toBase64(await derivePin(pin, salt))}`;
}

export async function verifyParentalPin(pin: string, encoded: string): Promise<boolean> {
  const [version, saltText, expectedText] = encoded.split(":");
  if (version !== "v1" || !saltText || !expectedText) return false;
  const actual = await derivePin(pin, fromBase64(saltText));
  const expected = fromBase64(expectedText);
  return actual.length === expected.length && actual.every((v, i) => v === expected[i]);
}
