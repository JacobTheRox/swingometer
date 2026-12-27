import { readFileSync } from "node:fs";
import { auditLegacyGame, computeResults, importLegacyGame, loadPack, packHash } from "@swingometer/engine";
import type { Pack, PackBundle, Party } from "@swingometer/engine";
import { readLegacyCsv } from "./legacyCsv";
import type { LegacyGameFile } from "./legacyCsv";

// legacy <export.csv> [--pack packs/uk2024] [--frs 2=1,6=2,8=2]
//   Scores a spreadsheet export with the engine, compares it with the sheet's RAW VOTES, and lists rule problems.
//   --frs overrides the fiscal-responsibility score of named seats (seat id = new value) for what-if checks.
export interface Comparison {
  cells: { party: Party; seat: number; mine: number; sheet: number }[];
  matches: number;
  total: number;
  impliedFrs: { seat: number; used: number; implied: number; parties: Party[]; outliers: Party[] }[];
}

export function withFrs(pack: Pack, overrides: Record<number, number>): Pack {
  const keys = ["id", "name", "version", "locale", "rules", "weight_total", "happy_per_party", "defaults", "issues", "parties", "seats", "cards", "happy", "V", "hash"] as const;
  const b: PackBundle = JSON.parse(JSON.stringify(Object.fromEntries(keys.map((k) => [k, pack[k]]))));
  for (const [s, f] of Object.entries(overrides)) b.seats[Number(s)].frs = f;
  b.hash = packHash(b);
  return loadPack(b);
}

export function compareLegacy(pack: Pack, game: LegacyGameFile, strings = game.strings, opts: { repair?: boolean } = {}): { comparison: Comparison; imp: ReturnType<typeof importLegacyGame> } {
  const imp = importLegacyGame(pack, strings, {}, "LEGACY", opts);
  const r = computeResults(pack, imp.sop, game.manifestos);
  const cells: Comparison["cells"] = [];
  for (const q of pack.partyCodes) for (let s = 0; s < pack.seatCount; s++) cells.push({ party: q, seat: s, mine: r.votes[q][s], sheet: game.rawVotes[q]?.[s] ?? NaN });
  // Which seat FRS value would reconcile the differences? Only parties with a non-zero budget are affected by FRS.
  const impliedFrs: Comparison["impliedFrs"] = [];
  for (let s = 0; s < pack.seatCount; s++) {
    const votes: Record<string, number> = {};
    for (const q of pack.partyCodes) {
      const c = cells.find((x) => x.party === q && x.seat === s)!;
      const b = r.budget[q];
      if (b === 0 || c.mine === c.sheet) continue;
      const per = Math.abs(b) * (b >= 0 ? pack.defaults.frs_mult_surplus : pack.defaults.frs_mult_deficit) * Math.sign(b);
      const d = (c.sheet - c.mine) / per;
      if (Number.isInteger(d)) votes[q] = d;
    }
    const counts = new Map<number, Party[]>();
    for (const [q, d] of Object.entries(votes)) counts.set(d, [...(counts.get(d) ?? []), q]);
    const best = [...counts.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    if (best && best[1].length >= 2) {
      const used = pack.seats[s].frs, implied = used + best[0];
      const outliers = pack.partyCodes.filter((q) => { const c = cells.find((x) => x.party === q && x.seat === s)!; return c.mine !== c.sheet && !best[1].includes(q); });
      impliedFrs.push({ seat: s, used, implied, parties: best[1], outliers });
    }
  }
  return { comparison: { cells, matches: cells.filter((c) => c.mine === c.sheet).length, total: cells.length, impliedFrs }, imp };
}

export function report(pack: Pack, game: LegacyGameFile): string {
  const { comparison: cmp, imp } = compareLegacy(pack, game);
  const out: string[] = [];
  out.push(`Rounds: ${game.strings.length}   Parse problems: ${imp.problems.length}`);
  out.push(`\nVotes against the sheet: ${cmp.matches}/${cmp.total} cells match exactly`);
  out.push("       " + pack.seats.map((s) => s.code.padStart(9)).join(""));
  for (const q of pack.partyCodes) out.push(q.padEnd(7) + pack.seats.map((_, s) => { const c = cmp.cells.find((x) => x.party === q && x.seat === s)!; return (c.mine === c.sheet ? String(c.mine) : `${c.mine}/${c.sheet}`).padStart(9); }).join(""));
  out.push("(a cell showing a/b is the engine's figure over the sheet's figure)");
  if (cmp.impliedFrs.length) {
    out.push("\nFiscal-score check: these differences are explained by a different fiscal score (FRS) for the seat:");
    for (const f of cmp.impliedFrs) out.push(`  ${pack.seats[f.seat].name}: pack has ${f.used}, the sheet behaves as ${f.implied} (explains ${f.parties.join(", ")}${f.outliers.length ? `; ${f.outliers.join(", ")} still differ` : ""})`);
  }
  const findings = auditLegacyGame(pack, imp, game.manifestos, undefined, game.strings);
  const real = findings.filter((f) => f.severity !== "info");
  out.push(`\nRule checks: ${real.length} finding${real.length === 1 ? "" : "s"}${findings.length > real.length ? ` (plus ${findings.length - real.length} cell${findings.length - real.length === 1 ? "" : "s"} read differently from how printed)` : ""}`);
  const seen = new Set<string>();
  for (const f of findings.filter((x) => x.severity !== "info")) {
    const key = f.message.replace(/ in round \d+/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    const rounds = findings.filter((x) => x.severity !== "info" && x.message.replace(/ in round \d+/, "") === key).map((x) => x.round).filter(Boolean);
    out.push(`  ${f.severity.toUpperCase().padEnd(7)} ${rounds.length ? (rounds.length > 1 ? `rounds ${rounds[0]}-${rounds.at(-1)}: ` : `round ${rounds[0]}: `) : ""}${f.message}`);
  }
  const infos = findings.filter((f) => f.severity === "info");
  if (infos.length) { out.push("\nRead differently from the printed string:"); for (const f of infos) out.push(`  round ${f.round}: ${f.message}`); }
  return out.join("\n");
}

if (process.argv[1]?.endsWith("legacy.ts")) {
  const file = process.argv[2];
  if (!file) { console.error("usage: legacy <export.csv> [--pack dir] [--frs 2=1,6=2,8=2]"); process.exit(2); }
  const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
  let pack = loadPack(JSON.parse(readFileSync(`${arg("pack") ?? "packs/uk2024"}/pack.bundle.json`, "utf8")));
  const frs = arg("frs");
  if (frs) pack = withFrs(pack, Object.fromEntries(frs.split(",").map((x) => x.split("=").map(Number) as [number, number])));
  console.log(report(pack, readLegacyCsv(file)));
}
