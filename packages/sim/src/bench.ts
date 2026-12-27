import { readFileSync } from "node:fs";
import { applyTurn, newGame } from "@swingometer/engine";
import { mulberry32, randomTurn, toSubmission } from "@swingometer/bots";
import { loadBundle } from "./play";

// Measures applyTurn (including validation, state copy and SHA-256 of the canonical SoP): spec check V1 (10 ms CPU on the free plan).
const pack = loadBundle(readFileSync("packs/uk2024/pack.bundle.json", "utf8"));
const seats = Object.fromEntries(pack.partyCodes.map((q) => [q, { kind: "bot" as const, bot: "random", version: "1.0" }]));
const times: number[] = [];
let games = 0;
while (games < 200) {
  let sop = newGame(pack, { ...pack.defaults, rounds: 10 }, seats, 100 + games, "BENCH1");
  const rng = mulberry32(games);
  while (sop.status === "campaign") {
    const party = pack.partyAtTurn(sop.next![1]);
    const sub = toSubmission(sop, party, randomTurn(pack, sop, party, rng));
    const t0 = performance.now();
    const r = applyTurn(pack, sop, sub);
    times.push(performance.now() - t0);
    if (!r.ok) throw new Error(r.code);
    sop = r.value;
  }
  games++;
}
times.sort((a, b) => a - b);
const q = (p: number) => times[Math.floor(p * (times.length - 1))].toFixed(3);
console.log(`applyTurn over ${times.length} turns: median ${q(0.5)} ms, p95 ${q(0.95)} ms, p99 ${q(0.99)} ms, max ${q(1)} ms`);

// ---- the heaviest single request in the game room: the fifth manifesto (reveal, scoring, record build, hashes) ----
import { applyManifesto, hashValue, manifestoEntry, revealAndFinish, turnEntry } from "@swingometer/engine";
import type { RecordEntry } from "@swingometer/engine";
import { createBot } from "@swingometer/bots";
{
  let sop = newGame(pack, { ...pack.defaults, rounds: 10 }, seats, 7, "BENCH2");
  const rng = mulberry32(1), entries: RecordEntry[] = [];
  while (sop.status === "campaign") {
    const party = pack.partyAtTurn(sop.next![1]);
    const body = randomTurn(pack, sop, party, rng);
    const r = applyTurn(pack, sop, toSubmission(sop, party, body));
    if (!r.ok) throw new Error(r.code);
    entries.push(turnEntry(party, body, sop, r.value, { ts: 1 }));
    sop = r.value;
  }
  const man: Record<string, number[]> = {};
  for (const q of pack.partyCodes) man[q] = await createBot("greedy", "1.0").chooseManifesto({ pack, sop, party: q, seed: 1, budget: {} });
  const once = () => {
    let cur = sop;
    for (const q of pack.partyCodes) { const a = applyManifesto(pack, cur, { game: sop.game, base: sop.hash, party: q, cards: man[q] }); if (!a.ok) throw new Error(a.code); cur = a.value; }
    const fin = revealAndFinish(pack, cur, man);
    if (!fin.ok) throw new Error(fin.code);
    const text = JSON.stringify({ header: { game: sop.game }, entries: [...entries, manifestoEntry(man, fin.value)] });
    return { size: text.length, hash: hashValue(fin.value.results), push: JSON.stringify(fin.value).length };
  };
  for (let i = 0; i < 20; i++) once();
  const t: number[] = [];
  for (let i = 0; i < 300; i++) { const t0 = performance.now(); once(); t.push(performance.now() - t0); }
  t.sort((a, b) => a - b);
  const o = once();
  console.log(`reveal + score + record build (10 rounds): median ${t[150].toFixed(3)} ms, p95 ${t[285].toFixed(3)} ms, max ${t[299].toFixed(3)} ms; record ${o.size} chars; final SoP push ${o.push} chars`);
}
