import { applyTurn, boardOf, cardNo, copiesIn, sortCopies } from "@swingometer/engine";
import type { CopyId, Pack, Party, Result, Sop, TurnBody } from "@swingometer/engine";

export type EditError = { code: string; message: string };

/**
 * A turn being composed by a player: pick up, move at most one card from hand to the board, rearrange the board freely,
 * place happy cards. Every edit keeps the draft consistent; `validate()` asks the engine for the final word.
 */
export class TurnDraft {
  pickup: CopyId[] = [];
  board: Record<string, CopyId[]>;
  happy: Record<string, number> = {};
  private startBoard: Set<CopyId>;
  private startHand: CopyId[];
  constructor(public pack: Pack, public sop: Sop, public party: Party) {
    this.board = boardOf(sop, party);
    this.startBoard = new Set(Object.values(this.board).flat());
    this.startHand = copiesIn(sop, "H", party);
  }

  get need(): number { return this.sop.next![0] === 1 ? 2 : 1; }
  get pile(): CopyId[] { return copiesIn(this.sop, "P"); }
  /** Copies not on the board: the old hand plus the pickup. */
  get hand(): CopyId[] { const on = this.onBoard(); return sortCopies([...this.startHand, ...this.startBoard, ...this.pickup].filter((c) => !on.has(c))); }
  /** Copies placed this turn that were not on the board before. */
  get entering(): CopyId[] { return [...this.onBoard()].filter((c) => !this.startBoard.has(c)); }
  private onBoard(): Set<CopyId> { return new Set(Object.values(this.board).flat()); }
  seatOf(copy: CopyId): number | null { for (const [s, cs] of Object.entries(this.board)) if (cs.includes(copy)) return Number(s); return null; }

  /** Choose or unchoose a pile copy. With one pickup required a new choice replaces the old; in round 1 the two must be different cards. */
  togglePickup(copy: CopyId): EditError | null {
    if (this.pickup.includes(copy)) { this.unplace(copy); this.pickup = this.pickup.filter((c) => c !== copy); return null; }
    if (!this.pile.includes(copy)) return { code: "NOT_IN_PILE", message: "That card is not in the pile." };
    if (this.pickup.length >= this.need) { const drop = this.pickup[0]; this.unplace(drop); this.pickup = this.pickup.slice(1); }
    if (this.need === 2 && this.pickup.some((c) => cardNo(c) === cardNo(copy))) return { code: "SAME_CARD", message: "The two first-turn cards must be different cards." };
    this.pickup.push(copy);
    return null;
  }

  /** Put a copy (from hand, the pickup or another seat) into `seat`. A full seat refuses unless `swapOut` names the copy that goes back to the hand. */
  place(copy: CopyId, seat: number, swapOut?: CopyId): EditError | null {
    const from = this.seatOf(copy);
    if (from === null && !this.hand.includes(copy)) return { code: "NOT_AVAILABLE", message: "You do not have that card." };
    if (from === seat) return null;
    const here = this.board[seat] ?? [];
    if (here.some((c) => cardNo(c) === cardNo(copy))) return { code: "SAME_CARD_IN_SEAT", message: "A seat cannot hold both copies of one card." };
    if (here.length >= 2) {
      if (!swapOut || !here.includes(swapOut)) return { code: "SEAT_FULL", message: "That seat is full: choose a card to swap out." };
      this.remove(swapOut, seat);
    }
    if (from === null && this.entering.length >= 1) return { code: "ONE_FROM_HAND", message: "Only one card may move from your hand to the board each turn." };
    if (from !== null) this.remove(copy, from);
    (this.board[seat] ??= []).push(copy);
    this.board[seat] = sortCopies(this.board[seat]);
    return null;
  }
  private remove(copy: CopyId, seat: number): void { this.board[seat] = (this.board[seat] ?? []).filter((c) => c !== copy); if (!this.board[seat].length) delete this.board[seat]; }
  /** Take a copy off the board, back to the hand. */
  unplace(copy: CopyId): void { const s = this.seatOf(copy); if (s !== null) this.remove(copy, s); }

