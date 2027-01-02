/** Provisional judge (spec 10.2): per-decision regret, using the B1 model as the evaluator. */
import { applyLatePickup, applyTimeout, applyTurn, boardOf, copiesIn, isManifestoEntry, isPickupEntry, isTimeoutEntry, newGame, validateManifesto, verifyRecord } from "@swingometer/engine";
import type { GameRecord, Pack, Party } from "@swingometer/engine";
import { heuristicTurn, model } from "./heuristic";
import { rolloutValue, searchTurn } from "./search";
import { bestManifesto, ensureLegal } from "./kit";

export type Kind = "pickup" | "arrange" | "happy" | "manifesto" | "turn";
/** gain: what the move achieved over doing nothing; possible: what the best move would have. */
export interface Decision { v: number; party: Party; kind: Kind; regret: number; gain: number; possible: number }
const WEIGHT: Record<Kind, number> = { pickup: 1, arrange: 1, happy: 2, manifesto: 1, turn: 2 };

export async function judgeGame(pack: Pack, record: GameRecord, judge = "heuristic@1.0") {
  if (!["heuristic@1.0", "search@1.0"].includes(judge)) throw new Error(`${judge} cannot judge games.`);
  const deep = judge === "search@1.0";
  const check = verifyRecord(pack, record);
  if (!check.ok) throw new Error(check.message);
  const h = record.header;
  let sop = newGame(pack, h.params, h.seats, h.rng_seed, h.game);
  const decisions: Decision[] = [];
  const add = (v: number, party: Party, kind: Kind, best: number, played: number, idle: number) =>
    decisions.push({ v, party, kind, regret: Math.max(0, best - played) / pack.seatCount, gain: played - idle, possible: Math.max(0, best - idle) });

  for (const e of record.entries) {
    if (isManifestoEntry(e)) {
      for (const q of pack.partyCodes) {
        const score = model(pack, sop, q).exact;
        const best = bestManifesto(pack, sop, q, score);
        if (validateManifesto(pack, sop, q, e.manifesto[q]).ok) add(e.v, q, "manifesto", score(best), score(e.manifesto[q]), score([]));
      }
      break;
    }
    if (isTimeoutEntry(e) || (deep && !isPickupEntry(e))) {
      // A forfeited turn counts as having done nothing when something better was on offer.
      const q = pack.partyAtTurn(sop.next![1]);
      const idle = { pickup: [] as string[], board: boardOf(sop, q), happy: {} };
      const best = deep ? await searchTurn(pack, sop, q, e.v) : heuristicTurn(pack, sop, q);
      // Fresh seeds for the comparison, so that the chosen move gains nothing from lucky selection runs.
      const value = async (body: typeof idle) => deep ? rolloutValue(pack, sop, q, body, e.v + 104729)
        : model(pack, sop, q).value([...copiesIn(sop, "H", q), ...Object.values(idle.board).flat(), ...body.pickup], body.board, body.happy);
      // The idle turn still has to collect its card.
      const passive = ensureLegal(pack, sop, q, { ...idle, pickup: best.pickup }).body;
      const did = isTimeoutEntry(e) ? passive : { pickup: e.pickup, board: e.board, happy: e.happy };
      const played = await value(did);
      add(e.v, q, "turn", Math.max(played, await value(best)), played, await value(passive));
    } else if (!isPickupEntry(e)) {
      const q = e.party, m = model(pack, sop, q);
      const hand = copiesIn(sop, "H", q), old = Object.values(boardOf(sop, q)).flat();
      const value = (pickup: string[], board: Record<string, string[]>, happy: Record<string, number>) =>
        m.value([...hand, ...old, ...pickup], board, happy) + m.denial(pickup);
      const played = value(e.pickup, e.board, e.happy);
      const without = (alt: string[]) => Object.fromEntries(Object.entries(e.board)
        .map(([s, cs]) => [s, cs.filter((c) => hand.includes(c) || old.includes(c) || alt.includes(c))]));
      const picks = m.pickups(20).map((p) => value(p, without(p), e.happy));
      add(e.v, q, "pickup", Math.max(played, ...picks), played, picks.reduce((a, b) => a + b, 0) / (picks.length || 1));
      add(e.v, q, "arrange", Math.max(played, ...m.boards([...hand, ...e.pickup]).map((b) => value(e.pickup, b, e.happy))), played, value(e.pickup, boardOf(sop, q), e.happy));
      const w = m.happyWorth([...hand, ...old, ...e.pickup], e.board);
      if (w.cards) {
        const chosen = w.worth(Object.values(e.happy));
        add(e.v, q, "happy", Math.max(chosen, ...w.choices.map(w.worth)), chosen, w.worth([]));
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
    const total = (f: (d: Decision) => number) => own.reduce((t, d) => t + WEIGHT[d.kind] * f(d), 0);
    // Share of the improvement that was on offer to this party, in these positions: 0 = doing nothing, 1 = the judge's play.
    const score = Math.min(1, Math.max(0, total((d) => d.gain) / (total((d) => d.possible) || 1)));
    return [q, { mean_regret: total((d) => d.regret) / (weight || 1), score, decisions: own }];
  }));
  return { game: h.game, bot: judge, engine: "fptp-seats-1", metric: "capture-v2-provisional", pack_hash: pack.hash, official: false, seats };
}
