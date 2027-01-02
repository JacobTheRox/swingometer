import { PACKS, DEFAULT_PACK } from "./packs";
import { canHost, hashKey, requireAdmin, requirePlayer, signToken, verifyKeyHash } from "./auth";
import type { Env, PlayerRow } from "./env";
import { GAME_CODE_ALPHABET, HttpError, CROCKFORD, groupKey, normaliseKey, randomChars, randomHex, readJson, str } from "./util";
import { abandonStatements, auditStmt, claimMembership, getPlayerById, getPlayerByName, getSetting, ipKey, isLive, liveGameOf, rateStub } from "./store";
import { DEFAULT_RANKED_TIMER, DEFAULT_TIMER, RANKED_ROUNDS, resolveParams, validateSettings } from "@swingometer/engine";
import type { Params, TimerSettings } from "@swingometer/engine";

export type Handler = (req: Request, env: Env, m: RegExpMatchArray, url: URL) => Promise<unknown>;
interface Route { method: string; re: RegExp; run: Handler }
const routes: Route[] = [];
const route = (method: string, path: string, run: Handler) => routes.push({ method, re: new RegExp(`^${path}$`), run });
export function findRoute(method: string, path: string): { run: Handler; m: RegExpMatchArray } | null {
  for (const r of routes) if (r.method === method) { const m = path.match(r.re); if (m) return { run: r.run, m }; }
  return null;
}

const USERNAME_RE = /^[A-Za-z0-9_-]{3,20}$/;
const RESERVED = ["admin", "system", "bot"];
const publicPlayer = (p: PlayerRow) => ({ id: p.id, username: p.username, role: p.role });
const stats = (p: PlayerRow) => ({ games_played: p.games_played, official_games: p.official_games, firsts: p.firsts, seats_won_total: p.seats_won_total });
const MIN = 60_000;

function checkUsername(u: string): void {
  if (!USERNAME_RE.test(u)) throw new HttpError(400, "BAD_USERNAME", "Usernames are 3 to 20 letters, digits, underscores or hyphens.");
  if (RESERVED.includes(u.toLowerCase()) || u.toLowerCase().startsWith("bot:")) throw new HttpError(400, "RESERVED_USERNAME", "That username is reserved.");
}
function checkAccountKey(raw: string): string {
  const k = normaliseKey(raw);
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(k)) throw new HttpError(400, "BAD_KEY", "The account key must be 26 characters (letters and digits).");
  return k;
}

// ---- accounts ----------------------------------------------------------------------------------------------------

route("POST", "/api/register", async (req, env) => {
  const b = await readJson(req);
  const invite = normaliseKey(str(b.invite, "invite", 64));
  const username = str(b.username, "username", 40);
  const key = checkAccountKey(str(b.key, "key", 64));
  checkUsername(username);
  if (await getPlayerByName(env.DB, username)) throw new HttpError(409, "USERNAME_TAKEN", "That username is taken.");
  const inviteId = await hashKey(invite), now = Date.now(), pid = "p_" + randomHex(6);
  // Redeem atomically: only one of two simultaneous attempts can change the row.
  const redeemed = await env.DB.prepare("UPDATE invites SET used_by = ?, used_at = ? WHERE id = ? AND used_at IS NULL AND expires > ?").bind(pid, now, inviteId, now).run();
  if (redeemed.meta.changes !== 1) throw new HttpError(403, "INVITE_INVALID", "That invite key is invalid, used or expired.");
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO players (id, username, created) VALUES (?, ?, ?)").bind(pid, username, now),
      env.DB.prepare("INSERT INTO credentials (player_id, kind, hash, updated) VALUES (?, 'account_key', ?, ?)").bind(pid, await hashKey(key), now),
    ]);
  } catch {
    await env.DB.prepare("UPDATE invites SET used_by = NULL, used_at = NULL WHERE id = ? AND used_by = ?").bind(inviteId, pid).run();
    throw new HttpError(409, "USERNAME_TAKEN", "That username is taken.");
  }
  const player = (await getPlayerById(env.DB, pid))!;
  return { token: await signToken(env, pid), player: publicPlayer(player) };
});

