import type { Env, PlayerRow } from "./env";

export const LIVE = ["lobby", "campaign", "manifesto"] as const;
export const isLive = (s: string): boolean => (LIVE as readonly string[]).includes(s);

export const getSetting = async (db: D1Database, key: string, fallback = ""): Promise<string> =>
  (await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>())?.value ?? fallback;

export const auditStmt = (db: D1Database, actor: string, action: string, target: string | null, details: unknown = null): D1PreparedStatement =>
  db.prepare("INSERT INTO audit_log (ts, actor, action, target, details) VALUES (?, ?, ?, ?, ?)").bind(Date.now(), actor, action, target, details === null ? null : JSON.stringify(details));

export const getPlayerByName = (db: D1Database, username: string) => db.prepare("SELECT * FROM players WHERE username = ?").bind(username).first<PlayerRow>();
export const getPlayerById = (db: D1Database, id: string) => db.prepare("SELECT * FROM players WHERE id = ?").bind(id).first<PlayerRow>();
export const liveGameOf = async (db: D1Database, pid: string): Promise<string | null> =>
  (await db.prepare("SELECT game_code FROM active_membership WHERE player_id = ?").bind(pid).first<{ game_code: string }>())?.game_code ?? null;

/** One live game per account: insert the membership row, or report the game the player is already in. */
export async function claimMembership(db: D1Database, pid: string, code: string): Promise<{ ok: true } | { ok: false; other: string }> {
  await db.prepare("INSERT INTO active_membership (player_id, game_code, since) VALUES (?, ?, ?) ON CONFLICT(player_id) DO NOTHING").bind(pid, code, Date.now()).run();
  const now = await liveGameOf(db, pid);
  return now === code ? { ok: true } : { ok: false, other: now ?? "?" };
}
export const releaseMembership = (db: D1Database, pid: string, code: string) =>
  db.prepare("DELETE FROM active_membership WHERE player_id = ? AND game_code = ?").bind(pid, code).run();

/** Marks a game abandoned and frees every member (spec 7.4, step 7). */
export const abandonStatements = (db: D1Database, code: string): D1PreparedStatement[] => [
  db.prepare("UPDATE games SET status = 'abandoned', finished = ? WHERE code = ? AND status IN ('lobby','campaign','manifesto')").bind(Date.now(), code),
  db.prepare("DELETE FROM active_membership WHERE game_code = ?").bind(code),
];

export async function rateStub(env: Env, key: string) { return env.RATE.get(env.RATE.idFromName(key)); }
export async function ipKey(req: Request): Promise<string> {
  const ip = req.headers.get("CF-Connecting-IP") ?? "local";
  const { sha256Hex } = await import("./util");
  return (await sha256Hex(ip)).slice(0, 32);
}
