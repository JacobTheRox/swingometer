import { describe, expect, it } from "vitest";
import { applyManifesto, applyTurn, balancedSubsetExists, coinIndex, fptpSeats1, newGame, resolveParams, revealAndFinish, validateManifesto } from "@swingometer/engine";
import type { Sop } from "@swingometer/engine";
import { SEATS, code, fresh, pack, pass, passToManifesto, step, sub } from "./helpers";

const apply = (sop: Sop, over = {}) => applyTurn(pack, sop, sub(sop, over));
const passN = (sop: Sop, n: number) => { for (let i = 0; i < n; i++) sop = pass(sop); return sop; };

describe("R1 turn order, position, status; R9 staleness", () => {
  it("accepts the right party and position", () => expect(code(apply(fresh()))).toBe("ok"));
  it("rejects the wrong party or position", () => {
    expect(code(apply(fresh(), { party: "CON" }))).toBe("E_NOT_YOUR_TURN");
    expect(code(apply(fresh(), { pos: [1, 2] }))).toBe("E_NOT_YOUR_TURN");
  });
  it("rejects a stale base", () => expect(code(apply(fresh(), { base: "sha256:" + "0".repeat(64) }))).toBe("E_STALE"));
  it("rejects turns outside the campaign", () => expect(code(applyTurn(pack, passToManifesto(), sub(fresh())))).toBe("E_STATUS"));
  it("rejects malformed submissions and other games", () => {
    expect(code(apply(fresh(), { game: "NOPE" }))).toBe("E_UNKNOWN_FORMAT");
    expect(code(apply(fresh(), { pickup: undefined as never }))).toBe("E_UNKNOWN_FORMAT");
  });
});

describe("R2 pickups", () => {
  it("needs exactly two different cards in round 1 and one afterwards", () => {
    expect(code(apply(fresh(), { pickup: ["1a"] }))).toBe("E_PICKUP_COUNT");
    expect(code(apply(fresh(), { pickup: ["1a", "1a"] }))).toBe("E_PICKUP_COUNT");
    expect(code(apply(fresh(), { pickup: ["1a", "1b"] }))).toBe("E_FIRST_TURN_PAIR");
    const r2 = passN(fresh(), 5);
    expect(r2.next).toEqual([2, 1]);
    expect(code(apply(r2, { pickup: ["20a", "21a"] }))).toBe("E_PICKUP_COUNT");
    expect(code(apply(r2, { pickup: ["30a"] }))).toBe("ok");
  });
  it("only allows copies in the pile", () => {
    const s = step(fresh());
    expect(code(apply(s, { pickup: ["1a", "30a"] }))).toBe("E_PICKUP_NOT_IN_PILE");
    expect(code(apply(s, { pickup: ["99a", "30a"] }))).toBe("E_PICKUP_NOT_IN_PILE");
  });
  it("lets a party take both copies of a card on later turns (denial)", () => {
    let t = step(fresh(), { pickup: ["1a", "2a"] }); // LAB holds 1a
    for (const p of [["10a", "11a"], ["12a", "13a"], ["14a", "15a"], ["16a", "17a"]]) t = step(t, { pickup: p });
    expect(t.next).toEqual([2, 1]);
    expect(code(apply(t, { pickup: ["1b"] }))).toBe("ok");
  });
});

