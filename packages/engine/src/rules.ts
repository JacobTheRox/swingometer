import type { Party } from "./types";

/** Swappable rules module (spec 5.6). Everything else in the engine is shared by any module. */
export interface RulesModule {
  id: string;
  /** votes are raw (possibly negative) and listed in turn order; `flip` settles a tie for first. */
  seatWinner(votes: Record<Party, number>, flip: (tied: Party[]) => Party): Party;
  gameResult(seatsWon: Record<Party, number>): { winners: Party[]; ranks: Record<Party, number> };
  seatLabel(votes: Record<Party, number>): string;
}

export const fptpSeats1: RulesModule = {
  id: "fptp-seats-1",
  seatWinner(votes, flip) {
    const entries = Object.entries(votes);
    const top = Math.max(...entries.map(([, v]) => v));
    const tied = entries.filter(([, v]) => v === top).map(([p]) => p);
    return tied.length === 1 ? tied[0] : flip(tied);
  },
  gameResult(seatsWon) {
    const entries = Object.entries(seatsWon);
    const best = Math.max(...entries.map(([, n]) => n));
    const winners = entries.filter(([, n]) => n === best).map(([p]) => p);
    const ranks: Record<Party, number> = {};
    for (const [p, n] of entries) ranks[p] = 1 + entries.filter(([, m]) => m > n).length; // standard competition ranking
    return { winners, ranks };
  },
  seatLabel(votes) {
    const fv = Object.entries(votes).map(([p, v]) => [p, Math.max(v, 0)] as const).sort((a, b) => b[1] - a[1]);
    const T = fv.reduce((t, [, v]) => t + v, 0);
    if (T === 0) return "TIE";
    const maj = fv[0][1] - fv[1][1];
    if (maj === 0) return "TIE";
    const band = 20 * maj < T ? "TILT" : 10 * maj < T ? "LEAN" : 5 * maj < T ? "LIKELY" : "SAFE";
    return `${band} ${fv[0][0]}`;
  },
};

const REGISTRY: Record<string, RulesModule> = { [fptpSeats1.id]: fptpSeats1 };
export function getRules(id: string): RulesModule {
  const m = REGISTRY[id];
  if (!m) throw new Error(`Unknown rules module "${id}"`);
  return m;
}
