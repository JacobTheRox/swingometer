import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { signToken, verifyToken } from "../src/auth";
import { CROCKFORD, groupKey, randomChars, sha256Hex } from "../src/util";
import { ORIGIN, api, inviteKeys, makeAccount, register, setPolicy, uniq } from "./helpers";

describe("invites and registration", () => {
  it("registers with a one-time invite key and signs in", async () => {
    const admin = await makeAccount("admin");
    await setPolicy(admin, "admins");
    const [invite] = await inviteKeys(admin);
    expect(invite).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){3}$/);
    const username = uniq("new");
    const key = randomChars(CROCKFORD, 26);
    const r = await api("/api/register", { body: { invite, username, key } });
    expect(r.status).toBe(200);
    expect(r.data.player).toMatchObject({ username, role: "player" });
    const me = await api("/api/me", { token: r.data.token });
    expect(me.data).toMatchObject({ username, role: "player", live_game: null, may_host: false, stats: { games_played: 0 } });
    const login = await api("/api/login", { body: { username: username.toUpperCase(), key: groupKey(key.toLowerCase(), 5) } });
    expect(login.status).toBe(200); // usernames are case-insensitive; keys tolerate case and hyphens
    // stored invite and key are hashes only
    const inv = await env.DB.prepare("SELECT id FROM invites WHERE id = ?").bind(await sha256Hex(invite.replace(/-/g, ""))).first();
    expect(inv).not.toBeNull();
    expect((await env.DB.prepare("SELECT hash FROM credentials WHERE player_id = ?").bind(r.data.player.id).first<{ hash: string }>())!.hash).toBe(await sha256Hex(key));
  });
  it("lets exactly one of two simultaneous registrations redeem an invite", async () => {
    const admin = await makeAccount("admin");
    const [invite] = await inviteKeys(admin);
    const attempts = await Promise.all(Array.from({ length: 6 }, () => api("/api/register", { body: { invite, username: uniq("race"), key: randomChars(CROCKFORD, 26) } })));
    expect(attempts.filter((a) => a.status === 200)).toHaveLength(1);
    expect(attempts.filter((a) => a.status === 403 && a.data.error === "INVITE_INVALID")).toHaveLength(5);
  });
  it("rejects expired, unknown and reused invites, bad usernames and bad keys", async () => {
    const admin = await makeAccount("admin");
    const key = randomChars(CROCKFORD, 26);
    const [fresh] = await inviteKeys(admin);
    expect((await api("/api/register", { body: { invite: "AAAAA-AAAAA-AAAAA-AAAAA", username: uniq(), key } })).data.error).toBe("INVITE_INVALID");
    // an expired invite
    const old = randomChars(CROCKFORD, 20);
    await env.DB.prepare("INSERT INTO invites (id, created_by, created, expires) VALUES (?, ?, ?, ?)").bind(await sha256Hex(old), admin.id, 1, 2).run();
    expect((await api("/api/register", { body: { invite: old, username: uniq(), key } })).data.error).toBe("INVITE_INVALID");
    for (const bad of ["ab", "has space", "x".repeat(21), "admin", "Admin", "bot:one", "BOT"]) expect((await api("/api/register", { body: { invite: fresh, username: bad, key } })).status).toBe(400);
    expect((await api("/api/register", { body: { invite: fresh, username: uniq(), key: "short" } })).data.error).toBe("BAD_KEY");
    // none of the failures used up the invite
    expect((await api("/api/register", { body: { invite: fresh, username: uniq(), key } })).status).toBe(200);
  });
  it("refuses a duplicate username without losing the invite", async () => {
    const admin = await makeAccount("admin");
    const first = await register(admin);
    const [invite] = await inviteKeys(admin);
    const dup = await api("/api/register", { body: { invite, username: first.username.toUpperCase(), key: randomChars(CROCKFORD, 26) } });
    expect(dup.data.error).toBe("USERNAME_TAKEN");
    expect((await api("/api/register", { body: { invite, username: uniq(), key: randomChars(CROCKFORD, 26) } })).status).toBe(200);
  });
});

