import { readFileSync } from "node:fs";
import { applyTurn, copiesIn, cardNo, loadPack, newGame } from "@swingometer/engine";
import type { CopyId, Pack, PackBundle, Params, Party, SeatAssignment, Sop, TurnBody, TurnSubmission } from "@swingometer/engine";

export const bundle: PackBundle = JSON.parse(readFileSync("packs/uk2024/pack.bundle.json", "utf8"));
export const pack: Pack = loadPack(bundle);
export const SEATS: Record<Party, SeatAssignment> = Object.fromEntries(pack.partyCodes.map((q) => [q, { kind: "bot", bot: "random", version: "1.0" }]));

export const fresh = (over: Partial<Params> = {}, seed = 482113): Sop => newGame(pack, { ...pack.defaults, ...over }, SEATS, seed, "K7Q2XM");

/** The lowest free pile copies (two different cards in round 1). */
export function lowestPickup(sop: Sop): CopyId[] {
  const need = sop.next![0] === 1 ? 2 : 1;
  const pickup: CopyId[] = [];
  for (const c of copiesIn(sop, "P")) {
    if (pickup.length === need) break;
    if (pickup.length === 1 && cardNo(pickup[0]) === cardNo(c)) continue;
    pickup.push(c);
  }
  return pickup;
}
export function sub(sop: Sop, over: Partial<TurnSubmission> = {}): TurnSubmission {
  return {
    game: sop.game, base: sop.hash, pos: sop.next!, party: pack.partyAtTurn(sop.next![1]),
    pickup: lowestPickup(sop), board: {}, happy: {}, ...over,
  };
}
export function step(sop: Sop, over: Partial<TurnSubmission> = {}): Sop {
  const r = applyTurn(pack, sop, sub(sop, over));
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.value;
}
/** The current party picks up the lowest pile copies and does nothing else. */
export function pass(sop: Sop): Sop {
  return step(sop, { pickup: lowestPickup(sop) });
}
/** Everyone passes until the manifesto stage. */
export function passToManifesto(rounds = 1, over: Partial<Params> = {}): Sop {
  let sop = fresh({ rounds, ...over });
  while (sop.status === "campaign") sop = pass(sop);
  return sop;
}
export const code = (r: { ok: boolean } & Record<string, unknown>) => (r.ok ? "ok" : (r.code as string));
export type { TurnBody };
