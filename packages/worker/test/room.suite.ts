import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { hashValue, verifyRecord } from "@swingometer/engine";
import type { GameRecord, Party, ServerMsg } from "@swingometer/engine";
import { Client, api, makeAccount, register, setPolicy } from "./helpers";
import { createGame, dueAlarm, pack, playToEnd, seat, start, table, waitVersion } from "./harness";

const PARTIES = pack.partyCodes;
const stubOf = (code: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
const gameRow = (code: string) => env.DB.prepare("SELECT * FROM games WHERE code = ?").bind(code).first<any>();
const memberOf = (pid: string) => env.DB.prepare("SELECT game_code FROM active_membership WHERE player_id = ?").bind(pid).first<any>();
const errorOf = (m: ServerMsg) => (m.t === "error" || m.t === "rejected" ? m.code : m.t);

describe("lobby rules", () => {
  it("enforces one live game per account, exclusive seats, and the host-only controls", async () => {
    const admin = await makeAccount("admin");
    await setPolicy(admin, "anyone");
    const a = await register(admin), b = await register(admin);
    const codeA = await createGame(a), codeB = await createGame(b);
    // creating a second game while hosting one
    const again = await api("/api/games", { token: a.token, body: {} });
    expect(again.status).toBe(409);
    expect(again.data).toMatchObject({ error: "ALREADY_IN_GAME", code: codeA });
    // b cannot seat itself in a's game while hosting b's own
    const ca = await new Client("b@A", b, codeA).connect();
    ca.send({ t: "claim_seat", party: "LAB" });
    expect(errorOf(await ca.next((m) => m.t === "error"))).toBe("ALREADY_IN_GAME");
    // exclusive seats
    const c = await register(admin), d = await register(admin);
    const cc = await new Client("c", c, codeA).connect(), dc = await new Client("d", d, codeA).connect();
    cc.send({ t: "claim_seat", party: "CON" });
    await cc.next((m) => m.t === "lobby" && m.lobby.seats.CON !== null);
    dc.send({ t: "claim_seat", party: "CON" });
    expect(errorOf(await dc.next((m) => m.t === "error"))).toBe("SEAT_TAKEN");
    cc.send({ t: "claim_seat", party: "LIB" });
    expect(errorOf(await cc.next((m) => m.t === "error"))).toBe("ALREADY_SEATED");
    // releasing frees the player; a non-host's membership row goes
    expect((await memberOf(c.id))?.game_code).toBe(codeA);
    cc.send({ t: "release_seat", party: "CON" });
    await cc.next((m) => m.t === "lobby" && m.lobby.seats.CON === null);
    expect(await memberOf(c.id)).toBeNull();
    // only the host may change the table
    for (const msg of [{ t: "set_seat", party: "LIB", kind: "bot", bot: "random", version: "1.0" }, { t: "set_params", params: { rounds: 4 } }, { t: "start" }, { t: "abandon" }]) {
      dc.send(msg);
      expect(errorOf(await dc.next((m) => m.t === "error"))).toBe("NOT_HOST");
    }
    void codeB;
  });
  it("validates seats, bots and parameters, and refuses to start an incomplete or bot-only table", async () => {
    const t = await table({ humans: ["LAB"] });
    const h = t.hostClient;
    h.send({ t: "start" });
    expect(errorOf(await h.next((m) => m.t === "error"))).toBe("SEATS_NOT_FILLED");
    h.send({ t: "set_seat", party: "CON", kind: "bot", bot: "nope", version: "1.0" });
    expect(errorOf(await h.next((m) => m.t === "error"))).toBe("UNKNOWN_BOT");
    h.send({ t: "set_seat", party: "XXX", kind: "open" });
    expect(errorOf(await h.next((m) => m.t === "error"))).toBe("BAD_PARTY");
    h.send({ t: "set_seat", party: "LAB", kind: "open" });
    expect(errorOf(await h.next((m) => m.t === "error"))).toBe("SEAT_HAS_PLAYER");
    h.send({ t: "set_params", params: { rounds: 16 } });
    expect(errorOf(await h.next((m) => m.t === "error"))).toBe("E_PARAMS");
    h.send({ t: "set_params", params: { rounds: 4, frs_enabled: false } });
    const lobby = (await h.next((m) => m.t === "lobby" && m.lobby.params.rounds === 4)) as Extract<ServerMsg, { t: "lobby" }>;
    expect(lobby.lobby.params.frs_enabled).toBe(false);
    expect(JSON.parse((await gameRow(t.code)).params).rounds).toBe(4);
    // bot-only table
    h.send({ t: "release_seat", party: "LAB" });
    await h.next((m) => m.t === "lobby" && m.lobby.seats.LAB === null);
    for (const q of PARTIES) { h.send({ t: "set_seat", party: q, kind: "bot", bot: "random", version: "1.0" }); }
    await h.next((m) => m.t === "lobby" && PARTIES.every((q) => m.lobby.seats[q]?.kind === "bot"));
    h.send({ t: "start" });
    expect(errorOf(await h.next((m) => m.t === "error"))).toBe("NO_HUMAN");
    expect((await memberOf(t.host.id))?.game_code).toBe(t.code); // the host who left their seat is still in the game they created
  });
  it("caps spectators at five once the game is running", async () => {
    const t = await table({ humans: PARTIES });
    await start(t);
    const extra: Client[] = [];
    for (let i = 0; i < 4; i++) extra.push(await new Client(`s${i}`, await register(t.admin), t.code).connect()); // observer + 4 = 5 spectators
    const sixth = new Client("s5", await register(t.admin), t.code);
    await sixth.connect();
    expect(sixth.welcome).toBeUndefined();
    expect(sixth.inbox.concat([]).length).toBe(0);
  });
});

describe("bots, the runner and fallback moves", () => {
  it("plays a game with four bot seats through the runner and records the runner's identity", async () => {
    const bots = { CON: "random", LIB: "greedy", REF: "random", GRN: "greedy" };
    const t = await table({ humans: ["LAB"], bots, params: { rounds: 2 } });
    const sop0 = await start(t);
    expect(sop0.seats.CON).toEqual({ kind: "bot", bot: "random", version: "1.0" });
    const lobby = (await t.observer.next((m) => m.t === "runner")) as Extract<ServerMsg, { t: "runner" }>;
    expect(lobby.runner?.id).toBe(t.host.id);
    const final = await playToEnd(t, bots);
    const rec = JSON.parse((await gameRow(t.code)).record) as GameRecord;
    expect(verifyRecord(pack, rec).ok).toBe(true);
    const botEntries = rec.entries.filter((e: any) => e.bot);
    expect(botEntries.length).toBeGreaterThan(0);
    for (const e of botEntries as any[]) expect(e).toMatchObject({ runner: t.host.id, runner_admin: true });
    expect(rec.entries.filter((e: any) => !e.bot && e.party)).toHaveLength(2); // LAB's two turns
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM participation WHERE game_code = ?").bind(t.code).first<any>()).n).toBe(1);
    // official approval: eligible (candidate, admin runner, no fallback)
    const g = await gameRow(t.code);
    expect(g.results_hash).toBe(hashValue(final.results));
    const bad = await api(`/api/admin/games/${t.code}/approve`, { token: t.admin.token, body: { results_hash: "sha256:wrong" } });
    expect(bad.data.error).toBe("HASH_MISMATCH");
    expect((await api(`/api/admin/games/${t.code}/approve`, { token: t.admin.token, body: { results_hash: g.results_hash } })).status).toBe(200);
    expect((await gameRow(t.code)).official).toBe(1);
    expect((await env.DB.prepare("SELECT official_games FROM players WHERE id = ?").bind(t.host.id).first<any>()).official_games).toBe(1);
    expect((await api(`/api/admin/games/${t.code}/approve`, { token: t.admin.token, body: { results_hash: g.results_hash } })).data.error).toBe("ALREADY_OFFICIAL");
    expect((await api(`/api/admin/games/${t.code}/unapprove`, { token: t.admin.token, body: { note: "test" } })).status).toBe(200);
    expect((await env.DB.prepare("SELECT official_games FROM players WHERE id = ?").bind(t.host.id).first<any>()).official_games).toBe(0);
    const actions = (await env.DB.prepare("SELECT action FROM audit_log WHERE target = ?").bind(t.code).all()).results.map((r: any) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["game.approve", "game.unapprove"]));
  }, 90_000);

  it("keeps bot seats waiting when an official-candidate game has no administrator runner, and lets a plain host run bots otherwise", async () => {
    const waiting = await table({ humans: ["LAB"], bots: { CON: "random", LIB: "random", REF: "random", GRN: "random" }, hostIsAdmin: false, official: true });
    await start(waiting);
    const lob = (await waiting.hostClient.next((m) => m.t === "lobby" && m.lobby.status === "campaign")) as Extract<ServerMsg, { t: "lobby" }>;
    expect(lob.lobby.runner).toBeNull();
    waiting.hostClient.send({ t: "runner_claim" });
    expect(errorOf(await waiting.hostClient.next((m) => m.t === "error"))).toBe("ADMIN_RUNNER_ONLY");
    const casual = await table({ humans: ["LAB"], bots: { CON: "random", LIB: "random", REF: "random", GRN: "random" }, hostIsAdmin: false, official: false });
    await start(casual);
    const r = (await casual.hostClient.next((m) => m.t === "runner")) as Extract<ServerMsg, { t: "runner" }>;
    expect(r.runner?.id).toBe(casual.host.id);
  });

  it("plays a minimal legal turn after five rejected bot submissions and flags it", async () => {
    const t = await table({ humans: ["CON"], bots: { LAB: "random", LIB: "random", REF: "random", GRN: "random" }, params: { rounds: 2 }, official: true });
    // CON is the human; make the host (admin, human?) the runner: the host holds no seat, which is allowed for the runner role only if the host is the table's host
    const sop = await start(t);
    await t.hostClient.next((m) => m.t === "bot_turn" && m.party === "LAB");
    for (let i = 0; i < 5; i++) {
      t.hostClient.send({ t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next!, party: "LAB", as: "LAB", pickup: ["1a"], board: {}, happy: {} });
      expect((await t.hostClient.next((m) => m.t === "rejected" || m.t === "error")).t).toBe("rejected");
    }
    const after = await waitVersion(t, 1);
    expect(after.next).toEqual([1, 2]);
    expect(after.cards["1a"]).toBe("H:LAB");
    const entry = await runInDurableObject(stubOf(t.code), (_i, state) => state.storage.get<any>("log:0001"));
    expect(entry).toMatchObject({ party: "LAB", fallback: true, bot: "random@1.0", pickup: ["1a", "2a"] });
  }, 30_000);

  it("hands the bot runner role to another player after the grace period", async () => {
    const t = await table({ humans: ["LAB", "CON"], bots: { LIB: "random", REF: "random", GRN: "random" }, params: { rounds: 2 }, official: false });
    const p1 = t.humans.CON!;
    const sop = await start(t);
    // LAB and CON move; then it is LIB's (a bot's) turn and the host is the runner
    const lab = (await import("@swingometer/bots")).randomTurn(pack, sop, "LAB", (await import("@swingometer/bots")).mulberry32(1));
    await t.hostClient.request({ t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next!, party: "LAB", ...lab });
    const s1 = await waitVersion(t, 1);
    const con = (await import("@swingometer/bots")).randomTurn(pack, s1, "CON", (await import("@swingometer/bots")).mulberry32(2));
    await p1.request({ t: "submit_turn", game: t.code, base: s1.hash, pos: s1.next!, party: "CON", ...con });
    await waitVersion(t, 2);
    await t.hostClient.next((m) => m.t === "bot_turn" && m.party === "LIB");
    // the runner disconnects
    t.hostClient.close();
    const gone = (await p1.next((m) => m.t === "runner" && m.runner === null)) as Extract<ServerMsg, { t: "runner" }>;
    expect(gone.runner).toBeNull();
    p1.send({ t: "runner_claim" });
    expect(errorOf(await p1.next((m) => m.t === "error"))).toBe("RUNNER_GRACE");
    await runInDurableObject(stubOf(t.code), (inst) => { (inst as unknown as { meta: { runnerLostAt: number } }).meta.runnerLostAt -= 31_000; });
    p1.send({ t: "runner_claim" });
    const claimed = (await p1.next((m) => m.t === "runner" && m.runner !== null)) as Extract<ServerMsg, { t: "runner" }>;
    expect(claimed.runner?.id).toBe(p1.acct.id);
    const turn = (await p1.next((m) => m.t === "bot_turn")) as Extract<ServerMsg, { t: "bot_turn" }>; // pending work is re-sent to the new runner
    expect(turn).toMatchObject({ party: "LIB", stage: "turn" });
  }, 30_000);
});

