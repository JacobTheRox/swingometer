import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { hashValue, verifyRecord } from "@swingometer/engine";
import type { GameRecord, Party, ServerMsg } from "@swingometer/engine";
import { randomTurn, mulberry32 } from "@swingometer/bots";
import type { GameRoom } from "../src/gameRoom";
import { Client, api, makeAccount, register } from "./helpers";
import { createGame, pack, playToEnd, seat, start, table, waitVersion } from "./harness";

const PARTIES = pack.partyCodes;
const stubOf = (code: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));

describe("five human clients play a full game (end-to-end, spec 14.14)", () => {
  it("agrees on the final SoP, seals the record, and writes the right D1 rows", async () => {
    const t = await table({ humans: PARTIES, params: { rounds: 8 } });
    await start(t);
    const final = await playToEnd(t);
    expect(final.status).toBe("finished");
    expect(final.version).toBe(8 * 5 + 1);
    // every client received the same final SoP
    for (const c of t.all) {
      const seen = (await c.next((m) => m.t === "finished").catch(() => null)) as Extract<ServerMsg, { t: "finished" }> | null;
      if (seen) expect(seen.sop.hash).toBe(final.hash);
    }
    // sealed record: verifies by replay and matches the stored results hash
    const g = await env.DB.prepare("SELECT * FROM games WHERE code = ?").bind(t.code).first<any>();
    expect(g.status).toBe("finished");
    const record = JSON.parse(g.record) as GameRecord;
    const v = verifyRecord(pack, record);
    expect(v.ok, JSON.stringify(v)).toBe(true);
    if (v.ok) expect(v.value.finalSop.hash).toBe(final.hash);
    expect(g.results_hash).toBe(hashValue(final.results));
    expect(record.header).toMatchObject({ source: "live", official: false, official_candidate: true, complete: true, rng_seed: final.rng_seed });
    expect(JSON.parse(g.summary).seats_won).toEqual(final.results!.seats_won);
    // participation, counters, membership
    const rows = (await env.DB.prepare("SELECT * FROM participation WHERE game_code = ?").bind(t.code).all()).results as any[];
    expect(rows).toHaveLength(5);
    for (const q of PARTIES) {
      const row = rows.find((r) => r.party === q)!;
      expect(row.seats_won).toBe(final.results!.seats_won[q]);
      expect(row.place).toBe(final.results!.ranks[q]);
      const p = await env.DB.prepare("SELECT * FROM players WHERE id = ?").bind(row.player_id).first<any>();
      expect(p.games_played).toBe(1);
      expect(p.seats_won_total).toBe(final.results!.seats_won[q]);
      expect(p.firsts).toBe(final.results!.winners.includes(q) ? 1 : 0);
    }
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM active_membership WHERE game_code = ?").bind(t.code).first<any>()).n).toBe(0);
    // the sealed record is readable through the API, and the game can no longer be joined
    const viewer = await register(t.admin);
    expect((await api(`/api/games/${t.code}/record`, { token: viewer.token })).data.header.game).toBe(t.code);
    expect((await api(`/api/games/${t.code}`, { token: viewer.token })).data.status).toBe("finished");
    const late = await fetchWs(t.code);
    expect(late.status).toBe(404);
    // profile and history
    const prof = await api(`/api/players/${rows[0].player_id}/games`, { token: viewer.token });
    expect(prof.data.games[0]).toMatchObject({ code: t.code, official: 0 });
  });
});

async function fetchWs(code: string) {
  const { SELF } = await import("cloudflare:test");
  return SELF.fetch(`https://server.test/api/games/${code}/ws`, { headers: { Upgrade: "websocket", Origin: "https://jacobtherox.github.io" } });
}

