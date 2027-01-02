/** Stage B2 (spec 9.8): flat Monte Carlo over the best B1 candidates. Rollouts use a noisy greedy policy. */
import { applyTurn, boardOf, copiesIn } from "@swingometer/engine";
import type { Pack, Party, Sop, TurnBody } from "@swingometer/engine";
import { greedyBot, randomBot } from "./baselines";
import { candidates, model } from "./heuristic";
import { ensureLegal } from "./kit";
import type { Bot } from "./kit";
import { mulberry32 } from "./prng";

export const SEARCH = { k: 4, sims: 3, chaos: 0.25 };

function play(pack: Pack, sop: Sop, party: Party, body: TurnBody): Sop {
  const r = applyTurn(pack, sop, { game: (sop as any).game, base: sop.hash, pos: sop.next!, party, ...body });
  if (!r.ok) throw new Error(r.message);
  return r.value;
}

/** Mean expected seats for `party` after `body`, over `sims` completions of the campaign. */
export async function rolloutValue(pack: Pack, sop: Sop, party: Party, body: TurnBody, seed: number, sims = SEARCH.sims) {
  let total = 0;
  for (let i = 0; i < sims; i++) {
    const rng = mulberry32((seed + i * 7919) >>> 0);
    let s = play(pack, sop, party, body);
    while (s.status === "campaign") {
      const q = pack.partyAtTurn(s.next![1]);
      const policy = rng() < SEARCH.chaos ? randomBot : greedyBot;
      s = play(pack, s, q, await policy.planTurn({ pack, sop: s, party: q, seed: (rng() * 2 ** 32) >>> 0, budget: {} }));
    }
    const board = boardOf(s, party);
    total += model(pack, s, party).value([...copiesIn(s, "H", party), ...Object.values(board).flat()], board, {});
  }
  return total / sims;
}

export async function searchTurn(pack: Pack, sop: Sop, party: Party, seed: number) {
  const list = candidates(pack, sop, party, SEARCH.k).map((c) => ensureLegal(pack, sop, party, c).body);
  if (Object.keys(list[0].happy).length) list.push({ ...list[0], happy: {} });
  let best = list[0], top = -Infinity;
  for (const c of list) {
    const x = await rolloutValue(pack, sop, party, c, seed);
    if (x > top + 1e-9) { top = x; best = c; }
  }
  return best;
}

export const searchBot: Bot = {
  id: "search", version: "1.0",
  async init() {},
  async planTurn({ pack, sop, party, seed }) { return searchTurn(pack, sop, party, seed); },
  async chooseManifesto(ctx) {
    const { heuristicBot } = await import("./heuristic");
    return heuristicBot.chooseManifesto(ctx);
  },
};
