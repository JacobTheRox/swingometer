import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { computeResults, leadStats, liveScores, pollSeries } from "@swingometer/engine";
import type { Snapshot, Sop } from "@swingometer/engine";
import { fresh, pack } from "./helpers";

/** 4 rounds. LAB holds card 5 in Sheffield (seat 1) throughout; LAB's happy card is placed there in round 2; CON adds card 1 in Hendon (seat 0) from round 3. */
function sample(): Sop {
  const snaps: Snapshot[] = [
    { LAB: { "1": ["5a"] } },
    { LAB: { "1": ["5a"] } },
    { LAB: { "1": ["5a"] }, CON: { "0": ["1a"] } },
    { LAB: { "1": ["5a"] }, CON: { "0": ["1a"] } },
  ];
  const s = fresh({ rounds: 4 });
  return { ...s, rounds_done: snaps, happy: { ...s.happy, "LAB-H1": [1, 2] }, status: "manifesto", next: null };
}
const v = (c: number, s: number) => pack.v(c, s);

describe("opinion poll series (AMENDMENTS P1)", () => {
  it("poll 0: every figure 0, every label TIE, only the two contenders related", () => {
    const [p0] = pollSeries(pack, sample());
    for (const seat of p0.seats) {
      expect(Object.values(seat.votes).every((x) => x === 0)).toBe(true);
      expect(seat.label).toBe("TIE");
      expect(seat.change).toBeNull();
      expect(seat.lead).toBeNull();
      expect(pack.partyCodes.filter((q) => seat.related[q]).sort()).toEqual([pack.seats[seat.seat].left, pack.seats[seat.seat].right].sort());
    }
  });
  it("each poll equals the live score after that many rounds; the last equals the live score of the whole game", () => {
    const sop = sample();
    const steps = pollSeries(pack, sop);
    expect(steps).toHaveLength(5);
    for (let k = 0; k <= 4; k++) {
      const live = liveScores(pack, { ...sop, rounds_done: sop.rounds_done.slice(0, k) });
      for (const q of pack.partyCodes) for (let s = 0; s < 10; s++) expect(steps[k].seats[s].votes[q], `poll ${k} ${q} seat ${s}`).toBe(live.votes[q][s]);
    }
  });
  it("accrues the happy tally from the round it was placed, 5 a round", () => {
    const steps = pollSeries(pack, sample());
    const lab = (k: number) => steps[k].seats[1].votes.LAB;
    expect(lab(1)).toBe(v(5, 1));
    expect(lab(2)).toBe(2 * v(5, 1) + 5);
    expect(lab(3)).toBe(3 * v(5, 1) + 10);
    expect(lab(4)).toBe(4 * v(5, 1) + 15);
  });
  it("change is the difference from the previous poll and includes the happy card", () => {
    const steps = pollSeries(pack, sample());
    expect(steps[1].seats[1].change!.LAB).toBe(v(5, 1));
    expect(steps[2].seats[1].change!.LAB).toBe(v(5, 1) + 5); // placed this round: its first 5 points arrive
    expect(steps[3].seats[1].change!.LAB).toBe(v(5, 1) + 5);
    expect(steps[3].seats[0].change!.CON).toBe(v(1, 0));
  });
  it("draws a party in a seat only once it has a relation to it, and keeps it", () => {
    const steps = pollSeries(pack, sample());
    expect(steps[2].seats[0].related.CON).toBe(true); // contender
    expect(steps[2].seats[1].related.GRN).toBe(false);
    const sop = sample();
    sop.rounds_done[2] = { ...sop.rounds_done[2], GRN: { "1": ["30a"] } };
    sop.rounds_done[3] = { LAB: { "1": ["5a"] } }; // GRN's card leaves again
    const s2 = pollSeries(pack, sop);
    expect(s2[2].seats[1].related.GRN).toBe(false);
    expect(s2[3].seats[1].related.GRN).toBe(true);
    expect(s2[4].seats[1].related.GRN).toBe(true);
  });
  it("labels each poll by the scoring rule and keeps a one-sided seat's leader", () => {
    const steps = pollSeries(pack, sample());
    expect(steps[1].seats[1].label).toMatch(/^(SAFE|LIKELY|LEAN|TILT|TIE)/);
    expect(steps[4].seats[1].label).toBe(v(5, 1) > 0 ? "SAFE LAB" : "TIE");
    expect(steps[0].seats.every((s) => s.label === "TIE")).toBe(true);
  });
  it("adds a Result step only for a finished game, equal to the engine's results, with manifesto swing as its change", () => {
    const sop = sample();
    expect(pollSeries(pack, sop)).toHaveLength(5);
    const man = { LAB: [5], CON: [1], LIB: [4], REF: [11], GRN: [2] };
    const results = computeResults(pack, sop, man);
    const fin: Sop = { ...sop, status: "finished", results, manifestos: man };
    const steps = pollSeries(pack, fin);
    expect(steps).toHaveLength(6);
    const last = steps[5];
    expect(last.kind).toBe("result");
    for (const q of pack.partyCodes) for (let s = 0; s < 10; s++) {
      expect(last.seats[s].votes[q]).toBe(results.votes[q][s]);
      expect(last.seats[s].change![q]).toBe(results.votes[q][s] - steps[4].seats[s].votes[q]);
    }
    expect(last.seats.map((s) => s.label)).toEqual(Array.from({ length: 10 }, (_, s) => results.label[s]));
    expect(last.seats.every((s) => s.lead === null)).toBe(true);
  });
});

