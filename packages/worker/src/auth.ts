import type { Env, PlayerRow } from "./env";
import { HttpError, b64url, sha256Hex, timingSafeEqual, unb64url } from "./util";

const enc = new TextEncoder();
const hmacKey = (secret: string) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
export const SESSION_DAYS = 30;

export interface TokenPayload { pid: string; iat: number; exp: number; v: 1 }

export async function signToken(env: Pick<Env, "SESSION_SECRET">, pid: string, now = Date.now()): Promise<string> {
  if (!env.SESSION_SECRET) throw new HttpError(500, "SERVER_MISCONFIGURED", "SESSION_SECRET is not set.");
  const payload: TokenPayload = { pid, iat: now, exp: now + SESSION_DAYS * 86400_000, v: 1 };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(env.SESSION_SECRET), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

/** Returns the payload of a valid, unexpired token, or null. */
export async function verifyToken(env: Pick<Env, "SESSION_SECRET">, token: string, now = Date.now()): Promise<TokenPayload | null> {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(env.SESSION_SECRET), unb64url(sig), enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64url(body))) as TokenPayload;
    if (p.v !== 1 || typeof p.pid !== "string" || p.exp <= now) return null;
    return p;
  } catch { return null; }
}

export async function playerFromToken(env: Env, token: string | null | undefined): Promise<PlayerRow | null> {
  if (!token) return null;
  const p = await verifyToken(env, token);
  if (!p) return null;
  const row = await env.DB.prepare("SELECT * FROM players WHERE id = ?").bind(p.pid).first<PlayerRow>();
  return row && !row.disabled ? row : null;
}

export async function requirePlayer(env: Env, req: Request): Promise<PlayerRow> {
  const h = req.headers.get("Authorization");
  const token = h?.startsWith("Bearer ") ? h.slice(7) : null;
  const p = await playerFromToken(env, token);
  if (!p) throw new HttpError(401, "UNAUTHENTICATED", "Sign in again.");
  return p;
}
/** Admin routes read the role from D1 on every call, so demotion takes effect immediately. */
export async function requireAdmin(env: Env, req: Request): Promise<PlayerRow> {
  const p = await requirePlayer(env, req);
  if (p.role !== "admin") throw new HttpError(403, "FORBIDDEN", "Administrators only.");
  return p;
}

export const hashKey = (normalisedKey: string): Promise<string> => sha256Hex(normalisedKey);
export const verifyKeyHash = (a: string, b: string): boolean => timingSafeEqual(a, b);
export const canHost = (p: Pick<PlayerRow, "role" | "can_host">, policy: string): boolean => policy === "anyone" || p.role === "admin" || (policy === "allowlist" && !!p.can_host);
