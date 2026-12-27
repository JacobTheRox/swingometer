import type { Pack } from "./pack";
import { boardOf, cardNo, copiesIn, decodeCards, hashSop, snapshotBoards, sortCopies } from "./state";
import type { CopyId, Party, Result, SeatId, Sop, TurnSubmission } from "./types";
import { err, ok } from "./types";

export interface ApplyOptions {
  /** Skip the base-hash check (used by bot rollouts and replay inside the engine). */
  skipBase?: boolean;
  /** Do not compute the new hash (rollouts only; the SoP then carries hash ""). */
  noHash?: boolean;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Validate and apply one turn (spec 5.3). Pure: never mutates `sop`. */
export function applyTurn(pack: Pack, sop: Sop, sub: TurnSubmission, opts: ApplyOptions = {}): Result<Sop> {
  if (sop.status !== "campaign" || !sop.next) return err("E_STATUS", "The game is not in the campaign stage.");
  if (!isObj(sub) || sub.game !== sop.game || !Array.isArray(sub.pickup) || !isObj(sub.board) || !isObj(sub.happy) || !Array.isArray(sub.pos))
    return err("E_UNKNOWN_FORMAT", "Malformed turn submission.");
  const [r, t] = sop.next;
  const party = pack.partyAtTurn(t);
  if (sub.party !== party || sub.pos[0] !== r || sub.pos[1] !== t) return err("E_NOT_YOUR_TURN", `It is round ${r}, turn ${t}: ${party} to move.`);
  if (!opts.skipBase && sub.base !== sop.hash) return err("E_STALE", "The submission was based on an out-of-date state.");
  if ((sop.pending?.[party] ?? 0) > 0) return err("E_PENDING_PICKUP", "You still owe a pickup from an earlier turn that timed out.");

  const loc = decodeCards(sop);
  const hand = new Set<CopyId>(), oldBoard = new Set<CopyId>();
  for (const [c, l] of loc) {
    if (l.k === "H" && l.p === party) hand.add(c);
    else if (l.k === "B" && l.p === party) oldBoard.add(c);
  }

  // R2 pickups
  const need = r === 1 ? 2 : 1;
  if (sub.pickup.length !== need || new Set(sub.pickup).size !== sub.pickup.length)
    return err("E_PICKUP_COUNT", `Exactly ${need} card${need === 1 ? "" : "s"} must be picked up.`);
  for (const c of sub.pickup) {
    const l = typeof c === "string" ? loc.get(c) : undefined;
    if (!l || l.k !== "P") return err("E_PICKUP_NOT_IN_PILE", `${c} is not in the pile.`);
  }
  if (r === 1 && cardNo(sub.pickup[0]) === cardNo(sub.pickup[1])) return err("E_FIRST_TURN_PAIR", "The two first-turn pickups must be different cards.");

  // R3, R4 board
  const available = new Set<CopyId>([...hand, ...sub.pickup, ...oldBoard]);
  const newBoard = new Map<CopyId, SeatId>();
  for (const [seatKey, copies] of Object.entries(sub.board)) {
    const s = Number(seatKey);
    if (!/^\d+$/.test(seatKey) || s >= pack.seatCount) return err("E_SEAT_UNKNOWN", `Unknown seat ${seatKey}.`);
    if (!Array.isArray(copies)) return err("E_UNKNOWN_FORMAT", "Board entries must be arrays.");
    if (copies.length > 2) return err("E_SEAT_CAP", "A seat already holds two cards.");
    if (new Set(copies.map((c) => cardNo(c))).size !== copies.length) return err("E_SAME_CARD_IN_SEAT", "A party may not hold both copies of one card in the same seat.");
    for (const c of copies) {
      if (!available.has(c)) return err("E_BOARD_UNKNOWN_COPY", `${c} is not available to ${party}.`);
      if (newBoard.has(c)) return err("E_BOARD_DUPLICATE", `${c} appears twice on the board.`);
      newBoard.set(c, s);
    }
  }
  // R5
  let entering = 0;
  for (const c of newBoard.keys()) if (!oldBoard.has(c)) entering++;
  if (entering > 1) return err("E_TOO_MANY_HAND_TO_BOARD", "Only one card may move from hand to board each turn.");

  // R7 happy cards
  const targets = new Set(pack.targets[party]);
  const placedNow = Object.entries(sub.happy);
  const seatsUsed: number[] = [];
  for (const [h, pl] of Object.entries(sop.happy)) if (pl && pack.happyById.get(h)!.party === party) seatsUsed.push(pl[0]);
  for (const [h, seat] of placedNow) {
    const def = pack.happyById.get(h);
    if (!def || def.party !== party || sop.happy[h] !== null) return err("E_HAPPY_NOT_AVAILABLE", `Happy card ${h} cannot be placed.`);
    if (!Number.isInteger(seat) || !targets.has(seat)) return err("E_HAPPY_SEAT_NOT_TARGET", `Happy card ${h} must go in one of ${party}'s target seats.`);
    seatsUsed.push(seat);
  }
  if (new Set(seatsUsed).size !== seatsUsed.length) return err("E_HAPPY_SAME_SEAT", "A party's two happy cards may not share a seat.");

  // build the new state
  const cards = { ...sop.cards };
  for (const c of available) cards[c] = `H:${party}`;
  for (const [c, s] of newBoard) cards[c] = `B:${party}:${s}`;
  const happy = { ...sop.happy };
  for (const [h, seat] of placedNow) happy[h] = [seat, r];
  const next: Sop = { ...sop, cards, happy, rounds_done: sop.rounds_done };
  advancePosition(pack, next, r, t);
  next.version = sop.version + 1;
  next.prev = sop.hash;
  next.hash = opts.noHash ? "" : hashSop(next);
  return ok(next);
}

/** Move to the next turn, snapshotting the boards at the end of a round and starting the manifesto stage after the last. */
export function advancePosition(pack: Pack, next: Sop, r: number, t: number): void {
  if (t < pack.partyCodes.length) { next.next = [r, t + 1]; return; }
  next.rounds_done = [...next.rounds_done, snapshotBoards(pack, next)];
  if (r === next.params.rounds) { next.status = "manifesto"; next.next = null; next.manifesto_submitted = []; }
  else next.next = [r + 1, 1];
}

/** Copies the party may pick up now (the whole pile; the first-turn pair rule is checked by applyTurn). */
export function legalPickups(_pack: Pack, sop: Sop, _party?: Party): CopyId[] {
  return copiesIn(sop, "P");
}

/** What the party may still do this turn (helper for UI and bots). */
export function boardCapacity(pack: Pack, sop: Sop, party: Party) {
  const board = boardOf(sop, party);
  const free: Record<string, number> = {};
  for (let s = 0; s < pack.seatCount; s++) free[s] = 2 - (board[s]?.length ?? 0);
  const [r] = sop.next ?? [0];
  return { pickupsRequired: r === 1 ? 2 : 1, handToBoardMovesAllowed: 1, freeSlots: free, hand: copiesIn(sop, "H", party), board: Object.fromEntries(Object.entries(board).map(([s, c]) => [s, sortCopies(c)])) };
}
