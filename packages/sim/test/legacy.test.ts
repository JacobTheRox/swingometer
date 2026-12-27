import { describe, expect, it } from "vitest";
import { auditLegacyGame, computeResults, fptpSeats1, importLegacyGame, parseLegacyRound } from "@swingometer/engine";
import { compareLegacy, readLegacyCsv, withFrs } from "@swingometer/sim";
import { pack } from "./helpers";

const game = readLegacyCsv("packages/sim/test/fixtures/game1.csv");
/** Bristol Central, third-party cell: "14L" (LAB) is read as LIB's copy of card 14, which is what the sheet's own figures imply. */
const bristolFixed = game.strings.map((t) => { const f = t.replace(/-$/, "").split("-"); f[3 * 7 + 5] = f[3 * 7 + 5].replace("14L", "14D"); return f.join("-") + "-"; });
const diffs = (c: ReturnType<typeof compareLegacy>["comparison"]) => c.cells.filter((x) => x.mine !== x.sheet).map((x) => `${x.party}@${x.seat}:${x.sheet - x.mine}`);

describe("spreadsheet oracle: recent 10-round game (export of 20 December 2026)", () => {
  it("reads the export: ten round strings, five manifestos, fifty sheet figures", () => {
    expect(game.strings).toHaveLength(10);
    expect(Object.keys(game.manifestos)).toEqual(["LAB", "CON", "LIB", "REF", "GRN"]);
    expect(game.manifestos.GRN).toHaveLength(11); // rounds + 1 pickups, all kept
    expect(Object.values(game.rawVotes).flat()).toHaveLength(50);
  });
  it("imports every round string without parse problems", () => {
    const imp = importLegacyGame(pack, game.strings);
    expect(imp.problems).toEqual([]);
    expect(imp.sop.params.rounds).toBe(10);
    expect(Object.values(imp.sop.happy).filter(Boolean)).toHaveLength(10);
  });
  it("read literally, 39 of 50 figures match (regression baseline without the 14L repair)", () => {
    const { comparison } = compareLegacy(pack, game, game.strings, { repair: false });
    expect(comparison.matches).toBe(39);
    expect(diffs(comparison).sort()).toEqual(["CON@2:-2", "CON@6:-22", "CON@8:2", "GRN@2:-1", "GRN@6:-1", "GRN@8:1", "LAB@3:-48", "LIB@3:48", "REF@2:15", "REF@6:15", "REF@8:-15"]);
  });
  it('reading "14L" in Bristol Central as "14D" (confirmed by the owner) explains LAB -48 and LIB +48 exactly', () => {
    const auto = compareLegacy(pack, game).comparison;
    const manual = compareLegacy(pack, game, bristolFixed, { repair: false }).comparison;
    expect(auto.matches).toBe(41);
    expect(diffs(auto)).toEqual(diffs(manual));
    expect(pack.v(14, 3)).toBe(8); // 6 rounds x 8 = 48
  });
  it("the remaining differences are exactly those of a different fiscal score in three seats", () => {
    const { comparison } = compareLegacy(pack, game);
    expect(comparison.impliedFrs.map((f) => [f.seat, f.used, f.implied])).toEqual([[2, 2, 1], [6, 3, 2], [8, 1, 2]]);
    const sheetPack = withFrs(pack, { 2: 1, 6: 2, 8: 2 });
    const fixed = compareLegacy(sheetPack, game).comparison;
    expect(fixed.matches).toBe(49);
    expect(diffs(fixed)).toEqual(["CON@6:-20"]); // CON's happy card in Herefordshire North: owner says it was not recorded
  });
  it("neither fiscal table changes a single seat winner or the order of parties in this game", () => {
    const run = (p: typeof pack) => computeResults(p, importLegacyGame(p, game.strings).sop, game.manifestos);
    const a = run(pack), b = run(withFrs(pack, { 2: 1, 6: 2, 8: 2 }));
    expect(a.winner).toEqual(b.winner);
    expect(a.seats_won).toEqual({ LAB: 4, CON: 3, LIB: 0, REF: 1, GRN: 2 });
    expect(a.winners).toEqual(["LAB"]);
  });
  it("rule checks: after the repair only REF's round 9 move remains (owner: an accidental breach)", () => {
    const imp = importLegacyGame(pack, game.strings);
    const f = auditLegacyGame(pack, imp, game.manifestos, undefined, game.strings);
    expect(f.filter((x) => x.severity === "error")).toEqual([]);
    expect(f.filter((x) => x.severity === "warning").map((x) => `${x.round}: ${x.message.slice(0, 26)}`)).toEqual(["9: REF brought 2 new cards on"]);
    expect(f.filter((x) => x.severity === "info")).toHaveLength(6);
  });
  it("read literally, the rule checks flag the Bristol cell as an error", () => {
    const imp = importLegacyGame(pack, game.strings, {}, "LEGACY", { repair: false });
    const f = auditLegacyGame(pack, imp, game.manifestos, undefined, game.strings);
    expect(f.some((x) => x.severity === "error" && x.message.includes('"14L"') && x.round === 5)).toBe(true);
  });
  it("records happy cards as permanent and in target seats only", () => {
    const imp = importLegacyGame(pack, game.strings);
    expect(imp.happyRound).toMatchObject({ "LAB:1": 2, "LAB:0": 3, "CON:6": 5, "REF:7": 4 });
  });
});

