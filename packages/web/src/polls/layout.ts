/** Layout and chart geometry for the poll screen. Pure functions; units are pixels. */
export interface Grid { cols: number; rows: number; cellW: number; cellH: number }

/**
 * Choose the number of columns that gives the largest tiles for `n` seats in a `width` x `height` area, so that the seats still
 * showing grow to fill the screen when others are hidden. Tiles are kept from becoming extreme slivers.
 */
export function gridLayout(n: number, width: number, height: number, gap = 10): Grid {
  if (n < 1) return { cols: 1, rows: 1, cellW: width, cellH: height };
  let best: Grid | null = null, bestScore = -1;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const cellW = (width - gap * (cols - 1)) / cols, cellH = (height - gap * (rows - 1)) / rows;
    if (cellW <= 0 || cellH <= 0) continue;
    const aspect = cellW / cellH;
    const sliver = aspect > 3 ? 3 / aspect : aspect < 0.5 ? aspect / 0.5 : 1; // penalise very wide or very tall tiles
    const score = cellW * cellH * sliver;
    if (score > bestScore + 1e-9) { bestScore = score; best = { cols, rows, cellW, cellH }; }
  }
  return best ?? { cols: 1, rows: n, cellW: width, cellH: height / n };
}
export const cellOrigin = (g: Grid, index: number, gap = 10): { x: number; y: number } => ({ x: (index % g.cols) * (g.cellW + gap), y: Math.floor(index / g.cols) * (g.cellH + gap) });

/** Vertical scale with zero included, shared by every step of one seat so bars do not rescale while stepping. */
export interface Domain { min: number; max: number }
export function domainOf(values: number[]): Domain {
  let min = 0, max = 0;
  for (const v of values) { if (v < min) min = v; if (v > max) max = v; }
  if (min === 0 && max === 0) max = 1;
  return { min, max };
}
export const yOf = (v: number, d: Domain, top: number, bottom: number): number => bottom - ((v - d.min) / (d.max - d.min)) * (bottom - top);