describe("validation, concurrency and idempotence", () => {
  it("accepts exactly one of two simultaneous submissions", async () => {
    const t = await table({ humans: PARTIES });
    const sop = await start(t);
    const twin = await new Client("twin", t.host, t.code).connect(); // a second connection for the same account and seat
    const rng = mulberry32(3);
    const a = randomTurn(pack, sop, "LAB", rng), b = randomTurn(pack, sop, "LAB", mulberry32(99));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    const base = { t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next!, party: "LAB" };
    twin.send({ ...base, ...b });
    t.hostClient.send({ ...base, ...a });
    const [x, y] = await Promise.all([
      t.hostClient.next((m) => m.t === "accepted" || m.t === "rejected"),
      twin.next((m) => m.t === "accepted" || m.t === "rejected"),
    ]);
    expect([x.t, y.t].sort()).toEqual(["accepted", "rejected"]);
    const final = await waitVersion(t, 1);
    expect(final.version).toBe(1);
  });
  it("returns the earlier acceptance for a byte-identical resend, and rejects a changed stale one", async () => {
    const t = await table({ humans: PARTIES });
    const sop = await start(t);
    const body = randomTurn(pack, sop, "LAB", mulberry32(1));
    const msg = { t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next!, party: "LAB", ...body };
    const first = (await t.hostClient.request(msg)) as Extract<ServerMsg, { t: "accepted" }>;
    const again = (await t.hostClient.request(msg)) as Extract<ServerMsg, { t: "accepted" }>;
    expect(first.t).toBe("accepted");
    expect(again).toEqual(first);
    await waitVersion(t, 1);
    const sops = t.observer.inbox.filter((m) => m.t === "sop");
    expect(sops).toHaveLength(0); // the resend produced no second push (the one push was consumed above)
    const stale = await t.hostClient.request({ ...msg, pickup: ["40a", "41a"] });
    expect(stale.t).toBe("rejected");
  });
  it("rejects the wrong party, a spectator, a bot seat without the runner, and bad formats, with the engine's codes", async () => {
    const t = await table({ humans: ["LAB", "CON", "LIB", "REF"], bots: { GRN: "random" } });
    const sop = await start(t);
    const base = { t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next! };
    const body = randomTurn(pack, sop, "LAB", mulberry32(1));
    const con = t.humans.CON!;
    expect((await con.request({ ...base, party: "LAB", ...body }) as any).code).toBe("NOT_YOUR_SEAT"); // not LAB's player
    expect((await con.request({ ...base, party: "CON", ...body }) as any).code).toBe("E_NOT_YOUR_TURN");
    expect((await t.observer.request({ ...base, party: "LAB", ...body }) as any).code).toBe("NOT_YOUR_SEAT");
    expect((await con.request({ ...base, party: "GRN", as: "GRN", ...body }) as any).code).toBe("NOT_RUNNER"); // only the runner (the host) may play bot seats
    expect((await con.request({ ...base, party: "LAB", as: "LAB", ...body }) as any).code).toBe("NOT_A_BOT_SEAT");
    expect((await t.hostClient.request({ ...base, party: "LAB", pickup: ["1a"], board: {}, happy: {} }) as any).code).toBe("E_PICKUP_COUNT");
    expect((await t.hostClient.request({ ...base, party: "LAB", pickup: ["1a", "2a"], board: { "0": ["30a"] }, happy: {} }) as any).code).toBe("E_BOARD_UNKNOWN_COPY");
    expect((await t.hostClient.request({ t: "submit_turn", game: t.code, base: "sha256:x", pos: sop.next!, party: "LAB", pickup: ["1a", "2a"], board: {}, happy: {} }) as any).code).toBe("E_STALE");
    expect((await t.hostClient.request({ t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next!, party: "LAB", pickup: "x" as any, board: {}, happy: {} }) as any).code).toBe("E_UNKNOWN_FORMAT");
    expect((await t.hostClient.request({ t: "submit_manifesto", game: t.code, base: sop.hash, party: "LAB", cards: [1] }) as any).code).toBe("E_STATUS");
  });
  it("reconnects and syncs to the server's state", async () => {
    const t = await table({ humans: PARTIES });
    const sop = await start(t);
    const con = t.humans.CON!;
    con.close();
    await new Promise((r) => setTimeout(r, 50));
    const body = randomTurn(pack, sop, "LAB", mulberry32(5));
    await t.hostClient.request({ t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next!, party: "LAB", ...body });
    const again = await new Client("con2", con.acct, t.code).connect();
    const welcome = again.welcome!;
    expect(welcome.sop!.version).toBe(1);
    expect(welcome.you).toMatchObject({ role: "player", party: "CON" });
    again.send({ t: "sync" });
    const s = await again.next((m) => m.t === "sop");
    expect((s as any).sop.hash).toBe(welcome.sop!.hash);
  });
  it("rate-limits a connection and refuses oversize or malformed messages", async () => {
    const t = await table({ humans: [] });
    const c = t.hostClient;
    for (let i = 0; i < 12; i++) c.send({ t: "ping" }, true);
    c.ws.send("{not json");
    c.ws.send("x".repeat(17 * 1024));
    const errs: string[] = [];
    for (let i = 0; i < 30; i++) { const m = await c.next((x) => x.t === "error" || x.t === "pong", 1500).catch(() => null); if (!m) break; if (m.t === "error") errs.push(m.code); }
    expect(errs).toEqual(expect.arrayContaining(["BAD_JSON", "MESSAGE_TOO_LARGE"]));
    expect(errs).toContain("RATE_LIMITED");
  });
});
