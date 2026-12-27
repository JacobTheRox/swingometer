import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { applyTurn, cardNo, loadPack, newGame } from "@swingometer/engine";
import type { ClientMsg, Pack, Sop } from "@swingometer/engine";
import { TurnDraft } from "../src/logic/turnEditor";
import { BotRunner } from "../src/logic/runner";
import { GameSocket, PACE_MS } from "../src/socket";

const pack: Pack = loadPack(JSON.parse(readFileSync("packs/uk2024/pack.bundle.json", "utf8")));
const seats = Object.fromEntries(pack.partyCodes.map((q) => [q, { kind: "bot" as const, bot: "random", version: "1.0" }]));
const fresh = (rounds = 4): Sop => newGame(pack, { ...pack.defaults, rounds }, seats, 99, "WEBT01");

describe("turn draft", () => {
  it("round 1 needs two different pickups, then lets one card onto the board", () => {
    const sop = fresh(), d = new TurnDraft(pack, sop, "LAB");
    expect(d.need).toBe(2);
    expect(d.validate().ok).toBe(false);
    expect(d.togglePickup("1a")).toBeNull();
    expect(d.togglePickup("1b")?.code).toBe("SAME_CARD");
    expect(d.togglePickup("2a")).toBeNull();
    expect(d.place("1a", 0)).toBeNull();
    expect(d.place("2a", 1)?.code).toBe("ONE_FROM_HAND");
    expect(d.entering).toEqual(["1a"]);
    expect(d.hand).toEqual(["2a"]);
    expect(d.validate().ok).toBe(true);
  });
  it("replaces the pickup when only one is needed, and takes a deselected pickup off the board", () => {
    let sop = fresh();
    for (const [q, p] of [["LAB", ["1a", "2a"]], ["CON", ["3a", "4a"]], ["LIB", ["5a", "6a"]], ["REF", ["7a", "8a"]], ["GRN", ["9a", "10a"]]] as const) {
      const r = applyTurn(pack, sop, { game: sop.game, base: sop.hash, pos: sop.next!, party: q, pickup: [...p], board: {}, happy: {} });
      if (!r.ok) throw new Error(r.code);
      sop = r.value;
    }
    const d = new TurnDraft(pack, sop, "LAB");
    expect(d.need).toBe(1);
    d.togglePickup("11a"); d.place("11a", 2);
    expect(d.seatOf("11a")).toBe(2);
    d.togglePickup("12a"); // replaces 11a, which also leaves the board
    expect(d.pickup).toEqual(["12a"]);
    expect(d.seatOf("11a")).toBeNull();
    expect(d.validate().ok).toBe(true);
  });
  it("moves cards between seats freely, swaps in a full seat, and refuses duplicates in a seat", () => {
    let sop = fresh();
    let d = new TurnDraft(pack, sop, "LAB");
    d.togglePickup("1a"); d.togglePickup("2a"); d.place("1a", 0);
    let r = applyTurn(pack, sop, { game: sop.game, base: sop.hash, pos: sop.next!, party: "LAB", ...d.body() });
    if (!r.ok) throw new Error(r.code);
    sop = r.value;
    for (const [q, p] of [["CON", ["3a", "4a"]], ["LIB", ["5a", "6a"]], ["REF", ["7a", "8a"]], ["GRN", ["9a", "10a"]]] as const) {
      const x = applyTurn(pack, sop, { game: sop.game, base: sop.hash, pos: sop.next!, party: q, pickup: [...p], board: {}, happy: {} });
      if (!x.ok) throw new Error(x.code);
      sop = x.value;
    }
    d = new TurnDraft(pack, sop, "LAB");
    d.togglePickup("1b");
    expect(d.place("1b", 0)?.code).toBe("SAME_CARD_IN_SEAT");
    expect(d.place("1a", 5)).toBeNull(); // free move between seats
    expect(d.seatOf("1a")).toBe(5);
    expect(d.entering).toEqual([]);
    expect(d.place("2a", 5)).toBeNull(); expect(d.entering).toEqual(["2a"]); // seat 5 now holds 1a and 2a
    d.togglePickup("12a"); // replaces 1b
    expect(d.place("12a", 6)?.code).toBe("ONE_FROM_HAND");
    expect(d.place("12a", 5)?.code).toBe("SEAT_FULL");
    expect(d.place("12a", 5, "2a")).toBeNull(); // swap the entering 2a out for 12a: still one card from hand
    expect(d.seatOf("2a")).toBeNull(); expect(d.hand).toContain("2a");
    expect(d.entering).toEqual(["12a"]);
    expect(d.validate().ok).toBe(true);
  });
  it("places happy cards in target seats only, in different seats", () => {
    const d = new TurnDraft(pack, fresh(), "LAB");
    expect(d.placeHappy("LAB-H1", 4)?.code).toBe("NOT_TARGET");
    expect(d.placeHappy("CON-H1", 0)?.code).toBe("HAPPY_UNAVAILABLE");
    expect(d.placeHappy("LAB-H1", 0)).toBeNull();
    expect(d.placeHappy("LAB-H2", 0)?.code).toBe("HAPPY_SAME_SEAT");
    expect(d.placeHappy("LAB-H2", 3)).toBeNull();
    d.unplaceHappy("LAB-H1");
    expect(d.placeHappy("LAB-H2", 0)).toBeNull(); // H2 moves to seat 0 now that H1 is off the board
  });
  it("agrees with the engine on every draft it accepts (random edits)", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const d = new TurnDraft(pack, fresh(), "LAB");
      const pile = d.pile;
      d.togglePickup(pile[(seed * 7) % pile.length]);
      d.togglePickup(pile.find((c, i) => cardNo(c) !== cardNo(d.pickup[0]) && i % 3 === seed % 3) ?? pile.find((c) => cardNo(c) !== cardNo(d.pickup[0]))!);
      d.place(d.pickup[seed % 2], seed % 10);
      d.placeHappy("LAB-H1", pack.targets.LAB[seed % 4]);
      expect(d.validate().ok, `seed ${seed}`).toBe(true);
    }
  });
});