describe("R3 R4 R5 R6 board", () => {
  it("moves one copy from hand to board and returns the rest to hand", () => {
    const s = step(fresh(), { board: { "0": ["1a"] } });
    expect(s.cards["1a"]).toBe("B:LAB:0");
    expect(s.cards["2a"]).toBe("H:LAB");
  });
  it("rejects unknown seats, seat overflow, same card twice, unavailable and duplicate copies", () => {
    expect(code(apply(fresh(), { board: { "10": ["1a"] } }))).toBe("E_SEAT_UNKNOWN");
    expect(code(apply(fresh(), { board: { x: ["1a"] } }))).toBe("E_SEAT_UNKNOWN");
    expect(code(apply(fresh(), { board: { "0": ["1a", "2a", "3a"] } }))).toBe("E_SEAT_CAP");
    expect(code(apply(fresh(), { board: { "0": ["14a", "14b"] } }))).toBe("E_SAME_CARD_IN_SEAT");
    expect(code(apply(fresh(), { board: { "0": ["5a"] } }))).toBe("E_BOARD_UNKNOWN_COPY");
    expect(code(apply(fresh(), { board: { "0": ["1a"], "1": ["1a"] } }))).toBe("E_BOARD_DUPLICATE");
  });
  it("allows at most one hand-to-board move (R5)", () => {
    expect(code(apply(fresh(), { board: { "0": ["1a"], "1": ["2a"] } }))).toBe("E_TOO_MANY_HAND_TO_BOARD");
  });
  it("counts a swap as the one move, and lets cards move between seats or leave for free", () => {
    let s = step(fresh(), { board: { "0": ["1a"] } }); // LAB: 1a on board, 2a in hand
    s = passN(s, 4);
    // swap: 2a in, 1a out
    expect(code(apply(s, { board: { "0": ["2a"] } }))).toBe("ok");
    const swapped = step(s, { board: { "0": ["2a"] } });
    expect(swapped.cards["1a"]).toBe("H:LAB");
    // moving between seats does not count; neither does removing
    expect(code(apply(s, { board: { "4": ["1a"] } }))).toBe("ok");
    expect(code(apply(s, { board: {} }))).toBe("ok");
    // swap plus a second entering copy is too many
    expect(code(apply(s, { pickup: ["30a"], board: { "0": ["2a"], "1": ["30a"] } }))).toBe("E_TOO_MANY_HAND_TO_BOARD");
  });
  it("keeps a placed copy scoring per round and snapshots at the end of the round", () => {
    const s = passN(step(fresh(), { board: { "0": ["1a"] } }), 4);
    expect(s.rounds_done).toHaveLength(1);
    expect(s.rounds_done[0]).toEqual({ LAB: { "0": ["1a"] } });
    expect(s.next).toEqual([2, 1]);
  });
});

describe("R7 happy cards", () => {
  it("places one or both happy cards in target seats, in different seats, permanently", () => {
    const one = step(fresh(), { happy: { "LAB-H1": 0 } });
    expect(one.happy["LAB-H1"]).toEqual([0, 1]);
    const both = step(fresh(), { happy: { "LAB-H1": 0, "LAB-H2": 3 } });
    expect(both.happy["LAB-H2"]).toEqual([3, 1]);
  });
  it("rejects bad placements", () => {
    expect(code(apply(fresh(), { happy: { "LAB-H1": 4 } }))).toBe("E_HAPPY_SEAT_NOT_TARGET");
    expect(code(apply(fresh(), { happy: { "CON-H1": 0 } }))).toBe("E_HAPPY_NOT_AVAILABLE");
    expect(code(apply(fresh(), { happy: { "LAB-H9": 0 } }))).toBe("E_HAPPY_NOT_AVAILABLE");
    expect(code(apply(fresh(), { happy: { "LAB-H1": 0, "LAB-H2": 0 } }))).toBe("E_HAPPY_SAME_SEAT");
    const placed = passN(step(fresh(), { happy: { "LAB-H1": 0 } }), 4);
    expect(code(apply(placed, { happy: { "LAB-H1": 1 } }))).toBe("E_HAPPY_NOT_AVAILABLE"); // permanent
    expect(code(apply(placed, { happy: { "LAB-H2": 0 } }))).toBe("E_HAPPY_SAME_SEAT"); // earlier placement counts
    expect(code(apply(placed, { happy: { "LAB-H2": 1 } }))).toBe("ok");
  });
});

describe("R8 and purity", () => {
  it("never mutates its input and never touches other parties' cards", () => {
    const s = fresh();
    const before = JSON.stringify(s);
    const n = step(s, { board: { "0": ["1a"] }, happy: { "LAB-H1": 0 } });
    expect(JSON.stringify(s)).toBe(before);
    for (const [c, l] of Object.entries(n.cards)) if (!["1a", "2a"].includes(c)) expect(l).toBe("P");
    expect(n.prev).toBe(s.hash);
    expect(n.version).toBe(1);
  });
});

