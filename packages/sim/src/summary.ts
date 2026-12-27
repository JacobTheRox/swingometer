import type { Pack, Party, Sop } from "@swingometer/engine";

export class Summary {
  games = 0;
  entries = 0;
  seatsTotal: Record<Party, number> = {};
  firsts: Record<Party, number> = {};
  sharedFirsts = 0;
  hist: Record<Party, number[]> = {};
  flips = 0;
  constructor(private pack: Pack) {
    for (const q of pack.partyCodes) { this.seatsTotal[q] = 0; this.firsts[q] = 0; this.hist[q] = new Array(pack.seatCount + 1).fill(0); }
  }
  add(final: Sop, entries: number): void {
    const r = final.results!;
    this.games++; this.entries += entries; this.flips += r.flips.length;
    if (r.winners.length > 1) this.sharedFirsts++;
    for (const q of this.pack.partyCodes) {
      this.seatsTotal[q] += r.seats_won[q];
      this.hist[q][r.seats_won[q]]++;
      if (r.winners.includes(q)) this.firsts[q]++;
    }
  }
  toJSON(extra: Record<string, unknown> = {}) {
    const n = Math.max(1, this.games);
    return {
      games: this.games,
      mean_entries_per_game: +(this.entries / n).toFixed(2),
      mean_seats_won: Object.fromEntries(this.pack.partyCodes.map((q) => [q, +(this.seatsTotal[q] / n).toFixed(3)])),
      first_place_rate: Object.fromEntries(this.pack.partyCodes.map((q) => [q, +(this.firsts[q] / n).toFixed(4)])),
      shared_first_rate: +(this.sharedFirsts / n).toFixed(4),
      seat_coin_flips_per_game: +(this.flips / n).toFixed(3),
      seats_distribution: this.hist,
      ...extra,
    };
  }
}
