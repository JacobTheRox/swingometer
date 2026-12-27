import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PackError, loadPack, packHash, validateBundle } from "@swingometer/engine";
import type { PackBundle } from "@swingometer/engine";
import { compilePack } from "@swingometer/pack";
import { bundle, pack } from "./helpers";

const clone = (): PackBundle => JSON.parse(JSON.stringify(bundle));
const rehash = (b: PackBundle) => ({ ...b, hash: packHash(b) });

describe("UK 2024 pack data", () => {
  it("has the confirmed shape", () => {
    expect(pack.cards).toHaveLength(43);
    expect(pack.seats).toHaveLength(10);
    expect(pack.parties.map((p) => p.code)).toEqual(["LAB", "CON", "LIB", "REF", "GRN"]);
    expect(pack.allCopies).toHaveLength(86);
    expect(pack.happy).toHaveLength(10);
  });
  it("applies the owner's confirmed corrections (D18)", () => {
    expect(pack.cardById.get(14)).toMatchObject({ name: "Scrap the third runway at Heathrow", money: 1, scores: { ENV: 3, ECO: -1 } });
    expect(pack.cardById.get(4)).toMatchObject({ money: 1, scores: { ECO: -1, WEL: 2 } });
    expect(pack.seats[6].name).toBe("Herefordshire North");
    expect(pack.seats.map((s) => s.code)).toEqual(["Hen", "She", "Bar", "Bri", "God", "Sur", "Her", "Tor", "Bat", "Wav"]);
  });
  it("derives target seats", () => {
    expect(pack.targets).toEqual({ LAB: [0, 1, 2, 3], CON: [0, 4, 5, 6], LIB: [1, 4, 7, 8], REF: [2, 5, 7, 9], GRN: [3, 6, 8, 9] });
  });
  it("reproduces the full golden V table of appendix A exactly", () => {
    const md = readFileSync("docs/swingometer_design_v0.2r3.md", "utf8");
    const block = md.slice(md.indexOf("## Appendix A"), md.indexOf("## Appendix B"));
    const rows = block.split("\n").filter((l) => /^\|\s*\d+\s*\|/.test(l)).map((l) => l.split("|").slice(1, -1).map((c) => parseInt(c.replace("−", "-").trim(), 10)));
    expect(rows).toHaveLength(43);
    for (const [card, ...vals] of rows) for (let s = 0; s < 10; s++) expect(pack.v(card, s), `V[${card}][${s}]`).toBe(vals[s]);
  });
  it("compiles deterministically from the CSV sources to the committed bundle", () => {
    const a = compilePack("packs/uk2024"), b = compilePack("packs/uk2024");
    expect(a.hash).toBe(b.hash);
    expect(a).toEqual(bundle);
  });
});

describe("pack validation (4.3)", () => {
  it("accepts the real pack", () => expect(validateBundle(bundle)).toEqual([]));
  it("rejects a tampered hash", () => expect(validateBundle({ ...clone(), name: "changed" }).join()).toMatch(/hash/));
  it("rejects weights that do not sum to the declared total", () => {
    const b = clone(); b.seats[0].weights.ENV = 1;
    expect(validateBundle(rehash(b)).join()).toMatch(/weights sum/);
  });
  it("rejects a stale V matrix", () => {
    const b = clone(); b.V[0][0] += 1;
    expect(validateBundle(rehash(b)).join()).toMatch(/V matrix/);
  });
  it("rejects unknown references, duplicates and bad counts", () => {
    let b = clone(); b.seats[0].left = "XXX";
    expect(validateBundle(rehash(b)).join()).toMatch(/unknown contender/);
    b = clone(); b.cards[1].id = b.cards[0].id;
    expect(validateBundle(rehash(b)).join()).toMatch(/card ids are not unique/);
    b = clone(); b.parties.pop();
    expect(validateBundle(rehash(b)).join()).toMatch(/five parties/);
    b = clone(); b.happy.pop();
    expect(validateBundle(rehash(b)).join()).toMatch(/happy cards/);
    b = clone(); b.cards[0].scores = {};
    expect(validateBundle(rehash(b)).join()).toMatch(/non-zero score/);
    b = clone(); b.seats[0].right = b.seats[0].left;
    expect(validateBundle(rehash(b)).join()).toMatch(/distinct/);
  });
  it("loadPack throws PackError on an invalid bundle", () => expect(() => loadPack({ ...clone(), name: "x" })).toThrow(PackError));
});
