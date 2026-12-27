import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { autoPickCopies, verifyRecord } from "@swingometer/engine";
import type { GameRecord, ServerMsg, Sop } from "@swingometer/engine";
import { mulberry32, randomTurn } from "@swingometer/bots";
import { Client, api, makeAccount } from "./helpers";
import { dueAlarm, pack, start, table, waitVersion } from "./harness";

const PARTIES = pack.partyCodes;
const turn = (t: Awaited<ReturnType<typeof table>>, sop: Sop, q: string, seed = 1) => ({ t: "submit_turn", game: t.code, base: sop.hash, pos: sop.next!, party: q, ...randomTurn(pack, sop, q, mulberry32(seed)) });
const stub = (code: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
const room = (code: string) => runInDurableObject(stub(code), async (inst) => (inst as unknown as { load(): Promise<any> }).load());
const timerMsg = (m: ServerMsg) => m.t === "timer";

describe("move timer", () => {
  it("starts when a human's turn begins, is announced to everyone, and restarts for the next mover", async () => {
    const t = await table({ humans: PARTIES, timer: { move_seconds: 60, poll_seconds: 0 } });
    await start(t);
    const first = (await t.observer.next(timerMsg)) as Extract<ServerMsg, { t: "timer" }>;
    expect(first.timer).toMatchObject({ phase: "move", party: "LAB", seconds: 60 });
    expect(first.timer!.deadline - first.timer!.now).toBeGreaterThan(58_000);
    const sop = t.sop!;
    await t.humans.LAB!.request(turn(t, sop, "LAB"));
    const second = (await t.observer.next((m) => m.t === "timer" && m.timer?.party === "CON")) as Extract<ServerMsg, { t: "timer" }>;
    expect(second.timer).toMatchObject({ phase: "move", party: "CON" });
  });
  it("takes the placement away when time runs out, passes the turn, and leaves the pickup owed", async () => {
    const t = await table({ humans: PARTIES, timer: { move_seconds: 30, poll_seconds: 0 } });
    const sop0 = await start(t);
    expect(await dueAlarm(t.code, { clockNow: true })).toBe(true);
    const after = await waitVersion(t, 1);
    expect(after.next).toEqual([1, 2]);
    expect(after.pending).toEqual({ LAB: 2 });
    expect(Object.values(after.cards).filter((l) => l === "H:LAB")).toHaveLength(0);
    const ev = (await t.observer.next((m) => m.t === "event")) as Extract<ServerMsg, { t: "event" }>;
    expect(ev).toMatchObject({ kind: "timeout", party: "LAB" });
    // the late move is refused: the turn has gone
    const late = await t.humans.LAB!.request(turn(t, sop0, "LAB"));
    expect(late.t).toBe("rejected");
    // CON now has the clock
    const c = (await t.observer.next((m) => m.t === "timer" && m.timer?.party === "CON")) as Extract<ServerMsg, { t: "timer" }>;
    expect(c.timer!.phase).toBe("move");
  });
  it("lets the player pay the pickup late, exactly and only once", async () => {
    const t = await table({ humans: PARTIES, timer: { move_seconds: 30, poll_seconds: 0 } });
    await start(t);
    await dueAlarm(t.code, { clockNow: true });
    const sop = await waitVersion(t, 1);
    const lab = t.humans.LAB!;
    expect(((await lab.request({ t: "submit_pickup", game: t.code, party: "LAB", pickup: ["1a"] })) as any).code).toBe("E_PICKUP_COUNT");
    expect(((await lab.request({ t: "submit_pickup", game: t.code, party: "LAB", pickup: ["1a", "1b"] })) as any).code).toBe("E_FIRST_TURN_PAIR");
    expect(((await t.humans.CON!.request({ t: "submit_pickup", game: t.code, party: "LAB", pickup: ["1a", "2a"] })) as any).code).toBe("NOT_YOUR_SEAT");
    const ok = await lab.request({ t: "submit_pickup", game: t.code, party: "LAB", pickup: ["1a", "2a"] });
    expect(ok.t).toBe("accepted");
    const paid = await waitVersion(t, 2);
    expect(paid.pending).toEqual({});
    expect(paid.cards["1a"]).toBe("H:LAB");
    expect(sop.pending).toEqual({ LAB: 2 });
    const again = await lab.request({ t: "submit_pickup", game: t.code, party: "LAB", pickup: ["1a", "2a"] });
    expect(again.t).toBe("accepted"); // a byte-identical resend gets the earlier acceptance
    expect(((await lab.request({ t: "submit_pickup", game: t.code, party: "LAB", pickup: ["3a", "4a"] })) as any).code).toBe("E_NO_PENDING_PICKUP");
  });
  it("picks at random for a party that has not paid when its next turn begins", async () => {
    const t = await table({ humans: PARTIES, timer: { move_seconds: 30, poll_seconds: 0 } });
    await start(t);
    await dueAlarm(t.code, { clockNow: true }); // LAB times out (owes 2)
    let sop = await waitVersion(t, 1);
    for (const q of ["CON", "LIB", "REF", "GRN"]) { // everyone else moves normally; round 2 then starts with LAB
      await t.humans[q]!.request(turn(t, sop, q, 3));
      sop = await waitVersion(t, sop.version + 1);
    }
    // the debt is settled automatically as LAB's turn begins: that is one more version than a normal turn
    const now = await waitVersion(t, sop.version + 1);
    const ev = (await t.observer.next((m) => m.t === "event" && m.kind === "auto_pickup")) as Extract<ServerMsg, { t: "event" }>;
    expect(ev.party).toBe("LAB");
    expect(now.pending).toEqual({});
    expect(Object.values(now.cards).filter((l) => l === "H:LAB")).toHaveLength(2);
    expect(now.next).toEqual([2, 1]);
    const clock = (await t.observer.next((m) => m.t === "timer" && m.timer?.party === "LAB" && m.timer.phase === "move")) as Extract<ServerMsg, { t: "timer" }>;
    expect(clock.timer!.seconds).toBe(30);
  });
  it("does not run a clock for bot seats, and never times out a bot", async () => {
    const t = await table({ humans: ["LAB"], bots: { CON: "random", LIB: "random", REF: "random", GRN: "random" }, timer: { move_seconds: 30, poll_seconds: 0 } });
    await start(t);
    const sop = t.sop!;
    await t.hostClient.request(turn(t, sop, "LAB"));
    await waitVersion(t, 1);
    const r = await room(t.code);
    expect(r.clock).toBeNull(); // CON's seat is a bot
  });
});

describe("opinion-poll pause between rounds", () => {
  it("blocks every move while people study the poll, then returns to the first party", async () => {
    const t = await table({ humans: PARTIES, params: { rounds: 2 }, timer: { move_seconds: 60, poll_seconds: 30 } });
    let sop = await start(t);
    for (const q of PARTIES) {
      await t.humans[q]!.request(turn(t, sop, q, 5));
      sop = await waitVersion(t, sop.version + 1);
    }
    expect(sop.next).toEqual([2, 1]);
    const poll = (await t.observer.next((m) => m.t === "timer" && m.timer?.phase === "poll")) as Extract<ServerMsg, { t: "timer" }>;
    expect(poll.timer).toMatchObject({ phase: "poll", party: null, seconds: 30 });
    const blocked = await t.humans.LAB!.request(turn(t, sop, "LAB", 6));
    expect((blocked as any).code).toBe("E_POLL_WINDOW");
    // the window ends (the test fast-forwards it)
    expect(await dueAlarm(t.code, { clockNow: true })).toBe(true);
    const lab = (await t.observer.next((m) => m.t === "timer" && m.timer?.phase === "move" && m.timer.party === "LAB")) as Extract<ServerMsg, { t: "timer" }>;
    expect(lab.timer!.seconds).toBe(60);
    const ok = await t.humans.LAB!.request(turn(t, sop, "LAB", 6));
    expect(ok.t).toBe("accepted");
  });
  it("still lets a party pay an owed pickup during the pause, and settles debts when the pause ends", async () => {
    const t = await table({ humans: PARTIES, params: { rounds: 2 }, timer: { move_seconds: 30, poll_seconds: 30 } });
    let sop = await start(t);
    await dueAlarm(t.code, { clockNow: true }); // LAB times out
    sop = await waitVersion(t, 1);
    for (const q of ["CON", "LIB", "REF"]) { await t.humans[q]!.request(turn(t, sop, q, 7)); sop = await waitVersion(t, sop.version + 1); }
    await dueAlarm(t.code, { clockNow: true }); // GRN times out: the round ends
    sop = await waitVersion(t, sop.version + 1);
    expect(sop.pending).toEqual({ LAB: 2, GRN: 2 }); // round 1 is each party's first turn
    await t.observer.next((m) => m.t === "timer" && m.timer?.phase === "poll");
    const grn = await t.humans.GRN!.request({ t: "submit_pickup", game: t.code, party: "GRN", pickup: autoPickCopies(sop, "GRN") });
    expect(grn.t).toBe("accepted"); // allowed during the pause
    const paid = await waitVersion(t, sop.version + 1);
    expect(paid.pending).toEqual({ LAB: 2 });
    await dueAlarm(t.code, { clockNow: true }); // the pause ends: LAB's debt is settled before its turn
    const settled = await waitVersion(t, paid.version + 1);
    await t.observer.next((m) => m.t === "event" && m.kind === "auto_pickup" && m.party === "LAB");
    expect(settled.pending).toEqual({});
  });
  it("records timeouts and both kinds of pickup so that the sealed game replays exactly", async () => {
    const t = await table({ humans: PARTIES, params: { rounds: 1 }, timer: { move_seconds: 30, poll_seconds: 0 } });
    let sop = await start(t);
    await dueAlarm(t.code, { clockNow: true }); // LAB times out
    sop = await waitVersion(t, 1);
    for (const q of ["CON", "LIB", "REF"]) { await t.humans[q]!.request(turn(t, sop, q, 9)); sop = await waitVersion(t, sop.version + 1); }
    await t.humans.GRN!.request(turn(t, sop, "GRN", 9));
    sop = await waitVersion(t, sop.version + 1);
    expect(sop.status).toBe("manifesto");
    expect(sop.pending).toEqual({ LAB: 2 });
    sop = await waitVersion(t, sop.version + 1); // LAB's debt is settled automatically as play ends
    expect(sop.pending).toEqual({});
    t.sop = sop;
    const man = sop;
    const { createBot } = await import("@swingometer/bots");
    for (const q of PARTIES) {
      const cards = await createBot("greedy", "1.0").chooseManifesto({ pack, sop: man, party: q, seed: 1, budget: {} });
      await t.humans[q]!.request({ t: "submit_manifesto", game: t.code, base: man.hash, party: q, cards });
    }
    await t.observer.next((m) => m.t === "finished");
    const g = await env.DB.prepare("SELECT record, ranked FROM games WHERE code = ?").bind(t.code).first<any>();
    const record = JSON.parse(g.record) as GameRecord;
    const kinds = record.entries.map((e: any) => e.type ?? (e.manifesto ? "manifesto" : "turn"));
    expect(kinds).toContain("timeout"); expect(kinds).toContain("auto_pickup");
    expect(verifyRecord(pack, record).ok).toBe(true);
    expect(record.header.timer).toEqual({ move_seconds: 30, poll_seconds: 0 });
    expect(record.header.ranked).toBe(false);
  }, 60_000);
});

describe("ranked and unranked games (AMENDMENTS P4)", () => {
  it("creates ranked games only with the allowed rounds and turn times, and says so in the game's description", async () => {
    const admin = await makeAccount("admin");
    const mk = (body: object) => api("/api/games", { token: admin.token, body });
    const bad1 = await mk({ ranked: true, params: { rounds: 8 } });
    expect(bad1.status).toBe(400); expect(bad1.data.message).toMatch(/7 or 10 rounds/);
    const bad2 = await mk({ ranked: true, timer: { move_seconds: 45, poll_seconds: 30 } });
    expect(bad2.status).toBe(400); expect(bad2.data.message).toMatch(/per turn/);
    const bad3 = await mk({ ranked: true, params: { policy_mult: 5 } });
    expect(bad3.status).toBe(400); expect(bad3.data.message).toMatch(/standard scoring/);
    const good = await mk({ ranked: true, params: { rounds: 7 }, timer: { move_seconds: 180, poll_seconds: 30 } });
    expect(good.status).toBe(200);
    const info = await api(`/api/games/${good.data.code}`, { token: admin.token });
    expect(info.data).toMatchObject({ ranked: true, params: { rounds: 7 }, timer: { move_seconds: 180, poll_seconds: 30 } });
    expect((await env.DB.prepare("SELECT ranked FROM games WHERE code = ?").bind(good.data.code).first<any>()).ranked).toBe(1);
  });
  it("defaults a ranked game to 10 rounds and one minute a turn, and an unranked game to the flexible defaults", async () => {
    const a = await makeAccount("admin"), b = await makeAccount("admin");
    const r = await api("/api/games", { token: a.token, body: { ranked: true } });
    const u = await api("/api/games", { token: b.token, body: {} });
    expect((await api(`/api/games/${r.data.code}`, { token: a.token })).data).toMatchObject({ ranked: true, params: { rounds: 10 }, timer: { move_seconds: 60, poll_seconds: 30 } });
    expect((await api(`/api/games/${u.data.code}`, { token: b.token })).data).toMatchObject({ ranked: false, params: { rounds: 8 }, timer: { move_seconds: 90, poll_seconds: 30 } });
  });
  it("enforces the same limits in the lobby, and lets unranked hosts choose flexibly", async () => {
    const r = await table({ humans: ["LAB"], ranked: true, params: { rounds: 10 }, timer: { move_seconds: 60, poll_seconds: 30 } });
    const h = r.hostClient;
    /** Send, then return the first lobby or error push that arrives afterwards. */
    const reply = async (c: Client, msg: Record<string, unknown>) => { await new Promise((x) => setTimeout(x, 300)); c.inbox.length = 0; c.send(msg); return (await c.next((m) => m.t === "error" || m.t === "lobby")) as any; };
    const err = (msg: Record<string, unknown>) => reply(h, msg);
    expect((await err({ t: "set_params", params: { rounds: 8 } })).code).toBe("E_SETTINGS");
    expect((await err({ t: "set_params", params: { policy_mult: 9 } })).code).toBe("E_SETTINGS");
    expect((await err({ t: "set_timer", move_seconds: 45, poll_seconds: 30 })).code).toBe("E_SETTINGS");
    expect((await err({ t: "set_timer", move_seconds: 60, poll_seconds: 10 })).code).toBe("E_SETTINGS");
    const okMsg = await err({ t: "set_timer", move_seconds: 120, poll_seconds: 30 });
    expect(okMsg.t).toBe("lobby"); expect(okMsg.lobby.timer.move_seconds).toBe(120); expect(okMsg.lobby.ranked).toBe(true);
    const okRounds = await err({ t: "set_params", params: { rounds: 7 } });
    expect(okRounds.lobby.params.rounds).toBe(7);
    expect(JSON.parse((await env.DB.prepare("SELECT timer FROM games WHERE code = ?").bind(r.code).first<any>()).timer).move_seconds).toBe(120);
    const u = await table({ humans: ["LAB"], params: { rounds: 3 } });
    const free = (msg: Record<string, unknown>) => reply(u.hostClient, msg);
    expect((await free({ t: "set_timer", move_seconds: 45, poll_seconds: 12 })).lobby.timer).toEqual({ move_seconds: 45, poll_seconds: 12 });
    expect((await free({ t: "set_timer", move_seconds: 0, poll_seconds: 0 })).lobby.timer).toEqual({ move_seconds: 0, poll_seconds: 0 });
    expect((await free({ t: "set_timer", move_seconds: 5, poll_seconds: 0 })).code).toBe("E_SETTINGS");
    expect((await free({ t: "set_params", params: { rounds: 4, frs_enabled: false } })).lobby.params.rounds).toBe(4);
  });
  it("is fixed for the life of the game: the lobby tells everyone, and a non-host cannot change it", async () => {
    const t = await table({ humans: ["LAB", "CON"], ranked: true, params: { rounds: 10 }, timer: { move_seconds: 60, poll_seconds: 30 } });
    const con = t.humans.CON!;
    con.send({ t: "set_timer", move_seconds: 30, poll_seconds: 30 });
    expect(((await con.next((m) => m.t === "error")) as any).code).toBe("NOT_HOST");
    const w = con.welcome!;
    expect(w.lobby.ranked).toBe(true); expect(w.lobby.params.rounds).toBe(10); expect(w.lobby.timer.move_seconds).toBe(60);
  });
});
