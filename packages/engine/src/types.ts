export type Party = string;
export type SeatId = number;
export type CardNo = number;
export type CopyId = string; // "14a" | "14b"
export type HappyId = string; // "LAB-H1"

export interface Params {
  rounds: number;
  policy_mult: number;
  happy_value: number;
  frs_enabled: boolean;
  frs_mult_surplus: number;
  frs_mult_deficit: number;
}

export type ErrorCode =
  | "E_STATUS" | "E_NOT_YOUR_TURN" | "E_STALE" | "E_PICKUP_COUNT" | "E_PICKUP_NOT_IN_PILE" | "E_FIRST_TURN_PAIR"
  | "E_SEAT_UNKNOWN" | "E_SEAT_CAP" | "E_SAME_CARD_IN_SEAT" | "E_BOARD_UNKNOWN_COPY" | "E_BOARD_DUPLICATE"
  | "E_TOO_MANY_HAND_TO_BOARD" | "E_HAPPY_NOT_AVAILABLE" | "E_HAPPY_SEAT_NOT_TARGET" | "E_HAPPY_SAME_SEAT"
  | "E_MANIFESTO_EMPTY" | "E_MANIFESTO_UNHELD" | "E_MANIFESTO_BUDGET" | "E_ALREADY_SUBMITTED" | "E_UNKNOWN_FORMAT"
  // additions (docs/GAP_REPORT.md): record verification and reveal
  | "E_MANIFESTO_MISSING" | "E_RECORD_HASH" | "E_RECORD_FORMAT" | "E_PARAMS"
  // timers (docs/AMENDMENTS.md, P3): a pickup is owed after a timeout
  | "E_PENDING_PICKUP" | "E_NO_PENDING_PICKUP";

export type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; message: string };
export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const err = (code: ErrorCode, message: string): Result<never> => ({ ok: false, code, message });

export type SeatAssignment =
  | { kind: "human"; id: string }
  | { kind: "bot"; bot: string; version: string };

export interface TurnSubmission {
  game: string;
  base: string;
  pos: [number, number];
  party: Party;
  pickup: CopyId[];
  board: { [seat: string]: CopyId[] };
  happy: { [happyId: string]: SeatId };
}
export interface ManifestoSubmission { game: string; base: string; party: Party; cards: CardNo[] }
export type TurnBody = { pickup: CopyId[]; board: Record<string, CopyId[]>; happy: Record<string, SeatId> };

export type Snapshot = Record<Party, Record<string, CopyId[]>>;

export interface Results {
  budget: Record<Party, number>;
  campaign: Record<Party, Record<string, number>>;
  policy: Record<Party, Record<string, number>>;
  fiscal: Record<Party, Record<string, number>>;
  votes: Record<Party, Record<string, number>>;
  winner: Record<string, Party>;
  flips: { seat: number; tied: Party[]; winner: Party }[];
  total: Record<string, number>; // T(s): sum of floored votes
  majority: Record<string, number>; // maj(s) over floored votes
  label: Record<string, string>; // "LEAN LAB" | "TIE"
  seats_won: Record<Party, number>;
  tpvc: Record<Party, number>; // total positive votes cast
  winners: Party[]; // shared first place possible
  ranks: Record<Party, number>; // standard competition ranking (1,1,3,...)
}

export interface Sop {
  sop: 1;
  game: string;
  pack: { id: string; hash: string };
  rules: string;
  params: Params;
  rng_seed: number;
  status: "lobby" | "campaign" | "manifesto" | "finished" | "abandoned";
  next: [number, number] | null;
  seats: Record<Party, SeatAssignment>;
  cards: Record<CopyId, string>;
  happy: Record<HappyId, [number, number] | null>;
  rounds_done: Snapshot[];
  /** Pickups a party still owes after a timeout (2 if it was the party's first turn, else 1). Absent key = none. */
  pending: Record<Party, number>;
  manifesto_submitted: Party[]; // NOT part of the hash (docs/GAP_REPORT.md, G9)
  manifestos: Record<Party, CardNo[]> | null;
  results: Results | null;
  version: number;
  prev: string | null;
  hash: string;
}
