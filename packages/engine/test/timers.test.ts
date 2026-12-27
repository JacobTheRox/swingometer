import { describe, expect, it } from "vitest";
import { applyLatePickup, applyManifesto, applyTimeout, applyTurn, autoPickCopies, cardNo, copiesIn, partiesOwing, revealAndFinish, verifyRecord } from "@swingometer/engine";
import type { GameRecord, Sop } from "@swingometer/engine";
import { playGame } from "@swingometer/sim";
import { fresh, pack, pass, step, sub } from "./helpers";

const timeout = (sop: Sop): Sop => { const r = applyTimeout(pack, sop); if (!r.ok) throw new Error(r.code); return r.value; };
const owing = (sop: Sop) => Object.fromEntries(Object.entries(sop.pending).filter(([, n]) => n > 0));

describe("timeouts: the mover forfeits the placement and owes the pickup", () => {
  it("passes the turn with the board unchanged and a debt of two on a party's first turn, one afterwards", () => {
    let s = fresh({ rounds: 3 });
    s = step(s, { board: { "0": ["1a"] } }); // LAB moves normally
    const t = timeout(s); // CON runs out of time on its first turn
    expect(t.next).toEqual([1, 3]);
    expect(t.pending).toEqual({ CON: 2 });
    expect(t.version).toBe(s.version + 1);
    expect(t.prev).toBe(s.hash);
    expect(t.cards["1a"]).toBe("B:LAB:0");
    expect(copiesIn(t, "P")).toHaveLength(copiesIn(s, "P").length); // nothing was picked up
    // a later timeout owes one
    let u = fresh({ rounds: 3 });
    for (let i = 0; i < 5; i++) u = pass(u);
    expect(timeout(u).pending).toEqual({ LAB: 1 });
  });
  it("snapshots the boards at the end of a round and starts the manifesto stage after the last, as an ordinary turn does", () => {
    let s = fresh({ rounds: 1 });
    for (let i = 0; i < 4; i++) s = pass(s);
    const t = timeout(s); // GRN, the last mover of the last round
    expect(t.status).toBe("manifesto");
    expect(t.rounds_done).toHaveLength(1);
    expect(t.pending).toEqual({ GRN: 2 });
  });
  it("refuses outside the campaign, and when the mover still owes an earlier pickup", () => {
    expect(applyTimeout(pack, { ...fresh(), status: "manifesto", next: null }).ok).toBe(false);
    const s = timeout(fresh()); // LAB owes 2
    const wrapped = { ...s, next: [1, 1] as [number, number] };
    const r = applyTimeout(pack, wrapped);
    expect(!r.ok && r.code).toBe("E_PENDING_PICKUP");
    const turn = applyTurn(pack, wrapped, sub(wrapped));
    expect(!turn.ok && turn.code).toBe("E_PENDING_PICKUP");
  });
});

describe("late pickups", () => {
  it("accept exactly the owed number of different cards from the pile, at any time during play", () => {
    let s = timeout(fresh({ rounds: 2 })); // LAB owes two
    const bad = (pickup: string[]) => { const r = applyLatePickup(pack, s, "LAB", pickup); return r.ok ? "ok" : r.code; };
    expect(bad(["1a"])).toBe("E_PICKUP_COUNT");
    expect(bad(["1a", "1a"])).toBe("E_PICKUP_COUNT");
    expect(bad(["1a", "1b"])).toBe("E_FIRST_TURN_PAIR");
    expect(bad(["1a", "99a"])).toBe("E_PICKUP_NOT_IN_PILE");
    expect(bad(["1a", "2a"])).toBe("ok");
    const r = applyLatePickup(pack, s, "LAB", ["1a", "2a"]);
    if (!r.ok) throw new Error();
    expect(r.value.cards["1a"]).toBe("H:LAB");
    expect(r.value.pending).toEqual({});
    expect(applyLatePickup(pack, r.value, "LAB", ["3a", "4a"])).toMatchObject({ ok: false, code: "E_NO_PENDING_PICKUP" });
    expect(applyLatePickup(pack, s, "CON", ["3a"])).toMatchObject({ ok: false, code: "E_NO_PENDING_PICKUP" });
    s = { ...s, status: "finished" };
    expect(applyLatePickup(pack, s, "LAB", ["1a", "2a"])).toMatchObject({ ok: false, code: "E_STATUS" });
  });
  it("can be paid by someone else's turn having intervened, and in the manifesto stage", () => {
    let s = fresh({ rounds: 1 });
    s = timeout(s);
    for (let i = 0; i < 4; i++) s = pass(s); // CON ... GRN move; LAB still owes
    expect(s.status).toBe("manifesto");
    const r = applyLatePickup(pack, s, "LAB", autoPickCopies(s, "LAB"));
    expect(r.ok).toBe(true);
  });
  it("must all be settled before manifestos can be submitted or revealed", () => {
    let s = fresh({ rounds: 1 });
    s = timeout(s);
    for (let i = 0; i < 4; i++) s = pass(s);
    expect(applyManifesto(pack, s, { game: s.game, base: s.hash, party: "CON", cards: [3] })).toMatchObject({ ok: false, code: "E_PENDING_PICKUP" });
    expect(revealAndFinish(pack, s, {})).toMatchObject({ ok: false, code: "E_PENDING_PICKUP" });
  });
});

