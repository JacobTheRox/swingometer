import { describe, expect, it } from "vitest";
import { BAND_STRENGTH, DARK, LIGHT, blend, labelColour, renderPollScreen, textOn } from "../src/polls/screen";
import type { PollModel } from "../src/polls/screen";
import { PollController } from "../src/polls/controller";
import { cellOrigin, domainOf, gridLayout, yOf } from "../src/polls/layout";

describe("status colours get lighter as the seat becomes less safe", () => {
  const party = (c: string) => ({ CON: "#0047ab" }[c]);
  it("keeps the full party colour for SAFE and plain grey for TIE", () => {
    expect(labelColour("SAFE CON", party, LIGHT.tint, LIGHT.grey)).toBe("#0047ab");
    expect(labelColour("TIE", party, LIGHT.tint, LIGHT.grey)).toBe(LIGHT.grey);
  });
  it("moves monotonically towards a pale tint: SAFE, LIKELY, LEAN, TILT", () => {
    const dist = (a: string, b: string) => [1, 3, 5].reduce((t, i) => t + Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)), 0);
    const d = ["SAFE", "LIKELY", "LEAN", "TILT"].map((b) => dist(labelColour(`${b} CON`, party, LIGHT.tint, LIGHT.grey), LIGHT.tint));
    expect(d[0]).toBeGreaterThan(d[1]); expect(d[1]).toBeGreaterThan(d[2]); expect(d[2]).toBeGreaterThan(d[3]); expect(d[3]).toBeGreaterThan(0);
    expect(BAND_STRENGTH).toEqual({ SAFE: 1, LIKELY: 0.72, LEAN: 0.48, TILT: 0.26 });
  });
  it("gets lighter, never browner: a TILT orange is paler than a SAFE orange and still orange", () => {
    const orange = (c: string) => ({ LIB: "#ff751f" }[c]);
    const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const light = (h: string) => rgb(h).reduce((t, x) => t + x, 0);
    for (const theme of [LIGHT, DARK]) {
      const shades = ["SAFE", "LIKELY", "LEAN", "TILT"].map((b) => labelColour(`${b} LIB`, orange, theme.tint, theme.grey));
      for (let i = 1; i < 4; i++) expect(light(shades[i])).toBeGreaterThan(light(shades[i - 1]));
      const [r, g, b] = rgb(shades[3]);
      expect(r).toBeGreaterThan(g); expect(g).toBeGreaterThan(b); // the hue is still orange
    }
    expect(blend("#ffffff", "#000000", 0.5)).toBe("#808080");
    expect(blend("#102030", "#ffffff", 1)).toBe("#102030");
  });
  it("chooses readable text on any chip colour", () => {
    expect(textOn("#ffffff")).toBe("#14141a");
    expect(textOn("#0047ab")).toBe("#ffffff");
    expect(textOn("#5ce1e6")).toBe("#14141a");
  });
});

describe("grid layout: hiding seats makes the others bigger", () => {
  it("fills the area and grows tiles as seats are hidden", () => {
    const sizes = [10, 8, 6, 4, 2, 1].map((n) => { const g = gridLayout(n, 1200, 600); return g.cellW * g.cellH; });
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
    const g = gridLayout(10, 1200, 600);
    expect(g.cols * g.rows).toBeGreaterThanOrEqual(10);
    expect(g.cols * g.cellW + (g.cols - 1) * 10).toBeLessThanOrEqual(1200 + 1e-6);
    expect(g.rows * g.cellH + (g.rows - 1) * 10).toBeLessThanOrEqual(600 + 1e-6);
  });
  it("lets one seat take the whole area, and avoids slivers", () => {
    expect(gridLayout(1, 900, 500)).toMatchObject({ cols: 1, rows: 1, cellW: 900, cellH: 500 });
    const g = gridLayout(5, 1000, 400);
    expect(g.cellW / g.cellH).toBeLessThan(3.2);
    expect(cellOrigin(g, 0)).toEqual({ x: 0, y: 0 });
  });
  it("shares one vertical scale with zero in it", () => {
    const d = domainOf([-14, 30, 8]);
    expect(d).toEqual({ min: -14, max: 30 });
    expect(yOf(0, d, 10, 110)).toBeCloseTo(110 - (14 / 44) * 100);
    expect(domainOf([0, 0])).toEqual({ min: 0, max: 1 });
  });
});

