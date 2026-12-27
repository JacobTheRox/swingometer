/** Crockford base32 (no I, L, O, U) for invite keys, account keys and reset codes. */
export const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 32 symbols, no look-alikes, for game codes (6 characters). */
export const GAME_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const enc = new TextEncoder();

export function randomChars(alphabet: string, n: number): string {
  if (alphabet.length !== 32) throw new Error("alphabet must have 32 symbols");
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = "";
  for (let i = 0; i < n; i++) s += alphabet[b[i] & 31];
  return s;
}
export const randomHex = (nBytes: number): string => toHex(crypto.getRandomValues(new Uint8Array(nBytes)));
export const toHex = (b: ArrayBuffer | Uint8Array): string => [...new Uint8Array(b instanceof Uint8Array ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export async function sha256Hex(s: string): Promise<string> { return toHex(await crypto.subtle.digest("SHA-256", enc.encode(s))); }

/** Constant-time string comparison (lengths are not secret here: both are fixed-length hex digests). */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** Normalise a typed key: upper case, drop separators, apply Crockford's look-alike rules. */
export const normaliseKey = (s: string): string => s.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
export const groupKey = (s: string, size = 5): string => s.match(new RegExp(`.{1,${size}}`, "g"))!.join("-");

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unb64url(s: string): Uint8Array {
  const p = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(p);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string, public extra: Record<string, unknown> = {}) { super(message ?? code); }
}

export function corsHeaders(env: { ALLOWED_ORIGIN: string }, origin: string | null): Record<string, string> {
  const allowed = env.ALLOWED_ORIGIN.split(",").map((x) => x.trim());
  const h: Record<string, string> = { Vary: "Origin", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Max-Age": "86400" };
  if (origin && allowed.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
export const originAllowed = (env: { ALLOWED_ORIGIN: string }, origin: string | null): boolean => !!origin && env.ALLOWED_ORIGIN.split(",").map((x) => x.trim()).includes(origin);

export const MAX_BODY = 64 * 1024;
export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY) throw new HttpError(413, "BODY_TOO_LARGE");
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "BODY_TOO_LARGE");
  try { const v = JSON.parse(text || "{}"); if (typeof v !== "object" || v === null || Array.isArray(v)) throw 0; return v as T; } catch { throw new HttpError(400, "BAD_JSON", "The request body must be a JSON object."); }
}
export const str = (v: unknown, name: string, max = 200): string => {
  if (typeof v !== "string" || v.length === 0 || v.length > max) throw new HttpError(400, "BAD_REQUEST", `${name} is required.`);
  return v;
};
