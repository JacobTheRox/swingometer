import type { Pack } from "./pack";
import { getRules } from "./rules";
import { cardNo, coinIndex, snapshotBoards } from "./state";
import type { CardNo, Party, Results, Snapshot, Sop } from "./types";

type Tally = Record<Party, number[][]>; // [party][seat][card index]

export function tallies(pack: Pack, snaps: Snapshot[]): Tally {
  const t: Tally = {};
  for (const q of pack.partyCodes) t[q] = Array.from({ length: pack.seatCount }, () => new Array(pack.cards.length).fill(0));
  for (const snap of snaps) {
    for (const [p, seats] of Object.entries(snap)) {
      for (const [sKey, copies] of Object.entries(seats)) {
        const s = Number(sKey);
        for (const copy of copies) {
          const ci = pack.cardIndex.get(cardNo(copy))!;
          t[p][s][ci] += pack.V[ci][s];
        }
      }
    }
  }
  return t;
}

/** Happy-card tallies per party and seat, given the number of completed rounds (spec 2.5, 5.5). */
export function happyTallies(pack: Pack, happy: Sop["happy"], done: number, value: number = pack.defaults.happy_value): Record<Party, number[]> {
  const out: Record<Party, number[]> = {};
  for (const q of pack.partyCodes) out[q] = new Array(pack.seatCount).fill(0);
  return addHappy(pack, happy, done, out, value);
}
function addHappy(pack: Pack, happy: Sop["happy"], done: number, out: Record<Party, number[]>, value: number) {
  for (const [h, placed] of Object.entries(happy)) {
    if (!placed) continue;
    const [seat, round] = placed;
    out[pack.happyById.get(h)!.party][seat] += value * Math.max(0, done - round + 1);
  }
  return out;
}

export const budgetOf = (pack: Pack, cards: Iterable<CardNo>): number => {
  let b = 0;
  for (const c of cards) b += pack.money(c);
  return b;
};

interface Parts { campaign: number; policy: number; fiscal: number; votes: number }
function manifestoParts(pack: Pack, sop: Pick<Sop, "params">, tal: number[][], happy: number[], cards: CardNo[], seat: number): Parts {
  const prm = sop.params;
  const budget = budgetOf(pack, cards);
  let campaign = happy[seat], vsum = 0;
  for (const c of cards) {
    const ci = pack.cardIndex.get(c)!;
    campaign += tal[seat][ci];
    vsum += pack.V[ci][seat];
  }
  const policy = prm.policy_mult * vsum;
  // `|| 0` normalises -0 (a negative budget in a seat whose FRS is 0), which canonical JSON forbids
  const fiscal = (prm.frs_enabled ? budget * pack.seats[seat].frs * (budget >= 0 ? prm.frs_mult_surplus : prm.frs_mult_deficit) : 0) || 0;
  return { campaign, policy, fiscal, votes: campaign + policy + fiscal };
}

export function computeResults(pack: Pack, sop: Sop, manifestos: Record<Party, CardNo[]>): Results {
  const rules = getRules(sop.rules);
  const done = sop.rounds_done.length;
  const tal = tallies(pack, sop.rounds_done);
  const hapP = happyTallies(pack, sop.happy, done, sop.params.happy_value);
  const R: Results = {
    budget: {}, campaign: {}, policy: {}, fiscal: {}, votes: {}, winner: {}, flips: [], total: {}, majority: {}, label: {},
    seats_won: {}, tpvc: {}, winners: [], ranks: {},
  };
  for (const q of pack.partyCodes) {
    const m = [...manifestos[q]].sort((a, b) => a - b);
    R.budget[q] = budgetOf(pack, m);
    R.campaign[q] = {}; R.policy[q] = {}; R.fiscal[q] = {}; R.votes[q] = {};
    R.seats_won[q] = 0; R.tpvc[q] = 0;
    for (let s = 0; s < pack.seatCount; s++) {
      const x = manifestoParts(pack, sop, tal[q], hapP[q], m, s);
      R.campaign[q][s] = x.campaign; R.policy[q][s] = x.policy; R.fiscal[q][s] = x.fiscal; R.votes[q][s] = x.votes;
    }
  }
  for (let s = 0; s < pack.seatCount; s++) {
    const raw: Record<Party, number> = {};
    for (const q of pack.partyCodes) raw[q] = R.votes[q][s];
    const winner = rules.seatWinner(raw, (tied) => {
      const w = tied[coinIndex(sop.rng_seed, s, tied.length)];
      R.flips.push({ seat: s, tied: [...tied], winner: w });
      return w;
    });
    R.winner[s] = winner;
    R.seats_won[winner]++;
    let T = 0;
    const fvs: number[] = [];
    for (const q of pack.partyCodes) {
      const fv = Math.max(raw[q], 0);
      T += fv; fvs.push(fv); R.tpvc[q] += fv;
    }
    fvs.sort((a, b) => b - a);
    R.total[s] = T;
    R.majority[s] = fvs[0] - fvs[1];
    R.label[s] = rules.seatLabel(raw);
  }
  const g = rules.gameResult(R.seats_won);
  R.winners = g.winners; R.ranks = g.ranks;
  return R;
}

/** Results of a finished game (spec 5.2). */
export function results(pack: Pack, sop: Sop): Results {
  if (sop.status !== "finished" || !sop.results) throw new Error("results() requires a finished game");
  return sop.results;
}

export interface LiveScores {
  votes: Record<Party, Record<string, number>>;
  /** True where the party's figure uses the full manifesto formula (hypothetical set). */
  hypothetical: Record<Party, boolean>;
}

/**
 * Provisional scores (spec 2.8): all-card tallies plus happy tallies, nothing annulled, policy and fiscal terms zero.
 * With `hypothetical` manifestos, those parties are shown under the full results formula for that card set
 * (tallies of cards left out are annulled; GAP_REPORT G8).
 */
export function liveScores(pack: Pack, sop: Sop, hypothetical?: Record<Party, CardNo[]>, extra: Snapshot[] = []): LiveScores {
  const snaps = extra.length ? [...sop.rounds_done, ...extra] : sop.rounds_done;
  const done = snaps.length;
  const tal = tallies(pack, snaps);
  const hap = happyTallies(pack, sop.happy, done, sop.params.happy_value);
  const votes: LiveScores["votes"] = {};
  const flag: Record<Party, boolean> = {};
  for (const q of pack.partyCodes) {
    votes[q] = {};
    const h = hypothetical?.[q];
    flag[q] = !!h;
    for (let s = 0; s < pack.seatCount; s++) {
      if (h) votes[q][s] = manifestoParts(pack, sop, tal[q], hap[q], h, s).votes;
      else {
        let v = hap[q][s];
        for (let c = 0; c < pack.cards.length; c++) v += tal[q][s][c];
        votes[q][s] = v;
      }
    }
  }
  return { votes, hypothetical: flag };
}

/** Live scores as if the current round ended now, with the boards as they stand (spec 8.5 `liveScoresAfter`). */
export function projectRoundEnd(pack: Pack, sop: Sop, hypothetical?: Record<Party, CardNo[]>): LiveScores {
  return liveScores(pack, sop, hypothetical, [snapshotBoards(pack, sop)]);
}