describe("login, sessions and rate limits", () => {
  it("gives identical answers for an unknown user and a wrong key", async () => {
    const admin = await makeAccount("admin");
    const a = await register(admin);
    const wrongKey = await api("/api/login", { body: { username: a.username, key: randomChars(CROCKFORD, 26) } });
    const unknown = await api("/api/login", { body: { username: uniq("ghost"), key: randomChars(CROCKFORD, 26) } });
    expect(wrongKey.status).toBe(401);
    expect(wrongKey.data).toEqual(unknown.data);
    expect(wrongKey.status).toBe(unknown.status);
  });
  it("locks a username after ten failures, even for the right key, and not another user", async () => {
    const admin = await makeAccount("admin");
    const a = await register(admin), b = await register(admin);
    for (let i = 0; i < 10; i++) expect((await api("/api/login", { body: { username: a.username, key: randomChars(CROCKFORD, 26) } })).status).toBe(401);
    const locked = await api("/api/login", { body: { username: a.username, key: a.key } }); // a fresh address: the username itself is locked
    expect(locked.status).toBe(429);
    expect(locked.data.error).toBe("TOO_MANY_ATTEMPTS");
    expect((await api("/api/login", { body: { username: b.username, key: b.key } })).status).toBe(200);
  });
  it("locks an address after ten failures across different usernames", async () => {
    const admin = await makeAccount("admin");
    const good = await register(admin);
    const ip = "203.0.113.77";
    for (let i = 0; i < 10; i++) expect((await api("/api/login", { ip, body: { username: uniq("ghost"), key: randomChars(CROCKFORD, 26) } })).status).toBe(401);
    expect((await api("/api/login", { ip, body: { username: good.username, key: good.key } })).status).toBe(429);
    expect((await api("/api/login", { body: { username: good.username, key: good.key } })).status).toBe(200); // another address is unaffected
  });
  it("rejects forged, tampered and expired tokens", async () => {
    const admin = await makeAccount("admin");
    expect((await api("/api/me", { token: admin.token })).status).toBe(200);
    const [body, sig] = admin.token.split(".");
    const forged = Buffer.from(JSON.stringify({ pid: admin.id, iat: 1, exp: 9e15, v: 1 })).toString("base64url");
    expect((await api("/api/me", { token: `${forged}.${sig}` })).status).toBe(401);
    expect((await api("/api/me", { token: body + "." + sig.slice(0, -2) + "AA" })).status).toBe(401);
    expect((await api("/api/me")).status).toBe(401);
    const expired = await signToken(env, admin.id, Date.now() - 31 * 86400_000);
    expect(await verifyToken(env, expired)).toBeNull();
    expect((await api("/api/me", { token: expired })).status).toBe(401);
    const other = await signToken({ SESSION_SECRET: "a-different-secret" }, admin.id);
    expect((await api("/api/me", { token: other })).status).toBe(401);
  });
  it("resets an account key with a one-time code from an admin", async () => {
    const admin = await makeAccount("admin");
    const p = await register(admin);
    const code = (await api(`/api/admin/players/${p.id}/reset`, { token: admin.token, body: {} })).data.code;
    const newKey = randomChars(CROCKFORD, 26);
    const r = await api("/api/reset", { body: { code, username: p.username, key: newKey } });
    expect(r.status).toBe(200);
    expect((await api("/api/login", { body: { username: p.username, key: p.key } })).status).toBe(401);
    expect((await api("/api/login", { body: { username: p.username, key: newKey } })).status).toBe(200);
    expect((await api("/api/reset", { body: { code, username: p.username, key: newKey } })).data.error).toBe("RESET_INVALID"); // single use
  });
});