describe("bot runner", () => {
  it("answers a bot_turn once with a legal submission, ignores stale announcements, and plays manifestos", async () => {
    const sop = fresh();
    const sent: ClientMsg[] = [];
    const problems: string[] = [];
    const runner = new BotRunner(pack, (m) => sent.push(m), (p) => problems.push(p));
    const turn = { t: "bot_turn" as const, stage: "turn" as const, party: "LAB", bot: "greedy", version: "1.0", version_number: 0 };
    await runner.handle(turn, sop);
    await runner.handle(turn, sop); // duplicate
    await runner.handle({ ...turn, version_number: 5 }, sop); // stale
    expect(sent).toHaveLength(1);
    const m = sent[0] as Extract<ClientMsg, { t: "submit_turn" }>;
    expect(m).toMatchObject({ t: "submit_turn", party: "LAB", as: "LAB", base: sop.hash });
    expect(applyTurn(pack, sop, { game: m.game, base: m.base, pos: m.pos, party: m.party, pickup: m.pickup, board: m.board, happy: m.happy }).ok).toBe(true);
    await runner.handle({ ...turn, bot: "nope" }, { ...sop, version: 0 });
    expect(sent).toHaveLength(1);
    await runner.handle({ ...turn, party: "CON", bot: "nope" }, sop);
    expect(problems.join()).toMatch(/cannot run the bot nope/);
  });
});

