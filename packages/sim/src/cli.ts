import { mkdirSync, readFileSync, writeFileSync, createWriteStream } from "node:fs";
import { join } from "node:path";
import { stats } from "@swingometer/bots";
import { mulberry32 } from "@swingometer/bots";
import type { Params } from "@swingometer/engine";
import { loadBundle, playGame } from "./play";
import type { Lineup } from "./play";
import { Summary } from "./summary";

// sim run --pack packs/uk2024 --rounds 8 --lineups lineups.json --games 1000 --seed 1 --out data/sim/run-0001 [--no-records]
function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}
const flag = (n: string) => process.argv.includes(`--${n}`);

type LineupFile = Record<string, { bot: string; p?: number }[]>;
function pickLineup(file: LineupFile | null, parties: string[], rng: () => number): Lineup {
  const out: Lineup = {};
  for (const q of parties) {
    const opts = file?.[q] ?? file?.["*"] ?? [{ bot: "greedy@1.0", p: 1 }];
    const total = opts.reduce((t, o) => t + (o.p ?? 1), 0);
    let x = rng() * total, chosen = opts[0];
    for (const o of opts) { x -= o.p ?? 1; if (x < 0) { chosen = o; break; } }
    const [id, version] = chosen.bot.split("@");
    out[q] = { id, version };
  }
  return out;
}

async function main() {
  const packDir = arg("pack", "packs/uk2024")!;
  const pack = loadBundle(readFileSync(join(packDir, "pack.bundle.json"), "utf8"));
  const games = parseInt(arg("games", "100")!, 10);
  const seed = parseInt(arg("seed", "1")!, 10);
  const out = arg("out", `data/sim/run-${seed}`)!;
  const lineupFile = arg("lineups") ? (JSON.parse(readFileSync(arg("lineups")!, "utf8")) as LineupFile) : null;
  const params: Params = { ...pack.defaults, rounds: parseInt(arg("rounds", String(pack.defaults.rounds))!, 10) };
  if (arg("frs") === "off") params.frs_enabled = false;
  mkdirSync(out, { recursive: true });
  const rec = flag("no-records") ? null : createWriteStream(join(out, "records.jsonl"));
  const master = mulberry32(seed);
  const summary = new Summary(pack);
  const t0 = performance.now();
  for (let g = 0; g < games; g++) {
    const rngSeed = Math.floor(master() * 0x7fffffff);
    const lineup = pickLineup(lineupFile, pack.partyCodes, master);
    const { record, final } = await playGame(pack, lineup, params, rngSeed);
    summary.add(final, record.entries.length);
    rec?.write(JSON.stringify(record) + "\n");
  }
  rec?.end();
  const secs = (performance.now() - t0) / 1000;
  const result = summary.toJSON({ pack: pack.hash, rounds: params.rounds, frs_enabled: params.frs_enabled, seed, seconds: +secs.toFixed(2), games_per_second: +(games / secs).toFixed(1), bot_fallbacks: stats.fallbacks });
  writeFileSync(join(out, "summary.json"), JSON.stringify(result, null, 1) + "\n");
  console.log(JSON.stringify({ ...result, seats_distribution: undefined }, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
