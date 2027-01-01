// npm run analyse -- record.json [output.json]
import { readFileSync, writeFileSync } from "node:fs";
import { judgeGame } from "@swingometer/bots";
import { loadBundle } from "./play";

const [input, output] = process.argv.slice(2);
if (!input) throw new Error("Usage: npm run analyse -- <record.json> [output.json]");
const pack = loadBundle(readFileSync("packs/uk2024/pack.bundle.json", "utf8"));
const analysis = await judgeGame(pack, JSON.parse(readFileSync(input, "utf8")));
console.table(Object.fromEntries(Object.entries(analysis.seats).map(([q, s]) => [q, { mean_regret: +s.mean_regret.toFixed(4), decisions: s.decisions.length }])));
if (output) writeFileSync(output, JSON.stringify(analysis, null, 2));
