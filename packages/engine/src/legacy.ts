import type { Pack } from "./pack";
import { hashSop, sortCopies } from "./state";
import type { CardNo, CopyId, Party, Snapshot, Sop } from "./types";

/** Legacy spreadsheet state strings (spec 6.7, confirmed against a real export on 19 December 2026). */
export const LEGACY_EMPTY = "⚜";
export const LEGACY_PARTY_LETTERS: Record<string, Party> = { L: "LAB", C: "CON", D: "LIB", R: "REF", G: "GRN" };

export interface LegacyRound {
  boards: Snapshot;
  /** Happy markers seen in this string: the owning party and seat. */
  happy: { party: Party; seat: number }[];
}

/**
 * Parse one round's string: seven fields per seat, ten seats, joined by "-" with a trailing "-":
 * left card 1, left card 2, right card 1, right card 2, left happy marker ("Y"), third-party text, right happy marker.
 * Third-party text is card numbers each followed by a party letter, separated by "/".
 * Returns the problems found instead of throwing, so a clerical error never hides the rest of the data.
 */
export function parseLegacyRound(pack: Pack, text: string, letters = LEGACY_PARTY_LETTERS, opts: { repair?: boolean } = {}): { round: LegacyRound; problems: string[]; repairs: string[] } {
  const problems: string[] = [];
  const repairs: string[] = [];
  const letterOf = Object.fromEntries(Object.entries(letters).map(([l, q]) => [q, l]));
  const fields = text.trim().replace(/-$/, "").split("-");
  const per = 7;
  if (fields.length !== per * pack.seatCount) problems.push(`expected ${per * pack.seatCount} fields, found ${fields.length}`);
  const held: Record<Party, Record<string, number[]>> = {};
  const happy: LegacyRound["happy"] = [];
  const put = (party: Party, seat: number, raw: string, where: string) => {
    const n = Number(raw);
    if (!Number.isInteger(n) || !pack.cardById.has(n)) { problems.push(`seat ${seat} ${where}: "${raw}" is not a card number`); return; }
    ((held[party] ??= {})[seat] ??= []).push(n);
  };
  for (let s = 0; s < pack.seatCount; s++) {
    const f = Array.from({ length: per }, (_, i) => fields[s * per + i] ?? LEGACY_EMPTY);
    const seat = pack.seats[s];
    if (f[0] !== LEGACY_EMPTY) put(seat.left, s, f[0], "left card 1");
    if (f[1] !== LEGACY_EMPTY) put(seat.left, s, f[1], "left card 2");
    if (f[2] !== LEGACY_EMPTY) put(seat.right, s, f[2], "right card 1");
    if (f[3] !== LEGACY_EMPTY) put(seat.right, s, f[3], "right card 2");
    if (f[4] === "Y") happy.push({ party: seat.left, seat: s }); else if (f[4] !== LEGACY_EMPTY) problems.push(`seat ${s}: left happy marker "${f[4]}"`);
    if (f[6] === "Y") happy.push({ party: seat.right, seat: s }); else if (f[6] !== LEGACY_EMPTY) problems.push(`seat ${s}: right happy marker "${f[6]}"`);
    if (f[5] !== LEGACY_EMPTY) {
      const items = f[5].split("/").map((item) => { const m = /^(\d+)([A-Za-z])$/.exec(item); return { item, n: m?.[1], party: m ? letters[m[2].toUpperCase()] : undefined }; });
      // Export quirk (confirmed by the owner, 20 December 2026): when two parties hold the same card number, the sheet may print the
      // letter of a main contender ("14L") for the third party's copy. Read it as the cell's other third party when that is unambiguous.
      const others = new Set(items.filter((x) => x.party && x.party !== seat.left && x.party !== seat.right).map((x) => x.party!));
      for (const x of items) {
        if (!x.n || !x.party) { problems.push(`seat ${s} third party "${x.item}"`); continue; }
        let party = x.party;
        if (party === seat.left || party === seat.right) {
          if (opts.repair !== false && others.size === 1) {
            party = [...others][0];
            repairs.push(`seat ${s} (${seat.name}): third-party "${x.item}" read as "${x.n}${letterOf[party]}" (${x.party} is a main contender there)`);
          }
        }
        put(party, s, x.n, "third party");
      }
    }
  }
  // assign copy letters: "a" to the first holding of a card number within the snapshot, then "b" (order of seats, then parties)
  const next: Record<number, number> = {};
  const boards: Snapshot = {};
  for (let s = 0; s < pack.seatCount; s++) {
    for (const party of pack.partyCodes) {
      for (const n of held[party]?.[s] ?? []) {
        const i = (next[n] = (next[n] ?? -1) + 1);
        const copy = pack.copyIds(n)[i];
        if (!copy) { problems.push(`card ${n} appears more often than it has copies`); continue; }
        ((boards[party] ??= {})[s] ??= []).push(copy);
      }
    }
  }
  for (const seats of Object.values(boards)) for (const s of Object.keys(seats)) seats[s] = sortCopies(seats[s]);
  return { round: { boards, happy }, problems, repairs };
}