describe("lead measure", () => {
  const order = ["LAB", "CON", "LIB", "REF", "GRN"];
  const rel = { LAB: true, CON: true, LIB: false, REF: false, GRN: false };
  const mk = (votes: [number, number], change: [number, number]) => leadStats(order, { LAB: votes[0], CON: votes[1], LIB: 0, REF: 0, GRN: 0 }, { LAB: change[0], CON: change[1], LIB: 0, REF: 0, GRN: 0 }, rel);
  it("counts the rounds for the second party to overtake at the current rate", () => {
    expect(mk([100, 70], [10, 20])).toMatchObject({ first: "LAB", second: "CON", gap: 30, rate: -10, overtakeRounds: 4 }); // 30 -> 20 -> 10 -> 0 -> -10
    expect(mk([100, 75], [10, 20])).toMatchObject({ gap: 25, overtakeRounds: 3 }); // 25 -> 15 -> 5 -> -5
  });
  it("shows no figure when the second party is falling away or keeping pace, and 1 for a dead heat that is closing", () => {
    expect(mk([100, 70], [20, 10])!.overtakeRounds).toBeNull();
    expect(mk([100, 70], [10, 10])!.overtakeRounds).toBeNull();
    expect(mk([100, 100], [5, 10])!.overtakeRounds).toBe(1);
  });
  it("is not applicable at poll 0 or with fewer than two related parties", () => {
    expect(leadStats(order, { LAB: 0, CON: 0, LIB: 0, REF: 0, GRN: 0 }, null, rel)).toBeNull();
    expect(leadStats(order, { LAB: 5, CON: 0, LIB: 0, REF: 0, GRN: 0 }, { LAB: 1, CON: 0, LIB: 0, REF: 0, GRN: 0 }, { ...rel, CON: false })).toBeNull();
  });
  it("breaks ties for first by turn order and follows negative votes", () => {
    const r = leadStats(order, { LAB: -10, CON: -10, LIB: 0, REF: 0, GRN: 0 }, { LAB: -5, CON: 5, LIB: 0, REF: 0, GRN: 0 }, rel)!;
    expect(r).toMatchObject({ first: "LAB", second: "CON", gap: 0, rate: -10, overtakeRounds: 1 });
  });
});

describe("property: for any game, the series is consistent", () => {
  it("has N + 1 polls, each equal to the live score and labelled by the rule", async () => {
    const { playGame } = await import("@swingometer/sim");
    const lineup = Object.fromEntries(pack.partyCodes.map((q) => [q, { id: "random", version: "1.0" }]));
    await fc.assert(fc.asyncProperty(fc.integer({ min: 1, max: 6 }), fc.integer({ min: 1, max: 1e6 }), async (rounds, seed) => {
      const { final } = await playGame(pack, lineup, { ...pack.defaults, rounds }, seed);
      const steps = pollSeries(pack, final);
      expect(steps).toHaveLength(rounds + 2);
      const live = liveScores(pack, final);
      for (const q of pack.partyCodes) for (let s = 0; s < 10; s++) expect(steps[rounds].seats[s].votes[q]).toBe(live.votes[q][s]);
      for (const seat of steps[rounds + 1].seats) expect(seat.label).toBe(final.results!.label[seat.seat]);
    }), { numRuns: 25 });
  });
});
