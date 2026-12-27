import type { Pack } from "./pack";
import { cardNo, copiesIn, hashIndex, hashSop } from "./state";
import { advancePosition } from "./turn";
import type { ApplyOptions } from "./turn";
import type { CopyId, Party, Result, Sop } from "./types";
import { err, ok } from "./types";

/**
 * Timers (docs/AMENDMENTS.md, P3). When a mover's time runs out they forfeit the placement; the turn passes with the board unchanged
 * and the pickup becomes a debt (`pending`) that may be paid late and is settled at random at the party's next turn or the end of play.
 */
function stamp(sop: Sop, next: Sop, opts: ApplyOptions): Sop {
  next.version = sop.version + 1;
  next.prev = sop.hash;
  next.hash = opts.noHash ? "" : hashSop(next);
  return next;
}

/** The current mover ran out of time: no placement, board untouched, pickup owed. */
export function applyTimeout(pack: Pack, sop: Sop, opts: ApplyOptions = {}): Result<Sop> {
  if (sop.status !== "campaign" || !sop.next) return err("E_STATUS", "The game is not in the campaign stage.");
  const [r, t] = sop.next;
  const party = pack.partyAtTurn(t);
  if ((sop.pending?.[party] ?? 0) > 0) return err("E_PENDING_PICKUP", "An earlier pickup must be settled before this turn can pass.");
  const next: Sop = { ...sop, pending: { ...(sop.pending ?? {}), [party]: r === 1 ? 2 : 1 } };
  advancePosition(pack, next, r, t);
  return ok(stamp(sop, next, opts));
}

/** Pay a pickup debt: exactly the owed number of copies, from the pile, to the hand. Allowed at any time during play. */
export function applyLatePickup(pack: Pack, sop: Sop, party: Party, pickup: CopyId[], opts: ApplyOptions = {}): Result<Sop> {
  if (sop.status !== "campaign" && sop.status !== "manifesto") return err("E_STATUS", "The game is not in play.");
  if (!Object.prototype.hasOwnProperty.call(pack.partyIndex, party)) return err("E_UNKNOWN_FORMAT", "Unknown party.");
  const owed = sop.pending?.[party] ?? 0;
  if (owed === 0) return err("E_NO_PENDING_PICKUP", "You do not owe a pickup.");
  if (!Array.isArray(pickup) || pickup.length !== owed || new Set(pickup).size !== owed) return err("E_PICKUP_COUNT", `Exactly ${owed} card${owed === 1 ? "" : "s"} must be picked up.`);
  const pile = new Set(copiesIn(sop, "P"));
  for (const c of pickup) if (typeof c !== "string" || !pile.has(c)) return err("E_PICKUP_NOT_IN_PILE", `${c} is not in the pile.`);
  if (owed === 2 && cardNo(pickup[0]) === cardNo(pickup[1])) return err("E_FIRST_TURN_PAIR", "The two first-turn pickups must be different cards.");
  const cards = { ...sop.cards };
  for (const c of pickup) cards[c] = `H:${party}`;
  const pending = { ...sop.pending };
  delete pending[party];
  return ok(stamp(sop, { ...sop, cards, pending }, opts));
}

/** The copies the server picks for a party that has not paid its debt: deterministic from the game's seed and version, so every replay agrees. */
export function autoPickCopies(sop: Sop, party: Party): CopyId[] {
  const owed = sop.pending?.[party] ?? 0;
  const chosen: CopyId[] = [];
  for (let k = 0; k < owed; k++) {
    const candidates = copiesIn(sop, "P").filter((c) => !chosen.includes(c) && !(owed === 2 && k === 1 && cardNo(c) === cardNo(chosen[0])));
    if (!candidates.length) break;
    chosen.push(candidates[hashIndex(`auto:${sop.rng_seed}:${sop.version}:${party}:${k}`, candidates.length)]);
  }
  return chosen;
}
export const partiesOwing = (sop: Sop): Party[] => Object.entries(sop.pending ?? {}).filter(([, n]) => n > 0).map(([q]) => q);