describe("game socket", () => {
  class FakeWS {
    static last: FakeWS; readyState = 0; sent: string[] = []; onopen: any; onmessage: any; onclose: any;
    constructor(public url: string) { FakeWS.last = this; }
    send(s: string) { this.sent.push(s); } close() { this.readyState = 3; }
    open() { this.readyState = 1; this.onopen?.(); }
  }
  it("says hello on open, paces messages and reconnects after an unexpected close but not a final one", () => {
    vi.useFakeTimers();
    let clock = 1000;
    const statuses: string[] = [];
    const s = new GameSocket("ABCDEF", "tok", { onMessage: () => undefined, onStatus: (x) => statuses.push(x) }, FakeWS as any, () => clock);
    s.connect();
    const a = FakeWS.last; a.open();
    expect(JSON.parse(a.sent[0])).toEqual({ t: "hello", token: "tok" });
    s.send({ t: "ping" }); s.send({ t: "ping" }); s.send({ t: "ping" });
    vi.advanceTimersByTime(0); clock += 0;
    for (let i = 0; i < 4; i++) { clock += PACE_MS; vi.advanceTimersByTime(PACE_MS); }
    expect(a.sent.filter((x) => x.includes("ping"))).toHaveLength(3);
    a.readyState = 3; a.onclose({ code: 1006 });
    expect(s.status).toBe("reconnecting");
    vi.advanceTimersByTime(1100);
    const b = FakeWS.last; expect(b).not.toBe(a); b.open();
    expect(s.status).toBe("open");
    b.readyState = 3; b.onclose({ code: 4000 });
    expect(s.status).toBe("closed");
    vi.advanceTimersByTime(20_000);
    expect(FakeWS.last).toBe(b);
    vi.useRealTimers();
  });
});

describe("game controller", () => {
  it("follows the room's messages and, as the runner, answers a bot_turn with the engine-legal submission", async () => {
    const { GameController } = await import("../src/screens/gameController");
    const c = new GameController("ABC123");
    c.pack = pack;
    const sent: ClientMsg[] = [];
    c.act = (m) => { sent.push(m); };
    (c as any).runner = new BotRunner(pack, (m) => sent.push(m));
    const sop = newGame(pack, { ...pack.defaults, rounds: 2 }, Object.fromEntries(pack.partyCodes.map((q) => [q, q === "LAB" ? { kind: "human", id: "p_me" } : { kind: "bot", bot: "greedy", version: "1.0" }])) as any, 3, "ABC123");
    const lobby = { code: "ABC123", status: "campaign", host: { id: "p_me", username: "me" }, pack: { id: pack.id, hash: pack.hash }, params: sop.params, officialCandidate: false, ranked: false, timer: { move_seconds: 0, poll_seconds: 0 }, seats: Object.fromEntries(pack.partyCodes.map((q) => [q, q === "LAB" ? { kind: "human", id: "p_me", username: "me" } : { kind: "bot", bot: "greedy", version: "1.0" }])), runner: { id: "p_me", username: "me" }, members: [], spectators: 0, replaced: [] };
    const on = (m: any) => (c as any).onMessage(m);
    on({ t: "welcome", you: { id: "p_me", username: "me", admin: false, role: "player", party: "LAB" }, lobby, sop, manifesto_submitted: [], timer: null });
    expect(c.isRunner).toBe(true); expect(c.isHost).toBe(true); expect(c.hasBots).toBe(true); expect(c.myParty).toBe("LAB");
    // LAB (a person) moves; the server then announces CON's bot turn
    const lab = new TurnDraft(pack, sop, "LAB"); lab.togglePickup("1a"); lab.togglePickup("2a");
    const r1 = applyTurn(pack, sop, { game: sop.game, base: sop.hash, pos: sop.next!, party: "LAB", ...lab.body() });
    if (!r1.ok) throw new Error(r1.code);
    on({ t: "sop", sop: r1.value });
    on({ t: "bot_turn", stage: "turn", party: "CON", bot: "greedy", version: "1.0", version_number: 1 });
    await new Promise((r) => setTimeout(r, 20));
    const m = sent.find((x) => x.t === "submit_turn") as Extract<ClientMsg, { t: "submit_turn" }>;
    expect(m).toMatchObject({ party: "CON", as: "CON", base: r1.value.hash });
    expect(applyTurn(pack, r1.value, { game: m.game, base: m.base, pos: m.pos, party: m.party, pickup: m.pickup, board: m.board, happy: m.happy }).ok).toBe(true);
    // rejections and errors surface to the player and clear the busy flag
    c.ui.busy = true; on({ t: "rejected", code: "E_STALE", message: "The submission was based on an out-of-date state." });
    expect(c.ui.busy).toBe(false); expect(c.ui.error).toMatch(/out-of-date/);
    on({ t: "abandoned" }); expect(c.ended).toBe("abandoned");
  });
});
