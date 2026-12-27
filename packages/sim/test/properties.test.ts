import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyTurn, boardOf, cardNo, copiesIn, newGame } from "@swingometer/engine";
import type { Sop } from "@swingometer/engine";
import { botSeed, greedyTurn, mulberry32, randomTurn, toSubmission } from "@swingometer/bots";
import { pack } from "./helpers";

const SEATS = Object.fromEntries(pack.partyCodes.map((q) => [q, { kind: "bot" as const, bot: "random", version: "1.0" }]));

function checkInvariants(before: Sop, after: Sop): void {
  // each of the 86 copies is in exactly one valid place
  expect(Object.keys(after.cards)).toHaveLength(86);
  const perSeat: Record<string, number[]> = {};
  for (const [c, l] of Object.entries(after.cards)) {
    expect(/^(P|H:[A-Z]{3}|B:[A-Z]{3}:\d)$/.test(l), `${c}=${l}`).toBe(true);
    if (l.startsWith("B:")) (perSeat[l.split(":").slice(1).join(":")] ??= []).push(cardNo(c));
  }
  // at most two per party per seat, distinct card numbers
  for (const nums of Object.values(perSeat)) { expect(nums.length).toBeLessThanOrEqual(2); expect(new Set(nums).size).toBe(nums.length); }
  // pickups: one per turn, two on the first
  const need = before.next![0] === 1 ? 2 : 1;
  expect(copiesIn(before, "P").length - copiesIn(after, "P").length).toBe(need);
  // at most one hand-to-board move
  const party = pack.partyAtTurn(before.next![1]);
  const was = new Set(Object.values(boardOf(before, party)).flat());
  const now = Object.values(boardOf(after, party)).flat();
  expect(now.filter((c) => !was.has(c)).length).toBeLessThanOrEqual(1);
  // other parties untouched
  for (const q of pack.partyCodes) if (q !== party) expect(boardOf(after, q)).toEqual(boardOf(before, q));
  // happy cards: target seats only, never two of one party in a seat
  const seen = new Set<string>();
  for (const [h, pl] of Object.entries(after.happy)) {
    if (!pl) continue;
    const owner = pack.happyById.get(h)!.party;
    expect(pack.targets[owner]).toContain(pl[0]);
    expect(seen.has(`${owner}:${pl[0]}`)).toBe(false);
    seen.add(`${owner}:${pl[0]}`);
  }
  // counters
  expect(after.version).toBe(before.version + 1);
  expect(after.prev).toBe(before.hash);
}

describe("property tests: random and greedy legal play", () => {
  it("keeps every invariant, never has a bot turn rejected, and always reaches the manifesto stage", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 15 }), fc.integer({ min: 0, max: 0x7fffffff }), fc.boolean(), (rounds, seed, useGreedy) => {
        let sop = newGame(pack, { ...pack.defaults, rounds }, SEATS, seed, "PROP01");
        const rng = mulberry32(seed);
        let turns = 0;
        while (sop.status === "campaign") {
          const party = pack.partyAtTurn(sop.next![1]);
          const [r, t] = sop.next!;
          const body = useGreedy && t % 2 === 0 ? greedyTurn(pack, sop, party) : randomTurn(pack, sop, party, rng);
          const res = applyTurn(pack, sop, toSubmission(sop, party, body));
          if (!res.ok) throw new Error(`raw bot turn rejected: ${res.code} ${res.message}`);
          checkInvariants(sop, res.value);
          const exp: [number, number] = t < 5 ? [r, t + 1] : r < rounds ? [r + 1, 1] : [0, 0];
          if (res.value.status === "campaign") expect(res.value.next).toEqual(exp);
          sop = res.value; turns++;
        }
        expect(turns).toBe(rounds * 5);
        expect(sop.status).toBe("manifesto");
        expect(sop.rounds_done).toHaveLength(rounds);
        expect(copiesIn(sop, "P")).toHaveLength(86 - 5 * (rounds + 1));
      }),
      { numRuns: 60 },
    );
  });
  it("never lets the pile run out, even at 15 rounds", () => {
    expect(86 - 5 * (15 + 1)).toBeGreaterThanOrEqual(0);
  });
  it("a seeded bot choice is reproducible", () => {
    const s = newGame(pack, pack.defaults, SEATS, 5, "PROP02");
    const a = randomTurn(pack, s, "LAB", mulberry32(botSeed(5, 0, "LAB")));
    const b = randomTurn(pack, s, "LAB", mulberry32(botSeed(5, 0, "LAB")));
    expect(a).toEqual(b);
  });
});