  placeHappy(id: string, seat: number): EditError | null {
    const def = this.pack.happyById.get(id);
    if (!def || def.party !== this.party || this.sop.happy[id]) return { code: "HAPPY_UNAVAILABLE", message: "That happy card cannot be placed." };
    if (!this.pack.targets[this.party].includes(seat)) return { code: "NOT_TARGET", message: "Happy cards go in your four target seats." };
    const taken = this.pack.happyOf[this.party].flatMap((h) => (h === id ? [] : [this.sop.happy[h]?.[0] ?? this.happy[h]])).filter((s): s is number => s !== undefined);
    if (taken.includes(seat)) return { code: "HAPPY_SAME_SEAT", message: "Your two happy cards must be in different seats." };
    this.happy[id] = seat;
    return null;
  }
  unplaceHappy(id: string): void { delete this.happy[id]; }

  clone(): TurnDraft {
    const d = new TurnDraft(this.pack, this.sop, this.party);
    d.pickup = [...this.pickup]; d.board = structuredClone(this.board); d.happy = { ...this.happy };
    return d;
  }
  /** Put a card on a seat, picking it up first if it is still in the pile (dragging straight from the pile to a seat). */
  drop(copy: CopyId, seat: number, swapOut?: CopyId): EditError | null {
    const trial = this.clone();
    if (trial.seatOf(copy) === null && !trial.hand.includes(copy)) { const e = trial.togglePickup(copy); if (e) return e; }
    const e = trial.place(copy, seat, swapOut);
    if (e) return e;
    this.pickup = trial.pickup; this.board = trial.board;
    return null;
  }
  /** Could this card go in `seat` at all, swapping something out if the seat is full? Used to grey out impossible seats. */
  canPlace(copy: CopyId, seat: number): boolean {
    if (this.seatOf(copy) === seat) return true;
    return [undefined, ...(this.board[seat] ?? [])].some((out) => this.clone().drop(copy, seat, out) === null);
  }
  canPlaceHappy(id: string, seat: number): boolean { return this.clone().placeHappy(id, seat) === null; }

  /**
   * Carry a plan made while waiting over to a newer state: other players' moves can take cards from the pile, so a planned pickup
   * falls back to the other copy of the same card, or is dropped. Edits that are no longer legal are dropped too.
   */
  rebase(sop: Sop): TurnDraft {
    const d = new TurnDraft(this.pack, sop, this.party);
    const renamed = new Map<CopyId, CopyId>();
    for (const c of this.pickup) {
      const use = d.pile.includes(c) ? c : d.pile.find((x) => cardNo(x) === cardNo(c) && !d.pickup.includes(x));
      if (use && !d.togglePickup(use)) renamed.set(c, use);
    }
    const wanted = new Set(Object.values(this.board).flat().map((c) => renamed.get(c) ?? c));
    for (const c of Object.values(d.board).flat()) if (!wanted.has(c)) d.unplace(c);
    for (const [s, cs] of Object.entries(this.board)) for (const c of cs) d.place(renamed.get(c) ?? c, Number(s));
    for (const [id, s] of Object.entries(this.happy)) d.placeHappy(id, s);
    return d;
  }

  body(): TurnBody { return { pickup: [...this.pickup], board: structuredClone(this.board), happy: { ...this.happy } }; }
  /** Ask the engine whether this turn is legal as it stands. */
  validate(): Result<Sop> {
    const b = this.body();
    return applyTurn(this.pack, this.sop, { game: this.sop.game, base: this.sop.hash, pos: this.sop.next!, party: this.party, ...b }, { skipBase: true, noHash: true });
  }
  reset(): void { this.pickup = []; this.board = boardOf(this.sop, this.party); this.happy = {}; }
}
