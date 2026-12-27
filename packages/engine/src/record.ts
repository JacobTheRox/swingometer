import { applyManifesto, revealAndFinish } from "./manifesto";
import { applyLatePickup, applyTimeout, autoPickCopies } from "./pending";
import type { Pack } from "./pack";
import { ENGINE_VERSION, newGame } from "./state";
import { applyTurn } from "./turn";
import type { CardNo, CopyId, Params, Party, Result, SeatAssignment, Sop, TurnBody } from "./types";
import { err, ok } from "./types";

export interface RecordHeader {
  format: 1;
  game: string;
  pack: { id: string; hash: string };
  rules: string;
  engine: string;
  params: Params;
  rng_seed: number;
  seats: Record<Party, SeatAssignment>;
  source: "live" | "sim" | "imported";
  official: boolean;
  official_candidate: boolean;
  complete: boolean;
  created?: number;
  finished?: number;
  /** Seats handed from a person to a bot during play (game unofficial unless an administrator decides otherwise, spec 7.4). */
  replaced?: { party: Party; at_version: number }[];
  /** Whether the game was ranked, and its timer settings (informational: timeouts are recorded as entries). */
  ranked?: boolean;
  timer?: { move_seconds: number; poll_seconds: number };
}
export interface TurnEntry {
  v: number; pos: [number, number]; party: Party; pickup: CopyId[]; board: Record<string, CopyId[]>; happy: Record<string, number>; hash: string;
  ts?: number; bot?: string; runner?: string; runner_admin?: boolean; fallback?: boolean;
}
export interface ManifestoEntry { v: number; manifesto: Record<Party, CardNo[]>; hash: string; ts?: number }
/** The mover ran out of time: no placement; a pickup is owed. */
export interface TimeoutEntry { type: "timeout"; v: number; pos: [number, number]; party: Party; hash: string; ts?: number }
/** A pickup paid late by the player (`pickup`) or chosen by the server at the party's next turn or the end of play (`auto_pickup`). */
export interface PickupEntry { type: "pickup" | "auto_pickup"; v: number; party: Party; pickup: CopyId[]; hash: string; ts?: number }
export type RecordEntry = TurnEntry | ManifestoEntry | TimeoutEntry | PickupEntry;
export interface GameRecord { header: RecordHeader; entries: RecordEntry[] }

export const isManifestoEntry = (e: RecordEntry): e is ManifestoEntry => "manifesto" in e;
export const isTimeoutEntry = (e: RecordEntry): e is TimeoutEntry => "type" in e && e.type === "timeout";
export const isPickupEntry = (e: RecordEntry): e is PickupEntry => "type" in e && (e.type === "pickup" || e.type === "auto_pickup");

export function newRecord(sop0: Sop, extra: Partial<RecordHeader> = {}): GameRecord {
  return {
    header: {
      format: 1, game: sop0.game, pack: sop0.pack, rules: sop0.rules, engine: ENGINE_VERSION, params: sop0.params, rng_seed: sop0.rng_seed,
      seats: sop0.seats, source: "sim", official: false, official_candidate: false, complete: true, ...extra,
    },
    entries: [],
  };
}
export function turnEntry(party: Party, body: TurnBody, before: Sop, after: Sop, info: Partial<TurnEntry> = {}): TurnEntry {
  return { v: after.version, pos: before.next!, party, pickup: body.pickup, board: body.board, happy: body.happy, hash: after.hash, ...info };
}
export function manifestoEntry(manifestos: Record<Party, CardNo[]>, after: Sop, info: Partial<ManifestoEntry> = {}): ManifestoEntry {
  return { v: after.version, manifesto: manifestos, hash: after.hash, ...info };
}

/** Replay a record from its header, checking every hash and the final results (spec 6.4). */
export function verifyRecord(pack: Pack, record: GameRecord): Result<{ finalSop: Sop }> {
  const h = record?.header;
  if (!h || h.format !== 1 || !Array.isArray(record.entries)) return err("E_RECORD_FORMAT", "Unrecognised record format.");
  if (h.pack.hash !== pack.hash || h.rules !== pack.rules) return err("E_RECORD_FORMAT", "The record was made with a different pack or rules module.");
  let sop: Sop;
  try { sop = newGame(pack, h.params, h.seats, h.rng_seed, h.game); } catch (e) { return err("E_RECORD_FORMAT", String((e as Error).message)); }
  for (const e of record.entries) {
    if (e.v !== sop.version + 1) return err("E_RECORD_HASH", `Entry version ${e.v} does not follow ${sop.version}.`);
    if (isManifestoEntry(e)) {
      let cur = sop;
      for (const q of pack.partyCodes) {
        const cards = e.manifesto[q];
        if (!cards) return err("E_MANIFESTO_MISSING", `No manifesto from ${q}.`);
        const r = applyManifesto(pack, cur, { game: h.game, base: sop.hash, party: q, cards });
        if (!r.ok) return r;
        cur = r.value;
      }
      const fin = revealAndFinish(pack, sop, e.manifesto);
      if (!fin.ok) return fin;
      sop = fin.value;
    } else if (isTimeoutEntry(e)) {
      if (sop.status !== "campaign" || !sop.next || sop.next[0] !== e.pos[0] || sop.next[1] !== e.pos[1] || pack.partyAtTurn(sop.next[1]) !== e.party) return err("E_RECORD_FORMAT", `Timeout entry ${e.v} does not match the position.`);
      const r = applyTimeout(pack, sop);
      if (!r.ok) return r;
      sop = r.value;
    } else if (isPickupEntry(e)) {
      if (e.type === "auto_pickup" && JSON.stringify(autoPickCopies(sop, e.party)) !== JSON.stringify(e.pickup)) return err("E_RECORD_FORMAT", `Automatic pickup ${e.v} is not the one the rules choose.`);
      const r = applyLatePickup(pack, sop, e.party, e.pickup);
      if (!r.ok) return r;
      sop = r.value;
    } else {
      const r = applyTurn(pack, sop, { game: h.game, base: sop.hash, pos: e.pos, party: e.party, pickup: e.pickup, board: e.board, happy: e.happy });
      if (!r.ok) return r;
      sop = r.value;
    }
    if (sop.hash !== e.hash) return err("E_RECORD_HASH", `Hash mismatch at version ${e.v}.`);
  }
  if (h.complete && sop.status !== "finished") return err("E_RECORD_FORMAT", "The record is marked complete but the game did not finish.");
  return ok({ finalSop: sop });
}
