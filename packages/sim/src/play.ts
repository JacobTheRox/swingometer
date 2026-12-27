import { applyLatePickup, applyManifesto, applyTimeout, applyTurn, autoPickCopies, loadPack, manifestoEntry, newGame, newRecord, partiesOwing, revealAndFinish, turnEntry } from "@swingometer/engine";
import type { CardNo, GameRecord, Pack, PackBundle, Params, Party, SeatAssignment, Sop } from "@swingometer/engine";
import { botSeed, createBot, mulberry32, toSubmission } from "@swingometer/bots";
import type { Bot } from "@swingometer/bots";

export type Lineup = Record<Party, { id: string; version: string }>;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function gameCodeFromSeed(seed: number): string {
  let x = seed >>> 0, s = "";
  for (let i = 0; i < 6; i++) { s += CODE_ALPHABET[x % 32]; x = (Math.imul(x, 1664525) + 1013904223) >>> 0; x ^= x >>> 7; }
  return s;
}

export interface PlayedGame { record: GameRecord; final: Sop }

/** Play one complete game with bots, calling the engine directly (spec 11.1). */
export interface PlayOptions {
  /** Chance a mover runs out of time (no placement, pickup owed), and chance an owed pickup is paid late rather than left to the automatic one. */
  timeouts?: { rate: number; lateRate: number };
}

export async function playGame(pack: Pack, lineup: Lineup, params: Params, rngSeed: number, gameCode = gameCodeFromSeed(rngSeed), opts: PlayOptions = {}): Promise<PlayedGame> {
  const chance = mulberry32(rngSeed ^ 0x9e3779b9);
  const seats: Record<Party, SeatAssignment> = {};
  const bots: Record<Party, Bot> = {};
  for (const q of pack.partyCodes) {
    const l = lineup[q];
    seats[q] = { kind: "bot", bot: l.id, version: l.version };
    bots[q] = createBot(l.id, l.version);
    await bots[q].init(pack);
  }
  let sop = newGame(pack, params, seats, rngSeed, gameCode);
  const record = newRecord(sop, { source: "sim" });
  const budget = {};
  /** Pay the debts of `parties` the way the server does: automatically (recorded as auto_pickup). */
  const settle = (parties: string[]) => {
    for (const q of parties) {
      const pickup = autoPickCopies(sop, q);
      const r = applyLatePickup(pack, sop, q, pickup);
      if (!r.ok) throw new Error(`auto pickup failed: ${r.code}`);
      record.entries.push({ type: "auto_pickup", v: r.value.version, party: q, pickup, hash: r.value.hash });
      sop = r.value;
    }
  };
  while (sop.status === "campaign") {
    const party = pack.partyAtTurn(sop.next![1]);
    if (opts.timeouts) {
      if ((sop.pending[party] ?? 0) > 0) settle([party]); // the party's next turn has begun
      // an owed pickup may be paid late, any time before then
      for (const q of partiesOwing(sop)) if (chance() < opts.timeouts.lateRate) {
        const pile = Object.entries(sop.cards).filter(([, l]) => l === "P").map(([c]) => c);
        const need = sop.pending[q];
        const pick = autoPickCopies({ ...sop, rng_seed: sop.rng_seed + 1 }, q).slice(0, need);
        void pile;
        const r = applyLatePickup(pack, sop, q, pick);
        if (!r.ok) throw new Error(`late pickup failed: ${r.code}`);
        record.entries.push({ type: "pickup", v: r.value.version, party: q, pickup: pick, hash: r.value.hash });
        sop = r.value;
      }
      if (chance() < opts.timeouts.rate) {
        const t = applyTimeout(pack, sop);
        if (!t.ok) throw new Error(`timeout failed: ${t.code}`);
        record.entries.push({ type: "timeout", v: t.value.version, pos: sop.next!, party, hash: t.value.hash });
        sop = t.value;
        continue;
      }
    }
    const body = await bots[party].planTurn({ pack, sop, party, seed: botSeed(rngSeed, sop.version, party), budget });
    const r = applyTurn(pack, sop, toSubmission(sop, party, body));
    if (!r.ok) throw new Error(`Bot ${party} produced an illegal turn at v${sop.version}: ${r.code} ${r.message}`);
    record.entries.push(turnEntry(party, body, sop, r.value, { bot: `${bots[party].id}@${bots[party].version}` }));
    sop = r.value;
  }
  if (opts.timeouts) settle(partiesOwing(sop)); // the end of play settles every debt
  const manifestos: Record<Party, CardNo[]> = {};
  for (const q of pack.partyCodes) {
    manifestos[q] = await bots[q].chooseManifesto({ pack, sop, party: q, seed: botSeed(rngSeed, sop.version, q), budget });
  }
  let cur = sop;
  for (const q of pack.partyCodes) {
    const r = applyManifesto(pack, cur, { game: sop.game, base: sop.hash, party: q, cards: manifestos[q] });
    if (!r.ok) throw new Error(`Manifesto of ${q} rejected: ${r.code} ${r.message}`);
    cur = r.value;
  }
  const fin = revealAndFinish(pack, sop, manifestos);
  if (!fin.ok) throw new Error(`Reveal failed: ${fin.code} ${fin.message}`);
  record.entries.push(manifestoEntry(fin.value.manifestos!, fin.value));
  return { record, final: fin.value };
}

export function loadBundle(json: string): Pack {
  return loadPack(JSON.parse(json) as PackBundle);
}