describe("controller", () => {
  it("steps within bounds and follows newly finished rounds only from the newest poll", () => {
    const c = new PollController(3, 10, 3);
    c.go(1); expect(c.step).toBe(3);
    c.go(-1); expect(c.step).toBe(2); expect(c.canForward).toBe(true);
    c.setMax(4); expect(c.step).toBe(2); // was not on the newest: stay
    c.go(2); c.setMax(5); expect(c.step).toBe(5); // was on the newest: follow
    for (let i = 0; i < 9; i++) c.go(-1);
    expect(c.step).toBe(0); expect(c.canBack).toBe(false);
  });
  it("hides, restores and isolates seats, never hiding the last one", () => {
    const c = new PollController(3, 10);
    c.hide(2); c.hide(4);
    expect(c.hiddenList()).toEqual([2, 4]); expect(c.visible()).toHaveLength(8);
    c.show(2); expect(c.hiddenList()).toEqual([4]);
    c.isolate(7); expect(c.visible()).toEqual([7]); expect(c.hiddenList()).toHaveLength(9);
    c.hide(7); expect(c.visible()).toEqual([7]);
    c.showAll(); expect(c.visible()).toHaveLength(10);
  });
  it("keeps the mode, hidden seats and step together while stepping", () => {
    const c = new PollController(5, 10, 2);
    c.setMode("change"); c.hide(3); c.go(1);
    expect([c.mode, c.hiddenList(), c.step]).toEqual(["change", [3], 3]);
    let n = 0; c.onChange(() => n++); c.go(1); c.setMode("votes"); expect(n).toBe(2);
  });
});

describe("rendering", () => {
  const parties = [{ code: "LAB", name: "Labour", colour: "#e4003b" }, { code: "CON", name: "Conservative", colour: "#0047ab" }];
  const seat = (id: number, label: string, votes: [number, number]) => ({ seat: id, votes: { LAB: votes[0], CON: votes[1] }, change: id ? { LAB: 1, CON: -2 } : null, related: { LAB: true, CON: true }, label, lead: null });
  const model: PollModel = {
    parties, seats: [{ id: 0, name: "Alpha", short: "Alp", left: "LAB", right: "CON" }, { id: 1, name: "Beta", short: "Bet", left: "LAB", right: "CON" }],
    steps: [{ index: 0, kind: "poll", round: 0, seats: [seat(0, "TIE", [0, 0]), seat(1, "TIE", [0, 0])] }, { index: 1, kind: "poll", round: 1, seats: [seat(0, "SAFE CON", [10, 60]), seat(1, "TILT LAB", [-5, 4])] }],
    finished: false, rounds: 1,
  };
  it("draws numbers, negatives, labels and the controls, with the grey TIE chips at poll 0", () => {
    const ctl = new PollController(1, 2, 0);
    const svg = renderPollScreen(model, ctl, 800, 500);
    expect(svg).toContain("Poll 0 \u00b7 start of the game");
    expect((svg.match(/>TIE</g) ?? []).length).toBe(2);
    expect(svg).toContain(`fill="${LIGHT.grey}"`);
    expect(svg).toContain('data-a="step" data-v="-1"');
    ctl.go(1);
    const s1 = renderPollScreen(model, ctl, 800, 500, DARK);
    expect(s1).toContain("SAFE CON"); expect(s1).toContain("\u22125");
    expect(s1).toContain(`fill="${blend("#e4003b", DARK.tint, BAND_STRENGTH.TILT)}"`); // TILT LAB is mostly pale tint
  });
  it("shows the change arrows and the hidden rail", () => {
    const ctl = new PollController(1, 2, 1);
    ctl.setMode("change"); ctl.hide(0);
    const svg = renderPollScreen(model, ctl, 800, 500);
    expect(svg).toContain("<polygon"); expect(svg).toContain("HIDDEN"); expect(svg).toContain('data-a="show" data-v="0"'); expect(svg).toContain("Show all");
    expect(svg).not.toContain('data-tile="0"');
  });
  it("escapes seat names", () => {
    const m = { ...model, seats: [{ ...model.seats[0], name: "<b>&" }, model.seats[1]] };
    expect(renderPollScreen(m, new PollController(1, 2, 1), 800, 500)).toContain("&lt;b&gt;&amp;");
  });
});
