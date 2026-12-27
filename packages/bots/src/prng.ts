import { sha256Bytes, utf8 } from "@swingometer/engine";

/** mulberry32: the specified small PRNG (spec 9.2). Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Bot seed derived from the game's rng_seed and the SoP version (spec 9.2; formula fixed in GAP_REPORT G10). */
export function botSeed(rngSeed: number, version: number, party: string): number {
  const h = sha256Bytes(utf8(`bot:${rngSeed}:${version}:${party}`));
  return ((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0;
}
export const randInt = (rng: () => number, n: number): number => Math.floor(rng() * n);
export function shuffle<T>(rng: () => number, xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(rng, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