export interface LegacyImport {
  /** A manifesto-stage SoP rebuilt from the strings. Hands and the pile are unknown, so it is not replayable. */
  sop: Sop;
  rounds: LegacyRound[];
  problems: string[];
  /** Third-party cells that were read differently from how they are printed (see the export quirk above). */
  repairs: { round: number; message: string }[];
  /** Round (1-based) in which each happy marker first appeared, keyed `party:seat`. */
  happyRound: Record<string, number>;
}

export function importLegacyGame(pack: Pack, strings: string[], params: Partial<Sop["params"]> = {}, gameCode = "LEGACY", opts: { repair?: boolean } = {}): LegacyImport {
  const problems: string[] = [];
  const repairs: LegacyImport["repairs"] = [];
  const rounds: LegacyRound[] = [];
  strings.forEach((t, i) => {
    const r = parseLegacyRound(pack, t, LEGACY_PARTY_LETTERS, opts);
    rounds.push(r.round);
    for (const p of r.problems) problems.push(`round ${i + 1}: ${p}`);
    for (const m of r.repairs) repairs.push({ round: i + 1, message: m });
  });
  const happyRound: Record<string, number> = {};
  rounds.forEach((r, i) => { for (const h of r.happy) happyRound[`${h.party}:${h.seat}`] ??= i + 1; });
  const happy: Sop["happy"] = {};
  for (const h of pack.happy) happy[h.id] = null;
  const used: Record<Party, number> = {};
  for (const [key, round] of Object.entries(happyRound).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))) {
    const [party, seat] = key.split(":");
    const id = pack.happyOf[party][used[party] ?? 0];
    if (!id) { problems.push(`${party} has more than ${pack.happy_per_party} happy markers`); continue; }
    used[party] = (used[party] ?? 0) + 1;
    happy[id] = [Number(seat), round];
    if (!pack.targets[party].includes(Number(seat))) problems.push(`happy marker of ${party} in seat ${seat}, which is not one of its target seats`);
  }
  const seats = Object.fromEntries(pack.partyCodes.map((q) => [q, { kind: "human" as const, id: `legacy_${q}` }]));
  const sop: Sop = {
    sop: 1, game: gameCode, pack: { id: pack.id, hash: pack.hash }, rules: pack.rules, params: { ...pack.defaults, rounds: strings.length, ...params },
    rng_seed: 0, status: "manifesto", next: null, seats, cards: Object.fromEntries(pack.allCopies.map((c) => [c, "P"])), happy,
    rounds_done: rounds.map((r) => r.boards), pending: {}, manifesto_submitted: [], manifestos: null, results: null, version: 0, prev: null, hash: "",
  };
  sop.hash = hashSop(sop);
  return { sop, rounds, problems, repairs, happyRound };
}

/** Parse a `/`-separated manifesto list ("1/13/14"). */
export const parseLegacyManifesto = (text: string): CardNo[] => text.split("/").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
export type { CopyId };

export interface LegacyFinding { severity: "error" | "warning" | "info"; round?: number; message: string }

/**
 * Rule checks on an imported legacy game (clerical-error finder). Only what the strings can show is checked:
 * hands are not recorded, so pickups and hand-to-board moves are inferred from what appears on the boards.
 */