describe("manifesto stage", () => {
  it("keeps manifestos secret until the fifth arrives, then reveals them together", async () => {
    const t = await table({ humans: PARTIES, params: { rounds: 1 } });
    const sop0 = await start(t);
    const { randomTurn, mulberry32, createBot } = await import("@swingometer/bots");
    let sop = sop0;
    for (const q of PARTIES) {
      await t.humans[q]!.request({ t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next!, party: q, ...randomTurn(pack, sop, q, mulberry32(4)) });
      sop = await waitVersion(t, sop.version + 1);
    }
    expect(sop.status).toBe("manifesto");
    await t.observer.next((m) => m.t === "manifesto_status");
    const chosen: Record<string, number[]> = {};
    for (const q of PARTIES.slice(0, 4)) {
      chosen[q] = await createBot("greedy", "1.0").chooseManifesto({ pack, sop, party: q, seed: 1, budget: {} });
      const r = await t.humans[q]!.request({ t: "submit_manifesto", game: t.code, base: sop.hash, party: q, cards: chosen[q] });
      expect(r.t).toBe("accepted");
    }
    const st = (await t.observer.next((m) => m.t === "manifesto_status" && m.submitted.length === 4)) as Extract<ServerMsg, { t: "manifesto_status" }>;
    expect(Object.keys(st)).toEqual(["t", "submitted"]); // never the contents
    // nothing any client has received so far carries a manifesto; a sync shows manifestos still null
    for (const c of t.all) for (const m of c.inbox) if (m.t === "sop" || m.t === "welcome") expect((m as any).sop?.manifestos ?? null).toBeNull();
    t.observer.send({ t: "sync" });
    const synced = (await t.observer.next((m) => m.t === "sop")) as Extract<ServerMsg, { t: "sop" }>;
    expect(synced.sop.manifestos).toBeNull();
    expect(synced.sop.manifesto_submitted).toHaveLength(4);
    // a repeat is refused; the fifth reveals everything at once
    const dup = await t.humans.LAB!.request({ t: "submit_manifesto", game: t.code, base: sop.hash, party: "LAB", cards: chosen.LAB });
    expect((dup as any).code).toBe("E_ALREADY_SUBMITTED");
    chosen.GRN = await createBot("greedy", "1.0").chooseManifesto({ pack, sop, party: "GRN", seed: 1, budget: {} });
    await t.humans.GRN!.request({ t: "submit_manifesto", game: t.code, base: sop.hash, party: "GRN", cards: chosen.GRN });
    const fin = (await t.observer.next((m) => m.t === "finished")) as Extract<ServerMsg, { t: "finished" }>;
    expect(fin.sop.manifestos).toEqual(Object.fromEntries(PARTIES.map((q) => [q, [...new Set(chosen[q])].sort((a, b) => a - b)])));
  }, 60_000);
});

