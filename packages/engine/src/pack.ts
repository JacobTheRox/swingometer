import { hashValue } from "./json";
import type { CardNo, CopyId, Params, Party, SeatId } from "./types";

export interface PackBundle {
  id: string;
  name: string;
  version: number;
  locale: string;
  rules: string;
  weight_total: number; // spec amendment A2: declared in pack.json so validation 4.3 has something to check against
  happy_per_party: number;
  defaults: Params;
  issues: { code: string; name: string }[];
  parties: { code: Party; name: string; turn_order: number; colour: string }[];
  seats: { id: SeatId; code: string; name: string; left: Party; right: Party; frs: number; weights: Record<string, number> }[];
  cards: { id: CardNo; name: string; money: number; copies: number; scores: Record<string, number> }[];
  happy: { id: string; party: Party; name: string }[];
  V: number[][]; // V[card index][seat index]
  hash: string;
}

/** Runtime pack: the bundle plus fast lookups. Build it with loadPack(). */
export interface Pack extends PackBundle {
  partyCodes: Party[]; // in turn order
  partyIndex: Record<Party, number>;
  seatCount: number;
  cardIndex: Map<CardNo, number>;
  cardById: Map<CardNo, PackBundle["cards"][number]>;
  happyById: Map<string, PackBundle["happy"][number]>;
  happyOf: Record<Party, string[]>;
  targets: Record<Party, SeatId[]>;
  partyAtTurn(turn: number): Party;
  v(card: CardNo, seat: SeatId): number;
  money(card: CardNo): number;
  copyIds(card: CardNo): CopyId[];
  allCopies: CopyId[];
}

export class PackError extends Error {
  constructor(public problems: string[]) {
    super("Invalid pack:\n - " + problems.join("\n - "));
  }
}

export function computeV(b: Pick<PackBundle, "issues" | "seats" | "cards">): number[][] {
  return b.cards.map((c) => b.seats.map((s) => b.issues.reduce((t, i) => t + (c.scores[i.code] ?? 0) * (s.weights[i.code] ?? 0), 0)));
}

export function packHash(bundle: Omit<PackBundle, "hash"> | PackBundle): string {
  const { hash: _h, ...rest } = bundle as PackBundle;
  return hashValue(rest);
}

