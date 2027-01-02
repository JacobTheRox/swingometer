import { describe, expect, it } from "vitest";
import { applyTurn, newGame, validateManifesto } from "@swingometer/engine";
import { BOT_IDS, botSeed, createBot, ensureLegal, minimalTurn, stats, toSubmission, bestArrangement } from "@swingometer/bots";
import { pack } from "../../sim/test/helpers";

const SEATS = Object.fromEntries(pack.partyCodes.map((q) => [q, { kind: "bot" as const, bot: "random", version: "1.0" }]));
const sop0 = (rounds = 8, frs = true) => newGame(pack, { ...pack.defaults, rounds, frs_enabled: frs }, SEATS, 11, "BOTT01");

describe("bot interface and registry", () => {
  it("lists the built-in bots and rejects unknown ones", () => {
    expect(BOT_IDS).toEqual(["random@1.0", "greedy@1.0", "heuristic@1.0", "search@1.0"]);
    expect(() => createBot("nope", "1.0")).toThrow();
  });
  it("returns the same turn for the same (sop, party, seed, budget)", async () => {
    for (const id of BOT_IDS) {
      const [n, v] = id.split("@"), bot = createBot(n, v);
      const ctx = { pack, sop: sop0(), party: "LAB", seed: botSeed(11, 0, "LAB"), budget: {} };
      expect(await bot.planTurn(ctx)).toEqual(await bot.planTurn(ctx));
    }
  });
  it("proposes turns the engine accepts, including the two-card first turn", async () => {
    for (const id of BOT_IDS) {
      const [n, v] = id.split("@"), bot = createBot(n, v);
      const sop = sop0();
      const body = await bot.planTurn({ pack, sop, party: "LAB", seed: 1, budget: {} });
      expect(body.pickup).toHaveLength(2);
      expect(applyTurn(pack, sop, toSubmission(sop, "LAB", body)).ok).toBe(true);
    }
    expect(stats.fallbacks).toBe(0);
  });
  it("greedy places both happy cards at once in target seats", async () => {
    const sop = sop0();
    const body = await createBot("greedy", "1.0").planTurn({ pack, sop, party: "LAB", seed: 1, budget: {} });
    expect(Object.keys(body.happy).sort()).toEqual(["LAB-H1", "LAB-H2"]);
    expect(new Set(Object.values(body.happy)).size).toBe(2);
    for (const s of Object.values(body.happy)) expect(pack.targets.LAB).toContain(s);
  });
});

describe("kit", () => {
  it("falls back to the minimal legal turn when handed an illegal one", () => {
    const sop = sop0();
    const bad = { pickup: ["1a", "1b"], board: {}, happy: {} };
    const before = stats.fallbacks;
    const { body, fallback } = ensureLegal(pack, sop, "LAB", bad);
    expect(fallback).toBe(true);
    expect(stats.fallbacks).toBe(before + 1);
    expect(body).toEqual(minimalTurn(pack, sop, "LAB"));
    expect(applyTurn(pack, sop, toSubmission(sop, "LAB", body)).ok).toBe(true);
    stats.fallbacks = before;
  });
  it("finds the exact best arrangement within seat capacity and distinct-card rules", () => {
    const w = (c: string, s: number) => ({ "1a": [5, 1], "1b": [5, 4], "2a": [3, 3], "3a": [2, 0] } as Record<string, number[]>)[c][s];
    const { board, value } = bestArrangement(["1a", "1b", "2a", "3a"], [0, 1], w);
    // 1a and 1b may not share a seat. Best: 1a->0 (5), 3a->0 (2), 1b->1 (4), 2a->1 (3) = 14
    expect(value).toBe(14);
    expect([...board["0"]].sort()).toEqual(["1a", "3a"]);
    expect([...board["1"]].sort()).toEqual(["1b", "2a"]);
  });
  it("never proposes an unbalanced manifesto when the fiscal option is off", async () => {
    // play a short game with greedy for one party and check its chosen manifesto against the engine
    const { playGame } = await import("@swingometer/sim");
    for (let seed = 1; seed <= 15; seed++) {
      const { final } = await playGame(pack, Object.fromEntries(pack.partyCodes.map((q) => [q, { id: "greedy", version: "1.0" }])), { ...pack.defaults, rounds: 4, frs_enabled: false }, seed);
      for (const q of pack.partyCodes) expect(final.results!.budget[q]).toBe(0);
    }
    void validateManifesto;
  });
});
