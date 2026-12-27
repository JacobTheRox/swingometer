import { describe, expect, it } from "vitest";
import { DEFAULT_RANKED_TIMER, DEFAULT_TIMER, RANKED_MOVE_SECONDS, RANKED_ROUNDS, describeGame, describeSeconds, validateSettings, validateTimer } from "@swingometer/engine";
import { pack } from "./helpers";

const ok = (rounds: number, move: number, poll = 30, ranked = true, over = {}) => validateSettings(pack, { ...pack.defaults, rounds, ...over }, { move_seconds: move, poll_seconds: poll }, ranked);

describe("ranked and unranked settings (AMENDMENTS P4)", () => {
  it("allows exactly 7 or 10 rounds and 30 s, 1, 2 or 3 minutes a turn in ranked games", () => {
    expect([...RANKED_ROUNDS]).toEqual([7, 10]);
    expect([...RANKED_MOVE_SECONDS]).toEqual([30, 60, 120, 180]);
    for (const r of [7, 10]) for (const m of [30, 60, 120, 180]) expect(ok(r, m)).toBeNull();
    for (const r of [1, 5, 6, 8, 9, 11, 15]) expect(ok(r, 60), `rounds ${r}`).toMatch(/7 or 10 rounds/);
    for (const m of [0, 10, 45, 90, 150, 240, 600]) expect(ok(10, m), `move ${m}`).toMatch(/per turn/);
  });
  it("fixes the poll pause and the scoring settings so that ranked results are comparable", () => {
    expect(ok(10, 60, 20)).toMatch(/opinion poll/);
    expect(ok(10, 60, 0)).toMatch(/opinion poll/);
    expect(ok(10, 60, 30, true, { policy_mult: 4 })).toMatch(/standard scoring/);
    expect(ok(10, 60, 30, true, { frs_enabled: false })).toMatch(/standard scoring/);
    expect(ok(10, 60, 30, true, { happy_value: 6 })).toMatch(/standard scoring/);
  });
  it("lets unranked games use any rounds the engine allows and flexible timers, including none", () => {
    expect(ok(3, 90, 30, false)).toBeNull();
    expect(ok(15, 0, 0, false, { policy_mult: 7, frs_enabled: false })).toBeNull();
    expect(validateTimer({ move_seconds: 10, poll_seconds: 5 }, false)).toBeNull();
    expect(validateTimer({ move_seconds: 600, poll_seconds: 120 }, false)).toBeNull();
    expect(validateTimer({ move_seconds: 9, poll_seconds: 30 }, false)).toMatch(/0 \(no timer\)/);
    expect(validateTimer({ move_seconds: 601, poll_seconds: 30 }, false)).toMatch(/0 \(no timer\)/);
    expect(validateTimer({ move_seconds: 60, poll_seconds: 4 }, false)).toMatch(/Poll viewing/);
    expect(validateTimer({ move_seconds: 60.5, poll_seconds: 30 }, false)).toMatch(/whole numbers/);
  });
  it("describes a game in words a joiner can read", () => {
    expect(describeSeconds(30)).toBe("30 seconds"); expect(describeSeconds(60)).toBe("1 minute"); expect(describeSeconds(120)).toBe("2 minutes"); expect(describeSeconds(0)).toBe("no limit"); expect(describeSeconds(90)).toBe("1 min 30 s");
    expect(describeGame(true, 10, { move_seconds: 120, poll_seconds: 30 })).toBe("Ranked \u00b7 10 rounds \u00b7 2 minutes a turn");
    expect(describeGame(false, 4, { move_seconds: 0, poll_seconds: 30 })).toBe("Unranked \u00b7 4 rounds \u00b7 no turn timer");
    expect(validateTimer(DEFAULT_RANKED_TIMER, true)).toBeNull();
    expect(validateTimer(DEFAULT_TIMER, false)).toBeNull();
  });
});
