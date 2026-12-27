import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PackError, computeV, packHash, validateBundle } from "@swingometer/engine";
import type { PackBundle } from "@swingometer/engine";

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes, CRLF tolerated). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(f); f = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else f += c;
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function table(dir: string, file: string): Record<string, string>[] {
  const [head, ...body] = parseCsv(readFileSync(join(dir, file), "utf8"));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
const int = (x: string, what: string): number => {
  if (!/^-?\d+$/.test(x.trim())) throw new PackError([`${what}: "${x}" is not an integer`]);
  return parseInt(x, 10);
};

/** Compile the CSV sources in `dir` into a validated bundle with its content hash (spec 4.1, 4.2). */
export function compilePack(dir: string): PackBundle {
  const meta = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
  const issues = table(dir, "issues.csv").map((r) => ({ code: r.code, name: r.name }));
  const parties = table(dir, "parties.csv").map((r) => ({ code: r.code, name: r.name, turn_order: int(r.turn_order, "turn_order"), colour: r.colour }));
  const seatRows = table(dir, "seats.csv");
  const weights = new Map<number, Record<string, number>>();
  for (const r of table(dir, "seat_weights.csv")) {
    const s = int(r.seat, "seat_weights.seat");
    (weights.get(s) ?? weights.set(s, {}).get(s)!)[r.issue] = int(r.weight, "weight");
  }
  const seats = seatRows.map((r) => ({
    id: int(r.id, "seat id"), code: r.code, name: r.name, left: r.left_party, right: r.right_party, frs: int(r.frs, "frs"),
    weights: weights.get(int(r.id, "seat id")) ?? {},
  }));
  const scores = new Map<number, Record<string, number>>();
  for (const r of table(dir, "card_scores.csv")) {
    const c = int(r.card, "card_scores.card");
    (scores.get(c) ?? scores.set(c, {}).get(c)!)[r.issue] = int(r.score, "score");
  }
  const cards = table(dir, "cards.csv").map((r) => ({
    id: int(r.id, "card id"), name: r.name, money: int(r.money, "money"), copies: int(r.copies, "copies"), scores: scores.get(int(r.id, "card id")) ?? {},
  }));
  const happy = table(dir, "happy_cards.csv").map((r) => ({ id: r.id, party: r.party, name: r.name }));
  const draft = {
    id: meta.id, name: meta.name, version: meta.version, locale: meta.locale, rules: meta.rules, weight_total: meta.weight_total,
    happy_per_party: meta.happy_per_party, defaults: meta.defaults, issues, parties, seats, cards, happy, V: [] as number[][],
  };
  draft.V = computeV(draft);
  const bundle: PackBundle = { ...draft, hash: "" };
  bundle.hash = packHash(bundle);
  const problems = validateBundle(bundle);
  if (problems.length) throw new PackError(problems);
  return bundle;
}