route("POST", "/api/login", async (req, env) => {
  const b = await readJson(req);
  const username = str(b.username, "username", 40);
  const key = normaliseKey(str(b.key, "key", 64));
  const [uStub, iStub] = await Promise.all([rateStub(env, "login:u:" + username.toLowerCase()), (async () => rateStub(env, "login:ip:" + (await ipKey(req))))()]);
  const [l1, l2] = await Promise.all([uStub.locked(10, 15 * MIN, 15 * MIN), iStub.locked(10, 15 * MIN, 15 * MIN)]);
  if (l1 || l2) throw new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many failed sign-ins. Try again later.", { retry_after_ms: Math.max(l1, l2) });
  const row = await env.DB.prepare("SELECT p.*, c.hash AS key_hash FROM players p JOIN credentials c ON c.player_id = p.id WHERE p.username = ?").bind(username).first<PlayerRow & { key_hash: string }>();
  // Always hash and compare, so unknown usernames and wrong keys take the same path and give the same answer.
  const ok = verifyKeyHash(await hashKey(key), row?.key_hash ?? "0".repeat(64)) && !!row;
  if (!ok) { await Promise.all([uStub.fail(15 * MIN), iStub.fail(15 * MIN)]); throw new HttpError(401, "BAD_LOGIN", "Wrong username or account key."); }
  if (row!.disabled) throw new HttpError(403, "ACCOUNT_DISABLED", "This account is disabled.");
  await uStub.reset();
  return { token: await signToken(env, row!.id), player: publicPlayer(row!) };
});

route("POST", "/api/reset", async (req, env) => {
  const b = await readJson(req);
  const code = normaliseKey(str(b.code, "code", 64)), username = str(b.username, "username", 40), key = checkAccountKey(str(b.key, "key", 64));
  const id = await hashKey(code), now = Date.now();
  const player = await getPlayerByName(env.DB, username);
  if (!player) throw new HttpError(403, "RESET_INVALID", "That reset code is invalid, used or expired.");
  const used = await env.DB.prepare("UPDATE reset_codes SET used_at = ? WHERE id = ? AND player_id = ? AND used_at IS NULL AND expires > ?").bind(now, id, player.id, now).run();
  if (used.meta.changes !== 1) throw new HttpError(403, "RESET_INVALID", "That reset code is invalid, used or expired.");
  await env.DB.prepare("UPDATE credentials SET hash = ?, updated = ? WHERE player_id = ?").bind(await hashKey(key), now, player.id).run();
  return { token: await signToken(env, player.id), player: publicPlayer(player) };
});

route("GET", "/api/me", async (req, env) => {
  const p = await requirePlayer(env, req);
  const policy = await getSetting(env.DB, "host_policy", "admins");
  return { ...publicPlayer(p), can_host: !!p.can_host, may_host: canHost(p, policy), live_game: await liveGameOf(env.DB, p.id), stats: stats(p) };
});

// ---- games -------------------------------------------------------------------------------------------------------

route("POST", "/api/games", async (req, env) => {
  const p = await requirePlayer(env, req);
  const b = await readJson(req);
  const policy = await getSetting(env.DB, "host_policy", "admins");
  if (!canHost(p, policy)) throw new HttpError(403, "NOT_ALLOWED_TO_HOST", "You may not create games at present.");
  const packId = typeof b.pack === "string" ? b.pack : DEFAULT_PACK;
  const pack = PACKS[packId];
  if (!pack) throw new HttpError(400, "UNKNOWN_PACK", "Unknown scenario pack.");
  const ranked = b.ranked === true;
  // Ranked games default to the longest allowed length; unranked ones to the pack's default.
  const params = resolveParams(pack, { ...(ranked ? { rounds: RANKED_ROUNDS[RANKED_ROUNDS.length - 1] } : {}), ...((b.params ?? {}) as Partial<Params>) });
  if (!params.ok) throw new HttpError(400, params.code, params.message);
  const timer: TimerSettings = { ...(ranked ? DEFAULT_RANKED_TIMER : DEFAULT_TIMER), ...((b.timer ?? {}) as Partial<TimerSettings>) };
  const bad = validateSettings(pack, params.value, timer, ranked);
  if (bad) throw new HttpError(400, "E_SETTINGS", bad);
  const candidate = b.official_candidate === undefined ? 1 : b.official_candidate ? 1 : 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    const existing = await liveGameOf(env.DB, p.id);
    if (existing) throw new HttpError(409, "ALREADY_IN_GAME", "You are already in a live game.", { code: existing });
    const code = randomChars(GAME_CODE_ALPHABET, 6), now = Date.now();
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO games (code, host, status, pack_id, pack_hash, params, created, official_candidate, ranked, timer) VALUES (?, ?, 'lobby', ?, ?, ?, ?, ?, ?, ?)").bind(code, p.id, pack.id, pack.hash, JSON.stringify(params.value), now, candidate, ranked ? 1 : 0, JSON.stringify(timer)),
        env.DB.prepare("INSERT INTO active_membership (player_id, game_code, since) VALUES (?, ?, ?)").bind(p.id, code, now),
      ]);
      return { code };
    } catch { /* code collision or a concurrent creation: look again */ }
  }
  throw new HttpError(500, "CODE_GENERATION_FAILED");
});

