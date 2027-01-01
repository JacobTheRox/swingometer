/** Provisional judge (spec 10.2): per-decision regret, using the B1 model as the evaluator. */
import { applyLatePickup, applyTimeout, applyTurn, boardOf, copiesIn, isManifestoEntry, isPickupEntry, isTimeoutEntry, newGame, validateManifesto, verifyRecord } from "@swingometer/engine";
import type { GameRecord, Pack, Party } from "@swingometer/engine";
import { heuristicBot, model } from "./heuristic";
import { bestManifesto } from "./kit";

export type Kind = "pickup" | "arrange" | "happy" | "manifesto";
export interface Decision { v: number; party: Party; kind: Kind; regret: number }
const WEIGHT: Record<Kind, number> = { pickup: 1, arrange: 1, happy: 2, manifesto: 3 };

/** ln(10) / random bot mean regret: see metrics/regret-v1-provisional.json. */
const K = Math.log(10) / 0.2949;

export async function judgeGame(pack: Pack, record: GameRecord) {
  const check = verifyRecord(pack, record);
  if (!check.ok) throw new Error(check.message);
  const h = record.header;
  let sop = newGame(pack, h.params, h.seats, h.rng_seed, h.game);
  const decisions: Decision[] = [];
  const add = (v: number, party: Party, kind: Kind, best: number, played: number) =>
    decisions.push({ v, party, kind, regret: Math.max(0, best - played) / pack.seatCount });

  for (const e of record.entries) {
    if (isManifestoEntry(e)) {
      for (const q of pack.partyCodes) {
        const score = model(pack, sop, q).exact;
        const best = bestManifesto(pack, sop, q, score);
        if (validateManifesto(pack, sop, q, e.manifesto[q]).ok) add(e.v, q, "manifesto", score(best), score(e.manifesto[q]));
      }
      break;
    }
    if (!isTimeoutEntry(e) && !isPickupEntry(e)) {
      const q = e.party, m = model(pack, sop, q);
      const hand = copiesIn(sop, "H", q), old = Object.values(boardOf(sop, q)).flat();
      const value = (pickup: string[], board: Record<string, string[]>, happy: Record<string, number>) =>
        m.value([...hand, ...old, ...pickup], board, happy) + m.denial(pickup);
      const played = value(e.pickup, e.board, e.happy);
      const without = (alt: string[]) => Object.fromEntries(Object.entries(e.board)
        .map(([s, cs]) => [s, cs.filter((c) => hand.includes(c) || old.includes(c) || alt.includes(c))]));
      add(e.v, q, "pickup", Math.max(played, ...m.pickups(20).map((p) => value(p, without(p), e.happy))), played);
      add(e.v, q, "arrange", Math.max(played, ...m.boards([...hand, ...e.pickup]).map((b) => value(e.pickup, b, e.happy))), played);
      const w = m.happyWorth([...hand, ...old, ...e.pickup], e.board);
      if (w.cards) {
        const chosen = w.worth(Object.values(e.happy));
        add(e.v, q, "happy", Math.max(chosen, ...w.choices.map(w.worth)), chosen);
      }
    }
    const r = isTimeoutEntry(e) ? applyTimeout(pack, sop)
      : isPickupEntry(e) ? applyLatePickup(pack, sop, e.party, e.pickup)
      : applyTurn(pack, sop, { game: h.game, base: sop.hash, pos: e.pos, party: e.party, pickup: e.pickup, board: e.board, happy: e.happy });
    if (!r.ok) throw new Error(r.message);
    sop = r.value;
  }

  const seats = Object.fromEntries(pack.partyCodes.map((q) => {
    const own = decisions.filter((d) => d.party === q);
    const weight = own.reduce((t, d) => t + WEIGHT[d.kind], 0);
    const mean = own.reduce((t, d) => t + WEIGHT[d.kind] * d.regret, 0) / (weight || 1);
    return [q, { mean_regret: mean, score: Math.exp(-K * mean), decisions: own }];
  }));
  return { game: h.game, bot: `${heuristicBot.id}@${heuristicBot.version}`, metric: "regret-v1-provisional", pack_hash: pack.hash, official: false, seats };
}
