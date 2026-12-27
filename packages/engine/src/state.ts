import { hashValue } from "./json";
import type { Pack } from "./pack";
import { sha256Bytes, utf8 } from "./sha256";
import type { CardNo, CopyId, Params, Party, Result, SeatAssignment, Snapshot, Sop } from "./types";
import { err, ok } from "./types";

export const ENGINE_VERSION = "1.0.0";

export const cardNo = (c: CopyId): CardNo => parseInt(c, 10);
export const copyLetter = (c: CopyId): string => c.slice(-1);
export function compareCopies(a: CopyId, b: CopyId): number {
  return cardNo(a) - cardNo(b) || (a < b ? -1 : a > b ? 1 : 0);
}
export const sortCopies = (xs: CopyId[]): CopyId[] => [...xs].sort(compareCopies);

export type Loc = { k: "P" } | { k: "H"; p: Party } | { k: "B"; p: Party; s: number };
export function parseLoc(x: string): Loc {
  if (x === "P") return { k: "P" };
  const parts = x.split(":");
  if (parts[0] === "H") return { k: "H", p: parts[1] };
  return { k: "B", p: parts[1], s: Number(parts[2]) };
}

/** Hash of a SoP: canonical JSON without `hash` and `manifesto_submitted` (docs/GAP_REPORT.md, G9). */
export function hashSop(sop: Sop): string {
  const { hash: _h, manifesto_submitted: _m, ...rest } = sop;
  return hashValue(rest);
}

export const DEFAULT_PARAM_LIMITS = { rounds: [1, 15], policy_mult: [0, 10], happy_value: [0, 20], frs_mult_surplus: [0, 10], frs_mult_deficit: [0, 10] } as const;

export function resolveParams(pack: Pack, partial: Partial<Params> = {}): Result<Params> {
  const p: Params = { ...pack.defaults, ...partial };
  for (const [k, [lo, hi]] of Object.entries(DEFAULT_PARAM_LIMITS)) {
    const v = (p as unknown as Record<string, number>)[k];
    if (!Number.isInteger(v) || v < lo || v > hi) return err("E_PARAMS", `${k} must be an integer from ${lo} to ${hi}`);
  }
  if (typeof p.frs_enabled !== "boolean") return err("E_PARAMS", "frs_enabled must be a boolean");
  return ok(p);
}

export function newGame(pack: Pack, params: Params, seats: Record<Party, SeatAssignment>, rngSeed: number, gameCode: string): Sop {
  const checked = resolveParams(pack, params);
  if (!checked.ok) throw new Error(checked.message);
  if (!Number.isInteger(rngSeed) || rngSeed < 0 || rngSeed > 0x7fffffff) throw new Error("rng_seed must be an integer 0..2^31-1");
  for (const q of pack.partyCodes) if (!seats[q]) throw new Error(`seat for ${q} missing`);
  const cards: Record<CopyId, string> = {};
  for (const c of pack.allCopies) cards[c] = "P";
  const happy: Sop["happy"] = {};
  for (const h of pack.happy) happy[h.id] = null;
  const orderedSeats: Record<Party, SeatAssignment> = {};
  for (const q of pack.partyCodes) orderedSeats[q] = seats[q];
  const sop: Sop = {
    sop: 1, game: gameCode, pack: { id: pack.id, hash: pack.hash }, rules: pack.rules, params: checked.value,
    rng_seed: rngSeed, status: "campaign", next: [1, 1], seats: orderedSeats, cards, happy, rounds_done: [], pending: {},
    manifesto_submitted: [], manifestos: null, results: null, version: 0, prev: null, hash: "",
  };
  sop.hash = hashSop(sop);
  return sop;
}

/** Decode the card locations once for a turn. */
export function decodeCards(sop: Sop): Map<CopyId, Loc> {
  const m = new Map<CopyId, Loc>();
  for (const [c, l] of Object.entries(sop.cards)) m.set(c, parseLoc(l));
  return m;
}
export function copiesIn(sop: Sop, kind: "P" | "H" | "B", party?: Party): CopyId[] {
  const out: CopyId[] = [];
  for (const [c, l] of Object.entries(sop.cards)) {
    if (kind === "P" ? l === "P" : kind === "H" ? l === `H:${party}` : l.startsWith(`B:${party}:`)) out.push(c);
  }
  return sortCopies(out);
}
/** The party's board as seat -> sorted copies. */
export function boardOf(sop: Sop, party: Party): Record<string, CopyId[]> {
  const b: Record<string, CopyId[]> = {};
  for (const [c, l] of Object.entries(sop.cards)) {
    if (l.startsWith(`B:${party}:`)) (b[l.split(":")[2]] ??= []).push(c);
  }
  for (const s of Object.keys(b)) b[s] = sortCopies(b[s]);
  return b;
}
export function snapshotBoards(pack: Pack, sop: Sop): Snapshot {
  const snap: Snapshot = {};
  for (const q of pack.partyCodes) {
    const b = boardOf(sop, q);
    if (Object.keys(b).length) snap[q] = b;
  }
  return snap;
}
/** Card numbers a party holds (hand or board). */
export function heldCardNos(sop: Sop, party: Party): CardNo[] {
  const s = new Set<CardNo>();
  for (const [c, l] of Object.entries(sop.cards)) if (l === `H:${party}` || l.startsWith(`B:${party}:`)) s.add(cardNo(c));
  return [...s].sort((a, b) => a - b);
}

/** Index in [0, n) from the first four bytes (big-endian) of SHA-256 of `label`: deterministic "randomness" every replay reproduces. */
export function hashIndex(label: string, n: number): number {
  const h = sha256Bytes(utf8(label));
  return (((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0) % n;
}

/** Coin flip for a tied seat (spec 6.6; first four bytes read big-endian, see GAP_REPORT G3). */
export function coinIndex(rngSeed: number, seat: number, n: number): number {
  const h = sha256Bytes(utf8(`${rngSeed}:${seat}`));
  const u = ((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0;
  return u % n;
}