route("GET", "/api/games/([A-Z0-9]{6})", async (req, env, m) => {
  await requirePlayer(env, req);
  const g = await env.DB.prepare("SELECT g.*, p.username AS host_name FROM games g JOIN players p ON p.id = g.host WHERE g.code = ?").bind(m[1]).first<Record<string, unknown>>();
  if (!g) throw new HttpError(404, "NO_SUCH_GAME");
  let seats: unknown = null;
  if (isLive(String(g.status))) seats = await env.GAME_ROOM.get(env.GAME_ROOM.idFromName(m[1])).summary(m[1]);
  else if (g.summary) seats = JSON.parse(String(g.summary));
  return { code: g.code, status: g.status, host: { id: g.host, username: g.host_name }, pack: { id: g.pack_id, hash: g.pack_hash }, params: JSON.parse(String(g.params)), official: !!g.official, official_candidate: !!g.official_candidate, ranked: !!g.ranked, timer: g.timer ? JSON.parse(String(g.timer)) : g.ranked ? DEFAULT_RANKED_TIMER : DEFAULT_TIMER, created: g.created, finished: g.finished, seats };
});

route("GET", "/api/games/([A-Z0-9]{6})/record", async (req, env, m) => {
  await requirePlayer(env, req);
  const g = await env.DB.prepare("SELECT status, record FROM games WHERE code = ?").bind(m[1]).first<{ status: string; record: string | null }>();
  if (!g) throw new HttpError(404, "NO_SUCH_GAME");
  if (g.status !== "finished" || !g.record) throw new HttpError(409, "NOT_FINISHED", "The record is available once the game has finished.");
  return JSON.parse(g.record);
});

// ---- profiles ----------------------------------------------------------------------------------------------------

const profile = (p: PlayerRow) => ({ id: p.id, username: p.username, created: p.created, stats: stats(p) });
route("GET", "/api/players/by-name/([^/]+)", async (req, env, m) => {
  await requirePlayer(env, req);
  const p = await getPlayerByName(env.DB, decodeURIComponent(m[1]));
  if (!p) throw new HttpError(404, "NO_SUCH_PLAYER");
  return profile(p);
});
route("GET", "/api/players/(p_[0-9a-f]{12})", async (req, env, m) => {
  await requirePlayer(env, req);
  const p = await getPlayerById(env.DB, m[1]);
  if (!p) throw new HttpError(404, "NO_SUCH_PLAYER");
  return profile(p);
});
route("GET", "/api/players/(p_[0-9a-f]{12})/games", async (req, env, m, url) => {
  await requirePlayer(env, req);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") ?? 20) || 20));
  const cursor = Number(url.searchParams.get("cursor") ?? 0) || 9e15;
  const rows = await env.DB.prepare("SELECT pa.game_code AS code, pa.party, pa.finished, g.official, g.ranked, pa.seats_won, pa.place FROM participation pa JOIN games g ON g.code = pa.game_code WHERE pa.player_id = ? AND pa.finished < ? ORDER BY pa.finished DESC LIMIT ?").bind(m[1], cursor, limit).all();
  const list = rows.results as { finished: number }[];
  return { games: list, next: list.length === limit ? list[list.length - 1].finished : null };
});
route("GET", "/api/players/(p_[0-9a-f]{12})/scores", async (req, env, m, url) => {
  await requirePlayer(env, req);
  const bot = url.searchParams.get("bot") ?? "";
  const official = url.searchParams.get("official") === "1" ? 1 : 0;
  const rows = await env.DB.prepare("SELECT s.game_code AS game, s.finished, s.party, s.score FROM scores s JOIN games g ON g.code = s.game_code WHERE s.player_id = ? AND s.bot = ? AND g.official >= ? ORDER BY s.finished").bind(m[1], bot, official).all();
  return { scores: rows.results };
});
route("GET", "/api/analysis/([A-Z0-9]{6})", async (req, env, m, url) => {
  await requirePlayer(env, req);
  const bot = url.searchParams.get("bot") ?? "";
  const row = await env.DB.prepare("SELECT data, official FROM analysis WHERE game_code = ? AND bot = ? ORDER BY official DESC LIMIT 1").bind(m[1], bot).first<{ data: string; official: number }>();
  if (!row) throw new HttpError(404, "NO_ANALYSIS");
  return { official: !!row.official, analysis: JSON.parse(row.data) };
});
route("GET", "/api/bots", async (req, env) => {
  await requirePlayer(env, req);
  const rows = await env.DB.prepare("SELECT id, version, kind, entry, sha256, weights, pack_hash, rules, feature_version, status, notes FROM bots WHERE status = 'released' ORDER BY id, version").all();
  return { bots: rows.results, judge: await getSetting(env.DB, "judge_bot", "heuristic@1.0") };
});