/** Validation rules of spec section 4.3. Returns a list of problems (empty if valid). */
export function validateBundle(b: PackBundle, opts: { checkHash?: boolean } = {}): string[] {
  const p: string[] = [];
  const unique = (xs: (string | number)[], what: string) => {
    if (new Set(xs).size !== xs.length) p.push(`${what} are not unique`);
  };
  const fileSafe = /^[A-Za-z0-9_-]+$/;
  const issueCodes = new Set(b.issues.map((i) => i.code));
  const partyCodes = new Set(b.parties.map((x) => x.code));
  unique(b.issues.map((i) => i.code), "issue codes");
  unique(b.parties.map((x) => x.code), "party codes");
  unique(b.seats.map((s) => s.id), "seat ids");
  unique(b.seats.map((s) => s.code), "seat codes");
  unique(b.cards.map((c) => c.id), "card ids");
  unique(b.happy.map((h) => h.id), "happy ids");
  for (const c of [...b.issues.map((i) => i.code), ...b.parties.map((x) => x.code), ...b.seats.map((s) => s.code), ...b.happy.map((h) => h.id)])
    if (!fileSafe.test(c)) p.push(`identifier "${c}" is not file-safe`);
  if (b.parties.length !== 5) p.push(`exactly five parties are required (found ${b.parties.length})`);
  if (!b.parties.map((x) => x.turn_order).sort((x, y) => x - y).every((t, i) => t === i + 1)) p.push("party turn orders must be 1..n without gaps");
  b.seats.forEach((s, idx) => {
    if (s.id !== idx) p.push(`seat ids must be 0..n-1 in order (seat at index ${idx} has id ${s.id})`);
    if (!partyCodes.has(s.left) || !partyCodes.has(s.right)) p.push(`seat ${s.id}: unknown contender`);
    if (s.left === s.right) p.push(`seat ${s.id}: contenders must be distinct`);
    if (!Number.isInteger(s.frs) || s.frs < 0 || s.frs > 5) p.push(`seat ${s.id}: FRS must be an integer 0..5`);
    let tot = 0;
    for (const [k, w] of Object.entries(s.weights)) {
      if (!issueCodes.has(k)) p.push(`seat ${s.id}: unknown issue ${k}`);
      if (!Number.isInteger(w) || w < 0) p.push(`seat ${s.id}: bad weight for ${k}`);
      tot += w;
    }
    if (tot !== b.weight_total) p.push(`seat ${s.id}: weights sum to ${tot}, expected ${b.weight_total}`);
  });
  const targetCount: Record<string, number> = {};
  for (const s of b.seats) for (const q of [s.left, s.right]) targetCount[q] = (targetCount[q] ?? 0) + 1;
  const counts = b.parties.map((x) => targetCount[x.code] ?? 0);
  if (new Set(counts).size > 1) p.push(`parties are not main contenders in equal numbers of seats (${counts.join(",")})`);
  for (const c of b.cards) {
    if (!Number.isInteger(c.copies) || c.copies < 1 || c.copies > 26) p.push(`card ${c.id}: copies must be 1..26`);
    if (!Number.isInteger(c.money)) p.push(`card ${c.id}: money must be an integer`);
    let nz = 0;
    for (const [k, v] of Object.entries(c.scores)) {
      if (!issueCodes.has(k)) p.push(`card ${c.id}: unknown issue ${k}`);
      if (!Number.isInteger(v)) p.push(`card ${c.id}: non-integer score`);
      if (v !== 0) nz++;
    }
    if (nz < 1) p.push(`card ${c.id}: needs at least one non-zero score`);
  }
  const perParty: Record<string, number> = {};
  for (const h of b.happy) {
    if (!partyCodes.has(h.party)) p.push(`happy card ${h.id}: unknown party`);
    perParty[h.party] = (perParty[h.party] ?? 0) + 1;
  }
  for (const x of b.parties) if ((perParty[x.code] ?? 0) !== b.happy_per_party) p.push(`party ${x.code}: expected ${b.happy_per_party} happy cards`);
  const V = computeV(b);
  if (JSON.stringify(V) !== JSON.stringify(b.V)) p.push("stored V matrix does not match the matrix recomputed from scores and weights");
  if (opts.checkHash !== false && packHash(b) !== b.hash) p.push("pack hash does not match contents");
  return p;
}

/** Validate a compiled bundle and build the runtime pack. Throws PackError. */
export function loadPack(bundle: PackBundle, opts: { validate?: boolean } = {}): Pack {
  // `validate: false` skips the checks (including the content hash) for a bundle that was validated at build time, to save start-up CPU.
  const problems = opts.validate === false ? [] : validateBundle(bundle);
  if (problems.length) throw new PackError(problems);
  const partyCodes = [...bundle.parties].sort((a, b) => a.turn_order - b.turn_order).map((x) => x.code);
  const cardIndex = new Map(bundle.cards.map((c, i) => [c.id, i] as const));
  const cardById = new Map(bundle.cards.map((c) => [c.id, c] as const));
  const targets: Record<Party, SeatId[]> = {};
  for (const q of partyCodes) targets[q] = bundle.seats.filter((s) => s.left === q || s.right === q).map((s) => s.id);
  const happyOf: Record<Party, string[]> = {};
  for (const q of partyCodes) happyOf[q] = bundle.happy.filter((h) => h.party === q).map((h) => h.id).sort();
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const copyIds = (card: CardNo): CopyId[] => Array.from({ length: cardById.get(card)!.copies }, (_, i) => `${card}${letters[i]}`);
  const allCopies = bundle.cards.flatMap((c) => copyIds(c.id));
  return {
    ...bundle,
    partyCodes,
    partyIndex: Object.fromEntries(partyCodes.map((q, i) => [q, i])),
    seatCount: bundle.seats.length,
    cardIndex,
    cardById,
    happyById: new Map(bundle.happy.map((h) => [h.id, h] as const)),
    happyOf,
    targets,
    partyAtTurn: (t) => partyCodes[t - 1],
    v: (card, seat) => bundle.V[cardIndex.get(card)!][seat],
    money: (card) => cardById.get(card)!.money,
    copyIds,
    allCopies,
  };
}