export function auditLegacyGame(pack: Pack, imp: LegacyImport, manifestos: Record<Party, CardNo[]>, letters = LEGACY_PARTY_LETTERS, strings: string[] = []): LegacyFinding[] {
  const out: LegacyFinding[] = [];
  const add = (severity: LegacyFinding["severity"], message: string, round?: number) => out.push({ severity, message, round });
  for (const p of imp.problems) add("error", p);
  for (const r of imp.repairs) add("info", r.message, r.round);
  const R = imp.rounds.length;
  const cards = (r: number, q: Party, seat?: number): number[] => {
    const b = imp.rounds[r].boards[q] ?? {};
    return (seat === undefined ? Object.values(b).flat() : b[seat] ?? []).map((c) => parseInt(c, 10));
  };
  // 1. a party's third-party cell naming that party when it is a main contender in that seat (the party's own cards belong in its own slots)
  strings.forEach((t, r) => {
    const f = t.trim().replace(/-$/, "").split("-");
    for (let s = 0; s < pack.seatCount; s++) {
      const cell = f[s * 7 + 5];
      if (!cell || cell === LEGACY_EMPTY) continue;
      for (const item of cell.split("/")) {
        const m = /^(\d+)([A-Za-z])$/.exec(item);
        const q = m && letters[m[2].toUpperCase()];
        if (q && (pack.seats[s].left === q || pack.seats[s].right === q) && !imp.repairs.some((x) => x.round === r + 1 && x.message.includes(`"${item}"`)))
          add("error", `${pack.seats[s].name}: the third-party cell lists "${item}" (${q}), but ${q} is a main contender there, so its cards belong in its own slots. The importer counts it as ${q}'s card in addition to any in the slots, which may double count.`, r + 1);
      }
    }
  });
  const reported = new Set<string>();
  const once = (key: string) => (reported.has(key) ? false : (reported.add(key), true));
  for (let r = 0; r < R; r++) {
    const round = r + 1;
    // 2. at most one copy of a card number per party per seat; at most two cards per party per seat
    for (const q of pack.partyCodes) for (const [seat, cs] of Object.entries(imp.rounds[r].boards[q] ?? {})) {
      const nums = cs.map((c) => parseInt(c, 10));
      if (nums.length > 2) add("error", `${q} has ${nums.length} cards in ${pack.seats[Number(seat)].name}; the limit is two.`, round);
      if (new Set(nums).size !== nums.length) add("error", `${q} holds both copies of card ${nums.find((n, i) => nums.indexOf(n) !== i)} in ${pack.seats[Number(seat)].name}.`, round);
    }
    // 3. no more than the card's two copies on the tables at once
    const count: Record<number, string[]> = {};
    for (const q of pack.partyCodes) for (const n of cards(r, q)) (count[n] ??= []).push(q);
    for (const [n, who] of Object.entries(count)) if (who.length > (pack.cardById.get(Number(n))?.copies ?? 2)) add("error", `Card ${n} is on the boards ${who.length} times (${who.join(", ")}).`, round);
    // 4. one hand-to-board move per party per round, and never more cards on the board than have been picked up (round + 1)
    for (const q of pack.partyCodes) {
      const now = cards(r, q);
      if (now.length > round + 1) add("error", `${q} has ${now.length} cards on the board but has only picked up ${round + 1}.`, round);
      const prev = r === 0 ? [] : cards(r - 1, q);
      const left = [...prev];
      let entering = 0;
      for (const n of now) { const i = left.indexOf(n); if (i >= 0) left.splice(i, 1); else entering++; }
      if (entering > (r === 0 ? 1 : 1) && once(`enter:${q}:${round}`)) add("warning", `${q} brought ${entering} new cards onto the board in one round; the rule allows one (a swap counts as one).`, round);
    }
  }
  // 5. happy cards
  const placedBy: Record<Party, number[]> = {};
  for (const [key] of Object.entries(imp.happyRound)) {
    const [q, seat] = key.split(":");
    (placedBy[q] ??= []).push(Number(seat));
    if (!pack.targets[q].includes(Number(seat))) add("error", `${q}'s happy marker is in ${pack.seats[Number(seat)].name}, which is not one of its target seats.`);
  }
  for (const [q, seats] of Object.entries(placedBy)) if (seats.length > pack.happy_per_party) add("error", `${q} shows ${seats.length} happy markers; it has ${pack.happy_per_party}.`);
  for (const [key, first] of Object.entries(imp.happyRound)) {
    const [q, seat] = key.split(":");
    for (let r = first; r < R; r++) if (!imp.rounds[r].happy.some((h) => h.party === q && h.seat === Number(seat))) { add("error", `${q}'s happy marker in ${pack.seats[Number(seat)].name} disappears in round ${r + 1}; happy cards are permanent.`, r + 1); break; }
  }
  // 6. manifestos: held cards only; each card number has two copies in total
  const holders: Record<number, Party[]> = {};
  for (const q of pack.partyCodes) {
    const seen = new Set<number>(manifestos[q] ?? []);
    for (let r = 0; r < R; r++) for (const n of cards(r, q)) seen.add(n);
    for (const n of seen) (holders[n] ??= []).push(q);
    const m = manifestos[q] ?? [];
    if (m.length > imp.rounds.length + 1) add("error", `${q}'s manifesto has ${m.length} cards but only ${imp.rounds.length + 1} cards can have been picked up.`);
    if (new Set(m).size !== m.length) add("warning", `${q}'s manifesto lists a card twice.`);
    for (const n of m) if (!pack.cardById.has(n)) add("error", `${q}'s manifesto contains ${n}, which is not a card.`);
    if (!imp.sop.params.frs_enabled) {
      const b = m.reduce((t, c) => t + pack.money(c), 0);
      if (b !== 0) add("warning", `${q}'s manifesto budget is ${b}, not zero (fine only if the fiscal option was on).`);
    }
  }
  for (const [n, who] of Object.entries(holders)) {
    const copies = pack.cardById.get(Number(n))?.copies ?? 2;
    const peak = Math.max(0, ...imp.rounds.map((_, r) => cards(r, who[0]).filter((x) => x === Number(n)).length));
    void peak;
    if (who.length > copies) add("error", `Card ${n} is held by ${who.length} parties (${who.join(", ")}) across the boards and manifestos; there are only ${copies} copies.`);
  }
  return out;
}
