/** Stage B1 (spec 9.7), plus the model that the provisional judge shares. */
import { boardOf, budgetOf, cardNo, copiesIn, tallies } from "@swingometer/engine";
import type { CardNo, CopyId, Pack, Party, Sop, TurnBody } from "@swingometer/engine";
import { bestArrangement, bestManifesto, ensureLegal } from "./kit";
import { mulberry32 } from "./prng";
import type { Bot } from "./kit";

export const PARAMS = { sigma0: 6, sigma1: 30, denial: 0.5, breadth: 6, tie: 0.3, spread: 500, samples: 200 };
export type Board = Record<string, CopyId[]>;
export type Happy = Record<string, number>;

const pdf = (z: number) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
function cdf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const q = pdf(z) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - q : q;
}
const nums = (cs: CopyId[]) => [...new Set(cs.map(cardNo))];

export function model(pack: Pack, sop: Sop, party: Party) {
  const N = sop.params.rounds, left = N - sop.rounds_done.length, pm = sop.params.policy_mult;
  const round = sop.next?.[0] ?? N;
  const sigma = PARAMS.sigma0 + PARAMS.sigma1 * (left / N);
  const seats = [...Array(pack.seatCount).keys()];
  const tal = tallies(pack, sop.rounds_done);

  /** Forecast votes of q in each seat if it keeps the cards `kept`. */
  const votes = (q: Party, kept: CardNo[], board: Board, happy: Happy) => {
    const budget = budgetOf(pack, kept);
    const mult = budget >= 0 ? sop.params.frs_mult_surplus : sop.params.frs_mult_deficit;
    return seats.map((s) => {
      let v = sop.params.frs_enabled ? budget * pack.seats[s].frs * mult : 0;
      for (const h of pack.happyOf[q]) {
        const placed = sop.happy[h];
        const from = placed ? placed[1] : happy[h] === s ? round : null;
        if (from !== null && (placed ? placed[0] : happy[h]) === s) v += sop.params.happy_value * Math.max(0, N - from + 1);
      }
      for (const c of kept) v += tal[q][s][pack.cardIndex.get(c)!] + pm * pack.v(c, s);
      for (const [t, copies] of Object.entries(board))
        for (const copy of copies) if (kept.includes(cardNo(copy))) v += left * pack.v(cardNo(copy), Number(t));
      return v;
    });
  };

  // Rivals: infer their targets from what they have placed, then which cards they are likely to keep.
  const rivals = pack.partyCodes.filter((q) => q !== party).map((q) => {
    const board = boardOf(sop, q);
    const w = seats.map((s) => (board[s] ?? []).reduce((t, c) => t + Math.max(0, pack.v(cardNo(c), s)), 0)
      + pack.happyOf[q].filter((h) => sop.happy[h]?.[0] === s).length * sop.params.happy_value * left
      + (pack.targets[q].includes(s) ? 1 : 0.1));
    const total = w.reduce((a, b) => a + b, 0);
    const held = nums([...copiesIn(sop, "H", q), ...Object.values(board).flat()]);
    const kept = held.filter((c) => seats.reduce((t, s) => t + (w[s] / total) * (tal[q][s][pack.cardIndex.get(c)!]
      + (pm + (Object.values(board).flat().some((x) => cardNo(x) === c) ? left : 0)) * pack.v(c, s)), 0) > 0);
    return { q, held, votes: votes(q, kept, board, {}) };
  });
  const best = seats.map((s) => Math.max(...rivals.map((r) => r.votes[s])));

  /** Expected seats won with these votes (treats the strongest rival as the only opponent). */
  const seatsFor = (v: number[]) => v.reduce((t, x, s) => t + cdf((x - best[s]) / sigma) + PARAMS.tie * Math.tanh((x - best[s]) / (4 * sigma)), 0);

  /** Expected seats for a position, choosing the manifesto greedily. */
  const choose = (held: CopyId[], board: Board, happy: Happy) => {
    let kept: CardNo[] = [], score = seatsFor(votes(party, [], board, happy));
    for (const pool = nums(held); ; ) {
      let add: CardNo | null = null;
      for (const c of pool) if (!kept.includes(c)) {
        const x = seatsFor(votes(party, [...kept, c], board, happy));
        if (x > score + 1e-9) { score = x; add = c; }
      }
      if (add === null) return { score, kept };
      kept = [...kept, add];
    }
  };

  const value = (held: CopyId[], board: Board, happy: Happy) => choose(held, board, happy).score;
  /** Expected seats for exactly this manifesto. */
  const exact = (kept: CardNo[]) => seatsFor(votes(party, kept, boardOf(sop, party), {}));

  /** Gain in q's chance of each seat per extra vote. */
  const density = (v: number[]) => v.map((x, s) => {
    const other = Math.max(...rivals.filter((q) => q.votes !== v).map((q) => q.votes[s]));
    return pdf((x - other) / sigma) / sigma;
  });
  const mine = [...copiesIn(sop, "H", party), ...Object.values(boardOf(sop, party)).flat()];
  const own = votes(party, choose(mine, boardOf(sop, party), {}).kept, boardOf(sop, party), {});
  const r = seats.map((s) => pdf((own[s] - best[s]) / sigma) / sigma);

  /** Value of denying rivals the last free copy of a card. */
  const denial = (pickup: CopyId[]) => pickup.reduce((sum, copy) => {
    if (copiesIn(sop, "P").filter((c) => cardNo(c) === cardNo(copy)).length !== 1) return sum;
    return sum + PARAMS.denial * rivals.filter((q) => !q.held.includes(cardNo(copy))).reduce((t, q) => {
      const threat = seats.reduce((a, s) => a + r[s] * cdf((q.votes[s] - own[s]) / sigma), 0) / (r.reduce((a, b) => a + b, 0) || 1);
      const d = density(q.votes);
      return t + threat * seats.reduce((a, s) => a + d[s] * Math.max(0, pack.v(cardNo(copy), s)) * (pm + left), 0);
    }, 0);
  }, 0);

  const quick = (c: CopyId) => seats.reduce((t, s) => t + r[s] * Math.max(0, pack.v(cardNo(c), s)), 0);

  /** Pickup options, one copy per card number. */
  const pickups = (breadth: number): CopyId[][] => {
    const pile = copiesIn(sop, "P").filter((c, i, a) => a.findIndex((d) => cardNo(d) === cardNo(c)) === i);
    const top = [...pile].sort((a, b) => quick(b) - quick(a)).slice(0, breadth);
    for (const c of [...pile].sort((a, b) => denial([b]) - denial([a])).slice(0, 2)) if (!top.includes(c)) top.push(c);
    return sop.next![0] === 1 ? top.flatMap((a, i) => top.slice(i + 1).map((b) => [a, b])) : top.map((c) => [c]);
  };

  // Consolidate: fight in few seats, and in only two when behind, preferring seats already invested in.
  const board0 = boardOf(sop, party);
  const winning = seats.filter((s) => cdf((own[s] - best[s]) / sigma) > 0.6).length;
  const width = round <= 2 ? 3 : Math.min(4, Math.max(2, winning + 1));
  const reach = seats.map((s) => {
    const two = nums(mine).map((c) => Math.max(0, pack.v(c, s))).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
    const invested = (board0[s]?.length ?? 0) + (pack.happyOf[party].some((id) => sop.happy[id]?.[0] === s) ? 2 : 0);
    return cdf((own[s] + left * two - best[s]) / sigma) + 0.1 * invested + (pack.targets[party].includes(s) ? 0.05 : 0);
  });
  const focus = [...seats].sort((a, b) => reach[b] - reach[a]).slice(0, width);

  /** Best arrangement for each choice of the one card that may enter from hand. */
  const boards = (hand: CopyId[], only: number[] = seats): Board[] => {
    const old = Object.values(boardOf(sop, party)).flat();
    const order = [...only].sort((a, b) => r[b] - r[a]);
    const entrants = [null, ...[...hand].filter((c) => quick(c) > 0).sort((a, b) => quick(b) - quick(a)).slice(0, PARAMS.breadth)];
    return entrants.map((e) => bestArrangement(e ? [...old, e] : old, order, (c, s) => r[s] * pack.v(cardNo(c), s)).board);
  };

  /**
   * Happy cards are irreversible, so a choice is worth what is placed now PLUS what the cards kept back are expected
   * to be worth next round, when more is known about which seats are contested. Units: expected seats.
   */
  const happyWorth = (held: CopyId[], board: Board) => {
    const left = N - round + 1, h = sop.params.happy_value;
    const placed = pack.happyOf[party].flatMap((id) => (sop.happy[id] ? [sop.happy[id]![0]] : []));
    const free = pack.targets[party].filter((s) => !placed.includes(s));
    const cards = pack.happyOf[party].length - placed.length;
    const mine = votes(party, choose(held, board, {}).kept, board, {});
    const info = free.map((s) => {
      // a seat no rival has entered may yet be fought hard or ignored altogether
      const shown = rivals.some((q) => boardOf(sop, q.q)[s]?.length || pack.happyOf[q.q].some((id) => sop.happy[id]?.[0] === s));
      const sd = (l: number) => Math.hypot(PARAMS.sigma0 + (PARAMS.sigma1 * l) / N, PARAMS.spread * (shown ? 0.4 : 1) * (l / N) ** 2);
      const now = sd(left), later = sd(left - 1);
      return { s, mean: (mine[s] - best[s]) * (shown ? 1 : 1 - left / N), now, later, shift: Math.sqrt(Math.max(0, now * now - later * later)) };
    });
    const gain = (m: number, sd: number, l: number) => cdf((m + h * l) / sd) - cdf(m / sd);
    const rng = mulberry32(1);
    const normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    const draws = Array.from({ length: PARAMS.samples }, () => info.map((x) => gain(x.mean + x.shift * normal(), x.later, left - 1)));
    const worth = (now: number[]) => {
      const placedNow = info.filter((x) => now.includes(x.s)).reduce((t, x) => t + gain(x.mean, x.now, left), 0);
      const waiting = draws.reduce((t, d) => t + d.filter((_, i) => !now.includes(free[i])).sort((a, b) => b - a)
        .slice(0, Math.max(0, cards - now.length)).reduce((a, b) => a + b, 0), 0);
      return placedNow + waiting / draws.length;
    };
    /** Every legal choice: none, one card, or both in different seats. */
    let choices: number[][] = [[]];
    for (let k = 0; k < cards; k++)
      choices = [...choices, ...choices.filter((c) => c.length === k).flatMap((c) => free.filter((s) => !c.length || s > c[c.length - 1]).map((s) => [...c, s]))];
    return { worth, choices, cards };
  };

  return { focus, happyWorth, value, exact, denial, pickups, boards, seats, round };
}

