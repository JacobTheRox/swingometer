import { getRules } from "./rules";
import type { Pack } from "./pack";
import { cardNo } from "./state";
import type { Party, Sop } from "./types";

/** Opinion polls (docs/AMENDMENTS.md, P1). */
export interface LeadStats {
  first: Party;
  second: Party;
  /** Votes by which `first` leads `second`. */
  gap: number;
  /** Change in the lead per round since the previous step (negative: `second` is catching up). */
  rate: number;
  /** Rounds until `second` overtakes at the current rate; null when it never would (rate >= 0). */
  overtakeRounds: number | null;
}
export interface PollSeat {
  seat: number;
  votes: Record<Party, number>;
  /** Change from the previous step, or null at poll 0. */
  change: Record<Party, number> | null;
  /** Parties that have a relation to the seat (main contenders, or cards or a happy card placed there). */
  related: Record<Party, boolean>;
  label: string;
  lead: LeadStats | null;
}
export interface PollStep {
  /** 0..N for polls; N + 1 for the Result of a finished game. */
  index: number;
  kind: "poll" | "result";
  /** Completed rounds the step reflects. */
  round: number;
  seats: PollSeat[];
}

/** First and second by votes (ties: turn order) and how fast the lead is changing; null when not applicable. */
export function leadStats(order: Party[], votes: Record<Party, number>, change: Record<Party, number> | null, related: Record<Party, boolean>): LeadStats | null {
  if (!change) return null;
  const parties = order.filter((q) => related[q]);
  if (parties.length < 2) return null;
  const ranked = [...parties].sort((a, b) => votes[b] - votes[a] || order.indexOf(a) - order.indexOf(b));
  const [A, B] = ranked;
  const gap = votes[A] - votes[B];
  const rate = change[A] - change[B];
  const overtakeRounds = rate < 0 ? Math.floor(gap / -rate) + 1 : null;
  return { first: A, second: B, gap, rate, overtakeRounds };
}

/** All steps available now: polls 0..(completed rounds), plus Result when the game is finished. */
export function pollSeries(pack: Pack, sop: Sop): PollStep[] {
  const rules = getRules(sop.rules);
  const order = pack.partyCodes, S = pack.seatCount;
  const done = sop.rounds_done.length;
  const cum: Record<Party, number[]> = {}, related: Record<Party, boolean[]> = {};
  for (const q of order) { cum[q] = new Array(S).fill(0); related[q] = Array.from({ length: S }, (_, s) => pack.seats[s].left === q || pack.seats[s].right === q); }
  const hv = sop.params.happy_value;
  const happyPlaced = Object.entries(sop.happy).filter((e): e is [string, [number, number]] => !!e[1]).map(([h, [seat, round]]) => ({ party: pack.happyById.get(h)!.party, seat, round }));
  const steps: PollStep[] = [];
  const snapshotOf = (k: number, prev: PollStep | null, votesFn: (q: Party, s: number) => number, kind: PollStep["kind"], index: number): PollStep => {
    const seats: PollSeat[] = [];
    for (let s = 0; s < S; s++) {
      const votes: Record<Party, number> = {}, rel: Record<Party, boolean> = {};
      for (const q of order) { votes[q] = votesFn(q, s) || 0; rel[q] = related[q][s]; }
      let change: Record<Party, number> | null = null;
      if (prev) { change = {}; for (const q of order) change[q] = votes[q] - prev.seats[s].votes[q] || 0; }
      seats.push({ seat: s, votes, change, related: rel, label: rules.seatLabel(votes), lead: kind === "result" ? null : leadStats(order, votes, change, rel) });
    }
    return { index, kind, round: k, seats };
  };
  steps.push(snapshotOf(0, null, () => 0, "poll", 0));
  for (let k = 1; k <= done; k++) {
    for (const [q, seats] of Object.entries(sop.rounds_done[k - 1])) {
      for (const [sKey, copies] of Object.entries(seats)) {
        const s = Number(sKey);
        related[q][s] = true;
        for (const c of copies) cum[q][s] += pack.v(cardNo(c), s);
      }
    }
    for (const h of happyPlaced) if (h.round <= k) related[h.party][h.seat] = true;
    const happy = (q: Party, s: number) => happyPlaced.filter((h) => h.party === q && h.seat === s && h.round <= k).reduce((t, h) => t + hv * (k - h.round + 1), 0);
    steps.push(snapshotOf(k, steps[k - 1], (q, s) => cum[q][s] + happy(q, s), "poll", k));
  }
  if (sop.status === "finished" && sop.results) {
    const r = sop.results;
    const final = snapshotOf(done, steps[done], (q, s) => r.votes[q][s], "result", done + 1);
    // the result's labels and winners come from the engine's own scoring, not a re-derivation
    final.seats.forEach((seat, s) => { seat.label = r.label[s]; });
    steps.push(final);
  }
  return steps;
}
