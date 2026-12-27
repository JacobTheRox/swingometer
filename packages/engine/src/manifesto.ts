import type { Pack } from "./pack";
import { computeResults, budgetOf } from "./scoring";
import { hashSop, heldCardNos } from "./state";
import type { CardNo, ManifestoSubmission, Party, Result, Sop } from "./types";
import { err, ok } from "./types";

/** Does the party hold a non-empty set of card numbers whose money values sum to exactly zero? */
export function balancedSubsetExists(pack: Pack, sop: Sop, party: Party): boolean {
  let sums = new Set<number>();
  for (const c of heldCardNos(sop, party)) {
    const m = pack.money(c);
    const nxt = new Set(sums);
    nxt.add(m);
    for (const s of sums) nxt.add(s + m);
    sums = nxt;
    if (sums.has(0)) return true;
  }
  return false;
}

/**
 * Validate a manifesto (M1, M2). Returns the normalised, ascending, de-duplicated card set.
 * Amendment (GAP_REPORT G6): with the fiscal option off, a party that holds no non-empty balanced set may submit the empty manifesto.
 */
export function validateManifesto(pack: Pack, sop: Sop, party: Party, cards: CardNo[]): Result<CardNo[]> {
  if (!Array.isArray(cards) || !cards.every((c) => Number.isInteger(c))) return err("E_UNKNOWN_FORMAT", "A manifesto is a list of card numbers.");
  const set = [...new Set(cards)].sort((a, b) => a - b);
  if (set.length === 0) {
    if (!sop.params.frs_enabled && !balancedSubsetExists(pack, sop, party)) return ok(set);
    return err("E_MANIFESTO_EMPTY", "A manifesto must contain at least one card.");
  }
  const held = new Set(heldCardNos(sop, party));
  if (!set.every((c) => held.has(c))) return err("E_MANIFESTO_UNHELD", "A manifesto may only contain cards the party holds.");
  if (!sop.params.frs_enabled && budgetOf(pack, set) !== 0) return err("E_MANIFESTO_BUDGET", "With the fiscal option off, the manifesto budget must be exactly zero.");
  return ok(set);
}

/**
 * Record that a party has submitted. The contents stay outside the SoP (the game room keeps them secret).
 * The SoP version and hash do not change: all five parties submit against the same base (GAP_REPORT G9).
 */
export function applyManifesto(pack: Pack, sop: Sop, sub: ManifestoSubmission): Result<Sop> {
  if (sop.status !== "manifesto") return err("E_STATUS", "The game is not in the manifesto stage.");
  if (!sub || sub.game !== sop.game || !Array.isArray(sub.cards)) return err("E_UNKNOWN_FORMAT", "Malformed manifesto submission.");
  if (sub.base !== sop.hash) return err("E_STALE", "The submission was based on an out-of-date state.");
  if (Object.values(sop.pending ?? {}).some((n) => n > 0)) return err("E_PENDING_PICKUP", "Pickups owed after timeouts must be settled first.");
  if (!pack.partyIndex.hasOwnProperty(sub.party)) return err("E_UNKNOWN_FORMAT", "Unknown party.");
  if (sop.manifesto_submitted.includes(sub.party)) return err("E_ALREADY_SUBMITTED", "This party has already submitted its manifesto.");
  const v = validateManifesto(pack, sop, sub.party, sub.cards);
  if (!v.ok) return v;
  const submitted = pack.partyCodes.filter((q) => q === sub.party || sop.manifesto_submitted.includes(q));
  return ok({ ...sop, manifesto_submitted: submitted });
}

/** Reveal all five manifestos together, compute results and finish the game (spec 5.4). */
export function revealAndFinish(pack: Pack, sop: Sop, manifestos: Record<Party, CardNo[]>): Result<Sop> {
  if (sop.status !== "manifesto") return err("E_STATUS", "The game is not in the manifesto stage.");
  if (Object.values(sop.pending ?? {}).some((n) => n > 0)) return err("E_PENDING_PICKUP", "Pickups owed after timeouts must be settled first.");
  const final: Record<Party, CardNo[]> = {};
  for (const q of pack.partyCodes) {
    if (!manifestos[q]) return err("E_MANIFESTO_MISSING", `No manifesto from ${q}.`);
    const v = validateManifesto(pack, sop, q, manifestos[q]);
    if (!v.ok) return v;
    final[q] = v.value;
  }
  const next: Sop = {
    ...sop, status: "finished", next: null, manifesto_submitted: [...pack.partyCodes], manifestos: final,
    results: computeResults(pack, sop, final), version: sop.version + 1, prev: sop.hash, hash: "",
  };
  next.hash = hashSop(next);
  return ok(next);
}