describe("legacy string parser", () => {
  const blank = Array(70).fill("⚜");
  const str = (over: Record<number, string>) => blank.map((x, i) => over[i] ?? x).join("-") + "-";
  it("reads slots, markers and third-party letters in the confirmed field order", () => {
    // Sheffield Hallam (seat 1) is LAB (left) v LIB (right); fields 7..13
    const { round, problems } = parseLegacyRound(pack, str({ 7: "27", 8: "1", 9: "4", 11: "Y", 12: "36C/20R", 13: "Y" }));
    expect(problems).toEqual([]);
    expect(round.boards.LAB?.["1"]).toEqual(["1a", "27a"]);
    expect(round.boards.LIB?.["1"]).toEqual(["4a"]);
    expect(round.boards.CON?.["1"]).toEqual(["36a"]);
    expect(round.boards.REF?.["1"]).toEqual(["20a"]);
    expect(round.happy).toEqual([{ party: "LAB", seat: 1 }, { party: "LIB", seat: 1 }]);
  });
  it("reads a main contender's letter in the third-party cell as the cell's other third party, when that is unambiguous", () => {
    // Bristol Central (seat 3) is LAB v GRN: "9D/14L" -> LIB holds both 9 and 14
    const fix = parseLegacyRound(pack, str({ 26: "9D/14L" }));
    expect(fix.round.boards.LIB?.["3"]).toEqual(["9a", "14a"]);
    expect(fix.round.boards.LAB).toBeUndefined();
    expect(fix.repairs).toHaveLength(1);
    // with no other third party in the cell there is nothing to go on: it stays as printed (and the audit reports it)
    const lone = parseLegacyRound(pack, str({ 26: "14L" }));
    expect(lone.round.boards.LAB?.["3"]).toEqual(["14a"]);
    expect(lone.repairs).toEqual([]);
    expect(parseLegacyRound(pack, str({ 26: "9D/14L" }), undefined, { repair: false }).round.boards.LAB?.["3"]).toEqual(["14a"]);
  });
  it("reports problems instead of throwing", () => {
    expect(parseLegacyRound(pack, "1-2-3").problems.join()).toMatch(/expected 70 fields/);
    expect(parseLegacyRound(pack, str({ 7: "99" })).problems.join()).toMatch(/not a card number/);
    expect(parseLegacyRound(pack, str({ 12: "5Q" })).problems.join()).toMatch(/third party/);
    expect(parseLegacyRound(pack, str({ 11: "X" })).problems.join()).toMatch(/happy marker/);
  });
});

describe("empty manifesto (confirmed rule)", () => {
  it("scores nothing from cards but keeps the happy tally, which cannot be discarded", () => {
    const imp = importLegacyGame(pack, game.strings);
    const r = computeResults(pack, imp.sop, { ...game.manifestos, LAB: [] });
    for (let s = 0; s < 10; s++) {
      expect(r.policy.LAB[s]).toBe(0);
      expect(r.fiscal.LAB[s]).toBe(0);
      expect(r.votes.LAB[s]).toBe(r.campaign.LAB[s]);
    }
    expect(r.votes.LAB[1]).toBe(5 * (10 - 2 + 1)); // happy card placed in round 2 of 10
    expect(r.votes.LAB[4]).toBe(0);
    void fptpSeats1;
  });
});
