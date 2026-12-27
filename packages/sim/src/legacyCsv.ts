import { readFileSync } from "node:fs";
import { parseLegacyManifesto } from "@swingometer/engine";
import type { CardNo, Party } from "@swingometer/engine";

export interface LegacyGameFile {
  strings: string[];
  manifestos: Record<Party, CardNo[]>;
  rawVotes: Record<Party, number[]>;
  seatNames: string[];
}
/** Reads the spreadsheet export: round strings, manifestos and the sheet's own "RAW VOTES" block. */
export function readLegacyCsv(path: string): LegacyGameFile {
  const rows = readFileSync(path, "utf8").split(/\r?\n/).map((l) => l.split(","));
  const strings: string[] = [], manifestos: Record<Party, CardNo[]> = {}, rawVotes: Record<Party, number[]> = {};
  let seatNames: string[] = [];
  let mode = "";
  for (const r of rows) {
    if (r[0] === "Round") { mode = "rounds"; continue; }
    if (r[0] === "Party") { mode = "manifesto"; continue; }
    if (r[0] === "RAW VOTES") { mode = "votes"; seatNames = r.slice(2).filter(Boolean); continue; }
    if (mode === "rounds" && /^\d+$/.test(r[0])) strings.push(r[1]);
    else if (mode === "manifesto" && r[0]) manifestos[r[0]] = parseLegacyManifesto(r[1]);
    else if (mode === "votes" && r[1]) rawVotes[r[1]] = r.slice(2, 2 + seatNames.length).map(Number);
  }
  return { strings, manifestos, rawVotes, seatNames };
}