describe("roles, host policy and admin routes", () => {
  it("applies role changes and disabling immediately, and audits every admin action", async () => {
    const admin = await makeAccount("admin"), other = await makeAccount("admin");
    expect((await api("/api/admin/settings", { token: other.token })).status).toBe(200);
    expect((await api(`/api/admin/players/${other.id}/role`, { token: admin.token, body: { role: "player" } })).status).toBe(200);
    expect((await api("/api/admin/settings", { token: other.token })).status).toBe(403); // same token, role read from D1
    const p = await register(admin);
    expect((await api("/api/me", { token: p.token })).status).toBe(200);
    await api(`/api/admin/players/${p.id}/disable`, { token: admin.token, body: { disabled: true } });
    expect((await api("/api/me", { token: p.token })).status).toBe(401);
    expect((await api("/api/login", { body: { username: p.username, key: p.key } })).status).toBe(403);
    const audit = await env.DB.prepare("SELECT action FROM audit_log WHERE actor = ?").bind(admin.id).all();
    expect(audit.results.map((r) => r.action)).toEqual(expect.arrayContaining(["player.role", "player.disable"]));
    expect((await api("/api/admin/invites", { token: p.token, body: { count: 1 } })).status).toBe(401);
  });
  it("limits invites per call to 50 and requires an administrator", async () => {
    const admin = await makeAccount("admin"), p = await makeAccount("player");
    expect((await api("/api/admin/invites", { token: admin.token, body: { count: 500 } })).data.keys).toHaveLength(50);
    expect((await api("/api/admin/invites", { token: p.token, body: { count: 1 } })).status).toBe(403);
  });
  it("enforces the host policy and reports it in /api/me", async () => {
    const admin = await makeAccount("admin");
    const p = await register(admin);
    await setPolicy(admin, "admins");
    expect((await api("/api/me", { token: p.token })).data.may_host).toBe(false);
    expect((await api("/api/games", { token: p.token, body: {} })).data.error).toBe("NOT_ALLOWED_TO_HOST");
    await setPolicy(admin, "allowlist");
    await api(`/api/admin/players/${p.id}/can-host`, { token: admin.token, body: { can_host: true } });
    expect((await api("/api/me", { token: p.token })).data.may_host).toBe(true);
    await setPolicy(admin, "admins");
  });
  it("exports tables for backup, paged, to administrators only", async () => {
    const admin = await makeAccount("admin"), p = await makeAccount("player");
    const r = await api("/api/admin/export?table=players", { token: admin.token });
    expect(r.status).toBe(200);
    expect(r.data.rows.length).toBeGreaterThan(0);
    expect((await api("/api/admin/export?table=sqlite_master", { token: admin.token })).status).toBe(400);
    expect((await api("/api/admin/export?table=players", { token: p.token })).status).toBe(403);
  });
});

describe("CORS and request limits", () => {
  it("answers preflight for the allowed origin only and refuses others", async () => {
    const ok = await api("/api/me", { method: "OPTIONS", token: undefined });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const bad = await api("/api/me", { method: "OPTIONS", origin: "https://evil.example" });
    expect(bad.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const admin = await makeAccount("admin");
    expect((await api("/api/me", { token: admin.token, origin: "https://evil.example" })).status).toBe(403);
    expect((await api("/api/me", { token: admin.token, origin: null })).status).toBe(200); // non-browser clients send no Origin
  });
  it("rejects bodies over 64 KB", async () => {
    const r = await api("/api/login", { body: { username: "x", key: "y".repeat(70_000) } });
    expect(r.status).toBe(413);
  });
  it("accepts a WebSocket only from the allowed origin and only for a live game", async () => {
    const { SELF } = await import("cloudflare:test");
    const wrongOrigin = await SELF.fetch("https://server.test/api/games/ABCDEF/ws", { headers: { Upgrade: "websocket", Origin: "https://evil.example" } });
    expect(wrongOrigin.status).toBe(403);
    const unknown = await SELF.fetch("https://server.test/api/games/ABCDEF/ws", { headers: { Upgrade: "websocket", Origin: ORIGIN } });
    expect(unknown.status).toBe(404);
  });
});