describe("M1 to M3 manifestos", () => {
  it("requires a non-empty set of held card numbers", () => {
    const s = passToManifesto(1);
    const base = s.hash;
    const go = (party: string, cards: number[]) => applyManifesto(pack, s, { game: s.game, base, party, cards });
    expect(code(go("LAB", []))).toBe("E_MANIFESTO_EMPTY");
    expect(code(go("LAB", [43]))).toBe("E_MANIFESTO_UNHELD");
    expect(code(go("LAB", [1, 1, 2]))).toBe("ok");
    expect(code(applyManifesto(pack, s, { game: s.game, base: "sha256:x", party: "LAB", cards: [1] }))).toBe("E_STALE");
    const done = (go("LAB", [1]) as { ok: true; value: Sop }).value;
    expect(done.manifesto_submitted).toEqual(["LAB"]);
    expect(done.hash).toBe(s.hash); // submissions do not move the SoP hash (GAP_REPORT G9)
    expect(code(applyManifesto(pack, done, { game: s.game, base, party: "LAB", cards: [2] }))).toBe("E_ALREADY_SUBMITTED");
    expect(code(applyManifesto(pack, fresh(), { game: s.game, base, party: "LAB", cards: [1] }))).toBe("E_STATUS");
  });
  it("enforces a zero budget when the fiscal option is off, and lets nobody get stuck", () => {
    const s = passToManifesto(1, { frs_enabled: false });
    expect(code(validateManifesto(pack, s, "LAB", [1, 2]))).toBe("E_MANIFESTO_BUDGET"); // -4 + 2
    expect(balancedSubsetExists(pack, s, "LAB")).toBe(false); // LAB holds 1 (-4) and 2 (+2)
    expect(code(validateManifesto(pack, s, "LAB", []))).toBe("ok"); // G6: the empty manifesto breaks the deadlock
    const balanced = { ...s, cards: { ...s.cards, "1a": "P", "2a": "P", "4a": "H:LAB", "3a": "H:LAB" } }; // card 3 is +2, 4 is +1
    expect(balancedSubsetExists(pack, balanced, "LAB")).toBe(false);
    const withNeg = { ...balanced, cards: { ...balanced.cards, "6a": "H:LAB", "1b": "H:LAB" } }; // 6: +2, 1: -4 -> {1,3,6}? -4+2+2 = 0
    expect(balancedSubsetExists(pack, withNeg, "LAB")).toBe(true);
    expect(code(validateManifesto(pack, withNeg, "LAB", []))).toBe("E_MANIFESTO_EMPTY");
    expect(code(validateManifesto(pack, withNeg, "LAB", [1, 3, 6]))).toBe("ok");
  });
  it("reveals only when all five are in, then finishes", () => {
    const s = passToManifesto(1);
    const m: Record<string, number[]> = {};
    for (const q of pack.partyCodes) m[q] = [(Object.entries(s.cards).find(([, l]) => l === `H:${q}`)![0] as string).replace(/\D/g, "")].map(Number);
    const partial = { ...m }; delete partial.GRN;
    expect(code(revealAndFinish(pack, s, partial))).toBe("E_MANIFESTO_MISSING");
    const fin = revealAndFinish(pack, s, m);
    expect(fin.ok).toBe(true);
    if (fin.ok) {
      expect(fin.value.status).toBe("finished");
      expect(fin.value.version).toBe(s.version + 1);
      expect(fin.value.results).not.toBeNull();
      expect(code(applyTurn(pack, fin.value, sub(fresh())))).toBe("E_STATUS");
    }
  });
});

describe("game setup and rules module", () => {
  it("validates parameters", () => {
    expect(resolveParams(pack, { rounds: 0 }).ok).toBe(false);
    expect(resolveParams(pack, { rounds: 16 }).ok).toBe(false);
    expect(resolveParams(pack, { rounds: 15 }).ok).toBe(true);
    expect(code(resolveParams(pack, { policy_mult: -1 }))).toBe("E_PARAMS");
    expect(() => newGame(pack, { ...pack.defaults, rounds: 99 }, SEATS, 1, "AAAAAA")).toThrow();
  });
  it("starts with all 86 copies in the pile", () => {
    const s = fresh();
    expect(Object.keys(s.cards)).toHaveLength(86);
    expect(Object.values(s.cards).every((l) => l === "P")).toBe(true);
    expect(Object.values(s.happy).every((h) => h === null)).toBe(true);
    expect(s.next).toEqual([1, 1]);
  });
  it("breaks seat ties with a deterministic, recorded coin flip", () => {
    expect(coinIndex(482113, 3, 2)).toBe(coinIndex(482113, 3, 2));
    const seen = new Set<number>();
    for (let seed = 1; seed < 60; seed++) seen.add(coinIndex(seed, 0, 3));
    expect(seen).toEqual(new Set([0, 1, 2]));
    const picked = fptpSeats1.seatWinner({ LAB: 5, CON: 5, LIB: 1, REF: 0, GRN: -3 }, (t) => t[1]);
    expect(picked).toBe("CON");
  });
});