describe("expiry, abandonment and replacement", () => {
  it("abandons an idle lobby on its alarm, frees the players and closes the room", async () => {
    const t = await table({ humans: ["LAB", "CON"] });
    expect(await dueAlarm(t.code, { idleAt: 0 })).toBe(true);
    const g = await gameRow(t.code);
    expect(g.status).toBe("abandoned");
    expect(await memberOf(t.host.id)).toBeNull();
    await t.hostClient.next((m) => m.t === "abandoned");
    expect((await fetchWs(t.code)).status).toBe(404);
    const next = await api("/api/games", { token: t.host.token, body: {} });
    expect(next.status).toBe(200); // the host is free again
  });
  it("abandons a game in play on its idle alarm", async () => {
    const t = await table({ humans: PARTIES });
    await start(t);
    expect(await dueAlarm(t.code, { idleAt: 0 })).toBe(true);
    expect((await gameRow(t.code)).status).toBe("abandoned");
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM active_membership WHERE game_code = ?").bind(t.code).first<any>()).n).toBe(0);
  });
  it("lets the host or an administrator abandon at any stage", async () => {
    const t = await table({ humans: ["LAB", "CON"] });
    t.hostClient.send({ t: "abandon" });
    await t.hostClient.next((m) => m.t === "abandoned");
    expect((await gameRow(t.code)).status).toBe("abandoned");
    const u = await table({ humans: PARTIES });
    await start(u);
    const r = await api(`/api/admin/games/${u.code}/abandon`, { token: u.admin.token, body: { note: "stuck" } });
    expect(r.status).toBe(200);
    await u.hostClient.next((m) => m.t === "abandoned");
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM active_membership WHERE game_code = ?").bind(u.code).first<any>()).n).toBe(0);
    expect((await api(`/api/admin/games/${u.code}/abandon`, { token: u.admin.token, body: {} })).data.error).toBe("NOT_LIVE");
  });
  it("replaces an absent human with a bot, flags the game, and frees that player", async () => {
    const t = await table({ humans: ["LAB", "CON", "LIB", "REF", "GRN"], params: { rounds: 2 } });
    await start(t);
    const gone = t.humans.CON!;
    t.hostClient.send({ t: "replace_with_bot", party: "CON", bot: "greedy", version: "1.0" });
    const lob = (await t.hostClient.next((m) => m.t === "lobby" && m.lobby.replaced.length === 1)) as Extract<ServerMsg, { t: "lobby" }>;
    expect(lob.lobby.seats.CON).toEqual({ kind: "bot", bot: "greedy", version: "1.0" });
    expect(await memberOf(gone.acct.id)).toBeNull();
    const sop = lastKnown(t);
    const body = { t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next!, party: "CON", pickup: ["1a", "2a"], board: {}, happy: {} };
    expect(errorOf(await gone.request(body))).toBe("NOT_YOUR_SEAT");
  });
  it("clears a finished game's room storage after seven days", async () => {
    const t = await table({ humans: PARTIES, params: { rounds: 1 } });
    await start(t);
    await playToEnd(t);
    expect(await dueAlarm(t.code, { clearAt: 0 })).toBe(true);
    const keys = await runInDurableObject(stubOf(t.code), (_i, state) => state.storage.list().then((m) => [...m.keys()]));
    expect(keys).toEqual([]);
  }, 60_000);
});

