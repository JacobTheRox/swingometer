import { readFileSync } from "node:fs";
import { applyLatePickup, applyManifesto, applyTimeout, applyTurn, isManifestoEntry, isPickupEntry, isTimeoutEntry, liveScores, newGame, revealAndFinish, verifyRecord } from "@swingometer/engine";
import type { GameRecord, Sop } from "@swingometer/engine";
import { loadBundle } from "./play";

// replay <records.jsonl|record.json> [--line n] [--pack packs/uk2024]  : verifies every hash, then prints the game step by step
const file = process.argv[2];
if (!file) { console.error("usage: replay <record file> [--line n] [--pack dir]"); process.exit(2); }
const li = process.argv.indexOf("--line");
const line = li >= 0 ? parseInt(process.argv[li + 1], 10) : 1;
const pi = process.argv.indexOf("--pack");
const packDir = pi >= 0 ? process.argv[pi + 1] : "packs/uk2024";
const pack = loadBundle(readFileSync(`${packDir}/pack.bundle.json`, "utf8"));
const text = readFileSync(file, "utf8");
const record: GameRecord = file.endsWith(".jsonl") ? JSON.parse(text.split("\n").filter(Boolean)[line - 1]) : JSON.parse(text);

const v = verifyRecord(pack, record);
if (!v.ok) { console.error(`VERIFICATION FAILED: ${v.code} ${v.message}`); process.exit(1); }
console.log(`Game ${record.header.game}: ${record.entries.length} entries verified (pack ${record.header.pack.hash.slice(0, 15)}…)`);

const h = record.header;
let sop: Sop = newGame(pack, h.params, h.seats, h.rng_seed, h.game);
for (const e of record.entries) {
  if (isManifestoEntry(e)) {
    let cur = sop;
    for (const q of pack.partyCodes) cur = (applyManifesto(pack, cur, { game: h.game, base: sop.hash, party: q, cards: e.manifesto[q] }) as { ok: true; value: Sop }).value;
    sop = (revealAndFinish(pack, sop, e.manifesto) as { ok: true; value: Sop }).value;
    console.log(`v${e.v}  manifestos revealed`);
    for (const q of pack.partyCodes) console.log(`   ${q}: {${e.manifesto[q].join(", ")}}  budget ${sop.results!.budget[q]}`);
  } else if (isTimeoutEntry(e)) {
    sop = (applyTimeout(pack, sop) as { ok: true; value: Sop }).value;
    console.log(`v${e.v}  [${e.pos}] ${e.party} ran out of time: no placement, a pickup is owed`);
  } else if (isPickupEntry(e)) {
    sop = (applyLatePickup(pack, sop, e.party, e.pickup) as { ok: true; value: Sop }).value;
    console.log(`v${e.v}  ${e.party} ${e.type === "auto_pickup" ? "has" : "picks up late:"} ${e.pickup.join("+")}${e.type === "auto_pickup" ? " picked at random for it" : ""}`);
  } else {
    sop = (applyTurn(pack, sop, { game: h.game, base: sop.hash, pos: e.pos, party: e.party, pickup: e.pickup, board: e.board, happy: e.happy }) as { ok: true; value: Sop }).value;
    const happy = Object.keys(e.happy).length ? `  happy ${JSON.stringify(e.happy)}` : "";
    console.log(`v${e.v}  [${e.pos}] ${e.party} picks ${e.pickup.join("+")}  board ${JSON.stringify(e.board)}${happy}`);
  }
}
const r = sop.results!;
const live = liveScores(pack, { ...sop });
void live;
console.log("\nSeat results");
for (let s = 0; s < pack.seatCount; s++) console.log(`  ${String(s).padStart(1)} ${pack.seats[s].name.padEnd(20)} ${r.label[s].padEnd(12)} winner ${r.winner[s]}`);
console.log("\nSeats won:", Object.entries(r.seats_won).map(([q, n]) => `${q} ${n}`).join("  "));
console.log("First place:", r.winners.join(" & "), r.winners.length > 1 ? "(shared)" : "");
if (r.flips.length) console.log("Coin flips:", r.flips.map((f) => `seat ${f.seat} ${f.tied.join("/")} -> ${f.winner}`).join("; "));
