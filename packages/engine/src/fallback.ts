import { validateManifesto } from "./manifesto";
import type { Pack } from "./pack";
import { boardOf, cardNo, copiesIn, heldCardNos } from "./state";
import type { CardNo, CopyId, Party, Sop, TurnBody } from "./types";

/**
 * The smallest legal turn: lowest pile copies (two different cards in round 1), board untouched, no happy cards.
 * Used by the game room's fallback for a stuck bot seat (spec 7.4, GAP_REPORT G5) and by the bot kit.
 */
export function minimalTurn(_pack: Pack, sop: Sop, party: Party): TurnBody {
  const pile = copiesIn(sop, "P");
  const need = sop.next![0] === 1 ? 2 : 1;
  const pickup: CopyId[] = [];
  for (const c of pile) {
    if (pickup.length === need) break;
    if (need === 2 && pickup.length === 1 && cardNo(pickup[0]) === cardNo(c)) continue;
    pickup.push(c);
  }
  return { pickup, board: boardOf(sop, party), happy: {} };
}

/** All held cards if that is a legal manifesto, else the largest balanced subset (ties: lowest card numbers), else the empty manifesto where allowed. */
export function fallbackManifesto(pack: Pack, sop: Sop, party: Party): CardNo[] {
  const held = heldCardNos(sop, party);
  if (validateManifesto(pack, sop, party, held).ok) return held;
  let best: CardNo[] = [];
  const n = Math.min(held.length, 20);
  for (let mask = 1; mask < 1 << n; mask++) {
    const set: CardNo[] = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) set.push(held[i]);
    if (set.length < best.length) continue;
    if (!validateManifesto(pack, sop, party, set).ok) continue;
    if (set.length > best.length) best = set;
  }
  return best;
}
