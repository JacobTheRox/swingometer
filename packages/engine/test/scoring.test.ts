import { describe, expect, it } from "vitest";
import { computeResults, fptpSeats1, liveScores, projectRoundEnd } from "@swingometer/engine";
import type { Snapshot, Sop } from "@swingometer/engine";
import { fresh, pack, pass, step } from "./helpers";

/** Scenario G1 (spec 2.10): N = 8, LAB only. */
function g1(): Sop {
  const snaps: Snapshot[] = [];
  for (let r = 1; r <= 8; r++) {
    const boards = r >= 3 ? ["1a", "5a"] : ["5a"];
    snaps.push({ LAB: { "0": boards } });
  }
  const s = fresh({ rounds: 8 });
  return { ...s, status: "manifesto", next: null, rounds_done: snaps, happy: { ...s.happy, "LAB-H1": [0, 2] } };
}
const mans = (lab: number[]) => ({ LAB: lab, CON: [1], LIB: [1], REF: [1], GRN: [1] });
// NB: in G1 card 5a and 1a share seat 0, which is legal (different card numbers).

describe("worked example G1 (votes in seat 0)", () => {
  const sop = g1();
  const seat0 = (lab: number[]) => {
    const r = computeResults(pack, sop, mans(lab));
    return { budget: r.budget.LAB, campaign: r.campaign.LAB[0], policy: r.policy.LAB[0], fiscal: r.fiscal.LAB[0], votes: r.votes.LAB[0] };
  };
  it("manifesto {1, 5, 14}", () => expect(seat0([1, 5, 14])).toEqual({ budget: -5, campaign: 139, policy: 36, fiscal: -75, votes: 100 }));
  it("manifesto {5}: card 1's tally is annulled", () => expect(seat0([5])).toEqual({ budget: -2, campaign: 115, policy: 30, fiscal: -30, votes: 115 }));
  it("manifesto {14}", () => expect(seat0([14])).toEqual({ budget: 1, campaign: 35, policy: -6, fiscal: 5, votes: 34 }));
  it("happy card placed in round 2 scores 7 times", () => {
    const r = computeResults(pack, sop, mans([5]));
    expect(r.campaign.LAB[0] - 80).toBe(35);
  });
});

describe("worked example G2 (status labels)", () => {
  it("TILT, SAFE and the band edges, using integer arithmetic", () => {
    expect(fptpSeats1.seatLabel({ LAB: 100, CON: 96, LIB: 0, REF: 0, GRN: 0 })).toBe("TILT LAB");
    expect(fptpSeats1.seatLabel({ LAB: 100, CON: 60, LIB: 0, REF: 0, GRN: 0 })).toBe("SAFE LAB");
    // T = 200: maj 10 -> 20*10 = 200, not < 200, so LEAN; maj 9 -> TILT
    expect(fptpSeats1.seatLabel({ LAB: 105, CON: 95, LIB: 0, REF: 0, GRN: 0 })).toBe("LEAN LAB");
    expect(fptpSeats1.seatLabel({ LAB: 104, CON: 96, LIB: 0, REF: 0, GRN: 0 })).toBe("TILT LAB");
    // maj 20 of 200: 10*20 = 200 not < 200 -> LIKELY; maj 40: 5*40 = 200 -> SAFE
    expect(fptpSeats1.seatLabel({ LAB: 110, CON: 90, LIB: 0, REF: 0, GRN: 0 })).toBe("LIKELY LAB");
    expect(fptpSeats1.seatLabel({ LAB: 120, CON: 80, LIB: 0, REF: 0, GRN: 0 })).toBe("SAFE LAB");
    expect(fptpSeats1.seatLabel({ LAB: 50, CON: 0, LIB: 0, REF: 0, GRN: 0 })).toBe("SAFE LAB"); // only one positive
  });
  it("labels a dead heat TIE (GAP_REPORT G2)", () => expect(fptpSeats1.seatLabel({ LAB: 50, CON: 50, LIB: 0, REF: 0, GRN: 0 })).toBe("TIE"));
});

describe("worked example G3 (negative votes)", () => {
  it("the least negative party wins; the label is TIE", () => {
    const v = { LAB: -10, CON: -30, LIB: -50, REF: -50, GRN: -50 };
    expect(fptpSeats1.seatWinner(v, () => { throw new Error("no flip expected"); })).toBe("LAB");
    expect(fptpSeats1.seatLabel(v)).toBe("TIE");
  });
});

describe("game result", () => {
  it("shares first place on equal seats, with standard competition ranks", () => {
    const r = fptpSeats1.gameResult({ LAB: 4, CON: 4, LIB: 1, REF: 1, GRN: 0 });
    expect(r.winners).toEqual(["LAB", "CON"]);
    expect(r.ranks).toEqual({ LAB: 1, CON: 1, LIB: 3, REF: 3, GRN: 5 });
  });
  it("counts every seat exactly once and totals TPVC from floored votes", () => {
    const r = computeResults(pack, g1(), mans([5]));
    expect(Object.values(r.seats_won).reduce((a, b) => a + b, 0)).toBe(10);
    for (const q of pack.partyCodes) {
      let t = 0; for (let s = 0; s < 10; s++) t += Math.max(r.votes[q][s], 0);
      expect(r.tpvc[q]).toBe(t);
    }
  });
});

describe("live scores (2.8)", () => {
  it("count every card with nothing annulled and no policy or fiscal terms", () => {
    const sop = g1();
    const live = liveScores(pack, sop);
    expect(live.votes.LAB[0]).toBe(80 + 24 + 35);
    expect(live.votes.CON[0]).toBe(0);
  });
  it("show the full formula for a hypothetical manifesto", () => {
    const live = liveScores(pack, g1(), { LAB: [1, 5, 14] });
    expect(live.votes.LAB[0]).toBe(100);
    expect(live.hypothetical.LAB).toBe(true);
  });
  it("projects the current boards through one more round end", () => {
    let s = step(fresh(), { board: { "0": ["1a"] } });
    expect(liveScores(pack, s).votes.LAB[0]).toBe(0);
    expect(projectRoundEnd(pack, s).votes.LAB[0]).toBe(pack.v(1, 0));
    for (let i = 0; i < 4; i++) s = pass(s);
    expect(liveScores(pack, s).votes.LAB[0]).toBe(pack.v(1, 0));
  });
});