describe("automatic pickups", () => {
  it("are deterministic, legal, and follow the first-turn rule", () => {
    const s = timeout(fresh({ rounds: 2 }));
    const a = autoPickCopies(s, "LAB"), b = autoPickCopies(s, "LAB");
    expect(a).toEqual(b);
    expect(a).toHaveLength(2);
    expect(cardNo(a[0])).not.toBe(cardNo(a[1]));
    expect(applyLatePickup(pack, s, "LAB", a).ok).toBe(true);
    expect(autoPickCopies({ ...s, version: s.version + 1 }, "LAB")).not.toEqual(a); // depends on the version
    expect(autoPickCopies(s, "CON")).toEqual([]); // owes nothing
  });
  it("spread over the pile rather than always taking the first card", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 40; seed++) { const s = timeout(fresh({ rounds: 2 }, seed)); seen.add(autoPickCopies(s, "LAB")[0]); }
    expect(seen.size).toBeGreaterThan(10);
  });
});

describe("records with timeouts replay exactly", () => {
  const lineup = Object.fromEntries(pack.partyCodes.map((q) => [q, { id: "random", version: "1.0" }]));
  it("verifies games full of timeouts, late pickups and automatic pickups, and ends every party with rounds + 1 cards", async () => {
    let timeouts = 0, late = 0, auto = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rounds = 1 + (seed % 7);
      const { record, final } = await playGame(pack, lineup, { ...pack.defaults, rounds }, seed, undefined, { timeouts: { rate: 0.3, lateRate: 0.5 } });
      const v = verifyRecord(pack, record);
      expect(v.ok, `seed ${seed}: ${JSON.stringify(v)}`).toBe(true);
      expect(final.pending).toEqual({});
      for (const q of pack.partyCodes) expect(Object.values(final.cards).filter((l) => l === `H:${q}` || l.startsWith(`B:${q}:`)).length).toBe(rounds + 1);
      for (const e of record.entries as { type?: string }[]) { if (e.type === "timeout") timeouts++; if (e.type === "pickup") late++; if (e.type === "auto_pickup") auto++; }
      expect(partiesOwing(final)).toEqual([]);
    }
    expect(timeouts).toBeGreaterThan(20); expect(late).toBeGreaterThan(5); expect(auto).toBeGreaterThan(5);
  });
  it("rejects tampering with a timeout, a late pickup or an automatic pickup", async () => {
    let record!: GameRecord;
    for (let seed = 11; seed < 80; seed++) { // find a game that has every kind of entry
      record = (await playGame(pack, lineup, { ...pack.defaults, rounds: 6 }, seed, undefined, { timeouts: { rate: 0.5, lateRate: 0.5 } })).record;
      if (["timeout", "pickup", "auto_pickup"].every((t) => record.entries.some((e: any) => e.type === t))) break;
    }
    const copy = () => JSON.parse(JSON.stringify(record)) as GameRecord;
    expect(verifyRecord(pack, copy()).ok).toBe(true);
    const idx = (type: string) => record.entries.findIndex((e: any) => e.type === type);
    for (const type of ["auto_pickup", "pickup"]) {
      const i = idx(type);
      expect(i, type).toBeGreaterThan(-1);
      const r = copy(); (r.entries[i] as any).pickup = ["43b"];
      expect(verifyRecord(pack, r).ok).toBe(false);
    }
    const t = copy(); const i = idx("timeout"); (t.entries[i] as any).party = "GRN";
    expect(verifyRecord(pack, t).ok).toBe(false);
    const d = copy(); d.entries.splice(idx("timeout"), 1);
    expect(verifyRecord(pack, d).ok).toBe(false);
  });
});