describe("official approval rules", () => {
  it("needs a recorded decision for replaced seats or fallback moves, and refuses non-candidates", async () => {
    const admin = await makeAccount("admin");
    const host = await register(admin);
    const mk = async (code: string, candidate: number, header: object, entries: object[]) => {
      await env.DB.prepare("INSERT INTO games (code, host, status, pack_id, pack_hash, params, created, finished, results_hash, record, official_candidate) VALUES (?, ?, 'finished', 'uk2024', 'h', '{}', 1, 2, 'sha256:r', ?, ?)")
        .bind(code, host.id, JSON.stringify({ header, entries }), candidate).run();
    };
    await mk("AAAAA2", 1, { replaced: [{ party: "CON", at_version: 3 }] }, []);
    await mk("AAAAA3", 1, {}, [{ party: "LAB", bot: "random@1.0", runner: "p_x", runner_admin: false }]);
    await mk("AAAAA4", 0, {}, []);
    await mk("AAAAA5", 1, {}, [{ party: "LAB", bot: "random@1.0", runner: "p_x", runner_admin: true }]);
    const approve = (code: string, note?: string) => api(`/api/admin/games/${code}/approve`, { token: admin.token, body: { results_hash: "sha256:r", note } });
    expect((await approve("AAAAA2")).data.error).toBe("NEEDS_ADMIN_DECISION");
    expect((await approve("AAAAA2", "I checked the replacement")).status).toBe(200);
    expect((await approve("AAAAA3")).data.error).toBe("NEEDS_ADMIN_DECISION");
    expect((await approve("AAAAA4")).data.error).toBe("NOT_CANDIDATE");
    expect((await approve("AAAAA5")).status).toBe(200);
    const note = await env.DB.prepare("SELECT details FROM audit_log WHERE action = 'game.approve' AND target = 'AAAAA2'").first<any>();
    expect(JSON.parse(note.details).note).toBe("I checked the replacement");
  });
});

async function fetchWs(code: string) {
  const { SELF } = await import("cloudflare:test");
  return SELF.fetch(`https://server.test/api/games/${code}/ws`, { headers: { Upgrade: "websocket", Origin: "https://jacobtherox.github.io" } });
}
function lastKnown(t: Awaited<ReturnType<typeof table>>) { return t.sop!; }
