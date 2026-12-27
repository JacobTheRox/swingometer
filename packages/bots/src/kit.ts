import { applyTurn, cardNo, heldCardNos, minimalTurn, validateManifesto } from "@swingometer/engine";
import type { CardNo, CopyId, Pack, Party, Sop, TurnBody, TurnSubmission } from "@swingometer/engine";

export interface Budget { evals?: number; sims?: number; maxMs?: number }
export interface BotContext { pack: Pack; sop: Sop; party: Party; seed: number; budget: Budget }
export interface Bot {
  id: string;
  version: string;
  init(pack: Pack, weights?: ArrayBuffer): Promise<void>;
  planTurn(ctx: BotContext): Promise<TurnBody>;
  chooseManifesto(ctx: BotContext): Promise<CardNo[]>;
}

export const toSubmission = (sop: Sop, party: Party, body: TurnBody): TurnSubmission => ({
  game: sop.game, base: sop.hash, pos: sop.next!, party, pickup: body.pickup, board: body.board, happy: body.happy,
});

/** Return the body if the engine accepts it, otherwise the minimal legal turn. */
/** Count of fallback turns taken because a bot proposed an illegal one (should stay at zero; reported by the simulator). */
export const stats = { fallbacks: 0 };

export function ensureLegal(pack: Pack, sop: Sop, party: Party, body: TurnBody): { body: TurnBody; fallback: boolean } {
  const r = applyTurn(pack, sop, toSubmission(sop, party, body), { skipBase: true, noHash: true });
  if (r.ok) return { body, fallback: false };
  stats.fallbacks++;
  return { body: minimalTurn(pack, sop, party), fallback: true };
}

/**
 * Exact arrangement (spec 9.5 step 3): assign copies to seats (capacity 2, distinct card numbers per seat) or leave them off
 * the board, maximising the summed weights. Branch and bound; copies are few so this is fast.
 */
export function bestArrangement(copies: CopyId[], seats: number[], weight: (c: CopyId, s: number) => number): { board: Record<string, CopyId[]>; value: number } {
  const rows = copies.map((c) => ({ c, best: Math.max(0, ...seats.map((s) => weight(c, s))) })).sort((a, b) => b.best - a.best || (a.c < b.c ? -1 : 1));
  const suffix = new Array(rows.length + 1).fill(0);
  for (let i = rows.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + rows[i].best;
  const used: Record<number, CopyId[]> = {};
  let bestVal = 0;
  let bestAssign: Record<number, CopyId[]> = {};
  const go = (i: number, val: number) => {
    if (val + suffix[i] <= bestVal) return;
    if (i === rows.length) {
      if (val > bestVal) { bestVal = val; bestAssign = Object.fromEntries(Object.entries(used).map(([s, v]) => [s, [...v]])); }
      return;
    }
    const { c } = rows[i];
    for (const s of seats) {
      const w = weight(c, s);
      if (w <= 0) continue;
      const here = (used[s] ??= []);
      if (here.length >= 2 || here.some((x) => cardNo(x) === cardNo(c))) continue;
      here.push(c);
      go(i + 1, val + w);
      here.pop();
    }
    go(i + 1, val); // leave off the board
  };
  go(0, 0);
  const board: Record<string, CopyId[]> = {};
  for (const [s, v] of Object.entries(bestAssign)) if (v.length) board[s] = v;
  return { board, value: bestVal };
}

/** Exhaustive manifesto search over held card numbers (spec 9.5 step 5). Returns the best legal set by `score`. */
export function bestManifesto(pack: Pack, sop: Sop, party: Party, score: (set: CardNo[]) => number): CardNo[] {
  const held = heldCardNos(sop, party);
  if (held.length > 20) throw new Error("bestManifesto: more than 20 held cards; use a heuristic search");
  let best: CardNo[] | null = null, bestScore = -Infinity;
  for (let mask = 1; mask < 1 << held.length; mask++) {
    const set: CardNo[] = [];
    for (let i = 0; i < held.length; i++) if (mask & (1 << i)) set.push(held[i]);
    if (!validateManifesto(pack, sop, party, set).ok) continue;
    const sc = score(set);
    if (sc > bestScore) { bestScore = sc; best = set; }
  }
  return best ?? []; // [] only when the fiscal option is off and no balanced set exists (GAP_REPORT G6)
}

export { minimalTurn };
