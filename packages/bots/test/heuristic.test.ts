import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { playGame, loadBundle } from "../../sim/src/play";
import { newGame } from "@swingometer/engine";
import { heuristicTurn, judgeGame } from "../src";

const pack = loadBundle(readFileSync("packs/uk2024/pack.bundle.json", "utf8"));

describe("heuristic@1.0 and the provisional judge", () => {
  it("does not commit a happy card on Labour's opening turn", () => {
    const seats = Object.fromEntries(pack.partyCodes.map((q) => [q, { id: "heuristic", version: "1.0" }]));
    const sop = newGame(pack, { ...pack.defaults, rounds: 10 } as never, seats as never, 1, "t" as never);
    expect(heuristicTurn(pack, sop, "LAB" as never).happy).toEqual({});
  });

  it("plays a legal, reproducible game that can be judged", async () => {
    const lineup = Object.fromEntries(pack.partyCodes.map((q, i) => [q, { id: i ? "random" : "heuristic", version: "1.0" }]));
    const play = () => playGame(pack, lineup, { ...pack.defaults, rounds: 4 } as never, 11);
    const a = await play(), b = await play();
    expect(a.final.hash).toBe(b.final.hash);
    const analysis = await judgeGame(pack, a.record);
    for (const s of Object.values(analysis.seats)) {
      expect(s.mean_regret).toBeGreaterThanOrEqual(0);
      expect(s.mean_regret).toBeLessThanOrEqual(1);
    }
  }, 60_000);
});
