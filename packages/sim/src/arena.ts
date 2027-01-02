// npm run arena -- [games] [challenger] [incumbent]     (challenger takes one rotating seat)
import { readFileSync } from "node:fs";
import { loadBundle, playGame } from "./play";

const [games = "20", a = "search@1.0", b = "heuristic@1.0"] = process.argv.slice(2);
const pack = loadBundle(readFileSync("packs/uk2024/pack.bundle.json", "utf8"));
const bot = (s: string) => ({ id: s.split("@")[0], version: s.split("@")[1] });
let mine = 0, theirs = 0;
for (let g = 0; g < Number(games); g++) {
  const q = pack.partyCodes[g % 5];
  const { final } = await playGame(pack, Object.fromEntries(pack.partyCodes.map((p) => [p, bot(p === q ? a : b)])), { ...pack.defaults, rounds: 10 }, 20000 + g);
  mine += final.results!.seats_won[q];
  theirs += pack.partyCodes.reduce((t, p) => t + (p === q ? 0 : final.results!.seats_won[p]), 0) / 4;
  console.log(`game ${g + 1}: ${a} ${(mine / (g + 1)).toFixed(2)} seats, ${b} ${(theirs / (g + 1)).toFixed(2)}`);
}