// ---- admin -------------------------------------------------------------------------------------------------------

route("POST", "/api/admin/invites", async (req, env) => {
  const a = await requireAdmin(env, req);
  const b = await readJson(req);
  const count = Math.min(50, Math.max(1, Number(b.count ?? 1) || 1));
  const days = Math.min(365, Math.max(1, Number(b.expires_days ?? 14) || 14));
  const note = typeof b.note === "string" ? b.note.slice(0, 200) : null;
  const now = Date.now(), keys: string[] = [], stmts: D1PreparedStatement[] = [];
  for (let i = 0; i < count; i++) {
    const k = randomChars(CROCKFORD, 20);
    keys.push(groupKey(k));
    stmts.push(env.DB.prepare("INSERT INTO invites (id, created_by, created, expires, note) VALUES (?, ?, ?, ?, ?)").bind(await hashKey(k), a.id, now, now + days * 86400_000, note));
  }
  stmts.push(auditStmt(env.DB, a.id, "invites.create", null, { count, days, note }));
  await env.DB.batch(stmts);
  return { keys };
});
route("POST", "/api/admin/players/(p_[0-9a-f]{12})/reset", async (req, env, m) => {
  const a = await requireAdmin(env, req);
  if (!(await getPlayerById(env.DB, m[1]))) throw new HttpError(404, "NO_SUCH_PLAYER");
  const code = randomChars(CROCKFORD, 20), now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO reset_codes (id, player_id, created, expires) VALUES (?, ?, ?, ?)").bind(await hashKey(code), m[1], now, now + 86400_000),
    auditStmt(env.DB, a.id, "player.reset", m[1]),
  ]);
  return { code: groupKey(code) };
});
route("GET", "/api/admin/players", async (req, env, _m, url) => {
  await requireAdmin(env, req);
  const q = (url.searchParams.get("q") ?? "").replace(/[%_]/g, "");
  const cursor = url.searchParams.get("cursor") ?? "";
  const rows = await env.DB.prepare("SELECT p.id, p.username, p.role, p.created, p.games_played, p.can_host, p.disabled, m.game_code AS live_game FROM players p LEFT JOIN active_membership m ON m.player_id = p.id WHERE p.username LIKE ? AND p.username > ? ORDER BY p.username LIMIT 50").bind(`%${q}%`, cursor).all();
  const list = rows.results as { username: string }[];
  return { players: list, next: list.length === 50 ? list[49].username : null };
});
const adminSet = (path: string, action: string, apply: (b: Record<string, unknown>) => { sql: string; args: unknown[]; details: unknown }) =>
  route("POST", `/api/admin/players/(p_[0-9a-f]{12})/${path}`, async (req, env, m) => {
    const a = await requireAdmin(env, req);
    const b = await readJson(req);
    const target = await getPlayerById(env.DB, m[1]);
    if (!target) throw new HttpError(404, "NO_SUCH_PLAYER");
    const u = apply(b);
    await env.DB.batch([env.DB.prepare(u.sql).bind(...u.args, m[1]), auditStmt(env.DB, a.id, action, m[1], u.details)]);
    return { ok: true };
  });
adminSet("role", "player.role", (b) => { if (b.role !== "player" && b.role !== "admin") throw new HttpError(400, "BAD_ROLE"); return { sql: "UPDATE players SET role = ? WHERE id = ?", args: [b.role], details: { role: b.role } }; });
adminSet("can-host", "player.can_host", (b) => ({ sql: "UPDATE players SET can_host = ? WHERE id = ?", args: [b.can_host ? 1 : 0], details: { can_host: !!b.can_host } }));
adminSet("disable", "player.disable", (b) => ({ sql: "UPDATE players SET disabled = ? WHERE id = ?", args: [b.disabled ? 1 : 0], details: { disabled: !!b.disabled } }));

