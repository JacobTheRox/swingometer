import { describe, expect, it } from "vitest";
import { canonicalJson, hashSop, isManifestoEntry, verifyRecord } from "@swingometer/engine";
import type { GameRecord, Params, Sop } from "@swingometer/engine";
import { stats } from "@swingometer/bots";
import { playGame } from "@swingometer/sim";
import type { Lineup } from "@swingometer/sim";
import { pack } from "./helpers";

const lineupOf = (...ids: string[]): Lineup => Object.fromEntries(pack.partyCodes.map((q, i) => { const [id, version] = ids[i % ids.length].split("@"); return [q, { id, version }]; }));
const params = (o: Partial<Params> = {}): Params => ({ ...pack.defaults, ...o });
const deepReorder = (v: unknown): unknown => Array.isArray(v) ? v.map(deepReorder) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as object).reverse().map(([k, x]) => [k, deepReorder(x)])) : v;

describe("records, replay and determinism", () => {
  it("verifies played games, with every hash reproduced and the final results matching", async () => {
    for (const [i, ids] of [["greedy@1.0"], ["random@1.0"], ["random@1.0", "greedy@1.0"]].entries()) {
      const { record, final } = await playGame(pack, lineupOf(...ids), params({ rounds: 3 + i }), 1000 + i);
      const v = verifyRecord(pack, record);
      expect(v.ok, JSON.stringify(v)).toBe(true);
      if (v.ok) expect(v.value.finalSop.hash).toBe(final.hash);
      expect(record.entries).toHaveLength((3 + i) * 5 + 1);
      expect(isManifestoEntry(record.entries.at(-1)!)).toBe(true);
    }
  });
  it("replays identically from a JSON round trip (the stored form)", async () => {
    const { record, final } = await playGame(pack, lineupOf("random@1.0"), params(), 77);
    const v = verifyRecord(pack, JSON.parse(JSON.stringify(record)) as GameRecord);
    expect(v.ok && v.value.finalSop.hash).toBe(final.hash);
  });
  it("gives the same game for the same seed, and a different one for another seed", async () => {
    const a = await playGame(pack, lineupOf("random@1.0"), params(), 5);
    const b = await playGame(pack, lineupOf("random@1.0"), params(), 5);
    const c = await playGame(pack, lineupOf("random@1.0"), params(), 6);
    expect(a.final.hash).toBe(b.final.hash);
    expect(a.final.hash).not.toBe(c.final.hash);
  });
  it("detects tampering with a move, a hash, the header or a manifesto", async () => {
    const { record } = await playGame(pack, lineupOf("random@1.0"), params({ rounds: 2 }), 9);
    const copy = () => JSON.parse(JSON.stringify(record)) as GameRecord;
    let r = copy(); (r.entries[0] as { pickup: string[] }).pickup = ["30a", "31a"];
    expect(verifyRecord(pack, r).ok).toBe(false);
    r = copy(); r.entries[3].hash = "sha256:" + "0".repeat(64);
    const bad = verifyRecord(pack, r); expect(!bad.ok && bad.code).toBe("E_RECORD_HASH");
    r = copy(); r.header.rng_seed += 1;
    expect(verifyRecord(pack, r).ok).toBe(false);
    r = copy(); r.header.pack.hash = "sha256:" + "1".repeat(64);
    expect(verifyRecord(pack, r).ok).toBe(false);
    r = copy(); const m = r.entries.at(-1) as { manifesto: Record<string, number[]> }; m.manifesto.LAB = [...m.manifesto.LAB, 43];
    expect(verifyRecord(pack, r).ok).toBe(false);
    r = copy(); r.entries.splice(2, 1);
    expect(verifyRecord(pack, r).ok).toBe(false);
  });
  it("hashes a SoP identically whatever the key order", async () => {
    const { final } = await playGame(pack, lineupOf("greedy@1.0"), params({ rounds: 2 }), 3);
    const shuffled = deepReorder(final) as Sop;
    expect(canonicalJson(shuffled)).toBe(canonicalJson(final));
    expect(hashSop(shuffled)).toBe(final.hash);
  });
  it("finishes games with the fiscal option off, including when a party has no balanced manifesto", async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { record, final } = await playGame(pack, lineupOf("random@1.0", "greedy@1.0"), params({ rounds: 1 + (seed % 5), frs_enabled: false }), seed);
      expect(final.status).toBe("finished");
      expect(verifyRecord(pack, record).ok).toBe(true);
      for (const q of pack.partyCodes) expect(final.results!.budget[q]).toBe(0);
    }
  });
  it("produces consistent results: ten seats won in total and a winner for every seat", async () => {
    const { final } = await playGame(pack, lineupOf("random@1.0"), params(), 21);
    const r = final.results!;
    expect(Object.values(r.seats_won).reduce((a, b) => a + b, 0)).toBe(10);
    expect(Object.keys(r.winner)).toHaveLength(10);
    expect(r.winners.every((q) => r.seats_won[q] === Math.max(...Object.values(r.seats_won)))).toBe(true);
  });
  it("took no fallback turns in any of the above", () => expect(stats.fallbacks).toBe(0));
});

describe("pickup every turn", () => {
  it("leaves every party with exactly rounds + 1 cards in hand or on the board (11 after ten rounds)", async () => {
    for (const rounds of [1, 8, 10, 15]) {
      const { final } = await playGame(pack, lineupOf("random@1.0", "greedy@1.0"), params({ rounds }), 500 + rounds);
      for (const q of pack.partyCodes) {
        const mine = Object.values(final.cards).filter((l) => l === `H:${q}` || l.startsWith(`B:${q}:`)).length;
        expect(mine).toBe(rounds + 1);
      }
    }
  });
});