const round_ = (sop: Sop) => sop.next![0];

export function candidates(pack: Pack, sop: Sop, party: Party, k: number): TurnBody[] {
  const m = model(pack, sop, party);
  const hand = copiesIn(sop, "H", party);
  const onBoard = Object.values(boardOf(sop, party)).flat();
  const found: { pickup: CopyId[]; board: Board; x: number }[] = [];
  for (const pickup of m.pickups(PARAMS.breadth)) {
    const held = [...hand, ...onBoard, ...pickup], bonus = m.denial(pickup);
    for (const board of m.boards([...hand, ...pickup], m.focus)) {
      const x = m.value(held, board, {}) + bonus;
      found.push({ pickup, board, x });
    }
  }
  found.sort((a, b) => b.x - a.x);
  const key = (f: { pickup: CopyId[]; board: Board }) => JSON.stringify([f.pickup, f.board]);
  const distinct = found.filter((f, i) => found.findIndex((g) => key(g) === key(f)) === i);
  return distinct.slice(0, k).map((best) => {
  const { worth, choices } = m.happyWorth([...hand, ...onBoard, ...best.pickup], best.board);
  let seats: number[] = [], top = worth([]);
  for (const c of choices.filter((x) => x.every((s) => m.focus.includes(s) || round_(sop) === sop.params.rounds))) {
    const x = worth(c);
    if (x > top + 1e-9) { top = x; seats = c; }
  }
  const unused = pack.happyOf[party].filter((h) => !sop.happy[h]);
  const happy: Happy = Object.fromEntries(seats.map((seat, i) => [unused[i], seat]));
  return { pickup: best.pickup, board: best.board, happy };
  });
}

export const heuristicTurn = (pack: Pack, sop: Sop, party: Party) => candidates(pack, sop, party, 1)[0];

export const heuristicBot: Bot = {
  id: "heuristic", version: "1.0",
  async init() {},
  async planTurn({ pack, sop, party }) { return ensureLegal(pack, sop, party, heuristicTurn(pack, sop, party)).body; },
  async chooseManifesto({ pack, sop, party }) {
    const m = model(pack, sop, party);
    return bestManifesto(pack, sop, party, m.exact);
  },
};