route("GET", "/api/admin/settings", async (req, env) => { await requireAdmin(env, req); return { host_policy: await getSetting(env.DB, "host_policy", "admins") }; });
route("POST", "/api/admin/settings", async (req, env) => {
  const a = await requireAdmin(env, req);
  const b = await readJson(req);
  if (b.judge_bot !== undefined) {
    if (!["heuristic@1.0", "search@1.0"].includes(String(b.judge_bot))) throw new HttpError(400, "BAD_JUDGE");
    await env.DB.batch([env.DB.prepare("INSERT INTO settings (key, value) VALUES ('judge_bot', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(b.judge_bot), auditStmt(env.DB, a.id, "settings.judge_bot", null, { judge_bot: b.judge_bot })]);
    return { ok: true };
  }
  if (!["admins", "allowlist", "anyone"].includes(String(b.host_policy))) throw new HttpError(400, "BAD_POLICY");
  await env.DB.batch([env.DB.prepare("INSERT INTO settings (key, value) VALUES ('host_policy', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(b.host_policy), auditStmt(env.DB, a.id, "settings.host_policy", null, { host_policy: b.host_policy })]);
  return { ok: true };
});
route("POST", "/api/admin/games/([A-Z0-9]{6})/abandon", async (req, env, m) => {
  const a = await requireAdmin(env, req);
  const b = await readJson(req);
  const g = await env.DB.prepare("SELECT status FROM games WHERE code = ?").bind(m[1]).first<{ status: string }>();
  if (!g) throw new HttpError(404, "NO_SUCH_GAME");
  if (!isLive(g.status)) throw new HttpError(409, "NOT_LIVE", "That game is not live.");
  await env.DB.batch([...abandonStatements(env.DB, m[1]), auditStmt(env.DB, a.id, "game.abandon", m[1], { note: b.note ?? null })]);
  await env.GAME_ROOM.get(env.GAME_ROOM.idFromName(m[1])).closeAbandoned();
  return { ok: true };
});
route("POST", "/api/admin/games/([A-Z0-9]{6})/approve", async (req, env, m) => {
  const a = await requireAdmin(env, req);
  const b = await readJson(req);
  const g = await env.DB.prepare("SELECT status, official, official_candidate, results_hash, record FROM games WHERE code = ?").bind(m[1]).first<{ status: string; official: number; official_candidate: number; results_hash: string | null; record: string | null }>();
  if (!g) throw new HttpError(404, "NO_SUCH_GAME");
  if (g.status !== "finished" || !g.record) throw new HttpError(409, "NOT_FINISHED");
  if (g.official) throw new HttpError(409, "ALREADY_OFFICIAL");
  if (!g.official_candidate) throw new HttpError(409, "NOT_CANDIDATE", "This game was not created as an official candidate.");
  if (b.results_hash !== g.results_hash) throw new HttpError(409, "HASH_MISMATCH", "The results hash does not match the stored one.");
  const rec = JSON.parse(g.record) as { header: { replaced?: unknown[] }; entries: { fallback?: boolean; bot?: string; runner_admin?: boolean }[] };
  const needsDecision = (rec.header.replaced?.length ?? 0) > 0 || rec.entries.some((e) => e.fallback || (e.bot && e.runner_admin !== true));
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (needsDecision && !note) throw new HttpError(409, "NEEDS_ADMIN_DECISION", "This game has replaced seats, fallback moves or a non-admin bot runner: a note recording your decision is required.");
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("UPDATE games SET official = 1, approved_by = ?, approved_at = ? WHERE code = ?").bind(a.id, now, m[1]),
    env.DB.prepare("UPDATE players SET official_games = official_games + 1 WHERE id IN (SELECT player_id FROM participation WHERE game_code = ?)").bind(m[1]),
    auditStmt(env.DB, a.id, "game.approve", m[1], { note: note || null, results_hash: g.results_hash }),
  ]);
  return { ok: true };
});
route("POST", "/api/admin/games/([A-Z0-9]{6})/unapprove", async (req, env, m) => {
  const a = await requireAdmin(env, req);
  const b = await readJson(req);
  const g = await env.DB.prepare("SELECT official FROM games WHERE code = ?").bind(m[1]).first<{ official: number }>();
  if (!g) throw new HttpError(404, "NO_SUCH_GAME");
  if (!g.official) throw new HttpError(409, "NOT_OFFICIAL");
  await env.DB.batch([
    env.DB.prepare("UPDATE games SET official = 0, approved_by = NULL, approved_at = NULL WHERE code = ?").bind(m[1]),
    env.DB.prepare("UPDATE players SET official_games = MAX(0, official_games - 1) WHERE id IN (SELECT player_id FROM participation WHERE game_code = ?)").bind(m[1]),
    auditStmt(env.DB, a.id, "game.unapprove", m[1], { note: b.note ?? null }),
  ]);
  return { ok: true };
});
route("GET", "/api/admin/audit", async (req, env, _m, url) => {
  await requireAdmin(env, req);
  const before = Number(url.searchParams.get("cursor") ?? 0) || 9e15;
  const rows = await env.DB.prepare("SELECT * FROM audit_log WHERE id < ? ORDER BY id DESC LIMIT 100").bind(before).all();
  const list = rows.results as { id: number }[];
  return { entries: list, next: list.length === 100 ? list[99].id : null };
});
route("POST", "/api/admin/analysis", async (req, env) => {
  await requireAdmin(env, req);
  const a = ((await req.json()) as any)?.analysis;
  if (!a || !/^[A-Z0-9]{6}$/.test(a.game) || typeof a.bot !== "string" || typeof a.metric !== "string" || !a.seats) throw new HttpError(400, "BAD_ANALYSIS");
  const players = await env.DB.prepare("SELECT p.player_id, p.party, p.finished FROM participation p JOIN games g ON g.code = p.game_code WHERE p.game_code = ? AND g.official = 1").bind(a.game).all<{ player_id: string; party: string; finished: number }>();
  if (!players.results.length) throw new HttpError(409, "NOT_OFFICIAL", "Approve the game as official first.");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM scores WHERE game_code = ? AND bot = ?").bind(a.game, a.bot),
    env.DB.prepare("INSERT OR REPLACE INTO analysis (game_code, bot, metric, official, created, data) VALUES (?, ?, ?, 1, ?, ?)").bind(a.game, a.bot, a.metric, Date.now(), JSON.stringify(a)),
    ...players.results.filter((p) => typeof a.seats[p.party]?.score === "number").map((p) =>
      env.DB.prepare("INSERT OR REPLACE INTO scores (player_id, game_code, bot, metric, party, score, finished) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(p.player_id, a.game, a.bot, a.metric, p.party, a.seats[p.party].score, p.finished)),
  ]);
  return { ok: true };
});
route("POST", "/api/admin/bots", async (req, env) => {
  const a = await requireAdmin(env, req);
  const b = await readJson(req);
  const id = str(b.id, "id", 40), version = str(b.version, "version", 20), kind = str(b.kind, "kind", 20), entry = str(b.entry, "entry", 300), sha = str(b.sha256, "sha256", 80);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO bots (id, version, kind, entry, sha256, weights, pack_hash, rules, feature_version, status, created, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id, version) DO UPDATE SET kind = excluded.kind, entry = excluded.entry, sha256 = excluded.sha256, weights = excluded.weights, pack_hash = excluded.pack_hash, rules = excluded.rules, feature_version = excluded.feature_version, status = excluded.status, notes = excluded.notes")
      .bind(id, version, kind, entry, sha, (b.weights as string) ?? null, (b.pack_hash as string) ?? null, (b.rules as string) ?? null, (b.feature_version as number) ?? null, b.status === "retired" ? "retired" : "released", Date.now(), (b.notes as string) ?? null),
    auditStmt(env.DB, a.id, "bot.register", `${id}@${version}`),
  ]);
  return { ok: true };
});
const EXPORTABLE = ["players", "credentials", "invites", "reset_codes", "settings", "active_membership", "games", "participation", "analysis", "scores", "bots", "audit_log"];
route("GET", "/api/admin/export", async (req, env, _m, url) => {
  await requireAdmin(env, req);
  const table = url.searchParams.get("table") ?? "";
  if (!EXPORTABLE.includes(table)) throw new HttpError(400, "BAD_TABLE", `Tables: ${EXPORTABLE.join(", ")}`);
  const cursor = Number(url.searchParams.get("cursor") ?? 0) || 0;
  const rows = await env.DB.prepare(`SELECT rowid AS _rowid, * FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT 500`).bind(cursor).all();
  const list = rows.results as { _rowid: number }[];
  return { table, rows: list, next: list.length === 500 ? list[499]._rowid : null };
});
